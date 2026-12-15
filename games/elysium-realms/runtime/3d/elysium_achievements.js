/**
 * FFG runtime — 3d/elysium_achievements.js  (ES module)
 * The Elysium Realms achievement list. games/elysium-realms/achievements.json is the SAME list (the portal seeder reads that file);
 * sim/elysium_achievements.test.cjs fails if the two ever differ, and if a slug here is never awarded by the game code.
 * Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
 */
export const ACH_DEFS = [
  {"slug": "first_realm_woven", "name": "First Realm Woven", "description": "Lay your very first land tile into the realm.", "tier": "bronze"},
  {"slug": "guardians_watch", "name": "Guardian's Watch", "description": "Drop your first Guardian to claim a road, city, or temple.", "tier": "bronze"},
  {"slug": "roadwarden", "name": "Roadwarden", "description": "Complete and score a road you hold with a Guardian.", "tier": "bronze"},
  {"slug": "realm_complete", "name": "Realm Complete", "description": "Play an Elysium Realms game through to the final score against the computer.", "tier": "bronze"},
  {"slug": "temple_keeper", "name": "Temple Keeper", "description": "Complete a celestial temple you claimed — all eight neighbors placed.", "tier": "silver"},
  {"slug": "elemental_harmony", "name": "Elemental Harmony", "description": "Score a feature whose tiles all share one element, earning Realm Affinity Harmony.", "tier": "silver"},
  {"slug": "farmer_pays", "name": "The Farmer Pays", "description": "Score 9 or more points from a single field at the end of a game.", "tier": "silver"},
  {"slug": "sentinel_rises", "name": "Sentinel Rises", "description": "Raise one of your Guardians to the Sentinel rank.", "tier": "silver"},
  {"slug": "wanderer_friend", "name": "Friend of Wanderers", "description": "Make a choice with a Wanderer tile: the Pilgrim, the Cartographer or the Warden.", "tier": "silver"},
  {"slug": "grand_metropolis", "name": "Grand Metropolis", "description": "Complete a city of five or more tiles that you own.", "tier": "gold"},
  {"slug": "realm_sovereign", "name": "Realm Sovereign", "description": "Win a match — finish the realm with the top Harmony score.", "tier": "gold"},
  {"slug": "luminous_legend", "name": "Luminous Legend", "description": "Win a full five-player table with a final Harmony score of 60 or more.", "tier": "gold"},
  {"slug": "harmony_trio", "name": "Harmony Trio", "description": "Score 3 Awakenings in a single game.", "tier": "gold"},
  {"slug": "ascendant", "name": "Ascendant", "description": "Raise one of your Guardians to the Ascendant rank.", "tier": "gold"},
  {"slug": "fierce_win", "name": "Against the Fierce", "description": "Win a game against a Fierce computer opponent.", "tier": "gold"},
  {"slug": "realm_unbowed", "name": "Realm Unbowed", "description": "Win against 2 or more Fierce computer opponents without using Hint or Undo.", "tier": "diamond"}
];
