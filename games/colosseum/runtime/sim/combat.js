// Colosseum — the combat simulation.
//
// DESIGN INTENT: weighty, directional, readable. A swing is not instant — it
// has a windup you can see, an active window that actually reaches, and a
// recovery you get punished during. Everything a player can respond to happens
// over a legible number of frames.
//
// DETERMINISM / MULTIPLAYER: this module touches no THREE.js, no DOM and no
// wall-clock time. It advances on a fixed dt from an explicit command struct
// and derives all randomness from a seeded generator carried in state. Two
// machines fed the same commands produce the same fight, which is what makes
// an authoritative server possible later without a rewrite.

import {
  WEAPONS, SHIELDS, ZONES, DIR, mobility, zoneMultiplier,
  MEASURE, FOOTWORK, STAMINA, resolveMove, strikeRange, lungeCap, lungeCurve,
  DUEL, MOVE_CLASSES, moveTiming, moveStamina, hafted, ARMATURAE, ROLL, rollPlanFor, rollAt,
} from "../data/weapons.js";
import { clamp, mulberry32, angleDelta, ellipseNorm, clampToEllipse } from "../core/util.js";
import { ARENA } from "../data/arena_spec.js";

/** Attack phases. */
export const PHASE = {
  IDLE: "idle",
  WINDUP: "windup",
  ACTIVE: "active",
  RECOVER: "recover",
  STAGGER: "stagger",
  DODGE: "dodge",
  DEAD: "dead",
};

// Tunables that shape the feel. Grouped so they can be swept in one place.
export const FEEL = {
  // A blocked hit still costs stamina; block enough and your guard breaks.
  //
  // 0.9 (was 0.55): retuned with the measured-motion swing cycles. At 1.5-2.25 s
  // between blows the defender regenerates 6+ stamina per exchange even at the
  // blocking penalty, so at 0.55 a held scutum absorbed ~20 gladius blows
  // (30+ s) before breaking — turtling became sustainable again, which is the
  // stalemate this economy exists to prevent. At 0.9 a held guard fails in ~8
  // committed blows (~12 s of sustained pressure), while a TIMED block inside
  // the parry window still costs nothing — holding is expensive, timing is
  // free, which is the skill curve.
  //
  // W04 CHECK (2026-11-30): the stamina economy under this number changed —
  // regeneration 17/s -> 14/s, none for 1.0 s after a blocked hit, none in a
  // wind-up — so it was re-measured rather than assumed. Held scutum against
  // an attack-whenever-able gladius: 8 blocks, guard broken at 9.1 s; against
  // a spatha 7 blocks, 10.7 s. That is the "~8 committed blows" this comment
  // promises, so 0.9 stays. (0.44, which would reproduce the spec 4.5 guard
  // damage of a light, was tried and rejected for now: the same held scutum
  // then took 25 gladius blows and 38 s, and it was the shield that gave out,
  // not the arm — turtling sustainable again, with no kick or heavy yet to
  // open it. That number belongs with W05's verbs.)
  blockStaminaCost: 0.9,
  guardBreakStagger: 0.85,       // seconds
  // Landing a hit inside the enemy's WINDUP interrupts it — this is what makes
  // trading feel like fencing rather than two people mashing.
  interruptOnWindup: true,
  hitStopSeconds: 0.085,         // frozen frames on a solid connect
  hitStopHeavy: 0.14,
  // A perfectly timed block (within this window of the hit) costs no stamina
  // and staggers the attacker instead.
  //
  // 0.19 (was 0.25, was 0.16): 0.16 was measured UNREACHABLE — blocks timed
  // into the final 0.13 s of windup produced 0 parries in ~25 blocks, because
  // the hit resolves on the first ACTIVE tick while command lag keeps the
  // guard down. 0.25 fixed that and then overshot: the persona playtest
  // measured a deliberately-late guard converting 100% of guarded exchanges
  // (73 parries, 0 plain blocks) and novices with 400 ms reaction delay
  // harvesting 30 accidental parries — parry had become the default outcome
  // of guarding rather than a timing achievement. 0.19 keeps the deliberate
  // read comfortably inside every >=0.43 s telegraph while halving what a
  // random late block scoops up; direction-matching gates the rest.
  parryWindow: 0.19,
  parryStagger: 0.7,
  // Steel meets steel: two committed attacks arriving together bind and both
  // fighters rebound. See the clash block in _resolveSwing.
  clashStagger: 0.32,
  clashStamina: 6,
  clashCooldown: 1.2,   // a pair that just bound resolves its next exchange
  dodgeIFrames: 0.28,
  // A man's dodge is THE ROLL (owner, 2026-12-01; data/weapons.js ROLL): ROLL.duration (0.62 s;
  // the quick-step was 0.36). Kept under this name because the view reads it to time the clip.
  // A beast's sidestep keeps the older 3.6 m / 0.42 s leap (W13 owns beasts).
  dodgeDuration: ROLL.duration,
  beastDodgeDuration: 0.42,
  beastDodgeDistance: 3.6,
  // The quick-step's price (W05, spec 4.5): 18, and 26 for a second step
  // inside 1.0 s (DUEL.stepStamina*). A beast's leap keeps the old 22.
  dodgeStamina: DUEL.stepStamina,
  beastDodgeStamina: 22,
  backstabMultiplier: 1.7,       // hit from behind
  flankMultiplier: 1.25,
  // Beasts vs shields — see _applyHit. A charge sometimes goes straight over
  // the rim, and blocking one drains far more than blocking a sword.
  beastBypass: 0.30,
  beastBlockCost: 2.6,
  // ATTACK LUNGE — a swing steps into the blow instead of being thrown from a
  // standstill. Without this the defender simply backs out of every windup;
  // measured, 67% of active frames had the target beyond reach and only 6 of 30
  // swings landed. See the lunge block in _stepFighter for the full numbers.
  //
  // W04: a man's lunge is now a measured step from the move table
  // (data/weapons.js MOVE_CLASSES: 0.55 m for a light, capped, shaped over
  // the wind-up, stopping at 92% of the strike range). The two numbers below
  // drive only a BEAST's charge, which still runs the target down.
  lungeSpeedMult: 0.95,          // beasts: of the animal's own speed
  lungeStopFraction: 0.80,       // beasts: stop at 80% of reach
  lungeAcquireReach: 2.1,        // commit cone: how far out a target can be claimed
  lungeAcquireArc: 0.9,          // radians, half-angle
  // Stamina gates: you cannot attack with nothing left.
  minAttackStamina: 6,
  exhaustedThreshold: 15,
  exhaustedSpeedMult: 0.62,
  beastRegenScale: 17 / 14,       // beasts keep the pre-W04 regeneration rate (W13 owns them)
  // --- skill-expression layer (persona-playtest fixes, 2026-07-28) ---------
  // POISE: an interrupt only lands in the EARLY part of a windup, and a
  // fighter who was just interrupted gets brief immunity. Measured without
  // these: swing-spam interrupt-staggered every enemy windup (68 interrupts
  // in 30 bouts) so no AI ever completed a swing against a masher — pure
  // aggression beat timed play at every tier below champion.
  interruptWindow: 0.45,      // fraction of windup during which a hit interrupts
  interruptImmunity: 1.6,     // s of hyper-armour after being interrupted
  // RIPOSTE: a DIRECTION-MATCHED block or a parry hands the defender a short
  // window in which the AI counter-attacks with poise (see ai.js). This is
  // what turns "the enemy blocked your spam" into "the enemy punished your
  // spam" — 44 foe blocks + 5 parries previously produced ZERO consecutive
  // return hits. The cooldown keeps it a THREAT rather than a metronome:
  // granted on every block, a same-skill attacker measured ZERO landed hits
  // in 15 s against one defender — a wall, not a skill curve.
  riposteWindow: 0.9,
  riposteCooldown: 2.2,
  // WEAPON GUARD: blocking without a shield (blade/haft). Direction-matched
  // ONLY — the blade has to actually be there — at a stamina premium, and
  // parry-eligible. This is the verb t1 exists to teach; it was silently
  // inert (~1000 held-block ticks -> 0 blocking ticks in the novice matrix)
  // because blocking was hard-gated on carrying a shield.
  weaponGuardCostMult: 1.6,
  // A dodged beast lunge leaves the animal committed and open: extra recover
  // time = the counter-window that makes timed defence a WIN CONDITION
  // against the cats instead of a slower loss (perfect dodging measured
  // 153/153 evades and still 0/6 vs the lion — evasion paid nothing).
  beastDodgeRecoverPenalty: 0.55,
  // --- THE NET (retiarius verb, AAA audit #5) -------------------------------
  // The one mechanic the roster copy promised and never shipped — the
  // secutor's own blurb describes dodging one. Trident kits carry it: a long,
  // heavily-telegraphed cast; a catch strips the target's verbs (no attack,
  // dodge or guard) and slows them — the netman's opening; a whiff leaves
  // the caster wide open instead. Counterplay is honest on both sides:
  // the cast draws the same ground telegraph as any attack, dodge i-frames
  // evade it, and the cooldown makes every throw a commitment.
  netWindup: 0.9,
  netRange: 3.2,
  netArc: 0.55,            // half-angle, radians
  netDuration: 1.6,        // entangle
  netCooldown: 8.0,
  netMissRecover: 1.4,     // total open time after a whiffed cast
  netHitRecover: 0.35,
  // --- THE DISARM (audit #12 — combat that generates its own drama) --------
  // A guard BREAK can tear the blade loose: it lands on the sand a stride or
  // two away, the fighter scrambles for it under his shield, and the AI does
  // the same. RTF's pick-up-anything chaos, in its minimal honest form.
  disarmChance: 0.35,       // per guard_break
  disarmFlyMin: 1.4,        // metres the blade travels
  disarmFlyMax: 2.4,
  disarmRecoverRadius: 0.85,
};

/**
 * (v72) What the sim reports as a NEAR MISS ('near_miss' event, _beginSwingRecover): a whiffed blow whose
 * man came within `gap` m beyond the strike range, or stood inside it within `arc` rad outside the blow's arc.
 * Read by the view only (CLOSE CALL, the crowd); no rule depends on it.
 */
export const NEAR_MISS = { gap: 0.35, arc: 0.35 };

let _uid = 1;

/**
 * A combatant. Pure data plus behaviour — no rendering.
 */
/**
 * Where a man in a dodge will have got to in T s (x, z offsets from where he is): the roll on its
 * own curve (front-loaded: the dive covers most of it), a beast's leap at its steady speed.
 */
export function dodgeAhead(f, T) {
  if (f.phase !== PHASE.DODGE || f._dodgeLeft === undefined) return [0, 0];
  if (f._roll) {
    const D = FEEL.dodgeDuration;
    const d = Math.min(f._dodgeLeft, f._rollDist * Math.max(0, rollAt(f._roll, Math.min(1, (f.phaseT + T) / D)) - rollAt(f._roll, f.phaseT / D)));
    return [f._dodgeDX * d, f._dodgeDZ * d];
  }
  const sp = Math.hypot(f._dodgeVX || 0, f._dodgeVZ || 0) || 1, k = Math.min(f._dodgeLeft, sp * T) / sp;
  return [(f._dodgeVX || 0) * k, (f._dodgeVZ || 0) * k];
}

export class Fighter {
  constructor({
    id = null, name = "fighter", team = 0,
    weapon = "gladius", shield = "none", armour = [],
    hp = 100, x = 0, z = 0, facing = 0, height = 1.82,
    isBeast = false, beastProfile = null, radius = null, mods = null,
    bulk = 0, gear = null,
  } = {}) {
    this.id = id || `f${_uid++}`;
    this.name = name;
    this.team = team;

    this.weaponId = weapon;
    this.shieldId = shield;
    this.armour = armour.slice();
    this.isBeast = isBeast;
    this.beast = beastProfile;

    // Collision radius in metres. This is NOT cosmetic: the separation solver
    // uses it as a hard floor on how close two bodies can get, so a radius
    // larger than an opponent's weapon reach makes that opponent unable to
    // land a single blow, ever.
    //
    // A previous version gave beasts a flat 1.5x multiplier, putting the
    // human-vs-beast floor at 1.375 m against a gladius that reaches 1.35 m —
    // the murmillo spent an entire bout at 0.1% of ticks in range and dealt
    // zero damage. A big cat is LONG, not wide: ~0.35 m across the shoulder.
    this.radius = radius !== null ? radius : (isBeast ? 0.36 : 0.42);

    // Attribute modifiers. A fighter with none behaves exactly as before —
    // every modifier is 1.0 at the baseline, which keeps the existing balance
    // and every existing probe valid.
    this.mods = mods || null;
    // Smith modifiers: reinforcement paths and wear condition, folded into
    // combat multipliers by inventory.gearMods(). Null for anyone without a
    // smith — every AI opponent — so their numbers are unchanged.
    this.gear = gear || null;
    const mob = mobility({ weapon, shield, armour, bulk }, this.mods);
    this.mob = mob;

    this.maxHp = Math.round(hp * (this.mods ? this.mods.maxHp : 1));
    this.hp = this.maxHp;
    this.stamina = mob.staminaMax;
    this.maxStamina = mob.staminaMax;

    this.x = x; this.z = z;
    this.vx = 0; this.vz = 0;
    this.facing = facing;
    this.height = height;

    this.phase = PHASE.IDLE;
    this.phaseT = 0;
    this.attackDir = null;
    this.blocking = false;
    this.blockDir = DIR.HIGH;
    this.blockHeldT = 0;
    this.shieldHp = SHIELDS[shield]
      ? Math.round(SHIELDS[shield].integrity * (this.gear ? this.gear.shieldIntegrity : 1))
      : 0;
    this.shieldHpMax = this.shieldHp;   // for HUD integrity fractions
    this.shieldBroken = false;
    this.guardBroken = false;    // stamina-broken guard; mends at 25% stamina

    this.iframes = 0;
    this.hitStop = 0;
    this.staggerT = 0;
    this.comboCount = 0;
    this.comboWindow = 0;
    this.lastHitBy = null;
    this.wounds = { head: 0, torso: 0, arms: 0, legs: 0 };
    this.alive = true;
    this.speed = 0;         // scalar ground speed, for animation
    this.netT = 0;          // entangled time remaining
    this.netCd = 0;         // net cooldown (trident kits)
    this.netWindupT = 0;    // a cast in flight
    this.disarmed = false;  // the blade is on the sand somewhere

    // --- measure, footwork, stamina economy (W04) -------------------------
    this.chain = 0;           // blows thrown in the current chain (0 = fresh)
    this._chainEnded = false; // the last blow was a chain-ender: full recovery first
    this._swingRec = false;   // this RECOVER follows a swing (not a net cast)
    this._commitT = 0;        // s of this recovery in which he cannot guard or step
    this._chainGapT = 0;      // s of this recovery before the chain may continue
    this._whiffT = 0;         // s a blow that touched nothing adds to this recovery
    this._sinceAtk = 99;      // s since he last held the attack floor (see _separate)
    this._regenDelay = 0;     // s until stamina regenerates again
    this._windupMult = 1;     // 1.25 on a swing started out of breath
    this._run = 1;            // 1 running, 0 in guard stance; eased (see movement)
    this.running = false;     // for the view: outside the engagement radius
    this._move = null;        // the move-table entry of the current swing
    this._strike = WEAPONS[weapon] ? WEAPONS[weapon].reach : 0;   // its strike range
    this._lungeCap = 0;       // ground it may cover in wind-up
    this._lungeDone = 0;      // ground covered so far

    // --- the moveset and the defence rules (W05) --------------------------
    this.react = null;        // what the current STAGGER is: "interrupt" | "stagger" | "reel" | "clash" | "parried" | "guard_break"
    this._flinchT = 0;        // s of flinch left (cannot attack; no guard for its first 0.15 s)
    this._noGuardT = 0;       // s his guard cannot come up (kicked open)
    this._feintLockT = 0;     // s after a feint before the next attack
    this._reelImmuneUntil = -99;
    this._pushT = 0; this._pushVX = 0; this._pushVZ = 0;   // stumble / kick push
    this._guardCmd = false;   // the guard button as last commanded (edges for the parry re-arm)
    this._guardPressAt = -99; this._guardReleaseAt = -99;
    this._parryArmed = false; // this press may parry (the key had been up >= DUEL.parryRearm)
    this._guardTouched = false;
    this._lastStepT = -99;    // the quick-step's repeat price
    this._windupStartT = -99; this._activeStartT = -99;
    this._holdHeavy = false;  // the light in flight was pressed with the button still down
    this._zoneDmg = { head: 0, torso: 0, arms: 0, legs: 0 };
  }

  get weapon() { return WEAPONS[this.weaponId]; }
  get shield() { return SHIELDS[this.shieldId] || SHIELDS.none; }

  /** Effective move speed after load, exhaustion and leg wounds. */
  currentSpeed() {
    let s = this.mob.moveSpeed;
    if (this.stamina < FEEL.exhaustedThreshold) s *= FEEL.exhaustedSpeedMult;
    // Leg wounds are the classic gladiatorial crippling blow.
    s *= 1 - clamp(this.wounds.legs * 0.22, 0, 0.55);
    if (this.isBeast && this.beast) s *= this.beast.speedMult || 1;
    if (this.netT > 0) s *= 0.45;              // dragging the mesh
    return s;
  }

  canAct() {
    return this.alive && this.hitStop <= 0 &&
      !(this.netT > 0) && !(this.netWindupT > 0) &&
      (this.phase === PHASE.IDLE || this.phase === PHASE.RECOVER);
  }

  canAttack() {
    // A PENALIZED recover is a verb lockout, not just slow feet: the whiffed
    // net cast promises "total open time" and the dodged beast lunge promises
    // a counter-window — verification measured the netman counter-attacking
    // out of 87% of his own whiffs ~0.3 s after net_miss because RECOVER
    // counts as actionable. Movement stays free; the blade does not.
    if (!(this.canAct() && this.stamina >= FEEL.minAttackStamina &&
      !this.disarmed &&
      !(this.phase === PHASE.RECOVER && (this._recoverPenalty || 0) > 0))) return false;
    // THE CHAIN HAS A SHAPE (W04). Attacking out of recovery used to be free
    // and instant: RECOVER counted as actionable, so the 1.01 s recovery of a
    // gladius was skipped by pressing again and a held button swung every
    // 0.51 s for as long as the stamina bar allowed. Now the next blow of a
    // chain waits out a short gap, and after the chain-ender (the third blow;
    // the fourth for paired blades; any polearm thrust) nothing starts until
    // the recovery has run in full. Beasts are exempt (W13 owns them).
    if (this.phase === PHASE.RECOVER && this._swingRec && !this.isBeast) {
      if (this._chainEnded) return false;
      if (this.phaseT < this._chainGapT) return false;
      // W05: the chain window (spec 3.5) — the next blow of a chain must
      // start by 0.55 s into the recovery; after that he waits it out.
      if (this._chainWinT > 0 && this.phaseT > this._chainWinT) return false;
    }
    // W05: a flinch takes the next blow away for 0.25 s; a feint costs 0.2 s.
    if (this._flinchT > 0 || this._feintLockT > 0) return false;
    return true;
  }

  /**
   * COMMITTED: the opening seconds of the recovery from a swing, in which the
   * arm is still coming back and he can neither raise a guard nor step out.
   * Blocking used to be allowed through the whole of RECOVER, so a whiff or a
   * blocked blow could never be punished by anything but a faster swing.
   */
  committed() {
    return this.phase === PHASE.RECOVER && this._swingRec && !this.isBeast &&
      this.phaseT < this._commitT;
  }
}

/**
 * The fight. Owns all combatants and resolves everything.
 */
/**
 * FINISH-3 (2026-12-07): the giant is slow to come back from a blow that MISSED him nothing - one that
 * landed he recovers from at a man's pace. x giantRecover on every recovery let a man who TOOK the sweep
 * poke him through its long recovery and trade him down (critic 2: walk-in-and-click beat honest play on
 * m1); "punish every recovery" (spec 5.4) is the reward for the man who made him miss.
 */
function giantSlow(f) {
  if (f.armaturaId !== "minotaur") return false;
  const o = f._outcome;
  return !(o && o.seq === f.swingSeq && o.kind === "hit");
}

export class Combat {
  /**
   * @param {object} opts { seed, arena, onEvent }
   */
  constructor({ seed = 1, arena = ARENA, onEvent = null } = {}) {
    this.rng = mulberry32(seed);
    this.arena = arena;
    this.fighters = [];
    this.groundItems = [];    // blades torn loose by guard-breaks
    this.time = 0;
    this.events = [];
    this.onEvent = onEvent;
    this.slowMo = 0;          // seconds of remaining slow-motion
    this.slowMoScale = 0.35;
  }

  add(f) { this.fighters.push(f); return f; }
  get(id) { return this.fighters.find((f) => f.id === id); }
  living(team = null) {
    return this.fighters.filter((f) => f.alive && (team === null || f.team === team));
  }

  /**
   * Everyone alive who is NOT on this team — i.e. everyone who would swing at
   * them. `living(1)` was the old idiom for "the enemy", and it silently
   * assumed there are exactly two sides. In a catervarii free-for-all with
   * three or four mutually hostile factions that reads only faction 1 and
   * misses the rest, so the bout can neither be lost nor won correctly.
   */
  hostilesTo(team) {
    return this.fighters.filter((f) => f.alive && f.team !== team);
  }

  /** Living allies of a team, excluding an optional fighter (usually self). */
  alliesOf(team, exclude = null) {
    return this.fighters.filter((f) => f.alive && f.team === team && f !== exclude);
  }

  emit(type, data) {
    const e = { t: +this.time.toFixed(3), type, ...data };
    this.events.push(e);
    if (this.events.length > 400) this.events.shift();
    if (this.onEvent) this.onEvent(e);
    return e;
  }

  // -- commands ------------------------------------------------------------

  /**
   * Apply one fighter's intent for this tick. Commands are the ONLY way state
   * changes from outside — which is exactly what a network layer would send.
   * @param {Fighter} f
   * @param {object} cmd { moveX, moveZ, face, attack, block, blockDir, dodge }
   */
  command(f, cmd) {
    if (!f.alive) return;
    f._cmd = cmd || {};
  }

  // -- the tick ------------------------------------------------------------

  update(dt) {
    // Slow motion scales the SIMULATION, not the frame rate, so a kill reads
    // cinematic without decoupling animation from physics.
    if (this.slowMo > 0) {
      this.slowMo = Math.max(0, this.slowMo - dt);
      dt *= this.slowMoScale;
    }
    this.time += dt;

    // Which teams field a living aura-bearer this tick (emperor trait).
    this._auraTeams = this._auraTeams || new Set();
    this._auraTeams.clear();
    for (const f of this.fighters) if (f.alive && f._traitAura) this._auraTeams.add(f.team);

    // Where each man really went last tick (after walls and bodies), for
    // _runningDown: a man backing into the wall is not giving ground.
    for (const f of this.fighters) {
      if (f._lastX !== undefined && dt > 0) { f._realVX = (f.x - f._lastX) / dt; f._realVZ = (f.z - f._lastZ) / dt; }
      f._lastX = f.x; f._lastZ = f.z;
    }
    for (const f of this.fighters) this._stepFighter(f, dt);
    this._separate();
    return this.events;
  }

  /**
   * Run the clocks a finished exchange still owes, without stepping anyone.
   *
   * The match stops calling update() the tick a bout is decided — the
   * deciding kill and the verdict land in the SAME tick — so the kill's
   * slow-motion and the killer's hit-stop were frozen at their starting
   * values for the whole verdict (measured: slowMo 1.05 and the killer's
   * hit-stop 0.085 for 7 s, which the view renders as a body playing at
   * 0.04x). The match calls this through the verdict and exit beats instead:
   * slow-motion runs out on real time exactly as in update(), and hit-stop
   * counts down on the slowed clock exactly as _stepFighter does — so the
   * crunch on the killing blow plays as designed and then lets go. No
   * commands, movement, stamina or AI run: nothing can still hurt anyone.
   */
  settle(dt) {
    if (this.slowMo > 0) {
      this.slowMo = Math.max(0, this.slowMo - dt);
      dt *= this.slowMoScale;
    }
    for (const f of this.fighters) {
      if (!f.alive) { f.hitStop = 0; continue; }
      if (f.hitStop > 0) { f.hitStop = Math.max(0, f.hitStop - dt); f.speed = 0; }
    }
  }

  _stepFighter(f, dt) {
    // The dead owe no hit-stop: _kill clears it, and this keeps it cleared
    // (a body that stays "frozen on impact" is a corpse that never falls).
    if (!f.alive) { f.hitStop = 0; return; }

    // Hit-stop freezes a fighter for a few frames on a solid connect. It is the
    // single cheapest thing that makes an impact feel like it has mass.
    if (f.hitStop > 0) { f.hitStop -= dt; f.speed = 0; return; }

    const cmd = f._cmd || {};

    // --- stamina ---------------------------------------------------------
    let regen = f.blocking ? f.mob.staminaRegen * 0.35 : f.mob.staminaRegen;
    regen *= f._traitRegen || 1;                         // the iron pair
    // The emperor's aura: the crowd's weight sits on his enemies' lungs.
    if (this._auraTeams && this._auraTeams.size && !this._auraTeams.has(f.team)) regen *= 0.85;
    if (f.isBeast) {
      // Beasts keep the pre-W04 model until W13: no delay, the old rate
      // (mobility() now returns 14/s where it returned 17/s), idle/recover only.
      if (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER) {
        f.stamina = Math.min(f.maxStamina, f.stamina + regen * FEEL.beastRegenScale * dt);
      }
    } else if (f._regenDelay > 0) {
      // 1.0 s without breath after any spend or blocked hit (4.6).
      f._regenDelay = Math.max(0, f._regenDelay - dt);
    } else if (f.phase !== PHASE.WINDUP && f.phase !== PHASE.ACTIVE) {
      f.stamina = Math.min(f.maxStamina, f.stamina + regen * dt);
    }
    // A broken guard mends when the arms do — see the guard-break branch in
    // _applyHit. Blocking is gated on this flag, so until stamina recovers to a
    // quarter of max the shield stays down and the fighter is honestly open.
    if (f.guardBroken && f.stamina >= f.maxStamina * 0.25) f.guardBroken = false;
    // THE IRON MAN EMPTIES (spec 5.4 crupellarius: "small stamina pool; when it
    // empties he stands helpless for 2.5 s"; target-mode fix-up). Below the
    // exhaustion line, out of his own swing, he stands gasping in his iron:
    // a reel of DUEL.ironSpent s, once per emptying (re-armed when he has
    // breathed back to DUEL.ironRearm of his pool). Without it nothing ever
    // ended a crupellarius's fight but the bell (murmillo v crupellarius 264 of
    // 300 to the referee) and "make him swing until he is spent" beat nobody.
    if (f.armaturaId === "crupellarius" && !f.isBeast && f.alive) {
      if (f._ironSpent && f.stamina >= f.maxStamina * DUEL.ironRearm) f._ironSpent = false;
      if (!f._ironSpent && f.stamina < FEEL.exhaustedThreshold && (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER)) {
        f._ironSpent = true;
        f.phase = PHASE.STAGGER; f.phaseT = 0; f.staggerT = DUEL.ironSpent; f.react = "winded";
        f.blocking = false; f._holdHeavy = false;
        this.emit("react", { id: f.id, kind: "winded", why: "winded", dur: DUEL.ironSpent, side: null, by: null });
      }
    }

    // --- timers ----------------------------------------------------------
    f.iframes = Math.max(0, f.iframes - dt);
    f.comboWindow = Math.max(0, f.comboWindow - dt);
    if (f.comboWindow <= 0) f.comboCount = 0;
    // _guardPending: the guard button is down but the committed window of a
    // swing's recovery is keeping the guard from coming up. That time counts
    // as holding. Otherwise a guard that was simply held through a recovery
    // would come up "fresh" the instant the window closed and parry whatever
    // landed in the next 0.19 s — a parry from a held button, not from timing.
    if (f.blocking || f._guardPending) f.blockHeldT += dt; else f.blockHeldT = 0;
    if (f._riposteT) f._riposteT = Math.max(0, f._riposteT - dt);
    // The attack floor: from the start of a wind-up until a moment into the
    // recovery he may stand at MEASURE.attackFloor; _separate eases the pair
    // back out to the rest floor from this clock afterwards.
    if (f.phase === PHASE.WINDUP || f.phase === PHASE.ACTIVE ||
        (f.phase === PHASE.RECOVER && f._swingRec && f.phaseT < MEASURE.attackFloorTail)) {
      f._sinceAtk = 0;
    } else {
      f._sinceAtk += dt;
    }
    if (f._poiseT) f._poiseT = Math.max(0, f._poiseT - dt);
    if (f._flinchT) f._flinchT = Math.max(0, f._flinchT - dt);
    if (f._noGuardT) f._noGuardT = Math.max(0, f._noGuardT - dt);
    if (f._noParryT) f._noParryT = Math.max(0, f._noParryT - dt);
    if (f._feintLockT) f._feintLockT = Math.max(0, f._feintLockT - dt);
    if (f.netCd) f.netCd = Math.max(0, f.netCd - dt);
    if (f.netT) {
      f.netT = Math.max(0, f.netT - dt);
      if (f.netT === 0) this.emit("net_free", { id: f.id });
    }

    // Standing over your own dropped blade picks it back up.
    if (f.disarmed && f.alive && (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER)) {
      const gi = this.groundItems.find((g) => g.owner === f.id);
      if (gi && Math.hypot(gi.x - f.x, gi.z - f.z) <= FEEL.disarmRecoverRadius) {
        this.groundItems.splice(this.groundItems.indexOf(gi), 1);
        f.disarmed = false;
        this.emit("weapon_pickup", { id: f.id, weaponId: gi.weaponId });
      }
    }

    // --- the net cast resolves on its own clock ---------------------------
    if (f.netWindupT > 0) {
      f.netWindupT -= dt;
      if (f.netWindupT <= 0) {
        f.netWindupT = 0;
        let caught = null, best = Infinity;
        for (const t of this.fighters) {
          if (t === f || !t.alive || t.team === f.team || t.iframes > 0) continue;
          const dx = t.x - f.x, dz = t.z - f.z;
          const d = Math.hypot(dx, dz);
          if (d > FEEL.netRange) continue;
          if (Math.abs(angleDelta(f.facing, Math.atan2(dx, dz))) > FEEL.netArc) continue;
          if (d < best) { best = d; caught = t; }
        }
        if (caught) {
          caught.netT = FEEL.netDuration;
          caught.blocking = false;
          this.emit("net_hit", { attacker: f.id, target: caught.id, x: caught.x, z: caught.z });
          this.emit("netted", { id: caught.id });
          f.phase = PHASE.RECOVER; f.phaseT = 0;
          // SHIP PASS (S2): a catch costs the caster FEEL.netHitRecover in all (0.35 s), as written: it was
          // added to his weapon's whole 1.27 s recovery with the blade locked throughout (1.62 s against
          // the mesh's 1.6 s), so the netman could never follow his own catch with the trident
          f._recoverPenalty = FEEL.netHitRecover; f._netRec = true;
        } else {
          this.emit("net_miss", { id: f.id, x: f.x, z: f.z });
          // A whiffed cast is the retiarius's own opening — the weighted mesh
          // has to be hauled back in.
          f.phase = PHASE.RECOVER; f.phaseT = 0;
          f._recoverPenalty = Math.max(0, FEEL.netMissRecover - f.weapon.recover);
        }
      }
    }

    // --- phase machine ---------------------------------------------------
    f.phaseT += dt;
    const w = f.weapon;
    switch (f.phase) {
      case PHASE.WINDUP:
        // HOLD TO HEAVY (W05, spec 3.2 / 4.4). A light whose press is still
        // held 160 ms into its wind-up becomes the heavy: same blow, longer
        // wind-up counted from the original press, the heavy's price topped
        // up, and a new swing id so every reader (telegraph, AI latches,
        // sound) sees a new blow. Out of breath there is no heavy.
        if (f._holdHeavy && !f.isBeast && f._move && f._move.id === "light" && f.phaseT >= DUEL.heavyHold - 1e-9) {
          f._holdHeavy = false;
          if (cmd.attackHeld && f.stamina >= FEEL.exhaustedThreshold) {
            const hv = MOVE_CLASSES.heavy;
            const before = moveStamina(w, f._move);
            f._move = hv; f.chain = Math.max(1, f.chain);
            f._strike = strikeRange(w, hv);
            f._lungeCap = lungeCap(hv);
            this._spend(f, Math.max(0, moveStamina(w, hv) - before));
            f.swingSeq = (f.swingSeq || 0) + 1;
            f.attackDir = DIR.HIGH;
            this._emitSwing(f, true);
          }
        }
        // THE DELAYED BLOW (round 4, D1b): at DUEL.holdAt of the way through, the blade stops
        // for the extra seconds the brain asked; from then on the wind-up (and so the telegraph)
        // includes them.
        if (f._delayT > 0 && !f._delayShown && f.phaseT >= (this._windup(f)) * DUEL.holdAt) {
          f._delayShown = true;
          this.emit("swing_hold", { id: f.id, extra: +f._delayT.toFixed(3), at: +f.phaseT.toFixed(3), windupT: +this._windup(f).toFixed(3) });
          // (new-fight lane) the cut after his kick may be a delayed one: the man the kick caught
          // stays unable to parry (or to guard, if it opened him) until THAT blow has struck
          const kt = f._kickFollow && f._kickFollow.seq === f.swingSeq ? this.get(f._kickFollow.id) : null;
          if (kt && kt.alive) {
            if ((kt._noParryT || 0) > 0) kt._noParryT += f._delayT;
            if ((kt._noGuardT || 0) > 0) kt._noGuardT += f._delayT;
          }
        }
        if (f.phaseT >= this._windup(f)) { f.phase = PHASE.ACTIVE; f.phaseT = 0; f._hitThisSwing = new Set(); f._activeStartT = this.time; f._missGap = Infinity; f._missArc = Infinity; }
        break;
      case PHASE.ACTIVE:
        this._resolveSwing(f, dt);
        // (a parry or a clash inside _resolveSwing has already moved him to
        // STAGGER with phaseT 0, which this test then leaves alone)
        if (f.phase === PHASE.ACTIVE && f.phaseT >= this._active(f)) {
          f.phase = PHASE.RECOVER; f.phaseT = 0;
          this._beginSwingRecover(f);
        }
        break;
      case PHASE.RECOVER: {
        // _recoverPenalty: a beast whose lunge was DODGED is over-committed
        // and stays open longer — the evader's counter-window (see _applyHit).
        // _whiffT: a blow that touched nothing leaves him open a little longer.
        // W05: each move has its own recovery (moveTiming), and an evaded
        // thrust / heavy / kick over-commits (DUEL.overcommit, as _recoverPenalty).
        const base = (f._swingRec && f._move && !f.isBeast && f._move.recover !== undefined
          ? moveTiming(w, f._move).recover : w.recover) * (f._swingRec && giantSlow(f) ? DUEL.giantRecover : 1) *
          (f._swingRec && f._levelled ? DUEL.levelledRecover : 1);   // the levelled jab comes back quick (round 4, D4c)
        const rec = f._netRec ? FEEL.netHitRecover : base * (f.comboCount > 0 ? 1 - (w.comboBonus || 0) : 1) +
          (f._recoverPenalty || 0) + (f._swingRec ? f._whiffT : 0);
        if (f.phaseT >= rec) {
          f.phase = PHASE.IDLE; f.phaseT = 0; f.attackDir = null; f._recoverPenalty = 0; f._netRec = false;
          this._endChain(f);
        }
        break;
      }
      case PHASE.STAGGER:
        // Whatever put him here (a parry, a bind, an interrupt, a broken
        // guard) ended his chain: the next blow is a fresh opener.
        if (f.chain || f._swingRec) this._endChain(f);
        if (f.phaseT >= f.staggerT) { f.phase = PHASE.IDLE; f.phaseT = 0; f.react = null; }
        break;
      case PHASE.DODGE:
        if (f.phaseT >= (f.isBeast ? FEEL.beastDodgeDuration : FEEL.dodgeDuration)) { f.phase = PHASE.IDLE; f.phaseT = 0; f._roll = null; }
        break;
      default: break;
    }

    // --- intent ----------------------------------------------------------
    // ATTACK-CANCEL INTO GUARD. Raising the shield during your OWN windup
    // abandons the swing — the stamina is already spent, that is the price —
    // and the guard comes up this same tick. Without this, a fighter who
    // started a swing was locked out of defence for the entire windup+active
    // window, which is the measured reason a reactively-timed block could
    // never parry: the counter-blow resolved while your guard was down and
    // ungateable. Real swordplay abandons cuts into covers constantly.
    // W05 COMMIT POINTS (spec 4.4): the feint works only before half of a
    // light's or thrust's wind-up and 60% of a heavy's; after that the blow
    // is committed. A riposte cannot be abandoned. The stamina is not given
    // back and the next blow waits 0.2 s.
    const feintOk = !f._move || f._move.feint === undefined ||
      f.phaseT < this._windup(f) * f._move.feint;
    // SHIP PASS (S6): ATTACK OUT OF A HELD GUARD. A guard that was already held when the blow was
    // pressed does not cancel it (the screen lane: guard held + attack pressed threw the blow and took
    // it back on the next tick, 10 stamina for nothing on screen). The blow is thrown (the guard is
    // down for it, as for any blow); the feint is a NEW press of the guard during the wind-up.
    if (f._swingGuardHeld && !cmd.block) f._swingGuardHeld = false;
    if (cmd.block && f.phase === PHASE.WINDUP && !f.isBeast && !f._swingGuardHeld &&
        !f.shieldBroken && !f.guardBroken && feintOk) {
      // (round 4) how far his man stood beyond what the blow could still reach, when it was taken back
      const lt = f._lungeTarget;
      // (ship pass, S5) facts of the blow taken back, for a judge that measures the REAL distance at
      // the would-be impact: seconds of wind-up it still had, and how far it could still reach (its
      // strike range plus the lunge it had left), and whom it was aimed at
      const impactIn = +Math.max(0, this._windup(f) - f.phaseT).toFixed(4);
      const reachLeft = +(f._strike + Math.max(0, f._lungeCap - f._lungeDone)).toFixed(4);
      const aimedAt = lt ? lt.id : null;
      const beyond = lt && lt.alive ? +(Math.hypot(lt.x - f.x, lt.z - f.z) - f._strike - Math.max(0, f._lungeCap - f._lungeDone)).toFixed(3) : null;
      // ... and how far beyond it he will be at the impact if he keeps on as he is going (walking at
      // his speed, or finishing the quick-step he is in): the brain's abort is judged on this (round 4)
      let beyondAtImpact = null;
      if (lt && lt.alive) {
        const T = Math.max(0, this._windup(f) - f.phaseT);
        let px = lt.x, pz = lt.z;
        if (lt.phase === PHASE.DODGE && lt._dodgeLeft !== undefined) {
          const [ax, az] = dodgeAhead(lt, T); px += ax; pz += az;
        } else { px += (lt.vx || 0) * T; pz += (lt.vz || 0) * T; }
        beyondAtImpact = +(Math.hypot(px - f.x, pz - f.z) - f._strike - Math.max(0, f._lungeCap - f._lungeDone)).toFixed(3);
      }
      f.phase = PHASE.IDLE; f.phaseT = 0; f.attackDir = null; f._lungeTarget = null;
      this._endChain(f);
      f._feintLockT = DUEL.feintLock;
      f._guardTouched = true;     // the press did something (the feint): not a missed parry tap
      // why (round 4): "feint" | "abort" (an AI-only command field: the brain took back a blow whose man
      // walked out of its reach) | "guard" (a player's guard press)
      this.emit("cancel", { id: f.id, move: f._move ? f._move.id : null, why: cmd.cancelWhy || "guard", beyond, beyondAtImpact, impactIn, reach: reachLeft, target: aimedAt, seq: f.swingSeq });
    }

    // Blocking no longer requires a shield: a shieldless fighter raises a
    // WEAPON GUARD (blade/haft), which only stops a blow whose direction it
    // matches — see _applyHit. The t1 training bout issues rudis and no
    // shields to BOTH sides specifically to teach the guard, and the guard
    // verb being dead there locked novices out of the whole game (0/21 t1
    // wins, 70% of their deaths while holding the inert block).
    // !(netT>0): the catch STRIPS the guard — verification caught a netted
    // victim holding block through 94/94 entangled ticks and blocking the
    // netman's follow-up for zero, which made the catch nearly free against
    // exactly the turtling player the retiarius exists to punish.
    // !committed(): the first moments of a swing's recovery cannot be covered
    // (W04) — that window is what makes a whiff or a blocked chain-ender
    // punishable by someone who was waiting for it.
    // W05 THE PARRY'S RE-ARM (spec 3.5). A press of the guard key may parry
    // only if the key had been up for DUEL.parryRearm before it, so tapping
    // the guard over and over fishes for nothing; and a tap that is pressed
    // and released inside DUEL.missedParryTap with nothing arriving costs
    // DUEL.missedParryCost. (Read here as "the button was up 0.35 s" — the
    // spec's "guard must have been up for 350 ms" is about the key; a guard
    // held up for 350 ms is by definition a held block, not a parry.)
    const guardKey = !!cmd.block && !f.isBeast;
    if (guardKey && !f._guardCmd) {
      // cmd.plainGuard (the AI's late cover, ai.js DEFEND): a block, never a parry
      f._parryArmed = !cmd.plainGuard && this.time - f._guardReleaseAt >= DUEL.parryRearm - 1e-9;
      f._guardPressAt = this.time; f._guardTouched = f._feintLockT >= DUEL.feintLock - 1e-9;
    } else if (!guardKey && f._guardCmd) {
      f._guardReleaseAt = this.time;
      if (this.time - f._guardPressAt <= DUEL.missedParryTap + 1e-9 && !f._guardTouched) {
        this._spend(f, DUEL.missedParryCost, true);
        this.emit("parry_miss", { id: f.id });
      }
      f._parryArmed = false;
    }
    f._guardCmd = guardKey;
    const guardWanted = !!cmd.block && !f.isBeast && !f.shieldBroken &&
                 !f.guardBroken && !(f.netT > 0) &&
                 (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER);
    // kicked open (1.0 s) or beaten down by a heavy: the guard waits. (ROUND 4, D5: a flinch no
    // longer keeps the guard down for its first 0.15 s — it takes the next BLOW away, not the
    // cover; a chain landing on a man who cannot answer was the cause of the bursts.)
    const guardHeld = f._noGuardT > 0;
    f.blocking = guardWanted && !f.committed() && !guardHeld;
    f._guardPending = guardWanted && !f.blocking;
    if (cmd.blockDir) f.blockDir = cmd.blockDir;

    // THE NET CAST. Trident kits only — the retiarius's paired verb, and the
    // one mechanic the roster copy always promised. Long telegraphed windup
    // on its own clock (the fighter is two-handing the throw; canAct() gates
    // every other verb off while it winds), 8 s cooldown so each cast is a
    // commitment, resolution in _stepFighter's cast block above.
    if (cmd.net && !f.isBeast && f.weaponId === "trident" && f.canAct() &&
        !f.disarmed && (f.netCd || 0) <= 0) {
      f.netWindupT = FEEL.netWindup;
      f.netCd = FEEL.netCooldown;
      this.emit("net_throw", {
        id: f.id, x: f.x, z: f.z, facing: f.facing,
        reach: FEEL.netRange, arc: FEEL.netArc,
        windupT: FEEL.netWindup, team: f.team,
      });
    }

    // W05: 18 stamina, 26 for a second step inside 1.0 s; 0.12 s of
    // invulnerability (lights), while a thrust, heavy or kick is evaded by a
    // step begun anywhere inside its wind-up (_applyDuelHit). A beast's leap
    // keeps its 22 and 0.28 s.
    const stepCost = f.isBeast ? FEEL.beastDodgeStamina
      : (this.time - f._lastStepT < DUEL.stepRepeatWindow ? DUEL.stepStaminaRepeat : DUEL.stepStamina);
    if (cmd.dodge && f.canAct() && !f.committed() && f.stamina >= stepCost && !(f._flinchT > 0)) {
      f.phase = PHASE.DODGE; f.phaseT = 0;
      this._endChain(f);
      // (the roll: ROLL.iframes over the dive, the step's 0.12 s scaled with its length)
      f.iframes = f.isBeast ? FEEL.dodgeIFrames : ROLL.iframes;
      f._lastDodgeT = this.time;      // beasts honour the whole sidestep
      if (!f.isBeast) f._lastStepT = this.time;
      this._spend(f, stepCost);
      // THE QUICK-STEP (spec 4.2). Its direction is the movement input, as the
      // roll's was; no input is a step straight back. (The fallback used to
      // be taken per AXIS — `moveX || back.x`, `moveZ || back.z` — so a press
      // exactly along one world axis picked up the other axis from the
      // "straight back" vector and went diagonal. With the distance now
      // depending on the direction, that had to be the whole vector.)
      const hasMove = Math.hypot(cmd.moveX || 0, cmd.moveZ || 0) > 0.01;
      const dx = hasMove ? (cmd.moveX || 0) : -Math.sin(f.facing);
      const dz = hasMove ? (cmd.moveZ || 0) : -Math.cos(f.facing);
      const len = Math.hypot(dx, dz) || 1;
      let stepDist, stepT, kind;
      if (f.isBeast) {
        // A beast's leap aside is not a man's step: unchanged (W13).
        stepDist = FEEL.beastDodgeDistance * (f.mob.dodgeDistance / FOOTWORK.stepSide);
        stepT = FEEL.beastDodgeDuration; kind = "leap";
      } else {
        // How far, by direction relative to where he faces: 1.9 m to the
        // side, 1.6 m back, 1.4 m in, blended in between exactly as the
        // stance speeds are; then the loadout's own factor (load, Agility).
        const c = (dx * Math.sin(f.facing) + dz * Math.cos(f.facing)) / len;   // +1 in, -1 back
        const base = c >= 0
          ? FOOTWORK.stepSide + (FOOTWORK.stepIn - FOOTWORK.stepSide) * c
          : FOOTWORK.stepSide + (FOOTWORK.stepBack - FOOTWORK.stepSide) * -c;
        // THE ROLL: never longer than ROLL.maxDist (about 1.2 x the clip's own travel)
        stepDist = Math.min(ROLL.maxDist, base * (f.mob.dodgeDistance / FOOTWORK.stepSide));
        stepT = FEEL.dodgeDuration;
        kind = c > 0.5 ? "in" : c < -0.5 ? "back" : "side";
      }
      // (the mean velocity; a man's roll moves on its own curve: f._roll, the movement block)
      f._dodgeVX = (dx / len) * (stepDist / stepT);
      f._dodgeVZ = (dz / len) * (stepDist / stepT);
      f._dodgeDX = dx / len; f._dodgeDZ = dz / len;
      f._roll = f.isBeast ? null : rollPlanFor(stepDist);
      f._rollDist = stepDist;
      // The ground still to cover: the step ends ON its distance, whatever
      // the tick size (0.36 s is not a whole number of 60 Hz ticks, and at
      // constant velocity the last tick overshot by 2%).
      f._dodgeLeft = stepDist;
      // `step`, `dist` and `duration` let the view pick and time the step clip.
      f._lastStepKind = kind;
      // (roll: the view plays roll_fwd from ROLL.s0 to ROLL.s1 over `duration`, on the same plan)
      this.emit("dodge", { id: f.id, step: kind, dist: +stepDist.toFixed(3), duration: stepT, roll: !f.isBeast, s0: ROLL.s0, s1: ROLL.s1 });
    }

    // REFUSED-ACTION FEEDBACK. A press the stamina gate swallows must not be
    // silent — indistinguishable from a miss, it taught players the controls
    // were broken. One event; the shell pulses the bar and plays a dry click.
    if ((cmd.attack || cmd.kick) && f.isPlayer && f.alive && !f.canAttack() &&
        (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER) &&
        f.stamina < FEEL.minAttackStamina) {
      if (!f._refusedCd || f._refusedCd <= 0) {
        // (ship pass, S6) which blow was refused, so the HUD can say it ("no breath for a thrust")
        this.emit("refused", { id: f.id, what: "attack", move: this._pressedMove(f, cmd).id });
        f._refusedCd = 0.35;
      }
    }
    if (f._refusedCd) f._refusedCd -= dt;

    // A press of attack, heavy (K, which input.js also reports as attack) or
    // kick (E). Kick is its own field: it is not "attack" for anyone who
    // reads the command struct the old way.
    let wantsBlow = (cmd.attack || (cmd.kick && !f.isBeast)) && f.canAttack();
    // NO BLOW ON CREDIT (target-mode fix-up, 2026-12-01). A blow used to start
    // at 6 stamina whatever it cost, so a 16-point thrust put a man at -10 and a
    // masher swung on for ever at the slow arm's 1.25 x wind-up (measured: the
    // masher on t4 attacking at -9; a spent novice swinging, then caught in each
    // recovery). Spec 4.6's "your stamina runs dry" now holds: a man of any
    // side starts a blow only if he can pay for it; otherwise the press is
    // refused, with the same feedback as below 6. The riposte (6) is never
    // refused while its window is open: the parry paid for it.
    if (wantsBlow && !f.isBeast) {
      const chainNext = f.phase === PHASE.RECOVER && f._swingRec ? f.chain + 1 : 1;
      const kickP = !!cmd.kick;
      const ripP = !kickP && (f._riposteT || 0) > 0 && !!f._duelRiposte;
      const spentP = f.stamina < FEEL.exhaustedThreshold;
      const dirP = cmd.attackDir && w.dirs.includes(cmd.attackDir) ? cmd.attackDir : w.dirs[0];
      const mvP = resolveMove(w, dirP, chainNext, false, { kick: kickP, heavy: !kickP && !!cmd.heavy && !spentP, riposte: ripP, jump: !kickP && !!cmd.jump && f.armaturaId === "minotaur" && !spentP });
      if (!ripP && f.stamina < moveStamina(w, mvP) - 1e-9) {
        wantsBlow = false;
        if (f.isPlayer && (!f._refusedCd || f._refusedCd <= 0)) { this.emit("refused", { id: f.id, what: "attack", move: mvP.id }); f._refusedCd = 0.35; }
      }
    }
    if (wantsBlow) {
      const dir = cmd.attackDir && w.dirs.includes(cmd.attackDir) ? cmd.attackDir : w.dirs[0];
      // Lock the man this swing is aimed at, so the lunge has something to step
      // toward. Nearest hostile inside a generous commit cone — generous because
      // the player is choosing a target with a mouse, not a tracking reticle.
      f._lungeTarget = null;
      let best = Infinity;
      for (const t of this.fighters) {
        if (t === f || !t.alive || t.team === f.team) continue;
        const dx = t.x - f.x, dz = t.z - f.z;
        const d = Math.hypot(dx, dz);
        if (d > Math.max(w.reach * FEEL.lungeAcquireReach, 2.6)) continue;
        if (Math.abs(angleDelta(f.facing, Math.atan2(dx, dz))) > FEEL.lungeAcquireArc) continue;
        if (d < best) { best = d; f._lungeTarget = t; }
      }
      // WHICH MOVE THIS IS (W05). What was pressed and where it falls in the
      // chain pick the class (data/weapons.js resolveMove): E the kick, K the
      // heavy (none out of breath), any blow inside the riposte window his
      // own parry opened the riposte, J pushed at the target the thrust,
      // otherwise the next light of the chain. A blow started out of a
      // swing's recovery continues the chain; anything else opens a new one.
      // ROUND 4 (fourth pass, D6): THE KICK OPENS THE GUARD FOR THE BLOW THAT FOLLOWS IT. The man
      // whose guard his kick opened (this blow continues the kick's chain) cannot raise it again
      // until this blow has struck: kickNoGuard (1.0 s) was shorter than a polearm's 0.74 s follow-up
      // thrust after the kick's own recovery gap, so the "guaranteed light" met a raised guard.
      const kickOpened = !f.isBeast && f.phase === PHASE.RECOVER && f._swingRec && f._move && f._move.id === "kick" &&
        f._outcome && f._outcome.seq === f.swingSeq && f._outcome.kind === "opened" ? f._outcome.on : null;
      // SHIP PASS (S1): ... and the man an unguarded kick caught cannot PARRY the blow that follows it
      // (he can still hold a guard and block it, or step): the 0.25 s flinch is over before a 0.34 s
      // light can arrive, so the no-parry clock runs until this blow has struck
      const kickLanded = !f.isBeast && f.phase === PHASE.RECOVER && f._swingRec && f._move && f._move.id === "kick" &&
        f._outcome && f._outcome.seq === f.swingSeq && f._outcome.kind === "hit" ? f._outcome.on : null;
      f.chain = f.phase === PHASE.RECOVER && f._swingRec ? f.chain + 1 : 1;
      const spent = !f.isBeast && f.stamina < FEEL.exhaustedThreshold;
      const kick = !!cmd.kick && !f.isBeast;
      const riposte = !kick && !f.isBeast && (f._riposteT || 0) > 0 && !!f._duelRiposte;
      const mv = resolveMove(w, dir, f.chain, f.isBeast, { kick, heavy: !kick && !!cmd.heavy && !spent, riposte, jump: !kick && !f.isBeast && !!cmd.jump && f.armaturaId === "minotaur" && !spent });
      if (riposte) { f._riposteT = 0; f._poiseT = Math.max(f._poiseT || 0, 0.9); }
      f._move = mv;
      f._strike = strikeRange(w, mv) * (f.armaturaId === "minotaur" && mv.id !== "kick" ? DUEL.giantReach : 1);
      f._lungeCap = lungeCap(mv) * (f.armaturaId === "minotaur" ? DUEL.giantStride : 1);
      f._lungeDone = 0;
      // the rank's telegraph (AI-only: Brain sets _rankWindup; cmd.fast = an answer, thrown at full speed)
      f._tempoT = 0; f._levelled = false; f._delayT = 0; f._wuFloor = 0;   // (this blow's own, set below; _windup reads them)
      f._rankWU = f.isBeast ? 1 : (cmd.fast ? 1 : (f._rankWindup || 1));
      // ... and a telegraphed blow STEPS further in proportion (a slower wind-up with a longer step):
      // without it a man who simply walked back out of every stretched wind-up was never reached
      // (gregarius thraex: 33.6 lights a bout, 0.1 landed, against a 200 ms back-pedalling guard)
      f._teleRatio = 1;
      if (f._rankWU > 1) { const save = f._rankWU; f._rankWU = 1; const w1 = this._windup(f); f._rankWU = save; f._teleRatio = this._windup(f) / Math.max(1e-6, w1); }
      f._lungeCap *= f._teleRatio;
      // ROUND 4 (fourth pass, D1b): THE AI VARIES ITS RHYTHM. cmd.tempo (AI-only, from veteranus up)
      // adds up to DUEL_RANK.tempo s to this wind-up from its first frame: it is in the swing event's
      // windupT, so the fan the player reads fills to the real impact; a hand that presses a fixed
      // time after every wind-up begins (no read) no longer lands in the parry window. Like the
      // telegraph, the added time is committed (counted in _teleRatio).
      // (not on an answer — cmd.fast: tried in the fourth pass, it made the fixed-rhythm guard BETTER,
      // delayparry v1 9 -> 17 of 30, and is reverted; round4_log L18b)
      f._tempoT = !f.isBeast && !cmd.fast && cmd.tempo > 0 && mv.id !== "kick" && mv.id !== "riposte" ? Math.min(0.3, cmd.tempo) : 0;
      // ROUND 4 (fourth pass, D4c): THE LEVELLED POINT. A polearm thrust started from guard (not out
      // of a chain or a recovery) at a man who is walking onto it, already inside the point's strike
      // range, needs no draw: the point is out. Wind-up x DUEL.levelledJab, no telegraph, no tempo,
      // a short lunge. It is the spear's stop-hit (and on a closing man it impales: stagger + push).
      f._levelled = false;
      if (!f.isBeast && w.kind === "polearm" && mv.id === "thrust" && f.phase === PHASE.IDLE && f._lungeTarget) {
        const lt = f._lungeTarget, ddx = f.x - lt.x, ddz = f.z - lt.z, dd = Math.hypot(ddx, ddz) || 1;
        const closing = ((lt.vx || 0) * ddx + (lt.vz || 0) * ddz) / dd;
        // (ship pass, S2: the point is levelled at a man still out at the point — not inside 55% of the
        // reach, even for the trident, whose fork now strikes there at full weight but at its own speed)
        if (closing >= DUEL.impaleClosing && dd <= f._strike + DUEL.levelledSlack && dd >= w.reach * MEASURE.polearmCloseFraction) {
          f._levelled = true; f._tempoT = 0;
          // V71 RULES LANE (2026-12-08): A LOW RANK LEVELS HIS POINT SLOWLY. With DUEL.levelledTele the jab keeps
          // his rank's telegraph (tiro x1.9, gregarius x1.75, at most +telegraphMax s: about 0.5 s instead of
          // 0.26 s with the hasta), so a man who sees it can guard it; from veteranus up it is nearly unchanged.
          // It was the 'normal' first card's wall: no 300-400 ms guard could meet a 0.26 s point (t4, g4).
          if (DUEL.levelledTele && f._rankWU > 1) f._levelledSlow = true;
          else { f._rankWU = 1; f._teleRatio = 1; f._levelledSlow = false; }
          f._lungeCap = Math.min(f._lungeCap, DUEL.levelledLunge);
        }
      }
      if (f._tempoT > 0) { const save = f._tempoT; f._tempoT = 0; const w1 = this._windup(f); f._tempoT = save; const r = this._windup(f) / Math.max(1e-6, w1); f._teleRatio *= r; f._lungeCap *= r; }
      // FINISH LANE (2026-12-07): "TIRO - FORGIVING" GIVES A MAN TIME TO SEE IT COMING. On the easy
      // setting an enemy's OPENING blow (not an answer: cmd.fast) winds up at least Match's
      // DIFFICULTY.easyMinWindup s, so a guard raised on sight (a person's 300-400 ms) is in time.
      // The added time is readable, committed time like the rank telegraph (counted in _teleRatio:
      // a blow into it does not interrupt him, and his step stretches with it).
      f._wuFloor = !f.isBeast && !cmd.fast && !f._levelled && mv.id !== "riposte" && (f._diffMinWU || 0) > 0 ? f._diffMinWU : 0;
      // V71 RULES LANE (2026-12-08): ... AND THE LEVELLED POINT TOO. On the easy setting the spearman's levelled
      // jab (an answer, 0.26 s with the hasta) winds up at least Match's DIFFICULTY.easyLevelledWindup s. It was
      // the first card's main source of damage for every player who walks in to cut and then GUARDS what he
      // sees (t4, easy, per bout: 57 of the honest player's 70 damage taken, 35 of the clicker's 54; v71_diag):
      // a guard on sight could never meet it, so on the spear defence paid less than clicking. The floor is
      // readable, committed time; the point is already levelled, so the jab's short lunge is not stretched.
      if (f._levelled && (f._diffMinWULev || 0) > 0) f._wuFloor = f._diffMinWULev;
      if (f._wuFloor > 0) { const save = f._wuFloor; f._wuFloor = 0; const w1 = this._windup(f); f._wuFloor = save; const r = this._windup(f) / Math.max(1e-6, w1); f._teleRatio *= r; if (!f._levelled) f._lungeCap *= r; }
      // the delayed blow (an AI-only command field; input.js never sets it)
      f._delayT = !f.isBeast && cmd.delay > 0 && mv.id !== "kick" && mv.id !== "riposte" ? Math.min(0.3, cmd.delay) : 0;
      f._delayShown = false;
      f._lungeFX = Math.sin(f.facing); f._lungeFZ = Math.cos(f.facing);
      f._swingRec = false;
      f._swingTouched = false;
      f.phase = PHASE.WINDUP; f.phaseT = 0;
      f._windupStartT = this.time;
      f._swingGuardHeld = !!cmd.block && !f.isBeast;   // (ship pass, S6: a held guard does not take this blow back)
      // hold-to-heavy: the press that started this light is still down
      f._holdHeavy = !f.isBeast && mv.id === "light" && !!cmd.attackHeld && !cmd.heavy;
      // Monotonic per-swing id. Defenders latch their block/dodge decision to
      // this so they react ONCE per incoming attack instead of re-rolling every
      // tick of the windup — see the reactive layer in ai.js.
      f.swingSeq = (f.swingSeq || 0) + 1;
      // The line (spec 3.1: kept only for zone, hit reaction and blood): the
      // move's own side; the command's for a beast.
      f.attackDir = f.isBeast ? dir : this._moveDir(mv, dir);
      f._cmdDir = dir;   // the line as commanded (round 4: the zone of a man's blow on a beast)
      this._spend(f, moveStamina(w, mv) * (f._levelled ? DUEL.levelledStamina : 1));   // a poke from guard costs less (round 4, D4c)
      // Out of breath: the arm is slow (4.6). Latched for this swing so the
      // telegraph, the AI's read of it and the phase clock all agree.
      f._windupMult = !f.isBeast && f.stamina < FEEL.exhaustedThreshold ? STAMINA.exhaustedWindup : 1;
      if (kickOpened) {
        const tg = this.get(kickOpened);
        if (tg && tg.alive && (tg._noGuardT || 0) > 0) tg._noGuardT = Math.max(tg._noGuardT, this._windup(f) + this._active(f) + 0.05);
      }
      if (kickLanded) {
        const tg = this.get(kickLanded);
        if (tg && tg.alive && (tg._noParryT || 0) > 0) tg._noParryT = Math.max(tg._noParryT, this._windup(f) + this._active(f) + 0.05);
      }
      f._kickFollow = kickOpened || kickLanded ? { id: kickOpened || kickLanded, seq: f.swingSeq } : null;
      this._emitSwing(f, false);
    }

    // --- movement --------------------------------------------------------
    let vx = 0, vz = 0;
    if (f.phase === PHASE.DODGE && f._roll) {
      // THE ROLL: this tick covers the plan's share between phaseT and phaseT + dt (the clip's own
      // ground speed); it ends exactly on its distance
      const D = FEEL.dodgeDuration, a = rollAt(f._roll, f.phaseT / D), b = rollAt(f._roll, Math.min(1, (f.phaseT + dt) / D));
      const step = Math.max(0, b - a) * f._rollDist;
      if (dt > 0) { vx = f._dodgeDX * step / dt; vz = f._dodgeDZ * step / dt; }
      f._dodgeLeft = f._rollDist * (1 - b);
    } else if (f.phase === PHASE.DODGE) {
      const sp = Math.hypot(f._dodgeVX, f._dodgeVZ);
      const k = sp > 1e-6 && dt > 0 ? Math.min(1, (f._dodgeLeft ?? Infinity) / (sp * dt)) : 0;
      vx = f._dodgeVX * k; vz = f._dodgeVZ * k;
      if (f._dodgeLeft !== undefined) f._dodgeLeft = Math.max(0, f._dodgeLeft - sp * k * dt);
    } else if (f.phase === PHASE.WINDUP || f.phase === PHASE.ACTIVE) {
      // ATTACK LUNGE — step INTO the blow.
      //
      // Velocity used to be computed only for IDLE/RECOVER/DODGE, so the moment
      // a fighter committed to a swing they were rooted to the spot for the
      // whole windup and active window while the defender walked freely
      // backwards. Measured over the tutorial bout with a player that always
      // faces, always closes and always swings in range:
      //
      //   gladius reach            1.35 m
      //   distance at commit       1.46 m average
      //   distance at ACTIVE       1.09 m BEYOND reach, average
      //   active frames unreachable  67%   (0% ever fell outside the arc)
      //   swings landing              6 of 30
      //   result                      0 wins in 6, player dead every time,
      //                               opponent losing 32 of 96 hp
      //
      // The arc was never the problem and neither was target selection: the
      // enemy simply opened a metre of gap during a windup the attacker could
      // not answer. A step-and-cut closes it. Capped at 80% of reach so a lunge
      // never walks through the man it is aimed at.
      //
      // W04 — THE LUNGE IS A STEP, NOT A CHASE. The pursuit above ran the
      // attacker at 95% of walking speed until he stood at 80% of reach
      // (1.08 m for a gladius), which is how two men ended every exchange
      // inside each other. A man's lunge now covers a capped distance from
      // the move table (0.55 m for a light), shaped over the wind-up, and
      // stops with the target at 92% of the move's strike range.
      //
      // The spec computes the step ONCE, at the start of the wind-up. That
      // re-creates the measured failure in the block above: any defender who
      // walks backwards on seeing the wind-up is out of range of every light
      // (1.5 m/s x 0.39 s = 0.58 m; the light's margin is 0.12 m). So the
      // step is re-aimed every tick at where the target IS, still bounded by
      // the same cap and the same curve: backing away costs the attacker his
      // whole lunge instead of costing him nothing, and the ground he covers
      // is never more than the legs can cover.
      const t = f._lungeTarget;
      const mv = f._move;
      if (mv && !mv.pursuit) {
        const u = f.phase === PHASE.ACTIVE ? 1 : f.phaseT / Math.max(0.01, this._windup(f));
        const room = f._lungeCap * lungeCurve(mv, u) - f._lungeDone;
        if (room > 1e-6) {
          let step = 0, ux = f._lungeFX, uz = f._lungeFZ;
          if (t && t.alive) {
            const dx = t.x - f.x, dz = t.z - f.z;
            const d = Math.hypot(dx, dz);
            const stop = Math.max(f._strike * MEASURE.lungeStop, this._pairFloor(f, t, true));
            if (d > stop && d > 1e-4) { step = Math.min(room, d - stop); ux = dx / d; uz = dz / d; }
          } else if (f._lungeDone < f._lungeCap * MEASURE.lungeNoTarget) {
            step = Math.min(room, f._lungeCap * MEASURE.lungeNoTarget - f._lungeDone);
          }
          if (step > 0) {
            f._lungeDone += step;
            vx = ux * step / Math.max(dt, 1e-4); vz = uz * step / Math.max(dt, 1e-4);
          }
        }
      } else if (t && t.alive) {
        // A beast's charge: the older pursuit, unchanged.
        const dx = t.x - f.x, dz = t.z - f.z;
        const d = Math.hypot(dx, dz);
        const stop = f.weapon.reach * FEEL.lungeStopFraction;
        if (d > stop && d > 1e-4) {
          const sp = Math.min(f.currentSpeed() * FEEL.lungeSpeedMult, (d - stop) / Math.max(dt, 1e-3));
          vx = (dx / d) * sp; vz = (dz / d) * sp;
        }
      }
    } else if (f.phase === PHASE.IDLE || f.phase === PHASE.RECOVER) {
      const mx = cmd.moveX || 0, mz = cmd.moveZ || 0;
      const len = Math.hypot(mx, mz);
      // FOOTWORK (W04, spec 4.2). Everyone used to move at one speed, 4.4 m/s
      // unloaded, in every direction: the whole reach of a gladius crossed in
      // 0.3 s, so "in range or out of it" was never a decision a person could
      // make. Inside the engagement radius of a hostile a man is in guard
      // stance — 1.9 forward, 1.6 sideways, 1.5 back — and only outside it
      // does he run. The blend between the two is eased so nobody snaps.
      const engaged = !f.isBeast && this._hostileWithin(f, MEASURE.engageRadius, !DUEL.beastStance) &&
        !(len > 0.01 && this._runningDown(f, mx / len, mz / len));
      const want = engaged ? 0 : 1;
      const k = dt / FOOTWORK.runEase;
      f._run = f._run < want ? Math.min(want, f._run + k) : Math.max(want, f._run - k);
      f.running = !f.isBeast && f._run > 0.5;
      if (len > 0.01) {
        let sp;
        if (f.isBeast) {
          sp = f.currentSpeed();                         // beasts: unchanged
        } else {
          // currentSpeed() carries load, attributes, exhaustion, leg wounds
          // and the net; as a share of the naked 4.4 m/s it is the load factor.
          const load = f.currentSpeed() / FOOTWORK.baseMoveSpeed;
          const c = (mx * Math.sin(f.facing) + mz * Math.cos(f.facing)) / len;   // +1 forward, -1 back
          // (ship pass, S2: an armatura may give ground faster — the retiarius, ARMATURAE.footBack)
          const back = (f.armaturaId && ARMATURAE[f.armaturaId] && ARMATURAE[f.armaturaId].footBack) || FOOTWORK.back;
          const stance = c >= 0
            ? FOOTWORK.strafe + (FOOTWORK.forward - FOOTWORK.strafe) * c
            : FOOTWORK.strafe + (back - FOOTWORK.strafe) * -c;
          sp = (stance + (FOOTWORK.run - stance) * f._run) * load;
        }
        if (f.blocking) sp *= f.isBeast ? 0.45 : FOOTWORK.guardHeld;   // shield walk
        if (f.phase === PHASE.RECOVER) sp *= FOOTWORK.recovering;
        if (f.netWindupT > 0) sp *= 0.5;                 // casting is a commitment
        vx = (mx / len) * sp; vz = (mz / len) * sp;
      }
    }
    // A reel's stumble or a kick's shove carries him whatever he is doing.
    if (f._pushT > 0) {
      const k = Math.min(dt, f._pushT);
      vx += f._pushVX * k / Math.max(dt, 1e-6); vz += f._pushVZ * k / Math.max(dt, 1e-6);
      f._pushT = Math.max(0, f._pushT - dt);
    }
    f.vx = vx; f.vz = vz;
    f.x += vx * dt; f.z += vz * dt;
    f.speed = Math.hypot(vx, vz);

    // Keep everyone on the sand.
    const c = clampToEllipse(f.x, f.z, this.arena.playable.a, this.arena.playable.b);
    f.x = c.x; f.z = c.z;

    // --- facing ----------------------------------------------------------
    if (cmd.face !== undefined && cmd.face !== null) {
      const d = angleDelta(f.facing, cmd.face);
      // A net cast commits the body like a swing does: the same 0.35x turn
      // damp applies while the mesh is in the air (verification measured a
      // full-rate chasing caster tracking a dodging target through his own
      // windup — radial retreat still beats it, but the cone the telegraph
      // paints must be roughly the cone that resolves).
      const committed = f.phase === PHASE.WINDUP || f.netWindupT > 0;
      // ROUND 4 (D4a): a thrust or a heavy TRACKS its man (full turn) until DUEL.trackUntil s
      // before it is released, then its line is locked: an early side-step is followed, a late
      // one (a read) leaves the point in the sand.
      let k = committed ? 0.35 : 1;
      if (f.phase === PHASE.WINDUP && !f.isBeast && f._move && (f._move.id === "thrust" || f._move.id === "heavy" || f._move.id === "jump")) {
        k = f.phaseT < this._windup(f) - DUEL.trackUntil ? 1 : 0;
      } else if (f.phase === PHASE.WINDUP && !f.isBeast && f._move && f._move.windup !== undefined) {
        // round 4: a cut follows its man all the way (spec 4.5: "against lights the step has 0.12 s of
        // invulnerability and otherwise only works by leaving range") — a side-step out of the arc
        // used to dodge every slow, telegraphed light; only the thrust, heavy and jump lock their line
        k = 1;
      }
      const maxTurn = f.mob.turnRate * dt * k;
      f.facing += clamp(d, -maxTurn, maxTurn);
    }
  }

  /** The move a press would throw right now (for the 'refused' event; ship pass S6). */
  _pressedMove(f, cmd) {
    const w = f.weapon;
    const chainNext = f.phase === PHASE.RECOVER && f._swingRec ? f.chain + 1 : 1;
    const kick = !!cmd.kick && !f.isBeast;
    const spent = f.stamina < FEEL.exhaustedThreshold;
    const dir = cmd.attackDir && w.dirs.includes(cmd.attackDir) ? cmd.attackDir : w.dirs[0];
    return resolveMove(w, dir, chainNext, f.isBeast, { kick, heavy: !kick && !!cmd.heavy && !spent, riposte: false, jump: false }) || MOVE_CLASSES.light;
  }

  /** Windup, lengthened by arm wounds — a cut arm is a slower arm. */
  /** V71: has this man (the player on 'easy': Match sets _coverWindow) gone without guarding or rolling for
   *  longer than his cover window? Holding the guard key counts as covering the whole time it is held. */
  _uncovered(f) {
    if (!(f._coverWindow > 0) || f._guardCmd) return false;
    const last = Math.max(f._guardPressAt ?? -99, f._lastDodgeT ?? -99, f._coverSince ?? -99);
    const out = this.time - last > f._coverWindow;
    if (!out) f._uncoveredShown = false;
    return out;
  }

  _windup(f) {
    // Skill shortens the wind; a cut arm lengthens it.
    const skill = f.mods ? f.mods.windup : 1;
    // W05: each move has its own wind-up (spec 4.4, scaled by the weapon).
    const base = !f.isBeast && f._move && f._move.windup !== undefined ? moveTiming(f.weapon, f._move).windup : f.weapon.windup;
    // ROUND 4 (D8a): low ranks TELEGRAPH — an AI man's wind-up x his rank's multiplier
    // (Brain sets f._rankWindup: tiro 1.5 ... champion 1.0); the player's is 1.
    // ROUND 4 (D1b): a DELAYED blow adds its hold once the hold has begun (what the screen shows).
    const hold = !f.isBeast && f._delayT > 0 && f.phase === PHASE.WINDUP && f._delayShown ? f._delayT : 0;
    const w0 = base * skill * (1 + clamp(f.wounds.arms * 0.18, 0, 0.6)) *
      (f._windupMult || 1) *                   // x1.25 on a swing started out of breath
      (!f.isBeast && f._levelled ? DUEL.levelledJab : 1);   // the levelled point (round 4, D4c)
    // the telegraph adds (multiplier - 1) x the wind-up, but never more than DUEL.telegraphMax s:
    // a readable blow, not a 1.3 s trident poke that anyone walks away from
    const rk = f.isBeast ? 1 : (f._rankWU ?? f._rankWindup ?? 1);
    // (ship pass, S3a: an "easy" enemy's wind-ups are a little longer — Match sets _diffWindup)
    const wu = (w0 + Math.min(w0 * (rk - 1), DUEL.telegraphMax) + (f.isBeast ? 0 : f._tempoT || 0)) * (f._diffWindup || 1);
    // (finish lane: the easy setting's floor under an opener's wind-up, set per blow at its start)
    return (!f.isBeast && f._wuFloor > 0 ? Math.max(wu, f._wuFloor) : wu) + hold;
  }

  /** The strike window of the blow in flight (W05: per move). */
  _active(f) {
    return !f.isBeast && f._move && f._move.active !== undefined ? moveTiming(f.weapon, f._move).active : f.weapon.active;
  }

  /** The zone line a move strikes on (spec 3.1: side is kept for zone, reaction, blood). */
  _moveDir(mv, dir) {
    if (!mv || mv.side === undefined) return dir;
    if (mv.side === "straight") return mv.id === "kick" ? DIR.THRUST : DIR.THRUST;
    if (mv.side === "overhead") return DIR.HIGH;
    return mv.side === "r2l" ? DIR.RIGHT : DIR.LEFT;
  }

  /** The `swing` event: one per blow, and again (upgrade: true) when a light becomes the heavy. */
  _emitSwing(f, upgrade) {
    const sw = f.weapon;
    const mv = f._move;
    const tm = !f.isBeast && mv && mv.windup !== undefined ? moveTiming(sw, mv) : null;
    this.emit("swing", {
      id: f.id, dir: f.attackDir, weapon: f.weaponId,
      x: f.x, z: f.z, facing: f.facing,
      // `reach` is the STRIKE RANGE of this move (weapon reach x the class
      // factor; a kick's is fixed): it is what _resolveSwing tests, so the fan
      // the view draws from it is still the hitbox.
      reach: f._strike,
      move: mv ? mv.id : null, slot: mv && mv.slot ? mv.slot : null, side: mv && mv.side ? mv.side : null,
      chain: f.chain, lunge: f._lungeCap, upgrade: !!upgrade,
      arc: mv && mv.arc !== undefined ? mv.arc : (sw.arc !== undefined ? sw.arc : (sw.kind === "polearm" ? 0.35 : 0.62)),
      cleave: mv && mv.id === "kick" ? 1 : (sw.cleave || 1),
      // The GROUND TELEGRAPH runs off this event: it needs the real windup
      // (skill/wound-modified) and active window so its fill sweep lands
      // exactly when the blow does. The telegraph IS the hitbox — same
      // reach, same half-angle — so what the player learns is the truth.
      // On an upgrade, windupT is the heavy's whole wind-up counted from the
      // ORIGINAL press, and `elapsed` is how much of it has already gone.
      windupT: this._windup(f),
      elapsed: upgrade ? +f.phaseT.toFixed(3) : 0,
      activeT: tm ? tm.active : sw.active,
      // (event only, read by the view: the levelled jab's quick recovery and the giant's slow one)
      recoverT: (tm ? tm.recover : sw.recover) * (!f.isBeast && f._levelled ? DUEL.levelledRecover : 1) * (giantSlow(f) ? DUEL.giantRecover : 1),
      // (ship pass, S1/S6) no guard press can parry this blow: every kick, and every blow of the giant
      // (his sweeps and his leap: _applyDuelHit's giantSweep rule)
      unparryable: !f.isBeast && !!mv && (mv.id === "kick" || f.armaturaId === "minotaur"),
      team: f.team,
    });
  }

  /**
   * REEL (spec 4.7): parried, guard broken, kicked on the guard, a heavy on a
   * spent man. A STAGGER with a stumble back; after it he cannot be reeled
   * again for DUEL.reelImmunity (one follow-up, never a lock). Returns false
   * when he is still immune (the caller falls back to a flinch).
   */
  _reel(f, t, from, kind = "reel", stumble = DUEL.reelStumble, over = null) {
    if (this.time < f._reelImmuneUntil) return false;
    f.phase = PHASE.STAGGER; f.phaseT = 0; f.staggerT = t;
    f.react = kind;
    f.blocking = false;
    f._reelImmuneUntil = this.time + t + DUEL.reelImmunity;
    f._staggerImmuneUntil = this.time + t + DUEL.staggerImmunity;
    f._holdHeavy = false;
    if (from && stumble > 0) this._push(f, from, stumble, over ?? Math.max(0.2, t * 0.5));
    // (ship pass, S6: the duration is `dur`; `t` stays the event's timestamp)
    this.emit("react", { id: f.id, kind: "reel", why: kind, dur: t, side: null, by: from ? from.id : null });
    return true;
  }

  /** Drive a man `dist` metres straight away from `from` over `over` seconds. */
  _push(f, from, dist, over) {
    const dx = f.x - from.x, dz = f.z - from.z, d = Math.hypot(dx, dz) || 1;
    f._pushT = over; f._pushVX = (dx / d) * dist / over; f._pushVZ = (dz / d) * dist / over;
  }

  /** FLINCH (spec 4.7): 0.25 s without a blow, the guard back after 0.15 s. */
  _flinch(f, by, side, why = "hit") {
    f._flinchT = Math.max(f._flinchT || 0, DUEL.flinch);
    // why (finish lane, 2026-12-07; the contract says every react carries one): "hit" for an ordinary
    // blow that landed, "kicked" for a boot (guarded or not)
    this.emit("react", { id: f.id, kind: "flinch", why, dur: DUEL.flinch, side: side || null, by: by ? by.id : null });
  }

  /** Take stamina and start the regeneration delay (4.6). */
  _spend(f, amount, floorAtZero = false) {
    // A blow thrown on the last of his breath puts him in debt (below zero),
    // as it always has; only the bind's cost stops at empty.
    f.stamina = floorAtZero ? Math.max(0, f.stamina - amount) : f.stamina - amount;
    if (!f.isBeast) f._regenDelay = STAMINA.regenDelay;
  }

  /** The chain is over: the next blow is an opener at the opener's price. */
  _endChain(f) {
    f.chain = 0; f._chainEnded = false; f._swingRec = false;
    f._commitT = 0; f._chainGapT = 0; f._whiffT = 0; f._chainWinT = 0;
  }

  /**
   * A swing has finished its strike and starts to recover. What the recovery
   * allows comes from the move: how long he is committed, when the next blow
   * of the chain may start, whether a chain continues at all. A blow that
   * touched nothing — not a body, a guard or a blade — costs a little more.
   */
  _beginSwingRecover(f) {
    f._swingRec = true;
    if (f.isBeast || !f._move) { f._commitT = 0; f._chainGapT = 0; f._whiffT = 0; f._chainEnded = false; return; }
    const mv = f._move;
    const scale = f.weapon.recover / STAMINA.baseRecover * (giantSlow(f) ? DUEL.giantRecover : 1) * (f._levelled ? DUEL.levelledRecover : 1);
    f._whiffT = f._swingTouched ? 0 : STAMINA.whiffRecover;
    if (!f._swingTouched && !(f._outcome && f._outcome.seq === f.swingSeq)) {
      f._outcome = { seq: f.swingSeq, kind: "whiff", move: mv.id, on: null, t: this.time };
      // (ship pass, S1) a kick that reached nobody: the only 'kick_whiff' there is now
      if (mv.id === "kick") this.emit("kick_whiff", { attacker: f.id, target: f._lungeTarget ? f._lungeTarget.id : null });
      // (v72) A NEAR MISS: the blow touched nothing, but the man it was thrown at was within NEAR_MISS.gap m
      // beyond its strike range, or inside it and within NEAR_MISS.arc rad outside its arc (he slipped aside).
      // An event for the view (CLOSE CALL, the crowd); no rule reads it.
      const lt = f._lungeTarget;
      if (lt && lt.alive && !lt.isBeast && Number.isFinite(f._missGap ?? Infinity)) {
        const arcMiss = f._missGap <= 0 && Number.isFinite(f._missArc ?? Infinity);
        if ((f._missGap > 0 && f._missGap <= NEAR_MISS.gap) || (arcMiss && f._missArc <= NEAR_MISS.arc)) {
          const rolled = (lt._lastDodgeT ?? -99) >= (f._windupStartT ?? this.time) - 0.05;
          this.emit("near_miss", { attacker: f.id, target: lt.id, move: mv.id, how: arcMiss ? "arc" : "range",
            gap: +(arcMiss ? 0 : f._missGap).toFixed(3), arc: arcMiss ? +f._missArc.toFixed(3) : null,
            rolled, since: rolled ? +(this.time - lt._lastDodgeT).toFixed(3) : null,
            // lead: s from his roll's start to the blade's arrival (the strike's first tick): small = a late roll
            lead: rolled ? +((f._activeStartT ?? this.time) - lt._lastDodgeT).toFixed(3) : null });
        }
      }
    }
    f._commitT = mv.commit * scale + (f._swingTouched ? 0 : STAMINA.whiffCommit);
    f._chainGapT = mv.chainGap * scale + f._whiffT;
    // W05: the chain window (spec 3.5): the next blow must start by here.
    f._chainWinT = mv.chainWindow ? mv.chainWindow * scale + f._whiffT : 0;
    const max = f.weapon.kind === "dual" ? STAMINA.maxChainDual : STAMINA.maxChain;
    f._chainEnded = !!mv.endsChain || f.chain >= max;
  }

  /** Is any living hostile within `r` metres of this fighter? */
  /**
   * Is he running a man down? (sim3; see MEASURE.chaseFrom.) True when the
   * nearest hostile man is further than chaseFrom, inside the engagement
   * radius, walking away and really getting away faster than chaseAwaySpeed,
   * and this man's own walk points at him.
   */
  _runningDown(f, ux, uz) {
    let h = null, hd = Infinity;
    for (const o of this.fighters) {
      if (o === f || !o.alive || o.team === f.team || o.isBeast) continue;
      const d = Math.hypot(o.x - f.x, o.z - f.z);
      if (d < hd) { hd = d; h = o; }
    }
    if (!h || hd <= MEASURE.chaseFrom || hd > MEASURE.engageRadius) return false;
    const nx = (h.x - f.x) / hd, nz = (h.z - f.z) / hd;
    if (ux * nx + uz * nz < 0.7) return false;
    // He must be WALKING away (his own feet) and really GETTING away (where he
    // went, after walls and bodies): a man backing into the wall walks but
    // does not get away; a man carried along by something else does not walk.
    const walks = (h.vx || 0) * nx + (h.vz || 0) * nz;
    const gets = (h._realVX || 0) * nx + (h._realVZ || 0) * nz;
    return Math.min(walks, gets) >= MEASURE.chaseAwaySpeed;
  }

  _hostileWithin(f, r, menOnly = false) {
    for (const o of this.fighters) {
      if (o === f || !o.alive || o.team === f.team || (menOnly && o.isBeast)) continue;
      if (Math.hypot(o.x - f.x, o.z - f.z) <= r) return true;
    }
    return false;
  }

  /**
   * How close these two may stand right now, centre to centre.
   *
   * Bodies always keep their collision radii. Two HOSTILE MEN also keep the
   * measure: the rest floor when neither is attacking, the attack floor while
   * either is between the start of a wind-up and a moment into his recovery,
   * and in between a floor that grows back from one to the other at
   * MEASURE.easeOutSpeed — which is how the pair is eased apart after a
   * strike instead of being snapped. Allies and beasts keep only the radii
   * (group fights and beasts are W13).
   *
   * @param {boolean} attacking treat `a` as attacking (for his own lunge stop)
   */
  _pairFloor(a, b, attacking = false) {
    const body = a.radius + b.radius;
    if (a.team === b.team) return body;
    if (a.isBeast || b.isBeast) {
      // (finish lane) a beast IN ITS POUNCE (wind-up or strike) keeps MEASURE.beastFloor from the man: at the two
      // collision radii (~0.8 m) the leopard's leap landed inside him. At rest both keep their bodies, as before.
      const bst = a.isBeast ? a : b;
      const pouncing = !(a.isBeast && b.isBeast) && (bst.phase === PHASE.WINDUP || bst.phase === PHASE.ACTIVE);
      return pouncing ? Math.max(body, MEASURE.beastFloor ?? body) : body;
    }
    if ((MEASURE.rollFloor || 0) > 0 && ((a.phase === PHASE.DODGE && a._roll) || (b.phase === PHASE.DODGE && b._roll))) return Math.max(body, MEASURE.rollFloor);   // (finish lane)
    const since = attacking ? 0 : Math.min(a._sinceAtk, b._sinceAtk);
    const floor = Math.min(MEASURE.restFloor, MEASURE.attackFloor + MEASURE.easeOutSpeed * since);
    return Math.max(body, floor);
  }

  /**
   * During the ACTIVE window, test the arc in front of the attacker.
   * Uses a cone (reach + half-angle) rather than a swept capsule: cheap,
   * deterministic, and at these ranges indistinguishable in play.
   */
  _resolveSwing(attacker, dt) {
    const w = attacker.weapon;
    // The STRIKE RANGE of this move (weapon reach x its class factor, set
    // when the swing began): the distance at which the blow connects.
    const reach = attacker._move ? attacker._strike : w.reach;

    // --- STEEL MEETS STEEL -------------------------------------------------
    //
    // Two committed attacks arriving together CLASH: both blades stop, both
    // fighters rebound, nobody takes a wound. Without this, simultaneous
    // swings passed through each other and both landed — two men occupying
    // the same tempo traded clean hits, which never happens with real weapons:
    // the blades meet first. This is also what puts the sword-on-sword CLANG
    // and spark in the fight, which the game had only for shields.
    //
    // Deterministic — no rng. Conditions: both mid-attack (the other in
    // ACTIVE, or past 60% of windup — a blade already travelling), mutually
    // in range, and mutually facing. Beasts never clash; a lion has no blade
    // to bind. The mutual STAGGER is the latch: both leave ACTIVE, so one
    // clash resolves exactly once per pair of swings.
    if (!attacker.isBeast && !(attacker._move && attacker._move.id === "kick")) {
      for (const other of this.fighters) {
        if (other === attacker || !other.alive || other.isBeast) continue;
        if (other._move && other._move.id === "kick") continue;   // a leg does not bind a blade
        if (other.team === attacker.team) continue;
        // A pair that just clashed does not clash again immediately — the next
        // exchange RESOLVES. Without this cooldown two fighters with identical
        // weapon timing phase-lock: swing together, bind, stagger the same
        // duration, swing together again, forever. probe_match caught p3 Sine
        // Missione stalled at 240 s with nobody able to land a blow.
        if (this.time - (attacker._lastClashT ?? -9) < FEEL.clashCooldown) break;
        if (this.time - (other._lastClashT ?? -9) < FEEL.clashCooldown) continue;
        // ROUND 4 (fourth pass): a blade that has already LANDED on this man in this swing is in his
        // body, not in the air: it cannot bind his blow (nor his landed blade mine). The bind used to
        // fire on the tick after a hit and erase the victim's committed blow, so a fast blow into a
        // slow committed one won the exchange outright instead of trading (inclick g4: 11 hits to 0).
        if ((attacker._hitThisSwing && attacker._hitThisSwing.has(other.id)) ||
            (other._hitThisSwing && other.phase === PHASE.ACTIVE && other._hitThisSwing.has(attacker.id))) continue;
        const mid = other.phase === PHASE.ACTIVE ||
          (other.phase === PHASE.WINDUP && other.phaseT >= this._windup(other) * 0.6);
        if (!mid) continue;
        const dx = other.x - attacker.x, dz = other.z - attacker.z;
        const dist = Math.hypot(dx, dz);
        // The blades occupy the gap between the two — both must be able to
        // reach it.
        if (dist > Math.min(reach, other._move ? other._strike : other.weapon.reach * 1.05)) continue;
        const aTo = Math.atan2(dx, dz), bTo = Math.atan2(-dx, -dz);
        const aArc = w.arc !== undefined ? w.arc : (w.kind === "polearm" ? 0.35 : 0.62);
        const ow = other.weapon;
        const bArc = ow.arc !== undefined ? ow.arc : (ow.kind === "polearm" ? 0.35 : 0.62);
        if (Math.abs(angleDelta(attacker.facing, aTo)) > aArc) continue;
        if (Math.abs(angleDelta(other.facing, bTo)) > bArc) continue;

        // THE GIANT IS NOT BOUND (round 4, fourth pass; spec 5.4 minotaur "cannot be staggered by lights"):
        // a man's blade that meets his sweep is beaten aside (the man rebounds, his blow is spent) and
        // the sweep comes on. The mutual bind used to cancel the giant's blow every time a man swung into
        // it, so a circling clicker traded only on his own terms (circle m1 26-28 of 30).
        const giantA = attacker.armaturaId === "minotaur", giantB = other.armaturaId === "minotaur";
        if (giantA !== giantB) {
          const man = giantA ? other : attacker;
          man.phase = PHASE.STAGGER; man.phaseT = 0; man.staggerT = FEEL.clashStagger * 1.6; man.react = "clash";
          man._lastClashT = this.time; man.hitStop = FEEL.hitStopSeconds;
          this._spend(man, FEEL.clashStamina, true);
          man._swingTouched = true;
          this.emit("clash", { a: attacker.id, b: other.id, x: attacker.x + dx * 0.5, z: attacker.z + dz * 0.5, beatenAside: man.id });
          if (man === attacker) return;   // his swing ended on the giant's blade
          continue;                       // the giant's own swing goes on
        }
        // Bind: the heavier weapon holds; a much lighter one is beaten aside.
        const ratio = w.poise / Math.max(1, ow.poise);
        const base = FEEL.clashStagger;
        attacker.phase = PHASE.STAGGER; attacker.phaseT = 0;
        other.phase = PHASE.STAGGER; other.phaseT = 0;
        // Different rebound lengths, deterministically jittered from the match
        // seed — identical staggers re-synchronise identical weapons into the
        // same phase-locked bind the cooldown exists to break.
        const jit = this.rng() * 0.12;
        attacker.staggerT = base * (ratio < 0.67 ? 1.6 : 1) + jit;
        other.staggerT = base * (ratio > 1.5 ? 1.6 : 1) + (0.12 - jit);
        attacker.react = "clash"; other.react = "clash";
        attacker._lastClashT = this.time;
        other._lastClashT = this.time;
        attacker.hitStop = FEEL.hitStopSeconds;
        other.hitStop = FEEL.hitStopSeconds;
        this._spend(attacker, FEEL.clashStamina, true);
        this._spend(other, FEEL.clashStamina, true);
        attacker._swingTouched = true; other._swingTouched = true;
        this.emit("clash", {
          a: attacker.id, b: other.id,
          x: attacker.x + dx * 0.5, z: attacker.z + dz * 0.5,
        });
        return;   // the swing ended on the other blade
      }
    }
    // A weapon may declare its own swing arc. Polearms thrust in a narrow
    // line; a long blade sweeps wide enough to take more than one man.
    const mvA = !attacker.isBeast ? attacker._move : null;
    const halfAngle = mvA && mvA.arc !== undefined ? mvA.arc : (w.arc !== undefined ? w.arc : (w.kind === "polearm" ? 0.35 : 0.62));
    // How many bodies one swing may touch, and how much the blade loses as it
    // passes through each. Undeclared = 1, so every existing weapon behaves
    // exactly as it did. (A kick meets one man.)
    const maxTargets = mvA && mvA.id === "kick" ? 1 : (w.cleave || 1);
    const falloff = w.cleaveFalloff !== undefined ? w.cleaveFalloff : 1;

    // Nearest first, so the man you actually aimed at takes the full blow and
    // the cleave carries into whoever else is standing in the arc.
    // (v72) HOW NEAR THE BLOW CAME to the man it was thrown at (presentation only: _beginSwingRecover turns a
    // whiff that came this near into a 'near_miss' event for the view; nothing in the sim reads these)
    {
      const lt = attacker._lungeTarget;
      if (mvA && lt && lt.alive && !lt.isBeast && lt.team !== attacker.team) {
        const ldx = lt.x - attacker.x, ldz = lt.z - attacker.z;
        const gap = Math.hypot(ldx, ldz) - reach;
        if (gap < (attacker._missGap ?? Infinity)) attacker._missGap = gap;
        if (gap <= 0) {
          const arcOver = Math.abs(angleDelta(attacker.facing, Math.atan2(ldx, ldz))) - halfAngle;
          if (arcOver < (attacker._missArc ?? Infinity)) attacker._missArc = arcOver;
        }
      }
    }
    const inArc = [];
    for (const target of this.fighters) {
      if (target === attacker || !target.alive) continue;
      if (target.team === attacker.team) continue;
      if (attacker._hitThisSwing && attacker._hitThisSwing.has(target.id)) continue;

      const dx = target.x - attacker.x;
      const dz = target.z - attacker.z;
      const dist = Math.hypot(dx, dz);
      if (dist > reach) continue;

      const toTarget = Math.atan2(dx, dz);
      if (Math.abs(angleDelta(attacker.facing, toTarget)) > halfAngle) continue;
      inArc.push({ target, dist });
    }
    inArc.sort((a, b) => a.dist - b.dist);

    let n = 0;
    for (const { target, dist } of inArc) {
      if (n >= maxTargets) break;
      attacker._hitThisSwing.add(target.id);
      if (!attacker.isBeast && !target.isBeast && attacker._move && attacker._move.windup !== undefined) this._applyDuelHit(attacker, target, dist, Math.pow(falloff, n));
      else if (!attacker.isBeast && target.isBeast && attacker._move && attacker._move.windup !== undefined) {
        // ROUND 4 (fourth pass, S11): A MAN'S BLOW ON A BEAST keeps the committed game's rules (W13
        // owns beasts): its zone is rolled on the line the player COMMANDED (a neutral click is the
        // HIGH cut: the animal's head is low and forward, 42% head, x2.1), not on the duel move's
        // side line (12-16% head), and the move's weight counts relative to the light the committed
        // game swung (a heavy hits a lion harder than a light). Both were lost when the duel moves
        // came in, and the man-on-beast bouts collapsed (novice g2 25 -> 6 of 50, located by the checker).
        const mvW = attacker._move.dmgFlat !== undefined ? attacker._move.dmgFlat / Math.max(1, attacker.weapon.damage)   // a kick is a kick
          : (attacker._move.dmg || MOVE_CLASSES.light.dmg) / MOVE_CLASSES.light.dmg;
        this._applyHit(attacker, target, dist, null, attacker._cmdDir || null, Math.pow(falloff, n) * mvW);
      } else this._applyHit(attacker, target, dist, null, null, Math.pow(falloff, n));
      // a blow the guard stopped ends the swing: he goes straight to recovery
      if (attacker.phase !== PHASE.ACTIVE) break;
      n++;
    }
  }

  /** Resolve one connect: block, parry, armour, zone, wound, death. */
  _applyHit(attacker, target, dist, wOverride = null, dirOverride = null, damageScale = 1) {
    const w = attacker.weapon;
    const dir = dirOverride || attacker.attackDir;
    // INSIDE A POLEARM (4.1): closer than 55% of its reach the haft is in the
    // way — half damage, and the blow cannot interrupt a wind-up.
    const insidePolearm = !attacker.isBeast && hafted(w) &&
      dist < w.reach * MEASURE.polearmCloseFraction;
    if (insidePolearm) damageScale *= MEASURE.polearmCloseDamage;

    // --- dodge i-frames ---------------------------------------------------
    // Against a BEAST, a dodge that began any time inside the animal's OWN
    // windup still evades — the sidestep's displacement beats a straight-line
    // charge regardless of i-frame timing. Without this, reacting to the
    // TELL was punished: 0.28 s of i-frames expire 0.43-0.53 s into the
    // lion's 0.62 s windup, so tell-timed dodges won 6/30 while impact-timed
    // ones won 14/20 — the telegraph taught a lie, which is the one thing it
    // must never do. Scaled to each cat's windup so a panther stays a
    // panther; sword blows keep honest i-frame timing.
    const beastGrace = attacker.isBeast && attacker.beast &&
      (this.time - (target._lastDodgeT ?? -99)) < attacker.beast.windup + 0.12;
    if (target.iframes > 0 || beastGrace) {
      // A dodged BEAST lunge leaves the animal over-committed: its recover
      // stretches, and that stretch is the fighter's counter-window. Timed
      // evasion becomes a way to WIN the exchange, not just to not-lose it.
      if (attacker.isBeast) attacker._recoverPenalty = FEEL.beastDodgeRecoverPenalty;
      // (v72 fixer) `since`: seconds from the roll's start to this contact, as on the men's path - how late the
      // roll through the lunge was (presentation only: the view's CLOSE CALL reads it; nothing in the sim does)
      const st = target._lastDodgeT;
      this.emit("dodged", { attacker: attacker.id, target: target.id, move: attacker._move ? attacker._move.id : null, rule: beastGrace && !(target.iframes > 0) ? "windup" : "iframes",
        beast: !!attacker.isBeast, since: st !== undefined && st !== null && st > -90 ? +(this.time - st).toFixed(3) : null });
      return;
    }

    // --- angle of attack --------------------------------------------------
    const dx = attacker.x - target.x;
    const dz = attacker.z - target.z;
    const fromAngle = Math.atan2(dx, dz);
    const rel = Math.abs(angleDelta(target.facing, fromAngle));
    const fromBehind = rel > 2.2;
    const fromFlank = rel > 1.1 && rel <= 2.2;

    // --- block / parry ----------------------------------------------------
    const sh = target.shield;
    const covers = sh.coverage.includes(dir);
    const facingIt = rel < 1.05;
    let blocked = false;
    let parried = false;

    let dirMatched = false;
    // A shieldless fighter can still GUARD — with the blade or haft. Unlike a
    // shield (which has a coverage arc and stops mismatched blows at a
    // premium), a weapon guard works ONLY when it matches the incoming
    // direction: the steel is either in the way or it is not. This is the
    // verb the t1 rudis bout teaches.
    const hasShield = target.shieldId !== "none" && !target.shieldBroken;
    const weaponGuard = target.blocking && !hasShield && !target.isBeast;
    const guardEngages = hasShield ? covers : (weaponGuard && target.blockDir === dir);
    // Anything past the i-frames met a body, a guard or a shield: not a whiff.
    attacker._swingTouched = true;
    if (target.blocking && guardEngages && facingIt) {
      // DIRECTION FINALLY MATTERS. blockDir was computed by input.js and
      // stored here for months with ZERO reads — the store page's headline
      // "directional weighted combat" was a placebo. Now it is the skill
      // layer: a guard matched to the incoming direction blocks CHEAP and is
      // parry-eligible; a mismatched guard still stops the blow but pays a
      // premium and can never parry — you caught it on the boards, not the
      // boss. (The AI's reactive layer reads the incoming attackDir, so its
      // blocks are matched by construction; its skill table governs whether
      // it blocks at all.)
      dirMatched = target.blockDir === dir;
      // A block begun within the parry window is a PARRY: free, and it
      // staggers the attacker. Holding block forever gets you a plain block.
      const parryWin = FEEL.parryWindow * (target.mods ? target.mods.parryWindow : 1);
      if (dirMatched && target.blockHeldT <= parryWin) {
        parried = true;
      } else {
        blocked = true;
      }
    }

    // A sica reaches around a shield rim some of the time.
    if ((blocked || parried) && w.shieldBypass && this.rng() < w.shieldBypass) {
      blocked = false; parried = false;
      this.emit("bypass", { attacker: attacker.id, target: target.id });
    }

    // A CHARGING ANIMAL IS NOT A SWORD BLOW. A shield is the right answer to a
    // big cat, but it cannot be a free one: a couple of hundred kilos arriving
    // at speed sometimes goes over the rim entirely, and when it doesn't it
    // still drives you backwards and empties your arms.
    //
    // Without this the matchup was decided entirely by the scutum — across a
    // 16-cell sweep of the tiger's hp (110-170) and damage (26-38) it never
    // won more than 21% of bouts, because the murmillo simply blocked its one
    // attack line until it was spent. Stats could not fix that; the mechanic
    // had to.
    if ((blocked || parried) && attacker.isBeast && this.rng() < FEEL.beastBypass) {
      blocked = false; parried = false;
      this.emit("maul", { attacker: attacker.id, target: target.id });
    }

    if (parried) {
      attacker.phase = PHASE.STAGGER;
      attacker.phaseT = 0;
      attacker.staggerT = FEEL.parryStagger;
      attacker.hitStop = FEEL.hitStopSeconds;
      // The defender has earned the initiative — ai.js turns this window
      // into an immediate counter (with poise), so a read is a punish.
      // A parry always earns it (it IS the read); no cooldown gate here.
      target._riposteT = FEEL.riposteWindow;
      target._riposteGrantT = this.time;
      target._duelRiposte = false;
      this.emit("parry", { attacker: attacker.id, target: target.id, dir });
      return;
    }

    if (blocked) {
      // Blocking a beast's charge costs far more than blocking a swing — the
      // shield holds, but your arms do not hold forever.
      const impact = attacker.isBeast ? FEEL.beastBlockCost : 1;
      // Matched guard direction blocks cheap; a mismatched catch pays 30% more.
      const dirMult = dirMatched ? 0.7 : 1.3;
      // A weapon guard has no boards behind it: the stop costs more wind and
      // there is no shield to soak — but there is also no shieldHp to lose.
      const guardMult = weaponGuard ? FEEL.weaponGuardCostMult : (1 - sh.stability * 0.35);
      const cost = w.damage * FEEL.blockStaminaCost * impact * dirMult * guardMult *
        (target._traitBlockCost || 1);                   // the iron pair
      target.stamina -= cost;
      if (!target.isBeast) target._regenDelay = STAMINA.regenDelay;   // a blocked hit stops the breath too
      if (!weaponGuard) target.shieldHp -= w.damage * (1 - sh.block);
      attacker.hitStop = FEEL.hitStopSeconds * 0.7;
      // A MATCHED stop earns the counter-window a parry does — the spammer
      // who swings into a read guard is the one who gets hit. Mismatched
      // catches (on the boards, not the read) earn nothing, and the cooldown
      // keeps counters from becoming an unanswerable wall.
      if (dirMatched && (this.time - (target._riposteGrantT ?? -99)) >
          (target._traitRiposteCd ?? FEEL.riposteCooldown)) {
        target._riposteT = FEEL.riposteWindow;
        target._riposteGrantT = this.time;
        target._duelRiposte = false;
      }

      if (!weaponGuard && target.shieldHp <= 0 && !target.shieldBroken) {
        target.shieldBroken = true;
        target.blocking = false;
        target.phase = PHASE.STAGGER;
        target.phaseT = 0;
        target.staggerT = FEEL.guardBreakStagger;
        this.emit("shield_break", { id: target.id });
        return;
      } else if (target.stamina <= 0) {
        // GUARD BREAK IS A STATE, NOT A REPEATABLE EVENT.
        //
        // This branch used to pin stamina to exactly 0 and `return` with no
        // damage. Pinned AT the trigger condition, the next blocked hit
        // re-satisfied `stamina <= 0` and broke the guard again, forever —
        // measured, 26% of all player swings resolved as zero-damage
        // guard_breaks, the single most common outcome against a scutum. The
        // defender could never climb out (block regen 0.35x never outpaced the
        // cost) and the attacker's reward for breaking a guard was a wasted
        // swing.
        //
        // Now: the guard STAYS broken until stamina recovers to 25% of max
        // (the blocking gate checks `guardBroken`), and the breaking blow
        // itself falls through to the damage path at half strength — breaking
        // a man's guard is supposed to be the opening, not the anticlimax.
        target.stamina = 0;
        target.guardBroken = true;
        target.blocking = false;
        target.phase = PHASE.STAGGER;
        target.phaseT = 0;
        target.staggerT = FEEL.guardBreakStagger;
        this.emit("guard_break", { id: target.id });
        // THE DISARM: sometimes the breaking blow tears the blade loose. It
        // lands a stride or two away and the fighter cannot strike until he
        // stands over it again — the scramble is the drama.
        // (Not from a teacher: the man who pulls his blows does not tear a
        // student's sword away either. A beginner without a blade has no verb
        // left but walking, in the one bout that exists to teach the others —
        // measured, a disarmed persona circled the tutor until the referee's
        // clock ran out.)
        if (!target.isBeast && !target.disarmed && !attacker._pullsBlows && this.rng() < FEEL.disarmChance) {
          const a = this.rng() * Math.PI * 2;
          const fly = FEEL.disarmFlyMin + this.rng() * (FEEL.disarmFlyMax - FEEL.disarmFlyMin);
          const c2 = clampToEllipse(target.x + Math.sin(a) * fly, target.z + Math.cos(a) * fly,
            this.arena.playable.a, this.arena.playable.b);
          this.groundItems.push({ id: `gi${_uid++}`, x: c2.x, z: c2.z, weaponId: target.weaponId, owner: target.id });
          target.disarmed = true;
          this.emit("weapon_drop", { id: target.id, x: c2.x, z: c2.z, weaponId: target.weaponId });
        }
        damageScale *= 0.5;
        // no return — the blow lands, reduced
      } else {
        this.emit("block", { attacker: attacker.id, target: target.id, dir, shieldHp: Math.max(0, Math.round(target.shieldHp)) });
        return;
      }
    }

    // --- zone ------------------------------------------------------------
    const zone = this._pickZone(dir, attacker, target);
    // The smith's work on the TARGET's armour reduces what gets through, and
    // the wear on it gives that protection back. `gear.protection` above 1 is
    // better armour, so it divides the multiplier toward zero.
    const tProt = target.gear ? Math.max(0.2, target.gear.protection) : 1;
    const armourMult = zoneMultiplier(target.armour, zone) / tProt;
    const basePierce = (w.armourPierce && w.armourPierce[dir]) || 0;
    // A honed edge finds the gap a blunt one does not.
    const pierce = clamp(basePierce + (attacker.gear ? attacker.gear.pierce : 0), 0, 0.95);
    // Piercing lifts the effective armour multiplier toward 1.
    const effMult = clamp(armourMult + (1 - armourMult) * pierce, 0, 1);

    let dmg = w.damage * ZONES[zone].crit * effMult;
    if (attacker.mods) dmg *= attacker.mods.damage;   // Strength
    dmg *= attacker._dmgOut || 1;   // (ship pass, S3a: the difficulty and the mercy steps; Match sets it)
    // Reinforcement and condition on the ATTACKER's weapon. A ruined
    // masterwork lands softer than a pristine plain blade, which is the rule
    // blacksmith.js was written around and never got to enforce.
    if (attacker.gear) dmg *= attacker.gear.damage;
    // Cleave falloff — the blade slows as it passes through each body.
    dmg *= damageScale;
    if (fromBehind) dmg *= FEEL.backstabMultiplier;
    else if (fromFlank) dmg *= FEEL.flankMultiplier;
    if (attacker.comboCount > 0) dmg *= 1 + Math.min(0.35, attacker.comboCount * 0.09);
    // Small deterministic spread so identical exchanges are not identical.
    dmg *= 0.9 + this.rng() * 0.2;
    // The die-hard (Flamma): below 30% hp the blows land softer on a man who
    // has already survived thirty-four fights' worth of them.
    if (target._traitDieHard && target.hp < target.maxHp * 0.3) dmg *= 0.85;
    dmg = Math.max(1, dmg);
    // A TEACHER PULLS HIS BLOWS. In the training bout (t1, "Blunted weapons.
    // Nobody dies.") the tutor's brain sets _pullsBlows on its fighter, and a
    // blow of his never takes a man below 1 hp: the stick stops short. The
    // tutor's mercy (ai.js) is what keeps a struggling student out of this
    // corner in the first place; this is the guarantee behind it, so that no
    // path through the brain — a riposte, a punish, a blow already in the
    // air when the student's health dropped — can end a first bout in a kill.
    if (attacker._pullsBlows && !target.isBeast && target.hp - dmg < 1) {
      dmg = Math.max(0, target.hp - 1);
      this.emit("pulled", { attacker: attacker.id, target: target.id });
    }

    target.hp -= dmg;
    target.wounds[zone] = Math.min(3, target.wounds[zone] + (dmg > 18 ? 1 : 0));
    target.lastHitBy = attacker.id;

    // A blow lands mid-cast: the net drops. Reading the long windup and
    // striking through it is the cast's honest counterplay.
    if (target.netWindupT > 0) {
      target.netWindupT = 0;
      this.emit("net_miss", { id: target.id, x: target.x, z: target.z, cancelled: true });
    }

    // Interrupting a windup is what rewards reading an opponent — but only
    // reading it EARLY. Poise rules (persona-playtest fix): past the early
    // part of the windup the blow is committed and carries through the pain;
    // a fighter interrupted moments ago has hyper-armour; and a riposte swing
    // (ai.js sets _poiseT on issue) cannot be interrupted at all. Without
    // these, mashing interrupt-staggered every windup in the game (68 in 30
    // bouts) and no enemy ever finished a swing against a spammer.
    if (FEEL.interruptOnWindup && target.phase === PHASE.WINDUP) {
      const wprog = target.phaseT / Math.max(0.01, this._windup(target));
      const immune = (target._poiseT || 0) > 0 ||
        (this.time - (target._lastInterruptT ?? -99)) < FEEL.interruptImmunity ||
        // The die-hard stops flinching when the end is close.
        (target._traitDieHard && target.hp < target.maxHp * 0.3);
      if (wprog < FEEL.interruptWindow && !immune && !insidePolearm) {
        target.phase = PHASE.STAGGER;
        target.phaseT = 0;
        target.staggerT = 0.45;
        target._lastInterruptT = this.time;
        this.emit("interrupt", { attacker: attacker.id, target: target.id });
      }
    }

    const heavy = dmg > 30;
    attacker.hitStop = heavy ? FEEL.hitStopHeavy : FEEL.hitStopSeconds;
    target.hitStop = attacker.hitStop * 0.8;
    attacker.comboCount++;
    attacker.comboWindow = 1.15;

    this.emit("hit", {
      attacker: attacker.id, target: target.id, dir, zone,
      damage: +dmg.toFixed(1), hp: +Math.max(0, target.hp).toFixed(1),
      fromBehind, fromFlank, heavy,
      x: target.x, z: target.z,
      // World bearing of the blow, attacker -> target: blood is cast AWAY from
      // the blade, and the view stretches its splats along this line.
      castDir: Math.atan2(target.x - attacker.x, target.z - attacker.z),
    });

    if (target.hp <= 0) this._kill(target, attacker);
  }

  /**
   * ONE BLOW BETWEEN TWO MEN, under the duel rules (W05, COMBAT_DIRECTION
   * 4.4-4.8). Beasts, and men fighting beasts, keep _applyHit unchanged.
   *
   *   step      a thrust / heavy / kick is evaded by a quick-step begun inside
   *             its wind-up; anything by the step's 0.12 s of invulnerability.
   *             An evaded thrust / heavy / kick over-commits (+0.35 s).
   *   guard     the front +-60 deg stops lights, thrusts and heavies, not the
   *             kick. Timing alone makes it a parry (pressed <= 0.19 s before,
   *             with the re-arm). A kick on a raised guard knocks it open.
   *   block     costs the move's guard damage; the attacker goes straight to
   *             recovery; at zero the guard breaks (and any heavy breaks the
   *             guard of a spent man) and the breaking blow lands at half.
   *   hit       weapon damage x 0.48 x the move; flinch / stagger / reel /
   *             interrupt as the move and the victim's state say.
   */
  _applyDuelHit(attacker, target, dist, damageScale = 1) {
    const w = attacker.weapon;
    const mv = attacker._move;
    // V71 RULES LANE (2026-12-08): a LEVELLED point the man walked onto is not "inside the haft" even if he got
    // there during its wind-up: he walked onto the point (full weight, and it impales a closing man). Before the
    // easy setting's floor (easyLevelledWindup) the 0.26 s jab landed before anyone got inside; with it, a man
    // who kept walking got under the point and took half of it while a man who guarded blocked it.
    const insidePolearm = hafted(w) && dist < w.reach * MEASURE.polearmCloseFraction && !(attacker._levelled && ((DUEL.levelledOnto || 0) >= 2 || ((DUEL.levelledOnto || 0) >= 1 && (attacker._wuFloor > 0 || attacker._levelledSlow))));
    if (insidePolearm) damageScale *= MEASURE.polearmCloseDamage;

    // --- the quick-step ------------------------------------------------------
    const stepT = target._lastDodgeT ?? -99;
    // THE GIANT'S SWEEP (spec 5.4 minotaur: "back-step the sweeps — side-steps
    // do not clear them"; target-mode fix-up): a 132 deg sweep takes a man who
    // stepped sideways or in; only a step BACK out of it evades it.
    // (v71) ... and on the easy setting (Match sets target._sweepSide) a SIDE roll on the read clears it too: a
    // man who rolls aside from the giant's blow, as he would from any other, is not punished for not having
    // read the card (the critic's honest player side-rolled half the time and won m1 ~5%). The back roll stays
    // the better answer (it also takes him out of the follow-up's reach); on 'normal' only the back roll.
    const sweep = attacker.armaturaId === "minotaur" && mv.id !== "kick" && mv.id !== "jump" && target._lastStepKind !== "back" &&
      !(target._sweepSide && target._lastStepKind === "side");
    // ROUND 4 (D4a): only a step begun in the LAST DUEL.stepReadWindow s of the wind-up is a read
    // ... and the giant's JUMP is cleared only by a step to the SIDE (he lands where a man stepped back to)
    const jumpBack = mv.id === "jump" && target._lastStepKind !== "side";
    // (every blow of the giant — his light sweeps too — is cleared by a back-step on the read)
    const giantBlow = attacker.armaturaId === "minotaur" && mv.id !== "kick";
    const stepInWindup = (mv.evadable || giantBlow) && !sweep && !jumpBack && stepT >= Math.max(attacker._windupStartT, attacker._activeStartT - Math.max(DUEL.stepReadWindow, target._readWindow || 0)) - 1e-9 &&
      stepT <= attacker._activeStartT + 1e-9;
    if ((target.iframes > 0 && !sweep) || stepInWindup) {
      // the giant over-commits too (round 4) - and LONGER (finish-3): the read of his blow is the back roll,
      // which carries a man ~2.6 m out of his reach, so the 0.5 s a man's over-commit gives was gone before
      // the roller could walk back in: the honest player lost m1 to the man who stood and poked (critic 2)
      if (mv.evadable || giantBlow) attacker._recoverPenalty = giantBlow ? (DUEL.giantOvercommit ?? DUEL.overcommit) : DUEL.overcommit;
      attacker._outcome = { seq: attacker.swingSeq, kind: "evaded", move: mv.id, on: target.id, t: this.time };
      // (v72) `since`: seconds from the roll's start to this contact - how late the roll was (presentation only:
      // the view's CLOSE CALL reads it; nothing in the sim does)
      this.emit("dodged", { attacker: attacker.id, target: target.id, move: mv.id, rule: stepInWindup ? "windup" : "iframes", since: +(this.time - stepT).toFixed(3) });
      return;
    }

    // --- angle of attack ------------------------------------------------------
    const dx = attacker.x - target.x, dz = attacker.z - target.z;
    const rel = Math.abs(angleDelta(target.facing, Math.atan2(dx, dz)));
    const fromBehind = rel > 2.2;
    const fromFlank = rel > 1.1 && rel <= 2.2;
    attacker._swingTouched = true;
    const sh = target.shield;
    const hasShield = target.shieldId !== "none" && !target.shieldBroken;
    let leak = false;

    if (target.blocking && rel < DUEL.guardArc) {
      target._guardTouched = true;
      // --- the kick opens a raised guard ---------------------------------------
      if (mv.unblockable) {
        target.blocking = false;
        target._noGuardT = DUEL.kickNoGuard;
        if (!this._reel(target, DUEL.reelKicked, attacker, "kicked", DUEL.kickedStumble)) this._flinch(target, attacker, mv.side, "kicked");
        attacker.hitStop = DUEL.hitStop.kick;
        attacker._outcome = { seq: attacker.swingSeq, kind: "opened", move: mv.id, on: target.id, t: this.time };
        this.emit("kicked", { attacker: attacker.id, target: target.id, guarded: true, x: target.x, z: target.z });
        return;
      }
      // THE GIANT'S SWEEP CANNOT BE PARRIED (round 4, D7; spec 5.4 "back-step the sweeps"): his
      // axe comes round in a 132 deg arc behind a weight no arm turns. A guard that meets it is a
      // block at the heavy's guard price, the man is driven DUEL.sweepPush m back and a quarter of
      // the blow comes through the guard; only a step BACK clears it (the quick-step rule above).
      const giantSweep = attacker.armaturaId === "minotaur" && mv.id !== "kick";
      // --- the parry: timing only -----------------------------------------------
      const parryWin = DUEL.parryWindow * (target.mods ? target.mods.parryWindow : 1);
      // (ship pass, S1/S6: a man a kick has just caught cannot parry the blow that follows it)
      if (!giantSweep && target._parryArmed && target.blockHeldT <= parryWin + 1e-9 && !((target._noParryT || 0) > 0)) {
        target._parryArmed = false;               // one parry per press
        // (finish lane: on the easy setting an enemy's parried reel is longer, x attacker._parriedReel,
        // so a person's riposte - pressed when he sees the parry - lands before the man recovers)
        const t = (mv.id === "heavy" ? DUEL.parryReelHeavy : DUEL.parryReel) * (attacker._parriedReel || 1);
        // SHIP PASS (S6): the parried man is knocked off his line — pushed away from the parrier
        // (the screen lane drew a visual step for it; from=null used to give no push at all).
        // DUEL.parryStumble, not the full 1.0 m reel stumble: the riposte must still reach him.
        // (finish lane, 2026-12-07: the knock is sharp - over DUEL.parryStumbleT, not half the reel. Spread
        // over 0.35 s it was still carrying him away when the 0.22 s riposte struck, which then fell
        // ~5 cm short: 15 of 17 AI ripostes and most of the player's whiffed, so a parry paid nothing)
        if (!this._reel(attacker, t, target, "parried", DUEL.parryStumble, DUEL.parryStumbleT)) {
          attacker.phase = PHASE.RECOVER; attacker.phaseT = 0; this._beginSwingRecover(attacker);
        }
        attacker.hitStop = DUEL.hitStop.parry;
        target.hitStop = DUEL.hitStop.parry;
        target._riposteT = DUEL.riposteWindow;
        target._riposteGrantT = this.time;
        target._duelRiposte = true;
        attacker._outcome = { seq: attacker.swingSeq, kind: "parried", move: mv.id, on: target.id, t: this.time };
        // (v72) `held`: how long the guard had been up when the blade met it, and `window`: the parry window it
        // had to fall in (presentation only: the view's PERFECT PARRY reads them)
        this.emit("parry", { attacker: attacker.id, target: target.id, dir: attacker.attackDir, move: mv.id, held: +target.blockHeldT.toFixed(3), window: +parryWin.toFixed(3) });
        return;
      }
      // --- the block ----------------------------------------------------------
      // A sica reaches around a shield rim some of the time (never round a parry).
      if (hasShield && w.shieldBypass && mv.id !== "heavy" && this.rng() < w.shieldBypass) {
        this.emit("bypass", { attacker: attacker.id, target: target.id });
      } else {
        const spent = target.stamina < FEEL.exhaustedThreshold;
        const g = Math.max(mv.guardDmg || 0, giantSweep ? MOVE_CLASSES.heavy.guardDmg : 0) * (w.damage / 26) *
          (hasShield ? 1 - DUEL.shieldGuardCut * sh.stability : DUEL.bareGuardMult) *
          (target._traitBlockCost || 1);
        target.stamina -= g;
        target._regenDelay = STAMINA.regenDelay;
        attacker._outcome = { seq: attacker.swingSeq, kind: "blocked", move: mv.id, on: target.id, t: this.time };
        if (hasShield) target.shieldHp -= w.damage * (mv.dmg || 1) * (1 - sh.block);
        attacker.hitStop = DUEL.hitStop.light * 0.8;
        // blocked: he goes straight to recovery; its committed window is the defender's turn
        if (attacker.phase === PHASE.ACTIVE) { attacker.phase = PHASE.RECOVER; attacker.phaseT = 0; this._beginSwingRecover(attacker); }
        // A LEVELLED SPEAR STOPS A MAN WHO WALKS ONTO IT even through his guard (round 4, D4c): the
        // shield takes the point, the man is driven back (no stagger, no damage)
        if (w.kind === "polearm" && mv.id === "thrust" && ((target.vx || 0) * dx + (target.vz || 0) * dz) / Math.max(1e-4, Math.hypot(dx, dz)) >= DUEL.impaleClosing) {
          this._push(target, attacker, DUEL.impalePush, 0.25);
        }
        if (hasShield && target.shieldHp <= 0 && !target.shieldBroken) {
          target.shieldBroken = true;
          target.blocking = false;
          target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = FEEL.guardBreakStagger; target.react = "shield_break";
          this.emit("shield_break", { id: target.id });
          return;
        }
        if (target.stamina <= 0 || (spent && (mv.id === "heavy" || giantSweep))) {
          target.stamina = Math.min(target.stamina, 0);
          target.guardBroken = true;
          target.blocking = false;
          if (!this._reel(target, DUEL.reelGuardBreak, attacker, "guard_break")) {
            target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = FEEL.guardBreakStagger; target.react = "guard_break";
          }
          this.emit("guard_break", { id: target.id, by: attacker.id });
          if (!target.disarmed && !attacker._pullsBlows && this.rng() < FEEL.disarmChance) {
            const a = this.rng() * Math.PI * 2;
            const fly = FEEL.disarmFlyMin + this.rng() * (FEEL.disarmFlyMax - FEEL.disarmFlyMin);
            const c2 = clampToEllipse(target.x + Math.sin(a) * fly, target.z + Math.cos(a) * fly, this.arena.playable.a, this.arena.playable.b);
            this.groundItems.push({ id: `gi${_uid++}`, x: c2.x, z: c2.z, weaponId: target.weaponId, owner: target.id });
            target.disarmed = true;
            this.emit("weapon_drop", { id: target.id, x: c2.x, z: c2.z, weaponId: target.weaponId });
          }
          damageScale *= 0.5;      // the breaking blow lands, reduced
          leak = true;             // ... and the reel is the reaction
        } else if (mv.id === "heavy" || mv.id === "jump") {
          // THE HEAVY BEATS A HELD GUARD DOWN (round 4, D6): stagger, no guard for a moment, and
          // part of the blow comes through it. (Parried, it reels HIM for 1.0 s; stepped, it buries itself.)
          target.blocking = false;
          target._noGuardT = Math.max(target._noGuardT || 0, DUEL.heavyGuardNoGuard);
          if (this.time >= (target._staggerImmuneUntil || -99)) {
            target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = DUEL.heavyGuardStagger; target.react = "guard_beaten";
            target._staggerImmuneUntil = this.time + DUEL.heavyGuardStagger + DUEL.staggerImmunity;
            this._push(target, attacker, 0.35, 0.25);
            this.emit("react", { id: target.id, kind: "stagger", why: "guard_beaten", dur: DUEL.heavyGuardStagger, side: mv.side, by: attacker.id });
          }
          this.emit("block", { attacker: attacker.id, target: target.id, dir: attacker.attackDir, move: mv.id, shieldHp: Math.max(0, Math.round(target.shieldHp)), leak: DUEL.heavyGuardLeak, beaten: true });
          damageScale *= DUEL.heavyGuardLeak;
          leak = true;
        } else if (giantSweep) {
          this._push(target, attacker, DUEL.sweepPush, 0.3);
          this.emit("block", { attacker: attacker.id, target: target.id, dir: attacker.attackDir, move: mv.id, shieldHp: Math.max(0, Math.round(target.shieldHp)), leak: DUEL.sweepChip, sweep: true });
          damageScale *= DUEL.sweepChip;   // a quarter of the sweep comes through any guard
          leak = true;
        } else if (!hasShield && (mv.id === "thrust" || mv.id === "heavy")) {
          this.emit("block", { attacker: attacker.id, target: target.id, dir: attacker.attackDir, move: mv.id, shieldHp: 0, leak: DUEL.bareLeak });
          damageScale *= DUEL.bareLeak;   // a blade stops only part of a thrust or a heavy
          leak = true;
        } else {
          this.emit("block", { attacker: attacker.id, target: target.id, dir: attacker.attackDir, move: mv.id, shieldHp: Math.max(0, Math.round(target.shieldHp)) });
          return;
        }
      }
    }

    // SHIP PASS (S1): THE KICK BEATS WAITING. Round 4 made a kick that met no raised guard touch
    // nothing ("kick_whiff"), which left a man who only taps the guard on the fan untouchable: the
    // lead's decision reverses it. A kick that reaches a man who is not holding a guard LANDS (the
    // reaction block below: 4 damage, a 0.8 m shove, a 0.25 s flinch, 15 stamina off, and no parry
    // until the kicker's chained blow has struck). 'kick_whiff' is now only a kick that reached
    // nobody (_beginSwingRecover).

    // --- damage -----------------------------------------------------------------
    const dir = attacker.attackDir;
    const zone = mv.id === "kick" ? "torso" : this._pickZone(dir, attacker, target);
    let dmg;
    if (mv.dmgFlat !== undefined) {
      dmg = mv.dmgFlat;
    } else {
      const tProt = target.gear ? Math.max(0.2, target.gear.protection) : 1;
      const armourMult = zoneMultiplier(target.armour, zone) / tProt;
      const basePierce = (w.armourPierce && w.armourPierce[dir]) || 0;
      const pierce = clamp(basePierce + (attacker.gear ? attacker.gear.pierce : 0), 0, 0.95);
      // SHIP PASS (S3b): ARMOUR HAS A FLOOR under the duel's damage scale. At 0.62 a gladius cut on a
      // lorica torso did about 6 (x0.50) and on a galea x0.38: an ordinary cut on an armoured man was
      // not worth throwing (the beginner dealt 45 to a secutor's 130 and took 122). No zone takes less
      // than DUEL.armourFloor of the blow (a man's blow on a man; beasts keep their rules).
      const effMult = Math.max(DUEL.armourFloor, clamp(armourMult + (1 - armourMult) * pierce, 0, 1));
      const crit = zone === "head" ? DUEL.headCrit : ZONES[zone].crit;
      dmg = w.damage * DUEL.damageScale * (mv.dmg || 1) * crit * effMult;
      if (attacker.mods) dmg *= attacker.mods.damage;
      if (attacker.gear) dmg *= attacker.gear.damage;
      if (attacker.armaturaId === "minotaur") dmg *= DUEL.giantDamage;   // the giant's weight behind the axe (round 4, D7)
      // (ship pass, S3a: the difficulty and the mercy steps; Match sets it)
      // (ship pass, S3a: the difficulty and the mercy steps; Match sets it)
      // FINISH LANE (2026-12-07): the forgiveness the easy setting gives the player (the enemy's lighter
      // blows) is for a man caught defending or moving, not for one caught in his OWN blow: an enemy
      // blow that lands on him in his wind-up, strike or the recovery of his swing - a trade he chose -
      // weighs _dmgOutTrade (Match: DIFFICULTY.easyEnemyTrade x the mercy steps). With x0.60 on every
      // blow, trading paid and clicking won the default difficulty up to the champions (critic).
      const traded = target.phase === PHASE.WINDUP || target.phase === PHASE.ACTIVE || (target.phase === PHASE.RECOVER && target._swingRec);
      // V71 RULES LANE (2026-12-08): EASY FORGIVES A MAN WHO COVERS. The easy setting's lighter enemy blows are
      // for a man who has raised his guard or rolled in the last DIFFICULTY.easyCoverWindow s (Match sets
      // target._coverWindow and the fight's start in _coverSince). A man who only walks in and clicks never
      // covers: he takes the enemy's blows as on 'normal' (x the mercy steps only: attacker._dmgOutBare).
      // Only from an enemy whose rank cannot read a clicker by parrying (ai.js: attacker._coverRule, tiro and
      // gregarius minds): from veteranus up the spammer read already makes clicking lose, and the beginner
      // there (he guards about half of what he sees) keeps the full forgiveness.
      // Measured cause (tools/rig/v71_diag.mjs, easy, first card): the clicker and the careful player dealt the
      // same damage (~100 a bout); defending cut what the careful one took from ~70-87 to ~22-35, but at x0.6/0.8
      // 87 of 105 hp was still a win, so on the first card walking in and clicking won as often as defending.
      if (attacker._coverRule && this._uncovered(target)) {
        dmg *= attacker._dmgOutBare ?? 1;
        if (!target._uncoveredShown) { target._uncoveredShown = true; this.emit("uncovered", { id: target.id, by: attacker.id, window: target._coverWindow }); }
      } else dmg *= attacker._dmgOutTrade !== undefined && traded ? attacker._dmgOutTrade : (attacker._dmgOut || 1);
      dmg *= damageScale;
      if (fromBehind) dmg *= DUEL.backstab;
      else if (fromFlank) dmg *= DUEL.flank;
      dmg *= 0.9 + this.rng() * 0.2;
      if (target._traitDieHard && target.hp < target.maxHp * 0.3) dmg *= 0.85;
      // FINISH LANE (2026-12-07): OUT OF BREATH, HE CANNOT BRACE. A man below the exhausted line takes
      // DUEL.spentTaken x a blow (the stamina bar pulses and the HUD says "no breath" as it empties).
      // Swinging on an empty tank was free; a clicker lives there (critic's masher: ~90 refused presses
      // a bout) while a beginner who rests when refused (the novice persona) seldom is.
      if (!target.isBeast && target.stamina < FEEL.exhaustedThreshold) dmg *= DUEL.spentTaken ?? 1;
      // FINISH LANE (2026-12-07): THE GIANT'S HIDE. A blow on the minotaur bites in full only when it finds him
      // over-committed: recovering from a sweep that found nothing, was rolled or was guarded, or reeling.
      // Otherwise (poked as he stands, winds up, or recovers from a sweep that LANDED) it does x giantHide.
      // Poking him through the sweeps he lands - walk in and click - traded with him and won m1 (critic).
      if (target.armaturaId === "minotaur" && (DUEL.giantHide ?? 1) < 1) {
        const go = target._outcome && target._outcome.seq === target.swingSeq ? target._outcome.kind : null;
        const open = target.phase === PHASE.STAGGER || (target.phase === PHASE.RECOVER && (go === "whiff" || go === "evaded" || go === "blocked" || go === "leaked" || go === "parried"));
        if (!open) dmg *= DUEL.giantHide;
        else dmg *= DUEL.giantOpen ?? 1;   // (finish-3) found over-committed, the blow bites deep: the honest read pays
      }
      dmg = Math.max(1, dmg);
    }
    // THE THREE-SECOND CAP (spec 4.7: "No fighter loses more than 35% of maximum
    // health in any 3 s window"), as a RULE (target-mode fix-up, 2026-12-01). The
    // spec's own numbers put one landed chain at the cap (gladius 10 + 11 + 16 of
    // 100), and with any damage above its 0.48, a chain, a parry's riposte or a
    // heavy into a flinch took 40-87% of a man in a blink (checker: 2225 of 4200
    // novice duel bouts over the cap). A man already hurt inside the window rides
    // the rest: past DUEL.burstSoft of his health in the last DUEL.burstWindow s a
    // blow lands at DUEL.burstShare, and nothing takes him past DUEL.burstCap. The
    // blow still lands (flinch, stagger, wound rules); only its damage is ridden.
    // SHIP PASS (S6): the tutor's blows below his student's mercy line are PULLED (he keeps offering
    // them for the student to read; the brain sets _mercyNow), and never below 1 hp as always (below)
    if (attacker._pullsBlows && attacker._mercyNow) dmg *= 0.5;
    const rawDmg = dmg;      // the blow's own damage, before the last-resort rule below (the ruler judges bursts on it)
    {
      const log = target._dmgLog || (target._dmgLog = []);
      while (log.length && this.time - log[0].t >= DUEL.burstWindow - 1e-9) log.shift();
      let recent = 0; for (const x of log) recent += x.d;
      const cap = DUEL.burstCap * target.maxHp;
      let d = Math.max(0, Math.min(dmg, cap - recent));
      if (d < dmg) this.emit("ridden", { attacker: attacker.id, target: target.id, full: +dmg.toFixed(2), took: +d.toFixed(2) });
      dmg = d;
      log.push({ t: this.time, d: dmg });
    }
    if (attacker._pullsBlows && target.hp - dmg < 1) {
      dmg = Math.max(0, target.hp - 1);
      this.emit("pulled", { attacker: attacker.id, target: target.id });
    }
    // FINISH LANE (2026-12-07): a man on a non-lethal card (Match sets _yieldsAt1) is not killed: the blow
    // that would end him leaves him at 1 hp and he YIELDS - the bout is won, nobody dies, no kill counts
    let yielded = false;
    // (v71 fixer) the training bout's tutor stands while the lessons are open (Match.tutorLesson opts.open sets
    // _lessonFloor): the blow lands (flinch, stagger, sound) but takes him no lower than the floor
    if (target._lessonFloor > 0 && target.hp - dmg < target._lessonFloor) {
      dmg = Math.max(0, target.hp - target._lessonFloor);
      if (!target._lessonHeld) { target._lessonHeld = true; this.emit("lesson_hold", { id: target.id, by: attacker.id, floor: target._lessonFloor }); }
    }
    if (target._yieldsAt1 && !target._yielded && target.hp - dmg < 1) { dmg = Math.max(0, target.hp - 1); yielded = true; }
    target.hp -= dmg;
    attacker._lastHitT = this.time; target._lastHitT = this.time;
    target._hurtT = this.time;   // (ship pass, S3c: a token holder who is hit gives the token up)
    attacker._outcome = { seq: attacker.swingSeq, kind: leak ? "leaked" : "hit", move: mv.id, on: target.id, t: this.time };
    // WOUNDS (spec 4.8): one blow of 14% of his health, or each further 25%
    // of it taken on the same zone, is a wound level there.
    const before = target._zoneDmg[zone];
    target._zoneDmg[zone] = before + dmg;
    const crossed = Math.floor(target._zoneDmg[zone] / (DUEL.woundZoneShare * target.maxHp)) - Math.floor(before / (DUEL.woundZoneShare * target.maxHp));
    const lv = (dmg >= DUEL.woundHitShare * target.maxHp ? 1 : 0) + Math.max(0, crossed);
    if (lv) target.wounds[zone] = Math.min(3, target.wounds[zone] + Math.min(1, lv));
    target.lastHitBy = attacker.id;

    if (target.netWindupT > 0) {
      target.netWindupT = 0;
      this.emit("net_miss", { id: target.id, x: target.x, z: target.z, cancelled: true });
    }

    // --- what the blow does to him ------------------------------------------------
    let react = null;
    // THE GIANT (spec 5.4 minotaur): "cannot be staggered by lights or kicked"
    // (finish lane: nor does a thrust's poke move him - flinched by every walk-in thrust, the giant
    // could not start his answer, and thrust-clicking took m1)
    const giant = target.armaturaId === "minotaur" && (mv.id === "light" || mv.id === "kick" || mv.id === "thrust");
    if (mv.id === "kick") {
      // SHIP PASS (S1, S6): AN UNGUARDED KICK LANDS, in any phase but a step (a step that was not a
      // read is simply caught): the 0.8 m shove, the 0.25 s flinch (no blow), 15 stamina off him, and
      // his next guard press cannot parry until the kicker's chained blow has struck (combat starts
      // that clock below and extends it when the follow-up starts: see `kickLanded`). A man in his own
      // wind-up is shoved and flinched but his blow in flight carries on: the kick interrupts nothing
      // (attacking beats the kick). The screen lane saw a kick into a wind-up give no shove and no
      // event (the wind-up branch was taken first); that branch is no longer reached by a kick.
      if (!giant && target.hp > 0) {
        this._push(target, attacker, DUEL.kickPush, 0.2);
        this._flinch(target, attacker, mv.side, "kicked"); react = "flinch";
        target.stamina -= DUEL.kickStamina; target._regenDelay = STAMINA.regenDelay;
        target._noParryT = Math.max(target._noParryT || 0, DUEL.flinch);
        target._parryArmed = false;
        this.emit("kicked", { attacker: attacker.id, target: target.id, guarded: false, x: target.x, z: target.z });
      }
    } else if (!leak && !insidePolearm && !giant && target.hp > 0) {
      if (target.phase === PHASE.WINDUP) {
        const tmv = target._move;
        // round 4 (D8a): the rank's telegraph is readable time, not open time — how far into his blow
        // he is is measured against the blow's NOMINAL wind-up, so the stretched part is committed
        const wprog = target.phaseT * (target._teleRatio || 1) / Math.max(0.01, this._windup(target));
        const armour = tmv && tmv.armour !== undefined ? tmv.armour : FEEL.interruptWindow;
        const immune = (target._poiseT || 0) > 0 ||
          (armour > 0 && this.time - (target._lastInterruptT ?? -99) < FEEL.interruptImmunity) ||
          (target._traitDieHard && target.hp < target.maxHp * 0.3);
        // ROUND 4 (D6): the thrust is the stop-hit: it interrupts a wind-up at any point before the
        // blow's own commit point (feint share), not only in its first 45% (immunity still applies).
        const stop = mv.stopHit && tmv && wprog < (tmv.feint ?? FEEL.interruptWindow) && !(target._poiseT > 0) &&
          !(target._traitDieHard && target.hp < target.maxHp * 0.3) && target.armaturaId !== "minotaur" && target.armaturaId !== "crupellarius";
        if (stop || wprog < armour && !immune || (armour === 0 && !(target._poiseT > 0))) {
          target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = 0.45; target.react = "interrupt";
          target._lastInterruptT = this.time; target._holdHeavy = false;
          this.emit("interrupt", { attacker: attacker.id, target: target.id });
          react = "interrupt";
        }
        // past his commit point the blow carries through the pain
      } else if (target.phase !== PHASE.DODGE) {
        const spent = target.stamina < FEEL.exhaustedThreshold;
        if (mv.id === "heavy" && spent && this._reel(target, DUEL.reelHeavySpent, attacker, "heavy_spent")) {
          react = "reel";
        } else if (w.kind === "polearm" && mv.id === "thrust" && target.phase !== PHASE.STAGGER && this.time >= (target._staggerImmuneUntil || -99) &&
                   ((target.vx || 0) * dx + (target.vz || 0) * dz) / Math.max(1e-4, Math.hypot(dx, dz)) >= DUEL.impaleClosing) {
          // THE LEVELLED POINT (round 4, D4c): he walked onto it
          target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = DUEL.impaleStagger; target.react = "impaled";
          target.blocking = false; target._holdHeavy = false;
          target._staggerImmuneUntil = this.time + DUEL.impaleStagger + DUEL.staggerImmunity;
          this._push(target, attacker, DUEL.impalePush, 0.25);
          this.emit("react", { id: target.id, kind: "stagger", why: "impaled", dur: DUEL.impaleStagger, side: mv.side, by: attacker.id });
          react = "stagger";
        } else if (mv.react === "stagger" && target.phase !== PHASE.STAGGER && this.time >= (target._staggerImmuneUntil || -99)) {
          target.phase = PHASE.STAGGER; target.phaseT = 0; target.staggerT = mv.staggerT || 0.45; target.react = "stagger";
          target.blocking = false;
          target._staggerImmuneUntil = this.time + target.staggerT + DUEL.staggerImmunity;
          this._push(target, attacker, mv.id === "heavy" ? 0.5 : 0.25, 0.25);
          this.emit("react", { id: target.id, kind: "stagger", why: mv.id, dur: target.staggerT, side: mv.side, by: attacker.id });
          react = "stagger";
        } else if (target.phase !== PHASE.STAGGER) {
          this._flinch(target, attacker, mv.side); react = "flinch";
        }
      }
    }

    const hs = DUEL.hitStop[mv.id] ?? DUEL.hitStop.light;
    attacker.hitStop = target.hp <= 0 ? DUEL.hitStop.kill : hs;
    target.hitStop = attacker.hitStop * 0.8;
    attacker.comboCount++;
    attacker.comboWindow = 1.15;
    const heavy = mv.id === "heavy" || dmg > 30;
    this.emit("hit", {
      attacker: attacker.id, target: target.id, dir, zone,
      damage: +dmg.toFixed(1), hp: +Math.max(0, target.hp).toFixed(1),
      fromBehind, fromFlank, heavy, move: mv.id, side: mv.side || null, react, leak, raw: +rawDmg.toFixed(1),
      x: target.x, z: target.z,
      castDir: Math.atan2(target.x - attacker.x, target.z - attacker.z),
    });
    if (yielded) {
      target._yielded = true;
      target.blocking = false;
      this.emit("yield", { id: target.id, by: attacker.id, x: target.x, z: target.z });
    }
    if (target.hp <= 0) this._kill(target, attacker);
  }

  /**
   * Which body zone a swing lands on. Direction biases it — a high cut goes for
   * the head, a thrust for the torso, a low sweep for the legs — with a beast
   * always coming in low because it is at hip height.
   */
  _pickZone(dir, attacker, target) {
    const r = this.rng();
    if (attacker.isBeast) return r < 0.55 ? "legs" : r < 0.85 ? "torso" : "arms";
    switch (dir) {
      case DIR.HIGH:   return r < 0.42 ? "head" : r < 0.82 ? "torso" : "arms";
      case DIR.THRUST: return r < 0.12 ? "head" : r < 0.80 ? "torso" : "arms";
      case DIR.LEFT:
      case DIR.RIGHT:  return r < 0.16 ? "head" : r < 0.55 ? "torso" : r < 0.80 ? "arms" : "legs";
      default:         return r < 0.6 ? "torso" : "legs";
    }
  }

  _kill(target, killer) {
    target.hp = 0;
    target.alive = false;
    target.phase = PHASE.DEAD;
    target.phaseT = 0;
    target.speed = 0;
    // The killing blow set the victim's hit-stop a few lines earlier
    // (_applyHit). The dead are never stepped again, so it used to stay at
    // 0.068 s forever and the view froze the corpse mid-flinch. The KILLER
    // keeps his hit-stop: that crunch is the feel of the blow.
    target.hitStop = 0;
    // A kill is the one moment that earns slow motion.
    this.slowMo = 1.05;
    this.emit("death", { id: target.id, by: killer ? killer.id : null, x: target.x, z: target.z });
  }

  /**
   * Keep bodies from occupying the same point.
   *
   * INVARIANT: the sum of any two fighters' radii must stay below the shorter
   * weapon's reach, or that fighter can never connect. `probe_combat` asserts
   * this directly so the constraint cannot be broken by a future tuning pass.
   */
  _separate() {
    // W04 — THE MEASURE LIVES HERE. The floor between two bodies used to be
    // the sum of their radii and nothing else (0.84 m for two men), which is
    // the distance every duel settled at. _pairFloor adds the rest floor
    // (1.30 m) and the attack floor (1.05 m) for hostile men; see it for the
    // rule. The reach invariant in probe_combat is restated to match: the
    // ATTACK floor must sit inside 95% of the shortest strike range of any
    // move, and every move must reach from the rest floor with its lunge.
    //
    // Up to eight passes (it stops as soon as one moves nobody: a duel takes
    // one or two) with the arena clamp between them. A man pushed against
    // the wall cannot give ground: the clamp puts him back, and without a
    // second pass the pair was left inside the floor (measured: a dodge along
    // the wall into a lunging spearman, 1.049 m against the 1.05 m floor).
    // Whoever the wall stopped is PINNED, and the next pass hands the whole
    // push to the other man.
    const pa = this.arena.playable;
    let pinned = null;
    for (let pass = 0; pass < 8; pass++) {
      let moved = false;
      for (let i = 0; i < this.fighters.length; i++) {
        const a = this.fighters[i];
        if (!a.alive) continue;
        for (let j = i + 1; j < this.fighters.length; j++) {
          const b = this.fighters[j];
          if (!b.alive) continue;
          const dx = b.x - a.x, dz = b.z - a.z;
          const d = Math.hypot(dx, dz);
          const min = this._pairFloor(a, b);
          if (d < min && d > 0.0001) {
            let wa = pinned && pinned.has(a) ? 0 : 1;
            let wb = pinned && pinned.has(b) ? 0 : 1;
            // (finish lane) the man rolling gives the ground the roll floor asks for, not the man he rolls at
            const ra = a.phase === PHASE.DODGE && !!a._roll, rb = b.phase === PHASE.DODGE && !!b._roll;
            if (ra && !rb && wa) wb = 0; else if (rb && !ra && wb) wa = 0;
            if (wa + wb === 0) { wa = 1; wb = 1; }
            const gap = (min - d) / (wa + wb);
            const nx = dx / d, nz = dz / d;
            a.x -= nx * gap * wa; a.z -= nz * gap * wa;
            b.x += nx * gap * wb; b.z += nz * gap * wb;
            moved = true;
          }
        }
      }
      if (!moved) break;
      for (const f of this.fighters) {
        if (!f.alive) continue;
        const c = clampToEllipse(f.x, f.z, pa.a, pa.b);
        if (Math.abs(c.x - f.x) + Math.abs(c.z - f.z) > 1e-9) (pinned || (pinned = new Set())).add(f);
        f.x = c.x; f.z = c.z;
      }
    }
  }

  /** Snapshot for the HUD / verification / network. */
  snapshot() {
    return {
      t: +this.time.toFixed(2),
      slowMo: +this.slowMo.toFixed(2),
      fighters: this.fighters.map((f) => ({
        id: f.id, name: f.name, team: f.team,
        hp: +Math.max(0, f.hp).toFixed(1), maxHp: f.maxHp,
        stamina: +Math.max(0, f.stamina).toFixed(1), maxStamina: +f.maxStamina.toFixed(1),
        phase: f.phase, dir: f.attackDir, blocking: f.blocking,
        shieldHp: Math.max(0, Math.round(f.shieldHp)), shieldBroken: f.shieldBroken,
        x: +f.x.toFixed(2), z: +f.z.toFixed(2), facing: +f.facing.toFixed(3),
        speed: +f.speed.toFixed(2), alive: f.alive, wounds: { ...f.wounds },
        combo: f.comboCount, chain: f.chain, running: !!f.running,
      })),
    };
  }
}
