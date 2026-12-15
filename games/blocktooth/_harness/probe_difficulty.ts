// BLOCKTOOTH — DIFFICULTY unit probe (core/difficulty.ts + its hooks). Fast (< 1 min). Exit 0 = every check passes.
//   node _harness/probe_difficulty.ts
// The balance TARGETS (clear rates per setting) are measured by probe_balance --difficulty + difficulty_report.ts;
// this probe pins the mechanics: monotone table, VS neutrality, wound ceiling / mend, heal scaling, surge events,
// save sanitising (old blobs load, bogus values fall back to Normal), per-setting determinism (same seed twice).
import { DIFFICULTIES, DIFFICULTY_IDS, NEUTRAL_DIFFICULTY, diffOf, hpCeiling, difficultyOf } from '../src/core/difficulty.ts';
import { createWorld, stepWorld } from '../src/core/world.ts';
import { EMPTY_RUN_META } from '../src/core/types.ts';
import type { World } from '../src/core/types.ts';
import { healTitan, hurtTitan, mendWound } from '../src/titans/titansim.ts';
import { sanitizeSettings, DEFAULT_SETTINGS } from '../src/core/save.ts';
import { botInput, botPickUpgrade } from './bot.ts';
import { hasPendingDraft, pickUpgrade, rollOffer } from '../src/upgrades/draft.ts';

let fails = 0;
function check(ok: boolean, msg: string): void { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) fails++; }
const mk = (d: string, titan = 'molo', seed = 5): World => createWorld({ titan: titan as 'molo', biome: 'grideast', seed, meta: { ...EMPTY_RUN_META, unlocked: [] }, difficulty: d as 'normal' });

// 1. table: ids, ordering of the harsh levers, neutral profile
check(DIFFICULTY_IDS.join() === 'casual,normal,hard,nightmare', 'four ids in order');
const mono = (k: 'dmgTaken' | 'enemyHp' | 'aggression' | 'spawn' | 'wound' | 'surgeMul') => DIFFICULTY_IDS.every((id, i) => i === 0 || DIFFICULTIES[id][k] >= DIFFICULTIES[DIFFICULTY_IDS[i - 1]][k]);
for (const k of ['dmgTaken', 'enemyHp', 'aggression', 'spawn', 'wound', 'surgeMul'] as const) check(mono(k), `${k} never falls from Casual to Nightmare`);
check(DIFFICULTIES.casual.heal >= DIFFICULTIES.normal.heal && DIFFICULTIES.normal.heal >= DIFFICULTIES.hard.heal && DIFFICULTIES.hard.heal >= DIFFICULTIES.nightmare.heal, 'heal never rises from Casual to Nightmare');
check(DIFFICULTIES.casual.wound === 0 && DIFFICULTIES.casual.surgeEveryS === 0, 'Casual: no wounds, no surges');
check(difficultyOf('bogus') === 'normal' && difficultyOf(undefined) === 'normal' && difficultyOf('hard') === 'hard', 'difficultyOf: default Normal');

// 2. ONLINE VS is neutral
check(diffOf({ mode: 'vs', difficulty: 'nightmare', titan: { rank: 4 } } as unknown as World) === NEUTRAL_DIFFICULTY, 'VS world reads the neutral profile');

// 3. hurt scaling, wound, heal ceiling, mend (Size III so the EARLY EASE is 1)
{
  const dmg: Record<string, number> = {};
  for (const id of DIFFICULTY_IDS) {
    const w = mk(id); w.titan.rank = 2; w.titan.hp = w.titan.maxHp;
    w.titan.iframeT = 0;
    const lost = hurtTitan(w, 20, 'bullet' as never, 0, 0);
    dmg[id] = lost;
    if (id === 'casual') check(w.titan.wound === 0, 'Casual hit leaves no wound');
  }
  check(Math.abs(dmg.normal / dmg.casual - DIFFICULTIES.normal.dmgTaken / DIFFICULTIES.casual.dmgTaken) < 1e-9, `hit size scales with dmgTaken (casual ${dmg.casual.toFixed(2)} normal ${dmg.normal.toFixed(2)} hard ${dmg.hard.toFixed(2)} nightmare ${dmg.nightmare.toFixed(2)})`);
  const w = mk('hard'); w.titan.rank = 2;
  for (let i = 0; i < 60; i++) { w.titan.iframeT = 0; hurtTitan(w, w.titan.maxHp * 0.02, 'bullet' as never, 0, 0); if (!w.titan.alive) break; }
  check(w.titan.wound > 0 && w.titan.wound <= DIFFICULTIES.hard.woundMax + 1e-9, `wound builds and is capped (${w.titan.wound.toFixed(3)} <= ${DIFFICULTIES.hard.woundMax})`);
  w.titan.alive = true; w.titan.hp = 1;
  healTitan(w, 1e9);
  check(w.titan.hp <= hpCeiling(w) + 1e-6 && w.titan.hp < w.titan.maxHp, `a huge heal stops at the wound ceiling (${w.titan.hp.toFixed(1)} / ${hpCeiling(w).toFixed(1)} of ${w.titan.maxHp.toFixed(1)})`);
  const wb = w.titan.wound; mendWound(w, 0.5);
  check(Math.abs(w.titan.wound - wb * 0.5) < 1e-9 || w.titan.wound === 0, 'mendWound(0.5) halves the wound');
  healTitan(w, 1e9);
  check(w.titan.hp <= hpCeiling(w) + 1e-6 && hpCeiling(w) > w.titan.maxHp * (1 - wb), 'after a mend the ceiling is higher');
}

// 4. a run: surges fire on Normal, never on Casual; same seed twice = same hash
function run(d: string, secs: number): { w: World; surges: number; hash: string } {
  const w = mk(d); let surges = 0; w.cheats.god = true;      // god: the run lasts; hurt scaling is checked above
  for (let i = 0; i < secs * 30; i++) {
    let g = 0;
    while (hasPendingDraft(w) && g++ < 50) { const chest = w.upgrades.chestDrafts > 0; const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : rollOffer(w, chest); if (!o || !o.length) break; pickUpgrade(w, botPickUpgrade(w, o)); }
    stepWorld(w, botInput(w));
    for (const e of w.events) if (e.type === 'alert' && e.key === 'surge') surges++;
  }
  const T = w.titan;
  return { w, surges, hash: [T.x.toFixed(4), T.z.toFixed(4), T.level, T.kills, w.enemies.length, w.director.data.surgeN ?? 0, w.t.toFixed(3)].join('|') };
}
{
  const a = run('normal', 330), b = run('normal', 330), c = run('casual', 330);
  check(a.surges >= 2, `Normal: >= 2 RESPONSE SURGE alerts in 330 s (${a.surges}; first at ${DIFFICULTIES.normal.surgeFirstS} s, every ${DIFFICULTIES.normal.surgeEveryS} s)`);
  check(c.surges === 0, 'Casual: no surge alerts');
  check(a.hash === b.hash, `deterministic: the same seed + difficulty twice gives one state (${a.hash})`);
  check(a.hash !== c.hash, 'Normal and Casual play differently on one seed');
  check(a.w.difficulty === 'normal' && c.w.difficulty === 'casual', 'world.difficulty is the one asked for');
}

// 5. save: older blobs and bogus values
{
  const d0 = sanitizeSettings({ master: 0.5 });          // a v1 blob from before DIFFICULTY existed
  check(d0.difficulty === 'normal' && d0.master === 0.5, 'an older settings blob loads, difficulty = Normal');
  check(sanitizeSettings({ difficulty: 'hard' }).difficulty === 'hard' && sanitizeSettings({ difficulty: 7 }).difficulty === 'normal', 'saved difficulty kept; junk falls back to Normal');
  check(DEFAULT_SETTINGS.difficulty === 'normal', 'DEFAULT_SETTINGS.difficulty is Normal');
}
console.log(fails ? `\nprobe_difficulty: ${fails} FAILED` : '\nprobe_difficulty: ALL PASS');
process.exit(fails ? 1 : 0);
