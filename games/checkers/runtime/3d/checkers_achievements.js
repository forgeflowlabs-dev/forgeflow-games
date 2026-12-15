/**
 * FFG runtime — 3d/checkers_achievements.js  (ES module)
 * The Checkers achievement list. games/checkers/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/checkers_achievements.test.cjs fails if the two ever differ, and if a slug here is never unlocked by the game code.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  { slug: "first_win", name: "First Victory", description: "Win a game in Solo.", tier: "bronze" },
  { slug: "first_capture", name: "First Jump", description: "Capture one of your opponent's discs.", tier: "bronze" },
  { slug: "first_king", name: "Crowned", description: "Get one of your discs crowned a king.", tier: "bronze" },
  { slug: "double_jump", name: "Double Jump", description: "Capture 2 or more discs in a single turn.", tier: "bronze" },
  { slug: "play_5", name: "Regular at the Board", description: "Finish 5 games in Solo, win, lose or draw (resigning does not count).", tier: "bronze" },
  { slug: "triple_jump", name: "Triple Jump", description: "Capture 3 or more discs in a single turn.", tier: "silver" },
  { slug: "three_kings", name: "Royal Court", description: "Crown 3 kings in a single game.", tier: "silver" },
  { slug: "win_casual", name: "Holding Your Own", description: "Win on Casual, Sharp or Expert.", tier: "silver" },
  { slug: "wins_10", name: "Ten Wins", description: "Win 10 games in Solo.", tier: "silver" },
  { slug: "online_win", name: "Online Champion", description: "Win an online game against another player.", tier: "silver" },
  { slug: "win_sharp", name: "Sharp Mind", description: "Win on Sharp or Expert.", tier: "gold" },
  { slug: "flawless", name: "Flawless", description: "Win a game without losing a single disc.", tier: "gold" },
  { slug: "blockade", name: "Blockade", description: "Win by leaving your opponent with no legal move while they still have discs on the board.", tier: "gold" },
  { slug: "wins_50", name: "Fifty Wins", description: "Win 50 games in Solo.", tier: "gold" },
  { slug: "win_expert", name: "Expert Slayer", description: "Win on Expert.", tier: "gold" },
  { slug: "expert_pure", name: "Grandmaster", description: "Win on Expert without using Hint or Take back.", tier: "diamond" },
];
