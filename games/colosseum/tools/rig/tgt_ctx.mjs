// tgt_ctx — why does the AI's blow land? For each AI swing at the main player: the player's
// phase and guard at the swing's start, the AI's chain position, and the outcome.
//   node tools/rig/tgt_ctx.mjs --cells=novice|g1 [--seeds=20] [--root=<sim>]
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const M = await H.loadRoot(root);
const seeds = +arg("seeds", 20);
for (const c of String(arg("cells")).split(",")) {
  const [who, bout] = c.split("|");
  const tab = {};
  const origEmit = M.Combat.prototype.emit;
  let pend = new Map();
  M.Combat.prototype.emit = function (type, data) {
    const r = origEmit.call(this, type, data);
    const pl = this.fighters.find((f) => f.isPlayer);
    if (pl) {
      if (type === "swing" && data.id !== "player" && !data.upgrade) {
        const a = this.get(data.id);
        const ctx = `${data.move}${(a && a.chain > 1) ? "/chain" + a.chain : ""} P:${pl.phase}${pl.blocking ? "+G" : ""}${pl.stamina < 15 ? "+spent" : ""}`;
        pend.set(data.id, ctx);
      }
      if ((type === "hit" || type === "block" || type === "parry" || type === "dodged") && data.attacker && data.attacker !== "player" && data.target === "player") {
        const ctx = pend.get(data.attacker) || "?";
        const k = ctx + " -> " + type;
        tab[k] = (tab[k] || 0) + (type === "hit" ? data.damage : 1) * 0 + 1;
        if (type === "hit") tab[ctx + " dmg"] = (tab[ctx + " dmg"] || 0) + data.damage;
      }
    }
    return r;
  };
  for (let s = 1; s <= seeds; s++) {
    const p = who.startsWith("cheap:") ? CP.makeCheap(who.slice(6), s, P) : P.makePersona(who, { seed: s, rules: "duel" });
    p.intents = p.intents || new Map(); p.notes = p.notes || [];
    H.runPersonaBout(M, p, bout, s);
  }
  M.Combat.prototype.emit = origEmit;
  console.log(`== ${c} (${seeds} seeds; per bout)`);
  for (const [k, v] of Object.entries(tab).sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`  ${(v / seeds).toFixed(2).padStart(6)}  ${k}`);
}
