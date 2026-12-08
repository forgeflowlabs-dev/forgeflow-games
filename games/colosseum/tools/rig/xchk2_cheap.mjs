// xchk2_cheap — the second adversarial checker's OWN cheap strategies (2026-12-01).
// None of these is in tools/rig/cheap_players.mjs. Keys only, through
// sim_harness.runPersonaBout (keys -> the root's Input -> the boot.js attack buffer
// -> Match). The foe is read through a 200 ms perception delay (as xchk_cheap did);
// own state is read live. Nothing here writes fighter state.
//
//   node tools/rig/xchk2_cheap.mjs [--root=.] [--seeds=100] [--bouts=t2,v1,m1,c1,l2] [--only=a,b] [--workers=4]
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const XCHK2 = ["maxthrust", "kickthrust", "stepinheavy", "reflexparry", "feintbait", "blockchain", "sideanswer", "hitrun"];

function steer(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

export function makeX(kind) {
  const snaps = []; const evs = [];
  const DELAY = 200;
  const S = { phase: 0, t: 0, holdUntil: {}, seenSwing: null, lastSwingId: null, blockedAt: -1e9, chainLeft: 0, lastJ: -1e9 };
  return {
    intents: new Map(), notes: [],
    observe(obs) {
      let f = null, d = 1e9;
      for (const x of obs.foes) { if (!x.alive) continue; const dd = Math.hypot(x.x - obs.self.x, x.z - obs.self.z); if (dd < d) { d = dd; f = x; } }
      if (f) snaps.push({ at: obs.now, id: f.id, x: f.x, z: f.z, phase: f.phase, blocking: !!f.blocking, move: f._move ? f._move.id : null });
      while (snaps.length > 2 && snaps[1].at < obs.now - 1500) snaps.shift();
      for (const e of obs.events || []) evs.push({ at: obs.now, e });
    },
    decide(obs, pad) {
      const now = obs.now;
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

if (!isMainThread && workerData && workerData.xchk2cheap) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  parentPort.on("message", (t) => {
    const out = [];
    for (let s = t.s0; s < t.s0 + t.n; s++) {
      const r = H.runPersonaBout(M, makeX(t.script), t.bout, s);
      out.push({ seed: s, won: r.won, end: r.end, fightS: r.fightS, swingsP: r.swingsP, hitsP: r.hitsP, hitsA: r.hitsA, minHp: r.minHp });
    }
    parentPort.postMessage({ t, out });
  });
} else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
  const seeds = +arg("seeds", 100), base = +arg("base", 1);
  const bouts = arg("bouts", "t2,v1,m1,c1,l2").split(",");
  const scripts = arg("only", XCHK2.join(",")).split(",");
  const tasks = [];
  for (const script of scripts) for (const bout of bouts) for (let s = 0; s < seeds; s += 25) tasks.push({ script, bout, s0: base + s, n: Math.min(25, seeds - s) });
  const res = {};
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    const n = Math.max(1, Math.min(+arg("workers", 4), tasks.length, os.cpus().length));
    const feed = (w) => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root, xchk2cheap: true } });
      w.on("message", ({ t, out }) => { (res[`${t.script}|${t.bout}`] ||= []).push(...out); if (++done === tasks.length) resolve(); feed(w); });
      w.on("error", reject);
      feed(w);
    }
  });
  const med = (xs) => { const v = xs.filter((x) => x != null).sort((a, b) => a - b); return v.length ? v[Math.floor(v.length / 2)] : null; };
  console.log(`xchk2 cheap strategies, ${seeds} seeds from ${base}, root ${root}`);
  console.log("script        " + bouts.map((b) => b.padStart(16)).join(""));
  for (const sc of scripts) {
    const cells = bouts.map((b) => { const rs = res[`${sc}|${b}`] || []; const w = rs.filter((r) => r.won).length; const ref = rs.filter((r) => r.won && r.end === "referee").length; return `${w}/${rs.length}${ref ? ` r${ref}` : ""} ${med(rs.map((r) => r.fightS))?.toFixed(0) ?? "-"}s`.padStart(16); });
    console.log(sc.padEnd(14) + cells.join(""));
  }
  const sw = scripts.map((sc) => `${sc}: swings/hits-by/hits-on (median, ${bouts.join("/")}) ` + bouts.map((b) => { const rs = res[`${sc}|${b}`] || []; return `${med(rs.map((r) => r.swingsP))}/${med(rs.map((r) => r.hitsP))}/${med(rs.map((r) => r.hitsA))}`; }).join(" "));
  console.log(sw.join("\n"));
}
