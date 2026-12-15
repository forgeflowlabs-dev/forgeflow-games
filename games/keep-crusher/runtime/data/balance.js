/**
 * Keep Crusher — Difficulty & Structural Balance (single source of truth)
 *
 * Every number that decides "how hard is a castle" lives here, so that
 *  - the simulation (campaign, castle builder test siege, online/pass-and-play duels) and
 *  - the headless balance harness (tools/balance_harness.mjs)
 * read the SAME constants. Both duel seats run the same code and therefore the same values.
 *
 * ─── THE OWNER SWITCH ─────────────────────────────────────────────────────────
 *   BALANCE.barrelMode picks what explosive Alchemist Barrels do:
 *     'legacy'  original behaviour (7.4 m blast, one barrel flattens a castle) - kept for A/B only
 *     'retune'  every barrel stays, but is a LOCAL, capped blast (a bit more than one shot of damage)
 *     'hybrid'  barrels are rare themed set pieces (<=1 per castle, only on a few ops), weak,
 *               and the points for blocks it destroys are halved (no score farming)
 *     'remove'  barrels do not exist: they are dropped from every castle, the Castle Architect
 *               palette hides the Powder Keg, and shared codes that contain one load without it
 *   Flip it by changing the one string below (or setBalance({ barrelMode }) in tests).
 * ──────────────────────────────────────────────────────────────────────────────
 */

export const BALANCE = {
  barrelMode: 'retune',
  // 'legacy' = pre-2026-12-08 numbers (baseline for the harness), 'v2' = retuned structure
  structure: 'v2'
};

export function setBalance(partial) {
  Object.assign(BALANCE, partial || {});
  return BALANCE;
}

export const BARREL_MODES = ['legacy', 'retune', 'hybrid', 'remove'];

/** Ops (1-based) that keep their single barrel in 'hybrid' mode: themed powder set pieces only. */
export const HYBRID_BARREL_OPS = [8, 18, 20];

export const BARREL_PARAMS = {
  legacy: {
    keep: 'all',
    radius: 7.4,
    force: 145,
    damage: 240,
    falloffExp: 1.15,
    maxDeltaV: Infinity, // m/s change of velocity cap per block (Infinity = unmassed raw impulse, as before)
    igniteRadius: 4.2,
    entityDamageMult: 0.85,
    damageKey: 'thunder_keg', // material multiplier row used for the blast damage
    scoreMult: 1.0,
    hp: 26,
    maxPerCastle: Infinity,
    relocate: false // true = a barrel standing under a slab is moved in FRONT of it (near, not under, the supports)
  },
  retune: {
    keep: 'all',
    radius: 3.6,
    force: 60,
    damage: 150,
    falloffExp: 1.5,
    maxDeltaV: 6.5,
    igniteRadius: 2.2,
    entityDamageMult: 0.7,
    damageKey: 'barrel_blast', // no per-material bonus: a barrel is ~1.x shots of damage, not 1.8x on stone
    scoreMult: 0.75,
    hp: 40,
    maxPerCastle: 2,
    relocate: true
  },
  hybrid: {
    keep: 'themed',
    radius: 3.0,
    force: 48,
    damage: 120,
    falloffExp: 1.6,
    maxDeltaV: 5.0,
    igniteRadius: 1.8,
    entityDamageMult: 0.7,
    damageKey: 'barrel_blast',
    scoreMult: 0.5,
    hp: 40,
    maxPerCastle: 1,
    relocate: true
  },
  remove: {
    keep: 'none',
    radius: 0,
    force: 0,
    damage: 0,
    falloffExp: 1.5,
    maxDeltaV: 0,
    igniteRadius: 0,
    entityDamageMult: 0,
    damageKey: 'barrel_blast',
    scoreMult: 0,
    hp: 40,
    maxPerCastle: 0,
    relocate: false
  }
};

export const STRUCTURE_PARAMS = {
  legacy: {
    hpByRegion: { greenwood: 1, stormcoast: 1, frostpeak: 1, ironcrown: 1 },
    keystoneHpMult: 1,
    massMult: 1,
    keystoneTipMult: 1,
    blockFriction: 0, // 0 = cannon default contact (original behaviour)
    blockImpactMult: 1, // damage multiplier for block-on-block crashes (domino strength)
    aoeDamageMult: 1, // ... and how hard they hit blocks
    aoeRadiusMult: 1, // player ordnance blasts (keg, fireball, drill breach, cryo) radius scale
    entityAoeMult: 1, // ... and how hard they hit garrison units
    payloadMaxDeltaV: Infinity, // m/s cap for blocks shoved by Thunder-Keg / fireball / drill blasts
    alchemist: { radius: 4.5, force: 95, damage: 130, maxDeltaV: Infinity, igniteRadius: 3.5 },
    fire: { rateMult: 1, dmgKey: 'greek_fire', spreadRadius: 2.65, spreadInterval: 0.65, duration: Infinity }
  },
  v2: {
    hpByRegion: { greenwood: 1.3, stormcoast: 1.55, frostpeak: 1.85, ironcrown: 2.2 },
    keystoneHpMult: 1.5,
    massMult: 1.35,
    keystoneTipMult: 0.6,
    blockFriction: 0.62,
    blockImpactMult: 0.6,
    aoeRadiusMult: 0.72,
    entityAoeMult: 0.55,
    aoeDamageMult: 0.85,
    payloadMaxDeltaV: 11,
    // the Royal Alchemist (an enemy that bursts when killed) is an explosive too: same local rules as a barrel
    alchemist: { radius: 3.4, force: 55, damage: 90, maxDeltaV: 6.5, igniteRadius: 1.6 },
    // fire hurts and spreads, but no longer eats a whole timber castle in 3 seconds
    fire: { rateMult: 0.9, dmgKey: 'burn', spreadRadius: 2.0, spreadInterval: 0.9, duration: 5.0 }
  }
};

/**
 * Minimum-shots floor ("no 1-hit pony"). A level cannot be cleared in fewer volleys than this: after volley k the
 * defenders may fall only up to ceil(total * k / minShots); the rest are "braced" (see PhysicsWorld.damageEntity).
 * 2 volleys for the opening ops, 3 from the middle of the campaign, 4-5 for the late keeps and the boss.
 */
export function minShotsForOp(op) {
  if (op <= 8) return 2;
  if (op <= 15) return 3;
  if (op <= 19) return 4;
  return 5;
}

/** Extra block-HP for castles that were still collapsing too easily after the regional multiplier (measured, see report). */
export const OP_HP_BONUS = { 3: 1.3, 14: 1.25 };

/**
 * ONE SHOT-BUDGET STANDARD (owner request 2026-12-08), used by the harness, the sim, the HUD and the tests.
 *
 *   minShots(op)  floor the rules enforce: no level can be cleared faster (defenders brace behind cover until
 *                 volley k of minShots has been fired). 2 for ops 1-8, 3 for 9-15, 4 for 16-19, 5 for op 20.
 *   par(op)       the fewest shots the solver/bot clears the level in (measured by tools/balance_harness.mjs,
 *                 never below minShots). Stored in level_tuning.js.
 *   slack(op)     spare shots: 2 for ops 1-14, 1 for ops 15-20 (shrinks with difficulty). Was 3 for ops 1-6 until the
 *                 2026-12-09 star-tightening (owner: 3 stars were too easy).
 *   budget(op)    = par + slack = the quiver length. Out of shots with a defender alive = defeat.
 *   stars         1 = clear. 2 = clear within par + max(1, slack - 1) shots AND score >= stars[1].
 *                 3 = clear within par + floor((slack - 1) / 2) shots (= par: no spare shot) AND score >= stars[2]
 *                 (stars[2] = 92% of the BEST exact-aim run inside the 3-star shot bound, so a flawless run always gets
 *                 3 stars; stars[1] = 70% of it for 2 stars, stars[0] = 30% for 1 star; see tools/write_tuning.mjs).
 *   par           = fewest shots of any exact-aim (jitter 0) scripted strategy, never below minShots.
 *   Measured star rates (tools/star_calibrate.mjs, all 20 ops): flawless reference 100%, competent (3 best strategies,
 *   0.5-0.8 m aim error) ~20%, sloppy (2-3 m) ~15%, careless (4-6 m) ~6%.
 */
export function slackForOp(op) {
  return op <= 14 ? 2 : 1;
}
export function budgetFor(par, op) {
  return par + slackForOp(op);
}
export function starShotBounds(par, budget) {
  const slack = Math.max(1, budget - par);
  return { two: par + Math.max(1, slack - 1), three: par + Math.floor((slack - 1) / 2) };
}

/** Snapshot of the active balance for one level (the sim reads this once in its constructor). */
export function resolveBalance(levelDef = {}) {
  const barrelMode = BARREL_PARAMS[BALANCE.barrelMode] ? BALANCE.barrelMode : 'retune';
  const structure = STRUCTURE_PARAMS[BALANCE.structure] ? BALANCE.structure : 'v2';
  const st = STRUCTURE_PARAMS[structure];
  const regionMult = (st.hpByRegion[levelDef.regionId] ?? 1) * (structure === 'v2' ? OP_HP_BONUS[levelDef.opNumber] ?? 1 : 1);
  return {
    barrelMode,
    barrel: BARREL_PARAMS[barrelMode],
    structure,
    hpMult: regionMult,
    keystoneHpMult: st.keystoneHpMult,
    massMult: st.massMult,
    keystoneTipMult: st.keystoneTipMult,
    blockFriction: st.blockFriction,
    blockImpactMult: st.blockImpactMult,
    payloadMaxDeltaV: st.payloadMaxDeltaV,
    aoeRadiusMult: st.aoeRadiusMult,
    aoeDamageMult: st.aoeDamageMult,
    entityAoeMult: st.entityAoeMult,
    alchemist: st.alchemist,
    fire: st.fire
  };
}

/**
 * Applies the barrel mode to a list of block definitions. Returns a new array (the level data is
 * never mutated, so switching modes at runtime is safe). Used by the sim AND the architect editor.
 * Pure function of (blocks, levelDef, mode): both duel seats compute the identical castle.
 */
export function filterBarrels(blocks, levelDef = {}) {
  const { barrel } = resolveBalance(levelDef);
  if (barrel.keep === 'all' && !barrel.relocate && barrel.maxPerCastle === Infinity) return blocks;
  const isBarrel = (b) => b.material === 'alchemist_barrel';
  if (barrel.keep === 'none') return blocks.filter((b) => !isBarrel(b));
  // 'themed': only the themed ops keep a barrel. Custom/duel/skirmish levels (no opNumber) get none.
  if (barrel.keep === 'themed' && !HYBRID_BARREL_OPS.includes(levelDef.opNumber)) {
    return blocks.filter((b) => !isBarrel(b));
  }
  const others = blocks.filter((b) => !isBarrel(b));
  const ents = levelDef.entities || [];
  const box = (b, grow = 0) => ({
    x0: b.pos[0] - b.size[0] / 2 - grow,
    x1: b.pos[0] + b.size[0] / 2 + grow,
    y0: b.pos[1] - b.size[1] / 2,
    y1: b.pos[1] + b.size[1] / 2,
    z0: b.pos[2] - b.size[2] / 2 - grow,
    z1: b.pos[2] + b.size[2] / 2 + grow
  });
  const hit = (a, c) => a.x0 < c.x1 && a.x1 > c.x0 && a.y0 < c.y1 && a.y1 > c.y0 && a.z0 < c.z1 && a.z1 > c.z0;
  const placed = [];
  const free = (cand, selfId) => {
    const cb = box(cand, 0.04);
    for (const o of others) if (hit(cb, box(o))) return false;
    for (const p of placed) if (hit(cb, box(p))) return false;
    for (const e of ents) {
      const eb = { x0: e.pos[0] - 0.55, x1: e.pos[0] + 0.55, y0: e.pos[1] - 0.8, y1: e.pos[1] + 0.8, z0: e.pos[2] - 0.55, z1: e.pos[2] + 0.55 };
      if (hit(cb, eb)) return false;
    }
    return true;
  };
  const kept = [];
  for (const b of blocks.filter(isBarrel)) {
    let cand = b;
    if (barrel.relocate) {
      const bb = box(b);
      const covers = others.filter(
        (o) => {
          const ob = box(o);
          return ob.y0 >= bb.y1 - 0.2 && ob.y0 <= bb.y1 + 2.0 && ob.x0 < bb.x1 + 0.2 && ob.x1 > bb.x0 - 0.2 && ob.z0 < bb.z1 + 0.2 && ob.z1 > bb.z0 - 0.2;
        }
      );
      if (covers.length) {
        const frontX = Math.min(...covers.map((o) => o.pos[0] - o.size[0] / 2));
        let ok = null;
        for (const off of [0.65, 1.2, 1.9]) {
          const moved = { ...b, pos: [frontX - b.size[0] / 2 - off, b.pos[1], b.pos[2]] };
          if (free(moved, b.id)) {
            ok = moved;
            break;
          }
        }
        if (!ok) continue; // nowhere sensible to stand it: the keg is dropped
        cand = ok;
      } else if (!free(cand, b.id)) {
        continue;
      }
    }
    // never two kegs within 6 m of each other (no keg-to-keg chain reactions across the castle)
    const near = kept.some((k) => Math.hypot(k.pos[0] - cand.pos[0], k.pos[2] - cand.pos[2]) < 6.0);
    if (near) continue;
    if (kept.length >= barrel.maxPerCastle) continue;
    kept.push(cand);
    placed.push(cand);
  }
  // keep original block order (ids are stable, so duel seats / sync agree)
  const keptIds = new Map(kept.map((k) => [k.id, k]));
  return blocks.filter((b) => !isBarrel(b) || keptIds.has(b.id)).map((b) => (isBarrel(b) ? keptIds.get(b.id) : b));
}

export function barrelsEnabled() {
  return BARREL_PARAMS[BALANCE.barrelMode]?.keep !== 'none';
}


/**
 * STAR GATE (2026-12-10, owner: Angry-Birds style). Op N needs a minimum TOTAL of stars earned across the campaign, on top of
 * clearing op N-1, so a player cannot skip ahead on 1-star clears but can always progress by replaying earlier ops for stars.
 *
 *   needed(N) = 0 for N <= 3, else round(1.5 x (N - 3))      -> op 4: 2, op 10: 11, op 15: 18, op 20: 26 (of 60)
 *
 * Soft-lock freedom (checked in tests/balance_tests.mjs): when op N is the next op, ops 1..N-1 are open and replayable, so
 * 3 x (N - 1) stars are obtainable; needed(N) never exceeds 55% of that and never exceeds what a pure 2-star player
 * (2 x (N - 1)) earns with 25% spare. The harness shows the best exact-aim run reaches 3 stars on all 20 ops.
 * Old saves are grandfathered: every op already unlocked when this shipped stays playable (see grandfatherOp in scoring.js).
 */
export const STAR_GATE_FREE_OPS = 3;
export const STAR_GATE_PER_OP = 1.5;
export const TOTAL_STARS_MAX = 60;
export function starsNeededForOp(op) {
  const n = Math.max(1, Math.floor(op || 1));
  return n <= STAR_GATE_FREE_OPS ? 0 : Math.round(STAR_GATE_PER_OP * (n - STAR_GATE_FREE_OPS));
}
