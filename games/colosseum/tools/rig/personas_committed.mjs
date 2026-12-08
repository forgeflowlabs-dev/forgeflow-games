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

export const PERSONA_NAMES = ["masher", "audit", "turtle", "kiter", "novice", "duelist"];

const PI = Math.PI;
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
    at: obs.now,
    x: f.x, z: f.z, alive: f.alive,
    phase: f.phase, phaseT: f.phaseT,
    line: f.attackDir || null,                       // the threat glyph
    seq: f.swingSeq || 0,                            // a new telegraph appearing
    windupT: f.phase === "windup" ? obs.windupOf(f) : null,  // the ground-fan sweep
    blocking: !!f.blocking, blockHeldT: f.blockHeldT || 0,   // a raised guard
    stamina: f.stamina, maxStamina: f.maxStamina,    // HUD bars
    hp: f.hp, maxHp: f.maxHp,
    reach: f.weapon ? f.weapon.reach : 1.3,          // visible kit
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
function audit(seed) {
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
      const inRange = bd < reach + 0.15;
      let wx = (f.x - p.x) / (bd || 1), wz = (f.z - p.z) / (bd || 1);
      if (rnd() < 0.012) B.strafe = -B.strafe;
      if (bd < reach * 0.85) { const tx = -wz * B.strafe, tz = wx * B.strafe; wx = tx; wz = tz; }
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
function novice(seed) {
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
      if (pd > reach * 0.9) {
        const [wx, wz] = bearingVec(p, pf.x, pf.z, 0);
        steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
      } else stop(pad);
      if (p.canAttack() && pd < reach + 0.15 && obs.now >= S.nextAtk) {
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
function duelist(seed) {
  const rnd = mulberry(seed ^ 0xd0e115);
  const per = new Perception(() => 140 + rnd() * 80);
  const S = {
    latched: -1, def: null, defSeq: -1, defLine: null, defUntil: -1, parryAt: 0, stepAt: 0,
    seenLines: {}, side: rnd() < 0.5 ? 1 : -1, sideFlip: 0,
    mode: "measure", nextEntry: 600, swingAt: -1e9, punishUntil: -1,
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
        // VERB-PROXY(quick-step): today's dodge (Space, 22 stamina, 0.28 s
        // i-frames) stands in for the quick-step against a thrust.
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
      const canHit = p.canAttack() && pd < reach + 0.2;
      if (canHit && (obs.now < S.punishUntil || pf.phase === "recover" || pf.phase === "stagger")) {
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
      const measure = pf.reach + 0.45;                 // just outside his blade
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
      const want = S.mode === "break" ? measure + 1.0 : measure;
      let off;
      if (pd < want - 0.2) off = PI;                   // step out
      else if (pd > want + 0.35) off = 0;              // close to measure
      else off = S.side * PI / 2;                      // circle
      const [wx, wz] = bearingVec(p, pf.x, pf.z, off);
      steer(pad, wx, wz, obs.lookYaw, obs.invertStrafe);
    },
  };
}

const MAKERS = { masher, audit, turtle, kiter, novice, duelist };

/** Build a persona. `seed` makes its choices reproducible. */
export function makePersona(name, { seed = 1 } = {}) {
  const mk = MAKERS[name];
  if (!mk) throw new Error(`unknown persona "${name}" (have: ${PERSONA_NAMES.join(", ")})`);
  const p = mk(seed);
  p.name = name;
  p.intents = new Map();
  p.notes = [];
  return p;
}
