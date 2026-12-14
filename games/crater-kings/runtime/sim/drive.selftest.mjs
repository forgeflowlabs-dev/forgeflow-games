/**
 * Crater Kings — drive / unstuck regression suite (`node runtime/sim/drive.selftest.mjs`).
 *
 * Guards the "I can still get stuck" class of bugs:
 *  1. A tank knocked / slid to within MIN_TANK_SEP of another tank (knockback stops at 0.85×SEP, slides at
 *     0.88×SEP) must still be able to drive AWAY (pre-v11: every direction was refused → stuck).
 *  2. Same for a tank overlapping a structure's blocking radius.
 *  3. Driving INTO an obstacle is still refused.
 *  4. Across every arena (sand / snow / volcanic) after heavy crater bombardment, from crater floors, rims and
 *     map edges, every one of the 8 WASD input directions either moves the tank or there is another drivable
 *     direction (never fully wedged) and the "escape" crawl guarantees progress if boxed in.
 *  5. The authoritative MatchSim movement replay accepts a drive-away path from an overlapping position.
 */
import assert from "node:assert/strict";
import { TerrainField } from "./terrain.js";
import { MatchSim, MIN_TANK_SEP, MAX_CLIMB_SLOPE } from "./match_sim.js";
import { pickDriveStep, canDriveStepTo } from "./drive.js";
import { mulberry32 } from "./prng.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

const flat = { sampleHeight: () => 10 };
const STEP = 15.2 / 60;

check("drive: tank inside another tank's separation radius can drive away but not closer", () => {
  const other = { x: 0, z: 0, r: MIN_TANK_SEP };
  const cur = { x: -0.85 * MIN_TANK_SEP, z: 0 };
  // away (-x), and sideways-away diagonals succeed
  const away = pickDriveStep(flat, cur.x, cur.z, -1, 0, STEP, MAX_CLIMB_SLOPE, [other]);
  assert.ok(away && away.x < cur.x, "driving directly away must move");
  // straight toward the other tank: never ends closer than we started
  const toward = pickDriveStep(flat, cur.x, cur.z, 1, 0, STEP, MAX_CLIMB_SLOPE, [other]);
  if (toward) {
    const before = Math.hypot(cur.x - other.x, cur.z - other.z);
    const after = Math.hypot(toward.x - other.x, toward.z - other.z);
    assert.ok(after > before - 1e-9, `must not push deeper (${before} -> ${after})`);
  }
  assert.equal(canDriveStepTo(flat, cur.x, cur.z, cur.x + STEP, 0, MAX_CLIMB_SLOPE, [other]), false);
});

check("drive: tank overlapping a structure radius can back out", () => {
  const bunker = { x: 5, z: 5, r: 2.35 + 2.35 * 0.68 };
  const cur = { x: 5 + 3.0, z: 5 };
  const back = pickDriveStep(flat, cur.x, cur.z, 1, 0, STEP, MAX_CLIMB_SLOPE, [bunker]);
  assert.ok(back && back.x > cur.x, "backing away from the bunker must move");
  // Every WASD direction either moves or a drivable direction exists (8-way sweep)
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const s = pickDriveStep(flat, cur.x, cur.z, Math.cos(a), Math.sin(a), STEP, MAX_CLIMB_SLOPE, [bunker]);
    if (Math.cos(a) > 0.2) assert.ok(s, `outward direction ${k} must move`);
  }
});

check("drive: no input direction is wedged on any arena after heavy cratering (sand/snow/volcanic)", () => {
  for (const arena of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    let probes = 0;
    let wedged = 0;
    for (let seed = 1; seed <= 3; seed++) {
      const t = new TerrainField(arena, seed);
      const rng = mulberry32(seed * 977);
      const clampXZ = (x, z) => ({
        x: Math.min(t.xMax - 5, Math.max(t.xMin + 5, x)),
        z: Math.min(t.zMax - 5, Math.max(t.zMin + 5, z)),
      });
      const spots = [];
      for (let c = 0; c < 50; c++) {
        const cx = (rng() - 0.5) * 170;
        const cz = (rng() - 0.5) * 150;
        const r = [3.2, 4.4, 6.5, 8.6][c % 4];
        // repeated hits in the same hole dig deep pits
        for (let h = 0; h < 1 + (c % 3); h++) t.carveCrater(cx, t.sampleHeight(cx, cz), cz, r, 1.0 + rng() * 0.4);
        spots.push([cx, cz], [cx + r * 0.7, cz], [cx, cz - r * 0.9]);
      }
      // map-edge spots (fuel/bounds clamp)
      spots.push([t.xMin + 5, 0], [t.xMax - 5, 0], [0, t.zMin + 5], [0, t.zMax - 5], [t.xMin + 5, t.zMin + 5]);
      for (const [x0, z0] of spots) {
        const p = clampXZ(x0, z0);
        let anyMove = false;
        for (let k = 0; k < 8; k++) {
          const a = (k / 8) * Math.PI * 2;
          probes++;
          const s = pickDriveStep(t, p.x, p.z, Math.cos(a), Math.sin(a), STEP, MAX_CLIMB_SLOPE, null, clampXZ);
          if (s && Math.hypot(s.x - p.x, s.z - p.z) > 1e-4) anyMove = true;
        }
        if (!anyMove) wedged++;
      }
    }
    assert.equal(wedged, 0, `${arena}: ${wedged} positions where no WASD direction could move (of ${probes / 8})`);
  }
});

check("drive: boxed-in pit (every direction too steep) still allows an escape crawl", () => {
  // Synthetic cone pit steeper than MAX_CLIMB in every direction.
  const pit = { sampleHeight: (x, z) => 10 + 3.5 * Math.hypot(x, z) };
  const s = pickDriveStep(pit, 0, 0, 1, 0, STEP, MAX_CLIMB_SLOPE, null);
  assert.ok(s && s.escape === true && s.x > 0, "escape crawl must move the tank out of the pit");
});

check("sim: authoritative movement accepts driving away from an overlapping tank", () => {
  const sim = new MatchSim({
    seed: 7,
    modeId: "duel_classic",
    arenaId: "redrock_rift",
    seats: [
      { seat: 0, name: "Alpha", kind: "human", spawnX: -40, spawnZ: -15 },
      { seat: 1, name: "Bravo", kind: "human", spawnX: -30, spawnZ: -15 },
    ],
  });
  sim.startMatch();
  const [a, b] = sim.tanks;
  sim.structures = [];
  sim._groundTank(a, b.x - 0.85 * MIN_TANK_SEP, b.z || 0, a.hullYaw);
  const startX = a.x;
  const res = sim._resolveSimultaneousMovement3D([
    { seat: a.seat, moveDeltaX: -6, moveDeltaZ: 0, hullYaw: Math.PI },
  ]);
  assert.ok(res, "movement resolution returns tracks");
  assert.ok(a.x < startX - 3, `tank should have driven away (x ${startX} -> ${a.x})`);
});

check("sim: authoritative replay ends where the live WASD preview ended (no 2.2m snap-back)", () => {
  let worst = 0;
  for (const arenaId of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    for (let seed = 1; seed <= 4; seed++) {
      const sim = new MatchSim({
        seed,
        modeId: "duel_classic",
        arenaId,
        seats: [
          { seat: 0, name: "A", kind: "human", spawnX: -40, spawnZ: -15 },
          { seat: 1, name: "B", kind: "human", spawnX: 40, spawnZ: 15 },
        ],
      });
      sim.startMatch();
      const t = sim.tanks[0];
      const rng = mulberry32(seed * 31);
      const clampXZ = (x, z) => ({
        x: Math.max(sim.terrain.xMin + 5, Math.min(sim.terrain.xMax - 5, x)),
        z: Math.max(sim.terrain.zMin + 5, Math.min(sim.terrain.zMax - 5, z)),
      });
      const obst = sim._structureObstacles(1);
      obst.push({ x: sim.tanks[1].x, z: sim.tanks[1].z, r: MIN_TANK_SEP });
      let cx = t.x;
      let cz = t.z;
      let ang = rng() * 6.28;
      const wps = [{ x: cx, z: cz, hullYaw: t.hullYaw }];
      for (let f = 0; f < 50; f++) {
        ang += (rng() - 0.5) * 0.3;
        const s = pickDriveStep(sim.terrain, cx, cz, Math.cos(ang), Math.sin(ang), STEP, MAX_CLIMB_SLOPE, obst, clampXZ);
        if (!s) continue;
        if (Math.hypot(s.x - t.x, s.z - t.z) > 14) break;
        cx = s.x;
        cz = s.z;
        const l = wps[wps.length - 1];
        if (Math.hypot(cx - l.x, cz - l.z) >= 2.2) wps.push({ x: cx, z: cz, hullYaw: ang });
      }
      sim._resolveSimultaneousMovement3D([{ seat: 0, moveDeltaX: cx - t.x, moveDeltaZ: cz - t.z, hullYaw: ang, waypoints: wps }]);
      worst = Math.max(worst, Math.hypot(t.x - cx, t.z - cz));
    }
  }
  assert.ok(worst < 0.05, `replayed end position drifted ${worst.toFixed(2)}m from the previewed end`);
});

console.log(`\nALL ${passed} DRIVE / UNSTUCK PROBES PASSED.`);
