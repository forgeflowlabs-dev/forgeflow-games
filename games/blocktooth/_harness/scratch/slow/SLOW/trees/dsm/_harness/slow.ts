// SLOW lane: rebuild build-time / concurrency / depletion timeline (scratch harness; placed in trees/<name>/_harness/).
//   node slow.ts --titan molo --biome grideast,whitestacks,lockwater --seed 1337 --meta fresh --json out.json
import type { BiomeId, RunMeta, TitanId, World } from '../src/core/types.ts';
import { BIOME_IDS, EMPTY_RUN_META, TITAN_IDS } from '../src/core/types.ts';
import { SIM_HZ } from '../src/core/config.ts';
import { writeFileSync } from 'node:fs';
import { createWorld, stepWorld } from '../src/core/world.ts';
import { hasPendingDraft, pickUpgrade, rollOffer } from '../src/upgrades/draft.ts';
import { botInput, botPickUpgrade } from './bot.ts';
import { UPGRADES } from '../src/data/upgrades.ts';
import * as CS from '../src/city/citysim.ts';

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

function standing(w: World): number {
  let a = 0, t = 0;
  for (const b of w.city.buildings) { a += b.collapsed ? 0 : b.alive; t += b.floors; }
  return a / t;
}
function run(titan: TitanId, biome: BiomeId, seed: number) {
  const w: World = createWorld({ titan, biome, seed, meta: { ...META, unlocked: META.unlocked.slice() } });
  const bk = CS.rebuildBook(w.city);
  const rub: number[] = [], rbFl: number[] = [], act: number[] = [], mid: number[] = [], actMax: number[] = [], cand: number[] = [], fight: number[] = [], stand: number[] = [];
  let cityT = NaN, cityKill = NaN, lv35 = NaN, atCity = NaN;
  const startT = new Map<number, number>();
  const sites: { tier: number; floors: number; dur: number; firstFloor: number }[] = [];
  const firstFl = new Map<number, number>();
  let abandoned = 0, popped = 0;
  // city-fight economy: buildings standing (count) at the spawn, near-titan standing buildings + rubble pickups during the fight
  let blAtCity = NaN, nearAtCity = NaN, fightS = 0, fightNear = 0, fightRub = 0;
  const nearCount = (r: number): number => { let n = 0; const T = w.titan; for (const b of w.city.buildings) if (!b.collapsed && Math.hypot(b.x - T.x, b.z - T.z) < r) n++; return n; };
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
    while (rub.length <= m) { rub.push(0); rbFl.push(0); act.push(0); mid.push(0); actMax.push(0); cand.push(0); fight.push(0); stand.push(0); }
    for (const ev of w.events) {
      if (ev.type === 'pickup' && ev.kind === 'rubble') { rub[m] += ev.xp; if (w.boss && w.boss.alive && w.boss.role === 'main') fightRub++; }
      else if (ev.type === 'levelUp' && ev.level === 35) lv35 = w.t;
      else if (ev.type === 'bossSpawn' && w.boss && w.boss.role === 'main' && Number.isNaN(cityT)) {
        cityT = w.t; atCity = standing(w);
        let bl = 0; for (const b of w.city.buildings) if (!b.collapsed) bl++;
        blAtCity = bl / w.city.buildings.length; nearAtCity = nearCount(250);
      }
      else if (ev.type === 'rebuild') {
        if (ev.stage === 'start') { startT.set(ev.id, w.t); firstFl.delete(ev.id); }
        else if (ev.stage === 'floor') {
          rbFl[m]++;
          if (!firstFl.has(ev.id)) firstFl.set(ev.id, w.t);
        } else if (ev.stage === 'done') {
          const b = w.city.buildings[ev.id];
          const s0 = startT.get(ev.id);
          if (s0 !== undefined) {
            const ff = firstFl.get(ev.id) ?? w.t;
            if (ff === w.t && b.floors > 1) popped++;
            sites.push({ tier: b.tier, floors: b.floors, dur: +(w.t - s0).toFixed(1), firstFloor: +(ff - s0).toFixed(1) });
          }
          startT.delete(ev.id);
        }
      }
    }
    if (i % 30 === 0 && w.boss && w.boss.alive && w.boss.role === 'main') { fightS++; fightNear += nearCount(250); }
    if (i % 30 === 0) {   // 1 Hz samples: crews active, and sites mid-construction (rising with 0 < alive < floors)
      let mc = 0;
      for (const id of bk.crews) { const b = w.city.buildings[id]; if (bk.stage[id] === CS.RB_RISING && !b.collapsed && b.alive < b.floors) mc++; }
      const sR = CS.rebuildStartR(w), T = w.titan;
      let cn = 0;
      for (const b of w.city.buildings) {
        if (!b.collapsed || bk.stage[b.id] !== CS.RB_NONE) continue;
        if (bk.downT[b.id] >= 0 && w.t - bk.downT[b.id] < CS.REBUILD_MIN_DOWN_S) continue;
        const qx = Math.min(Math.max(T.x, b.x - b.w / 2), b.x + b.w / 2), qz = Math.min(Math.max(T.z, b.z - b.d / 2), b.z + b.d / 2);
        if (Math.hypot(T.x - qx, T.z - qz) < sR) continue;
        cn++;
      }
      cand[m] += cn / 60; fight[m] += (w.boss && w.boss.alive && w.boss.role !== 'main' ? 1 : 0) / 60; stand[m] += standing(w) / 60;
      act[m] += bk.crews.length / 60; mid[m] += mc / 60; actMax[m] = Math.max(actMax[m], bk.crews.length);
    }
    if (Number.isNaN(cityKill) && w.gates.mainKillT > 0) cityKill = w.gates.mainKillT;
  }
  for (let id = 0; id < bk.stage.length; id++) if (bk.stage[id] === CS.RB_ABANDONED) abandoned++;
  return { titan, biome, seed, meta, result: w.run.result ?? 'timeout', endT: w.run.result ? w.run.endT : w.t, lv35, cityT, cityKill, atCity,
    rub: rub.map((x) => Math.round(x)), rbFl, act: act.map((x) => +x.toFixed(1)), mid: mid.map((x) => +x.toFixed(1)), actMax, cand: cand.map((x) => +x.toFixed(1)), fight: fight.map((x) => +x.toFixed(2)), stand: stand.map((x) => +x.toFixed(3)), sites, abandoned, popped,
    stats: CS.rebuildStats(w), blAtCity, nearAtCity, fightS, fightNear: fightS ? fightNear / fightS : NaN, fightRubPerS: fightS ? fightRub / fightS : NaN };
}
const rows: ReturnType<typeof run>[] = [];
const f = (x: number): string => (Number.isNaN(x) ? '-' : x.toFixed(0));
for (const s of seeds) for (const t of titans) for (const b of biomes) {
  const t0 = performance.now();
  const r = run(t, b, s);
  rows.push(r);
  console.log(`${t}/${b}/${s}/${meta}: ${r.result} @${f(r.endT)} LV35 ${f(r.lv35)} CITY ${f(r.cityT)}-${f(r.cityKill)} | atCity floors ${(r.atCity * 100).toFixed(0)}% | rub m12-18 ${r.rub.slice(12, 19).join(' ')} | rbFl/min m10-19 ${r.rbFl.slice(10, 20).join(' ')} | act m10-19 ${r.act.slice(10, 20).join(' ')} | sites ${r.sites.length} popped ${r.popped} | ${((performance.now() - t0) / 1000).toFixed(0)}s`);
  if (out) writeFileSync(out, JSON.stringify(rows));
}
