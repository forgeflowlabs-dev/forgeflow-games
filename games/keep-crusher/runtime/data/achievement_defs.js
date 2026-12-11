/**
 * Keep Crusher - portal achievements. games/keep-crusher/achievements.json is the SAME list (plus points + secret for the seeder);
 * runtime/sim/ach_rules.test.mjs fails if they differ. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_shot",
  "name": "First Volley",
  "description": "Fire your first shot from any launcher.",
  "tier": "bronze"
 },
 {
  "slug": "first_keystone",
  "name": "Keystone Cracker",
  "description": "Shatter a starred keystone.",
  "tier": "bronze"
 },
 {
  "slug": "first_victory",
  "name": "First Conquest",
  "description": "Win a siege.",
  "tier": "bronze"
 },
 {
  "slug": "payload_ability",
  "name": "Mid-Air Mischief",
  "description": "Trigger a payload's ability while the shot is airborne.",
  "tier": "bronze"
 },
 {
  "slug": "combo_3",
  "name": "Chain Reaction",
  "description": "Reach a x3 combo in one collapse.",
  "tier": "bronze"
 },
 {
  "slug": "combo_8",
  "name": "Rampage",
  "description": "Reach a x8 combo in one collapse.",
  "tier": "silver"
 },
 {
  "slug": "combo_12",
  "name": "Cataclysm",
  "description": "Reach a x12 combo in one collapse.",
  "tier": "gold"
 },
 {
  "slug": "three_star_op",
  "name": "Flawless Siege",
  "description": "Earn 3 stars on a campaign operation.",
  "tier": "silver"
 },
 {
  "slug": "stars_10",
  "name": "Rising Commander",
  "description": "Hold 10 campaign stars in total.",
  "tier": "bronze"
 },
 {
  "slug": "stars_25",
  "name": "Veteran Commander",
  "description": "Hold 25 campaign stars in total.",
  "tier": "silver"
 },
 {
  "slug": "stars_45",
  "name": "Grand Commander",
  "description": "Hold 45 campaign stars in total.",
  "tier": "gold"
 },
 {
  "slug": "stars_60",
  "name": "Perfect Conquest",
  "description": "Hold all 60 campaign stars - three stars on every operation.",
  "tier": "diamond"
 },
 {
  "slug": "region_greenwood",
  "name": "Greenwood Frontier cleared",
  "description": "Win every operation in Greenwood Frontier (ops 1-5).",
  "tier": "silver"
 },
 {
  "slug": "region_stormcoast",
  "name": "Stormcoast Harbor cleared",
  "description": "Win every operation in Stormcoast Harbor (ops 6-10).",
  "tier": "silver"
 },
 {
  "slug": "region_frostpeak",
  "name": "Frostpeak Citadel cleared",
  "description": "Win every operation in Frostpeak Citadel (ops 11-15).",
  "tier": "gold"
 },
 {
  "slug": "region_ironcrown",
  "name": "Ironcrown Caldera cleared",
  "description": "Win every operation in Ironcrown Caldera (ops 16-20).",
  "tier": "gold"
 },
 {
  "slug": "boss_vault",
  "name": "Vault Cracker",
  "description": "Shatter a Crown Vault Core.",
  "tier": "silver"
 },
 {
  "slug": "iron_king",
  "name": "Regicide",
  "description": "Defeat the Usurper Iron King.",
  "tier": "gold"
 },
 {
  "slug": "workshop_upgrade",
  "name": "Master Smith",
  "description": "Buy a Siege Workshop upgrade.",
  "tier": "bronze"
 },
 {
  "slug": "all_launchers",
  "name": "Full Arsenal",
  "description": "Fire a shot from every one of the 6 siege launchers.",
  "tier": "gold"
 },
 {
  "slug": "all_payloads",
  "name": "Every Ordnance",
  "description": "Fire every one of the 9 payload types.",
  "tier": "gold"
 },
 {
  "slug": "architect_build",
  "name": "Castle Architect",
  "description": "Lay siege to a castle you built yourself.",
  "tier": "bronze"
 },
 {
  "slug": "architect_share",
  "name": "Master Builder",
  "description": "Copy a Castle Architect share code to share your fortress.",
  "tier": "silver"
 }
];
