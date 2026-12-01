// Colosseum — the NEW CAST: eleven Mixamo-rigged gladiator bodies driven by
// shared in-place mocap clips (assets/cast, tools/cast/README.md).
//
// Behind a switch: the URL parameter ?cast=new turns it on, ?cast=old (or no
// parameter) keeps the old Meshy cast exactly as it was. Nothing in this file
// runs for the old cast except the three one-line hooks in view/bout.js and
// the loader hook in boot.js, all of which return at once when the switch is
// off.
//
// What is here:
//   1. LOADING   body + only the clips the fighter's weapon class needs, cached
//                across fighters, bound by exact bone name (absent-bone tracks
//                dropped, the hips track scaled per body), revision-stamped URLs.
//   2. CastActor the animation driver. Same surface the bout view uses on the
//                old Actor (play / playOnce / clipDuration / hasClip / update /
//                die / oneShotLeft / triumph / dispose / pos / facing / root /
//                model ...) plus drive(fighter, dt), which reads the sim's own
//                fighter state and picks real clips: guard and relaxed idles,
//                a velocity-matched locomotion blend, one clip per attack
//                direction timed to the sim's damage tick, block raise / hold /
//                jolt / lower, parry, quick-steps, hit reactions by side and
//                strength, deaths that lie on the sand, a victory.
//   3. KIT       the Blender-made files of assets/props/kit (kit.json): sword
//                in a closed right fist under the guard, shield strapped to the
//                left forearm with its armatura's blazon, spear / trident /
//                double axe with the front hand pulled onto the shaft, second
//                sword, the netman's net and belt dagger, the scissor's arm
//                blade; helmets from assets/props/helmets — every frame solved
//                from each body's bind pose, never from fixed Euler angles.
//
// The sim is not touched: everything is read from the Fighter the bout view
// already holds (phase, attackDir, vx/vz, blocking, swingSeq ...) and from the
// combat events the bout view already receives.

import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { makeGladius, makeScutum, makeTrident } from "./actors.js";
import { makeWeapon } from "./props.js";
import { PHASE, FEEL } from "../sim/combat.js";
import { clamp, dampAngle, angleDelta } from "../core/util.js";
import { wearArmour, armourInfo, DIAG as ARMOUR_DIAG } from "./armour.js";

// ---------------------------------------------------------------------------
// The switch
// ---------------------------------------------------------------------------

/** Bump when anything under assets/cast is rebuilt in a way a size/duration
 *  stamp would not catch. Every body / clip / helmet URL carries it. */
export const CAST_REV = 1;

const _qs = (typeof location !== "undefined" && location.search) ? new URLSearchParams(location.search) : null;
const _param = _qs ? _qs.get("cast") : null;
const _tele = _qs ? _qs.get("tele") : null;

/** Live state of the switch; boot exposes it as window.__FFG3D__.cast. */
export const CAST = {
  mode: _param === "old" ? "old" : "new",   // DEFAULT NEW since 2026-11-30 (lead: quiet-chip acceptance passed); ?cast=old keeps the old cast reachable
  requested: _param,
  rev: CAST_REV,
  // GROUND FANS. Under the new cast the swing itself is the tell: the red and
  // gold wedges on the sand ("it just has an ARC") are not drawn. ?tele=all
  // (or CAST.telegraphs = "all") brings them back; the old cast is untouched.
  telegraphs: _tele === "all" ? "all" : "off",
  ready: false,
  bodies: [],            // slugs loaded
  classes: [],           // weapon classes whose clips are loaded
  clips: 0,              // clip files loaded
  standIns: {},          // slot -> stand-in clip in use because the real one has not landed
  kit: [],               // kit pieces loaded (assets/props/kit), "piece" or "piece:variant"
  kitMissing: [],        // a weapon / shield the kit had no file for (or that failed): the procedural stand-in was used
  fallbacks: [],         // fighters that fell back (body or class), with the reason
  oldPath: [],           // roster entries still on old assets under ?cast=new, with the reason
  errors: [],
  history: [],           // the last fighters taken off the sand: their probe stats (bind-pose distance, clip changes)
  actors: () => [..._LIVE].map((a) => a.debug()),
  kitCoverage: () => kitCoverage(),
};

export const castIsNew = () => CAST.mode === "new";

/** Test hook: flip the switch at runtime (takes effect at the next bout). */
export function setCastMode(m) { CAST.mode = m === "new" ? "new" : "old"; return CAST.mode; }

const _LIVE = new Set();

// ---------------------------------------------------------------------------
// Loading
// ---------------------------------------------------------------------------

const loader = new GLTFLoader();
const draco = new DRACOLoader();
draco.setDecoderPath("assets/vendor/three/examples/jsm/libs/draco/");
draco.setDecoderConfig({ type: "js" });
loader.setDRACOLoader(draco);

const _glb = new Map();
function loadGLB(url) {
  if (!_glb.has(url)) _glb.set(url, new Promise((res, rej) => loader.load(url, res, undefined, rej)));
  return _glb.get(url);
}

let _data = null;       // { manifest, bodies, helmets, moves }
let _dataP = null;
function loadData() {
  if (_dataP) return _dataP;
  // no-cache: the three index files are always revalidated, and every binary
  // URL below is stamped from their contents, so a rebuilt clip or body can
  // never be served stale against a fresh manifest.
  const j = (u) => fetch(u, { cache: "no-cache" }).then((r) => { if (!r.ok) throw new Error(`${u} ${r.status}`); return r.json(); });
  _dataP = Promise.all([
    j("assets/cast/clips/manifest.json"),
    j("assets/cast/bodies.json"),
    j("assets/props/helmets/helmets.json").catch(() => null),
    import("../data/moves.js").catch((e) => { console.warn("[cast] moves.js not loaded:", e && e.message); return null; }),
    // the Blender-made kit (weapons, shields, the net): one index, every file
    // URL stamped from it. Missing = the procedural stand-ins, loudly.
    j("assets/props/kit/kit.json").catch((e) => {
      CAST.errors.push(`kit.json: ${e && e.message}`);
      console.warn("[cast] kit.json not loaded — procedural stand-ins for every weapon and shield:", e && e.message);
      return null;
    }),
    // every helmet fitted to the player's own body (tools/cast/fit_player_helmets.py).
    // Missing = the player keeps the old rule (his matched armatura's body).
    j("assets/cast/player_fits.json").catch((e) => {
      CAST.errors.push(`player_fits.json: ${e && e.message}`);
      return null;
    }),
  ]).then(([manifest, bodies, helmets, moves, kit, playerFits]) => {
    _data = { manifest, bodies, helmets, moves, kit, playerFits };
    return _data;
  });
  return _dataP;
}

const stamp = (...parts) => `r=${CAST_REV}.${parts.map((p) => String(p).replace(/[^0-9a-zA-Z]/g, "")).join(".")}`;

const RAW = new Map();          // clip name -> THREE.AnimationClip as loaded
const LIBS = new Map();         // body slug -> lib
const HELMS = new Map();        // helmet name -> gltf scene

const LOWER = new Set([
  "mixamorigHips",
  "mixamorigLeftUpLeg", "mixamorigLeftLeg", "mixamorigLeftFoot", "mixamorigLeftToeBase", "mixamorigLeftToe_End",
  "mixamorigRightUpLeg", "mixamorigRightLeg", "mixamorigRightFoot", "mixamorigRightToeBase", "mixamorigRightToe_End",
]);

async function loadClip(name) {
  if (RAW.has(name)) return RAW.get(name);
  const rec = _data.manifest.clips[name];
  if (!rec) return null;
  try {
    const g = await loadGLB(`${rec.file}?${stamp(rec.frames, rec.kb, rec.seconds)}`);
    const clip = g.animations && g.animations[0];
    if (!clip) throw new Error("no animation in " + rec.file);
    RAW.set(name, clip);
    CAST.clips = RAW.size;
    return clip;
  } catch (e) {
    CAST.errors.push(`clip ${name}: ${e && e.message}`);
    console.warn(`[cast] clip '${name}' failed to load:`, e && e.message);
    RAW.set(name, null);
    return null;
  }
}

async function loadBody(slug) {
  if (LIBS.has(slug)) return LIBS.get(slug);
  const info = _data.bodies.bodies[slug];
  if (!info) return null;
  const p = (async () => {
    const g = await loadGLB(`${info.file}?${stamp(info.kb, info.triangles, info.built || "")}`);
    const scene = g.scene;
    let mesh = null;
    scene.traverse((o) => {
      if (o.isLight) return;
      if (o.isSkinnedMesh) {
        mesh = o;
        o.castShadow = true; o.receiveShadow = true;
        // Skinned bounds come from the bind (T) pose; a lunging or dead body
        // leaves them, and a culled fighter is a vanished fighter.
        o.frustumCulled = false;
      }
    });
    if (!mesh) throw new Error("no skinned mesh in " + info.file);
    const sk = mesh.skeleton;
    const boneNames = new Set(sk.bones.map((b) => b.name));
    // Bind (T-pose) world matrix of every bone: inverse of the skin's
    // inverse bind matrix. Every attachment below is solved in this frame.
    const bindWorld = new Map();
    sk.bones.forEach((b, i) => bindWorld.set(b.name, new THREE.Matrix4().copy(sk.boneInverses[i]).invert()));
    const lib = {
      slug, info, scene, mesh, boneNames, bindWorld,
      hipsScale: info.hips_height_m / (_data.manifest.hips_ref_height_m || 1.0427),
      bound: new Map(),          // clip name -> { U, L, U2, L2, duration }
      lift: new Map(),           // guard clip -> constant standing lift (m)
      deathLift: new Map(),      // death clip -> lift that rests the corpse on the sand
      geoHelm: new Map(),        // helmet key -> geometry with the hidden scalp triangles dropped
      foot: footVerts(mesh),
      hand: handVerts(mesh),
    };
    return lib;
  })().catch((e) => {
    CAST.errors.push(`body ${slug}: ${e && e.message}`);
    console.warn(`[cast] body '${slug}' failed to load:`, e && e.message);
    return null;
  });
  LIBS.set(slug, p);
  const lib = await p;
  LIBS.set(slug, lib);
  if (lib && !CAST.bodies.includes(slug)) CAST.bodies.push(slug);
  return lib;
}

/** Vertex index lists (subsampled) of each foot, by dominant skin weight. */
function footVerts(mesh) {
  const geo = mesh.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const side = (re) => new Set(names.map((n, i) => (re.test(n) ? i : -1)).filter((i) => i >= 0));
  const L = side(/^mixamorigLeft(Foot|ToeBase|Toe_End)$/), R = side(/^mixamorigRight(Foot|ToeBase|Toe_End)$/);
  const left = [], right = [];
  for (let v = 0; v < si.count; v++) {
    let wl = 0, wr = 0;
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(v, k), w = sw.getComponent(v, k);
      if (L.has(b)) wl += w; else if (R.has(b)) wr += w;
    }
    if (wl >= 0.5) left.push(v); else if (wr >= 0.5) right.push(v);
  }
  const thin = (a, n) => { if (a.length <= n) return a; const s = a.length / n, o = []; for (let i = 0; i < n; i++) o.push(a[Math.floor(i * s)]); return o; };
  // The SOLE: the lowest third of each foot in the bind pose, spread heel to
  // toe. A couple of dozen vertices per foot is all the per-frame ground
  // clamp needs (every skinned vertex costs eight matrix products).
  const pos = geo.attributes.position;
  const sole = (a) => {
    const byY = a.slice().sort((p, q) => pos.getY(p) - pos.getY(q));
    const low = byY.slice(0, Math.max(8, Math.floor(byY.length * 0.3))).sort((p, q) => pos.getZ(p) - pos.getZ(q));
    return thin(low, 22);
  };
  return { left: thin(left, 220), right: thin(right, 220), sole: [...sole(left), ...sole(right)] };
}

/** Vertices dominated by each hand bone (palm and back of the hand). */
function handVerts(mesh) {
  const geo = mesh.geometry, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const names = mesh.skeleton.bones.map((b) => b.name);
  const iR = names.indexOf("mixamorigRightHand"), iL = names.indexOf("mixamorigLeftHand");
  const right = [], left = [];
  for (let v = 0; v < si.count; v++) {
    for (let k = 0; k < 4; k++) {
      const b = si.getComponent(v, k), w = sw.getComponent(v, k);
      if (w >= 0.6) { if (b === iR) right.push(v); else if (b === iL) left.push(v); }
    }
  }
  return { right, left };
}

/** Body-specific copy of a clip, split in two so the legs and the upper body
 *  can play different things (walk under a raised shield). Tracks whose bone
 *  this rig does not have are dropped; the hips translation is scaled to the
 *  body's leg length. */
function bindClip(lib, name) {
  let b = lib.bound.get(name);
  if (b !== undefined) return b;
  const raw = RAW.get(name);
  if (!raw) { lib.bound.set(name, null); return null; }
  const U = [], L = [];
  for (const tr of raw.tracks) {
    const dot = tr.name.lastIndexOf(".");
    const node = tr.name.slice(0, dot);
    if (!lib.boneNames.has(node)) continue;            // 41- and 33-bone rigs: no such finger
    let t = tr;
    if (node === "mixamorigHips" && tr.name.endsWith(".position")) {
      t = tr.clone();
      for (let i = 0; i < t.values.length; i++) t.values[i] *= lib.hipsScale;
    }
    (LOWER.has(node) ? L : U).push(t);
  }
  b = {
    duration: raw.duration,
    U: new THREE.AnimationClip(name + "@U", raw.duration, U),
    L: new THREE.AnimationClip(name + "@L", raw.duration, L),
    U2: null, L2: null,
  };
  lib.bound.set(name, b);
  return b;
}

// ---------------------------------------------------------------------------
// Which clips serve which class
// ---------------------------------------------------------------------------

/** weapon class -> clip family prefix */
const FAMILY = {
  sword_shield: "ss", curved_shield: "ss", spear_shield: "ss",
  trident_net: "gs", boss_greatblade: "gs",
  onehand_heavy: "ax", arm_blade: "ax", dual_swords: "ax", rudis: "ax",
};

/**
 * ATTACK CLIP PER SIM DIRECTION, per class. The sim's directions today are
 * high / left / right / thrust (data/weapons.js DIR); RIGHT is a cut that
 * starts on his right and travels to his left (r2l), LEFT the reverse.
 * Each entry is a preference list: the first clip the manifest has (and has
 * not rejected) is used. `event` picks one blow out of a combo take.
 * HOOKS: thrust_spear_overhand, thrust_2h_polearm, thrust_1h are being
 * authored — they are listed first and take over the moment they land.
 */
const ATTACKS = {
  ss: {
    right: ["ss_attack_r2l"],
    left: ["ss_attack_l2r"],
    // HIGH is the plain click (no direction held), so it is the blow a player
    // throws most, three in a chain. The pack's only overhead is a JUMPING
    // smash: thrown on every click it would be a man hopping on the spot. So
    // the plain chain is cut, backhand cut (one continuous mocap take), and
    // the leaping overhead as the chain-ender it was captured as.
    high: { chain: [[{ clip: "ss_attack_combo", event: 0 }, "ss_attack_r2l"], [{ clip: "ss_attack_combo", event: 1 }, "ss_attack_l2r"], ["ss_attack_overhead"]] },
    thrust: ["thrust_1h_shield", "ss_attack_lunge"],
  },
  // A POLEARM THRUSTS. Every blow of a spear or a trident is a thrust
  // (data/moves.js: "polearm: every blow resolves to the thrust class"): a
  // sword cut played with a trident in the fist stands the weapon on end and
  // the man is "hit by nothing". The sim's four directions are told apart by
  // where the point comes from (`aim`: the chest turned that way through the
  // wind-up, squared on the damage tick; a high thrust goes for the face).
  spear: {
    thrust: ["thrust_1h_shield", "ss_attack_lunge"],
    high: ["thrust_spear_overhand", { clip: "thrust_1h_shield", aim: { pitch: -0.14 } }],
    right: [{ clip: "thrust_1h_shield", aim: { yaw: -0.42 } }, "ss_attack_r2l"],
    left: [{ clip: "thrust_1h_shield", aim: { yaw: 0.42 } }, "ss_attack_l2r"],
  },
  trident: {
    thrust: ["thrust_2h_polearm", "thrust_1h_shield"],
    high: [{ clip: "thrust_2h_polearm", aim: { pitch: -0.16 } }, "thrust_1h_shield"],
    right: [{ clip: "thrust_2h_polearm", aim: { yaw: -0.38 } }, "thrust_1h_shield"],
    left: [{ clip: "thrust_2h_polearm", aim: { yaw: 0.38 } }, "thrust_1h_shield"],
  },
  boss: {
    thrust: ["thrust_2h_polearm", "gs_attack_spin"],
    high: { chain: [[{ clip: "gs_attack_combo", event: 0 }], [{ clip: "gs_attack_combo", event: 1 }, "gs_attack_l2r"], ["gs_attack_spin"]] },
    right: ["gs_attack_r2l"],
    left: ["gs_attack_l2r"],
  },
  ax: {
    right: ["ax_attack_horizontal"],
    left: [{ clip: "ax_combo_2", event: 1 }],
    // plain chain: chop, cut, backhand, low sweep (the fourth for paired blades)
    high: { chain: [["ax_attack_downward"], ["ax_attack_horizontal"], [{ clip: "ax_combo_2", event: 1 }], ["ax_attack_spin_low"]] },
    thrust: ["thrust_1h", "thrust_1h_shield", "ax_attack_backhand"],
  },
};
const ATTACK_TABLE = {
  sword_shield: "ss", curved_shield: "ss", spear_shield: "spear",
  trident_net: "trident", boss_greatblade: "boss",
  onehand_heavy: "ax", arm_blade: "ax", dual_swords: "ax", rudis: "ax",
};

/** Fallback clip per logical slot per family, used when moves.js has no row. */
const SLOTS = {
  ss: {
    idle: "ss_idle_relaxed", guard_idle: "ss_guard_idle",
    walk_fwd: "ss_walk_fwd", walk_back: "ss_walk_back", strafe_left: "ss_strafe_left", strafe_right: "ss_strafe_right",
    run: "ss_run_fwd", run_back: "ss_run_back", run_left: "ss_strafe_left_fast", run_right: "ss_strafe_right_fast",
    turn_left: "ss_turn_left", turn_right: "ss_turn_right",
    guard_raise: "ss_block_raise", guard_hold: "ss_block_hold", guard_lower: "ss_block_lower", guard_hit: "ss_block_hit",
    hit_light: "ss_hit_light", hit_heavy: "ss_hit_heavy",
    death_back: "ss_death_back", death_fwd: "ss_death_fwd",
  },
  gs: {
    idle: "gs_idle_relaxed", guard_idle: "gs_guard_idle",
    walk_fwd: "gs_walk_fwd", walk_back: "gs_walk_back", strafe_left: "gs_strafe_left", strafe_right: "gs_strafe_right",
    run: "gs_run_fwd", run_back: "gs_run_back", run_left: "gs_strafe_left_fast", run_right: "gs_strafe_right_fast",
    turn_left: "gs_turn_left", turn_right: "gs_turn_right",
    guard_raise: "gs_block_raise", guard_hold: "gs_block_hold", guard_lower: "gs_block_lower", guard_hit: "gs_block_hit",
    hit_light: "gs_hit_head", hit_heavy: "gs_hit_gut",
    death_back: "gs_death_back", death_fwd: "gs_death_fwd",
  },
  ax: {
    // The axe pack has no relaxed idle; the sword-and-shield one (arms down)
    // reads better away from an enemy than the arms-wide axe guard.
    idle: "ss_idle_relaxed", guard_idle: "ax_guard_idle",
    walk_fwd: "ax_walk_fwd", walk_back: "ax_walk_back", strafe_left: "ax_strafe_left", strafe_right: "ax_strafe_right",
    run: "ax_run_fwd", run_back: "ax_run_back", run_left: "ss_strafe_left_fast", run_right: "ss_strafe_right_fast",
    turn_left: "ax_turn_left", turn_right: "ax_turn_right",
    guard_raise: null, guard_hold: "ax_block_hold", guard_lower: null, guard_hit: "ax_block_hit",
    hit_light: "ss_hit_light", hit_heavy: "hit_gut",
    death_back: "ss_death_back", death_fwd: "ss_death_fwd",
  },
  any: {
    hit_from_left: "hit_from_left", hit_from_right: "hit_from_right", stagger: "hit_gut", guard_break: "ax_block_hit",
    parry: "parry_beat", taunt: "taunt_battlecry", salute: "taunt_chest_thump",
    step_left: "step_left", step_right: "step_right", step_back: "step_back", step_in: "step_in",
    roll: "roll_fwd",          // SPACE: every dodge is this forward roll, turned onto his line of travel
    net_cast: "shield_punch",
    fist: "ss_guard_idle",     // the closed-fist finger pose is read from this clip's first key
  },
};
/** Authored clips made for one class (tools/cast/author_clips2.py): they
 *  take the slot whenever the file is on disk. `upper_walk` is the clip the
 *  UPPER body keeps while the legs walk: the netman's levelled trident stays
 *  levelled when he steps (the walk clips are great-sword takes, hands together
 *  and the weapon upright — he would raise it every time he moved). */
const STEPS_1H = { step_left: "step_left_1h", step_right: "step_right_1h", step_back: "step_back_1h", step_in: "step_in_1h" };
const CLASS_SLOTS = {
  // (null = this class has no such clip: the great-sword block takes stand the
  // trident on end, so the netman's guard is his own levelled guard with the
  // shaft raised across him by the driver — CastActor._polearmGuard.
  // HOOK: an authored block_2h_polearm / block_hit_2h_polearm takes these slots.)
  trident_net: { guard_idle: "guard_2h_polearm", upper_walk: "guard_2h_polearm", step_left: "step_left_2h", step_right: "step_right_2h", step_back: "step_back_2h", step_in: "step_in_2h",
    guard_hold: "guard_2h_polearm", guard_raise: null, guard_lower: null, guard_hit: null },
  onehand_heavy: STEPS_1H, arm_blade: STEPS_1H, dual_swords: STEPS_1H, rudis: STEPS_1H,
};
/** Where in a death clip to start (s). The sword-and-shield forward death
 *  sags on its feet for 2.5 s before it falls; the fall is what a kill shows. */
const DEATH_START = { ss_death_fwd: 0.9 };

/** Stand-ins for a slot whose own clip is not on disk yet. */
const STAND_INS = {
  parry: ["guard_raise", "guard_hit"],
  step_left: ["run_left", "strafe_left"], step_right: ["run_right", "strafe_right"],
  step_back: ["run_back", "walk_back"], step_in: ["run", "walk_fwd"],
  salute: ["taunt"], net_cast: [],
};
/** Slots read from moves.js when it has them (same slot names there). */
const MOVE_SLOTS = [
  "idle", "guard_idle", "walk_fwd", "walk_back", "strafe_left", "strafe_right", "run",
  "turn_left", "turn_right", "guard_raise", "guard_hold", "guard_lower", "guard_hit",
  "hit_light", "hit_heavy", "hit_from_left", "hit_from_right", "stagger", "guard_break",
  "death_back", "death_fwd", "taunt", "parry", "step_left", "step_right", "step_back", "step_in",
];

const has = (name) => !!(name && _data.manifest.clips[name] && !_data.manifest.clips[name].rejected_load);

/** Resolve every slot of a weapon class to a clip that exists. Cached. */
const SETS = new Map();
function classSet(cls) {
  if (SETS.has(cls)) return SETS.get(cls);
  const fam = FAMILY[cls] || "ss";
  const man = _data.manifest.clips;
  const mv = _data.moves && _data.moves.MOVE_SETS && _data.moves.MOVE_SETS[cls] ? _data.moves.MOVE_SETS[cls].moves : null;
  const slot = {};
  const base = { ...SLOTS.any, ...SLOTS[fam] };
  for (const k of Object.keys(base)) slot[k] = has(base[k]) ? base[k] : null;
  if (mv) {
    for (const k of MOVE_SLOTS) {
      const row = mv[k];
      if (!row || !row.clip) continue;
      // The table may still say "missing" for a clip that has since landed:
      // the manifest on disk is the truth.
      // (a raise / lower take must be a one-shot: a hold LOOP offered as its
      // stand-in would be played as one at eight times speed)
      const oneShot = k === "guard_raise" || k === "guard_lower";
      const ok = (n) => has(n) && !(oneShot && man[n].loop);
      if (ok(row.clip)) slot[k] = row.clip;
      else if (!slot[k] && ok(row.standIn)) slot[k] = row.standIn;
    }
  }
  if (fam === "ax" && has("ss_idle_relaxed")) slot.idle = "ss_idle_relaxed";
  const own = CLASS_SLOTS[cls] || {};
  for (const k of Object.keys(own)) { if (own[k] === null) slot[k] = null; else if (has(own[k])) slot[k] = own[k]; }
  const noStand = new Set(Object.keys(own).filter((k) => own[k] === null));
  for (const k of Object.keys(STAND_INS)) {
    if (slot[k]) continue;
    if (noStand.has(k)) continue;
    for (const alt of STAND_INS[k]) if (slot[alt]) { slot[k] = slot[alt]; CAST.standIns[`${cls}.${k}`] = slot[alt]; break; }
  }
  for (const k of Object.keys(slot)) if (!slot[k]) delete slot[k];

  // attacks ---------------------------------------------------------------
  const attacks = {};
  const table = ATTACKS[ATTACK_TABLE[cls] || "ss"];
  const choose = (cands, label) => {
    let first = true;
    for (const c of cands) {
      const name = typeof c === "string" ? c : c.clip, ev = typeof c === "string" || c.event == null ? null : c.event;
      const rec = man[name];
      if (rec && rec.strike && !rec.rejected) {
        if (!first) CAST.standIns[`${cls}.${label}`] = name;
        const spec = attackSpec(name, rec, ev);
        spec.aim = (typeof c !== "string" && c.aim) || null;
        return spec;
      }
      first = false;
    }
    return null;
  };
  for (const dir of Object.keys(table)) {
    const t = table[dir];
    if (Array.isArray(t)) { const pick = choose(t, `attack_${dir}`); if (pick) attacks[dir] = pick; }
    else {
      const chain = t.chain.map((c, i) => choose(c, `attack_${dir}_${i + 1}`)).filter(Boolean);
      if (chain.length) attacks[dir] = { chain };
    }
  }
  const set = { cls, fam, slot, attacks, names: null };
  const names = new Set(Object.values(slot));
  for (const a of Object.values(attacks)) for (const x of (a.chain || [a])) names.add(x.name);
  set.names = [...names];
  SETS.set(cls, set);
  return set;
}

/** Timing of one blow, from the manifest's measured strike data. */
function attackSpec(name, rec, ev) {
  const s = rec.strike;
  let dmgT, side, minStart = 0, recEnd, swingT, recRate = 1;
  if (ev !== null && s.strike_cones && s.strike_cones[ev]) {
    const c = s.strike_cones[ev], prev = ev > 0 ? s.strike_cones[ev - 1] : null, next = s.strike_cones[ev + 1] || null;
    dmgT = c.reach_t != null ? c.reach_t : c.cone_t;
    side = c.side;
    // One blow out of a longer take. It may start no earlier than 0.30 s
    // after the blow before it (earlier is still that blow's follow-through)
    // and its own follow-through is shown, a little slowed, up to the point
    // the NEXT blow of the take starts: a chained click then finds the body
    // exactly where the mocap went on from, and the take simply continues.
    if (prev) minStart = (prev.reach_t != null ? prev.reach_t : prev.cone_t) + 0.30;
    if (next) { recEnd = Math.min(dmgT + 0.30, rec.seconds - 0.1); recRate = 0.75; }
    else recEnd = Math.min(dmgT + 0.5, rec.seconds - 0.1);
    swingT = Math.max(minStart, dmgT - 0.2);
  } else {
    // reach_t = the blade's furthest reach toward a man dead ahead while it is
    // still cutting (the moves lane's damage frame); cone_t (tip closest to
    // dead ahead) when a clip has no reach frame.
    dmgT = s.reach_t != null ? s.reach_t : s.cone_t;
    side = s.side;
    recEnd = Math.min(rec.seconds - 0.15, Math.max((s.recovery_start_t || dmgT) + 0.30, dmgT + 0.45));
    swingT = s.windup_end_t != null ? s.windup_end_t : Math.max(0, dmgT - 0.2);
  }
  return { name, dmgT, side, minStart, recEnd: Math.max(recEnd, dmgT + 0.15), recRate, swingT, seconds: rec.seconds, authored: !!rec.authored };
}

/** Weapon class for a fighter, from what he actually holds. */
export function castClassFor(f) {
  const w = f.weaponId, sh = f.shieldId && f.shieldId !== "none";
  if (w === "trident") return "trident_net";
  if (w === "hasta" || w === "contus") return "spear_shield";
  if (w === "dimachaerus") return "dual_swords";
  // (the player who happens to "match" the bull — a spatha and nothing else —
  // or the scissor is still a man with a sword: those two classes are bodies
  // of their own, not loadouts)
  if (f.armaturaId === "minotaur" && !playerOwnBody(f)) return "boss_greatblade";
  if (sh) return w === "sica" ? "curved_shield" : "sword_shield";
  if (w === "rudis") return "rudis";
  if (f.armaturaId === "scissor" && !playerOwnBody(f)) return "arm_blade";
  return "onehand_heavy";
}

/**
 * THE PLAYER HAS A BODY OF HIS OWN (2026-12-01). The cast bodies wear their
 * armour baked in, so "his matched armatura's body" could only ever show the
 * armour of a whole matched kit: a manica or ocreae bought alone changed
 * nothing on him, the lorica turned him into the bare-chested secutor, and a
 * fresh player wore a scale shoulder and a greave he did not own. Now he is
 * always the bare retiarius body (belt, loincloth, nothing else; five-finger
 * hands) and wears what he owns ON it: the galea from assets/props/helmets
 * fitted to this body (assets/cast/player_fits.json), manica / ocreae / lorica
 * from view/armour.js. Without player_fits.json the old rule holds.
 */
const PLAYER_BODY = "retiarius";
function playerOwnBody(f) {
  return !!(f && f.isPlayer && _data && _data.playerFits && _data.playerFits.body === PLAYER_BODY && _data.bodies.bodies[PLAYER_BODY]);
}

/** Body slug for a fighter: the player's own body; else his armatura's own body, else the murmillo. */
function slugFor(f) {
  if (playerOwnBody(f)) return PLAYER_BODY;
  const id = f.armaturaId;
  if (id && _data && _data.bodies.bodies[id]) return id;
  return "murmillo";
}

/** The player's galea: the crested galea the armoury sells ("The great crested
 *  helm", its shop picture), fitted to his own body. (Tried first: the helm of
 *  the armatura his kit matches — a full kit without a shield then put an iron
 *  pot helm on the man who had just bought the crested galea.) The other six
 *  fits in player_fits.json stay for a future "which helm" choice. */
const PLAYER_GALEA = "murmillo";
function playerHelmet(f) {
  const PF = _data && _data.playerFits, J = _data && _data.helmets;
  if (!PF || !PF.fits || !f) return null;
  const name = PLAYER_GALEA;
  const fit = PF.fits[name];
  return fit && J && J.helmets && J.helmets[name] ? { name, fit, standIn: false, player: true } : null;
}

/**
 * Load everything a card needs before anyone is spawned. `specs` is a list of
 * { armaturaId, weaponId, shieldId } (the shape of a sim Fighter).
 */
export async function ensureCastSpecs(specs) {
  await loadData();
  const jobs = [];
  const classes = new Set(), slugs = new Set();
  for (const s of specs) { slugs.add(slugFor(s)); classes.add(castClassFor(s)); }
  for (const slug of slugs) jobs.push(loadBody(slug));
  const names = new Set();
  for (const cls of classes) for (const n of classSet(cls).names) names.add(n);
  for (const n of names) jobs.push(loadClip(n));
  // the kit every one of these men carries (by what the sim gives him)
  if (_data.kit) {
    const want = new Map();
    for (const s of specs) {
      const p = kitPlan(s);
      for (const [name, v] of [[p.weapon, p.wvar], [p.shield, p.blazon], [p.offhand, p.offVar], [p.arm, null], [p.belt, null], [p.board, null]]) {
        if (name) want.set(name + "|" + (v || ""), [name, v]);
      }
      // a netman on the card: anyone may end up under his net
      if (p.offhand === "net_bundle") want.set("net_drape|", ["net_drape", null]);
    }
    for (const [name, v] of want.values()) jobs.push(loadKitPiece(name, v));
  }
  if (_data.helmets) {
    const heads = [...slugs].map((slug) => helmetFor(slug));
    for (const s of specs) if (playerOwnBody(s)) heads.push(playerHelmet(s));
    for (const h of heads) {
      if (h && !HELMS.has(h.name)) {
        HELMS.set(h.name, null);
        const rec = _data.helmets.helmets[h.name];
        jobs.push(loadGLB(`${rec.file}?${stamp(rec.kb, rec.triangles)}`).then((g) => {
          g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
          HELMS.set(h.name, g.scene);
        }).catch((e) => { CAST.errors.push(`helmet ${h.name}: ${e && e.message}`); }));
      }
    }
  }
  await Promise.all(jobs);
  for (const cls of classes) if (!CAST.classes.includes(cls)) CAST.classes.push(cls);
  await prewarm([...slugs]);
  CAST.ready = true;
  return CAST;
}

const _warm = new Set();
/**
 * Compile the new bodies' shader programs and upload their textures BEFORE
 * the bout starts, so the first frame a new body is on screen is not the
 * frame its program links (the pre-warm boot.js gives the arena: once with a
 * render target bound, the variant the post chain draws, and once for the
 * canvas). Uses the renderer boot publishes on __FFG3D__.
 */
async function prewarm(slugs) {
  const G = typeof window !== "undefined" ? window.__FFG3D__ : null;
  if (!G || !G.renderer || !G.scene || !G.camera || !G.renderer.compile) return;
  const grp = new THREE.Group();
  for (const slug of slugs) {
    const lib = LIBS.get(slug);
    if (!lib || lib.then || _warm.has(slug)) continue;
    _warm.add(slug);
    grp.add(skeletonClone(lib.scene));
    for (const k of ["map", "normalMap"]) { const t = lib.mesh.material && lib.mesh.material[k]; if (t && G.renderer.initTexture) G.renderer.initTexture(t); }
  }
  for (const [key, mat] of KIT_MAT) {
    if (_warm.has("kit:" + key)) continue;
    const [name] = key.split("|");
    const sc = KIT_READY.get(name);
    if (!sc) continue;
    _warm.add("kit:" + key);
    const c = sc.clone(true);
    c.traverse((o) => { if (o.isMesh) o.material = mat; });
    grp.add(c);
    for (const k of ["map", "normalMap", "metalnessMap"]) { const t = mat[k]; if (t && G.renderer.initTexture) G.renderer.initTexture(t); }
  }
  for (const [name, sc] of HELMS) {
    if (!sc || _warm.has("helm:" + name)) continue;
    _warm.add("helm:" + name);
    grp.add(sc.clone(true));
    sc.traverse((o) => { if (o.isMesh) for (const k of ["map", "normalMap"]) { const t = o.material[k]; if (t && G.renderer.initTexture) G.renderer.initTexture(t); } });
  }
  if (!grp.children.length) return;
  try {
    const r = G.renderer, prev = r.getRenderTarget();
    const rt = new THREE.WebGLRenderTarget(64, 64, { samples: 0 });
    // Synchronous compile calls only: this function must never hold a render
    // target across an await while the game's own frame loop is drawing.
    r.setRenderTarget(rt); r.compile(grp, G.camera, G.scene);
    r.setRenderTarget(prev); r.compile(grp, G.camera, G.scene);
    rt.dispose();
    // let the driver finish linking (parallel shader compile) before the bout draws
    const t0 = performance.now();
    while (performance.now() - t0 < 2500) {
      const progs = r.info.programs || [];
      if (progs.every((p) => !p.isReady || p.isReady())) break;
      await new Promise((res) => setTimeout(res, 30));
    }
  } catch (e) { console.warn("[cast] shader pre-warm skipped:", e && e.message); }
}

/**
 * boot.js hook: load the new cast for a match (no-op under ?cast=old).
 * The card's bodies come from match.requiredBodies(); each opponent armatura
 * fights with its roster loadout, the player with what he has equipped.
 */
export async function ensureCast(match, ARMATURAE = null) {
  if (!castIsNew() || !match) return null;
  try {
    await loadData();
    const A = ARMATURAE || (await import("../data/weapons.js")).ARMATURAE;
    const specs = [];
    for (const id of match.requiredBodies()) {
      const a = A[id];
      specs.push({ armaturaId: id, weaponId: a ? a.weapon : "gladius", shieldId: a ? a.shield : "none" });
    }
    // The player: his armatura body with what he actually carries (the
    // training bout issues a rudis and no shield — match.js _makePlayer).
    const inv = match.inv;
    if (inv && inv.loadout) {
      const lw = inv.loadout();
      const arm = inv.matchedArmatura ? inv.matchedArmatura() : null;
      const training = match.def && match.def.type === "paegniarius";
      specs.push({ armaturaId: arm ? arm.id : "murmillo", weaponId: training ? "rudis" : lw.weapon, shieldId: training ? "none" : lw.shield, isPlayer: true });
    }
    // The tutor fights with a rudis and has no body of his own yet.
    if (match.def && match.def.type === "paegniarius") specs.push({ armaturaId: "paegniarius", weaponId: "rudis", shieldId: "none" });
    // The tilt: both riders are the old seated eques body (no riding clip in
    // the new set) but they carry the kit's lance and cavalry shield.
    if (match.def && match.def.type === "joust" && _data.kit) await Promise.all([loadKitPiece("contus", null), loadKitPiece("cavalry", null)]);
    return await ensureCastSpecs(specs);
  } catch (e) {
    CAST.errors.push(`ensureCast: ${e && e.message}`);
    console.warn("[cast] load failed — the bout falls back to the old cast:", e && e.message);
    return null;
  }
}

/**
 * boot.js hook: which OLD armatura bodies still have to be loaded. Unchanged
 * under ?cast=old. Under ?cast=new only the joust's rider (the old eques body
 * seated on the horse: no riding clip exists for the new cast) and the
 * universal fallback are needed.
 */
export function castOldBodies(ids, def) {
  if (!castIsNew()) return ids;
  return def && def.type === "joust" ? ids.filter((id) => id === "eques") : [];
}

// ---------------------------------------------------------------------------
// Kit
// ---------------------------------------------------------------------------

/*
 * THE KIT FILES (assets/props/kit, Blender-made; tools/cast/README.md "Kit").
 * Every weapon file's origin IS the fist's grip frame (solveGrip), every
 * shield's origin IS the forearm shield frame (solveShield): each drops in with
 * no offset, no scale and no seatSword shift. What a man carries is read from
 * the sim (weaponId / shieldId) and his armatura (which shield picture, which
 * second piece). An id with no kit file is not skipped silently: it is listed
 * in CAST.kitMissing and the procedural stand-in is drawn.
 */
const KIT_WEAPON = {
  gladius: "gladius", rudis: "rudis", spatha: "spatha", sica: "sica",
  trident: "trident", hasta: "hasta", contus: "contus", dimachaerus: "gladius",
};
const KIT_SHIELD = { scutum: "scutum", parmula: "parmula" };
/** the same sim shield, another man's board (kit.json users) */
const KIT_SHIELD_ARM = { parmula: { hoplomachus: "round_bronze", eques: "cavalry" } };
/** the scutum's painted blazon per armatura (the player's first shield: oxblood) */
const KIT_BLAZON = { murmillo: "red_wings", secutor: "blue_bolts", provocator: "ochre_border" };
/** armaturae whose gladius is the plain (iron-hilted) one */
const KIT_PLAIN = new Set(["crupellarius", "hoplomachus", "eques"]);

/**
 * What a man carries, as kit pieces: { weapon, wvar, shield, blazon, scaleY,
 * offhand, offVar, arm, belt, board, missing[] }. `f` has the shape of a sim
 * Fighter (armaturaId, weaponId, shieldId, isPlayer).
 */
export function kitPlan(f) {
  const arm = f.armaturaId || null, wid = f.weaponId || null, sid = f.shieldId || "none", me = !!f.isPlayer;
  const p = { weapon: null, wvar: null, shield: null, blazon: null, scaleY: 1, offhand: null, offVar: null, arm: null, belt: null, board: null, missing: [] };
  if (wid) {
    // the bull's "spatha" is drawn as his bronze double axe (PRESENTATION 4.4)
    p.weapon = arm === "minotaur" && wid === "spatha" && !playerOwnBody(f) ? "labrys" : (KIT_WEAPON[wid] || null);
    if (!p.weapon) p.missing.push(`weapon '${wid}'`);
    if (p.weapon === "gladius" && !me && KIT_PLAIN.has(arm)) p.wvar = "plain";
    if (wid === "dimachaerus") { p.offhand = "gladius"; p.offVar = p.wvar; }
    // the netman: the net gathered in the left fist, the dagger at his belt
    if (wid === "trident") { p.offhand = "net_bundle"; p.belt = "pugio"; }
  }
  if (sid && sid !== "none") {
    p.shield = (!me && KIT_SHIELD_ARM[sid] && KIT_SHIELD_ARM[sid][arm]) || KIT_SHIELD[sid] || null;
    if (!p.shield) p.missing.push(`shield '${sid}'`);
    if (p.shield === "scutum") {
      p.blazon = me ? "oxblood" : (KIT_BLAZON[arm] || "red_wings");
      if (!me && arm === "provocator") p.scaleY = 0.85;          // his scutum is the shorter one (kit.json)
    }
  }
  if (arm === "scissor" && !playerOwnBody(f)) p.arm = "scissor_blade";
  // the tutor's board is his only "shield" and the sim gives him none: drawn, not used
  if (arm === "paegniarius" && (!sid || sid === "none")) p.board = "practice_board";
  return p;
}

/** Every weapon and shield id of data/weapons.js against the kit: the piece it
 *  is drawn with, or MISSING. (Test hook: __FFG3D__.cast.kitCoverage()) */
export async function kitCoverage() {
  await loadData();
  const W = await import("../data/weapons.js");
  const rows = [];
  for (const id of Object.keys(W.WEAPONS)) {
    const pieces = new Set();
    for (const arm of Object.keys(W.ARMATURAE).concat([null])) for (const me of [false, true]) {
      const p = kitPlan({ armaturaId: arm, weaponId: id, shieldId: "none", isPlayer: me });
      if (p.weapon) pieces.add(p.weapon + (p.wvar ? ":" + p.wvar : ""));
      if (p.offhand) pieces.add("left " + p.offhand);
    }
    const ok = [...pieces].every((n) => kitRec(n.replace(/^left /, "").split(":")[0]));
    rows.push({ kind: "weapon", id, pieces: [...pieces], inKitJson: ok, missing: !pieces.size || !ok });
  }
  for (const id of Object.keys(W.SHIELDS)) {
    if (id === "none") { rows.push({ kind: "shield", id, pieces: [], inKitJson: true, missing: false, note: "no shield" }); continue; }
    const pieces = new Set();
    for (const arm of Object.keys(W.ARMATURAE).concat([null])) for (const me of [false, true]) {
      const p = kitPlan({ armaturaId: arm, weaponId: null, shieldId: id, isPlayer: me });
      if (p.shield) pieces.add(p.shield + (p.blazon ? ":" + p.blazon : ""));
    }
    const ok = [...pieces].every((n) => kitRec(n.split(":")[0]));
    rows.push({ kind: "shield", id, pieces: [...pieces], inKitJson: ok, missing: !pieces.size || !ok });
  }
  return rows;
}

const kitRec = (name) => (name && _data && _data.kit && _data.kit.pieces ? _data.kit.pieces[name] || null : null);
const KIT_LOAD = new Map();      // piece -> Promise<scene>
const KIT_READY = new Map();     // piece -> scene (loaded)
const KIT_TEX = new Map();       // url -> Promise<texture>
const KIT_TEXR = new Map();      // url -> texture (loaded)
const KIT_MAT = new Map();       // "piece|variant" -> the material every clone shares
const _texLoader = new THREE.TextureLoader();

function kitTex(url, srgb) {
  if (!KIT_TEX.has(url)) {
    KIT_TEX.set(url, new Promise((res, rej) => _texLoader.load(url, (t) => {
      t.flipY = false;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      KIT_TEXR.set(url, t);
      res(t);
    }, undefined, rej)));
  }
  return KIT_TEX.get(url);
}

/** Load one kit piece (and a texture variant of it). Never throws: a failure
 *  is recorded and the piece then falls back to the procedural stand-in. */
/**
 * STEEL LOOKS LIKE STEEL. The kit's blades are metal (metalness 1): all they
 * show in shade is the reflected environment, and the baked sky is a deep,
 * saturated blue, so a gladius held up read as a "painted blue toy" in sun and
 * shade alike, and a pair of gladii as one blue, one bronze (critic). Measured:
 * with the scene's environment at 0 the same blade is plain dark steel, and
 * neither the roughness (0.25 -> 0.40) nor a neutral base colour alone took
 * the blue out. The kit's specular IBL keeps its mean brightness (the channel
 * average, not luminance: a blue sky has little luminance and the blade went
 * near-black) but only 35 % of
 * its colour; base colours still tint it (bronze stays bronze). Kit only.
 */
function greySky(mat) {
  if (!mat || mat.userData.greySky) return;
  mat.userData.greySky = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    if (prev) prev(sh, r);
    sh.fragmentShader = sh.fragmentShader.replace("#include <lights_fragment_maps>",
      "#include <lights_fragment_maps>\n#if defined( RE_IndirectSpecular )\n\tradiance = mix( vec3( dot( radiance, vec3( 0.3333 ) ) ), radiance, 0.35 );\n#endif");
  };
  mat.customProgramCacheKey = () => "kit-greysky";
  mat.needsUpdate = true;
}

async function loadKitPiece(name, variant) {
  const rec = kitRec(name);
  if (!rec) { CAST.errors.push(`kit: no '${name}' in kit.json`); return; }
  try {
    if (!KIT_LOAD.has(name)) {
      KIT_LOAD.set(name, loadGLB(`${rec.file}?${stamp(rec.kb, rec.triangles)}`).then((g) => {
        g.scene.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        KIT_READY.set(name, g.scene);
        return g.scene;
      }));
    }
    const sc = await KIT_LOAD.get(name);
    const v = variant && rec.variants ? rec.variants[variant] : null;
    if (variant && !v) throw new Error(`no variant '${variant}' of ${name}`);
    const key = name + "|" + (variant || "");
    if (!KIT_MAT.has(key)) {
      let src = null;
      sc.traverse((o) => { if (!src && o.isMesh) src = o.material; });
      let mat = src;
      if (v && v.baseColor && !v.baseColor.startsWith("(")) {
        const [map, mr] = await Promise.all([
          kitTex(`${v.baseColor}?${stamp(rec.kb)}`, true),
          v.metallicRoughness && !v.metallicRoughness.startsWith("(") ? kitTex(`${v.metallicRoughness}?${stamp(rec.kb)}`, false) : null,
        ]);
        mat = src.clone();
        mat.map = map;
        if (mr) { mat.metalnessMap = mr; mat.roughnessMap = mr; }
        mat.needsUpdate = true;
      }
      greySky(mat);
      KIT_MAT.set(key, mat);
      const tag = name + (variant ? ":" + variant : "");
      if (!CAST.kit.includes(tag)) CAST.kit.push(tag);
    }
  } catch (e) {
    CAST.errors.push(`kit ${name}${variant ? ":" + variant : ""}: ${e && e.message}`);
    console.warn(`[cast] kit piece '${name}' failed to load:`, e && e.message);
  }
}

/** A clone of a loaded kit piece in its variant (shared material), or null. */
function kitObject(name, variant) {
  if (!name) return null;
  const sc = KIT_READY.get(name), mat = KIT_MAT.get(name + "|" + (variant || ""));
  if (!sc || !mat) return null;
  const o = sc.clone(true);
  o.name = "kit_" + name;
  o.userData.kit = { name, variant: variant || null };
  o.traverse((m) => { if (m.isMesh) { m.material = mat; m.castShadow = true; m.receiveShadow = true; } });
  return o;
}

function kitMissing(f, what, name) {
  const msg = `${f.id}: ${what} ${name ? `'${name}' ` : ""}has no loaded kit file — procedural stand-in drawn`;
  if (!CAST.kitMissing.includes(msg)) { CAST.kitMissing.push(msg); console.warn("[cast] " + msg); }
}

/** Sphere(s) round a shield board, in its own frame, for _bladeClear. */
function boardSpheres(rec, scaleY = 1) {
  const b = rec && rec.board, c = rec && rec.board_centre ? rec.board_centre : [0, 0, 0];
  if (!b) return [[0, 0, -0.05, 0.2]];
  if (b.diameter) return [[c[0], c[1], -0.04, b.diameter * 0.45]];
  const h = b.h * scaleY;
  if (h > 0.8) return [-0.34, -0.06, 0.22].map((y) => [c[0], c[1] + y * scaleY, -0.08, Math.min(0.24, b.w * 0.34)]);
  return [[c[0], c[1], -0.05, Math.max(b.w, h) * 0.42]];
}

/** One more armoury stand-in: the same galea on every helmet wearer until
 *  the six other helmets are generated (tools/cast/progress_helmets.md). */
const HELMET_STANDIN = true;

function helmetFor(slug) {
  const J = _data && _data.helmets;
  if (!J || !J.helmets) return null;
  const own = J.fits && J.fits[slug];
  if (own && own.local && J.helmets[own.helmet]) return { name: own.helmet, fit: own, standIn: false };
  if (HELMET_STANDIN) {
    for (const name of Object.keys(J.helmets)) {
      const pf = J["proof_fits_" + name] && J["proof_fits_" + name][slug];
      if (pf && pf.local) return { name, fit: pf, standIn: true };
    }
  }
  return null;
}

const bindPos = (lib, name) => { const m = lib.bindWorld.get(name); return m ? new THREE.Vector3().setFromMatrixPosition(m) : null; };

/**
 * A fist's grip frame, solved in the bind (T) pose: arms along +-X, palms
 * down, thumbs forward (+Z). Grip point = hand joint + 0.075 m toward the
 * fingers + 0.028 m palm-side; blade (+Y of the weapon) = the knuckle line
 * Pinky1 -> Index1 (rigs with no pinky: +Z); cutting edge (+X) = toward the
 * fingertips. Returns the holder's local matrix under the hand bone.
 */
function solveGrip(lib, side) {
  const hn = `mixamorig${side}Hand`;
  const H = bindPos(lib, hn);
  if (!H) return null;
  const ref = bindPos(lib, `${hn}Middle1`) || bindPos(lib, `${hn}Index1`);
  const along = ref ? ref.clone().sub(H).normalize() : new THREE.Vector3(side === "Right" ? -1 : 1, 0, 0);
  const i1 = bindPos(lib, `${hn}Index1`), p1 = bindPos(lib, `${hn}Pinky1`);
  const blade = (i1 && p1) ? i1.clone().sub(p1) : new THREE.Vector3(0, 0, 1);
  blade.addScaledVector(along, -blade.dot(along)).normalize();
  const palm = new THREE.Vector3().crossVectors(along, blade).normalize();
  if (palm.y > 0) palm.negate();                       // the palm faces DOWN in the T-pose
  // HOW FAR OUT: just short of the knuckles, where the closed fingers wrap.
  // A fixed 0.075 m fits the 65-bone rigs (Middle1 sits 0.085 m out), but on
  // the 41- and 33-bone rigs the one finger chain (the mitten) starts 0.052 m
  // out, so the fist closed 2.3 cm short of the grip and the hilt lay ACROSS
  // the curled fingers: the open hands of the thraex, the hoplomachus and the
  // dimachaerus' left (critic). Knuckle distance - 0.010 m: 0.075 on the
  // full rigs (unchanged), ~0.042 on the mitten rigs.
  const reach = ref ? clamp(ref.distanceTo(H) - 0.010, 0.04, 0.08) : 0.075;
  const pos = H.clone().addScaledVector(along, reach).addScaledVector(palm, 0.028);
  const x = along.clone(), y = blade.clone(), z = new THREE.Vector3().crossVectors(x, y).normalize();
  const world = new THREE.Matrix4().makeBasis(x, y, z).setPosition(pos);
  return { bone: hn, local: new THREE.Matrix4().copy(lib.bindWorld.get(hn)).invert().multiply(world), palmWorld: pos };
}

/** Shield frame on the left forearm: centred 55 % along forearm -> hand,
 *  0.075 m out of the back of the forearm; face normal (+Z) = the back of the
 *  forearm, long axis (+Y) = the thumb side. */
function solveShield(lib) {
  const F = bindPos(lib, "mixamorigLeftForeArm"), Hh = bindPos(lib, "mixamorigLeftHand");
  if (!F || !Hh) return null;
  const along = Hh.clone().sub(F).normalize();
  const back = new THREE.Vector3(0, 1, 0).addScaledVector(along, -along.y).normalize();
  const up = new THREE.Vector3(0, 0, 1); up.addScaledVector(along, -up.dot(along)).addScaledVector(back, -up.dot(back)).normalize();
  const pos = F.clone().lerp(Hh, 0.55).addScaledVector(back, 0.075);
  const x = new THREE.Vector3().crossVectors(up, back).normalize();
  const world = new THREE.Matrix4().makeBasis(x, up, back).setPosition(pos);
  return { bone: "mixamorigLeftForeArm", local: new THREE.Matrix4().copy(lib.bindWorld.get("mixamorigLeftForeArm")).invert().multiply(world) };
}

const SPEAR_MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.5, name: "cast_spear" });
function tint(geo, hex) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const n = g.attributes.position.count, c = new THREE.Color(hex), col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  for (const k of Object.keys(g.attributes)) if (!["position", "normal", "uv", "color"].includes(k)) g.deleteAttribute(k);
  return g;
}
/** A hasta: 2.0 m ash shaft, leaf head, butt spike; gripped a third up. One
 *  draw call. (The old cast showed the trident mesh for every spear.) */
function makeHasta() {
  const parts = [];
  const shaft = new THREE.CylinderGeometry(0.016, 0.019, 1.95, 8); shaft.translate(0, 0.325, 0);   // -0.65 .. +1.30
  parts.push(tint(shaft, 0x5a3f27));
  const socket = new THREE.CylinderGeometry(0.02, 0.018, 0.09, 8); socket.translate(0, 1.32, 0);
  parts.push(tint(socket, 0xc9ced6));
  const leaf = new THREE.ConeGeometry(0.042, 0.30, 4); leaf.scale(1, 1, 0.28); leaf.translate(0, 1.51, 0);
  parts.push(tint(leaf, 0xc9ced6));
  const butt = new THREE.ConeGeometry(0.018, 0.10, 6); butt.rotateX(Math.PI); butt.translate(0, -0.70, 0);
  parts.push(tint(butt, 0xb08d46));
  const m = new THREE.Mesh(mergeGeometries(parts, false), SPEAR_MAT);
  parts.forEach((p) => p.dispose());
  m.castShadow = true;
  return m;
}

const _gripShift = new Map();
/**
 * Seat a sword in the fist UNDER THE GUARD. props.js puts the grip origin
 * 0.06 L above the pommel — on the ornate props that is the pommel itself, so
 * the fist would hold the sword by its end (proof lane). Find the cross-guard
 * (the widest slice in the lower 45 % of the prop) and put the fist centre
 * 6 cm below it. Also turns the blade's width onto local X so the edge can be
 * aimed. Returns the tip height above the fist.
 */
function seatSword(mesh, weaponId) {
  const box = new THREE.Box3();
  if (!mesh.userData.sharedGeo) {                       // procedural fallback: grip 0..0.11 above the origin
    mesh.position.y -= 0.055;
    box.setFromObject(mesh);
    return box.max.y;
  }
  let rec = _gripShift.get(weaponId + "|" + mesh.scale.x.toFixed(4));
  if (!rec) {
    const s = mesh.scale.x, y0 = mesh.position.y;
    const slices = new Map(), v = new THREE.Vector3();
    let lo = Infinity, hi = -Infinity, wx = 0, wz = 0;
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) { const y = pa.getY(i) * s + y0; if (y < lo) lo = y; if (y > hi) hi = y; }
    });
    const H = hi - lo;
    mesh.traverse((o) => {
      if (!o.isMesh) return;
      const pa = o.geometry.attributes.position;
      for (let i = 0; i < pa.count; i++) {
        v.fromBufferAttribute(pa, i);
        const y = v.y * s + y0;
        if (y - lo > 0.6 * H) { wx = Math.max(wx, Math.abs(v.x) * s); wz = Math.max(wz, Math.abs(v.z) * s); }
        if (y - lo > 0.45 * H) continue;
        const k = Math.round((y - lo) * 100);
        const e = slices.get(k) || { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9 };
        e.x0 = Math.min(e.x0, v.x * s); e.x1 = Math.max(e.x1, v.x * s); e.z0 = Math.min(e.z0, v.z * s); e.z1 = Math.max(e.z1, v.z * s);
        slices.set(k, e);
      }
    });
    let best = 0, bk = 0;
    for (const [k, e] of slices) { const w = Math.max(e.x1 - e.x0, e.z1 - e.z0); if (w > best) { best = w; bk = k; } }
    const guardY = lo + bk / 100;                       // holder-local height of the cross-guard
    rec = { shift: guardY - 0.06, turn: wz > wx, tip: hi - (guardY - 0.06), guardAboveFist: 0.06 };
    _gripShift.set(weaponId + "|" + mesh.scale.x.toFixed(4), rec);
  }
  mesh.position.y -= rec.shift;
  if (rec.turn) mesh.rotation.y = Math.PI / 2;
  return rec.tip;
}

function mount(bone, local, name) {
  const holder = new THREE.Group();
  holder.name = name;
  local.decompose(holder.position, holder.quaternion, holder.scale);
  bone.add(holder);
  return holder;
}

/** Put the fighter's kit on a CastActor: what the sim says he carries. */
function equip(actor, f) {
  const lib = actor.lib, kit = actor.kit;
  const wid = f.weaponId;
  const plan = kitPlan(f);
  actor.kitPlan = plan;
  for (const m of plan.missing) kitMissing(f, m, null);
  // --- right hand ---------------------------------------------------------
  const gr = solveGrip(lib, "Right");
  if (gr && wid) {
    let mesh = kitObject(plan.weapon, plan.wvar);
    const rec = mesh ? kitRec(plan.weapon) : null;
    const tipV = new THREE.Vector3();
    let butt;
    if (mesh) {
      // the file's origin is the fist: no offset, no scale, no seat shift
      tipV.fromArray(rec.tip);
      butt = rec.butt_behind_grip_m != null ? rec.butt_behind_grip_m : Math.abs(rec.pommel_bottom_y_m || 0.1);
    } else {
      if (plan.weapon) kitMissing(f, "weapon", plan.weapon);
      let tip;
      if (wid === "trident") { mesh = makeTrident(); tip = 1.48; }
      else if (wid === "hasta" || wid === "contus") { mesh = makeHasta(); tip = 1.66; }
      else { mesh = makeWeapon(wid, makeGladius); tip = seatSword(mesh, wid); }
      tipV.set(0, tip, 0);
      butt = wid === "trident" ? 0.57 : (wid === "hasta" || wid === "contus") ? 0.72 : 0.13;
    }
    // bout.js hides and shows the held blade on a disarm by looking for a node
    // named weapon_mount whose parent is named RightHand: keep that contract.
    const alias = new THREE.Group(); alias.name = "RightHand";
    actor.bones.get(gr.bone).add(alias);
    const holder = mount(alias, gr.local, "weapon_mount");
    holder.add(mesh);
    const t = new THREE.Object3D(); t.name = "cast_tip"; t.position.copy(tipV); holder.add(t);
    const long = wid === "trident" || wid === "hasta" || wid === "contus";
    // butt = how far the weapon runs BEHIND the fist (m)
    kit.weapon = { id: wid, piece: rec ? plan.weapon : null, holder, tip: t, hand: actor.bones.get(gr.bone), long, butt };
    // TWO HANDS ON THE HAFT. Where along the weapon (m from the right fist,
    // + toward the point) the left fist goes: the kit file says (trident and
    // spear: the front hand 0.25-0.85 m up the shaft; the double axe: the left
    // fist under the right). The contus is a one-hand couched lance.
    let two = null;
    const hands = rec && rec.hands ? (rec.hands.front_left || rec.hands.left) : null;
    if (hands && hands.range_along_y_m) two = hands.range_along_y_m.slice(0, 2);
    else if (!rec) two = wid === "trident" ? [-0.5, 1.0] : actor.cls === "boss_greatblade" ? [-0.2, -0.1] : null;
    if (wid === "contus") two = null;
    if (two) {
      const gl = solveGrip(lib, "Left");
      if (gl) {
        actor._twoHand = two;
        actor._leftGrip = new THREE.Vector3().setFromMatrixPosition(gl.local);
        actor._leftGripQ = new THREE.Quaternion().setFromRotationMatrix(gl.local);
      }
    }
  }
  // --- left arm -----------------------------------------------------------
  if (f.shieldId && f.shieldId !== "none") {
    const sh = solveShield(lib);
    if (sh) {
      let mesh = kitObject(plan.shield, plan.blazon);
      const rec = mesh ? kitRec(plan.shield) : null;
      if (mesh) {
        if (plan.scaleY !== 1) mesh.scale.y = plan.scaleY;
      } else {
        kitMissing(f, "shield", plan.shield || f.shieldId);
        const small = f.shieldId === "parmula";
        const dim = small ? { w: 0.46, h: 0.48, curve: 0.11 } : { w: 0.66, h: 1.02, curve: 0.16 };
        mesh = makeScutum(dim);
        // makeScutum bulges toward +Z with its rims at z = 0: sink it so the
        // forearm lies in the hollow, just behind the boss.
        mesh.position.z = -dim.curve + 0.01;
        // The arm sits a third of the way up the board, not at its middle.
        mesh.position.y = small ? 0 : -0.06;
      }
      const holder = mount(actor.bones.get(sh.bone), sh.local, "shield_mount");
      holder.add(mesh);
      kit.shield = {
        id: f.shieldId, piece: rec ? plan.shield : null, blazon: rec ? plan.blazon : null, holder, arm: actor.bones.get(sh.bone),
        spheres: rec ? boardSpheres(rec, plan.scaleY)
          : (f.shieldId === "parmula" ? [[0, 0, -0.05, 0.2]] : [[0, -0.34, -0.08, 0.22], [0, -0.06, -0.08, 0.22], [0, 0.22, -0.08, 0.22]]),
      };
    }
  } else if (plan.board) {
    // the tutor's practice board: on the forearm like a shield, drawn only
    const sh = solveShield(lib), mesh = kitObject(plan.board, null);
    if (sh && mesh) {
      const holder = mount(actor.bones.get(sh.bone), sh.local, "board_mount");
      holder.add(mesh);
      kit.board = { id: plan.board, holder };
    } else if (!mesh) kitMissing(f, "board", plan.board);
  }
  if (plan.offhand === "gladius") {
    // the second sword of a two-sword man
    const gl = solveGrip(lib, "Left");
    if (gl) {
      let mesh = kitObject("gladius", plan.offVar), tip2;
      if (mesh) tip2 = new THREE.Vector3().fromArray(kitRec("gladius").tip);
      else { kitMissing(f, "second sword", "gladius"); mesh = makeWeapon(wid, makeGladius); tip2 = new THREE.Vector3(0, seatSword(mesh, wid), 0); }
      const holder = mount(actor.bones.get(gl.bone), gl.local, "offhand_mount");
      holder.add(mesh);
      const t2 = new THREE.Object3D(); t2.name = "cast_tip2"; t2.position.copy(tip2); holder.add(t2);
      kit.offhand = { id: wid, holder, hand: actor.bones.get(gl.bone), tip: t2 };
    }
  } else if (plan.offhand === "net_bundle") {
    // the net gathered in the left fist (it leaves the hand with the cast and
    // is back when the sim's net cooldown runs out); it hangs from the fist by
    // its own weight every frame (_netHang)
    const gl = solveGrip(lib, "Left"), mesh = kitObject("net_bundle", null);
    if (gl && mesh) {
      const holder = mount(actor.bones.get(gl.bone), gl.local, "net_mount");
      holder.add(mesh);
      kit.net = { holder, baseQ: holder.quaternion.clone() };
    } else if (!mesh) kitMissing(f, "net", "net_bundle");
  }
  const KB = _data.kit && _data.kit.bodies ? _data.kit.bodies[lib.slug] : null;
  // the scissor's arm blade: over the left forearm (kit.json bodies.<slug>.armblade)
  if (plan.arm) {
    const fr = KB && KB.armblade, mesh = kitObject(plan.arm, null), bone = fr && actor.bones.get(fr.bone);
    if (fr && mesh && bone) {
      const holder = new THREE.Group(); holder.name = "armblade_mount";
      holder.position.fromArray(fr.position); holder.quaternion.fromArray(fr.quaternion_xyzw);
      holder.add(mesh); bone.add(holder);
      kit.arm = { id: plan.arm, holder };
    } else kitMissing(f, "arm blade", plan.arm);
  }
  // the dagger at the belt (kit.json bodies.<slug>.belt_dagger)
  if (plan.belt) {
    const fr = KB && KB.belt_dagger, mesh = kitObject(plan.belt, null), bone = fr && actor.bones.get(fr.bone);
    if (fr && mesh && bone) {
      const holder = new THREE.Group(); holder.name = "belt_mount";
      holder.position.fromArray(fr.position); holder.quaternion.fromArray(fr.quaternion_xyzw);
      holder.add(mesh); bone.add(holder);
      kit.belt = { id: plan.belt, holder };
    } else kitMissing(f, "belt dagger", plan.belt);
  }
  // --- head ---------------------------------------------------------------
  // The bodies wear their own belt, skirt, arm guard and greaves; the old
  // procedural armour (view/equipment.js) is NOT put on top. Only a helmet is
  // added, and only when the sim says he wears one.
  const own = playerOwnBody(f) && lib.slug === PLAYER_BODY;
  if ((f.armour || []).includes("galea")) {
    const h = own ? playerHelmet(f) : helmetFor(lib.slug);
    const src = h && HELMS.get(h.name);
    const head = actor.bones.get(h && h.fit.attach_bone || "mixamorigHead");
    if (h && src && head) {
      const holder = new THREE.Group(); holder.name = "helmet_mount";
      holder.position.fromArray(h.fit.local.position);
      holder.quaternion.fromArray(h.fit.local.quaternion_xyzw);
      holder.scale.setScalar(h.fit.local.scale);
      holder.add(src.clone(true));
      head.add(holder);
      kit.helmet = { name: h.name, holder, standIn: h.standIn };
      if (h.standIn) CAST.standIns[`helmet.${lib.slug}`] = h.name;
      const geo = hiddenScalp(lib, h);
      if (geo) actor.mesh.geometry = geo;
    }
  }
  // --- the player's own armour, on his own body (view/armour.js) ------------
  if (own) {
    try { kit.armour = wearArmour(actor, f.armour || []); } catch (e) {
      CAST.errors.push(`armour ${f.id}: ${e && e.message}`);
      console.warn("[cast] player armour could not be built:", e);
    }
    CAST.playerArmour = armourInfo(lib);
    CAST.armourDiag = ARMOUR_DIAG;
  }
}

/** The body geometry with the scalp / hair triangles under a helmet dropped.
 *  Shares every vertex attribute with the body; only the index differs. */
function hiddenScalp(lib, h) {
  const key = (h.player ? "player:" : "") + h.name + (h.standIn ? "~proof" : "");
  if (lib.geoHelm.has(key)) return lib.geoHelm.get(key);
  let out = null;
  try {
    const hide = h.fit.hide, src = lib.mesh.geometry, idx = src.index.array, nT = idx.length / 3;
    if (hide && nT === hide.body_triangles) {
      const drop = new Uint8Array(nT);
      for (const runs of [hide.runs_above, hide.runs_poke]) for (const [a, n] of runs || []) for (let k = a; k < a + n && k < nT; k++) drop[k] = 1;
      let kept = 0; for (let t = 0; t < nT; t++) if (!drop[t]) kept++;
      const ni = new idx.constructor(kept * 3);
      for (let t = 0, o = 0; t < nT; t++) { if (drop[t]) continue; ni[o++] = idx[3 * t]; ni[o++] = idx[3 * t + 1]; ni[o++] = idx[3 * t + 2]; }
      out = new THREE.BufferGeometry();
      for (const k of Object.keys(src.attributes)) out.setAttribute(k, src.attributes[k]);
      out.setIndex(new THREE.BufferAttribute(ni, 1));
      out.boundingBox = src.boundingBox; out.boundingSphere = src.boundingSphere;
    } else if (hide) {
      console.warn(`[cast] helmet hide list does not match ${lib.slug} (${nT} vs ${hide.body_triangles} triangles) — hair left visible`);
    }
  } catch (e) { console.warn("[cast] helmet hide failed:", e && e.message); }
  lib.geoHelm.set(key, out);
  return out;
}

// ---------------------------------------------------------------------------
// The driver
// ---------------------------------------------------------------------------

const MAX_RATE = 1.5;        // wind-ups faster than this read as a jerk (proof lane)
const MIN_RATE = 0.5;
const LOCO_RATE = [0.4, 1.9];
const DEF_FADE = 0.2;

const _v = new THREE.Vector3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion();
const _UP = new THREE.Vector3(0, 1, 0);
const _ia = new THREE.Vector3(), _ib = new THREE.Vector3(), _ic = new THREE.Vector3(), _id = new THREE.Vector3(), _ie = new THREE.Vector3();
const _ka = new THREE.Vector3(), _kb = new THREE.Vector3(), _kc = new THREE.Vector3(), _ku = new THREE.Vector3(), _kv = new THREE.Vector3(), _kn = new THREE.Vector3();
const _kq = new THREE.Quaternion(), _kp = new THREE.Quaternion(), _km = new THREE.Quaternion(), _k0 = new THREE.Quaternion(), _k1 = new THREE.Quaternion();
const _k2 = new THREE.Quaternion(), _k3 = new THREE.Quaternion();
const LOCK_KINDS = { attack: 1, hit: 1, stagger: 1 };
/** A pinned foot the body has left this far behind (m) is picked up and put
 *  down again where the clip wants it: a step, not a drag. */
const RESTEP = 0.30, RETURN = 0.6;      // (m of drift / rad the body has turned over the pinned foot)
const ALL_PLANTED = { left: [[-1e9, 1e9]], right: [[-1e9, 1e9]] };
/** Hips of two enemies / two men of one side are never drawn closer than this (m). */
const SEP_FOE = 1.0, SEP_ALLY = 0.9, SEP_MAX = 0.26;
const _sa = new THREE.Vector3(), _sb = new THREE.Vector3(), _sc = new THREE.Vector3(), _sd = new THREE.Vector3(), _se = new THREE.Vector3();
const _sq = new THREE.Quaternion(), _sm = new THREE.Matrix4();

/**
 * THE ROLL (owner, v69: "when a player hits SPACE, it lunges, I'd rather it
 * ROLL"). Every dodge plays the forward roll (roll_fwd, root motion out of the
 * hips) along his line of travel: the body turns onto that line as he dives,
 * the tumble is timed so its landing (left foot down, ~0.73 s of the clip)
 * meets the end of the sim's dodge, and the get-up plays on, overlapped with
 * the guard, while the body turns back to his man. The sim is untouched: a
 * dodge is still 0.42 s, 0.28 s of it untouchable, mob.dodgeDistance long.
 */
const ROLL = {
  fadeIn: 0.1,            // s: guard -> the dive
  turnIn: [0.08, 0.025],  // s: the body turns onto the line of travel as he dives = a + b * |turn| (180 deg: 0.16 s)
  turnOut: [0.22, 0.07],  // s: back round to his man as he comes up = a + b * |turn| (180 deg: 0.44 s)
  turnOutAttack: 0.28,    // s: ... when he throws a blow out of the roll (square before its damage frame)
  settle: 0.05,           // clip s after the first foot is down again that the sim's dodge ends (the landing)
  warpEnd: 0.1,           // clip s before that touch-down the stretch of the travel stops (the feet come under him at the clip's own pace)
  warpG: [0.3, 4],        // the stretch's bounds (x the clip's own travel at the top of the roll)
  warpOut: 0.08,          // s: any drawn-vs-sim gap left at the landing is taken out over this long
  pushOff: [0.05, 0.2, 1.2], // the push-off foot stays where it stood until it is this high (m), this long (s), the body this far (m) off it
  pushOut: 0.25,          // s: the body catches up with the dive after the push-off foot leaves the sand
  getupRate: 1.25,        // the get-up after the sim's dodge ...
  getupFade: 0.3,         // ... overlapped with the guard over this long
  bodyLiftMax: 0.6,       // m: the most the body is raised so no part of it rolls through the sand (the minotaur's hunched back needs 0.5)
  shieldLiftMax: 0.05,    // m: ... of which at most this for a board the turn about the forearm cannot clear (more floats him)
};
/**
 * THE ROLL'S TRAVEL (v69 critic: "the roll skids"). The sim carries him at
 * one steady speed for the whole dodge; the clip's own (removed) root travel
 * is fast in the dive and slow as the feet come back under him. Drawn at the
 * sim's steady speed, a planted foot dragged at take-off and he slid on his
 * feet before the landing — and a light man's 3.5 m dodge is far more than the
 * clip's ~2 m. So the body is drawn along the clip's OWN travel curve: where a
 * foot is on the sand (the push-off, the touch-down, the get-up) at exactly the
 * clip's own pace, and the difference between his dodge distance and the
 * clip's travel is put into the dive and the top of the tumble only, where no
 * foot is down. Start and end are the sim's own: the drawn body leaves where
 * the sim was and is where the sim is on the tick the dodge ends.
 *
 * Returns { s0, land, n, hz, cum: drawn travel (fraction of the whole) at each
 * 1/hz of clip time from s0, G } for a dodge of `distClip` m of clip travel.
 */
function rollPlan(rec, distClip) {
  const rm = rec && rec.root_motion, xz = rm && rm.xz_m;
  const fc = (rec && rec.foot_contacts) || {};
  if (!xz || xz.length < 4) return null;
  const hz = rm.hz || rec.fps || 30;
  // push-off: the clip time the last foot leaves the sand; touch-down: the
  // first foot back on it after that
  let s0 = 0, touch = Infinity;
  for (const k of ["left", "right"]) {
    const c = fc[k];
    if (c && c.lift && c.lift.length) s0 = Math.max(s0, c.lift[0]);
  }
  s0 = clamp(s0, 0, 0.25);
  for (const k of ["left", "right"]) {
    const c = fc[k];
    if (c && c.land) for (const t of c.land) if (t > s0 + 0.2 && t < touch) touch = t;
  }
  const dur = (xz.length - 1) / hz;
  if (!isFinite(touch)) touch = Math.min(dur - 0.1, 0.73);
  const land = Math.min(dur - 0.05, touch + ROLL.settle);
  const wEnd = touch - ROLL.warpEnd;
  const T = (t) => {   // the clip's own travel at clip time t (linear between samples)
    const x = clamp(t * hz, 0, xz.length - 1), i = Math.min(xz.length - 2, Math.floor(x)), f = x - i;
    return Math.hypot(xz[i][0], xz[i][1]) * (1 - f) + Math.hypot(xz[i + 1][0], xz[i + 1][1]) * f;
  };
  // (flat over the middle, eased in and out over its first and last fifth: the
  // least extra speed anywhere, and no step in speed where it starts or stops)
  const ss = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const bump = (t) => { const x = (t - s0) / (wEnd - s0); return x <= 0 || x >= 1 ? 0 : ss(x / 0.2) * ss((1 - x) / 0.2); };
  const n = Math.max(2, Math.ceil((land - s0) * hz)), h = (land - s0) / n;
  let A = 0, B = 0;
  const dT = [], bw = [];
  for (let i = 0; i < n; i++) {
    const a = s0 + i * h, d = Math.max(0, T(a + h) - T(a)), b = bump(a + h / 2);
    dT.push(d); bw.push(b); A += d; B += d * b;
  }
  const G = clamp(1 + (distClip - A) / Math.max(1e-4, B), ROLL.warpG[0], ROLL.warpG[1]);
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + dT[i] * (1 + (G - 1) * bw[i]));
  const tot = cum[n] || 1;
  for (let i = 0; i <= n; i++) cum[i] /= tot;
  return { s0, land, touch, n, h, cum, G, T };
}
/** Drawn travel (fraction of the dodge) at clip time t of a roll plan. */
function rollPlanAt(P, t) {
  const x = clamp((t - P.s0) / P.h, 0, P.n), i = Math.min(P.n - 1, Math.floor(x)), f = x - i;
  return P.cum[i] * (1 - f) + P.cum[i + 1] * f;
}
/** Heading of a clip's own line of travel off its forward axis (rad, + = to his left). */
function clipTravelYaw(rec) {
  const t = rec && rec.root_motion && rec.root_motion.total_m;
  return t && Math.hypot(t[0], t[1]) > 0.2 ? Math.atan2(t[0], t[1]) : 0;
}
const _IDQ = new THREE.Quaternion();
const inWin = (wins, t) => { if (!wins) return false; for (let i = 0; i < wins.length; i++) if (t >= wins[i][0] - 1e-4 && t <= wins[i][1] + 1e-4) return true; return false; };

function rotBoneWorld(bone, q) {
  bone.parent.getWorldQuaternion(_kp);
  bone.quaternion.premultiply(_km.copy(_kp).invert().multiply(q).multiply(_kp));
  bone.updateMatrixWorld(true);
}
/** Two-bone IK (law of cosines): bend `fore`, swing `upper`, so `hand`
 *  reaches the world point `target`; `weight` blends with the pose of the clip. */
function ik2(upper, fore, hand, target, weight) {
  if (weight <= 0.001) return;
  _k0.copy(upper.quaternion); _k1.copy(fore.quaternion);
  const A = _ka.setFromMatrixPosition(upper.matrixWorld), B = _kb.setFromMatrixPosition(fore.matrixWorld), C = _kc.setFromMatrixPosition(hand.matrixWorld);
  const L1 = A.distanceTo(B), L2 = B.distanceTo(C);
  if (L1 < 1e-5 || L2 < 1e-5) return;
  const d = clamp(A.distanceTo(target), Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
  const cosDes = clamp((L1 * L1 + L2 * L2 - d * d) / (2 * L1 * L2), -1, 1);
  const u = _ku.copy(A).sub(B).normalize(), v = _kv.copy(C).sub(B).normalize();
  const bend = _kn.copy(v).cross(u);
  if (bend.lengthSq() > 1e-10) rotBoneWorld(fore, _kq.setFromAxisAngle(bend.normalize(), Math.acos(clamp(u.dot(v), -1, 1)) - Math.acos(cosDes)));
  C.setFromMatrixPosition(hand.matrixWorld);
  const cur = _ku.copy(C).sub(A).normalize(), want = _kv.copy(target).sub(A).normalize();
  const axis = _kn.copy(cur).cross(want);
  if (axis.lengthSq() > 1e-10) rotBoneWorld(upper, _kq.setFromAxisAngle(axis.normalize(), Math.acos(clamp(cur.dot(want), -1, 1))));
  if (weight < 0.999) { upper.quaternion.slerp(_k0, 1 - weight); fore.quaternion.slerp(_k1, 1 - weight); upper.updateMatrixWorld(true); }
}
/** ik2 for an arm, the hand keeping the attitude it had in the world: the
 *  arm gives, the weapon in the fist goes on pointing where it pointed. */
function ikArm(upper, fore, hand, target) {
  hand.getWorldQuaternion(_k2);
  ik2(upper, fore, hand, target, 1);
  hand.parent.getWorldQuaternion(_kp);
  hand.quaternion.copy(_k3.copy(_kp).invert().multiply(_k2));
  hand.updateMatrixWorld(true);
}
const DIR_ANG = { fwd: 0, left: Math.PI / 2, back: Math.PI, right: -Math.PI / 2 };
const TWIST_BACK = [["mixamorigSpine", 0.4], ["mixamorigSpine1", 0.3], ["mixamorigSpine2", 0.3]];
const _CORE = [
  "mixamorigSpine", "mixamorigSpine1", "mixamorigSpine2", "mixamorigNeck",
  "mixamorigLeftArm", "mixamorigLeftForeArm", "mixamorigRightArm", "mixamorigRightForeArm",
  "mixamorigLeftUpLeg", "mixamorigLeftLeg", "mixamorigRightUpLeg", "mixamorigRightLeg",
];

/** How far above the sand each joint of a body AT REST must be (m, for a
 *  1.8 m man): roughly the half-thickness of the limb around it. */
const REST_RADIUS = [
  ["mixamorigHips", 0.08], ["mixamorigSpine", 0.08], ["mixamorigSpine1", 0.09], ["mixamorigSpine2", 0.10], ["mixamorigNeck", 0.05], ["mixamorigHead", 0.08],
  ["mixamorigLeftArm", 0.04], ["mixamorigRightArm", 0.04], ["mixamorigLeftForeArm", 0], ["mixamorigRightForeArm", 0], ["mixamorigLeftHand", 0], ["mixamorigRightHand", 0],
  ["mixamorigLeftUpLeg", 0.07], ["mixamorigRightUpLeg", 0.07], ["mixamorigLeftLeg", 0.05], ["mixamorigRightLeg", 0.05],
  ["mixamorigLeftFoot", 0.035], ["mixamorigRightFoot", 0.035], ["mixamorigLeftToeBase", 0.015], ["mixamorigRightToeBase", 0.015],
];

/** Stand-ins for the old rig's bone names that bout.js looks up (wounds). */
const ALIASES = [
  // [alias, bone, world-aligned?, offset in the alias frame (m)]
  ["Head", "mixamorigHead", true, [0, 0.09, 0.02]],
  ["Spine01", "mixamorigSpine2", true, [0, 0.02, 0.02]],
  ["RightForeArm", "mixamorigRightForeArm", false, [0, 0, 0]],
  ["RightUpLeg", "mixamorigRightUpLeg", false, [0, 0, 0]],
];

export class CastActor {
  /**
   * @param {object} lib   body library (loadBody)
   * @param {object} set   class clip set (classSet)
   * @param {object} opts  { name, fighter, live }
   *   live=false: not a bout fighter (the showcase man outside bouts): left out
   *   of _LIVE, so no bout fighter ever takes him for a foe, an ally to keep
   *   apart from, or a probe sample.
   */
  constructor(lib, set, { name = "cast", fighter = null, live = true } = {}) {
    this.isCast = true;
    this.lib = lib; this.set = set; this.cls = set.cls; this.slug = lib.slug;
    this.fighter = fighter;

    this.root = new THREE.Group();
    this.root.name = name;
    // Real size: scale stays 1 (the old 1.82 m re-normalisation would erase
    // the per-body statures and shrink the minotaur).
    this.model = skeletonClone(lib.scene);
    this.root.add(this.model);
    this.bones = new Map();
    this.mesh = null;
    this.model.traverse((o) => { if (o.isBone) this.bones.set(o.name, o); if (o.isSkinnedMesh) this.mesh = o; });
    this.height = lib.info.stature_m || 1.8;
    this.rawHeight = this.height;
    this.scaleApplied = 1;

    // Bind-pose local rotations, for the "is this the T-pose?" probe.
    this._bindQ = new Map();
    for (const n of _CORE) { const b = this.bones.get(n); if (b) this._bindQ.set(n, b.quaternion.clone()); }

    for (const [alias, bone, aligned, off] of ALIASES) {
      const b = this.bones.get(bone);
      if (!b) continue;
      const a = new THREE.Bone(); a.name = alias;
      if (aligned) {
        const bw = lib.bindWorld.get(bone);
        a.quaternion.setFromRotationMatrix(bw).invert();
        a.position.set(off[0], off[1], off[2]).applyQuaternion(a.quaternion);
      }
      b.add(a);
    }

    this.mixer = new THREE.AnimationMixer(this.model);
    // (see _restorePose: what the clips wrote / what the layers left, per bone)
    this._boneList = [...this.bones.values()];
    this._preQ = new Float64Array(this._boneList.length * 4);
    this._postQ = new Float64Array(this._boneList.length * 4);
    this._snapOK = false;
    this._slots = new Map();
    this._fadeU = DEF_FADE; this._fadeL = DEF_FADE; this._fadeUT = 0; this._fadeLT = 0;
    this._ovr = null;             // the one-shot that owns the body (or its upper half)
    this._ovrSeq = 0;

    // locomotion table: clip, natural ground speed on THIS body, cycle phase
    const man = _data.manifest.clips;
    const loco = (slot, dir) => {
      const n = set.slot[slot];
      if (!n || !RAW.get(n)) return null;
      const rec = man[n], rm = rec.root_motion;
      const nat = rm && rm.total_m ? Math.hypot(rm.total_m[0], rm.total_m[1]) * lib.hipsScale / rec.seconds : 0;
      const land = rec.foot_contacts && rec.foot_contacts.left && rec.foot_contacts.left.land;
      return { name: n, nat: nat || 1, dur: rec.seconds, ph0: land && land.length ? land[0] / rec.seconds : 0, dir };
    };
    this._ring = [
      { fwd: loco("walk_fwd"), back: loco("walk_back"), left: loco("strafe_left"), right: loco("strafe_right") },
      { fwd: loco("run"), back: loco("run_back"), left: loco("run_left"), right: loco("run_right") },
    ];
    for (const k of ["fwd", "back", "left", "right"]) if (!this._ring[1][k]) this._ring[1][k] = this._ring[0][k];
    this._turn = {};
    for (const k of ["turn_left", "turn_right"]) {
      const n = set.slot[k];
      if (n && RAW.get(n) && man[n].root_yaw) this._turn[k] = { name: n, dur: man[n].seconds, rad: Math.abs(man[n].root_yaw.total_rad) || 1.57 };
    }
    this._phase = Math.random();          // locomotion cycle 0..1 (own offset: no two men in step)
    this._turnPhase = 0;
    this._runW = 0; this._runOn = false;
    this._moveW = 0;

    // closed-fist finger pose, read from the guard idle's first key
    this._fist = [];
    const fistClip = RAW.get(set.slot.fist) || RAW.get(set.slot.guard_idle);
    if (fistClip) {
      for (const tr of fistClip.tracks) {
        const m = /^(mixamorig(?:Left|Right)Hand(?:Thumb|Index|Middle|Ring|Pinky)[1-3])\.quaternion$/.exec(tr.name);
        if (!m) continue;
        const b = this.bones.get(m[1]);
        if (b) this._fist.push({ b, q: new THREE.Quaternion(tr.values[0], tr.values[1], tr.values[2], tr.values[3]) });
      }
    }

    // THE LEVELLED-POLEARM ARMS, read from the polearm guard's first key: the
    // pose both arms go back to while a clip made for another weapon owns the
    // upper body (see _armPin).
    this._pin = null;
    if (set.slot.upper_walk) {
      const pc = RAW.get(set.slot.upper_walk);
      if (pc) {
        this._pin = [];
        for (const tr of pc.tracks) {
          const m = /^(mixamorig(?:Left|Right)(?:Shoulder|Arm|ForeArm|Hand))[.]quaternion$/.exec(tr.name);
          const b = m && this.bones.get(m[1]);
          if (b) this._pin.push({ b, q: new THREE.Quaternion(tr.values[0], tr.values[1], tr.values[2], tr.values[3]) });
        }
      }
    }

    // Sim-facing state (the old Actor's fields, same names).
    this.pos = new THREE.Vector3();
    this.facing = 0;
    this.visualFacing = 0;
    this.speed = 0;
    this.blockDir = null;
    this.locoDir = 1;
    this.dead = false;
    this._triumph = false;
    this.current = null;
    this.currentName = "guard_idle";
    this.actions = {};                 // (the old Actor exposes its clip actions; kept for diagnostics)

    // Previous and current sim transform: room for drawing between sim steps.
    // renderAlpha 1 = draw the current sim state, exactly as today.
    this._simPrev = { x: 0, z: 0, f: 0 };
    this._simCur = { x: 0, z: 0, f: 0, set: false };
    this.renderAlpha = 1;

    // driver state
    this._mode = "ext";                // "sim" while bout.js drives from the fighter, "ext" in ceremony beats
    this._ext = "idle";
    this._simFrame = false;
    this._ph = fighter ? fighter.phase : PHASE.IDLE;
    this._swingSeq = fighter ? (fighter.swingSeq || 0) : 0;
    this._blocking = false;
    this._engaged = true;
    this._vx = 0; this._vz = 0;
    this._lastPos = null;
    this._lastVF = 0;
    this._yawRate = 0;
    this._vfBase = 0; this._vfDrawn = undefined;   // eased sim facing; what was drawn last frame (update)
    this._roll = null; this._lastRoll = null;     // the roll's turn onto its line of travel (_rollYaw)
    this._warp = null; this._wRest = null;        // the roll's drawn travel along that line; what is left of it after (_rollWarp)
    this._shTw = 0; this._shUp = 0; this._shNeed = 0;   // the board turned about his forearm while he rolls (_shieldGround)
    this._lastAttack = null;
    this._deathFrom = null;
    this._pendingStagger = null;
    this._jolt = null;
    this._lean = 0;
    this._twist = 0; this._twistT = 0; this._dir = null;
    this._twoHand = null; this._leftGrip = null; this._ikW = 0;      // set by equip() for two-handed kit
    this._helmFall = null; this._loose = null;
    this._kitDrop = null; this._looseKit = [];
    this._sepX = 0; this._sepZ = 0;            // drawn-apart offset (world, m)
    this._hipRel = null; this._hipsW = null; this._chestRel = null;    // hips relative to the sim position / in the world (last frame)
    this._guardDepth = 0.36;                    // how far in front of him his guard (shield / blade) stands
    this._foeNow = null;
    this._bcQ = new THREE.Quaternion(); this._bcQ2 = new THREE.Quaternion();         // wrist turn that keeps his own blade out of his own head
    this._pinW = 0; this._pgW = 0;
    this._locks = null; this._locked = false;
    this._lift = 0;
    this._liftFrom = 0; this._liftTo = 0;
    this._netCast = false;
    this._victoryStep = 0; this._victoryT = 0;
    this.kit = { weapon: null, shield: null, offhand: null, helmet: null, net: null, arm: null, belt: null, board: null, armour: null };
    this.idleClip = null;              // showcase only: { name, from, to, rate, t } — a held stance (see _targets)
    this._leftGripQ = null;
    this._shaft = { n: 0, sum: 0, max: 0, last: null };     // left fist -> shaft line (m), while the two-hand IK holds
    this.stats = { attacks: 0, hits: 0, blocks: 0, clipChanges: 0, minBindDist: Infinity };

    // THE BIND POSE IS NEVER SHOWN. Pose the body in guard before it can be
    // drawn: the guard idle at full weight, evaluated now.
    const g = this._slot(set.slot.guard_idle) || this._slot(set.names[0]);
    if (g) { g.wU = g.wL = 1; this._arm(g, true); }
    this._apply();
    this.mixer.update(0);
    this._standLift = this._fitGround();
    this._lift = this._standLift;
    this.model.position.y = this._lift;
    this._closeFists();
    this.model.updateMatrixWorld(true);
    this.stats.spawnBindDist = +this.poseDistToBind().toFixed(1);
    if (live) _LIVE.add(this);
  }

  // -- the showcase (outside bouts; view/showcase.js) ---------------------------

  /**
   * Stand easy NOW: the relaxed idle at full weight from this frame on, at
   * clip time `t` (so a rebuilt showcase man — new helmet, new shield — picks
   * up the breath where the one he replaces left it, instead of popping back
   * to the guard he is born in).
   */
  standEasy(t = 0) {
    if (this.dead) return false;
    const ic = this.idleClip && this._slot(this.idleClip.name) ? this.idleClip : null;
    const n = ic ? ic.name : (this.set.slot.idle || this.set.slot.guard_idle);
    const s = n && this._slot(n);
    if (!s) return false;
    if (ic && ic.to > ic.from) { const span = ic.to - ic.from, u = ((ic.t || 0) / (span / (ic.rate || 1))) % 2, k = u < 1 ? u : 2 - u; t = ic.from + k * k * (3 - 2 * k) * span; }
    this._ovr = null;
    for (const o of this._slots.values()) if (o && o !== s) { o.wU = o.wL = 0; o.tU = o.tL = 0; }
    this._arm(s, true);
    s.wU = s.wL = 1; s.tU = s.tL = 1;
    this._setRate(s, 1);
    this._setTime(s, s.dur > 0 ? ((t % s.dur) + s.dur) % s.dur : 0);
    this._mode = "ext"; this._ext = "idle";
    this._apply();
    this.mixer.update(0);
    this._closeFists();
    this._standLift = this._fitGround();
    this._lift = this._standLift;
    this.model.position.y = this._lift;
    this.currentName = "idle";
    this.model.updateMatrixWorld(true);
    return true;
  }

  /**
   * THE SHIELD AT HIS SIDE (showcase only: `shieldRest = true`). Every relaxed
   * idle of the sword-and-shield set carries the left forearm across the
   * chest, and a scutum on that forearm covered the man from helmet to knees
   * for half of every cycle on the armoury, smith and training screens
   * (critic, 2026-12-01). Between bouts he carries it the way a man at ease
   * does: upper arm down, forearm forward, the board upright at his left side,
   * its face out. Eased in and out (a drill that uses the shield takes it
   * back); never in a bout (the sim mode drives him there).
   */
  _shieldAtSide(dt) {
    if (!this.kit.shield) { this._srW = 0; return; }
    // (a spearman's left fist leaves the shaft for it: update() skips _secondHand then)
    const want = this.shieldRest && this.kit.shield && this._mode !== "sim" && !this._ovr ? 1 : 0;
    this._srW = (this._srW || 0) + (want - (this._srW || 0)) * Math.min(1, dt * 5);
    if (this._srW < 0.01) { this._srW = want ? this._srW : 0; return; }
    const up = this.bones.get("mixamorigLeftArm"), fo = this.bones.get("mixamorigLeftForeArm"), ha = this.bones.get("mixamorigLeftHand");
    if (!up || !fo || !ha) return;
    this._fresh();
    const w = this._srW, f = this.visualFacing;
    const L = _sb.set(Math.cos(f), 0, -Math.sin(f));            // his left
    const F = _sc.set(Math.sin(f), 0, Math.cos(f));             // his front
    const S = _sa.setFromMatrixPosition(up.matrixWorld);
    const s = this.height / 1.8;
    const target = _sd.copy(S).addScaledVector(L, 0.11 * s).addScaledVector(F, 0.2 * s);
    target.y -= 0.34 * s;
    ik2(up, fo, ha, target, w);
    fo.updateMatrixWorld(true);
    // roll the forearm about its own line: the board's face (holder +Z) out to his left
    const A = _se.setFromMatrixPosition(fo.matrixWorld), H = _v.setFromMatrixPosition(ha.matrixWorld);
    const ax = H.sub(A).normalize();
    const holder = this.kit.shield.holder;
    holder.updateWorldMatrix(true, false);
    const cur = new THREE.Vector3().setFromMatrixColumn(holder.matrixWorld, 2);
    cur.addScaledVector(ax, -cur.dot(ax));
    const wantV = L.clone().addScaledVector(ax, -L.dot(ax));
    if (cur.lengthSq() > 1e-6 && wantV.lengthSq() > 1e-6) {
      cur.normalize(); wantV.normalize();
      const ang = Math.atan2(new THREE.Vector3().crossVectors(cur, wantV).dot(ax), cur.dot(wantV));
      rotBoneWorld(fo, _sq.setFromAxisAngle(ax, ang * w));
    }
    this._mw = false;
  }

  /**
   * THE BLADE LOWERED (showcase only: `bladeRest = true`). The relaxed idle
   * holds the sword up by his head: from the armoury's lens the blade crossed
   * his face or the helmet's visor and crest for part of every cycle (critic).
   * Between bouts he holds it low at his right side, the point forward and
   * down. One-handed blades only (a spear or trident keeps its own stance).
   */
  _bladeAtSide(dt) {
    const k = this.kit.weapon;
    const ok = this.bladeRest && k && !k.long && this._mode !== "sim" && !this._ovr;
    this._brW = (this._brW || 0) + ((ok ? 1 : 0) - (this._brW || 0)) * Math.min(1, dt * 5);
    if (this._brW < 0.01) { this._brW = ok ? this._brW : 0; return; }
    const up = this.bones.get("mixamorigRightArm"), fo = this.bones.get("mixamorigRightForeArm"), ha = this.bones.get("mixamorigRightHand");
    if (!up || !fo || !ha || !k) return;
    this._fresh();
    const w = this._brW, f = this.visualFacing;
    const R = _sb.set(-Math.cos(f), 0, Math.sin(f));           // his right
    const F = _sc.set(Math.sin(f), 0, Math.cos(f));
    const S = _sa.setFromMatrixPosition(up.matrixWorld);
    const s = this.height / 1.8;
    const target = _sd.copy(S).addScaledVector(R, 0.1 * s).addScaledVector(F, 0.2 * s);
    target.y -= 0.43 * s;
    ik2(up, fo, ha, target, w);
    // the blade (weapon holder +Y) forward and down, a little out
    k.holder.updateWorldMatrix(true, false);
    const cur = new THREE.Vector3().setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const want = new THREE.Vector3().copy(F).multiplyScalar(0.8).addScaledVector(R, 0.22);
    want.y = -0.55; want.normalize();
    const q = new THREE.Quaternion().setFromUnitVectors(cur, want);
    if (w < 0.999) q.slerp(_IDQ, 1 - w);
    rotBoneWorld(ha, q);
    this._mw = false;
  }

  /**
   * HE LOOKS AT YOU (showcase only: `lookAt` = a world point, the lens). The
   * relaxed idle glances away over his left shoulder; between bouts his head
   * turns toward the lens instead (neck 40 %, head 60 %, at most 55 deg, yaw
   * only), eased.
   */
  _lookAtLens(dt) {
    const want = this.lookAt && this._mode !== "sim" && !this._ovr ? 1 : 0;
    this._lkW = (this._lkW || 0) + (want - (this._lkW || 0)) * Math.min(1, dt * 3);
    if (this._lkW < 0.01 || !this.lookAt) { if (!want) this._lkW = 0; return; }
    const head = this.bones.get("mixamorigHead"), neck = this.bones.get("mixamorigNeck");
    const bw = this.lib.bindWorld.get("mixamorigHead");
    if (!head || !neck || !bw) return;
    this._fresh();
    // the face's forward in the world: the head's turn since its bind frame, applied to +Z
    const qb = (this._headBindQ || (this._headBindQ = new THREE.Quaternion().setFromRotationMatrix(bw).invert()));
    const qw = head.getWorldQuaternion(new THREE.Quaternion());
    const face = new THREE.Vector3(0, 0, 1).applyQuaternion(qw.multiply(qb));
    const H = new THREE.Vector3().setFromMatrixPosition(head.matrixWorld);
    const to = new THREE.Vector3().copy(this.lookAt).sub(H);
    const a0 = Math.atan2(face.x, face.z), a1 = Math.atan2(to.x, to.z);
    const yaw = clamp(angleDelta(a0, a1), -0.96, 0.96) * this._lkW;
    if (Math.abs(yaw) < 0.002) return;
    rotBoneWorld(neck, _sq.setFromAxisAngle(_UP, yaw * 0.4));
    rotBoneWorld(head, _sq.setFromAxisAngle(_UP, yaw * 0.6));
    this._mw = false;
  }

  /** Clip time of the relaxed idle (for standEasy on the man that replaces this one). */
  idleTime() {
    const n = (this.idleClip && this.idleClip.name) || this.set.slot.idle || this.set.slot.guard_idle;
    const s = n && this._slots.get(n);
    return s ? s.U.time : 0;
  }

  /**
   * A drill for the training yard: "cut" (one real blow of his class, played
   * at its own speed, no foe) or "block" (the guard taking a blow). Returns
   * the seconds it lasts, 0 when this class has no such clip.
   */
  drill(kind = "cut") {
    if (this.dead || (this._ovr && this._ovr.kind === "drill")) return 0;
    const s = this.set.slot;
    let name = null;
    if (kind === "block") name = s.guard_hit || s.guard_hold || null;
    else {
      const at = this.set.attacks;
      let spec = at.right || at.high || at.left || at.thrust || null;
      if (spec && spec.chain) spec = spec.chain[0];
      name = spec ? spec.name : null;
    }
    if (!name) return 0;
    const ok = this._start({ kind: "drill", name, parts: "UL", rate: 1, fadeIn: 0.25, fadeOut: 0.45 });
    return ok ? this._dur(name) : 0;
  }

  // -- clip slots ------------------------------------------------------------

  _slot(name, alt = false) {
    if (!name) return null;
    const key = alt ? name + "~" : name;
    let s = this._slots.get(key);
    if (s !== undefined) return s;
    const b = bindClip(this.lib, name);
    if (!b) { this._slots.set(key, null); return null; }
    let cu = b.U, cl = b.L;
    if (alt) {
      // A second action on the same clip, so a re-triggered one-shot can
      // cross-fade with its own earlier take instead of popping to frame 0.
      if (!b.U2) { b.U2 = new THREE.AnimationClip(name + "@U~", b.duration, b.U.tracks); b.L2 = new THREE.AnimationClip(name + "@L~", b.duration, b.L.tracks); }
      cu = b.U2; cl = b.L2;
    }
    s = { name, key, dur: b.duration, U: this.mixer.clipAction(cu), L: this.mixer.clipAction(cl), wU: 0, wL: 0, tU: 0, tL: 0, on: false, once: false };
    s.U.enabled = true; s.L.enabled = true;
    this._slots.set(key, s);
    this.actions[key] = s.U;
    return s;
  }

  _arm(s, loop) {
    for (const a of [s.U, s.L]) {
      a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      a.clampWhenFinished = !loop;
      if (!a.isRunning()) { a.paused = false; a.play(); }
    }
    s.once = !loop;
    s.on = true;
  }

  _setTime(s, t) { s.U.time = t; s.L.time = t; }
  _setRate(s, r) { s.U.timeScale = r; s.L.timeScale = r; }

  /** Push the slot weights into the mixer; weights per body half always sum to 1. */
  _apply() {
    let su = 0, sl = 0;
    for (const s of this._slots.values()) { if (!s) continue; su += s.wU; sl += s.wL; }
    for (const s of this._slots.values()) {
      if (!s) continue;
      const wu = su > 1e-6 ? s.wU / su : 0, wl = sl > 1e-6 ? s.wL / sl : 0;
      s.wU = wu; s.wL = wl;
      if (wu <= 0 && wl <= 0 && s.tU <= 0 && s.tL <= 0) {
        if (s.on) { s.U.stop(); s.L.stop(); s.on = false; }
        continue;
      }
      s.U.setEffectiveWeight(wu); s.L.setEffectiveWeight(wl);
    }
  }

  _fade(part, sec) {
    if (part !== "L") { this._fadeU = sec; this._fadeUT = sec * 1.15; }
    if (part !== "U") { this._fadeL = sec; this._fadeLT = sec * 1.15; }
  }

  // -- the old Actor's surface -------------------------------------------------

  /** Logical loop request (ceremony beats): idle / walk / run. In a fight the
   *  bout view calls drive() instead and the sim's own state picks the clip. */
  play(logical, { fade = 0.18 } = {}) {
    if (this.dead) return false;
    const want = logical === "walk" || logical === "run" ? "walk" : "idle";
    const changed = this._mode !== "ext" || this._ext !== want;
    this._mode = "ext"; this._ext = want;
    if (changed && fade > DEF_FADE) this._fade("UL", fade);
    return changed;
  }

  /**
   * Logical one-shot request. The bout view's own calls are answered here:
   *   death    -> die()
   *   parry    -> the salute (the entry ceremony plays "parry" as its salute)
   *   hit      -> ignored: hit reactions, block jolts and blade rebounds are
   *               driven from the combat events (castEvent), which say who
   *               struck, from where and how hard
   *   finisher -> not available (hasClip says so): the killing blow plays out
   */
  playOnce(logical, opts = {}) {
    if (logical === "death") return this.die(opts);
    if (this.dead) return false;
    if (logical === "parry" || logical === "salute") {
      const n = this.set.slot.salute;
      if (!n) return false;
      this._mode = "ext";
      return this._start({ kind: "salute", name: n, parts: "UL", rate: 1, fadeIn: 0.3, fadeOut: 0.4 });
    }
    return false;
  }

  clipDuration(logical) {
    const n = this._logical(logical);
    const b = n ? bindClip(this.lib, n) : null;
    return b ? b.duration : 0;
  }

  hasClip(logical) { return !!this._logical(logical); }

  /** Duration of a clip by its real name (0 if it is not loaded). */
  _dur(name) { const b = name ? bindClip(this.lib, name) : null; return b ? b.duration : 0; }

  _logical(l) {
    const s = this.set.slot;
    switch (l) {
      case "idle": return s.guard_idle;
      case "walk": return s.walk_fwd;
      case "run": return s.run;
      case "parry": case "salute": return s.salute;
      case "hit": return s.hit_light;
      case "death": return s.death_back || s.death_fwd;
      case "finisher": return null;
      default: return s[l] || null;
    }
  }

  get triumph() { return this._triumph; }
  set triumph(v) {
    v = !!v && !this.dead;
    if (v && !this._triumph) { this._victoryStep = 0; this._victoryT = 0; }
    this._triumph = v;
  }

  /** Real seconds left in the swing (or other one-shot) that owns the body. */
  oneShotLeft() {
    const o = this._ovr;
    if (!o || o.hold || o.parts === "U") return 0;
    const s = o.slot;
    return Math.max(0, (o.end - s.U.time) / Math.max(0.05, Math.abs(s.U.timeScale)));
  }

  /**
   * Kill this body: one of the real deaths, once, at normal speed, held on its
   * last frame. Which one follows where the blow came from (struck from the
   * front he falls on his back; from behind, on his face). Nothing can stand
   * a corpse up afterwards: every later request is refused.
   */
  die({ fade = 0.12 } = {}) {
    if (this.dead) return false;
    const s = this.set.slot;
    let name = null;
    const from = this._deathFrom;
    // (the bull only falls on his back: his forward death bounces the great
    // head back up off the horns)
    if (this.slug === "minotaur" && s.death_back) name = s.death_back;
    else if (from != null && s.death_back && s.death_fwd) name = Math.abs(from) <= Math.PI / 2 ? s.death_back : s.death_fwd;
    else if (s.death_back && s.death_fwd) name = (CastActor._deathFlip = !CastActor._deathFlip) ? s.death_back : s.death_fwd;
    else name = s.death_back || s.death_fwd;
    this.dead = true;
    this._triumph = false;
    if (!name) return false;
    const corpse = this._deathLift(name);
    const ok = this._start({ kind: "death", name, parts: "UL", rate: 1, start: DEATH_START[name] || 0, fadeIn: Math.max(0.12, fade), hold: true });
    if (this.kit.helmet) this._helmFall = { armed: true };
    if (this.kit.weapon || this.kit.offhand || this.kit.shield || this.kit.net || this.kit.board) this._kitDrop = { armed: true, items: [] };
    this._liftFrom = this._lift; this._liftTo = corpse;
    this.currentName = name;
    return ok;
  }

  dispose() {
    if (_LIVE.has(this)) {
      CAST.history.push({ id: this.root.name, slug: this.slug, cls: this.cls, dead: this.dead, ...this.stats, minBindDist: +this.stats.minBindDist.toFixed(1) });
      if (CAST.history.length > 40) CAST.history.shift();
    }
    _LIVE.delete(this);
    if (this._loose) { this._loose.removeFromParent(); this._loose = null; }
    for (const h of this._looseKit) h.removeFromParent();
    this._looseKit.length = 0;
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.root.removeFromParent();
  }

  // -- one-shots ---------------------------------------------------------------

  /**
   * Start a one-shot that owns the whole body ("UL") or the upper half ("U").
   * o: { kind, name, parts, rate, start, end, fadeIn, fadeOut, hold, ... }
   */
  _start(o) {
    if (this.dead && o.kind !== "death") return false;
    let s = this._slot(o.name);
    if (!s) return false;
    // Re-triggering a clip that is still on screen: take its second action.
    if (s.on && (s.wU > 0.02 || s.wL > 0.02)) s = this._slot(o.name, true) || s;
    for (const a of [s.U, s.L]) { a.stop(); a.reset(); }
    this._arm(s, false);
    this._setTime(s, o.start || 0);
    this._setRate(s, o.rate == null ? 1 : o.rate);
    o.slot = s;
    o.end = o.end != null ? Math.min(o.end, s.dur) : s.dur;
    o.fadeIn = o.fadeIn == null ? 0.1 : o.fadeIn;
    o.fadeOut = o.fadeOut == null ? 0.25 : o.fadeOut;
    o.t = 0; o.seq = ++this._ovrSeq;
    this._ovr = o;
    this._fade(o.parts, o.fadeIn);
    this.current = s.U; this.currentName = o.name;
    this.stats.clipChanges++;
    return true;
  }

  _release(fadeOut) {
    const o = this._ovr;
    if (!o || o.hold) return;
    this._ovr = null;
    this._fade(o.parts, fadeOut == null ? o.fadeOut : fadeOut);
    this.current = null; this.currentName = this._blocking ? "guard_hold" : "base";
    this.stats.clipChanges++;
  }

  /** A swing: one real clip per sim direction, timed to the sim's damage tick. */
  _startAttack(f) {
    const dir = f.attackDir || "high";
    const at = this.set.attacks;
    let spec = at[dir] || at.high || at.thrust || at.right || at.left;
    // a direction with a chain: the blow follows its place in the sim's chain
    if (spec && spec.chain) spec = spec.chain[clamp((f.chain || 1) - 1, 0, spec.chain.length - 1)];
    if (!spec || !this._slot(spec.name)) return;
    // The wind-up the sim actually uses (combat.js _windup) and the tick it
    // resolves damage on: ceil(windup / dt) + 1 steps after the phase edge.
    const simWind = f.weapon.windup * (f.mods ? f.mods.windup : 1) *
      (1 + clamp((f.wounds ? f.wounds.arms : 0) * 0.18, 0, 0.6)) * (f._windupMult || 1);
    const T = (Math.ceil(simWind * 60 - 1e-6) + 1) / 60;
    // Play the lead-in so the blade is in front of the body exactly at T.
    // Never faster than 1.5x: beyond that the wind-up reads as a jerk, so the
    // clip starts part-way into its lead-in instead (the cross-fade covers
    // the skipped frames).
    let start = spec.minStart, rate = (spec.dmgT - start) / T;
    if (rate > MAX_RATE) {
      start = spec.dmgT - MAX_RATE * T; rate = MAX_RATE;
      if (start > spec.swingT - 0.04) { start = Math.max(spec.minStart, spec.swingT - 0.04); rate = (spec.dmgT - start) / T; }
    }
    rate = Math.max(MIN_RATE, rate);
    // THE SAME TAKE GOES ON. A chained blow that is the next blow of the take
    // already playing (cut, then backhand) does not restart anything: the
    // clip carries straight on at the rate that lands it on the damage tick.
    const cur = this._ovr;
    let ok = false;
    if (cur && cur.kind === "attack" && cur.name === spec.name && cur.struck && cur.rebound <= 0 && spec.minStart > 0) {
      const t = cur.slot.U.time, r = (spec.dmgT - t) / T;
      if (t >= spec.minStart - 0.2 && t < spec.dmgT - 0.08 && r >= 0.45 && r <= 1.6) {
        cur.dmgT = spec.dmgT; cur.end = Math.min(spec.recEnd, cur.slot.dur); cur.recRate = spec.recRate; cur.struck = false;
        cur.held = false; cur.T = cur.t + T; cur.t0 = t; cur.aim = this._aimFor(spec, f); cur.swingT = spec.swingT;
        this._setRate(cur.slot, r);
        start = t; rate = r; ok = true;
      }
    }
    if (!ok) ok = this._start({
      kind: "attack", name: spec.name, parts: "UL", rate, start,
      end: spec.recEnd, dmgT: spec.dmgT, fadeIn: start > 0.02 ? 0.12 : 0.09, fadeOut: 0.3,
      recRate: spec.recRate, struck: false, rebound: 0,
      T, t0: start, held: false, aim: this._aimFor(spec, f), swingT: spec.swingT,
    });
    if (ok) {
      this._lastAttack = { clip: spec.name, dir, chain: f.chain || 1, side: spec.side, rate: +rate.toFixed(3), start: +start.toFixed(3), T: +T.toFixed(4), dmgT: spec.dmgT, simWind: +simWind.toFixed(3), seq: f.swingSeq };
      this.stats.attacks++;
    }
  }

  /** Where this blow is aimed besides dead ahead: the clip's own aim (a
   *  polearm thrust from one side, or at the face) and, against an animal, DOWN
   *  — a chest-high cut passes over a cat that stands knee-high. */
  _aimFor(spec, f) {
    let yaw = spec.aim ? spec.aim.yaw || 0 : 0, pitch = spec.aim ? spec.aim.pitch || 0 : 0;
    const foe = this._foe();
    if (foe && foe.f.isBeast) pitch += 0.42;
    return yaw || pitch ? { yaw, pitch } : null;
  }

  /** The nearest living enemy: { f, actor, d }. Reads the bout the last combat
   *  event came from (beasts and riders are old actors and not in _LIVE). */
  _foe() {
    const f = this.fighter;
    if (!f) return null;
    let best = null, bd = 1e9;
    const see = (g, actor) => {
      if (!g || g === f || !g.alive || g.team === f.team) return;
      const d = Math.hypot(g.x - f.x, g.z - f.z);
      if (d < bd) { bd = d; best = { f: g, actor, d }; }
    };
    const mine = _bout && _bout.actors ? _bout.actors.get(f.id) : null;
    if (mine && mine.actor === this) { for (const r of _bout.actors.values()) see(r.fighter, r.actor); }
    else for (const a of _LIVE) if (a.root.parent === this.root.parent) see(a.fighter, a);
    return best;
  }

  /** The blade stops on a shield / a blade: reverse the swing a moment, then recover. */
  rebound() {
    const o = this._ovr;
    if (!o || o.kind !== "attack") return;
    o.rebound = 0.14; o.held = false;
    this._setRate(o.slot, -0.9);
  }

  /** His blow got through after all (the sim said hit while the blade was
   *  being held on the guard): it goes on. */
  onLanded() {
    const o = this._ovr;
    if (!o || o.kind !== "attack" || !o.held) return;
    o.held = false; o.struck = true;
    this._setRate(o.slot, 1);
  }

  /** A blow that got through. e = the sim's hit event; by = the attacker's CastActor. */
  onHit(e, by) {
    const f = this.fighter;
    this.stats.hits++;
    // (the sim emits the hit before it marks the kill: hp tells)
    if (!f || !f.alive || (e.hp != null && e.hp <= 0)) { this._noteDeathFrom(e); return; }
    const d = e.castDir != null ? e.castDir : this.facing + Math.PI;     // world bearing attacker -> target
    this._jolt = { ax: Math.cos(d), az: -Math.sin(d), amp: e.heavy ? 0.24 : 0.13, t: 0 };   // axis = up x dir
    // HIS OWN BLOW STILL LANDS. A man hit in his wind-up whom the sim did not
    // interrupt keeps swinging — replacing the swing with a flinch showed a
    // blade that never arrived while the damage did (audit finding).
    if (f.phase === PHASE.WINDUP || f.phase === PHASE.ACTIVE) return;
    if (f.phase === PHASE.STAGGER || f.phase === PHASE.DODGE) return;     // drive() owns those
    const o = this._ovr;
    if (o && (o.kind === "stagger" || o.kind === "dodge" || o.kind === "death")) return;
    const s = this.set.slot;
    // Which side: a flank attack by where the attacker stands, otherwise by
    // the cut he threw (his right-to-left cut lands on the victim's LEFT).
    const rel = angleDelta(this.facing, d + Math.PI);            // attacker's bearing in the victim's frame, + = his left
    let name = null;
    if (Math.abs(rel) > 0.9 && Math.abs(rel) < 2.4) name = rel > 0 ? s.hit_from_left : s.hit_from_right;
    else if (by && by._lastAttack && by._lastAttack.side === "r2l") name = s.hit_from_left;
    else if (by && by._lastAttack && by._lastAttack.side === "l2r") name = s.hit_from_right;
    const heavy = !!e.heavy || (e.damage || 0) > 24;
    // a blow with no side to it (overhead, thrust): by its weight
    if (!name) name = heavy ? (s.hit_heavy || s.hit_light) : (s.hit_light || s.hit_heavy);
    if (!name) return;
    const moving = Math.hypot(this._vx, this._vz) > 0.6;
    const dur = this._dur(name) || 1;
    this._start({
      kind: "hit", name, parts: moving && !heavy ? "U" : "UL", rate: heavy ? 1.15 : 1.35,
      end: Math.min(dur - 0.05, heavy ? 0.85 : 0.6), fadeIn: 0.07, fadeOut: 0.26,
    });
  }

  _noteDeathFrom(e) {
    // bearing of the killer in the victim's frame (0 = in front of him)
    if (e && e.castDir != null) this._deathFrom = angleDelta(this.facing, e.castDir + Math.PI);
  }

  /** His guard stopped a blow. */
  onBlocked(e) {
    this.stats.blocks++;
    const d = this.facing + Math.PI;
    this._jolt = { ax: Math.cos(d), az: -Math.sin(d), amp: 0.09, t: 0 };
    const n = this.set.slot.guard_hit;
    const o = this._ovr;
    if (!n || (o && o.parts === "UL" && o.kind !== "hit")) return;
    const dur = this._dur(n);
    this._start({ kind: "blockhit", name: n, parts: "U", rate: 1.4, end: Math.min(dur - 0.05, 0.55), fadeIn: 0.05, fadeOut: 0.16 });
  }

  /** He parried: the beat. */
  onParry() {
    const n = this.set.slot.parry;
    const o = this._ovr;
    if (!n || (o && o.parts === "UL" && o.kind !== "hit")) return;
    const dur = this._dur(n);
    // parry_beat is a 0.4 s authored beat; a stand-in (the block raise) is
    // played at its fastest so it still reads as a snap, not a cover.
    const authored = n === SLOTS.any.parry;
    this._start({ kind: "parry", name: n, parts: "U", rate: authored ? 1 : dur / 0.2, end: dur - 0.02, fadeIn: 0.05, fadeOut: 0.2 });
  }

  // -- driving from the sim ----------------------------------------------------

  /**
   * Read one fighter's sim state and turn its edges into clip requests.
   * Called by bout.js instead of its own phase -> clip switch.
   */
  drive(f, dt) {
    if (this.dead) return;
    this.fighter = f;
    this._mode = "sim"; this._simFrame = true;
    const ph = f.phase, prev = this._ph;
    this._ph = ph;
    const frozen = f.hitStop > 0;
    this._vx = frozen ? 0 : f.vx; this._vz = frozen ? 0 : f.vz;
    this._engaged = !f.running;
    this._gassed = f.stamina < FEEL.exhaustedThreshold && ph !== PHASE.WINDUP && ph !== PHASE.ACTIVE;

    // THE SALUTE ENDS WHEN THE FIGHT BEGINS. Left to play out, the sim walked
    // him a metre toward his man in the frozen chest-thump stance.
    if (this._ovr && this._ovr.kind === "salute") this._release(0.22);

    // a new swing (also a chained one: RECOVER -> WINDUP)
    if (ph === PHASE.WINDUP && (f.swingSeq || 0) !== this._swingSeq) {
      this._swingSeq = f.swingSeq || 0;
      this._startAttack(f);
    }
    const o = this._ovr;
    if (ph !== prev) {
      if (ph === PHASE.STAGGER) this._startStagger(f);
      else if (ph === PHASE.DODGE) this._startDodge(f);
      // a wind-up abandoned into a guard (attack-cancel): let go of the swing
      else if (prev === PHASE.WINDUP && ph === PHASE.IDLE && o && o.kind === "attack" && !o.struck) this._release(0.14);
    }
    // the swing lets go early once he is free again and walking or guarding
    if (o && o.kind === "attack" && o === this._ovr && (ph === PHASE.IDLE || ph === PHASE.RECOVER)) {
      const past = o.slot.U.time > o.dmgT + 0.22;
      if (past && (f.blocking || f.speed > 0.5)) this._release(f.blocking ? 0.15 : 0.28);
      else if (ph === PHASE.IDLE && o.slot.U.time > o.dmgT + 0.1 && prev === PHASE.RECOVER) this._release(0.28);
    }
    // stagger / dodge reactions end with their phase
    if (this._ovr && (this._ovr.kind === "stagger" || this._ovr.kind === "dodge") && ph !== PHASE.STAGGER && ph !== PHASE.DODGE && this._ovr.t > 0.15) {
      if (this._ovr.roll) this._landRoll(this._ovr);
      else this._release(this._ovr.kind === "dodge" ? 0.16 : 0.26);
    }

    // guard up / guard down
    const blocking = !!f.blocking;
    if (blocking !== this._blocking) {
      this._blocking = blocking;
      const n = blocking ? this.set.slot.guard_raise : this.set.slot.guard_lower;
      const cur = this._ovr;
      if (n && (!cur || cur.parts === "U")) {
        const dur = this._dur(n);
        // The legs keep what they were doing: the raise and lower takes step,
        // and with their ground travel removed that step would slide.
        this._start({ kind: blocking ? "raise" : "lower", name: n, parts: "U", rate: dur / (blocking ? 0.2 : 0.26), end: dur - 0.02, fadeIn: 0.06, fadeOut: 0.12 });
      } else {
        this._fade("UL", 0.14);
      }
    }

    // the net cast (trident kits): the off hand throws
    if (f.netWindupT > 0 && !this._netCast) {
      this._netCast = true;
      const n = this.set.slot.net_cast, cur = this._ovr;
      if (n && (!cur || cur.parts === "U")) {
        const rec = _data.manifest.clips[n], reach = rec && rec.strike ? (rec.strike.reach_t || 0.3) : 0.3;
        this._start({ kind: "net", name: n, parts: "U", rate: clamp(reach / Math.max(0.1, f.netWindupT), 0.35, 1.5), fadeIn: 0.12, fadeOut: 0.25 });
      }
    } else if (!(f.netWindupT > 0)) this._netCast = false;
    // the net is in his fist until it flies, and back once he has gathered it
    // (the sim's cooldown); a cast in its wind-up still holds it
    if (this.kit.net && !this.kit.net.dropped) this.kit.net.holder.visible = !(f.netCd > 0) || f.netWindupT > 0;
  }

  _startStagger(f) {
    const s = this.set.slot;
    const why = this._pendingStagger; this._pendingStagger = null;
    const name = (why === "guard_break" && s.guard_break) || s.stagger || s.hit_heavy || s.hit_light;
    if (!name) return;
    const dur = this._dur(name) || 1;
    const want = clamp((f.staggerT || 0.45) + 0.12, 0.3, 1.2);
    const shown = Math.min(dur - 0.05, want * 1.25);
    this._start({ kind: "stagger", name, parts: "UL", rate: clamp(shown / want, 0.7, 1.5), end: shown, fadeIn: 0.08, fadeOut: 0.26 });
  }

  /** A dodge: the roll along his line of travel (_startRoll); the quick-step
   *  that matches the dodge direction only if this body has no roll clip. */
  _startDodge(f) {
    const vx = f._dodgeVX || 0, vz = f._dodgeVZ || 0;
    if (this._startRoll(f, vx, vz)) return;
    const sn = Math.sin(this.facing), cs = Math.cos(this.facing);
    const fwd = vx * sn + vz * cs, left = vx * cs - vz * sn;
    const s = this.set.slot;
    // (the sim turns a pure sideways press into a back-diagonal: its
    // `cmd.moveZ || -cos(facing)` reads a zero as "not given". The side step
    // is still the step the player asked for.)
    const slot = Math.abs(left) >= Math.abs(fwd) * 0.9 ? (left > 0 ? "step_left" : "step_right") : (fwd > 0 ? "step_in" : "step_back");
    const name = s[slot];
    if (!name) return;
    const dur = this._dur(name) || 0.6;
    const rec = _data.manifest.clips[name];
    const authored = !!(rec && rec.authored);
    // The authored steps are 0.6 s takes that land at ~0.37 s: play them so
    // the landing meets the end of the sim's dodge. A stand-in strafe loop is
    // simply played fast for the length of the dodge.
    const rate = authored ? clamp(0.4 / FEEL.dodgeDuration, 0.8, 1.5) : 1.6;
    this._start({ kind: "dodge", name, parts: "UL", rate, end: authored ? dur - 0.02 : Math.min(dur - 0.02, FEEL.dodgeDuration * rate), fadeIn: 0.07, fadeOut: 0.16 });
  }

  /**
   * THE ROLL. The clip plays from the push-off (both feet already leaving the
   * sand: a planted foot at the start dragged with the turn) to the landing —
   * the first foot back down plus ROLL.settle — over exactly the sim's dodge,
   * and the body is drawn along the clip's own travel curve (rollPlan,
   * _rollWarp), so no foot on the sand moves. His body is turned onto the line
   * of travel (shortest way; straight back goes over his shield shoulder) —
   * _rollYaw does the turning, every frame, and turns him back after.
   */
  _startRoll(f, vx, vz) {
    const name = this.set.slot.roll;
    const rec = name ? _data.manifest.clips[name] : null;
    const dur = name ? this._dur(name) : 0;
    const sp = Math.hypot(vx, vz);
    if (!rec || !dur || sp < 1e-3) return false;
    // The sim steps at 1/60 s and moves him on every step of the phase: the
    // dodge he is really carried is a whole number of steps long (0.42 s ->
    // 26 steps = 0.433 s, 3% past mob.dodgeDistance). The roll is timed to it.
    const simDur = Math.ceil(FEEL.dodgeDuration * 60 - 1e-6) / 60;
    const dist = sp * simDur;
    const plan = rollPlan(rec, dist / (this.lib.hipsScale || 1));
    if (!plan) return false;
    const land = plan.land, rate = (land - plan.s0) / simDur;
    const h = Math.atan2(vx, vz) - clipTravelYaw(rec);
    if (this._vfDrawn === undefined || this.visualFacing !== this._vfDrawn) { this._vfBase = this.visualFacing; this._vfDrawn = this.visualFacing; }
    let D = angleDelta(this._vfBase, h);
    if (Math.abs(D) > Math.PI - 0.06) D = Math.PI;        // straight back: round by his left (the shield side)
    // the feet were pinned in guard: let go of them at once, a tumble has no planted foot
    if (this._locks) for (const L of this._locks) { L.on = false; L.arc = null; L.arcPin = false; L.w = 0; }
    this._locked = false;
    // (a dodge that began on an earlier sim step of this frame starts that far in)
    const ok = this._start({ kind: "dodge", roll: true, name, parts: "UL", rate, start: plan.s0 + rate * clamp(f.phaseT || 0, 0, 0.1), end: dur - 0.02,
      fadeIn: ROLL.fadeIn, fadeOut: ROLL.getupFade, land });
    if (!ok) return false;
    // (a roll out of a roll starts from the turn the last one still had: no pop)
    const from = this._roll ? this.visualFacing - this._vfBase : 0;
    if (from && Math.abs(D - from) > Math.PI) D += D > from ? -2 * Math.PI : 2 * Math.PI;
    this._roll = { h, D, from, t: 0, out: -1, p: 0, off: from, off0: 0 };
    // the drawn travel: from where the sim had him before this dodge's first
    // step (the last sim position this body was drawn at), along the dodge
    const c = this._simCur, x0 = c.set ? c.x : this.pos.x, z0 = c.set ? c.z : this.pos.z;
    this._warpEnd();
    this._warp = { plan, dist, dx: vx / sp, dz: vz / sp, x0, z0, o: this._ovr, slot: this._ovr.slot, scale: this.lib.hipsScale || 1, off: 0, landed: false, t: 0, pin: null, hold: null };
    this._lastRoll = { land: +land.toFixed(3), start: +plan.s0.toFixed(3), rate: +rate.toFixed(3), G: +plan.G.toFixed(2), turnDeg: +(D * 180 / Math.PI).toFixed(1), dist: +dist.toFixed(2) };
    this.stats.rolls = (this.stats.rolls || 0) + 1;
    return true;
  }

  /** The sim's dodge is over: the roll has landed. The get-up plays on at its
   *  own pace under the guard coming back (overlapped, not cut), and the sand
   *  he came down on is scuffed. (No vfx.dust puff here: that effect fades its
   *  particles' COLOUR to black rather than their opacity, and a second puff
   *  read as a ring of dark soot spots at his feet — v69 proof frames.) */
  _landRoll(o) {
    this._setRate(o.slot, ROLL.getupRate);
    this._release(ROLL.getupFade);
    const dx = _bout && _bout.deps;
    if (dx && dx.sand && dx.sand.splat && this.root.parent) {
      const p = this.root.position;
      dx.sand.splat(p.x, p.z, 0.5, "scuff", 0.4);
    }
  }

  /** The yaw the roll adds to his drawn facing this frame (0 = none). In:
   *  onto the line of travel over ROLL.turnIn as he dives. Out: once the roll
   *  no longer owns the body (landed, or cut by a stagger or death), eased
   *  back to his man — faster when he swings out of it. The turn is held
   *  continuous while the sim turns his facing under it. */
  _rollYaw(dt) {
    const r = this._roll;
    if (!r) return 0;
    r.t += dt;
    let d = angleDelta(this._vfBase, r.h);
    while (d - r.D > Math.PI) d -= 2 * Math.PI;
    while (d - r.D < -Math.PI) d += 2 * Math.PI;
    r.D = d;
    const o = this._ovr;
    if (r.out < 0 && (!o || !o.roll || this.dead)) { r.out = r.t; r.off0 = r.off; }
    if (r.out < 0) {
      const u = clamp(r.t / (ROLL.turnIn[0] + ROLL.turnIn[1] * Math.abs(r.D - r.from)), 0, 1);
      r.off = r.from + (r.D - r.from) * u * u * (3 - 2 * u);
    } else {
      const dur = o && o.kind === "attack" ? ROLL.turnOutAttack : ROLL.turnOut[0] + ROLL.turnOut[1] * Math.abs(r.off0);
      r.p = Math.min(1, r.p + dt / dur);
      const e = r.p * r.p * (3 - 2 * r.p);
      r.off = r.off0 * (1 - e);
      if (r.p >= 1) { this._roll = null; return 0; }
    }
    return r.off;
  }

  /** The roll's drawn travel (rollPlan): moves the drawn body (root, already
   *  at the sim position) along the dodge line so it follows the clip's own
   *  travel curve. Only the along-the-line part is touched; a wall that stops
   *  the sim stops the drawn body with it (the gap is held to the plan's own).
   *  Whatever gap is left when the roll ends is taken out over ROLL.warpOut. */
  _rollWarp(dt) {
    const w = this._warp, rp = this.root.position;
    if (w) {
      const s = w.slot;
      if (this.dead || !s.on || s.U.timeScale <= 0) this._warpEnd();
      else if (!w.landed && w.o !== this._ovr) {
        // the sim's dodge is over (or a stagger cut it): from here the get-up
        // carries him only as far as its own travel, faded with its weight
        w.landed = true; w.tl = Math.min(s.U.time, w.plan.land); w.base = w.off;
      } else if (w.landed && Math.max(s.wL, s.wU) < 0.02) this._warpEnd();
    }
    const W = this._warp;
    if (W) {
      const s = W.slot, P = W.plan;
      const t = s.U.time + s.U.timeScale * dt;                        // the clip time drawn this frame
      if (!W.landed) {
        const tc = Math.min(P.land, t);
        const u = clamp((tc - P.s0) / (P.land - P.s0), 0, 1);
        const want = rollPlanAt(P, tc) * W.dist;                      // drawn travel from the start
        const along = (rp.x - W.x0) * W.dx + (rp.z - W.z0) * W.dz;   // the sim's
        const env = Math.abs(want - u * W.dist) + 0.15;
        W.off = clamp(want - along, -env, env);
      } else {
        // a blend of two poses whose feet each stand still: the clip's (carried
        // by its own travel, at its weight) and the guard's (at the root)
        const k = clamp((s.wL + s.wU) / 2, 0, 1);
        W.base *= Math.max(0, 1 - dt / ROLL.warpOut);
        W.off = W.base + k * Math.max(0, P.T(t) - P.T(W.tl)) * W.scale;
      }
      W.t += dt;
      rp.x += W.dx * W.off; rp.z += W.dz * W.off;
      // the push-off foot has left the sand: the body it held back catches up with the dive
      const H = W.hold;
      if (H) {
        H.k -= dt / ROLL.pushOut;
        if (H.k <= 0) W.hold = null;
        else { const e = H.k * H.k * (3 - 2 * H.k); rp.x += H.x * e; rp.z += H.z * e; }
      }
    }
    const R = this._wRest;
    if (R) {
      R.k -= dt / ROLL.warpOut;
      if (R.k <= 0) this._wRest = null;
      else { const e = R.k * R.k * (3 - 2 * R.k); rp.x += R.x * e; rp.z += R.z * e; }
    }
  }
  /**
   * THE PUSH-OFF. The dive leaves from where he stood: the foot the clip
   * still has on the sand as the roll begins stays on the spot it stood on (in
   * guard, the frame before) while the body turns onto the line of travel and
   * pitches over it — the body, not the foot, is moved. It lets go as the
   * clip lifts that foot (ROLL.pushOff), and the body then catches up with the
   * dive over ROLL.pushOut (_rollWarp). Runs after the pose and the ground
   * lift: a shift of the whole drawn body, nothing else.
   */
  _rollPushOff() {
    const W = this._warp;
    if (!W || W.landed || W.pin === false) return;
    const toes = this._toeBones || (this._toeBones = ["Left", "Right"].map((s) => this.bones.get(`mixamorig${s}ToeBase`) || this.bones.get(`mixamorig${s}Foot`)));
    if (!toes[0] || !toes[1]) { W.pin = false; return; }
    this._mw = false; this._fresh();
    const rp = this.root.position;
    if (!W.pin) {
      _sa.setFromMatrixPosition(toes[0].matrixWorld); _sb.setFromMatrixPosition(toes[1].matrixWorld);
      const i = _sa.y <= _sb.y ? 0 : 1, prev = this._toeWOK && this._toeW ? this._toeW[i] : null;
      const p = i ? _sb : _sa;
      W.pin = { i, ax: prev ? prev.x : p.x, az: prev ? prev.z : p.z, sx: 0, sz: 0 };
    }
    const pin = W.pin;
    const p = _sc.setFromMatrixPosition(toes[pin.i].matrixWorld);
    const sx = pin.ax - p.x, sz = pin.az - p.z;
    if (p.y - rp.y > ROLL.pushOff[0] || W.t > ROLL.pushOff[1] || Math.hypot(sx, sz) > ROLL.pushOff[2]) {
      W.pin = false;
      W.hold = Math.hypot(pin.sx, pin.sz) > 1e-3 ? { x: pin.sx, z: pin.sz, k: 1 } : null;
      // (this frame is drawn with the shift of the last: no jump)
      if (W.hold) { rp.x += pin.sx; rp.z += pin.sz; this._mw = false; }
      return;
    }
    pin.sx = sx; pin.sz = sz;
    rp.x += sx; rp.z += sz;
    this._mw = false;
  }

  /** The roll's drawn travel ends: its gap is handed to _wRest to be taken out. */
  _warpEnd() {
    const W = this._warp;
    if (!W) return;
    this._warp = null;
    const R = this._wRest, k = R ? R.k * R.k * (3 - 2 * R.k) : 0;
    const Hk = W.hold ? W.hold.k * W.hold.k * (3 - 2 * W.hold.k) : 0;
    const x = W.dx * W.off + (R ? R.x * k : 0) + (W.hold ? W.hold.x * Hk : 0), z = W.dz * W.off + (R ? R.z * k : 0) + (W.hold ? W.hold.z * Hk : 0);
    this._wRest = Math.hypot(x, z) > 1e-3 ? { x, z, k: 1 } : null;
  }

  /** Lowest point of the skin (a fixed sample of the whole body) relative to
   *  the model origin, as if the lift were zero — the roll puts his back,
   *  shoulders and head on the sand, not his soles. */
  _bodyRawY() {
    const lib = this.lib;
    if (!lib.bodySample) {
      const n = this.mesh.geometry.attributes.position.count, step = Math.max(1, Math.floor(n / 240));
      lib.bodySample = [];
      for (let i = 0; i < n; i += step) lib.bodySample.push(i);
    }
    if (!this._mw) this.root.updateMatrixWorld(true);
    let lo = Infinity;
    for (const i of lib.bodySample) {
      this.mesh.getVertexPosition(i, _v).applyMatrix4(this.mesh.matrixWorld);
      if (_v.y < lo) lo = _v.y;
    }
    return lo - this.root.position.y - this.model.position.y;
  }

  // -- per frame -----------------------------------------------------------------

  /**
   * @param {number} dt           seconds (already scaled by hit-stop / slow motion)
   * @param {number} groundSpeed  m/s (ceremony beats; in a fight the sim velocity is used)
   */
  update(dt, groundSpeed = 0) {
    // --- transform bookkeeping (previous / current sim state) ---------------
    const c = this._simCur;
    if (!c.set || c.x !== this.pos.x || c.z !== this.pos.z || c.f !== this.facing) {
      const p = this._simPrev;
      if (c.set) { p.x = c.x; p.z = c.z; p.f = c.f; } else { p.x = this.pos.x; p.z = this.pos.z; p.f = this.facing; }
      c.x = this.pos.x; c.z = this.pos.z; c.f = this.facing; c.set = true;
    }

    // --- velocity in his own frame ------------------------------------------
    let vx, vz;
    if (this._simFrame && !this.dead) { vx = this._vx; vz = this._vz; }
    else {
      // ceremony: the bout view moves him itself; measure what he covers
      vx = 0; vz = 0;
      if (this._lastPos && dt > 1e-4 && this._ext === "walk") {
        vx = (this.pos.x - this._lastPos.x) / dt; vz = (this.pos.z - this._lastPos.z) / dt;
        const sp = Math.hypot(vx, vz);
        if (sp > 6) { vx *= 6 / sp; vz *= 6 / sp; }
      }
      if (this._mode === "ext") this._blocking = false;
    }
    this._lastPos = this._lastPos || new THREE.Vector3();
    this._lastPos.copy(this.pos);

    // The drawn facing = the eased sim facing + the roll's turn onto its line
    // of travel. (A facing set from outside — a spawn, a placement — is taken
    // as it is.) The turn-in-place steps read the eased facing alone: a roll
    // turning him is not him turning on the spot.
    if (this._vfDrawn === undefined || this.visualFacing !== this._vfDrawn) { this._vfBase = this.visualFacing; this._roll = null; }
    const prevVF = this._vfBase;
    this._vfBase = dampAngle(this._vfBase, this.facing, 12, dt);
    if (dt > 1e-4) this._yawRate += ((this._vfBase - prevVF) / dt - this._yawRate) * Math.min(1, dt * 10);
    this.visualFacing = this._vfBase + this._rollYaw(dt);
    this._vfDrawn = this.visualFacing;

    if (this.dead) { vx = 0; vz = 0; }
    const sn = Math.sin(this.visualFacing), cs = Math.cos(this.visualFacing);
    const vf = vx * sn + vz * cs, vl = vx * cs - vz * sn;

    // --- root: where the sim says he is (set before the pose is solved, so
    // the foot lock below plants feet against THIS frame's ground position)
    const ra = this.renderAlpha;
    if (ra >= 1) this.root.position.copy(this.pos);
    else {
      const p = this._simPrev;
      this.root.position.set(p.x + (this.pos.x - p.x) * ra, this.pos.y, p.z + (this.pos.z - p.z) * ra);
    }
    if (this._warp || this._wRest) this._rollWarp(dt);
    this.root.rotation.y = this.visualFacing;
    this._foeNow = this.dead || this._mode !== "sim" ? null : this._foe();
    this._separate(dt);

    this._victory(dt);
    this._stepOverride(dt);
    this._targets(dt, vf, vl);
    this._stepWeights(dt);
    this._apply();
    this.mixer.update(dt);
    this._restorePose();
    this._mw = false;

    // --- after the clips: fists, lean, jolt, the second hand -------------------
    this._closeFists();
    if (!this.dead) {
      if (this._pin) this._armPin(dt);
      this._post(dt);
      if (this.shieldRest || this._srW) this._shieldAtSide(dt);
      if (this.bladeRest || this._brW) this._bladeAtSide(dt);
      if (this.lookAt || this._lkW) this._lookAtLens(dt);
      if (this._twoHand && this.cls === "trident_net") this._polearmGuard(dt);
      // (the spear keeps its spearman's line with the front hand on it too;
      // the trident has its own guard above)
      if (this.kit.weapon && this.kit.weapon.long && this.cls !== "trident_net") this._spearAim(dt);
    }
    this._mw = false;
    this._footLock(dt);
    // where his feet stand this frame (ground plane), for a push-off next frame
    // (only when the world matrices are already fresh: no extra pass)
    if (this._mw && !this._warp) {
      const tb = this._toeBones || (this._toeBones = ["Left", "Right"].map((s) => this.bones.get(`mixamorig${s}ToeBase`) || this.bones.get(`mixamorig${s}Foot`)));
      if (tb[0] && tb[1]) {
        const tw = this._toeW || (this._toeW = [new THREE.Vector3(), new THREE.Vector3()]);
        tw[0].setFromMatrixPosition(tb[0].matrixWorld); tw[1].setFromMatrixPosition(tb[1].matrixWorld);
        this._toeWOK = true;
      }
    } else if (!this._warp) this._toeWOK = false;
    if (!this.dead) {
      this._aimLow(dt);
      this._bladeClear(dt);
      this._bladeStop(dt);
      this._contact(dt);
      if (!this._roll) this._kitGround(dt);      // (rolling: after the ground lift, below)
    }
    // (the showcase spearman with a shield carries it at his side: his left
    // fist is not on the shaft, or the board rides up over his face)
    if (this._twoHand && !(this.shieldRest && this.kit.shield && this._mode !== "sim")) this._secondHand(dt);
    if (this.kit.net) this._netHang();
    this._netDrape(dt);
    if (this._helmFall) this._helmetOff(dt);
    if (this._kitDrop) this._kitFall(dt);

    // --- ground lift ------------------------------------------------------------
    if (this.dead && this._ovr && this._ovr.kind === "death") {
      const u = clamp(this._ovr.slot.U.time / Math.max(0.2, this._ovr.slot.dur), 0, 1);
      const k = clamp((u - 0.15) / 0.6, 0, 1), e = k * k * (3 - 2 * k);
      this._lift = this._liftFrom + (this._liftTo - this._liftFrom) * e;
    } else if (!this.dead) {
      // THE SOLES STAY ON THE SAND. X Bot joint angles on a body with another
      // thigh:shin ratio put a planted sole a centimetre or two under the
      // ground, a deep lunge or a landing far more. Measure the lowest sole
      // vertex of this very pose and raise the body by exactly that: up fast,
      // down gently, never pulling a jump back to the ground.
      let need = clamp(-this._soleRawY(), 0, 0.3);
      // IN A ROLL his back, shoulders and head are on the sand, not his
      // soles: no part of the body goes under it (bodies whose proportions
      // differ from the X Bot's put a shoulder blade 10 cm into the ground),
      // and none hangs over it either — the lift follows the lowest point of
      // the whole body both ways, fast (a gentle way down floated him 10-17 cm
      // over the sand through the tumble: v69 proof).
      const rolling = !!(this._roll || (this._ovr && this._ovr.roll));
      if (rolling) {
        const body = -this._bodyRawY(), board = this._shNeed > 0 ? Math.min(this._shNeed + this._lift, ROLL.shieldLiftMax) : 0;
        need = Math.max(need, clamp(Math.max(body, board), 0, ROLL.bodyLiftMax));
      }
      // (rolling and needing more: met at once — at 40/s a toe still sat 3-4 cm
      // in the sand for the first frames of the dive, v69)
      this._lift += (need - this._lift) * (rolling && need > this._lift ? 1 : Math.min(1, dt * (need > this._lift || rolling ? 40 : 12)));
    }
    this.model.position.y = this._lift;
    if (this._warp && !this.dead) this._rollPushOff();
    // (a rolling man's lift moves every frame: his weapon and board are kept
    // out of the sand where they are really drawn, after it)
    if (!this.dead && this._roll) { this._mw = false; this._fresh(); this._kitGround(dt); }

    // --- what the others read next frame: where his hips really are, and how
    // far in front of him his guard stands ---------------------------------
    if (!this.dead) {
      const hb = this.bones.get("mixamorigHips");
      if (hb) {
        hb.updateWorldMatrix(true, false);
        const hw = this._hipsW || (this._hipsW = new THREE.Vector3());
        hw.setFromMatrixPosition(hb.matrixWorld);
        const hr = this._hipRel || (this._hipRel = new THREE.Vector3());
        hr.set(hw.x - this.root.position.x - this._sepX, 0, hw.z - this.root.position.z - this._sepZ);
        const cb = this.bones.get("mixamorigSpine2");
        if (cb) {
          const cr = this._chestRel || (this._chestRel = new THREE.Vector3());
          cr.setFromMatrixPosition(cb.matrixWorld);
          cr.set(cr.x - this.root.position.x - this._sepX, 0, cr.z - this.root.position.z - this._sepZ);
        }
      }
      const gk = this.kit.shield ? this.kit.shield.holder : (this.kit.weapon ? this.kit.weapon.holder : null);
      if (gk) {
        gk.updateWorldMatrix(true, false);
        _sa.setFromMatrixPosition(gk.matrixWorld);
        const fs = Math.sin(this.facing), fc = Math.cos(this.facing);
        this._guardDepth = clamp((_sa.x - this.pos.x) * fs + (_sa.z - this.pos.z) * fc + (this.kit.shield ? 0.07 : 0.04), 0.22, 0.6);
      }
    }

    // probe: how close this frame came to the bind (T) pose — every frame
    // (twelve quaternion angles), so a single popped frame cannot hide
    const bd = this.poseDistToBind();
    if (bd < this.stats.minBindDist) this.stats.minBindDist = bd;
    this._simFrame = false;
    this._mw = false;
    this._snapPose();
  }

  /** World matrices of the whole body, once per frame (root included: its
   *  position is this frame's sim position). Every layer after the clips
   *  reads bones in the world; each leaves the bones it turned up to date. */
  _fresh() {
    if (this._mw) return;
    this.root.updateMatrixWorld(true);
    this._mw = true;
  }

  /**
   * THE LAYERS START FROM THE CLIPS EVERY FRAME. three's mixer writes a bone
   * only when the blended value CHANGED since the frame before; on a pose
   * that holds still (an authored guard, a swing held on a shield, a clamped
   * last frame) it writes nothing, and everything the layers below did to the
   * bone last frame is still on it — a turn of the wrist would be added again
   * every frame (measured: the netman's raised shaft wound round to 68 deg and
   * past the vertical). So: a bone found exactly as the layers left it was
   * not written by the mixer, and is put back to what the clips last gave it.
   */
  _restorePose() {
    const L = this._boneList, pre = this._preQ, post = this._postQ, ok = this._snapOK;
    for (let i = 0, j = 0; i < L.length; i++, j += 4) {
      const q = L[i].quaternion;
      if (ok && q.x === post[j] && q.y === post[j + 1] && q.z === post[j + 2] && q.w === post[j + 3]) q.set(pre[j], pre[j + 1], pre[j + 2], pre[j + 3]);
      else { pre[j] = q.x; pre[j + 1] = q.y; pre[j + 2] = q.z; pre[j + 3] = q.w; }
    }
  }
  _snapPose() {
    const L = this._boneList, post = this._postQ;
    for (let i = 0, j = 0; i < L.length; i++, j += 4) { const q = L[i].quaternion; post[j] = q.x; post[j + 1] = q.y; post[j + 2] = q.z; post[j + 3] = q.w; }
    this._snapOK = true;
  }

  /** The victory: a battle cry once the killing blow has played out, then he
   *  stands easy; a chest thump a few seconds later. */
  _victory(dt) {
    if (!this._triumph || this.dead) return;
    const s = this.set.slot;
    if (this._ovr && this._ovr.kind === "attack") return;      // (the bout view already waits; belt and braces)
    this._victoryT += dt;
    if (this._victoryStep === 0) {
      this._victoryStep = 1; this._victoryT = 0;
      if (s.taunt) this._start({ kind: "victory", name: s.taunt, parts: "UL", rate: 1, fadeIn: 0.35, fadeOut: 0.5 });
    } else if (this._victoryStep === 1 && !this._ovr && this._victoryT > 5.5) {
      this._victoryStep = 2;
      if (s.salute && s.salute !== s.taunt) this._start({ kind: "victory", name: s.salute, parts: "UL", rate: 1, fadeIn: 0.4, fadeOut: 0.5 });
    }
  }

  _stepOverride(dt) {
    const o = this._ovr;
    if (!o) return;
    o.t += dt;
    const s = o.slot, t = s.U.time;
    if (o.kind === "attack") {
      if (o.rebound > 0) {
        o.rebound -= dt;
        if (o.rebound <= 0) { o.struck = true; this._release(0.3); return; }
      } else if (!o.struck && t >= o.dmgT) {
        o.struck = true;
        this._setRate(s, o.recRate);
      }
    }
    if (o.hold) return;
    if (t >= o.end - 1e-3 || (s.U.timeScale < 0 && t <= 0.01)) this._release();
  }

  /** Target weights for this frame: the override if there is one, else the base. */
  _targets(dt, vf, vl) {
    for (const s of this._slots.values()) if (s) { s.tU = 0; s.tL = 0; }
    const o = this._ovr;
    const needU = !o, needL = !o || o.parts === "U";
    if (o) { o.slot.tU = 1; if (o.parts !== "U") o.slot.tL = 1; }
    if (!needU && !needL) { this._twistT = 0; return; }

    const slot = this.set.slot;
    const sp = Math.hypot(vf, vl);
    // moving weight: tiny speeds (separation nudges) do not start a step
    const mTarget = clamp((sp - 0.12) / 0.33, 0, 1);
    this._moveW += (mTarget - this._moveW) * Math.min(1, dt * 12);
    const m = this._moveW;
    // walk ring / run ring, with hysteresis
    if (!this._runOn && sp > 2.7) this._runOn = true; else if (this._runOn && sp < 2.1) this._runOn = false;
    this._runW += ((this._runOn ? 1 : 0) - this._runW) * Math.min(1, dt * 7);

    const base = new Map();       // slot object -> weight (legs)
    const runClips = new Set();
    const add = (name, w, loop = true) => {
      if (w <= 1e-4 || !name) return null;
      const s = this._slot(name);
      if (!s) return null;
      if (!s.on || s.once) { for (const a of [s.U, s.L]) { a.stop(); a.reset(); } this._arm(s, loop); }
      base.set(s, (base.get(s) || 0) + w);
      return s;
    };

    // idle / turn-in-place
    const guarding = this._blocking && slot.guard_hold;
    const ic = this._mode !== "sim" && this.idleClip && this._slot(this.idleClip.name) ? this.idleClip : null;
    const idleName = guarding ? slot.guard_hold
      : (this._mode === "sim" ? (this._engaged ? slot.guard_idle : (slot.idle || slot.guard_idle)) : (ic ? ic.name : (slot.idle || slot.guard_idle)));
    let turnW = 0, turn = null;
    const yr = this._yawRate;
    if (m < 0.6 && Math.abs(yr) > 0.5 && !this.dead) {
      turn = this._turn[yr > 0 ? "turn_left" : "turn_right"];
      if (turn) turnW = clamp((Math.abs(yr) - 0.5) / 1.2, 0, 1);
    }
    const idleSlot = add(idleName, (1 - m) * (1 - turnW));
    if (ic && idleSlot && idleName === ic.name && ic.to > ic.from) {
      // the showcase's held stance: a short window of the clip, played to and
      // fro with eased turns (the breath and the weight, never the look round)
      ic.t = (ic.t || 0) + dt;
      const span = ic.to - ic.from, u = (ic.t / (span / (ic.rate || 1))) % 2, k = u < 1 ? u : 2 - u;
      this._setRate(idleSlot, 0); this._setTime(idleSlot, ic.from + k * k * (3 - 2 * k) * span);
    }
    if (turn && turnW > 0) {
      const ts = add(turn.name, (1 - m) * turnW);
      if (ts) {
        // Step round at the rate he is really turning, so the feet walk the
        // turn instead of pivoting on the sand.
        this._turnPhase = (this._turnPhase + dt * clamp(Math.abs(yr) / turn.rad, 0.5 / turn.dur, 1.8 / turn.dur)) % 1;
        this._setRate(ts, 0); this._setTime(ts, this._turnPhase * turn.dur);
      }
    }
    // locomotion: ONE direction clip (walk / back-step / strafe), the rings
    // (stance, run) blended by speed. A diagonal is NOT a blend of a walk and
    // a strafe — measured, that slid the planted foot 0.25-0.57 m a step —
    // it is the nearest clip with the pelvis turned up to 45 deg toward the
    // way he is really going and the chest turned back to face the enemy
    // (_post), so the legs walk the true line and the feet stay planted.
    const loco = [];
    let twist = 0;
    if (m > 1e-3 && sp > 1e-3) {
      const ang = Math.atan2(vl, vf);                    // 0 = forward, + = to his left
      if (!this._dir || Math.abs(angleDelta(DIR_ANG[this._dir], ang)) > 0.96) {
        this._dir = Math.abs(ang) <= Math.PI / 4 ? "fwd" : Math.abs(ang) >= 3 * Math.PI / 4 ? "back" : ang > 0 ? "left" : "right";
      }
      twist = clamp(angleDelta(DIR_ANG[this._dir], ang), -0.96, 0.96) * m;
      for (let r = 0; r < 2; r++) {
        const rw = r === 0 ? 1 - this._runW : this._runW;
        if (rw <= 1e-3) continue;
        const e = this._ring[r][this._dir] || this._ring[0][this._dir] || this._ring[0].fwd;
        if (!e) continue;
        const s = add(e.name, m * rw);
        if (s) { loco.push({ e, s, w: m * rw }); if (r === 1) runClips.add(s); }
      }
    }
    this._twistT = needL ? twist : 0;
    this._advanceLoco(dt, sp, loco);

    let sum = 0;
    for (const w of base.values()) sum += w;
    if (sum <= 1e-5) { const s = this._slot(idleName); if (s) { if (!s.on) this._arm(s, true); base.set(s, 1); sum = 1; } }
    const upper = !guarding && slot.upper_walk ? this._slot(slot.upper_walk) : null;
    let upW = 0;
    for (const [s, w] of base) {
      if (needL) s.tL = w / sum;
      if (needU && !guarding) { if (upper && !runClips.has(s) && s !== upper) upW += w / sum; else s.tU = w / sum; }
    }
    if (needU && upper && upW > 0) {
      if (!upper.on || upper.once) { for (const a of [upper.U, upper.L]) { a.stop(); a.reset(); } this._arm(upper, true); }
      upper.tU += upW;
    }
    if (needU && guarding) {
      const g = this._slot(slot.guard_hold);
      if (g) { if (!g.on || g.once) { for (const a of [g.U, g.L]) { a.stop(); a.reset(); } this._arm(g, true); } g.tU = 1; }
    }
    if (!o) this.currentName = guarding ? "guard_hold" : (m > 0.5 ? (this._runW > 0.5 ? "run" : "walk") : (idleName === slot.guard_idle ? "guard_idle" : "idle"));
  }

  /** One shared cycle phase for every locomotion clip in the blend: each plays
   *  at the rate that matches the ground he covers, and all of them put the
   *  left foot down at the same phase, so a blend of two walks is still a walk. */
  _advanceLoco(dt, sp, loco) {
    if (!loco || !loco.length) return;
    let wsum = 0, rate = 0, play = 0;
    for (const { e, w } of loco) { const r = clamp(sp / e.nat, LOCO_RATE[0], LOCO_RATE[1]); wsum += w; rate += w * r / e.dur; play += w * r; }
    if (wsum <= 0) return;
    this._locoPlay = play / wsum;
    this._phase = (this._phase + dt * rate / wsum) % 1;
    for (const { e, s } of loco) {
      this._setRate(s, 0);
      this._setTime(s, ((this._phase + e.ph0) % 1) * e.dur);
    }
    this._locoRate = rate / wsum;
  }

  _stepWeights(dt) {
    this._fadeUT -= dt; this._fadeLT -= dt;
    if (this._fadeUT <= 0) this._fadeU = DEF_FADE;
    if (this._fadeLT <= 0) this._fadeL = DEF_FADE;
    const ku = this._fadeU > 1e-4 ? dt / this._fadeU : 1, kl = this._fadeL > 1e-4 ? dt / this._fadeL : 1;
    let su = 0, sl = 0;
    for (const s of this._slots.values()) {
      if (!s) continue;
      s.wU += clamp(s.tU - s.wU, -ku, ku);
      s.wL += clamp(s.tL - s.wL, -kl, kl);
      su += s.wU; sl += s.wL;
    }
    // A body half must never be left with no clip at all (that is the T-pose).
    if (su < 1e-4 || sl < 1e-4) for (const s of this._slots.values()) { if (!s) continue; if (su < 1e-4) s.wU = s.tU; if (sl < 1e-4) s.wL = s.tL; }
  }

  /** Fingers closed on whatever the rig has (five chains, thumb + index, or index only). */
  _closeFists() {
    for (let i = 0; i < this._fist.length; i++) this._fist[i].b.quaternion.copy(this._fist[i].q);
  }

  /** Layers on top of the clips: the diagonal-step pelvis turn, the gassed
   *  lean and the jolt of a blow. */
  _post(dt) {
    const spine = this.bones.get("mixamorigSpine1") || this.bones.get("mixamorigSpine");
    if (!spine) return;
    this._twist += ((this._twistT || 0) - this._twist) * Math.min(1, dt * 9);
    if (Math.abs(this._twist) > 0.004) {
      const hips = this.bones.get("mixamorigHips");
      this._rotWorld(hips, _UP, this._twist);
      for (const [n, k] of TWIST_BACK) { const b = this.bones.get(n); if (b) this._rotWorld(b, _UP, -this._twist * k); }
    }
    this._lean += ((this._gassed && this._mode === "sim" && !this._roll ? 0.12 : 0) - this._lean) * Math.min(1, dt * 2.5);
    let did = false;
    if (this._lean > 0.004) {
      const breathe = Math.sin(performance.now() * 0.005) * 0.025 * (this._lean / 0.12);
      _v.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing));       // his left; pitching about it leans forward
      this._rotWorld(spine, _v, this._lean + breathe);
      did = true;
    }
    const ao = this._ovr;
    if (ao && ao.kind === "attack" && ao.aim) {
      // 0 at the start of the lead-in, 1 on the damage frame
      const t = ao.slot.U.time;
      const u = clamp((t - ao.t0) / Math.max(0.05, ao.dmgT - ao.t0), 0, 1);
      const after = clamp((t - ao.dmgT) / 0.3, 0, 1);
      const yaw = ao.aim.yaw * Math.sin(Math.PI * Math.pow(u, 0.7));
      const pitch = ao.aim.pitch * (u * u * (3 - 2 * u)) * (1 - after);
      if (Math.abs(yaw) > 0.003) this._rotWorld(spine, _UP, yaw);
      if (Math.abs(pitch) > 0.003) {
        _v.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing));
        this._rotWorld(spine, _v, pitch);
      }
      did = true;
    }
    const j = this._jolt;
    if (j) {
      j.t += dt;
      const a = j.amp * Math.exp(-j.t / 0.085) * Math.min(1, j.t / 0.025);
      if (j.t > 0.5) this._jolt = null;
      else if (a > 0.002) {
        _v.set(j.ax, 0, j.az);
        this._rotWorld(spine, _v, a);
        const head = this.bones.get("mixamorigNeck");
        if (head) this._rotWorld(head, _v, a * 0.6);
        did = true;
      }
    }
    return did;
  }

  /**
   * NEVER DRAWN INSIDE ANOTHER MAN. The sim keeps two fighters' centres 1.1-
   * 1.3 m apart, but a clip leans the hips well ahead of the sim position (a
   * lunge, a thrust): measured, two pelvises came within 0.77 m and the bodies
   * merged. Each man is drawn pushed back from the other by half of what is
   * missing to SEP_FOE, by the place his hips had in the last frame. A swing's
   * planted feet stay where they are (the foot lock): only the body gives.
   */
  _separate(dt) {
    if (!this.dead) {          // (a corpse lies where it fell)
      let ox = 0, oz = 0;
      const hr = this._hipRel;
      if (hr && this._mode === "sim") {
        const px = this.root.position.x + hr.x, pz = this.root.position.z + hr.z;
        for (const b of _LIVE) {
          if (b === this || b.dead || !b._hipRel || b.root.parent !== this.root.parent) continue;
          const foe = !this.fighter || !b.fighter || b.fighter.team !== this.fighter.team;
          const min = foe ? SEP_FOE : SEP_ALLY;
          let dx = px - (b.root.position.x + b._hipRel.x), dz = pz - (b.root.position.z + b._hipRel.z);
          let d = Math.hypot(dx, dz);
          // (two men doubled over toward each other: their chests and heads
          // meet long before their hips do)
          const cr = this._chestRel, br = b._chestRel;
          if (cr && br) {
            const cd = Math.hypot(this.root.position.x + cr.x - b.root.position.x - br.x, this.root.position.z + cr.z - b.root.position.z - br.z) + 0.3;
            if (cd < d) d = Math.max(0.05, cd);
          }
          if (d >= min) continue;
          if (d < 1e-3) { dx = -Math.sin(this.facing); dz = -Math.cos(this.facing); d = 1; }
          const push = (min - d) * 0.5;
          ox += dx / d * push; oz += dz / d * push;
        }
        const l = Math.hypot(ox, oz);
        if (l > SEP_MAX) { ox *= SEP_MAX / l; oz *= SEP_MAX / l; }
      }
      const k = Math.min(1, dt * 10);
      this._sepX += (ox - this._sepX) * k; this._sepZ += (oz - this._sepZ) * k;
    }
    const sn = Math.sin(this.visualFacing), cs = Math.cos(this.visualFacing);
    this.model.position.x = this._sepX * cs - this._sepZ * sn;
    this.model.position.z = this._sepX * sn + this._sepZ * cs;
  }

  /**
   * THE POLEARM STAYS LEVELLED. A hit reaction or a stagger is a great-sword
   * or an empty-handed take: its arms, with a trident in the fist, drive the
   * prongs into the sand or stand the shaft on end. While such a clip owns the
   * upper body both arms are held in the polearm guard relative to the chest —
   * the chest, the head and the legs still take the blow.
   */
  _armPin(dt) {
    const o = this._ovr;
    const want = o && (o.kind === "hit" || o.kind === "stagger" || o.kind === "blockhit" || o.kind === "raise" || o.kind === "lower") ? 1 : 0;
    this._pinW += (want - this._pinW) * Math.min(1, dt * 14);
    if (this._pinW < 0.01) return;
    for (let i = 0; i < this._pin.length; i++) this._pin[i].b.quaternion.slerp(this._pin[i].q, this._pinW);
  }

  /**
   * THE NETMAN'S GUARD: the shaft comes up across his body, point high to his
   * left, the rear hand at his hip. Made here from his levelled guard (the
   * forearm and the wrist turn; the front hand follows the shaft by IK) until
   * an authored polearm block exists.
   */
  _polearmGuard(dt) {
    this._pgW += ((this._blocking ? 1 : 0) - this._pgW) * Math.min(1, dt * 11);
    const w = this._pgW;
    if (w < 0.01) return;
    const fore = this.bones.get("mixamorigRightForeArm"), hand = this.bones.get("mixamorigRightHand");
    if (!fore || !hand) return;
    _v.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing));      // his left
    this._rotWorld(fore, _v, -0.16 * w);
    this._rotWorld(hand, _v, -0.22 * w);
    this._rotWorld(hand, _UP, 0.5 * w);
  }

  /**
   * A SPEAR POINTS AT THE MAN. The one-handed spear rides sword-and-shield
   * takes, whose wrist is a swordsman's: upright in guard, laid back and
   * rolled over through a thrust. With two metres of ash in the fist that
   * whirled the spear through three quarters of a circle on every blow,
   * point at the sky, then behind him, then into the sand (bench strip,
   * 2026-11-30). In a fight the wrist is turned so the shaft keeps a spearman's
   * line: point up and forward in guard, levelled at the enemy's chest from
   * the wind-up through the thrust. The authored overhand thrust carries its
   * own spear line and is left alone.
   * HOOK: authored spear guard / spear thrust clips make this layer unnecessary.
   */
  _spearAim(dt) {
    const k = this.kit.weapon, o = this._ovr;
    // (a roll carries the spear with the fist it tumbles in: levelled at the
    // man through a tumble, the wrist would turn the shaft through his body)
    const own = o && (o.kind === "death" || o.kind === "victory" || o.kind === "salute" || o.roll || (o.kind === "attack" && o.name === "thrust_spear_overhand"));
    const want = this._mode === "sim" && !own ? 1 : 0;
    this._spW = (this._spW || 0) + (want - (this._spW || 0)) * Math.min(1, dt * 9);
    if (this._spW < 0.01) return;
    this._mw = false; this._fresh();
    const G = _sa.setFromMatrixPosition(k.holder.matrixWorld);
    const d = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const vf = this.visualFacing, sn = Math.sin(vf), cs = Math.cos(vf);
    // guard line: forward and up
    const gp = 0.42;
    const dir = _sc.set(sn * Math.cos(gp), Math.sin(gp), cs * Math.cos(gp));
    if (o && o.kind === "attack") {
      const t = o.slot.U.time;
      const u = clamp((t - o.t0) / Math.max(0.05, o.dmgT - o.t0), 0, 1), after = clamp((t - o.dmgT - 0.12) / 0.3, 0, 1);
      const a = clamp(u * 1.8, 0, 1), lvl = a * a * (3 - 2 * a) * (1 - after);
      const foe = this._foeNow;
      const aim = _sd;
      if (foe) aim.set(foe.f.x, this.root.position.y + (foe.f.isBeast ? 0.45 : 1.2), foe.f.z).sub(G);
      else aim.set(sn, -0.05, cs);
      if (aim.lengthSq() > 0.04) { aim.normalize(); dir.lerp(aim, lvl).normalize(); }
    } else if (this._blocking) {
      dir.set(sn * Math.cos(0.75), Math.sin(0.75), cs * Math.cos(0.75));     // behind the shield the point is raised
    }
    _sq.setFromUnitVectors(d, dir);
    rotBoneWorld(k.hand, _kq.copy(_IDQ).slerp(_sq, this._spW));
  }

  /**
   * AT AN ANIMAL THE POINT GOES DOWN. The cuts and thrusts were captured
   * against a standing man: at a cat that stands knee-high they pass over its
   * back. Through the last of the wind-up the wrist turns the blade onto the
   * animal's body (with the forward lean from _aimFor), and lets go after.
   */
  _aimLow(dt) {
    const o = this._ovr, k = this.kit.weapon, foe = this._foeNow;
    if (!o || o.kind !== "attack" || !k || !foe || !foe.f.isBeast || o.rebound > 0) return;
    // only at an animal in front of him and not under his feet (a wrist cannot aim behind his back)
    if (foe.d < 0.55 || Math.abs(angleDelta(this.facing, Math.atan2(foe.f.x - this.pos.x, foe.f.z - this.pos.z))) > 0.9) return;
    const t = o.slot.U.time;
    const u = clamp((t - o.t0) / Math.max(0.05, o.dmgT - o.t0), 0, 1), after = clamp((t - o.dmgT) / 0.25, 0, 1);
    const w = u * u * (3 - 2 * u) * (1 - after);
    if (w < 0.02) return;
    this._fresh();
    const h = foe.actor && foe.actor.height ? clamp(foe.actor.height * 0.5, 0.25, 0.7) : 0.4;
    const ty = this.root.position.y + h;
    // 1. THE ARM GOES DOWN. A wrist alone cannot carry a blade cut at chest
    // height down to an animal's back: the fist is brought down (the forearm
    // and shoulder give, two-bone IK, the hand keeps its attitude) by what the
    // middle of the blade stands above the animal, up to 0.55 m.
    const len = Math.max(0.3, k.tip.position.length());
    let G = _sa.setFromMatrixPosition(k.holder.matrixWorld);
    let d = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const midY = G.y + d.y * len * 0.6;
    const drop = clamp(midY - ty, 0, 0.55) * w;
    if (drop > 0.01) {
      const up = this.bones.get("mixamorigRightArm"), fo = this.bones.get("mixamorigRightForeArm"), ha = this.bones.get("mixamorigRightHand");
      if (up && fo && ha) {
        _se.setFromMatrixPosition(ha.matrixWorld);
        _se.y -= drop;
        // (and a little toward the animal, so the arm reaches, not folds)
        const ax = foe.f.x - this.root.position.x, az = foe.f.z - this.root.position.z, al = Math.hypot(ax, az) || 1;
        _se.x += ax / al * drop * 0.35; _se.z += az / al * drop * 0.35;
        ikArm(up, fo, ha, _se);
        G = _sa.setFromMatrixPosition(k.holder.matrixWorld);
        d = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
      }
    }
    // 2. THE BLADE POINTS AT HIM: the wrist turns it onto the animal's body.
    const want = _sc.set(foe.f.x, ty, foe.f.z).sub(G);
    if (want.lengthSq() < 0.01) return;
    want.normalize();
    _sq.setFromUnitVectors(d, want);
    const ang = 2 * Math.acos(clamp(Math.abs(_sq.w), -1, 1));
    const lim = Math.min(1, 1.0 / Math.max(1e-3, ang));           // never more than a radian of wrist
    rotBoneWorld(k.hand, _kq.copy(_IDQ).slerp(_sq, w * lim));
    // measured on the damage frame: where the blade passes against the animal
    if (!o.lowNoted && t >= o.dmgT) {
      o.lowNoted = true;
      k.holder.updateWorldMatrix(true, false);
      const g2 = _sa.setFromMatrixPosition(k.holder.matrixWorld), d2 = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
      const tipW = _sc.copy(k.tip.position).applyMatrix4(k.holder.matrixWorld);
      const rec = { clip: o.name, dist: +foe.d.toFixed(2), animalH: +(foe.actor && foe.actor.height || 0).toFixed(2), targetY: +h.toFixed(2),
        midY: +(g2.y + d2.y * len * 0.6 - this.root.position.y).toFixed(2), tipY: +(tipW.y - this.root.position.y).toFixed(2), fistY: +(g2.y - this.root.position.y).toFixed(2), drop: +drop.toFixed(2) };
      const L = this.stats.lowAim || (this.stats.lowAim = []);
      L.push(rec); if (L.length > 16) L.shift();
    }
  }

  /**
   * HIS OWN BLADE STAYS OUT OF HIS OWN HEAD (and off his own shield). The
   * salute and the victory are empty-handed takes — a fist thumping the chest,
   * arms thrown wide — and with a sword in that fist the blade ran through his
   * jaw and skull in every bout. Whatever clip is playing, the wrist is turned
   * by the smallest angle that carries the blade clear of his head, and (out
   * of a swing) clear of the board on his other arm. Eased, so it never snaps.
   */
  _bladeClear(dt) {
    const k = this.kit.weapon;
    if (!k || this._twoHand || k.long) return;
    this._fresh();
    const o = this._ovr;
    const G = _sa.setFromMatrixPosition(k.holder.matrixWorld);
    const d = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const len = k.tip.position.y;
    let ang = 0;
    const axis = _sd;
    const sphere = (C, R) => {
      const c = _sc.copy(C).sub(G), cl = c.length(), proj = c.dot(d);
      if (proj < -R || proj > len + R) return;
      const along = Math.min(Math.max(proj, 0), len);
      const q = Math.sqrt(Math.max(0, cl * cl - 2 * along * proj + along * along));   // blade (segment) to centre
      if (q >= R) return;
      const cur = Math.acos(clamp(proj / Math.max(1e-4, cl), -1, 1));
      const need = cl > R * 1.02 ? Math.asin(R / cl) : 1.2;
      const a = Math.min(1.2, need - cur);
      if (a <= ang) return;
      ang = a;
      axis.crossVectors(c, d);
      // (blade aimed straight at it: tip it forward, away from the face)
      if (axis.lengthSq() < 1e-6) axis.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing)); else axis.normalize();
    };
    const head = this.bones.get("mixamorigHead");
    if (head) { _se.setFromMatrixPosition(head.matrixWorld); _se.y += 0.09; sphere(_se, this.kit.helmet && !this._loose ? 0.2 : 0.165); }
    const neck = this.bones.get("mixamorigNeck");
    if (neck) { _se.setFromMatrixPosition(neck.matrixWorld); sphere(_se, 0.1); }
    const sh = this.kit.shield;
    if (sh && !(o && (o.kind === "attack" || o.kind === "parry"))) {
      const m = sh.holder.matrixWorld;
      for (const s of sh.spheres) { _se.set(s[0], s[1], s[2]).applyMatrix4(m); sphere(_se, s[3]); }
    }
    if (ang > 0.004) _sq.setFromAxisAngle(axis, ang); else _sq.identity();
    this._bcQ.slerp(_sq, Math.min(1, dt * 16));
    if (this._bcQ.angleTo(_IDQ) > 0.006) rotBoneWorld(k.hand, _kq.copy(this._bcQ));
    // the second sword of a two-sword man: the same, for his head
    const k2 = this.kit.offhand;
    if (k2 && k2.tip) {
      G.setFromMatrixPosition(k2.holder.matrixWorld);
      d.setFromMatrixColumn(k2.holder.matrixWorld, 1).normalize();
      ang = 0;
      const len2 = k2.tip.position.y;
      if (head) {
        _se.setFromMatrixPosition(head.matrixWorld); _se.y += 0.09;
        const R = this.kit.helmet && !this._loose ? 0.2 : 0.165;
        const c = _sc.copy(_se).sub(G), cl = c.length(), proj = c.dot(d);
        if (proj > -R && proj < len2 + R) {
          const along = Math.min(Math.max(proj, 0), len2);
          const q = Math.sqrt(Math.max(0, cl * cl - 2 * along * proj + along * along));
          if (q < R) {
            ang = Math.min(1.2, (cl > R * 1.02 ? Math.asin(R / cl) : 1.2) - Math.acos(clamp(proj / Math.max(1e-4, cl), -1, 1)));
            axis.crossVectors(c, d);
            if (axis.lengthSq() < 1e-6) axis.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing)); else axis.normalize();
          }
        }
      }
      if (ang > 0.004) _sq.setFromAxisAngle(axis, ang); else _sq.identity();
      this._bcQ2.slerp(_sq, Math.min(1, dt * 16));
      if (this._bcQ2.angleTo(_IDQ) > 0.006) rotBoneWorld(k2.hand, _kq.copy(this._bcQ2));
    }
  }

  /**
   * THE BLADE STOPS ON HIS GUARD. A blow the sim is about to rule blocked (he
   * is guarding, facing it, and his shield covers the line / his blade matches
   * it) does not carry on to its damage frame inside the board: the swing is
   * held where the point meets the plane of his guard, the arm giving if it is
   * already past, until the sim's block event rebounds it. If the sim rules a
   * hit after all (a sica round the rim, a broken guard) the blow goes on.
   */
  _bladeStop(dt) {
    const o = this._ovr, k = this.kit.weapon;
    if (!o || o.kind !== "attack" || !k) return;
    // (no word from the sim by the damage tick: he was a hand short of its
    // reach — a whiff by the rules, but the blade is ON the board: it comes
    // off it like any stopped blow, it does not carry on through)
    if (o.held && o.t > o.T + 0.05) { this.rebound(); return; }
    const foe = this._foeNow, f = this.fighter;
    if (!foe || !f || o.struck || o.rebound > 0) return;
    const g = foe.f;
    const dir = f.attackDir;
    const hasSh = g.shieldId && g.shieldId !== "none" && !g.shieldBroken;
    const stops = g.blocking && !g.isBeast && (hasSh ? !!(g.shield && g.shield.coverage && g.shield.coverage.includes(dir)) : g.blockDir === dir);
    const fx = Math.sin(g.facing), fz = Math.cos(g.facing);
    const facing = Math.abs(angleDelta(g.facing, Math.atan2(f.x - g.x, f.z - g.z))) < 1.05;
    if (!stops || !facing) {
      if (o.held) { o.held = false; this._setRate(o.slot, o.rate0 || 1); }
      return;
    }
    // Only once the blow is on its way (a blade raised for the cut, a spear
    // drawn back, may well stand over his shield), and only at the height of
    // the board.
    const tc = o.slot.U.time;
    if (tc < (o.swingT != null ? o.swingT : o.dmgT - 0.2) - 0.06) return;
    this._fresh();
    const T = _sa.setFromMatrixPosition(k.tip.matrixWorld);
    const ty = T.y - this.root.position.y;
    if (ty < 0.2 || ty > 1.8) return;
    const depth = foe.actor && foe.actor.isCast ? foe.actor._guardDepth : 0.36;
    const sd = (T.x - g.x) * fx + (T.z - g.z) * fz - depth;          // + = still on the attacker's side of the guard
    const lat = (T.x - g.x) * fz - (T.z - g.z) * fx;
    if (Math.abs(lat) > 0.6 || sd >= 0.09) return;
    // A sword is held where it met the board. A spear or a trident is not
    // frozen (its point is past his shield line through half the thrust): the
    // thrust plays, and only the arm gives so the point stays on the board.
    if (!k.long && !o.held) { o.held = true; o.rate0 = o.slot.U.timeScale; this._setRate(o.slot, 0); }
    if (!o.stopNoted) { o.stopNoted = true; this.stats.stops = (this.stats.stops || 0) + 1; }
    if (sd < 0.03) {
      const up = this.bones.get("mixamorigRightArm"), fo = this.bones.get("mixamorigRightForeArm"), ha = this.bones.get("mixamorigRightHand");
      if (up && fo && ha) {
        const pull = Math.min(k.long ? 0.6 : 0.45, 0.03 - sd);
        _sb.setFromMatrixPosition(ha.matrixWorld); _sb.x += fx * pull; _sb.z += fz * pull;
        ikArm(up, fo, ha, _sb);
      }
    }
  }

  /**
   * HANDS AND SHIELD STAY OUT OF THE OTHER MAN. The weapon hand never goes
   * inside the enemy's trunk (a thrust used to bury the forearm to the elbow)
   * and the shield never sits inside his chest: the arm is bent back (two-bone
   * IK) by exactly the depth it would have gone in.
   */
  _contact(dt) {
    if (this._mode !== "sim") return;
    const foe = this._foeNow;
    if (!foe || foe.d > 2.6 || foe.f.isBeast) return;
    const fa = foe.actor;
    let ax, az, R, top;
    if (fa && fa.isCast && fa._hipsW) { ax = fa._hipsW.x; az = fa._hipsW.z; R = 0.24 * (fa.height / 1.8); top = fa.height; }
    else { ax = foe.f.x; az = foe.f.z; R = 0.24; top = 1.8; }
    this._fresh();
    const B = this.bones;
    this._keepOut(B.get("mixamorigRightArm"), B.get("mixamorigRightForeArm"), B.get("mixamorigRightHand"), null, ax, az, R + 0.09, top);
    const sh = this.kit.shield;
    this._keepOut(B.get("mixamorigLeftArm"), B.get("mixamorigLeftForeArm"), B.get("mixamorigLeftHand"), sh ? sh.holder : null, ax, az, R + (sh ? 0.2 : 0.09), top);
  }

  _keepOut(up, fo, ha, probe, ax, az, min, top) {
    if (!up || !fo || !ha) return;
    const P = _sa.setFromMatrixPosition((probe || ha).matrixWorld);
    if (P.y > top + 0.1) return;
    let dx = P.x - ax, dz = P.z - az;
    const d = Math.hypot(dx, dz);
    if (d >= min) return;
    if (d < 0.06) { dx = this.root.position.x - ax; dz = this.root.position.z - az; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    else { dx /= d; dz /= d; }
    const push = Math.min(0.45, min - d);
    _sb.setFromMatrixPosition(ha.matrixWorld); _sb.x += dx * push; _sb.z += dz * push;
    ikArm(up, fo, ha, _sb);
    this.stats.keptOut = (this.stats.keptOut || 0) + 1;
  }

  /**
   * NO WEAPON IN THE SAND. Whatever the pose, neither end of the weapon in a
   * living man's fist goes under the ground: the wrist turns by the angle
   * that brings the low end back up to the surface.
   */
  _kitGround(dt = 0) {
    this._kitGroundOne(this.kit.weapon);
    // (while he rolls: the second sword of a two-sword man too, and the board)
    if (this._roll && this.kit.offhand && this.kit.offhand.tip && this.kit.offhand.hand) this._kitGroundOne(this.kit.offhand);
    if (this._roll || this._shTw || this._shUp) this._shieldGround(dt);
    else this._shNeed = 0;
  }

  /** Lowest point of the board (a fixed sample of its vertices), world y. */
  _shieldLowY(mesh) {
    const g = mesh.geometry, pos = g.attributes.position;
    if (!g.userData.lowSample) {
      const n = pos.count, step = Math.max(1, Math.floor(n / 96)), s = [];
      for (let i = 0; i < n; i += step) s.push(i);
      g.userData.lowSample = s;
    }
    mesh.updateWorldMatrix(true, false);
    let lo = Infinity;
    for (const i of g.userData.lowSample) {
      _sc.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (_sc.y < lo) lo = _sc.y;
    }
    return lo;
  }

  /**
   * NO BOARD IN THE SAND. A scutum on the forearm of a man tumbling over his
   * shoulder put its rim up to 21 cm into the ground (v69 proof, murmillo).
   * The board turns about his forearm — the way a strapped shield gives — to
   * the angle (searched, then eased) that holds its lowest point highest; what
   * a turn cannot clear (the elbow itself on the sand) the roll's ground lift
   * takes (_shNeed). A swing about the elbow was tried first: a metre-long
   * board reaching both sides of the elbow only traded one rim for the other.
   */
  _shieldGround(dt) {
    const sh = this.kit.shield, fo = sh && sh.arm, ha = this.bones.get("mixamorigLeftHand");
    this._shNeed = 0;
    if (!sh || !fo || !ha || !sh.holder.visible) { this._shTw = 0; return; }
    const mesh = sh.mesh || (sh.mesh = (() => { let m = null; sh.holder.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; })());
    if (!mesh || !mesh.geometry) { this._shTw = 0; return; }
    const ua = fo.parent && fo.parent.isBone ? fo.parent : null;
    const floor = this.root.position.y + 0.02;
    this._fresh();
    // the two turns: the upper arm raised (about the horizontal line square to
    // it: lifts the elbow and all below it), then the board turned about the
    // forearm (elbow -> wrist line)
    const apply = (b, a) => {
      if (ua && Math.abs(b) > 1e-3) {
        _sd.setFromMatrixPosition(fo.matrixWorld).sub(_sa.setFromMatrixPosition(ua.matrixWorld)).cross(_UP);
        if (_sd.lengthSq() > 1e-6) rotBoneWorld(ua, _kq.setFromAxisAngle(_sd.normalize(), b));
      }
      if (Math.abs(a) > 1e-3) {
        _sd.setFromMatrixPosition(ha.matrixWorld).sub(_sa.setFromMatrixPosition(fo.matrixWorld));
        if (_sd.lengthSq() > 1e-6) rotBoneWorld(fo, _kq.setFromAxisAngle(_sd.normalize(), a));
      }
    };
    let wantA = 0, wantB = 0;
    const y0 = this._shieldLowY(mesh);
    if (this._roll && y0 < floor) {
      const qf = _k0.copy(fo.quaternion), qu = _k1.copy(ua ? ua.quaternion : fo.quaternion);
      let best = y0 + 0.004, bestS = -Infinity;
      for (let b = 0; b <= (ua ? 1.001 : 0); b += 0.25) {
        for (let a = -1.4; a <= 1.401; a += 0.35) {
          if (ua) ua.quaternion.copy(qu);
          fo.quaternion.copy(qf);
          (ua || fo).updateMatrixWorld(true);
          apply(b, a);
          const y = this._shieldLowY(mesh);
          // clear of the sand first; then as little turn as does it
          const s = Math.min(y, floor) - 0.01 * (Math.abs(a) + b);
          if (y > best - 0.004 && s > bestS) { bestS = s; wantA = a; wantB = b; }
        }
      }
      if (ua) ua.quaternion.copy(qu);
      fo.quaternion.copy(qf);
      (ua || fo).updateMatrixWorld(true);
    }
    const k = Math.min(1, dt * 18);
    this._shTw = (this._shTw || 0) + (wantA - (this._shTw || 0)) * k;
    this._shUp = (this._shUp || 0) + (wantB - (this._shUp || 0)) * k;
    if (!this._roll && Math.abs(this._shTw) < 0.003 && Math.abs(this._shUp) < 0.003) { this._shTw = 0; this._shUp = 0; }
    apply(this._shUp, this._shTw);
    if (this._roll) this._shNeed = Math.max(0, floor - this._shieldLowY(mesh));
  }

  _kitGroundOne(k) {
    if (!k) return;
    k.holder.updateWorldMatrix(true, false);
    const G = _sa.setFromMatrixPosition(k.holder.matrixWorld);
    const y = _sb.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const floor = this.root.position.y + 0.03;
    let ang = 0, sign = 1;
    for (let i = 0; i < 2; i++) {
      const len = i === 0 ? k.tip.position.y : (k.butt || 0.12), sg = i === 0 ? 1 : -1;
      const dy = y.y * sg;                                   // sine of that end's elevation
      if (G.y + len * dy >= floor) continue;
      const need = Math.asin(clamp((floor - G.y) / len, -1, 1)) - Math.asin(clamp(dy, -1, 1));
      if (need > ang) { ang = need; sign = sg; }
    }
    if (ang < 0.004) return;
    // turn that end toward the sky, about the horizontal axis square to the weapon
    _sc.copy(y).multiplyScalar(sign);
    _sd.crossVectors(_sc, _UP);
    if (_sd.lengthSq() < 1e-6) _sd.set(Math.cos(this.visualFacing), 0, -Math.sin(this.visualFacing)); else _sd.normalize();
    rotBoneWorld(k.hand, _kq.setFromAxisAngle(_sd, Math.min(1.3, ang)));
  }

  /**
   * A DEAD MAN LETS GO. As he falls the weapon leaves his fist, drops and
   * lies flat on the sand beside him (a trident kept in a dead hand lay with
   * its prongs 31 cm under the ground; a sword stood up out of the corpse).
   */
  _kitFall(dt) {
    const kd = this._kitDrop;
    if (kd.armed) {
      const o = this._ovr;
      const u = o && o.kind === "death" ? o.slot.U.time / Math.max(0.2, o.slot.dur) : 1;
      if (u < 0.2 || !this.root.parent) return;
      kd.armed = false;
      // (the shield too: strapped to the forearm of a man lying on the sand, the
      // edge of a scutum stood 14 cm inside the ground)
      for (const key of ["weapon", "offhand", "shield", "net", "board"]) {
        const k = this.kit[key];
        if (!k || !k.holder.visible) continue;              // (a man already disarmed has nothing to drop)
        const h = k.holder;
        h.updateWorldMatrix(true, false);
        const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), sc = new THREE.Vector3();
        h.matrixWorld.decompose(p0, q0, sc);
        this.root.parent.add(h);
        h.position.copy(p0); h.quaternion.copy(q0); h.scale.copy(sc);
        // lying flat: its length along the sand the way it was already pointing
        const dir = new THREE.Vector3(0, 1, 0).applyQuaternion(q0).setY(0);
        if (dir.lengthSq() < 0.04) dir.set(Math.sin(this.visualFacing + 0.6), 0, Math.cos(this.visualFacing + 0.6));
        dir.normalize();
        const x = new THREE.Vector3().crossVectors(dir, _UP).normalize();
        const q1 = new THREE.Quaternion().setFromRotationMatrix(_sm.makeBasis(x, dir, _UP));
        h.position.set(0, 0, 0); h.quaternion.copy(q1); h.updateMatrixWorld(true);
        const rest = -new THREE.Box3().setFromObject(h, true).min.y + 0.004;
        h.position.copy(p0); h.quaternion.copy(q0);
        const p1 = p0.clone().addScaledVector(dir, key === "shield" ? 0.0 : 0.12);
        if (key === "shield") { _sa.copy(p0).sub(this.root.position).setY(0); if (_sa.lengthSq() > 1e-4) p1.addScaledVector(_sa.normalize(), 0.25); }   // clear of the body
        p1.y = this.root.position.y + rest;
        const drop = Math.max(0.05, p0.y - p1.y);
        kd.items.push({ h, p0, q0, p1, q1, t: 0, dur: clamp(Math.sqrt(2 * drop / 9.8) + 0.06, 0.18, 0.6) });
        this._looseKit.push(h);
        k.dropped = true;
      }
      return;
    }
    let live = 0;
    for (const it of kd.items) {
      if (it.t >= it.dur) continue;
      it.t += dt;
      const u = clamp(it.t / it.dur, 0, 1), e = u * u * (3 - 2 * u);
      it.h.position.lerpVectors(it.p0, it.p1, e);
      it.h.position.y = it.p0.y + (it.p1.y - it.p0.y) * (u * u);
      it.h.quaternion.slerpQuaternions(it.q0, it.q1, e);
      if (u < 1) live++;
    }
    if (!live) this._kitDrop = null;
  }

  /**
   * THE SECOND HAND HOLDS THE WEAPON. A two-handed weapon rides the right
   * fist; the clips put the left hand where the X Bot arms put it, and on a
   * body with other arm proportions that is 0.17-0.25 m off the shaft
   * (authoring lane, measured). Two-bone IK moves the left hand onto the
   * shaft at the point nearest where the clip had it. Released while he is
   * dead, casting the net with that hand, reeling or celebrating.
   */
  _secondHand(dt) {
    const k = this.kit.weapon, g = this._leftGrip;
    const o = this._ovr;
    // (a spearman with a board on that arm lets go of the shaft to cover:
    // the guard raise / hold / jolt bring the shield up, not the spear)
    const covering = !!this.kit.shield && (this._blocking || (o && (o.kind === "raise" || o.kind === "lower" || o.kind === "blockhit" || o.kind === "parry")));
    const want = (!this.dead && k && g && !covering && !(o && (o.roll || o.kind === "net" || o.kind === "victory" || o.kind === "salute" || o.kind === "hit" || o.kind === "stagger"))) ? 1 : 0;
    this._ikW += (want - this._ikW) * Math.min(1, dt * 10);
    if (this._ikW < 0.01 || !k || !g) return;
    const up = this.bones.get("mixamorigLeftArm"), fo = this.bones.get("mixamorigLeftForeArm"), ha = this.bones.get("mixamorigLeftHand");
    if (!up || !fo || !ha) return;
    this._fresh();
    const G = _ia.setFromMatrixPosition(k.holder.matrixWorld);
    const Y = _ib.setFromMatrixColumn(k.holder.matrixWorld, 1).normalize();
    const P = _ic.copy(g).applyMatrix4(ha.matrixWorld);                 // the grip point of the left palm
    const H = _id.setFromMatrixPosition(ha.matrixWorld);
    let sAlong = _ie.copy(P).sub(G).dot(Y);
    const lo = this._twoHand[0], hi = this._twoHand[1];
    sAlong = clamp(sAlong, lo, hi);
    if (Math.abs(sAlong) < 0.1) sAlong = sAlong < 0 || hi < 0.1 ? -0.1 : 0.1;        // not inside the right fist
    const T = _ie.copy(G).addScaledVector(Y, sAlong).add(H).sub(P);       // where the hand JOINT must go
    // OUT OF REACH = LET GO. A relaxed idle or a walk carries a two-handed
    // weapon in one hand at the hip (the bull's axe 1.2 m from his left
    // shoulder): an arm stretched across the body to a grip it cannot reach
    // is worse than the clip's free hand. The hand comes onto the haft as the
    // grip comes within reach (up to arm length + 2 %, gone by + 18 %).
    _sa.setFromMatrixPosition(up.matrixWorld);
    const reach = _sb.setFromMatrixPosition(fo.matrixWorld).distanceTo(_sa) + _sb.distanceTo(H);
    const far = clamp((_sa.distanceTo(T) - reach * 1.02) / (reach * 0.16), 0, 1);
    this._reachW = (this._reachW == null ? 1 - far : this._reachW + ((1 - far) - this._reachW) * Math.min(1, dt * 8));
    const w = this._ikW * this._reachW;
    if (this._ikW > 0.9) { const st = this._shaft; st.frames = (st.frames || 0) + 1; if (this._reachW < 0.5) st.outOfReach = (st.outOfReach || 0) + 1; }
    if (w < 0.01) return;
    ik2(up, fo, ha, T, w);
    // THE FIST CLOSES ROUND THE SHAFT: the left grip frame's knuckle line
    // (+Y) is turned onto the shaft (whichever way round is nearer), then the
    // arm is solved once more for the grip point the turn moved — the
    // wrist keeps its new attitude through the second solve.
    if (this._leftGripQ) {
      ha.getWorldQuaternion(_k2);
      const gy = _sc.set(0, 1, 0).applyQuaternion(_k3.copy(_k2).multiply(this._leftGripQ));
      const s = gy.dot(Y) >= 0 ? 1 : -1;
      _sq.setFromUnitVectors(gy, _sd.copy(Y).multiplyScalar(s));
      rotBoneWorld(ha, _kq.copy(_IDQ).slerp(_sq, w));
      ha.getWorldQuaternion(_k2);
      const P2 = _ic.copy(g).applyMatrix4(ha.matrixWorld), H2 = _id.setFromMatrixPosition(ha.matrixWorld);
      const T2 = _ie.copy(G).addScaledVector(Y, sAlong).add(H2).sub(P2);
      ik2(up, fo, ha, T2, w);
      ha.parent.getWorldQuaternion(_kp);
      ha.quaternion.copy(_k3.copy(_kp).invert().multiply(_k2));
      ha.updateMatrixWorld(true);
    }
    // measured: how far the left grip point ends from the shaft line
    if (w > 0.9) {
      const P3 = _ic.copy(g).applyMatrix4(ha.matrixWorld).sub(G);
      const gap = P3.addScaledVector(Y, -P3.dot(Y)).length();
      const st = this._shaft; st.n++; st.sum += gap; st.last = gap; if (gap > st.max) st.max = gap;
    }
  }

  /**
   * THE NET OVER A CAUGHT MAN. While the sim has him entangled the kit's
   * draped net (cloth-simulated rope, kit net_drape) lies over him from the
   * crown of his head, turned with him and scaled to his height; the bout
   * view's wire dome stays hidden under it. Gone when he is free.
   */
  _netDrape(dt) {
    const f = this.fighter;
    // THE WINNER SHAKES THE NET OFF. The sim stops ticking netT when the bout
    // is decided, so a man caught a moment before he killed the netter wore
    // the net through VICTORIA, the battle cry and the walk out (critic,
    // g4). Once he triumphs it slides off him onto the sand behind his
    // heels and stays there.
    if (this._drape && this._drape.visible && this._triumph && !this._netShed) { this._shedNet(); return; }
    if (this._netShed) {
      const nf = this._netFall;
      if (nf && nf.t < nf.dur) {
        nf.t = Math.min(nf.dur, nf.t + (dt || 0));
        const u = nf.t / nf.dur, e = u * u;
        nf.d.position.lerpVectors(nf.p0, nf.p1, e);
        // it collapses as it falls: full height -> a heap 6 % of its height
        nf.d.scale.set(nf.s * (1 + 0.25 * e), nf.s * (1 - 0.94 * e), nf.s * (1 + 0.25 * e));
      }
      return;
    }
    const on = !!(f && f.netT > 0 && !this.dead);
    if (!on) { if (this._drape) this._drape.visible = false; return; }
    if (!this._drape) {
      const o = kitObject("net_drape", null);
      if (!o) return;                                   // (no kit file: the dome shows, as before)
      o.name = "cast_net_drape";
      this.root.add(o);
      this._drape = o;
    }
    const dome = this.root.getObjectByName("net_dome");
    if (dome) dome.visible = false;
    const ht = this.bones.get("mixamorigHeadTop_End") || this.bones.get("mixamorigHead");
    if (!ht) return;
    this._fresh();
    ht.updateWorldMatrix(true, false);
    _sa.setFromMatrixPosition(ht.matrixWorld);
    this.root.worldToLocal(_sa);
    // OVER him, not beside him: the net was cloth-simulated over a man
    // standing straight, so it hangs from the crown's HEIGHT but is centred
    // on the line between his crown and his hips. Hung from the crown alone, a
    // man stooped in a guard or a lunge wore it as a flat wall to one side.
    const hb = this.bones.get("mixamorigHips");
    if (hb) {
      _sb.setFromMatrixPosition(hb.matrixWorld);
      this.root.worldToLocal(_sb);
      _sa.x = (_sa.x + _sb.x) * 0.5; _sa.z = (_sa.z + _sb.z) * 0.5;
    }
    this._drape.position.copy(_sa);
    this._drape.rotation.set(0, 0, 0);
    this._drape.scale.setScalar((this.lib.info.mesh_top_m || this.height) / 1.8);
    this._drape.visible = true;
  }

  /** The net leaves the winner: re-parented to the arena at the spot it was,
   *  then laid flat on the sand a little behind his heels (0.35 s), where it
   *  stays until the bout is torn down (it joins the loose kit). */
  _shedNet() {
    const d = this._drape, sc = this.root.parent;
    this._netShed = true;
    if (!d || !sc) { if (d) d.visible = false; return; }
    d.updateWorldMatrix(true, false);
    const p0 = new THREE.Vector3(), q0 = new THREE.Quaternion(), s0 = new THREE.Vector3();
    d.matrixWorld.decompose(p0, q0, s0);
    sc.add(d);
    d.position.copy(p0); d.quaternion.copy(q0); d.scale.copy(s0);
    const back = this.visualFacing + Math.PI;
    const s = s0.x, hem = 1.394 * s;                      // crown-to-hem of the kit's net (kit.json)
    const p1 = new THREE.Vector3(this.root.position.x + Math.sin(back) * 0.55, this.root.position.y + 0.06 * hem + 0.012, this.root.position.z + Math.cos(back) * 0.55);
    this._looseKit.push(d);
    this._netFall = { d, p0, p1, s, t: 0, dur: 0.35 };
  }

  /** THE NET HANGS FROM THE FIST. The gathered net is held at its neck; its
   *  weight hangs it straight down from the left fist whatever the wrist does. */
  _netHang() {
    const n = this.kit.net, h = n.holder;
    if (n.dropped || !h.visible || !h.parent) return;
    h.quaternion.copy(n.baseQ);
    h.parent.updateWorldMatrix(true, false);
    h.updateMatrixWorld(true);
    h.getWorldQuaternion(_k2);
    const down = _sc.set(0, -1, 0).applyQuaternion(_k2);
    _sq.setFromUnitVectors(down, _sd.set(0, -1, 0));
    _k2.premultiply(_sq);
    h.parent.getWorldQuaternion(_kp);
    h.quaternion.copy(_kp.invert().multiply(_k2));
    h.updateMatrixWorld(true);
  }

  /**
   * PLANTED FEET STAY PLANTED IN A SWING. The attack clips are in place: the
   * step the mocap took was removed and the sim moves the man instead — by a
   * capped lunge that stops short of his target, rarely the distance the clip
   * stepped. Measured without this, a planted foot slid 0.17-0.62 m through
   * every blow. While the clip says a foot is planted (manifest foot_plants)
   * it is pinned where it landed in the WORLD and the leg is solved to it
   * (two-bone IK, the foot keeps its own attitude); it lets go as the clip
   * lifts it. The same holds in guard and in every walk, strafe, back-step,
   * run and turn (the base clip's own plant windows). A quick-step is left
   * alone: it crosses ground far faster than its feet could hold.
   */
  _footLock(dt) {
    const o = this._ovr;
    let fp = null, t = 0, seq = 0, mixed = false;
    // (dead, or rolling: no foot is held — a tumble has no planted foot, and
    // a pinned one would drag his legs back to where the roll began)
    if (this.dead || (o && o.roll)) {
      if (this._locks) for (const L of this._locks) { L.on = false; L.w = 0; L.arc = null; L.arcPin = false; }
      this._locked = false;
      return;
    }
    if (o && o.parts !== "U") {
      // a swing / flinch / stagger owns the legs: its own plant windows
      // (a quick-step crosses ground far faster than its feet could hold, and
      // a salute or a victory stands still)
      if (LOCK_KINDS[o.kind]) { const rec = _data.manifest.clips[o.name]; fp = rec ? rec.foot_plants : null; t = o.slot.L.time; seq = o.seq; mixed = o.slot.wL < 0.92; }
    } else if (this._moveW < 0.85) {
      // STANDING, TURNING ON THE SPOT, CREEPING (under ~0.4 m/s): both feet
      // are down. A half-weight walk blended over the guard lifts neither
      // foot clear and drags both; instead they stay where they are and are
      // re-planted one at a time as the body leaves or turns over them.
      fp = ALL_PLANTED;
    } else {
      // WALK, STRAFE, BACK-STEP, RUN: the clip that owns most of the legs says
      // which foot is down. Its playback speed matches the ground only while
      // he goes straight at a steady pace; an opponent circling and turning
      // every tick skated 0.20 m a step (critic, measured) until the planted
      // foot was pinned.
      let dom = null;
      for (const s of this._slots.values()) if (s && s.wL > (dom ? dom.wL : 0.01)) dom = s;
      if (dom) { const rec = _data.manifest.clips[dom.name]; fp = rec ? rec.foot_plants : null; t = dom.L.time % dom.dur; mixed = dom.wL < 0.92; }
    }
    if (!fp && !this._locked) return;
    if (!this._locks) {
      this._locks = [];
      for (const side of ["Left", "Right"]) {
        const up = this.bones.get(`mixamorig${side}UpLeg`), lo = this.bones.get(`mixamorig${side}Leg`), foot = this.bones.get(`mixamorig${side}Foot`);
        const toe = this.bones.get(`mixamorig${side}ToeBase`) || foot;
        if (up && lo && foot) this._locks.push({ key: side.toLowerCase(), up, lo, foot, toe, on: false, w: 0, p: new THREE.Vector3(), seq: 0, yaw: 0, arc: null, arcPin: false });
      }
    }
    this._fresh();
    const vf = this.visualFacing;
    let any = false;
    for (let i = 0; i < this._locks.length; i++) {
      const L = this._locks[i], other = this._locks[1 - i];
      // where the clip itself has the ball of this foot, this frame (before any IK)
      const ball = _ib.setFromMatrixPosition(L.toe.matrixWorld);
      // Planted = the clip says so. While two leg poses are being cross-faded
      // (a swing handing back to the walk, a change of direction) neither
      // clip's windows describe the blend: a foot that is DOWN then is held
      // down, or the fade itself drags it across the sand.
      const planted = !!fp && (inWin(fp[L.key], t) || (mixed && ball.y - this.root.position.y < 0.04));
      // the BALL of the foot is what is pinned: a planted foot may still pivot on it
      if (planted) {
        if (!L.on || L.seq !== seq) {
          L.on = true; L.seq = seq;
          if (L.arc) L.arcPin = true;
          else if (L.w < 0.05) { L.p.copy(ball); L.yaw = vf; }
        }
      } else if (L.on) {
        // THE FOOT LEAVES THE GROUND. If it was held away from where the clip
        // now has it, it is carried there in a short lifted arc — a flat blend
        // would slide it along the sand.
        L.on = false;
        if (L.arc) L.arcPin = false;
        else if (L.w > 0.5) {
          const drift = Math.hypot(ball.x - L.p.x, ball.z - L.p.z);
          if (drift > 0.06) { L.arc = { t: 0, dur: clamp(0.09 + drift * 0.3, 0.1, 0.2), from: L.p.clone(), h: 0.05, yaw: angleDelta(vf, L.yaw) }; L.arcPin = false; }
        }
      }
      // A STEP, NOT A DRAG. The body has left the pinned foot behind (a lunge
      // the sim made longer than the clip stepped, a pace the clip cannot
      // match) or turned over it: pick the foot up and put it down where the
      // clip has it now. One foot at a time.
      if (L.on && !L.arc && L.w > 0.5) {
        const drift = Math.hypot(ball.x - L.p.x, ball.z - L.p.z), turned = Math.abs(angleDelta(vf, L.yaw));
        const busy = other && other.arc;
        if ((drift > RESTEP && (!busy || drift > RESTEP * 1.8)) || (turned > RETURN && !busy)) {
          L.arc = { t: 0, dur: clamp(0.13 + drift * 0.16, 0.15, 0.24), from: L.p.clone(), h: 0.085, yaw: angleDelta(vf, L.yaw) };
          L.arcPin = true;
          this.stats.resteps = (this.stats.resteps || 0) + 1;
        }
      }
      if (L.arc) L.w = 1;
      else L.w += ((L.on ? 1 : 0) - L.w) * Math.min(1, dt * (L.on ? 30 : 10));
      if (L.w < 0.01) { L.w = 0; continue; }
      any = true;
      let lift = 0, yawFix = L.on || L.arc ? angleDelta(vf, L.yaw) : 0, done = false;
      const tgt = _ic.copy(L.p);
      tgt.y = ball.y;                    // (pinned on the ground plane; its height is the clip's)
      if (L.arc) {
        const st = L.arc;
        st.t += dt;
        const u = clamp(st.t / st.dur, 0, 1), e = u * u * (3 - 2 * u);
        tgt.lerpVectors(st.from, ball, e);
        lift = st.h * Math.sin(Math.PI * u);
        // THE FOOT COMES DOWN WHERE IT TOUCHES. Past the top of the step, once
        // it is back on the sand it stays on that spot: chasing where the clip
        // has the ball while the body still turns (coming up out of a roll,
        // ~9 deg a frame) slid it 0.1-0.15 m a frame for the last frames of
        // the step (v69 critic).
        if (st.fix) tgt.copy(st.fix);
        else if (u > 0.5 && ball.y - this.root.position.y + lift < 0.04) st.fix = tgt.clone();
        tgt.y = ball.y;
        yawFix = st.yaw * (1 - e);
        done = u >= 1;
      }
      // the foot keeps the attitude the clip gave it (flat on the sand), minus
      // whatever the body has turned since it was put down
      L.foot.getWorldQuaternion(_k2);
      if (Math.abs(yawFix) > 0.003) _k2.premultiply(_k3.setFromAxisAngle(_UP, yawFix));
      // ankle target = pinned ball + (ankle - ball) of the pose the clip wants
      _ia.setFromMatrixPosition(L.foot.matrixWorld).sub(ball);
      if (Math.abs(yawFix) > 0.003) _ia.applyAxisAngle(_UP, yawFix);
      _ia.add(tgt);
      _ia.y += lift;
      ik2(L.up, L.lo, L.foot, _ia, L.w);
      L.foot.parent.getWorldQuaternion(_kp);
      _k3.copy(_kp).invert().multiply(_k2);
      L.foot.quaternion.slerp(_k3, L.w);
      L.foot.updateMatrixWorld(true);
      if (done) {
        if (L.arcPin && L.on) { L.p.copy(L.arc.fix || ball); L.yaw = vf; }
        else { L.w = 0; L.on = L.on && false; }
        L.arc = null;
      }
    }
    this._locked = any;
  }

  /** The helmet comes off as he falls: it leaves the head, tumbles to the
   *  sand beside him and lies there. (Left on, the crest of a dead man lies
   *  15-20 cm inside the ground: the helmets lane measured it.) */
  _helmetOff(dt) {
    const hf = this._helmFall, kh = this.kit.helmet;
    if (!kh) { this._helmFall = null; return; }
    if (hf.armed) {
      const head = this.bones.get("mixamorigHead");
      head.updateWorldMatrix(true, false);
      const y = _ia.setFromMatrixPosition(head.matrixWorld).y;
      if (y > this.height * 0.52 || !this.root.parent) return;          // still upright
      hf.armed = false; hf.t = 0; hf.dur = 0.55;
      const h = kh.holder;
      h.updateWorldMatrix(true, false);
      hf.p0 = new THREE.Vector3(); hf.q0 = new THREE.Quaternion(); const sc = new THREE.Vector3();
      h.matrixWorld.decompose(hf.p0, hf.q0, sc);
      this.root.parent.add(h);                                         // out of the skeleton, into the arena
      h.position.copy(hf.p0); h.quaternion.copy(hf.q0); h.scale.copy(sc);
      // it rolls away from the body, to the side the head was already going
      const away = _ib.copy(hf.p0).sub(this.root.position).setY(0);
      if (away.lengthSq() < 1e-4) away.set(Math.sin(this.visualFacing), 0, Math.cos(this.visualFacing));
      away.normalize();
      hf.q1 = new THREE.Quaternion().setFromAxisAngle(_ic.set(away.z, 0, -away.x), Math.PI * 0.5).multiply(hf.q0);
      // it comes to rest ON the sand: measure the shell in its resting attitude
      h.position.set(0, 0, 0); h.quaternion.copy(hf.q1); h.updateMatrixWorld(true);
      const rest = -new THREE.Box3().setFromObject(h, true).min.y + 0.004;
      h.position.copy(hf.p0); h.quaternion.copy(hf.q0);
      hf.p1 = hf.p0.clone().addScaledVector(away, 0.55).setY(rest);
      hf.arc = Math.max(0.12, 0.25 - hf.p0.y * 0.2);
      this._loose = h;
      // the hair and scalp the helmet hid are visible again
      this.mesh.geometry = this.lib.mesh.geometry;
      return;
    }
    hf.t += dt;
    const u = clamp(hf.t / hf.dur, 0, 1), e = u * u * (3 - 2 * u), h = kh.holder;
    h.position.lerpVectors(hf.p0, hf.p1, e);
    h.position.y = hf.p0.y + (hf.p1.y - hf.p0.y) * (u * u) + hf.arc * Math.sin(Math.PI * u) * (1 - u * 0.5);
    h.quaternion.slerpQuaternions(hf.q0, hf.q1, e);
    if (u >= 1) this._helmFall = null;
  }

  /** Rotate a bone by a world-space axis/angle, keeping its parent chain. */
  _rotWorld(bone, axis, rad) {
    bone.parent.updateWorldMatrix(true, false);
    bone.parent.getWorldQuaternion(_q);
    _q2.setFromAxisAngle(axis, rad);
    bone.quaternion.premultiply(_q3.copy(_q).invert().multiply(_q2).multiply(_q));
  }

  // -- ground ---------------------------------------------------------------------

  _footMinY() {
    this.root.updateMatrixWorld(true);
    let lo = Infinity;
    for (const list of [this.lib.foot.left, this.lib.foot.right]) {
      for (let i = 0; i < list.length; i++) {
        this.mesh.getVertexPosition(list[i], _v).applyMatrix4(this.mesh.matrixWorld);
        if (_v.y < lo) lo = _v.y;
      }
    }
    return lo;
  }

  /** Lowest sole vertex of the current pose, relative to the model origin
   *  (i.e. as if the lift were zero). */
  _soleRawY() {
    if (!this._mw) this.root.updateMatrixWorld(true);
    const list = this.lib.foot.sole;
    let lo = Infinity;
    for (let i = 0; i < list.length; i++) {
      this.mesh.getVertexPosition(list[i], _v).applyMatrix4(this.mesh.matrixWorld);
      if (_v.y < lo) lo = _v.y;
    }
    return lo - this.root.position.y - this.model.position.y;
  }

  /** Constant standing lift: minus the lowest sole vertex over the guard idle.
   *  Same hips scale, different thigh:shin ratio than the X Bot — without it
   *  the soles sit 1-3 cm under the sand. Computed once per body. */
  _fitGround() {
    const key = this.set.slot.guard_idle;
    if (this.lib.lift.has(key)) return this.lib.lift.get(key);
    const g = this._slot(key);
    let lift = 0;
    if (g) {
      const py = this.model.position.y, t0 = g.U.time;
      this.model.position.y = 0;
      let lo = Infinity;
      for (let k = 0; k < 8; k++) {
        this._setTime(g, (k / 8) * g.dur);
        this.mixer.update(0);
        lo = Math.min(lo, this._footMinY() - this.root.position.y);
      }
      this._setTime(g, t0);
      this.mixer.update(0);
      this.model.position.y = py;
      lift = clamp(-lo, -0.02, 0.12);
    }
    this.lib.lift.set(key, lift);
    return lift;
  }

  /**
   * How far to raise the corpse so it rests ON the sand at the end of a death
   * clip. Retargeted onto a body with other limb lengths, the last frame puts
   * a shoulder or a hand a few centimetres under the ground; this measures the
   * real skinned vertices at that frame (once per body and clip) and lifts
   * until almost nothing is below the surface.
   */
  _deathLift(name) {
    if (this.lib.deathLift.has(name)) return this.lib.deathLift.get(name);
    const s = this._slot(name);
    let lift = 0;
    if (s) {
      const keep = [];
      for (const x of this._slots.values()) if (x) keep.push([x, x.U.getEffectiveWeight(), x.L.getEffectiveWeight(), x.U.time, x.L.time, x.on, x.U.paused, x.L.paused]);
      for (const x of this._slots.values()) if (x && x !== s) { x.U.setEffectiveWeight(0); x.L.setEffectiveWeight(0); }
      const wasOn = s.on;
      for (const a of [s.U, s.L]) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; a.paused = false; a.play(); a.setEffectiveWeight(1); a.time = s.dur - 1e-3; }
      const py = this.model.position.y;
      this.model.position.y = 0;
      this.mixer.update(0);
      this.root.updateMatrixWorld(true);
      // Rest the BODY on the sand, by its joints: each must sit at least its
      // own limb thickness above the ground (an elbow or a hand may lie half
      // in the sand). Not by the lowest skinned vertex: on a face-down corpse
      // that is the skirt, hanging 10-15 cm under the thighs it is weighted
      // to, and lifting until the cloth cleared left the whole man floating.
      const k = this.height / 1.8;
      let need = 0, lowJ = null;
      for (const [bn, r] of REST_RADIUS) {
        const b = this.bones.get(bn);
        if (!b) continue;
        const y = _v.setFromMatrixPosition(b.matrixWorld).y - this.root.position.y;
        if (r * k - y > need) { need = r * k - y; lowJ = bn; }
      }
      const ys = [];
      const n = this.mesh.geometry.attributes.position.count;
      for (let i = 0; i < n; i += 4) { this.mesh.getVertexPosition(i, _v).applyMatrix4(this.mesh.matrixWorld); ys.push(_v.y - this.root.position.y); }
      ys.sort((a, b) => a - b);
      // ...and never with a tenth of the whole body under the surface (the
      // bull: a mantle and a neck far thicker than any joint radius allows for).
      lift = clamp(Math.max(need, -ys[Math.floor(ys.length * 0.1)] - 0.02), 0, 0.32);
      this.lib.deathStat = this.lib.deathStat || {};
      this.lib.deathStat[name] = { lowest_vertex_raw: +ys[0].toFixed(3), p5_raw: +ys[Math.floor(ys.length * 0.05)].toFixed(3), lift: +lift.toFixed(3), by_joint: lowJ };
      this.model.position.y = py;
      if (!wasOn) { s.U.stop(); s.L.stop(); }
      for (const [x, wu, wl, tu, tl, on, pu, pl] of keep) {
        if (x === s && !wasOn) continue;
        x.U.setEffectiveWeight(wu); x.L.setEffectiveWeight(wl); x.U.time = tu; x.L.time = tl; x.U.paused = pu; x.L.paused = pl;
      }
      this.mixer.update(0);
    }
    this.lib.deathLift.set(name, lift);
    return lift;
  }

  // -- probes (read-only; used by tools/cast/ingame.mjs) ----------------------------

  /** Mean angle (deg) of the main limb joints from the bind (T) pose. 0 = T-pose. */
  poseDistToBind() {
    let sum = 0, n = 0;
    for (const [name, q] of this._bindQ) { const b = this.bones.get(name); if (b) { sum += b.quaternion.angleTo(q); n++; } }
    return n ? (sum / n) * 180 / Math.PI : 0;
  }

  debug() {
    const w = {};
    let legs = null;
    for (const s of this._slots.values()) {
      if (!s || !(s.wU > 0.01 || s.wL > 0.01)) continue;
      w[s.key] = [+s.wU.toFixed(2), +s.wL.toFixed(2), +s.U.time.toFixed(2)];
      if (!legs || s.wL > legs.w) legs = { name: s.name, t: s.L.time, w: s.wL };
    }
    const o = this._ovr;
    return {
      id: this.root.name, slug: this.slug, cls: this.cls, mode: this._mode, dead: this.dead,
      playing: this.currentName, override: o ? { kind: o.kind, name: o.name, parts: o.parts, t: +o.slot.U.time.toFixed(3), rate: +o.slot.U.timeScale.toFixed(2) } : null,
      weights: w, lift: +this._lift.toFixed(3), standLift: +this._standLift.toFixed(3),
      sep: [+this._sepX.toFixed(3), +this._sepZ.toFixed(3)], held: !!(o && o.held), guardDepth: +this._guardDepth.toFixed(2),
      lastAttack: this._lastAttack, lastRoll: this._lastRoll, rolling: this._roll ? +this._roll.off.toFixed(3) : null, warp: this._warp ? { off: +this._warp.off.toFixed(3), landed: this._warp.landed, pin: !!this._warp.pin, hold: !!this._warp.hold } : null, locoRate: this._locoPlay ? +this._locoPlay.toFixed(3) : 0, legs,
      kit: {
        weapon: this.kit.weapon && this.kit.weapon.id, weaponPiece: this.kit.weapon && this.kit.weapon.piece,
        shield: this.kit.shield && this.kit.shield.id, shieldPiece: this.kit.shield && this.kit.shield.piece, blazon: this.kit.shield && this.kit.shield.blazon,
        offhand: this.kit.offhand && this.kit.offhand.id, net: !!this.kit.net, netShown: !!(this.kit.net && this.kit.net.holder.visible),
        arm: this.kit.arm && this.kit.arm.id, belt: this.kit.belt && this.kit.belt.id, board: this.kit.board && this.kit.board.id,
        helmet: this.kit.helmet && (this.kit.helmet.name + (this.kit.helmet.standIn ? " (stand-in)" : "")),
        twoHand: this._twoHand, shaftGap: this._shaft.n ? { n: this._shaft.n, mean: +(this._shaft.sum / this._shaft.n).toFixed(3), max: +this._shaft.max.toFixed(3), last: this._shaft.last != null ? +this._shaft.last.toFixed(3) : null, wanted: this._shaft.frames || 0, outOfReach: this._shaft.outOfReach || 0 } : null,
      },
      lowAim: this.stats.lowAim || null,
      bindDistDeg: +this.poseDistToBind().toFixed(1), minBindDistDeg: +this.stats.minBindDist.toFixed(1), stats: this.stats,
    };
  }
}

// ---------------------------------------------------------------------------
// Hooks for view/bout.js
// ---------------------------------------------------------------------------

/**
 * Build the new-cast actor for a sim Fighter, kit attached. Returns null when
 * the switch is off, when the fighter is not one of the gladiator bodies, or
 * when its body failed to load — the caller then builds the old Actor.
 */
export function spawnCastActor(fighter) {
  if (!castIsNew() || !_data || !fighter || fighter.isBeast || fighter.mounted) return null;
  try {
    let slug = slugFor(fighter), lib = LIBS.get(slug);
    if (!lib || lib.then) {
      // his own body is not loaded: any loaded cast body beats the old cast mixed in
      const alt = [...LIBS.entries()].find(([, l]) => l && !l.then);
      if (!alt) { CAST.fallbacks.push({ id: fighter.id, why: `no cast body loaded (wanted ${slug})` }); return null; }
      CAST.fallbacks.push({ id: fighter.id, why: `body ${slug} not loaded, using ${alt[0]}` });
      slug = alt[0]; lib = alt[1];
    }
    if (fighter.armaturaId && fighter.armaturaId !== slug && !playerOwnBody(fighter) && !CAST.oldPath.some((x) => x.armatura === fighter.armaturaId)) {
      CAST.oldPath.push({ armatura: fighter.armaturaId, uses: `cast body '${slug}'`, why: "no body of its own in assets/cast" });
    }
    let cls = castClassFor(fighter), set = classSet(cls);
    if (!set.slot.guard_idle || !RAW.get(set.slot.guard_idle)) {
      // his class's clips are not loaded (a loadout the preload did not foresee)
      const ok = CAST.classes.map((c) => classSet(c)).find((s) => s.slot.guard_idle && RAW.get(s.slot.guard_idle));
      if (!ok) { CAST.fallbacks.push({ id: fighter.id, why: `no clips loaded for ${cls}` }); return null; }
      CAST.fallbacks.push({ id: fighter.id, why: `clips for ${cls} not loaded, using ${ok.cls}` });
      set = ok; cls = ok.cls;
    }
    const actor = new CastActor(lib, set, { name: fighter.id, fighter });
    equip(actor, fighter);
    return actor;
  } catch (e) {
    CAST.errors.push(`spawn ${fighter.id}: ${e && e.message}`);
    console.warn(`[cast] could not build '${fighter.id}' — old cast used:`, e);
    return null;
  }
}

/**
 * THE SHOWCASE MAN (title, ludus, armoury — view/showcase.js): the player's
 * own body, clips and kit exactly as spawnCastActor would put him on the sand
 * for a bout — same body choice (slugFor: PLAYER_BODY with his own armour,
 * view/armour.js), same weapon class (castClassFor), same kit plan (kitPlan
 * with isPlayer, so the player's oxblood scutum), same helmet rule (only with
 * a galea; playerHelmet) — but not a bout fighter (live: false). The
 * showcase sets his between-bouts pose layers (shieldRest, bladeRest, lookAt). `spec` has the shape
 * { armaturaId, weaponId, shieldId, armour[] }. Resolves to null (and says why
 * in CAST.errors) when the cast cannot be loaded; the caller keeps the old
 * showcase then.
 */
export async function buildShowcaseActor(spec, { name = "showcase", clips = [] } = {}) {
  if (!castIsNew() || !spec) return null;
  const f = { id: name, isPlayer: true, armour: [], ...spec };
  try {
    await ensureCastSpecs([f]);
    // extra clips the showcase plays (its held stance), from the same manifest
    await Promise.all(clips.filter((n) => has(n)).map((n) => loadClip(n)));
    const lib = LIBS.get(slugFor(f));
    if (!lib || lib.then) throw new Error(`no body for ${slugFor(f)}`);
    const set = classSet(castClassFor(f));
    if (!set.slot.guard_idle || !RAW.get(set.slot.guard_idle)) throw new Error(`no clips for ${set.cls}`);
    const actor = new CastActor(lib, set, { name, fighter: null, live: false });
    equip(actor, f);
    actor.spec = f;
    return actor;
  } catch (e) {
    CAST.errors.push(`showcase: ${e && e.message}`);
    console.warn("[cast] showcase fighter could not be built:", e && e.message);
    return null;
  }
}

/**
 * bout.js hook for the joust riders (old seated bodies): the kit's contus /
 * cavalry shield under the new cast, null otherwise (the caller then builds
 * its procedural lance / shield). A missing file is listed, not hidden.
 */
export function castRiderKit(name) {
  if (!castIsNew()) return null;
  const o = kitObject(name, null);
  if (!o) { kitMissing({ id: "rider" }, "joust kit", name); return null; }
  return o;
}

let _bout = null;       // the bout view the last combat event came from

/**
 * THE GROUND FANS GO (new cast only). vfx.telegraph / vfx.cleaveArc draw the
 * red and gold wedges on the sand under every blow — with men who really wind
 * up and cut, that wedge IS the "it just has an ARC" the owner named. The two
 * drawing calls of this bout's vfx are wrapped so that under ?cast=new they
 * draw nothing (CAST.telegraphs = "all" or ?tele=all restores them); every
 * other vfx call, and the old cast, is untouched. The HUD's threat markers stay.
 */
function quietVfx(vfx) {
  if (!vfx || vfx.__castQuiet) return;
  vfx.__castQuiet = true;
  const quiet = () => castIsNew() && CAST.telegraphs !== "all";
  const tele = vfx.telegraph, arc = vfx.cleaveArc;
  if (typeof tele === "function") vfx.telegraph = function (...a) { if (quiet()) return undefined; return tele.apply(this, a); };
  if (typeof arc === "function") vfx.cleaveArc = function (...a) { if (quiet()) return null; return arc.apply(this, a); };
}

/** Route a combat event to the cast actors it concerns (bout.js onEvent). */
export function castEvent(bout, e) {
  if (!castIsNew() || !e) return;
  if (_bout !== bout) { _bout = bout; quietVfx(bout && bout.deps && bout.deps.vfx); }
  const get = (id) => { const r = id && bout.actors.get(id); return r && r.actor && r.actor.isCast ? r.actor : null; };
  switch (e.type) {
    case "hit": { const t = get(e.target), a = get(e.attacker); if (a) a.onLanded(); if (t) t.onHit(e, a); break; }
    case "block": { const t = get(e.target), a = get(e.attacker); if (t) t.onBlocked(e); if (a) a.rebound(); break; }
    case "parry": { const t = get(e.target), a = get(e.attacker); if (t) t.onParry(e); if (a) a.rebound(); break; }
    case "clash": { const a = get(e.a), b = get(e.b); if (a) a.rebound(); if (b) b.rebound(); break; }
    case "guard_break": case "shield_break": { const t = get(e.id); if (t) t._pendingStagger = "guard_break"; break; }
    default: break;
  }
}
