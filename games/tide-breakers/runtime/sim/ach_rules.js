/**
 * Tide Breakers - achievements. PURE rules: the renderer reports what happened, this returns the slugs it earns,
 * and the game then calls ach.unlock(slug) (3d/ffg_achievements.js: remembers it on this device, posts
 * {type:"forgeflow:achievement"} to the portal for a signed-in player, idempotent per slug).
 * games/tide-breakers/achievements.json is the SAME list (+ points, secret) for the seeder;
 * runtime/sim/ach_rules.test.mjs fails if they differ or a slug has no trigger.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  { slug: "first_hit", name: "First Blood", description: "Hit an enemy ship with your guns.", tier: "bronze" },
  { slug: "first_sink", name: "Sunk Without Trace", description: "Sink an enemy ship.", tier: "bronze" },
  { slug: "first_win", name: "Tide Turner", description: "Win a battle in Solo.", tier: "bronze" },
  { slug: "first_swipe", name: "Chart a Course", description: "Drive a ship along a path you swiped with a left-drag.", tier: "bronze" },
  { slug: "first_defend", name: "Shields Up", description: "Brace a ship with DEFEND to raise its shield.", tier: "bronze" },
  { slug: "crit", name: "Critical Strike", description: "Land a critical hit with a natural 20 on the dice.", tier: "bronze" },
  { slug: "play_5", name: "Seasoned Skipper", description: "Finish 5 battles in Solo, win or lose.", tier: "bronze" },
  { slug: "play_online", name: "Open Waters", description: "Finish an online battle, win or lose.", tier: "bronze" },
  { slug: "own_goal", name: "Friendly Fire", description: "Hit one of your own ships with a shell that a hull blocked.", tier: "bronze", secret: true },
  { slug: "overwatch_hit", name: "Hair Trigger", description: "Hit an enemy ship with an OVERWATCH reaction shot.", tier: "silver" },
  { slug: "hold_fast", name: "Hold Fast", description: "Take a hit on a ship that has its shield up.", tier: "silver" },
  { slug: "win_normal", name: "Rising Captain", description: "Win a battle in Solo on Normal or Hard.", tier: "silver" },
  { slug: "all_classes", name: "Fleet Hunter", description: "Sink all five enemy ship classes (Battleship, Cruiser, Destroyer, Frigate, Gunboat) in Solo.", tier: "silver" },
  { slug: "wins_10", name: "Ten Victories", description: "Win 10 battles in Solo.", tier: "silver" },
  { slug: "online_win", name: "Live Duel", description: "Win an online battle by sinking the other captain's whole fleet.", tier: "silver" },
  { slug: "double_sink", name: "Double Trouble", description: "Sink 2 enemy ships in a single turn.", tier: "silver" },
  { slug: "long_shot", name: "Long Shot", description: "Hit an enemy ship from at least 90% of your gun's maximum range.", tier: "silver" },
  { slug: "close_call", name: "Close Call", description: "Lose a battle in Solo with only one enemy ship still afloat.", tier: "silver", secret: true },
  { slug: "win_hard", name: "Hard Captain", description: "Win a battle in Solo on Hard.", tier: "gold" },
  { slug: "flawless", name: "Full Complement", description: "Win a battle in Solo without losing a single ship.", tier: "gold" },
  { slug: "quick_win", name: "Lightning War", description: "Win a battle in Solo on Normal or Hard in 10 turns or fewer.", tier: "gold" },
  { slug: "no_stance", name: "Guns Blazing", description: "Win a battle in Solo on Normal or Hard without using DEFEND or OVERWATCH.", tier: "gold" },
  { slug: "wins_25", name: "Admiral of the Tides", description: "Win 25 battles in Solo.", tier: "gold" },
  { slug: "last_ship", name: "Last Ship Standing", description: "Win a battle in Solo with only one of your ships left afloat.", tier: "gold", secret: true },
  { slug: "hard_flawless", name: "Unsinkable", description: "Win a battle in Solo on Hard without losing a single ship.", tier: "diamond" },
  { slug: "all_difficulties", name: "Master of the Tides", description: "Win a battle in Solo on Easy, on Normal and on Hard.", tier: "diamond" },
];

export const CLASSES = ["battleship", "cruiser", "destroyer", "frigate", "gunboat"];
export const ALL = ACH_DEFS.map((d) => d.slug);
export const LONG_SHOT = 0.9, QUICK_TURNS = 10;

/** store = { get(key) -> number, bump(key, n) -> number } (the achievements module's local counters). */
export function createTracker(store) {
  let b = null;
  const fresh = (o) => ({ online: !!(o && o.online), difficulty: (o && o.difficulty) || "normal", stance: false, turnSinks: {}, ended: false });
  const need = () => { if (!b) b = fresh(); return b; };
  const hardish = (d) => d === "normal" || d === "hard";

  return {
    /** a battle starts. difficulty = easy|normal|hard (Solo). */
    begin(o) { b = fresh(o); return []; },
    /**
     * one of YOUR shots resolved (a normal shot or an OVERWATCH reaction shot).
     * o = { result: miss|hit|sink|invalid, crit, friendlyFire, redirected, range, gunRange, victimId, turn, reaction }
     */
    fire(o) {
      const s = need(), out = [];
      if (s.ended || !o || (o.result !== "hit" && o.result !== "sink")) return out;
      if (o.friendlyFire) return ["own_goal"];
      out.push("first_hit");
      if (o.crit) out.push("crit");
      if (o.reaction) out.push("overwatch_hit");
      if (!o.redirected && o.gunRange > 0 && o.range >= LONG_SHOT * o.gunRange) out.push("long_shot");
      if (o.result === "sink") {
        out.push("first_sink");
        if (!o.reaction) {
          const n = (s.turnSinks[o.turn] = (s.turnSinks[o.turn] || 0) + 1);
          if (n >= 2) out.push("double_sink");
        }
        const cls = String(o.victimId || "").split("-")[1];
        if (!s.online && CLASSES.includes(cls)) {
          store.bump("sunk_" + cls, 1);
          if (CLASSES.every((c) => store.get("sunk_" + c) > 0)) out.push("all_classes");
        }
      }
      return out;
    },
    /** you drove a ship along a swiped path */
    swipe() { return need().ended ? [] : ["first_swipe"]; },
    /** you set a ship to "defend" (shield) or "overwatch" */
    stance(kind) { const s = need(); if (s.ended) return []; s.stance = true; return kind === "defend" ? ["first_defend"] : []; },
    /** an enemy shell hit one of your ships that had its shield up */
    shieldHit() { return need().ended ? [] : ["hold_fast"]; },
    /**
     * the battle ended.
     * o = { online, victory, reason, turns, ownLost, fleetSize, enemyLost, enemyFleetSize }  reason: "destroyed" | "left"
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
      const diff = s.difficulty === "easy" || s.difficulty === "hard" ? s.difficulty : "normal";
      const played = store.bump("solo_played", 1);
      if (played >= 5) out.push("play_5");
      if (o.victory) {
        const wins = store.bump("solo_wins", 1);
        store.bump("win_" + diff, 1);
        out.push("first_win");
        if (wins >= 10) out.push("wins_10");
        if (wins >= 25) out.push("wins_25");
        if (hardish(diff)) out.push("win_normal");
        if (diff === "hard") out.push("win_hard");
        if (["easy", "normal", "hard"].every((d) => store.get("win_" + d) > 0)) out.push("all_difficulties");
        if (hardish(diff) && o.turns > 0 && o.turns <= QUICK_TURNS) out.push("quick_win");
        if (hardish(diff) && !s.stance) out.push("no_stance");
        if (o.ownLost === 0) { out.push("flawless"); if (diff === "hard") out.push("hard_flawless"); }
        if (o.fleetSize > 1 && o.ownLost === o.fleetSize - 1) out.push("last_ship");
      } else if (o.enemyFleetSize > 1 && o.enemyLost === o.enemyFleetSize - 1) out.push("close_call");
      return out;
    },
  };
}
