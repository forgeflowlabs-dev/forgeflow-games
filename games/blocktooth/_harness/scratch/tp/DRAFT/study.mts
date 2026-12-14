// DRAFT lane study (port of titanpass/study2.mts to the shipped D1 build slots; no env switch, no counters in src).
// usage: node _harness/scratch/tp/DRAFT/study.mts <outJson> [seeds] [titans]
import { writeFileSync } from 'node:fs';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
const B = resolve(dirname(fileURLToPath(import.meta.url)), '../../../..').split(String.fromCharCode(92)).join('/');
const OUT = process.argv[2] ?? 'study.json';
const seeds = (process.argv[3] ?? '1337,7,99').split(',').map(Number);
const imp = (p: string) => import(pathToFileURL(B + p).href);
const wm = await imp('/src/core/world.ts');
const dm = await imp('/src/upgrades/draft.ts');
const bm = await imp('/_harness/bot.ts');
const um = await imp('/src/data/upgrades.ts');
const tm = await imp('/src/core/types.ts');
const BY = um.UPGRADE_BY_ID;
// scratch-only what-if: STUDY_PATCH='id:n,id:n' overrides maxStacks in memory (never shipped)
for (const kv of (process.env.STUDY_PATCH ?? '').split(',').filter(Boolean)) { const [id, n] = kv.split(':'); if (BY[id]) BY[id].maxStacks = Number(n); else console.log('no card', id); }
if (process.env.STUDY_CAP) console.log('cap override unsupported (SLOT_CAP is const)');
const TITANS: string[] = process.argv[4] ? process.argv[4].split(',') : tm.TITAN_IDS;
const BIOMES: string[] = tm.BIOME_IDS;
const EMPTY = { ...tm.EMPTY_RUN_META, unlocked: [] };
const MAX_T = 720 * 30 + 600;
const rows: any[] = [];
for (const titan of TITANS) for (const biome of BIOMES) for (const seed of seeds) {
  const w = wm.createWorld({ titan, biome, seed, meta: EMPTY });
  if (bm.resetBot) bm.resetBot(w);
  let offers = 0, withOwned = 0, cards = 0, short = 0, empty = 0, picks = 0, repeat = 0, ovfPicks = 0, ovfShown = 0, fullOffers = 0;
  let fillOffers = 0, fillOwned = 0, fullOwned = 0, allOvf = 0, oneOffs = 0, freeShown = 0, freePicks = 0;
  let violations = 0, fullAtLv = -1, fullAtDraft = -1; const evoAtLv: number[] = []; const ovfById: Record<string, number> = {};
  for (let i = 0; i < MAX_T && !w.run.result; i++) {
    let g = 0;
    while (dm.hasPendingDraft(w) && g++ < 200) {
      const chest = w.upgrades.chestDrafts > 0 && w.upgrades.pendingDrafts <= 0;
      const full = dm.slotsFull(w);
      const offer: string[] = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : dm.rollOffer(w, chest);
      if (!offer || !offer.length) { empty++; break; }
      offers++; cards += offer.length; if (offer.length < 3) short++;
      if (full) { fullOffers++; if (fullAtLv < 0) { fullAtLv = w.titan.level; fullAtDraft = offers; } }
      for (const id of offer) {
        if (dm.isOverflowReward(id)) { ovfShown++; continue; }
        if (full && !BY[id]?.evo && dm.cardSlot(w, id) === 'new') violations++;
        if (dm.cardSlot(w, id) === 'free') freeShown++;
      }
      const own = offer.filter((id: string) => (w.upgrades.owned[id] ?? 0) > 0).length;
      if (own > 0) withOwned++;
      if (full) { if (own > 0) fullOwned++; if (offer.every((id: string) => dm.isOverflowReward(id))) allOvf++; } else { fillOffers++; if (own > 0) fillOwned++; }
      const pick = bm.botPickUpgrade(w, offer);
      if (dm.isOverflowReward(pick)) { ovfPicks++; ovfById[pick] = (ovfById[pick] ?? 0) + 1; }
      else if ((w.upgrades.owned[pick] ?? 0) > 0) repeat++;
      if (BY[pick]?.evo) evoAtLv.push(w.titan.level);
      if (!dm.isOverflowReward(pick) && dm.cardSlot(w, pick) === 'free') freePicks++;
      picks++;
      dm.pickUpgrade(w, pick);
    }
    wm.stepWorld(w, bm.botInput(w));
  }
  const st = Object.entries(w.upgrades.owned as Record<string, number>).filter(([id, n]) => n > 0 && !BY[id]?.perk);
  const hist: Record<string, number> = {};
  let nonEvo = 0, ge2 = 0, ge3 = 0, maxed = 0, evos = 0, cap3 = 0;
  const lowMax: string[] = [];
  for (const [id, n] of st) {
    const u = BY[id]; hist[n] = (hist[n] ?? 0) + 1;
    if (u?.evo) { evos++; continue; }
    nonEvo++; if (n >= 2) ge2++; if (n >= 3) ge3++; if (n >= u.maxStacks) maxed++;
    if (u.maxStacks < 3) { cap3++; lowMax.push(`${id}:${n}/${u.maxStacks}`); }
  }
  const row = { titan, biome, seed, result: w.run.result ?? 'timeout', t: Math.round(w.t), level: w.titan.level, rank: w.titan.rank,
    offers, withOwned, cards, short, empty, picks, repeat, freeShown, freePicks, ovfPicks, ovfShown, ovfById, fullOffers, violations, fillOffers, fillOwned, fullOwned, allOvf, fullAtLv, fullAtDraft,
    slots: dm.slotsUsed(w), distinct: st.length, nonEvo, ge2, ge3, maxed, cap3, lowMax, hist, evos, evoAtLv, tallyEvo: w.tally?.evolutions ?? 0 };
  rows.push(row);
  console.log(`${titan}/${biome}/${seed}: ${row.result} t=${row.t} LV${row.level} | offers ${offers} own ${(100 * withOwned / offers).toFixed(0)}% short ${short} empty ${empty} | ovf ${ovfPicks}/${picks} shown ${ovfShown} | full@LV${fullAtLv} slots ${row.slots} distinct ${st.length} ge3 ${ge3}/${nonEvo} evos ${evos} viol ${violations} low ${lowMax.join(' ')}`);
}
writeFileSync(OUT, JSON.stringify(rows, null, 1));
// aggregate
const S = (f: (r: any) => number) => rows.reduce((a, r) => a + f(r), 0);
const N = rows.length;
const offersT = S((r) => r.offers), picksT = S((r) => r.picks);
console.log('=== AGG ===');
console.log(`runs ${N} · clears ${rows.filter((r) => r.result === 'clear').length} · deaths ${rows.filter((r) => r.result === 'dead').length} · timeouts ${rows.filter((r) => r.result === 'timeout').length}`);
console.log(`offers with an owned card: ${(100 * S((r) => r.withOwned) / offersT).toFixed(1)} % (${S((r) => r.withOwned)}/${offersT})`);
console.log(`non-evo cards at >=3 stacks: ${(100 * S((r) => r.ge3) / S((r) => r.nonEvo)).toFixed(1)} % (${S((r) => r.ge3)}/${S((r) => r.nonEvo)}) · >=2: ${(100 * S((r) => r.ge2) / S((r) => r.nonEvo)).toFixed(1)} % · maxed ${(100 * S((r) => r.maxed) / S((r) => r.nonEvo)).toFixed(1)} %`);
console.log(`evolutions/run: ${(S((r) => r.evos) / N).toFixed(2)} · runs with >=1: ${rows.filter((r) => r.evos > 0).length}/${N}`);
console.log(`empty offers: ${S((r) => r.empty)} · short offers: ${S((r) => r.short)} · cards/offer ${(S((r) => r.cards) / offersT).toFixed(2)}`);
console.log(`overflow picks: ${S((r) => r.ovfPicks)}/${picksT} = ${(100 * S((r) => r.ovfPicks) / picksT).toFixed(1)} % of drafts · overflow cards shown ${S((r) => r.ovfShown)} · by id ${JSON.stringify(rows.reduce((a: any, r) => { for (const k in r.ovfById) a[k] = (a[k] ?? 0) + r.ovfById[k]; return a; }, {}))}`);
console.log(`filling-phase offers ${S((r) => r.fillOffers)} with owned ${(100 * S((r) => r.fillOwned) / S((r) => r.fillOffers)).toFixed(1)} % · full-phase offers ${S((r) => r.fullOffers)} with owned ${(100 * S((r) => r.fullOwned) / S((r) => r.fullOffers)).toFixed(1)} % · all-overflow offers ${S((r) => r.allOvf)}`);
console.log(`slot-rule violations: ${S((r) => r.violations)} · slot-full offers ${(100 * S((r) => r.fullOffers) / offersT).toFixed(1)} % · mean LV at full ${(S((r) => Math.max(0, r.fullAtLv)) / rows.filter((r) => r.fullAtLv > 0).length).toFixed(1)} · distinct/run ${(S((r) => r.distinct) / N).toFixed(1)} · cards with maxStacks<3 held/run ${(S((r) => r.cap3) / N).toFixed(2)}`);
console.log(`one-off (slot-free) cards: shown ${S((r) => r.freeShown)} · taken ${S((r) => r.freePicks)}`);
const ts = rows.filter((r) => r.result === 'clear').map((r) => r.t).sort((a, b) => a - b);
console.log(`median clear t ${ts.length ? ts[ts.length >> 1] : '-'} · fastest ${ts[0] ?? '-'} · per titan clears ${TITANS.map((t) => t + ' ' + rows.filter((r) => r.titan === t && r.result === 'clear').length).join(' / ')}`);
