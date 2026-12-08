import test from "node:test";
import assert from "node:assert/strict";
import { Grid } from "../src/grid.js";
test("grid: explosion displaces nodes, wave propagates outward, energy decays, stays finite", () => {
  const g = new Grid(2800, 1600, 40);
  g.push(1400, 800, 300, 1400, 30);
  g.step(1 / 60);
  const k = g.idx(Math.round(1400 / 40) + 3, Math.round(800 / 40));
  assert.ok(Math.abs(g.dx[k]) > 0.1 || Math.abs(g.vx[k]) > 1, "nodes near the blast move");
  let e0 = 0, far = 0;
  for (let i = 0; i < 40; i++) { g.step(1 / 60); e0 = Math.max(e0, g.energy()); const f = g.idx(Math.round(1400 / 40) + 12, Math.round(800 / 40)); far = Math.max(far, Math.abs(g.dx[f]) + Math.abs(g.dy[f])); }
  assert.ok(far > 0.01, "ripple reaches distant nodes (" + far.toFixed(3) + ")");
  for (let i = 0; i < 60 * 8; i++) g.step(1 / 60);
  assert.ok(g.energy() < e0 * 0.02, "energy decays to rest"); for (let k2 = 0; k2 < g.n; k2++) assert.ok(Number.isFinite(g.dx[k2] + g.dy[k2] + g.dz[k2]));
  const g2 = new Grid(2800, 1600, 40); for (let i = 0; i < 600; i++) { g2.push(Math.random() * 2800, Math.random() * 1600, 400, 5000, 80); g2.step(1 / 60); } for (let k2 = 0; k2 < g2.n; k2++) assert.ok(Math.abs(g2.dx[k2]) <= 90.01 && Number.isFinite(g2.dy[k2]), "stability clamp");
});
