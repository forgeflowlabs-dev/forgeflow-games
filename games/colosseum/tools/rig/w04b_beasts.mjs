// Beast bouts with the player slot driven by the game's own Brain (W04
// finishing pass, criterion H). The same harness tools/probe_match.mjs uses
// for "every ladder entry resolves": a fresh save that bought galea, manica,
// ocreae and a scutum, a veteranus "pressure" Brain in the player slot, the
// real Match. Counts wins over seeds 1..N on the four venatio bouts.
//
//   node tools/rig/w04b_beasts.mjs [--seeds=30] [--root=<folder holding runtime/>] [--bouts=t3,g2,v3,c2]
//
// --root lets the same script measure another export of the game (for example
// the committed sim unpacked into a scratch folder).

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg("root", path.resolve(HERE, "..", "..")));
const imp = (rel) => import(pathToFileURL(path.join(ROOT, rel)).href);
const { Match, STATE } = await imp("runtime/sim/match.js");
const { Inventory } = await imp("runtime/sim/inventory.js");
const { LADDER } = await imp("runtime/data/roster.js");
const { Brain } = await imp("runtime/sim/ai.js");

const DT = 1 / 60;
const seeds = +arg("seeds", 30);
const bouts = arg("bouts", "t3,g2,v3,c2").split(",");

function run(def, seed) {
  const inv = new Inventory();
  inv.gold = 5000;
  for (const id of ["galea", "manica", "ocreae"]) inv.buy("armour", id);
  inv.buy("shield", "scutum");
  inv.equip("helmet", "galea"); inv.equip("arm", "manica");
  inv.equip("legs", "ocreae"); inv.equip("shield", "scutum");
  let hitsP = 0, hitsB = 0, dodged = 0;
  const m = new Match({ def, inventory: inv, seed, hooks: { onEvent: (e) => {
    if (e.type === "hit") { if (e.attacker === "player") hitsP++; else hitsB++; }
    if (e.type === "dodged") dodged++;
  } } });
  m.start();
  let pBrain = null, t = 0, fightT = 0;
  while (t < 300 && m.state !== STATE.DONE) {
    let cmd = {};
    if (m.state === STATE.FIGHT) {
      if (!pBrain) pBrain = new Brain(m.player, { skill: "veteranus", style: "pressure", seed: seed * 31, combat: m.combat });
      cmd = pBrain.update(DT);
      fightT += DT;
    }
    m.update(DT, cmd);
    t += DT;
  }
  const won = !!(m.verdict ? m.verdict.playerWon : m.result && m.result.playerWon);
  return { won, fightT, hitsP, hitsB, dodged, done: m.state === STATE.DONE };
}

console.log(`beast bouts, Brain-driven kitted player (veteranus, pressure), seeds 1..${seeds}, root ${ROOT}`);
for (const id of bouts) {
  const def = LADDER.find((d) => d.id === id);
  if (!def) { console.log(`  ${id}: no such bout`); continue; }
  const rs = [];
  for (let s = 1; s <= seeds; s++) rs.push(run(def, s));
  const wins = rs.filter((r) => r.won).length;
  const med = rs.map((r) => r.fightT).sort((a, b) => a - b)[Math.floor(rs.length / 2)];
  const avg = (k) => (rs.reduce((s, r) => s + r[k], 0) / rs.length).toFixed(1);
  console.log(`  ${id} ${def.name.padEnd(18)} player won ${String(wins).padStart(2)}/${seeds}  median fight ${med.toFixed(1)} s  man's hits/bout ${avg("hitsP")}  beast's hits/bout ${avg("hitsB")}  dodged/bout ${avg("dodged")}  stalls ${rs.filter((r) => !r.done).length}  wins on seeds [${rs.map((r, i) => (r.won ? i + 1 : null)).filter(Boolean).join(",")}]`);
}
