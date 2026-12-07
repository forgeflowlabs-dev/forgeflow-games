// Upgrade draft + derived player stats (pure).
import { CARDS, CARD_BY_ID, RARITY_WEIGHT, SHIPS } from "./data.js";
import { RNG } from "./util.js";

const shipById = (id) => SHIPS.find((s) => s.id === id) || SHIPS[0];

/** Draw `n` distinct cards the player can still take. Deterministic for a given rng. */
export function drawCards(rng, picks, n = 3, wave = 1) {
  const pool = CARDS.filter((c) => (picks[c.id] || 0) < c.max);
  const out = [];
  const taken = new Set();
  // guarantee variety: try not to show 3 of the same category
  for (let i = 0; i < n && taken.size < pool.length; i++) {
    const catCount = {};
    for (const o of out) catCount[o.cat] = (catCount[o.cat] || 0) + 1;
    const cand = pool.filter((c) => !taken.has(c.id));
    const pickRow = rng.weighted(cand, (c) => {
      let w = RARITY_WEIGHT[c.rarity];
      if (c.rarity === "epic" && wave < 4) w *= 0.25;
      if (catCount[c.cat]) w *= 0.45;
      if ((picks[c.id] || 0) > 0) w *= 1.25;   // building on a theme is rewarded
      return w;
    });
    taken.add(pickRow.id); out.push(pickRow);
  }
  return out.map((c) => ({ id: c.id, level: (picks[c.id] || 0) + 1 }));
}

export function pickCard(picks, id) {
  const c = CARD_BY_ID[id]; if (!c) return false;
  if ((picks[id] || 0) >= c.max) return false;
  picks[id] = (picks[id] || 0) + 1; return true;
}

/** Effective player stats from ship + picks (+ difficulty/mutator mods). */
export function computeStats(shipId, picks, mods = {}) {
  const sh = shipById(shipId), L = (id) => picks[id] || 0;
  const st = {
    speed: sh.speed * (1 + 0.08 * L("thrusters")) * (mods.speed || 1),
    fireRate: sh.fire * (1 + 0.18 * L("rapid")),
    dmg: sh.dmg * (1 + 0.35 * L("heavy")) * (mods.dmg || 1),
    bspeed: sh.bspeed,
    bsize: sh.bsize * (1 + 0.12 * L("heavy")),
    shots: 1 + 2 * L("spread"),
    fan: L("spread") ? 0.13 + 0.05 * L("spread") : 0,
    pierce: (sh.startPierce || 0) + L("pierce"),
    homing: L("homing"),
    ricochet: L("ricochet"),
    drones: L("drones"),
    chainJumps: L("chain") ? 2 + L("chain") : 0,
    chainChance: L("chain") ? 0.22 + 0.06 * L("chain") : 0,
    rear: L("rear"),
    overdriveCd: L("overdrive") ? Math.max(6, 14 - 2 * L("overdrive")) : 0,
    overdriveDur: 4,
    shieldCd: L("shield") ? Math.max(8, 26 - 6 * L("shield")) : 0,
    magnet: 120 + 90 * L("magnet"),
    abilityCd: sh.abilityCd * (1 - 0.18 * L("afterburn")),
    lastStand: L("laststand"),
    bombType: L("singularity") ? "singularity" : L("emp") ? "emp" : L("cluster") ? "cluster" : "nova",
    bombRadius: 1 + 0.25 * L("munitions"),
    bombCoreKills: L("bombcore") ? Math.max(40, 90 - 25 * L("bombcore")) : 0,
    chainWindow: 1.6 + 0.6 * L("keeper"),
    keepFrac: 0.25 * L("keeper"),
    geomLuck: 0.4 * L("prospector"),
    hull: sh.hull,
  };
  return st;
}

/** Instant effects when a card is first taken (lives / bombs). Returns {lives,bombs}. */
export function instantEffect(id) {
  if (id === "plating") return { lives: 1, bombs: 0 };
  if (id === "munitions") return { lives: 0, bombs: 2 };
  return { lives: 0, bombs: 0 };
}
export { RNG };
