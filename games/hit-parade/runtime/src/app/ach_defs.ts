// HIT PARADE - portal achievements. games/hit-parade/achievements.json is the SAME list (plus points + secret for the seeder);
// _harness/probe_achievements.ts fails if they differ. Tier -> XP: bronze 5 / silver 15 / gold 30 / diamond 60.
// Slugs are filed by app/ach_rules.ts through ui/ffg_achievements.js (per signed-in player, local-only as a guest).

export interface AchDefRow { slug: string; name: string; description: string; tier: 'bronze' | 'silver' | 'gold' | 'diamond'; secret?: boolean }

export const ACH_ROWS: readonly AchDefRow[] = [
  // bronze: first times
  { slug: 'first_hit', name: 'Opening Punch', description: 'Land a hit in any bout or in Training.', tier: 'bronze' },
  { slug: 'first_block', name: 'Hold the Line', description: 'Block an attack by holding back.', tier: 'bronze' },
  { slug: 'first_win', name: 'Opening Night', description: 'Win a bout against an opponent in Versus, The Season or Online.', tier: 'bronze' },
  { slug: 'first_throw', name: 'Grab Bag', description: 'Land a throw.', tier: 'bronze' },
  { slug: 'first_splat', name: 'Wall Flower', description: 'Slam an opponent into the wall of the ring.', tier: 'bronze' },
  { slug: 'first_super', name: 'Showstopper', description: 'Fire off a super move.', tier: 'bronze' },
  { slug: 'training_10', name: 'Rehearsal Room', description: 'Land 10 hits in Training.', tier: 'bronze' },
  { slug: 'time_out', name: 'Going to the Cards', description: 'Win a round on the clock when time runs out.', tier: 'bronze', secret: true },
  // silver: skill and variety
  { slug: 'combo_5', name: 'Five Alive', description: 'Land a 5-hit combo.', tier: 'silver' },
  { slug: 'perfect_parry', name: 'Frame Perfect', description: 'Land a perfect parry.', tier: 'silver' },
  { slug: 'back_hit', name: 'Behind You', description: 'Hit an opponent from behind.', tier: 'silver' },
  { slug: 'perfect_round', name: 'Spotless Round', description: 'Win a round without taking any damage.', tier: 'silver' },
  { slug: 'pilot_clear', name: 'Pilot Episode', description: 'Clear the Pilot run of The Season.', tier: 'silver' },
  { slug: 'online_win', name: 'Live Broadcast', description: 'Win an online bout.', tier: 'silver' },
  { slug: 'heckler_5', name: 'Catch of the Day', description: 'Parry 5 thrown objects in one Heckler Toss round.', tier: 'silver' },
  { slug: 'goons_8', name: 'Crowd Control', description: 'Knock out 8 studio goons in one Brawl Break round.', tier: 'silver' },
  { slug: 'showboat', name: 'Showboat', description: 'Win a bout after taunting at least 5 times in it.', tier: 'silver', secret: true },
  // gold: real skill / progress
  { slug: 'combo_8', name: 'Ratings Spike', description: 'Land an 8-hit combo.', tier: 'gold' },
  { slug: 'season_clear', name: 'Series Finale', description: 'Clear the Full Season and beat the host.', tier: 'gold' },
  { slug: 'beat_freak', name: 'Freak Show', description: 'Defeat THE FREAK, the mini boss of The Season.', tier: 'gold' },
  { slug: 'perfect_bout', name: 'Clean Sweep', description: 'Win a Season or online bout while taking no damage in any round.', tier: 'gold' },
  { slug: 'wins_50', name: 'Fan Favorite', description: 'Win 50 bouts.', tier: 'gold' },
  { slug: 'full_roster', name: 'Whole Cast', description: 'Win a bout with each of the 10 contestants.', tier: 'gold' },
  { slug: 'host_suit', name: "The Host's Suit", description: 'Win a bout as RICKY MARQUEE.', tier: 'gold', secret: true },
  // diamond: mastery
  { slug: 'hard_season', name: 'Syndicated', description: 'Clear the Full Season on Hard difficulty.', tier: 'diamond' },
  { slug: 'all_seasons', name: 'Hall of Fame', description: 'Clear the Full Season with all 10 contestants.', tier: 'diamond' },
];

export const ACH_DEFS = ACH_ROWS.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }));
