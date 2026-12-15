// Boss construction, multi-phase attack scheduling and pattern library (pure).
import { BOSSES } from "./data.js";
import { TAU, clamp, angDiff } from "./util.js";

let _bid = 100000;

export function makeBoss(index, cycle, sim) {
  const def = BOSSES[index % BOSSES.length];
  const hp = Math.round(def.hp * (sim.bossHpMul || 1) * (1 + 0.55 * cycle));
  const x = sim.W / 2, y = sim.H * 0.3;
  const e = {
    id: _bid++, type: "boss", def: { ...def, speed: 150 + index * 8, geoms: 40 }, bossIndex: index % BOSSES.length, cycle,
    x, y, vx: 0, vy: 0, a: 0, r: def.r, hp, maxHp: hp, age: 0, warp: 2.2, flash: 0, frozen: 0, dead: false, spin: 0, spd: 150, parent: 0, shield: 0, hidden: false, ph: 0,
    phase: 0, invuln: 0, rot: 0,
    st: { timers: [], spiral: null, busy: 0, mode: "", beamN: 0, trail: [], acc: 0, dashA: 0, t: 0, pulse: 0, blinkT: 0, noHit: true },
  };
  setPhase(e, 0, sim, true);
  return e;
}

function setPhase(e, p, sim, silent) {
  e.phase = p;
  const ph = e.def.phases[p];
  e.st.timers = ph.atk.map((a, i) => 1.6 + i * 0.7);   // deterministic stagger
  e.st.spiral = null;
  if (!silent) {
    e.invuln = 1.6; e.flash = 0.5;
    sim.clearEnemyBullets();
    sim.emit({ k: "bossphase", x: e.x, y: e.y, phase: p, name: e.def.name });
    sim.emit({ k: "ring", x: e.x, y: e.y, r: 520, col: e.def.col, big: true });
  }
}

export function bossHitboxes(e, push) {
  if (e.warp > 0) return;
  push(e, e.x, e.y, e.r, -1);
  if (e.def.move === "serpent") {
    const tr = e.st.trail, n = e.def.tail;
    for (let k = 0; k < n; k++) { const i = (k + 1) * 9; if (i * 2 + 1 >= tr.length) break; push(e, tr[i * 2], tr[i * 2 + 1], Math.max(14, e.r * 0.62 - k * 2.2), k); }
  }
  if (e.def.plates) {
    const n = e.def.plates;
    for (let k = 0; k < n; k++) { const a = e.rot + (k * TAU) / n; push(e, e.x + Math.cos(a) * (e.r + 36), e.y + Math.sin(a) * (e.r + 36), 32, 100 + k, true); }
  }
}

export function plateAngles(e) { const n = e.def.plates || 0, o = []; for (let k = 0; k < n; k++) o.push(e.rot + (k * TAU) / n); return o; }

function bul(sim, e, a, spd, o) { sim.fireBullet(e.x, e.y, a, spd, o); }

const PATTERNS = {
  ring(e, sim, a) { const off = sim.rng.angle(); for (let i = 0; i < a.n; i++) bul(sim, e, off + (i * TAU) / a.n, a.spd, { kind: "orb" }); sim.emit({ k: "pulse", x: e.x, y: e.y, col: e.def.col }); },
  aimed(e, sim, a) {
    const base = Math.atan2(sim.player.y - e.y, sim.player.x - e.x);
    for (let i = 0; i < a.n; i++) { const t = a.n === 1 ? 0 : i / (a.n - 1) - 0.5; bul(sim, e, base + t * a.spread * 2, a.spd, { kind: "dart", r: 6 }); }
    sim.emit({ k: "pulse", x: e.x, y: e.y, col: e.def.col });
  },
  spiral(e, sim, a) { e.st.spiral = { t: a.dur, acc: 0, rate: a.rate, arms: a.arms, ang: sim.rng.angle(), spd: a.spd, dir: sim.rng.sign() }; },
  summon(e, sim, a) {
    for (let i = 0; i < a.n; i++) { const an = sim.rng.angle(), rr = e.r + 30 + sim.rng.next() * 90; sim.spawnEnemy(a.type, clamp(e.x + Math.cos(an) * rr, 40, sim.W - 40), clamp(e.y + Math.sin(an) * rr, 40, sim.H - 40), { warp: 0.5 }); }
    sim.emit({ k: "pulse", x: e.x, y: e.y, col: e.def.col });
  },
  beam(e, sim, a) {
    const base = Math.atan2(sim.player.y - e.y, sim.player.x - e.x);
    const n = e.phase >= 2 ? 2 : 1, dir = sim.rng.sign();
    for (let i = 0; i < n; i++) sim.addBeam({ x: e.x, y: e.y, a: base - dir * a.sweep * 0.5 + i * Math.PI, w: 30, warn: 1.1, fire: 2.0, rot: dir * (a.sweep / 2.0), follow: e, owner: e.id });
  },
  charge(e, sim, a) { if (e.st.busy > 0) return false; e.st.busy = 1; e.st.mode = "tele"; e.st.t = 0.8; e.st.dashA = Math.atan2(sim.player.y - e.y, sim.player.x - e.x); e.st.dspd = a.spd; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "dash" }); },
  mines(e, sim, a) { for (let i = 0; i < a.n; i++) { const an = sim.rng.angle(), rr = 120 + sim.rng.next() * 380; sim.addMine(clamp(sim.player.x + Math.cos(an) * rr, 40, sim.W - 40), clamp(sim.player.y + Math.sin(an) * rr, 40, sim.H - 40)); } },
  pulse(e, sim, a) { if (e.st.busy > 0) return false; e.st.busy = 1; e.st.mode = "pulse"; e.st.t = 1.5; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "pulse" }); },
  wall(e, sim, a) {
    const horiz = sim.rng.chance(0.5), gapW = a.gap * 1000, spd = 230;
    if (horiz) { const gx = sim.player.x; for (let x = 30; x < sim.W; x += 58) if (Math.abs(x - gx) > gapW / 2) sim.fireBullet(x, 14, Math.PI / 2, spd, { kind: "orb", life: sim.H / spd + 1 }); }
    else { const gy = sim.player.y; for (let y = 30; y < sim.H; y += 58) if (Math.abs(y - gy) > gapW / 2) sim.fireBullet(14, y, 0, spd, { kind: "orb", life: sim.W / spd + 1 }); }
    sim.emit({ k: "warn", x: sim.player.x, y: sim.player.y, kind: "wall" });
  },
  blink(e, sim, a) { if (e.st.busy > 0) return false; e.st.busy = 1; e.st.mode = "blink"; e.st.t = 0.55; sim.emit({ k: "warn", x: e.x, y: e.y, kind: "blink" }); },
};

export function updateBoss(e, dt, sim) {
  if (e.flash > 0) e.flash -= dt;
  if (e.warp > 0) { e.warp -= dt; e.invuln = Math.max(e.invuln, 0.3); if (e.warp <= 0) sim.emit({ k: "bossstart", x: e.x, y: e.y, name: e.def.name, sub: e.def.sub, index: e.bossIndex }); return; }
  e.age += dt;
  if (e.invuln > 0) e.invuln -= dt;
  const P = sim.player, s = e.st, def = e.def;
  const dx = P.x - e.x, dy = P.y - e.y, dist = Math.hypot(dx, dy) || 1, ang = Math.atan2(dy, dx);
  const frozen = e.frozen > 0; if (frozen) e.frozen -= dt;
  // phase by hp fraction
  const frac = e.hp / e.maxHp;
  while (e.phase + 1 < def.phases.length && frac <= def.phases[e.phase + 1].at) setPhase(e, e.phase + 1, sim, false);
  const speedUp = 1 + e.phase * 0.18;

  // movement
  if (!frozen && s.busy === 0) {
    const mv = def.move;
    if (mv === "orbit") {
      const a = e.age * 0.32 * speedUp, tx = sim.W / 2 + Math.cos(a) * 620, ty = sim.H / 2 + Math.sin(a * 1.3) * 330;
      e.vx += (tx - e.x) * 1.6 * dt; e.vy += (ty - e.y) * 1.6 * dt; const sp = Math.hypot(e.vx, e.vy), mx = 230 * speedUp; if (sp > mx) { e.vx *= mx / sp; e.vy *= mx / sp; }
      e.vx *= 1 - 1.2 * dt; e.vy *= 1 - 1.2 * dt;
    } else if (mv === "serpent") {
      const side = Math.sin(e.age * 0.9) * 320, px = -dy / dist, py = dx / dist;
      const tx = P.x + px * side, ty = P.y + py * side, d = Math.hypot(tx - e.x, ty - e.y) || 1, sp = (190 + e.phase * 40) * (d > 200 ? 1 : 0.6);
      e.vx += ((tx - e.x) / d * sp - e.vx) * Math.min(1, 1.2 * dt); e.vy += ((ty - e.y) / d * sp - e.vy) * Math.min(1, 1.2 * dt);
    } else if (mv === "hover") {
      const want = 560, tx = sim.W / 2 + Math.cos(e.age * 0.2) * 520, ty = sim.H / 2 + Math.sin(e.age * 0.27) * 260;
      e.vx += (tx - e.x) * 0.9 * dt; e.vy += (ty - e.y) * 0.9 * dt; e.vx *= 1 - 1.5 * dt; e.vy *= 1 - 1.5 * dt;
      void want;
    } else { e.vx *= 1 - 3 * dt; e.vy *= 1 - 3 * dt; }
  }
  if (def.plates) e.rot += dt * (0.7 + e.phase * 0.35);
  e.spin += dt * (def.move === "orbit" ? 0.9 : 0.25); e.a = def.move === "serpent" ? Math.atan2(e.vy, e.vx) : ang;
  if (def.move === "serpent") { s.acc += Math.hypot(e.vx, e.vy) * dt; while (s.acc >= 5) { s.acc -= 5; s.trail.unshift(e.x, e.y); if (s.trail.length > 360) s.trail.length = 360; } }

  // busy actions
  if (s.busy) {
    s.t -= dt;
    if (s.mode === "tele") { e.vx *= 0.8; e.vy *= 0.8; e.flash = 0.05; if (s.t <= 0) { s.mode = "dash"; s.t = 0.9; } }
    else if (s.mode === "dash") { e.vx = Math.cos(s.dashA) * s.dspd; e.vy = Math.sin(s.dashA) * s.dspd; e.a = s.dashA; if (s.t <= 0 || e.x < 80 || e.y < 80 || e.x > sim.W - 80 || e.y > sim.H - 80) { s.mode = "rest"; s.t = 0.7; for (let i = 0; i < 10; i++) bul(sim, e, (i * TAU) / 10, 280, { kind: "orb" }); sim.emit({ k: "ring", x: e.x, y: e.y, r: 260, col: def.col }); } }
    else if (s.mode === "rest") { e.vx *= 0.9; e.vy *= 0.9; if (s.t <= 0) { s.busy = 0; s.mode = ""; } }
    else if (s.mode === "pulse") {
      e.flash = 0.04; sim.pullPlayer(e.x, e.y, 900, 1.0, dt);
      if (s.t <= 0) { sim.emit({ k: "ring", x: e.x, y: e.y, r: 700, col: def.col, big: true }); sim.knockPlayer(e.x, e.y, 800); for (let i = 0; i < 28; i++) bul(sim, e, (i * TAU) / 28, 330, { kind: "orb" }); s.busy = 0; s.mode = ""; }
    }
    else if (s.mode === "blink") {
      e.flash = 0.06;
      if (s.t <= 0) {
        const ox = e.x, oy = e.y, a = sim.rng.angle(), rr = 300 + sim.rng.next() * 160;
        e.x = clamp(P.x + Math.cos(a) * rr, 90, sim.W - 90); e.y = clamp(P.y + Math.sin(a) * rr, 90, sim.H - 90);
        sim.emit({ k: "blink", x: ox, y: oy, x2: e.x, y2: e.y, col: def.col });
        for (let i = 0; i < 10; i++) bul(sim, e, (i * TAU) / 10 + a, 300, { kind: "orb" });
        s.busy = 0; s.mode = "";
      }
    }
  }
  // spiral emitter
  if (s.spiral && !frozen) {
    const sp = s.spiral; sp.t -= dt; sp.acc -= dt;
    while (sp.acc <= 0) { sp.acc += sp.rate; sp.ang += 0.22 * sp.dir; for (let i = 0; i < sp.arms; i++) bul(sim, e, sp.ang + (i * TAU) / sp.arms, sp.spd, { kind: "orb" }); }
    if (sp.t <= 0) s.spiral = null;
  }
  // attack timers
  if (!frozen && e.invuln <= 0 && e.warp <= 0) {
    const atks = def.phases[e.phase].atk, rate = sim.bossRate || 1;
    for (let i = 0; i < atks.length; i++) {
      s.timers[i] -= dt * rate * speedUp * 0.9;
      if (s.timers[i] <= 0) {
        const a = atks[i], r = PATTERNS[a.p](e, sim, a);
        s.timers[i] = r === false ? 0.5 : a.every * (0.9 + sim.rng.next() * 0.25);
      }
    }
  }
  e.x += e.vx * dt; e.y += e.vy * dt;
  const m = e.r + 10;
  e.x = clamp(e.x, m, sim.W - m); e.y = clamp(e.y, m, sim.H - m);
  void angDiff;
}
