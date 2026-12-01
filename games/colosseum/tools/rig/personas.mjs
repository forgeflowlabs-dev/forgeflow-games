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

/** Masher: walks straight in, attacks whenever able, never defends. */
function masher() {
  return {
    observe() {},
    decide(obs, pad) {
      const n = nearestFoe(obs.self, obs.foes);
      if (!n) { stop(pad); return; }
      const [wx, wz] = bearingVec(obs.self, n.f.x, n.f.z, 0);
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);   // walking in = thrust line
      if (obs.self.canAttack()) pad.tap("KeyJ");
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
function novice(seed, rules) {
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
      if (S.mode === "measure" && obs.now >= S.nextEntry && stamFrac >= 0.5 && pf.phase !== "windup") S.mode = "enter";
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
  parryWindow: 0.19, parryRearm: 0.35, chainWindow: 0.55,
};
const DUEL_VERBS = ["chain", "heavy", "thrust", "kick", "parry", "step"];
function strikeD(reach, cls) { const m = PERSONA_DUEL[cls]; return m.fixed ? m.range : reach * m.range; }
function landsD(reach, cls) { return strikeD(reach, cls) * PERSONA_DUEL.lungeStop + PERSONA_DUEL[cls].lunge; }

function duelistDuel(seed, no) {
  const rnd = mulberry(seed ^ 0xd0e115);
  const per = new Perception(() => 140 + rnd() * 80);
  const S = {
    latched: -1, def: null, defAt: 0, defUntil: -1, lightsSeen: 0,
    side: rnd() < 0.5 ? 1 : -1, sideFlip: 0,
    mode: "measure", nextEntry: 700 + rnd() * 600,
    open: null, openUntil: -1,         // a guaranteed punish waiting to be taken
    ownSeq: 0, ownTouched: null, ownMove: null, ownLanded: false, ownBlocked: false,
    foeTouched: true, foeMove: null, foeBlockedByMe: false, foeEvadedByMe: false,
    shift: false, shiftUpAt: -1e9, guardSince: -1e9,
  };
  const can = (v) => !no.has(v);
  return {
    observe(obs) { const n = nearestFoe(obs.self, obs.foes); per.record(obs, n ? n.f : null); },
    decide(obs, pad) {
      const p = obs.self;
      const seen = per.perceive(obs.now);
      const pf = seen.foe;
      const setShift = (on) => {
        if (on && !S.shift) S.guardSince = obs.now;
        if (!on && S.shift) S.shiftUpAt = obs.now;
        S.shift = on; pad.hold("ShiftLeft", on);
      };
      if (!pf || !pf.alive || !nearestFoe(p, obs.foes)) { stop(pad); setShift(false); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const reach = p.weapon ? p.weapon.reach : 1.3;
      const pole = p.weapon && isPole(p.weapon.kind);
      const stamFrac = p.stamina / p.maxStamina;

      // ---- feedback, after the reaction delay ----
      for (const e of seen.events) {
        if (e.type === "swing" && e.id === p.id && !e.upgrade) { S.ownTouched = false; S.ownLanded = false; S.ownBlocked = false; S.ownMove = e.move; }
        if (e.type === "hit" && e.attacker === p.id) { S.ownTouched = true; S.ownLanded = true; }
        if ((e.type === "block" || e.type === "parry" || e.type === "dodged") && e.attacker === p.id) { S.ownTouched = true; S.ownBlocked = true; }
        if (e.type === "swing" && e.id === pf.id) { S.foeTouched = false; S.foeMove = e.move; S.foeBlockedByMe = false; S.foeEvadedByMe = false; }
        if ((e.type === "hit" || e.type === "block" || e.type === "parry" || e.type === "kicked") && e.attacker === pf.id) S.foeTouched = true;
        if (e.type === "clash" && (e.a === pf.id || e.b === pf.id)) S.foeTouched = true;
        if (e.type === "block" && e.target === p.id) S.foeBlockedByMe = true;
        if (e.type === "dodged" && e.target === p.id) { S.foeEvadedByMe = true; S.foeTouched = true; }
        // spec 4.5: what each opening guarantees
        if (e.type === "parry" && e.target === p.id) { S.open = "riposte"; S.openUntil = obs.now + 700; S.def = null; }
        if (e.type === "block" && e.target === p.id && S.def === "guard") S.defUntil = Math.min(S.defUntil, obs.now + 60);
        if (e.type === "guard_break" && e.id === pf.id) { S.open = "heavy"; S.openUntil = obs.now + 800; }
        if (e.type === "kicked" && e.attacker === p.id && e.guarded) { S.open = "heavy"; S.openUntil = obs.now + 700; }
      }
      if (obs.now > S.openUntil) S.open = null;

      // ---- defence: one latched answer per perceived blow ----
      if (pf.phase === "windup" && pf.seq !== S.latched && pd < 4.2) {
        S.latched = pf.seq;
        const cls = pf.move || "light";
        const impactAt = pf.at + Math.max(0, (pf.windupT - pf.phaseT)) * 1000 + (rnd() * 80 - 40);
        let def;
        if (cls === "kick") def = "away";                                    // guard loses to the kick
        else if (cls === "heavy") def = can("parry") ? "parry" : can("step") ? "step" : "guard";
        else if (cls === "thrust") def = can("step") ? "step" : "guard";
        else if (cls === "light" || cls === "light3") {
          S.lightsSeen++;
          def = S.lightsSeen > 2 && can("parry") && rnd() < 0.6 ? "parry" : "guard";
        } else def = "guard";
        S.def = def; S.defAt = def === "parry" ? impactAt - 110 : def === "step" ? obs.now : obs.now;
        S.defUntil = impactAt + (def === "step" ? 120 : 300);
        this.intents.set(pf.seq, def === "away" ? "none" : def);
      }
      if (S.def && obs.now > S.defUntil) S.def = null;
      // a blow the sim is about to land can't be dodged by a man in his own swing; the
      // persona only commits defence when its hands are free
      const busy = p.phase === "windup" || p.phase === "active";
      if (S.def && !busy) {
        if (S.def === "step") {
          setShift(false);
          const [wx, wz] = bearingVec(p, pf.x, pf.z, S.side * PI / 2);
          steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
          if (p.canAct()) pad.tap("Space");
          S.def = null;
          return;
        }
        if (S.def === "away") {
          setShift(false);
          const [wx, wz] = bearingVec(p, pf.x, pf.z, PI);
          steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
          return;
        }
        if (S.def === "guard" || (S.def === "parry" && obs.now >= S.defAt)) {
          // a timed parry needs the key to have been up for the re-arm
          setShift(true); stop(pad);
          return;
        }
        if (S.def === "parry") {
          // waiting to press late: the key must be up (re-arm)
          setShift(false); stop(pad);
          return;
        }
      }

      // ---- own chain: continue a landed light, cover a blocked one ----
      if (p.phase === "recover" && (S.ownMove === "light") && S.ownTouched !== null) {
        if (S.ownLanded && can("chain") && p.chain < 3 && p.stamina > 20) {
          setShift(false); stop(pad);
          if (p.canAttack()) pad.tap("KeyJ");
          return;
        }
        if (S.ownBlocked) { setShift(true); const [wx, wz] = bearingVec(p, pf.x, pf.z, PI); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); return; }
      }
      if (busy) { setShift(false); return; }
      setShift(false);

      // ---- guaranteed punishes (spec 4.5) ----
      const inLight = pd < landsD(reach, pole ? "thrust" : "light") + 0.05;
      const inHeavy = pd < landsD(reach, "heavy") + 0.05;
      const inThrust = pd < landsD(reach, "thrust") + 0.05;
      const light = () => { stop(pad); pad.tap("KeyJ"); };
      const thrust = () => { const [wx, wz] = bearingVec(p, pf.x, pf.z, 0); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); pad.tap("KeyJ"); };
      const heavy = () => { stop(pad); pad.tap("KeyK"); };
      let open = S.open;
      if (!open && pf.phase === "recover" && S.foeTouched === false) open = "light";            // his whiff
      if (!open && pf.phase === "recover" && S.foeBlockedByMe && (S.foeMove === "light3" || S.foeMove === "thrust")) open = "light";
      if (!open && pf.phase === "recover" && S.foeBlockedByMe && S.foeMove === "heavy") open = "thrust";
      if (!open && pf.phase === "recover" && S.foeEvadedByMe && S.foeMove === "heavy") open = "heavy";
      if (!open && pf.phase === "stagger") open = "light";
      if (open && p.canAttack()) {
        let did = null;
        if (open === "riposte" && inLight) { light(); did = "riposte"; }
        else if (open === "heavy" && inHeavy && can("heavy") && p.stamina > 30) { heavy(); did = "heavy"; }
        else if ((open === "thrust" || open === "heavy") && inThrust && can("thrust")) { thrust(); did = "thrust"; }
        else if (inLight) { light(); did = "light"; }
        if (did) {
          this.notes.push({ t: obs.now, msg: `punish ${open} with ${did}` });
          S.open = null; S.mode = "out"; S.nextEntry = obs.now + 1000 + rnd() * 800;
          return;
        }
      }
      // ---- kick a guard held over a second ----
      if (can("kick") && pf.blocking && pf.blockHeldT > 1.0 && pd < landsD(reach, "kick") + 0.05 && p.canAttack() && stamFrac > 0.25) {
        stop(pad); pad.tap("KeyE");
        this.notes.push({ t: obs.now, msg: "kick the held guard" });
        return;
      }

      // ---- stamina, footwork, entry ----
      if (stamFrac < 0.3) S.mode = "break";
      if (S.mode === "break" && stamFrac > 0.6) S.mode = "measure";
      const fl = isPole(pf.kind) ? "thrust" : "light";
      // just outside his blade (his light's threat range + 0.10 m); against a
      // polearm, inside the point: close and stay close
      const measure = isPole(pf.kind) ? 1.45 : strikeD(pf.reach, fl) + PERSONA_DUEL[fl].lunge + PERSONA_DUEL.restMargin;
      if (S.mode === "out" && obs.now >= S.nextEntry) S.mode = "measure";
      // PRESS WHEN HE GASPS (the HUD shows his stamina bar): a spent man
      // cannot hold a guard; go in now.
      const gasps = pf.stamina < pf.maxStamina * 0.25 && stamFrac > 0.35;
      if (gasps && S.mode !== "break") { S.mode = "enter"; S.press = true; }
      if (S.mode === "measure" && obs.now >= S.nextEntry && stamFrac >= 0.5 && pf.phase !== "windup") S.mode = "enter";
      if (obs.now >= S.sideFlip) { S.sideFlip = obs.now + 2000 + rnd() * 3000; S.side = -S.side; }
      if (S.mode === "enter" && p.canAttack()) {
        const later = () => { S.mode = "out"; S.press = false; S.nextEntry = obs.now + 1600 + rnd() * 1600; };
        // into a raised guard: the heavy breaks a spent man's guard; otherwise
        // wait at measure for the kick (above) or his blow
        // a raised guard is kicked (walk in to kick range: "kicks a guard held
        // over 1 s" fires above once it has been); without the kick, wait
        if (pf.blocking && !S.press && !can("kick")) { S.mode = "measure"; S.nextEntry = obs.now + 500 + rnd() * 500; }
        else if (pf.blocking && !S.press) { const [wx, wz] = bearingVec(p, pf.x, pf.z, 0); steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe); return; }
        else if (S.press && pf.blocking && inHeavy && can("heavy") && p.stamina > 30) { heavy(); later(); return; }
        else if (inLight) { light(); later(); return; }
        // a thrust from measure into a ready man is side-stepped or parried and
        // punished: the duelist counter-fights instead (walks to light range
        // only while his guard is down, else waits)
        else if (S.press && inThrust && can("thrust") && !pole) { thrust(); later(); return; }
        const [wx, wz] = bearingVec(p, pf.x, pf.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
        return;
      }
      const want = S.mode === "break" ? measure + 0.4 : measure;
      let off;
      if (pd < want - 0.2) off = PI;
      else if (pd > want + 0.35) off = 0;
      else off = S.side * PI / 2;
      const [wx, wz] = bearingVec(p, pf.x, pf.z, off);
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
    },
  };
}

const MAKERS = { masher, audit, turtle, kiter, novice, duelist };

/** Build a persona. `seed` makes its choices reproducible. */
export function makePersona(name, { seed = 1, rules = "w04", no = [] } = {}) {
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
