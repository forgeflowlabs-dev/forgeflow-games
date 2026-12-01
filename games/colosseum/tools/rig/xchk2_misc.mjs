// xchk2_misc — the net, group bouts (blows on the dead, men who stand idle while a fight goes on,
// a target dying mid-move), and same-seed determinism in one process. Checker 2, 2026-12-01.
//   node tools/rig/xchk2_misc.mjs [--seeds=15]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const M = await H.loadRoot(path.resolve(arg("root", path.resolve(HERE, "..", ".."))));
const seeds = +arg("seeds", 15);

let evs = null, samples = null;
const origEmit = M.Combat.prototype.emit, origUpd = M.Combat.prototype.update;
M.Combat.prototype.emit = function (type, data) { const e = origEmit.call(this, type, data); if (evs) evs.push({ ...data, ...(e || {}), type, t: this.time }); return e; };
M.Combat.prototype.update = function (dt) {
  const r = origUpd.call(this, dt);
  if (samples && Math.round(this.time * 60) % 30 === 0) samples.push({ t: this.time, fs: this.fighters.map((f) => ({ id: f.id, team: f.team, alive: f.alive, x: f.x, z: f.z, phase: f.phase, beast: !!f.isBeast })) });
  return r;
};
const run = (persona, bout, s) => { evs = []; samples = []; const r = H.runPersonaBout(M, P.makePersona(persona, { seed: s, rules: "duel" }), bout, s); const out = { r, evs, samples }; evs = null; samples = null; return out; };

// 1. the net (g4 retiarius)
for (const persona of ["duelist", "novice"]) {
  let thr = 0, hit = 0, miss = 0, won = 0, ref = 0;
  for (let s = 1; s <= seeds; s++) { const { r, evs: E } = run(persona, "g4", s); thr += E.filter((e) => e.type === "net_throw").length; hit += E.filter((e) => e.type === "net_hit").length; miss += E.filter((e) => e.type === "net_miss").length; won += r.won; ref += r.end === "referee"; }
  console.log(`net, ${persona} on g4, ${seeds} seeds: throws ${thr}, caught ${hit}, missed ${miss}; won ${won}, referee ${ref}`);
}

// 2. group bouts: blows on the dead, swings started at a man already dead, idle men
for (const bout of ["g3", "k1", "v2", "k2", "p1", "p2", "p3", "c3", "k3"]) {
  let onDead = 0, deaths = 0, idleMax = 0, idleWho = "", idleN = 0, ends = {};
  for (let s = 1; s <= seeds; s++) {
    const { r, evs: E, samples: S } = run("duelist", bout, s);
    ends[r.won ? "won" : "lost"] = (ends[r.won ? "won" : "lost"] || 0) + 1;
    const diedAt = new Map(); for (const e of E) if (e.type === "death" && !diedAt.has(e.id)) diedAt.set(e.id, e.t);
    deaths += diedAt.size;
    for (const e of E) if (e.type === "hit" && diedAt.has(e.target) && e.t > diedAt.get(e.target) + 1e-6) onDead++;
    // idle: an alive man (not a beast) who neither moves 0.25 m nor swings for a stretch while a hostile of his lives
    const lastAct = new Map(); const lastPos = new Map();
    const swingT = new Map(); for (const e of E) if (e.type === "swing") (swingT.get(e.id) || swingT.set(e.id, []).get(e.id)).push(e.t);
    for (const smp of S) {
      for (const f of smp.fs) {
        if (!f.alive) continue;
        const foeAlive = smp.fs.some((g) => g.alive && g.team !== f.team);
        const lp = lastPos.get(f.id);
        const moved = !lp || Math.hypot(f.x - lp.x, f.z - lp.z) > 0.25;
        const swung = (swingT.get(f.id) || []).some((t) => t > (lastAct.get(f.id) ?? -1) && t <= smp.t);
        if (moved || swung || !foeAlive) { lastAct.set(f.id, smp.t); lastPos.set(f.id, { x: f.x, z: f.z }); continue; }
        const span = smp.t - (lastAct.get(f.id) ?? 0);
        if (span > idleMax) { idleMax = span; idleWho = `${f.id} seed ${s} at ${smp.t.toFixed(0)} s`; }
        if (span > 10 && Math.abs(span - 10.5) < 0.26) idleN++;
      }
    }
  }
  console.log(`group ${bout} (duelist, ${seeds} seeds; ${JSON.stringify(ends)}): deaths ${deaths}, hits landing on a man already dead ${onDead}, longest a living man stood still and swung nothing while his foes lived ${idleMax.toFixed(1)} s (${idleWho}), stretches over 10 s ${idleN}`);
}

// 3. determinism in one process: the same bout twice
const key = (r) => JSON.stringify([r.won, r.end, r.fightS, r.swingsP, r.hitsP, r.hitsA, r.worst3s, r.exchanges, r.firstHit, r.minHostile, r.leadChanges]);
let same = 0, diff = 0;
for (const [p, b] of [["duelist", "v1"], ["novice", "t2"], ["masher", "c1"], ["duelist", "p1"], ["duelist", "l3"], ["audit", "g4"]]) for (let s = 1; s <= 4; s++) {
  const a = H.runPersonaBout(M, P.makePersona(p, { seed: s, rules: "duel" }), b, s);
  const c = H.runPersonaBout(M, P.makePersona(p, { seed: s, rules: "duel" }), b, s);
  key(a) === key(c) ? same++ : diff++;
}
console.log(`determinism, same bout twice in one process: ${same} identical, ${diff} different`);
