// v72 (2026-12-08): THE NUMBERS BEHIND THE MOMENTS. Plays bouts through the harness (the real Match / Input /
// Brain, nothing stubbed) and reads the events the view's CLOSE CALL / PERFECT PARRY / crowd mood key on:
//   - the player's evaded blows: 'dodged' since (roll start -> the blade's contact) and 'near_miss' gap / arc
//   - the enemy's evasions of the player's blows (same fields)
//   - the player's parries: 'parry' held (guard up at contact) against its window
//   - the crowd mood: boos / murmurs / chants per minute, the bout's average, the gift
// Pure reading: it changes nothing.
//   node tools/rig/v72_moments.mjs [--root=<dir holding runtime/>] [--seeds=12] [--bouts=t2,t4,g1,v1,m1] [--out=<json>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const seeds = +arg("seeds", 12);
const bouts = String(arg("bouts", "t2,t4,g1,v1,m1")).split(",");
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const M = await H.loadRoot(root);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const FP = await import(pathToFileURL(path.join(HERE, "fin_players.mjs")).href);
const who = [
  { name: "novice@easy", mk: (s) => P.makePersona("novice", { seed: s, rules: "duel" }), o: { difficulty: "easy" }, seed: (s) => s },
  { name: "duelist", mk: (s) => P.makePersona("duelist", { seed: s, rules: "duel" }), o: {}, seed: (s) => s },
  { name: "crit:walkclick", mk: (s) => FP.PLAYERS.walkclick(s * 31), o: { difficulty: "easy" }, seed: (s) => s * 1000 },
];
const R = { since: [], sinceFoe: [], nearP: [], nearFoe: [], parry: [], bouts: [] };
for (const w of who) for (const b of bouts) for (let s = 1; s <= seeds; s++) {
  const p = w.mk(s); p.intents = p.intents || new Map(); p.notes = p.notes || [];
  let match = null;
  const r = H.runPersonaBout(M, p, b, w.seed(s), { kit: "ladder", ...w.o, onEvent: (e, m) => {
    match = m;
    if (e.type === "dodged" && e.since !== undefined) (e.target === "player" ? R.since : e.attacker === "player" ? R.sinceFoe : []).push({ since: e.since, rule: e.rule, move: e.move });
    if (e.type === "near_miss") (e.target === "player" ? R.nearP : e.attacker === "player" ? R.nearFoe : []).push({ how: e.how, gap: e.gap, arc: e.arc, rolled: e.rolled, since: e.since, lead: e.lead, move: e.move });
    if (e.type === "parry" && e.target === "player") R.parry.push({ held: e.held, window: e.window, move: e.move });
  } });
  const mood = match && match.mood ? match.mood.snapshot() : null;
  R.bouts.push({ who: w.name, bout: b, seed: s, won: r.won, fightS: r.fightS, mood, gift: match && match.mood && r.won ? match.mood.gift((M.LADDER.find((d) => d.id === b) || {}).purse || 0) : null });
}
const q = (xs, k) => { const v = xs.slice().sort((a, b) => a - b); return v.length ? v[Math.min(v.length - 1, Math.floor(k * v.length))] : null; };
const sum = (o) => ({ n: o.length, p10: q(o, 0.1), p25: q(o, 0.25), p50: q(o, 0.5), p75: q(o, 0.75), p90: q(o, 0.9) });
const out = {
  root, seeds, bouts, who: who.map((w) => w.name),
  playerDodgedSince: sum(R.since.map((x) => x.since)), byRule: Object.fromEntries(["iframes", "windup"].map((k) => [k, sum(R.since.filter((x) => x.rule === k).map((x) => x.since))])),
  foeDodgedSince: sum(R.sinceFoe.map((x) => x.since)),
  nearOnPlayer: { range: sum(R.nearP.filter((x) => x.how === "range").map((x) => x.gap)), arc: sum(R.nearP.filter((x) => x.how === "arc").map((x) => x.arc)), rolled: R.nearP.filter((x) => x.rolled).length, leadRolled: sum(R.nearP.filter((x) => x.rolled).map((x) => x.lead)), n: R.nearP.length },
  nearOnFoe: { range: sum(R.nearFoe.filter((x) => x.how === "range").map((x) => x.gap)), arc: sum(R.nearFoe.filter((x) => x.how === "arc").map((x) => x.arc)), leadRolled: sum(R.nearFoe.filter((x) => x.rolled).map((x) => x.lead)), n: R.nearFoe.length },
  parryHeld: sum(R.parry.map((x) => x.held)), parryWindow: R.parry.length ? R.parry[0].window : null,
  mood: Object.fromEntries(who.map((w) => {
    const bs = R.bouts.filter((x) => x.who === w.name && x.mood);
    const min = bs.reduce((a, x) => a + (x.fightS || 0), 0) / 60;
    const c = (k) => bs.reduce((a, x) => a + x.mood.counts[k], 0);
    return [w.name, { bouts: bs.length, fightMin: +min.toFixed(1), booPerMin: +(c("boo") / min).toFixed(2), murmurPerMin: +(c("murmur") / min).toFixed(2), chantPerMin: +(c("chant") / min).toFixed(2),
      boutsWithBoo: bs.filter((x) => x.mood.counts.boo > 0).length, avgMood: +(bs.reduce((a, x) => a + x.mood.avg, 0) / bs.length).toFixed(3),
      wins: bs.filter((x) => x.won).length, giftMean: +(bs.filter((x) => x.won).reduce((a, x) => a + (x.gift || 0), 0) / Math.max(1, bs.filter((x) => x.won).length)).toFixed(1) }];
  })),
};
const o = arg("out"); if (o) fs.writeFileSync(o, JSON.stringify({ ...out, raw: R }, null, 1));
console.log(JSON.stringify(out, null, 1));
