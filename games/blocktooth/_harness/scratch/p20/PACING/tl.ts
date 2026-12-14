// p20 PACING timeline harness (scratch; copied into <tree>/games/blocktooth/_harness/tl.ts). Harness code only.
//   node _harness/tl.ts --titan molo,voltkite --biome grideast,whitestacks,lockwater --seed 1337 --minutes 13 --meta fresh --json out.json
// Per run: level times, gate lock/spawn/kill per slot, city boss spawn/kill, end; per-minute buckets of XP by source,
// director budget rate, paceMul, alive enemies, spawns, kills, elites, objectives, power-ups, chests, drafts, damage.
import type { BiomeId, RunMeta, TitanId, World } from '../src/core/types.ts';
import { BIOME_IDS, EMPTY_RUN_META, TITAN_IDS } from '../src/core/types.ts';
import { SIM_HZ, cumXpAt } from '../src/core/config.ts';
import { writeFileSync } from 'node:fs';
import { createWorld, stepWorld } from '../src/core/world.ts';
import { hasPendingDraft, pickUpgrade, rollOffer } from '../src/upgrades/draft.ts';
import { botInput, botPickUpgrade } from './bot.ts';
import { UPGRADES } from '../src/data/upgrades.ts';
import { paceMul } from '../src/titans/titansim.ts';

const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const titans = arg('titan', TITAN_IDS.join(',')).split(',') as TitanId[];
const biomes = arg('biome', BIOME_IDS.join(',')).split(',') as BiomeId[];
const seeds = arg('seed', '1337').split(',').map(Number);
const minutes = Number(arg('minutes', '13'));
const meta = arg('meta', 'fresh');
const out = arg('json', '');
const META: RunMeta = meta === 'full'
  ? { unlocked: UPGRADES.filter((u) => u.locked).map((u) => u.id).sort(), perk: null, palette: 0, reviveUsed: false }
  : { ...EMPTY_RUN_META, unlocked: [] };

interface Min { xp: number; rubble: number; scrap: number; overload: number; ult: number; budget: number; pace: number; alive: number; n: number;
  spawns: number; kills: number; elites: number; obj: Record<string, number>; objDone: number; puSpawn: number; puGot: number; chests: number;
  drafts: number; levels: number; dmg: number; hpMin: number; rank: number; level: number; fight: number }
const mkMin = (): Min => ({ xp: 0, rubble: 0, scrap: 0, overload: 0, ult: 0, budget: 0, pace: 0, alive: 0, n: 0, spawns: 0, kills: 0, elites: 0, obj: {},
  objDone: 0, puSpawn: 0, puGot: 0, chests: 0, drafts: 0, levels: 0, dmg: 0, hpMin: 1, rank: 0, level: 1, fight: 0 });

function run(titan: TitanId, biome: BiomeId, seed: number) {
  const w: World = createWorld({ titan, biome, seed, meta: { ...META, unlocked: META.unlocked.slice() } });
  const levelT: number[] = [0, 0];
  const lockT = [NaN, NaN, NaN, NaN, NaN], capped = [false, false, false, false, false], spawnT = [NaN, NaN, NaN, NaN, NaN], killT = [NaN, NaN, NaN, NaN, NaN];
  const mins: Min[] = [];
  const maxTicks = Math.round(minutes * 60 * SIM_HZ);
  const atCity: Record<string, number> = {}; let hpAtCity = NaN;
  let lastXp = 0, lastOv = 0, lastUlt = 0, drafts = 0, eliteTs: number[] = [];
  const totalXp = (): number => cumXpAt(w.titan.level) + w.titan.xp;
  lastXp = totalXp();
  for (let i = 0; i < maxTicks && !w.run.result; i++) {
    const m = Math.floor(w.t / 60);
    while (mins.length <= m) mins.push(mkMin());
    const M = mins[m];
    let g = 0;
    while (hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : rollOffer(w, chest);
      if (!offer.length) break;
      pickUpgrade(w, botPickUpgrade(w, offer)); drafts++; M.drafts++;
    }
    M.pace += paceMul(w);
    stepWorld(w, botInput(w));
    const T = w.titan;
    for (const ev of w.events) {
      switch (ev.type) {
        case 'levelUp': levelT[ev.level] = w.t; M.levels++; break;
        case 'pickup': if (ev.kind === 'rubble') M.rubble += ev.xp; else if (ev.kind === 'scrap') M.scrap += ev.xp; break;
        case 'enemySpawn': M.spawns++; break;
        case 'enemyKilled': M.kills++; break;
        case 'eliteSpawn': M.elites++; eliteTs.push(+w.t.toFixed(1)); break;
        case 'objectiveSpawn': M.obj[ev.kind] = (M.obj[ev.kind] ?? 0) + 1; break;
        case 'objectiveDone': M.objDone++; break;
        case 'powerupSpawn': M.puSpawn++; break;
        case 'powerup': M.puGot++; break;
        case 'chest': M.chests++; break;
        case 'titanHurt': M.dmg += ev.dmg; break;
        case 'gateLocked': lockT[ev.slot] = w.t; capped[ev.slot] = ev.capped; break;
        case 'gateSpawn': if (!ev.rematch) spawnT[ev.slot] = w.t; break;
        case 'gateDefeated': if (!ev.rematch) killT[ev.slot] = w.t; break;
        case 'bossSpawn': if (w.boss && w.boss.role === 'main' && Number.isNaN(spawnT[4])) { spawnT[4] = w.t; for (const e of w.enemies) if (e.alive) atCity[e.kind] = (atCity[e.kind] ?? 0) + 1; hpAtCity = T.hp / T.maxHp; } break;
      }
    }
    if (Number.isNaN(killT[4]) && w.gates.mainKillT > 0) killT[4] = w.gates.mainKillT;
    const x = totalXp(); M.xp += x - lastXp; lastXp = x;
    const ov = w.map?.overloadXp ?? 0; M.overload += ov - lastOv; lastOv = ov;
    const ux = w.ult?.xpTotal ?? 0; M.ult += ux - lastUlt; lastUlt = ux;
    M.budget += Number(w.director.data.budgetRate ?? 0);
    let a = 0; for (const e of w.enemies) if (e.alive) a++;
    M.alive += a; M.n++;
    M.hpMin = Math.min(M.hpMin, T.hp / T.maxHp); M.rank = T.rank; M.level = T.level;
    if (w.boss && w.boss.alive) M.fight++;
  }
  for (const M of mins) { const n = Math.max(1, M.n); M.budget /= n; M.pace /= n; M.alive /= n; M.fight /= n; }
  return { titan, biome, seed, meta, result: w.run.result ?? 'timeout', endT: w.run.result ? w.run.endT : w.t, level: w.titan.level, rank: w.titan.rank,
    drafts, levelT, lockT, capped, spawnT, killT, eliteTs, mins, kills: w.titan.kills, floors: w.titan.floorsEaten, tally: tallyOf(w), atCity, hpAtCity };
}

function tallyOf(w: World): Record<string, number> {
  const x = w.tally as unknown as Record<string, unknown>;
  const sum = (r: unknown): number => (r && typeof r === 'object' ? Object.values(r as Record<string, number>).reduce((a, b) => a + (Number(b) || 0), 0) : 0);
  const o: Record<string, number> = {};
  for (const k of ['kills', 'ults', 'blocks', 'vacuumBest', 'crushed', 'wiresBest', 'hookKillsBest', 'fullVents', 'cascadeBest', 'healed', 'props', 'tier4Total', 'gateTotalFightS']) o[k] = Number(x[k] ?? NaN);
  o.powerups = sum(x.powerups); o.objectives = sum(x.objectives);
  o.overloadSites = Number((x.objectives as Record<string, number> | undefined)?.overloadSite ?? 0);
  o.boats = Number((x.propsBy as Record<string, number> | undefined)?.boat ?? 0);
  const cb = x.collapsesByTier as number[] | undefined; o.tier4Frac = cb && o.tier4Total > 0 ? cb[4] / o.tier4Total : 0;
  return o;
}
const rows: ReturnType<typeof run>[] = [];
const f = (x: number | undefined): string => (x === undefined || Number.isNaN(x) ? '—' : x.toFixed(0));
for (const s of seeds) for (const t of titans) for (const b of biomes) {
  const t0 = performance.now();
  const r = run(t, b, s);
  rows.push(r);
  console.log(`${t}/${b}/${s}/${meta}: ${r.result} @${f(r.endT)} LV${r.level} | LV7 ${f(r.levelT[7])} LV16 ${f(r.levelT[16])} LV27 ${f(r.levelT[27])} LV35 ${f(r.levelT[35])} | G1 ${f(r.spawnT[1])}-${f(r.killT[1])} G2 ${f(r.spawnT[2])}-${f(r.killT[2])} G3 ${f(r.spawnT[3])}-${f(r.killT[3])} CITY ${f(r.spawnT[4])}-${f(r.killT[4])} caps ${r.capped.map(Number).join('')} elites ${r.eliteTs.join(',')} | ${((performance.now() - t0) / 1000).toFixed(0)}s wall`);
  if (out) writeFileSync(out, JSON.stringify(rows));
}
