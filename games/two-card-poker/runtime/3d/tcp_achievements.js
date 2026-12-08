/**
 * FFG runtime - 3d/tcp_achievements.js. games/two-card-poker/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/tcp_achievements.test.cjs fails if they differ, or if a slug is never awarded by the game code. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_deal",
  "name": "First Hand",
  "description": "Play your first hand of Two Card Poker.",
  "tier": "bronze"
 },
 {
  "slug": "pocket_pair",
  "name": "Pocket Pair",
  "description": "Be dealt a pair.",
  "tier": "bronze"
 },
 {
  "slug": "house_beaten",
  "name": "Beat the House",
  "description": "Win a hand against the dealer.",
  "tier": "bronze"
 },
 {
  "slug": "read_the_rules",
  "name": "Student of the Game",
  "description": "Open the rules and the hand-ranking cheat sheet.",
  "tier": "bronze"
 },
 {
  "slug": "smart_fold",
  "name": "Smart Fold",
  "description": "Fold a hand that the advisor says is a fold at the Dealer table.",
  "tier": "bronze"
 },
 {
  "slug": "dealer_dnq",
  "name": "Not Qualified",
  "description": "Play a hand and watch the dealer fail to qualify.",
  "tier": "silver"
 },
 {
  "slug": "side_bet_win",
  "name": "Side Bet Hit",
  "description": "Win a Pair Plus side bet.",
  "tier": "silver"
 },
 {
  "slug": "hot_streak",
  "name": "Hot Streak",
  "description": "Win 5 hands in a row at the Dealer table.",
  "tier": "silver"
 },
 {
  "slug": "straight_shooter",
  "name": "Straight Shooter",
  "description": "Win a hand at the Dealer table with a straight.",
  "tier": "silver"
 },
 {
  "slug": "duel_first",
  "name": "Duel Winner",
  "description": "Win a hand of heads-up Duel against the computer.",
  "tier": "silver"
 },
 {
  "slug": "lucky_swap",
  "name": "Lucky Swap",
  "description": "Win a Duel hand where swapping a card improved your hand.",
  "tier": "silver"
 },
 {
  "slug": "straight_flush",
  "name": "Suited Connection",
  "description": "Be dealt a straight flush.",
  "tier": "gold"
 },
 {
  "slug": "bluff_pro",
  "name": "Bluff Pro",
  "description": "Win a Duel hand by making the computer fold while you hold only a high card.",
  "tier": "gold"
 },
 {
  "slug": "match_medium",
  "name": "Sloane Falls",
  "description": "Win a Duel match against the Medium computer opponent.",
  "tier": "gold"
 },
 {
  "slug": "match_hard",
  "name": "Ines Melts",
  "description": "Win a Duel match against the Hard computer opponent.",
  "tier": "gold"
 },
 {
  "slug": "high_roller",
  "name": "High Roller",
  "description": "Grow your play-chip stack to 5,000.",
  "tier": "gold"
 },
 {
  "slug": "chip_baron",
  "name": "Chip Baron",
  "description": "Grow your play-chip stack to 25,000.",
  "tier": "diamond"
 }
];
