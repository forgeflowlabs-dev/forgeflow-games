// Stage 1, lane play (G9): the card of a choice, the quiet hints, and time that eases by itself for a great moment.
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { DecisionState, EASE, GreatEase, momentChoice, openMomentOf } from '../src/ui/decision.ts';
import { WHISPER, WHISPERS, WhisperState, whisperOf } from '../src/ui/whispers.ts';
import { Sim } from '../src/sim/sim.ts';
import { srel } from '../src/sim/god/regard.ts';
import { LATE_DAYS, prayersHourly } from '../src/sim/god/prayers.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';
import type { MomentView } from '../src/sim/types.ts';

const M: MomentView = { id: 7, kind: 'grave', settlement: 1, until: 9000, pos: [1, 0, 0], title: 'They bury Aru of the Reeds', pill: 'A burial', meta: 'Kel. Age 61.', why: 'They look up from the grave.',
  options: [{ id: 'with', label: 'Aru is with me', says: 'They kneel.' }, { id: 'earth', label: 'Aru is earth', says: 'They mourn.' }, { id: 'silence', label: 'Say nothing', says: 'They bury Aru.' }] } as MomentView;

test('the card of a choice: its answers are the people\'s words, keyed 1 to 4, each a free command that names the choice', () => {
  const c = momentChoice(M);
  assert.equal(c.id, 'moment:7');
  assert.deepEqual(c.options.map((o) => [o.key, o.id]), [['1', 'with'], ['2', 'earth'], ['3', 'silence']]);
  assert.deepEqual(c.options[1].cmd, { k: 'moment.answer', answer: 'earth', id: 7 });
  assert.deepEqual(openMomentOf([{ id: 3, moment: null }, { id: 5, moment: M }]), { planet: 5, m: M });
  assert.equal(openMomentOf([{ id: 3 }]), null);
  // the same state machine as the tower's: eased to 10x from above 30x, the old speed back with the answer
  const s = new DecisionState();
  assert.equal(s.step([c.id], [c.id], 200, true), 10);
  assert.equal(s.open, c.id);
  assert.equal(s.answered(), 200);
  assert.ok(s.knows(c.id) || s.open === null);
});

test('time eases by itself above 30x for a prayer, a defiant act, a tower\'s first course and the turn of an age, and comes back', () => {
  for (const why of ['prayer', 'defy', 'tower', 'age']) {
    const g = new GreatEase();
    assert.equal(g.on(why, 30, true, 0), null, 'not at 30x');
    assert.equal(g.on(why, 1000, false, 0), null, 'not with the setting off');
    assert.equal(g.on(why, 1000, true, 0), 10);
    assert.equal(g.step(10, 1), null);
    assert.equal(g.step(10, EASE.hold[why] + 0.1), 1000, 'the old speed comes back');
    assert.equal(g.step(1000, 99), null, 'once');
  }
  // the player's own speed key always wins
  const g = new GreatEase();
  g.on('prayer', 200, true, 0);
  g.playerSpeed();
  assert.equal(g.step(10, 60), null);
  // also a speed set by anything else
  const k = new GreatEase();
  k.on('prayer', 200, true, 0);
  assert.equal(k.step(200, 0.5), null);
  assert.equal(k.prev, 200, 'the eased speed is still on its way to the sim');
  assert.equal(k.step(30, 3), null);
  assert.equal(k.step(30, 60), null);
  // paused meanwhile: it waits
  const q = new GreatEase();
  q.on('age', 200, true, 0);
  assert.equal(q.step(0, 60), null);
  assert.equal(q.step(10, 61), null);
  assert.equal(q.step(10, 62.1), 200);
});

test('time-lapse stays time-lapse: the same thing does not ease it again at once, and an answered prayer lets it go on', () => {
  const g = new GreatEase();
  assert.equal(g.on('prayer', 1000, true, 0), 10);
  g.settled(2);
  assert.equal(g.step(10, 4.9), null);
  assert.equal(g.step(10, 5.1), 1000);
  assert.equal(g.on('prayer', 1000, true, 20), null, 'not every few seconds at 1000x');
  assert.equal(g.on('tower', 1000, true, 21), 10, 'another thing does');
  // a card that opens meanwhile keeps the old speed
  assert.equal(g.take(), 1000);
  assert.equal(g.step(10, 300), null);
});

test('hints: each once, one at a time, none over the opening; one is hushed by a click, all by another', () => {
  const s = new WhisperState();
  assert.ok(s.offer('prayer')); assert.ok(s.offer('choice')); assert.ok(!s.offer('prayer'), 'not twice');
  assert.equal(s.step(0, true), null, 'not now');
  assert.equal(s.step(1, false), 'prayer');
  assert.equal(s.step(1 + WHISPER.life - 0.1, false), 'prayer');
  assert.equal(s.step(1 + WHISPER.life, false), null);
  assert.equal(s.step(2 + WHISPER.life, false), null, 'a breath between two');
  const t = 1 + WHISPER.life + WHISPER.apart;
  assert.equal(s.step(t, false), 'choice');
  s.hush(t + 1);
  assert.equal(s.step(t + 2, false), null);
  const later = new WhisperState(s.save());
  assert.ok(!later.offer('prayer') && !later.offer('choice'), 'kept');
  assert.ok(later.offer('age'));
  later.hushAll();
  assert.equal(later.step(1e6, false), null);
  assert.ok(!new WhisperState(later.save()).offer('heart'), 'hushed for good');
  for (const w of Object.values(WHISPERS)) assert.ok(w.length <= 110 && !/\b(good|evil|cruel|dark|must|should)\b/i.test(w), w);
  assert.equal(whisperOf({ t: 'prayer.raised' } as never), 'prayer');
  assert.equal(whisperOf({ t: 'reach.fell' } as never), null);
  assert.equal(whisperOf({ t: 'moment.open' } as never), 'choice');
});

test('a prayer whose window ran out while its news still stood can be answered by its id for six days, and not after', () => {
  const sim = new Sim({ seed: 5, scenario: 'shore', bound: true, overrides: { n: 30 } } as never);
  sim.step(600);
  const p = sim.u.planets.find((q) => q.people)!, st = p.people!.settlements[0];
  const r = srel(sim.u, p.id, st.id);
  p.people!.worship[0] = 500;
  const lapsed = (id: number) => { r.prayers = [{ id, kind: 'food', since: sim.u.tick - 4000, until: sim.u.tick, urgency: 0.5, god: 0 }]; prayersHourly(makeCtx(sim.u, p), st, false); r.prayers = r.prayers.filter((q) => q.id !== id); };
  lapsed(901);
  assert.equal(r.late?.length, 1);
  const n = sim.u.god.rel!.stats['prayers.answered'] ?? 0;
  const a = sim.applyNow({ k: 'prayer.answer', settlement: st.id, prayer: 901 } as never);
  assert.ok(a.ok, a.msg);
  assert.equal(sim.u.god.rel!.stats['prayers.answered'], n + 1, 'heard');
  assert.ok(!r.prayers.some((q) => q.id === 901) && !r.late?.some((q) => q.id === 901));
  assert.ok(!sim.applyNow({ k: 'prayer.answer', settlement: st.id, prayer: 901 } as never).ok, 'once');
  lapsed(902);
  sim.step(LATE_DAYS * 1440 + 60);
  assert.ok(!sim.applyNow({ k: 'prayer.answer', settlement: st.id, prayer: 902 } as never).ok, 'not after six days');
});

test('the hints have a style of their own: the opening\'s whispers keep theirs (one shared class hid the hint and moved the opening)', () => {
  const css = readFileSync(new URL('../src/ui/styles.css', import.meta.url), 'utf8');
  const hint = readFileSync(new URL('../src/ui/whispers.ts', import.meta.url), 'utf8');
  const hud = ['hud', 'opening', 'shell'].map((f) => readFileSync(new URL(`../src/ui/${f}.ts`, import.meta.url), 'utf8')).join('');
  assert.ok(!/gn-whisper/.test(hint) && !/gn-hintline/.test(hud));
  assert.ok(/\.gn-hintline \{/.test(css));
  assert.equal((css.match(/^\.gn-whisper \{/gm) ?? []).length, 1);
});
