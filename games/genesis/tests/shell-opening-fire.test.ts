// GENESIS — stage 1, lane shell (audit G2): in a new player's world (belief-bound) the opening's 'give them fire' was
// refused for lack of worship while the whisper said they knew fire. The opening's world now has the two lessons free,
// once each (god/reach.ts firsts), and the opening speaks only when the world has obeyed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import type { Command, CommandResult } from '../src/sim/types.ts';
import { homesteadCell } from '../src/client/poi.ts';

/** the opening's own acts on the barren world, as tests/acceptance-opening.test.ts makes them, but bound */
function toTheFirstNight(seed: number): { sim: Sim; sid: number } {
  const sim = new Sim({ seed, scenario: 'barren', bound: true, overrides: { n: 32 } });
  const u = sim.u, p = u.planets[0], day = p.st.dayHours * 60;
  const must = (c: Command) => { const r = sim.applyNow(c); assert.ok(r.ok, `${c.k}: ${r.msg}`); return r; };
  must({ k: 'planet.add-air', amount: 1 } as Command);
  sim.step(Math.round(day * 0.3));
  must({ k: 'weather.global', kind: 'storm' } as Command);
  must({ k: 'water.sea-level', value: -40 } as Command);
  sim.step(day);
  const s0 = u.sun(p, u.tick).dir, here = [s0[0], s0[1], s0[2]];
  must({ k: 'weather.global', kind: 'none' } as Command);
  must({ k: 'life.plant', species: 'meadow-grass', pos: here, radius: 12000, density: 0.8 } as Command);
  must({ k: 'life.plant', species: 'berry-bush', pos: here, radius: 1800, density: 0.5 } as Command);
  must({ k: 'life.forest', pos: here, radius: 1400 } as Command);
  sim.step(Math.round(day * 0.5));
  const fields = new Map<string, Float32Array>();
  for (const [k, v] of Object.entries(p.f)) if (v instanceof Float32Array) fields.set(k, v); else if (v instanceof Float64Array) fields.set(k, Float32Array.from(v));
  const h = homesteadCell({ grid: p.grid, params: { radius: p.st.radius }, fields, settlements: [] } as never);
  const pos = h.cell >= 0 ? [p.grid.pos[h.cell * 3], p.grid.pos[h.cell * 3 + 1], p.grid.pos[h.cell * 3 + 2]] : undefined;
  const r = must({ k: 'life.spawn-people', species: 'plains-folk', count: 30, ...(pos ? { pos } : {}) } as Command);
  return { sim, sid: r.created!.find((e) => e.kind === 'settlement')!.id as number };
}

for (const seed of [20260, 1, 2, 8]) {
  test(`a new player's opening: 'give them fire' works and a hearth is lit within 3 days (seed ${seed})`, () => {
    const { sim, sid } = toTheFirstNight(seed);
    const p = sim.u.planets[0], day = p.st.dayHours * 60;
    const worship = p.people!.worship[0];
    for (const knowledge of ['fire-keeping', 'fire-making']) {
      const r = sim.applyNow({ k: 'idea.teach', planet: 0, knowledge, settlement: sid } as Command);
      assert.ok(r.ok, r.msg);
    }
    assert.equal(p.people!.worship[0], worship, 'the two lessons cost nothing here');
    assert.equal(sim.u.god.reach!.firsts, undefined, 'each is free once');
    const t0 = sim.u.tick;
    const lit = () => p.people!.settlements.some((s) => s.nightLight > 0.02);
    while (!lit() && sim.u.tick - t0 < 3 * day) sim.step(360);
    assert.ok(lit(), `no hearth after 3 days (seed ${seed})`);
  });
}

test('the allowance is the opening world\'s only, and only for those two lessons', () => {
  const a = new Sim({ seed: 1, scenario: 'barren', bound: true, overrides: { n: 16 } });
  assert.deepEqual(a.u.god.reach!.firsts, { 'fire-keeping': 1, 'fire-making': 1 });
  const b = new Sim({ seed: 1, scenario: 'sandbox', bound: true, overrides: { n: 16 } });
  assert.equal(b.u.god.reach!.firsts, undefined);
  const c = new Sim({ seed: 1, scenario: 'barren', overrides: { n: 16 } });
  assert.equal(c.u.god.reach, undefined);
});

// the card, on a bare DOM
class El {
  children: El[] = []; textContent = ''; className = ''; hidden = false; disabled = false; title = ''; offsetWidth = 0;
  style: Record<string, string> = {}; dataset: Record<string, string> = {}; private on: (() => void)[] = []; private cls = new Set<string>();
  classList = { add: (c: string) => { this.cls.add(c); }, remove: (c: string) => { this.cls.delete(c); }, contains: (c: string) => this.cls.has(c) || this.className.split(' ').includes(c), toggle: (c: string, v?: boolean) => { if (v ?? !this.cls.has(c)) this.cls.add(c); else this.cls.delete(c); } };
  setAttribute(): void { /* */ }
  addEventListener(_t: string, f: () => void): void { this.on.push(f); }
  removeEventListener(): void { /* */ }
  append(...c: (El | string)[]): void { for (const x of c) if (typeof x !== 'string') this.children.push(x); }
  appendChild(c: El): El { this.children.push(c); return c; }
  removeChild(c: El): El { this.children.splice(this.children.indexOf(c), 1); return c; }
  get firstChild(): El | null { return this.children[0] ?? null; }
  click(): void { for (const f of this.on) f(); }
  all(cls: string): El[] { return this.children.flatMap((c) => [...(c.classList.contains(cls) ? [c] : []), ...c.all(cls)]); }
}

test('a refused gift of fire: nothing is claimed, the button stays and says why', async (t) => {
  const g = globalThis as unknown as Record<string, unknown>, had = { document: g.document, window: g.window };
  g.document = { createElement: () => new El(), createTextNode: () => new El(), querySelector: () => null };
  g.window = { addEventListener() { /* */ }, removeEventListener() { /* */ } };
  t.after(() => { g.document = had.document; g.window = had.window; });
  const { Opening } = await import('../src/ui/opening.ts');
  let answer: CommandResult = { ok: false, msg: 'Teach needs 60 worship.' };
  const host = { view: { speed: 1, renderTick: 100 }, keybinds: { hint: () => '' }, sound() { /* */ }, cmd: async () => answer };
  const card = new El();
  const op = new Opening(card as never, new El() as never, { host, setUi() { /* */ } } as never);
  const o = op as unknown as { stage: string; cur: unknown; fireGivenAt: number; whisper(b: string, pv: unknown, sid: number, n: boolean): unknown; render(): void };
  o.stage = 'whisper';
  o.cur = o.whisper('night', { id: 0 }, 3, true);
  o.render();
  const button = () => card.all('gn-wh-act')[0];
  button().click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(o.fireGivenAt, -1, 'the opening does not believe they have fire');
  assert.equal(button().disabled, false, 'the button is still there to press');
  assert.ok(card.all('gn-wh-later').some((e) => e.textContent === 'Teach needs 60 worship.'), 'and says why');
  answer = { ok: true, msg: '' };
  button().click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(o.fireGivenAt, 100);
});
