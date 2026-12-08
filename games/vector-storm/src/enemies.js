// Enemy behaviours (pure; driven by sim.js). Every enemy type has a distinct, readable rule.
import { ENEMIES } from "./data.js";
import { TAU, clamp, angDiff } from "./util.js";

// internal (non-director) entities
export const DEFS = Object.assign({}, ENEMIES, {
  shard:   { name: "Shard", shape: "shard", col: "orange", r: 8, hp: 1, speed: 260, pts: 20, geoms: 0, cost: 0 },
  mine:    { name: "Mine", shape: "mine", col: "yellow", r: 12, hp: 1, speed: 0, pts: 10, geoms: 0, cost: 0 },
  anomaly: { name: "Anomaly", shape: "well", col: "violet", r: 24, hp: 9999, speed: 40, pts: 0, geoms: 0, cost: 0 },
  pod:     { name: "Hatchling", shape: "drifter", col: "orange", r: 12, hp: 1, speed: 120, pts: 15, geoms: 0, cost: 0 },
});

let _id = 1;
export function makeEnemy(type, x, y, sim, o = {}) {
  const def = DEFS[type];
  const hpMul = sim.hpMul || 1;
  const hp = (o.hp != null ? o.hp : def.hp) * (def.hp > 1 && type !== "anomaly" ? hpMul : 1);
  const e = {
    id: _id++, type, def, x, y, vx: 0, vy: 0, a: o.a != null ? o.a : sim.rng.angle(), r: def.r, hp: type === "snake" ? def.hp : Math.max(1, Math.round(hp)), maxHp: 0,
    age: 0, warp: o.warp != null ? o.warp : 0.85, flash: 0, frozen: 0, dead: false, spin: 0, spd: def.speed * (sim.speedMul || 1), st: {}, parent: o.parent || 0,
    hit: null, shield: 0, hidden: false, ph: sim.rng.next() * TAU,
  };
  e.maxHp = e.hp;
  initState(e, sim);
  return e;
}

function initState(e, sim) {
  const s = e.st;
  switch (e.type) {
    case "snake": s.trail = []; s.acc = 0; s.segs = e.hp; s.turn = 0; break;
    case "pinwheel": e.spin = 3; break;
    case "bomber": s.mine = 1.2 + sim.rng.next() * 1.4; s.tx = e.x; s.ty = e.y; s.pick = 0; break;
    case "guardian": s.sh = 0; e.shield = 1; break;
    case "blinker": s.mode = "move"; s.t = 1.4 + sim.rng.next(); break;
    case "prism": s.mode = "move"; s.t = 1.5 + sim.rng.next() * 1.5; s.ba = 0; break;
    case "well": s.pullR = 380; s.dying = 0; break;
    case "anomaly": s.pullR = 440; s.life = 18; break;
    case "nest": s.t = 2.2; s.kids = 0; break;
    case "mimic": s.mode = "hidden"; e.hidden = true; s.t = 0; break;
    case "swarm": e.spin = 0; break;
    case "kamikaze": s.mode = "seek"; s.t = 1.0 + sim.rng.next() * 0.8; s.da = 0; break;
    case "sniper": s.mode = "move"; s.t = 1.6 + sim.rng.next() * 1.4; s.str = sim.rng.sign(); break;
    case "shard": s.life = 6; break;
    case "mine": s.arm = 0.9; s.life = 11; break;
    case "pod": s.life = 40; break;
    default: break;
  }
}

function steer(e, tx, ty, speed, k, dt) {
  const dx = tx - e.x, dy = ty - e.y, d = Math.hypot(dx, dy) || 1;
  const wx = (dx / d) * speed, wy = (dy / d) * speed, f = Math.min(1, k * dt);
  e.vx += (wx - e.vx) * f; e.vy += (wy - e.vy) * f;
}
function turnToward(e, ang, rate, dt) { const d = angDiff(e.a, ang); e.a += clamp(d, -rate * dt, rate * dt); }

export function updateEnemy(e, dt, sim) {
  if (e.flash > 0) e.flash -= dt;
  if (e.warp > 0) { e.warp -= dt; return; }
  e.age += dt;
  if (e.frozen > 0) { e.frozen -= dt; e.vx *= 0.9; e.vy *= 0.9; return; }
  const P = sim.player, s = e.st;
  const dx = P.x - e.x, dy = P.y - e.y, dist = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx);
  switch (e.type) {
    case "drifter": case "pod":
      steer(e, P.x, P.y, e.spd, 1.4, dt); e.a += dt * 1.2; e.spin = e.a;
      if (e.type === "pod") { s.life -= dt; if (s.life <= 0) e.dead = true; }
      break;
    case "seeker": {
      const acc = 640;
      e.vx += (dx / dist) * acc * dt; e.vy += (dy / dist) * acc * dt;
      const sp = Math.hypot(e.vx, e.vy); if (sp > e.spd) { e.vx *= e.spd / sp; e.vy *= e.spd / sp; }
      e.vx *= 1 - 0.4 * dt; e.vy *= 1 - 0.4 * dt;
      e.a = Math.atan2(e.vy, e.vx); break;
    }
    case "weaver": {
      const px = -dy / dist, py = dx / dist, w = Math.sin(e.age * 3.2 + e.ph);
      const wx = (dx / dist) * e.spd * 0.78 + px * w * e.spd * 1.05, wy = (dy / dist) * e.spd * 0.78 + py * w * e.spd * 1.05;
      e.vx += (wx - e.vx) * Math.min(1, 6 * dt); e.vy += (wy - e.vy) * Math.min(1, 6 * dt);
      e.a = Math.atan2(e.vy, e.vx); e.spin = e.a + e.age * 4; break;
    }
    case "snake": {
      turnToward(e, ang + Math.sin(e.age * 2.1 + e.ph) * 0.9, 2.6, dt);
      e.vx = Math.cos(e.a) * e.spd; e.vy = Math.sin(e.a) * e.spd;
      s.acc += Math.hypot(e.vx, e.vy) * dt;
      if (s.acc >= 5) { s.acc = 0; s.trail.unshift(e.x, e.y); if (s.trail.length > 200) s.trail.length = 200; }
      s.segs = Math.max(0, Math.ceil(e.hp) - 1);
      break;
    }
    case "pinwheel":
      steer(e, P.x, P.y, e.spd, 1.0, dt); e.spin += dt * 4; e.a = e.spin; break;
    case "shard": {
      s.life -= dt; if (s.life <= 0) { e.dead = true; break; }
      const want = Math.atan2(e.vy, e.vx), to = ang; const d = angDiff(want, to);
      const na = want + clamp(d, -1.2 * dt, 1.2 * dt);
      const sp = e.spd; e.vx = Math.cos(na) * sp; e.vy = Math.sin(na) * sp; e.a = na; e.spin = e.age * 14; break;
    }
    case "bomber": {
      s.pick -= dt;
      if (s.pick <= 0) { s.pick = 1.8 + sim.rng.next() * 1.2; const a = sim.rng.angle(), rr = 260 + sim.rng.next() * 260; s.tx = P.x + Math.cos(a) * rr; s.ty = P.y + Math.sin(a) * rr; }
      steer(e, s.tx, s.ty, e.spd, 1.6, dt); e.spin += dt * 1.8; e.a = e.spin;
      s.mine -= dt;
      if (s.mine <= 0) { s.mine = 2.6; sim.addMine(e.x, e.y); }
      break;
    }
    case "guardian": {
      steer(e, P.x, P.y, e.spd, 1.0, dt);
      const d = angDiff(s.sh, ang); s.sh += clamp(d, -1.25 * dt, 1.25 * dt); e.a = s.sh; e.spin = s.sh; break;
    }
    case "blinker": {
      s.t -= dt;
      if (s.mode === "move") { steer(e, P.x, P.y, e.spd * 0.7, 1.2, dt); e.spin += dt * 2; if (s.t <= 0) { s.mode = "charge"; s.t = 0.55; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "blink" }); } }
      else {
        e.vx *= 0.85; e.vy *= 0.85; e.spin += dt * 14; e.flash = 0.05;
        if (s.t <= 0) {
          const a = sim.rng.angle(), rr = 230 + sim.rng.next() * 150;
          const ox = e.x, oy = e.y;
          e.x = clamp(P.x + Math.cos(a) * rr, 40, sim.W - 40); e.y = clamp(P.y + Math.sin(a) * rr, 40, sim.H - 40);
          sim.emit({ k: "blink", x: ox, y: oy, x2: e.x, y2: e.y, col: "violet" });
          s.mode = "move"; s.t = 1.5 + sim.rng.next() * 1.2;
        }
      }
      break;
    }
    case "prism": {
      s.t -= dt;
      if (s.mode === "move") {
        const want = 440;
        if (dist > want + 90) steer(e, P.x, P.y, e.spd, 1.5, dt);
        else if (dist < want - 90) steer(e, e.x - dx, e.y - dy, e.spd, 1.5, dt);
        else { const px = -dy / dist, py = dx / dist; steer(e, e.x + px * 100, e.y + py * 100, e.spd * 0.6, 1.5, dt); }
        e.spin += dt; e.a = ang;
        if (s.t <= 0) { s.mode = "aim"; s.t = 1.35; s.ba = ang; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "laser" }); }
      } else if (s.mode === "aim") {
        e.vx *= 0.9; e.vy *= 0.9;
        if (s.t > 0.4) s.ba += clamp(angDiff(s.ba, ang), -2.2 * dt, 2.2 * dt);
        e.a = s.ba;
        if (s.t <= 0) { s.mode = "fire"; s.t = 0.4; sim.addBeam({ x: e.x, y: e.y, a: s.ba, w: 22, warn: 0, fire: 0.4, owner: e.id, follow: e }); }
      } else if (s.mode === "fire") { e.vx *= 0.9; e.vy *= 0.9; if (s.t <= 0) { s.mode = "move"; s.t = 2.4 + sim.rng.next() * 1.2; } }
      break;
    }
    case "well": case "anomaly": {
      if (e.type === "anomaly") { s.life -= dt; if (s.life <= 0) { e.dead = true; sim.emit({ k: "ring", x: e.x, y: e.y, r: 200, col: "violet" }); break; } }
      steer(e, P.x, P.y, e.type === "anomaly" ? 36 : e.spd, 0.4, dt);
      e.spin += dt * 1.5; e.a = e.spin; break;
    }
    case "nest": {
      const want = 560;
      if (dist < want - 80) steer(e, e.x - dx, e.y - dy, e.spd, 0.6, dt); else if (dist > want + 120) steer(e, P.x, P.y, e.spd, 0.6, dt); else { e.vx *= 0.97; e.vy *= 0.97; }
      e.spin += dt * 0.6; e.a = e.spin;
      s.t -= dt;
      if (s.t <= 0 && s.kids < 6 && sim.enemies.length < 220) { s.t = 3.2; s.kids++; const k = sim.spawnEnemy("pod", e.x, e.y, { parent: e.id, warp: 0.35 }); if (k) { const aa = sim.rng.angle(); k.vx = Math.cos(aa) * 240; k.vy = Math.sin(aa) * 240; } sim.emit({ k: "pulse", x: e.x, y: e.y, col: "orange" }); }
      break;
    }
    case "mimic": {
      if (s.mode === "hidden") {
        e.hidden = true; e.vx *= 0.9; e.vy *= 0.9; e.spin = e.age * 1.5;
        if (dist < 175) { s.mode = "lunge"; s.t = 1.5; e.hidden = false; e.flash = 0.25; sim.emit({ k: "reveal", x: e.x, y: e.y }); }
      } else if (s.mode === "lunge") {
        s.t -= dt; steer(e, P.x, P.y, e.spd * 1.25, 5, dt); e.a = Math.atan2(e.vy, e.vx); e.spin = e.a + e.age * 6;
        if (s.t <= 0) s.mode = "chase";
      } else { steer(e, P.x, P.y, e.spd * 0.72, 2.2, dt); e.a = Math.atan2(e.vy, e.vx); e.spin = e.a + e.age * 6; }
      break;
    }
    case "swarm": {
      let cx = 0, cy = 0, ax = 0, ay = 0, sx = 0, sy = 0, n = 0;
      const list = sim.swarm;
      for (let i = 0; i < list.length; i++) {
        const o = list[i]; if (o === e) continue;
        const ox = o.x - e.x, oy = o.y - e.y, d2 = ox * ox + oy * oy;
        if (d2 < 150 * 150) { n++; cx += o.x; cy += o.y; ax += o.vx; ay += o.vy; if (d2 < 30 * 30) { sx -= ox; sy -= oy; } }
      }
      let tx = dx / dist, ty = dy / dist;
      let wx = tx * 1.2, wy = ty * 1.2;
      if (n) { const inv = 1 / n; wx += ((cx * inv - e.x) / 150) * 0.7 + (ax * inv / e.spd) * 0.9 + (sx / 30) * 1.4; wy += ((cy * inv - e.y) / 150) * 0.7 + (ay * inv / e.spd) * 0.9 + (sy / 30) * 1.4; }
      const wl = Math.hypot(wx, wy) || 1;
      e.vx += ((wx / wl) * e.spd - e.vx) * Math.min(1, 4 * dt); e.vy += ((wy / wl) * e.spd - e.vy) * Math.min(1, 4 * dt);
      e.a = Math.atan2(e.vy, e.vx); break;
    }
    case "kamikaze": {
      s.t -= dt;
      if (s.mode === "seek") { steer(e, P.x, P.y, 150, 2, dt); e.a = ang; if (s.t <= 0 || dist < 360) { s.mode = "aim"; s.t = 0.75; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "dash" }); } }
      else if (s.mode === "aim") { e.vx *= 0.8; e.vy *= 0.8; turnToward(e, ang, 9, dt); s.da = e.a; e.flash = 0.06; if (s.t <= 0) { s.mode = "dash"; s.t = 1.15; } }
      else if (s.mode === "dash") { e.vx = Math.cos(s.da) * e.spd; e.vy = Math.sin(s.da) * e.spd; e.a = s.da; if (s.t <= 0 || e.x < 12 || e.y < 12 || e.x > sim.W - 12 || e.y > sim.H - 12) { s.mode = "rest"; s.t = 1.3; } }
      else { e.vx *= 0.9; e.vy *= 0.9; if (s.t <= 0) { s.mode = "seek"; s.t = 0.9; } }
      break;
    }
    case "sniper": {
      s.t -= dt;
      const px = -dy / dist, py = dx / dist;
      if (s.mode === "move") {
        let rx = 0, ry = 0;
        if (dist < 520) { rx = -dx / dist; ry = -dy / dist; } else if (dist > 760) { rx = dx / dist; ry = dy / dist; }
        steer(e, e.x + (rx + px * 0.7 * s.str) * 100, e.y + (ry + py * 0.7 * s.str) * 100, e.spd, 2, dt);
        e.a = ang; e.spin += dt * 0.7;
        if (s.t <= 0 && dist < 980) { s.mode = "aim"; s.t = 1.1; s.ba = ang; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "sniper" }); }
      } else {
        e.vx *= 0.85; e.vy *= 0.85;
        if (s.t > 0.3) s.ba = ang; e.a = s.ba; e.flash = 0.04;
        if (s.t <= 0) { sim.fireBullet(e.x, e.y, s.ba, 1000, { r: 6, kind: "needle", life: 2 }); sim.emit({ k: "snipe", x: e.x, y: e.y }); s.mode = "move"; s.t = 3 + sim.rng.next() * 1.2; s.str = sim.rng.sign(); }
      }
      break;
    }
    case "mine": {
      s.life -= dt; e.spin += dt * 2; if (s.arm > 0) s.arm -= dt;
      if ((s.arm <= 0 && dist < 85) || s.life <= 0) { e.dead = true; sim.mineBlast(e.x, e.y); }
      break;
    }
    default: break;
  }
  // gravity wells pull other enemies (not each other)
  e.x += e.vx * dt; e.y += e.vy * dt;
  // soft arena bounds
  const m = e.r + 6;
  if (e.x < m) { e.x = m; if (e.vx < 0) e.vx = -e.vx * 0.5; } else if (e.x > sim.W - m) { e.x = sim.W - m; if (e.vx > 0) e.vx = -e.vx * 0.5; }
  if (e.y < m) { e.y = m; if (e.vy < 0) e.vy = -e.vy * 0.5; } else if (e.y > sim.H - m) { e.y = sim.H - m; if (e.vy > 0) e.vy = -e.vy * 0.5; }
}

/** extra hit circles (snake segments). Returns boolean if it provided its own list. */
export function hitboxes(e, push) {
  push(e, e.x, e.y, e.r, -1);
  if (e.type === "snake") {
    const tr = e.st.trail, n = e.st.segs;
    for (let k = 0; k < n; k++) { const i = (k + 1) * 4; if (i * 2 + 1 >= tr.length) break; push(e, tr[i * 2], tr[i * 2 + 1], 11, k); }
  }
}

export function snakeSegPos(e, k) {
  const tr = e.st.trail; const i = (k + 1) * 4;
  if (i * 2 + 1 >= tr.length) return null;
  return [tr[i * 2], tr[i * 2 + 1]];
}

export function onDeath(e, sim) {
  switch (e.type) {
    case "pinwheel": for (let i = 0; i < 4; i++) { const a = e.spin + (i * TAU) / 4; const sh = sim.spawnEnemy("shard", e.x, e.y, { warp: 0, a }); if (sh) { sh.vx = Math.cos(a) * 280; sh.vy = Math.sin(a) * 280; } } break;
    case "well": sim.wellCollapse(e); break;
    case "nest": sim.emit({ k: "ring", x: e.x, y: e.y, r: 260, col: "orange" }); break;
    default: break;
  }
  if (e.parent) { const p = sim.enemyById(e.parent); if (p && p.st.kids > 0) p.st.kids--; }
}
