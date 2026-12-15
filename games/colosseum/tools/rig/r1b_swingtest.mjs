// R1b spacing patch: prove by SWINGING that every weapon still lands at the
// hostile spacing floor, for a player-driven and a Brain-driven attacker,
// against every armatura body (light to heavy, shield or none).
//
//   node tools/rig/r1b_swingtest.mjs --root=<sim root> [--sweep=0.84:1.20:0.01] [--seconds=10]
//
// --root is a folder holding runtime/ (a scratch export of the committed sim
// with or without the patch). --sweep sets FEEL.hostileSpacing in-process for
// each value (only meaningful on a sim that has the field); without it the
// sim's own value is used. For each floor it prints, per weapon, whether it
// landed in every case and the worst case; the last line is the largest floor
// at which EVERY case landed.
//
// Cases per weapon (attacker weapon x defender armatura x mode):
//   mode "press"  : the defender walks straight into the attacker the whole
//                   time, guard down (pins the pair at the floor);
//   mode "stand"  : the defender stands still, guard down; the attacker walks in.
//   attacker "player": commands built like a player who faces the man and
//                   clicks every tick (attack when he can, walk in for "stand");
//   attacker "ai"  : the game's Brain (veteranus, the armatura's own style when
//                   the weapon belongs to one, else "pressure").
// Attacker bodies: the starter body (bulk 0) and the heaviest armatura bulk.
// A case PASSES when the attacker lands at least one blow in --seconds.
// --seeds=N runs every case on N fixed seeds (default 1). Deterministic: fixed seeds, fixed step.

import path from "node:path";
import { pathToFileURL } from "node:url";

const arg = (k, d = null) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const root = path.resolve(arg("root", path.join(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, "$1")), "..", "..")));
const u = (p) => pathToFileURL(path.join(root, p)).href;
const { Combat, Fighter, FEEL } = await import(u("runtime/sim/combat.js"));
const { Brain } = await import(u("runtime/sim/ai.js"));
const { WEAPONS, ARMATURAE } = await import(u("runtime/data/weapons.js"));

const DT = 1 / 60;
const SECONDS = +arg("seconds", 10);
const SEEDS = Array.from({ length: +arg("seeds", 1) }, (_, i) => 11 + i * 17);
const weapons = Object.keys(WEAPONS);
const armaturae = Object.keys(ARMATURAE);
const heavyBulk = Math.max(...armaturae.map((a) => ARMATURAE[a].bulk || 0));
const styleFor = (w) => { const a = armaturae.find((k) => ARMATURAE[k].weapon === w); return a ? ARMATURAE[a].style : "pressure"; };

function runCase({ weapon, defArm, mode, driver, bulk, seed }) {
  const C = new Combat({ seed });
  const A = C.add(new Fighter({ id: "att", team: 0, weapon, shield: "none", armour: [], hp: 100000, bulk, x: 0, z: 0, facing: 0 }));
  const d = ARMATURAE[defArm];
  const D = C.add(new Fighter({ id: "def", team: 1, weapon: d.weapon, shield: d.shield, armour: d.armour, hp: 100000, bulk: d.bulk || 0, x: 0, z: 2.0, facing: Math.PI }));
  const brain = driver === "ai" ? new Brain(A, { skill: "veteranus", style: styleFor(weapon), seed: seed * 7 + 1, combat: C }) : null;
  let hits = 0, minD = Infinity, hitD = [];
  C.onEvent = (e) => { if (e.type === "hit" && e.attacker === "att") { hits++; hitD.push(Math.hypot(D.x - A.x, D.z - A.z)); } };
  for (let t = 0; t < SECONDS; t += DT) {
    const dx = D.x - A.x, dz = D.z - A.z, dist = Math.hypot(dx, dz) || 1e-6;
    let ca;
    if (brain) ca = brain.update(DT);
    else ca = { face: Math.atan2(dx, dz), attack: A.canAttack(), moveX: mode === "stand" ? dx / dist : 0, moveZ: mode === "stand" ? dz / dist : 0 };
    const cd = mode === "press" ? { face: Math.atan2(-dx, -dz), moveX: -dx / dist, moveZ: -dz / dist } : { face: Math.atan2(-dx, -dz) };
    C.command(A, ca); C.command(D, cd);
    C.update(DT);
    A.hp = A.maxHp; D.hp = D.maxHp;               // nobody dies; we count blows
    A.stamina = Math.max(A.stamina, 30);          // the question is reach, not wind
    minD = Math.min(minD, Math.hypot(D.x - A.x, D.z - A.z));
  }
  return { hits, minD, hitDmin: hitD.length ? Math.min(...hitD) : null };
}

function sweep(floor) {
  if (floor !== null) FEEL.hostileSpacing = floor;
  const per = {};
  let allOk = true;
  for (const weapon of weapons) {
    let worst = null, fails = 0, n = 0, minD = Infinity;
    for (const defArm of armaturae) for (const mode of ["press", "stand"]) for (const driver of ["player", "ai"]) for (const bulk of [0, heavyBulk]) {
      for (const seed of SEEDS) { const r = runCase({ weapon, defArm, mode, driver, bulk, seed });
      n++; minD = Math.min(minD, r.minD);
      if (r.hits === 0) { fails++; if (!worst) worst = `${driver}/${mode}/bulk${bulk} v ${defArm} seed ${seed}`; } }
    }
    per[weapon] = { fails, n, minD: +minD.toFixed(3), worst };
    if (fails) allOk = false;
  }
  return { allOk, per };
}

const sw = arg("sweep");
if (sw) {
  const [lo, hi, st] = sw.split(":").map(Number);
  let best = null;
  for (let f = lo; f <= hi + 1e-9; f = Math.round((f + st) * 1000) / 1000) {
    const r = sweep(f);
    const bad = Object.entries(r.per).filter(([, v]) => v.fails).map(([k, v]) => `${k} ${v.fails}/${v.n} (${v.worst})`);
    console.log(`floor ${f.toFixed(2)}  ${r.allOk ? "ALL LAND" : "FAIL: " + bad.join("; ")}  min dist ${Math.min(...Object.values(r.per).map((v) => v.minD)).toFixed(3)}`);
    if (r.allOk) best = f;
  }
  console.log(`largest floor at which every case landed: ${best}`);
} else {
  const r = sweep(null);
  console.log(`floor in source: ${FEEL.hostileSpacing ?? "(none: body radii only)"}`);
  for (const [k, v] of Object.entries(r.per)) console.log(`  ${k.padEnd(12)} reach ${WEAPONS[k].reach}  ${v.fails ? "FAIL " + v.fails + "/" + v.n + " first " + v.worst : "lands in " + v.n + "/" + v.n}  min dist ${v.minD}`);
  console.log(r.allOk ? "PASS: every weapon lands in every case" : "FAIL");
  process.exit(r.allOk ? 0 : 1);
}
