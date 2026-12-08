/**
 * FFG runtime — 3d/rummikub_achievements.js  (ES module)
 * The achievement definitions for Rummikub. ONE source of truth for the game code; it must stay identical to
 * games/rummikub/achievements.json (the file pipeline/seed_board_achievements.py seeds into the database) —
 * sim/rummikub_achievements.test.cjs fails if they ever differ.
 * tier -> points: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  {
    "slug": "first_meld",
    "name": "Opening Meld",
    "description": "Make your opening meld: lay down sets worth 30 points or more from your rack.",
    "tier": "bronze"
  },
  {
    "slug": "first_run",
    "name": "Run Maker",
    "description": "Lay down a new run of three or more tiles.",
    "tier": "bronze"
  },
  {
    "slug": "first_group",
    "name": "Group Maker",
    "description": "Lay down a new group of three or four tiles.",
    "tier": "bronze"
  },
  {
    "slug": "wild_card",
    "name": "Wild Card",
    "description": "Play a joker from your rack onto the table.",
    "tier": "bronze"
  },
  {
    "slug": "big_turn",
    "name": "Busy Hands",
    "description": "Play 5 or more tiles from your rack in a single turn.",
    "tier": "bronze"
  },
  {
    "slug": "first_win",
    "name": "First Win",
    "description": "Win a game by emptying your rack.",
    "tier": "silver"
  },
  {
    "slug": "rearrange_table",
    "name": "Table Surgeon",
    "description": "Rearrange the table (split a set, merge sets, or move tiles between sets) and play at least one tile in the same turn.",
    "tier": "silver"
  },
  {
    "slug": "play_8",
    "name": "Tile Dump",
    "description": "Play 8 or more tiles from your rack in a single turn.",
    "tier": "silver"
  },
  {
    "slug": "win_casual",
    "name": "Casual Winner",
    "description": "Win a game against the Casual computer or a stronger one.",
    "tier": "silver"
  },
  {
    "slug": "wins_10",
    "name": "Ten Wins",
    "description": "Win 10 games.",
    "tier": "silver"
  },
  {
    "slug": "swap_joker",
    "name": "Joker Heist",
    "description": "Take a joker off the table by replacing it with the tile it stood for, and use it again in the same turn.",
    "tier": "gold"
  },
  {
    "slug": "win_sharp",
    "name": "Sharp Winner",
    "description": "Win a game against the Sharp computer or a stronger one.",
    "tier": "gold"
  },
  {
    "slug": "win_expert",
    "name": "Expert Winner",
    "description": "Win a game against the Expert computer.",
    "tier": "gold"
  },
  {
    "slug": "win_no_draw",
    "name": "No Drawing",
    "description": "Win a game in which you never drew a tile after your opening meld.",
    "tier": "gold"
  },
  {
    "slug": "huge_finish",
    "name": "Grand Finale",
    "description": "Win the game with a single turn that plays 10 or more tiles from your rack.",
    "tier": "gold"
  },
  {
    "slug": "expert_clean",
    "name": "Flawless Expert",
    "description": "Win against the Expert computer without drawing a tile after your opening meld.",
    "tier": "diamond"
  },
  {
    "slug": "wins_50",
    "name": "Rummikub Master",
    "description": "Win 50 games.",
    "tier": "diamond"
  }
];
