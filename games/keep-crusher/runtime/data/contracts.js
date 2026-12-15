/**
 * Keep Crusher — High-Stakes Royal Siege Contracts (Mutators for 2.5x Crown Gold)
 */

export const ROYAL_CONTRACTS = [
  {
    id: 'none',
    name: 'Standard Royal Warrant',
    subtitle: 'Normal battle conditions',
    description: 'Standard wind, full quiver, standard Crown Gold payout.',
    goldMultiplier: 1.0,
    windMultiplier: 1.0,
    ammoPenalty: 0,
    barrelVolatility: 1.0,
    keystoneOnlyBonus: false
  },
  {
    id: 'hurricane_crosswind',
    name: 'Hurricane Crosswind',
    subtitle: '2.5x Crown Gold • Gale-Force Gusts',
    description: 'Fierce shifting crosswinds buffet airborne ordnance. Read the wind pennant carefully!',
    goldMultiplier: 2.5,
    windMultiplier: 2.6,
    ammoPenalty: 0,
    barrelVolatility: 1.0,
    keystoneOnlyBonus: false
  },
  {
    id: 'powder_volatility',
    name: 'Powder-Town Volatility',
    subtitle: '2.5x Crown Gold • 1.5x Blast Chain Reactions, -1 Quiver Slot',
    description: 'Every Alchemist Barrel packs 50% larger shockwaves, but your siege crew carries 1 fewer shot.',
    goldMultiplier: 2.5,
    windMultiplier: 1.25,
    ammoPenalty: 1,
    barrelVolatility: 1.5,
    keystoneOnlyBonus: false
  },
  {
    id: 'keystone_challenge',
    name: 'Master Engineer Snipe',
    subtitle: '2.5x Crown Gold • Minimal Quiver Precision',
    description: 'Quiver reduced to 3 precision shots max — snipe load-bearing keystones for domino collapses!',
    goldMultiplier: 2.5,
    windMultiplier: 1.15,
    maxAmmoCap: 3,
    ammoPenalty: 0,
    barrelVolatility: 1.1,
    keystoneOnlyBonus: true
  }
];
