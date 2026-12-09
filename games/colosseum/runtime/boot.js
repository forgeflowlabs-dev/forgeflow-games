// Colosseum — bootstrap.
//
// Responsibilities, in order: detect capability -> pick a quality tier ->
// create the renderer -> build the world -> run a fixed-timestep loop.
//
// MULTIPLAYER SEAM: the simulation is advanced in fixed steps from a command
// stream, and rendering only ever reads interpolated state. Nothing here
// reaches into sim state from a rAF callback, so an authoritative server can
// later drive the same step function with the same commands and produce the
// same world (see sim/ for the deterministic pieces).

import * as THREE from "three";
import { Colosseum } from "./view/colosseum.js";
import { Crowd } from "./view/crowd.js";
import { Sky } from "./view/sky.js";
import { Hypogeum } from "./view/hypogeum.js";
import { Gates } from "./view/gates.js";
import { loadFighter, loadBeast, Actor, attachWeapon, makeGladius, makeScutum, makeTrident } from "./view/actors.js";
import { preloadProps, makeWeapon } from "./view/props.js";
import { CAST, ensureCast, castOldBodies, castIsNew } from "./view/cast.js";
import { Showcase } from "./view/showcase.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import { makeSand } from "./view/sand.js";
import { Grounding } from "./view/ground_shadow.js";
import { Equipment } from "./view/equipment.js";
import { Inventory } from "./sim/inventory.js";
import { Armoury } from "./ui/armoury.js";
import * as MATCH from "./sim/match.js";
import { FEEL } from "./sim/combat.js";
import * as WEAPONS from "./data/weapons.js";
const { Match, STATE } = MATCH;
// Read, never assumed: the referee's limit and the step's price come from the
// sim (match.js REFEREE_S, weapons.js DUEL); a sim without them keeps the old
// numbers (150 s, 22 stamina).
const REFEREE_S = MATCH.REFEREE_S ?? 150;
const DUEL = WEAPONS.DUEL || null;
import { BoutView, CombatCamera, BEAST_FILES, MOUNT_FILES, isUnparryable, CAM } from "./view/bout.js";
import { Post } from "./view/post.js";
import { VFX } from "./view/vfx.js";
import { Drama } from "./view/drama.js";
import { HUD } from "./ui/hud.js";
import { Input } from "./core/input.js";
import { LADDER, CHAMPIONS } from "./data/roster.js";
import { Audio } from "./core/audio.js";
import { Menu, SCREEN } from "./ui/menu.js";
import { ARENA } from "./data/arena_spec.js";
import { clamp, damp, TAU } from "./core/util.js";

const container = document.getElementById("game-container");

// Boot forensics: every uncaught error and rejection lands here, so a stalled
// boot can be diagnosed from the console instead of guessed at.
window.__BOOT_ERRORS__ = [];
window.addEventListener("error", (e) => window.__BOOT_ERRORS__.push(String(e.message)));
window.addEventListener("unhandledrejection", (e) => window.__BOOT_ERRORS__.push("rejection: " + String(e.reason && e.reason.message || e.reason)));

// ---------------------------------------------------------------------------
// Quality tier
// ---------------------------------------------------------------------------
function detectQuality() {
  const forced = new URLSearchParams(location.search).get("q");
  if (forced) return forced;
  try {
    const saved = localStorage.getItem("colosseum_quality");
    if (saved) return JSON.parse(saved);
  } catch (e) { /* first run */ }

  // Heuristic starting point from RAM and CPU threads only. Nothing revises the
  // tier afterwards: the only runtime reaction is the resolution scaler (RES,
  // below). These numbers say nothing about the GPU — 16 threads and 32 GB is
  // "high" on an integrated chip too — which is why the GPU class (detectGpu)
  // separately picks the render BUDGET the tier is drawn with.
  const mem = navigator.deviceMemory || 4;
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  if (mobile) return mem >= 6 && cores >= 6 ? "medium" : "low";
  if (mem >= 8 && cores >= 8) return "high";
  if (mem >= 4 && cores >= 4) return "medium";
  return "low";
}

const QUALITY = detectQuality();

/**
 * GPU class from the unmasked renderer string. Integrated chips share memory
 * bandwidth with the CPU, and that is exactly what full-screen half-float
 * multisampled post buffers eat: on the owner's Intel UHD the "high" tier ran
 * 52-78 ms of GPU per frame while the NVIDIA card in the same laptop held a
 * locked 20 ms (audit 2026-11-29). A browser game cannot assume a games PC,
 * and on a dual-GPU Windows laptop Chrome picks the integrated chip by
 * default.
 *
 * "integrated": Intel UHD/HD/Iris (incl. Iris Xe), AMD APU graphics
 *   ("Radeon(TM) Graphics", "Radeon Vega"), software rasterisers (SwiftShader,
 *   llvmpipe, Microsoft Basic Render) and phone/tablet GPUs (Mali, Adreno,
 *   PowerVR).
 * "discrete": NVIDIA, AMD Radeon RX / Pro, Intel Arc, Apple M-series.
 * "unknown": the name is hidden (privacy-hardened browsers) or unrecognised —
 *   the tier then behaves exactly as it did before this existed.
 * `?gpu=integrated|discrete` overrides the guess (test hook).
 */
function detectGpu() {
  const forced = new URLSearchParams(location.search).get("gpu");
  let name = null;
  try {
    // A throwaway context: the real renderer is not created yet, and the
    // budget decides how it is created.
    // Same powerPreference as the real renderer: on a dual-GPU machine whose
    // browser honours it (macOS), a default context can land on the other chip.
    const cv = document.createElement("canvas");
    const attrs = { powerPreference: "high-performance" };
    const gl = cv.getContext("webgl2", attrs) || cv.getContext("webgl", attrs);
    if (gl) {
      const ext = gl.getExtension("WEBGL_debug_renderer_info");
      name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
      // Chrome now returns the unmasked string from RENDERER itself.
      if (!name) name = gl.getParameter(gl.RENDERER);
      const lose = gl.getExtension("WEBGL_lose_context");
      if (lose) lose.loseContext();
    }
  } catch (e) { /* no WebGL here: the renderer will say so */ }
  return { name: name ? String(name) : null, cls: forced === "integrated" || forced === "discrete" ? forced : classifyGpu(name) };
}

function classifyGpu(name) {
  if (!name) return "unknown";
  const s = String(name);
  // AMD APU names first: they contain "RX" / "R7" (Ryzen 2000 "RX Vega 11
  // Graphics", A-series "R7 Graphics") or only a model number ("780M") and
  // would otherwise read as discrete or unknown. Desktop RX Vega 56/64 carry
  // no trailing "Graphics" and stay discrete.
  if (/Radeon(\(TM\))?\s+(RX\s+)?Vega\s?\d{1,2}\s+Graphics/i.test(s)) return "integrated";
  if (/Radeon(\(TM\))?\s+R[2-7]\s+Graphics/i.test(s)) return "integrated";
  if (/Radeon(\(TM\))?\s+\d{3}M\b/i.test(s)) return "integrated";
  // Discrete next: an "Intel Arc" or "Radeon RX" string must not fall into
  // the broader Intel/Radeon integrated patterns below.
  if (/nvidia|geforce|quadro|tesla|\bRTX\b|\bGTX\b/i.test(s)) return "discrete";
  if (/Intel.*\bArc\b/i.test(s)) return "discrete";
  if (/Radeon.*\b(RX|Pro|R9|R7|HD\s?[5-8]\d{3})\b|FirePro/i.test(s)) return "discrete";
  if (/Apple (M\d|GPU)/i.test(s)) return "discrete";
  if (/Intel.*(UHD|HD Graphics|Iris|Graphics\b)|Mesa Intel/i.test(s)) return "integrated";
  if (/Radeon\(TM\) Graphics|Radeon Graphics|Radeon.*Vega|\bVega \d/i.test(s)) return "integrated";
  if (/SwiftShader|llvmpipe|softpipe|Microsoft Basic Render|Software/i.test(s)) return "integrated";
  if (/Mali|Adreno|PowerVR|Apple A\d|Immortalis|Xclipse/i.test(s)) return "integrated";
  return "unknown";
}

const GPU = detectGpu();

// Display refresh sampler. The resolution scaler (RES) needs the display's own
// frame interval as its target — 20 ms on a 50 Hz panel, 13.3 ms at 75 Hz —
// and the best time to see it is NOW: while the assets download the main
// thread mostly waits in awaits and rAF ticks at the display rate with
// nothing to draw. Stops itself when the game loop takes over.
const REFRESH = { deltas: [], last: 0, on: true };
function sampleRefresh(t) {
  if (!REFRESH.on) return;
  if (REFRESH.last) {
    const d = t - REFRESH.last;
    if (d > 3 && d < 250 && REFRESH.deltas.length < 600) REFRESH.deltas.push(d);
  }
  REFRESH.last = t;
  requestAnimationFrame(sampleRefresh);
}
requestAnimationFrame(sampleRefresh);

/**
 * The render budget the tier is drawn with. The user-facing tier (QUALITY)
 * still decides WHAT is drawn — crowd size, segment counts, post on/off —
 * exactly as before; the budget decides HOW EXPENSIVELY: multisampling, shadow
 * map size and filter, and the pixel-ratio ceiling.
 *
 * On an integrated GPU, medium and high use the "integrated" budget: post
 * kept (bloom + grade), no multisampling with a cheap edge filter instead,
 * 1024 shadow map with the 1-tap filter, pixel ratio capped at 1.0. "ultra"
 * stays the explicit opt-in to the full path; "low" is unchanged. On a
 * discrete or unrecognised GPU every tier is exactly today's look (minus the
 * composer's accidental supersampling, fixed in post.js).
 */
const BUDGET = (() => {
  const base = {
    name: QUALITY,
    dprCap: { low: 1.0, medium: 1.25, high: 1.5, ultra: 2.0 }[QUALITY] ?? 1.5,
    samples: QUALITY === "medium" ? 2 : 4,
    fxaa: false,
    bloom: "unreal",                         // post.js bloom kind (PD-01)
    shadow: QUALITY,                         // Sky.setShadowQuality key
    shadowType: THREE.PCFSoftShadowMap,
  };
  if (GPU.cls === "integrated" && (QUALITY === "medium" || QUALITY === "high")) {
    // PD-03: the 2048 sun map is STATIC and soft (VSM) here — drawn once per
    // preset/bout/gate move by view/ground_shadow.js, never per frame.
    return { ...base, name: "integrated", dprCap: 1.0, samples: 0, fxaa: true, bloom: "lite", shadow: "high", shadowType: THREE.VSMShadowMap, aniso: 4 };
  }
  return base;
})();
const DPR_CAP = BUDGET.dprCap;

// ---------------------------------------------------------------------------
// Loading overlay
// ---------------------------------------------------------------------------
const loadEl = document.createElement("div");
loadEl.style.cssText = `position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;
  justify-content:center;background:radial-gradient(ellipse at 50% 40%,#2a1c10,#0d0906 78%);
  z-index:10;color:#e8dcc0;font-family:Georgia,'Times New Roman',serif;transition:opacity .6s`;
loadEl.innerHTML = `
  <div style="font-size:52px;font-weight:900;letter-spacing:5px;
    background:linear-gradient(180deg,#ffeec4,#e0b558 52%,#a8471f);-webkit-background-clip:text;
    background-clip:text;color:transparent;text-align:center">COLOSSEUM</div>
  <div style="font-size:16px;letter-spacing:7px;color:#c9a86e;margin-top:4px">SANDS OF GLORY</div>
  <div style="width:320px;height:8px;border:1px solid #8a6b39;margin-top:34px;overflow:hidden;background:#1a120a">
    <div id="cl-bar" style="width:0%;height:100%;background:linear-gradient(90deg,#8a3418,#e0b558);transition:width .25s"></div></div>
  <div id="cl-txt" style="margin-top:14px;font-size:13px;color:#9c8760;letter-spacing:1px">Raising the arena…</div>`;
container.appendChild(loadEl);
const setProgress = (f, txt) => {
  const b = loadEl.querySelector("#cl-bar");
  if (b) b.style.width = `${Math.round(f * 100)}%`;
  if (txt) loadEl.querySelector("#cl-txt").textContent = txt;
};

// ---------------------------------------------------------------------------
// Renderer
// ---------------------------------------------------------------------------
const renderer = new THREE.WebGLRenderer({
  // With post on, the canvas only ever receives the final full-screen quad, so
  // its own multisampling buys nothing; it matters only for the plain-render
  // fallback. The integrated budget does not pay for it.
  antialias: QUALITY !== "low" && BUDGET.samples > 0,
  powerPreference: "high-performance",
  stencil: false,
});
// Viewport size. The container can legitimately measure 0x0 at boot (hidden
// iframe, a pane that has not laid out yet, display:none ancestor), and a 0x0
// drawing buffer silently renders nothing forever. Fall back to the window and
// keep watching with a ResizeObserver so the game recovers the moment it is
// actually shown.
function viewportSize() {
  const w = container.clientWidth || window.innerWidth || 1280;
  const h = container.clientHeight || window.innerHeight || 720;
  return { w: Math.max(1, w), h: Math.max(1, h) };
}

renderer.setPixelRatio(Math.min(window.devicePixelRatio, DPR_CAP));
{
  const { w, h } = viewportSize();
  renderer.setSize(w, h);
}
// Count per FRAME, not per render() call — see the reset() in frame(). Without
// this, three zeroes the counters at the top of every pass and the reported
// cost is whatever the last full-screen quad happened to be. It also means the
// SHADOW pass is finally included, which it never was: the audit found the
// real per-frame cost was ~2x what this game had been reporting.
renderer.info.autoReset = false;
renderer.shadowMap.enabled = QUALITY !== "low";
renderer.shadowMap.type = BUDGET.shadowType;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.06;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(52, viewportSize().w / viewportSize().h, 0.25, 1200);

// Post-processing. Constructed here so `post` exists for applyViewport below;
// init() is async (the addon passes are fetched) and the game renders through
// the plain path until it resolves, so a slow CDN delays polish, never play.
const post = new Post(renderer, scene, camera, { quality: QUALITY, samples: BUDGET.samples, fxaa: BUDGET.fxaa, bloom: BUDGET.bloom });
post.init().then((on) => console.log(`[post] ${on ? "enabled" : "off"} — ${JSON.stringify(post.stats())}`));

function applyViewport() {
  const { w, h } = viewportSize();
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
  renderer.domElement.style.width = "100%";
  renderer.domElement.style.height = "100%";
  // The composer owns its own render targets and does NOT track the renderer,
  // so a resize that skips it leaves the game rendering at the old resolution
  // and stretching the result.
  if (typeof post !== "undefined" && post) {
    // Exactly the canvas's pixels (post.resize uses them as-is).
    const db = renderer.getDrawingBufferSize(_dbSize);
    post.resize(db.x, db.y);
  }
}
const _dbSize = new THREE.Vector2();
applyViewport();
window.addEventListener("resize", applyViewport);
// A container that lays out late (or a pane being dragged) fires here, not on
// window resize — this is what rescues the 0x0 case.
if (window.ResizeObserver) new ResizeObserver(applyViewport).observe(container);

// ---------------------------------------------------------------------------
// World
// ---------------------------------------------------------------------------
setProgress(0.1, "Raising the arena…");

const sky = new Sky(scene, { timeOfDay: "afternoon" });
sky.setShadowQuality(BUDGET.shadow);
renderer.toneMappingExposure = sky.exposure();

setProgress(0.3, "Raking the harena…");
// The sand carries procedural grain plus a persistent damage layer (blood,
// scuffs, drag trails) composited in the shader — one draw call, no decals.
const { material: sandMaterial, damage: sandDamage } = makeSand(renderer, {
  size: QUALITY === "low" ? 512 : 1024,
  aniso: BUDGET.aniso || 8,
});

setProgress(0.35, "Cutting the travertine…");
const colosseum = new Colosseum({ scene, quality: QUALITY, seed: 20260724, sandMaterial, sky }).build();

setProgress(0.62, "Hanging the gates…");
const gates = new Gates(colosseum.group, { materials: colosseum.mat, colosseum });
const hypogeum = new Hypogeum(colosseum.group, { quality: QUALITY, seed: 20260724, materials: colosseum.mat });

setProgress(0.75, "Seating the mob…");
const crowd = new Crowd(colosseum.group, { quality: QUALITY, seed: 20260724, sky });

// PD-03/04 grounding: flat star-free sand, batched damage stamps, the static
// arena shadow (integrated budget) and the fighters' ground-shadow target.
// Before the environment bake so the probe already sees the new floor.
const grounding = new Grounding({ renderer, scene, sky, colosseum, sandMaterial, sandDamage, gates, hypogeum,
  budget: BUDGET, quality: QUALITY, getBout: () => bout, getShowcase: () => actors });

// Bake the sky into an environment map. Must happen AFTER the geometry exists
// (the bake hides scene meshes so only the sky is captured) and it is what
// stops every metal surface from rendering black.
setProgress(0.9, "Catching the light…");
sky.bakeEnvironment(renderer);

// ---------------------------------------------------------------------------
// Actors. Loaded after the world so the loading bar reflects real work, and
// awaited before the first frame so nothing pops in.
// ---------------------------------------------------------------------------
setProgress(0.94, "Arming the fighters…");

// The career save. Restored before actors so the fighter is built already
// wearing whatever the player last equipped.
const inventory = Inventory.restore();

const actors = { player: null, beast: null };
// The old-cast showcase man, kept off the sand under the new cast (fallback).
let oldShowcase = null;
// Shared libraries the bout view clones combatants from.
const actorLibs = { fighter: null, beasts: {}, armaturae: {}, mounts: {} };

/**
 * The eight generated armatura bodies. Loaded lazily and in parallel: a bout
 * only ever needs the two or three types actually on the card, so paying ~600 KB
 * for all eight up front would be wasted on a 1v1.
 */
const ARMATURA_BODIES = [
  "murmillo", "secutor", "retiarius", "thraex",
  "hoplomachus", "dimachaerus", "provocator", "crupellarius",
  // 2026-07-27: generated (20 credits each). The eques finally rides with his
  // own body; the minotaur is the arena's first mythological SPECTACLE
  // opponent — humanoid frame, identical 24-bone rig, inherits every clip.
  "eques", "minotaur", "scissor",
];

async function ensureArmaturaBodies(ids) {
  const want = [...new Set(ids)].filter((id) => ARMATURA_BODIES.includes(id) && !actorLibs.armaturae[id]);
  if (!want.length) return actorLibs.armaturae;
  const libs = await Promise.all(want.map((id) =>
    loadFighter(`assets/chars/${id}`).catch((e) => {
      console.warn(`[boot] armatura body '${id}' failed to load:`, e && e.message);
      return null;
    })));
  want.forEach((id, i) => { if (libs[i]) actorLibs.armaturae[id] = libs[i]; });
  return actorLibs.armaturae;
}

try {
  // The fighter is the ONLY body the title screen needs. The tiger (4.4 MB —
  // 58% of the old blocking payload) used to sit inside this await and gate
  // first paint; it now streams in AFTER the title reveals, and bouts load
  // their beasts on demand via ensureBeasts().
  const fighterLib = await loadFighter("assets/chars/murmillo");

  actorLibs.fighter = fighterLib;

  actors.player = new Actor(fighterLib, { height: 1.82, name: "player" });
  actors.player.pos.set(-16, 0, 4);
  actors.player.facing = Math.PI * 0.5;
  actors.player.play("idle");
  attachWeapon(actors.player, makeGladius(), { palm: 0.055 });
  // The scutum rides on the forearm facing forward: its local +z (the convex
  // face) must point away from the body, and its long axis runs down the arm.
  attachWeapon(actors.player, makeScutum(), {
    bone: /LeftHand|Hand_L|mixamorig.*LeftHand/i,
    palm: 0.04,
    align: "shield",
  });
  // Visible equipment: bone-attached Roman armour that the armoury drives.
  actors.player.equipment = new Equipment(actors.player);
  actors.player.equipment.applyLoadout({ armour: inventory.armourList() });

  // NEW CAST: the showcase man is built by view/showcase.js (the player's own
  // cast body and kit). The old one is kept off the sand as the fallback in
  // case the cast cannot load; ?cast=old shows him exactly as before.
  if (castIsNew()) { oldShowcase = actors.player; actors.player = null; }
  else scene.add(actors.player.root);

  // Run `fn` only after module evaluation completes. setTimeout(0) is NOT
  // enough: a fast (local) asset load resolves its .then during a LATER
  // top-level await, where macrotasks run while `match` is still in its
  // temporal dead zone — and typeof can't probe a TDZ `let` either. The
  // end-of-eval __FFG3D__ assignment is the deterministic "eval done" signal.
  const afterBoot = (fn) => {
    const go = () => (window.__FFG3D__ ? fn() : setTimeout(go, 100));
    setTimeout(go, 0);
  };

  // Meshy equipment props stream in behind the title screen the same way the
  // tiger does; when they land, the title fighter re-dresses in the real kit.
  preloadProps().then(() => afterBoot(() => {
    if (match || !actors.player || !actors.player.equipment) return;
    actors.player.equipment.applyLoadout({ armour: inventory.armourList() });
    syncHeldGear(inventory);
  }));

  // Title-screen tiger streams in late and never blocks (see above).
  // (tiger_opt.glb: the 0.6 MB rebuild of the 4.4 MB tiger, facing +Z — so
  // it is turned by PI to lie the way the sideways-facing old file lay)
  loadBeast(BEAST_FILES.tiger, { keepPBR: true }).then((beastLib) => {
    actorLibs.beasts.tiger = beastLib;
    actors.beast = new Actor(beastLib, {
      // Quadrupeds are sized by BODY LENGTH. A Bengal tiger is ~2.0 m nose to
      // tail-base; sizing by "height" turns a big cat into a house cat.
      length: 2.05,
      name: "beast",
      restClip: "idle",
      clipMap: { idle: "Idle_Lie Prone", walk: "Walk", run: "Run", attack: "Attack", howl: "Howl" },
    });
    actors.beast.pos.set(2, 0, 6);
    actors.beast.facing = Math.PI;
    actors.beast.play("idle");
    // `match` is a let declared further down the module — same TDZ hazard as
    // the props above, same afterBoot gate.
    afterBoot(() => { if (!match) scene.add(actors.beast.root); });
  }).catch((e) => console.warn("[boot] tiger stream-in failed:", e && e.message));
} catch (e) {
  console.error("[boot] actor load failed:", e);
  window.__ACTOR_ERR__ = String(e && e.message || e);
}

// CROWD IMPOSTORS — photograph real people into the card atlas.
//
// The six civilians in assets/crowd/ are Meshy-generated Romans (three calm,
// three cheering) and they exist for exactly one reason: an impostor card is
// two triangles whatever it depicts, so detail in the SOURCE is free at
// runtime. Baking them replaces both the one-gladiator-cloned-18,000-times
// atlas and the geometric near tier. If they fail to load, the bake falls
// back to the gladiator and the near tier keeps its mesh — the crowd is never
// missing, only less varied.
const CROWD_PEOPLE = [
  { file: "plebs_m1", cheer: false },
  { file: "matron_f1", cheer: false },
  { file: "senator_m1", cheer: false },
  { file: "plebs_m2_cheer", cheer: true },
  { file: "woman_f2_cheer", cheer: true },
  { file: "youth_m3_cheer", cheer: true },
];
try {
  const loaded = await Promise.all(CROWD_PEOPLE.map((p) =>
    loadBeast(`assets/crowd/${p.file}.glb`)
      .then((g) => ({ scene: g.scene, cheer: p.cheer, file: p.file }))
      .catch(() => null)));
  const people = loaded.filter(Boolean);
  if (actorLibs.fighter || people.length) {
    const ok = crowd.bakeImpostors(renderer, actorLibs.fighter, {
      makeBody: actorLibs.fighter
        ? () => new Actor(actorLibs.fighter, { height: 1.75, name: "impostor_bake" })
        : null,
      people,
    });
    console.log(`[boot] crowd impostors ${ok ? `baked from ${people.length} people` : "SKIPPED"}`);
  }
} catch (e) {
  console.warn("[boot] crowd impostor bake failed:", e && e.message);
}

// SHADER PRE-WARM, with a render target BOUND.
//
// Adopted from Claude-of-Duty's measured post-mortem: three.js compiles a
// program per material x lighting x target-format VARIANT, and compiling
// against the canvas alone keyed 25 of their 47 programs to a variant the
// game never used — every first muzzle flash and first decal then hit a
// 100-600 ms mid-combat compile. compileAsync with a scratch target bound
// builds the variants the real frames will use, before frame 1. Async, so a
// slow GPU delays readiness, never play.
// The combat VFX exists before the pre-warm so its materials are compiled with
// everything else: the ground telegraph used to compile (and, until it was
// pooled, re-link) on the first swing of a bout.
const vfx = new VFX(scene, { sand: sandDamage, camera });

async function prewarmShaders() {
  const warm = vfx.warmupMeshes();
  for (const m of warm) scene.add(m);
  try {
    const rt = new THREE.WebGLRenderTarget(64, 64, { samples: 0 });
    renderer.setRenderTarget(rt);
    await renderer.compileAsync(scene, camera);
    renderer.setRenderTarget(null);
    await renderer.compileAsync(scene, camera);   // the canvas variant too
    rt.dispose();
    console.log(`[boot] shaders pre-warmed — ${renderer.info.programs.length} programs`);
  } catch (e) {
    console.warn("[boot] shader pre-warm skipped:", e && e.message);
  }
  for (const m of warm) scene.remove(m);
}
await prewarmShaders();

setProgress(1.0, "Ready.");

// ---------------------------------------------------------------------------
// Bout runtime — the pieces that turn the headless sim into a fight you watch.
// ---------------------------------------------------------------------------
const audio = new Audio({ volumes: inventory.settings.volumes || null });
// Decode the SFX as soon as the browser lets us; music streams separately.
audio.preload().then((r) => console.log(`[audio] ${r.loaded}/${r.loaded + r.failed} sfx decoded`));
const hud = new HUD(document.getElementById("hud"));
const input = new Input();
// ONE TOUCH LAYER. The shell's universal overlay (game_controls.js) would draw
// a second stick and a lone "space" button over the game's own touch controls
// (core/input.js: the stick and the duel buttons). Its public switch turns it
// off for this page only — the shell's fullscreen / sound / pause bar stays.
try {
  if (window.FFG_TOUCH) { window.FFG_TOUCH.config.enabled = false; window.FFG_TOUCH.hide(); }
} catch (e) { console.warn("[boot] shell touch overlay could not be turned off:", e && e.message); }
const combatCam = new CombatCamera(camera);
// (v72) THE MOMENTS and the crowd as a judge (view/drama.js): CLOSE CALL, PERFECT PARRY, RIPOSTE, the
// stands' boos and chants. Its slow-down scales the real time fed to the fixed-step accumulator (frame()).
const drama = new Drama({ hud, audio, crowd, cam: combatCam });
// The rig stays inside the podium wall (it used to be able to sit in the seats).
combatCam.bounds = { a: ARENA.floor.a, b: ARENA.floor.b };

let bout = null;        // BoutView
let match = null;       // Match
/** The card being fought and the mercy it owed at the start ({ id, before }). */
let boutMercy = null;

/** The intro card's line when this card owes mercy (0 = none): one line. */
function mercyLine(def, n) {
  if (!n) return "";
  if (def.beasts && def.beasts.length) return n >= 2 ? "The beasts were hunted hard all week — they are slower now" : "The beasts were run yesterday — they are not fresh";
  if (def.type === "joust") return n >= 2 ? "His horse is tired from the week's passes" : "His horse ran yesterday — it is not fresh";
  const many = (def.opponents || []).length > 1 || !!def.waves || !!def.endless;
  if (many) return n >= 2 ? "They have fought all week — they are worn" : "They fought yesterday — they are not fresh";
  return n >= 3 ? "He has fought all week — he is worn, and he knows it"
    : n === 2 ? "He fought again yesterday — he is slower now"
    : "He is not fresh — he fought yesterday";
}
/** The defeat screen's line when the loss raised the mercy. */
function easierLine(def) {
  return "Your next try at this bout will be a little easier.";
}
// Bumped by every startMatch. Deferred callbacks capture it so a timer armed by
// one bout can never act on a later one — see the guard on the results timeout.
let matchEpoch = 0;

/**
 * Start one ladder entry.
 *
 * Async because the armatura bodies this card needs are loaded on demand —
 * a 1v1 pulls two bodies, not all eight.
 */
async function startMatch(matchId) {
  endMatch();
  // Fresh sand for every bout (2026-11-30): blood and scuffs used to carry over
  // from bout to bout and pile up into lakes across a session — the result card
  // itself promises "Same card, fresh sand". The stains stay through the verdict
  // and the result screen; they are raked away when the next bout starts.
  sandDamage.clear();
  const epoch = ++matchEpoch;
  const def = LADDER.find((m) => m.id === matchId) || LADDER[0];
  // (the "cannot be parried" line's spacing is per bout: a time kept from the
  // last bout's clock silenced the first kick of the next one)
  _unpSaidT = -99;

  bout = new BoutView(scene, actorLibs, { sand: sandDamage, crowd, gates, hypogeum, vfx });

  // DIFFICULTY and MERCY (ship pass): the Settings choice (Tiro = "easy",
  // Gladiator = "normal"; an old save has none: normal) and the losses in a
  // row to this card (0..3) go to the match; the sim applies what they mean.
  // A sim that does not read them ignores the two extra fields.
  const difficulty = inventory.difficulty ? inventory.difficulty() : "normal";
  const mercy = inventory.mercyFor ? inventory.mercyFor(def.id) : 0;
  boutMercy = { id: def.id, before: mercy };

  match = new Match({
    def, inventory, seed: (Date.now() ^ 0x9e3779b9) >>> 0,
    difficulty, mercy,
    hooks: {
      onSpawn: (list) => {
        for (const s of list) {
          // Stamp the armatura so the view can pick the right helmet crest.
          s.fighter.armaturaId = s.fighter.armaturaId || (s.fighter.champion && s.fighter.champion.armatura) || null;
          bout.spawn(s.fighter, s.role);
        }
      },
      onEvent: (e) => {
        bout.onEvent(e);
        onCombatSound(e);
        drama.onEvent(e, match);
        // Two layers per impact: the lens moves (CombatCamera) and the image
        // bites (Post). Neither one alone reads as weight.
        if (e.type === "ridden") _ridden.set(e.target, e);
        if (e.type === "hit") {
          // the lens moves by the blow's weight (and harder when it is yours
          // or on you); a kick is a short shove of the lens
          const W = MOVE_WEIGHT[e.move] ?? (e.heavy ? 1 : 0.4);
          const near = e.attacker === "player" || e.target === "player" ? 1 : 0.45;
          combatCam.addShake((0.16 + W * 0.42) * near * (e.leak ? 0.5 : 1)); post.impact((0.3 + W * 0.7) * near);
          if (e.castDir != null) combatCam.addKick(Math.sin(e.castDir), Math.cos(e.castDir), (0.015 + W * 0.05) * near);
          // Floating damage number over the body that took it: a blow ridden
          // by the 3-second cap, or leaking through a bare-blade block, is a
          // smaller number (never the full figure)
          const rd = _ridden.get(e.target);
          const small = !!e.leak || !!(rd && rd.attacker === e.attacker && match && Math.abs(match.combat.time - (rd.t || 0)) < 0.02);
          _ridden.delete(e.target);
          hud.damage(new THREE.Vector3(e.x, 1.55, e.z), e.damage || 0,
            { zone: e.zone, heavy: !small && (e.heavy || e.move === "heavy"), mine: e.attacker === "player", taken: e.target === "player", small });
        }
        else if ((e.type === "block" || e.type === "parry") && (e.target === "player" || e.attacker === "player")) {
          // the third damage class: a blow stopped by the guard, over the guard
          const t = match && match.combat && match.combat.get(e.target);
          // (his parry of YOUR blow is "PARRIED", over you, in the colour of a blow taken)
          const theirs = e.type === "parry" && e.attacker === "player";
          const at = theirs ? match.combat.get("player") : t;
          // (v72: a PERFECT parry has its own tag - drama.js - instead of the plain one)
          if (at && !(e.type === "parry" && e.target === "player" && drama.perfectParry(e))) hud.damage(new THREE.Vector3(at.x, 1.75, at.z), 0, { kind: theirs ? "parried" : e.type });
          if (e.type === "parry") {
            combatCam.pushIn(0.04, 0.25);
            // the riposte prompt: the first three parries the player ever lands
            if (e.target === "player" && (_tips.riposte || 0) < 3) {
              _tips.riposte = (_tips.riposte || 0) + 1; saveTips();
              hud.hint(input.touchSeen ? "PARRIED — tap ATTACK now: the riposte" : "PARRIED — CLICK now: the riposte", 1.1);
            }
          }
        }
        else if (e.type === "parry") combatCam.pushIn(0.025, 0.22);
        else if (e.type === "kicked") {
          if (e.attacker === "player" || e.target === "player") { combatCam.addShake(e.guarded ? 0.35 : 0.25); post.impact(0.5); }
          if (e.guarded) { const t = match && match.combat.get(e.target); if (t) hud.damage(new THREE.Vector3(t.x, 1.75, t.z), 0, { kind: "opened" }); }
        }
        else if (e.type === "dodged" && (e.target === "player" || e.attacker === "player")) {
          const t = match && match.combat.get(e.target);
          // "EVADED" for the first three ever (spec 6)
          if (t && e.target === "player" && (_tips.evaded || 0) < 3) { _tips.evaded = (_tips.evaded || 0) + 1; saveTips(); hud.damage(new THREE.Vector3(t.x, 1.75, t.z), 0, { kind: "evaded" }); }
        }
        else if (e.type === "death") { combatCam.addShake(0.8); post.impact(1.3, 0.42); }
        else if (e.type === "shield_break" || e.type === "guard_break") { combatCam.addShake(0.5); post.impact(0.85, 0.3); }
      },
      onCue: onMatchCue,
      onState: (s, m) => {
        if (s === STATE.ENTRY) { audio.crowdStart(); audio.music("prematch", { fade: 1.0 }); }
        else if (s === STATE.FIGHT) audio.music(def.type === "champion" ? "boss" : "combat", { fade: 1.6 });
        if (s === STATE.ENTRY) {
          // (v71) THE RETURNING PLAYER'S SHORT ENTRANCE. A bout already fought on this save (won or lost):
          // the entry starts CAM.intro.quick.skip s in (applied after the sim's first entry tick, so the
          // gate still opens), the men walk the last stretch, the card is shorter. The first bout ever
          // keeps the whole entrance. Any key / click / tap skips to the glide (stepSim, _introSkipNow).
          const quick = ((inventory.wins | 0) + (inventory.losses | 0)) > 0;
          _intro = { advance: quick ? CAM.intro.quick.skip : 0, skip: false };
          bout.introQuick = quick ? CAM.intro.quick.skip : 0;
          // The bout's intro card (PRESENTATION 8.3) over the entry and salute:
          // both men, their emblems, the bout's name, type and purse. A named
          // champion gets his own name and trait line — the crowd already
          // knows him; now the player does too. BEGIN takes it down.
          const champ = def.champion && CHAMPIONS.find((c) => c.id === def.champion);
          const TRAIT_LINES = {
            relentless: "He does not rest between exchanges.",
            duelist: "Time your blows — he parries what he reads.",
            iron: "He does not tire. His guard does not break.",
            unyielding: "Wounded, he only hardens.",
            emperor: "The crowd is his. Your lungs will feel it.",
          };
          hud.introFor(def, m.spawned, { champ, trait: champ ? TRAIT_LINES[champ.trait] || "" : "",
            // (5.0 s, not 6.4: the card is down — its fade done — before the opening
            // shot glides into the fight rig over the salute's last 1.1 s: view/bout.js CAM.intro)
            playerSub: `${inventory.rank().name} · ${inventory.wins} won`, seconds: _intro.advance ? CAM.intro.quick.card : 5.0,
            // one line when the card owes mercy (the losses in a row to it)
            mercyLine: mercyLine(def, boutMercy && boutMercy.id === def.id ? boutMercy.before : 0) });
        }
        else if (s === STATE.FIGHT) hud.banner("BEGIN", "", 1.1);
        else if (s === STATE.VERDICT) {
          drama.endBout();
          const v = m.verdict || {};
          hud.banner(v.playerWon ? "VICTORIA" : (v.spared ? "MISSIO" : "DEFEAT"),
            v.playerWon ? "" : (v.spared ? "The mob grants you your life" : ""), 3.0);
        }
      },
      onResult: (r) => {
        hud.banner(r.playerWon ? "VICTORIA" : (r.spared ? "MISSIO" : "DEFEAT"),
          `${r.purse} aurei${r.rankUp ? `  ·  ${r.rankUp.toUpperCase()}` : ""}`, 4.0);
        // Let the banner and the crowd land before the results card appears.
        //
        // GUARDED ON THE EPOCH. This timer used to call endMatch() unguarded,
        // and endMatch() sets `match = null`. startMatch awaits
        // ensureArmaturaBodies() before calling match.start(), so a timer armed
        // by the PREVIOUS bout landing inside that await nulls the NEW match and
        // the next line throws "Cannot read properties of null (reading
        // 'start')". A ladder sweep hit it on 4 of 28 bouts — g4 The Net, v1 The
        // Pursuer, v4 The Substitute and c1 Iron Gaul were simply unplayable —
        // and a player starting their next fight within 3.2 s of a verdict hits
        // exactly the same race.
        // the defeat screen says so when this loss made the next attempt easier
        const after = inventory.mercyFor ? inventory.mercyFor(def.id) : 0;
        const easier = !r.playerWon && boutMercy && boutMercy.id === def.id && after > boutMercy.before;
        setTimeout(() => {
          if (epoch !== matchEpoch) return;      // a newer bout already owns the sand
          endMatch();
          menu.showResult({ ...r, easierNext: easier ? easierLine(def) : null }, def.name);
          audio.music("ludus", { fade: 2.0 });
        }, 3200);
      },
    },
  });
  // (what this bout was given, for the rig and the debug overlay: read-only)
  boutMercy.difficulty = difficulty;

  // Hide the idle showcase actors while a real bout owns the sand.
  if (actors.player) actors.player.root.visible = false;
  if (actors.beast) actors.beast.root.visible = false;

  // Load exactly the bodies this card calls for BEFORE anyone is spawned,
  // otherwise the view silently falls back to the shared placeholder. The
  // Meshy equipment props ride along — ~1.1 MB once, instant ever after —
  // so every bout actor gets the real galea/cuirass/blades, never a mix.
  // (?cast=new: view/cast.js loads the new bodies and their clips instead;
  // both cast calls are pass-throughs under the default ?cast=old.)
  await Promise.all([ensureArmaturaBodies(castOldBodies(match.requiredBodies(), def)), ensureCast(match), preloadProps()]);

  // THE DAY IS THE CAREER'S CLOCK. Four authored lighting presets shipped
  // while every bout ran hardcoded "afternoon" — arena_spec's own comment
  // calls the moving sun the most cinematic thing in the scene. A tiro
  // fights in the cool morning card; the marquee bouts own the dusk. The
  // env-map re-bake keeps every metal honest under the new sky.
  const TOD_BY_RANK = {
    tiro: "morning", gregarius: "midday", veteranus: "afternoon",
    primus: "afternoon", champion: "dusk", legend: "dusk",
  };
  const tod = TOD_BY_RANK[def.rank] || "afternoon";
  if (sky.todKey !== tod) {
    sky.setTimeOfDay(tod);
    renderer.toneMappingExposure = sky.exposure();
    try { sky.bakeEnvironment(renderer); } catch (e) { console.warn("[boot] env re-bake failed:", e && e.message); }
    // The mid/far crowd impostors are UNLIT quads baked under afternoon
    // light — at dusk they glowed like a stadium of lamps over a dark floor.
    // MeshBasicMaterial.color multiplies the atlas, so a scalar per preset
    // keeps the baked variety while following the sun down. Read from the
    // preset (spec 3.2: 1.0 by day, 0.85 at the golden hour — the sun now
    // lights the bowl at every hour, so the old 0.58 dusk dimming is gone).
    const dim = (sky.preset && sky.preset.crowdDim) ?? 1.0;
    crowd.group.traverse((o) => {
      if (o.material && o.material.isMeshBasicMaterial) o.material.color.setScalar(dim);
    });
  }

  // Beasts load per species, on demand, from the roster's staged files
  // (BEAST_FILES: leopard, tiger_opt, lion, aurochs — assets/beasts/beasts.json);
  // a species without one falls back to the tiger with a console warning
  // instead of silently wearing stripes.
  for (const b of def.beasts || []) {
    if (actorLibs.beasts[b]) continue;
    try {
      if (!BEAST_FILES[b]) throw new Error("no staged file");
      actorLibs.beasts[b] = await loadBeast(BEAST_FILES[b], { keepPBR: true });
      console.log(`[boot] beast staged: ${b} (${BEAST_FILES[b]})`);
    } catch (e) {
      if (!actorLibs.beasts.tiger) {
        try { actorLibs.beasts.tiger = await loadBeast(BEAST_FILES.tiger, { keepPBR: true }); } catch (e2) { /* logged below */ }
      }
      actorLibs.beasts[b] = actorLibs.beasts.tiger;
      console.warn(`[boot] no staged model for beast '${b}' — tiger stand-in`);
    }
  }
  // A venatio can begin before the title tiger stream-in finished.
  if ((def.beasts || []).length && !actorLibs.beasts.tiger) {
    try { actorLibs.beasts.tiger = await loadBeast(BEAST_FILES.tiger, { keepPBR: true }); } catch (e) { console.warn("[boot] tiger load failed"); }
  }

  // The joust needs its mount. Loaded on demand like the armatura bodies —
  // the warhorse has no business in the boot payload of a foot bout. (The
  // tacked, painted rebuild; its bronze fittings keep their metal: keepPBR.)
  if (def.type === "joust" && !actorLibs.mounts.warhorse) {
    try {
      actorLibs.mounts.warhorse = await loadBeast(MOUNT_FILES.warhorse, { keepPBR: true });
    } catch (e) {
      console.warn("[boot] warhorse failed to load:", e && e.message);
    }
  }

  match.start();
  lastMatchId = def.id;
  tutor = def.type === "paegniarius" ? makeTutor() : null;
  _boutTips = {};
  bout.blunted = def.type === "paegniarius";     // wooden swords: no blood
  // Settings "Blow markers" (new fight; save settings.markers, absent = on): the ground fans
  bout.markers = inventory.blowMarkers ? inventory.blowMarkers() : true;
  // Settings "Dramatic moments" (v72; save settings.drama, absent = on); the OS's reduced-motion wish drops
  // the lens push (the slow-down and the tags stay: they move no camera)
  drama.reset({ enabled: inventory.dramaticMoments ? inventory.dramaticMoments() : true,
    reducedMotion: !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches) });
  // Everyone else gets one controls line during the entry ceremony dead time.
  // (new fight: not in the joust — the lance has its own controls, and the sword's line
  // "CLICK cuts · E kick · SPACE roll" sat over the tilt)
  if (!tutor && def.type !== "joust") {
    // the controls line names the real controls of THIS device
    hud.prompt(input.isTouchUI()
      ? "ATTACK cuts · hold it = heavy · GUARD (tap as he strikes = parry) · KICK · ROLL + stick"
      : "CLICK cuts · hold = heavy · E kick · SHIFT guard (tap as he strikes = parry) · SPACE + A/D roll", 6);
    // and the one thing this opponent punishes (contract round 2)
    const foes = match.combat.hostilesTo(match.player ? match.player.team : 0);
    // (v71 fixer) on 'easy' a side roll on the read clears the sweep too (DIFFICULTY.easySweepSide, player._sweepSide):
    // the old line told an easy player something the rules no longer do
    if (foes.some((f) => f.armaturaId === "minotaur")) hud.hint(match.player && match.player._sweepSide
      ? "Roll out of his sweeps as they come — BACK is best, it takes you out of his reach"
      : "Roll BACK out of his sweeps — a roll to the side will not clear them", 7);
    else if (foes.some((f) => !f.isBeast && (f.weaponId === "hasta" || f.weaponId === "trident" || f.weaponId === "contus"))) hud.hint("Get inside the spear — but he will shove you out", 7);
  }
  // Fresh bout, fresh hands: nothing pressed in the menus carries in, the
  // soft lock starts on the nearest hostile, and the rig starts behind the
  // player with him framed.
  clearPlayerInput();
  lockOn.id = null; lockOn.farT = 0;
  combatCam.enabled = true;
  {
    const p0 = match.player, t0 = p0 ? softLockTarget(p0, 0, false) : null;
    combatCam.reset(p0 ? { x: p0.x, z: p0.z } : null, t0 ? { x: t0.x, z: t0.z } : null);
  }
  hud.show();
  camRig.auto = false;
  audio.crowdStart();
  return match;
}

function endMatch() {
  drama.endBout();
  if (bout) { bout.clear(); bout = null; }
  match = null;
  paused = false;          // a dead match must never leave the sim frozen
  _buf.attack = null; _buf.dodge = 0; _stretchLog.length = 0; _hold.on = false;
  combatCam.enabled = false;
  lockOn.id = null;
  input.releaseLock();     // the results card needs a cursor
  hud.hide();
  audio.crowdStop();
  if (actors.player) actors.player.root.visible = true;
  if (actors.beast) actors.beast.root.visible = true;
}

// ---------------------------------------------------------------------------
// Duel feedback state (duel-onscreen lane, 2026-12-01)
// ---------------------------------------------------------------------------
/** How heavy each move reads: whoosh, grunt, camera kick, crowd. */
const MOVE_WEIGHT = { light: 0.3, light3: 0.55, thrust: 0.4, riposte: 0.6, heavy: 1.0, kick: 0.25 };
/** fighter id -> the whoosh still owed to his blow in flight (sim time). */
const _whoosh = new Map();
// The effort grunt waits two sim ticks: a blow thrown and cancelled on the
// same tick (a guard pressed with the attack, a feint) never grunts.
const _effort = new Map();
// ONE SOUND PER MAN PER BLOW. One blow reaches this bus as several events on
// the same tick (react + hit; block + leaking hit; hit:kick + kicked): each
// plays its own cue only once per man within 0.1 s of sim time.
const _cueAt = new Map();
function cueOnce(cue, who) {
  const now = match ? match.combat.time : 0, k = cue + "|" + who, t = _cueAt.get(k);
  if (t != null && Math.abs(now - t) < 0.1) return false;
  _cueAt.set(k, now);
  if (_cueAt.size > 64) for (const [kk, tt] of _cueAt) if (Math.abs(now - tt) > 1) _cueAt.delete(kk);
  return true;
}
/** target id -> the 'ridden' event of this tick (its hit shows a smaller number). */
const _ridden = new Map();
/** What the player last pressed, for the refused pulse ("no breath for a thrust"). */
let _lastPress = null;
/** The sim's refused `move` (ship pass) in the pulse's words. */
const REFUSED_NAME = { light: "a cut", light3: "the third cut", thrust: "a thrust", heavy: "a heavy", kick: "a kick", riposte: "the riposte", step: "a roll", dodge: "a roll", attack: null };
/** When the last "cannot be parried" line was said (sim time): never two at once. */
let _unpSaidT = -99;
/** Is this hostile's blow coming at the player (his lunge target, or no other man nearer)? */
function aimedAtPlayer(f) {
  const p = match && match.player;
  if (!p || !p.alive || !f) return false;
  if (f._lungeTarget) return f._lungeTarget === p;
  return Math.hypot(f.x - p.x, f.z - p.z) < 4;
}
/** One-off teaching tips, counted across sessions (a NEW key; nothing renamed). */
const _tips = (() => { try { return JSON.parse(localStorage.getItem("colosseum_duel_tips") || "{}") || {}; } catch (e) { return {}; } })();
// (v71 fixer) per-bout tip state (not saved): reset by startMatch
let _boutTips = {};
function saveTips() { try { localStorage.setItem("colosseum_duel_tips", JSON.stringify(_tips)); } catch (e) { /* private mode */ } }

/** Fire the whooshes whose blade is arriving (stepSim, after match.update). */
function fireWhooshes() {
  if (!match) return;
  const now = match.combat.time;
  for (const [id, g] of _effort) {
    const f = match.combat.get(id);
    if (!f || !f.alive || f.swingSeq !== g.seq || (f.phase !== "windup" && f.phase !== "active")) { _effort.delete(id); continue; }
    if (now + 1e-6 >= g.at) { _effort.delete(id); audio.play("effort", { x: f.x, z: f.z, gain: g.gain, rate: g.rate }); }
  }
  if (!_whoosh.size) return;
  for (const [id, w] of _whoosh) {
    const f = match.combat.get(id);
    if (!f || !f.alive || f.swingSeq !== w.seq || (f.phase !== "windup" && f.phase !== "active")) { _whoosh.delete(id); continue; }
    if (now + 1e-6 >= w.at) {
      _whoosh.delete(id);
      if (w.move === "kick") audio.foley("whoosh", { x: f.x, z: f.z, gain: 0.35, weight: 0.05 });
      else audio.foley("whoosh", { x: f.x, z: f.z, gain: 0.55 + w.weight * 0.45, weight: w.weight });
    }
  }
}

/**
 * Combat events -> sound. Kept separate from the visual routing in bout.js so
 * neither can silently change the other.
 */
function onCombatSound(e) {
  if (tutor) tutor.onEvent(e);   // the tutorial listens to the same bus
  const at = (id) => {
    const f = match && match.combat.get(id);
    return f ? { x: f.x, z: f.z } : {};
  };
  switch (e.type) {
    case "swing": {
      if (!e.move) {
        // the old rules (no move named): as before
        audio.play("swing", { ...at(e.id), gain: 0.55 });
        if (Math.random() < 0.45) audio.play("effort", { ...at(e.id), gain: 0.5 });
        break;
      }
      // THE WHOOSH ARRIVES WITH THE BLADE, not with the commit (spec 6): it is
      // queued against the sim's own clock and fired in stepSim a little
      // before the damage tick of THIS swing (an upgrade re-queues it; a feint,
      // a reel or a new swing drops it).
      const W = MOVE_WEIGHT[e.move] ?? 0.4;
      const T = (Math.ceil((e.windupT || 0.4) * 60 - 1e-6) + 1) / 60 - (e.elapsed || 0);
      const f = match && match.combat.get(e.id);
      _whoosh.set(e.id, { at: match.combat.time + Math.max(0, T - (0.1 + W * 0.12)), seq: f ? f.swingSeq : 0, weight: W, move: e.move });
      // the effort grunt, by class: a heavy always, a kick or a third cut often
      const gp = e.move === "heavy" ? 1 : e.move === "light3" || e.move === "riposte" || e.move === "kick" ? 0.6 : 0.3;
      if (Math.random() < gp) _effort.set(e.id, { at: match.combat.time + 2 / 60 - 1e-6, seq: f ? f.swingSeq : 0, gain: 0.4 + W * 0.3, rate: e.move === "heavy" ? 0.9 : undefined });
      // A BLOW THAT CANNOT BE PARRIED (every kick, the giant's sweeps): its
      // fan is violet, and the first few times one comes at the player a
      // line says what to do instead of the guard tap
      if (f && f.team !== (match.player ? match.player.team : 0) && aimedAtPlayer(f) && isUnparryable(e, f)) {
        const k = e.move === "kick" ? "unpKick" : "unpSweep";
        if ((_tips[k] || 0) < 3 && match.combat.time - (_unpSaidT || -99) > 4) {
          _tips[k] = (_tips[k] || 0) + 1; saveTips(); _unpSaidT = match.combat.time;
          hud.hint(e.move === "kick" ? "Attack or roll — a kick cannot be parried" : "Roll BACK — his sweep cannot be parried", 2.4);
        }
      }
      break;
    }
    case "swing_hold": {
      // THE DELAYED BLOW: the blade arrives `extra` s later, so does its whoosh
      const w = _whoosh.get(e.id);
      if (w) w.at += Math.max(0, e.extra || 0);
      const f = match && match.combat.get(e.id);
      // the read, said the first times a veteran holds a blow on the player
      if (f && match.player && f.team !== match.player.team && aimedAtPlayer(f) && (_tips.held || 0) < 2) {
        _tips.held = (_tips.held || 0) + 1; saveTips();
        hud.hint("He holds his blow — parry the release, not the start", 2.6);
      }
      break;
    }
    case "kick_whiff":
      // the foot finds air: a scuff (the whoosh was already queued)
      audio.foley("scuff", { ...at(e.attacker), gain: 0.5 });
      break;
    case "hit": {
      const W = MOVE_WEIGHT[e.move] ?? (e.heavy ? 1 : 0.4);
      if (e.move === "kick") {
        if (cueOnce("thud", e.target)) audio.foley("thud", { x: e.x, z: e.z, gain: 0.9 });
        if (cueOnce("hurt", e.target)) audio.play("hurt", { x: e.x, z: e.z, gain: 0.45 });
        break;
      }
      audio.play("hit", { x: e.x, z: e.z, gain: (e.leak ? 0.5 : 0.7) + W * 0.3 });
      // a heavy lands with a low blow under the flesh; a riposte has a steel tail
      if (W >= 0.9 && cueOnce("thud", e.target)) audio.foley("thud", { x: e.x, z: e.z, gain: 0.7 });
      if (e.move === "riposte") audio.foley("ring", { x: e.x, z: e.z, gain: 0.25, weight: 0.2, when: 0.04 });
      // (a leak's steel-on-steel was already played by its 'block' event)
      if (e.leak && cueOnce("block", e.target)) audio.play("block", { x: e.x, z: e.z, gain: 0.5 });
      if (cueOnce("hurt", e.target)) audio.play("hurt", { x: e.x, z: e.z, gain: e.leak ? 0.35 : 0.45 + W * 0.4 });
      audio.crowdSurge(e.leak ? 0.12 : 0.18 + W * 0.4, 0.12);
      // Being hit had no screen response at all — a bar twitched in a corner.
      if (e.target === "player" && post) post.impact(e.heavy ? 0.9 : 0.55, 0.3);
      break;
    }
    case "block": {
      // steel on wood for a shield, steel on steel for a blade guard
      const t = match && match.combat.get(e.target);
      const shield = t && t.shieldId && t.shieldId !== "none" && !t.shieldBroken;
      cueOnce("block", e.target);
      if (shield) audio.play("block", { ...at(e.target), gain: e.move === "heavy" ? 0.95 : 0.7 });
      else { audio.foley("ring", { ...at(e.target), gain: 0.45, weight: 0.1, bright: 1.25 }); audio.play("block", { ...at(e.target), gain: 0.35, rate: 1.4 }); }
      audio.crowdSurge(0.12, 0.2);
      _whoosh.delete(e.attacker);
      break;
    }
    case "parry":
      // A DISTINCT RING (spec 6), not the block sample pitched up
      audio.foley("ring", { ...at(e.target), gain: 1.0, weight: e.move === "heavy" ? 1 : 0.6 });
      audio.crowdSurge(0.5, 0.1);
      _whoosh.delete(e.attacker);
      break;
    case "kicked":
      if (cueOnce("thud", e.target)) audio.foley("thud", { x: e.x, z: e.z, gain: 1.0 });
      if (e.guarded && cueOnce("block", e.target)) audio.play("block", { x: e.x, z: e.z, gain: 0.55, rate: 0.8 });
      if (cueOnce("hurt", e.target)) audio.play("hurt", { x: e.x, z: e.z, gain: 0.4 });
      // a guard kicked open: the stands laugh and cheer
      audio.crowdSurge(e.guarded ? 0.45 : 0.25, 0.15);
      break;
    case "dodged":
      // the blade passes through air; the attacker strains after it
      audio.foley("whoosh", { ...at(e.attacker), gain: 0.6, weight: MOVE_WEIGHT[e.move] ?? 0.5 });
      audio.play("effort", { ...at(e.attacker), gain: 0.55, rate: 0.95 });
      audio.crowdSurge(0.28, 0.35);           // a slow "ooh"
      _whoosh.delete(e.attacker);
      break;
    case "dodge":
      audio.foley("scuff", { ...at(e.id), gain: 0.7 });
      break;
    case "cancel":
      _whoosh.delete(e.id); _effort.delete(e.id);
      break;
    case "react":
      if ((e.kind === "reel" || e.kind === "stagger") && cueOnce("hurt", e.id)) audio.play("hurt", { ...at(e.id), gain: e.kind === "reel" ? 0.6 : 0.45 });
      if (e.kind === "winded" && cueOnce("hurt", e.id)) audio.play("hurt", { ...at(e.id), gain: 0.5, rate: 0.8 });
      if (e.kind !== "flinch") _whoosh.delete(e.id);
      break;
    case "parry_miss":
      audio.foley("tick", { ...at(e.id), gain: 0.6 });
      if (e.id === "player") hud.pulseStamina("missed parry");
      break;
    case "pass_begin":
      audio.horn("begin", 0.5);
      audio.crowdSurge(0.3, 0.15);
      // (v71 fixer) THE TILT SAYS HOW TO TILT. No device was told how to lower the lance (critic v71 p_j1: no
      // button and no line on a phone). The first two passes name this device's control; the lance is lowered
      // by the first press of the pass, and a press in the last half-second before the meeting (sim/joust.js
      // JOUST.couchWindow) is the clean one.
      // (one short line: on a phone the three-line version sat over the oncoming rider, the thing being timed)
      if ((e.pass | 0) <= 2) hud.prompt(input.isTouchUI()
        ? "Tap LANCE just before you meet"
        : "CLICK just before you meet — it lowers the lance", 3.6);
      break;
    case "joust_shield":
      audio.play("block", { x: e.x, z: e.z, gain: 0.95 });
      audio.crowdSurge(0.4, 0.1);
      break;
    case "joust_body":
      audio.play("hit", { x: e.x, z: e.z, gain: 1.0 });
      audio.play("hurt", { x: e.x, z: e.z, gain: 0.7 });
      audio.crowdSurge(0.6, 0.1);
      break;
    case "joust_unhorse":
      audio.play("shield_break", { x: e.x, z: e.z, gain: 1.0 });
      audio.play("death", { x: e.x, z: e.z, gain: 0.8 });
      audio.crowdSurge(1.0, 0.08);
      break;
    case "refused":
      audio.play("click", { gain: 0.5, rate: 0.7 });
      // say WHICH blow had no breath behind it: the sim names it (`move`, ship
      // pass); a sim that does not is answered from the press that was refused
      if (e.id === "player") hud.pulseStamina(`no breath for ${REFUSED_NAME[e.move] || _lastPress || "a blow"}`);
      break;
    case "clash":
      // Steel-on-steel bind: the ring, lower and heavier than a parry's
      audio.foley("ring", { x: e.x, z: e.z, gain: 0.9, weight: 1, bright: 0.8 });
      audio.crowdSurge(0.35, 0.1);
      _whoosh.delete(e.a); _whoosh.delete(e.b);
      break;
    case "net_throw":
      audio.play("swing", { ...at(e.id), gain: 0.7, rate: 0.55 });
      break;
    case "net_hit":
      audio.play("block", { x: e.x, z: e.z, gain: 0.8, rate: 1.5 });
      audio.crowdSurge(0.45, 0.1);
      if (e.target === "player" && hud.prompt) hud.prompt("ENTANGLED — the mesh has you!", 1.8);
      break;
    case "net_free":
      if (e.id === "player" && hud.clearPrompt) hud.clearPrompt();
      break;
    case "weapon_drop":
      // (a disarm on the tick of a guard break: the break's crash is already
      // playing; the blade landing on the sand is a ring, not a second crash)
      if (cueOnce("shield_break", e.id)) audio.play("shield_break", { x: e.x, z: e.z, gain: 0.7, rate: 1.3 });
      else audio.foley("ring", { x: e.x, z: e.z, gain: 0.4, weight: 0.3, bright: 0.7, when: 0.12 });
      audio.crowdSurge(0.5, 0.1);
      if (e.id === "player" && hud.prompt) hud.prompt("DISARMED — walk onto your blade to take it up!", 3.0);
      break;
    case "weapon_pickup":
      audio.play("click", { gain: 0.7, rate: 1.2 });
      if (e.id === "player" && hud.clearPrompt) hud.clearPrompt();
      break;
    case "bypass":
    case "maul":
      // A sica hooking the rim / a cat coming OVER the shield. These landed
      // as damage-through-a-correct-block with zero feedback, which the
      // playtest read as "block randomly fails" — the single legibility
      // caveat on an otherwise-perfect telegraph audit. A scraping pitch-bent
      // swing plus a HUD line names the mechanic the moment it first happens.
      audio.play("swing", { ...at(e.target), gain: 0.8, rate: 0.55 });
      audio.play("block", { ...at(e.target), gain: 0.4, rate: 1.5 });
      if (e.target === "player" && hud.prompt) {
        hud.prompt(e.type === "maul" ? "Over the rim — the beast climbs the shield!"
          : "Hooked past the rim — the sica curls around a guard!", 2.6);
      }
      break;
    case "shield_break":
    case "guard_break":
      cueOnce("shield_break", e.id);
      audio.play("shield_break", { ...at(e.id), gain: 1.0 });
      audio.crowdSurge(0.7, 0.1);
      if (e.id === "player") hud.prompt(e.type === "guard_break" ? "GUARD BROKEN — get out of reach" : "SHIELD BROKEN", 1.4);
      break;
    case "death":
      audio.play("death", { x: e.x, z: e.z, gain: 1.0 });
      audio.crowdSurge(1.0, 0.08);
      break;
    case "yield":
      // (finish lane) the training bout's tutor raises his hand: nobody dies on a rudis card
      audio.crowdSurge(0.6, 0.1);
      hud.prompt("HE YIELDS — the bout is yours", 2.2);
      break;
    case "uncovered":
      // (v71 fixer) WHY THAT BLOW HURT MORE. On 'easy' the lighter enemy blows are for a man who covers
      // (combat.js _uncovered, the rules lane's `uncovered` event): the first full-weight blow on a man who
      // has not guarded or rolled for the window says so, on this device's own controls. Once per stretch
      // (the sim re-arms it when he covers again), and not more than once in 20 s of fight.
      if (e.id === "player" && match && (match.time - (_boutTips.uncoveredAt ?? -99)) >= 20) {
        _boutTips.uncoveredAt = match.time;
        hud.hint(input.isTouchUI() ? "GUARD or ROLL — or take full blows"
          : "Cover up — SHIFT guards, SPACE rolls: an open man takes full blows", 4);
      }
      break;
    case "lesson_hold":
      // (v71 fixer) the tutor stands until the lessons are taught (combat.js _lessonFloor; Match.tutorLesson)
      if (e.id !== "player" && !_boutTips.lessonHold) { _boutTips.lessonHold = true; hud.hint("He stands until the lesson is done", 3.5); }
      break;
    default: break;
  }
}

/** Match cues drive the building: gates, lifts, horns. */
function onMatchCue(name, data) {
  cueLog.push({ t: +(frames / 60).toFixed(2), kind: "match", name, ...data });
  if (name === "gate_open") {
    gates.open(data.gate);
    audio.play("gate", { gain: 0.7 });
    audio.crowdHush(0.6, 1.1);
    // Beasts come up out of the hypogeum instead of walking through a door.
    if (match && (match.def.beasts || []).length && data.gate === "triumphalis") hypogeum.open(0);
  } else if (name === "horn") {
    // The cornu is the signature sound of the games — synthesised, because no
    // library on the F: drive contains a Roman brass instrument.
    audio.horn(data.kind === "begin" ? "begin"
      : data.kind === "tertiarius" ? "tertiarius"
      : data.kind === "wave" ? "wave" : "fanfare");
    crowd.react(data.kind === "begin" ? 0.85 : 0.55);
    audio.crowdSurge(data.kind === "begin" ? 0.9 : 0.6, 0.5);
    if (data.kind === "fanfare") crowd.startWave({ laps: 1, speed: 2.6, strength: 1 });
  } else if (name === "verdict") {
    crowd.react(data.playerWon ? 1.0 : 0.6);
    audio.horn(data.playerWon ? "victory" : "death", 0.46);
    audio.crowdSurge(data.playerWon ? 1.0 : 0.5, data.playerWon ? 0.12 : 0.6);
    audio.music(data.playerWon ? "victory" : "defeat", { loop: false });
  } else if (name === "wave") {
    hud.banner(`WAVE ${data.wave}`, `of ${data.of}`, 1.8);
    crowd.react(0.8);
  }
}

// ---------------------------------------------------------------------------
// Armoury. The paper doll IS the live fighter, so a purchase is visible on the
// body the instant it is made.
// ---------------------------------------------------------------------------
const armoury = new Armoury(document.getElementById("hud"), inventory, {
  onEquip: (slot, id, inv) => {
    if (actors.player && actors.player.equipment) {
      actors.player.equipment.applyLoadout({ armour: inv.armourList() });
    }
    // Weapon and shield live on hand bones and are rebuilt by the actor layer.
    syncHeldGear(inv);
  },
  onPreviewRotate: (on) => { camRig.preview = on; },
});

// ---------------------------------------------------------------------------
// Menus. The game now OPENS on the title screen instead of a free-look arena.
// ---------------------------------------------------------------------------
const menu = new Menu(document.getElementById("hud"), {
  inventory, audio, ladder: LADDER,
  hooks: {
    onStartMatch: (id) => { startMatch(id); audio.play("confirm"); },
    // Settings needs the live Input to read and flip strafe handedness.
    getInput: () => input,
    onArmoury: () => { armoury.show(); },
    onBlacksmith: () => { armoury.show("smith"); },
    onTraining: () => { armoury.show("training"); },
    onNewCareer: () => {
      if (actors.player && actors.player.equipment) {
        actors.player.equipment.applyLoadout({ armour: inventory.armourList() });
      }
    },
    onQuality: () => { /* applied on the next boot; the note in Settings says so */ },
  },
});

// Returning from the armoury/blacksmith/training goes back to the hub.
armoury.hooks.onClose = () => { if (!match) menu.show(SCREEN.HUB); };

// ---------------------------------------------------------------------------
// SHOWCASE (new cast): the player's own gladiator between bouts — title, ludus,
// armoury — and the camera that frames him (view/showcase.js; its API is
// window.__FFG3D__.showcase). null under ?cast=old: the old showcase above.
// ---------------------------------------------------------------------------
const showcase = castIsNew() ? new Showcase({
  scene, camera, sky, inventory, actors, canvas: renderer.domElement,
  isBusy: () => !!match,
  getScreen: () => menu.screen,
  getArmoury: () => armoury,
  // the cast could not build him: the old man stands in, as before
  fallback: () => {
    if (!oldShowcase || actors.player) return;
    actors.player = oldShowcase;
    actors.player.root.visible = !match;
    scene.add(actors.player.root);
  },
}) : null;
if (showcase) showcase.refresh();

// ---------------------------------------------------------------------------
// Pause
// ---------------------------------------------------------------------------
// ESC used to call endMatch() directly: the bout was destroyed with no
// confirmation, no verdict, no purse, no recorded loss and no gear wear —
// a free rewind of any losing fight, on the key every player presses in their
// first session. There was also no pause of any kind: the fixed-step loop ran
// unconditionally and window.__PAUSE__ (which the shell's pause button and the
// fullscreen-exit handler in game_controls.js drive) was never assigned, so
// both silently no-opped.
let paused = false;
// Buffered player intents — see the INPUT BUFFER block in stepSim.
// (finish lane) how long a roll press is held for (s): a cut's commitment is 0.6-0.8 s
const DODGE_BUF = 0.8;
const _buf = { attack: null, dodge: 0, dodgeS0: 0 };
// (v72 fixer) THE BUFFER IN A MOMENT'S SLOW-DOWN. The buffer counts fight time, but a CLOSE CALL stretches the
// roll in real time: a man who presses his cut on a normal rhythm after the roll (0.3-0.55 s real) pressed it,
// in fight time, EARLIER in the roll than he would have without the slow-down, and 0.35 s of fight time could
// run out before the roll let him swing (critic d_g1_lateatk2: 4 of 7 such cuts lost). drama.stretch counts
// the seconds of real time the slow-downs have added (real - fight); a press's window is lengthened by the
// stretch from BUF_LOOK s before it to now, so it is judged on the rhythm the player saw. With no slow-down
// near it the window is exactly what it was. (The same for the roll press, and for hold-to-heavy below.)
const BUF_LOOK = 0.6;
const _stretchLog = [];      // [{ t: fight time, s: drama.stretch }] per step, the last ~1.5 s
function stretchAt(t) {
  for (let i = _stretchLog.length - 1; i >= 0; i--) if (_stretchLog[i].t <= t) return _stretchLog[i].s;
  return _stretchLog.length ? _stretchLog[0].s : drama.stretch;
}
const _hold = { on: false, seq: -1, s0: 0, released: false, latched: false };

/**
 * NO INPUT LEAKS (audit fix 5, test T3). Every pressed edge, mouse button,
 * touch one-shot and BUFFERED attack/dodge is dropped on pause, resume, any
 * menu change, pointer-lock change and focus loss. Clicking Resume used to
 * throw an attack the instant the sim resumed (idle -> wind-up, stamina
 * 99 -> 89): the click sat in `pressed` (and Space pressed while paused sat
 * there too) because stepSim — the only consumer — does not run while paused.
 */
/**
 * (v71) The ceremony clock, moved forward only: the entry and the salute are presentation (nothing can hurt
 * anyone; the sim reads no state from them but their length), so a returning player's entry is started
 * `advance` s in, and a skip moves the clock to where the lens starts gliding into the fight rig
 * (CAM.intro.blend before FIGHT) and takes the card down. Never backwards, never past the glide's start.
 */
let _intro = null;
function _introAdvance() {
  const B = CAM.intro.beats;
  if (_intro.advance > 0 && match.state === STATE.ENTRY && match.stateT > 0) {
    match.stateT = Math.max(match.stateT, Math.min(B.entry - 0.05, _intro.advance));
    _intro.advance = 0;
  }
  if (_intro.skip) {
    _intro.skip = false; _intro.advance = 0;
    if (match.state === STATE.ENTRY) { match.stateT = Math.max(match.stateT, B.entry); match.update(0, {}); }
    if (match.state === STATE.SALUTE) {
      const glide = B.salute - CAM.intro.blend;
      if (match.stateT < glide) { match.stateT = glide; _intro.skipped = true; }
    }
    hud.clearIntro();
  }
}

function clearPlayerInput() {
  input.clear();
  input.takeAnyPress();
  _buf.attack = null; _buf.dodge = 0; _stretchLog.length = 0; _hold.on = false;
}

// SOFT LOCK (COMBAT_DIRECTION 3.4). The target used to be "nearest hostile,
// every tick", recomputed in three places — in a melee it flipped whenever two
// men were at similar range, and the player could not choose whom to fight.
const lockOn = { id: null, farT: 0 };
function softLockTarget(p, dt, switchPressed) {
  if (match && match.joust) {
    // The joust has no combat roster; frame the other rider.
    const o = match.joust.riders && match.joust.riders.opponent;
    return o && typeof o.x === "number" ? o : null;
  }
  const foes = match ? match.combat.hostilesTo(p.team) : [];
  if (!foes.length) { lockOn.id = null; return null; }
  const dist = (f) => Math.hypot(f.x - p.x, f.z - p.z);
  const nearest = () => foes.reduce((a, b) => (dist(a) < dist(b) ? a : b));
  let t = lockOn.id ? foes.find((f) => f.id === lockOn.id) : null;
  if (!t) {
    // bout start, or the target went down: the nearest
    t = nearest(); lockOn.farT = 0;
  } else if (switchPressed && foes.length > 1) {
    // next hostile to the RIGHT of the current one, as seen on screen
    const L = combatCam.lookYaw;
    const rel = (f) => -Math.atan2(Math.sin(Math.atan2(f.x - p.x, f.z - p.z) - L), Math.cos(Math.atan2(f.x - p.x, f.z - p.z) - L));
    const order = foes.slice().sort((a, b) => rel(a) - rel(b));
    t = order[(order.indexOf(t) + 1) % order.length];
    lockOn.farT = 0;
  } else if (dist(t) > 9 && foes.some((f) => f !== t && dist(f) < 4)) {
    // he ran off and someone else is in your face: after 1.5 s, re-lock
    lockOn.farT += dt;
    if (lockOn.farT >= 1.5) { t = nearest(); lockOn.farT = 0; }
  } else lockOn.farT = 0;
  lockOn.id = t.id;
  combatCam.targetId = t.id;
  return t;
}

function setPaused(on) {
  paused = !!on;
  clearPlayerInput();
  if (paused) {
    input.releaseLock();     // the pause card needs a cursor
    audio.music("menu", { fade: 0.6 });
  } else if (match) {
    audio.music(match.def.type === "champion" ? "boss" : "combat", { fade: 0.8 });
  }
}

function pauseMatch() {
  if (!match || paused) return;
  setPaused(true);
  menu.show(SCREEN.PAUSE);
}

menu.hooks.onResume = () => {
  setPaused(false); menu.hide();
  // The Resume click is a user gesture: take the mouse back with it (spec 3.4).
  if (match && !input.touchSeen) input.requestLock();
};

// ---------------------------------------------------------------------------
// Pointer lock (W03). Requested by the first click on the canvas in a bout
// (input.js swallows that click — it is the request, not an attack) and by
// Resume. Esc releases it; losing it mid-fight pauses, so the player never
// fights with a free cursor and a dead mouse. Refused twice -> a hint, and the
// assist goes strong (input.camAssist) so the fight stays in frame.
// Verified at the local URL only; the portal iframe needs `allow-pointer-lock`
// in its sandbox (see memory: portal-iframe-pointerlock) and is checked on the
// real site after a deploy.
// ---------------------------------------------------------------------------
let lockLostAt = 0;
input.attachPointerLock(renderer.domElement, {
  wanted: () => !!(match && !paused && combatCam.enabled && (!menu.screen || menu.screen === SCREEN.NONE) && !armoury.open),
  onChange: (locked, { self }) => {
    clearPlayerInput();
    if (!locked && !self && match && !paused) {
      lockLostAt = performance.now();
      pauseMatch();
    }
  },
  onBlocked: () => {
    if (match) hud.hint("Mouse capture blocked — click the game or reload", 6);
  },
});
// Any menu change (pause card, Settings, results, the hub) drops pending
// input and frees the cursor.
menu.hooks.onScreen = (screen) => {
  clearPlayerInput();
  if (screen && screen !== SCREEN.NONE) input.releaseLock();
};
window.addEventListener("blur", () => clearPlayerInput());
document.addEventListener("visibilitychange", () => { if (document.hidden) clearPlayerInput(); });

// Defeat begs a rematch; the results screen offers the same card back.
let lastMatchId = null;
menu.hooks.onRetry = () => { if (lastMatchId) { menu.hide(); startMatch(lastMatchId); } };

// ---------------------------------------------------------------------------
// Onboarding — the tutorial bout TEACHES, driven by real events.
//
// The only controls documentation in the game was one italic paragraph inside
// Settings. t1 is literally titled "Learn the guard" and spawned zero
// instruction. This walks a new player through the four verbs against the
// paegniarius, each step gated on the player actually DOING the thing.
// ---------------------------------------------------------------------------
let tutor = null;
/**
 * THE LESSONS OF THE FIRST BOUT (COMBAT_DIRECTION 5.3 / W12, duel rules):
 * measure, cut, chain, guard, parry, kick, the roll aside — each prompt names the
 * REAL control on this device (keys and mouse on a desktop, the on-screen
 * buttons on a phone), and each lesson moves on when the player has done the
 * thing. A lesson that needs the tutor to offer something he may not offer
 * (a heavy to parry, a thrust to step from) also moves on after a while, with
 * the lesson said, so nobody is stuck in the first bout.
 */
function makeTutor() {
  const touch = () => input.isTouchUI();
  // [prompt on a desktop, prompt on a touch screen]
  const L = [
    { id: "measure", d: "W A S D — walk to just outside his reach, then step IN", t: "LEFT STICK — walk to just outside his reach, then step in" },
    { id: "cut", d: "CLICK — a cut, the moment you press", t: "Tap ATTACK — a cut, the moment you press" },
    { id: "chain", d: "CLICK again as the cut ends — two or three cuts in one chain", t: "Tap ATTACK again as the cut ends — a chain of cuts" },
    { id: "guard", d: "HOLD SHIFT (or RMB) — take his blows on the guard", t: "HOLD GUARD — take his blows on the guard" },
    // (round 4 / ship pass: the parry is a read of HIS blow — from veteranus
    // every blow has its own rhythm — so the lesson names the fan, not a beat)
    { id: "parry", d: "Tap SHIFT when the fan is almost full — the PARRY. Then CLICK: the riposte", t: "Tap GUARD when the fan is almost full — the PARRY. Then ATTACK: the riposte", lesson: "heavy" },
    { id: "kick", d: "E — kick his raised guard open, then CLICK at once", t: "KICK his raised guard open, then ATTACK at once", lesson: "guard" },
    { id: "step", d: "SPACE + A / D — roll aside as the point comes, not when he starts", t: "ROLL with the stick sideways — as the point comes, not when he starts", lesson: "thrust" },
    { id: "heavy", d: "HOLD CLICK (or K) — the heavy: slow, and it breaks guards", t: "HOLD ATTACK — the heavy: slow, and it breaks guards" },
  ];
  return {
    step: 0, t: 0, moved: 0, hits: 0, chain: 0, blocks: 0, parries: 0, kicks: 0, steps: 0, evaded: 0, heavies: 0,
    parryMiss: 0, lastX: null, lastZ: null, done: false,
    onEvent(e) {
      if (e.type === "hit" && e.attacker === "player") this.hits++;
      if (e.type === "swing" && e.id === "player" && (e.chain || 1) >= 2 && e.move !== "kick") this.chain++;
      if (e.type === "swing" && e.id === "player" && e.move === "heavy") this.heavies++;
      if (e.type === "block" && e.target === "player") this.blocks++;
      if (e.type === "parry" && e.target === "player") this.parries++;
      if (e.type === "parry_miss" && e.id === "player") this.parryMiss++;
      // (new fight: the kick lesson is passed by a kick that LANDS — counting the swing moved the lesson on
      // the tick the foot left the sand, the tutor let his guard go, and the kick met no guard to open)
      if (e.type === "kicked" && e.attacker === "player") this.kicks++;
      if (e.type === "dodge" && e.id === "player") this.steps++;
      if (e.type === "dodged" && e.target === "player") this.evaded++;
    },
    tick(m) {
      const p = m.player;
      if (!p || !p.alive || m.state !== "fight") return;
      if (this.lastX !== null) this.moved += Math.hypot(p.x - this.lastX, p.z - this.lastZ);
      this.lastX = p.x; this.lastZ = p.z;
      this.t += FIXED_DT;
      if (this.done) return;
      const lesson = L[this.step];
      if (!lesson) {
        hud.prompt(touch() ? "Finish it." : "Finish it.", 4);
        this.done = true;
        // (v71 fixer) the lessons are taught: the tutor's floor goes and the next blow that would end him makes him yield
        if (typeof m.tutorLesson === "function") { try { m.tutorLesson(null, 0, { open: false }); } catch (err) { /* logged above */ } }
        return;
      }
      let txt = touch() ? lesson.t : lesson.d, ok = false, late = 0;
      // THE TUTOR OFFERS WHAT THE LESSON IS ABOUT (ship pass): his covering
      // guard for the kick, slow heavies for the parry, thrusts for the step —
      // match.tutorLesson(kind, seconds), asked once at the lesson's start.
      // The sim that has it also keeps offering pulled blows to a student
      // below his mercy line, so the lanista's water is not needed then.
      const lessonsBySim = typeof m.tutorLesson === "function";
      if (this._asked !== this.step) {
        this._asked = this.step;
        if (lessonsBySim) {
          // (v71 fixer) open: while a lesson is on, the tutor does not go below his floor (Match.tutorLesson)
          try { m.tutorLesson(lesson.lesson || null, lesson.lesson ? 45 : 0, { open: true }); } catch (err) { console.warn("[tutor] tutorLesson failed:", err && err.message); }
        }
      }
      // (the sponge also comes mid-lesson, before he reaches his mercy line —
      // only for a sim whose tutor stops offering blows below it)
      if (!lessonsBySim && ["guard", "parry", "kick", "step", "heavy"].includes(lesson.id) && p.hp < p.maxHp * 0.5) {
        p.hp = Math.round(p.maxHp * 0.7);
        hud.hint("The lanista sends water — on your feet", 2.2);
      }
      switch (lesson.id) {
        case "measure": ok = this.moved > 4; break;
        case "cut": ok = this.hits >= 1; break;
        case "chain": txt += `  (${Math.min(2, this.chain)}/2)`; ok = this.chain >= 2; late = 40; break;
        case "guard": txt += `  (${Math.min(3, this.blocks)}/3)`; ok = this.blocks >= 3; late = 45; break;
        case "parry":
          // the missed tap is explained once, the first time it happens
          if (this.parryMiss && !this._missSaid) { this._missSaid = true; hud.hint(touch() ? "A tap of GUARD on nothing costs breath — wait for his blow" : "A tap of SHIFT on nothing costs breath — wait for his blow", 3.5); }
          ok = this.parries >= 1; late = 45; break;
        case "kick": ok = this.kicks >= 1; late = 35; break;
        case "step": ok = this.evaded >= 1 || (this.steps >= 2 && this.t > 12); late = 35; break;
        case "heavy": ok = this.heavies >= 1; late = 35; break;
        default: break;
      }
      hud.prompt(txt);
      if (ok || (late && this.t > late)) {
        this.step++; this.t = 0;
        // THE LANISTA'S SPONGE. The tutor stops offering blows to a student he
        // has beaten below his mercy line (45 %), and the guard, parry and
        // step lessons are ABOUT his blows: they timed out with nothing to
        // practise on and the bout ran out on the referee's clock (critic).
        // Between lessons the student is sent water — back to 70 % — so the
        // lessons that need the tutor's blows always get them. (Blunted
        // training bout: nothing is at stake; the sim's mercy rule itself is
        // the sim lane's.)
        const next = L[this.step];
        if (!lessonsBySim && next && ["guard", "parry", "kick", "step", "heavy"].includes(next.id) && p.hp < p.maxHp * 0.7) {
          p.hp = Math.round(p.maxHp * 0.7);
          hud.hint("The lanista sends water — on your feet", 2.2);
        }
      }
    },
  };
}
menu.hooks.onForfeit = () => {
  // Route the forfeit through the SAME verdict path a defeat takes, so the
  // loss, the purse and the wear are all real. _decide(false) moves the match
  // to VERDICT; the normal beat flow then runs EXIT and _finish -> settle.
  setPaused(false);
  menu.hide();
  if (match && !match.result) { if (match.forfeit) match.forfeit(); else match._decide(false); }
};

// The shell contract every sibling FFG game exposes (see aether-isles
// runtime/ffg_shell.js): the portal pause button and the fullscreen-exit
// auto-pause both drive this object.
window.__PAUSE__ = {
  pause: () => pauseMatch(),
  resume: () => { if (paused) { setPaused(false); if (menu.screen === SCREEN.PAUSE) menu.hide(); } },
  toggle: () => { paused ? window.__PAUSE__.resume() : pauseMatch(); },
  get paused() { return paused; },
};

const _fightKeyHeld = new Set();
window.addEventListener("keyup", (e) => { if (_fightKeyHeld.delete(e.code)) e.preventDefault(); });
window.addEventListener("keydown", (e) => {
  // A FIGHT KEY IS NOT A MENU KEY. The pause card focuses its Resume button,
  // and Space (the quick-step) on a focused button is a click: a player who
  // tapped the step while paused resumed the bout (critic). While a bout is
  // paused, the keys bound to fight verbs do nothing to the menu; Enter and
  // the mouse still work it.
  if (match && paused && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const fight = ["dodge", "attack", "heavy", "kick", "block", "net", "target"].some((a) => (input.binds[a] || []).includes(e.code));
    const tag = document.activeElement && document.activeElement.tagName;
    if (fight && e.code !== "Enter" && e.code !== "Escape" && e.code !== "Tab" && tag !== "INPUT" && tag !== "SELECT" && tag !== "TEXTAREA") { e.preventDefault(); _fightKeyHeld.add(e.code); }
  }
  if (e.code === "Tab") {
    e.preventDefault();
    // The armoury is a between-bouts screen. Opening it MID-BOUT left the sim
    // running while shop clicks fired attacks into the live fight.
    if (match && !paused) return;
    if (!menu.screen || menu.screen === SCREEN.NONE) armoury.toggle();
  }
  if (e.code === "Escape") {
    e.preventDefault();
    if (armoury.open) { armoury.hide(); return; }
    if (match) {
      if (!paused) pauseMatch();
      // The Esc that released pointer lock already paused (pointerlockchange
      // can arrive first); the same key press must not also resume.
      else if (performance.now() - lockLostAt < 400) { /* same press */ }
      else if (menu.screen === SCREEN.PAUSE) { setPaused(false); menu.hide(); }
      // paused but deeper in a submenu (Settings): let the menu's Back handle it
      return;
    }
    menu.show(menu.screen === SCREEN.NONE ? SCREEN.HUB : SCREEN.NONE);
  }
});

/** Rebuild the held weapon/shield to match the inventory. */
function syncHeldGear(inv) {
  // New cast: the showcase rebuilds him from the inventory (kit, helmet, body).
  if (showcase) { showcase.refresh(); return; }
  const p = actors.player;
  if (!p) return;
  // Drop existing hand mounts.
  const kill = [];
  p.model.traverse((o) => { if (o.name === "weapon_mount") kill.push(o); });
  // Prop-weapon clones share geometry with the props.js template cache.
  kill.forEach((m) => { m.traverse((o) => { if (o.isMesh && !o.userData.sharedGeo) o.geometry.dispose(); }); m.removeFromParent(); });

  const wid = inv.equipped.weapon;
  const maker = { gladius: makeGladius, spatha: makeGladius, sica: makeGladius, trident: makeTrident, hasta: makeTrident, dimachaerus: makeGladius }[wid] || makeGladius;
  attachWeapon(p, makeWeapon(wid, maker), { palm: 0.055 });
  if (inv.equipped.shield && inv.equipped.shield !== "none") {
    attachWeapon(p, makeScutum(inv.equipped.shield === "parmula" ? { w: 0.44, h: 0.46, curve: 0.10 } : {}), {
      bone: /LeftHand|Hand_L|mixamorig.*LeftHand/i, palm: 0.04, align: "shield",
    });
  }
}

// ---------------------------------------------------------------------------
// Camera rig — a cinematic orbit until gameplay takes over.
// ---------------------------------------------------------------------------
const camRig = {
  target: new THREE.Vector3(0, 1.4, 0),
  theta: Math.PI * 0.82,
  phi: 0.30,
  dist: 46,
  auto: true,
};

function updateCamera(dt) {
  // A live bout owns the camera: a free over-the-shoulder orbit around the
  // player that the mouse (pointer lock) or right stick turns, with an assist
  // that eases the soft-lock target back into frame only while the hand is
  // still (view/bout.js CombatCamera, COMBAT_DIRECTION 3.4).
  if (combatCam.enabled && match && match.player) {
    const p = match.player;
    // Look input is drained per RENDERED frame (stepSim may run 0-5 times).
    const look = paused ? null : input.takeLook(dt);
    if (look) combatCam.addLook(look.yaw, look.pitch);
    const t = softLockTarget(p, 0, false);
    const crowd = match.combat.hostilesTo(p.team).filter((f) => Math.hypot(f.x - p.x, f.z - p.z) < 8).length;
    combatCam.update(paused ? 0 : dt,
      { x: p.x, z: p.z },
      t ? { x: t.x, z: t.z } : null,
      {
        slowMo: match.combat.slowMo, crowd, look,
        lookIdle: input.lookIdle(), assist: input.camAssist,
        // the verdict and the corpse-drag are scripted moments: no assist
        noAssist: paused || match.state === STATE.VERDICT || match.state === STATE.EXIT || match.state === STATE.DONE,
      });
    return;
  }

  // New cast: the showcase frames the player's man in the ludus and the
  // armoury, and glides back to the wide orbit below on every other screen.
  if (showcase && showcase.updateCamera(dt, camRig)) return;

  // Armoury preview: orbit the fighter close and slow so the player can see
  // what they just bought from every side.
  if (camRig.preview && actors.player) {
    camRig.theta += dt * 0.35;
    camRig.target.set(actors.player.pos.x, 1.02, actors.player.pos.z);
    camRig.dist = damp(camRig.dist, 3.4, 4, dt);
    camRig.phi = damp(camRig.phi, 0.12, 4, dt);
  } else if (camRig.auto) camRig.theta += dt * 0.055;
  const ce = Math.cos(camRig.phi);
  camera.position.set(
    camRig.target.x + Math.cos(camRig.theta) * camRig.dist * ce,
    camRig.target.y + Math.sin(camRig.phi) * camRig.dist,
    camRig.target.z + Math.sin(camRig.theta) * camRig.dist * ce
  );
  camera.lookAt(camRig.target);
}

// Mouse/touch orbit so the arena can be inspected from any angle.
let dragging = false, lastX = 0, lastY = 0;
renderer.domElement.addEventListener("pointerdown", (e) => {
  // In a bout the combat camera owns the view and the mouse (pointer lock);
  // capturing the pointer here as well only gets in the lock's way.
  if (combatCam.enabled) return;
  if (showcase && showcase.hero) return;      // (there the drag turns the man: view/showcase.js)
  dragging = true; camRig.auto = false; lastX = e.clientX; lastY = e.clientY;
  renderer.domElement.setPointerCapture(e.pointerId);
});
renderer.domElement.addEventListener("pointerup", (e) => {
  dragging = false;
  try { renderer.domElement.releasePointerCapture(e.pointerId); } catch (err) { /* already released */ }
});
renderer.domElement.addEventListener("pointermove", (e) => {
  if (!dragging) return;
  camRig.theta -= (e.clientX - lastX) * 0.005;
  camRig.phi = clamp(camRig.phi + (e.clientY - lastY) * 0.004, -0.05, 1.35);
  lastX = e.clientX; lastY = e.clientY;
});
renderer.domElement.addEventListener("wheel", (e) => {
  e.preventDefault();
  if (showcase && showcase.hero) return;
  camRig.dist = clamp(camRig.dist * (1 + Math.sign(e.deltaY) * 0.09), 8, 260);
}, { passive: false });

// ---------------------------------------------------------------------------
// Spectacle cues. The gate and lift systems emit events on exact beats; this
// is where they turn into crowd reactions (and, once audio lands, horns).
// ---------------------------------------------------------------------------
const cueLog = [];

/**
 * ONE fixed simulation step. Both the requestAnimationFrame loop and the
 * verification harness drive the world through here, so what an automated
 * check exercises is exactly what a player gets. (These were briefly two
 * separate code paths, and the harness silently advanced nothing but the
 * crowd — gates and lifts sat frozen at t=0 while every check reported
 * "opening".)
 *
 * This is also the multiplayer seam: a server tick calls exactly this.
 */
function stepSim(dt) {
  // Paused = frozen HERE, not just in the rAF accumulator — the verification
  // harness's step() drives stepSim directly, and a pause that only the
  // requestAnimationFrame path respects is a pause that cannot be tested.
  if (paused) return;
  // (v72) the real seconds this step stands for: during a moment's slow-down fewer fixed steps run per real
  // second (frame()), and the stands, the HUD's tags and the crowd's voice keep real time
  const realDt = dt / Math.max(0.02, drama.lastScale || 1);
  crowd.update(realDt);

  // --- the live bout ------------------------------------------------------
  if (match && bout) {
    // The player's intent, in camera space, aimed at the SOFT-LOCK target:
    // the body turns to face him (sim turn rate) and attacks go at him, not at
    // the camera centre — the mouse is free to look anywhere.
    const p = match.player;
    let targetAngle = null;
    let lockT = null;
    if (p && p.alive && !match.joust) {
      lockT = softLockTarget(p, dt, false);
      if (lockT) targetAngle = Math.atan2(lockT.x - p.x, lockT.z - p.z);
    }
    // lookYaw, NOT yaw — see CombatCamera.lookYaw. `yaw` is where the camera
    // sits; input must be rotated into where it looks.
    const cmd = input.command({ cameraYaw: combatCam.lookYaw, targetAngle });
    // R / wheel click / R3: next target. Re-aim this same tick.
    if (cmd.switchTarget && lockT) {
      lockT = softLockTarget(p, 0, true);
      if (lockT) { targetAngle = Math.atan2(lockT.x - p.x, lockT.z - p.z); cmd.face = targetAngle; }
    }

    // INPUT BUFFER — a press during your own swing is a queued intent, not a
    // dropped one. wasPressed() is edge-triggered and cleared every frame, and
    // canAttack() is false through the whole 0.52-0.98 s windup+active window,
    // so a combo input landing mid-swing simply vanished: the standard action-
    // game buffer (Souls, DMC, God of War all ship one) holds the last press
    // for 0.35 s and fires it on the first tick it becomes valid. The buffer
    // clears when the sim ACCEPTS the action (phase edge), watched below.
    const nowS = match.time;
    // The buffer is the DUEL's: in the joust match.player is a rider (sim/joust.js) with no
    // canAttack/canAct, the couch is read straight from the held button, and calling the
    // fighter API on him threw every tick and froze the joust on the first couch (critic,
    // 2026-12-07; the same line froze live v69).
    _stretchLog.push({ t: nowS, s: drama.stretch });
    if (_stretchLog.length > 90) _stretchLog.shift();
    const stretchNow = drama.stretch;
    if (p && p.alive && !match.joust) {
      // The buffer carries the blow's own fields — the line, a K heavy and an
      // E kick (duel rules: a kick is a blow and is buffered the same way;
      // the model is tools/rig/sim_harness.mjs runPersonaBout). `attackHeld`
      // is the live button state, read by the sim each tick: never buffered.
      // the step waits for the breath it really costs (18, or 26 for a second
      // step inside a second: weapons.js DUEL), not a fixed 22
      const stepCost = DUEL && DUEL.stepStamina !== undefined
        ? (match.combat.time - (p._lastStepT ?? -99) < (DUEL.stepRepeatWindow ?? 1) ? (DUEL.stepStaminaRepeat ?? DUEL.stepStamina) : DUEL.stepStamina)
        : (FEEL.dodgeStamina ?? 22);
      // (finish lane, 2026-12-07) IN THE ORDER PRESSED. The critic's J, SPACE 60 ms later, J again gave two cuts
      // and no roll: the roll's 0.35 s ran out inside the first cut's commitment, and the second press fired
      // as soon as the chain allowed. A roll press is now held DODGE_BUF s (it can only start once the blow's
      // commitment is over), and while it waits - with the breath to pay for it - a blow pressed after it waits
      // too (a press is kept, its 0.35 s counted from the roll).
      if (_buf.dodge && (nowS - _buf.dodge >= DODGE_BUF + (stretchNow - _buf.dodgeS0) || p.stamina < stepCost)) _buf.dodge = 0;
      const rollWaits = !!_buf.dodge && !cmd.dodge;
      // (v72 fixer) a press's window: 0.35 s of fight time, plus the slow-down stretch around it (BUF_LOOK above)
      const atkWin = _buf.attack ? 0.35 + (stretchNow - _buf.attack.s0) : 0.35;
      if (cmd.attack || cmd.kick) {
        _buf.attack = { t: nowS, s0: stretchAt(nowS - BUF_LOOK), dir: cmd.attackDir, heavy: cmd.heavy, kick: cmd.kick };
        if (rollWaits) { cmd.attack = false; cmd.kick = false; }
      } else if (_buf.attack && nowS - _buf.attack.t < atkWin && p.canAttack() && !(rollWaits && _buf.dodge < _buf.attack.t)) {
        cmd.attack = !_buf.attack.kick; cmd.attackDir = _buf.attack.dir; cmd.heavy = _buf.attack.heavy; cmd.kick = _buf.attack.kick;
      } else if (_buf.attack && nowS - _buf.attack.t >= atkWin && !(rollWaits && _buf.dodge < _buf.attack.t)) _buf.attack = null;
      if (cmd.dodge) { _buf.dodge = nowS; _buf.dodgeS0 = stretchAt(nowS - BUF_LOOK); }
      else if (_buf.dodge && p.canAct()) {
        cmd.dodge = true;
        if (_buf.attack && _buf.attack.t > _buf.dodge) { _buf.attack.t = nowS; _buf.attack.s0 = stretchAt(nowS - BUF_LOOK); }
      }
      // (v72 fixer) HOLD TO HEAVY IN A SLOW-DOWN. The sim turns a light into the heavy when the press is still
      // held DUEL.heavyHold s of fight time into its wind-up; in a slow-down that is a longer real hold. The
      // hold is timed here in fight time PLUS the stretch since the wind-up began (= the real hold the player
      // made, at normal speed); once that reaches heavyHold while he still holds, the hold is kept down for the
      // sim until its own check. With no slow-down it latches on the very tick the sim's check sees the live
      // button down, so nothing changes.
      if (p.phase === "windup" && p._holdHeavy && p._move && p._move.id === "light") {
        if (!_hold.on || _hold.seq !== p.swingSeq) { _hold.on = true; _hold.seq = p.swingSeq; _hold.s0 = stretchNow; _hold.released = false; _hold.latched = false; }
        if (!cmd.attackHeld && !_hold.latched) _hold.released = true;
        if (!_hold.released && !_hold.latched && (p.phaseT + dt) + (stretchNow - _hold.s0) >= ((DUEL && DUEL.heavyHold) || 0.22) - 1e-9) _hold.latched = true;
        if (_hold.latched) cmd.attackHeld = true;
      } else _hold.on = false;
      // what the press was, for the refused pulse ("no breath for a thrust")
      if (cmd.attack || cmd.kick) {
        _lastPress = cmd.kick ? "a kick" : cmd.heavy ? "a heavy" : cmd.attackDir === "thrust" ? "a thrust"
          : (p.phase === "recover" ? "the next cut" : "a cut");
      }
    }
    const prevPhase = p ? p.phase : null;
    // (v71) any key / click / tap during the entry or the salute, before the glide, skips to the glide
    const inCeremony = match.state === STATE.ENTRY || match.state === STATE.SALUTE;
    if (input.takeAnyPress() && inCeremony && _intro) _intro.skip = true;
    match.update(dt, cmd);
    if (_intro && (match.state === STATE.ENTRY || match.state === STATE.SALUTE)) _introAdvance();
    drama.tickMood(match, realDt);
    // (v71 fixer) NOTHING PRESSED BEFORE THE HORN ACTS AFTER IT. The sim reads no command in the entry or the
    // salute, but the buffer above kept a press made there (a roll for DODGE_BUF 0.8 s, a blow for 0.35 s) and
    // fired it on the first tick of the fight: J to skip the ceremony, then SPACE, rolled at fight time 0.02 s
    // (stamina 99 -> 81; critic v71, crit71_entrykey.sh; the same on live v70). A ceremony press is a skip,
    // never a queued verb: the buffer is emptied on every tick that began before the fight.
    if (inCeremony) { _buf.attack = null; _buf.dodge = 0; }
    // Accepted? The phase edge is the receipt.
    if (p) {
      if (_buf.attack && p.phase === "windup" && prevPhase !== "windup") _buf.attack = null;
      if (_buf.dodge && p.phase === "dodge" && prevPhase !== "dodge") _buf.dodge = 0;
    }
    fireWhooshes();
    input.consume();

    // The sim scales its own step during a kill; the view has to move at the
    // same rate or bodies sprint through a slow-motion death.
    const simScale = match.combat.slowMo > 0 ? match.combat.slowMoScale : 1;
    bout.ceremony = { state: match.state, t: match.stateT };
    bout.update(dt, simScale);
    if (match.state === "exit") bout.dragCorpses(dt, gates.entryPoint("libitinaria", 2.0));
    crowd.lookAt(new THREE.Vector3(p ? p.x : 0, 1, p ? p.z : 0));
    // the live fighter (not a copy): the HUD plate follows the lock; the roster
    // gives it sides for the pips and the over-head markers
    hud.lockTarget = lockT && lockT.alive ? lockT : null;
    hud.roster = match.combat ? match.combat.fighters : null;
    hud.exhaustLine = FEEL.exhaustedThreshold || 15;
    // THE SAND-GLASS: the referee's limit is the sim's (match.js REFEREE_S),
    // counted from the last engagement (a new wave restarts it)
    if (match.state === STATE.FIGHT && !match.joust) {
      const left = match.def.factions ? REFEREE_S - match.stateT : REFEREE_S - (match.stateT - (match._engagementT || 0));
      const R = MATCH.REFEREE_RETREAT;
      const ran = R && (match._nearT || 0) > 0 && (match._retreatT || 0) > R.share * match._nearT;
      hud.clock = { left, note: match.def.endless ? "at the bell, more men" : ran ? "the editor does not reward running" : "the referee calls it on condition" };
    } else hud.clock = null;
    hud.update(match.hudState(), realDt, camera);
    if (tutor) tutor.tick(match);
    // Low health closes the screen in — post.setDanger drives vignette+desat.
    if (post && match.player) {
      const hpF = match.player.maxHp ? Math.max(0, match.player.hp) / match.player.maxHp : 1;
      post.setDanger(match.player.alive && hpF < 0.35 ? (1 - hpF / 0.35) : 0);
    }

    // Audio follows the player and the crowd's visible mood, so what is heard
    // and what is seen cannot drift apart.
    if (p) {
      audio.setListener(p.x, p.z, combatCam.yaw);
      audio.step(p.x, p.z, p.speed);
    }
    audio.crowdExcitement(crowd.excitement);
  } else {
    if (showcase && actors.player && actors.player.isCast) showcase.update(dt);
    else if (actors.player) actors.player.update(dt, actors.player.speed);
    if (actors.beast) actors.beast.update(dt, actors.beast.speed);
  }

  // Particles ride the same clock as the bodies — blood hanging in the air at
  // full speed during a slow-motion kill is the tell that breaks the shot.
  vfx.update(dt * (match && match.combat.slowMo > 0 ? match.combat.slowMoScale : 1));
  // Gate and lift events are the cues the audio and crowd systems react to
  // (horn on gate-start, roar on cage-release), so they are dispatched here
  // rather than polled.
  for (const ev of gates.update(dt)) onGateEvent(ev);
  for (const ev of hypogeum.update(dt)) onLiftEvent(ev);
}

function onGateEvent(ev) {
  cueLog.push({ t: +(frames / 60).toFixed(2), kind: "gate", id: ev.id, event: ev.event });
  if (ev.event === "start") {
    // The grind of the Triumphalis opening is what quiets a crowd and then
    // detonates it — anticipation first, roar on the reveal.
    crowd.setExcitement(0.12, true);
  } else if (ev.event === "done") {
    crowd.react(0.85);
    if (ev.id === "triumphalis") crowd.startWave({ laps: 1, speed: 2.8, strength: 1 });
  }
}

function onLiftEvent(ev) {
  cueLog.push({ t: +(frames / 60).toFixed(2), kind: "lift", index: ev.lift.index, event: ev.event });
  if (ev.event === "doors") crowd.setExcitement(0.2, true);   // hush as the sand splits
  else if (ev.event === "rising") crowd.react(0.5);
  else if (ev.event === "released") { crowd.react(1.0); crowd.startWave({ laps: 1, speed: 3.4, strength: 1 }); }
}

// ---------------------------------------------------------------------------
// Perf monitor — a rolling frame-time average that can demote quality.
// ---------------------------------------------------------------------------
const perf = {
  samples: new Float32Array(120),
  idx: 0, filled: 0,
  push(ms) {
    this.samples[this.idx] = ms;
    this.idx = (this.idx + 1) % this.samples.length;
    if (this.filled < this.samples.length) this.filled++;
  },
  avg() {
    let s = 0;
    for (let i = 0; i < this.filled; i++) s += this.samples[i];
    return this.filled ? s / this.filled : 0;
  },
  fps() { const a = this.avg(); return a > 0 ? 1000 / a : 0; },
  /** Mean of the LAST n samples — what "right now" actually feels like. */
  recent(n = 30) {
    const c = Math.min(n, this.filled);
    if (!c) return 0;
    let s = 0;
    for (let i = 0; i < c; i++) s += this.samples[(this.idx - 1 - i + this.samples.length) % this.samples.length];
    return s / c;
  },
};

// ---------------------------------------------------------------------------
// F3 — the debug/perf overlay. A player who says "it runs badly" and a
// developer who sees 140 fps in a capture are both right until somebody can
// read the number on the machine that matters. FPS, frame time, draw calls,
// triangles, resolution scale and quality tier, on the player's own screen.
// ---------------------------------------------------------------------------
const dbgEl = document.createElement("div");
dbgEl.id = "hd-debug";
dbgEl.style.cssText = `position:fixed;top:8px;left:8px;z-index:99;display:none;
  font:11px/1.45 ui-monospace,Consolas,monospace;color:#9ef08a;text-shadow:0 1px 3px #000;
  background:rgba(0,0,0,.55);padding:7px 10px;border:1px solid rgba(158,240,138,.25);
  border-radius:3px;white-space:pre;pointer-events:none`;
document.body.appendChild(dbgEl);
let dbgOn = false;
function updateDebug() {
  const r = renderer.info.render, m = renderer.info.memory;
  const cs = crowd && crowd.stats ? crowd.stats() : null;
  dbgEl.textContent =
    `${perf.fps().toFixed(0)} fps   ${perf.avg().toFixed(1)} ms (avg)\n` +
    `now      ${perf.recent(30).toFixed(1)} ms\n` +
    `draws    ${r.calls}   tris ${(r.triangles / 1000).toFixed(0)}k\n` +
    `res      ${RES.cur.toFixed(2)}x  (cap ${RES.ceiling.toFixed(2)}, ${(RES.scale * 100).toFixed(0)}%)  display ${(RES.interval || 0).toFixed(1)} ms\n` +
    `quality  ${QUALITY}${BUDGET.name !== QUALITY ? " · " + BUDGET.name + " budget" : ""}${post.enabled === false ? " · post off" : ""}\n` +
    `gpu      ${GPU.cls}${GPU.name ? " · " + GPU.name.replace(/^ANGLE \(|\)$/g, "").slice(0, 48) : ""}\n` +
    (cs ? `crowd    ${cs.count} · ${cs.sectors} sectors\n` : "") +
    `geo      ${m.geometries}  tex ${m.textures}\n` +
    `F3 to close`;
}
window.addEventListener("keydown", (e) => {
  if (e.code === "F3") {
    e.preventDefault();
    dbgOn = !dbgOn;
    dbgEl.style.display = dbgOn ? "block" : "none";
    if (dbgOn) updateDebug();          // paint at once, not on the next tick
  }
});

// ---------------------------------------------------------------------------
// ADAPTIVE RESOLUTION. The quality budget picks a pixel-ratio ceiling at boot;
// this watches what the machine ACTUALLY delivers and scales the render buffer
// between 55% of that ceiling and the ceiling to hold the DISPLAY's rate.
// Pixel-bound cost (post-processing, fill, the crowd's overdraw) falls with
// the square of the scale, so this is the fastest lever there is.
//
// Rebuilt 2026-11-30 after the audit found the old one a one-way ratchet: it
// assumed 60 Hz, stepped down on a 30-frame average that two late frames could
// trip (it reached its floor within 8 s on Intel AND within 3.7 s of a bout on
// the NVIDIA card where nothing was slow), and could only step back up below
// 11.7 ms — impossible on any display of 85 Hz or less. Each step reallocated
// every buffer twice (~200 ms frame each).
//
// The approach is the owner-approved DynRes controller from BLOCKTOOTH
// (games/blocktooth/src/game.ts):
//  - target = the measured display interval (REFRESH sampler during load,
//    then the fastest 1-s p10 seen in play; 16.7 ms until known). A frame
//    "misses" when it takes more than 1.5 intervals.
//  - samples over 250 ms are stalls (tab switch, load, first-use shader link)
//    and are ignored; misses that followed a frame whose own main-thread work
//    (render call excluded) already ate most of the interval are CPU-bound —
//    resolution cannot fix them — and are not counted.
//  - one decision per second of frames. Step DOWN only on sustained misses:
//    >= 5% of frames in two consecutive windows, or >= 25% in one. The step
//    is bigger the worse it is (one realloc instead of three).
//  - after UP_CLEAN_S of clean windows (< 1% misses) probe ONE step up. A level
//    that fails within PROBE_FAIL_S of being probed is locked out, for 60 s and
//    doubling each time it fails again, so the scale cannot oscillate.
//  - a down-step taken DURING A FIGHT also locks the level it left (same
//    doubling timer), so a level that holds in menus but not in bouts is not
//    re-probed between every bout; a fight of 10 s+ that forces no step
//    clears the locks at and below its scale.
//  - unreachable rate: at the floor, still missing >= 90% of frames at one
//    tight cadence for two windows, resolution is not buying anything (GPU
//    too slow even at the floor, or the display / browser now runs slower
//    than the learned interval). The cadence becomes the target; if it is
//    the same cadence the run of misses began at, the scale goes straight
//    back to where it was, otherwise it climbs back 2 clean seconds per step.
//    The target is dropped again once nearly all frames beat it.
//  - windows stretch to 3 s when a second holds fewer than 4 frames, and only
//    an ISOLATED frame over 250 ms is a stall; a run of them is the frame rate.
//  - the step's own realloc frame is not evidence: SETTLE_S is not judged.
//  - every step reallocates the canvas and the post buffers exactly once.
// ---------------------------------------------------------------------------
const RES = {
  ceiling: Math.min(window.devicePixelRatio || 1, DPR_CAP),
  get floor() { return this.ceiling * RES.MIN; },
  cur: Math.min(window.devicePixelRatio || 1, DPR_CAP),
  scale: 1,                // fraction of the ceiling
  interval: 0,             // ms; 0 = not measured yet (16.7 assumed)
  intervalSrc: "default",
  MIN: 0.55,
  DOWN_MISS: 0.05, DOWN_MISS_HARD: 0.25, CLEAN_MISS: 0.01,
  UP_CLEAN_S: 10, PROBE_FAIL_S: 8, LOCK_S: 60, SETTLE_S: 1.0, STALL_MS: 250,
  // window state
  _dt: new Float32Array(400), _cpu: new Float32Array(400), _lag: new Float32Array(400), _n: 0, _acc: 0,
  _t: 0, _settle: 0, _clean: 0, _prevBad: false, _lastUpT: -1e9,
  _lock: new Map(),        // level (x100) -> { until, fails }
  target: 0,               // ms; adopted slower cadence, 0 = the display interval
  _slowRun: 0, _inFight: false, _fightDown: false, _fightT: 0,
  _run: false, _preScale: 1, _preCad: 0, _floorBad: 0, _fastClimb: false, _fasterWins: 0,
  lastMiss: -1, steps: { down: 0, up: 0 }, log: [],
  _ring: Object.assign(new Float32Array(1800), { i: 0, n: 0 }),
  /** The last n frames as [dtMs, prevCpuMs, lagMs], oldest first. */
  recent(n = 600) {
    const r = this._ring, k = Math.min(n, r.n), out = [];
    for (let j = k; j > 0; j--) { const i = (r.i - j + 600) % 600; out.push([+r[i * 3].toFixed(1), +r[i * 3 + 1].toFixed(1), +r[i * 3 + 2].toFixed(1)]); }
    return out;
  },
  pinned: false,

  /** Interval from the load-time sampler: the cluster of the fastest frames. */
  seedInterval(deltas) {
    const a = deltas.filter((d) => d > 4 && d < 45).sort((x, y) => x - y);
    if (a.length < 20) return;
    const p10 = a[Math.floor(a.length * 0.1)];
    const near = a.filter((d) => d >= p10 * 0.85 && d <= p10 * 1.15);
    if (near.length < 8) return;
    this.interval = near[near.length >> 1];
    this.intervalSrc = "load";
  },

  apply(s) {
    const scale = Math.max(this.MIN, Math.min(1, s));
    const v = this.ceiling * scale;
    if (Math.abs(v - renderer.getPixelRatio()) < 1e-4) { this.scale = scale; this.cur = v; return; }
    this.scale = scale;
    this.cur = v;
    // setPixelRatio resizes the canvas itself (one drawing-buffer realloc);
    // the CSS size is unchanged, so no second setSize and no camera change.
    renderer.setPixelRatio(v);
    const db = renderer.getDrawingBufferSize(_dbSize);
    post.resize(db.x, db.y);
  },

  _level(s) { return Math.round(s * 100); },
  _locked(s) { const l = this._lock.get(this._level(s)); return !!l && this._t < l.until; },

  /** Feed every displayed frame. dtMs = rAF delta; prevCpuMs = main-thread ms
   *  of the frame before it, render call excluded; lagMs = how late this
   *  frame's callback started after its own frame time (main thread held by
   *  other work — DOM/layout of a menu, a decode, GC). `judge` = adaptation allowed;
   *  `probe` = a step UP may be tried now. Probing costs a realloc frame and
   *  fails on a loaded GPU, so it is not done mid-fight: a fight can step
   *  down, and the resolution is won back between bouts. */
  frame(dtMs, prevCpuMs, lagMs, judge, probe = true) {
    if (!(dtMs > 0) || this.pinned) return;
    // An ISOLATED frame over 250 ms is a stall (tab switch, load, first-use
    // shader link) and says nothing about the frame rate. A run of them is
    // the frame rate of a very slow machine (software renderer, a chip shared
    // with Blender), so from the second one on they count.
    if (dtMs > this.STALL_MS) { if (++this._slowRun < 2) return; } else this._slowRun = 0;
    this._t += dtMs / 1000;
    // Fight bookkeeping (probe === false means a bout is being fought). A
    // fight that ran its length without forcing a step down clears the locks
    // at and below the scale it held: that level is proven for fights.
    const fight = !probe;
    if (fight !== this._inFight) {
      if (this._inFight && this._fightT >= 10 && !this._fightDown) {
        const lv = this._level(this.scale);
        for (const k of [...this._lock.keys()]) if (k <= lv) this._lock.delete(k);
      }
      this._inFight = fight; this._fightDown = false; this._fightT = 0;
    }
    if (fight && judge) this._fightT += dtMs / 1000;
    // Diagnostics ring (read by the rig through __FFG3D__.res.recent()).
    const r = this._ring; r[r.i * 3] = dtMs; r[r.i * 3 + 1] = prevCpuMs; r[r.i * 3 + 2] = lagMs; r.i = (r.i + 1) % 600; r.n = Math.min(600, r.n + 1);
    if (this._n < this._dt.length) { this._dt[this._n] = dtMs; this._cpu[this._n] = prevCpuMs; this._lag[this._n] = lagMs; this._n++; }
    this._acc += dtMs / 1000;
    // One window = one second of frames, stretched to up to 3 s when frames
    // are so slow that a second holds fewer than 4 of them.
    if (this._acc < 1 || (this._n < 4 && this._acc < 3)) return;
    // --- one decision window -------------------------------------------------
    const n = this._n;
    const sorted = Array.prototype.slice.call(this._dt, 0, n).sort((x, y) => x - y);
    const p10 = sorted[Math.floor(n * 0.1)] || 0;
    const p50 = sorted[n >> 1] || 0;
    const p90 = sorted[Math.min(n - 1, Math.floor(n * 0.9))] || 0;
    const tight = n >= 4 && p90 <= p10 * 1.15;   // frames locked to one cadence
    // The display interval can only be over-estimated by slow frames, never
    // under-estimated, so the fastest window seen is the best estimate. A
    // display that got SLOWER (window moved to a 60 Hz monitor, a laptop
    // panel or the browser capping rAF on battery) is caught by the
    // unreachable-rate rule below instead, which also covers a GPU that
    // cannot hold the display rate even at the floor.
    if (n >= 20 && p10 > 4 && (this.interval === 0 || p10 < this.interval * 0.92)) {
      this.interval = Math.min(p10, 1000 / 24); this.intervalSrc = "play";
    }
    const iv = this.interval || 1000 / 60;
    // Effective target: the display interval, or the slower cadence adopted
    // when resolution was shown not to buy the display rate. Dropped again
    // once nearly every frame beats it for three windows running.
    if (this.target > 0) {
      if (p90 < this.target * 0.75) { if (++this._fasterWins >= 3) { this.log.push([+this._t.toFixed(1), "target", +this.target.toFixed(1), +iv.toFixed(1), 0]); this.target = 0; this._fasterWins = 0; } }
      else this._fasterWins = 0;
    }
    const tgt = Math.max(iv, this.target);
    if (judge && n >= 4 && this._t >= this._settle) {
      // Only GPU-side misses count: a late frame whose main thread was busy —
      // our own frame work, or anything else that held the thread and made
      // this callback start late — is not fixed by fewer pixels. (Measured on
      // the NVIDIA card: the results screen's DOM work made 9-15% of frames
      // miss with 4 ms of GPU per frame, and the scale stepped down for it.)
      const lim = tgt * 1.5, cpuLim = tgt * 0.75, lagLim = tgt * 0.5;
      let miss = 0;
      for (let i = 0; i < n; i++) if (this._dt[i] > lim && this._cpu[i] < cpuLim && this._lag[i] < lagLim) miss++;
      const frac = miss / n;
      this.lastMiss = +frac.toFixed(3);
      const bad = frac >= this.DOWN_MISS;
      if (frac >= this.DOWN_MISS_HARD || (bad && this._prevBad)) {
        this._clean = 0;
        if (!this._run) { this._run = true; this._preScale = this.scale; this._preCad = p50; }
        if (this.scale > this.MIN + 1e-3) {
          this._floorBad = 0;
          // Lock the level being left when it was just probed (a failed
          // probe) or when a fight forced it (a level that holds in menus but
          // not in a bout must not be re-probed between every bout). 60 s,
          // doubling on each further failure.
          if (this._t - this._lastUpT < this.PROBE_FAIL_S || fight) {
            const k = this._level(this.scale);
            const l = this._lock.get(k) || { until: 0, fails: 0 };
            l.fails++; l.until = this._t + this.LOCK_S * Math.pow(2, l.fails - 1);
            this._lock.set(k, l);
            this._lastUpT = -1e9;
            this._fastClimb = false;
          }
          if (fight) this._fightDown = true;
          const step = frac >= 0.5 ? 0.3 : frac >= this.DOWN_MISS_HARD ? 0.2 : 0.1;
          const to = Math.max(this.MIN, Math.round((this.scale - step) * 20) / 20);
          this.log.push([+this._t.toFixed(1), "down", +this.scale.toFixed(2), to, this.lastMiss]);
          this.apply(to);
          this.steps.down++;
          this._settle = this._t + this.SETTLE_S;
        } else if (frac >= 0.9 && tight && p50 > tgt * 1.25) {
          // At the floor and still missing nearly every frame, at one steady
          // cadence: resolution cannot buy the display rate here (the GPU is
          // too slow even at the floor, or the display/browser now runs
          // slower than the interval learned). Hold that cadence instead and
          // take back the resolution that was given up for nothing.
          if (++this._floorBad >= 2) {
            this.log.push([+this._t.toFixed(1), "target", +tgt.toFixed(1), +p50.toFixed(1), this.lastMiss]);
            this.target = p50;
            this._fasterWins = 0;
            this._lock.clear();
            this._floorBad = 0;
            this._run = false;
            this._fastClimb = true;
            // Same cadence before the first step as now: the steps changed
            // nothing, so go straight back to where the run began.
            if (this._preCad > 0 && Math.abs(this._preCad - p50) <= p50 * 0.08 && this._preScale > this.scale) {
              this.log.push([+this._t.toFixed(1), "up", +this.scale.toFixed(2), +this._preScale.toFixed(2), this.lastMiss]);
              this.apply(this._preScale);
              this.steps.up++;
            }
            this._settle = this._t + this.SETTLE_S;
          }
        }
        this._prevBad = false;
      } else if (frac < this.CLEAN_MISS) {
        this._prevBad = false;
        this._run = false;
        this._floorBad = 0;
        this._clean += this._acc;
        const up = Math.min(1, Math.round((this.scale + 0.1) * 20) / 20);
        // After a retarget the scale climbs back quickly (2 clean seconds per
        // step) until a probe fails or the ceiling is reached.
        const need = this._fastClimb ? 2 : this.UP_CLEAN_S;
        if (probe && this._clean >= need && this.scale < 1 - 1e-3 && !this._locked(up)) {
          this.log.push([+this._t.toFixed(1), "up", +this.scale.toFixed(2), up, this.lastMiss]);
          this.apply(up);
          this.steps.up++;
          this._lastUpT = this._t;
          this._settle = this._t + this.SETTLE_S;
          this._clean = 0;
        }
        if (this.scale >= 1 - 1e-3) this._fastClimb = false;
      } else {
        this._prevBad = bad;
        this._clean = 0;
      }
    } else if (!judge) {
      this._prevBad = false; this._clean = 0; this._floorBad = 0;
    }
    this._n = 0;
    this._acc = 0;
  },

  stats() {
    return {
      scale: +this.scale.toFixed(3), cur: +this.cur.toFixed(3), ceiling: +this.ceiling.toFixed(3),
      intervalMs: +(this.interval || 0).toFixed(2), intervalSrc: this.intervalSrc, targetMs: +(this.target || 0).toFixed(2),
      lastMiss: this.lastMiss, steps: { ...this.steps }, log: this.log.slice(-20),
      locked: [...this._lock].filter(([, l]) => this._t < l.until).map(([k]) => k / 100),
    };
  },
};
// `?rscale=0.7` pins the scale (perf attribution; no adaptation).
{
  const rs = Number(new URLSearchParams(location.search).get("rscale"));
  if (rs >= 0.3 && rs <= 1) { RES.MIN = Math.min(RES.MIN, rs); RES.apply(rs); RES.pinned = true; }
}

// ---------------------------------------------------------------------------
// Fixed-timestep loop
// ---------------------------------------------------------------------------
const FIXED_DT = 1 / 60;
let acc = 0;
let last = performance.now();
let frames = 0;
let bootRevealed = false;

/**
 * Drop the loading overlay and open the title screen. Idempotent, so a
 * verification harness can call it directly without racing the frame loop.
 */
function revealTitle() {
  bootRevealed = true;
  if (!revealedAt) revealedAt = performance.now();
  loadEl.style.opacity = "0";
  setTimeout(() => {
    loadEl.remove();
    // The game OPENS on the title screen. Everything — armoury, blacksmith,
    // training, the ladder — is reachable from here without a console.
    menu.show(SCREEN.TITLE);
    audio.music("menu", { fade: 2.2 });
  }, 700);
}

let prevCpuMs = 0;       // main-thread ms of the previous frame, render call excluded
let revealedAt = 0;      // performance.now() when the title was revealed

/** Rig hook (see frame()): hold the world, advance it by exact sim steps, and
 *  call onFrame(steps) after each drawn frame. Off unless a rig turns it on. */
const FRAME_HOLD = { on: false, steps: 0, drawn: 0, onFrame: null, err: null, cam: null };
function frame(now) {
  requestAnimationFrame(frame);
  const f0 = performance.now();
  if (REFRESH.on) { REFRESH.on = false; RES.seedInterval(REFRESH.deltas); }
  const rawMs = now - last;
  last = now;
  perf.push(rawMs);
  // Resolution adapts only once the title is up and settled (load frames are
  // not evidence) and never in a hidden tab.
  RES.frame(rawMs, prevCpuMs, f0 - now, bootRevealed && revealedAt > 0 && now - revealedAt > 2000 && !document.hidden,
    !(match && match.state === STATE.FIGHT));

  // Clamp so a tab-switch stall doesn't fast-forward the simulation.
  let dt = Math.min(rawMs / 1000, 0.1);
  // While paused the accumulator is DISCARDED, not banked — if it kept
  // accumulating, resume would fast-forward up to five sim steps per frame
  // until the debt drained, which reads as the fight lurching to catch up.
  // (v72) A MOMENT'S SLOW-DOWN (view/drama.js): the real time fed to the fixed-step sim is scaled, so fewer
  // 1/60 s steps run - every step is the same step, the sim cannot tell (and the rig's held frames ignore it)
  const momentScale = match && !paused && !FRAME_HOLD.on ? drama.scale(now, match) : 1;
  drama.lastScale = momentScale;
  // (v72 fixer) the real seconds the slow-downs have added so far (the input buffer reads it: stepSim)
  if (momentScale < 1) drama.stretch += dt * (1 - momentScale);
  if (paused || FRAME_HOLD.on) {
    acc = 0;
  } else {
    acc += dt * momentScale;
  }
  let steps = 0;
  if (FRAME_HOLD.on) {
    // RIG ONLY (tools/rig/duel_strip.mjs): the world advances exactly the sim
    // steps the rig asked for, then this frame draws it through the shipped
    // pipeline — consecutive real-play frames, one sim tick apart, whatever
    // the screenshot costs. Never set by the game itself.
    const n = FRAME_HOLD.steps; FRAME_HOLD.steps = 0;
    for (let i = 0; i < n; i++) { stepSim(FIXED_DT); steps++; }
    dt = n * FIXED_DT;
    if (n > 0) FRAME_HOLD.drawn++;
  }
  while (acc >= FIXED_DT && steps < 5) {
    stepSim(FIXED_DT);
    acc -= FIXED_DT;
    steps++;
  }
  // Whatever the step cap left unrun is DROPPED, not banked. Banking it made a
  // slow patch (10 fps on the title measured 0.78-0.91x real time) followed by
  // the game running faster than real time until the debt drained — the world
  // lurched forward. The fraction of one step is kept so pacing stays exact.
  if (acc >= FIXED_DT) acc %= FIXED_DT;

  updateCamera(dt);
  // RIG ONLY: a held frame may be drawn from a second viewpoint (a side view
  // of the exchange); the next frame's updateCamera puts the lens back.
  if (FRAME_HOLD.on && FRAME_HOLD.cam) { try { FRAME_HOLD.cam(camera); } catch (e) { FRAME_HOLD.err = String(e && e.message); } }
  // The duel's touch buttons: up only while a bout is being fought and nothing
  // covers it (hidden = released, so nothing fires through a pause or a menu)
  {
    const live = !!(match && match.player && match.player.alive && !match.joust && !paused && combatCam.enabled &&
      match.state === STATE.FIGHT && (!menu.screen || menu.screen === SCREEN.NONE) && !armoury.open);
    // (v71 fixer) ... and in the joust, the LANCE button alone (input.touchButtons joust)
    const joustLive = !!(match && match.joust && !match.result && !paused && combatCam.enabled &&
      match.state === STATE.FIGHT && (!menu.screen || menu.screen === SCREEN.NONE) && !armoury.open);
    input.touchButtons({
      show: live || joustLive,
      joust: joustLive,
      net: live && match.player.weaponId === "trident",
      target: live && match.combat.hostilesTo(match.player.team).length > 1,
    });
  }
  // Haze tracks how churned the sand is. A long, bloody bout ends visibly
  // dirtier than it started, and `clear()` between matches takes it back down
  // with the stains. Capped well below 1 — this is atmosphere, not fog.
  post.setDust(match ? Math.min(0.55, sandDamage.splats / 900) : 0);
  post.update(dt);

  // renderer.info.autoReset is OFF (set at construction). three resets the
  // counters at the start of every render() call, so with a composer in play
  // the numbers left standing afterwards describe only the LAST pass — one
  // full-screen triangle — and every draw-call reading becomes "1 call, 1
  // triangle". Resetting once per FRAME instead makes info accumulate across
  // the shadow pass, the scene pass and each post pass, which is the number
  // that actually matters.
  renderer.info.reset();
  // Exterior on/off for this camera, before the scene pass AND the shadow pass.
  colosseum.updateVisibility(camera);
  grounding.update(dt);   // damage stamps, fighters' ground shadow, static sun map
  const r0 = performance.now();
  post.render();
  const renderMs = performance.now() - r0;

  // Demo choreography for the arena preview: periodic crowd swells and a wave.
  frames++;
  // Idle arena ambience, only while no bout owns the sand.
  if (!match) {
    if (frames % 600 === 120) crowd.startWave({ laps: 1, speed: 2.4, strength: 1 });
    if (frames % 300 === 0) crowd.react(0.55);
    crowd.lookAt(camRig.target);
  }

  // The frame budget is held by RES.frame() at the top of the frame.
  if (dbgOn && (frames & 7) === 0) updateDebug();
  if (FRAME_HOLD.onFrame) { try { FRAME_HOLD.onFrame(steps); } catch (e) { FRAME_HOLD.err = String(e && e.message); } }
  prevCpuMs = performance.now() - f0 - renderMs;

  // LATCHED, not `frames === 12`. An exact-equality check is skipped forever if
  // frames are ever batched or dropped (a stepped verification run, a stalled
  // tab), and the title screen then never appears at all.
  if (!bootRevealed && frames >= 12) {
    bootRevealed = true;
    revealTitle();
  }
}
requestAnimationFrame(frame);

// ---------------------------------------------------------------------------
// Verification hooks (FFG convention — 3D games are verified by evaluating
// these, because WebGL screenshots hang the preview harness).
// ---------------------------------------------------------------------------
console.log("[boot] COMPLETE — __FFG3D__ assigned (v47)");
window.__FFG3D__ = {
  renderer, scene, camera, colosseum, crowd, sky, gates, hypogeum, actors,
  inventory, armoury, vfx, hud, input, combatCam, audio, post, grounding, drama,
  get match() { return match; },
  get bout() { return bout; },
  cast: CAST,            // which cast is live: cast.mode is "old" (default) or "new" (?cast=new)
  // The player's man between bouts (new cast; null under ?cast=old). API for
  // the menus: focus(tab) · preview(item) · hover(item) · drill(kind) ·
  // rotate(rad) · setFreeRect({left,right}) · state() — view/showcase.js.
  showcase,
  quality: QUALITY,
  budget: BUDGET,
  gpu: GPU,
  res: RES,
  stats: () => ({
    quality: QUALITY,
    budget: BUDGET.name,
    gpu: GPU.cls,
    res: RES.stats(),
    dpr: renderer.getPixelRatio(),
    fps: +perf.fps().toFixed(1),
    frameMs: +perf.avg().toFixed(2),
    drawCalls: renderer.info.render.calls,
    triangles: renderer.info.render.triangles,
    programs: renderer.info.programs ? renderer.info.programs.length : -1,
    geometries: renderer.info.memory.geometries,
    textures: renderer.info.memory.textures,
    crowd: crowd.stats(),
    gates: gates.stats(),
    hypogeum: hypogeum.stats(),
    arenaDrawCalls: colosseum.drawCallEstimate(),
    camera: { x: +camera.position.x.toFixed(1), y: +camera.position.y.toFixed(1), z: +camera.position.z.toFixed(1) },
    timeOfDay: sky.todKey,
    frames,
  }),
  __test: {
    /** Rig: { on, steps, drawn, onFrame } — see frame(). */
    hold: FRAME_HOLD,
    setTimeOfDay: (k) => {
      sky.setTimeOfDay(k);
      renderer.toneMappingExposure = sky.exposure();
      sky.bakeEnvironment(renderer);   // the sky IS the fill light — re-bake it
      return k;
    },
    setCamera: (theta, phi, dist) => { camRig.auto = false; camRig.theta = theta; camRig.phi = phi; camRig.dist = dist; updateCamera(0); return true; },
    /**
     * Drive N complete frames synchronously. Verification harnesses run in a
     * hidden tab where requestAnimationFrame is suspended, so without this the
     * game looks dead to every automated check. Returns real timing measured
     * around gl.finish() so the numbers are GPU-inclusive, not just JS submit.
     */
    step: (n = 1, dt = 1 / 60) => {
      const gl = renderer.getContext();
      const t0 = performance.now();
      for (let i = 0; i < n; i++) {
        stepSim(dt);              // the SAME step the rAF loop runs
        updateCamera(dt);
        colosseum.updateVisibility(camera);
        grounding.update(dt);
        renderer.render(scene, camera);
        frames++;
      }
      gl.finish();
      const ms = performance.now() - t0;
      return {
        frames: n,
        totalMs: +ms.toFixed(2),
        msPerFrame: +(ms / n).toFixed(3),
        drawCalls: renderer.info.render.calls,
        triangles: renderer.info.render.triangles,
        size: [renderer.domElement.width, renderer.domElement.height],
      };
    },
    resize: (w, h) => {
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      return [renderer.domElement.width, renderer.domElement.height];
    },
    /**
     * Render offscreen and read the pixels back, so the frame can be inspected
     * even when the page is not compositing (hidden tab / undisplayed pane).
     * Posts the image to the dev shot server. Returns the server's reply.
     *
     * Deliberately uses a RenderTarget + readRenderTargetPixels rather than
     * canvas.toDataURL(): the latter needs preserveDrawingBuffer and returns
     * whatever survived compositing, which in a hidden tab is often nothing.
     */
    capture: async (name = "shot.png", w = 1600, h = 900, opts = {}) => {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.UnsignedByteType,
        colorSpace: THREE.SRGBColorSpace,
        samples: opts.samples ?? 4,
      });
      const prevAspect = camera.aspect;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();

      renderer.setRenderTarget(rt);
      colosseum.updateVisibility(camera);
      renderer.render(scene, camera);

      const buf = new Uint8Array(w * h * 4);
      renderer.readRenderTargetPixels(rt, 0, 0, w, h, buf);
      renderer.setRenderTarget(null);

      camera.aspect = prevAspect;
      camera.updateProjectionMatrix();

      // GL origin is bottom-left; canvas is top-left. Flip rows.
      const cv = document.createElement("canvas");
      cv.width = w; cv.height = h;
      const ctx = cv.getContext("2d");
      const img = ctx.createImageData(w, h);
      const row = w * 4;
      for (let y = 0; y < h; y++) {
        const src = (h - 1 - y) * row;
        img.data.set(buf.subarray(src, src + row), y * row);
      }
      ctx.putImageData(img, 0, 0);

      const url = cv.toDataURL(opts.jpeg ? "image/jpeg" : "image/png", opts.quality ?? 0.88);
      rt.dispose();
      const res = await fetch(`/__shot/${name}`, { method: "POST", body: url });
      return { name, w, h, bytes: url.length, server: await res.text() };
    },
    wave: () => { crowd.startWave({ laps: 1 }); return true; },
    excite: (v) => { crowd.setExcitement(v, true); return v; },
    openGate: (id) => { gates.open(id); return gates.stats(); },
    closeGate: (id) => { gates.close(id); return gates.stats(); },
    openLift: (i) => { hypogeum.open(i); return hypogeum.stats(); },
    /** Equip/unequip on the live model — proves purchases become visible. */
    equip: (armour) => {
      if (!actors.player || !actors.player.equipment) return null;
      const worn = actors.player.equipment.applyLoadout({ armour: armour || [] });
      return { worn, drawCalls: actors.player.equipment.drawCalls() };
    },
    worn: () => (actors.player && actors.player.equipment ? actors.player.equipment.worn() : null),
    armoury: (open) => { open ? armoury.show() : armoury.hide(); return armoury.open; },
    buy: (kind, id) => { const r = inventory.buy(kind, id); armoury.render(); return r; },
    equipItem: (slot, id) => {
      const r = inventory.equip(slot, id);
      if (r.ok && actors.player && actors.player.equipment) {
        actors.player.equipment.applyLoadout({ armour: inventory.armourList() });
        syncHeldGear(inventory);
      }
      armoury.render();
      return r;
    },
    inv: () => ({
      gold: inventory.gold, wins: inventory.wins, rank: inventory.rank().name,
      equipped: { ...inventory.equipped }, owned: JSON.parse(JSON.stringify(inventory.owned)),
      mobility: inventory.mobility(), armatura: inventory.matchedArmatura()?.name || null,
    }),
    settle: (o) => inventory.settle(o),
    blood: (x, z, r = 0.5, s = 1) => sandDamage.splat(x, z, r, "blood", s),
    scuff: (x, z, r = 0.4, s = 0.7) => sandDamage.splat(x, z, r, "scuff", s),
    dragTrail: (x0, z0, x1, z1) => { sandDamage.trail(x0, z0, x1, z1); return sandDamage.splats; },
    clearSand: () => { sandDamage.clear(); return true; },
    sandSplats: () => sandDamage.splats,
    closeLift: (i) => { hypogeum.close(i); return hypogeum.stats(); },
    menu: (screen) => { menu.show(screen); return menu.screen; },
    menuText: () => (menu.el.innerText || "").replace(/\s+/g, " ").trim().slice(0, 400),
    menuButtons: () => [...menu.el.querySelectorAll("button")].map((b) => b.textContent.trim().split(/\r?\n/)[0]),
    clickMenu: (txt) => {
      const b = [...menu.el.querySelectorAll("button")].find((x) => x.textContent.trim().startsWith(txt));
      if (!b) return false;
      b.click();
      return menu.screen;
    },
    reveal: () => { revealTitle(); return true; },
    cues: () => cueLog.slice(-40),
    clearCues: () => { cueLog.length = 0; return true; },
    /** Start a ladder match by id (default: the first). */
    startMatch: async (id) => {
      const m = await startMatch(id || LADDER[0].id);
      return {
        id: m.def.id, name: m.def.name, type: m.def.type, spawned: m.spawned.length,
        bodies: m.requiredBodies(),
        loaded: Object.keys(actorLibs.armaturae),
      };
    },
    loadBodies: (ids) => ensureArmaturaBodies(ids).then(() => Object.keys(actorLibs.armaturae)),
    endMatch: () => { endMatch(); return true; },
    // the difficulty and mercy the current bout was started with (ship pass)
    boutOpts: () => (boutMercy ? { ...boutMercy } : null),
    matchState: () => (match ? match.snapshot() : null),
    hudState: () => (match ? match.hudState() : null),
    boutStats: () => (bout ? bout.stats() : null),
    vfxStats: () => vfx.stats(),
    audioStats: () => audio.stats(),
    horn: (call) => audio.horn(call || "fanfare"),
    sfx: (cue, o) => !!audio.play(cue, o || {}),
    setVolume: (bus, v) => { audio.setVolume(bus, v); return audio.stats().volumes; },
    playMusic: (n) => { audio.music(n); return audio.currentMusic; },
    ladder: () => LADDER.map((m) => ({ id: m.id, rank: m.rank, type: m.type, name: m.name })),
    /** Drive N sim steps with a synthetic player command (for verification). */
    fight: (n = 60, cmd = {}) => {
      if (!match) return null;
      for (let i = 0; i < n; i++) { match.update(1 / 60, cmd); bout.ceremony = { state: match.state, t: match.stateT }; bout.update(1 / 60); vfx.update(1 / 60); }
      return match.hudState();
    },
    /** Rig diagnostics — proves clips actually bound, not just that files loaded. */
    actors: () => {
      const d = {};
      for (const k of ["player", "beast"]) {
        const a = actors[k];
        if (!a) { d[k] = null; continue; }
        d[k] = {
          clips: Object.keys(a.actions),
          playing: a.currentName,
          height: +a.height.toFixed(2),
          rawRigHeight: +a.rawHeight.toFixed(3),
          pos: [+a.pos.x.toFixed(2), +a.pos.y.toFixed(2), +a.pos.z.toFixed(2)],
          weaponMounts: (() => { let n = 0; a.model.traverse((o) => { if (o.name === "weapon_mount") n++; }); return n; })(),
        };
      }
      return d;
    },
    anim: (who, logical, once = false) => {
      const a = actors[who];
      if (!a) return null;
      return once ? a.playOnce(logical) : a.play(logical);
    },
    placeActor: (who, x, z, facing) => {
      const a = actors[who];
      if (!a) return null;
      a.pos.set(x, 0, z);
      if (facing !== undefined) { a.facing = facing; a.visualFacing = facing; }
      return [x, z];
    },
    dims: () => ({
      floor: { a: ARENA.floor.a, b: ARENA.floor.b },
      outer: colosseum.outer,
      caveaTop: colosseum.caveaTop,
      atticTop: colosseum.atticTop,
    }),
  },
};
