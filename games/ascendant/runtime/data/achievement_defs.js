/**
 * Ascendant - portal achievements. games/ascendant/achievements.json is the SAME list (plus points + secret for the seeder);
 * runtime/data/ach_rules.test.mjs fails if they differ. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_clear",
  "name": "First Ascent",
  "description": "Clear any stage.",
  "tier": "bronze"
 },
 {
  "slug": "first_orb",
  "name": "Spark Collector",
  "description": "Collect your first orb.",
  "tier": "bronze"
 },
 {
  "slug": "first_death",
  "name": "Gravity Wins",
  "description": "Respawn after your first death.",
  "tier": "bronze"
 },
 {
  "slug": "clears_5",
  "name": "Getting Warm",
  "description": "Clear five different stages.",
  "tier": "bronze"
 },
 {
  "slug": "deaths_50",
  "name": "Learn the Hard Way",
  "description": "Die 50 times in total.",
  "tier": "bronze"
 },
 {
  "slug": "world_neon",
  "name": "Dojo Graduate",
  "description": "Clear all three Neon Dojo stages.",
  "tier": "bronze"
 },
 {
  "slug": "floor_is_lava",
  "name": "Floor Is Lava",
  "description": "Die in lava.",
  "tier": "bronze"
 },
 {
  "slug": "stubborn",
  "name": "Stubborn",
  "description": "Die 25 times in a single stage.",
  "tier": "bronze"
 },
 {
  "slug": "world_foundry",
  "name": "Forged in Fire",
  "description": "Clear all three Lava Foundry stages.",
  "tier": "silver"
 },
 {
  "slug": "world_spire",
  "name": "Cold Climber",
  "description": "Clear all three Frozen Spire stages.",
  "tier": "silver"
 },
 {
  "slug": "world_temple",
  "name": "Temple Runner",
  "description": "Clear all three Sky Temple stages.",
  "tier": "silver"
 },
 {
  "slug": "clean_clear",
  "name": "Clean Run",
  "description": "Clear a stage without dying.",
  "tier": "silver"
 },
 {
  "slug": "under_par",
  "name": "Beat the Clock",
  "description": "Clear a stage at or under its par time.",
  "tier": "silver"
 },
 {
  "slug": "full_orbs_stage",
  "name": "Full Set",
  "description": "Collect every orb in one stage.",
  "tier": "silver"
 },
 {
  "slug": "orbs_40",
  "name": "Orb Hoarder",
  "description": "Collect 40 orbs in total.",
  "tier": "silver"
 },
 {
  "slug": "every_way",
  "name": "Many Ways to Fall",
  "description": "Die to lava, a void fall, spikes, lasers, crushers and saws.",
  "tier": "silver"
 },
 {
  "slug": "world_rainbow",
  "name": "Crowned in Light",
  "description": "Clear all three Prism Crown stages.",
  "tier": "gold"
 },
 {
  "slug": "clean_world",
  "name": "Untouchable",
  "description": "Clear all three stages of one world without dying in any of them.",
  "tier": "gold"
 },
 {
  "slug": "par_5",
  "name": "Pace Setter",
  "description": "Beat par time on five different stages.",
  "tier": "gold"
 },
 {
  "slug": "full_orbs_5",
  "name": "Treasure Seeker",
  "description": "Collect every orb in five different stages.",
  "tier": "gold"
 },
 {
  "slug": "clean_5",
  "name": "Flawless Five",
  "description": "Clear five different stages without dying.",
  "tier": "gold"
 },
 {
  "slug": "all_orbs",
  "name": "Every Last Orb",
  "description": "Collect every orb in all fifteen stages.",
  "tier": "diamond"
 },
 {
  "slug": "all_par",
  "name": "Master of the Clock",
  "description": "Beat par time on all fifteen stages.",
  "tier": "diamond"
 }
];
