// ship_why — what happens in one script's bouts (ship pass, 2026-12-01): the outcome of every AI blow at
// the player by move, damage both ways, kicks, and (with --tl=<seed>) one fight's timeline.
//   node tools/rig/ship_why.mjs --who=cheap:fanparry|duelist|novice --bout=v5 --seeds=20 [--seedbase=0]
//        [--tl=3] [--difficulty=easy] [--mercy=2] [--root=<sim root>]
import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const arg = (k, d) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const CP = await import(pathToFileURL(path.join(HERE, "cheap_players.mjs")).href);
const M = await H.loadRoot(root);
const who = arg("who", "cheap:fanparry"), bout = arg("bout", "v5"), n = +arg("seeds", 20), sb = +arg("seedbase", 0), tl = arg("tl", null);
const opts = { kit: "ladder" };
if (arg("difficulty")) opts.difficulty = arg("difficulty");
if (arg("mercy")) opts.mercy = +arg("mercy");
const make = (s) => {
  if (who.startsWith("cheap:")) return CP.makeCheap(who.slice(6), s, P);
  const p = P.makePersona(who, { seed: s, rules: "duel" }); p.intents ||= new Map(); p.notes ||= []; return p;
};
const tally = {}; const dmg = { toP: 0, byP: 0 }; let won = 0, clock = 0; const lens = [];
const seeds = tl ? [+tl] : Array.from({ length: n }, (_, i) => sb + 1 + i);
for (const s of seeds) {
  const pl = make(s);
  const orig = pl.observe.bind(pl);
  const k = (x) => (tally[x] = (tally[x] || 0) + 1);
  pl.observe = (obs) => {
    for (const e of obs.events || []) {
      if (tl) {
        if (["swing", "hit", "parry", "block", "kicked", "kick_whiff", "cancel", "dodged", "dodge", "guard_break", "clash", "net_hit", "death", "refused", "swing_hold", "interrupt"].includes(e.type)) {
          const f = obs.self;
          const foe = obs.foes[0];
          const d = foe ? Math.hypot(foe.x - f.x, foe.z - f.z).toFixed(2) : "-";
          const brief = { ...e }; delete brief.x; delete brief.z; delete brief.facing; delete brief.castDir; delete brief.weapon; delete brief.slot; delete brief.arc; delete brief.cleave; delete brief.team; delete brief.activeT; delete brief.recoverT; delete brief.elapsed; delete brief.fromBehind; delete brief.fromFlank;
          console.log(`  d ${d} P ${f.hp.toFixed(0)}hp ${f.stamina.toFixed(0)}st  ` + JSON.stringify(brief));
        }
      }
      if (e.type === "parry" && e.target === "player") k("AI " + e.move + " PARRIED by P");
      if (e.type === "parry" && e.attacker === "player") k("P " + e.move + " parried by AI");
      if (e.type === "block" && e.target === "player") k("AI " + (e.move || "?") + " blocked by P");
      if (e.type === "hit" && e.target === "player") { k("AI " + (e.move || "?") + " HIT P"); dmg.toP += e.damage || 0; }
      if (e.type === "hit" && e.attacker === "player") { k("P " + (e.move || "?") + " hits"); dmg.byP += e.damage || 0; }
      if (e.type === "kicked" && e.target === "player") k(`AI kick lands on P (${e.guarded ? "guard opened" : "unguarded"})`);
      if (e.type === "kick_whiff" && e.attacker !== "player") k("AI kick reaches nobody");
      if (e.type === "dodged" && e.target === "player") k("AI " + e.move + " stepped by P");
      if (e.type === "cancel" && e.id !== "player") k("AI cancel " + (e.why || ""));
      if (e.type === "swing" && e.id !== "player" && !e.upgrade) k("AI starts " + e.move);
      if (e.type === "swing" && e.id === "player" && !e.upgrade) k("P starts " + e.move);
    }
    orig(obs);
  };
  const r = H.runPersonaBout(M, pl, bout, s, opts);
  if (r.won) won++;
  if (r.won && r.end === "referee") clock++;
  lens.push(r.fightS);
  if (tl) console.log(`seed ${s}: ${r.won ? "WON" : "lost"} by ${r.end} in ${r.fightS} s`);
}
const N = seeds.length;
lens.sort((a, b) => a - b);
console.log(`${who} ${bout} ${JSON.stringify(opts)} seeds ${seeds[0]}..${seeds[N - 1]}: won ${won}/${N} (${clock} on the clock), median ${lens[N >> 1]} s; damage per bout to P ${(dmg.toP / N).toFixed(1)}, by P ${(dmg.byP / N).toFixed(1)}`);
for (const [kk, v] of Object.entries(tally).sort((a, b) => b[1] - a[1])) console.log(`  ${kk.padEnd(36)} ${(v / N).toFixed(1)}/bout`);
