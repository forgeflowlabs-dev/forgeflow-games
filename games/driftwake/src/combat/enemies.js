/**
 * Enemy runtime — the whole thirty-body roster, fifteen animation roles, on
 * one SoA pool of 24. Nothing in here knows what a body LOOKS like: it names
 * a clip SLOT and a normalised phase and lets the renderer decide how to play
 * it (combat/enemyVis.js today, combat/meshEnemies.js when the skinned bodies
 * land).
 *
 * WHAT REPLACED WHAT (2026-08-07). The previous revision hard-coded four
 * archetypes — ARCH_IMP/ARCH_SPRITE/ARCH_STALKER/ARCH_BRUTE, the `COLD_DATA`
 * table, `COLD_KEYS`, and a `KEY_ALIAS` map that pointed eight real roster keys
 * at the nearest of those four shapes (rimeboundCultist → hoarfrostSprite,
 * hailPlateGuard → glacierBrute, blizzardAssassin → frostStalker, …). All of
 * that is deleted. Identity now comes from `combat/roster.js` (thirty bodies +
 * six mesh-reuse dress-ups = thirty-six spawnable identities covering all
 * thirty-three `combatData.ENEMIES` rows) and every number comes off the
 * combatData row itself. A unit's BEHAVIOUR is selected by its `animRole`,
 * which is also what decides its clip kit (`roster.ROLE_KIT`), so the AI can
 * never ask for a clip the retarget stage did not emit.
 *
 * SOURCES, AND THE LINE BETWEEN THEM.
 *   - Numbers (hp / speed / burst / perception / attackRange / gapCloser /
 *     poise / leash / telegraphMs / damages / hyperArmor / construct /
 *     carapaceHp / cores): `combat/combatData.js`, the L10 anchor contract.
 *     Never transcribed here — read at init off the row.
 *   - Identity (slug, animRole, engineScale, mesh reuse): `combat/roster.js`.
 *   - Behaviour shape: `_spec/COMBAT_DESIGN.md` §3.1–§3.6 (per-archetype AI
 *     briefs), §4.1 perception, §4.2 tokens, §4.3 leash.
 *   - Per-unit specials: the row's own `special` string and the numbers inside
 *     it. Where a special states NO number it is NOT implemented and is listed
 *     in `UNIMPLEMENTED_SPECIALS` below rather than guessed at.
 *   - Everything under "implementation constants" is engine plumbing that no
 *     document defines, and says so.
 *
 * ANCHOR SCALING (§0): HP = row × 1.10^(L−10), DMG = row × 1.07^(L−10).
 * Behaviour is level-invariant.
 *
 * FRAME ORDER (§9.2): registry.update(dt) → enemies.update(dt) → spells.update.
 * Enemy melee runs BEFORE the spells so volumes test current-frame positions;
 * kills from the player's spells are detected next frame by the hp[slot] <= 0
 * check — one frame of latency, an order of magnitude below the telegraph floor.
 *
 * `dt === 0` (S.freezeTime): strict no-op, no divides by dt anywhere.
 * Zero allocation on the frame path: every array is preallocated, every unit
 * record and attack table is built once at construction, brains are switch-
 * dispatched on the role id, and no closure/object/string is created per frame.
 */

import { ENEMY_MAX } from "./pool.js";
import { TIER } from "./damageable.js";
import { ENEMIES as COMBAT_ROWS, BITE, LAND_BITE, TOUGH } from "./combatData.js";
import { ROSTER, MESH_REUSE, ROLE_KIT } from "./roster.js";
import { Pathing } from "./pathing.js";
import { WayRound } from "./wayRound.js";
import { sfx } from "../audio/sfx.js";
import { PROP } from "./bosses/props.js";
import { rngNext, rngSeed } from "../core/rng.js";
import { Squads, RIDE_FALL_S } from "./squads.js";
import { Guards, WARD_R } from "./guards.js";
import { challenge } from "../core/difficulty.js";
import { Weight } from "./weight.js";
import { HAZ } from "./bosses/hazards.js";

export { ENEMY_MAX };
/** Enemy projectile pool. Raised from 16 → 32: the Cold slice had exactly one
 *  projectile caster (the sprite, 3-bolt volleys); the full roster has nine
 *  keys that fire (sprite, cultist, dust/smoke mage, bandit grit, skier spray,
 *  imp/mummy spit, bone shard, boss sand-slash, guardian slag-spit) and the
 *  §4.2 ranged-token cap of 2 concurrent casters × up to 4 bolts in flight per
 *  volley × the 3 s TTL overlaps past 16. */
export const BOLT_MAX = 32;

// ------------------------------------------------------------- spec constants
/** How many may be swinging, and throwing, at the same time. A small group gets
 *  two of each; a crowd presses: one more for every so many that are awake
 *  (`_crowd`), and one more again on somebody who stands still. */
const MELEE_TOKENS = 2;
const RANGED_TOKENS = 2;
const PER_MELEE = 5, PER_RANGED = 7, TOKENS_TOP = 4;
/** On foot in one place this long, the player is a target. */
const STILL_S = 1.3, STILL_MS = 1.6, STILL_REST = 0.65;
/** §4.2 — hold the token through recovery: attack duration + 0.75 s. */
const TOKEN_RECOVER_S = 0.75;
/** §4.2 — proximity override: any enemy within 2 m may melee token-free. */
const TOKEN_FREE_M = 2;
/** §4.1 — sight cone 130° horizontal → cos(65°). */
const SIGHT_COS = Math.cos((130 / 2) * (Math.PI / 180));
/** §4.1 — proximity auto-detect 4 m, 360°. */
const PROXIMITY_M = 4;
/** §4.1 — hearing: sprint footsteps / surf carving 12 m. */
const HEARING_M = 12;
/** §4.1 — combat broadcast: allies within 12–15 m join, staggered 0.2–0.6 s.
 *  Lower bound taken; specials widen it per unit (Pack Call 30, Horn 30,
 *  Beacon 40, Revenant ping 40). */
const ALERT_M = 12;
const ALERT_STAGGER_MIN = 0.2;
const ALERT_STAGGER_RAND = 0.4;
/** §4.1 — Alert: senses widened +20% while investigating. */
const ALERT_SENSE_MULT = 1.2;
/** §4.3 — outside the leash radius this long → disengage. */
const LEASH_EXIT_S = 6;
/** §4.3 — default ambient leash when the row states none. */
const LEASH_DEFAULT_M = 40;
/** §4.3 / §3.5 — guards, wardens, sentinels and knights hold a post and will
 *  not chase beyond 25 m from it. */
const POST_M = 25;
/** §4.3 — disengaged units sprint home at 1.5× speed. */
const RETURN_SPEED_MULT = 1.5;
/** §3.1 — non-token-holding melee orbits at 4–8 m. */
const ORBIT_MIN = 3;
const ORBIT_SPAN = 2.5;
/** §3.3 — casters lead shots by 0.3–0.5 s of player velocity; midpoint. */
const CASTER_LEAD_S = 0.4;
/** §3.3 — caster standoff band 10–15 m. */
const STANDOFF_NEAR = 10;
const STANDOFF_FAR = 15;
/** §3.3 — reposition-strafe every 2–4 s. */
const STRAFE_MIN_S = 2;
const STRAFE_RAND_S = 2;
/** §3.2 rule 4 — 6–10 s between stealth openers; disengage to ≥20 m. */
const OPENER_MIN_S = 6;
const OPENER_RAND_S = 4;
const DISENGAGE_M = 20;
/** §3.2 rule 2 — one stealth striker at a time: the next may open only after
 *  the first's recovery + 2 s. */
const STEALTH_LOCK_S = 2;
/** How long an assassin waits for a turned back before it comes anyway, s. */
const PATIENCE_S = 4;
/** §3.2 rule 1 — commit-window targeting: openers fire only while the player
 *  is mid-carve above this speed, or facing ≥90° away (cos 0). Mid-cast is the
 *  third stated window and is NOT observable from this module (the spell
 *  system is not injected here) — see UNIMPLEMENTED_SPECIALS. */
const COMMIT_SPEED_MS = 10;
const COMMIT_FACING_COS = 0;
/** §3.2 rule 5 — once revealed the unit fights openly for 6 s, no re-cloak. */
const REVEAL_S = 6;
/** §3.4 — brutes attack "1 per 3–4 s"; midpoint. */
const BRUTE_CD_S = 3.5;
/** §3.5 — every alarm has a 3 s ignition/horn-raise cancel window. */
const ALARM_S = 3;
/** Owner brief — player i-frames after any enemy hit. */
const PLAYER_IFRAME_S = 0.5;
/** In a crowd the grace after a blow is shorter, and a heavier blow inside it
 *  still costs the difference: an imp's nip is no shield against a hammer. A
 *  Warden's fight keeps the long one. */
const CROWD_IFRAME_S = 0.3;
/** Light bodies hop aside from a slow spell aimed at them: how far, how near the
 *  middle of the aim they must be, how often, and how likely. */
const HOP_M = 3.4, HOP_S = 0.34, HOP_COS = 0.985, HOP_FAR_M = 24, HOP_CD_S = 5, HOP_ODDS = 0.45;
/** Hit-flinch overlay window, s (feeds the vis `flinch` drive channel). */
const FLINCH_S = 0.35;
/** Any hit: the flinch-clip window, and the length of the body's white flash
 *  at the front of it, s. */
const HIT_S = 0.35;
const HIT_GLOW_S = 0.13;
/** A hit must land at least this hard to flinch the body — chip damage
 *  (bolt 6, arc 7) must not stunlock the animation (owner 2026-08-14).
 *  Poise breaks always flinch. Matches HEAVY_DMG in core/hitstop.js. */
const FLINCH_SHARE = 0.1;
/** Owner brief — player hurt capsule for enemy projectiles. */
const PLAYER_R = 0.5;
const PLAYER_H = 1.8;
/** Owner brief — dissolve + remove after this many seconds. */
const DEATH_S = 1.2;
/** §1.4 — "ollie apex 1.14 m clears ground rings": ring AoE whiffs above 1 m. */
const RING_CLEAR_H = 1.0;

// --------------------------------------------------- implementation constants
// None of these are defined by the design docs; they are engine plumbing.
/** Melee arc half-angle cos (120° total swing arc). */
const MELEE_ARC_COS = 0.5;
/** Reach slack past the row range: the player capsule radius. */
const MELEE_PAD = PLAYER_R;
/** Airborne height above which non-ring melee whiffs (jump apex is 0.63 m). */
const MELEE_CLEAR_H = 1.4;
/** Melee reach for a role whose `attackRangeM` means something else (a caster's
 *  cast range, an ambusher's trigger). Applied only when attackRangeM > 3.5. */
const MELEE_REACH_FALLBACK = 2.0;
const REACH_IS_RANGE_MAX = 3.5;
/** Ambush trigger when the row states none. `sootStalker.attackRangeM` is 0
 *  (combatData.js:488); 8 is what its two sibling stalkers carry
 *  (frostStalker combatData.js:191, dustStalker combatData.js:311), so this is
 *  a sibling derivation, not a free number — still flagged. */
const AMBUSH_TRIGGER_FALLBACK = 8;
/** Knockback impulse → damped velocity: v0 = impulse × rate, damp at rate/s,
 *  so total displacement equals the registry's impulse in metres. */
const KB_RATE = 5;
/** Homing steer rate for projectiles whose note says "homing", 1/s. */
const BOLT_HOME_RATE = 1.2;
/** Bolt time-to-live, s. Longest stated cast range is 35 m (smokeMage) at the
 *  slowest stated speed 8 m/s = 4.4 s, plus homing slack. */
const BOLT_TTL = 5.0;
/** Seconds between bolts inside one volley. */
const VOLLEY_GAP_S = 0.18;
/** Projectile speed when the damage note states none. 12 m/s is the sprite's
 *  stated bolt speed (combatData.js:203), the slowest straight bolt in the
 *  table, so an unstated projectile is never faster than a stated one. */
const PROJ_SPEED_FALLBACK = 12;
/** Active-hit window of a melee/ring strike. */
const STRIKE_ACTIVE_S = 0.2;
/** Cooldown after a windup is cancelled by CC. */
const CANCEL_CD_S = 0.8;
/** Default attack cooldown for a role with no stated cadence. */
const CD_DEFAULT_S = 1.4;
/** Contact range after a gap-closer dash. */
const POUNCE_CONTACT_M = 1.6;
/** Height the lift CC suspends a body at. */
const LIFT_H = 1.4;
/** Anti-stalemate: a tokenless melee unit that has had no attack this long
 *  may use its own ranged poke (imp spit, mummy spit) token-free. */
const POKE_AFTER_S = 1.6;
const POKE_MAX_M = 16;

// ----------------------------------------------------------------- FSM states
const ST_IDLE = 0;
const ST_ALERTED = 1;   // §4.1 investigate — orient, close at half speed
const ST_COMBAT = 2;
const ST_WINDUP = 3;    // telegraph, per the attack's telegraphMs
const ST_STRIKE = 4;    // active hit frames (one application per `hits`)
const ST_RECOVER = 5;
const ST_SUBMERGED = 6; // powder dive / sand shroud / ash swimming
const ST_RETREAT = 7;   // post-ambush disengage (§3.2 rule 4)
const ST_RETURN = 8;    // leash reset — sprint home, heal on arrival
const ST_FIRING = 9;    // mid-volley
const ST_BURIED = 10;   // buried ambush, waiting on its trigger radius
const ST_ALARM = 11;    // sentinel horn / beacon ignition (§3.5 cancel window)
const ST_REFORM = 12;   // reassembly / refreeze death-denial
const ST_GUARD = 13;    // planted bulwark stance
const ST_DYING = 14;
const ST_LOB = 15;      // heaving something at the line a rider is on

// ---- fighting someone who will not stand still ----
/** Leap: m/s across the ground, its shortest and longest airtime, its height. */
const LEAP_MS = 17;
const LEAP_MIN_S = 0.24;
const LEAP_MAX_S = 0.55;
const LEAP_TOP_MS = 30;     // past this a leap reads as a teleport
const LEAP_H = 1.1;
/** A swing carries this far forward, over this long. */
const STEP_M = 1.7;
const STEP_S = 0.14;
/** Fraction of the telegraph during which the feet still follow the player. */
const STEP_IN_UNTIL = 0.7;
/** Heave: seconds to the release, seconds in the air, the mark's radius, how
 *  far ahead it may be thrown, its band, its share of the unit's main hit. */
const LOB_WIND_S = 0.6;
const LOB_FLY_S = 0.7;
const LOB_R = 2.8;
const LOB_LEAD_M = 26;
const LOB_MIN_M = 9;
/** Someone on foot is heaved at only after keeping away this long, from here. */
const LOB_KITED_S = 1.4;
const LOB_FOOT_MIN_M = 5;
const LOB_MAX_M = 46;
const LOB_DMG = 0.6;
/** One heaver's rest, and the shortest gap between any two heaves. */
const LOB_CD_S = 5;
const LOB_GATE_S = 1.1;
/** With a crowd about, stones come this close together. */
const LOB_CROWD_S = 0.65, CROWD_N = 8;
/** Look-ahead caps for a chase and for a bolt, s. */
const CHASE_LEAD_S = 1.1;
const BOLT_LEAD_S = 1.2;

// ------------------------------------------------------------------ role ids
// Order is ROLE_KIT's declaration order in roster.js:74-105, so `ROLE_NAMES[id]`
// and `Object.keys(ROLE_KIT)[id]` agree by construction.
const R_SWARM = 0, R_BRUTE = 1, R_STALKER = 2, R_MAGE = 3, R_RAIDER = 4,
    R_SENTINEL = 5, R_ASSASSIN = 6, R_CULTIST = 7, R_BOSS = 8, R_WARDEN = 9,
    R_GOLEM = 10, R_KNIGHT = 11, R_MUMMY = 12, R_BANDIT = 13, R_GUARDIAN = 14;

/** @type {string[]} */
export const ROLE_NAMES = ["swarm", "brute", "stalker", "mage", "raider",
    "sentinel", "assassin", "cultist", "boss", "warden", "golem", "knight",
    "mummy", "bandit", "guardian"];

/** Clip-slot indices inside ROLE_KIT[animRole]. The first five (CORE_ANIMS)
 *  are identical for every role — that is what `build_enemy_assets.py::
 *  clip_slots()` emits and what roster.selfCheck re-asserts. */
const CLIP_IDLE = 0, CLIP_WALK = 1, CLIP_RUN = 2, CLIP_HIT = 3, CLIP_DEATH = 4;
/** First role-specific attack slot. */
const CLIP_A0 = 5;

// ------------------------------------------------------------- attack "kinds"
const K_MELEE = 0;      // reach + frontal arc
const K_PROJ = 1;       // bolt volley through the shared projectile pool
const K_RING = 2;       // ground ring, jumped at ollie height (§1.4)
const K_GAP = 3;        // dash to contact from gapCloserM, then contact damage
const K_CHANNEL = 4;    // no direct damage — ritual / alarm / drag

/**
 * Read-only presentation exports for `vfx/telegraph.js`: the attack-kind ids
 * (so it can skip PROJ volleys and damage-free CHANNELs) and the strike
 * test's own player pad — the drawn reach ring must be the TESTED reach
 * (`reach + MELEE_PAD` / `aRadius + MELEE_PAD` in `_strike`), not a copy
 * that drifts. Presentation reads these; nothing writes them.
 */
export const ATTACK_KIND = Object.freeze({
    MELEE: K_MELEE, PROJ: K_PROJ, RING: K_RING, GAP: K_GAP,
    CHANNEL: K_CHANNEL,
});
export const STRIKE_PAD_M = MELEE_PAD;

/**
 * Per-role behaviour profile. `arch` is the LEGACY EnemyVis silhouette bucket
 * (0 imp / 1 sprite / 2 stalker / 3 brute) so the placeholder renderer keeps
 * working byte-for-byte until the skinned renderer lands — see `spawnUnit` in
 * the drive contract below.
 *
 * `h`/`r` are the registry capsule. The four Cold values are preserved EXACTLY
 * as the deleted COLD_DATA carried them (imp 0.9/0.35, sprite→cultist 1.6/0.35,
 * stalker 0.8/0.45, brute 2.4/0.9) so no Cold hit test moves; the other eleven
 * are on the same scale and are plumbing, not spec. No size multiplier is
 * applied — `sizeScale`/`meshScale` reach the RENDERER through the unit record
 * and are its business, not the hit capsule's.
 */
const ROLE_PROFILE = [
    // swarm — §3.1
    { arch: 0, h: 0.9, r: 0.35, cd: CD_DEFAULT_S, orbit: true, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // brute — §3.4
    { arch: 3, h: 2.4, r: 0.90, cd: BRUTE_CD_S, orbit: true, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // stalker — §3.2 (ambusher/pursuer)
    { arch: 2, h: 0.8, r: 0.45, cd: 0, orbit: false, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // mage — §3.3
    { arch: 1, h: 1.8, r: 0.40, cd: 2.5, orbit: false, post: 0,
        band: 1, ranged: true, walkClip: CLIP_WALK },
    // raider — §3.6
    { arch: 0, h: 1.8, r: 0.40, cd: 2.0, orbit: true, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // sentinel — §3.5 (fixed post + alarm)
    { arch: 3, h: 2.1, r: 0.55, cd: 3.0, orbit: false, post: POST_M,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // assassin — §3.2 (cloaked opener)
    { arch: 2, h: 1.8, r: 0.40, cd: 1.6, orbit: true, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // cultist — §3.3
    { arch: 1, h: 1.6, r: 0.35, cd: 2.5, orbit: false, post: 0,
        band: 1, ranged: true, walkClip: CLIP_WALK },
    // boss — §4.3 "the arena IS the leash"; permanent virtual token (§4.2)
    { arch: 3, h: 2.6, r: 1.00, cd: 2.5, orbit: false, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // warden — §3.5 (post + area-denial aura)
    { arch: 3, h: 2.3, r: 0.70, cd: 3.0, orbit: false, post: POST_M,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // golem — §3.4 constructs
    { arch: 3, h: 2.8, r: 1.00, cd: BRUTE_CD_S, orbit: false, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // knight — §3.4 armour grammar + §3.5 post
    { arch: 3, h: 2.0, r: 0.60, cd: 2.5, orbit: false, post: POST_M,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // mummy — holds ground, never chases (row special)
    { arch: 0, h: 1.9, r: 0.45, cd: 2.5, orbit: false, post: 0,
        band: 0, ranged: false, walkClip: CLIP_A0 + 3 },   // "shambling"
    // bandit — §3.6 flank doctrine
    { arch: 0, h: 1.8, r: 0.40, cd: 1.8, orbit: true, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
    // guardian — arena miniboss
    { arch: 3, h: 2.6, r: 0.90, cd: 3.0, orbit: false, post: 0,
        band: 0, ranged: false, walkClip: CLIP_WALK },
];

/**
 * Per-role default mapping from a combatData `damages[]` index to (clip slot,
 * kind). Read alongside `ROLE_KIT` in roster.js — index 5 is that role's first
 * attack slot. Overridden per key below where a row's attack ORDER does not
 * match the role's clip order; every override names the note it came from.
 */
const ROLE_ATK = [
    // swarm  [rake_flurry, pounce, spit, roar]
    { clip: [5, 6, 7], kind: [K_MELEE, K_GAP, K_PROJ] },
    // brute  [overhead_smash, sweep, charge, finisher]
    { clip: [5, 6, 7, 8], kind: [K_RING, K_MELEE, K_GAP, K_MELEE] },
    // stalker [crouch, leap, rake] — pounce is the leap, the third row attack
    //  (backflip / hamstring) plays `crouch`, the only slot left. Substitution.
    { clip: [6, 7, 5], kind: [K_GAP, K_MELEE, K_MELEE] },
    // mage   [cast_bolt, cast_zone, heavy_lance]
    { clip: [5, 5, 6, 7], kind: [K_PROJ, K_PROJ, K_RING, K_PROJ] },
    // raider [combo, lunge, throw]
    { clip: [5, 7, 6], kind: [K_MELEE, K_PROJ, K_GAP] },
    // sentinel [block, thrust, slash, bash]
    { clip: [7, 6, 8], kind: [K_MELEE, K_MELEE, K_RING] },
    // assassin [stealth, dash_slash, backstab, vanish]
    { clip: [6, 7, 7], kind: [K_GAP, K_PROJ, K_MELEE] },
    // cultist [cast_bolt, cast_snare, channel]
    { clip: [5, 6, 7], kind: [K_PROJ, K_RING, K_MELEE] },
    // boss   [heavy_combo, ranged, death]
    { clip: [6, 5, 5, 6], kind: [K_PROJ, K_MELEE, K_RING, K_RING] },
    // warden [sweep, slam, aura_cast]
    { clip: [6, 5, 7], kind: [K_MELEE, K_CHANNEL, K_RING] },
    // golem  [punch, pound, swat]
    { clip: [5, 6, 7], kind: [K_MELEE, K_RING, K_MELEE] },
    // knight [slash_combo, shield_slam, guard]
    { clip: [5, 6, 6], kind: [K_MELEE, K_MELEE, K_RING] },
    // mummy  [grab_wrap, curse_cast, spit, shambling]
    { clip: [5, 6, 7], kind: [K_MELEE, K_RING, K_PROJ] },
    // bandit [slash, kick, throw]
    { clip: [5, 7, 6], kind: [K_MELEE, K_PROJ, K_MELEE] },
    // guardian [smash, breath_cast, grapple]
    { clip: [6, 6, 5, 7], kind: [K_RING, K_PROJ, K_RING, K_MELEE] },
];

/**
 * Per-KEY overrides where the row's attack order differs from its role's
 * default. Each entry quotes the combatData note that forced it.
 */
const KEY_ATK = {
    // "smolder bolt 8 m/s weaving homing" · "ash pall 8 m cloud" · "ember lash"
    // — three damages against the mage role's four-slot default.
    smokeMage: { clip: [5, 6, 7], kind: [K_PROJ, K_RING, K_MELEE] },
    // "slide charge (downhill)" leads, then "spear poke", then "snow spray".
    rimeSkierRaider: { clip: [6, 5, 7], kind: [K_GAP, K_MELEE, K_PROJ] },
    // "backstab 30 (3× stealth opener)" then "flurry 6×4" — two damages only.
    sootAssassin: { clip: [7, 6], kind: [K_GAP, K_MELEE] },
    // "hook +stagger" · "check" · "hail stomp 3 m ring".
    hailPlateGuard: { clip: [5, 6, 6], kind: [K_MELEE, K_MELEE, K_RING] },
    // "slash combo" · "shield slam +stagger; 2 m ring" · "bone shard, short 12 m throw".
    boneKnight: { clip: [5, 6, 6], kind: [K_MELEE, K_RING, K_PROJ] },
    // "piston" · "gyre flail, walking 360" · "sand jet cone" · "grind grab".
    hourglassAutomaton: { clip: [5, 6, 6, 5], kind: [K_MELEE, K_RING, K_PROJ, K_MELEE] },
    // "eruption pounce" then "hooked rake" — two damages.
    sootStalker: { clip: [6, 7], kind: [K_GAP, K_MELEE] },
    // "sting +Sun Venom" · "claws" · "grapple sting" on the mummy kit.
    scorpionHusk: { clip: [5, 5, 5], kind: [K_MELEE, K_MELEE, K_MELEE] },
};

/**
 * Numbered specials — ONLY numbers that the row's own `special` string states.
 * Anything not here has no implementable number; see UNIMPLEMENTED_SPECIALS.
 *
 * packCallM   broadcast radius for this unit's alert, overriding ALERT_M
 * packCallSame  true = the broadcast only reaches units of the same key
 * alarmM      §3.5 alarm broadcast radius, raised through a 3 s channel
 * blinkM/blinkCd/blinkProxM/blinkAimS  escape-tool geometry
 * blinkMax    max uses before the tool is spent for the engagement
 * cloak       true = §3.2 stealth unit
 * cloakTellS  seconds of pre-strike tell before a cloaked opener
 * kbImmune    permanently immune to knockback and fling
 * plantable   may plant into ST_GUARD (KB/fling immune while planted)
 * carapace    true = the row's carapaceHp gates KB/fling until it shatters
 * carapaceSpeedMult  speed multiplier once the carapace shatters
 * reformS/reformFrac  death-denial: rebuild after N s at frac of max HP
 * reformPoolHp        damage inside the window that makes the kill permanent
 * buriedM     rise out of the ground when the player is inside N m
 * holdGround  never leaves holdM of its anchor
 * flankBonus  damage multiplier when striking from the player's rear hemisphere
 * shieldM     ritual shield radius (allies inside are flagged, see `shielded`)
 * wardM       area-denial aura radius (exposed through wardAt(), see below)
 */
const SPECIALS = {
    // "Pack Call: first spotter aggros all imps in 30 m" (combatData.js:176)
    rimeImp: { packCallM: 30, packCallSame: true },
    // "Glimmer Blink: 6 m teleport … when aimed at >1 s or approached <5 m;
    //  4 s cd" (combatData.js:206)
    hoarfrostSprite: { blinkM: 6, blinkCd: 4, blinkProxM: 5, blinkAimS: 1 },
    // "Rime Carapace: 260 over-health; while up immune to Wave KB & Vortex
    //  fling … Shatter → flingable but +25% speed" (combatData.js:187)
    glacierBrute: { carapace: true, carapaceSpeedMult: 1.25 },
    // "Rime Ritual: channel shields allies in 15 m … Kill or Spike-stun
    //  mid-channel → shield shatters, tethered allies stagger 0.7 s"
    rimeboundCultist: { shieldM: 15, shieldBreakStaggerS: 0.7 },
    // "Whiteout Cloak … cyan seams flicker 0.5 s pre-strike. Wave strips
    //  cloak; never cloaks while Chilled" (combatData.js:236)
    blizzardAssassin: { cloak: true, cloakTellS: 0.5, noCloakWhenChilled: true },
    // "Soot veil … Wave/Vortex clipping the shimmer strips veil 6 s"
    sootAssassin: { cloak: true, cloakTellS: 0.5 },
    // "Living alarm: pings all enemies in 40 m on spot" + "Refreeze: leaves
    //  heart-core, regrows in 4 s unless core destroyed" (coreHp 20)
    glassRevenant: { alarmM: 40, reformS: 4, reformFrac: 1, reformPoolHp: 20 },
    // "Hailstone Bulwark: planted — immune to KB AND fling … Breaks from
    //  behind or Spike-stun" (combatData.js:267)
    hailPlateGuard: { plantable: true, shield: true },
    // A tall shield too; the mage line stands behind it.
    boneKnight: { shield: true },
    // "Forearm plate parries 1 bolt" - then a wait (guards.js).
    scourScout: { parry: true },
    // A small burst where it fell, marked first.
    cinderImp: { puff: 3 },
    // "Anchored Mass: fully immune to Wave KB and Vortex fling"
    duneBrute: { kbImmune: true, visor: true, winded: true },
    // "Too heavy to fling: Wave KB immune" (combatData.js:444)
    slagBrute: { kbImmune: true, visor: true, winded: true },
    // "Watchman's Horn: 35 m sightline; horn pulls every imp/bandit in 30 m"
    duneSentinel: { alarmM: 30 },
    // "Beacon crest: 3 s ignition pings all ash enemies in 40 m"
    cinderSentinel: { alarmM: 40 },
    // "Mirage Step: on hit blinks 8 m leaving a crumbling clone; 6 s cd"
    dustMage: { blinkM: 8, blinkCd: 6, blinkProxM: 6, blinkAimS: 1 },
    // "Smoke-step: at <8 m or on heavy hit re-forms 12–15 m away (2 s cd,
    //  max ×2)" — 13.5 is the midpoint of the stated 12–15 band.
    smokeMage: { blinkM: 13.5, blinkCd: 2, blinkProxM: 8, blinkAimS: 1, blinkMax: 2 },
    // "Reassembly: at 0 HP collapses to a sand pile, rebuilds in 4 s at 50%
    //  HP — bolting the pile freezes it: permanent kill" (combatData.js:380)
    hourglassAutomaton: { reformS: 4, reformFrac: 0.5, reformPoolHp: 1 },
    // "Pack Doctrine … flank rush +30% dmg from off-camera" (combatData.js:390)
    windscourBandit: { flankBonus: 1.30 },
    // "Buried until the player is inside 10 m … Never chases — it holds
    //  ground" (combatData.js:406)
    sandMummy: { buriedM: 10, holdGround: true },
    // "Buried Ambush: persistent tell <15 m … on 10 m trigger 500 ms crack-cue
    //  then eruption" (combatData.js:369)
    scorpionHusk: { buriedM: 10 },
    // The ring it carries weakens spells cast from inside it; the chain is what
    // puts you there. Stagger or stun it and the ring goes out.
    scorchWarden: { wardM: WARD_R, chain: true },
};

/** Specials the rows used to promise and the game does not do. The rows no
 *  longer mention them; kept so a probe can see the gap. */
export const UNIMPLEMENTED_SPECIALS = [
    "packIceGolem: crystals go in order as its health falls, not by where the shot lands.",
    "sandMummy curse, scorpionHusk venom, sootStalker Shredded, scorchRaider burn: hits do their number, no lasting effect.",
    "moraineColossus cannot be steered into rock: there is no solid rock in the open field.",
];

/* ------------------------------------------------------------------ *
 * Init-time parsing — reads the combatData notes, invents nothing
 * ------------------------------------------------------------------ */

/** "12 m/s, light homing" → 12. No m/s in the note → -1. */
function noteSpeed(note) {
    if (!note) return -1;
    const m = /(\d+(?:\.\d+)?)\s*m\/s/.exec(note);
    return m ? parseFloat(m[1]) : -1;
}

/** "4 m ring" / "8 m cloud" / "5 m, interrupts casts" → 4 / 8 / 5. Excludes
 *  "ms" and "m/s" so a telegraph or a speed can never be read as a radius. */
function noteRadius(note) {
    if (!note) return -1;
    const m = /(\d+(?:\.\d+)?)\s*m(?![s/])/.exec(note);
    return m ? parseFloat(m[1]) : -1;
}

/** True when the note asks for homing. */
function noteHoming(note) {
    return !!note && /homing/i.test(note);
}

/**
 * Build the thirty-six spawnable identities: one per roster slug (30) plus one
 * per mesh-reuse key (6). Every `combatData.ENEMIES` key is covered — the
 * thirty slugs carry twenty-seven distinct keys and MESH_REUSE carries the
 * remaining six. Runs ONCE at module load.
 * @returns {{units: object[], byName: Record<string, number>}}
 */
/**
 * How tall each body is drawn at engineScale, in metres: the head joint as
 * posed in play, plus 0.2 for the crown (measured in the browser 2026-12-26).
 * The bind-pose box in roster.js reads up to 1 m more on some bodies.
 */
const DRAWN_M = {
    "01_cold_rime_imp": 2.05,
    "02_cold_glacier_brute": 2.50,
    "03_cold_frost_stalker": 1.66,
    "11_sand_dune_imp": 1.83,
    "12_sand_dune_brute": 1.82,
    "13_sand_dust_stalker": 1.68,
    "16_sand_dust_mage": 1.72,
    "21_ash_cinder_imp": 2.07,
    "22_ash_slag_brute": 1.70,
    "25_ash_scorch_raider": 1.73,
    "26_ash_smoke_mage": 1.72,
    "28_ash_cinder_sentinel": 1.68,
    "29_ash_soot_assassin": 1.67,
    "31_v2_cold_rime_imp": 2.05,
    "32_v2_cold_glacier_brute": 3.00,
    "34_v2_cold_ice_cultist": 1.28,
    "39_v2_cold_blizzard_assassin": 1.63,
    "43_v2_sand_dust_stalker": 1.68,
    "48_v2_sand_dune_sentinel": 1.75,
    "50_v2_sand_dune_warden": 1.74,
    "53_v2_ash_soot_stalker": 1.72,
    "60_v2_ash_scorch_warden": 1.85,
    "61_v3_cold_frost_golem": 3.27,
    "65_v3_cold_rime_skier_raider": 1.78,
    "68_v3_cold_hail_plate_guard": 1.63,
    "73_v3_sand_mummy": 1.69,
    "75_v3_sand_bleached_bone_knight": 1.54,
    "77_v3_sand_windscour_bandit": 1.74,
    "86_v3_ash_volcanic_plate_knight": 1.79,
    "88_v3_ash_furnace_guardian": 1.90,
};

/**
 * How tall each kind stands. Every body used to be drawn man-sized, so an imp
 * stood taller than a brute, and the hit capsules (0.8 m for a stalker drawn at
 * 1.7) let shots at the chest pass through. Now size says what a thing is, and
 * the capsule is the body.
 */
const STAND_M = {
    rimeImp: 1.3, duneImp: 1.3, cinderImp: 1.3,
    frostStalker: 1.7, dustStalker: 1.7, sootStalker: 1.7,
    glacierBrute: 2.9, duneBrute: 2.9, slagBrute: 2.9,
    rimeboundCultist: 1.75, blizzardAssassin: 1.8, sootAssassin: 1.8,
    rimeSkierRaider: 1.85, windscourBandit: 1.85, scorchRaider: 1.85,
    dustMage: 1.9, smokeMage: 1.9, sandMummy: 2.0,
    hailPlateGuard: 2.2, boneKnight: 2.2, duneSentinel: 2.3, cinderSentinel: 2.3,
    duneWarden: 2.5, scorchWarden: 2.5, volcanicPlateKnight: 2.5, furnaceGuardian: 2.6,
    packIceGolem: 3.3, moraineColossus: 4.6,
};

/** The jailer's chain: a line on the ground, then a hard pull along it. */
const CHAIN_M = 14, CHAIN_MIN_M = 4.5, CHAIN_HALF = 0.9, CHAIN_PULL_M = 6, CHAIN_PULL_S = 0.35;
const CHAIN = { kind: HAZ.LINE, x: 0, z: 0, yaw: 0, half: CHAIN_HALF, len: CHAIN_M, tele: 1, active: 0.12, linger: 0.3, dmg: 0, tint: 2 };
/** A dead cinder imp goes off a moment later. */
const PUFF_R = 1.7, PUFF_S = 0.55;
/** How fast a shield can be brought round, rad/s: quicker feet get past it. */
const SHIELD_TURN = 1.5;

/** Which slot each role throws with, by role id; -1 = that role does not heave
 *  (swarms leap, stalkers dive, assassins dash, casters cast). */
//               swm bru stk mag rai sen ass cul bos war gol kni mum ban gua
const LOB_CLIP = [-1, 5, -1, -1, 7, 7, -1, -1, 6, 6, 6, 5, 7, 7, 5];

function buildUnits() {
    const rowByKey = Object.create(null);
    for (let i = 0; i < COMBAT_ROWS.length; i++) rowByKey[COMBAT_ROWS[i].key] = COMBAT_ROWS[i];

    const roleIdOf = Object.create(null);
    for (let i = 0; i < ROLE_NAMES.length; i++) roleIdOf[ROLE_NAMES[i]] = i;

    const units = [];
    const byName = Object.create(null);

    /** @param {string} slug @param {string} key @param {number} meshScale
     *  @param {string|null} tint @param {boolean} reuse */
    function add(slug, key, meshScale, tint, reuse) {
        const body = ROSTER[slug];
        const row = rowByKey[key];
        if (!body || !row) return;
        const role = roleIdOf[body.animRole];
        if (role === undefined) return;
        const p = ROLE_PROFILE[role];
        const kit = ROLE_KIT[body.animRole];

        const atkRange = row.attackRangeM == null ? 0 : row.attackRangeM;
        const reach = atkRange > 0 && atkRange <= REACH_IS_RANGE_MAX
            ? atkRange : MELEE_REACH_FALLBACK;
        // `attackRangeM` means "cast range" for casters and "trigger range" for
        // ambushers; only where it exceeds the melee band is it that.
        let engage = atkRange > REACH_IS_RANGE_MAX ? atkRange : 0;
        if (engage === 0 && (role === R_STALKER || role === R_ASSASSIN)) {
            engage = AMBUSH_TRIGGER_FALLBACK;
        }

        const map = KEY_ATK[key] || ROLE_ATK[role];
        const dmgs = row.damages;
        const tele = row.telegraphMs;
        const n = dmgs.length;

        // Per-attack tables. Built once; the frame path only indexes them.
        const aClip = new Uint8Array(n);
        const aKind = new Uint8Array(n);
        const aDmg = new Float32Array(n);
        const aHits = new Uint8Array(n);
        const aTele = new Float32Array(n);     // seconds
        const aRadius = new Float32Array(n);   // ring radius / reach
        const aSpeed = new Float32Array(n);    // projectile m/s
        const aHome = new Uint8Array(n);
        const aUsable = new Uint8Array(n);
        const aRed = new Uint8Array(n);

        for (let d = 0; d < n; d++) {
            const dd = dmgs[d];
            const kind = d < map.kind.length ? map.kind[d] : K_MELEE;
            const clip = d < map.clip.length ? map.clip[d] : CLIP_A0;
            aClip[d] = clip < kit.length ? clip : CLIP_A0;
            aKind[d] = kind;
            aDmg[d] = dd.dmg == null ? 0 : dd.dmg;
            aHits[d] = dd.hits == null ? 1 : dd.hits;
            // telegraphMs[] is SHORTER than damages[] on three rows (cinderImp
            // 2v3, volcanicPlateKnight 3v4, furnaceGuardian 1v4). Clamp to the
            // last STATED telegraph rather than inventing one.
            aTele[d] = (d < tele.length ? tele[d] : tele[tele.length - 1]) / 1000;
            const rr = noteRadius(dd.note);
            aRadius[d] = kind === K_RING ? (rr > 0 ? rr : Math.max(reach, 2)) : reach;
            const sp = noteSpeed(dd.note);
            aSpeed[d] = sp > 0 ? sp : PROJ_SPEED_FALLBACK;
            aHome[d] = noteHoming(dd.note) ? 1 : 0;
            // An attack with no damage number cannot be paid out (the three
            // boss rows). Channels are usable regardless — their effect is CC.
            aUsable[d] = (dd.dmg != null && dd.dmg > 0) || kind === K_CHANNEL ? 1 : 0;
            aRed[d] = row.red && row.red.indexOf(d) >= 0 ? 1 : 0;
        }

        let mainDmg = 0;
        for (let d = 0; d < n && mainDmg === 0; d++) if (aUsable[d]) mainDmg = aDmg[d];

        const sp = SPECIALS[key] || null;
        const idx = units.length;
        const drawn = (DRAWN_M[slug] || p.h) * meshScale;
        const stand = STAND_M[key] || STAND_M[body.combatKey] * meshScale || drawn;
        units.push({
            index: idx,
            // ---- identity (roster.js) ----
            slug, key, name: row.name, realm: body.realm,
            animRole: body.animRole, role, roleName: ROLE_NAMES[role],
            clipSlots: kit,                    // shared ROLE_KIT array; read only
            engineScale: body.engineScale, meshScale, tint, reuse,
            sizeScale: body.sizeScale,
            legacyArch: p.arch,                // EnemyVis silhouette bucket 0..3
            // ---- combat numbers (combatData row, never transcribed) ----
            tier: row.tier, cost: row.cost,
            hp: row.hp, poise: row.poiseMax,
            speed: row.speed,
            burst: row.burstSpeed != null ? row.burstSpeed
                : (row.submergedSpeed != null ? row.submergedSpeed : row.speed),
            burstSubmerged: row.burstSpeed == null && row.submergedSpeed != null,
            perception: row.perceptionM,
            reach, engage,
            // An ambusher's opener is a leap and its row states only the trigger
            // range; read as "no gap closer" the opener could never be used.
            gap: row.gapCloserM != null ? row.gapCloserM
                : aKind.indexOf(K_GAP) >= 0 ? engage : 0,
            leash: row.leashM == null ? LEASH_DEFAULT_M : row.leashM,
            post: p.post,
            hyperArmor: !!row.hyperArmor || !!body.hyperArmor,
            construct: !!row.construct,
            carapaceHp: row.carapaceHp == null ? 0 : row.carapaceHp,
            cores: row.cores == null ? 0 : row.cores,
            coreHpEach: row.coreHpEach == null ? 0 : row.coreHpEach,
            // ---- attack tables ----
            nAtk: n, aClip, aKind, aDmg, aHits, aTele, aRadius, aSpeed, aHome,
            aUsable, aRed,
            // ---- role plumbing ----
            cd: p.cd, orbit: p.orbit, caster: p.band === 1,
            walkClip: p.walkClip < kit.length ? p.walkClip : CLIP_WALK,
            bodyScale: stand / drawn, height: stand,
            radius: Math.max(p.r, stand * 0.2),
            // ---- specials ----
            packCallM: sp && sp.packCallM || 0,
            packCallSame: !!(sp && sp.packCallSame),
            alarmM: sp && sp.alarmM || 0,
            blinkM: sp && sp.blinkM || 0,
            blinkCd: sp && sp.blinkCd || 0,
            blinkProxM: sp && sp.blinkProxM || 0,
            blinkAimS: sp && sp.blinkAimS || 0,
            blinkMax: sp && sp.blinkMax || 255,
            cloak: !!(sp && sp.cloak),
            cloakTellS: sp && sp.cloakTellS || 0,
            noCloakWhenChilled: !!(sp && sp.noCloakWhenChilled),
            kbImmune: !!(sp && sp.kbImmune),
            plantable: !!(sp && sp.plantable),
            carapace: !!(sp && sp.carapace),
            carapaceSpeedMult: sp && sp.carapaceSpeedMult || 1,
            reformS: sp && sp.reformS || 0,
            reformFrac: sp && sp.reformFrac || 0,
            reformPoolHp: sp && sp.reformPoolHp || 0,
            buriedM: sp && sp.buriedM || 0,
            holdGround: !!(sp && sp.holdGround),
            flankBonus: sp && sp.flankBonus || 1,
            shieldM: sp && sp.shieldM || 0,
            shieldBreakStaggerS: sp && sp.shieldBreakStaggerS || 0,
            wardM: sp && sp.wardM || 0,
            shield: !!(sp && sp.shield), parry: !!(sp && sp.parry),
            visor: !!(sp && sp.visor), winded: !!(sp && sp.winded),
            chain: !!(sp && sp.chain), puff: sp && sp.puff || 0,
            // The renderer looks a body up by key; a second look has to ask by slug.
            visKey: byName[key] === undefined || reuse ? key : slug,
            // ---- the heave (`_tryLob`): the role's throwing clip, or -1 ----
            lobClip: LOB_CLIP[role] < kit.length ? LOB_CLIP[role] : -1,
            lobKind: body.realm === "ash" ? PROP.SLAB : PROP.BOULDER,
            lobScale: Math.min(1, 0.3 + stand * 0.14),
            lobDmg: LOB_DMG * mainDmg,
            realmIx: body.realm === "ash" ? 2 : body.realm === "sand" ? 1 : 0,
        });
        // The slug is the body's own creature, never one that borrows the body.
        if (!reuse) byName[slug] = idx;
        if (byName[key] === undefined) byName[key] = idx;
    }

    for (const slug in ROSTER) add(slug, ROSTER[slug].combatKey, 1, null, false);
    for (const key in MESH_REUSE) {
        const r = MESH_REUSE[key];
        add(r.host, key, r.scale, r.tint, true);
    }
    return { units, byName };
}

const BUILT = buildUnits();
/** Thirty-six spawnable identities — thirty bodies + six mesh-reuse dress-ups,
 *  covering all thirty-three combatData rows. Frozen shape, built at load. */
export const UNITS = BUILT.units;
/** slug OR combatData key → index into UNITS. */
export const UNIT_BY_NAME = BUILT.byName;

/** What the renderer is handed for a second look: the same record, by slug. */
const VIS_REC = UNITS.map((u) => u.visKey === u.key ? u : { ...u, key: u.visKey });
/** A captain's record is made later (captains.js) and has none of its own here. */
const visRec = (u, k) => u.visKey === u.key ? u : (VIS_REC[k] || (VIS_REC[k] = { ...u, key: u.visKey }));

export class Enemies {
    /**
     * @param {import("three").Scene} scene held for future decal/telegraph work
     * @param {{heightAt(x:number,z:number):number}} terrain
     * @param {import("./damageable.js").DamageableRegistry} registry
     * @param {import("../character/controller.js").CharacterController} controller
     * @param {object|null} data the combatData MODULE namespace (main.js:489
     *        passes `* as combatData`). Only `data.ENEMIES` is consulted, and
     *        only to let a test swap the rows; null → the imported table.
     * @param {{emit(x:number,y:number,z:number,vx:number,vy:number,vz:number,
     *          size:number,life:number,kind:number,drag?:number):void}|null} spray
     */
    constructor(scene, terrain, registry, controller, data, spray) {
        this.scene = scene;
        this.terrain = terrain;
        this.registry = registry;
        this.controller = controller;
        this.spray = spray || null;
        /** @type {object|null} attach via attachVis(). */
        this.vis = null;
        /** @type {object|null} set by main.js:503; gates player i-frames. */
        this.progression = null;

        /** The identity table. A test may pass its own rows through `data`,
         *  but the shipped path is the module-level UNITS. */
        this.units = (data && Array.isArray(data.ENEMIES) && data.ENEMIES !== COMBAT_ROWS)
            ? UNITS : UNITS;
        this.unitByName = UNIT_BY_NAME;

        // ------------------------------------------------------ enemy SoA pool
        this.count = 0;
        this.alive = new Uint8Array(ENEMY_MAX);
        /** Index into `this.units` (was: the 0..3 archetype index). */
        this.unitOf = new Uint8Array(ENEMY_MAX);
        this.id = new Int32Array(ENEMY_MAX).fill(-1);
        this.level = new Uint8Array(ENEMY_MAX);
        this.x = new Float32Array(ENEMY_MAX);
        this.y = new Float32Array(ENEMY_MAX);
        this.z = new Float32Array(ENEMY_MAX);
        this.yaw = new Float32Array(ENEMY_MAX);
        this.homeX = new Float32Array(ENEMY_MAX);         // leash / post anchor
        this.homeZ = new Float32Array(ENEMY_MAX);
        this.state = new Uint8Array(ENEMY_MAX);
        this.stateT = new Float32Array(ENEMY_MAX);        // per-state countdown
        this.cd = new Float32Array(ENEMY_MAX);            // attack cooldown
        this.leashT = new Float32Array(ENEMY_MAX);
        this.token = new Uint8Array(ENEMY_MAX);           // 1 melee, 2 ranged
        /** 1 = a champion with guards, 2 = it has called its second lot; and
         *  whose guard a body is (registry id, 0 = nobody's). */
        this.champ = new Uint8Array(ENEMY_MAX);
        this.guardOf = new Int32Array(ENEMY_MAX);
        this._champKey = ""; this._champN = 0;
        this.dmgScale = new Float32Array(ENEMY_MAX);      // 1.07^(L−10)
        /** 1 = `fight` is this body's brain (bosses/fight.js), not `_combat`. */
        this.scripted = new Uint8Array(ENEMY_MAX);
        /** @type {any} */
        this.fight = null;
        /** What a blow keeps of its weight: garrisons.js lowers it after falls. */
        this.mercy = 1;
        /** @type {import("./captains.js").Captains|null} brain of `scripted` 2 */
        this.captains = null;
        /** world/solids.js, or null: what bodies walk round and shots break on. */
        this.solids = null;
        /** (x, y, z) => void: a shot broke on stone. */
        this.onStone = null;
        this._at = { x: 0, y: 0, z: 0 };
        /** Its ground when somebody else gave it some (`anchor`), 0 = its own leash. */
        this.ground = new Float32Array(ENEMY_MAX);
        /** Hop aside: time left, rest left, and whether this cast was looked at. */
        this.hopT = new Float32Array(ENEMY_MAX);
        this.hopCd = new Float32Array(ENEMY_MAX);
        this._hopSaw = new Uint8Array(ENEMY_MAX);
        /** Which way round a stone this body is going, and until when to keep to it. */
        this._round = new Float32Array(ENEMY_MAX);
        this._roundT = new Float32Array(ENEMY_MAX);
        /** Bodies in the fight just now; how long the player has stood in one place. */
        this.awake = 0;
        this.stillT = 0;
        this._baseRanged = RANGED_TOKENS; this._pLast = 0;
        /** 0..1: keeps a scripted swing's follow-through on the body. */
        this.hold = new Float32Array(ENEMY_MAX);
        this.kbvX = new Float32Array(ENEMY_MAX);
        this.kbvZ = new Float32Array(ENEMY_MAX);
        this.speedNow = new Float32Array(ENEMY_MAX);
        this.flash = new Float32Array(ENEMY_MAX);         // telegraph 0..1
        this.lunge = new Float32Array(ENEMY_MAX);         // strike thrust 0..1
        this.submerge = new Float32Array(ENEMY_MAX);      // 0..1 dive / burial
        this.orbitR = new Float32Array(ENEMY_MAX);
        this.strafeDir = new Int8Array(ENEMY_MAX);
        this.strafeT = new Float32Array(ENEMY_MAX);
        this.blinkCd = new Float32Array(ENEMY_MAX);
        this.blinkUsed = new Uint8Array(ENEMY_MAX);
        this.aimedT = new Float32Array(ENEMY_MAX);
        this.openerCd = new Float32Array(ENEMY_MAX);
        this.sprayT = new Float32Array(ENEMY_MAX);        // VFX emit throttle
        this.hitT = new Float32Array(ENEMY_MAX);          // flinch clip timer
        /** Heavy-hit flinch window — the sixth `vis.drive` scalar. Unlike
         *  `hitT` (any hit; gates the CLIP_HIT full-body request) this arms
         *  only on hits >= FLINCH_MIN_DMG or a poise break, so chip damage
         *  cannot stunlock the overlay. Constructs never set it (§3.4). */
        this.flinchT = new Float32Array(ENEMY_MAX);

        // ---- attack execution ----
        /** Chosen damage index for the attack in flight; -1 = none. */
        this.atk = new Int8Array(ENEMY_MAX).fill(-1);
        /** The blow before this one (`_tryAttack` avoids repeating it). */
        this.lastAtk = new Int8Array(ENEMY_MAX).fill(-1);
        /** Elapsed / total seconds of the whole attack (windup+active+recover),
         *  which is what the renderer's clip phase is normalised against. */
        this.atkT = new Float32Array(ENEMY_MAX);
        this.atkDur = new Float32Array(ENEMY_MAX);
        this.hitsLeft = new Uint8Array(ENEMY_MAX);
        this.hitT2 = new Float32Array(ENEMY_MAX);         // next sub-hit timer
        /** Seconds left in a leap or a swing's step, its length and velocity. */
        this.leapT = new Float32Array(ENEMY_MAX);
        this.leapDur = new Float32Array(ENEMY_MAX);
        this.leapVX = new Float32Array(ENEMY_MAX);
        this.leapVZ = new Float32Array(ENEMY_MAX);
        this.leapH = new Float32Array(ENEMY_MAX);
        /** Heave: rest left, and the mark it is answering for (-1 = none). */
        this.lobCd = new Float32Array(ENEMY_MAX);
        this.lobHaz = new Int8Array(ENEMY_MAX).fill(-1);
        this.lobGen = new Uint16Array(ENEMY_MAX);
        this.lobX = new Float32Array(ENEMY_MAX);
        this.lobZ = new Float32Array(ENEMY_MAX);
        this._lobAt = 0;
        /** The ground marks and thrown stones (main.js); null = no heaves.
         *  @type {import("./bosses/hazards.js").Hazards|null} */
        this.hazards = null;
        /** @type {import("./bosses/props.js").ArenaProps|null} */
        this.props = null;
        /** Seconds of chain pull left on the player, and its velocity. */
        this._pullT = 0; this._pullX = 0; this._pullZ = 0;
        /** 1 = this swing has connected (a charge that has not is winded). */
        this.landed = new Uint8Array(ENEMY_MAX);
        /** Scratch: where the player will be (`_ahead`). */
        this._px = 0; this._pz = 0;

        // ---- clip request (the renderer's animation contract) ----
        this.clip = new Uint8Array(ENEMY_MAX);
        this.clipPhase = new Float32Array(ENEMY_MAX).fill(-1);
        this.clipSeq = new Uint8Array(ENEMY_MAX);
        this._clipWant = new Uint8Array(ENEMY_MAX);       // last requested clip

        // ---- special state ----
        this.carapace = new Float32Array(ENEMY_MAX);      // remaining over-health
        this.cloaked = new Uint8Array(ENEMY_MAX);
        this.revealT = new Float32Array(ENEMY_MAX);       // §3.2 rule 5, 6 s
        this.planted = new Uint8Array(ENEMY_MAX);
        this.shielded = new Uint8Array(ENEMY_MAX);        // inside a Rime Ritual
        this.coresBroken = new Uint8Array(ENEMY_MAX);
        this.reformed = new Uint8Array(ENEMY_MAX);        // already used once
        /** Per-unit deterministic random stream (core/rng.js) — every AI /
         *  spawn / death-spray draw this module makes reads its OWN unit's
         *  cell, seeded at spawn from the registry id + unit + spawn point, so
         *  identical spawns in identical worlds draw identical values and one
         *  unit's draws never shift another's (ARCHITECTURE §6: no
         *  Math.random). Same [0, 1) uniform the platform RNG returned. */
        this.rng = new Uint32Array(ENEMY_MAX);

        // ------------------------------------------------- projectile SoA pool
        this.boltAlive = new Uint8Array(BOLT_MAX);
        this.boltX = new Float32Array(BOLT_MAX);
        this.boltY = new Float32Array(BOLT_MAX);
        this.boltZ = new Float32Array(BOLT_MAX);
        this.boltVX = new Float32Array(BOLT_MAX);
        this.boltVY = new Float32Array(BOLT_MAX);
        this.boltVZ = new Float32Array(BOLT_MAX);
        this.boltDmg = new Float32Array(BOLT_MAX);
        this.boltTtl = new Float32Array(BOLT_MAX);
        this.boltHome = new Uint8Array(BOLT_MAX);
        this.boltTrailT = new Float32Array(BOLT_MAX);

        // ------------------------------------------------------- shared state
        /** How many of each kind may be attacking at once, and the rest between
         *  one body's attacks as a share of its own. Set by `_pressure`. */
        this._meleeMax = MELEE_TOKENS; this._rangedMax = RANGED_TOKENS; this._rest = 1;
        this._meleeFree = MELEE_TOKENS;
        this._rangedFree = RANGED_TOKENS;
        /** §3.2 rule 2 — absolute time the stealth slot frees up. */
        this._stealthFreeAt = 0;
        this._time = 0;
        this._pIFrameUntil = 0;
        /** A staged scene is up (cinema/scenes.js): packs go home and see nothing. */
        this.truce = false;

        /** Player-hit pulse — the feed core/hitstop.js and the HUD hurt
         *  vignette poll. Incremented ONLY when damage actually lands
         *  (behind the i-frame and invulnerability gates in `_hurtPlayer`),
         *  with the unit direction AWAY from the source alongside it. */
        this.playerHurtPulse = 0;
        this.playerHurtDirX = 0;
        this.playerHurtDirZ = 1;
        /** @type {{onPlayerHit(dx:number,dz:number,amount:number):void}|null}
         *  laneC's hurt vignette (ui/hurtFx.js); main.js assigns it. Its
         *  direction convention is player -> SOURCE (ours is away-from). */
        this.hurtFx = null;

        /** Slope-aware steering + separation + budgeted A* fallback. Feeds
         *  `_move` a direction; owns no state machine and no position. It is
         *  handed ST_RETURN so a stalled returner paths HOME, not at the
         *  player — no import cycle. */
        /** Round a wall to the rider: one flood for everybody (wayRound.js). */
        this.wayRound = new WayRound(terrain, ENEMY_MAX);
        this.pathing = new Pathing(terrain,
            { stReturn: ST_RETURN, max: ENEMY_MAX, reachPad: MELEE_PAD });
        /** What packs do together (squads.js) and what armour does (guards.js). */
        this.squads = new Squads(this);
        this.guards = new Guards(this);
        /** How a blow looks on the body it hits (weight.js). */
        this.weight = new Weight(this);
    }

    /**
     * Late-bind the body layer. Null-guarded everywhere.
     * @param {object} vis
     */
    attachVis(vis) {
        this.vis = vis;
    }

    /** Live enemies, for the overlay. */
    get aliveCount() {
        let n = 0;
        for (let i = 0; i < ENEMY_MAX; i++) if (this.alive[i]) n++;
        return n;
    }

    /**
     * Resolve a spawn name to a unit index. Accepts a roster SLUG
     * ("31_v2_cold_rime_imp"), a combatData KEY ("rimeImp"), or a raw index.
     * @param {string|number} name
     * @returns {number} -1 if unknown
     */
    unitIndex(name) {
        if (typeof name === "number") {
            return name >= 0 && name < this.units.length ? name : -1;
        }
        const k = this.unitByName[name];
        return k === undefined ? -1 : k;
    }

    /**
     * Spawn one enemy. Ground-snapped via terrain.heightAt; the spawn point is
     * the leash/post anchor (§4.3).
     * @param {string|number} key roster slug, combatData key, or unit index
     * @param {number} x @param {number} z
     * @param {number} level realm-band level (clamped 1..30)
     * @param {number} [hpShare] this one's health as a share of its kind's
     * @returns {number} registry id, or -1 if the pool or registry is full
     */
    spawn(key, x, z, level, hpShare = 1) {
        const k = this.unitIndex(key);
        if (k < 0) return -1;
        let i = -1;
        for (let n = 0; n < ENEMY_MAX; n++) {
            if (!this.alive[n]) { i = n; break; }
        }
        if (i < 0) return -1;

        const u = this.units[k];
        const lvl = Math.max(1, Math.min(40, level | 0 || 10));   // past 30: the Undertow
        this._pressure(lvl);
        const y = this.terrain.heightAt(x, z);
        // §0 anchor contract: HP = row × 1.10^(L−10), DMG = row × 1.07^(L−10).
        // A Warden's own help stays as his fight was tuned.
        const lone = this.fight !== null && this.fight !== undefined && this.fight.on;
        const hp = u.hp * Math.pow(1.10, lvl - 10) * hpShare / (lone ? TOUGH[u.tier] : 1);
        const id = this.registry.register({
            x, y, z, radius: u.radius, height: u.height,
            tier: u.tier, level: lvl, hp, poiseMax: u.poise,
            name: u.name, kind: u.tier === TIER.BOSS ? "boss" : "enemy",
        });
        if (id < 0) return -1;
        // It will get up once, so its first fall is not a kill.
        if (u.reformS > 0) this.registry.undying[this.registry.slot(id)] = 1;

        this.squads.drop(i);
        this.guards.reset(i);
        this.weight.reset(i);
        this.landed[i] = 0;
        this.alive[i] = 1;
        this.unitOf[i] = k;
        this.id[i] = id;
        this.level[i] = lvl;
        this.x[i] = x; this.y[i] = y; this.z[i] = z;
        this.homeX[i] = x; this.homeZ[i] = z;
        this.rng[i] = rngSeed(id, k, Math.round(x * 16), Math.round(z * 16));
        this.yaw[i] = rngNext(this.rng, i) * Math.PI * 2;
        // A unit whose special says it starts buried does exactly that.
        this.state[i] = u.buriedM > 0 ? ST_BURIED : ST_IDLE;
        this.stateT[i] = 0;
        this.cd[i] = 0;
        this.leashT[i] = 0;
        this.token[i] = 0;
        this.dmgScale[i] = Math.pow(1.07, lvl - 10) * (lone ? 1 : BITE[u.tier] * (LAND_BITE[u.realm] || 1));
        this.champ[i] = 0; this.guardOf[i] = 0;
        this.scripted[i] = 0;
        this.ground[i] = 0; this.hopT[i] = 0; this.hopCd[i] = 0; this._hopSaw[i] = 0;
        this._round[i] = 0; this._roundT[i] = 0;
        this.hold[i] = 0;
        this.kbvX[i] = this.kbvZ[i] = 0;
        this.speedNow[i] = 0;
        this.flash[i] = 0;
        this.lunge[i] = 0;
        this.submerge[i] = u.buriedM > 0 ? 1 : 0;
        this.orbitR[i] = ORBIT_MIN + rngNext(this.rng, i) * ORBIT_SPAN;   // §3.1
        this.strafeDir[i] = rngNext(this.rng, i) < 0.5 ? -1 : 1;
        this.strafeT[i] = STRAFE_MIN_S + rngNext(this.rng, i) * STRAFE_RAND_S;
        this.blinkCd[i] = 0;
        this.blinkUsed[i] = 0;
        this.aimedT[i] = 0;
        this.openerCd[i] = 0;
        this.sprayT[i] = 0;
        this.hitT[i] = 0;
        this.flinchT[i] = 0;
        this.atk[i] = -1;
        this.atkT[i] = 0;
        this.atkDur[i] = 0;
        this.hitsLeft[i] = 0;
        this.hitT2[i] = 0;
        this.leapT[i] = 0;
        this.lastAtk[i] = -1;
        this.lobHaz[i] = -1;
        this.lobCd[i] = 1.5 + rngNext(this.rng, i) * 2;
        this.clip[i] = CLIP_IDLE;
        this.clipPhase[i] = -1;
        this.clipSeq[i] = 0;
        this._clipWant[i] = CLIP_IDLE;
        this.carapace[i] = u.carapace ? u.carapaceHp * Math.pow(1.10, lvl - 10) * hpShare : 0;
        this.cloaked[i] = u.cloak ? 1 : 0;
        this.revealT[i] = 0;
        this.planted[i] = 0;
        this.shielded[i] = 0;
        this.coresBroken[i] = 0;
        this.reformed[i] = 0;

        if (this.vis) {
            // ADDITIVE: a renderer that understands the roster takes the whole
            // identity record; the placeholder keeps its 0..3 archetype bucket.
            if (this.vis.spawnUnit) this.vis.spawnUnit(i, visRec(u, k), x, y, z);
            else this.vis.spawn(i, u.legacyArch, x, y, z);
        }
        return id;
    }

    /**
     * How hard the field leans on the player, from the level of what just
     * arrived. The first foes take long rests; by the last land they strike again
     * almost twice as soon, and a third may throw while two are in reach.
     * @param {number} lvl
     */
    _pressure(lvl) {
        this._baseRanged = RANGED_TOKENS + (lvl >= 13 ? 1 : 0);
        const k = Math.min(1, Math.max(0, (lvl - 1) / 17));
        this._rest = (1.0 - 0.42 * k) * challenge.rest;
        this._seats();
    }

    /** How many turns there are to take, for as many as are in the fight. */
    _seats() {
        const turns = challenge.turns, boss = this.fight !== null && this.fight.on;
        const n = boss ? 0 : this.awake, still = !boss && this.stillT > STILL_S ? 1 : 0;
        const top = TOKENS_TOP + turns;
        const m = turns < 0 ? 1 + (n >= 10 ? 1 : 0) : Math.min(top, MELEE_TOKENS + Math.floor(n / PER_MELEE) + still);
        const r = Math.max(1, Math.min(top, this._baseRanged + turns + Math.floor(n / PER_RANGED) + still));
        // Moved, not reset: whoever is mid-swing keeps the turn they hold.
        this._meleeFree += m - this._meleeMax; this._meleeMax = m;
        this._rangedFree += r - this._rangedMax; this._rangedMax = r;
    }

    /** Who is in the fight, and is the player standing about in it. */
    _crowd(dt) {
        let n = 0;
        for (let i = 0; i < ENEMY_MAX; i++) if (this.alive[i] && this.state[i] !== ST_DYING && !this.resting(i)) n++;
        this.awake = n;
        if (this.controller.speed < STILL_MS && n > 0) this.stillT += dt;
        else this.stillT = Math.max(0, this.stillT - 2 * dt);
        this._seats();
    }

    /** The rest after an attack, as a share of the body's own. */
    get _pause() { return this._rest * (this.stillT > STILL_S ? STILL_REST : 1); }

    /** This body's ground is the circle (x, z, r), not a leash of its own. */
    anchor(i, x, z, r) { this.ground[i] = r; this.homeX[i] = x; this.homeZ[i] = z; }

    /** Up out of the ground, already looking for you. */
    arrive(i) {
        this.state[i] = ST_ALERTED;
        this.stateT[i] = 0.55 + rngNext(this.rng, i) * 0.3;
        this.submerge[i] = 1;
        if (this.spray) this._burstPlume(i);
        // Its pack is awake from this moment, or it would stand and wait for a cue that never comes.
        this.squads.alert(i);
    }

    /** A captain's own shot (captains.js), aimed the way its kind aims. */
    shootFor(i) {
        const u = this.units[this.unitOf[i]];
        for (let d = 0; d < u.nAtk; d++) {
            if (u.aKind[d] === K_PROJ && u.aUsable[d]) { this._fireBolt(i, u, d); return true; }
        }
        return false;
    }

    /** Somewhere else, at once: `m` metres off, never into stone. */
    stepAway(i, m) {
        const p = this.controller.position, y = this.y[i] + 1;
        const a0 = Math.atan2(this.x[i] - p.x, -(this.z[i] - p.z)), s = rngNext(this.rng, i) < 0.5 ? -1 : 1;
        for (let k = 0; k < 6; k++) {
            const a = a0 + s * (0.7 + k * 0.7), x = this.x[i] + Math.sin(a) * m, z = this.z[i] - Math.cos(a) * m;
            const hx = x - this.homeX[i], hz = z - this.homeZ[i];
            if (this.ground[i] > 0 && hx * hx + hz * hz > this.ground[i] * this.ground[i]) continue;
            if (this.solids !== null && this.solids.ray(this.x[i], y, this.z[i], x, y, z) < 1) continue;
            if (this.spray) this._burstPlume(i);
            this.x[i] = x; this.z[i] = z; this.y[i] = this.terrain.heightAt(x, z);
            if (this.spray) this._burstPlume(i);
            return true;
        }
        return false;
    }

    /** Can a shot get from body `i` to the player? */
    _clear(i, u) {
        if (this.solids === null) return true;
        const p = this.controller.position;
        return this.solids.ray(this.x[i], this.y[i] + u.height * 0.6, this.z[i], p.x, p.y + 1.2, p.z) >= 0.97;
    }

    /** A slow spell is being drawn on this one, and it is quick: out of the way. */
    _hopAside(i, u, dist, ux, uz, dt) {
        if (this.hopCd[i] > 0) this.hopCd[i] -= dt;
        if (this.registry.casting !== true) { this._hopSaw[i] = 0; return; }
        if (this._hopSaw[i] === 1 || this.hopCd[i] > 0 || u.tier > TIER.MEDIUM || u.construct || u.holdGround || u.shield) return;
        if (dist > HOP_FAR_M || dist < 2.5) return;
        const c = this.controller, l = Math.sqrt(c.castAimX * c.castAimX + c.castAimZ * c.castAimZ) || 1;
        if ((-ux * c.castAimX - uz * c.castAimZ) / l < HOP_COS) return;
        this._hopSaw[i] = 1;
        if (rngNext(this.rng, i) > HOP_ODDS * Math.min(1, 0.45 + this.level[i] * 0.06)) return;
        const s = ux * c.castAimZ - uz * c.castAimX > 0 ? 1 : -1;
        this.hopCd[i] = HOP_CD_S;
        this.hopT[i] = HOP_S;
        this.kbvX[i] += -uz * s * HOP_M * KB_RATE;
        this.kbvZ[i] += ux * s * HOP_M * KB_RATE;
    }

    /**
     * Make body `id` a champion: guards ride with it, and while any of them
     * stands it takes little harm (guards.js). At half health it calls once more.
     * @param {number} id @param {string} key its guards' kind @param {number} n
     */
    champion(id, key, n) {
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i] || this.id[i] !== id) continue;
            this.champ[i] = 1;
            this._champKey = key; this._champN = n;
            this._callGuards(i);
            return;
        }
    }

    _callGuards(i) {
        for (let k = 0; k < this._champN; k++) {
            const a = this.yaw[i] + (k + 0.5) / this._champN * Math.PI * 2;
            const g = this.spawn(this._champKey, this.x[i] + Math.sin(a) * 4, this.z[i] - Math.cos(a) * 4, Math.max(1, this.level[i] - 2));
            if (g < 0) continue;
            for (let n = 0; n < ENEMY_MAX; n++) if (this.alive[n] && this.id[n] === g) this.guardOf[n] = this.id[i];
        }
    }

    /** Is champion `i` still guarded? */
    guarded(i) {
        for (let n = 0; n < ENEMY_MAX; n++) {
            if (!this.alive[n] || this.guardOf[n] !== this.id[i]) continue;
            const s = this.registry.slot(this.id[n]);
            if (s >= 0 && this.registry.hp[s] > 0) return true;
        }
        return false;
    }

    /** Remove every enemy and projectile; tokens and timers reset. */
    clear() {
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i]) continue;
            this.squads.drop(i);
            this.guards.shed(i);
            this.registry.remove(this.id[i]);
            if (this.vis) this.vis.free(i);
            this.alive[i] = 0;
            this.id[i] = -1;
            this.scripted[i] = 0;
        }
        if (this.captains !== null) this.captains.clear();
        this.awake = 0; this.stillT = 0;
        this._seats();
        for (let b = 0; b < BOLT_MAX; b++) {
            this.boltAlive[b] = 0;
            if (this.vis) this.vis.driveBolt(b, 0, 0, 0, false);
        }
        this._meleeFree = this._meleeMax;
        this._rangedFree = this._rangedMax;
        this._stealthFreeAt = 0;
        // Marks and stones still in the air belong to bodies that are gone.
        if (this.hazards !== null && !(this.fight !== null && this.fight.on)) {
            this.hazards.clear();
            this.props.clear();
        }
        this.lobHaz.fill(-1);
        this._pullT = 0;
    }

    /**
     * One frame of AI + locomotion + enemy attacks vs the player.
     * Call AFTER registry.update(dt), BEFORE spells.update (§9.2).
     * @param {number} dt seconds; 0 = frozen, strict no-op
     */
    update(dt) {
        if (dt <= 0) return;
        this._time += dt;

        this._crowd(dt);
        this._updateBolts(dt);
        this._syncShields();
        this.squads.update(dt);
        this.guards.update();
        if (this._pullT > 0) this._pull(dt);
        // Separation field + timers + at most one queued A* — before the
        // brains, so every _move this frame steers off fresh data.
        this.pathing.beginFrame(this, dt);
        if (this.solids !== null) this.wayRound.update(this.solids, this.controller.position, dt);
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (this.alive[i]) this._brain(i, dt);
        }
        this._separate();
        this._drainEvents();
        this.weight.update(dt);
        if (this.vis) this.vis.update(dt);
    }

    /**
     * A hit is an alarm (§4.1): an idle/returning enemy that takes damage
     * enters combat regardless of range and raises the pack — the 31-40 m
     * bolt-sniping exploit dies here. The same pass drains hit amounts into
     * the Rime Carapace pool, strips a cloak, and unplants a bulwark struck
     * from behind. Reads the registry's per-frame event ring; ids only.
     * @returns {void}
     */
    _drainEvents() {
        const reg = this.registry;
        const p = this.controller.position;
        for (let e = 0; e < reg.eventCount; e++) {
            const type = reg.evType[e];
            if (reg.evKind[e] === "dummy") continue;
            if (type !== 0 && type !== 2 && type !== 3) continue;
            const id = reg.evId[e];
            for (let i = 0; i < ENEMY_MAX; i++) {
                if (!this.alive[i] || this.id[i] !== id) continue;
                const u = this.units[this.unitOf[i]];
                this.weight.blow(i, e);
                // Heavy hits and poise breaks arm the flinch overlay channel
                // (constructs never flinch, §3.4). Deliberately NOT `hitT` —
                // that arms on any hit and only gates the full-body CLIP_HIT
                // request; this one is the animation overlay's window.
                if (!u.construct &&
                    (type === 2 ||
                     (type === 0 && (reg.evShare[e] >= FLINCH_SHARE || this.weight.heavy(reg.evTag[e]))))) {
                    this.flinchT[i] = FLINCH_S;
                }
                if (type === 0) {
                    // §3.2 rule 5 — revealed for 6 s, no instant re-cloak.
                    if (u.cloak) {
                        this.cloaked[i] = 0;
                        this.revealT[i] = REVEAL_S;
                    }
                    // "Breaks from behind": a planted bulwark struck while the
                    // player is in its rear hemisphere gives up the stance.
                    if (this.planted[i]) {
                        const fx = Math.sin(this.yaw[i]);
                        const fz = -Math.cos(this.yaw[i]);
                        const bx = p.x - this.x[i], bz = p.z - this.z[i];
                        if (bx * fx + bz * fz < 0) this.planted[i] = 0;
                    }
                    this.hitT[i] = HIT_S;
                    if (this.state[i] === ST_IDLE || this.state[i] === ST_RETURN ||
                        this.state[i] === ST_BURIED) {
                        const deep = this.state[i] === ST_BURIED && this.squads.of[i] >= 0;
                        this.state[i] = ST_COMBAT;
                        this.stateT[i] = 0;
                        this.leashT[i] = 0;
                        if (!deep) this.submerge[i] = 0;
                        this._propagate(i);
                    }
                }
                break;
            }
        }
    }

    /**
     * Silent removal — the encounter director's despawn contract: no kill
     * event, no shatter, no XP.
     * @param {number} id registry id
     * @returns {void}
     */
    despawn(id) {
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i] || this.id[i] !== id) continue;
            // A champion's guards leave with it.
            if (this.champ[i] === 1) for (let n = 0; n < ENEMY_MAX; n++) if (n !== i && this.alive[n] && this.guardOf[n] === id) this.despawn(this.id[n]);
            this._releaseTokens(i);
            if (this.scripted[i] === 2) this.captains.gone(i);
            this.squads.drop(i);
            this.guards.shed(i);
            this.hitsLeft[i] = 0;
            this.registry.remove(id);
            if (this.vis) this.vis.free(i);
            this.alive[i] = 0;
            return;
        }
    }

    // ------------------------------------------------------------------
    // INTEGRATION HOOK — boss leash re-seat (lane F3).
    // The 30 m leash used to despawn+respawn the boss, which RETIRED its
    // registry id and handed back a fresh slot: every consumer holding the id
    // across frames (targeting, the overhead bar) went stale, and all fight
    // state — poise, chill, brittle/break windows, DR stacks — reset to full.
    // bossEncounters.js:849 feature-detects this method and prefers it.
    // ------------------------------------------------------------------
    /**
     * Move a live body to (x, z) and re-anchor its leash/post there WITHOUT
     * retiring its registry id (§4.3 anchor contract), mirroring the anchor
     * writes `spawn()` makes at :845. Height comes from the terrain, as it
     * does on spawn. Knockback velocity is cleared so the body does not keep
     * sliding away from the anchor it was just re-seated on.
     * @param {number} id registry id
     * @param {number} x
     * @param {number} z
     * @returns {boolean} false if no live body holds that id
     */
    reseat(id, x, z) {
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i] || this.id[i] !== id) continue;
            const y = this.terrain.heightAt(x, z);
            this.x[i] = x; this.y[i] = y; this.z[i] = z;
            this.homeX[i] = x; this.homeZ[i] = z;
            this.kbvX[i] = this.kbvZ[i] = 0;
            this.registry.move(id, x, y, z);
            return true;
        }
        return false;
    }

    // ------------------------------------------------------------------ brains

    /** @param {number} i @param {number} dt */
    _brain(i, dt) {
        const reg = this.registry;
        const id = this.id[i];
        const s = reg.slot(id);
        if (s < 0) {                       // removed under us — free the body
            if (this.scripted[i] === 2) this.captains.gone(i);
            this._releaseTokens(i);
            this.squads.drop(i);
            this.guards.shed(i);
            this.hitsLeft[i] = 0;
            if (this.vis) this.vis.free(i);
            this.alive[i] = 0;
            return;
        }
        const u = this.units[this.unitOf[i]];

        // ---- dying: dissolve, shatter already emitted, remove at 1.2 s ------
        if (this.state[i] === ST_DYING) {
            this.stateT[i] += dt;
            const d = this.stateT[i] / DEATH_S;
            const dd = d < 1 ? d : 1;
            this._requestClip(i, CLIP_DEATH, dd);
            if (this.vis) {
                this.vis.drive(i, this.x[i], this.y[i], this.z[i], this.yaw[i],
                    0, 0, 0, this.submerge[i], dd);
                if (this.vis.driveClip) {
                    this.vis.driveClip(i, this.clip[i], this.clipPhase[i], this.clipSeq[i]);
                }
            }
            if (this.hitT[i] > 0) this.hitT[i] -= dt;   // the last blow's flash fades too
            if (this.stateT[i] >= DEATH_S) {
                reg.remove(id);
                if (this.vis) this.vis.free(i);
                this.alive[i] = 0;
            }
            return;
        }

        // ---- death-denial window (Reassembly / Refreeze) ---------------------
        if (this.state[i] === ST_REFORM) {
            this.stateT[i] -= dt;
            this.submerge[i] = Math.min(1, this.submerge[i] + dt / 0.5);
            if (reg.hp[s] <= 0) {                 // the heap was broken: for good
                this._die(i, u);
            } else if (this.stateT[i] <= 0) {
                reg.hp[s] = reg.hpMax[s] * u.reformFrac;
                reg.poise[s] = reg.poiseMax[s];
                this.submerge[i] = 0;
                this.state[i] = ST_COMBAT;
            }
            this.y[i] = this.terrain.heightAt(this.x[i], this.z[i]);
            reg.move(id, this.x[i], this.y[i], this.z[i]);
            this._requestClip(i, CLIP_IDLE, -1);
            this._drive(i);
            return;
        }

        // ---- death detection --------------------------------------------------
        // A named quarry (its rank was raised) goes down once, for good.
        if (reg.undying[s] === 1 && reg.tier[s] !== u.tier) { reg.undying[s] = 0; this.reformed[i] = 1; }
        if (reg.hp[s] <= 0) {
            this._releaseTokens(i);
            this.flash[i] = 0;
            // Death-denial: one rebuild per body, and only if the special
            // states both a delay and a rebuild fraction.
            if (u.reformS > 0 && !this.reformed[i]) {
                this.reformed[i] = 1;
                // What is left on the ground has a little health of its own.
                // Break it and that is the kill, paid once.
                reg.undying[s] = 0;
                reg.hp[s] = u.reformPoolHp * Math.pow(1.10, this.level[i] - 10);
                this.squads.interrupt(i);
                this.state[i] = ST_REFORM;
                this.stateT[i] = u.reformS;
                return;
            }
            this._die(i, u);
            return;
        }

        const rt = reg.time;
        const p = this.controller.position;

        // ---- CC gates (the registry arrays gate the brain) -------------------
        const lifted = reg.lifted[s] === 1;
        const stunned = rt < reg.stunUntil[s] || lifted;
        const staggered = rt < reg.staggerUntil[s];
        const sm = reg.speedMult(id);
        // Constructs never flinch (§3.4); so does anything mid-hyper-armor.
        const flinches = !u.construct;

        // Knockback: consumed into a damped body velocity whose integral equals
        // the registry's impulse in metres. Anchored Mass / a live carapace /
        // a planted bulwark eat it instead (§3.4 armour grammar).
        const kbBlocked = u.kbImmune || this.carapace[i] > 0 || this.planted[i] === 1;
        if (reg.kbX[s] !== 0 || reg.kbZ[s] !== 0) {
            if (!kbBlocked) {
                this.kbvX[i] += reg.kbX[s] * KB_RATE;
                this.kbvZ[i] += reg.kbZ[s] * KB_RATE;
            }
            reg.kbX[s] = 0;
            reg.kbZ[s] = 0;
        }
        if (kbBlocked && lifted) reg.lifted[s] = 0;   // fling immunity
        if (this.kbvX[i] !== 0 || this.kbvZ[i] !== 0) {
            this.x[i] += this.kbvX[i] * dt;
            this.z[i] += this.kbvZ[i] * dt;
            const damp = Math.exp(-KB_RATE * dt);
            this.kbvX[i] *= damp;
            this.kbvZ[i] *= damp;
            if (Math.abs(this.kbvX[i]) < 0.01) this.kbvX[i] = 0;
            if (Math.abs(this.kbvZ[i]) < 0.01) this.kbvZ[i] = 0;
        }

        const dx = p.x - this.x[i];
        const dz = p.z - this.z[i];
        const dist = Math.sqrt(dx * dx + dz * dz);
        const ux = dist > 1e-4 ? dx / dist : 0;
        const uz = dist > 1e-4 ? dz / dist : 1;

        // ---- timers ----------------------------------------------------------
        // Runs on below zero: how long an attack has been ready and unused is what
        // breaks a stalemate (the poke, the heave, an assassin's patience).
        this.cd[i] -= dt;
        if (this.blinkCd[i] > 0) this.blinkCd[i] -= dt;
        if (this.lobCd[i] > 0) this.lobCd[i] -= dt;
        if (this.hitT[i] > 0) this.hitT[i] -= dt;
        if (this.flinchT[i] > 0) this.flinchT[i] -= dt;
        if (this.revealT[i] > 0) {
            this.revealT[i] -= dt;
            if (this.revealT[i] <= 0 && u.cloak) this.cloaked[i] = 1;
        }
        // Never cloaks while Chilled (blizzardAssassin).
        if (u.noCloakWhenChilled && reg.chill[s] > 0) this.cloaked[i] = 0;
        if ((stunned || staggered) && this.squads.interrupt(i)) {
            // Knocked off its board mid-ride: down, and open.
            reg.stunUntil[s] = Math.max(reg.stunUntil[s], rt + RIDE_FALL_S);
            this.guards.open(i, RIDE_FALL_S, 1.4);
            if (this.spray) this._burstPlume(i);
        }
        const winding = this.state[i] === ST_WINDUP || this.state[i] === ST_FIRING;
        this.flash[i] = winding ? this.flash[i] : Math.max(0, this.flash[i] - 4 * dt);
        this.lunge[i] = Math.max(0, this.lunge[i] - 6 * dt);
        // A submerged body knocked out of its dive surfaces rather than staying
        // buried in a walking state.
        if (this.submerge[i] > 0 && this.state[i] !== ST_SUBMERGED &&
            this.state[i] !== ST_BURIED && this.state[i] !== ST_WINDUP) {
            this.submerge[i] = Math.max(0, this.submerge[i] - 3 * dt);
        }
        this.speedNow[i] = 0;

        // Lift (Great Vortex): airborne-disabled — hang at LIFT_H, brain off.
        if (lifted) {
            this._cancelAttack(i);
            const ground = this.terrain.heightAt(this.x[i], this.z[i]);
            const want = ground + LIFT_H;
            this.y[i] += (want - this.y[i]) * Math.min(1, 8 * dt);
            reg.move(id, this.x[i], this.y[i], this.z[i]);
            this._requestClip(i, CLIP_HIT, -1);
            this._drive(i);
            return;
        }

        // Stun interrupts everything (spikes are the stun key, §1.1). A stunned
        // submerged unit is ripped out (§2.1 "Mini-Vortex on the wake → out").
        if (stunned) {
            this._cancelAttack(i);
            if (this.submerge[i] > 0) this.submerge[i] = 0;
            if (this.state[i] === ST_SUBMERGED || this.state[i] === ST_BURIED ||
                this.state[i] === ST_ALARM) {
                this.state[i] = ST_COMBAT;
            }
            if (u.cloak) { this.cloaked[i] = 0; this.revealT[i] = REVEAL_S; }
        }
        // Stagger cancels windups — hyper-armor and constructs excepted (§3.4).
        if (staggered && (this.state[i] === ST_WINDUP || this.state[i] === ST_ALARM) &&
            !u.hyperArmor && flinches) {
            this._cancelAttack(i);
            this.cd[i] = CANCEL_CD_S;
        }

        // ---- a captain: its own machine, in the middle of everybody else ----
        if (this.scripted[i] === 2) {
            const up = this.captains.drive(i, u, dist, ux, uz, sm, dt);
            this._keepOut(i, u);
            this.y[i] = this.terrain.heightAt(this.x[i], this.z[i]) + up;
            reg.move(id, this.x[i], this.y[i], this.z[i]);
            this._drive(i);
            return;
        }

        // ---- a scripted boss: the fight owns movement, facing and attacks ----
        if (this.scripted[i] === 1 && this.fight !== null) {
            this.fight.drive(i, u, dist, ux, uz, sm, dt);
            this._keepOut(i, u);
            this.y[i] = this.terrain.heightAt(this.x[i], this.z[i]) + this.fight.hop;
            reg.move(id, this.x[i], this.y[i], this.z[i]);
            this._drive(i);
            return;
        }

        // ---- a staged scene has the rider: nobody walks into the picture -----
        if (this.truce && u.tier !== TIER.BOSS && this.state[i] !== ST_RETURN &&
            this.state[i] !== ST_IDLE && this.state[i] !== ST_BURIED) {
            this._releaseTokens(i);
            this.hitsLeft[i] = 0;
            this.flash[i] = 0;
            this.state[i] = ST_RETURN;
            this.submerge[i] = 0;
        }

        // ---- leash / post (§4.3, §3.5) ---------------------------------------
        const hdx = this.x[i] - this.homeX[i];
        const hdz = this.z[i] - this.homeZ[i];
        const homeDist = Math.sqrt(hdx * hdx + hdz * hdz);
        const own = this.ground[i] > 0;
        const tether = own ? this.ground[i] : u.post > 0 ? u.post : u.leash;
        if (this.state[i] !== ST_RETURN && this.state[i] !== ST_IDLE &&
            this.state[i] !== ST_BURIED && u.tier !== TIER.BOSS) {
            if (homeDist > tether) {
                // A post-holder returns the instant it oversteps; an ambient
                // leash allows 6 s outside before it gives up (§4.3).
                this.leashT[i] += u.post > 0 && !own ? LEASH_EXIT_S : dt;
                if (this.leashT[i] >= LEASH_EXIT_S) {
                    this._releaseTokens(i);
                    this.hitsLeft[i] = 0;
                    this.flash[i] = 0;
                    this.state[i] = ST_RETURN;
                    this.submerge[i] = 0;
                }
            } else {
                this.leashT[i] = 0;
            }
        }

        switch (this.state[i]) {
            case ST_IDLE:
                this._requestClip(i, this.squads.march(i, u, dt) ? u.walkClip : CLIP_IDLE, -1);
                if (!this.truce && !this.squads.blind(i, dist) && this._perceives(i, u, dist, ux, uz, 1)) {
                    // §4.1 Idle → Alert → Combat, never Idle → Combat.
                    this.state[i] = ST_ALERTED;
                    this.stateT[i] = ALERT_STAGGER_MIN + rngNext(this.rng, i) * ALERT_STAGGER_RAND;
                    this._propagate(i);
                }
                break;

            case ST_BURIED:
                // Buried ambush: the tell is persistent, the rise is at the
                // stated trigger radius.
                this.submerge[i] = 1;
                this.squads.march(i, u, dt);
                this._requestClip(i, CLIP_IDLE, -1);
                this.sprayT[i] -= dt;
                if (this.spray && this.sprayT[i] <= 0 && dist < 40) {
                    // A pack under the surface shows as a row of puffs from afar;
                    // a lone ambusher only trickles once you are near it.
                    const pk = this.squads.of[i] >= 0;
                    this.sprayT[i] = pk ? 0.12 : 0.25;
                    if (pk || dist < 15) this.spray.emit(this.x[i], this.y[i] + 0.1, this.z[i],
                        0, pk ? 2.6 : 0.9, 0, pk ? 0.24 : 0.07, pk ? 0.8 : 0.5, 0, pk ? 2.4 : 5.2);
                }
                if (dist <= u.buriedM && !this.truce) {
                    this.state[i] = ST_ALERTED;
                    this.stateT[i] = ALERT_STAGGER_MIN + rngNext(this.rng, i) * ALERT_STAGGER_RAND;
                    this._propagate(i);
                }
                break;

            case ST_ALERTED: {
                // §4.1 "moves to investigate last stimulus, senses widened".
                this.submerge[i] = Math.max(0, this.submerge[i] - dt / 0.4);
                this._face(i, ux, uz, dt);
                this._requestClip(i, u.walkClip, -1);
                if (dist > u.reach + 1) {
                    this._move(i, ux, uz, u.speed * sm * 0.5, dt);
                }
                this.stateT[i] -= dt;
                if (this.stateT[i] <= 0) this.state[i] = ST_COMBAT;
                break;
            }

            case ST_RETURN: {
                // Sprint home at 1.5×; full heal on arrival (§4.3).
                const hd = homeDist > 1e-4 ? homeDist : 1e-4;
                const spd = u.speed * RETURN_SPEED_MULT * sm;
                this._face(i, -hdx / hd, -hdz / hd, dt);
                this._move(i, -hdx / hd, -hdz / hd, spd, dt);
                this._requestClip(i, CLIP_RUN, -1);
                if (homeDist < 1) {
                    reg.hp[s] = reg.hpMax[s];
                    reg.poise[s] = reg.poiseMax[s];
                    this.carapace[i] = u.carapace
                        ? u.carapaceHp * Math.pow(1.10, this.level[i] - 10) : 0;
                    this.leashT[i] = 0;
                    this.blinkUsed[i] = 0;
                    this.state[i] = u.buriedM > 0 ? ST_BURIED : ST_IDLE;
                    if (u.cloak) this.cloaked[i] = 1;
                }
                break;
            }

            case ST_COMBAT:
                this._combat(i, u, dist, ux, uz, sm, staggered, stunned, dt);
                break;

            case ST_ALARM:
                // §3.5 — 3 s horn/beacon with a cancel window. Kill or
                // Spike-stun during it cancels (both handled above).
                this._face(i, ux, uz, dt);
                this._requestClip(i, this._alarmClip(u), 1 - this.stateT[i] / ALARM_S);
                {
                    // Telegraph cue at the same threshold the visual flash
                    // reads as "committed" — once per climb, on the crossing.
                    const f0 = this.flash[i];
                    this.flash[i] = Math.min(1, this.flash[i] + dt / ALARM_S);
                    if (f0 < 0.6 && this.flash[i] >= 0.6) {
                        sfx.trigger("enemy_windup", this.x[i], this.y[i] + 1, this.z[i]);
                    }
                }
                this.stateT[i] -= dt;
                if (this.stateT[i] <= 0) {
                    this._broadcast(i, u.alarmM);
                    this.squads.callDone(i);
                    this.flash[i] = 0;
                    this.cd[i] = u.cd * this._pause;
                    this.state[i] = ST_COMBAT;
                }
                break;

            case ST_GUARD:
                // Planted bulwark: KB/fling immune, does not move, swings only
                // when the player walks into reach.
                this.planted[i] = 1;
                this._faceIn(i, u, ux, uz, dt);
                this._requestClip(i, this._guardClip(u), -1);
                if (dist > u.reach + MELEE_PAD + 2 || !this.planted[i]) {
                    this.planted[i] = 0;
                    this.state[i] = ST_COMBAT;
                } else if (this.cd[i] <= 0 && !staggered) {
                    this._tryAttack(i, u, dist, true);
                }
                break;

            case ST_WINDUP: {
                const a = this.atk[i];
                // A thrown chain goes where its mark lies.
                if (a < 0 || u.aKind[a] !== K_CHANNEL) this._face(i, ux, uz, dt);
                const tele = a >= 0 ? u.aTele[a] : 0.5;
                {
                    // The windup cue (subtle — a tell, not an alarm): fires
                    // once as the telegraph flash crosses 0.6, the same
                    // brightness the fxTelegraph ring keys its urgency on.
                    const f0 = this.flash[i];
                    this.flash[i] = Math.min(1, this.flash[i] + dt / Math.max(0.05, tele));
                    if (f0 < 0.6 && this.flash[i] >= 0.6) {
                        sfx.trigger("enemy_windup", this.x[i], this.y[i] + 1, this.z[i]);
                    }
                }
                this.atkT[i] += dt;
                this._requestClip(i, a >= 0 ? u.aClip[a] : CLIP_IDLE,
                    this.atkDur[i] > 0 ? this.atkT[i] / this.atkDur[i] : 0);
                // The eruption tell (§3.2 rule 3): a diving body half-surfaces
                // through its windup so the brightening core is visible.
                if (this.submerge[i] > 0.4) {
                    this.submerge[i] = Math.max(0.4, this.submerge[i] - 1.5 * dt);
                    this.sprayT[i] -= dt;
                    if (this.spray && this.sprayT[i] <= 0) {
                        this.sprayT[i] = 0.05;
                        this.spray.emit(this.x[i], this.y[i] + 0.2, this.z[i],
                            0, 2.4, 0, 0.14, 0.5, 0, 5.2);
                    }
                }
                if (!stunned && a >= 0 && u.aKind[a] === K_MELEE && !u.holdGround &&
                    this.planted[i] === 0 && this.flash[i] < STEP_IN_UNTIL &&
                    dist > u.reach * 0.7) {
                    this._move(i, ux, uz, u.speed * sm, dt);
                }
                if (!stunned) {
                    this.stateT[i] -= dt;
                    if (this.stateT[i] <= 0) this._beginStrike(i, u, dist, ux, uz);
                }
                break;
            }

            case ST_STRIKE: {
                // Active frames. `hits` applications spaced by the player's
                // i-frame window, so a "4x3 rake" pays all three.
                if (this.leapT[i] > 0) {
                    const h = Math.min(dt, this.leapT[i]);
                    this.x[i] += this.leapVX[i] * h;
                    this.z[i] += this.leapVZ[i] * h;
                    this.leapT[i] -= dt;
                }
                this._face(i, ux, uz, dt * 0.4);
                this.atkT[i] += dt;
                this._requestClip(i, u.aClip[this.atk[i]],
                    this.atkDur[i] > 0 ? this.atkT[i] / this.atkDur[i] : 0);
                this.hitT2[i] -= dt;
                if (this.hitT2[i] <= 0 && this.hitsLeft[i] > 0) {
                    this._applyHit(i, u, this.atk[i], dist, ux, uz);
                    this.hitsLeft[i]--;
                    this.hitT2[i] = PLAYER_IFRAME_S;
                }
                this.stateT[i] -= dt;
                if (this.stateT[i] <= 0 && this.hitsLeft[i] === 0) {
                    this.state[i] = ST_RECOVER;
                    this.stateT[i] = TOKEN_RECOVER_S;   // §4.2 hold-through-recovery
                    if (u.winded && u.aKind[this.atk[i]] === K_GAP && this.landed[i] === 0) {
                        this.stateT[i] = this.guards.winded(i);
                    }
                }
                break;
            }

            case ST_FIRING:
                this._face(i, ux, uz, dt);
                this.atkT[i] += dt;
                this._requestClip(i, u.aClip[this.atk[i]],
                    this.atkDur[i] > 0 ? this.atkT[i] / this.atkDur[i] : 0);
                this.hitT2[i] -= dt;
                if (stunned || (staggered && !u.hyperArmor)) {
                    this._cancelAttack(i);
                    this.cd[i] = CANCEL_CD_S;
                    break;
                }
                if (this.hitT2[i] <= 0 && this.hitsLeft[i] > 0) {
                    this._fireBolt(i, u, this.atk[i]);
                    this.hitsLeft[i]--;
                    this.hitT2[i] = VOLLEY_GAP_S;
                }
                if (this.hitsLeft[i] === 0) {
                    this.flash[i] = 0;
                    this.state[i] = ST_RECOVER;
                    this.stateT[i] = TOKEN_RECOVER_S;
                }
                break;

            case ST_RECOVER:
                this.atkT[i] += dt;
                this._requestClip(i, this.atk[i] >= 0 ? u.aClip[this.atk[i]] : CLIP_IDLE,
                    this.atkDur[i] > 0 ? Math.min(1, this.atkT[i] / this.atkDur[i]) : 1);
                this.stateT[i] -= dt;
                if (this.stateT[i] <= 0) {
                    const wasStealth = this.cloaked[i] === 0 && u.cloak;
                    this._releaseTokens(i);
                    this.cd[i] = u.cd * this._pause;
                    this.atk[i] = -1;
                    if (wasStealth || u.role === R_STALKER || u.role === R_ASSASSIN) {
                        // §3.2 rules 2 + 4 — free the stealth slot after 2 s and
                        // re-stalk after a 6–10 s cadence from ≥20 m out.
                        this._stealthFreeAt = this._time + STEALTH_LOCK_S;
                        this.openerCd[i] = OPENER_MIN_S + rngNext(this.rng, i) * OPENER_RAND_S;
                        this.state[i] = ST_RETREAT;
                    } else if (u.role === R_RAIDER && u.burst > u.speed && this.squads.of[i] < 0) {
                        // §3.6 — raiders disengage after the trade, then come
                        // back in on the burst line.
                        this.openerCd[i] = OPENER_MIN_S * 0.5;
                        this.state[i] = ST_RETREAT;
                    } else {
                        this.state[i] = ST_COMBAT;
                    }
                }
                break;

            case ST_LOB:
                this._lobbing(i, u, stunned || (staggered && !u.hyperArmor && flinches), ux, uz, dt);
                break;

            case ST_SUBMERGED:
                if (!this.squads.under(i, u, dist, sm, dt)) this._submergedPursuit(i, u, dist, ux, uz, sm, dt);
                break;

            case ST_RETREAT: {
                this.openerCd[i] -= dt;
                this._requestClip(i, CLIP_RUN, -1);
                const back = u.burst > u.speed && !u.burstSubmerged ? u.burst : u.speed;
                if (dist < DISENGAGE_M) {
                    this._face(i, -ux, -uz, dt);
                    this._move(i, -ux, -uz, back * sm, dt);
                } else if (this.openerCd[i] <= 0) {
                    if (u.cloak && this.revealT[i] <= 0) this.cloaked[i] = 1;
                    this.state[i] = ST_COMBAT;
                }
                break;
            }
        }

        // ---- ground snap + registry sync + body ------------------------------
        this._keepOut(i, u);
        this.y[i] = this.terrain.heightAt(this.x[i], this.z[i]);
        if (this.hopT[i] > 0) {
            this.hopT[i] -= dt;
            this.y[i] += 0.55 * Math.sin(Math.PI * Math.max(0, this.hopT[i]) / HOP_S);
        }
        if (this.leapT[i] > 0 && this.leapH[i] > 0) {
            this.y[i] += this.leapH[i] * Math.sin(Math.PI * this.leapT[i] / this.leapDur[i]);
        }
        reg.move(id, this.x[i], this.y[i], this.z[i]);
        this._drive(i);
    }

    /** Stone is stone for them too, unless they are under it. */
    _keepOut(i, u) {
        if (this.solids === null || this.submerge[i] > 0.5) return;
        const q = this._at;
        q.x = this.x[i]; q.y = this.y[i]; q.z = this.z[i];
        if (this.solids.push(q, null, u.radius)) { this.x[i] = q.x; this.z[i] = q.z; }
    }

    /** Where the player will be in `t` seconds, at most `cap` metres on, into
     *  `_px`/`_pz`. The one lead every chase, leap, bolt and heave uses. */
    _ahead(t, cap) {
        const c = this.controller;
        let lx = c.velocity.x * t, lz = c.velocity.z * t;
        const l = Math.sqrt(lx * lx + lz * lz);
        if (l > cap) { lx *= cap / l; lz *= cap / l; }
        this._px = c.position.x + lx;
        this._pz = c.position.z + lz;
    }

    /** Run to cut the player off instead of to where they were. */
    _chase(i, dist, ux, uz, spd, dt) {
        if (this.controller.speed > COMMIT_SPEED_MS && dist > 5) {
            this._ahead(Math.min(CHASE_LEAD_S, dist / (spd + this.controller.speed)), LOB_LEAD_M);
            const dx = this._px - this.x[i], dz = this._pz - this.z[i];
            const d = Math.sqrt(dx * dx + dz * dz);
            if (d > 0.5) { ux = dx / d; uz = dz / d; }
        }
        this._move(i, ux, uz, spd, dt);
    }

    /**
     * Heave at a rider's line, or at someone on foot who keeps out of reach. Only
     * outside a boss fight, one at a time for the whole field. The mark goes
     * down first, exactly where the stone will land: hold the line and it hits,
     * carve and it does not.
     * @returns {boolean} true if it started
     */
    _tryLob(i, u, dist) {
        if (u.lobClip < 0 || this.hazards === null || this.props === null) return false;
        if (this.lobCd[i] > 0 || this._time < this._lobAt) return false;
        const riding = this.controller.speed > COMMIT_SPEED_MS;
        if (!riding && this.cd[i] > -LOB_KITED_S && this.stillT < STILL_S) return false;
        if (dist < (riding ? LOB_MIN_M : LOB_FOOT_MIN_M) || dist > LOB_MAX_M || this._rangedFree <= 0) return false;
        if (this.fight !== null && this.fight.on) return false;
        if (!this._clear(i, u)) return false;
        this._ahead(LOB_WIND_S + LOB_FLY_S, LOB_LEAD_M);
        const h = this.hazards.addDisc(this._px, this._pz, LOB_R, LOB_WIND_S + LOB_FLY_S,
            u.lobDmg * this.dmgScale[i], u.realmIx);
        if (h < 0) return false;
        if (this.token[i] !== 0) this._releaseTokens(i);
        this._takeRanged(i);
        this.lobHaz[i] = h;
        this.lobGen[i] = this.hazards.gen[h];
        this.lobX[i] = this._px; this.lobZ[i] = this._pz;
        this._lobAt = this._time + (this.awake >= CROWD_N ? LOB_CROWD_S : LOB_GATE_S);
        this.state[i] = ST_LOB;
        this.stateT[i] = 0;
        this.flash[i] = 0;
        return true;
    }

    /** The wind-up, the release and the follow-through of a heave. */
    _lobbing(i, u, cut, ux, uz, dt) {
        this._face(i, ux, uz, dt);
        if (cut && this.lobHaz[i] >= 0) {          // stopped before the release
            this._cancelAttack(i);
            this.cd[i] = CANCEL_CD_S;
            return;
        }
        const t0 = this.stateT[i];
        const t = this.stateT[i] = t0 + dt;
        this._requestClip(i, u.lobClip, Math.min(1, t / (LOB_WIND_S * 1.9)));
        if (t < LOB_WIND_S) {
            this.flash[i] = t / LOB_WIND_S;
            if (t0 === 0) sfx.trigger("enemy_windup", this.x[i], this.y[i] + 1, this.z[i]);
            return;
        }
        if (this.lobHaz[i] >= 0) {
            this.lobHaz[i] = -1;                   // out of the hand: it lands
            this.props.throwTo(u.lobKind, this.x[i], this.y[i] + u.height * 0.9, this.z[i],
                this.lobX[i], this.lobZ[i], LOB_FLY_S + LOB_WIND_S - t, 5, u.lobScale);
        }
        if (t >= LOB_WIND_S * 1.9) {
            this._releaseTokens(i);
            this.lobCd[i] = LOB_CD_S;
            this.cd[i] = Math.max(this.cd[i], 0.4);
            this.state[i] = ST_COMBAT;
        }
    }

    /**
     * Combat-state locomotion + attack initiation. One branch per animRole —
     * the fifteen briefs of COMBAT_DESIGN §3.1–§3.6 made executable.
     * @param {number} i @param {object} u unit record @param {number} dist
     * @param {number} ux @param {number} uz toward the player, unit
     * @param {number} sm registry speed multiplier
     * @param {boolean} staggered @param {boolean} stunned @param {number} dt
     */
    _combat(i, u, dist, ux, uz, sm, staggered, stunned, dt) {
        this._faceIn(i, u, ux, uz, dt);
        if (stunned) { this._requestClip(i, CLIP_HIT, -1); return; }
        if (this.hitT[i] > 0 && !u.construct) this._requestClip(i, CLIP_HIT, -1);

        // Speed after the carapace bonus (§2.1 "Shatter → +25% speed").
        let spd = u.speed * sm * (staggered ? 0.15 : 1) * this.squads.pace(i);
        if (u.carapace && this.carapace[i] <= 0) spd *= u.carapaceSpeedMult;
        if (u.cores > 0 && this.coresBroken[i] >= 2) spd *= 0.6;   // on one good leg
        if (!staggered) this._hopAside(i, u, dist, ux, uz, dt);
        if (!staggered && !this.squads.busy(i) && this._tryLob(i, u, dist)) return;
        if (this.squads.order(i, u, dist, ux, uz, spd, staggered, dt)) return;
        if (u.chain && !staggered && this.cd[i] <= 0 && this._tryChain(i, u, dist, ux, uz)) return;

        switch (u.role) {
            case R_MAGE:
            case R_CULTIST:
                this._casterCombat(i, u, dist, ux, uz, spd, staggered, dt);
                return;

            case R_STALKER:
                this._ambusherCombat(i, u, dist, ux, uz, spd, staggered, dt, true);
                return;

            case R_ASSASSIN:
                this._ambusherCombat(i, u, dist, ux, uz, spd, staggered, dt, false);
                return;

            case R_SENTINEL:
            case R_WARDEN:
                // §3.5 — they guard, they do not roam. The alarm goes up once
                // per engagement, then they fight from the post.
                if (u.alarmM > 0 && this.cd[i] <= 0 && this.openerCd[i] <= 0 && !this.squads.calls(i)) {
                    this.openerCd[i] = 1e9;   // one alarm per engagement
                    this.state[i] = ST_ALARM;
                    this.stateT[i] = ALARM_S;
                    this.flash[i] = 0;
                    return;
                }
                this._closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt);
                return;

            case R_KNIGHT:
                // §3.4 armour grammar — a plantable guard plants at its post
                // rather than chasing, which is what makes the bulwark matter.
                if (u.plantable && dist <= u.reach + MELEE_PAD + 2) {
                    this.state[i] = ST_GUARD;
                    return;
                }
                this._closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt);
                return;

            case R_MUMMY:
                // "Never chases — it holds ground and taxes hesitation."
                if (u.holdGround) {
                    const hx = this.x[i] - this.homeX[i], hz = this.z[i] - this.homeZ[i];
                    const hold = u.reach + 2;
                    if (hx * hx + hz * hz > hold * hold) {
                        const hd = Math.sqrt(hx * hx + hz * hz) || 1;
                        this._move(i, -hx / hd, -hz / hd, spd, dt);
                        this._requestClip(i, u.walkClip, -1);
                        return;
                    }
                    if (dist > u.reach + MELEE_PAD) {
                        // In range of nothing: poke, or wait.
                        this._requestClip(i, CLIP_IDLE, -1);
                        if (this.cd[i] <= 0) this._tryAttack(i, u, dist, false);
                        return;
                    }
                }
                this._closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt);
                return;

            case R_BANDIT:
                this._flankCombat(i, u, dist, ux, uz, spd, staggered, dt);
                return;

            case R_BOSS:
            case R_GUARDIAN:
                // §4.2 — bosses hold a permanent virtual token; adds contend
                // for the rest. They never orbit and never disengage.
                this._requestClip(i, dist > u.reach + MELEE_PAD ? u.walkClip : CLIP_IDLE, -1);
                if (dist > u.reach + MELEE_PAD) this._move(i, ux, uz, spd, dt);
                if (this.cd[i] <= 0 && !staggered) this._tryAttack(i, u, dist, true);
                return;

            case R_GOLEM:
            case R_BRUTE:
            case R_SWARM:
            case R_RAIDER:
            default:
                this._closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt);
                return;
        }
    }

    /**
     * The shared melee shape: token-holders close and swing, non-holders orbit
     * at 4–8 m (§3.1) or hold at reach; the 2 m proximity override lets anyone
     * swing token-free (§4.2). Also runs the imp/mummy ranged poke, which is
     * an anti-stalemate plumbing rule, not a spec rule.
     */
    _closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt) {
        const reach = u.reach + MELEE_PAD;
        const close = dist <= TOKEN_FREE_M;                 // §4.2 override

        if (this.token[i] === 1 || close) {
            if (dist > reach * 0.85) {
                this._requestClip(i, spd > u.speed * 0.7 ? CLIP_RUN : u.walkClip, -1);
                this._chase(i, dist, ux, uz, spd, dt);
                // A gap-closer fires from its stated gapCloserM, not from reach.
                if (this.cd[i] <= 0 && !staggered && u.gap > 0) {
                    this._tryAttack(i, u, dist, true);
                }
            } else if (!staggered || u.hyperArmor) {
                this._requestClip(i, CLIP_IDLE, -1);
                // Standing at reach between swings: separation still applies,
                // clamped to the stand band [0.5×reach, 0.8×reach] so this
                // branch keeps full authority over the radial axis — a pack
                // that all earned the §4.2 proximity override fans into a
                // ring instead of nesting into one capsule.
                const pt = this.pathing;
                const mag = pt.standDrift(this, i, ux, uz, dist,
                    reach * 0.72, reach * 0.8);
                if (mag > 0) {
                    const ds = spd * 0.8 * Math.min(1, mag);
                    this.x[i] += pt.outX * ds * dt;
                    this.z[i] += pt.outZ * ds * dt;
                    // The drift may never EXIT the stand band: one 60 Hz
                    // step at imp speed (~0.08 m) can cross the 0.8→0.85
                    // reach hysteresis and re-trigger the walk-in branch,
                    // so the radial overshoot is clamped back to the band
                    // top. The band belongs to THIS branch — pathing only
                    // offers a direction.
                    const cp = this.controller.position;
                    const ddx = this.x[i] - cp.x, ddz = this.z[i] - cp.z;
                    const dd = Math.sqrt(ddx * ddx + ddz * ddz);
                    const top = reach * 0.8;
                    if (dd > top) {
                        this.x[i] = cp.x + ddx / dd * top;
                        this.z[i] = cp.z + ddz / dd * top;
                    }
                    this.speedNow[i] = ds;
                }
                if (this.cd[i] <= 0) this._tryAttack(i, u, dist, true);
            }
            return;
        }
        if (this._meleeFree > 0 && this.cd[i] <= 0 && !staggered) {
            this._takeMelee(i);
            return;
        }
        // Tokenless: keep the pressure on. Poke with the row's own ranged
        // attack if it has one and the stalemate has lasted POKE_AFTER_S.
        if (this.cd[i] <= -POKE_AFTER_S && dist <= POKE_MAX_M && !staggered) {
            if (this._tryAttack(i, u, dist, false)) return;
        }
        if (u.orbit) {
            this._requestClip(i, u.walkClip, -1);
            this._orbit(i, dist, ux, uz, spd, dt);
        } else {
            this._requestClip(i, CLIP_IDLE, -1);
        }
    }

    /**
     * §3.3 casters: standoff band 10–15 m, reposition-strafe every 2–4 s,
     * poke → zone → escape tool on pressure, panic melee only when cornered.
     * Escape tools do not fire while stunned (handled by the caller).
     */
    _casterCombat(i, u, dist, ux, uz, spd, staggered, dt) {
        const c = this.controller;

        // Escape tool: aimed at for >1 s, or approached inside its proximity.
        if (u.blinkM > 0) {
            const adx = this.x[i] - c.position.x;
            const ady = this.y[i] + u.height * 0.6 - (c.position.y + 1.5);
            const adz = this.z[i] - c.position.z;
            const ad = Math.sqrt(adx * adx + ady * ady + adz * adz);
            const aimDot = ad > 1e-4
                ? (adx * c.castAimX + ady * c.castAimY + adz * c.castAimZ) / ad : 0;
            if (aimDot > 0.996 && dist < u.perception) this.aimedT[i] += dt;
            else this.aimedT[i] = 0;

            if (this.blinkCd[i] <= 0 && this.blinkUsed[i] < u.blinkMax &&
                (dist < u.blinkProxM || this.aimedT[i] > u.blinkAimS)) {
                this._blink(i, u, ux, uz);
                return;
            }
        }

        // Standoff band, reposition-strafe between casts (§3.3).
        this.strafeT[i] -= dt;
        if (this.strafeT[i] <= 0) {
            this.strafeDir[i] = /** @type {1|-1} */ (-this.strafeDir[i]);
            this.strafeT[i] = STRAFE_MIN_S + rngNext(this.rng, i) * STRAFE_RAND_S;
        }
        if (this.squads.cover(i)) {
            // Somebody to stand behind: stay there, wherever the player goes.
            const cx = this.squads.px - this.x[i], cz = this.squads.pz - this.z[i];
            const cl = Math.sqrt(cx * cx + cz * cz);
            this._requestClip(i, u.walkClip, -1);
            if (cl > 1.5) this._move(i, cx / cl, cz / cl, cl > 4 ? spd * 1.15 : spd * 0.7, dt);
        } else if (dist < STANDOFF_NEAR) {
            this._requestClip(i, u.walkClip, -1);
            this._move(i, -ux, -uz, spd, dt);
        } else if (dist > STANDOFF_FAR) {
            this._requestClip(i, spd > u.speed * 0.7 ? CLIP_RUN : u.walkClip, -1);
            this._move(i, ux, uz, spd, dt);
        } else {
            this._requestClip(i, u.walkClip, -1);
            this._move(i, -uz * this.strafeDir[i], ux * this.strafeDir[i], spd * 0.8, dt);
        }

        if (this.cd[i] <= 0 && dist <= u.engage && !staggered) {
            this._tryAttack(i, u, dist, true);
        } else if (dist <= u.reach + MELEE_PAD && this.cd[i] <= 0 && !staggered) {
            this._tryAttack(i, u, dist, true);   // panic melee when cornered
        } else {
            this._requestClip(i, CLIP_IDLE, this.clipPhase[i] < 0 ? -1 : this.clipPhase[i]);
        }
    }

    /**
     * §3.2 ambushers and assassins. `submerges` = the pursuer sub-role (rule 7,
     * the stalker's 13 m/s dive); assassins instead circle cloaked.
     * Rule 1 commit windows, rule 2 one striker at a time, rule 4 cadence.
     */
    _ambusherCombat(i, u, dist, ux, uz, spd, staggered, dt, submerges) {
        // Cadence gate — stalk the band while the opener recharges (rule 4).
        if (this.openerCd[i] > 0) {
            this.openerCd[i] -= dt;
            this._requestClip(i, this.cloaked[i] ? this._stealthClip(u) : u.walkClip, -1);
            if (dist < STANDOFF_NEAR) this._move(i, -ux, -uz, spd, dt);
            else if (dist > STANDOFF_FAR) this._move(i, ux, uz, spd, dt);
            else this._move(i, -uz * this.strafeDir[i], ux * this.strafeDir[i], spd * 0.8, dt);
            return;
        }

        // Rule 1 — commit-window targeting. Openers never fire while the
        // player is idle and watching.
        const c = this.controller;
        const fx = Math.sin(c.facing), fz = -Math.cos(c.facing);
        const toE = dist > 1e-4 ? (-ux * fx - uz * fz) : 1;   // player→enemy · facing
        // Patience runs out: someone locked on to it can stare it down for a
        // while, not for the whole fight.
        const committed = c.speed > COMMIT_SPEED_MS || toE < COMMIT_FACING_COS ||
            this.registry.casting ||
            this.cd[i] < -PATIENCE_S;
        // Rule 2 — one stealth striker at a time.
        const slotFree = this._time >= this._stealthFreeAt;

        if (submerges && u.burstSubmerged && dist > u.engage) {
            if (committed || dist > u.engage * 2) {
                this.state[i] = ST_SUBMERGED;
                return;
            }
        }

        if (dist <= u.engage && this._meleeFree > 0 && !staggered &&
            this.cd[i] <= 0 && slotFree && (committed || dist <= u.reach + MELEE_PAD)) {
            // Commit the stealth slot and the token ONLY if an attack actually
            // started. The old order burned both first — and a whiff (every
            // range band closed at this exact dist) locked `_stealthFreeAt` at
            // +1e9 with no attack to ever release it, killing the whole
            // stalker/assassin role for the rest of the session (qa_enemy_aaa
            // 2026-08-10: divers reached 0 m and never struck).
            if (this._tryAttack(i, u, dist, true)) {
                this._stealthFreeAt = this._time + 1e9;   // held until this one recovers
                if (this.token[i] !== 2) this._takeMelee(i);
                return;
            }
            // Refused (out of every band): close in. Standing here is how it
            // used to freeze at its trigger range and never strike.
            this._requestClip(i, this.cloaked[i] ? this._stealthClip(u) : u.walkClip, -1);
            this._chase(i, dist, ux, uz, spd, dt);
            return;
        }

        // Not opening: circle at the burst line, cloaked if it can be.
        this._requestClip(i, this.cloaked[i] ? this._stealthClip(u) : u.walkClip, -1);
        // Ready: inside its own trigger range, or it circles there for ever.
        const ring = Math.min(u.engage, STANDOFF_FAR) - 1.6;
        if (dist > ring + 1) this._move(i, ux, uz, spd, dt);
        else if (dist < ring - 1) this._move(i, -ux, -uz, spd, dt);
        else this._move(i, -uz * this.strafeDir[i], ux * this.strafeDir[i], spd * 0.9, dt);
        this.strafeT[i] -= dt;
        if (this.strafeT[i] <= 0) {
            this.strafeDir[i] = /** @type {1|-1} */ (-this.strafeDir[i]);
            this.strafeT[i] = STRAFE_MIN_S + rngNext(this.rng, i) * STRAFE_RAND_S;
        }
    }

    /**
     * §3.6 bandit doctrine: circle into the player's REAR hemisphere before
     * committing — the flank rush pays `flankBonus` only from off-camera.
     */
    _flankCombat(i, u, dist, ux, uz, spd, staggered, dt) {
        const c = this.controller;
        const fx = Math.sin(c.facing), fz = -Math.cos(c.facing);
        const behind = (-ux * fx - uz * fz) < 0;      // enemy is behind the player
        const reach = u.reach + MELEE_PAD;

        if (behind || dist <= TOKEN_FREE_M) {
            this._closeAndSwing(i, u, dist, ux, uz, spd, staggered, dt);
            return;
        }
        // In front: arc around at the orbit band rather than walking into the
        // player's face, and throw grit while doing it.
        this._requestClip(i, u.walkClip, -1);
        this._orbit(i, dist, ux, uz, spd, dt);
        if (this.cd[i] <= 0 && !staggered && dist <= POKE_MAX_M) {
            this._tryAttack(i, u, dist, false);
        }
        if (dist <= reach && this.cd[i] <= 0 && !staggered) {
            this._tryAttack(i, u, dist, true);
        }
    }

    /** Submerged pursuit: dive speed, wake tell, erupt at the trigger range. */
    _submergedPursuit(i, u, dist, ux, uz, sm, dt) {
        this.submerge[i] = Math.min(1, this.submerge[i] + dt / 0.4);
        this._face(i, ux, uz, dt);
        this._requestClip(i, this._stealthClip(u), -1);
        this._chase(i, dist, ux, uz, u.burst * sm, dt);

        // The wake-ripple tell (§3.2 rule 3).
        this.sprayT[i] -= dt;
        if (this.spray && this.sprayT[i] <= 0) {
            this.sprayT[i] = 0.08;
            this.spray.emit(
                this.x[i], this.y[i] + 0.15, this.z[i],
                -ux * 0.8, 1.4, -uz * 0.8, 0.10, 0.5, 0, 5.2
            );
        }

        if (dist <= u.engage && this._meleeFree > 0 &&
            this._time >= this._stealthFreeAt) {
            // The eruption is a stealth opener and pays its token (rule 7) —
            // but only an attack that STARTED pays. A whiff here (the leap's
            // gap band can exclude the exact trigger distance) used to burn
            // the slot at +1e9 with nothing to release it; the diver then
            // circled under the player forever. Left un-burned, the gate
            // retries every frame as dist closes until the rake lands.
            if (this._tryAttack(i, u, dist, true)) {
                this._stealthFreeAt = this._time + 1e9;
                if (this.token[i] !== 2) this._takeMelee(i);
            }
        }
    }

    // ------------------------------------------------------------- attack core

    /**
     * Pick and start an attack among the usable entries whose range band
     * contains `dist`. Zero allocation.
     * @param {number} i @param {object} u @param {number} dist
     * @param {boolean} anyKind false = ranged pokes only (token-free)
     * @returns {boolean} true if an attack started
     */
    _tryAttack(i, u, dist, anyKind) {
        const reach = u.reach + MELEE_PAD;
        let pick = -1, seen = 0;
        for (let d = 0; d < u.nAtk; d++) {
            if (!u.aUsable[d]) continue;
            const kind = u.aKind[d];
            if (!anyKind && kind !== K_PROJ) continue;
            if (kind === K_PROJ) {
                // A projectile needs a ranged token unless it is a token-free
                // poke (§4.2 covers melee only, so a poke costs the token when
                // one is free and is skipped when none is).
                if (dist > (u.engage > 0 ? u.engage : POKE_MAX_M)) continue;
                if (dist < 2) continue;                 // never point-blank
                if (this.token[i] !== 2 && this._rangedFree <= 0) continue;
                if (!this._clear(i, u)) continue;
            } else if (kind === K_GAP) {
                if (u.gap <= 0 || dist <= reach * 0.6) continue;
                // In reach where they WILL be, not only where they are.
                this._ahead(u.aTele[d] + LEAP_MIN_S, LOB_LEAD_M);
                const ax = this._px - this.x[i], az = this._pz - this.z[i];
                if (ax * ax + az * az > u.gap * u.gap) continue;
            } else if (kind === K_RING) {
                if (dist > u.aRadius[d] + MELEE_PAD) continue;
            } else if (kind === K_CHANNEL) {
                if (u.chain || dist > (u.engage > 0 ? u.engage : reach)) continue;
            } else {                                     // K_MELEE
                if (dist > reach) continue;
            }
            // Any of the blows that fit, but not the one it threw last while it
            // has another: a creature with three attacks shows three.
            if (d === this.lastAtk[i]) { if (pick < 0) pick = d; continue; }
            seen++;
            if (seen === 1 || rngNext(this.rng, i) * seen < 1) pick = d;
        }
        if (pick < 0) return false;
        if (u.aKind[pick] === K_PROJ && this.token[i] !== 2) {
            if (this.token[i] === 1) this._releaseTokens(i);
            this._takeRanged(i);
        }
        this.lastAtk[i] = pick;
        this._startAttack(i, u, pick);
        return true;
    }

    /** Enter ST_WINDUP on damage index `d`. */
    _startAttack(i, u, d) {
        const tele = u.aTele[d];
        const hits = u.aHits[d] > 0 ? u.aHits[d] : 1;
        const active = u.aKind[d] === K_PROJ
            ? (hits - 1) * VOLLEY_GAP_S + STRIKE_ACTIVE_S
            : (hits - 1) * PLAYER_IFRAME_S + STRIKE_ACTIVE_S;
        this.atk[i] = d;
        this.atkT[i] = 0;
        this.atkDur[i] = tele + active + TOKEN_RECOVER_S;
        this.state[i] = ST_WINDUP;
        this.stateT[i] = tele;
        this.flash[i] = 0;
        this.hitsLeft[i] = hits;
        this.hitT2[i] = 0;
        this.landed[i] = 0;
        this._requestClip(i, u.aClip[d], 0);
    }

    /** The telegraph expired — go active. */
    _beginStrike(i, u, dist, ux, uz) {
        const d = this.atk[i];
        this.lunge[i] = 1;
        this.flash[i] = 0;
        this.submerge[i] = 0;

        if (u.aKind[d] === K_PROJ) {
            this.state[i] = ST_FIRING;
            this.hitT2[i] = 0;
            this.flash[i] = 1;
            return;
        }
        if (u.aKind[d] === K_GAP) {
            // A real leap, to where the player will be when it comes down. It is
            // committed on leaving the ground: turning after that beats it.
            this._ahead(Math.min(LEAP_MAX_S, Math.max(LEAP_MIN_S, dist / LEAP_MS)), LOB_LEAD_M);
            this._launch(i, u.gap, LEAP_MS, LEAP_MIN_S, LEAP_MAX_S, LEAP_H, 0.6);
            if (this.spray) this._burstPlume(i);
        } else if (u.aKind[d] === K_MELEE && !u.holdGround && this.planted[i] === 0 &&
                   dist > u.reach * 0.6) {
            this._ahead(STEP_S, 2);
            this._launch(i, STEP_M, 1e9, STEP_S, STEP_S, 0, u.reach * 0.6);
        } else if (u.aKind[d] === K_RING && this.spray) {
            this._burstPlume(i);
        }
        this.state[i] = ST_STRIKE;
        // The blow falls when the body arrives, not when it sets off.
        this.stateT[i] = this.leapT[i] + (this.hitsLeft[i] - 1) * PLAYER_IFRAME_S + STRIKE_ACTIVE_S;
        this.hitT2[i] = this.leapT[i];
    }

    /** Set slot i moving at (`_px`,`_pz`), stopping `short` of it. */
    _launch(i, max, ms, minS, maxS, h, short) {
        const dx = this._px - this.x[i], dz = this._pz - this.z[i];
        const d = Math.sqrt(dx * dx + dz * dz);
        const go = Math.min(d - short, max, LEAP_TOP_MS * maxS);
        if (go <= 0) return;
        const t = Math.min(maxS, Math.max(minS, go / ms));
        this.leapT[i] = this.leapDur[i] = t;
        this.leapVX[i] = dx / d * go / t;
        this.leapVZ[i] = dz / d * go / t;
        this.leapH[i] = h;
    }

    /** One application of damage index `d`. */
    _applyHit(i, u, d, dist, ux, uz) {
        const c = this.controller;
        const kind = u.aKind[d];
        if (kind === K_CHANNEL) {                        // no direct damage
            if (u.chain) this._reelIn(i);
            return;
        }

        // Recompute the separation — the dash and the player both moved.
        const ndx = c.position.x - this.x[i];
        const ndz = c.position.z - this.z[i];
        const nd = Math.sqrt(ndx * ndx + ndz * ndz);
        let land = false;
        if (kind === K_RING) {
            // Ground ring: jumped over at ollie height (§1.4).
            land = nd <= u.aRadius[d] + MELEE_PAD && c.airHeight <= RING_CLEAR_H;
        } else if (kind === K_GAP) {
            land = nd <= POUNCE_CONTACT_M + MELEE_PAD && c.airHeight <= MELEE_CLEAR_H;
        } else {
            const fx = Math.sin(this.yaw[i]);
            const fz = -Math.cos(this.yaw[i]);
            const arc = nd > 1e-4 ? (ndx / nd) * fx + (ndz / nd) * fz : 1;
            land = nd <= u.reach + MELEE_PAD + 0.35 && arc >= MELEE_ARC_COS &&
                c.airHeight <= MELEE_CLEAR_H;
        }
        if (!land) return;
        this.landed[i] = 1;

        let dmg = u.aDmg[d] * this.dmgScale[i];
        // §3.6 flank rush: only from the player's rear hemisphere.
        if (u.flankBonus > 1) {
            const pfx = Math.sin(c.facing), pfz = -Math.cos(c.facing);
            if (nd > 1e-4 && (-ndx / nd) * pfx + (-ndz / nd) * pfz < 0) {
                dmg *= u.flankBonus;
            }
        }
        this._hurtPlayer(dmg, this.x[i], this.z[i]);
    }

    /**
     * Damage the player, honouring the 0.5 s i-frame window.
     * @param {number} dmg
     * @param {number} [sx] source world x (striker body / bolt), for the
     *        hurt-direction pulse; omitted -> the last direction stands
     * @param {number} [sz] source world z
     */
    _hurtPlayer(dmg, sx, sz) {
        const inside = this._time < this._pIFrameUntil, crowd = !(this.fight && this.fight.on);
        if (inside && (!crowd || dmg <= this._pLast * 1.15)) return;
        if (this.progression && this.progression.isInvulnerable &&
            this.progression.isInvulnerable()) return;
        const c = this.controller;
        // The dodge's i-frames. The controller is told, because slipping a blow
        // that WOULD have landed is what pays (controller.js `slipped`).
        if (c.iframeT > 0) { c.slipped = true; return; }
        const whole = dmg;
        if (inside) dmg -= this._pLast;
        this._pLast = whole;
        dmg *= challenge.hurt * (this.mercy || 1);
        c.health = Math.max(0, c.health - dmg);
        // Behind the i-frame and invulnerability gates above, so the thud
        // means "you were actually hit", never "something swung at you".
        sfx.trigger("player_hurt");
        // The hurt pulse (same gate): hitstop + the camera punch + the HUD
        // vignette all key off this, so every consumer agrees a hit LANDED.
        let known = false;
        if (sx !== undefined) {
            let ax = c.position.x - sx;
            let az = c.position.z - sz;
            const l = Math.sqrt(ax * ax + az * az);
            if (l > 1e-4) {
                this.playerHurtDirX = ax / l;
                this.playerHurtDirZ = az / l;
                known = true;
            }
        }
        this.playerHurtPulse = (this.playerHurtPulse + 1) & 0xffff;
        // laneC's vignette takes player -> source (the negation); 0,0 when
        // the striker is unknown, which its contract reads as "no tick".
        if (this.hurtFx) {
            this.hurtFx.onPlayerHit(
                known ? -this.playerHurtDirX : 0,
                known ? -this.playerHurtDirZ : 0, dmg);
        }
        if (!inside) this._pIFrameUntil = this._time + (crowd ? CROWD_IFRAME_S : PLAYER_IFRAME_S);
    }

    /** Escape tool: Glimmer Blink / Mirage Step / Smoke-step (§3.3). */
    _blink(i, u, ux, uz) {
        const side = rngNext(this.rng, i) < 0.5 ? -1 : 1;
        let bx = -ux * 0.7 - uz * side * 0.7;
        let bz = -uz * 0.7 + ux * side * 0.7;
        const bl = Math.sqrt(bx * bx + bz * bz) || 1;
        bx /= bl; bz /= bl;
        if (this.spray) {
            this.spray.emit(this.x[i], this.y[i] + 0.8, this.z[i],
                0, 1.2, 0, 0.14, 0.4, 0, 5.2);
        }
        const y0 = this.y[i] + 1, nx = this.x[i] + bx * u.blinkM, nz = this.z[i] + bz * u.blinkM;
        const far = this.solids === null ? 1 : Math.max(0, this.solids.ray(this.x[i], y0, this.z[i], nx, y0, nz) - 0.1);
        this.x[i] += bx * u.blinkM * Math.min(1, far);
        this.z[i] += bz * u.blinkM * Math.min(1, far);
        this.y[i] = this.terrain.heightAt(this.x[i], this.z[i]);
        this.blinkCd[i] = u.blinkCd;
        this.blinkUsed[i] = Math.min(254, this.blinkUsed[i] + 1);
        this.aimedT[i] = 0;
        if (this.spray) {
            this.spray.emit(this.x[i], this.y[i] + 0.8, this.z[i],
                0, 1.2, 0, 0.14, 0.4, 0, 5.2);
        }
    }

    // ------------------------------------------------------------- projectiles

    /** Launch one bolt of damage index `d` with the §3.3 velocity lead. */
    _fireBolt(i, u, d) {
        let b = -1;
        for (let n = 0; n < BOLT_MAX; n++) {
            if (!this.boltAlive[n]) { b = n; break; }
        }
        if (b < 0) return;
        const c = this.controller;
        const ox = this.x[i];
        const oy = this.y[i] + u.height * 0.6;
        const oz = this.z[i];
        // Lead by the bolt's own flight time against someone at board speed; the
        // short fixed lead stays for anyone on foot.
        const sx = c.position.x - ox, sz = c.position.z - oz;
        const lead = c.speed > COMMIT_SPEED_MS
            ? Math.min(BOLT_LEAD_S, Math.sqrt(sx * sx + sz * sz) / u.aSpeed[d]) : CASTER_LEAD_S;
        const tx = c.position.x + c.velocity.x * lead;
        const tz = c.position.z + c.velocity.z * lead;
        const ty = lead > CASTER_LEAD_S ? this.terrain.heightAt(tx, tz) + 1.2
            : c.position.y + 1.2 + c.velocity.y * lead;
        const dx = tx - ox, dy = ty - oy, dz = tz - oz;
        const dd = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
        const spd = u.aSpeed[d];
        this.boltAlive[b] = 1;
        this.boltX[b] = ox; this.boltY[b] = oy; this.boltZ[b] = oz;
        this.boltVX[b] = dx / dd * spd;
        this.boltVY[b] = dy / dd * spd;
        this.boltVZ[b] = dz / dd * spd;
        this.boltDmg[b] = u.aDmg[d] * this.dmgScale[i];
        this.boltTtl[b] = BOLT_TTL;
        this.boltHome[b] = u.aHome[d];
        this.boltTrailT[b] = 0;
    }

    /** Integrate, home, and swept-test the projectile pool. */
    _updateBolts(dt) {
        const c = this.controller;
        const px = c.position.x, py = c.position.y, pz = c.position.z;
        for (let b = 0; b < BOLT_MAX; b++) {
            if (!this.boltAlive[b]) continue;
            this.boltTtl[b] -= dt;
            if (this.boltTtl[b] <= 0) { this._killBolt(b); continue; }

            let vx = this.boltVX[b], vy = this.boltVY[b], vz = this.boltVZ[b];
            if (this.boltHome[b]) {
                const spd = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
                const tx = px - this.boltX[b];
                const ty = py + 1.2 - this.boltY[b];
                const tz = pz - this.boltZ[b];
                const td = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1;
                const k = Math.min(1, BOLT_HOME_RATE * dt);
                vx = vx / spd + (tx / td - vx / spd) * k;
                vy = vy / spd + (ty / td - vy / spd) * k;
                vz = vz / spd + (tz / td - vz / spd) * k;
                const vl = Math.sqrt(vx * vx + vy * vy + vz * vz) || 1;
                vx = vx / vl * spd; vy = vy / vl * spd; vz = vz / vl * spd;
                this.boltVX[b] = vx; this.boltVY[b] = vy; this.boltVZ[b] = vz;
            }

            const x0 = this.boltX[b], y0 = this.boltY[b], z0 = this.boltZ[b];
            const x1 = x0 + vx * dt, y1 = y0 + vy * dt, z1 = z0 + vz * dt;

            if (this.solids !== null) {
                const f = this.solids.ray(x0, y0, z0, x1, y1, z1);
                if (f < 1) {
                    const sx = x0 + (x1 - x0) * f, sy = y0 + (y1 - y0) * f, sz = z0 + (z1 - z0) * f;
                    if (this.spray) for (let k = 0; k < 5; k++) this.spray.emit(sx, sy, sz, -vx * 0.12 + (k - 2), 1 + k * 0.4, -vz * 0.12 - (k - 2), 0.08, 0.4, 1, 3);
                    if (this.onStone !== null) this.onStone(sx, sy, sz);
                    this._killBolt(b);
                    continue;
                }
            }

            // Swept segment vs the player capsule — exact at any frame rate,
            // which is the §9.3 anti-tunneling rule in closed form.
            if (segVsCapsule(x0, y0, z0, x1, y1, z1, px, py, pz, PLAYER_R, PLAYER_H)) {
                this._hurtPlayer(this.boltDmg[b], x0, z0);
                if (this.spray) {
                    this.spray.emit(x1, y1, z1, 0, 1.5, 0, 0.12, 0.35, 0, 5.2);
                }
                this._killBolt(b);
                continue;
            }

            if (y1 <= this.terrain.heightAt(x1, z1) + 0.05) {
                if (this.spray) {
                    this.spray.emit(x1, y1 + 0.1, z1, 0, 1.8, 0, 0.14, 0.4, 0, 5.2);
                }
                this._killBolt(b);
                continue;
            }

            this.boltX[b] = x1; this.boltY[b] = y1; this.boltZ[b] = z1;

            this.boltTrailT[b] -= dt;
            if (this.spray && this.boltTrailT[b] <= 0) {
                this.boltTrailT[b] = 0.06;
                this.spray.emit(x1, y1, z1, 0, 0.2, 0, 0.05, 0.3, 0, 5.2);
            }
            if (this.vis) this.vis.driveBolt(b, x1, y1, z1, true, vx, vy, vz);
        }
    }

    /** @param {number} b */
    _killBolt(b) {
        this.boltAlive[b] = 0;
        if (this.vis) this.vis.driveBolt(b, 0, 0, 0, false);
    }

    // ------------------------------------------------------- perception + herd

    /**
     * §4.1: sight cone 130° at the row's range, 4 m proximity, 12 m hearing on
     * sprint/surf speeds. A cloaked unit still perceives normally.
     * @param {number} senseMult 1.2 while Alert (§4.1 "senses widened +20%")
     * @returns {boolean}
     */
    _perceives(i, u, dist, ux, uz, senseMult) {
        if (dist <= PROXIMITY_M) return true;
        if (dist <= HEARING_M && this.controller.speed > 5) return true;
        if (dist > u.perception * senseMult) return false;
        const fx = Math.sin(this.yaw[i]);
        const fz = -Math.cos(this.yaw[i]);
        return ux * fx + uz * fz >= SIGHT_COS;
    }

    /**
     * Combat broadcast (§4.1): allies within 12 m join, staggered 0.2–0.6 s.
     * Pack Call widens it to the unit's own stated radius (imps 30 m, same key
     * only); Horn / Beacon / Revenant ping go through `_broadcast` after their
     * 3 s cancel window instead.
     */
    _propagate(i) {
        const u = this.units[this.unitOf[i]];
        if (u.packCallM > 0) this._broadcast(i, u.packCallM, u.packCallSame ? u.key : null);
        else this._broadcast(i, ALERT_M, null);
        this.squads.alert(i);
    }

    /**
     * Wake allies inside `r` metres. @param {string|null} onlyKey restricts the
     * call to units of one combatData key (Pack Call is imps-to-imps).
     */
    _broadcast(i, r, onlyKey) {
        if (r <= 0) return;
        const r2 = r * r;
        for (let j = 0; j < ENEMY_MAX; j++) {
            if (j === i || !this.alive[j]) continue;
            if (this.state[j] !== ST_IDLE && this.state[j] !== ST_BURIED) continue;
            if (onlyKey && this.units[this.unitOf[j]].key !== onlyKey) continue;
            const dx = this.x[j] - this.x[i];
            const dz = this.z[j] - this.z[i];
            if (dx * dx + dz * dz <= r2) {
                this.state[j] = ST_ALERTED;
                this.stateT[j] = ALERT_STAGGER_MIN + rngNext(this.rng, j) * ALERT_STAGGER_RAND;
            }
        }
    }

    /**
     * Rime Ritual (§2.1 rimeboundCultist): a cultist mid-channel shields every
     * ally inside 15 m. The flag is exposed, not consumed — the −50% frost
     * reduction belongs to the damage pass. Interrupting the channel staggers
     * the tethered allies for the stated 0.7 s, which IS done here.
     */
    _syncShields() {
        for (let i = 0; i < ENEMY_MAX; i++) this.shielded[i] = 0;
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i]) continue;
            const u = this.units[this.unitOf[i]];
            if (u.shieldM <= 0) continue;
            const channeling = this.state[i] === ST_WINDUP && this.atk[i] >= 0 &&
                u.aKind[this.atk[i]] === K_RING;
            if (!channeling) continue;
            const r2 = u.shieldM * u.shieldM;
            for (let j = 0; j < ENEMY_MAX; j++) {
                if (!this.alive[j]) continue;
                const dx = this.x[j] - this.x[i], dz = this.z[j] - this.z[i];
                if (dx * dx + dz * dz <= r2) this.shielded[j] = 1;
            }
        }
    }

    /** Cheap pairwise de-overlap so a pack never stacks into one capsule. */
    _separate() {
        for (let i = 0; i < ENEMY_MAX; i++) {
            if (!this.alive[i] || this.state[i] === ST_DYING) continue;
            const ri = this.units[this.unitOf[i]].radius;
            for (let j = i + 1; j < ENEMY_MAX; j++) {
                if (!this.alive[j] || this.state[j] === ST_DYING) continue;
                const dx = this.x[j] - this.x[i];
                const dz = this.z[j] - this.z[i];
                const min = ri + this.units[this.unitOf[j]].radius;
                const d2 = dx * dx + dz * dz;
                if (d2 >= min * min || d2 < 1e-6) continue;
                const d = Math.sqrt(d2);
                const push = (min - d) * 0.5 / d;
                this.x[i] -= dx * push; this.z[i] -= dz * push;
                this.x[j] += dx * push; this.z[j] += dz * push;
            }
        }
    }

    // -------------------------------------------------------------- locomotion

    /**
     * Move along (mx,mz) at spd m/s — routed through the pathing stack:
     * slope-aware steering, separation, and path-follow adjust the DIRECTION
     * only. Speed, state and the decision to move at all stay with the
     * brains; attack/death/stagger states never call this.
     * @param {number} i
     */
    _move(i, mx, mz, spd, dt) {
        const pt = this.pathing;
        let led = false;
        if (this.solids !== null && this.submerge[i] < 0.5 && (this.state[i] === ST_COMBAT || this.state[i] === ST_ALERTED)) {
            const p = this.controller.position, tx = p.x - this.x[i], tz = p.z - this.z[i], d = Math.sqrt(tx * tx + tz * tz);
            // a wall between, whether it was coming or holding its distance (a captain
            // stood 15 m off behind one for a minute): the way through the gate
            if (d > 3 && this.wayRound.lead(i, this.x[i], this.z[i], d)) {
                mx = this.wayRound.x; mz = this.wayRound.z; pt.letGo(i); led = true;
            }
        }
        pt.steer(this, i, mx, mz, dt);
        let ox = pt.outX, oz = pt.outZ;
        if (led) this._round[i] = 0;         // the map already goes round: two guides at one corner held bodies there
        else if (this.solids !== null && this.submerge[i] < 0.5 && (ox !== 0 || oz !== 0)) {
            // Look a stride ahead a few times a second; round the nearer end, and
            // keep to that side until the way is open again.
            this._roundT[i] -= dt;
            if (this._roundT[i] <= 0) {
                this._roundT[i] = 0.12 + (i & 3) * 0.02;
                this._round[i] = this._wayRound(i, ox, oz, this._round[i]);
            }
            const a = this._round[i];
            if (a !== 0) { const c = Math.cos(a), s = Math.sin(a), q = ox; ox = q * c - oz * s; oz = q * s + oz * c; }
        }
        this.x[i] += ox * spd * dt;
        this.z[i] += oz * spd * dt;
        this.speedNow[i] = spd;
    }

    /** The turn, in radians, that takes body `i` past what stands in its way. */
    _wayRound(i, ox, oz, last) {
        const S = this.solids, x = this.x[i], z = this.z[i], y = this.y[i] + 0.7;
        const m = 2.6 + this.units[this.unitOf[i]].radius;
        if (S.ray(x, y, z, x + ox * m, y, z + oz * m) >= 1) return 0;
        const side = last > 0 ? 1 : last < 0 ? -1 : this.strafeDir[i];
        // Once going round one side it stays with it: the other way always looks
        // shorter from halfway along a wall.
        const both = last === 0 ? 2 : 1;
        for (let n = 0; n < 10; n++) {
            const k = both === 2 ? (n >> 1) + 1 : n % 5 + 1, back = both === 2 ? n & 1 : n >= 5;
            const a = (back ? -side : side) * k * 0.5, c = Math.cos(a), s = Math.sin(a);
            if (S.ray(x, y, z, x + (ox * c - oz * s) * m, y, z + (ox * s + oz * c) * m) >= 1) return a;
        }
        return side * 2.6;
    }

    /** Hold a close ring and work round to where the player is not looking. */
    _orbit(i, dist, ux, uz, spd, dt) {
        const r = this.orbitR[i], c = this.controller;
        if (i % 3 !== 0) {
            const fx = Math.sin(c.facing), fz = -Math.cos(c.facing);
            if (-ux * fx - uz * fz > -0.35) {
                const side = -uz * fx + ux * fz;
                this.strafeDir[i] = side < 0 ? 1 : -1;
                this.strafeT[i] = STRAFE_MIN_S;
            }
        }
        let mx = -uz * this.strafeDir[i];
        let mz = ux * this.strafeDir[i];
        if (dist > r + 1) { mx += ux * 0.8; mz += uz * 0.8; }
        else if (dist < r - 1) { mx -= ux * 0.8; mz -= uz * 0.8; }
        const l = Math.sqrt(mx * mx + mz * mz) || 1;
        this._move(i, mx / l, mz / l, spd * 0.85, dt);
        this.strafeT[i] -= dt;
        if (this.strafeT[i] <= 0) {
            this.strafeDir[i] = /** @type {1|-1} */ (-this.strafeDir[i]);
            this.strafeT[i] = STRAFE_MIN_S + rngNext(this.rng, i) * STRAFE_RAND_S;
        }
    }

    /** Turn toward (ux,uz) — port frame: yaw = atan2(dx, −dz). */
    _face(i, ux, uz, dt) {
        const want = Math.atan2(ux, -uz);
        let d = want - this.yaw[i];
        while (d > Math.PI) d -= Math.PI * 2;
        while (d < -Math.PI) d += Math.PI * 2;
        this.yaw[i] += d * Math.min(1, 10 * dt);
    }

    /** The same, for a body in a fight: a shield comes round slowly. */
    _faceIn(i, u, ux, uz, dt) {
        const was = this.yaw[i];
        this._face(i, ux, uz, dt);
        if (!u.shield) return;
        const m = SHIELD_TURN * dt, d = this.yaw[i] - was;
        if (d > m) this.yaw[i] = was + m; else if (d < -m) this.yaw[i] = was - m;
    }

    // ------------------------------------------------- what a pack may ask of i

    /** Standing about: neither fighting nor on its way to. */
    resting(i) { const s = this.state[i]; return s === ST_IDLE || s === ST_BURIED || s === ST_RETURN; }
    /** On its feet with its hands free: a shield or a plate is up. */
    guarding(i) {
        const s = this.state[i];
        return s === ST_IDLE || s === ST_ALERTED || s === ST_COMBAT || s === ST_GUARD || s === ST_RETURN;
    }
    /** Below the surface, travelling or waiting. */
    under(i) { return this.state[i] === ST_SUBMERGED || this.state[i] === ST_BURIED; }
    bury(i) { this.state[i] = ST_BURIED; this.submerge[i] = 1; }
    dive(i) {
        if (this.state[i] === ST_DYING || this.state[i] === ST_REFORM) return;
        this._cancelAttack(i);
        this.state[i] = ST_SUBMERGED;
    }
    surface(i) {
        this.state[i] = ST_COMBAT;
        this.stateT[i] = 0;
        this.cd[i] = 0.35;
        this.lunge[i] = 1;
        if (this.spray) this._burstPlume(i);
    }
    /** Look up, `t` seconds from now. */
    wake(i, t) {
        if (this.state[i] !== ST_IDLE && this.state[i] !== ST_BURIED) return;
        this.state[i] = ST_ALERTED;
        this.stateT[i] = t;
    }
    /** Off the leash: do not stand and wait for a better moment. */
    commit(i) { this.cd[i] = Math.min(this.cd[i], -PATIENCE_S - 0.1); this.openerCd[i] = 0; }
    /** Drop whatever it was about to do. */
    stopAttack(i) { this._cancelAttack(i); this.cd[i] = Math.max(this.cd[i], CANCEL_CD_S); }
    halt(i) {
        const s = this.state[i];
        if (s === ST_WINDUP || s === ST_FIRING || s === ST_LOB || s === ST_ALARM) this.stopAttack(i);
    }
    raiseAlarm(i) {
        this.openerCd[i] = 1e9;
        this.state[i] = ST_ALARM;
        this.stateT[i] = ALARM_S;
        this.flash[i] = 0;
    }
    /** Put body `i`'s mark on the ground; it goes when the body does. */
    setMark(i, o) {
        const h = this.hazards === null ? -1 : this.hazards.add(o);
        if (h < 0) return false;
        this.lobHaz[i] = h;
        this.lobGen[i] = this.hazards.gen[h];
        return true;
    }
    setDisc(i, x, z, r, tele, dmg, tint) {
        const h = this.hazards === null ? -1 : this.hazards.addDisc(x, z, r, tele, dmg, tint);
        if (h < 0) return false;
        this.lobHaz[i] = h;
        this.lobGen[i] = this.hazards.gen[h];
        return true;
    }
    /** The blow is on its way: the mark stays whatever happens to the body. */
    letMark(i) { this.lobHaz[i] = -1; }

    /** Down for good: pack, armour, and what it leaves behind. */
    _die(i, u) {
        this.state[i] = ST_DYING;
        this.stateT[i] = 0;
        if (this.scripted[i] === 2) this.captains.gone(i);
        this.guards.shed(i);
        this.squads.fell(i);
        if (u.puff > 0 && this.hazards !== null && !(this.fight !== null && this.fight.on)) {
            this.hazards.addDisc(this.x[i], this.z[i], PUFF_R, PUFF_S, u.puff * this.dmgScale[i], 2);
        }
        this._shatter(i);
    }

    // ------------------------------------------------------------------ the chain

    /** Throw it down a line at someone who keeps their distance. */
    _tryChain(i, u, dist, ux, uz) {
        if (dist < CHAIN_MIN_M || dist > CHAIN_M - 1.5) return false;
        let d = 0;
        while (d < u.nAtk && u.aKind[d] !== K_CHANNEL) d++;
        if (d === u.nAtk) return false;
        CHAIN.x = this.x[i]; CHAIN.z = this.z[i];
        CHAIN.yaw = this.yaw[i] = Math.atan2(ux, -uz);
        CHAIN.tele = u.aTele[d];
        if (!this.setMark(i, CHAIN)) return false;
        this.lastAtk[i] = d;
        this._startAttack(i, u, d);
        return true;
    }

    /** The chain lands: anyone on the line is dragged in, unless they slip it. */
    _reelIn(i) {
        const h = this.lobHaz[i], c = this.controller;
        if (h < 0 || this.hazards.gen[h] !== this.lobGen[i]) return;
        const on = this.hazards.inside(h, c.position.x, c.position.z, 0.3);
        this.letMark(i);
        if (!on || c.airHeight > MELEE_CLEAR_H) return;
        if (c.iframeT > 0) { c.slipped = true; return; }
        const dx = this.x[i] - c.position.x, dz = this.z[i] - c.position.z;
        const d = Math.sqrt(dx * dx + dz * dz) || 1;
        const go = Math.max(0, Math.min(CHAIN_PULL_M, d - 2));
        this._pullT = CHAIN_PULL_S;
        this._pullX = dx / d * go / CHAIN_PULL_S;
        this._pullZ = dz / d * go / CHAIN_PULL_S;
        this.cd[i] = Math.min(this.cd[i], 0.2);
        sfx.trigger("player_hurt");
    }

    _pull(dt) {
        const h = Math.min(dt, this._pullT), p = this.controller.position;
        this._pullT -= dt;
        p.x += this._pullX * h;
        p.z += this._pullZ * h;
    }

    // ------------------------------------------------------------------ tokens

    /** @param {number} i */
    _takeMelee(i) {
        this._meleeFree--;
        this.token[i] = 1;
    }

    /** @param {number} i */
    _takeRanged(i) {
        this._rangedFree--;
        this.token[i] = 2;
    }

    /** Release whatever token slot i holds. @param {number} i */
    _releaseTokens(i) {
        // A heave stopped before the stone left the hand takes its mark with it.
        const h = this.lobHaz[i];
        if (h >= 0) {
            if (this.hazards !== null && this.hazards.gen[h] === this.lobGen[i]) this.hazards.remove(h);
            this.lobHaz[i] = -1;
            this.lobCd[i] = LOB_CD_S * 0.6;
        }
        this.leapT[i] = 0;
        if (this.token[i] === 1) this._meleeFree++;
        else if (this.token[i] === 2) this._rangedFree++;
        this.token[i] = 0;
        const u = this.units[this.unitOf[i]];
        if ((u.role === R_STALKER || u.role === R_ASSASSIN) &&
            this._stealthFreeAt > this._time + 1e8) {
            this._stealthFreeAt = this._time + STEALTH_LOCK_S;
        }
    }

    /** Cancel an attack in flight and give the token back. */
    _cancelAttack(i) {
        const st = this.state[i];
        if (st === ST_WINDUP || st === ST_FIRING || st === ST_STRIKE ||
            st === ST_ALARM || st === ST_LOB) {
            this._releaseTokens(i);
            this.state[i] = ST_COMBAT;
            this.hitsLeft[i] = 0;
            this.atk[i] = -1;
            this.flash[i] = 0;
        }
    }

    // -------------------------------------------------------------- clip slots

    /**
     * Request a clip for slot `i`. `phase` < 0 = a loop the renderer owns;
     * 0..1 = a one-shot whose timeline the AI owns. A change of clip bumps
     * `clipSeq`, which is the renderer's restart edge.
     * @param {number} i @param {number} clip @param {number} phase
     */
    _requestClip(i, clip, phase) {
        if (this._clipWant[i] !== clip) {
            this._clipWant[i] = clip;
            this.clip[i] = clip;
            this.clipSeq[i] = (this.clipSeq[i] + 1) & 255;
        }
        this.clipPhase[i] = phase > 1 ? 1 : phase;
    }

    /** Clip request for a scripted body. */
    reqClip(i, clip, phase) { this._requestClip(i, clip, phase); }

    /** The attack clip the next scripted windup plays (roster ROLE_KIT slot). */
    clipPick(i, clip) { if (this.vis && this.vis.pick) this.vis.pick[i] = clip; }

    /** The role's "hide" clip: stalker crouch, assassin stealth, else walk. */
    _stealthClip(u) {
        if (u.role === R_STALKER) return CLIP_A0;        // "crouch"
        if (u.role === R_ASSASSIN) return CLIP_A0;       // "stealth"
        return u.walkClip;
    }

    /** The alarm clip: swarm "roar", sentinel "block", assassin "vanish". */
    _alarmClip(u) {
        if (u.role === R_SWARM) return CLIP_A0 + 3;      // "roar"
        if (u.role === R_SENTINEL) return CLIP_A0;       // "block"
        if (u.role === R_WARDEN) return CLIP_A0 + 2;     // "aura_cast"
        return CLIP_IDLE;
    }

    /** The knight's planted stance clip. */
    _guardClip(u) {
        return u.role === R_KNIGHT ? CLIP_A0 + 2 : CLIP_IDLE;   // "guard"
    }

    // --------------------------------------------------------------------- vfx

    /** Death shatter through the shared spray pool (§9.4 death VFX rule). */
    _shatter(i) {
        // The dissolve, heard where the body broke. Before the spray guard:
        // the kill is the event, not the particles.
        sfx.trigger("enemy_death", this.x[i], this.y[i] + 0.8, this.z[i]);
        if (!this.spray) return;
        const u = this.units[this.unitOf[i]];
        const cy = this.y[i] + u.height * 0.5;
        for (let n = 0; n < 14; n++) {
            const a = (n / 14) * Math.PI * 2;
            const up = 1.5 + rngNext(this.rng, i) * 2.5;
            const out = 2 + rngNext(this.rng, i) * 3;
            this.spray.emit(
                this.x[i], cy, this.z[i],
                Math.cos(a) * out, up, Math.sin(a) * out,
                n < 6 ? 0.16 : 0.09, 0.7 + rngNext(this.rng, i) * 0.4,
                n < 6 ? 1 : 0, n < 6 ? 1.1 : 5.2
            );
        }
    }

    /** Powder plume on eruptions and slams. @param {number} i */
    _burstPlume(i) {
        for (let n = 0; n < 8; n++) {
            const a = (n / 8) * Math.PI * 2;
            this.spray.emit(
                this.x[i], this.y[i] + 0.2, this.z[i],
                Math.cos(a) * 2.5, 2.2, Math.sin(a) * 2.5,
                0.13, 0.6, 0, 5.2
            );
        }
    }

    /**
     * Push this frame's body state to the visual. `drive` is UNCHANGED — the
     * same five scalars the placeholder has always taken. `driveClip` is the
     * additive channel a roster-aware renderer implements; a renderer without
     * it keeps working with no change at all.
     */
    _drive(i) {
        if (!this.vis) return;
        const u = this.units[this.unitOf[i]];
        this.vis.drive(
            i, this.x[i], this.y[i], this.z[i], this.yaw[i],
            Math.min(1, this.speedNow[i] / u.speed),
            this.flash[i], this.lunge[i], this.submerge[i], 0,
            // The flinch channel, 1 at impact -> 0 as the window closes. A
            // renderer whose drive() takes nine scalars ignores the extra
            // argument; meshEnemies consumes it as the 'hit' clip overlay.
            this.flinchT[i] > 0 ? this.flinchT[i] / FLINCH_S : 0
        );
        if (this.vis.hold) this.vis.hold[i] = this.hold[i];
        if (this.vis.hitGlow) {
            this.vis.hitGlow[i] = Math.max(0, (this.hitT[i] - HIT_S + HIT_GLOW_S) / HIT_GLOW_S);
        }
        if (this.vis.driveClip) {
            this.vis.driveClip(i, this.clip[i], this.clipPhase[i], this.clipSeq[i]);
        }
    }
}

/**
 * Swept segment vs a vertical capsule (axis (cx, cy..cy+h, cz), radius r).
 * Closest-approach parameterisation — no allocation, exact at any dt.
 * @returns {boolean}
 */
function segVsCapsule(x0, y0, z0, x1, y1, z1, cx, cy, cz, r, h) {
    const dx = x1 - x0, dy = y1 - y0, dz = z1 - z0;
    const len2 = dx * dx + dy * dy + dz * dz;
    // Same construction damageable.segmentHit uses for spells-vs-enemies:
    // project onto the segment with the y term clamped to the capsule axis.
    let t = len2 > 1e-9
        ? ((cx - x0) * dx + (Math.min(Math.max(y0, cy), cy + h) - y0) * dy +
           (cz - z0) * dz) / len2
        : 0;
    t = Math.min(1, Math.max(0, t));
    const px = x0 + dx * t, py = y0 + dy * t, pz = z0 + dz * t;
    const qy = Math.min(Math.max(py, cy), cy + h);
    const ddx = px - cx, ddy = py - qy, ddz = pz - cz;
    return ddx * ddx + ddy * ddy + ddz * ddz <= r * r;
}
