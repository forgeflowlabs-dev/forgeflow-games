/**
 * Crater Kings - portal achievements. games/crater-kings/achievements.json is the SAME list (plus points + secret for the seeder);
 * runtime/sim/ach_rules.test.mjs fails if they differ. Tier -> XP: 5 / 15 / 30 / 60 (bronze/silver/gold/diamond).
 */
export const ACH_DEFS = [
 {
  "slug": "first_shot",
  "name": "First Salvo",
  "description": "Fire a shell in a match.",
  "tier": "bronze"
 },
 {
  "slug": "first_hit",
  "name": "Bullseye",
  "description": "Land a direct hit on an opponent.",
  "tier": "bronze"
 },
 {
  "slug": "first_kill",
  "name": "Hull Breaker",
  "description": "Destroy an opponent's tank.",
  "tier": "bronze"
 },
 {
  "slug": "first_win",
  "name": "Victory Lap",
  "description": "Win a match.",
  "tier": "bronze"
 },
 {
  "slug": "tutorial",
  "name": "Proving Grounds Grad",
  "description": "Finish the Proving Grounds tutorial.",
  "tier": "bronze"
 },
 {
  "slug": "crate_grab",
  "name": "Supply Run",
  "description": "Pick up a supply crate, by driving over it or blasting it.",
  "tier": "bronze"
 },
 {
  "slug": "first_upgrade",
  "name": "Armory Regular",
  "description": "Buy an upgrade level for your tank in the Armory.",
  "tier": "bronze"
 },
 {
  "slug": "self_hit",
  "name": "Own Goal",
  "description": "Take damage from your own shell.",
  "tier": "bronze"
 },
 {
  "slug": "rear_crit",
  "name": "Back Door",
  "description": "Land a rear-armor critical hit on an opponent.",
  "tier": "silver"
 },
 {
  "slug": "sniper",
  "name": "Long Shot",
  "description": "Land a direct hit on an opponent from 85 m or farther.",
  "tier": "silver"
 },
 {
  "slug": "pit_trap",
  "name": "Pit Trap",
  "description": "Make an opponent take fall damage by blasting the ground out from under them or knocking them off a ledge.",
  "tier": "silver"
 },
 {
  "slug": "depot_boom",
  "name": "Depot Blast",
  "description": "Detonate a fuel depot with your shell.",
  "tier": "silver"
 },
 {
  "slug": "ffa_win",
  "name": "Last Warlord Standing",
  "description": "Win a Free-For-All match.",
  "tier": "silver"
 },
 {
  "slug": "online_win",
  "name": "Online Warlord",
  "description": "Win an online match against other players.",
  "tier": "silver"
 },
 {
  "slug": "rust_out",
  "name": "Rust Bucket",
  "description": "Have your own tank rusted out in the oasis water.",
  "tier": "silver"
 },
 {
  "slug": "last_gasp",
  "name": "Last Gasp",
  "description": "Hit an opponent with a shell after your own tank has been destroyed.",
  "tier": "silver"
 },
 {
  "slug": "win_hard",
  "name": "Hard Target",
  "description": "Win a Solo match on Hard difficulty.",
  "tier": "gold"
 },
 {
  "slug": "three_star",
  "name": "Under Par",
  "description": "Earn 3 stars on a campaign operation.",
  "tier": "gold"
 },
 {
  "slug": "flawless",
  "name": "Untouched",
  "description": "Win a match and finish with your hull at full health.",
  "tier": "gold"
 },
 {
  "slug": "multi_kill",
  "name": "Double Kill",
  "description": "Destroy two opponents in a single volley.",
  "tier": "gold"
 },
 {
  "slug": "all_weapons",
  "name": "Full Arsenal",
  "description": "Fire all five shells: Standard, Cluster, Bunker Buster, Napalm and Railgun.",
  "tier": "gold"
 },
 {
  "slug": "magma_kill",
  "name": "Volcanic Knockout",
  "description": "Knock an opponent into the magma of Basalt Caldera and destroy them.",
  "tier": "gold"
 },
 {
  "slug": "wins_25",
  "name": "Veteran of the Rift",
  "description": "Win 25 Solo, Campaign or Contract matches.",
  "tier": "gold"
 },
 {
  "slug": "crater_king",
  "name": "Crater King",
  "description": "Clear all six campaign operations.",
  "tier": "diamond"
 },
 {
  "slug": "full_armory",
  "name": "Fully Armed",
  "description": "Take all four Armory upgrade tracks to level 5.",
  "tier": "diamond"
 }
];
