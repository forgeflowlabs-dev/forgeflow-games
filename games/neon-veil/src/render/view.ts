// The 3D view: renderer, sky, city, ships, effects, camera rig, hangar stage, adaptive quality.
import {
  ACESFilmicToneMapping, AdditiveBlending, CylinderGeometry, Color, DirectionalLight, Group, HemisphereLight, Mesh, MeshStandardMaterial, PerspectiveCamera, PMREMGenerator, PointLight,
  Quaternion, Scene, ShaderMaterial, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer, MeshBasicMaterial,
} from 'three';
import { City } from '../sim/city';
import { HULLS, PAINTS, TRAILS, type SkyId } from '../sim/config';
import { forwardOf } from '../sim/flight';
import type { Settings } from '../sim/save';
import type { Ship, SimEvent } from '../sim/types';
import type { Sim } from '../sim/sim';
import { CityView } from './cityview';
import { FX, Ribbon } from './fx';
import { WorldMarks } from './world';
import { buildShipModel, buildTurretModel, type ShipModel } from './hulls';
import { Post, TIER_NAMES, type Tier } from './post';
import { SKY_PRESETS, applySkyPreset, makeSkyDome, skyUniforms, type SkyPreset } from './sky';

export const PALETTES = {
  off: { ally: 0x2fe8ff, enemy: 0xff2e6e, neutral: 0xffc040 },
  deuter: { ally: 0x3d9bff, enemy: 0xffb020, neutral: 0xe8e8ff },
  protan: { ally: 0x3d9bff, enemy: 0xffb020, neutral: 0xe8e8ff },
  tritan: { ally: 0x22e0a0, enemy: 0xff3a9a, neutral: 0xffffff },
} as const;

interface ShipObj { root: Group; model: ShipModel; ribbons: Ribbon[]; bubble: Mesh; bubbleT: number; id: number; color: number; kind: string; lastPos: Vector3; smokeT: number }
const _v = new Vector3(), _w = new Vector3(), _u = new Vector3(), _q = new Quaternion(), UP = new Vector3(0, 1, 0);

export class View {
  renderer: WebGLRenderer;
  scene = new Scene();
  camera = new PerspectiveCamera(72, 1, 0.5, 9000);
  post: Post;
  fx = new FX();
  city = new CityView();
  sky = makeSkyDome();
  sun = new DirectionalLight(0xffffff, 2);
  hemi = new HemisphereLight(0x9a63d0, 0x2a1030, 1);
  boomLight = new PointLight(0xff8040, 0, 420, 1.6);
  shipsGroup = new Group();
  marks = new WorldMarks();
  ships = new Map<number, ShipObj>();
  preset: SkyPreset = SKY_PRESETS.sunset;
  skyId: SkyId = 'sunset';
  settings!: Settings;
  tier: Tier = 2; autoTier = true;
  mode: 'game' | 'hangar' = 'hangar';
  cityObj: City | null = null;
  // hangar
  pad = new Group(); hangarShip: { model: ShipModel; root: Group; hull: string; paint: number } | null = null; hangarT = 0; hangarFocus = 0;
  // camera state
  camPos = new Vector3(); camLook = new Vector3(); camUp = new Vector3(0, 1, 0); fov = 72;
  trauma = 0; damageFlash = 0; killCamT = 0; killCamPos = new Vector3(); killCamTarget = new Vector3();
  cockpit = false;
  private w = 1; private h = 1; private pr = 1;
  private frameAvg = 16; private slowT = 0; private fastT = 0;
  private skyEnv: PMREMGenerator;
  private envOwner: Scene = new Scene();
  private sunScreen = new Vector3();
  private camVel = new Vector3(); private lastCam = new Vector3();
  private time = 0;
  private lightningT = 8; private flashV = 0;
  lastBoom = new Vector3();

  constructor(public canvas: HTMLCanvasElement) {
    this.renderer = new WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false, stencil: false });
    this.renderer.toneMapping = ACESFilmicToneMapping; this.renderer.toneMappingExposure = 1.05;
    this.renderer.setClearColor(0x05060c);
    this.scene.add(this.sky, this.sun, this.hemi, this.boomLight, this.city.group, this.fx.group, this.shipsGroup, this.marks.group, this.pad);
    this.scene.add(this.sun.target);
    this.post = new Post(this.renderer, this.scene, this.camera);
    this.skyEnv = new PMREMGenerator(this.renderer);
    this.buildPad();
    this.setSky('sunset');
  }

  // ---------------------------------------------------------------- settings / quality
  applySettings(s: Settings) {
    this.settings = s;
    this.fx.reduceFlash = s.reduceFlash;
    this.autoTier = s.quality === 'auto';
    if (!this.autoTier) this.tier = (['low', 'medium', 'high', 'ultra'].indexOf(s.quality) as Tier);
    this.applyTier();
    this.cockpit = s.cockpit;
  }
  private qualityParams() {
    const t = this.tier;
    return { cars: [60, 140, 240, 340][t], rain: [0, 1800, 3200, 5200][t], ads: t >= 1, beams: [0, 3, 5, 7][t] };
  }
  applyTier() {
    const dpr = window.devicePixelRatio || 1;
    this.pr = [0.7, 1, Math.min(dpr, 1.5), Math.min(dpr, 2)][this.tier];
    this.renderer.setPixelRatio(this.pr);
    this.post.setTier(this.tier, this.settings ? this.settings.bloom : 0.8);
    this.fx.quality = this.tier >= 1 ? 1 : 0;
    this.resize(this.w, this.h, true);
  }
  resize(w: number, h: number, force = false) {
    if (!force && w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.canvas.style.width = '100%'; this.canvas.style.height = '100%';
    this.post.resize(w, h, this.pr);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.fx.setViewport(h * this.pr, this.camera.fov);
  }
  tierName() { return TIER_NAMES[this.tier]; }
  private adapt(dtMs: number) {
    this.frameAvg += (dtMs - this.frameAvg) * 0.06;
    if (!this.autoTier) return;
    if (this.frameAvg > 34) { this.slowT += dtMs; this.fastT = 0; } else if (this.frameAvg < 17) { this.fastT += dtMs; this.slowT = 0; } else { this.slowT = 0; this.fastT = 0; }
    if (this.slowT > 2500 && this.tier > 0) { this.tier = (this.tier - 1) as Tier; this.slowT = 0; this.applyTier(); this.rebuildCityQuality(); }
    else if (this.fastT > 9000 && this.tier < 2) { this.tier = (this.tier + 1) as Tier; this.fastT = 0; this.applyTier(); this.rebuildCityQuality(); }
  }
  private rebuildCityQuality() { if (this.cityObj) this.city.rebuild(this.cityObj, this.preset, this.qualityParams(), this.rainOn, this.citySeed); }
  get fpsMs() { return this.frameAvg; }

  // ---------------------------------------------------------------- world
  rainOn = false; citySeed = 1;
  setSky(id: SkyId) {
    this.skyId = id; this.preset = SKY_PRESETS[id];
    applySkyPreset(this.preset);
    const p = this.preset;
    this.sun.color.setHex(p.sunColor); this.sun.intensity = p.sunI; this.sun.position.set(...p.sunDir).multiplyScalar(1000);
    this.hemi.color.setHex(p.hemiSky); this.hemi.groundColor.setHex(p.hemiGround); this.hemi.intensity = p.hemiI;
    this.renderer.toneMappingExposure = p.exposure;
    this.city.applyPreset(p);
    // environment map from the sky dome so hulls reflect the right colours
    this.envOwner.clear();
    const dome = new Mesh(this.sky.geometry, this.sky.material); this.envOwner.add(dome);
    const rt = this.skyEnv.fromScene(this.envOwner, 0, 1, 9000);
    this.scene.environment = rt.texture;
  }
  loadWorld(city: City, sky: SkyId, rain: boolean, seed: number) {
    this.cityObj = city; this.rainOn = rain; this.citySeed = seed;
    this.setSky(sky);
    this.city.rebuild(city, this.preset, this.qualityParams(), rain, seed);
  }

  // ---------------------------------------------------------------- hangar stage
  private buildPad() {
    const base = new Mesh(new CylinderGeometry(26, 28, 3, 40), new MeshStandardMaterial({ color: 0x0b0e18, metalness: 0.9, roughness: 0.25 }));
    base.position.y = -1.6; this.pad.add(base);
    for (const [r, c] of [[24, 0x20e8ff], [17, 0xff2bd6], [10, 0x20e8ff]] as [number, number][]) {
      const t = new Mesh(new TorusGeometry(r, 0.18, 6, 80).rotateX(Math.PI / 2), new MeshBasicMaterial({ color: new Color(c).multiplyScalar(3) }));
      t.position.y = 0.05; this.pad.add(t);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.78;
      const pole = new Mesh(new CylinderGeometry(0.4, 0.5, 14, 8), new MeshStandardMaterial({ color: 0x0b0e18, metalness: 0.9, roughness: 0.4 }));
      pole.position.set(Math.cos(a) * 30, 6, Math.sin(a) * 30); this.pad.add(pole);
      const lamp = new Mesh(new SphereGeometry(1.1, 10, 8), new MeshBasicMaterial({ color: new Color(i % 2 ? 0xff2bd6 : 0x20e8ff).multiplyScalar(4) }));
      lamp.position.set(Math.cos(a) * 30, 13.5, Math.sin(a) * 30); this.pad.add(lamp);
    }
    this.pad.visible = false;
  }
  private colorFor(s: { team: number; kind: string; tag?: string }, me: boolean): number {
    const pal = PALETTES[this.settings?.palette ?? 'off'];
    if (me) return PAINTS[this.paintIndex]?.hex ?? PAINTS[0].hex;
    if (s.kind === 'freighter') return pal.neutral;
    return s.team === 0 ? pal.ally : pal.enemy;
  }
  paintIndex = 0;
  setPaint(i: number) { this.paintIndex = i; }

  showHangar(hullId: string, paintIdx: number) {
    this.mode = 'hangar'; this.pad.visible = true; this.shipsGroup.visible = false;
    this.fx.clear();
    if (!this.hangarShip || this.hangarShip.hull !== hullId) {
      if (this.hangarShip) { this.pad.remove(this.hangarShip.root); }
      const model = buildShipModel(hullId, PAINTS[paintIdx].hex);
      const root = new Group(); root.add(model.group); root.scale.setScalar(2.2); this.pad.add(root);
      this.hangarShip = { model, root, hull: hullId, paint: paintIdx };
    }
    this.hangarShip.model.setPaint(PAINTS[paintIdx].hex); this.hangarShip.paint = paintIdx;
    this.hangarShip.root.visible = true;
  }
  hideHangar() { this.pad.visible = false; if (this.hangarShip) this.hangarShip.root.visible = false; this.shipsGroup.visible = true; }
  hangarPos = new Vector3(0, 168, 0);

  // ---------------------------------------------------------------- game session
  startGame(sim: Sim) {
    this.mode = 'game'; this.hideHangar();
    for (const o of this.ships.values()) this.shipsGroup.remove(o.root);
    for (const o of this.ships.values()) for (const r of o.ribbons) this.fx.group.remove(r.mesh);
    this.ships.clear(); this.fx.clear(); this.marks.clear();
    this.paintIndex = Math.max(0, PAINTS.findIndex((p) => p.hex === PAINTS[this.paintIndex]?.hex));
    this.killCamT = 0; this.trauma = 0; this.damageFlash = 0;
    const p = sim.player; if (p) { this.camPos.copy(p.f.pos).add(_v.set(0, 8, 24).applyQuaternion(p.f.quat)); this.camLook.copy(p.f.pos); }
  }

  private makeShipObj(s: Ship, sim: Sim): ShipObj {
    const me = s === sim.player;
    const color = this.colorFor(s, me);
    let model: ShipModel;
    if (s.kind === 'turret') model = buildTurretModel(color, s.tag === 'emitter');
    else model = buildShipModel(s.hull.id, color, {});
    const root = new Group(); root.add(model.group);
    const bubble = new Mesh(new SphereGeometry(1, 20, 14), new ShaderMaterial({
      uniforms: { uA: { value: 0 }, uCol: { value: new Color(color).multiplyScalar(1.4) } }, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vN; varying vec3 vV; uniform float uA; uniform vec3 uCol; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 1.8); gl_FragColor = vec4(uCol * (f * 1.6 + 0.12) * uA, (f + 0.1) * uA); }`,
    }));
    bubble.scale.setScalar(s.hull.radius * 1.9); bubble.visible = false; root.add(bubble);
    this.shipsGroup.add(root);
    const ribbons: Ribbon[] = [];
    if (s.kind !== 'turret' && model.engines.length) {
      const n = Math.min(2, model.engines.length);
      const tcol = me ? TRAILS[Math.max(0, this.settings ? trailIdx(this.trailId) : 0)].hex : color;
      for (let i = 0; i < n; i++) { const r = new Ribbon(s.hull.id === 'leviathan' ? 20 : 26); r.color.setHex(tcol).multiplyScalar(1.2); r.width = s.hull.radius * 0.07; this.fx.group.add(r.mesh); ribbons.push(r); }
    }
    return { root, model, ribbons, bubble, bubbleT: 0, id: s.id, color, kind: s.kind, lastPos: s.f.pos.clone(), smokeT: 0 };
  }
  trailId = 'cyan';

  private syncShips(sim: Sim, dt: number) {
    const seen = new Set<number>();
    for (const s of sim.ships) {
      let o = this.ships.get(s.id);
      if (!s.alive) { if (o) { o.root.visible = false; for (const r of o.ribbons) { r.reset(); r.mesh.visible = false; } } continue; }
      if (!o) { o = this.makeShipObj(s, sim); this.ships.set(s.id, o); }
      seen.add(s.id);
      o.root.visible = true;
      const isMe = s === sim.player;
      o.root.position.copy(s.f.pos); o.root.quaternion.copy(s.f.quat);
      if (s.kind === 'turret') {
        if (o.model.barrel) { _v.copy(s.turretAim).normalize(); o.model.barrel.quaternion.setFromUnitVectors(_w.set(0, 0, -1), _v); }
        if (s.parent >= 0) o.root.quaternion.copy(s.f.quat);
        continue;
      }
      if (isMe && this.cockpit && this.mode === 'game') o.root.visible = false;
      const spd = s.f.speed / s.hull.maxSpeed;
      const thr = 0.35 + Math.min(1.2, spd * 0.7) + (s.f.boosting ? 1.0 : 0);
      for (const g of o.model.glows) { const base = g.userData.len as number; g.scale.z = base * thr * (0.8 + Math.random() * 0.25); (g.material as MeshBasicMaterial).opacity = s.emp > 0 ? 0.15 : 0.55 + Math.min(0.4, thr * 0.2); }
      const t = this.time;
      o.model.navLights.forEach((m, i) => { m.visible = Math.sin(t * 5 + i * 3) > -0.2; });
      // ribbons
      o.ribbons.forEach((r, i) => {
        r.mesh.visible = true;
        _v.copy(o!.model.engines[i]).applyQuaternion(s.f.quat).add(s.f.pos);
        r.push(_v, dt); r.intensity = s.f.boosting ? 1.6 : 0.8 * Math.min(1, spd + 0.2); r.width = s.hull.radius * (s.f.boosting ? 0.22 : 0.12);
        r.update(this.camera.position, 0.55);
      });
      // aegis bubble
      o.bubbleT = Math.max(0, o.bubbleT - dt);
      const show = s.aegis > 0 || o.bubbleT > 0;
      o.bubble.visible = show;
      if (show) (o.bubble.material as ShaderMaterial).uniforms.uA.value = s.aegis > 0 ? 0.65 + 0.2 * Math.sin(t * 14) : o.bubbleT * 2;
      // damaged hulls burn and smoke
      const hr = s.hp / s.maxHp;
      if (hr < 0.45) {
        o.smokeT -= dt;
        if (o.smokeT <= 0) {
          o.smokeT = hr < 0.2 ? 0.03 : 0.08;
          this.fx.smoke.emit(s.f.pos.x, s.f.pos.y, s.f.pos.z, (Math.random() - 0.5) * 3, 2 + Math.random() * 2, (Math.random() - 0.5) * 3, 1.8, s.hull.radius * 0.5, s.hull.radius * 1.8, 0.12, 0.11, 0.13, hr < 0.2 ? 0.8 : 0.5, 0.6);
          if (hr < 0.2) this.fx.glow.emit(s.f.pos.x, s.f.pos.y, s.f.pos.z, 0, 0, 0, 0.3, s.hull.radius * 0.6, 0.2, 1, 0.5, 0.15, 0.8, 0);
        }
      }
      if (s.emp > 0 && Math.random() < 0.3) this.fx.sparks(s.f.pos, 1, [0.7, 0.6, 1], 12);
    }
    for (const [id, o] of this.ships) if (!seen.has(id) && !sim.ships.some((s) => s.id === id)) { this.shipsGroup.remove(o.root); for (const r of o.ribbons) this.fx.group.remove(r.mesh); this.ships.delete(id); }
  }

  // ---------------------------------------------------------------- events -> effects
  processEvents(events: SimEvent[], sim: Sim) {
    const pl = sim.player;
    for (const e of events) {
      switch (e.t) {
        case 'shot':
          if (e.weapon === 'cannon') this.fx.muzzle(e.pos, e.dir, [0.4, 2.4, 3]);
          else if (e.weapon === 'rocket') { this.fx.sparks(e.pos, 6, [1, 0.7, 0.3], 24); }
          break;
        case 'rail': this.fx.railBeam(e.from, e.to); if (pl && e.ship === pl.id) this.trauma = Math.min(1, this.trauma + 0.25); break;
        case 'explode': {
          this.fx.explosion(e.pos, e.radius, e.kind);
          this.lastBoom.copy(e.pos); this.boomLight.position.copy(e.pos); this.boomLight.color.set(e.kind === 'emp' ? 0x9a6bff : 0xff8040);
          if (pl) { const d = pl.f.pos.distanceTo(e.pos); if (e.radius > 6) this.trauma = Math.min(1, this.trauma + Math.max(0, 1 - d / (e.radius * 14)) * Math.min(1, e.radius / 30)); }
          break;
        }
        case 'emp': this.fx.empBurst(e.pos, 130); break;
        case 'hit': {
          const o = this.ships.get(e.victim);
          if (e.shield || (sim.shipById(e.victim)?.shield ?? 0) > 0) { if (o) o.bubbleT = 0.35; this.fx.sparks(e.pos, 4, [0.3, 0.8, 1], 16); }
          else this.fx.sparks(e.pos, 7, [1, 0.6, 0.2], 28);
          if (pl && e.victim === pl.id) { this.trauma = Math.min(1, this.trauma + Math.min(0.5, e.amount / 80)); this.damageFlash = Math.min(1, this.damageFlash + Math.min(0.8, e.amount / 50 + 0.2)); }
          break;
        }
        case 'crash': this.fx.sparks(e.pos, 22, [1, 0.8, 0.4], 50); if (pl && e.ship === pl.id) this.trauma = Math.min(1, this.trauma + 0.55); break;
        case 'shieldblock': { const o = this.ships.get(e.ship); if (o) o.bubbleT = 0.4; break; }
        case 'kill': {
          if (pl && e.victim === pl.id) {
            this.killCamT = 3.2; this.killCamPos.copy(pl.f.pos);
            const killer = sim.shipById(e.killer); this.killCamTarget.copy(killer ? killer.f.pos : pl.f.pos);
          }
          break;
        }
        default: break;
      }
    }
  }

  // ---------------------------------------------------------------- per-frame
  frame(dtReal: number, sim: Sim | null) {
    const dt = Math.min(0.1, dtReal);
    this.time += dt;
    this.adapt(dtReal * 1000);
    skyUniforms.uTime.value = this.time;
    // lightning
    if (this.preset.storm > 0) {
      this.lightningT -= dt;
      if (this.lightningT <= 0) { this.lightningT = 4 + Math.random() * 9; this.flashV = this.settings?.reduceFlash ? 0.25 : 1; }
      this.flashV = Math.max(0, this.flashV - dt * 3.2 * (Math.random() > 0.8 ? 0.2 : 1));
      skyUniforms.uFlash.value = this.flashV;
      this.sun.intensity = this.preset.sunI + this.flashV * 3;
      this.hemi.intensity = this.preset.hemiI + this.flashV * 1.2;
    }
    this.boomLight.intensity = this.fx.lightFlash * (this.settings?.reduceFlash ? 60 : 260);

    if (this.mode === 'game' && sim && sim.player) {
      this.syncShips(sim, dt);
      this.marks.update(sim, this.time);
      this.fx.drawProjectiles(sim.projectiles, this.time);
      this.updateCamera(dt, sim);
    } else {
      this.marks.clear(); this.updateHangarCamera(dt);
    }
    this.fx.update(dt, this.camera, this.time);
    this.camVel.copy(this.camera.position).sub(this.lastCam).divideScalar(Math.max(dt, 1e-3)); this.lastCam.copy(this.camera.position);
    this.city.update(this.time, this.camera.position, this.camVel, this.rainOn ? 1 : 0);
    this.sky.position.copy(this.camera.position);
    this.postUniforms(sim);
    this.renderer.info.autoReset = false; this.renderer.info.reset();
    this.post.render(dt);
  }

  private postUniforms(sim: Sim | null) {
    const u = this.post.final.uniforms;
    u.uTime.value = this.time;
    // sun position on screen for god rays
    _v.copy(skyUniforms.uSunDir.value).multiplyScalar(3000).add(this.camera.position).project(this.camera);
    const front = _w.copy(skyUniforms.uSunDir.value).dot(_u.set(0, 0, -1).applyQuaternion(this.camera.quaternion));
    u.uSun.value.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5);
    u.uSunVis.value = front > 0 ? Math.min(1, front * 2) * (this.preset.sunSize > 0.5 ? 1 : 0.5) : 0;
    const rm = this.settings?.reduceMotion ?? false;
    let radial = 0, heat = 0;
    if (this.mode === 'game' && sim?.player && sim.player.alive) {
      const p = sim.player, r = p.f.speed / p.hull.boostSpeed;
      radial = rm ? 0 : Math.max(0, (r - 0.55) * 0.22) + (p.f.boosting ? 0.1 : 0);
      if (p.f.boosting && !rm) {
        _v.set(0, 0, 6).applyQuaternion(p.f.quat).add(p.f.pos).project(this.camera);
        u.uHeat.value.set(_v.x * 0.5 + 0.5, _v.y * 0.5 + 0.5); heat = this.cockpit ? 0 : 0.9;
      }
    }
    u.uRadial.value += (radial - u.uRadial.value) * 0.15; u.uHeatAmt.value += (heat - u.uHeatAmt.value) * 0.2;
    this.damageFlash = Math.max(0, this.damageFlash - 0.016 * 1.6);
    u.uDamage.value = this.settings?.reduceFlash ? this.damageFlash * 0.4 : this.damageFlash;
    u.uVig.value = this.mode === 'game' ? 0.38 : 0.5;
    this.post.bloom.strength = 0.85 * (this.settings?.bloom ?? 0.8) * (this.preset.bloom) * (this.tier === 1 ? 0.9 : 1) * (1 + this.fx.flash * 0.6);
  }

  private updateCamera(dt: number, sim: Sim) {
    const p = sim.player, cam = this.camera, set = this.settings;
    const shakeMul = (set?.reduceMotion ? 0.15 : 1) * (set?.shake ?? 1);
    this.trauma = Math.max(0, this.trauma - dt * 1.3);
    const sh = this.trauma * this.trauma * shakeMul;
    if (!p.alive && this.killCamT > 0) {
      this.killCamT -= dt;
      const a = (3.2 - this.killCamT) * 0.55;
      const target = this.killCamPos;
      _v.set(Math.cos(a) * 46, 16 + Math.sin(a * 0.7) * 6, Math.sin(a) * 46).add(target);
      this.camPos.lerp(_v, 1 - Math.exp(-3 * dt)); this.camLook.lerp(this.killCamTarget.distanceTo(target) < 400 && this.killCamT > 1.2 ? _w.copy(this.killCamTarget).lerp(target, 0.6) : target, 1 - Math.exp(-4 * dt));
      cam.position.copy(this.camPos); cam.up.set(0, 1, 0); cam.lookAt(this.camLook); this.fov += (66 - this.fov) * 0.1;
    } else if (!p.alive) {
      cam.position.copy(this.camPos); cam.lookAt(this.camLook);
    } else if (this.cockpit) {
      forwardOf(p.f.quat, _u); _v.set(0, 0.62, -0.9).multiplyScalar(p.hull.radius / 3).applyQuaternion(p.f.quat).add(p.f.pos);
      cam.position.copy(_v); cam.quaternion.copy(p.f.quat);
      this.camPos.copy(_v); this.camLook.copy(p.f.pos).addScaledVector(_u, 40);
      const target = (set?.fov ?? 72) + 6 + (p.f.speed / p.hull.boostSpeed) * 12;
      this.fov += (target - this.fov) * (1 - Math.exp(-5 * dt));
    } else {
      const sp = p.f.speed / p.hull.boostSpeed;
      const back = 16 + sp * 8 + (p.f.boosting ? 4 : 0);
      _v.set(0, 5.2, back).applyQuaternion(p.f.quat).add(p.f.pos);
      this.camPos.lerp(_v, 1 - Math.exp(-(p.f.boosting ? 9 : 7) * dt));
      forwardOf(p.f.quat, _u); _w.copy(p.f.pos).addScaledVector(_u, 70);
      this.camLook.lerp(_w, 1 - Math.exp(-14 * dt));
      cam.position.copy(this.camPos);
      _u.set(0, 1, 0).applyQuaternion(p.f.quat);
      this.camUp.lerp(_u, 1 - Math.exp(-2.4 * dt)); this.camUp.lerp(UP, 0.5).normalize();
      cam.up.copy(this.camUp); cam.lookAt(this.camLook);
      const target = (set?.fov ?? 72) + sp * 14 + (p.f.boosting ? 8 : 0);
      this.fov += (target - this.fov) * (1 - Math.exp(-4 * dt));
    }
    if (sh > 0.0005) { cam.position.x += (Math.random() - 0.5) * 2.2 * sh; cam.position.y += (Math.random() - 0.5) * 2.2 * sh; cam.position.z += (Math.random() - 0.5) * 1.2 * sh; cam.rotation.z += (Math.random() - 0.5) * 0.05 * sh; }
    if (Math.abs(cam.fov - this.fov) > 0.05) { cam.fov = this.fov; cam.updateProjectionMatrix(); this.fx.setViewport(this.h * this.pr, cam.fov); }
  }

  private updateHangarCamera(dt: number) {
    this.hangarT += dt;
    const c = this.hangarPos;
    this.pad.position.copy(c);
    if (this.hangarShip) {
      const r = this.hangarShip.root; r.rotation.y += dt * 0.35; r.position.y = 6.5 + Math.sin(this.hangarT * 0.9) * 0.5;
    }
    const f = this.hangarFocus; // 0 = wide title shot, 1 = close hangar
    const a = this.hangarT * (f > 0.5 ? 0.08 : 0.05) + 0.6;
    const dist = 58 - f * 22, height = 14 - f * 5;
    this.camPos.set(c.x + Math.cos(a) * dist, c.y + height, c.z + Math.sin(a) * dist);
    this.camera.position.copy(this.camPos);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(c.x, c.y + 6.5, c.z);
    const fv = 52 - f * 8;
    if (Math.abs(this.camera.fov - fv) > 0.05) { this.camera.fov = fv; this.camera.updateProjectionMatrix(); this.fx.setViewport(this.h * this.pr, fv); }
    this.fov = fv;
  }
}

function trailIdx(id: string) { const i = TRAILS.findIndex((t) => t.id === id); return i < 0 ? 0 : i; }
void HULLS;
