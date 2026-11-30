// tools/cast/build_moves.mjs — generate runtime/data/moves.js (the move table) from
// assets/cast/clips/manifest.json + the design in _spec/COMBAT_DIRECTION.md 4.1-4.5.
//
//   node tools/cast/build_moves.mjs            write runtime/data/moves.js + _work/moves/report.json
//   node tools/cast/build_moves.mjs --print    also print the per-class table
//
// Reads (read-only): manifest.json, assets/cast/bodies.json, runtime/data/weapons.js (WEAPONS,
// ARMATURAE, FOOTWORK, mobility), the clip GLBs (chain pose distances, via clip_pose.mjs).
// Everything a person chose is in PICKS below, with the reason; every number is computed.
// README "Moves" documents every field.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { readClip, poseAt, poseDistance } from "./clip_pose.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const GAME = path.resolve(HERE, "../..");
const MAN = JSON.parse(fs.readFileSync(path.join(GAME, "assets/cast/clips/manifest.json"), "utf8"));
const BODIES = JSON.parse(fs.readFileSync(path.join(GAME, "assets/cast/bodies.json"), "utf8")).bodies;
const W = await import(pathToFileURL(path.join(GAME, "runtime/data/weapons.js")).href);
const { WEAPONS, ARMATURAE, FOOTWORK, mobility } = W;
const OUT_JS = path.join(GAME, "runtime/data/moves.js");
const REPORT = path.join(HERE, "_work/moves/report.json");
const PRINT = process.argv.includes("--print");

// ---------------------------------------------------------------------------------------------
// Design (COMBAT_DIRECTION.md). Gladius base; other weapons scale wind-up by weapon.windup / 0.39
// and recovery by weapon.recover / 1.01 (4.4). Lunge = design cap in metres (4.1).
// ---------------------------------------------------------------------------------------------
const SIM_HZ = 60;
const RATE_TARGET = 1.15;          // 4.4: wind-ups within +-15 % of the clip's natural strike time -> trim the lead-in above 1.15x
const CHAIN_RATE_MAX = 1.35;       // 4.4 clamp, used where a chain continues a take (trimming there = a pose jump)
const RATE_MIN = 0.75, RATE_MAX_PROBE = 1.5;   // brief / probe band (1.5 = where a wind-up reads as a jerk, proof lane)
const REC_MIN = 0.6, REC_MAX = 1.6;            // 4.4: recovery part 0.6-1.6x
const REC_TRAVEL_MAX = 0.25;                    // 4.1: attack floor 1.05 -> rest floor 1.30 m
const SPEC = {
  light1:  { cls: "light",  windup: 0.34, active: 0.10, recover: 1.06, chainGap: 0.25, lunge: 0.55, range: 1.07 },
  light2:  { cls: "light",  windup: 0.30, active: 0.10, recover: 1.06, chainGap: 0.25, lunge: 0.55, range: 1.07 },
  light3:  { cls: "light3", windup: 0.42, active: 0.12, recover: 1.10, chainGap: null, lunge: 0.65, range: 1.10 },
  thrust:  { cls: "thrust", windup: 0.40, active: 0.10, recover: 0.95, chainGap: null, lunge: 0.90, range: 1.22 },
  heavy:   { cls: "heavy",  windup: 0.75, active: 0.14, recover: 1.05, chainGap: null, lunge: 0.95, range: 1.11 },
  kick:    { cls: "kick",   windup: 0.30, active: 0.08, recover: 0.70, chainGap: null, lunge: 0.45, rangeFixed_m: 1.20 },
  riposte: { cls: "riposte", windup: 0.22, active: 0.10, recover: 0.80, chainGap: null, lunge: 0.60, range: null },
};
SPEC.bash = { ...SPEC.kick, cls: "bash" };
SPEC.light2b = { ...SPEC.light2 };                         // paired blades: the 4-blow chain's third blow
const STEP = { step_left: [1.9, "x+"], step_right: [1.9, "x-"], step_back: [1.6, "z-"], step_in: [1.4, "z+"] };  // 4.2, m in 0.36 s
const STEP_TIME = 0.36;

// The roster's weapon classes (manifest vocabulary) and who fields them (runtime/data/weapons.js
// ARMATURAE + roster.js, read-only). Bodies = assets/cast/<slug>; paegniarius has none (X Bot scale).
const CLASSES = {
  sword_shield:    { weapon: "gladius", set: "ss", shield: true,  armaturae: ["murmillo", "secutor", "provocator"] },
  curved_shield:   { weapon: "sica",    set: "ss", shield: true,  armaturae: ["thraex"] },
  spear_shield:    { weapon: "hasta",   set: "ss", shield: true,  armaturae: ["hoplomachus", "eques"], polearm: true },
  trident_net:     { weapon: "trident", set: "gs", shield: false, armaturae: ["retiarius"], polearm: true },
  boss_greatblade: { weapon: "spatha",  set: "gs", shield: false, armaturae: ["minotaur"] },
  onehand_heavy:   { weapon: "gladius", set: "ax", shield: false, armaturae: ["crupellarius"] },
  arm_blade:       { weapon: "sica",    set: "ax", shield: false, armaturae: ["scissor"] },
  dual_swords:     { weapon: "dimachaerus", set: "ax", shield: false, armaturae: ["dimachaerus"], dual: true },
  rudis:           { weapon: "rudis",   set: "ax", shield: false, armaturae: ["paegniarius"] },
};

// ---------------------------------------------------------------------------------------------
// PICKS — which clip serves which slot, per clip family. Chosen by the numbers this script prints
// (rate, lunge / travel, pose distance) AND by looking at the damage-tick frames
// (qc/moves_<class>.jpg). Reasons inline. `ev` = index into strike.strike_cones (a blow inside a
// combo); `chain: true` = continue the previous chain blow's clip from where it was cut (same clip,
// so the pose never jumps). `missing` = the authored clip another lane is making; `standIn` plays
// until it lands.
// ---------------------------------------------------------------------------------------------
const PICKS = {
  ss: {
    // S&S "slash (2)" is a r2l -> l2r -> overhead combination with a step on each blow: exactly the
    // spec chain, played continuously so light 2 and 3 start on light 1's / 2's own pose.
    light1: { clip: "ss_attack_combo", ev: 0 },
    light2: { clip: "ss_attack_combo", ev: 1, chain: true },
    // NOT the combo's own third blow (an overhead): traced with the real gladius on the murmillo it
    // comes down 25 deg to his right and ends 0.89 m ahead, 0.45 m short of the opponent. The
    // lunging cut "attack (3)" lands 1.38 m ahead, dead ahead (bench trace, 2026-11-30); cost: a
    // 40 deg pose jump where it takes over from the combo.
    light3: { clip: "ss_attack_lunge" },
    // authored by lane "author" (tools/cast/author_clips2.py), in the manifest since 2026-11-30
    thrust: { clip: "thrust_1h_shield" },
    // the big overhead "slash (4)" (spec 3.1: the heavy reads as the big overhead). Known short:
    // the real tip ends 0.87 m ahead, 17 deg right, vs 0.92 x the heavy's strike range (1.38 m).
    heavy: { clip: "ss_attack_overhead" },
    kick: { clip: "ss_kick" },
    bash: { missing: "shield_punch", standIn: { clip: "ss_kick" } },
    // a quick cut that starts already moving: the single r2l slash, entered late
    riposte: { clip: "ss_attack_r2l" },
  },
  ss_spear: {   // spear + parmula: every blow is the thrust (weapons.js resolveMove: polearm -> thrust)
    // the one-hand shield thrust is the nearest stand-in for an overhand spear thrust
    thrust: { missing: "thrust_spear_overhand", standIn: { clip: "thrust_1h_shield" } },
    heavy: { clip: "ss_attack_overhead" },
    kick: { clip: "ss_kick" },
    bash: { missing: "shield_punch", standIn: { clip: "ss_kick" } },
    riposte: { missing: "thrust_spear_overhand", standIn: { clip: "thrust_1h_shield" } },
  },
  gs: {
    // the single r2l slash opens; great-sword "slash (2)" (an overhead, then an l2r sweep, one take)
    // gives light 2 and 3. Measured: r2l's end pose -> the combo's lead-in 2.3 deg mean; the other
    // order (combo first, r2l last) jumps 38 deg at the hips.
    light1: { clip: "gs_attack_r2l" },
    light2: { clip: "gs_attack_combo", ev: 0 },
    light3: { clip: "gs_attack_combo", ev: 1, chain: true },
    thrust: { missing: "thrust_2h_polearm", standIn: { clip: "gs_attack_l2r" } },
    heavy: { clip: "gs_attack_spin" },
    kick: { clip: "gs_kick" },
    riposte: { clip: "gs_attack_r2l" },
  },
  gs_trident: {  // trident: every blow is the thrust (polearm); no thrust in the great-sword pack:
    // the authored one-hand thrust reads as a thrust (a sweep does not) until the 2-hand one lands
    thrust: { missing: "thrust_2h_polearm", standIn: { clip: "thrust_1h_shield" } },
    heavy: { clip: "gs_attack_spin" },
    kick: { clip: "gs_kick" },
    riposte: { missing: "thrust_2h_polearm", standIn: { clip: "thrust_1h_shield" } },
  },
  ax_dual: {
    // paired blades, four blows: the low spin opens (its end -> combo ver. 2's lead-in is the
    // nearest pose of any axe attack, 25.6 deg mean), then combo ver. 2's three blows in one take
    light1: { clip: "ax_attack_spin_low" },
    light2: { clip: "ax_combo_2", ev: 0 },
    light2b: { clip: "ax_combo_2", ev: 1, chain: true },
    light3: { clip: "ax_combo_2", ev: 2, chain: true },
  },
  ax: {
    // Axe "combo ver. 2" is again r2l -> l2r -> overhead in one continuous take.
    light1: { clip: "ax_combo_2", ev: 0 },
    light2: { clip: "ax_combo_2", ev: 1, chain: true },
    light3: { clip: "ax_combo_2", ev: 2, chain: true },
    // no thrust exists for a free-hand fighter, and none is being authored: thrust_1h is a NEW request
    thrust: { missing: "thrust_1h", standIn: { clip: "ax_attack_backhand" } },
    heavy: { clip: "ax_attack_downward" },
    kick: { clip: "ax_kick_front" },
    riposte: { clip: "ax_attack_horizontal" },
  },
};

// Non-attack slots per family: [slot, clip | {missing, standIn}].
const OTHER = {
  ss: {
    guard_raise: "ss_block_raise", guard_hold: "ss_block_hold", guard_lower: "ss_block_lower", guard_hit: "ss_block_hit",
    parry: { missing: "parry_beat", standIn: "ss_block_hit" },
    hit_light: "ss_hit_light", hit_heavy: "ss_hit_heavy", hit_from_left: "hit_from_left", hit_from_right: "hit_from_right",
    stagger: "hit_gut", guard_break: "ax_block_hit", reel: "injured_stumble",
    death_back: "ss_death_back", death_fwd: "ss_death_fwd",
    idle: "ss_idle_relaxed", guard_idle: "ss_guard_idle",
    walk_fwd: "ss_walk_fwd", walk_back: "ss_walk_back", strafe_left: "ss_strafe_left", strafe_right: "ss_strafe_right", run: "ss_run_fwd",
    turn_left: "ss_turn_left", turn_right: "ss_turn_right", turn_180: "ss_turn_180",
    taunt: "taunt_battlecry", injured_idle: "injured_idle", injured_walk: "injured_walk", injured_walk_back: "injured_walk_back",
    step_left: { missing: "step_left", standIn: "ss_strafe_left_fast" }, step_right: { missing: "step_right", standIn: "ss_strafe_right_fast" },
    step_back: { missing: "step_back", standIn: "ss_run_back" }, step_in: { missing: "step_in", standIn: "ss_run_fwd" },
  },
  gs: {
    guard_raise: "gs_block_raise", guard_hold: "gs_block_hold", guard_lower: "gs_block_lower", guard_hit: "gs_block_hit",
    parry: { missing: "parry_beat", standIn: "gs_block_hit" },
    hit_light: "gs_hit_head", hit_heavy: "gs_hit_gut", hit_from_left: "hit_from_left", hit_from_right: "hit_from_right",
    stagger: "hit_gut", guard_break: "ax_block_hit", reel: "injured_stumble",
    death_back: "gs_death_back", death_fwd: "gs_death_fwd",
    idle: "gs_idle_relaxed", guard_idle: "gs_guard_idle",
    walk_fwd: "gs_walk_fwd", walk_back: "gs_walk_back", strafe_left: "gs_strafe_left", strafe_right: "gs_strafe_right", run: "gs_run_fwd",
    turn_left: "gs_turn_left", turn_right: "gs_turn_right", turn_180: "gs_turn_180",
    taunt: "taunt_battlecry", injured_idle: "injured_idle", injured_walk: "injured_walk", injured_walk_back: "injured_walk_back",
    step_left: { missing: "step_left", standIn: "gs_strafe_left_fast" }, step_right: { missing: "step_right", standIn: "gs_strafe_right_fast" },
    step_back: { missing: "step_back", standIn: "gs_run_back" }, step_in: { missing: "step_in", standIn: "gs_run_fwd" },
  },
  ax: {
    // the axe pack has no block raise / lower: the driver blends guard idle <-> block hold
    guard_raise: { missing: "guard_raise_1h", standIn: "ax_block_hold", blend_s: 0.12 }, guard_hold: "ax_block_hold",
    guard_lower: { missing: "guard_lower_1h", standIn: "ax_guard_idle", blend_s: 0.15 }, guard_hit: "ax_block_hit",
    parry: { missing: "parry_beat", standIn: "ax_block_hit" },
    // 4.7: the flinch is the S&S impact for everyone (upper body only)
    hit_light: "ss_hit_light", hit_heavy: "hit_gut", hit_from_left: "hit_from_left", hit_from_right: "hit_from_right",
    stagger: "hit_gut", guard_break: "ax_block_hit", reel: "injured_stumble",
    death_back: "ss_death_back", death_fwd: "ss_death_fwd",
    idle: { missing: "idle_relaxed_1h", standIn: "ax_guard_idle" }, guard_idle: "ax_guard_idle",
    walk_fwd: "ax_walk_fwd", walk_back: "ax_walk_back", strafe_left: "ax_strafe_left", strafe_right: "ax_strafe_right", run: "ax_run_fwd",
    turn_left: "ax_turn_left", turn_right: "ax_turn_right", turn_180: { missing: "turn_180_1h", standIn: "ax_turn_left" },
    taunt: "taunt_battlecry", injured_idle: "injured_idle", injured_walk: "injured_walk", injured_walk_back: "injured_walk_back",
    step_left: { missing: "step_left", standIn: "ax_strafe_left" }, step_right: { missing: "step_right", standIn: "ax_strafe_right" },
    step_back: { missing: "step_back", standIn: "ax_run_back" }, step_in: { missing: "step_in", standIn: "ax_run_fwd" },
  },
};

// Slots every class needs (brief + spec 4.4-4.7). Polearm classes alias the light chain to the thrust.
const ATTACK_SLOTS = ["light1", "light2", "light3", "thrust", "heavy", "kick", "riposte"];
const OTHER_SLOTS = Object.keys(OTHER.ss);

// ---------------------------------------------------------------------------------------------
const r3 = (v) => (v == null || !Number.isFinite(v) ? v : +v.toFixed(3));
const tickOf = (w) => (Math.ceil(w * SIM_HZ - 1e-9) + 1) / SIM_HZ;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rec = (n) => { const c = MAN.clips[n]; if (!c) throw new Error(`clip ${n} not in manifest`); return c; };
function travelAt(c, t) {
  const rm = c.root_motion;
  if (!rm || !rm.applied) return [0, 0];
  const x = clamp(t, 0, c.seconds) * rm.hz, i = Math.min(rm.xz_m.length - 2, Math.floor(x)), u = Math.min(1, x - i);
  return [0, 1].map((k) => rm.xz_m[i][k] * (1 - u) + rm.xz_m[i + 1][k] * u);
}
const hipsScale = (slug) => (BODIES[slug] ? BODIES[slug].hips_height_m / MAN.hips_ref_height_m : 1);
const clipCache = new Map();
const glb = (n) => { if (!clipCache.has(n)) clipCache.set(n, readClip(path.join(GAME, rec(n).file))); return clipCache.get(n); };

/** The blow a pick refers to: damage time (cone), swing start, side, and the earliest legal start. */
function blowOf(p) {
  const c = rec(p.clip), s = c.strike;
  if (!s) throw new Error(`${p.clip} has no strike`);
  // damage frame: the blade's furthest reach toward a man dead ahead (reach_t: cutting or locked
  // out, within 15 deg), else the frame closest to dead ahead (cone_t, the proof lane's frame)
  if (p.ev == null) return { cone: s.reach_t ?? s.cone_t, frameRule: s.reach_t != null ? "reach_t" : "cone_t", swingStart: s.windup_end_t, minStart: 0, side: s.side,
    bearing: s.reach_t != null ? s.reach_bearing_deg : s.cone_bearing_deg, tipFwd: s.reach_t != null ? s.reach_fwd_m : s.cone_tip_fwd_left_up_m[0], inFront: s.in_front };
  const cs = s.strike_cones[p.ev];
  const prev = p.ev ? s.strike_cones[p.ev - 1].cone_t : null;
  // a blow inside a combo may not start before halfway from the previous blow (else that blow shows)
  const minStart = prev == null ? 0 : (prev + cs.cone_t) / 2;
  const ct = cs.reach_t ?? cs.cone_t;
  return { cone: ct, frameRule: cs.reach_t != null ? "reach_t" : "cone_t", swingStart: Math.max(minStart, ct - (s.strike_t - s.windup_end_t)), minStart, side: cs.side,
    bearing: cs.reach_t != null ? cs.reach_bearing_deg : cs.cone_bearing_deg, tipFwd: cs.reach_t != null ? cs.reach_fwd_m : (cs.cone_tip_fwd_left_up_m || [null])[0], inFront: cs.in_front };
}

function attackRow(cls, slot, pick, prevRow) {
  const C = CLASSES[cls], wp = WEAPONS[C.weapon], d = SPEC[slot];
  const wScale = wp.windup / 0.39, rScale = wp.recover / 1.01;
  const using = pick.missing ? pick.standIn : pick;
  const c = rec(using.clip), b = blowOf(using);
  const windup = d.windup * wScale, recover = d.recover * rScale, tick = tickOf(windup);
  const chainGap = d.chainGap != null ? d.chainGap * rScale : null;
  let offset, rate, hold = 0, recRatePrev = null, how, chainSkip = 0;
  const prevClip = prevRow && (prevRow.missing ? prevRow.standIn : prevRow.clip);
  if (using.chain && prevRow && prevClip === using.clip) {
    // continue the previous blow's clip: solve its recovery rate so this wind-up plays at ~1x
    const g = prevRow.active + prevRow.chainGap;
    const gap = b.cone - prevRow.damageClipT;
    recRatePrev = clamp((gap - tick) / g, REC_MIN, REC_MAX);
    offset = prevRow.damageClipT + recRatePrev * g;
    rate = (b.cone - offset) / tick;
    how = "chain";
    if (rate > CHAIN_RATE_MAX) {
      // still too fast with the previous tail at 1.6x: skip ahead (trim this blow's anticipation)
      const o2 = b.cone - CHAIN_RATE_MAX * tick;
      chainSkip = o2 - offset; offset = o2; rate = CHAIN_RATE_MAX; how = "chain-skip";
    }
  } else {
    offset = 0; rate = b.cone / tick; how = "fit";
    if (rate > RATE_TARGET) { offset = b.cone - RATE_TARGET * tick; rate = RATE_TARGET; how = "trim"; }
    if (offset < b.minStart) { offset = b.minStart; rate = (b.cone - offset) / tick; how = "combo-entry"; }
    if (offset > b.swingStart) { offset = b.swingStart; rate = (b.cone - offset) / tick; how = "trim-capped"; }
    if (prevRow && prevRow.chainGap != null) {
      // a chain blow from ANOTHER clip: choose the previous blow's tail rate (0.6-1.6x) and this
      // clip's entry (anywhere in its lead-in that keeps the wind-up <= 1.35x) with the nearest pose
      const g = prevRow.active + prevRow.chainGap;
      let best = null;
      for (let rr = REC_MIN; rr <= REC_MAX + 1e-6; rr += 0.1) {
        const cut = Math.min(rec(prevClip).seconds, prevRow.damageClipT + rr * g);
        const from = poseAt(glb(prevClip), cut);
        for (let o = Math.max(b.minStart, b.cone - CHAIN_RATE_MAX * tick); o <= b.swingStart + 1e-6; o += 1 / 60) {
          const dd = poseDistance(from, poseAt(glb(using.clip), o)).mean_deg;
          if (!best || dd < best.d) best = { o, d: dd, rr, cut };
        }
      }
      if (best) {
        offset = best.o; rate = (b.cone - offset) / tick; how = "chain-match";
        prevRow.chainRecoveryRate = r3(best.rr); prevRow.chainCutClipT = r3(best.cut);
      }
    }
  }
  if (rate < RATE_MIN) { hold = tick - (b.cone - offset) / RATE_MIN; rate = RATE_MIN; }
  // ground the legs cover during the PLAYED wind-up, X Bot metres (x = his left, z = forward)
  const t0 = travelAt(c, offset), t1 = travelAt(c, b.cone);
  const fwd = t1[1] - t0[1], lat = t1[0] - t0[0];
  const curve = [];
  for (let i = 0; i <= 8; i++) {
    const z = travelAt(c, offset + (b.cone - offset) * i / 8)[1] - t0[1];
    curve.push(Math.abs(fwd) > 0.02 ? r3(z / fwd) : null);
  }
  // recovery: from the damage frame to the clip end (or, for a blow inside a combo that is not
  // continued, to the next blow's start), at 0.6-1.6x; ends early -> blend to guard
  const s = c.strike;
  let next = using.ev != null && s.strike_cones[using.ev + 1] ? blowOf({ clip: using.clip, ev: using.ev + 1 }).minStart : c.seconds;
  // The sim does not follow the clip's legs after the blow (4.3.7: the solver eases the pair back
  // from the 1.05 m attack floor to the 1.30 m rest floor = 0.25 m). So the shown recovery ends
  // before the legs have moved REC_TRAVEL_MAX from where they were on the damage frame (a combo
  // that walks on into its next blow, a lunge that keeps stepping); the driver blends to guard.
  const fullEnd = next;
  for (let t = b.cone; t <= fullEnd + 1e-6; t += 1 / 30) {
    const p = travelAt(c, t);
    if (Math.hypot(p[0] - t1[0], p[1] - t1[1]) > REC_TRAVEL_MAX) { next = Math.max(b.cone + 1 / 30, t - 1 / 30); break; }
  }
  const recClip = next - b.cone, recSim = d.active + recover;
  const recRate = clamp(recClip / recSim, REC_MIN, REC_MAX);
  const recEndSim = recClip / recRate;
  const tEnd = travelAt(c, next);
  const feet = [];
  for (const [foot, ev] of Object.entries(c.foot_contacts || {})) {
    if (foot === "loop_seam_merged") continue;
    for (const kind of ["land", "lift"]) for (const t of ev[kind]) if (t > offset && t <= b.cone) feet.push({ foot, kind, t: r3(hold + (t - offset) / rate) });
  }
  feet.sort((x, y) => x.t - y.t);
  const bodies = C.armaturae.filter((a) => BODIES[a]);
  const scales = Object.fromEntries((bodies.length ? bodies : ["xbot"]).map((a) => [a, hipsScale(a)]));
  const travelByBody = {}, capByBody = {}, ratioByBody = {};
  for (const [a, k] of Object.entries(scales)) {
    const tb = fwd * k;
    travelByBody[a] = r3(tb);
    capByBody[a] = r3(Math.min(d.lunge, 1.3 * Math.max(0, tb)));
    ratioByBody[a] = tb > 0.02 ? r3(Math.min(d.lunge, 1.3 * tb) / tb) : null;
  }
  return {
    slot, cls: d.cls, clip: pick.missing ? pick.missing : using.clip, missing: !!pick.missing,
    standIn: pick.missing ? using.clip : undefined, event: using.ev ?? undefined, side: b.side,
    clipSeconds: c.seconds, damageClipT: r3(b.cone), damageFrameRule: b.frameRule, damageBearingDeg: b.bearing, inFront: b.inFront,
    // blade tip ahead of his origin on the damage frame (X Bot, analytic 0.8 m blade along the fist)
    // vs where the opponent stands then (the sim's lunge stops at 0.92 x strike range, 4.3.3)
    tipFwdAtDamage: b.tipFwd,
    // the same with this weapon's blade (estimate: blade = weapon.reach - 0.55 m, 0.80 m for the
    // gladius; assumes the extra length points ahead, so it is an upper bound)
    tipFwdWeaponEst: b.tipFwd == null ? null : r3(b.tipFwd + (wp.reach - 0.55 - 0.8)),
    opponentAtDamage: r3(d.rangeFixed_m ? 0.92 * d.rangeFixed_m : 0.92 * wp.reach * (d.range || SPEC.light1.range)),
    swingStartClipT: r3(b.swingStart),
    windup: r3(windup), tick: r3(tick), active: r3(d.active), recover: r3(recover), chainGap: chainGap == null ? undefined : r3(chainGap),
    startOffset: r3(offset), rate: r3(rate), hold: r3(hold), entry: how, chainSkipClip: chainSkip ? r3(chainSkip) : undefined,
    recRateOfPrevious: recRatePrev == null ? undefined : r3(recRatePrev),
    recoveryClipEnd: r3(next), recoveryClipEndFull: next < fullEnd ? r3(fullEnd) : undefined, recoveryRate: r3(recRate), recoveryShownSim: r3(recEndSim), blendToGuardAfter: r3(Math.min(recEndSim, recSim)),
    chainCutClipT: chainGap == null ? undefined : r3(b.cone + recRate * (d.active + chainGap)),
    lungeDesign: d.lunge, range: d.range ?? undefined, rangeFixed_m: d.rangeFixed_m ?? undefined,
    clipTravel: r3(fwd), clipTravelLateral: r3(lat), recoveryTravel: r3(tEnd[1] - t1[1]), recoveryTravelLateral: r3(tEnd[0] - t1[0]),
    clipTravelByBody: travelByBody, lungeCapByBody: capByBody, lungeOverTravelByBody: ratioByBody,
    curve: curve.every((v) => v != null) ? curve : null, feet,
    specFit15: Math.abs(rate - 1) <= 0.15 + 1e-9,
  };
}

const loadOf = (a) => { const A = ARMATURAE[a]; return mobility({ weapon: A.weapon, shield: A.shield, armour: A.armour, bulk: A.bulk || 0 }); };
const STEP_CANDS = { step_left: ["strafe_left", "strafe_left_fast"], step_right: ["strafe_right", "strafe_right_fast"],
  step_back: ["walk_back", "run_back"], step_in: ["walk_fwd", "run_fwd"] };
/** Quick-step stand-in (the authored step clips are not on disk yet): the locomotion clip whose
 *  playback rate at the sim's step speed is closest to 1x on every armatura of the class; the
 *  class's own family first if it fits 0.75-1.5x, otherwise the best of any family. */
function stepStandIn(cls, slot, preferred) {
  const C = CLASSES[cls];
  const fam = preferred.slice(0, 3);
  const score = (n) => {
    const c = MAN.clips[n], tm = c.root_motion.applied ? c.root_motion.total_m : [0, 0];
    const v = Math.hypot(tm[0], tm[1]) / c.seconds;
    return Math.max(...C.armaturae.map((a) => Math.abs(Math.log((STEP[slot][0] * (loadOf(a).dodgeDistance / 3.6) / STEP_TIME) / (v * hipsScale(a))))));
  };
  const cands = Object.entries(MAN.clips).filter(([n, c]) => !c.rejected && STEP_CANDS[slot].includes(c.action) && /^(ss|gs|ax)_/.test(n)).map(([n]) => [n, score(n)]);
  cands.sort((x, y) => x[1] - y[1]);
  const own = cands.find(([n, sc]) => n.startsWith(fam) && sc <= Math.log(1.5));
  return (own || cands[0])[0];
}

function locoRow(cls, slot, entry) {
  const C = CLASSES[cls];
  if (typeof entry !== "string" && slot.startsWith("step_")) entry = { ...entry, standIn: stepStandIn(cls, slot, entry.standIn) };
  const e = typeof entry === "string" ? { clip: entry } : { clip: entry.missing, missing: true, standIn: entry.standIn, blend_s: entry.blend_s };
  const c = rec(e.missing ? e.standIn : e.clip);
  const row = { slot, clip: e.clip, missing: !!e.missing, standIn: e.standIn, blend_s: e.blend_s, clipSeconds: c.seconds, loop: c.loop };
  const tm = c.root_motion && c.root_motion.applied ? c.root_motion.total_m : [0, 0];
  if (/^(walk|strafe|run|injured_walk|step_)/.test(slot)) {
    const v = Math.hypot(tm[0], tm[1]) / c.seconds;          // X Bot m/s
    row.naturalSpeed = r3(v);
    row.naturalSpeedByBody = {}; row.simSpeedByArmatura = {}; row.rateByArmatura = {};
    for (const a of C.armaturae) {
      const A = ARMATURAE[a];
      const mob = mobility({ weapon: A.weapon, shield: A.shield, armour: A.armour, bulk: A.bulk || 0 });
      const load = mob.moveSpeed / FOOTWORK.baseMoveSpeed;
      let sim;
      if (slot === "walk_fwd") sim = FOOTWORK.forward * load;
      else if (slot === "walk_back") sim = FOOTWORK.back * load;
      else if (slot.startsWith("strafe")) sim = FOOTWORK.strafe * load;
      else if (slot === "run") sim = FOOTWORK.run * load;
      else if (slot === "injured_walk") sim = FOOTWORK.forward * load * 0.75;
      else if (slot === "injured_walk_back") sim = FOOTWORK.back * load * 0.75;
      else if (slot.startsWith("step_")) sim = STEP[slot][0] * (mob.dodgeDistance / 3.6) / STEP_TIME;
      const vb = v * hipsScale(a);
      row.naturalSpeedByBody[a] = r3(vb);
      row.simSpeedByArmatura[a] = r3(sim);
      row.rateByArmatura[a] = r3(sim / vb);
    }
    if (slot.startsWith("step_")) { row.stepDistance_m = STEP[slot][0]; row.stepTime_s = STEP_TIME; }
  }
  if (c.root_yaw) { row.turnRad = r3(c.root_yaw.total_rad); row.naturalTurnRate = r3(Math.abs(c.root_yaw.total_rad) / c.seconds);
    row.simTurnRateByArmatura = Object.fromEntries(C.armaturae.map((a) => { const A = ARMATURAE[a]; return [a, mobility({ weapon: A.weapon, shield: A.shield, armour: A.armour, bulk: A.bulk || 0 }).turnRate]; })); }
  if (c.foot_contacts) row.feetLand = { left: c.foot_contacts.left.land, right: c.foot_contacts.right.land };
  return row;
}

// ---------------------------------------------------------------------------------------------
const SETS = {}, REPORT_ROWS = {};
for (const [cls, C] of Object.entries(CLASSES)) {
  const fam = C.set === "ss" ? (C.polearm ? "ss_spear" : "ss") : C.set === "gs" ? (C.polearm ? "gs_trident" : "gs") : (C.dual ? "ax_dual" : "ax");
  const P = { ...(C.polearm ? {} : PICKS[C.set]), ...PICKS[fam] };
  const moves = {};
  const chain = C.polearm ? ["thrust"] : C.dual ? ["light1", "light2", "light2b", "light3"] : ["light1", "light2", "light3"];
  const slots = [...chain, ...ATTACK_SLOTS.filter((x) => !chain.includes(x)), ...(C.shield ? ["bash"] : [])];
  let prev = null;
  for (const slot of slots) {
    if (C.polearm && /^light/.test(slot)) {
      moves[slot] = { slot, alias: "thrust", note: "polearm: every blow resolves to the thrust class (weapons.js resolveMove)" };
      continue;
    }
    const pick = P[slot];
    if (!pick) { moves[slot] = { slot, missing: true, clip: null, standIn: null }; continue; }
    const inChain = chain.includes(slot) && chain.indexOf(slot) > 0;
    const row = attackRow(cls, slot, pick, inChain ? prev : null);
    if (row.entry === "chain" || row.entry === "chain-skip") {
      // the previous blow's tail, when the chain continues, plays at this rate up to this cut
      prev.chainRecoveryRate = row.recRateOfPrevious;
      prev.chainCutClipT = r3(prev.damageClipT + row.recRateOfPrevious * (prev.active + prev.chainGap));
    }
    moves[slot] = row;
    if (chain.includes(slot)) prev = row;
  }
  const fo = OTHER[C.set];
  for (const slot of OTHER_SLOTS) moves[slot] = locoRow(cls, slot, fo[slot]);
  SETS[cls] = { weapon: C.weapon, armaturae: C.armaturae, bodies: C.armaturae.filter((a) => BODIES[a]),
    hipsScale: Object.fromEntries(C.armaturae.filter((a) => BODIES[a]).map((a) => [a, r3(hipsScale(a))])), chain, moves };
}

// chain flow: pose distance where the next blow takes over (0 when it continues the same clip)
for (const [cls, S] of Object.entries(SETS)) {
  const flow = [];
  for (let i = 1; i < S.chain.length; i++) {
    const A = S.moves[S.chain[i - 1]], B = S.moves[S.chain[i]];
    if (!A || !B || A.alias || B.alias) continue;
    const ca = A.missing ? A.standIn : A.clip, cb = B.missing ? B.standIn : B.clip;
    const cutA = A.chainCutClipT ?? A.recoveryClipEnd;
    const dist = poseDistance(poseAt(glb(ca), cutA), poseAt(glb(cb), B.startOffset));
    const endA = poseDistance(poseAt(glb(ca), rec(ca).seconds), poseAt(glb(cb), B.startOffset));
    flow.push({ from: S.chain[i - 1], to: S.chain[i], fromClip: ca, toClip: cb, fromClipT: r3(cutA), toClipT: B.startOffset, sameTake: B.entry === "chain" || B.entry === "chain-skip", skipClip_s: B.chainSkipClip, poseDistance: dist, fromEndPoseDistance: endA });
  }
  S.chainFlow = flow;
}

// Stance speeds the clips imply (4.2: "confirmed or corrected from the measured clip speeds in
// W02"): per armatura, the UNLOADED speed (clip speed on his body / his load factor) at which his
// class's clip plays at 1x; reported as median / min / max over every armatura with a body.
const footworkFromClips = {};
for (const [key, slots] of Object.entries({ forward: ["walk_fwd"], strafe: ["strafe_left", "strafe_right"], back: ["walk_back"], run: ["run"] })) {
  const vals = [];
  for (const S of Object.values(SETS)) for (const sl of slots) { const m = S.moves[sl];
    for (const a of S.bodies) vals.push(m.naturalSpeedByBody[a] / (loadOf(a).moveSpeed / FOOTWORK.baseMoveSpeed)); }
  vals.sort((x, y) => x - y);
  // fitAll: the one value whose worst playback rate over every armatura is smallest (geometric mid)
  const fit = Math.sqrt(vals[0] * vals[vals.length - 1]);
  footworkFromClips[key] = { median: r3(vals[Math.floor(vals.length / 2)]), min: r3(vals[0]), max: r3(vals[vals.length - 1]),
    fitAll: r3(fit), rateRangeAtFitAll: [r3(fit / vals[vals.length - 1]), r3(fit / vals[0])],
    // values that put EVERY armatura's clip inside the 0.75-1.5x band (null: no single value does)
    inBand: vals[vals.length - 1] * RATE_MIN <= vals[0] * RATE_MAX_PROBE ? [r3(vals[vals.length - 1] * RATE_MIN), r3(vals[0] * RATE_MAX_PROBE)] : null,
    current: FOOTWORK[key] };
}

// ---------------------------------------------------------------------------------------------
const ARMATURA_CLASS = {};
for (const [cls, C] of Object.entries(CLASSES)) for (const a of C.armaturae) ARMATURA_CLASS[a] = cls;
const meta = {
  generator: "tools/cast/build_moves.mjs", source: "assets/cast/clips/manifest.json + _spec/COMBAT_DIRECTION.md 4.1-4.5",
  simHz: SIM_HZ, damageTick: "tick = (ceil(windup * 60) + 1) / 60 s after the wind-up starts (view/bout.js: the sim resolves ceil(windup/dt)+1 ticks after the phase edge)",
  rateTarget: RATE_TARGET, chainRateMax: CHAIN_RATE_MAX, rateBand: [RATE_MIN, RATE_MAX_PROBE], recoveryRateBand: [REC_MIN, REC_MAX], slideBudget: [0.5, 1.3],
  units: "seconds are sim seconds unless named *ClipT / clipSeconds / startOffset (clip time); travel in X Bot metres unless *ByBody (x hips scale)",
  hipsRef_m: MAN.hips_ref_height_m, footworkFromClips, weapons: Object.fromEntries(Object.values(CLASSES).map((C) => [C.weapon, { windup: WEAPONS[C.weapon].windup, recover: WEAPONS[C.weapon].recover }])),
};
const json = (o) => JSON.stringify(o, (k, v) => (v === undefined ? undefined : v), 1);
const one = (o) => JSON.stringify(o);
function setsJs(sets) {
  const L = ["{"];
  for (const [cls, S] of Object.entries(sets)) {
    const { moves, chainFlow, ...head } = S;
    L.push(`  ${cls}: {`);
    for (const [k, v] of Object.entries(head)) L.push(`    ${k}: ${one(v)},`);
    L.push("    moves: {");
    for (const [slot, m] of Object.entries(moves)) L.push(`      ${slot}: ${one(m)},`);
    L.push("    },");
    L.push(`    chainFlow: ${one(chainFlow)},`);
    L.push("  },");
  }
  L.push("}");
  return L.join("\n");
}
const js = `// GENERATED by tools/cast/build_moves.mjs from assets/cast/clips/manifest.json and
// _spec/COMBAT_DIRECTION.md 4.1-4.5 — do not edit by hand; re-run the generator.
// Numbers and names only (no three.js), importable by the headless probes.
// Field meanings: tools/cast/README.md, section "Moves".
export const MOVES_META = ${json(meta)};

/** armatura id -> weapon class (manifest vocabulary) */
export const ARMATURA_CLASS = ${json(ARMATURA_CLASS)};

/** weapon class -> { weapon, armaturae, bodies, hipsScale, chain, moves: { slot: row }, chainFlow } */
export const MOVE_SETS = ${setsJs(SETS)};
`;
fs.writeFileSync(OUT_JS, js);
fs.mkdirSync(path.dirname(REPORT), { recursive: true });
fs.writeFileSync(REPORT, json({ meta, sets: SETS }));
console.log(`wrote ${path.relative(GAME, OUT_JS)} (${(js.length / 1024).toFixed(1)} KB), ${Object.keys(SETS).length} classes`);
if (PRINT) {
  for (const [cls, S] of Object.entries(SETS)) {
    console.log(`\n${cls} (${S.weapon}) chain ${S.chain.join(" > ")}`);
    for (const m of Object.values(S.moves)) {
      if (m.alias) { console.log(`  ${m.slot.padEnd(8)} = ${m.alias}`); continue; }
      if (m.windup == null) continue;
      console.log(`  ${m.slot.padEnd(8)} ${String(m.clip).padEnd(22)}${m.missing ? "(stand-in " + m.standIn + ")" : ""} ${m.side} dmg@${m.damageClipT} wind ${m.windup} tick ${m.tick} off ${m.startOffset} x${m.rate}${m.hold ? " hold " + m.hold : ""} [${m.entry}] rec x${m.recoveryRate} trav ${m.clipTravel} lat ${m.clipTravelLateral} cap ${JSON.stringify(m.lungeCapByBody)} ratio ${JSON.stringify(m.lungeOverTravelByBody)} recTrav ${m.recoveryTravel}`);
    }
    for (const f of S.chainFlow) console.log(`  flow ${f.from}>${f.to} ${f.fromClip}@${f.fromClipT} -> ${f.toClip}@${f.toClipT} mean ${f.poseDistance.mean_deg} max ${f.poseDistance.max_deg} (${f.poseDistance.worst_bone})${f.sameTake ? " same take" : ""}`);
  }
}
