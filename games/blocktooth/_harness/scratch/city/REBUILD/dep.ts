// REBUILD lane: city depletion + rubble XP timeline (scratch harness).
//   node dep.ts --titan molo --biome grideast,whitestacks,lockwater --seed 1337 --meta fresh --json out.json
import type { BiomeId, RunMeta, TitanId, World } from '../../../../src/core/types.ts';
import { BIOME_IDS, EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { SIM_HZ } from '../../../../src/core/config.ts';
import { writeFileSync } from 'node:fs';
import { createWorld, stepWorld } from '../../../../src/core/world.ts';
import { hasPendingDraft, pickUpgrade, rollOffer } from '../../../../src/upgrades/draft.ts';
import { botInput, botPickUpgrade } from '../../../bot.ts';
import { UPGRADES } from '../../../../src/data/upgrades.ts';
import * as CS from '../../../../src/city/citysim.ts';

const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => { const i = argv.indexOf('--' + k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };
const titans = arg('titan', TITAN_IDS.join(',')).split(',') as TitanId[];
const biomes = arg('biome', BIOME_IDS.join(',')).split(',') as BiomeId[];
const seeds = arg('seed', '1337').split(',').map(Number);
const minutes = Number(arg('minutes', '23'));
const meta = arg('meta', 'fresh');
const out = arg('json', '');
const META: RunMeta = meta === 'full'
  ? { unlocked: UPGRADES.filter((u) => u.locked).map((u) => u.id).sort(), perk: null, palette: 0, reviveUsed: false }
  : { ...EMPTY_RUN_META, unlocked: [] };
const stats = (CS as unknown as { rebuildStats?: (w: World) => Record<string, number> }).rebuildStats;

function standing(w: World): { fl: number; pr: number; bl: number } {
  let a = 0, t = 0, p = 0, pt = 0, bl = 0;
  for (const b of w.city.buildings) { a += b.collapsed ? 0 : b.alive; t += b.floors; if (!b.collapsed) bl++; }
  for (const q of w.city.props) { if (q.lane >= 0) continue; pt++; if (q.alive) p++; }
  return { fl: a / t, pr: p / Math.max(1, pt), bl: bl / w.city.buildings.length };
}
function run(titan: TitanId, biome: BiomeId, seed: number) {
  const w: World = createWorld({ titan, biome, seed, meta: { ...META, unlocked: META.unlocked.slice() } });
  const rub: number[] = [], flMin: number[] = [];
  let cityT = NaN, cityKill = NaN, lv35 = NaN, atCity = { fl: NaN, pr: NaN, bl: NaN }, rbAtCity: Record<string, number> = {};
  const maxTicks = Math.round(minutes * 60 * SIM_HZ);
  for (let i = 0; i < maxTicks && !w.run.result; i++) {
    let g = 0;
    while (hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : rollOffer(w, chest);
      if (!offer.length) break;
      pickUpgrade(w, botPickUpgrade(w, offer));
    }
    stepWorld(w, botInput(w));
    const m = Math.floor(w.t / 60);
    while (rub.length <= m) { rub.push(0); flMin.push(standing(w).fl); }
    for (const ev of w.events) {
      if (ev.type === 'pickup' && ev.kind === 'rubble') rub[m] += ev.xp;
      else if (ev.type === 'levelUp' && ev.level === 35) lv35 = w.t;
      else if (ev.type === 'bossSpawn' && w.boss && w.boss.role === 'main' && Number.isNaN(cityT)) {
        cityT = w.t; atCity = standing(w); if (stats) rbAtCity = stats(w);
      }
    }
    if (Number.isNaN(cityKill) && w.gates.mainKillT > 0) cityKill = w.gates.mainKillT;
  }
  return { titan, biome, seed, meta, result: w.run.result ?? 'timeout', endT: w.run.result ? w.run.endT : w.t, lv35, cityT, cityKill,
    atCity, rbAtCity, rbEnd: stats ? stats(w) : {}, rub: rub.map((x) => Math.round(x)), flMin: flMin.map((x) => +x.toFixed(3)), dmg: w.titan.damageTaken };
}
const rows: ReturnType<typeof run>[] = [];
const f = (x: number): string => (Number.isNaN(x) ? '—' : x.toFixed(0));
for (const s of seeds) for (const t of titans) for (const b of biomes) {
  const t0 = performance.now();
  const r = run(t, b, s);
  rows.push(r);
  console.log(`${t}/${b}/${s}/${meta}: ${r.result} @${f(r.endT)} LV35 ${f(r.lv35)} CITY ${f(r.cityT)}-${f(r.cityKill)} | atCity floors ${(r.atCity.fl * 100).toFixed(0)}% bldg ${(r.atCity.bl * 100).toFixed(0)}% props ${(r.atCity.pr * 100).toFixed(0)}% | rub/min m10-19 ${r.rub.slice(10, 20).join(' ')} | rb ${JSON.stringify(r.rbAtCity)} | ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  if (out) writeFileSync(out, JSON.stringify(rows));
}
