// ═══════════════════════════════ 1c. fx2/D LATE CALL ═══════════════════════════════
section('1c. fx2/D: late call — a titan with no evolution by EVO_LATE_LEVEL');
{
  // a titan at LV 26-27 is Size III-IV: rank set to match so minRank cards are in the pool, as in a real run
  const setLv = (w: World, lv: number): void => { (w.titan as { level: number }).level = lv; (w.titan as { rank: number }).rank = lv >= RANK_LEVELS[3] ? 3 : 2; };
  ok(EVO_LATE_LEVEL === RANK_LEVELS[3], `EVO_LATE_LEVEL ${EVO_LATE_LEVEL} = RANK_LEVELS[3] ${RANK_LEVELS[3]} (the SWITCHBOARD-5 gate / Size IV)`);
  ok(EVO_LATE_NUDGE > EVO_NUDGE, `EVO_LATE_NUDGE ×${EVO_LATE_NUDGE} > EVO_NUDGE ×${EVO_NUDGE}`);
  for (const tid of TITAN_IDS) {
    const w = fresh(tid, 91);
    const live = EVOLUTIONS.filter((r) => { const u = UPGRADE_BY_ID[r.id]; return (!u.titan || u.titan === tid) && !u.locked; });
    const halves = new Set<string>(); for (const r of live) { halves.add(r.base); halves.add(r.with); }
    const plain = UPGRADES.find((u) => !u.evo && !EVO_ROWS_OF_PART[u.id] && isEligible(w, u))!;
    setLv(w, EVO_LATE_LEVEL - 1);
    ok(lateCall(w) === null && [...halves].every((id) => recipeNudge(w, id) === 1), `${tid}: LV ${EVO_LATE_LEVEL - 1}, nothing started → no late call, no nudge`);
    setLv(w, EVO_LATE_LEVEL);
    const lc = lateCall(w);
    ok(!!lc && lc.kind === 'start', `${tid}: LV ${EVO_LATE_LEVEL}, nothing started → late call 'start' (${lc ? lc.kind : 'null'})`);
    const bad = [...halves].filter((id) => recipeNudge(w, id) !== EVO_NUDGE);
    ok(halves.size > 0 && bad.length === 0, `${tid}: every half of its ${live.length} live recipes nudged ×${EVO_NUDGE} (not nudged: ${bad.join(',') || '-'})`);
    ok(!!plain && recipeNudge(w, plain.id) === 1, `${tid}: a non-recipe card (${plain?.id}) is not nudged`);
  }
  // started: the target is the closest recipe, ties broken by the most-stacked base; its base is nudged too while short
  {
    const w = fresh('molo', 92);
    const cand = EVOLUTIONS.filter((r) => { const u = UPGRADE_BY_ID[r.id]; return (!u.titan || u.titan === 'molo') && !u.locked && needOf(r.base) >= 3; });
    const parts = (r: typeof cand[number]) => [r.base, r.with];
    const ra = cand[0];
    const rb = cand.find((r) => r !== ra && !parts(r).some((x) => parts(ra).includes(x))
      && !EVOLUTIONS.some((o) => o !== r && o !== ra && (parts(o).includes(r.base) || parts(o).includes(ra.base))))
      ?? cand.find((r) => r !== ra && !parts(r).some((x) => parts(ra).includes(x)))!;
    applyUpgrade(w, ra.base);                                 // A: base 1/need, companion missing
    applyUpgrade(w, rb.base); applyUpgrade(w, rb.base);       // B: base 2/need, companion missing
    setLv(w, EVO_LATE_LEVEL - 1);
    ok(recipeNudge(w, rb.base) === 1 || EVOLUTIONS.some((x) => x.with === rb.base), `below the late level a base never nudges itself (${rb.base} ×${recipeNudge(w, rb.base)})`);
    setLv(w, EVO_LATE_LEVEL);
    const lc = lateCall(w);
    ok(!!lc && lc.kind === 'finish' && lc.target.evo === rb.id, `two started (${ra.id} 1/3, ${rb.id} 2/3) → late target ${rb.id} (${lc && lc.kind === 'finish' ? lc.target.evo : lc ? lc.kind : 'null'})`);
    ok(recipeNudge(w, rb.with) === EVO_LATE_NUDGE && recipeNudge(w, rb.base) === EVO_LATE_NUDGE, `target's companion ${rb.with} ×${recipeNudge(w, rb.with)} and short base ${rb.base} ×${recipeNudge(w, rb.base)} = ×${EVO_LATE_NUDGE}`);
    ok(recipeNudge(w, ra.with) === EVO_NUDGE, `the other started recipe keeps the F1 rule (companion ${ra.with} ×${recipeNudge(w, ra.with)})`);
    // draw count untouched by the late nudge
    const c = countLoot(w);
    let draws = 0, cards = 0, hit = 0;
    for (let i = 0; i < 400; i++) { w.upgrades.offer = null; const a = c.n; const o = rollOffer(w, false); draws += c.n - a; cards += o.length; if (o.includes(rb.with)) hit++; }
    console.log(`late target ${rb.id}: companion ${rb.with} offered in ${hit}/400 drafts`);
    ok(draws === cards, `late nudge adds no rng.loot draw (${draws} draws / ${cards} cards)`);
    // once the titan owns ANY evolution the late call is over
    setRecipe(w, rb.id);
    w.upgrades.offer = null; w.upgrades.pendingDrafts = 1;
    const oe = rollOffer(w, false);
    ok(oe.includes(rb.id), `late 'ready': the level-up draft shows ${rb.id} (${oe.join(',')})`);
    pickUpgrade(w, rb.id);
    ok((w.upgrades.owned[rb.id] ?? 0) > 0 && lateCall(w) === null, `after evolving (${rb.id} owned) → no late call (${JSON.stringify(lateCall(w))})`);
  }
  // ready at/after the late level: every level-up draft shows it in slot 2, with the same single extra draw
  {
    const w = fresh('molo', 93);
    setRecipe(w, 'evo_bulldozer_clause');
    setLv(w, EVO_LATE_LEVEL - 1);
    const c = countLoot(w);
    let early = 0, late = 0, badDraw = 0;
    const T = 300;
    for (let i = 0; i < T; i++) { w.upgrades.offer = null; w.upgrades.pendingDrafts = 1; const a = c.n; const o = rollOffer(w, false); if (o[2] === 'evo_bulldozer_clause') early++; if (c.n - a !== o.length + 1) badDraw++; }
    setLv(w, EVO_LATE_LEVEL);
    const lc = lateCall(w);
    for (let i = 0; i < T; i++) { w.upgrades.offer = null; w.upgrades.pendingDrafts = 1; const a = c.n; const o = rollOffer(w, false); if (o[2] === 'evo_bulldozer_clause') late++; if (c.n - a !== o.length + 1) badDraw++; }
    console.log(`ready evolution in slot 2: LV ${EVO_LATE_LEVEL - 1} ${early}/${T} (evoDraftChance ${DRAFT_V2.evoDraftChance}) · LV ${EVO_LATE_LEVEL} ${late}/${T}`);
    ok(!!lc && lc.kind === 'ready' && lc.evo === 'evo_bulldozer_clause', `late call 'ready' names the ready evolution (${JSON.stringify(lc)})`);
    ok(early < T && late === T, `before the late level the evo rides the chance roll (${early}/${T}); from it, every level-up draft shows it (${late}/${T})`);
    ok(badDraw === 0, `the late 'ready' rule keeps the level-up draw count (${badDraw} drafts off)`);
  }
}
