/**
 * Iron Tide - achievements. PURE rules: the renderer reports what happened, this returns the slugs it earns,
 * and the game then calls ach.unlock(slug) (3d/ffg_achievements.js: remembers it on this device, posts
 * {type:"forgeflow:achievement"} to the portal for a signed-in player, idempotent per slug).
 * games/iron-tide/achievements.json is the SAME list (+ points, secret) for the seeder;
 * runtime/sim/ach_rules.test.mjs fails if they differ or a slug has no trigger.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  { slug: "first_hit", name: "Direct Hit", description: "Land a hit on an enemy ship.", tier: "bronze" },
  { slug: "first_sink", name: "Down She Goes", description: "Sink an enemy ship.", tier: "bronze" },
  { slug: "first_win", name: "Fleet Victory", description: "Win a battle in Solo.", tier: "bronze" },
  { slug: "hand_placed", name: "Harbour Master", description: "Place every ship of your fleet by hand, without Auto-place, and start the battle.", tier: "bronze" },
  { slug: "first_ability", name: "Salvage Rights", description: "Use a one-use ability earned by sinking an enemy ship.", tier: "bronze" },
  { slug: "play_5", name: "Seasoned Captain", description: "Finish 5 battles in Solo, win or lose.", tier: "bronze" },
  { slug: "play_online", name: "Open Waters", description: "Finish an online battle, win or lose.", tier: "bronze" },
  { slug: "cold_open", name: "Cold Open", description: "Hit an enemy ship with the very first shot of a battle.", tier: "bronze", secret: true },
  { slug: "win_normal", name: "Rising Admiral", description: "Win a battle in Solo on Normal or Hard.", tier: "silver" },
  { slug: "hit_streak_3", name: "Hot Barrel", description: "Hit with 3 shots in a row.", tier: "silver" },
  { slug: "all_types", name: "Fleet Hunter", description: "Sink each of the five enemy ship types (Carrier, Dreadnought, Cruiser, Submersible, Destroyer) in Solo.", tier: "silver" },
  { slug: "all_abilities", name: "Full Toolbox", description: "Use all five abilities: Recon Scan, Barrage, Salvo, Sonar Ping and Double Tap.", tier: "silver" },
  { slug: "wins_10", name: "Ten Victories", description: "Win 10 battles in Solo.", tier: "silver" },
  { slug: "online_win", name: "Live Duel", description: "Win an online battle by sinking the other captain's whole fleet.", tier: "silver" },
  { slug: "power_surge", name: "Power Surge", description: "Build your COMBO meter up to 14 in one battle.", tier: "silver" },
  { slug: "close_call", name: "Close Call", description: "Lose a battle in Solo with only one enemy ship still afloat.", tier: "silver", secret: true },
  { slug: "win_hard", name: "Hard Admiral", description: "Win a battle in Solo on Hard.", tier: "gold" },
  { slug: "sharpshooter", name: "Sharpshooter", description: "Win a battle in Solo with at least 45% of your shots hitting.", tier: "gold" },
  { slug: "quick_win", name: "Lightning Strike", description: "Win a battle in Solo in 40 turns or fewer.", tier: "gold" },
  { slug: "flawless", name: "Unscathed", description: "Win a battle in Solo without losing a single ship.", tier: "gold" },
  { slug: "wins_25", name: "Admiral of the Fleet", description: "Win 25 battles in Solo.", tier: "gold" },
  { slug: "last_ship", name: "Barely Afloat", description: "Win a battle in Solo with only one of your ships left afloat.", tier: "gold", secret: true },
  { slug: "hard_flawless", name: "Iron Tide", description: "Win a battle in Solo on Hard without losing a single ship.", tier: "diamond" },
  { slug: "all_difficulties", name: "Master of the Seas", description: "Win a battle in Solo on Easy, on Normal and on Hard.", tier: "diamond" },
];

export const SHIP_IDS = ["carrier", "battleship", "cruiser", "submarine", "destroyer"];
export const ABILITY_KEYS = ["scan", "barrage", "salvo", "sonar", "double"];
export const ALL = ACH_DEFS.map((d) => d.slug);
export const COMBO_TARGET = 14, QUICK_TURNS = 40, SHARP_RATIO = 0.45;

/**
 * store = { get(key) -> number, bump(key, n) -> number }  (the achievements module's local counters).
 * One tracker per game page; call begin() when a battle starts.
 */
export function createTracker(store) {
  let b = null;
  const fresh = (o) => ({ online: !!(o && o.online), shots: 0, hits: 0, streak: 0, ownSunk: 0, enemySunk: 0, ended: false });
  const need = () => { if (!b) b = fresh(); return b; };
  const all = (prefix, keys) => keys.every((k) => store.get(prefix + k) > 0);

  return {
    /** a battle starts (placement finished). handPlaced = no Auto-place was used. */
    begin(o) {
      b = fresh(o);
      return o && o.handPlaced ? ["hand_placed"] : [];
    },
    /** one of the PLAYER's shots resolved. result: miss|hit|sink; shipId = the sunk/hit ship's id when known (Solo). */
    playerShot(result, shipId) {
      const s = need(), out = [];
      if (s.ended) return out;
      s.shots++;
      if (result === "hit" || result === "sink") {
        s.hits++; s.streak++;
        out.push("first_hit");
        if (s.shots === 1) out.push("cold_open");
        if (s.streak >= 3) out.push("hit_streak_3");
      } else s.streak = 0;
      if (result === "sink") {
        s.enemySunk++;
        out.push("first_sink");
        if (!s.online && SHIP_IDS.includes(shipId)) {
          store.bump("sunk_" + shipId, 1);
          if (all("sunk_", SHIP_IDS)) out.push("all_types");
        }
      }
      return out;
    },
    /** the opponent's shot landed on one of the player's ships */
    enemyShot(result) { const s = need(); if (!s.ended && result === "sink") s.ownSunk++; return []; },
    /** an ability was used (after it was accepted). */
    abilityUsed(key) {
      if (!ABILITY_KEYS.includes(key)) return [];
      const out = ["first_ability"];
      store.bump("used_" + key, 1);
      if (all("used_", ABILITY_KEYS)) out.push("all_abilities");
      return out;
    },
    /** the COMBO meter changed */
    combo(power) { return power >= COMBO_TARGET ? ["power_surge"] : []; },
    /**
     * the battle ended.
     * o = { victory, difficulty, turns, fleetSize, enemyFleetSize, reason }  reason: "destroyed" | "left" (online only)
     */
    end(o) {
      const s = need(), out = [];
      if (s.ended) return out;
      s.ended = true;
      const online = o.online != null ? !!o.online : s.online;
      if (online) {
        store.bump("online_played", 1);
        out.push("play_online");
        if (o.victory && o.reason === "destroyed") out.push("online_win");
        return out;
      }
      const diff = o.difficulty === "easy" || o.difficulty === "hard" ? o.difficulty : "normal";
      const played = store.bump("solo_played", 1);
      if (played >= 5) out.push("play_5");
      if (o.victory) {
        const wins = store.bump("solo_wins", 1);
        store.bump("win_" + diff, 1);
        out.push("first_win");
        if (wins >= 10) out.push("wins_10");
        if (wins >= 25) out.push("wins_25");
        if (diff === "normal" || diff === "hard") out.push("win_normal");
        if (diff === "hard") out.push("win_hard");
        if (["easy", "normal", "hard"].every((d) => store.get("win_" + d) > 0)) out.push("all_difficulties");
        if (o.turns > 0 && o.turns <= QUICK_TURNS) out.push("quick_win");
        if (s.shots > 0 && s.hits / s.shots >= SHARP_RATIO) out.push("sharpshooter");
        if (s.ownSunk === 0) { out.push("flawless"); if (diff === "hard") out.push("hard_flawless"); }
        if (o.fleetSize > 1 && s.ownSunk === o.fleetSize - 1) out.push("last_ship");
      } else if (o.enemyFleetSize > 1 && s.enemySunk === o.enemyFleetSize - 1) out.push("close_call");
      return out;
    },
  };
}
