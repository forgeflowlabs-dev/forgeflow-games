/**
 * Pirate's Cove - portal achievements. games/pirates-cove/achievements.json is the SAME list (plus points + secret for the seeder);
 * runtime/sim/ach_rules.test.mjs fails if they differ. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_sink",
  "name": "First Prize",
  "description": "Sink your first ship.",
  "tier": "bronze"
 },
 {
  "slug": "first_landing",
  "name": "Landfall",
  "description": "Go ashore on an island.",
  "tier": "bronze"
 },
 {
  "slug": "first_pirate",
  "name": "Cutlass Work",
  "description": "Defeat a pirate ashore.",
  "tier": "bronze"
 },
 {
  "slug": "first_chest",
  "name": "Found Treasure",
  "description": "Open a treasure chest on an island.",
  "tier": "bronze"
 },
 {
  "slug": "first_upgrade",
  "name": "Shipwright",
  "description": "Buy a ship upgrade at Tortuga.",
  "tier": "bronze"
 },
 {
  "slug": "first_crew",
  "name": "Hands on Deck",
  "description": "Hire a crew member at Tortuga.",
  "tier": "bronze"
 },
 {
  "slug": "flintlock",
  "name": "Black Powder",
  "description": "Draw the flintlock ashore.",
  "tier": "bronze"
 },
 {
  "slug": "charged",
  "name": "Full Swing",
  "description": "Unleash a charged attack ashore.",
  "tier": "bronze"
 },
 {
  "slug": "level_3",
  "name": "Seasoned Sailor",
  "description": "Reach ship level 3.",
  "tier": "bronze"
 },
 {
  "slug": "ram_sink",
  "name": "Ramming Speed",
  "description": "Sink a ship by ramming it.",
  "tier": "silver"
 },
 {
  "slug": "sink_10",
  "name": "Scourge of the Shallows",
  "description": "Sink 10 ships.",
  "tier": "silver"
 },
 {
  "slug": "level_5",
  "name": "Veteran Captain",
  "description": "Reach ship level 5.",
  "tier": "silver"
 },
 {
  "slug": "isle_3",
  "name": "Island Hopper",
  "description": "Plunder 3 islands: defeat every pirate and open every chest.",
  "tier": "silver"
 },
 {
  "slug": "map_dug",
  "name": "Dead Man's Hoard",
  "description": "Dig up a buried hoard with a treasure map.",
  "tier": "silver"
 },
 {
  "slug": "squall",
  "name": "Stormbound",
  "description": "Sink a ship during a squall.",
  "tier": "silver"
 },
 {
  "slug": "gold_1000",
  "name": "Pieces of Eight",
  "description": "Hold 1,000 gold at once.",
  "tier": "silver"
 },
 {
  "slug": "sunk",
  "name": "Davy Jones' Locker",
  "description": "Have your ship sunk, then sail again.",
  "tier": "silver"
 },
 {
  "slug": "sink_50",
  "name": "Terror of the Seas",
  "description": "Sink 50 ships.",
  "tier": "gold"
 },
 {
  "slug": "level_8",
  "name": "Flagship",
  "description": "Reach ship level 8 and earn the flagship.",
  "tier": "gold"
 },
 {
  "slug": "hard_sink",
  "name": "Into the Red",
  "description": "Sink a Hard (red) ship.",
  "tier": "gold"
 },
 {
  "slug": "captain",
  "name": "Dread Captain Down",
  "description": "Slay a Dread Captain ashore at night.",
  "tier": "gold"
 },
 {
  "slug": "isle_10",
  "name": "Scourge of the Isles",
  "description": "Plunder 10 islands.",
  "tier": "gold"
 },
 {
  "slug": "arena_win",
  "name": "Cove Champion",
  "description": "Win a Cove Arena match.",
  "tier": "gold"
 },
 {
  "slug": "rammed_boss",
  "name": "Rammed to Glory",
  "description": "Send the Dreadmaw to the bottom by ramming it.",
  "tier": "gold"
 },
 {
  "slug": "dreadmaw",
  "name": "Dreadmaw Down",
  "description": "Sink the Dreadmaw.",
  "tier": "diamond"
 },
 {
  "slug": "isle_all",
  "name": "Master of the Sea",
  "description": "Plunder every island on the map.",
  "tier": "diamond"
 }
];
