// The wind bed (scene.ts lay.wind): owner 2026-11-13 heard the wind "always", and again 2026-12: "almost like heavy wind
// blowing ... always". It is heard only when it really blows (7 m/s and more), never in still air however high the
// camera stands (height had opened it: at 500 m it was the loudest thing in the game), and with hysteresis, so a wind at
// the threshold does not flutter. What a breeze is heard in are leaves and crops.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SceneProbe, type ScenePlanet, type SceneWorld } from '../src/audio/scene.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import type { FieldName, PlanetParams } from '../src/sim/types.ts';

const R = 3000;
const grid = getGrid(64);

function planet(windSpeed: number): ScenePlanet {
  const fields = new Map<FieldName, Float32Array>();
  const mk = (v: number): Float32Array => new Float32Array(grid.count).fill(v);
  fields.set('biome', mk(7)); fields.set('temperature', mk(21));
  fields.set('windX', mk(windSpeed)); fields.set('windY', mk(0)); fields.set('windZ', mk(0));
  const params = {
    radius: R, gravity: 9.8, dayHours: 24, axialTilt: 0, spin: 0, sunFrozen: false, seasonPinned: null, seaLevel: 0, magnetism: 1,
    atmosphere: { pressure: 1, o2: 0.21, co2: 0.0004, n2: 0.78, methane: 0, dust: 0, tint: null, toxicity: 0 },
    orbit: { parent: -1, a: 1e7, e: 0, inc: 0, phase0: 0, period: 17280, node: 0 }, cloudiness: 0.3, globalWeather: null, kind: 'terran',
    year: 1, dayOfYear: 0, yearDays: 12, hourAtLon0: 12,
  } as PlanetParams;
  return { id: 0, grid, params, fields, settlements: [], weather: [], disasters: [], center: [0, 0, 0], quat: [0, 0, 0, 1], sunDir: [0, 0, 1] };
}

function wind(speed: number, alt: number, probe = new SceneProbe()): number {
  const w: SceneWorld = { planets: [planet(speed)] };
  return probe.probe(w, { pos: [0, 0, R + alt], quat: [0, 0, 0, 1], planet: 0, altitude: alt }).layers.wind;
}

test('still and gentle air: the wind bed is silent, at every height', () => {
  for (const alt of [1, 3, 8, 14, 60, 250, 650, 1400]) for (const v of [0, 3, 5]) assert.equal(wind(v, alt), 0, `wind bed at ${alt} m in ${v} m/s`);
});

test('the bed returns when it really blows, a little more so aloft', () => {
  assert.ok(wind(14, 3) > 0.1, 'a strong wind is heard');
  assert.ok(wind(22, 3) > wind(14, 3) * 2, 'a gale is much louder');
  assert.ok(wind(14, 400) > wind(14, 3), 'the same wind is stronger above the ground');
});

test('hysteresis: a wind hovering at the threshold does not flutter the bed on and off', () => {
  const rising = new SceneProbe();
  assert.equal(wind(8.5, 3, rising), 0, 'from silence it stays silent');
  const heard = new SceneProbe();
  assert.ok(wind(16, 3, heard) > 0, 'up');
  assert.ok(wind(8.5, 3, heard) > 0, 'the same wind stays heard once the bed is up');
  assert.equal(wind(0, 3, heard), 0, 'silent again in still air');
});

test('a breeze is heard in what it moves: leaves in a wood, ears in a field, nothing over bare ground', () => {
  const at = (v: number, cover: Partial<Record<FieldName, number>>): { leaves: number; crops: number; wind: number } => {
    const p = planet(v);
    for (const [k, x] of Object.entries(cover)) (p.fields as Map<FieldName, Float32Array>).set(k as FieldName, new Float32Array(grid.count).fill(x));
    return new SceneProbe().probe({ planets: [p] }, { pos: [0, 0, R + 8], quat: [0, 0, 0, 1], planet: 0, altitude: 8 }).layers;
  };
  const wood = at(5, { tree: 0.8 }), field = at(5, { crop: 0.8 }), bare = at(5, {});
  assert.ok(wood.leaves > 0.1, `leaves ${wood.leaves}`);
  assert.ok(field.crops > 0.05, `crops ${field.crops}`);
  assert.ok(bare.leaves < 0.01 && bare.crops < 0.01 && bare.wind === 0);
  assert.ok(at(0, { tree: 0.8 }).leaves < wood.leaves * 0.2, 'and a still wood is still');
});
