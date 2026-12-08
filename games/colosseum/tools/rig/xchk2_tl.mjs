// xchk2_tl — twenty single fights read as a viewer would see them (checker 2, 2026-12-01).
// For each fight: who attacks first and when, the longest stretch nobody swings, blows that
// land with their damage "ridden" by the 3-second cap (and how many land for nothing), the
// longest run of blows on one man with no action of his own in between (a stun-lock), the
// uncapped 3-second burst (what the blows WOULD have done), verbs per side, how it ended.
//   node tools/rig/xchk2_tl.mjs [--root=.] [--full=<index>]   (--full prints that fight's event list)
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);

const FIGHTS = [
  ["duelist", "t2", 3], ["duelist", "g1", 4], ["duelist", "g5", 5], ["duelist", "v1", 6], ["duelist", "v5", 7],
  ["duelist", "p4", 8], ["duelist", "c1", 9], ["duelist", "c4", 10], ["duelist", "l2", 11], ["duelist", "l3", 12],
  ["novice", "t2", 13], ["novice", "g1", 14], ["novice", "v1", 15], ["masher", "t2", 16], ["masher", "v1", 17],
  ["cheap:inclick", "t4", 18], ["duelist", "m1", 19],
  ["ai:murmillo,thraex", null, 20], ["ai:murmillo,crupellarius", null, 21], ["ai:thraex,dimachaerus", null, 22],
];

function analyse(evs, label, dur, endTxt) {
  const sw = evs.filter((e) => e.type === "swing" && !e.upgrade);
  const first = sw[0];
  let gap = 0, gapAt = 0, prev = 0;
  for (const e of sw) { if (e.t - prev > gap) { gap = e.t - prev; gapAt = prev; } prev = e.t; }
  if (dur - prev > gap) { gap = dur - prev; gapAt = prev; }
  const ridden = evs.filter((e) => e.type === "ridden");
  const sides = [...new Set(evs.filter((e) => e.type === "hit").map((e) => e.target))];
  const lock = {};
  for (const id of sides) {
    let run = 0, best = 0;
    for (const e of evs) {
      if (e.type === "hit" && e.target === id) { run++; best = Math.max(best, run); }
      else if ((e.type === "swing" && e.id === id) || (e.type === "block" && e.target === id) || (e.type === "parry" && e.target === id) || (e.type === "dodge" && e.id === id)) run = 0;
    }
    lock[id] = best;
  }
  // uncapped burst: the hit's FULL damage (ridden.full where the cap bit), worst 3 s, as share of max hp
  const burst = {};
  for (const id of sides) {
    const hits = evs.filter((e) => e.type === "hit" && e.target === id).map((e) => {
      const r = ridden.find((x) => x.target === id && Math.abs(x.t - e.t) < 1e-6);
      return { t: e.t, d: r ? r.full : e.damage, took: e.damage };
    });
    let w = 0, wt = 0;
    for (let i = 0; i < hits.length; i++) { let s = 0, s2 = 0; for (let j = i; j < hits.length && hits[j].t - hits[i].t < 3; j++) { s += hits[j].d; s2 += hits[j].took; } if (s > w) { w = s; wt = s2; } }
    burst[id] = [w, wt];
  }
  const cnt = (type, key, id) => evs.filter((e) => e.type === type && e[key] === id).length;
  const ids = [...new Set(sw.map((e) => e.id))];
  const verbs = ids.map((id) => {
    const m = {}; for (const e of sw.filter((x) => x.id === id)) m[e.move] = (m[e.move] || 0) + 1;
    return `${id.slice(0, 10)}: ${Object.entries(m).map(([k, v]) => `${k} ${v}`).join(", ")}; parries ${cnt("parry", "target", id)}, blocks ${cnt("block", "target", id)}, steps ${cnt("dodge", "id", id)}, evades ${evs.filter((e) => e.type === "dodged" && e.target === id).length}, kicks-landed ${evs.filter((e) => e.type === "kicked" && e.attacker === id).length}`;
  });
  return [
    `${label}: ${endTxt}, ${dur.toFixed(1)} s`,
    `   first swing ${first ? `${first.id.slice(0, 10)} ${first.move} at ${first.t.toFixed(1)} s` : "none"}; first hit ${(() => { const h = evs.find((e) => e.type === "hit"); return h ? `${h.attacker.slice(0, 10)} at ${h.t.toFixed(1)} s` : "none"; })()}; longest stretch with no swing ${gap.toFixed(1)} s from ${gapAt.toFixed(1)} s`,
    `   ridden blows ${ridden.length} (${ridden.filter((r) => r.took === 0).length} landed for 0 damage); longest run of blows on one man with no action of his own: ${Object.entries(lock).map(([k, v]) => `${k.slice(0, 10)} ${v}`).join(", ")}`,
    `   worst 3 s, blows' full damage v what was taken (hp): ${Object.entries(burst).map(([k, [a, b]]) => `${k.slice(0, 10)} ${a.toFixed(0)} v ${b.toFixed(0)}`).join(", ")}`,
    ...verbs.map((v) => `   ${v}`),
  ].join("\n");
}

const full = arg("full") !== null ? +arg("full") : -1;
const out = [];
for (let i = 0; i < FIGHTS.length; i++) {
  const [who, bout, seed] = FIGHTS[i];
  const evs = [];
  let C0 = null;
  const origEmit = M.Combat.prototype.emit;
  M.Combat.prototype.emit = function (type, data) { const e = origEmit.call(this, type, data); C0 = this; evs.push({ ...data, ...(e || {}), type, t: this.time }); return e; };
  let label, dur, endTxt;
  try {
    if (who.startsWith("ai:")) {
      const [a, b] = who.slice(3).split(",");
      const r = H.runAiBout(M, a, b, seed);
      label = `#${i} AI ${a} v ${b} (veteranus) seed ${seed}`; dur = r.fightS; endTxt = r.end === "referee" ? "REFEREE (bell)" : r.aWon ? `${a} wins` : `${b} wins`;
    } else {
      const persona = who.startsWith("cheap:") ? CP.makeCheap(who.slice(6), seed, P) : P.makePersona(who, { seed, rules: "duel" });
      persona.intents = persona.intents || new Map(); persona.notes = persona.notes || [];
      const r = H.runPersonaBout(M, persona, bout, seed);
      label = `#${i} ${who} on ${bout} seed ${seed}`; dur = r.fightS ?? (C0 ? C0.time : 0); endTxt = `${r.won ? "WON" : "LOST"} by ${r.end}`;
    }
  } finally { M.Combat.prototype.emit = origEmit; }
  out.push(analyse(evs, label, dur, endTxt));
  if (i === full) {
    for (const e of evs) {
      if (!["swing", "hit", "block", "parry", "dodged", "dodge", "kicked", "ridden", "death", "guard_break", "cancel", "interrupt"].includes(e.type)) continue;
      const who2 = (x) => (x ? String(x).slice(0, 8) : "-");
      out.push(`     ${e.t.toFixed(2).padStart(6)} ${e.type.padEnd(9)} ${e.type === "swing" ? `${who2(e.id)} ${e.move}${e.upgrade ? " (upgrade)" : ""}` : e.type === "dodge" ? `${who2(e.id)} ${e.step}` : e.type === "ridden" ? `${who2(e.target)} full ${e.full} took ${e.took}` : `${who2(e.attacker)} -> ${who2(e.target)} ${e.move || ""} ${e.damage !== undefined ? e.damage : ""}${e.hp !== undefined ? " hp " + Math.round(e.hp) : ""}`}`);
    }
  }
}
console.log(out.join("\n"));
