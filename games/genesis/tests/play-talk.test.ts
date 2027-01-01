// Stage 1, lane play (G3): "the talk". A day adds to the next standing's hold only while the god's people have a fresh
// reason to speak of it; what gives one, how much is laid up, that it runs out, and that an old save starts full. Bound worlds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { REACH, reachDaily, reachTalk, reachView, startStanding, talkOfPower, townReach, type ReachView } from '../src/sim/god/reach.ts';
import { srel } from '../src/sim/god/regard.ts';
import { nextLine, reachCard, talkLine, talkTitle } from '../src/ui/reach.ts';
import { world, ctx } from './reach-helpers.ts';

const DAY = 1440;
const days = (sim: Sim, key: string) => ((sim.u.god.reach!.talk![key] ?? sim.u.tick) - sim.u.tick) / DAY;

/** a town of believers the god has been seen in; no talk yet */
function town(bound = true) {
  const sim = world(bound);
  const x = ctx(sim);
  x.clear();
  for (const s of x.grown) x.set(s, 0.8, 0.8, 0);
  x.seen();
  const key = `${x.p.id}:${x.st.id}`;
  /** n days pass: the clock and the daily count (the people's regard is held) */
  const pass = (n: number): ReachView => { for (let i = 0; i < n; i++) { sim.u.tick += DAY; reachDaily(sim.u); } return reachView(sim.u); };
  return { sim, key, pass, ...x };
}

test('talk: a day counts only while they have something to say; out of it the held days stand still and do not fall', () => {
  const x = town();
  // no reason to speak at all: not even the first standing
  let v = x.pass(5);
  assert.equal(v.tier, 0);
  assert.equal(v.next!.held, 0);
  assert.equal(v.talk!.days, 0);
  // reasons for four days: the first day makes Whispered, three more count toward Known, then nothing moves
  reachTalk(x.sim.u, x.p.id, x.st.id, 4);
  assert.equal(reachView(x.sim.u).talk!.days, 4);
  v = x.pass(1);
  assert.equal(v.tier, 1);
  v = x.pass(3);
  const held = v.next!.held;
  assert.ok(held >= 3 && held <= 6, `held ${held}`);
  v = x.pass(40);
  assert.equal(v.tier, 1, 'forty days of nothing raise no standing');
  assert.equal(v.next!.held, held, 'the held days stand still');
  assert.equal(v.talk!.days, 0);
  // a new reason: they count again from where they stood
  reachTalk(x.sim.u, x.p.id, x.st.id, 1);
  v = x.pass(1);
  assert.ok(v.next!.held > held);
});

test('talk: one busy day can lay up a year (12 days) at most, too little for Known however many follow', () => {
  const x = town();
  for (let i = 0; i < 40; i++) reachTalk(x.sim.u, x.p.id, x.st.id, 6);
  assert.equal(days(x.sim, x.key), REACH.talkMax);
  const v = x.pass(400);
  assert.equal(v.tier, 1);
  assert.ok(REACH.talkMax * 2 < REACH.hold[2], 'even at two a day the bank alone never fills the hold of Known');
});

test('talk: what gives it, by size: a free act, a basic, a paid power by its band, an answered prayer, a word kept or failed', () => {
  const list = world().content.powers.list;
  const of = (id: string) => talkOfPower(list.find((p) => p.id === id));
  assert.equal(of('stroke'), 1);
  for (const id of ['rain', 'gift', 'lightning']) assert.equal(of(id), 2, id);
  const paid = (tier: number) => talkOfPower({ id: 'x', command: 'x', tier } as never);
  assert.deepEqual([0, 1, 2, 3, 4].map(paid), [3, 4, 5, 6, 6], 'a paid power by its band');
  assert.equal(talkOfPower(list.find((p) => p.id === 'rain'), 'water.rain', 12), 3, 'a free one sent large and paid for: the first band');
  // the acts themselves, seen in the town
  let x = town();
  assert.ok(x.cast({ k: 'settlement.gift', settlement: x.st.id, items: { bread: 6 } }).ok);
  assert.ok(Math.abs(days(x.sim, x.key) - 2) < 0.01, `a gift: ${days(x.sim, x.key)}`);
  assert.ok(x.cast({ k: 'miracle.lightning', pos: x.at }).ok);
  assert.ok(Math.abs(days(x.sim, x.key) - 4) < 0.01, 'counted on from what is there');
  // far from anyone: nobody saw it, nobody speaks of it
  x = town();
  assert.ok(x.cast({ k: 'miracle.lightning', pos: x.at.map((v) => -v) }).ok);
  assert.equal(x.sim.u.god.reach!.talk![x.key], undefined);
  // an answered prayer: its own three days, whatever power carried it
  x = town();
  srel(x.sim.u, x.p.id, x.st.id).prayers.push({ id: 900, kind: 'food', since: x.sim.u.tick, until: x.sim.u.tick + 3000, urgency: 0.9, god: 0 });
  const r = x.cast({ k: 'prayer.answer', settlement: x.st.id });
  assert.ok(r.ok, r.msg);
  assert.ok(Math.abs(days(x.sim, x.key) - 3) < 0.01, `an answered prayer: ${days(x.sim, x.key)}`);
  // a word spoken through the prophet: kept 4 (and the deed that kept it), failed 2; the prophet's own failed reading none
  x = town();
  x.pool(500);
  assert.ok(x.cast({ k: 'prophet.call', agent: x.A.id[x.grown[0]] }).ok);
  delete x.sim.u.god.reach!.talk![x.key];
  assert.ok(x.cast({ k: 'prophet.foretell', agent: x.A.id[x.grown[0]], what: 'food', days: 2 }).ok);
  const before = days(x.sim, x.key);
  assert.ok(x.cast({ k: 'settlement.gift', settlement: x.st.id, items: { bread: 6 } }).ok);
  assert.ok(Math.abs(days(x.sim, x.key) - before - REACH.talk.kept - 2) < 0.01, `kept: ${days(x.sim, x.key) - before}`);
  x = town();
  const pr = (by: string) => ({ id: 901, kind: 'rain', planet: x.p.id, settlement: x.st.id, agent: x.A.id[x.grown[0]], from: x.sim.u.tick, until: x.sim.u.tick + 1, by });
  x.sim.u.god.rel!.prophecies.push(pr('prophet'));
  x.sim.step(120);
  assert.equal(x.sim.u.god.rel!.prophecies.length, 0);
  assert.equal(x.sim.u.god.reach!.talk![x.key], undefined, 'the prophet\'s own reading is not the god\'s act');
  x.sim.u.god.rel!.prophecies.push({ ...pr('god'), from: x.sim.u.tick, until: x.sim.u.tick + 1 });
  x.sim.step(120);
  assert.ok(days(x.sim, x.key) > 1.8 && days(x.sim, x.key) <= 2, 'the god\'s word that failed: two days');
});

test('talk: a disaster is one reason however long it lasts, and nature gives none', () => {
  const x = town();
  x.sim.u.god.reach!.tier = 4;
  x.pool(5000);
  assert.ok(x.cast({ k: 'disaster.spawn', kind: 'heat-wave', pos: x.at }).ok);
  const t0 = x.sim.u.tick;
  x.sim.step(DAY);
  assert.ok(Math.abs(x.sim.u.god.reach!.talk![x.key] - t0 - 6 * DAY) < 120, 'six days from the hour it was felt, not six a tick');
  const y = town();
  const r = y.sim.applyNow({ k: 'disaster.spawn', kind: 'heat-wave', pos: y.at, god: 0 } as never);
  void r;
  for (const d of y.sim.u.god.disasters) { d.god = -1; d.cause = 'nature'; }
  y.sim.step(DAY);
  assert.ok(!(y.sim.u.god.reach!.talk![y.key] > 0), 'nature\'s heat is no act of the god');
});

test('talk: enough of them must have a reason: as many as the next standing asks, or half of all who follow', () => {
  const x = town();
  const R = x.sim.u.god.reach!;
  R.tier = 1;
  const t = x.sim.u.tick;
  // a big following in five towns, one of them with something to say
  const row = (tf: number) => ({ m: 0, g: 0, ff: 0, fd: 0, n: tf / 2, tf });
  R.towns = { '0:1': row(60), '0:2': row(60), '0:3': row(60), '0:4': row(60), '0:5': row(60) };
  R.f = 300;
  R.talk = { '0:1': t + 5 * DAY };
  assert.equal(reachView(x.sim.u).talk!.days, 5, 'toward Known (30 follow) one town of 60 is enough');
  R.tier = 2;
  assert.equal(reachView(x.sim.u).talk!.days, 0, 'toward Worshipped (150) it is not');
  R.talk = { '0:1': t + 5 * DAY, '0:2': t + 3 * DAY, '0:3': t + 9 * DAY };
  assert.equal(reachView(x.sim.u).talk!.days, 3, 'three towns hold 180: until the first of them falls silent');
  R.tier = 3;
  assert.equal(reachView(x.sim.u).talk!.days, 3, 'toward Most High (500, more than there are) half of all who follow');
});

test('talk: an old save has no talk stored: it loads, starts full, and runs on; a scenario\'s standing starts full too', () => {
  const x = town();
  reachTalk(x.sim.u, x.p.id, x.st.id, 3);
  x.pass(2);
  const bytes = x.sim.save();
  const again = Sim.load(bytes);
  assert.deepEqual(again.u.god.reach!.talk, x.sim.u.god.reach!.talk, 'the talk is saved');
  // the same world as a build before the talk saved it
  delete x.sim.u.god.reach!.talk;
  for (const t of Object.values(x.sim.u.god.reach!.towns)) delete t.tf;
  const old = Sim.load(x.sim.save());
  assert.equal(old.u.god.reach!.talk, undefined);
  assert.equal(reachView(old.u).talk!.days, REACH.talkMax, 'shown as full before the first day is counted');
  old.step(DAY * 2);
  const v = reachView(old.u);
  assert.ok(v.talk!.days >= REACH.talkMax - 3 && v.talk!.days <= REACH.talkMax - 1, `then it runs down like any other: ${v.talk!.days}`);
  const s = town();
  startStanding(s.sim.u, 1, 60);
  assert.equal(townReach(s.sim.u, s.p.id, s.st.id)!.talk, REACH.talkMax);
});

test('talk: the god\'s card says how many of the days they had and when the talk runs out, in plain words', () => {
  const R = (o: Partial<ReachView> = {}): ReachView => ({ bound: true, tier: 1, standing: 'Whispered', best: 1, following: 34, believers: 23, trust: 23, fear: 21, both: 21, trustShare: 0.5, fearShare: 0.45, share: 0.4,
    pool: 46, cap: 89, gathered: { total: 9, trust: 6, fear: 3 }, measure: 12, given: 4, next: { tier: 2, standing: 'Known', f: 30, share: 0.5, shareF: 20, held: 12.4, hold: 30 }, falling: 0, talk: { days: 5, max: 12 }, ...o });
  assert.equal(nextLine(R()), 'Known after 30 days of talk of you: 12 so far.');
  assert.ok(!/season/.test(nextLine(R())), 'a season is three days here: the word was wrong');
  assert.equal(talkLine(R()), 'They will talk of you for 5 more days.');
  assert.equal(talkLine(R({ talk: { days: 1, max: 12 } })), 'They will talk of you for one more day.');
  assert.match(talkLine(R({ talk: { days: 0, max: 12 } })), /^They have said all they had to say of you\./);
  assert.equal(talkLine(R({ falling: 4 })), '');
  assert.equal(talkLine(R({ following: 12, next: { tier: 2, standing: 'Known', f: 30, share: 0.5, shareF: 20, held: 0, hold: 30 } })), '', 'too few follow: that is the thing to say');
  assert.equal(talkLine(R({ talk: undefined })), '', 'an older sim sends none');
  assert.match(talkTitle(R()), /fresh reason to speak of you/);
  const c = reachCard(R({ talk: { days: 1, max: 12 } }))!;
  assert.ok(c.talk && c.talkOut);
});
