// Understone — connects the pure rules (achievements.js) to the running game and to the portal helper (ffg_achievements.js:
// ach.unlock -> forgeflow:achievement, local fallback for guests, idempotent). The game talks to it through `game.ach` with
// optional chaining, so a missing or failing achievement layer can never affect play; every method swallows its own errors.
// Lifetime counters live in the helper's own localStorage key (ffg_ach_understone): NO change to the published save format.
import { evaluate } from './achievements.js';

const TILE = 16;
const WORLD_H = 600;           // config.js WORLD_H: depth bands are fractions of it (same as spawner.depthBand)
const ORE = /Ore$|^hellstone$/;

export function createAchGlue({ game, ach }) {
  const pend = { kills: 0, crafts: 0, mined: 0, ores: 0, placed: 0 };    // flushed to the helper's counters on the next tick
  const prev = { dead: null, potionCd: 0, buffs: null, blood: false };
  const safe = (fn) => (...a) => { try { return fn(...a); } catch (e) { try { console.warn('[achievements]', e); } catch (_) { /* */ } return undefined; } };
  const flush = () => { for (const k of Object.keys(pend)) if (pend[k]) { ach.bump(k, pend[k]); pend[k] = 0; } };
  const counters = () => { const c = {}; for (const k of ['kills', 'crafts', 'mined', 'ores', 'placed', 'deaths', 'potions', 'bloodMoons']) c[k] = ach.get(k) + (pend[k] || 0); return c; };

  function snapshot() {
    const g = game, p = g.player, w = g.world;
    const dung = (w && w.structures && w.structures.dungeons) || [];
    const ty = p ? Math.floor((p.py + (p.h || 0) / 2) / TILE) : 0;
    return {
      fishCaught: (g.progress && g.progress.fishCaught) || 0,
      defeated: (g.progress && g.progress.defeated) || {},
      depth: p && !p.dead ? ty / WORLD_H : 0,
      dungeonsFound: dung.filter((d) => d.found).length,
      townTypes: ((g.npcs && g.npcs.npcs) || []).map((n) => n.type),
      hasStarmetal: !!(g.inventory && g.inventory.count('starmetalOre') > 0),
    };
  }

  /** edge events with no natural hook: dying, drinking a potion, a Blood Moon rising */
  function edges() {
    const p = game.player; if (!p) return;
    const dead = !!p.dead;
    if (prev.dead === false && dead) ach.bump('deaths');
    prev.dead = dead;
    const cd = p.potionCd || 0;
    if (prev.potionCd === 0 && cd > 0) ach.bump('potions');
    prev.potionCd = cd;
    const buffs = (game.inventory && game.inventory.buffs) || {};
    const bn = Object.keys(buffs).length;
    if (prev.buffs !== null && bn > prev.buffs) ach.bump('potions');
    prev.buffs = bn;
    const blood = !!game.bloodMoon;
    if (blood && !prev.blood) ach.bump('bloodMoons');
    prev.blood = blood;
  }

  const api = {
    /** an enemy died to the player (combat.js, next to onEnemyDeath). Boss minions (stones, pods) do not count as monsters. */
    kill: safe((e) => { if (e && !e.ownerId) pend.kills++; }),
    /** a recipe was crafted (crafting.js craft()) */
    crafted: safe(() => { pend.crafts++; }),
    /** a block was placed (player.js) */
    placed: safe(() => { pend.placed++; }),
    /** a tile / wall was broken: wired to player.onDig */
    dug: safe((tx, ty, info, extra) => {
      if (extra && extra.wall) return;
      pend.mined++;
      if (info && ORE.test(info.name || '')) pend.ores++;
    }),
    /** every game tick (cheap: real work every 30 ticks) */
    tick: safe(() => {
      edges();
      if (game.tick % 30 !== 0) return;
      flush();
      for (const s of evaluate(counters(), snapshot())) ach.unlock(s);
    }),
    snapshot: safe(snapshot),
    flush: safe(flush),
  };
  return api;
}
