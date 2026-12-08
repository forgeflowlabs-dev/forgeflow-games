// Timed potion buffs (v4.1). State lives in `game.progress.buffs` ({id: ticksLeft}) so it persists in saves
// with NO save-format change (progress is saved verbatim); Combat links it to `inventory.buffs` every tick.
// Numbers: research/terraria/04 §4 — Regeneration +2 HP/s for 8 min, Ironskin +8 defense for 8 min.
export const BUFF_TICKS = 8 * 60 * 60;     // 8 minutes @ 60 tps

export const BUFFS = {
  ironskin: { name: 'Ironskin', color: '#c8b070', effect: { defense: 8 } },
  regeneration: { name: 'Regeneration', color: '#e86d8a', effect: { regen: 2 } },   // Inventory.accessoryEffects().regen = HP/s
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
