/**
 * Crater Kings — terrain hazards shared by the client, the local dev server and the Cloudflare worker
 * (`runtime/sim/hazards.js`, v12). Pure + deterministic: no Math.random, no wall clock.
 *
 *  FALL DAMAGE  — a tank that drops because the ground under it was blown away (buster pit, any crater, terrain
 *                 collapse) or because it was knocked off a ledge takes damage scaled by the real height lost on
 *                 the live (deformed) heightfield. Sliding down an ordinary slope is not a fall: the slope
 *                 allowance subtracts FALL.slopeAllowance × horizontal travel from the drop. Small hops are free
 *                 (FALL.freeMeters) and every fall is capped (FALL.maxDamage) so normal terrain never one-shots.
 *                 Only computed in MatchSim._settleAndSlideTanks3D (after impacts) — never on spawn, respawn,
 *                 driving or the unstuck crawl.
 *
 *  RUST         — a tank whose hull sits in the oasis water (`arena.hazardWater === "water"`) accumulates
 *                 "exposure" game-seconds. Each of the tank's OWN turns (the volley it acts in — every volley in
 *                 simultaneous modes) advances its hazard clock by RUST.secondsPerVolley, applied after its move,
 *                 so a warned tank always gets a full turn to drive out before damage starts. After RUST.graceSeconds the hull takes escalating damage per second
 *                 (integrated exactly, so the result does not depend on step size). Out of the water the
 *                 exposure decays at RUST.decayPerSecond. Ice (snow) and magma (volcanic, its own hazard) do
 *                 not rust.
 */

export const FALL = Object.freeze({
  // Tuned on measured drops (scratch fallprobe, 3 arenas × 6 seeds × 10 spots): standard shell under a tank
  // drops it 2.8–4.6 m (free), napalm/railgun ≤ 3 m (free), a buster pit 10–15 m (→ 14–25 dmg).
  freeMeters: 4.5, // drops up to this are free (ridges, crater rims, rim slumps, standard-shell craters)
  dmgPerMeter: 2.6, // per metre beyond the free threshold
  slopeAllowance: 0.75, // metres of descent forgiven per metre travelled sideways (sliding ≠ falling)
  maxDamage: 25, // hard cap per fall — never a one-shot from terrain (healthy tanks have ≥ 92 HP)
  armorReducePerTier: 0.03, // armor tier 5 → -12 % (stays inside the stat ceiling: total cap 12 %)
  armorReduceCap: 0.12,
});

export const RUST = Object.freeze({
  secondsPerVolley: 4.0, // hazard game-clock advanced per own turn (deterministic, no wall clock)
  graceSeconds: 5.0, // in-water time before any damage — the HUD warns during the grace period
  baseDps: 1.5, // damage/s the moment grace expires
  rampDps: 0.5, // extra damage/s for every second past grace (escalating)
  maxDps: 6.0,
  decayPerSecond: 1.5, // exposure lost per second out of the water
  maxExposure: 30.0,
  fullMeterSeconds: 15.0, // exposure that renders as a fully rusted hull (meter = exposure / this)
  submergeDepth: 0.25, // ground under the tank must be this far below the water surface
});

/** Damage for a fall: `dropM` metres lost vertically, `horizM` metres travelled sideways, armor tier 1..5. */
export function fallDamageFor(dropM, horizM = 0, armorTier = 1) {
  const effective = Math.max(0, dropM - FALL.slopeAllowance * Math.max(0, horizM));
  const over = effective - FALL.freeMeters;
  if (!(over > 0)) return 0;
  const reduce = Math.min(FALL.armorReduceCap, Math.max(0, (Math.max(1, armorTier) - 1) * FALL.armorReducePerTier));
  const raw = over * FALL.dmgPerMeter * (1 - reduce);
  return Math.min(FALL.maxDamage, Math.round(raw)); // sub-1 HP falls round to 0 (no "-0/-1" noise)
}

/** ∫ damage-rate dt for exposure going from e0 to e1 (both in water), exact for the piecewise-linear DPS curve. */
function rustDamageIntegral(e0, e1) {
  const a = Math.max(e0, RUST.graceSeconds);
  if (!(e1 > a)) return 0;
  // dps(e) = min(maxDps, base + ramp·(e − grace)); saturates at eSat
  const eSat = RUST.graceSeconds + (RUST.maxDps - RUST.baseDps) / RUST.rampDps;
  let dmg = 0;
  const linEnd = Math.min(e1, eSat);
  if (linEnd > a) {
    const u0 = a - RUST.graceSeconds;
    const u1 = linEnd - RUST.graceSeconds;
    dmg += RUST.baseDps * (u1 - u0) + 0.5 * RUST.rampDps * (u1 * u1 - u0 * u0);
  }
  const satStart = Math.max(a, eSat);
  if (e1 > satStart) dmg += RUST.maxDps * (e1 - satStart);
  return dmg;
}

/**
 * Advance one tank's rust state by `dt` hazard-seconds. `carry` keeps fractional damage so totals are exact.
 * Returns { exposure, carry, dmg (integer HP to remove), warning (in water, still inside grace) }.
 */
export function stepRust(state, inWater, dt) {
  const e0 = Math.max(0, Number(state?.exposure) || 0);
  let carry = Number(state?.carry) || 0;
  if (!inWater) {
    const e1 = Math.max(0, e0 - RUST.decayPerSecond * dt);
    return { exposure: e1, carry: e1 > 0 ? carry : 0, dmg: 0, warning: false };
  }
  const e1 = Math.min(RUST.maxExposure, e0 + dt);
  const exact = rustDamageIntegral(e0, e0 + dt) + carry;
  const dmg = Math.floor(exact + 1e-9);
  carry = exact - dmg;
  return { exposure: e1, carry, dmg, warning: e1 < RUST.graceSeconds };
}

/** Total rust damage for `seconds` continuously in water from a dry start (selftests & tooling). */
export function rustDamageForSeconds(seconds) {
  return Math.floor(rustDamageIntegral(0, seconds) + 1e-9);
}

export function rustMeter(exposure) {
  return Math.max(0, Math.min(1, (Number(exposure) || 0) / RUST.fullMeterSeconds));
}

/** Does `arena` have rusting water, and is a tank grounded at `groundY` submerged in it? */
export function isTankInRustWater(arena, groundY) {
  if (!arena || arena.hazardWater !== "water" || arena.waterY == null) return false;
  return groundY <= arena.waterY - RUST.submergeDepth;
}

/**
 * CANYON STORM (end-game pressure). Owner rules 2026-12-16: "do not end games early … should be complete destruction",
 * then "soften the storm" (no equal drain, no mass wipe). A match ends ONLY when one tank (free-for-all) or one team
 * is left, or on mutual destruction in the same volley (draw). There is no volley / round cap and no hull-lead,
 * damage-dealt or standoff tiebreak. To guarantee every match still finishes, a SAFE ZONE closes in:
 *  - after the mode's old cap (`after` = 6 volleys in simultaneous modes, 8 rounds in turn-based modes) a circle
 *    appears around a fixed dry point nearest the arena centre (equidistant from the spawn sides), just wide enough
 *    (`startMargin`) to hold every living tank, and shrinks by `shrinkPerStage` metres every storm volley/round
 *    (slower than the slowest tank's 11 m move, so anyone who keeps driving inward stays safe);
 *  - ONLY tanks outside the circle at the end of a storm volley (turn-based: when the round ends) lose hull:
 *    `stagePct[stage-1]` % of their own max hull, ×(1 + depth outside / `depthForDouble`, at most ×2) — so the tank
 *    farthest out is hurt most and dies first; inside the circle nothing happens;
 *  - the circle stops shrinking at `minRadius` (room to fight). From then on, if every tank made it inside, the ONE
 *    tank farthest from the eye takes the stage's base hull loss instead (ties to the centimetre share it) — so
 *    camping at the edge never pays, the storm never wipes everyone at once, and progress is still guaranteed;
 *  - shells fired during the storm hit a little harder (+`shellBoostPerStage` per stage, capped).
 * Bound: the circle is at its minimum by stage ceil((maxRadius − minRadius) / shrinkPerStage) ≤ `stagePct.length`;
 * the last step is 100 %, and from then every storm volley/round destroys at least one tank, so an N-tank match is
 * decided by volley/round `after + stagePct.length + (N − 2)`. In practice it is fought out long before then. Pure function of positions + the volley/round number → identical in the
 * local sim and the room server.
 */
export const PRESSURE = Object.freeze({
  stagePct: Object.freeze([3, 5, 8, 12, 16, 20, 25, 30, 40, 50, 65, 80, 100]),
  shrinkPerStage: 10, // metres per storm volley/round (slowest chassis drives 11 m)
  minRadius: 15, // the circle never gets smaller than this
  startMargin: 6, // first circle = farthest living tank + this, so nobody is outside when it appears
  minStartRadius: 30,
  maxRadius: 128, // covers the whole drivable area (corner ≈ 120 m from the centre)
  depthForDouble: 25, // metres outside the circle at which the damage doubles (cap ×2)
  shellBoostPerStage: 0.1, // shell damage +10 % per storm stage …
  shellBoostMax: 0.5, // … up to +50 %
});

/** Storm stage for volley/round `index` (1-based) when the storm starts after `after`: 0 = no storm yet. */
export function pressureStage(index, after) {
  return Math.max(0, (Number(index) || 0) - (Number(after) || 0));
}

/** Base % of max hull lost by a tank just outside the circle at storm `stage` (0 → 0, capped at the last step). */
export function pressureDamagePct(stage) {
  if (!(stage > 0)) return 0;
  return PRESSURE.stagePct[Math.min(PRESSURE.stagePct.length, Math.floor(stage)) - 1];
}

/** Starting radius of the circle given the farthest living tank's distance from the centre. */
export function zoneStartRadius(farthestDist) {
  const r = (Number(farthestDist) || 0) + PRESSURE.startMargin;
  return Math.min(PRESSURE.maxRadius, Math.max(PRESSURE.minStartRadius, r));
}

/** Circle radius enforced at the end of storm `stage` (stage 0 → the starting radius). */
export function zoneRadiusAt(startRadius, stage) {
  return Math.max(PRESSURE.minRadius, startRadius - PRESSURE.shrinkPerStage * Math.max(0, Math.floor(stage)));
}

/**
 * Integer hull loss for a tank `dist` metres from the centre at storm `stage` with circle radius `radius`.
 * 0 inside the circle; outside: base % × (1 + depth / depthForDouble, ≤ ×2), rounded up.
 */
export function zoneDamageFor(maxHp, stage, dist, radius) {
  const pct = pressureDamagePct(stage);
  if (pct <= 0) return 0;
  const depth = (Number(dist) || 0) - (Number(radius) || 0);
  if (!(depth > 0)) return 0;
  const m = Math.max(1, Number(maxHp) || 100);
  const factor = 1 + Math.min(1, Math.max(0, depth) / PRESSURE.depthForDouble);
  return Math.ceil((m * pct * factor) / 100);
}

/** Integer hull loss for the farthest tank once the circle is at its minimum and nobody is outside. */
export function eyeDamageFor(maxHp, stage) {
  const pct = pressureDamagePct(stage);
  return pct > 0 ? Math.ceil((Math.max(1, Number(maxHp) || 100) * pct) / 100) : 0;
}

/** Damage multiplier for shells fired during storm `stage`. */
export function pressureShellMult(stage) {
  if (!(stage > 0)) return 1;
  return 1 + Math.min(PRESSURE.shellBoostMax, PRESSURE.shellBoostPerStage * Math.floor(stage));
}
