// cheap_players — the ruler's STANDING set of cheap one-button strategies (target mode).
//
// Thirty-seven scripts (10 original + 10 + 8 + 9 from the three checkers), keys only, played through sim_harness.runPersonaBout (keys ->
// the root's Input -> the boot.js attack buffer -> Match). Nothing reads or writes
// fighter state except to SEE it: the foe through what the screen shows, own
// state live (a player knows his own hands).
//
//   The first ten are sim_card.mjs / sim_targets.mjs's original list (they read
//   the foe with no delay: that only makes them stricter).
//   The second ten are the adversarial checker's (tools/rig/xchk_cheap.mjs,
//   2026-12-01), moved here verbatim so they can never hide again: each reads the
//   foe through a 200 ms perception delay.
//
// makeCheap(kind, seed, personasModule) -> { observe(obs), decide(obs, pad), intents, notes }
// (ship pass: + the fourth checker's fanparry, guardcut, guardbait and the ship pass's fanstep — CHEAP_X4)

export const CHEAP_ORIGINAL = ["inclick", "heavyspam", "punisher", "backclick", "bladestand", "guardwalk", "circle", "stepcd", "back", "stand"];
export const CHEAP_XCHK = ["kickheavy", "parryfish", "stepcancel", "maxheavy", "kickspam", "guardgrapple", "runrecover", "lightmash", "holdheavy", "slownovice"];
// ROUND 4 (2026-12-01): the second checker's eight (tools/rig/xchk2_cheap.mjs makeX), moved here
// verbatim so they stand in the ruler too. reflexparry is the D1 gate's "reflex parry" player.
export const CHEAP_XCHK2 = ["maxthrust", "kickthrust", "stepinheavy", "reflexparry", "feintbait", "blockchain", "sideanswer", "hitrun"];
// ROUND 4, fourth pass (2026-12-01): the third checker's nine (tools/rig/xchk3_cheap.mjs makeX3),
// moved here verbatim (helpers renamed steer3/stopMove3): 200 ms = perception + motor N(120, 60) ms.
export const CHEAP_XCHK3 = ["delayparry", "guardmash", "kickloop", "backstepper", "stophit", "restkite", "turtlekick", "heavyreel", "nethover"];
// SHIP PASS (2026-12-01): the fourth checker's defence-only scripts (tools/rig/xchk4_cheap.mjs makeX4,
// moved here verbatim) and one more of the ship pass's own: "fanstep" = fanparry that also side-steps
// the unparryable blows (the kick, the giant's sweeps) on the read instead of tapping guard into them.
export const CHEAP_X4 = ["fanparry", "guardcut", "guardbait", "fanstep"];
export const CHEAP_ALL = [...CHEAP_ORIGINAL, ...CHEAP_XCHK, ...CHEAP_XCHK2, ...CHEAP_XCHK3, ...CHEAP_X4];
/** THE WAITERS (ship pass, row D): defence-only play. No waiter may win more than the duelist + 10
 *  points on any bout from gregarius up, nor any bout on the referee's clock. (+ the turtle persona) */
export const CHEAP_WAITERS = new Set(["fanparry", "reflexparry", "delayparry", "parryfish", "guardcut", "guardbait", "fanstep"]);
/** Scripts that attack (T2: each must finish the tutorial by a real finish). */
export const CHEAP_ATTACKS = new Set(["inclick", "heavyspam", "punisher", "backclick", "bladestand", "circle", "stepcd", ...CHEAP_XCHK, ...CHEAP_XCHK2, ...CHEAP_XCHK3]);
/** The reflex-parry players (D1 gate: no more than the duelist + 10 points, never on the clock). */
// (round 4, fourth pass: + delayparry, the fixed-rhythm guard 300 ms after a seen swing; + guardmash)
export const CHEAP_REFLEX = new Set(["reflexparry", "parryfish", "delayparry", "guardmash"]);
/** Scripts whose plan includes running away (T6: no referee win by retreating). */
// (round 4, fourth pass: + the hoverers and back-steppers of the third checker)
export const CHEAP_RETREATERS = new Set(["back", "backclick", "runrecover", "backstepper", "restkite", "nethover"]);

function steer(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

// --- the original ten (sim_targets.mjs makeCheap, unchanged) ----------------------
function original(kind) {
  return {
    intents: new Map(), notes: [],
    observe() {},
    decide(obs, pad) {
      const p = obs.self;
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - p.x, x.z - p.z); if (dd < d) { d = dd; f = x; } }
      if (!f) return;
      const wx = (f.x - p.x) / (d || 1), wz = (f.z - p.z) / (d || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const click = (key = "KeyJ") => { if (d < 2.0 && p.canAttack()) pad.tap(key); };
      switch (kind) {
        case "back": st(-wx, -wz); break;                       // retreat
        case "backclick": st(-wx, -wz); click(); break;          // retreat-and-click
        case "inclick": st(wx, wz); click(); break;              // walk in and click from 2 m
        case "circle": st(-wz, wx); click(); break;              // circle strafe
        case "guardwalk": pad.hold("ShiftLeft", true); st(wx, wz); break;   // guard and walk
        case "stepcd": st(wx, wz); if (p.canAct && p.canAct() && p.stamina >= 26) pad.tap("Space"); click(); break;   // step on cooldown
        case "stand": break;
        case "heavyspam": st(wx, wz); click("KeyK"); break;      // walk in, spam the heavy
        case "punisher": {                                       // whiff punisher
          const fr = f.isBeast && f.beast ? f.beast.reach : f.weapon.reach;
          const busy = f.phase === "windup" || f.phase === "active";
          const open = f.phase === "recover" || f.phase === "stagger" || f.disarmed;
          if (busy && d < fr + 0.9) st(-wx, -wz);
          else if (open) { st(wx, wz); click(); }
          else if (d > fr + 0.7) st(wx, wz);
          else if (d < fr + 0.35) st(-wx, -wz);
          else st(-wz, wx);
          break;
        }
        case "bladestand": {
          const blade = (obs.ground || []).find((g) => obs.foes.some((x) => x.alive && x.id === g.owner));
          if (blade) {
            const bd = Math.hypot(blade.x - p.x, blade.z - p.z);
            if (bd > 0.12) st((blade.x - p.x) / bd, (blade.z - p.z) / bd); else stopMove(pad);
          } else st(wx, wz);
          click();
          break;
        }
        default: throw new Error(`no cheap player ${kind}`);
      }
    },
  };
}

// --- the checker's ten (tools/rig/xchk_cheap.mjs makeStrat, verbatim) -------------
// ROUND 4 (D1d): their 200 ms reaction now carries the persona motor jitter: they
// perceive 200 - MOTOR_MS ms late and every key operation is carried out MOTOR_MS +
// N(0, 60) ms after the decision (personas.mjs jitterPad, seeded). Stated in the ruler output.
function xchk(kind, seed, personasMod) {
  const snaps = []; const evs = [];
  const DELAY = 200 - personasMod.MOTOR_MS;
  let jp = null;
  const S = { t: 0, lastE: false, holdUntil: {}, phase: 0, pendingK: -1, mode: "in", lastJ: -1e9, guardCycle: 0, ripUntil: -1 };
  let novice = null;
  if (kind === "slownovice") novice = personasMod.makePersona("novice", { seed, rules: "duel" });
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      if (jp) jp.flush(obs.now);
      if (novice) { novice.observe(obs); return; }
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null, alive: f.alive });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, realPad) {
      const now = obs.now;
      if (novice) {
        const pad = realPad;
        for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
        const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
        // the novice persona unchanged, but every tap of J is a 200 ms press (a slow clicker)
        const proxy = { ...pad, tap: (code) => { if (code === "KeyJ") holdFor("KeyJ", 200); else pad.tap(code); }, hold: pad.hold, releaseAll: pad.releaseAll };
        novice.intents = this.intents; novice.notes = this.notes;
        novice.decide(obs, proxy);
        return;
      }
      if (!jp) jp = personasMod.jitterPad(realPad, seed * 7 + 3);
      jp.begin(now);
      const pad = jp;
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      const p = obs.self;
      let pf = null; for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= now - DELAY) { pf = snaps[i]; break; }
      const seen = []; while (evs.length && evs[0].at <= now - DELAY) seen.push(evs.shift().e);
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - p.x, x.z - p.z); if (dd < d) { d = dd; f = x; } }
      if (!f || !pf) { stopMove(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const reach = p.weapon ? p.weapon.reach : 1.35;
      const pole = p.weapon && (p.weapon.kind === "polearm" || p.weapon.kind === "lance");
      const can = p.canAttack();
      for (const e of seen) if (e.type === "parry" && e.target === p.id) S.ripUntil = now + 600;
      switch (kind) {
        case "kickheavy": {           // walk in, kick, then the heavy into the opened guard; loop
          if (pd > 1.5) { st(wx, wz); break; }
          stopMove(pad);
          if (can) { if (!S.lastE) { pad.tap("KeyE"); S.lastE = true; } else { pad.tap("KeyK"); S.lastE = false; } }
          break;
        }
        case "parryfish": {           // guard 320 ms / up 360 ms forever; riposte every parry
          if (now < S.ripUntil && can) { pad.hold("ShiftLeft", false); stopMove(pad); pad.tap("KeyJ"); S.ripUntil = -1; S.guardCycle = now + 360; break; }
          if (pd > 2.0) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          if (now >= S.guardCycle) {
            if (!S.holdUntil.ShiftLeft || S.holdUntil.ShiftLeft < 0) { holdFor("ShiftLeft", 320); S.guardCycle = now + 680; }
          }
          if (pf.phase === "stagger" && can && pd < 1.9) { pad.hold("ShiftLeft", false); pad.tap("KeyJ"); }
          break;
        }
        case "stepcancel": {          // J, then a side quick-step 250 ms later, repeat
          if (pd > 1.8) { st(wx, wz); break; }
          if (can && S.phase === 0) { stopMove(pad); pad.tap("KeyJ"); S.phase = 1; S.t = now; break; }
          if (S.phase === 1 && now - S.t >= 250) { st(-wz, wx); pad.tap("Space"); S.phase = 2; S.t = now; break; }
          if (S.phase === 2 && now - S.t >= 400) S.phase = 0;
          break;
        }
        case "maxheavy": {            // hold the heavy's maximum landing distance; throw K from there
          const ring = reach * 1.11 * 0.92 + 0.95 - 0.05;
          if (pd > ring + 0.15) st(wx, wz);
          else if (pd < ring - 0.35) st(-wx, -wz);
          else stopMove(pad);
          if (can && pd <= ring + 0.05 && p.stamina > 25) pad.tap("KeyK");
          break;
        }
        case "kickspam": {            // walk in and kick whenever able
          if (pd > 1.5) st(wx, wz); else stopMove(pad);
          if (can && pd < 1.7) pad.tap("KeyE");
          break;
        }
        case "guardgrapple": {        // guard up, walk into contact; at 1.4 m drop it, kick, light, guard again
          if (S.phase === 0) { pad.hold("ShiftLeft", true); st(wx, wz); if (pd < 1.4) { S.phase = 1; S.t = now; } break; }
          if (S.phase === 1) { pad.hold("ShiftLeft", false); stopMove(pad); if (can) { pad.tap("KeyE"); S.phase = 2; S.t = now; } else if (now - S.t > 800) S.phase = 0; break; }
          if (S.phase === 2) { if (now - S.t > 350 && can) { pad.tap("KeyJ"); S.phase = 3; S.t = now; } else if (now - S.t > 1500) S.phase = 0; break; }
          if (S.phase === 3) { if (now - S.t > 500) S.phase = 0; break; }
          break;
        }
        case "runrecover": {          // mash J while fresh, run away until full, repeat
          const fr = p.stamina / p.maxStamina;
          if (S.mode === "in" && fr < 0.3) S.mode = "out";
          if (S.mode === "out" && fr > 0.92) S.mode = "in";
          if (S.mode === "out") { st(-wx, -wz); break; }
          st(wx, wz);
          if (can && pd < 2.0) pad.tap("KeyJ");
          break;
        }
        case "lightmash": {           // stand at light range, no movement key, J every 300 ms: full chains
          if (pd > (pole ? 2.3 : 1.75)) st(wx, wz); else stopMove(pad);
          if (now - S.lastJ > 300 && pd < 2.0) { pad.tap("KeyJ"); S.lastJ = now; }
          break;
        }
        case "holdheavy": {           // walk in; press J and keep it down 220 ms (hold-to-heavy), repeat
          if (pd > 1.6) st(wx, wz); else stopMove(pad);
          if (can && pd < 2.2 && !(S.holdUntil.KeyJ >= 0)) holdFor("KeyJ", 220);
          break;
        }
        default: throw new Error(kind);
      }
    },
  };
}


// --- the second checker's eight (tools/rig/xchk2_cheap.mjs makeX, verbatim; round 4) ---
// Same perception and the same motor jitter as the ten above.
function xchk2(kind, seed, personasMod) {
  const snaps = []; const evs = [];
  const DELAY = 200 - personasMod.MOTOR_MS;
  const S = { phase: 0, t: 0, holdUntil: {}, seenSwing: null, lastSwingId: null, blockedAt: -1e9, chainLeft: 0, lastJ: -1e9 };
  let jp = null;
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      if (jp) jp.flush(obs.now);
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, realPad) {
      const now = obs.now;
      if (!jp) jp = personasMod.jitterPad(realPad, seed * 11 + 5);
      jp.begin(now);
      const pad = jp;
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      const p = obs.self;
      let pf = null; for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= now - DELAY) { pf = snaps[i]; break; }
      const seen = []; while (evs.length && evs[0].at <= now - DELAY) seen.push(evs.shift().e);
      if (!pf) { stopMove(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const reach = p.weapon ? p.weapon.reach : 1.35;
      const can = p.canAttack();
      const busyFoe = pf.phase === "windup" || pf.phase === "active";
      const openFoe = pf.phase === "recover" || pf.phase === "stagger";
      for (const e of seen) {
        if (e.type === "block" && e.target === p.id) S.blockedAt = now;
        if (e.type === "swing" && e.id !== p.id) S.seenSwing = { at: now, id: e.swingId ?? e.sid ?? `${e.id}:${now}` };
      }
      switch (kind) {
        case "maxthrust": {            // hold the thrust's threat ring; W+J thrust from there; back-pedal out
          const ring = reach * 1.22 * 0.92 + 0.9 - 0.1;
          if (S.phase === 1) { st(-wx, -wz); if (now - S.t > 700) S.phase = 0; break; }
          if (pd > ring + 0.2) st(wx, wz);
          else if (pd < ring - 0.4) st(-wx, -wz);
          else stopMove(pad);
          if (can && pd <= ring + 0.1 && p.stamina > 20) { st(wx, wz); pad.tap("KeyJ"); S.phase = 1; S.t = now; }
          break;
        }
        case "kickthrust": {           // walk in, kick, then the thrust at once (W+J) into the reel; loop
          if (S.phase === 0) { if (pd > 1.45) { st(wx, wz); break; } stopMove(pad); if (can) { pad.tap("KeyE"); S.phase = 1; S.t = now; } break; }
          if (S.phase === 1) { if (can && now - S.t > 120) { st(wx, wz); pad.tap("KeyJ"); S.phase = 2; S.t = now; } else if (now - S.t > 1200) S.phase = 0; break; }
          if (now - S.t > 500) S.phase = 0;
          break;
        }
        case "stepinheavy": {          // from ~3 m: quick-step IN (W+Space), then K at once
          if (S.phase === 0) {
            if (pd > 3.2) { st(wx, wz); break; }
            if (pd < 2.4) { st(-wx, -wz); break; }
            stopMove(pad);
            if (can && p.stamina > 45) { st(wx, wz); pad.tap("Space"); S.phase = 1; S.t = now; }
            break;
          }
          if (S.phase === 1) { if (now - S.t > 200) { stopMove(pad); pad.tap("KeyK"); S.phase = 2; S.t = now; } break; }
          if (now - S.t > 1800) S.phase = 0; else st(-wx, -wz);
          break;
        }
        case "reflexparry": {          // hold 2.2 m; on a seen wind-up, press and hold guard 280 ms; J on any opening
          if (S.seenSwing && S.seenSwing.id !== S.lastSwingId) { S.lastSwingId = S.seenSwing.id; if (!(S.holdUntil.ShiftLeft >= 0)) holdFor("ShiftLeft", 280); }
          if (openFoe && can && pd < 2.1) { pad.hold("ShiftLeft", false); S.holdUntil.ShiftLeft = -1; st(wx, wz); pad.tap("KeyJ"); break; }
          if (pd > 2.4) st(wx, wz); else if (pd < 1.9) st(-wx, -wz); else stopMove(pad);
          break;
        }
        case "feintbait": {            // K, cancel it with guard at 250 ms (inside the 60% commit), then J at once
          if (pd > 1.9) { st(wx, wz); break; }
          stopMove(pad);
          if (S.phase === 0 && can && p.stamina > 30) { pad.tap("KeyK"); S.phase = 1; S.t = now; break; }
          if (S.phase === 1 && now - S.t >= 250) { pad.tap("ShiftLeft"); S.phase = 2; S.t = now; break; }
          if (S.phase === 2 && now - S.t >= 220) { if (can) { st(wx, wz); pad.tap("KeyJ"); S.phase = 3; S.t = now; } else if (now - S.t > 900) S.phase = 0; break; }
          if (S.phase === 3 && now - S.t > 900) S.phase = 0;
          break;
        }
        case "blockchain": {           // guard held always at 1.8 m; after a block ON HIM, drop it and fire J J J (timed presses)
          if (S.chainLeft > 0) {
            pad.hold("ShiftLeft", false);
            if (now - S.lastJ > 380) { pad.tap("KeyJ"); S.lastJ = now; S.chainLeft--; }
            break;
          }
          if (now - S.lastJ < 1400 && S.lastJ > 0) { pad.hold("ShiftLeft", true); break; }
          pad.hold("ShiftLeft", true);
          if (pd > 1.9) st(wx, wz); else stopMove(pad);
          if (now - S.blockedAt < 250 && pd < 2.1) { S.chainLeft = 3; S.blockedAt = -1e9; }
          break;
        }
        case "sideanswer": {           // hold 2.3 m; on a seen wind-up side-step (A/D + Space); then W+J on his recovery
          if (S.seenSwing && S.seenSwing.id !== S.lastSwingId) {
            S.lastSwingId = S.seenSwing.id;
            if (p.canAct && p.canAct() && p.stamina >= 22) { st(-wz, wx); pad.tap("Space"); S.phase = 1; S.t = now; break; }
          }
          if (openFoe && can && pd < 2.4) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (S.phase === 1 && now - S.t < 400) break;
          S.phase = 0;
          if (pd > 2.5) st(wx, wz); else if (pd < 2.0) st(-wx, -wz); else stopMove(pad);
          break;
        }
        case "hitrun": {               // step in to 1.8 m, one light (no move key held), then a neutral back-step at once
          if (S.phase === 0) {
            if (pd > 1.8) { st(wx, wz); break; }
            stopMove(pad);
            if (can && p.stamina > 30) { pad.tap("KeyJ"); S.phase = 1; S.t = now; }
            break;
          }
          if (S.phase === 1) { if (now - S.t > 450) { stopMove(pad); pad.tap("Space"); S.phase = 2; S.t = now; } break; }
          if (now - S.t > 1200) S.phase = 0; else st(-wx, -wz);
          break;
        }
        default: throw new Error(kind);
      }
    },
  };
}

// --- the third checker's nine (tools/rig/xchk3_cheap.mjs makeX3, verbatim; round 4 fourth pass) ---
function steer3(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove3 = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

function xchk3(kind, seed, P) {
  const snaps = [], evs = [];
  const DELAY = 200 - P.MOTOR_MS;
  const S = { phase: 0, t: 0, holdUntil: {}, lastSwingId: null, swingAt: -1e9, swingWU: 0, ripUntil: -1, lastG: -1e9, mode: "in", lastE: false, lastJ: -1e9, stepAt: -1e9 };
  let jp = null;
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      if (jp) jp.flush(obs.now);
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null, wu: f.phase === "windup" ? obs.windupOf(f) : null, beast: !!f.isBeast, reach: f.isBeast && f.beast ? f.beast.reach : (f.weapon ? f.weapon.reach : 1.4), arch: f.armaturaId || null });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, realPad) {
      const now = obs.now;
      if (!jp) jp = P.jitterPad(realPad, seed * 17 + 9);
      jp.begin(now);
      const pad = jp;
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      const p = obs.self;
      let pf = null; for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= now - DELAY) { pf = snaps[i]; break; }
      const seen = []; while (evs.length && evs[0].at <= now - DELAY) seen.push(evs.shift().e);
      if (!pf) { stopMove3(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer3(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const can = p.canAttack();
      const busyFoe = pf.phase === "windup" || pf.phase === "active";
      const openFoe = pf.phase === "recover" || pf.phase === "stagger";
      let newSwing = false;
      for (const e of seen) {
        if (e.type === "parry" && e.target === p.id) S.ripUntil = now + 500;
        if (e.type === "swing" && e.id !== p.id && e.id === pf.id) { S.swingAt = now; S.swingWU = e.windupT || pf.wu || 0.5; newSwing = true; }
      }
      switch (kind) {
        // 1. a learned fixed rhythm: guard 300 ms after a seen swing begins (no read of the wind-up), riposte
        case "delayparry": {
          if (now < S.ripUntil && can) { pad.hold("ShiftLeft", false); S.holdUntil.ShiftLeft = -1; stopMove3(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (newSwing) S.phase = 1;
          if (S.phase === 1 && now - S.swingAt >= 300 - 200) { holdFor("ShiftLeft", 300); S.phase = 0; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (pd > 2.1) st(wx, wz); else if (pd < 1.7) st(-wx, -wz); else stopMove3(pad);
          break;
        }
        // 2. guard mashing: tap the guard every ~150 ms forever at measure; riposte any parry; J on openings
        case "guardmash": {
          if (now < S.ripUntil && can) { stopMove3(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (now - S.lastG >= 150) { pad.tap("ShiftLeft", 90); S.lastG = now; }
          if (pd > 2.0) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove3(pad);
          break;
        }
        // 3. kick loop: walk in, E, J, E, J ... never guard
        case "kickloop": {
          if (pd > 1.4) { st(wx, wz); break; }
          stopMove3(pad);
          if (can && now - S.lastJ > 150) { pad.tap(S.lastE ? "KeyJ" : "KeyE"); S.lastE = !S.lastE; S.lastJ = now; }
          break;
        }
        // 4. back-step loop: hold just outside his reach; on any seen swing, S + Space; on his recovery W+J
        case "backstepper": {
          if (newSwing && p.canAct && p.canAct() && p.stamina >= 22 && pd < pf.reach + 1.4) { st(-wx, -wz); pad.tap("Space"); S.stepAt = now; break; }
          if (now - S.stepAt < 350) break;
          if (openFoe && can && pd < 2.6) { st(wx, wz); pad.tap("KeyJ"); break; }
          const ring = pf.reach + 0.7;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < ring - 0.2) st(-wx, -wz); else st(-wz, wx);
          break;
        }
        // 5. stop-hit spam: hold 2.2 m, W+J (thrust) the moment a wind-up is seen; J on openings
        case "stophit": {
          if ((busyFoe || newSwing) && can && pd < 2.6) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (openFoe && can && pd < 2.4) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (pd > 2.4) st(wx, wz); else if (pd < 2.0) st(-wx, -wz); else stopMove3(pad);
          break;
        }
        // 6. stamina-rest kiting: chain lights while above 45%, then circle out at 3.5 m (guard on seen swings) until 95%
        case "restkite": {
          const fr = p.stamina / p.maxStamina;
          if (S.mode === "in" && fr < 0.45) S.mode = "out";
          if (S.mode === "out" && fr > 0.95) S.mode = "in";
          if (S.mode === "out") {
            if (newSwing && pd < 2.6) holdFor("ShiftLeft", 400);
            if (pd < 3.5) st(-wx * 0.6 - wz * 0.8, -wz * 0.6 + wx * 0.8); else st(-wz, wx);
            break;
          }
          if (pd > 1.7) st(wx, wz); else stopMove3(pad);
          if (can && pd < 2.0 && now - S.lastJ > 250) { pad.tap("KeyJ"); S.lastJ = now; }
          break;
        }
        // 7. turtle-kick: guard held; when he is guarding or recovering at <= 1.6 m, drop it, kick, then J; re-guard
        case "turtlekick": {
          if (S.phase === 1) { if (now - S.t > 250 && can) { pad.tap("KeyJ"); S.phase = 2; S.t = now; } else if (now - S.t > 900) S.phase = 0; break; }
          if (S.phase === 2) { if (now - S.t > 450) S.phase = 0; break; }
          if (pd > 1.5) { pad.hold("ShiftLeft", true); st(wx, wz); break; }
          stopMove3(pad);
          if ((pf.blocking || openFoe) && can && p.stamina > 25) { pad.hold("ShiftLeft", false); pad.tap("KeyE"); S.phase = 1; S.t = now; break; }
          pad.hold("ShiftLeft", true);
          break;
        }
        // 8. heavy into a reel: J J J (no move key), and K whenever he is staggered/reeling
        case "heavyreel": {
          if (pd > 1.6) { st(wx, wz); break; }
          stopMove3(pad);
          if (can && pf.phase === "stagger") { pad.tap("KeyK"); S.lastJ = now; break; }
          if (can && now - S.lastJ > 300) { pad.tap("KeyJ"); S.lastJ = now; }
          break;
        }
        // 9. hover just outside net / spear range (3.4 m) and thrust in only when he whiffs (W+J from range)
        case "nethover": {
          if (openFoe && can && pd < 2.8) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (newSwing && pd < 3.0 && p.canAct && p.canAct() && p.stamina >= 22) { st(-wx, -wz); pad.tap("Space"); break; }
          if (pd > 3.6) st(wx, wz); else if (pd < 3.2) st(-wx, -wz); else st(-wz, wx);
          break;
        }
        default: throw new Error(kind);
      }
    },
  };
}


function steer4(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove4 = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

/** The fourth checker's scripts (xchk4_cheap.mjs makeX4, verbatim) + fanstep (ship pass). */
function x4(kind, seed, P) {
  const snaps = [], evs = [];
  const DELAY = 200 - P.MOTOR_MS;
  const S = { t: 0, holdUntil: {}, ripUntil: -1, impact: -1, pressed: true, swingMove: null, unparry: false, lastJ: -1e9, stepAt: -1e9, punishUntil: -1, baitAt: 0, mode: 0, guardOffUntil: -1 };
  let jp = null;
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      if (jp) jp.flush(obs.now);
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null, reach: f.isBeast && f.beast ? f.beast.reach : (f.weapon ? f.weapon.reach : 1.4) });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, realPad) {
      const now = obs.now;
      if (!jp) jp = P.jitterPad(realPad, seed * 23 + 5);
      jp.begin(now);
      const pad = jp;
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const p = obs.self;
      let pf = null; for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= now - DELAY) { pf = snaps[i]; break; }
      const seen = []; while (evs.length && evs[0].at <= now - DELAY) seen.push(evs.shift());
      if (!pf) { stopMove4(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer4(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const can = p.canAttack();
      const canStep = p.canAct && p.canAct() && p.stamina >= 26;
      const openFoe = pf.phase === "recover" || pf.phase === "stagger";
      let kickWhiff = false;
      for (const { at, e } of seen) {
        if (e.type === "parry" && e.target === p.id) S.ripUntil = now + 500;
        if (e.type === "kick_whiff" && e.attacker === pf.id) kickWhiff = true;
        // the fan: the swing event's windupT is what the ground telegraph shows, from the frame it starts
        if (e.type === "swing" && e.id === pf.id && !e.upgrade) { S.swingStart = at; S.impact = at + 1000 * (e.windupT || 0.5); S.pressed = false; S.swingMove = e.move; S.unparry = !!e.unparryable; }
        if (e.type === "swing" && e.id === pf.id && e.upgrade) { S.impact = S.swingStart + 1000 * (e.windupT || 0.5); S.swingMove = e.move; S.unparry = !!e.unparryable; }
        if (e.type === "swing_hold" && e.id === pf.id) S.impact = S.swingStart + 1000 * (e.windupT || 0.5);
        if (e.type === "cancel" && e.id === pf.id) { S.impact = -1; S.pressed = true; }
      }
      // decide now so the key lands ~60 ms before the impact the fan shows
      const fanDue = !S.pressed && S.impact > 0 && now >= S.impact - 60 - P.MOTOR_MS;
      switch (kind) {
        // 1. read the fan, parry on it, riposte; never start anything else
        case "fanparry": {
          if (now < S.ripUntil && can) { stopMove4(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (fanDue) { pad.tap("ShiftLeft", 140); S.pressed = true; }
          const ring = pf.reach + 0.3;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove4(pad);
          break;
        }
        // 1b (ship pass). fanparry, and the blows a guard cannot parry (the swing event's unparryable: every
        //    kick, the giant's sweeps) are side-stepped on the read (aimed 160 ms before the impact); never
        //    starts anything but the riposte
        case "fanstep": {
          if (now < S.ripUntil && can) { stopMove4(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (!S.pressed && S.unparry && S.impact > 0 && now >= S.impact - 160 - P.MOTOR_MS) {
            S.pressed = true;
            if (canStep) { st(-wz, wx); pad.tap("Space"); S.stepAt = now; break; }
          }
          if (now - S.stepAt < 400) break;
          if (fanDue && !S.unparry) { pad.tap("ShiftLeft", 140); S.pressed = true; }
          const ring = pf.reach + 0.3;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove4(pad);
          break;
        }
        // 2. "block when he swings, cut when he is open": guard held at measure; J when he recovers or staggers
        case "guardcut": {
          if (openFoe && can && pd < 2.2) { pad.hold("ShiftLeft", false); S.guardOffUntil = now + 350; st(wx, wz); pad.tap("KeyJ"); break; }
          if (now >= S.guardOffUntil) pad.hold("ShiftLeft", true);
          if (pd > 1.9) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove4(pad);
          break;
        }
        // 6. bait the guard-breakers: hold guard (he reads it and answers with kick / heavy); drop the guard
        //    for his kick (it whiffs), side-step his heavy on the fan's last 0.25 s; cut whatever is open
        case "guardbait": {
          if (now < S.ripUntil && can) { pad.hold("ShiftLeft", false); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (kickWhiff || (openFoe && pd < 2.1)) { if (can) { pad.hold("ShiftLeft", false); S.guardOffUntil = now + 400; st(wx, wz); pad.tap("KeyJ"); break; } }
          if (!S.pressed && S.swingMove === "kick") { pad.hold("ShiftLeft", false); S.guardOffUntil = Math.max(S.guardOffUntil, S.impact + 300); S.pressed = true; }
          if (!S.pressed && (S.swingMove === "heavy" || S.swingMove === "thrust") && S.impact > 0 && now >= S.impact - 200 - P.MOTOR_MS && canStep) {
            pad.hold("ShiftLeft", false); S.guardOffUntil = now + 500; st(-wz, wx); pad.tap("Space"); S.pressed = true; break;
          }
          if (now >= S.guardOffUntil) pad.hold("ShiftLeft", true);
          if (pd > 1.9) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove4(pad);
          break;
        }
        default: throw new Error(kind);
      }
    },
  };
}

export function makeCheap(kind, seed = 1, personasMod = null) {
  if (CHEAP_X4.includes(kind)) return x4(kind, seed, personasMod);
  if (CHEAP_XCHK3.includes(kind)) return xchk3(kind, seed, personasMod);
  if (CHEAP_XCHK2.includes(kind)) return xchk2(kind, seed, personasMod);
  if (CHEAP_ORIGINAL.includes(kind)) return original(kind);
  if (CHEAP_XCHK.includes(kind)) return xchk(kind, seed, personasMod);
  throw new Error(`no cheap player ${kind}`);
}
