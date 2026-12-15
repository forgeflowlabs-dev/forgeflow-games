/**
 * Crater Kings — v12 economy & power-curve config (`runtime/sim/economy.js`). ONE place for every gold number,
 * every price and the upgrade stat ceiling. Pure (no DOM / storage) so node selftests and the econ harness
 * (`runtime/sim/economy.selftest.mjs`) can drive it.
 *
 * Root causes fixed (see REVIEW_ECONOMY_2026-12-08.md):
 *  - wins paid 115–240G base + uncapped damage/hit/kill gold + speed bonus + streak bonus up to +75 %
 *    (a normal-bot win measured ~390–550G) while a full tank cost ~5.9kG;
 *  - campaign missions repaid their full bounty (up to 900G) on every replay; the tutorial repaid 100G every time;
 *  - gold crates paid twice (65G on pickup AND 55G per crate of any kind on a win);
 *  - upgrades stacked multiplicatively with class + perks (maxed Colossus: 237 HP, ×1.60 damage, -17 % splash)
 *    and the round-cap tiebreak compared ABSOLUTE HP, so a maxed tank won stalemates without firing.
 */

export const ECONOMY_VERSION = 2;

export const ECONOMY = Object.freeze({
  startingGold: 150, // enough for the first upgrade right away (keep early game fun)

  // ── Match payouts (solo / campaign / contract vs bots; online rooms pay nothing — see `online`) ──
  win: Object.freeze({ easy: 35, normal: 60, hard: 90 }),
  loss: 15, // losing still pays a little …
  draw: 25,
  minVolleysForPay: 2, // … but only for a match actually played (≥ 2 volleys); forfeits / abandons pay 0
  perf: Object.freeze({
    damageRate: 0.1, // G per HP of opponent damage
    damageCap: 25,
    killGold: 8,
    killCap: 16,
    directHitGold: 2,
    directHitCap: 8,
  }),
  crateGold: 15, // per gold crate, paid at match settlement only (never on pickup)
  crateCapPerMatch: 2,
  streak: Object.freeze({ perWin: 0.05, cap: 0.2 }), // +5 % per consecutive win beyond the first, max +20 %
  bountyPerkBonus: 0.1, // Warlord War-Bonds perk: +10 % (was +30 %, compounding)
  matchCap: 180, // hard per-match cap (first campaign clears / first contract clears exempt, see below)

  // ── Anti-farm ──
  daily: Object.freeze({ fullPayMatches: 10, afterFactor: 0.25 }), // 11th+ paid bot match of the local day: ×0.25
  campaignFirstClearBonus: Object.freeze({ op_1: 60, op_2: 90, op_3: 120, op_4: 160, op_5: 200, op_6: 300 }),
  campaignReplayBountyFactor: 0, // replays pay like a normal-difficulty win, no mission bounty
  contractFirstClearBonus: 120, // once per contract id
  tutorialRewardOnce: 75,

  // ── Online ──
  online: Object.freeze({
    pays: false, // there is no server-side wallet; gold is a local career currency only
    // "equalized": RoomAuthority builds every online tank from the same base stats (seat specs carry no
    // upgrade fields — a client cannot inject them). Alternatives considered: tier brackets (empty queues with
    // few players) and capped upgrade effect (still a paid edge). See REVIEW_ECONOMY_2026-12-08.md.
    upgradePolicy: "equalized",
  }),
});

// ── Prices (old prices in comments) ──
export const UPGRADE_COSTS = Object.freeze({
  armor: Object.freeze([0, 80, 170, 300, 480]), // was [0,140,260,420,650]
  cannon: Object.freeze([0, 90, 190, 330, 520]), // was [0,160,290,460,700]
  engine: Object.freeze([0, 60, 130, 230, 360]), // was [0,120,220,360,540]
  systems: Object.freeze([0, 70, 150, 270, 430]), // was [0,150,280,440,660]
});
export const CLASS_COSTS = Object.freeze({ bastion: 0, specter: 450, colossus: 800 }); // was 260 / 480
export const PERK_COSTS = Object.freeze({ vampiric_salvage: 420, seismic_shock: 380, bounty_hunter: 300 }); // was 180/220/200
export const WEAPON_COSTS = Object.freeze({ napalm: 260, railgun: 480 }); // was 180 / 320

// ── Upgrade stat tables (per level 1..5) — gentler than v11 ──
export const UPGRADE_STATS = Object.freeze({
  armor: Object.freeze({ hp: [100, 107, 114, 121, 128], dmgResist: [0, 0.02, 0.04, 0.06, 0.08] }),
  cannon: Object.freeze({ dmgMult: [1.0, 1.035, 1.07, 1.105, 1.14], speedMult: [1.0, 1.01, 1.02, 1.03, 1.04] }),
  engine: Object.freeze({ fuel: [16, 17, 18, 19.5, 21], climbBonus: [0, 0.04, 0.08, 0.12, 0.15] }),
  systems: Object.freeze({ splashMult: [1.0, 1.025, 1.05, 1.075, 1.1], kitCharges: [1, 1, 1, 2, 2] }),
});

// ── Hard stat ceiling (applied after class × upgrade × perk stacking) ──
// Soft-saturating: small bonuses pass through almost unchanged, big stacks approach the ceiling and can never
// exceed it. ceiling(x) = 1 + (C−1)·tanh((x−1)/(C−1)) for x ≥ 1 (penalties below 1 are left as-is).
export const STAT_CEILING = Object.freeze({
  hp: 1.38, // ×100 base HP → ≤ 138 HP (v11 maxed Colossus: 237)
  dmg: 1.22, // ≤ +22 % shell damage (v11: +60 %)
  splash: 1.2,
  dmgResistMax: 0.08, // hard cap (v11: 0.17)
  knockback: 1.6,
  fuelMeters: 28,
  vampiricPct: 0.12, // perk was 0.22
  powerIndexMax: 1.6, // effective-HP × damage, maxed vs fresh (v11 maxed Colossus: ≈ 4.6)
});

export function softCeiling(x, C) {
  if (!(x > 1)) return x;
  const k = C - 1;
  return 1 + k * Math.tanh((x - 1) / k);
}

/** v12 power index = (effective HP ratio) × (damage ratio). Fresh Bastion = 1.0. */
export function powerIndex(stats) {
  const ehp = (stats.maxHp / 100) / Math.max(0.5, 1 - (stats.dmgResist || 0) * 0.5);
  return ehp * (stats.dmgMult || 1);
}

/**
 * Build combat stats from upgrade levels, class and perks, with diminishing returns and the hard ceiling.
 * `levels` = { armor, cannon, engine, systems } (1..5), `cls` = TANK_CLASSES entry, `perks` = Set/array of ids.
 */
export function computeTankStats(levels, cls, perks = []) {
  const has = (id) => (perks instanceof Set ? perks.has(id) : perks.includes(id));
  const lv = (k) => Math.max(1, Math.min(5, Math.round(Number(levels?.[k]) || 1))) - 1;
  const A = UPGRADE_STATS.armor, Cn = UPGRADE_STATS.cannon, E = UPGRADE_STATS.engine, S = UPGRADE_STATS.systems;
  const c = cls || { hpMult: 1, dmgMult: 1, splashMult: 1, knockbackMult: 1, fuelMult: 1 };

  const hpRatio = softCeiling((A.hp[lv("armor")] / 100) * (c.hpMult || 1), STAT_CEILING.hp);
  let dmgMult = softCeiling(Cn.dmgMult[lv("cannon")] * (c.dmgMult || 1), STAT_CEILING.dmg);
  const splashMult = softCeiling(S.splashMult[lv("systems")] * (c.splashMult || 1), STAT_CEILING.splash);
  const dmgResist = Math.min(STAT_CEILING.dmgResistMax, A.dmgResist[lv("armor")]);
  const knockbackMult = Math.min(STAT_CEILING.knockback, (c.knockbackMult || 1) * (has("seismic_shock") ? 1.35 : 1));
  const fuelMax = Math.min(STAT_CEILING.fuelMeters, Math.round(E.fuel[lv("engine")] * (c.fuelMult || 1)));

  let stats = {
    maxHp: Math.round(100 * hpRatio),
    dmgResist,
    dmgMult,
    speedMult: Cn.speedMult[lv("cannon")],
    fuelMax,
    climbBonus: E.climbBonus[lv("engine")],
    splashMult,
    knockbackMult,
    vampiricPct: has("vampiric_salvage") ? STAT_CEILING.vampiricPct : 0,
    kitCharges: S.kitCharges[lv("systems")],
  };
  // Global ceiling on the combined HP × damage edge: if a stack still exceeds it, scale damage down.
  const pi = powerIndex(stats);
  if (pi > STAT_CEILING.powerIndexMax) {
    stats.dmgMult = Math.max(1, stats.dmgMult * (STAT_CEILING.powerIndexMax / pi));
  }
  return stats;
}

/** Local calendar day key used by the daily anti-farm counter. */
export function dayKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/**
 * v11 → v12 save conversion for banked gold. Items / upgrade levels / skins are kept (the new stat tables + ceiling
 * re-price their power automatically). Banked gold is converted by match-effort parity: v11 paid ≈ 5–6× more per
 * match, so everything above 300G is kept at 1:4. 4,000G → 1,225G (≈ 17 v12 matches of income).
 */
export function convertLegacyGold(oldGold) {
  const g = Math.max(0, Math.round(Number(oldGold) || 0));
  return Math.min(g, 300) + Math.floor(Math.max(0, g - 300) / 4);
}

/**
 * Pure payout calculator. Returns { lines:[{label,gold}], total, capped, dailyFactor }.
 * ctx: { won, isDraw, forfeited, volleysPlayed, difficulty, damageDealt, directHits, kills, goldCrates,
 *        streakAfter, hasBountyPerk, campaignMission, campaignFirstClear, contract, contractFirstClear,
 *        paidMatchesToday }
 */
export function computeMatchPayout(ctx) {
  const E = ECONOMY;
  const lines = [];
  if (ctx.forfeited || (ctx.volleysPlayed || 0) < E.minVolleysForPay) {
    lines.push({ label: ctx.forfeited ? "Forfeit — no payout" : "Match too short — no payout", gold: 0 });
    return { lines, total: 0, capped: false, dailyFactor: 1, base: 0 };
  }
  const diff = ctx.difficulty === "hard" || ctx.difficulty === "easy" ? ctx.difficulty : "normal";
  let base;
  if (ctx.won) {
    base = E.win[diff];
    lines.push({ label: `Victory (${diff.toUpperCase()} opposition)`, gold: base });
  } else if (ctx.isDraw) {
    base = E.draw;
    lines.push({ label: "Draw — field pay", gold: base });
  } else {
    base = E.loss;
    lines.push({ label: "Defeat — field pay", gold: base });
  }
  let sum = base;
  const P = E.perf;
  const dmgG = Math.min(P.damageCap, Math.round((ctx.damageDealt || 0) * P.damageRate));
  const killG = Math.min(P.killCap, (ctx.kills || 0) * P.killGold);
  const hitG = Math.min(P.directHitCap, (ctx.directHits || 0) * P.directHitGold);
  const perf = dmgG + killG + hitG;
  if (perf > 0) {
    lines.push({ label: `Combat performance (${ctx.damageDealt || 0} dmg · ${ctx.kills || 0} kills · ${ctx.directHits || 0} direct)`, gold: perf });
    sum += perf;
  }
  const crates = Math.min(E.crateCapPerMatch, ctx.goldCrates || 0);
  if (crates > 0) {
    lines.push({ label: `Gold crates (${crates}${(ctx.goldCrates || 0) > crates ? ` of ${ctx.goldCrates}, max ${E.crateCapPerMatch}` : ""})`, gold: crates * E.crateGold });
    sum += crates * E.crateGold;
  }
  if (ctx.won && (ctx.streakAfter || 0) >= 2) {
    const m = Math.min(E.streak.cap, (ctx.streakAfter - 1) * E.streak.perWin);
    const g = Math.round(sum * m);
    if (g > 0) {
      lines.push({ label: `${ctx.streakAfter}-win streak (+${Math.round(m * 100)}%)`, gold: g });
      sum += g;
    }
  }
  if (ctx.hasBountyPerk) {
    const g = Math.round(sum * E.bountyPerkBonus);
    if (g > 0) {
      lines.push({ label: `War-Bonds perk (+${Math.round(E.bountyPerkBonus * 100)}%)`, gold: g });
      sum += g;
    }
  }
  let capped = false;
  if (sum > E.matchCap) {
    lines.push({ label: `Per-match cap (${E.matchCap}G)`, gold: E.matchCap - sum });
    sum = E.matchCap;
    capped = true;
  }
  let dailyFactor = 1;
  if ((ctx.paidMatchesToday || 0) >= E.daily.fullPayMatches) {
    dailyFactor = E.daily.afterFactor;
    const after = Math.round(sum * dailyFactor);
    lines.push({ label: `Daily solo-match limit reached (${E.daily.fullPayMatches}/day full pay) ×${dailyFactor}`, gold: after - sum });
    sum = after;
  }
  // One-time bonuses (exempt from cap + daily factor — they can only ever be earned once)
  if (ctx.won && ctx.campaignMission && ctx.campaignFirstClear) {
    const b = E.campaignFirstClearBonus[ctx.campaignMission.id] || 0;
    if (b > 0) {
      lines.push({ label: `First clear: ${ctx.campaignMission.title}`, gold: b });
      sum += b;
    }
  }
  if (ctx.won && ctx.contract && ctx.contractFirstClear) {
    lines.push({ label: `First clear: ${ctx.contract.title}`, gold: E.contractFirstClearBonus });
    sum += E.contractFirstClearBonus;
  }
  return { lines, total: Math.max(0, sum), capped, dailyFactor, base };
}
