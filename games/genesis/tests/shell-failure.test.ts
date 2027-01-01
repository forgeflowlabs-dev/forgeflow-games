// GENESIS — stage 1, lane shell (audit B3, B4): a dead simulation is noticed, and the card says the world was kept and
// returns to it.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { WorkerBackend, BEAT_SILENT, BEAT_SILENT_BUSY } from '../src/client/simclient.ts';
import { ago, returnQuery, newWorldQuery, stoppedWords } from '../src/ui/rescue.ts';

function rig(answers: () => boolean) {
  const w: Record<string, unknown> = {};
  w.postMessage = (m: { type: string; id?: number }) => { if (answers() && m.type === 'query') (w.onmessage as (e: unknown) => void)({ data: { type: 'answer', id: m.id, data: null } }); };
  w.terminate = () => {};
  const b = new WorkerBackend(w as never);
  const said: string[] = [];
  b.onFatal = (m) => said.push(m);
  return { b, said };
}

test('a worker that answers is never called dead; a silent one is after 10 s in view, once', async () => {
  let alive = true;
  const { b, said } = rig(() => alive);
  for (let i = 0; i < 100; i++) b.beat(true);
  assert.deepEqual(said, []);
  alive = false;
  for (let i = 0; i < BEAT_SILENT - 1; i++) b.beat(true);
  b.beat(false); // (a hidden page starts the count again)
  for (let i = 0; i < BEAT_SILENT; i++) b.beat(true);
  assert.deepEqual(said, []);
  b.beat(true);
  assert.equal(said.length, 1);
});

test('a save in hand is given two minutes, then fails instead of waiting for ever', async () => {
  const { b, said } = rig(() => false);
  const save = b.save().then(() => 'saved', (e: Error) => e.message);
  for (let i = 0; i < BEAT_SILENT_BUSY; i++) b.beat(true);
  assert.deepEqual(said, []);
  b.beat(true);
  assert.equal(said.length, 1);
  assert.equal(await save, 'the simulation stopped');
});

test('the card: how long ago, and the way back', () => {
  assert.equal(ago(40_000), '40 seconds ago');
  assert.equal(ago(60_000 * 3), '3 minutes ago');
  assert.equal(ago(3600_000 * 2), '2 hours ago');
  const c = stoppedWords({ id: 'auto-x', at: 1000 }, 41_000, 'Error: boom');
  assert.equal(c.words, 'Your world was kept 40 seconds ago.');
  assert.equal(c.back!.id, 'auto-x');
  assert.equal(stoppedWords(null, 0, '').words, 'This world had not been kept yet.');
  assert.equal(returnQuery('?seed=1&quality=high&dev=1&load=old', 'auto-x'), '?quality=high&dev=1&load=auto-x');
  assert.equal(newWorldQuery('?load=old', 7), '?scenario=barren&seed=7');
  assert.equal(newWorldQuery('?quality=low&load=old', 7), '?quality=low&scenario=barren&seed=7');
});
