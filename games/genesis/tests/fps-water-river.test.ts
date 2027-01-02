// FPS-WATER (stage 1, second round): the river's sheet and colour, the wet beach, run-up, glitter, the page reserve.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PagePool } from '../src/render/planet/chunks.ts';

const src = (f: string): string => readFileSync(new URL(`../src/render/planet/${f}`, import.meta.url), 'utf8');
const ss = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

test('river colour fades with the salt: no edge along the sim triangle beside a 4.5 m/s river mouth', () => {
  assert.match(src('oceanfast.ts'), /smoothstep\(0\.15, 0\.6, flowSpd\)\$\{RIVERBED \? ' \* \(1\.0 - smoothstep\(0\.1, 0\.9, vSalt\)\)'/);
  // from the sea cell (flow 0.03, salt 1) to the river cell (flow 4.5, salt 0)
  const step = (k: (t: number) => number): number => { let m = 0; for (let i = 0; i < 50; i++) m = Math.max(m, Math.abs(k((i + 1) / 50) - k(i / 50))); return m; };
  const flow = (t: number): number => 0.03 + 4.47 * t;
  const was = step((t) => ss(0.15, 0.6, flow(t))), now = step((t) => ss(0.15, 0.6, flow(t)) * (1 - ss(0.1, 0.9, 1 - t)));
  assert.ok(now < 0.05 && was > 0.25, `steepest step ${was.toFixed(3)} -> ${now.toFixed(3)}`);
});

test('the sheet lifts over the bed only where a river runs (dry cells carry salinity 0 too)', () => {
  assert.match(src('ocean.ts'), /float fresh = \(1\.0 - smoothstep\(0\.3, 0\.8, rF\.w\)\) \* smoothstep\(0\.3, 1\.2, length\(rF\.xyz\)\);/);
});

test('an idle page survives a zoom and goes after the idle time', () => {
  const pool = new PagePool();
  let gone = 0;
  const page = (): never => ({ mesh: { material: null, layers: { mask: 1 }, name: '' }, cold: true, setParent() {}, reset() {}, dispose() { gone++; } }) as never;
  for (let i = 0; i < 40; i++) pool.give(page(), null as never);
  pool.trim(60);
  assert.equal(pool.count, 32);
  pool.frame += 901;
  pool.trim(60);
  assert.equal(pool.count, 6);
  assert.equal(gone, 34);
});
