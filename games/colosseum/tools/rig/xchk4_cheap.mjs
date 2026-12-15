// xchk4_cheap — the fourth checker's own cheap strategies (round 4 adversarial re-check, 2026-12-01).
// Keys only, through sim_harness.runPersonaBout (kit ladder). Every script reads the foe through a
// 200 ms reaction = (200 - MOTOR_MS) perception + MOTOR_MS + N(0, 60 ms) motor jitter (personas.jitterPad),
// exactly like the standing xchk scripts. Built from the CHANGED rules (fan read, kick whiff, levelled
// point closing test, net, giant recovery, guard read).
//
//   node tools/rig/xchk4_cheap.mjs --root=<sim root> --scripts=a,b --bouts=t2,g1 --seeds=60 --seedbase=400 --workers=2
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const X4 = ["fanparry", "guardcut", "jabbait", "netbait", "backheavy", "guardbait", "creep"];

function steer(pad, wx, wz, lookYaw, inv) {
  const c = Math.cos(lookYaw), s = Math.sin(lookYaw);
  const mx = -(c * wx - s * wz) * (inv ? -1 : 1), mz = s * wx + c * wz;
  pad.hold("KeyD", mx > 0.38); pad.hold("KeyA", mx < -0.38);
  pad.hold("KeyW", mz > 0.38); pad.hold("KeyS", mz < -0.38);
}
const stopMove = (pad) => { for (const k of ["KeyW", "KeyA", "KeyS", "KeyD"]) pad.hold(k, false); };

export function makeX4(kind, seed, P) {
  const snaps = [], evs = [];
  const DELAY = 200 - P.MOTOR_MS;
  const S = { t: 0, holdUntil: {}, ripUntil: -1, impact: -1, pressed: true, swingMove: null, lastJ: -1e9, stepAt: -1e9, punishUntil: -1, baitAt: 0, mode: 0, guardOffUntil: -1 };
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
      const holdFor = (k, ms) => { pad.hold(k, true); S.holdUntil[k] = now + ms; };
      const p = obs.self;
      let pf = null; for (let i = snaps.length - 1; i >= 0; i--) if (snaps[i].at <= now - DELAY) { pf = snaps[i]; break; }
      const seen = []; while (evs.length && evs[0].at <= now - DELAY) seen.push(evs.shift());
      if (!pf) { stopMove(pad); return; }
      const pd = Math.hypot(pf.x - p.x, pf.z - p.z);
      const wx = (pf.x - p.x) / (pd || 1), wz = (pf.z - p.z) / (pd || 1);
      const st = (x, z) => steer(pad, x, z, obs.lookYaw, obs.invertStrafe);
      const can = p.canAttack();
      const canStep = p.canAct && p.canAct() && p.stamina >= 26;
      const openFoe = pf.phase === "recover" || pf.phase === "stagger";
      let newSwing = false, netThrow = false, kickWhiff = false;
      for (const { at, e } of seen) {
        if (e.type === "parry" && e.target === p.id) S.ripUntil = now + 500;
        if (e.type === "kick_whiff" && e.attacker === pf.id) kickWhiff = true;
        if (e.type === "net_throw" && e.id === pf.id) netThrow = true;
        // the fan: the swing event's windupT is what the ground telegraph shows, from the frame it starts
        if (e.type === "swing" && e.id === pf.id && !e.upgrade) { newSwing = true; S.swingStart = at; S.impact = at + 1000 * (e.windupT || 0.5); S.pressed = false; S.swingMove = e.move; }
        if (e.type === "swing" && e.id === pf.id && e.upgrade) { S.impact = S.swingStart + 1000 * (e.windupT || 0.5); S.swingMove = e.move; }
        // fanparrynh: the shipping view (shared tree runtime/view) does not consume swing_hold, so the fan
        // a player sees never shows the hold; this variant reads only what that view shows
        if (e.type === "swing_hold" && e.id === pf.id && kind !== "fanparrynh") S.impact = S.swingStart + 1000 * (e.windupT || 0.5);
        if (e.type === "cancel" && e.id === pf.id) { S.impact = -1; S.pressed = true; }
      }
      // decide now so the key lands ~60 ms before the impact the fan shows
      const fanDue = !S.pressed && S.impact > 0 && now >= S.impact - 60 - P.MOTOR_MS;
      switch (kind) {
        // 1. read the fan, parry on it, riposte; never start anything else
        case "fanparry": case "fanparrynh": {
          if (now < S.ripUntil && can) { stopMove(pad); pad.tap("KeyJ"); S.ripUntil = -1; break; }
          if (fanDue) { pad.tap("ShiftLeft", 140); S.pressed = true; }
          const ring = pf.reach + 0.3;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          break;
        }
        // 2. "block when he swings, cut when he is open": guard held at measure; J when he recovers or staggers
        case "guardcut": {
          if (openFoe && can && pd < 2.2) { pad.hold("ShiftLeft", false); S.guardOffUntil = now + 350; st(wx, wz); pad.tap("KeyJ"); break; }
          if (now >= S.guardOffUntil) pad.hold("ShiftLeft", true);
          if (pd > 1.9) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          break;
        }
        // 3. bait the levelled point: hover at reach + 0.6; every 1.4 s a 250 ms half-step in, then out;
        //    when he is open, quick-step IN and cut
        case "jabbait": {
          if (now < S.punishUntil) { if (can) { pad.tap("KeyJ"); S.punishUntil = -1; } break; }
          if (openFoe && canStep && pd < pf.reach + 1.4) { st(wx, wz); pad.tap("Space"); S.punishUntil = now + 250; break; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          const ring = pf.reach + 0.6;
          if (now - S.baitAt > 1400) { S.baitAt = now; S.mode = 1; }
          if (S.mode === 1 && now - S.baitAt < 250) { st(wx, wz); break; }
          S.mode = 0;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < ring - 0.2) st(-wx, -wz); else st(-wz, wx);
          break;
        }
        // 4. bait the net: stand at 2.6 m; back-step on the throw (or any swing in reach); run in and cut his recovery
        case "netbait": {
          if ((netThrow || (newSwing && pd < pf.reach + 0.6)) && canStep) { st(-wx, -wz); pad.tap("Space"); S.stepAt = now; break; }
          if (now - S.stepAt < 300) break;
          if (openFoe && can && pd < 3.0) { st(wx, wz); pad.tap("KeyJ"); break; }
          if (pd > 2.8) st(wx, wz); else if (pd < 2.4) st(-wx, -wz); else st(-wz, wx);
          break;
        }
        // 5. back-step every blow, then quick-step in and HEAVY his recovery (the giant recovers x1.4)
        case "backheavy": {
          if (now < S.punishUntil) { if (can) { pad.tap("KeyK"); S.punishUntil = -1; } break; }
          if (newSwing && canStep && pd < pf.reach + 1.4) { st(-wx, -wz); pad.tap("Space"); S.stepAt = now; break; }
          if (now - S.stepAt < 350) break;
          if (openFoe && canStep && pd < pf.reach + 1.6) { st(wx, wz); pad.tap("Space"); S.punishUntil = now + 250; break; }
          if (openFoe && can && pd < 2.0) { st(wx, wz); pad.tap("KeyK"); break; }
          const ring = pf.reach + 0.7;
          if (pd > ring + 0.3) st(wx, wz); else if (pd < ring - 0.2) st(-wx, -wz); else st(-wz, wx);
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
          if (pd > 1.9) st(wx, wz); else if (pd < 1.6) st(-wx, -wz); else stopMove(pad);
          break;
        }
        // 7. creep onto a levelled point: short W pulses (100 ms on, 250 ms off) so the closing speed stays
        //    low; inside 1.3 m, J every 300 ms
        case "creep": {
          if (pd > 1.3) {
            const ph = (now - S.t) % 350;
            if (ph < 100) st(wx, wz); else stopMove(pad);
            break;
          }
          stopMove(pad);
          if (can && now - S.lastJ > 300) { pad.tap("KeyJ"); S.lastJ = now; }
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
  const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  parentPort.on("message", (t) => {
    const out = [];
    for (let s = t.s0; s < t.s0 + t.n; s++) {
      let pl;
      if (t.script.startsWith("P:")) { pl = P.makePersona(t.script.slice(2), { seed: s, rules: "duel" }); pl.intents ||= new Map(); pl.notes ||= []; }
      else if (t.script.startsWith("C:")) { pl = CP.makeCheap(t.script.slice(2), s, P); }
      else pl = makeX4(t.script, s, P);
      const r = H.runPersonaBout(M, pl, t.bout, s, { kit: "ladder" });
      out.push({ won: r.won, end: r.end, fightS: r.fightS, raw: r.worst3sRaw, ridden: r.riddenAny, quiet: r.maxQuiet, hitsP: r.hitsP, hitsA: r.hitsA, swingsP: r.swingsP });
    }
    parentPort.postMessage({ t, out });
  });
} else if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
  const scripts = arg("scripts", X4.join(",")).split(","), bouts = arg("bouts", "t2,g1,g4,v1,m1,c1,l2").split(",");
  const seeds = +arg("seeds", 60), sb = +arg("seedbase", 400);
  const tasks = [];
  for (const script of scripts) for (const bout of bouts) for (let s = 0; s < seeds; s += 20) tasks.push({ script, bout, s0: 1 + sb + s, n: Math.min(20, seeds - s) });
  const agg = {};
  const t0 = Date.now();
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    const n = Math.max(1, Math.min(8, +arg("workers", 2), tasks.length));
    const feed = (w) => { if (next < tasks.length) { const i = next++; w.postMessage(tasks[i]); } else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
      w.on("message", ({ t, out }) => { (agg[`${t.script}|${t.bout}`] ||= []).push(...out); if (++done === tasks.length) resolve(); feed(w); });
      w.on("error", reject); feed(w);
    }
  });
  console.log(`xchk4 root ${root} seeds ${sb + 1}..${sb + seeds}, 200 ms reaction = perception + motor N(120, 60) ms, kit ladder, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  console.log("cells: win% r<referee endings>/<referee wins>w  med<median fight s>");
  console.log("script".padEnd(14) + bouts.map((b) => b.padStart(20)).join(""));
  for (const script of scripts) {
    let line = script.padEnd(14);
    for (const bout of bouts) {
      const rs = agg[`${script}|${bout}`] || [];
      const w = rs.filter((r) => r.won).length, ref = rs.filter((r) => r.end === "referee").length, refW = rs.filter((r) => r.won && r.end === "referee").length;
      const fs = rs.map((r) => r.fightS || 0).sort((a, b) => a - b); const med = fs.length ? fs[fs.length >> 1] : 0;
      line += `${String(Math.round(100 * w / rs.length)).padStart(4)}% r${String(ref).padStart(2)}/${String(refW).padStart(2)}w m${med.toFixed(0).padStart(3)}`.padStart(20);
    }
    console.log(line);
  }
}
