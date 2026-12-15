/**
 * Cosmic Coils - portal achievements. games/cosmic-coils/achievements.json is the SAME list (plus points + secret for the seeder);
 * runtime/sim/ach_rules.test.mjs fails if they differ. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_gem",
  "name": "First Bite",
  "description": "Eat your first gem.",
  "tier": "bronze"
 },
 {
  "slug": "first_boost",
  "name": "Afterburner",
  "description": "Boost for the first time.",
  "tier": "bronze"
 },
 {
  "slug": "first_coil",
  "name": "Tangled Up",
  "description": "Make another serpent crash into your coils.",
  "tier": "bronze"
 },
 {
  "slug": "rare_gem",
  "name": "Rare Find",
  "description": "Eat a rare gem.",
  "tier": "bronze"
 },
 {
  "slug": "essence",
  "name": "Last Meal",
  "description": "Eat the essence a fallen serpent leaves behind.",
  "tier": "bronze"
 },
 {
  "slug": "length_100",
  "name": "Growing Up",
  "description": "Reach a length of 100.",
  "tier": "bronze"
 },
 {
  "slug": "online_join",
  "name": "Out in the Open",
  "description": "Join an online match.",
  "tier": "bronze"
 },
 {
  "slug": "rounds_10",
  "name": "Regular",
  "description": "Start 10 rounds.",
  "tier": "bronze"
 },
 {
  "slug": "storm",
  "name": "Stormproof",
  "description": "Stay alive for 15 seconds of severe weather in one life.",
  "tier": "silver"
 },
 {
  "slug": "length_300",
  "name": "Titan Rising",
  "description": "Reach a length of 300.",
  "tier": "silver"
 },
 {
  "slug": "kills_3",
  "name": "Triple Trap",
  "description": "Make 3 serpents crash into you in one life.",
  "tier": "silver"
 },
 {
  "slug": "chain_12",
  "name": "Gem Chain",
  "description": "Eat 12 gems in a row, no more than 2 seconds apart.",
  "tier": "silver"
 },
 {
  "slug": "biomes_all",
  "name": "Planet Hopper",
  "description": "Play a round in each of the five biomes.",
  "tier": "silver"
 },
 {
  "slug": "survive_5min",
  "name": "Long Haul",
  "description": "Stay alive for 5 minutes in one life.",
  "tier": "silver"
 },
 {
  "slug": "ghost",
  "name": "Boo!",
  "description": "Reach a length of 100 wearing the Ghost skin.",
  "tier": "silver"
 },
 {
  "slug": "pacifist",
  "name": "Slow and Steady",
  "description": "Reach a length of 200 without ever boosting.",
  "tier": "silver"
 },
 {
  "slug": "length_600",
  "name": "Colossus",
  "description": "Reach a length of 600.",
  "tier": "gold"
 },
 {
  "slug": "online_kill",
  "name": "Real Rival",
  "description": "Make another player's serpent crash in an online match.",
  "tier": "gold"
 },
 {
  "slug": "top_dog",
  "name": "Planet Ruler",
  "description": "Hold the longest-serpent spot for 20 seconds at length 150 or more.",
  "tier": "gold"
 },
 {
  "slug": "kills_25",
  "name": "Apex Predator",
  "description": "Make 25 serpents crash into you in total.",
  "tier": "gold"
 },
 {
  "slug": "weather_all",
  "name": "Weather Watcher",
  "description": "Play through all ten kinds of weather.",
  "tier": "gold"
 },
 {
  "slug": "rounds_50",
  "name": "Veteran",
  "description": "Start 50 rounds.",
  "tier": "gold"
 },
 {
  "slug": "length_1200",
  "name": "World Eater",
  "description": "Reach a length of 1,200.",
  "tier": "diamond"
 },
 {
  "slug": "crown",
  "name": "Crown of Five Skies",
  "description": "Hold the longest-serpent spot on every biome.",
  "tier": "diamond"
 }
];
