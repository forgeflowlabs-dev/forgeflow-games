// xchk4_why - one xchk4 script's bouts, outcome of every AI blow at the player, by move (what beats it)
import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const X = await import(pathToFileURL(path.join(HERE, "xchk4_cheap.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const script = arg("script", "fanparry"), bout = arg("bout", "l3"), n = +arg("seeds", 20), sb = +arg("seedbase", 0);
const tally = {}; const dmg = { toP: 0, byP: 0 }; let won = 0;
for (let s = sb + 1; s <= sb + n; s++) {
  const pl = X.makeX4(script, s, P);
  const swingMove = {};
  const origObserve = pl.observe.bind(pl);
  pl.observe = (obs) => {
    for (const e of obs.events || []) {
      if (e.type === "swing" && e.id !== "player") swingMove[e.id] = e.move;
      const k = (x) => (tally[x] = (tally[x] || 0) + 1);
      if (e.type === "parry" && e.target === "player") k("AI " + e.move + " PARRIED");
      if (e.type === "block" && e.target === "player") k("AI " + (e.move || "?") + " blocked");
      if (e.type === "hit" && e.target === "player") { k("AI " + (e.move || "?") + " HIT P"); dmg.toP += e.damage || 0; }
      if (e.type === "hit" && e.attacker === "player") { k("P " + (e.move || "?") + " hits"); dmg.byP += e.damage || 0; }
      if (e.type === "kick_whiff" && e.target === "player") k("AI kick WHIFFS (no guard)");
      if (e.type === "cancel" && e.id !== "player") k("AI cancel " + (e.why || ""));
      if (e.type === "swing_hold" && e.id !== "player") k("AI delayed blow");
    }
    origObserve(obs);
  };
  const r = H.runPersonaBout(M, pl, bout, s, { kit: "ladder" });
  if (r.won) won++;
}
console.log(`${script} ${bout} seeds ${sb + 1}..${sb + n}: won ${won}/${n}; damage per bout to P ${(dmg.toP / n).toFixed(1)}, by P ${(dmg.byP / n).toFixed(1)}`);
for (const [k, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${k.padEnd(28)} ${(v / n).toFixed(1)}/bout`);
