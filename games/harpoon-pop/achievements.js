/**
 * HARPOON POP - portal achievements. games/harpoon-pop/achievements.json is the SAME list (plus points for the seeder);
 * tests/achievements.test.mjs fails if they differ or if a slug is never unlocked here.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 *
 * index.html calls the tracker at the game's own events (pop, graze, glass, pick-up, shield, life lost, time over,
 * stage clear, run start). A guest in an online game does not run the rules (the host does): guestSnap() reads the
 * host's snapshot instead. Progress that must outlive a run (stages cleared, power-up kinds seen) is stored by the
 * achievements module under its own key "ffg_ach_harpoon-pop"; the game's own keys (harpoonpop.*) are never touched.
 */
export const ACH_DEFS = [
  { slug: 'first_pop', name: 'First Pop', description: 'Pop a bubble with your harpoon.', tier: 'bronze', secret: false },
  { slug: 'first_clear', name: 'Fuji Cleared', description: 'Clear a stage.', tier: 'bronze', secret: false },
  { slug: 'first_apex', name: 'Top of the Arc', description: 'Pop a bubble at the top of its arc for an APEX bonus.', tier: 'bronze', secret: false },
  { slug: 'first_item', name: 'Gear Up', description: 'Catch a power-up.', tier: 'bronze', secret: false },
  { slug: 'first_glass', name: 'Glass Smasher', description: 'Shatter a glass shelf.', tier: 'bronze', secret: false },
  { slug: 'first_graze', name: 'Too Close', description: 'Slip past a bubble for a CLOSE bonus.', tier: 'bronze', secret: false },
  { slug: 'combo_5', name: 'Hot Streak', description: 'Reach a 5-pop combo.', tier: 'bronze', secret: false },
  { slug: 'first_stinger', name: 'Stinger Swatter', description: 'Shoot down a stinger drone.', tier: 'bronze', secret: false },
  { slug: 'online_coop', name: 'Better Together', description: 'Start an online co-op game.', tier: 'bronze', secret: false },
  { slug: 'time_over', name: 'Out of Time', description: 'Let the stage timer run out.', tier: 'bronze', secret: true },
  { slug: 'stage_6', name: 'Halfway Round', description: 'Clear stage 6.', tier: 'silver', secret: false },
  { slug: 'domino', name: 'Domino Pop', description: 'Set off a bomb bubble that pops 4 more bubbles in one chain.', tier: 'silver', secret: false },
  { slug: 'combo_10', name: 'Combo Master', description: 'Reach a 10-pop combo.', tier: 'silver', secret: false },
  { slug: 'juggler', name: 'Juggler', description: 'Land 5 JUGGLE bonuses in one run.', tier: 'silver', secret: false },
  { slug: 'shield_save', name: 'Force Field Save', description: 'Let your force field soak up a hit.', tier: 'silver', secret: false },
  { slug: 'coop_clear', name: 'Team Dive', description: 'Clear a stage in co-op.', tier: 'silver', secret: false },
  { slug: 'clears_25', name: 'Frequent Diver', description: 'Clear 25 stages in total.', tier: 'silver', secret: false },
  { slug: 'daring', name: 'Daredevil', description: 'Catch a power-up with a bubble right on top of you.', tier: 'silver', secret: true },
  { slug: 'stage_12', name: 'World Tour Complete', description: 'Clear stage 12 (Giza).', tier: 'gold', secret: false },
  { slug: 'clean_sweep', name: 'Clean Sweep', description: 'Clear 3 stages in a row without losing a life.', tier: 'gold', secret: false },
  { slug: 'combo_20', name: 'Twenty Deep', description: 'Reach a 20-pop combo.', tier: 'gold', secret: false },
  { slug: 'all_items', name: 'Full Kit', description: 'Catch every kind of power-up.', tier: 'gold', secret: false },
  { slug: 'score_100k', name: 'Six Figures', description: 'Score 100,000 points in one run.', tier: 'gold', secret: false },
  { slug: 'last_stand', name: 'Last Breath', description: 'Clear a stage with only one life left.', tier: 'gold', secret: true },
  { slug: 'untouchable', name: 'Untouchable Tour', description: 'Clear stage 12 without losing a single life or using a continue.', tier: 'diamond', secret: false },
  { slug: 'stage_24', name: 'Around Twice', description: 'Clear stage 24 of the endless world tour.', tier: 'diamond', secret: false },
];

// bit per power-up kind (ITEMS in index.html): double power gun slow shield life
const ITEM_BITS = { double: 1, power: 2, gun: 4, slow: 8, shield: 16, life: 32 };
const ALL_ITEMS = 63;

export function createTracker(ach) {
  const run = { juggles: 0, chainRun: 0, streak: 0, livesLost: 0, continued: false, pops: 0 };
  const gs = { clearedLevel: 0, lives: null };   // guest-only bookkeeping

  function newRun() { Object.assign(run, { juggles: 0, chainRun: 0, streak: 0, livesLost: 0, continued: false, pops: 0 }); }
  function combo(n) { if (n >= 5) ach.unlock('combo_5'); if (n >= 10) ach.unlock('combo_10'); if (n >= 20) ach.unlock('combo_20'); }
  function score(n) { if (n >= 100000) ach.unlock('score_100k'); }

  /** One stage cleared. lv = stage number, lives = each diver's lives left, coop = co-op run. */
  function cleared(lv, lives, coop) {
    ach.unlock('first_clear');
    if (lv >= 6) ach.unlock('stage_6');
    if (lv >= 12) ach.unlock('stage_12');
    if (lv >= 24) ach.unlock('stage_24');
    if (coop) ach.unlock('coop_clear');
    if (ach.bump('clears') >= 25) ach.unlock('clears_25');
    if (++run.streak >= 3) ach.unlock('clean_sweep');
    if (lv >= 12 && run.livesLost === 0 && !run.continued) ach.unlock('untouchable');
    if (lives.length && lives.every((n) => n <= 1) && lives.some((n) => n === 1)) ach.unlock('last_stand');
  }

  return {
    /** newGame(): a fresh run (solo, co-op, online). */
    newRun,
    /** startHost / startGuest / the quick-match partner joining: an online game began. */
    online() { ach.unlock('online_coop'); },
    /** continueGame(): the arcade CONTINUE was used. */
    continued() { run.continued = true; },
    /** hitBubble(): src is 'wire' | 'gun' | 'chain'; apex / juggle are the bonuses just awarded; g = game. */
    pop(g, src, apex, juggle) {
      ach.unlock('first_pop'); run.pops++;
      if (apex) ach.unlock('first_apex');
      if (juggle && ++run.juggles >= 5) ach.unlock('juggler');
      if (src === 'chain') { if (++run.chainRun >= 4) ach.unlock('domino'); } else run.chainRun = 0;
      combo(g.combo); score(g.score);
    },
    /** checkPlayers(): a graze / near miss paid out. */
    graze() { ach.unlock('first_graze'); },
    /** breakPlatform(): a glass shelf broke. */
    glass() { ach.unlock('first_glass'); },
    /** killEnemy(): a stinger drone was shot down. */
    stinger() { ach.unlock('first_stinger'); },
    /** applyItem(): kind = item type, daring = a bubble was right on top of the diver. */
    item(kind, daring) {
      ach.unlock('first_item');
      if (ITEM_BITS[kind]) { ach.setMax('items', ach.get('items') | ITEM_BITS[kind]); if ((ach.get('items') & ALL_ITEMS) === ALL_ITEMS) ach.unlock('all_items'); }
      if (daring) ach.unlock('daring');
    },
    /** playerHit(): the force field absorbed a hit. */
    shieldBreak() { ach.unlock('shield_save'); },
    /** killPlayer(): a diver lost a life. */
    lifeLost() { run.livesLost++; run.streak = 0; },
    /** timeOver(): the stage timer ran out. */
    timeOver() { ach.unlock('time_over'); },
    /** levelClear(): g = game. */
    clear(g) { score(g.score); cleared(g.level, g.players.map((p) => p.lives), !!g.runCoop); },
    /**
     * Online guest: the rules run on the host, so read its snapshot S (see buildSnap). Called for every snapshot.
     * Stats (pops, apex...) arrive with the 'clear' and 'gameover' snapshots; the combo and score arrive live.
     */
    guestSnap(S) {
      combo(S.cb || 0); score(S.sc || 0);
      const lives = (S.pl || []).map((a) => a[8]);
      if (gs.lives && lives.some((n, i) => n < (gs.lives[i] ?? n))) { run.livesLost++; run.streak = 0; }
      gs.lives = lives;
      if (S.lv === 1 && S.s === 'intro' && S.st < 0.2) { gs.clearedLevel = 0; newRun(); }
      const st = S.sts;
      if (st) {
        if (st.pops > 0) ach.unlock('first_pop');
        if (st.apex > 0) ach.unlock('first_apex');
        if (st.close > 0) ach.unlock('first_graze');
        if (st.stingers > 0) ach.unlock('first_stinger');
        if (st.juggles >= 5) ach.unlock('juggler');
      }
      if (S.s === 'clear' && gs.clearedLevel !== S.lv) { gs.clearedLevel = S.lv; cleared(S.lv, lives, true); }
    },
    _run: run,
  };
}
