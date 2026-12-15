// node tools/rig/nf_rollstats.mjs [rootDir] — new-fight lane: in probe_combat's 20 AI duels plus 20
// veteranus/primus mixed duels, count the dodges (rolls), the blows they evaded, and the blows that
// landed on a man while he was rolling or within 0.4 s of its end (what a longer roll costs).
import path from "node:path"; import { pathToFileURL } from "node:url";
const root = process.argv[2] || path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, "$1")), "../..");
const { Combat, Fighter, PHASE } = await import(pathToFileURL(path.join(root, "runtime/sim/combat.js")));
const { Brain } = await import(pathToFileURL(path.join(root, "runtime/sim/ai.js")));
const { ARMATURAE } = await import(pathToFileURL(path.join(root, "runtime/data/weapons.js")));
const DT = 1 / 60;
const mk = (id, o) => { const a = ARMATURAE[id]; return new Fighter({ name: a.name, weapon: a.weapon, shield: a.shield, armour: a.armour, hp: a.hp, ...o }); };
const S = { duels: 0, time: 0, dodges: 0, evaded: 0, hitInRoll: 0, hitAfter: 0, hitDmgInRoll: 0, hits: 0, len: [] };
const pairs = [["murmillo", "thraex", "veteranus"], ["provocator", "provocator", "legend"], ["dimachaerus", "secutor", "tiro"], ["secutor", "murmillo", "champion"],
  ["thraex", "hoplomachus", "veteranus"], ["retiarius", "secutor", "primus"], ["dimachaerus", "murmillo", "gregarius"], ["provocator", "thraex", "primus"]];
for (const [aId, bId, skill] of pairs) for (let seed = 1; seed <= (+process.env.SEEDS || 5); seed++) {
  const c = new Combat({ seed });
  const A = c.add(mk(aId, { team: 0, x: -3, z: 0, facing: 0 })), B = c.add(mk(bId, { team: 1, x: 3, z: 0, facing: Math.PI }));
  const ba = new Brain(A, { skill, style: ARMATURAE[aId].style, seed: seed * 7 + 1, combat: c });
  const bb = new Brain(B, { skill, style: ARMATURAE[bId].style, seed: seed * 13 + 2, combat: c });
  const endT = {};
  c.onEvent = (e) => {
    if (e.type === "dodge") S.dodges++;
    if (e.type === "dodged") S.evaded++;
    if (e.type === "hit") {
      S.hits++;
      { const tt = c.get(e.target); if (tt && (e.damage || 0) / tt.maxHp > 0.33) (S.big = S.big || []).push(`${e.move}:${e.zone}:${(100 * e.damage / tt.maxHp).toFixed(1)}%`); }
      const t = c.get(e.target);
      if (t && t.phase === PHASE.DODGE) { S.hitInRoll++; S.hitDmgInRoll += e.damage || 0; (S.inRoll = S.inRoll || []).push(`${e.move}@${t.phaseT.toFixed(2)}`); }
      else if (endT[e.target] !== undefined && c.time - endT[e.target] < 0.4) S.hitAfter++;
    }
  };
  let t = 0;
  const was = {};
  for (; t < 180 && A.alive && B.alive; t += DT) {
    c.command(A, ba.update(DT)); c.command(B, bb.update(DT)); c.update(DT);
    for (const f of [A, B]) { if (was[f.id] === PHASE.DODGE && f.phase !== PHASE.DODGE) endT[f.id] = c.time; was[f.id] = f.phase; }
  }
  S.duels++; S.time += t; S.len.push(t);
}
S.len.sort((a, b) => a - b);
console.log(JSON.stringify({ root: path.basename(root), duels: S.duels, meanLen: +(S.time / S.duels).toFixed(1), medLen: +S.len[S.len.length >> 1].toFixed(1), dodgesPerMin: +(S.dodges / S.time * 60).toFixed(2), evadedPerDodge: +(S.evaded / Math.max(1, S.dodges)).toFixed(2), hits: S.hits, hitInRoll: S.hitInRoll, hitWithin04AfterRoll: S.hitAfter, big: S.big }));
