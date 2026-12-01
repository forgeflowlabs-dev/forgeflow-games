// cheap_players — the ruler's STANDING set of cheap one-button strategies (target mode).
//
// Twenty scripts, keys only, played through sim_harness.runPersonaBout (keys ->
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

export const CHEAP_ORIGINAL = ["inclick", "heavyspam", "punisher", "backclick", "bladestand", "guardwalk", "circle", "stepcd", "back", "stand"];
export const CHEAP_XCHK = ["kickheavy", "parryfish", "stepcancel", "maxheavy", "kickspam", "guardgrapple", "runrecover", "lightmash", "holdheavy", "slownovice"];
export const CHEAP_ALL = [...CHEAP_ORIGINAL, ...CHEAP_XCHK];
/** Scripts that attack (T2: each must finish the tutorial by a real finish). */
export const CHEAP_ATTACKS = new Set(["inclick", "heavyspam", "punisher", "backclick", "bladestand", "circle", "stepcd", ...CHEAP_XCHK]);
/** Scripts whose plan includes running away (T6: no referee win by retreating). */
export const CHEAP_RETREATERS = new Set(["back", "backclick", "runrecover"]);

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
function xchk(kind, seed, personasMod) {
  const snaps = []; const evs = [];
  const DELAY = 200;
  const S = { t: 0, lastE: false, holdUntil: {}, phase: 0, pendingK: -1, mode: "in", lastJ: -1e9, guardCycle: 0, ripUntil: -1 };
  let novice = null;
  if (kind === "slownovice") novice = personasMod.makePersona("novice", { seed, rules: "duel" });
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      if (novice) { novice.observe(obs); return; }
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null, alive: f.alive });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, pad) {
      const now = obs.now;
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      if (novice) {
        // the novice persona unchanged, but every tap of J is a 200 ms press (a slow clicker)
        const proxy = { ...pad, tap: (code) => { if (code === "KeyJ") holdFor("KeyJ", 200); else pad.tap(code); }, hold: pad.hold, releaseAll: pad.releaseAll };
        novice.intents = this.intents; novice.notes = this.notes;
        novice.decide(obs, proxy);
        return;
      }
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

export function makeCheap(kind, seed = 1, personasMod = null) {
  if (CHEAP_ORIGINAL.includes(kind)) return original(kind);
  if (CHEAP_XCHK.includes(kind)) return xchk(kind, seed, personasMod);
  throw new Error(`no cheap player ${kind}`);
}
