// ═══════════════════════════════ 11. REAL-SIM RATE: EVOLUTION OFFERED BY LV 35 ═══════════════════════════════
// fx2/D (critic: a normal run is not reliably offered an evolution before the city boss). The real sim, driven
// exactly as probe_sim's GATE 2 loop drives it (bot.ts botInput + botPickUpgrade on rollOffer), 4 titans × 3 seeds
// (biomes rotate with the seed), until the titan passes LV 35. A hit = any draft at LV ≤ 35 offered an evolution.
// Measured before the late call (fx2/D, fresh): 10/12 (per titan 3/2/3/2). ~45 s.
section('11. REAL SIM: evolution offered by LV 35 (GATE 2 draft bot)');
{
  const { botInput, botPickUpgrade } = await import('./bot.ts');
  const metaFull = process.env.BT_EVO_META === 'full';
  const SEEDS = [1337, 1338, 1339];
  const per: Record<string, number> = {};
  let hit = 0, n = 0;
  for (const tid of TITAN_IDS) {
    per[tid] = 0;
    for (let si = 0; si < SEEDS.length; si++) {
      const seed = SEEDS[si], biome = BIOME_IDS[si % BIOME_IDS.length];
      const w = WM.createWorld({ titan: tid, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: metaFull ? LOCKED_IDS.slice() : [] } });
      const maxTicks = 13 * 60 * SIM_HZ;
      let first = -1, drafts = 0, late = '';
      for (let i = 0; i < maxTicks && !w.run.result && w.titan.level <= 35 && first < 0; i++) {
        let guard = 0;
        while (hasPendingDraft(w) && ++guard < 200) {
          const chest = w.upgrades.chestDrafts > 0;
          const offer = w.upgrades.offer && w.upgrades.offer.length > 0 ? w.upgrades.offer : rollOffer(w, chest);
          if (!offer || offer.length === 0) break;
          if (w.titan.level <= 35) drafts++;
          if (!late && w.titan.level >= EVO_LATE_LEVEL) { const lc = lateCall(w); late = lc ? lc.kind : 'none (evolved)'; }
          if (first < 0 && w.titan.level <= 35 && offer.some((id) => !!UPGRADE_BY_ID[id].evo)) first = w.titan.level;
          pickUpgrade(w, botPickUpgrade(w, offer));
        }
        WM.stepWorld(w, botInput(w));
      }
      n++; if (first > 0) { hit++; per[tid]++; }
      console.log(`${tid.padEnd(10)} ${biome.padEnd(11)} seed ${seed} · ${first > 0 ? `evolution offered at LV ${first}` : `NO evolution by LV 35 (stopped LV ${w.titan.level} ${w.run.result ?? ''} t=${w.t.toFixed(0)}s)`} · drafts ${drafts}${late ? ` · late call: ${late}` : ''}`);
    }
  }
  console.log(`--meta ${metaFull ? 'full' : 'fresh'}: evolution offered by LV 35 in ${hit}/${n} runs · per titan ${TITAN_IDS.map((t) => `${t} ${per[t]}/${SEEDS.length}`).join(' · ')}`);
  ok(hit >= 9, `evolution offered by LV 35 in ≥ 9/12 real-sim runs (${hit}/${n})`);
}
