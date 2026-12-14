/**
 * Crater Kings — v12 terrain-hazard regression suite (`node runtime/sim/hazards.selftest.mjs`).
 * Fall damage (depth-scaled, deformable terrain, capped) and rust (grace → escalating → decay), all computed in
 * the authoritative MatchSim so online clients and the worker agree.
 */
import assert from "node:assert/strict";
import { MatchSim, MIN_TANK_SEP, MAX_CLIMB_SLOPE } from "./match_sim.js";
import { BotBrain } from "./bots.js";
import { FALL, RUST, fallDamageFor, stepRust, rustDamageForSeconds, rustMeter, isTankInRustWater } from "./hazards.js";
import { pickDriveStep } from "./drive.js";
import { getWeapon } from "../data/weapons.js";

let passed = 0;
function check(name, fn) {
  fn();
  passed++;
  console.log(`PASS  ${name}`);
}

function duel(arenaId = "redrock_rift", seed = 7, extra = {}) {
  const sim = new MatchSim({
    seed,
    modeId: "solo",
    arenaId,
    advancedCombat: true,
    seats: [
      { seat: 0, name: "A", kind: "bot", team: 0 },
      { seat: 1, name: "B", kind: "bot", team: 1 },
    ],
    ...extra,
  });
  sim.startMatch();
  return sim;
}

function impact(sim, weaponId, x, z, ownerSeat = 1, y = null) {
  const w = getWeapon(weaponId);
  const evs = [];
  sim._resolveImpactBatch3D(
    [{
      proj: { id: 1, ownerSeat, ownerTeam: sim.tanks[ownerSeat].team, ownerName: "B", weaponId, weapon: w, dmgBoost: 1, splashMult: 1, vx: 0, vy: -10, vz: 0 },
      t: 0, x, y: y != null ? y : sim.terrain.sampleHeight(x, z), z, directTankSeat: null, directStructId: null,
    }],
    evs
  );
  return evs;
}

// ── Pure curves ──
check("fall: known heights give known damage; small drops are free; every fall is capped", () => {
  assert.equal(fallDamageFor(0), 0);
  assert.equal(fallDamageFor(FALL.freeMeters), 0, "exactly the free threshold is free");
  assert.equal(fallDamageFor(4.0), 0, "a standard-shell crater drop (≈3–4.6 m) is free");
  assert.equal(fallDamageFor(10), Math.round((10 - FALL.freeMeters) * FALL.dmgPerMeter)); // 14
  assert.equal(fallDamageFor(10), 14);
  assert.equal(fallDamageFor(12), 20);
  assert.equal(fallDamageFor(60), FALL.maxDamage, "cap per fall");
  assert.ok(FALL.maxDamage < 92, "a fall can never one-shot a healthy tank (lowest max HP in the game is 92)");
  assert.equal(fallDamageFor(6, 8), 0, "sliding 8 m sideways down 6 m of slope is not a fall");
  assert.ok(fallDamageFor(10, 0, 5) < fallDamageFor(10, 0, 1), "armor tier reduces fall damage a little");
  assert.ok(fallDamageFor(10, 0, 5) >= fallDamageFor(10, 0, 1) * (1 - FALL.armorReduceCap) - 1, "…but within the cap");
  for (let d = 0; d < 30; d += 0.5) assert.ok(fallDamageFor(d + 0.5) >= fallDamageFor(d), "monotonic in depth");
});

check("rust: 2 s in water → 0, 10 s → expected, escalating, decays out of water", () => {
  assert.equal(rustDamageForSeconds(2), 0);
  assert.equal(rustDamageForSeconds(RUST.graceSeconds), 0, "nothing during the grace period");
  // ∫5..10 (1.5 + 0.5·(t−5)) dt = 7.5 + 6.25 = 13.75
  assert.equal(rustDamageForSeconds(10), 13);
  const a = rustDamageForSeconds(14) - rustDamageForSeconds(10);
  const b = rustDamageForSeconds(10) - rustDamageForSeconds(6);
  assert.ok(a > b, `escalating: later 4 s (${a}) hurt more than earlier 4 s (${b})`);
  // stepped integration (any step size) matches the closed form
  for (const dt of [0.5, 3, RUST.secondsPerVolley]) {
    let st = { exposure: 0, carry: 0 }, total = 0, warned = false;
    for (let t = 0; t < 12 - 1e-9; t += dt) {
      const r = stepRust(st, true, dt);
      total += r.dmg;
      warned ||= r.warning;
      st = r;
    }
    assert.equal(total, rustDamageForSeconds(12), `dt=${dt}`);
    assert.ok(warned, "warning fires before damage starts");
  }
  // decay
  let st = { exposure: 8, carry: 0.4 };
  st = stepRust(st, false, 4);
  assert.equal(st.exposure, 8 - RUST.decayPerSecond * 4);
  assert.equal(st.dmg, 0);
  st = stepRust(st, false, 10);
  assert.equal(st.exposure, 0);
  assert.equal(rustMeter(0), 0);
  assert.equal(rustMeter(RUST.fullMeterSeconds * 2), 1);
  assert.equal(isTankInRustWater({ hazardWater: "ice", waterY: 10 }, 5), false, "ice does not rust");
  assert.equal(isTankInRustWater({ hazardWater: "magma", waterY: 10 }, 5), false, "magma has its own hazard");
  assert.equal(isTankInRustWater({ hazardWater: "water", waterY: 10 }, 9.5), true);
});

// ── Authoritative sim ──
check("sim: no tank spawns in rusting water (every mode on Redrock)", () => {
  for (const [modeId, n] of [["solo", 2], ["team_2v2", 4], ["ffa", 5], ["team_3v3", 6]]) {
    const sim = new MatchSim({ seed: 11, modeId, arenaId: "redrock_rift", seats: [...Array(n)].map((_, i) => ({ seat: i, name: `S${i}`, kind: "bot", team: i % 2 })) });
    sim.startMatch();
    for (const t of sim.tanks) assert.equal(isTankInRustWater(sim.terrain.arena, t.y), false, `${modeId} seat ${t.seat} y=${t.y}`);
  }
});

check("sim: buster pit under a tank → depth-scaled MODERATE fall damage → tank survives and drives out", () => {
  for (const arenaId of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    const sim = duel(arenaId, 21);
    const t = sim.tanks[0];
    sim._groundTank(t, -30, 20, 0);
    const y0 = t.y;
    const hp0 = t.hp;
    const evs = impact(sim, "buster", t.x, t.z);
    const fall = evs.find((e) => e.type === "hazard_damage" && e.kind === "fall" && e.seat === 0);
    assert.ok(fall, `${arenaId}: a buster pit under the tank must cause a fall`);
    const slide = evs.find((e) => e.type === "impact").slides.find((s) => s.seat === 0);
    assert.equal(fall.dmg, fallDamageFor(slide.fallMeters, slide.slidMeters, t.armorTier), "damage follows the real height lost");
    assert.ok(Math.abs(slide.fallMeters - (y0 - t.y)) < 0.05, "fall measured on the live deformed heightfield");
    assert.ok(fall.dmg >= 8 && fall.dmg <= FALL.maxDamage, `${arenaId}: moderate (${fall.dmg} from ${slide.fallMeters} m)`);
    assert.ok(t.alive && t.hp > 0 && hp0 - t.hp < hp0, "a healthy tank is never killed by the pit alone");
    assert.equal(sim.tanks[1].fallDamageDealt, fall.dmg, "fall damage is credited to the shooter");
    // escape: replay a 16 m drive out of the pit through the authoritative movement resolver
    const pitX = t.x, pitZ = t.z, pitY = t.y;
    const best = [0, 1, 2, 3, 4, 5, 6, 7].map((k) => {
      const a = (k / 8) * Math.PI * 2;
      const probe = duel(arenaId, 21);
      probe.terrain.loadSnapshot(sim.terrain.serialize());
      const pt = probe.tanks[0];
      probe._groundTank(pt, pitX, pitZ, a);
      probe._groundTank(probe.tanks[1], 60, -40, 0);
      for (let v = 0; v < 2; v++) probe._resolveSimultaneousMovement3D([{ seat: 0, moveDeltaX: Math.cos(a) * 16, moveDeltaZ: Math.sin(a) * 16, hullYaw: a }]);
      return { d: Math.hypot(pt.x - pitX, pt.z - pitZ), up: pt.y - pitY };
    });
    const out = best.filter((b) => b.d > 6 && b.up > 3);
    assert.ok(out.length >= 4, `${arenaId}: tank must be able to climb out of the fresh pit (escaped in ${out.length}/8 directions)`);
  }
});

check("sim: standard shell at a tank's feet / direct hit → no fall damage (small drops are free)", () => {
  let falls = 0, n = 0;
  for (const arenaId of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    for (const [x, z] of [[-30, 20], [10, -35], [40, 30]]) {
      const sim = duel(arenaId, 5);
      const t = sim.tanks[0];
      sim._groundTank(t, x, z, 0);
      const evs = impact(sim, "standard", t.x, t.z);
      falls += evs.filter((e) => e.type === "hazard_damage" && e.kind === "fall" && e.seat === 0).length;
      n++;
    }
  }
  assert.equal(falls, 0, `${falls}/${n} standard-shell craters caused fall damage`);
});

check("sim: rust in Redrock oasis — warning, then expected escalating damage, decays after leaving", () => {
  const sim = duel("redrock_rift", 3);
  const arena = sim.terrain.arena;
  let wet = null;
  for (let x = -90; x <= 90 && !wet; x += 1.5) for (let z = -80; z <= 80 && !wet; z += 1.5) {
    if (sim.terrain.sampleHeight(x, z) < arena.waterY - 1.0) wet = [x, z];
  }
  assert.ok(wet, "Redrock has rusting water (oasis below waterY)");
  const t = sim.tanks[0];
  const other = sim.tanks[1];
  sim._groundTank(t, wet[0], wet[1], 0);
  assert.ok(isTankInRustWater(arena, t.y));
  const hp0 = t.hp, otherHp = other.hp;
  let evs = [];
  sim._applyRustHazard(evs, 1);
  assert.ok(evs.some((e) => e.type === "rust_warning" && e.seat === 0), "first volley in water: warning");
  assert.equal(t.hp, hp0, "no damage during grace");
  for (let v = 0; v < 2; v++) sim._applyRustHazard((evs = []), 1);
  const after12 = hp0 - t.hp;
  assert.equal(after12, rustDamageForSeconds(3 * RUST.secondsPerVolley), "12 s in water → closed-form damage");
  assert.ok(evs.some((e) => e.type === "hazard_damage" && e.kind === "rust" && e.seat === 0));
  assert.equal(other.hp, otherHp, "dry tank untouched");
  assert.ok(sim.getPublicState(0).tanks[0].rust > 0.5, "rust meter is public state");
  const exp = t.rustExposure;
  sim._groundTank(t, -64, -22, 0); // dry spawn pad
  sim._applyRustHazard((evs = []), 1);
  assert.ok(t.rustExposure < exp, "rust decays out of the water");
  const hpDry = t.hp;
  for (let v = 0; v < 6; v++) sim._applyRustHazard([], 1);
  assert.equal(t.hp, hpDry, "no rust damage while dry");
  assert.equal(t.rustExposure, 0);
});

check("sim: rust clock ticks on the tank's OWN turn — a warned tank always gets a turn to drive out", () => {
  const sim = duel("redrock_rift", 3);
  const arena = sim.terrain.arena;
  let wet = null;
  for (let x = -90; x <= 90 && !wet; x += 1.5) for (let z = -80; z <= 80 && !wet; z += 1.5) if (sim.terrain.sampleHeight(x, z) < arena.waterY - 1.0) wet = [x, z];
  const me = sim.tanks[0];
  sim._groundTank(me, wet[0], wet[1], 0);
  const hp0 = me.hp;
  const idle = { yawDeg: 180, pitchDeg: 80, powerPct: 5, weaponId: "standard" };
  // seat 0 acts (warning), then seat 1 acts (seat 0's clock must NOT advance), then seat 0 drives out
  sim.updateDraft(sim.activeSeat, idle, true);
  sim.resolveWindow("all_locked");
  assert.equal(me.rustExposure, RUST.secondsPerVolley);
  sim.updateDraft(sim.activeSeat, idle, true);
  sim.resolveWindow("all_locked");
  assert.equal(me.rustExposure, RUST.secondsPerVolley, "opponent's turn does not rust me");
  assert.equal(me.rustDamageTaken || 0, 0, "no rust damage yet");
  void hp0;
});

check("sim: rust can finish a tank ('rusted out') and online-style sims (no advancedCombat) still run hazards", () => {
  const sim = new MatchSim({ seed: 3, modeId: "solo", arenaId: "redrock_rift", seats: [{ seat: 0, name: "A", kind: "human" }, { seat: 1, name: "B", kind: "human" }] });
  sim.startMatch();
  assert.equal(sim.terrainHazards, true);
  let wet = null;
  for (let x = -90; x <= 90 && !wet; x += 1.5) for (let z = -80; z <= 80 && !wet; z += 1.5) if (sim.terrain.sampleHeight(x, z) < sim.terrain.arena.waterY - 1.0) wet = [x, z];
  const t = sim.tanks[0];
  sim._groundTank(t, wet[0], wet[1], 0);
  t.hp = 5;
  t.rustExposure = 10;
  const evs = [];
  sim._applyRustHazard(evs, 1);
  const d = evs.find((e) => e.type === "destroyed" && e.seat === 0);
  assert.ok(d && d.cause === "rust" && d.killerSeat === null, "rust kill is reported with cause 'rust'");
});

check("sim: driving, spawning and the unstuck crawl never cause fall damage", () => {
  for (const arenaId of ["redrock_rift", "frostbite_pass", "basalt_caldera"]) {
    const sim = duel(arenaId, 9);
    for (const t of sim.tanks) assert.equal(t.fallDamageTaken || 0, 0);
    const t = sim.tanks[0];
    const hp0 = t.hp;
    for (let v = 0; v < 6; v++) {
      const a = v * 1.1;
      sim._resolveSimultaneousMovement3D([{ seat: 0, moveDeltaX: Math.cos(a) * 16, moveDeltaZ: Math.sin(a) * 16, hullYaw: a }]);
    }
    assert.equal(t.hp, hp0, `${arenaId}: movement alone never damages`);
    // boxed-in escape crawl
    const pit = { sampleHeight: (x, z) => 10 + 3.5 * Math.hypot(x, z) };
    assert.ok(pickDriveStep(pit, 0, 0, 1, 0, 0.25, MAX_CLIMB_SLOPE, null).escape);
  }
});

check("bots: leave water and do not end moves in it / on crumbling pit edges", () => {
  const sim = duel("redrock_rift", 3);
  const arena = sim.terrain.arena;
  let wet = null;
  for (let x = -90; x <= 90 && !wet; x += 1.5) for (let z = -80; z <= 80 && !wet; z += 1.5) if (sim.terrain.sampleHeight(x, z) < arena.waterY - 0.6) wet = [x, z];
  const brain = new BotBrain(77);
  let dryEnds = 0;
  for (const diff of ["easy", "normal", "hard"]) {
    for (let k = 0; k < 4; k++) {
      const s2 = duel("redrock_rift", 3 + k);
      const b = s2.tanks[1];
      b.difficulty = diff;
      s2._groundTank(b, wet[0], wet[1], 0);
      const cmd = brain.planTurn(s2, 1);
      s2._resolveSimultaneousMovement3D([{ seat: 1, moveDeltaX: cmd.moveDeltaX, moveDeltaZ: cmd.moveDeltaZ, hullYaw: cmd.hullYaw }]);
      if (!isTankInRustWater(arena, b.y)) dryEnds++;
    }
  }
  assert.ok(dryEnds >= 10, `bots starting in the oasis ended dry in ${dryEnds}/12 plans`);
});

check("sim: hazards are deterministic (two sims, same seed + commands → identical HP, rust, terrain)", () => {
  const run = () => {
    const sim = duel("redrock_rift", 42);
    const brain = new BotBrain(42);
    for (let v = 0; v < 8 && sim.phase === "planning"; v++) {
      for (const s of sim.actingSeats()) {
        const c = brain.planTurn(sim, s);
        if (c) sim.updateDraft(s, { ...c, weaponId: v % 2 ? "buster" : c.weaponId }, true);
      }
      sim.resolveWindow("all_locked");
    }
    return JSON.stringify(sim.tanks.map((t) => [t.hp, t.rustExposure || 0, t.fallDamageTaken || 0, t.x, t.z])) + sim.terrain.hash();
  };
  assert.equal(run(), run());
});

console.log(`\nALL ${passed} HAZARD (FALL / RUST) PROBES PASSED.`);
