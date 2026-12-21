/**
 * Crater Kings — LIVE mode balance measurement (`node runtime/sim/live_balance.mjs [matchesPerArena]`).
 * Headless tool and test helper only; the game never loads it.
 *
 * Plays 1v1 Live matches of a scripted "reasonable player" against an opponent of each difficulty and prints:
 * shots per minute and damage per minute per shell for both sides, how often the opponent fires two shots within
 * 1 s or two heavy shells within 3 s, how many of its shells are in the air at once, fight length and the player's
 * win rate.
 *
 * The scripted player stands in for a person with average aim: a new player's Bastion and starting shells
 * (standard, cluster, buster), fires the strongest ready shell that suits the range after a 0.3-0.6 s reaction,
 * about 7 m aim error, partial wind and lead correction, and drives / strafes the same way the opponents do.
 */
import { LiveSim, LIVE_HULL_MULT } from "./live_sim.js";
import { LiveBot, WEAPON_RANGE, isHeavyShell } from "./live_bots.js";
import { computeTankStats } from "./economy.js";
import { TANK_CLASSES } from "./progression.js";
import { buildLiveRoster } from "../live/live_controller.js";

const PLAYER_KIT = ["standard", "cluster", "buster"];
const PLAYER_PREF = ["buster", "cluster", "standard"];

export class ScriptedPlayer extends LiveBot {
  constructor(seat, seed) {
    super(seat, "normal", (seed ^ 0x5eed) >>> 0);
    this.skill = { ...this.skill, aimError: 7, missChance: 0.1, rangingShots: 1, windFactor: 0.5, leadFactor: 0.7, rethink: 0.25 };
    this.fireAt = null;
  }

  _fireLogic(sim, me, target, dist, now) {
    const live = sim.phase === "live";
    let pick = null;
    for (const id of PLAYER_PREF) {
      if (!sim.allowedWeapons[me.seat].includes(id)) continue;
      const [lo, hi] = WEAPON_RANGE[id];
      if (dist < lo || dist > hi) continue;
      if ((me.liveCd[id] || 0) <= 0) {
        pick = id;
        break;
      }
    }
    pick = pick || "standard";
    // Mid-reaction on a ready shell: keep it (a person does not flip shells every frame at a range edge).
    if (this.fireAt != null && this.held && sim.canFire(me, this.held)) {
      const [lo, hi] = WEAPON_RANGE[this.held];
      if (dist >= lo - 5 && dist <= hi + 5) pick = this.held;
    }
    if (this.held !== pick) {
      this.held = pick;
      this.plan = null;
      this.fireAt = null;
    }
    if (now >= this.thinkAt || !this.plan) {
      this.thinkAt = now + this.skill.rethink;
      this.plan = this._aim(sim, me, target, pick);
    }
    const plan = this.plan;
    let fire = null;
    if (live && !this.passive && plan.reachable && sim.canFire(me, pick)) {
      if (this.fireAt == null) this.fireAt = now + 0.3 + this.rng() * 0.3; // reaction once the shell is ready
      if (now >= this.fireAt) {
        fire = pick;
        this.fireAt = null;
        this.shotsAtTarget += 1;
        this.plan = null;
      }
    }
    return { plan, fire };
  }
}

/** One 1v1 match: scripted player (seat 0) vs one opponent. `Bot` lets a caller swap in another opponent class. */
export function playBalanceMatch({ seed, arenaId, difficulty, Bot = LiveBot, oldRoster = false, maxSeconds = 600 }) {
  const st = computeTankStats({}, TANK_CLASSES.bastion, []);
  const playerMods = { chassis: "bastion", maxHp: st.maxHp, dmgResist: st.dmgResist, dmgMult: st.dmgMult, speedMult: st.speedMult, fuelMax: st.fuelMax, climbBonus: st.climbBonus, splashMult: st.splashMult, knockbackMult: st.knockbackMult };
  const roster = buildLiveRoster({ seed, modeId: "live_duel", difficulty, playerName: "Player", playerMods, allowedWeapons: PLAYER_KIT });
  if (oldRoster) for (const s of roster.seats) if (s.kind === "bot") delete s.allowedWeapons;
  const sim = new LiveSim({ seed, modeId: "live_duel", arenaId, seats: roster.seats });
  const player = new ScriptedPlayer(0, seed);
  const opp = new Bot(1, difficulty, seed);
  const side = (seat) => (seat === 0 ? "player" : "opp");
  const s = {
    player: { shots: {}, dmg: {} },
    opp: { shots: {}, dmg: {}, launches: [], maxInFlight: 0 },
    winner: null, seconds: 0, firstOppShot: null, goAt: null,
  };
  while (sim.phase !== "ended" && sim.time < maxSeconds) {
    const inp = { 0: player.think(sim), 1: opp.think(sim) };
    for (const e of sim.step(inp)) {
      if (e.type === "go") s.goAt = e.t;
      else if (e.type === "launch") {
        const k = side(e.seat);
        s[k].shots[e.weaponId] = (s[k].shots[e.weaponId] || 0) + 1;
        if (k === "opp") {
          s.opp.launches.push({ t: e.t, w: e.weaponId });
          if (s.firstOppShot == null) s.firstOppShot = e.t - (s.goAt || 0);
        }
      } else if (e.type === "impact") {
        const k = side(e.seat);
        const w = e.isDepotChain ? "fuelDepotBlast" : e.weaponId; // a shot fuel depot explodes (the core labels it napalm)
        for (const h of e.hits || []) if (h.seat !== e.seat && h.dmg > 0) s[k].dmg[w] = (s[k].dmg[w] || 0) + h.dmg;
      }
    }
    let n = 0;
    for (const p of sim.projectiles) if (p.active && p.ownerSeat === 1 && !p.isSubmunition) n++;
    s.opp.maxInFlight = Math.max(s.opp.maxInFlight, n);
  }
  s.liveSeconds = sim.time - (s.goAt || 0); // fight length from GO
  const alive = sim.tanks.filter((t) => t.alive);
  s.winner = alive.length === 1 ? side(alive[0].seat) : "none";
  return s;
}

function median(a) {
  if (!a.length) return 0;
  const b = [...a].sort((x, y) => x - y);
  return b[Math.floor(b.length / 2)];
}

/** Aggregate N matches per arena per difficulty. */
export function runBalance({ perArena = 6, arenas = ["redrock_rift", "frostbite_pass", "basalt_caldera"], difficulties = ["easy", "normal", "hard"], Bot = LiveBot, oldRoster = false } = {}) {
  const out = {};
  for (const difficulty of difficulties) {
    const agg = { matches: 0, wins: 0, losses: 0, other: 0, seconds: [], player: { shots: {}, dmg: {} }, opp: { shots: {}, dmg: {} }, chain1s: 0, heavy3s: 0, oppShots: 0, maxInFlight: 0, gaps: [], firstShot: [] };
    for (const arenaId of arenas) {
      for (let i = 0; i < perArena; i++) {
        const seed = 1000 + i * 7919 + arenaId.length * 31;
        const m = playBalanceMatch({ seed, arenaId, difficulty, Bot, oldRoster });
        agg.matches++;
        if (m.winner === "player") agg.wins++;
        else if (m.winner === "opp") agg.losses++;
        else agg.other++;
        agg.seconds.push(m.liveSeconds);
        for (const k of ["player", "opp"]) {
          for (const [w, n] of Object.entries(m[k].shots)) agg[k].shots[w] = (agg[k].shots[w] || 0) + n;
          for (const [w, d] of Object.entries(m[k].dmg)) agg[k].dmg[w] = (agg[k].dmg[w] || 0) + d;
        }
        const L = m.opp.launches;
        agg.oppShots += L.length;
        if (m.firstOppShot != null) agg.firstShot.push(m.firstOppShot);
        for (let j = 1; j < L.length; j++) {
          const dt = L[j].t - L[j - 1].t;
          agg.gaps.push(dt);
          if (dt < 1.0) agg.chain1s++;
        }
        for (let j = 0; j < L.length; j++) {
          if (!isHeavyShell(L[j].w)) continue;
          for (let k2 = j + 1; k2 < L.length && L[k2].t - L[j].t < 3; k2++) if (isHeavyShell(L[k2].w)) agg.heavy3s++;
        }
        agg.maxInFlight = Math.max(agg.maxInFlight, m.opp.maxInFlight);
      }
    }
    const minutes = agg.seconds.reduce((a, b) => a + b, 0) / 60;
    const perMin = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(v / minutes).toFixed(2)]));
    out[difficulty] = {
      matches: agg.matches,
      playerWinPct: Math.round((100 * agg.wins) / agg.matches),
      oppWinPct: Math.round((100 * agg.losses) / agg.matches),
      noWinner: agg.other,
      fightSecondsMedian: +median(agg.seconds).toFixed(1),
      fightSecondsMin: +Math.min(...agg.seconds).toFixed(1),
      fightSecondsMax: +Math.max(...agg.seconds).toFixed(1),
      playerShotsPerMin: perMin(agg.player.shots),
      playerDmgPerMin: perMin(agg.player.dmg),
      oppShotsPerMin: perMin(agg.opp.shots),
      oppDmgPerMin: perMin(agg.opp.dmg),
      oppTotalShotsPerMin: +(agg.oppShots / minutes).toFixed(2),
      oppMedianGapS: +median(agg.gaps).toFixed(2),
      oppShortestGapS: agg.gaps.length ? +Math.min(...agg.gaps).toFixed(2) : null,
      oppShotsWithin1s: agg.chain1s,
      oppHeavyPairsWithin3s: agg.heavy3s,
      oppMaxShellsInAir: agg.maxInFlight,
      oppFirstShotMedianS: +median(agg.firstShot).toFixed(2),
    };
  }
  return out;
}

const isMain = typeof process !== "undefined" && process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isMain) {
  const perArena = Number(process.argv[2]) || 6;
  let Bot = LiveBot;
  let oldRoster = false;
  const alt = process.argv.find((a) => a.startsWith("--bots="));
  if (alt) {
    const url = new URL("file:///" + alt.slice(7).replace(/\\/g, "/"));
    Bot = (await import(url.href)).LiveBot;
    oldRoster = process.argv.includes("--old-roster");
  }
  const t0 = Date.now();
  const res = runBalance({ perArena, Bot, oldRoster });
  console.log(JSON.stringify(res, null, 1));
  console.log(`hull: player ${computeTankStats({}, TANK_CLASSES.bastion, []).maxHp * LIVE_HULL_MULT} (x${LIVE_HULL_MULT} in Live); ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
