/**
 * Crater Kings — LIVE mode headless suite (`node runtime/sim/live.selftest.mjs`).
 *  1. Reload formula: every weapon in range, Standard = base, stronger shells reload slower (monotonic in damage,
 *     blast and bomblets), clamps hold.
 *  2. Shell parity: a Live shot and a turn-game shot with the same tank, aim, power and wind land on the same spot.
 *  3. Determinism: same seed + same inputs → identical state hash every second; a recorded input stream replays
 *     exactly; a different seed diverges.
 *  4. Full matches: opponent-vs-opponent Live matches (1v1 + 2v2, every arena, every skill) always end.
 *  5. Storm: tanks that never fire are ended by the canyon storm, never as a draw; a shell-decided fight is never
 *     stormed; time-based rust and magma burn.
 *  6. Rules: reloads block refire, recoil gap between weapons, locked weapons cannot fire, forfeits settle.
 *  7. Matchmaking wait: seeded, in range (1v1 shorter, teams longer, rematch 2-4 s), tips free of player-kind
 *     wording and counts, and the "Opponent found" names are the names the match then uses.
 *  8. Driving: from the bottom of the deepest crater a match makes (five Buster shells), facing the wrong way, every
 *     tank on every arena is out in under 6 s; flat-ground driving matches the previous build exactly; reverse gear;
 *     spawns never in a pit, water or magma.
 *  9. Opponent pacing per LIVE_OPPONENT_TUNING (first-shot delay, gap between shots, shell-switch time, heavy-shell
 *     spacing, shells in the air, kit) and the balance table (a scripted player wins most on Easy, more often than
 *     not on Normal, less on Hard, never a stalemate).
 */
import { LiveBot } from "./live_bots.js";
import {
  LiveSim,
  LIVE_COOLDOWN, LIVE_COOLDOWNS, LIVE_DT, LIVE_STORM, LIVE_HULL_MULT, liveCooldownSeconds, weaponStrength, quantizeLiveInput, solveLiveShot,
} from "./live_sim.js";
import { MatchSim } from "./match_sim.js";
import { WEAPONS, WEAPON_ORDER, getWeapon } from "../data/weapons.js";
import { PRESSURE } from "./hazards.js";

let passed = 0;
let failed = 0;
function check(name, cond, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ok   ${name}`);
  } else {
    failed++;
    console.log(`  FAIL ${name} ${detail}`);
  }
}

const ARENAS = ["redrock_rift", "frostbite_pass", "basalt_caldera"];
const DIFFS = ["easy", "normal", "hard"];

function seatsFor(modeId, seed, extra = {}) {
  const n = modeId === "live_2v2" ? 4 : 2;
  const out = [];
  for (let i = 0; i < n; i++) {
    out.push({ seat: i, name: "Callsign" + i, kind: "bot", difficulty: DIFFS[(i + seed) % 3], team: i % 2, chassis: ["bastion", "specter", "colossus"][(i + seed) % 3], ...extra });
  }
  return out;
}

function playMatch(cfg, { passive = false, record = null, maxSeconds = 1200 } = {}) {
  const sim = new LiveSim(cfg);
  const bots = cfg.seats.map((s) => new LiveBot(s.seat, s.difficulty, cfg.seed));
  for (const b of bots) b.passive = passive;
  const hashes = [];
  const events = [];
  while (sim.phase !== "ended" && sim.time < maxSeconds) {
    const inp = {};
    for (const b of bots) inp[b.seat] = b.think(sim);
    if (record) record.push(inp);
    for (const e of sim.step(inp)) events.push(e);
    if (sim.tick % 60 === 0) hashes.push(sim.stateHash());
  }
  return { sim, hashes, events };
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[1] reload formula");
for (const id of WEAPON_ORDER) {
  const cd = LIVE_COOLDOWNS[id];
  check(`${id} reload ${cd}s within [${LIVE_COOLDOWN.minSeconds}, ${LIVE_COOLDOWN.maxSeconds}]`, cd >= LIVE_COOLDOWN.minSeconds && cd <= LIVE_COOLDOWN.maxSeconds);
  check(`${id} reload is a whole tenth of a second`, Math.abs(cd * 10 - Math.round(cd * 10)) < 1e-9);
}
check("Standard shell reloads in exactly baseSeconds", LIVE_COOLDOWNS.standard === LIVE_COOLDOWN.baseSeconds, `got ${LIVE_COOLDOWNS.standard}`);
{
  const order = [...WEAPON_ORDER].sort((a, b) => weaponStrength(a) - weaponStrength(b));
  let mono = true;
  for (let i = 1; i < order.length; i++) if (LIVE_COOLDOWNS[order[i]] < LIVE_COOLDOWNS[order[i - 1]]) mono = false;
  check(`stronger weapon never reloads faster (by strength: ${order.join(" < ")})`, mono, JSON.stringify(LIVE_COOLDOWNS));
  check("Standard (weakest) is the fastest reload", order[0] === "standard" && Object.values(LIVE_COOLDOWNS).every((v) => v >= LIVE_COOLDOWNS.standard));
}
{
  const base = getWeapon("standard");
  let mono = true;
  let prev = 0;
  for (const k of [0.5, 0.8, 1, 1.2, 1.5, 2, 3]) {
    const cd = liveCooldownSeconds({ ...base, damageMax: base.damageMax * k });
    if (cd < prev) mono = false;
    prev = cd;
  }
  check("raising damage never shortens the reload", mono);
  const bigBlast = liveCooldownSeconds({ ...base, splashRadius: base.splashRadius * 1.6 });
  check("bigger blast radius reloads slower", bigBlast > liveCooldownSeconds(base), `${bigBlast}`);
  const tiny = liveCooldownSeconds({ ...base, damageMax: 1, directBonus: 0 });
  const huge = liveCooldownSeconds({ ...base, damageMax: 900 });
  check("clamps: tiny shell floors at minSeconds, huge shell caps at maxSeconds", tiny === LIVE_COOLDOWN.minSeconds && huge === LIVE_COOLDOWN.maxSeconds, `${tiny} ${huge}`);
  const c = getWeapon("cluster");
  const fewer = liveCooldownSeconds({ ...c, split: { ...c.split, count: 2 } });
  check("cluster with fewer bomblets reloads faster", fewer < liveCooldownSeconds(c), `${fewer}`);
  check("formula is a pure function (same input, same answer)", WEAPON_ORDER.every((id) => liveCooldownSeconds(id) === liveCooldownSeconds(WEAPONS[id] || getWeapon(id))));
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[2] shell parity with the turn game");
for (const [weaponId, yaw, pitch, power] of [["standard", 4, 34, 62], ["buster", 350, 41, 70], ["railgun", 10, 18, 55], ["napalm", 0, 48, 66]]) {
  const seed = 777;
  const seats = [
    { seat: 0, name: "A", kind: "human", team: 0 },
    { seat: 1, name: "B", kind: "human", team: 1 },
  ];
  const wind = { wx: 3.5, wz: -2 };
  // Turn game: one volley, seat 0 fires, seat 1 idles.
  const ms = new MatchSim({ seed, modeId: "quick_duel", arenaId: "redrock_rift", stageCap: 3, advancedCombat: true, enableStructures: true, terrainHazards: true, seats });
  ms.fixedWind = wind;
  ms.startMatch();
  ms.updateDraft(0, { weaponId, yawDeg: yaw, pitchDeg: pitch, powerPct: power }, true);
  ms.updateDraft(1, { weaponId: "standard", yawDeg: 180, pitchDeg: 85, powerPct: 5 }, true);
  const rep = ms.resolveWindow("all_locked");
  const tImp = rep.events.find((e) => e.type === "impact" && e.seat === 0 && !e.isSubmunition);
  // Live: same seed / roster / wind, same aim, fire on the first live tick.
  const ls = new LiveSim({ seed, modeId: "live_duel", arenaId: "redrock_rift", seats, countdown: 0, fixedWind: wind });
  const same = Math.abs(ls.tanks[0].x - ms.tanks[0].x) < 1e-9 && Math.abs(ls.tanks[0].z - ms.tanks[0].z) < 1e-9;
  let lImp = null;
  ls.step({ 0: { yaw, pitch, power } });
  for (let i = 0; i < 900 && !lImp; i++) {
    const ev = ls.step(i === 0 ? { 0: { yaw, pitch, power, fire: weaponId } } : {});
    lImp = ev.find((e) => e.type === "impact" && e.seat === 0 && !e.isSubmunition) || null;
  }
  const d = tImp && lImp ? Math.hypot(tImp.x - lImp.x, tImp.y - lImp.y, tImp.z - lImp.z) : Infinity;
  check(`${weaponId}: Live shell lands where the turn-game shell lands (Δ ${d.toFixed(3)} m)`, same && d < 0.05, `turn=${JSON.stringify(tImp && [tImp.x, tImp.y, tImp.z])} live=${JSON.stringify(lImp && [lImp.x, lImp.y, lImp.z])}`);
}
{
  // Aim solver: with no wind, a solved shot lands at the requested ground point.
  const ls = new LiveSim({ seed: 9, modeId: "live_duel", arenaId: "frostbite_pass", seats: seatsFor("live_duel", 9), countdown: 0, fixedWind: { wx: 0, wz: 0 } });
  const me = ls.tanks[0];
  const target = { x: me.x + 38, z: me.z + 9 };
  target.y = ls.terrain.sampleHeight(target.x, target.z);
  const sol = solveLiveShot(me, target, "standard", 35, ls.windVec, 1);
  ls.step({ 0: { yaw: sol.yawDeg, pitch: sol.pitchDeg, power: sol.powerPct } });
  let imp = null;
  for (let i = 0; i < 600 && !imp; i++) {
    const ev = ls.step(i === 0 ? { 0: { yaw: sol.yawDeg, pitch: sol.pitchDeg, power: sol.powerPct, fire: "standard" } } : {});
    imp = ev.find((e) => e.type === "impact" && e.seat === 0) || null;
  }
  const miss = imp ? Math.hypot(imp.x - target.x, imp.z - target.z) : Infinity;
  check(`aim solver lands within 2 m of the aim point (miss ${miss.toFixed(2)} m)`, sol.reachable && miss < 2);
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[3] determinism");
{
  const cfg = () => ({ seed: 4242, modeId: "live_2v2", arenaId: "redrock_rift", seats: seatsFor("live_2v2", 4242) });
  const rec = [];
  const a = playMatch(cfg(), { record: rec });
  const b = playMatch(cfg());
  check(`same seed + same opponents → identical hash every second (${a.hashes.length} checkpoints)`, a.hashes.length > 5 && a.hashes.join() === b.hashes.join());
  check("same seed → same result", JSON.stringify(a.sim.result) === JSON.stringify(b.sim.result));
  // Replay the recorded per-tick inputs (what a network peer would receive) with no opponents attached.
  const r = new LiveSim(cfg());
  const rh = [];
  for (const inp of rec) {
    r.step(JSON.parse(JSON.stringify(inp)));
    if (r.tick % 60 === 0) rh.push(r.stateHash());
  }
  check("recorded input stream replays to the identical state", rh.join() === a.hashes.join() && r.stateHash() === a.sim.stateHash());
  const c = playMatch({ ...cfg(), seed: 4243, seats: seatsFor("live_2v2", 4242) });
  check("different seed diverges", c.hashes[3] !== a.hashes[3]);
  const q1 = quantizeLiveInput({ mx: 0.123456, mz: 2, yaw: 361.04, pitch: 99, power: -4, fire: "nope" });
  check("inputs are quantized and sanitised", q1.mx === 0.06 && q1.mz === 1 && q1.yaw === 1 && q1.pitch === 82 && q1.power === 5 && q1.fire === null, JSON.stringify(q1));
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[4] full opponent-vs-opponent matches always end");
{
  let n = 0;
  let ended = 0;
  let decided = 0;
  const lengths = [];
  for (const modeId of ["live_duel", "live_2v2"]) {
    for (const arenaId of ARENAS) {
      for (const seed of [101, 202, 303]) {
        const { sim, events } = playMatch({ seed, modeId, arenaId, seats: seatsFor(modeId, seed) });
        n++;
        if (sim.phase === "ended" && sim.result) ended++;
        if (sim.result && sim.result.outcome !== "draw") decided++;
        lengths.push(sim.result ? sim.result.durationS : -1);
        const launches = events.filter((e) => e.type === "launch").length;
        if (!(launches > 4)) check(`${modeId} ${arenaId} ${seed}: tanks fired`, false, `launches=${launches}`);
      }
    }
  }
  check(`${ended}/${n} matches ended`, ended === n);
  check(`${decided}/${n} had a winner (draws only from true double knockouts)`, decided >= n - 2);
  const max = Math.max(...lengths);
  const avg = lengths.reduce((s, v) => s + v, 0) / lengths.length;
  console.log(`       match length: avg ${avg.toFixed(0)} s, min ${Math.min(...lengths)} s, max ${max} s`);
  check("no match runs past the storm's last stage", max <= 150 + PRESSURE.stagePct.length * LIVE_STORM.stageSeconds);
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[5] canyon storm");
{
  let stormEnded = 0;
  let draws = 0;
  let total = 0;
  for (const modeId of ["live_duel", "live_2v2"]) {
    for (const arenaId of ARENAS) {
      for (const seed of [5, 6]) {
        // Equal hulls, nobody fires: only the storm can finish it.
        const { sim, events } = playMatch({ seed, modeId, arenaId, seats: seatsFor(modeId, seed), stormAt: 30 }, { passive: true });
        total++;
        const warn = events.find((e) => e.type === "pressure" && e.phase === "warning");
        const stormHits = events.filter((e) => e.type === "pressure_damage").length;
        if (sim.result && sim.result.outcome === "draw") draws++;
        if (sim.phase === "ended" && stormHits > 0 && warn && warn.t >= 30 - LIVE_STORM.warnLead - 0.1) stormEnded++;
      }
    }
  }
  check(`${stormEnded}/${total} passive matches were ended by the storm (with a warning first)`, stormEnded === total);
  check(`storm never produced a draw (${draws} draws)`, draws === 0);
}
{
  // Nobody is stormed once a side has won, and an all-lethal drain spares one tank.
  const sim = new LiveSim({ seed: 12, modeId: "live_duel", arenaId: "frostbite_pass", seats: seatsFor("live_duel", 12), stormAt: 0, countdown: 0 });
  sim.step({});
  for (const t of sim.tanks) {
    t.hp = 1;
    t.x = sim._zoneCenter[0] + (t.seat ? 70 : -70);
    t.z = sim._zoneCenter[1];
  }
  let res = null;
  for (let i = 0; i < 600 && sim.phase !== "ended"; i++) sim.step({});
  res = sim.result;
  check("two 1-hull tanks deep in the storm: one survives, no draw", res && res.outcome === "solo_win" && sim.tanks.filter((t) => t.alive).length === 1, JSON.stringify(res && res.outcome));
}
{
  // Rust: parked in water → warning then damage (per second, not per shot).
  const sim = new LiveSim({ seed: 3, modeId: "live_duel", arenaId: "redrock_rift", seats: seatsFor("live_duel", 3), countdown: 0, stormAt: 999 });
  sim.step({});
  const t = sim.tanks[0];
  let wet = null;
  for (let x = -80; x <= 80 && !wet; x += 2) for (let z = -70; z <= 70 && !wet; z += 2) if (sim.terrain.sampleHeight(x, z) < sim.terrain.arena.waterY - 1.2) wet = { x, z };
  sim.core._groundTank(t, wet.x, wet.z, 0);
  const evs = [];
  for (let i = 0; i < 60 * 20; i++) for (const e of sim.step({})) evs.push(e);
  check("rust water: warning first, then hull damage over time", evs.some((e) => e.type === "rust_warning") && evs.some((e) => e.type === "hazard_damage" && e.kind === "rust"));
}
{
  const sim = new LiveSim({ seed: 3, modeId: "live_duel", arenaId: "basalt_caldera", seats: seatsFor("live_duel", 3), countdown: 0, stormAt: 999 });
  sim.step({});
  const t = sim.tanks[0];
  // Blast a pit below the magma line next to the tank (the way shells open lava pits in a match), park in it.
  const wy = sim.terrain.arena.waterY;
  const pit = { x: t.x + 12, z: t.z };
  for (let i = 0; i < 12 && sim.terrain.sampleHeight(pit.x, pit.z) > wy - 1; i++) sim.terrain.carveCrater(pit.x, sim.terrain.sampleHeight(pit.x, pit.z), pit.z, 6, 1.6);
  sim.core._groundTank(t, pit.x, pit.z, 0);
  check("test setup: tank sits below the magma line", t.y <= wy + 0.38, `y=${t.y} magma=${wy}`);
  const hp0 = t.hp;
  for (let i = 0; i < 60 * 5; i++) sim.step({});
  const lost = hp0 - t.hp;
  check(`magma burns ${LIVE_STORM.magmaDps}/s (lost ${lost} in 5 s)`, Math.abs(lost - LIVE_STORM.magmaDps * 5) <= LIVE_STORM.magmaDps);
}

// ---------------------------------------------------------------------------------------------------------------
console.log("\n[6] rules");
{
  const seats = seatsFor("live_duel", 1).map((s, i) => (i === 0 ? { ...s, allowedWeapons: ["standard", "buster"] } : s));
  const sim = new LiveSim({ seed: 1, modeId: "live_duel", arenaId: "frostbite_pass", seats, countdown: 1 });
  const fire = (w) => sim.step({ 0: { yaw: 0, pitch: 40, power: 50, fire: w } }).filter((e) => e.type === "launch");
  check("cannot fire during the countdown", fire("standard").length === 0 && sim.phase === "countdown");
  while (sim.phase === "countdown") sim.step({});
  check(`hulls reinforced ×${LIVE_HULL_MULT} for Live`, sim.tanks[0].maxHp === Math.round(100 * LIVE_HULL_MULT) && sim.tanks[0].hp === sim.tanks[0].maxHp, `maxHp=${sim.tanks[0].maxHp}`);
  check("fires once off cooldown", fire("standard").length === 1);
  check("cannot refire while reloading", fire("standard").length === 0);
  check("recoil gap blocks a second weapon in the same instant", fire("buster").length === 0);
  for (let i = 0; i < Math.ceil(LIVE_COOLDOWN.globalRecoil / LIVE_DT) + 1; i++) sim.step({});
  check("other weapon fires after the recoil gap", fire("buster").length === 1);
  for (let i = 0; i < 60 * 20; i++) sim.step({});
  check("locked weapon (railgun not owned) never fires", fire("railgun").length === 0);
  const cd = sim.tanks[0].liveCd.standard;
  check("reload timer counts down to zero", cd === 0);
  const before = sim.tanks[0].shotsFired;
  sim.step({ 0: { fire: "standard" } });
  const t1 = sim.tanks[0].liveCd.standard;
  let ticks = 0;
  while (sim.tanks[0].liveCd.standard > 0 && ticks < 2000) {
    sim.step({});
    ticks++;
  }
  check(`Standard reload measured ${(ticks * LIVE_DT + LIVE_DT).toFixed(2)} s ≈ ${LIVE_COOLDOWNS.standard} s`, sim.tanks[0].shotsFired === before + 1 && t1 === LIVE_COOLDOWNS.standard && Math.abs((ticks + 1) * LIVE_DT - LIVE_COOLDOWNS.standard) < 0.05);
  const res = sim.forfeitSeat(0);
  check("forfeit ends the match for the other side", sim.phase === "ended" && res.outcome === "forfeit" && res.winnerSeat === 1);
}
{
  const sim = new LiveSim({ seed: 2, modeId: "live_duel", arenaId: "redrock_rift", seats: seatsFor("live_duel", 2), countdown: 0 });
  const t = sim.tanks[0];
  sim.step({});
  const x0 = t.x;
  const z0 = t.z;
  for (let i = 0; i < 120; i++) sim.step({ 0: { mx: Math.cos(t.hullYaw), mz: Math.sin(t.hullYaw) } });
  const moved = Math.hypot(t.x - x0, t.z - z0);
  check(`driving forward 2 s moves the tank (${moved.toFixed(1)} m, top speed ${t.speed.toFixed(1)} m/s)`, moved > 6 && moved < 40);
  for (let i = 0; i < 60; i++) sim.step({});
  check("releasing the stick brakes to a stop", t.speed === 0);
}

console.log("\n[7] Matchmaking wait (Quick battle + Live)");
{
  const { matchmakingWaitSeconds, MATCHMAKING_WAIT, MATCHMAKING_TIPS, soloOpponentPreview } = await import("../live/matchmaking.js");
  const { buildLiveRoster } = await import("../live/live_controller.js");
  const seeds = Array.from({ length: 400 }, (_, i) => (i * 2654435761) >>> 0);
  const duel = seeds.map((s) => matchmakingWaitSeconds(s));
  const team = seeds.map((s) => matchmakingWaitSeconds(s, { team: true }));
  const re = seeds.map((s) => matchmakingWaitSeconds(s, { rematch: true }));
  const inRange = (arr, [lo, hi]) => arr.every((v) => v >= lo && v <= hi);
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  check(`1v1 wait within ${MATCHMAKING_WAIT.duel.join("-")} s (seen ${Math.min(...duel)}-${Math.max(...duel)})`, inRange(duel, MATCHMAKING_WAIT.duel));
  check(`team wait within ${MATCHMAKING_WAIT.team.join("-")} s (seen ${Math.min(...team)}-${Math.max(...team)})`, inRange(team, MATCHMAKING_WAIT.team));
  check(`rematch wait within ${MATCHMAKING_WAIT.rematch.join("-")} s`, inRange(re, MATCHMAKING_WAIT.rematch));
  check(`whole range 8-25 s, team longer on average (${avg(duel).toFixed(1)} vs ${avg(team).toFixed(1)} s)`, Math.min(...duel) >= 8 && Math.max(...team) <= 25 && avg(team) > avg(duel) + 3);
  check("wait is seeded (same seed, same wait) and not constant", matchmakingWaitSeconds(77) === matchmakingWaitSeconds(77) && new Set(duel).size > 40);
  const banned = /\b(bots?|ai|cpu|computer|humans?|real players?|online now|in queue)\b/i;
  check("tips say nothing about who the opponents are and show no counts", MATCHMAKING_TIPS.every((t) => !banned.test(t) && !/\d{3,}/.test(t)));
  // The "Opponent found" card shows the tanks the match then uses.
  const pv = soloOpponentPreview(1234, "Ava", "hard");
  check(`Quick battle preview callsign + class come from the match seed (${pv.name}, ${pv.chassis}, Lv ${pv.level})`, pv.name === soloOpponentPreview(1234, "Ava", "hard").name && pv.chassis === "colossus" && pv.level >= 16 && pv.level <= 30);
  const r = buildLiveRoster({ seed: 99, modeId: "live_2v2", difficulty: "normal", playerName: "Ava" });
  const sim = new LiveSim({ seed: 99, modeId: "live_2v2", arenaId: "redrock_rift", seats: r.seats });
  check("Live preview names are the names in the match", r.opponents.every((o) => sim.tanks[o.seat].name === o.name) && r.allies.every((o) => sim.tanks[o.seat].name === o.name) && r.opponents.length === 2 && r.allies.length === 1);
}

console.log("\n[8] Driving: craters never trap a tank, flat ground unchanged");
{
  const { isTankInRustWater } = await import("./hazards.js");
  const buster = getWeapon("buster");
  const mkSim = (arenaId, chassis, seed = 7) => {
    const seats = [
      { seat: 0, name: "A", kind: "human", team: 0, chassis, hp: 100, maxHp: 100 },
      { seat: 1, name: "B", kind: "human", team: 1, hp: 100, maxHp: 100 },
    ];
    const sim = new LiveSim({ seed, modeId: "live_duel", arenaId, seats, countdown: 0, stormAt: 99999, fixedWind: { wx: 0, wz: 0 } });
    sim.step({});
    sim.tanks[1].x = sim.terrain.xMax - 8; // park the other tank far away
    sim.tanks[1].z = sim.terrain.zMax - 8;
    return sim;
  };
  // The deepest pit a match makes: five Buster shells on one spot (radius 8.8 m). Start at its lowest point with
  // the hull facing AWAY from the way out, push the stick toward the way out, and time until the tank stands on
  // undamaged ground outside the crater. Every arena, slowest and standard class, 8 directions, 4 spots.
  let worst = 0;
  let worstWhere = "";
  let runs = 0;
  let trapped = 0;
  for (const arenaId of ARENAS) {
    const ref = mkSim(arenaId, "bastion").terrain; // same arena, no craters
    for (const chassis of ["colossus", "bastion"]) {
      for (const [sx, sz] of [[0, 0], [-30, 20], [35, -25], [20, 40]]) {
        for (let k = 0; k < 8; k++) {
          const sim = mkSim(arenaId, chassis);
          const T = sim.terrain;
          const t = sim.tanks[0];
          for (let i = 0; i < 5; i++) T.carveCrater(sx, T.sampleHeight(sx, sz), sz, buster.craterRadius, buster.carveDepth);
          let bx = sx, bz = sz, bh = Infinity;
          for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
            const h = T.sampleHeight(sx + i * 0.5, sz + j * 0.5);
            if (h < bh) { bh = h; bx = sx + i * 0.5; bz = sz + j * 0.5; }
          }
          const a = (k / 8) * Math.PI * 2;
          sim.core._groundTank(t, bx, bz, a + Math.PI);
          t.speed = 0;
          t.hp = t.maxHp = 1e6; // rust / magma must not end the run early
          let time = 0;
          let out = false;
          while (time < 12) {
            sim.step({ 0: { mx: Math.cos(a), mz: Math.sin(a) } });
            time += LIVE_DT;
            if (Math.hypot(t.x - sx, t.z - sz) >= buster.craterRadius && T.sampleHeight(t.x, t.z) >= ref.sampleHeight(t.x, t.z) - 0.3) { out = true; break; }
          }
          runs++;
          if (!out) trapped++;
          if (time > worst) { worst = time; worstWhere = `${arenaId} ${chassis} at (${sx},${sz}) dir ${k}`; }
        }
      }
    }
  }
  check(`no tank stays trapped in a 5-Buster crater (${runs} climbs, ${trapped} trapped)`, trapped === 0);
  check(`slowest climb out of the deepest crater under 6 s (worst ${worst.toFixed(2)} s: ${worstWhere})`, worst < 6);

  // Flat ground: the same inputs give exactly the same path as the rules before the crater fix (reference values
  // recorded from the previous build: 2 s straight, 45 and 90 degree turns, then 0.5 s release).
  const REF = { bastion: "5.801,15.821,10.400,1.571", colossus: "0.948,12.518,8.400,1.571", specter: "14.492,21.852,14.000,1.571" };
  for (const chassis of Object.keys(REF)) {
    const seats = [
      { seat: 0, name: "A", kind: "human", team: 0, chassis, hp: 100, maxHp: 100 },
      { seat: 1, name: "B", kind: "bot", team: 1, hp: 100, maxHp: 100 },
    ];
    const sim = new LiveSim({ seed: 3, modeId: "live_duel", arenaId: "basalt_caldera", seats, countdown: 0, stormAt: 99999 });
    sim.step({});
    const T = sim.terrain;
    const t = sim.tanks[0];
    T.heights.fill(T.sampleHeight(0, 0));
    sim.tanks[1].x = 100;
    sim.tanks[1].z = 100;
    sim.core._groundTank(t, -20, 0, 0);
    t.speed = 0;
    const script = [];
    for (let i = 0; i < 120; i++) script.push({ mx: 1, mz: 0 });
    for (let i = 0; i < 60; i++) script.push({ mx: 0.7, mz: 0.7 });
    for (let i = 0; i < 60; i++) script.push({ mx: 0, mz: 1 });
    let assisted = false;
    let at4 = "";
    for (let i = 0; i < 240; i++) {
      sim.step({ 0: script[i] });
      if (t.digOutLeft > 0) assisted = true;
      if (i === 239) at4 = `${t.x.toFixed(3)},${t.z.toFixed(3)},${t.speed.toFixed(3)},${t.hullYaw.toFixed(3)}`;
    }
    check(`${chassis}: flat-ground driving identical to before the fix (${at4})`, at4 === REF[chassis], `expected ${REF[chassis]}`);
    check(`${chassis}: the climb assist never switches on on flat ground`, !assisted);
    // Reverse gear: from a standstill, pulling straight back backs the tank up instead of pivoting in place.
    for (let i = 0; i < 60; i++) sim.step({});
    const x0 = t.x, z0 = t.z, yaw0 = t.hullYaw;
    const bx = -Math.cos(yaw0), bz = -Math.sin(yaw0);
    for (let i = 0; i < 30; i++) sim.step({ 0: { mx: bx, mz: bz } });
    const back = (t.x - x0) * bx + (t.z - z0) * bz;
    check(`${chassis}: pulling back from a standstill reverses at once (${back.toFixed(2)} m back in 0.5 s, hull kept)`, back > 0.8 && Math.abs(t.hullYaw - yaw0) < 0.01);
  }

  // Spawns: never inside a pit, never in rust water or magma (150 seeds, both modes, every arena).
  let pits = 0;
  let wet = 0;
  let n = 0;
  for (const arenaId of ARENAS) for (const modeId of ["live_duel", "live_2v2"]) for (let seed = 1; seed <= 150; seed++) {
    const sim = new LiveSim({ seed, modeId, arenaId, seats: seatsFor(modeId, seed) });
    const T = sim.terrain;
    const A = T.arena;
    for (const t of sim.tanks) {
      n++;
      let ringMin = Infinity;
      for (let k = 0; k < 12; k++) ringMin = Math.min(ringMin, T.sampleHeight(t.x + Math.cos((k / 12) * Math.PI * 2) * 7, t.z + Math.sin((k / 12) * Math.PI * 2) * 7));
      if (ringMin - T.sampleHeight(t.x, t.z) > 0.6) pits++;
      if (isTankInRustWater(A, t.y) || (A.hazardWater === "magma" && A.waterY != null && t.y <= A.waterY + 0.38)) wet++;
    }
  }
  check(`spawn points: none in a pit, none in water or magma (${n} spawns: ${pits} in pits, ${wet} wet)`, pits === 0 && wet === 0);
}

console.log("\n[9] Opponents pace themselves; balance");
{
  const { LIVE_OPPONENT_TUNING, isHeavyShell, liveOpponentKit } = await import("./live_bots.js");
  const { runBalance } = await import("./live_balance.mjs");
  const { buildLiveRoster } = await import("../live/live_controller.js");
  const tick = LIVE_DT + 1e-6;
  for (const diff of DIFFS) {
    const K = LIVE_OPPONENT_TUNING[diff];
    let shots = 0, gapBad = 0, firstBad = 0, heavyBad = 0, switchBad = 0, kitBad = 0, flightMax = 0, minGap = Infinity, minFirst = Infinity;
    for (const arenaId of ARENAS) for (let seed = 1; seed <= 4; seed++) {
      const r = buildLiveRoster({ seed: seed * 101, modeId: "live_2v2", difficulty: diff, playerName: "P" });
      r.seats[0] = { ...r.seats[0], kind: "bot", difficulty: "normal", allowedWeapons: liveOpponentKit("normal"), hp: 100, maxHp: 100 };
      const sim = new LiveSim({ seed: seed * 101, modeId: "live_2v2", arenaId, seats: r.seats });
      const bots = r.seats.map((s) => new LiveBot(s.seat, s.difficulty, seed * 101));
      const log = { 1: [], 3: [] };
      let goAt = 0;
      while (sim.phase !== "ended" && sim.time < 240) {
        const inp = {};
        for (const b of bots) inp[b.seat] = b.think(sim);
        for (const e of sim.step(inp)) {
          if (e.type === "go") goAt = e.t;
          if (e.type === "launch" && log[e.seat]) log[e.seat].push({ t: e.t, w: e.weaponId });
        }
        for (const s of [1, 3]) {
          let f = 0;
          for (const p of sim.projectiles) if (p.active && p.ownerSeat === s && !p.isSubmunition) f++;
          flightMax = Math.max(flightMax, f);
        }
      }
      for (const s of [1, 3]) {
        const L = log[s];
        shots += L.length;
        if (L.length) {
          minFirst = Math.min(minFirst, L[0].t - goAt);
          if (L[0].t - goAt < K.firstShot[0] * 0.9 - tick) firstBad++;
        }
        for (let i = 0; i < L.length; i++) {
          if (!liveOpponentKit(diff).includes(L[i].w)) kitBad++;
          if (i === 0) continue;
          const dt = L[i].t - L[i - 1].t;
          minGap = Math.min(minGap, dt);
          if (dt < K.gap[0] - tick) gapBad++;
          if (L[i].w !== L[i - 1].w && dt < K.switchDelay[0] - tick) switchBad++;
          if (isHeavyShell(L[i].w)) for (let j = i - 1; j >= 0 && L[i].t - L[j].t < K.heavySpacing - tick; j--) if (isHeavyShell(L[j].w)) heavyBad++;
        }
      }
    }
    check(`${diff}: opponents fired (${shots} shots over 12 matches)`, shots > 20);
    check(`${diff}: first shot waits for the reaction delay (earliest ${minFirst.toFixed(2)} s after GO, table ${K.firstShot[0]}-${K.firstShot[1]} s)`, firstBad === 0);
    check(`${diff}: never two shots closer than ${K.gap[0]} s (closest ${minGap.toFixed(2)} s)`, gapBad === 0);
    check(`${diff}: no two heavy shells within ${K.heavySpacing} s`, heavyBad === 0, `${heavyBad} pairs`);
    check(`${diff}: a shell change always takes at least ${K.switchDelay[0]} s`, switchBad === 0);
    check(`${diff}: at most ${K.maxInFlight} own shells in the air (seen ${flightMax})`, flightMax <= K.maxInFlight);
    check(`${diff}: only the shells of its kit (${liveOpponentKit(diff).join(", ")})`, kitBad === 0);
  }
  {
    // Personalities: two opponents of the same difficulty do not fire in step.
    const a = new LiveBot(1, "normal", 555);
    const b = new LiveBot(3, "normal", 555);
    check("two opponents get different seeded personalities", a.persona.gapScale !== b.persona.gapScale && a.persona.aimScale !== b.persona.aimScale);
  }
  // Balance: a scripted player with average aim and the starting shells against each difficulty (36 matches each).
  const bal = runBalance({ perArena: 12 });
  const line = (d) => `player wins ${bal[d].playerWinPct}%, fight ~${bal[d].fightSecondsMedian} s, opponent ${bal[d].oppTotalShotsPerMin} shots/min`;
  check(`Easy: the player nearly always wins (${line("easy")})`, bal.easy.playerWinPct >= 85);
  check(`Normal: reasonable play wins more often than not (${line("normal")})`, bal.normal.playerWinPct >= 55);
  check(`Hard: harder than Normal but winnable (${line("hard")})`, bal.hard.playerWinPct < bal.normal.playerWinPct && bal.hard.playerWinPct >= 15);
  check("every match has a winner (no stalemates)", DIFFS.every((d) => bal[d].noWinner === 0));
  check("opponents never fire two shots within 1 s or two heavy shells within 3 s", DIFFS.every((d) => bal[d].oppShotsWithin1s === 0 && bal[d].oppHeavyPairsWithin3s === 0));
}

console.log(`\nLIVE SELFTEST: ${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
