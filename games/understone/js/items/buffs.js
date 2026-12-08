// Timed potion buffs (v4.1). State lives in `game.progress.buffs` ({id: ticksLeft}) so it persists in saves
// with NO save-format change (progress is saved verbatim); Combat links it to `inventory.buffs` every tick.
// Numbers: research/terraria/04 §4 — Regeneration +2 HP/s for 8 min, Ironskin +8 defense for 8 min.
export const BUFF_TICKS = 8 * 60 * 60;     // 8 minutes @ 60 tps

export const BUFFS = {
  ironskin: { name: 'Ironskin', color: '#c8b070', effect: { defense: 8 } },
  regeneration: { name: 'Regeneration', color: '#e86d8a', effect: { regen: 2 } },   // Inventory.accessoryEffects().regen = HP/s
  // ---- v4.2 alchemy set. All magnitudes below are [T] tuning (the research folder only documents Ironskin + Regeneration) ----
  swiftness:   { name: 'Swiftness',   color: '#7ad8ff', effect: { moveSpeed: 1.25 } },       // [T] +25% run speed
  nightsight:  { name: 'Nightsight',  color: '#c8d8ff', effect: { nightVision: true } },     // brightens the dark around you (events.js overlay)
  seeker:      { name: 'Seeker',      color: '#ff8a6a', effect: { hunter: true } },          // marks enemies through walls (events.js overlay)
  prospector:  { name: 'Prospector',  color: '#d8c070', effect: { mineSpeed: 1.25 } },       // [T] +25% mining speed (player.js)
  featherfall: { name: 'Featherfall', color: '#f0f0ff', effect: { noFallDamage: true } },
  hawkeye:     { name: 'Hawkeye',     color: '#ffd04a', effect: { critBonus: 0.10 } },       // [T] +10% crit
  gillbreath:  { name: 'Gillbreath',  color: '#4ab0d8', effect: { breathing: true } },       // no drowning (player.js)
  cinderskin:  { name: 'Cinderskin',  color: '#ff7a3a', effect: { fireproof: true } },       // immune to lava + hellstone burn (player.js)
  lodesight:   { name: 'Lodesight',   color: '#7affc8', effect: { spelunker: true } },       // glints ore + chests nearby (events.js overlay)
};

// fold every active buff into an accessoryEffects() accumulator
export function applyBuffEffects(e, buffs) {
  if (!buffs) return e;
  for (const [id, left] of Object.entries(buffs)) {
    const b = BUFFS[id];
    if (!b || !(left > 0)) continue;
    e.defense += b.effect.defense ?? 0;
    e.regen += b.effect.regen ?? 0;
    e.moveSpeed *= b.effect.moveSpeed ?? 1;
    e.critBonus += b.effect.critBonus ?? 0;
    e.mineSpeed = (e.mineSpeed ?? 1) * (b.effect.mineSpeed ?? 1);
    for (const flag of ['noFallDamage', 'nightVision', 'hunter', 'breathing', 'fireproof', 'spelunker']) if (b.effect[flag]) e[flag] = true;
  }
  return e;
}

export function addBuff(buffs, id, ticks = BUFF_TICKS) {
  if (!BUFFS[id]) return false;
  buffs[id] = Math.max(buffs[id] ?? 0, ticks);   // re-drinking refreshes, never stacks
  return true;
}

// decrement; returns the ids that just expired
export function tickBuffs(buffs) {
  const gone = [];
  for (const id of Object.keys(buffs)) {
    if (!BUFFS[id]) { delete buffs[id]; continue; }   // unknown id from a newer/older save
    if (--buffs[id] <= 0) { delete buffs[id]; gone.push(id); }
  }
  return gone;
}
