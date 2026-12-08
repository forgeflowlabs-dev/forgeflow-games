// Colosseum — scripted players ("personas") for the duel probe and the rig.
//
// COMBAT_DIRECTION.md section 8.1. Every persona plays the way a person at the
// keyboard plays: it reads what the screen shows (where the opponent is, the
// wind-up telegraph and its line glyph, a raised guard, the stamina bars, the
// PARRY / BLOCK feedback) and it presses the game's REAL keys — WASD, J, K,
// Shift, Space — through a `pad`. It never writes fighter state and never calls
// the sim. Headless (tools/probe_duel.mjs) the pad feeds the game's own
// runtime/core/input.js Input class, so the command struct the sim receives is
// built by exactly the code a player's keyboard goes through; in the rig
// (tools/rig/bot.js) the pad dispatches real KeyboardEvents.
//
// THIS FILE HAS NO IMPORTS on purpose: tools/rig/play.mjs injects it into the
// page as plain script (it strips the `export` keywords), so it must stand
// alone. Keep it that way.
//
// Interface
//   makePersona(name, { seed }) -> persona
//   persona.observe(obs)        every sim tick headless, every bot tick (50 ms) in Chrome
//   persona.decide(obs, pad)    every 50 ms (the rig bot's cadence), presses keys
//   persona.intents             Map foeSwingSeq -> "guard" | "parry" | "step" | "trade" | "none"
//   persona.notes               [{ t, msg }] human-readable decisions for timelines
// obs = { now (ms of fight time), self (live Fighter), foes (live hostiles),
//         windupOf(f) -> s (what the ground telegraph shows), lookYaw,
//         invertStrafe, arena {a,b}, events (combat events since the last observe) }
// pad = { hold(code, on), tap(code) }   tap = keydown now, keyup 70 ms later
//
// VERBS THAT DO NOT EXIST YET. Today the game has move, attack (J; the line
// comes from the movement keys), "heavy" (K: forces the high line, the sim
// ignores it), guard (Shift; the guard line also comes from the movement keys,
// and a shieldless guard only stops a blow on the line it matches), dodge
// (Space). There is no kick, no quick-step, no real heavy and no timing-only
// parry. Where a persona's spec behaviour needs one of those, the closest
// behaviour available today is used and the line is tagged
//     // VERB-PROXY(<verb>): ...
// so it can be upgraded when W05 lands the verb.
//
// RULES: "w04" (default) or "pre_w04" (W04 finishing pass, 2026-11-30).
// W04 changed the distances the game is played at: a light now connects at its
// STRIKE RANGE (reach x 1.07) after a step of up to 0.55 m, two men are held
// 1.30 m apart when neither attacks, and the dodge became a quick-step. A
// persona that still waits until it stands inside reach + 0.15 m before it
// presses attack is playing the previous game: it walks through the range it
// could have struck from, and what the probe then measures is that mistake,
// not the rule set. So the personas are upgraded where, and only where,
// their stated behaviour (COMBAT_DIRECTION 8.1) is written in terms of a
// distance the rules changed. `makePersona(name, { rules: "pre_w04" })` plays
// them exactly as they were written before, so both tables can be printed.
//
//   masher   NO CHANGE. "Walks straight in, attacks whenever able": it never
//            consulted a range.
//   audit    REVERTED (sim3, 2026-11-30): plays exactly as tools/rig/bot.js under both
//            rule sets (the audit's job is to model that bot; bot.js was not changed).
//            The upgrade that was tried is recorded here:
//            1. "in range" for its attack: inside the ground fan the game
//               draws for its blow + 0.15 m. The fan is the blow's strike
//               range, which W04 made reach x 1.07, so 1.59 m with a gladius;
//               it was reach + 0.15 m (1.50 m) when the fan was the reach.
//               (FIRST TRIED: the furthest distance a light can land from,
//               1.88 m. Measured over 40 seeds that made the bot whiff 16-18%
//               of its blows (was 2-6%) and the novice 30-39% (was 9%): a
//               400 ms-old picture of a moving man is not good enough to
//               strike from the last centimetre of the step, and every whiff
//               is punished. That is a skilled player's range and it is the
//               duelist's below, not a beginner's.)
//            2. "too close, circle instead of walking in": kept at the same
//               ratio to the lunge's stopping distance (x 0.85/0.80), 1.41 m;
//               the old reach x 0.85 (1.15 m) is inside the 1.30 m rest floor
//               and could never be true again.
//            3. its dodge key now performs the quick-step (no code change).
//            Its thresholds, draw order and 260 ms attack gap are untouched.
//            (tools/rig/bot.js, the in-browser original, is NOT changed here.)
//   novice   1. attacks from inside the fan + 0.15 m (as audit 1): 1.59 m.
//            2. stops walking in at the same ratio to the lunge stop as before
//               (x 0.90/0.80): 1.49 m, was reach x 0.9 (1.22 m, now inside
//               the rest floor).
//            Still a 400 ms delay, still guards half of what it sees with an
//            unaimed guard, still never parries on purpose.
//   duelist  1. "holds measure": just outside the opponent's light THREAT
//               range (his strike range + his step + 0.10 m = 2.09 m against
//               a gladius), was his reach + 0.45 m (1.80 m, now inside it).
//            2. "can hit": the distance its own light lands from + 0.05 m,
//               was reach + 0.20 m.
//            3. the side-step against a thrust is the real quick-step now
//               (same key, same timing; the VERB-PROXY tag is dropped).
//            5. "takes guaranteed punishes": an opponent's recovery counts as
//               an opening only when his blow touched nothing (a whiff), plus
//               a stagger and the duelist's own parry or block as before.
//               It used to punish EVERY recovery, which under the old rules
//               was a free hit; since W04 a man covers again 0.25 s into the
//               recovery of a blow that landed or was blocked, so those
//               "punishes" were swings into a raised guard that kept the pair
//               in each other's faces (33-42% of the idle samples against
//               veteranus-and-up opponents were at the 1.3 m floor).
//            4. "breaks off below 30% stamina" to measure + 0.4 m (the spec's
//               BREAK distance, 2.49 m v a gladius), was measure + 1.0 m:
//               with measure itself now outside his threat range the old
//               offset put every break at 3.1 m.
//   turtle, kiter   NO CHANGE (the turtle's "attack once after each block"
//            range is left as written and is reported as such).
// The numbers below are the game's own (runtime/data/weapons.js MOVE_CLASSES,
// MEASURE). This file cannot import them (see above), so tools/probe_duel.mjs
// checks them against the game at start-up and refuses to run if they drift.

export const PERSONA_NAMES = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];
/** Extra players the ruler prints beside the six (round 4): the novice as he was before round 4. */
export const PERSONA_EXTRA = ["novice_r3"];

const PI = Math.PI;

/** What a player has learned about the W04 ranges. Checked by probe_duel.mjs. */
export const PERSONA_W04 = {
  lightRange: 1.07, lightLunge: 0.55,       // MOVE_CLASSES.light
  thrustRange: 1.22, thrustLunge: 0.90,     // MOVE_CLASSES.thrust (every polearm blow)
  lungeStop: 0.92,                          // MEASURE.lungeStop
  restMargin: 0.10,                         // MEASURE.aiRestMargin: "just outside"
};
const isPole = (kind) => kind === "polearm" || kind === "lance";
/** Distance at which a blow of this weapon connects. */
const strikeOf = (reach, kind) => reach * (isPole(kind) ? PERSONA_W04.thrustRange : PERSONA_W04.lightRange);
/** Where the attacker's step stops: the target at 92% of the strike range. */
const stopOf = (reach, kind) => strikeOf(reach, kind) * PERSONA_W04.lungeStop;
/** The distance a press of attack lands from, on a man who stands still. */
const landsFrom = (reach, kind) => stopOf(reach, kind) + (isPole(kind) ? PERSONA_W04.thrustLunge : PERSONA_W04.lightLunge);
/** How far away this weapon's blow can start and still reach. */
const threatOf = (reach, kind) => strikeOf(reach, kind) + (isPole(kind) ? PERSONA_W04.thrustLunge : PERSONA_W04.lightLunge);
const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD"];

// --- small deterministic helpers ------------------------------------------------

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded standard normal (Box-Muller). */
function gaussOf(rnd) {
  return () => { const u = Math.max(1e-9, rnd()), v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
}

/**
 * HANDS HAVE TIMING ERROR (round 4, D1d). A person's reaction is his perception
 * delay plus a motor delay that is never the same twice. Every key operation a
 * decision makes is carried out MOTOR_MS + N(0, MOTOR_SD) ms later (seeded; one
 * draw per decision, so the keys of one decision stay in their order, and no
 * operation ever overtakes an earlier one). A persona built on this perceives
 * MOTOR_MS earlier than its stated reaction delay, so its total reaction is its
 * stated delay with a 60 ms standard deviation. A persona that ANTICIPATES (the
 * duelist reading the ground fan) must issue its press MOTOR_MS early and still
 * eats the jitter: that is the error a person's hands make.
 */
export const MOTOR_MS = 120, MOTOR_SD = 60;
export function jitterPad(pad, seed) {
  const g = gaussOf(mulberry((seed * 2654435761) ^ 0x6a17e5));
  const q = [];
  let last = -1e9, J = MOTOR_MS, nowMs = 0;
  const at = () => { const a = Math.max(last, nowMs + J); last = a; return a; };
  const jp = {
    _real: pad,
    /** start a decision at fight time `now` (ms): draws this decision's motor delay */
    begin(now) { nowMs = now; J = Math.max(0, MOTOR_MS + MOTOR_SD * g()); if (globalThis.__r4dbg) globalThis.__r4dbg(now, { code: "J " + Math.round(J) + " last " + Math.round(last), on: true, at: 0 }); },
    /** carry out every operation that is due (called every sim tick) */
    flush(now) { while (q.length && q[0].at <= now) { const o = q.shift(); if (globalThis.__r4dbg) globalThis.__r4dbg(now, o); o.fn(); } },
    hold(code, on) { q.push({ at: at(), code, on, fn: () => pad.hold(code, on) }); },
    tap(code, ms) { q.push({ at: at(), code, tap: ms, fn: () => pad.tap(code, ms) }); },
    releaseAll() { q.length = 0; pad.releaseAll(); },
    pending() { return q.length; },
  };
  return jp;
}

function nearestFoe(self, foes) {
  let f = null, bd = 1e9;
  for (const x of foes) {
    if (!x.alive) continue;
    const d = Math.hypot(x.x - self.x, x.z - self.z);
    if (d < bd) { bd = d; f = x; }
  }
  return f ? { f, d: bd } : null;
}

/**
 * Press WASD so the fighter walks along the world vector (wx, wz).
 * This is tools/rig/bot.js's own mapping (camera-space quantisation at 0.38
 * per axis, the strafe sign convention input.js documents), so headless and
 * rig movement are the same 8-way keyboard movement a person gets.
 */
function steer(pad, wx, wz, lookYaw, invertStrafe) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (invertStrafe ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
function stop(pad) { for (const k of MOVE_KEYS) pad.hold(k, false); }

/** World unit vector at (bearing self->(tx,tz)) + offset. */
function bearingVec(self, tx, tz, offset) {
  const a = Math.atan2(tx - self.x, tz - self.z) + offset;
  return [Math.sin(a), Math.cos(a)];
}

// input.js reads the LINE of an attack or a guard from the movement keys
// relative to the target: toward = thrust, sideways = that side's cut, none =
// high (attack) / back or none = high (guard). These are the movement offsets
// (radians from the bearing to the foe) that make input.js read each line.
const LINE_OFFSET = { thrust: 0, right: PI / 2, left: -PI / 2, high: PI };

/** Hold the keys that make input.js read `line` for a GUARD. */
function guardLine(pad, self, tx, tz, line, obs) {
  if (!line || line === "high") {
    // back = high guard (input.js: |rel| > 3pi/4 -> HIGH); also gives ground
    const [wx, wz] = bearingVec(self, tx, tz, LINE_OFFSET.high);
    steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
    return;
  }
  const [wx, wz] = bearingVec(self, tx, tz, LINE_OFFSET[line]);
  steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
}

/** Hold the keys that make input.js read `line` for an ATTACK (high = no keys). */
function attackLine(pad, self, tx, tz, line, obs) {
  if (!line || line === "high") { stop(pad); return; }
  const [wx, wz] = bearingVec(self, tx, tz, LINE_OFFSET[line]);
  steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
}

/** What a person can read off the screen about a fighter at this moment. */
function snapshot(f, obs) {
  return {
    at: obs.now, id: f.id,
    x: f.x, z: f.z, alive: f.alive,
    phase: f.phase, phaseT: f.phaseT,
    line: f.attackDir || null,                       // the threat glyph
    move: f.phase === "windup" || f.phase === "active" || f.phase === "recover" ? (f._move ? f._move.id : null) : null,  // the class icon / fan shape (duel rules)
    seq: f.swingSeq || 0,                            // a new telegraph appearing
    windupT: f.phase === "windup" ? obs.windupOf(f) : null,  // the ground-fan sweep
    blocking: !!f.blocking, blockHeldT: f.blockHeldT || 0,   // a raised guard
    stamina: f.stamina, maxStamina: f.maxStamina,    // HUD bars
    hp: f.hp, maxHp: f.maxHp,
    reach: f.weapon ? f.weapon.reach : 1.3,          // visible kit
    kind: f.weapon ? f.weapon.kind : "sword",
    coverage: f.shield && f.shield.coverage ? f.shield.coverage.slice() : [],
    shieldBroken: !!f.shieldBroken,
    armatura: f.armaturaId || null,                  // the body on the sand (the minotaur is unmistakable)
  };
}

/**
 * Perception with a reaction delay. Snapshots of the opponent and the combat
 * feedback events are stored as they happen and handed back only once the
 * persona's delay has elapsed. Own state is read live (a player knows what his
 * own hands are doing).
 */
class Perception {
  constructor(delayFn) {
    this.delayFn = delayFn;        // () -> ms, drawn per decision
    this.snaps = [];               // foe snapshots, oldest first
    this.events = [];              // { at, e }
    this.seenUpTo = -1e9;          // perceived time never goes backwards
  }
  record(obs, foe) {
    if (foe) this.snaps.push(snapshot(foe, obs));
    for (const e of obs.events || []) this.events.push({ at: obs.now, e });
    // keep about 2 s of history
    while (this.snaps.length > 2 && this.snaps[1].at < obs.now - 2000) this.snaps.shift();
  }
  /** Advance the perceived clock; returns { foe snapshot|null, events[] }. */
  perceive(now) {
    const t = Math.max(this.seenUpTo, now - this.delayFn());
    this.seenUpTo = t;
    let foe = null;
    for (let i = this.snaps.length - 1; i >= 0; i--) if (this.snaps[i].at <= t) { foe = this.snaps[i]; break; }
    const ev = [];
    while (this.events.length && this.events[0].at <= t) ev.push(this.events.shift().e);
    return { foe, events: ev, t };
  }
}

// ---------------------------------------------------------------------------
// The personas
// ---------------------------------------------------------------------------

/** Masher: walks straight in, attacks whenever able, never defends. (Round 4: his
 * presses last a seeded 70-200 ms, D8d; he reads nothing, so there is no reaction to jitter.) */
function masher(seed = 1) {
  const prnd = mulberry(seed ^ 0x3a54e1);
  return {
    observe() {},
    decide(obs, pad) {
      const n = nearestFoe(obs.self, obs.foes);
      if (!n) { stop(pad); return; }
      const [wx, wz] = bearingVec(obs.self, n.f.x, n.f.z, 0);
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);   // walking in = thrust line
      if (obs.self.canAttack()) pad.tap("KeyJ", 70 + prnd() * 130);
    },
  };
}

/**
 * Audit bot: a faithful port of tools/rig/bot.js as it stood on 2026-11-30
 * (the bot the 2026-11-29 audit timed). Same LCG, same draw order, same
 * thresholds, same 260 ms attack gap; only performance.now() is replaced by
 * the fight clock. With seed 1 the LCG starts at bot.js's own 20261129.
 */
function audit(seed, rules) {
  // REVERTED 2026-11-30 (sim3): the audit persona models the in-browser bot,
  // tools/rig/bot.js, which was not changed. It plays the committed rules under
  // either `rules` value; the W04 upgrade below is kept only as dead code for
  // the record and is never taken.
  const w04 = false && rules !== "pre_w04";
  const B = { seed: (20261129 + (seed - 1)) >>> 0, strafe: 1, def: null, lastAtk: -1e9, gap: 260 };
  const rnd = () => (B.seed = (Math.imul(B.seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  return {
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      const foes = obs.foes;
      if (!foes.length) { for (const k of [...MOVE_KEYS, "ShiftLeft"]) pad.hold(k, false); return; }
      let f = foes[0], bd = 1e9;
      for (const x of foes) { const d = Math.hypot(x.x - p.x, x.z - p.z); if (d < bd) { bd = d; f = x; } }
      const reach = (p.weapon && p.weapon.reach) || 1.3;
      const kind = p.weapon ? p.weapon.kind : "sword";
      // W04 rules: in range = inside the fan + 0.15 m; too close = the old
      // 0.85/0.80 ratio to the lunge's stopping distance (see the header).
      const inRange = w04 ? bd < strikeOf(reach, kind) + 0.15 : bd < reach + 0.15;
      const tooClose = w04 ? bd < stopOf(reach, kind) * (0.85 / 0.80) : bd < reach * 0.85;
      let wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
      if (rnd() < 0.012) B.strafe = -B.strafe;
      if (tooClose) { const tx = -wz * B.strafe, tz = wx * B.strafe; wx = tx; wz = tz; }
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);

      const threat = foes.find((x) => x.phase === "windup" && Math.hypot(x.x - p.x, x.z - p.z) < 3.4);
      if (threat && !B.def) {
        const r = rnd();
        B.def = r < 0.42 ? "block" : (r < 0.66 ? "dodge" : "trade");
        if (B.def === "dodge") pad.tap("Space");
        this.intents.set(threat.swingSeq || 0, B.def === "block" ? "guard" : B.def === "dodge" ? "step" : "trade");
      }
      if (!threat) B.def = null;
      pad.hold("ShiftLeft", B.def === "block" && !!threat);

      const now = obs.now;
      if (inRange && p.canAttack() && !(B.def === "block" && threat) && now - B.lastAtk > B.gap) {
        B.lastAtk = now; pad.tap(rnd() < 0.18 ? "KeyK" : "KeyJ");
      }
    },
  };
}

/** Turtle: holds the guard always; attacks once after each block. */
function turtle() {
  const S = { want: false, wantAt: 0, swinging: false, swingAt: 0 };
  return {
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      const n = nearestFoe(p, obs.foes);
      if (!n) { stop(pad); pad.hold("ShiftLeft", false); return; }
      const reach = p.weapon ? p.weapon.reach : 1.3;
      for (const e of obs.events || []) {
        if ((e.type === "block" || e.type === "parry") && e.target === p.id) { S.want = true; S.wantAt = obs.now; }
      }
      if (S.want && obs.now - S.wantAt > 1000) S.want = false;   // the opening has gone
      if (S.swinging) {
        // Guard stays down until the swing has left wind-up/active, or the
        // press was refused (stamina) — Shift during your own wind-up would
        // cancel the swing.
        if ((p.phase !== "windup" && p.phase !== "active" && obs.now - S.swingAt > 100) || obs.now - S.swingAt > 1500) S.swinging = false;
        else return;
      }
      if (S.want && p.canAttack() && n.d < reach + 0.15) {
        pad.hold("ShiftLeft", false); stop(pad);        // no movement key = high cut
        pad.tap("KeyJ");
        S.want = false; S.swinging = true; S.swingAt = obs.now;
        this.notes.push({ t: obs.now, msg: "answer after block" });
        return;
      }
      // The guard is simply held. It is not aimed: standing still it guards
      // the high line, walking in it guards the thrust line (input.js).
      pad.hold("ShiftLeft", true);
      if (n.d > reach * 0.95) {
        const [wx, wz] = bearingVec(p, n.f.x, n.f.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
      } else stop(pad);
    },
  };
}

/** Kiter: never engages — keeps away and circles, never attacks or guards. */
function kiter(seed) {
  const rnd = mulberry(seed ^ 0x51f15e);
  const S = { side: rnd() < 0.5 ? 1 : -1, flipAt: 0 };
  return {
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      const n = nearestFoe(p, obs.foes);
      if (!n) { stop(pad); return; }
      if (obs.now >= S.flipAt) { S.flipAt = obs.now + 4000 + rnd() * 4000; if (rnd() < 0.3) S.side = -S.side; }
      const ax = (p.x - n.f.x) / (n.d || 1), az = (p.z - n.f.z) / (n.d || 1);
      const tx = -az * S.side, tz = ax * S.side;
      let wx, wz;
      if (n.d < 7) { wx = ax + 0.9 * tx; wz = az + 0.9 * tz; } else { wx = tx * 0.6; wz = tz * 0.6; }
      // Stay off the wall: the ellipse clamp would pin him in a corner.
      const a = obs.arena.a, b = obs.arena.b;
      const norm = Math.sqrt((p.x * p.x) / (a * a) + (p.z * p.z) / (b * b));
      if (norm > 0.8) {
        let ix = -p.x / (a * a), iz = -p.z / (b * b);
        const il = Math.hypot(ix, iz) || 1; ix /= il; iz /= il;
        const k = (norm - 0.8) * 8;
        wx += ix * k; wz += iz * k;
      }
      const l = Math.hypot(wx, wz) || 1;
      steer(pad, wx / l, wz / l, obs.lookYaw, obs.invertStrafe);
    },
  };
}

/**
 * Novice: 400 ms between something happening and reacting to it; guards about
 * half of the attacks it sees, with an unaimed guard held for a while; never
 * parries on purpose; never kicks (VERB-PROXY(kick): nothing to withhold today).
 */
function novice(seed, rules, variant = "r4") {
  if (variant === "r3") return noviceR3(seed, rules);
  // ROUND 4 (D8c, D1d, D8d) — three stated changes to the beginner, old table printed beside the new:
  //   1. he RESTS when a swing is refused (the HUD pulses the stamina bar on the
  //      'refused' event; a person learns that in one bout): no blow until his
  //      breath is back to half, and he backs out to where the enemy's light
  //      cannot start from, guarding what he sees as before;
  //   2. his 400 ms reaction carries the 60 ms motor jitter (jitterPad);
  //   3. his presses last a seeded 70-200 ms (hold-to-heavy is met as a finger meets it).
  const rnd = mulberry(seed ^ 0x40c1ce);
  const prnd = mulberry(seed ^ 0x9e55ed);
  const per = new Perception(() => 400 - MOTOR_MS);
  const S = { latched: -1, guardUntil: -1, nextAtk: 0, resting: false };
  let jp = null;
  return {
    observe(obs) { const n = nearestFoe(obs.self, obs.foes); per.record(obs, n ? n.f : null); if (jp) jp.flush(obs.now); },
    decide(obs, realPad) {
      if (!jp) jp = jitterPad(realPad, seed);
      jp.begin(obs.now);
      const pad = jp;
      const p = obs.self;
      const seen = per.perceive(obs.now);
      const pf = seen.foe;
      for (const e of seen.events) if (e.type === "refused" && e.id === p.id) S.resting = true;
      if (S.resting && p.stamina >= p.maxStamina * 0.5) S.resting = false;
      if (!pf || !pf.alive || !nearestFoe(p, obs.foes)) { stop(pad); pad.hold("ShiftLeft", false); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      if (pf.phase === "windup" && pf.seq !== S.latched) {
        S.latched = pf.seq;
        const g = rnd() < 0.5;
        this.intents.set(pf.seq, g ? "guard" : "none");
        if (g) { S.guardUntil = obs.now + 700; this.notes.push({ t: obs.now, msg: `guard (saw swing ${pf.seq})` }); }
      }
      if (obs.now < S.guardUntil) {
        pad.hold("ShiftLeft", true); stop(pad);        // unaimed guard
        return;
      }
      pad.hold("ShiftLeft", false);
      const kind = p.weapon ? p.weapon.kind : "sword";
      const walkTo = stopOf(reach, kind) * (0.90 / 0.80);
      const hitFrom = strikeOf(reach, kind) + 0.15;
      if (S.resting) {
        // back out past his light's threat range and breathe
        const out = threatOf(pf.reach, pf.kind) + 0.4;
        if (pd < out) { const [wx, wz] = bearingVec(p, pf.x, pf.z, Math.PI); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); }
        else stop(pad);
        return;
      }
      if (pd > walkTo) {
        const [wx, wz] = bearingVec(p, pf.x, pf.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
      } else stop(pad);
      if (p.canAttack() && pd < hitFrom && obs.now >= S.nextAtk) {
        pad.tap("KeyJ", 70 + prnd() * 130);
        S.nextAtk = obs.now + 350 + rnd() * 450;
      }
    },
  };
}

/** The novice as he played before round 4 (no rest, no jitter, 70 ms taps): printed beside the new one. */
function noviceR3(seed, rules) {
  const w04 = rules !== "pre_w04";
  const rnd = mulberry(seed ^ 0x40c1ce);
  const per = new Perception(() => 400);
  const S = { latched: -1, guardUntil: -1, nextAtk: 0 };
  return {
    observe(obs) { const n = nearestFoe(obs.self, obs.foes); per.record(obs, n ? n.f : null); },
    decide(obs, pad) {
      const p = obs.self;
      const seen = per.perceive(obs.now);
      const pf = seen.foe;
      if (!pf || !pf.alive || !nearestFoe(p, obs.foes)) { stop(pad); pad.hold("ShiftLeft", false); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;

      if (pf.phase === "windup" && pf.seq !== S.latched) {
        S.latched = pf.seq;
        const g = rnd() < 0.5;
        this.intents.set(pf.seq, g ? "guard" : "none");
        if (g) { S.guardUntil = obs.now + 700; this.notes.push({ t: obs.now, msg: `guard (saw swing ${pf.seq})` }); }
      }
      if (obs.now < S.guardUntil) {
        pad.hold("ShiftLeft", true); stop(pad);        // unaimed: high guard
        return;
      }
      pad.hold("ShiftLeft", false);
      const kind = p.weapon ? p.weapon.kind : "sword";
      // W04 rules: he swings when the man is inside the fan + 0.15 m and
      // stops walking in at the old 0.90/0.80 ratio to the lunge's stop.
      const walkTo = w04 ? stopOf(reach, kind) * (0.90 / 0.80) : reach * 0.9;
      const hitFrom = w04 ? strikeOf(reach, kind) + 0.15 : reach + 0.15;
      if (pd > walkTo) {
        const [wx, wz] = bearingVec(p, pf.x, pf.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
      } else stop(pad);
      if (p.canAttack() && pd < hitFrom && obs.now >= S.nextAtk) {
        pad.tap("KeyJ");
        S.nextAtk = obs.now + 350 + rnd() * 450;
      }
    },
  };
}

/**
 * Duelist: 180 ms +/- 40 ms reaction delay. Holds measure, guards on the line
 * the glyph shows, parries attacks it has seen twice (60%), side-steps
 * thrusts, punishes openings, opens a long-held guard, breaks off below 30%
 * stamina.
 */
function duelist(seed, rules) {
  const w04 = rules !== "pre_w04";
  const rnd = mulberry(seed ^ 0xd0e115);
  const per = new Perception(() => 140 + rnd() * 80);
  const S = {
    latched: -1, def: null, defSeq: -1, defLine: null, defUntil: -1, parryAt: 0, stepAt: 0,
    seenLines: {}, side: rnd() < 0.5 ? 1 : -1, sideFlip: 0,
    mode: "measure", nextEntry: 600, swingAt: -1e9, punishUntil: -1, foeTouched: true,
  };
  return {
    observe(obs) { const n = nearestFoe(obs.self, obs.foes); per.record(obs, n ? n.f : null); },
    decide(obs, pad) {
      const p = obs.self;
      const seen = per.perceive(obs.now);
      const pf = seen.foe;
      if (!pf || !pf.alive || !nearestFoe(p, obs.foes)) { stop(pad); pad.hold("ShiftLeft", false); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      const stamFrac = p.stamina / p.maxStamina;

      // Own feedback (after the reaction delay): a parry or a matched block of
      // ours opens a punish window.
      for (const e of seen.events) {
        if ((e.type === "parry" || e.type === "block") && e.target === p.id) S.punishUntil = obs.now + 600;
        // Did the opponent's current blow touch anything (a body, a guard, a
        // blade)? If his recovery follows a blow that touched nothing, he whiffed.
        if (e.type === "swing" && e.id === pf.id) S.foeTouched = false;
        if ((e.type === "hit" || e.type === "block" || e.type === "parry") && e.attacker === pf.id) S.foeTouched = true;
        if (e.type === "clash" && (e.a === pf.id || e.b === pf.id)) S.foeTouched = true;
      }

      // --- defence: one latched reaction per perceived swing -----------------
      if (pf.phase === "windup" && pf.seq !== S.latched && pd < 3.6) {
        S.latched = pf.seq;
        const line = pf.line || "high";
        const prior = S.seenLines[line] || 0;
        S.seenLines[line] = prior + 1;
        // Estimated impact time, extrapolated from the telegraph sweep. The
        // sweep itself is exact (the fan IS the sim's timing), so a person's
        // error is in the hands: anticipated presses carry the same +/-40 ms
        // jitter as the reaction delay, or the persona would time parries and
        // steps to the tick, which nobody does.
        const impactAt = pf.at + Math.max(0, (pf.windupT - pf.phaseT)) * 1000 + (rnd() * 80 - 40);
        // The quick-step (Space, 22 stamina, 0.28 s i-frames) against a
        // thrust. Before the W04 finishing pass this key was a 3.6 m roll
        // standing in for it.
        if (line === "thrust" && p.stamina >= 24) {
          S.def = "step"; S.stepAt = impactAt - 200;
        } else if (prior >= 2 && rnd() < 0.6) {
          // VERB-PROXY(timing-only parry): today a parry also needs the guard
          // line to match, so the attempt is a matched guard raised late.
          S.def = "parry"; S.parryAt = impactAt - 120;
        } else {
          S.def = "guard";
        }
        // VERB-PROXY(heavy): "parries heavies" — no heavy exists in the sim.
        S.defSeq = pf.seq; S.defLine = line; S.defUntil = impactAt + 350;
        this.intents.set(pf.seq, S.def);
        this.notes.push({ t: obs.now, msg: `${S.def} vs ${line} swing ${pf.seq} (impact ~${Math.round(impactAt)})` });
      }
      if (S.def && obs.now > S.defUntil) S.def = null;

      if (S.def === "step") {
        if (obs.now >= S.stepAt) {
          const [wx, wz] = bearingVec(p, pf.x, pf.z, S.side * PI / 2);
          steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
          pad.hold("ShiftLeft", false);
          if (p.canAct()) pad.tap("Space");
          S.def = null;
        } else { pad.hold("ShiftLeft", false); stop(pad); }
        return;
      }
      if (S.def === "guard" || (S.def === "parry" && obs.now >= S.parryAt)) {
        guardLine(pad, p, pf.x, pf.z, S.defLine, obs);
        pad.hold("ShiftLeft", true);
        return;
      }
      if (S.def === "parry") { pad.hold("ShiftLeft", false); stop(pad); return; }  // waiting to raise late
      pad.hold("ShiftLeft", false);

      // --- break off below 30% stamina ----------------------------------------
      if (stamFrac < 0.3) S.mode = "break";
      if (S.mode === "break" && stamFrac > 0.6) S.mode = "measure";

      const attack = (line) => {
        attackLine(pad, p, pf.x, pf.z, line, obs);
        pad.tap("KeyJ");
        S.swingAt = obs.now;
      };
      // Pick a line the opponent's shield does not cover; against a weapon
      // guard any line he is not holding.
      const openLine = () => {
        const lines = ["high", "left", "right", "thrust"];
        let open = pf.coverage.length && !pf.shieldBroken ? lines.filter((l) => !pf.coverage.includes(l)) : lines.slice();
        if (pf.blocking && !pf.coverage.length) open = open.filter((l) => l !== "high");
        if (!open.length) open = lines;
        return open[Math.floor(rnd() * open.length)];
      };

      // --- punishes -------------------------------------------------------------
      const kind = p.weapon ? p.weapon.kind : "sword";
      const canHit = p.canAttack() && pd < (w04 ? landsFrom(reach, kind) + 0.05 : reach + 0.2);
      // "Takes guaranteed punishes." Before W04 any recovery was one: the
      // whole of it could be hit by a faster swing. Under the W04 rules a man
      // can cover again 0.25 s into the recovery of a light that touched
      // something, so the openings are the ones spec 4.5 lists: his whiff
      // (committed 0.15 s longer), a stagger, and our own parry or block.
      const opening = obs.now < S.punishUntil || pf.phase === "stagger" ||
        (pf.phase === "recover" && (w04 ? S.foeTouched === false : true));
      if (canHit && opening) {
        attack(openLine());
        S.punishUntil = -1; S.mode = "out"; S.nextEntry = obs.now + 900 + rnd() * 700;
        this.notes.push({ t: obs.now, msg: "punish" });
        return;
      }
      // VERB-PROXY(kick): "kicks a guard held over 1 s" — no kick today; the
      // closest answer is a cut on a line the guard does not cover.
      if (canHit && pf.blocking && pf.blockHeldT > 1.0 && S.mode !== "break") {
        attack(openLine());
        S.mode = "out"; S.nextEntry = obs.now + 900 + rnd() * 700;
        this.notes.push({ t: obs.now, msg: "open the held guard (kick proxy)" });
        return;
      }

      // --- footwork ---------------------------------------------------------------
      // just outside his blade: under the W04 rules that is his light's
      // threat range (strike range + step), not his reach
      const measure = w04 ? threatOf(pf.reach, pf.kind) + PERSONA_W04.restMargin : pf.reach + 0.45;
      if (S.mode === "out" && obs.now >= S.nextEntry && p.phase !== "windup" && p.phase !== "active") S.mode = "measure";
      if (S.mode === "measure" && obs.now >= S.nextEntry && stamFrac >= 0.5 && pf.phase !== "windup") { if (rnd() < 0.5 || pf.blocking) S.mode = "enter"; else S.nextEntry = obs.now + 800 + rnd() * 800; }
      if (obs.now >= S.sideFlip) { S.sideFlip = obs.now + 2000 + rnd() * 3000; S.side = -S.side; }

      if (S.mode === "enter") {
        if (canHit) {
          attack(openLine());
          S.mode = "out"; S.nextEntry = obs.now + 1000 + rnd() * 900;
          return;
        }
        const [wx, wz] = bearingVec(p, pf.x, pf.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
        if (obs.now - S.swingAt > 2500 && pd > 4) S.mode = "measure";
        return;
      }
      // Breaking off: before W04 one metre beyond measure (his reach + 1.45 m,
      // just outside the 2.1 x reach at which a lunge could claim a target).
      // Under the W04 rules measure is already outside his threat range, and
      // the break is the spec's "rest distance + 0.4 m" (5.1 BREAK; 2.2 "both
      // step out past 2.5 m"): 2.49 m against a gladius.
      const want = S.mode === "break" ? measure + (w04 ? 0.4 : 1.0) : measure;
      let off;
      if (pd < want - 0.2) off = PI;                   // step out
      else if (pd > want + 0.35) off = 0;              // close to measure
      else off = S.side * PI / 2;                      // circle
      const [wx, wz] = bearingVec(p, pf.x, pf.z, off);
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
    },
  };
}

// ---------------------------------------------------------------------------
// RULES "duel" (duel_rules lane, 2026-12-01): the W05 verbs exist, so the
// duelist plays the spec's persona (8.1) with them. Everyone else plays as
// under "w04" (masher, turtle, kiter and the novice never used a verb the
// rules changed; the audit bot stays a faithful port of tools/rig/bot.js —
// its K press is now a real heavy because the GAME changed, not the bot).
//
// The keys (runtime/core/input.js after this lane): J / LMB light (a press
// with the movement keys pushing toward the target is the thrust), J held
// 160 ms or K the heavy, E the kick / shield bash, Shift held the guard (a
// press inside 0.19 s of the impact is a parry if the key had been up for
// 0.35 s before it), Space + direction the quick-step, J inside 0.9 s of your
// own parry the riposte.
//
// The duelist, by the spec's own words, and the verbs each line uses:
//   holds measure ............ footwork (just outside his light threat + 0.10 m)
//   guards lights ............ guard
//   parries heavies and 60% of lights once it has seen two ... parry (timed press)
//   side-steps thrusts ....... quick-step (begun inside the wind-up)
//   kicks a guard held over 1 s ... kick
//   takes guaranteed punishes (spec 4.5 table) ... riposte after its parry;
//       a light after a whiff or a blocked chain-ender; a thrust after a
//       blocked heavy; a heavy after a reel (guard break, kicked guard,
//       parried or side-stepped heavy)
//   enters from measure ...... thrust when the gap is a thrust's, else a light
//   continues a landed light . chain (up to three), covers when blocked
//   breaks off below 30% stamina
// `no: [...]` removes verbs for the ablation (T11): "chain", "heavy",
// "thrust", "kick", "parry", "step". A removed verb is replaced by the nearest
// thing the persona still has (a parry by a plain guard, a step by a guard or
// a walk back, a thrust by walking to light range, a heavy by a light, a kick
// by waiting), never by nothing.
export const PERSONA_DUEL = {
  light: { range: 1.07, lunge: 0.55 },
  thrust: { range: 1.22, lunge: 0.90 },
  heavy: { range: 1.11, lunge: 0.95 },
  kick: { range: 1.20, lunge: 0.45, fixed: true },
  lungeStop: 0.92, restMargin: 0.10,
  parryWindow: 0.10, parryRearm: 0.35, chainWindow: 0.55,   // ship pass: the sim's DUEL.parryWindow is 0.10 s (round 4 fourth pass; this read 0.12)
};
const DUEL_VERBS = ["chain", "heavy", "thrust", "kick", "parry", "step"];
function strikeD(reach, cls) { const m = PERSONA_DUEL[cls]; return m.fixed ? m.range : reach * m.range; }
function landsD(reach, cls) { return strikeD(reach, cls) * PERSONA_DUEL.lungeStop + PERSONA_DUEL[cls].lunge; }

// ---------------------------------------------------------------------------
// ROUND 4 (D6, 2026-12-01): THE DUELIST REWRITTEN AS A COMPETENT HUMAN.
// The previous duelist parried on the exact telegraph (its parries were near-perfect), thrust
// into ready guards and kicked men who were not guarding: removing its thrust, kick or chain
// made it WIN more, and a one-rule "block whenever he swings" script beat it on half the
// ladder. This one plays the way a good player plays, with a person's hands:
//   - 180 ms reaction (perception 60 ms + the motor delay 120 ms + N(0, 60 ms), jitterPad);
//     presses of J last a seeded 70-200 ms.
//   - PARRIES ON A READ: it watches the ground fan and presses guard so that, without the
//     jitter, the press lands mid-window (DUEL.parryWindow 0.12 s before the impact); the
//     motor jitter decides whether it does. A feint (a heavy cancelled at 40-55%) is waited
//     out; a delayed blow is re-read from the fan every look until the press goes.
//   - KICKS A HELD GUARD, THEN CUTS: E on a guard held over 0.6 s, J straight after (inside
//     the kicked man's reel).
//   - HEAVIES A REELING OR SPENT MAN; STEPS THE THRUSTS AND HEAVIES IN THEIR LAST 0.25 s
//     (a read); BACK-STEPS THE MINOTAUR'S SWEEPS; side-steps a cast net.
//   - THRUSTS AS A STOP-HIT: a slow wind-up (a heavy, or any wind-up with more than its own
//     thrust's time left) started at thrust range is answered with the thrust.
//   - RIPOSTES after its own parry; CHAINS a landed light (up to three) while it has breath;
//     takes spec 4.5's guaranteed punishes; breaks off below 30% stamina.
//   - Against a spearman: waits outside the point for his thrust, steps it on the read, then
//     steps in and fights inside.
// `no: [...]` removes a verb for the ablation (T11 / D6): the nearest thing it still has is
// used instead (a parry by a plain guard, a step by a guard or a back-off, a kick by waiting,
// a heavy by a light, a thrust by a light, a chain by a single blow).
const PARRY_AIM = 50;         // ms before the impact the press is aimed at (mid-window of the sim's 0.10 s; was 60 for 0.12)
const STEP_AIM = 160;         // ms before the impact the step is aimed at (inside the last 0.25 s)
function duelistDuel(seed, no) {
  const rnd = mulberry(seed ^ 0xd0e115);
  const prnd = mulberry(seed ^ 0x77a1e5);
  const per = new Perception(() => 60);
  const S = {
    latched: -1, def: null, defUntil: -1, defSeq: -1, lightsSeen: 0, pressed: false,
    side: rnd() < 0.5 ? 1 : -1, sideFlip: 0,
    mode: "measure", nextEntry: 900 + rnd() * 700,
    open: null, openUntil: -1, kickFollow: -1,
    ownMove: null, ownLanded: false, ownBlocked: false, ownTouched: null,
    foeTouched: true, foeMove: null, foeBlockedByMe: false, foeEvadedByMe: false,
    shift: false, netSeen: -1, stepOutUntil: -1, closeUntil: -1, atkLock: -1,
  };
  const can = (v) => !no.has(v);
  let jp = null;
  return {
    observe(obs) { const n = nearestFoe(obs.self, obs.foes); per.record(obs, n ? n.f : null); if (jp) jp.flush(obs.now); },
    decide(obs, realPad) {
      if (!jp) jp = jitterPad(realPad, seed * 3 + 1);
      jp.begin(obs.now);
      const pad = jp;
      const p = obs.self;
      const seen = per.perceive(obs.now);
      const pf = seen.foe;
      // one press per blow: a press already on its way through the hands is not pressed again
      // (re-pressing every look while the motor delay runs would hold J down into a heavy)
      const tap = (code) => { if ((code === "KeyJ" || code === "KeyK" || code === "KeyE") && obs.now < S.atkLock) return; if (code === "KeyJ" || code === "KeyK" || code === "KeyE") S.atkLock = obs.now + MOTOR_MS + 180; pad.tap(code, 70 + prnd() * 130); };
      const setShift = (on) => { if (S.shift !== on) { S.shift = on; pad.hold("ShiftLeft", on); } };
      if (!pf || !pf.alive || !nearestFoe(p, obs.foes)) { stop(pad); setShift(false); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      const stamFrac = p.stamina / p.maxStamina;
      const foePole = isPole(pf.kind);
      const giant = pf.armatura === "minotaur";
      const walk = (off) => { const [wx, wz] = bearingVec(p, pf.x, pf.z, off); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); };
      // what the hands will do lands MOTOR_MS later: a press meant for time T is issued at T - MOTOR_MS
      const issueAt = (t) => t - MOTOR_MS;

      // ---- feedback (after the reaction delay) ----
      for (const e of seen.events) {
        if (e.type === "swing" && e.id === p.id && !e.upgrade) { S.ownTouched = false; S.ownLanded = false; S.ownBlocked = false; S.ownMove = e.move; }
        if (e.type === "hit" && e.attacker === p.id) { S.ownTouched = true; S.ownLanded = true; }
        if ((e.type === "block" || e.type === "parry" || e.type === "dodged") && e.attacker === p.id) { S.ownTouched = true; S.ownBlocked = true; }
        if (e.type === "swing" && e.id === pf.id && !e.upgrade) { S.foeTouched = false; S.foeMove = e.move; S.foeBlockedByMe = false; S.foeEvadedByMe = false; }
        if ((e.type === "hit" || e.type === "block" || e.type === "parry" || e.type === "kicked") && e.attacker === pf.id) S.foeTouched = true;
        if (e.type === "clash" && (e.a === pf.id || e.b === pf.id)) S.foeTouched = true;
        if (e.type === "block" && e.target === p.id) S.foeBlockedByMe = true;
        if (e.type === "dodged" && e.target === p.id) { S.foeEvadedByMe = true; S.foeTouched = true; if (foePole) S.closeUntil = obs.now + 1100; }
        if (e.type === "parry" && e.target === p.id) { S.open = "riposte"; S.openUntil = obs.now + 650; S.def = null; if (foePole) S.closeUntil = obs.now + 1800; }
        if (e.type === "guard_break" && e.id === pf.id) { S.open = "heavy"; S.openUntil = obs.now + 700; }
        // (ship pass, S1: any kick of his that landed — guarded it opened the guard, unguarded it flinched
        // him and he cannot parry the cut — is followed by the cut)
        if (e.type === "kicked" && e.attacker === p.id) { S.open = "light"; S.openUntil = obs.now + 450; }
        if (e.type === "react" && e.id === pf.id && (e.why === "parried" || e.why === "heavy_spent" || e.why === "winded")) { S.open = can("heavy") ? "heavy" : "light"; S.openUntil = obs.now + 600; }
        if (e.type === "net_throw" && e.id === pf.id) S.netSeen = obs.now;
      }
      if (obs.now > S.openUntil) S.open = null;
      const busy = p.phase === "windup" || p.phase === "active";

      // ---- the net: step out of the cone before it lands ----
      if (S.netSeen > 0 && obs.now - S.netSeen < 700 && can("step") && !busy) {
        if (p.canAct() && p.stamina >= 26 && obs.now - S.netSeen >= 250) { setShift(false); walk(S.side * PI / 2); tap("Space"); S.netSeen = -1; return; }
      }

      // ---- defence: one answer per perceived blow, re-read from the fan every look ----
      if (pf.phase === "windup" && pf.seq !== S.latched && pd < 4.4) {
        S.latched = pf.seq; S.pressed = false;
        const cls = pf.move || "light";
        let def;
        // SHIP PASS (S1): a kick now lands on an unguarded man too (and cannot be parried): step it on the
        // read when there is breath for the step, else walk out of its short reach; never guard it
        if (cls === "kick") def = can("step") && p.stamina >= 30 ? "kickstep" : "away";
        else if (cls === "jump") def = can("step") ? "step" : "away";       // the giant's leap: step to the SIDE
        // sweeps: only a step back clears them; from far enough, walking back out of the arc does too (and costs no breath)
        else if (giant) def = pd > 3.4 || !can("step") || p.stamina < 18 ? "away" : "backstep";
        else if (cls === "heavy") def = can("parry") && rnd() < 0.55 ? "parry" : can("step") ? "step" : "away";
        // a spear's point: on a shield it costs little (walk in behind it); bare, step it on the read
        else if (cls === "thrust" && foePole && p.shieldId && p.shieldId !== "none" && !p.shieldBroken) def = "guard";
        // bare against a spear: a slow point is parried on the read (then riposte and close), else stepped
        else if (cls === "thrust" && foePole) def = can("parry") && rnd() < 0.7 ? "parry" : can("step") ? "step" : "guard";
        else if (cls === "thrust") def = can("step") && rnd() < 0.6 ? "step" : can("parry") && rnd() < 0.5 ? "parry" : "guard";
        else { S.lightsSeen++; def = can("parry") && rnd() < 0.7 ? "parry" : "guard"; }
        S.def = def; S.defSeq = pf.seq;
        this.intents.set(pf.seq, def === "away" || def === "backstep" || def === "kickstep" ? "step" : def);
        this.notes.push({ t: obs.now, msg: `def ${def} v ${cls} seq ${pf.seq} wu ${pf.windupT && pf.windupT.toFixed(2)} ph ${pf.phaseT.toFixed(2)} at ${pf.at}` });
      }
      // the planned impact, from what the fan shows NOW (a held blow pushes it back)
      const impactAt = pf.phase === "windup" && pf.seq === S.defSeq ? pf.at + Math.max(0, pf.windupT - pf.phaseT) * 1000 : null;
      if (globalThis.__r4dbg && impactAt !== null) globalThis.__r4dbg(obs.now, { code: "IMPACT " + Math.round(impactAt) + " pfat " + Math.round(pf.at) + " wu " + pf.windupT + " ph " + pf.phaseT, on: true, at: 0 });
      if (S.def && pf.seq === S.defSeq && pf.phase !== "windup" && pf.phase !== "active") S.def = null;   // feinted, or over
      if (S.def && !busy) {
        if (S.def === "guard") { setShift(true); stop(pad); return; }
        if (S.def === "away") { setShift(false); walk(PI); return; }
        if (S.def === "kickstep" && impactAt === null) { setShift(false); walk(PI); return; }
        if (S.def === "parry" && impactAt !== null) {
          if (!S.pressed && obs.now >= issueAt(impactAt - PARRY_AIM) - 25) { S.pressed = true; setShift(true); stop(pad); return; }
          if (S.pressed) { stop(pad); return; }
          setShift(false); stop(pad); return;                             // key up: the re-arm
        }
        if ((S.def === "step" || S.def === "backstep" || S.def === "kickstep") && impactAt !== null) {
          if (!S.pressed && obs.now >= issueAt(impactAt - STEP_AIM) - 25) {
            S.pressed = true; setShift(false);
            walk(S.def === "backstep" || S.def === "kickstep" ? PI : S.side * PI / 2);
            if (p.stamina >= 26) tap("Space");
            return;
          }
          if (S.pressed) return;
          setShift(false); stop(pad); return;
        }
        if (S.pressed && pf.phase === "active") return;
      }
      if (S.shift && !(S.def === "parry" || S.def === "guard")) setShift(false);

      // ---- against the giant: hit, then get out before he answers (a light does not stop him) ----
      if (giant && p.phase === "recover" && S.ownLanded && can("step") && p.canAct() && p.stamina >= 26) { walk(PI); tap("Space"); S.ownLanded = false; return; }
      // ---- own chain: continue a landed light while there is breath ----
      if (p.phase === "recover" && S.ownMove === "light" && S.ownLanded && can("chain") && p.chain < 3 && p.stamina > 26 && p.canAttack()) { stop(pad); tap("KeyJ"); return; }
      // ---- blocked means it is HIS turn (spec 2.2): cover and give ground out of the recovery ----
      if (p.phase === "recover" && S.ownTouched && !S.ownLanded) { setShift(true); walk(PI); return; }
      if (busy) return;

      // a man who can walk away takes a margin off the reach (a whiff is punished: 0.35 s committed);
      // a staggered, reeling or netted man stands still for it
      const still = pf.phase === "stagger";
      const lands = (cls) => pd < landsD(reach, cls) + (still ? 0.03 : -0.18);
      const light = () => { stop(pad); tap("KeyJ"); };
      const thrust = () => { walk(0); tap("KeyJ"); };
      const heavy = () => { stop(pad); tap("KeyK"); };
      const kick = () => { stop(pad); tap("KeyE"); };

      // ---- kick, then cut ----
      if (S.kickFollow > 0 && obs.now - S.kickFollow < 700 && p.canAttack()) { if (lands("light") || pd < 1.75) { light(); S.kickFollow = -1; S.mode = "out"; S.nextEntry = obs.now + 900 + rnd() * 600; return; } walk(0); return; }

      // ---- guaranteed punishes (spec 4.5) ----
      let open = S.open;
      if (!open && pf.phase === "recover" && S.foeTouched === false) open = "light";                 // his whiff
      if (!open && pf.phase === "recover" && S.foeBlockedByMe && (S.foeMove === "light3" || S.foeMove === "thrust")) open = "light";
      if (!open && pf.phase === "recover" && S.foeBlockedByMe && S.foeMove === "heavy") open = "thrust";
      if (!open && pf.phase === "recover" && S.foeEvadedByMe && S.foeMove === "heavy") open = can("heavy") ? "heavy" : "light";
      if (!open && pf.phase === "recover" && (S.foeEvadedByMe || S.foeBlockedByMe) && S.foeMove === "thrust" && foePole) {
        // slip the point and CLOSE (spec 5.4): a quick-step in, then the cut, inside his recovery
        if (pd > landsD(reach, "light") && can("step") && p.canAct() && p.stamina > 40) { walk(0); tap("Space"); S.closeUntil = obs.now + 1800; S.foeEvadedByMe = false; S.foeBlockedByMe = false; return; }
        open = "light";
      }
      if (!open && pf.phase === "recover" && S.foeEvadedByMe && (S.foeMove === "jump")) open = can("heavy") ? "heavy" : "light";
      if (!open && pf.phase === "recover" && S.foeEvadedByMe) open = "light";             // any blow he stepped
      if (!open && pf.phase === "stagger") open = pf.stamina < 15 && can("heavy") ? "heavy" : "light";
      // against the giant every blow of his costs a back-step (18): keep the breath for it
      if (open && giant && p.stamina < 40) open = null;
      if (open && p.canAttack()) {
        let did = null;
        if (open === "riposte" && (lands("light") || pd < 1.9)) { light(); did = "riposte"; }
        else if (open === "heavy" && lands("heavy") && can("heavy") && p.stamina > 30) { heavy(); did = "heavy"; }
        else if (open === "thrust" && lands("thrust") && can("thrust")) { thrust(); did = "thrust"; }
        else if (lands("light")) { light(); did = "light"; }
        else if (can("thrust") && lands("thrust") && open !== "riposte" && !giant) { thrust(); did = "thrust"; }
        if (did) { this.notes.push({ t: obs.now, msg: `punish ${open} with ${did}` }); S.open = null; S.mode = "out"; S.nextEntry = obs.now + 900 + rnd() * 700; return; }
        if (pd < 3) { walk(0); return; }                                   // close for it
      }

      // ---- the stop-hit: a slow wind-up begun at thrust range ----
      if (can("thrust") && pf.phase === "windup" && p.canAttack() && lands("thrust") && !lands("light") && !foePole &&
          (pf.move === "heavy" || (pf.windupT - pf.phaseT) > 0.45) && p.stamina > 24) {
        thrust(); this.notes.push({ t: obs.now, msg: "stop-hit thrust" }); S.mode = "out"; S.nextEntry = obs.now + 800 + rnd() * 600; return;
      }

      // ---- kick a guard held over 0.6 s ----
      if (can("kick") && pf.blocking && pf.blockHeldT > 1.0 && p.canAttack() && stamFrac > 0.3 && !giant) {
        if (pd < landsD(reach, "kick") - 0.05) { kick(); S.kickFollow = obs.now + 150; this.notes.push({ t: obs.now, msg: "kick the held guard" }); return; }
        if (pd < 2.3 && S.mode !== "break") { walk(0); return; }
      }

      // ---- stamina ----
      if (stamFrac < 0.3) S.mode = "break";
      if (S.mode === "break" && stamFrac > 0.6) S.mode = "measure";
      if (S.mode === "out" && obs.now >= S.nextEntry) S.mode = "measure";
      if (obs.now >= S.sideFlip) { S.sideFlip = obs.now + 2000 + rnd() * 3000; S.side = -S.side; }

      // ---- against a spearman: get inside the point and stay there (spec 5.3 t4 / 5.4) ----
      if (foePole) {
        const inside = obs.now < S.closeUntil || pd < 1.7;
        const shield = p.shieldId && p.shieldId !== "none" && !p.shieldBroken;
        if (inside) {
          if (p.canAttack() && lands("light") && stamFrac > 0.3 && !pf.blocking) { light(); return; }
          if (pd > 1.4) { walk(0); return; }
          walk(S.side * PI / 2); return;
        }
        // behind a shield, walk in on him with the guard up (his point costs it little)
        if (shield && stamFrac > 0.35) { setShift(true); walk(0); return; }
        // just outside his thrust's threat, circling; a man who never thrusts is walked in on, guard up
        const out = strikeD(pf.reach, "thrust") * PERSONA_DUEL.lungeStop + PERSONA_DUEL.thrust.lunge + 0.25;
        if (S.mode === "measure" && obs.now >= S.nextEntry && stamFrac > 0.6 && pf.phase === "idle" && rnd() < 0.15) {
          S.closeUntil = obs.now + 1800; walk(0); if (p.canAct() && p.stamina > 40 && can("step")) tap("Space"); return;
        }
        let off = pd < out - 0.2 ? PI : pd > out + 0.35 ? 0 : S.side * PI / 2;
        walk(off); return;
      }

      // ---- entry from measure ----
      const fl = "light";
      // the giant's arm and stride reach further than any man's (his sweep threatens ~3.1 m)
      const measure = giant ? 3.5 : strikeD(pf.reach, fl) + PERSONA_DUEL[fl].lunge + PERSONA_DUEL.restMargin;
      const gasps = pf.stamina < pf.maxStamina * 0.2 && stamFrac > 0.35;
      if (gasps && S.mode !== "break") S.mode = "enter";
      if (S.mode === "measure" && obs.now >= S.nextEntry && stamFrac >= 0.5 && pf.phase !== "windup") S.mode = "enter";
      if (S.mode === "enter" && p.canAttack()) {
        // a counter-fighter: he steps in only to open a guard (kick, then cut), on a man who gasps,
        // or now and then with a cut to make the other man answer; most of his blows are answers
        const later = () => { S.mode = "out"; S.nextEntry = obs.now + 2200 + rnd() * 2400; };
        if (pf.blocking && can("kick") && !giant) { if (pd < landsD(reach, "kick") - 0.05) { kick(); S.kickFollow = obs.now + 150; later(); return; } walk(0); return; }
        if (gasps && can("heavy") && lands("heavy") && p.stamina > 30) { heavy(); later(); return; }
        if (lands("light")) { light(); later(); return; }
        walk(0);
        if (pd > 4) S.mode = "measure";
        return;
      }
      const want = S.mode === "break" ? measure + 0.4 : measure;
      const off = pd < want - 0.2 ? PI : pd > want + 0.35 ? 0 : S.side * PI / 2;
      walk(off);
    },
  };
}

const MAKERS = { masher, audit, turtle, kiter, novice, duelist };

/** Build a persona. `seed` makes its choices reproducible. */
export function makePersona(name, { seed = 1, rules = "w04", no = [] } = {}) {
  if (name === "novice_r3") { const p = novice(seed, rules === "duel" ? "w04" : rules, "r3"); p.name = name; p.rules = rules; p.intents = new Map(); p.notes = []; return p; }
  const mk = MAKERS[name];
  if (!mk) throw new Error(`unknown persona "${name}" (have: ${PERSONA_NAMES.join(", ")})`);
  if (rules !== "w04" && rules !== "pre_w04" && rules !== "duel") throw new Error(`unknown persona rules "${rules}" (have: duel, w04, pre_w04)`);
  for (const v of no) if (!DUEL_VERBS.includes(v)) throw new Error(`unknown verb "${v}" (have: ${DUEL_VERBS.join(", ")})`);
  if (no.length && !(name === "duelist" && rules === "duel")) throw new Error("verb ablation is for the duelist under rules \"duel\"");
  const p = name === "duelist" && rules === "duel" ? duelistDuel(seed, new Set(no)) : mk(seed, rules === "duel" ? "w04" : rules);
  p.name = name; p.rules = rules;
  p.intents = new Map();
  p.notes = [];
  return p;
}
