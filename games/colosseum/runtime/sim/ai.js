// Colosseum — opponent AI.
//
// Utility-based rather than a behaviour tree: each tick every option scores
// itself from the current situation and the highest wins. It suits fighting
// games because the "right" move is always a weighing of distance, stamina,
// threat and opportunity rather than a fixed sequence — and because a scored
// system degrades gracefully when a new option is added.
//
// Difficulty is NOT a stat multiplier. Cheating AI reads as unfair; instead
// rank scales *reaction latency*, *decision noise* and *how often the AI takes
// the correct-but-punishing option*. A Tiro-rank opponent genuinely fights
// worse. A Legend-rank one punishes every recovery frame.
//
// Same determinism contract as combat.js: no THREE, no DOM, no wall clock.

import { PHASE, FEEL, dodgeAhead } from "./combat.js";
import { DUEL } from "../data/weapons.js";
import { DIR, MEASURE, MOVE_CLASSES, moveStamina, moveTiming, resolveMove, strikeRange, lungeCap, restDistance, hafted } from "../data/weapons.js";
import { clamp, mulberry32, angleDelta } from "../core/util.js";

/**
 * Difficulty bands. `latency` is how long the AI takes to notice a change;
 * `noise` randomises its scoring; `punish` is the chance it takes the optimal
 * aggressive line when one exists.
 */
export const SKILL = {
  // The TUTOR band exists for exactly one bout: t1, Wooden Swords. The
  // paegniarius is a teacher, not an opponent — long pauses between slow
  // bursts leave room to practise offence, a healthy blockChance DEMONSTRATES
  // the guard verb the bout is named for, and near-zero punish means honest
  // mistakes are survivable. Persona playtest before this band existed: 0/21
  // novice t1 wins (including a masher and a turtle control), with the bout
  // swinging near-continuously (46% of novice swings clashed) — a hard wall
  // in front of the entire progression, which gates on winning it.
  // (latency 0.60->0.70, punish 0.05->0.03 after the verification replay put
  // the novice win rate at exactly the 25% acceptance floor — margin bought
  // with a slower, even less punishing teacher, not a weaker lesson.)
  tutor:     { latency: 0.70, noise: 0.60, punish: 0.03, blockChance: 0.50, dodgeChance: 0.04, spacing: 0.35 },
  tiro:      { latency: 0.42, noise: 0.55, punish: 0.15, blockChance: 0.25, dodgeChance: 0.08, spacing: 0.5 },
  gregarius: { latency: 0.32, noise: 0.42, punish: 0.28, blockChance: 0.40, dodgeChance: 0.15, spacing: 0.65 },
  veteranus: { latency: 0.22, noise: 0.30, punish: 0.45, blockChance: 0.55, dodgeChance: 0.25, spacing: 0.8 },
  primus:    { latency: 0.15, noise: 0.20, punish: 0.62, blockChance: 0.68, dodgeChance: 0.35, spacing: 0.9 },
  champion:  { latency: 0.10, noise: 0.12, punish: 0.78, blockChance: 0.78, dodgeChance: 0.45, spacing: 1.0 },
  legend:    { latency: 0.07, noise: 0.07, punish: 0.90, blockChance: 0.86, dodgeChance: 0.55, spacing: 1.0 },
};

/**
 * THE MEASURE AN OPPONENT KEEPS (W04, COMBAT_DIRECTION.md 4.1).
 *
 * The brain used to walk straight in until it stood inside reach x 0.95 and
 * swing from there, and its circling only pushed out below reach x 0.65: two
 * AIs, or an AI and a player, ended up 0.84-1.04 m apart and stayed there.
 * With the sim's rest floor at 1.30 m that same rule could not even fire for
 * a gladius (1.35 x 0.95 = 1.28 m is inside the floor).
 *
 * Now a man HOLDS a rest distance between exchanges (data/weapons.js
 * restDistance: the opponent's light threat range + 0.10 m; a polearm man his
 * own thrust range + 0.30 m), steps in from it to the distance his blow can
 * be started from, and steps back out to it afterwards. Only the distances
 * changed here: what he decides, and how often, is still the scored table
 * below. The duel brain proper is W08.
 *
 * Beasts are outside this: a beast, and a man fighting one, keep the older
 * reach-based distances (W13).
 */
export const HOLD = {
  // Share of the lunge the AI counts on when it decides it is close enough to
  // start a blow (see _commitRange). At 1.0 he starts it with the target at
  // the lunge stop once the whole step is taken, which is 8% of the strike
  // range inside the threat range proper: a lean back still gets hit, a real
  // step back makes him whiff. Measured at 0.75 / 0.9 / 1.0 over 40 seeds on
  // three sword pairs: the share of blows that land does not move (32-37%),
  // and only at 1.0 does a gladius start its light from outside 1.8 m, which
  // is where the spec puts the measure ("lights need the full step").
  lungeUse: 1.0,
  // "At measure": this far beyond the rest distance still counts as being in
  // position to launch an attack (he steps in from there).
  band: 0.35,
  // Distance error (m) at which the hold stops circling and simply walks in
  // or out.
  gain: 0.35,
  // OUT OF BREATH. Below the sim's exhaustion line he steps out this much
  // further than the rest distance, lowers his guard (a raised guard
  // regenerates at 0.35x: no rest at all) and stays there until his stamina
  // is back to a share of the pool drawn between these two numbers. The draw
  // is what keeps two identical fighters from getting their wind back on the
  // same tick, stepping in together and binding blades for ever.
  breatheOut: 0.4,
  breatheMin: 0.28, breatheMax: 0.46,
  // ... and a man who broke off EARLY (RANK.breathAt, veteranus and up) stays
  // out until he has this much more of his pool than the line he left at.
  breatheMore: [0.20, 0.35],
  // ... unless the other man is this far inside the rest distance (inside
  // the range his own light can start from): then there is no rest to be had.
  pressed: 0.25,
  // THE BREAK between bursts is taken this far beyond the rest distance
  // (spec 5.1 BREAK: "back out to rest distance + 0.4 m, guard up, recover";
  // 2.2: "both step out past 2.5 m").
  breakOut: 0.4,
};

/**
 * THE EXCHANGE, BY RANK (W04 finishing pass).
 *
 * Until the guard-cancel fix (see Brain.update) the brain threw away the last
 * blow of every burst, so the game had been balanced on an opponent that
 * attacked about half as often as its table said. With the brain throwing
 * what it starts, the things below — which used to be the same for a tiro and
 * for Flamma — carry the difference between ranks instead. As everywhere in
 * this file the difference is judgment and discipline, never a stat.
 *
 *   riposte   chance he TAKES the counter a stopped blow hands him (spec 5.2
 *             "takes a guaranteed punish"). It was 1.0 at every rank: of the
 *             blows a tiro landed on a beginner, 42% were ripostes.
 *   stopHit   chance he cuts at a man who walks into his range with his guard
 *             down and his sword still (spec: "walking forward and clicking
 *             stops working"). Rolled once per crossing.
 *   stepOut   chance he quick-steps back out to the measure after his own
 *             exchange when the other man is standing on top of him, if he
 *             has the breath (spec 5.2 "side-steps" row; 5.1 BREAK).
 *   breakScale  length of his break between exchanges, as a multiple of the
 *             style's own (spec 5.2 "break length": long for a tiro, short
 *             for a legend).
 *   cover     share of that break he keeps his guard up, from its start:
 *             cover first, then breathe (a raised guard regenerates at
 *             0.35x). It was the whole break at every rank, which made the
 *             lowest opponents the most disciplined turtles on the card.
 *   sidestep  chance he steps off a line his shield does not cover (spec 5.2
 *             "side-steps a thrust or heavy").
 *   breathAt  the share of his stamina pool below which he breaks off to
 *             get his breath back (never lower than the sim's exhaustion
 *             line). The low ranks fight until they gasp, as every rank did:
 *             measured AI against AI at veteranus, both men were below the
 *             exhaustion line 6 times a bout and crawled apart at 0.4 m/s
 *             (recovering x exhausted) after every exchange, which is where
 *             the time inside the measure went. From veteranus up a man
 *             stops while he still has the wind to step out.
 *   giveGround  how readily his feet give ground to keep the measure: the
 *             share of his backward speed he uses when the other man is
 *             inside the distance he wants. At 1.0 at every rank the hold
 *             was a perfect retreat: a beginner's blows, thrown at where the
 *             man had been 0.4 s ago, landed in the air 4.6 times a bout at
 *             tiro rank and each whiff was punished. A tiro mostly stands
 *             his ground and fights from where he is; keeping the measure
 *             against a man who walks in is what the higher ranks do.
 */
export const RANK = {
  tutor:     { riposte: 0.03, stopHit: 0.00, stepOut: 0.00, breakScale: 1.30, cover: 0.50, sidestep: 0.05, giveGround: 0.25, breathAt: 0.00 },
  tiro:      { riposte: 0.25, stopHit: 0.05, stepOut: 0.15, breakScale: 1.50, cover: 0.35, sidestep: 0.05, giveGround: 0.30, breathAt: 0.00 },
  gregarius: { riposte: 0.35, stopHit: 0.10, stepOut: 0.30, breakScale: 1.50, cover: 0.35, sidestep: 0.10, giveGround: 0.30, breathAt: 0.00 },
  veteranus: { riposte: 0.65, stopHit: 0.50, stepOut: 0.45, breakScale: 1.00, cover: 0.70, sidestep: 0.45, giveGround: 0.80, breathAt: 0.30 },
  primus:    { riposte: 0.80, stopHit: 0.65, stepOut: 0.60, breakScale: 0.90, cover: 0.80, sidestep: 0.60, giveGround: 0.90, breathAt: 0.30 },
  champion:  { riposte: 0.90, stopHit: 0.80, stepOut: 0.72, breakScale: 0.80, cover: 0.90, sidestep: 0.72, giveGround: 1.00, breathAt: 0.30 },
  legend:    { riposte: 0.95, stopHit: 0.90, stepOut: 0.80, breakScale: 0.70, cover: 1.00, sidestep: 0.80, giveGround: 1.00, breathAt: 0.30 },
};

/**
 * THE DUEL BRAIN'S RANK TABLE (W08, COMBAT_DIRECTION 5.2). Latency is the
 * SKILL table's. Read by Brain._duel for every man fighting a man.
 *
 *   guard      share of incoming blows he raises his guard to (spec: "guards a light")
 *   parry      share of those guards that are timed parries
 *   sidestep   share of thrusts and heavies he quick-steps
 *   kick       share of the times he finds a guard held over 1.2 s in kick range that he kicks it
 *   punish     share of guaranteed punishes he takes (spec 4.5)
 *   feint      share of his entries he feints
 *   chain      longest chain
 *   heavy      share of his entries that are heavies
 *   distErr    1-sigma error in the distance he holds (m)
 *   outOfRange share of entries thrown from a step too far (the mistake that teaches the whiff punish)
 *   breakLen   seconds of break after an exchange (x the style's patience)
 *   enter      chance per look (one look = one latency) that a man at measure, rested, steps in
 *   reserve    DISCIPLINE (target-mode fix-up): share of his pool he keeps in hand after an
 *              optional blow (a punish that is not a riposte, a stop-hit, a trade). Without
 *              it the brain spent on every opening and lived below 30% of its pool 28-63%
 *              of a duel (tools/rig/tgt_breath.mjs: v1 28%, l2 50%, g4 63%), so the
 *              rank table's quick-steps (stepReserve) and kicks (rested) almost never
 *              fired: 0 side-steps against 135 thrusts at v1. A tiro spends to empty.
 *   read       how much of the two READS he applies (target-mode fix-up, 2026-12-01): the
 *              spammer read (parry share x up to DUELAI.spamParry) and PRESS on a spent,
 *              wounded or broken man (spec 5.1). Reading a man is judgment, and judgment is
 *              what the ranks differ in (top of this file): a tiro barely notices that the
 *              man in front of him is gasping, a champion punishes it every time. At full
 *              strength from tiro up both reads made a 400 ms novice's clicking suicidal
 *              (measured: 60% of the damage he took at v1 came while he was spent in his own
 *              recovery or reeling from a spam-read parry).
 */
/**
 * ROUND 4 (2026-12-01) — the lead's design decisions, by rank (added columns):
 *   windup     LOW RANKS TELEGRAPH (D8a): his wind-ups x this (carried in the swing event's windupT)
 *   feintHeavy FROM VETERANUS UP HE FEINTS (D1b): share of his entries that start a heavy and cancel it
 *   hold       ... and DELAYS a blow: share of his blows whose wind-up he holds 0.10-0.25 s longer
 *   whiff      LOW RANKS FORGIVE (D8b): his rate of punishing a WHIFF = punish x this
 *   restAdj    ... and stand closer (m added to the rest distance): inside a beginner's reach
 *   pressSpent ... and do not press a spent man (0 = PRESS ignores the other man's empty tank)
 *   heavyPunish  a reel is punished with the heavy only from this rank (else the light) (D5)
 *   guardRead  HE READS A MAN WHO BLOCKS OR PARRIES MOST BLOWS (D1c): how strongly he then turns to
 *              the guard-breakers (kick, heavy)
 *   abort      a blow whose man has walked out of its reach is taken back before its commit point
 *              (judgment; a zero-delay retreat-and-punish script farmed the slow ranks' whiffs)
 *              ROUND 4 fourth pass: judged on where the man WILL be at the impact (his speed away x
 *              the wind-up left), and the same judgment holds a blow back before it starts
 *   waiterKick SHIP PASS (S1): THE KICK BEATS WAITING. Share of his entries against a WAITER (a man inside
 *              measure who has started no blow for DUELAI.waiterAfter s, or who parried two of his last
 *              three blows) that are a guard-breaker instead of a cut: the kick (it cannot be parried and
 *              lands on a man who is not guarding), a feint into the kick, or the heavy on a held guard
 *   tempo      HE VARIES HIS RHYTHM (D1b, fourth pass): each opener's wind-up is longer by U(0, tempo) s
 *              (tiro and gregarius a little too: a fixed wind-up met a 400 ms beginner's guard press
 *              exactly in the parry window — accidental parries),
 *              shown from its first frame (windupT): a fixed-delay guard no longer parries by rhythm
 */
export const DUEL_RANK = {
  // the tutor TEACHES: he steps in often (enter 0.30) so a student who only
  // answers (the turtle) has blows to answer (T2: every player who attacks
  // finishes t1); his blows are slow, single and pulled (mercy, _pullsBlows).
  tutor:     { guard: 0.50, parry: 0.00, sidestep: 0.05, kick: 0.00, punish: 0.03, feint: 0.00, chain: 1, heavy: 0.10, distErr: 0.45, outOfRange: 0.30, breakLen: 2.0, enter: 0.30, read: 0.00, reserve: 0.00, windup: 1.50, feintHeavy: 0.00, hold: 0.00, whiff: 0.10, restAdj: -0.30, pressSpent: 0, heavyPunish: 0, guardRead: 0.0, abort: 0.0, tempo: 0.00, waiterKick: 0.00 },
  tiro:      { guard: 0.45, parry: 0.00, sidestep: 0.15, kick: 0.15, punish: 0.25, feint: 0.00, chain: 2, heavy: 0.20, distErr: 0.45, outOfRange: 0.25, breakLen: 2.6, enter: 0.07, read: 0.20, reserve: 0.05, windup: 1.90, feintHeavy: 0.00, hold: 0.00, whiff: 0.30, restAdj: -0.30, pressSpent: 0, heavyPunish: 0, guardRead: 0.3, abort: 0.5, tempo: 0.10, waiterKick: 0.20 },
  gregarius: { guard: 0.58, parry: 0.06, sidestep: 0.30, kick: 0.35, punish: 0.45, feint: 0.00, chain: 2, heavy: 0.12, distErr: 0.40, outOfRange: 0.15, breakLen: 2.2, enter: 0.09, read: 0.40, reserve: 0.15, windup: 1.75, feintHeavy: 0.00, hold: 0.00, whiff: 0.50, restAdj: -0.15, pressSpent: 0, heavyPunish: 0, guardRead: 0.6, abort: 0.95, tempo: 0.12, waiterKick: 0.60 },
  veteranus: { guard: 0.70, parry: 0.14, sidestep: 0.45, kick: 0.55, punish: 0.65, feint: 0.12, chain: 3, heavy: 0.15, distErr: 0.22, outOfRange: 0.08, breakLen: 1.9, enter: 0.12, read: 0.65, reserve: 0.25, windup: 1.15, feintHeavy: 0.12, hold: 0.15, whiff: 1.00, restAdj: 0.00, pressSpent: 1, heavyPunish: 1, guardRead: 1.0, abort: 0.9, tempo: 0.30, waiterKick: 0.75 },
  primus:    { guard: 0.78, parry: 0.24, sidestep: 0.60, kick: 0.70, punish: 0.80, feint: 0.20, chain: 3, heavy: 0.25, distErr: 0.15, outOfRange: 0.04, breakLen: 1.5, enter: 0.12, read: 0.85, reserve: 0.30, windup: 1.05, feintHeavy: 0.20, hold: 0.22, whiff: 1.00, restAdj: 0.00, pressSpent: 1, heavyPunish: 1, guardRead: 1.0, abort: 0.95, tempo: 0.30, waiterKick: 0.85 },
  champion:  { guard: 0.85, parry: 0.34, sidestep: 0.72, kick: 0.80, punish: 0.90, feint: 0.28, chain: 3, heavy: 0.25, distErr: 0.10, outOfRange: 0.02, breakLen: 1.2, enter: 0.12, read: 1.00, reserve: 0.32, windup: 1.00, feintHeavy: 0.28, hold: 0.28, whiff: 1.00, restAdj: 0.00, pressSpent: 1, heavyPunish: 1, guardRead: 1.0, abort: 0.97, tempo: 0.26, waiterKick: 0.90 },
  legend:    { guard: 0.90, parry: 0.42, sidestep: 0.80, kick: 0.90, punish: 0.95, feint: 0.35, chain: 3, heavy: 0.25, distErr: 0.08, outOfRange: 0.00, breakLen: 1.0, enter: 0.12, read: 1.00, reserve: 0.35, windup: 1.00, feintHeavy: 0.35, hold: 0.32, whiff: 1.00, restAdj: 0.00, pressSpent: 1, heavyPunish: 1, guardRead: 1.0, abort: 1.0, tempo: 0.24, waiterKick: 0.95 },
};

/** SHIP PASS (S3a): the ranks a difficulty or mercy step lowers his decisions along, and which columns. */
export const DECISION_RANKS = ["tiro", "gregarius", "veteranus", "primus", "champion", "legend"];
export const DECISION_COLS = ["guard", "parry", "sidestep", "kick", "punish", "read", "guardRead", "feint", "feintHeavy", "hold", "pressSpent", "heavyPunish", "whiff", "waiterKick"];

/** Stamina the next blow of his chain costs (for the chain budget). */
function moveStampOf(f, chainPos) {
  const max = f.weapon.kind === "dual" ? 4 : 3;
  return chainPos >= max ? 14 * f.weapon.stamina / 12 : 10 * f.weapon.stamina / 12;
}

const DUEL_PARRY_WINDOW = DUEL.parryWindow;

/**
 * ARCHETYPE RULES (W11, COMBAT_DIRECTION 5.4), on top of the rank table.
 * POLEARM (hoplomachus, retiarius, eques): "keeps you exactly one step too
 * far away" — gives ground fully once a man is inside `closeAt`, steps back
 * out when he crosses it (at least `stepOut` of the crossings, if he has the
 * breath), and his point stops a man walking onto it (`stopHit` at least).
 */
export const ARCHETYPE = {
  polearm: { closeAt: 2.4, giveGround: 1.0, stepOut: 0.5, stopHit: 0.6, shove: 0.5, reserve: 0.25 },
  // by armatura (Fighter.armaturaId), spec 5.4 "how he fights":
  thraex:       { chain: 3 },                                  // chains of three
  crupellarius: { heavyOnly: true, reserve: 0 },               // every entry is heavy class; he swings until he is spent (combat.js: then helpless 2.5 s)
  // round 4 (D7): a lumbering giant — no guard, and he rarely side-steps (sidestepMult)
  // one great sweep at a time, long breaks between them until he roars at half health (round 4, D7)
  // ... and every man who stands in his reach recovering from a blow gets the sweep (softShare 1: a
  // giant who cannot be staggered answers a clicker's every cut)
  minotaur:     { noGuard: true, sidestepMult: 0.25, chainCap: 1, breakMult: 1.8, softShare: 1.6, wrath: 0.8 },   // finish lane: wrath (struck, he answers at once), softShare 1.0 -> 1.6 (every soft opening in his reach is taken)          // no guard at all (and the sim: no flinch from lights or kicks)
  dimachaerus:  { guardMult: 0.45, sidestepAdd: 0.25, chain: 4 }, // side-steps instead of guarding
  // round 4 (fourth pass, D4): "reach, evasion and one throw" (spec 5.4): no shield, so a bare trident
  // guard pays x1.5 and lets thrusts through; he steps the point instead of standing under it (as the
  // retiarius he was, a held guard drained him in four blocks and left him unable to poke: inclick g4)
  retiarius:    { guardMult: 0.5, sidestepAdd: 0.25 },
  murmillo:     { guardAdd: 0.08, sidestepMult: 0.3 },         // the wall; rarely side-steps
  secutor:      { guardAdd: 0.05, sidestepMult: 0.3 },
};
const archOf = (f) => ARCHETYPE[f.armaturaId] || {};

/** Duel brain constants that are not per rank. */
export const DUELAI = {
  chainReserve: 0.35,    // he continues a chain only if this share of his pool is left after the blow
  tradeBack: 0.6,
  softShare: 0.4,        // a soft opening (not guaranteed) is taken at this share of his punish rate
  passiveAfter: 8.0,     // s with no blow landed by either man (spec 6 "passivity") ...
  passiveEnter: 3.0,     // ... multiplies his entry rate by this
  // NOBODY STANDS STILL FOR LONG (round 4, D2): once neither man has THROWN a blow for
  // quietFrom s, every look he takes rolls to step in with a chance that ramps from 0 to 1
  // by quietCertain s — in every state, at every rank, wounded or not.
  quietFrom: 4.0, quietCertain: 8.0,
  // SURVIVE is careful, never passive: a wounded man steps in at this share of his rate.
  surviveEnter: 0.5,
  // THE NET IN THE DUEL (round 4, D3): a trident man casts from the netman's dance distance
  // (the committed brain's 1.6-3.1 m band) when the other man steps in on him or stands open in
  // a recovery or a reel (at his punish rate), and otherwise now and then (netIdle per look).
  // A cast is an event, not a metronome: after one he waits netGap s (+ up to netGapRand) before
  // he looks for the next (the sim's own cooldown is 8 s).
  netBand: [1.6, 3.1], netStepIn: 0.35, netIdle: 0.012, netGap: 14, netGapRand: 10,
  // SHIP PASS (S2): A MAN WHO WALKS STRAIGHT IN on the netman from netWalkBand m is netted: cast when he
  // will be inside the mesh's reach as it lands (his closing speed x the 0.9 s cast), at netWalkIn per
  // look, and the next cast is ready after the sim's own cooldown (netWalkGap) — then the trident
  netWalkBand: [2.5, 5.0], netWalkIn: 0.6, netWalkGap: 8,
  stepReserve: 0.30,     // ... and quick-steps only if this share is left after the step
  // SHIP PASS (S5): a man who has lost this share of his health in the last 3 s gets his turn: no new
  // blow at him (bar a riposte) until the window has passed (see _issue)
  burstEase: 0.18,
  // SHIP PASS (S3c): a man holding the attack token on the player keeps it while within tokenKeep m of
  // him, not hit since he took it, for at most tokenHold s; nobody takes it from behind him (tokenBehind
  // rad off the player's facing)
  tokenKeep: 3.2, tokenHold: 6.0, tokenBehind: 1.9,
  // SHIP PASS (S1): a man inside measure who has started no blow for this long is a WAITER
  waiterAfter: 4.0,   // ("about 3 s": at 3.0 the skilled reference, a counter-fighter who steps in every 2.2-4.6 s, was read as one and lost l2 7 -> 2 of 30; at 4.5 15 of 30; the waiters 0-6 of 30 either way)
  // round 4 (fourth pass, D8): the polearm's stop-hit / levelled point x this by rank (tutor none, tiro a third)
  poleStopByRank: { tutor: 0, tiro: 0.33 },
  // round 4 (D6): a step that ANSWERS a thrust or heavy (the rank table's "side-steps a thrust or
  // heavy") needs only this share left after it; 0.30 starved it (a secutor at 25-40 of 84 never
  // stepped: 0-1% of thrusts and heavies against the duelist v the table's 13-24%)
  stepReserveDefend: 0.10,
  spamWindow: 6.0,       // s: a man who has thrown this many blows ... (finish lane: was 5.0 - a clicker held to his stamina throws one every ~2 s)
  spamBlows: 3,          // ... inside the window is read as a spammer:
  spamParry: 4.0,        // his parry share x this (cap spamParryMax) and his guard share + spamGuard
  spamParryMax: 0.7, spamGuard: 0.15,
  spamNoGuard: 3.0,
  // (v71) a fighter whose own rank parries at least this share reads a spammer by parrying (the 'armed'
  // read below); one below it (tiro, gregarius) cannot, and on 'easy' he does not pull his blows on a man
  // who never covers instead (Brain sets self._coverRule; combat.js _uncovered)
  spamArmParry: 0.12,
  // (v71 fixer) THE LEVELLED POINT IS FOR A MAN PRESSING IN, NOT FOR A MAN FINISHING HIS OWN BLOW. 0: the point is not
  // levelled at a man in his own swing's recovery (his lunge carries him toward the spearman, so he read as "closing");
  // that opening is the PUNISH path's, at the rank's own punish rate (and a tiro's whiff forgiveness). 1: as before.
  // A man read as never covering (noGuardFoe: the walk-in clicker) still meets the point in his recovery: without that,
  // clicking won the spear on 'easy' again (cells, set A: crit walkclick t4 44 -> 68, g4 44 -> 69, mash g4 14 -> 39).
  // Measured (tools/rig/v71_diag.mjs --paths, t4 'normal', 60 seeds): 17.5 of the human player's ~100 damage taken a bout
  // was "recover|thrust|levelled" - the tiro spearman punishing every recovery at the stop-hit rate, past his punish 0.25.
  levelledOnRecover: 0,
  coverNoGuard: 1,
  coverAbove: 0.40,
  noGuardBlows: 2,       // his blows at a man, and ...
  noGuardFoeBlows: 4,    // ... that man's own blows, since that man last raised a guard: "he never covers" (the masher), and ...
  noGuardStopHit: 0.5,   // ... his walk-ins are cut at least this often      // below this share of his pool he does not hold a covering guard (he breathes)      // ... and has not raised a guard for this long
  reactAt: 0.6,          // a reaction cannot fire sooner than this x his latency into the wind-up (spec 5.1 DEFEND)
  parryLead: 0.07,       // s before the impact he presses for a parry (round 4: inside the 0.12 s window)
  holdMin: 0.10, holdMax: 0.25,   // round 4 (D1b): how much longer a delayed blow's wind-up is held
  guardReadOf: 6, guardReadAt: 4, // round 4 (D1c): of his last 6 blows at a man, 4 blocked or parried = "he blocks everything"
  kickGuardHeld: 1.2,    // s a guard must have been held before he kicks it
  breakOut: 0.4,         // m beyond the rest distance he takes his break (spec 5.1 BREAK)
  surviveOut: 0.3,       // m further out when he is wounded (SURVIVE)
  measureGuard: 0.5,     // share of MEASURE time with the guard up
  ring: [3.0, 3.5],      // m: a man waiting for the attack token holds this ring (spec 7.1)
  pressBreak: 0.5,       // PRESS: breaks x 0.5 ...
  pressHeavy: 1.5,       // ... heavy share x 1.5, kick share x 1.5
  woundedAt: 0.30,       // health share below which a man is "wounded" (spec 2.3)
  circleFlip: [2.0, 5.0],// s between changes of circling direction
};

/** Rhythm numbers that are not per rank. */
export const RHYTHM = {
  // Blows per exchange: a pressing style (patience < 0.6) throws two, the
  // others one. (These read 3 and 2 while the last one was being cancelled.)
  burstPressing: 2, burstPatient: 1,
  // Beast bouts (W13 owns them). The animal's own burst is the two it always
  // threw. The man's burst against it is chosen by measurement: see the log.
  burstBeast: 2, burstVsBeast: 2,
  // Break between exchanges, seconds: base + style patience x perPatience,
  // times the rank's breakScale and a champion's trait.
  breakBase: 0.9, breakPerPatience: 1.4,
  // He steps out only if this share of his stamina pool is left afterwards.
  stepOutReserve: 0.30,
  // ... and only when the other man is at least this far inside the rest
  // distance (standing where a light can start from).
  stepOutInside: 0.25,
  // A stop-hit needs the other man to be closing at least this fast (m/s).
  stopHitClosing: 0.8,
  // TEMPO. However the blows come about — the scored attack, a riposte, a
  // stop-hit — a man starts at most `tempoBlows` of them in any
  // `tempoWindow` seconds. With every blow now really thrown, a veteranus
  // could put a stop-hit, the chained second blow and a riposte into one
  // three-second stretch: measured on a beginner who cannot defend, the
  // worst three seconds of a bout rose from 52% of his health (before W04)
  // to 77%. Two blows in 3.1 s is the exchange the spec describes (2.2: "an
  // exchange lasts 2-4 s"; 4.7 asks for a cap on what three seconds can
  // cost); what differs by rank is everything else in the table above.
  tempoBlows: 2, tempoWindow: 3.1,
};

/** Per-style personality weights, applied on top of skill. */
export const STYLE = {
  pressure:  { advance: 1.35, retreat: 0.6, circle: 0.7, patience: 0.5 },
  spacer:    { advance: 0.65, retreat: 1.4, circle: 1.1, patience: 1.4 },
  flanker:   { advance: 0.9,  retreat: 0.9, circle: 1.7, patience: 1.0 },
  aggressor: { advance: 1.6,  retreat: 0.35, circle: 0.8, patience: 0.25 },
  beast:     { advance: 1.5,  retreat: 0.7, circle: 1.2, patience: 0.6 },
};

/**
 * Beast behaviour profiles. A big cat does not fence — it stalks, circles at
 * the edge of its charge range, commits to a lunge, then backs off.
 */
// A beast's edge is REACH and SPEED, not being a damage sponge. Tuned against
// probe_combat's 20-bout beast suite so a veteranus-rank murmillo wins roughly
// half — dangerous, but a fight the player can take. The first pass gave the
// tiger 150 hp / 34 dmg / 1.9 m reach against a murmillo's 115 hp / 26 / 1.35
// and it won 20 out of 20, which is not a fight, it is an execution.
export const BEAST_PROFILES = {
  tiger: {
    id: "tiger", name: "Tiger",
    hp: 172, damage: 33, reach: 1.85, speedMult: 1.28,
    windup: 0.46, active: 0.16, recover: 0.86,
    chargeRange: 6.5, stalkRange: 9.0, retreatHp: 0.24,
    style: "beast",
    desc: "Stalks the edge of your reach, then covers six metres in a blink.",
  },
  lion: {
    id: "lion", name: "Lion",
    // Retuned after the persona playtest proved the v3 matchup unwinnable by
    // timed defence: 153/153 successful dodges still lost 0/6 across five
    // timing settings, because the cadence outlasted the dodge stamina
    // economy and evasion paid nothing. Slower windup (readable), longer
    // recover (which the new dodge->recover penalty stretches further into a
    // real counter-window), softer paw. Still the heaviest thing on the card.
    hp: 205, damage: 34, reach: 1.95, speedMult: 1.10,
    windup: 0.62, active: 0.18, recover: 1.18,
    chargeRange: 6.0, stalkRange: 8.5, retreatHp: 0.18,
    style: "beast",
    desc: "Heavier and less patient than a tiger. Comes straight down the middle.",
  },
  // The AUROCHS (bestiary id "bison" — _makeBeast keys profiles by beast id).
  // Not a cat: half a tonne of charging bull. Slow to wind, brutal to catch,
  // nearly impossible to make retreat, with the longest commit range in the
  // game — the fight is matador work: bait the charge, punish the long
  // recover the dodge-grace mechanic stretches even further. Previously this
  // bout quietly spawned lion stats inside a tiger body, which is exactly the
  // advertised-but-not-shipped credibility hit the AAA audit ranked #5.
  bison: {
    id: "bison", name: "Aurochs",
    hp: 260, damage: 41, reach: 1.7, speedMult: 1.02,
    windup: 0.72, active: 0.20, recover: 1.35,
    chargeRange: 9.5, stalkRange: 12.0, retreatHp: 0.08,
    style: "beast",
    desc: "Half a tonne of Germanic aurochs. It does not stalk — it charges.",
  },
  panther: {
    id: "panther", name: "Panther",
    hp: 140, damage: 28, reach: 1.7, speedMult: 1.45,
    windup: 0.34, active: 0.14, recover: 0.66,
    chargeRange: 7.5, stalkRange: 10.0, retreatHp: 0.32,
    style: "beast",
    desc: "Fast, nervous, hit-and-run. Never stays inside your reach.",
  },
};

/**
 * One AI brain driving one Fighter.
 */
export class Brain {
  /**
   * @param {Fighter} self
   * @param {object} opts { skill, style, seed, combat }
   */
  constructor(self, { skill = "gregarius", style = null, seed = 7, combat = null, decisionDrop = 0 } = {}) {
    this.self = self;
    this.combat = combat;
    this.skill = SKILL[skill] || SKILL.gregarius;
    this.skillName = skill;
    this.rank = RANK[skill] || RANK.gregarius;
    // SHIP PASS (S3a): DIFFICULTY / MERCY. His DECISIONS (reads, guard, parry, riposte, punish, steps,
    // kicks, feints) come from a rank `decisionDrop` lower (never below tiro; the tutor is untouched);
    // his speed (latency, the telegraph, tempo) and his chain stay his own rank's.
    this.decisionDrop = 0;
    const low = DECISION_RANKS.indexOf(skill) >= 0 && decisionDrop > 0 ? DECISION_RANKS[Math.max(0, DECISION_RANKS.indexOf(skill) - decisionDrop)] : null;
    if (low && low !== skill) {
      this.decisionDrop = decisionDrop; this.decisionRank = low;
      this.skill = { ...this.skill };
      for (const k of ["punish", "blockChance", "dodgeChance"]) this.skill[k] = SKILL[low][k];
      this.rank = { ...this.rank };
      for (const k of ["riposte", "stopHit", "sidestep", "cover", "stepOut"]) this.rank[k] = RANK[low][k];
    }
    // The tutor teaches at a spacer's tempo regardless of the armatura's
    // native style — patience 1.4 stretches the between-burst breaks to
    // ~2.9 s, which is the room a first-time player learns in.
    if (skill === "tutor") style = "spacer";
    this.style = STYLE[style || (self.isBeast ? "beast" : "pressure")] || STYLE.pressure;
    this.rng = mulberry32(seed);

    // A TEACHER PULLS HIS BLOWS (t1, "Nobody dies"). combat.js reads this
    // flag: a blow from this man never takes a human opponent below 1 hp.
    // The mercy below is what he DOES about a struggling student; this is the
    // guarantee that a student cannot be finished by him whatever he does.
    if (skill === "tutor") self._pullsBlows = true;

    this.think = 0;             // time until the next decision
    this.decision = null;       // the latched decision
    this.circleDir = this.rng() < 0.5 ? 1 : -1;
    this.commitT = 0;           // how long we stay on the current decision
    // The duel brain (W08): rank table and state.
    this.dr = DUEL_RANK[skill] || DUEL_RANK.gregarius;
    // FINISH LANE (2026-12-07): A MAN WHO NEVER DEFENDS IS READ AT THE FIGHTER'S OWN RANK. The
    // difficulty and mercy steps lower his JUDGMENT of a man who fences; reading a man who swings
    // without pause and never covers (the spammer read below) is not judgment, it is what any
    // gladiator of that rank does to a clicker. Lowered with the rest, it let clicking win the
    // default difficulty up to the champions (critic, 2026-12-07: mash v5 30/30, m1 29/30).
    this.drOwn = this.dr;
    if (this.decisionRank) {
      this.dr = { ...this.dr };
      for (const k of DECISION_COLS) this.dr[k] = DUEL_RANK[this.decisionRank][k];
    }
    // V71 RULES LANE (2026-12-08): a man whose own rank cannot read a clicker by parrying (tiro, gregarius;
    // never the tutor) does not pull his blows on 'easy' for a player who has stopped covering (combat.js
    // _uncovered: Match gives the player his cover window on 'easy' only, so this is inert on 'normal').
    // (and the giant, who keeps no guard at all, so he cannot parry whatever his rank: ARCHETYPE.minotaur.noGuard)
    if (!self.isBeast) self._coverRule = skill !== "tutor" && (!(this.drOwn.parry >= DUELAI.spamArmParry) || (DUELAI.coverNoGuard && !!archOf(self).noGuard));
    // LOW RANKS TELEGRAPH (round 4, D8a): combat.js multiplies this man's wind-ups by it
    if (!self.isBeast) self._rankWindup = this.dr.windup || 1;
    this.D = {
      state: "approach", stateT: 0, react: null, plan: null, opening: null,
      nextFlip: 0, distOff: 0, nextOff: 0, guardUp: false, nextGuardT: 0,
      breakT: 0, blows: 0, chainStop: false, lastSeqSeen: 0, fooledT: 0,
      enterAt: 0, lastLook: -1,
    };
  }

  /**
   * Who he fights. Alone against one man (or as or against a beast): the
   * nearest living enemy, as always. In a GROUP fight of men (W08/W13, spec
   * 7.1) the pairs spread out: a man prefers a hostile nobody else is on, an
   * ally leaves the player's own man (the nearest hostile to the player) to
   * the player, and the choice is sticky (re-weighed every second, changed
   * only for a clearly better one) so nobody flickers between two targets.
   */
  target() {
    if (!this.combat) return null;
    const s = this.self, C = this.combat;
    let best = null;
    let bd = Infinity;
    let hostiles = 0, friends = 0;
    for (const f of C.fighters) {
      if (!f.alive) continue;
      if (f.team === s.team) { if (f !== s) friends++; continue; }
      hostiles++;
      const d = Math.hypot(f.x - s.x, f.z - s.z);
      if (d < bd) { bd = d; best = f; }
    }
    const group = !s.isBeast && best && !best.isBeast && (hostiles > 1 || friends > 0);
    if (group) {
      const now = C.time || 0;
      const cur = this._groupTarget && this._groupTarget.alive ? this._groupTarget : null;
      if (!cur || now >= (this._retargetAt || 0)) {
        this._retargetAt = now + 1.0;
        const player = C.fighters.find((f) => f.isPlayer && f.alive);
        let pNear = null;
        if (player && player.team === s.team) {
          let pd = Infinity;
          for (const f of C.fighters) if (f.alive && f.team !== player.team && !f.isBeast) { const d = Math.hypot(f.x - player.x, f.z - player.z); if (d < pd) { pd = d; pNear = f; } }
        }
        const score = (f) => {
          let sc = Math.hypot(f.x - s.x, f.z - s.z);
          for (const o of C.fighters) {
            if (o === s || !o.alive || o.team === f.team || o.isBeast) continue;
            const on = o.isPlayer ? null : o._aiTarget;
            if (on === f.id || (o.isPlayer && pNear === f)) sc += 2.5;
          }
          if (f === pNear) sc += 2.0;           // the player's man is his
          if (f === cur) sc -= 1.0;             // stay with the man you are fighting
          return sc;
        };
        let pick = null, ps = Infinity;
        for (const f of C.fighters) { if (!f.alive || f.team === s.team || f.isBeast) continue; const sc = score(f); if (sc < ps) { ps = sc; pick = f; } }
        this._groupTarget = pick || best;
      }
      best = this._groupTarget;
      bd = Math.hypot(best.x - s.x, best.z - s.z);
    }
    s._aiTarget = best ? best.id : null;
    this._dist = bd;
    this._lastTarget = best;
    return best;
  }

  // =========================================================================
  // THE DUEL BRAIN (W08, COMBAT_DIRECTION 5.1-5.3)
  // =========================================================================
  //
  // States: APPROACH (walk to rest distance, never run inside 5 m) -> MEASURE
  // (hold it, circle, guard up about half the time, bait) -> ENTER (step in
  // with a move chosen by distance and his state) -> CHAIN (continue a landed
  // light up to the rank's chain) -> BREAK (out to rest + 0.4 m, guard up,
  // breathe). Across all of them: DEFEND (one latched answer per incoming
  // blow, by its class, never sooner than 0.6 x latency into its wind-up) and
  // PUNISH (spec 4.5's guaranteed openings, taken at the rank's rate).
  // Modifiers: PRESS (he is wounded / spent / guard-broken / reeling: shorter
  // breaks, more heavies and kicks) and SURVIVE (self wounded: further out,
  // more guard, attacks only as punishes; named champions never).
  //
  // Difficulty is still reaction, judgment and discipline (top of this file):
  // the rank table is choices, never stats.

  _duel(t, dist, dt) {
    const s = this.self, R = this.dr, D = this.D, C = this.combat;
    const now = C ? C.time : 0;
    const dx = t.x - s.x, dz = t.z - s.z;
    const cmd = { face: Math.atan2(dx, dz) };
    const ms = this._measure(t);
    const lat = this.skill.latency;
    const busy = s.phase === PHASE.WINDUP || s.phase === PHASE.ACTIVE;
    const canGuard = !s.shieldBroken && !s.guardBroken;
    const champ = !!s.champion || !!s._traitDieHard;
    if (this._fightT0 === undefined) this._fightT0 = now;
    D.stateT += dt;

    // what his eyes have taken in: the gap as of his last look (one latency old)
    this.think -= dt;
    if (this.think <= 0) { this.think = lat * (0.75 + this.rng() * 0.5); this._seenDist = dist; D.look = true; } else D.look = false;

    // ---- exchange bookkeeping -------------------------------------------
    const enteredWindup = s.phase === PHASE.WINDUP && this._prevSelfPhase !== PHASE.WINDUP;
    this._prevSelfPhase = s.phase;
    if (enteredWindup) this._wuDist = dist;
    if (enteredWindup) { (this._blows || (this._blows = [])).push(now); if (this._blows.length > 8) this._blows.shift(); D.blows++; this._blowsUncovered = (this._blowsUncovered || 0) + 1; }
    // round 4: A MAN WHO GIVES GROUND ON EVERY WIND-UP (judgment, by rank): at the moment each of his
    // blows is released, was the man walking away from it? Two of his last three -> he is read as a
    // backer for 10 s: he steps in with the point (the thrust outreaches a man backing off a cut) or
    // closes with a quick-step before the cut, instead of throwing cuts into the air.
    if (s.phase === PHASE.ACTIVE && this._relSeq !== s.swingSeq && !s.isBeast) {
      this._relSeq = s.swingSeq;
      // he gave ground during the wind-up: the gap at the release is wider than at its start
      const gave = dist - (this._wuDist ?? dist) + (s._lungeDone || 0);
      const h = (this._backHist || (this._backHist = [])); h.push(gave > 0.25 ? 1 : 0); if (h.length > 3) h.shift();
      if (h.reduce((p, q) => p + q, 0) >= 2 && this.rng() < (R.read || 0) + 0.3) this._backerUntil = now + 10;
    }
    // round 4 (D1c): what became of each of his blows at this man (read for the guard-breakers)
    {
      const o = s._outcome;
      if (o && o.seq !== this._outSeqSeen && o.kind === "whiff") { this._outSeqSeen = o.seq; this._whiffs = (this._whiffs || 0) + 1; }
      if (o && o.on === t.id && o.seq !== this._outSeqSeen && o.kind !== "whiff") {
        this._outSeqSeen = o.seq;
        const m = (this._outHist || (this._outHist = new Map()));
        const h = m.get(t.id) || []; h.push(o.kind); if (h.length > 10) h.shift(); m.set(t.id, h);
      }
    }
    // the passivity clock (D2): the last blow thrown by either man of this pair (a net cast counts)
    if (this._lastBlowT === undefined) this._lastBlowT = now;
    // (round 4, fourth pass: only a blow started within its reach of the other man counts — a heavy
    // thrown at the air from 3 m is not fighting, and it used to keep the clock quiet for ever)
    if ((enteredWindup && dist <= (s._strike || 0) + (s._lungeCap || 0) + 0.3) || ((s.netWindupT || 0) > 0 && dist <= FEEL.netRange + 0.3)) this._lastBlowT = now;
    // (ship pass, S1) when the other man last STARTED a blow of his own, anywhere (the waiter read)
    if (this._foeBlowT === undefined) this._foeBlowT = now;
    // (a riposte is the parry's answer, not a blow he chose to start: it does not clear the read — a man
    // who only parries and ripostes is the waiter this read is for)
    if ((t.swingSeq || 0) !== (this._waitSeq || 0)) { this._waitSeq = t.swingSeq || 0; if (!(t._move && t._move.id === "riposte")) this._foeBlowT = now; }
    if ((t.swingSeq || 0) !== (this._quietFoeSeq || 0) || (t.netWindupT || 0) > 0) {
      const counts = (t.swingSeq || 0) !== (this._quietFoeSeq || 0) ? dist <= (t._strike || 0) + (t._lungeCap || 0) + 0.3 : dist <= FEEL.netRange + 0.3;
      this._quietFoeSeq = t.swingSeq || 0;
      if (counts) this._lastBlowT = now;
    }
    const quiet = now - this._lastBlowT;

    const tHp = t.hp / t.maxHp, sHp = s.hp / s.maxHp;
    const press = tHp < DUELAI.woundedAt || (R.pressSpent !== 0 && t.stamina < FEEL.exhaustedThreshold) || t.guardBroken ||
      (t.phase === PHASE.STAGGER && t.react && t.react !== "interrupt" && t.react !== "clash");
    const survive = sHp < DUELAI.woundedAt && !champ && this.skillName !== "tutor";
    const mercy = this._mercy(t);
    const style = this.style;
    const restD = ms.rest + (survive ? DUELAI.surviveOut : 0) + (R.restAdj || 0);
    // SHIP PASS (S6): THE TUTOR PULLS HIS BLOWS BELOW THE STUDENT'S MERCY LINE instead of stopping
    // them (combat.js reads _mercyNow: half damage, and never below 1 hp as always)
    if (this.skillName === "tutor") s._mercyNow = mercy;
    // SHIP PASS (S6): A LESSON (match.tutorLesson): for a few seconds the tutor offers exactly the
    // opening the tutorial is teaching
    const lesson = this.skillName === "tutor" && this._lesson && now < this._lesson.until ? this._lesson.kind : null;
    if (lesson === "guard" && !busy && canGuard) {
      // "kick a held guard": he stands at measure behind a covering guard (a plain block) and waits
      cmd.block = true; cmd.plainGuard = true;
      this._holdMeasure(cmd, dx, dz, dist, Math.min(restD, 1.6));
      D.state = "measure"; D.stateT = 0; D.react = null;
      return cmd;
    }

    // ---- the attack token: a man waiting for it holds the ring (spec 7.1) ----
    const tokenHeldByOther = this._tokenHeldByOther(t);

    // ---- DEFEND ----------------------------------------------------------
    if (t.blocking) { this._foeGuardT = now; this._blowsUncovered = 0; this._foeUncovered = 0; }
    const tm = t._move;
    const aimed = t._lungeTarget ? t._lungeTarget === s : Math.abs(angleDelta(t.facing, Math.atan2(-dx, -dz))) < 0.9;
    const reachNow = tm ? t._strike + Math.max(0, t._lungeCap - t._lungeDone) + 0.15 : t.weapon.reach * 1.15;
    // The answer is held through the blow's strike window too: the hit
    // resolves on an ACTIVE tick, and a guard dropped the tick the wind-up
    // ended was down when it landed (or up, by update order: a coin toss).
    const incoming = (t.phase === PHASE.WINDUP || (t.phase === PHASE.ACTIVE && !(t._hitThisSwing && t._hitThisSwing.has(s.id)))) &&
      tm && !tm.pursuit;
    if (incoming && aimed && dist <= reachNow + (t.phase === PHASE.ACTIVE ? 0.3 : 0)) {
      const key = t.id + ":" + t.swingSeq;
      if (!D.react || D.react.key !== key) D.react = this._chooseDefence(t, key, tm, dist);
      const r = D.react;
      if (t.phaseT >= r.at) {
        const impactIn = t.phase === PHASE.ACTIVE ? 0 : C._windup(t) - t.phaseT;
        // A PLAIN GUARD THAT COMES UP LATE IS NO GUARD. Under timing-only
        // rules a guard raised inside the parry window IS a parry, so a slow
        // man's late guard would turn the rank table's "guards" into free
        // parries (measured: a tiro thraex, parry share 0, parried 9 of a
        // novice's 66 blows). If his guard cannot be up before the window
        // opens he was too slow: he takes the blow, unless it was already up.
        if (r.kind === "guard" && !r.checked) {
          r.checked = true;
          // target-mode fix-up: the late guard is still a GUARD, pressed as a plain
          // block (cmd.plainGuard: this press can never parry). Turning it into no
          // guard at all left a tiro unable to stop anything quicker than 0.45 s
          // (0.6 x his latency): the masher's thrusts and every light walked
          // through the rank table's "guards 45%" (t4 masher 40 of 40).
          if (!s._guardCmd && impactIn < DUEL_PARRY_WINDOW + 0.02) r.plain = true;
        }
        if ((r.kind === "guard" || r.kind === "parry") && !busy && canGuard) {
          // a parry is a fresh press late; a guard comes up now
          cmd.block = r.kind === "guard" || impactIn <= r.lead;
          if (r.plain && r.kind === "guard") cmd.plainGuard = true;
          // waiting to press late means the key must be up; a guard raised
          // moments ago is kept (letting it go now would be a wasted tap)
          if (r.kind === "parry" && !cmd.block && s._guardCmd && C.time - s._guardPressAt < 0.32) cmd.block = true;
          D.guardUp = cmd.block;
          this._holdMeasure(cmd, dx, dz, dist, restD);
          return cmd;
        }
        // round 4 (D4a): a step clears a thrust or heavy only in the last 0.25 s of its wind-up, so
        // he steps on the READ (r.stepLead before the impact); a low rank mistimes it more often
        if (r.kind === "step" && !r.fired && s.canAct() && !s.committed() && ((r.back && !r.timed) || impactIn <= r.stepLead)) {
          r.fired = true;
          cmd.dodge = true;
          // to the side (a heavy or thrust) or straight back (a light)
          const side = r.back ? 0 : this.circleDir;
          cmd.moveX = side ? (-dz / dist) * side : -dx / dist;
          cmd.moveZ = side ? (dx / dist) * side : -dz / dist;
          return cmd;
        }
        if (r.kind === "away" && !busy) {
          // back and a little to his side (ship pass): straight back pinned a man against the wall,
          // walking on the spot under a heavy (probe_combat's worst 3 s); the slant slides along it
          const sd = this.circleDir;
          const ax = -dx / dist + 0.6 * (-dz / dist) * sd, az = -dz / dist + 0.6 * (dx / dist) * sd, al = Math.hypot(ax, az) || 1;
          cmd.moveX = ax / al; cmd.moveZ = az / al;
          return cmd;
        }
        if (r.kind === "trade" && s.canAttack() && !mercy && dist <= this._commitFor("light") && this._canSpare("light") && this._recentLoss(t) < DUELAI.burstEase * t.maxHp && this._claimAttackToken(t)) {
          cmd.attack = true; cmd.attackDir = DIR.HIGH; cmd.fast = true; this._path = "trade";
          return cmd;
        }
        // THE STOP-HIT (round 4, D6): a slow blow begun at his thrust's range is answered with the
        // thrust, which beats a wind-up before its commit point
        if (r.kind === "stophit" && !r.fired && s.canAttack() && !mercy && dist <= this._commitFor("thrust") && this._canSpare("thrust") && this._claimAttackToken(t)) {
          r.fired = true;
          this._issue(cmd, "thrust", t, true); this._path = "def-stophit";
          return cmd;
        }
      }
    } else if (D.react) {
      // THE FEINT LANDS: a guard raised against a blow that vanished hangs
      // for one look before he catches up (bait it, cancel, cut).
      if (D.react.kind === "guard" && t.phase !== PHASE.ACTIVE && t.phase !== PHASE.RECOVER && !(D.fooledT > 0)) D.fooledT = lat;
      D.react = null;
    }
    if (D.fooledT > 0) {
      D.fooledT -= dt;
      if (canGuard && !busy) { cmd.block = true; return cmd; }
    }

    // ---- a blow whose man has walked out of its reach is taken back (round 4, judgment) ----
    if (s.phase === PHASE.WINDUP && s._move && s._move.feint && canGuard && !(D.plan && D.plan.feintAt !== undefined && D.plan.seq === s.swingSeq) &&
        s.phaseT < C._windup(s) * s._move.feint && s._abortSeq !== s.swingSeq) {
      const left = Math.max(0, s._lungeCap - s._lungeDone);
      // round 4 (fourth pass): where he WILL be at the impact — his speed away from the blow x the
      // wind-up still to run (the brain sees him going; a fixed 0.3 m test let a man who backs off
      // every wind-up at walking pace collect a whiff from every slow blow)
      const atImpact = this._gapAt(t, Math.max(0, C._windup(s) - s.phaseT));
      // SHIP PASS (S5): judged at the LAST moment the blow can still be taken back (its commit point),
      // where the wind-up left to run is shortest and his man's course is best known. Judged from the
      // first tick, a walk extrapolated over a 0.4-0.9 s wind-up took back blows that would have landed
      // on a man who stopped or turned (probe_combat, replayed: 10 of 50 aborts would have struck).
      const lastChance = s.phaseT >= C._windup(s) * s._move.feint - 2.5 / 60;
      // ... and only of a man who is ALREADY beyond what the blow can still reach and going further
      // (a walk extrapolated alone cannot see a man about to turn back in)
      const beyondNow = dist - s._strike - left;
      const leaving = atImpact - dist >= 0.3 * Math.max(0, C._windup(s) - s.phaseT);   // walking away at 0.3 m/s or more
      // (not a heavy: its long wind-up is the other man's time to choose, and the stop-hit thrust it
      // invites brings him back into it — replayed, the aborted heavies met his blade)
      const heavyish = s._move.id === "heavy" || s._move.id === "jump";
      if (lastChance && !heavyish && beyondNow > 0.05 && leaving && atImpact > s._strike + left + 0.12) {   // he will be out of it (0.12 m: one tick of a step's travel)
        s._abortSeq = s.swingSeq;
        if (this.rng() < (R.abort ?? 0)) {
          // (round 4, fourth pass) a blow taken back because he walked out of it IS a blow he gave
          // ground on: it counts toward the backer read (aborted blows never reached the release,
          // so a man who backed off every wind-up was never read as one)
          const h = (this._backHist || (this._backHist = [])); h.push(1); if (h.length > 3) h.shift();
          if (h.reduce((p, q) => p + q, 0) >= 2 && this.rng() < (R.read || 0) + 0.3) this._backerUntil = now + 10;
          cmd.block = true; cmd._feint = true; cmd.cancelWhy = "abort"; return cmd;
        }
      }
    }

    // ---- the blow in flight: his own feint --------------------------------
    if (s.phase === PHASE.WINDUP && D.plan && D.plan.feintAt !== undefined && D.plan.seq === s.swingSeq &&
        s.phaseT >= D.plan.feintAt && canGuard) {
      D.plan.feintAt = undefined;
      cmd.block = true; cmd._feint = true; cmd.cancelWhy = "feint";
      D.plan.then = D.plan.after === "kick" ? "kick" : "light";
      D.plan.after = "refeint";
      return cmd;
    }
    if (busy) {
      // committed: keep stepping with the blow (the sim moves him), nothing else
      return cmd;
    }

    // ---- CHAIN: a landed light continues, a blocked one covers ----------
    const out = s._outcome && s._outcome.seq === s.swingSeq ? s._outcome : null;
    // KICK, THEN CUT (round 4, D6): the kick that opened his guard was thrown for the light that
    // follows it, inside his reel (the kick no longer ends the chain)
    // (round 4, fourth pass: and a spearman's butt-strike that drove an unguarded man back out onto
    // the point is followed by the point)
    // (ship pass, S1: and after ANY kick that landed — an unguarded man is flinched and cannot parry it)
    if (s.phase === PHASE.RECOVER && s._swingRec && s._move && s._move.id === "kick" && out && (out.kind === "opened" || out.kind === "hit") && !mercy) {
      if (s.canAttack() && dist <= this._commitFor("light") + 0.3) { this._issue(cmd, "light", t, true); this._path = "kick-follow"; D.state = "enter"; D.stateT = 0; return cmd; }
      if ((s._chainWinT || 0) > 0 && s.phaseT <= s._chainWinT) { cmd.moveX = dx / dist; cmd.moveZ = dz / dist; return cmd; }
    }
    if (s.phase === PHASE.RECOVER && s._swingRec && s._move && s._move.id === "light" && out) {
      // (round 4, fourth pass, D5/D8: the archetype's longer chain — the thraex's three — only from
      // veteranus up; a gregarius thraex's full chain took 42% of a 100-hp beginner in 2.5 s)
      const cap = this._chainMax();
      const wantMore = out.kind === "hit" ? s.chain < cap : (out.kind === "blocked" && this.rng() < R.punish * 0.25 && s.chain < cap && !D.chainStop);
      // he chains only what he can pay for and still have a guard and a step
      // left (spec 4.6: "chaining is the expensive thing")
      const budget = s.stamina - moveStampOf(s, s.chain + 1) >= s.maxStamina * DUELAI.chainReserve;
      // (ship pass, S5: the beaten man's turn holds inside a chain too)
      if (wantMore && !mercy && budget && (s._chainWinT || 0) > 0 && this._recentLoss(t) < DUELAI.burstEase * t.maxHp) {
        if (s.canAttack()) { cmd.attack = true; cmd.attackDir = DIR.HIGH; this._path = "chain"; }
        return cmd;
      }
      if (out.kind === "blocked") D.chainStop = true;
    }
    if (s.phase === PHASE.IDLE || (s.phase === PHASE.RECOVER && s._chainEnded)) D.chainStop = false;

    // an exchange ended (his recovery after the last blow of it): BREAK
    if (D.state === "enter" && (s.phase === PHASE.RECOVER || s.phase === PHASE.STAGGER) && !this._chainLive()) {
      const pat = 0.5 + 0.5 * style.patience;
      D.state = "break"; D.stateT = 0;
      const roared = s.armaturaId === "minotaur" && s.hp < s.maxHp * 0.5;
      D.breakT = R.breakLen * pat * (this._noGuardRead ? DUELAI.pressBreak : press ? 1 - (1 - DUELAI.pressBreak) * R.read : 1) * (s._traitBreakScale || 1) * (roared ? 1 : (archOf(s).breakMult || 1)) * (0.8 + 0.4 * this.rng());
      D.coverT = D.breakT * (survive ? 0.9 : 0.6);
      D.stepOut = undefined;
      // SHIP PASS (S1): A WAITER WHO STEPS THE KICK is kicked again before he has his breath back (a
      // step costs him 18-26, the kick 10): the break after an evaded kick at a waiter is short
      const ko = s._outcome && s._outcome.seq === s.swingSeq ? s._outcome : null;
      if (ko && ko.move === "kick" && ko.kind === "evaded" && this._waiter(t, dist)) { D.breakT *= 0.3; D.coverT = 0; }
    }

    // A MAN WHO NEVER COVERS (judgment): no guard raised for DUELAI.noGuardRead
    // seconds of a fight — he is not fencing, he is swinging. Hit him: trade
    // back into his recoveries, step in more often, cut him as he walks in.
    // (counted as blows of HIS OWN that met no guard: a man who covers half of
    // what he sees resets it; one who never does is read after three)
    if (t.phase === PHASE.WINDUP && t.swingSeq !== this._foeSeqCounted) { this._foeSeqCounted = t.swingSeq; this._foeUncovered = (this._foeUncovered || 0) + 1; }
    const noGuardFoe = (this._blowsUncovered || 0) >= DUELAI.noGuardBlows && (this._foeUncovered || 0) >= DUELAI.noGuardFoeBlows;
    this._noGuardRead = noGuardFoe;
    // ---- THE GIANT TURNS ON THE MAN WHO STRUCK HIM (finish lane, 2026-12-07) ----
    // He has no guard and lights do not stagger him, so a man who stands in his reach poking him
    // through his long recovery and his breaks traded with him and won (critic: clicking took m1
    // 29 of 30 on the default difficulty). Struck within archetype.wrath s, he answers with his sweep
    // the moment he is free - a telegraphed opener (the read is the back roll), not a free answer.
    if (archOf(s).wrath && D.look && !mercy && s.phase === PHASE.IDLE && now - (s._hurtT ?? -99) <= archOf(s).wrath &&
        dist <= this._commitFor("light") && s.canAttack() && t.phase !== PHASE.DODGE && this._claimAttackToken(t)) {
      // (a man pressed against him is booted off first - the kick's follow-up sweep is his chain)
      const wmv = dist <= this._commitFor("kick") && s.stamina >= moveStamina(s.weapon, MOVE_CLASSES.kick) + moveStamina(s.weapon, MOVE_CLASSES.light) ? "kick" : "light";
      D.state = "enter"; D.stateT = 0; D.plan = { mv: wmv };
      this._issue(cmd, wmv, t, false); this._path = "wrath:" + wmv;
      if (s.phase === PHASE.IDLE && cmd.attack) return cmd;
    }

    // ---- PUNISH: spec 4.5's openings, at the rank's rate -------------------
    const opening = this._opening(t);
    if (opening && D.look) {
      const key = opening.key;
      if (D.openKey !== key) {
        D.openKey = key;
        // a guaranteed punish at the rank's rate; trading back into an open,
        // unguarded recovery at DUELAI.tradeBack (spec 5.3 t2: "he trades
        // back on an unarmoured starter kit")
        // a man in the net is helpless: any rank takes that (round 4, D3)
        // (round 4, fourth pass) a man impaled on his point is the spearman's whole art: taken at
        // the polearm stop-hit rate at least
        const impaled = t.react === "impaled" && s.weapon.kind === "polearm";
        let p = opening.netted ? 1 : impaled ? Math.max(R.punish, ARCHETYPE.polearm.stopHit) : noGuardFoe ? Math.max(R.punish, DUELAI.tradeBack) : opening.soft ? R.punish * (archOf(s).softShare ?? DUELAI.softShare) : (opening.kind === "riposte" ? Math.max(R.punish, 0.5) : R.punish);
        // LOW RANKS FORGIVE A WHIFF (round 4, D8b)
        if (opening.whiff && opening.light) p *= R.whiff ?? 1;   // (a whiffed light; a whiffed heavy or thrust is punished at full rate)
        D.openTake = !mercy && this.rng() < p;
      }
    }
    if (opening && D.openKey === opening.key && D.openTake && s.canAttack() && this._claimAttackToken(t)) {
      const mv = this._punishMove(opening, dist);
      if (mv && (opening.kind === "riposte" || !opening.soft || this._canSpare(mv))) {
        if (dist <= this._commitFor(mv)) {
          D.openTake = false;
          D.state = "enter"; D.stateT = 0;
          this._issue(cmd, mv, t, true);   // a punish is an answer: no rank telegraph (round 4)
          this._path = "punish:" + opening.kind + (opening.soft ? "/soft" : "") + (opening.whiff ? "/whiff" : "");
          return cmd;
        }
        if (dist <= this._commitFor(mv) + 1.0) { cmd.moveX = dx / dist; cmd.moveZ = dz / dist; return cmd; }
      }
    }

    // ---- PASSIVITY (round 4, D2): nobody has thrown a blow for a while: step in ----
    // (a man who has breath for a blow is not "resting" once the quiet clock runs: the winded hold
    // used to return before an entry ever ran, and a stepping-out winded man never got his wind back)
    if (quiet >= DUELAI.quietFrom && s.stamina >= FEEL.exhaustedThreshold + 10) this._winded = null;
    if (D.look && quiet >= DUELAI.quietFrom && D.state !== "enter" && !tokenHeldByOther && s.canAttack() &&
        s.stamina >= FEEL.exhaustedThreshold + 10 &&
        this.rng() < clamp((quiet - DUELAI.quietFrom) / (DUELAI.quietCertain - DUELAI.quietFrom), 0, 1)) {
      D.plan = this._planEntry(t, dist, press);
      if (archOf(s).heavyOnly && s.stamina >= FEEL.exhaustedThreshold + 22) D.plan.mv = "heavy";
      D.state = "enter"; D.stateT = 0; D.passive = true; this._winded = null;
    }

    // ---- out of breath: step out and breathe (W04, kept) ---------------------
    if (!this._winded && s.stamina < Math.max(FEEL.exhaustedThreshold, s.maxStamina * this.rank.breathAt)) {
      const u = this.rng();
      this._winded = { until: s.maxStamina * Math.max(HOLD.breatheMin + u * (HOLD.breatheMax - HOLD.breatheMin),
        this.rank.breathAt > 0 ? this.rank.breathAt + HOLD.breatheMore[0] + u * (HOLD.breatheMore[1] - HOLD.breatheMore[0]) : 0) };
    }
    if (this._winded) {
      if (s.stamina >= this._winded.until) this._winded = null;
      else if (dist >= ms.rest - HOLD.pressed) {
        this._holdMeasure(cmd, dx, dz, dist, restD + HOLD.breatheOut);
        return cmd;
      } else {
        // pressed while out of breath: cover and give ground; a step out if he can afford one
        if (s.canAct() && !s.committed() && s.stamina - FEEL.dodgeStamina >= s.maxStamina * DUELAI.stepReserve && now - (this._windStepT ?? -99) > 3 && this.rng() < this.rank.stepOut * dt * 2) {
          this._windStepT = now;
          cmd.dodge = true; cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist;
          return cmd;
        }
        // ... with the guard DOWN: a raised guard breathes at 0.35x and breaks
        // on an empty tank; the parry (free) and his feet are what he has
        this._holdMeasure(cmd, dx, dz, dist, restD + HOLD.breatheOut);
        return cmd;
      }
    }

    // ---- THE NET ON A MAN WHO WALKS STRAIGHT IN (ship pass, S2) ----
    if (s.weaponId === "trident" && D.look && !busy && !mercy && (s.netCd || 0) <= 0 && !(s.netT > 0) && s.canAct() && !s.disarmed &&
        dist >= DUELAI.netWalkBand[0] && dist <= DUELAI.netWalkBand[1] && now >= (this._netWalkReadyAt || 0) && Math.abs(angleDelta(s.facing, Math.atan2(dx, dz))) < 0.4) {
      const toward = -((t.vx || 0) * dx + (t.vz || 0) * dz) / Math.max(dist, 1e-4);
      const atCast = dist - toward * FEEL.netWindup;
      if (toward >= RHYTHM.stopHitClosing && atCast >= 1.2 && atCast <= FEEL.netRange - 0.15 && this.rng() < DUELAI.netWalkIn && !tokenHeldByOther) {
        this._netWalkReadyAt = now + DUELAI.netWalkGap; this._netReadyAt = Math.max(this._netReadyAt || 0, now + DUELAI.netWalkGap);
        cmd.net = true; D.state = "break"; D.stateT = 0; D.breakT = 1.4; D.coverT = 0; D.stepOut = false; this._path = "net-walkin"; return cmd;
      }
    }
    // ---- THE NET (round 4, D3): the retiarius's own verb, cast from his dance distance ----
    if (s.weaponId === "trident" && D.look && !busy && !mercy && (s.netCd || 0) <= 0 && !(s.netT > 0) && s.canAct() && !s.disarmed &&
        dist >= DUELAI.netBand[0] && dist <= DUELAI.netBand[1] && Math.abs(angleDelta(s.facing, Math.atan2(dx, dz))) < 0.4) {
      const toward = -((t.vx || 0) * dx + (t.vz || 0) * dz) / Math.max(dist, 1e-4);
      const open = t.phase === PHASE.RECOVER || t.phase === PHASE.STAGGER;
      const p = open ? 0.6 * R.punish : toward >= RHYTHM.stopHitClosing ? DUELAI.netStepIn : DUELAI.netIdle;
      if (now >= (this._netReadyAt || 0) && !tokenHeldByOther && this.rng() < p) { this._netReadyAt = now + DUELAI.netGap + this.rng() * DUELAI.netGapRand; cmd.net = true; D.state = "break"; D.stateT = 0; D.breakT = 1.4; D.coverT = 0; D.stepOut = false; return cmd; }
    }

    // ---- STOP-HIT: a man walking in on him, guard down (W04, kept) ---------
    {
      const inside = dist <= this._commitFor("light");
      const toward = -((t.vx || 0) * dx + (t.vz || 0) * dz) / Math.max(dist, 1e-4);
      const walkingIn = inside && toward >= RHYTHM.stopHitClosing && !t.blocking &&
        (t.phase === PHASE.IDLE || (t.phase === PHASE.RECOVER && !t._swingRec));
      const pole = s.weapon.kind === "polearm" ? ARCHETYPE.polearm : null;
      // (round 4, fourth pass, D8: the spearman's point is judgment too — a tiro levels it at a man
      // walking in a third as often; the gregarius and up at the archetype's full rate)
      const poleStop = pole ? pole.stopHit * (DUELAI.poleStopByRank[this.skillName] ?? 1) : 0;
      const shp = Math.max(this.rank.stopHit, noGuardFoe ? DUELAI.noGuardStopHit : 0, poleStop);
      if (walkingIn && !this._wasWalkingIn && !mercy && this.rng() < shp) this._stopHitT = 0.3;
      // the spearman steps back out when a man crosses into his close range
      if (pole && !busy && dist < pole.closeAt && (this._poleOutside ?? true) && !mercy) {
        this._poleOutside = false;
        // (round 4, fourth pass: his defence, at the answering step's reserve — the duel reserve left a
        // spent netman standing helpless inside his own point while a man stabbed him: inclick g4)
        // (and not while his levelled point can answer instead: a man in guard with the jab's price in
        // hand meets him with the point, and a second step inside 1 s costs 26 — two of them emptied him)
        const canJab = s.phase === PHASE.IDLE && s.stamina >= moveStamina(s.weapon, MOVE_CLASSES.thrust) * DUEL.levelledStamina;
        if ((!canJab || (hafted(s.weapon) && dist < s.weapon.reach * MEASURE.polearmCloseFraction)) && now - (s._lastStepT ?? -99) > DUEL.stepRepeatWindow &&
            s.canAct() && !s.committed() && s.stamina - FEEL.dodgeStamina >= s.maxStamina * DUELAI.stepReserveDefend && this.rng() < Math.max(this.rank.stepOut, pole.stepOut)) {
          cmd.dodge = true; cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist;
          return cmd;
        }
      }
      if (pole && dist >= pole.closeAt + 0.3) this._poleOutside = true;
      // THE LEVELLED POINT (round 4, fourth pass, D4c): a man pressing in on the spearman inside his
      // point's range, not himself mid-blow, gets the point — once per look at the polearm's stop-hit
      // rate, untelegraphed and at the jab's own price (combat.js makes it the levelled jab: 0.33 s,
      // impales a closing man). The rank's reserve does not hold it back: it is his guard.
      if (pole && D.look && !busy && s.phase === PHASE.IDLE && !mercy && toward >= DUEL.impaleClosing &&
          dist >= s.weapon.reach * MEASURE.polearmCloseFraction && dist <= this._commitFor("light") &&   // (the point is levelled at range: not inside, even for the fork)
          t.phase !== PHASE.WINDUP && t.phase !== PHASE.ACTIVE && (DUELAI.levelledOnRecover || noGuardFoe || !(t.phase === PHASE.RECOVER && t._swingRec)) && s.canAttack() &&
          s.stamina >= moveStamina(s.weapon, MOVE_CLASSES.thrust) * DUEL.levelledStamina && this._recentLoss(t) < DUELAI.burstEase * t.maxHp && this.rng() < poleStop && this._claimAttackToken(t)) {
        D.state = "enter"; D.stateT = 0; D.plan = { mv: "thrust" };
        cmd.attack = true; cmd.attackDir = DIR.THRUST; cmd.fast = true; this._path = "levelled";
        cmd.moveX = dx / dist; cmd.moveZ = dz / dist;
        return cmd;
      }
      // THE SHIELD OR THE BOOT (spec 5.4 polearms "keeps you exactly one step too
      // far away"; target-mode fix-up). A man who has got inside the point and
      // stays there (the walk-in masher: t4 hoplomachus lost 40 of 40, his
      // half-damage thrusts against a man at 1.1-1.5 m) is driven back out with a
      // bash or a kick (spec 4.5: 0.8 m and a flinch on an unguarded man), once
      // per look while he stays inside, when the man is not himself mid-blow
      // (attack beats kick) and the brain can spare it.
      if (pole && !busy && D.look && dist < pole.closeAt - 0.5 && dist <= this._commitFor("kick") &&
          t.phase !== PHASE.WINDUP && t.phase !== PHASE.ACTIVE && !mercy && s.canAttack() &&
          s.stamina >= moveStamina(s.weapon, MOVE_CLASSES.kick) && this.rng() < Math.max(R.kick, pole.shove) && this._claimAttackToken(t)) {
        D.state = "enter"; D.stateT = 0; D.plan = { mv: "kick" };
        this._issue(cmd, "kick", t, true); this._path = "pole-shove";   // a defence, not an opener: no telegraph (round 4, fourth pass)
        return cmd;
      }
      this._wasWalkingIn = walkingIn;
      if (this._stopHitT > 0) {
        this._stopHitT -= dt;
        if (inside && s.canAttack() && s.stamina >= FEEL.exhaustedThreshold && this._canSpare("light") && this._claimAttackToken(t)) {
          this._stopHitT = 0;
          D.state = "enter"; D.stateT = 0;
          // SHIP PASS (S1): a WAITER who walks in to draw the stop-hit (and parry it, and riposte) is met
          // with the kick, which no guard parries (fanparry v5: 67 of its parries were drawn stop-hits)
          // (out of the kick's reach he lets the waiter come on into it rather than cut into his parry)
          const readW = this._waiter(t, dist) && this.rng() < (R.waiterKick || 0);
          const kickIt = readW && dist <= this._commitFor("kick") + 0.3;
          // (against a man whose parries he has seen — two of his last three blows parried or stepped — or the
          // player read as a waiter: another brain does not wait to parry, and skipping every stop-hit between
          // two AIs only lengthened their fights, probe_combat 86.8 -> 94.5 s)
          if (readW && !kickIt && (this._parriedMost(t) || t.isPlayer)) { this._stopHitT = 0; }
          else { this._issue(cmd, kickIt ? "kick" : "light", t, true); this._path = kickIt ? "stophit-walkin/kick" : "stophit-walkin"; }
          return cmd;
        }
      }
    }

    // ---- BREAK -------------------------------------------------------------
    if (D.state === "break") {
      // STEP BACK OUT (W04, kept): the break opens the distance only with a
      // step against a man who follows; decided once per break, by rank.
      if (D.stepOut === undefined && s.canAct() && !s.committed()) {
        const crowded = dist < ms.rest - RHYTHM.stepOutInside;
        const breath = s.stamina - FEEL.dodgeStamina >= s.maxStamina * RHYTHM.stepOutReserve;
        D.stepOut = crowded && breath && !mercy && this.rng() < this.rank.stepOut;
        if (D.stepOut) { cmd.dodge = true; cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist; return cmd; }
      }
      D.breakT -= dt; D.coverT -= dt;
      this._holdMeasure(cmd, dx, dz, dist, restD + DUELAI.breakOut);
      const armedB = this.drOwn.parry >= DUELAI.spamArmParry && this._recentFoeBlows(t) >= DUELAI.spamBlows && now - (this._foeGuardT ?? -99) > DUELAI.spamNoGuard;
      // (the tutor leaves the opening his student is learning to take: no cover)
      if (D.coverT > 0 && canGuard && !armedB && !archOf(s).noGuard && this.skillName !== "tutor" && s.stamina > s.maxStamina * DUELAI.coverAbove) cmd.block = true;
      if (D.breakT <= 0) { D.state = "measure"; D.stateT = 0; D.enterAt = now + lat; }
      return cmd;
    }

    // ---- group: waiting for the token -------------------------------------
    if (tokenHeldByOther) {
      const ring = DUELAI.ring[0] + (DUELAI.ring[1] - DUELAI.ring[0]) * (0.5 + 0.5 * Math.sin(now * 0.7 + s.x));
      this._holdMeasure(cmd, dx, dz, dist, Math.max(ring, restD));
      return cmd;
    }

    // ---- ENTER: step in with a move chosen by distance and his state --------
    if (D.state === "enter") {
      const plan = D.plan;
      if (!plan || D.stateT > 2.5) { D.state = "measure"; D.stateT = 0; D.plan = null; }
      else {
        if (plan.after === "refeint" && s.canAttack()) { plan.after = null; plan.mv = plan.then || "light"; }
        // a spearman inside his own point bashes instead of poking (see _canSpare)
        if (hafted(s.weapon) && plan.mv !== "kick" && dist < s.weapon.reach * MEASURE.polearmCloseFraction) plan.mv = "kick";
        const from = this._commitFor(plan.mv) + (plan.long ? 0.5 : 0);
        // closing on a man who backs off every wind-up: a quick-step in, then the cut from close
        if (plan.stepIn && dist > from * 0.75 && dist <= from + 1.2 && s.canAct() && !s.committed() && s.stamina - FEEL.dodgeStamina >= 20) {
          plan.stepIn = false; cmd.dodge = true; cmd.moveX = dx / dist; cmd.moveZ = dz / dist; return cmd;
        }
        // round 4 (fourth pass): HE DOES NOT START A BLOW AT A MAN WHO WILL BE GONE (judgment, R.abort,
        // decided once per entry): a man walking away from him is followed until the blow will land
        if (plan.judge === undefined) plan.judge = this.rng() < (R.abort ?? 0);
        const goneAtImpact = plan.judge && plan.mv !== "jump" && !this._willReach(t, plan.mv, dist);
        if (dist <= from && !goneAtImpact && s.canAttack() && this._claimAttackToken(t)) {
          // (round 4, fourth pass) a spearman's butt-strike inside his own point is his defence: untelegraphed
          this._issue(cmd, plan.mv, t, plan.mv === "kick" && s.weapon.kind === "polearm"); this._path = "enter:" + (D.passive ? "quiet:" : "") + plan.mv + (plan.waiter ? "/waiter" : "");
          if (plan.feint && plan.mv !== "kick") { plan.seq = s.swingSeq + 1; plan.feintAt = (plan.mv === "heavy" ? 0.40 + 0.15 * this.rng() : 0.3) * C._windup(s) || 0.15; plan.feint = false; }
          return cmd;
        }
        if (plan.mv === "thrust" && t._move === undefined) { /* nothing */ }
        cmd.moveX = dx / dist; cmd.moveZ = dz / dist;     // the step in
        if (plan.mv === "light" || plan.mv === "kick") { cmd.attackDir = DIR.HIGH; }
        return cmd;
      }
    }

    // ---- MEASURE ------------------------------------------------------------
    if (D.state !== "measure") { D.state = "measure"; D.stateT = 0; }
    if (now >= D.nextOff) {
      D.nextOff = now + 2 + this.rng() * 3;
      D.distOff = this._gauss() * R.distErr;
      if (this.rng() < 0.5) this.circleDir *= -1;
    }
    if (now >= D.nextGuardT) {
      D.nextGuardT = now + 1 + this.rng() * 1.5;
      D.guardUp = this.rng() < (survive ? 0.85 : DUELAI.measureGuard);
    }
    this._holdMeasure(cmd, dx, dz, dist, restD + D.distOff);
    // against a man who keeps throwing the same blow, a parrying fighter keeps
    // his guard DOWN between blows (a held guard cannot parry: the re-arm)
    const armed = this.drOwn.parry >= DUELAI.spamArmParry && this._spamSeen && this._recentFoeBlows(t) >= DUELAI.spamBlows && now - (this._foeGuardT ?? -99) > DUELAI.spamNoGuard;
    if (D.guardUp && canGuard && !armed && !archOf(s).noGuard && this.skillName !== "tutor" && s.stamina > s.maxStamina * DUELAI.coverAbove) cmd.block = true;
    // he swings like clockwork and never covers: as he comes inside his own
    // thrust range the guard is waiting for it (spec 5.3 t2: "he blocks")
    if (noGuardFoe && canGuard && !armed && s.stamina > s.maxStamina * 0.2 &&
        dist <= strikeRange(t.weapon, MOVE_CLASSES.thrust) * MEASURE.lungeStop + lungeCap(MOVE_CLASSES.thrust) + 0.2) cmd.block = true;
    // decide to enter
    const lastHit = Math.max(s._lastHitT ?? -99, t._lastHitT ?? -99, this._fightT0 ?? now);
    const passive = now - lastHit > DUELAI.passiveAfter;
    const rested = s.stamina > s.maxStamina * (this._noGuardRead || passive ? 0.3 : 0.45);
    // (the tutor's offered blows under mercy are entries he telegraphs, never an answer: while his own
    // riposte window is open he lets it go, as probe_combat's mercy check asks)
    const tutorOffer = this.skillName === "tutor" ? (mercy && (s._riposteT || 0) > 0 ? 0 : lesson ? 2.0 : mercy ? 0.5 : 1) : (mercy ? 0 : 1);
    if (D.look && rested && tutorOffer > 0 && now >= D.enterAt && dist <= restD + 1.2 &&
        this.rng() < tutorOffer * R.enter * (survive ? DUELAI.surviveEnter : 1) * (press ? 1 + R.read : 1) * (noGuardFoe ? 3 : 1) * (passive ? DUELAI.passiveEnter : 1) * (1 / Math.max(0.5, style.patience))) {
      D.plan = this._planEntry(t, dist, press);
      // the lesson's blow: slow heavies to parry, or thrusts to side-step
      if (lesson === "heavy") D.plan = { mv: "heavy", feint: false, long: false };
      else if (lesson === "thrust") D.plan = { mv: "thrust", feint: false, long: false };
      // a heavy into a man who swings without covering is interrupted by his next swing
      if (noGuardFoe && D.plan.mv === "heavy") D.plan.mv = "light";
      if (archOf(s).heavyOnly && s.stamina >= FEEL.exhaustedThreshold + 22) D.plan.mv = "heavy";
      D.state = "enter"; D.stateT = 0;
    }
    return cmd;
  }

  /** One latched answer to an incoming blow, by its class (spec 4.5, 5.1 DEFEND). */
  _chooseDefence(t, key, tm, dist) {
    const R = this.dr, s = this.self;
    const at = DUELAI.reactAt * this.skill.latency * (0.8 + 0.4 * this.rng());
    const canGuard = !s.shieldBroken && !s.guardBroken;
    const stepCost = this.combat.time - (s._lastStepT ?? -99) < 1.0 ? 26 : FEEL.dodgeStamina;
    const breath = s.stamina > stepCost + 4;
    const cls = tm.id;
    const r = this.rng();
    const lead = DUELAI.parryLead * (0.8 + 0.4 * this.rng());
    // READING A SPAMMER (judgment, by rank): a man who has thrown three blows
    // in five seconds is predictable — the same blow from the same distance —
    // and a fighter's eye times it. His parry share rises, and his guard.
    const now = this.combat.time;
    const seen = (this._foeBlows || (this._foeBlows = new Map()));
    let hist = seen.get(t.id); if (!hist) { hist = []; seen.set(t.id, hist); }
    hist.push(now); while (hist.length && now - hist[0] > DUELAI.spamWindow) hist.shift();
    // ... who keeps swinging without ever covering: a fighter who also guards is fencing, not spamming
    const spam = hist.length >= DUELAI.spamBlows && now - (this._foeGuardT ?? -99) > DUELAI.spamNoGuard;
    const A = archOf(s);
    // (finish lane: against a spammer his own rank's guard, parry and read, whatever the difficulty)
    const Rs = spam ? this.drOwn : R;
    const sp = spam ? Rs.read : 0;
    // Spiculus's trait (spec 5.4 "duelist: parry share x1.6"; round 4 S10: it only widened his window)
    const parryP = A.noGuard ? 0 : Math.min(spam ? DUELAI.spamParryMax : 1, Rs.parry * (1 + (DUELAI.spamParry - 1) * sp) * (s.trait === "duelist" ? 1.6 : 1));
    const guardP = A.noGuard ? 0 : Math.min(0.97, (Rs.guard + (A.guardAdd || 0)) * (A.guardMult ?? 1) + DUELAI.spamGuard * sp);
    const sideP = Math.min(0.95, Rs.sidestep * (A.sidestepMult ?? 1) + (A.sidestepAdd || 0));
    const stepOk = breath && s.stamina - stepCost >= s.maxStamina * DUELAI.stepReserveDefend;
    // A SPENT MAN PARRIES OR TAKES IT: a held guard with nothing in the arms
    // breaks (reel, half the blow, perhaps the blade on the sand); the parry
    // costs nothing. So below the blow's guard price he guards only to parry.
    const gCost = (tm.guardDmg || 8) * (t.weapon.damage / 26) * (s.shieldId !== "none" && !s.shieldBroken ? 1 - 0.35 * s.shield.stability : 1.5);
    const spentGuard = s.stamina < gCost * 1.3;
    this._spamSeen = spam;
    let kind = "none", back = false, timed = false;
    if (this._mercy(t)) kind = canGuard ? "guard" : "none";
    else if (cls === "kick") {
      // SHIP PASS (S1): a kick now lands on a man who is not guarding (and opens one who is). Attacking
      // beats it (a blow already in flight, or a quick one thrown into its slow wind-up), a step on the
      // read clears it, and walking out of its short reach is the last resort; a raised guard is the one
      // wrong answer.
      const near = dist <= this._commitFor("light");
      if (near && !s.blocking && this.rng() < Math.max(R.punish, 0.5)) kind = "trade";
      else if (stepOk && this.rng() < Math.min(0.9, sideP + 0.3)) { kind = "step"; back = true; timed = true; }
      else kind = "away";
    }
    else if (cls === "thrust" || cls === "heavy") {
      if (r < sideP && stepOk) kind = "step";
      else if (canGuard && this.rng() < guardP) kind = this.rng() < Math.min(0.9, parryP * (cls === "heavy" ? 1.5 : 1)) ? "parry" : "guard";
      // round 4 (D6): a held guard is beaten down by a heavy; a man who knows it (his judgment,
      // R.read) backs out of its reach instead of standing under it — and against a heavy thrown
      // from the far end of its reach (it needs its whole lunge) any man walks back out of it
      if (cls === "heavy" && kind !== "step") {
        const far = dist > strikeRange(t.weapon, MOVE_CLASSES.heavy) * 1.05;
        if (far ? this.rng() < 0.5 + 0.5 * (R.read || 0) : (kind === "guard" && this.rng() < (R.read || 0) * 0.6)) kind = "away";
      }
    } else if (canGuard && r < guardP) kind = this.rng() < parryP ? "parry" : "guard";
    else if (stepOk && this.rng() < sideP * (A.guardMult !== undefined ? 1 : 0.25)) { kind = "step"; back = true; }
    if (kind === "guard" && spentGuard) kind = R.parry > 0 && this.rng() < Math.min(0.9, parryP * 2) ? "parry" : "none";
    // round 4 (D6): the thrust is the answer to a slow wind-up begun at range — a heavy (or the
    // player's held press) out of his light's reach is stop-hit at his punish rate
    if ((cls === "heavy") && !this._mercy(t) && dist > this._commitFor("light") * 0.85 && dist <= this._commitFor("thrust") &&
        s.stamina > 30 && this.rng() < R.punish * 0.7) kind = "stophit";
    // SHIP PASS (S5): A SLOW HEAVY IS SEEN BY ANYONE. A low rank's heavy winds up for the best part of
    // a second (the rank telegraph): a man of any rank who has no other answer to it does not stand
    // under it (probe_combat's worst 3 s after the chain fix: a tiro secutor's 1.0 s heavy took a
    // bare-headed tiro dimachaerus 35% in one blow). Walking back is no answer — the telegraphed heavy
    // steps further in proportion (round 4) — so he steps it on the read if he has the breath, or
    // covers (a heavy beats a guard down, but only 35% of it comes through)
    if (cls === "heavy" && kind === "none" && !this._mercy(t) && this.combat._windup(t) >= 0.85 && t.armaturaId !== "minotaur") kind = stepOk ? "step" : canGuard ? "guard" : "away";
    // ... and the "walk back out of a heavy" answer (round 4) only works when its lunge cannot follow
    // him: a heavy's step (0.95 m, longer still with the rank telegraph) out-walks a man backing off at
    // 1.5 m/s for most of a second. When it can follow, he steps it on the read, or covers.
    if (cls === "heavy" && kind === "away" && t.armaturaId !== "minotaur") {
      const T = Math.max(0, this.combat._windup(t) - t.phaseT);
      const gain = 1.5 * T - Math.max(0, (t._lungeCap || 0) - (t._lungeDone || 0));
      if (dist + gain <= (t._strike || 0) + 0.1) kind = stepOk ? "step" : canGuard ? "guard" : "away";
    }
    // ... and a man with his back to the wall cannot walk out of anything: he steps aside on the read
    if (kind === "away" && cls !== "kick" && stepOk && this._nearWall(0.86)) kind = "step";
    // round 4 (D4a): when he lets his step go, s before the impact: a veteranus and up inside the
    // last 0.25 s; below that his timing spreads (an early step is followed by the point)
    const sharp = ["veteranus", "primus", "champion", "legend"].includes(this.skillName);
    // (ship pass, S5: a slow, telegraphed heavy — most of a second — is easy to time for any rank)
    const slowHeavy = cls === "heavy" && this.combat._windup(t) >= 0.85;
    const stepLead = 0.07 + (sharp || slowHeavy ? 0.15 : 0.45) * this.rng();
    return { key, kind, at, lead, back, timed, fired: false, stepLead };
  }

  /** A guaranteed opening on him right now (spec 4.5), or null. */
  _opening(t) {
    const s = this.self;
    if ((s._riposteT || 0) > 0 && s._duelRiposte) return { kind: "riposte", key: "r" + s._riposteGrantT };
    if (t.phase === PHASE.STAGGER) {
      // round 4 (D6): a kicked-open guard is punished with the quick cut that fits inside its reel
      const big = t.react === "reel" || t.react === "guard_break" || t.react === "parried" || t.react === "heavy_spent" || t.react === "winded";
      return { kind: big ? "heavy" : "light", key: "s" + t.swingSeq + ":" + (t._reelImmuneUntil || 0).toFixed(2) + t.react };
    }
    if (t.phase === PHASE.RECOVER && t._swingRec) {
      const o = t._outcome && t._outcome.seq === t.swingSeq ? t._outcome : null;
      if (!o) return null;
      const mv = o.move;
      if (o.kind === "whiff") return { kind: "light", key: "w" + o.seq, whiff: true, light: mv === "light" || mv === "light3" };
      if (o.kind === "evaded") return { kind: mv === "heavy" ? "heavy" : "light", key: "e" + o.seq };
      if (o.kind === "blocked" && o.on === s.id) {
        if (mv === "heavy") return { kind: "thrust", key: "b" + o.seq };
        if (mv === "light3" || mv === "thrust" || mv === "kick") return { kind: "light", key: "b" + o.seq };
      }
    }
    if (t.netT > 0) return { kind: "light", key: "n" + Math.floor(t.netT), netted: true };
    // Not guaranteed, but open: he is still recovering from a blow that
    // landed and has not covered (spec 2.2 "his recovery is long; B steps in").
    if (t.phase === PHASE.RECOVER && t._swingRec && !t.blocking && !t._guardPending && t.phaseT > 0.05) {
      const o = t._outcome && t._outcome.seq === t.swingSeq ? t._outcome : null;
      if (o && (o.kind === "hit" || o.kind === "leaked" || o.kind === "opened")) return { kind: "light", key: "o" + o.seq, soft: true };
    }
    return null;
  }

  /** Share of his last blows at `t` that were blocked or parried, above the read's line (0..1). */
  _guardRead(t) {
    const h = this._outHist && this._outHist.get(t.id);
    if (!h || h.length < DUELAI.guardReadAt) return 0;
    const n = h.slice(-DUELAI.guardReadOf).filter((k) => k === "blocked" || k === "parried").length;
    return n >= DUELAI.guardReadAt ? 1 : 0;
  }

  /**
   * A WAITER (ship pass, S1): a man inside his measure who has started no blow of his own for
   * DUELAI.waiterAfter s, or who parried two of the last three blows thrown at him.
   */
  _waiter(t, dist) {
    const now = this.combat ? this.combat.time : 0;
    const ms = this._measure(t);
    if (!ms || dist > ms.rest + 0.8) return false;
    if (now - (this._foeBlowT ?? now) >= DUELAI.waiterAfter) return true;
    return this._parriedMost(t);
  }

  /** Two of his last three blows at `t` were parried (ship pass, S1). */
  _parriedMost(t) {
    const h = this._outHist && this._outHist.get(t.id);
    // (a kick of his that the man stepped counts with a parry: both are a man answering, never starting)
    return !!(h && h.length >= 3 && h.slice(-3).filter((k) => k === "parried" || k === "evaded").length >= 2);
  }

  /** The move a punish is taken with. */
  _punishMove(op, dist) {
    const s = this.self;
    const spent = s.stamina < FEEL.exhaustedThreshold;
    if (op.kind === "riposte") return "light";        // the sim makes it the riposte
    // round 4 (D5): a heavy into a reeling man only from the rank that does it (else the light)
    if (op.kind === "heavy" && !spent && s.stamina > 30 && this.dr.heavyPunish) return "heavy";
    if (op.kind === "thrust" || (op.kind === "heavy" && dist > this._commitFor("light"))) return "thrust";
    return dist > this._commitFor("light") + 0.05 ? "thrust" : "light";
  }

  /** What he steps in with from measure (spec 5.1 ENTER). */
  _planEntry(t, dist, press) {
    const R = this.dr, s = this.self;
    const spent = s.stamina < FEEL.exhaustedThreshold;
    const pole = s.weapon.kind === "polearm";
    const k = press ? 1 + (DUELAI.pressHeavy - 1) * R.read : 1;
    const plan = { mv: "light", feint: false, long: this.rng() < R.outOfRange };
    // SHIP PASS (S1): THE KICK BEATS WAITING. Against a man who waits for his blows to parry them he
    // does not walk onto the parry with a cut: he kicks (unparryable; it lands on a man not guarding),
    // feints into the kick, or brings the heavy down on a held guard.
    if (this._waiter(t, dist) && !spent && this.rng() < (R.waiterKick || 0) && s.armaturaId !== "minotaur") {
      const u = this.rng();
      if (t.blocking && !pole && u < 0.35) { plan.mv = "heavy"; plan.long = false; }
      // (a waiter who keeps backing out of the kick's short reach is closed on with a quick-step first)
      else if (u < 0.70 || pole || !(R.feintHeavy > 0)) { plan.mv = "kick"; plan.long = false; plan.stepIn = !pole && this._parriedMost(t) && this.rng() < 0.6; }   // (feints from the ranks that feint)
      else { plan.mv = "heavy"; plan.feint = true; plan.after = "kick"; plan.long = false; }
      plan.waiter = true;
      return plan;
    }
    // HE READS A MAN WHO BLOCKS OR PARRIES MOST BLOWS (round 4, D1c) and turns to the guard-breakers
    const gr = this._guardRead(t) * (R.guardRead || 0);
    if (gr > 0 && this.rng() < gr) {
      plan.mv = dist <= this._commitFor("kick") + 0.8 && !pole ? "kick" : (!spent ? "heavy" : "light");
      if (pole && dist > this._commitFor("kick") + 0.2) plan.mv = !spent && this.rng() < 0.5 ? "heavy" : "thrust";
      plan.read = true;
    } else if (t.blocking && t.blockHeldT > DUELAI.kickGuardHeld - 0.6 && dist <= this._commitFor("kick") + 0.8 && this.rng() < R.kick * k) plan.mv = "kick";
    else if (!spent && this.rng() < R.heavy * k) plan.mv = "heavy";
    else if (pole || (s.weapon.dirs.includes(DIR.THRUST) && dist > this._commitFor("light") + 0.1 && this.rng() < 0.55)) plan.mv = "thrust";
    // a man read as backing off every wind-up gets the point (round 4)
    if (this._backerUntil && this.combat.time < this._backerUntil && !spent && plan.mv === "light") {
      // the point if his blade has one; a curved blade (the sica) closes with a quick-step in first
      if (s.weapon.dirs.includes(DIR.THRUST) && dist <= this._commitFor("thrust") + 0.2) { plan.mv = "thrust"; plan.long = false; }
      else { plan.stepIn = true; plan.long = false; }
    }
    // THE GIANT LEAPS (round 4, D7; spec 5.4): from 2.8-6 m the minotaur closes with his jump — a
    // quarter of his entries, and most of them once the man keeps backing out of his sweeps
    if (s.armaturaId === "minotaur" && !spent && dist >= 2.8 && dist <= 6.0) {
      const h = (this._outHist && this._outHist.get(t.id)) || [];
      const backing = (this._whiffs || 0) >= 2;
      if (this.rng() < (backing ? 0.75 : 0.25)) { plan.mv = "jump"; plan.long = false; this._whiffs = 0; return plan; }
      void h;
    }
    // FROM VETERANUS UP HE FEINTS (round 4, D1b): he starts a heavy and cancels it, then cuts
    if (!plan.read && !spent && this.rng() < (R.feintHeavy || 0)) { plan.mv = "heavy"; plan.feint = true; }
    if (plan.mv === "kick") plan.long = false;
    return plan;
  }

  /** Start the blow `mv` this tick (the command fields the player's keys would give). */
  _issue(cmd, mv, t, fast = false) {
    // a man does not throw a blow he cannot half pay for (the sim would let
    // him, into debt): a riposte (6) is always affordable
    const s = this.self;
    // SHIP PASS (S6): the tutor throws SINGLE blows (DUEL_RANK.tutor chain 1): no blow of his starts
    // out of his own swing's recovery (the screen lane saw light, light, light3 from his punish and
    // stop-hit paths, which continued his chain)
    if (this.skillName === "tutor" && s.phase === PHASE.RECOVER && s._swingRec) return;
    // SHIP PASS (S5): NO PATH CONTINUES A CHAIN PAST HIS RANK'S LENGTH. A punish, a stop-hit or a
    // trade started out of his own swing's recovery continues the chain in the sim, so a tiro (chain 2)
    // threw light, light, light3 (probe_combat's worst 3 s, 42% of a tiro dimachaerus: a tiro secutor's
    // third blow was a "punish"). Out of his recovery past his chain he waits for the next opener.
    // (The cut after his own kick is the kick's payoff, not a chain link: allowed.)
    if (s.phase === PHASE.RECOVER && s._swingRec && !(s._move && s._move.id === "kick") && s.chain >= this._chainMax()) return;
    // SHIP PASS (S5): ONE EXCHANGE, THEN HIS TURN. A man who has just lost DUELAI.burstEase of his
    // health inside 3 s is not hit again until that window has passed (a riposte his own parry earned
    // excepted): the next blow after a landed chain used to be a punish of the beaten man's whiff, a
    // fourth blow in 3.5 s (probe_combat's worst 3 s: a veteranus murmillo's chain plus the punish,
    // 37% of a thraex). A behaviour of the brain (spec 4.5 "one follow-up, never a lock"), not a damage
    // rule: the blow is not thrown at all.
    // (finish lane, 2026-12-07: the riposte is no longer excepted. It used to whiff on the parried man's
    // knock (combat.js parry), so the exception cost nothing; landing, a riposte after a landed chain
    // took a murmillo 42% in 3 s in probe_combat's duels. He keeps the reel his parry bought.)
    if (t && this._recentLoss(t) >= DUELAI.burstEase * t.maxHp) return;
    const cls = this._cls(mv);
    if (cls && !((s._riposteT || 0) > 0) && s.stamina < moveStamina(s.weapon, cls)) return;
    // an archetype with a chain cap (the giant: one sweep at a time) does not continue a chain
    // out of his recovery by any path (round 4, D7)
    const capA = archOf(s).chainCap;
    // (round 4, fourth pass: the cut that follows his own kick is the kick's payoff, not a chain: the
    // giant's cap of one used to swallow it, and he stepped away from every guard his kick had opened)
    if (capA && s.phase === PHASE.RECOVER && s._swingRec && s.chain >= capA && !(s._move && s._move.id === "kick")) return;
    cmd.attack = mv !== "kick";
    cmd.kick = mv === "kick";
    cmd.heavy = mv === "heavy";
    cmd.jump = mv === "jump";   // the minotaur's leap (AI-only field)
    // round 4 (D8a): the rank's telegraph is for the blows he OPENS with; an answer (a punish, a
    // stop-hit, the cut after his kick) is thrown at full speed. AI-only field.
    if (fast) cmd.fast = true;
    else if (mv !== "kick" && (this.dr.tempo || 0) > 0) cmd.tempo = this.rng() * this.dr.tempo;   // round 4 (fourth pass, D1b)
    // A DELAYED BLOW (round 4, D1b): from veteranus up a share of his blows hold the wind-up longer
    // (never a riposte or a kick; never the tutor). cmd.delay is an AI-only command field.
    if (mv !== "kick" && !((s._riposteT || 0) > 0 && s._duelRiposte) && this.rng() < (this.dr.hold || 0)) {
      cmd.delay = DUELAI.holdMin + this.rng() * (DUELAI.holdMax - DUELAI.holdMin);
    }
    // a thrust is the light pushed at the man; a polearm's every blow is one
    cmd.attackDir = mv === "thrust" ? DIR.THRUST : DIR.HIGH;
    if (mv === "thrust") { const dx = t.x - this.self.x, dz = t.z - this.self.z, d = Math.hypot(dx, dz) || 1; cmd.moveX = dx / d; cmd.moveZ = dz / d; }
  }

  /** Is he within `k` (share of the ellipse) of the arena wall? */
  _nearWall(k) {
    const s = this.self, a = this.combat && this.combat.arena && this.combat.arena.playable;
    if (!a) return false;
    return Math.sqrt((s.x * s.x) / (a.a * a.a) + (s.z * s.z) / (a.b * a.b)) > k;
  }

  /** Health `t` has lost to blows in the last 3 s (the sim's own record of landed damage). */
  _recentLoss(t) {
    const log = t._dmgLog, now = this.combat ? this.combat.time : 0;
    if (!log || !log.length) return 0;
    let sum = 0; for (const x of log) if (now - x.t < 3.0) sum += x.d;
    return sum;
  }

  /** The longest chain he throws (his rank's, the archetype's from veteranus up, the giant's cap). */
  _chainMax() {
    const s = this.self, R = this.dr;
    // (round 4, fourth pass, D5/D8: the archetype's longer chain — the thraex's three — only from
    // veteranus up; a gregarius thraex's full chain took 42% of a 100-hp beginner in 2.5 s)
    const lowRank = this.skillName === "tutor" || this.skillName === "tiro" || this.skillName === "gregarius";
    const max = Math.min(Math.max(R.chain + (s.weapon.kind === "dual" ? 1 : 0), lowRank ? 0 : (archOf(s).chain || 0)) + (this._noGuardRead && !lowRank ? 1 : 0), s.weapon.kind === "dual" ? 4 : 3);
    return Math.min(max, archOf(s).chainCap || 9);
  }

  /** Can he throw `mv` and keep his rank's reserve in hand (DUEL_RANK.reserve)? */
  _canSpare(mv) {
    const s = this.self;
    // a spearman does not poke from inside his own point (half damage, and it
    // interrupts nothing; spec 4.1): there he bashes, kicks or steps out
    if (hafted(s.weapon) && mv !== "kick" && this._dist !== undefined &&
        this._dist < s.weapon.reach * MEASURE.polearmCloseFraction) return false;
    const cls = this._cls(mv);
    const A = archOf(s);
    const pr = s.weapon.kind === "polearm" ? ARCHETYPE.polearm.reserve : 0;
    return s.stamina - moveStamina(s.weapon, cls) >= s.maxStamina * Math.max(pr, A.reserve ?? this.dr.reserve ?? 0);
  }

  /**
   * Will a blow of class `mv` started now still reach him at its impact (round 4, fourth pass)? His
   * speed away from this man x the blow's wind-up (with this rank's telegraph), against its strike
   * range and its whole lunge (stretched with the telegraph, as combat.js stretches it).
   */
  _willReach(t, mv, dist) {
    const s = this.self, w = s.weapon;
    const cls = this._cls(mv);
    const base = moveTiming(w, cls).windup;
    const T = base + Math.min(base * ((this.dr.windup || 1) - 1), DUEL.telegraphMax);
    const giant = s.armaturaId === "minotaur" && mv !== "kick";
    const reach = strikeRange(w, cls) * (giant ? DUEL.giantReach : 1) * 0.98 + lungeCap(cls) * (giant ? DUEL.giantStride : 1) * (T / Math.max(1e-6, base));
    return this._gapAt(t, T) <= reach;
  }

  /**
   * Where the gap to `t` will be in T s if he keeps doing what he is doing (round 4, fourth pass):
   * walking on at his speed, or finishing the quick-step he is in (a step is 0.36 s and ends on its
   * distance: extrapolating its speed for a whole wind-up read every side-step as a man leaving).
   */
  _gapAt(t, T) {
    const s = this.self;
    let px = t.x, pz = t.z;
    if (t.phase === PHASE.DODGE && t._dodgeLeft !== undefined) {
      const [ax, az] = dodgeAhead(t, T); px += ax; pz += az;      // (the roll on its own curve)
    } else { px += (t.vx || 0) * T; pz += (t.vz || 0) * T; }
    return Math.hypot(px - s.x, pz - s.z);
  }

  /**
   * The move class a planned blow really is (round 4, fourth pass). A "thrust" from a blade with no
   * point line (the thraex's sica: dirs without THRUST) is a LIGHT in the sim (resolveMove), so it is
   * a light here too: planning it as a thrust started a light from the thrust's distance, 0.4 m too
   * far — the gregarius thraex's whiffs into a waiting thrust (punisher, sideanswer, backclick g1).
   */
  _cls(mv) {
    const w = this.self.weapon;
    const pole = w.kind === "polearm" || w.kind === "lance";
    if (mv === "light") return pole ? MOVE_CLASSES.thrust : MOVE_CLASSES.light;
    if (mv === "thrust" && !pole && !w.dirs.includes(DIR.THRUST)) return MOVE_CLASSES.light;
    return MOVE_CLASSES[mv] || MOVE_CLASSES.light;
  }

  /** The distance a blow of class `mv` may be started from (the lunge's full step). */
  _commitFor(mv) {
    const s = this.self, w = s.weapon;
    const cls = this._cls(mv);
    const giant = s.armaturaId === "minotaur" && mv !== "kick";
    return strikeRange(w, cls) * (giant ? DUEL.giantReach : 1) * MEASURE.lungeStop + lungeCap(cls) * HOLD.lungeUse * (giant ? DUEL.giantStride : 1);
  }

  /** Is his chain still going (in the window, last blow landed)? */
  _chainLive() {
    const s = this.self;
    if (!(s.phase === PHASE.RECOVER && s._swingRec && !s._chainEnded && s._move && s._move.id === "light")) return false;
    const o = s._outcome && s._outcome.seq === s.swingSeq ? s._outcome : null;
    return !!o && o.kind === "hit" && s.phaseT <= (s._chainWinT || 0);
  }

  /**
   * SHIP PASS (S3c): THE PLAYER'S ATTACK TOKEN. When the match sets combat._tokenCap (the bout's rank:
   * one attacker at a time from tiro to veteranus, two from primus up), a man who holds the token on the
   * player keeps it for his whole exchange — until he is hit, steps out past DUELAI.tokenKeep m, or has
   * held it DUELAI.tokenHold s — and the others hold the ring. Without a cap (AI pairs, probes, a man
   * fighting an AI) the old rule: a holder only while his blow is in flight.
   */
  _tokenValid(h, f, t, now) {
    if (!f || !f.alive) return false;
    if (now - h.t < 0.35 || f.phase === PHASE.WINDUP || f.phase === PHASE.ACTIVE) return true;
    if (!this._capFor(t)) return false;
    return (f._hurtT ?? -99) < h.t && Math.hypot(f.x - t.x, f.z - t.z) <= DUELAI.tokenKeep && now - h.t < DUELAI.tokenHold;
  }

  /** The cap the match sets on the player (ship pass, S3c), or null (the old rule). */
  _capFor(t) {
    const c = this.combat;
    return c && t && t.isPlayer && c._tokenCap ? c._tokenCap : null;
  }

  /** Someone else on his side holds the attack token on this target. */
  _tokenHeldByOther(t) {
    const c = this.combat;
    if (!c || !c._attackTokens || this.self.isPlayer) return false;
    const slot = c._attackTokens.get(t.id);
    if (!slot || !slot.holders.length) return false;
    const now = c.time || 0;
    let n = 0, mine = false;
    for (const h of slot.holders) {
      const f = c.fighters.find((x) => x.id === h.id);
      if (!this._tokenValid(h, f, t, now)) continue;
      if (h.id === this.self.id) mine = true; else n++;
    }
    if (mine) return false;
    const engaged = c.fighters.filter((f) => f.alive && f.team !== t.team && Math.hypot(f.x - t.x, f.z - t.z) <= 4.0).length;
    return n >= (this._capFor(t) || (engaged >= 3 ? 2 : 1));
  }

  /** Blows this man has seen from `t` in the spam window. */
  _recentFoeBlows(t) {
    const h = this._foeBlows && this._foeBlows.get(t.id);
    if (!h) return 0;
    const now = this.combat.time;
    let n = 0; for (const x of h) if (now - x <= DUELAI.spamWindow) n++;
    return n;
  }

  _gauss() { const u = Math.max(1e-6, this.rng()), v = this.rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /**
   * Produce a command for this tick.
   * @returns {object} command struct for Combat.command()
   */
  update(dt) {
    const cmd = this._update(dt);
    // THE BRAIN NEVER ABANDONS ITS OWN BLOW BY ACCIDENT (W04 finishing pass).
    //
    // combat.js lets a raised guard cancel a wind-up: that is the feint, a
    // tool for human hands. The brain had three places that raise a guard
    // without asking what its own sword arm was doing — the break after a
    // burst (which began on the very tick the burst's last blow entered its
    // wind-up, so that blow was cancelled every time: stamina spent, nothing
    // thrown), the "hold" decision when it replaced an attack mid-swing, and
    // the scramble for a dropped blade. Measured over the 40-seed persona
    // table before this: 1.0-4.9 cancelled blows per bout against 1.9-6.6
    // thrown. At tiro rank the opponent threw barely half the blows it
    // started. Committing to the blow is the AI's character (see the reactive
    // layer below), so once a blow is in wind-up or striking, no guard.
    const s = this.self;
    if (cmd.block && !cmd._feint && (s.phase === PHASE.WINDUP || s.phase === PHASE.ACTIVE)) {
      cmd.block = false;
    }
    // A guard he raised a moment ago stays up for 0.31 s: letting it go
    // sooner, with nothing having arrived, is a missed parry tap (6 stamina,
    // spec 3.5) — measured, a legend murmillo paid that 10+ times a minute
    // from his own cover toggles. Not when he is starting a blow or a step.
    if (!cmd.block && s._guardCmd && !cmd.attack && !cmd.kick && !cmd.dodge && !s.isBeast &&
        s.phase !== PHASE.WINDUP && s.phase !== PHASE.ACTIVE && this.combat && this.combat.time - s._guardPressAt < 0.31) {
      cmd.block = true;
    }
    delete cmd._feint;
    return cmd;
  }

  _update(dt) {
    const s = this.self;
    if (!s.alive) return {};

    const t = this.target();
    if (!t) return {};

    const dx = t.x - s.x, dz = t.z - s.z;
    const dist = Math.hypot(dx, dz);
    const face = Math.atan2(dx, dz);

    // W08: a man fighting a man is run by the duel brain. Beasts, and men
    // fighting beasts, keep the scored brain below unchanged (W13).
    if (!s.isBeast && !t.isBeast) return this._duel(t, dist, dt);

    // Reaction latency: the AI only re-decides every `latency` seconds. This
    // is what makes low ranks feel slow to punish without nerfing their stats.
    this.think -= dt;
    this.commitT -= dt;

    // Burn/refill the beast's retreat budget so flight is a burst, not a state.
    if (s.isBeast && this._retreatBudget !== undefined) {
      if (this.decision && this.decision.kind === "retreat") {
        this._retreatBudget -= dt;
        if (this._retreatBudget <= 0) this._reengage = 3.0;   // must commit again
      } else if (this._reengage > 0) {
        this._reengage -= dt;
        if (this._reengage <= 0) this._retreatBudget = 2.2;   // may break off again
      }
    }
    if (this.think <= 0) {
      this.think = this.skill.latency * (0.75 + this.rng() * 0.5);
      this.decision = this._decide(t, dist);
      // What his FEET know (see _holdMeasure): the distance as of this look.
      this._seenDist = dist;
    }

    const d = this.decision || { kind: "approach" };
    const cmd = { face };

    // --- reactive layer: block/dodge can fire between decisions -----------
    // A threat is an enemy in an ACTIVE or late-WINDUP attack that can reach.
    // Never react while mid-own-swing: the sim's attack-cancel now lets a
    // raised shield ABANDON a windup, and the reactive layer issuing block
    // during the AI's own attacks turned every committed swing into a cancel —
    // measured immediately by probe_combat, where the murmillo went 0-for-20
    // against the tiger because it cancelled everything it started. Committing
    // to the blow is the AI's character; the cancel is a tool for human hands.
    // W04: a wind-up is a threat from as far as it can still reach — the
    // strike range of the move plus whatever is left of its lunge. (It was
    // reach x 1.15, which is where swings used to START. A man at the rest
    // distance would not have noticed a lunge until its last tenth of a
    // second, and a guard raised that late is a parry: every block the table
    // rolled would have become one.) A beast's charge keeps the old range.
    const threatRange = t._move && !t._move.pursuit
      ? t._strike + Math.max(0, t._lungeCap - t._lungeDone) + 0.05
      : t.weapon.reach * 1.15;
    const threatened = t.phase === PHASE.WINDUP && dist <= threatRange &&
                       s.phase !== PHASE.WINDUP && s.phase !== PHASE.ACTIVE;
    // ONE REACTION, DECIDED ONCE PER INCOMING SWING, THEN HELD.
    //
    // This layer sits outside the `think <= 0` latency gate, so it re-rolled
    // EVERY TICK of the windup. One roll per tick against a fixed threshold
    // turns a per-tick probability p into 1-(1-p)^12 over a 12-tick windup,
    // which saturates every band above tiro at ~100% block and ~97% dodge: the
    // SKILL table became decorative and the player's swing was answered on
    // essentially every commitment, at every difficulty.
    //
    // Rolling once and LATCHING is what makes the table mean what it says. The
    // choice has to persist for the rest of the swing, not fire for a single
    // tick — a block is a held stance, and issuing it on one tick would leave
    // the guard down when the blow actually lands.
    if (!threatened) {
      // THE FEINT LANDS. If the AI had committed a guard to a swing that
      // VANISHED (the player's attack-cancel — a feint), the guard HANGS on
      // the stale line for one reaction-latency beat before the brain
      // catches up. That beat is the outplay window the audit said defence
      // never offered: bait the block high, cancel, cut low. Skill scales it
      // naturally — a tiro hangs fooled for 0.42 s, a legend for 0.07.
      if (this._reaction && this._reaction.kind === "block" && !(this._fooledT > 0)) {
        this._fooledT = this.skill.latency;
      }
      this._reaction = null;
    } else {
      const key = t.id + ":" + t.swingSeq;
      if (!this._reaction || this._reaction.key !== key) {
        const roll = this.rng();
        // The weapon guard exists now (combat.js): a shieldless human can
        // block a matched direction — so the paegniarius DEMONSTRATES the
        // guard t1 teaches, and the retiarius stops being pure dodge-bait.
        const canBlock = !s.isBeast && !s.shieldBroken && !s.guardBroken;
        let kind = "none";
        // A GUARD THAT CANNOT STOP THIS LINE IS NOT AN ANSWER TO IT. A parmula
        // covers three lines and not the thrust; the brain raised it against
        // a thrust anyway and stood there being run through (measured: 72%
        // of the blows a click-and-walk masher landed on a tiro thraex landed
        // on his raised guard). "Thrusts are answered with the feet" (spec
        // 4.5): against a line his shield does not cover the whole roll is
        // his rank's sidestep chance, if he has the breath for a step, and
        // otherwise he takes it or trades.
        const line = t.attackDir || DIR.HIGH;
        const shd = !s.isBeast && s.shieldId !== "none" && !s.shieldBroken ? s.shield : null;
        const uncovered = !!shd && !shd.coverage.includes(line) && !!this._measure(t);
        if (uncovered) {
          if (roll < this.rank.sidestep && s.stamina > FEEL.dodgeStamina + s.maxStamina * RHYTHM.stepOutReserve) kind = "dodge";
        } else if (canBlock && roll < this.skill.blockChance) {
          kind = "block";
        } else if (roll >= this.skill.blockChance &&
                   roll < this.skill.blockChance + this.skill.dodgeChance &&
                   s.stamina > FEEL.dodgeStamina) {
          // Dodge occupies its OWN band, [blockChance, +dodgeChance).
          //
          // Without the lower bound a SHIELDLESS fighter skips the block branch
          // and then dodges on every roll below blockChance+dodgeChance — 0.80
          // for a veteranus against the 0.25 the table declares. The block band
          // silently became extra dodging for exactly the fighters who cannot
          // block: paegniarius ("blunt stick, no shield, no armour", the
          // TUTORIAL opponent) and retiarius among them. Measured over 4,402
          // fight frames it left the enemy dodging 24.2% of the bout and
          // committing to an attack 0.6% of it, which stalemated the fight.
          kind = "dodge";
        }
        this._reaction = { key, kind, fired: false };
      }
      const r = this._reaction;
      if (r.kind === "block") {
        cmd.block = true;                       // HELD for the whole swing
        cmd.blockDir = t.attackDir || DIR.HIGH;
        this._lastBlockDir = cmd.blockDir;      // the line the feint exploits
        return cmd;
      }
      if (r.kind === "dodge" && !r.fired && s.stamina > FEEL.dodgeStamina) {
        r.fired = true;                         // one-shot: a roll, not a stance
        cmd.dodge = true;
        // Sidestep rather than backpedal — retreating just invites the follow-up.
        cmd.moveX = Math.cos(face) * this.circleDir;
        cmd.moveZ = -Math.sin(face) * this.circleDir;
        return cmd;
      }
    }

    // The fooled beat: hold the STALE guard line the feint drew, then wake.
    if (this._fooledT > 0) {
      this._fooledT -= dt;
      if (!s.isBeast && !s.shieldBroken && !s.guardBroken) {
        cmd.block = true;
        cmd.blockDir = this._lastBlockDir || DIR.HIGH;
        return cmd;
      }
    }

    // --- act on the latched decision --------------------------------------
    const reach = s.isBeast && s.beast ? s.beast.reach : s.weapon.reach;
    // The measure for this pair (null against or as a beast: legacy ranges).
    const ms = this._measure(t);
    // The distance from which a blow may be started. A man fighting a beast
    // holds no measure (the animal runs him down from six metres), but his
    // blow still has the strike range and the step the move table gives it,
    // so he starts it from where it can land rather than from inside the old
    // reach x 0.95.
    const commit = ms ? ms.commit : (s.isBeast ? reach * 0.95 : this._commitRange());

    // DISARMED: nothing matters but the blade on the sand. Scramble to it
    // with the guard up; combat.js re-arms automatically on arrival.
    if (s.disarmed && this.combat && this.combat.groundItems) {
      const gi = this.combat.groundItems.find((g) => g.owner === s.id);
      if (gi) {
        const gx = gi.x - s.x, gz = gi.z - s.z;
        const gd = Math.hypot(gx, gz) || 1;
        cmd.moveX = gx / gd; cmd.moveZ = gz / gd;
        cmd.face = Math.atan2(gx, gz);
        if (!s.isBeast && !s.shieldBroken && !s.guardBroken) { cmd.block = true; cmd.blockDir = DIR.HIGH; }
        return cmd;
      }
    }

    // RIPOSTE — the guaranteed answer to a stopped blow. combat.js arms
    // _riposteT on every successful block and parry; inside that window the
    // AI counters IMMEDIATELY (bypassing the exchange break — this swing IS
    // the exchange) and with poise, so the spammer cannot interrupt the
    // punishment they earned. This is what makes a standing guard beat
    // button-mashing: measured before, 44 blocks + 5 parries produced zero
    // consecutive return hits and blockers beat the masher 2 bouts in 24.
    //
    // TUTOR MERCY COVERS THIS PATH TOO. The mercy in _decide() only scaled
    // down the scored attack; the riposte here bypassed it, so a student on
    // his last quarter of health who swung into the tutor's guard was hit
    // back at once, with poise, and that is how students died in the
    // training bout (measured after W04: masher 6/40, novice 5/40 lost t1).
    // Below the mercy line the tutor lets the opening go.
    if (this._mercy(t)) s._riposteT = 0;
    // WHETHER HE TAKES IT IS HIS RANK (W04 finishing pass). One roll per
    // window the sim hands him: a tiro sees one opening in four, a legend
    // nearly all of them. A man fighting a beast is outside this (W13).
    if (!s.isBeast && (s._riposteT || 0) > 0 && this._ripSeen !== s._riposteGrantT) {
      this._ripSeen = s._riposteGrantT;
      if (ms && this.rng() >= this.rank.riposte) s._riposteT = 0;
    }
    if (!s.isBeast && (s._riposteT || 0) > 0 && dist <= (ms ? ms.commit : reach * 0.98) && s.canAttack() &&
        (!ms || this._tempoOk())) {
      s._riposteT = 0;
      s._poiseT = 0.9;                       // covers the counter's windup
      if (this._exchange) {
        this._exchange.breakT = 0;
        // The counter is the whole exchange: one blow, then he covers again.
        // (It used to open a fresh burst, so a blocked beginner took the
        // riposte AND the blow after it.)
        if (ms) this._exchange.swings = this._burst() - 1;
      }
      cmd.attack = true;
      cmd.attackDir = this._pickAttackDir(t);
      return cmd;
    }

    // THE EXCHANGE RHYTHM.
    //
    // Measured before this: the worst 3-second burst a player took was 64
    // damage against 115 health — 56% of a fighter, gone in three seconds —
    // and weapons cycle a full swing every 0.41 to 0.86 s with nothing ever
    // making anyone stop. A dimachaerus manages 3.1 swings a second, forever.
    //
    // That is a modern action-game tempo, and it is not how these fights went.
    // A munus ran ten to fifteen minutes: fighters closed, traded a few blows,
    // broke off, circled, caught their breath behind the shield, and went again.
    // The summa rudis could and did pause the bout outright. The exchange, not
    // the swing, is the unit of the fight.
    //
    // So a fighter now commits to a burst of a few blows and then MUST break —
    // back off, guard up, reset the spacing — before pressing again. Patience
    // scales it by style, so an aggressor barely pauses and a spacer takes his
    // time, and the fight gets a pulse instead of a flat rate of damage.
    this._exchange = this._exchange || { swings: 0, breakT: 0 };
    // Count BLOWS, not decision ticks.
    //
    // `swings++` used to run inside the attack case every tick the latched
    // decision was live, and _claimAttackToken returns true immediately for an
    // existing holder — so maxBurst 2-3 was reached in 33-50 ms and the
    // "burst" broke off after ~0.4 actual swings: an exchange rhythm that
    // never completed an exchange. A blow is a transition INTO windup, tracked
    // here EVERY tick (not just while the attack decision is latched, or a
    // stale previous-phase would double-count on re-entry). Gating on
    // `swinging && canAttack()` instead over-corrects to 8-10 swings per
    // burst, because RECOVER ticks also satisfy canAttack.
    const enteredWindup = s.phase === PHASE.WINDUP && this._prevSelfPhase !== PHASE.WINDUP;
    this._prevSelfPhase = s.phase;
    if (enteredWindup) {
      (this._blows || (this._blows = [])).push(this.combat ? this.combat.time : 0);
      if (this._blows.length > 6) this._blows.shift();
      this._exchange.swings++;
      // W04 finishing pass: these were 3 and 2, and the last blow of every
      // burst was cancelled by the break's own guard (see update()), so the
      // bursts the game was balanced on were really 2 blows and 1. Now that
      // the brain throws what it starts, the numbers say what happens.
      const maxBurst = this._burst();
      if (this._exchange.swings >= maxBurst) {
        this._exchange.swings = 0;
        // Rest between exchanges, scaled by style. Time-motion analysis of
        // real striking sports puts one committed attack every ~2.9-3.4 s
        // (elite boxing punch rate; Muay Thai high-intensity phases of
        // 2.2 +/- 1.2 s alternating with longer lulls). With 1.5-2.25 s swing
        // cycles, a 2-3 blow burst plus this 0.9-2.3 s break lands the overall
        // rhythm in that measured band — circling, guard up, resetting the
        // spacing, then pressing again.
        this._exchange.breakT = (RHYTHM.breakBase + this.style.patience * RHYTHM.breakPerPatience) *
          (s._traitBreakScale || 1) * (ms ? this.rank.breakScale : 1);
        // ... and never shorter than the tempo allows him another blow: time
        // he cannot attack in is time to step out and cover, not time to
        // stand at striking distance with his guard down.
        if (ms) this._exchange.breakT = Math.max(this._exchange.breakT, this._tempoWait());
        this._exchange.stepOut = undefined;   // not yet decided for this break
        this._exchange.breakLen = this._exchange.breakT;
      }
    }

    // THE STOP-HIT (W04 finishing pass, spec 1.3 / 5.1). A man who simply
    // walks in — guard down, sword still — crosses the distance this brain's
    // blow starts from, and until now nothing happened to him unless the
    // scored table happened to be on "attack" and no break was running: he
    // walked on to the rest floor and stood there. Once per crossing the
    // brain rolls its rank, and on a pass cuts at him as he comes, break or
    // no break. The blow counts toward the exchange like any other.
    if (ms) {
      const inside = dist <= ms.commit;
      // sim3: HIS OWN feet, not the gap. The rate the distance shrank also
      // counted this brain walking up to a man standing still, and the roll
      // came only on the tick he crossed into range, so a masher already
      // inside (pressing at the floor) never qualified: measured 0 stop-hits
      // on the masher. Now: his velocity toward this man, rolled once per
      // approach (re-armed when he stops coming or steps back out).
      const toward = -((t.vx || 0) * dx + (t.vz || 0) * dz) / Math.max(dist, 1e-4);
      const walkingIn = inside && toward >= RHYTHM.stopHitClosing &&
        !t.blocking && (t.phase === PHASE.IDLE || (t.phase === PHASE.RECOVER && !t._swingRec));
      if (walkingIn && !this._wasWalkingIn && !this._mercy(t) && this.rng() < this.rank.stopHit) this._stopHitT = 0.25;
      this._wasWalkingIn = walkingIn;
      this._wasInside = inside;
      if (this._stopHitT > 0) {
        this._stopHitT -= dt;
        if (inside && s.canAttack() && s.stamina >= FEEL.exhaustedThreshold && !s.disarmed && this._tempoOk() && this._claimAttackToken(t)) {
          this._stopHitT = 0;
          cmd.attack = true;
          cmd.attackDir = this._pickAttackDir(t);
          return cmd;
        }
      }
    }
    // W04 — STEP OUT TO BREATHE. The stamina economy now bites (14/s, a 1.0 s
    // delay after every spend, nothing during a wind-up), and this brain
    // attacks whenever the bar lets it. Measured AI against AI with only the
    // distance hold: both men were below the exhaustion line for 75% of a
    // mirror duel, stood at striking distance waiting for 6 stamina, stepped
    // in on the same tick and clashed, 0 damage, every 2.7 s until the
    // referee stopped it. A man out of breath has to leave the measure and
    // get it back. This is the smallest rule that does it; the duel brain
    // (W08) owns stamina management proper.
    if (ms) {
      const mid = s.phase === PHASE.WINDUP || s.phase === PHASE.ACTIVE;
      if (!this._winded && !mid && s.stamina < Math.max(FEEL.exhaustedThreshold, s.maxStamina * this.rank.breathAt)) {
        const u = this.rng();
        this._winded = {
          until: s.maxStamina * Math.max(
            HOLD.breatheMin + u * (HOLD.breatheMax - HOLD.breatheMin),
            this.rank.breathAt > 0 ? this.rank.breathAt + HOLD.breatheMore[0] + u * (HOLD.breatheMore[1] - HOLD.breatheMore[0]) : 0),
        };
      }
      if (this._winded) {
        // Rest only works out of reach. With the other man inside the
        // distance he can strike from, standing with the guard down waiting
        // for breath is an invitation (measured: a masher walked the winded
        // Iron Gaul down and won 4 of 40 where he used to win none), so a
        // man who is being pressed fights on with whatever he has, as this
        // brain always did.
        const pressed = dist < ms.rest - HOLD.pressed;
        if (s.stamina >= this._winded.until) this._winded = null;
        else if (!mid && !pressed) {
          this._exchange.swings = 0; this._exchange.breakT = 0;
          this._holdMeasure(cmd, dx, dz, dist, ms.rest + HOLD.breatheOut);
          return cmd;
        }
      }
    }
    if (this._exchange.breakT > 0) {
      this._exchange.breakT -= dt;
      // Hold the guard and keep distance while recovering the initiative.
      // (Weapon guard counts — a shieldless fighter still covers a line.)
      // W04: "keep distance" is now literal — he steps back out to the rest
      // distance and circles there, instead of circling at contact.
      if (ms) this._holdMeasure(cmd, dx, dz, dist, ms.rest + HOLD.breakOut);
      else { cmd.moveX = -dz / dist * this.circleDir; cmd.moveZ = dx / dist * this.circleDir; }
      // STEP BACK OUT (W04 finishing pass, spec 5.1 BREAK). Walking backwards
      // with the guard up is 1.05 m/s at best and a man walking forwards does
      // 1.9: the break never opened the distance against anyone who followed.
      // If the other man is standing where a light can start from, and the
      // brain's rank says so, and there is breath to spare, the break begins
      // with a quick-step straight back. Decided once per break, taken on the
      // first tick the sim would honour it.
      if (ms && this._exchange.stepOut === undefined && s.canAct() && !s.committed()) {
        const crowded = dist < ms.rest - RHYTHM.stepOutInside;
        const breath = s.stamina - FEEL.dodgeStamina >= s.maxStamina * RHYTHM.stepOutReserve;
        this._exchange.stepOut = crowded && breath && !this._mercy(t) && this.rng() < this.rank.stepOut;
        if (this._exchange.stepOut) {
          cmd.dodge = true;
          cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist;
          return cmd;
        }
      }
      // Cover first, then breathe: the guard is up for his rank's share of
      // the break (a man fighting a beast keeps the old whole-break guard).
      const covering = !ms || this._exchange.breakT > (this._exchange.breakLen || 0) * (1 - this.rank.cover);
      if (covering && !s.isBeast && !s.shieldBroken && !s.guardBroken) { cmd.block = true; cmd.blockDir = DIR.HIGH; }
      return cmd;
    }

    switch (d.kind) {
      case "attack": {
        // W04: a man with no breath for a blow does not stand at striking
        // distance pressing an attack the sim refuses (measured: exhausted
        // AIs spent 22% of a mirror duel doing exactly that, 1.3-1.7 m from
        // the other man). He holds the measure until he can swing again.
        if (ms && (s.stamina < FEEL.minAttackStamina || !this._tempoOk())) {
          this._holdMeasure(cmd, dx, dz, dist, ms.rest);
          break;
        }
        const swinging = dist <= commit && this._claimAttackToken(t);
        if (swinging) {
          cmd.attack = true;
          cmd.attackDir = d.dir;
          // A BEAST COMMITS. It does not strike from the edge of its reach and
          // drift out again — it drives into contact, which is what puts it
          // inside the fighter's guard where it can be answered.
          //
          // Without this a big cat is unbeatable by construction: the tiger
          // out-reaches a murmillo by 37% and outruns him by 60%, so it simply
          // kited forever. Measured: the murmillo spent 0 of 1362 ticks in
          // range and dealt 0 damage across a full bout.
          if (s.isBeast) { cmd.moveX = dx / dist; cmd.moveZ = dz / dist; }
        } else if (dist <= commit) {
          // In range but holding — someone else has the token. Circle and
          // keep the guard up rather than shuffling into the target's back,
          // which is what makes a waiting attacker read as a threat rather
          // than as a queue. (W04: he waits at the rest distance.)
          if (ms) this._holdMeasure(cmd, dx, dz, dist, ms.rest);
          else { cmd.moveX = -dz / dist * this.circleDir; cmd.moveZ = dx / dist * this.circleDir; }
          // Deliberately NOT raising a guard here.
          //
          // The first version did, and it quietly made every enemy in the game
          // tankier: a fighter waiting for the attack token spent that time
          // perfectly blocked, so the player could not punish the gap the
          // token had just created. Measured across the ladder it cost 20-30
          // points of win rate on bouts that had nothing to do with crowds —
          // v1 60% -> 30%, v5 35% -> 5%, g1 35% -> 10%.
          //
          // A waiting attacker should be a waiting attacker: circling, in
          // range, and open. That is the window the token exists to hand the
          // player. The reactive block/dodge layer above still fires normally
          // if this fighter is actually threatened.
        } else {
          cmd.moveX = dx / dist; cmd.moveZ = dz / dist;
        }
        break;
      }
      case "approach": {
        // W04: an approach ends AT the rest distance. Walking on until the
        // bodies met is what put every duel inside reach.
        if (ms && dist <= ms.rest + 0.1) this._holdMeasure(cmd, dx, dz, dist, ms.rest);
        else { cmd.moveX = dx / dist; cmd.moveZ = dz / dist; }
        break;
      }
      case "retreat": {
        cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist;
        break;
      }
      case "circle": {
        // Strafe around the target while closing the gap.
        //
        // The pull threshold used to be `reach * 1.6`, which was catastrophic:
        // two circling fighters settled at almost exactly that distance and
        // then actively pushed each OTHER away, so bouts hovered ~2 m apart
        // and 28/40 timed out. Circling must still close.
        if (ms) { this._holdMeasure(cmd, dx, dz, dist, ms.rest); break; }
        const px = Math.cos(face) * this.circleDir;
        const pz = -Math.sin(face) * this.circleDir;
        const pull = dist > reach * 1.05 ? 0.75 : (dist < reach * 0.65 ? -0.35 : 0.12);
        cmd.moveX = px + (dx / dist) * pull;
        cmd.moveZ = pz + (dz / dist) * pull;
        break;
      }
      case "hold": {
        if (!s.isBeast && !s.shieldBroken && !s.guardBroken) cmd.block = true;
        // W04: holding ground does not mean holding it inside the measure.
        if (ms && dist < ms.rest - 0.15) { cmd.moveX = -dx / dist; cmd.moveZ = -dz / dist; }
        break;
      }
      case "net": {
        // One command; the sim's own cooldown makes repeats harmless.
        cmd.net = true;
        break;
      }
      default: break;
    }
    return cmd;
  }

  /** May he start another blow now? (RHYTHM.tempoBlows per tempoWindow.) */
  _tempoOk() {
    const now = this.combat ? this.combat.time : 0;
    let n = 0;
    for (const x of this._blows || []) if (now - x < RHYTHM.tempoWindow) n++;
    return n < RHYTHM.tempoBlows;
  }

  /** Seconds until the tempo lets him start another blow (0 if it does now). */
  _tempoWait() {
    const now = this.combat ? this.combat.time : 0;
    const recent = (this._blows || []).filter((x) => now - x < RHYTHM.tempoWindow);
    if (recent.length < RHYTHM.tempoBlows) return 0;
    return recent[recent.length - RHYTHM.tempoBlows] + RHYTHM.tempoWindow - now;
  }

  /** Blows in one exchange for this man's style. */
  _burst() {
    // A BEAST'S burst was never touched by the guard-cancel bug (an animal
    // raises no guard), so its two charges were always two: unchanged.
    if (this.self.isBeast) return RHYTHM.burstBeast;
    // A man fighting a beast: see RHYTHM.burstVsBeast.
    const t = this._lastTarget;
    if (t && t.isBeast) return RHYTHM.burstVsBeast;
    return this.style.patience < 0.6 ? RHYTHM.burstPressing : RHYTHM.burstPatient;
  }

  /**
   * The W04 measure for this pair: the rest distance he holds and the
   * distance he may start his next blow from. Null when either party is a
   * beast — those keep the older reach-based ranges.
   */
  _measure(t) {
    const s = this.self;
    if (s.isBeast || t.isBeast) return null;
    return { rest: restDistance(s.weapon, t.weapon), commit: this._commitRange() };
  }

  /**
   * The distance a man may start his next blow from: the target at the lunge
   * stop once the whole step has been taken. (The threat range proper is
   * 8% of the strike range further; that margin is what a small step back
   * by the target costs him.)
   */
  _commitRange() {
    const s = this.self;
    const w = s.weapon;
    // The blow he would throw next: the following link of a live chain, or an opener.
    const mv = resolveMove(w, null, s.phase === PHASE.RECOVER && s._swingRec ? s.chain + 1 : 1);
    return strikeRange(w, mv) * MEASURE.lungeStop + lungeCap(mv) * HOLD.lungeUse;
  }

  /**
   * Hold a distance: circle the target, with a pull in or out that grows with
   * how far off the distance he is. At the distance it is a pure circle; well
   * inside it he simply backs straight out.
   */
  _holdMeasure(cmd, dx, dz, dist, want) {
    // FOOTWORK HAS A RANK (W04 finishing pass). The hold used to read the
    // live distance every tick, so every opponent from the tutor to Flamma
    // backed out at walking speed on the very tick a player stepped in:
    // measured with a player who attacks from where his light lands
    // (1.88 m), 26% of his blows at tiro rank and 44% in the tutorial landed
    // in the air, while the AI whiffed 0 of 260. Perfect spacing is a skill,
    // and skill here is reaction latency (see the top of this file): his
    // feet now answer the distance as of his last look, which is up to one
    // latency old — 0.42 s for a tiro (0.8 m of a walking man's approach),
    // 0.07 s for a legend. Which way to step is still read live (he can see
    // where the other man IS; what lags is his judgment of the gap).
    const seen = this._seenDist !== undefined ? this._seenDist : dist;
    let radial = clamp((seen - want) / HOLD.gain, -1, 1);     // + too far, - too close
    // ... and how much ground he gives is his rank too (see RANK.giveGround).
    // A man out of breath backs off as best he can whatever his rank; a
    // spearman inside his close range always does (ARCHETYPE.polearm).
    const poleClose = this.self.weapon.kind === "polearm" && seen < ARCHETYPE.polearm.closeAt;
    if (radial < 0 && !this._winded && !poleClose) radial *= this.rank.giveGround;
    const tang = this.circleDir * (1 - 0.7 * Math.abs(radial));
    cmd.moveX = (-dz / dist) * tang + (dx / dist) * radial;
    cmd.moveZ = (dx / dist) * tang + (dz / dist) * radial;
  }

  /**
   * SHIP PASS (S6): a tutorial lesson (Match.tutorLesson): "guard" (he holds a covering guard),
   * "heavy" (he throws slow heavies), "thrust" (he throws thrusts), or null to clear.
   */
  setLesson(kind, seconds) {
    const now = this.combat ? this.combat.time : 0;
    this._lesson = kind ? { kind, until: now + Math.max(0, +seconds || 0) } : null;
  }

  /**
   * TUTOR MERCY: the lanista's man eases off a student who is below 45% of
   * his health. One line, read by every path that can start a blow.
   */
  _mercy(t) {
    return this.skillName === "tutor" && !!t && t.hp / t.maxHp < 0.45;
  }

  /** Score the options and latch the best. */
  /**
   * The attack token — how a crowd of enemies stops being a firing squad.
   *
   * Every brain decided independently, so everyone who was in range swung at
   * the same moment. A defender can face and block exactly ONE direction, so
   * the second simultaneous attacker was unblockable by construction and the
   * third and fourth were free damage. Measured across 5 seeds each with a
   * fully-kitted veteranus player:
   *
   *   bout                foes  won   max simultaneous attackers  damage taken
   *   t2  First Sand        1    4/5            1                      35
   *   v2  Two Against One   2    0/5            2                     103
   *   p1  Troupe            3    1/5            3                      90
   *   c3  The Great Munus   4    0/5            3        100, and only 59
   *                                                      player swings — the
   *                                                      player was locked down
   *
   * Six ladder bouts sat at a flat 0% win rate and every one of them was
   * multi-opponent or survival. This is not a tuning problem; a 1-vs-4 where
   * all four commit at once has no counterplay at any skill level.
   *
   * The fix is the one every AAA melee game uses — Arkham, Shadow of Mordor,
   * Assassin's Creed all do it: only a limited number of attackers may commit
   * at a time. The rest circle and posture, which is also what a real group
   * does, because four men with swords do not all step in together either.
   *
   * The token lives on the shared Combat object and is keyed by TARGET, so
   * pressure on the player is capped while two AI allies fighting each other
   * elsewhere are unaffected. Determinism is preserved: the registry is only
   * written from brain updates, which already run in a fixed order.
   */
  _claimAttackToken(target) {
    const c = this.combat;
    if (!c || !target) return true;                 // no arbiter, no limit
    // NEVER throttle the player.
    //
    // In the real game the player is driven by human input and never touches
    // this path, but the headless balance harness drives the player slot with
    // a Brain — so the token was queueing the PLAYER behind their own
    // opponent. It showed up as 1-vs-1 bouts losing 25-30 points of win rate
    // (v1 60% -> 30%, v5 35% -> 5%) from a mechanic that is supposed to only
    // affect crowds, which is what exposed it. Guarding here keeps the harness
    // representative and makes the intent explicit: this is a rule for the
    // AI's manners, not a rule of the world.
    if (this.self.isPlayer) return true;
    const reg = (c._attackTokens || (c._attackTokens = new Map()));
    const key = target.id;
    let slot = reg.get(key);
    // Drop holders who died, disengaged, or finished their swing.
    //
    // The grace window is load-bearing. A brain claims the token and sets
    // cmd.attack on THIS tick, but combat.js does not move the fighter into
    // WINDUP until it processes that command on the NEXT tick. Filtering
    // purely on phase therefore evicted every holder one tick after it
    // claimed, freeing the slot instantly and letting all four enemies swing
    // anyway — the cap measured as no cap at all.
    const now = c.time || 0;
    if (slot) {
      slot.holders = slot.holders.filter((h) => this._tokenValid(h, c.fighters.find((x) => x.id === h.id), target, now));
    } else {
      slot = { holders: [] };
      reg.set(key, slot);
    }
    if (slot.holders.some((h) => h.id === this.self.id)) return true;   // already swinging

    // How many may commit at once, by how many are actually engaged. One
    // attacker for a duel or a pair; two once it is a real melee, so a crowd
    // still feels dangerous without being unanswerable.
    // Count only fighters actually ENGAGED WITH THIS TARGET — alive, hostile
    // to it, and close enough to swing.
    //
    // The first version counted every fighter not on the target's team. In a
    // two-sided bout that is the same thing, but a catervarii free-for-all has
    // three or four mutually hostile factions, so it counted men across the
    // arena who were busy fighting each other, inflated the engaged number,
    // and raised the concurrent-attacker cap everywhere at once — the crowd
    // control silently switching itself off in exactly the fight it exists for.
    const engaged = c.fighters.filter(
      (f) => f.alive && f.team !== target.team &&
        Math.hypot(f.x - target.x, f.z - target.z) <= 4.0
    ).length;
    const cap = this._capFor(target) || (engaged >= 3 ? 2 : 1);

    if (slot.holders.length >= cap) return false;   // wait your turn — circle
    // SHIP PASS (S3c): in a group, nobody takes the token on the player from BEHIND him (out of his
    // sight): he comes round to the front first
    if (this._capFor(target)) {
      const others = c.fighters.filter((f) => f.alive && f !== this.self && f.team !== target.team && !f.isBeast && Math.hypot(f.x - target.x, f.z - target.z) <= 5.0).length;
      const rel = Math.abs(angleDelta(target.facing, Math.atan2(this.self.x - target.x, this.self.z - target.z)));
      if (others >= 1 && rel > DUELAI.tokenBehind) return false;
    }
    slot.holders.push({ id: this.self.id, t: now });
    return true;
  }

  _decide(t, dist) {
    const s = this.self;
    const sk = this.skill;
    const st = this.style;
    const reach = s.isBeast && s.beast ? s.beast.reach : s.weapon.reach;
    const noise = () => (this.rng() - 0.5) * 2 * sk.noise;

    const hpFrac = s.hp / s.maxHp;
    const stamFrac = s.stamina / s.maxStamina;
    // W04: for two men the reference distance is the REST distance, not
    // contact. "In range" means at measure, from where he steps in to strike;
    // "too far" and "too close" are measured from the same line. Nothing else
    // in the table changed. Beasts keep reach.
    const ms = this._measure(t);
    const inRange = ms ? dist <= ms.rest + HOLD.band : dist <= (s.isBeast ? reach * 0.95 : this._commitRange());
    const closeish = ms ? dist <= Math.max(reach * 1.7, ms.rest + 0.9) : dist <= reach * 1.7;
    const far = ms ? ms.rest + HOLD.band : reach;         // beyond this he closes
    const crowded = ms ? ms.rest - 0.6 : reach * 0.55;    // inside this he wants out

    // OPPORTUNITY: the enemy is in recovery, stagger — or wrapped in a net —
    // and cannot answer. A skilled AI punishes this almost every time; a poor
    // one rarely notices. (netT: verification measured the netman converting
    // only 4/15 of his own catches because nothing told him the window was
    // open — the spacer sometimes RETREATED off his own successful cast.)
    const openWindow = t.phase === PHASE.RECOVER || t.phase === PHASE.STAGGER ||
      (t.netT || 0) > 0;
    const opportunity = openWindow && closeish ? sk.punish : 0;

    // Weights are tuned so that a bout CONVERGES. Every option that keeps
    // distance is scored against a strong closing drive, because two fighters
    // who both prefer spacing will orbit until the clock runs out.
    const scores = {
      attack:
        (inRange ? 1.6 : 0.12) *
        (stamFrac > 0.25 ? 1 : 0.25) *
        (1 + opportunity * 2.2) *
        (1 / st.patience) + noise(),

      approach:
        // Scales with HOW far out of range we are, so the further apart the
        // fighters drift the harder they are pulled back together.
        (dist > far ? 0.95 + Math.min(1.2, (dist - far) * 0.42) : 0.08) *
        st.advance * (stamFrac > 0.3 ? 1 : 0.5) + noise(),

      retreat:
        // Only a real reason retreats — being hurt, being spent, or being
        // uncomfortably inside your own guard. Never noise alone.
        // (The tutor does not run from his student when he is hurt: a
        // teacher who fled at 30% health was never caught by a tired
        // beginner, and the training bout went to the referee's clock —
        // 30 of the masher's 40 "wins" before W04 were stoppages at 150 s.)
        ((hpFrac < 0.3 && this.skillName !== "tutor" ? 1.25 : 0) + (stamFrac < 0.2 ? 1.0 : 0) +
         (dist < crowded ? 0.45 : 0)) * st.retreat + noise() * 0.4,

      circle:
        (closeish ? 0.75 : 0.2) * st.circle *
        (stamFrac > 0.35 ? 1 : 0.6) *
        // Spacing skill: better fighters circle to find an angle instead of
        // walking straight into a shield.
        (0.6 + sk.spacing * 0.8) + noise(),

      hold:
        (t.phase === PHASE.WINDUP ? 0.8 : 0.1) *
        (!s.isBeast && !s.shieldBroken ? (s.shieldId !== "none" ? 1 : 0.7) : 0.05) *
        st.patience + noise() * 0.5,

      // THE NET. Only a trident kit off cooldown scores it at all. The band
      // is the netman's dance distance — outside his own trident poke,
      // inside the cast's reach — and an enemy stuck in recovery is exactly
      // when the mesh flies. Scored through the same noisy table as
      // everything else so low ranks throw it clumsily and champions throw
      // it like a verdict.
      net:
        (!s.isBeast && s.weaponId === "trident" && (s.netCd || 0) <= 0 &&
         (s.netT || 0) <= 0 ? 1 : 0) *
        (dist >= 1.6 && dist <= 3.1 ? 1.25 : 0.1) *
        (1 + opportunity * 2.0) + noise() * 0.6,
    };

    // TUTOR MERCY — a lanista's man drilling a tiro does not finish a
    // struggling student. Below 45% student hp the tutor eases right off,
    // giving the novice room to recover and land the winning stretch.
    // Measured need: cadence tuning alone left the strict novice persona at
    // 17.5-30% t1 wins (tutor out-landing them 6.8 to 3.6 per bout) against
    // a >=30% acceptance floor; the early-bout lesson keeps its teeth because
    // mercy only starts once the lesson has visibly landed.
    if (this._mercy(t)) {
      scores.attack *= 0.18;
      scores.circle += 0.5;
      scores.retreat += 0.4;
    }

    if (s.isBeast) {
      // A healthy beast does not fence at range — it presses. Kiting is the
      // one behaviour that makes a fast, long-reach animal unbeatable, so it
      // is suppressed unless the animal is actually hurt.
      const hurt = s.beast && hpFrac < s.beast.retreatHp;

      // A wounded animal breaks off — but only in BURSTS. Left unbounded it
      // simply runs for the rest of the match (measured: 72% of ticks spent
      // retreating, bout timed out at 90 s with the beast alive on 15 hp).
      // Real cornered animals disengage, circle, and come back.
      if (this._retreatBudget === undefined) { this._retreatBudget = 2.2; this._reengage = 0; }

      // Cornered: no room left behind it, so it turns and fights regardless.
      const edge = Math.sqrt((s.x * s.x) / (43.5 * 43.5) + (s.z * s.z) / (27.5 * 27.5));
      const cornered = edge > 0.82;

      if (hurt && this._retreatBudget > 0 && !cornered) {
        scores.retreat += 1.4;
        scores.attack *= 0.4;
      } else {
        scores.retreat *= 0.15;
        scores.circle *= 0.55;
        scores.attack *= hurt ? 1.05 : 1.25;
      }
    }

    let bestKind = "approach";
    let best = -Infinity;
    for (const k in scores) if (scores[k] > best) { best = scores[k]; bestKind = k; }

    // Occasionally flip circling direction so the AI does not orbit predictably.
    if (bestKind === "circle" && this.rng() < 0.12) this.circleDir *= -1;

    return { kind: bestKind, dir: this._pickAttackDir(t), score: +best.toFixed(3) };
  }

  /**
   * Choose an attack direction. Skilled AI aims AROUND the enemy's guard:
   * if they are holding a block that covers high, it goes low or thrusts.
   */
  _pickAttackDir(t) {
    const s = this.self;
    const dirs = s.isBeast ? [DIR.HIGH] : s.weapon.dirs;
    if (!dirs.length) return DIR.HIGH;

    if (this.rng() < this.skill.punish && t.blocking) {
      const covered = (t.shield && t.shield.coverage) || [];
      const uncovered = dirs.filter((d) => !covered.includes(d));
      if (uncovered.length) return uncovered[(this.rng() * uncovered.length) | 0];
    }
    return dirs[(this.rng() * dirs.length) | 0];
  }

  stats() {
    return {
      skill: this.skillName,
      decision: this.decision ? this.decision.kind : null,
      dist: this._dist !== undefined ? +this._dist.toFixed(2) : null,
      think: +this.think.toFixed(2),
    };
  }
}
