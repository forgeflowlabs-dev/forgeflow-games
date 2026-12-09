// Understone worldgen benchmark: N generations of a WxH world, reports median / p95 of WALL and CPU time for generateWorld and for the dungeon placement
// slice (world.__dungeonMs). CPU time (process.cpuUsage) is largely independent of other processes on the machine; wall time is not, so a fixed
// busy-loop "machine speed probe" runs before every generation and the report flags runs where the probe was > 1.5x slower than the fastest probe
// (i.e. the machine was under load) - those runs are listed separately and excluded from the "quiet" statistics.
//   node bench_worldgen.mjs [width=5000] [runs=10]
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const imp = (p) => import('file:///' + join(here, p).replace(/\\/g, '/'));
globalThis.window = globalThis.window ?? new EventTarget();
const mem = new Map();
globalThis.localStorage = globalThis.localStorage ?? { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => { mem.set(k, String(v)); }, removeItem: (k) => { mem.delete(k); } };
const { World } = await imp('js/world/world.js');
const { generateWorld } = await imp('js/world/worldgen.js');
const width = +(process.argv[2] ?? 5000), runs = +(process.argv[3] ?? 10);
const probe = () => { const t0 = performance.now(); let x = 0; for (let i = 0; i < 3e7; i++) x = (x + i * 7) | 0; return performance.now() - t0 + (x === 12345 ? 1 : 0); };
const q = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
const rows = [];
for (let i = 0; i < runs; i++) {
  const pr = probe();
  const world = new World(width, 600, 777 + i * 131);
  const c0 = process.cpuUsage(), t0 = performance.now();
  generateWorld(world, () => {});
  const wall = performance.now() - t0, c1 = process.cpuUsage(c0);
  rows.push({ i, probe: pr, wall, cpu: (c1.user + c1.system) / 1000, dungeonWall: world.__dungeonMs ?? 0, n: (world.structures.dungeons ?? []).length });
}
const best = Math.min(...rows.map((r) => r.probe));
const quiet = rows.filter((r) => r.probe <= best * 1.5), loaded = rows.filter((r) => r.probe > best * 1.5);
const stat = (rs, k) => `median ${q(rs.map((r) => r[k]), 0.5).toFixed(0)} ms, p95 ${q(rs.map((r) => r[k]), 0.95).toFixed(0)} ms, max ${Math.max(...rs.map((r) => r[k])).toFixed(0)} ms`;
console.log(`worldgen benchmark: ${width} wide x ${runs} runs (structures per world: ${[...new Set(rows.map((r) => r.n))].join('/')})`);
console.log(`machine probe: fastest ${best.toFixed(0)} ms; ${loaded.length} of ${runs} runs started while the probe was > 1.5x slower (machine under load)`);
console.log(`ALL runs   generateWorld wall: ${stat(rows, 'wall')} | cpu: ${stat(rows, 'cpu')}`);
console.log(`ALL runs   dungeon placement wall: ${stat(rows, 'dungeonWall')}`);
if (quiet.length) { console.log(`QUIET runs (${quiet.length}) generateWorld wall: ${stat(quiet, 'wall')} | cpu: ${stat(quiet, 'cpu')}`); console.log(`QUIET runs (${quiet.length}) dungeon placement wall: ${stat(quiet, 'dungeonWall')}`); }
for (const r of rows) console.log(`  run ${r.i}: probe ${r.probe.toFixed(0)} ms${r.probe > best * 1.5 ? ' (LOADED)' : ''}  gen wall ${r.wall.toFixed(0)} cpu ${r.cpu.toFixed(0)}  dungeons ${r.dungeonWall.toFixed(0)}`);
