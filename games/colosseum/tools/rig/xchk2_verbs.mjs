// xchk2_verbs — do the verbs DO anything? (checker 2, 2026-12-01)
// Per persona and duel bout: kicks thrown v kicks that connect (guarded / unguarded), side and
// back steps v evades, parries made, the 3-second cap's ridden blows, and the worst 3 s burst
// counted on the blows' FULL damage (what the cap hides) v what was taken.
//   node tools/rig/xchk2_verbs.mjs [--seeds=30] [--personas=duelist,novice] [--workers=3]
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const BOUTS = ((process.argv.find((x) => x.startsWith("--bouts=")) || "").slice(8) || "t2,t4,g1,g4,g5,v1,v4,v5,p4,m1,c1,c4,l2,l3").split(",");

if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  const X = await import(pathToFileURL(path.join(HERE, "xchk2_cheap.mjs")).href);
  const origEmit = M.Combat.prototype.emit;
  let evs = null, maxHp = null;
  M.Combat.prototype.emit = function (type, data) {
    const e = origEmit.call(this, type, data);
    if (evs) { evs.push({ ...data, ...(e || {}), type, t: this.time }); if (maxHp === null) { const p = this.fighters.find((x) => x.id === "player"); if (p) maxHp = p.maxHp; } }
    return e;
  };
  parentPort.on("message", (t) => {
    const out = [];
    for (let s = t.s0; s < t.s0 + t.n; s++) {
      evs = []; maxHp = null;
      const per = t.persona.startsWith("x:") ? X.makeX(t.persona.slice(2)) : P.makePersona(t.persona, { seed: s, rules: "duel" }); per.intents ||= new Map(); per.notes ||= [];
      const r = H.runPersonaBout(M, per, t.bout, s);
      const E = evs; evs = null;
      const side = (id) => (id === "player" ? "P" : "F");
      const o = { won: r.won, end: r.end, P: {}, F: {} };
      const inc = (sd, k, n = 1) => { o[sd][k] = (o[sd][k] || 0) + n; };
      for (const e of E) {
        if (e.type === "swing" && !e.upgrade) { inc(side(e.id), "sw_" + e.move); if (e.move === "light3" || (e.move === "light" && e.chain === 3)) inc(side(e.id), "sw_chain3"); }
        else if (e.type === "kicked") inc(side(e.attacker), e.guarded ? "kickOpen" : "kickBody");
        else if (e.type === "dodge") inc(side(e.id), "step_" + e.step);
        else if (e.type === "dodged") inc(side(e.target), "evade");
        else if (e.type === "parry") inc(side(e.target), "parry");
        else if (e.type === "block") inc(side(e.target), "block");
        else if (e.type === "hit") inc(side(e.attacker), "hit");
        else if (e.type === "ridden") { inc(side(e.target), "ridden"); if (e.took === 0) inc(side(e.target), "ridden0"); }
      }
      // worst 3 s on the player: FULL blow damage (ridden.full) v taken, as a share of max hp
      const hits = E.filter((e) => e.type === "hit" && e.target === "player").map((e) => { const rd = E.find((x) => x.type === "ridden" && x.target === "player" && Math.abs(x.t - e.t) < 1e-6); return { t: e.t, full: rd ? rd.full : e.damage, took: e.damage }; });
      let wf = 0, wt = 0;
      for (let i = 0; i < hits.length; i++) { let a = 0, b = 0; for (let j = i; j < hits.length && hits[j].t - hits[i].t < 3; j++) { a += hits[j].full; b += hits[j].took; } wf = Math.max(wf, a); wt = Math.max(wt, b); }
      o.maxHp = maxHp || 100; o.wFull = wf; o.wTook = wt;
      out.push(o);
    }
    parentPort.postMessage({ t, out });
  });
} else {
  const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
  const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
  const seeds = +arg("seeds", 30), base = +arg("base", 1);
  const personas = arg("personas", "duelist,novice").split(",");
  const tasks = [];
  for (const persona of personas) for (const bout of BOUTS) for (let s = 0; s < seeds; s += 10) tasks.push({ persona, bout, s0: base + s, n: Math.min(10, seeds - s) });
  const res = {};
  await new Promise((resolve, reject) => {
    let next = 0, done = 0;
    const n = Math.max(1, Math.min(+arg("workers", 3), tasks.length, os.cpus().length));
    const feed = (w) => { if (next < tasks.length) w.postMessage(tasks[next++]); else w.terminate(); };
    for (let i = 0; i < n; i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root } });
      w.on("message", ({ t, out }) => { (res[`${t.persona}|${t.bout}`] ||= []).push(...out); if (++done === tasks.length) resolve(); feed(w); });
      w.on("error", reject);
      feed(w);
    }
  });
  const sum = (rs, sd, k) => rs.reduce((n, r) => n + (r[sd][k] || 0), 0);
  for (const persona of personas) {
    console.log(`== ${persona}, ${seeds} seeds per bout (sums over the bout's seeds)`);
    console.log("bout  won ref | P: kicks thrown/open/body  steps side/back/in  evades parries blocks hits | F: kicks thrown/open/body  steps side/back  evades parries blocks thrusts heavies chain3 | ridden on P (0-dmg) | P burst>35% full v taken");
    const tot = { P: {}, F: {} };
    for (const b of BOUTS) {
      const rs = res[`${persona}|${b}`] || [];
      const f = (sd) => [sum(rs, sd, "sw_kick"), sum(rs, sd, "kickOpen"), sum(rs, sd, "kickBody")].join("/");
      const st = (sd) => [sum(rs, sd, "step_side"), sum(rs, sd, "step_back"), sum(rs, sd, "step_in")].join("/");
      const over = (k) => rs.filter((r) => r[k] / r.maxHp > 0.35).length;
      console.log(`${b.padEnd(4)} ${String(rs.filter((r) => r.won).length).padStart(3)} ${String(rs.filter((r) => r.end === "referee").length).padStart(3)} | ${f("P").padStart(9)}  ${st("P").padStart(9)}  ${String(sum(rs, "P", "evade")).padStart(4)} ${String(sum(rs, "P", "parry")).padStart(4)} ${String(sum(rs, "P", "block")).padStart(4)} ${String(sum(rs, "P", "hit")).padStart(4)} | ${f("F").padStart(9)}  ${st("F").padStart(7)}  ${String(sum(rs, "F", "evade")).padStart(4)} ${String(sum(rs, "F", "parry")).padStart(4)} ${String(sum(rs, "F", "block")).padStart(4)} ${String(sum(rs, "F", "sw_thrust")).padStart(4)} ${String(sum(rs, "F", "sw_heavy")).padStart(4)} ${String(sum(rs, "F", "sw_chain3")).padStart(4)} | ${sum(rs, "P", "ridden")} (${sum(rs, "P", "ridden0")}) | ${over("wFull")} v ${over("wTook")} of ${rs.length}`);
    }
  }
}
