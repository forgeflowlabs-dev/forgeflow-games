// The recordings (src/audio/field.ts, _harness/fetch-private.mjs): packs are read and decoded one clip at a time inside a
// fixed budget of memory; without a pack every sound has its synthesized stand-in; no licensed recording can reach the
// repository.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { installFakeAudio, FakeBuffer } from './audio-fakectx.ts';
import { BUDGET_BYTES, FieldBank, maskByte, packUrls, readPack, unpackClip, type ClipInfo } from '../src/audio/field.ts';
import { createAudio } from '../src/audio/engine.ts';
import { SceneProbe } from '../src/audio/scene.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const contexts = installFakeAudio();

/** a pack of clips `[id, seconds, loop?]`, each with its own recognizable bytes */
function pack(clips: [string, number, boolean?][]): ArrayBuffer {
  const body: number[] = [], ix: ClipInfo[] = [];
  for (const [id, dur, loop] of clips) {
    const b = new TextEncoder().encode(`OggS:${id}`);
    ix.push({ id, at: body.length, len: b.length, ch: 1, sr: 24000, dur, ...(loop ? { loop: [0.25, dur - 0.25] as [number, number] } : {}) });
    for (const x of b) body.push(x ^ maskByte(body.length));
  }
  const head = new TextEncoder().encode(JSON.stringify({ v: 1, set: 'test', clips: ix, credits: [] }));
  const out = new Uint8Array(8 + head.length + body.length);
  out.set(new TextEncoder().encode('GSP1')); new DataView(out.buffer).setUint32(4, head.length, true); out.set(head, 8); out.set(body, 8 + head.length);
  return out.buffer;
}
const decode = async (d: ArrayBuffer, c: ClipInfo): Promise<AudioBuffer> => {
  assert.equal(new TextDecoder().decode(d), `OggS:${c.id}`, 'its own bytes, readable again');
  return new FakeBuffer(c.ch, Math.round(c.dur * c.sr), c.sr) as unknown as AudioBuffer;
};
const settle = async (f: FieldBank): Promise<void> => { for (let i = 0; i < 200 && !f.idle; i++) await new Promise((ok) => setTimeout(ok, 0)); };

test('a pack is read back, and a later pack replaces a clip of the same name', async () => {
  const f = new FieldBank({ urls: ['a', 'b'], fetch: async (u) => (u === 'a' ? pack([['sea.surf', 4, true], ['stone.0', 1], ['stone.1', 1]]) : pack([['sea.surf', 9, true], ['stone.0', 2]])), decode });
  assert.equal(f.get('sea.surf'), null, 'nothing before the packs are here');
  await f.load();
  assert.equal(f.info('sea.surf')!.dur, 9);
  assert.equal(f.get('sea.surf'), null, 'asked for');
  await settle(f);
  assert.equal(f.get('sea.surf')!.duration, 9);
  for (let i = 0; i < 5; i++) { f.pick('stone', 0.99); await settle(f); }
  assert.equal(f.pick('stone', 0.99)!.duration, 2, 'the second pack brought one stone: the first pack\'s two are gone');
  assert.equal(f.pick('no-such', 0.5), null);
});

test('memory: never over the budget, what plays is kept, the longest unused goes first', async () => {
  const f = new FieldBank({ urls: ['a'], fetch: async () => pack([['a', 10], ['b', 10], ['c', 10], ['d', 10]]), decode, budget: 24000 * 4 * 25 });
  await f.load();
  f.get('a'); await settle(f); f.pin('a');
  f.get('b'); await settle(f);
  f.get('c'); await settle(f);
  assert.ok(f.ready('a') && f.ready('c') && !f.ready('b'), 'the playing one and the newest');
  assert.ok(f.peakBytes <= 24000 * 4 * 25);
  f.pin('c');
  f.get('d'); await settle(f);
  assert.ok(!f.ready('d') && f.ready('a') && f.ready('c'), 'no room while both play');
  assert.ok(BUDGET_BYTES + 8 * 1048576 < 40 * 1048576 + 1, 'with the packed files: under 40 MB');
});

test('a pack that cannot be had, or is no pack, is no error', async () => {
  const f = new FieldBank({ urls: ['gone', 'html'], fetch: async (u) => { if (u === 'gone') throw new Error('404'); return new TextEncoder().encode('<!doctype html><p>nothing here').buffer as ArrayBuffer; }, decode });
  await f.load();
  assert.equal(f.loaded, false);
  assert.equal(f.get('sea.surf'), null);
});

test('the open pack in the repository: whole, small, credited', () => {
  assert.equal(packUrls().length, 1, 'outside a build: the open pack alone');
  const raw = readFileSync(fileURLToPath(packUrls()[0]));
  assert.ok(raw.length < 1.5 * 1048576, `${raw.length} bytes`);
  const ab = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length) as ArrayBuffer;
  const p = readPack(ab)!;
  assert.ok(p.clips.length >= 10);
  for (const c of p.clips) assert.equal(String.fromCharCode(...new Uint8Array(unpackClip(p.body, c)).subarray(0, 4)), 'OggS', c.id);
  const head = JSON.parse(raw.subarray(8, 8 + raw.readUInt32LE(4)).toString()) as { set: string; credits: string[] };
  assert.equal(head.set, 'open');
  const page = readFileSync(`${ROOT}/src/ui/credits.ts`, 'utf8');
  assert.ok(head.credits.some((c) => /CC BY 4\.0/.test(c)));
  for (const name of ['Oculus Audio Pack 01', 'isaiah658', 'Kenney', 'Red Library', 'creativecommons.org/licenses/by/4.0']) {
    assert.ok(head.credits.some((c) => c.includes(name)) && page.includes(name), `${name} is credited`);
  }
});

test('the licensed recordings cannot reach the repository', () => {
  const git = (...a: string[]): string => execFileSync('git', ['-C', ROOT, ...a], { encoding: 'utf8' });
  let ignored = '';
  try { ignored = git('check-ignore', 'private/sound.pack'); } catch { /* exit 1: not ignored */ }
  assert.match(ignored, /sound\.pack/, 'private/ is ignored by git');
  assert.equal(git('ls-files', 'private').trim(), '', 'nothing under private/ is tracked');
  const loose = git('ls-files', 'src', 'public', '_harness').split('\n').filter((f) => /\.(wav|flac|aiff?|mp3|pack)$/i.test(f));
  assert.ok(loose.every((f) => f === 'src/audio/recordings/open.pack' || f === 'src/audio/assets/open.pack'), loose.join(', '));
});

test('the engine without a pack: every bed is the synthesized one; with one, the recording takes its layer over', async () => {
  const wet = { planets: [], pendingEvents: [] } as never;
  const run = async (field: FieldBank | null): Promise<Record<string, number>> => {
    const a: any = createAudio({ portal: false, unlockTarget: null, seed: 2 } as never);
    await a.start();
    a.warm(true);
    a.bank.field = field;
    const sc = new SceneProbe().probe({ planets: [] }, { pos: [0, 0, 0], quat: [0, 0, 0, 1], planet: -1, altitude: 1e9 });
    sc.planet = 0; sc.waves = 0.5;
    for (const k of Object.keys(sc.layers)) (sc.layers as unknown as Record<string, number>)[k] = 0;
    Object.assign(sc.layers, { surf: 0.6, rain: 0.5, river: 0.5, fire: 0.5, insects: 0.5, leaves: 0.5 });
    a.probe.probe = () => sc;
    const ctx = contexts[contexts.length - 1];
    for (let i = 0; i < 300; i++) { ctx.currentTime = i / 20; a.update(wet, 1 / 20); if (field) await settle(field); }
    const out = Object.fromEntries(a.ambience.beds.map((b: any) => [b.name, b.level]));
    a.dispose();
    return out;
  };
  const bare = await run(null);
  for (const k of ['surf', 'rain', 'river', 'fire', 'insects', 'leaves']) {
    assert.ok(bare[k] > 0.3, `${k} sounds without a pack (${bare[k]})`);
    assert.ok(!(bare[`${k}+`] > 0), `${k}+ needs one`);
  }
  const f = new FieldBank({ urls: ['a'], fetch: async () => pack([['sea.surf', 10, true], ['rain', 10, true], ['water.river', 10, true]]), decode });
  await f.load();
  const real = await run(f);
  for (const k of ['surf', 'rain', 'river']) assert.ok(real[`${k}+`] > 0.3 && real[k] < 0.02, `${k}: recorded ${real[`${k}+`]}, synthesized ${real[k]}`);
  assert.ok(real.fire > 0.3, 'a layer without a recording keeps its own');
});

test('the packs are fetched once, and only when play has begun: not over the title, not in space', async () => {
  const a: any = createAudio({ portal: false, unlockTarget: null, seed: 2 } as never);
  await a.start();
  const ctx = contexts[contexts.length - 1];
  let asked = 0;
  a.bank.field.load = async () => { asked++; };
  const sc = new SceneProbe().probe({ planets: [] }, { pos: [0, 0, 0], quat: [0, 0, 0, 1], planet: -1, altitude: 1e9 });
  a.probe.probe = () => sc;
  let t = 0;
  const run = (s: number): void => { for (let i = 0; i < s * 10; i++) { ctx.currentTime = t += 0.1; a.update({ planets: [], pendingEvents: [] }, 0.1); } };
  run(30);
  assert.equal(asked, 0, 'space');
  sc.planet = 0; sc.inAir = 1;
  run(2);
  assert.equal(asked, 0, 'the first seconds belong to the game itself');
  run(10);
  assert.equal(asked, 1);
  a.dispose();
});
