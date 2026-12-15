/**
 * Keep Crusher — Progression Profile, Siege Economy, Star Rating & Architect Share Codes
 */

import {
  SIEGE_ENGINES,
  PAYLOAD_TYPES,
  WORKSHOP_UPGRADES,
  SIEGE_PERKS,
  CAMPAIGN_UNLOCK_MILESTONES
} from '../data/siege_arsenal.js';
import { starShotBounds, starsNeededForOp } from '../data/balance.js';
import { BLOCK_MATERIALS } from '../data/materials.js';

const STORAGE_KEY = 'forgeflow_keep_crusher_save_v1';

export function createDefaultProfile() {
  return {
    crownGold: 650, // Starting war chest so players can immediately sample Workshop upgrades or unlock Drill-Ram!
    selectedEngine: 'trebuchet',
    unlockedEngines: ['trebuchet'],
    unlockedPayloads: ['boulder', 'cluster'],
    vanguardPayload: 'default',
    skirmishWave: 1,
    upgrades: {
      tension: 0,
      mass: 0,
      blast: 0,
      quiver: 0
    },
    unlockedPerks: [],
    equippedPerks: [],
    campaignStars: {}, // { op_01: 3, ... }
    campaignHighScores: {},
    highestUnlockedOp: 1,
    starGate: { v: 1, grandfatherOp: 0 }, // ops <= grandfatherOp ignore the star gate (old saves keep what they had)
    audioMuted: false,
    musicMuted: false,
    pipEnabled: true,
    savedBlueprints: [],
    claimedMilestones: [],
    achStats: { enginesFired: [], payloadsFired: [] } // portal achievements: launchers / payloads the player has fired (added later; old saves lack it)
  };
}

export function loadProfile(storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  const base = createDefaultProfile();
  if (!storage) return base;
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw);
    const merged = {
      ...base,
      ...parsed,
      upgrades: { ...base.upgrades, ...(parsed.upgrades || {}) }
    };
    // Star gate migration: a save written before the gate existed has no starGate. Every op it had already unlocked stays
    // playable (grandfathered); only ops beyond that need stars. Same save key, nothing else is touched.
    if (!parsed.starGate || typeof parsed.starGate.grandfatherOp !== 'number') {
      merged.starGate = { v: 1, grandfatherOp: Math.max(0, Math.min(20, parsed.highestUnlockedOp || 0)) };
    }
    return merged;
  } catch {
    return base;
  }
}

/** Total stars across the campaign (best per op). */
export function totalCampaignStars(profile) {
  return Object.values(profile?.campaignStars || {}).reduce((a, b) => a + (Number(b) || 0), 0);
}

/**
 * Can this profile start campaign op N from the map / "Next operation"?
 * Needs: op N-1 cleared (op <= highestUnlockedOp) AND (op was grandfathered OR total stars >= starsNeededForOp(N)).
 * reason: 'ok' | 'clear_previous' | 'stars'.
 */
export function opAccess(profile, op) {
  const n = Math.max(1, Math.floor(op || 1));
  const needed = starsNeededForOp(n);
  const have = totalCampaignStars(profile);
  if (n > (profile?.highestUnlockedOp || 1)) return { playable: false, reason: 'clear_previous', needed, have, missing: Math.max(0, needed - have) };
  const grand = profile?.starGate?.grandfatherOp || 0;
  if (n <= grand || have >= needed) return { playable: true, reason: 'ok', needed, have, missing: 0 };
  return { playable: false, reason: 'stars', needed, have, missing: needed - have };
}

export function saveProfile(profile, storage = typeof localStorage !== 'undefined' ? localStorage : null) {
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors in sandboxed frames
  }
}

export function getUpgradeCost(upgradeId, currentLevel) {
  const def = WORKSHOP_UPGRADES[upgradeId];
  if (!def) return Infinity;
  return def.baseCost + currentLevel * def.costStep;
}

export function purchaseEngine(profile, engineId) {
  const def = SIEGE_ENGINES[engineId];
  if (!def) return { ok: false, reason: 'Unknown engine' };
  if (profile.unlockedEngines.includes(engineId)) {
    profile.selectedEngine = engineId;
    return { ok: true, equippedOnly: true };
  }
  if (profile.crownGold < def.unlockCost) {
    return { ok: false, reason: 'Insufficient Crown Gold' };
  }
  profile.crownGold -= def.unlockCost;
  profile.unlockedEngines.push(engineId);
  profile.selectedEngine = engineId;
  return { ok: true };
}

export function purchasePayload(profile, payloadId) {
  const def = PAYLOAD_TYPES[payloadId];
  if (!def) return { ok: false, reason: 'Unknown payload' };
  if (profile.unlockedPayloads.includes(payloadId)) {
    return { ok: true, alreadyOwned: true };
  }
  if (profile.crownGold < def.unlockCost) {
    return { ok: false, reason: 'Insufficient Crown Gold' };
  }
  profile.crownGold -= def.unlockCost;
  profile.unlockedPayloads.push(payloadId);
  return { ok: true };
}

/**
 * Returns true if the given milestone reward is already in the player's possession / claimed.
 */
export function isMilestoneOwned(profile, opNum, reward) {
  if (reward.kind === 'engine') return profile.unlockedEngines.includes(reward.id);
  if (reward.kind === 'payload') return profile.unlockedPayloads.includes(reward.id);
  if (reward.kind === 'perk') return (profile.unlockedPerks || []).includes(reward.id);
  return (profile.claimedMilestones || []).includes(Number(opNum));
}

export function applyCampaignMilestoneUnlock(profile, completedOpNumber) {
  const unlockedItems = [];
  if (!Array.isArray(profile.claimedMilestones)) profile.claimedMilestones = [];
  if (!Array.isArray(profile.unlockedPerks)) profile.unlockedPerks = [];
  if (!Array.isArray(profile.equippedPerks)) profile.equippedPerks = [];
  for (const [opStr, reward] of Object.entries(CAMPAIGN_UNLOCK_MILESTONES)) {
    const opNum = Number(opStr);
    if (opNum > completedOpNumber) continue;
    if (reward.kind === 'engine' && !profile.unlockedEngines.includes(reward.id)) {
      profile.unlockedEngines.push(reward.id);
      unlockedItems.push(reward.label);
    } else if (reward.kind === 'payload' && !profile.unlockedPayloads.includes(reward.id)) {
      profile.unlockedPayloads.push(reward.id);
      unlockedItems.push(reward.label);
    } else if (reward.kind === 'perk' && !profile.unlockedPerks.includes(reward.id)) {
      profile.unlockedPerks.push(reward.id);
      if (profile.equippedPerks.length < 2) profile.equippedPerks.push(reward.id);
      unlockedItems.push(reward.label);
    } else if (
      (reward.kind === 'gold' || reward.kind === 'upgrade') &&
      !profile.claimedMilestones.includes(opNum)
    ) {
      profile.claimedMilestones.push(opNum);
      if (reward.kind === 'gold') {
        profile.crownGold += reward.amount || 0;
        unlockedItems.push(reward.label);
      } else {
        const def = WORKSHOP_UPGRADES[reward.id];
        const cur = profile.upgrades[reward.id] || 0;
        if (def && cur < def.maxLevel) {
          profile.upgrades[reward.id] = cur + 1;
          unlockedItems.push(reward.label);
        } else {
          // Already maxed: pay the rank's value in gold instead so the reward is never empty.
          const refund = def ? getUpgradeCost(reward.id, Math.max(0, cur - 1)) : 500;
          profile.crownGold += refund;
          unlockedItems.push(`${refund} Gold (rank already maxed)`);
        }
      }
    }
    if (reward.bonusPayload && !profile.unlockedPayloads.includes(reward.bonusPayload)) {
      profile.unlockedPayloads.push(reward.bonusPayload);
      unlockedItems.push(PAYLOAD_TYPES[reward.bonusPayload]?.name || reward.bonusPayload);
    }
  }
  return unlockedItems;
}

export function purchaseUpgrade(profile, upgradeId) {
  const def = WORKSHOP_UPGRADES[upgradeId];
  if (!def) return { ok: false, reason: 'Unknown upgrade' };
  const cur = profile.upgrades[upgradeId] || 0;
  if (cur >= def.maxLevel) return { ok: false, reason: 'Max rank reached' };
  const cost = getUpgradeCost(upgradeId, cur);
  if (profile.crownGold < cost) return { ok: false, reason: 'Insufficient Crown Gold' };
  profile.crownGold -= cost;
  profile.upgrades[upgradeId] = cur + 1;
  return { ok: true, newLevel: cur + 1 };
}

export function purchaseOrTogglePerk(profile, perkId) {
  const def = SIEGE_PERKS[perkId];
  if (!def) return { ok: false, reason: 'Unknown perk' };
  if (!profile.unlockedPerks.includes(perkId)) {
    if (profile.crownGold < def.cost) return { ok: false, reason: 'Insufficient Crown Gold' };
    profile.crownGold -= def.cost;
    profile.unlockedPerks.push(perkId);
    if (profile.equippedPerks.length < 2) {
      profile.equippedPerks.push(perkId);
    }
    return { ok: true, purchased: true };
  }
  const idx = profile.equippedPerks.indexOf(perkId);
  if (idx >= 0) {
    profile.equippedPerks.splice(idx, 1);
  } else {
    if (profile.equippedPerks.length >= 2) {
      profile.equippedPerks.shift();
    }
    profile.equippedPerks.push(perkId);
  }
  return { ok: true, toggled: true };
}

export function computeStageResult({
  victory,
  score,
  rawGold,
  unusedAmmoCount,
  starThresholds = [2200, 3800, 5200],
  contractMultiplier = 1.0,
  hasSalvageCharter = false,
  shotsUsed = null, // with par + budget: stars also need efficiency (see balance.js budget standard)
  par = null,
  budget = null
}) {
  const salvageMult = hasSalvageCharter ? 1.35 : 1.0;
  const unusedAmmoScore = victory ? unusedAmmoCount * 650 : 0;
  const unusedAmmoGold = victory ? Math.round(unusedAmmoCount * 45 * salvageMult) : 0;
  const finalScore = Math.round(score + unusedAmmoScore);

  let stars = 0;
  if (victory) {
    stars = 1;
    const b = par != null && budget != null && shotsUsed != null ? starShotBounds(par, budget) : { two: Infinity, three: Infinity };
    if (finalScore >= starThresholds[1] && shotsUsed <= b.two) stars = 2;
    if (finalScore >= starThresholds[2] && shotsUsed <= b.three) stars = 3;
  }

  const starBonusGold = stars === 3 ? 160 : stars === 2 ? 85 : stars === 1 ? 40 : 15;
  const totalGold = Math.round((rawGold * salvageMult + unusedAmmoGold + starBonusGold) * contractMultiplier);

  return {
    victory,
    stars,
    finalScore,
    unusedAmmoScore,
    unusedAmmoGold,
    starBonusGold,
    totalGold
  };
}

/**
 * Compact Share Code encoder/decoder for Castle Architect Sandbox ("KC1:...")
 */
const MAT_LIST = Object.keys(BLOCK_MATERIALS);
const ENT_LIST = ['guard', 'captain', 'alchemist', 'banner', 'chest', 'iron_king', 'crown_vault'];

function toBase64Utf8(str) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(str, 'utf8').toString('base64');
  }
  return btoa(unescape(encodeURIComponent(str)));
}

function fromBase64Utf8(b64) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(b64, 'base64').toString('utf8');
  }
  return decodeURIComponent(escape(atob(b64)));
}

export function encodeCastleShareCode(blueprint) {
  const compact = {
    n: blueprint.name || 'Custom Citadel',
    m: blueprint.biome || 'greenwood',
    b: (blueprint.blocks || []).map((blk) => [
      Math.max(0, MAT_LIST.indexOf(blk.material)),
      Number(blk.pos[0].toFixed(2)),
      Number(blk.pos[1].toFixed(2)),
      Number(blk.pos[2].toFixed(2)),
      Number(blk.size[0].toFixed(2)),
      Number(blk.size[1].toFixed(2)),
      Number(blk.size[2].toFixed(2)),
      blk.isKeystone ? 1 : 0
    ]),
    e: (blueprint.entities || []).map((ent) => [
      Math.max(0, ENT_LIST.indexOf(ent.type)),
      Number(ent.pos[0].toFixed(2)),
      Number(ent.pos[1].toFixed(2)),
      Number(ent.pos[2].toFixed(2))
    ])
  };
  return 'KC1:' + toBase64Utf8(JSON.stringify(compact));
}

export function decodeCastleShareCode(code) {
  const clean = String(code || '').trim();
  if (!clean.startsWith('KC1:')) {
    throw new Error('Invalid Keep Crusher share code prefix (expected KC1:)');
  }
  const parsed = JSON.parse(fromBase64Utf8(clean.slice(4)));
  const blocks = (parsed.b || []).map((arr, idx) => ({
    id: `custom_blk_${idx + 1}`,
    material: MAT_LIST[arr[0]] || 'stone_pillar',
    pos: [Number(arr[1]), Number(arr[2]), Number(arr[3])],
    size: [Number(arr[4]), Number(arr[5]), Number(arr[6])],
    rotY: 0,
    isKeystone: Boolean(arr[7])
  }));
  const entities = (parsed.e || []).map((arr, idx) => ({
    id: `custom_ent_${idx + 1}`,
    type: ENT_LIST[arr[0]] || 'guard',
    pos: [Number(arr[1]), Number(arr[2]), Number(arr[3])],
    rotY: 0 // garrison faces -x (toward the siege camp); the sim also forces this for armoured units
  }));
  return {
    id: 'custom_architect',
    name: parsed.n || 'Custom Citadel',
    biome: parsed.m || 'greenwood',
    wind: [0, 0, 0],
    quiver: ['colossus_anvil', 'thunder_keg', 'drill', 'greek_fire', 'grapple', 'cluster'],
    starThresholds: [1800, 3200, 4800],
    blocks,
    entities,
    constraints: []
  };
}
