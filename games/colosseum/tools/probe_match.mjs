// Headless probe for the match director: ceremony beats, every match type,
// verdict, purse settlement. run: node games/colosseum/tools/probe_match.mjs

import { Match, STATE } from "../runtime/sim/match.js";
import { Inventory } from "../runtime/sim/inventory.js";
import { LADDER, MATCH_TYPES } from "../runtime/data/roster.js";
import { Brain } from "../runtime/sim/ai.js";

let checks = 0, fails = 0;
const ok = (c, m) => { checks++; if (!c) { fails++; console.log("  FAIL:", m); } };
const DT = 1 / 60;

/**
 * Run a whole bout with the player slot driven by an AI brain, so the probe
 * exercises the real command path rather than a scripted stub.
 */
function runMatch(def, { seed = 1, maxT = 240, playerSkill = "veteranus", gold = 5000 } = {}) {
  const inv = new Inventory();
  inv.gold = gold;
  for (const id of ["galea", "manica", "ocreae"]) inv.buy("armour", id);
  inv.buy("shield", "scutum");
  inv.equip("helmet", "galea"); inv.equip("arm", "manica");
  inv.equip("legs", "ocreae"); inv.equip("shield", "scutum");

  const cues = [];
  const states = [];
  const m = new Match({
    def, inventory: inv, seed,
    hooks: {
      onCue: (n, d) => cues.push({ n, ...d }),
      onState: (s) => states.push(s),
    },
  });
  m.start();

  // Drive the player with a brain once the fight actually begins.
  let pBrain = null;
  let t = 0;
  while (t < maxT && m.state !== STATE.DONE) {
    let cmd = {};
    if (m.state === STATE.FIGHT) {
      if (!pBrain) pBrain = new Brain(m.player, { skill: playerSkill, style: "pressure", seed: seed * 31, combat: m.combat });
      cmd = pBrain.update(DT);
    }
    m.update(DT, cmd);
    t += DT;
  }
  return { m, inv, cues, states, t: +t.toFixed(1) };
}

console.log("\n=== MATCH PROBE ===\n");

// --- 1. ceremony beats ------------------------------------------------------
console.log("-- ceremony --");
const first = LADDER.find((x) => x.type === "single");
const r1 = runMatch(first, { seed: 7 });
console.log(`  ${first.name}: states ${r1.states.join(" -> ")}`);
console.log(`  cues: ${r1.cues.map((c) => c.n).join(", ")}`);
ok(r1.states[0] === STATE.ENTRY, "opens on ENTRY (the gate)");
ok(r1.states.includes(STATE.SALUTE), "has a SALUTE beat before anyone can be hurt");
ok(r1.states.includes(STATE.FIGHT), "reaches FIGHT");
ok(r1.states.includes(STATE.VERDICT), "reaches VERDICT");
ok(r1.states[r1.states.length - 1] === STATE.DONE, "ends DONE");
ok(r1.cues.some((c) => c.n === "gate_open" && c.gate === "triumphalis"), "opens the Porta Triumphalis on entry");
ok(r1.cues.some((c) => c.n === "gate_open" && c.gate === "libitinaria"), "opens the Porta Libitinaria for the exit");
ok(r1.cues.filter((c) => c.n === "horn").length >= 2, "sounds the horns at least twice");

// Nothing may take damage during the ceremony.
const early = new Match({ def: first, inventory: new Inventory(), seed: 3 }).start();
let dmgEarly = false;
early.combat.onEvent = (e) => { if (e.type === "hit") dmgEarly = true; };
for (let i = 0; i < Math.floor(60 * 6.4); i++) early.update(DT, {});
ok(!dmgEarly, "no damage is dealt during ENTRY or SALUTE");

// --- 2. every match type resolves -------------------------------------------
console.log("\n-- every ladder entry resolves --");
const byType = {};
let stalls = 0;
let empty = 0;
for (const def of LADDER) {
  // ROUND 4 (restated, same property): a TERTIARIUS bout is two engagements, each bounded by the
  // referee's 180 s (REFEREE_S, since the duel rules); 240 s covered one. It gets one more engagement's
  // bound; every other bout keeps 240 s.
  const r = runMatch(def, { seed: def.index * 13 + 1, maxT: def.type === "tertiarius" ? 240 + 180 : 240 });
  const done = r.m.state === STATE.DONE;
  if (!done) { stalls++; console.log(`  STALL: ${def.id} ${def.name} (${def.type}) after ${r.t}s`); }
  // An EMPTY arena is not a pass. All six champion bouts once spawned nobody
  // and the player auto-won in 13s; `stalls === 0` was green throughout,
  // because an empty bout resolves FASTER than a real one. Resolving is not
  // the property that matters — having an enemy to resolve against is.
  const hostiles = r.m.spawned.filter((s) => s.role === "opponent" || s.role === "beast").length;
  if (hostiles < 1) { empty++; console.log(`  EMPTY: ${def.id} ${def.name} (${def.type}) spawned 0 hostiles`); }
  byType[def.type] = byType[def.type] || { n: 0, won: 0, minHostiles: Infinity };
  byType[def.type].n++;
  byType[def.type].minHostiles = Math.min(byType[def.type].minHostiles, hostiles);
  if (r.m.result && r.m.result.playerWon) byType[def.type].won++;
}
for (const [k, v] of Object.entries(byType)) {
  console.log(`  ${k.padEnd(13)} ${v.n} run, player won ${v.won}, min hostiles ${v.minHostiles}`);
}
ok(stalls === 0, `every one of the ${LADDER.length} ladder matches resolves (stalls: ${stalls})`);
ok(empty === 0, `every one of the ${LADDER.length} ladder matches spawns at least one hostile (empty: ${empty})`);
ok(Object.keys(byType).length >= 8, "the ladder exercises at least 8 distinct match types");

// --- 3. multi-combatant types actually spawn everyone -----------------------
console.log("\n-- rosters --");
const team = LADDER.find((x) => x.type === "team");
const rt = runMatch(team, { seed: 5 });
const roles = rt.m.spawned.reduce((a, s) => { a[s.role] = (a[s.role] || 0) + 1; return a; }, {});
console.log(`  ${team.name}: ${JSON.stringify(roles)}`);
ok(roles.player === 1, "team match spawns exactly one player");
ok((roles.opponent || 0) >= 3, "team match spawns the full opposing troupe");
ok((roles.ally || 0) >= 2, "team match spawns allies on the player's side");

const duo = LADDER.find((x) => x.type === "duo");
const rd = runMatch(duo, { seed: 11 });
const droles = rd.m.spawned.reduce((a, s) => { a[s.role] = (a[s.role] || 0) + 1; return a; }, {});
console.log(`  ${duo.name}: ${JSON.stringify(droles)}`);
ok((droles.ally || 0) === 1 && (droles.opponent || 0) === 2, "2v2 is one ally against two opponents");

// --- 4. tertiarius and survival waves ----------------------------------------
console.log("\n-- tertiarius + waves --");
// This checks the SPAWNER, not the balance. It used to hope the brain-driven
// player happened to win the first bout within 12 seeds — which broke the
// moment combat timing became realistic, because a naked probe player rightly
// loses to v4's kitted veteranus on every seed. Arrange the precondition
// deterministically instead: wound the first opponent to a sliver once the
// fight opens, so the player's next landed blow kills through the REAL
// wound/death/foesLeft path and the hook fires or it doesn't.
let sawTert = false;
// A few seeds, because this checks the SPAWNER and the naked probe player can
// die before landing even the sliver-blow on an unlucky draw (with the 2026-07
// riposte/poise layer, seed 7 became one — measured 7/8 seeds fine).
for (const tseed of [7, 11, 23]) {
  if (sawTert) break;
  const tdef = LADDER.find((x) => x.type === "tertiarius");
  const inv = new Inventory(); inv.gold = 5000;
  const m = new Match({ def: tdef, inventory: inv, seed: tseed });
  m.start();
  let pBrain = null, wounded = false;
  for (let t = 0; t < 240 && !m.result; t += DT) {
    if (!pBrain) pBrain = new Brain(m.player, { skill: "veteranus", style: "pressure", seed: 217, combat: m.combat });
    if (!wounded && m.state === STATE.FIGHT) {
      const foe = m.combat.fighters.find((f) => f.team !== m.player.team && f.alive);
      if (foe) { foe.hp = 2; wounded = true; }
    }
    m.update(DT, pBrain.update(DT) || {});
    if (m.spawned.some((x) => x.role === "tertiarius")) { sawTert = true; break; }
  }
}
console.log(`  a fresh third fighter appeared after the first kill: ${sawTert}`);
ok(sawTert, "the tertiarius walks out when the player wins the first bout");

const surv = LADDER.find((x) => x.type === "survival");
let maxWave = 0;
for (let s = 1; s <= 8; s++) {
  const rr = runMatch(surv, { seed: s * 3 });
  maxWave = Math.max(maxWave, rr.m.wave);
}
console.log(`  survival reached wave ${maxWave + 1} of ${surv.waves}`);
ok(maxWave > 0, "survival advances past the first wave");

// --- 5. verdict + economy -----------------------------------------------------
console.log("\n-- verdict and purse --");
let wins = 0, spared = 0, deaths = 0, purses = [];
for (let s = 1; s <= 30; s++) {
  const rr = runMatch(first, { seed: s * 17 });
  const res = rr.m.result;
  if (!res) continue;
  if (res.playerWon) wins++;
  if (res.spared) spared++; else deaths++;
  purses.push(res.purse);
}
const avgPurse = Math.round(purses.reduce((a, b) => a + b, 0) / purses.length);
console.log(`  30 bouts: ${wins} won, missio granted ${spared}, refused ${deaths}, avg purse ${avgPurse}`);
ok(purses.length === 30, "every bout settles a purse");
ok(avgPurse > 0, "purses are positive");
ok(spared > deaths, "missio is the NORM, not the exception (matching the history)");

// --- 6. hud + snapshot ---------------------------------------------------------
console.log("\n-- readouts --");
const rh = runMatch(first, { seed: 2, maxT: 12 });
const hud = rh.m.hudState();
console.log(`  hud: ${hud.player.name} ${Math.round(hud.player.hp)}/${hud.player.maxHp} vs ${hud.foe ? hud.foe.name : "-"} (${hud.foe ? hud.foe.title : ""})`);
ok(hud.player && hud.player.maxHp > 0, "hud exposes player vitals");
ok(hud.foe && hud.foe.name, "hud names the current threat");
ok(typeof hud.crowdFavour === "number", "hud exposes crowd favour");
const snap = rh.m.snapshot();
ok(snap.combat && Array.isArray(snap.combat.fighters), "snapshot carries the full combat state");

// --- 7. determinism -------------------------------------------------------------
console.log("\n-- determinism --");
const a = runMatch(first, { seed: 99 });
const b = runMatch(first, { seed: 99 });
ok(JSON.stringify(a.m.result) === JSON.stringify(b.m.result), "the same seed produces the same bout result");
console.log(`  seed 99 -> won=${a.m.result.playerWon} purse=${a.m.result.purse} in ${a.m.result.duration}s`);

// --- mercy where it applies, and the forfeit (new fight, 2026-12-01: additions) ---------------
console.log("\n-- mercy: where it applies; a forfeit earns none --");
{
  const byId = (id) => LADDER.find((d) => d.id === id);
  const mk = (id, mercy) => new Match({ def: byId(id), inventory: new Inventory(), seed: 5, mercy, difficulty: "normal" });
  ok(mk("v1", 3).mercy === 3 && mk("t1", 3).mercy === 0 && mk("pit", 3).mercy === 0 && mk("j1", 3).mercy === 0,
    "mercy reaches a ladder bout, and is ignored in the training bout, the Pit (endless) and the joust");
  const m3 = mk("v1", 3).start(), m0 = mk("v1", 0).start();
  const foe = (m) => m.combat.fighters.find((f) => f.team !== 0);
  ok(foe(m3).maxHp < foe(m0).maxHp && (foe(m3)._dmgOut || 1) < (foe(m0)._dmgOut || 1), `mercy 3 weakens the man (hp ${foe(m0).maxHp} -> ${foe(m3).maxHp}, damage x${(foe(m3)._dmgOut || 1).toFixed(2)})`);
  const tr3 = mk("t1", 3).start(), tr0 = mk("t1", 0).start();
  ok(foe(tr3).maxHp === foe(tr0).maxHp, "the tutor is not weakened by a save's mercy");
  // a forfeit: the same verdict path as a loss, but the card's mercy does not rise
  const inv = new Inventory();
  const fm = new Match({ def: byId("v1"), inventory: inv, seed: 3 }).start();
  for (let i = 0; i < 60 * 12 && fm.state !== STATE.FIGHT; i++) fm.update(1 / 60, {});
  ok(fm.forfeit() === true, "the forfeit is taken");
  for (let i = 0; i < 60 * 20 && fm.state !== STATE.DONE; i++) fm.update(1 / 60, {});
  ok(fm.result && fm.result.playerWon === false && inv.mercyFor("v1") === 0, `a forfeit is a loss that does not make the next try easier (mercy ${inv.mercyFor("v1")})`);
  const lm = new Match({ def: byId("t1"), inventory: inv, seed: 4 }).start();
  for (let i = 0; i < 60 * 12 && lm.state !== STATE.FIGHT; i++) lm.update(1 / 60, {});
  lm._decide(false);
  for (let i = 0; i < 60 * 20 && lm.state !== STATE.DONE; i++) lm.update(1 / 60, {});
  ok(inv.mercyFor("t1") === 0, "a lost training bout earns no mercy");
  // and an ordinary loss still does (the mercy itself is unchanged)
  const nm = new Match({ def: byId("v1"), inventory: inv, seed: 6 }).start();
  for (let i = 0; i < 60 * 12 && nm.state !== STATE.FIGHT; i++) nm.update(1 / 60, {});
  nm._decide(false);
  for (let i = 0; i < 60 * 20 && nm.state !== STATE.DONE; i++) nm.update(1 / 60, {});
  ok(inv.mercyFor("v1") === 1, `an ordinary loss still raises the card's mercy (${inv.mercyFor("v1")})`);
}

console.log(`\n-- verdict --\n  ${checks} checks, ${fails} failed`);
if (fails) { console.log("  MATCH PROBE: FAIL"); process.exit(1); }
console.log("  MATCH PROBE: PASS");
process.exit(0);
