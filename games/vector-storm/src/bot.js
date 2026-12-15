// Autoplay bot. Used by the headless soak test AND by the in-browser ?bot=1 debug mode.
import { clamp } from "./util.js";

export class Bot {
  constructor(seed = 1) { this.s = seed >>> 0 || 1; this.pickT = 0; this.strafe = 1; this.strT = 0; }
  rnd() { this.s = (Math.imul(this.s, 1664525) + 1013904223) >>> 0; return this.s / 4294967296; }
  /** returns the input object for this frame */
  think(sim, dt) {
    const P = sim.player;
    if (sim.phase === "draft") { this.pickT += dt; if (this.pickT > 0.4) { this.pickT = 0; sim.pickCard(Math.floor(this.rnd() * sim.draft.cards.length)); } return {}; }
    let fx = 0, fy = 0, nearest = null, nd = 1e12, close = 0;
    for (const e of sim.enemies) {
      if (e.dead || e.warp > 0 || e.type === "mimic" && e.hidden) continue;
      const dx = P.x - e.x, dy = P.y - e.y, d2 = dx * dx + dy * dy, d = Math.sqrt(d2) || 1;
      if (e.type !== "anomaly" && d2 < nd && !(e.type === "guardian" && false)) { nd = d2; nearest = e; }
      const danger = e.type === "boss" ? e.r + 260 : e.type === "well" ? 330 : e.r + 190;
      if (d < danger) { const w = (1 - d / danger) ** 2 * (e.type === "swarm" ? 0.5 : 1); fx += (dx / d) * w * 4; fy += (dy / d) * w * 4; if (d < 260) close++; }
    }
    for (const b of sim.eb) { const dx = P.x - b.x, dy = P.y - b.y, d = Math.hypot(dx, dy) || 1; if (d < 170) { const along = (b.vx * dx + b.vy * dy) / (Math.hypot(b.vx, b.vy) * d); if (along < 0.2) continue; const w = (1 - d / 170) ** 1.5; const px = -b.vy, py = b.vx, pl = Math.hypot(px, py) || 1, side = (px * dx + py * dy) >= 0 ? 1 : -1; fx += (px / pl) * side * w * 3.5; fy += (py / pl) * side * w * 3.5; } }
    for (const b of sim.beams) { if (b.t < b.warn - 0.1 && !b.rain) { /* wide berth during telegraph */ } const dx = P.x - b.x, dy = P.y - b.y, ca = Math.cos(b.a), ca2 = Math.sin(b.a), perp = -dx * ca2 + dy * ca; if (Math.abs(perp) < b.w + 120) { fx += -ca2 * Math.sign(perp || 1) * 3; fy += ca * Math.sign(perp || 1) * 3; } }
    // walls
    const m = 220; if (P.x < m) fx += (1 - P.x / m) * 2.5; if (P.x > sim.W - m) fx -= (1 - (sim.W - P.x) / m) * 2.5; if (P.y < m) fy += (1 - P.y / m) * 2.5; if (P.y > sim.H - m) fy -= (1 - (sim.H - P.y) / m) * 2.5;
    // pickups
    let best = null, bd = 520 * 520;
    for (const g of sim.geoms) { const d = (g.x - P.x) ** 2 + (g.y - P.y) ** 2; if (d < bd) { bd = d; best = g; } }
    for (const g of sim.pups) { const d = (g.x - P.x) ** 2 + (g.y - P.y) ** 2; if (d < bd * 1.5) { bd = d; best = g; } }
    const dangerMag = Math.hypot(fx, fy);
    if (best && dangerMag < 1.6) { const dx = best.x - P.x, dy = best.y - P.y, d = Math.hypot(dx, dy) || 1; fx += (dx / d) * 0.9; fy += (dy / d) * 0.9; }
    // stay central, keep strafing
    this.strT -= dt; if (this.strT <= 0) { this.strT = 1.2 + this.rnd() * 1.5; this.strafe = this.rnd() < 0.5 ? -1 : 1; }
    if (nearest) { const dx = nearest.x - P.x, dy = nearest.y - P.y, d = Math.hypot(dx, dy) || 1; fx += (-dy / d) * this.strafe * 0.7; fy += (dx / d) * this.strafe * 0.7; if (d > 480) { fx += (dx / d) * 0.35; fy += (dy / d) * 0.35; } }
    fx += (sim.W / 2 - P.x) / sim.W * 0.8; fy += (sim.H / 2 - P.y) / sim.H * 0.8;
    const l = Math.hypot(fx, fy) || 1;
    const inp = { mx: fx / Math.max(1, l), my: fy / Math.max(1, l), fire: false, ax: 1, ay: 0, bomb: false, ability: false, assist: 0 };
    // aim with lead
    let tgt = null, td = 1e12;
    for (const e of sim.enemies) { if (e.dead || e.warp > 0 || e.type === "anomaly" || e.hidden) continue; if (e.type === "guardian") { /* prefer flanking */ } const dx = e.x - P.x, dy = e.y - P.y, d2 = dx * dx + dy * dy; const pr = e.type === "boss" ? 0.3 : e.type === "mine" ? 4 : 1; if (d2 * pr < td) { td = d2 * pr; tgt = e; } }
    if (tgt) { const d = Math.sqrt((tgt.x - P.x) ** 2 + (tgt.y - P.y) ** 2), t = d / sim.stats.bspeed; const ax = tgt.x + tgt.vx * t - P.x, ay = tgt.y + tgt.vy * t - P.y, al = Math.hypot(ax, ay) || 1; inp.ax = ax / al; inp.ay = ay / al; inp.fire = d < 900; }
    if (sim.player.bombs > 0 && (close >= 7 || (sim.player.lives <= 1 && close >= 4) || (sim.boss && sim.boss.hp / sim.boss.maxHp < 0.5 && this.rnd() < 0.002))) inp.bomb = true;
    if (close >= 3 && P.abilityCd <= 0 && this.rnd() < 0.05) inp.ability = true;
    inp.mx = clamp(inp.mx, -1, 1); inp.my = clamp(inp.my, -1, 1);
    return inp;
  }
}
