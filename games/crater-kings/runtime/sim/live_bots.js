/**
 * Crater Kings — LIVE mode opponents (`runtime/sim/live_bots.js`). Internal code name only: nothing a player sees
 * ever calls these "bots"; they carry callsigns like any other tank.
 *
 * LiveBot is a deterministic input generator: given the LiveSim state it returns the same per-tick input a human's
 * controls would produce ({mx, mz, yaw, pitch, power, fire}). It only reads sim state and its own seeded PRNG, so
 * offline matches replay exactly from seed + inputs.
 *
 * Owner feedback 2026-12-17: opponents fired far too fast ("switch shells instantly and fire all 3 attacks back to
 * back"). They now pace themselves like a person at the controls. Every knob is in LIVE_OPPONENT_TUNING (one row
 * per difficulty) and documented in the README:
 *  - a reaction / aiming delay before the first shot at a new target (`firstShot`);
 *  - a gap between any two of its shots (`gap`), on top of the per-weapon reloads every tank has;
 *  - choosing a different shell takes time (`switchDelay`), and a chosen shell is kept for `minHold` seconds unless
 *    it is the wrong tool for the range;
 *  - heavy shells (reload >= HEAVY_RELOAD s) are never chained: `heavySpacing` seconds between two of them;
 *  - at most `maxInFlight` of its own shells in the air at once;
 *  - aim error with occasional clear misses (`aimError`, `missChance`), and the first `rangingShots` at a target are
 *    ranging shots (less accurate); all of it shrinks on Hard;
 *  - it keeps driving and repositions after each shot (`reposition`).
 * Each opponent also gets a seeded personality (slower or quicker hands, steadier or shakier aim, more or less fond
 * of heavy shells) so two opponents never fire in sync. Difficulty never changes health or reload times.
 */
import { mulberry32, hashSeed, clamp } from "./prng.js";
import { solveLiveShot, LIVE_DT, LIVE_COOLDOWNS } from "./live_sim.js";
import { WEAPON_ORDER } from "../data/weapons.js";

/** Shells whose Live reload is at least this many seconds count as "heavy" (railgun 6, buster 7.8, cluster 15). */
export const HEAVY_RELOAD = 6;

export const LIVE_OPPONENT_TUNING = Object.freeze({
  easy: Object.freeze({
    weapons: ["standard", "buster"], // shells this opponent carries
    firstShot: [2.4, 3.6], // s before the first shot at a new target (spotting + aiming)
    gap: [2.6, 4.2], // s between any two of its shots
    switchDelay: [0.8, 1.0], // s to change shell
    minHold: 6, // s a chosen shell is kept (unless it is the wrong tool for the range)
    heavySpacing: 9, // s between two heavy shells
    maxInFlight: 1, // own shells in the air at once
    aimError: 13, // m, typical aim error
    missChance: 0.3, // share of shots aimed clearly off (error x2.2)
    rangingShots: 3, // first shots at a target are ranging shots (error up to x1.6)
    windFactor: 0.2, // 0 = ignores wind, 1 = full correction
    leadFactor: 0.3, // how much it leads a moving target
    rethink: 0.5, // s between aim updates
    range: [46, 72], // preferred fighting distance, m
    strafe: 0.55, // sideways driving while fighting
    reposition: [1.2, 2.2], // s of extra repositioning after each shot
    heavyBias: 0.35, // chance to pick a heavy shell when one is ready
  }),
  normal: Object.freeze({
    weapons: ["standard", "cluster", "buster"], // the same kit a new player starts with
    firstShot: [1.4, 2.4],
    gap: [1.2, 2.5],
    switchDelay: [0.6, 0.9],
    minHold: 4.5,
    heavySpacing: 6.5,
    maxInFlight: 1,
    aimError: 9,
    missChance: 0.18,
    rangingShots: 2,
    windFactor: 0.7,
    leadFactor: 0.75,
    rethink: 0.35,
    range: [42, 66],
    strafe: 0.8,
    reposition: [0.9, 1.6],
    heavyBias: 0.5,
  }),
  hard: Object.freeze({
    weapons: null, // every shell
    firstShot: [0.9, 1.5],
    gap: [0.8, 1.6],
    switchDelay: [0.5, 0.7],
    minHold: 2.5,
    heavySpacing: 4.5,
    maxInFlight: 2,
    aimError: 4.5,
    missChance: 0.05,
    rangingShots: 1,
    windFactor: 1.0,
    leadFactor: 0.95,
    rethink: 0.25,
    range: [38, 60],
    strafe: 1.0,
    reposition: [0.6, 1.2],
    heavyBias: 0.65,
  }),
});
/** Older name kept so existing imports keep working. */
export const LIVE_BOT_SKILL = LIVE_OPPONENT_TUNING;

/** The shells an opponent of `difficulty` carries (used for the roster so the sim enforces it too). */
export function liveOpponentKit(difficulty) {
  const row = LIVE_OPPONENT_TUNING[difficulty] || LIVE_OPPONENT_TUNING.normal;
  return row.weapons ? row.weapons.slice() : WEAPON_ORDER.slice();
}

/** Range bands where each weapon is worth firing (metres, horizontal). */
export const WEAPON_RANGE = Object.freeze({
  standard: [6, 120],
  cluster: [24, 110],
  buster: [10, 90],
  napalm: [12, 100],
  railgun: [8, 140],
});
export const isHeavyShell = (id) => (LIVE_COOLDOWNS[id] || 0) >= HEAVY_RELOAD;

export class LiveBot {
  constructor(seat, difficulty = "normal", seed = 1) {
    this.seat = seat;
    this.difficulty = LIVE_OPPONENT_TUNING[difficulty] ? difficulty : "normal";
    this.skill = LIVE_OPPONENT_TUNING[this.difficulty];
    this.rng = mulberry32(hashSeed(seed >>> 0, 0x1ec0 + seat * 977));
    const r = this.rng;
    // Seeded personality: every opponent paces, aims and picks shells a little differently.
    this.persona = {
      gapScale: 1 + r() * 0.3, // never quicker than the table's shortest gap
      reactScale: 0.9 + r() * 0.3,
      aimScale: 0.9 + r() * 0.25,
      heavyBias: clamp(this.skill.heavyBias + (r() - 0.5) * 0.3, 0, 1),
      rangeShift: (r() - 0.5) * 8,
      strafeScale: 0.85 + r() * 0.3,
    };
    this.strafeDir = r() < 0.5 ? 1 : -1;
    this.nextStrafeFlip = 3 + r() * 4;
    this.thinkAt = 0;
    this.plan = null; // cached aim solution
    this.stuckFor = 0;
    this.escape = null; // { dx, dz, until }
    this.passive = false; // tests: drive but never fire
    // Firing state.
    this.engagedSeat = -1;
    this.engageReadyAt = Infinity;
    this.shotsAtTarget = 0;
    this.nextShotAt = 0;
    this.lastShotAt = -Infinity;
    this.lastHeavyAt = -Infinity;
    this.held = null; // shell currently selected
    this.heldSince = -Infinity;
    this.switchReadyAt = 0;
    this.repositionUntil = 0;
    this.radialJitter = 0;
  }

  _between([lo, hi]) {
    return lo + (hi - lo) * this.rng();
  }

  /** Returns this tick's input for `sim` (a LiveSim). */
  think(sim) {
    const me = sim.tanks[this.seat];
    if (!me || !me.alive || sim.phase === "ended") return null;
    const now = sim.time;
    const enemies = sim.tanks.filter((t) => t.alive && sim.isOpponent(me, t));
    if (!enemies.length) return { mx: 0, mz: 0 };
    let target = enemies[0];
    let best = Infinity;
    for (const e of enemies) {
      const d = Math.hypot(e.x - me.x, e.z - me.z) + (e.hp / Math.max(1, e.maxHp)) * 12; // finish weak tanks first
      if (d < best) {
        best = d;
        target = e;
      }
    }
    const dist = Math.hypot(target.x - me.x, target.z - me.z) || 1;
    const [mx, mz] = sim.phase === "live" ? this._move(sim, me, target, dist, now) : [0, 0];
    const { plan, fire } = this._fireLogic(sim, me, target, dist, now);
    return plan ? { mx, mz, yaw: plan.yawDeg, pitch: plan.pitchDeg, power: plan.powerPct, fire } : { mx, mz, fire: null };
  }

  // ---- Movement ------------------------------------------------------------------------------------------------
  _move(sim, me, target, dist, now) {
    const ux = (target.x - me.x) / dist;
    const uz = (target.z - me.z) / dist;
    if (now >= this.nextStrafeFlip) {
      this.strafeDir = -this.strafeDir;
      this.nextStrafeFlip = now + 3 + this.rng() * 5;
    }
    const lo = this.skill.range[0] + this.persona.rangeShift;
    const hi = this.skill.range[1] + this.persona.rangeShift;
    const repositioning = now < this.repositionUntil;
    let radial = dist > hi ? 1 : dist < lo ? -0.8 : (this.rng() - 0.5) * 0.2;
    if (repositioning) radial += this.radialJitter;
    const strafe = this.skill.strafe * this.persona.strafeScale * (repositioning ? 1.5 : 1);
    let mx = ux * radial + -uz * this.strafeDir * strafe;
    let mz = uz * radial + ux * this.strafeDir * strafe;

    // Canyon storm: get into the calm air (with a margin) as soon as it is announced.
    const p = sim.pressureInfo();
    if (p.phase !== "calm") {
      const cx = p.zoneCenter[0] - me.x;
      const cz = p.zoneCenter[1] - me.z;
      const cd = Math.hypot(cx, cz) || 1;
      const r = p.zoneRadius != null ? p.zoneRadius : sim.zoneRadius() || 60;
      const urgency = p.active ? clamp((cd - (r - 10)) / 10, 0, 1.5) : clamp((cd - 40) / 30, 0, 1);
      mx += (cx / cd) * urgency * 2;
      mz += (cz / cd) * urgency * 2;
    }

    // Rust water / magma: never drive toward low ground. Pick the safe heading closest to the wanted one.
    const arena = sim.terrain.arena;
    if (arena.waterY != null && arena.hazardWater !== "ice") {
      const danger = arena.waterY + 1.0;
      const unsafe = (hx, hz) => {
        for (const d of [3, 6, 10]) if (sim.terrain.sampleHeight(me.x + hx * d, me.z + hz * d) <= danger) return true;
        return false;
      };
      const m = Math.hypot(mx, mz);
      if (sim.terrain.sampleHeight(me.x, me.z) <= danger) {
        // Already low: head for the closest high ground (16 headings, 8 m out), ignoring the fight.
        let bestA = 0;
        let bestH = -Infinity;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * Math.PI * 2;
          const h = Math.min(sim.terrain.sampleHeight(me.x + Math.cos(a) * 5, me.z + Math.sin(a) * 5), sim.terrain.sampleHeight(me.x + Math.cos(a) * 9, me.z + Math.sin(a) * 9));
          if (h > bestH) {
            bestH = h;
            bestA = a;
          }
        }
        mx = Math.cos(bestA);
        mz = Math.sin(bestA);
      } else if (m > 0.05 && unsafe(mx / m, mz / m)) {
        const want = Math.atan2(mz, mx);
        let pick = null;
        for (let k = 1; k <= 8 && pick == null; k++) {
          for (const s of [1, -1]) {
            const a = want + s * k * (Math.PI / 8);
            if (!unsafe(Math.cos(a), Math.sin(a))) {
              pick = a;
              break;
            }
          }
        }
        if (pick != null) {
          mx = Math.cos(pick) * m;
          mz = Math.sin(pick) * m;
        } else {
          mx = 0;
          mz = 0;
        }
      }
    }

    // Stuck against a wall or tank: back out in a random direction for a moment.
    const wantMove = Math.hypot(mx, mz) > 0.2;
    if (wantMove && (me.speed || 0) < 0.6) this.stuckFor += LIVE_DT;
    else this.stuckFor = 0;
    if (this.stuckFor > 1.0) {
      const a = this.rng() * Math.PI * 2;
      this.escape = { dx: Math.cos(a), dz: Math.sin(a), until: now + 1.2 };
      this.stuckFor = 0;
    }
    if (this.escape && now < this.escape.until) {
      mx = this.escape.dx;
      mz = this.escape.dz;
    }
    const m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
    }
    return [mx, mz];
  }

  // ---- Aim + fire ----------------------------------------------------------------------------------------------
  _kit(sim, me) {
    const allowed = sim.allowedWeapons[me.seat];
    const own = this.skill.weapons;
    const kit = allowed.filter((id) => !own || own.includes(id));
    return kit.length ? kit : allowed.slice(0, 1);
  }

  _inRange(id, dist) {
    const band = WEAPON_RANGE[id] || [0, 999];
    return dist >= band[0] && dist <= band[1];
  }

  /** Own shells still in the air (cluster bomblets count with their parent: only whole shells are counted). */
  _inFlight(sim, me) {
    let n = 0;
    for (const p of sim.projectiles) if (p.active && p.ownerSeat === me.seat && !p.isSubmunition) n++;
    return n;
  }

  /** Decide which shell to hold. Changing shell starts the switch delay. */
  _chooseShell(sim, me, dist, now) {
    const kit = this._kit(sim, me);
    const held = this.held;
    const heldOk = held && kit.includes(held) && this._inRange(held, dist) && !(this.plan && this.plan.weaponId === held && !this.plan.reachable);
    if (heldOk && now < this.heldSince + this.skill.minHold) return; // committed to this shell for now
    const heavyOk = now - this.lastHeavyAt >= this.skill.heavySpacing;
    const ready = (id) => (me.liveCd[id] || 0) <= 0.3;
    const cands = kit.filter((id) => this._inRange(id, dist) && ready(id) && (!isHeavyShell(id) || heavyOk));
    let pick;
    if (!cands.length) pick = heldOk ? held : kit.includes("standard") ? "standard" : kit[0];
    else if (heldOk && cands.includes(held) && this.rng() < 0.6) pick = held; // happy with what it has
    else {
      const heavies = cands.filter(isHeavyShell);
      if (heavies.length && this.rng() < this.persona.heavyBias) pick = heavies[Math.floor(this.rng() * heavies.length)];
      else {
        const light = cands.filter((id) => !isHeavyShell(id));
        pick = light.length ? light[Math.floor(this.rng() * light.length)] : cands[0];
      }
    }
    if (pick !== held) {
      this.held = pick;
      this.heldSince = now;
      this.switchReadyAt = held == null ? now : now + this._between(this.skill.switchDelay);
      this.plan = null;
    }
  }

  _fireLogic(sim, me, target, dist, now) {
    const live = sim.phase === "live";
    // A new target (or the first one) starts a new engagement: spot, range and aim before the first shot.
    if (live && target.seat !== this.engagedSeat) {
      this.engagedSeat = target.seat;
      this.engageReadyAt = now + this._between(this.skill.firstShot) * this.persona.reactScale;
      this.shotsAtTarget = 0;
      this.plan = null;
    }
    if (live && now >= this.thinkAt) this._chooseShell(sim, me, dist, now);
    if (!this.held) this.held = this._kit(sim, me).includes("standard") ? "standard" : this._kit(sim, me)[0];
    if (now >= this.thinkAt || !this.plan || this.plan.weaponId !== this.held) {
      this.thinkAt = now + this.skill.rethink;
      this.plan = this._aim(sim, me, target, this.held);
    }
    const plan = this.plan;
    let fire = null;
    const id = this.held;
    if (
      plan && !this.passive && live &&
      now >= this.engageReadyAt && now >= this.nextShotAt && now >= this.switchReadyAt &&
      plan.reachable && plan.weaponId === id && sim.canFire(me, id) &&
      (!isHeavyShell(id) || now - this.lastHeavyAt >= this.skill.heavySpacing) &&
      this._inFlight(sim, me) < this.skill.maxInFlight
    ) {
      fire = id;
      this.lastShotAt = now;
      if (isHeavyShell(id)) this.lastHeavyAt = now;
      this.shotsAtTarget += 1;
      const [g0, g1] = this.skill.gap;
      this.nextShotAt = now + Math.max(g0, (g0 + (g1 - g0) * this.rng()) * this.persona.gapScale);
      // Move after firing: new sideways direction half the time, a little in or out.
      this.repositionUntil = now + this._between(this.skill.reposition);
      if (this.rng() < 0.5) this.strafeDir = -this.strafeDir;
      this.radialJitter = (this.rng() - 0.5) * 0.8;
      this.plan = null; // fresh solution (and fresh aim error) for the next shot
      this.thinkAt = now; // re-pick a shell next tick (the minimum hold still applies)
    }
    return { plan, fire };
  }

  _aim(sim, me, target, weaponId) {
    const s = this.skill;
    let pitch = weaponId === "railgun" ? 14 + this.rng() * 8 : 30 + this.rng() * 14;
    const ranging = s.rangingShots > 0 ? 1 + 0.6 * Math.max(0, s.rangingShots - this.shotsAtTarget) / s.rangingShots : 1;
    const miss = this.rng() < s.missChance ? 2.2 : 1;
    const err = s.aimError * this.persona.aimScale * ranging * miss * (0.4 + this.rng() * 0.8);
    const ea = this.rng() * Math.PI * 2;
    const solve = (p) => {
      // Lead: where the target will be when the shell arrives (two refinement passes).
      let px = target.x;
      let pz = target.z;
      let sol = null;
      for (let i = 0; i < 2; i++) {
        const aim = { x: px + Math.cos(ea) * err, z: pz + Math.sin(ea) * err };
        aim.y = sim.terrain.sampleHeight(aim.x, aim.z) + 0.8;
        sol = solveLiveShot(me, aim, weaponId, p, sim.windVec, s.windFactor);
        const lead = sol.flightTime * s.leadFactor;
        px = target.x + (target.vx || 0) * lead;
        pz = target.z + (target.vz || 0) * lead;
      }
      return sol;
    };
    let sol = solve(pitch);
    if (!sol.reachable) sol = solve((pitch = 45)); // steeper lob before giving up on this shell
    return { ...sol, weaponId };
  }
}
