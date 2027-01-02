// GENESIS — the Renderer (CONTRACT.md §15): WebGL2 + logarithmic depth, floating origin, every planet / sky / post
// pass per frame in the order of §15.2:
//   cloud weather + cloud-shadow bake (primary planet, only when its weather changed) → shadows (primary planet, near
//   the surface) → opaque scene into HDR (starfield, star, terrain, orbit lines) → scene copies → water → GTAO →
//   clouds (interleaved march + full-res resolve) → atmosphere composite per planet (far → near; the first one folds
//   in the AO) → god rays → bloom → exposure → lens flare + AgX + grade → FXAA + grain → canvas.
// Night: the brightest moon in the sky lights the primary planet (terrain direct light, clouds, a moonlit sky, the
// ambient of every other material) and the exposure meters down to moonlit ground.
// It reads the WorldView and a CameraPose; it never writes the world.

import { setCityLightsRenderer } from './planet/citylights.ts';
import { siltLensClear } from './planet/silt.ts';
import {
  Frustum, Matrix3, Matrix4, MeshBasicMaterial, NoToneMapping, PerspectiveCamera, Quaternion, Scene, Vector2, Vector3, Vector4, WebGLRenderer, type IUniform, type Texture, type WebGLRenderTarget,
} from 'three';
import { depthClamp, enableConservativeDepth, enableOrthoDepth, ZCONS } from './shaders/zcons.ts';
import { CAM_FAR, CAM_NEAR, REVZ, chooseDepthMode, confirmDepthMode, frustumFromProjection } from './shaders/revz.ts';
import type { WorldView, PlanetView } from '../client/worldview.ts';
import { PlanetVisual } from './planet/planetview.ts';
import { triStats } from './tristats.ts';
import { OVERDRAW, VZPRE, ZPRE, ZPRE_LAYER, overdrawPatch } from './overdraw.ts';
import { ensureTNoise } from './planet/noisetex.ts';
import { syncPlanetVisuals } from './planet/planetsync.ts';
import { SH_CACHE, SunShadows } from './planet/lights.ts';
import { DEEPBED } from './planet/terrainmat.ts';
import { WSPILL } from './planet/terrainvert.glsl.ts';
import { makeWaterSceneUniforms } from './planet/ocean.ts';
import { PATCH_RES } from './planet/chunks.ts';
import { capGap, shadowReach } from './planet/shadowreach.ts';
import { CullPass, cascadePass, slabSlack } from './planet/shadowcull.ts';
import { AtmospherePass, DUSK_SKY } from './sky/atmosphere.ts';
import { BOLT_LIGHT, flashOnLand } from './fx/boltlight.ts';
import { CloudPass, type CloudStorm } from './sky/clouds.ts';
import { BASE_PACK } from '../data/index.ts';
import { StarVisual } from './sky/star.ts';
import { NIGHT_SKY, Starfield } from './sky/starfield.ts';
import { MoonDiscs, wantsDisc } from './sky/moondisc.ts';
import { OrbitLines } from './orbitlines.ts';
import { FullscreenQuad, PASS_MATERIALS } from './post/fsquad.ts';
import { PostPipeline, type PostSettings, type SunScreen } from './post/pipeline.ts';
import { GtaoPass, aoFor } from './post/gtao.ts';
import { UPSCALE, UPSCALE_K, UPSCALE_MSAA, Upscaler, enableUpscaleDetail } from './post/upscale.ts';
import { FX_EXPOSURE } from './fx/particles.ts';
import { QUALITY, farViewQuality, type Quality, type QualityName } from './quality.ts';
import { nearestPlanet, sunIlluminance, type CameraPose } from './frame.ts';
import { blackbody } from '../client/orbits.ts';
import { GodFx } from './fx/godfx.ts';
import { HDR_MERGE } from './fx/decals.ts';
import { ShipLayer, type ShipPlanetRef } from './life/ships.ts';
import { applyLaunchShake } from './fx/launch.ts';
import { PhotoPost } from './camera/photo.ts';
import { WorldFx, type WorldPlanetRef } from './fx/worlds.ts';
import { perfmon } from './perfmon.ts';
import { gpuMem } from './gpumem.ts';
import { ringTick, setRingGL } from './bufring.ts';
import { flushUploads, setUploadGL, uploadFrameBegin } from './uploadsched.ts';
import { SCAN_STATE, startScans } from './gen/scans.ts';
import { SCANS } from './planet/scanground.ts';
import { BOOT_PROBES, GPU_PROBE, probeGpu, probeLine, type ProbeResult } from './gpuprobe.ts';
import { perfList, perfNum, perfSwitch, perfSwitchNote } from './perfswitch.ts';
import { bootTrace } from './boot.ts';
// PERF s12 BISECTION switches (owner's M5 is GPU-bound: ~100x per pixel vs Vale). Each turns a heavy pass / feature
// OFF for an A/B run only (`?msaa=0`, `?clouds=0`, ...); all default ON (the game's look), and the perf report header
// prints their effective values. NOT quality settings: diagnostics.
const SW_MSAA = perfSwitch('msaa');
const SW_CLOUDS = perfSwitch('clouds');
const SW_WATER = perfSwitch('water');
/**
 * PERF s23 (Mac isolation of the water pass; timing switches, the water's look changes): `?wcopy=0` skips the colour /
 * linear-depth copies for the water (the water then samples neither: ocean.ts NOSCENE); `?wsingle=1` draws the water
 * INSIDE the opaque pass (same render, no second MSAA load/store/resolve of hdr; the copies still run, the water
 * samples none of them). Also the problem-3 test: the water then depth-tests against the terrain in the same pass.
 */
const SW_WCOPY = perfSwitch('wcopy');
const SW_WSINGLE = perfSwitch('wsingle', false);
const SW_GTAO = perfSwitch('gtao');
/** (stage 1) no ambient occlusion for ground the water hides */
const SW_AOWATER = perfSwitch('aowater');
const SW_ATMO = perfSwitch('atmo');
// (GPU-HUNT-PLAN §2) more bisection switches, all default = unchanged:
const SW_SHADOWS = perfSwitch('shadows');
const SW_SCENE = perfSwitch('scene');
const SW_FLAT = perfSwitch('flat', false);
const SW_FX = perfSwitch('fx');
const SW_HIDE = perfList('hide');
const P_RSCALE = perfNum('rscale');
const P_ATMOSTEPS = perfNum('atmosteps');
const P_CLOUDSTEPS = perfNum('cloudsteps');
// cheap fix (GPU-HUNT-PLAN §1): after the last pass into the MSAA hdr its multisampled colour + depth are invalidated
// (every later reader uses the resolved texture): a tile GPU need not store them. `?invalidate=0` = off
const SW_INVALIDATE = perfSwitch('invalidate');
/** PERF s15 cut #6 (post/gtao.ts): full-res raw AO in the scene copy (idle until the copy for the water) */
const SW_AOALIAS = perfSwitch('aoalias');
/** PERF s15 cut #7 (post/gtao.ts): the blurred AO in atmoB when an atmosphere composite follows */
const SW_AOBLUR = perfSwitch('aoblur');
let _flatMat: MeshBasicMaterial | null = null;
import { flushTextureUploads, installSpanUploads, installTexturePreUpload, wantSpanUploads } from './upload.ts';
import { ssrMaskUpdate } from './planet/oceanfast.ts'; // PERF s25c hook (wfast=3 SSR land mask)
import { PAGE_RELEASE_STATE, installPageRelease, onPageRelease } from './pagerelease.ts';
/** PERF F20: textures flagged for upload go up before the frame's first pass (`?preupload=0` = at their draw, as before) */
// (OFF by default since session 9, `?preupload=1` = on: the owner's M5 A/B ran 1.9 fps without it vs 1.2-1.3 with it;
// it also uploads textures nothing draws this frame — other planets' particle fields, hidden batches — whose bytes
// cross the command-buffer transfer memory on the main thread for nothing)
const PRE_UPLOAD = perfSwitch('preupload', false);

export interface RenderStats {
  drawCalls: number;
  triangles: number;
  frameMs: number;
  gpuPatches: number;
  waterPatches: number;
  /** draw calls / triangles per pass this frame (shadow cascades, opaque scene, water) and patches the local horizon culled */
  shadowCalls: number;
  shadowTris: number;
  sceneCalls: number;
  sceneTris: number;
  waterCalls: number;
  horizonCulled: number;
  /** terrain patches built since load (all planets; PERF: must stand still at rest) */
  patchesBuilt: number;
  primary: string;
  altitude: number;
  renderW: number;
  renderH: number;
}

export interface BrushPreview {
  planet: number; dir: [number, number, number]; radius: number; color?: [number, number, number];
  /** additive (god layer): the power's category / command, falloff 0..1, strength 0..1 and tool mode shape the decal */
  category?: string; command?: string; falloff?: number; strength?: number; mode?: string;
}

const _sun = new Vector3();
const _rel = new Vector3();
const _star = new Vector3();
const _proj = new Matrix4();
const _invProj = new Matrix4();
const _camRot = new Matrix3();
// per-frame scratch (no allocation in the frame loop)
const _sunE = new Vector3();
const _planetPos = new Vector3();
const _sunDir = new Vector3();
const _storms: CloudStorm[] = [];
const smoothstepN = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const _bodyToClip = new Matrix4();
/** weather kinds → how much cloud they make and whether they have an eye (weather.json, the sim's own data) */
const WEATHER_LOOK = new Map<string, { cloud: number; eye: boolean; style: number }>(
  (BASE_PACK.weather ?? []).map((w) => [w.id, {
    cloud: Math.max(0, Number(w.render?.cloud ?? 0)), eye: !!w.render?.eye,
    // cloud organisation style: tropical cyclone (eye), convective (lightning-bearing towers), else a front
    style: w.render?.eye ? 2 : Number(w.render?.lightning ?? 0) >= 0.2 ? 1 : 0,
  }]),
);
const _w2b = new Matrix3();
const _q4 = new Quaternion();
const _cc = new Vector3();
const _m4c = new Matrix4();
const _m4 = new Matrix4();
const _up = new Vector3();
const _atmoList: PlanetVisual[] = [];
const _moonDir = new Vector3();
const _moonE = new Vector3();
const _moonB = new Vector3();
const _moonK = new Vector3();
const _moonEc = new Vector3();
const _v3 = new Vector3();
const _sunView = new Vector3();
/** dev A/B for the smoothness fixes (macfix/smooth.md): ?buildms=N sets the terrain build time cap (0 = off, the old
 *  count-only budget), ?warm=0 skips the load-time shader warm-up, ?skipcopy=0 always makes the water colour copy */
const DEV_Q = (() => { try { return new URLSearchParams(globalThis.location?.search ?? ''); } catch { return new URLSearchParams(); } })();
/** PERF F11 shadow-reach culling of terrain / building casters (?reach=0: the margin rule before it, for A/B shots) */
const REACH_CULL = perfSwitch('reach');
/** stage 1 (planet/shadowcull.ts): `?bedcast=0` = the sea bed casts and is shaded however deep it lies; `?shcull=0` =
 *  no test of a caster's swept shadow against the slab of view depths that reads the cascade */
const BED_CAST = perfSwitch('bedcast'), SH_SLAB = perfSwitch('shcull');
const BUILD_MS = DEV_Q.has('buildms') ? Number(DEV_Q.get('buildms')) || 0 : 6;
const WARM_UP = DEV_Q.get('warm') !== '0';
const SKIP_COPY = DEV_Q.get('skipcopy') !== '0';
// (perf 2026-11) early depth rejection under the log depth buffer (shaders/zcons.ts); ?zcons=0 is the old path
const Z_CONS = perfSwitch('zcons');
/** weather / shadow cube face size per preset (cloud steps → resolution) */
const WX_RES = (steps: number): number => (steps <= 24 ? 96 : steps <= 32 ? 128 : steps <= 48 ? 192 : 256);
/**
 * Moonlight, art-directed: the brightest other body in the sky (albedo × Lambert-sphere phase × apparent size²) at a
 * fixed boost (a full moon of the Moon's apparent size gives ~1.4 % of the sun), capped at 2.8 % of the sun. Real
 * moonlight is ~10⁻⁶ of the sun; a game night must stay readable.
 */
const MOON_BOOST = 6000;
/** the moonless night sky's own radiance overhead (airglow, unresolved starlight): under the starlit ground's */
const NIGHT_SKY_COL = new Vector3(0.0012, 0.0019, 0.0037);
/** the moonlit sky's colour against the moonlight's: scattered by clean air it is silver-blue (it was the sun's own warm
 *  white, and the glow round the moon came out brown) */
const MOON_SKY_TINT = new Vector3(0.74, 1.0, 1.42);
/** light of a near flash on the land (added to the night ambient for that instant) */
const BOLT_COL = new Vector3(0.3, 0.34, 0.42);
const MOON_CAP = 0.028;
/** the moonlit SKY and the clouds keep the earlier, dimmer level (0.012 of the sun): a night sky as bright as the
 * ground's moonlight read as twilight, and moonlit cloud decks crowded the night side seen from orbit. The ground,
 * buildings, trees and people take the full moonlight: with the orange town spill gone, at 0.012 a moonlit village
 * sank to black under the night exposure ceiling and only its windows showed. */
const MOON_SKY_SHARE = 0.43;
/** incident meter (Renderer.incidentMeter): the sky's irradiance on level ground as a share of the star's at the top of
 * the air (high sun), a bias (EV) on the grey card, and how far below / above it the reflected meter may read (EV) */
const INC_SKY = 0.12;
const INC_BIAS = -0.8;
const INC_BELOW = 2.0;
const INC_ABOVE = 0.4;
const MOON_CLOUD_SHARE = 0.19;

export class Renderer {
  readonly three: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera: PerspectiveCamera;
  readonly canvas: HTMLCanvasElement;
  quality: Quality = QUALITY.high;
  readonly post = new PostPipeline();
  readonly fsq = new FullscreenQuad();
  readonly shadows: SunShadows;
  readonly clouds = new CloudPass();
  readonly atmoPass = new AtmospherePass();
  readonly gtao = new GtaoPass();
  /** (stage 1) `?upscale=1`, off by default: the small picture rebuilt at full size (post/upscale.ts) */
  private readonly up: Upscaler | null = UPSCALE ? new Upscaler() : null;
  readonly star = new StarVisual();
  readonly starfield = new Starfield();
  /** small airless worlds seen from inside another's air (sky/moondisc.ts) */
  readonly moons = new MoonDiscs();
  private moonHid: PlanetVisual[] = [];
  readonly orbits = new OrbitLines();
  /** the god layer's visuals: hand, creatures, disasters, weather, miracles, previews (render/fx/godfx.ts) */
  readonly godfx = new GodFx();
  /** ships in every phase, their launch VFX and the system view's ship glints and trails (render/life/ships.ts) */
  readonly ships = new ShipLayer();
  private readonly shipRefs = new Map<number, ShipPlanetRef>();
  /** photo mode's depth of field and lens settings (render/camera/photo.ts) */
  readonly photoPost = new PhotoPost();
  /** world events drawn: a cracked world's fissures and debris ring, erasure, a falling moon's tides and fire, a world's birth (render/fx/worlds.ts) */
  readonly worlds = new WorldFx();
  private readonly worldRefs = new Map<number, WorldPlanetRef>();
  private readonly camQInv = new Quaternion();
  private readonly photoSettings: PostSettings = { bloom: 0, godRays: true, fxaa: true, grain: 0, vignette: 0, flare: 1, exposureBias: 0, manualExposure: 0 };
  readonly planets = new Map<number, PlanetVisual>();
  /** PERF s19 `?zpre=1`: the probe's in-page A/B (false = skip the prepass this frame) */
  zpreOn = true;
  readonly waterScene: Record<string, IUniform> = makeWaterSceneUniforms();
  readonly settings: PostSettings = { bloom: 0.045, godRays: true, fxaa: true, grain: 0.02, vignette: 0.22, flare: 1, exposureBias: 0, manualExposure: 0 };
  readonly stats: RenderStats = {
    drawCalls: 0, triangles: 0, frameMs: 0, gpuPatches: 0, waterPatches: 0, shadowCalls: 0, shadowTris: 0, sceneCalls: 0, sceneTris: 0, waterCalls: 0, patchesBuilt: 0,
    horizonCulled: 0, primary: '', altitude: 0, renderW: 0, renderH: 0,
  };
  /** cloud / atmosphere / UI switches for photo mode and tests */
  showOrbits = true;
  /** terrain debug view: 0 off, 1 normals, 2 albedo, 3 no bump, 4 macro normals, 5 albedo + mid-distance breakup tint
   *  (dev: the page URL's ?tdebug=N sets it, for diagnosis shots) */
  debugView = (() => { try { return Number(new URLSearchParams(globalThis.location?.search ?? '').get('tdebug')) || 0; } catch { return 0; } })();
  private frustum = new Frustum();
  private frameNo = 0;
  private cssW = 1;
  private cssH = 1;
  private dpr = 1;
  private brush: BrushPreview | null = null;
  primaryId = -1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    // (scripted captures and probes: the renderer's uniforms, read-only by convention — e.g. the clouds' uLensClear)
    (globalThis as { __GENESIS_R__?: unknown }).__GENESIS_R__ = this;
    // (ROADMAP step 8, shaders/revz.ts) the depth path is decided on the canvas's own context before three exists:
    // reversed-Z float depth with EXT_clip_control (no shader writes gl_FragDepth), else the logarithmic depth buffer.
    // The attributes are the ones three would ask for; three then takes this very context.
    let ctx: WebGL2RenderingContext | null = null;
    try {
      ctx = canvas.getContext('webgl2', {
        alpha: false, depth: true, stencil: false, antialias: false, premultipliedAlpha: true, preserveDrawingBuffer: false,
        powerPreference: 'high-performance', failIfMajorPerformanceCaveat: false,
      }) as WebGL2RenderingContext | null;
    } catch { ctx = null; }
    // (LOADTIME, boot.ts) the boot trace wraps the shader calls before anything links
    if (ctx) bootTrace.install(ctx);
    const revz = chooseDepthMode(ctx);
    this.three = new WebGLRenderer({
      canvas, ...(ctx ? { context: ctx } : {}), antialias: false, alpha: false, depth: true, stencil: false,
      logarithmicDepthBuffer: !revz, reversedDepthBuffer: revz,
      powerPreference: 'high-performance', preserveDrawingBuffer: false,
    });
    confirmDepthMode(this.three);
    bootTrace.install(this.three.getContext() as WebGL2RenderingContext);
    bootTrace.setThree(this.three, this.scene);
    // (PERF s14) the live GPU memory audit from the first allocation on (the perf report's 'gpu mem' lines)
    try { gpuMem.install(this.three.getContext() as WebGL2RenderingContext); } catch { /* unaudited */ }
    setRingGL(this.three.getContext() as WebGL2RenderingContext);
    setUploadGL(this.three.getContext() as WebGL2RenderingContext);
    gpuMem.cpuProbe = () => cpuRetained(this.scene);
    gpuMem.heapProbe = () => heapByOwner(this.scene, this.planets);
    // (PERF s15) GPU bytes by owner: three's texture lookups name each texture allocation, the scene walk each array
    try { gpuMem.attach(this.three); } catch { /* unattributed */ }
    gpuMem.ownerProbe = () => sceneOwners(this.scene);
    // (reversed-Z has no log chunks to bound: zcons is the log path's early depth only)
    if (REVZ.on) { ZCONS.on = false; ZCONS.why = 'not needed: reversed-Z depth'; perfSwitchNote('zcons', '0(revz)'); }
    else enableConservativeDepth(this.three, Z_CONS);
    enableOrthoDepth();
    enableUpscaleDetail();
    { const sp = wantSpanUploads(this.three); perfSwitchNote('span', sp ? '1' : '0'); installSpanUploads(sp); }
    if (PRE_UPLOAD) installTexturePreUpload();
    setCityLightsRenderer(this.three);
    this.three.toneMapping = NoToneMapping;
    this.three.autoClear = true;
    this.three.setClearColor(0x000000, 1);
    this.three.shadowMap.enabled = false;
    // stats cover the whole frame (every pass), reset manually at the start of render()
    this.three.info.autoReset = false;
    this.camera = new PerspectiveCamera(50, 16 / 9, CAM_NEAR, CAM_FAR);
    // (three reverses a camera's projection at its first draw; ours is read before that: the frustum, uInvProj)
    if (REVZ.on) { (this.camera as unknown as { _reversedDepth: boolean })._reversedDepth = true; this.camera.updateProjectionMatrix(); }
    this.camera.matrixAutoUpdate = true;
    this.shadows = new SunShadows(this.quality.shadowMapSize);
    triStats.install(this.three);
    this.shadows.init(this.three);
    // the AO's sun-share estimate reads the cascaded sun shadow
    this.gtao.bindShadows(this.shadows.uniforms as unknown as Record<string, IUniform>);
    this.clouds.setWeatherRes(WX_RES(this.quality.cloudSteps));
    this.scene.add(this.starfield.group, this.star.group, this.orbits.group, this.moons.group);
    this.scene.matrixWorldAutoUpdate = true;
  }

  private pageReleaseOn = false;
  /** (PERF s18, pagerelease.ts) when the page goes: workers ended, the WebGL context lost on purpose, the scene dropped.
   *  Installed at the first frame, so the listeners run after the UI's own (the autosave on the way out). */
  private installRelease(): void {
    this.pageReleaseOn = true;
    if (typeof window === 'undefined') return;
    const gl = this.three.getContext() as WebGL2RenderingContext;
    if (installPageRelease(window as unknown as Parameters<typeof installPageRelease>[0], gl, this.canvas, () => { location.reload(); })) {
      onPageRelease(() => { try { this.dispose(); } catch { /* a lost context: nothing to free one by one */ } });
    }
    (globalThis as { __GENESIS_RELEASE__?: unknown }).__GENESIS_RELEASE__ = PAGE_RELEASE_STATE;
  }

  setQuality(name: QualityName): void {
    this.quality = QUALITY[name];
    this.settings.bloom = this.quality.bloom;
    this.settings.godRays = this.quality.godRays;
    this.settings.flare = this.quality.flare;
    this.settings.fxaa = this.quality.fxaa;
    this.settings.grain = this.quality.grain;
    this.shadows.setSize(this.quality.shadowMapSize);
    this.shadows.init(this.three);
    this.clouds.setWeatherRes(WX_RES(this.quality.cloudSteps));
    this.ships.fx.setBudget(this.quality.particleBudget);
    this.photoPost.hq = this.quality.dof;
    this.worlds.rockBudget = Math.round(1200 + 1800 * Math.min(2, this.quality.particleBudget / Math.max(1, QUALITY.high.particleBudget)));
    this.resize(this.cssW, this.cssH, this.dpr);
  }

  /** the window's new shape before its buffers follow (resizer.ts): the picture is drawn for it and stretched by CSS */
  reshape(cssW: number, cssH: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.camera.aspect = this.cssW / this.cssH;
    this.camera.updateProjectionMatrix();
  }

  resize(cssW: number, cssH: number, dpr: number): void {
    this.cssW = Math.max(1, cssW);
    this.cssH = Math.max(1, cssH);
    this.dpr = dpr;
    const pr = Math.min(dpr, this.quality.maxDpr);
    this.three.setPixelRatio(pr);
    this.three.setSize(this.cssW, this.cssH, false);
    const rs = this.quality.renderScale * (P_RSCALE != null && P_RSCALE > 0 ? P_RSCALE : 1);
    const W = Math.max(2, Math.round(this.cssW * pr * rs));
    const H = Math.max(2, Math.round(this.cssH * pr * rs));
    const w = this.up ? Math.max(2, Math.round(W * UPSCALE_K)) : W, h = this.up ? Math.max(2, Math.round(H * UPSCALE_K)) : H;
    this.post.setSize(w, h, SW_MSAA ? (this.up ? UPSCALE_MSAA : this.quality.msaa) : 0, W, H);
    if (this.up) { this.up.setSize(w, h, W, H); this.post.sharpMat = this.up.sharpMat; }
    this.clouds.setSize(w, h, this.farClouds ? farViewQuality(this.quality, 2).cloudScale : this.quality.cloudScale);
    this.orbits.setResolution(w, h);
    this.ships.setResolution(w, h, pr * rs);
    this.starfield.setPixelRatio(pr * rs);
    this.camera.aspect = this.cssW / this.cssH;
    this.camera.updateProjectionMatrix();
    this.stats.renderW = w;
    this.stats.renderH = h;
  }

  setBrush(b: BrushPreview | null): void { this.brush = b; }

  /**
   * A camera cut (teleport, preset, test camera): snap exposure and white balance, and let the terrain LOD build many
   * more patches for a few frames, so the new view converges at once instead of showing 50–100 m coarse facets for
   * the dozens of frames the steady per-frame budget would take (a hitch at a cut is fine; streaming in view is not).
   */
  // a cut also invalidates last frame's image: the water's reflections must not read a view from another place
  /**
   * load-time shader warm-up (macfix/smooth.md): links every material the scene graph holds — hidden ones too (three's
   * compile walks the whole graph, not only what is visible) — while the boot card still shows, in parallel where the
   * browser can (KHR_parallel_shader_compile), so the first storm, fire or hand gesture does not stall a frame on a
   * shader link (tens of ms each on ANGLE / Metal). Draws nothing: the image is unchanged. Resolves with the number of
   * programs it linked; never takes longer than `maxMs`.
   */
  async warmUp(maxMs = 4000): Promise<number> {
    const r = this.three;
    if (!WARM_UP) return 0;
    const before = r.info.programs?.length ?? 0;
    // (into the HDR target the scene is drawn into: a program's key holds the target's tone mapping / colour space, so
    // linked against the canvas they would be other programs than the frame uses)
    const prev = r.getRenderTarget();
    try {
      r.setRenderTarget(this.post.hdr);
      const done = [r.compileAsync(this.scene, this.camera)];
      // the same materials with the night-light pool switched on (a different program per point-light count: the
      // first fire or lit window near the camera linked every lit material at once). compile() reads the lights
      // synchronously, so the pool is put back before anything draws.
      const lit = [...this.planets.values()].filter((v) => v.life);
      if (lit.length) {
        for (const v of lit) v.life.lights.warmShow(true);
        try { done.push(r.compileAsync(this.scene, this.camera)); } finally { for (const v of lit) v.life.lights.warmShow(false); }
      }
      // the casters' depth twins as the shadow pass draws them (a held prop's twin linked on the first grab: macfix)
      for (const vis of this.planets.values()) {
        done.push(this.shadows.warm(r, this.scene, (depth) => { vis.swapDepth(depth); this.godfx.swapDepth(depth); this.ships.swapDepth(depth); }));
      }
      r.setRenderTarget(this.post.hdr);
      // the full-screen passes (fsquad.ts PASS_MATERIALS), drawn outside the scene graph: linked against an offscreen
      // target, as all but the last pass draw (one already linked is a cache hit)
      const q = new FullscreenQuad();
      for (const m of PASS_MATERIALS) { q.mesh.material = m; done.push(r.compileAsync(q.mesh, q.camera)); }
      q.mesh.geometry.dispose();
      r.setRenderTarget(prev);
      await Promise.race([Promise.all(done), new Promise((ok) => setTimeout(ok, maxMs))]);
    } catch (e) { r.setRenderTarget(prev); console.warn('[genesis] shader warm-up failed', e); }
    return (r.info.programs?.length ?? 0) - before;
  }

  cut(): void { this.post.cutExposure(); this.post.prevValid = false; this.clouds.resetHistory(); this.wbSnap = true; this.cutFrames = 4; this.up?.cut(); }
  private cutFrames = 0;
  /** the primary planet's radius last frame and whether the clouds march the far view's finer blocks (farViewQuality) */
  private lastRadius = 1;
  private farClouds = false;

  private syncPlanets(view: WorldView): void {
    // a planet view replaced under the same id (a save loaded in place) gets a fresh visual (planetsync.ts)
    const rebuilt = syncPlanetVisuals(this.planets, view.planets, {
      make: (pv) => new PlanetVisual(pv, { clouds: this.clouds, shadows: this.shadows, waterScene: this.waterScene }),
      added: (vis) => { this.scene.add(vis.group); },
      removed: (vis) => { this.scene.remove(vis.group); },
    });
    // a world that replaced another one under the same id: last frame's image (cloud history, reflections) was of it
    if (rebuilt.length) this.cut();
  }

  /** project a system-frame point to CSS pixels (null if behind the camera) */
  projectToScreen(sys: ArrayLike<number>, pose: CameraPose, out: Vector2): Vector2 | null {
    _rel.set(sys[0] - pose.pos[0], sys[1] - pose.pos[1], sys[2] - pose.pos[2]);
    _rel.applyMatrix4(this.camera.matrixWorldInverse);
    if (_rel.z > -1e-3) return null;
    _rel.applyMatrix4(this.camera.projectionMatrix);
    out.set((_rel.x * 0.5 + 0.5) * this.cssW, (0.5 - _rel.y * 0.5) * this.cssH);
    return out;
  }

  /** (gpuprobe) once at boot (frame 3), then whenever the recording perf report asks (start, every 5 s) */
  private gpuProbe(): void {
    const boot = this.frameNo === 3;
    if (!boot && !perfmon.recorder.probeDue()) return;
    const atlas = this.shadows.uniforms.uShadowMap.value as Texture | null;
    const res = probeGpu(this.three, this.fsq, this.post.w, this.post.h, [
      { name: 'hdr', tex: this.post.hdr?.texture ?? null },
      { name: 'atlas', tex: atlas, shadow: true },
    ], boot ? 'boot' : 'rec');
    if (boot) BOOT_PROBES.push(res); else perfmon.recorder.probeDone(res);
    const g = globalThis as unknown as { __GENESIS_PROBES__?: ProbeResult[] };
    (g.__GENESIS_PROBES__ ??= []).push(res);
    console.info(probeLine(res));
  }

  render(view: WorldView, pose: CameraPose, dt: number, time: number): void {
    if (!this.pageReleaseOn) this.installRelease();
    const t0 = performance.now();
    const r = this.three;
    r.info.reset();
    ensureTNoise(r);   // PERF s20 `?tnoise=tex`: the noise volume, rendered once (a no-op when off)
    const q = this.quality;
    this.frameNo++;
    gpuMem.tick();
    ringTick();
    // ROADMAP step 2 (`?gpuprobe=1`): trivial copies timed at boot and while the perf report records (gpuprobe.ts)
    if (GPU_PROBE) this.gpuProbe();
    // ── camera at the origin ──
    const cam = this.camera;
    cam.position.set(0, 0, 0);
    cam.quaternion.set(pose.quat[0], pose.quat[1], pose.quat[2], pose.quat[3]);
    if (Math.abs(cam.fov - pose.fov) > 1e-6) { cam.fov = pose.fov; cam.updateProjectionMatrix(); }
    // quakes and impacts shake the view (god layer)
    this.godfx.shakeCamera(cam, dt);
    // a launch or a ship's failure near the camera shakes it too (render/fx/launch.ts SHAKE)
    applyLaunchShake(cam, time);
    this.up?.jitter(cam);
    // near 0.05 m / far 2·10⁷ m for every view: the logarithmic depth buffer keeps precision across the whole range
    cam.updateMatrixWorld(true);
    _proj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    frustumFromProjection(this.frustum, _proj, cam);

    perfmon.begin('planets');
    this.syncPlanets(view);
    const primaryPv: PlanetView | null = (pose.planet >= 0 ? view.planet(pose.planet) : null) ?? nearestPlanet(view.planets, pose.pos);
    this.primaryId = primaryPv ? primaryPv.id : -1;
    const starCol = blackbody(view.star.temperature || 5800);
    // LOD error → split distance factor (render pixels)
    // (the finished picture's: under the upscaler the ground keeps the full size's detail)
    const hPx = this.post.outH;
    // (a whole-disc view — the title's backdrop, a far orbit — takes a finer error and finer cloud blocks: quality.ts
    // farViewQuality; last frame's altitude over the radius, the cloud switch held between 0.8 and 1 R)
    const altR = this.stats.altitude / Math.max(1, this.lastRadius);
    const far = farViewQuality(q, altR);
    const farClouds = this.farClouds ? altR >= 0.8 : altR >= 1;
    if (farClouds !== this.farClouds) { this.farClouds = farClouds; this.clouds.setSize(this.stats.renderW, this.stats.renderH, farClouds ? far.cloudScale : q.cloudScale); }
    const K = Math.max(3, hPx / (2 * Math.tan((cam.fov * Math.PI) / 360) * far.pixelError * PATCH_RES));
    const camWorldInverse = cam.matrixWorldInverse;
    for (const v of this.moonHid) v.group.visible = true;
    this.moonHid.length = 0;
    let primaryVis: PlanetVisual | null = null;
    for (const vis of this.planets.values()) {
      const pv = vis.pv;
      _rel.set(pose.pos[0] - pv.center[0], pose.pos[1] - pv.center[1], pose.pos[2] - pv.center[2]);
      const d = Math.hypot(pv.center[0], pv.center[1], pv.center[2]) || 1;
      _sun.set(pv.sunDir[0], pv.sunDir[1], pv.sunDir[2]);
      const E = sunIlluminance(view.star.luminosity, d);
      const isPrimary = pv.id === this.primaryId;
      if (isPrimary) primaryVis = vis;
      // clouds (and their shadows) are drawn for the primary planet only: the others cast none either
      else vis.uniforms.uCloudOn.value = 0;
      // night lights from afar (planet/citylights.ts, built by the field textures once the life layer lights anything)
      if (vis.uniforms.uCityTex) vis.uniforms.uCityTex.value = vis.fields.cityLights ? vis.fields.cityLights.texture : null;
      vis.frameUpdate({
        camWorldInverse, frustum: this.frustum, camRel: _rel, sunDirWorld: _sun,
        sunE: this.godfx.tintSun(_sunE.set(starCol[0] * E, starCol[1] * E, starCol[2] * E), isPrimary), time, K, frame: this.frameNo,
        budget: this.cutFrames > 0 ? Math.max(q.patchBudget, 320) : q.patchBudget, buildMs: this.cutFrames > 0 || !BUILD_MS ? undefined : BUILD_MS, primary: isPrimary, shadows: q.shadowCascades > 0, yearFrac: view.calendar(pv).yearFrac,
        vegRange: 380 * q.vegetationRange, vegDensity: q.vegetationDensity, proj: cam.projectionMatrix, grass: q.grass,
        lightBudget: q.lightBudget, particleBudget: q.particleBudget, viewH: this.cssH, renderH: this.post.outH,
      });
      // brush preview: a ground decal of the god layer (fx/decals.ts), not the terrain's own ring
      const u = vis.uniforms;
      u.uDebug.value = this.debugView;
      u.uBrushOn.value = 0;
      vis.atmo.update(r, this.fsq);
    }
    perfmon.end('planets');
    // ── the sun's elevation at the camera (exposure, grade, AO) and the moon over the primary planet ──
    const camSunEl = this.camSunElevation(primaryVis);
    this.forestAtCamera(view, primaryVis);
    const moonOn = primaryVis ? this.moonLight(view, primaryVis, starCol) : false;
    // ── the god layer: hand, creatures, disasters, weather, miracles (placed before the shadows and the scene) ──
    this.godfx.brush = this.brush;
    perfmon.begin('godfx');
    this.godfx.update(view, primaryVis, cam, dt, time, q);
    perfmon.end('godfx');
    perfmon.begin('actors');
    // ── ships: placed, animated and their engines reported before the shadows and the scene ──
    this.shipRefs.clear();
    for (const v of this.planets.values()) {
      if (!v.group.visible) continue;
      this.shipRefs.set(v.id, { group: v.group, uniforms: v.uniforms as unknown as Record<string, IUniform>, camBody: v.camBody, pv: v.pv, hasAir: v.atmo.has, airTop: v.atmo.thickness, shadows: v === primaryVis });
    }
    this.ships.update(view, pose, this.shipRefs, this.scene, time, dt, this.primaryId, q.shadowCascades > 0);
    // ── world events: rings, fissures, tides, erasures, births (render/fx/worlds.ts) ──
    this.worldRefs.clear();
    for (const v of this.planets.values()) this.worldRefs.set(v.id, { group: v.group, uniforms: v.uniforms as unknown as Record<string, IUniform>, pv: v.pv });
    this.worlds.update(view, pose, this.worldRefs, this.scene, time, this.camQInv.copy(cam.quaternion).invert());
    // ── cloud weather of the primary planet: organised and baked (weather + shadow cubes) BEFORE the scene, whose
    // materials read the cloud-shadow cube ──
    const cloudVis = SW_CLOUDS && primaryVis && primaryVis.atmo.has && primaryVis.hasClouds && primaryVis.cloudCube ? primaryVis : null;
    if (cloudVis) {
      const pv = cloudVis.pv;
      this.clouds.bind(cloudVis.atmo, cloudVis.cloudCube!.texture);
      // the sim's weather systems organise the cloud cover (spiral arms, cores, eyes); a planet-wide override
      // organises into storm tracks
      _storms.length = 0;
      for (const w of pv.weather) {
        const def = WEATHER_LOOK.get(w.kind);
        if (!def || def.cloud <= 0.3) continue;
        _storms.push({ pos: w.pos, radius: w.radius, intensity: w.intensity * Math.min(1, def.cloud), eye: def.eye, style: def.style, vel: w.vel });
      }
      // (additive, the god layer) storm cells it adds at once: a live tornado's thunderstorm, a hurricane's spiral
      for (const st of this.godfx.cloudStorms) _storms.push(st);
      const g = pv.params.globalWeather ? WEATHER_LOOK.get(pv.params.globalWeather) : undefined;
      this.clouds.setWeather(_storms, pv.params.radius, g && g.cloud > 0.5 ? 1 : 0, 0.15 + 0.6 * Math.min(1, Math.max(0, pv.params.cloudiness)));
      this.clouds.bake(r, this.fsq, cloudVis.cloudCube!.texture, cloudVis.cloudInner, cloudVis.cloudOuter, this.cutFrames > 0);
    }
    // ── star, sky, orbit lines ──
    _star.set(-pose.pos[0], -pose.pos[1], -pose.pos[2]);
    // how much of the view the star's disc fills: past ~1 % the exposure comes from the disc itself (AgX keeps its
    // limb darkening and granulation in range), bloom drops away and the corona shrinks
    const starDist = Math.max(1, Math.hypot(pose.pos[0], pose.pos[1], pose.pos[2]));
    const starR = Math.max(100, view.star.radius);
    const angR = Math.asin(Math.min(1, starR / starDist));
    const tanH = Math.tan((cam.fov * Math.PI) / 360);
    const screenFrac = (Math.PI * Math.tan(Math.min(angR, 1.4)) ** 2) / (4 * tanH * tanH * Math.max(0.2, cam.aspect));
    const close = smoothstepN(0.01, 0.05, screenFrac);
    this.star.update(view.star, _star, time, close);
    this.post.starMix = close;
    // the disc centre lands around 1.3 before the AgX curve: near-white gold at the centre, while the limb (a quarter
    // of the centre's radiance) falls to deep orange and granulation keeps its gradation (0.18 / radiance made it a
    // mid-grey moon)
    this.post.starExposure = 1.2 / this.star.radiance;
    const minAlt = primaryVis ? primaryVis.altitude / Math.max(1, primaryVis.pv.params.radius) : 100;
    // (orbit lines vanish near the star: they would cross its disc as stray lines)
    const orbitVis = (this.showOrbits ? Math.min(1, Math.max(0, (minAlt - 8) / 30)) : 0) * smoothstepN(20 * starR, 30 * starR, starDist);
    this.orbits.update(view, pose, orbitVis);
    this.ships.overlayVis = orbitVis;

    // (lane sky) the moon as a disc with its phase, in place of a terrain a dozen pixels wide
    this.moons.begin();
    if (primaryVis) {
      for (const v of this.planets.values()) {
        if (v === primaryVis || !v.group.visible) continue;
        const c = v.pv.center, dx = c[0] - pose.pos[0], dy = c[1] - pose.pos[1], dz = c[2] - pose.pos[2], dist = Math.hypot(dx, dy, dz) || 1;
        const px = (v.pv.params.radius / dist) * this.stats.renderH / (2 * Math.tan((cam.fov * Math.PI) / 360));
        if (!wantsDisc(px, v.atmo.has)) continue;
        const E = sunIlluminance(view.star.luminosity, Math.hypot(c[0], c[1], c[2]) || 1);
        this.moons.put(v.id, _rel.set(dx, dy, dz), v.pv.params.radius, _sun.set(v.pv.sunDir[0], v.pv.sunDir[1], v.pv.sunDir[2]), _sunE.set(starCol[0] * E, starCol[1] * E, starCol[2] * E),
          v.group.quaternion, cam.quaternion, v.pv.params.kind === 'ice' ? 0.5 : 0.2, FX_EXPOSURE);
        v.group.visible = false;
        this.moonHid.push(v);
      }
    }
    this.moons.end();
    // (lane sky) the stars and the band: baked once, not drawn by day, lifted for a dark-adapted eye at night
    {
      const air = primaryVis && primaryVis.atmo.has ? 1 - smoothstepN(primaryVis.atmo.thickness * 0.5, primaryVis.atmo.thickness, primaryVis.altitude) : 0;
      if (primaryVis) _v3.copy(primaryVis.camBody).normalize().applyQuaternion(primaryVis.group.quaternion);
      this.starfield.update(r, this.fsq, time, _v3, air, camSunEl, this.godfx.exposureEV > -0.05);
    }

    // ── shadows near the surface of the primary planet ──
    const alt = primaryVis ? primaryVis.altitude : 1e9;
    this.stats.altitude = alt;
    this.lastRadius = primaryVis ? primaryVis.pv.params.radius : 1;
    this.stats.primary = primaryPv?.name ?? '';
    const wantShadows = SW_SHADOWS && !!primaryVis && q.shadowCascades > 0 && alt < 3500;
    // stage 1 (planet/shadowcull.ts, life/treecull.ts): the cascades are laid out and what each pass can show is listed
    // here, so the trees' lists go up with the frame's other uploads; the shaders get the new cascades after the tile
    // bakes (SunShadows.commit), which read last frame's maps
    const shadowsOn = wantShadows && !!primaryVis;
    if (shadowsOn && primaryVis) {
      const pv = primaryVis.pv;
      _sun.set(pv.sunDir[0], pv.sunDir[1], pv.sunDir[2]);
      const far = Math.min(q.shadowDistance, Math.max(300, alt * 14 + 600));
      const near = Math.max(0.5, Math.min(alt * 0.2, 50));
      // (PERF s27 `?shcache=1`: a terrain patch built = casters changed: every cascade is drawn)
      this.shadows.casterSig = primaryVis.lod.stats.builtTotal;
      this.shadows.plan(cam, _sun, q.shadowCascades, near, far, Math.min(4000, pv.params.radius), _v3.setFromMatrixPosition(primaryVis.group.matrixWorld));
      this.shadowCull(primaryVis, camSunEl);
      this.planCascades(primaryVis);
    }
    this.listTrees(primaryVis, shadowsOn);
    perfmon.end('actors');
    // PERF F20: the frame's texture uploads, before any render pass (upload.ts)
    perfmon.begin('uploads');
    if (PRE_UPLOAD) flushTextureUploads(r);
    // ROADMAP step 4 (`?upsched=0` off): every buffer / texture / owner upload scheduled this frame, before any pass
    flushUploads(r);
    if (SCANS && !SCAN_STATE.started && ++this.scanWait > 12) startScans(r); // (lane surfaces) the photographed surfaces, after the first pictures
    // PERF s22/s26 `?tcache=1`: the frame's terrain tile bakes, here in the uploads slot before any pass (the forest
    // floor mask reads the previous frame's shadow maps with their matrices, a consistent pair; a no-op when off)
    primaryVis?.bakeTerrainCache(r, cam);
    // (default-on: only the primary planet's cache holds tile arrays; a no-op for a cache that holds none)
    if (this.planets.size > 1) for (const v of this.planets.values()) if (v !== primaryVis) v.idleTerrainCache(r);
    perfmon.end('uploads');
    perfmon.begin('shadows');
    triStats.pass = 'shadow';
    const callsPre = r.info.render.calls, trisPre = r.info.render.triangles;
    if (primaryVis) primaryVis.uniforms.uShadowOn.value = wantShadows ? 1 : 0;
    if (wantShadows && primaryVis) {
      perfmon.mark('scene:shadows');
      this.shadows.commit();
      const vis = primaryVis;
      // (the light boxes clip at their near and far planes, as they always did)
      depthClamp(r, false);
      this.shadows.render(r, this.scene, (depth) => { vis.swapDepth(depth); this.godfx.swapDepth(depth); this.ships.swapDepth(depth); }, this.perCascade);
      depthClamp(r, true);
    } else {
      this.shadows.uniforms.uShadowOn.value = 0;
    }
    const callsShadow = r.info.render.calls, trisShadow = r.info.render.triangles;
    perfmon.end('shadows');
    perfmon.begin('scene');
    triStats.pass = 'scene';

    // ── opaque scene → HDR ──
    const post = this.post;
    cam.layers.set(0);
    r.setRenderTarget(post.hdr);
    r.setClearColor(0x000000, 1);
    perfmon.mark('scene:opaque');
    if (!SW_SCENE) {
      r.clear();
      // (PERF s23 `?wsingle=1`) the water in the same pass as the clear
      if (SW_WSINGLE && SW_WATER) { cam.layers.set(2); r.autoClear = false; r.render(this.scene, cam); r.autoClear = true; cam.layers.set(0); }
    } else {
      // (bisection: ?flat=1 one plain material for everything opaque, ?hide=veg,cover,life,terrain)
      const hv = SW_HIDE.size && primaryVis ? primaryVis : null;
      const was = hv ? [hv.vegetation.group.visible, hv.groundCover.group.visible, hv.life.group.visible, hv.terrainMats.map((m) => m.visible)] as const : null;
      if (hv) {
        if (SW_HIDE.has('veg')) hv.vegetation.group.visible = false;
        if (SW_HIDE.has('cover')) hv.groundCover.group.visible = false;
        if (SW_HIDE.has('life')) hv.life.group.visible = false;
        if (SW_HIDE.has('terrain')) for (const m of hv.terrainMats) m.visible = false;
      }
      if (SW_FLAT) this.scene.overrideMaterial = _flatMat ??= new MeshBasicMaterial({ color: 0x7a7a72 });
      if (OVERDRAW) overdrawPatch(this.scene);
      // (PERF s19 `?zpre=1`: the terrain's depth first, with its depth-only twin; then the colour pass as it is)
      const zpre = (ZPRE || VZPRE) && this.zpreOn && !SW_FLAT && !OVERDRAW && primaryVis && !SW_HIDE.has('terrain') ? primaryVis : null;
      if (zpre) {
        if (ZPRE) zpre.swapZpre(true);
        if (VZPRE) zpre.vegetation.swapZpre(true);
        cam.layers.set(ZPRE_LAYER);
        r.render(this.scene, cam);
        cam.layers.set(0);
        if (ZPRE) zpre.swapZpre(false);
        if (VZPRE) zpre.vegetation.swapZpre(false);
        r.autoClear = false;
      }
      // (PERF s23 `?wsingle=1`: the water layer drawn by the same render, after the opaque scene by its renderOrder)
      if (SW_WSINGLE && SW_WATER) cam.layers.enable(2);
      r.render(this.scene, cam);
      cam.layers.set(0);
      r.autoClear = true;
      this.scene.overrideMaterial = null;
      if (hv && was) {
        hv.vegetation.group.visible = was[0]; hv.groundCover.group.visible = was[1]; hv.life.group.visible = was[2];
        hv.terrainMats.forEach((m, i) => { m.visible = was[3][i]; });
      }
    }
    const callsScene = r.info.render.calls, trisScene = r.info.render.triangles;
    perfmon.end('scene');
    triStats.endFrame(post.w * post.h, this.shadows.cascades * (this.shadows.size / 2) ** 2);
    perfmon.begin('post');
    // contact shadows (GTAO, Medium+) from the OPAQUE depth, before the water is drawn: computed after the water, the
    // sheet's edge against the beach was a crease it darkened — a dashed black line along every waterline — and the
    // water surface itself took AO. (aoFactor weighs each AO sample by depth, so water pixels, whose depth is the
    // sheet's, keep their light.)
    const aoS = q.ssao && SW_GTAO ? aoFor(q.name) : null;
    // the atmosphere composites to come (far to near; PERF s15: decided before the GTAO, which may borrow atmoB)
    const atmoVis = _atmoList;
    atmoVis.length = 0;
    if (SW_ATMO) for (const v of this.planets.values()) if (v.atmo.has && this.shellVisible(v, pose)) atmoVis.push(v);
    atmoVis.sort((a, b) => this.distOf(b, pose) - this.distOf(a, pose));
    let runAo: ((wet: boolean) => void) | null = null;
    if (aoS) {
      if (primaryVis) _sunView.copy(primaryVis.uniforms.uSunDirView.value as Vector3); else _sunView.set(0, 0, -1);
      const ss = (a: number, b: number, x: number) => smoothstepN(a, b, x);
      // sky / direct-sun irradiance: ~0.13 under a high sun (the sky fill is art-directed down, atmosphere.ts
      // SKY_FILL), the sky wins as the sun sets
      const skyRatio = 0.13 + 0.87 * (1 - ss(0.0, 0.45, camSunEl));
      // (PERF s15 cuts #6 / #7: targets idle until after the first composite lent to the AO — the scene copy is written
      // next by the copy for the water; atmoB, unless it holds last frame's image the water is about to reflect
      // (pipeline PREV_ALIAS after an even number of composites), is written next by a second composite or the FX)
      // (stage 1, `?aowater=0` off) with water in view the AO runs AFTER the water, on the same opaque depth (the copy for
      // the water): ground the water hides is left out (gtao.ts AO_WATER). Full size on Ultra, 60 reads a pixel, over the
      // sea bed under every pixel of sea, all of it thrown away by the apply
      runAo = (wet) => {
        perfmon.mark('post:gtao');
        const blurTo = SW_AOBLUR && atmoVis.length > 0 && (wet || !(post.prevValid && post.prevTex === post.atmoB.texture)) ? post.atmoB : null;
        this.gtao.compute(r, this.fsq, aoS, wet ? post.linDepth.texture : post.depthTexture, cam.projectionMatrixInverse, cam.projectionMatrix, cam.far, post.w, post.h, this.frameNo, _sunView, skyRatio, ss(-0.02, 0.06, camSunEl),
          SW_AOALIAS && !(wet && this.ships.fx.wantsSceneCopy) ? post.sceneCopy : null, blurTo, wet ? post.depthTexture : null);
      };
    }
    // ── water (reads copies of colour and linear depth) ──
    let anyWater = false;
    for (const vis of this.planets.values()) if (vis.lod.stats.waterPatches > 0) anyWater = true;
    const aoWet = SW_AOWATER && SW_WCOPY && SW_WATER && !SW_WSINGLE && anyWater;
    if (!aoWet) runAo?.(false);
    perfmon.mark('post:copies');
    if (SW_WCOPY) post.copyForWater(r, this.fsq, cam.far, anyWater || this.ships.fx.wantsSceneCopy || !SKIP_COPY);
    // ground decals and FX lights (brush, reticles, the hand's shadow, crater glow, cracks…) under the water and haze
    perfmon.mark('post:decals');
    // (ROADMAP step 6, `?hdrmerge=0` off) the decals are drawn with the water below: one render into the MSAA hdr
    const decalsOn = HDR_MERGE ? this.godfx.prepareDecals(cam, post) : (this.godfx.renderDecals(r, this.scene, cam, post), false);
    this.waterScene.tSceneColor.value = post.sceneCopy.texture;
    this.waterScene.tSceneDepth.value = post.linDepth.texture;
    (this.waterScene.uResolution.value as Vector2).set(post.w, post.h);
    this.waterScene.tPrevColor.value = post.prevValid ? post.prevTex : null;
    this.waterScene.uPrevValid.value = post.prevValid && post.prevTex ? 1 : 0;
    (this.waterScene.uProj.value as Matrix4).copy(cam.projectionMatrix);
    this.waterScene.uFrame.value = this.frameNo % 64;
    // ── PERF s25c hook (water agent): the wfast=3 SSR land mask (oceanfast.ts; returns at once without ?wfast=3) ──
    if (SW_WCOPY && anyWater) ssrMaskUpdate(r, this.fsq, post.linDepth.texture, post.w, post.h, cam.projectionMatrix, (this.planets.get(this.primaryId)?.uniforms ?? null) as unknown as Parameters<typeof ssrMaskUpdate>[6]);
    perfmon.mark('post:water');
    const waterOn = anyWater && SW_WATER && !SW_WSINGLE;
    if (waterOn || decalsOn) {
      cam.layers.mask = (waterOn ? 1 << 2 : 0) | (decalsOn ? 1 << 5 : 0);
      r.autoClear = false;
      r.setRenderTarget(post.hdr);
      r.render(this.scene, cam);
      r.autoClear = true;
      cam.layers.set(0);
    }
    if (aoWet) runAo?.(true);
    this.stats.shadowCalls = callsShadow - callsPre;
    this.stats.shadowTris = trisShadow - trisPre;
    this.stats.sceneCalls = callsScene - callsShadow;
    this.stats.sceneTris = trisScene - trisShadow;
    // (the scene copies between are two full-screen draws)
    this.stats.waterCalls = Math.max(0, r.info.render.calls - callsScene - 2);

    // ── clouds + atmosphere composites ──
    _invProj.copy(cam.projectionMatrixInverse);
    _camRot.setFromMatrix4(cam.matrixWorld);
    let input = post.hdr.texture;
    // contact shadows (GTAO, Medium+) on the ambient share of the lit scene, before aerial perspective and clouds:
    // folded into the first atmosphere composite; without air applied here and written back into post.hdr (via atmoB),
    // so passes that draw into post.hdr when no atmosphere runs still start from it
    // the water was the last pass into the MSAA hdr when composites follow (they and every pass after them read the
    // resolved hdr.texture / depthTexture): its multisampled colour and depth need not be stored
    if (SW_INVALIDATE && atmoVis.length && post.hdr.samples > 0) invalidateMsaa(r, post.hdr);
    if (aoS && atmoVis.length === 0) this.gtao.apply(r, this.fsq, aoS, post.depthTexture, cam.projectionMatrixInverse, cam.far, post.w, post.h, post.hdr.texture, post.atmoB, post.hdr);
    let outIdx = 0;
    let firstComposite = true;
    for (const vis of atmoVis) {
      const pv = vis.pv;
      const withClouds = vis === cloudVis;
      const planetPos = _planetPos.set(pv.center[0] - pose.pos[0], pv.center[1] - pose.pos[1], pv.center[2] - pose.pos[2]);
      const sunDir = _sunDir.set(pv.sunDir[0], pv.sunDir[1], pv.sunDir[2]);
      if (withClouds) {
        const w2b = _w2b.setFromMatrix4(_m4.makeRotationFromQuaternion(vis.group.quaternion).invert());
        _bodyToClip.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse).multiply(vis.group.matrixWorld);
        perfmon.mark('post:clouds');
        this.clouds.render(r, this.fsq, {
          depth: post.depthTexture, invProj: _invProj, camRot: _camRot, worldToBody: w2b, far: cam.far, planetPos, sunDir,
          innerR: vis.cloudInner, outerR: vis.cloudOuter, frame: this.frameNo, altitude: vis.camBody.length() - pv.params.radius, radius: pv.params.radius,
          // (clouds take a fifth of the art-directed moonlight: at full strength the night side from orbit was a field
          // of bright grey cloud blocks around the cities, which should be what the night shows)
          bodyToClip: _bodyToClip, planetId: pv.id, moonDir: moonOn ? _moonDir : undefined, moonE: moonOn ? _moonEc.copy(_moonE).multiplyScalar(MOON_CLOUD_SHARE) : undefined,
          aurora: (vis.uniforms.uAurora?.value as Vector4 | undefined),
          nightAmb: vis === primaryVis ? this.nightFloor : undefined,
          // (additive, the god layer) lightning lighting the deck from inside
          flashes: vis === primaryVis ? this.godfx.cloudFlashes : undefined,
          // (additive, ARC §10) the warned river seen through the deck from the town view
          lensClear: vis.uniforms.uSilt ? siltLensClear([vis.camBody.x, vis.camBody.y, vis.camBody.z], vis.camBody.length() - pv.params.radius,
            vis.uniforms.uSilt.value as Vector4[], vis.uniforms.uSiltK.value as number[]) : undefined,
        }, P_CLOUDSTEPS ?? q.cloudSteps, q.cloudLightSteps);
      }
      const m = this.atmoPass.material;
      this.atmoPass.bind(vis.atmo);
      const u = m.uniforms;
      u.tScene.value = input;
      u.tDepth.value = post.depthTexture;
      u.tCloud.value = this.clouds.target.texture;
      u.tCloudAux.value = this.clouds.aux;
      u.uHasCloud.value = withClouds ? 1 : 0;
      u.tExposure.value = FX_EXPOSURE.value;
      u.uHasExposure.value = FX_EXPOSURE.value ? 1 : 0;
      // the AO multiplies the scene once: in the first composite (which reads post.hdr)
      u.uAoOn.value = aoS && firstComposite ? 1 : 0;
      if (aoS && firstComposite) {
        u.tAO.value = this.gtao.result;
        const [aw, ah] = this.gtao.resultSize;
        (u.uAoRes.value as Vector2).set(aw, ah);
        u.uAoStrength.value = aoS.strength;
      } else u.tAO.value = null; // (PERF s15: the AO may be in atmoB, which a second composite writes: no feedback loop)
      firstComposite = false;
      // the moonlit sky of the planet the camera is on
      (u.uMoonDir.value as Vector3).copy(_moonDir);
      if (moonOn && vis === primaryVis) {
        const se = vis.atmo.uniforms.uSunE.value;
        (u.uMoonK.value as Vector3).set(_moonE.x / Math.max(se.x, 1e-6), _moonE.y / Math.max(se.y, 1e-6), _moonE.z / Math.max(se.z, 1e-6)).multiplyScalar(MOON_SKY_SHARE);
        if (NIGHT_SKY) (u.uMoonK.value as Vector3).multiply(MOON_SKY_TINT);
      } else (u.uMoonK.value as Vector3).set(0, 0, 0);
      if (NIGHT_SKY && vis === primaryVis) (u.uNightSky.value as Vector3).copy(NIGHT_SKY_COL).multiplyScalar(1 - smoothstepN(-0.3, -0.06, camSunEl)); else (u.uNightSky.value as Vector3).set(0, 0, 0);
      u.uCloudRes.value.set(this.clouds.target.width, this.clouds.target.height);
      u.uCloudShell.value.set(vis.cloudInner, vis.cloudOuter);
      u.uInvProj.value.copy(_invProj);
      u.uCamRot.value.copy(_camRot);
      u.uFar.value = cam.far;
      u.uPlanetPos.value.copy(planetPos);
      u.uSunDir.value.copy(sunDir);
      u.uSteps.value = P_ATMOSTEPS ?? q.atmoSteps;
      // aerial perspective on geometry: thin inside the air, physical from space
      const thick = vis.atmo.thickness;
      const altP = vis.altitude;
      // (denser-than-Earth air for real sunsets would wash the ground out from orbit at full strength). Inside the air
      // the haze ramps with distance: ground 50–300 m away stays crisp (0.03), the far hills fade in by ~2 km (0.12)
      const orbitK = Math.min(1, Math.max(0, (altP - thick) / (thick * 4)));
      u.uApScale.value = 0.1 + 0.08 * orbitK;
      // (a camera near the ground: the first ~450 m stay nearly clear — at 0.025 from 0 m a veil of blue lay over
      // every settlement view at 60–150 m and flattened it)
      u.uApRamp.value.set(0.012 + (0.1 + 0.08 * orbitK - 0.012) * orbitK, 450 - 150 * orbitK, 2400);
      u.uCloudHaze.value = 0.3 + 0.7 * orbitK;
      // inside a wood (the primary planet, the camera under its canopy height): the haze between the trunks
      (u.uForest.value as Vector4).set(vis === primaryVis ? this.forestK : 0, this.forestCamH, 18, 0);
      const target = outIdx === 0 ? post.atmoA : post.atmoB;
      perfmon.mark('post:atmo');
      this.atmoPass.sky(r, this.fsq, post.w, post.h, planetPos.length());
      this.fsq.render(r, m, target);
      input = target.texture;
      outIdx ^= 1;
    }
    // ── fire, smoke and embers over the composited image (render/fx/particles.ts via the life layer): after the
    // atmosphere, so smoke against the sky is never taken for stars, with soft depth from the linear depth copy ──
    FX_EXPOSURE.value = post.exposureTexture();
    perfmon.mark('post:fx');
    if (SW_FX && primaryVis) primaryVis.renderFx(r, this.scene, cam, atmoVis.length ? (outIdx === 1 ? post.atmoA : post.atmoB) : post.hdr, post.linDepth.texture, post.w, post.h);
    // the god layer's FX over the composited image (plumes, funnels, bolts, domes, auroras, the hand's glow…)
    if (SW_FX) this.godfx.renderFx(r, this.scene, cam, atmoVis.length ? (outIdx === 1 ? post.atmoA : post.atmoB) : post.hdr, post, this.fsq);
    // launch plumes, exhaust smoke, pad clouds, landing dust, explosions and the exhaust's light (render/fx/launch.ts)
    // (additive, ships lane: the opaque colour copy, for the heat shimmer over a lander's flame)
    this.ships.fx.sceneCopy = post.sceneCopy.texture;
    if (SW_FX) this.ships.fx.render(r, this.scene, cam, atmoVis.length ? (outIdx === 1 ? post.atmoA : post.atmoB) : post.hdr, post.linDepth.texture, post.w, post.h);
    // the dust of debris rings, erasure flashes, birth swirls and molten shells, a falling moon's fire
    if (SW_FX) this.worlds.render(r, this.scene, cam, atmoVis.length ? (outIdx === 1 ? post.atmoA : post.atmoB) : post.hdr, post.linDepth.texture, post.w, post.h);

    // ── white balance: like a camera set to "daylight here", neutralise the sun's colour at ~50° elevation on the
    // world we are at, so noon light reads white while sunsets (much redder than that) stay warm
    const cutNow = this.wbSnap;
    this.whiteBalance(primaryVis, starCol);
    // ── post ──
    perfmon.mark('post:keep');
    post.keepPrevious(r, this.fsq, input, atmoVis.length > 0);
    const sun = this.sunScreen(pose, primaryVis);
    // exposure key (mid-grey target, the scene's log-average): 0.133 by day (→ ~122/255 on the curve), dusky at
    // twilight (0.095), dark at night (0.013: moonlit ground ~12–25/255). The metering floor opens up at night so moonlit
    // ground (radiance ~10⁻³) is what the exposure meters, not a fixed fallback; the exposure ceiling does NOT rise at
    // night (it was 14: the auto-exposure lifted a moonless village to dusk and its hearths, windows and lamps — the
    // brightest things a night should have — sank into a grey, lit-looking scene). Night stays night, lights read.
    // (sunElevation is a sine.)
    {
      const el = this.sunElevation;
      const night = 1 - smoothstepN(-0.15, -0.02, el);
      // (night key 0.021: through the contrasty AgX look the old 0.013 put the metered ground at ~11/255 and the shade
      // under it at 0-2/255 — with the ceiling binding, a black screen for a third of every game day at 1x; at 0.021 the
      // moonless land sits at ~20-28/255, readable as night, while lamps, windows and fires still clip warm-white)
      let key = el >= 0 ? 0.095 + 0.038 * smoothstepN(0.0, 0.25, el) : 0.095 + (0.021 - 0.095) * night;
      // from orbit over the night side (the sun's elevation at the camera reads 1 there): a darker key, or the auto
      // exposure meters the few lit pixels — the cities — up to mid-grey and their cores clip to a white blob
      let orbitNight = 0;
      if (primaryVis && primaryVis.atmo.has && primaryVis.altitude >= primaryVis.atmo.thickness * 1.5) {
        const sub = _up.copy(primaryVis.camBody).normalize().dot(primaryVis.uniforms.uSunDirBody.value as Vector3);
        orbitNight = (1 - smoothstepN(-0.35, 0.05, sub)) * smoothstepN(primaryVis.atmo.thickness * 1.5, primaryVis.atmo.thickness * 3, primaryVis.altitude);
        // (0.05 still metered a lamp-lit city up into AgX's cream: its streets and houses read white, not lamplight)
        key += (0.022 - key) * orbitNight;
        // ... and over the night side itself the starlit land is metered too (below): a key a little lower again, so the
        // land reads as a dim world while the towns' lights keep their colour (at 0.014 the exposure rose 6× and the
        // night side read as a dim day: snow and cloud tops near white, the lit limb a blown ring; at 0.008 the land in the
        // middle of the disc was all but black)
        key += (0.01 - key) * this.nightView;
      } else if (primaryVis && !primaryVis.atmo.has) {
        // an airless world from orbit over its night side (the starlit floor fills the view): a night key too, or the
        // auto exposure lifts the starlit regolith to a flat grey day (it has no sun elevation to go by)
        key += (0.03 - key) * this.airlessNight;
      }
      post.setKey(key);
      // (additive, world-events lane) over the night side from orbit the exposure may open further: the starlit,
      // moonlit ground, the airglow on the limb and the aurora's light under its ovals read as a dim world, not a hole
      // (the night ceiling, 8.5: at 5 a fireless village under the starlit floor sank to pure black at 1x — half of
      // every game day unreadable; now its huts and the land read as silhouettes in a deep blue while hearths, windows
      // and lamps still lead)
      // (16 near the ground: at 8.5 the starlit ground, ~7e-4, needed ~30 to reach the key and was left at ~0.006 —
      // AgX's toe takes that to black; orbit keeps its own ceiling below)
      const ceil = Math.exp(Math.log(6) + (Math.log(16) - Math.log(6)) * night);
      // (the metering floor opens at night — and over the night side from orbit, where the camera's sun elevation reads
      // 1: with the day floor there the starlit land, ~0.002–0.006, sat on or under it and was left out, so the exposure
      // was set by the clouds, the snow, the lit limb and the moon alone — 0.35 — and the land and the sea were black)
      post.setMetering(0.02, ceil + (10 - ceil) * orbitNight, Math.exp(Math.log(0.004) + (Math.log(0.0002) - Math.log(0.004)) * Math.max(night, this.nightView)));
      this.incidentMeter(view, primaryVis, starCol);
    }
    // bloom: half by day (a veil), full at dusk and night where lamps, windows and fire should glow
    post.bloomScale = 0.5 + 0.5 * (1 - smoothstepN(-0.02, 0.15, this.sunElevation));
    // golden-hour grade: strongest with the sun a few degrees up, gone by mid-morning and in full night
    {
      const el = this.sunElevation;
      const ss = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
      const want = (1 - ss(0.04, 0.36, el)) * ss(-0.14, -0.02, el);
      const g = this.post.tonemapMat.uniforms.uGolden;
      g.value += (want - g.value) * (cutNow ? 1 : Math.min(1, dt * 3));
      // night grade (moonlit blue shadows) once the sun is well down at the camera
      const n = this.post.tonemapMat.uniforms.uNight;
      n.value += (ss(0.02, -0.16, el) - n.value) * (cutNow ? 1 : Math.min(1, dt * 3));
    }
    // after a cut the exposure snaps to its target on every frame of the cut window (terrain patches and the clouds'
    // history are still converging on the first frame: one snap left the view wrongly exposed for a second)
    if (this.cutFrames > 0) post.cutExposure();
    // photo mode: the lens's depth of field on the composited image, its exposure / bloom / vignette / grain
    // (the lens's temporal resolve accumulates only while the view holds still: a moved camera or a cut starts over)
    const still = this.cutFrames === 0 && this.poseStill(pose);
    perfmon.mark('post:photo');
    const finishIn = this.photoPost.apply(r, this.fsq, input, post.linDepth.texture, post.w, post.h, still);
    let full = finishIn;
    if (this.up) {
      perfmon.mark('post:upscale');
      full = this.up.resolve(r, this.fsq, finishIn, post.depthTexture, post.exposureTexture(), cam, primaryVis ? this.primaryId : -1,
        primaryVis ? primaryVis.group.matrixWorld : null, primaryVis ? primaryVis.camBody.length() + 2 * primaryVis.pv.params.radius : 0);
    }
    // (additive, god layer: an eclipse darkens the land — the auto-exposure must not simply lift it back to day)
    const evGod = this.godfx.exposureEV;
    // (lane sky) looking into a low sun the picture is exposed for the sky, as a photographer would: half a stop down
    let evDusk = 0;
    if (DUSK_SKY && primaryVis && primaryVis.atmo.has) {
      const el = this.sunElevation, f = cam.getWorldDirection(_v3).dot(_sunDir.set(primaryVis.pv.sunDir[0], primaryVis.pv.sunDir[1], primaryVis.pv.sunDir[2]));
      evDusk = -0.6 * (1 - smoothstepN(0.1, 0.34, el)) * smoothstepN(-0.2, -0.02, el) * smoothstepN(0.35, 0.92, f);
    }
    this.settings.exposureBias += evGod + evDusk;
    post.finish(r, this.fsq, full, this.photoPost.settings(this.settings, this.photoSettings), sun, dt, time, null);
    this.settings.exposureBias -= evGod + evDusk;
    this.up?.restore(cam);
    if (this.cutFrames > 0) this.cutFrames--;
    perfmon.end('post');
    // (ROADMAP step 4) from here (the next frame's updates, a worker's landing between frames) uploads wait for the
    // next frame's 'uploads' slot (uploadsched.ts)
    uploadFrameBegin();
    if (perfmon.on) perfmon.programs = r.info.programs?.length ?? 0;
    this.updateStats();
    this.stats.frameMs = performance.now() - t0;
  }

  /**
   * The incident-light meter (post ADAPT_FRAG uIncident): the luminance an 18 % grey card on level ground would have in
   * the sun and sky at the camera — the star's light through the air at the sun's elevation (the same column optical
   * depths the white balance uses, Kasten–Young air mass) plus the sky's share — so the auto exposure is held within a
   * band round what the LIGHT calls for, not only what the view reflects: a snowfield, a white beach or a cloud deck at
   * noon stays white, a wood in shade stays shaded. Near the ground by day only; from orbit, at night and inside the
   * twilight the reflected meter (and its night key) rules alone. INC_BIAS was calibrated against the metered
   * log-average of ordinary lookdev views at Low (EV against the biased grey card: meadow at 08:30 / noon / 16:30 +0.0 /
   * +0.1 / +0.5, town −0.3, valley at eye height −0.3, coast −0.8, a wood −1.5; a bare peak +0.8 and a snowfield +1.1 —
   * so the band, −2.0 / +0.4 EV, leaves ordinary views alone and keeps snow and pale rock bright).
   */
  readonly incident = { logGrey: 0, weight: 0 };
  private incidentMeter(view: WorldView, vis: PlanetVisual | null, starCol: [number, number, number]): void {
    const inc = this.incident;
    inc.weight = 0;
    const el = this.sunElevation;
    if (!vis || !vis.atmo.has) { this.post.setIncident(0, 0); return; }
    const thick = vis.atmo.thickness;
    const w = (1 - smoothstepN(thick * 0.6, thick * 1.8, vis.altitude)) * smoothstepN(0.03, 0.14, el);
    if (w <= 0) { this.post.setIncident(0, 0); return; }
    const pv = vis.pv;
    const E = sunIlluminance(view.star.luminosity, Math.hypot(pv.center[0], pv.center[1], pv.center[2]) || 1);
    const u = vis.atmo.uniforms;
    const elDeg = Math.asin(Math.min(1, el)) * 180 / Math.PI;
    const airmass = 1 / (el + 0.15 * Math.pow(elDeg + 3.885, -1.253));
    const tau = (i: 'x' | 'y' | 'z') => u.uBetaR.value[i] * u.uHR.value + u.uBetaMe.value[i] * u.uHM.value + u.uBetaO.value[i] * u.uOzone.value.y;
    const T = 0.2126 * starCol[0] * Math.exp(-tau('x') * airmass) + 0.7152 * starCol[1] * Math.exp(-tau('y') * airmass) + 0.0722 * starCol[2] * Math.exp(-tau('z') * airmass);
    const Lstar = 0.2126 * starCol[0] + 0.7152 * starCol[1] + 0.0722 * starCol[2];
    // (under a heavy deck the sun is mostly hidden: the sim's cloud cover at the camera dims the direct share, so a storm
    // is metered as the dim day it is, not held to a clear noon)
    const cl = pv.fields.get('cloud');
    let over = 0;
    if (cl) { const c = vis.camBody; const rc = c.length() || 1; over = pv.grid.sample(cl, c.x / rc, c.y / rc, c.z / rc); }
    const Eh = E * (T * el * (1 - 0.75 * smoothstepN(0.45, 1.0, over)) + INC_SKY * Lstar * (0.3 + 0.7 * el));
    inc.logGrey = Math.log2(Math.max(1e-9, 0.18 * Eh / Math.PI)) + INC_BIAS;
    inc.weight = w;
    this.post.setIncident(inc.logGrey, w, INC_BELOW, INC_ABOVE);
  }

  /** the view did not move since the last frame (within a millimetre and a few micro-radians) */
  private readonly lastPose = new Float64Array(8).fill(NaN);
  private poseStill(pose: CameraPose): boolean {
    const L = this.lastPose;
    const still = Math.abs(pose.pos[0] - L[0]) < 1e-3 && Math.abs(pose.pos[1] - L[1]) < 1e-3 && Math.abs(pose.pos[2] - L[2]) < 1e-3
      && Math.abs(pose.quat[0] - L[3]) < 2e-6 && Math.abs(pose.quat[1] - L[4]) < 2e-6 && Math.abs(pose.quat[2] - L[5]) < 2e-6
      && Math.abs(pose.quat[3] - L[6]) < 2e-6 && Math.abs(pose.fov - L[7]) < 1e-6;
    L[0] = pose.pos[0]; L[1] = pose.pos[1]; L[2] = pose.pos[2];
    L[3] = pose.quat[0]; L[4] = pose.quat[1]; L[5] = pose.quat[2]; L[6] = pose.quat[3]; L[7] = pose.fov;
    return still;
  }

  /** sine of the sun's elevation at the camera (1 when not near a planet with air) */
  sunElevation = 1;
  /** moonlight on the primary planet as a fraction of its sunlight (dev HUD / probes) */
  moonRatio = 0;

  // ── shadow cascades: what each cascade draws ──
  private cullVis: PlanetVisual | null = null;
  private cullMargin = 50;
  private cullSinEl = 1;
  private readonly cullView = new Vector3();
  private readonly hiddenSmall: { visible: boolean }[] = [];
  private readonly cascadeF = new Frustum();
  /** (stage 1) one cascade's half-spaces for every caster test of the pass; the switches can be turned at run time (the
   * pixel proof compares both in one page) */
  private readonly cullPass = [new CullPass(), new CullPass(), new CullPass(), new CullPass()];
  private readonly cullFloor = [0, 0, 0, 0];
  private cullBed = false;
  private readonly viewPass = new CullPass();
  private readonly cullLists: (CullPass | null)[] = [null, null, null, null, null];
  readonly landCull = { bed: BED_CAST, slab: SH_SLAB };
  private shadowCull(vis: PlanetVisual, sunEl: number): void {
    this.cullVis = vis;
    // terrain throws its shadows over about (relief ÷ tan elevation) — for ~40 m of relief, ~50 m at mid-morning, a few
    // hundred at sunset
    // (the true sun elevation at the camera: camSunElevation answers 1 without an atmosphere)
    this.cullSinEl = _up.copy(vis.camBody).normalize().dot(vis.uniforms.uSunDirBody.value as Vector3);
    const el = Math.max(0.05, Math.min(1, sunEl));
    this.cullMargin = Math.min(450, Math.max(40, (40 * Math.sqrt(1 - el * el)) / el));
    // the view direction in the body frame
    this.cullView.set(0, 0, -1).applyQuaternion(this.camera.quaternion).applyQuaternion(_q4.copy(vis.group.quaternion).invert());
  }
  /**
   * (stage 1, planet/shadowcull.ts) this frame's caster tests, one per cascade, worked out before the uploads so that
   * the trees' lists go up with them: the lowest ground that is seen in the slab of view depths reading the cascade (let
   * out by the filter's kernel and a camera step), the light box, the slab.
   */
  private scanWait = 0;
  private planCascades(vis: PlanetVisual): void {
    const sh = this.shadows, inv = _m4c.copy(vis.group.matrixWorld).invert(), R = vis.pv.params.radius;
    // (shadowlattice.ts: the lattice step each patch may cast with, a few patches a frame)
    vis.lod.planCasters(this.cutFrames > 0 ? 8 : 1.5);
    const bed = this.cullBed = this.landCull.bed && DEEPBED && !WSPILL && this.debugView === 0;
    for (let k = 0; k < sh.cascades; k++) {
      _cc.copy(sh.centers[k]).applyMatrix4(inv);
      const r = sh.radii[k], nearSplit = k >= 1 ? sh.splits[k - 1] : 0, slack = slabSlack(sh.texel[k], sh.splits[k]);
      const near = k >= 1 ? nearSplit - slack : -Infinity, far = k < sh.cascades - 1 ? sh.splits[k] + slack : Infinity;
      const floor = bed ? vis.lod.seenFloorNear(_cc.x, _cc.y, _cc.z, r, vis.camBody, this.cullView, near, far)
        : vis.lod.groundFloorNear(_cc.x, _cc.y, _cc.z, r, vis.camBody, this.cullView, nearSplit);
      this.cullFloor[k] = floor;
      cascadePass(this.cullPass[k], vis.uniforms.uSunDirBody.value as Vector3, this.cullView, vis.camBody, _cc, r,
        Number.isFinite(floor) ? R + floor : -Infinity, near, far, sh.cascadeFrustum(k, this.cascadeF), vis.group.matrixWorld, sh.texel[k]);
    }
  }
  /** (life/treecull.ts) every planet's tree lists of this frame: the cascades that are drawn and the view */
  private listTrees(primary: PlanetVisual | null, shadows: boolean): void {
    for (const v of this.planets.values()) {
      const L = this.cullLists, sh = shadows && v === primary;
      for (let k = 0; k < 4; k++) L[k] = sh && k < this.shadows.cascades ? this.cullPass[k] : null;
      this.viewPass.reset(false).addFrustum(this.frustum, v.group.matrixWorld, 0, 6, 0.25, false);
      L[4] = this.viewPass;
      v.vegetation.buildLists(L, v.camBody);
    }
  }
  /** before cascade k: the ground nearer than the previous split (less the shadow reach) stays out; people and animals
   * only in the first two cascades (a texel of the last is metres wide); k < 0 restores everything */
  private readonly perCascade = (k: number): void => {
    const vis = this.cullVis;
    if (!vis) return;
    const sh = this.shadows;
    // PERF F11: terrain and buildings by shadow REACH — the caster's top above the lowest ground near this cascade
    // and the sun's elevation (shadowreach.ts) bound how far its shadow runs; a low sun draws them all (long
    // evening shadows of the mountains stay). Replaces a fixed 40 m-relief margin (capped at 450 m) for the terrain.
    if (k >= 0 && !REACH_CULL) {
      // (dev A/B ?reach=0: the culling before F11)
      _cc.copy(sh.centers[k]).applyMatrix4(_m4c.copy(vis.group.matrixWorld).invert());
      vis.lod.shadowCascade(k, vis.camBody, this.cullView, k >= 1 ? sh.splits[k - 1] - this.cullMargin : 0, sh.cascadeFrustum(k, this.cascadeF), vis.group.matrixWorld,
        { cx: 0, cy: 0, cz: 0, r: 0, el0: 0, floor: Infinity, legacy: true });
    } else if (k >= 0) {
      _cc.copy(sh.centers[k]).applyMatrix4(_m4c.copy(vis.group.matrixWorld).invert());
      const r = sh.radii[k];
      const nearSplit = k >= 1 ? sh.splits[k - 1] : 0;
      const bed = this.cullBed, floor = this.cullFloor[k], pass = this.landCull.slab && !SH_CACHE ? this.cullPass[k] : null;
      const el0 = Math.asin(Math.max(-1, Math.min(1, this.cullSinEl)));
      const reach = { cx: _cc.x, cy: _cc.y, cz: _cc.z, r, el0, floor, bed, pass, texel: SH_CACHE ? 0 : sh.texel[k] };
      vis.lod.shadowCascade(k, vis.camBody, this.cullView, nearSplit, sh.cascadeFrustum(k, this.cascadeF), vis.group.matrixWorld, reach);
      if (Number.isFinite(floor)) {
        const R = vis.pv.params.radius, cam = vis.camBody, vd = this.cullView, margin = 4 + 0.02 * r;
        const cl = Math.hypot(_cc.x, _cc.y, _cc.z);
        vis.life.buildings.shadowCascade((x, y, z, br) => {
          if (pass && pass.test(x, y, z, br) === 0) return false;
          const d = Math.hypot(x, y, z);
          const e = d + br - (R + floor);
          const d0 = (Math.hypot(x - cam.x, y - cam.y, z - cam.z) + br) * 1.05;
          const run = shadowReach(e, el0, d0, R, margin);
          if (!Number.isFinite(run)) return true;
          const aR = d > br ? Math.asin(br / d) : Math.PI;
          if (cl > 0 && capGap(x / d, y / d, z / d, aR, _cc.x, _cc.y, _cc.z, r, R + floor) > run) return false;
          if (nearSplit > 0) {
            const depthMax = (x - cam.x) * vd.x + (y - cam.y) * vd.y + (z - cam.z) * vd.z + br;
            if (depthMax < nearSplit - (run + Math.max(0, e) + margin)) return false;
          }
          return true;
        });
      }
    } else {
      vis.lod.shadowCascade(k, vis.camBody, this.cullView, 0);
      vis.life.buildings.shadowCascade(null);
    }
    // PERF F6: trees only where their shadow can reach this cascade (was every tree in every cascade: 1.6 M of the
    // 2.4 M shadow triangles of a town view)
    if (k >= 0) {
      vis.vegetation.shadowCascade(k, _cc.x, _cc.y, _cc.z, sh.radii[k], this.cullSinEl, vis.pv.params.radius,
        vis.camBody, k >= 1 ? sh.splits[k - 1] : 0, 2 + 3 * sh.texel[k]);
    } else vis.vegetation.shadowCascade(-1, 0, 0, 0, 0, 1, 1);
    if (k === 2 || (k < 0 && this.hiddenSmall.length)) {
      if (k === 2) {
        for (const name of ['crowds', 'animals']) {
          const o = vis.group.getObjectByName(name);
          if (o && o.visible) { o.visible = false; this.hiddenSmall.push(o); }
        }
      } else {
        for (const o of this.hiddenSmall) o.visible = true;
        this.hiddenSmall.length = 0;
      }
    }
  };

  /** canopy density around the camera (0 above the treetops or out of the woods) and the camera's height above ground */
  private forestK = 0;
  private forestCamH = 0;
  private forestAtCamera(view: WorldView, vis: PlanetVisual | null): void {
    this.forestK = 0;
    if (!vis || !vis.atmo.has || vis.altitude > 400) return;
    const pv = vis.pv;
    const tree = pv.fields.get('tree');
    if (!tree) return;
    const c = vis.camBody;
    const rc = c.length() || 1;
    const ux = c.x / rc, uy = c.y / rc, uz = c.z / rc;
    const h = rc - view.groundRadius(pv, ux, uy, uz);
    this.forestCamH = Math.max(0, h);
    const t = pv.grid.sample(tree, ux, uy, uz);
    this.forestK = smoothstepN(0.35, 0.8, t) * (1 - smoothstepN(14, 30, h));
  }

  /** the same sine, available before the post section (the AO's sun share needs it) */
  private camSunElevation(primary: PlanetVisual | null): number {
    if (!primary || !primary.atmo.has) return 1;
    if (primary.altitude >= primary.atmo.thickness * 2) return 1;
    const up = _up.copy(primary.camBody).normalize();
    return up.dot(primary.uniforms.uSunDirBody.value as Vector3);
  }

  /**
   * Moonlight on the primary planet: direction (world frame, from its centre to the moon's) and illuminance (see
   * MOON_BOOST). Sets the terrain's moon light, a moonlit share of every material's night ambient and _moonDir /
   * _moonE for the clouds and the sky. Returns whether a moon lights the planet.
   */
  private moonLight(view: WorldView, vis: PlanetVisual, starCol: [number, number, number]): boolean {
    const pv = vis.pv;
    const u = vis.uniforms;
    let best = 0;
    for (const m of view.planets) {
      if (m.id === pv.id) continue;
      const dx = m.center[0] - pv.center[0], dy = m.center[1] - pv.center[1], dz = m.center[2] - pv.center[2];
      const d = Math.hypot(dx, dy, dz);
      const R = m.params.radius;
      if (!(d > R * 2)) continue;
      const dm = Math.hypot(m.center[0], m.center[1], m.center[2]) || 1;
      // phase angle at the moon between the star (at the origin) and the planet; Lambert-sphere phase function
      // (star → moon is −centre, moon → planet is −(dx, dy, dz): their angle is that between centre and (dx, dy, dz))
      const cosA = Math.max(-1, Math.min(1, (m.center[0] * dx + m.center[1] * dy + m.center[2] * dz) / (dm * d)));
      const a = Math.acos(cosA);
      const phase = (Math.sin(a) + (Math.PI - a) * Math.cos(a)) / Math.PI;
      const albedo = m.params.atmosphere && m.params.atmosphere.pressure > 0.05 ? 0.3 : 0.12;
      const I = albedo * phase * (R / d) * (R / d) * (sunIlluminance(view.star.luminosity, dm) / Math.max(1e-6, sunIlluminance(view.star.luminosity, Math.hypot(pv.center[0], pv.center[1], pv.center[2]) || 1)));
      if (I > best) { best = I; _moonDir.set(dx / d, dy / d, dz / d); }
    }
    // (art-directed for the ground: from orbit the night side is the cities' — at full strength moonlit snow and ice
    // glowed blue-white beside them once the exposure metered on the few lit pixels)
    const orbitDim = 1 - 0.7 * smoothstepN(vis.atmo.thickness * 2, vis.atmo.thickness * 6, vis.altitude);
    const ratio = Math.min(MOON_CAP, best * MOON_BOOST) * orbitDim;
    this.moonRatio = ratio;
    const dist = Math.hypot(pv.center[0], pv.center[1], pv.center[2]) || 1;
    const E = sunIlluminance(view.star.luminosity, dist);
    _moonE.set(starCol[0] * E * ratio, starCol[1] * E * ratio, starCol[2] * E * ratio);
    const on = ratio > 1e-6;
    // body frame and view space (the planet's uniforms were updated this frame)
    _moonB.copy(_moonDir).applyQuaternion(_q4.copy(vis.group.quaternion).invert());
    const elev = _v3.copy(vis.camBody).normalize().dot(_moonB);
    if (u.uMoonE) {
      (u.uMoonE.value as Vector3).copy(on ? _moonE : _v3.set(0, 0, 0));
      (u.uMoonDirBody.value as Vector3).copy(_moonB);
      (u.uMoonDirView.value as Vector3).copy(_moonB).applyMatrix3(u.uBodyToView.value as Matrix3).normalize();
    }
    // every material also gets a moonlit sky's share of its night ambient while the moon is up at the camera (the
    // direct moonlight itself is the uMoonE term in terrain, buildings, roads, trees, bodies — shaders/moon.glsl.ts)
    if (on) (u.uNightAmbient.value as Vector3).addScaledVector(_moonE, 0.22 * smoothstepN(-0.05, 0.25, elev));
    // the night floor: starlight and airglow (with air) — a moonless night keeps buildings, trees, people and roads faintly
    // readable in a cool grey-blue instead of black against the lit windows (planetview's base airglow is ~5× weaker);
    // (at 0.014 / 0.019 / 0.04 a moonless street at eye height was black past the reach of the lamps) — or starlight
    // alone on an airless world. Seen from orbit the floor is lifted and a rim of it lights the limb (terrainmat
    // uNightRim): the night side reads as a dim world with its coasts and weather — never a black hole in the
    // starfield. An airless world is metered on its sunlit crescent (no night key: there are no city lights to save):
    // a floor ~1/200 of the sun from orbit is a charcoal silhouette under the day exposure's ceiling; the
    // terrain applies the floor on the NIGHT side only (terrainmat), so its day shadows stay black (CONTRACT §16.1).
    // (the lift follows how much of the view is night: over the night side all of it — ×5 with air, where at ×1.6 the
    // starlit land metered against the lit limb and the cities stayed black — but a half-lit world keeps its night half
    // dark beside the day exposure: lifted there, night clouds and snow glowed like a second day side)
    const farK = smoothstepN(Math.max(vis.atmo.thickness, 200) * 2, Math.max(vis.atmo.thickness, 200) * 6, vis.altitude);
    const subSolar = _v3.copy(vis.camBody).normalize().dot(u.uSunDirBody.value as Vector3);
    const lift = farK * (1 - smoothstepN(-0.35, 0.05, subSolar));
    // (with air the floor lifts only once the camera is well over the night side — the sub-solar cosine past about
    // −0.3, the view mostly night: from the dusk limb, with the sun still lighting a third of the disc, a lift on the
    // −0.35 … 0.05 ramp of the airless case lit the night half's clouds and sea ice pale blue at ~40 % of the day side's
    // white — a second day side beside the terminator)
    const liftAir = farK * (1 - smoothstepN(-0.6, -0.2, subSolar));
    this.airlessNight = vis.atmo.has ? 0 : lift;
    this.nightView = vis.atmo.has ? liftAir : 0;
    const nf = this.nightFloor;
    // (×7 over a night side seen from orbit: at ×5 most of the night disc was black — the coasts and snowfields only
    // where the snow caught the starlight)
    // (and ×1.6 at the god's height and below — 1 − farK: the night side seen from orbit keeps its tuned floor — so a
    // moonless town reads in silhouette under the night key: at ×1 its land was ~7e-4, below what the exposure ceiling
    // could lift)
    if (vis.atmo.has) nf.set(0.021, 0.028, 0.058).multiplyScalar((1 + 6 * liftAir) * (1 + 0.6 * (1 - farK)));
    // (airless: starlight alone, as a share of the star's light so a dim or a bright star keeps the same look — ~1/1700
    // of the sun at the ground, black-shadowed by day; from orbit the night half of the disc is a dim charcoal world
    // ~4–5 EV under the sunlit crescent beside it (at 1/150, under the crescent's exposure, it was pure black against
    // space), a little more as the night side fills the view)
    else nf.set(0.92, 0.96, 1.1).multiplyScalar(E * (0.0006 + farK * (0.02 + 0.02 * lift)));
    (u.uNightAmbient.value as Vector3).add(nf);
    if (BOLT_LIGHT && vis.atmo.has) (u.uNightAmbient.value as Vector3).addScaledVector(BOLT_COL, flashOnLand(this.godfx.cloudFlashes, vis.camBody));
    if (u.uNightRim) u.uNightRim.value = farK;
    // the thin starlit edge on the night limb (terrainmat FRAG_AMBIENT): while the view is mostly day (the exposure set
    // by the sunlit side, under which real starlight is black) the night half's silhouette keeps a faint grey outline
    // against space, ~3 % of the sun right at the edge on an airless world (with air the airglow band draws it too);
    // it gives way as the night side fills the view and the night floor itself is lifted
    if (u.uNightEdge) u.uNightEdge.value = farK * E * (vis.atmo.has ? 0.006 : 0.03) * (1 - (vis.atmo.has ? liftAir : lift));
    return on;
  }
  /** 0..1: the view of an airless primary is its night side seen from afar (the exposure key follows it) */
  private airlessNight = 0;
  /** 0..1: the view of a primary with air is its night side seen from afar (the metering counts its starlit ground) */
  private nightView = 0;
  /** this frame's night floor on the primary planet (starlight / airglow irradiance), shared with its clouds */
  readonly nightFloor = new Vector3();
  private wb = new Vector3(1, 1, 1);
  private sun: SunScreen = { uv: new Vector2(-10, -10), onScreen: false, color: new Vector3(1, 1, 1), strength: 0 };
  private wbSnap = true;
  private whiteBalance(primary: PlanetVisual | null, starCol: [number, number, number]): void {
    let r = starCol[0], g = starCol[1], b = starCol[2];
    if (primary && primary.atmo.has) {
      const u = primary.atmo.uniforms;
      const air = 1 / Math.sin((50 * Math.PI) / 180);
      const tau = (i: 'x' | 'y' | 'z') => (u.uBetaR.value[i] * u.uHR.value + u.uBetaMe.value[i] * u.uHM.value + u.uBetaO.value[i] * u.uOzone.value.y) * air;
      r *= Math.exp(-tau('x')); g *= Math.exp(-tau('y')); b *= Math.exp(-tau('z'));
    }
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b || 1;
    const k = 0.5; // partial: keep part of the world's own warmth (sunsets stay golden)
    const tr = (l / Math.max(r, 1e-3)) * k + (1 - k), tg = (l / Math.max(g, 1e-3)) * k + (1 - k), tb = (l / Math.max(b, 1e-3)) * k + (1 - k);
    // ease so flying between worlds does not snap the grade
    const a = this.wbSnap ? 1 : 0.1;
    this.wbSnap = false;
    this.wb.x += (tr - this.wb.x) * a; this.wb.y += (tg - this.wb.y) * a; this.wb.z += (tb - this.wb.z) * a;
    (this.post.tonemapMat.uniforms.uWhite.value as Vector3).copy(this.wb);
  }

  private distOf(v: PlanetVisual, pose: CameraPose): number {
    const c = v.pv.center;
    return Math.hypot(c[0] - pose.pos[0], c[1] - pose.pos[1], c[2] - pose.pos[2]);
  }

  /** skip atmosphere passes for shells behind the camera or smaller than a pixel */
  private shellVisible(v: PlanetVisual, pose: CameraPose): boolean {
    const c = v.pv.center;
    _rel.set(c[0] - pose.pos[0], c[1] - pose.pos[1], c[2] - pose.pos[2]);
    const d = _rel.length();
    const Rt = v.atmo.uniforms.uRt.value;
    if (d < Rt * 1.02) return true;
    const px = (Rt / d) * this.stats.renderH / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    if (px < 0.75) return false;
    _rel.applyMatrix4(this.camera.matrixWorldInverse);
    // behind the camera beyond the shell's radius
    return _rel.z < Rt;
  }

  private sunScreen(pose: CameraPose, primary: PlanetVisual | null): SunScreen {
    const s = this.sun;
    s.uv.set(-10, -10); s.onScreen = false; s.color.set(1, 1, 1); s.strength = 0;
    this.sunElevation = 1;
    _rel.set(-pose.pos[0], -pose.pos[1], -pose.pos[2]).applyMatrix4(this.camera.matrixWorldInverse);
    if (_rel.z < 0) {
      _rel.applyMatrix4(this.camera.projectionMatrix);
      s.uv.set(_rel.x * 0.5 + 0.5, _rel.y * 0.5 + 0.5);
      s.onScreen = s.uv.x > -0.25 && s.uv.x < 1.25 && s.uv.y > -0.25 && s.uv.y < 1.25;
    }
    const bb = blackbody(5800);
    s.color.set(bb[0], bb[1], bb[2]);
    if (primary && primary.atmo.has) {
      const thick = primary.atmo.thickness;
      const inside = 1 - Math.min(1, Math.max(0, (primary.altitude - thick) / (thick * 2)));
      // sun elevation at the camera: low suns give warm, strong shafts
      const up = _up.copy(primary.camBody).normalize();
      const sb = primary.uniforms.uSunDirBody.value as Vector3;
      const el = up.dot(sb);
      this.sunElevation = primary.altitude < thick * 2 ? el : 1;
      const warm = 1 - Math.min(1, Math.max(0, (el - 0.02) / 0.35));
      s.color.set(1, 1 - 0.35 * warm, 1 - 0.65 * warm);
      s.strength = inside * Math.min(1, Math.max(0, (el + 0.03) / 0.08)) * (0.6 + 0.4 * warm);
    }
    return s;
  }

  private updateStats(): void {
    const info = this.three.info;
    this.stats.drawCalls = info.render.calls;
    this.stats.triangles = info.render.triangles;
    let p = 0, w = 0, hc = 0, bt = 0;
    for (const v of this.planets.values()) { p += v.lod.stats.patches; w += v.lod.stats.waterPatches; hc += v.lod.stats.horizonCulled; bt += v.lod.stats.builtTotal; }
    this.stats.patchesBuilt = bt;
    this.stats.gpuPatches = p;
    this.stats.waterPatches = w;
    this.stats.horizonCulled = hc;
  }

  /** read the canvas as a PNG data URL right after a render (no preserveDrawingBuffer needed in the same task) */
  snapshotDataURL(): string {
    return this.canvas.toDataURL('image/png');
  }

  dispose(): void {
    this.godfx.dispose();
    this.ships.dispose();
    this.photoPost.dispose();
    this.worlds.dispose();
    for (const v of this.planets.values()) v.dispose();
    this.planets.clear();
    this.post.dispose();
    this.gtao.dispose();
    this.up?.dispose();
    this.shadows.dispose();
    this.three.dispose();
  }
}

/**
 * PERF s12 (GPU-HUNT-PLAN §1): invalidate an MSAA render target's multisampled colour and depth once nothing will read
 * them again (three resolves them into the target's textures after each render; it invalidates only on OculusBrowser):
 * a tile GPU then need not store the 4x buffers to memory at the end of the pass.
 */
function invalidateMsaa(r: WebGLRenderer, rt: WebGLRenderTarget): void {
  const fb = (r.properties.get(rt) as { __webglMultisampledFramebuffer?: WebGLFramebuffer }).__webglMultisampledFramebuffer;
  if (!fb) return;
  const gl = r.getContext() as WebGL2RenderingContext;
  r.state.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
  r.state.bindFramebuffer(gl.FRAMEBUFFER, null);
}

function ownerOf(o: { name: string; parent: unknown }): string {
  const names: string[] = [];
  let p: { name: string; parent: unknown } | null = o;
  while (p) { if (p.name) names.unshift(p.name); p = p.parent as typeof p; }
  return names.slice(0, 2).join('/') || '(unnamed)';
}

/**
 * (PERF s15) the owner (first two named ancestors) of every typed array's ArrayBuffer and every texture the scene's
 * objects hold (geometry attributes and index, instance matrices / colours, material maps and uniforms)
 */
function sceneOwners(scene: Scene): Map<object, string> {
  const out = new Map<object, string>();
  const put = (k: object | null | undefined, owner: string) => { if (k && !out.has(k)) out.set(k, owner); };
  scene.traverse((o) => {
    const m = o as { geometry?: { attributes?: Record<string, { array?: ArrayBufferView; data?: { array?: ArrayBufferView } }>; index?: { array?: ArrayBufferView } | null }; material?: unknown; name: string; parent: unknown };
    const own = ownerOf(m);
    if (m.geometry?.attributes) {
      for (const k in m.geometry.attributes) { const a = m.geometry.attributes[k]; put((a.array ?? a.data?.array)?.buffer, own); }
      put(m.geometry.index?.array?.buffer, own);
    }
    const im = o as { instanceMatrix?: { array?: ArrayBufferView }; instanceColor?: { array?: ArrayBufferView } | null; _matricesTexture?: object; _indirectTexture?: object; _colorsTexture?: object };
    put(im.instanceMatrix?.array?.buffer, own);
    put(im.instanceColor?.array?.buffer, own);
    put(im._matricesTexture, own); put(im._indirectTexture, own); put(im._colorsTexture, own);
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats as Record<string, unknown>[]) {
      for (const k in mt) { const v = mt[k] as { isTexture?: boolean } | null; if (v && typeof v === 'object' && v.isTexture) put(v, own + ' (textures)'); }
      const un = mt.uniforms as Record<string, { value?: unknown }> | undefined;
      if (un) for (const k in un) {
        const v = un[k]?.value as { isTexture?: boolean } | { isTexture?: boolean }[] | undefined;
        if (Array.isArray(v)) { for (const x of v) if (x && x.isTexture) put(x, own + ' (textures)'); }
        else if (v && v.isTexture) put(v, own + ' (textures)');
      }
    }
  });
  return out;
}

/**
 * (PERF s14 memory audit) the typed arrays live geometries and data textures keep on the CPU after upload, by owner
 * (the first two named ancestors: 'planet-0/vegetation', 'planet-0/life' ...), each array counted once
 */
function cpuRetained(scene: Scene): Map<string, number> {
  const seen = new Set<ArrayBufferLike>();
  const out = new Map<string, number>();
  const add = (owner: string, a: { buffer?: ArrayBufferLike; byteLength?: number } | null | undefined) => {
    if (!a || !a.buffer || seen.has(a.buffer)) return;
    seen.add(a.buffer);
    out.set(owner, (out.get(owner) ?? 0) + (a.buffer.byteLength ?? 0));
  };
  const ownerOf = (o: { name: string; parent: unknown }): string => {
    const names: string[] = [];
    let p: { name: string; parent: unknown } | null = o;
    while (p) { if (p.name) names.unshift(p.name); p = p.parent as typeof p; }
    return names.slice(0, 2).join('/') || '(unnamed)';
  };
  scene.traverse((o) => {
    const m = o as { geometry?: { attributes?: Record<string, { array?: ArrayBufferView }>; index?: { array?: ArrayBufferView } | null }; material?: unknown; name: string; parent: unknown };
    const own = ownerOf(m);
    if (m.geometry?.attributes) {
      for (const k in m.geometry.attributes) add(own, m.geometry.attributes[k].array as never);
      add(own, m.geometry.index?.array as never);
    }
    const im = (o as { instanceMatrix?: { array?: ArrayBufferView }; instanceColor?: { array?: ArrayBufferView } | null });
    add(own, im.instanceMatrix?.array as never);
    add(own, im.instanceColor?.array as never);
    const mats = Array.isArray(m.material) ? m.material : m.material ? [m.material] : [];
    for (const mt of mats as { uniforms?: Record<string, { value?: unknown }> }[]) {
      if (!mt.uniforms) continue;
      for (const k in mt.uniforms) {
        const v = mt.uniforms[k]?.value as { isDataTexture?: boolean; image?: { data?: ArrayBufferView } } | undefined;
        if (v && v.isDataTexture) add(own + ' (textures)', v.image?.data as never);
      }
    }
  });
  return out;
}

/**
 * (PERF s27) ArrayBuffer bytes by holder for the `js heap by owner` line: the scene's typed arrays grouped by kind
 * (terrain pages, vegetation ...), plus what cpuRetained cannot see: the patch worker's reply / recycle buffers, the
 * city-lights accumulators, the field textures' data and the view's per-cell field arrays
 */
function heapByOwner(scene: Scene, planets: Map<number, PlanetVisual>): Map<string, number> {
  const out = new Map<string, number>();
  const add = (k: string, b: number) => { if (b > 0) out.set(k, (out.get(k) ?? 0) + b); };
  for (const [k, v] of cpuRetained(scene)) add(k.replace(/^planet-\d+\//, '').replace(/^(terrain)-L\d+-p\d+(-water)?/, 'terrain pages').replace(/ \(textures\)$/, ' textures'), v);
  const seen = new Set<ArrayBufferLike>();
  const once = (a: { buffer: ArrayBufferLike; byteLength: number }) => { if (seen.has(a.buffer)) return 0; seen.add(a.buffer); return a.buffer.byteLength; };
  for (const vis of planets.values()) {
    const h = vis.lod.heldBytes();
    add('patch replies waiting', h.ready); add('patch recycle sets', h.recycle);
    add('city lights (cpu)', vis.fields.cityLights?.heldBytes() ?? 0);
    for (const t of Object.values(vis.fields.tex)) { const d = t.image?.data as ArrayBufferView | undefined; if (d) add('field textures', once(d)); }
    for (const a of vis.pv.fields.values()) add('view fields', once(a));
    for (const a of [vis.pv.grid.pos, vis.pv.grid.tris, vis.pv.grid.nbr, vis.pv.grid.rev] as (ArrayBufferView | undefined)[]) if (a) add('grid', once(a));
  }
  return out;
}
