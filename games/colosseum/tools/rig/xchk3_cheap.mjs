// xchk3_cheap — the third checker's own cheap strategies (round 4 adversarial check, 2026-12-01).
// Keys only, through sim_harness.runPersonaBout (kit ladder). Every script reads the foe through a
// 200 ms reaction = (200 - MOTOR_MS) perception + MOTOR_MS + N(0, 60 ms) motor jitter
// (personas.jitterPad), exactly like the standing xchk/xchk2 scripts.
//
//   node tools/rig/xchk3_cheap.mjs --root=<sim root> --scripts=a,b --bouts=t2,g1 --seeds=100 --seedbase=0 --workers=8
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const X3 = ["delayparry", "guardmash", "kickloop", "backstepper", "stophit", "restkite", "turtlekick", "heavyreel", "nethover"];

function steer(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

export function makeX3(kind, seed, P) {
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
      if (!pf) { stopMove(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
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
          if (now < S.ripUntil && can) { pad.hold("ShiftLeft", false); S.holdUntil.ShiftLeft = -1; stopMove(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (newSwing) S.phase = 1;
          if (S.phase === 1 && now - S.swingAt >= 300 - 200) { holdFor("ShiftLeft", 300); S.phase = 0; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (pd > 2.1) st(wx, wz); else if (pd < 1.7) st(-wx, -wz); else stopMove(pad);
          break;
        }
        // 2. guard mashing: tap the guard every ~150 ms forever at measure; riposte any parry; J on openings
        case "guardmash": {
          if (now < S.ripUntil && can) { stopMove(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (now - S.lastG >= 150) { pad.tap("ShiftLeft", 90); S.lastG = now; }
          if (pd > 2.0) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          break;
        }
        // 3. kick loop: walk in, E, J, E, J ... never guard
        case "kickloop": {
          if (pd > 1.4) { st(wx, wz); break; }
          stopMove(pad);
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
          if (pd > 2.4) st(wx, wz); else if (pd < 2.0) st(-wx, -wz); else stopMove(pad);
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
          if (pd > 1.7) st(wx, wz); else stopMove(pad);
          if (can && pd < 2.0 && now - S.lastJ > 250) { pad.tap("KeyJ"); S.lastJ = now; }
          break;
        }
        // 7. turtle-kick: guard held; when he is guarding or recovering at <= 1.6 m, drop it, kick, then J; re-guard
        case "turtlekick": {
          if (S.phase === 1) { if (now - S.t > 250 && can) { pad.tap("KeyJ"); S.phase = 2; S.t = now; } else if (now - S.t > 900) S.phase = 0; break; }
          if (S.phase === 2) { if (now - S.t > 450) S.phase = 0; break; }
          if (pd > 1.5) { pad.hold("ShiftLeft", true); st(wx, wz); break; }
          stopMove(pad);
          if ((pf.blocking || openFoe) && can && p.stamina > 25) { pad.hold("ShiftLeft", false); pad.tap("KeyE"); S.phase = 1; S.t = now; break; }
          pad.hold("ShiftLeft", true);
          break;
        }
        // 8. heavy into a reel: J J J (no move key), and K whenever he is staggered/reeling
        case "heavyreel": {
          if (pd > 1.6) { st(wx, wz); break; }
          stopMove(pad);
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

if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  parentPort.on("message", (t) => {
    const out = [];
    for (let s = t.s0; s < t.s0 + t.n; s++) {
      const r = t.script.startsWith("P:") ? H.runPersonaBout(M, (() => { const q = P.makePersona(t.script.slice(2), { seed: s, rules: "duel" }); q.intents ||= new Map(); q.notes ||= []; return q; })(), t.bout, s, { kit: "ladder" })
        : H.runPersonaBout(M, makeX3(t.script, s, P), t.bout, s, { kit: "ladder" });
      out.push({ won: r.won, end: r.end, fightS: r.fightS, raw: r.worst3sRaw, ridden: r.riddenAny, quiet: r.maxQuiet, hitsP: r.hitsP, hitsA: r.hitsA, swingsP: r.swingsP });
    }
    parentPort.postMessage({ t, out });
  });
} else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
  const scripts = arg("scripts", X3.join(",")).split(","), bouts = arg("bouts", "t2,g1,g4,v1,m1,c1,l2").split(",");
  const seeds = +arg("seeds", 100), sb = +arg("seedbase", 0);
  const tasks = [];
  for (const script of scripts) for (const bout of bouts) for (let s = 0; s < seeds; s += 25) tasks.push({ script, bout, s0: 1 + sb + s, n: Math.min(25, seeds - s) });
  const agg = {};
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    const n = Math.max(1, Math.min(8, +arg("workers", 8), tasks.length));
    const feed = (w) => { if (next < tasks.length) { const i = next++; w.postMessage(tasks[i]); } else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
      w.on("message", ({ t, out }) => { (agg[`${t.script}|${t.bout}`] ||= []).push(...out); if (++done === tasks.length) resolve(); feed(w); });
      w.on("error", reject); feed(w);
    }
  });
  console.log(`xchk3 root ${root} seeds ${sb + 1}..${sb + seeds}, 200 ms reaction + motor N(120, 60) ms, kit ladder`);
  console.log("script".padEnd(12) + bouts.map((b) => b.padStart(14)).join(""));
  for (const script of scripts) {
    let line = script.padEnd(12);
    for (const bout of bouts) {
      const rs = agg[`${script}|${bout}`] || [];
      const w = rs.filter((r) => r.won).length, ref = rs.filter((r) => r.end === "referee").length, refW = rs.filter((r) => r.won && r.end === "referee").length;
      line += `${String(Math.round(100 * w / rs.length)).padStart(5)}% r${String(ref).padStart(2)}/${String(refW).padStart(2)}w`.padStart(14);
    }
    console.log(line);
  }
}
