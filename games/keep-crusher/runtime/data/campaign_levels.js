/**
 * Keep Crusher — 4-Region Conquest Campaign (20 Handcrafted 3D Strongholds & Towns)
 * Coordinates:
 *  - Siege Engine Camp at x = -26, y = 0, z = 0 (firing toward +X)
 *  - Castle Fortress Island top surface at y = 0 (x in [4..32], z in [-14..14])
 *  - Moat / Chasm below y = -1.2 (blocks/guards falling below y = -1.1 splash into moat!)
 *  - Every structural block uses exact flush vertical stacking (+0.002m epsilon) for 100% stable rest.
 */

import { minShotsForOp } from './balance.js';
import { BALANCE } from './balance.js';
import { LEVEL_TUNING } from './level_tuning.js';

const EPS = 0.003;
// v2 structure: redundant supports (extra mid-edge pillars under every slab) + sheltered garrison bunkers.
// Read once at import: the shipped game is always 'v2'; the harness sets KC_BALANCE_STRUCTURE=legacy to
// rebuild the original castles for the "before" baseline.
const V2_CASTLES =
  (typeof process !== 'undefined' && process.env && process.env.KC_BALANCE_STRUCTURE
    ? process.env.KC_BALANCE_STRUCTURE
    : BALANCE.structure) === 'v2';

/**
 * v2 sheltered garrison: a defender inside a walled, roofed stone/iron box behind the main castle.
 * A flat shot only dents the front wall; it takes a plunging shot (Colossus Anvil, steep lob), a
 * Drill-Ram through the wall, a Thunder-Keg / fireball blast, or toppling something on top of it.
 * Plan: opNumber -> list of [cx, cz, wallMaterial, defender]
 */
const BUNKER_PLAN = {
  6: [[26.6, -4.2, 'stone_pillar', 'guard']],
  8: [[26.6, 0, 'stone_pillar', 'guard']],
  10: [[26.4, -4.6, 'stone_pillar', 'guard']],
  12: [[26.6, 4.4, 'stone_pillar', 'guard']],
  13: [[26.4, 0, 'stone_pillar', 'guard']],
  14: [[26.2, 0, 'iron_vault', 'guard']],
  15: [[26.6, -4.6, 'stone_pillar', 'captain']],
  16: [[26.4, 3.8, 'iron_vault', 'guard']],
  17: [[26.4, -4.6, 'iron_vault', 'guard']],
  18: [[26.6, 4.6, 'iron_vault', 'captain']],
  19: [[27.0, -4.8, 'iron_vault', 'guard'], [27.0, 4.8, 'stone_pillar', 'captain']],
  20: [[27.2, -5.0, 'iron_vault', 'captain'], [27.2, 5.0, 'iron_vault', 'guard']]
};

function applyBunkers(lvl) {
  const plan = BUNKER_PLAN[lvl.opNumber] || [];
  plan.forEach(([cx, cz, wallMat, defender], i) => {
    const tag = `bk${lvl.opNumber}_${i}`;
    const wall = (id, x, mat) => ({
      id: `${tag}_${id}`, material: mat, pos: [x, 0.8, cz], size: [0.6, 1.6, 2.2], rotY: 0,
      isKeystone: false, isStaticAnchor: false, tag: 'bunker'
    });
    lvl.blocks.push(wall('f', cx - 0.95, wallMat), wall('b', cx + 0.95, 'stone_pillar'));
    lvl.blocks.push({
      id: `${tag}_r`, material: wallMat === 'iron_vault' ? 'iron_vault' : 'stone_pillar',
      pos: [cx, 1.6 + 0.25 + EPS, cz], size: [2.8, 0.5, 2.4], rotY: 0,
      isKeystone: false, isStaticAnchor: false, tag: 'bunker'
    });
    const h = defender === 'captain' ? 1.52 : 1.35;
    lvl.entities.push({ id: `${tag}_e`, type: defender, pos: [cx, h / 2, cz], rotY: 0, tag: 'bunker' });
  });
}

/** Shot limits + star thresholds for the active barrel mode (see level_tuning.js). Read once at import. */
function applyLevelTuning(levels) {
  const env = typeof process !== 'undefined' && process.env ? process.env : {};
  if (env.KC_NO_TUNING) {
    // harness "raw" runs derive the table, so they must not read it; they get a roomy 10-shot quiver to measure par
    for (const lvl of levels) lvl.quiver = Array.from({ length: 10 }, (_, i) => lvl.quiver[i % lvl.quiver.length]);
    return;
  }
  const mode = env.KC_BALANCE_BARRELS || BALANCE.barrelMode;
  const table = LEVEL_TUNING[mode];
  if (!table) return;
  for (const lvl of levels) {
    const t = table[lvl.opNumber];
    if (!t) continue;
    const base = [...lvl.quiver];
    lvl.quiver = Array.from({ length: t.limit }, (_, i) => base[i % base.length]);
    lvl.starThresholds = [...t.stars];
    lvl.par = t.par ?? Math.max(t.best || 0, lvl.minShots || 2);
  }
}

function createBuilder() {
  const blocks = [];
  const entities = [];
  const constraints = [];
  let nextId = 1;

  function addBlock(mat, x, bottomY, z, sx, sy, sz, opts = {}) {
    const id = `blk_${nextId++}`;
    blocks.push({
      id,
      material: mat,
      pos: [Number(x.toFixed(4)), Number((bottomY + sy * 0.5).toFixed(4)), Number(z.toFixed(4))],
      size: [sx, sy, sz],
      rotY: opts.rotY || 0,
      isKeystone: Boolean(opts.isKeystone),
      isStaticAnchor: Boolean(opts.isStaticAnchor),
      tag: opts.tag || null
    });
    return { id, topY: bottomY + sy + EPS };
  }

  function addEntity(type, x, bottomY, z, opts = {}) {
    const id = `ent_${nextId++}`;
    const heights = {
      guard: 1.35,
      captain: 1.52,
      alchemist: 1.4,
      banner: 2.2,
      chest: 0.78,
      iron_king: 1.95,
      crown_vault: 1.6
    };
    const h = heights[type] || 1.4;
    entities.push({
      id,
      type,
      pos: [Number(x.toFixed(4)), Number((bottomY + h * 0.5).toFixed(4)), Number(z.toFixed(4))],
      rotY: opts.rotY ?? 0, // 3D garrison models face -x (visor/shield/boots), i.e. toward the siege camp. PI made them face away.
      tag: opts.tag || null
    });
    return id;
  }

  /**
   * Builds a genuine multi-story 4-pillar or 2-pillar 3D tower with floor slabs, roof, and optional keystone tags.
   */
  function addTower({
    cx,
    cz,
    baseY = 0,
    width = 3.4,
    depth = 3.4,
    stories = 2,
    storyH = 2.6,
    pillarMat = 'stone_pillar',
    beamMat = 'timber_beam',
    roofMat = 'slate_roof',
    frontKeystone = true,
    topEntity = 'guard',
    midEntity = null,
    midBarrel = false,
    hangingBrazier = false
  }) {
    let curY = baseY;
    const hw = width * 0.5 - 0.36;
    const hd = depth * 0.5 - 0.36;
    const pThick = 0.68;

    for (let s = 0; s < stories; s++) {
      const isGround = s === 0;
      // 4 corner load-bearing pillars
      const frontLeftKey = isGround && frontKeystone;
      const frontRightKey = isGround && frontKeystone;
      addBlock(pillarMat, cx - hw, curY, cz - hd, pThick, storyH, pThick, { isKeystone: frontLeftKey });
      addBlock(pillarMat, cx - hw, curY, cz + hd, pThick, storyH, pThick, { isKeystone: frontRightKey });
      addBlock(pillarMat, cx + hw, curY, cz - hd, pThick, storyH, pThick);
      addBlock(pillarMat, cx + hw, curY, cz + hd, pThick, storyH, pThick);
      if (V2_CASTLES) {
        // Redundant mid-edge supports: losing one corner no longer drops the whole slab
        addBlock(pillarMat, cx - hw, curY, cz, pThick, storyH, pThick);
        addBlock(pillarMat, cx + hw, curY, cz, pThick, storyH, pThick);
      }

      if (s === 0 && midEntity) {
        addEntity(midEntity, cx, curY, cz);
      }
      if (s === 0 && midBarrel) {
        addBlock('alchemist_barrel', cx + 0.15, curY, cz, 0.82, 1.05, 0.82);
      }

      curY += storyH + EPS;

      // Load-bearing floor/ceiling lintel slab across the 4 pillars
      const slabH = 0.42;
      addBlock(beamMat, cx, curY, cz, width + 0.25, slabH, depth + 0.25);

      if (s === 0 && hangingBrazier && stories > 1) {
        // Hang a brazier underneath upper lintel or on side bracket
        const br = addBlock('hanging_brazier', cx - width * 0.62, curY - 1.15, cz, 0.72, 0.68, 0.72);
        const anchor = addBlock(beamMat, cx - width * 0.55, curY + slabH + EPS, cz, 0.8, 0.32, 0.45);
        constraints.push({ bodyA: anchor.id, bodyB: br.id, maxForce: 420 });
      }

      curY += slabH + EPS;

      if (s === 0 && stories >= 2 && !midEntity && midBarrel === 'upper') {
        addBlock('alchemist_barrel', cx, curY, cz, 0.82, 1.05, 0.82);
      }
    }

    // Battlement parapets or pitched roof
    if (roofMat) {
      addBlock(roofMat, cx, curY, cz - depth * 0.34, width + 0.35, 0.75, depth * 0.34);
      addBlock(roofMat, cx, curY, cz + depth * 0.34, width + 0.35, 0.75, depth * 0.34);
    }
    if (topEntity) {
      addEntity(topEntity, cx, curY, cz);
    }
    return curY + 0.78;
  }

  /**
   * Builds a gatehouse arch with two thick piers, lintel bridge, and battlement deck.
   */
  function addGatehouse({
    cx,
    cz,
    baseY = 0,
    spanZ = 4.6,
    pierH = 3.0,
    pierMat = 'stone_pillar',
    lintelMat = 'stone_pillar',
    keystonePiers = true,
    centerBarrel = false,
    centerChest = false,
    topUnit = 'captain',
    hangingBrazier = false
  }) {
    const halfZ = spanZ * 0.5 - 0.55;
    addBlock(pierMat, cx, baseY, cz - halfZ, 1.35, pierH, 1.1, { isKeystone: keystonePiers });
    addBlock(pierMat, cx, baseY, cz + halfZ, 1.35, pierH, 1.1, { isKeystone: keystonePiers });

    if (centerBarrel) {
      addBlock('alchemist_barrel', cx + 0.2, baseY, cz, 0.86, 1.1, 0.86);
    }
    if (centerChest) {
      addEntity('chest', cx + 0.25, baseY, cz);
    }

    const lintelY = baseY + pierH + EPS;
    const lintel = addBlock(lintelMat, cx, lintelY, cz, 1.6, 0.62, spanZ + 0.4);

    if (hangingBrazier) {
      const br = addBlock('hanging_brazier', cx, lintelY - 1.05, cz, 0.74, 0.7, 0.74);
      constraints.push({ bodyA: lintel.id, bodyB: br.id, maxForce: 380 });
    }

    const topY = lintel.topY;
    addBlock('plank_scaffold', cx - 0.55, topY, cz - spanZ * 0.32, 0.4, 0.65, 1.1);
    addBlock('plank_scaffold', cx - 0.55, topY, cz + spanZ * 0.32, 0.4, 0.65, 1.1);
    if (topUnit) {
      addEntity(topUnit, cx + 0.1, topY, cz);
    }
    return topY;
  }

  /**
   * Builds a suspended Rope Bridge between two z-positions (or x-positions) held by breakable constraints!
   */
  function addRopeBridgeZ({ cx, zStart, zEnd, y, segments = 3, onBridgeEntity = 'guard', hasBarrel = false }) {
    const leftPost = addBlock('timber_beam', cx, 0, zStart - 0.55, 0.9, y + 0.4, 0.9, { isKeystone: true });
    const rightPost = addBlock('timber_beam', cx, 0, zEnd + 0.55, 0.9, y + 0.4, 0.9, { isKeystone: true });
    const totalSpan = zEnd - zStart;
    const segLen = (totalSpan - 0.25) / segments;
    const segIds = [];

    for (let i = 0; i < segments; i++) {
      const sz = zStart + segLen * (i + 0.5) + 0.125;
      const seg = addBlock('rope_bridge', cx, y - 0.32, sz, 1.9, 0.32, segLen - 0.08);
      segIds.push(seg.id);
      if (i === Math.floor(segments / 2)) {
        if (onBridgeEntity) addEntity(onBridgeEntity, cx, y + EPS, sz);
        if (hasBarrel) addBlock('alchemist_barrel', cx + 0.35, y + EPS, sz + 0.5, 0.8, 1.0, 0.8);
      }
    }

    constraints.push({ bodyA: leftPost.id, bodyB: segIds[0], maxForce: 650 });
    for (let i = 0; i < segIds.length - 1; i++) {
      constraints.push({ bodyA: segIds[i], bodyB: segIds[i + 1], maxForce: 650 });
    }
    constraints.push({ bodyA: segIds[segIds.length - 1], bodyB: rightPost.id, maxForce: 650 });
  }

  /**
   * Builds a heavy Iron Vault chamber housing a high-value boss, captain, or chest.
   */
  function addIronVaultChamber({ cx, cz, baseY = 0, width = 4.2, depth = 4.2, height = 2.8, insideEntity = 'captain', topEntity = 'banner' }) {
    const hw = width * 0.5 - 0.4;
    const hd = depth * 0.5 - 0.4;
    addBlock('iron_vault', cx - hw, baseY, cz - hd, 0.78, height, 0.78, { isKeystone: true });
    addBlock('iron_vault', cx - hw, baseY, cz + hd, 0.78, height, 0.78, { isKeystone: true });
    addBlock('iron_vault', cx + hw, baseY, cz - hd, 0.78, height, 0.78);
    addBlock('iron_vault', cx + hw, baseY, cz + hd, 0.78, height, 0.78);
    // Rear shield wall
    addBlock('iron_vault', cx + hw + 0.55, baseY, cz, 0.42, height, depth * 0.65);

    if (insideEntity) {
      addEntity(insideEntity, cx, baseY, cz);
    }

    const roofY = baseY + height + EPS;
    const cap = addBlock('iron_vault', cx, roofY, cz, width + 0.3, 0.56, depth + 0.3);
    if (topEntity) {
      addEntity(topEntity, cx, cap.topY, cz);
    }
    return cap.topY;
  }

  /**
   * Builds a wooden scaffolding windmill or siege crane structure.
   */
  function addScaffoldingStack({ cx, cz, baseY = 0, tiers = 2, width = 2.8, topEntity = 'guard', barrelTier = -1 }) {
    let curY = baseY;
    for (let t = 0; t < tiers; t++) {
      const h = 2.15;
      const hw = width * 0.5 - 0.28;
      addBlock('plank_scaffold', cx - hw, curY, cz - hw, 0.52, h, 0.52, { isKeystone: t === 0 });
      addBlock('plank_scaffold', cx - hw, curY, cz + hw, 0.52, h, 0.52, { isKeystone: t === 0 });
      addBlock('plank_scaffold', cx + hw, curY, cz - hw, 0.52, h, 0.52);
      addBlock('plank_scaffold', cx + hw, curY, cz + hw, 0.52, h, 0.52);
      if (barrelTier === t) {
        addBlock('alchemist_barrel', cx, curY, cz, 0.82, 1.02, 0.82);
      }
      curY += h + EPS;
      const deck = addBlock('timber_beam', cx, curY, cz, width + 0.2, 0.36, width + 0.2);
      curY = deck.topY;
    }
    if (topEntity) addEntity(topEntity, cx, curY, cz);
    return curY;
  }

  return {
    blocks,
    entities,
    constraints,
    addBlock,
    addEntity,
    addTower,
    addGatehouse,
    addRopeBridgeZ,
    addIronVaultChamber,
    addScaffoldingStack,
    exportData() {
      return { blocks, entities, constraints };
    }
  };
}

export const CAMPAIGN_REGIONS = [
  {
    id: 'greenwood',
    index: 1,
    name: 'Greenwood Frontier',
    biome: 'greenwood',
    subtitle: 'Timber Palisades, Windmill Towns & Bandit Watchtowers',
    color: '#4ade80',
    accent: '#eab308'
  },
  {
    id: 'stormcoast',
    index: 2,
    name: 'Stormcoast Harbor',
    biome: 'stormcoast',
    subtitle: 'Twin-Tower Sea Forts, Arched Bridges & Coastal Crosswinds',
    color: '#38bdf8',
    accent: '#93c5fd'
  },
  {
    id: 'frostpeak',
    index: 3,
    name: 'Frostpeak Citadel',
    biome: 'frostpeak',
    subtitle: 'Slippery Glacier Foundations, Tiered Keeps & Iron Vaults',
    color: '#bae6fd',
    accent: '#e0f2fe'
  },
  {
    id: 'ironcrown',
    index: 4,
    name: 'Ironcrown Caldera',
    biome: 'ironcrown',
    subtitle: 'Volcanic Basalt Rings, Lava Moats & The Iron King’s Dread Keep',
    color: '#fb7185',
    accent: '#f97316'
  }
];

function buildAllLevels() {
  const levels = [];

  // =========================================================================
  // REGION 1: GREENWOOD FRONTIER (Ops 1 - 5)
  // =========================================================================

  // Op 1: Briarwood Palisade
  {
    const b = createBuilder();
    b.addGatehouse({
      cx: 13.5,
      cz: 0,
      spanZ: 4.8,
      pierH: 2.8,
      pierMat: 'timber_beam',
      lintelMat: 'timber_beam',
      centerBarrel: true,
      topUnit: 'guard'
    });
    b.addTower({
      cx: 18.5,
      cz: -4.2,
      stories: 2,
      storyH: 2.3,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midEntity: 'guard'
    });
    b.addTower({
      cx: 18.5,
      cz: 4.2,
      stories: 2,
      storyH: 2.3,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      roofMat: 'slate_roof',
      topEntity: 'captain'
    });
    b.addEntity('chest', 18.5, 0, 0);

    levels.push({
      id: 'op_01',
      opNumber: 1,
      regionId: 'greenwood',
      biome: 'greenwood',
      name: 'Briarwood Palisade',
      mapPos: [20.5, 30.2],
      wind: [0.0, 0.0, 0.0],
      quiver: ['boulder', 'cluster', 'boulder', 'boulder'],
      starThresholds: [1800, 3100, 4400],
      briefing: 'Shatter the front timber gatehouse or ignite the courtyard powder cask to bring both bandit watchtowers crashing down.',
      ...b
    });
  }

  // Op 2: Millwright Ridge
  {
    const b = createBuilder();
    b.addScaffoldingStack({ cx: 13.0, cz: -3.2, tiers: 2, topEntity: 'guard', barrelTier: 0 });
    b.addScaffoldingStack({ cx: 13.0, cz: 3.2, tiers: 2, topEntity: 'guard', barrelTier: 0 });
    b.addTower({
      cx: 18.2,
      cz: 0,
      width: 4.0,
      depth: 4.0,
      stories: 3,
      storyH: 2.35,
      pillarMat: 'timber_beam',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true,
      hangingBrazier: true
    });
    b.addEntity('banner', 22.4, 0, 0);
    b.addEntity('chest', 21.8, 0, -3.2);

    levels.push({
      id: 'op_02',
      opNumber: 2,
      regionId: 'greenwood',
      biome: 'greenwood',
      name: 'Millwright Ridge',
      mapPos: [25.2, 24.8],
      wind: [0.6, 0, 0.4],
      quiver: ['fireball', 'cluster', 'greek_fire', 'boulder'],
      starThresholds: [2200, 3600, 5000],
      briefing: 'NEW ORDNANCE: Inferno Fireball Orb! Split it mid-air into 3 screaming fireballs to torch the 3-story timber mill and granary barrels!',
      ...b
    });
  }

  // Op 3: Domino Watchtower Row
  {
    const b = createBuilder();
    // 3 tall slender towers spaced along +X so snapping Tower 1's rear or front makes it topple straight into Tower 2 -> Tower 3!
    b.addTower({
      cx: 12.2,
      cz: 0,
      width: 3.1,
      depth: 3.4,
      stories: 3,
      storyH: 2.45,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'guard'
    });
    b.addTower({
      cx: 16.4,
      cz: 0,
      width: 3.1,
      depth: 3.4,
      stories: 3,
      storyH: 2.45,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true
    });
    b.addTower({
      cx: 20.6,
      cz: 0,
      width: 3.1,
      depth: 3.4,
      stories: 3,
      storyH: 2.45,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midEntity: 'guard'
    });
    b.addEntity('chest', 20.6, 0, 3.2);

    levels.push({
      id: 'op_03',
      opNumber: 3,
      regionId: 'greenwood',
      biome: 'greenwood',
      name: 'Watchtower Domino Row',
      mapPos: [23.8, 45.2],
      wind: [-0.8, 0, 0.3],
      quiver: ['boulder', 'drill', 'cluster', 'boulder'],
      starThresholds: [2600, 4200, 5800],
      briefing: 'Three tall watchtowers stand shoulder-to-shoulder along the ridge. Punch out the front tower’s upper flank to trigger a 3x Domino Collapse!',
      ...b
    });
  }

  // Op 4: Riverbend Rope-Keep
  {
    const b = createBuilder();
    b.addTower({
      cx: 15.5,
      cz: -5.8,
      stories: 2,
      storyH: 2.5,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      topEntity: 'guard',
      midEntity: 'chest'
    });
    b.addTower({
      cx: 15.5,
      cz: 5.8,
      stories: 2,
      storyH: 2.5,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      topEntity: 'banner',
      midBarrel: true
    });
    b.addRopeBridgeZ({
      cx: 15.5,
      zStart: -3.2,
      zEnd: 3.2,
      y: 3.6,
      segments: 3,
      onBridgeEntity: 'captain',
      hasBarrel: true
    });
    b.addScaffoldingStack({ cx: 20.8, cz: 0, tiers: 2, topEntity: 'alchemist', barrelTier: 0 });

    levels.push({
      id: 'op_04',
      opNumber: 4,
      regionId: 'greenwood',
      biome: 'greenwood',
      name: 'Riverbend Rope-Keep',
      mapPos: [29.5, 32.0],
      wind: [0.5, 0, -1.1],
      quiver: ['cluster', 'greek_fire', 'boulder', 'boulder'],
      starThresholds: [2700, 4300, 6000],
      briefing: 'The Shield-Captain commands from a suspended Rope Bridge! Burn or snap either bridge anchor post to dump his retinue onto the courtyard.',
      ...b
    });
  }

  // Op 5: Bandit Baron's Palisade (Region 1 Finale)
  {
    const b = createBuilder();
    b.addGatehouse({
      cx: 11.8,
      cz: -3.4,
      spanZ: 4.2,
      pierH: 2.7,
      pierMat: 'stone_pillar',
      lintelMat: 'timber_beam',
      centerBarrel: true,
      hangingBrazier: true,
      topUnit: 'guard'
    });
    b.addGatehouse({
      cx: 11.8,
      cz: 3.4,
      spanZ: 4.2,
      pierH: 2.7,
      pierMat: 'stone_pillar',
      lintelMat: 'timber_beam',
      centerChest: true,
      topUnit: 'guard'
    });
    b.addTower({
      cx: 17.8,
      cz: 0,
      width: 4.4,
      depth: 4.4,
      stories: 3,
      storyH: 2.5,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midEntity: 'alchemist',
      hangingBrazier: true
    });
    b.addScaffoldingStack({ cx: 22.2, cz: -4.6, tiers: 2, topEntity: 'banner', barrelTier: 0 });
    b.addScaffoldingStack({ cx: 22.2, cz: 4.6, tiers: 2, topEntity: 'banner', barrelTier: 0 });
    b.addEntity('chest', 22.2, 0, 0);

    levels.push({
      id: 'op_05',
      opNumber: 5,
      regionId: 'greenwood',
      biome: 'greenwood',
      name: 'Bandit Baron’s Stronghold',
      mapPos: [34.0, 38.5],
      wind: [-1.1, 0, 0.8],
      quiver: ['thunder_keg', 'cluster', 'greek_fire', 'drill', 'boulder'],
      starThresholds: [3400, 5400, 7400],
      briefing: 'Greenwood Regional Boss Keep! Breach the twin outer stone gates, ignite the central timber keep, and topple both Bandit Banners.',
      ...b
    });
  }

  // =========================================================================
  // REGION 2: STORMCOAST HARBOR (Ops 6 - 10)
  // =========================================================================

  // Op 6: Gullrock Sea Stack
  {
    const b = createBuilder();
    b.addTower({
      cx: 14.5,
      cz: -3.6,
      stories: 3,
      storyH: 2.5,
      pillarMat: 'stone_pillar',
      beamMat: 'stone_pillar',
      roofMat: 'slate_roof',
      topEntity: 'captain'
    });
    b.addTower({
      cx: 14.5,
      cz: 3.6,
      stories: 2,
      storyH: 2.5,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'guard',
      midBarrel: true
    });
    b.addGatehouse({
      cx: 19.5,
      cz: 0,
      spanZ: 5.0,
      pierH: 3.0,
      pierMat: 'stone_pillar',
      centerChest: true,
      topUnit: 'banner'
    });

    levels.push({
      id: 'op_06',
      opNumber: 6,
      regionId: 'stormcoast',
      biome: 'stormcoast',
      name: 'Gullrock Sea Stack',
      mapPos: [28.0, 55.5],
      wind: [0.4, 0, -2.4],
      quiver: ['boulder', 'drill', 'thunder_keg', 'boulder'],
      starThresholds: [2800, 4500, 6200],
      briefing: 'Brisk coastal crosswinds sweep across Gullrock! Compensate into the wind and use Heavy Spin Slam to crack thick seaside masonry.',
      ...b
    });
  }

  // Op 7: Higharch Stone Bridge
  {
    const b = createBuilder();
    b.addGatehouse({
      cx: 14.2,
      cz: -4.8,
      spanZ: 4.4,
      pierH: 3.1,
      pierMat: 'stone_pillar',
      centerBarrel: true,
      topUnit: 'guard'
    });
    b.addGatehouse({
      cx: 14.2,
      cz: 0,
      spanZ: 4.4,
      pierH: 3.1,
      pierMat: 'stone_pillar',
      centerBarrel: true,
      hangingBrazier: true,
      topUnit: 'captain'
    });
    b.addGatehouse({
      cx: 14.2,
      cz: 4.8,
      spanZ: 4.4,
      pierH: 3.1,
      pierMat: 'stone_pillar',
      centerChest: true,
      topUnit: 'banner'
    });
    b.addTower({
      cx: 19.8,
      cz: 0,
      stories: 2,
      storyH: 2.6,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      topEntity: 'alchemist'
    });

    levels.push({
      id: 'op_07',
      opNumber: 7,
      regionId: 'stormcoast',
      biome: 'stormcoast',
      name: 'Higharch Stone Viaduct',
      mapPos: [43.5, 41.2],
      wind: [-1.4, 0, 1.9],
      quiver: ['drill', 'cluster', 'thunder_keg', 'boulder'],
      starThresholds: [3000, 4800, 6600],
      briefing: 'A three-arch coastal viaduct hides powder casks under its central span. Thread a Drill-Ram or Boulder under the arch for a chain collapse!',
      ...b
    });
  }

  // Op 8: Saltwind Powder Wharf
  {
    const b = createBuilder();
    b.addScaffoldingStack({ cx: 12.8, cz: -4.5, tiers: 2, topEntity: 'alchemist', barrelTier: 0 });
    b.addScaffoldingStack({ cx: 12.8, cz: 0, tiers: 2, topEntity: 'guard', barrelTier: 0 });
    b.addScaffoldingStack({ cx: 12.8, cz: 4.5, tiers: 2, topEntity: 'alchemist', barrelTier: 0 });
    b.addBlock('alchemist_barrel', 15.8, 0, -2.2, 0.86, 1.1, 0.86);
    b.addBlock('alchemist_barrel', 15.8, 0, 2.2, 0.86, 1.1, 0.86);
    b.addTower({
      cx: 19.2,
      cz: -2.8,
      stories: 3,
      storyH: 2.4,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      topEntity: 'captain',
      hangingBrazier: true
    });
    b.addTower({
      cx: 19.2,
      cz: 2.8,
      stories: 3,
      storyH: 2.4,
      pillarMat: 'timber_beam',
      beamMat: 'plank_scaffold',
      topEntity: 'banner',
      midEntity: 'chest'
    });

    levels.push({
      id: 'op_08',
      opNumber: 8,
      regionId: 'stormcoast',
      biome: 'stormcoast',
      name: 'Saltwind Powder Wharf',
      mapPos: [46.5, 63.5],
      wind: [0.8, 0, 2.5],
      quiver: ['greek_fire', 'cluster', 'boulder', 'boulder'],
      starThresholds: [3200, 5200, 7200],
      briefing: 'An entire naval powder depot built of pitch-soaked timber! One well-placed Greek Fire rain will set off the whole harbor.',
      ...b
    });
  }

  // Op 9: Twin-Harbor Sea Fort
  {
    const b = createBuilder();
    b.addTower({
      cx: 15.2,
      cz: -5.4,
      width: 3.8,
      depth: 3.8,
      stories: 3,
      storyH: 2.55,
      pillarMat: 'stone_pillar',
      beamMat: 'stone_pillar',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true
    });
    b.addTower({
      cx: 15.2,
      cz: 5.4,
      width: 3.8,
      depth: 3.8,
      stories: 3,
      storyH: 2.55,
      pillarMat: 'stone_pillar',
      beamMat: 'stone_pillar',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midEntity: 'chest'
    });
    b.addRopeBridgeZ({
      cx: 15.2,
      zStart: -2.5,
      zEnd: 2.5,
      y: 5.4,
      segments: 3,
      onBridgeEntity: 'alchemist',
      hasBarrel: true
    });
    b.addGatehouse({
      cx: 20.5,
      cz: 0,
      spanZ: 5.2,
      pierH: 3.0,
      pierMat: 'iron_vault',
      lintelMat: 'stone_pillar',
      centerChest: true,
      topUnit: 'banner'
    });

    levels.push({
      id: 'op_09',
      opNumber: 9,
      regionId: 'stormcoast',
      biome: 'stormcoast',
      name: 'Twin-Harbor Sea Fort',
      mapPos: [57.5, 61.5],
      wind: [-1.8, 0, -2.2],
      quiver: ['grapple', 'thunder_keg', 'drill', 'boulder', 'cluster'],
      starThresholds: [3600, 5800, 8000],
      briefing: 'Twin 3-story harbor towers guard the sea gate! Snap open the Grapple-Anchor Flail high above the battlements to yank the stone towers outward!',
      ...b
    });
  }

  // Op 10: Admiral's Citadel (Region 2 Finale)
  {
    const b = createBuilder();
    b.addGatehouse({ cx: 12.2, cz: -4.2, spanZ: 4.2, pierH: 2.9, pierMat: 'stone_pillar', centerBarrel: true, topUnit: 'guard' });
    b.addGatehouse({ cx: 12.2, cz: 4.2, spanZ: 4.2, pierH: 2.9, pierMat: 'stone_pillar', centerBarrel: true, topUnit: 'guard' });
    b.addIronVaultChamber({ cx: 17.5, cz: 0, width: 4.2, depth: 4.2, height: 2.8, insideEntity: 'captain', topEntity: null });
    b.addTower({
      cx: 17.5,
      cz: 0,
      baseY: 3.38,
      width: 3.6,
      depth: 3.6,
      stories: 2,
      storyH: 2.35,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      hangingBrazier: true
    });
    b.addTower({ cx: 22.4, cz: -5.2, stories: 2, pillarMat: 'stone_pillar', topEntity: 'banner', midEntity: 'chest' });
    b.addTower({ cx: 22.4, cz: 5.2, stories: 2, pillarMat: 'stone_pillar', topEntity: 'banner', midEntity: 'alchemist' });

    levels.push({
      id: 'op_10',
      opNumber: 10,
      regionId: 'stormcoast',
      biome: 'stormcoast',
      name: 'Stormcoast Admiral’s Citadel',
      mapPos: [61.5, 74.0],
      wind: [-2.1, 0, 2.6],
      quiver: ['thunder_keg', 'drill', 'grapple', 'cluster', 'boulder'],
      starThresholds: [4000, 6400, 8800],
      briefing: 'Regional Boss Fortress! The Admiral shelters inside an Iron Vault beneath a towering stone lighthouse.',
      ...b
    });
  }

  // =========================================================================
  // REGION 3: FROSTPEAK CITADEL (Ops 11 - 15)
  // =========================================================================

  // Op 11: Pinepass Glacier Gate (Ice Foundation Physics!)
  {
    const b = createBuilder();
    b.addTower({
      cx: 14.5,
      cz: -3.8,
      stories: 3,
      storyH: 2.45,
      pillarMat: 'ice_block',
      beamMat: 'stone_pillar',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true
    });
    b.addTower({
      cx: 14.5,
      cz: 3.8,
      stories: 3,
      storyH: 2.45,
      pillarMat: 'ice_block',
      beamMat: 'stone_pillar',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midEntity: 'guard'
    });
    b.addGatehouse({
      cx: 19.6,
      cz: 0,
      spanZ: 4.8,
      pierH: 2.8,
      pierMat: 'ice_block',
      lintelMat: 'stone_pillar',
      centerChest: true,
      topUnit: 'alchemist'
    });

    levels.push({
      id: 'op_11',
      opNumber: 11,
      regionId: 'frostpeak',
      biome: 'frostpeak',
      name: 'Pinepass Glacier Gate',
      mapPos: [55.5, 32.5],
      wind: [1.2, 0, -1.8],
      quiver: ['cryo_sphere', 'fireball', 'boulder', 'cluster'],
      starThresholds: [3200, 5100, 7000],
      briefing: 'NEW ORDNANCE: Frost-Shatter Cryo-Sphere! Flash-freeze stone battlements so they shatter like glass, or melt the Glacier Ice foundations with Fireballs!',
      ...b
    });
  }

  // Op 12: Whitecrag Tiered Keep
  {
    const b = createBuilder();
    b.addTower({ cx: 13.0, cz: 0, stories: 2, pillarMat: 'ice_block', beamMat: 'timber_beam', topEntity: 'guard', midBarrel: true });
    b.addTower({ cx: 17.6, cz: -4.2, stories: 3, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'captain', hangingBrazier: true });
    b.addTower({ cx: 17.6, cz: 4.2, stories: 3, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'alchemist', midEntity: 'chest' });
    b.addTower({ cx: 22.2, cz: 0, stories: 3, pillarMat: 'ice_block', beamMat: 'stone_pillar', topEntity: 'banner', midBarrel: true });

    levels.push({
      id: 'op_12',
      opNumber: 12,
      regionId: 'frostpeak',
      biome: 'frostpeak',
      name: 'Whitecrag Tiered Keep',
      mapPos: [66.2, 43.8],
      wind: [-2.2, 0, -1.5],
      quiver: ['drill', 'greek_fire', 'grapple', 'boulder', 'cluster'],
      starThresholds: [3600, 5800, 8000],
      briefing: 'A diamond formation of alpine towers and icy columns. Punch through the front ice bastion with a Drill-Ram to detonate the rear spire!',
      ...b
    });
  }

  // Op 13: Glacier Spire Dominoes
  {
    const b = createBuilder();
    b.addTower({ cx: 12.5, cz: -4.8, width: 3.0, depth: 3.0, stories: 3, storyH: 2.55, pillarMat: 'ice_block', beamMat: 'timber_beam', topEntity: 'guard' });
    b.addTower({ cx: 16.5, cz: -4.8, width: 3.0, depth: 3.0, stories: 3, storyH: 2.55, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'captain', midBarrel: true });
    b.addTower({ cx: 12.5, cz: 4.8, width: 3.0, depth: 3.0, stories: 3, storyH: 2.55, pillarMat: 'ice_block', beamMat: 'timber_beam', topEntity: 'guard' });
    b.addTower({ cx: 16.5, cz: 4.8, width: 3.0, depth: 3.0, stories: 3, storyH: 2.55, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'banner', midEntity: 'chest' });
    b.addRopeBridgeZ({ cx: 16.5, zStart: -2.4, zEnd: 2.4, y: 5.2, segments: 3, onBridgeEntity: 'alchemist', hasBarrel: true });

    levels.push({
      id: 'op_13',
      opNumber: 13,
      regionId: 'frostpeak',
      biome: 'frostpeak',
      name: 'Glacier Spire Chasm',
      mapPos: [71.0, 29.8],
      wind: [0.9, 0, 2.8],
      quiver: ['cluster', 'thunder_keg', 'grapple', 'boulder'],
      starThresholds: [3800, 6000, 8400],
      briefing: 'Parallel glacier spires linked by a high rope bridge! Topple the front ice spires into the rear stone towers for a twin domino cascade.',
      ...b
    });
  }

  // Op 14: Ironvault Frost-Hold
  {
    const b = createBuilder();
    b.addIronVaultChamber({ cx: 15.2, cz: -3.6, insideEntity: 'captain', topEntity: 'guard' });
    b.addIronVaultChamber({ cx: 15.2, cz: 3.6, insideEntity: 'chest', topEntity: 'alchemist' });
    b.addBlock('alchemist_barrel', 15.2, 0, 0, 0.9, 1.15, 0.9);
    b.addTower({ cx: 20.5, cz: 0, width: 4.0, depth: 4.0, stories: 3, pillarMat: 'ice_block', beamMat: 'iron_vault', topEntity: 'banner', hangingBrazier: true });

    levels.push({
      id: 'op_14',
      opNumber: 14,
      regionId: 'frostpeak',
      biome: 'frostpeak',
      name: 'Ironvault Frost-Hold',
      mapPos: [64.5, 26.5],
      wind: [-2.5, 0, 1.4],
      quiver: ['colossus_anvil', 'drill', 'thunder_keg', 'greek_fire'],
      starThresholds: [3800, 6100, 8500],
      briefing: 'Reinforced Iron Vault bunkers protect the Frost-Hold garrison. Drop the 5-Ton Colossus Anvil vertically onto the iron roof!',
      ...b
    });
  }

  // Op 15: Highjarl's Summit Citadel (Region 3 Finale)
  {
    const b = createBuilder();
    b.addGatehouse({ cx: 11.8, cz: 0, spanZ: 5.4, pierH: 3.0, pierMat: 'ice_block', lintelMat: 'iron_vault', centerBarrel: true, hangingBrazier: true, topUnit: 'guard' });
    b.addTower({ cx: 16.8, cz: -5.4, stories: 3, pillarMat: 'ice_block', beamMat: 'stone_pillar', topEntity: 'captain', midBarrel: true });
    b.addTower({ cx: 16.8, cz: 5.4, stories: 3, pillarMat: 'ice_block', beamMat: 'stone_pillar', topEntity: 'captain', midEntity: 'chest' });
    b.addIronVaultChamber({ cx: 18.8, cz: 0, width: 4.4, depth: 4.4, height: 2.9, insideEntity: 'alchemist', topEntity: null });
    b.addTower({ cx: 18.8, cz: 0, baseY: 3.48, width: 3.6, depth: 3.6, stories: 2, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'banner' });
    b.addEntity('chest', 23.0, 0, 0);

    levels.push({
      id: 'op_15',
      opNumber: 15,
      regionId: 'frostpeak',
      biome: 'frostpeak',
      name: 'Highjarl’s Summit Citadel',
      mapPos: [64.2, 19.2],
      wind: [-2.6, 0, -2.4],
      quiver: ['colossus_anvil', 'thunder_keg', 'drill', 'greek_fire', 'grapple'],
      starThresholds: [4500, 7200, 9800],
      briefing: 'Regional Boss Citadel atop the glacier peak! Crack the icy outer gate, shatter the central Iron Vault, and claim the summit.',
      ...b
    });
  }

  // =========================================================================
  // REGION 4: IRONCROWN CALDERA (Ops 16 - 20)
  // =========================================================================

  // Op 16: Ashgate Basalt Outpost
  {
    const b = createBuilder();
    b.addGatehouse({ cx: 13.5, cz: -3.5, spanZ: 4.2, pierH: 3.1, pierMat: 'iron_vault', lintelMat: 'stone_pillar', centerBarrel: true, topUnit: 'guard' });
    b.addGatehouse({ cx: 13.5, cz: 3.5, spanZ: 4.2, pierH: 3.1, pierMat: 'iron_vault', lintelMat: 'stone_pillar', centerBarrel: true, topUnit: 'guard' });
    b.addTower({ cx: 18.8, cz: 0, width: 4.2, depth: 4.2, stories: 3, storyH: 2.6, pillarMat: 'stone_pillar', beamMat: 'iron_vault', topEntity: 'captain', midEntity: 'alchemist', hangingBrazier: true });
    b.addEntity('banner', 23.0, 0, -3.5);
    b.addEntity('chest', 23.0, 0, 3.5);

    levels.push({
      id: 'op_16',
      opNumber: 16,
      regionId: 'ironcrown',
      biome: 'ironcrown',
      name: 'Ashgate Basalt Outpost',
      mapPos: [72.5, 76.5],
      wind: [1.8, 0, -2.2],
      quiver: ['drill', 'thunder_keg', 'colossus_anvil', 'boulder'],
      starThresholds: [3800, 6200, 8600],
      briefing: 'Welcome to Ironcrown Caldera! Lava moats surround iron-pier gates — knock defenders off the basalt ledge into the molten river below.',
      ...b
    });
  }

  // Op 17: Magma Gorge Span
  {
    const b = createBuilder();
    b.addTower({ cx: 15.0, cz: -6.2, stories: 3, storyH: 2.55, pillarMat: 'stone_pillar', beamMat: 'iron_vault', topEntity: 'captain', midBarrel: true });
    b.addTower({ cx: 15.0, cz: 6.2, stories: 3, storyH: 2.55, pillarMat: 'stone_pillar', beamMat: 'iron_vault', topEntity: 'captain', midEntity: 'chest' });
    b.addRopeBridgeZ({ cx: 15.0, zStart: -3.4, zEnd: 3.4, y: 4.8, segments: 4, onBridgeEntity: 'alchemist', hasBarrel: true });
    b.addTower({ cx: 20.8, cz: 0, stories: 3, storyH: 2.5, pillarMat: 'timber_beam', beamMat: 'plank_scaffold', topEntity: 'banner', hangingBrazier: true, midBarrel: true });

    levels.push({
      id: 'op_17',
      opNumber: 17,
      regionId: 'ironcrown',
      biome: 'ironcrown',
      name: 'Magma Gorge Span',
      mapPos: [80.5, 69.5],
      wind: [-2.4, 0, 2.9],
      quiver: ['grapple', 'greek_fire', 'thunder_keg', 'cluster', 'boulder'],
      starThresholds: [4000, 6500, 9000],
      briefing: 'A long wooden suspension span stretches between twin obsidian bastions. Torch it with Greek Fire or yank both towers inward with the Grapple Flail!',
      ...b
    });
  }

  // Op 18: Obsidian Alchemist Crucible
  {
    const b = createBuilder();
    b.addIronVaultChamber({ cx: 13.5, cz: 0, insideEntity: 'alchemist', topEntity: 'captain' });
    b.addScaffoldingStack({ cx: 17.8, cz: -4.8, tiers: 3, topEntity: 'alchemist', barrelTier: 0 });
    b.addScaffoldingStack({ cx: 17.8, cz: 4.8, tiers: 3, topEntity: 'alchemist', barrelTier: 0 });
    b.addBlock('alchemist_barrel', 17.8, 0, -1.6, 0.9, 1.15, 0.9);
    b.addBlock('alchemist_barrel', 17.8, 0, 1.6, 0.9, 1.15, 0.9);
    b.addTower({ cx: 22.0, cz: 0, width: 4.0, depth: 4.0, stories: 3, pillarMat: 'stone_pillar', beamMat: 'timber_beam', topEntity: 'banner', midEntity: 'chest', hangingBrazier: true });

    levels.push({
      id: 'op_18',
      opNumber: 18,
      regionId: 'ironcrown',
      biome: 'ironcrown',
      name: 'Obsidian Alchemist Crucible',
      mapPos: [82.2, 53.5],
      wind: [2.2, 0, 2.0],
      quiver: ['drill', 'greek_fire', 'cluster', 'thunder_keg'],
      starThresholds: [4200, 6800, 9400],
      briefing: 'The Iron King’s chief alchemists stockpile volatile black powder behind a front Iron Bunker. Loft a Greek Fire cauldron over the bunker for massive chain blasts!',
      ...b
    });
  }

  // Op 19: Outer Ring Bastion
  {
    const b = createBuilder();
    // Outer defensive wall
    b.addGatehouse({ cx: 11.8, cz: -4.6, spanZ: 4.2, pierH: 3.0, pierMat: 'iron_vault', lintelMat: 'iron_vault', centerBarrel: true, topUnit: 'guard' });
    b.addGatehouse({ cx: 11.8, cz: 0, spanZ: 4.2, pierH: 3.0, pierMat: 'stone_pillar', lintelMat: 'iron_vault', centerBarrel: true, hangingBrazier: true, topUnit: 'captain' });
    b.addGatehouse({ cx: 11.8, cz: 4.6, spanZ: 4.2, pierH: 3.0, pierMat: 'iron_vault', lintelMat: 'iron_vault', centerChest: true, topUnit: 'guard' });
    // Inner twin towers
    b.addTower({ cx: 18.4, cz: -4.2, width: 3.8, depth: 3.8, stories: 3, storyH: 2.6, pillarMat: 'stone_pillar', beamMat: 'iron_vault', topEntity: 'captain', midBarrel: true });
    b.addTower({ cx: 18.4, cz: 4.2, width: 3.8, depth: 3.8, stories: 3, storyH: 2.6, pillarMat: 'stone_pillar', beamMat: 'iron_vault', topEntity: 'banner', midEntity: 'alchemist' });
    b.addEntity('chest', 22.5, 0, 0);

    levels.push({
      id: 'op_19',
      opNumber: 19,
      regionId: 'ironcrown',
      biome: 'ironcrown',
      name: 'Concentric Ring Bastion',
      mapPos: [79.5, 39.5],
      wind: [-2.8, 0, -2.5],
      quiver: ['colossus_anvil', 'drill', 'thunder_keg', 'grapple', 'boulder'],
      starThresholds: [4600, 7500, 10400],
      briefing: 'A formidable iron-and-stone outer curtain shields twin command towers. Breach the center keystone arch or drop the Colossus Anvil behind the wall!',
      ...b
    });
  }

  // Op 20: THE IRON KING'S DREAD KEEP (Final Campaign Boss Citadel!)
  {
    const b = createBuilder();
    // Outer Concentric Curtain Gateways
    b.addGatehouse({
      cx: 11.2,
      cz: -5.2,
      spanZ: 4.4,
      pierH: 3.1,
      pierMat: 'iron_vault',
      lintelMat: 'stone_pillar',
      centerBarrel: true,
      hangingBrazier: true,
      topUnit: 'guard'
    });
    b.addGatehouse({
      cx: 11.2,
      cz: 0,
      spanZ: 4.6,
      pierH: 3.1,
      pierMat: 'stone_pillar',
      lintelMat: 'iron_vault',
      centerBarrel: true,
      hangingBrazier: true,
      topUnit: 'captain'
    });
    b.addGatehouse({
      cx: 11.2,
      cz: 5.2,
      spanZ: 4.4,
      pierH: 3.1,
      pierMat: 'iron_vault',
      lintelMat: 'stone_pillar',
      centerChest: true,
      topUnit: 'guard'
    });

    // Flanking 3-story Obsidian Watchtowers with War Banners
    b.addTower({
      cx: 17.2,
      cz: -6.4,
      width: 3.8,
      depth: 3.8,
      stories: 3,
      storyH: 2.55,
      pillarMat: 'stone_pillar',
      beamMat: 'iron_vault',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midEntity: 'alchemist'
    });
    b.addTower({
      cx: 17.2,
      cz: 6.4,
      width: 3.8,
      depth: 3.8,
      stories: 3,
      storyH: 2.55,
      pillarMat: 'stone_pillar',
      beamMat: 'iron_vault',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midBarrel: true
    });

    // Central Dread Keep Throne Vault housing THE USURPER IRON KING!
    const vaultTop = b.addIronVaultChamber({
      cx: 19.2,
      cz: 0,
      width: 4.8,
      depth: 4.8,
      height: 3.1,
      insideEntity: 'iron_king',
      topEntity: null
    });
    b.addTower({
      cx: 19.2,
      cz: 0,
      baseY: vaultTop,
      width: 3.8,
      depth: 3.8,
      stories: 2,
      storyH: 2.45,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true
    });

    // Royal Treasury flanking chests
    b.addEntity('chest', 23.4, 0, -2.8);
    b.addEntity('chest', 23.4, 0, 2.8);

    levels.push({
      id: 'op_20',
      opNumber: 20,
      regionId: 'ironcrown',
      biome: 'ironcrown',
      name: 'The Iron King’s Dread Keep',
      mapPos: [84.0, 27.5],
      wind: [-2.5, 0, 2.2],
      isBoss: true,
      quiver: ['colossus_anvil', 'fireball', 'thunder_keg', 'drill', 'cryo_sphere', 'grapple'],
      starThresholds: [6000, 9500, 13500],
      briefing: 'FINAL CONQUEST SIEGE! Breach the concentric obsidian gates, topple both Royal Standards, crack the Reinforced Throne Vault, and dethrone the Usurper Iron King!',
      ...b
    });
  }

  if (V2_CASTLES) levels.forEach(applyBunkers);
  if (V2_CASTLES) levels.forEach((l) => { l.minShots = minShotsForOp(l.opNumber); });
  if (V2_CASTLES) applyLevelTuning(levels);

  return levels.map((lvl) => ({
    id: lvl.id,
    opNumber: lvl.opNumber,
    regionId: lvl.regionId,
    biome: lvl.biome,
    name: lvl.name,
    mapPos: lvl.mapPos,
    wind: lvl.wind,
    isBoss: Boolean(lvl.isBoss),
    quiver: lvl.quiver,
    starThresholds: lvl.starThresholds,
    minShots: lvl.minShots,
    par: lvl.par,
    briefing: lvl.briefing,
    blocks: lvl.blocks,
    entities: lvl.entities,
    constraints: lvl.constraints
  }));
}

export const CAMPAIGN_LEVELS = buildAllLevels();

/**
 * Generates an escalating Procedural Royal Skirmish Fortress across all 4 Biomes!
 */
export function generateEndlessSkirmishLevel(wave = 1) {
  const biomes = ['greenwood', 'stormcoast', 'frostpeak', 'ironcrown'];
  const biome = biomes[(wave - 1) % biomes.length];
  const b = createBuilder();

  const pillarMat =
    biome === 'frostpeak' ? 'ice_block' : biome === 'greenwood' ? 'timber_beam' : 'stone_pillar';
  const beamMat = biome === 'ironcrown' ? 'iron_vault' : 'timber_beam';
  const stories = Math.min(3, 2 + Math.floor(wave / 3));

  // Front Twin Gatehouses
  b.addGatehouse({
    cx: 12.6,
    cz: -3.8,
    spanZ: 4.2,
    pierH: 2.9,
    pierMat: pillarMat,
    lintelMat: beamMat,
    centerBarrel: true,
    hangingBrazier: wave >= 2,
    topUnit: 'guard'
  });
  b.addGatehouse({
    cx: 12.6,
    cz: 3.8,
    spanZ: 4.2,
    pierH: 2.9,
    pierMat: pillarMat,
    lintelMat: beamMat,
    centerChest: true,
    topUnit: 'guard'
  });

  // Central Vault or Multi-Story Keep
  if (wave >= 2) {
    const vTop = b.addIronVaultChamber({
      cx: 18.2,
      cz: 0,
      width: 4.4,
      depth: 4.4,
      height: 2.8,
      insideEntity: 'captain',
      topEntity: null
    });
    b.addTower({
      cx: 18.2,
      cz: 0,
      baseY: vTop,
      stories: 2,
      pillarMat: 'stone_pillar',
      beamMat: 'timber_beam',
      roofMat: 'slate_roof',
      topEntity: 'banner',
      midBarrel: true
    });
  } else {
    b.addTower({
      cx: 18.0,
      cz: 0,
      stories,
      pillarMat,
      beamMat,
      roofMat: 'slate_roof',
      topEntity: 'captain',
      midBarrel: true,
      hangingBrazier: true
    });
  }

  // Rear Flanking Spires
  b.addTower({
    cx: 22.4,
    cz: -4.8,
    stories: 2,
    pillarMat,
    beamMat: 'plank_scaffold',
    roofMat: 'slate_roof',
    topEntity: 'alchemist',
    midEntity: 'chest'
  });
  b.addTower({
    cx: 22.4,
    cz: 4.8,
    stories: 2,
    pillarMat,
    beamMat: 'plank_scaffold',
    roofMat: 'slate_roof',
    topEntity: 'banner'
  });

  const windMag = Math.min(3.2, 0.6 + wave * 0.35);
  const windAngle = wave * 1.7;

  return {
    id: `skirmish_${wave}`,
    opNumber: 0,
    regionId: biome,
    biome,
    name: `Royal Skirmish Wave ${wave}`,
    wind: [
      Number((Math.cos(windAngle) * windMag).toFixed(2)),
      0,
      Number((Math.sin(windAngle) * windMag).toFixed(2))
    ],
    quiver: ['colossus_anvil', 'thunder_keg', 'drill', 'greek_fire', 'grapple', 'cluster'],
    starThresholds: [2800 + wave * 250, 4600 + wave * 400, 6600 + wave * 550],
    briefing: `Procedural Royal Bounty Wave ${wave}! Demolish the randomized stronghold for escalating Crown Gold.`,
    ...b.exportData()
  };
}

export function getCampaignLevel(idOrIndex) {
  if (typeof idOrIndex === 'number') {
    return CAMPAIGN_LEVELS[idOrIndex] || CAMPAIGN_LEVELS[0];
  }
  return CAMPAIGN_LEVELS.find((l) => l.id === idOrIndex) || CAMPAIGN_LEVELS[0];
}

/**
 * Generates a balanced Symmetric Duel Fortress for 1v1 Pass-and-Play / Online Siege Duels!
 */
export function buildDuelFortressTemplate() {
  const b = createBuilder();
  b.addGatehouse({
    cx: 13.0,
    cz: -3.8,
    spanZ: 4.2,
    pierH: 2.9,
    pierMat: 'stone_pillar',
    lintelMat: 'timber_beam',
    centerBarrel: true,
    topUnit: 'guard'
  });
  b.addGatehouse({
    cx: 13.0,
    cz: 3.8,
    spanZ: 4.2,
    pierH: 2.9,
    pierMat: 'stone_pillar',
    lintelMat: 'timber_beam',
    centerChest: true,
    topUnit: 'guard'
  });
  const topY = b.addIronVaultChamber({
    cx: 18.4,
    cz: 0,
    width: 4.4,
    depth: 4.4,
    height: 2.9,
    insideEntity: 'crown_vault',
    topEntity: null
  });
  b.addTower({
    cx: 18.4,
    cz: 0,
    baseY: topY,
    width: 3.6,
    depth: 3.6,
    stories: 2,
    storyH: 2.35,
    pillarMat: 'stone_pillar',
    beamMat: 'timber_beam',
    roofMat: 'slate_roof',
    topEntity: 'captain',
    hangingBrazier: true
  });
  b.addTower({
    cx: 22.4,
    cz: -4.8,
    stories: 2,
    storyH: 2.4,
    pillarMat: 'timber_beam',
    beamMat: 'plank_scaffold',
    topEntity: 'banner'
  });
  b.addTower({
    cx: 22.4,
    cz: 4.8,
    stories: 2,
    storyH: 2.4,
    pillarMat: 'timber_beam',
    beamMat: 'plank_scaffold',
    topEntity: 'banner'
  });
  return {
    id: 'duel_twin_citadel',
    name: 'Twin Crown Vault Citadel',
    biome: 'stormcoast',
    wind: [-1.2, 0, 1.4],
    starThresholds: [3500, 5800, 8200],
    blocks: b.blocks,
    entities: b.entities,
    constraints: b.constraints
  };
}
