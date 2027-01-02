// Stage 1, gate lane, third round (2027-01-02): typed words that can hurt never do it on the first Enter. The sim says what
// they would do and waits; the box sends them again with that sentence on a second Enter, and any edit or Escape drops it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { town } from './helpers/god.ts';
import { WISHES } from './helpers/wishes.ts';
import { Sim } from '../src/sim/sim.ts';
import { Freeform } from '../src/ui/freeform.ts';
import type { Command, CommandResult } from '../src/sim/types.ts';

/** what of a world can be hurt by words, counted without asking the code under test (a comet that only passes, `Ps`, and a dark sun are signs) */
const MILD = new Set(['clear', 'overcast', 'drizzle', 'rain', 'snow', 'fog', 'rainbow']);
const HUNTERS = new Set(['wolf', 'bear', 'lion', 'tiger', 'crocodile', 'fox', 'caracal']);
function harm(s: Sim): Record<string, number> {
  const p = s.u.planets[0], ps = p.people, A = ps.agents;
  let hurt = 0, sick = 0, fear = 0;
  for (let q = 0; q < A.cap; q++) if (A.alive[q]) { if (A.health[q] < 0.999) hurt++; if (A.disease[q] >= 0) sick++; fear += A.fear[q * 4]; }
  return {
    dead: -A.count, hurt, sick, fear: Math.round(fear * 1000) / 1000, disasters: s.u.god.disasters.filter((d) => !d.st.Ps && d.kind !== 'eclipse').length, fires: Array.from(p.f.fire ?? []).filter((v) => Number(v) > 0).length,
    sky: p.weather.filter((w) => !MILD.has(s.content.weather.list[w.kind].id)).length, hunters: ps.herds.filter((h) => HUNTERS.has(s.content.animals.list[h.species].id)).reduce((a, h) => a + h.count, 0),
    broken: ps.buildings.filter((b) => b.damage > 0).length, houses: -ps.buildings.length,
  };
}
function world(): { s: Sim; bytes: Uint8Array } {
  const { sim: s, st } = town(5);
  s.applyNow({ k: 'meta.reach', bound: true } as Command);
  s.applyNow({ k: 'focus', planet: 0, pos: [...st.pos] } as Command);
  s.u.planets[0].people.worship[0] = 5000;
  return { s, bytes: s.save() };
}

test('no wish of the three lists harms on one Enter, and the answer says what it would do', () => {
  const { bytes } = world();
  let asked = 0;
  // (every power open: what stops the harm is the asking, not the gate)
  let s = Sim.load(bytes); s.applyNow({ k: 'meta.reach', bound: false } as Command);
  const open = s.save();
  let was = harm(s);
  // (fear: a sky that answers awes a little, up to 0.04 each, and a sign asked for is meant to, the lightning of one strikes a single tree; a wish for fear is 0.17 each)
  for (const text of WISHES) {
    const r = s.applyNow({ k: 'freeform', text } as Command);
    const now = harm(s);
    for (const k of Object.keys(was)) if (k !== 'fear' || !r.resolved?.some((c) => c.k === 'god.omen')) assert.ok(now[k] <= was[k] + (k === 'fear' ? 2 : k === 'fires' && r.resolved?.some((c) => c.k === 'god.omen') ? 1 : 0), `"${text}" harms (${k} ${was[k]} -> ${now[k]}): ${r.msg}`);
    if (r.ask) { asked++; assert.equal(r.ok, false); assert.match(r.ask, /^This will .+\. Press Enter again to do it\.$/, text); } else if (r.ok && r.resolved?.length) { s = Sim.load(open); was = harm(s); }
  }
  assert.ok(asked >= 15, `${asked} of them asked first`);
});

test('a second Enter does it, another sentence asks again, and harmless words go at once', () => {
  const { s } = world();
  s.applyNow({ k: 'meta.reach', bound: false } as Command);
  const name = s.u.planets[0].people.settlements[0].name, say = (text: string, sure?: string): CommandResult => s.applyNow({ k: 'freeform', text, ...(sure ? { sure } : {}) } as Command);
  const r = say(`send a plague on ${name}`);
  assert.equal(r.ask, `This will send a plague on ${name}. Press Enter again to do it.`);
  assert.equal(harm(s).sick, 0);
  assert.equal(say(`send a meteor on ${name}`, r.ask).ask, `This will send a meteor on ${name}. Press Enter again to do it.`, 'a yes to one thing is not a yes to another');
  assert.ok(say(`send a plague on ${name}`, r.ask).ok);
  assert.ok(harm(s).sick > 0);
  assert.equal(s.u.god.disasters.length, 0);
  assert.equal((s.parse(`send wolves to ${name}`) as CommandResult).ask, `This will send wolves to ${name}. Press Enter again to do it.`, 'the preview knows it too');
  for (const t of ['make it rain', `bless ${name}`, `give ${name} bread`, 'clear the skies', `teach ${name} pottery`, 'scatter some sheep here', 'let there be a rainbow']) { const g = say(t); assert.ok(!g.ask && g.ok, `${t}: ${g.msg}`); }
  // the wheel, the palette and the sigils are not words
  assert.ok(s.applyNow({ k: 'miracle.lightning', pos: [...s.u.planets[0].people.settlements[0].pos] } as Command).ok);
});

test('a save keeps what was said twice, and old saves replay their words as they were done', () => {
  const { s } = world();
  s.applyNow({ k: 'meta.reach', bound: false } as Command);
  s.step(10);
  const r = s.applyNow({ k: 'freeform', text: 'send a tornado here' } as Command);
  assert.ok(r.ask);
  s.applyNow({ k: 'freeform', text: 'send a tornado here', sure: r.ask } as Command);
  s.step(5);
  const t = s.tick, h = s.hash();
  assert.ok(s.u.god.disasters.length > 0);
  const b = Sim.load(s.save());
  b.rewind(t);
  assert.equal(b.hash(), h, 'a new save replays what was said twice');
  // a save of before: the words stand once in its log, and did what they said
  s.u.log = s.u.log.filter((e) => e.cmd.k !== 'freeform' || e.cmd.sure).map((e) => { const cmd = { ...e.cmd }; delete cmd.sure; return { tick: e.tick, cmd }; });
  const head = s as unknown as { header(l: boolean): Record<string, unknown> }, was = head.header.bind(s);
  head.header = (l) => { const o = was(l); delete o.words; return o; };
  const o = Sim.load(s.save());
  o.rewind(t);
  assert.equal(o.hash(), h, 'an old save replays its words as they were done');
});

// ── the box ──

class El {
  tagName: string; className = ''; kids: El[] = []; dataset = {}; style = {}; hidden = false; title = ''; type = ''; disabled = false; innerHTML = ''; value = ''; attrs: Record<string, string> = {};
  on: Record<string, ((e: unknown) => void)[]> = {}; private t = '';
  constructor(tag: string) { this.tagName = tag; }
  get classList() { const c = () => new Set(this.className.split(' ').filter(Boolean)); const put = (s: Set<string>) => { this.className = [...s].join(' '); }; return { add: (x: string) => { const s = c(); s.add(x); put(s); }, remove: (x: string) => { const s = c(); s.delete(x); put(s); }, contains: (x: string) => c().has(x), toggle: () => {} }; }
  get firstChild() { return this.kids[0] ?? null; }
  get children() { return this.kids; }
  get textContent(): string { return this.t + this.kids.map((k) => k.textContent).join(''); }
  set textContent(v: string) { this.t = v; this.kids = []; }
  setAttribute(k: string, v: string) { this.attrs[k] = v; }
  addEventListener(k: string, f: (e: unknown) => void) { (this.on[k] ??= []).push(f); }
  appendChild(c: El) { this.kids.push(c); return c; }
  append(...cs: (El | string)[]) { for (const c of cs) if (typeof c !== 'string') this.kids.push(c); }
  removeChild(c: El) { this.kids = this.kids.filter((k) => k !== c); }
  querySelectorAll() { return []; }
  focus() {} blur() {}
  fire(k: string, e: Record<string, unknown> = {}) { for (const f of this.on[k] ?? []) f({ stopPropagation() {}, preventDefault() {}, ...e }); }
}

test('the box: the first Enter says what will happen, the second does it, an edit or Escape drops it', async () => {
  (globalThis as unknown as { document: unknown }).document = { createElement: (t: string) => new El(t) };
  const ask = 'This will send a plague on Aru. Press Enter again to do it.', sent: Command[] = [];
  const host = {
    source: 'worker', view: { planets: [], planet: () => undefined }, powers: { list: [], powerOf: () => undefined, commandName: (k: string) => k, commandParam: () => null, commandDescription: () => '', wrathLaw: 0.3 }, primary: () => 0,
    parse: async () => ({ ok: true, resolved: [] }), select() {}, toast() {}, lookAtEntity() {},
    cmd: async (c: Command): Promise<CommandResult> => { sent.push(c); return /plague/.test(String(c.text)) && c.sure !== ask ? { ok: false, msg: ask, ask } : { ok: true, msg: 'Done.' }; },
  };
  const box = new Freeform(new El('div') as never, new El('div') as never, host as never, { arm() {}, openLaw() {}, catalog: { laws: () => [] } } as never);
  const input = (box as unknown as { input: El }).input, status = (box as unknown as { status: El }).status;
  const wait = (ms = 0) => new Promise((r) => setTimeout(r, ms));
  const enter = async (e = {}) => { input.fire('keydown', { key: 'Enter', ...e }); await wait(); await wait(); };
  const type = (t: string) => { input.value = t; input.fire('input'); };
  const done = () => sent.filter((c) => c.sure === ask).length;
  box.open(); type('send a plague on Aru');
  await enter();
  assert.equal(status.textContent, ask); assert.ok(box.isOpen); assert.equal(done(), 0);
  await wait(300); await enter({ repeat: true }); assert.equal(done(), 0, 'a held key is not a second Enter');
  type('send a plague on Arus'); assert.equal(status.textContent, '', 'an edit drops it');
  type('send a plague on Aru'); await enter(); assert.equal(done(), 0, 'after an edit it asks again');
  input.fire('keydown', { key: 'Escape' }); box.open('send a plague on Aru'); await enter(); assert.equal(done(), 0, 'after Escape it asks again');
  await wait(300); await enter(); assert.equal(done(), 1); assert.equal(box.isOpen, false);
  box.open(); type('make it rain'); await enter(); assert.equal(box.isOpen, false, 'harmless words go at once');
});
