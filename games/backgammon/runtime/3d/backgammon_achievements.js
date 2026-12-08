/**
 * FFG runtime — 3d/backgammon_achievements.js  (ES module)
 * The achievement definitions for Backgammon. ONE source of truth for the game code; it must stay identical to
 * games/backgammon/achievements.json (the file pipeline/seed_board_achievements.py seeds into the database) —
 * sim/backgammon_achievements.test.cjs fails if they ever differ.
 * tier -> points: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  {
    "slug": "first_hit",
    "name": "Blot Buster",
    "description": "Hit a lone opposing checker and send it to the bar.",
    "tier": "bronze"
  },
  {
    "slug": "back_in_play",
    "name": "Back in the Game",
    "description": "Bring one of your checkers back in from the bar.",
    "tier": "bronze"
  },
  {
    "slug": "first_off",
    "name": "Heading Home",
    "description": "Bear off a checker for the first time.",
    "tier": "bronze"
  },
  {
    "slug": "double_trouble",
    "name": "Double Trouble",
    "description": "Roll doubles on one of your own turns.",
    "tier": "bronze"
  },
  {
    "slug": "first_win",
    "name": "First Victory",
    "description": "Win a game against the computer.",
    "tier": "bronze"
  },
  {
    "slug": "win_casual",
    "name": "Casual Champion",
    "description": "Win a game against the computer on Casual level or higher.",
    "tier": "silver"
  },
  {
    "slug": "double_hit",
    "name": "Double Hit",
    "description": "Hit two opposing checkers in the same turn.",
    "tier": "silver"
  },
  {
    "slug": "prime_five",
    "name": "Five-Point Prime",
    "description": "Hold five points in a row, each with at least two of your checkers.",
    "tier": "silver"
  },
  {
    "slug": "win_gammon",
    "name": "Gammon!",
    "description": "Win a game while your opponent has not borne off a single checker (a gammon or better).",
    "tier": "silver"
  },
  {
    "slug": "wins_10",
    "name": "Regular at the Table",
    "description": "Win 10 games against the computer.",
    "tier": "silver"
  },
  {
    "slug": "pure_win",
    "name": "Clean Game",
    "description": "Win on Casual level or higher without using Take back or Hint.",
    "tier": "silver"
  },
  {
    "slug": "win_sharp",
    "name": "Sharp Player",
    "description": "Win a game against the computer on Sharp level or higher.",
    "tier": "gold"
  },
  {
    "slug": "closed_board",
    "name": "Closed Board",
    "description": "Hold all six points of your home board, each with at least two of your checkers.",
    "tier": "gold"
  },
  {
    "slug": "comeback_win",
    "name": "Comeback",
    "description": "Win a game after your checkers were hit three or more times.",
    "tier": "gold"
  },
  {
    "slug": "cube_four",
    "name": "High Stakes",
    "description": "Win a game with the doubling cube at 4 or higher.",
    "tier": "gold"
  },
  {
    "slug": "win_expert",
    "name": "Beat the Expert",
    "description": "Win a game against the computer on Expert level.",
    "tier": "diamond"
  },
  {
    "slug": "win_backgammon",
    "name": "Backgammon!",
    "description": "Win a backgammon: your opponent has borne off nothing and still has a checker on the bar or in your home board.",
    "tier": "diamond"
  }
];
