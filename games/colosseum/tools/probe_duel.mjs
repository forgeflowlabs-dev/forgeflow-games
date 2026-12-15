// Headless persona duel probe — COMBAT_DIRECTION.md sections 8.1-8.3, work item W01.
//
// Scripted players ("personas", tools/rig/personas.mjs) fight real ladder bouts
// in the real sim. Nothing is stubbed or special-cased:
//   - the bout is a real sim/match.js Match built from the ladder entry, with a
//     fresh save's Inventory (gladius, no shield, no armour — the starter kit);
//   - the persona presses KEYS; the command struct the sim receives is built
//     by the game's own runtime/core/input.js Input.command(), then passed
//     through a line-for-line port of boot.js stepSim's 0.35 s input buffer;
//   - the camera yaw that Input rotates the keys through is the CombatCamera
//     yaw (view/bout.js) damped exactly as the game damps it;
//   - the opponent is the ladder's own Brain.
// It records the section 8.2 metrics per bout. It asserts nothing yet: W14
// turns the section 8.3 targets into assertions. Same seed -> same bytes.
//
// usage
//   node tools/probe_duel.mjs --baseline [--seeds=40]
//        six personas x t1 t2 g1 v1 p4 c1 l2, prints the tables and writes
//        tools/rig/runs/duel_baseline.json
//   node tools/probe_duel.mjs --persona=audit --bout=t2 --seed=3 [--timeline] [--json]
//        one fight; --timeline dumps a readable event timeline
//   node tools/probe_duel.mjs --persona=duelist --bout=g1 --seeds=40
//        one persona on one bout over seeds 1..N, with the tables
//   node tools/probe_duel.mjs --determinism
//        runs a sample of fights twice and compares the records byte for byte
//   node tools/probe_duel.mjs --ai [--seeds=40] [--skill=veteranus] [--pairs=murmillo:thraex,...]
//        W04: the ladder's own Brain on BOTH sides (no persona, no keyboard),
//        kitted from the armatura table, same recorder. Spacing is judged here.
//   --personas=old   play the personas as written before W04 (default: upgraded to the W04 ranges)
//   options: --out=<file> writes the JSON there (single fight / one cell / --ai)
//            --tag=<name> with --baseline writes tools/rig/runs/duel_<name>.json
//            instead of duel_baseline.json, and --out=<file> writes anywhere
//            (the W01 record is not overwritten by a tagged or redirected run)

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import { Match, STATE } from "../runtime/sim/match.js";
import { Inventory } from "../runtime/sim/inventory.js";
import { LADDER } from "../runtime/data/roster.js";
import { Combat, Fighter, FEEL } from "../runtime/sim/combat.js";
import { Brain } from "../runtime/sim/ai.js";
import { ARMATURAE, MOVE_CLASSES, MEASURE } from "../runtime/data/weapons.js";
import { dampAngle } from "../runtime/core/util.js";
import { makePersona, PERSONA_NAMES, PERSONA_W04 } from "./rig/personas.mjs";

// The personas carry their own copy of the W04 ranges (that file cannot import
// the game: it is injected into the page as plain script). A stale copy would
// silently measure a different game, so refuse to run on one.
{
  const want = {
    lightRange: MOVE_CLASSES.light.range, lightLunge: MOVE_CLASSES.light.lunge,
    thrustRange: MOVE_CLASSES.thrust.range, thrustLunge: MOVE_CLASSES.thrust.lunge,
    lungeStop: MEASURE.lungeStop, restMargin: MEASURE.aiRestMargin,
  };
  for (const [k, v] of Object.entries(want)) {
    if (Math.abs(PERSONA_W04[k] - v) > 1e-9) throw new Error(`tools/rig/personas.mjs PERSONA_W04.${k} = ${PERSONA_W04[k]} but the game says ${v}: update the personas`);
  }
}

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const DT = 1 / 60;                       // boot.js FIXED_DT
const DECIDE_EVERY = 3;                  // 50 ms at 60 Hz: tools/rig/bot.js's setInterval
const TAP_MS = 70;                       // bot.js tap(): keyup 70 ms after keydown
const HARNESS_CAP_S = 260;               // fight seconds; the referee calls a duel at 150
const BASELINE_BOUTS = ["t1", "t2", "g1", "v1", "p4", "c1", "l2"];

// WHICH PERSONAS PLAY (W04 finishing pass). The game's ranges changed in W04:
// a light now connects from its strike range plus a 0.55 m step, the dodge is
// a short quick-step, and opponents hold a measure. `w04` (the default) is
// the personas upgraded to those rules; `--personas=old` plays them exactly
// as they were written against the old ranges (attack inside reach + 0.15 m,
// measure = his reach + 0.45 m), so the effect of the upgrade itself can be
// read off two tables. See tools/rig/personas.mjs for the list of changes.
const _cliArg = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : null; };
export const PERSONA_RULES = _cliArg("personas") === "old" ? "pre_w04" : "w04";

// --- the game's real Input, headless ----------------------------------------------
// input.js only touches `window` to register listeners in its constructor and
// never reads it in command(); a stub that swallows the registration is enough.
const { Input } = await (async () => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const prev = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280 };
  const mod = await import("../runtime/core/input.js");
  if (!had) delete globalThis.window; else globalThis.window = prev;
  return mod;
})();

function makeInput() {
  const had = Object.prototype.hasOwnProperty.call(globalThis, "window");
  const prev = globalThis.window;
  globalThis.window = { addEventListener() {}, removeEventListener() {}, innerWidth: 1280 };
  try { return new Input(); } finally { if (!had) delete globalThis.window; else globalThis.window = prev; }
}

/** The keyboard: key events into Input's own handlers, as the browser would. */
function makePad(input, log) {
  const held = new Set();
  const pending = [];                    // scheduled keyups for taps
  const down = (code) => input._onKeyDown({ code, preventDefault() {} });
  const up = (code) => input._onKeyUp({ code });
  const pad = {
    now: 0,
    hold(code, on) {
      if (on && !held.has(code)) { held.add(code); down(code); if (log) log.push({ t: pad.now, k: `+${code}` }); }
      else if (!on && held.has(code)) { held.delete(code); up(code); if (log) log.push({ t: pad.now, k: `-${code}` }); }
    },
    tap(code) { down(code); pending.push({ at: pad.now + TAP_MS, code }); if (log) log.push({ t: pad.now, k: `tap ${code}` }); },
    flush(now) {
      pad.now = now;
      while (pending.length && pending[0].at <= now) up(pending.shift().code);
    },
    releaseAll() { for (const c of [...held]) pad.hold(c, false); },
  };
  return pad;
}

const nearest = (p, foes) => foes.reduce((a, b) => (Math.hypot(a.x - p.x, a.z - p.z) < Math.hypot(b.x - p.x, b.z - p.z) ? a : b));

// --- per-bout recorder (section 8.2) --------------------------------------------------
class Recorder {
  constructor(m) {
    this.m = m;
    this.swings = [];
    this.open = new Map();
    this.hits = [];
    this.events = [];
    this.openings = [];                  // guaranteed-punish openings
    this.firstHit = null;
    this.ended = null;                   // kill | referee | cap
    this.lead = 0; this.leadChanges = 0;
    this.idleDist = [];
    this.allDist = [];
    this.engaged = false;
    this.minDist = Infinity;
    this.hp = { P: [], A: [] };
    this.exhausted = { P: 0, A: 0 };
    this.wasExhausted = { P: false, A: false };
    this.firstExhaust = { P: null, A: null };   // fight clock (s) of the first drop below the exhaustion line
    this.ticks = 0;
  }
  side(id) { return id === "player" ? "P" : "A"; }
  _finalize(r, t) {
    const C = this.m.combat;
    const f = C.get(r.id);
    // A swing cut short by its owner's death did not whiff: it is unresolved,
    // and it offers the killer no opening.
    if (!r.outcome) r.outcome = f && !f.alive ? "unresolved" : r.reachedActive ? "whiffed" : "unresolved";
    r.end = t;
    this.open.delete(r.id);
    if (r.outcome === "whiffed" && f) {
      // A whiff is an OPENING only if the other man could act on it: he is
      // inside the distance at which a press of his would commit a lunge at
      // the whiffer (weapon reach x FEEL.lungeAcquireReach, the sim's own
      // commit range). A swing at the air from across the arena offers nothing.
      let near = null, bd = Infinity;
      for (const o of C.fighters) {
        if (!o.alive || o.team === f.team) continue;
        const d = Math.hypot(o.x - f.x, o.z - f.z);
        if (d < bd) { bd = d; near = o; }
      }
      if (near && bd <= near.weapon.reach * FEEL.lungeAcquireReach) {
        this.openings.push({ forSide: r.side === "P" ? "A" : "P", on: r.id, at: t, kind: "whiff" });
      }
    }
  }
  onEvent(e) {
    if (this.m.state !== STATE.FIGHT) return;
    this.events.push(e);
    const C = this.m.combat;
    const mark = (id, outcome) => { const r = this.open.get(id); if (r && !r.outcome) r.outcome = outcome; };
    switch (e.type) {
      case "swing": {
        const old = this.open.get(e.id);
        if (old) this._finalize(old, e.t);
        const f = C.get(e.id);
        const r = { id: e.id, side: this.side(e.id), seq: f ? f.swingSeq : 0, t: e.t, line: e.dir, outcome: null, reachedActive: false, guardBreak: false };
        // W04b: what the OTHER man was doing when this blow started (for
        // "who gets hit doing what"), how far away he was, and whether the
        // blow is a riposte (thrown with poise).
        if (f) {
          let o = null, od = Infinity;
          for (const x of C.fighters) { if (!x.alive || x.team === f.team) continue; const d = Math.hypot(x.x - f.x, x.z - f.z); if (d < od) { od = d; o = x; } }
          r.startD = o ? od : null;
          r.foeWas = !o ? "none" : o.blocking ? "guard" : (o.phase === "recover" && o.committed && o.committed()) ? "committed" : o.phase;
          r.riposte = (f._poiseT || 0) > 0;
          r.chain = e.chain || 1;
        }
        this.open.set(e.id, r); this.swings.push(r);
        break;
      }
      case "hit":
        mark(e.attacker, "landed");
        this.hits.push({ t: e.t, by: this.side(e.attacker), on: e.target, dmg: e.damage });
        if (!this.firstHit) this.firstHit = { t: e.t, by: this.side(e.attacker) };
        break;
      case "block": mark(e.attacker, "blocked"); break;
      case "parry":
        mark(e.attacker, "parried");
        this.openings.push({ forSide: this.side(e.target), on: e.attacker, at: e.t, kind: "parry" });
        break;
      case "dodged": mark(e.attacker, "evaded"); break;
      case "clash": mark(e.a, "clashed"); mark(e.b, "clashed"); break;
      case "cancel": mark(e.id, "cancelled"); break;
      case "interrupt": mark(e.target, "interrupted"); break;
      case "guard_break": {
        for (const r of this.open.values()) if (r.id !== e.id) r.guardBreak = true;
        this.openings.push({ forSide: this.side(e.id) === "P" ? "A" : "P", on: e.id, at: e.t, kind: "guard_break" });
        break;
      }
      case "shield_break": {
        // combat.js _applyHit: the shield stopped the blow and broke; no hit,
        // no block event follows. The resolving (ACTIVE) swing was blocked —
        // without this it was finalized as a whiff — and the staggered,
        // now-shieldless man is an opening like a broken guard.
        for (const r of this.open.values()) {
          const f = C.get(r.id);
          if (r.id !== e.id && !r.outcome && f && f.phase === "active") { r.outcome = "blocked"; r.shieldBreak = true; }
        }
        this.openings.push({ forSide: this.side(e.id) === "P" ? "A" : "P", on: e.id, at: e.t, kind: "shield_break" });
        break;
      }
      case "death": this.ended = this.ended || "kill"; break;
      default: break;
    }
  }
  onCue(n) { if (n === "summa_rudis" && this.m.state === STATE.FIGHT) this.ended = this.ended || "referee"; }
  /** After every fight tick. */
  tick() {
    const C = this.m.combat, t = C.time;
    this.ticks++;
    for (const r of [...this.open.values()]) {
      const f = C.get(r.id);
      if (f && f.phase === "active") r.reachedActive = true;
      if (!f || !f.alive || (f.phase !== "windup" && f.phase !== "active")) this._finalize(r, t);
    }
    const p = this.m.player;
    const foes = C.fighters.filter((f) => f.team !== p.team);
    const a = foes[0];
    this.hp.P.push(Math.max(0, p.hp) / p.maxHp);
    this.hp.A.push(a ? Math.max(0, a.hp) / a.maxHp : 0);
    const d = this.hp.P[this.hp.P.length - 1] - this.hp.A[this.hp.A.length - 1];
    const lead = d > 0.05 ? 1 : d < -0.05 ? -1 : 0;
    if (lead !== 0) { if (this.lead !== 0 && lead !== this.lead) this.leadChanges++; this.lead = lead; }
    for (const [k, f] of [["P", p], ["A", a]]) {
      if (!f) continue;
      const ex = f.stamina < FEEL.exhaustedThreshold;
      if (ex && !this.wasExhausted[k]) { this.exhausted[k]++; if (this.firstExhaust[k] === null) this.firstExhaust[k] = t; }
      this.wasExhausted[k] = ex;
    }
    if (a && p.alive && a.alive) {
      const dist = Math.hypot(a.x - p.x, a.z - p.z);
      this.minDist = Math.min(this.minDist, dist);
      // "Distance while neither attacks" is sampled once the two have first
      // come inside the 5.0 m engagement radius (spec 4.1). Before that the
      // samples are the 27 m walk across the sand from the two gates, which
      // says nothing about how a duel is spaced.
      if (dist < 5.0) this.engaged = true;
      const busy = (f) => f.phase === "windup" || f.phase === "active";
      if (this.engaged && !busy(p) && !busy(a)) this.idleDist.push(dist);
      if (this.engaged) this.allDist.push(dist);   // every engaged sample, attacking or not (the audit's "melee samples")
    }
  }
  finish(fightS, won, persona) {
    const t = this.m.combat.time;
    for (const r of [...this.open.values()]) this._finalize(r, t);
    const r3 = (x) => (x === null || x === undefined || !isFinite(x) ? null : Math.round(x * 1000) / 1000);
    const outcomes = (side) => {
      const o = { n: 0, landed: 0, blocked: 0, parried: 0, evaded: 0, whiffed: 0, clashed: 0, interrupted: 0, cancelled: 0, unresolved: 0, guardBreaks: 0, shieldBreaks: 0 };
      for (const s of this.swings) if (s.side === side) { o.n++; o[s.outcome]++; if (s.guardBreak) o.guardBreaks++; if (s.shieldBreak) o.shieldBreaks++; }
      return o;
    };
    // exchanges (spec 8.2): clusters of attacks, either side, separated by at
    // least 1.2 s WITHOUT one — the gap runs from the moment every attack so
    // far has left wind-up/strike (the same "attacking" the distance metric
    // uses) to the next attack's start. Feints (swings cancelled into guard)
    // are not attacks here, as in the attack shares.
    const atk = this.swings.filter((s) => s.outcome !== "cancelled").sort((x, y) => x.t - y.t);
    let exchanges = 0, busyUntil = -Infinity;
    for (const s of atk) {
      if (exchanges === 0 || s.t - busyUntil >= 1.2) exchanges++;
      busyUntil = Math.max(busyUntil, s.end);
    }
    // The earlier start-to-start reading (every swing, >= 1.2 s between
    // starts), kept for comparison with the first baseline.
    const ts = this.swings.map((s) => s.t).sort((x, y) => x - y);
    let exchangesStartToStart = 0;
    for (let i = 0; i < ts.length; i++) if (i === 0 || ts[i] - ts[i - 1] >= 1.2) exchangesStartToStart++;
    // worst 3 s health loss, as a fraction of max hp
    const W = Math.round(3 / DT);
    const worst = (arr) => {
      let w = 0;
      for (let i = 0; i < arr.length; i++) w = Math.max(w, arr[i] - arr[Math.min(arr.length - 1, i + W)]);
      return w;
    };
    // guaranteed punishes: an opening (the other man's whiff, a parry of his
    // swing, his guard broken) is TAKEN when the side it was offered to lands
    // a blow on him within 1.0 s.
    const punish = { P: { offered: 0, taken: 0 }, A: { offered: 0, taken: 0 } };
    for (const o of this.openings) {
      punish[o.forSide].offered++;
      if (this.hits.some((h) => h.by === o.forSide && h.on === o.on && h.t > o.at && h.t <= o.at + 1.0)) punish[o.forSide].taken++;
    }
    // what the persona meant to do with each enemy swing, and what came of it
    const intents = {};
    for (const s of this.swings) {
      if (s.side !== "A") continue;
      const it = persona.intents.get(s.seq);
      if (!it) continue;
      intents[it] = intents[it] || { n: 0 };
      intents[it].n++;
      intents[it][s.outcome] = (intents[it][s.outcome] || 0) + 1;
    }
    const idle = this.idleDist.slice().sort((x, y) => x - y);
    const allD = this.allDist.slice().sort((x, y) => x - y);
    const share = (lo, hi) => (idle.length ? idle.filter((d) => d >= lo && d <= hi).length / idle.length : null);
    const hist = new Array(17).fill(0);   // 0.25 m bins, 0..4 m, last = 4 m+
    for (const d of idle) hist[Math.min(16, Math.floor(d / 0.25))]++;
    const p = this.m.player;
    const a = this.m.combat.fighters.find((f) => f.team !== p.team);
    return {
      won, end: this.ended || "cap", fightS: r3(fightS),
      spared: this.m.verdict ? this.m.verdict.spared : null,
      opponent: a ? { id: a.id, name: a.name, armatura: a.armaturaId || null, weapon: a.weaponId, shield: a.shieldId } : null,
      exchanges, exchangesStartToStart,
      firstHit: this.firstHit ? { t: r3(this.firstHit.t), by: this.firstHit.by } : null,
      attacks: { P: outcomes("P"), A: outcomes("A") },
      leadChanges: this.leadChanges,
      dist: {
        idleN: idle.length, idleMedian: r3(idle.length ? idle[Math.floor(idle.length / 2)] : null),
        idleIn18to27: r3(share(1.8, 2.7)), idleBelow105: r3(share(0, 1.05 - 1e-9)),
        min: r3(this.minDist), hist,
        engagedN: allD.length, engagedMedian: r3(allD.length ? allD[Math.floor(allD.length / 2)] : null),
        engagedIn084to104: r3(allD.length ? allD.filter((d) => d >= 0.84 - 1e-9 && d <= 1.04).length / allD.length : null),
      },
      worst3s: { P: r3(worst(this.hp.P)), A: r3(worst(this.hp.A)) },
      exhaustion: this.exhausted,
      firstExhaustS: { P: r3(this.firstExhaust.P), A: r3(this.firstExhaust.A) },
      punish,
      intents,
      endHp: { P: r3(Math.max(0, p.hp)), A: a ? r3(Math.max(0, a.hp)) : null },
      // per side and per outcome (landed / blocked / whiffed / ...): how many,
      // the summed distance at which those blows STARTED, what the other man
      // was doing at that moment (idle / windup / active / recover / committed
      // / stagger / dodge / guard), how many were ripostes, how many were the
      // second or later blow of a chain
      swingCtx: (() => {
        const o = { P: {}, A: {} };
        for (const s of this.swings) {
          const k = (o[s.side][s.outcome] = o[s.side][s.outcome] || { n: 0, dSum: 0, riposte: 0, chained: 0, was: {} });
          k.n++; k.dSum += s.startD || 0; k.was[s.foeWas] = (k.was[s.foeWas] || 0) + 1;
          if (s.riposte) k.riposte++; if (s.chain > 1) k.chained++;
        }
        return o;
      })(),
      // lowest health either man reached, as a share of his maximum (W04b:
      // how close a student came to going down in the training bout)
      minHpFrac: { P: r3(Math.min(1, ...this.hp.P)), A: r3(Math.min(1, ...this.hp.A)) },
      // quick-steps taken, by side and direction (in / side / back): how often
      // the opponent stepped back out after an exchange, among other things
      steps: (() => {
        const o = { P: { in: 0, side: 0, back: 0 }, A: { in: 0, side: 0, back: 0 } };
        for (const e of this.events) if (e.type === "dodge" && e.step && o[this.side(e.id)][e.step] !== undefined) o[this.side(e.id)][e.step]++;
        return o;
      })(),
      // blows the sim softened because a teacher does not finish a student
      pulled: this.events.filter((e) => e.type === "pulled").length,
    };
  }
}

// --- one fight -------------------------------------------------------------------
export function runBout({ persona: pname, bout, seed, timeline = false, rules = PERSONA_RULES }) {
  const def = LADDER.find((d) => d.id === bout);
  if (!def) throw new Error(`no ladder bout "${bout}"`);
  const inv = new Inventory();             // fresh save: the starter kit
  let rec = null;
  const cueLog = [];
  const m = new Match({
    def, inventory: inv, seed,
    hooks: {
      onEvent: (e) => { if (rec) rec.onEvent(e); if (evQ) evQ.push(e); },
      onCue: (n, d) => { if (rec) rec.onCue(n); if (timeline) cueLog.push({ t: m.combat.time, n, d }); },
    },
  });
  let evQ = null;
  m.start();
  rec = new Recorder(m);
  const input = makeInput();
  const keyLog = timeline ? [] : null;
  const pad = makePad(input, keyLog);
  const persona = makePersona(pname, { seed, rules });
  const buf = { attack: null, dodge: 0 };   // boot.js _buf
  let camYaw = 0;                           // CombatCamera.yaw at construction
  let fightTicks = 0, fightStartT = null, fightS = null;
  const states = [];                        // periodic state lines for the timeline
  evQ = [];
  let decideEv = [];

  for (let guard = 0; guard < 60 * (HARNESS_CAP_S + 30); guard++) {
    const p = m.player;
    const C = m.combat;
    const inFight = m.state === STATE.FIGHT;
    const foes = p ? C.hostilesTo(p.team) : [];

    // --- the persona at the keyboard (fight only, as bot.js) ---------------
    if (inFight) {
      if (fightStartT === null) fightStartT = m.time;
      const now = C.time * 1000;
      pad.flush(now);
      const obs = {
        now, self: p, foes, windupOf: (f) => C._windup(f),
        lookYaw: camYaw + Math.PI, invertStrafe: input.invertStrafe,
        arena: { a: C.arena.playable.a, b: C.arena.playable.b }, events: evQ,
      };
      persona.observe(obs);                  // this tick's events
      decideEv.push(...evQ);
      evQ = [];
      if (fightTicks % DECIDE_EVERY === 0) {
        const nBefore = persona.notes.length;
        // decide() sees every event since the previous decision, as bot.js
        // would reading combat.events every 50 ms.
        const dobs = { ...obs, events: decideEv };
        if (p.alive && foes.length) persona.decide(dobs, pad); else pad.releaseAll();
        decideEv = [];
        if (timeline) for (const n of persona.notes.slice(nBefore)) keyLog.push({ t: n.t, k: `* ${n.msg}` });
      }
      fightTicks++;
    }

    // --- boot.js stepSim, the live-bout part, ported line for line ----------
    let targetAngle = null;
    if (p && p.alive && foes.length) {
      const f = nearest(p, foes);
      targetAngle = Math.atan2(f.x - p.x, f.z - p.z);
    }
    const cmd = input.command({ cameraYaw: camYaw + Math.PI, targetAngle });   // lookYaw = yaw + PI
    const nowS = m.time;
    if (p && p.alive) {
      if (cmd.attack) buf.attack = { t: nowS, dir: cmd.attackDir, heavy: cmd.heavy };
      else if (buf.attack && nowS - buf.attack.t < 0.35 && p.canAttack()) {
        cmd.attack = true; cmd.attackDir = buf.attack.dir; cmd.heavy = buf.attack.heavy;
      } else if (buf.attack && nowS - buf.attack.t >= 0.35) buf.attack = null;
      if (cmd.dodge) buf.dodge = nowS;
      else if (buf.dodge && nowS - buf.dodge < 0.35 && p.canAct() && p.stamina >= 22) {
        cmd.dodge = true;
      } else if (buf.dodge && nowS - buf.dodge >= 0.35) buf.dodge = 0;
    }
    const prevPhase = p ? p.phase : null;
    const prevState = m.state;
    m.update(DT, cmd);
    if (p) {
      if (buf.attack && p.phase === "windup" && prevPhase !== "windup") buf.attack = null;
      if (buf.dodge && p.phase === "dodge" && prevPhase !== "dodge") buf.dodge = 0;
    }
    input.consume();

    // --- CombatCamera.update (view/bout.js): yaw damped toward foe->player ---
    if (p) {
      const fl = C.hostilesTo(p.team);
      if (fl.length) {
        const f = nearest(p, fl);
        camYaw = dampAngle(camYaw, Math.atan2(p.x - f.x, p.z - f.z), 3.0, DT);
      }
    }

    if (prevState === STATE.FIGHT) {
      rec.tick();
      if (timeline && (fightTicks % 30 === 1 || m.state !== STATE.FIGHT)) {
        const a = C.fighters.find((f) => f.team !== p.team);
        states.push({
          t: C.time, d: a ? Math.hypot(a.x - p.x, a.z - p.z) : null,
          P: { hp: p.hp, st: p.stamina, ph: p.phase, blk: p.blocking, dir: p.attackDir },
          A: a ? { hp: a.hp, st: a.stamina, ph: a.phase, blk: a.blocking, dir: a.attackDir } : null,
        });
      }
      if (m.state !== STATE.FIGHT) { fightS = m.time - fightStartT; break; }
      if (C.time > HARNESS_CAP_S) { fightS = m.time - fightStartT; break; }
    }
    if (m.state === STATE.DONE) break;
  }
  const won = m.verdict ? !!m.verdict.playerWon : false;
  const out = { persona: pname, bout, seed, ...rec.finish(fightS, won, persona) };
  if (timeline) out._timeline = { events: rec.events, keys: keyLog, states, cues: cueLog };
  return out;
}

// --- AI against AI (W04) ---------------------------------------------------------------
// The spacing acceptance of W04 is "AI against AI, 40 seeds, three weapon
// pairs". Both men are the game's own Brain, kitted from the armatura table and
// placed where the match places a duel (x = -14 and x = +13). No persona, no
// keyboard, no Match: the fight ends on a death or at the referee's 150 s
// (sim/match.js). The same Recorder measures it; side "P" is fighter A.
export const AI_PAIRS = [
  ["murmillo", "thraex"],        // gladius + scutum  v  sica + parmula
  ["provocator", "provocator"],  // gladius  v  gladius, mirrored kit
  ["dimachaerus", "secutor"],    // paired blades  v  gladius + scutum, heavy armour
  ["hoplomachus", "murmillo"],   // hasta (polearm: holds its own longer distance)
  ["retiarius", "secutor"],      // trident and net
];
const REFEREE_S = 150;

export function runAiBout({ a, b, skill = "veteranus", seed, timeline = false }) {
  const mk = (id, opts) => {
    const d = ARMATURAE[id];
    if (!d) throw new Error(`no armatura "${id}"`);
    const f = new Fighter({ name: d.name, weapon: d.weapon, shield: d.shield, armour: d.armour, hp: d.hp, bulk: d.bulk || 0, ...opts });
    f.armaturaId = id;
    return f;
  };
  let rec = null;
  const C = new Combat({ seed, onEvent: (e) => { if (rec) rec.onEvent(e); } });
  const A = C.add(mk(a, { id: "player", team: 0, x: -14, z: 0, facing: Math.PI / 2 }));
  const B = C.add(mk(b, { id: "foe", team: 1, x: 13, z: 0, facing: -Math.PI / 2 }));
  const bA = new Brain(A, { skill, style: ARMATURAE[a].style, seed: seed * 7 + 1, combat: C });
  const bB = new Brain(B, { skill, style: ARMATURAE[b].style, seed: seed * 13 + 2, combat: C });
  const m = { combat: C, player: A, state: STATE.FIGHT, verdict: null };
  rec = new Recorder(m);
  const states = [];
  let t = 0, ticks = 0;
  while (A.alive && B.alive && t < REFEREE_S) {
    C.command(A, bA.update(DT));
    C.command(B, bB.update(DT));
    C.update(DT);
    t += DT; ticks++;
    rec.tick();
    if (timeline && ticks % 30 === 1) {
      states.push({ t: C.time, d: Math.hypot(B.x - A.x, B.z - A.z),
        P: { hp: A.hp, st: A.stamina, ph: A.phase, blk: A.blocking, dir: A.attackDir, dec: bA.decision && bA.decision.kind },
        A: { hp: B.hp, st: B.stamina, ph: B.phase, blk: B.blocking, dir: B.attackDir, dec: bB.decision && bB.decision.kind } });
    }
  }
  if (A.alive && B.alive) rec.ended = "referee";
  m.state = STATE.VERDICT;
  const out = { persona: `ai:${a}`, bout: `v:${b}`, seed, skill, ...rec.finish(t, A.alive && !B.alive, { intents: new Map() }) };
  if (timeline) out._timeline = { events: rec.events, keys: [], states, cues: [] };
  return out;
}

// --- aggregation and tables ----------------------------------------------------------
const q = (arr, p) => {
  const a = arr.filter((x) => x !== null && x !== undefined).sort((x, y) => x - y);
  if (!a.length) return null;
  return a[Math.min(a.length - 1, Math.max(0, Math.ceil(p * a.length) - 1))];
};
const r2 = (x) => (x === null || x === undefined ? null : Math.round(x * 100) / 100);

export function aggregate(bouts) {
  const n = bouts.length;
  const sumO = (side) => {
    const o = {};
    for (const b of bouts) for (const [k, v] of Object.entries(b.attacks[side])) o[k] = (o[k] || 0) + v;
    return o;
  };
  const hist = new Array(17).fill(0);
  let idleN = 0;
  for (const b of bouts) { b.dist.hist.forEach((v, i) => { hist[i] += v; }); idleN += b.dist.idleN; }
  const pooledShare = (lo, hi) => {
    // bins are 0.25 m; 1.8-2.7 is not on bin edges, so use the per-bout shares weighted by samples
    let s = 0;
    for (const b of bouts) if (b.dist.idleN) s += (lo === 1.8 ? b.dist.idleIn18to27 : b.dist.idleBelow105) * b.dist.idleN;
    return idleN ? s / idleN : null;
  };
  const intents = {};
  for (const b of bouts) for (const [k, v] of Object.entries(b.intents)) {
    intents[k] = intents[k] || {};
    for (const [kk, vv] of Object.entries(v)) intents[k][kk] = (intents[k][kk] || 0) + vv;
  }
  const punish = { P: { offered: 0, taken: 0 }, A: { offered: 0, taken: 0 } };
  for (const b of bouts) for (const s of ["P", "A"]) { punish[s].offered += b.punish[s].offered; punish[s].taken += b.punish[s].taken; }
  const ends = {};
  for (const b of bouts) ends[b.end] = (ends[b.end] || 0) + 1;
  return {
    persona: bouts[0].persona, bout: bouts[0].bout, n,
    winRate: r2(bouts.filter((b) => b.won).length / n),
    ends,
    fightS: { median: r2(q(bouts.map((b) => b.fightS), 0.5)), p25: r2(q(bouts.map((b) => b.fightS), 0.25)), p75: r2(q(bouts.map((b) => b.fightS), 0.75)),
      wonMedian: r2(q(bouts.filter((b) => b.won).map((b) => b.fightS), 0.5)) },
    exchanges: { median: q(bouts.map((b) => b.exchanges), 0.5), p25: q(bouts.map((b) => b.exchanges), 0.25), p75: q(bouts.map((b) => b.exchanges), 0.75),
      startToStartMedian: q(bouts.map((b) => b.exchangesStartToStart), 0.5) },
    firstHitS: { median: r2(q(bouts.map((b) => (b.firstHit ? b.firstHit.t : null)), 0.5)), none: bouts.filter((b) => !b.firstHit).length },
    leadChanges: { median: q(bouts.map((b) => b.leadChanges), 0.5), boutsWithAny: r2(bouts.filter((b) => b.leadChanges >= 1).length / n) },
    distIdle: {
      medianOfBouts: r2(q(bouts.map((b) => b.dist.idleMedian), 0.5)),
      share18to27: r2(pooledShare(1.8, 2.7)), shareBelow105: r2(pooledShare(0, 1.05)),
      histogram025m: hist, samples: idleN,
    },
    distEngaged: {
      medianOfBouts: r2(q(bouts.map((b) => b.dist.engagedMedian), 0.5)),
      share084to104: (() => { let s = 0, n2 = 0; for (const b of bouts) if (b.dist.engagedN) { s += b.dist.engagedIn084to104 * b.dist.engagedN; n2 += b.dist.engagedN; } return n2 ? r2(s / n2) : null; })(),
    },
    minDist: { min: r2(Math.min(...bouts.map((b) => (b.dist.min === null ? Infinity : b.dist.min)))), median: r2(q(bouts.map((b) => b.dist.min), 0.5)) },
    worst3s: { P: { median: r2(q(bouts.map((b) => b.worst3s.P), 0.5)), max: r2(Math.max(...bouts.map((b) => b.worst3s.P))) },
      A: { median: r2(q(bouts.map((b) => b.worst3s.A), 0.5)), max: r2(Math.max(...bouts.map((b) => b.worst3s.A))) } },
    exhaustion: { P: r2(bouts.reduce((s, b) => s + b.exhaustion.P, 0) / n), A: r2(bouts.reduce((s, b) => s + b.exhaustion.A, 0) / n) },
    // W04: when the persona first ran out of breath (fight clock), and in how
    // many bouts that happened inside 12 s (the masher's acceptance line).
    firstExhaustP: {
      median: r2(q(bouts.map((b) => b.firstExhaustS.P), 0.5)), max: r2(q(bouts.map((b) => b.firstExhaustS.P), 1)),
      never: bouts.filter((b) => b.firstExhaustS.P === null).length,
      within12s: bouts.filter((b) => b.firstExhaustS.P !== null && b.firstExhaustS.P <= 12).length,
    },
    attacks: { P: sumO("P"), A: sumO("A") },
    punish, intents,
  };
}

const pct = (x, d) => (d ? Math.round((100 * x) / d) : 0);
function shares(o) {
  // landed / blocked / parried / evaded+whiffed, then the rest (clash,
  // interrupted, unresolved). A swing the attacker cancelled into his guard
  // (a feint: today the AI often does it on the very next tick) is not an
  // attack that reached anyone, so it is left out of the denominator and
  // counted on its own.
  const d = (o.n || 0) - (o.cancelled || 0);
  const other = (o.clashed || 0) + (o.interrupted || 0) + (o.unresolved || 0);
  return `${pct(o.landed || 0, d)}/${pct(o.blocked || 0, d)}/${pct(o.parried || 0, d)}/${pct((o.evaded || 0) + (o.whiffed || 0), d)}+${pct(other, d)}`;
}
const realAtk = (o) => (o.n || 0) - (o.cancelled || 0);
const pad = (s, n) => String(s).padEnd(n);
const lpad = (s, n) => String(s).padStart(n);

export function printTables(aggs) {
  const L = [];
  L.push("");
  L.push("TABLE 1 - outcome and shape (fight seconds exclude the 6.6 s walk-in; P = persona, AI = ladder opponent)");
  L.push("  exch = clusters of attacks split by >= 1.2 s with no attack in wind-up/strike (feints excluded); punish offers count a whiff only inside the punisher's lunge-commit range");
  L.push([pad("persona", 8), pad("bout", 4), lpad("n", 3), lpad("win%", 5), lpad("fight s med [p25-p75]", 22), lpad("won-med", 8), pad(" ends k/ref/cap", 16),
    lpad("exch med", 9), lpad("1st hit s", 10), lpad("leadchg med/%>=1", 17), lpad("worst3s P med/max", 18), lpad("worst3s AI med/max", 19), lpad("exhaust P/AI", 13), lpad("P 1st exh s med (n<=12s)", 25)].join(" "));
  for (const a of aggs) {
    L.push([pad(a.persona, 8), pad(a.bout, 4), lpad(a.n, 3), lpad(Math.round(a.winRate * 100), 5),
      lpad(`${a.fightS.median} [${a.fightS.p25}-${a.fightS.p75}]`, 22), lpad(a.fightS.wonMedian ?? "-", 8),
      pad(` ${a.ends.kill || 0}/${a.ends.referee || 0}/${a.ends.cap || 0}`, 16),
      lpad(a.exchanges.median, 9), lpad(a.firstHitS.median ?? "-", 10),
      lpad(`${a.leadChanges.median}/${Math.round(a.leadChanges.boutsWithAny * 100)}%`, 17),
      lpad(`${pct(a.worst3s.P.median, 1)}%/${pct(a.worst3s.P.max, 1)}%`, 18), lpad(`${pct(a.worst3s.A.median, 1)}%/${pct(a.worst3s.A.max, 1)}%`, 19),
      lpad(`${a.exhaustion.P}/${a.exhaustion.A}`, 13),
      lpad(`${a.firstExhaustP.median ?? "-"} (${a.firstExhaustP.within12s}/${a.n})`, 25)].join(" "));
  }
  L.push("");
  L.push("TABLE 2 - spacing and attacks. idle d = centre distance while neither is winding up or striking, sampled once they first came inside 5 m.");
  L.push("  attack shares % = landed/blocked/parried/evaded+whiffed + other(clash, interrupted, unresolved); atk/bout excludes feints (swings cancelled into guard), shown as fnt/bout");
  L.push("  all d = every engaged sample, attacking or not (the audit's melee samples): median and % in the audit's 0.84-1.04 m band");
  L.push([pad("persona", 8), pad("bout", 4), lpad("idle d med", 11), lpad("%1.8-2.7", 9), lpad("%<1.05", 7), lpad("all d med/%.84-1.04", 20), lpad("min d min/med", 14),
    lpad("P atk/bout", 11), lpad("fnt", 4), lpad("P L/B/P/EW+o", 16), lpad("AI atk/bout", 12), lpad("fnt", 4), lpad("AI L/B/P/EW+o", 16), lpad("punish P off/took", 18), lpad("punish AI off/took", 19), "  intents (what the persona meant -> parried/blocked/landed on it)"].join(" "));
  for (const a of aggs) {
    const it = Object.entries(a.intents).map(([k, v]) => `${k} ${v.n}->${v.parried || 0}p/${v.blocked || 0}b/${v.landed || 0}h`).join("; ");
    L.push([pad(a.persona, 8), pad(a.bout, 4), lpad(a.distIdle.medianOfBouts ?? "-", 11), lpad(a.distIdle.share18to27 === null ? "-" : Math.round(a.distIdle.share18to27 * 100), 9),
      lpad(a.distIdle.shareBelow105 === null ? "-" : Math.round(a.distIdle.shareBelow105 * 100), 7),
      lpad(`${a.distEngaged.medianOfBouts ?? "-"}/${a.distEngaged.share084to104 === null ? "-" : Math.round(a.distEngaged.share084to104 * 100)}%`, 20),
      lpad(`${a.minDist.min}/${a.minDist.median}`, 14),
      lpad(r2(realAtk(a.attacks.P) / a.n), 11), lpad(r2((a.attacks.P.cancelled || 0) / a.n), 4), lpad(shares(a.attacks.P), 16),
      lpad(r2(realAtk(a.attacks.A) / a.n), 12), lpad(r2((a.attacks.A.cancelled || 0) / a.n), 4), lpad(shares(a.attacks.A), 16),
      lpad(`${a.punish.P.offered}/${a.punish.P.taken}`, 18), lpad(`${a.punish.A.offered}/${a.punish.A.taken}`, 19), "  " + (it || "-")].join(" "));
  }
  console.log(L.join("\n"));
}

function printTimeline(r) {
  const T = r._timeline;
  const f2 = (x) => (x === null || x === undefined ? "-" : (+x).toFixed(2));
  const rows = [];
  for (const e of T.events) {
    const { t, type, ...rest } = e;
    const keep = ["id", "attacker", "target", "dir", "zone", "damage", "hp", "a", "b", "by", "what"];
    const bits = keep.filter((k) => rest[k] !== undefined).map((k) => `${k}=${rest[k]}`).join(" ");
    rows.push({ t: t * 1000, s: `EVENT ${type.padEnd(11)} ${bits}` });
  }
  for (const k of T.keys) rows.push({ t: k.t, s: `KEYS  ${k.k}` });
  for (const c of T.cues) rows.push({ t: c.t * 1000, s: `CUE   ${c.n} ${JSON.stringify(c.d)}` });
  for (const st of T.states) {
    rows.push({ t: st.t * 1000 - 0.001, s: `STATE d=${f2(st.d)}  P hp ${f2(st.P.hp)} st ${f2(st.P.st)} ${st.P.ph}${st.P.blk ? " GUARD" : ""}${st.P.dir ? " " + st.P.dir : ""}  |  AI hp ${st.A ? f2(st.A.hp) : "-"} st ${st.A ? f2(st.A.st) : "-"} ${st.A ? st.A.ph : ""}${st.A && st.A.blk ? " GUARD" : ""}${st.A && st.A.dir ? " " + st.A.dir : ""}` });
  }
  rows.sort((a, b) => a.t - b.t);
  console.log(`\n=== TIMELINE ${r.persona} on ${r.bout}, seed ${r.seed} (fight clock, s) ===`);
  for (const x of rows) console.log(`${(x.t / 1000).toFixed(3).padStart(8)}  ${x.s}`);
}

function summaryLine(r) {
  return `${r.persona} ${r.bout} seed ${r.seed}: ${r.won ? "WON" : "LOST"} by ${r.end} in ${r.fightS}s vs ${r.opponent ? r.opponent.name + " (" + r.opponent.armatura + ")" : "-"}; ` +
    `exchanges ${r.exchanges}; first hit ${r.firstHit ? r.firstHit.t + "s by " + r.firstHit.by : "none"}; ` +
    `P attacks L/B/P/EW+o ${shares(r.attacks.P)}% of ${realAtk(r.attacks.P)} (+${r.attacks.P.cancelled} feints); ` +
    `AI attacks ${shares(r.attacks.A)}% of ${realAtk(r.attacks.A)} (+${r.attacks.A.cancelled} feints); ` +
    `idle dist median ${r.dist.idleMedian} m, min ${r.dist.min} m; worst 3 s loss P ${r.worst3s.P} AI ${r.worst3s.A}; lead changes ${r.leadChanges}`;
}

function sourceHashes() {
  const files = [
    "runtime/sim/combat.js", "runtime/sim/ai.js", "runtime/sim/match.js", "runtime/sim/inventory.js", "runtime/sim/attributes.js",
    "runtime/data/weapons.js", "runtime/data/roster.js", "runtime/data/arena_spec.js", "runtime/core/input.js", "runtime/core/util.js",
    "tools/rig/personas.mjs", "tools/probe_duel.mjs",
  ];
  const out = {};
  for (const f of files) out[f] = crypto.createHash("sha256").update(fs.readFileSync(path.join(ROOT, f))).digest("hex").slice(0, 16);
  return out;
}

// --- CLI ---------------------------------------------------------------------------
const arg = (k, d = null) => {
  const a = process.argv.find((x) => x.startsWith(`--${k}=`));
  return a ? a.slice(k.length + 3) : (process.argv.includes(`--${k}`) ? true : d);
};
const stable = (r) => { const { _timeline, ...rest } = r; return JSON.stringify(rest); };

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (arg("determinism")) {
    console.log("\n=== DUEL PROBE: determinism ===");
    let bad = 0, n = 0;
    for (const persona of PERSONA_NAMES) for (const bout of ["t1", "t2", "v1"]) for (const seed of [1, 7]) {
      const a = stable(runBout({ persona, bout, seed })), b = stable(runBout({ persona, bout, seed }));
      n++;
      if (a !== b) { bad++; console.log(`  DIFFERS: ${persona} ${bout} seed ${seed}`); }
    }
    console.log(`  ${n} fights run twice, ${bad} differed`);
    process.exit(bad ? 1 : 0);
  } else if (arg("baseline")) {
    const seeds = +arg("seeds", 40);
    const t0 = Date.now();
    const all = [], aggs = [];
    for (const persona of PERSONA_NAMES) for (const bout of BASELINE_BOUTS) {
      const cell = [];
      for (let s = 1; s <= seeds; s++) cell.push(runBout({ persona, bout, seed: s }));
      all.push(...cell);
      aggs.push(aggregate(cell));
    }
    console.log(`\n=== DUEL PROBE: baseline - ${PERSONA_NAMES.length} personas x ${BASELINE_BOUTS.join(" ")} x ${seeds} seeds, fresh-save starter kit ===`);
    printTables(aggs);
    const out = {
      what: "COMBAT_DIRECTION.md W01 baseline: six personas on seven ladder bouts, metrics of section 8.2",
      seeds: `1..${seeds}`, bouts: BASELINE_BOUTS, personas: PERSONA_NAMES,
      kit: "fresh save (gladius, no shield, no armour, 105 hp); t1 issues rudis to both sides",
      personaRules: PERSONA_RULES,
      sources: sourceHashes(),
      aggregates: aggs,
      boutsRecords: all.map((r) => { const { dist, ...rest } = r; const { hist, ...d } = dist; return { ...rest, dist: d }; }),
    };
    const tag = arg("tag");
    const outArg = arg("out");
    const file = outArg && outArg !== true ? path.resolve(String(outArg))
      : path.join(HERE, "rig", "runs", tag && tag !== true ? `duel_${String(tag).replace(/[^\w.-]/g, "_")}.json` : "duel_baseline.json");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out, null, 1));
    console.log(`\n  wrote ${path.relative(process.cwd(), file)} (${all.length} fights, ${((Date.now() - t0) / 1000).toFixed(1)} s wall)`);
    process.exit(0);
  } else if (arg("ai")) {
    const seeds = +arg("seeds", 40);
    const skill = arg("skill", "veteranus");
    const pairs = arg("pairs") && arg("pairs") !== true ? String(arg("pairs")).split(",").map((p) => p.split(":")) : AI_PAIRS;
    if (arg("seed")) {
      const [a, b] = pairs[0];
      const r = runAiBout({ a, b, skill, seed: +arg("seed"), timeline: !!arg("timeline") });
      if (arg("timeline")) printTimeline(r);
      console.log("\n" + summaryLine(r));
      process.exit(0);
    }
    const aggs = [], all = [];
    for (const [a, b] of pairs) {
      const cell = [];
      for (let s = 1; s <= seeds; s++) cell.push(runAiBout({ a, b, skill, seed: s }));
      all.push(...cell);
      aggs.push(aggregate(cell));
    }
    console.log(`\n=== DUEL PROBE: AI against AI - ${skill} both sides, ${seeds} seeds per pair (P = first-named fighter, AI = second) ===`);
    printTables(aggs);
    console.log("\nSPACING (W04 acceptance: idle distance 1.8-2.7 m in >= 70% of samples; minimum >= 1.05 m; referee stoppages <= 2%)");
    console.log("  idle-distance histogram, 0.25 m bins from 0 m, last bin = 4 m and beyond; % of samples");
    for (const g of aggs) {
      const tot = g.distIdle.samples || 1;
      const h = g.distIdle.histogram025m.map((v) => Math.round((100 * v) / tot));
      console.log(`  ${pad(g.persona + " " + g.bout, 30)} 1.8-2.7: ${lpad(Math.round(g.distIdle.share18to27 * 100), 3)}%  min ${g.minDist.min}  referee ${g.ends.referee || 0}/${g.n}  hist ${h.join(" ")}`);
    }
    if (arg("out")) fs.writeFileSync(arg("out"), JSON.stringify({ skill, seeds, sources: sourceHashes(), aggregates: aggs, bouts: all.map((r) => { const { dist, ...rest } = r; const { hist, ...d } = dist; return { ...rest, dist: d }; }) }, null, 1));
    process.exit(0);
  } else {
    const persona = arg("persona", "audit"), bout = arg("bout", "t2");
    if (!PERSONA_NAMES.includes(persona)) { console.error(`unknown persona ${persona}; have ${PERSONA_NAMES.join(", ")}`); process.exit(2); }
    if (arg("seeds")) {
      const seeds = +arg("seeds");
      const cell = [];
      for (let s = 1; s <= seeds; s++) cell.push(runBout({ persona, bout, seed: s }));
      for (const r of cell) console.log("  " + summaryLine(r));
      const agg = aggregate(cell);
      printTables([agg]);
      if (arg("out")) fs.writeFileSync(arg("out"), JSON.stringify({ aggregate: agg, bouts: cell }, null, 1));
    } else {
      const seed = +arg("seed", 1);
      const r = runBout({ persona, bout, seed, timeline: !!arg("timeline") });
      if (arg("timeline")) printTimeline(r);
      console.log("\n" + summaryLine(r));
      if (arg("json")) console.log(stable(r));
      if (arg("out")) fs.writeFileSync(arg("out"), stable(r) + "\n");
    }
    process.exit(0);
  }
}
