// xchk2_win — swings, hits, parries and mean distance per 20 s window for one fight (checker 2)
//   node tools/rig/xchk2_win.mjs <x:script|persona> <bout> <seed>
import path from "node:path"; import { fileURLToPath, pathToFileURL } from "node:url";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = await import(pathToFileURL(path.join(HERE, "sim_harness.mjs")).href);
const P = await import(pathToFileURL(path.join(HERE, "personas.mjs")).href);
const X = await import(pathToFileURL(path.join(HERE, "xchk2_cheap.mjs")).href);
const M = await H.loadRoot(path.resolve(HERE, "..", ".."));
const [who, bout, seed] = [process.argv[2], process.argv[3], +process.argv[4]];
const W = {}; const oe = M.Combat.prototype.emit, ou = M.Combat.prototype.update;
const w = (t) => (W[Math.floor(t / 20)] ||= { pSw: 0, fSw: 0, pHit: 0, fHit: 0, pPar: 0, fPar: 0, d: 0, n: 0, hp: "" });
M.Combat.prototype.emit = function (t, d) { const e = oe.call(this, t, d); const b = w(this.time);
  if (t === "swing" && !d.upgrade) d.id === "player" ? b.pSw++ : b.fSw++;
  if (t === "hit") d.attacker === "player" ? b.pHit++ : b.fHit++;
  if (t === "parry") d.target === "player" ? b.pPar++ : b.fPar++; return e; };
M.Combat.prototype.update = function (dt) { const r = ou.call(this, dt); const p = this.fighters.find((x) => x.id === "player"); const f = this.fighters.find((x) => x.alive && p && x.team !== p.team);
  if (p && f) { const b = w(this.time); b.d += Math.hypot(p.x - f.x, p.z - f.z); b.n++; b.hp = `${Math.round(p.hp)}/${Math.round(f.hp)}`; } return r; };
const per = who.startsWith("x:") ? X.makeX(who.slice(2)) : P.makePersona(who, { seed, rules: "duel" }); per.intents ||= new Map(); per.notes ||= [];
const r = H.runPersonaBout(M, per, bout, seed);
console.log(`${who} ${bout} seed ${seed}: ${r.won ? "WON" : "LOST"} by ${r.end} in ${r.fightS} s`);
for (const [k, b] of Object.entries(W)) console.log(`  ${String(k * 20).padStart(3)}-${k * 20 + 20}s  swings P ${b.pSw} F ${b.fSw}  hits P ${b.pHit} F ${b.fHit}  parries by P ${b.pPar} by F ${b.fPar}  mean d ${(b.d / Math.max(1, b.n)).toFixed(2)} m  hp P/F ${b.hp}`);
