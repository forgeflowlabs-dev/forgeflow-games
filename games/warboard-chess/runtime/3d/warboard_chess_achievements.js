/**
 * FFG runtime — 3d/warboard_chess_achievements.js  (ES module)
 * The achievement definitions for Warboard Chess. ONE source of truth for the game code; it must stay identical to
 * games/warboard-chess/achievements.json (the file scripts/seed_board_achievements.py seeds into the database) —
 * sim/warboard_chess_achievements.test.cjs fails if they ever differ.
 * tier -> points: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  {
    "slug": "first_win",
    "name": "First Victory",
    "description": "Win a game against an opponent at any level.",
    "tier": "bronze"
  },
  {
    "slug": "first_capture",
    "name": "First Blood",
    "description": "Capture an enemy piece.",
    "tier": "bronze"
  },
  {
    "slug": "castle",
    "name": "Safe and Sound",
    "description": "Castle your king.",
    "tier": "bronze"
  },
  {
    "slug": "promote",
    "name": "Crowning Moment",
    "description": "Promote one of your pawns.",
    "tier": "bronze"
  },
  {
    "slug": "give_check",
    "name": "Check!",
    "description": "Put the enemy king in check.",
    "tier": "bronze"
  },
  {
    "slug": "beat_advanced",
    "name": "Rising Player",
    "description": "Win a game against an Advanced opponent or a stronger level.",
    "tier": "silver"
  },
  {
    "slug": "en_passant",
    "name": "In Passing",
    "description": "Capture a pawn en passant.",
    "tier": "silver"
  },
  {
    "slug": "keep_queen",
    "name": "Queen Protected",
    "description": "Win against an opponent at Intermediate level or stronger without losing any queen.",
    "tier": "silver"
  },
  {
    "slug": "online_win",
    "name": "Online Victor",
    "description": "Win an online game against another player (at least 5 moves each).",
    "tier": "silver"
  },
  {
    "slug": "wins_10",
    "name": "Ten Wins",
    "description": "Win 10 games, solo or online.",
    "tier": "silver"
  },
  {
    "slug": "beat_expert",
    "name": "Expert Slayer",
    "description": "Win a game against an Expert opponent or a stronger level.",
    "tier": "gold"
  },
  {
    "slug": "beat_master",
    "name": "Master Slayer",
    "description": "Win a game against a Master opponent or the Grandmaster.",
    "tier": "gold"
  },
  {
    "slug": "quick_mate",
    "name": "Lightning Mate",
    "description": "Checkmate an opponent at Advanced level or stronger by your 20th move.",
    "tier": "gold"
  },
  {
    "slug": "clean_win",
    "name": "Unaided Victory",
    "description": "Win against an opponent at Advanced level or stronger without using Take back or Hint.",
    "tier": "gold"
  },
  {
    "slug": "beat_grandmaster",
    "name": "Grandmaster Slayer",
    "description": "Win a game against the Grandmaster opponent.",
    "tier": "diamond"
  },
  {
    "slug": "wins_50",
    "name": "Warboard Legend",
    "description": "Win 50 games, solo or online.",
    "tier": "diamond"
  }
];
