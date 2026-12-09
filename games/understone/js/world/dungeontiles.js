// v4.3 Dungeons: tile registry additions for the underground discovery structures (js/world/dungeons.js, js/world/traps.js).
// Tile ids are persisted in saves (append-only). herbs.js appends its plant tiles AFTER world.js, and published v4.2 saves already contain
// them, so these MUST be registered after herbs.js: importing it first guarantees the order (ES modules evaluate dependencies first).
// Every tile here is breakable with a plain pickaxe (pick <= 40) except the puzzle gate (Gold pick fallback), so no structure can trap a player.
import '../items/herbs.js';
import { TILES, T } from './world.js';

function ensure(name, p = {}) {
  if (name in T) return T[name];
  const id = TILES.length;
  T[name] = id;
  const solid = p.solid ?? false;
  TILES.push({
    id, name, solid, platform: p.platform ?? false,
    mult: p.mult ?? (solid ? 1 : 100), pick: p.pick ?? 0, grassTo: null, axe: false, hammer: false,
    drops: 'drops' in p ? p.drops : null,
    lightEmit: p.light ?? null, lightBlock: p.lightBlock ?? solid,
    color: p.color ?? '#f0f', merge: p.merge ?? 'rock', falls: false,
    touchDamage: p.dmg ?? 0, touchKind: p.kind ?? 'spike', station: null, frameStyle: p.frame ?? (solid ? 'blob' : 'cross'),
  });
  return id;
}

// --- solid building blocks ---
ensure('cryptBrick',  { solid: true, drops: 'stone', color: '#5a5560' });
ensure('templeBrick', { solid: true, drops: 'stone', color: '#3f6a6a' });
ensure('forgeBrick',  { solid: true, drops: 'stone', color: '#4d3b3b' });
ensure('geodeShell',  { solid: true, drops: 'stone', color: '#6a5a78' });
ensure('fossilBone',  { solid: true, drops: 'stone', color: '#d9ceb0', mult: 1.5 });
ensure('crystalBlue', { solid: true, drops: null, color: '#7ad0ff', light: [0.28, 0.62, 0.95], lightBlock: false, mult: 2 });
ensure('puzzleGate',  { solid: true, drops: null, color: '#b89a52', pick: 55, mult: 0.5 });     // Gold pick breaks it; pressing every plate opens it
ensure('looseRock',   { solid: true, drops: 'stone', color: '#7b6f66' });                         // trap boulder: falls when its plate is pressed
ensure('dartTrapL',   { solid: true, drops: 'stone', color: '#6a626a' });                         // fires LEFT (telegraphed)
ensure('dartTrapR',   { solid: true, drops: 'stone', color: '#6a626a' });                         // fires RIGHT
ensure('lavaSpout',   { solid: true, drops: 'stone', color: '#6a3a2a', light: [0.7, 0.3, 0.08] });// drips a telegraphed lava drop
ensure('waterSpout',  { solid: true, drops: 'stone', color: '#3a6a7a', light: [0.15, 0.4, 0.5] }); // pours when its plate is pressed (temple)
// --- non-solid decor / triggers ---
ensure('pressurePlate',     { color: '#c9a25a' });   // trap plate: one-shot, the plate sinks and stays down
ensure('pressurePlateDown', { color: '#8a7040' });
ensure('switchPlate',       { color: '#7ad0c8', light: [0.1, 0.3, 0.3] });   // puzzle plate
ensure('switchPlateDown',   { color: '#4a8a84', light: [0.2, 0.6, 0.55] });
ensure('runeSlab',          { color: '#505868' });                                // puzzle readout (dim)
ensure('runeSlabLit',       { color: '#7ad0c8', light: [0.3, 0.8, 0.7] });
ensure('rustSpikes',        { color: '#9a7a62', dmg: 15, kind: 'spike', lightBlock: false });   // shallow spike bed: 15 dmg
ensure('rail',              { color: '#8a7a6a', lightBlock: false });
ensure('minecart',          { color: '#7a6a5a', lightBlock: false });
ensure('mineBeam',          { color: '#7a5a38', lightBlock: false });
ensure('shroomStem',        { color: '#c8d8e0', lightBlock: false });
ensure('glowShroom',        { color: '#58e0ff', light: [0.2, 0.75, 0.95], lightBlock: false, drops: 'mushroom' });
ensure('crystalCluster',    { color: '#b9a0ff', light: [0.5, 0.35, 0.95], lightBlock: false });
ensure('templeLamp',        { color: '#58e8c8', light: [0.2, 0.85, 0.7], lightBlock: false });
ensure('sarcophagus',       { color: '#8a8078', lightBlock: false });
ensure('bonePile',          { color: '#d8d0b8', lightBlock: false });
ensure('tent',              { color: '#a07a50', lightBlock: false });
ensure('fossilSkull',       { color: '#d9ceb0', lightBlock: false });
ensure('eggSac',            { color: '#9acb8a', light: [0.35, 0.8, 0.35], lightBlock: false });
ensure('forgeGlow',         { color: '#ff8a3a', light: [0.9, 0.45, 0.12], lightBlock: false });

export const DUNGEON_TILE_NAMES = ['cryptBrick', 'templeBrick', 'forgeBrick', 'geodeShell', 'fossilBone', 'crystalBlue', 'puzzleGate', 'looseRock', 'dartTrapL', 'dartTrapR',
  'lavaSpout', 'waterSpout', 'pressurePlate', 'pressurePlateDown', 'switchPlate', 'switchPlateDown', 'runeSlab', 'runeSlabLit', 'rustSpikes', 'rail', 'minecart', 'mineBeam',
  'shroomStem', 'glowShroom', 'crystalCluster', 'templeLamp', 'sarcophagus', 'bonePile', 'tent', 'fossilSkull', 'eggSac', 'forgeGlow'];
export { T, TILES };
