// What the audit of 2026-12 found broken in the sound engine (_harness/arc-work/audit/audio.md): sound that never came
// back after the system had paused it, a far thunder that silenced a near one, a hand twelve decibels louder in a slow
// picture, music that ran dry between slow frames, and moments without a sound.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeAudio, type FakeContext, type FakeParam } from './audio-fakectx.ts';
import { createAudio } from '../src/audio/engine.ts';
import { CueGate, commandCue, cueFor } from '../src/audio/eventmap.ts';
import { SFX } from '../src/audio/sfx.ts';
import { lookahead } from '../src/audio/musicplayer.ts';
import { getGrid } from '../src/sim/grid/icogrid.ts';
import type { ScenePlanet, SceneWorld } from '../src/audio/scene.ts';
import type { FieldName, PlanetParams, SimEvent } from '../src/sim/types.ts';

const R = 3000;
const grid = getGrid(64);
const contexts = installFakeAudio();

function planet(): ScenePlanet {
  const fields = new Map<FieldName, Float32Array>();
  const mk = (v: number): Float32Array => new Float32Array(grid.count).fill(v);
  fields.set('biome', mk(7)); fields.set('temperature', mk(21));
  const params = {
    radius: R, gravity: 9.8, dayHours: 24, axialTilt: 0, spin: 0, sunFrozen: false, seasonPinned: null, seaLevel: 0, magnetism: 1,
    atmosphere: { pressure: 1, o2: 0.21, co2: 0.0004, n2: 0.78, methane: 0, dust: 0, tint: null, toxicity: 0 },
    orbit: { parent: -1, a: 1e7, e: 0, inc: 0, phase0: 0, period: 17280, node: 0 }, cloudiness: 0.3, globalWeather: null, kind: 'terran',
    year: 1, dayOfYear: 0, yearDays: 12, hourAtLon0: 12,
  } as PlanetParams;
  return { id: 0, grid, params, fields, settlements: [], weather: [], disasters: [], center: [0, 0, 0], quat: [0, 0, 0, 1], sunDir: [0, 0, 1] };
}
type View = SceneWorld & { pendingEvents: SimEvent[] };
const world = (): View => ({ planets: [planet()], pendingEvents: [] });
/** body point `m` metres from the point under the camera */
const away = (m: number): [number, number, number] => [Math.sin(m / R), 0, Math.cos(m / R)];

async function engine(): Promise<{ a: any; ctx: FakeContext; tgt: EventTarget; played: { cue: string; level: number; variant?: string }[] }> {
  const tgt = new EventTarget();
  const a: any = createAudio({ unlockTarget: tgt, portal: false, seed: 3 } as never);
  await a.start();
  const ctx = contexts[contexts.length - 1];
  a.setListener({ pos: [0, 0, R + 30], quat: [0, 0, 0, 1] }, 0, 30);
  const played: { cue: string; level: number; variant?: string }[] = [];
  const play = a.play.bind(a);
  a.play = (cue: string, o: any) => { played.push({ cue, level: o.level, variant: o.variant }); return play(cue, o); };
  return { a, ctx, tgt, played };
}
const turn = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));

test('the sound comes back after the system paused it: at once if it may, else with the next click or key', async () => {
  const { a, ctx, tgt } = await engine();
  assert.equal(ctx.state, 'running');
  // a pause the system lifts at once
  ctx.system('suspended');
  await turn();
  assert.equal(ctx.state, 'running', 'asked for it back by itself');
  // a phone call: not before it is over
  ctx.allowed = false;
  ctx.system('interrupted');
  await turn();
  assert.equal(ctx.state, 'interrupted');
  ctx.allowed = true;
  tgt.dispatchEvent(new Event('keydown'));
  await turn();
  assert.equal(ctx.state, 'running', 'the next key brings it back');
  // the game's own pause is not undone by a click
  await a.suspend();
  await turn();
  tgt.dispatchEvent(new Event('pointerdown'));
  await turn();
  assert.equal(ctx.state, 'suspended');
  await a.resume();
  assert.equal(ctx.state, 'running');
  a.dispose();
});

test('a strike beyond hearing does not swallow the one overhead', async () => {
  const { a, ctx, played } = await engine();
  const v = world();
  a.update(v, 0.1);
  ctx.currentTime = 1;
  const at = (t: string, m: number): SimEvent => ({ t, tick: 1, planet: 0, pos: away(m) }) as SimEvent;
  const bolt = (m: number): SimEvent => at('lightning', m);
  // a fire lit on the far side of the world, then one 60 m away, in the same frame
  v.pendingEvents = [at('fire.start', R * 3), at('fire.start', 60)];
  a.update(v, 0.1);
  const lit = played.filter((p) => p.cue === 'fire.ignite');
  assert.equal(lit.length, 1, 'the near one is heard, the one nobody can hear is not played');
  assert.ok(lit[0].level > 0.3, `as loud as it is near: ${lit[0].level}`);
  // one faintly on the horizon, then overhead: the loud one goes through the gap, a second like it does not
  ctx.currentTime = 30;
  played.length = 0;
  v.pendingEvents = [bolt(3000), bolt(150), bolt(150)];
  a.update(v, 0.1);
  assert.deepEqual(played.filter((p) => p.cue === 'thunder').map((p) => p.variant), ['far', 'near']);
  a.dispose();
});

test('the gate: louder goes through, as loud waits; without a level it is as it was', () => {
  const g = new CueGate();
  const s = { ...cueFor({ t: 'lightning', tick: 0, planet: 0, pos: [0, 0, 1] } as SimEvent)!, gap: 1 };
  assert.equal(g.admit(s, 10, 0.1), 1);
  assert.equal(g.admit(s, 10.1, 0.15), 0);
  assert.equal(g.admit(s, 10.2, 0.6), 2, 'stands for the one it kept back');
  assert.equal(g.admit(s, 10.3, 0.7), 0);
  const h = new CueGate();
  assert.equal(h.admit(s, 0), 1);
  assert.equal(h.admit(s, 0.5), 0);
  assert.equal(h.admit(s, 1.5), 2);
});

test('the hand stirs the air as loudly at 10 frames a second as at 60', async () => {
  const gust = async (fps: number): Promise<number> => {
    const { a, ctx } = await engine();
    a.warm(true);
    const v = world() as View & { hand: unknown };
    let sum = 0, n = 0;
    for (let i = 0; i < fps * 6; i++) {
      const t = i / fps;
      ctx.currentTime = t;
      // the interface sends the hand's place 8 times a second; it sweeps 80 m/s back and forth
      const k = Math.floor(t * 8) / 8;
      v.hand = { planet: 0, pos: away(Math.abs(((k * 80) % 240) - 120)), alt: 6, pose: 'open', held: null, regard: 0, alignment: 0 };
      a.update(v, 1 / fps);
      if (t > 2) { sum += (a.handAir.kGust.p as FakeParam).value ** 2; n++; }
    }
    a.dispose();
    return 10 * Math.log10(sum / n);
  };
  const at10 = await gust(10), at60 = await gust(60);
  assert.ok(Math.abs(at10 - at60) < 1.5, `gust ${at60.toFixed(1)} dB at 60 fps, ${at10.toFixed(1)} dB at 10`);
  assert.ok(at60 > -40 && at60 < -8, `heard, and gently: ${at60.toFixed(1)} dB`);
});

test('the music is laid down far enough ahead for the picture it plays under', () => {
  assert.equal(lookahead(0), 0.6, 'as ever in a smooth picture');
  assert.equal(lookahead(1 / 30), 0.6);
  for (const gap of [0.5, 1, 2]) assert.ok(lookahead(gap) > gap * 1.5, `frames ${gap} s apart: ${lookahead(gap)} s ahead`);
});

test('a frame every 1.7 seconds: the next bar is always written before the last one ends', async () => {
  const { a, ctx } = await engine();
  a.warm(true);
  const v = world();
  v.planets[0].settlements = [];
  let dry = 0, seen = 0;
  for (let k = 0; k < 70; k++) {
    const t = k * 1.7;
    ctx.currentTime = t;
    for (const p of a.music.players.values() as Iterable<{ nextBar: number }>) if (t > 20) { assert.ok(p.nextBar > 0, 'a bar is written'); seen++; if (p.nextBar < t) dry++; }
    a.setListener({ pos: [0, 0, R * 4], quat: [0, 0, 0, 1] }, 0, R * 3);
    a.update(v, 1.7);
  }
  assert.ok(seen > 20, `music plays (${seen})`);
  assert.equal(dry, 0, `${dry} of ${seen} frames came after the written bars had run out`);
  a.dispose();
});

test('what was silent by mistake has a sound', () => {
  const ev = (t: string, data: Record<string, unknown> = {}) => cueFor({ t, tick: 0, planet: 0, pos: [0, 0, 1], data } as unknown as SimEvent);
  for (const [t, cue] of [['reach.rose', 'reach.rose'], ['reach.fell', 'reach.fell'], ['moment.open', 'moment.open'], ['covenant.offered', 'moment.open'],
    ['battle.begin', 'battle'], ['tower.refused', 'crowd.jeer'], ['tower.abandoned', 'tower.lost']]) {
    assert.equal(ev(t)?.cue, cue, t);
    assert.ok(SFX[cue], `${cue} has a recipe`);
  }
  for (const k of ['time.day-length', 'time.freeze-sun', 'time.year-length', 'time.axial-tilt', 'disaster.scale', 'disaster.move', 'disaster.freeze', 'disaster.cancel']) {
    const c = commandCue(k);
    assert.ok(c && SFX[c.cue], `${k} answers the hand that did it`);
  }
});
