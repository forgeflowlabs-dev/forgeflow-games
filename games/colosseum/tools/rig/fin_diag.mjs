// Finish lane (2026-12-07): what happens in a bout, by event, for one of the critic's players.
// node fin_diag.mjs <player> <bout> <diff> <n> [mercy]
// Prints wins, then per-side tallies of blows and their outcomes, damage, refused presses, reacts.
import path from "node:path"; import { fileURLToPath } from "node:url";
import { loadRoot, runPersonaBout } from "./sim_harness.mjs";
import { PLAYERS } from "./fin_players.mjs";
import { makePersona } from "./personas.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const M = await loadRoot(path.resolve(HERE, "../.."));
// experiment knobs: FIN_DIFF='{"easyEnemyDamage":0.8}' patches match.js DIFFICULTY in this process only
if (process.env.FIN_DIFF) Object.assign(M.DIFFICULTY, JSON.parse(process.env.FIN_DIFF));
if (process.env.FIN_DUEL) Object.assign(M.weapons.DUEL, JSON.parse(process.env.FIN_DUEL)); // FIN_DUEL knobs
if (process.env.FIN_DUELAI) Object.assign(M.ai.DUELAI, JSON.parse(process.env.FIN_DUELAI));
const [plName, bout, diff, n, mercy] = [process.argv[2] || "mash", process.argv[3] || "v1", process.argv[4] || "easy", +(process.argv[5] || 20), +(process.argv[6] || 0)];
const T = { P: {}, A: {} }; let wins = 0; const lens = []; const dmg = { P: 0, A: 0 };
const inc = (o, k, v = 1) => { o[k] = (o[k] || 0) + v; };
for (let s = 1; s <= n; s++) {
  const pl = PLAYERS[plName] ? PLAYERS[plName](s * 31) : Object.assign(makePersona(plName, { seed: s, rules: "duel" }), { intents: new Map(), notes: [] });
  const wrap = { stats: pl.stats, observe(o) {
    for (const e of o.events) {
      const side = (id) => id === "player" ? "P" : "A";
      if (e.type === "swing" && !e.upgrade) inc(T[side(e.id)], "swing_" + e.move);
      if (["hit", "block", "parry", "dodged", "kicked", "kick_whiff", "whiff", "clash"].includes(e.type) && e.attacker) {
        inc(T[side(e.attacker)], e.type + (e.type === "hit" && e.move ? "_" + e.move : ""));
        if (e.type === "hit") dmg[side(e.attacker)] += e.damage || e.dmg || 0;
        if (e.type === "hit" && e.attacker === "player") { const tf = o.foes.find((x) => x.id === e.target); if (tf) inc(T.A, "gotHit_in_" + tf.phase + (tf.blocking ? "_blk" : "")); }
        if (e.type === "hit" && e.target === "player") inc(T.P, "gotHit_in_" + o.self.phase + (o.self.blocking ? "_blk" : "") + (o.self._guardPending ? "_pend" : ""));
      }
      if (e.type === "cancel") inc(T[side(e.id)], "cancel_" + (e.why || "?"));
      if (e.type === "refused") inc(T[side(e.id)], "refused");
      if (e.type === "react") inc(T[side(e.id)], "react_" + e.kind + "_" + (e.why || "null"));
      if (e.type === "parry_miss") inc(T[side(e.id)], "parry_miss");
    }
    for (const f of [o.self, ...o.foes]) { const oc = f._outcome; if (oc && oc.seq && f["__oc"] !== f.id + ":" + oc.seq) { f["__oc"] = f.id + ":" + oc.seq; inc(T[f.id === "player" ? "P" : "A"], "out_" + oc.move + "_" + oc.kind); } }
    pl.observe(o); }, decide: (o, pad) => pl.decide(o, pad) };
  const r = runPersonaBout(M, wrap, bout, s * 1000, { kit: "ladder", difficulty: diff, mercy });
  if (r.won) wins++; lens.push(r.fightS);
}
lens.sort((a, b) => a - b);
console.log(`${plName} ${bout} ${diff} m${mercy}: wins ${wins}/${n} median ${lens[lens.length >> 1]} s  dmg P ${dmg.P.toFixed(0)} A ${dmg.A.toFixed(0)}`);
for (const s of ["P", "A"]) console.log(" ", s, JSON.stringify(Object.fromEntries(Object.entries(T[s]).sort())));
