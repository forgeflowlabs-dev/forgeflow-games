// SCRATCH (cmp/BOSS): GATE 2's exact run loop (probe_sim runOne: bot drafts + botInput, 13 sim-min) with telemetry
// probe_sim does not print: the lowest HP fraction of each run, what was alive then, and damage taken by phase of the run
// (field / gatekeeper n / city boss). Knobs for what-if sweeps (env, runtime only):
//   MAIN_MUL=x  -> bosses/index.ts DIFF.mainDmgMul (city boss hostile damage) if that knob exists
//   node minhp.ts <seed> <fresh|full> [titan/biome,...]
import type { BiomeId, RunMeta, TitanId, World } from '../../../../src/core/types.ts';
import { BIOME_IDS, EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { SIM_HZ } from '../../../../src/core/config.ts';
const KN = 'no-knobs';
const wm = await import('../../../../src/core/world.ts');
const dm = await import('../../../../src/upgrades/draft.ts');
const bm = await import('../../../bot.ts');
const um = await import('../../../../src/data/upgrades.ts');
const bo = await import('../../../../src/ai/bosses/index.ts') as Record<string, unknown>;
for (const [e, k] of [['GAP_MUL', 'mainGapMul'], ['P3GAP_MUL', 'mainP3GapMul']] as const) if (process.env[e]) (bo as any).DIFF[k] = Number(process.env[e]);
const seed = Number(process.argv[2] ?? 1337) >>> 0;
const meta = process.argv[3] === 'full' ? 'full' : 'fresh';
const only = process.argv[4] ? new Set(process.argv[4].split(',')) : null;
const knob = bo.DIFF as { mainDmgMul?: number; mainP3Mul?: number } | undefined;
if (process.env.P3_MUL && knob) knob.mainP3Mul = Number(process.env.P3_MUL);
if (process.env.MAIN_MUL && knob) knob.mainDmgMul = Number(process.env.MAIN_MUL);
const locked = um.UPGRADES.filter((u) => u.locked).map((u) => u.id).sort();
const META: RunMeta = meta === 'full' ? { unlocked: locked.slice(), perk: null, palette: 0, reviveUsed: false } : { ...EMPTY_RUN_META, unlocked: [] };
const maxTicks = 13 * 60 * SIM_HZ;
let deaths = 0;
const rows: string[] = [];
for (const titan of TITAN_IDS as readonly TitanId[]) for (const biome of BIOME_IDS as readonly BiomeId[]) {
  if (only && !only.has(`${titan}/${biome}`)) continue;
  const w: World = wm.createWorld({ titan, biome, seed, meta: { ...META, unlocked: META.unlocked.slice() } });
  let minF = 1, minAt = '', minT = 0;
  const hurt: Record<string, number> = {};
  for (let i = 0; i < maxTicks && !w.run.result; i++) {
    let g = 0;
    while (dm.hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0;
      const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : dm.rollOffer(w, chest);
      if (!offer || !offer.length) break;
      dm.pickUpgrade(w, bm.botPickUpgrade(w, offer));
    }
    wm.stepWorld(w, bm.botInput(w));
    if (process.env.TR && w.t > 600 && w.t < 700 && w.tick % 30 === 0) console.log(`TR ${w.tick} ${w.titan.x.toFixed(4)} ${w.titan.z.toFixed(4)} ${w.titan.hp.toFixed(3)} ${w.boss ? w.boss.hp.toFixed(1) : '-'} ${w.enemies.length} ${w.nextId}`);
    if (process.env.CK && w.tick % (60 * SIM_HZ) === 0) console.log(`  ck t=${w.t.toFixed(0)} LV ${w.titan.level} hp ${w.titan.hp.toFixed(0)}/${w.titan.maxHp} en ${w.enemies.filter((e: any) => e.alive).length}`);
    const b = w.boss && w.boss.alive ? w.boss : null;
    const where = b ? (b.role === 'main' ? `city:${b.id}:P${b.phase}` : `gate:${b.id}:P${b.phase}`) : 'field';
    for (const e of w.events) if (e.type === 'titanHurt') {
      const k = `${b ? (b.role === 'main' ? 'city' : 'gate') : 'field'}`;
      hurt[k] = (hurt[k] ?? 0) + e.dmg / Math.max(1, w.titan.maxHp);
    }
    const f = w.titan.hp / Math.max(1, w.titan.maxHp);
    if (f < minF) { minF = f; minAt = where; minT = w.t; }
  }
  if (w.run.result === 'dead') deaths++;
  const row = `${titan}/${biome} ${w.run.result ?? 'timeout'} @${w.t.toFixed(0)} min ${minF.toFixed(2)} @${minT.toFixed(0)} ${minAt} | hurt (x maxHp) ${Object.entries(hurt).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(' ')}`;
  rows.push(row); console.log(row);
}
console.log(`MINHP seed ${seed} ${meta} [${KN}] MAIN_MUL ${knob?.mainDmgMul ?? "n/a"} P3_MUL ${knob?.mainP3Mul ?? "n/a"} GAP ${(bo as any).DIFF?.mainGapMul} P3GAP ${(bo as any).DIFF?.mainP3GapMul}: deaths ${deaths}/${rows.length}`);
