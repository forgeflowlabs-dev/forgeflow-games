// GENESIS — one planet's render objects: the body-frame Group, field textures, chunk LOD with terrain / water / depth
// materials per level, the atmosphere model + LUTs, and the cloud-coverage cube. The Renderer owns one per PlanetView.

import { AirlessMap, IMPACTS, MOONMAP } from './airlessmap.ts';
import {
  Group, Matrix3, Matrix4, Quaternion, Vector3, Vector4, type Camera, type Frustum, type IUniform, type MeshStandardMaterial, type Scene, type ShaderMaterial,
  type Texture, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import type { PlanetView } from '../../client/worldview.ts';
import { AtmosphereModel } from '../sky/atmosphere.ts';
import type { CloudPass } from '../sky/clouds.ts';
import type { SunShadows } from './lights.ts';
import { FieldTextures } from './fieldtex.ts';
import { ChunkLOD } from './chunks.ts';
import { SH_STEP } from './shadowlattice.ts';
import { SEA_STEP, SeaSheet } from './seasheet.ts';
import { DirFieldCube } from './dirtex.ts';
import { kindCode, makePlanetUniforms, makeTerrainBakeMaterial, makeTerrainDepthMaterial, makeTerrainMaterial, makeTerrainZpreMaterial, paletteFor, type PlanetShaderUniforms } from './terrainmat.ts';
import { TCACHE, TerrainCache } from './tcache.ts';
import { ZPRE } from '../overdraw.ts';
import { makeOceanMaterial } from './ocean.ts';
import { FAR_PX, PX_PER_RAD, Vegetation } from '../life/vegetation.ts';
import { GroundCover } from '../life/groundcover.ts';
import { LifeLayer } from '../life/life.ts';
import { makeSiltState, SILT_MAX, updateSilt } from './silt.ts';

// (probes only, PERF s11: `?vegrange=<m>` sets the near-tree range, so the same trees can be shot as near trees and as
// far hulls for a colour A/B; never set by the game)
const VEG_RANGE_PROBE = (() => { try { return Number(new URLSearchParams(globalThis.location?.search ?? '').get('vegrange')) || 0; } catch { return 0; } })();

export interface PlanetVisualDeps {
  clouds: CloudPass;
  shadows: SunShadows;
  waterScene: Record<string, IUniform>;
}

export interface PlanetFrameContext {
  camWorldInverse: Matrix4;
  frustum: Frustum;
  /** camera position relative to the planet centre, system axes (m) */
  camRel: Vector3;
  sunDirWorld: Vector3;
  sunE: Vector3;
  time: number;
  K: number;
  frame: number;
  budget: number;
  /** time cap on terrain patch builds this frame (ms; ChunkSelectContext.buildMs), unset = count only */
  buildMs?: number;
  primary: boolean;
  /** vegetation range (m) and density multiplier from the quality preset */
  vegRange: number;
  vegDensity: number;
  shadows: boolean;
  yearFrac: number;
  /** the camera's projection matrix (water SSR reprojection) */
  proj: Matrix4;
  /** the view's height in CSS pixels (herds keep a readable size on screen) */
  viewH?: number;
  /** the view's height in render pixels (the far trees' size on screen) */
  renderH?: number;
  /** near-camera grass and stones (quality) */
  grass: boolean;
  /** life layer: sim-paced animation clock (s), point-light and particle budgets (quality) */
  animTime?: number;
  lightBudget?: number;
  particleBudget?: number;
}

const _m4 = new Matrix4();
const _m4b = new Matrix4();
const _q = new Quaternion();
const _v = new Vector3();

export class PlanetVisual {
  readonly id: number;
  readonly group = new Group();
  readonly fields: FieldTextures;
  readonly lod: ChunkLOD;
  readonly atmo = new AtmosphereModel();
  readonly uniforms: PlanetShaderUniforms;
  readonly terrainMats: MeshStandardMaterial[] = [];
  /** PERF s22 `?tcache=1`: the terrain material cache (null: off) and its bake program */
  tcache: TerrainCache | null = null;
  private tcacheMat: MeshStandardMaterial | null = null;
  /** PERF s19 `?zpre=1`: per level, the terrain material's depth-only twin (same vertex shader) */
  private zpreMats: MeshStandardMaterial[] = [];
  readonly depthMats: ShaderMaterial[] = [];
  readonly waterMats: ShaderMaterial[] = [];
  cloudCube: DirFieldCube | null = null;
  /** (stage 1) the water sheets' own, coarser lattice (seasheet.ts) */
  readonly seaSheet = new SeaSheet();
  /** last frame's body → clip transform (water SSR reprojection) */
  private readonly prevBodyToClip = new Matrix4();
  hasClouds = false;
  cloudInner = 0;
  cloudOuter = 0;
  pv: PlanetView;
  private cloudStamp = '';
  private kind = '';
  readonly vegetation: Vegetation;
  readonly groundCover: GroundCover;
  /** buildings, people, animals, roads, night lights, fire and smoke */
  readonly life: LifeLayer;
  /** camera position in the body frame (m) — updated per frame */
  readonly camBody = new Vector3();
  altitude = 1e9;
  /** ARC §10: the river running brown before (and during) a flood — the water shader's silt zones */
  private readonly silt = makeSiltState();
  private siltTime = -1;

  /** (stage 1, airlessmap.ts) the far picture of a cratered world without air; what it needs this frame; its share */
  airless: AirlessMap | null = null;
  private airlessWant = false;
  private airlessK = 0;
  private airlessSeen = false;
  private airlessFrame = 0;
  private airlessH = 0;

  constructor(pv: PlanetView, deps: PlanetVisualDeps) {
    this.id = pv.id;
    this.pv = pv;
    this.group.name = `planet-${pv.id}`;
    this.group.matrixAutoUpdate = true;
    this.fields = new FieldTextures(pv);
    this.uniforms = makePlanetUniforms();
    const u = this.uniforms;
    u.uFieldA.value = this.fields.tex.A; u.uFieldN.value = this.fields.tex.N; u.uFieldM0.value = this.fields.tex.M0;
    u.uFieldM1.value = this.fields.tex.M1; u.uFieldV.value = this.fields.tex.V; u.uFieldC.value = this.fields.tex.C;
    u.uFieldS.value = this.fields.tex.S; u.uFieldF.value = this.fields.tex.F; u.uFieldG.value = this.fields.tex.G;
    u.uFieldD.value = this.fields.tex.D; u.uFieldO.value = this.fields.tex.O; u.uFieldW.value = this.fields.tex.W;
    // atmosphere, cloud and shadow uniforms are shared by reference
    const atmoU = this.atmo.uniforms as unknown as Record<string, IUniform>;
    for (const k of Object.keys(atmoU)) u[k] = atmoU[k];
    for (const [k, v] of Object.entries(deps.clouds.shared)) u[k] = v as IUniform;
    for (const [k, v] of Object.entries(deps.shadows.uniforms)) u[k] = v as IUniform;
    // a private copy of the shadow switch: only the primary planet samples the cascades
    u.uShadowOn = { value: 0 };
    const sharedRec = u as Record<string, IUniform>;
    // (before any material is made: the water materials copy the shared uniforms by reference)
    sharedRec.uSilt = { value: Array.from({ length: SILT_MAX }, () => new Vector4()) };
    sharedRec.uSiltK = { value: new Array<number>(SILT_MAX).fill(0) };
    const mats = {
      terrain: (level: number) => this.terrainMat(level, sharedRec, deps),
      water: (level: number) => { this.terrainMat(level, sharedRec, deps); return this.waterMats[level]; },
    };
    const self = this;
    this.lod = new ChunkLOD(pv.grid, pv.noise, pv.params.radius, this.group, mats, {
      get surface() { return self.pv.fields.get('surface') ?? null; },
      get grad() { return self.pv.ground.grad ?? null; },
      waterLevel: this.fields.waterLevel,
      waterDepth: this.fields.waterDepth,
      get lava() { return self.pv.fields.get('lava') ?? null; },
      get geomVersion() { return self.fields.geomVersion; },
      // (shadowlattice.ts) what the vertex shader reads, on this side (the arrays change when a packing job lands)
      get shape() { const t = self.fields.tex; return { A: t.A.image.data as Float32Array, G: t.G.image.data as Float32Array, D: t.D.image.data as Float32Array, M1: t.M1.image.data as Float32Array }; },
    // (the noise seed lets the patch building worker make the same Noise3: terrain builds leave the main thread)
    }, { seed: pv.seed });
    if (SH_STEP) this.lod.castMat = (level) => { this.terrainMat(level, sharedRec, deps); return this.depthMats[level]; };
    if (TCACHE) {
      // (before the first material compiles: the terrain programs take the cache's samplers from the shared uniforms)
      this.tcacheMat = makeTerrainBakeMaterial(sharedRec);
      this.tcache = new TerrainCache(this.lod, sharedRec, this.fields.tex, pv.grid.count, this.tcacheMat,
        (level) => this.terrainMat(level, sharedRec, deps).userData.uMorph as IUniform<Vector4>);
    }
    this.vegetation = new Vegetation(sharedRec);
    this.group.add(this.vegetation.group);
    this.groundCover = new GroundCover(sharedRec);
    this.group.add(this.groundCover.group);
    this.life = new LifeLayer(sharedRec);
    this.group.add(this.life.group);
    this.sync(pv);
  }

  private terrainMat(level: number, shared: Record<string, IUniform>, deps: PlanetVisualDeps): MeshStandardMaterial {
    while (this.terrainMats.length <= level) {
      const L = this.terrainMats.length;
      const m = makeTerrainMaterial(shared, L);
      this.terrainMats.push(m);
      this.depthMats.push(makeTerrainDepthMaterial(shared, m));
      if (ZPRE) this.zpreMats.push(makeTerrainZpreMaterial(shared, m));
      this.waterMats.push(makeOceanMaterial(shared, m.userData.uMorph as IUniform, deps.waterScene));
    }
    return this.terrainMats[level];
  }

  /** pull new snapshot data: field textures, air, palette, cloud cover */
  sync(pv: PlanetView): void {
    this.pv = pv;
    if (this.life) { const lf = this.life.lightField(); this.fields.setLight(lf.data, lf.version); }
    this.fields.update();
    const p = pv.params;
    this.atmo.configure(p.radius, p.atmosphere, p.kind);
    const u = this.uniforms;
    u.uRadius.value = p.radius;
    u.uSeaLevel.value = p.seaLevel;
    // airless worlds get no sky fill at all (hard black shadows, CONTRACT §16.1); with air, a faint night airglow
    if (this.atmo.has) u.uNightAmbient.value.set(0.004, 0.006, 0.012);
    else u.uNightAmbient.value.set(0.0004, 0.0005, 0.0007);
    if (p.kind !== this.kind) {
      this.kind = p.kind;
      u.uKind.value = kindCode(p.kind);
      const pal = paletteFor(p.kind);
      u.uRockA.value.copy(pal.rockA); u.uRockB.value.copy(pal.rockB); u.uSandCol.value.copy(pal.sand); u.uRegolith.value.copy(pal.regolith);
    }
    // clouds exist where there is air and a cloud field with anything in it
    const thick = this.atmo.thickness;
    this.cloudInner = p.radius + thick * 0.3;
    this.cloudOuter = p.radius + thick * 0.7;
    (u.uCloudShell.value as { x: number; y: number }).x = this.cloudInner;
    (u.uCloudShell.value as { x: number; y: number }).y = this.cloudOuter;
    const cloud = pv.fields.get('cloud') ?? null;
    const stamp = `${pv.fieldVersion.get('cloud') ?? 0}|${pv.fieldVersion.get('precip') ?? 0}|${p.cloudiness}`;
    if (this.atmo.has && cloud && stamp !== this.cloudStamp) {
      this.cloudStamp = stamp;
      if (!this.cloudCube) this.cloudCube = new DirFieldCube(pv.grid, 96);
      const precip = pv.fields.get('precip') ?? null;
      // R: coverage (+ global cloudiness bias), G: storm strength from precipitation (mm/h)
      const bias = (p.cloudiness - 0.5) * 0.3;
      this.cloudCube.update([cloud, precip, null, null], [1, 1 / 8, 1, 1], [bias, 0, 0, 0]);
      let any = false;
      for (let i = 0; i < cloud.length; i += 7) if (cloud[i] > 0.05) { any = true; break; }
      this.hasClouds = any || p.cloudiness > 0.6;
      u.uCloudCov.value = this.cloudCube.texture;
    }
    if (!this.atmo.has) this.hasClouds = false;
    u.uCloudOn.value = this.hasClouds ? 1 : 0;
  }

  /** place the group, update per-frame uniforms, select LOD patches */
  frameUpdate(ctx: PlanetFrameContext): void {
    const pv = this.pv;
    const g = this.group;
    g.quaternion.set(pv.quat[0], pv.quat[1], pv.quat[2], pv.quat[3]);
    g.position.set(-ctx.camRel.x, -ctx.camRel.y, -ctx.camRel.z);
    g.updateMatrixWorld(true);
    _q.copy(g.quaternion).invert();
    this.camBody.copy(ctx.camRel).applyQuaternion(_q);
    this.altitude = this.camBody.length() - pv.params.radius - Math.max(0, pv.params.seaLevel);
    const u = this.uniforms;
    u.uCamBody.value.copy(this.camBody);
    _v.copy(ctx.sunDirWorld).applyQuaternion(_q);
    u.uSunDirBody.value.copy(_v);
    // view-space sun and body → view rotation
    _m4.multiplyMatrices(ctx.camWorldInverse, g.matrixWorld);
    (u.uBodyToView.value as Matrix3).setFromMatrix4(_m4);
    // SSR reprojection: view → body (inverse of this frame's body → view) → last frame's clip; then remember this
    // frame's body → clip for the next one
    (u.uViewToPrevClip.value as Matrix4).copy(this.prevBodyToClip).multiply(_m4b.copy(_m4).invert());
    this.prevBodyToClip.multiplyMatrices(ctx.proj, _m4);
    u.uSunDirView.value.copy(ctx.sunDirWorld).transformDirection(ctx.camWorldInverse);
    this.atmo.setSun(ctx.sunE.x, ctx.sunE.y, ctx.sunE.z);
    u.uTime.value = ctx.time % 3600;
    {
      const dt = this.siltTime < 0 ? 0 : Math.min(1, Math.max(0, ctx.time - this.siltTime));
      this.siltTime = ctx.time;
      const su = u as unknown as Record<string, IUniform>;
      updateSilt(this.silt, pv.disasters, pv.params.radius, dt, su.uSilt.value as Vector4[], su.uSiltK.value as number[]);
    }
    u.uYearFrac.value = ctx.yearFrac;
    // seasons swing with the axial tilt (full at ~17° and more; none on an upright world)
    u.uSeasonAmp.value = Math.min(1, Math.abs(pv.params.axialTilt ?? 0.41) / 0.3);
    u.uShadowOn.value = ctx.primary && ctx.shadows ? 1 : 0;
    // LOD
    this.lod.setShadowCasting(ctx.primary && ctx.shadows);
    const wind = (this.waterMats[0]?.uniforms.uWind.value as number | undefined) ?? 1;
    this.lod.select({
      camBody: this.camBody, frustum: ctx.frustum, bodyToWorld: g.matrixWorld, K: ctx.K, frame: ctx.frame, buildBudget: ctx.budget, buildMs: ctx.buildMs,
      sea: 2.2 * wind, tide: (u.uTide.value as Vector4).w,
    });
    if (SEA_STEP) this.seaSheet.update(this.lod, this.camBody, 0.5 * (ctx.renderH ?? 1080) * ctx.proj.elements[5], {
      surface: pv.fields.get('surface') ?? null, waterLevel: this.fields.waterLevel, waterDepth: this.fields.waterDepth, geomVersion: this.fields.geomVersion,
      flow: this.fields.tex.F.image.data as Float32Array, wind: this.fields.tex.D.image.data as Float32Array,
    }, wind, (u.uTide.value as Vector4).w);
    // trees near the camera (primary planet only)
    const veg = this.vegetation;
    veg.range = VEG_RANGE_PROBE > 0 && ctx.vegRange > 0 ? VEG_RANGE_PROBE : ctx.vegRange;
    veg.density = ctx.vegDensity;
    veg.enabled = ctx.primary && ctx.vegRange > 0;
    veg.setShadowCasting(ctx.primary && ctx.shadows);
    veg.yearFrac = ctx.yearFrac;
    if (ctx.renderH) { veg.pxPerRad = 0.5 * ctx.renderH * ctx.proj.elements[5]; if (ctx.primary) PX_PER_RAD.value = veg.pxPerRad; }
    veg.update(pv, this.camBody, ctx.frame);
    this.groundCover.enabled = ctx.primary && ctx.grass;
    this.groundCover.yearFrac = ctx.yearFrac;
    this.groundCover.update(pv, this.camBody, ctx.frame);
    this.life.update({
      pv, camBody: this.camBody, frame: ctx.frame, time: ctx.time, animTime: ctx.animTime ?? ctx.time, primary: ctx.primary,
      shadows: ctx.primary && ctx.shadows, lightBudget: ctx.lightBudget ?? 8, particleBudget: ctx.particleBudget ?? 20000, crowdDensity: ctx.vegDensity,
      pxPerRad: ctx.viewH ? 0.5 * ctx.viewH * ctx.proj.elements[5] : 0,
    });
    (u.uVegFade.value as { x: number; y: number }).x = veg.nearGroup.visible ? veg.fade.value.x : 1e9;
    (u.uVegFade.value as { x: number; y: number }).y = veg.nearGroup.visible ? veg.fade.value.y : 1e9 + 1;
    {
      // PERF s12 (owner: far trees must read like the near trees): with the far-tree layer drawing, the trees stand out
      // to where a typical tree (14 m) is 6 -> 3 px tall, so the ground under them is their forest floor (as under the
      // near trees), not the canopy stand-in, which painted a green carpet under the far hulls
      const cf = u.uCanopyFade.value as { x: number; y: number };
      if (veg.farGroup.visible && veg.pxPerRad > 0) {
        cf.x = (14 * veg.pxPerRad) / FAR_PX.out[1];
        cf.y = (14 * veg.pxPerRad) / FAR_PX.out[0];
      } else { cf.x = (u.uVegFade.value as { x: number }).x; cf.y = (u.uVegFade.value as { y: number }).y; }
    }
    for (let L = 0; L < this.terrainMats.length; L++) {
      const [full, start] = this.lod.morphRange(L, ctx.K);
      const m = this.terrainMats[L].userData.uMorph as IUniform<{ set(x: number, y: number, z: number, w: number): void }>;
      m.value.set(full, start, this.lod.skirtDepth(L), this.lod.silK);
    }
    if (MOONMAP) this.airlessFrameUpdate(ctx);
    // PERF s22 `?tcache=1`: which drawn patches read their tile this frame, and what is to bake (tcache.ts)
    if (this.tcache && ctx.renderH) this.tcache.update(this.camBody, 0.5 * ctx.renderH * ctx.proj.elements[5], ctx.frame, u.uSunDirBody.value as Vector3, ctx.yearFrac, ctx.primary,
      0.5 * ctx.renderH, 0.5 * ctx.renderH * ctx.proj.elements[5] / ctx.proj.elements[0]);
  }

  /** the far picture of the primary world while it has no air: its uniforms, and letting it go (airlessmap.ts) */
  private airlessFrameUpdate(ctx: PlanetFrameContext): void {
    const u = this.uniforms, p = this.pv.params;
    const want = ctx.primary && !this.atmo.has && IMPACTS[p.kind] !== undefined && !!this.pv.fields.get('surface');
    if (!want) {
      // (a world seen beside another one first takes its far picture over a second and a half, not in one frame)
      if (!ctx.primary) this.airlessSeen = true;
      if (this.airless) { this.airless.dispose(); this.airless = null; }
      this.airlessK = 0;
    } else if (this.airless) {
      const gap = ctx.frame - this.airlessFrame;
      this.airlessK = this.airlessSeen && gap < 4 ? Math.min(1, this.airlessK + 1 / 48) : 1;
      if (this.airlessK >= 1) this.airlessSeen = false;
    }
    this.airlessFrame = ctx.frame;
    this.airlessWant = want;
    this.airlessH = ctx.renderH ?? 720;
    const map = this.airless, k = map ? Math.round(this.airlessK * 8) / 8 : 0;
    u.uCoverT.value = map ? map.target!.texture : u.uCloudCov.value;
    (u.uAirless.value as Vector4).set(k, map ? map.texel : 1, k > 0 ? 0.02 * (ctx.sunE.x + ctx.sunE.y + ctx.sunE.z) / 3 : 0, 0);
    // (the relief is thirty times the Moon's: from orbit it is drawn at an eighth, so the disc is round)
    const t = Math.min(1, Math.max(0, (this.altitude / p.radius - 1) / 1.4));
    (u.uAirlessV.value as { set(x: number, y: number): void }).set(map ? this.airlessK * 0.88 * t * t * (3 - 2 * t) : 0, p.radius + (map ? map.impacts.mean : 0));
  }

  /** PERF s22 `?tcache=1`: this frame's tile bakes (Renderer: after the shadow pass, before the scene pass) */
  bakeTerrainCache(renderer: WebGLRenderer, camera: Camera): void {
    if (this.airlessWant) {
      const pv = this.pv;
      this.airless ??= new AirlessMap(pv.seed, pv.params.kind, pv.grid, pv.params.radius, pv.fields.get('surface')!, pv.fields.get('ash') ?? null);
      this.airless.update(renderer, this.airlessH);
    }
    this.tcache?.bake(renderer, camera);
  }

  /** a planet that is not the primary one holds no tile arrays (Renderer, each frame; tcache.ts idle) */
  idleTerrainCache(renderer: WebGLRenderer): void {
    this.tcache?.idle(renderer);
  }

  /** fire, smoke and embers over the composited image (Renderer, after the atmosphere): see render/fx/particles.ts */
  renderFx(renderer: WebGLRenderer, scene: Scene, camera: Camera, target: WebGLRenderTarget | null, depth: Texture, w: number, h: number): void {
    this.life.renderFx(renderer, scene, camera, target, depth, w, h);
  }

  /** swap the visible casters to / from their depth materials (shadow pass) */
  swapDepth(depth: boolean): void {
    this.vegetation.swapDepth(depth);
    this.life.swapDepth(depth);
    for (const p of this.lod.selected) {
      if (!p.mesh) continue;
      p.mesh.material = depth ? this.depthMats[p.level] : this.terrainMats[p.level];
    }
  }

  /** PERF s19 `?zpre=1`: swap the terrain to / from its depth-only twins (the prepass) */
  swapZpre(on: boolean): void {
    for (const p of this.lod.selected) {
      if (!p.mesh) continue;
      p.mesh.material = on ? this.zpreMats[p.level] : this.terrainMats[p.level];
    }
  }

  dispose(): void {
    this.tcache?.dispose();
    this.airless?.dispose();
    this.seaSheet.dispose();
    this.tcacheMat?.dispose();
    for (const m of this.zpreMats) m.dispose();
    this.lod.dispose();
    this.vegetation.dispose();
    this.groundCover.dispose();
    this.life.dispose();
    this.fields.dispose();
    this.atmo.dispose();
    this.cloudCube?.dispose();
    for (const m of [...this.terrainMats, ...this.depthMats, ...this.waterMats]) m.dispose();
  }
}
