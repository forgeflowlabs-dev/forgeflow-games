// Colosseum — weapon and armour data.
//
// Data-driven so balance is one table, not scattered constants, and so the
// armoury UI, the AI's range logic and the combat resolver all read the same
// numbers. Every field is in real units: metres, seconds, kilograms.
//
// THE CENTRAL TRADE-OFF the brief asks for is mobility vs protection, and it is
// expressed here as `weight`. Weight is not flavour text: it feeds directly
// into move speed, stamina drain and recovery in combat.js, so buying the
// heaviest armour in the shop makes you measurably slower in a way the player
// feels within one bout.

/** Attack direction. Blocks only stop what they cover. */
export const DIR = { HIGH: "high", LEFT: "left", RIGHT: "right", THRUST: "thrust" };

/**
 * Weapon classes. Reach and windup are the two numbers that decide how a
 * matchup feels: a trident out-ranges a gladius by 1.3 m, so the retiarius
 * wins the spacing game unless the murmillo closes.
 *
 * TIMING IS ANCHORED TO MEASURED HUMAN MOTION, not invented. The old table ran
 * full swing cycles of 0.41-0.86 s — seven blows in three seconds, which is
 * exactly the "rapid flailing" a real fight never shows. Re-derived 2026-07-27
 * from the sourced analogues (no direct measurement of these weapons exists;
 * ordering and ratios are evidence, absolutes tuned to a 1.5-2.5 s cycle band):
 *   - boxing jab delivery 405 +/- 150 ms; hooks 586-657 ms (arcs beat lines)
 *   - fencing lunge movement time 568 +/- 39 ms
 *   - kendo men strike (8th-dan, VICON 250 Hz) 759 +/- 73 ms onset-to-impact
 *   - instrumented two-hand spear thrust: 4.65 m/s mean impact velocity
 *   - competition axe chop: ~15% of the cycle is the downswing, ~85% recovery
 *   - real inter-attack interval in striking sports: one committed attack per
 *     ~2.9-3.4 s (elite boxing punch rate; Muay Thai high-intensity phasing)
 * Windup+active for each weapon sits on its analogue's measured delivery time;
 * recovery carries the cycle's majority share, as in every measured swing.
 */
export const WEAPONS = {
  gladius: {
    id: "gladius", name: "Gladius", kind: "sword", hands: 1,
    reach: 1.35, damage: 26, weight: 1.2,
    // Fencing-lunge class: windup+active 0.57 s ~= the measured 0.568 s lunge.
    windup: 0.39, active: 0.12, recover: 1.01,   // 1.52 s cycle — windup trimmed 2026-07-28 (player feedback: click-to-contact felt laggy with release-based charge input); delivery 0.51 s stays in the fencing-lunge band, recovery absorbs the difference
    stamina: 12, poise: 14,
    dirs: [DIR.HIGH, DIR.LEFT, DIR.RIGHT, DIR.THRUST],
    // Thrusts beat armour; cuts are better against unarmoured flesh.
    armourPierce: { [DIR.THRUST]: 0.55, [DIR.HIGH]: 0.2, [DIR.LEFT]: 0.2, [DIR.RIGHT]: 0.2 },
    price: 0, tier: 0,
    desc: "The legionary short sword. Fast, forgiving, murderous in close.",
  },
  rudis: {
    id: "rudis", name: "Rudis", kind: "sword", hands: 1,
    // The wooden practice sword. Same shape and timing as a gladius so the
    // tutorial teaches the real weapon's rhythm, but blunt: it bruises rather
    // than opens, and it will not defeat armour.
    reach: 1.30, damage: 13, weight: 1.1,
    // Identical rhythm to the gladius — the rudis exists to train it.
    windup: 0.39, active: 0.12, recover: 1.01,
    // stamina 12 (was 10): duel rules T9, a rudis masher swinging at the air
    // was spent only at 15.3 s (the whiff's extra recovery slows his rate).
    stamina: 12, poise: 12,
    dirs: [DIR.HIGH, DIR.LEFT, DIR.RIGHT, DIR.THRUST],
    // No pierce worth the name — a stick does not find a gap in a manica.
    armourPierce: { [DIR.THRUST]: 0.10, [DIR.HIGH]: 0.05, [DIR.LEFT]: 0.05, [DIR.RIGHT]: 0.05 },
    price: 0, tier: 0, issued: true,
    desc: "A blunt oak sword, the weight of a gladius. What the ludus trains with, and what the summa rudis carries.",
  },
  spatha: {
    id: "spatha", name: "Spatha", kind: "sword", hands: 1,
    reach: 1.62, damage: 32, weight: 1.8,
    // Kendo men-strike class: windup+active 0.80 s vs measured 0.759 +/- 0.073.
    windup: 0.62, active: 0.18, recover: 1.10,   // 1.90 s cycle
    stamina: 16, poise: 18,
    dirs: [DIR.HIGH, DIR.LEFT, DIR.RIGHT, DIR.THRUST],
    armourPierce: { [DIR.THRUST]: 0.45, [DIR.HIGH]: 0.25, [DIR.LEFT]: 0.25, [DIR.RIGHT]: 0.25 },
    // CLEAVE. A long blade swung in a wide arc takes everyone standing in it.
    //
    // `arc` is the half-angle of the swing cone in radians; the default is
    // 0.62 (a 71-degree cone). At 1.15 the spatha sweeps 132 degrees, so a
    // side cut genuinely catches two men who have closed on you at once, and
    // `cleaveFalloff` means the second and third take less than the first —
    // a blade slows as it passes through.
    //
    // This is the weapon answer to being outnumbered. The measured problem
    // with N-vs-1 was never scheduling or positioning, it was OUTPUT: the
    // player deals enough for one opponent and half of what two require. A
    // cleaving weapon is how a fighter converts being surrounded from a death
    // sentence into an opportunity — which is exactly what the arena's
    // reputation is built on.
    arc: 1.15,
    cleave: 3,
    cleaveFalloff: 0.62,
    price: 320, tier: 1,
    desc: "A cavalry longsword. More reach than a gladius, and a swing wide enough to take two men at once.",
  },
  sica: {
    id: "sica", name: "Sica", kind: "curved", hands: 1,
    reach: 1.18, damage: 23, weight: 0.9,
    // Hook-punch class: short-radius arc, windup+active 0.60 s vs 0.586 measured.
    windup: 0.37, active: 0.18, recover: 1.00,   // 1.55 s cycle
    // stamina 11 (was 9), W04 finishing pass: the price of a blow scales with
    // this number, and at 9 a sica masher who landed every blow took 15.4 s
    // to run out of breath against the 12 s the stamina economy promises
    // (COMBAT_DIRECTION 4.6, W04 acceptance). At 11 it is 11.8 s. The blade
    // is still the cheapest one-handed weapon to swing after the rudis.
    stamina: 12, poise: 10,   // 12 (was 11): duel rules T9, air-mashing 12.8 s
    dirs: [DIR.HIGH, DIR.LEFT, DIR.RIGHT],
    // The thraex's curved blade is made to reach AROUND a shield.
    shieldBypass: 0.35,
    armourPierce: { [DIR.HIGH]: 0.15, [DIR.LEFT]: 0.15, [DIR.RIGHT]: 0.15 },
    price: 260, tier: 1,
    desc: "The Thracian curve. Hooks past a shield rim to open the arm behind it.",
  },
  trident: {
    id: "trident", name: "Fuscina", kind: "polearm", hands: 2,
    reach: 2.65, damage: 30, weight: 2.4,
    // Spear-thrust class (4.65 m/s measured) + the heaviest head in the set.
    windup: 0.72, active: 0.26, recover: 1.27,   // 2.25 s cycle
    stamina: 15, poise: 22,
    dirs: [DIR.THRUST, DIR.HIGH, DIR.LEFT, DIR.RIGHT],
    armourPierce: { [DIR.THRUST]: 0.6, [DIR.HIGH]: 0.2, [DIR.LEFT]: 0.2, [DIR.RIGHT]: 0.2 },
    // SHIP PASS (S2): THE TRIDENT IS A SHORT FORK, NOT A LONG SPEAR. No "half damage inside the haft"
    // (the netman fights at any range with it), and its blows are priced like a sword's (a thrust 16,
    // not 23 of his 97: two pokes and a step emptied him)
    fork: true,
    price: 380, tier: 2,
    desc: "The netman's trident. Enormous reach; helpless once you are inside it.",
  },
  hasta: {
    id: "hasta", name: "Hasta", kind: "polearm", hands: 2,
    reach: 2.35, damage: 27, weight: 2.0,
    // Spear-thrust class: the point covers ~1 m at the measured 4.65 m/s.
    windup: 0.58, active: 0.22, recover: 1.15,   // 1.95 s cycle
    stamina: 13, poise: 19,
    dirs: [DIR.THRUST, DIR.HIGH],
    armourPierce: { [DIR.THRUST]: 0.65, [DIR.HIGH]: 0.15 },
    price: 300, tier: 2,
    desc: "A spear. One purpose, executed better than anything else can.",
  },
  contus: {
    id: "contus", name: "Contus", kind: "lance", hands: 1,
    // The cavalry lance, couched for the tilt. Joust-only: issued with the
    // mount, never shopped, and the joust sim owns its numbers (reach and
    // timing live in sim/joust.js) — this entry exists so the HUD, armoury
    // and loadout code can resolve the id like any other weapon.
    reach: 3.2, damage: 34, weight: 2.8,
    windup: 0.6, active: 0.2, recover: 1.3,
    stamina: 14, poise: 24,
    dirs: [DIR.THRUST],
    armourPierce: { [DIR.THRUST]: 0.5 },
    price: 0, tier: 0, issued: true,
    desc: "A horseman's lance. Useless on foot; decisive at the gallop.",
  },
  dimachaerus: {
    id: "dimachaerus", name: "Paired Blades", kind: "dual", hands: 2,
    reach: 1.25, damage: 17, weight: 1.6,
    // Lightest blades in the set; comboBonus cuts recovery on follow-ups, so
    // the in-burst rhythm is the fast edge of the band by design.
    windup: 0.36, active: 0.12, recover: 0.82,   // 1.30 s cycle
    stamina: 10, poise: 8,    // 10 (was 8): duel rules T9, a four-blow chain at the air took 14.4 s to spend
    dirs: [DIR.HIGH, DIR.LEFT, DIR.RIGHT, DIR.THRUST],
    // Two blades means a follow-up lands inside the enemy's recovery window.
    comboBonus: 0.45,
    armourPierce: { [DIR.THRUST]: 0.3, [DIR.HIGH]: 0.1, [DIR.LEFT]: 0.1, [DIR.RIGHT]: 0.1 },
    price: 540, tier: 3,
    desc: "Two swords, no shield. Relentless, and nothing between you and a mistake.",
  },
};

/**
 * Shields. `coverage` lists the directions the shield can actually stop —
 * a buckler cannot cover a high cut the way a scutum can.
 */
export const SHIELDS = {
  none: {
    id: "none", name: "No Shield", weight: 0, block: 0, stability: 0,
    coverage: [], integrity: 0, price: 0, tier: 0,
    desc: "Nothing on your arm. Faster, and every mistake is fatal.",
  },
  parmula: {
    id: "parmula", name: "Parmula", weight: 2.2, block: 0.55, stability: 0.5,
    coverage: [DIR.HIGH, DIR.LEFT, DIR.RIGHT], integrity: 55,
    price: 180, tier: 1,
    desc: "The thraex's small round shield. Light, quick, unforgiving of a late block.",
  },
  scutum: {
    id: "scutum", name: "Scutum", weight: 5.5, block: 0.82, stability: 1.0,
    coverage: [DIR.HIGH, DIR.LEFT, DIR.RIGHT, DIR.THRUST], integrity: 120,
    price: 420, tier: 1,
    desc: "The great curved body shield. A wall you carry, and it weighs like one.",
  },
};

/**
 * Armour. `coverage` is a per-zone damage multiplier — this is what makes
 * WEAK POINTS real: a murmillo in a full galea takes almost nothing to the head
 * but the same as anyone to the legs, which are bare by design.
 */
export const ARMOUR = {
  subligaculum: {
    id: "subligaculum", name: "Subligaculum", weight: 0.4, price: 0, tier: 0,
    zones: { head: 1.0, torso: 1.0, arms: 1.0, legs: 1.0 },
    desc: "A loincloth. The crowd can see everything, including the wounds.",
  },
  manica: {
    id: "manica", name: "Manica", weight: 2.1, price: 150, tier: 1,
    zones: { head: 1.0, torso: 1.0, arms: 0.42, legs: 1.0 },
    desc: "Segmented sleeve for the sword arm. The arm you keep extending.",
  },
  ocreae: {
    id: "ocreae", name: "Ocreae", weight: 3.0, price: 190, tier: 1,
    zones: { head: 1.0, torso: 1.0, arms: 1.0, legs: 0.40 },
    desc: "Bronze greaves. Beast fights are won and lost at shin height.",
  },
  galea: {
    id: "galea", name: "Galea", weight: 4.2, price: 340, tier: 2,
    zones: { head: 0.22, torso: 1.0, arms: 1.0, legs: 1.0 },
    // A closed helm is a coffin for your peripheral vision.
    visionPenalty: 0.25,
    desc: "The great crested helm. Near-blind, and nearly invulnerable above the neck.",
  },
  lorica: {
    id: "lorica", name: "Lorica Squamata", weight: 7.5, price: 620, tier: 3,
    zones: { head: 1.0, torso: 0.38, arms: 0.85, legs: 1.0 },
    desc: "Scale over the body. Turns a killing thrust into a bruise, and you into a slow target.",
  },
};

/**
 * The classical armaturae — the matched fighting styles the games were built
 * around. Each is a loadout plus an AI personality.
 */
export const ARMATURAE = {
  murmillo: {
    id: "murmillo", name: "Murmillo",
    weapon: "gladius", shield: "scutum", armour: ["galea", "manica", "ocreae"],
    hp: 115, style: "pressure",
    desc: "Heavy shield, short sword. Walks you down behind a wall of wood.",
  },
  thraex: {
    id: "thraex", name: "Thraex",
    weapon: "sica", shield: "parmula", armour: ["galea", "manica", "ocreae"],
    hp: 100, style: "flanker",
    desc: "Small shield, curved blade. Works the angles and cuts around your guard.",
  },
  retiarius: {
    id: "retiarius", name: "Retiarius",
    weapon: "trident", shield: "none", armour: ["manica"],
    hp: 88, style: "spacer",
    // SHIP PASS (S2): the unarmoured netman gives ground at walking speed or better (guard stance,
    // m/s backwards, before load; FOOTWORK.back is 1.5): he loses no footrace to a man walking in
    footBack: 1.85,
    desc: "Net and trident, almost no armour. Wins at range, dies up close.",
  },
  secutor: {
    id: "secutor", name: "Secutor",
    weapon: "gladius", shield: "scutum", armour: ["galea", "manica", "ocreae", "lorica"],
    hp: 130, style: "pressure",
    desc: "The retiarius-hunter: smooth helm, nothing for a net to catch. Slow and inevitable.",
  },
  hoplomachus: {
    id: "hoplomachus", name: "Hoplomachus",
    weapon: "hasta", shield: "parmula", armour: ["galea", "manica", "ocreae"],
    hp: 105, style: "spacer",
    desc: "Spear and small shield. Keeps you exactly one step too far away.",
  },
  dimachaerus: {
    id: "dimachaerus", name: "Dimachaerus",
    weapon: "dimachaerus", shield: "none", armour: ["manica", "ocreae"],
    hp: 100, style: "aggressor",   // finish lane (2026-12-07): was 92 - a gladius light to his bare head (x1.4) took 22% of him, two clean blows 35.3% in 3 s (probe_combat's last failure)
    desc: "Two blades and no guard. Overwhelms, or is overwhelmed.",
  },
  paegniarius: {
    id: "paegniarius", name: "Paegniarius",
    // The midday clown-fighter: blunt stick, no shield, no armour, nobody dies.
    // He exists so the FIRST bout is a fair duel. It used to field a full
    // murmillo — scutum at 120 integrity plus galea, manica and ocreae —
    // against a player who starts with a gladius, no shield and no armour at
    // all. A same-skill player won 30% of the time, in a bout whose own
    // description reads "Blunted weapons... Nobody dies. Learn the guard."
    weapon: "rudis", shield: "none", armour: [],
    // 60 (was 96): duel rules — a rudis light now does ~6 (x0.62 x0.8), and at
    // 96 the training bout ran past the spec's 45-90 s (4.10) to the 180 s
    // bell for a student who only answers blows (T2: every player who attacks
    // must finish t1).
    hp: 60, style: "flanker",
    desc: "Blunted wood and no armour. The interval act, and the only fair fight on the card.",
  },
  provocator: {
    id: "provocator", name: "Provocator",
    weapon: "gladius", shield: "scutum", armour: ["galea", "manica", "ocreae"],
    // The one type that fought only its own kind, so this number is only ever
    // read against itself. The cardiophylax — a breastplate no other armatura
    // wears — is worth the five points over a murmillo's 115; it is not a
    // purchasable piece, so it lives here rather than in the armour list.
    hp: 120, style: "pressure", bulk: 1.8,
    desc: "The closest thing to a legionary duel. Breastplate, big shield, and no asymmetry to exploit.",
  },
  crupellarius: {
    id: "crupellarius", name: "Crupellarius",
    weapon: "gladius", shield: "none", armour: ["galea", "manica", "ocreae", "lorica"],
    // The tankiest thing on the sand, and the Champion-rank boss "Iron Gaul".
    // He carried thraex's 100 hp until now because he had no block at all.
    //
    // The 9 kg of bulk is the iron shell Tacitus describes. Without it he
    // totals 16.8 kg against a secutor's 23.5 and would be the FASTER of the
    // two — the exact opposite of "no agility whatsoever". With it he is the
    // heaviest fighter in the game and pays for 145 hp in speed and stamina.
    hp: 145, style: "pressure", bulk: 9.0,
    desc: "Gaulish, encased head to foot in iron. An immovable object that wins by outlasting.",
  },
  eques: {
    id: "eques", name: "Eques",
    weapon: "hasta", shield: "parmula", armour: ["galea", "manica"],
    hp: 105, style: "spacer",
    desc: "The mounted opener, fighting on foot once the tilt is done. Light, upright, precise.",
  },
  scissor: {
    id: "scissor", name: "Scissor",
    weapon: "sica", shield: "none", armour: ["galea", "manica", "lorica"],
    hp: 118, style: "pressure",
    desc: "Chainmail and a curved blade. Closes and keeps closing.",
  },
  minotaur: {
    id: "minotaur", name: "The Bull of Knossos",
    weapon: "spatha", shield: "none", armour: [],
    // A GIANT: nearly double a murmillo's pool, and bulk that reads in the
    // separation solver. No shield, no armour — pageant theatre, real blade.
    hp: 105 /* round 4 (D7): was 195; fourth pass 140 -> 105 (once the giant could no longer be bound and his kick was followed) ; with the giant's stride, reach, unparryable sweeps and x1.3 blows he needs fewer hit points */, bulk: 6, style: "pressure",
    desc: "The labyrinth's bull, staged for the mob. The mask is theatre; the spatha is not.",
  },
};

// ---------------------------------------------------------------------------
// MEASURE, FOOTWORK, STAMINA and the MOVE TABLE  (COMBAT_DIRECTION.md 4.1, 4.2,
// 4.3, 4.6 — work item W04).
//
// Why this exists: two bodies used to settle 0.84-1.04 m apart because the only
// floor was the collision radius, the lunge chased to 80% of reach, and nothing
// made anyone leave contact. A duel fought inside each other has no approach,
// no retreat, no whiff and no punish. These tables give the fight a measure.
//
// All distances are centre to centre, in metres. combat.js (the solver, the
// lunge, the hit test) and ai.js (the distance an opponent holds) read these
// and nothing else, so one table is the truth for all three.
// ---------------------------------------------------------------------------

export const MEASURE = {
  // Two hostile men who are not attacking are never closer than this.
  restFloor: 1.30,
  // An attacker may stand this close from the start of his wind-up until
  // `attackFloorTail` seconds into his recovery. Nothing is ever closer.
  attackFloor: 1.05,
  attackFloorTail: 0.2,
  // FINISH LANE (2026-12-07): a man ROLLING is a body laid out along the sand, not a point: while either of
  // two hostile men is in his roll they keep this much (the roller gives the ground). At the attack floor
  // the dive went through the other man's legs and pelvis (critic: AI rolls through the player, a forward
  // roll under the thraex). And a BEAST in its pounce keeps `beastFloor` from the man (it was the two
  // collision radii, ~0.8 m: the leopard's leap landed inside him).
  rollFloor: 1.45, beastFloor: 1.15,
  // After that the solver eases the pair back out to the rest floor, at most
  // this fast (m/s). 0.25 m at 1.2 m/s is about 0.2 s: a step back, not a shove.
  easeOutSpeed: 1.2,
  // Inside this distance of a hostile you are in guard stance; outside it you run.
  engageRadius: 5.0,
  // ... except when you are running a man DOWN (sim3): walking at the nearest
  // hostile while he gives ground faster than `chaseAwaySpeed` and is further
  // than `chaseFrom`, you keep your running pace; he stays in guard stance.
  // Without it a heavy man could never close on a light one walking backwards
  // (measured: a secutor trailed a retreating player at 4.97 m for 130 s).
  chaseFrom: 1.6, chaseAwaySpeed: 0.6,
  // A lunge stops when the target is at this share of the move's strike range
  // (never inside the attack floor), so the blow lands with the arm extended.
  lungeStop: 0.92,
  // With nobody to aim at, a swing still steps: this share of its lunge, ahead.
  lungeNoTarget: 0.6,
  // The distance an AI holds between exchanges: the OPPONENT's light threat
  // range plus this margin (2.1 m against a gladius, 1.9 m against a sica).
  aiRestMargin: 0.10,
  // A polearm man holds his OWN thrust strike range plus this (hasta 3.2 m,
  // trident 3.5 m) ...
  polearmRestMargin: 0.30,
  // ... and inside this share of his reach the haft is in the way: half
  // damage, and the blow cannot interrupt a wind-up.
  polearmCloseFraction: 0.55,     // (not for a fork: weapon.fork, the trident — ship pass S2; see hafted())
  polearmCloseDamage: 0.5,
};

/**
 * Footwork speeds in m/s for an unloaded fighter. combat.js multiplies them by
 * the fighter's load factor (`mob.moveSpeed / FOOTWORK.baseMoveSpeed`, 1.0
 * naked to 0.65 fully loaded) and by the exhaustion, leg-wound and net
 * multipliers it already had.
 *
 * The stance speeds are chosen to sit near a walk clip's natural pace so feet
 * plant; W02 confirms or corrects them from measured clip speeds.
 */
export const FOOTWORK = {
  forward: 1.9, strafe: 1.6, back: 1.5,   // guard stance, relative to facing
  run: 3.8,                               // no hostile inside MEASURE.engageRadius
  runEase: 0.25,                          // s to blend between run and stance
  guardHeld: 0.7,                         // guard up (was 0.45)
  recovering: 0.6,                        // recovering from an attack (kept)
  baseMoveSpeed: 4.4,                     // mobility().moveSpeed of a naked fighter
  // THE QUICK-STEP (spec 4.2; W04 finishing pass). The dodge was a 3.6 m
  // "roll" in 0.42 s — 8.6 m/s in a world whose stance feet move at 1.5-1.9
  // m/s, with no roll clip on disk and a kit too heavy to roll in. It is now
  // a short step: this far to the side, back or in, in `stepDuration`
  // seconds, for an unloaded man. mobility().dodgeDistance is the SIDE step
  // of a given loadout (load and Agility scale it exactly as they scaled the
  // roll); back and in scale by the same factor. What a step evades is
  // unchanged here (combat.js: 0.28 s of i-frames, the beast rule, 22
  // stamina) — the refined evade rules are W05.
  stepSide: 1.9, stepBack: 1.6, stepIn: 1.4,
  stepDuration: 0.36,
};

/**
 * THE ROLL (owner, 2026-12-01: "when a player hits SPACE, it lunges, I'd rather it ROLL - we have
 * good rolling animations we can reuse"). The dodge keeps its direction, its distance by direction
 * (FOOTWORK.stepSide / stepBack / stepIn, x the loadout's factor), its price and its evade rules,
 * but it is the forward roll of assets/cast/clips/roll_fwd.glb played along the line of travel:
 *  - it runs the clip from the push-off (`s0`: both feet have left the sand) to `s1` (he is up on
 *    his feet again) in `duration` s; he cannot act until it ends;
 *  - his ground speed over those seconds is the clip's OWN ground travel (`travel`, the manifest's
 *    root_motion.xz_m baked here at 30 Hz, metres from the clip's start for a body of the X Bot's
 *    hips height), so a foot that is on the sand in the clip stands still on the sand in the arena.
 *    A roll longer or shorter than the clip's own travel takes the difference in the dive and the
 *    tumble only (from s0 to `touch` - `warpEnd`, where no foot is down), eased in and out (rollPlan);
 *  - `iframes` s of untouchable from the start, over the dive and the tumble, so a roll begun on
 *    the read of a light (up to 0.25 s before its impact; DUEL.stepReadWindow) clears it. Measured
 *    (tools/rig/nf_rollstats.mjs, 40 AI duels): at 0.20 the AI's own read rolls were caught just
 *    after the window by the light that tracks them (24 blows landed mid-roll, against 3 with the
 *    quick-step); at 0.25, 22 of the early ones remain; at 0.30 fights ran 3 s longer than the
 *    veteranus band's 90 s mean. A thrust, heavy or kick is still cleared by a roll begun in the last
 *    DUEL.stepReadWindow of its wind-up, the giant's sweeps only by one straight back;
 *  - its length never exceeds `maxDist` (about 1.2 x what the clip itself travels) whatever the
 *    Agility, so the tumble never has to be stretched into a glide.
 * The view (view/cast.js) plays the same clip on the same plan (rollPlan with its own body scale).
 */
export const ROLL = {
  duration: 0.62,
  s0: 0.10, s1: 1.00, touch: 0.733, warpEnd: 0.10, warpG: [0, 4],
  iframes: 0.25,
  maxDist: 2.6,
  hz: 30,
  travel: [0.0, 0.0852, 0.1846, 0.2958, 0.4151, 0.5383, 0.6615, 0.7814, 0.8953, 1.002, 1.1007, 1.1918, 1.2761, 1.3548,
    1.4295, 1.5019, 1.573, 1.644, 1.7151, 1.786, 1.8563, 1.9247, 1.9902, 2.052, 2.1091, 2.1615, 2.2091, 2.2523, 2.2914,
    2.327, 2.3592, 2.3882, 2.4141, 2.4368, 2.4566, 2.4735],
};

/**
 * The roll's travel plan: for a roll of `dist` metres of clip travel (the sim: metres; the view:
 * metres / its body's hips scale), the fraction of the whole distance covered at each 1/hz of clip
 * time from `s0` to `s1` ({ cum, n, h, G }). The clip's own travel is followed exactly where a foot
 * can be down; the difference is put into the dive and the tumble (a bump, flat in the middle,
 * smooth at both ends). `travel` and the timing are ROLL's unless given (the view passes the
 * manifest's own samples).
 */
export function rollPlan(dist, o = ROLL) {
  const tr = o.travel, hz = o.hz || 30, s0 = o.s0, s1 = o.s1;
  const T = (t) => { const x = Math.max(0, Math.min(tr.length - 1, t * hz)), i = Math.min(tr.length - 2, Math.floor(x)), f = x - i; return tr[i] * (1 - f) + tr[i + 1] * f; };
  const wEnd = o.touch - o.warpEnd;
  const ss = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const bump = (t) => { const x = (t - s0) / (wEnd - s0); return x <= 0 || x >= 1 ? 0 : ss(x / 0.2) * ss((1 - x) / 0.2); };
  const n = Math.max(2, Math.ceil((s1 - s0) * hz)), h = (s1 - s0) / n;
  let A = 0, B = 0;
  const dT = [], bw = [];
  for (let i = 0; i < n; i++) {
    const a = s0 + i * h, d = Math.max(0, T(a + h) - T(a)), b = bump(a + h / 2);
    dT.push(d); bw.push(b); A += d; B += d * b;
  }
  const G = Math.max(o.warpG[0], Math.min(o.warpG[1], 1 + (dist - A) / Math.max(1e-4, B)));
  const cum = [0];
  for (let i = 0; i < n; i++) cum.push(cum[i] + dT[i] * (1 + (G - 1) * bw[i]));
  const tot = cum[n] || 1;
  for (let i = 0; i <= n; i++) cum[i] /= tot;
  return { cum, n, h, G, s0, s1, clipTravel: A, T };
}
/** Fraction of a roll plan's distance covered at u (0..1 of the roll's time). */
export function rollAt(P, u) {
  const x = Math.max(0, Math.min(P.n, u * P.n)), i = Math.min(P.n - 1, Math.floor(x)), f = x - i;
  return P.cum[i] * (1 - f) + P.cum[i + 1] * f;
}
const _rollPlans = new Map();
/** The sim's plan for a roll of `dist` m (cached by the centimetre: deterministic, cheap). */
export function rollPlanFor(dist) {
  const k = Math.round(dist * 100);
  let P = _rollPlans.get(k);
  if (!P) { P = rollPlan(k / 100); _rollPlans.set(k, P); }
  return P;
}

/** Stamina economy (4.6). The pool and its load scaling live in mobility(). */
export const STAMINA = {
  regen: 14,              // per second, naked; mobility() applies the load scaling
  regenDelay: 1.0,        // s without regeneration after any spend or blocked hit
  exhaustedWindup: 1.25,  // wind-ups are this much longer below the exhaustion line
  whiffRecover: 0.15,     // s added to recovery (and the chain gap) by a blow that touches nothing
  // ROUND 4: and this much to the COMMITTED window (cannot guard or step). Spec 4.5 lists "any whiff"
  // as a guaranteed light; with 0.15 the whiffer covered again 0.40 s after a whiffed light, before
  // any hand that reacts (0.18 s) and cuts (0.34 s) could arrive: the guarantee existed only on
  // paper. The recovery itself (so the tempo of a man swinging at the air) is unchanged.
  whiffCommit: 0.35,
  maxChain: 3,            // consecutive blows before the chain must end
  maxChainDual: 4,        // paired blades get one more
  baseRecover: 1.01,      // the gladius recovery the move table's seconds are written against
};

/**
 * ATTACK CLASSES — the move table.
 *
 *   range     strike range as a multiple of weapon reach: the distance at which
 *             this attack connects on the strike frame
 *   lunge     design cap, metres, on the ground the attacker covers in wind-up
 *   stamina   cost as a multiple of weapon.stamina (gladius 12 -> 10 / 14 / 12)
 *   commit    s at the start of recovery in which he can neither guard nor step
 *   chainGap  s of recovery before the next blow of a chain may start
 *   endsChain the blow after which no chain continues: full recovery first
 *
 * `commit` and `chainGap` are written for the gladius and scale with
 * weapon.recover / STAMINA.baseRecover, as the spec scales every recovery.
 *
 * THIS IS THE TABLE W02 REPLACES. Per-clip ground travel does not exist yet
 * (the new cast's clips are still being converted), so `lunge` holds the
 * section 4.1 design values and LUNGE_CURVE is a plain ease. A generated
 * runtime/data/moves.js can hand resolveMove() entries carrying `clipTravel`
 * (ground covered at the strike, m) and `curve` (eight samples of travel over
 * wind-up) and the solver in combat.js takes them without a change:
 * lungeCap() already applies the "smaller of the design value and 1.3 x the
 * clip's own travel" rule and lungeCurve() already prefers a move's own curve.
 *
 * WHAT IS NOT HERE YET (W05): the heavy, the kick, the riposte, and a thrust
 * the player can choose. The `thrust` class is used by polearms today, whose
 * every blow is a thrust. A sword's four attack directions all resolve to the
 * light chain: under today's controls the THRUST direction is a side effect of
 * walking forward while attacking (core/input.js), so tying the thrust's 1.22
 * range and 0.90 m lunge to it would hand "walk forward and click" the longest
 * attack in the game. The class waits for the verb.
 */
// W05 (duel rules, 2026-12-01): the full moveset of COMBAT_DIRECTION 4.4. The
// seconds below are the gladius's (spec table) and combat.js scales them per
// weapon exactly as runtime/data/moves.js (generated from the clips) does:
// wind-up x weapon.windup / 0.39, recovery / commit / chain gap / chain window
// x weapon.recover / 1.01, active x weapon.active / 0.12. moves.js was checked
// against this rule for every set (light1 sica 0.323 s, hasta thrust 0.595 s,
// spatha heavy 1.192 s ...), so the sim's timing is the clip's timing.
//
//   windup/active/recover  s (gladius)        dmg     x weapon.damage x DUEL.damageScale (man on man)
//   chainWindow  the next press continues the chain only this far into the
//                recovery (spec 3.5: "to 550 ms into recovery"); after it he
//                waits out the recovery and opens a new chain
//   guardDmg     stamina a raised guard loses to it (gladius; x weapon.damage / 26)
//   react        what a clean hit does to the victim (spec 4.7): flinch 0.25 s,
//                stagger 0.45 / 0.70 s
//   armour       share of the wind-up after which a hit no longer interrupts it
//                (0.45 kept; the heavy's 0.50; the kick has none at all)
//   feint        share of the wind-up before which a guard press cancels it
//   evadable     a quick-step begun inside its wind-up evades it (spec 4.5)
//   arc          half-angle of the blow (null = the weapon's own)
//   staminaFlat  a kick costs the same with every weapon (spec: 10)
//
// DEVIATION FROM THE SPEC'S PRICE: the thrust costs 16 (spec 4.4: 12). At 12 a
// thrust every 1.6 s nets only -3.6 stamina a cycle, so walk-forward-and-click
// (which IS the thrust under these controls) never ran dry and beat every tiro
// 90-100% (log step D6). At 16 a thrust-spammer is spent in ~18 s.
//
// DEVIATION FROM THE CLIPS (recorded, see tools/rig/runs/duel_rules_log.md):
// moves.js gives the ground each clip's feet cover at the strike, and for most
// sets it is far below the design lunge — the thrust clip travels 0.16 m (design
// 0.90 m), the axe-pack lights 0.03 m (design 0.55 m). Taking the clip's
// travel would leave every light short of the measure band (a light could no
// longer start from 1.8 m) and make the thrust the SHORTEST attack instead of
// the longest, which inverts the whole spec 4.1 measure. The lunge keeps the
// design value; the view must add the missing ground as a step layer (or the
// clips be re-picked) — see the notes for the view lane.
export const MOVE_CLASSES = {
  light:  { id: "light",  slot: "light1", windup: 0.34, active: 0.10, recover: 1.06, range: 1.07, lunge: 0.55, stamina: 10, dmg: 0.80, guardDmg: 8,  commit: 0.25, chainGap: 0.25, chainWindow: 0.55, endsChain: false, react: "flinch", armour: 0.45, feint: 0.50, evadable: false, side: "r2l" },
  light2: { id: "light",  slot: "light2", windup: 0.30, active: 0.10, recover: 1.06, range: 1.07, lunge: 0.55, stamina: 10, dmg: 0.90, guardDmg: 8,  commit: 0.25, chainGap: 0.25, chainWindow: 0.55, endsChain: false, react: "flinch", armour: 0.45, feint: 0.50, evadable: false, side: "l2r" },
  light3: { id: "light3", slot: "light3", windup: 0.42, active: 0.12, recover: 1.10, range: 1.10, lunge: 0.65, stamina: 14, dmg: 1.25, guardDmg: 12, commit: 0.45, chainGap: 0,    endsChain: true,  react: "stagger", staggerT: 0.45, armour: 0.45, feint: 0.50, evadable: false, side: "l2r" },
  // ROUND 4 (D6): the thrust is THE STOP-HIT — the long, fast point that beats a wind-up at range:
  // it interrupts a wind-up at any point before the blow's own commit (stopHit), and it is the
  // low-damage blow (0.80; was 1.00).
  thrust: { id: "thrust", slot: "thrust", windup: 0.40, active: 0.10, recover: 0.95, range: 1.22, lunge: 0.90, stamina: 16, dmg: 0.80, guardDmg: 10, commit: 0.40, chainGap: 0,    endsChain: true,  react: "flinch", armour: 0.45, feint: 0.50, evadable: true,  side: "straight", arc: 0.30, stopHit: true },
  heavy:  { id: "heavy",  slot: "heavy",  windup: 0.75, active: 0.14, recover: 1.05, range: 1.11, lunge: 0.95, stamina: 22, dmg: 1.40, guardDmg: 26, commit: 0.60, chainGap: 0,    endsChain: true,  react: "stagger", staggerT: 0.70, armour: 0.50, feint: 0.60, evadable: true,  side: "overhead", arc: 0.45 },
  // ROUND 4 (D6): the kick OPENS A HELD GUARD FOR A GUARANTEED LIGHT — so it no longer ends the
  // chain: the cut that follows it may start 0.12 s into its recovery (chainGap), inside the
  // kicked man's 0.7 s reel. Against a man who is not guarding it touches nothing (a whiff; a
  // polearm's butt-strike is the exception, see combat.js).
  kick:   { id: "kick",   slot: "kick",   windup: 0.30, active: 0.08, recover: 0.70, range: null, rangeFixed: 1.20, lunge: 0.45, staminaFlat: 10, dmgFlat: 4, guardDmg: 0, commit: 0.12, chainGap: 0.12, chainWindow: 0.55, endsChain: false, react: "flinch", armour: 0, feint: 0.50, evadable: true, unblockable: true, side: "straight", arc: 0.60 },
  // ROUND 4 (D7; spec 5.4 minotaur "a jump attack from 4-6 m with a 0.9 s tell ... side-step the
  // jump"): the giant's gap-closer. Only the minotaur throws it (cmd.jump, AI-only). It cannot be
  // parried (his sweeps cannot), a guard that meets it is beaten down like a heavy's, and only a
  // SIDE-step begun in its last 0.25 s clears it (a step back is landed on). No clip slot in
  // moves.js yet: the view plays the Great Sword pack's "jump attack" (notes for the view lane).
  jump:   { id: "jump",   slot: "heavy",  windup: 0.90, active: 0.16, recover: 1.40, range: 1.11, lunge: 3.00, stamina: 22, dmg: 1.40, guardDmg: 26, commit: 0.90, chainGap: 0,    endsChain: true,  react: "stagger", staggerT: 0.70, armour: 1.0, feint: 0, evadable: true, side: "overhead", arc: 0.70 },
  riposte:{ id: "riposte",slot: "riposte",windup: 0.22, active: 0.10, recover: 0.80, range: 1.07, lunge: 0.80 /* finish lane: 0.60 fell short of the parried man's knock (combat.js parry) */, stamina: 6,  dmg: 1.15, guardDmg: 10, commit: 0.30, chainGap: 0,    endsChain: true,  react: "stagger", staggerT: 0.45, armour: 1.0, feint: 0, evadable: false, poise: true, side: "r2l" },
  // A beast does not fence. Its charge keeps the older pursuit lunge in
  // combat.js and none of the chain rules; W13 owns beasts.
  beast:  { id: "beast",  range: 1.0,  lunge: 0,    stamina: 1.0,     commit: 0,    chainGap: 0,    endsChain: false, pursuit: true },
};

/**
 * Rules that hold only when a MAN fights a MAN (duel rules, W05). Beasts and
 * men fighting beasts keep the older numbers (W13 owns them; T10 asks for the
 * beast bouts to stay where they were).
 */
export const DUEL = {
  // spec 4.7 asks for 0.48 ("eight to ten clean hits end a duel"). DEVIATION
  // (duel_rules_log.md, step D1): with the rank table's guard and parry rates
  // a duel at 0.48 ran 2x the spec's own fight lengths (4.10: veteranus
  // median 155 s against 60-90; AI v AI to the referee 62% of the time). 0.70
  // is ~6-7 clean hits on an unarmoured man and put the lengths in the bands,
  // but heavies on a naked starter kit then took 59% of a man in 3 s (spec 4.7
  // caps it at 35%): 0.62 with the heavy at x1.6 (spec x1.8), log D8.
  // round 4 (S13) had raised it 0.62 -> 0.74 for fight length; FOURTH PASS: back to 0.62 — at 0.74 ONE
  // heavy on a bare head took 43-55% of an unhelmeted man (gladius 26 x 0.74 x 1.6 x 1.4 = 43 of a
  // dimachaerus's 92): the burst was the blow itself, not a chain (tools/rig/r4_burst.mjs)
  damageScale: 0.62,
  headCrit: 1.4,              // 2.1 for a man's blow on a beast (ZONES)
  backstab: 1.5, flank: 1.25,
  woundHitShare: 0.14,        // a zone gains a wound level on one hit of 14% of max health ...
  woundZoneShare: 0.25,       // ... or each time its running total passes another 25%
  guardArc: 1.05,             // rad: the guard covers the front +-60 deg (kept)
  shieldGuardCut: 0.35,       // guard damage x (1 - 0.35 x stability) with a shield
  bareGuardMult: 1.5,         // x 1.5 on a bare weapon ...
  bareLeak: 0.25,             // ... where a thrust or heavy also lets 25% of its damage through
  // ROUND 4 (D1): THE PARRY IS A READ, NOT A REACTION. At 0.19 s any guard that reacted in time
  // to a 0.34 s light was a parry; now only a press in the last 0.12 s before the impact is
  // (the guard key must still have been up for the re-arm before it). A guard raised earlier is
  // a plain block and pays the move's guard price (spec 4.5).
  parryWindow: 0.10,          // fourth pass: 0.12 -> 0.10 (the decision's 0.10-0.14; a 400 ms reaction press still landed in 0.12)
  parryRearm: 0.35,           // ... and the key had been up this long before that press
  missedParryTap: 0.30,       // pressed and released inside this, nothing arrived: costs ...
  missedParryCost: 6,
  parryReel: 0.70, parryReelHeavy: 1.00,
  riposteWindow: 0.90,
  reelGuardBreak: 1.00, reelKicked: 0.70, kickNoGuard: 1.00, reelHeavySpent: 0.90,
  kickedStumble: 0.30,        // m a kicked-open man stumbles back (round 4: inside the follow-up cut's reach)
  // ROUND 4 (D6): THE HEAVY BREAKS A HELD GUARD. A heavy that meets a raised guard (not a parry)
  // beats it down: the man staggers heavyGuardStagger s, cannot raise it again for
  // heavyGuardNoGuard s, and heavyGuardLeak of the blow comes through the guard.
  heavyGuardStagger: 0.60, heavyGuardNoGuard: 1.10, heavyGuardLeak: 0.35,
  // ROUND 4 (D5): after a stagger or a reel ends he cannot be STAGGERED again for this long (a
  // third light or a heavy flinches him instead): one follow-up, never a lock.
  staggerImmunity: 0.80,
  // ROUND 4 (D4a): a quick-step clears a thrust, heavy or kick only when it starts in the LAST
  // stepReadWindow s of its wind-up (a read); an earlier step is tracked: a thrust or heavy turns
  // with its man until trackUntil s before its release, then its line is locked.
  stepReadWindow: 0.25, trackUntil: 0.15,
  // ROUND 4 (D4c): A LEVELLED SPEAR STOPS A MAN WHO WALKS ONTO IT. A polearm thrust that lands
  // on a man closing on the spearman (>= impaleClosing m/s toward him) staggers him impaleStagger s
  // and drives him impalePush m back.
  impaleClosing: 0.5, impaleStagger: 0.70, impalePush: 0.8,   // fourth pass: stagger 0.45 -> 0.70 (it must outlast the jab's own recovery, or the walker is inside before the point is back)
  // ROUND 4 (fourth pass, D4c): THE LEVELLED POINT (combat.js). A polearm thrust from guard at a man
  // walking onto it, already within its strike range + levelledSlack m, winds up x levelledJab
  // (trident 0.74 -> 0.33 s; hasta 0.60 -> 0.27 s) with a lunge of at most levelledLunge m.
  // ... and comes back levelledRecover x as quick (a poke from guard, not a full thrust): the point
  // is back in line for the next man who walks onto it
  levelledJab: 0.45, levelledSlack: 0.25, levelledLunge: 0.30, levelledRecover: 0.55, levelledStamina: 0.6,
  // ROUND 4 (D1b): a DELAYED BLOW (the AI's, by rank) holds its wind-up at holdAt of the way
  // through for the extra seconds the brain asked (0.10-0.25 s); the 'swing_hold' event and the
  // wind-up the telegraph shows carry it from the moment it starts.
  // 0.30: the stop must show before a reading hand commits (a good player presses ~0.18 s before
  // the impact and sees ~0.06 s late), so it beats the reflex and the early press, not the read
  holdAt: 0.30,
  // ROUND 4 (D8a): the rank's telegraph lengthens an AI blow's wind-up by (multiplier - 1) x it, at
  // most this many seconds (a trident poke at gregarius x1.75 was 1.29 s)
  telegraphMax: 0.25,
  reelImmunity: 0.80,         // after any reel he cannot be reeled again for this long
  reelStumble: 1.0,           // m driven back over a reel
  flinch: 0.25, flinchGuardAfter: 0.15,
  kickPush: 0.8,              // m an unguarded man is driven back by a kick
  stepStamina: 18, stepStaminaRepeat: 26, stepRepeatWindow: 1.0,
  stepIFrames: 0.12,          // against lights a step has only this much invulnerability
  // ROUND 4: 0.5 (was 0.35): the read side-step must buy a real punish (spec 4.5 "side-stepped heavy: a heavy")
  overcommit: 0.50,           // s an evaded thrust / heavy / kick adds to the attacker's recovery
  feintLock: 0.20,            // s after a feint before the next attack
  // ROUND 4 (D8d): 220 ms (was 160): a beginner's ordinary 70-200 ms click stays a light.
  heavyHold: 0.22,            // a press still held this long into a light's wind-up becomes the heavy
  // The three-second cap as a rule (spec 4.7; combat.js _applyDuelHit): past
  // burstSoft of his health lost in burstWindow s a blow lands at burstShare,
  // and nothing takes him past burstCap in that window.
  // ROUND 4 (D5): the bursts are cured at their cause (flinch never blocks the guard, stagger
  // immunity, rank-scaled presses); this is only the LAST RESORT, event 'ridden': a blow that
  // would take a man past burstCap of his health inside burstWindow s is cut to that cap.
  burstWindow: 3.0, burstCap: 0.42,
  // spec 5.4 crupellarius: spent, he stands helpless this long; again only
  // once he has breathed back to ironRearm of his pool (combat.js).
  ironSpent: 2.5, ironRearm: 0.6,
  // spec 5.4 minotaur (round 4, D7): his sweeps cannot be parried; a guard that meets one pays the
  // heavy's guard price, is driven back this far and lets this share of the blow through.
  sweepPush: 1.2, sweepChip: 0.25,
  // ... and he is a giant: his blows stride this much further (a man walking back out of a
  // sweep's wind-up is still caught; only the quick-step back clears it; round 4, D7)
  giantStride: 2.2, giantReach: 1.2,
  // ... and slow to come back from a blow (spec 5.4 "punish every recovery"): his recoveries and
  // their committed windows x giantRecover
  giantRecover: 1.4, giantDamage: 1.3,
  // round 4 (S11): does a BEAST put a man into guard stance (1.5-1.9 m/s) inside 5 m? The duel's
  // footwork (spec 4.2) is written for men; W13 owns beasts. See round4_log.md S11.
  beastStance: true,
  hitStop: { light: 0.06, light3: 0.085, thrust: 0.085, heavy: 0.12, riposte: 0.085, kick: 0.06, parry: 0.09, kill: 0.14 },
  // ---- SHIP PASS (2026-12-01; tools/rig/runs/ship_log.md) -------------------------------------------
  // S6: a parried man is pushed off his line this far (the parrier is the push's `from`); less than a
  // reel's 1.0 m stumble so the riposte (0.22 s, its 0.60 m lunge) still reaches him
  parryStumble: 0.35, parryStumbleT: 0.18,   // finish lane: was 0.50 over half the reel (0.35 s); with the riposte's 0.60 lunge it whiffed   // (finish lane: the knock's duration; see combat.js parry)
  // S1: an unguarded kick takes this much stamina off the man it lands on (with its 4 damage, the
  // 0.8 m shove and the 0.25 s flinch)
  kickStamina: 15,
  // S3b: no zone of a man takes less than this share of a man's blow, whatever he wears
  armourFloor: 0.60,
  // FINISH LANE (2026-12-07): a man below the exhausted line takes x this (combat.js _applyDuelHit)
  spentTaken: 1.30,
  // FINISH LANE (2026-12-07): the minotaur's hide - x this on a blow that finds him NOT over-committed
  // (combat.js _applyDuelHit; walk-in-and-click took m1 29 of 30 on the default difficulty)
  giantHide: 0.75,
  // FINISH-3 (2026-12-07): s an EVADED blow of the giant adds to his recovery (a man's: overcommit 0.50).
  // Rolled back out of his sweep, a man needs ~0.6 s to walk the roll's ground back before he can answer.
  giantOvercommit: 0.8,
  // FINISH-3: x this on a blow that finds the giant over-committed (the other side of giantHide)
  giantOpen: 1.15,
  // V71 RULES LANE (2026-12-08): a LEVELLED point the man walked onto keeps its full weight (and impales a
  // closing man) even if he reached the haft during its wind-up (combat.js _applyDuelHit). 0: never (as
  // before), 1: when the jab carried the easy setting's floor (DIFFICULTY.easyLevelledWindup: the only case
  // where a walker can get inside before it lands), 2: always.
  levelledOnto: 1,
  // V71: the levelled jab keeps the spearman's rank telegraph (1) or is untelegraphed at every rank (0)
  levelledTele: 1,
};

/**
 * Share of the lunge covered at wind-up progress i/8 (nine points, 0..1).
 * Slow off the back foot, most of the ground in the middle of the step,
 * settled before the strike. A stand-in until W02 supplies each clip's curve.
 */
export const LUNGE_CURVE = [0, 0.02, 0.08, 0.22, 0.44, 0.68, 0.86, 0.96, 1];

/**
 * Which move a blow is (W05): by what was pressed, the weapon, and its place
 * in the chain.
 *   kick    E                                  -> kick
 *   heavy   K, or J held 160 ms (combat.js converts the light in flight)
 *   riposte any attack inside the riposte window his own parry opened
 *   thrust  J with the movement keys pushing at the target (dir THRUST); every
 *           polearm blow
 *   light   J: light1, light2 (dual: light1, light2, light2), then light3
 * `opts`: { heavy, kick, riposte }.
 */
export function resolveMove(weapon, dir, chainPos = 1, isBeast = false, opts = null) {
  if (isBeast) return MOVE_CLASSES.beast;
  const o = opts || {};
  if (o.kick) return MOVE_CLASSES.kick;
  if (o.jump) return MOVE_CLASSES.jump;
  if (o.heavy) return MOVE_CLASSES.heavy;
  const pole = weapon && (weapon.kind === "polearm" || weapon.kind === "lance");
  if (o.riposte) return MOVE_CLASSES.riposte;
  if (pole || dir === DIR.THRUST) return MOVE_CLASSES.thrust;
  const max = weapon && weapon.kind === "dual" ? STAMINA.maxChainDual : STAMINA.maxChain;
  if (chainPos >= max) return MOVE_CLASSES.light3;
  return chainPos <= 1 ? MOVE_CLASSES.light : MOVE_CLASSES.light2;
}

/** Every move a weapon can make (for probes and the AI's range logic). */
export function movesOf(weapon, isBeast = false) {
  if (isBeast) return [MOVE_CLASSES.beast];
  const all = [MOVE_CLASSES.thrust, MOVE_CLASSES.heavy, MOVE_CLASSES.kick, MOVE_CLASSES.riposte];
  if (weapon && (weapon.kind === "polearm" || weapon.kind === "lance")) return all;
  return [MOVE_CLASSES.light, MOVE_CLASSES.light2, MOVE_CLASSES.light3, ...all];
}

/** Does this weapon have a haft a man can get inside (half damage there; ship pass S2: not the trident)? */
export function hafted(weapon) {
  return !!weapon && weapon.kind === "polearm" && !weapon.fork;
}

/** Distance at which this move connects on the strike frame. */
export function strikeRange(weapon, move) {
  if (move && move.rangeFixed) return move.rangeFixed;
  return weapon.reach * (move && move.range ? move.range : 1);
}

/** A move's seconds for this weapon (spec 4.4: scaled by the weapon's own timing). */
export function moveTiming(weapon, move) {
  if (!move || move.windup === undefined) return { windup: weapon.windup, active: weapon.active, recover: weapon.recover, scaleRec: 1 };
  const kw = weapon.windup / 0.39, kr = weapon.recover / STAMINA.baseRecover, ka = weapon.active / 0.12;
  return { windup: move.windup * kw, active: move.active * ka, recover: move.recover * kr, scaleRec: kr };
}

/** Stamina a move costs with this weapon. */
export function moveStamina(weapon, move) {
  if (!move) return weapon.stamina;
  if (move.staminaFlat !== undefined) return move.staminaFlat;
  if (move.stamina === undefined || move.pursuit) return weapon.stamina * (move.stamina || 1);
  // ship pass (S2): the trident (a fork) is priced at the gladius scale (the move's own price), its
  // thrust x FORK_THRUST: 22.4, not 23. DEVIATION from "like a sword thrust" (16): at 16 (and at 18.4
  // and 20) a trident masher who lands every blow never tires (tools/rig/sim_harness runExhaust), against
  // probe_combat's 25 s polearm bound; x1.4 is the cheapest price that keeps that check (23.0 s).
  if (weapon.fork) return move.stamina * (move.id === "thrust" ? FORK_THRUST : 1);
  // the spec's prices are a gladius's (stamina 12); other weapons by their own price,
  // polearms by POLEARM.staminaMult on top (see there)
  const pole = weapon.kind === "polearm" || weapon.kind === "lance";
  return move.stamina * (weapon.stamina / 12) * (pole && move.id === "thrust" ? POLEARM.staminaMult : 1);
}

/**
 * POLEARMS (T7 / T9). A spear or trident man thrusts from where nobody else
 * reaches. Priced like a sword's thrust he never tired: a hasta thrust cost 13
 * against 14/s of breath over a 1.8 s cycle (measured: a hasta masher was
 * never spent, at the air or landing). The long weapon is heavy at the end of
 * the arms; every polearm blow costs this much more.
 */
export const POLEARM = { staminaMult: 1.15 };
/** Ship pass (S2): the trident's thrust price multiplier at the gladius scale (see moveStamina). */
export const FORK_THRUST = 1.4;

/** Ground the attacker may cover during the wind-up of this move. */
export function lungeCap(move) {
  if (!move) return 0;
  return move.clipTravel != null ? Math.min(move.lunge, 1.3 * move.clipTravel) : move.lunge;
}

/** Share of the lunge covered at wind-up progress u in [0, 1]. */
export function lungeCurve(move, u) {
  const c = (move && move.curve) || LUNGE_CURVE;
  const x = Math.min(1, Math.max(0, u)) * (c.length - 1);
  const i = Math.min(c.length - 2, Math.floor(x));
  return c[i] + (c[i + 1] - c[i]) * (x - i);
}

/** How far away this move can start and still land on a man who stands still. */
export function threatRange(weapon, move) {
  return strikeRange(weapon, move) + lungeCap(move);
}

/**
 * The distance an AI holds from `foe` between exchanges (4.1).
 *   blade:   the foe's light threat range + 0.10 m
 *   polearm: his own thrust strike range + 0.30 m
 * The foe's light threat is computed from the foe's REACH with the light
 * class, whatever he carries — against a trident that is 3.5 m, which is also
 * where the netman himself wants to stand.
 */
export function restDistance(selfWeapon, foeWeapon) {
  if (selfWeapon && selfWeapon.kind === "polearm") {
    return strikeRange(selfWeapon, MOVE_CLASSES.thrust) + MEASURE.polearmRestMargin;
  }
  // AGAINST A POLEARM, LIVE INSIDE THE POINT (sim3, 2026-11-30). Holding his
  // light threat range + 0.10 m put a swordsman at 3.16 m from a hasta, the
  // distance the spearman himself holds, so every exchange began with a walk
  // through the whole thrust zone (AI v AI: hoplomachus 38-2 v murmillo,
  // 40-0 v every other sword). The answer (spec 5.4) is to get past the point
  // and stay there: he rests at the rest floor, where the haft is in the way.
  if (foeWeapon && foeWeapon.kind === "polearm") return MEASURE.restFloor;
  return threatRange(foeWeapon, MOVE_CLASSES.light) + MEASURE.aiRestMargin;
}

/** Hit zones, with the vertical band each occupies as a fraction of height. */
export const ZONES = {
  head: { lo: 0.86, hi: 1.00, crit: 2.1 },
  torso: { lo: 0.48, hi: 0.86, crit: 1.0 },
  arms: { lo: 0.55, hi: 0.82, crit: 0.8 },
  legs: { lo: 0.00, hi: 0.48, crit: 0.75 },
};

/**
 * Total carried weight for a loadout.
 *
 * `bulk` is extra kilos an armatura carries that are NOT one of the five
 * purchasable pieces — currently only the crupellarius, whose sources describe
 * a full iron encasement rather than a set of straps. Without it he carries
 * less than a secutor (no shield) and would move FASTER than the man he is
 * supposed to out-lumber, which makes "no agility whatsoever" a lie.
 * Defaults to 0, so every existing loadout weighs exactly what it always did.
 */
export function loadoutWeight({ weapon, shield, armour = [], bulk = 0 }) {
  let w = bulk;
  if (weapon && WEAPONS[weapon]) w += WEAPONS[weapon].weight;
  if (shield && SHIELDS[shield]) w += SHIELDS[shield].weight;
  for (const a of armour) if (ARMOUR[a]) w += ARMOUR[a].weight;
  return +w.toFixed(2);
}

/**
 * Derived movement/stamina profile for a loadout. THIS is the mobility-vs-
 * protection trade-off made concrete.
 *
 * A naked fighter carries ~1.2 kg and moves at full speed. A fully armoured
 * secutor carries ~24 kg and gives up roughly a third of his speed and half
 * his stamina recovery for it.
 */
export function mobility(loadout, mods = null) {
  const w = loadoutWeight(loadout);
  // Strength does not make armour lighter — it makes you carry it better, so
  // the trade-off survives while training still pays.
  const effW = mods ? w * (mods.weightRelief ?? 1) : w;
  const t = Math.min(1, effW / 26);               // 0 = naked, 1 = maximum load
  const m = mods || {};
  return {
    weight: w,                                    // TRUE weight, for the UI
    effectiveWeight: +effW.toFixed(2),
    moveSpeed: +((4.4 - 1.55 * t) * (m.moveSpeed ?? 1)).toFixed(2),      // m/s
    // The quick-step to the SIDE, metres (was the 3.6 m roll). The load
    // scaling is the roll's own: a maximum load keeps 2.1/3.6 of it.
    dodgeDistance: +(FOOTWORK.stepSide * (1 - (1.5 / 3.6) * t) * (m.dodgeDistance ?? 1)).toFixed(2),
    staminaMax: +((100 - 18 * t) * (m.staminaMax ?? 1)).toFixed(1),
    // 14/s naked (was 17): COMBAT_DIRECTION 4.6. The load scaling is the same
    // ratio as before (a maximum load halves it). combat.js adds the 1.0 s
    // delay after any spend and stops regeneration during wind-up and strike.
    staminaRegen: +((STAMINA.regen - STAMINA.regen * 0.5 * t) * (m.staminaRegen ?? 1)).toFixed(2),   // per second
    turnRate: +((9.0 - 3.4 * t) * (m.turnRate ?? 1)).toFixed(2),          // rad/s
  };
}

/** Per-zone damage multiplier for a set of armour pieces (best piece wins). */
export function zoneMultiplier(armourIds, zone) {
  let m = 1;
  for (const id of armourIds || []) {
    const a = ARMOUR[id];
    if (a && a.zones && a.zones[zone] !== undefined) m = Math.min(m, a.zones[zone]);
  }
  return m;
}
