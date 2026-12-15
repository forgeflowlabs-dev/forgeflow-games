/**
 * FFG runtime - 3d/pk_achievements.js. games/poker/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/pk_achievements.test.cjs fails if they differ, or if a slug is never awarded by the game code. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_hand",
  "name": "First Hand",
  "description": "Play your first hand of Texas Hold'em.",
  "tier": "bronze"
 },
 {
  "slug": "first_pot",
  "name": "First Pot",
  "description": "Win a pot.",
  "tier": "bronze"
 },
 {
  "slug": "read_the_rules",
  "name": "Student of the Game",
  "description": "Open the rules and the hand-ranking cheat sheet.",
  "tier": "bronze"
 },
 {
  "slug": "pocket_rockets",
  "name": "Pocket Rockets",
  "description": "Be dealt a pair of aces.",
  "tier": "bronze"
 },
 {
  "slug": "good_fold",
  "name": "Disciplined Fold",
  "description": "Fold a hand the learner helper says is a fold.",
  "tier": "bronze"
 },
 {
  "slug": "flush_win",
  "name": "Flush Fortune",
  "description": "Win a showdown with a flush.",
  "tier": "silver"
 },
 {
  "slug": "full_house_win",
  "name": "Full House",
  "description": "Win a showdown with a full house or better.",
  "tier": "silver"
 },
 {
  "slug": "bluff_win",
  "name": "Pure Nerve",
  "description": "Win a pot without showing down after betting with a weak hand.",
  "tier": "silver"
 },
 {
  "slug": "hot_streak",
  "name": "Hot Streak",
  "description": "Win 5 hands in a row.",
  "tier": "silver"
 },
 {
  "slug": "big_pot",
  "name": "Big Pot",
  "description": "Win a pot of 1,000 chips or more.",
  "tier": "silver"
 },
 {
  "slug": "split_pot",
  "name": "Chop",
  "description": "Split a pot at showdown.",
  "tier": "silver"
 },
 {
  "slug": "all_in_win",
  "name": "All-In and Alive",
  "description": "Win a hand after going all-in.",
  "tier": "silver"
 },
 {
  "slug": "table_clear",
  "name": "Table Cleaner",
  "description": "Knock out an opponent at a cash table or tournament.",
  "tier": "silver"
 },
 {
  "slug": "tourney_cash",
  "name": "In the Money",
  "description": "Finish a tournament in a paying place.",
  "tier": "gold"
 },
 {
  "slug": "tourney_win",
  "name": "Champion",
  "description": "Win a sit-and-go tournament.",
  "tier": "gold"
 },
 {
  "slug": "hotseat_hand",
  "name": "Pass the Phone",
  "description": "Play a hot-seat hand with a friend.",
  "tier": "bronze"
 },
 {
  "slug": "online_win",
  "name": "Online Winner",
  "description": "Win a hand in an online room.",
  "tier": "gold"
 },
 {
  "slug": "straight_flush",
  "name": "Straight Flush",
  "description": "Win a showdown with a straight flush.",
  "tier": "diamond"
 },
 {
  "slug": "quads_win",
  "name": "Four of a Kind",
  "description": "Win a showdown with four of a kind.",
  "tier": "gold"
 },
 {
  "slug": "comeback",
  "name": "Comeback",
  "description": "Win a hand after dropping below 3 big blinds.",
  "tier": "gold"
 }
];
