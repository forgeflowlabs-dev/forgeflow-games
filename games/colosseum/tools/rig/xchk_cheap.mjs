// xchk_cheap — the adversarial checker's own cheap players (2026-12-01).
// NOT part of the ruler. Cheap strategies sim_targets.mjs does not script,
// played through the same harness (sim_harness.runPersonaBout: keys -> the
// root's Input -> the boot.js attack buffer -> Match). Each reads the foe
// through a 200 ms perception delay (snapshots), its own state live.
//
//   node tools/rig/xchk_cheap.mjs [--root=.] [--seeds=100] [--base=1] [--bouts=t2,v1,m1,c1,l2] [--only=a,b]
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const STRATS = ["kickheavy", "parryfish", "stepcancel", "maxheavy", "kickspam", "guardgrapple", "runrecover", "lightmash", "holdheavy", "slownovice"];

function steer(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

function makeStrat(kind, seed, personasMod) {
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
      // timed holds: release keys whose hold ran out
      for (const [k, until] of Object.entries(S.holdUntil)) if (until >= 0 && now >= until) { pad.hold(k, false); S.holdUntil[k] = -1; }
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      if (novice) {
        // the novice persona unchanged, but every tap of J is a 200 ms press (a slow clicker)
        const proxy = { ...pad, tap: (code) => { if (code === "KeyJ") holdFor("KeyJ", 200); else pad.tap(code); }, hold: pad.hold, releaseAll: pad.releaseAll };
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
        case "parryfish": {           // guard 320 ms / up 360 ms forever (armed every press, never a "missed tap"); riposte every parry
          if (now < S.ripUntil && can) { pad.hold("ShiftLeft", false); stopMove(pad); pad.tap("KeyJ"); S.ripUntil = -1; S.guardCycle = now + 360; break; }
          if (pd > 2.0) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          if (now >= S.guardCycle) {
            if (!S.holdUntil.ShiftLeft || S.holdUntil.ShiftLeft < 0) { holdFor("ShiftLeft", 320); S.guardCycle = now + 680; }
          }
          if (pf.phase === "stagger" && can && pd < 1.9) { pad.hold("ShiftLeft", false); pad.tap("KeyJ"); }
          break;
        }
        case "stepcancel": {          // J, then a side quick-step 50-100 ms later, repeat
          if (pd > 1.8) { st(wx, wz); break; }
          if (can && S.phase === 0) { stopMove(pad); pad.tap("KeyJ"); S.phase = 1; S.t = now; break; }
          // Space 250 ms after the press: the 0.35 s buffer holds it until the
          // first tick a step is allowed (out of the swing's committed window)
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
        case "lightmash": {           // stand at light range with no movement key (cuts, not thrusts) and press J every 300 ms: full chains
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

if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  parentPort.on("message", (t) => {
    const out = [];
    for (let s = t.s0; s < t.s0 + t.n; s++) {
      const r = H.runPersonaBout(M, makeStrat(t.kind, s, P), t.bout, s);
      out.push({ won: r.won, end: r.end, fightS: r.fightS, hitsP: r.hitsP, hitsA: r.hitsA, swingsP: r.swingsP, verbs: r.mainVerbs, moves: r.mainMoves, worst3s: r.worst3s });
    }
    parentPort.postMessage({ t, out });
  });
} else {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
  const seeds = +arg("seeds", 100), base = +arg("base", 1);
  const bouts = arg("bouts", "t2,v1,m1,c1,l2").split(",");
  const only = arg("only", null);
  const kinds = only ? only.split(",") : STRATS;
  const tasks = [];
  for (const kind of kinds) for (const bout of bouts) for (let s = 0; s < seeds; s += 25) tasks.push({ kind, bout, s0: base + s, n: Math.min(25, seeds - s) });
  const res = {};
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    const n = Math.min(+arg("workers", 8), os.cpus().length - 1, tasks.length);
    const feed = (w) => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
      w.on("message", ({ t, out }) => { (res[`${t.kind}|${t.bout}`] ||= []).push(...out); done++; if (done === tasks.length) resolve(); feed(w); });
      w.on("error", reject);
      feed(w);
    }
  });
  const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  console.log(`xchk cheap players, root ${root}, seeds ${base}..${base + seeds - 1}`);
  console.log("strategy".padEnd(13) + bouts.map((b) => b.padStart(16)).join(""));
  for (const kind of kinds) {
    let line = kind.padEnd(13);
    for (const b of bouts) {
      const rs = res[`${kind}|${b}`] || [];
      const w = rs.filter((r) => r.won).length, ref = rs.filter((r) => r.won && r.end === "referee").length, dk = rs.filter((r) => !r.won && r.end === "kill").length;
      line += `${w}/${rs.length}${ref ? ` r${ref}` : ""}${dk ? ` d${dk}` : ""} ${med(rs.map((r) => r.fightS))?.toFixed(0)}s`.padStart(20);
    }
    console.log(line);
  }
  // verb use, to show each strategy did what it says
  for (const kind of kinds) {
    const rs = bouts.flatMap((b) => res[`${kind}|${b}`] || []);
    const mv = {}; for (const r of rs) for (const [k, v] of Object.entries(r.moves || {})) mv[k] = (mv[k] || 0) + v;
    const vb = {}; for (const r of rs) for (const [k, v] of Object.entries(r.verbs || {})) vb[k] = (vb[k] || 0) + v;
    console.log(`  ${kind}: moves ${JSON.stringify(mv)} verbs ${JSON.stringify(vb)}`);
  }
}
