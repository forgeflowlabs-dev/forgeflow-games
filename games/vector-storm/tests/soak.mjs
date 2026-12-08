// Headless soak: a bot plays 10 simulated minutes per scenario. Asserts: no exceptions, no NaN, bounded entity
// counts, bounded heap growth. Reports CPU cost per sim step. Run: node --expose-gc tests/soak.mjs
import { Sim } from "../src/sim.js";
import { Bot } from "../src/bot.js";
import { MAX_ENEMIES } from "../src/data.js";

const FINITE = (v) => Number.isFinite(v);
function scan(sim, tag) {
  const P = sim.player;
  for (const k of ["x", "y", "vx", "vy", "aim"]) if (!FINITE(P[k])) throw new Error(`${tag}: player.${k} not finite`);
  for (const arr of [sim.enemies, sim.pb, sim.eb, sim.geoms, sim.pups]) for (const o of arr) if (!FINITE(o.x) || !FINITE(o.y)) throw new Error(`${tag}: NaN entity ${o.type || ""}`);
  if (!FINITE(sim.sc.score) || sim.sc.mult < 1 || sim.sc.mult > 99) throw new Error(`${tag}: bad score state`);
}
const scenarios = [
  { name: "survival-normal-god", o: { mode: "survival", difficulty: "normal", seed: 101, god: true }, respawn: false },
  { name: "survival-insane-god-wave20", o: { mode: "survival", difficulty: "insane", seed: 202, god: true, startWave: 20 }, respawn: false },
  { name: "bossrush-god", o: { mode: "bossrush", difficulty: "hard", seed: 303, god: true }, respawn: true },
  { name: "daily-playing-for-real", o: { mode: "daily", difficulty: "normal", seed: 404 }, respawn: true },
];
let failed = false;
for (const sc of scenarios) {
  let sim = new Sim(sc.o), bot = new Bot(sc.o.seed);
  const steps = 60 * 60 * 10, costs = new Float64Array(steps);
  const max = { e: 0, eb: 0, pb: 0, g: 0, ev: 0 }; let runs = 1, maxWave = 0, evCount = 0, kills = 0;
  if (global.gc) global.gc(); const heap0 = process.memoryUsage().heapUsed; let heapMid = 0;
  try {
    for (let i = 0; i < steps; i++) {
      const t0 = performance.now();
      sim.step(1 / 60, bot.think(sim, 1 / 60));
      const ev = sim.drain(); evCount += ev.length; max.ev = Math.max(max.ev, ev.length);
      costs[i] = performance.now() - t0;
      max.e = Math.max(max.e, sim.enemies.length); max.eb = Math.max(max.eb, sim.eb.length); max.pb = Math.max(max.pb, sim.pb.length); max.g = Math.max(max.g, sim.geoms.length);
      maxWave = Math.max(maxWave, sim.wave);
      if (i % 120 === 0) scan(sim, sc.name);
      if (i === steps >> 1) { if (global.gc) global.gc(); heapMid = process.memoryUsage().heapUsed; }
      if ((sim.phase === "over" || sim.phase === "victory") && sc.respawn) { kills += sim.run.kills; sim = new Sim({ ...sc.o, seed: sc.o.seed + runs }); bot = new Bot(runs); runs++; }
    }
    if (global.gc) global.gc(); const heap1 = process.memoryUsage().heapUsed;
    const sorted = Float64Array.from(costs).sort(); const avg = costs.reduce((a, b) => a + b, 0) / steps;
    const p99 = sorted[Math.floor(steps * 0.99)], mx = sorted[steps - 1];
    const bounded = max.e <= MAX_ENEMIES + 60 && max.eb <= 700 && max.pb <= 430 && max.g <= 330;
    const heapGrowth = (heap1 - heapMid) / 1048576;
    console.log(`${sc.name}: OK  sim-min=10 wave=${maxWave} runs=${runs} kills=${kills + sim.run.kills} | max enemies=${max.e} ebullets=${max.eb} pbullets=${max.pb} geoms=${max.g} events/step=${max.ev} | cpu/step avg=${avg.toFixed(3)}ms p99=${p99.toFixed(3)}ms max=${mx.toFixed(2)}ms | heap0=${(heap0 / 1048576).toFixed(1)}MB heap(mid->end)=${heapGrowth.toFixed(1)}MB`);
    if (!bounded) throw new Error("entity counts exceeded bounds");
    if (global.gc && heapGrowth > 40) throw new Error("heap grew " + heapGrowth.toFixed(1) + "MB in second half");
  } catch (e) { failed = true; console.log(`${sc.name}: FAIL ${e.stack || e}`); }
}
process.exit(failed ? 1 : 0);
