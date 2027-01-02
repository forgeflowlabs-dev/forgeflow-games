// The barren world from space (2027-01-02, render/planet/airlessmap.ts): the opening's first picture was a soft lump. Its far
// picture draws the sim's own craters, crisp: the generator's random stream is replayed, so it must stay in step with
// world/planet.ts, and the list must be refused on ground it was not made for. Nothing of it may reach a world with air.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../src/sim/sim.ts';
import { IMPACTS, craterInGround, makeImpacts, replayImpacts } from '../src/render/planet/airlessmap.ts';

const src = (f: string): string => readFileSync(new URL(`../src/render/planet/${f}`, import.meta.url), 'utf8');
const kinds = JSON.parse(readFileSync(new URL('../src/data/planetkinds.json', import.meta.url), 'utf8')).kinds as { id: string; relief: { craters: number; craterMax: number } }[];

test('the far picture of a barren world has the craters of its own ground', () => {
  for (const [id, v] of Object.entries(IMPACTS)) { const k = kinds.find((x) => x.id === id)!; assert.deepEqual(v, [k.relief.craters, k.relief.craterMax], id); }
  const sim = new Sim({ seed: 7, scenario: 'barren' });
  const p = [...sim.u.planets.values()][0], g = p.grid, S = p.f.surface, R = p.st.radius;
  const list = replayImpacts(p.seed, 'barren', g)!, n = list.length / 4, last: number[] = [];
  for (let i = n - 60; i < n; i++) last.push(craterInGround(list, i, g, S, R));
  last.sort((a, b) => a - b);
  assert.ok(last[30] > 0.45, `the last craters are in the ground (median ${last[30].toFixed(2)} of their depth)`);
  const a = makeImpacts(p.seed, 'barren', g, R, S, p.f.ash), b = makeImpacts(p.seed, 'barren', g, R, S, p.f.ash);
  assert.ok(a.own && a.count > 8000 && a.count < 24001 && a.rays.length >= 6, `${a.count} craters, ${a.rays.length} with rays`);
  assert.deepEqual(a.data, b.data, 'the same world every time');
  // small ones far outnumber large ones, down to 24 m; every level they fell on is a height the ground can have
  let small = 0, mid = 0, lo = 0, hi = 0;
  for (let i = 0; i < a.count; i++) { const r = a.data[i * 8 + 3]; if (r < 48) small++; else if (r < 96) mid++; assert.ok(r >= 23.9); lo = Math.min(lo, a.data[i * 8 + 4]); hi = Math.max(hi, a.data[i * 8 + 4]); }
  assert.ok(small > 2.5 * mid, `${small} against ${mid}`);
  assert.ok(lo > -250 && hi < 120, `levels ${lo.toFixed(0)}..${hi.toFixed(0)} m`);
  // another world's stream does not fit this ground
  assert.equal(makeImpacts(p.seed + 1, 'barren', g, R, S, p.f.ash).own, false);
});

test('only a world without air has it: the terrain of every other world shades as before', () => {
  const TM = src('terrainmat.ts'), PV = src('planetview.ts'), AM = src('airlessmap.ts');
  assert.match(PV, /const want = ctx\.primary && !this\.atmo\.has/);
  assert.match(PV, /uCoverT\.value = map \? map\.target!\.texture : u\.uCloudCov\.value/, 'with air the terrain reads its clouds');
  // every block the terrain takes from it stands behind a uniform that is 0 without the map
  for (const k of ['AIRLESS_SURFACE', 'AIRLESS_SHADOW', 'AIRLESS_NIGHT', 'AIRLESS_VERT']) {
    assert.ok(TM.includes(`\${${k}}`), k);
    const body = new RegExp(`export const ${k} = MOONMAP \\? /\\* glsl \\*/ \`\\s*(?:if \\()([^\\n]*)`).exec(AM);
    assert.ok(body && /uAirless(V)?\.[xz] > 0\.0/.test(body[1]), `${k} is gated`);
  }
  assert.equal(TM.match(/\$\{AIRLESS_VERT\}/g)!.length, 2, 'the ground and its shadow caster move together');
});
