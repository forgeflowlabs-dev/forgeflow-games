// FPS-WATER (stage 1, second round): the river's sheet and colour, the wet beach.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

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
  assert.match(src('ocean.ts'), /float fresh = \(1\.0 - smoothstep\(0\.3, 0\.8, F\.w\)\) \* smoothstep\(0\.3, 1\.2, length\(F\.xyz\)\);/);
});

test('beach sand over turf gets its wet band, dark and without a mirror sheen that would hide it', () => {
  const t = src('terrainmat.ts');
  assert.match(t, /vegTotal \* \(1\.0 - beachWet\)/);
  assert.match(t, /wet \* beachWet/);
});

test('a flooded meadow gets a mud bed and a water line; seas, deep lakes and sand keep theirs', () => {
  const m = src('terrainmat.ts').match(/smoothstep\(0\.55, 0\.8, vF2\.x\) \* \(1\.0 - smoothstep\(2\.0, 3\.5, vF4\.z\)\) \* \(1\.0 - smoothstep\(0\.05, 0\.3, sand\)\)/);
  assert.ok(m);
  const mud = (grass: number, depth: number, sand: number): number => ss(0.55, 0.8, grass) * (1 - ss(2, 3.5, depth)) * (1 - ss(0.05, 0.3, sand));
  assert.ok(mud(0.94, 1.4, 0) > 0.99);                              // the town's pond cell
  for (const [g, d, s] of [[0, 12, 0], [0.45, 10, 0], [0.9, 1.4, 0.5]]) assert.equal(mud(g, d, s), 0);
  assert.match(src('oceanfast.ts'), /mix\(0\.06, 0\.18, smoothstep\(0\.02, 0\.12, vSalt\)\)/);
});

test('values taken past a triangle rim cannot blow up the water light', () => {
  const f = src('oceanfast.ts');
  assert.match(f, /exp\(-max\(vF3Ext\.rgb, 0\.0\) \* pathLen\)/);
  assert.match(f, /max\(vF3Sun\.rgb, 0\.0\)/);
});
