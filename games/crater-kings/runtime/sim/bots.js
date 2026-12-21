/**
 * Crater Kings — Honest 3-Tier 360° 3D Bot AI (`runtime/sim/bots.js`).
 *
 * Rules:
 * - Bots obey identical 3D fuel (`MAX_FUEL_MOVE`), slope (`MAX_CLIMB_SLOPE`), 360° turret yaw, pitch,
 *   power, and 3D wind `(wx, wz)` rules as humans.
 * - Zero hidden draft reads: bots only read public tank positions, public 2D `(X, Z)` terrain, 3D wind,
 *   and (in team modes) teammates' planned targets for target de-duplication.
 * - Easy: Rough gravity-only bearing & power estimate (ignores wind) + human-like bearing/power error.
 * - Normal: Adjusts from previous 3D `rangeError` & `lateralError`, accounts partially for 3D wind,
 *   and drives out of craters / flanks around hills.
 * - Hard: Probes 3D candidate maneuvers + 3D `(yawOffset, pitchDeg, powerPct)` arcs over live `(X, Z)` terrain
 *   and exact `(wx, wz)` wind, choosing Bunker Buster to crack cover or Cluster MIRV on exposed targets.
 */
import { mulberry32, hashSeed, clamp } from "./prng.js";
import { wrapDeg360, barrelTipForTank, powerToSpeed, GRAVITY, MAX_FUEL_MOVE, MAX_CLIMB_SLOPE, TANK_CENTER_Y_OFFSET } from "./match_sim.js";
import { getWeapon } from "../data/weapons.js";
import { isTankInRustWater } from "./hazards.js";

const PIT_EDGE_SLOPE = 0.5; // = SLIDE_START_SLOPE: ending a move on ground this steep makes the tank slide / drop

function probeBallisticArc3D(terrain, startTank, yawDeg, pitchDeg, powerPct, weaponId, windVec, targetTank) {
  const w = getWeapon(weaponId);
  const tip = barrelTipForTank(startTank, yawDeg, pitchDeg);
  const speed = powerToSpeed(powerPct, w);
  const cosP = Math.cos(tip.pitchRad);

  let x = tip.x;
  let y = tip.y;
  let z = tip.z;
  let vx = cosP * Math.cos(tip.yawRad) * speed;
  let vy = Math.sin(tip.pitchRad) * speed;
  let vz = cosP * Math.sin(tip.yawRad) * speed;

  const g = GRAVITY * w.gravityScale;
  const wx = (windVec?.wx || 0) * w.windScale;
  const wz = (windVec?.wz || 0) * w.windScale;
  const dt = 1 / 42;

  const tx = targetTank.x;
  const ty = targetTank.y + TANK_CENTER_Y_OFFSET;
  const tz = targetTank.z || 0;
  const startDist = Math.hypot(tx - startTank.x, tz - (startTank.z || 0));
  let minDist = Infinity;

  for (let step = 0; step < 340; step++) {
    vx += wx * dt;
    vz += wz * dt;
    vy -= g * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    const dTarget = Math.hypot(x - tx, y - ty, z - tz);
    if (dTarget < minDist) minDist = dTarget;
    if (dTarget <= 2.0) {
      return { hitX: x, hitY: y, hitZ: z, minDist: dTarget, endDist: dTarget, hitCoverEarly: false };
    }
    if (
      x < terrain.xMin - 20 || x > terrain.xMax + 20 ||
      z < terrain.zMin - 20 || z > terrain.zMax + 20 ||
      y < 0
    ) {
      return { hitX: x, hitY: y, hitZ: z, minDist, endDist: minDist, hitCoverEarly: false };
    }
    if (step > 2) {
      const gh = terrain.sampleHeight(x, z);
      if (y <= gh) {
        const distFromStart = Math.hypot(x - startTank.x, z - (startTank.z || 0));
        const hitCoverEarly = startDist > 20 && distFromStart < startDist * 0.72;
        const endDist = Math.hypot(x - tx, y - ty, z - tz);
        return {
          hitX: x,
          hitY: y,
          hitZ: z,
          minDist: Math.min(minDist, endDist),
          endDist,
          hitCoverEarly,
        };
      }
    }
  }
  return { hitX: x, hitY: y, hitZ: z, minDist, endDist: minDist, hitCoverEarly: false };
}

export class BotBrain {
  constructor(seed = 1) {
    this.seed = seed >>> 0;
    this.memory = new Map();
  }

  planTurn(sim, botSeat, teammateTargets = new Set()) {
    const bot = sim.tanks[botSeat];
    if (!bot || !bot.alive) return null;

    const rng = mulberry32(hashSeed(this.seed, `bot3d:${botSeat}:t${sim.turnNumber}:v${sim.volleyIndex}`));
    const diff = (bot.difficulty || "normal").toLowerCase();

    const opponents = sim.tanks.filter(
      (t) => t.alive && t.seat !== bot.seat && (!sim.mode.teams || t.team !== bot.team)
    );
    if (!opponents.length) {
      return {
        moveDeltaX: 0,
        moveDeltaZ: 0,
        hullYaw: bot.hullYaw || 0,
        weaponId: "standard",
        yawDeg: bot.aimYawDeg || 0,
        pitchDeg: 42,
        powerPct: 55,
        targetSeat: null,
      };
    }

    let candidates = opponents;
    if (sim.mode.teams && opponents.length > 1 && teammateTargets.size > 0) {
      const unpicked = opponents.filter((o) => !teammateTargets.has(o.seat));
      if (unpicked.length > 0 && (diff !== "easy" || rng() < 0.75)) {
        candidates = unpicked;
      }
    }

    const scored = candidates.map((o) => {
      const dist = Math.hypot(o.x - bot.x, (o.z || 0) - (bot.z || 0));
      const score = 220 - dist * 0.42 + (100 - o.hp) * 0.65 + (rng() - 0.5) * 18;
      return { tank: o, score };
    });
    scored.sort((a, b) => b.score - a.score);
    let target = scored[0].tank;

    // Canyon storm (owner rule 2026-12-16: matches end only by destruction): from the warning volley/round on,
    // every tier stops roaming and goes for the NEAREST opponent (weakest on a tie), closing distance so the
    // fight is settled by shells before the storm decides it.
    const stormAfter = typeof sim.pressureAfter === "function" ? sim.pressureAfter() : Infinity;
    const stalled = sim.volleyIndex >= stormAfter;
    if (stalled) {
      target = [...opponents].sort((a, b) => {
        const da = Math.hypot(a.x - bot.x, (a.z || 0) - (bot.z || 0));
        const db = Math.hypot(b.x - bot.x, (b.z || 0) - (bot.z || 0));
        return da - db || a.hp - b.hp || a.seat - b.seat;
      })[0];
    }

    // 1. 3D Roaming Maneuver `(moveDeltaX, moveDeltaZ)` across `(X, Z)`!
    let moveDeltaX = 0;
    let moveDeltaZ = 0;
    const toTx = target.x - bot.x;
    const toTz = (target.z || 0) - (bot.z || 0);
    const toLen = Math.hypot(toTx, toTz) || 1;
    const fwdX = toTx / toLen, fwdZ = toTz / toLen;
    const strafeX = -fwdZ, strafeZ = fwdX;

    const maxFuel = bot.fuelMax || MAX_FUEL_MOVE;
    if (diff === "easy") {
      const ang = rng() * Math.PI * 2;
      const dist = 3 + rng() * Math.min(7, maxFuel * 0.6);
      moveDeltaX = Math.cos(ang) * dist;
      moveDeltaZ = Math.sin(ang) * dist;
    } else if (diff === "normal") {
      const grad = sim.terrain.sampleGradient(bot.x, bot.z || 0, 1.2);
      if (grad.mag > 0.55) {
        moveDeltaX = (-grad.gx / grad.mag) * -8 + strafeX * (rng() - 0.5) * 9;
        moveDeltaZ = (-grad.gz / grad.mag) * -8 + strafeZ * (rng() - 0.5) * 9;
      } else {
        const sideSign = rng() > 0.5 ? 1 : -1;
        moveDeltaX = strafeX * sideSign * (4 + rng() * (maxFuel * 0.5)) + fwdX * (rng() - 0.45) * 6;
        moveDeltaZ = strafeZ * sideSign * (4 + rng() * (maxFuel * 0.5)) + fwdZ * (rng() - 0.45) * 6;
      }
    } else {
      // Hard: test 5 candidate 3D flanking positions within per-class fuelMax!
      const rStep = maxFuel * 0.85;
      const dirs = [
        [0, 0],
        [fwdX * rStep, fwdZ * rStep],
        [strafeX * rStep, strafeZ * rStep],
        [-strafeX * rStep, -strafeZ * rStep],
        [-fwdX * rStep * 0.65 + strafeX * rStep * 0.65, -fwdZ * rStep * 0.65 + strafeZ * rStep * 0.65],
      ];
      let bestScore = -Infinity;
      for (const [mx, mz] of dirs) {
        const endPos = this._predictMove3D(sim.terrain, bot.x, bot.z || 0, mx, mz, maxFuel);
        const lipX = endPos.x + fwdX * 11;
        const lipZ = endPos.z + fwdZ * 11;
        const lipH = sim.terrain.sampleHeight(lipX, lipZ);
        const s = (endPos.y + 3.2 - lipH) + (rng() - 0.5) * 0.6;
        if (s > bestScore) {
          bestScore = s;
          moveDeltaX = endPos.x - bot.x;
          moveDeltaZ = endPos.z - (bot.z || 0);
        }
      }
    }

    if (stalled) {
      // Close in on the target, but stop ~26 m short so our own splash never reaches us; strafe when already close.
      const gap = Math.hypot(toTx, toTz);
      const advance = Math.max(0, Math.min(maxFuel * 0.9, gap - 26));
      if (advance > 1) {
        moveDeltaX = fwdX * advance;
        moveDeltaZ = fwdZ * advance;
      } else {
        moveDeltaX = strafeX * maxFuel * 0.35;
        moveDeltaZ = strafeZ * maxFuel * 0.35;
      }
      // Safe zone: if this move would end outside (or within 3 m of the edge of) the circle enforced at the end of
      // this volley, head for the storm's eye instead, as far as the fuel allows.
      const zone = typeof sim.pressureZone === "function" ? sim.pressureZone() : null;
      if (zone && zone.radius != null) {
        const [cx, cz] = zone.center;
        const ex = bot.x + moveDeltaX, ez = (bot.z || 0) + moveDeltaZ;
        const margin = 3;
        if (Math.hypot(ex - cx, ez - cz) > Math.max(0, zone.radius - margin)) {
          const dcx = cx - bot.x, dcz = cz - (bot.z || 0);
          const dc = Math.hypot(dcx, dcz) || 1;
          const need = Math.min(maxFuel * 0.95, Math.max(0, dc - Math.max(0, zone.radius - margin - 2)));
          moveDeltaX = (dcx / dc) * need;
          moveDeltaZ = (dcz / dc) * need;
        }
      }
    }

    // v12 hazard awareness (all tiers): never END a move in rusting water or on a crumbling pit edge, and drive
    // out of water when already in it. Keeps the tier's intended destination when it is already safe.
    {
      const safe = this._hazardSafeMove(sim, bot, moveDeltaX, moveDeltaZ, maxFuel);
      moveDeltaX = safe.dx;
      moveDeltaZ = safe.dz;
    }

    const planned = this._predictMove3D(sim.terrain, bot.x, bot.z || 0, moveDeltaX, moveDeltaZ, maxFuel);
    const hullYaw = Math.hypot(planned.x - bot.x, planned.z - (bot.z || 0)) > 0.4
      ? Math.atan2(planned.z - (bot.z || 0), planned.x - bot.x)
      : bot.hullYaw || 0;

    // 2. Direct 3D bearing to target from post-move position
    const dx = target.x - planned.x;
    const dz = (target.z || 0) - planned.z;
    const distXZ = Math.hypot(dx, dz) || 1;
    const directYawDeg = wrapDeg360((Math.atan2(dz, dx) * 180) / Math.PI);

    // 3. Weapon choice (respects per-tank weaponCooldowns!)
    let weaponId = "standard";
    if (sim.stageCap >= 3) {
      if (diff === "easy") {
        weaponId = rng() < 0.76 ? "standard" : rng() < 0.5 ? "cluster" : "buster";
      } else if (diff === "normal") {
        weaponId = rng() < 0.64 ? "standard" : rng() < 0.55 ? "cluster" : "buster";
      } else {
        const probe = probeBallisticArc3D(sim.terrain, planned, directYawDeg, 36, 72, "standard", sim.windVec, target);
        if (probe.hitCoverEarly && rng() < 0.55) weaponId = "buster";
        else if (target.hp > 45 && distXZ < 105 && rng() < 0.34) weaponId = "cluster";
      }
      if (bot.weaponCooldowns && (bot.weaponCooldowns[weaponId] || 0) > 0) {
        weaponId = "standard";
      }
    }

    // 4. Solve 3D `(yawDeg, pitchDeg, powerPct)` by tier!
    let yawDeg = directYawDeg;
    let pitchDeg = 44;
    let powerPct = 62;

    if (diff === "easy") {
      // Gravity-only ballistic approximation (ignores wind) + human scatter
      const w = getWeapon(weaponId);
      const g = GRAVITY * w.gravityScale;
      pitchDeg = 40 + (rng() - 0.5) * 14;
      const pRad = (pitchDeg * Math.PI) / 180;
      const sin2 = Math.max(0.35, Math.sin(2 * pRad));
      const idealSpeed = Math.sqrt(Math.max(80, distXZ * g / sin2));
      const basePct = ((idealSpeed / w.speedScale - 15) / (74 - 15)) * 95 + 5;
      powerPct = clamp(basePct + (rng() - 0.5) * 24, 15, 98);
      yawDeg = wrapDeg360(directYawDeg + (rng() - 0.5) * 16);
    } else if (diff === "normal") {
      // Partial wind lead + learning from previous shot's `rangeError` & `lateralError`
      const halfWind = { wx: (sim.windVec?.wx || 0) * 0.55, wz: (sim.windVec?.wz || 0) * 0.55 };
      let best = { err: Infinity, yaw: directYawDeg, pitch: 45, pwr: 62 };
      for (const pitch of [36, 46, 56, 66]) {
        for (let pwr = 28; pwr <= 96; pwr += 9) {
          for (const yawOff of [-5, 0, 5]) {
            const r = probeBallisticArc3D(sim.terrain, planned, directYawDeg + yawOff, pitch, pwr, weaponId, halfWind, target);
            const score = r.endDist + (r.hitCoverEarly ? 25 : 0);
            if (score < best.err) {
              best = { err: score, yaw: directYawDeg + yawOff, pitch, pwr };
            }
          }
        }
      }
      // Apply memory nudge if firing at same target after a previous miss
      const last = bot.lastShotOutcome;
      let pwrNudge = (rng() - 0.5) * 9.5;
      let yawNudge = (rng() - 0.5) * 5.5;
      if (last && last.targetSeat === target.seat && last.status === "miss") {
        pwrNudge *= 0.45;
        yawNudge *= 0.45;
      }
      yawDeg = wrapDeg360(best.yaw + yawNudge);
      pitchDeg = clamp(best.pitch + (rng() - 0.5) * 4, 12, 78);
      powerPct = clamp(best.pwr + pwrNudge, 12, 99);
    } else {
      // Hard: Full 3D wind + terrain clearance scan + fine refinement!
      let best = { err: Infinity, yaw: directYawDeg, pitch: 45, pwr: 65 };
      const yawOffsets = [-12, -7, -3, 0, 3, 7, 12];
      const pitches = [26, 36, 46, 58, 68];
      for (const pitch of pitches) {
        for (const yOff of yawOffsets) {
          for (let pwr = 26; pwr <= 98; pwr += 8) {
            const r = probeBallisticArc3D(sim.terrain, planned, directYawDeg + yOff, pitch, pwr, weaponId, sim.windVec, target);
            if (r.endDist < best.err) {
              best = { err: r.endDist, yaw: directYawDeg + yOff, pitch, pwr };
            }
          }
        }
      }
      // Local refinement around best candidate
      for (const dy of [-2.5, -1.0, 0, 1.0, 2.5]) {
        for (const dp of [-3, -1.2, 0, 1.2, 3]) {
          const cy = best.yaw + dy;
          const cp = clamp(best.pwr + dp, 10, 100);
          const r = probeBallisticArc3D(sim.terrain, planned, cy, best.pitch, cp, weaponId, sim.windVec, target);
          if (r.endDist < best.err) {
            best = { err: r.endDist, yaw: cy, pitch: best.pitch, pwr: cp };
          }
        }
      }
      yawDeg = wrapDeg360(best.yaw + (rng() - 0.5) * 1.6);
      pitchDeg = clamp(best.pitch + (rng() - 0.5) * 1.2, 8, 80);
      powerPct = clamp(best.pwr + (rng() - 0.5) * 1.8, 10, 100);
    }

    return {
      moveDeltaX: Math.round((planned.x - bot.x) * 100) / 100,
      moveDeltaZ: Math.round((planned.z - (bot.z || 0)) * 100) / 100,
      hullYaw,
      weaponId,
      yawDeg: Math.round(yawDeg * 10) / 10,
      pitchDeg: Math.round(pitchDeg * 10) / 10,
      angleDeg: Math.round(pitchDeg * 10) / 10,
      powerPct: Math.round(powerPct * 10) / 10,
      targetSeat: target.seat,
    };
  }

  _hazardScore(sim, pos) {
    const arena = sim.terrain.arena;
    let bad = 0;
    if (sim.terrainHazards !== false && isTankInRustWater(arena, pos.y)) bad += 10 + Math.max(0, (arena.waterY || 0) - pos.y);
    const g = sim.terrain.sampleGradient(pos.x, pos.z, 0.9);
    if (g.mag > PIT_EDGE_SLOPE) bad += 2 + g.mag;
    return bad;
  }

  /** Deterministic: same inputs → same move on every client / the worker. */
  _hazardSafeMove(sim, bot, dx, dz, maxFuel) {
    const bx = bot.x, bz = bot.z || 0;
    const want = this._predictMove3D(sim.terrain, bx, bz, dx, dz, maxFuel);
    if (this._hazardScore(sim, want) === 0) return { dx, dz };
    let best = { dx, dz, bad: this._hazardScore(sim, want), miss: 0 };
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      for (const f of [0.45, 0.75, 1.0]) {
        const mx = Math.cos(a) * maxFuel * f;
        const mz = Math.sin(a) * maxFuel * f;
        const end = this._predictMove3D(sim.terrain, bx, bz, mx, mz, maxFuel);
        const bad = this._hazardScore(sim, end);
        const miss = Math.hypot(end.x - want.x, end.z - want.z);
        if (bad < best.bad - 1e-9 || (Math.abs(bad - best.bad) <= 1e-9 && miss < best.miss)) {
          best = { dx: end.x - bx, dz: end.z - bz, bad, miss };
        }
      }
    }
    return { dx: best.dx, dz: best.dz };
  }

  _predictMove3D(terrain, startX, startZ, dx, dz, fuelBudget = MAX_FUEL_MOVE) {
    const len = Math.hypot(dx, dz);
    const scale = len > fuelBudget ? fuelBudget / len : 1.0;
    const tx = dx * scale;
    const tz = dz * scale;
    let curX = startX;
    let curZ = startZ;
    const steps = 12;
    for (let s = 1; s <= steps; s++) {
      const nx = clamp(curX + tx / steps, terrain.xMin + 5, terrain.xMax - 5);
      const nz = clamp(curZ + tz / steps, terrain.zMin + 5, terrain.zMax - 5);
      const d = Math.hypot(nx - curX, nz - curZ);
      if (d < 1e-4) break;
      const grade = (terrain.sampleHeight(nx, nz) - terrain.sampleHeight(curX, curZ)) / d;
      if (grade > MAX_CLIMB_SLOPE) break;
      curX = nx;
      curZ = nz;
    }
    return { x: curX, y: terrain.sampleHeight(curX, curZ), z: curZ };
  }
}
