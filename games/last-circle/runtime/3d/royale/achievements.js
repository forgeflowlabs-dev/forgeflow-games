/**
 * Last Circle - 3d/royale/achievements.js  (ES module, no THREE / DOM at import time: node-testable)
 *
 * The achievement list and the rules that earn it. games/last-circle/achievements.json (what pipeline/seed_achievements_json.py
 * seeds into the portal) is the SAME list; royale/achievements.selftest.cjs fails if the two ever differ, if a slug here is never
 * unlocked by game code, or if the game code unlocks a slug that is not listed.
 *
 * MECHANISM (copied from Checkers / Keep Crusher): the game calls ach.unlock(slug) on the shared helper (royale/ffg_achievements.js,
 * byte-identical to the board games' copy). It remembers the unlock on this device (localStorage "ffg_ach_last-circle" - a NEW key; no
 * published Last Circle save key is touched), posts {type:"forgeflow:achievement", achievementSlug} to the portal (which files it ONLY for a
 * signed-in player and is idempotent per game + slug), shows a toast, and re-sends everything earned as a guest the moment the player signs in.
 *
 * The six ORIGINAL slugs (first_win .. skin_level_10) are unlocked where they always were (hud.js, through W.hooks.achievement); the hook
 * now lands in the same helper, so they gain the local fallback and the toast. Every NEW slug is earned here, from events the game already
 * emits on W.events (actorDied, hitMarker, actorHurt, shotFired, chestOpened, ...) plus three lifecycle calls from ffg_royale3d.js
 * (onMatchStart = W.hooks.gameplayStart, onMatchEnd = endMatch). Practice is a sandbox and never counts.
 *
 * Tier -> XP for the NEW rows: bronze 5 / silver 15 / gold 30 / diamond 60 (the seeder enforces it). The six original rows were seeded earlier
 * with other point values, which the seeder never rewrites; their toast shows the value the portal really pays (LEGACY_POINTS below).
 */

/** What the portal pays for the six rows seeded before the tier table (live database values, read 2026-12-14). */
export const LEGACY_POINTS = { first_win: 100, five_kill_game: 50, streak_7: 50, skin_level_3: 20, skin_level_6: 30, skin_level_10: 50 };

export const ACH_DEFS = [
  // ── the six already in the database: slug, name, description, tier are frozen ──
  { slug: "first_win", name: "Last One Standing", description: "Win your first match", tier: "gold", points: 100, secret: false },
  { slug: "five_kill_game", name: "Rampage", description: "Five eliminations in a single match", tier: "silver", points: 50, secret: false },
  { slug: "streak_7", name: "Regular", description: "Play seven days in a row", tier: "silver", points: 50, secret: false },
  { slug: "skin_level_3", name: "Finding Your Feet", description: "Reach level 3 and win a match", tier: "bronze", points: 20, secret: false },
  { slug: "skin_level_6", name: "Climbing the Ranks", description: "Reach level 6 and win a match", tier: "bronze", points: 30, secret: false },
  { slug: "skin_level_10", name: "Committed", description: "Reach level 10 and win a match", tier: "silver", points: 50, secret: false },
  // ── bronze ──
  { slug: "first_kill", name: "First Blood", description: "Eliminate a rival for the first time.", tier: "bronze", points: 5, secret: false },
  { slug: "top_10", name: "Top Ten", description: "Finish a match in the top 10.", tier: "bronze", points: 5, secret: false },
  { slug: "headshot_kill", name: "Right Between the Eyes", description: "Eliminate a rival with a headshot.", tier: "bronze", points: 5, secret: false },
  { slug: "chest_first", name: "Cracked Open", description: "Open a loot chest.", tier: "bronze", points: 5, secret: false },
  { slug: "first_heal", name: "Field Medic", description: "Finish using a bandage, medkit or shield item.", tier: "bronze", points: 5, secret: false },
  { slug: "first_landing", name: "Touchdown", description: "Glide down from the drop and land in a Battle Royale.", tier: "bronze", points: 5, secret: false },
  { slug: "matches_10", name: "Regular Contender", description: "Play 10 matches. Practice does not count.", tier: "bronze", points: 5, secret: false },
  { slug: "secret_swim", name: "Sink or Swim", description: "Take a swim in deep water.", tier: "bronze", points: 5, secret: true },
  { slug: "secret_fall", name: "Gravity Always Wins", description: "Be eliminated by a fall.", tier: "bronze", points: 5, secret: true },
  // ── silver ──
  { slug: "top_5", name: "Final Five", description: "Finish a match in the top 5.", tier: "silver", points: 15, secret: false },
  { slug: "top_3", name: "On the Podium", description: "Finish a match in the top 3.", tier: "silver", points: 15, secret: false },
  { slug: "triple_kill", name: "Triple Threat", description: "Eliminate three rivals within 30 seconds.", tier: "silver", points: 15, secret: false },
  { slug: "long_shot", name: "Long Shot", description: "Eliminate a rival with a gun from 100 m or more away.", tier: "silver", points: 15, secret: false },
  { slug: "supply_open", name: "Special Delivery", description: "Open a supply drop crate.", tier: "silver", points: 15, secret: false },
  { slug: "all_modes", name: "Every Way to Play", description: "Play a match in each team size: Solo, Duos, Trios and Squads.", tier: "silver", points: 15, secret: false },
  // ── gold ──
  { slug: "ten_kill_game", name: "Ten Down", description: "Eliminate 10 rivals in a single match.", tier: "gold", points: 30, secret: false },
  { slug: "final_circle", name: "Final Circle", description: "Be alive when the final circle starts to close.", tier: "gold", points: 30, secret: false },
  { slug: "win_quick", name: "Quick Victory", description: "Win a Quick Match.", tier: "gold", points: 30, secret: false },
  { slug: "win_team", name: "Team Victory", description: "Win a match in Duos, Trios or Squads.", tier: "gold", points: 30, secret: false },
  { slug: "online_win", name: "Online Champion", description: "Win a match in an online room.", tier: "gold", points: 30, secret: false },
  { slug: "secret_pacifist", name: "Pacifist Champion", description: "Win a match without eliminating anyone.", tier: "gold", points: 30, secret: true },
  // ── diamond ──
  { slug: "untouchable", name: "Untouchable", description: "Win a match without taking a single hit from an opponent. Storm and fall damage do not count.", tier: "diamond", points: 60, secret: false },
  { slug: "sidearm_win", name: "Sidearm Only", description: "Win a match firing nothing but pistols: no other guns and no grenades.", tier: "diamond", points: 60, secret: false },
  { slug: "kills_100", name: "Centurion", description: "Eliminate 100 rivals across your career.", tier: "diamond", points: 60, secret: false },
];

const TEAM_SIZES = ["solo", "duo", "trio", "squad"];
const TEAM_MODES = ["duo", "trio", "squad"];
/** kill "weapons" that are not a gun in the player's hands (storm / fall credit, a forfeit, thrown items) */
const NOT_A_GUN = { storm: 1, fall: 1, forfeit: 1, frag: 1, smoke: 1 };
const LONG_SHOT_M = 100;
const TRIPLE_WINDOW_S = 30;
const HEAD_LEDGER_S = 5;

/**
 * Wire the rules to the world. `ach` is the shared helper (createAchievements): unlock / get / bump.
 * Returns the lifecycle calls ffg_royale3d.js makes: onMatchStart(), onMatchEnd(victory, placement), unlock(slug).
 */
export function install(W, ach) {
  let S = fresh();
  function fresh() {
    return {
      match: W.match || null,
      counted: false,      // this match already counted toward the match total
      hit: false,          // an opponent has hurt the player
      nonPistol: false,    // the player fired something that is not a pistol (or threw a grenade)
      pistolShots: 0,
      killTimes: [],       // match-clock seconds of the player's eliminations
      ledger: new Map(),   // victim id -> { t, head }: the player's last landed hit (covers victims another machine finishes)
    };
  }
  const st = () => { if (S.match !== (W.match || null)) S = fresh(); return S; };   // a new match object = a new match
  const me = () => W.player || null;
  const isMe = (a) => !!a && a === W.player;
  const counts = () => !!(W.player && W.match) && W.mode !== "practice";   // practice is a sandbox
  const unlock = (slug) => { try { return !!ach.unlock(slug); } catch (e) { return false; } };
  const career = () => (W.progress && W.progress.career) || {};
  const myKills = () => { const k = W.match && W.match.kills; return (k && W.player && k[W.player.id]) | 0; };

  function placements(p) {
    if (!(p >= 1)) return;
    if (p <= 10) unlock("top_10");
    if (p <= 5) unlock("top_5");
    if (p <= 3) unlock("top_3");
  }
  function countMatch(forfeit) {
    const s = st();
    if (s.counted) return;
    s.counted = true;
    ach.bump("matches");
    // the career record (cloud-synced) is behind by this match until the result screen: +1, except a forfeit it will count later anyway
    const total = Math.max(ach.get("matches"), (career().matches | 0) + (forfeit ? 0 : 1));
    if (total >= 10) unlock("matches_10");
  }

  // ── eliminations ───────────────────────────────────────────────────────────────
  W.events.on("actorDied", (victim, killerId, weaponId) => {
    if (!counts() || !victim || victim === W.player || victim.isDummy || !killerId || killerId !== W.player.id) return;
    const s = st();
    unlock("first_kill");
    ach.bump("kills");
    const inMatch = myKills();
    if (inMatch >= 10) unlock("ten_kill_game");
    if (Math.max(ach.get("kills"), (career().kills | 0) + inMatch) >= 100) unlock("kills_100");
    const now = +W.t || 0;
    s.killTimes.push(now);
    const n = s.killTimes.length;
    if (n >= 3 && now - s.killTimes[n - 3] <= TRIPLE_WINDOW_S) unlock("triple_kill");
    if (NOT_A_GUN[weaponId]) return;
    // headshot: this machine's own record of the fatal hit when it has one, else the last hit this player landed on that victim
    const lh = victim.lastHit;
    let head;
    if (lh && lh.attackerId === W.player.id && lh.weaponId === weaponId) head = !!lh.isHead;
    else { const L = s.ledger.get(victim.id); head = !!(L && now - L.t <= HEAD_LEDGER_S && L.head); }
    if (head) unlock("headshot_kill");
    const p = W.player.pos, v = victim.pos;
    if (p && v && Math.hypot(v.x - p.x, (v.y || 0) - (p.y || 0), v.z - p.z) >= LONG_SHOT_M) unlock("long_shot");
  });
  W.events.on("hitMarker", (owner, target, dmg, isHead) => {
    if (!isMe(owner) || !target || target.isDummy || !counts()) return;
    st().ledger.set(target.id, { t: +W.t || 0, head: !!isHead });
  });
  // untouchable: any damage an opponent deals to the player (storm and falls carry no attacker)
  W.events.on("actorHurt", (victim, info) => {
    if (!isMe(victim) || !info || !counts()) return;
    if (info.attackerId && info.attackerId !== W.player.id && info.dmg > 0) st().hit = true;
  });
  // sidearm only: every shot the player fires, and every grenade thrown
  W.events.on("shotFired", (a, weaponId) => {
    if (!isMe(a) || !counts()) return;
    const s = st();
    if (weaponId === "pistol") s.pistolShots++; else s.nonPistol = true;
  });
  W.events.on("grenadeThrown", (a) => { if (isMe(a) && counts()) st().nonPistol = true; });

  // ── survival, loot, healing, the drop ──────────────────────────────────────────
  W.events.on("chestOpened", (a, c) => { if (isMe(a) && counts() && !(c && c.supply)) unlock("chest_first"); });
  W.events.on("supplyDropOpened", (a) => { if (isMe(a) && counts()) unlock("supply_open"); });
  W.events.on("healed", (a) => { if (isMe(a) && counts()) unlock("first_heal"); });
  W.events.on("landed", (a) => { if (isMe(a) && counts()) unlock("first_landing"); });
  W.events.on("swimState", (a, swimming) => { if (isMe(a) && swimming && counts()) unlock("secret_swim"); });
  W.events.on("stormClosing", (storm) => {
    if (!counts() || !W.player.alive || W.player.downed || !storm) return;
    const ctl = W.stormCtl, phases = ctl && ctl.storm && ctl.storm.phases;
    if (phases && phases.length > 0 && storm.phase >= phases.length) unlock("final_circle");
  });
  // the player's own elimination: their placement is final here (a forfeit never emits this event)
  W.events.on("playerDied", (killerId, weaponId) => {
    if (!counts()) return;
    if (weaponId === "fall") unlock("secret_fall");
    placements(W.match.placementOf(W.player.id));
    countMatch(false);
  });

  return {
    /** W.hooks.gameplayStart: the player takes control. Fresh per-match state; the team size counts toward all_modes. */
    onMatchStart() {
      try {
        S = fresh();
        if (!counts()) return;
        const tm = TEAM_SIZES.indexOf(W.teamMode) >= 0 ? W.teamMode : "solo";
        ach.bump("t_" + tm);
        if (TEAM_SIZES.every((m) => ach.get("t_" + m) > 0)) unlock("all_modes");
      } catch (e) { /* achievements never break a match */ }
    },
    /** endMatch(victory, placement): the match is over (or the player quit). A player still alive who did not win quit: no placement credit. */
    onMatchEnd(victory, placement) {
      try {
        if (!counts()) return;
        const s = st();
        const forfeit = !victory && !!(W.player && W.player.alive);
        if (forfeit) { countMatch(true); return; }
        placements(victory ? 1 : placement);
        countMatch(false);
        if (!victory) return;
        if (W.mode === "quick") unlock("win_quick");
        if (TEAM_MODES.indexOf(W.teamMode) >= 0) unlock("win_team");
        if (W.matchWasNet || W.net) unlock("online_win");
        if (myKills() === 0) unlock("secret_pacifist");
        if (!s.hit) unlock("untouchable");
        if (!s.nonPistol && s.pistolShots > 0) unlock("sidearm_win");
      } catch (e) { /* achievements never break a match */ }
    },
    /** the hook the original six use (W.hooks.achievement) */
    unlock,
    get state() { return st(); },
  };
}
