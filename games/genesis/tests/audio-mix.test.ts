// The mix (owner 2026-12: "an odd sound, almost like heavy wind blowing ... always"): the sea is as loud as its waves, a
// river is heard from its bed, birds keep the seasons, a village sleeps at night, and a fight is heard where it is fought.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeAudio } from './audio-fakectx.ts';
import { createAudio } from '../src/audio/engine.ts';
import { SceneProbe, type AudioScene, type ScenePlanet } from '../src/audio/scene.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import { AnimState, type FieldName, type PlanetParams, type SettlementView } from '../src/sim/types.ts';

const R = 3000;
const grid = getGrid(64);
const contexts = installFakeAudio();
type Field = (p: [number, number, number]) => number;

function planet(f: Partial<Record<FieldName, Field | number>>, o: { sun?: [number, number, number]; towns?: SettlementView[]; agents?: unknown; tilt?: number; day?: number } = {}): ScenePlanet {
  const fields = new Map<FieldName, Float32Array>();
  const P = grid.pos;
  for (const [k, g] of Object.entries(f) as [FieldName, Field | number][]) {
    const a = new Float32Array(grid.count);
    for (let i = 0; i < grid.count; i++) a[i] = typeof g === 'number' ? g : g([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]]);
    fields.set(k, a);
  }
  for (const k of ['windY', 'windZ'] as const) if (fields.has('windX')) fields.set(k, new Float32Array(grid.count));
  const params = {
    radius: R, gravity: 9.8, dayHours: 24, axialTilt: o.tilt ?? 0, spin: 0, sunFrozen: false, seasonPinned: null, seaLevel: 0, magnetism: 1,
    atmosphere: { pressure: 1, o2: 0.21, co2: 0.0004, n2: 0.78, methane: 0, dust: 0, tint: null, toxicity: 0 },
    orbit: { parent: -1, a: 1e7, e: 0, inc: 0, phase0: 0, period: 17280, node: 0 }, cloudiness: 0.3, globalWeather: null, kind: 'terran',
    year: 1, dayOfYear: o.day ?? 0, yearDays: 12, hourAtLon0: 12,
  } as PlanetParams;
  return { id: 0, grid, params, fields, settlements: o.towns ?? [], weather: [], disasters: [], agents: o.agents as never, center: [0, 0, 0], quat: [0, 0, 0, 1], sunDir: o.sun ?? [0, 0, 1] };
}
const at = (p: ScenePlanet, alt: number): AudioScene => new SceneProbe().probe({ planets: [p] }, { pos: [0, 0, R + alt], quat: [0, 0, 0, 1], planet: 0, altitude: alt });

test('the sea is as loud as its waves: next to nothing on a calm day, a roar in a storm wind', () => {
  const sea = (v: number): AudioScene => at(planet({ water: 30, salinity: 1, temperature: 15, windX: v }), 30);
  assert.ok(sea(1).layers.sea < 0.08, `calm ${sea(1).layers.sea}`);
  assert.ok(sea(8).layers.sea > sea(1).layers.sea * 2);
  assert.ok(sea(16).layers.sea > 0.6, `storm ${sea(16).layers.sea}`);
  const shore = (v: number): AudioScene => at(planet({ water: (p) => (p[0] > 0.004 ? 6 : 0), salinity: (p) => (p[0] > 0.004 ? 1 : 0), temperature: 15, windX: v }), 20);
  assert.ok(shore(14).layers.surf > shore(1).layers.surf * 1.8, 'the surf too');
  assert.ok(shore(1).layers.surf > 0.15, 'but waves always break a little at the sea');
});

test('height is no wind: nothing opens the wind bed at any height in the winds most days have', () => {
  for (const alt of [2, 60, 250, 500, 900]) assert.ok(at(planet({ biome: 6, grass: 0.8, temperature: 18, windX: 6 }), alt).layers.wind === 0, `${alt} m`);
});

test('a river is heard from its bed, a brook as a brook; still water does not run', () => {
  const f = (depth: number, flow: number): Partial<Record<FieldName, Field | number>> => ({
    biome: 6, grass: 0.6, temperature: 15, salinity: 0,
    water: (p) => (Math.abs(p[0] - 0.02) < 0.012 ? depth : 0), flowY: (p) => (Math.abs(p[0] - 0.02) < 0.012 ? flow : 0), flowX: 0, flowZ: 0,
  });
  const river = at(planet(f(3, 0.3)), 25), brook = at(planet(f(0.3, 0.3)), 25), pond = at(planet(f(3, 0)), 25);
  assert.ok(river.layers.river > 0.2, `river ${river.layers.river}`);
  assert.ok(river.riverBody && river.riverBody[0] > 0, 'on the side where it runs');
  assert.ok(brook.layers.stream > brook.layers.river, `brook ${brook.layers.stream} / ${brook.layers.river}`);
  assert.ok(pond.layers.river + pond.layers.stream < 0.02);
  assert.ok(pond.layers.lap > 0.05, 'a pond laps');
  assert.ok(river.layers.sea < 0.02, 'a river is no sea');
});

test('birds thin out in the winter of their own latitude', () => {
  // the camera stands at 50 degrees north of the axis +y; the sun stands over the summer or the winter side
  const wood = { biome: 7, tree: 0.8, grass: 0.4, temperature: 15 };
  const u: [number, number, number] = [0, Math.sin(0.87), Math.cos(0.87)];
  const birds = (sunY: number): number => {
    const p = planet(wood, { tilt: 0.41, sun: [0, sunY, Math.sqrt(1 - sunY * sunY)] });
    return new SceneProbe().probe({ planets: [p] }, { pos: [u[0] * (R + 8), u[1] * (R + 8), u[2] * (R + 8)], quat: [0, 0, 0, 1], planet: 0, altitude: 8 }).layers.birds;
  };
  const summer = birds(Math.sin(0.4)), winter = birds(-Math.sin(0.4));
  assert.ok(summer > 0.3, `summer ${summer}`);
  assert.ok(winter < summer * 0.6, `winter ${winter} of ${summer}`);
});

const town: SettlementView = {
  id: 4, name: 'Aru', species: 0, pos: [0.005, 0, 1], population: 80, agents: 40, cohort: 0, alignment: 0.6, belief: 0.5, god: 0,
  era: 'bronze', color: 0, polity: 1, language: 2, nightLight: 0, knowledgeCount: 10, flags: 0,
} as SettlementView;
/** `n` people in the town, each in the state `anim(i)` */
function people(n: number, anim: (i: number) => number, spread = 0.01): unknown {
  const pos = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { const a = i * 2.4; pos[i * 3] = 0.005 + Math.cos(a) * spread; pos[i * 3 + 1] = Math.sin(a) * spread; pos[i * 3 + 2] = Math.sqrt(1 - pos[i * 3] ** 2 - pos[i * 3 + 1] ** 2); }
  return { count: n, pos, anim: Uint8Array.from({ length: n }, (_, i) => anim(i)), group: new Int32Array(n).fill(4) };
}
const meadow = { biome: 6, grass: 0.5, temperature: 16 };

test('a village by day talks and works; at midnight it is next to silent', async () => {
  const day = planet(meadow, { towns: [town], agents: people(40, (i) => (i < 6 ? AnimState.chop : i < 12 ? AnimState.build : i < 20 ? AnimState.work : AnimState.walk)) });
  const night = planet(meadow, { towns: [town], sun: [0, 0, -1], agents: people(40, (i) => (i < 34 ? AnimState.sleep : AnimState.idle)) });
  const T = (p: ScenePlanet) => at(p, 30).emitters.find((e) => e.kind === 'crowd')!.town!;
  assert.ok(T(day).awake > 0.9 && T(day).chop === 6 && T(day).build === 6, JSON.stringify(T(day)));
  assert.ok(T(night).awake < 0.1, JSON.stringify(T(night)));
  // what the engine plays from it in three minutes
  const run = async (p: ScenePlanet): Promise<{ talk: number; bouts: number }> => {
    const a: any = createAudio({ portal: false, unlockTarget: null, seed: 9 } as never);
    await a.start();
    a.warm(true);
    let bouts = 0;
    const play = a.play.bind(a);
    a.play = (cue: string, o: unknown) => { if (/^(work|town)\./.test(cue)) bouts++; return play(cue, o); };
    const ctx = contexts[contexts.length - 1];
    a.setListener({ pos: [0, 0, R + 30], quat: [0, 0, 0, 1] }, 0, 30);
    for (let i = 0; i < 1800; i++) { ctx.currentTime = i / 10; a.update({ planets: [p], pendingEvents: [] }, 0.1); }
    const em = [...a.emitters.voices.values()].find((e: any) => e.kind === 'crowd') as any;
    const talk = em.knobs.talk.p.value * em.level;
    a.dispose();
    return { talk, bouts };
  };
  const d = await run(day), n = await run(night);
  assert.ok(d.bouts > 30, `${d.bouts} bouts of work and life by day`);
  assert.ok(n.bouts < d.bouts / 6, `${n.bouts} at night`);
  assert.ok(20 * Math.log10(d.talk / n.talk) > 12, `talk ${d.talk.toFixed(3)} by day, ${n.talk.toFixed(3)} at midnight`);
});

test('a fight is heard where it is fought, from the people who fight', () => {
  const p = planet(meadow, { towns: [town], agents: people(40, (i) => (i < 24 ? AnimState.fight : AnimState.flee)) });
  const near = at(p, 40).emitters.find((e) => e.kind === 'fight');
  assert.ok(near && near.level > 0.2 && near.size === 24, JSON.stringify(near));
  const high = at(p, 900).emitters.find((e) => e.kind === 'fight');
  assert.ok(!high || high.level < near!.level * 0.5, 'and fades with distance');
  assert.ok(!at(planet(meadow, { towns: [town], agents: people(40, () => AnimState.walk) }), 40).emitters.some((e) => e.kind === 'fight'));
});
