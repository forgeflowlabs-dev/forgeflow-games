// Stage 1, lane play (G9): choices the world puts to the god (god/moments.ts). Every kind is raised by something that
// really happened, has two to four answers of which one is silence, costs nothing, does something real, is seen, moves the
// two roads in its own way, and leaves a line in the Chronicle (and so in the Book). Bound worlds.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Sim } from '../src/sim/sim.ts';
import { AgentFlag } from '../src/sim/types.ts';
import { GODS, MEMK, NEED, NN, NT, TASK, TRAIT } from '../src/sim/people/defs.ts';
import { makeCtx } from '../src/sim/people/ctx.ts';
import { infect } from '../src/sim/life/disease.ts';
import { distM } from '../src/sim/people/world.ts';
import { foodDays } from '../src/sim/people/store.ts';
import { ensureRelation, relationOf, side } from '../src/sim/people/war.ts';
import { funeralFor } from '../src/sim/people/gatherings.ts';
import { landOf } from '../src/sim/people/ledger.ts';
import { srel } from '../src/sim/god/regard.ts';
import { MOMENTS, MOMENT_KINDS, MOMENT_WORDS, momentsHourly, momentsOf, openMoment } from '../src/sim/god/moments.ts';
import { reachDaily, reachSeen, reachView } from '../src/sim/god/reach.ts';

const DAY = 1440;
type M = { open: { id: number; kind: string; title: string; why: string; meta: string; options: { id: string; label: string; says: string }[] } | null; n: number };

/** a bound world with a town that looks to the god, at mid-morning of a day; no moment yet */
function scene(scenario = 'shore', seed = 5, n: number | undefined = 30) {
  const sim = new Sim({ seed, scenario, bound: true, ...(n ? { overrides: { n } } : {}) } as never);
  const p = sim.u.planets.find((q) => (q.people?.agents.count ?? 0) > 0)!;
  const ps = p.people!, A = ps.agents;
  const towns = () => ps.settlements.filter((s) => s.fallen < 0 && !s.band).sort((a, b) => (ps.members.get(b.id)?.length ?? 0) - (ps.members.get(a.id)?.length ?? 0) || a.id - b.id);
  sim.step(600);
  const st = towns()[0];
  for (const t of towns()) reachSeen(sim.u, p.id, t.id);
  for (let s = 0; s < A.hi; s++) if (A.alive[s]) { A.faith[s * GODS] = 0.4; A.love[s * GODS] = 0.3; A.fear[s * GODS] = 0.3; A.loyalty[s * GODS] = 0.3; }
  reachDaily(sim.u);
  const mem = (t = st) => (ps.members.get(t.id) ?? []).slice();
  const grown = (t = st) => mem(t).filter((s) => !(A.flags[s] & AgentFlag.child));
  const mean = (a: Float32Array, t = st) => mem(t).reduce((q, s) => q + a[s * GODS], 0) / Math.max(1, mem(t).length);
  const roads = (t = st) => ({ trust: mean(A.love, t), fear: mean(A.fear, t), faith: mean(A.faith, t) });
  const raise = (kind: string, sid = st.id) => sim.applyNow({ k: 'moment.raise', kind, settlement: sid } as never);
  const say = (answer: string) => sim.applyNow({ k: 'moment.answer', answer } as never);
  const open = () => (sim.query('moments') as M).open;
  return { sim, u: sim.u, p, ps, A, st, towns, mem, grown, roads, raise, say, open, x: () => makeCtx(sim.u, p), log: () => sim.u.chronicle.slice(-4).map((e) => e.text).join('\n') };
}
type Scene = ReturnType<typeof scene>;

/** run one kind through all its answers, each in a world of its own; returns trust and fear moved by each */
function each(kind: string, make: () => Scene, see: Record<string, (s: Scene, before: ReturnType<Scene['roads']>) => void>, form = kind): Record<string, { trust: number; fear: number }> {
  const out: Record<string, { trust: number; fear: number }> = {};
  const words = MOMENT_WORDS[form];
  assert.ok(words.opts.length >= 2 && words.opts.length <= 4);
  assert.equal(words.opts[words.opts.length - 1].id, 'silence');
  for (const o of words.opts) {
    const s = make();
    const r = s.raise(kind);
    assert.ok(r.ok, `${kind}: ${r.msg}`);
    const m = s.open()!;
    assert.equal(m.kind, kind);
    assert.ok(!/[{}]|undefined/.test(`${m.title}${m.why}${m.meta}${m.options.map((q) => q.label + q.says)}`), `${m.title} | ${m.meta} | ${m.why}`);
    s.ps.worship[0] = 0;
    const before = s.roads(), talk = s.u.god.reach!.talk?.[`${s.p.id}:${s.st.id}`] ?? 0, lines = s.u.chronicle.length;
    const a = s.say(o.id);
    assert.ok(a.ok, a.msg);
    assert.equal(s.open(), null);
    assert.ok(reachView(s.u).pool >= 0 && !/worship/.test(a.msg ?? ''), 'free');
    const after = s.roads();
    out[o.id] = { trust: after.trust - before.trust, fear: after.fear - before.fear };
    // silence gives no talk, every other answer does
    const now = s.u.god.reach!.talk?.[`${s.p.id}:${s.st.id}`] ?? 0;
    if (o.id === 'silence') assert.ok(now <= talk, 'silence is nothing to speak of'); else assert.ok(now > talk, `${kind}.${o.id}: they speak of it`);
    if (o.line) {
      const line = s.u.chronicle.slice(lines).find((e) => e.kind === 'god' && /(said the god|The god|the god|heard nothing|no answer|told them|The sky struck|Something went|argued|first cup)/.test(e.text));
      assert.ok(line, `${kind}.${o.id}: a line in the Chronicle`);
      assert.ok(!/[{}]|undefined/.test(line.text), line.text);
      assert.ok(o.id === 'silence' || line.weight >= 2, 'heavy enough for the Book');
    }
    see[o.id]?.(s, before);
    s.sim.step(30);
  }
  // no two answers push the two roads the same way
  const sig = Object.values(out).map((q) => `${q.trust.toFixed(2)}/${q.fear.toFixed(2)}`);
  assert.equal(new Set(sig).size, sig.length, `${kind}: ${JSON.stringify(out)}`);
  return out;
}
const gathered = (s: Scene) => s.mem().filter((k) => s.A.task[k] === TASK.gather).length;

test('moments: a burial, a feast, a discovery: the quiet ones', () => {
  const out = each('grave', () => { const s = scene(); funeralFor(s.x(), s.st, 999999, []); return s; }, {
    with: (s) => assert.ok(gathered(s) > 0, 'they kneel'), earth: (s) => assert.ok(gathered(s) > 0, 'they mourn'),
    live: (s) => assert.ok(gathered(s) > 0) });
  assert.ok(out.with.trust > 0.04 && Math.abs(out.with.fear) < 0.01);
  assert.ok(out.live.fear > 0.05);
  const food = (s: Scene) => foodDays(s.x(), s.st);
  let f0 = 0;
  each('feast', () => {
    const s = scene();
    landOf(s.st).gatherings.push({ kind: 'harvest', from: s.u.tick + 300, until: s.u.tick + 700, cell: s.st.cell, pos: [...s.st.pos] as [number, number, number], about: [], came: [] });
    f0 = food(s);
    return s;
  }, {
    glad: (s) => { assert.ok(food(s) < f0, 'the store gives'); assert.ok(gathered(s) > 0, 'they dance'); },
    cup: (s) => assert.ok(reachView(s.u).pool > 0, 'they give first'),
    lay: (s) => { assert.ok(!landOf(s.st).gatherings.some((g) => g.kind === 'harvest'), 'no feast'); assert.ok(Math.abs(food(s) - f0) < 1e-6); } });
  const knowers = (s: Scene, k: number) => s.mem().filter((m) => s.A.knows(m, k)).length;
  const K: { k: number; n: number } = { k: -1, n: 0 };
  each('craft', () => {
    const s = scene();
    const x = s.x(), a = s.grown()[0];
    const k = x.rt.list.findIndex((_, i) => !s.mem().some((m) => s.A.knows(m, i)) && !s.st.library.includes(i));
    assert.ok(k >= 0);
    s.A.setKnows(a, k, true); s.st.library.push(k); s.st.library.sort((q, w) => q - w);
    s.u.chronicleAdd(s.p, 'discovery', `In ${s.st.name} someone worked it out.`, 2, [{ kind: 'agent', id: s.A.id[a], planet: s.p.id }]);
    K.k = k; K.n = knowers(s, k);
    return s;
  }, { teach: (s) => { void s; } });
  assert.equal(K.n, 1);
});

test('moments: a quarrel and a theft: what becomes of the one brought before the god', () => {
  const quarrel = () => {
    const s = scene();
    const [a, b] = s.grown().filter((q) => s.A.id[q] !== s.st.leader);
    for (const q of s.grown()) { s.A.traits[q * NT + TRAIT.aggression] = 0.2; s.A.inside[q] = -1; }
    s.A.traits[a * NT + TRAIT.aggression] = 0.9; s.A.mood[a] = 0.2; s.A.health[b] = 1;
    return s;
  };
  const A0 = (s: Scene) => s.grown().reduce((q, w) => (s.A.traits[w * NT + TRAIT.aggression] > s.A.traits[q * NT + TRAIT.aggression] ? w : q));
  const out = each('wrong', quarrel, {
    repay: (s) => assert.ok(s.A.traits[A0(s) * NT + TRAIT.aggression] < 0.85, 'quieter after it'),
    sky: (s) => assert.ok(s.u.chronicle.slice(-3).some((e) => /The sky struck/.test(e.text))) });
  assert.ok(out.pardon.trust > out.sky.trust && out.sky.fear > out.pardon.fear + 0.05);
  // the blow really fell
  const s = quarrel();
  const before = s.grown().reduce((t, q) => t + s.A.health[q], 0);
  assert.ok(s.raise('wrong').ok);
  assert.ok(s.grown().reduce((t, q) => t + s.A.health[q], 0) < before - 0.1);
  // a theft from the next town, and "send them away": the thief lives there now
  const t = scene('babel', 1, 24);
  const [home, next] = t.towns();
  const thief = t.grown(home).find((q) => t.A.id[q] !== home.leader && !t.A.mission[q])!;
  t.A.remember(thief, MEMK.stole, t.u.tick, next.id);
  assert.ok(t.raise('wrong', home.id).ok);
  assert.match(t.open()!.meta, /took food from/);
  const id = t.A.id[thief];
  assert.ok(t.say('out').ok);
  assert.notEqual(t.A.settlement[t.A.slotOf(id)], home.id);
});

test('moments: a sickness in a few houses: shut off it stops, tended it mends sooner', () => {
  const make = () => {
    const s = scene();
    const x = s.x(), d = x.c.diseases.list.findIndex((q) => !q.species);
    const l = s.grown().slice(0, 4);
    for (const q of l) { s.A.disease[q] = -1; s.A.immune[q] = 0; infect(x, q, d); }
    for (const q of l.slice(0, 3)) { s.A.infectT[q] = s.u.tick - 10; s.A.sickEnd[q] = s.u.tick + 4 * DAY; s.A.home[q] = 1; }
    s.A.home[l[3]] = 2; // (carries it unseen, in another house)
    return s;
  };
  const sick = (s: Scene) => s.mem().filter((q) => s.A.disease[q] >= 0);
  each('sick', make, {
    apart: (s) => { assert.equal(sick(s).length, 3, 'nobody in another house carries it'); assert.ok(s.A.sickEnd[sick(s)[0]] > s.u.tick + 4.5 * DAY, 'they lie longer'); },
    tend: (s) => { const ill = sick(s).filter((q) => s.u.tick >= s.A.infectT[q]); assert.ok(s.A.sickEnd[ill[0]] < s.u.tick + 3 * DAY, 'they mend sooner'); assert.ok(s.mem().some((q) => s.A.task[q] === TASK.heal), 'someone goes in to them'); },
    silence: (s) => assert.equal(sick(s).length, 4) });
});

test('moments: who leads after the old one: the god names one, or lets them choose', () => {
  const make = () => {
    const s = scene();
    const L = s.A.slotOf(s.st.leader);
    s.A.health[L] = 0.3;
    for (let q = 0; q < s.A.hi; q++) { if (s.A.mother[q] === s.st.leader) s.A.mother[q] = 0; if (s.A.father[q] === s.st.leader) s.A.father[q] = 0; }
    return s;
  };
  const leaders = new Set<number>();
  const out = each('heir', make, {
    bold: (s) => { leaders.add(s.st.leader); assert.ok(s.A.flags[s.A.slotOf(s.st.leader)] & AgentFlag.leader); },
    calm: (s) => void leaders.add(s.st.leader), own: (s) => void leaders.add(s.st.leader) });
  assert.equal(leaders.size, 3, 'three different people');
  assert.ok(out.bold.fear > out.calm.fear && out.calm.trust > out.bold.trust);
  const s = make();
  const L = s.A.slotOf(s.st.leader);
  s.A.mother[s.grown().find((q) => q !== L)!] = s.st.leader;
  assert.ok(!s.raise('heir').ok, 'a grown child is an heir: nothing to ask');
});

test('moments: a child strays at dusk: it really is out there, and each answer brings it home in its own way', () => {
  const make = () => {
    const s = scene();
    const x = s.x();
    for (let h = 0; h < 30 && !s.raise('lost').ok; h++) {
      const c = s.mem().find((q) => { const a = (s.u.tick - s.A.birth[q]) / x.year; return a >= 5 && a <= 12; }) ?? s.mem().find((q) => s.A.flags[q] & AgentFlag.child)!;
      s.A.birth[c] = s.u.tick - Math.round(8 * x.year);
      s.sim.step(40);
    }
    const m = openMoment(s.u);
    assert.ok(m, 'a child out at dusk');
    delete momentsOf(s.u).open; momentsOf(s.u).seen = {};
    return { s, m: m! };
  };
  const far = (s: Scene, id: number) => { const q = [0, 0, 0]; s.A.posAt(s.A.slotOf(id), s.u.tick, q); return distM(s.p, q, s.st.pos); };
  for (const a of ['show', 'send', 'learn', 'silence']) {
    const { s, m } = make();
    momentsOf(s.u).open = m;
    const id = m.agents![0];
    s.sim.step(200);
    assert.ok(openMoment(s.u), 'still missed');
    assert.ok(far(s, id) > 120, `far from home: ${far(s, id)}`);
    const w = s.A.faith[s.A.slotOf(id) * GODS];
    assert.ok(s.say(a).ok);
    if (a === 'show') assert.ok(s.A.faith[s.A.slotOf(id) * GODS] > w + 0.2);
    if (a === 'send') assert.ok(s.mem().filter((q) => s.A.task[q] === TASK.explore).length >= 1, 'they go out');
    s.sim.step(a === 'show' ? 360 : DAY);
    assert.ok(s.A.slotOf(id) >= 0, 'alive');
    assert.ok(far(s, id) < 250, `home again (${a}): ${Math.round(far(s, id))} m`);
  }
});

test('moments: the lean store: all alike, or those who gather', () => {
  const make = () => {
    const s = scene();
    const x = s.x();
    for (const it of x.info[s.st.species].foods) s.st.store[it] = 0;
    s.st.store[x.info[s.st.species].foods[0]] = (s.mem().length * 1.2) / x.info[s.st.species].edible[x.info[s.st.species].foods[0]];
    s.mem().forEach((q, i) => { s.A.needs[q * NN + NEED.food] = i % 2 ? 0.9 : 0.3; });
    return s;
  };
  const spread = (s: Scene) => { const l = s.mem().map((q) => s.A.needs[q * NN + NEED.food]); return Math.max(...l) - Math.min(...l); };
  const out = each('store', make, { even: (s) => assert.ok(spread(s) < 0.05, 'nobody ate first'), silence: (s) => assert.ok(spread(s) > 0.4) }, 'store.lean');
  assert.ok(out.even.trust > 0.04 && out.work.fear > 0.04);
});

test('moments: two towns: prayers at once, hunger beside plenty, a first meeting', () => {
  const pair = () => { const s = scene('babel', 1, 24); const [a, b] = s.towns(); return { s, a, b }; };
  const pray = (s: Scene, sid: number, id: number, kind: string) => srel(s.u, s.p.id, sid).prayers.push({ id, kind, since: s.u.tick, until: s.u.tick + 3000, urgency: 0.8, god: 0 });
  const two = (ans: string) => {
    const { s, a, b } = pair();
    for (const t of s.towns()) srel(s.u, s.p.id, t.id).prayers = [];
    pray(s, a.id, 9001, 'rain'); pray(s, b.id, 9002, 'warmth');
    assert.ok(s.raise('two', a.id).ok);
    assert.match(s.open()!.why, /One would undo the other/);
    const ra = s.roads(a), rb = s.roads(b);
    assert.ok(s.say(ans).ok);
    const has = (sid: number, id: number) => srel(s.u, s.p.id, sid).prayers.some((q) => q.id === id);
    return { a: has(a.id, 9001), b: has(b.id, 9002), da: s.roads(a).trust - ra.trust, db: s.roads(b).trust - rb.trust };
  };
  const first = two('first'), second = two('second'), share = two('share');
  assert.ok(!first.a && first.b && first.da > 0.05 && first.db < -0.03, JSON.stringify(first));
  assert.ok(second.a && !second.b && second.db > 0.05 && second.da < -0.03, JSON.stringify(second));
  assert.ok(share.a && share.b);
  // hunger beside plenty
  const hunger = (ans: string) => {
    const { s, a, b } = pair();
    const x = s.x(), foods = x.info[a.species].foods;
    for (const t of s.towns()) for (const it of foods) t.store[it] = 0;
    b.store[foods[0]] = (s.mem(b).length * 20) / x.info[b.species].edible[foods[0]];
    if (!a.contacts.includes(b.id)) a.contacts.push(b.id);
    const r = s.raise('store', a.id);
    assert.ok(r.ok, r.msg);
    assert.match(s.open()!.title, /one has plenty/);
    const full = foodDays(x, b), lean = foodDays(x, a);
    assert.ok(s.say(ans).ok);
    return { gave: full - foodDays(s.x(), b), got: foodDays(s.x(), a) - lean, out: s.ps.missions.filter((m) => m.kind === 'gift' && m.to === a.id).length };
  };
  const open = hunger('open'), bread = hunger('bread'), keep = hunger('keep');
  assert.ok(open.gave > 1 && (open.out > 0 || open.got > 1), JSON.stringify(open));
  assert.ok(bread.got > 1 && bread.gave < 0.01, JSON.stringify(bread));
  assert.ok(keep.gave < 0.01 && keep.got < 0.01);
  // a first meeting
  const meet = (ans: string) => {
    const s = scene('neighbours', 1, undefined);
    const a = s.st, b = s.towns().find((t) => t.polity !== a.polity)!;
    assert.ok(b, 'two peoples');
    const r = relationOf(s.x(), a.polity, b.polity) ?? ensureRelation(s.x(), a.polity, b.polity)!;
    momentsOf(s.u).begun = s.u.tick - 10;
    r.contact = s.u.tick; r.war = -1;
    assert.ok(s.raise('contact', a.id).ok);
    const before = r.op[side(r, a.polity)];
    assert.ok(s.say(ans).ok);
    return r.op[side(r, a.polity)] - before;
  };
  assert.ok(meet('fire') > 0.2 && meet('ours') < -0.15);
});

test('moments: a town that defies the god, and a prophet who asks what to say', () => {
  const s = scene();
  srel(s.u, s.p.id, s.st.id).answer = { tick: s.u.tick - 60, kind: 'curse' };
  assert.ok(s.raise('defiance').ok);
  const fear = s.roads().fear;
  const r = s.say('strike');
  assert.ok(r.ok, r.msg);
  assert.ok(s.roads().fear > fear, 'the bolt was seen');
  assert.ok(!srel(s.u, s.p.id, s.st.id).answer, 'it is answered');
  const make = () => {
    const q = scene();
    q.u.god.reach!.tier = 4; q.ps.worship[0] = 500;
    assert.ok(q.sim.applyNow({ k: 'prophet.call', agent: q.A.id[q.grown()[0]] } as never).ok);
    q.st.recent.death = q.u.tick;
    q.u.god.reach!.talk = {};
    return q;
  };
  const out = each('word', make, { near: (q) => assert.ok(gathered(q) > 0) });
  assert.ok(out.near.trust > out.mind.trust && out.mind.fear > out.near.fear);
});

test('moments: one at a time, unanswered is silence, the same kind not twice in 24 days, never in an unbound world; old and mid-moment saves run on', () => {
  const s = scene();
  const hour = (sim: Sim) => { for (const p of sim.u.planets) if (p.alive) momentsHourly(sim.u, p); };
  const M = momentsOf(s.u);
  hour(s.sim);
  assert.equal(M.open, undefined, 'not in the first day and a half');
  M.begun -= 2 * DAY;
  funeralFor(s.x(), s.st, 999999, []);
  hour(s.sim);
  const first = openMoment(s.u)!;
  assert.ok(first);
  hour(s.sim);
  assert.equal(M.open, first, 'one at a time');
  // a save with it open goes on tick for tick, and the unanswered one becomes silence
  const b = Sim.load(s.sim.save());
  s.sim.step(4 * DAY); b.step(4 * DAY);
  assert.equal(b.hash(), s.sim.hash());
  assert.notEqual(openMoment(s.u)?.id, first.id);
  assert.ok(s.u.god.rel!.moments!.seen[`${s.p.id}:${s.st.id}:${first.kind}`] !== undefined, 'kept: not put again');
  // a save from before them
  const o = scene();
  delete o.u.god.rel!.moments;
  const old = Sim.load(o.sim.save());
  old.step(DAY);
  // an unbound world is left alone
  const f = new Sim({ seed: 5, scenario: 'shore', overrides: { n: 30 } } as never);
  f.step(3 * DAY);
  assert.equal(f.u.god.rel?.moments, undefined);
  assert.ok(MOMENT_KINDS.length >= 7 && MOMENTS.again >= 24);
});

test('moments: the words are plain, short enough for the card, and judge nobody', () => {
  const banned = /\b(good|evil|kind|cruel|light|dark|sin|holy|wicked|reward|punish)\b/i;
  for (const [id, w] of Object.entries(MOMENT_WORDS)) {
    for (const t of [w.title, w.pill, w.meta, w.why, ...w.opts.flatMap((o) => [o.label, o.says, o.line])]) assert.ok(!banned.test(t), `${id}: ${t}`);
    assert.ok(w.title.length <= 44 && w.why.length <= 96, `${id}: ${w.title} | ${w.why}`);
    for (const o of w.opts) assert.ok(o.label.length <= 34 && o.says.length <= 64, `${id}.${o.id}: ${o.label} | ${o.says}`);
  }
});
