import { CFG, PALETTE, CACHE_PRIZES, CACHE_TRAPS } from './config.js';
import { randomHandles, handleRng } from './ffg_handles.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function rng() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const add = (a, b) => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y });
export const mul = (a, s) => ({ x: a.x * s, y: a.y * s });
export const dot = (a, b) => a.x * b.x + a.y * b.y;
export const len = (a) => Math.hypot(a.x, a.y);
export const norm = (a) => {
  const l = len(a) || 1;
  return { x: a.x / l, y: a.y / l };
};
export const rot = (a, ang) => {
  const c = Math.cos(ang);
  const s = Math.sin(ang);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function closestOnSegment(p, a, b) {
  const ab = sub(b, a);
  const denom = dot(ab, ab) || 1;
  const t = Math.max(0, Math.min(1, dot(sub(p, a), ab) / denom));
  return { point: add(a, mul(ab, t)), t };
}

export function polygonVerts(n, radius) {
  const verts = [];
  for (let i = 0; i < n; i++) {
    const ang = Math.PI / 2 + ((2 * i - 1) * Math.PI) / n;
    verts.push({ x: Math.cos(ang) * radius, y: Math.sin(ang) * radius });
  }
  return verts;
}

export function rectVerts(radius) {
  const w = radius * 1.08;
  const h = radius * 0.78;
  return [
    { x: -w, y: h },
    { x: w, y: h },
    { x: w, y: -h },
    { x: -w, y: -h },
  ];
}

export function edgeGeom(verts, i) {
  const a = verts[i];
  const b = verts[(i + 1) % verts.length];
  const d = sub(b, a);
  const L = len(d) || 1;
  const tangent = { x: d.x / L, y: d.y / L };
  const mid = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
  // Geometric outward = tangent rotated 90° clockwise, then flipped so it
  // points away from the origin (arena is origin-centered and convex).
  let outward = { x: tangent.y, y: -tangent.x };
  if (dot(outward, mid) < 0) outward = mul(outward, -1);
  return { a, b, L, tangent, outward, inward: mul(outward, -1), mid };
}

function livingPlayers(state) {
  return state.players.filter((p) => !p.dead);
}

function orderSeats(state) {
  const living = livingPlayers(state);
  const you = state.players[state.youId];
  if (!you || you.dead) return living;
  const i = living.findIndex((p) => p.id === you.id);
  if (i <= 0) return living;
  return living.slice(i).concat(living.slice(0, i));
}

function grownRadius(state, n) {
  if (state.mode !== 'arena' || n < 9) return state.radius;
  return (state.radius * Math.sin(Math.PI / 8)) / Math.sin(Math.PI / n);
}

function coreRadius(state, n, R) {
  if (state.mode !== 'arena' || n < 9) return 0;
  const apothem = R * Math.cos(Math.PI / n);
  const ring = Math.max(R * 0.5, state.baseRadius * CFG.ringWFrac);
  const cap = R * (CFG.coreFrac || 0.3);
  return Math.max(42, Math.min(cap, apothem - ring));
}

export function ballFloor(state) {
  const n = livingPlayers(state).length;
  if (state.mode !== 'arena') return 1;
  return Math.max(1, Math.min(CFG.multiCap, Math.round(n / 4)));
}

export function padModOf(state, player) {
  if (!player) return 1;
  if (player.padUntil > state.time) return player.padMul || 1;
  return 1;
}

export function rebuildArena(state, morph = true) {
  const ordered = orderSeats(state);
  const n = ordered.length;
  state.alive = n;
  if (n <= 1) {
    state.phase = 'over';
    state.winner = ordered[0] || null;
    state.events.push({ type: 'over', name: state.winner ? state.winner.name : '—' });
    return;
  }
  const prev = state.verts ? state.verts.map((v) => ({ ...v })) : null;
  const R = grownRadius(state, n);
  state.drawR = R;
  state.coreR = coreRadius(state, n, R);
  if (n === 2) {
    state.verts = rectVerts(state.radius);
    state.edgeOwners = [ordered[0].id, 'dead', ordered[1].id, 'dead'];
    state.drawR = state.radius;
    state.coreR = 0;
  } else {
    state.verts = polygonVerts(n, R);
    state.edgeOwners = ordered.map((p) => p.id);
  }
  for (const p of state.players) p.edge = -1;
  for (let i = 0; i < state.edgeOwners.length; i++) {
    const id = state.edgeOwners[i];
    if (id !== 'dead') state.players[id].edge = i;
  }
  if (state.mode !== 'arena' || n < 9) {
    state.caches = null;
  } else if (!state.caches) {
    state.caches = bootCaches(state);
  }
  if (morph && prev && prev.length) {
    state.morph = { t: 0, from: prev, to: state.verts.map((v) => ({ ...v })) };
  } else {
    state.morph = null;
  }
  cullOutOfBoundsHazards(state);
}

function bootCaches(state) {
  const slots = [];
  for (let i = 0; i < CFG.cacheN; i++) {
    slots.push({ k: drawCacheKind({ slots, rng: state.rng }), at: 0 });
  }
  return { slots, last: null };
}

function drawCacheKind(book) {
  const hasTrap = book.slots.some((s) => CACHE_TRAPS.includes(s.k));
  const set = !hasTrap && book.rng() < CFG.cacheTrapP ? CACHE_TRAPS : CACHE_PRIZES;
  return set[(book.rng() * set.length) | 0];
}

function serveMul(state, wave) {
  if (wave) return CFG.waveEase;
  if (state.served === 0) return CFG.firstEase;
  return CFG.serveEase;
}

function serveBall(state, towardId, wave = false) {
  const rng = state.rng;
  let dir;
  const target = state.players[towardId];
  if (target && target.edge >= 0) {
    const e = edgeGeom(state.verts, target.edge);
    dir = norm(e.mid);
  } else {
    const ang = rng() * Math.PI * 2;
    dir = { x: Math.cos(ang), y: Math.sin(ang) };
  }
  const mul0 = serveMul(state, wave);
  const spd = CFG.ballSpeed * mul0 * (0.94 + rng() * 0.08);
  const spawnR = state.coreR ? state.coreR + 18 : 8;
  state.balls.push({
    x: dir.x * spawnR,
    y: dir.y * spawnR,
    vx: dir.x * spd,
    vy: dir.y * spd,
    spin: 0,
    color: '#d3f2d8',
    lastHit: -1,
    trail: [],
    r: CFG.ballR,
    mul: 1,
    past: 0,
    hits: 0,
    warpLock: 0,
  });
  state.served += 1;
}

export function createMatch(opts = {}) {
  const seats = opts.seats === 20 ? 20 : 8;
  const mode = seats === 20 ? 'arena' : 'classic';
  const roster = Array.isArray(opts.roster) ? opts.roster.filter(Boolean) : null;
  const humans = roster
    ? Math.max(1, Math.min(seats, roster.length))
    : Math.max(1, Math.min(2, opts.humans || 1));
  const seed0 = opts.seed ?? (Date.now() & 0xfffffff);
  const rng = mulberry32(seed0);
  const youName = (opts.youName || 'PLAYER').slice(0, 16).toUpperCase();
  // bot seats: random player handles from the match seed (every peer draws the same; new every match — owner 2026-10-13)
  const botNames = randomHandles(seats, { rng: handleRng(seed0), upper: true, maxLen: 12, avoid: [youName, ...(roster || []).map((r) => String(r.name || ''))] });
  const players = [];
  for (let i = 0; i < seats; i++) {
    const fromR = roster && roster[i];
    const human = fromR ? true : !roster && i < humans;
    const nm = fromR
      ? String(fromR.name || 'PLAYER').slice(0, 16).toUpperCase()
      : human
        ? (i === 0 ? youName : 'P2')
        : botNames[i];
    players.push({
      id: i,
      name: nm,
      netId: fromR ? fromR.netId || null : null,
      color: PALETTE[i % PALETTE.length],
      human,
      lives: CFG.lives,
      dead: false,
      paddleT: 0.5,
      paddleVel: 0,
      edge: i,
      kills: 0,
      placeAt: 0,
      hazardKind: 'peg',
      finish: seats,
      padMul: 1,
      padUntil: 0,
      armed: null,
      markedUntil: 0,
    });
  }
  const youId = opts.youId != null ? opts.youId : 0;
  const state = {
    mode,
    seats,
    paddleFrac: CFG.paddleFrac[mode],
    players,
    youId,
    p2Id: roster ? -1 : humans > 1 ? 1 : -1,
    radius: CFG.radius,
    baseRadius: CFG.radius,
    drawR: CFG.radius,
    coreR: 0,
    verts: [],
    edgeOwners: [],
    balls: [],
    hazards: [],
    particles: [],
    flashes: [],
    time: 0,
    clock: 0,
    phase: 'countdown',
    countdown: CFG.countdown,
    winner: null,
    events: [],
    shake: 0,
    morph: null,
    serveIn: 0,
    waves: 0,
    served: 0,
    rng,
    say: '',
    sayT: 0,
    sub: '',
    selectedKind: 'peg',
    cool: 0,
    caches: null,
    acc: 0,
    crown: null,
  };
  rebuildArena(state, false);
  return state;
}

function paddleHalf(state, edgeIndex, player) {
  const e = edgeGeom(state.verts, edgeIndex);
  return (e.L * state.paddleFrac * padModOf(state, player)) / 2;
}

function setSay(state, text, sub = '', t = 1.25) {
  state.say = text;
  state.sub = sub;
  state.sayT = t;
}

function burst(state, x, y, color, n = 10, spd = 140, life = 0.35) {
  for (let k = 0; k < n; k++) {
    const a = state.rng() * Math.PI * 2;
    const s = spd * (0.35 + state.rng());
    state.particles.push({
      x, y,
      vx: Math.cos(a) * s,
      vy: Math.sin(a) * s,
      life: life * (0.6 + state.rng() * 0.8),
      color,
      s: 1.8 + state.rng() * 3.2,
      kind: 'spark',
    });
  }
}

function killPlayer(state, id, by) {
  const p = state.players[id];
  if (!p || p.dead) return;
  p.dead = true;
  p.lives = 0;
  p.armed = null;
  p.finish = livingPlayers(state).length + 1;
  if (by >= 0 && state.players[by] && by !== id) state.players[by].kills += 1;
  state.events.push({ type: 'shatter', id, color: p.color, edge: p.edge });
  state.shake = Math.max(state.shake, 12);
  setSay(state, `${p.name} IS OUT`, `${livingPlayers(state).length} LEFT`);
  const e = p.edge >= 0 ? edgeGeom(state.verts, p.edge) : null;
  if (e) {
    for (let k = 0; k < 22; k++) {
      const t = k / 21;
      const pt = add(e.a, mul(sub(e.b, e.a), t));
      state.particles.push({
        x: pt.x,
        y: pt.y,
        vx: e.outward.x * (40 + state.rng() * 180) + (state.rng() - 0.5) * 80,
        vy: e.outward.y * (40 + state.rng() * 180) + (state.rng() - 0.5) * 80,
        life: 0.5 + state.rng() * 0.5,
        color: p.color,
        s: 2 + state.rng() * 3,
        kind: 'shard',
      });
    }
  }
  rebuildArena(state, true);
  updateCrown(state);
}

function missWall(state, playerId, ball) {
  const p = state.players[playerId];
  if (!p || p.dead) return;
  p.lives -= 1;
  state.events.push({ type: 'miss', id: playerId, color: p.color });
  state.shake = Math.max(state.shake, 7);
  burst(state, ball.x, ball.y, p.color, 14, 180, 0.4);
  if (p.lives <= 0) {
    killPlayer(state, playerId, ball.lastHit);
  } else {
    setSay(state, `${p.name} BREAKS`, `${p.lives} LEFT`);
  }
}

function aimBounce(ball, inward, tangent, offset, sweep, speed) {
  // Reflect incoming (Pong: center hit keeps the approach angle).
  let v = { x: ball.vx, y: ball.vy };
  const vn = dot(v, inward);
  if (vn < 0) v = sub(v, mul(inward, 2 * vn));
  const rLen = len(v) || 1;
  v.x = (v.x / rLen) * speed;
  v.y = (v.y / rLen) * speed;

  // Kick along the paddle toward the contact end. +offset is toward vertex B,
  // so a left-end hit on the player's wall flies off that same end.
  const kick = offset * CFG.aimPos + clamp(sweep, -CFG.aimSweep, CFG.aimSweep);
  v.x += tangent.x * kick * speed;
  v.y += tangent.y * kick * speed;

  let nComp = dot(v, inward);
  let tComp = dot(v, tangent);
  const minOut = speed * Math.cos(CFG.aimCap);
  if (nComp < minOut) nComp = minOut;
  const maxTan = Math.abs(nComp) * Math.tan(CFG.aimCap);
  if (Math.abs(tComp) > maxTan) tComp = Math.sign(tComp) * maxTan;
  const dir = {
    x: inward.x * nComp + tangent.x * tComp,
    y: inward.y * nComp + tangent.y * tComp,
  };
  const u = norm(dir);
  ball.vx = u.x * speed;
  ball.vy = u.y * speed;
  const perp = { x: -u.y, y: u.x };
  ball.spin = offset * dot(perp, tangent) * CFG.spinFromOffset;
}

export function bounceOffNormal(ball, n, speedMul) {
  let v = { x: ball.vx, y: ball.vy };
  const vn = dot(v, n);
  if (vn < 0) v = sub(v, mul(n, 2 * vn));
  let spd = len(v) * speedMul;
  spd = Math.min(CFG.ballSpeedMax, Math.max(CFG.ballSpeed * 0.7, spd));
  const u = norm(v);
  ball.vx = u.x * spd;
  ball.vy = u.y * spd;
}

function integrateBall(ball, dt) {
  const spd = len({ x: ball.vx, y: ball.vy }) || 1;
  const px = -ball.vy / spd;
  const py = ball.vx / spd;
  ball.vx += px * ball.spin * CFG.spinCurve * dt;
  ball.vy += py * ball.spin * CFG.spinCurve * dt;
  ball.spin *= Math.pow(CFG.spinDecay, dt * 60);
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;
  ball.trail.push({ x: ball.x, y: ball.y });
  if (ball.trail.length > CFG.trail) ball.trail.shift();
}

function hazardLive(state, h) {
  return state.time >= (h.liveAt || 0);
}

function playableBand(state) {
  const inner = (state.coreR || 0) + 28;
  const outer = (state.drawR || state.radius) * 0.72;
  return { inner, outer: Math.max(inner + 12, outer) };
}

function clampPlayable(state, x, y) {
  const { inner, outer } = playableBand(state);
  const r0 = Math.hypot(x, y) || 1;
  const ang = Math.atan2(y, x);
  const r = clamp(r0, inner, outer);
  return { x: Math.cos(ang) * r, y: Math.sin(ang) * r };
}

function warpExit(state, h, ball) {
  const living = [];
  for (let i = 0; i < (state.edgeOwners || []).length; i++) {
    if (state.edgeOwners[i] !== 'dead') living.push(i);
  }
  let pos;
  let dir;
  if (living.length && state.verts && state.verts.length) {
    let nearest = living[0];
    let nearestD = Infinity;
    for (const i of living) {
      const e = edgeGeom(state.verts, i);
      const d = Math.hypot(h.x - e.mid.x, h.y - e.mid.y);
      if (d < nearestD) {
        nearestD = d;
        nearest = i;
      }
    }
    const choices = living.filter((i) => i !== nearest);
    const pool = choices.length ? choices : living;
    const pick = pool[(state.rng() * pool.length) | 0];
    const e = edgeGeom(state.verts, pick);
    const t = 0.28 + state.rng() * 0.44;
    const along = add(e.a, mul(sub(e.b, e.a), t));
    pos = add(along, mul(e.inward, CFG.paddleThick + ball.r + 36));
    dir = e.outward;
  } else {
    const ang = state.rng() * Math.PI * 2;
    dir = { x: Math.cos(ang), y: Math.sin(ang) };
    const r = (state.drawR || state.radius) * 0.42;
    pos = { x: dir.x * r, y: dir.y * r };
  }
  pos = clampPlayable(state, pos.x, pos.y);
  const clear = CFG.warpR + ball.r + 18;
  for (let k = 0; k < 8; k++) {
    let hit = false;
    for (const w of state.hazards) {
      if (w.kind !== 'well' || !hazardLive(state, w)) continue;
      const dx = pos.x - w.x;
      const dy = pos.y - w.y;
      const d = Math.hypot(dx, dy) || 0.001;
      if (d < clear) {
        pos.x = w.x + (dx / d) * clear;
        pos.y = w.y + (dy / d) * clear;
        hit = true;
      }
    }
    if (!hit) break;
  }
  if (!pointInsideArena(state, pos.x, pos.y, ball.r + 4)) {
    const r = Math.hypot(pos.x, pos.y) || 1;
    const want = (state.coreR ? state.coreR + 40 : 52);
    pos = { x: (pos.x / r) * want, y: (pos.y / r) * want };
  }
  return { x: pos.x, y: pos.y, dir: norm(dir) };
}

function collideHazards(state, ball, dt) {
  for (const h of state.hazards) {
    if (!hazardLive(state, h)) continue;
    if (h.kind === 'peg') {
      const d = { x: ball.x - h.x, y: ball.y - h.y };
      const dist = len(d);
      const min = CFG.pegR + ball.r;
      if (dist < min && dist > 0.001) {
        const n = norm(d);
        if (dot({ x: ball.vx, y: ball.vy }, n) < 0) {
          bounceOffNormal(ball, n, 1.06);
          ball.x = h.x + n.x * min;
          ball.y = h.y + n.y * min;
          state.events.push({ type: 'peg', x: ball.x, y: ball.y });
          burst(state, ball.x, ball.y, h.color || '#ffc457', 8, 120, 0.22);
        }
      }
    } else if (h.kind === 'well') {
      if ((ball.warpLock || 0) > state.time) continue;
      if ((h.coolUntil || 0) > state.time) continue;
      const dist = Math.hypot(ball.x - h.x, ball.y - h.y);
      if (dist < CFG.warpR + ball.r) {
        const from = { x: ball.x, y: ball.y };
        const dest = warpExit(state, h, ball);
        ball.x = dest.x;
        ball.y = dest.y;
        const spd = Math.min(
          CFG.ballSpeedMax,
          Math.max(CFG.ballSpeed, len({ x: ball.vx, y: ball.vy })) * CFG.warpKick,
        );
        ball.vx = dest.dir.x * spd;
        ball.vy = dest.dir.y * spd;
        ball.warpLock = state.time + CFG.warpCd;
        ball.trail = [];
        for (const w of state.hazards) {
          if (w.kind === 'well') w.coolUntil = state.time + CFG.warpCd;
        }
        state.events.push({
          type: 'warp',
          x: dest.x,
          y: dest.y,
          x0: from.x,
          y0: from.y,
          color: h.color,
        });
        burst(state, from.x, from.y, h.color || '#5ad4ec', 14, 180, 0.32);
        burst(state, dest.x, dest.y, h.color || '#5ad4ec', 14, 180, 0.32);
        state.flashes.push({ x: from.x, y: from.y, color: h.color || '#5ad4ec', life: 0.18 });
        state.flashes.push({ x: dest.x, y: dest.y, color: h.color || '#5ad4ec', life: 0.18 });
      }
    } else if (h.kind === 'spin') {
      if ((h.hitUntil || 0) > state.time) continue;
      if ((ball.spinLock || 0) > state.time) continue;
      const ang = (h.phase || 0) + CFG.spinRate * state.time;
      h.ang = ang;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const half = CFG.spinLen * 0.5;
      const a = { x: h.x - ca * half, y: h.y - sa * half };
      const b = { x: h.x + ca * half, y: h.y + sa * half };
      const c = closestOnSegment({ x: ball.x, y: ball.y }, a, b);
      const d = sub({ x: ball.x, y: ball.y }, c.point);
      const dist = len(d);
      const hitR = ball.r + 6;
      if (dist >= hitR) continue;
      let n = dist > 0.001 ? norm(d) : { x: -sa, y: ca };
      if (dot(n, d) < 0) n = mul(n, -1);
      const vel = { x: ball.vx, y: ball.vy };
      const sep = hitR + 5;
      if (dot(vel, n) >= 0) {
        if (dist < hitR) {
          ball.x = c.point.x + n.x * sep;
          ball.y = c.point.y + n.y * sep;
        }
        continue;
      }
      bounceOffNormal(ball, n, 1.1);
      const s = (c.t - 0.5) * CFG.spinLen;
      const kick = CFG.spinRate * s * 6;
      ball.vx += -sa * kick;
      ball.vy += ca * kick;
      const spd = len({ x: ball.vx, y: ball.vy });
      if (spd > CFG.ballSpeedMax) {
        ball.vx *= CFG.ballSpeedMax / spd;
        ball.vy *= CFG.ballSpeedMax / spd;
      }
      ball.x = c.point.x + n.x * sep;
      ball.y = c.point.y + n.y * sep;
      h.hitUntil = state.time + 0.18;
      ball.spinLock = state.time + 0.18;
      state.events.push({ type: 'spin', x: ball.x, y: ball.y });
      burst(state, ball.x, ball.y, h.color || '#ee5da1', 8, 150, 0.22);
    }
  }
}

function collideCore(state, ball) {
  const cr = state.coreR;
  if (!cr) return;
  const d = Math.hypot(ball.x, ball.y) || 0.001;
  const min = cr + ball.r;
  if (d >= min) return;
  const nx = ball.x / d;
  const ny = ball.y / d;
  bounceOffNormal(ball, { x: nx, y: ny }, 1.0);
  ball.x = nx * min;
  ball.y = ny * min;
  state.events.push({ type: 'core', x: ball.x, y: ball.y });
  maybeClaimCache(state, ball, nx, ny);
}

function cacheSlotAngle(state, i) {
  const n = state.caches.slots.length;
  return (2 * Math.PI * state.time) / CFG.cacheRev + (i * 2 * Math.PI) / n;
}

export function cacheSlotPos(state, i) {
  const a = cacheSlotAngle(state, i);
  const r = state.coreR || state.drawR * 0.42;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, a };
}

function maybeClaimCache(state, ball, nx, ny) {
  const cc = state.caches;
  if (!cc) return;
  const cosHalf = Math.cos(CFG.cacheHalf);
  for (let i = 0; i < cc.slots.length; i++) {
    const a = cacheSlotAngle(state, i);
    if (nx * Math.cos(a) + ny * Math.sin(a) <= cosHalf) continue;
    const slot = cc.slots[i];
    if (state.time < slot.at) {
      state.events.push({ type: 'cache-dud', i, x: ball.x, y: ball.y });
    } else {
      applyCache(state, i, ball.lastHit, ball);
    }
    break;
  }
}

function applyCache(state, i, by, ball) {
  const cc = state.caches;
  const slot = cc.slots[i];
  if (!slot || by == null || by < 0) {
    state.events.push({ type: 'cache-dud', i, x: ball.x, y: ball.y });
    return;
  }
  const kind = slot.k;
  const p = state.players[by];
  slot.k = drawCacheKind({ slots: cc.slots, rng: state.rng });
  slot.at = state.time + CFG.cacheRefill;
  cc.last = { i, k: kind, by, t: state.time };
  if (!p) return;
  const trap = CACHE_TRAPS.includes(kind);
  if (kind === 'surge' || kind === 'split') p.armed = kind;
  else if (kind === 'wide') {
    p.padMul = CFG.wideK;
    p.padUntil = state.time + CFG.wideS;
  } else if (kind === 'shrink') {
    p.padMul = CFG.shrinkK;
    p.padUntil = state.time + CFG.shrinkS;
  } else if (kind === 'marked') {
    p.markedUntil = state.time + CFG.markS;
  } else if (kind === 'salvo' && state.balls.length < CFG.multiCap) {
    serveBall(state, by, true);
  }
  const pos = cacheSlotPos(state, i);
  state.events.push({
    type: 'cache-claim',
    i, k: kind, by, trap,
    x: pos.x, y: pos.y, color: p.color,
  });
  burst(state, pos.x, pos.y, trap ? '#ff6f43' : '#6cffa8', 16, 160, 0.4);
  setSay(state, trap ? `${p.name} TRAPPED` : `${p.name} BANKS`, kind.toUpperCase(), 1.1);
}

function collideWalls(state, ball) {
  const verts = state.verts;
  if (!verts.length) return;
  let best = null;
  for (let i = 0; i < verts.length; i++) {
    const e = edgeGeom(verts, i);
    const c = closestOnSegment({ x: ball.x, y: ball.y }, e.a, e.b);
    const d = sub({ x: ball.x, y: ball.y }, c.point);
    const dist = len(d);
    const out = dot({ x: ball.vx, y: ball.vy }, e.outward);
    // Near a vertex, pick the wall the ball is flying through so a corner
    // doesn't bounce off the neighbour and skip a miss.
    if (
      !best
      || dist < best.dist - 1.2
      || (Math.abs(dist - best.dist) <= 1.2 && out > best.out)
    ) {
      best = { i, e, c, dist, out };
    }
  }
  if (!best) return;
  const mask = 1 << best.i;
  const owner = state.edgeOwners[best.i];
  const goingOut = dot({ x: ball.vx, y: ball.vy }, best.e.outward) > 8;
  const faceD = CFG.paddleThick + ball.r;
  const wallD = ball.r + CFG.wallW * 0.45;

  if (owner === 'dead' || !goingOut) {
    if (best.dist < wallD) {
      bounceOffNormal(ball, best.e.inward, 1.0);
      ball.x += best.e.inward.x * (wallD - best.dist + 0.6);
      ball.y += best.e.inward.y * (wallD - best.dist + 0.6);
      state.events.push({ type: 'wall', x: ball.x, y: ball.y });
    }
    ball.past &= ~mask;
    return;
  }

  const p = state.players[owner];
  if (!p || p.dead) {
    if (best.dist < wallD) bounceOffNormal(ball, best.e.inward, 1.0);
    return;
  }

  const half = paddleHalf(state, best.i, p);
  const halfU = half / best.e.L + CFG.forgive;
  const onPad = Math.abs(best.c.t - p.paddleT) <= halfU;

  if (best.dist < faceD && !(ball.past & mask)) {
    if (onPad) {
      hitPaddle(state, ball, p, best);
      return;
    }
    ball.past |= mask;
  }

  if (best.dist < wallD) {
    if (onPad && !(ball.past & mask)) {
      hitPaddle(state, ball, p, best);
      return;
    }
    missWall(state, owner, ball);
    ball._dead = true;
  }

  if (best.dist > faceD + 4) ball.past &= ~mask;
}

function hitPaddle(state, ball, p, best) {
  const half = paddleHalf(state, best.i, p);
  const offset = clamp((best.c.t - p.paddleT) / ((half / best.e.L) || 0.01), -1, 1);
  const sweep = (p.paddleVel || 0) * best.e.L / CFG.ballSpeed * CFG.aimSweep;
  ball.mul = Math.min(CFG.rampCap, (ball.mul || 1) * CFG.ballSpeedHit);
  let sp = CFG.ballSpeed * ball.mul;
  const held = p.armed;
  if (held) {
    p.armed = null;
    if (held === 'surge') sp *= CFG.surgeK;
    else if (held === 'split') state._split = { ball, inward: best.e.inward, tangent: best.e.tangent, offset, sweep, mul: ball.mul };
    state.events.push({ type: 'cache-spend', id: p.id, k: held, color: p.color, x: ball.x, y: ball.y });
    burst(state, ball.x, ball.y, p.color, 18, 200, 0.4);
  }
  sp = Math.min(CFG.ballSpeedMax, sp);
  aimBounce(ball, best.e.inward, best.e.tangent, offset, sweep, sp);
  const faceD = CFG.paddleThick + ball.r;
  ball.x = best.c.point.x + best.e.inward.x * (faceD + 1.2);
  ball.y = best.c.point.y + best.e.inward.y * (faceD + 1.2);
  ball.color = p.color;
  ball.lastHit = p.id;
  ball.hits = (ball.hits || 0) + 1;
  ball.past = 0;
  state.events.push({ type: 'hit', id: p.id, color: p.color, x: ball.x, y: ball.y, speed: clamp(ball.mul / CFG.rampCap, 0, 1) });
  burst(state, ball.x, ball.y, p.color, 10, 150, 0.28);
  state.flashes.push({ x: ball.x, y: ball.y, color: p.color, life: 0.16 });
}

function mintSplit(state) {
  const sp = state._split;
  state._split = null;
  if (!sp || state.balls.length >= CFG.multiCap) return;
  const b = sp.ball;
  const spd = CFG.ballSpeed * sp.mul * CFG.splitEase;
  const u = rot(sp.inward, -CFG.splitDiv);
  state.balls.push({
    x: b.x + u.x * 6,
    y: b.y + u.y * 6,
    vx: u.x * spd,
    vy: u.y * spd,
    spin: 0,
    color: b.color,
    lastHit: b.lastHit,
    trail: [],
    r: CFG.ballR,
    mul: sp.mul,
    past: 0,
    hits: b.hits,
  });
  state.events.push({ type: 'ball' });
}

function botPaddle(state, p, dt) {
  if (p.edge < 0) return;
  const e = edgeGeom(state.verts, p.edge);
  const horizon = state.mode === 'arena' ? 1.7 : 1.2;
  let best = null;
  for (const b of state.balls) {
    const toward = dot({ x: b.vx, y: b.vy }, e.outward);
    if (toward < 18) continue;
    const dist = dot(sub(e.mid, { x: b.x, y: b.y }), e.outward);
    const eta = dist / toward;
    if (eta < 0.02 || eta > horizon) continue;
    const fut = { x: b.x + b.vx * eta, y: b.y + b.vy * eta };
    const c = closestOnSegment(fut, e.a, e.b);
    const score = eta + Math.abs(c.t - 0.5) * 0.08;
    if (!best || score < best.score) best = { ball: b, t: c.t, score, eta };
  }
  if (!best) {
    p.botBall = null;
    const rest = 0.5;
    if (Math.abs(p.paddleT - rest) < 0.008) {
      p.paddleT = rest;
      return;
    }
    p.paddleT += (rest - p.paddleT) * (1 - Math.exp(-dt * 1.4));
    return;
  }
  if (p.botBall !== best.ball) {
    p.botBall = best.ball;
    const spread = CFG.botError * (state.mode === 'arena' ? 1.2 : 0.85);
    p.botErr = (state.rng() - 0.5) * spread;
  }
  const aim = clamp(best.t + (p.botErr || 0), 0.08, 0.92);
  const delta = aim - p.paddleT;
  // Hold still on tiny corrections so the paddle doesn't shiver while waiting.
  if (Math.abs(delta) < (best.eta > 0.35 ? 0.018 : 0.008)) return;
  const k = CFG.botReact * (best.eta < 0.28 ? 1.15 : best.eta < 0.55 ? 0.7 : 0.38);
  p.paddleT += delta * (1 - Math.exp(-dt * k));
}

function deadBotHazard(state, p, dt) {
  p.placeAt -= dt;
  if (p.placeAt > 0 || state.phase !== 'play') return;
  p.placeAt = CFG.hazardCd + state.rng() * 1.6;
  const kinds = ['peg', 'well', 'spin'];
  const kind = kinds[(state.rng() * 3) | 0];
  const ang = state.rng() * Math.PI * 2;
  const inner = state.coreR ? state.coreR + 24 : state.radius * 0.18;
  const outer = (state.drawR || state.radius) * 0.62;
  const r = inner + state.rng() * Math.max(12, outer - inner);
  tryPlace(state, p, kind, Math.cos(ang) * r, Math.sin(ang) * r);
}

function hazardRadius(kind) {
  if (kind === 'well') return CFG.warpR;
  if (kind === 'spin') return CFG.spinLen * 0.5;
  return CFG.pegR;
}

/** True if (x,y) sits at least `pad` inside every live wall. Uses the
 *  destination polygon while a shatter morph is in flight so offside
 *  traps vanish as soon as a side drops, not after the tween. */
export function pointInsideArena(state, x, y, pad = 0) {
  const verts = (state.morph && state.morph.to && state.morph.to.length)
    ? state.morph.to
    : state.verts;
  if (!verts || verts.length < 3) return false;
  const pt = { x, y };
  for (let i = 0; i < verts.length; i++) {
    const e = edgeGeom(verts, i);
    const out = dot(sub(pt, e.mid), e.outward);
    if (out > -pad) return false;
  }
  return true;
}

export function hazardInBounds(state, h) {
  return pointInsideArena(state, h.x, h.y, hazardRadius(h.kind) + 6);
}

export function cullOutOfBoundsHazards(state) {
  if (!state.hazards || !state.hazards.length) return 0;
  const keep = [];
  let n = 0;
  if (!state.events) state.events = [];
  for (const h of state.hazards) {
    if (hazardInBounds(state, h)) {
      keep.push(h);
      continue;
    }
    n += 1;
    burst(state, h.x, h.y, h.color || '#ffc457', 10, 110, 0.28);
    state.events.push({ type: 'hazard-cull', kind: h.kind, x: h.x, y: h.y, color: h.color });
  }
  state.hazards = keep;
  return n;
}

export function canPlaceAt(state, x, y) {
  const pt = { x, y };
  const R = state.drawR || state.radius;
  if (Math.hypot(x, y) > R * 0.82) return false;
  if (!pointInsideArena(state, x, y, CFG.warpR + 6)) return false;
  if (state.coreR && Math.hypot(x, y) < state.coreR + 18) return false;
  for (let i = 0; i < state.verts.length; i++) {
    const owner = state.edgeOwners[i];
    if (owner === 'dead') continue;
    const e = edgeGeom(state.verts, i);
    const c = closestOnSegment(pt, e.a, e.b);
    const reach = e.L * state.paddleFrac * padModOf(state, state.players[owner]) * 0.7 + CFG.reachKeep;
    if (len(sub(pt, c.point)) < reach) return false;
  }
  for (const h of state.hazards) {
    if (Math.hypot(h.x - x, h.y - y) < 26) return false;
  }
  return true;
}

export function tryPlace(state, p, kind, x, y) {
  if (!p.dead || state.phase !== 'play') return false;
  if (state.time < p.placeAt) return false;
  if (!canPlaceAt(state, x, y)) {
    state.events.push({ type: 'refuse', x, y });
    return false;
  }
  if (state.hazards.length >= CFG.maxHazards) state.hazards.shift();
  p.placeAt = state.time + CFG.hazardCd;
  state.hazards.push({
    kind,
    x,
    y,
    phase: state.rng() * Math.PI,
    ang: 0,
    owner: p.id,
    color: p.color,
    liveAt: state.time + CFG.telegraph,
  });
  state.events.push({ type: 'place', kind, x, y, color: p.color, by: p.id });
  return true;
}

function pickServeTarget(state) {
  const living = livingPlayers(state);
  if (!living.length) return 0;
  const marked = living.filter((p) => p.markedUntil > state.time);
  if (marked.length) return marked[(state.rng() * marked.length) | 0].id;
  if (state.crown != null && state.players[state.crown] && !state.players[state.crown].dead) {
    if (state.rng() < 0.35) return state.crown;
  }
  return living[(state.rng() * living.length) | 0].id;
}

function fillBalls(state, asWave) {
  const want = Math.min(CFG.multiCap, ballFloor(state));
  let n = 0;
  while (state.balls.length < want && n < 8) {
    serveBall(state, pickServeTarget(state), asWave || state.served > 0);
    n += 1;
  }
  if (n) state.events.push({ type: 'ball' });
  return n;
}

function extraBalls(state) {
  if (state.clock < CFG.multiT) return;
  const want = 1 + Math.floor((state.clock - CFG.multiT) / CFG.multiEvery);
  if (want <= state.waves) return;
  if (state.balls.length >= CFG.multiCap) return;
  state.waves = want;
  serveBall(state, pickServeTarget(state), true);
  const label = want === 1 ? 'SECOND BALL' : want === 2 ? 'THIRD BALL' : 'ANOTHER BALL';
  setSay(state, label, 'IT DOES NOT WAIT', 1.6);
  state.events.push({ type: 'ball' });
}

function updateCrown(state) {
  if (state.mode !== 'arena') {
    state.crown = null;
    return;
  }
  let best = -1;
  let who = null;
  let tie = false;
  for (const p of state.players) {
    if (p.dead) continue;
    if (p.kills > best) {
      best = p.kills;
      who = p.id;
      tie = false;
    } else if (p.kills === best) {
      tie = true;
    }
  }
  state.crown = best > 0 && !tie ? who : null;
}

function expirePads(state) {
  for (const p of state.players) {
    if (p.padUntil && p.padUntil <= state.time && p.padMul !== 1) {
      p.padMul = 1;
      p.padUntil = 0;
      if (p.id === state.youId) state.events.push({ type: 'expire', id: p.id });
    }
    if (p.markedUntil && p.markedUntil <= state.time) p.markedUntil = 0;
  }
}

function stepMorph(state, dt) {
  if (!state.morph) return;
  state.morph.t += dt / CFG.morphTime;
  if (state.morph.t >= 1) {
    state.verts = state.morph.to;
    state.morph = null;
    return;
  }
  const t = state.morph.t * state.morph.t * (3 - 2 * state.morph.t);
  const from = state.morph.from;
  const to = state.morph.to;
  state.verts = to.map((tv, i) => {
    const fv = from[Math.min(i, from.length - 1)] || tv;
    return { x: fv.x + (tv.x - fv.x) * t, y: fv.y + (tv.y - fv.y) * t };
  });
}

function stepParticles(state, dt) {
  for (const p of state.particles) {
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.life -= dt;
  }
  state.particles = state.particles.filter((p) => p.life > 0);
  for (const f of state.flashes) f.life -= dt;
  state.flashes = state.flashes.filter((f) => f.life > 0);
}

function physicsStep(state, dt) {
  for (const ball of state.balls) {
    integrateBall(ball, dt);
    collideHazards(state, ball, dt);
    collideCore(state, ball);
    collideWalls(state, ball);
  }
  if (state._split) mintSplit(state);
  state.balls = state.balls.filter((b) => !b._dead);
}

export function stepMatch(state, input, dt) {
  dt = Math.min(0.05, Math.max(0, dt));
  state.events = [];
  if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 18);
  if (state.sayT > 0) {
    state.sayT -= dt;
    if (state.sayT <= 0) {
      state.say = '';
      state.sub = '';
    }
  }

  if (state.phase === 'over') return state;

  if (state.phase === 'countdown') {
    state.countdown -= dt;
    const n = Math.ceil(state.countdown);
    if (n >= 1) setSay(state, String(n), 'DEFEND YOUR SIDE', 0.2);
    if (state.countdown <= 0) {
      state.phase = 'play';
      setSay(state, 'EDGE KEEPER', 'LAST WALL STANDING', 1.1);
      const living = livingPlayers(state);
      const seed = ballFloor(state);
      for (let i = 0; i < seed; i++) {
        const tgt = living[(state.rng() * living.length) | 0];
        serveBall(state, tgt ? tgt.id : 0, i > 0);
      }
    }
    return state;
  }

  state.time += dt;
  state.clock += dt;
  stepMorph(state, dt);
  expirePads(state);

  if (state.clock > CFG.shrinkAt) {
    const minR = state.baseRadius * CFG.shrinkMinFrac;
    if (state.radius > minR + 0.2) {
      if (state.radius >= state.baseRadius - 0.5) {
        setSay(state, 'THE WALLS CLOSE', '', 1.4);
        state.events.push({ type: 'shrink' });
      }
      const k = Math.min(1, (state.clock - CFG.shrinkAt) / CFG.shrinkDur);
      state.radius = state.baseRadius * (1 - (1 - CFG.shrinkMinFrac) * k);
      if (!state.morph) {
        const nLive = livingPlayers(state).length;
        if (nLive === 2) {
          state.verts = rectVerts(state.radius);
          state.drawR = state.radius;
          state.coreR = 0;
        } else if (nLive > 2) {
          const R = grownRadius(state, nLive);
          state.verts = polygonVerts(nLive, R);
          state.drawR = R;
          state.coreR = coreRadius(state, nLive, R);
        }
        cullOutOfBoundsHazards(state);
      }
    }
  }

  extraBalls(state);

  const you = state.players[state.youId];
  const p2 = state.p2Id >= 0 ? state.players[state.p2Id] : null;

  for (const p of state.players) {
    if (p.dead) {
      if (!p.human) deadBotHazard(state, p, dt);
      continue;
    }
    const prev = p.paddleT;
    if (p.human) {
      if (you && p.id === you.id) {
        if (input.paddleT != null) p.paddleT = input.paddleT;
        if (input.paddleDelta) p.paddleT += input.paddleDelta * dt;
      } else if (p2 && p.id === p2.id) {
        if (input.paddleT2 != null) p.paddleT = input.paddleT2;
        if (input.paddleDelta2) p.paddleT += input.paddleDelta2 * dt;
      } else if (input.net && input.net[p.id]) {
        const n = input.net[p.id];
        if (n.paddleT != null) p.paddleT = n.paddleT;
        if (n.paddleDelta) p.paddleT += n.paddleDelta * dt;
      }
    } else {
      botPaddle(state, p, dt);
    }
    p.paddleT = clamp(p.paddleT, 0.04, 0.96);
    p.paddleVel = (p.paddleT - prev) / (dt || 1 / 60);
  }

  if (you && you.dead && input.place) {
    tryPlace(state, you, input.place.kind || state.selectedKind, input.place.x, input.place.y);
  }
  if (input.net) {
    for (const p of state.players) {
      const n = input.net[p.id];
      if (p.human && p.dead && n && n.place) {
        tryPlace(state, p, n.place.kind || p.hazardKind, n.place.x, n.place.y);
      }
    }
  }
  if (input.kind) state.selectedKind = input.kind;

  if (state.serveIn > 0) {
    state.serveIn -= dt;
    if (state.serveIn <= 0 && state.phase === 'play' && state.balls.length < ballFloor(state)) {
      fillBalls(state, true);
    }
  }

  state.acc += dt;
  const step = CFG.substep;
  let guard = 0;
  while (state.acc >= step && guard++ < 12) {
    state.acc -= step;
    physicsStep(state, step);
  }

  if (state.phase === 'play' && state.balls.length < ballFloor(state) && state.serveIn <= 0) {
    if (state.balls.length === 0) state.serveIn = CFG.serveDelay;
    else fillBalls(state, true);
  }

  stepParticles(state, dt);
  const youP = state.players[state.youId];
  state.cool = youP.dead ? Math.max(0, youP.placeAt - state.time) : 0;
  updateCrown(state);
  return state;
}

export function worldFromNdc(state, nx, ny, viewR) {
  const r = viewR || (state.drawR || state.radius) * 1.28;
  return { x: nx * r, y: ny * r };
}

export function paddleTFromWorld(state, playerId, wx, wy) {
  const p = state.players[playerId];
  if (!p || p.edge < 0) return 0.5;
  const e = edgeGeom(state.verts, p.edge);
  return closestOnSegment({ x: wx, y: wy }, e.a, e.b).t;
}
