// Colosseum - THE MOMENTS (v72, 2026-12-08). Presentation only.
//
// Owner, 2026-12-08: "it would be cool if the game added a CLOSE CALL moment on a dodge, or riposte, or etc.
// and the crowd can respond - or if the fight is boring maybe the crowd can boo?"
//
// What this does, from the sim's own events (SIM_EVENT_CONTRACT.md, v72):
//   CLOSE CALL     the player's roll clears a blow late ('dodged' since <= DRAMA.close.since s from the roll's
//                  start to the blade's contact), or a blow thrown at him misses by a hair while he rolls or
//                  steps ('near_miss' gap <= DRAMA.close.gap m): a brief slow-down of the whole world, the tag
//                  by the player, a subtle push of the lens, the crowd's gasp. At most one per DRAMA.cooldown s
//                  of fight, and a slow-down never starts while one runs (or the kill's slow-motion).
//   NEAR MISS      the same for the enemy slipping the player's blow: a smaller tag over him, a smaller "ooh",
//                  no slow-down.
//   PERFECT PARRY  a parry whose guard went up on the blade's tick or the one before ('parry' held <=
//                  MOOD.perfectHeld): its own tag, a slightly longer stop, a roar scaled to the blow parried.
//   RIPOSTE        the player's riposte lands: its tag, a slightly longer stop, a roar.
//   kicks that open a guard, guard breaks: the crowd reacts.
//   THE CROWD'S MOOD (sim/crowd_mood.js): murmur, boos (the stands sit and rock), the boos cut the instant
//                  someone attacks, a swell and a chant (the bowl stamps) when the fight is great.
//
// THE SLOW-DOWN DOES NOT TOUCH THE SIM. It scales the REAL time fed to boot.js's fixed-step accumulator
// (`scale(now)`): fewer fixed 1/60 s sim steps run per real second, so the sim, the AI, the input buffer
// (which counts in sim time) and the view move together and every tick is the tick it would have been.
// Who wins cannot change, and the setting (Settings "Dramatic moments") cannot change it either. (The kill's
// slow-motion, combat.slowMo, scales dt inside the combat only - the AI brains and the input buffer keep
// full-rate clocks - which is harmless at a death but would hand the AI a 2.5x reaction edge and expire a
// buffered press 2.5x sooner if it were used mid-fight; that is why this does not use it.)
// The "stop" on a perfect parry / riposte is the same mechanism at near-zero speed for a few frames: the
// sim's own per-fighter hit-stop (DUEL.hitStop) is unchanged, the whole picture holds a beat longer.

import { MOOD } from "../sim/crowd_mood.js";

export const DRAMA = {
  // the player's CLOSE CALL (measured, tools/rig/v72_moments.mjs: of the player's evasions on t2 t4 g1 v1 m1,
  // since p25 0.10 / p50 0.15 s; near misses on him gap p25 0.055 m): the tightest quarter to third
  close: { since: 0.12, lead: 0.12, gap: 0.10 },
  // the enemy's NEAR MISS of the player's blow
  foe: { since: 0.13, lead: 0.13, gap: 0.08 },
  // the slow-down, in REAL seconds: ease in, hold, ease out (total ~0.36 s at ~0.4x)
  slow: { scale: 0.4, inS: 0.05, holdS: 0.20, outS: 0.08 },
  slowAgain: { scale: 0.5, inS: 0.04, holdS: 0.10, outS: 0.06 },
  // the beat's stop (real seconds at `scale`) after the sim's own hit-stop
  freeze: { scale: 0.06, perfect: 0.075, riposte: 0.06 },
  // (v72 fixer) s of fight between two CLOSE CALLs. 6 s let a player who rolled late on purpose have one every
  // 6-9 s (critic d_g1_a: 5 in 40 s); 12 s, and a CLOSE CALL within `streak` s of the last one must be tighter
  // (`again`) and its slow-down is shorter (`slowAgain`), so it stays a moment, not a mode
  cooldown: 12.0,
  streak: 30.0,
  again: { since: 0.08, lead: 0.08, gap: 0.06 },
  foeCooldown: 4.0,    // ... between two NEAR MISS tags
  // lens push [fraction of the camera distance, seconds]
  push: { close: [0.07, 0.55], perfect: [0.045, 0.35], riposte: [0.04, 0.3] },
  booEvery: 2.1,       // s between the boo calls while the stands boo
  chantS: 2.3,         // s the bowl stamps for a chant
};

const MOVE_W = { light: 0.3, light3: 0.55, thrust: 0.4, riposte: 0.6, heavy: 1.0, kick: 0.25, jump: 1.0 };

export class Drama {
  /**
   * @param {object} deps { hud, audio, crowd, cam (CombatCamera), now () => ms }
   */
  constructor({ hud, audio, crowd, cam, now = () => performance.now() }) {
    this.hud = hud; this.audio = audio; this.crowd = crowd; this.cam = cam; this.now = now;
    this.enabled = true;
    this.reducedMotion = false;
    this.log = [];            // rig: every moment { kind, sim, real0, real1, sim1 }
    this.stretch = 0;         // real seconds the slow-downs have added, ever (boot.js frame(); the input buffer reads it)
    this.reset();
  }

  /** A fresh bout. `enabled` = Settings "Dramatic moments"; reduced motion skips the lens push. */
  reset({ enabled = this.enabled, reducedMotion = false } = {}) {
    this.enabled = enabled;
    this.reducedMotion = reducedMotion;
    this._slow = null; this._freeze = null;
    this._lastClose = -99; this._lastFoe = -99;
    this._booNext = 0; this._booing = false; this._chantUntil = 0;
    if (this.crowd && this.crowd.setMood) this.crowd.setMood({ jeer: 0, chant: 0 });
    if (this.crowd) this.crowd.rest = undefined;
  }

  /** The time scale for the real time fed to the sim accumulator at `nowMs` (1 = normal). */
  scale(nowMs, match = null) {
    let s = 1;
    if (match && match.combat && match.combat.slowMo > 0) { this._end(nowMs, match); return 1; }   // the kill owns the clock
    const S = this._slow;
    if (S) {
      const u = (nowMs - S.real0) / 1000, D = S.D || DRAMA.slow;
      if (u < D.inS) s = 1 + (D.scale - 1) * (u / D.inS);
      else if (u < D.inS + D.holdS) s = D.scale;
      else if (u < D.inS + D.holdS + D.outS) s = D.scale + (1 - D.scale) * ((u - D.inS - D.holdS) / D.outS);
      else { this._done(S, nowMs, match); this._slow = null; }
    }
    const F = this._freeze;
    if (F) {
      if ((nowMs - F.real0) / 1000 < F.dur) s = Math.min(s, DRAMA.freeze.scale);
      else { this._done(F, nowMs, match); this._freeze = null; }
    }
    return s;
  }

  _done(M, nowMs, match) { M.entry.real1 = +nowMs.toFixed(1); M.entry.sim1 = match ? +match.combat.time.toFixed(4) : null; }
  _end(nowMs, match) {
    if (this._slow) { this._done(this._slow, nowMs, match); this._slow = null; }
    if (this._freeze) { this._done(this._freeze, nowMs, match); this._freeze = null; }
  }
  get active() { return !!(this._slow || this._freeze); }

  _entry(kind, match, extra = {}) {
    const e = { kind, sim: match ? +match.combat.time.toFixed(4) : null, real0: +this.now().toFixed(1), real1: null, sim1: null, ...extra };
    this.log.push(e); if (this.log.length > 64) this.log.shift();
    return e;
  }

  _tag(kind, f, { y = 1.1, side = 0 } = {}) {
    if (!this.hud || !f || !this.hud.damage) return;
    const W = this.hud._w || (typeof innerWidth === "number" ? innerWidth : 1280);
    // beside the man, never over the space between him and his foe (where the ground fan and the blade are)
    const pos = { x: f.x, y, z: f.z };
    this.hud.damage(pos, 0, { kind, ox: side * Math.min(220, W * 0.17), oy: 0 });
  }

  _push(k) { if (!this.reducedMotion && this.cam && this.cam.pushIn) this.cam.pushIn(DRAMA.push[k][0], DRAMA.push[k][1]); }

  _canSlow(match) {
    return this.enabled && match && match.state === "fight" && match.player && match.player.alive && !this._slow && !this._freeze &&
      !(match.combat.slowMo > 0);
  }

  /** Every sim event of the bout (boot.js onEvent). */
  onEvent(e, match) {
    if (!match || !match.combat || !match.player) return;
    const P = match.player, C = match.combat, T = C.time;
    const hostile = (id) => { const f = C.get(id); return f && f.team !== P.team ? f : null; };
    switch (e.type) {
      case "dodged": case "near_miss": {
        if (e.target === P.id && hostile(e.attacker)) {
          // a roll begun at most `since` / `lead` s before the blade arrived (it cleared it, or carried him just
          // out of its reach), or a step that left the blade a hand's breadth short
          // (a roll through a BEAST's lunge counts the same: v72 fixer, combat.js now gives its `since` too)
          const again = T - this._lastClose < DRAMA.streak;
          const K = again ? DRAMA.again : DRAMA.close;
          const close = e.type === "dodged" ? (e.since !== undefined && e.since !== null && e.since <= K.since)
            : e.how === "range" && (e.rolled ? (e.lead !== undefined && e.lead !== null && e.lead <= K.lead)
              : (e.gap <= K.gap && Math.hypot(P.vx || 0, P.vz || 0) > 0.8));
          if (!close || T - this._lastClose < DRAMA.cooldown) break;
          this._lastClose = T;
          const W = MOVE_W[e.move] ?? 0.5;
          // the crowd gasps whether or not the moment is shown
          if (this.audio) { this.audio.crowdCall("ooh", { gain: 0.75 + 0.25 * W }); }
          if (this.crowd) this.crowd.react(0.3 + 0.2 * W);
          if (!this.enabled) { this._entry("closecall_off", match, { ev: e.type, since: e.since ?? null, gap: e.gap ?? null }); break; }
          const entry = this._entry("closecall", match, { ev: e.type, since: e.since ?? null, gap: e.gap ?? null, move: e.move, beast: !!e.beast, again, slowed: false });
          this._tag("closecall", P, { y: 1.05, side: -1 });
          this._push("close");
          if (this._canSlow(match)) { this._slow = { real0: this.now(), entry, D: again ? DRAMA.slowAgain : DRAMA.slow }; entry.slowed = true; }
        } else if (e.attacker === P.id && hostile(e.target)) {
          const close = e.type === "dodged" ? (e.since !== undefined && e.since <= DRAMA.foe.since)
            : (e.how === "range" && e.rolled && e.lead !== undefined && e.lead !== null && e.lead <= DRAMA.foe.lead);
          if (!close || T - this._lastFoe < DRAMA.foeCooldown) break;
          this._lastFoe = T;
          if (this.audio) this.audio.crowdCall("ooh", { gain: 0.4 });
          if (this.crowd) this.crowd.react(0.15);
          this._entry(this.enabled ? "nearmiss" : "nearmiss_off", match, { ev: e.type, since: e.since ?? null, gap: e.gap ?? null });
          if (this.enabled) this._tag("nearmiss", hostile(e.target), { y: 1.85, side: 0 });
        }
        break;
      }
      case "parry": {
        if (e.target !== P.id) break;
        const perfect = e.held !== undefined && e.held <= MOOD.perfectHeld + 1e-9;
        const W = MOVE_W[e.move] ?? 0.5;
        if (!perfect) { if (this.audio) this.audio.crowdCall("cheer", { gain: 0.3 + 0.25 * W }); break; }
        // a roar scaled to how good it was: a perfect parry of a heavy is the loudest thing the stands do here
        if (this.audio) this.audio.crowdCall("cheer", { gain: 0.6 + 0.4 * W });
        if (this.crowd) this.crowd.react(0.4 + 0.3 * W);
        if (!this.enabled) { this._entry("perfect_off", match, { held: e.held, move: e.move }); break; }
        const entry = this._entry("perfect", match, { held: e.held, move: e.move, frozen: false });
        // (it replaces the plain PARRY tag: boot.js asks moment() first)
        this._tag("perfect", P, { y: 1.55, side: -1 });
        this._push("perfect");
        if (this._canSlow(match)) { this._freeze = { real0: this.now(), dur: DRAMA.freeze.perfect, entry }; entry.frozen = true; }
        break;
      }
      case "hit": {
        if (e.attacker !== P.id || e.move !== "riposte" || !hostile(e.target)) break;
        if (this.audio) this.audio.crowdCall("cheer", { gain: 0.85 });
        if (this.crowd) this.crowd.react(0.6);
        if (!this.enabled) { this._entry("riposte_off", match); break; }
        // (v72 fixer) a KILLING riposte gets no tag: the VICTORIA banner is the word for it (the tag sat right
        // under it, critic d_t4_a). Otherwise the PARRY tag it follows is
        // retired (hud.damage) instead of fading under it.
        const kill = e.hp !== undefined && e.hp <= 0;
        const entry = this._entry("riposte", match, { damage: e.damage, kill, frozen: false });
        const t = hostile(e.target);
        if (!kill) this._tag("riposte", t, { y: 1.85, side: 0 });
        this._push("riposte");
        if (this._canSlow(match)) { this._freeze = { real0: this.now(), dur: DRAMA.freeze.riposte, entry }; entry.frozen = true; }
        break;
      }
      case "kicked": {
        // a guard kicked open, a man knocked reeling: the stands laugh and cheer, or wince for the player
        if (!e.guarded) break;
        if (e.attacker === P.id && this.audio) this.audio.crowdCall("cheer", { gain: 0.5 });
        else if (e.target === P.id && this.audio) this.audio.crowdCall("ooh", { gain: 0.55 });
        if (this.crowd) this.crowd.react(0.3);
        break;
      }
      case "guard_break": case "shield_break": {
        if (e.id === P.id) { if (this.audio) this.audio.crowdCall("ooh", { gain: 0.8 }); }
        else if (hostile(e.id) && this.audio) this.audio.crowdCall("cheer", { gain: 0.85 });
        if (this.crowd) this.crowd.react(0.5);
        break;
      }
      default: break;
    }
  }

  /** Is this player parry a PERFECT one (boot.js skips its plain PARRY tag then)? */
  perfectParry(e) { return this.enabled && e && e.type === "parry" && e.held !== undefined && e.held <= MOOD.perfectHeld + 1e-9; }

  /**
   * THE STANDS (every sim step, after match.update): voice the mood's cues and keep the stands' bodies with
   * it. `realDt` is real seconds.
   */
  tickMood(match, realDt) {
    const M = match && match.mood;
    if (!M) return;
    const A = this.audio, C = this.crowd;
    for (const c of M.drain()) {
      if (c.kind === "murmur") { if (A) A.crowdCall("murmur", { dur: 2.2, gain: 0.8 }); if (C && C.setMood) C.setMood({ jeer: 0.35, chant: 0 }); this._entry("murmur", match, { quiet: c.quiet }); }
      else if (c.kind === "boo") { this._booing = true; this._booNext = 0; if (C && C.setMood) C.setMood({ jeer: 1, chant: 0 }); this._entry("boo", match, { why: c.why, quiet: c.quiet, run: c.run }); }
      else if (c.kind === "boo_end") {
        // THE INSTANT SOMEONE ATTACKS: the boos are cut and the stands come back
        this._booing = false;
        if (A) { A.crowdCallStop("boo"); A.crowdCallStop("murmur"); if (c.was === "booing") A.crowdSurge(0.3, 0.12); }
        if (C && C.setMood) C.setMood({ jeer: 0, chant: 0 });
        this._entry("boo_end", match, { was: c.was });
      }
      else if (c.kind === "swell") { if (A) A.crowdCall("cheer", { gain: 0.45 }); if (C) C.react(0.35); this._entry("swell", match, { stage: c.stage }); }
      else if (c.kind === "chant") { if (A) A.crowdCall("chant", { gain: 0.9 }); if (C && C.setMood) C.setMood({ jeer: 0, chant: 1 }); this._chantUntil = M.t + DRAMA.chantS; this._entry("chant", match); }
    }
    if (this._booing) {
      this._booNext -= realDt;
      if (this._booNext <= 0) { if (A) A.crowdCall("boo", { dur: 2.4, gain: M.booWhy === "run" ? 0.85 : 1 }); this._booNext = DRAMA.booEvery; }
    }
    if (this._chantUntil && M.t >= this._chantUntil) { this._chantUntil = 0; if (C && C.setMood && !this._booing) C.setMood({ jeer: 0, chant: 0 }); }
    // the stands' resting arousal follows the mood: a dull fight settles lower, a great one stays up
    if (C) C.rest = Math.max(0.06, Math.min(0.42, 0.22 + (M.mood - 0.5) * 0.5));
  }

  /** The bout is over: nothing may keep booing through the verdict. */
  endBout() {
    this._end(this.now(), null);
    if (this._booing && this.audio) { this.audio.crowdCallStop("boo"); this.audio.crowdCallStop("murmur"); }
    this._booing = false; this._chantUntil = 0;
    if (this.crowd && this.crowd.setMood) this.crowd.setMood({ jeer: 0, chant: 0 });
    if (this.crowd) this.crowd.rest = undefined;
  }
}
