// GENESIS — stage 1, lane shell (audit B5, B10): every world keeps its own autosaves (the last two, five worlds at
// most), and a save is 'Kept' only when the browser has committed it. A fake IndexedDB under the real SaveStore.
import { test } from 'node:test';
import assert from 'node:assert/strict';

/** requests succeed first, the transaction commits (or aborts) after: as the browser does it */
const data = new Map<string, Record<string, unknown>>();
let abortWrites: string | null = null;
function transaction(_s: string, mode: string) {
  const t: Record<string, unknown> = { error: null };
  const staged = new Map(data);
  const todo: (() => void)[] = [];
  const req = (run: () => unknown) => { const r: Record<string, unknown> = {}; todo.push(() => { r.result = run(); (r.onsuccess as (() => void) | undefined)?.(); }); return r; };
  t.objectStore = () => ({
    get: (id: string) => req(() => staged.get(id)),
    getAll: () => req(() => [...staged.values()]),
    put: (v: { id: string }) => req(() => { staged.set(v.id, v); return v.id; }),
    delete: (id: string) => req(() => { staged.delete(id); return undefined; }),
  });
  setTimeout(() => {
    while (todo.length) todo.shift()!();
    setTimeout(() => {
      if (mode === 'readwrite' && abortWrites) { t.error = { name: abortWrites }; (t.onabort as (() => void) | undefined)?.(); return; }
      if (mode === 'readwrite') { data.clear(); for (const [k, v] of staged) data.set(k, v); }
      (t.oncomplete as (() => void) | undefined)?.();
    }, 0);
  }, 0);
  return t;
}
(globalThis as Record<string, unknown>).indexedDB = {
  open() {
    const r: Record<string, unknown> = { result: { transaction, objectStoreNames: { contains: () => true } } };
    setTimeout(() => (r.onsuccess as () => void)(), 0);
    return r;
  },
};

const { Saves, SaveStore, autoVictims, groupByWorld, isAutoSlot } = await import('../src/ui/saves.ts');
type Meta = import('../src/ui/saves.ts').SaveMeta;
type Saves_ = InstanceType<typeof Saves>;

/** a save's bytes: the GNSS header the panel reads, for a world at a tick */
function save(seed: number, tick: number): ArrayBuffer {
  const j = new TextEncoder().encode(JSON.stringify({ scenario: 'barren', seed, tick, content: ['base'], packs: [], planets: [] }));
  const b = new Uint8Array(12 + j.length);
  b.set([71, 78, 83, 83]);
  const dv = new DataView(b.buffer);
  dv.setUint16(4, 1 << 8, true);
  dv.setUint32(8, j.length, true);
  b.set(j, 12);
  return b.buffer;
}

let clock = 1_000_000;
Date.now = () => (clock += 1000);

/** the Saves panel of one page: one running world */
function page(seed: number, worldId: string) {
  const now = { seed, tick: 0 };
  const toasts: string[] = [];
  const s = Object.create(Saves.prototype) as Saves_ & Record<string, unknown>;
  Object.assign(s, {
    store: new SaveStore(), worldId, autoSeq: 0, autoSlot: null, lastThumb: null, busy: false, busyWhat: null, queue: Promise.resolve(), autoQueued: null, lateThumbs: 0,
    deps: { save: async () => save(now.seed, now.tick), thumb: async () => null, packs: () => [], world: () => ({ scenario: 'barren', seed }) },
    host: { view: { planet: () => null, planets: [], renderTick: 0 }, primary: () => 0, toast: (t: { text: string }) => toasts.push(t.text), sound() {}, prefs: { value: { game: { autosaveMinutes: 2 } } } },
    panel: { isOpen: false },
  });
  return { s, now, toasts, keep: async (tick: number) => { now.tick = tick; assert.ok(await s.autosave()); } };
}

const autos = async () => (await new SaveStore().list()).filter(isAutoSlot);

test('world A autosaves, world B autosaves twice: A still opens at its own tick', async () => {
  data.clear();
  const a = page(111, 'A'), b = page(222, 'B');
  await a.keep(90);
  await b.keep(90);
  await b.keep(200);
  const list = await autos();
  assert.equal(list.length, 3);
  const mine = list.find((m) => m.worldId === 'A')!;
  assert.equal(mine.tick, 90);
  const rec = (await new SaveStore().get(mine.id))!;
  assert.equal(rec.seed, 111);
  assert.equal(list[0].tick, 200, 'Continue (the newest) is B at its last tick');
});

test('the last two of each world; the oldest world goes only past five; named saves and the running world stay', async () => {
  data.clear();
  const first = page(1, 'w1');
  await first.keep(10);
  assert.ok(await first.s.saveSlot('s-named', 'mine'));
  for (let w = 2; w <= 5; w++) { const p = page(w, `w${w}`); await p.keep(10); await p.keep(20); await p.keep(30); assert.deepEqual(p.toasts, []); }
  let list = await autos();
  assert.equal(new Set(list.map((m) => m.worldId)).size, 5);
  assert.deepEqual(list.filter((m) => m.worldId === 'w3').map((m) => m.tick), [30, 20]);
  const sixth = page(6, 'w6');
  await sixth.keep(5);
  list = await autos();
  assert.deepEqual([...new Set(list.map((m) => m.worldId))].sort(), ['w2', 'w3', 'w4', 'w5', 'w6']);
  assert.equal(sixth.toasts.length, 1);
  assert.match(sixth.toasts[0], /Five worlds are kept on their own/);
  assert.ok((await new SaveStore().get('s-named')), 'the named save of the dropped world stays');
  // the running world is never the one dropped, however long ago it was kept
  const metas = [1, 2, 3, 4, 5, 6].map((w) => ({ id: `auto-w${w}-x`, auto: true, worldId: `w${w}`, date: w, scenario: 'barren', seed: w }) as Meta);
  assert.deepEqual(autoVictims(metas, 'w1').ids, ['auto-w2-x']);
});

test('the old single "auto" record is taken over, not lost; groups by world', async () => {
  data.clear();
  data.set('auto', { id: 'auto', name: 'Autosave', scenario: 'barren', seed: 7, tick: 4242, date: 5, world: 'Cinder', worlds: ['Cinder'], calendar: 'Year 3 · spring · day 1 · 10:00', summary: '', thumb: null, size: 2e6, packs: [], auto: true, bytes: new Blob([save(7, 4242)]) });
  const viaOldName = (await new SaveStore().get('auto'))!;
  assert.equal(viaOldName.tick, 4242);
  const list = await new SaveStore().list();
  assert.equal(list.length, 1);
  assert.ok(list[0].worldId && list[0].id.startsWith(`auto-${list[0].worldId}-`));
  assert.equal((await new SaveStore().get('auto'))!.tick, 4242, 'an old link ?load=auto still opens it');
  const g = groupByWorld(list);
  assert.deepEqual([g[0].world, g[0].year, g[0].size], ['Cinder', 'year 3', 2e6]);
});

test('a save is not "Kept" when the transaction aborts after the request succeeded', async () => {
  data.clear();
  const a = page(9, 'Z');
  abortWrites = 'UnknownError';
  try {
    assert.equal(await a.s.saveSlot('s1', 'mine'), false);
    assert.match(a.s.last!.msg, /could not be kept/);
    assert.deepEqual(a.toasts.filter((t) => t.startsWith('Kept')), []);
    await assert.rejects(new SaveStore().put({ id: 'x', bytes: new ArrayBuffer(4) } as never));
  } finally { abortWrites = null; }
  assert.equal(data.size, 0);
});
