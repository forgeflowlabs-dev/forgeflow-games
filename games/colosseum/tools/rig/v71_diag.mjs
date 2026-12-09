// v71 rules lane (2026-12-08): WHY does clicking win the first card on 'easy'? Damage sources per bout,
// by the phase each man was in when the blow met him (read just before the duel hit resolves; read-only
// wrapper around Combat._applyDuelHit, changes nothing it measures).
//   node v71_diag.mjs [--bouts=t2,t4,g1,g4] [--players=walkclick,mash,honest,human] [--n=40] [--diff=easy] [--threads=6] [--root=..]
// players: the critic's (own_players via fin_players: walkclick, mash, honest, honesthint) and critic 2's human (own2_players).
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };

function phaseTag(f) {
  if (!f) return "?";
  if (f.phase === "windup") return "windup";
  if (f.phase === "active") return "active";
  if (f.phase === "recover") return f._swingRec ? "recover" : "recover_other";
  if (f.phase === "stagger") return "stagger:" + (f.react || "?");
  if (f.phase === "dodge") return "dodge";
  return f.blocking ? "guard" : "idle";
}

if (!isMainThread) {
  const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
  const M = await H.loadRoot(workerData.root);
  const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
  const P2 = await import(pathToFileURL(path.join(HERE, "own2_players.mjs")).href);
  const PS = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
  const mk = (name, s) => {
    if (P2.PLAYERS2[name]) return P2.PLAYERS2[name](s * 31);
    if (FP.PLAYERS[name]) return FP.PLAYERS[name](s * 31);
    const p = PS.makePersona(name, { seed: s, rules: "duel" }); p.intents = p.intents || new Map(); p.notes = p.notes || []; return p;
  };
  // --set=DIFFICULTY.easyEnemyTrade=1,DUEL.spentTaken=1.2,DUELAI.spamBlows=3,DUEL_RANK.tiro.guard=0.5 (tuning only: the worker's copy)
  const TAB = { DIFFICULTY: M.DIFFICULTY, DUEL: M.weapons.DUEL, MEASURE: M.weapons.MEASURE, DUELAI: M.ai.DUELAI, DUEL_RANK: M.ai.DUEL_RANK, RANK: M.ai.RANK, ARCHETYPE: M.ai.ARCHETYPE };
  for (const kv of (workerData.set || "").split(",").filter(Boolean)) {
    const [k, v] = kv.split("="); const ks = k.split("."); let o = TAB[ks[0]];
    if (!o) throw new Error("no table " + ks[0] + " (exported?)");
    for (const x of ks.slice(1, -1)) o = o[x];
    o[ks[ks.length - 1]] = v === "true" ? true : v === "false" ? false : +v;
  }
  let cur = null;   // {aPhase, tPhase, aId, tId, move}
  const orig = M.Combat.prototype._applyDuelHit;
  M.Combat.prototype._applyDuelHit = function (attacker, target, dist, ds) {
    const prev = cur;
    cur = { a: attacker.id, t: target.id, ap: phaseTag(attacker), tp: phaseTag(target), mv: attacker._move ? attacker._move.id : "?", kind: attacker._levelled ? "L" : (attacker._wuFloor > 0 ? "O" : "A"), dist: dist, inside: attacker.weapon && attacker.weapon.kind === "polearm" && !attacker.weapon.fork && dist < attacker.weapon.reach * 0.55, tOut: target._outcome && target._outcome.seq === target.swingSeq ? target._outcome.kind : "-" };
    try { return orig.call(this, attacker, target, dist, ds); } finally { cur = prev; }
  };
  parentPort.on("message", (job) => {
    if (job === "quit") process.exit(0);
    const T = { won: 0, n: 0, len: [], dealt: {}, taken: {}, pOut: {}, eOut: {}, pSw: 0, eSw: 0, refs: 0, pHp: 0, eHp: 0 };
    const add = (o, k, v) => { o[k] = (o[k] || 0) + v; };
    for (let s = job.s0; s < job.s0 + job.n; s++) {
      const [pname, pdiff] = job.player.split("@");
      const r = H.runPersonaBout(M, mk(pname, s), job.bout, (P2.PLAYERS2[pname] || FP.PLAYERS[pname]) ? s * 1000 : s, { kit: "ladder", difficulty: pdiff || job.diff, mercy: job.mercy || 0, onEvent: (e, m) => {
        if (m.state !== "fight") return;
        if (!T._seen) { T._seen = 1; const pl = m.player; const foe = m.combat.fighters.find((f) => f.team !== 0); T.pHp += pl.maxHp; T.eHp += foe ? foe.maxHp : 0; }
        if (e.type === "swing") { if (e.id === "player") T.pSw++; else T.eSw++; }
        const c = cur;
        if (!c) return;
        const pAtk = c.a === "player";
        if (e.type === "hit" && (e.attacker === "player" || e.target === "player")) {
          if (pAtk) add(T.dealt, `${c.tp}${c.tp === "recover" ? "(" + c.tOut + ")" : ""}`, e.damage);
          else add(T.taken, `${c.tp}|${c.mv}${workerData.detail ? "|" + c.kind + (c.inside ? "|in" : "") : ""}${workerData.paths ? "|" + ((m.brains && m.brains.get(c.a) && m.brains.get(c.a)._path) || "?") : ""}`, e.damage);
          add(pAtk ? T.pOut : T.eOut, "hit", 1);
        } else if (["block", "parry", "dodged", "interrupt"].includes(e.type) && (e.attacker === "player" || e.target === "player")) {
          add((e.attacker === "player") ? T.pOut : T.eOut, e.type, 1);
        }
      } });
      T._seen = 0; T.n++; if (r.won) T.won++; T.len.push(r.fightS); if (r.end === "referee") T.refs++;
    }
    parentPort.postMessage({ job, T });
  });
} else {
  const root = path.resolve(arg("root", path.join(HERE, "..", "..")));
  const bouts = arg("bouts", "t2,t4,g1,g4").split(","), players = arg("players", "walkclick,mash,honest,human").split(",");
  const N = +arg("n", 40), diff = arg("diff", "easy"), TH = Math.min(6, +arg("threads", 6)), mercy = +arg("mercy", 0), base = +arg("seedbase", 0);
  const jobs = []; const CH = 10;
  for (const b of bouts) for (const p of players) for (let s = 1; s <= N; s += CH) jobs.push({ bout: b, player: p, diff, mercy, s0: s + base, n: Math.min(CH, N - s + 1) });
  const agg = new Map();
  let next = 0, live = 0;
  await new Promise((done) => {
    for (let i = 0; i < Math.min(TH, jobs.length); i++) {
      const w = new Worker(fileURLToPath(import.meta.url), { workerData: { root, set: arg("set", ""), detail: process.argv.includes("--detail"), paths: process.argv.includes("--paths") } }); live++;   // (v71 fixer: --paths adds the attacker brain last _path)
      const feed = () => { if (next < jobs.length) w.postMessage(jobs[next++]); else w.postMessage("quit"); };
      w.on("message", ({ job, T }) => {
        const k = `${job.bout}|${job.player}`; const A = agg.get(k) || { won: 0, n: 0, len: [], dealt: {}, taken: {}, pOut: {}, eOut: {}, pSw: 0, eSw: 0, refs: 0 };
        A.won += T.won; A.n += T.n; A.len.push(...T.len); A.pSw += T.pSw; A.eSw += T.eSw; A.refs += T.refs; A.pHp = (A.pHp || 0) + T.pHp; A.eHp = (A.eHp || 0) + T.eHp;
        for (const f of ["dealt", "taken", "pOut", "eOut"]) for (const [kk, v] of Object.entries(T[f])) A[f][kk] = (A[f][kk] || 0) + v;
        agg.set(k, A); feed();
      });
      w.on("exit", () => { if (--live === 0) done(); });
      w.on("error", (e) => console.error(e));
      feed();
    }
  });
  const med = (a) => { const s = a.filter((x) => x != null).sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
  const per = (o, n) => Object.fromEntries(Object.entries(o).sort((a, b) => b[1] - a[1]).map(([k, v]) => [k, Math.round(10 * v / n) / 10]));
  const brief = !!process.argv.includes("--brief");
  console.log(`set ${arg("set", "-")} diff ${diff} mercy ${mercy} n ${N} seedbase ${base} root ${root}`);
  for (const b of bouts) for (const p of players) {
    const A = agg.get(`${b}|${p}`); if (!A) continue;
    console.log(`${b} ${p.padEnd(10)} won ${A.won}/${A.n} med ${med(A.len)?.toFixed(1)} s ref ${A.refs} hp P ${(A.pHp / A.n).toFixed(0)} E ${(A.eHp / A.n).toFixed(0)} | swings P ${(A.pSw / A.n).toFixed(1)} E ${(A.eSw / A.n).toFixed(1)}`);
    if (brief) continue;
    console.log(`   dealt by foe phase ${JSON.stringify(per(A.dealt, A.n))}`);
    console.log(`   taken by own phase|move ${JSON.stringify(per(A.taken, A.n))}`);
    console.log(`   player blows ${JSON.stringify(per(A.pOut, A.n))}  foe blows ${JSON.stringify(per(A.eOut, A.n))}`);
  }
}
