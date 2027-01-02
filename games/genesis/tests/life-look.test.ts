// Stage 1, lane life, second round: how people look and how far they get. Clothes have cloth's colours and people
// theirs; a fighter's weapon and shield are there beyond arm's length; the dead go on a bier between two; peoples with
// boats find the shores along their coast.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Sim } from '../src/sim/sim.ts';
import type { Command } from '../src/sim/types.ts';
import { DEATH } from '../src/sim/people/defs.ts';
import { die } from '../src/sim/people/lifecycle.ts';
import { newMission, routeBetween, volunteers } from '../src/sim/people/missions.ts';
import { contactsDaily } from '../src/sim/people/culture.ts';
import { storeAdd } from '../src/sim/people/store.ts';
import { HELD, speciesAt } from '../src/render/life/catalog.ts';
import { SIDE_LIN, bodyColours, clothColour } from '../src/render/life/wardrobe.ts';
import { bipedMesh, BPART } from '../src/render/gen/bodygen.ts';
import { BufferAttribute } from 'three';
import { earlyAttr, flushUploads, setUploadGL, uploadFrameBegin, uploadSchedReset } from '../src/render/uploadsched.ts';
import { ctx, must } from './helpers/peoples.ts';

/** CIELAB of a linear colour */
const lab = (c: ArrayLike<number>): number[] => {
  const f = (t: number): number => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((0.4124 * c[0] + 0.3576 * c[1] + 0.1805 * c[2]) / 0.95), y = f(0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]), z = f((0.0193 * c[0] + 0.1192 * c[1] + 0.9505 * c[2]) / 1.089);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
};
const dE = (a: ArrayLike<number>, b: ArrayLike<number>): number => { const p = lab(a), q = lab(b); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]); };

test('nobody is dressed in the colour of their skin: cloth stands apart from it in every era, and people differ', () => {
  const sp = speciesAt(0), skin = [0, 0, 0], hair = [0, 0, 0], cloth = [0, 0, 0];
  for (const era of [0, 1, 2, 3, 5, 8]) {
    let like = 0; const skins: number[] = [];
    for (let id = 1; id <= 400; id++) {
      bodyColours(id, sp, false, skin, hair); clothColour(id, era, id % 4, 0, -1, cloth);
      if (dE(skin, cloth) < 9) like++;
      skins.push(lab(skin)[0]);
    }
    assert.ok(like < 400 * 0.1, `era ${era}: ${like} of 400 wear the colour of their skin`);
    skins.sort((a, b) => a - b);
    assert.ok(skins[360] - skins[40] > 18, 'skins run from dark to light');
  }
  // the two sides of a fight: any two bands' colours can be told apart
  for (let i = 0; i < SIDE_LIN.length; i++) for (let j = i + 1; j < SIDE_LIN.length; j++) assert.ok(dE(SIDE_LIN[i], SIDE_LIN[j]) > 15, `sides ${i} and ${j}`);
});

test('weapons, shields and the bier are still there in the middle distance', () => {
  for (const lod of [0, 1, 2]) {
    const m = bipedMesh(lod, { furred: false, webbed: false }), sel = m.geo.getAttribute('aSel'), rig = m.geo.getAttribute('aRig'), n = new Map<number, number>(); let face = 0;
    for (let i = 0; i < sel.count; i++) { n.set(sel.getZ(i), (n.get(sel.getZ(i)) ?? 0) + 1); if (Math.round(rig.getW(i)) === BPART.shield) face++; }
    for (const t of [HELD.spear, HELD.sword, HELD.axe, HELD.club, HELD.shield, HELD.bier]) assert.ok((n.get(t) ?? 0) > 5, `lod ${lod}, held ${t}`);
    // its painted side is the outer one (away from the body, +x: the left arm)
    const P = m.geo.getAttribute('position'), ix = m.geo.index!; let out = 0;
    for (let t = 0; t < ix.count; t += 3) { const [a, b, c] = [ix.getX(t), ix.getX(t + 1), ix.getX(t + 2)]; if (Math.round(rig.getW(a)) !== BPART.shield) continue; out += (P.getY(b) - P.getY(a)) * (P.getZ(c) - P.getZ(a)) - (P.getZ(b) - P.getZ(a)) * (P.getY(c) - P.getY(a)); }
    assert.ok(out > 0, `lod ${lod}: the painted side faces outward`);
    assert.ok(face > 5, `lod ${lod}: a shield's face`);
  }
});

test('the dead are carried level between two', () => {
  const sim = new Sim({ seed: 3, scenario: 'sandbox', overrides: { vegetation: 1 } });
  must(sim, { k: 'set', path: 'disasters.natural', value: 0 } as Command);
  const p = sim.u.planets[0], x = ctx(sim), ps = x.ps, A = x.A;
  assert.ok(sim.applyNow({ k: 'life.spawn-people', species: 'plains-folk', count: 50, era: 'bronze', settled: true } as unknown as Command).ok);
  must(sim, { k: 'meta.reach', bound: true } as unknown as Command);
  const st = ps.settlements[0];
  for (let k = 0; k < 60; k++) { const d = sim.u.sun(p, sim.u.tick).dir; if (st.pos[0] * d[0] + st.pos[1] * d[1] + st.pos[2] * d[2] > 0.55) break; sim.step(30); }
  const s = (ps.members.get(st.id) ?? []).find((q) => A.inside[q] < 0 && !(A.flags[q] & 1))!, id = A.id[s];
  assert.ok(die(x, s, DEATH.age));
  const b = ps.bodies!.find((q) => q.id === id)!;
  let two = false;
  for (let k = 0; k < 2880 && !two && !ps.graves?.some((g) => g.id === id); k++) {
    sim.step(1);
    if (b.stage !== 1 || !b.by2) continue;
    const a = sim.snapshot({ full: true }).planets[0].agents!, at = (q: number): number[] => { const i = [...a.id].indexOf(q); return [a.pos[i * 3], a.pos[i * 3 + 1], a.pos[i * 3 + 2]]; };
    const u = at(b.by), v = at(b.by2), w = at(id);
    // (the chord: positions come in single precision)
    const far = (e: number[], f: number[]): number => Math.hypot(e[0] - f[0], e[1] - f[1], e[2] - f[2]) * p.st.radius;
    assert.ok(Math.abs(far(u, v) - 2.4) < 0.3, `a pole's length apart: ${far(u, v).toFixed(2)} m`);
    assert.ok(Math.abs(far(u, w) - far(v, w)) < 0.3, 'the body midway');
    assert.ok(a.alt[[...a.id].indexOf(id)] > 0.5, 'at the height of their hands');
    // and the game can be saved here
    const back = Sim.load(sim.save()).u.planets[0].people.bodies!.find((q) => q.id === id)!;
    assert.equal(back.by2, b.by2);
    two = true;
  }
  assert.ok(two, 'two carried them');
  for (let k = 0; k < 2880 && !ps.graves?.some((g) => g.id === id); k++) sim.step(1);
  assert.ok(ps.graves?.some((g) => g.id === id), 'and they were buried');
});

test('peoples with boats find the shores along their coast', () => {
  const sim = new Sim({ seed: 3, scenario: 'babel' }), x = ctx(sim), ps = x.ps, S = ps.settlements;
  // (the way round a headland was given up half way: four of these six pairs had none)
  let ways = 0; for (let i = 0; i < S.length; i++) for (let j = i + 1; j < S.length; j++) { const r = routeBetween(x, S[i], S[j]); if (r.sea || r.land) ways++; }
  assert.equal(ways, 6, 'a way between each pair');
  const boat = x.c.itemsByTag.get('boat')!.find((i) => x.c.items.list[i].id === 'boat')!;
  // a boat on the shore: somebody goes to look, in it
  const a = S[1]; storeAdd(x, a, boat, 2); ps.missions = []; a.contacts = [];
  const t0 = sim.u.tick; let m;
  for (let d = 0; d < 40 && !m; d++) { (sim.u as { tick: number }).tick = t0 + d * 1440; contactsDaily(ctx(sim)); m = ps.missions.find((q) => q.from === a.id); }
  assert.ok(m?.sea, 'an explorers\' boat sets out');
  assert.ok(m!.members.length <= 2);
  // and a mission there arrives, and they know each other
  const s2 = new Sim({ seed: 3, scenario: 'babel' }), y = ctx(s2), [, f, t] = y.ps.settlements; storeAdd(y, f, boat, 2);
  assert.ok(newMission(y, 'gift', f, t, volunteers(y, f, 2, false)));
  for (let h = 0; h < 24 * 8 && !f.contacts.includes(t.id); h++) s2.step(60);
  assert.ok(f.contacts.includes(t.id), 'they met within eight days');
});

test('a world that is replaced takes its waiting uploads with it: nothing is sent to a deleted buffer', () => {
  uploadSchedReset();
  const sent: object[] = []; let bound: object | null = null, target: object | null = null;
  const gl = {
    ARRAY_BUFFER: 1, ELEMENT_ARRAY_BUFFER: 2, COPY_WRITE_BUFFER: 3, NO_ERROR: 0, ARRAY_BUFFER_BINDING: 4, ELEMENT_ARRAY_BUFFER_BINDING: 5,
    getParameter: () => bound, getError: () => 0, bufferData: () => {}, deleteBuffer: () => {},
    bindBuffer: (_t: number, b: object | null) => { target = b; }, bufferSubData: () => { if (target) sent.push(target); },
  };
  const r = { getContext: () => gl, initTexture: () => {} } as never;
  setUploadGL(gl as never); flushUploads(r); uploadFrameBegin();
  const a = new BufferAttribute(new Float32Array(16), 4), old = { id: 'old' }, now = { id: 'new' };
  earlyAttr(a);
  const up = (b: object): void => { bound = b; (a as unknown as { onUploadCallback: () => void }).onUploadCallback(); };
  up(old);
  a.addUpdateRange(0, 4); a.needsUpdate = true;
  gl.deleteBuffer.call(gl, ...([old] as unknown as [])); // the load throws the old world's geometry away
  const v = a.version;
  flushUploads(r); uploadFrameBegin();
  assert.deepEqual(sent, [], 'the deleted buffer is left alone');
  assert.ok(a.version > v, 'and whoever draws it again gets it whole');
  // drawn again: a new buffer, and changes go there
  up(now); sent.length = 0;
  a.addUpdateRange(0, 4); a.needsUpdate = true; flushUploads(r);
  assert.deepEqual(sent, [now]);
  uploadSchedReset(); setUploadGL(null);
});
