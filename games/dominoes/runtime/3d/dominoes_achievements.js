/**
 * FFG runtime — 3d/dominoes_achievements.js  (ES module)
 * The Dominoes achievement list. games/dominoes/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/dominoes_engine.test.cjs fails if the two ever differ, and if a slug here is never unlocked by the game code.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  { slug: "first_win", name: "First Domino", description: "Win a round of dominoes against the computer.", tier: "bronze" },
  { slug: "going_out", name: "Out the Door", description: "Win a round by playing your last tile.", tier: "bronze" },
  { slug: "block_win", name: "Lightest Hand", description: "Win a round that ends blocked because your hand held the fewest pips.", tier: "bronze" },
  { slug: "never_say_die", name: "Never Say Die", description: "Win a round after drawing at least 4 tiles from the boneyard during it.", tier: "bronze" },
  { slug: "play_10", name: "Regular at the Table", description: "Finish 10 rounds of dominoes.", tier: "bronze" },
  { slug: "wins_10", name: "Ten Rounds Up", description: "Win 10 rounds.", tier: "silver" },
  { slug: "match_casual", name: "Match Point", description: "Win a match played to 100 points or more on Casual, Sharp or Expert.", tier: "silver" },
  { slug: "double_hand", name: "Double Trouble", description: "Win a round after being dealt at least 3 doubles.", tier: "silver" },
  { slug: "doubled_out", name: "Doubled Out", description: "Win a round by playing a double as your last tile.", tier: "silver" },
  { slug: "big_round", name: "Big Haul", description: "Score 50 or more points in a single round.", tier: "silver" },
  { slug: "full_table", name: "Full Table", description: "Win a round at a four-player table.", tier: "silver" },
  { slug: "match_sharp", name: "Sharp Player", description: "Win a match played to 100 points or more on Sharp or Expert.", tier: "gold" },
  { slug: "comeback", name: "Comeback Kid", description: "Win a match to 100 points or more after trailing the leader by 40 points or more.", tier: "gold" },
  { slug: "shutout", name: "Shutout", description: "Win a match to 100 points or more while every opponent is still on 0 points.", tier: "gold" },
  { slug: "clean_hands", name: "Clean Hands", description: "Win a match to 100 points or more in the draw game with 2 or 3 players without drawing a single tile.", tier: "gold" },
  { slug: "wins_50", name: "Fifty Wins", description: "Win 50 rounds.", tier: "gold" },
  { slug: "match_expert", name: "Domino Master", description: "Win a match to 100 points or more on Expert without using Hint or Take back.", tier: "diamond" },
];
