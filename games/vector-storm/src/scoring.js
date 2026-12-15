// Score, multiplier and combo-chain rules (pure).
export const MULT_CAP = 99;
/** geoms needed to climb from multiplier m to m+1 */
export const geomsNeeded = (m) => 2 + Math.floor(m / 10);

export function newScore() {
  return { score: 0, mult: 1, prog: 0, chain: 0, chainT: 0, bestChain: 0, maxMult: 1, geoms: 0, multHoldT: 0 };
}

/** Collect geoms; returns number of multiplier steps gained. */
export function addGeoms(s, n) {
  let up = 0;
  s.geoms += n; s.prog += n;
  while (s.mult < MULT_CAP && s.prog >= geomsNeeded(s.mult)) { s.prog -= geomsNeeded(s.mult); s.mult++; up++; }
  if (s.mult >= MULT_CAP) s.prog = 0;
  if (s.mult > s.maxMult) s.maxMult = s.mult;
  return up;
}

/** Register a kill: bumps the chain and returns points awarded (already added to score). */
export function addKill(s, base, scoreMul = 1, chainWindow = 1.6) {
  s.chain++; s.chainT = chainWindow; if (s.chain > s.bestChain) s.bestChain = s.chain;
  const chainBonus = 1 + Math.min(s.chain, 40) * 0.025;
  const pts = Math.round(base * s.mult * chainBonus * scoreMul);
  s.score += pts;
  return pts;
}

export function tickChain(s, dt) {
  if (s.chainT > 0) { s.chainT -= dt; if (s.chainT <= 0) { s.chain = 0; s.chainT = 0; } }
  if (s.mult >= 10) s.multHoldT += dt; else s.multHoldT = 0;
}

/** Death: multiplier falls (keepFrac of it survives, e.g. Chain Keeper). */
export function loseLife(s, keepFrac = 0) {
  s.mult = Math.max(1, Math.floor(s.mult * Math.min(1, keepFrac)));
  s.prog = 0; s.chain = 0; s.chainT = 0; s.multHoldT = 0;
}
