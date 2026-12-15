// Colosseum - THE CROWD AS A JUDGE (v72, 2026-12-08).
//
// A pure observer of the fight: it reads the sim's events and the fighters' positions and keeps one number,
// the crowd's mood (0 = the stands are bored and jeering, 1 = on their feet), plus the "stalls" the crowd
// reacts to (a stand-off out of measure; the player running off). Nothing in the fight reads it: no rule, no AI, no
// rng. The view turns it into sound and the stands' behaviour (boot.js / view/drama.js), and the match turns
// the bout's average mood into a small "crowd's gift" on the purse of a WON bout (Match._finish) - the
// existing favour system (crowdFavour) is untouched.
//
// Owner, 2026-12-08: "if the fight is boring maybe the crowd can boo?"

import { clamp } from "../core/util.js";
import { threatRange, MOVE_CLASSES } from "../data/weapons.js";

export const MOOD = {
  start: 0.5,          // the mood the fight starts at
  rest: 0.5,           // ... and drifts back toward
  restRate: 0.06,      // per second
  // (v72 fixer, 2026-12-09) WHAT A SPECTATOR BOOS. The first cut started the "stall" clock at the fight's
  // start and ran it whenever nobody swung, with a 5.5 s murmur / 7.5 s boo - which is the Tiro AI's own
  // gap between blows (5.5-7.6 s, critic p_t2_b): the stands grumbled through the walk-in and at a novice
  // guarding at 1.7 m from his man. A crowd does not boo two men inside each other's reach feinting,
  // guarding and parrying, however few blows land; it boos a fight with no fight in it:
  //   STAND-OFF  no two hostile men within MEASURE of each other, and nobody closing the distance;
  //   SHIRKING   the player giving ground (walking or rolling away from his man) and going on doing it, or
  //              out of measure staying far off / holding his guard far from his foe, nobody closing.
  // The stand-off clock runs only out of measure and never during an approach (closing), and any blow wipes
  // it; the shirk clock unwinds whenever he stops (a step back is footwork) and his own blow wipes it. The
  // stands say nothing before `grace` s of fight. Thresholds measured against the AI's own
  // rhythm, both difficulties, every rank (tools/rig/v72fix_mood.mjs; shots/v72cc/fix/).
  measure: 5.0,        // m: two men this close are IN MEASURE (weapons.js MEASURE.engageRadius, the sim's own)
  closing: 0.5,        // m/s: the gap shrinking at least this fast (smoothed) is an approach, not a stand-off
  closeTau: 0.4,       // s: the smoothing of that rate
  grace: 12.0,         // s of fight before the stands murmur or boo at all
  standMurmur: 6.0, standBoo: 9.0,   // s of stand-off
  shirkMurmur: 8.0, shirkBoo: 9.0,   // s on the shirk clock (honest play peaks at 7.7 - the duelist backing off the
                                     //   giant on Gladiator; 5.5 on Tiro - a 12 s run-away reaches 8.3-11)
  runSpeed: 0.7,       // m/s: moving at least this fast (a man in measure walks at ~0.93 m/s) ...
  runAway: 0.5,        // m/s: ... opening the gap at least this fast, or
  runChased: 0.8,      // m/s: ... with his man coming after him at least this fast = running
  runHunted: 1.6,      // m/s: his man running him down (faster than a guard-stance walk; two men drifting together
                       //   at arm's length move at ~1.2-1.3)
  runClose: 2.0, runOpen: 0.3,   // m (at least; his man's heavy threat range + 0.3 m), m/s: see `running` in tick()
  backRate: 0.5,
  getaway: 2.0,        // ... and while he rolls away from a man who is not swinging at him       // the run clock's rate while he only backs off at arm's length from a man walking after him
  foeRecent: 5.0,      // s: his man swung at him this recently (see `fleeing` in tick())
  exchange: 3.5,       // s: a player who struck within this is still in the exchange (see _action)
  runFar: 7.0,         // m: this far from every hostile = staying off
  unwind: 3.0,         // per s: the stand-off clock unwinds this fast once the men are in measure again
  forget: 1.5,         // per s: ... and this fast out of measure while an approach is under way; the shirk
                       //   clock whenever he is not shirking
  drainFrom: 3.0,      // s on either clock: the mood starts to sag
  standDrain: 0.035,   // per s
  shirkDrain: 0.04,    // per s
  booDrain: 0.05,      // per s while booing
  // a long silence IN measure (nobody has thrown anything for this long) sags the mood a little: no cue
  quietFrom: 10.0, quietDrain: 0.02,
  // TURTLING: the player holds his guard this long without throwing anything (mood only, never a boo in measure)
  turtleFrom: 6.0, turtleDrain: 0.02,
  // THE SAME BLOW SPAMMED: the player's last spamRun blows were all the same move (within spamWindow s)
  spamRun: 4, spamWindow: 6, spamDrain: 0.04,
  variety: 0.008,      // a blow unlike his last two
  // what lifts them (x1 when the player is in it, x0.6 between other men)
  gain: {
    hitBase: 0.012, hitWeight: 0.03, blood: 0.12, block: 0.004, clash: 0.025,
    dodged: 0.03, near: 0.015, parry: 0.04, perfect: 0.03, riposte: 0.04,
    kickOpen: 0.04, kick: 0.015, guardBreak: 0.07, disarm: 0.05, net: 0.04, death: 0.25,
  },
  others: 0.6,
  // stages, with HYSTERESIS (v72 fixer: a mood hovering at 0.70 cheered again and again - 4 swells in 5.5 s on
  // t3): warm from `warm`, back to neutral only under `warm - hyst`; the swell cheer at most once per swellGap s
  warm: 0.7, roaring: 0.85, cold: 0.33, hyst: 0.06, swellGap: 12,
  // a PERFECT parry: the guard went up this close before the blade (s; the sim counts in 1/60 s ticks, so
  // the press on the tick of the contact or the one before it). Measured (v72_moments.mjs): ~1 parry in 3.
  perfectHeld: 0.02,
  chantHold: 2.0,      // s above `roaring` before the stands chant
  chantGap: 30,        // s between chants
  // the crowd's gift on a won bout's purse: up to giftShare x the card's purse, for an average mood of
  // giftFrom .. giftFull (a dull win earns nothing extra)
  giftShare: 0.15, giftFrom: 0.5, giftFull: 0.85,
};

const MOVE_W = { light: 0.3, light3: 0.55, thrust: 0.4, riposte: 0.6, heavy: 1.0, kick: 0.25, jump: 1.0 };

export class CrowdMood {
  /**
   * @param {object} o { playerId, booing: false to never boo (the training bout) }
   */
  constructor({ playerId = "player", booing = true } = {}) {
    this.playerId = playerId;
    this.booing = booing;
    this.mood = MOOD.start;
    this.quietT = 0;          // s since anyone threw a blow
    this.standT = 0;          // s of STAND-OFF (no hostile pair in measure, nobody closing)
    this.runT = 0;            // s of the player SHIRKING (out of measure, giving ground / staying off / guarding far)
    this.turtleT = 0;         // s the player has held his guard without a blow
    this.stage = "neutral";   // neutral | restless | booing | warm | roaring
    this.booWhy = null;       // "stall" | "run" while booing
    this.hotT = 0;            // s above `roaring`
    this._lastChant = -99;
    this._lastSwell = -99;
    this._lastOwnBlow = 0;    // fight time of the player's last blow (the fight's start counts as one)
    this._lastFoeBlow = -99;  // ... and of anyone else's
    this._gap = null;         // the player's distance to his nearest hostile last tick
    this._closeRate = 0;      // m/s that gap is shrinking (smoothed)
    this.t = 0;
    this._sum = 0; this._T = 0; this.peak = this.mood;
    this._moves = [];         // the player's recent blows: { id, t }
    this.cues = [];           // { kind, t, ... } for the view: murmur, boo, boo_end, swell, chant
    this.counts = { boo: 0, murmur: 0, chant: 0, swell: 0 };
    this.spam = 0;            // blows the stands counted as the same blow spammed
  }

  _cue(kind, data = {}) {
    this.cues.push({ kind, t: +this.t.toFixed(3), mood: +this.mood.toFixed(3), ...data });
    if (this.counts[kind] !== undefined) this.counts[kind]++;
    if (this.cues.length > 32) this.cues.shift();
  }

  /** Take the cues raised since the last call (the view). */
  drain() { const c = this.cues; this.cues = []; return c; }

  _lift(v, mine) { this.mood = clamp(this.mood + v * (mine ? 1 : MOOD.others), 0, 1); }

  /** Something was thrown: the stall is over, at once. */
  _action(byPlayer) {
    this.quietT = 0;
    // a blow ends a stand-off; HIS OWN blow ends his running (a man who runs while his foe swings at the air
    // behind him is still running) - and any blow stops the boos and the murmur
    this.standT = 0;
    if (byPlayer) { this.runT = 0; this.turtleT = 0; this._lastOwnBlow = this.t; }
    // (his man's blow while HE is still fighting - he struck within `exchange` s - is an exchange: the run clock
    // falls back to half the murmur's, so a man backing off from a giant's sweeps between his own blows is
    // fencing. A man who has not struck back for that long is running from it, swing at him as his man may.)
    else {
      this._lastFoeBlow = this.t;
      if (this.t - this._lastOwnBlow <= MOOD.exchange) this.runT = Math.min(this.runT, MOOD.shirkMurmur * 0.5);
    }
    // (his man swinging at a man who runs does not stop the boos: they were cut and restarted on every one of
    // his blows - v72fix_live f_t2_run. The boos end when the running stops, or with HIS blow.)
    const stillRunning = !byPlayer && this.runT >= MOOD.shirkMurmur;
    if ((this.stage === "booing" || this.stage === "restless") && !stillRunning) { this._cue("boo_end", { was: this.stage, why: this.booWhy }); this.stage = "neutral"; this.booWhy = null; }
  }

  /** How near two hostiles must be to be IN MEASURE: a man's reach, or a big cat's stalking ring (it is hunting). */
  static measureOf(a, b) {
    const beast = (f) => (f.isBeast && f.beast ? (f.beast.stalkRange || f.beast.chargeRange || 0) : 0);
    return Math.max(MOOD.measure, beast(a), beast(b));
  }

  /** Every sim event of the fight (Match._onCombatEvent). */
  onEvent(e, combat) {
    const P = this.playerId, G = MOOD.gain;
    const mine = (a, b) => a === P || b === P;
    switch (e.type) {
      case "swing": {
        if (e.upgrade) break;
        const byP = e.id === P;
        this._action(byP);
        if (byP && e.move) {
          // the chain's cuts are one blow to the stands ("cut, cut, cut"): light and light3 are the same family
          const fam = e.move === "light3" ? "light" : e.move;
          const prev = this._moves;
          if (prev.length >= 2 && prev[prev.length - 1].id !== fam && prev[prev.length - 2].id !== fam) this._lift(MOOD.variety, true);
          prev.push({ id: fam, t: this.t });
          while (prev.length > MOOD.spamRun) prev.shift();
          if (prev.length === MOOD.spamRun && prev.every((m) => m.id === fam) && this.t - prev[0].t <= MOOD.spamWindow) { this.mood = clamp(this.mood - MOOD.spamDrain, 0, 1); this.spam++; }
        }
        break;
      }
      case "net_throw": this._action(e.id === P); break;
      case "hit": {
        const W = MOVE_W[e.move] ?? (e.heavy ? 1 : 0.4);
        const t = combat && combat.get ? combat.get(e.target) : null;
        const blood = t && t.maxHp ? clamp((e.damage || 0) / t.maxHp, 0, 0.5) : 0;
        this._lift(G.hitBase + G.hitWeight * W + G.blood * blood + (e.move === "riposte" ? G.riposte : 0), mine(e.attacker, e.target));
        break;
      }
      case "block": this._lift(G.block, mine(e.attacker, e.target)); break;
      case "clash": this._lift(G.clash, mine(e.a, e.b)); break;
      case "dodged": this._lift(G.dodged, mine(e.attacker, e.target)); break;
      case "near_miss": this._lift(G.near, mine(e.attacker, e.target)); break;
      case "parry": {
        const perfect = e.held !== undefined && e.held <= MOOD.perfectHeld + 1e-9;
        this._lift(G.parry + (perfect ? G.perfect : 0), mine(e.attacker, e.target));
        break;
      }
      case "kicked": this._lift(e.guarded ? G.kickOpen : G.kick, mine(e.attacker, e.target)); break;
      case "guard_break": case "shield_break": this._lift(G.guardBreak, e.id === P || e.by === P); break;
      case "weapon_drop": this._lift(G.disarm, e.id === P); break;
      case "net_hit": this._lift(G.net, mine(e.attacker, e.target)); break;
      case "death": this._lift(G.death, e.id === P || e.by === P); break;
      default: break;
    }
  }

  /**
   * One fight tick (Match._runFight, after combat.update).
   * @param {number} dt
   * @param {object} combat the Combat
   * @param {object} player the player's fighter
   */
  tick(dt, combat, player) {
    this.t += dt;
    this.quietT += dt;
    // IN MEASURE anywhere on the sand: any two living hostiles within reach of each other (a team bout's
    // other pairs count - the crowd watches every fight on the sand, not only the player's)
    const F = combat.fighters;
    let engaged = false, others = false;   // others: two men fighting on the sand, neither of them the player
    for (let i = 0; i < F.length && !(engaged && others); i++) {
      const a = F[i]; if (!a.alive) continue;
      for (let j = i + 1; j < F.length; j++) {
        const b = F[j]; if (!b.alive || b.team === a.team) continue;
        if (Math.hypot(a.x - b.x, a.z - b.z) <= CrowdMood.measureOf(a, b)) {
          engaged = true;
          if (a !== player && b !== player) others = true;
          if (others) break;
        }
      }
    }
    // the PLAYER and his nearest hostile: how far, and whether the gap is closing (either man walking in)
    let shirking = false, closing = false, runRate = 1;
    if (player && player.alive) {
      let nf = null, nd = Infinity;
      for (const f of F) {
        if (!f.alive || f.team === player.team) continue;
        const d = Math.hypot(f.x - player.x, f.z - player.z);
        if (d < nd) { nd = d; nf = f; }
      }
      if (nf) {
        if (this._gap !== null && dt > 0) {
          const k = Math.min(1, dt / MOOD.closeTau);
          this._closeRate += ((this._gap - nd) / dt - this._closeRate) * k;
        }
        this._gap = nd;
        closing = this._closeRate >= MOOD.closing;
        const ux = (player.x - nf.x) / Math.max(nd, 1e-6), uz = (player.z - nf.z) / Math.max(nd, 1e-6);
        const away = (player.vx || 0) * ux + (player.vz || 0) * uz;          // m/s he opens the gap
        const speed = Math.hypot(player.vx || 0, player.vz || 0);
        const chased = (nf.vx || 0) * ux + (nf.vz || 0) * uz;                // m/s his man comes after him (u points from him to the player)
        const out = nd > CrowdMood.measureOf(player, nf);
        // RUNNING: on the move and never toward his man - opening the gap, or with his man coming after him
        // (a kiter circling at 2 m with the foe at his heels runs as surely as one backing straight off). A
        // step or a roll back is footwork: it unwinds again before it counts; a man who keeps going is running.
        // Or OUT OF MEASURE and staying off (far, or holding his guard there) while nobody closes.
        // (two men moving together at arm's length - one giving a step, the other following - are fencing, not
        // running: inside `runClose` m it counts only if the gap is opening)
        // (his man's own reach sets "arm's length": a heavy's threat range, or what his last blow really covered -
        // the giant's sweeps carry ~4.5-5 m with their step, a spearman's thrust ~3.8)
        const reachOf = (f) => (f.isBeast ? CrowdMood.measureOf(player, f)
          : Math.max(f.weapon ? threatRange(f.weapon, MOVE_CLASSES.heavy) : 0, (f._strike || 0) + (f._lungeCap || 0)) + 0.3);
        // Inside it, giving ground counts only while he walks the gap open (a roll back out of a blow there is a
        // read, as the giant's card teaches) - or while he has not struck back for `exchange`
        // s and his man is swinging at him or running him down (running from the blows, not fencing: two men
        // drifting together at arm's length with nobody striking are a stand-off in measure, never booed)
        const fleeing = this.t - this._lastOwnBlow > MOOD.exchange && (this.t - this._lastFoeBlow <= MOOD.foeRecent || chased > MOOD.runHunted);
        const reach = Math.max(MOOD.runClose, reachOf(nf));
        const armLen = nd > reach, opening = this._closeRate < -MOOD.runOpen && player.phase !== "dodge";
        // (fleeing is a thing of arm's length; far off, a gap that is closing is an approach - his man coming in
        // from across the sand while he walks round - never running)
        const flee = fleeing && nd <= reach + 1.0;
        const running = speed > MOOD.runSpeed && away > -0.2 && (away > MOOD.runAway || chased > MOOD.runChased) &&
          (flee || opening || (armLen && !closing));
        shirking = running || (out && !closing && (nd > MOOD.runFar || !!player.blocking));
        // (backing off at arm's length with his man only walking after him - the giant's card: step back out of
        // the sweep, strike in his recovery - counts at half rate; run down, or opening the gap, at full)
        runRate = running && !armLen && !opening && chased <= MOOD.runHunted ? MOOD.backRate : 1;
        // (and a roll AWAY when no blow of his is coming - not a read, a getaway - counts double)
        if (player.phase === "dodge" && away > MOOD.runSpeed && nf.phase !== "windup" && nf.phase !== "active") { shirking = true; runRate = MOOD.getaway; }
      } else { this._gap = null; this._closeRate = 0; }
      this.turtleT = player.blocking ? this.turtleT + dt : 0;
      // (a team bout: while other men fight on the sand the stands have a fight to watch, and a man between foes
      // is not running from his own - the shirk clock waits)
      if (others) shirking = false;
    }
    // THE CLOCKS run only out of measure; in measure they unwind fast (the men are fighting), and out of it,
    // while nobody shirks / an approach is under way, they unwind slowly
    const stalling = !engaged && !closing;
    this.standT = stalling ? this.standT + dt : Math.max(0, this.standT - (engaged ? MOOD.unwind : MOOD.forget) * dt);
    this.runT = shirking ? this.runT + dt * runRate : Math.max(0, this.runT - MOOD.forget * dt);
    // the drains
    if (this.standT > MOOD.drainFrom) this.mood -= MOOD.standDrain * dt;
    if (this.runT > MOOD.drainFrom) this.mood -= MOOD.shirkDrain * dt;
    if (this.quietT > MOOD.quietFrom) this.mood -= MOOD.quietDrain * dt;
    if (this.turtleT > MOOD.turtleFrom) this.mood -= MOOD.turtleDrain * dt;
    if (this.stage === "booing") this.mood -= MOOD.booDrain * dt;
    // and the slow return to an even mood when nothing is happening either way
    this.mood += (MOOD.rest - this.mood) * Math.min(1, MOOD.restRate * dt);
    this.mood = clamp(this.mood, 0, 1);

    // STAGES (nothing is said before `grace` s of fight; never in the training bout)
    const speak = this.booing && this.t >= MOOD.grace;
    const stall = this.standT >= MOOD.standBoo, run = this.runT >= MOOD.shirkBoo;
    const restless = this.standT >= MOOD.standMurmur || this.runT >= MOOD.shirkMurmur;
    if (speak && (stall || run)) {
      if (this.stage !== "booing") { this.booWhy = run ? "run" : "stall"; this.stage = "booing"; this._cue("boo", { why: this.booWhy, stand: +this.standT.toFixed(2), run: +this.runT.toFixed(2), quiet: +this.quietT.toFixed(2) }); }
    } else if (speak && restless && this.stage !== "booing") {
      if (this.stage !== "restless") { this.stage = "restless"; this._cue("murmur", { stand: +this.standT.toFixed(2), run: +this.runT.toFixed(2), quiet: +this.quietT.toFixed(2) }); }
    } else if (this.stage === "booing" || this.stage === "restless") {
      // the men came back into measure (or the run-away stopped) without a blow: the grumbling dies away
      if (!restless) { this._cue("boo_end", { was: this.stage, why: this.booWhy }); this.stage = "neutral"; this.booWhy = null; }
    } else {
      // warm / roaring with hysteresis, the swell at most once per swellGap s
      const was = this.stage, m = this.mood, H = MOOD.hyst;
      let st = was;
      if (was === "roaring") st = m >= MOOD.roaring - H ? "roaring" : m >= MOOD.warm - H ? "warm" : "neutral";
      else if (was === "warm") st = m >= MOOD.roaring ? "roaring" : m >= MOOD.warm - H ? "warm" : "neutral";
      else st = m >= MOOD.roaring ? "roaring" : m >= MOOD.warm ? "warm" : "neutral";
      this.stage = st;
      if (st !== "neutral" && was === "neutral" && this.t - this._lastSwell >= MOOD.swellGap) { this._lastSwell = this.t; this._cue("swell", { stage: st }); }
    }
    this.hotT = this.mood >= MOOD.roaring ? this.hotT + dt : 0;
    if (this.hotT >= MOOD.chantHold && this.t - this._lastChant >= MOOD.chantGap && this.stage !== "booing") { this._lastChant = this.t; this._cue("chant"); }

    this._sum += this.mood * dt; this._T += dt;
    if (this.mood > this.peak) this.peak = this.mood;
  }

  /** The bout's average mood (0..1). */
  average() { return this._T > 0 ? this._sum / this._T : this.mood; }

  /** The crowd's gift for a won bout of this purse (aurei, whole). */
  gift(purse) {
    const k = clamp((this.average() - MOOD.giftFrom) / (MOOD.giftFull - MOOD.giftFrom), 0, 1);
    return Math.round((purse || 0) * MOOD.giftShare * k);
  }

  snapshot() {
    return { mood: +this.mood.toFixed(3), stage: this.stage, why: this.booWhy, quiet: +this.quietT.toFixed(2), stand: +this.standT.toFixed(2), run: +this.runT.toFixed(2),
      turtle: +this.turtleT.toFixed(2), spam: this.spam, avg: +this.average().toFixed(3), peak: +this.peak.toFixed(3), counts: { ...this.counts } };
  }
}
