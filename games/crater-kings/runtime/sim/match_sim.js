/**
 * Crater Kings — Authoritative Full-3D `(X, Y, Z)` Match, Driving & Ballistics Simulation.
 *
 * Full 3D Capabilities:
 * - Unrestricted 3D tank roaming across `[xMin..xMax] × [zMin..zMax]` up to `MAX_FUEL_MOVE` (36m/turn),
 *   supporting curved 3D waypoint paths (`WASD` live driving) + slope limits + 2D circle bumper-to-bumper collision.
 * - Full 360° Turret Azimuth (`yawDeg ∈ [0, 360)`) + Barrel Elevation (`pitchDeg ∈ [5, 82]`) + Power (`[5, 100]`).
 * - 3D Wind Vector `{ wx, wz, speed, dirDeg }` accelerating shells across `(X, Z)`.
 * - 120 Hz 3D projectile trajectories, 3D cluster cone splits, 3D tank-ellipsoid & 2D-heightfield sweeps,
 *   3D hemispherical craters, and 3D steepest-descent downhill crater sliding.
 */
import { mulberry32, hashSeed, clamp, lerp } from "./prng.js";
import { TerrainField } from "./terrain.js";
import { pickDriveStep } from "./drive.js";
import { fallDamageFor, stepRust, isTankInRustWater, rustMeter, RUST, pressureStage, pressureDamagePct, pressureShellMult, zoneStartRadius, zoneRadiusAt, zoneDamageFor, eyeDamageFor, PRESSURE } from "./hazards.js";
import { ECONOMY } from "./economy.js";
import { getWeapon, WEAPON_ORDER } from "../data/weapons.js";
import { getMode, TEAM_META, FFA_PALETTE } from "../data/modes.js";

export const SIM_DT = 1 / 120;
export const GRAVITY = 28.0;
export const V_MIN = 15.0;
export const V_MAX = 74.0;
export const MAX_FUEL_MOVE = 16.0; // Tight 16m base tactical reposition per turn (11m Colossus · 16m Bastion · 25m Specter)!
export const MAX_CLIMB_SLOPE = 1.88; // Always >= MAX_REPOSE_SLOPE (1.75) so tanks NEVER get trapped in sand craters!
export const MIN_TANK_SEP = 4.5;
export const SLIDE_START_SLOPE = 0.50;
export const SLIDE_STOP_SLOPE = 0.28;
export const MAX_SLIDE_DIST = 11.5;
export const TANK_HIT_RX = 2.2;
export const TANK_HIT_RY = 1.28;
export const TANK_HIT_RZ = 2.2;
export const TANK_CENTER_Y_OFFSET = 1.08;
export const BARREL_PIVOT_Y = 1.42;
export const BARREL_LENGTH = 2.65;
export const WORLD_OUT_MARGIN = 22.0;
export const MAX_VOLLEY_SIM_SECONDS = 14.0;
export const SPAWN_DRY_MARGIN = 0.45; // spawn pads in rust-water arenas sit at least this far above the water

export function wrapDeg360(deg) {
  let d = Number(deg) || 0;
  d = d % 360;
  if (d < 0) d += 360;
  return d;
}

export function shortestAngleRad(fromRad, toRad) {
  let d = (toRad - fromRad) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export function powerToSpeed(powerPct, weapon) {
  const p = clamp(Number(powerPct) || 50, 5, 100);
  const t = (p - 5) / 95;
  return (V_MIN + (V_MAX - V_MIN) * t) * (weapon ? weapon.speedScale : 1.0);
}

const COMPASS_DIRS = ["E", "SE", "S", "SW", "W", "NW", "N", "NE"];

export function formatAimReadout(yawDeg, pitchDeg = 45) {
  const y = wrapDeg360(yawDeg);
  const p = clamp(Number(pitchDeg) || 45, 5, 82);
  const oct = COMPASS_DIRS[Math.round(y / 45) % 8];
  return {
    yawDeg: Math.round(y),
    elevDeg: Math.round(p),
    compass: oct,
    arrow: `${Math.round(y)}° ${oct} · +${Math.round(p)}°`,
  };
}

export function barrelTipForTank(tank, yawDeg, pitchDeg = 45) {
  const z = tank.z || 0;
  const yawRad = (wrapDeg360(yawDeg) * Math.PI) / 180;
  const pitchRad = (clamp(Number(pitchDeg) || 45, 5, 82) * Math.PI) / 180;
  const horiz = Math.cos(pitchRad) * BARREL_LENGTH;
  return {
    x: tank.x + Math.cos(yawRad) * horiz,
    y: tank.y + BARREL_PIVOT_Y + Math.sin(pitchRad) * BARREL_LENGTH,
    z: z + Math.sin(yawRad) * horiz,
    yawRad,
    pitchRad,
  };
}

/**
 * Compute 3D launch preview points (initial ~0.95s of 3D parabolic flight) + projected ground shadow coordinates.
 */
export function computeLaunchPreview(tank, draft, windVec, previewSeconds = 0.92, steps = 18) {
  const weapon = getWeapon(draft.weaponId);
  const dxRaw = Number(draft.moveDeltaX) || 0;
  const dzRaw = Number(draft.moveDeltaZ) || 0;
  const moveLen = Math.hypot(dxRaw, dzRaw);
  const scale = moveLen > MAX_FUEL_MOVE ? MAX_FUEL_MOVE / moveLen : 1.0;

  const moveX = tank.x + dxRaw * scale;
  const moveZ = (tank.z || 0) + dzRaw * scale;
  const startY = draft.previewBaseY != null ? draft.previewBaseY : tank.y;

  const yawDeg = draft.yawDeg != null ? draft.yawDeg : tank.aimYawDeg || 0;
  const pitchDeg = draft.pitchDeg != null ? draft.pitchDeg : draft.angleDeg != null ? draft.angleDeg : tank.aimPitchDeg || 42;

  const tip = barrelTipForTank({ x: moveX, y: startY, z: moveZ }, yawDeg, pitchDeg);
  const speed = powerToSpeed(draft.powerPct, weapon);

  let x = tip.x;
  let y = tip.y;
  let z = tip.z;
  const cosP = Math.cos(tip.pitchRad);
  let vx = cosP * Math.cos(tip.yawRad) * speed;
  let vy = Math.sin(tip.pitchRad) * speed;
  let vz = cosP * Math.sin(tip.yawRad) * speed;

  const g = GRAVITY * weapon.gravityScale;
  const wx = (typeof windVec === "number" ? windVec : windVec?.wx || 0) * weapon.windScale;
  const wz = (typeof windVec === "number" ? 0 : windVec?.wz || 0) * weapon.windScale;
  const dt = previewSeconds / steps;

  const pts = [{ x, y, z, frac: 0 }];
  for (let i = 1; i <= steps; i++) {
    vx += wx * dt;
    vz += wz * dt;
    vy -= g * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;
    pts.push({ x, y, z, frac: i / steps });
  }
  return { originX: moveX, originY: startY, originZ: moveZ, tipX: tip.x, tipY: tip.y, tipZ: tip.z, points: pts };
}

/**
 * Industry-Standard Direct 3D Mouse-Ray Aiming (`solveMouseRayAim3D`):
 * Projects `92m` along the camera ray through your mouse cursor so:
 * - Moving mouse LEFT / RIGHT aims your 360° Turret Azimuth (`yawDeg`) directly at your cursor!
 * - Moving mouse UP / DOWN smoothly raises or lowers your Gun Barrel Elevation (`pitchDeg`, `6°–74°`)!
 *   (Aiming higher up on screen naturally elevates your barrel to lob over hills — zero "select arc" buttons!)
 */
export function solveMouseRayAim3D(origin, rayOrigin, rayDir) {
  const camDist = Math.hypot(
    origin.x - rayOrigin.x,
    origin.y - rayOrigin.y,
    origin.z - rayOrigin.z
  );
  const lookDist = Math.max(92.0, camDist + 68.0);
  const aimX = rayOrigin.x + rayDir.x * lookDist;
  const aimY = rayOrigin.y + rayDir.y * lookDist;
  const aimZ = rayOrigin.z + rayDir.z * lookDist;

  const dx = aimX - origin.x;
  const dy = aimY - (origin.y + BARREL_PIVOT_Y);
  const dz = aimZ - origin.z;
  const horiz = Math.max(1.0, Math.hypot(dx, dz));

  const yawDeg = wrapDeg360((Math.atan2(dz, dx) * 180) / Math.PI);
  // Natural ballistic sight lead (+13.5°) so aiming right at a mid-range tank gives crisp direct arc,
  // while aiming up into the sky smoothly raises the barrel up to 74°!
  const rawElevDeg = (Math.atan2(dy, horiz) * 180) / Math.PI;
  const pitchDeg = clamp(rawElevDeg * 1.18 + 13.5, 6, 74);

  return {
    yawDeg: Math.round(yawDeg * 10) / 10,
    pitchDeg: Math.round(pitchDeg * 10) / 10,
  };
}

export function solveAimToPoint3D(origin, target, requestedPitchDeg = 32) {
  const rawDx = target.x - origin.x;
  const rawDz = target.z - origin.z;
  const rawDist = Math.hypot(rawDx, rawDz);
  if (rawDist < 1.2) return null;

  const yawDeg = wrapDeg360((Math.atan2(rawDz, rawDx) * 180) / Math.PI);
  const pitchDeg = clamp(requestedPitchDeg, 8, 76);
  const powerPct = clamp(24 + ((rawDist - 4.0) / 132.0) * 76.0, 15, 100);

  return {
    yawDeg: Math.round(yawDeg * 10) / 10,
    pitchDeg: Math.round(pitchDeg * 10) / 10,
    powerPct: Math.round(powerPct * 10) / 10,
  };
}

/**
 * Short 3D Launch Arc Preview (`0.85s` out of the barrel — ~25-30% of flight, fading into mid-air!).
 * Shows initial launch direction, elevation loft, and muzzle clearance WITHOUT revealing where the shell lands.
 */
export function traceLaunchPreview3D(terrain, origin, draft, windVec, previewSeconds = 0.85) {
  const w = getWeapon(draft.weaponId);
  const yawDeg = draft.yawDeg ?? 0;
  const pitchDeg = draft.pitchDeg ?? 38;
  const powerPct = draft.powerPct ?? 62;
  const tip = barrelTipForTank(origin, yawDeg, pitchDeg);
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

  const STEPS = 24;
  const dt = previewSeconds / (STEPS - 1);
  const points = [{ x, y, z, frac: 0 }];
  let blockedEarly = false;

  for (let i = 1; i < STEPS; i++) {
    if (blockedEarly) {
      const last = points[points.length - 1];
      points.push({ x: last.x, y: last.y, z: last.z, frac: i / (STEPS - 1) });
      continue;
    }
    const px = x, py = y, pz = z;
    vx += wx * dt;
    vz += wz * dt;
    vy -= g * dt;
    x += vx * dt;
    y += vy * dt;
    z += vz * dt;

    const gh = terrain ? terrain.sampleHeight(x, z) : -999;
    if (i > 1 && y <= gh) {
      const prevDiff = Math.max(0, py - terrain.sampleHeight(px, pz));
      const curDiff = Math.max(0.001, gh - y);
      const a = clamp(prevDiff / (prevDiff + curDiff), 0, 1);
      const ix = lerp(px, x, a);
      const iz = lerp(pz, z, a);
      const iy = terrain.sampleHeight(ix, iz);
      points.push({ x: ix, y: iy, z: iz, frac: i / (STEPS - 1) });
      blockedEarly = true;
    } else {
      points.push({ x, y, z, frac: i / (STEPS - 1) });
    }
  }

  return {
    points,
    anchor: points[points.length - 1],
    blockedEarly,
    yawDeg,
    pitchDeg,
    powerPct,
  };
}

export { traceLaunchPreview3D as traceFullTrajectory3D };

export class MatchSim {
  constructor(cfg = {}) {
    this.seed = (cfg.seed != null ? cfg.seed : 123456789) >>> 0;
    this.modeId = cfg.modeId || "solo";
    // Owner rule 2026-12-16: every mode ends only by complete destruction, so the FFA "everyone stays on the field"
    // repair (keepAllOnField) is off everywhere. The mode table (data/modes.js) is shared with the menu, so the
    // override lives here, in the one authoritative rules engine used by local play and the room server.
    this.mode = { ...getMode(this.modeId), keepAllOnField: false };
    this.arenaId = cfg.arenaId || "redrock_rift";
    this.friendlyFire = cfg.friendlyFire != null ? !!cfg.friendlyFire : !!this.mode.friendlyFireDefault;
    this.stageCap = cfg.stageCap || 3;
    this.enableCrates = !!cfg.enableCrates;
    this.advancedCombat = !!cfg.advancedCombat;
    // v12: fall damage + rust are on in every authoritative sim (solo, campaign, online rooms) unless disabled.
    this.terrainHazards = cfg.terrainHazards !== false;
    this.enableStructures = !!cfg.enableStructures;
    this.extraDepots = !!cfg.extraDepots;
    this.globalKnockbackMult = Number(cfg.globalKnockbackMult) || 1.0;
    this.windMultiplier = Number(cfg.windMultiplier) || 1.0;
    this.forcedWeaponId = cfg.forcedWeaponId || null;
    this.planSeconds = cfg.planSeconds != null ? cfg.planSeconds : (this.mode.planSeconds || 22);
    this.windRng = mulberry32(hashSeed(this.seed, "wind3d"));
    this.crateRng = mulberry32(hashSeed(this.seed, "crates3d"));
    this.structRng = mulberry32(hashSeed(this.seed, "struct3d"));
    this.terrain = new TerrainField(this.arenaId, this.seed);

    this.tanks = [];
    this.crates = [];
    this.structures = [];
    this.fireZones = [];
    this._nextCrateId = 1;
    this._nextStructId = 1;
    this.volleyIndex = 0;
    this.turnNumber = 0;
    this.activeSeat = 0;
    this.wind = 0; // wx
    this.windZ = 0; // wz
    this.windVec = { wx: 0, wz: 0, speed: 0, dirDeg: 0 };
    this.phase = "idle";
    this.drafts = new Map();
    this.pings = [];
    this.history = [];
    this.result = null;

    this._initRoster(cfg.seats || []);
    if (this.enableStructures) {
      this._spawnInitialStructures();
    }
  }

  _initRoster(seatSpecs) {
    const specs = seatSpecs.length
      ? seatSpecs
      : [
          { seat: 0, name: "Player 1", kind: "human", team: 0 },
          { seat: 1, name: "SaltyPelican", kind: "bot", difficulty: "normal", team: 1 },
        ];

    const n = specs.length;
    const isTeamMode = !!this.mode.teams;
    const arena = this.terrain.arena;

    const leftSpawns = arena.teamSpawns.left;
    const rightSpawns = arena.teamSpawns.right;
    const ffaSpawns = arena.ffaSpawns;

    let teamCounts = [0, 0];
    this.tanks = specs.map((s, idx) => {
      const seat = s.seat != null ? s.seat : idx;
      const team = isTeamMode ? (s.team != null ? s.team : idx % 2) : seat;

      let spawnX = 0;
      let spawnZ = 0;
      if (isTeamMode || n === 2) {
        const side = isTeamMode ? team : idx;
        const slotInSide = teamCounts[side % 2]++;
        const pool = side % 2 === 0 ? leftSpawns : rightSpawns;
        const pair = pool[slotInSide % pool.length];
        spawnX = Array.isArray(pair) ? pair[0] : pair;
        spawnZ = Array.isArray(pair) ? pair[1] : 0;
      } else {
        const mapIdx = Math.round((idx * (ffaSpawns.length - 1)) / Math.max(1, n - 1));
        const pair = ffaSpawns[mapIdx];
        spawnX = Array.isArray(pair) ? pair[0] : pair;
        spawnZ = Array.isArray(pair) ? pair[1] : 0;
      }
      if (typeof s.spawnX === "number") spawnX = s.spawnX;
      if (typeof s.spawnZ === "number") spawnZ = s.spawnZ;

      // v12: never spawn a tank in rusting water (Redrock's east spawns sat 1–1.6 m under the oasis).
      const dryMin = arena.hazardWater === "water" && arena.waterY != null ? arena.waterY + SPAWN_DRY_MARGIN : null;
      this.terrain.flattenSpawnPad(spawnX, spawnZ, 4.2, dryMin);
      const inwardYawRad = Math.atan2(-spawnZ, -spawnX);
      const defaultYawDeg = wrapDeg360((inwardYawRad * 180) / Math.PI);
      const visual = isTeamMode || n === 2 ? TEAM_META[team % 2] : FFA_PALETTE[idx % FFA_PALETTE.length];
      const resolvedChassis = s.chassis || visual.chassis;
      const sup = this.terrain.sampleTankSupport(spawnX, spawnZ, inwardYawRad, resolvedChassis, Number(s.scale) || 1.0);
      const y = sup.y;
      const normal = sup.normal;

      const classDefaultFuel =
        resolvedChassis === "colossus" ? 11.0 : resolvedChassis === "specter" ? 25.0 : MAX_FUEL_MOVE;

      return {
        seat,
        name: String(s.name || `Seat ${seat + 1}`).slice(0, 18),
        kind: s.kind || "human",
        difficulty: s.difficulty || "normal",
        connected: s.connected !== false,
        team,
        chassis: resolvedChassis,
        emblem: s.emblem || visual.emblem,
        colorHex: s.colorHex || visual.colorHex,
        secondaryHex: s.secondaryHex || visual.secondaryHex,
        trailPattern: s.trailPattern || visual.trailPattern,
        x: spawnX,
        y,
        z: spawnZ,
        hullYaw: inwardYawRad,
        normal,
        tilt: 0,
        hp: s.hp != null ? s.hp : (s.maxHp != null ? s.maxHp : 100),
        maxHp: s.maxHp != null ? s.maxHp : (s.hp != null ? s.hp : 100),
        dmgResist: Number(s.dmgResist) || 0,
        dmgMult: Number(s.dmgMult) || 1.0,
        speedMult: Number(s.speedMult) || 1.0,
        fuelMax: Number(s.fuelMax) || classDefaultFuel,
        weaponCooldowns: { cluster: 0, buster: 0, napalm: 0, railgun: 0 },
        climbBonus: Number(s.climbBonus) || 0,
        splashMult: Number(s.splashMult) || 1.0,
        knockbackMult: Number(s.knockbackMult) || 1.0,
        vampiricPct: Number(s.vampiricPct) || 0,
        rearCritBonus: Number(s.rearCritBonus) || 0,
        kitCharges: s.kitCharges != null ? Number(s.kitCharges) : 1,
        armorTier: Number(s.armorTier) || 1,
        cannonTier: Number(s.cannonTier) || 1,
        engineTier: Number(s.engineTier) || 1,
        isBoss: !!s.isBoss,
        scale: Number(s.scale) || 1.0,
        shieldActive: false,
        overchargeActive: false,
        alive: true,
        aimYawDeg: defaultYawDeg,
        aimPitchDeg: 28,
        aimAngleDeg: 28,
        lastPowerPct: 76,
        lastWeaponId: this.forcedWeaponId || "standard",
        damageDealt: 0,
        kills: 0,
        directHits: 0,
        cratesCollected: 0,
        depotsDestroyed: 0,
        bonusGoldEarned: 0,
        hullBreachesSuffered: 0,
        shotsFired: 0,
        shotsHit: 0,
        lastShotOutcome: null,
      };
    });
    for (const t of this.tanks) {
      this._groundTank(t, t.x, t.z, t.hullYaw);
    }
  }

  _groundTank(t, x = t.x, z = t.z || 0, hullYaw = t.hullYaw || 0) {
    const sup = this.terrain.sampleTankSupport(x, z, hullYaw, t.chassis || "bastion", t.scale || 1.0);
    t.x = x;
    t.z = z;
    t.y = sup.y;
    t.hullYaw = hullYaw;
    t.normal = sup.normal;
    return sup;
  }

  _structureObstacles(tankScale = 1.0) {
    const out = [];
    if (!this.structures) return out;
    const tankRad = 2.35 * (tankScale || 1.0);
    for (let i = 0; i < this.structures.length; i++) {
      const st = this.structures[i];
      if (st.hp > 0) out.push({ x: st.x, z: st.z, r: (st.radius || 2.35) + tankRad * 0.68 });
    }
    return out;
  }

  isTankBlockedByStructure(x, z, tankScale = 1.0) {
    if (!this.structures || !this.structures.length) return false;
    const tankRad = 2.35 * (tankScale || 1.0);
    for (let i = 0; i < this.structures.length; i++) {
      const st = this.structures[i];
      if (st.hp <= 0) continue;
      if (Math.hypot(st.x - x, st.z - z) < (st.radius || 2.35) + tankRad * 0.68) return true;
    }
    return false;
  }

  _spawnInitialStructures() {
    const plan = this.extraDepots
      ? ["fuel_depot", "fuel_depot", "fuel_depot", "fuel_depot", "fuel_depot", "bunker", "watchtower", "fuel_depot"]
      : ["fuel_depot", "bunker", "fuel_depot", "watchtower"];
    const waterY = this.terrain.arena.waterY;
    for (let i = 0; i < plan.length; i++) {
      const kind = plan[i];
      for (let attempt = 0; attempt < 24; attempt++) {
        // Place depots near enemy/midfield ridges for tactical chain-reactions!
        const x = round2((this.structRng() - 0.35) * 112);
        const z = round2((this.structRng() - 0.5) * 92);
        const y = round2(this.terrain.sampleHeight(x, z));
        if (waterY != null && y <= waterY + 1.4) continue;
        const grad = this.terrain.sampleGradient(x, z, 1.2);
        if (grad.mag > 0.42) continue;
        const nearTank = this.tanks.some((t) => Math.hypot(t.x - x, (t.z || 0) - z) < 14.5);
        if (nearTank) continue;
        const nearStruct = this.structures.some((st) => Math.hypot(st.x - x, st.z - z) < 13.0);
        if (nearStruct) continue;

        const maxHp = kind === "bunker" ? 65 : kind === "watchtower" ? 45 : 35;
        const radius = kind === "bunker" ? 2.85 : kind === "watchtower" ? 2.15 : 2.35;
        const height = kind === "bunker" ? 2.35 : kind === "watchtower" ? 4.8 : 2.55;
        this.structures.push({
          id: this._nextStructId++,
          kind,
          x,
          y,
          z,
          yaw: round2(this.structRng() * Math.PI * 2),
          hp: maxHp,
          maxHp,
          radius,
          height,
        });
        break;
      }
    }
  }

  startMatch() {
    // Canyon storm safe-zone centre: fixed for the whole match from the starting terrain (deterministic per seed).
    this._zoneCenter = this._pickZoneCenter();
    this._zoneStart = null;
    this.volleyIndex = 1;
    this.turnNumber = 0;
    this.activeSeat = 0;
    this.result = null;
    this._beginPlanningWindow();
    return this.getPublicState();
  }

  _rollWind3D() {
    if (this.fixedWind != null) {
      if (typeof this.fixedWind === "number") {
        const wx = this.fixedWind;
        const speed = Math.abs(wx);
        const dirDeg = wx >= 0 ? 0 : 180;
        return { wx, wz: 0, speed, dirDeg };
      }
      const wx = Number(this.fixedWind.wx) || 0;
      const wz = Number(this.fixedWind.wz) || 0;
      return { wx, wz, speed: round2(Math.hypot(wx, wz)), dirDeg: wrapDeg360((Math.atan2(wz, wx) * 180) / Math.PI) };
    }
    const dirRad = this.windRng() * Math.PI * 2;
    const baseMag = Math.round(((this.windRng() + this.windRng()) * 0.5) * 9.5 * 2) / 2;
    const mag = this.windMultiplier !== 1.0 ? round2(baseMag * this.windMultiplier) : baseMag;
    const wx = round2(Math.cos(dirRad) * mag);
    const wz = round2(Math.sin(dirRad) * mag);
    return {
      wx,
      wz,
      speed: mag,
      dirDeg: Math.round(wrapDeg360((dirRad * 180) / Math.PI)),
    };
  }

  actingSeats() {
    if (this.phase === "ended") return [];
    if (this.mode.turnType === "alternating") {
      const t = this.tanks[this.activeSeat];
      return t && t.alive ? [t.seat] : [];
    }
    return this.tanks.filter((t) => t.alive).map((t) => t.seat);
  }

  _beginPlanningWindow() {
    this.turnNumber += 1;
    const repairedSeats = [];
    if (this.mode.keepAllOnField) {
      for (const t of this.tanks) {
        if (!t.alive || t.hp <= 0) {
          t.hp = 75;
          t.alive = true;
          t.rustExposure = 0; // fresh hull after an FFA field repair
          t.rustCarry = 0;
          this._groundTank(t, t.x, t.z, t.hullYaw);
          repairedSeats.push(t.seat);
        }
      }
    }
    for (const t of this.tanks) {
      this._groundTank(t, t.x, t.z, t.hullYaw);
    }

    this.windVec = this._rollWind3D();
    this.wind = this.windVec.wx;
    this.windZ = this.windVec.wz;
    this.phase = "planning";
    this.drafts.clear();
    this.pings = [];

    // Decay lingering Napalm fire zones & clear expired turn shields
    for (const t of this.tanks) {
      if (this.mode.turnType === "simultaneous" || this.activeSeat === t.seat) {
        t.shieldActive = false;
      }
    }
    this.fireZones = this.fireZones
      .map((fz) => ({ ...fz, turnsLeft: fz.turnsLeft - 1 }))
      .filter((fz) => fz.turnsLeft > 0);

    // Spawn 3D Battlefield Supply Crates (`gold`, `repair`, `overcharge`) in Solo & Campaign!
    if (this.enableCrates && this.crates.length < 2 && (this.turnNumber === 1 || this.turnNumber % 2 === 0)) {
      this._spawnSupplyCrate();
    }

    for (const seat of this.actingSeats()) {
      const t = this.tanks[seat];
      if (t && t.weaponCooldowns) {
        for (const wid of Object.keys(t.weaponCooldowns)) {
          if (t.weaponCooldowns[wid] > 0) {
            t.weaponCooldowns[wid] = Math.max(0, t.weaponCooldowns[wid] - 1);
          }
        }
      }
      this.drafts.set(seat, {
        seat,
        moveDeltaX: 0,
        moveDeltaZ: 0,
        hullYaw: t.hullYaw,
        waypoints: null,
        weaponId: this.forcedWeaponId || "standard",
        yawDeg: t.aimYawDeg,
        pitchDeg: t.aimPitchDeg,
        angleDeg: t.aimPitchDeg,
        powerPct: t.lastPowerPct,
        touched: false,
        locked: false,
      });
    }
    this.lastRepairedSeats = repairedSeats;
  }

  isWeaponOnCooldown(tank, weaponId) {
    if (this.forcedWeaponId) return false;
    return !!(tank && tank.weaponCooldowns && (tank.weaponCooldowns[weaponId] || 0) > 0);
  }

  sanitizeWeapon(weaponId, tank = null) {
    if (this.forcedWeaponId) return this.forcedWeaponId;
    if (this.stageCap < 3) return "standard";
    if (!WEAPON_ORDER.includes(weaponId)) return "standard";
    if (this.isWeaponOnCooldown(tank, weaponId)) return "standard";
    return weaponId;
  }

  updateDraft(seat, patch = {}, lockIn = false) {
    if (this.phase !== "planning") return { ok: false, reason: "not_planning" };
    const d = this.drafts.get(seat);
    const tank = this.tanks[seat];
    if (!d || !tank || !tank.alive) return { ok: false, reason: "not_acting" };
    if (d.locked) return { ok: false, reason: "already_locked" };

    let touchedMove = false;
    if (patch.moveDeltaX != null && Number.isFinite(Number(patch.moveDeltaX))) {
      d.moveDeltaX = Number(patch.moveDeltaX);
      touchedMove = true;
    }
    if (patch.moveDeltaZ != null && Number.isFinite(Number(patch.moveDeltaZ))) {
      d.moveDeltaZ = Number(patch.moveDeltaZ);
      touchedMove = true;
    }
    if (touchedMove) {
      const maxFuel = tank.fuelMax || MAX_FUEL_MOVE;
      const len = Math.hypot(d.moveDeltaX, d.moveDeltaZ);
      if (len > maxFuel) {
        const s = maxFuel / len;
        d.moveDeltaX *= s;
        d.moveDeltaZ *= s;
      }
      d.touched = true;
    }
    if (patch.hullYaw != null && Number.isFinite(Number(patch.hullYaw))) {
      d.hullYaw = Number(patch.hullYaw);
    }
    if (Array.isArray(patch.waypoints) && patch.waypoints.length <= 24) {
      d.waypoints = patch.waypoints.map((wp) => ({
        x: clamp(Number(wp.x) || 0, this.terrain.xMin + 4, this.terrain.xMax - 4),
        z: clamp(Number(wp.z) || 0, this.terrain.zMin + 4, this.terrain.zMax - 4),
        hullYaw: Number(wp.hullYaw) || 0,
      }));
    }
    if (patch.weaponId != null) {
      if (this.isWeaponOnCooldown(tank, patch.weaponId)) {
        return { ok: false, reason: "weapon_cooldown" };
      }
      d.weaponId = this.sanitizeWeapon(patch.weaponId, tank);
      d.touched = true;
    }

    // Accept full 3D `yawDeg` + `pitchDeg` (and legacy 2D `angleDeg` fallback if `yawDeg` omitted!)
    if (patch.yawDeg != null && Number.isFinite(Number(patch.yawDeg))) {
      d.yawDeg = wrapDeg360(Number(patch.yawDeg));
      d.touched = true;
    }
    if (patch.pitchDeg != null && Number.isFinite(Number(patch.pitchDeg))) {
      d.pitchDeg = clamp(Number(patch.pitchDeg), 5, 82);
      d.angleDeg = d.pitchDeg;
      d.touched = true;
    } else if (patch.angleDeg != null && Number.isFinite(Number(patch.angleDeg))) {
      const ang = clamp(Number(patch.angleDeg), 5, 175);
      if (patch.yawDeg == null && ang > 90) {
        d.yawDeg = 180;
        d.pitchDeg = clamp(180 - ang, 5, 82);
      } else {
        d.pitchDeg = clamp(ang, 5, 82);
      }
      d.angleDeg = d.pitchDeg;
      d.touched = true;
    }

    if (patch.powerPct != null && Number.isFinite(Number(patch.powerPct))) {
      d.powerPct = clamp(Number(patch.powerPct), 5, 100);
      d.touched = true;
    }
    if (lockIn) {
      d.touched = true;
      d.locked = true;
    }
    return { ok: true, draft: { ...d }, allLocked: this.areAllHumansLocked() };
  }

  _spawnSupplyCrate() {
    const kinds = ["gold", "repair", "overcharge"];
    const kind = kinds[Math.floor(this.crateRng() * kinds.length)];
    for (let attempt = 0; attempt < 16; attempt++) {
      const x = round2((this.crateRng() - 0.5) * 116);
      const z = round2((this.crateRng() - 0.5) * 96);
      const tooClose = this.tanks.some((t) => t.alive && Math.hypot(t.x - x, (t.z || 0) - z) < 16);
      if (tooClose) continue;
      const y = round2(this.terrain.sampleHeight(x, z));
      this.crates.push({ id: this._nextCrateId++, kind, x, y, z });
      return;
    }
  }

  useFieldKit(seat, kind = "repair") {
    if (this.phase !== "planning") return { ok: false };
    const t = this.tanks[seat];
    if (!t || !t.alive || (t.kitCharges || 0) <= 0) return { ok: false };
    if (kind === "repair") {
      if (t.hp >= t.maxHp) return { ok: false, reason: "Hull already at 100%" };
      t.kitCharges -= 1;
      const heal = Math.min(t.maxHp - t.hp, Math.round(t.maxHp * 0.30));
      t.hp += heal;
      return { ok: true, kind: "repair", heal, hp: t.hp, kitCharges: t.kitCharges };
    }
    if (kind === "shield") {
      if (t.shieldActive) return { ok: false, reason: "Shield already active" };
      t.kitCharges -= 1;
      t.shieldActive = true;
      return { ok: true, kind: "shield", kitCharges: t.kitCharges };
    }
    return { ok: false };
  }

  checkLiveCratePickup(seat, liveX, liveZ) {
    const t = this.tanks[seat];
    if (!t || !t.alive || !this.crates.length) return null;
    for (let i = 0; i < this.crates.length; i++) {
      const c = this.crates[i];
      if (Math.hypot(liveX - c.x, liveZ - c.z) <= 4.3) {
        this.crates.splice(i, 1);
        return this._applyCrateReward(t, c);
      }
    }
    return null;
  }

  _applyCrateReward(tank, crate) {
    tank.cratesCollected = (tank.cratesCollected || 0) + 1;
    if (crate.kind === "repair") {
      const heal = Math.min(tank.maxHp - tank.hp, 32);
      tank.hp = Math.min(tank.maxHp, tank.hp + 32);
      return { id: crate.id, seat: tank.seat, name: tank.name, kind: "repair", x: crate.x, y: crate.y, z: crate.z, label: `+${Math.max(15, heal)} HP REPAIRED!` };
    }
    if (crate.kind === "overcharge") {
      tank.overchargeActive = true;
      return { id: crate.id, seat: tank.seat, name: tank.name, kind: "overcharge", x: crate.x, y: crate.y, z: crate.z, label: `⚡ OVERCHARGE (+35% DMG)!` };
    }
    // v12: gold crates are banked and paid once at match settlement (capped), never on pickup.
    tank.goldCratesCollected = (tank.goldCratesCollected || 0) + 1;
    tank.bonusGoldEarned = (tank.bonusGoldEarned || 0) + ECONOMY.crateGold;
    return { id: crate.id, seat: tank.seat, name: tank.name, kind: "gold", gold: 0, bankedGold: ECONOMY.crateGold, x: crate.x, y: crate.y, z: crate.z, label: `💰 GOLD CRATE (+${ECONOMY.crateGold}G at match end)` };
  }

  addTeamPing(fromSeat, x, y, z = 0) {
    const sender = this.tanks[fromSeat];
    if (!sender) return null;
    const cx = clamp(Number(x) || 0, this.terrain.xMin, this.terrain.xMax);
    const cz = clamp(Number(z) || 0, this.terrain.zMin, this.terrain.zMax);
    const cy = clamp(Number(y) || this.terrain.sampleHeight(cx, cz), 0, 95);
    const ping = {
      fromSeat,
      fromName: sender.name,
      team: sender.team,
      x: round2(cx),
      y: round2(cy),
      z: round2(cz),
      turn: this.turnNumber,
    };
    this.pings = this.pings.filter((p) => p.fromSeat !== fromSeat).concat([ping]);
    return ping;
  }

  areAllActionsReady() {
    for (const seat of this.actingSeats()) {
      const t = this.tanks[seat];
      const d = this.drafts.get(seat);
      if (!t || !t.alive) continue;
      if (t.kind === "human" && t.connected && (!d || !d.locked)) return false;
      if (t.kind === "bot" && (!d || !d.locked)) return false;
    }
    return true;
  }

  areAllHumansLocked() {
    const actingHumans = this.actingSeats().filter((s) => {
      const t = this.tanks[s];
      return t && t.alive && t.kind === "human" && t.connected;
    });
    if (actingHumans.length === 0) return true;
    return actingHumans.every((s) => {
      const d = this.drafts.get(s);
      return d && d.locked;
    });
  }

  resolveWindow(reason = "all_locked") {
    if (this.phase !== "planning") return null;
    this.phase = "resolving";

    const tanksBefore = this.tanks.map((t) => this._publicTank(t));
    const acting = this.actingSeats();
    const committed = [];
    const skippedSeats = [];

    for (const seat of acting) {
      const tank = this.tanks[seat];
      const d = this.drafts.get(seat);
      if (!tank || !tank.alive || !d) continue;

      const isDisconnectedHuman = tank.kind === "human" && !tank.connected;
      if (isDisconnectedHuman || (!d.locked && !d.touched)) {
        skippedSeats.push({
          seat,
          name: tank.name,
          reason: isDisconnectedHuman ? "disconnected" : "idle",
        });
        continue;
      }

      const maxFuel = tank.fuelMax || MAX_FUEL_MOVE;
      const mLen = Math.hypot(d.moveDeltaX || 0, d.moveDeltaZ || 0);
      const mScale = mLen > maxFuel ? maxFuel / mLen : 1.0;

      committed.push({
        seat,
        moveDeltaX: (d.moveDeltaX || 0) * mScale,
        moveDeltaZ: (d.moveDeltaZ || 0) * mScale,
        hullYaw: d.hullYaw != null ? d.hullYaw : tank.hullYaw,
        waypoints: d.waypoints,
        weaponId: this.sanitizeWeapon(d.weaponId, tank),
        yawDeg: wrapDeg360(d.yawDeg),
        pitchDeg: clamp(d.pitchDeg, 5, 82),
        powerPct: clamp(d.powerPct, 5, 100),
      });
    }

    // 1. Resolve all committed 3D movement simultaneously across (X, Z)
    const moveReport = this._resolveSimultaneousMovement3D(committed);

    // 2. Spawn all committed 3D shells from post-movement tank positions
    const projectiles = [];
    const launches = [];
    let nextProjId = 1;

    for (const cmd of committed) {
      const tank = this.tanks[cmd.seat];
      if (!tank || !tank.alive) continue;
      tank.aimYawDeg = cmd.yawDeg;
      tank.aimPitchDeg = cmd.pitchDeg;
      tank.aimAngleDeg = cmd.pitchDeg;
      tank.lastPowerPct = cmd.powerPct;
      tank.lastWeaponId = cmd.weaponId;
      tank.shotsFired += 1;

      const weapon = getWeapon(cmd.weaponId);
      if (!this.forcedWeaponId && (weapon.cooldownTurns || 0) > 0 && tank.weaponCooldowns) {
        tank.weaponCooldowns[weapon.id] = weapon.cooldownTurns + 1;
      }
      const tip = barrelTipForTank(tank, cmd.yawDeg, cmd.pitchDeg);
      const speed = powerToSpeed(cmd.powerPct, weapon) * (tank.speedMult || 1.0);
      const dmgBoost = (tank.dmgMult || 1.0) * (tank.overchargeActive ? 1.35 : 1.0) * pressureShellMult(this.pressureStage());
      tank.overchargeActive = false;
      const cosP = Math.cos(tip.pitchRad);
      const vx = cosP * Math.cos(tip.yawRad) * speed;
      const vy = Math.sin(tip.pitchRad) * speed;
      const vz = cosP * Math.sin(tip.yawRad) * speed;
      const pid = nextProjId++;

      projectiles.push({
        id: pid,
        parentId: null,
        ownerSeat: tank.seat,
        ownerTeam: tank.team,
        ownerName: tank.name,
        weaponId: weapon.id,
        weapon,
        dmgBoost,
        splashMult: tank.splashMult || 1.0,
        isSubmunition: false,
        x: tip.x,
        y: tip.y,
        z: tip.z,
        vx,
        vy,
        vz,
        spawnTime: 0,
        flightTime: 0,
        hasSplit: false,
        active: true,
        samples: [{ t: 0, x: round3(tip.x), y: round3(tip.y), z: round3(tip.z) }],
        endReason: null,
        endTime: 0,
      });

      launches.push({
        projId: pid,
        seat: tank.seat,
        team: tank.team,
        name: tank.name,
        weaponId: weapon.id,
        yawDeg: cmd.yawDeg,
        pitchDeg: cmd.pitchDeg,
        angleDeg: cmd.pitchDeg,
        powerPct: cmd.powerPct,
        x: round3(tip.x),
        y: round3(tip.y),
        z: round3(tip.z),
        tankX: round3(tank.x),
        tankY: round3(tank.y),
        tankZ: round3(tank.z),
        vx: round3(vx),
        vy: round3(vy),
        vz: round3(vz),
      });
    }

    // 3. Step fixed-dt 120 Hz 3D ballistics until all shells & sub-munitions finish
    const events = [];
    let simTime = 0;
    let stepIndex = 0;
    const maxSteps = Math.ceil(MAX_VOLLEY_SIM_SECONDS / SIM_DT);

    while (stepIndex < maxSteps) {
      let anyActive = false;
      for (let i = 0; i < projectiles.length; i++) {
        if (projectiles[i].active) { anyActive = true; break; }
      }
      if (!anyActive) break;

      const t0 = simTime;
      const stepImpacts = [];
      const spawnedSubs = [];
      const allocId = () => nextProjId++;

      for (let i = 0; i < projectiles.length; i++) {
        const p = projectiles[i];
        if (!p.active) continue;
        this._stepProjectile3D(p, t0, stepIndex, stepImpacts, spawnedSubs, events, allocId);
      }

      if (spawnedSubs.length) {
        for (const sub of spawnedSubs) projectiles.push(sub);
      }

      if (stepImpacts.length) {
        stepImpacts.sort((a, b) => (Math.abs(a.t - b.t) > 1e-6 ? a.t - b.t : a.proj.id - b.proj.id));
        this._resolveImpactBatch3D(stepImpacts, events);
      }

      simTime = t0 + SIM_DT;
      stepIndex += 1;
    }

    this._recordShotFeedback3D(launches, events);
    // Rust clock advances once per tank per OWN turn (alternating modes: only the tank that acted; simultaneous:
    // everyone), after its move — so a tank that is warned always gets a full turn to drive out first.
    this._applyRustHazard(events, round4(simTime + 0.05), acting);
    // Canyon storm (end-game pressure): applied after every other damage source, before the win check.
    const pressureReport = this._applyPressure(events, round4(simTime + 0.06));

    const terrainHash = this.terrain.hash();
    const volleyNum = this.volleyIndex;
    const matchEnd = this._advancePhaseAndEvaluate(events);

    const report = {
      volleyIndex: volleyNum,
      turnNumber: this.turnNumber,
      modeId: this.modeId,
      reason,
      wind: this.wind,
      windZ: this.windZ,
      windVec: { ...this.windVec },
      moves: moveReport,
      skippedSeats,
      launches,
      projectiles: projectiles.map((p) => ({
        id: p.id,
        parentId: p.parentId,
        ownerSeat: p.ownerSeat,
        ownerTeam: p.ownerTeam,
        ownerName: p.ownerName,
        weaponId: p.weaponId,
        isSubmunition: p.isSubmunition,
        spawnTime: p.spawnTime,
        endTime: p.endTime,
        endReason: p.endReason,
        samples: p.samples,
      })),
      events,
      duration: round3(simTime),
      terrainHash,
      tanksBefore,
      tanksAfter: this.tanks.map((t) => this._publicTank(t)),
      structuresAfter: this.structures.map((st) => ({ ...st })),
      matchResult: matchEnd,
      nextPhase: this.phase,
      nextWind: this.wind,
      nextWindVec: { ...this.windVec },
      nextActiveSeat: this.activeSeat,
      nextVolleyIndex: this.volleyIndex,
      repairedSeats: this.lastRepairedSeats || [],
      pressure: pressureReport,
    };

    this.history.push({
      volleyIndex: volleyNum,
      turnNumber: report.turnNumber,
      eventsCount: events.length,
      terrainHash,
    });

    return report;
  }

  /**
   * One fixed SIM_DT (120 Hz) step of one active shell: wind + gravity (trapezoid), world bounds, 3D sweep against
   * tanks / structures / heightfield, and the cluster airburst. Shared by the volley resolver above and the real-time
   * Live mode (sim/live_sim.js) so a shell flies and hits identically in both. Impacts are queued in `stepImpacts`
   * (the caller resolves them as one batch), cluster bomblets in `spawnedSubs`; `allocId()` hands out projectile ids.
   * `p.samples` (replay trail) is optional: Live mode passes null and skips sampling.
   */
  _stepProjectile3D(p, t0, stepIndex, stepImpacts, spawnedSubs, events, allocId) {
    const t1 = t0 + SIM_DT;
    {
      {
        const w = p.weapon;
        const x0 = p.x, y0 = p.y, z0 = p.z;
        const vx0 = p.vx, vy0 = p.vy, vz0 = p.vz;

        const vx1 = vx0 + this.wind * w.windScale * SIM_DT;
        const vz1 = vz0 + this.windZ * w.windScale * SIM_DT;
        const vy1 = vy0 - GRAVITY * w.gravityScale * SIM_DT;

        const x1 = x0 + (vx0 + vx1) * 0.5 * SIM_DT;
        const y1 = y0 + (vy0 + vy1) * 0.5 * SIM_DT;
        const z1 = z0 + (vz0 + vz1) * 0.5 * SIM_DT;
        const nextFlight = p.flightTime + SIM_DT;

        if (
          x1 < this.terrain.xMin - WORLD_OUT_MARGIN ||
          x1 > this.terrain.xMax + WORLD_OUT_MARGIN ||
          z1 < this.terrain.zMin - WORLD_OUT_MARGIN ||
          z1 > this.terrain.zMax + WORLD_OUT_MARGIN ||
          y1 < -5.0
        ) {
          p.x = x1; p.y = y1; p.z = z1; p.vx = vx1; p.vy = vy1; p.vz = vz1;
          p.active = false;
          p.endReason = "out_of_bounds";
          p.endTime = round4(t1);
          if (p.samples) p.samples.push({ t: round4(t1), x: round3(x1), y: round3(y1), z: round3(z1) });
          events.push({
            type: "out_of_bounds",
            t: round4(t1),
            projId: p.id,
            seat: p.ownerSeat,
            x: round3(x1),
            y: round3(y1),
            z: round3(z1),
          });
          return;
        }

        const hit = this._sweepSegment3D(p, x0, y0, z0, x1, y1, z1);
        if (hit) {
          const hitTime = t0 + hit.alpha * SIM_DT;
          p.x = hit.x; p.y = hit.y; p.z = hit.z;
          p.vx = lerp(vx0, vx1, hit.alpha);
          p.vy = lerp(vy0, vy1, hit.alpha);
          p.vz = lerp(vz0, vz1, hit.alpha);
          p.flightTime += hit.alpha * SIM_DT;
          p.active = false;
          p.endReason = hit.kind;
          p.endTime = round4(hitTime);
          if (p.samples) p.samples.push({ t: round4(hitTime), x: round3(hit.x), y: round3(hit.y), z: round3(hit.z) });

          stepImpacts.push({
            proj: p,
            t: hitTime,
            x: hit.x,
            y: hit.y,
            z: hit.z,
            kind: hit.kind,
            directTankSeat: hit.tankSeat,
            directStructId: hit.structId || null,
          });
          return;
        }

        p.x = x1; p.y = y1; p.z = z1;
        p.vx = vx1; p.vy = vy1; p.vz = vz1;
        p.flightTime = nextFlight;

        if (p.samples && (stepIndex & 3) === 3) {
          p.samples.push({ t: round4(t1), x: round3(x1), y: round3(y1), z: round3(z1) });
        }

        // Cluster Shell 3D cone airburst
        if (w.split && !p.hasSplit && !p.isSubmunition && p.flightTime >= w.split.minFlightTime) {
          const groundBelow = this.terrain.sampleHeight(x1, z1);
          const nearGroundDescending = vy1 < 0 && (y1 - groundBelow) <= 13.5;
          if (vy1 <= w.split.triggerVy || nearGroundDescending) {
            p.hasSplit = true;
            p.active = false;
            p.endReason = "split";
            p.endTime = round4(t1);
            if (p.samples) p.samples.push({ t: round4(t1), x: round3(x1), y: round3(y1), z: round3(z1) });

            const hLen = Math.hypot(vx1, vz1) || 1;
            const fwdX = vx1 / hLen, fwdZ = vz1 / hLen;
            const sideX = -fwdZ, sideZ = fwdX;

            const subIds = [];
            for (let k = 0; k < w.split.count; k++) {
              const sid = allocId();
              subIds.push(sid);
              const subWeapon = {
                ...w,
                craterRadius: w.split.craterRadius,
                carveDepth: w.split.carveDepth,
                splashRadius: w.split.splashRadius,
                damageMax: w.split.damageMax,
                directBonus: w.split.directBonus,
                split: null,
              };
              const alongSpread = w.split.spreadVx[k] * 0.72;
              const crossSpread = ((k % 2 === 0 ? 1 : -1) * Math.ceil(k * 0.5)) * 2.1;
              spawnedSubs.push({
                id: sid,
                parentId: p.id,
                ownerSeat: p.ownerSeat,
                ownerTeam: p.ownerTeam,
                ownerName: p.ownerName,
                weaponId: p.weaponId,
                weapon: subWeapon,
                dmgBoost: p.dmgBoost || 1.0,
                splashMult: p.splashMult || 1.0,
                isSubmunition: true,
                x: x1,
                y: y1,
                z: z1,
                vx: vx1 + fwdX * alongSpread + sideX * crossSpread,
                vy: vy1 + w.split.boostVy[k],
                vz: vz1 + fwdZ * alongSpread + sideZ * crossSpread,
                spawnTime: round4(t1),
                flightTime: 0,
                hasSplit: true,
                active: true,
                samples: p.samples ? [{ t: round4(t1), x: round3(x1), y: round3(y1), z: round3(z1) }] : null,
                endReason: null,
                endTime: 0,
              });
            }
            events.push({
              type: "split",
              t: round4(t1),
              projId: p.id,
              seat: p.ownerSeat,
              x: round3(x1),
              y: round3(y1),
              z: round3(z1),
              subIds,
            });
          }
        }
      }
    }
  }

  _resolveSimultaneousMovement3D(committed) {
    const cmdMap = new Map();
    for (const c of committed) cmdMap.set(c.seat, c);

    const tracks = this.tanks.map((t) => {
      const cmd = t.alive ? cmdMap.get(t.seat) : null;
      return {
        seat: t.seat,
        startX: t.x,
        startY: t.y,
        startZ: t.z,
        desiredDx: cmd ? cmd.moveDeltaX : 0,
        desiredDz: cmd ? cmd.moveDeltaZ : 0,
        endHullYaw: cmd && cmd.hullYaw != null ? cmd.hullYaw : t.hullYaw,
        waypoints: withFinalWaypoint(t, cmd),
        curX: t.x,
        curZ: t.z,
        curYaw: t.hullYaw,
        bumped: false,
        keyframes: [{
          frac: 0,
          x: round3(t.x),
          y: round3(t.y),
          z: round3(t.z),
          hullYaw: round3(t.hullYaw),
          normal: t.normal,
        }],
      };
    });

    const STEPS = 28;
    const xBoundMin = this.terrain.xMin + 5.0;
    const xBoundMax = this.terrain.xMax - 5.0;
    const zBoundMin = this.terrain.zMin + 5.0;
    const zBoundMax = this.terrain.zMax - 5.0;

    for (let s = 1; s <= STEPS; s++) {
      const u = s / STEPS;
      const wants = tracks.map((tr) => {
        const tank = this.tanks[tr.seat];
        const moving = Math.hypot(tr.desiredDx, tr.desiredDz) > 0.02 || !!tr.waypoints;
        if (!tank.alive || !moving) {
          return { x: tr.curX, z: tr.curZ, yaw: tr.curYaw, moving: false };
        }

        let targetX, targetZ, yaw;
        if (tr.waypoints) {
          const wf = u * (tr.waypoints.length - 1);
          const i0 = Math.min(tr.waypoints.length - 2, Math.floor(wf));
          const wt = wf - i0;
          const a = tr.waypoints[i0];
          const b = tr.waypoints[i0 + 1];
          targetX = lerp(a.x, b.x, wt);
          targetZ = lerp(a.z, b.z, wt);
          yaw = a.hullYaw + shortestAngleRad(a.hullYaw, b.hullYaw) * wt;
        } else {
          targetX = tr.startX + tr.desiredDx * u;
          targetZ = tr.startZ + tr.desiredDz * u;
          yaw = Math.hypot(tr.desiredDx, tr.desiredDz) > 0.25 ? Math.atan2(tr.desiredDz, tr.desiredDx) : tr.endHullYaw;
        }

        const maxClimb = MAX_CLIMB_SLOPE + (tank.climbBonus || 0);
        let candX = clamp(targetX, xBoundMin, xBoundMax);
        let candZ = clamp(targetZ, zBoundMin, zBoundMax);
        const stepDist = Math.hypot(candX - tr.curX, candZ - tr.curZ);
        if (stepDist > 1e-4) {
          // Shared drive rules (runtime/sim/drive.js) — identical to the live WASD preview in main.js.
          // Structures only block steps that do not move the tank out of them (tank-vs-tank separation is
          // resolved by the bumper pass below).
          const obstacles = this._structureObstacles(tank.scale);
          const step = pickDriveStep(
            this.terrain,
            tr.curX,
            tr.curZ,
            (candX - tr.curX) / stepDist,
            (candZ - tr.curZ) / stepDist,
            stepDist,
            maxClimb,
            obstacles,
            (x, z) => ({ x: clamp(x, xBoundMin, xBoundMax), z: clamp(z, zBoundMin, zBoundMax) })
          );
          if (!step) {
            return { x: tr.curX, z: tr.curZ, yaw, moving: false };
          }
          candX = step.x;
          candZ = step.z;
        }
        return { x: candX, z: candZ, yaw, moving: true };
      });

      // 2D circle bumper-to-bumper separation across all alive tanks!
      const aliveSeats = tracks.filter((tr) => this.tanks[tr.seat].alive).map((tr) => tr.seat);
      for (let pass = 0; pass < 3; pass++) {
        for (let i = 0; i < aliveSeats.length; i++) {
          for (let j = i + 1; j < aliveSeats.length; j++) {
            const sA = aliveSeats[i], sB = aliveSeats[j];
            const A = wants[sA], B = wants[sB];
            let dx = B.x - A.x;
            let dz = B.z - A.z;
            let dist = Math.hypot(dx, dz);
            if (dist < MIN_TANK_SEP) {
              tracks[sA].bumped = true;
              tracks[sB].bumped = true;
              if (dist < 1e-4) { dx = 1; dz = 0; dist = 1; }
              const nx = dx / dist, nz = dz / dist;
              const overlap = MIN_TANK_SEP - dist;
              if (A.moving && B.moving) {
                A.x = clamp(A.x - nx * overlap * 0.5, xBoundMin, xBoundMax);
                A.z = clamp(A.z - nz * overlap * 0.5, zBoundMin, zBoundMax);
                B.x = clamp(B.x + nx * overlap * 0.5, xBoundMin, xBoundMax);
                B.z = clamp(B.z + nz * overlap * 0.5, zBoundMin, zBoundMax);
              } else if (A.moving) {
                A.x = clamp(B.x - nx * MIN_TANK_SEP, xBoundMin, xBoundMax);
                A.z = clamp(B.z - nz * MIN_TANK_SEP, zBoundMin, zBoundMax);
              } else if (B.moving) {
                B.x = clamp(A.x + nx * MIN_TANK_SEP, xBoundMin, xBoundMax);
                B.z = clamp(A.z + nz * MIN_TANK_SEP, zBoundMin, zBoundMax);
              }
            }
          }
        }
      }

      for (const seat of aliveSeats) {
        tracks[seat].curX = wants[seat].x;
        tracks[seat].curZ = wants[seat].z;
        tracks[seat].curYaw = wants[seat].yaw;
      }

      if (s % 4 === 0 || s === STEPS) {
        const frac = round3(u);
        for (const tr of tracks) {
          const tank = this.tanks[tr.seat];
          if (!tank.alive) continue;
          const sup = this.terrain.sampleTankSupport(tr.curX, tr.curZ, tr.curYaw, tank.chassis, tank.scale);
          tr.keyframes.push({
            frac,
            x: round3(tr.curX),
            y: round3(sup.y),
            z: round3(tr.curZ),
            hullYaw: round3(tr.curYaw),
            normal: sup.normal,
          });
        }
      }
    }

    for (const tr of tracks) {
      const tank = this.tanks[tr.seat];
      if (!tank.alive) continue;
      const finalYaw = tr.endHullYaw != null ? tr.endHullYaw : tr.curYaw;
      this._groundTank(tank, tr.curX, tr.curZ, finalYaw);
      tr.endX = round3(tank.x);
      tr.endY = round3(tank.y);
      tr.endZ = round3(tank.z);
      tr.movedDist = round3(Math.hypot(tr.endX - tr.startX, tr.endZ - tr.startZ));
    }

    return tracks
      .filter((tr) => Math.hypot(tr.desiredDx, tr.desiredDz) > 0.05 || tr.movedDist > 0.05)
      .map((tr) => ({
        seat: tr.seat,
        startX: round3(tr.startX),
        startZ: round3(tr.startZ),
        endX: tr.endX,
        endY: tr.endY,
        endZ: tr.endZ,
        bumped: tr.bumped,
        keyframes: tr.keyframes,
      }));
  }

  _sweepSegment3D(proj, x0, y0, z0, x1, y1, z1) {
    let bestAlpha = 2.0;
    let bestKind = null;
    let bestTankSeat = null;
    let bestStructId = null;

    // 1. 3D Tank Ellipsoid intersection
    for (let s = 0; s < this.tanks.length; s++) {
      const t = this.tanks[s];
      if (!t.alive) continue;
      if (s === proj.ownerSeat && !proj.isSubmunition && proj.flightTime < 0.09) continue;

      const cx = t.x;
      const cy = t.y + TANK_CENTER_Y_OFFSET;
      const cz = t.z || 0;

      const ax = (x0 - cx) / TANK_HIT_RX;
      const ay = (y0 - cy) / TANK_HIT_RY;
      const az = (z0 - cz) / TANK_HIT_RZ;
      const bx = (x1 - cx) / TANK_HIT_RX;
      const by = (y1 - cy) / TANK_HIT_RY;
      const bz = (z1 - cz) / TANK_HIT_RZ;

      const dx = bx - ax, dy = by - ay, dz = bz - az;
      const A = dx * dx + dy * dy + dz * dz;
      const B = 2 * (ax * dx + ay * dy + az * dz);
      const C = ax * ax + ay * ay + az * az - 1.0;

      if (C <= 0) {
        bestAlpha = 0;
        bestKind = "tank";
        bestTankSeat = s;
        bestStructId = null;
        break;
      }
      if (A > 1e-8) {
        const disc = B * B - 4 * A * C;
        if (disc >= 0) {
          const root = (-B - Math.sqrt(disc)) / (2 * A);
          if (root >= 0 && root <= 1 && root < bestAlpha) {
            bestAlpha = root;
            bestKind = "tank";
            bestTankSeat = s;
            bestStructId = null;
          }
        }
      }
    }

    // 1b. Destructible 3D Structure Ellipsoid intersection (Fuel Depots, Bunkers, Watchtowers)
    if (this.structures.length > 0 && bestAlpha > 0) {
      for (let k = 0; k < this.structures.length; k++) {
        const st = this.structures[k];
        if (st.hp <= 0) continue;
        const cx = st.x;
        const cy = st.y + st.height * 0.5;
        const cz = st.z;
        const rx = st.radius || 2.35;
        const ry = Math.max(1.2, (st.height || 2.5) * 0.55);
        const rz = st.radius || 2.35;

        const ax = (x0 - cx) / rx;
        const ay = (y0 - cy) / ry;
        const az = (z0 - cz) / rz;
        const bx = (x1 - cx) / rx;
        const by = (y1 - cy) / ry;
        const bz = (z1 - cz) / rz;

        const dx = bx - ax, dy = by - ay, dz = bz - az;
        const A = dx * dx + dy * dy + dz * dz;
        const B = 2 * (ax * dx + ay * dy + az * dz);
        const C = ax * ax + ay * ay + az * az - 1.0;

        if (C <= 0) {
          bestAlpha = 0;
          bestKind = "structure";
          bestTankSeat = null;
          bestStructId = st.id;
          break;
        }
        if (A > 1e-8) {
          const disc = B * B - 4 * A * C;
          if (disc >= 0) {
            const root = (-B - Math.sqrt(disc)) / (2 * A);
            if (root >= 0 && root <= 1 && root < bestAlpha) {
              bestAlpha = root;
              bestKind = "structure";
              bestTankSeat = null;
              bestStructId = st.id;
            }
          }
        }
      }
    }

    // 2. 2D `(X, Z)` Terrain heightfield crossing + bisection
    const SUB = 4;
    let prevA = 0;
    const diff0 = y0 - this.terrain.sampleHeight(x0, z0);
    if (diff0 <= 0 && proj.flightTime > 0.03) {
      if (0 < bestAlpha) {
        bestAlpha = 0;
        bestKind = "terrain";
        bestTankSeat = null;
        bestStructId = null;
      }
    } else {
      for (let k = 1; k <= SUB; k++) {
        const a = k / SUB;
        if (a > bestAlpha) break;
        const sx = lerp(x0, x1, a);
        const sy = lerp(y0, y1, a);
        const sz = lerp(z0, z1, a);
        if (sy - this.terrain.sampleHeight(sx, sz) <= 0) {
          let lo = prevA, hi = a;
          for (let it = 0; it < 8; it++) {
            const mid = (lo + hi) * 0.5;
            const mx = lerp(x0, x1, mid);
            const my = lerp(y0, y1, mid);
            const mz = lerp(z0, z1, mid);
            if (my - this.terrain.sampleHeight(mx, mz) <= 0) hi = mid;
            else lo = mid;
          }
          if (hi < bestAlpha) {
            bestAlpha = hi;
            bestKind = "terrain";
            bestTankSeat = null;
            bestStructId = null;
          }
          break;
        }
        prevA = a;
      }
    }

    if (bestKind === null) return null;
    const cl = clamp(bestAlpha, 0, 1);
    return {
      alpha: cl,
      x: lerp(x0, x1, cl),
      y: lerp(y0, y1, cl),
      z: lerp(z0, z1, cl),
      kind: bestKind,
      tankSeat: bestTankSeat,
      structId: bestStructId,
    };
  }

  _resolveImpactBatch3D(impacts, events) {
    let idx = 0;
    const xBoundMin = this.terrain.xMin + 4.5;
    const xBoundMax = this.terrain.xMax - 4.5;
    const zBoundMin = this.terrain.zMin + 4.5;
    const zBoundMax = this.terrain.zMax - 4.5;

    while (idx < impacts.length) {
      let end = idx + 1;
      while (end < impacts.length && Math.abs(impacts[end].t - impacts[idx].t) <= 1e-6) {
        end++;
      }
      const workQueue = impacts.slice(idx, end);
      const pendingKills = [];

      for (let wi = 0; wi < workQueue.length; wi++) {
        const imp = workQueue[wi];
        const p = imp.proj;
        const w = p.weapon;
        const shooter = this.tanks[p.ownerSeat];
        const shooterWasDestroyed = shooter ? !shooter.alive : false;

        const qx = round3(imp.x);
        const qy = round3(imp.y);
        const qz = round3(imp.z);
        const crater = this.terrain.carveCrater(qx, qy, qz, w.craterRadius, w.carveDepth);
        const effSplashRadius = w.splashRadius * (p.splashMult || 1.0);

        if (w.firePool) {
          this.fireZones.push({ x: qx, y: round3(crater.bottomY), z: qz, radius: 8.2, turnsLeft: 2 });
        }

        // Check if blast hits any 3D Supply Crate!
        if (shooter && this.crates.length) {
          for (let ci = this.crates.length - 1; ci >= 0; ci--) {
            const cr = this.crates[ci];
            if (Math.hypot(qx - cr.x, qz - cr.z) <= effSplashRadius + 2.2) {
              this.crates.splice(ci, 1);
              const pickup = this._applyCrateReward(shooter, cr);
              events.push({ type: "crate_pickup", t: round4(imp.t), ...pickup });
            }
          }
        }

        // Check if blast hits any Destructible 3D Structure!
        if (this.structures.length) {
          for (const st of this.structures) {
            if (st.hp <= 0) continue;
            const stDist = Math.hypot(qx - st.x, qz - st.z);
            const isStDirect = imp.directStructId === st.id || stDist <= (st.radius || 2.35) + 0.8;
            if (isStDirect || stDist <= effSplashRadius + (st.radius || 2.35)) {
              const stDmg = isStDirect ? Math.round((w.damageMax || 32) + 18) : Math.max(12, Math.round((w.damageMax || 32) * 0.78));
              st.hp = Math.max(0, st.hp - stDmg);
              st.y = round2(this.terrain.sampleHeight(st.x, st.z));
              if (st.hp <= 0) {
                if (shooter) shooter.depotsDestroyed = (shooter.depotsDestroyed || 0) + 1;
                events.push({
                  type: "structure_destroyed",
                  t: round4(imp.t),
                  structId: st.id,
                  kind: st.kind,
                  x: st.x,
                  y: st.y,
                  z: st.z,
                  attackerSeat: p.ownerSeat,
                });
                if (st.kind === "fuel_depot" && workQueue.length < 18) {
                  // Fuel Depot Chain-Reaction Explosion!
                  workQueue.push({
                    proj: {
                      id: 9000 + st.id,
                      ownerSeat: p.ownerSeat,
                      ownerTeam: p.ownerTeam,
                      ownerName: p.ownerName,
                      weaponId: "napalm",
                      weapon: {
                        id: "fuel_explosion",
                        craterRadius: 6.4,
                        carveDepth: 3.0,
                        splashRadius: 9.8,
                        damageMax: 42,
                        directBonus: 12,
                        selfDamageScale: 0.75,
                        shakePower: 1.55,
                        firePool: true,
                      },
                      dmgBoost: 1.0,
                      splashMult: 1.0,
                      isSubmunition: true,
                      vx: 0,
                      vy: -8,
                      vz: 0,
                    },
                    t: imp.t + 0.04,
                    x: st.x,
                    y: st.y + 1.0,
                    z: st.z,
                    kind: "chain_explosion",
                    directTankSeat: null,
                    directStructId: null,
                    isDepotChain: true,
                  });
                }
              }
            }
          }
        }

        const hits = [];
        const nearMisses = [];
        const prePushMap = new Map();

        for (const target of this.tanks) {
          if (!target.alive) continue;
          const tcx = target.x;
          const tcy = target.y + TANK_CENTER_Y_OFFSET;
          const tcz = target.z || 0;
          const dist = Math.hypot(imp.x - tcx, imp.y - tcy, imp.z - tcz);
          const directRad = target.isBoss ? 3.35 : 2.45;
          const isDirect = imp.directTankSeat === target.seat || dist <= directRad;
          const effDist = Math.max(0, dist - 1.45);

          if (isDirect || effDist <= effSplashRadius) {
            const isSelf = target.seat === p.ownerSeat;
            const isTeammate = !isSelf && this.mode.teams && target.team === p.ownerTeam;

            if (isTeammate && !this.friendlyFire) {
              nearMisses.push({
                seat: target.seat,
                name: target.name,
                friendlyShielded: true,
                dist: round2(dist),
              });
              continue;
            }

            const falloff = isDirect ? 1.0 : clamp(1.0 - effDist / effSplashRadius, 0.15, 1.0);
            let rawDmg = (w.damageMax * Math.pow(falloff, 0.85) + (isDirect ? w.directBonus : 0)) * (p.dmgBoost || 1.0);
            if (isSelf) rawDmg *= w.selfDamageScale || 0.8;
            if (!isDirect && target.dmgResist > 0) rawDmg *= 1.0 - target.dmgResist;
            if (target.shieldActive) rawDmg *= 0.45;

            // Directional Front / Side / Rear Armor Zone Calculation!
            let armorZone = "side";
            if (this.advancedCombat && !isSelf) {
              let incX = tcx - imp.x;
              let incZ = tcz - imp.z;
              if (isDirect && Math.hypot(p.vx || 0, p.vz || 0) > 0.5) {
                incX = p.vx;
                incZ = p.vz;
              }
              const incLen = Math.hypot(incX, incZ);
              if (incLen > 1e-4) {
                const nx = incX / incLen;
                const nz = incZ / incLen;
                const fwdX = Math.cos(target.hullYaw || 0);
                const fwdZ = Math.sin(target.hullYaw || 0);
                const dot = nx * fwdX + nz * fwdZ;
                if (dot < -0.5) {
                  armorZone = "front";
                  rawDmg *= 0.82; // Sloped Front Glacis Glance (-18% DMG)!
                } else if (dot > 0.42) {
                  armorZone = "rear";
                  rawDmg *= 1.40 + (shooter?.rearCritBonus || 0); // Rear Engine Deck Critical!
                }
              }
            }

            const dmg = Math.max(1, Math.round(rawDmg));
            const hpBefore = target.hp;
            const actualHpLost = Math.min(hpBefore, dmg);
            target.hp = Math.max(0, target.hp - dmg);

            const isOpponent = !isSelf && (!this.mode.teams || target.team !== p.ownerTeam);
            let vampHeal = 0;
            if (isOpponent && shooter) {
              shooter.damageDealt += actualHpLost;
              shooter.shotsHit += 1;
              if (isDirect) shooter.directHits = (shooter.directHits || 0) + 1;
              if (this.advancedCombat && isDirect && shooter.alive && (shooter.vampiricPct || 0) > 0 && actualHpLost > 0) {
                vampHeal = Math.max(2, Math.min(shooter.maxHp - shooter.hp, Math.round(actualHpLost * shooter.vampiricPct)));
                shooter.hp = Math.min(shooter.maxHp, shooter.hp + vampHeal);
              }
            }

            // Concussion Knockback Impulse!
            let knockbackMeters = 0;
            if (this.advancedCombat && target.hp > 0) {
              let pushX = tcx - imp.x;
              let pushZ = tcz - imp.z;
              if (Math.hypot(pushX, pushZ) < 0.25 && Math.hypot(p.vx || 0, p.vz || 0) > 0.5) {
                pushX = p.vx;
                pushZ = p.vz;
              }
              const pushLen = Math.hypot(pushX, pushZ);
              if (pushLen > 1e-4) {
                const kbScale = target.isBoss ? 0.55 : 1.0;
                const rawKb = (w.shakePower || 1.0) * falloff * 4.8 * (shooter?.knockbackMult || 1.0) * this.globalKnockbackMult * kbScale;
                const kbDist = clamp(rawKb, 0, 16.5);
                if (kbDist >= 0.35) {
                  prePushMap.set(target.seat, { x: target.x, y: target.y, z: target.z || 0 });
                  const ux = pushX / pushLen;
                  const uz = pushZ / pushLen;
                  const marchSteps = Math.max(1, Math.ceil(kbDist / 0.75));
                  const stepLen = kbDist / marchSteps;
                  let curKbX = target.x;
                  let curKbZ = target.z || 0;
                  for (let ms = 0; ms < marchSteps; ms++) {
                    const nx = clamp(curKbX + ux * stepLen, xBoundMin, xBoundMax);
                    const nz = clamp(curKbZ + uz * stepLen, zBoundMin, zBoundMax);
                    const blockedByTank = this.tanks.some(
                      (other) => other.seat !== target.seat && other.alive && Math.hypot(other.x - nx, (other.z || 0) - nz) < MIN_TANK_SEP * 0.85
                    );
                    if (blockedByTank || this.isTankBlockedByStructure(nx, nz, target.scale)) break;
                    const yNow = this.terrain.sampleHeight(curKbX, curKbZ);
                    const yNext = this.terrain.sampleHeight(nx, nz);
                    if ((yNext - yNow) / Math.max(0.1, stepLen) > 1.35) break;
                    curKbX = nx;
                    curKbZ = nz;
                  }
                  knockbackMeters = round2(Math.hypot(curKbX - target.x, curKbZ - (target.z || 0)));
                  if (knockbackMeters > 0.02) {
                    this._groundTank(target, curKbX, curKbZ, target.hullYaw);
                  }
                }
              }
            }

            const lethal = target.hp <= 0 && hpBefore > 0;
            if (lethal) {
              pendingKills.push({ target, killerSeat: p.ownerSeat, isOpponent, posthumous: shooterWasDestroyed });
            }

            hits.push({
              seat: target.seat,
              name: target.name,
              team: target.team,
              dmg,
              hpAfter: target.hp,
              isDirect,
              isSelf,
              lethal,
              posthumous: shooterWasDestroyed,
              dist: round2(dist),
              armorZone,
              vampHeal,
              knockbackMeters,
            });
          } else if (effDist <= w.splashRadius + 5.2) {
            nearMisses.push({
              seat: target.seat,
              name: target.name,
              dist: round2(effDist),
              side: imp.x < target.x ? "left" : "right",
            });
          }
        }

        const slides = this._settleAndSlideTanks3D(imp.t, prePushMap);

        // v12 FALL DAMAGE — dropped into a freshly dug pit / ground collapsed / knocked off a ledge. Scaled by the
        // real height lost on the deformed heightfield (hazards.js FALL); credited to the shell that caused it.
        if (this.terrainHazards) {
          for (const sl of slides) {
            const tank = this.tanks[sl.seat];
            if (!tank || !tank.alive || tank.hp <= 0) continue;
            const fallDmg = fallDamageFor(sl.fallMeters || 0, sl.slidMeters || 0, tank.armorTier || 1);
            if (fallDmg <= 0) continue;
            const hpBefore = tank.hp;
            const lost = Math.min(hpBefore, fallDmg);
            tank.hp = Math.max(0, tank.hp - fallDmg);
            tank.fallDamageTaken = (tank.fallDamageTaken || 0) + lost;
            sl.fallDmg = fallDmg;
            const isSelf = tank.seat === p.ownerSeat;
            const isOpponent = !isSelf && (!this.mode.teams || tank.team !== p.ownerTeam);
            if (isOpponent && shooter) {
              shooter.damageDealt += lost;
              shooter.fallDamageDealt = (shooter.fallDamageDealt || 0) + lost;
            }
            events.push({
              type: "hazard_damage",
              kind: "fall",
              t: round4(imp.t + 0.42),
              seat: tank.seat,
              name: tank.name,
              attackerSeat: p.ownerSeat,
              dmg: fallDmg,
              fallMeters: sl.fallMeters,
              effectiveFallMeters: round2(Math.max(0, (sl.fallMeters || 0) - 0.75 * (sl.slidMeters || 0))),
              hpAfter: tank.hp,
              x: round3(tank.x),
              y: round3(tank.y),
              z: round3(tank.z || 0),
            });
            if (tank.hp <= 0 && hpBefore > 0) {
              pendingKills.push({ target: tank, killerSeat: p.ownerSeat, isOpponent, posthumous: shooterWasDestroyed, cause: "fall" });
            }
          }
        }

        // Environmental Magma Hazard in Basalt Caldera! (Live mode sets impactLava=false and burns per second instead.)
        if (this.advancedCombat && this.impactLava !== false && this.arenaId === "basalt_caldera" && this.terrain.arena.waterY != null) {
          const lavaY = this.terrain.arena.waterY + 0.38;
          for (const tank of this.tanks) {
            if (!tank.alive) continue;
            if (tank.y <= lavaY) {
              const lavaDmg = 20;
              const hpBefore = tank.hp;
              tank.hp = Math.max(0, tank.hp - lavaDmg);
              const isOpponent = tank.seat !== p.ownerSeat && (!this.mode.teams || tank.team !== p.ownerTeam);
              if (isOpponent && shooter) {
                shooter.damageDealt += Math.min(hpBefore, lavaDmg);
              }
              events.push({
                type: "hazard_damage",
                kind: "lava",
                t: round4(imp.t),
                seat: tank.seat,
                name: tank.name,
                dmg: lavaDmg,
                hpAfter: tank.hp,
                x: round3(tank.x),
                y: round3(tank.y),
                z: round3(tank.z || 0),
              });
              if (tank.hp <= 0 && hpBefore > 0) {
                pendingKills.push({ target: tank, killerSeat: p.ownerSeat, isOpponent, posthumous: shooterWasDestroyed, lavaKill: true, cause: "lava" });
              }
            }
          }
        }

        const impactType = imp.isDepotChain
          ? "depot_explosion"
          : hits.some((h) => h.isDirect)
          ? "direct_hit"
          : hits.length > 0
          ? "splash_hit"
          : nearMisses.length > 0
          ? "near_miss"
          : "terrain_break";

        events.push({
          type: "impact",
          impactType,
          t: round4(imp.t),
          projId: p.id,
          seat: p.ownerSeat,
          attackerName: p.ownerName,
          team: p.ownerTeam,
          weaponId: p.weaponId,
          isSubmunition: p.isSubmunition,
          isDepotChain: !!imp.isDepotChain,
          posthumous: shooterWasDestroyed,
          x: qx,
          y: qy,
          z: qz,
          crater: {
            radius: crater.radius,
            carveDepth: w.carveDepth,
            removedArea: crater.removedArea,
            bottomY: round3(crater.bottomY),
          },
          hits,
          nearMisses,
          slides,
        });
      }

      for (const pk of pendingKills) {
        if (pk.target.alive && pk.target.hp <= 0) {
          pk.target.alive = false;
          pk.target.hullBreachesSuffered += 1;
          if (pk.isOpponent && this.tanks[pk.killerSeat]) {
            this.tanks[pk.killerSeat].kills += 1;
          }
          events.push({
            type: "destroyed",
            t: round4(workQueue[0].t),
            seat: pk.target.seat,
            name: pk.target.name,
            killerSeat: pk.killerSeat,
            posthumous: pk.posthumous,
            lavaKill: !!pk.lavaKill,
            cause: pk.cause || "shell",
            ffaRepairNextVolley: !!this.mode.keepAllOnField,
          });
        }
      }

      idx = end;
    }
  }

  /**
   * v12 RUST — every resolved volley advances the hazard clock by RUST.secondsPerVolley for every tank. Tanks whose
   * hull sits in the oasis water accumulate exposure (warning during the grace period, then escalating damage);
   * out of the water the exposure decays. Pure function of positions → identical on every client and the worker.
   */
  _applyRustHazard(events, atTime, seats = null) {
    if (!this.terrainHazards) return;
    const arena = this.terrain.arena;
    if (!arena || arena.hazardWater !== "water") return;
    const dt = RUST.secondsPerVolley;
    const only = seats ? new Set(seats) : null;
    for (const tank of this.tanks) {
      if (!tank.alive) continue;
      if (only && !only.has(tank.seat)) continue;
      const inWater = isTankInRustWater(arena, tank.y);
      const prevExposure = tank.rustExposure || 0;
      const r = stepRust({ exposure: prevExposure, carry: tank.rustCarry || 0 }, inWater, dt);
      tank.rustExposure = round3(r.exposure);
      tank.rustCarry = round4(r.carry);
      if (inWater && r.warning) {
        events.push({
          type: "rust_warning",
          t: atTime,
          seat: tank.seat,
          name: tank.name,
          exposure: tank.rustExposure,
          graceLeft: round2(Math.max(0, RUST.graceSeconds - r.exposure)),
          rust: round3(rustMeter(r.exposure)),
          x: round3(tank.x),
          y: round3(tank.y),
          z: round3(tank.z || 0),
        });
      }
      if (r.dmg > 0) {
        const hpBefore = tank.hp;
        tank.hp = Math.max(0, tank.hp - r.dmg);
        tank.rustDamageTaken = (tank.rustDamageTaken || 0) + Math.min(hpBefore, r.dmg);
        events.push({
          type: "hazard_damage",
          kind: "rust",
          t: atTime,
          seat: tank.seat,
          name: tank.name,
          dmg: r.dmg,
          hpAfter: tank.hp,
          rust: round3(rustMeter(r.exposure)),
          x: round3(tank.x),
          y: round3(tank.y),
          z: round3(tank.z || 0),
        });
        if (tank.hp <= 0 && hpBefore > 0) {
          tank.alive = false;
          tank.hullBreachesSuffered += 1;
          events.push({
            type: "destroyed",
            t: atTime,
            seat: tank.seat,
            name: tank.name,
            killerSeat: null,
            posthumous: false,
            lavaKill: false,
            cause: "rust",
            ffaRepairNextVolley: !!this.mode.keepAllOnField,
          });
        }
      }
    }
  }

  _settleAndSlideTanks3D(atTime, prePushMap = null) {
    const slides = [];
    const xBoundMin = this.terrain.xMin + 4.5;
    const xBoundMax = this.terrain.xMax - 4.5;
    const zBoundMin = this.terrain.zMin + 4.5;
    const zBoundMax = this.terrain.zMax - 4.5;

    for (const tank of this.tanks) {
      const pre = prePushMap ? prePushMap.get(tank.seat) : null;
      const startX = pre ? pre.x : tank.x;
      const startY = pre ? pre.y : tank.y;
      const startZ = pre ? pre.z : (tank.z || 0);
      let curX = tank.x, curZ = tank.z || 0;
      let curSup = this.terrain.sampleTankSupport(curX, curZ, tank.hullYaw || 0, tank.chassis, tank.scale);
      let curY = curSup.y;
      const path = [{ x: round3(startX), y: round3(startY), z: round3(startZ) }];
      if (pre) {
        path.push({ x: round3(curX), y: round3(curY), z: round3(curZ) });
      }

      let slid = 0;
      const STEP = 0.35;
      while (slid < MAX_SLIDE_DIST) {
        const grad = this.terrain.sampleGradient(curX, curZ, 0.9);
        const threshold = slid === 0 ? SLIDE_START_SLOPE : SLIDE_STOP_SLOPE;
        if (grad.mag <= threshold) break;

        // Steepest downhill vector is `(-gx, -gz)`
        const dx = (-grad.gx / grad.mag) * STEP;
        const dz = (-grad.gz / grad.mag) * STEP;
        const nextX = clamp(curX + dx, xBoundMin, xBoundMax);
        const nextZ = clamp(curZ + dz, zBoundMin, zBoundMax);
        if (Math.hypot(nextX - curX, nextZ - curZ) < 1e-4) break;

        const blocked =
          this.isTankBlockedByStructure(nextX, nextZ, tank.scale) ||
          this.tanks.some(
            (other) =>
              other.seat !== tank.seat &&
              other.alive &&
              Math.hypot(other.x - nextX, (other.z || 0) - nextZ) < MIN_TANK_SEP * 0.88
          );
        if (blocked) break;

        curX = nextX;
        curZ = nextZ;
        curSup = this.terrain.sampleTankSupport(curX, curZ, tank.hullYaw || 0, tank.chassis, tank.scale);
        curY = curSup.y;
        slid += STEP;
        if (Math.round(slid / STEP) % 2 === 0) {
          path.push({ x: round3(curX), y: round3(curY), z: round3(curZ) });
        }
      }

      // ALWAYS re-ground every tank onto the deformed terrain (even for tiny <4cm rim lifts/slumps!)
      this._groundTank(tank, curX, curZ, tank.hullYaw || 0);
      curY = tank.y;

      const dropY = Math.abs(curY - startY);
      const moveHZ = Math.hypot(curX - startX, curZ - startZ);
      if (dropY > 0.025 || moveHZ > 0.03) {
        path.push({ x: round3(curX), y: round3(curY), z: round3(curZ) });
        slides.push({
          seat: tank.seat,
          t: round4(atTime),
          fromX: round3(startX),
          fromY: round3(startY),
          fromZ: round3(startZ),
          toX: round3(curX),
          toY: round3(curY),
          toZ: round3(curZ),
          normal: tank.normal,
          slidMeters: round2(moveHZ),
          droppedMeters: round2(dropY),
          fallMeters: round2(Math.max(0, startY - curY)),
          path,
        });
      }
    }
    return slides;
  }

  _recordShotFeedback3D(launches, events) {
    const impactsBySeat = new Map();
    for (const ev of events) {
      if (ev.type !== "impact") continue;
      if (!impactsBySeat.has(ev.seat)) impactsBySeat.set(ev.seat, []);
      impactsBySeat.get(ev.seat).push(ev);
    }

    for (const launch of launches) {
      const shooter = this.tanks[launch.seat];
      if (!shooter) continue;
      const imps = impactsBySeat.get(launch.seat) || [];
      const enemies = this.tanks.filter(
        (t) => t.seat !== shooter.seat && (!this.mode.teams || t.team !== shooter.team)
      );
      if (!imps.length || !enemies.length) {
        shooter.lastShotOutcome = { status: "out_of_bounds", rangeError: 0, lateralError: 0 };
        continue;
      }

      let avgX = 0, avgY = 0, avgZ = 0, totalDmg = 0;
      for (const imp of imps) {
        avgX += imp.x;
        avgY += imp.y;
        avgZ += imp.z || 0;
        for (const h of imp.hits) {
          if (h.seat !== shooter.seat) totalDmg += h.dmg;
        }
      }
      avgX /= imps.length;
      avgY /= imps.length;
      avgZ /= imps.length;

      let nearest = enemies[0];
      let bestD = Infinity;
      for (const e of enemies) {
        const d = Math.hypot(avgX - e.x, avgZ - (e.z || 0));
        if (d < bestD) { bestD = d; nearest = e; }
      }

      const toTargetX = nearest.x - launch.tankX;
      const toTargetZ = (nearest.z || 0) - launch.tankZ;
      const targetRange = Math.hypot(toTargetX, toTargetZ) || 1;
      const dirX = toTargetX / targetRange;
      const dirZ = toTargetZ / targetRange;

      const impVecX = avgX - launch.tankX;
      const impVecZ = avgZ - launch.tankZ;
      const alongRange = impVecX * dirX + impVecZ * dirZ;
      const rangeError = alongRange - targetRange; // < 0 = SHORT, > 0 = LONG
      const lateralError = impVecX * (-dirZ) + impVecZ * dirX; // signed cross-range meters

      shooter.lastShotOutcome = {
        status: totalDmg > 0 ? "hit" : Math.hypot(rangeError, lateralError) <= 9 ? "near_miss" : "miss",
        impactX: round2(avgX),
        impactY: round2(avgY),
        impactZ: round2(avgZ),
        targetSeat: nearest.seat,
        targetX: round2(nearest.x),
        targetZ: round2(nearest.z || 0),
        rangeError: round2(rangeError),
        lateralError: round2(lateralError),
        damage: totalDmg,
        yawDeg: launch.yawDeg,
        pitchDeg: launch.pitchDeg,
        powerPct: launch.powerPct,
      };
    }
  }

  _advancePhaseAndEvaluate(events) {
    // A match the storm decided has no "winning shot" unless a shell itself was lethal (no misleading replay).
    const stormDecided = events.some((e) => e.type === "destroyed" && e.cause === "pressure");
    const shellLethal = events.some((e) => e.type === "impact" && e.hits && e.hits.some((h) => h.lethal && !h.isSelf));
    const winningShot = stormDecided && !shellLethal ? null : this._extractWinningShot(events);

    if (!this.mode.keepAllOnField) {
      if (this.mode.teams) {
        const team0Alive = this.tanks.some((t) => t.team === 0 && t.alive);
        const team1Alive = this.tanks.some((t) => t.team === 1 && t.alive);
        if (!team0Alive && !team1Alive) {
          return this._finalizeResult({
            outcome: "draw",
            winnerTeam: null,
            winnerSeat: null,
            title: "MUTUAL ANNIHILATION — DRAW!",
            subtitle: "Both teams obliterated each other in the final volley.",
            winningShot,
          });
        }
        if (!team0Alive || !team1Alive) {
          const wTeam = team0Alive ? 0 : 1;
          return this._finalizeResult({
            outcome: "team_win",
            winnerTeam: wTeam,
            winnerSeat: null,
            title: `TEAM ${TEAM_META[wTeam].name.toUpperCase()} VICTORY!`,
            subtitle: `Opposing squad eliminated in Volley ${this.volleyIndex}.`,
            winningShot,
          });
        }
      } else {
        const alive = this.tanks.filter((t) => t.alive);
        if (alive.length === 0) {
          return this._finalizeResult({
            outcome: "draw",
            winnerTeam: null,
            winnerSeat: null,
            title: "DOUBLE KNOCKOUT — DRAW!",
            subtitle: "The last tanks standing were destroyed in the same volley.",
            winningShot,
          });
        }
        if (alive.length === 1) {
          const w = alive[0];
          const when = this.mode.turnType === "alternating" ? "Round " + this.volleyIndex : "Volley " + this.volleyIndex;
          const isFfa = this.tanks.length > 2;
          return this._finalizeResult({
            outcome: this.mode.id === "ffa" ? "ffa_win" : "solo_win",
            winnerTeam: w.team,
            winnerSeat: w.seat,
            title: isFfa ? `${w.name.toUpperCase()} IS THE LAST TANK STANDING!` : `${w.name.toUpperCase()} WINS!`,
            subtitle: isFfa ? `Every rival tank destroyed by ${when}.` : `Rival tank destroyed in ${when}.`,
            winningShot,
          });
        }
      }
    }

    if (this.mode.turnType === "alternating") {
      const total = this.tanks.length;
      let next = (this.activeSeat + 1) % total;
      for (let k = 0; k < total; k++) {
        const cand = (this.activeSeat + 1 + k) % total;
        if (this.tanks[cand].alive) { next = cand; break; }
      }
      const wrappedRound = next <= this.activeSeat;
      this.activeSeat = next;
      if (wrappedRound) this.volleyIndex += 1;
    } else {
      this.volleyIndex += 1;
    }
    // No volley / round cap (owner rule 2026-12-16): the match only ends above, by destruction. The canyon storm
    // (_applyPressure) guarantees it happens by volley/round pressureAfter() + PRESSURE.stagePct.length.

    this._beginPlanningWindow();
    return null;
  }

  /** Volley (simultaneous) / round (turn-based) after which the canyon storm starts — the old match cap. */
  pressureAfter() {
    if (this.mode.pressureAfter != null) return this.mode.pressureAfter;
    return this.mode.turnType === "alternating" ? this.mode.maxRounds || 8 : this.mode.maxVolleys || 6;
  }

  /** Storm stage of the CURRENT volley/round (0 = no storm yet). */
  pressureStage() {
    return pressureStage(this.volleyIndex, this.pressureAfter());
  }

  /** Last volley/round by which every match is guaranteed to be decided. */
  pressureDeadline() {
    // circle at minimum + 100 % step reached by stage stagePct.length; from then ≥ 1 tank is destroyed per storm volley
    return this.pressureAfter() + PRESSURE.stagePct.length + Math.max(0, this.tanks.length - 2);
  }

  /** Does the turn being resolved end the current round? (simultaneous: every volley is a round) */
  _turnEndsRound() {
    if (this.mode.turnType !== "alternating") return true;
    const total = this.tanks.length;
    let next = (this.activeSeat + 1) % total;
    for (let k = 0; k < total; k++) {
      const cand = (this.activeSeat + 1 + k) % total;
      if (this.tanks[cand].alive) { next = cand; break; }
    }
    return next <= this.activeSeat;
  }

  /**
   * Safe-zone centre: the dry, drivable point nearest the arena centre (0,0) — every arena's spawn sides are
   * symmetric about it — searched on a fixed 2 m spiral, so it never sits in oasis water or magma.
   */
  _pickZoneCenter() {
    const arena = this.terrain.arena || {};
    const wet = arena.waterY != null && arena.hazardWater && arena.hazardWater !== "ice" ? arena.waterY + 1.4 : -Infinity;
    const ok = (x, z) => this.terrain.sampleHeight(x, z) > wet && this.terrain.sampleGradient(x, z, 1.2).mag <= 0.6;
    if (ok(0, 0)) return [0, 0];
    for (let ring = 1; ring <= 30; ring++) {
      const r = ring * 2;
      const n = Math.max(8, Math.round((2 * Math.PI * r) / 2));
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2;
        const x = round2(Math.cos(a) * r), z = round2(Math.sin(a) * r);
        if (ok(x, z)) return [x, z];
      }
    }
    return [0, 0];
  }

  _zoneDist(t) {
    const c = this._zoneCenter || [0, 0];
    return Math.hypot(t.x - c[0], (t.z || 0) - c[1]);
  }

  /** Fixes the starting circle: just wide enough to hold every living tank (nobody is outside when it appears). */
  _ensureZoneStart() {
    if (!this._zoneCenter) this._zoneCenter = this._pickZoneCenter();
    if (this._zoneStart == null) {
      const far = this.tanks.filter((t) => t.alive).reduce((m, t) => Math.max(m, this._zoneDist(t)), 0);
      this._zoneStart = round2(zoneStartRadius(far));
    }
    return this._zoneStart;
  }

  /** Current safe zone for players / opponents: radius enforced at the end of THIS volley (null = no zone yet). */
  pressureZone() {
    const stage = this.pressureStage();
    const center = this._zoneCenter || [0, 0];
    if (stage <= 0) return { stage: 0, center, radius: this._zoneStart != null ? this._zoneStart : null };
    return { stage, center, radius: round2(zoneRadiusAt(this._ensureZoneStart(), stage)) };
  }

  _pressureInfo(stage, phase, upcoming = false, caught = 0, farthestHit = false) {
    const unit = this.mode.turnType === "alternating" ? "round" : "volley";
    const after = this.pressureAfter();
    const start = this._zoneStart;
    const r = start == null ? null : round2(zoneRadiusAt(start, stage));
    const rNext = start == null ? null : round2(zoneRadiusAt(start, stage + 1));
    const pct = pressureDamagePct(stage);
    const nextPct = pressureDamagePct(stage + 1);
    const boostPct = Math.round((pressureShellMult(stage) - 1) * 100);
    let message = "";
    if (phase === "warning") {
      message = `Final ${unit} before the canyon storm! From the next ${unit} the weather turns on the edges of the canyon. Tanks caught out in it lose hull; the calm is near the centre.`;
    } else if (phase === "storm" && upcoming) {
      message = r > PRESSURE.minRadius
        ? `CANYON STORM ${stage}: end this ${unit} within ${Math.round(r)} m of the canyon centre, in the calmer air, or lose at least ${pct}% hull.`
        : `CANYON STORM ${stage}: the calm has shrunk to its smallest (${Math.round(r)} m). Tanks caught out in the storm lose at least ${pct}% hull; if everyone is in the calm, the tank farthest out does.`;
    } else if (phase === "storm") {
      const who = farthestHit
        ? "The tank farthest out in the storm lost hull."
        : caught > 0 ? `${caught} tank${caught > 1 ? "s" : ""} caught out in the storm lost hull.` : "Every tank made it to calmer air.";
      message = rNext > PRESSURE.minRadius
        ? `CANYON STORM ${stage}: ${who} The calm shrinks to ${Math.round(rNext)} m next ${unit}.`
        : `CANYON STORM ${stage}: ${who} The calm is at its smallest (${Math.round(rNext)} m).`;
    }
    return {
      active: stage > 0,
      phase, // "calm" | "warning" | "storm"
      stage,
      startsAfter: after,
      unit,
      zoneCenter: [...(this._zoneCenter || [0, 0])],
      zoneRadius: phase === "calm" || (phase === "warning" && upcoming) ? null : r, // metres; null = no zone yet
      nextZoneRadius: phase === "calm" ? null : rNext,
      dmgPct: pct, // base % of max hull for a tank just outside (×2 at 25 m outside)
      nextDmgPct: phase === "calm" ? 0 : nextPct,
      shellBoostPct: boostPct,
      decidedBy: this.pressureDeadline(),
      message,
    };
  }

  /**
   * Canyon storm (see hazards.js PRESSURE). Applied once per volley (turn-based: once per round, when the round
   * ends) to every living tank OUTSIDE the safe zone, at the same instant. Emits a "pressure" event (phase
   * warning|storm, player-facing `message`, zoneCenter/zoneRadius) plus "pressure_damage" / "destroyed" events.
   */
  _applyPressure(events, atTime) {
    const stage = this.pressureStage();
    const after = this.pressureAfter();
    const endsRound = this._turnEndsRound();
    if (stage <= 0) {
      if (endsRound && this.volleyIndex === after) {
        this._ensureZoneStart(); // the circle appears around everyone still alive
        const info = this._pressureInfo(0, "warning");
        info.nextDmgPct = pressureDamagePct(1);
        events.push({ type: "pressure", t: atTime, ...info });
        return info;
      }
      return this._pressureInfo(0, "calm");
    }
    this._ensureZoneStart();
    if (!endsRound) return { ...this._pressureInfo(stage, "storm", true), message: "", pending: true };
    // The shells already settled it (one side or none left): the storm never turns a won fight into a draw.
    const sidesAlive = new Set(this.tanks.filter((t) => t.alive).map((t) => (this.mode.teams ? t.team : t.seat)));
    if (sidesAlive.size < 2) return this._pressureInfo(stage, "storm", false, 0);
    const radius = zoneRadiusAt(this._zoneStart, stage);
    const pct = pressureDamagePct(stage);
    const victims = [];
    const dmgEvents = [];
    for (const tank of this.tanks) {
      if (!tank.alive) continue;
      const dist = this._zoneDist(tank);
      let dmg = zoneDamageFor(tank.maxHp, stage, dist, radius);
      if (dmg <= 0) continue;
      const hpBefore = tank.hp;
      if (pct >= 100) dmg = Math.max(dmg, hpBefore);
      tank.hp = Math.max(0, tank.hp - dmg);
      tank.pressureDamageTaken = (tank.pressureDamageTaken || 0) + Math.min(hpBefore, dmg);
      dmgEvents.push({
        type: "pressure_damage",
        t: atTime,
        seat: tank.seat,
        name: tank.name,
        dmg: Math.min(hpBefore, dmg),
        hpAfter: tank.hp,
        stage,
        outsideBy: round2(Math.max(0, dist - radius)),
        x: round3(tank.x),
        y: round3(tank.y),
        z: round3(tank.z || 0),
      });
      if (tank.hp <= 0 && hpBefore > 0) victims.push(tank);
    }
    // Circle at its minimum and everyone inside: the tank(s) farthest from the eye take the stage's base loss.
    let farthestSeats = [];
    if (dmgEvents.length === 0 && radius <= PRESSURE.minRadius) {
      const alive = this.tanks.filter((t) => t.alive);
      const far = alive.reduce((m, t) => Math.max(m, round2(this._zoneDist(t))), 0);
      for (const tank of alive) {
        if (round2(this._zoneDist(tank)) < far) continue;
        const hpBefore = tank.hp;
        const dmg = pct >= 100 ? hpBefore : eyeDamageFor(tank.maxHp, stage);
        tank.hp = Math.max(0, tank.hp - dmg);
        tank.pressureDamageTaken = (tank.pressureDamageTaken || 0) + Math.min(hpBefore, dmg);
        farthestSeats.push(tank.seat);
        dmgEvents.push({
          type: "pressure_damage", t: atTime, seat: tank.seat, name: tank.name, dmg: Math.min(hpBefore, dmg),
          hpAfter: tank.hp, stage, outsideBy: 0, farthest: true,
          x: round3(tank.x), y: round3(tank.y), z: round3(tank.z || 0),
        });
        if (tank.hp <= 0 && hpBefore > 0) victims.push(tank);
      }
    }
    const info = this._pressureInfo(stage, "storm", false, dmgEvents.length, farthestSeats.length > 0);
    events.push({ type: "pressure", t: atTime, ...info }, ...dmgEvents);
    // Deaths are applied after every caught tank has taken its storm hit (same instant → mutual destruction = draw).
    for (const tank of victims) {
      tank.alive = false;
      tank.hullBreachesSuffered += 1;
      events.push({
        type: "destroyed",
        t: atTime,
        seat: tank.seat,
        name: tank.name,
        killerSeat: null,
        posthumous: false,
        lavaKill: false,
        cause: "pressure",
        ffaRepairNextVolley: false,
      });
    }
    return info;
  }

  _extractWinningShot(events) {
    const lethalImpacts = events.filter(
      (e) => e.type === "impact" && e.hits && e.hits.some((h) => h.lethal && !h.isSelf)
    );
    const chosen =
      lethalImpacts[lethalImpacts.length - 1] ||
      events.filter((e) => e.type === "impact" && e.hits && e.hits.length > 0).pop() ||
      null;
    if (!chosen) return null;
    return {
      projId: chosen.projId,
      seat: chosen.seat,
      attackerName: chosen.attackerName,
      weaponId: chosen.weaponId,
      impactX: chosen.x,
      impactY: chosen.y,
      impactZ: chosen.z || 0,
      impactTime: chosen.t,
    };
  }

  _finalizeResult(res) {
    this.phase = "ended";
    const standings = [...this.tanks]
      .map((t) => ({
        seat: t.seat,
        name: t.name,
        team: t.team,
        hp: t.hp,
        alive: t.alive,
        damageDealt: t.damageDealt,
        kills: t.kills,
        shotsFired: t.shotsFired,
        shotsHit: t.shotsHit,
        colorHex: t.colorHex,
      }))
      .sort((a, b) =>
        this.mode.id === "ffa" ? b.damageDealt - a.damageDealt : b.hp - a.hp || b.damageDealt - a.damageDealt
      );

    this.result = { ...res, standings };
    return this.result;
  }

  forfeitSeat(seat) {
    const t = this.tanks[seat];
    if (!t || this.phase === "ended") return this.result;
    t.hp = 0;
    t.alive = false;
    const rival = this.tanks.find((o) => o.seat !== seat && (!this.mode.teams || o.team !== t.team));
    if (this.mode.teams) {
      const wTeam = t.team === 0 ? 1 : 0;
      return this._finalizeResult({
        outcome: "forfeit",
        winnerTeam: wTeam,
        winnerSeat: rival ? rival.seat : null,
        title: `TEAM ${TEAM_META[wTeam].name.toUpperCase()} VICTORY`,
        subtitle: `${t.name} forfeited the match.`,
        winningShot: null,
      });
    }
    return this._finalizeResult({
      outcome: "forfeit",
      winnerTeam: rival ? rival.team : null,
      winnerSeat: rival ? rival.seat : null,
      title: rival ? `${rival.name.toUpperCase()} WINS` : "MATCH FORFEITED",
      subtitle: `${t.name} withdrew from the canyon.`,
      winningShot: null,
    });
  }

  _publicTank(t) {
    return {
      seat: t.seat,
      name: t.name,
      kind: t.kind,
      difficulty: t.difficulty,
      connected: t.connected,
      team: t.team,
      chassis: t.chassis,
      emblem: t.emblem,
      colorHex: t.colorHex,
      secondaryHex: t.secondaryHex,
      trailPattern: t.trailPattern,
      x: round3(t.x),
      y: round3(t.y),
      z: round3(t.z || 0),
      hullYaw: round3(t.hullYaw || 0),
      normal: t.normal || { nx: 0, ny: 1, nz: 0 },
      hp: t.hp,
      maxHp: t.maxHp,
      fuelMax: t.fuelMax || MAX_FUEL_MOVE,
      weaponCooldowns: { ...(t.weaponCooldowns || {}) },
      climbBonus: t.climbBonus || 0,
      kitCharges: t.kitCharges || 0,
      armorTier: t.armorTier || 1,
      cannonTier: t.cannonTier || 1,
      engineTier: t.engineTier || 1,
      isBoss: !!t.isBoss,
      scale: t.scale || 1.0,
      shieldActive: !!t.shieldActive,
      overchargeActive: !!t.overchargeActive,
      alive: t.alive,
      aimYawDeg: round2(t.aimYawDeg || 0),
      aimPitchDeg: round2(t.aimPitchDeg || 28),
      aimAngleDeg: round2(t.aimPitchDeg || 28),
      damageDealt: t.damageDealt,
      kills: t.kills,
      directHits: t.directHits || 0,
      cratesCollected: t.cratesCollected || 0,
      goldCratesCollected: t.goldCratesCollected || 0,
      depotsDestroyed: t.depotsDestroyed || 0,
      bonusGoldEarned: t.bonusGoldEarned || 0,
      hullBreachesSuffered: t.hullBreachesSuffered,
      lastShotOutcome: t.lastShotOutcome,
      rustExposure: t.rustExposure || 0,
      rust: round3(rustMeter(t.rustExposure || 0)),
      inRustWater: this.terrainHazards ? isTankInRustWater(this.terrain.arena, t.y) : false,
      rustGraceLeft: round2(Math.max(0, RUST.graceSeconds - (t.rustExposure || 0))),
      fallDamageTaken: t.fallDamageTaken || 0,
      rustDamageTaken: t.rustDamageTaken || 0,
    };
  }

  getPublicState(viewerSeat = null) {
    const viewer = viewerSeat != null ? this.tanks[viewerSeat] : null;
    const visibleDrafts = {};
    for (const [seat, d] of this.drafts.entries()) {
      const owner = this.tanks[seat];
      const isSelf = seat === viewerSeat;
      const isTeammate = viewer && owner && this.mode.teams && viewer.team === owner.team;
      if (isSelf || isTeammate) {
        visibleDrafts[seat] = { ...d };
      } else {
        visibleDrafts[seat] = { seat, locked: !!d.locked };
      }
    }

    const visiblePings =
      viewer && this.mode.teams
        ? this.pings.filter((p) => p.team === viewer.team)
        : viewerSeat == null
        ? this.pings
        : [];

    return {
      seed: this.seed,
      modeId: this.modeId,
      arenaId: this.arenaId,
      friendlyFire: this.friendlyFire,
      stageCap: this.stageCap,
      phase: this.phase,
      volleyIndex: this.volleyIndex,
      // Kept for older HUD builds: no longer a match cap, it is the volley/round after which the canyon storm starts.
      maxVolleys: this.mode.turnType === "alternating" ? this.mode.maxRounds : this.mode.maxVolleys,
      pressure: this._pressureInfo(this.pressureStage(), this.pressureStage() > 0 ? "storm" : this.volleyIndex === this.pressureAfter() ? "warning" : "calm", true),
      turnNumber: this.turnNumber,
      activeSeat: this.activeSeat,
      actingSeats: this.actingSeats(),
      wind: this.wind,
      windZ: this.windZ,
      windVec: { ...this.windVec },
      tanks: this.tanks.map((t) => this._publicTank(t)),
      crates: this.crates.map((c) => ({ ...c })),
      structures: this.structures.map((st) => ({ ...st })),
      fireZones: this.fireZones.map((f) => ({ ...f })),
      drafts: visibleDrafts,
      pings: visiblePings,
      terrainHash: this.terrain.hash(),
      result: this.result,
    };
  }

  getFullReconnectSnapshot(viewerSeat) {
    return {
      ...this.getPublicState(viewerSeat),
      terrain: this.terrain.serialize(),
    };
  }
}

function round2(n) { return Math.round(n * 100) / 100; }

/**
 * The live driving preview only records a waypoint every ~2.2m, so the player's real end position
 * (`start + moveDelta`) was usually NOT the last waypoint and the authoritative replay stopped up to 2.2m short
 * (tank visibly snapped back after firing). Append the true end point as the final waypoint (v11).
 */
function withFinalWaypoint(tank, cmd) {
  if (!cmd || !Array.isArray(cmd.waypoints) || cmd.waypoints.length < 2) return null;
  const wps = cmd.waypoints;
  const endX = tank.x + (Number(cmd.moveDeltaX) || 0);
  const endZ = (tank.z || 0) + (Number(cmd.moveDeltaZ) || 0);
  const last = wps[wps.length - 1];
  if (Math.hypot(endX - last.x, endZ - last.z) <= 0.05) return wps;
  const hullYaw = cmd.hullYaw != null && Number.isFinite(Number(cmd.hullYaw)) ? Number(cmd.hullYaw) : last.hullYaw;
  return [...wps, { x: endX, z: endZ, hullYaw }];
}
function round3(n) { return Math.round(n * 1000) / 1000; }
function round4(n) { return Math.round(n * 10000) / 10000; }
