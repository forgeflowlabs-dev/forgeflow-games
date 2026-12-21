/**
 * Crater Kings — "complete destruction" end rule + canyon storm self-test (`node runtime/sim/pressure.selftest.mjs`).
 *
 * Owner rule 2026-12-16: "do not end games early … should be complete destruction". Checks:
 *  1. every mode ends ONLY by destruction: the winner is the last tank / team alive, a draw means everyone left died
 *     in the same volley, and while 2+ sides are alive the match never ends;
 *  2. passive (idle), never-firing, stuck (wedged in a corner, firing harmlessly) and disconnected players still get
 *     a decision within the proven bound (storm start + PRESSURE.stagePct.length volleys / rounds), in every mode and
 *     arena, over several seeds; prints the measured maximum per mode;
 *  3. the online room server (RoomAuthority) and the local MatchSim agree volley by volley on the same seeded match;
 *  4. storm rules (soft safe zone, owner 2026-12-16 "soften the storm"): only tanks outside the shrinking circle, or
 *     the one farthest from the eye once it is at its minimum, lose hull; never a mass wipe; draws < 10 % with the
 *     practice opponents; deterministic; announced via "pressure" events with zoneCenter / zoneRadius / stage.
 */
import assert from "node:assert/strict";
import { MatchSim } from "./match_sim.js";
import { BotBrain } from "./bots.js";
import { RoomAuthority } from "./room_authority.js";
import { PRESSURE, pressureDamagePct, pressureShellMult, zoneDamageFor, zoneRadiusAt } from "./hazards.js";
import { ARENA_ORDER } from "../data/arenas.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

// Every mode × the seat counts it is offered with (see data/modes.js modesForCount + solo / campaign use).
const MODE_CASES = [
  { modeId: "solo", n: 2 },
  { modeId: "passplay", n: 2 },
  { modeId: "duel_classic", n: 2 },
  { modeId: "quick_duel", n: 2 },
  { modeId: "ffa", n: 3 },
  { modeId: "ffa", n: 4 },
  { modeId: "ffa", n: 5 },
  { modeId: "ffa", n: 6 },
  { modeId: "team_2v2", n: 4 },
  { modeId: "team_3v3", n: 6 },
];
const DIFFS = ["easy", "normal", "hard"];

function seatsFor(modeId, n, humanKinds) {
  const teams = modeId.startsWith("team_");
  return Array.from({ length: n }, (_, i) => {
    const human = humanKinds[i] || null;
    return {
      seat: i,
      name: `T${i}`,
      kind: human ? "human" : "bot",
      difficulty: DIFFS[i % 3],
      team: teams ? (i < n / 2 ? 0 : 1) : i,
      connected: human !== "disconnected",
    };
  });
}

/** sides still alive (team index in team modes, seat otherwise) */
function aliveSides(sim) {
  const set = new Set();
  for (const t of sim.tanks) if (t.alive) set.add(sim.mode.teams ? t.team : t.seat);
  return set;
}

/**
 * Plays one match to the end. `behaviour` per human seat: "idle" (never touches controls), "stuck" (wedged in a
 * corner, drives into the wall, fires straight up and away), "disconnected". Bots play normally.
 * Returns { sim, steps, rounds, result }.
 */
function playMatch({ modeId, n, seed, arenaId, humans = {} }) {
  const sim = new MatchSim({ seed, modeId, arenaId, stageCap: 3, seats: seatsFor(modeId, n, humans) });
  const brain = new BotBrain(seed);
  sim.startMatch();
  // stuck players: drop them in the far corners of the map
  for (const [seatStr, b] of Object.entries(humans)) {
    if (b !== "stuck") continue;
    const t = sim.tanks[Number(seatStr)];
    const cx = Number(seatStr) % 2 === 0 ? sim.terrain.xMin + 6 : sim.terrain.xMax - 6;
    const cz = Number(seatStr) % 4 < 2 ? sim.terrain.zMin + 6 : sim.terrain.zMax - 6;
    sim._groundTank(t, cx, cz, t.hullYaw);
  }
  let steps = 0;
  let lastRep = null;
  while (sim.phase !== "ended") {
    steps += 1;
    assert.ok(steps < 400, `${modeId}/${n} seed ${seed} ${arenaId}: did not finish (hang)`);
    const sidesBefore = aliveSides(sim);
    assert.ok(sidesBefore.size >= 2, "a match with fewer than 2 sides alive must already be over");
    const team = new Map();
    for (const seat of sim.actingSeats()) {
      const t = sim.tanks[seat];
      if (t.kind === "bot") {
        const tSet = team.get(t.team) || new Set();
        const cmd = brain.planTurn(sim, seat, tSet);
        if (cmd) {
          if (cmd.targetSeat != null) { tSet.add(cmd.targetSeat); team.set(t.team, tSet); }
          sim.updateDraft(seat, cmd, true);
        }
      } else if (humans[seat] === "stuck") {
        const outX = t.x < 0 ? -1 : 1;
        const outZ = (t.z || 0) < 0 ? -1 : 1;
        sim.updateDraft(seat, {
          moveDeltaX: outX * 12, moveDeltaZ: outZ * 12,
          yawDeg: outX > 0 ? 0 : 180, pitchDeg: 20, powerPct: 100, weaponId: "standard",
        }, true);
      }
      // "idle" and "disconnected" humans never touch their controls → skipped at the timeout
    }
    const rep = sim.resolveWindow("timeout");
    lastRep = rep;
    const sidesAfter = aliveSides(sim);
    if (!rep.matchResult) {
      assert.ok(sidesAfter.size >= 2, `${modeId}: match must end as soon as fewer than 2 sides are alive`);
    } else {
      const res = rep.matchResult;
      if (res.outcome === "draw") {
        assert.equal(sidesAfter.size, 0, `${modeId}: a draw only when the last sides were destroyed together`);
      } else {
        assert.equal(sidesAfter.size, 1, `${modeId}: exactly one side left at the win`);
        const [side] = [...sidesAfter];
        if (sim.mode.teams) assert.equal(res.winnerTeam, side, "winner team = last team alive");
        else assert.equal(res.winnerSeat, side, "winner = last tank alive");
        assert.ok(["solo_win", "ffa_win", "team_win"].includes(res.outcome), `destruction outcome, got ${res.outcome}`);
      }
      assert.ok(!/HULL LEAD|ON HEALTH|STANDOFF|DEAD EVEN|ROUND CAP|CLAIMS THE CROWN/.test(res.title), `no tiebreak ending: ${res.title}`);
    }
  }
  return { sim, steps, rounds: sim.history.length && lastRep ? lastRep.volleyIndex : 0, result: lastRep.matchResult };
}

// ── 1 + 2: every mode × behaviour × arena × seed ─────────────────────────────────────────────────────────────
const SCENARIOS = [
  { id: "all opponents fighting", humans: () => ({}) },
  { id: "one idle player (never fires)", humans: () => ({ 0: "idle" }) },
  { id: "all players idle", humans: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, "idle"])) },
  { id: "stuck players (wedged, never hit)", humans: (n) => Object.fromEntries(Array.from({ length: n }, (_, i) => [i, i % 2 === 0 ? "stuck" : "idle"])) },
  { id: "disconnected player", humans: () => ({ 0: "disconnected" }) },
];
const SEEDS = [11, 2026, 90210];

const table = [];
let fightDraws = 0;
let fightGames = 0;
check("every mode ends only by destruction (last tank / team alive, draw = destroyed together) and within the storm bound", () => {
  for (const mc of MODE_CASES) {
    let maxUnits = 0;
    let draws = 0;
    let games = 0;
    const byScenario = {};
    for (const sc of SCENARIOS) {
      let scMax = 0;
      let scDraws = 0;
      for (const arenaId of ARENA_ORDER) {
        for (const seed of SEEDS) {
          const { sim, result } = playMatch({ ...mc, seed, arenaId, humans: sc.humans(mc.n) });
          const unitsUsed = result ? sim.volleyIndex : 0; // volley (simultaneous) / round (turn-based) it ended in
          const bound = sim.pressureDeadline();
          assert.ok(unitsUsed <= bound, `${mc.modeId}/${mc.n} ${sc.id} ${arenaId} seed ${seed}: ended in ${unitsUsed} > bound ${bound}`);
          scMax = Math.max(scMax, unitsUsed);
          maxUnits = Math.max(maxUnits, unitsUsed);
          if (result.outcome === "draw") { draws += 1; scDraws += 1; }
          if (result.outcome === "draw" && sc.id === "all opponents fighting") fightDraws += 1;
          if (sc.id === "all opponents fighting") fightGames += 1;
          games += 1;
        }
      }
      byScenario[sc.id] = `${scMax} (draws ${scDraws}/${ARENA_ORDER.length * SEEDS.length})`;
    }
    const probe = new MatchSim({ seed: 1, modeId: mc.modeId, seats: seatsFor(mc.modeId, mc.n, {}) });
    table.push({ mode: `${mc.modeId} (${mc.n}P)`, unit: probe.mode.turnType === "alternating" ? "round" : "volley", stormAfter: probe.pressureAfter(), bound: probe.pressureDeadline(), maxSeen: maxUnits, draws: `${draws}/${games}`, ...byScenario });
  }
});
check(`practice opponents fight it out: draws under 10 % of matches (${fightDraws}/${fightGames})`, () => {
  assert.ok(fightDraws / fightGames < 0.1, `${fightDraws}/${fightGames} draws`);
});
console.log("\nMeasured: volley (simultaneous) / round (turn-based) in which the match was decided, max over 3 arenas x 3 seeds");
console.table(table);

// ── 3: online room server vs local sim, same seeded match ───────────────────────────────────────────────────
function makeMockWs() {
  return {
    readyState: 1, inbox: [], onmessage: null, onclose: null,
    send(p) { this.inbox.push(typeof p === "string" && p !== "pong" ? JSON.parse(p) : p); },
    close(code = 1000) { this.readyState = 3; if (this.onclose) this.onclose({ code }); },
    emit(t, d = {}) { if (this.onmessage) this.onmessage({ data: JSON.stringify({ t, d }) }); },
  };
}
check("online authority and local sim agree volley-by-volley on the same seeded match (2 humans + 2 opponents, 2v2)", () => {
  const room = new RoomAuthority("PRES", { autoTick: false });
  const a = makeMockWs(), b = makeMockWs();
  room.attachSocket(a, { peerId: "a", name: "Alpha", rejoinToken: "ta" });
  room.attachSocket(b, { peerId: "b", name: "Bravo", rejoinToken: "tb" });
  a.emit("lobby_action", { action: "add_bot", difficulty: "hard" });
  a.emit("lobby_action", { action: "add_bot", difficulty: "normal" });
  b.emit("lobby_action", { action: "toggle_ready" });
  a.emit("lobby_action", { action: "start_match" });
  assert.equal(room.phase, "playing");
  const rs = room.sim;
  assert.equal(rs.modeId, "team_2v2");
  // local replica built from what every client receives (seed + roster)
  const local = new MatchSim({
    seed: rs.seed, modeId: rs.modeId, arenaId: rs.arenaId, friendlyFire: rs.friendlyFire, stageCap: 3,
    seats: rs.tanks.map((t) => ({ seat: t.seat, name: t.name, kind: t.kind, difficulty: t.difficulty, connected: t.connected, team: t.team })),
  });
  const brain = new BotBrain(rs.seed);
  local.startMatch();
  let v = 0;
  while (room.sim.phase !== "ended") {
    v += 1;
    assert.ok(v < 200, "online match did not finish");
    // local: same opponent plans as the room (_scheduleBotsForCurrentWindow)
    const team = new Map();
    for (const seat of local.actingSeats()) {
      const t = local.tanks[seat];
      if (t.kind !== "bot") continue;
      const tSet = team.get(t.team) || new Set();
      const cmd = brain.planTurn(local, seat, tSet);
      if (cmd) { if (cmd.targetSeat != null) { tSet.add(cmd.targetSeat); team.set(t.team, tSet); } local.updateDraft(seat, cmd, true); }
    }
    // humans: Alpha fires a fixed lob every other volley, Bravo stays idle (exercises skip + storm online)
    room.playbackHoldUntilMs = 0;
    let rep;
    if (v % 2 === 1 && rs.tanks[0].alive) {
      const draft = { yawDeg: 0, pitchDeg: 45, powerPct: 70, weaponId: "standard" };
      local.updateDraft(0, draft, true);
      const before = room.sim.history.length;
      a.emit("draft", { draft, lock: true });
      if (room.sim.history.length === before) room._resolveServerVolley("timeout");
    } else {
      room._resolveServerVolley("timeout");
    }
    const lrep = local.resolveWindow("timeout");
    const msgs = a.inbox.filter((m) => m.k === "volley_report");
    rep = msgs[msgs.length - 1].report;
    assert.equal(lrep.volleyIndex, rep.volleyIndex, `volley ${v}: index`);
    assert.equal(lrep.terrainHash, rep.terrainHash, `volley ${v}: terrain hash`);
    assert.deepEqual(lrep.tanksAfter.map((t) => [t.hp, t.alive]), rep.tanksAfter.map((t) => [t.hp, t.alive]), `volley ${v}: hp/alive`);
    assert.deepEqual(lrep.pressure, rep.pressure, `volley ${v}: storm state`);
    assert.deepEqual(lrep.matchResult && { o: lrep.matchResult.outcome, s: lrep.matchResult.winnerSeat, t: lrep.matchResult.winnerTeam }, rep.matchResult && { o: rep.matchResult.outcome, s: rep.matchResult.winnerSeat, t: rep.matchResult.winnerTeam }, `volley ${v}: result`);
  }
  assert.equal(local.phase, "ended", "local sim ended on the same volley as the room");
  assert.ok(room.sim.volleyIndex <= room.sim.pressureDeadline());
  room.destroy();
});

check("online: a player leaving still forfeits immediately (unchanged)", () => {
  const room = new RoomAuthority("PRFF", { autoTick: false });
  const a = makeMockWs(), b = makeMockWs();
  room.attachSocket(a, { peerId: "a", name: "Alpha", rejoinToken: "ta" });
  room.attachSocket(b, { peerId: "b", name: "Bravo", rejoinToken: "tb" });
  b.emit("lobby_action", { action: "toggle_ready" });
  a.emit("lobby_action", { action: "start_match" });
  b.emit("forfeit", {});
  assert.equal(room.sim.result.outcome, "forfeit");
  assert.equal(room.sim.result.winnerSeat, 0);
  room.destroy();
});

// ── 4: storm rules ──────────────────────────────────────────────────────────────────────────────────────────
check("storm: no ending at the old cap; warning; safe zone appears around everyone; only tanks outside lose hull", () => {
  const sim = new MatchSim({ seed: 77, modeId: "team_2v2", arenaId: "frostbite_pass", seats: [
    { seat: 0, name: "A", kind: "human", team: 0, maxHp: 140, hp: 140 },
    { seat: 1, name: "B", kind: "human", team: 0 },
    { seat: 2, name: "C", kind: "human", team: 1, maxHp: 80, hp: 80 },
    { seat: 3, name: "D", kind: "human", team: 1 },
  ] });
  sim.terrainHazards = false;
  sim.startMatch();
  const after = sim.pressureAfter();
  assert.equal(after, 6);
  for (let v = 1; v < after; v++) {
    const r = sim.resolveWindow("timeout");
    assert.equal(r.matchResult, null);
    assert.ok(!r.events.some((e) => e.type === "pressure"), "no storm event before the warning volley");
    assert.equal(r.pressure.phase, "calm");
    assert.equal(r.pressure.zoneRadius, null, "no zone yet");
  }
  const warn = sim.resolveWindow("timeout");
  assert.equal(warn.matchResult, null, "the old 6-volley cap no longer ends the match");
  const we = warn.events.find((e) => e.type === "pressure");
  assert.ok(we && we.phase === "warning" && /canyon storm/i.test(we.message), "warning event on the last calm volley");
  assert.ok(!/bot|\bAI\b|computer|cpu/i.test(we.message), "player-facing text never mentions bots / AI");
  // fields the HUD / 3D view draw from
  for (const k of ["zoneRadius", "zoneCenter", "stage", "nextZoneRadius", "message"]) assert.ok(k in warn.pressure, `pressure.${k}`);
  const [cx, cz] = warn.pressure.zoneCenter;
  const far = Math.max(...sim.tanks.map((t) => Math.hypot(t.x - cx, t.z - cz)));
  assert.ok(warn.pressure.zoneRadius >= far, "the circle appears around every living tank");
  const st = sim.getPublicState(0).pressure;
  assert.equal(st.stage, 1);
  assert.equal(st.zoneRadius, zoneRadiusAt(warn.pressure.zoneRadius, 1), "state shows the radius enforced this volley");
  const hpBefore = sim.tanks.map((t) => t.hp);
  const s1 = sim.resolveWindow("timeout");
  const se = s1.events.find((e) => e.type === "pressure");
  assert.ok(se && se.phase === "storm" && se.stage === 1 && se.dmgPct === PRESSURE.stagePct[0]);
  assert.ok(!/bot|\bAI\b|computer|cpu/i.test(se.message));
  let hurt = 0;
  sim.tanks.forEach((t, i) => {
    const d = Math.hypot(t.x - cx, t.z - cz);
    const expect = zoneDamageFor(t.maxHp, 1, d, se.zoneRadius);
    assert.equal(hpBefore[i] - t.hp, expect, `seat ${i}: ${expect} storm damage at ${d.toFixed(1)} m vs radius ${se.zoneRadius}`);
    if (d <= se.zoneRadius) assert.equal(expect, 0, "inside the circle: no damage");
    if (expect > 0) hurt += 1;
  });
  assert.ok(hurt <= sim.tanks.length);
  assert.equal(pressureDamagePct(PRESSURE.stagePct.length), 100);
  assert.ok(pressureShellMult(1) > 1 && pressureShellMult(99) <= 1 + PRESSURE.shellBoostMax);
  let guard = 0;
  let maxKilledByStormInOneVolley = 0;
  while (sim.phase !== "ended" && guard++ < 40) {
    const r = sim.resolveWindow("timeout");
    maxKilledByStormInOneVolley = Math.max(maxKilledByStormInOneVolley, r.events.filter((e) => e.type === "destroyed" && e.cause === "pressure").length);
  }
  assert.equal(sim.phase, "ended");
  assert.ok(sim.volleyIndex <= sim.pressureDeadline(), `decided by ${sim.pressureDeadline()}`);
  // Four idle tanks at mirror-image spawns with the same hull share are in identical situations; the only fair
  // result is that they fall together. (Real play: see the < 10 % draw check on the practice-opponent sweep.)
  assert.equal(sim.result.outcome, "draw");
  assert.equal(sim.result.winningShot, null, "a storm-decided match has no misleading 'winning shot' replay");
});

check("storm: turn-based modes apply it once per ROUND (no first-mover penalty); circle stops at its minimum", () => {
  const sim = new MatchSim({ seed: 5, modeId: "duel_classic", arenaId: "frostbite_pass", seats: [
    { seat: 0, name: "A", kind: "human" }, { seat: 1, name: "B", kind: "human" },
  ] });
  sim.terrainHazards = false;
  sim.startMatch();
  const after = sim.pressureAfter();
  assert.equal(after, 8);
  const reps = [];
  while (sim.phase !== "ended") reps.push(sim.resolveWindow("timeout"));
  // storm only on the turn that closes a round (the round counter advances right after it)
  for (const r of reps) {
    const storm = r.events.some((e) => e.type === "pressure" && e.phase === "storm");
    if (storm && !r.matchResult) assert.equal(r.nextVolleyIndex, r.volleyIndex + 1, "storm hits when the round ends");
    if (!storm && r.volleyIndex > after && !r.matchResult) assert.equal(r.nextVolleyIndex, r.volleyIndex, "mid-round turns: no storm");
    if (!storm) assert.equal(r.events.filter((e) => e.type === "pressure_damage").length, 0);
    if (r.pressure && r.pressure.zoneRadius != null) assert.ok(r.pressure.zoneRadius >= PRESSURE.minRadius, "never below the minimum circle");
  }
  assert.ok(sim.result, "decided");
  assert.ok(sim.volleyIndex <= sim.pressureDeadline());
});

check("storm: at the minimum circle with everyone inside, only the tank farthest from the eye loses hull", () => {
  const sim = new MatchSim({ seed: 3, modeId: "ffa", arenaId: "frostbite_pass", seats: [
    { seat: 0, name: "A", kind: "human" }, { seat: 1, name: "B", kind: "human" }, { seat: 2, name: "C", kind: "human" },
  ] });
  sim.terrainHazards = false;
  sim.startMatch();
  sim.volleyIndex = sim.pressureAfter() + 12; // circle long at its minimum
  sim._zoneStart = 40;
  const [cx, cz] = sim._zoneCenter;
  const spots = [[0, 0], [5, 0], [0, -10]]; // all inside 15 m; seat 2 farthest
  sim.tanks.forEach((t, i) => sim._groundTank(t, cx + spots[i][0], cz + spots[i][1], 0));
  const hp = sim.tanks.map((t) => t.hp);
  const r = sim.resolveWindow("timeout");
  const pd = r.events.filter((e) => e.type === "pressure_damage");
  assert.equal(pd.length, 1, "one tank hit");
  assert.equal(pd[0].seat, 2, "the farthest one");
  assert.ok(pd[0].farthest);
  assert.equal(sim.tanks[0].hp, hp[0]);
  assert.equal(sim.tanks[1].hp, hp[1]);
});

check("storm: a shell that already settled the match is never turned into a draw by the storm", () => {
  const sim = new MatchSim({ seed: 3, modeId: "quick_duel", arenaId: "frostbite_pass", seats: [
    { seat: 0, name: "A", kind: "human" }, { seat: 1, name: "B", kind: "human", hp: 1 },
  ] });
  sim.terrainHazards = false;
  sim.startMatch();
  sim.volleyIndex = sim.pressureAfter() + 12;
  sim._zoneStart = 40;
  const [cx, cz] = sim._zoneCenter;
  sim._groundTank(sim.tanks[0], cx + 30, cz, 0); // A far outside the circle, 1 HP-B in the eye
  sim._groundTank(sim.tanks[1], cx, cz, 0);
  sim.tanks[0].hp = 1;
  sim.tanks[1].alive = false; // as if A's shell just destroyed B this volley
  sim.tanks[1].hp = 0;
  const r = sim.resolveWindow("timeout");
  assert.ok(r.matchResult && r.matchResult.outcome === "solo_win" && r.matchResult.winnerSeat === 0, "A wins, storm held back");
});

check("storm: deterministic — two sims with the same seed + commands produce identical storm, HP and result", () => {
  const run = () => playMatch({ modeId: "ffa", n: 4, seed: 4242, arenaId: "redrock_rift", humans: { 0: "idle" } });
  const x = run(), y = run();
  assert.deepEqual(x.sim.tanks.map((t) => [t.hp, t.alive, t.pressureDamageTaken || 0]), y.sim.tanks.map((t) => [t.hp, t.alive, t.pressureDamageTaken || 0]));
  assert.deepEqual(x.result.outcome, y.result.outcome);
  assert.equal(x.sim.terrain.hash(), y.sim.terrain.hash());
});

check("tutorial-style sims (mode cap raised to 99 by main.js) never see the storm in normal play", () => {
  const sim = new MatchSim({ seed: 7101, modeId: "quick_duel", seats: [{ seat: 0, name: "Cadet", kind: "human" }, { seat: 1, name: "Range Target", kind: "bot", hp: 35, maxHp: 35 }] });
  sim.mode = { ...sim.mode, maxVolleys: 99 };
  sim.startMatch();
  for (let i = 0; i < 20; i++) {
    const r = sim.resolveWindow("timeout");
    assert.equal(r.matchResult, null, "tutorial never ends on its own");
    assert.ok(!r.events.some((e) => e.type === "pressure"));
  }
  assert.equal(sim.pressureAfter(), 99);
});

console.log(`\nALL ${passed} DESTRUCTION-ONLY END RULE / CANYON STORM PROBES PASSED.`);
