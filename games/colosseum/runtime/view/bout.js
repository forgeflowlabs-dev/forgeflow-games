// Colosseum — the sim -> view bridge.
//
// The combat simulation knows nothing about THREE, and that is deliberate: it
// is what makes the fight deterministic and networkable. The cost of that
// choice is that SOMETHING has to translate fighter state into things you can
// look at. This is that something, and it is the only file allowed to read the
// sim and write the scene.
//
// It does three jobs:
//   1. gives every combat Fighter a visible Actor, pooled and reused
//   2. drives that Actor's animation from the fighter's PHASE, not from
//      guesswork — a windup plays the attack wind, a stagger plays the hit,
//      death plays once and clamps
//   3. turns combat events into things on the sand: blood into the damage
//      layer, sparks off a parried blade, dust where someone dodges
//
// Keeping this one-directional (sim writes, view reads) is what stops the
// classic bug where a visual effect quietly changes gameplay.

import * as THREE from "three";
import { PHASE, FEEL } from "../sim/combat.js";
import { Actor, attachWeapon, makeGladius, makeScutum, makeTrident, makeLance } from "./actors.js";
import { makeWeapon } from "./props.js";
import { Equipment, findBone } from "./equipment.js";
import { spawnCastActor, castEvent, castRiderKit } from "./cast.js";
import { ARMATURA_ROSTER, BEAST_ROSTER } from "../data/roster.js";
import { damp, dampAngle, clamp } from "../core/util.js";

/**
 * Where in each attack clip the blade actually connects, as a fraction of the
 * clip's own duration.
 *
 * Measured by sampling the blade axis through each clip and testing it against
 * the sim's own hit cone — NOT off "peak hand extension", which is what the
 * first version of this comment claimed while shipping numbers that did not
 * match it. Every archetype ships byte-identical clips (one MD5 each across all
 * eight), so one table covers the roster.
 *
 * This is the number the view needs and never had — `grep` for
 * strikeframe|strike_frame|contactframe|impactframe|hitframe across the whole
 * game returned zero hits before this. Without it there is no way to line a
 * 3.2-second animation up with a 0.2-second windup, and the old code did not
 * try: it stretched the clip across the window and saturated its own clamp.
 */
const STRIKE_FRAC = {
  // RE-MEASURED against the clips themselves, by sampling the blade axis and
  // testing it against the sim's OWN hit cone (combat.js halfAngle 0.62 rad).
  //
  // The previous values were attributed to "peak hand extension" and were not
  // that. slash1 shipped at 0.365: a 200-sample sweep puts peak extension at
  // 0.41-0.44 by all four metrics (from hips, spine, shoulder, and forward of
  // hips), and 0.365 fell in the one narrow gap, 0.280-0.410, where the blade
  // is OUTSIDE the cone — so the sim resolved damage with the sword still
  // cocked back at bearing -143 deg, behind the fighter. At 0.42 it reads
  // bearing -12.1, elevation +3.5: forward and level.
  //
  // slash2 shipped at 0.435, which put the blade past the cone before ACTIVE
  // even opened; its true pass is 0.249.
  slash1: 0.414,
  slash2: 0.249,
  // Authored clips: the strike frame is DESIGNED, not excavated — thrust
  // punches level at f14/36, cleave passes the centreline at f22/43.
  // UNUSED while the slash pair stands in for them (see ATTACK_CLIP); kept so
  // the table is right again the day real thrust/cleave clips come back.
  thrust: 0.39,
  cleave: 0.51,
  attack: 0.400,   // beast lunge
  finisher: 0.500,
};

// Per-species beast files and clip vocabularies: assets/beasts/beasts.json
// (lane "beasts", 2026-11-30) is the source; keep the two in step. Every file
// faces +Z (the old cats faced sideways and walked crabwise). The cats carry
// authored stand_idle / flinch / death_side clips (the death ends lying on its
// side and is held there); the panther bout's animal is the leopard repaint of
// the old blue panther, the lion bout's is the lion (it showed a tiger), the
// aurochs is the rebuilt cow of the horse's pack. The roster's beast ids stay.
const _fa = new THREE.Vector3(), _fb = new THREE.Vector3(), _fc = new THREE.Vector3();
export const BEAST_FILES =Object.fromEntries(BEAST_ROSTER.filter((b) => b.asset).map((b) => [b.id, `assets/beasts/${b.asset}.glb`]));
/** The mount of every joust (tacked warhorse, bronze fittings kept metal). */
export const MOUNT_FILES = { warhorse: "assets/mounts/warhorse_tex.glb" };
const CAT = { idle: "stand_idle", walk: "Walk", run: "Run", attack: "Attack", hit: "flinch", death: "death_side" };
const BEAST_CLIPS = {
  tiger: CAT,
  lion: CAT,
  // the leopard's stalking walk; its pounce from the crouch is the attack
  panther: { idle: "stand_idle", walk: "walk stealthy", run: "run", attack: "jump regular", hit: "flinch", death: "death_side" },
  // The aurochs — same animal pack as the warhorse, so the clip names match
  // that convention. Headbutt IS the charge strike.
  bison: { idle: "Idle", walk: "Walk", run: "Gallop", attack: "Attack_Headbutt", hit: "Idle_HitReact_Left", death: "Death" },
};

// Quadrupeds are sized by BODY LENGTH (nose to tail-base), per species
// (beasts.json length_m). One hardcoded 2.05 m made every animal tiger-sized —
// an aurochs at house-cat scale is the opposite of the bout's promise.
const BEAST_LENGTH = { tiger: 2.05, panther: 1.8, lion: 2.2, bison: 2.7 };

// THE ANIMAL MEETS THE MAN WITH ITS HEAD, NOT ITS BELLY. The sim holds a beast
// about 0.8 m (centre to centre) from the man it fights, while these bodies
// reach 0.8 (leopard) to 1.75 m (aurochs, horns) in front of their own origin:
// measured in the rig, the tiger's, lion's and aurochs' heads and shoulders
// stood THROUGH the man. Each beast body is drawn shifted back along its own
// facing so its foremost point is BEAST_NOSE m ahead of the sim position: the
// sim point is where the forequarters are, the nose meets the man's chest.
const BEAST_NOSE = 0.55;
function registerBeast(actor) {
  const root = actor.root, model = actor.model;
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const v = new THREE.Vector3();
  let front = -Infinity;
  const pts = [];
  model.traverse((o) => {
    if (!o.isSkinnedMesh || !o.geometry || !o.geometry.attributes.position) return;
    const n = o.geometry.attributes.position.count;
    for (let i = 0; i < n; i += 3) {
      o.getVertexPosition(i, v);
      v.applyMatrix4(o.matrixWorld).applyMatrix4(inv);
      if (v.z > front) front = v.z;
      pts.push(v.x, v.y, v.z);
    }
  });
  const shift = isFinite(front) ? Math.max(0, front - BEAST_NOSE) : 0;
  model.position.z -= shift;
  actor.noseShift = +shift.toFixed(3);
  // The body capsule _keepBeastOut holds outside the men (root frame, + =
  // ahead): half-width = the barrel's (90th percentile of |x| over the trunk,
  // the middle of nose-to-tail-root), axis from one half-width behind the
  // nose to the tail root.
  if (isFinite(front)) {
    const nose = front - shift, len = actor.length || 2.0;
    const tailRoot = nose - len;
    const xs = [];
    for (let i = 0; i < pts.length; i += 3) {
      const z = pts[i + 2] - shift;
      if (z > tailRoot + 0.25 * len && z < nose - 0.3 * len) xs.push(Math.abs(pts[i]));
    }
    xs.sort((p, q) => p - q);
    const hw = xs.length ? xs[Math.floor(xs.length * 0.9)] : 0.25;
    actor.bodyHalfW = +clamp(hw, 0.12, 0.45).toFixed(3);
    // the head's own half-width, horns and mane included (the front 22 % of
    // the length): the aurochs' horns reach far wider than its muzzle
    const hx = [];
    for (let i = 0; i < pts.length; i += 3) if (pts[i + 2] - shift > nose - 0.22 * len) hx.push(Math.abs(pts[i]));
    hx.sort((p, q) => p - q);
    actor.headHalfW = +clamp(hx.length ? hx[Math.floor(hx.length * 0.85)] : actor.bodyHalfW * 0.62, 0.08, 0.4).toFixed(3);
    // THE BODY RIDES ITS BONES. The clips carry the body far from the root
    // (the cats' Attack leaps 1-1.9 m forward of it), so the keep-out is a
    // ball on every bone, sized by where the bone sits at rest: the head
    // (front 22 % of the length) gets the head's half-width, the trunk
    // (above 45 % of the height) the barrel's, the legs 8 cm, the tail none.
    const balls = [];
    model.traverse((o) => {
      if (!o.isBone) return;
      v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
      const z = v.z - shift;                          // (matrices are from before the shift)
      if (z < tailRoot + 0.05 * len) return;          // tail
      const r = z > nose - 0.22 * len ? actor.headHalfW : (v.y > actor.height * 0.45 ? actor.bodyHalfW : 0.08);
      balls.push({ bone: o, r: Math.min(r, 0.9 * Math.max(0.08, nose - z)) });   // (never past the nose)
    });
    actor.bodyBalls = balls;
    // THE LUNGE STAYS IN PLACE. The cats' Attack carries the whole body 1-1.9 m
    // forward of the root, but the sim strikes from 0.8-1.3 m: played as
    // authored, the lion landed ON the man, legs either side of him, where no
    // sideways push can free them. The trunk bone (nearest the barrel's middle
    // at rest) gives the clip's forward drift; the body is drawn that much
    // further back (forward drift only), so the strike reaches the man and stops.
    const midP = new THREE.Vector3(0, actor.height * 0.55, (nose + tailRoot) / 2);
    let best = null, bd = Infinity;
    model.traverse((o) => {
      if (!o.isBone) return;
      v.setFromMatrixPosition(o.matrixWorld).applyMatrix4(inv);
      v.z -= shift;
      const d = v.distanceTo(midP);
      if (d < bd) { bd = d; best = o; }
    });
    if (best) {
      v.setFromMatrixPosition(best.matrixWorld).applyMatrix4(inv);
      actor.trunkBone = best;
      actor.trunkRestZ = v.z - shift;
      actor.modelBaseZ = model.position.z;
      actor.lungeComp = 0;
    }
    actor.bodyFront = +(nose - actor.bodyHalfW).toFixed(3);
    actor.bodyBack = +(tailRoot + actor.bodyHalfW * 0.5).toFixed(3);
  }
  return shift;
}

// ---------------------------------------------------------------------------
// WOUNDS ON THE BODY. The sim has tracked four-zone wounds all along and the
// fighter stayed pristine while a blood pool spread under him — the audit's
// "clean bodies" gap, and the RTF feature veterans still cite. Each wound
// level attaches one dark clotted patch to the zone's bone (the same
// bone-attachment idea the armour uses), so damage accumulates VISIBLY and
// reads at gameplay distance. Cleared with the actor at bout end.
// ---------------------------------------------------------------------------
const WOUND_ANCHORS = {
  head: { bone: /^Head$/i, offsets: [[0.07, 0.02, 0.05], [-0.06, 0.05, 0.03], [0.02, 0.09, -0.05]] },
  torso: { bone: /^Spine01$/i, offsets: [[0.09, 0.05, 0.1], [-0.1, -0.02, 0.09], [0.03, 0.1, -0.11]] },
  arms: { bone: /^RightForeArm$/i, offsets: [[0.03, 0.1, 0.03], [-0.02, 0.18, -0.02], [0.03, 0.05, -0.03]] },
  legs: { bone: /^RightUpLeg$/i, offsets: [[0.05, 0.15, 0.04], [-0.04, 0.28, 0.03], [0.04, 0.08, -0.05]] },
};
const WOUND_MAT = new THREE.MeshStandardMaterial({
  color: 0x4a0d08, roughness: 0.55, metalness: 0.05, name: "wound",
});

function makeWoundPatch(scale = 1) {
  const geo = new THREE.SphereGeometry(0.045 * scale, 7, 5);
  geo.scale(1, 0.45, 1);
  const m = new THREE.Mesh(geo, WOUND_MAT);
  m.name = "wound_patch";
  return m;
}

/** The rope dome an entangled fighter wears — one wireframe mesh, no cost. */
function makeNetDome() {
  const geo = new THREE.SphereGeometry(0.95, 9, 5, 0, Math.PI * 2, 0, Math.PI * 0.55);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x6b5636, wireframe: true, transparent: true, opacity: 0.55, depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.name = "net_dome";
  m.scale.set(1, 1.75, 1);
  m.position.y = 0.12;
  return m;
}

// Scratch for the exhaustion lean — per-frame, never allocated in the loop.
const _leanQ = new THREE.Quaternion();
const _leanRight = new THREE.Vector3();

// Scratch for _clearOfCorpses / _keepBeastOut — per-frame, never allocated in the loop.
const _clrV = new THREE.Vector3();
/** A man's body for _keepBeastOut: bone-to-bone segments with a radius (m),
 *  each sampled at its two ends and its middle. The forearms and hands carry
 *  the guard 0.3-0.5 m in front of the chest, where the animal's head
 *  arrives first. */
const MAN_SEGS = [
  ["Hips", "Spine2", 0.17], ["Spine2", "Neck", 0.16], ["Neck", "HeadTop_End", 0.12],
  ["LeftUpLeg", "LeftLeg", 0.1], ["LeftLeg", "LeftFoot", 0.08], ["RightUpLeg", "RightLeg", 0.1], ["RightLeg", "RightFoot", 0.08],
  ["LeftArm", "LeftForeArm", 0.08], ["LeftForeArm", "LeftHand", 0.07], ["RightArm", "RightForeArm", 0.08], ["RightForeArm", "RightHand", 0.07],
].map(([p, q, r]) => ["mixamorig" + p, "mixamorig" + q, r]);
const _clrW = new THREE.Vector3();
const _lanceX = new THREE.Vector3(), _lanceM = new THREE.Matrix4();
/** The live BoutView (one at a time): CombatCamera asks it what stands
 *  between the lens and the target. */
let _liveView = null;
const _occA = new THREE.Vector3(), _occB = new THREE.Vector3(), _occInv = new THREE.Matrix4();

// Scratch for _seatRider — per-frame, never allocated in the loop.
const _tmpRight = new THREE.Vector3();
const _tmpFwd = new THREE.Vector3();
const _tmpQ = new THREE.Quaternion();
const _tmpPQ = new THREE.Quaternion();
const _tmpQ2 = new THREE.Quaternion(), _couchWant = new THREE.Vector3();   // the couched lance arm (_couchArm)

/** Which procedural weapon mesh a weapon id gets. */
const WEAPON_MESH = {
  gladius: makeGladius, spatha: makeGladius, sica: makeGladius,
  dimachaerus: makeGladius, trident: makeTrident, hasta: makeTrident,
  // The practice sword reuses the gladius mesh — same shape, same length; the
  // difference is that it is oak, which the vertex colours carry.
  rudis: makeGladius,
};

/**
 * (v72) THE HIT-STOP LETS GO OVER 70 ms, not in one frame. A man in hit-stop plays his clip at 0.04x; the
 * frame it ended jumped straight back to 1x, and the blade (or the flinch) covered up to ~1.5-2.4x the
 * distance it moved in the frames either side - a visible pop at the player's camera (tools/rig/v72_pop.mjs,
 * shots/v72cc/pop_*.json). Now the clip's rate eases 0.04 -> 1 (smoothstep) over HIT_STOP_EASE s after
 * the sim's hit-stop ends. View only: the sim's hit-stop and every timing are unchanged.
 */
const HIT_STOP_EASE = 0.07;
function hitStopScale(rec, f, dt) {
  if (f.hitStop > 0) { rec._hsK = 0; return 0.04; }
  if (rec._hsK === undefined || rec._hsK >= 1) { rec._hsK = 1; return 1; }
  rec._hsK = Math.min(1, rec._hsK + dt / HIT_STOP_EASE);
  const k = rec._hsK;
  return 0.04 + 0.96 * k * k * (3 - 2 * k);
}

export class BoutView {
  /**
   * @param {THREE.Scene} scene
   * @param {object} libs { fighter, beasts: {id: lib} }
   * @param {object} deps { sand, crowd, gates, hypogeum, vfx }
   */
  constructor(scene, libs, deps = {}) {
    _liveView = this;              // CombatCamera reads the player's shield through this (same module)
    this.scene = scene;
    this.libs = libs;
    this.deps = deps;
    this.actors = new Map();       // fighterId -> { actor, fighter, equipment }
    this.corpses = [];
    this.introQuick = 0;           // (v71) s of the entry skipped for a returning player (CAM.intro.quick; boot.js)
    this._lastPhase = new Map();
    this._attackFlip = new Map();
    // fighter id -> { clip, until } — how much real time is left in the swing
    // that is currently playing, so RECOVER can hold it to its follow-through.
    this._swing = new Map();
  }

  // -- population -----------------------------------------------------------

  /**
   * Give a combat Fighter a body. Beasts use their own library; humans get the
   * gladiator body plus visible kit derived from their loadout.
   */
  spawn(fighter, role = "opponent") {
    if (this.actors.has(fighter.id)) return this.actors.get(fighter.id);

    let actor;
    if (fighter.isBeast) {
      // per-species clip vocabularies — staged files name their clips
      // differently, and the tiger map on a panther plays nothing.
      fighter._clipMap = BEAST_CLIPS[fighter.beast && fighter.beast.id] || BEAST_CLIPS.tiger;
    }
    if (fighter.mounted && fighter.mountId) {
      // A RIDER IS A COMPOSITE: the horse is the Actor the sim drives (pos,
      // facing, gallop), and the rider's body sits in the saddle as a child of
      // the horse's root, animated by its own mixer. The joust sim owns both
      // riders; Combat never runs while they are mounted.
      const mlib = this.libs.mounts && this.libs.mounts[fighter.mountId];
      const rlib = (fighter.armaturaId && this.libs.armaturae && this.libs.armaturae[fighter.armaturaId])
        || (this.libs.armaturae && this.libs.armaturae.eques) || this.libs.fighter;
      if (!mlib || !rlib) return null;
      actor = new Actor(mlib, {
        length: 2.35, name: fighter.id + "_mount", restClip: "idle",
        clipMap: { idle: "Idle", walk: "Walk", run: "Gallop", death: "Death", hit: "Idle_HitReact_Left" },
      });
      const rider = new Actor(rlib, { height: 1.82, name: fighter.id });
      const rec0 = {};
      // Saddle: MEASURED off the live rig, not guessed. The warhorse's Back
      // bone sits at local (0, 1.25, -0.58) with the neck base at (0, 1.16,
      // +0.60), so the seat is the top of that line just behind the withers.
      // The rider actor's origin is at his FEET and no seated clip exists, so
      // he is sunk to put his hips at saddle height — legs clip the barrel at
      // close range, which is the honest price of no riding pose yet (flagged),
      // and reads correctly at gameplay distance. The first guess (height*0.72
      // = y 1.43) floated him a forearm above the horse.
      // Seated: _seatRider folds the legs, so the root (at the feet-frame)
      // sinks until the pelvis meets the saddle line at ~1.25.
      rider.root.position.set(0, 0.34, 0.10);
      actor.root.add(rider.root);
      rider.play("idle");
      // The couched lance. A fixed pitch is tolerable here because the joust
      // uses ONE rider body; the per-bone-roll solves stay off (the guard
      // po se memos are nulled so _swordGuard/_guardPose skip these arms).
      // (under the new cast the Blender-made contus and cavalry shield of
      // assets/props/kit: same grip-at-origin, point-along-+Y frame as makeLance)
      rec0.lance = attachWeapon(rider, castRiderKit("contus") || makeLance(), { palm: 0.05, rotation: [Math.PI / 2 - 0.10, 0, 0.10] });
      // (the board sits IN FRONT of the left fist, which holds its loop from
      // behind: dropped on the hand it showed the open hand through the face)
      const shieldMesh = castRiderKit("cavalry") || makeScutum({ w: 0.46, h: 0.48, curve: 0.11 });
      shieldMesh.position.z += 0.19;       // (its grip loop, 0.108 m behind the face, then sits 8 cm ahead of the wrist: in the fingers)
      attachWeapon(rider, shieldMesh, {
        bone: /LeftHand|Hand_L/i, palm: 0.04, align: "shield",
      });
      rider._swordMount = null;
      rider._shieldArm = null;
      actor.pos.set(fighter.x, 0, fighter.z);
      actor.facing = fighter.facing;
      actor.visualFacing = fighter.facing;
      actor.play("idle");
      this.scene.add(actor.root);
      const rec = { actor, rider, fighter, role, mounted: true, lance: rec0.lance };
      this.actors.set(fighter.id, rec);
      this._buildTilt();
      return rec;
    }
    if (fighter.isBeast) {
      const lib = this.libs.beasts && (this.libs.beasts[fighter.beast?.id] || this.libs.beasts.tiger);
      if (!lib) return null;
      // (measured and grounded in its standing idle: "Idle" matched the cats'
      // lying-down clip by substring)
      actor = new Actor(lib, {
        length: BEAST_LENGTH[fighter.beast?.id] || 2.05, name: fighter.id, restClip: "idle",
        clipMap: fighter._clipMap || BEAST_CLIPS.tiger,
      });
      registerBeast(actor);
    } else if ((actor = spawnCastActor(fighter))) {
      // THE NEW CAST (?cast=new): body, clips and kit come from view/cast.js.
      // spawnCastActor returns null under ?cast=old (the default) and whenever
      // a cast body is missing, and the old path below runs untouched.
    } else {
      // Each armatura has its OWN generated body — a retiarius is bare-chested
      // with a shoulder guard, a crupellarius is encased in iron. Falling back
      // to a shared body only happens if that armatura has not been generated.
      const lib = (fighter.armaturaId && this.libs.armaturae && this.libs.armaturae[fighter.armaturaId])
        || this.libs.fighter;
      if (!lib) return null;
      actor = new Actor(lib, { height: 1.82, name: fighter.id });
      // Visible kit straight from the sim's loadout — what the fight uses is
      // what you see.
      const eq = new Equipment(actor);
      const arm = ARMATURA_ROSTER[fighter.armaturaId] || null;
      eq.applyLoadout({ armour: fighter.armour, crestColor: arm ? arm.helmetCrest : 0x8e2f22 });
      actor.equipment = eq;

      const maker = WEAPON_MESH[fighter.weaponId] || makeGladius;
      // Prop-backed blade when its GLB is streamed in, procedural otherwise.
      attachWeapon(actor, makeWeapon(fighter.weaponId, maker), { palm: 0.055 });
      if (fighter.shieldId && fighter.shieldId !== "none") {
        const small = fighter.shieldId === "parmula";
        attachWeapon(actor, makeScutum(small ? { w: 0.46, h: 0.48, curve: 0.11 } : {}), {
          bone: /LeftHand|Hand_L/i, palm: 0.04, align: "shield",
        });
      }
    }

    actor.pos.set(fighter.x, 0, fighter.z);
    actor.facing = fighter.facing;
    actor.visualFacing = fighter.facing;
    actor.play("idle");
    this.scene.add(actor.root);

    const rec = { actor, fighter, role };
    this.actors.set(fighter.id, rec);
    return rec;
  }

  despawn(id) {
    const rec = this.actors.get(id);
    if (!rec) return;
    rec.actor.dispose();
    // A mounted rec is TWO actors: the horse (rec.actor) and the rider. While seated the rider's
    // root is a child of the horse and leaves with it, but an UNHORSED rider was re-parented to
    // the scene (_driveMounted) - disposing only the horse left the fallen rider lying on the sand
    // in every later bout (critic 2, blocker: g1/v1 openings and the joust replay).
    if (rec.rider) rec.rider.dispose();
    this.actors.delete(id);
  }

  clear() {
    for (const id of [...this.actors.keys()]) this.despawn(id);
    this.corpses.length = 0;
    if (this._tilt) { this._tilt.removeFromParent(); this._tilt = null; }
    if (this._ground) { for (const m of this._ground.values()) m.removeFromParent(); this._ground.clear(); }
  }

  // -- per-frame ------------------------------------------------------------

  /**
   * @param {number} dt        real seconds
   * @param {number} timeScale sim time-scale (kill slow-motion). The sim has
   *   ALREADY scaled its own step by this; the mixer had not, so during the
   *   1.05 s slow-motion the sim ran at 0.35x while every body animated at
   *   1.0x — a 2.9x desync at the exact moment the camera drops to 1.9 m to
   *   watch the kill. Both of the game's impact features were implemented and
   *   invisible.
   */
  update(dt, timeScale = 1) {
    this._timeScale = timeScale;      // the ceremony drive needs it too
    if (this._pools && this._pools.length && this.deps.sand) {
      const STAMPS = [[0.6, 0.55, 0.6], [1.4, 0.85, 0.5], [2.6, 1.15, 0.45]];
      for (let i = this._pools.length - 1; i >= 0; i--) {
        const p = this._pools[i];
        p.t += dt;
        if (p.next < STAMPS.length && p.t >= STAMPS[p.next][0]) {
          const [, r, str] = STAMPS[p.next++];
          this.deps.sand.splat(p.x, p.z, r, "blood", str);
        }
        if (p.next >= STAMPS.length) this._pools.splice(i, 1);
      }
    }
    for (const rec of this.actors.values()) {
      const f = rec.fighter;
      const a = rec.actor;

      // CEREMONY BEATS ARE CHOREOGRAPHED, NOT IDLED THROUGH. The AAA audit's
      // finding: 4.4 s of ENTRY, the salute, and the verdict were text
      // banners over motionless bodies. boot feeds the match state in via
      // `this.ceremony`; during those beats the view drives the bodies
      // itself (walk-in from the gates, salute to the box, the victor's
      // raised weapon) and hands back to the sim untouched at FIGHT.
      if (this.ceremony && this._ceremonyDrive(rec, dt)) continue;

      // Position and facing come straight from the sim.
      a.pos.set(f.x, 0, f.z);
      a.facing = f.facing;
      // A BEAST RUNS WHERE IT IS GOING. The sim keeps an animal's facing on
      // its man while it circles and backs off (measured on the leopard: its
      // run played 70-85 deg off its path, a cat running crabwise). Moving
      // faster than a walk, out of a lunge, its body turns onto its path;
      // in the wind-up and the strike it faces the man again.
      if (f.isBeast && f.alive && f.phase !== PHASE.WINDUP && f.phase !== PHASE.ACTIVE) {
        const sp = Math.hypot(f.vx || 0, f.vz || 0);
        if (sp > 0.9) a.facing = f.facing + _wrapPi(Math.atan2(f.vx, f.vz) - f.facing) * clamp((sp - 0.9) / 1.0, 0, 1);
        // A BIG CAT STANDING OFF STANDS SIDE-ON. Squared up to the man and
        // seen from behind him, a standing leopard or lion is all chest, mane
        // and forelegs — it read as an animal sitting up on its haunches
        // (critic, t3/v3). Standing (slower than a walk) out of the strike,
        // its body turns 32 deg off the line, to the side it last circled
        // toward, so its flank and four legs show; the wind-up squares it up.
        const turnTo = sp < 0.6 && (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER) ? 0.56 : 0;
        if (sp > 0.6) rec._idleSide = Math.sign(_wrapPi(Math.atan2(f.vx, f.vz) - f.facing)) || rec._idleSide || 1;
        rec._idleTurn = (rec._idleTurn || 0) + (turnTo * (rec._idleSide || 1) - (rec._idleTurn || 0)) * Math.min(1, dt * 3);
        a.facing += rec._idleTurn;
      } else if (f.isBeast && f.alive && rec._idleTurn) {
        rec._idleTurn *= 1 - Math.min(1, dt * 10);            // squared up for the strike, quickly
        a.facing += rec._idleTurn;
      }
      if (f.isBeast && f.alive) this._keepBeastOut(rec, dt);
      a.speed = f.speed;
      // The guard pose reads this: which line the shield actually covers.
      a.blockDir = f.blocking ? f.blockDir : null;

      if (rec.mounted) { this._driveMounted(rec, dt); continue; }
      this._driveAnimation(rec, dt);
      // (pool stamps are advanced once per update(), outside this loop)
      // Telegraphs ride their attacker (the lunge moves him during windup)
      // and die the moment the swing does.
      if (this.deps.vfx) {
        if (f.phase === PHASE.WINDUP) {
          this.deps.vfx.moveTelegraph(f.id, f.x, f.z, f.facing);
          // the fill is the sim's own progress through THIS blow (its tempo,
          // its delayed hold, its hit-stop): full on the impact tick
          const sw = rec._swingRec;
          if (sw && sw.seq === (f.swingSeq || 0)) this.deps.vfx.teleSync(f.id, windupProgress(sw, f.phaseT));
        }
        else if (f.phase === PHASE.ACTIVE) this.deps.vfx.resolveTelegraph(f.id);
        else if (f.phase === PHASE.STAGGER || f.phase === PHASE.IDLE) this.deps.vfx.killTelegraph(f.id);
        // The net cast's cone rides its caster the same way a swing's does.
        if (f.netWindupT > 0) this.deps.vfx.moveTelegraph(`net_${f.id}`, f.x, f.z, f.facing);
      }
      // ENTANGLED: a rope dome hangs on the body for the duration — the
      // sim's netT is the truth (survives event loss), the slow spin sells
      // the mesh settling.
      if (f.netT > 0) {
        if (!rec._netMesh) {
          rec._netMesh = makeNetDome();
          a.root.add(rec._netMesh);
        }
        rec._netMesh.rotation.y += dt * 0.5;
      } else if (rec._netMesh) {
        rec._netMesh.removeFromParent();
        rec._netMesh = null;
      }
      // A fighter in hit-stop is FROZEN in the sim (combat.js:218 returns
      // early with speed 0). Freezing the mixer too is what turns a hit from
      // a number into a felt impact — 0.04 rather than 0 so the pose still
      // settles a hair instead of hard-locking, which reads as a dropped frame.
      //
      // THE DEAD FALL AT FULL SPEED. A corpse is never frozen on impact and
      // never slowed: the sim clears the victim's hit-stop on the kill, and
      // the death clip runs at 1x from the frame of death even while the
      // kill's slow-motion holds everyone else at 0.35x — it is the one thing
      // the slowed camera is there to watch, and a 3 s clip at 0.35x would
      // leave the man upright through most of the verdict.
      const ts = !f.alive ? 1 : hitStopScale(rec, f, dt) * timeScale;
      a.update(dt * ts, f.speed);

      // Wounds accumulate on the body; exhaustion bends it. Both run AFTER
      // the mixer has written this frame's pose.
      this._syncWounds(rec);
      this._exhaustLean(rec, dt);
      // the blade's wake (PD-07): late wind-up through the strike
      if (a.isCast && this.deps.vfx && this.deps.vfx.trail && f.alive) {
        const w = a.trailWeight();
        if (w > 0.01 && a.bladeWorld(_fa, _fb)) this.deps.vfx.trail(f.id, _fa, _fb, w, a._ovr && a._ovr.move === "heavy");
      }
    }
    this._contactFx();
  }

  /** Queue a contact effect: resolved after this frame's poses (_contactFx). */
  _fx(q) { (this._fxq || (this._fxq = [])).push(q); }

  /**
   * THE CONTACT IS WHERE THE STEEL IS (PD-07 "Block clang": "at the real
   * contact point ... not the midpoint between the two men"). Run after every
   * body has its pose for this frame: the attacker's blade tip against the
   * defender's guard (shield boss or blade) for a block / parry / clash, the
   * hit zone of the body for a hit, the blood leaving along the cut.
   */
  _contactFx() {
    const Q = this._fxq;
    if (!Q || !Q.length) return;
    const vfx = this.deps.vfx;
    this._fxq = [];
    if (!vfx) return;
    const L = this.fxLog || (this.fxLog = []);
    for (const q of Q) {
      L.push({ kind: q.kind, att: q.att, tgt: q.tgt, at: +performance.now().toFixed(1) });
      if (L.length > 120) L.shift();
      const A = q.att ? this.actors.get(q.att) : null, D = q.tgt ? this.actors.get(q.tgt) : null;
      const a = A && A.actor && A.actor.isCast ? A.actor : null, d = D && D.actor && D.actor.isCast ? D.actor : null;
      const hasTip = a && a.bladeWorld(_fa, _fb);
      // direction of the blow (attacker -> defender)
      let dx = 0, dz = 1;
      if (A && D) { dx = D.fighter.x - A.fighter.x; dz = D.fighter.z - A.fighter.z; }
      else if (q.e && q.e.castDir != null) { dx = Math.sin(q.e.castDir); dz = Math.cos(q.e.castDir); }
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (q.kind === "block" || q.kind === "parry" || q.kind === "clash") {
        if (d) d.guardWorld(_fc); else _fc.set(D ? D.fighter.x : 0, 1.15, D ? D.fighter.z : 0);
        // the point on the guard the blade met: between the tip and the guard
        if (hasTip) _fc.lerp(_fb, q.kind === "parry" || q.kind === "clash" ? 0.5 : 0.35);
        const parry = q.kind !== "block";
        // sparks reflect back off the guard toward the attacker, spread wide
        vfx.sparksDir(_fc, -dx, -dz, parry ? 22 : 14, parry ? 1.1 : 0.8);
        vfx.flash(_fc, parry ? 0.42 : 0.3, parry ? 0.14 : 0.08, parry ? 0xfff6dc : 0xffe2b0);
        this.lastContact = { kind: q.kind, x: +_fc.x.toFixed(3), y: +_fc.y.toFixed(3), z: +_fc.z.toFixed(3) };
      } else if (q.kind === "hit") {
        // the zone the blade reached: the tip, pulled onto the body
        if (d) {
          const zone = q.e.zone === "head" ? "mixamorigHead" : q.e.zone === "legs" ? "mixamorigLeftUpLeg" : q.e.zone === "arms" ? "mixamorigRightForeArm" : "mixamorigSpine2";
          d.bonePoint(zone, _fc);
          if (hasTip && _fb.distanceTo(_fc) < 0.6) _fc.lerp(_fb, 0.35);
        } else _fc.set(q.e.x, 1.1, q.e.z);
        // the blood leaves along the cut: across the body for a side cut,
        // straight through for a thrust or an overhead
        const side = q.e.side === "r2l" ? 1 : q.e.side === "l2r" ? -1 : 0;
        const bx = dx * 0.7 + (-dz) * side * 0.7, bz = dz * 0.7 + dx * side * 0.7;
        if (q.blunt) vfx.flash(_fc, 0.18, 0.06, 0xfff0dc);         // a wooden blade: a knock, no blood
        else vfx.bloodDir(_fc, bx, bz, q.weight || 1);
        if (q.weight >= 1.1 && !q.blunt) vfx.flash(_fc, 0.22, 0.06, 0xffd0b0);
        this.lastContact = { kind: "hit", x: +_fc.x.toFixed(3), y: +_fc.y.toFixed(3), z: +_fc.z.toFixed(3) };
      } else if (q.kind === "kick") {
        if (d) d.bonePoint(q.e.guarded ? "mixamorigLeftForeArm" : "mixamorigSpine1", _fc); else _fc.set(q.e.x, 1.0, q.e.z);
        vfx.dust(_fc.clone().setY(0.6), 0.5);
        if (q.e.guarded) vfx.sparksDir(_fc, -dx, -dz, 8, 0.6);
      } else if (q.kind === "guard_break") {
        if (d) d.guardWorld(_fc); else _fc.set(0, 1.1, 0);
        vfx.sparksDir(_fc, -dx, -dz, 30, 1.2);
        vfx.flash(_fc, 0.5, 0.16, 0xfff0d0);
        vfx.dust(_fc.clone().setY(0.3), 0.8);
      }
    }
  }

  /**
   * THE ANIMAL'S BODY STAYS OUTSIDE THE MAN'S. The sim treats a beast as a
   * point held ~0.8 m from its man, but the drawn body is a 1.8-2.7 m long
   * barrel that turns onto its path when it runs: circling, charging past or
   * backing off, its flank and head swept through his legs and torso (the
   * aurochs worst, the man standing inside the bull; critic, t3/g2/v3/c2).
   * The drawn body is a capsule along its facing — from just behind the nose
   * (registerBeast's bodyFront) to the tail root (bodyBack), half-width
   * bodyHalfW — and every living man is a 0.28 m column. Where they overlap
   * the drawn animal is moved out along the shortest way; the nose can still
   * meet the chest in a strike, nothing passes through. View only: the sim's
   * position, the hits and the camera are untouched.
   */
  _keepBeastOut(rec, dt) {
    const a = rec.actor;
    if (a.bodyHalfW == null) return;
    // the men's bodies: their key joints as balls (last frame's pose — one
    // frame late is invisible, a stale-free pose would need a second pass)
    const P = this._menPts || (this._menPts = []);
    P.length = 0;
    for (const o of this.actors.values()) {
      const h = o.fighter;
      if (o === rec || h.isBeast || !h.alive || o.mounted) continue;
      if (Math.hypot(h.x - a.pos.x, h.z - a.pos.z) > 4.5) continue;
      const bones = o.actor.bones;
      let got = 0;
      if (bones && bones.get) {
        for (const [n, m, r] of MAN_SEGS) {
          const b = bones.get(n), c = bones.get(m);
          if (!b || !c) continue;
          _clrV.setFromMatrixPosition(b.matrixWorld);
          _clrW.setFromMatrixPosition(c.matrixWorld);
          P.push(_clrV.x, _clrV.y, _clrV.z, r,
            (_clrV.x + _clrW.x) * 0.5, (_clrV.y + _clrW.y) * 0.5, (_clrV.z + _clrW.z) * 0.5, r,
            _clrW.x, _clrW.y, _clrW.z, r);
          got++;
        }
      }
      if (!got) { P.push(h.x, 0.5, h.z, 0.28, h.x, 1.2, h.z, 0.28); }       // (old cast: a column)
    }
    // the animal: a ball on each of its bones, where last frame's pose put
    // them, moved by (this frame's sim point - last frame's drawn root): the
    // set as it would stand at the sim point with no push
    const B = this._beastPts || (this._beastPts = []);
    B.length = 0;
    let mx = a.pos.x - a.root.position.x, mz = a.pos.z - a.root.position.z;
    if (a.trunkBone) {
      _clrV.setFromMatrixPosition(a.trunkBone.matrixWorld);
      const lx = _clrV.x - a.root.position.x, lz = _clrV.z - a.root.position.z;
      const rs = Math.sin(a.root.rotation.y), rc = Math.cos(a.root.rotation.y);
      const drift = (lx * rs + lz * rc) - a.lungeComp - a.trunkRestZ;     // the clip's own forward drift
      const want = -clamp(drift, 0, 2.2);
      const prev = a.lungeComp;
      a.lungeComp += (want - a.lungeComp) * Math.min(1, (dt || 0.016) * 40);
      a.model.position.z = a.modelBaseZ + a.lungeComp;
      // the balls below are last frame's: move them by this frame's change
      mx += Math.sin(a.facing) * (a.lungeComp - prev); mz += Math.cos(a.facing) * (a.lungeComp - prev);
      rec.lungeComp = +a.lungeComp.toFixed(3);
    }
    for (const bb of a.bodyBalls || []) {
      _clrV.setFromMatrixPosition(bb.bone.matrixWorld);
      if (_clrV.y - bb.r > 1.95) continue;
      B.push(_clrV.x + mx, _clrV.z + mz, bb.r, _clrV.y);          // (root and bones both carry last frame's push)
    }
    let ox = 0, oz = 0, worst = 0;
    for (let pass = 0; pass < 12 && P.length && B.length; pass++) {
      let moved = false, bestK = 0, kx = 0, kz = 0;
      for (let j = 0; j < B.length; j += 4) {
        const bx = B[j] + ox, bz = B[j + 1] + oz, br = B[j + 2], by = B[j + 3];
        for (let i = 0; i < P.length; i += 4) {
          const py = P[i + 1], pr = P[i + 3];
          if (Math.abs(py - by) > br + pr + 0.25) continue;         // well above or below this ball
          let dx = bx - P[i], dz = bz - P[i + 2];
          const d = Math.hypot(dx, dz), need = br + pr;
          if (d >= need) continue;
          if (d < 1e-3) { dx = Math.cos(a.facing); dz = -Math.sin(a.facing); } else { dx /= d; dz /= d; }
          const k = need - d;
          if (k > bestK) { bestK = k; kx = dx; kz = dz; }
          moved = true;
        }
      }
      if (!moved) break;
      // the deepest overlap first, all the way out; the next pass takes the rest
      ox += kx * bestK; oz += kz * bestK;
      worst = Math.max(worst, bestK);
    }
    if (ox * ox + oz * oz > 2.25) { const l = Math.hypot(ox, oz) / 1.5; ox /= l; oz /= l; }   // never more than 1.5 m
    // out at once (a lunge must not sink in for a few frames), back in
    // eased, so a sword arm sweeping past does not shake the animal
    const ps = rec._push || (rec._push = { x: 0, z: 0 });
    const grow = ox * ox + oz * oz > ps.x * ps.x + ps.z * ps.z;
    const kk = Math.min(1, (dt || 0.016) * (grow ? 60 : 8));
    ps.x += (ox - ps.x) * kk; ps.z += (oz - ps.z) * kk;
    a.pos.x += ps.x; a.pos.z += ps.z;
    rec.beastPush = +Math.hypot(ps.x, ps.z).toFixed(3);
    if (worst > (rec.beastPushMax || 0)) rec.beastPushMax = +worst.toFixed(3);
  }

  /** Attach a clotted patch per wound level per zone — see WOUND_ANCHORS. */
  _syncWounds(rec) {
    const f = rec.fighter;
    if (f.isBeast || !f.wounds) return;
    rec._wounds = rec._wounds || { head: 0, torso: 0, arms: 0, legs: 0 };
    for (const zone in WOUND_ANCHORS) {
      const lvl = Math.min(3, f.wounds[zone] | 0);
      while (rec._wounds[zone] < lvl) {
        const n = rec._wounds[zone]++;
        const spec = WOUND_ANCHORS[zone];
        const bone = findBone(rec.actor.model, spec.bone);
        if (!bone) { rec._wounds[zone] = lvl; break; }
        bone.updateWorldMatrix(true, false);
        _tmpQ.identity();
        const s = new THREE.Vector3();
        bone.matrixWorld.decompose(new THREE.Vector3(), _tmpQ, s);
        const counter = s.x > 1e-4 ? 1 / s.x : 1;
        const m = makeWoundPatch(1 + n * 0.35);
        const o = spec.offsets[Math.min(n, spec.offsets.length - 1)];
        m.position.set(o[0] * counter, o[1] * counter, o[2] * counter);
        m.scale.setScalar(counter);
        bone.add(m);
      }
    }
  }

  /**
   * The gassed fighter BENDS — a small forward pitch plus a breathing sway,
   * applied additively after the mixer so every rig keeps its own pose. The
   * axis is the actor's world RIGHT expressed in the bone's frame (Meshy
   * bone rolls are arbitrary, so a bone-local X pitch would tip a different
   * way on every body). Suppressed mid-swing; eases in and out.
   */
  _exhaustLean(rec, dt) {
    const f = rec.fighter;
    if (f.isBeast || !f.alive || rec.mounted) return;
    if (rec._spine === undefined) rec._spine = findBone(rec.actor.model, /^Spine02$/i) || null;
    if (!rec._spine) return;
    const gassed = f.stamina < FEEL.exhaustedThreshold &&
      f.phase !== PHASE.WINDUP && f.phase !== PHASE.ACTIVE;
    const target = gassed ? 0.12 : 0;
    rec._lean = (rec._lean || 0) + (target - (rec._lean || 0)) * Math.min(1, dt * 2.5);
    if (rec._lean > 0.004) {
      const breathe = Math.sin(performance.now() * 0.005) * 0.025 * (rec._lean / 0.12);
      _leanRight.set(Math.cos(rec.actor.facing), 0, -Math.sin(rec.actor.facing));
      rec._spine.getWorldQuaternion(_tmpQ).invert();
      _leanRight.applyQuaternion(_tmpQ).normalize();
      _leanQ.setFromAxisAngle(_leanRight, rec._lean + breathe);
      rec._spine.quaternion.multiply(_leanQ);
    }
  }

  /**
   * Drive one actor through a ceremony beat. Returns true if this actor was
   * handled (the caller skips the sim-mirror path for this frame).
   *
   * ENTRY: walk in from the gate — the player's side through the Porta
   * Triumphalis, the opposition through the far mouth — arriving settled on
   * the sim's own marks a beat before the horn. SALUTE: face the editor's
   * box and raise the guard once. VERDICT: the survivor turns to the box and
   * raises the blade overhead (the slow cleave windup reads as triumph at
   * every camera distance). Beasts and mounts keep their own language; the
   * dead keep dying.
   */
  _ceremonyDrive(rec, dt) {
    const c = this.ceremony;
    const f = rec.fighter, a = rec.actor;
    if (!c || rec.mounted || f.isBeast || !f.alive) return false;

    // A virtual editor's box on the north rim — the salute's audience.
    const boxFacing = Math.atan2(0 - f.x, 24 - f.z);

    if (c.state === "entry") {
      if (!rec._entry) {
        const gate = f.team === 0 ? "triumphalis" : "libitinaria";
        const gp = this.deps.gates ? this.deps.gates.entryPoint(gate, 2.2) : null;
        // FINISH LANE (2026-12-07): the walk is joined part of the way in (CAM.intro.walkFrom of the
        // gate -> mark path already behind him): from the gate mouths the two men stood ~50 m apart and the
        // opening shot that holds both drew them ~20 px tall for 4-6 s (critic). Both still walk in.
        // (v71) THE RETURNING PLAYER'S ENTRANCE (this.introQuick > 0: boot.js starts the entry that many
        // seconds in): a shorter walk, joined closer to the mark, over CAM.intro.quick.walk s.
        const Q = this.introQuick > 0 ? CAM.intro.quick : null;
        const g0x = gp ? gp.x : f.x, g0z = gp ? gp.z : f.z, wf = Q ? Q.walkFrom : CAM.intro.walkFrom;
        rec._entry = { sx: g0x + (f.x - g0x) * wf, sz: g0z + (f.z - g0z) * wf };
      }
      const wa = this.introQuick > 0 ? [this.introQuick + CAM.intro.walkAt[0], CAM.intro.quick.walk] : CAM.intro.walkAt;
      const p = Math.min(1, Math.max(0, (c.t - wa[0]) / wa[1]));   // settle before the horn
      const e = p * p * (3 - 2 * p);
      const dx = f.x - rec._entry.sx, dz = f.z - rec._entry.sz;
      a.pos.set(rec._entry.sx + dx * e, 0, rec._entry.sz + dz * e);
      const walking = p > 0.01 && p < 0.99 && Math.hypot(dx, dz) > 0.5;
      a.facing = walking ? Math.atan2(dx, dz) : f.facing;
      a.locoDir = 1;
      a.play(walking ? "walk" : "idle");
      a.update(dt, walking ? 1.5 : 0);
      return true;
    }
    if (c.state === "salute") {
      // (v71) a skipped entry (any key) can reach the salute with the men still walking: they finish
      // the last metres quickly instead of popping onto their marks
      const rx = f.x - a.pos.x, rz = f.z - a.pos.z, rd = Math.hypot(rx, rz);
      if (rd > 0.04 && rec._entry) {
        const step = Math.min(rd, Math.max(3.2 * dt, rd * (1 - Math.exp(-6 * dt))));
        a.pos.set(a.pos.x + rx / rd * step, 0, a.pos.z + rz / rd * step);
        a.facing = Math.atan2(rx, rz);
        a.locoDir = 1;
        a.play("walk");
        a.update(dt, 1.5);
        return true;
      }
      a.pos.set(f.x, 0, f.z);
      a.facing = boxFacing;
      if (!rec._saluted) {
        rec._saluted = true;
        if (a.hasClip("parry")) a.playOnce("parry", { timeScale: 0.55 });
      }
      a.update(dt, 0);
      return true;
    }
    if (c.state === "verdict" || c.state === "exit" || c.state === "done") {
      // THE VICTOR'S MOMENT, after the blow that earned it.
      //
      // The deciding kill and the verdict land in the same sim tick, so this
      // branch used to start the victory pose on the very frame of the kill:
      // the finisher the "death" event had just started was overwritten
      // before it showed a single frame, and the pose itself was the authored
      // cleave, whose arm never swings out of the body's side plane — the
      // winner stood in a T-pose at VICTORIA. Now:
      //   1. whatever one-shot is playing (the finisher, or the killing swing
      //      when he struck from too far for one) plays out first, facing his
      //      victim, under the same hit-stop and slow-motion as the fight —
      //      the killing blow keeps its crunch;
      //   2. then he turns to the editor's box and raises his blade
      //      (Actor._triumphPose over the idle) and holds it through the
      //      exit beat and the result card, until the bout is torn down.
      // Beasts, riders and the dead never come through here.
      // (finish lane: nor the man who YIELDED on a non-lethal card - he keeps his yield stand, cast.js drive)
      if (f._yielded) return false;
      a.pos.set(f.x, 0, f.z);
      this._clearOfCorpses(rec, dt);
      const ts = (f.hitStop > 0 ? 0.04 : 1) * (this._timeScale || 1);
      if (!rec._triumphed) {
        if (a.oneShotLeft() > 0) {
          a.facing = f.facing;
          a.update(dt * ts, 0);
          return true;
        }
        rec._triumphed = true;
        a.play("idle", { fade: 0.3 });
        a.triumph = true;
      }
      a.facing = boxFacing;
      a.update(dt * ts, 0);
      return true;
    }
    return false;
  }

  /**
   * THE VICTOR STANDS BESIDE THE BODY, NOT IN IT. The kill is decided at
   * 1.1 m and the dead man's clip throws his legs (or the animal's whole
   * flank) back under the winner, who then played VICTORIA with his feet
   * through the corpse in every duel that ended in a kill (critic, t2/t4/g4).
   * Every bone of every corpse that lies low (< 0.7 m) is a 0.62 m keep-out
   * around the winner's feet; the drawn body is eased out of them (at most
   * 1.1 m/s, so it reads as a settling step, never a jump) and back onto the
   * sim's mark once he is clear (the exit walk takes him away). View only.
   */
  _clearOfCorpses(rec, dt) {
    const a = rec.actor;
    const want = rec._vicWant || (rec._vicWant = new THREE.Vector3());
    const off = rec._vicOff || (rec._vicOff = new THREE.Vector3());
    want.set(0, 0, 0);
    const pts = rec._vicPts || (rec._vicPts = []);
    pts.length = 0;
    for (const o of this.actors.values()) {
      if (o === rec || o.fighter.alive || o.mounted) continue;
      const m = o.actor.model;
      if (Math.hypot(o.actor.pos.x - a.pos.x, o.actor.pos.z - a.pos.z) > 4) continue;
      m.updateMatrixWorld(true);
      m.traverse((b) => {
        if (!b.isBone || /Hand[A-Z]|Finger|Toe_End|HeadTop|Nub/i.test(b.name)) return;
        _clrV.setFromMatrixPosition(b.matrixWorld);
        if (_clrV.y < 0.7) pts.push(_clrV.x, _clrV.z);
      });
    }
    // 0.62 m: his own stance puts a foot up to 0.3 m from his mark; at 0.5 the
    // t4 winner still straddled the dead man's legs (fix-3 look)
    const R = 0.62;
    for (let it = 0; it < 10 && pts.length; it++) {
      let moved = false;
      for (let i = 0; i < pts.length; i += 2) {
        const dx = a.pos.x + want.x - pts[i], dz = a.pos.z + want.z - pts[i + 1];
        const d = Math.hypot(dx, dz);
        if (d >= R) continue;
        const n = d > 1e-3 ? 1 / d : 0;
        const ux = n ? dx * n : Math.sin(a.facing + Math.PI), uz = n ? dz * n : Math.cos(a.facing + Math.PI);
        want.x += ux * (R - d) * 0.7; want.z += uz * (R - d) * 0.7;
        moved = true;
      }
      if (!moved) break;
    }
    if (want.length() > 1.2) want.setLength(1.2);
    const dx = want.x - off.x, dz = want.z - off.z, gap = Math.hypot(dx, dz), step = 1.1 * dt;
    if (gap > step) { off.x += dx / gap * step; off.z += dz / gap * step; } else off.copy(want);
    a.pos.x += off.x; a.pos.z += off.z;
    rec.victorClear = { off: +Math.hypot(off.x, off.z).toFixed(2), want: +Math.hypot(want.x, want.z).toFixed(2), pts: pts.length / 2 };
  }

  /**
   * Map the fighter's PHASE onto a clip. Driving from phase rather than from
   * events means the visual can never drift out of sync with the sim — if the
   * fighter is in RECOVER, the body is recovering, full stop.
   */
  _driveAnimation(rec, dt) {
    const f = rec.fighter;
    const a = rec.actor;
    const prev = this._lastPhase.get(f.id);
    const changed = prev !== f.phase;
    this._lastPhase.set(f.id, f.phase);

    if (!f.alive) {
      if (changed) {
        a.die({ fade: 0.12 });
        this._swing.delete(f.id);
        this.corpses.push({ id: f.id, x: f.x, z: f.z, t: 0 });
        // A man killed mid-windup keeps that phase forever, so his telegraph
        // would be re-anchored every frame and never resolve — a fan left
        // burning on the sand for the rest of the bout.
        if (this.deps.vfx) {
          this.deps.vfx.dropTelegraph(f.id);
          this.deps.vfx.dropTelegraph(`net_${f.id}`);
        }
      }
      return;
    }

    // The new cast picks its own clips from the fighter's sim state (cast.js).
    if (a.isCast) { a.drive(f, dt); return; }

    switch (f.phase) {
      case PHASE.WINDUP:
        if (changed) {
          // CLIP CHOICE READS THE DIRECTION.
          //
          // STOPGAP (2026-11-30) until the Mixamo cast lands with real
          // sword-and-shield clips: EVERY attack plays one of the two slash
          // clips, the only clips in the old 24-bone set that actually swing.
          // This used to send the default attack (DIR.HIGH — a click with no
          // direction held, and every heavy), every thrust, every cleaving
          // weapon and every spear/trident blow to the authored "thrust" and
          // "cleave" clips, whose sword hand travels 0.24 m and 0.09 m forward
          // (slash1/slash2: 1.31 m/1.25 m) — the arm stuck out sideways and
          // nothing swung, in most of the attacks a player ever throws.
          //   LEFT -> slash1, RIGHT -> slash2: the pair cut across the body in
          //     opposite directions, so the two cuts read differently.
          //   THRUST -> slash1, the tighter, more linear of the pair; with the
          //     lunge underneath it reads closest to a jab.
          //   HIGH (default / heavy) and no direction -> alternate, so a
          //     flurry of plain clicks is a left-right combination instead of
          //     the same swing on a loop; a cleaving weapon opens with the
          //     big arc (slash2).
          // Polearms follow the same table. Timing needs no special case:
          // STRIKE_FRAC is keyed by the clip that actually plays, so the blade
          // still arrives on the sim's damage tick (see below).
          const dirName = f.attackDir;
          let clip;
          if (f.isBeast) clip = "attack";
          else if (dirName === "left") clip = "slash1";
          else if (dirName === "right") clip = "slash2";
          else if (dirName === "thrust") clip = "slash1";
          else {
            const cleaver = !!(f.weapon && f.weapon.cleave > 1);
            const flip = (this._attackFlip.has(f.id) ? this._attackFlip.get(f.id) : (cleaver ? 0 : 1)) ^ 1;
            this._attackFlip.set(f.id, flip);
            clip = flip ? "slash2" : "slash1";
          }
          const dur = a.clipDuration(clip) || 1;
          // Align the clip's STRIKE FRAME with the frame the sim resolves
          // damage on — the end of windup.
          //
          // The old line stretched the clip across windup+active with
          // clamp(dur/total, 0.5, 3.0). Measured across all 12 weapon x clip
          // combinations the raw ratio runs 3.48 to 14.55, so EVERY one
          // saturated the 3.0 ceiling and the stretch never adapted to any
          // weapon at all. The result: slash2's blade arrived 157-337 ms after
          // the damage, slash1's arrived up to 252 ms before it, and because
          // the two alternate the same weapon swung 389 ms differently on
          // consecutive attacks.
          // ALIGN TO THE WINDUP THE SIM ACTUALLY USES, NOT THE TABLE VALUE.
          //
          // This divided by the RAW f.weapon.windup, but combat.js _windup()
          // returns weapon.windup * mods.windup * (1 + clamp(wounds.arms*0.18,
          // 0, 0.6)), and the hit resolves ceil(windup/dt)+1 ticks after the
          // phase edge. Neither the attribute/training modifier nor the tick lag
          // was here, so the view and the sim disagreed by -150 ms to +33 ms
          // across the game's own modifier range — and NO STRIKE_FRAC table can
          // be right for more than one fighter state while that is true. Fixing
          // the denominator is what makes the table mean something.
          const strikeAt = dur * (STRIKE_FRAC[clip] ?? 0.4);
          const simWind = f.weapon.windup * (f.mods ? f.mods.windup : 1) *
                          (1 + clamp((f.wounds ? f.wounds.arms : 0) * 0.18, 0, 0.6));
          const ts = clamp(strikeAt / Math.max(0.05, simWind + 2 / 60), 0.5, 14);
          a.playOnce(clip, { timeScale: ts, then: null, fade: 0.05 });
          // Remember it so RECOVER can let the follow-through finish rather
          // than cutting to idle mid-swing.
          this._swing.set(f.id, { clip, until: (dur / ts) });
        }
        break;

      case PHASE.STAGGER:
        if (changed) a.playOnce("hit", { then: null, fade: 0.05 });
        break;

      case PHASE.DODGE:
        if (changed) a.play("run", { fade: 0.08, timeScale: 1.6 });
        break;

      case PHASE.RECOVER: {
        // Let the swing land and follow through.
        //
        // RECOVER used to fall through to IDLE, which cross-faded the attack
        // out over 0.18 s. Only 20.6-41.3% of slash2 was ever shown, and it sat
        // at roughly 17% blend weight at its own strike frame — the blade
        // genuinely never visibly connected. Holding the clip until it has run
        // past its strike, then blending out, is the whole difference between
        // a swing and a twitch.
        const sw = this._swing.get(f.id);
        if (sw) {
          sw.until -= dt;
          if (sw.until > 0) break;          // still swinging — leave it alone
          this._swing.delete(f.id);
        }
        // fall through to locomotion once the follow-through is done
      }
      // eslint-disable-next-line no-fallthrough
      case PHASE.IDLE: {
        // Locomotion by ground speed. The actor's own foot-slide correction
        // handles the timeScale.
        //
        // DIRECTION matters, not just magnitude: the sim's spacer/flanker AI
        // backpedals and circles by design, and selecting on speed alone
        // played the FORWARD walk while the body slid backwards — a fighter
        // giving ground moonwalked, every bout. Until authored strafe clips
        // exist, a backward mover plays the walk cycle REVERSED (the clip
        // carries a Hips.position track, so timeScale -1 reverses the whole
        // gait, feet planting in the direction of travel).
        const s = f.speed;
        a.locoDir = (s > 0.25 &&
          (f.vx * Math.sin(a.facing) + f.vz * Math.cos(a.facing)) < -0.1) ? -1 : 1;     // (a.facing: a running beast faces its path)
        if (s > 2.4) a.play("run");
        else if (s > 0.25) a.play("walk");
        else if (f.blocking && a.hasClip("parry")) a.play("parry", { fade: 0.14 });
        else a.play("idle");
        break;
      }
      default: break;
    }
  }

  // -- combat events -> the world -------------------------------------------

  /**
   * Route one combat event into visible/audible consequence. Called from the
   * match's onEvent hook.
   */
  /**
   * A visible flinch, scaled to the blow.
   *
   * anim_hit.glb is 4.700 s in every archetype and was played at timeScale 1
   * against a stagger of 0.45-0.85 s, so the player saw the first ~10% of it —
   * and the clip is back-loaded, with its peak-motion frame at t = 4.700 s,
   * i.e. 100%. Only 4.9% of the clip's total motion falls inside the first
   * 0.45 s. You were being shown the least eventful tenth of a reaction.
   *
   * Compressing it to a real flinch duration means the whole shape of the
   * reaction plays inside the window the sim allows. Harder hits flinch longer
   * and slower; a graze is a twitch.
   */
  _flinch(rec, damage) {
    const a = rec.actor;
    const f = rec.fighter;
    if (!f.alive || !a.hasClip("hit")) return;
    // Never interrupt a death or a full stagger — those own the body.
    if (f.phase === PHASE.STAGGER || f.phase === PHASE.DODGE) return;
    const dur = a.clipDuration("hit") || 1;
    const weight = clamp(damage / 35, 0.35, 1);      // graze .35 -> heavy 1.0
    const window = 0.20 + weight * 0.22;             // 0.20 s .. 0.42 s
    a.playOnce("hit", { timeScale: dur / window, then: null, fade: 0.04 });
    // The swing map must forget this fighter or RECOVER would try to hold a
    // swing that the flinch has already replaced.
    this._swing.delete(f.id);
  }

  /**
   * The tilt barrier — the long list fence the riders pass on opposite sides
   * of. Real tilts were timber with a cloth drape; this one is posts, two
   * rails and a hanging skirt, running the length of the lanes at z = 0.
   * Built once when the first rider spawns, removed with the bout.
   */
  _buildTilt() {
    if (this._tilt) return;
    const g = new THREE.Group();
    g.name = "tilt_barrier";
    const wood = new THREE.MeshStandardMaterial({ color: 0x6d5236, roughness: 0.9 });
    const cloth = new THREE.MeshStandardMaterial({ color: 0x8e2f22, roughness: 0.95, side: THREE.DoubleSide });
    const len = 60;
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.09, 0.14), wood);
    rail.position.y = 1.15; g.add(rail);
    const rail2 = new THREE.Mesh(new THREE.BoxGeometry(len, 0.07, 0.12), wood);
    rail2.position.y = 0.55; g.add(rail2);
    const skirt = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.62), cloth);
    skirt.rotation.y = Math.PI / 2 * 0; skirt.position.y = 0.84; g.add(skirt);
    for (let x = -len / 2; x <= len / 2; x += 6) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 1.25, 8), wood);
      post.position.set(x, 0.62, 0);
      g.add(post);
    }
    g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    this.scene.add(g);
    this._tilt = g;
  }

  /**
   * SEAT the rider — a procedural riding pose, since no seated clip exists.
   *
   * The shared idle clip leaves the legs straight, which read as a man
   * standing on (or through) his horse. Each frame, AFTER the rider's mixer
   * has written the clip pose, the thighs are folded forward ~78 deg about the
   * horse's right axis, splayed ~16 deg outward so they straddle the barrel,
   * and the shins folded back ~74 deg — the classic deep seat. World-axis
   * rotations, same technique as _spineFlex, because these Meshy bones carry
   * arbitrary local roll that per-bone Euler guesses cannot survive.
   */
  _seatRider(rec) {
    const rider = rec.rider, horse = rec.actor;
    let B = rec._seatBones;
    if (B === undefined) {
      const find = (n) => { let b = null; rider.model.traverse((o) => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
      B = rec._seatBones = {
        lu: find("LeftUpLeg"), ru: find("RightUpLeg"),
        ll: find("LeftLeg"), rl: find("RightLeg"),
      };
    }
    if (!B.lu || !B.ru) return;
    const yaw = horse.visualFacing;
    _tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));         // horse's right
    _tmpFwd.set(Math.sin(yaw), 0, Math.cos(yaw));            // horse's forward
    const rot = (bone, axis, rad) => {
      if (!bone) return;
      _tmpQ.setFromAxisAngle(axis, rad);
      bone.parent.getWorldQuaternion(_tmpPQ);
      bone.quaternion.premultiply(_tmpPQ.clone().invert().multiply(_tmpQ).multiply(_tmpPQ));
      bone.updateMatrixWorld(true);
    };
    rider.model.updateMatrixWorld(true);
    rot(B.lu, _tmpRight, -1.36); rot(B.lu, _tmpFwd, -0.28);
    rot(B.ru, _tmpRight, -1.36); rot(B.ru, _tmpFwd, 0.28);
    rot(B.ll, _tmpRight, 1.30);
    rot(B.rl, _tmpRight, 1.30);
  }

  /**
   * THE LANCE ARM IS COUCHED. The rider body has no riding clip; its idle carries the right fist
   * ABOVE the shoulder, so the (correctly aimed) contus was held overhead like a javelin, and from
   * the chase camera read as "arm raised, lance up and back over his shoulder" (critic 2, blocker).
   * Each frame, after the seat, the upper arm is turned to hang close by the ribs (elbow a little
   * behind the shoulder) and the forearm to run forward at hip height across the horse's neck, so
   * the fist sits in front of the hip and the butt of the lance passes back under the armpit.
   * Aimed in the WORLD (minimal swing from the clip's own direction), like the seat.
   */
  _couchArm(rec) {
    const rider = rec.rider, horse = rec.actor;
    let B = rec._armBones;
    if (B === undefined) {
      const find = (n) => { let b = null; rider.model.traverse((o) => { if (!b && o.isBone && o.name === n) b = o; }); return b; };
      B = rec._armBones = { ua: find("RightArm"), fa: find("RightForeArm"), h: find("RightHand") };
    }
    if (!B.ua || !B.fa || !B.h) return;
    const yaw = horse.visualFacing;
    _tmpFwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    _tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    const side = rec._lanceSide || -1;                 // the side the other rider passes on
    const aim = (bone, child, want) => {
      bone.updateMatrixWorld(true);
      bone.getWorldPosition(_clrV); child.getWorldPosition(_clrW);
      _clrW.sub(_clrV);
      if (_clrW.lengthSq() < 1e-8) return;
      _clrW.normalize();
      _tmpQ.setFromUnitVectors(_clrW, want);
      bone.getWorldQuaternion(_tmpQ2);
      bone.parent.getWorldQuaternion(_tmpPQ);
      bone.quaternion.copy(_tmpPQ.invert().multiply(_tmpQ).multiply(_tmpQ2));
      bone.updateMatrixWorld(true);
    };
    // upper arm: down, a little back, a hand's breadth out from the ribs
    _couchWant.set(0, -1, 0).addScaledVector(_tmpFwd, -0.28).addScaledVector(_tmpRight, 0.10).normalize();
    aim(B.ua, B.fa, _couchWant);
    // forearm: forward at hip height, angled in across the neck toward the passing side
    _couchWant.copy(_tmpFwd).addScaledVector(_tmpRight, 0.22 * side).setY(0.12).normalize();
    aim(B.fa, B.h, _couchWant);
  }

  /**
   * Drive a horse-and-rider composite. The horse carries the locomotion —
   * Gallop when the sim says run, Idle at the marks — and the rider's mixer
   * ticks so he breathes in the saddle. On an unhorse the rider leaves the
   * saddle for the sand and plays his death there; the horse runs on, which
   * is what loose horses do.
   */
  _driveMounted(rec, dt) {
    const f = rec.fighter, a = rec.actor;
    a.pos.set(f.x, 0, f.z);
    a.facing = f.facing;
    if (!f.mounted && !rec.dismounted) {
      // unhorsed THIS frame: rider to the ground, horse keeps going
      rec.dismounted = true;
      const w = new THREE.Vector3();
      rec.rider.root.getWorldPosition(w);
      a.root.remove(rec.rider.root);
      this.scene.add(rec.rider.root);
      rec.rider.root.position.set(f.x, 0, f.z);
      rec.rider.playOnce("death", { then: null, fade: 0.1 });
    }
    if (f.alive || rec.dismounted) {
      a.play(f.speed > 2 ? "run" : "idle");
    }
    a.update(dt, f.speed);
    if (rec.rider && rec.rider.mixer) {
      rec.rider.mixer.update(dt);
      if (!rec.dismounted) { this._seatRider(rec); this._couchArm(rec); this._couchLance(rec); }
    }
  }

  /**
   * THE LANCE IS COUCHED, NOT TRAILED. A fixed Euler offset on the rider's
   * hand bone (whose roll the idle clip and the Meshy rig choose) carried the
   * contus point-down, pennant at the sand, through the approach (critic, j1).
   * Each frame, after the seat, the lance is turned in the WORLD: along the
   * horse's line, 6 deg down, angled 9 deg across the neck toward the side the
   * other rider passes on; it stays in the fist (the holder's position is the
   * hand's).
   */
  _couchLance(rec) {
    const h = rec.lance;
    if (!h || !h.parent) return;
    const horse = rec.actor, yaw = horse.visualFacing;
    _tmpFwd.set(Math.sin(yaw), 0, Math.cos(yaw));
    _tmpRight.set(Math.cos(yaw), 0, -Math.sin(yaw));
    // the side the opponent passes on (his lateral offset from our line)
    let side = rec._lanceSide || -1;
    for (const o of this.actors.values()) {
      if (o === rec || !o.mounted) continue;
      const lat = (o.actor.pos.x - horse.pos.x) * _tmpRight.x + (o.actor.pos.z - horse.pos.z) * _tmpRight.z;
      if (Math.abs(lat) > 0.3) side = Math.sign(lat);
    }
    rec._lanceSide = side;
    // (finish-3: with the fist couched at the hip (_couchArm) the point rises 2 deg to the other rider's
    // shield, instead of dropping 6 deg from an overhead fist)
    const pitch = -2 * DEG, across = 9 * DEG * side;
    _clrV.copy(_tmpFwd).multiplyScalar(Math.cos(pitch)).addScaledVector(_tmpRight, Math.sin(across)).setY(-Math.sin(pitch)).normalize();
    _clrW.crossVectors(_clrV, _tmpRight).normalize();               // the flat faces up/down
    _lanceX.crossVectors(_clrV, _clrW).normalize();
    _tmpQ.setFromRotationMatrix(_lanceM.makeBasis(_lanceX, _clrV, _clrW));
    h.parent.updateWorldMatrix(true, false);
    h.parent.getWorldQuaternion(_tmpPQ);
    h.quaternion.copy(_tmpPQ.invert().multiply(_tmpQ));
    h.updateMatrixWorld(true);
  }

  /**
   * The blade STOPS on impact instead of sweeping through.
   *
   * The sim already halts the exchange (stagger/hit-stop), but the view kept
   * playing the swing clip to completion, so a blocked sword visibly passed
   * through the shield and out the far side — the single clearest "no contact"
   * tell in the whole fight. On any block, parry or blade-clash the attacker's
   * swing is cut at the moment of contact and replaced with a short recoil
   * (the hit clip driven fast), which reads as the weapon rebounding off what
   * it struck.
   */
  _reboundSwing(rec) {
    const a = rec.actor, f = rec.fighter;
    if (!f.alive || !a.hasClip("hit")) return;
    const dur = a.clipDuration("hit") || 1;
    a.playOnce("hit", { timeScale: dur / 0.26, then: null, fade: 0.03 });
    this._swing.delete(f.id);
  }

  onEvent(e) {
    castEvent(this, e);          // new cast only: hit reactions, block jolts, rebounds (no-op for the old cast)
    const { sand, crowd, vfx } = this.deps;
    const rec = e.target ? this.actors.get(e.target) : null;
    const at = rec ? rec.actor : null;

    switch (e.type) {
      case "swing": {
        // GROUND TELEGRAPH: every committed attack draws its landing zone on
        // the sand at the moment of commit — border first, fill sweeping out
        // across the REAL windup, flash on the active frames. Built from the
        // sim's own reach and half-angle, so a cleave shows its whole 132-deg
        // fan, a thrust its narrow lane, and the player (and the enemy's
        // victim) can read exactly where the blow will land and when.
        const srec = this.actors.get(e.id);
        const unp = isUnparryable(e, srec ? srec.fighter : null);
        if (srec) {
          // this blow's wind-up as the sim times it (per-blow tempo; a
          // swing_hold below adds its pause); the fan and the clip read it
          srec._swingRec = { seq: srec.fighter ? (srec.fighter.swingSeq || 0) : 0, W: Math.max(0.05, e.windupT || 0.4), hold: null, move: e.move || null, unparryable: unp };
        }
        // (new fight) Settings "Blow markers: off" draws no ground fan at all (boot.js sets
        // this.markers from the save; on by default)
        if (vfx && this.markers !== false) {
          vfx.telegraph(e.id, {
            x: e.x, z: e.z, facing: e.facing,
            reach: e.reach, arc: e.arc,
            windupT: e.windupT, activeT: e.activeT,
            mine: e.team === 0, unparryable: unp && e.team !== 0,
            // (new cast: a lighter fan — the swing itself is the main tell)
            opacity: srec && srec.actor && srec.actor.isCast ? 0.62 : 1,
            front: !!(srec && srec.actor && srec.actor.isCast),
          });
        }
        // The sweeping blade-path flourish stays for cleaving weapons.
        if (vfx && e.cleave > 1) {
          vfx.cleaveArc(new THREE.Vector3(e.x, 1.15, e.z), e.facing, e.reach, e.arc);
        }
        break;
      }
      case "swing_hold": {
        // THE DELAYED BLOW: the blade stops at `at` for `extra` and the impact
        // moves to the new total; the fan's fill stops with it (windupProgress)
        const hr = this.actors.get(e.id);
        if (hr && hr._swingRec) {
          const W = Math.max(0.05, e.windupT || hr._swingRec.W);
          hr._swingRec.hold = { at: Math.max(0, e.at || 0), extra: Math.max(0, e.extra || 0) };
          hr._swingRec.W = W;
        }
        break;
      }
      case "kick_whiff": {
        // the foot finds air: a scuff where it comes down
        const kr = this.actors.get(e.attacker);
        if (kr && vfx) vfx.dust(kr.actor.root.position.clone(), 0.45);
        if (sand && kr) sand.splat(kr.actor.pos.x, kr.actor.pos.z, 0.4, "scuff", 0.3);
        break;
      }
      case "net_throw": {
        // The cast telegraphs exactly like a blow: its cone on the sand, red
        // for a hostile netman, sweeping over the real windup. The telegraph
        // rides the caster via the per-frame block below.
        if (vfx && this.markers !== false) {
          vfx.telegraph(`net_${e.id}`, {
            x: e.x, z: e.z, facing: e.facing,
            reach: e.reach, arc: e.arc,
            windupT: e.windupT, activeT: 0.12,
            mine: e.team === 0,
          });
        }
        break;
      }
      case "net_hit": {
        if (vfx) {
          vfx.resolveTelegraph(`net_${e.attacker}`);
          vfx.net(new THREE.Vector3(e.x, 1.0, e.z));
        }
        if (crowd) crowd.react(0.5);
        break;
      }
      case "net_miss": {
        if (vfx) vfx.killTelegraph(`net_${e.id}`);
        break;
      }
      case "weapon_drop": {
        // The blade lies where it fell. The held mesh vanishes from the hand
        // (the fighter is visibly empty-handed until he stands over it).
        const mesh = makeWeapon(e.weaponId, WEAPON_MESH[e.weaponId] || makeGladius);
        mesh.rotation.set(Math.PI / 2, 0, Math.random() * Math.PI * 2);
        mesh.position.set(e.x, 0.06, e.z);
        mesh.name = `ground_${e.id}`;
        this.scene.add(mesh);
        this._ground = this._ground || new Map();
        this._ground.set(e.id, mesh);
        const drec = this.actors.get(e.id);
        if (drec) drec.actor.model.traverse((o) => {
          if (o.name === "weapon_mount" && o.parent && /^RightHand$/i.test(o.parent.name)) o.visible = false;
        });
        if (sand) sand.splat(e.x, e.z, 0.5, "scuff", 0.5);
        break;
      }
      case "weapon_pickup": {
        const g = this._ground && this._ground.get(e.id);
        if (g) { g.removeFromParent(); this._ground.delete(e.id); }
        const prec = this.actors.get(e.id);
        if (prec) prec.actor.model.traverse((o) => {
          if (o.name === "weapon_mount" && o.parent && /^RightHand$/i.test(o.parent.name)) o.visible = true;
        });
        break;
      }
      case "hit": {
        // Blood goes into the persistent damage layer, so the arena keeps a
        // record of the fight rather than a puff that vanishes.
        const weight = e.move === "heavy" || e.heavy ? 1.4 : e.move === "riposte" || e.move === "light3" ? 1.1 : e.move === "kick" ? 0 : e.leak ? 0.5 : 0.8;
        // (the training bout's wooden blades draw no blood: boot.js sets
        // `blunted` for the paegniarius; the blow shows as a knock instead)
        if (sand && weight > 0 && !this.blunted) {
          sand.splat(e.x, e.z, e.heavy ? 0.55 : 0.32 * (e.leak ? 0.7 : 1), "blood", e.heavy ? 0.9 : (e.leak ? 0.35 : 0.55), e.castDir ?? null);
          sand.splat(e.x, e.z, 0.7, "scuff", 0.3);
        }
        // the contact effects come from where the blade really is, after this
        // frame's poses (see _contactFx); the old cast keeps the old puff
        if (vfx && weight > 0) {
          if (rec && rec.actor && rec.actor.isCast) this._fx({ kind: "hit", att: e.attacker, tgt: e.target, e, weight, blunt: !!this.blunted });
          else if (!this.blunted) vfx.blood(new THREE.Vector3(e.x, e.heavy ? 1.25 : 1.05, e.z), e.heavy ? 1.4 : 0.8);
        }
        if (crowd) crowd.react(e.heavy || e.move === "heavy" ? 0.55 : e.move === "riposte" ? 0.5 : e.leak ? 0.1 : 0.22);
        // FLINCH ON THE EVENT, not on the phase.
        //
        // combat.js only writes PHASE.STAGGER when a hit interrupts a WINDUP
        // (combat.js:466). The plain-hit path sets hitStop and comboCount and
        // no phase at all, and _driveAnimation plays "hit" solely on STAGGER —
        // so a blow landing on a target who was idle, moving or recovering
        // produced NO body reaction whatsoever. Measured: 188 of 337 landed
        // hits across 40 seeded bouts, 56%. Targets read as training dummies.
        //
        // Reacting here covers every landed hit regardless of phase, and
        // re-triggers on each one so a combo keeps flinching instead of going
        // still after the first (the phase-change guard made repeats invisible).
        if (rec) this._flinch(rec, e.damage || 0);
        break;
      }
      case "block":
      case "parry": {
        // Spark at the CONTACT, not at the defender's centre: midway between
        // the two fighters at shield height is where the blade actually met
        // the board.
        const atkRec = e.attacker ? this.actors.get(e.attacker) : null;
        if (at && vfx) {
          if (at.isCast && atkRec && atkRec.actor && atkRec.actor.isCast) this._fx({ kind: e.type, att: e.attacker, tgt: e.target, e });
          else {
            const p = at.root.position.clone();
            if (atkRec) p.lerp(atkRec.actor.root.position, 0.5);
            p.y = 1.15;
            vfx.sparks(p, e.type === "parry" ? 1.3 : 0.8);
          }
        }
        // The attacker's blade rebounds off the shield instead of passing
        // through it.
        if (atkRec) this._reboundSwing(atkRec);
        if (crowd) crowd.react(e.type === "parry" ? 0.45 : 0.12);
        break;
      }
      case "kicked": {
        // the kick lands: sand kicked up at his feet; a raised guard knocked
        // open is a laugh and a cheer in the stands
        if (rec && vfx) vfx.dust(rec.actor.root.position.clone(), e.guarded ? 1.0 : 0.6);
        if (sand && rec) sand.splat(rec.actor.pos.x, rec.actor.pos.z, 0.5, "scuff", 0.45);
        if (rec && rec.actor && rec.actor.isCast) this._fx({ kind: "kick", att: e.attacker, tgt: e.target, e });
        if (crowd) crowd.react(e.guarded ? 0.4 : 0.2);
        break;
      }
      case "dodged": {
        // the blade passes: dust where the stepper's feet left the sand
        if (rec && vfx) vfx.dust(rec.actor.root.position.clone(), 0.9);
        if (crowd) crowd.react(0.25);
        break;
      }
      case "react": {
        const r = this.actors.get(e.id);
        if (r && vfx && (e.kind === "reel" || e.kind === "stagger")) vfx.dust(r.actor.root.position.clone(), e.kind === "reel" ? 0.8 : 0.5);
        break;
      }
      case "joust_shield":
      case "joust_body": {
        if (vfx) vfx.sparks(new THREE.Vector3(e.x, 1.7, e.z), e.type === "joust_body" ? 1.6 : 1.0);
        if (crowd) crowd.react(e.type === "joust_body" ? 0.5 : 0.3);
        break;
      }
      case "joust_unhorse": {
        if (vfx) { vfx.sparks(new THREE.Vector3(e.x, 1.5, e.z), 2.0); vfx.dust(new THREE.Vector3(e.x, 0.4, e.z), 1.6); }
        if (sand) sand.splat(e.x, e.z, 1.1, "scuff", 0.8);
        if (crowd) { crowd.react(1.0); crowd.startWave({ laps: 1, speed: 3.0, strength: 1 }); }
        break;
      }
      case "clash": {
        // Steel on steel: both blades stop, both fighters recoil, sparks at
        // the bind point. This is the sword-on-sword contact the sim now
        // detects in _resolveSwing.
        const ra = this.actors.get(e.a), rb = this.actors.get(e.b);
        if (vfx && ra && rb && ra.actor.isCast && rb.actor.isCast) this._fx({ kind: "clash", att: e.a, tgt: e.b, e });
        else if (vfx) vfx.sparks(new THREE.Vector3(e.x, 1.25, e.z), 1.5);
        // beatenAside (the giant): only that man's blade rebounds; the giant's
        // swing carries on through the bind
        if (e.beatenAside != null) {
          const rm = this.actors.get(e.beatenAside);
          if (rm && !(rm.actor && rm.actor.isCast)) this._reboundSwing(rm);
        } else {
          if (ra && !(ra.actor && ra.actor.isCast)) this._reboundSwing(ra);
          if (rb && !(rb.actor && rb.actor.isCast)) this._reboundSwing(rb);
        }
        if (crowd) crowd.react(0.35);
        break;
      }
      case "shield_break":
      case "guard_break": {
        const gr = this.actors.get(e.id);
        if (gr && vfx) {
          if (gr.actor.isCast) this._fx({ kind: "guard_break", att: e.by || null, tgt: e.id, e });
          else vfx.sparks(gr.actor.root.position.clone().setY(1.1), 1.8);
        }
        if (crowd) crowd.react(0.65);
        break;
      }
      case "dodge": {
        const r = this.actors.get(e.id);
        // A man whose dodge is the roll (v69) gets no puff here: vfx.dust
        // fades its particles' COLOUR, not their opacity, so as they settle
        // they turn dark grey to black and every roll left a ring of soot dots
        // where it took off (v69 critic). The scuff below, and the one where
        // he lands (cast.js _landRoll), are the sand he kicked.
        const rolls = r && r.actor.isCast && r.actor.set && r.actor.set.slot && r.actor.set.slot.roll;
        if (r && vfx && !rolls) vfx.dust(r.actor.root.position.clone(), 0.7);
        if (sand) sand.splat(r ? r.actor.pos.x : 0, r ? r.actor.pos.z : 0, 0.55, "scuff", 0.4);
        break;
      }
      case "death": {
        // THE EXECUTION. anim_finisher.glb shipped in every character, sat in
        // the clip tables and the strike-timing map, and was triggered by
        // NOTHING — every kill in a 32-bout career was the same slow-mo over
        // a generic swing (the AAA audit's best impact-per-lift finding).
        // The killer, if standing over the kill, sells the blow the sim just
        // resolved: playOnce falls back to idle when the clip is absent, and
        // beasts keep their own kill language.
        const killer = e.by && this.actors.get(e.by);
        if (killer && !killer.mounted && killer.actor && !killer.fighter.isBeast &&
            killer.fighter.alive && killer.actor.hasClip && killer.actor.hasClip("finisher")) {
          const kd = Math.hypot(killer.fighter.x - e.x, killer.fighter.z - e.z);
          if (kd < 2.6) killer.actor.playOnce("finisher", { fade: 0.06 });
        }
        if (sand) {
          sand.splat(e.x, e.z, 1.05, "blood", 1.0);
          sand.splat(e.x, e.z, 1.5, "scuff", 0.5);
        }
        // The pool: a body keeps bleeding. Three staged stamps of growing
        // radius deepen additively into one dark spreading stain.
        this._pools = this._pools || [];
        this._pools.push({ x: e.x, z: e.z, t: 0, next: 0 });
        if (vfx) vfx.blood(new THREE.Vector3(e.x, 0.9, e.z), 2.2);
        if (crowd) { crowd.react(1.0); crowd.startWave({ laps: 1, speed: 3.2, strength: 1 }); }
        break;
      }
      default: break;
    }
  }

  /** Drag a corpse toward the Porta Libitinaria, leaving a trail. */
  dragCorpses(dt, exitPoint) {
    const { sand } = this.deps;
    for (const c of this.corpses) {
      const rec = this.actors.get(c.id);
      if (!rec || !exitPoint) continue;
      c.t += dt;
      if (c.t < 1.2) continue;                       // let the body settle first
      const a = rec.actor;
      const dx = exitPoint.x - a.pos.x;
      const dz = exitPoint.z - a.pos.z;
      const d = Math.hypot(dx, dz);
      if (d < 1.2) continue;
      const step = Math.min(d, 2.4 * dt);
      const nx = a.pos.x + (dx / d) * step;
      const nz = a.pos.z + (dz / d) * step;
      if (sand) sand.splat(nx, nz, 0.3, "blood", 0.42);
      a.pos.set(nx, 0, nz);
      a.root.position.copy(a.pos);
    }
  }

  stats() {
    return {
      actors: this.actors.size,
      corpses: this.corpses.length,
      byRole: [...this.actors.values()].reduce((m, r) => { m[r.role] = (m[r.role] || 0) + 1; return m; }, {}),
    };
  }
}

// ---------------------------------------------------------------------------
// Combat camera — free orbit with soft lock (W03 / audit fix 4)
// ---------------------------------------------------------------------------

const DEG = Math.PI / 180;
const _wrapPi = (d) => Math.atan2(Math.sin(d), Math.cos(d));

/**
 * Rig constants. COMBAT_DIRECTION 3.4 sets the behaviour (orbit the player,
 * 4.6 m duel / 5.8 m crowd, pivot 1.45 m, pitch -5..+55 deg for the rig,
 * assist numbers); PRESENTATION_DIRECTION 7 sets the composition, tuned
 * inside that rig:
 *   - shoulder 0.70 m (combat spec 0.55; presentation 0.7-0.9): at 0.65 the
 *     player sat at 42.5 % of the width in a measured duel (band 34-42 %).
 *   - fov 50 (presentation), pitch 8 deg down by default: player ~41 % of
 *     frame height, feet ~80 % down, horizon ~36 % from the top.
 *   - looking UP past the rig's -5 deg floor tilts the view only (to -25 deg)
 *     so the awning and sky can be seen without the camera entering the sand.
 * The assist's "12 deg" is read as the target settling 12 deg RIGHT of
 * centre (the camera aims 12 deg left of him), which is what puts the
 * opponent right of centre with the player lower-left.
 */
export const CAM = {
  distDuel: 4.6, distGroup: 5.8, pivotY: 1.45, shoulder: 0.70, fov: 50,
  rollDip: 0.5,   // m the pivot comes down while the player's man rolls (new fight)
  pitchDefault: 8 * DEG, pitchMinOrbit: -5 * DEG, pitchMinLook: -25 * DEG, pitchMax: 55 * DEG,
  minY: 0.6, wallMargin: 0.5, minDist: 0.6,
  aimOffset: 12 * DEG,
  assist: {
    off: null,
    normal: { idle: 0.6, trigger: 25 * DEG, rate: 2.2 },
    strong: { idle: 0.2, trigger: 15 * DEG, rate: 3.5 },
  },
  // THE LOCK-ON (2026-11-30). Off-axis = the angle between the camera's
  // forward and the player -> target bearing. Held past `on` for `hold`
  // seconds (or the target nearer the lens than the player: wrong side) it
  // engages, and the rig eases back behind the player's right shoulder until
  // it is within `off` of its goal. Its speed follows the fight: the bearing's
  // own turn rate is fed forward, plus a correction proportional to the error
  // (capped at `maxRate`), eased in over `easeIn` so it never snaps. Its goal
  // (and every other in-fight assist's) is the forward `phi` left of the
  // bearing: the rig behind the player's right shoulder. Past `soft` the
  // gentle assist (normal / strong rates) already eases toward that goal.
  lock: { on: 35 * DEG, hold: 0.25, off: 4 * DEG, gain: 3.2, maxRate: 4.2, easeIn: 0.22, phi: 18 * DEG, soft: 27 * DEG },
  // THE PLAYER'S OWN SHIELD MUST NOT HIDE THE MAN HE FIGHTS (fix-3). At duel
  // range the rig behind the right shoulder sees the target only ~6 deg right
  // of the player's own silhouette; a bought scutum (1 m x 0.65 m, held across
  // the body) filled that gap and the opponent vanished for seconds at a time
  // (critic, t2 + spatha + scutum). While the lens -> target line (head and
  // chest) runs through the player's shield, `occl` eases in (0.35 s, after
  // `hold`), and with it: the lock's goal swings `phi` further off the line,
  // the rig slides `shoulder` further right and rises `elev`; it eases out
  // once the line has been clear for `clear` s. A TALL shield (scutum) holds
  // the wider phi / shoulder all the time. No shield, nothing changes.
  occl: { hold: 0.12, easeIn: 0.35, easeOut: 0.8, clear: 0.6, phi: 12 * DEG, shoulder: 0.35, elev: 7 * DEG },
  // (v71) the player's own head hides the other man's head when the line to it passes closer than this to
  // his head's centre (head radius ~0.11-0.14 + the other head's + a little air); counts as `occl` (above)
  headClear: 0.27,
  // THE OPENING SHOT (owner, v69: "the camera at start isn't centred to watch
  // both players enter the arena"). Through ENTRY and SALUTE the lens frames
  // every man (and beast) on the sand at once — centred between them, all of
  // them above the intro card (the red band over the lower ~40 % of the
  // screen) and inside the middle `halfW` of the width — from the player's
  // side of the line between the two parties, `across` off square to that
  // line, through a `fov` lens, looking down `pitch` — steeper while that is
  // what it takes for the lens to be over the sand or `standsClear` m above
  // the stands (podium `podiumH`, seats rising `standsSlope`, heads `crowdH`)
  // with a clear line over them to every man (a lens out over the stands once
  // hid the near gate, and the man in it, behind the seats). It eases with
  // them as they walk in and, over the last `blend` s of
  // the salute (the card is down by then: boot.js shows it 5.0 s), glides into
  // the over-the-shoulder fight rig, which has been solved underneath all
  // along — position and the point looked at both eased, the lens widening
  // back to the rig's — so by FIGHT the view is the rig's.
  // `beats` = match.js BEAT.entry / BEAT.salute (the sim's clock).
  intro: {
    beats: { entry: 4.4, salute: 2.2 }, blend: 1.1,
    // (finish lane) the entry walk: joined `walkFrom` of the way from the gate, from `walkAt[0]` s over `walkAt[1]` s;
    // the lens is kept inside the podium wall (`insideMax` of the sand's ellipse): out over the stands it put
    // the near podium box's red roof in the bottom of the shot
    walkFrom: 0.75, walkAt: [0.1, 2.4], insideMax: 0.95,
    // (v71) A RETURNING PLAYER (a bout already fought on this save) waited ~8.2-8.8 s from the click to
    // control (measured: 1.3-1.6 s loading + the 6.6-s ceremony). boot.js starts his entry `skip` s in, and
    // the men walk the last `walkFrom` of the way over `walk` s; the card shows `card` s (down, faded, before
    // the glide starts at entry + salute - blend). Any key / click / tap skips to the glide (boot.js).
    quick: { skip: 2.6, walkFrom: 0.9, walk: 1.2, card: 2.3 },
    joust: { back: 12, h: 4.2, footUp: 0.06, side: 2.4, far: 60, maxA: 21 * DEG },
    across: 10 * DEG, pitch: 16 * DEG, pitchMax: 82 * DEG, fov: 60,
    halfW: 0.74, glideHalfW: 0.70, margin: 0.035, minDepth: 4, follow: 7,
    podiumH: 4, standsSlope: 0.6, crowdH: 1.4, rimH: 10.8, rimRamp: 8, standsClear: 5,
    riderH: 2.9,
    // the glide's own corrections (wider lens, turn, tilt) ease at `fix` /s
    // and are let go from `fixOut` of the glide on; `vBand` = the part of the
    // frame's half-height (below, above the middle) the men are kept in once
    // the card is down
    fix: 9, fixOut: 0.75, fixOutWide: 0.45, fixOutTilt: 0.88, vBand: [0.72, 0.82], hardW: 0.77, hardV: [0.8, 0.9], panelMargin: 0.06, hardPanel: 0.02,
  },
};

/**
 * An over-the-right-shoulder orbit around the PLAYER that the mouse drives.
 *
 * The old camera sat on the line through the player and the nearest foe, so
 * the player's own back covered the opponent, and the mouse did nothing
 * (COMBAT_DIRECTION 1.5). Now:
 *   - yaw/pitch come from the mouse (pointer lock) or the right stick, 1:1 —
 *     no damping between the hand and the view;
 *   - the ASSIST eases the opponent back into frame only after the look input
 *     has been still for `idle` seconds and he is more than `trigger` off
 *     centre; any look input cancels it the same frame (assist never fights
 *     the mouse);
 *   - the rig is held inside the podium wall (closed-form ray/ellipse test)
 *     and never below the sand.
 * `yaw` stays UNWRAPPED: mouse turns accumulate; every angle difference goes
 * through a wrap, so crossing +/-180 deg never travels the long way round.
 */
export class CombatCamera {
  constructor(camera) {
    this.camera = camera;
    this.pos = new THREE.Vector3(0, 3, 8);
    this.look = new THREE.Vector3(0, 1.1, 0);
    this.pivot = new THREE.Vector3(0, CAM.pivotY, 0);
    this.dist = CAM.distDuel;
    this.yaw = 0;                 // where the rig SITS around the player
    this.pitch = CAM.pitchDefault; // + = looking down
    this.shake = 0;
    this.assisting = false;
    this._assistBlend = 0;
    // lock-on state (CAM.lock)
    this._locking = false; this._lockBlend = 0; this._offT = 0;
    this._lastBearing = null; this._bearRate = 0;
    this._occl = 0; this._occT = 0; this._clearT = 0;
    this._wallDist = Infinity;
    this._snap = true;
    this._baseFov = null;
    this._enabled = false;
    /** Floor ellipse semi-axes {a, b}; the owner sets it. */
    this.bounds = null;
    /** Last frame's readings, for the rig's checks. */
    this.info = { targetDeg: null, assisting: false, wallClamped: false, dist: 0 };
  }

  get enabled() { return this._enabled; }
  set enabled(on) {
    on = !!on;
    if (on === this._enabled) return;
    this._enabled = on;
    if (on) this._snap = true;
    else if (this._baseFov !== null) {
      // hand the lens back to the title/armoury rig unchanged
      this.camera.fov = this._baseFov;
      this.camera.updateProjectionMatrix();
      this._baseFov = null;
    }
  }

  /** Add camera shake. Impacts call this; it decays on its own. */
  addShake(amount) { this.shake = Math.min(1.4, this.shake + amount); }

  /**
   * A KICK of the lens along the blow (duel feedback, spec 6: "camera kick
   * by move weight"): the camera is shoved `amp` m along (dx, dz) and springs
   * back over ~0.18 s. Heavier blows kick harder; it never leaves the frame.
   */
  addKick(dx, dz, amp) {
    const l = Math.hypot(dx, dz) || 1;
    this._kick = { x: dx / l * amp, z: dz / l * amp, t: 0 };
  }

  /** The parry moment (spec 3.4 "Parry: 4% push-in for 0.25 s"). */
  pushIn(frac = 0.04, dur = 0.25) { this._push = { frac, dur, t: 0 }; }

  /**
   * Bout start: sit behind the player with the target framed right of centre.
   * @param {{x,z}} playerPos
   * @param {{x,z}|null} targetPos
   */
  reset(playerPos, targetPos) {
    this.pitch = CAM.pitchDefault;
    this.dist = CAM.distDuel;
    this._wallDist = Infinity;
    this.assisting = false;
    this._locking = false; this._lockBlend = 0; this._offT = 0; this._lastBearing = null; this._bearRate = 0;
    this._occl = 0; this._occT = 0; this._clearT = 0;
    if (playerPos && targetPos) {
      // Fixed-point solve: the lookYaw that puts the target aimOffset right of
      // centre FROM the rig's own (shoulder-offset) position.
      let L = Math.atan2(targetPos.x - playerPos.x, targetPos.z - playerPos.z) + CAM.aimOffset;
      for (let i = 0; i < 8; i++) {
        const c = this._rigPos(playerPos.x, playerPos.z, L - Math.PI, this.pitch, this.dist);
        L = Math.atan2(targetPos.x - c.x, targetPos.z - c.z) + CAM.aimOffset;
      }
      this.yaw = L - Math.PI;
    }
    this._snap = true;
  }

  /** Mouse / stick look, radians. */
  addLook(dYaw, dPitch) {
    this.yaw += dYaw;
    this.pitch = clamp(this.pitch + dPitch, CAM.pitchMinLook, CAM.pitchMax);
  }

  /**
   * The direction the camera LOOKS. This is the frame player input must be
   * rotated into, and it is the OPPOSITE of `yaw` (where the rig sits).
   * Feeding `yaw` to input.command once inverted W/S and mirrored thrust/cut.
   */
  get lookYaw() { return this.yaw + Math.PI; }

  /** Where the rig would sit for a given yaw (no wall), used by reset(). */
  _rigPos(px, pz, yaw, pitch, dist) {
    const L = yaw + Math.PI, el = Math.max(pitch, CAM.pitchMinOrbit);
    const fx = Math.sin(L), fz = Math.cos(L), rx = -Math.cos(L), rz = Math.sin(L);
    return { x: px + rx * CAM.shoulder - fx * Math.cos(el) * dist, z: pz + rz * CAM.shoulder - fz * Math.cos(el) * dist };
  }

  /** Horizontal angle of a world point from the current view axis; + = right of centre. */
  angleTo(x, z) {
    const L = this.yaw + Math.PI;
    const vx = x - this.pos.x, vz = z - this.pos.z;
    const f = vx * Math.sin(L) + vz * Math.cos(L);
    const r = -vx * Math.cos(L) + vz * Math.sin(L);
    return Math.atan2(r, f);
  }

  /**
   * Does the line from the lens to the target's head AND chest pass through
   * the player's own shield? Exact segment / oriented-box test against the
   * shield mesh's box (last frame's lens and pose). Only the player's shield:
   * his body is what the shoulder framing is built around.
   */
  /** (v71) Does the line from the lens to the target's head pass through the player's own head (with
   *  CAM.headClear of air)? World bone points of this frame's pose (last frame's draw). */
  _headBlocks(targetPos) {
    const v = _liveView;
    if (!v || !v.actors) return false;
    const pr = v.actors.get("player");
    let tr = null, td = Infinity;
    for (const r of v.actors.values()) {
      if (r.role === "player" || !r.fighter || !r.fighter.alive) continue;
      const d = Math.hypot(r.fighter.x - targetPos.x, r.fighter.z - targetPos.z);
      if (d < td) { td = d; tr = r; }
    }
    const pb = pr && pr.actor && pr.actor.bones, tb = tr && tr.actor && tr.actor.bones;
    const ph = pb && pb.get ? pb.get("mixamorigHead") : null, th = tb && tb.get ? tb.get("mixamorigHead") : null;
    if (!ph || !th) return false;
    const P = _occA.setFromMatrixPosition(ph.matrixWorld); P.y += 0.08;
    const T = _occB.setFromMatrixPosition(th.matrixWorld); T.y += 0.08;
    const C = this.camera.position;
    const dx = T.x - C.x, dy = T.y - C.y, dz = T.z - C.z, L = dx * dx + dy * dy + dz * dz;
    if (L < 1e-6) return false;
    const t = clamp(((P.x - C.x) * dx + (P.y - C.y) * dy + (P.z - C.z) * dz) / L, 0, 1);
    const miss = Math.hypot(C.x + dx * t - P.x, C.y + dy * t - P.y, C.z + dz * t - P.z);
    return t < 0.98 && miss < CAM.headClear;
  }

  _shieldBlocks(targetPos) {
    const v = _liveView;
    if (!v || !v.actors) return false;
    let pr = null, tr = null, td = Infinity;
    for (const r of v.actors.values()) {
      if (r.role === "player") { pr = r; continue; }
      const f = r.fighter;
      const d = Math.hypot(f.x - targetPos.x, f.z - targetPos.z);
      if (d < td) { td = d; tr = r; }
    }
    const sh = pr && pr.actor && pr.actor.kit && pr.actor.kit.shield;
    if (!sh || !sh.holder || !sh.holder.visible || !tr) { this._bigShield = false; return false; }
    const mesh = sh.mesh || (sh.mesh = (() => { let m = null; sh.holder.traverse((o) => { if (!m && o.isMesh) m = o; }); return m; })());
    if (!mesh || !mesh.geometry) { this._bigShield = false; return false; }
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const bb = mesh.geometry.boundingBox;
    // tall = its longest side over 0.8 m in the world (a scutum ~1 m; parmula, round bronze, cavalry ~0.6)
    _occA.setFromMatrixScale(mesh.matrixWorld);
    this._bigShield = Math.max((bb.max.x - bb.min.x) * _occA.x, (bb.max.y - bb.min.y) * _occA.y) > 0.8;
    this.info.bigShield = this._bigShield;
    _occInv.copy(mesh.matrixWorld).invert();
    const bones = tr.actor.bones;
    const pt = (name, y) => {
      const b = bones && bones.get ? bones.get(name) : null;
      return b ? _occB.setFromMatrixPosition(b.matrixWorld) : _occB.set(tr.fighter.x, y, tr.fighter.z);
    };
    const through = (P) => {
      _occA.copy(this.camera.position).applyMatrix4(_occInv);
      P.applyMatrix4(_occInv).sub(_occA);              // P is now the direction a -> target, shield frame
      let t0 = 0, t1 = 1;
      for (const ax of ["x", "y", "z"]) {
        const a = _occA[ax], d = P[ax];
        if (Math.abs(d) < 1e-9) { if (a < bb.min[ax] || a > bb.max[ax]) return false; continue; }
        let u = (bb.min[ax] - a) / d, w = (bb.max[ax] - a) / d;
        if (u > w) { const x = u; u = w; w = x; }
        if (u > t0) t0 = u; if (w < t1) t1 = w;
        if (t0 > t1) return false;
      }
      return true;
    };
    return through(pt("mixamorigHead", 1.65)) && through(pt("mixamorigSpine2", 1.3));
  }

  /** Largest t <= tMax with (sx,sz)+(dx,dz)*t inside the inset floor ellipse. */
  _wallLimit(sx, sz, dx, dz, tMax) {
    const a = this.bounds.a - CAM.wallMargin, b = this.bounds.b - CAM.wallMargin;
    const ia = 1 / (a * a), ib = 1 / (b * b);
    const A = dx * dx * ia + dz * dz * ib;
    const B = 2 * (sx * dx * ia + sz * dz * ib);
    const C = sx * sx * ia + sz * sz * ib - 1;
    if (C > 0) return 0;                       // the shoulder itself is outside
    if (A < 1e-9) return tMax;
    const t = (-B + Math.sqrt(Math.max(0, B * B - 4 * A * C))) / (2 * A);
    return Math.max(0, Math.min(tMax, t));
  }

  /**
   * One rendered frame.
   * @param {number} dt
   * @param {{x,z}|null} playerPos
   * @param {{x,z}|null} targetPos  the soft-lock target (boot.js owns the choice)
   * @param {object} o
   *   slowMo     the sim's kill slow-motion timer (> 0 = active)
   *   crowd      hostiles within 8 m of the player (3+ pulls back to 5.8 m)
   *   look       {yaw, pitch} radians of hand input THIS frame (already applied
   *              by the owner through addLook; only its presence is read here)
   *   lookIdle   seconds since the last hand look input
   *   assist     "off" | "normal" | "strong"
   *   noAssist   true during the verdict and other scripted moments
   */
  update(dt, playerPos, targetPos, { slowMo = 0, crowd = 1, look = null, lookIdle = 1e9, assist = "normal", noAssist = false } = {}) {
    if (!this.enabled || !playerPos) return;
    if (this._baseFov === null) this._baseFov = this.camera.fov;
    if (this.camera.fov !== CAM.fov) { this.camera.fov = CAM.fov; this.camera.updateProjectionMatrix(); }

    // --- pivot: the player, held tight (a loose pivot reads as camera lag) ---
    const snap = this._snap;
    this._snap = false;
    // (new fight) THE ROLL DIPS THE LENS: a man tumbling on the sand is a metre
    // lower than a man in guard, and rolled back toward the lens he went under
    // the bottom of the frame and the health panel. While the player's man
    // rolls, the pivot (and the lens with it) comes down by CAM.rollDip.
    const pr = _liveView && _liveView.actors ? _liveView.actors.get("player") : null;
    const pa = pr && pr.actor;
    const rolling = !!(pa && pa.isCast && (pa._roll || (pa._ovr && pa._ovr.roll)));
    this._dip = snap ? 0 : damp(this._dip || 0, rolling ? CAM.rollDip : 0, rolling ? 9 : 4, dt);
    if (snap) this.pivot.set(playerPos.x, CAM.pivotY, playerPos.z);
    else {
      this.pivot.x = damp(this.pivot.x, playerPos.x, 14, dt);
      this.pivot.z = damp(this.pivot.z, playerPos.z, 14, dt);
      this.pivot.y = CAM.pivotY - this._dip;
    }

    // --- the player's own shield in the way? (CAM.occl) --------------------
    const oc = CAM.occl;
    // (v71) ... or his own HEAD: chest to chest at 1.05-1.2 m the line from this lens to the other man's head
    // passes through the player's own head, and the two heads were drawn as one (critic own2 t1_close3,
    // g1_zoom) with 0.4-0.5 m of air between them in the world (tools/rig/v71_overlap.js, t1 frame 300)
    const headBlk = !snap && targetPos && !(typeof window !== "undefined" && window.__V71_OFF__) ? this._headBlocks(targetPos) : false;
    const blocked = !snap && targetPos ? (this._shieldBlocks(targetPos) || headBlk) : false;
    this.info.headBlocks = headBlk;
    if (blocked) { this._occT += dt; this._clearT = 0; } else { this._clearT += dt; this._occT = 0; }
    if (this._occT >= oc.hold) this._occl = Math.min(1, this._occl + dt / oc.easeIn);
    else if (this._clearT >= oc.clear) this._occl = Math.max(0, this._occl - dt / oc.easeOut);
    const oeDyn = this._occl * this._occl * (3 - 2 * this._occl);
    // a tall shield (a scutum) widens the framing all the time, not only after
    // it has hidden him: at 1.1-2 m the reaction alone came too late to matter
    // (measured: head + chest hidden 15-19 % of fight samples with the reaction
    // only, 8-9 % with phi 30 deg / shoulder 1.05 m held)
    this._bigW = (this._bigW || 0) + ((this._bigShield ? 1 : 0) - (this._bigW || 0)) * Math.min(1, dt * 2);
    // THE EXCHANGE IS SEEN. Inside striking distance the blades meet between
    // the two men, a little right of the player's own back — the foe's wind-up,
    // his thrust and the parry spark were behind the player's torso from this
    // rig (critic, v1 f166-188, f254-272). In close the framing opens part of
    // the way the shield rule does (lens further right and a touch higher, the
    // aim further off the line), eased slowly so a circling duel never swims.
    const engaged = !snap && targetPos && Math.hypot(targetPos.x - playerPos.x, targetPos.z - playerPos.z) < 2.7;
    this._engW = (this._engW || 0) + ((engaged ? 1 : 0) - (this._engW || 0)) * Math.min(1, dt * (engaged ? 1.6 : 0.8));
    const oe = Math.max(oeDyn, this._bigW, 0.6 * this._engW);
    this.info.occl = +oe.toFixed(2);
    this.info.shieldBlocks = blocked;

    // --- assist: only while the hand is still ----------------------------
    const cfg = CAM.assist[assist] || null;
    const handMoving = !!(look && (look.yaw || look.pitch));
    const lk = CAM.lock;
    // the target's bearing from the player, and how fast it turns (the
    // lock's feed-forward: a circling fight is followed, not chased)
    let offAxis = null;
    if (targetPos) {
      const bearing = Math.atan2(targetPos.x - playerPos.x, targetPos.z - playerPos.z);
      if (this._lastBearing != null && dt > 1e-4 && !snap) {
        const br = clamp(_wrapPi(bearing - this._lastBearing) / dt, -8, 8);
        this._bearRate += (br - this._bearRate) * Math.min(1, dt * 8);
      } else this._bearRate = 0;
      this._lastBearing = bearing;
      offAxis = Math.abs(_wrapPi(this.yaw + Math.PI - bearing));
    } else { this._lastBearing = null; this._bearRate = 0; }
    if (cfg && targetPos && !noAssist && !handMoving && lookIdle >= cfg.idle) {
      const ang = this.angleTo(targetPos.x, targetPos.z);
      // Two triggers. The spec's: he is more than `trigger` off centre. And
      // the one the spec's goal implies: he has drifted LEFT of the player's
      // own screen line (+4 deg), i.e. behind the player's back. The player
      // stands ~9 deg left of centre, so with the off-centre rule alone an
      // opponent circling left sat hidden behind him, untouched, in 5 of 10
      // photographed duel frames (rig, g1, 2026-11-30).
      const angP = this.angleTo(playerPos.x, playerPos.z);
      // THE LOCK-ON (CAM.lock). When the two men swap sides the rig was left
      // beside or behind the OPPONENT (his back filling the foreground, the
      // player facing the lens: 6-11 % of fight samples, runs up to 0.6 s).
      // Whenever the camera's forward stays more than 35 deg off the
      // player -> target bearing for 0.25 s — at once if the target is nearer
      // the lens than the player (wrong side) — the rig eases round behind the
      // player's right shoulder, shortest way, following the bearing's own
      // turn. Any look input cancels it that frame (this branch is skipped
      // and the ease starts again from zero); the verdict passes noAssist.
      //
      // ONE GOAL FOR EVERY ASSIST: the camera's forward CAM.lock.phi (18 deg)
      // to the left of the bearing, i.e. the rig behind the right shoulder.
      // The old assist aimed at "target 12 deg right of centre"; at duel range
      // (1.1-2 m) no rig orbiting the player can frame that (the target sits
      // almost on the pivot: measured, it ran the rig round to 44-47 deg
      // off-axis, side-on, chasing a framing it could never reach). The two
      // old triggers (target far off centre / hidden behind the player) now
      // ease toward the same goal, so nothing pulls the other way.
      const cp = this.camera.position;
      const wrongSide = Math.hypot(targetPos.x - cp.x, targetPos.z - cp.z)
        < Math.hypot(playerPos.x - cp.x, playerPos.z - cp.z) - 0.25;
      this._offT = offAxis > lk.on ? this._offT + dt : 0;
      const goal = this._lastBearing + lk.phi + oc.phi * oe - Math.PI;
      const e = _wrapPi(goal - this.yaw);
      if (!this._locking && (this._offT >= lk.hold || wrongSide)) { this._locking = true; this._lockBlend = 0; this.info.locks = (this.info.locks || 0) + 1; }
      // (and the gentle ease starts before the 35 deg line: from `soft` on)
      if (!this._locking && !this.assisting && (Math.abs(ang) > cfg.trigger || ang < angP + 4 * DEG || offAxis > lk.soft)) { this.assisting = true; this._assistBlend = 0; }
      if (this._locking || this.assisting) {
        if (Math.abs(e) < (this._locking ? lk.off : 1.5 * DEG) && !wrongSide) { this._locking = false; this.assisting = false; }
        else {
          const fast = this._locking;
          if (fast) this._lockBlend = Math.min(1, this._lockBlend + dt / lk.easeIn);
          else this._assistBlend = Math.min(1, this._assistBlend + dt / 0.25);
          const b = fast ? this._lockBlend : this._assistBlend;
          const ease = b * b * (3 - 2 * b);
          const cap = fast ? lk.maxRate : cfg.rate;
          // follow the bearing (capped: a side swap is not copied at its own
          // speed) + close the gap, eased in, never past the goal in a frame
          const ff = clamp(this._bearRate, -2.5, 2.5);
          const corr = Math.sign(e) * Math.min(Math.abs(e) * (fast ? lk.gain : 5), cap);
          let w = clamp(ff + corr, -cap, cap) * ease;
          if (Math.sign(w) === Math.sign(e) && Math.abs(w * dt) > Math.abs(e)) w = e / Math.max(dt, 1e-4);
          this.yaw += w * dt;
          this.assisting = true;
        }
      }
    } else { this.assisting = false; this._locking = false; this._offT = 0; this._lockBlend = 0; }
    if (!this.assisting) this._assistBlend = 0;
    this.info.offAxisDeg = offAxis == null ? null : +(offAxis / DEG).toFixed(1);
    this.info.locking = !!this._locking;

    // --- distance --------------------------------------------------------
    let wantDist = crowd >= 3 ? CAM.distGroup : CAM.distDuel;
    if (slowMo > 0) wantDist *= 0.85;               // the kill reads closer
    this.dist = snap ? wantDist : damp(this.dist, wantDist, 2.5, dt);

    // --- solve the rig ---------------------------------------------------
    const L = this.yaw + Math.PI;
    const fx = Math.sin(L), fz = Math.cos(L);
    const rx = -Math.cos(L), rz = Math.sin(L);      // camera right
    let elev = Math.max(this.pitch, CAM.pitchMinOrbit) + oc.elev * Math.max(oeDyn, 0.5 * (this._engW || 0));
    const lookUp = Math.min(0, this.pitch - CAM.pitchMinOrbit);   // view-only tilt past the floor
    const shoulder = CAM.shoulder + oc.shoulder * oe;
    this.info.shoulder = +shoulder.toFixed(2);
    const sx = this.pivot.x + rx * shoulder, sz = this.pivot.z + rz * shoulder;

    // The podium wall: the rig may not leave the floor ellipse. Pulled in at
    // once (never through the wall), eased back out when the way clears.
    let d = this.dist;
    let clamped = false;
    if (this.bounds) {
      const ce = Math.cos(elev);
      const allowed = this._wallLimit(sx, sz, -fx * ce, -fz * ce, this.dist);
      if (allowed < this._wallDist || snap) this._wallDist = allowed;
      else this._wallDist = damp(this._wallDist, allowed, 3, dt);
      if (this._wallDist < this.dist - 1e-3) { d = Math.max(CAM.minDist, this._wallDist); clamped = true; }
    }
    // Pulled in close: rise and look down over the shoulder instead of
    // filling the screen with the player's back.
    const near = clamp((2.8 - d) / 1.6, 0, 1);
    if (near > 0) elev = Math.min(CAM.pitchMax, elev + near * 22 * DEG);

    const ce = Math.cos(elev), se = Math.sin(elev);
    let cx = sx - fx * ce * d, cz = sz - fz * ce * d;
    let cy = this.pivot.y + se * d;
    if (cy < CAM.minY) cy = CAM.minY;               // never below the sand
    this.pos.set(cx, cy, cz);

    const pv = elev + lookUp;                        // + = down
    const cpv = Math.cos(pv);
    this.look.set(cx + fx * cpv, cy - Math.sin(pv), cz + fz * cpv);

    this.info.targetDeg = targetPos ? +(this.angleTo(targetPos.x, targetPos.z) / DEG).toFixed(1) : null;
    this.info.assisting = this.assisting;
    this.info.wallClamped = clamped;
    this.info.dist = +d.toFixed(2);

    // Shake AFTER the solve: translational only, capped at +/-6 cm
    // (PRESENTATION_DIRECTION 7) — at 4.6 m the old 0.3 m jitter shook
    // the whole fight out of frame.
    // push-in (parry) and kick (a landed blow), after the solve like the shake
    if (this._push) {
      const P = this._push; P.t += dt;
      const k = P.t / P.dur, w = k >= 1 ? 0 : Math.sin(Math.PI * Math.min(1, k)) ;
      if (k >= 1) this._push = null;
      const fwd = P.frac * d * w;
      cx += fx * ce * fwd; cz += fz * ce * fwd; cy -= se * fwd;
    }
    if (this._kick) {
      const K = this._kick; K.t += dt;
      const w = K.t < 0.03 ? K.t / 0.03 : Math.exp(-(K.t - 0.03) / 0.06);
      if (K.t > 0.4) this._kick = null;
      cx += K.x * w; cz += K.z * w;
    }
    this.shake = Math.max(0, this.shake - dt * 3.2);
    const s = Math.min(0.12, this.shake * this.shake * 0.22);
    this.camera.position.set(
      cx + (Math.random() - 0.5) * s,
      Math.max(CAM.minY, cy + (Math.random() - 0.5) * s),
      cz + (Math.random() - 0.5) * s
    );
    this.camera.lookAt(this.look.x + this.camera.position.x - cx, this.look.y + this.camera.position.y - cy, this.look.z + this.camera.position.z - cz);
    this._introShot(dt);
  }

  /** The free band of the screen during the intro card, as NDC y [bottom, top]:
   *  between the top letterbox bar and the card (or, where the card sits high —
   *  touch screens — whichever side of it is taller). Read from the HUD itself. */
  _introBand() {
    const H = typeof innerHeight === "number" && innerHeight > 0 ? innerHeight : 0;
    let top = 0.08, cardTop = 0.6, cardBot = 0.88, bot = 0.92;
    if (H && typeof document !== "undefined") {
      const band = document.querySelector("#hd-intro .hd-band");
      const lbT = document.querySelector(".hd-lb.t"), lbB = document.querySelector(".hd-lb.b");
      const r = band && band.getBoundingClientRect();
      if (r && r.height > 4) { cardTop = r.top / H; cardBot = r.bottom / H; }
      // (the bars' full height, whether or not their slide-in has finished)
      if (lbT && lbT.offsetHeight) top = lbT.offsetHeight / H;
      if (lbB && lbB.offsetHeight) bot = 1 - lbB.offsetHeight / H;
    }
    const m = CAM.intro.margin;
    // above the card, or below it if that is where the room is
    const above = [top + m, cardTop - m], below = [cardBot + m, bot - m];
    const [a, b] = (above[1] - above[0]) >= (below[1] - below[0]) ? above : below;
    return [1 - 2 * b, 1 - 2 * a];                // screen fraction (from the top) -> NDC y
  }

  /**
   * THE OPENING SHOT. See CAM.intro. Runs after the rig has been solved and
   * placed; while the bout is in ENTRY or SALUTE it replaces (and at the end
   * blends out of) what the rig put on the lens.
   */
  _introShot(dt) {
    const I = CAM.intro, v = _liveView, c = v && v.ceremony;
    const st = c && c.state;
    const T = st === "entry" ? c.t : st === "salute" ? I.beats.entry + c.t : -1;
    if (T < 0 || !v.actors || !v.actors.size) { this._intro = null; this._introFix = null; this.info.intro = null; return; }
    // --- who is in the shot: every living body, feet to crown ---------------
    const pts = [];
    let px = 0, pz = 0, pn = 0, ox = 0, oz = 0, on = 0, mounted = false;
    const pl = v.actors.get("player");
    const myTeam = pl && pl.fighter ? pl.fighter.team : 0;
    for (const r of v.actors.values()) {
      const f = r.fighter, a = r.actor;
      if (!f || !a || !f.alive) continue;
      const p = a.root ? a.root.position : a.pos;
      const y0 = Math.max(0, p.y || 0);
      if (r.mounted) mounted = true;
      const h = r.mounted ? I.riderH : f.isBeast ? Math.max(0.9, (a.height || 1.1) * 1.1) : Math.max(1.6, (a.height || 1.8) + 0.15);
      pts.push(p.x, y0, p.z, p.x, y0 + h, p.z);
      // the line between the two parties: their marks (the sim's), not where they walk
      if (f.team === myTeam) { px += f.x; pz += f.z; pn++; } else { ox += f.x; oz += f.z; on++; }
    }
    if (!pts.length) return;
    if (!pn || !on) {                               // (one side only: look along the arena's long axis)
      px = pn ? px / pn : -1; pz = pn ? pz / pn : 0; ox = px + 1; oz = pz;
    } else { px /= pn; pz /= pn; ox /= on; oz /= on; }
    let ux = ox - px, uz = oz - pz;
    const ul = Math.hypot(ux, uz) || 1; ux /= ul; uz /= ul;
    // the player's right (forward (sin, cos), left (cos, -sin)): the lens sits
    // on that side, looking back across the line and a little toward his foes
    const rx = -uz, rz = ux;
    // (finish lane: the joust looks DOWN the lists from behind the player's rider - _introJoust)
    let fx = -rx * Math.cos(I.across) + ux * Math.sin(I.across), fz = -rz * Math.cos(I.across) + uz * Math.sin(I.across);
    const fl = Math.hypot(fx, fz); fx /= fl; fz /= fl;
    const psi = Math.atan2(fx, fz);
    // --- the screen window --------------------------------------------------
    const [yb, yt] = this._introBand();
    const xl = -I.halfW, xr = I.halfW;
    const ty = Math.tan(I.fov * DEG / 2), tx = ty * (this.camera.aspect || 16 / 9);
    // --- fit: for this heading, the lowest pitch whose lens stays over the
    // sand or well clear above the stands --------------------------------
    // (bisected, not stepped: the pitch is then a smooth function of where
    // the men are, and the lens glides instead of ticking from step to step)
    let best = mounted && pl && pl.actor ? this._introJoust(pl, ux, uz, yb, ty) : this._introFit(pts, psi, I.pitch, xl, xr, yb, yt, tx, ty);
    if (!(mounted && pl && pl.actor) && !this._introClear(best.pos, pts)) {
      let lo = I.pitch, hi = I.pitchMax;
      best = this._introFit(pts, psi, hi, xl, xr, yb, yt, tx, ty);
      if (this._introClear(best.pos, pts)) {
        for (let it = 0; it < 14; it++) {
          const mid = (lo + hi) / 2, s = this._introFit(pts, psi, mid, xl, xr, yb, yt, tx, ty);
          if (this._introClear(s.pos, pts)) { hi = mid; best = s; } else lo = mid;
        }
      }
    }
    // --- ease with them; snap on the first frame of the entry -----------------
    let S = this._intro;
    if (!S || T < (S.T || 0) - 0.5) {
      S = this._intro = { T, pos: best.pos.clone(), psi: best.psi, th: best.th };
    } else {
      const k = 1 - Math.exp(-I.follow * Math.max(0, dt));
      S.pos.lerp(best.pos, k);
      S.psi += _wrapPi(best.psi - S.psi) * k;
      S.th += (best.th - S.th) * k;
      S.T = T;
    }
    // --- hand over to the rig over the last `blend` s of the salute -------------
    // Each lens is reduced to where it stands and the point it is centred on
    // (the intro: the middle of everyone, at its depth; the rig: the point on
    // its own axis at that same middle's distance); the hand-over moves the
    // one to the other and keeps looking at the moving centre — the two
    // parties stay in the picture the whole way instead of swinging out of it.
    let mx = 0, my = 0, mz = 0;
    for (let i = 0; i < pts.length; i += 3) { mx += pts[i]; my += pts[i + 1]; mz += pts[i + 2]; }
    const nP = pts.length / 3; mx /= nP; my /= nP; mz /= nP;
    const ce = Math.cos(S.th);
    _ioF.set(Math.sin(S.psi) * ce, -Math.sin(S.th), Math.cos(S.psi) * ce);
    const dI = Math.max(1, (mx - S.pos.x) * _ioF.x + (my - S.pos.y) * _ioF.y + (mz - S.pos.z) * _ioF.z);
    _ioR.copy(S.pos).addScaledVector(_ioF, dI);                       // intro: centre
    this.camera.getWorldDirection(_ioU);
    const rp = _ioP.copy(this.camera.position);
    const dF = Math.max(2, Math.hypot(mx - rp.x, my - rp.y, mz - rp.z));
    _ioZ.copy(rp).addScaledVector(_ioU, dF);                          // rig: centre
    const total = I.beats.entry + I.beats.salute;
    const u = clamp((T - (total - I.blend)) / I.blend, 0, 1);
    const e = u * u * (3 - 2 * u);
    // the way there is an ORBIT about the middle of everyone (bearing, ground
    // distance and height each eased), not a straight line: a straight line
    // from the side of the sand to behind the player ran past him and
    // dropped him off the edge of the frame
    const aI = Math.atan2(S.pos.x - mx, S.pos.z - mz), aF = Math.atan2(rp.x - mx, rp.z - mz);
    const dIh = Math.hypot(S.pos.x - mx, S.pos.z - mz), dFh = Math.hypot(rp.x - mx, rp.z - mz);
    const a = aI + _wrapPi(aF - aI) * e, dh = dIh + (dFh - dIh) * e, hy = S.pos.y + (rp.y - S.pos.y) * e;
    const fov = I.fov + (CAM.fov - I.fov) * e;
    if (Math.abs(this.camera.fov - fov) > 1e-3) { this.camera.fov = fov; this.camera.updateProjectionMatrix(); }
    const cxp = mx + Math.sin(a) * dh, czp = mz + Math.cos(a) * dh;
    // (never under the guard over the wall and the stands while it travels;
    // eased off over the last quarter, where the lens is the rig's own)
    // (the guard is held as it falls away — crossing the wall at speed it
    // dropped ~2 m in a frame, a kink in the glide; rising, it is met at once)
    // (new fight: let go over the last HALF of the glide, eased — over the last quarter, in the
    // joust, whose rig sits right at the end wall, the lens fell 14 m in 0.3 s onto the rider)
    const g2 = clamp((1 - e) * 2, 0, 1), gate = g2 * g2 * (3 - 2 * g2);
    // (finish lane: not in the joust - its lens and the rig both stand inside the wall, and the guard
    // near the wall lifted the lens over the rider while it still looked at him: the rider left the frame)
    const ex = mounted ? 0 : Math.max(0, this._introGuardY(cxp, czp) - hy);
    if (S.ex == null || ex >= S.ex) S.ex = ex;
    else S.ex += (ex - S.ex) * (1 - Math.exp(-6 * Math.max(0, dt)));
    const hyG = hy + S.ex * gate;
    this.camera.position.set(cxp, hyG, czp);
    this.camera.lookAt(_ioR.lerp(_ioZ, e));
    this.camera.updateMatrixWorld(true);
    // and while it travels, nobody leaves the middle of the width: the view
    // turns (about the vertical) by exactly what brings the outermost man
    // back inside it — nothing when all are in, so the rig's own framing at
    // the end of the glide is untouched
    // (and if, closing in, they spread wider than that, the lens stays wide
    // enough to hold them — the rig's own lens at the end holds them anyway)
    // (v69 critic: these corrections were applied raw, frame by frame — the
    // lens widened 60 -> 65.8 deg in ONE frame as the glide began, because the
    // width allowed dropped at once from the shot's `halfW` to `glideHalfW`,
    // and near the end it turned 5-6 deg and narrowed 3-4 deg a frame. Now the
    // width allowed eases from the one to the other with the glide, every
    // correction is eased in time (CAM.intro.fix), and all of them are let go
    // over the last stretch of the glide so the rig's own view is reached
    // without a step. In the joust the swoop down to the rider dropped him
    // under the bottom of the frame: the height is held too (`vBand`).)
    {
      const asp = this.camera.aspect || 16 / 9;
      const allowW = I.halfW + (I.glideHalfW - I.halfW) * e;
      const panel = e > 0 ? this._introPanel() : null;
      const txBase = Math.tan(fov * DEG / 2) * asp;
      let lo = Infinity, hi = -Infinity, vlo = Infinity, vhi = -Infinity;   // tangents off the view axis
      for (let i = 0; i < pts.length; i += 3) {
        _ioU.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(this.camera.matrixWorldInverse);
        if (-_ioU.z < 0.5) continue;
        const tn = _ioU.x / -_ioU.z, tv = _ioU.y / -_ioU.z;
        if (tn < lo) lo = tn; if (tn > hi) hi = tn;
        if (tv < vlo) vlo = tv; if (tv > vhi) vhi = tv;
      }
      // targets: a wider lens, a turn about the vertical, a tilt — in angles
      let wideT = 0, turnT = 0, tiltT = 0;
      if (hi > lo) {
        let txc = txBase;
        const txNeed = (hi - lo) / (2 * allowW);
        if (txNeed > txc) txc = Math.min(txNeed, Math.tan(40 * DEG) * asp);
        wideT = 2 * Math.atan(txc / asp) / DEG - fov;
        const w = allowW * txc;
        let need = 0;                                 // (in tangent units)
        if (hi - lo <= 2 * w) { if (lo < -w) need = lo + w; else if (hi > w) need = hi - w; }
        else need = (lo + hi) / 2;
        turnT = Math.atan(need);
        // the height: feet above the bottom `vBand[0]`, crowns under the top
        // `vBand[1]` of the frame (only once the card is down: before the
        // glide the shot is fitted above it)
        if (e > 0 && vhi > vlo) {
          tiltT = this._introTilt(pts, Math.tan((fov + wideT) * DEG / 2), asp, I.vBand, panel);
          // (too tall for the band — the far rider at the top, the near one
          // over the HUD panel at the bottom of the joust's swoop: a wider lens)
          if (this._tiltOver > 0) wideT = Math.min(80 - fov, wideT + (this._tiltOver / DEG) * 1.3);
        }
      }
      // let go over the end of the glide: at FIGHT the lens is the rig's own
      const g = 1 - clamp((e - I.fixOut) / (1 - I.fixOut), 0, 1), gg = g * g * (3 - 2 * g);
      let F = this._introFix;
      if (!F || T < (F.T || 0) - 0.5) F = this._introFix = { T, wide: 0, turn: 0, tilt: 0 };
      // (eased toward what is needed — faster while the need grows, so a man
      // near the edge is caught — and scaled down by the let-go, which is
      // itself smooth and exactly zero at FIGHT)
      const k = 1 - Math.exp(-I.fix * Math.max(0, dt)), kUp = Math.min(1, k * 1.8);
      F.wide += (wideT - F.wide) * (wideT > F.wide ? kUp : k);
      F.turn += (turnT - F.turn) * (Math.abs(turnT) > Math.abs(F.turn) ? kUp : k);
      F.tilt += (tiltT - F.tilt) * (Math.abs(tiltT) > Math.abs(F.tilt) ? kUp : k);
      F.T = T;
      // (the wider lens is let go over a longer stretch: a lens narrowing by
      // 20 deg in the last quarter of a second read as a zoom snap — k2)
      const gw = 1 - clamp((e - I.fixOutWide) / (1 - I.fixOutWide), 0, 1);
      // (and the tilt over a shorter one: the rig itself has the men clear of
      // the bottom and the HUD panel, so there is little left to let go — and
      // in the joust the swoop down to the rider is lowest late in the glide)
      const gt = 1 - clamp((e - I.fixOutTilt) / (1 - I.fixOutTilt), 0, 1), gtt = gt * gt * (3 - 2 * gt);
      const aw = F.wide * gw * gw * (3 - 2 * gw), at = F.turn * gg, al = F.tilt * gtt;
      F.applied = [aw, at, al];
      if (Math.abs(aw) > 1e-3) { this.camera.fov = fov + aw; this.camera.updateProjectionMatrix(); }
      if (Math.abs(at) > 1e-5) this.camera.rotateOnWorldAxis(_ioUpY, -at);
      if (Math.abs(al) > 1e-5) this.camera.rotateX(al);
      this.camera.updateMatrixWorld(true);
      // THE HARD EDGE. The eased correction trails a man walking out toward
      // the edge; past `hardW` of the half-width (or `hardV` of the half-
      // height) the least turn / tilt that brings him back is added at once —
      // a continuous function of where the men are, so it never jumps (only
      // a man already at that edge moves it), and let go with the rest.
      if (gg > 0 || gtt > 0) {
        let lo2 = Infinity, hi2 = -Infinity, vl2 = Infinity, vh2 = -Infinity;
        for (let i = 0; i < pts.length; i += 3) {
          _ioU.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(this.camera.matrixWorldInverse);
          if (-_ioU.z < 0.5) continue;
          const tn = _ioU.x / -_ioU.z, tv = _ioU.y / -_ioU.z;
          if (tn < lo2) lo2 = tn; if (tn > hi2) hi2 = tn;
          if (tv < vl2) vl2 = tv; if (tv > vh2) vh2 = tv;
        }
        if (hi2 > lo2) {
          const tyc = Math.tan(this.camera.fov * DEG / 2), w = I.hardW * tyc * asp;
          let need = 0;
          if (lo2 < -w && hi2 < w) need = Math.atan(lo2) - Math.atan(-w);
          else if (hi2 > w && lo2 > -w) need = Math.atan(hi2) - Math.atan(w);
          const tilt = e > 0 ? this._introTilt(pts, tyc, asp, I.hardV, panel, I.hardPanel) : 0;
          if (need) this.camera.rotateOnWorldAxis(_ioUpY, -need * gg);
          if (tilt) this.camera.rotateX(tilt * gtt);
          if (need || tilt) this.camera.updateMatrixWorld(true);
        }
      }
    }
    this.info.intro = { state: st, t: +T.toFixed(2), blend: +e.toFixed(3), pitchDeg: +(S.th / DEG).toFixed(1), pos: [+S.pos.x.toFixed(1), +S.pos.y.toFixed(1), +S.pos.z.toFixed(1)], band: [+yb.toFixed(3), +yt.toFixed(3)],
      fix: this._introFix && this._introFix.applied ? [+this._introFix.applied[0].toFixed(2), +(this._introFix.applied[1] / DEG).toFixed(2), +(this._introFix.applied[2] / DEG).toFixed(2)] : null };
  }

  /** The player's own HUD panel (bottom left) as NDC: its right edge x and
   *  its top y; null when it is not on screen. Read from the HUD itself. */
  _introPanel() {
    if (typeof document === "undefined" || typeof innerWidth !== "number" || !innerWidth || !innerHeight) return null;
    const el = document.querySelector("#hd-me");
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.top >= innerHeight) return null;
    // (finish lane: on a touch screen the plate sits at the TOP left; read as a bottom panel, the feet
    // were asked to clear its top edge - above the frame - and the hand-over tilted onto bare sand)
    if (r.top + r.height / 2 < innerHeight / 2) return null;
    return { x: (r.right / innerWidth) * 2 - 1, y: 1 - (r.top / innerHeight) * 2 };
  }

  /** The least tilt (rad, + = up) that puts every body's feet above the
   *  bottom `band[0]` of the half-height (above the player's HUD panel where
   *  it is over that panel, `pm` of NDC clear of it) and every crown under
   *  the top `band[1]`; the middle of the two when both cannot be had. */
  _introTilt(pts, tyc, asp, band, panel, pm = CAM.intro.panelMargin) {
    const txc = tyc * asp;
    // after a tilt t every body's bearing a becomes a - t: the feet need
    // t <= a - floor (dn: the least of these), the crowns t >= a - roof (up)
    let dn = Infinity, up = -Infinity;
    for (let i = 0; i < pts.length; i += 3) {
      _ioU.set(pts[i], pts[i + 1], pts[i + 2]).applyMatrix4(this.camera.matrixWorldInverse);
      if (-_ioU.z < 0.5) continue;
      const tv = _ioU.y / -_ioU.z, ndcX = (_ioU.x / -_ioU.z) / txc;
      let lim = -band[0];
      if (panel && ndcX < panel.x + 0.04) lim = Math.max(lim, panel.y + pm);
      dn = Math.min(dn, Math.atan(tv) - Math.atan(lim * tyc));
      up = Math.max(up, Math.atan(tv) - Math.atan(band[1] * tyc));
    }
    this._tiltOver = 0;
    if (!(dn < Infinity)) return 0;
    if (up > dn) { this._tiltOver = up - dn; return (up + dn) / 2; }   // (cannot have both: the middle, and say by how much)
    return dn < 0 ? dn : up > 0 ? up : 0;   // the least tilt that does
  }

  /** FINISH LANE (2026-12-07): THE JOUST'S OPENING. The two riders stand at the ends of a ~60 m tilt: any
   *  lens holding both from the side was so high that they were specks for the whole card, and its glide
   *  down to the rider ran through the podium's striped awning (critic). The lens rides behind and above
   *  the player's own rider, looking down the lists at the other (small, ahead, in the middle), inside the
   *  podium wall, pitched so his horse's hooves sit just above the card. */
  _introJoust(pl, ux, uz, yb, ty) {
    const I = CAM.intro, J = I.joust, b = this.bounds;
    const pr = pl.actor.root ? pl.actor.root.position : pl.actor.pos;
    // the far rider: along the lists from him (the sim's other end)
    const fx = pr.x + ux * J.far, fz = pr.z + uz * J.far;
    let back = J.back;
    const rx = -uz, rz = ux;   // his right
    const inside = (x, z) => !b || Math.sqrt((x * x) / (b.a * b.a) + (z * z) / (b.b * b.b)) <= I.insideMax;
    for (let i = 0; i < 12 && !inside(pr.x - ux * back + rx * J.side, pr.z - uz * back + rz * J.side); i++) back *= 0.85;
    // low enough that the far rider is not lost over the top of the frame (the wall shortens `back`)
    const h = Math.min(J.h, Math.max(2.4, back * Math.tan(J.maxA)));
    const pos = new THREE.Vector3(pr.x - ux * back + rx * J.side, h, pr.z - uz * back + rz * J.side);
    const psi = Math.atan2(fx - pos.x, fz - pos.z);
    // his hooves just above the card: pitch from the near rider's ground distance along the view
    const along = (pr.x - pos.x) * Math.sin(psi) + (pr.z - pos.z) * Math.cos(psi);
    const alpha = Math.atan2(h - (pr.y || 0), Math.max(1, along));
    // (it may look a little UP: with the card at the top of a touch screen the band is low, and the far rider
    // must stay under the card's bottom edge)
    const th = clamp(alpha - Math.atan(-(yb + J.footUp) * ty), -12 * DEG, 50 * DEG);
    return { pos, psi, th };
  }

  /** The nearest lens of heading `psi`, pitch `th` (down) that holds every
   *  point inside the window [xl,xr] x [yb,yt] (NDC); centred in the slack. */
  _introFit(pts, psi, th, xl, xr, yb, yt, tx, ty) {
    const ce = Math.cos(th), se = Math.sin(th);
    const F = _ioF.set(Math.sin(psi) * ce, -se, Math.cos(psi) * ce);
    const R = _ioR.set(-Math.cos(psi), 0, Math.sin(psi));
    const U = _ioU.crossVectors(R, F);
    let A = Infinity, B = Infinity, C = Infinity, D = Infinity, Z = Infinity;
    for (let i = 0; i < pts.length; i += 3) {
      const x = pts[i], y = pts[i + 1], z = pts[i + 2];
      const qx = R.x * x + R.y * y + R.z * z, qy = U.x * x + U.y * y + U.z * z, qz = F.x * x + F.y * y + F.z * z;
      A = Math.min(A, qx - xl * tx * qz);
      B = Math.min(B, xr * tx * qz - qx);
      C = Math.min(C, qy - yb * ty * qz);
      D = Math.min(D, yt * ty * qz - qy);
      Z = Math.min(Z, qz);
    }
    const cz = Math.min((A + B) / ((xr - xl) * tx), (C + D) / ((yt - yb) * ty), Z - CAM.intro.minDepth);
    const cx = ((A + xl * tx * cz) + (xr * tx * cz - B)) / 2;
    const cy = ((C + yb * ty * cz) + (yt * ty * cz - D)) / 2;
    const pos = new THREE.Vector3().addScaledVector(R, cx).addScaledVector(U, cy).addScaledVector(F, cz);
    return { pos, psi, th };
  }

  /** Height of the stands (and the heads of the crowd in them) `out` m beyond
   *  the podium wall; 0 over the sand. */
  _standsY(x, z) {
    const I = CAM.intro, b = this.bounds;
    const n = Math.sqrt((x * x) / (b.a * b.a) + (z * z) / (b.b * b.b));
    if (n <= 1) return 0;
    // (no lower than the rim: the striped awning over the podium tier and
    // the emperor's and editor's boxes stand ~10 m — dressing.js)
    return Math.max(I.rimH, I.podiumH + (n - 1) * Math.min(b.a, b.b) * I.standsSlope + I.crowdH);
  }

  /** A usable lens: over the sand, or well clear above the stands — and, from
   *  there, a clear line to every man (the podium and the seats between a
   *  lens out over the stands and a man at the near gate hid him). */
  /** The least height a lens may have at (x, z): `standsClear` over the
   *  stands, and the same over the sand next to the wall, eased to nothing
   *  `rimRamp` m in — continuous, so a lens kept above it never drops through
   *  the awning or a box as it crosses the wall. */
  _introGuardY(x, z) {
    const I = CAM.intro, b = this.bounds;
    if (!b) return 0;
    const n = Math.sqrt((x * x) / (b.a * b.a) + (z * z) / (b.b * b.b));
    const out = (n - 1) * Math.min(b.a, b.b);
    if (out >= 0) return this._standsY(x, z) + I.standsClear;
    return (I.rimH + I.standsClear) * clamp(1 + out / I.rimRamp, 0, 1);
  }

  _introClear(p, pts) {
    const I = CAM.intro, b = this.bounds;
    if (!b) return true;
    if (p.y < 2.2) return false;
    // (finish lane: over the sand, inside the podium wall)
    if (Math.sqrt((p.x * p.x) / (b.a * b.a) + (p.z * p.z) / (b.b * b.b)) > I.insideMax) return false;
    if (p.y < this._introGuardY(p.x, p.z)) return false;
    if (!pts) return true;
    for (let i = 0; i < pts.length; i += 6) {             // (feet of each body: the lowest, most hidden point)
      const x = pts[i], y = pts[i + 1] + 0.3, z = pts[i + 2];
      for (let k = 1; k < 16; k++) {
        const s = k / 16, qx = p.x + (x - p.x) * s, qy = p.y + (y - p.y) * s, qz = p.z + (z - p.z) * s;
        if (qy < this._standsY(qx, qz)) return false;
      }
    }
    return true;
  }
}

/**
 * 0..1 of a blow's wind-up at the sim's elapsed time `e` (f.phaseT), for the
 * ground fan. `sw` = { W: the wind-up's total (the swing event's windupT, or
 * the swing_hold's new total), hold: { at, extra } | null }. A delayed blow's
 * fill stops at `at` for `extra` and is full exactly at W (the impact).
 */
export function windupProgress(sw, e) {
  const W = Math.max(0.05, sw.W || 0.4);
  const h = sw.hold;
  if (!h || !(h.extra > 0)) return Math.min(1, Math.max(0, e / W));
  const W0 = Math.max(0.05, W - h.extra);
  const u = e < h.at ? e : e < h.at + h.extra ? h.at : e - h.extra;
  return Math.min(1, Math.max(0, u / W0));
}

/**
 * Can this blow be parried? The sim names it (`unparryable`, ship pass); a sim
 * without the flag follows the same rule it already plays by (round 4): a kick
 * opens a guard rather than meeting a parry, and the giant's sweeps beat any
 * guard. A beast's lunge is not a man's blow: no claim either way.
 */
export function isUnparryable(e, f) {
  if (e && e.unparryable !== undefined) return !!e.unparryable;
  if (!e || !e.move) return false;
  if (e.move === "kick") return true;
  return !!(f && f.armaturaId === "minotaur");
}
const _ioF = new THREE.Vector3(), _ioR = new THREE.Vector3(), _ioU = new THREE.Vector3(), _ioZ = new THREE.Vector3();
const _ioP = new THREE.Vector3(), _ioUpY = new THREE.Vector3(0, 1, 0);
