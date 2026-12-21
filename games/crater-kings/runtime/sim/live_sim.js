/**
 * Crater Kings — LIVE mode simulation (`runtime/sim/live_sim.js`). A separate, real-time mode: every tank drives
 * continuously and fires whenever a weapon is reloaded. The turn / volley game (match_sim.js) is untouched.
 *
 * What is shared with the turn game (so a shell behaves identically in both):
 *   - terrain, arenas, tank roster/spawns, structures: an internal MatchSim instance (`this.core`)
 *   - shell flight: MatchSim._stepProjectile3D (120 Hz trapezoid gravity + wind, sweep vs tanks / structures /
 *     heightfield, cluster airburst), two sub-steps per Live tick
 *   - blasts: MatchSim._resolveImpactBatch3D (craters, splash + direct damage, armour zones, knockback, fall damage,
 *     structure + fuel-depot chains, kill credit)
 *   - weapon data (runtime/data/weapons.js), wind rolls, rust + storm formulas (hazards.js)
 *
 * What is Live-only:
 *   - per-weapon reload timers derived from weapon strength (liveCooldownSeconds, formula documented in README)
 *   - continuous driving: acceleration, hull turning, slope speed, tank/structure collisions (drive.js rules)
 *   - time-based hazards (rust per second, magma per second) and a time-based canyon storm (hull % drain)
 *
 * Determinism: fixed 60 Hz tick (LIVE_DT), no wall clock, no Math.random. Same seed + same per-tick inputs →
 * identical state (stateHash). Inputs are quantized on entry (quantizeLiveInput) so a recorded input stream
 * replays exactly — the basis for adding online Live play later.
 */
import { MatchSim, SIM_DT, GRAVITY, MIN_TANK_SEP, MAX_CLIMB_SLOPE, barrelTipForTank, powerToSpeed, wrapDeg360, shortestAngleRad } from "./match_sim.js";
import { pickDriveStep } from "./drive.js";
import { stepRust, isTankInRustWater, rustMeter, RUST, PRESSURE, pressureDamagePct, pressureShellMult, zoneStartRadius } from "./hazards.js";
import { getWeapon, WEAPON_ORDER } from "../data/weapons.js";
import { TEAM_META } from "../data/modes.js";
import { clamp } from "./prng.js";

export const LIVE_TICK_HZ = 60;
export const LIVE_DT = 1 / LIVE_TICK_HZ; // = 2 × SIM_DT shell sub-steps
const SUBSTEPS = Math.round(LIVE_DT / SIM_DT);

/**
 * Reload time from weapon strength. strength S = punch × reach × handling, where
 *   punch    = (damageMax + directBonus) × n                      (n = bomblets for a cluster shell, else 1)
 *   reach    = max(splashRadius, craterRadius × carveDepth) × √n   (bigger blasts and deeper pits reach further)
 *   handling = speedScale / √gravityScale                          (faster, flatter shells are easier to land)
 * cooldown seconds = clamp(baseSeconds × (S / refStrength)^exponent, minSeconds, maxSeconds), rounded to 0.1 s.
 * refStrength is the Standard shell's strength, so Standard reloads in baseSeconds.
 */
export const LIVE_COOLDOWN = Object.freeze({
  baseSeconds: 3.0,
  refStrength: 325,
  exponent: 2,
  minSeconds: 1.5,
  maxSeconds: 15.0,
  globalRecoil: 0.6, // after ANY shot, no gun fires for this long (stops five weapons leaving in one frame)
});

export function weaponStrength(weaponOrId) {
  const w = typeof weaponOrId === "string" ? getWeapon(weaponOrId) : weaponOrId;
  const sub = w.split || null;
  const n = sub ? sub.count : 1;
  const dmg = sub ? sub.damageMax : w.damageMax;
  const direct = sub ? sub.directBonus : w.directBonus;
  const splash = sub ? sub.splashRadius : w.splashRadius;
  const crater = sub ? sub.craterRadius : w.craterRadius;
  const carve = sub ? sub.carveDepth : w.carveDepth;
  const punch = (dmg + direct) * n;
  const reach = Math.max(splash, crater * carve) * Math.sqrt(n);
  const handling = (w.speedScale || 1) / Math.sqrt(w.gravityScale || 1);
  return punch * reach * handling;
}

export function liveCooldownSeconds(weaponOrId) {
  const s = weaponStrength(weaponOrId);
  const raw = LIVE_COOLDOWN.baseSeconds * Math.pow(s / LIVE_COOLDOWN.refStrength, LIVE_COOLDOWN.exponent);
  return Math.round(clamp(raw, LIVE_COOLDOWN.minSeconds, LIVE_COOLDOWN.maxSeconds) * 10) / 10;
}

export const LIVE_COOLDOWNS = Object.freeze(Object.fromEntries(WEAPON_ORDER.map((id) => [id, liveCooldownSeconds(id)])));

/** Live-mode hull multiplier (see constructor). */
export const LIVE_HULL_MULT = 2;

export const LIVE_MODES = Object.freeze({
  live_duel: Object.freeze({ id: "live_duel", label: "1 v 1", coreMode: "quick_duel", teams: false, seats: 2, stormAt: 120 }),
  live_2v2: Object.freeze({ id: "live_2v2", label: "2 v 2", coreMode: "team_2v2", teams: true, seats: 4, stormAt: 150 }),
});

/** Canyon storm, Live timing. Same shrink / damage table as the turn game (hazards.js PRESSURE), spread over time. */
export const LIVE_STORM = Object.freeze({
  warnLead: 15, // seconds of warning before the storm starts
  stageSeconds: 8, // one storm stage = one turn-game storm volley; the calm shrinks PRESSURE.shrinkPerStage per stage
  hazardTick: 0.5, // rust / magma / storm damage is applied every half second
  magmaDps: 4, // hull per second in magma (Basalt Caldera): slow enough to climb out of a lava-filled crater
});

/**
 * Live traction rules (owner 2026-12-17: "the player gets stuck inside craters and can barely climb out").
 * Measured before this table: climbing cut speed to as little as 35 % of top speed (a Colossus crawled out of a
 * Buster pit at ~2 m/s, up to 5.3 s), and a refused step was a dead stop. Now:
 *  - climbing costs at most 45 % of top speed (`minClimbFactor`), downhill helps a little (unchanged);
 *  - "dig out": after `digOutAfter` s held against a slope at low speed, the tank gets `digOutFactor` of top speed
 *    and may take steps up to `digOutClimbMult` × its normal max grade, so no crater wall can hold it;
 *  - a refused step falls back to a slow crawl up the wall instead of stopping dead (obstacles still block).
 * Flat ground is untouched (same top speed, acceleration, turning).
 */
export const LIVE_DRIVE = Object.freeze({
  climbPenalty: 0.3, // speed lost per unit of grade (rise / run) while climbing
  minClimbFactor: 0.55, // never slower than this share of top speed on a climb
  digOutAfter: 0.3, // s of near-stall before the dig-out assist kicks in
  digOutFactor: 0.8, // share of top speed while digging out
  digOutHold: 1.2, // s the assist stays on after it triggers (re-armed while still stalled)
  digOutClimbMult: 1.8, // × maxClimb while digging out
  crawlClimbMult: 3.0, // × maxClimb for the last-resort crawl (never a dead stop on terrain)
  reverseEnterRad: (140 * Math.PI) / 180, // stick this far behind the hull (from a slow start) = reverse gear
  reverseExitRad: (80 * Math.PI) / 180, // back to forward gear once the stick is within this of the nose
  reverseMaxEntrySpeed: 2.0, // m/s: faster than this the tank brakes/turns first
  reverseFactor: 0.65, // reverse top speed share
});

/** Continuous driving, derived from each tank's per-turn fuel (class + engine upgrades): faster classes drive faster. */
export function liveDriveSpec(tank) {
  const fuel = Number(tank.fuelMax) || 16;
  return {
    topSpeed: clamp(4 + fuel * 0.4, 6, 16), // m/s: Colossus 8.4 · Bastion 10.4 · Specter 14
    accel: clamp(4 + fuel * 0.4, 6, 16) * 1.4, // m/s²
    brake: 24,
    turnRate: 1.4 + fuel * 0.06, // rad/s
    maxClimb: MAX_CLIMB_SLOPE + (tank.climbBonus || 0),
  };
}

const IDLE = Object.freeze({ mx: 0, mz: 0, yaw: null, pitch: null, power: null, fire: null });

const q = (v, step) => Math.round(v / step) * step;

/** Quantize a raw input so the sim only ever sees values that survive a network round-trip unchanged. */
export function quantizeLiveInput(inp) {
  if (!inp) return IDLE;
  let mx = Number(inp.mx) || 0;
  let mz = Number(inp.mz) || 0;
  const m = Math.hypot(mx, mz);
  if (m > 1) {
    mx /= m;
    mz /= m;
  }
  return {
    mx: q(mx, 0.01),
    mz: q(mz, 0.01),
    yaw: inp.yaw == null ? null : q(wrapDeg360(Number(inp.yaw) || 0), 0.1),
    pitch: inp.pitch == null ? null : q(clamp(Number(inp.pitch) || 30, 5, 82), 0.1),
    power: inp.power == null ? null : q(clamp(Number(inp.power) || 60, 5, 100), 0.1),
    fire: inp.fire && WEAPON_ORDER.includes(inp.fire) ? inp.fire : null,
  };
}

/**
 * Ballistic solver shared by the player's aim assist and the opponents' gunners: finds yaw + power so a shell at
 * `pitchDeg` from `tank` lands on `target` (x, y, z), using the same gravity / wind physics as the sim
 * (`windFactor` 0 = ignore wind, 1 = full). Returns { yawDeg, pitchDeg, powerPct, flightTime, reachable }.
 */
export function solveLiveShot(tank, target, weaponId, pitchDeg, wind = null, windFactor = 1) {
  const w = getWeapon(weaponId);
  const speedMult = tank.speedMult || 1;
  const g = GRAVITY * w.gravityScale;
  const wx = (wind?.wx || 0) * w.windScale * windFactor;
  const wz = (wind?.wz || 0) * w.windScale * windFactor;
  const pitch = clamp(pitchDeg, 6, 80);
  let yawDeg = wrapDeg360((Math.atan2(target.z - (tank.z || 0), target.x - tank.x) * 180) / Math.PI);
  const pr = (pitch * Math.PI) / 180;

  // Analytic no-wind start (from the barrel tip).
  const tip0 = barrelTipForTank(tank, yawDeg, pitch);
  const d0 = Math.max(1, Math.hypot(target.x - tip0.x, target.z - tip0.z));
  const dy0 = target.y - tip0.y;
  const denom = 2 * Math.cos(pr) * Math.cos(pr) * (d0 * Math.tan(pr) - dy0);
  let speed = denom > 1e-3 ? Math.sqrt((g * d0 * d0) / denom) : 80;
  const vmax = powerToSpeed(100, w) * speedMult;
  const vmin = powerToSpeed(5, w) * speedMult;
  speed = clamp(speed, vmin, vmax);

  const fly = (yaw, v) => {
    const tip = barrelTipForTank(tank, yaw, pitch);
    const cp = Math.cos(pr);
    const yr = (yaw * Math.PI) / 180;
    let x = tip.x, y = tip.y, z = tip.z;
    let vx = cp * Math.cos(yr) * v, vy = Math.sin(pr) * v, vz = cp * Math.sin(yr) * v;
    const dt = 1 / 60;
    let t = 0;
    for (let i = 0; i < 900; i++) {
      const vx1 = vx + wx * dt, vz1 = vz + wz * dt, vy1 = vy - g * dt;
      const nx = x + (vx + vx1) * 0.5 * dt, ny = y + (vy + vy1) * 0.5 * dt, nz = z + (vz + vz1) * 0.5 * dt;
      t += dt;
      if (vy1 < 0 && ny <= target.y) {
        const a = (y - target.y) / Math.max(1e-6, y - ny);
        return { x: x + (nx - x) * a, z: z + (nz - z) * a, t: t - dt + dt * a, tipX: tip.x, tipZ: tip.z };
      }
      x = nx; y = ny; z = nz; vx = vx1; vy = vy1; vz = vz1;
    }
    return { x, z, t, tipX: tip.x, tipZ: tip.z };
  };

  let land = null;
  for (let it = 0; it < 6; it++) {
    land = fly(yawDeg, speed);
    const tdx = target.x - land.tipX, tdz = target.z - land.tipZ;
    const tRange = Math.hypot(tdx, tdz) || 1;
    const ldx = land.x - land.tipX, ldz = land.z - land.tipZ;
    const along = (ldx * tdx + ldz * tdz) / tRange;
    const lateral = (ldx * -tdz + ldz * tdx) / tRange; // + = landed to the left of the target line
    // range ∝ v² → scale speed by sqrt(range ratio); bearing correction from the lateral miss
    if (along > 0.5) speed = clamp(speed * Math.sqrt(clamp(tRange / along, 0.5, 2)), vmin, vmax);
    else speed = clamp(speed * 1.3, vmin, vmax);
    yawDeg = wrapDeg360(yawDeg - (Math.atan2(lateral, Math.max(1, along)) * 180) / Math.PI);
    if (Math.abs(along - tRange) < 0.4 && Math.abs(lateral) < 0.4) break;
  }
  land = fly(yawDeg, speed);
  const base = speed / speedMult / (w.speedScale || 1);
  const powerPct = clamp(5 + ((base - 15) / (74 - 15)) * 95, 5, 100);
  const miss = Math.hypot(land.x - target.x, land.z - target.z);
  return {
    yawDeg: Math.round(yawDeg * 10) / 10,
    pitchDeg: Math.round(pitch * 10) / 10,
    powerPct: Math.round(powerPct * 10) / 10,
    flightTime: land.t,
    reachable: miss < 3.5,
  };
}

function round2(n) { return Math.round(n * 100) / 100; }
function round3(n) { return Math.round(n * 1000) / 1000; }
function round4(n) { return Math.round(n * 10000) / 10000; }

export class LiveSim {
  /**
   * cfg: { seed, modeId: "live_duel"|"live_2v2", arenaId, seats: [MatchSim seat specs + optional allowedWeapons],
   *        enableStructures (default true), countdown (s, default 3), stormAt (s, default per mode) }
   */
  constructor(cfg = {}) {
    this.seed = (cfg.seed != null ? cfg.seed : 1) >>> 0;
    this.modeId = LIVE_MODES[cfg.modeId] ? cfg.modeId : "live_duel";
    this.liveMode = LIVE_MODES[this.modeId];
    this.arenaId = cfg.arenaId || "redrock_rift";
    const seats = (cfg.seats || []).map((s) => ({ ...s }));
    this.core = new MatchSim({
      seed: this.seed,
      modeId: this.liveMode.coreMode,
      arenaId: this.arenaId,
      stageCap: 3,
      advancedCombat: true,
      enableStructures: cfg.enableStructures !== false,
      terrainHazards: true,
      seats,
    });
    if (cfg.fixedWind != null) this.core.fixedWind = cfg.fixedWind; // tests: calm or fixed wind
    this.core.phase = "live"; // the core never runs planning windows in Live mode
    this.core.impactLava = false; // magma burns per second here (_applyHazards), not once per shell impact
    this.terrain = this.core.terrain;
    this.tanks = this.core.tanks;
    this.mode = this.core.mode;
    this.allowedWeapons = this.tanks.map((t, i) => {
      const a = seats[i] && Array.isArray(seats[i].allowedWeapons) ? seats[i].allowedWeapons.filter((w) => WEAPON_ORDER.includes(w)) : WEAPON_ORDER.slice();
      return a.length ? a : ["standard"];
    });
    this.stormAt = cfg.stormAt != null ? Number(cfg.stormAt) : this.liveMode.stormAt;
    this.maxDuration = this.stormAt + PRESSURE.stagePct.length * LIVE_STORM.stageSeconds + 90; // failsafe only
    this.tick = 0;
    this.time = 0;
    this.phase = "countdown";
    this.countdownLeft = cfg.countdown != null ? Number(cfg.countdown) : 3;
    this.projectiles = [];
    this._nextProjId = 1;
    this.result = null;
    this._hazardClock = 0;
    this._stormStage = 0;
    this._warned = false;
    this._zoneStart = null;
    this._zoneCenter = this.core._pickZoneCenter();
    this._nextWindAt = 20;
    this._setWind(this.core._rollWind3D());

    for (const t of this.tanks) {
      // Live hulls are reinforced (×LIVE_HULL_MULT) so a fight lasts long enough to drive, dodge and reload; every
      // shell still deals exactly the damage it deals in the turn game.
      t.maxHp = Math.round(t.maxHp * LIVE_HULL_MULT);
      t.hp = t.maxHp;
      t.speed = 0;
      t.vx = 0;
      t.vz = 0;
      t.recoil = 0;
      t.liveCd = Object.fromEntries(WEAPON_ORDER.map((id) => [id, 0]));
      t.stormCarry = 0;
      t.magmaCarry = 0;
      t.aimPowerPct = t.lastPowerPct || 60;
      t.input = IDLE;
    }
  }

  _setWind(w) {
    this.core.windVec = w;
    this.core.wind = w.wx;
    this.core.windZ = w.wz;
    this.windVec = { ...w };
  }

  sidesAlive() {
    const s = new Set();
    for (const t of this.tanks) if (t.alive) s.add(this.mode.teams ? t.team : t.seat);
    return s;
  }

  isOpponent(a, b) {
    return a.seat !== b.seat && (!this.mode.teams || a.team !== b.team);
  }

  /** Advance one fixed tick. `inputs`: { [seat]: input } (missing seat = idle). Returns this tick's events. */
  step(inputs = {}) {
    const events = [];
    if (this.phase === "ended") return events;
    this.tick += 1;
    const t0 = this.time;
    this.time = round4(this.tick * LIVE_DT);

    for (const t of this.tanks) {
      const raw = inputs[t.seat] != null ? inputs[t.seat] : inputs instanceof Map ? inputs.get(t.seat) : null;
      t.input = quantizeLiveInput(raw);
      if (!t.alive) continue;
      if (t.input.yaw != null) t.aimYawDeg = t.input.yaw;
      if (t.input.pitch != null) {
        t.aimPitchDeg = t.input.pitch;
        t.aimAngleDeg = t.input.pitch;
      }
      if (t.input.power != null) t.aimPowerPct = t.input.power;
    }

    if (this.phase === "countdown") {
      this.countdownLeft = round4(this.countdownLeft - LIVE_DT);
      if (this.countdownLeft <= 1e-6) {
        this.countdownLeft = 0;
        this.phase = "live";
        events.push({ type: "go", t: this.time });
      }
      return events;
    }

    // 1. Reload timers
    for (const t of this.tanks) {
      if (t.recoil > 0) t.recoil = Math.max(0, round4(t.recoil - LIVE_DT));
      for (const id of WEAPON_ORDER) if (t.liveCd[id] > 0) t.liveCd[id] = Math.max(0, round4(t.liveCd[id] - LIVE_DT));
    }

    // 2. Driving (seat order: deterministic)
    for (const t of this.tanks) if (t.alive) this._drive(t);

    // 3. Firing
    for (const t of this.tanks) {
      if (!t.alive || !t.input.fire) continue;
      const ev = this._tryFire(t, t.input.fire);
      if (ev) events.push(ev);
    }

    // 4. Shells: SUBSTEPS × 120 Hz, exactly the turn game's flight + blast code
    for (let s = 0; s < SUBSTEPS; s++) {
      const ts = t0 + s * SIM_DT;
      const stepImpacts = [];
      const spawnedSubs = [];
      const allocId = () => this._nextProjId++;
      for (const p of this.projectiles) {
        if (!p.active) continue;
        this.core._stepProjectile3D(p, ts, this.tick * SUBSTEPS + s, stepImpacts, spawnedSubs, events, allocId);
      }
      for (const sub of spawnedSubs) this.projectiles.push(sub);
      if (stepImpacts.length) {
        stepImpacts.sort((a, b) => (Math.abs(a.t - b.t) > 1e-6 ? a.t - b.t : a.proj.id - b.proj.id));
        const before = events.length;
        this.core._resolveImpactBatch3D(stepImpacts, events);
        for (let i = before; i < events.length; i++) if (events[i].type === "destroyed") events[i].t = this.time;
      }
      this.projectiles = this.projectiles.filter((p) => p.active);
    }
    // Napalm pools: same look as the turn game, timed in seconds here (visual only in both modes).
    for (const fz of this.core.fireZones) if (fz.expiresAt == null) fz.expiresAt = this.time + 6;
    this.core.fireZones = this.core.fireZones.filter((fz) => fz.expiresAt > this.time);

    // 5. Time-based hazards + storm
    this._hazardClock += LIVE_DT;
    if (this._hazardClock >= LIVE_STORM.hazardTick - 1e-9) {
      this._hazardClock = 0;
      this._applyHazards(events);
      this._applyStorm(events);
    } else {
      this._stormAnnouncements(events);
    }

    // 6. Wind shifts every 20 s (rolled from the match seed, like a new turn's wind)
    if (this.time >= this._nextWindAt - 1e-9) {
      this._nextWindAt += 20;
      this._setWind(this.core._rollWind3D());
      events.push({ type: "wind", t: this.time, windVec: { ...this.windVec } });
    }

    // 7. Last tank / team standing
    this._evaluateEnd(events);
    return events;
  }

  _drive(t) {
    const spec = liveDriveSpec(t);
    const inp = t.input;
    const dt = LIVE_DT;
    const mag = Math.min(1, Math.hypot(inp.mx, inp.mz));
    let target = 0;
    let full = 0; // forward-gear speed the stick asks for (before slope and reverse)
    let yaw = t.hullYaw || 0;
    if (mag > 0.05) {
      const want = Math.atan2(inp.mz, inp.mx);
      // Reverse gear: asked to go (nearly) straight back from a slow start, the tank backs up instead of turning
      // on the spot for ~1.5 s (that pivot is what kept tanks in a pit while they were being shot).
      const back = Math.abs(shortestAngleRad(yaw, want));
      if (!t.reversing && back > LIVE_DRIVE.reverseEnterRad && t.speed < LIVE_DRIVE.reverseMaxEntrySpeed) t.reversing = true;
      else if (t.reversing && back < LIVE_DRIVE.reverseExitRad) t.reversing = false;
      const face = t.reversing ? want + Math.PI : want;
      const diff = shortestAngleRad(yaw, face);
      const maxTurn = spec.turnRate * dt;
      yaw += clamp(diff, -maxTurn, maxTurn);
      const align = Math.max(0, Math.cos(shortestAngleRad(yaw, face)));
      full = spec.topSpeed * mag * align * align;
      target = full * (t.reversing ? LIVE_DRIVE.reverseFactor : 1);
    } else {
      t.reversing = false;
    }
    const gear = t.reversing ? -1 : 1;
    const fx = Math.cos(yaw) * gear, fz = Math.sin(yaw) * gear; // direction of travel
    // Near-stall: the stick is held where the hull points (not turning on the spot) but the tank's real forward
    // progress last tick (t.fwdProgress, m/s, set below) is under half of what the stick asks for.
    const pushing = full > spec.topSpeed * 0.25;
    const ramping = t.speed < (t.lastTarget || 0) - 0.5; // still accelerating toward last tick's goal: not a stall
    if (pushing && !ramping && (t.fwdProgress || 0) < full * 0.45) t.stallTime = (t.stallTime || 0) + dt;
    else if (!pushing || (t.fwdProgress || 0) >= full * 0.7) t.stallTime = 0;
    // Once triggered the assist holds for `digOutHold` s while the stick stays held (no on/off stutter up a wall).
    if ((t.stallTime || 0) >= LIVE_DRIVE.digOutAfter) t.digOutLeft = LIVE_DRIVE.digOutHold;
    else if (!pushing) t.digOutLeft = 0;
    else if (t.digOutLeft > 0) t.digOutLeft = Math.max(0, round4(t.digOutLeft - dt));
    const digOut = t.digOutLeft > 0;
    if (target > 0) {
      // Slope: climbing slows the tank (bounded), going downhill helps a little.
      const h0 = this.terrain.sampleHeight(t.x, t.z);
      const grade = (this.terrain.sampleHeight(t.x + fx * 1.5, t.z + fz * 1.5) - h0) / 1.5;
      let f = grade > 0 ? Math.max(LIVE_DRIVE.minClimbFactor, 1 - grade * LIVE_DRIVE.climbPenalty) : Math.min(1.15, 1 - grade * 0.15);
      target *= f;
      if (digOut && grade > 0) target = Math.max(target, full * LIVE_DRIVE.digOutFactor); // digging out: same pull in either gear
    }
    t.lastTarget = target;
    if (target > t.speed) t.speed = Math.min(target, t.speed + spec.accel * dt);
    else t.speed = Math.max(target, t.speed - spec.brake * dt);

    const x0 = t.x, z0 = t.z;
    let nx = x0, nz = z0;
    if (t.speed > 0.01) {
      const obstacles = this.core._structureObstacles(t.scale);
      for (const o of this.tanks) if (o !== t && o.alive) obstacles.push({ x: o.x, z: o.z, r: MIN_TANK_SEP });
      const xMin = this.terrain.xMin + 5, xMax = this.terrain.xMax - 5, zMin = this.terrain.zMin + 5, zMax = this.terrain.zMax - 5;
      const clampXZ = (x, z) => ({ x: clamp(x, xMin, xMax), z: clamp(z, zMin, zMax) });
      const climb = digOut ? spec.maxClimb * LIVE_DRIVE.digOutClimbMult : spec.maxClimb;
      let step = pickDriveStep(this.terrain, x0, z0, fx, fz, t.speed * dt, climb, obstacles, clampXZ);
      if (!step) {
        // Never a dead stop on terrain: crawl straight up the wall at half speed (tanks / bunkers still block).
        step = pickDriveStep(this.terrain, x0, z0, fx, fz, t.speed * dt * 0.5, spec.maxClimb * LIVE_DRIVE.crawlClimbMult, obstacles, clampXZ);
      }
      if (step) {
        nx = step.x;
        nz = step.z;
        if (step.slideDeg) t.speed *= 0.96; // scraping along a wall / another tank
        if (Math.hypot(nx - x0, nz - z0) < t.speed * dt * 0.2) t.speed *= 0.5;
      } else {
        t.speed = 0;
      }
    }
    if (nx !== x0 || nz !== z0 || yaw !== t.hullYaw) this.core._groundTank(t, round4(nx), round4(nz), round4(yaw));
    t.vx = round3((t.x - x0) / dt);
    t.vz = round3((t.z - z0) / dt);
    t.fwdProgress = round3(t.vx * fx + t.vz * fz);
  }

  canFire(t, weaponId) {
    if (this.phase !== "live" || !t || !t.alive) return false;
    if (!WEAPON_ORDER.includes(weaponId) || !this.allowedWeapons[t.seat].includes(weaponId)) return false;
    return t.recoil <= 0 && (t.liveCd[weaponId] || 0) <= 0;
  }

  _tryFire(t, weaponId) {
    if (!this.canFire(t, weaponId)) return null;
    const weapon = getWeapon(weaponId);
    const yaw = t.aimYawDeg || 0;
    const pitch = clamp(t.aimPitchDeg || 30, 5, 82);
    const power = clamp(t.aimPowerPct || 60, 5, 100);
    const tip = barrelTipForTank(t, yaw, pitch);
    const speed = powerToSpeed(power, weapon) * (t.speedMult || 1.0);
    const dmgBoost = (t.dmgMult || 1.0) * pressureShellMult(this._stormStage);
    const cosP = Math.cos(tip.pitchRad);
    const vx = cosP * Math.cos(tip.yawRad) * speed;
    const vy = Math.sin(tip.pitchRad) * speed;
    const vz = cosP * Math.sin(tip.yawRad) * speed;
    const id = this._nextProjId++;
    this.projectiles.push({
      id, parentId: null, ownerSeat: t.seat, ownerTeam: t.team, ownerName: t.name, weaponId: weapon.id, weapon, dmgBoost,
      splashMult: t.splashMult || 1.0, isSubmunition: false, x: tip.x, y: tip.y, z: tip.z, vx, vy, vz,
      spawnTime: this.time, flightTime: 0, hasSplit: false, active: true, samples: null, endReason: null, endTime: 0,
    });
    const cd = liveCooldownSeconds(weapon);
    t.liveCd[weapon.id] = cd;
    t.recoil = LIVE_COOLDOWN.globalRecoil;
    t.shotsFired += 1;
    t.lastWeaponId = weapon.id;
    t.lastPowerPct = power;
    return {
      type: "launch", t: this.time, projId: id, seat: t.seat, team: t.team, name: t.name, weaponId: weapon.id, cooldown: cd,
      yawDeg: yaw, pitchDeg: pitch, powerPct: power,
      x: round3(tip.x), y: round3(tip.y), z: round3(tip.z), tankX: round3(t.x), tankY: round3(t.y), tankZ: round3(t.z),
      vx: round3(vx), vy: round3(vy), vz: round3(vz),
    };
  }

  _kill(t, cause, events, killerSeat = null) {
    if (!t.alive) return;
    t.alive = false;
    t.hullBreachesSuffered += 1;
    t.speed = 0;
    events.push({ type: "destroyed", t: this.time, seat: t.seat, name: t.name, killerSeat, posthumous: false, lavaKill: cause === "lava", cause });
  }

  _applyHazards(events) {
    const arena = this.terrain.arena;
    const dt = LIVE_STORM.hazardTick;
    for (const t of this.tanks) {
      if (!t.alive) continue;
      if (arena.hazardWater === "water") {
        const inWater = isTankInRustWater(arena, t.y);
        const wasWarned = (t.rustExposure || 0) > 0 && inWater;
        const r = stepRust({ exposure: t.rustExposure || 0, carry: t.rustCarry || 0 }, inWater, dt);
        t.rustExposure = round3(r.exposure);
        t.rustCarry = round4(r.carry);
        if (inWater && r.warning && !wasWarned) {
          events.push({ type: "rust_warning", t: this.time, seat: t.seat, name: t.name, rust: round3(rustMeter(r.exposure)), graceLeft: round2(Math.max(0, RUST.graceSeconds - r.exposure)), x: round3(t.x), y: round3(t.y), z: round3(t.z) });
        }
        if (r.dmg > 0) {
          const before = t.hp;
          t.hp = Math.max(0, t.hp - r.dmg);
          t.rustDamageTaken = (t.rustDamageTaken || 0) + (before - t.hp);
          events.push({ type: "hazard_damage", kind: "rust", t: this.time, seat: t.seat, name: t.name, dmg: r.dmg, hpAfter: t.hp, rust: round3(rustMeter(r.exposure)), x: round3(t.x), y: round3(t.y), z: round3(t.z) });
          if (t.hp <= 0) this._kill(t, "rust", events);
        }
      } else if (arena.hazardWater === "magma" && arena.waterY != null && t.y <= arena.waterY + 0.38) {
        const exact = LIVE_STORM.magmaDps * dt + (t.magmaCarry || 0);
        const dmg = Math.floor(exact + 1e-9);
        t.magmaCarry = round4(exact - dmg);
        if (dmg > 0) {
          t.hp = Math.max(0, t.hp - dmg);
          events.push({ type: "hazard_damage", kind: "lava", t: this.time, seat: t.seat, name: t.name, dmg, hpAfter: t.hp, x: round3(t.x), y: round3(t.y), z: round3(t.z) });
          if (t.hp <= 0) this._kill(t, "lava", events);
        }
      } else {
        t.magmaCarry = 0;
      }
    }
  }

  /** Storm stage at the current time (0 = calm). */
  stormStage() {
    if (this.time < this.stormAt) return 0;
    return Math.min(PRESSURE.stagePct.length, Math.floor((this.time - this.stormAt) / LIVE_STORM.stageSeconds) + 1);
  }

  /** Calm-zone radius now: shrinks smoothly by PRESSURE.shrinkPerStage per stage, never below PRESSURE.minRadius. */
  zoneRadius() {
    if (this._zoneStart == null) return null;
    const stages = Math.max(0, (this.time - this.stormAt) / LIVE_STORM.stageSeconds);
    return Math.max(PRESSURE.minRadius, this._zoneStart - PRESSURE.shrinkPerStage * stages);
  }

  _zoneDist(t) {
    return Math.hypot(t.x - this._zoneCenter[0], t.z - this._zoneCenter[1]);
  }

  pressureInfo() {
    const stage = this.stormStage();
    const warning = !stage && this.time >= this.stormAt - LIVE_STORM.warnLead;
    const r = this.zoneRadius();
    return {
      active: stage > 0,
      phase: stage > 0 ? "storm" : warning ? "warning" : "calm",
      stage,
      startsAfter: this.stormAt,
      startsIn: Math.max(0, Math.ceil(this.stormAt - this.time)),
      unit: "stage",
      zoneCenter: [...this._zoneCenter],
      zoneRadius: stage > 0 && r != null ? Math.round(r) : null,
      dmgPct: pressureDamagePct(stage),
      nextDmgPct: pressureDamagePct(stage + 1),
      shellBoostPct: Math.round((pressureShellMult(stage) - 1) * 100),
      message: "",
    };
  }

  _stormAnnouncements(events) {
    if (!this._warned && this.time >= this.stormAt - LIVE_STORM.warnLead) {
      this._warned = true;
      const info = this.pressureInfo();
      info.message = `A storm sweeps in from the canyon rim in ${LIVE_STORM.warnLead} seconds. Stay near the middle of the canyon, where the air is calmer.`;
      events.push({ type: "pressure", t: this.time, ...info });
    }
    const stage = this.stormStage();
    if (stage > this._stormStage) {
      if (this._zoneStart == null) {
        const far = this.tanks.filter((t) => t.alive).reduce((m, t) => Math.max(m, this._zoneDist(t)), 0);
        this._zoneStart = zoneStartRadius(far);
      }
      this._stormStage = stage;
      const info = this.pressureInfo();
      info.message = `Storm ${stage}: tanks out in the storm lose ${info.dmgPct}% hull or more every ${LIVE_STORM.stageSeconds} seconds. The calm air is near the middle.`;
      events.push({ type: "pressure", t: this.time, ...info });
    }
  }

  _applyStorm(events) {
    this._stormAnnouncements(events);
    const stage = this._stormStage;
    if (stage <= 0 || this.phase !== "live") return;
    if (this.sidesAlive().size < 2) return; // never storm a fight the shells already decided
    const pct = pressureDamagePct(stage);
    const r = this.zoneRadius();
    const frac = LIVE_STORM.hazardTick / LIVE_STORM.stageSeconds;
    const alive = this.tanks.filter((t) => t.alive);
    const plan = [];
    for (const t of alive) {
      const depth = this._zoneDist(t) - r;
      if (depth > 0) plan.push({ t, rate: (pct * (1 + Math.min(1, depth / PRESSURE.depthForDouble))) / 100, outside: round2(depth) });
    }
    if (!plan.length && r <= PRESSURE.minRadius + 1e-6) {
      // Everyone made it into the smallest calm: the tank(s) farthest from the eye drain instead (no camping the edge).
      const far = alive.reduce((m, t) => Math.max(m, round2(this._zoneDist(t))), 0);
      for (const t of alive) if (round2(this._zoneDist(t)) >= far) plan.push({ t, rate: pct / 100, outside: 0, farthest: true });
    }
    if (!plan.length) return;
    const hits = [];
    for (const p of plan) {
      const exact = p.t.maxHp * p.rate * frac + (p.t.stormCarry || 0);
      const dmg = Math.floor(exact + 1e-9);
      p.t.stormCarry = round4(exact - dmg);
      if (dmg > 0) hits.push({ ...p, dmg: Math.min(p.t.hp, dmg) });
    }
    if (!hits.length) return;
    // A drain never ends the match in a draw: if it would leave no side standing, the sturdiest victim keeps 1 hull.
    const lethal = hits.filter((h) => h.t.hp - h.dmg <= 0);
    if (lethal.length) {
      const survivors = new Set();
      for (const t of alive) if (!lethal.some((h) => h.t === t)) survivors.add(this.mode.teams ? t.team : t.seat);
      if (survivors.size === 0) {
        lethal.sort((a, b) => b.t.hp - a.t.hp || this._zoneDist(a.t) - this._zoneDist(b.t) || a.t.seat - b.t.seat);
        lethal[0].dmg = Math.max(0, lethal[0].t.hp - 1);
      }
    }
    const dead = [];
    for (const h of hits) {
      if (h.dmg <= 0) continue;
      h.t.hp = Math.max(0, h.t.hp - h.dmg);
      h.t.pressureDamageTaken = (h.t.pressureDamageTaken || 0) + h.dmg;
      events.push({ type: "pressure_damage", t: this.time, seat: h.t.seat, name: h.t.name, dmg: h.dmg, hpAfter: h.t.hp, stage, outsideBy: h.outside, farthest: !!h.farthest, x: round3(h.t.x), y: round3(h.t.y), z: round3(h.t.z) });
      if (h.t.hp <= 0) dead.push(h.t);
    }
    for (const t of dead) this._kill(t, "pressure", events);
  }

  _evaluateEnd(events) {
    if (this.phase !== "live") return;
    const sides = this.sidesAlive();
    if (sides.size >= 2 && this.time < this.maxDuration) return;
    let res;
    if (sides.size === 0) {
      res = { outcome: "draw", winnerTeam: null, winnerSeat: null, title: "DOUBLE KNOCKOUT — DRAW!", subtitle: "The last tanks were destroyed at the same moment.", endReason: "mutual_destruction" };
    } else if (sides.size >= 2) {
      res = { outcome: "draw", winnerTeam: null, winnerSeat: null, title: "TIME — DRAW", subtitle: "The battle ran past every storm stage.", endReason: "time" };
    } else if (this.mode.teams) {
      const team = [...sides][0];
      res = { outcome: "team_win", winnerTeam: team, winnerSeat: null, title: `TEAM ${TEAM_META[team].name.toUpperCase()} VICTORY!`, subtitle: `Opposing squad wiped out in ${fmtTime(this.time)}.`, endReason: "last_one_standing" };
    } else {
      const w = this.tanks.find((t) => t.alive);
      res = { outcome: "solo_win", winnerTeam: w.team, winnerSeat: w.seat, title: `${w.name.toUpperCase()} WINS!`, subtitle: `Last tank standing after ${fmtTime(this.time)}.`, endReason: "last_one_standing" };
    }
    this._finalize(res);
    events.push({ type: "match_end", t: this.time, result: this.result });
  }

  _finalize(res) {
    this.phase = "ended";
    this.projectiles = [];
    const standings = [...this.tanks]
      .map((t) => ({ seat: t.seat, name: t.name, team: t.team, hp: t.hp, alive: t.alive, damageDealt: t.damageDealt, kills: t.kills, shotsFired: t.shotsFired, shotsHit: t.shotsHit, colorHex: t.colorHex }))
      .sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || b.hp - a.hp || b.damageDealt - a.damageDealt || a.seat - b.seat);
    this.result = { ...res, durationS: Math.round(this.time), standings };
    return this.result;
  }

  forfeitSeat(seat) {
    const t = this.tanks[seat];
    if (!t || this.phase === "ended") return this.result;
    t.hp = 0;
    t.alive = false;
    const rival = this.tanks.find((o) => o.alive && this.isOpponent(o, t)) || this.tanks.find((o) => this.isOpponent(o, t));
    if (this.mode.teams) {
      const wTeam = t.team === 0 ? 1 : 0;
      return this._finalize({ outcome: "forfeit", winnerTeam: wTeam, winnerSeat: null, title: `TEAM ${TEAM_META[wTeam].name.toUpperCase()} VICTORY`, subtitle: `${t.name} left the battle.`, endReason: "forfeit" });
    }
    return this._finalize({ outcome: "forfeit", winnerTeam: rival ? rival.team : null, winnerSeat: rival ? rival.seat : null, title: rival ? `${rival.name.toUpperCase()} WINS` : "MATCH FORFEITED", subtitle: `${t.name} left the battle.`, endReason: "forfeit" });
  }

  publicTank(t) {
    const pub = this.core._publicTank(t);
    pub.speed = round2(t.speed || 0);
    pub.vx = t.vx || 0;
    pub.vz = t.vz || 0;
    pub.liveCd = { ...t.liveCd };
    pub.recoil = t.recoil || 0;
    pub.aimPowerPct = t.aimPowerPct;
    pub.shotsFired = t.shotsFired;
    pub.allowedWeapons = this.allowedWeapons[t.seat].slice();
    return pub;
  }

  getPublicState() {
    return {
      kind: "live",
      seed: this.seed,
      modeId: this.modeId,
      arenaId: this.arenaId,
      phase: this.phase,
      tick: this.tick,
      time: this.time,
      countdownLeft: this.countdownLeft,
      stormAt: this.stormAt,
      windVec: { ...this.windVec },
      wind: this.windVec.wx,
      tanks: this.tanks.map((t) => this.publicTank(t)),
      projectiles: this.projectiles.map((p) => ({ id: p.id, ownerSeat: p.ownerSeat, weaponId: p.weaponId, isSubmunition: p.isSubmunition, x: p.x, y: p.y, z: p.z, vx: p.vx, vy: p.vy, vz: p.vz })),
      structures: this.core.structures.map((s) => ({ ...s })),
      fireZones: this.core.fireZones.map((f) => ({ ...f })),
      crates: [],
      pressure: this.pressureInfo(),
      result: this.result,
    };
  }

  /** Deterministic digest of everything that matters (positions, hull, reloads, shells, terrain). */
  stateHash() {
    let h = 0x811c9dc5;
    const mix = (n) => {
      const v = Math.round(n * 1000) | 0;
      for (let k = 0; k < 4; k++) {
        h ^= (v >>> (k * 8)) & 0xff;
        h = Math.imul(h, 0x01000193) >>> 0;
      }
    };
    mix(this.tick);
    for (const t of this.tanks) {
      mix(t.x); mix(t.y); mix(t.z); mix(t.hullYaw); mix(t.hp); mix(t.alive ? 1 : 0); mix(t.speed); mix(t.damageDealt);
      for (const id of WEAPON_ORDER) mix(t.liveCd[id]);
    }
    for (const p of this.projectiles) { mix(p.id); mix(p.x); mix(p.y); mix(p.z); }
    return `${h.toString(16).padStart(8, "0")}:${this.terrain.hash()}`;
  }
}

function fmtTime(s) {
  const m = Math.floor(s / 60);
  const r = Math.floor(s % 60);
  return m > 0 ? `${m}:${String(r).padStart(2, "0")}` : `${r} s`;
}
