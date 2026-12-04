/**
 * FFG runtime — 3d/mahjong_achievements.js  (ES module)
 * The achievement definitions for Mahjong Solitaire. Identical to games/mahjong/achievements.json (the file the database is
 * seeded from by pipeline/seed_board_achievements.py); a test in sim/mahjong_engine.test.cjs asserts the two match.
 * tier -> points: bronze 5, silver 15, gold 30, diamond 60.
 */
export const MAHJONG_ACHIEVEMENTS = [
  { slug: "first_pair", name: "First Match", description: "Remove your first pair of tiles.", tier: "bronze" },
  { slug: "first_clear", name: "Board Cleared", description: "Clear every tile from a board.", tier: "bronze" },
  { slug: "mixed_flowers", name: "Garden Pair", description: "Match two different flower tiles.", tier: "bronze" },
  { slug: "mixed_seasons", name: "Changing Seasons", description: "Match two different season tiles.", tier: "bronze" },
  { slug: "first_hint", name: "A Little Light", description: "Use a hint.", tier: "bronze" },
  { slug: "clear_pyramid", name: "Pyramid Cleared", description: "Clear the Pyramid board.", tier: "silver" },
  { slug: "clear_fortress", name: "Fortress Fallen", description: "Clear the Fortress board.", tier: "silver" },
  { slug: "five_in_ten", name: "Quick Hands", description: "Remove five pairs within ten seconds.", tier: "silver" },
  { slug: "unaided_clear", name: "Unaided", description: "Clear a board without using a hint, a shuffle or a take-back.", tier: "silver" },
  { slug: "ten_wins", name: "Regular at the Table", description: "Clear ten boards.", tier: "silver" },
  { slug: "challenge_clear", name: "Challenge Accepted", description: "Clear a board on Challenge difficulty.", tier: "gold" },
  { slug: "turtle_6min", name: "Swift Turtle", description: "Clear the Turtle in under six minutes.", tier: "gold" },
  { slug: "win_streak_5", name: "Hot Streak", description: "Clear five boards in a row. A board that ends with no moves left, or on time-out, breaks the streak.", tier: "gold" },
  { slug: "second_wind", name: "Second Wind", description: "After a warning that a board can no longer be won, take moves back and still clear it.", tier: "gold" },
  { slug: "perfect_challenge", name: "Flawless Turtle", description: "Clear the Turtle on Challenge difficulty without a hint, a shuffle or a take-back.", tier: "diamond" },
  { slug: "fifty_wins", name: "Mahjong Master", description: "Clear fifty boards.", tier: "diamond" },
];
