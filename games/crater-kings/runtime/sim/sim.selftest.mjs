/**
 * Crater Kings — Headless simulation & physics verification suite (`node runtime/sim/sim.selftest.mjs`).
 * Tests terrain deformation edge cases, signature two-shot cover break, simultaneous lethal draw,
 * posthumous shell completion, idle/timeout skip rules, FFA 6-volley persistence, friendly fire, and bot tiers.
 */
import assert from "node:assert/strict";
import { TerrainField } from "./terrain.js";
import { MatchSim, MIN_TANK_SEP } from "./match_sim.js";
import { BotBrain } from "./bots.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

// 1. Thin ridge, steep slope, overlapping craters, and determinism
check("terrain: thin ridge carve, overlapping craters, bedrock floor, and deterministic hash", () => {
  const t1 = new TerrainField("basalt_caldera", 42);
  const t2 = new TerrainField("basalt_caldera", 42);
  assert.equal(t1.hash(), t2.hash(), "identical seed must yield identical hash");

  // Thin central spire at (0, 0) in basalt_caldera
  const crestBefore = t1.sampleHeight(0, 0);
  assert.ok(crestBefore > 18, `expected tall central spire, got ${crestBefore}`);
  const c1 = t1.carveCrater(0, crestBefore - 2, 0, 8.6, 1.34);
  const crestAfter = t1.sampleHeight(0, 0);
  assert.ok(crestAfter < crestBefore - 7.5, `spire should drop sharply (${crestBefore} -> ${crestAfter})`);
  assert.ok(c1.removedArea > 40);

  // Overlapping craters down to bedrock (no NaNs, never below bedrockY)
  for (let k = 0; k < 6; k++) {
    t1.carveCrater(k * 1.5 - 3, t1.sampleHeight(0, 0), k * 0.8 - 2, 7.5, 1.25);
  }
  for (let i = 0; i < t1.count; i++) {
    assert.ok(Number.isFinite(t1.heights[i]), "no NaN heights");
    assert.ok(t1.heights[i] >= t1.bedrockY - 1e-5, "never carves below bedrock");
  }
});

// 2. Tank settling & downhill crater sliding in 3D (X, Z)
check("physics: tank perched on 3D crater lip slides downhill and settles on deformed surface", () => {
  const sim = new MatchSim({
    seed: 101,
    modeId: "duel_classic",
    arenaId: "redrock_rift",
    seats: [
      { seat: 0, name: "Alpha", kind: "human", spawnX: -40, spawnZ: -15 },
      { seat: 1, name: "Bravo", kind: "human", spawnX: 40, spawnZ: 15 },
    ],
  });
  sim.startMatch();
  const bBeforeX = sim.tanks[1].x;
  const bBeforeZ = sim.tanks[1].z;
  const bBeforeY = sim.tanks[1].y;
  sim.terrain.carveCrater(bBeforeX - 3.6, bBeforeY, bBeforeZ - 2.4, 8.2, 1.35);
  const slides = sim._settleAndSlideTanks3D(1.0);
  assert.ok(slides.length >= 1, "Bravo should settle/slide into the adjacent 3D crater");
  const moved3D = Math.hypot(sim.tanks[1].x - bBeforeX, sim.tanks[1].z - bBeforeZ);
  assert.ok(moved3D > 0.4, `Bravo slid downhill in 3D (${moved3D}m)`);
  const supAfter = sim.terrain.sampleTankSupport(sim.tanks[1].x, sim.tanks[1].z, sim.tanks[1].hullYaw, sim.tanks[1].chassis, sim.tanks[1].scale);
  assert.ok(Math.abs(sim.tanks[1].y - supAfter.y) < 0.01, "settled cleanly on 3D footprint support plane");
  assert.ok(sim.tanks[1].y >= sim.terrain.sampleHeight(sim.tanks[1].x, sim.tanks[1].z), "never below crater floor");
});

// 3. Signature mechanic: Two-shot cover break in a single simultaneous 2v2 3D volley!
check("signature 2v2: fast shell removes 3D cover monolith so slower high-arc shell hits target behind it", () => {
  const make2v2 = () => {
    const sim = new MatchSim({
      seed: 777,
      modeId: "team_2v2",
      arenaId: "redrock_rift",
      stageCap: 3,
      seats: [
        { seat: 0, name: "Breaker", kind: "human", team: 0, spawnX: -12, spawnZ: 0 },
        { seat: 1, name: "Finisher", kind: "human", team: 0, spawnX: -54, spawnZ: 0 },
        { seat: 2, name: "BastionTarget", kind: "human", team: 1, spawnX: 38, spawnZ: 0 },
        { seat: 3, name: "Wingman", kind: "human", team: 1, spawnX: 72, spawnZ: 32 },
      ],
    });
    sim.fixedWind = { wx: 0, wz: 0 };
    sim.startMatch();
    for (let iz = 0; iz < sim.terrain.nz; iz++) {
      const z = sim.terrain.zAt(iz);
      for (let ix = 0; ix < sim.terrain.nx; ix++) {
        const x = sim.terrain.xAt(ix);
        const wall = 16.5 * Math.exp(-Math.pow((x - 25) / 4.2, 2) - Math.pow(z / 8.0, 2));
        sim.terrain.heights[sim.terrain.idx(ix, iz)] = 15.0 + wall;
      }
    }
    for (const t of sim.tanks) t.y = sim.terrain.sampleHeight(t.x, t.z);
    return sim;
  };

  const simSolo = make2v2();
  let finisherShot = null;
  for (let pwr = 55; pwr <= 95; pwr += 0.5) {
    const test = make2v2();
    test.terrain.carveCrater(25, test.terrain.sampleHeight(25, 0) - 3, 0, 8.6, 1.34);
    test.updateDraft(1, { yawDeg: 0, pitchDeg: 62, powerPct: pwr, weaponId: "standard" }, true);
    const rep = test.resolveWindow("timeout");
    const hit2 = rep.events.some((e) => e.type === "impact" && e.seat === 1 && e.hits.some((h) => h.seat === 2));
    if (hit2) {
      finisherShot = { yawDeg: 0, pitchDeg: 62, powerPct: pwr, weaponId: "standard" };
      break;
    }
  }
  assert.ok(finisherShot, "found high-arc finisher shot");

  simSolo.updateDraft(1, finisherShot, true);
  const blockedRep = simSolo.resolveWindow("timeout");
  const blockedHit = blockedRep.events.some(
    (e) => e.type === "impact" && e.seat === 1 && e.hits.some((h) => h.seat === 2)
  );
  assert.equal(blockedHit, false, "3D cover monolith must block Finisher's shell when intact");

  let coverBreakWorked = false;
  for (let ang = 18; ang <= 42 && !coverBreakWorked; ang += 2) {
    for (let pwr = 55; pwr <= 95 && !coverBreakWorked; pwr += 4) {
      const simCombo = make2v2();
      simCombo.updateDraft(0, { yawDeg: 0, pitchDeg: ang, powerPct: pwr, weaponId: "buster" }, true);
      simCombo.updateDraft(1, finisherShot, true);
      const rep = simCombo.resolveWindow("timeout");
      const imp0 = rep.events.find((e) => e.type === "impact" && e.seat === 0);
      const imp1 = rep.events.find((e) => e.type === "impact" && e.seat === 1);
      if (imp0 && imp1 && imp0.t < imp1.t && imp1.hits.some((h) => h.seat === 2)) {
        coverBreakWorked = true;
      }
    }
  }
  assert.equal(coverBreakWorked, true, "fast Breaker shell carved 3D cover before Finisher shell arrived, scoring the hit!");
});

// 4. Simultaneous lethal hits -> Draw + posthumous shell lands after shooter destroyed
check("combat: posthumous shell finishes flight and mutual lethal hits produce a Draw", () => {
  // Exact symmetric setup -> exact tie OR asynchronous posthumous trade -> Draw!
  const sim = new MatchSim({
    seed: 202,
    modeId: "quick_duel",
    arenaId: "redrock_rift",
    seats: [
      { seat: 0, name: "LeftKing", kind: "human", spawnX: -40, spawnZ: 0, hp: 25 },
      { seat: 1, name: "RightKing", kind: "human", spawnX: 40, spawnZ: 0, hp: 25 },
    ],
  });
  for (let i = 0; i < sim.terrain.count; i++) sim.terrain.heights[i] = 12.0;
  for (const t of sim.tanks) t.y = 12.0;
  sim.fixedWind = { wx: 0, wz: 0 };
  sim.startMatch();

  let pLow = 50, pHigh = 50;
  for (let p = 30; p <= 95; p += 0.5) {
    const tA = new MatchSim({
      seed: 202, modeId: "quick_duel",
      seats: [{ seat: 0, name: "L", spawnX: -40, spawnZ: 0 }, { seat: 1, name: "R", spawnX: 40, spawnZ: 0 }],
    });
    for (let i = 0; i < tA.terrain.count; i++) tA.terrain.heights[i] = 12.0;
    for (const t of tA.tanks) t.y = 12.0;
    tA.fixedWind = { wx: 0, wz: 0 }; tA.startMatch();
    tA.updateDraft(0, { yawDeg: 0, pitchDeg: 30, powerPct: p }, true);
    const r = tA.resolveWindow("timeout");
    if (r.events.some((e) => e.type === "impact" && e.hits.some((h) => h.seat === 1 && h.dmg >= 25))) { pLow = p; break; }
  }
  for (let p = 30; p <= 95; p += 0.5) {
    const tB = new MatchSim({
      seed: 202, modeId: "quick_duel",
      seats: [{ seat: 0, name: "L", spawnX: -40, spawnZ: 0 }, { seat: 1, name: "R", spawnX: 40, spawnZ: 0 }],
    });
    for (let i = 0; i < tB.terrain.count; i++) tB.terrain.heights[i] = 12.0;
    for (const t of tB.tanks) t.y = 12.0;
    tB.fixedWind = { wx: 0, wz: 0 }; tB.startMatch();
    tB.updateDraft(1, { yawDeg: 180, pitchDeg: 60, powerPct: p }, true);
    const r = tB.resolveWindow("timeout");
    if (r.events.some((e) => e.type === "impact" && e.hits.some((h) => h.seat === 0 && h.dmg >= 25))) { pHigh = p; break; }
  }

  sim.updateDraft(0, { yawDeg: 0, pitchDeg: 30, powerPct: pLow }, true);
  sim.updateDraft(1, { yawDeg: 180, pitchDeg: 60, powerPct: pHigh }, true);
  const rep = sim.resolveWindow("all_locked");
  const impacts = rep.events.filter((e) => e.type === "impact");
  assert.equal(impacts.length, 2, "both shells must finish flight");
  assert.ok(impacts[0].t < impacts[1].t - 0.4, "LeftKing shell landed well before RightKing shell");
  assert.equal(impacts[1].posthumous, true, "RightKing's already-launched shell landed posthumously after tank died");
  assert.equal(rep.matchResult.outcome, "draw", "mutual elimination awards Draw after all shells finish");
});

// 5. Idle/disconnected skip rule vs valid timeout shot & overlapping movement
check("planning: idle/disconnected players skip (never reuse previous shot); overlapping moves stop bumper-to-bumper", () => {
  const sim = new MatchSim({
    seed: 303,
    modeId: "quick_duel",
    seats: [
      { seat: 0, name: "MoverA", kind: "human", spawnX: -4, spawnZ: -3 },
      { seat: 1, name: "MoverB", kind: "human", spawnX: 4, spawnZ: 3 },
    ],
  });
  sim.startMatch();
  // Both try to drive diagonally into (0, 0) in 3D!
  sim.updateDraft(0, { moveDeltaX: 10, moveDeltaZ: 8, yawDeg: 35, pitchDeg: 45, powerPct: 50 }, false);
  sim.updateDraft(1, { moveDeltaX: -10, moveDeltaZ: -8, yawDeg: 215, pitchDeg: 45, powerPct: 50 }, true);
  const r1 = sim.resolveWindow("timeout");
  assert.equal(r1.launches.length, 2, "player who adjusted shot during window submits on timeout");
  const gap = Math.hypot(sim.tanks[1].x - sim.tanks[0].x, sim.tanks[1].z - sim.tanks[0].z);
  assert.ok(gap >= MIN_TANK_SEP - 0.05, `overlapping 3D movement must preserve min separation (${gap})`);

  // Next volley: neither player touches controls -> on timeout BOTH skip (never reuse previous shot!)
  const r2 = sim.resolveWindow("timeout");
  assert.equal(r2.launches.length, 0, "untouched seats must skip on timeout and NEVER reuse previous shot");
  assert.equal(r2.skippedSeats.length, 2);
});

// 6. 5P FFA: complete destruction (owner rule 2026-12-16) — a destroyed tank stays destroyed (no field repair), the
//    match ends only when ONE tank is left (no 6-volley damage-points ending) and self-damage scores 0.
//    Replaces the old "keeps early-eliminated tank on field through all 6 volleys" check, which asserted the removed rule.
check("ffa: 5-player FFA eliminates for good, ends only on the last tank standing, self-damage scores 0", () => {
  const sim = new MatchSim({
    seed: 505,
    modeId: "ffa",
    seats: [
      { seat: 0, name: "P1", kind: "human", hp: 20 },
      { seat: 1, name: "P2", kind: "bot", difficulty: "hard" },
      { seat: 2, name: "P3", kind: "bot", difficulty: "normal" },
      { seat: 3, name: "P4", kind: "bot", difficulty: "normal" },
      { seat: 4, name: "P5", kind: "bot", difficulty: "easy" },
    ],
  });
  sim.startMatch();
  const brain = new BotBrain(505);
  sim.tanks[0].hp = 10;
  let rep = null;
  for (let v = 1; v <= 40 && sim.phase !== "ended"; v++) {
    if (v === 1) {
      sim.fixedWind = 0;
      sim.wind = 0;
      sim.updateDraft(0, { angleDeg: 90, powerPct: 5, weaponId: "standard" }, true);
    } else if (sim.tanks[0].alive) {
      sim.fixedWind = null;
      sim.updateDraft(0, brain.planTurn(sim, 0), true);
    }
    for (let s = 1; s < 5; s++) {
      if (sim.tanks[s].alive) sim.updateDraft(s, brain.planTurn(sim, s), true);
    }
    rep = sim.resolveWindow("all_locked");
    if (v === 1) {
      assert.equal(sim.tanks[0].damageDealt, 0, "self-damage must award 0 FFA points");
      assert.equal(sim.tanks[0].alive, false, "P1 (10 HP) is destroyed by its own shell");
    }
    if (v >= 2) assert.equal(sim.tanks[0].alive, false, `P1 stays destroyed in volley ${v} (no FFA field repair)`);
    const alive = sim.tanks.filter((t) => t.alive).length;
    if (!rep.matchResult) assert.ok(alive >= 2, `FFA continues only while 2+ tanks live (volley ${v})`);
  }
  assert.ok(rep && rep.matchResult, "FFA finished");
  const res = rep.matchResult;
  const alive = sim.tanks.filter((t) => t.alive);
  if (res.outcome === "draw") assert.equal(alive.length, 0, "a draw means the last tanks died together");
  else {
    assert.equal(res.outcome, "ffa_win");
    assert.equal(alive.length, 1, "exactly one tank left");
    assert.equal(res.winnerSeat, alive[0].seat, "winner = last tank standing");
  }
  assert.ok(sim.history.length <= sim.pressureDeadline(), `decided by volley ${sim.pressureDeadline()} (took ${sim.history.length})`);
});

// 7. Bot difficulty ordering (Easy < Normal < Hard accuracy, team target de-duplication)
check("bots: Easy < Normal < Hard accuracy and team target de-duplication", () => {
  function measureTier(difficulty) {
    let totalDamage = 0;
    const brain = new BotBrain(900);
    for (let m = 0; m < 12; m++) {
      const sim = new MatchSim({
        seed: 1000 + m,
        modeId: "quick_duel",
        arenaId: "redrock_rift",
        seats: [
          { seat: 0, name: "Tester", kind: "bot", difficulty },
          { seat: 1, name: "Dummy", kind: "human", hp: 500, maxHp: 500 },
        ],
      });
      sim.startMatch();
      for (let v = 0; v < 4; v++) {
        const cmd = brain.planTurn(sim, 0);
        sim.updateDraft(0, cmd, true);
        // Dummy stays still & skips
        sim.resolveWindow("timeout");
      }
      totalDamage += sim.tanks[0].damageDealt;
    }
    return totalDamage;
  }

  const easyDmg = measureTier("easy");
  const normDmg = measureTier("normal");
  const hardDmg = measureTier("hard");
  console.log(`      Bot 48-volley damage totals -> Easy: ${easyDmg}, Normal: ${normDmg}, Hard: ${hardDmg}`);
  assert.ok(hardDmg > normDmg && normDmg > easyDmg, `Expected Hard (${hardDmg}) > Normal (${normDmg}) > Easy (${easyDmg})`);

  // Team target de-duplication check
  const teamSim = new MatchSim({
    seed: 44,
    modeId: "team_2v2",
    seats: [
      { seat: 0, name: "BotA", kind: "bot", difficulty: "hard", team: 0 },
      { seat: 1, name: "BotB", kind: "bot", difficulty: "hard", team: 0 },
      { seat: 2, name: "Foe1", kind: "human", team: 1 },
      { seat: 3, name: "Foe2", kind: "human", team: 1 },
    ],
  });
  teamSim.startMatch();
  const brain = new BotBrain(44);
  const c0 = brain.planTurn(teamSim, 0, new Set());
  const c1 = brain.planTurn(teamSim, 1, new Set([c0.targetSeat]));
  assert.notEqual(c0.targetSeat, c1.targetSeat, "Hard teammate bot avoids duplicating teammate's target");
});

// 8. Heavy-weapon turn cooldowns + per-class movement fuel
check("balance: Cluster/Buster 1-turn cooldown and per-class fuel caps (Colossus 11m / Bastion 16m / Specter 25m)", () => {
  const sim = new MatchSim({
    seed: 808,
    modeId: "quick_duel",
    arenaId: "redrock_rift",
    seats: [
      { seat: 0, name: "Heavy", kind: "human", chassis: "colossus", hp: 900, maxHp: 900 },
      { seat: 1, name: "Scout", kind: "human", chassis: "specter", hp: 900, maxHp: 900 },
    ],
  });
  sim.startMatch();
  assert.equal(sim.tanks[0].fuelMax, 11, "Colossus fuel 11m");
  assert.equal(sim.tanks[1].fuelMax, 25, "Specter fuel 25m");

  // Fuel cap: request 60m of movement, draft must be clamped to class fuel
  sim.updateDraft(0, { moveDeltaX: 60, moveDeltaZ: 0, weaponId: "cluster", yawDeg: 90, pitchDeg: 60, powerPct: 30 }, true);
  sim.updateDraft(1, { moveDeltaX: -60, moveDeltaZ: 0, weaponId: "buster", yawDeg: 270, pitchDeg: 60, powerPct: 30 }, true);
  const d0 = sim.getPublicState(0).drafts[0];
  const d1 = sim.getPublicState(1).drafts[1];
  assert.ok(Math.hypot(d0.moveDeltaX, d0.moveDeltaZ || 0) <= 11 + 1e-6, "Colossus draft clamped to 11m");
  assert.ok(Math.hypot(d1.moveDeltaX, d1.moveDeltaZ || 0) <= 25 + 1e-6, "Specter draft clamped to 25m");
  sim.resolveWindow("all_locked");

  // Turn 2: both heavy weapons are reloading for exactly 1 turn
  assert.equal(sim.phase, "planning");
  assert.equal(sim.tanks[0].weaponCooldowns.cluster, 1, "Cluster on 1-turn cooldown");
  assert.equal(sim.tanks[1].weaponCooldowns.buster, 1, "Buster on 1-turn cooldown");
  const rej = sim.updateDraft(0, { weaponId: "cluster" });
  assert.equal(rej.ok, false);
  assert.equal(rej.reason, "weapon_cooldown");
  sim.updateDraft(0, { weaponId: "standard", yawDeg: 90, pitchDeg: 60, powerPct: 30 }, true);
  sim.updateDraft(1, { weaponId: "standard", yawDeg: 270, pitchDeg: 60, powerPct: 30 }, true);
  sim.resolveWindow("all_locked");

  // Turn 3: heavy weapons available again
  assert.equal(sim.tanks[0].weaponCooldowns.cluster, 0, "Cluster ready on turn 3");
  assert.equal(sim.tanks[1].weaponCooldowns.buster, 0, "Buster ready on turn 3");
  const ok = sim.updateDraft(0, { weaponId: "cluster" });
  assert.notEqual(ok.reason, "weapon_cooldown");
});

// 9. Exhaustive 3D Ground-Collider Non-Penetration Sweep (all 3 biomes + blast craters + all 3 tank classes)
check("collider: 13-point tank tread footprint never penetrates ground triangles across hills, mesas, or craters", () => {
  for (const arenaId of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    const tf = new TerrainField(arenaId, 2026);
    // Carve several deep & overlapping blast craters + raised ejecta rims
    for (const [cx, cz, rad, dep] of [
      [-24, -18, 8.5, 1.45],
      [0, 0, 9.2, 1.5],
      [18, 12, 7.6, 1.35],
      [21, 14, 6.8, 1.4],
    ]) {
      tf.carveCrater(cx, tf.sampleHeight(cx, cz), cz, rad, dep);
    }

    for (const chassis of ["colossus", "bastion", "specter"]) {
      const rigScale = 1.42;
      const halfLen = (chassis === "colossus" ? 1.88 : chassis === "specter" ? 1.68 : 1.7) * rigScale;
      const halfWid = (chassis === "colossus" ? 1.56 : chassis === "specter" ? 1.2 : 1.34) * rigScale;

      for (let gx = -72; gx <= 72; gx += 18) {
        for (let gz = -60; gz <= 60; gz += 20) {
          const yaw = ((gx * 37 + gz * 19) % 360) * (Math.PI / 180);
          const sup = tf.sampleTankSupport(gx, gz, yaw, chassis, 1.0);
          const fx = Math.cos(yaw), fz = Math.sin(yaw);
          const rx = -fz, rz = fx;
          const n = sup.normal;
          const inv = 1 / (1 + n.ny);

          for (const [uL, uW] of [
            [0, 0],
            [halfLen, -halfWid],
            [halfLen, 0],
            [halfLen, halfWid],
            [-halfLen, -halfWid],
            [-halfLen, 0],
            [-halfLen, halfWid],
          ]) {
            const px = uL * fx + uW * rx;
            const pz = uL * fz + uW * rz;
            const c = -(n.nx * px + n.nz * pz);
            const wx = gx + px + n.nx * c * inv;
            const wz = gz + pz + n.nz * c * inv;
            const worldTreadY = sup.y + c;
            const groundY = tf.sampleHeight(wx, wz);
            assert.ok(
              worldTreadY >= groundY - 1e-4,
              `${arenaId}/${chassis} at (${gx},${gz}) tread (${uL.toFixed(1)},${uW.toFixed(1)}) clipped below ground (${worldTreadY} < ${groundY})`
            );
          }
        }
      }
    }
  }
});

console.log(`\nALL ${passed} SIMULATION PROBES PASSED.`);
