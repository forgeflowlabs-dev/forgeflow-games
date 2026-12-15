// Colosseum — the match director.
//
// Owns one bout end to end: the ceremony, the fight, the verdict, the purse.
// It is the layer that binds the pure combat sim to the visible world — actors,
// gates, lifts, crowd — while keeping the sim itself free of any of them.
//
// The structure follows a real munus rather than "spawn two men and go":
//
//   ENTRY     the Porta Triumphalis grinds open, the fighter walks out,
//             the crowd quiets and then breaks
//   SALUTE    a beat to read the opponent before anything can hurt you
//   FIGHT     the sim runs
//   VERDICT   ad digitum — a beaten fighter raises a finger and the editor
//             decides. Missio is the norm; death is the exception.
//   EXIT      the dead leave through the Porta Libitinaria, dragged, and the
//             sand keeps the mark
//
// Those beats are what make it feel like an event instead of a skirmish, and
// they cost almost nothing because the gate and lift systems already exist.

import { Combat, Fighter, PHASE, FEEL } from "./combat.js";
import { Brain, BEAST_PROFILES } from "./ai.js";
import { WEAPONS, ARMATURAE } from "../data/weapons.js";
import { ARMATURA_ROSTER, CHAMPIONS, MUNUS, LADDER, makeOpponent } from "../data/roster.js";
import { mulberry32, clamp, hashStr } from "../core/util.js";
import { Joust } from "./joust.js";
import { CrowdMood } from "./crowd_mood.js";

/**
 * The summa rudis's limit on one engagement, seconds (W05: 150 -> 180,
 * COMBAT_DIRECTION 4.10 — a duel under the duel rules lasts 40-140 s by rank,
 * so 150 s stopped legend bouts that were still being fought). The ruling
 * itself is unchanged: strict advantage, no contact goes against the player.
 */
export const REFEREE_S = 180;
/** The referee does not reward running (see the clock in update()). */
export const REFEREE_RETREAT = { near: 6.0, speed: 0.5, share: 0.35 };
/**
 * SHIP PASS (S4): THE CLOCK DOES NOT REWARD WAITING. A side that started fewer than one blow per
 * REFEREE_BLOW_EVERY seconds of the engagement cannot be given the referee's ruling; if neither side
 * fought, the player loses it. (Counter-punching the thraex for three minutes may win the clock; never
 * attacking may not.) A blow is any swing a man starts (a riposte, a kick and a net cast included).
 */
export const REFEREE_BLOW_EVERY = 12;
/**
 * SHIP PASS (S3a): the numbers behind the two safety nets (the names are the contract's).
 *   easy: the enemy decides one rank lower (never below tiro), deals x easyEnemyDamage, takes the
 *         player's blows at x easyPlayerDamage, and winds up x easyWindup (finish lane: see below).
 *   mercy n (0-3, lost this bout n times in a row): enemy hp x mercyHp^n, damage x mercyDamage^n;
 *         from step mercyDropFrom his decisions one rank lower again.
 */
/** SHIP PASS (S3c): the survival bouts' waves: men per wave at most, and health back between waves. */
export const SURVIVAL = { maxPerWave: 2, breatherHp: 0.30 };
export const DIFFICULTY = {
  easyDrop: 1, easyEnemyDamage: 0.60, easyPlayerDamage: 1.40, easyWindup: 1.15,
  // FINISH LANE (2026-12-07), after the critic found clicking won 'easy' up to the champions and
  // guarding on sight came too late: easy forgives a man who DEFENDS, not the trade -
  //   easyEnemyTrade   an enemy blow that lands on the player in his own blow (a trade) x this, not x0.60
  //   easyMinWindup    an enemy's opening blow winds up at least this long (a guard on sight is in time)
  //   easyReadWindow   a roll begun this long before an enemy blow lands is a read (normal: 0.25 s)
  //   easyParriedReel  a parried enemy reels this much longer (a seen-and-pressed riposte lands)
  easyEnemyTrade: 0.80, easyMinWindup: 0.50, easyReadWindow: 0.60, easyParriedReel: 1.30,
  // V71 RULES LANE (2026-12-08): easyLevelledWindup  the spearman's levelled jab winds up at least this long
  easyLevelledWindup: 0.45,
  // V71: easyCoverWindow  the lighter blows are for a man who guarded or rolled within this many seconds (0: off)
  easyCoverWindow: 8,
  // V71: easySweepSide  a side roll on the read clears the minotaur's sweep on 'easy' (1) or only a back roll (0)
  easySweepSide: 1,
  mercyHp: 0.85, mercyDamage: 0.88, mercyDropFrom: 2,
};

/** (new-fight lane) Does a loss to this card earn mercy? Not the training bout, an endless bout or a joust. */
export function mercyApplies(def) {
  return !!def && def.type !== "paegniarius" && def.type !== "joust" && !def.endless;
}

export const STATE = {
  IDLE: "idle",
  ENTRY: "entry",
  SALUTE: "salute",
  FIGHT: "fight",
  VERDICT: "verdict",
  EXIT: "exit",
  DONE: "done",
};

/** Beat lengths in seconds. */
const BEAT = { entry: 4.4, salute: 2.2, verdict: 3.2, exit: 3.0 };
/** (v71 fixer) while the first bout's lessons are open the tutor keeps at least this share of his health (Match.tutorLesson) */
export const TUTOR_LESSON_FLOOR = 0.3;

// ---------------------------------------------------------------------------
// CHAMPION TRAITS — the boss identity, finally consumed. The roster carried a
// `trait` string on every named champion and NOTHING read it (the AAA audit's
// #8: six marquee bouts collapsing to re-skinned duels). Each trait maps to
// real sim modifiers the combat/AI layers already know how to honour, and
// each is written from the champion's own attested blurb.
// ---------------------------------------------------------------------------
function ensureMods(f) {
  return (f.mods = f.mods || { damage: 1, windup: 1, parryWindow: 1 });
}
const TRAITS = {
  // Tetraites "fights like a man who knows he is already famous" — pressure
  // that never lets up: barely rests between exchanges, hits a shade harder.
  relentless: (f) => { ensureMods(f).damage *= 1.08; f._traitBreakScale = 0.4; },
  // Spiculus "fights with the ease of a man with nothing left to prove" —
  // the parry master: a wider timed-block window and a near-instant riposte.
  duelist: (f) => { ensureMods(f).parryWindow *= 1.6; f._traitRiposteCd = 0.9; },
  // Verus and Priscus "do not tire and do not yield" — the iron pair:
  // deeper stamina, faster recovery, blocks that cost a third less.
  iron: (f) => {
    f.maxStamina = Math.round(f.maxStamina * 1.2); f.stamina = f.maxStamina;
    f._traitRegen = 1.35; f._traitBlockCost = 0.7;
  },
  // Flamma survived thirty-four fights and refused the rudis four times —
  // below 30% hp he stops flinching and hits do less: the die-hard.
  unyielding: (f) => { f._traitDieHard = true; },
  // Commodus was never permitted to lose: the crowd is with HIM, and its
  // weight sits on everyone else's shoulders (hostile stamina regen -15%),
  // while the emperor swings with imperial licence. Verification measured
  // the original aura-only build going 0-for-30 against parry-competent
  // play — the longest, bloodiest fights on the card (45 s, 42 hp taken)
  // that the player nevertheless never lost. The licence now also presses
  // (shorter exchange breaks) and answers (a near-duelist riposte), so the
  // parry-turtle rhythm that farmed him has to actually win exchanges.
  emperor: (f) => {
    f._traitAura = "emperor";
    ensureMods(f).damage *= 1.1; ensureMods(f).parryWindow *= 1.2;
    f._traitBreakScale = 0.6; f._traitRiposteCd = 1.1;
  },
};
function applyTrait(f, trait) {
  if (trait && TRAITS[trait]) { TRAITS[trait](f); f.trait = trait; }
}

/**
 * The names the ladder card before `def` gives its men (its own name stream, champions reserved), so two
 * cards in a row never put the same name on the sand. Pure: the same names every call.
 */
function prevCardNames(def, playerName) {
  const i = LADDER.findIndex((d) => d.id === def.id);
  const prev = i > 0 ? LADDER[i - 1] : null;
  if (!prev || prev.waves) return [];
  const specs = [];
  if (prev.factions && prev.factions.length) prev.factions.forEach((g) => g.forEach((sp) => specs.push(sp)));
  else (prev.opponents || []).forEach((sp) => specs.push(sp));
  (prev.allies || (prev.ally ? [prev.ally] : [])).forEach((sp) => specs.push(sp));
  const rng = mulberry32(hashStr(`names:${prev.id}`));
  const taken = new Set([playerName, ...CHAMPIONS.map((c) => c.name)].filter(Boolean));
  return specs.filter((sp) => sp && !sp.champion && sp.armatura).map((sp) => makeOpponent(sp.armatura, { skill: sp.skill, rng, taken }).name);
}

export class Match {
  /**
   * @param {object} opts
   *   def       one entry from roster LADDER
   *   inventory the player's Inventory (loadout + purse settlement)
   *   seed      deterministic bout seed
   *   hooks     { onState, onEvent, onSpawn, onDespawn, onCue }
   */
  constructor({ def, inventory, seed = 1, hooks = {}, difficulty = "normal", mercy = 0 } = {}) {
    this.def = def;
    this.inv = inventory;
    this.seed = seed;
    this.hooks = hooks;
    // SHIP PASS (S3a): THE TWO SAFETY NETS. difficulty "easy" | "normal" (an old save has none: normal);
    // mercy 0-3 = the player lost this bout that many times in a row (boot.js keeps save.mercy[boutId]).
    this.difficulty = difficulty === "easy" ? "easy" : "normal";
    this.mercy = Math.max(0, Math.min(3, Math.floor(+mercy || 0)));
    // (new-fight lane) MERCY DOES NOT APPLY to the training bout (the tutor already pulls his blows),
    // the Pit and any other endless bout (depth is its score), or the joust (its own sim, no foe to
    // weaken): those cards are fought as they are, whatever the save says.
    if (!mercyApplies(def)) this.mercy = 0;
    this.rng = mulberry32(seed);

    this.combat = new Combat({ seed, onEvent: (e) => this._onCombatEvent(e) });
    // SHIP PASS (S3c): how many enemies may attack the player at once — one in a tiro, gregarius or
    // veteranus bout, two from primus up (ai.js _claimAttackToken; a holder keeps it for his exchange)
    // (a card may set its own, lower: the bridge of p2 lets one man at a time climb to the player)
    this.combat._tokenCap = def && def.tokenCap ? def.tokenCap : def && ["tiro", "gregarius", "veteranus"].includes(def.rank) ? 1 : 2;
    this.brains = new Map();          // fighterId -> Brain
    this.state = STATE.IDLE;
    this.stateT = 0;
    this.time = 0;
    this.result = null;
    this.crowdFavour = 0.5;
    // (v72) THE CROWD AS A JUDGE (sim/crowd_mood.js): a pure observer of the fight - no rule, AI or rng reads
    // it. The view voices it; a won bout's purse gets the crowd's gift from its average. Not for the joust
    // (its own sim, no blows to count); the training bout's stands never boo.
    this.mood = def && def.type === "joust" ? null : new CrowdMood({ playerId: "player", booing: !(def && def.type === "paegniarius") });
    this.playerKills = 0;
    this.tookDamage = false;
    this.wave = 0;
    this.log = [];

    this.player = null;
    this.spawned = [];                // every combatant, for the view layer
  }

  // -- setup ---------------------------------------------------------------

  /**
   * The opponents this card fields, as a flat spec list.
   *
   * A ladder entry can name its enemy two ways: `opponents: [{armatura}]`, or a
   * top-level `champion: "flamma"` shorthand. Every consumer MUST read them
   * through here. Spawning and body-preloading each used to derive the list
   * themselves and disagreed — `start()` read only `opponents`, so all six
   * champion bouts spawned an empty arena and auto-won.
   */
  _opponentSpecs() {
    const d = this.def;
    const specs = (d.opponents || []).slice();
    if (d.champion) specs.unshift({ champion: d.champion });
    return specs;
  }

  /**
   * Which armatura bodies this card needs. The view preloads exactly these
   * rather than all eight — a 1v1 should not pay for six unused bodies.
   */
  requiredBodies() {
    const d = this.def;
    const ids = new Set();
    const arm = this.inv && this.inv.matchedArmatura();
    ids.add(arm ? arm.id : "murmillo");
    if (d.type === "joust") ids.add("eques");
    for (const s of this._opponentSpecs()) {
      if (s.armatura) ids.add(s.armatura);
      if (s.champion) {
        const c = CHAMPIONS.find((x) => x.id === s.champion);
        if (c) ids.add(c.armatura);
      }
    }
    for (const s of d.allies || (d.ally ? [d.ally] : [])) if (s.armatura) ids.add(s.armatura);
    if (d.tertiarius && d.tertiarius.armatura) ids.add(d.tertiarius.armatura);
    // Survival waves draw from a fixed pool.
    if (d.type === "survival") ["thraex", "murmillo", "hoplomachus", "dimachaerus"].forEach((x) => ids.add(x));
    return [...ids];
  }

  /** Build the player fighter from the live inventory loadout. */
  _makePlayer() {
    const lw = this.inv.loadout();
    const arm = this.inv.matchedArmatura();
    // The paegniarius interval is a TRAINING bout — "Wooden Swords", blunted
    // weapons, nobody dies. Both sides are issued a rudis, which is what the
    // bout's own name and description have always said. Carrying your steel
    // into it made the tutorial a 2:1 damage mismatch in the player's favour
    // and taught nothing; before that it fielded a fully-armoured murmillo and
    // taught despair. Neither is a first fight.
    const training = this.def.type === "paegniarius";
    const weapon = training ? "rudis" : lw.weapon;
    const shield = training ? "none" : lw.shield;
    const f = new Fighter({
      id: "player", name: this.inv.name || "You", team: 0,
      weapon, shield, armour: training ? [] : lw.armour,
      hp: arm ? arm.hp : 105,
      x: -14, z: 0, facing: Math.PI / 2,
      // THE ATTRIBUTES AND THE ENTIRE TRAINING GROUND WERE DOING NOTHING.
      //
      // Fighter takes a `mods` option and combat.js:95 reads it as
      // `this.mods = mods || null`, feeding every derived number — damage,
      // max hp, stamina pool and regen, move speed, dodge distance, attack
      // windup, parry window. This call never passed it. Not once, for the
      // whole life of the file.
      //
      // So Strength, Endurance, Agility and Skill were inert; the nine
      // training regimens, the fatigue that follows you onto the sand, the
      // rank-gated ceilings and the 2,535-XP cost of the last point all
      // resolved to a multiplier of exactly 1.0. attributes.js:5 states the
      // rule the system was built around — "no attribute may be cosmetic" —
      // and every one of them was.
      //
      // inventory.mods() already returns exactly the struct Fighter wants,
      // fatigue applied. It simply was never handed over.
      mods: this.inv.mods ? this.inv.mods() : null,
      // Reinforcement + wear. See inventory.gearMods().
      gear: this.inv.gearMods ? this.inv.gearMods() : null,
    });
    f.isPlayer = true;
    // The player's BODY follows the kit they are wearing: assemble a murmillo's
    // loadout and you look like a murmillo on the sand.
    f.armaturaId = arm ? arm.id : "murmillo";
    return f;
  }

  /** Build one opponent from a ladder spec. */
  _makeOpponent(spec, index, team = 1) {
    // A named champion overrides everything else.
    if (spec.champion) {
      const c = CHAMPIONS.find((x) => x.id === spec.champion);
      if (c) {
        const a = ARMATURA_ROSTER[c.armatura];
        const base = ARMATURAE[c.armatura] || ARMATURAE.murmillo;
        const f = new Fighter({
          id: `champ_${c.id}`, name: c.name, team,
          weapon: a.loadout.weapon, shield: a.loadout.shield, armour: a.loadout.armour,
          hp: Math.round((base.hp || 110) * (c.hpMult || 1)),
          bulk: base.bulk || 0,
          x: 14, z: 0, facing: -Math.PI / 2,
        });
        f.champion = c;
        f.armaturaId = c.armatura;
        f.displayTitle = c.title;
        applyTrait(f, c.trait);
        return { fighter: f, skill: c.skill, style: a.style };
      }
    }

    // Names must be unique on the sand — see makeOpponent's `taken`.
    // (finish-3) Also reserved: every champion's name (a random man called Spiculus beside you in p1 while
    // Spiculus is the v5 champion) and the names the PREVIOUS card's men draw (the tutor of t1 and the
    // thraex of t2 were both Masinissa; p1/p2 and c3/k1 also shared a man). Names only: nothing a fight uses.
    this._names = this._names || new Set([this.inv?.name, ...CHAMPIONS.map((c) => c.name), ...prevCardNames(this.def, this.inv?.name)].filter(Boolean));
    // (finish lane, 2026-12-07) THE SAME MAN ON A RETRY. The name and origin were drawn from the bout's
    // own rng, so the man in "he fought yesterday" (mercy) was a stranger on every try. A card's men are
    // drawn from a stream of their own, keyed on the card (survival waves keep the bout's rng: new men)
    const nameRng = this.def.waves ? this.rng : (this._nameRng || (this._nameRng = mulberry32(hashStr(`names:${this.def.id}`))));
    const o = makeOpponent(spec.armatura, { skill: spec.skill, rng: nameRng, taken: this._names });
    const base = ARMATURAE[spec.armatura] || ARMATURAE.thraex;
    const ang = (index / 3) * Math.PI - Math.PI / 2;
    // The id carries a monotonic sequence, NOT the spawn index.
    //
    // _spawnWave() restarts its loop index at 0 for every wave and draws from a
    // 4-armatura pool, so wave 2's `opp0_thraex` collided with wave 1's DEAD
    // `opp0_thraex`. combat.get() is a linear `.find()` (combat.js:171), so it
    // returned the corpse, and `brains.set(f.id, ...)` overwrote the live
    // fighter's brain with the same key.
    //
    // The result: a fresh enemy that receives no commands, is given no body by
    // bout.js, and is still counted alive by combat.living() — so the wave can
    // never clear. Measured on 39 of 40 seeds for p3 "Sine Missione" and 40 of
    // 40 for l1 "Thirty-Four Fights", which is two of the six bouts that read
    // as unwinnable. Those two were never a balance problem.
    this._spawnSeq = (this._spawnSeq || 0) + 1;
    const f = new Fighter({
      id: `opp${this._spawnSeq}_${o.armatura}`, name: o.name, team,
      weapon: o.loadout.weapon, shield: o.loadout.shield, armour: o.loadout.armour,
      // round 4 (fourth pass, S10): a ladder card may weigh one opponent (spec.hpMult, as a champion's)
      hp: Math.round((base.hp || 100) * (spec.hpMult || 1)),
      bulk: base.bulk || 0,
      x: 13 + index * 1.6, z: Math.sin(ang) * 4.5, facing: -Math.PI / 2,
    });
    f.origin = o;
    f.armaturaId = o.armatura;
    f.displayTitle = `${o.originName} · ${o.armaturaName}`;
    return { fighter: f, skill: o.skill, style: o.style };
  }

  /** Build a beast from its profile. */
  _makeBeast(beastId, index) {
    const p = BEAST_PROFILES[beastId] || BEAST_PROFILES.tiger;
    const f = new Fighter({
      id: `beast${index}_${beastId}`, name: p.name, team: 1,
      weapon: "gladius", shield: "none", armour: [],
      hp: p.hp, x: 8 + index * 3, z: 2, facing: -Math.PI / 2,
      isBeast: true, beastProfile: p, height: 0.95,
    });
    // The view keys mount/species lookups off beast.id; the profile never
    // carried it, so every species fell into the tiger fallback.
    f.beast = { ...p, id: beastId };
    // A beast swings with its own numbers, not a sword's.
    Object.defineProperty(f, "weapon", {
      value: {
        ...WEAPONS.gladius, reach: p.reach, damage: p.damage,
        windup: p.windup, active: p.active, recover: p.recover,
        dirs: ["high"], armourPierce: { high: 0.35 },
      },
    });
    f.displayTitle = p.desc;
    return { fighter: f, skill: "veteranus", style: "beast" };
  }

  /** Spawn everything the ladder entry calls for and begin the ceremony. */
  start() {
    const d = this.def;

    // THE JOUST IS ITS OWN SIM. Combat never runs during the mounted phase;
    // sim/joust.js owns both riders with its own deterministic rng stream.
    // The riders are fighter-shaped records, so the view spawns and drives
    // them through the same pipeline as everyone else.
    if (d.type === "joust") {
      this.joust = new Joust({
        seed: this.seed,
        player: { name: this.inv ? this.inv.name : "You" },
        opponent: { name: d.joust && d.joust.name, skill: d.joust ? d.joust.skill : 0.5 },
        hooks: { onEvent: (e) => { if (this.hooks.onEvent) this.hooks.onEvent(e); } },
      });
      this.player = this.joust.riders.player;
      this.spawned.push({ fighter: this.joust.riders.player, role: "player" });
      this.spawned.push({ fighter: this.joust.riders.opponent, role: "opponent" });
      this._setState(STATE.ENTRY);
      if (this.hooks.onSpawn) this.hooks.onSpawn(this.spawned);
      return this;
    }

    this.player = this.combat.add(this._makePlayer());
    if (this.difficulty === "easy") {
      this.player._dmgOut = DIFFICULTY.easyPlayerDamage;   // (ship pass, S3a)
      // (finish lane) a roll begun this long before a blow lands is a read (normal: DUEL.stepReadWindow)
      if (DIFFICULTY.easyReadWindow) this.player._readWindow = DIFFICULTY.easyReadWindow;
      // (v71) the lighter enemy blows are for a man who covers (combat.js _uncovered)
      if (DIFFICULTY.easyCoverWindow) this.player._coverWindow = DIFFICULTY.easyCoverWindow;
      // (v71) a side roll on the read clears the giant's sweep too (combat.js _applyDuelHit)
      if (DIFFICULTY.easySweepSide) this.player._sweepSide = true;
    }
    this.spawned.push({ fighter: this.player, role: "player" });

    const enroll = (made, role) => {
      const f = this.combat.add(made.fighter);
      this.brains.set(f.id, new Brain(f, {
        skill: made.skill, style: made.style,
        seed: Math.floor(this.rng() * 1e9), combat: this.combat,
        decisionDrop: role === "ally" ? 0 : this._decisionDrop(),
      }));
      if (role !== "ally") this._weaken(f);
      // FINISH LANE (2026-12-07): A NON-LETHAL CARD (t1, "Nobody dies") - a beaten opponent YIELDS at 1 hp
      // (combat.js 'yield'); he used to die, lie in a blood pool and count as a kill
      if (role !== "ally" && this.def.lethal === false) f._yieldsAt1 = true;
      this.spawned.push({ fighter: f, role });
      return f;
    };

    // CATERVARII — the free-for-all.
    //
    // A ladder entry may declare `factions: [[spec,...],[spec,...],...]`.
    // Faction n becomes team n+1 (the player is always team 0) and every team
    // is hostile to every other, because Brain.target() already picks the
    // nearest fighter of ANY other team and combat.js already refuses to let a
    // swing land on your own team. The sim was N-faction all along; only the
    // resolution and the HUD ever assumed two sides.
    //
    // Roman name and Roman format: gladiators normally fought paired as
    // ORDINARII, but were sometimes sent in as CATERVARII — "in tumultuous
    // bodies", without science. That is also the licence for fielding more
    // opponents at lower skill, which is the difficulty lever an outnumbered
    // fight actually needs.
    //
    // Placement is RADIAL rather than two facing lines, or three factions all
    // spawn on top of each other on the same axis.
    if (d.factions && d.factions.length) {
      const teams = d.factions.length + 1;                 // +1 for the player
      d.factions.forEach((group, gi) => {
        const team = gi + 1;
        group.forEach((spec, i) => {
          const made = this._makeOpponent(spec, i, team);
          // Player sits at angle 0 (x = -14); spread the rest evenly around.
          const ang = ((gi + 1) / teams) * Math.PI * 2;
          const rad = 15 + i * 1.7;
          made.fighter.x = -Math.cos(ang) * rad;
          made.fighter.z = Math.sin(ang) * rad + (i - (group.length - 1) / 2) * 2.0;
          made.fighter.facing = Math.atan2(-made.fighter.x, -made.fighter.z);
          enroll(made, "opponent");
        });
      });
    } else {
      this._opponentSpecs().forEach((spec, i) => enroll(this._makeOpponent(spec, i, 1), "opponent"));
    }
    (d.beasts || []).forEach((b, i) => enroll(this._makeBeast(b, i), "beast"));

    // Allies fight on the player's side (2v2 and team munera).
    const allies = d.allies || (d.ally ? [d.ally] : []);
    allies.forEach((spec, i) => {
      const made = this._makeOpponent(spec, i, 0);
      made.fighter.x = -13 - i * 1.6;
      made.fighter.z = (i - 0.5) * 3.2;
      made.fighter.facing = Math.PI / 2;
      enroll(made, "ally");
    });

    this._setState(STATE.ENTRY);
    if (this.hooks.onSpawn) this.hooks.onSpawn(this.spawned);
    return this;
  }

  /** SHIP PASS (S3a): how many ranks lower the enemies decide (easy: one; mercy 2+: one more). */
  _decisionDrop() {
    return (this.difficulty === "easy" ? DIFFICULTY.easyDrop : 0) + (this.mercy >= DIFFICULTY.mercyDropFrom ? 1 : 0);
  }

  /** SHIP PASS (S3a): an enemy under the difficulty and the mercy steps (hp, damage, wind-ups). */
  _weaken(f) {
    if (!f || f.team === 0) return;
    const m = this.mercy;
    const hpK = Math.pow(DIFFICULTY.mercyHp, m);
    if (hpK !== 1) { f.maxHp = Math.max(1, Math.round(f.maxHp * hpK)); f.hp = f.maxHp; }
    f._dmgOut = (this.difficulty === "easy" ? DIFFICULTY.easyEnemyDamage : 1) * Math.pow(DIFFICULTY.mercyDamage, m);
    f._dmgOutBare = Math.pow(DIFFICULTY.mercyDamage, m);   // (v71) on a man who has not covered: the mercy steps only
    // (finish lane) a blow that lands on the player in his own swing - a trade - is not forgiven as much
    if (this.difficulty === "easy" && DIFFICULTY.easyEnemyTrade !== undefined) f._dmgOutTrade = DIFFICULTY.easyEnemyTrade * Math.pow(DIFFICULTY.mercyDamage, m);
    if (this.difficulty === "easy") { f._diffWindup = DIFFICULTY.easyWindup; f._diffMinWU = DIFFICULTY.easyMinWindup || 0; f._diffMinWULev = DIFFICULTY.easyLevelledWindup || 0; f._parriedReel = DIFFICULTY.easyParriedReel || 1; }
  }

  /**
   * SHIP PASS (S6): A TUTORIAL LESSON. For `seconds` the tutor (t1's paegniarius) offers the opening
   * the lesson teaches: "guard" (he holds a covering guard: kick it), "heavy" (he throws slow heavies:
   * parry one), "thrust" (he throws thrusts: side-step one), or null to clear. A no-op in any bout
   * without a tutor. boot.js calls it at the start of the kick, parry and side-step lessons.
   */
  tutorLesson(kind, seconds = 0, opts = null) {
    const k = kind === "guard" || kind === "heavy" || kind === "thrust" ? kind : null;
    for (const b of this.brains.values()) if (b.skillName === "tutor" && b.setLesson) b.setLesson(k, seconds);
    // (v71 fixer) THE TUTOR STANDS UNTIL THE LESSONS ARE TAUGHT. opts.open true: his health does not go below
    // TUTOR_LESSON_FLOOR of it (combat.js _lessonFloor, event `lesson_hold`); false: the floor is gone and the
    // next blow that would end him makes him yield, as before. The cut and chain lessons alone took him to his
    // yield in 8 cuts at fight time 12.7 s, with the guard lesson on screen at 0/3 (critic v71, d_t1), so the
    // first bout never taught the guard. Only boot.js's lessons set it; a sim run without them is unchanged.
    if (opts && typeof opts.open === "boolean") {
      for (const [id, b] of this.brains) {
        if (b.skillName !== "tutor") continue;
        const f = this.combat.fighters.find((x) => x.id === id);
        if (f) f._lessonFloor = opts.open ? Math.max(1, Math.round(f.maxHp * TUTOR_LESSON_FLOOR)) : 0;
      }
    }
    return k;
  }

  // -- state machine --------------------------------------------------------

  _setState(s) {
    this.state = s;
    this.stateT = 0;
    this.log.push({ t: +this.time.toFixed(2), state: s });
    if (this.hooks.onState) this.hooks.onState(s, this);
  }

  _cue(name, data = {}) {
    if (this.hooks.onCue) this.hooks.onCue(name, data);
  }

  /**
   * @param {number} dt
   * @param {object} playerCmd the command struct from Input (or a Brain, for a demo)
   */
  update(dt, playerCmd = {}) {
    this.time += dt;
    this.stateT += dt;
    // (finish-3) the result card's TIME is the fight itself: a 13-s hunt read "27s" with the entry, salute
    // and verdict counted (critic 2). `duration` keeps the whole bout for the tools that read it.
    if (this.state === STATE.FIGHT) this.fightTime = (this.fightTime || 0) + dt;

    switch (this.state) {
      case STATE.ENTRY:
        if (this.stateT === dt) this._cue("gate_open", { gate: "triumphalis" });
        if (this.stateT >= BEAT.entry) { this._cue("horn", { kind: "fanfare" }); this._setState(STATE.SALUTE); }
        break;

      case STATE.SALUTE:
        // Nothing can hurt anyone yet — a beat to read the opponent.
        if (this.stateT >= BEAT.salute) { this._cue("horn", { kind: "begin" }); this._setState(STATE.FIGHT); if (this.player && this.combat) this.player._coverSince = this.combat.time; }
        break;

      case STATE.FIGHT:
        this._runFight(dt, playerCmd);
        break;

      case STATE.VERDICT:
        // The deciding blow's slow-motion and hit-stop run out here; the
        // fight itself is over (see Combat.settle).
        this.combat.settle(dt);
        if (this.stateT >= BEAT.verdict) {
          this._cue("gate_open", { gate: "libitinaria" });
          this._setState(STATE.EXIT);
        }
        break;

      case STATE.EXIT:
        this.combat.settle(dt);
        if (this.stateT >= BEAT.exit) this._finish();
        break;

      default: break;
    }
    return this.state;
  }

  _runFight(dt, playerCmd) {
    if (this.joust) {
      // Translate the standard command shape into lance intent: holding
      // attack couches; heavy aims high, pushing forward aims mid (the
      // default), pulling back aims low.
      const cmd = playerCmd || {};
      const aim = cmd.heavy ? "high" : (cmd.moveZ < -0.35 ? "low" : "mid");
      this.joust.update(dt, { aim, couch: !!cmd.attack || !!cmd.block });
      if (this.joust.result && !this.result) {
        this.crowdFavour = clamp(this.crowdFavour +
          (this.joust.result.by === "unhorse" ? 0.25 : 0.1), 0, 1);
        this._decide(this.joust.result.playerWon);
      }
      return;
    }
    // Player
    if (this.player.alive) this.combat.command(this.player, playerCmd || {});
    // Everyone else
    for (const [id, brain] of this.brains) {
      const f = this.combat.get(id);
      if (f && f.alive) this.combat.command(f, brain.update(dt));
    }
    this.combat.update(dt);
    // (v72) the crowd's mood follows the fight (an observer: crowd_mood.js)
    if (this.mood && this.player) this.mood.tick(dt, this.combat, this.player);

    // WHO WAS FIGHTING (the referee's eye; target-mode fix-up 2026-12-01). The
    // clock counts, while a hostile man stands within REFEREE_RETREAT.near m of the
    // player, the seconds he spends giving ground (moving away from the nearest
    // hostile faster than REFEREE_RETREAT.speed). The summa rudis below does not
    // reward running: a man who gave ground for more than REFEREE_RETREAT.share
    // of that time cannot take the bout on the clock (retreat-and-click took the
    // minotaur 45 times in 300 on the referee's ruling).
    if (this.player.alive) {
      let nf = null, nd = Infinity;
      for (const f of this.combat.fighters) {
        if (!f.alive || f.team === this.player.team) continue;
        const d = Math.hypot(f.x - this.player.x, f.z - this.player.z);
        if (d < nd) { nd = d; nf = f; }
      }
      if (nf && nd <= REFEREE_RETREAT.near) {
        this._nearT = (this._nearT || 0) + dt;
        const away = ((this.player.vx || 0) * (this.player.x - nf.x) + (this.player.vz || 0) * (this.player.z - nf.z)) / Math.max(nd, 1e-6);
        if (away > REFEREE_RETREAT.speed) this._retreatT = (this._retreatT || 0) + dt;
      } else if (nf) {
        // keeping out of everyone's reach is running too (a kiter whose allies
        // did the fighting took g3 and p1 on the clock)
        this._nearT = (this._nearT || 0) + dt;
        this._retreatT = (this._retreatT || 0) + dt;
      }
    }

    // Crowd favour drifts toward how well the player is doing, and spikes on
    // spectacle. It is real money at settlement, so it must move on things the
    // player can influence.
    const hpFrac = this.player.alive ? this.player.hp / this.player.maxHp : 0;
    const target = clamp(0.25 + hpFrac * 0.4 + this.playerKills * 0.12, 0, 1);
    this.crowdFavour += (target - this.crowdFavour) * Math.min(1, 0.5 * dt);

    // --- resolution -------------------------------------------------------
    // Faction-agnostic. `living(1)` assumed exactly two sides, which is wrong
    // the moment a catervarii free-for-all fields three or four mutually
    // hostile factions: it counted only faction 1 and let the bout resolve as
    // a win while two other factions were still on their feet.
    const foesLeft = this.combat.hostilesTo(this.player.team).length;
    const alliesLeft = this.combat.living(this.player.team).length;

    if (!this.player.alive) { this._decide(false); return; }
    // (finish lane) a non-lethal card is won when its opponent yields (combat.js 'yield')
    if (this.def.lethal === false && this.combat.fighters.some((f) => f._yielded && f.team !== this.player.team) && foesLeft <= this.combat.fighters.filter((f) => f._yielded && f.alive && f.team !== this.player.team).length) { this._decide(true); return; }

    // Stalemate clock, for catervarii only.
    //
    // With three or more mutually hostile factions two AI parties can grind
    // each other indefinitely while the player circles the edge, and nothing
    // in the two-sided resolution ever fires. Measured: 1 stall in 20 seeds of
    // k2 before this existed. The summa rudis could and did stop a bout; the
    // fighter still standing with the most kills takes it.
    // (ship pass, S6: the catervarii clock is the same summa rudis, REFEREE_S, that the HUD's sand-glass reads)
    if (this.def.factions && this.stateT > REFEREE_S) {
      const mine = this.playerKills;
      let best = 0;
      for (const f of this.combat.fighters) if (f.team !== this.player.team) best = Math.max(best, f.kills || 0);
      this._cue("summa_rudis", { reason: "time" });
      // A man who killed nobody does not take a free-for-all on the clock:
      // "mine >= best" gave 0 >= 0 to a player who only ran (measured: a
      // never-swinging kiter won k1 193 of 200 this way). No contact goes
      // against the player, as in every other ruling.
      const ranK = (this._nearT || 0) > 0 && (this._retreatT || 0) > REFEREE_RETREAT.share * this._nearT;
      this._decide(mine > 0 && mine >= best && !ranK && this._fought("player"));
      return;
    }

    // THE SUMMA RUDIS STOPS EVERY BOUT, not only catervarii.
    //
    // No other match type had ANY time limit, so a fight that reached
    // equilibrium — two guards neither could break, or an exchange rhythm that
    // never produced a kill — simply ran forever. probe_match caught p3 and
    // then p1 stalled at its 240 s harness ceiling on specific seeds, and a
    // player in that bout would be equally stuck. Historically a munus that
    // dragged went to the editor's decision on the fighters' condition
    // (stantes missi — both sent home standing); here the referee calls it on
    // remaining condition: the side in better shape takes the verdict.
    if (this.stateT - (this._engagementT || 0) > REFEREE_S) {
      // THE PIT HAS NO VERDICT. An endless bout that stalls (verified: one
      // seed's mutual-passivity treadmill ran the clock and the referee
      // ruled FOR the player — a "no card, no end" mode ending in VICTORIA)
      // is answered the only way the Pit answers anything: the gate opens
      // and more men walk out. The engagement clock resets with the wave.
      if (this.def.endless) {
        this._engagementT = this.stateT; this._blows = { player: 0, foe: 0 };
        this.wave++;
        this._spawnWave();
        return;
      }
      const side = (team) => {
        let hp = 0, max = 0;
        for (const f of this.combat.fighters) {
          if (f.team !== team || !f.alive) continue;
          hp += f.hp; max += f.maxHp;
        }
        return max > 0 ? hp / max : 0;
      };
      let foesBest = 0;
      const seen = new Set();
      for (const f of this.combat.fighters) {
        if (f.team === this.player.team || !f.alive || seen.has(f.team)) continue;
        seen.add(f.team);
        foesBest = Math.max(foesBest, side(f.team));
      }
      this._cue("summa_rudis", { reason: "time" });
      // THE COWARD'S VERDICT. `>=` handed ties to the player, and both sides
      // at full hp is a tie — so refusing to engage for 150 s beat the
      // hardest bouts on the card (measured: 3/3 zero-contact c1 "wins",
      // 0 swings from either side). The referee now rules for the player
      // only on a STRICT advantage, and a bout with no contact at all goes
      // against the man the crowd paid to watch fight.
      const ran = (this._nearT || 0) > 0 && (this._retreatT || 0) > REFEREE_RETREAT.share * this._nearT;
      // SHIP PASS (S4): a player who did not fight cannot take it; a foe who did not fight cannot keep it
      const pFought = this._fought("player"), fFought = this._fought("foe");
      const ruling = !pFought ? false : !fFought ? !ran : (this._anyContact && !ran ? side(this.player.team) > foesBest + 1e-6 : false);
      this._decide(ruling);
      return;
    }

    if (foesLeft === 0) {
      // Survival waves and the tertiarius surprise both reuse this hook.
      if (this.def.type === "survival" && this.wave + 1 < (this.def.waves || 1)) {
        this.wave++;
        // Fresh opponents restart the summa rudis clock — the verdict rule
        // bounds each ENGAGEMENT, not the whole gauntlet, or a multi-stage
        // bout could be called before its later stages ever walked out.
        this._engagementT = this.stateT; this._blows = { player: 0, foe: 0 };
        this._spawnWave();
        return;
      }
      if (this.def.tertiarius && !this._tertiariusSent) {
        this._tertiariusSent = true;
        this._engagementT = this.stateT; this._blows = { player: 0, foe: 0 };   // same rule as waves
        this._cue("horn", { kind: "tertiarius" });
        const made = this._makeOpponent(this.def.tertiarius, 9, 1);
        made.fighter.x = 16; made.fighter.z = 0;
        const f = this.combat.add(made.fighter);
        this.brains.set(f.id, new Brain(f, { skill: made.skill, style: made.style, seed: Math.floor(this.rng() * 1e9), combat: this.combat, decisionDrop: this._decisionDrop() }));
        this._weaken(f);
        this.spawned.push({ fighter: f, role: "tertiarius" });
        if (this.hooks.onSpawn) this.hooks.onSpawn([{ fighter: f, role: "tertiarius" }]);
        return;
      }
      this._decide(true);
      return;
    }

    if (alliesLeft === 0) { this._decide(false); return; }
  }

  _spawnWave() {
    // THE BREATHER BETWEEN WAVES.
    //
    // Survival ran continuously: no stamina back, no wound relief, waves
    // growing from 1 to 4 opponents. With the id collision fixed the bout
    // stopped hanging and started simply killing the player at wave 2 of 5 —
    // still 0% across 20 seeds, because there is no way to out-fight an
    // escalating queue while your own resources only ever go down.
    //
    // Real munera had intervals. Water, sponges, the sand raked, sometimes the
    // hydraulis playing — a fighter was a valuable animal and was not run to
    // death without pause. Stamina fully returns and a little health with it;
    // wounds stay, so the fight still accumulates and a long survival still
    // ends you.
    if (this.player && this.player.alive && this.wave > 0) {
      this.player.stamina = this.player.maxStamina;
      this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * SURVIVAL.breatherHp);
      this._cue("interval", { wave: this.wave + 1 });
    }
    const pool = ["thraex", "murmillo", "hoplomachus", "dimachaerus"];
    // Attacker count is capped by the token system anyway; 3 on the sand is
    // pressure, more is a queue.
    // (ship pass, S3c: at most SURVIVAL.maxPerWave men a wave — two attack at once from primus up anyway)
    const n = Math.min(SURVIVAL.maxPerWave, 1 + Math.floor(this.wave / 2));
    // THE PIT (endless): the sand itself promotes. Skill climbs a band every
    // three cleared waves, so depth — not the clock — is the difficulty curve
    // and the deepest-wave record means something.
    const PIT_BANDS = ["gregarius", "veteranus", "primus", "champion", "legend"];
    const pitSkill = this.def.endless
      ? PIT_BANDS[Math.min(PIT_BANDS.length - 1, Math.floor(this.wave / 3))]
      : null;
    const fresh = [];
    for (let i = 0; i < n; i++) {
      const made = this._makeOpponent(
        // (ship pass, S3c: a survival card may name its waves' rank, def.waveSkill)
        { armatura: pool[Math.floor(this.rng() * pool.length)], skill: pitSkill || this.def.waveSkill || this.def.opponents?.[0]?.skill || "gregarius" },
        i, 1
      );
      const f = this.combat.add(made.fighter);
      this.brains.set(f.id, new Brain(f, { skill: made.skill, style: made.style, seed: Math.floor(this.rng() * 1e9), combat: this.combat, decisionDrop: this._decisionDrop() }));
      this._weaken(f);
      const rec = { fighter: f, role: "opponent" };
      this.spawned.push(rec);
      fresh.push(rec);
    }
    this._cue("horn", { kind: "wave" });
    this._cue("wave", { wave: this.wave + 1, of: this.def.waves });
    if (this.hooks.onSpawn) this.hooks.onSpawn(fresh);
  }

  /**
   * Ad digitum. The loser raises a finger; the editor decides. Missio is the
   * norm — trained gladiators were expensive, and roughly 1 bout in 10 ended
   * in a death.
   */
  /** (new-fight lane) The player lays down his arms: a loss, by the same verdict path; no mercy for it. */
  forfeit() {
    if (this.result || this.verdict) return false;
    this.forfeited = true;
    this._decide(false);
    return true;
  }

  _decide(playerWon) {
    const lethal = this.def.lethal !== false;
    let spared = true;
    if (lethal) {
      // A well-fought bout is far more likely to earn the reprieve.
      const base = MUNUS.surrender.missioChance;
      const favour = playerWon ? this.crowdFavour : this.crowdFavour * 0.75;
      spared = this.rng() < clamp(base * (0.55 + favour * 0.7), 0, 0.98);
    }
    this.verdict = { playerWon, spared, crowdFavour: +this.crowdFavour.toFixed(2) };
    this._cue("verdict", this.verdict);
    this._setState(STATE.VERDICT);
  }

  _finish() {
    const v = this.verdict || { playerWon: false, spared: true };
    const flawless = v.playerWon && !this.tookDamage;
    // (v72) THE CROWD'S GIFT: a won bout the stands enjoyed pays up to MOOD.giftShare of the card's purse
    // on top (crowd_mood.js gift; a dull win, a loss, the joust and a card without a purse: nothing)
    const crowdGift = v.playerWon && this.mood ? this.mood.gift(this.def.purse || 0) : 0;
    const settled = this.inv.settle({
      won: v.playerWon,
      kills: this.playerKills,
      flawless,
      crowdFavour: this.crowdFavour,
      matchId: this.def.id,
      // (new-fight lane) a loss raises the card's mercy only where mercy applies, and never by a forfeit
      mercy: mercyApplies(this.def) && !this.forfeited,
      bonus: (this.def.purse ? Math.round(this.def.purse * 0.35) : 0) + crowdGift,
      // Wear inputs. Tallied from the bout's own hit events so a long, bloody
      // fight costs more at the smith than a quick clean one.
      damageDealt: this._dmgDealt || 0,
      damageTaken: this._dmgTaken || 0,
      blocks: this._blocks || 0,
    });
    // The Pit's score is DEPTH — record it before the save below.
    if (this.def.endless) this.inv.pitBest = Math.max(this.inv.pitBest || 0, this.wave + 1);
    this.result = {
      ...v, flawless, kills: this.playerKills,
      purse: settled.purse, gold: settled.gold,
      // (v72) the part of the purse the crowd gave, and how they took the bout (0..1)
      crowdGift, crowdMood: this.mood ? +this.mood.average().toFixed(3) : null,
      rankUp: settled.rankUp ? settled.rankUp.name : null,
      rank: settled.rank.name,
      duration: +this.time.toFixed(1),
      fightTime: +(this.fightTime || 0).toFixed(1),
      wave: this.wave + 1,
    };
    this.inv.save();
    this._setState(STATE.DONE);
    if (this.hooks.onResult) this.hooks.onResult(this.result);
  }

  // -- combat event routing --------------------------------------------------

  /** Did this side start at least one blow per REFEREE_BLOW_EVERY s of the engagement (ship pass, S4)? */
  _fought(who) {
    const T = Math.max(0, this.stateT - (this._engagementT || 0));
    const n = (this._blows || {})[who] || 0;
    return n >= T / REFEREE_BLOW_EVERY;
  }

  _onCombatEvent(e) {
    if (this.mood) this.mood.onEvent(e, this.combat);
    // (ship pass, S4) blows started, by side, for the referee's ruling
    if ((e.type === "swing" && !e.upgrade) || e.type === "net_throw") {
      const b = this._blows || (this._blows = { player: 0, foe: 0 });
      if (this.player && e.id === this.player.id) b.player++;
      else if (this.player) { const f = this.combat.get(e.id); if (f && f.team !== this.player.team) b.foe++; }
    }
    // Any exchange at all — hit, block, parry or bind — marks the bout as
    // FOUGHT. The 150 s referee decision reads this: a bout with zero contact
    // is ruled against the player (see the summa rudis branch).
    if (e.type === "hit" || e.type === "block" || e.type === "parry" || e.type === "clash") {
      this._anyContact = true;
    }
    if (e.type === "hit") {
      // Tally what the smith will charge for. A shield that stopped a lot and
      // a blade that did a lot of work both come home needing attention.
      if (e.target === "player") { this.tookDamage = true; this._dmgTaken = (this._dmgTaken || 0) + (e.damage || 0); }
      if (e.attacker === "player") {
        this._dmgDealt = (this._dmgDealt || 0) + (e.damage || 0);
        this.crowdFavour = clamp(this.crowdFavour + (e.heavy ? 0.05 : 0.02), 0, 1);
      }
    } else if ((e.type === "block" || e.type === "parry") && e.target === "player") {
      this._blocks = (this._blocks || 0) + 1;
      if (e.type === "parry") this.crowdFavour = clamp(this.crowdFavour + 0.06, 0, 1);
    } else if (e.type === "death") {
      if (e.by === "player") { this.playerKills++; this.crowdFavour = clamp(this.crowdFavour + 0.16, 0, 1); }
    }
    // (the old standalone parry branch lived here and is now unreachable — the
    // block/parry case above catches it and awards the same favour)
    if (this.hooks.onEvent) this.hooks.onEvent(e);
  }

  // -- readouts -------------------------------------------------------------

  snapshot() {
    return {
      state: this.state, stateT: +this.stateT.toFixed(2), time: +this.time.toFixed(2),
      crowdFavour: +this.crowdFavour.toFixed(3),
      wave: this.wave, kills: this.playerKills,
      combat: this.combat.snapshot(),
      result: this.result,
    };
  }

  /** HUD-facing view of the player and the current primary threat. */
  hudState() {
    const p = this.player;
    const foes = this.combat.hostilesTo(p ? p.team : 0);
    const foe = foes.length
      ? foes.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b))
      : null;
    if (this.joust) {
      const o = this.joust.riders.opponent;
      return {
        state: this.state,
        player: p ? { name: p.name, hp: Math.max(0, p.hp), maxHp: p.maxHp,
          stamina: p.stamina, maxStamina: p.maxStamina,
          shieldHp: 0, shieldBroken: false, phase: p.phase, combo: 0, alive: p.alive } : null,
        foe: { name: o.name, title: "Eques", hp: Math.max(0, o.hp), maxHp: o.maxHp,
          phase: o.phase, alive: o.alive, isBeast: false },
        foesLeft: o.alive ? 1 : 0,
        crowdFavour: this.crowdFavour,
        wave: 1, waves: 1,
        joust: this.joust.snapshot(),
      };
    }
    return {
      state: this.state,
      player: p ? {
        name: p.name, hp: Math.max(0, p.hp), maxHp: p.maxHp,
        stamina: Math.max(0, p.stamina), maxStamina: p.maxStamina,
        shieldHp: p.shieldHp, shieldBroken: p.shieldBroken,
        phase: p.phase, combo: p.comboCount, alive: p.alive,
        // the guard compass reads these
        blocking: p.blocking, blockDir: p.blockDir || null,
        attackDir: (p.phase === PHASE.WINDUP || p.phase === PHASE.ACTIVE) ? p.attackDir : null,
        // the net pip: only rendered when the kit carries one
        hasNet: p.weaponId === "trident",
        netCd: p.netCd || 0, netCdMax: FEEL.netCooldown,
        netted: (p.netT || 0) > 0,
        // (finish-3) where his own blade lies while he is disarmed: the HUD marks it (critic 2: after the
        // 3-s prompt nothing pointed at the sword, and attack does nothing until it is taken up)
        blade: p.disarmed ? (() => { const g = (this.combat.groundItems || []).find((it) => it.owner === p.id); return g ? { x: g.x, z: g.z } : null; })() : null,
      } : null,
      foe: foe ? {
        name: foe.name, title: foe.displayTitle || "",
        hp: Math.max(0, foe.hp), maxHp: foe.maxHp,
        phase: foe.phase, alive: foe.alive, isBeast: foe.isBeast,
        // the guard-break economy, finally visible
        stamina: Math.max(0, foe.stamina), maxStamina: foe.maxStamina,
        shieldFrac: (foe.shieldId && foe.shieldId !== "none" && foe.shieldHpMax)
          ? Math.max(0, foe.shieldHp) / foe.shieldHpMax
          : (foe.shieldId && foe.shieldId !== "none" && foe.shieldHp > 0 ? Math.min(1, foe.shieldHp / 100) : null),
      } : null,
      // Every hostile mid-attack: the HUD draws a direction telegraph over
      // their head and clamps it to the screen edge when off-frustum.
      threats: foes.filter((f) => f.alive && (f.phase === PHASE.WINDUP || f.phase === PHASE.ACTIVE))
        .map((f) => ({
          x: f.x, z: f.z, dir: f.attackDir || "high", phase: f.phase,
          frac: f.phase === PHASE.ACTIVE ? 1 :
            Math.min(1, f.phaseT / Math.max(0.05, f.weapon ? f.weapon.windup : 0.4)),
        })),
      foesLeft: foes.length,
      crowdFavour: this.crowdFavour,
      wave: this.wave + 1, waves: this.def.waves || 1,
    };
  }
}
