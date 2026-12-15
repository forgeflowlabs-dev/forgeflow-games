/**
 * SIDE OUT selftest — no canvas required.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath, pathToFileURL } from 'url';
import { spawnSync } from 'child_process';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
let fails = 0;
function ok(m) {
  console.log('OK ', m);
}
function fail(m) {
  console.error('FAIL', m);
  fails++;
}

const files = [
  'index.html',
  'game_meta.json',
  'AGENTS.md',
  'styles/main.css',
  'runtime/main.js',
  'runtime/game.js',
  'runtime/config.js',
  'runtime/sim.js',
  'runtime/input.js',
  'runtime/render.js',
  'runtime/audio.js',
  'runtime/ui.js',
  'runtime/net/edgenet.js',
  'runtime/net/ffg_netplay.js',
  'assets/ui/thumbnail.jpg',
  'assets/audio/music.mp3',
  'assets/fx/spark.png',
];

for (const f of files) {
  if (fs.existsSync(path.join(__dirname, f))) ok(`exists ${f}`);
  else fail(`missing ${f}`);
}

const checkList = [
  'runtime/config.js',
  'runtime/sim.js',
  'runtime/input.js',
  'runtime/render.js',
  'runtime/audio.js',
  'runtime/ui.js',
  'runtime/game.js',
  'runtime/main.js',
  'runtime/net/edgenet.js',
  'runtime/net/ffg_netplay.js',
];
for (const f of checkList) {
  const r = spawnSync(process.execPath, ['--check', path.join(__dirname, f)], { encoding: 'utf8' });
  if (r.status === 0) ok(`node --check ${f}`);
  else fail(`syntax ${f}: ${r.stderr || r.stdout}`);
}

const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
if (html.includes('runtime/main.js') && html.includes('btn-solo')) ok('index module boot');
else fail('index boot broken');
if (html.includes('Edge Keeper') && html.includes('btn-host') && !html.includes('SIDE OUT')) ok('Edge Keeper branding');
else fail('index still says SIDE OUT or missing host');
if (html.includes('btn-arena') && html.includes('btn-local') && html.includes('data-kind="spin"')) ok('modes + sabotage UI');
else fail('modes UI missing');

const css = fs.readFileSync(path.join(__dirname, 'styles/main.css'), 'utf8');
if (css.includes('--bg: #04080a') && css.includes('--glow: #6cffa8')) ok('phosphor palette');
else fail('palette missing');

const simUrl = pathToFileURL(path.join(__dirname, 'runtime/sim.js')).href;
const { createMatch, stepMatch, polygonVerts, closestOnSegment, canPlaceAt, padModOf, edgeGeom, ballFloor, bounceOffNormal, dot } = await import(simUrl);
const cfgUrl = pathToFileURL(path.join(__dirname, 'runtime/config.js')).href;
const { CACHE_PRIZES, CACHE_TRAPS, CFG } = await import(cfgUrl);

const poly = polygonVerts(8, 200);
if (poly.length === 8) ok('octagon verts');
else fail('octagon verts');

const c = closestOnSegment({ x: 0, y: 0 }, { x: -10, y: 10 }, { x: 10, y: 10 });
if (Math.abs(c.t - 0.5) < 0.01) ok('closestOnSegment mid');
else fail(`closestOnSegment ${c.t}`);

const st = createMatch({ seats: 8, humans: 1, seed: 42, youName: 'TEST' });
if (st.players.length === 8 && st.players[0].lives === 2 && st.verts.length === 8) ok('classic match boot');
else fail('classic match boot');

const rost = createMatch({
  seats: 8,
  roster: [
    { name: 'ANN', netId: 'a' },
    { name: 'BOB', netId: 'b' },
  ],
  youId: 1,
});
if (
  rost.youId === 1 &&
  rost.players[0].human &&
  rost.players[1].human &&
  rost.players[0].name === 'ANN' &&
  !rost.players[2].human &&
  rost.p2Id === -1
) ok('online roster seats');
else fail(`roster you=${rost.youId} names=${rost.players.map((p) => p.name + ':' + p.human)}`);

st.phase = 'play';
st.countdown = 0;
for (let i = 0; i < 240; i++) {
  stepMatch(st, { paddleT: 0.5, paddleDelta: 0 }, 1 / 30);
  if (st.phase === 'over') break;
}
if (st.clock > 1 && (st.balls.length > 0 || st.serveIn > 0 || st.phase === 'over')) ok('sim steps with balls or resolve');
else fail(`sim idle clock=${st.clock} balls=${st.balls.length} phase=${st.phase}`);

const st2 = createMatch({ seats: 8, humans: 1, seed: 99 });
st2.phase = 'play';
st2.players[3].lives = 0;
st2.players[3].dead = true;
st2.players[5].lives = 0;
st2.players[5].dead = true;
const { rebuildArena } = await import(simUrl);
rebuildArena(st2, false);
if (st2.verts.length === 6 && st2.alive === 6) ok('shatter closes to hexagon');
else fail(`shatter sides=${st2.verts.length} alive=${st2.alive}`);

st2.players.filter((p) => !p.dead).slice(2).forEach((p) => {
  p.dead = true;
  p.lives = 0;
});
rebuildArena(st2, false);
if (st2.verts.length === 4 && st2.edgeOwners.filter((o) => o === 'dead').length === 2) ok('duel is a rectangle with two dead walls');
else fail(`duel verts=${st2.verts.length} owners=${st2.edgeOwners}`);

const st20 = createMatch({ seats: 20, humans: 1, seed: 1 });
if (st20.mode === 'arena' && st20.players.length === 20 && st20.verts.length === 20) ok('arena 20 ring');
else fail('arena 20');
if (st20.coreR > 40 && st20.caches && st20.caches.slots.length === 4) ok('arena core caches');
else fail(`arena core caches coreR=${st20.coreR} slots=${st20.caches && st20.caches.slots.length}`);
if (st20.coreR < st20.drawR * 0.42) ok(`arena core not oversized coreR=${st20.coreR.toFixed(1)} drawR=${st20.drawR.toFixed(1)}`);
else fail(`arena core too large coreR=${st20.coreR} drawR=${st20.drawR} frac=${st20.coreR / st20.drawR}`);
if (st20.drawR > st20.baseRadius) ok('arena grows radius');
else fail(`arena radius draw=${st20.drawR} base=${st20.baseRadius}`);
if (ballFloor(st20) >= 4) ok(`arena 20 ball floor ${ballFloor(st20)}`);
else fail(`arena 20 ball floor ${ballFloor(st20)}`);

const p0 = st20.players[0];
p0.padMul = CFG.wideK;
p0.padUntil = 99;
if (Math.abs(padModOf(st20, p0) - CFG.wideK) < 0.001) ok('wide paddle mod');
else fail('wide paddle mod');
p0.padUntil = 0;
if (padModOf(st20, p0) === 1) ok('wide expires to 1');
else fail('wide expire');

if (CACHE_PRIZES.join() === 'surge,wide,split' && CACHE_TRAPS.join() === 'shrink,marked,salvo') ok('cache kinds match published ring');
else fail('cache kinds');
if (!CACHE_PRIZES.includes('magnet') && !CACHE_TRAPS.includes('magnet')) ok('no magnet pickup (well is sabotage)');
else fail('unexpected magnet pickup');

const music = path.join(__dirname, 'assets/audio/music.mp3');
if (fs.existsSync(music) && fs.statSync(music).size > 10000) ok('music bed exists');
else fail('music bed missing');
for (const fx of ['spark.png', 'flare.png', 'star.png', 'glow.png']) {
  if (fs.existsSync(path.join(__dirname, 'assets/fx', fx))) ok(`fx ${fx}`);
  else fail(`missing fx ${fx}`);
}

const hitM = createMatch({ seats: 8, humans: 1, seed: 3 });
hitM.phase = 'play';
hitM.countdown = 0;
hitM.balls = [];
const youP = hitM.players[0];
youP.paddleT = 0.5;
youP.edge = 0;
const eg = edgeGeom(hitM.verts, 0);
hitM.balls.push({
  x: eg.mid.x + eg.inward.x * 40,
  y: eg.mid.y + eg.inward.y * 40,
  vx: eg.outward.x * 220,
  vy: eg.outward.y * 220,
  spin: 0,
  color: '#fff',
  lastHit: -1,
  trail: [],
  r: CFG.ballR,
  mul: 1,
  past: 0,
  hits: 0,
});
let sawHit = false;
for (let i = 0; i < 40; i++) {
  stepMatch(hitM, { paddleT: 0.5 }, 1 / 60);
  if (hitM.events.some((e) => e.type === 'hit' && e.id === 0)) { sawHit = true; break; }
  if (hitM.balls.length === 0) break;
}
if (sawHit) ok('paddle face catch');
else fail('paddle face catch missed');

function firePaddleHit(seats, paddleT, hitT) {
  const m = createMatch({ seats, humans: 1, seed: 7 });
  m.phase = 'play';
  m.countdown = 0;
  m.balls = [];
  m.serveIn = 99;
  const you = m.players[0];
  you.paddleT = paddleT;
  you.paddleVel = 0;
  const e = edgeGeom(m.verts, you.edge);
  const pt = { x: e.a.x + (e.b.x - e.a.x) * hitT, y: e.a.y + (e.b.y - e.a.y) * hitT };
  const face = CFG.paddleThick + CFG.ballR + 8;
  m.balls.push({
    x: pt.x + e.inward.x * face,
    y: pt.y + e.inward.y * face,
    vx: e.outward.x * 240,
    vy: e.outward.y * 240,
    spin: 0,
    color: '#fff',
    lastHit: -1,
    trail: [],
    r: CFG.ballR,
    mul: 1,
    past: 0,
    hits: 0,
    warpLock: 0,
  });
  for (let i = 0; i < 50; i++) {
    stepMatch(m, { paddleT }, 1 / 120);
    if (m.events.some((ev) => ev.type === 'hit' && ev.id === 0) && m.balls[0]) {
      const b = m.balls[0];
      return {
        e,
        vx: b.vx,
        vy: b.vy,
        alongT: b.vx * e.tangent.x + b.vy * e.tangent.y,
        alongIn: b.vx * e.inward.x + b.vy * e.inward.y,
      };
    }
    if (!m.balls.length) return null;
  }
  return null;
}

const padHalfT = CFG.paddleFrac.classic / 2;
const leftHit = firePaddleHit(8, 0.5, 0.5 + padHalfT * 0.85);
const rightHit = firePaddleHit(8, 0.5, 0.5 - padHalfT * 0.85);
const midHit = firePaddleHit(8, 0.5, 0.5);
if (leftHit && leftHit.vx < -40 && leftHit.alongT > 20) ok(`octagon left-end flies left vx=${leftHit.vx.toFixed(1)}`);
else fail(`octagon left-end not left vx=${leftHit && leftHit.vx} alongT=${leftHit && leftHit.alongT}`);
if (rightHit && rightHit.vx > 40 && rightHit.alongT < -20) ok(`octagon right-end flies right vx=${rightHit.vx.toFixed(1)}`);
else fail(`octagon right-end not right vx=${rightHit && rightHit.vx} alongT=${rightHit && rightHit.alongT}`);
if (midHit && Math.abs(midHit.alongT) < 25 && midHit.alongIn > 80) ok('octagon center leaves along inward');
else fail(`octagon center steer alongT=${midHit && midHit.alongT} alongIn=${midHit && midHit.alongIn}`);

{
  const m = createMatch({ seats: 8, humans: 1, seed: 8 });
  m.players.forEach((p) => {
    if (p.id > 1) {
      p.dead = true;
      p.lives = 0;
    }
  });
  rebuildArena(m, false);
  m.phase = 'play';
  m.countdown = 0;
  m.balls = [];
  m.serveIn = 99;
  const you = m.players[0];
  you.paddleT = 0.5;
  you.paddleVel = 0;
  const e = edgeGeom(m.verts, you.edge);
  const hitT = 0.5 - padHalfT * 0.85;
  const pt = { x: e.a.x + (e.b.x - e.a.x) * hitT, y: e.a.y + (e.b.y - e.a.y) * hitT };
  const face = CFG.paddleThick + CFG.ballR + 8;
  m.balls.push({
    x: pt.x + e.inward.x * face,
    y: pt.y + e.inward.y * face,
    vx: e.outward.x * 240,
    vy: e.outward.y * 240,
    spin: 0,
    color: '#fff',
    lastHit: -1,
    trail: [],
    r: CFG.ballR,
    mul: 1,
    past: 0,
    hits: 0,
    warpLock: 0,
  });
  let duel = null;
  for (let i = 0; i < 50; i++) {
    stepMatch(m, { paddleT: 0.5 }, 1 / 120);
    if (m.events.some((ev) => ev.type === 'hit' && ev.id === 0) && m.balls[0]) {
      duel = m.balls[0];
      break;
    }
  }
  if (m.verts.length === 4 && duel && duel.vx < -40) ok(`duel left-end flies left vx=${duel.vx.toFixed(1)}`);
  else fail(`duel left-end vx=${duel && duel.vx} verts=${m.verts.length}`);
}

const missM = createMatch({ seats: 8, humans: 1, seed: 4 });
missM.phase = 'play';
missM.countdown = 0;
missM.balls = [];
missM.players[0].paddleT = 0.12;
const eg2 = edgeGeom(missM.verts, 0);
missM.balls.push({
  x: eg2.mid.x + eg2.inward.x * 40,
  y: eg2.mid.y + eg2.inward.y * 40,
  vx: eg2.outward.x * 220,
  vy: eg2.outward.y * 220,
  spin: 0,
  color: '#fff',
  lastHit: -1,
  trail: [],
  r: CFG.ballR,
  mul: 1,
  past: 0,
  hits: 0,
});
let sawMiss = false;
const lives0 = missM.players[0].lives;
for (let i = 0; i < 40; i++) {
  stepMatch(missM, { paddleT: 0.12 }, 1 / 60);
  if (missM.events.some((e) => e.type === 'miss' && e.id === 0) || missM.players[0].lives < lives0) {
    sawMiss = true;
    break;
  }
}
if (sawMiss) ok('paddle miss costs a life');
else fail(`paddle miss not registered lives=${missM.players[0].lives}`);

const dead = st.players.find((p) => p.dead) || st.players[1];
dead.dead = true;
dead.placeAt = 0;
st.phase = 'play';
const okPlace = canPlaceAt(st, 0, 0);
if (typeof okPlace === 'boolean') ok('canPlaceAt returns boolean');
else fail('canPlaceAt');

function blankBall(x, y, vx, vy) {
  return {
    x, y, vx, vy, spin: 0, color: '#fff', lastHit: -1, trail: [],
    r: CFG.ballR, mul: 1, past: 0, hits: 0, warpLock: 0,
  };
}

const arenaGo = createMatch({ seats: 20, humans: 1, seed: 11 });
arenaGo.countdown = 0;
stepMatch(arenaGo, {}, 0.05);
if (arenaGo.phase === 'play' && arenaGo.balls.length >= 4) ok(`arena 20 opens with ${arenaGo.balls.length} balls`);
else fail(`arena 20 opened with ${arenaGo.balls.length} balls phase=${arenaGo.phase}`);
arenaGo.balls = arenaGo.balls.slice(0, 1);
arenaGo.serveIn = 0.05;
for (let i = 0; i < 40; i++) stepMatch(arenaGo, {}, 1 / 30);
if (arenaGo.players.every((p) => !p.dead) && arenaGo.balls.length >= 4) ok(`arena 20 refills to ${arenaGo.balls.length} balls`);
else fail(`arena 20 refill balls=${arenaGo.balls.length} alive=${arenaGo.players.filter((p) => !p.dead).length}`);

const warpM = createMatch({ seats: 8, humans: 1, seed: 21 });
warpM.phase = 'play';
warpM.countdown = 0;
warpM.balls = [];
warpM.coreR = 0;
const wr = (warpM.drawR || warpM.radius) * 0.4;
warpM.hazards.push({
  kind: 'well', x: wr, y: 0, phase: 0, ang: 0, owner: 1, color: '#5ad4ec', liveAt: 0, coolUntil: 0,
});
warpM.balls.push(blankBall(wr - 40, 0, 260, 0));
const warpX0 = warpM.balls[0].x;
let warped = false;
for (let i = 0; i < 50; i++) {
  stepMatch(warpM, {}, 1 / 60);
  if (warpM.events.some((e) => e.type === 'warp') || (warpM.balls[0] && Math.hypot(warpM.balls[0].x - warpX0, warpM.balls[0].y) > 80)) {
    warped = true;
    break;
  }
}
if (warped) ok('warp relocates the ball');
else fail(`warp did not move ball x=${warpM.balls[0] && warpM.balls[0].x} events=${warpM.events.map((e) => e.type)}`);

const pegM = createMatch({ seats: 8, humans: 1, seed: 22 });
pegM.phase = 'play';
pegM.countdown = 0;
pegM.balls = [];
pegM.hazards.push({
  kind: 'peg', x: 0, y: 40, phase: 0, ang: 0, owner: 1, color: '#ffc457', liveAt: 0,
});
pegM.balls.push(blankBall(0, 0, 0, 220));
let pegHit = false;
for (let i = 0; i < 40; i++) {
  stepMatch(pegM, {}, 1 / 60);
  if (pegM.events.some((e) => e.type === 'peg')) { pegHit = true; break; }
}
if (pegHit) ok('bumper bounce fires');
else fail('bumper bounce silent');

const spinM = createMatch({ seats: 8, humans: 1, seed: 23 });
spinM.phase = 'play';
spinM.countdown = 0;
spinM.balls = [];
spinM.hazards.push({
  kind: 'spin', x: 0, y: 30, phase: 0, ang: 0, owner: 1, color: '#ee5da1', liveAt: 0,
});
spinM.balls.push(blankBall(0, 0, 0, 200));
let spinHit = false;
for (let i = 0; i < 40; i++) {
  stepMatch(spinM, {}, 1 / 60);
  if (spinM.events.some((e) => e.type === 'spin')) { spinHit = true; break; }
}
if (spinHit) ok('spinner throws');
else fail('spinner silent');

const oct = polygonVerts(8, 200);
for (let i = 0; i < oct.length; i++) {
  const e = edgeGeom(oct, i);
  const tn = Math.abs(dot(e.tangent, e.outward));
  const away = dot(e.outward, e.mid);
  if (tn > 0.02) fail(`edge ${i} outward not perpendicular tanDot=${tn}`);
  else if (away <= 0) fail(`edge ${i} outward points inward`);
  else if (i === oct.length - 1) ok('octagon outward is perpendicular and away from origin');
}

const refl = { vx: 80, vy: 80 };
bounceOffNormal(refl, { x: 0, y: -1 }, 1);
if (refl.vx > 0 && refl.vy < 0 && Math.abs(Math.abs(refl.vx) - Math.abs(refl.vy)) < 2) {
  ok(`bounceOffNormal reflects incidence=reflection vx=${refl.vx.toFixed(1)} vy=${refl.vy.toFixed(1)}`);
} else fail(`bounceOffNormal vx=${refl.vx} vy=${refl.vy}`);

const spinStick = createMatch({ seats: 8, humans: 1, seed: 24 });
spinStick.phase = 'play';
spinStick.countdown = 0;
spinStick.balls = [];
spinStick.hazards.push({
  kind: 'spin', x: 0, y: 30, phase: 0, ang: 0, owner: 1, color: '#ee5da1', liveAt: 0,
});
spinStick.balls.push(blankBall(0, 0, 0, 200));
let spinEvents = 0;
let lastSpinT = -1;
for (let i = 0; i < 80; i++) {
  stepMatch(spinStick, {}, 1 / 60);
  if (spinStick.events.some((e) => e.type === 'spin')) {
    if (spinStick.time - lastSpinT > 0.02) spinEvents += 1;
    lastSpinT = spinStick.time;
  }
}
if (spinEvents >= 1 && spinEvents <= 4) ok(`spinner does not stick events=${spinEvents}`);
else fail(`spinner sticky or silent events=${spinEvents}`);

if (fails) {
  console.error(`SELFTEST FAIL ${fails}`);
  process.exit(1);
}
console.log('SELFTEST PASS');
