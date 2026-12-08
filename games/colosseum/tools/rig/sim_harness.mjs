// Shared fight harness for tools/rig/sim_score.mjs and tools/rig/r1b_ladder.mjs.
//
// It runs fights on ANY sim root (a folder holding runtime/), so the committed
// game exported with `git archive` and the working tree are measured by the
// same code. Nothing is stubbed:
//   - persona bouts are a real sim/match.js Match built from the ladder entry
//     with a fresh save's Inventory; the persona presses KEYS into the root's
//     own runtime/core/input.js Input; the command struct goes through the
//     boot.js stepSim 0.35 s input buffer and the camera yaw is damped as
//     view/bout.js damps it. This loop is tools/probe_duel.mjs runBout()
//     line for line (the committed and the W04b copies of that loop are the
//     same); only the persona is passed in instead of looked up, so the
//     committed and the upgraded persona files can both be played.
//   - AI against AI and the beast bouts are the root's own Brain.
// The measurement wraps Combat.prototype._separate only to READ positions
// before and after it (push size, wall excursion); the wrapper calls the
// original unchanged and alters nothing.
//
// Every fight is a pure function of (root, kind, arguments, seed).

import path from "node:path";
import { pathToFileURL } from "node:url";

export const DT = 1 / 60;               // boot.js FIXED_DT
const DECIDE_EVERY = 3;                  // 50 ms: tools/rig/bot.js's cadence
const TAP_MS = 70;
const HARNESS_CAP_S = 400;   // round 4: 260 cut off v4 (two 180-s engagements in one tertiarius bout)
const REFEREE_S = 150;

export async function loadRoot(root) {
  const u = (p) => pathToFileURL(path.join(root, p)).href;
  const M = {};
  Object.assign(M, await import(u("runtime/sim/match.js")));
  M.Inventory = (await import(u("runtime/sim/inventory.js"))).Inventory;
  const roster = await import(u("runtime/data/roster.js"));
  M.LADDER = roster.LADDER; M.CHAMPIONS = roster.CHAMPIONS;
  Object.assign(M, await import(u("runtime/sim/combat.js")));
  const ai = await import(u("runtime/sim/ai.js"));
  M.Brain = ai.Brain; M.ai = ai;
  M.weapons = await import(u("runtime/data/weapons.js"));
  M.ARMATURAE = M.weapons.ARMATURAE; M.WEAPONS = M.weapons.WEAPONS;
  M.dampAngle = (await import(u("runtime/core/util.js"))).dampAngle;
  const had = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const prev = globalThis.window;
  const stub = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280 };
  globalThis.window = stub;
  const inputMod = await import(u("runtime/core/input.js"));
  if (!had) delete globalThis.window; else globalThis.window = prev;
  M.makeInput = () => {
    const h = Object.prototype.hasOwnProperty.call(globalThis, "window");
    const pv = globalThis.window;
    globalThis.window = stub;
    try { return new inputMod.Input(); } finally { if (!h) delete globalThis.window; else globalThis.window = pv; }
  };
  // read-only instrumentation of the separation step
  const orig = M.Combat.prototype._separate;
  M.Combat.prototype._separate = function () {
    const probe = this._probe;
    if (!probe) return orig.call(this);
    const before = this.fighters.map((f) => [f.x, f.z]);
    const r = orig.call(this);
    probe(this, before);
    return r;
  };
  return M;
}

function makePad(input) {
  const held = new Set();
  const pending = [];
  const down = (code) => input._onKeyDown({ code, preventDefault() {} });
  const up = (code) => input._onKeyUp({ code });
  const pad = {
    now: 0,
    hold(code, on) {
      if (on && !held.has(code)) { held.add(code); down(code); }
      else if (!on && held.has(code)) { held.delete(code); up(code); }
    },
    // tap = keydown now, keyup `ms` later (default 70 ms; round 4: personas pass a
    // seeded 70-200 ms press so hold-to-heavy is met the way a person's finger meets it)
    tap(code, ms = TAP_MS) {
      down(code); pending.push({ at: pad.now + ms, code });
      pending.sort((a, b) => a.at - b.at);
    },
    flush(now) { pad.now = now; while (pending.length && pending[0].at <= now) up(pending.shift().code); },
    releaseAll() { for (const c of [...held]) pad.hold(c, false); },
  };
  return pad;
}
/** What a quick-step costs this man right now (boot.js stepSim's gate; ship pass S6). */
function stepPrice(M, p, now) {
  const D = M.weapons && M.weapons.DUEL;
  if (!D || D.stepStamina === undefined) return M.FEEL.dodgeStamina ?? 22;
  return now - (p._lastStepT ?? -99) < D.stepRepeatWindow ? D.stepStaminaRepeat : D.stepStamina;
}
const nearest = (p, foes) => foes.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b));

/**
 * Per-fight measurements. `mainId` is the man the duel numbers are about
 * (the player); his "opponent" for distance purposes is the nearest living
 * hostile. Spacing numbers cover EVERY pair of hostile men (beasts excluded).
 */
class Meter {
  constructor(C, M, mainId) {
    this.C = C; this.M = M; this.mainId = mainId;
    this.hp = [];             // main man's hp fraction per tick
    this.foeHpStart = null;
    this.minHostile = Infinity;  // every hostile pair of men, after separation
    this.minMain = Infinity;     // main man v nearest hostile man
    this.idle = 0; this.idleBand = 0; this.engaged = false;
    this.maxEllipse = 0; this.outside = 0;
    this.reversals = 0; this.pushTicks = 0; this.maxPush = 0;
    this.bigReversals = 0;      // both pushes over 1 cm
    this.velFlips = 0; this.maxVelStreak = 0;
    this.maxRevStreak = 0;      // consecutive ticks a man's push flipped direction (sustained = visible jitter)
    this._lastPush = new Map();
    this._track = new Map();     // id -> ring of {x,z,moving}
    this.maxPinnedS = 0;
    this.firstExhaust = null;
    this.ticks = 0;
    this.landed = 0; this.taken = 0;
    // --- section 8.2 measurements (duel_rules lane, 2026-12-01; additive) ---
    this.t0 = C.time;
    this.firstHit = null;          // s from the start of the fight to the first landed blow
    this.exchanges = 0;            // clusters of attacks separated by >= 1.2 s without one
    this._lastSwingT = -1e9;
    this.leadChanges = 0; this._lead = 0;
    // per side: "me" = the main man's team, "foe" = everyone hostile to it
    this.side = { me: { swings: 0, hit: 0, block: 0, parry: 0, evaded: 0, clash: 0, kickOpen: 0 }, foe: { swings: 0, hit: 0, block: 0, parry: 0, evaded: 0, clash: 0, kickOpen: 0 } };
    this.moves = { me: {}, foe: {} };   // swing events by move id (the player's own: mainMoves)
    this.mainMoves = {};
    this.mainVerbs = { parry: 0, dodge: 0, kick: 0, riposte: 0, heavy: 0, thrust: 0, chain2: 0, chain3: 0, feint: 0 };
    this.dmgMain = 0; this.dmgAllies = 0; this.dmgTaken = 0;
    // --- round 4 (2026-12-01): raw v clamped bursts, stalls, the net, AI steps ---
    this.rawTaken = 0; this.rawCum = [];      // damage the main man took BEFORE the 3-s rule rode it
    this.riddenMain = 0; this.riddenAny = 0;  // 'ridden' events (the clamp fired): on him / anyone
    this.quietT = 0; this.maxQuiet = 0;       // s with no blow thrown by anyone while two hostile men stand within 4 m
    this.netThrows = 0; this.netHits = 0;     // net casts in the bout (anyone) and catches
    this.netThrowsFoe = 0;
    this._mainSw = null;                      // the main man's blow in flight: {move, th}
    this.mainTH = 0; this.foeStepTH = 0;      // his thrusts + heavies, and foe quick-steps begun inside their wind-up
    this.mainTHevaded = 0;
    this.foeFeints = 0; this.foeParryMiss = 0; this.mainParryMiss = 0; this.foeHolds = 0;
    this.kickOpenFoe = 0; this.kickWhiffFoe = 0;
    C._probe = (c, before) => this._afterSeparate(c, before);
  }
  _teamOf(id) { const f = this.C.fighters.find((x) => x.id === id); return f ? f.team : null; }
  _sideOf(id) {
    const main = this.C.fighters.find((x) => x.id === this.mainId);
    const t = this._teamOf(id);
    if (!main || t === null) return null;
    return t === main.team ? "me" : "foe";
  }
  _inReach(e) {
    const me = this.C.fighters.find((x) => x.id === e.id);
    if (!me) return true;
    const r = (e.reach || 0) + (e.type === "swing" ? (e.lunge || 0) : 0) + 0.3;
    for (const o of this.C.fighters) if (o.alive && o.team !== me.team && Math.hypot(o.x - e.x, o.z - e.z) <= r) return true;
    return false;
  }
  event(e) {
    const t = this.C.time - this.t0;
    // round 4, fourth pass (STRICTER): a blow counts as activity only if it was started within its
    // reach of a hostile (strike range + lunge + 0.3 m; a net cast within its range + 0.3 m). Heavies
    // thrown at the air from 3 m used to reset the clock (third checker, 'nethover' v1).
    if ((e.type === "swing" || e.type === "net_throw") && this._inReach(e)) this.quietT = 0;
    if (e.type === "net_throw") { this.netThrows++; if (this._sideOf(e.id) === "foe") this.netThrowsFoe++; }
    if (e.type === "net_hit") this.netHits++;
    if (e.type === "ridden") { this.riddenAny++; if (e.target === this.mainId) this.riddenMain++; }
    if (e.type === "hit" && e.target === this.mainId) this.rawTaken += (e.raw ?? e.damage) || 0;
    if (e.type === "swing" && e.id === this.mainId) {
      if (e.upgrade && e.move === "heavy") { if (!(this._mainSw && this._mainSw.th)) this.mainTH++; this._mainSw = { move: "heavy", th: true }; }
      else if (!e.upgrade) { const th = e.move === "thrust" || e.move === "heavy"; if (th) this.mainTH++; this._mainSw = { move: e.move, th }; }
    }
    if (e.type === "dodge" && this._sideOf(e.id) === "foe") {
      const me = this.C.fighters.find((x) => x.id === this.mainId);
      if (me && me.phase === "windup" && this._mainSw && this._mainSw.th) this.foeStepTH++;
    }
    if (e.type === "dodged" && e.attacker === this.mainId && (e.move === "thrust" || e.move === "heavy")) this.mainTHevaded++;
    if (e.type === "cancel" && this._sideOf(e.id) === "foe") this.foeFeints++;
    if (e.type === "swing_hold" && this._sideOf(e.id) === "foe") this.foeHolds++;
    if (e.type === "parry_miss") { if (e.id === this.mainId) this.mainParryMiss++; else if (this._sideOf(e.id) === "foe") this.foeParryMiss++; }
    if (e.type === "kicked" && this._sideOf(e.attacker) === "foe" && e.target === this.mainId) this.kickOpenFoe++;
    if (e.type === "kick_whiff" && this._sideOf(e.attacker) === "foe") this.kickWhiffFoe++;
    if (e.type === "swing") {
      const sd = this._sideOf(e.id); if (!sd) return;
      const f = this.C.fighters.find((x) => x.id === e.id);
      if (f && f.isBeast) return;
      if (e.upgrade) { this.moves[sd][e.move] = (this.moves[sd][e.move] || 0) + 1; if (e.id === this.mainId) { this.mainMoves[e.move] = (this.mainMoves[e.move] || 0) + 1; this.mainVerbs.heavy++; } return; }
      // the main pair's swings only (allies are not the duel)
      if (sd === "foe" || e.id === this.mainId) {
        if (t - this._lastSwingT >= 1.2) this.exchanges++;
        this._lastSwingT = t;
      }
      this.side[sd].swings++;
      const mv = e.move || "?";
      this.moves[sd][mv] = (this.moves[sd][mv] || 0) + 1;
      if (e.id === this.mainId) {
        this.mainMoves[mv] = (this.mainMoves[mv] || 0) + 1;
        if (mv === "kick") this.mainVerbs.kick++;
        if (mv === "riposte") this.mainVerbs.riposte++;
        if (mv === "heavy") this.mainVerbs.heavy++;
        if (mv === "thrust") this.mainVerbs.thrust++;
        if ((e.chain || 0) === 2) this.mainVerbs.chain2++;
        if ((e.chain || 0) >= 3) this.mainVerbs.chain3++;
      }
    } else if (e.type === "hit" || e.type === "block" || e.type === "parry" || e.type === "dodged") {
      const sd = this._sideOf(e.attacker); if (!sd) return;
      const k = e.type === "dodged" ? "evaded" : e.type;
      this.side[sd][k]++;
      if (e.type === "hit") {
        const main = this.C.fighters.find((x) => x.id === this.mainId);
        if (this.firstHit === null && (e.attacker === this.mainId || e.target === this.mainId)) this.firstHit = t;
        if (e.attacker === this.mainId) this.dmgMain += e.damage || 0;
        else if (sd === "me") this.dmgAllies += e.damage || 0;
        if (e.target === this.mainId) this.dmgTaken += e.damage || 0;
        void main;
      }
      if (e.type === "parry" && e.target === this.mainId) this.mainVerbs.parry++;
    } else if (e.type === "clash") {
      const sd = this._sideOf(e.a); if (sd) this.side[sd].clash++;
    } else if (e.type === "kicked") {
      const sd = this._sideOf(e.attacker); if (sd && e.guarded) this.side[sd].kickOpen++;
    } else if (e.type === "dodge" && e.id === this.mainId) {
      this.mainVerbs.dodge++;
      if (e.step === "side") this.mainVerbs.stepSide = (this.mainVerbs.stepSide || 0) + 1;
    } else if (e.type === "cancel" && e.id === this.mainId) {
      this.mainVerbs.feint++;
    }
  }
  _afterSeparate(C, before) {
    const a = C.arena && C.arena.playable;
    for (let i = 0; i < C.fighters.length; i++) {
      const f = C.fighters[i];
      if (!f.alive) continue;
      const px = f.x - before[i][0], pz = f.z - before[i][1];
      const m = Math.hypot(px, pz);
      if (m > 0.005) {
        this.pushTicks++;
        this.maxPush = Math.max(this.maxPush, m);
        const lp = this._lastPush.get(f.id);
        if (lp && lp[0] * px + lp[1] * pz < 0) {
          this.reversals++;
          if (m > 0.01 && Math.hypot(lp[0], lp[1]) > 0.01) this.bigReversals++;
          f._revStreak = (f._revStreak || 0) + 1;
          this.maxRevStreak = Math.max(this.maxRevStreak, f._revStreak);
        } else f._revStreak = 0;
        this._lastPush.set(f.id, [px, pz]);
      } else { this._lastPush.delete(f.id); f._revStreak = 0; }
      if (a) {
        const n = Math.sqrt((f.x * f.x) / (a.a * a.a) + (f.z * f.z) / (a.b * a.b));
        this.maxEllipse = Math.max(this.maxEllipse, n);
        if (n > 1.0 + 1e-6) this.outside++;
      }
    }
  }
  tick(won = null) {
    const C = this.C;
    this.ticks++;
    const p = C.get ? C.get(this.mainId) : C.fighters.find((f) => f.id === this.mainId);
    const men = C.fighters.filter((f) => f.alive && !f.isBeast);
    for (let i = 0; i < men.length; i++) for (let j = i + 1; j < men.length; j++) {
      if (men[i].team === men[j].team) continue;
      this.minHostile = Math.min(this.minHostile, Math.hypot(men[i].x - men[j].x, men[i].z - men[j].z));
    }
    // pinned: a man trying to walk (speed asked > 0.5 m/s) whose position has
    // moved less than 0.15 m over the last 2 s while asking the whole time
    for (const f of C.fighters) {
      if (!f.alive) { this._track.delete(f.id); continue; }
      const asked = f._cmd && Math.hypot(f._cmd.moveX || 0, f._cmd.moveZ || 0) > 0.5 && (f.phase === "idle" || f.phase === "recover");
      let t = this._track.get(f.id);
      if (!t) { t = []; this._track.set(f.id, t); }
      t.push(asked ? [f.x, f.z] : null);
      if (t.length > 120) t.shift();
      if (t.length === 120 && t.every((q) => q)) {
        const d = Math.hypot(t[119][0] - t[0][0], t[119][1] - t[0][1]);
        if (d < 0.15) { f._pinnedT = (f._pinnedT || 2) + DT; this.maxPinnedS = Math.max(this.maxPinnedS, f._pinnedT); } else f._pinnedT = 0;
      } else f._pinnedT = 0;
    }
    // walking direction reversing tick to tick (|v| > 0.5 m/s both ticks,
    // opposite headings): what the view animates as stutter
    for (const f of C.fighters) {
      if (!f.alive) continue;
      const v = [f.vx || 0, f.vz || 0], lv = f._lastV;
      if (lv && Math.hypot(v[0], v[1]) > 0.5 && Math.hypot(lv[0], lv[1]) > 0.5 && v[0] * lv[0] + v[1] * lv[1] < 0) {
        this.velFlips++; f._vStreak = (f._vStreak || 0) + 1; this.maxVelStreak = Math.max(this.maxVelStreak, f._vStreak);
      } else f._vStreak = 0;
      f._lastV = v;
    }
    // the stall clock: any two hostile men within 4 m, and nobody throws a blow
    {
      let near = false;
      for (let i = 0; i < men.length && !near; i++) for (let j = i + 1; j < men.length; j++) {
        if (men[i].team === men[j].team) continue;
        if (Math.hypot(men[i].x - men[j].x, men[i].z - men[j].z) <= 4.0) { near = true; break; }
      }
      if (near) { this.quietT += DT; this.maxQuiet = Math.max(this.maxQuiet, this.quietT); } else this.quietT = 0;
    }
    if (!p) return;
    this.hp.push(Math.max(0, p.hp) / p.maxHp);
    this.rawCum.push(this.rawTaken / p.maxHp);
    // lead changes: sign changes of (his health share - the hostile side's), 5% hysteresis
    {
      let hh = 0, hm = 0;
      for (const f of C.fighters) if (f.team !== p.team && !f.isBeast) { hh += Math.max(0, f.hp); hm += f.maxHp; }
      if (hm > 0) {
        const d = Math.max(0, p.hp) / p.maxHp - hh / hm;
        if (d > 0.05 && this._lead !== 1) { if (this._lead === -1) this.leadChanges++; this._lead = 1; }
        else if (d < -0.05 && this._lead !== -1) { if (this._lead === 1) this.leadChanges++; this._lead = -1; }
      }
    }
    if (this.firstExhaust === null && p.stamina < this.M.FEEL.exhaustedThreshold) this.firstExhaust = C.time;
    const foes = C.fighters.filter((f) => f.alive && f.team !== p.team && !f.isBeast);
    if (p.alive && foes.length) {
      const f = nearest(p, foes);
      const d = Math.hypot(f.x - p.x, f.z - p.z);
      this.minMain = Math.min(this.minMain, d);
      if (d < 5.0) this.engaged = true;
      const busy = (x) => x.phase === "windup" || x.phase === "active";
      if (this.engaged && !busy(p) && !busy(f)) { this.idle++; if (d >= 1.8 && d <= 2.7) this.idleBand++; }
    }
  }
  worst3s() {
    const W = Math.round(3 / DT); let w = 0;
    for (let i = 0; i < this.hp.length; i++) w = Math.max(w, this.hp[i] - this.hp[Math.min(this.hp.length - 1, i + W)]);
    return w;
  }
  /** The same on the blows' RAW damage (before the 3-s rule rode any of it; round 4, D5). */
  worst3sRaw() {
    const W = Math.round(3 / DT); let w = 0; const c = this.rawCum;
    for (let i = 0; i < c.length; i++) w = Math.max(w, c[Math.min(c.length - 1, i + W)] - (i ? c[i - 1] : 0));
    return w;
  }
  out() {
    const r3 = (x) => (x === null || !isFinite(x) ? null : Math.round(x * 1000) / 1000);
    return {
      minHostile: r3(this.minHostile), minMain: r3(this.minMain),
      idleN: this.idle, idleBand: this.idle ? r3(this.idleBand / this.idle) : null,
      worst3s: r3(this.worst3s()), minHp: r3(this.hp.length ? Math.min(...this.hp) : null),
      maxEllipse: r3(this.maxEllipse), outsideTicks: this.outside,
      pushReversals: this.reversals, bigReversals: this.bigReversals, maxRevStreak: this.maxRevStreak, velFlips: this.velFlips, maxVelStreak: this.maxVelStreak, pushTicks: this.pushTicks, maxPush: r3(this.maxPush), maxPinnedS: r3(this.maxPinnedS),
      firstExhaust: r3(this.firstExhaust),
      firstHit: r3(this.firstHit), exchanges: this.exchanges, leadChanges: this.leadChanges,
      side: this.side, moves: this.moves, mainMoves: this.mainMoves, mainVerbs: this.mainVerbs,
      dmgMain: r3(this.dmgMain), dmgAllies: r3(this.dmgAllies), dmgTaken: r3(this.dmgTaken),
      worst3sRaw: r3(this.worst3sRaw()), riddenMain: this.riddenMain, riddenAny: this.riddenAny,
      maxQuiet: r3(this.maxQuiet), netThrows: this.netThrows, netThrowsFoe: this.netThrowsFoe, netHits: this.netHits,
      mainTH: this.mainTH, foeStepTH: this.foeStepTH, mainTHevaded: this.mainTHevaded,
      foeFeints: this.foeFeints, foeHolds: this.foeHolds, foeParryMiss: this.foeParryMiss, mainParryMiss: this.mainParryMiss,
      kickOpenFoe: this.kickOpenFoe, kickWhiffFoe: this.kickWhiffFoe,
    };
  }
}

/**
 * THE KIT LADDER (round 4, S9). The starter kit (gladius, loincloth) at every rank
 * measured a game nobody plays from veteranus up. A deterministic purchase plan,
 * paid only from the purses the real settlement would have paid a man who won each
 * bout before this one at the first attempt (Inventory.settle: rank purse, one kill
 * per enemy, favour 0.5), bought in the order a player buys protection and never
 * before the rank named here:
 *   scutum from gregarius; galea, manica, ocreae from veteranus; lorica from champion.
 * Weapon stays the gladius; attributes stay at their start (no training modelled).
 */
export const KIT_PLAN = [
  { kind: "shield", id: "scutum", slot: "shield", from: "gregarius" },
  { kind: "armour", id: "galea", slot: "helmet", from: "veteranus" },
  { kind: "armour", id: "manica", slot: "arm", from: "veteranus" },
  { kind: "armour", id: "ocreae", slot: "legs", from: "veteranus" },
  { kind: "armour", id: "lorica", slot: "torso", from: "champion" },
];
const RANK_ORDER = ["tiro", "gregarius", "veteranus", "primus", "champion", "legend"];
const _kitCache = new WeakMap();
/** { boutId: { gold, owned[] } } along the ladder in its own order. */
export function kitLadder(M) {
  if (_kitCache.has(M)) return _kitCache.get(M);
  const { Inventory, LADDER } = M;
  const purse = new Inventory();
  const out = {};
  let k = 0; const owned = [];
  // the ladder in rank order (stable): k1, a gregarius melee listed after c3, is met with a gregarius's kit
  const byRank = LADDER.map((d, i) => [d, i]).sort((x, y) => RANK_ORDER.indexOf(x[0].rank) - RANK_ORDER.indexOf(y[0].rank) || x[1] - y[1]).map((x) => x[0]);
  for (const d of byRank) {
    const r = RANK_ORDER.indexOf(d.rank);
    while (k < KIT_PLAN.length && RANK_ORDER.indexOf(KIT_PLAN[k].from) <= r && purse.gold >= purse.priceOf(KIT_PLAN[k].kind, KIT_PLAN[k].id)) {
      purse.gold -= purse.priceOf(KIT_PLAN[k].kind, KIT_PLAN[k].id); owned.push(KIT_PLAN[k]); k++;
    }
    out[d.id] = { gold: purse.gold, owned: owned.map((x) => x.id) };
    const kills = Math.max(1, (d.opponents || []).length + (d.champion ? 1 : 0) + (d.beasts || []).length);
    purse.settle({ won: true, kills, crowdFavour: 0.5, matchId: d.id });
  }
  _kitCache.set(M, out);
  return out;
}
/** A fresh save wearing the kit ladder's kit for this bout (no fatigue, no training). */
export function kitInventory(M, bout) {
  const inv = new M.Inventory();
  const kit = kitLadder(M)[bout];
  if (!kit) return inv;
  inv.gold = 1e6;
  for (const id of kit.owned) {
    const p = KIT_PLAN.find((x) => x.id === id);
    inv.buy(p.kind, p.id); inv.equip(p.slot, p.id);
  }
  inv.gold = kit.gold;
  return inv;
}

/** A persona (any object with observe/decide) plays a ladder bout. opts.kit: "starter" (default) | "ladder".
 *  (ship pass, S3a) opts.difficulty "easy" | "normal" and opts.mercy 0-3 go to the Match as boot.js passes them. */
const DODGE_BUF = 0.8;   // (finish lane) boot.js DODGE_BUF
export function runPersonaBout(M, persona, bout, seed, opts = {}) {
  const { Match, STATE, Inventory, LADDER } = M;
  const def = LADDER.find((d) => d.id === bout);
  if (!def) throw new Error(`no ladder bout "${bout}"`);
  const inv = opts.kit === "ladder" ? kitInventory(M, bout) : new Inventory();
  let meter = null, ended = null;
  let evQ = [];
  let swingsP = 0, hitsP = 0, hitsA = 0;
  const m = new Match({
    def, inventory: inv, seed,
    ...(opts.difficulty ? { difficulty: opts.difficulty } : {}), ...(opts.mercy ? { mercy: opts.mercy } : {}),
    hooks: {
      onEvent: (e) => {
        evQ.push(e);
        if (opts.onEvent) opts.onEvent(e, m);   // (finish-3: read-only tap for diagnosis tools)
        if (m.state !== STATE.FIGHT) return;
        if (meter) meter.event(e);
        if (e.type === "death") ended = ended || "kill";
        if (e.type === "swing" && e.id === "player") swingsP++;
        if (e.type === "hit") { if (e.attacker === "player") hitsP++; else if (e.target === "player") hitsA++; }
      },
      // The referee's clock decides the bout whenever it rings, even after somebody
      // died earlier (catervarii: a death then the clock was labelled "kill" and the
      // kiter's clock wins were invisible to the referee counter; checker 2026-12-01).
      onCue: (n) => { if (n === "summa_rudis" && m.state === STATE.FIGHT) ended = "referee"; },
    },
  });
  m.start();
  const input = M.makeInput();
  const pad = makePad(input);
  const buf = { attack: null, dodge: 0 };
  let camYaw = 0, fightTicks = 0, fightStartT = null, fightS = null;
  let decideEv = [];
  for (let guard = 0; guard < 60 * (HARNESS_CAP_S + 30); guard++) {
    const p = m.player;
    const C = m.combat;
    const inFight = m.state === STATE.FIGHT;
    const foes = p ? C.hostilesTo(p.team) : [];
    if (inFight) {
      if (!meter) meter = new Meter(C, M, "player");
      if (fightStartT === null) fightStartT = m.time;
      const now = C.time * 1000;
      pad.flush(now);
      // `ground`: blades lying on the sand (what the screen shows). Read only by the
      // sim_card "bladestand" player; added 2026-11-30 (lane B), changes nothing else.
      const obs = { now, self: p, foes, windupOf: (f) => C._windup(f), lookYaw: camYaw + Math.PI, invertStrafe: input.invertStrafe, arena: { a: C.arena.playable.a, b: C.arena.playable.b }, events: evQ, ground: C.groundItems || [] };
      persona.observe(obs);
      decideEv.push(...evQ);
      evQ = [];
      if (fightTicks % DECIDE_EVERY === 0) {
        const dobs = { ...obs, events: decideEv };
        if (p.alive && foes.length) persona.decide(dobs, pad); else pad.releaseAll();
        decideEv = [];
      }
      fightTicks++;
    } else evQ = [];
    let targetAngle = null;
    if (p && p.alive && foes.length) { const f = nearest(p, foes); targetAngle = Math.atan2(f.x - p.x, f.z - p.z); }
    const cmd = input.command({ cameraYaw: camYaw + Math.PI, targetAngle });
    const nowS = m.time;
    if (p && p.alive) {
      // The 0.35 s attack buffer (boot.js stepSim). It carries the attack's own
      // fields: the line, a K heavy, and (duel rules) an E kick — a kick is a
      // blow like any other and is buffered the same way. `attackHeld` is the
      // live button state and is never buffered (the sim reads it each tick).
      // (finish lane, 2026-12-07: boot.js's buffer as it now is - a roll press is held DODGE_BUF s and, while it
      // waits with the breath to pay for it, a blow pressed after it waits too; see boot.js stepSim)
      const stepCost = stepPrice(M, p, C.time);
      if (buf.dodge && (nowS - buf.dodge >= DODGE_BUF || p.stamina < stepCost)) buf.dodge = 0;
      const rollWaits = !!buf.dodge && !cmd.dodge;
      if (cmd.attack || cmd.kick) { buf.attack = { t: nowS, dir: cmd.attackDir, heavy: cmd.heavy, kick: cmd.kick }; if (rollWaits) { cmd.attack = false; cmd.kick = false; } }
      else if (buf.attack && nowS - buf.attack.t < 0.35 && p.canAttack() && !(rollWaits && buf.dodge < buf.attack.t)) { cmd.attack = !buf.attack.kick; cmd.attackDir = buf.attack.dir; cmd.heavy = buf.attack.heavy; cmd.kick = buf.attack.kick; }
      else if (buf.attack && nowS - buf.attack.t >= 0.35 && !(rollWaits && buf.dodge < buf.attack.t)) buf.attack = null;
      if (cmd.dodge) buf.dodge = nowS;
      else if (buf.dodge && p.canAct()) { cmd.dodge = true; if (buf.attack && buf.attack.t > buf.dodge) buf.attack.t = nowS; }
    }
    const prevPhase = p ? p.phase : null;
    const prevState = m.state;
    m.update(DT, cmd);
    if (p) {
      if (buf.attack && p.phase === "windup" && prevPhase !== "windup") buf.attack = null;
      if (buf.dodge && p.phase === "dodge" && prevPhase !== "dodge") buf.dodge = 0;
    }
    input.consume();
    if (p) {
      const fl = C.hostilesTo(p.team);
      if (fl.length) { const f = nearest(p, fl); camYaw = M.dampAngle(camYaw, Math.atan2(p.x - f.x, p.z - f.z), 3.0, DT); }
    }
    if (prevState === STATE.FIGHT) {
      meter.tick();
      if (m.state !== STATE.FIGHT) { fightS = m.time - fightStartT; break; }
      if (C.time > HARNESS_CAP_S) { fightS = m.time - fightStartT; break; }
    }
    if (m.state === STATE.DONE) break;
  }
  if (meter) meter.C._probe = null;
  const won = m.verdict ? !!m.verdict.playerWon : false;
  return { bout, seed, won, end: ended || "cap", resolved: !!m.verdict, waves: m.wave || 0, fightS: fightS === null ? null : Math.round(fightS * 1000) / 1000, swingsP, hitsP, hitsA, ...(meter ? meter.out() : {}) };
}

/** Build a man from the armatura table (as probe_duel runAiBout does) or a named champion. */
export function makeMan(M, who, opts) {
  const { Fighter, ARMATURAE, CHAMPIONS } = M;
  const d = ARMATURAE[who];
  if (!d) throw new Error(`no armatura "${who}"`);
  const f = new Fighter({ name: d.name, weapon: d.weapon, shield: d.shield, armour: d.armour, hp: d.hp, bulk: d.bulk || 0, ...opts });
  f.armaturaId = who;
  return { f, style: d.style };
}

/** The ladder's Brain on both sides (probe_duel runAiBout, plus the Meter). */
export function runAiBout(M, a, b, seed, skill = "veteranus", skillB = null) {
  const { Combat, Brain } = M;
  const C = new Combat({ seed });
  const A = makeMan(M, a, { id: "player", team: 0, x: -14, z: 0, facing: Math.PI / 2 });
  const B = makeMan(M, b, { id: "foe", team: 1, x: 13, z: 0, facing: -Math.PI / 2 });
  C.add(A.f); C.add(B.f);
  const bA = new Brain(A.f, { skill, style: A.style, seed: seed * 7 + 1, combat: C });
  const bB = new Brain(B.f, { skill: skillB || skill, style: B.style, seed: seed * 13 + 2, combat: C });
  const meter = new Meter(C, M, "player");
  C.onEvent = (e) => meter.event(e);
  const refS = M.REFEREE_S || REFEREE_S;   // match.js's engagement limit when it exports one
  let t = 0;
  while (A.f.alive && B.f.alive && t < refS) {
    C.command(A.f, bA.update(DT));
    C.command(B.f, bB.update(DT));
    C.update(DT);
    t += DT;
    meter.tick();
  }
  C._probe = null;
  const end = A.f.alive && B.f.alive ? "referee" : "kill";
  return { a, b, seed, aWon: A.f.alive && !B.f.alive, bWon: B.f.alive && !A.f.alive, end, fightS: Math.round(t * 1000) / 1000, ...meter.out() };
}

/** Beast bout with a Brain-driven kitted man (tools/rig/w04b_beasts.mjs). */
export function runBeastBout(M, bout, seed) {
  const { Match, STATE, Inventory, LADDER, Brain } = M;
  const def = LADDER.find((d) => d.id === bout);
  const inv = new Inventory();
  inv.gold = 5000;
  for (const a of ["galea", "manica", "ocreae"]) inv.buy("armour", a);
  inv.buy("shield", "scutum");
  inv.equip("helmet", "galea"); inv.equip("arm", "manica"); inv.equip("legs", "ocreae"); inv.equip("shield", "scutum");
  const m = new Match({ def, inventory: inv, seed });
  m.start();
  let pBrain = null, t = 0;
  while (t < 300 && m.state !== STATE.DONE) {
    let cmd = {};
    if (m.state === STATE.FIGHT) {
      if (!pBrain) pBrain = new Brain(m.player, { skill: "veteranus", style: "pressure", seed: seed * 31, combat: m.combat });
      cmd = pBrain.update(DT);
    }
    m.update(DT, cmd);
    t += DT;
  }
  return { bout, seed, won: !!(m.verdict && m.verdict.playerWon) };
}

/**
 * Seconds until a man who attacks whenever the sim lets him falls below the
 * exhaustion line. `land`: a hostile man walks into him the whole time, guard
 * down, so every blow has a body to land on; otherwise he swings at the air.
 */
export function runExhaust(M, weapon, land, seconds = 40) {
  const { Combat, Fighter, FEEL, WEAPONS } = M;
  const c = new Combat({ seed: 6 });
  const m = c.add(new Fighter({ id: "m", team: 0, weapon, x: 0, z: 0, facing: 0, hp: 300 }));
  const t = land ? c.add(new Fighter({ id: "t", team: 1, weapon: "gladius", x: 0, z: 1.3, facing: Math.PI, hp: 100000 })) : null;
  let at = null, hits = 0, swings = 0;
  c.onEvent = (e) => { if (e.type === "hit" && e.attacker === "m") hits++; if (e.type === "swing" && e.id === "m") swings++; };
  for (let i = 0; i < 60 * seconds; i++) {
    c.command(m, { attack: m.canAttack(), attackDir: WEAPONS[weapon].dirs[0], face: t ? Math.atan2(t.x - m.x, t.z - m.z) : 0 });
    if (t) { const dx = m.x - t.x, dz = m.z - t.z, d = Math.hypot(dx, dz) || 1; c.command(t, { moveX: dx / d, moveZ: dz / d, face: Math.atan2(dx, dz) }); t.hp = t.maxHp; }
    c.update(DT);
    if (at === null && m.stamina < FEEL.exhaustedThreshold) at = c.time;
    if (at !== null && i > 60 * (at + 1)) break;
  }
  return { weapon, land, at: at === null ? null : Math.round(at * 100) / 100, hits, swings };
}
