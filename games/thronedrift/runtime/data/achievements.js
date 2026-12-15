// Thronedrift achievements. games/thronedrift/achievements.json is the SAME list (the portal seeder reads that file);
// _harness/achievements.selftest.mjs fails if the two ever differ or a slug is never unlocked by the game code.
// Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
export const ACH_DEFS = [
  {
    "slug": "first_wave",
    "name": "First Blood",
    "description": "Clear your first wave in the campaign.",
    "tier": "bronze"
  },
  {
    "slug": "first_clear",
    "name": "Throne Climber",
    "description": "Clear a campaign level.",
    "tier": "bronze"
  },
  {
    "slug": "warden_slayer",
    "name": "Warden Slayer",
    "description": "Defeat the Warden of any realm and claim its throne.",
    "tier": "silver"
  },
  {
    "slug": "five_thrones",
    "name": "Five Thrones",
    "description": "Defeat the Warden of all five realms.",
    "tier": "gold"
  },
  {
    "slug": "untouchable",
    "name": "Untouchable",
    "description": "Clear a whole level without taking a single hit.",
    "tier": "silver"
  },
  {
    "slug": "flawless_warden",
    "name": "Flawless Warden",
    "description": "Defeat a realm Warden without taking a single hit.",
    "tier": "gold"
  },
  {
    "slug": "mythic_clear",
    "name": "Mythic Mettle",
    "description": "Clear a level on Mythic difficulty.",
    "tier": "gold"
  },
  {
    "slug": "mutator_trio",
    "name": "Chaos Theory",
    "description": "Clear a level with 3 or more mutators active.",
    "tier": "silver"
  },
  {
    "slug": "daily_done",
    "name": "Daily Devotion",
    "description": "Clear a level of the Daily Challenge.",
    "tier": "bronze"
  },
  {
    "slug": "triple_stack",
    "name": "Triple Stack",
    "description": "Stack a single relic to level 3.",
    "tier": "bronze"
  },
  {
    "slug": "legendary_find",
    "name": "Legend Found",
    "description": "Pick a legendary relic.",
    "tier": "silver"
  },
  {
    "slug": "relic_collector",
    "name": "Relic Collector",
    "description": "Hold 8 different relics in one run.",
    "tier": "silver"
  },
  {
    "slug": "elite_hunter",
    "name": "Elite Hunter",
    "description": "Slay 25 elite foes (across all runs).",
    "tier": "silver"
  },
  {
    "slug": "slayer_1000",
    "name": "Thousand Slain",
    "description": "Defeat 1,000 foes (across all runs).",
    "tier": "silver"
  },
  {
    "slug": "combo_32",
    "name": "Maximum Combo",
    "description": "Reach the 32x combo multiplier.",
    "tier": "silver"
  },
  {
    "slug": "parry_master",
    "name": "Parry Master",
    "description": "Land 10 perfect blocks (across all runs).",
    "tier": "bronze"
  },
  {
    "slug": "mastery_5",
    "name": "Seasoned Champion",
    "description": "Reach mastery level 5 with any champion.",
    "tier": "silver"
  },
  {
    "slug": "mastery_all",
    "name": "Master of All",
    "description": "Reach mastery level 5 with the Warrior, Archer and Mage.",
    "tier": "gold"
  },
  {
    "slug": "duel_win",
    "name": "Duelist",
    "description": "Win a Duel against a rival.",
    "tier": "bronze"
  },
  {
    "slug": "ffa_win",
    "name": "Last One Standing",
    "description": "Win a Free-for-all against rivals.",
    "tier": "bronze"
  },
  {
    "slug": "teams_win",
    "name": "Better Together",
    "description": "Win a 2v2 Teams match against rivals.",
    "tier": "bronze"
  },
  {
    "slug": "brutal_duel",
    "name": "Brutal Victory",
    "description": "Win a Duel against a Brutal-level rival.",
    "tier": "gold"
  },
  {
    "slug": "first_online",
    "name": "Into the Wire",
    "description": "Play an Online Duel against another player.",
    "tier": "bronze"
  },
  {
    "slug": "online_win",
    "name": "Online Victor",
    "description": "Win an Online Duel.",
    "tier": "silver"
  },
  {
    "slug": "online_5",
    "name": "Arena Regular",
    "description": "Win 5 Online Duels.",
    "tier": "gold"
  },
  {
    "slug": "online_sweep",
    "name": "Clean Sweep",
    "description": "Win an Online Duel 3-0 without dropping a round.",
    "tier": "gold"
  }
];
