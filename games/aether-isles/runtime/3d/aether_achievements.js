/**
 * FFG runtime - 3d/aether_achievements.js  (ES module)
 * The Aether Isles achievement list. games/aether-isles/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/aether_achievements.test.cjs fails if the two ever differ, and if a slug here is never unlocked by the game code.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  {
    "slug": "first_win",
    "name": "First Landfall",
    "description": "Win a game against computer opponents.",
    "tier": "bronze"
  },
  {
    "slug": "first_city",
    "name": "Crystal Spire",
    "description": "Raise a citadel by upgrading an outpost.",
    "tier": "bronze"
  },
  {
    "slug": "first_trade",
    "name": "Fair Winds",
    "description": "Complete a trade with a computer player's offer or your own.",
    "tier": "bronze"
  },
  {
    "slug": "port_trade",
    "name": "Port of Call",
    "description": "Trade with the bank through a skyport at 2:1 or 3:1.",
    "tier": "bronze"
  },
  {
    "slug": "first_relic",
    "name": "Relic Hunter",
    "description": "Buy an Aether Relic.",
    "tier": "bronze"
  },
  {
    "slug": "spirit_whisperer",
    "name": "Spirit Whisperer",
    "description": "Appease the Storm Spirit after a 7.",
    "tier": "silver"
  },
  {
    "slug": "skyroad",
    "name": "Skyroad Surveyor",
    "description": "Earn the Skyroad award with a chain of five or more bridges.",
    "tier": "silver"
  },
  {
    "slug": "play_10",
    "name": "Regular Skyfarer",
    "description": "Finish 10 games against the computer.",
    "tier": "silver"
  },
  {
    "slug": "crown_win",
    "name": "Secret Crown",
    "description": "Win a game in which a hidden Crown relic supplied your winning star.",
    "tier": "silver"
  },
  {
    "slug": "surge_rider",
    "name": "Surge Rider",
    "description": "Gain at least 4 cards from a single roll while a Surge is blowing.",
    "tier": "silver"
  },
  {
    "slug": "warden",
    "name": "Storm Warden",
    "description": "Earn the Storm Warden award by playing three Storm-Ward relics.",
    "tier": "gold"
  },
  {
    "slug": "comeback",
    "name": "Comeback Skyfarer",
    "description": "Win a game after trailing the leader by 4 or more stars.",
    "tier": "gold"
  },
  {
    "slug": "full_table",
    "name": "Crowded Skies",
    "description": "Win a five-player game against four computers.",
    "tier": "gold"
  },
  {
    "slug": "win_fierce",
    "name": "Fierce Sky",
    "description": "Win a game against Fierce computer opponents.",
    "tier": "gold"
  },
  {
    "slug": "master_isles",
    "name": "Master of the Isles",
    "description": "Win against 3 or more Fierce computer opponents without using Hint or Undo.",
    "tier": "diamond"
  },
  {
    "slug": "wins_25",
    "name": "Sky Marshal",
    "description": "Win 25 games against the computer.",
    "tier": "diamond"
  }
];
