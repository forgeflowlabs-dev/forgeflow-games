/* Grid Rush — headless driving-model regression tests (Node, no browser).
 *
 *   node games/grid-rush/tests/driving.test.mjs        (from forgeflow-games/)
 *
 * Runs the real runtime/drive.js integrator on the real runtime/track.js geometry
 * (headless: no textures/scenery). Guards the 2026-12 smoothness fix — see
 * _reports/REVIEW_2026-12-07.md for the BEFORE numbers each check is compared to.
 */
import * as THREE from 'three';
import { TRACKS, VEHICLES, PHYSICS, LAPS, TRACK_HALF_WIDTH } from '../runtime/config.js';
import { Track } from '../runtime/track.js';
import {
  FixedStepper,
  SIM_DT,
  integrateKart,
  groundAndWalls,
  aiControl,
  rampSteer,
  ensureDriveState,
  forwardFromYaw,
  lapFromS,
  WALL_LIMIT,
} from '../runtime/drive.js';

let pass = 0;
let fail = 0;
const results = [];
function check(name, ok, detail) {
  results.push(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  | ' + detail : ''}`);
  if (ok) pass++;
  else fail++;
}

const tracks = {};
function track(id) {
  return (tracks[id] ||= new Track(new THREE.Scene(), TRACKS[id], { headless: true }));
}

function makeKart(tr, vehicleId = 'prism', grid = 0) {
  const r = {
    vehicle: VEHICLES[vehicleId],
    position: new THREE.Vector3(),
    velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1),
    right: new THREE.Vector3(1, 0, 0),
    yaw: 0,
    roll: 0,
    speed: 0,
    trackS: 0,
    lateral: 0,
    turbine: 45,
    drifting: false,
    driftDir: 0,
    itemCooldown: 0,
    stun: 0,
    phasing: false,
    phaseTimer: 0,
    veil: false,
    veilTimer: 0,
    overclockTimer: 0,
    steerInvert: 0,
    speedMul: 1,
    skill: 1,
    _bumpT: 0,
    vy: 0,
    hopY: 0,
    airborne: false,
    hopCd: 0,
    hazardIFrames: 0,
    _lastS: 0,
  };
  const pose = tr.startPose(grid, 6);
  r.position.copy(pose.pos);
  r.yaw = Math.atan2(pose.tangent.x, pose.tangent.z);
  ensureDriveState(r);
  forwardFromYaw(r);
  const L = tr.totalLength;
  r._lastS = ((pose.s % L) + L) % L;
  groundAndWalls(r, tr, SIM_DT);
  r.trackS = pose.s;
  r._lastS = ((pose.s % L) + L) % L;
  return r;
}

/** Place a kart at arc length s, lateral offset, heading offset (rad) and speed. */
function placeAt(tr, r, s, lateral, headingOff, speed) {
  const smp = tr.sampleAt(s);
  r.position.copy(smp.pos).addScaledVector(smp.side, lateral);
  r.yaw = Math.atan2(smp.tangent.x, smp.tangent.z) + headingOff;
  forwardFromYaw(r);
  r.velocity.copy(r.forward).multiplyScalar(speed);
  r.speed = speed;
  r.trackS = smp.s;
  r._lastS = smp.s;
  r._projHint = -1;
  r.yawRate = 0;
  groundAndWalls(r, tr, SIM_DT);
  r.trackS = smp.s;
  r._lastS = smp.s;
}

// ── 1. frame-rate independence: AI-driven full race at 30 / 60 / 144 Hz ─────
{
  const tr = track('prism_boulevard');
  const L = tr.totalLength;
  const out = {};
  const runs = {};
  for (const hz of [30, 60, 144]) {
    const r = makeKart(tr);
    const st = new FixedStepper();
    let t = 0;
    let finish = null;
    let pos60 = null;
    const frames = Math.ceil(260 * hz);
    for (let f = 0; f < frames && finish == null; f++) {
      st.advance(1 / hz, (h) => {
        if (finish != null) return;
        const c = aiControl(r, tr, 0, out);
        integrateKart(r, c, h, { track: tr, rb: 1, steerSens: 1 });
        t += h;
        if (pos60 == null && t >= 60 - 1e-9) pos60 = r.position.clone();
        if (r.trackS >= LAPS * L) finish = t;
      });
    }
    runs[hz] = { finish, pos60 };
  }
  const f = [30, 60, 144].map((hz) => runs[hz].finish);
  const spread = Math.max(...f) - Math.min(...f);
  const d6030 = runs[30].pos60.distanceTo(runs[60].pos60);
  const d60144 = runs[144].pos60.distanceTo(runs[60].pos60);
  check(
    'AI full race identical at 30/60/144 Hz (finish spread <= 1 sim step, pos@60s < 1 cm)',
    f.every((x) => x != null) && spread <= SIM_DT + 1e-9 && d6030 < 0.01 && d60144 < 0.01,
    `finish ${f.map((x) => x?.toFixed(3)).join(' / ')} s, spread ${spread.toFixed(4)} s, pos@60s Δ ${d6030.toFixed(4)} / ${d60144.toFixed(4)} m`
  );
  // 3 × 4045 m at a ~58 m/s top speed: anything under ~250 s means no wall-grinding or stalls
  check('AI completes 3 laps on Prism Boulevard in < 250 s', f[1] != null && f[1] < 250, `${f[1]?.toFixed(1)} s`);
}

// ── 2. scripted keyboard input (ramped per sim step) at 30 / 60 / 144 Hz ─────
// Same test shape as baseline D5 (before: 6.4 m apart after 9 s). Key changes are
// scheduled on 1/6 s boundaries, which every tested display rate hits exactly.
{
  const tr = track('prism_boulevard');
  const script = (t) => {
    // [throttle, steerTarget]
    const seg = Math.floor(t * 6); // 1/6 s slots
    const steer = seg % 18 < 5 ? 1 : seg % 18 < 7 ? 0 : seg % 18 < 12 ? -1 : 0;
    return { throttle: seg % 30 < 27 ? 1 : 0, steer: t < 1 ? 0 : steer };
  };
  const ends = {};
  for (const hz of [30, 60, 144]) {
    const r = makeKart(tr);
    const st = new FixedStepper();
    let kb = 0;
    for (let f = 0; f < 9 * hz; f++) {
      const inp = script(f / hz); // sampled once per display frame, like the game
      st.advance(1 / hz, (h) => {
        kb = rampSteer(kb, inp.steer, h, 0.5, r.speed / (PHYSICS.maxSpeed * r.vehicle.speed));
        integrateKart(r, { steer: kb, throttle: inp.throttle }, h, { track: tr, rb: 1, steerSens: 1 });
      });
    }
    ends[hz] = { p: r.position.clone(), s: r.trackS };
  }
  const d1 = ends[30].p.distanceTo(ends[60].p);
  const d2 = ends[144].p.distanceTo(ends[60].p);
  check(
    'scripted keyboard 9 s: 30/60/144 Hz end within 5 cm (before: 6.4 m)',
    d1 < 0.05 && d2 < 0.05,
    `Δ30-60 ${d1.toFixed(4)} m, Δ144-60 ${d2.toFixed(4)} m, trackS ${[30, 60, 144].map((h) => ends[h].s.toFixed(2)).join(' / ')}`
  );
}

// ── 3. steering onset/release are eased (before: 0 → 1.60 rad/s in one frame) ─
{
  const tr = track('prism_boulevard');
  const r = makeKart(tr);
  // outside of a straight-ish stretch so 0.5 s of full lock never reaches a barrier
  placeAt(tr, r, 300, -TRACK_HALF_WIDTH * 0.6, 0, 58);
  let kb = 0;
  let maxJump = 0;
  let prevRate = 0;
  let peak = 0;
  let wall = false;
  const per = (fn, steps, track) => {
    let mx = 0;
    let prev = r.yawRate;
    for (let i = 0; i < steps; i++) {
      fn();
      const ev = integrateKart(r, { steer: kb, throttle: 1 }, SIM_DT, { track: tr, rb: 1, steerSens: 1 });
      if (ev.wallContact) wall = true;
      if (i % 2 === 1) {
        mx = Math.max(mx, Math.abs(r.yawRate - prev));
        prev = r.yawRate;
      }
      peak = Math.max(peak, Math.abs(r.yawRate));
    }
    return mx;
  };
  maxJump = per(() => (kb = rampSteer(kb, 1, SIM_DT, 0.5, 0.9)), 60);
  const maxRel = per(() => (kb = rampSteer(kb, 0, SIM_DT, 0.5, 0.9)), 60);
  check(
    'keyboard steer onset: max yaw-rate change per 1/60 s < 0.25 rad/s',
    maxJump < 0.25 && peak > 0.5 && !wall,
    `max Δ/frame ${maxJump.toFixed(3)} rad/s, peak ${peak.toFixed(2)} rad/s, wall=${wall}`
  );
  check('keyboard steer release: max yaw-rate change per 1/60 s < 0.3 rad/s', maxRel < 0.3 && !wall, `${maxRel.toFixed(3)} rad/s`);
}

// ── 4. no pirouette at a standstill ─────────────────────────────────────────
{
  const tr = track('prism_boulevard');
  const r = makeKart(tr);
  placeAt(tr, r, 300, 0, 0, 0);
  const y0 = r.yaw;
  for (let i = 0; i < 120; i++) integrateKart(r, { steer: 1, throttle: 0 }, SIM_DT, { track: tr, rb: 1 });
  check('full lock at 0 m/s for 1 s turns < 0.01 rad', Math.abs(r.yaw - y0) < 0.01, `${Math.abs(r.yaw - y0).toFixed(4)} rad`);
}

// ── 5. walls: a glancing hit slides (before: 58 → 6.5 m/s in one frame) ───────
{
  const tr = track('prism_boulevard');
  for (const deg of [10, 25]) {
    const r = makeKart(tr);
    placeAt(tr, r, 600, WALL_LIMIT - 3, (deg * Math.PI) / 180 * Math.sign(1), 58);
    // heading offset +deg turns toward +X side? choose the sign that points into the near wall
    const smp = tr.sampleAt(600);
    const intoWall = r.forward.dot(smp.side) > 0;
    if (!intoWall) placeAt(tr, r, 600, WALL_LIMIT - 3, (-deg * Math.PI) / 180, 58);
    let minSp = 99;
    let hit = false;
    for (let i = 0; i < 120; i++) {
      const ev = integrateKart(r, { steer: 0, throttle: 1 }, SIM_DT, { track: tr, rb: 1 });
      if (ev.wallContact) hit = true;
      if (hit) minSp = Math.min(minSp, r.speed);
    }
    // Coulomb scrape: a 10° hit keeps cos10°·(1−0.35·sin10°) ≈ 92 % instantly, minus drag/grip
    const keep = deg === 10 ? 0.85 : 0.7;
    check(
      `wall hit at ${deg}° / 58 m/s keeps >= ${keep * 100}% speed`,
      hit && minSp >= 58 * keep,
      `contact=${hit} min speed ${minSp.toFixed(1)} m/s, after 1 s ${r.speed.toFixed(1)} m/s, |lateral| ${Math.abs(r.lateral).toFixed(2)} <= ${WALL_LIMIT.toFixed(2)}`
    );
  }
}

// ── 6. hover + lateral are continuous (before: 2.2 g spikes, 1.68 m jumps) ──
// The kart may only feel the road's own hills: measured vertical acceleration
// must stay within the road surface's continuous curvature (v²·y'') + a margin.
function roadVertAccel(tr, v) {
  let mx = 0;
  const n = 120000;
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  for (let i = 1; i < n - 1; i++) {
    const T = (k) => (k / n) * Math.PI * 2;
    tr._curve(T(i - 1), a);
    tr._curve(T(i), b);
    tr._curve(T(i + 1), c);
    const ds = b.distanceTo(a);
    mx = Math.max(mx, (Math.abs(a.y - 2 * b.y + c.y) / (ds * ds)) * v * v);
  }
  return mx;
}
{
  for (const id of Object.keys(TRACKS)) {
    const tr = track(id);
    const r = makeKart(tr);
    placeAt(tr, r, 50, 0, 0, 58);
    const ys = [];
    let maxLatJump = 0;
    let prevLat = r.lateral;
    let vmax = 0;
    const out = {};
    for (let i = 0; i < 120 * 20; i++) {
      const c = aiControl(r, tr, 0, out);
      integrateKart(r, { ...c, throttle: 1 }, SIM_DT, { track: tr, rb: 1 });
      if (i % 2 === 1) ys.push(r.position.y);
      maxLatJump = Math.max(maxLatJump, Math.abs(r.lateral - prevLat));
      prevLat = r.lateral;
      vmax = Math.max(vmax, r.speed);
    }
    let maxAcc = 0;
    const fdt = 1 / 60;
    for (let i = 2; i < ys.length; i++) maxAcc = Math.max(maxAcc, Math.abs(ys[i] - 2 * ys[i - 1] + ys[i - 2]) / (fdt * fdt));
    const road = roadVertAccel(tr, vmax);
    const lim = road * 1.15 + 1.0;
    check(
      `${id}: hover vertical accel within the road's own curvature, lateral step < 0.15 m`,
      maxAcc <= lim && maxLatJump < 0.15,
      `max vert accel ${maxAcc.toFixed(2)} m/s² (road shape ${road.toFixed(2)} → limit ${lim.toFixed(2)}), max lateral step ${maxLatJump.toFixed(3)} m`
    );
  }
}

// ── 7. lap rule: a lap ends exactly at the start/finish line ─────────────────
{
  const L = 1000;
  check(
    'lapFromS: grid=1, line crossings tick laps, finish at LAPS·L',
    lapFromS(-30, L) === 1 && lapFromS(0, L) === 1 && lapFromS(999.9, L) === 1 && lapFromS(1000, L) === 2 && lapFromS(LAPS * L, L) === LAPS + 1,
    ''
  );
  const tr = track('volt_canyon');
  const r = makeKart(tr);
  const out = {};
  let laps = [];
  let lastLap = 1;
  let t = 0;
  let minProgressRate = Infinity;
  let sPrev = r.trackS;
  for (let i = 0; i < 120 * 260 && r.trackS < LAPS * tr.totalLength; i++) {
    const c = aiControl(r, tr, 0, out);
    integrateKart(r, c, SIM_DT, { track: tr, rb: 1 });
    t += SIM_DT;
    const lap = lapFromS(r.trackS, tr.totalLength);
    if (lap !== lastLap) {
      laps.push(t);
      lastLap = lap;
    }
    if (i % 120 === 119) {
      minProgressRate = Math.min(minProgressRate, r.trackS - sPrev);
      sPrev = r.trackS;
    }
  }
  check(
    'Volt Canyon: AI laps tick 3× and never stall (progress every second > 10 m)',
    laps.length === LAPS && minProgressRate > 10,
    `lap marks ${laps.map((x) => x.toFixed(1)).join(', ')} s; min progress/s ${minProgressRate.toFixed(1)} m`
  );
}

// ── 8. drift: predictable arc, mini-boost on release ─────────────────────────
{
  const tr = track('prism_boulevard');
  const r = makeKart(tr);
  // start on the outside so the 0.85 s arc stays clear of the barrier
  placeAt(tr, r, 300, -TRACK_HALF_WIDTH * 0.6, 0, 50);
  let started = false;
  let boost = 0;
  for (let i = 0; i < 120 * 0.85; i++) {
    const ev = integrateKart(r, { steer: 1, throttle: 1, drift: true }, SIM_DT, { track: tr, rb: 1 });
    if (ev.driftStart) started = true;
  }
  const ev = integrateKart(r, { steer: 0, throttle: 1, drift: false }, SIM_DT, { track: tr, rb: 1 });
  boost = ev.miniBoost;
  check('drift: hold Space + steer starts a drift, 0.85 s hold → mini-boost on release', started && boost > 0, `miniBoost ${boost.toFixed(2)} s`);
}

// ── 9. boost release eases speed back (before: 84 → 58 m/s in one frame) ─────
{
  const tr = track('glass_harbor');
  const r = makeKart(tr);
  placeAt(tr, r, 100, 0, 0, 40);
  r.turbine = 100;
  const out = {};
  for (let i = 0; i < 120 * 4; i++) {
    const c = aiControl(r, tr, 0, out);
    integrateKart(r, { ...c, throttle: 1, burst: true }, SIM_DT, { track: tr, rb: 1 });
  }
  const top = r.speed;
  let maxDrop = 0;
  let prev = r.speed;
  for (let i = 0; i < 120 * 2; i++) {
    const c = aiControl(r, tr, 0, out);
    integrateKart(r, { ...c, throttle: 1 }, SIM_DT, { track: tr, rb: 1 });
    if (i % 2 === 1) {
      maxDrop = Math.max(maxDrop, prev - r.speed);
      prev = r.speed;
    }
  }
  check('boost release: speed never drops > 2 m/s in one 1/60 s frame', maxDrop < 2, `boosted ${top.toFixed(1)} m/s, max drop/frame ${maxDrop.toFixed(2)} m/s`);
}

console.log(results.join('\n'));
console.log(`\ndriving.test: ${pass}/${pass + fail} passed${fail ? ` — ${fail} FAILED` : ''}`);
process.exit(fail ? 1 : 0);
