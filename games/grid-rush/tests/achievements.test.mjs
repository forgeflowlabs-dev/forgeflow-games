/* Grid Rush achievements (Node, no browser).   node games/grid-rush/tests/achievements.test.mjs   (from forgeflow-games/)
 *  - achievements.json == ACH_DEFS, row rules, no bot/AI wording, slugs unlocked in code == slugs in the json
 *  - REAL physics (runtime/drive.js) drives drift boosts; REAL track + 6 karts race 3 laps so finish place / chassis / circuit
 *    progress come from a real headless race; REAL items.js gadgets (siphon, lash, EMP, mine, veil ...); REAL battle-arena.js
 *    and grand-prix.js scoring decide Data Duel and cup results. Anything staged is labelled STUB.
 *  - the REAL ffg_achievements.js module: unlocks once, posts to the portal, local-only fallback, re-send on sign in.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { TRACKS, VEHICLES, ITEMS, LAPS, TRACK_HALF_WIDTH } from '../runtime/config.js';
import { Track } from '../runtime/track.js';
import { integrateKart, groundAndWalls, aiControl, ensureDriveState, forwardFromYaw, lapFromS, SIM_DT } from '../runtime/drive.js';
import { ItemWorld, useItem, applyStun } from '../runtime/items.js';
import { createBattle } from '../runtime/modes/battle-arena.js';
import { createGrandPrix, CUP_ORDER } from '../runtime/modes/grand-prix.js';
import { ACH_DEFS, createTracker } from '../runtime/achievements.js';
import { createAchievements } from '../runtime/ffg_achievements.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const json = JSON.parse(fs.readFileSync(path.join(root, 'achievements.json'), 'utf8'));
const POINTS = { bronze: 5, silver: 15, gold: 30, diamond: 60 };

// ---- json / defs
ok(JSON.stringify(json) === JSON.stringify(ACH_DEFS.map((d) => ({ slug: d.slug, name: d.name, description: d.description, tier: d.tier, points: POINTS[d.tier], secret: !!d.secret }))), 'achievements.json equals ACH_DEFS');
const slugs = json.map((a) => a.slug);
ok(new Set(slugs).size === slugs.length, 'slugs unique');
const tiers = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
for (const a of json) {
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug) && a.slug.length <= 64, 'slug format ' + a.slug);
  ok(a.tier in tiers && POINTS[a.tier] === a.points, 'tier/points ' + a.slug);
  ok(a.name && a.name.length <= 80 && a.description && a.description.length <= 240 && /\.$/.test(a.description), 'text ' + a.slug);
  ok(!/\b(bots?|ai|a\.i\.|cpu|computer|robots?|npc)\b/i.test(a.name + ' ' + a.description), 'no bot/AI wording ' + a.slug);
  tiers[a.tier]++;
}
ok(json.length >= 16 && json.length <= 26, 'count 16..26 (' + json.length + ')');
ok(json.filter((a) => a.secret).length >= 2 && json.filter((a) => a.secret).length <= 3, 'secret count 2..3');
ok(tiers.diamond >= 1 && tiers.diamond <= 3, 'diamond count 1..3');
console.log('tiers', JSON.stringify(tiers), 'secret', json.filter((a) => a.secret).length);
ok(Object.keys(ITEMS).length === 10 && Object.keys(TRACKS).length === 5 && Object.keys(VEHICLES).length === 6 && LAPS === 3, 'descriptions match the game: 10 gadgets / 5 circuits / 6 chassis / 3 laps');

// ---- static: slugs unlocked in code == json; game.js wires every hook
const trkSrc = fs.readFileSync(path.join(root, 'runtime/achievements.js'), 'utf8');
const used = new Set([...trkSrc.matchAll(/ach\.unlock\('([a-z0-9_]+)'\)/g)].map((m) => m[1]));
ok(JSON.stringify([...used].sort()) === JSON.stringify(slugs.slice().sort()), 'slugs unlocked in code == achievements.json (' + used.size + ')');
const gameSrc = fs.readFileSync(path.join(root, 'runtime/game.js'), 'utf8');
for (const c of ["createAchievements({ game: 'grid-rush'", 'this.ach?.raceStart(this)', 'this.ach?.step(this)', 'this.ach?.onSettled(this)', 'this.ach?.onMine(this, r, ownerId, res)',
  'if (r.isPlayer) this.ach?.onPlayerFinish(this, r)', 'this.ach?.onHazard()', 'if (r.isPlayer) this.ach?.onDrive(this, ev)', 'this.ach?.onGadget(this, racer, gadgetId, result, veilBefore)', 'this.ach?.onEndRace(this)']) {
  ok(gameSrc.includes(c), 'game.js wires ' + c);
}
// the call sites sit right after the game events they describe
ok(/this\.mode\?\.onRacerFinish\?\.\(this, r\);\s*\n\s*if \(r\.isPlayer\) this\.ach\?\.onPlayerFinish/.test(gameSrc), 'onPlayerFinish runs right after mode.onRacerFinish (Time Trial summary exists)');
ok(/this\.mode\?\.checkEnd\?\.\(this\);\s*\n\s*this\.ach\?\.onSettled/.test(gameSrc), 'onSettled runs right after mode.checkEnd (Grand Prix scored)');
ok(fs.readFileSync(path.join(root, 'runtime/modes/time-trial.js'), 'utf8').includes('this._summary = { time, prev: legacy ? null : prev, improved, legacy };'), 'time-trial summary shape the tracker reads is unchanged');

// ---- fake store (same unlock / counter semantics as the real module)
const how = {};
let mode = 'sim';
function fakeAch() {
  const earned = new Set(), counters = {}; const known = new Set(slugs);
  return {
    earned, counters,
    unlock(s) { if (!known.has(s)) throw new Error('unknown slug ' + s); if (earned.has(s)) return false; earned.add(s); how[s] = how[s] || mode; return true; },
    bump(k, n) { counters[k] = (counters[k] || 0) + (n == null ? 1 : n); return counters[k]; },
    get(k) { return counters[k] || 0; },
    setMax(k, v) { if (v > (counters[k] || 0)) counters[k] = v; return counters[k] || 0; },
  };
}

// ---- headless kart / track helpers (as tests/driving.test.mjs)
const tracks = {};
const track = (id) => (tracks[id] ||= new Track(new THREE.Scene(), TRACKS[id], { headless: true }));
function makeKart(tr, vehicleId, grid, id) {
  const r = {
    id, callsign: id.toUpperCase(), isPlayer: false, vehicle: VEHICLES[vehicleId], position: new THREE.Vector3(), velocity: new THREE.Vector3(),
    forward: new THREE.Vector3(0, 0, 1), right: new THREE.Vector3(1, 0, 0), yaw: 0, roll: 0, speed: 0, trackS: 0, lateral: 0, turbine: 45, drifting: false,
    driftDir: 0, itemCooldown: 0, stun: 0, phasing: false, phaseTimer: 0, veil: false, veilTimer: 0, overclockTimer: 0, steerInvert: 0, speedMul: 1, skill: 1,
    _bumpT: 0, vy: 0, hopY: 0, airborne: false, hopCd: 0, hazardIFrames: 0, _lastS: 0, lap: 1, lapMax: 1, finished: false, finishTime: 0, alive: true, item: null,
    progress: 0,
  };
  const pose = tr.startPose(grid, 6);
  r.position.copy(pose.pos); r.yaw = Math.atan2(pose.tangent.x, pose.tangent.z);
  ensureDriveState(r); forwardFromYaw(r);
  const L = tr.totalLength; r._lastS = ((pose.s % L) + L) % L;
  groundAndWalls(r, tr, SIM_DT); r.trackS = pose.s; r._lastS = ((pose.s % L) + L) % L;
  return r;
}
function placeAt(tr, r, s, lateral, speed) {
  const smp = tr.sampleAt(s);
  r.position.copy(smp.pos).addScaledVector(smp.side, lateral); r.yaw = Math.atan2(smp.tangent.x, smp.tangent.z); forwardFromYaw(r);
  r.velocity.copy(r.forward).multiplyScalar(speed); r.speed = speed; r.trackS = smp.s; r._lastS = smp.s; r._projHint = -1; r.yawRate = 0;
  groundAndWalls(r, tr, SIM_DT); r.trackS = smp.s; r._lastS = smp.s;
}
const rankOf = (racers) => [...racers].sort((a, b) => (a.finished && b.finished ? a.finishTime - b.finishTime : a.finished ? -1 : b.finished ? 1 : b.progress - a.progress));
function fakeGame(racers, player, extra = {}) {
  const g = { racers, player, finishedOrder: [], mode: null, phase: 'racing', trackId: 'prism_boulevard', vehicleId: player.vehicle.id, track: { def: TRACKS.prism_boulevard }, ...extra };
  g.placeOf = (r) => rankOf(g.racers).indexOf(r) + 1;
  return g;
}

// 1) REAL drive.js: drift boosts reach the tracker through the same ev object game.js passes it
{
  const ach = fakeAch(); const t = createTracker(ach);
  const tr = track('prism_boulevard');
  const k = makeKart(tr, 'prism', 0, 'local'); const g = fakeGame([k], k);
  t.raceStart(g);
  const s0 = 300, steerK = 1;
  const drift = (holdSec) => {
    placeAt(tr, k, s0, TRACK_HALF_WIDTH * 0.6, 50);
    for (let i = 0; i < 120 * holdSec; i++) t.onDrive(g, integrateKart(k, { steer: 1, throttle: 1, drift: true }, SIM_DT, { track: tr, rb: 1 }));
    const ev = integrateKart(k, { steer: 0, throttle: 1, drift: false }, SIM_DT, { track: tr, rb: 1 });
    t.onDrive(g, ev);
    return ev.miniBoost;
  };
  const b0 = drift(0.4);
  ok(b0 === 0 && !ach.earned.has('first_drift'), 'quiet: a drift released before the first tier gives no boost and no achievement (boost ' + b0 + ')');
  const b1 = drift(0.85);
  ok(b1 > 0 && b1 < 0.8 && ach.earned.has('first_drift') && !ach.earned.has('ultra_drift'), 'DRIVEN (real drive.js): first_drift on a short boost, ultra_drift quiet (boost ' + b1.toFixed(2) + ')');
  const b2 = drift(1.75);
  ok(b2 > 0.8 && ach.earned.has('ultra_drift'), 'DRIVEN (real drive.js): ultra_drift on a long drift (boost ' + b2.toFixed(2) + ')');
  // 2 boosts so far; 9 more = 11 -> still quiet, the 12th fires
  for (let i = 0; i < 9; i++) drift(0.85);
  ok(!ach.earned.has('drift_12'), 'quiet: drift_12 at 11 boosts');
  drift(0.85);
  ok(ach.earned.has('drift_12'), 'DRIVEN (real drive.js): drift_12 on the 12th boost in one race');
  // a new race resets the per-race drift count
  const a2 = fakeAch(); const t2 = createTracker(a2); t2.raceStart(g);
  for (let i = 0; i < 11; i++) t2.onDrive(g, { miniBoost: 0.55 });
  t2.raceStart(g); t2.onDrive(g, { miniBoost: 0.55 });
  ok(!a2.earned.has('drift_12'), 'quiet: drift_12 counts per race (11 + new race + 1 is not 12)');
}

// 2) REAL headless races: 6 karts on the real track; every kart is "the player" for its own tracker (same race, six viewpoints)
const raceAch = fakeAch();
{
  const vids = Object.keys(VEHICLES);
  for (const trackId of Object.keys(TRACKS)) {
    const tr = track(trackId);
    const karts = vids.map((v, i) => makeKart(tr, v, i, 'k' + i));
    const finishedOrder = [];
    const views = karts.map((k) => {
      const g = fakeGame(karts, k, { finishedOrder, trackId, track: { def: TRACKS[trackId] } });
      const t = createTracker(raceAch); t.raceStart(g);
      return { g, t, done: false };
    });
    const out = {}; let T = 0;
    for (let i = 0; i < 120 * 400 && finishedOrder.length < karts.length; i++) {
      for (const k of karts) {
        if (k.finished) continue;
        const c = aiControl(k, tr, 0, out);
        integrateKart(k, c, SIM_DT, { track: tr, rb: 1 });
        k.progress = k.trackS;
        const lap = lapFromS(k.trackS, tr.totalLength);
        if (lap > (k.lapMax || 1)) k.lapMax = lap;
        if (lap > LAPS) { k.finished = true; k.finishTime = T; finishedOrder.push(k.id); }
      }
      T += SIM_DT;
      for (const v of views) {
        v.t.step(v.g);
        if (v.g.player.finished && !v.done) { v.done = true; v.t.onPlayerFinish(v.g, v.g.player); }
      }
    }
    ok(finishedOrder.length === karts.length, trackId + ': all six karts finish 3 laps headlessly (' + finishedOrder.length + ')');
  }
  console.log('after 5 real races x 6 viewpoints: races counter', raceAch.get('races'));
  for (const s of ['first_finish', 'podium', 'win_race', 'scenic', 'clean_race', 'races_10', 'all_circuits', 'all_chassis']) ok(raceAch.earned.has(s), 'DRIVEN (real race): ' + s);
}

// 3) STUB: wire_to_wire needs a kart that led at every lap line; staged place sequence, with the negative cases
mode = 'stub';
{
  const run = (leads) => {
    const ach = fakeAch(); const t = createTracker(ach);
    const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local'); const rival = makeKart(tr, 'volt', 1, 'k1');
    const g = fakeGame([me, rival], me); let idx = 0;
    t.raceStart(g);
    for (let lap = 2; lap <= LAPS; lap++) {                     // crossing line 1 and line 2
      me.lapMax = lap; me.progress = leads[idx] ? 100 : 10; rival.progress = 50; idx++;
      t.step(g);
    }
    const first = leads[idx];
    me.finished = true; me.finishTime = 90; rival.finished = !first; rival.finishTime = 80;
    g.finishedOrder = first ? ['local'] : ['k1', 'local'];
    t.onPlayerFinish(g, me);
    return ach;
  };
  ok(run([true, true, true]).earned.has('wire_to_wire'), 'STUB: wire_to_wire fires when first at both lap lines and at the flag');
  ok(!run([true, false, true]).earned.has('wire_to_wire'), 'quiet: wire_to_wire when the lead was lost at a lap line');
  const lost = run([true, true, false]);
  ok(!lost.earned.has('wire_to_wire') && !lost.earned.has('win_race'), 'quiet: wire_to_wire / win_race when not first at the flag');
}

// 4) REAL items.js gadgets through the tracker: every gadget, siphon, veil, hits on the player, mines
mode = 'sim';
{
  const tr = track('prism_boulevard');
  const mk = (id, vid, s) => { const k = makeKart(tr, vid, 0, id); placeAt(tr, k, s, 0, 30); return k; };
  const me = mk('local', 'prism', 400), foe = mk('k1', 'volt', 392), lead = mk('k2', 'echo', 410);
  const racers = [me, foe, lead];
  for (const r of racers) r.progress = r.trackS;
  const g = fakeGame(racers, me);
  const world = new ItemWorld(new THREE.Scene());
  const place = (x) => g.placeOf(x);
  const use = (t, racer, id) => {
    racer.item = id; racer.itemCooldown = 0;
    const veilBefore = !!g.player.veil;
    const res = useItem(racer, racers, world, tr, place);
    t.onGadget(g, racer, id, res, veilBefore);
    return res;
  };
  // 4a) the player's Volt Lash hits the kart ahead -> first_gadget + gadget_hit
  const ach = fakeAch(); const t = createTracker(ach); t.raceStart(g);
  ok(!ach.earned.has('first_gadget') && !ach.earned.has('gadget_hit'), 'quiet: nothing before the player uses a gadget');
  const lashRes = use(t, me, 'volt_lash');
  ok(lashRes.events.some((e) => e.kind === 'hit' && e.by === 'local'), 'items.js: Volt Lash hits the kart ahead');
  ok(ach.earned.has('first_gadget') && ach.earned.has('gadget_hit'), 'DRIVEN (real items.js): first_gadget + gadget_hit');
  // 4b) all ten gadgets
  const a2 = fakeAch(); const t2 = createTracker(a2); t2.raceStart(g);
  const ids = Object.keys(ITEMS);
  ids.forEach((id, i) => {
    me.veil = false;
    use(t2, me, id);
    ok(i === ids.length - 1 || !a2.earned.has('gadgets_10'), 'quiet: gadgets_10 before the tenth distinct gadget (' + id + ')');
  });
  ok(a2.earned.has('gadgets_10'), 'DRIVEN (real items.js): gadgets_10 after all ten gadgets');
  const a3 = fakeAch(); const t3 = createTracker(a3); t3.raceStart(g);
  for (let i = 0; i < 4; i++) use(t3, me, 'overclock');
  ok(!a3.earned.has('gadgets_10'), 'quiet: gadgets_10 does not fire for the same gadget used repeatedly');
  // 4c) Data Siphon steals a rival's gadget
  for (const r of racers) { r.item = null; r.veil = false; r.stun = 0; r.phasing = false; r.phaseTimer = 0; }
  placeAt(tr, me, 400, 0, 30); placeAt(tr, foe, 400, 3, 30); placeAt(tr, lead, 410, 0, 30); foe.item = 'overclock';
  const sip = fakeAch(); const ts = createTracker(sip); ts.raceStart(g);
  use(ts, me, 'data_siphon');
  ok(me.item === 'overclock' && sip.earned.has('siphon'), 'DRIVEN (real items.js): siphon on a successful steal');
  const sip2 = fakeAch(); const ts2 = createTracker(sip2); ts2.raceStart(g);
  for (const r of racers) r.item = null;
  use(ts2, me, 'data_siphon');
  ok(!sip2.earned.has('siphon'), 'quiet: siphon with nothing to steal');
  // 4d) a rival's EMP Bloom on the player -> the race is not clean; with a Static Veil up -> veil_block
  const hit = fakeAch(); const th = createTracker(hit); th.raceStart(g);
  for (const r of racers) { r.item = null; r.veil = false; r.stun = 0; r.phasing = false; r.phaseTimer = 0; }
  placeAt(tr, me, 400, 0, 30); placeAt(tr, foe, 402, 2, 30);
  const rr = use(th, foe, 'emp_bloom');
  ok(rr.events.some((e) => e.kind === 'hit' && e.to === 'local'), 'items.js: EMP Bloom hits the player');
  me.finished = true; g.finishedOrder = ['k2', 'k1', 'local']; th.onPlayerFinish(g, me); me.finished = false;
  ok(!hit.earned.has('clean_race') && hit.earned.has('first_finish'), 'DRIVEN (real items.js): clean_race quiet after a gadget hit on the player');
  const vb = fakeAch(); const tv = createTracker(vb); tv.raceStart(g);
  for (const r of racers) { r.item = null; r.stun = 0; }
  me.veil = true; me.veilTimer = 8;
  use(tv, foe, 'emp_bloom');
  ok(!me.veil && vb.earned.has('veil_block'), 'DRIVEN (real items.js): veil_block when a Static Veil absorbs a rival gadget');
  const vq = fakeAch(); const tq = createTracker(vq); tq.raceStart(g);
  me.veil = true; tq.onGadget(g, foe, 'overclock', { events: [] }, true);
  ok(!vq.earned.has('veil_block'), 'quiet: veil_block when the veil is still up after a rival gadget');
  me.veil = false;
  // 4e) Pulse Mine, exactly as game.js runs it (applyStun then tracker.onMine)
  const runMine = (tt, victim, owner) => {
    world.clear();
    world.spawnMine(victim.position.clone(), owner);
    for (let i = 0; i < 40; i++) world.update(0.05, racers, (r, kind, ownerId) => { const res = applyStun(r, 1.0, 0.45); tt.onMine(g, r, ownerId, res); });
  };
  for (const r of racers) { r.finished = false; r.stun = 0; r.phasing = false; r.veil = false; }
  placeAt(tr, me, 300, 0, 0); placeAt(tr, foe, 405, 0, 0); placeAt(tr, lead, 470, 0, 0);
  const mn = fakeAch(); const tm = createTracker(mn); tm.raceStart(g);
  runMine(tm, foe, 'local');
  ok(mn.earned.has('gadget_hit'), "DRIVEN (real items.js): gadget_hit from the player's Pulse Mine on a rival");
  const mn2 = fakeAch(); const tm2 = createTracker(mn2); tm2.raceStart(g);
  placeAt(tr, me, 405, 0, 0); placeAt(tr, foe, 300, 0, 0);
  runMine(tm2, me, 'k1');
  ok(!mn2.earned.has('gadget_hit'), "quiet: a rival's mine on the player is not a hit by the player");
  me.finished = true; g.finishedOrder = ['k1', 'k2', 'local']; tm2.onPlayerFinish(g, me); me.finished = false;
  ok(!mn2.earned.has('clean_race'), 'DRIVEN (real items.js): clean_race quiet after taking a mine');
  const mn3 = fakeAch(); const tm3 = createTracker(mn3); tm3.raceStart(g);
  me.veil = true; me.stun = 0; placeAt(tr, me, 405, 0, 0);
  runMine(tm3, me, 'k1');
  ok(mn3.earned.has('veil_block'), 'DRIVEN (real items.js): veil_block when a Static Veil blocks a mine');
  me.veil = false;
  // hazard impact
  const hz = fakeAch(); const thz = createTracker(hz); thz.raceStart(g); thz.onHazard();
  me.finished = true; g.finishedOrder = ['k1', 'k2', 'local']; thz.onPlayerFinish(g, me); me.finished = false;
  ok(hz.earned.has('first_finish') && !hz.earned.has('clean_race'), 'quiet: clean_race after a hazard impact');
}

// 5) Time Trial: ghost beaten / not beaten (mode summary exactly as time-trial.js builds it)
mode = 'stub';
{
  const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local');
  const run = (summary) => {
    const ach = fakeAch(); const t = createTracker(ach);
    const g = fakeGame([me], me, { mode: { id: 'time_trial', _summary: summary }, finishedOrder: ['local'] });
    t.raceStart(g); t.onPlayerFinish(g, me); return ach;
  };
  const beat = run({ time: 60, prev: 70, improved: true, legacy: false });
  ok(beat.earned.has('first_trial') && beat.earned.has('beat_ghost') && !beat.earned.has('first_finish') && !beat.earned.has('win_race'), 'STUB (summary shape verified statically): beat_ghost + first_trial; a Time Trial is not a race win');
  ok(!run({ time: 80, prev: 70, improved: false, legacy: false }).earned.has('beat_ghost'), 'quiet: beat_ghost when slower than the ghost');
  ok(!run({ time: 60, prev: null, improved: true, legacy: false }).earned.has('beat_ghost'), 'quiet: beat_ghost on the first run (no ghost to beat)');
}

// 6) REAL battle-arena.js: the Data Duel is decided by its own rules, then the tracker reads the winner
mode = 'sim';
{
  const tr = track('prism_boulevard');
  const racers = Array.from({ length: 6 }, (_, i) => makeKart(tr, Object.keys(VEHICLES)[i], i, i === 0 ? 'local' : 'k' + i));
  racers[0].isPlayer = true;
  const noop = () => {};
  const game = { racers, player: racers[0], battleRules: 'survival', raceTime: 10, finishedOrder: [], phase: 'racing', fx: { burst: noop, empRing: noop, addShake: noop }, sfx: { hit: noop }, flashToast: noop };
  game.placeOf = (r) => racers.indexOf(r) + 1;
  const duel = (playerWins) => {
    const ach = fakeAch(); const t = createTracker(ach);
    const mo = createBattle(); mo.rules = 'survival';
    for (const r of racers) { mo._initRacer(r); r.spawnGrace = 0; }
    game.mode = mo; t.raceStart(game);
    const survivor = playerWins ? racers[0] : racers[1];
    for (const v of racers) { if (v === survivor) continue; for (let i = 0; i < 3; i++) mo.onGadgetHit(game, v, survivor.id, 'pulse_mine'); }
    ok(mo.isOver(game) === true && mo.winner === survivor, 'battle-arena.js: last standing wins the duel (' + survivor.id + ')');
    t.onEndRace(game);
    return ach;
  };
  const w = duel(true);
  ok(w.earned.has('first_duel') && w.earned.has('duel_win'), 'DRIVEN (real battle-arena.js): first_duel + duel_win');
  const l = duel(false);
  ok(l.earned.has('first_duel') && !l.earned.has('duel_win'), 'quiet: duel_win when a rival wins the duel');
}

// 7) REAL grand-prix.js scoring -> cup_done / cup_champion / perfect_cup, and the quiet cases
{
  const noopEl = () => ({ textContent: '', innerHTML: '', classList: { add() {}, remove() {} } });
  const cup = (winsForPlayer) => {
    const ach = fakeAch(); const t = createTracker(ach);
    const tr = track('prism_boulevard');
    const racers = Array.from({ length: 6 }, (_, i) => makeKart(tr, Object.keys(VEHICLES)[i], i, i === 0 ? 'local' : 'bot-' + (i - 1)));
    racers[0].isPlayer = true;
    const g = fakeGame(racers, racers[0], { els: { results: { classList: { add() {} } } } });
    const mo = createGrandPrix();
    mo.series = { order: CUP_ORDER.slice(), index: 0, points: {}, names: {}, vehicles: {}, wins: {}, lastRank: {}, lastAward: {}, scored: false };
    mo._overlay = { querySelector: noopEl, classList: { add() {}, remove() {} } };
    g.mode = mo;
    for (let race = 0; race < CUP_ORDER.length; race++) {
      mo.series.index = race; mo.series.scored = false;
      const order = race < winsForPlayer ? racers.slice() : [racers[1], racers[2], ...racers.filter((r) => r !== racers[1] && r !== racers[2])];
      g.finishedOrder = order.map((r) => r.id);
      for (const r of racers) { r.finished = true; r.finishTime = order.indexOf(r); r.progress = 1e9 - r.finishTime; }
      t.raceStart(g);
      mo.checkEnd(g);
      t.onSettled(g);
    }
    return ach;
  };
  const perfect = cup(5);
  ok(perfect.earned.has('cup_done') && perfect.earned.has('cup_champion') && perfect.earned.has('perfect_cup'), 'DRIVEN (real grand-prix.js scoring): cup_done + cup_champion + perfect_cup after winning all five');
  const four = cup(4);
  ok(four.earned.has('cup_done') && four.earned.has('cup_champion') && !four.earned.has('perfect_cup'), 'DRIVEN (real grand-prix.js): four wins = champion but not a perfect cup');
  const none = cup(0);
  ok(none.earned.has('cup_done') && !none.earned.has('cup_champion') && !none.earned.has('perfect_cup'), 'quiet: cup_champion / perfect_cup when the player never wins a race');
  // mid-cup standings never complete the cup
  const mid = fakeAch(); const tmid = createTracker(mid); const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local');
  const gm = fakeGame([me], me, { mode: { id: 'grand_prix', series: { order: CUP_ORDER.slice(), index: 2, scored: true, wins: { local: 2 } }, _standings: () => [{ id: 'local' }] } });
  tmid.raceStart(gm); tmid.onSettled(gm);
  ok(mid.earned.size === 0, 'quiet: cup achievements do not fire after race 3 of 5');
}

// 8) Online: a win needs a second human in the room; finishing counts either way
mode = 'stub';
{
  const run = (roster, place) => {
    const ach = fakeAch(); const t = createTracker(ach);
    const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local'); const rivals = [1, 2, 3].map((i) => makeKart(tr, 'volt', i, 'k' + i));
    const g = fakeGame([me, ...rivals], me, { mode: { id: 'online', roster } });
    const order = rivals.map((r) => r.id); order.splice(place - 1, 0, 'local'); g.finishedOrder = order;
    t.raceStart(g); me.finished = true; t.onPlayerFinish(g, me); return ach;
  };
  const w = run([{ slot: 0 }, { slot: 1 }], 1);
  ok(w.earned.has('online_race') && w.earned.has('online_win') && w.earned.has('win_race'), 'STUB (real finish path, staged room): online_race + online_win with a second player in the room');
  ok(run([{ slot: 0 }], 1).earned.has('online_race') && !run([{ slot: 0 }], 1).earned.has('online_win'), 'quiet: online_win when you are alone in the room');
  ok(!run([{ slot: 0 }, { slot: 1 }], 2).earned.has('online_win'), 'quiet: online_win when you finish second');
  const quick = fakeAch(); const tq = createTracker(quick); const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local');
  const gq = fakeGame([me, makeKart(tr, 'volt', 1, 'k1')], me, { finishedOrder: ['local', 'k1'] }); tq.raceStart(gq); me.finished = true; tq.onPlayerFinish(gq, me);
  ok(!quick.earned.has('online_race') && !quick.earned.has('online_win'), 'quiet: online achievements in a normal race');
}

// every slug was exercised
for (const s of slugs) ok(how[s] != null, 'slug can unlock: ' + s);

// ---- the REAL achievements module: idempotent, portal message, local-only fallback, re-send on sign in, old saves
{
  const store = new Map(); const posts = []; const handlers = [];
  const el = () => ({ style: {}, children: [{}, {}, {}], setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(v) {}, isConnected: true });
  globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)) };
  store.set('gridrush_callsign', 'KEEPME'); store.set('gridrush_tt_records', '{"prism_boulevard":71.2}');   // existing published save keys
  globalThis.document = { createElement: el, getElementById: () => null, body: { appendChild() {} } };
  globalThis.requestAnimationFrame = (f) => f();
  const win = { addEventListener: (t, h) => handlers.push(h), removeEventListener() {}, parent: { postMessage: (m) => posts.push(m) } };
  globalThis.window = win;
  const real = createAchievements({ game: 'grid-rush', defs: ACH_DEFS });
  const rt = createTracker(real);
  const tr = track('prism_boulevard'); const me = makeKart(tr, 'prism', 0, 'local'); const g = fakeGame([me, makeKart(tr, 'volt', 1, 'k1')], me, { finishedOrder: ['local', 'k1'] });
  rt.raceStart(g); me.finished = true; rt.onPlayerFinish(g, me);
  ok(real.has('first_finish') && real.has('win_race'), 'real module + tracker: a finished race unlocks first_finish / win_race');
  const n = posts.filter((m) => m.type === 'forgeflow:achievement').length;
  ok(real.unlock('first_finish') === false && posts.filter((m) => m.type === 'forgeflow:achievement').length === n, 'real module: an achievement unlocks once (no second post)');
  ok(posts.some((m) => m.type === 'forgeflow:achievement' && m.achievementSlug === 'win_race'), 'real module: posts forgeflow:achievement to the portal');
  ok(store.has('ffg_ach_grid-rush') && store.get('gridrush_callsign') === 'KEEPME' && store.get('gridrush_tt_records') === '{"prism_boulevard":71.2}', 'progress stored under the NEW key; callsign + Time Trial records untouched');
  win.parent = win; posts.length = 0;
  const solo = createAchievements({ game: 'grid-rush-local', defs: ACH_DEFS });
  ok(solo.unlock('first_drift') && solo.has('first_drift') && posts.length === 0, 'local-only fallback outside the portal (no post, still remembered)');
  win.parent = { postMessage: (m) => posts.push(m) };
  const guest = createAchievements({ game: 'grid-rush-guest', defs: ACH_DEFS });
  guest.unlock('first_gadget'); posts.length = 0;
  for (const h of handlers) h({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(posts.some((m) => m.type === 'forgeflow:achievement' && m.achievementSlug === 'first_gadget'), 'earned as a guest -> re-sent when the player signs in');
  store.set('ffg_ach_grid-rush-old', JSON.stringify({ earned: { first_finish: 1 }, extra: 1 }));
  ok(createAchievements({ game: 'grid-rush-old', defs: ACH_DEFS }).has('first_finish'), 'existing progress loads');
}

console.log('how each slug was exercised:', JSON.stringify(how));
console.log(fail ? `grid-rush achievements: ${fail} FAILED (${pass} passed)` : `grid-rush achievements: ALL PASSED (${pass} checks, ${json.length} slugs)`);
process.exit(fail ? 1 : 0);
