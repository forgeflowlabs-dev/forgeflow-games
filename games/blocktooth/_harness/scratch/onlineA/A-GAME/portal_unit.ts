// A-GAME scratch: Node unit check of src/net/portal.ts against a fake parent frame.
//   node _harness/scratch/onlineA/A-GAME/portal_unit.ts
import type { Profile } from '../../../../src/core/types.ts';

type Msg = Record<string, unknown>;
const sent: Msg[] = [];
const listeners: ((ev: { source: unknown; data: unknown }) => void)[] = [];
const parent = { postMessage(m: Msg) { sent.push(JSON.parse(JSON.stringify(m))); } };
const timers: { id: number; at: number; fn: () => void }[] = [];
let now = 0, tid = 0;
const fakeWin = {
  parent,
  addEventListener(t: string, fn: (ev: { source: unknown; data: unknown }) => void) { if (t === 'message') listeners.push(fn); },
  setTimeout(fn: () => void, ms: number) { const id = ++tid; timers.push({ id, at: now + ms, fn }); return id; },
  clearTimeout(id: number) { const i = timers.findIndex((t) => t.id === id); if (i >= 0) timers.splice(i, 1); },
};
(globalThis as unknown as { window: unknown }).window = fakeWin;
function advance(ms: number) {
  const end = now + ms;
  for (;;) {
    timers.sort((a, b) => a.at - b.at);
    const t = timers[0];
    if (!t || t.at > end) break;
    timers.shift(); now = t.at; t.fn();
  }
  now = end;
}
function fromParent(data: Msg, source: unknown = parent) { for (const l of listeners) l({ source, data }); }
const flush = () => new Promise((r) => setTimeout(r, 0));

const { PortalClient, mergeProfiles, mergeBests, newRunNonce, buildVersionFromUrl } = await import('../../../../src/net/portal.ts');
const { emptyProfile } = await import('../../../../src/meta/profile.ts');

let fails = 0;
const ok = (cond: boolean, what: string) => { console.log((cond ? 'PASS ' : 'FAIL ') + what); if (!cond) fails++; };
const types = () => sent.map((m) => m.type);

let profile: Profile = emptyProfile();
profile.done['g_first_broadcast'] = 1000;
profile.done['g_zoning_change'] = 2000;
let bests: Record<string, number> = { 'molo.grideast.tonnage': 500, 'molo.grideast.clearS': 1300 };
let adopted = 0;
const pc = new PortalClient({
  cloudProfile: true,
  getProfile: () => profile,
  getBests: () => bests,
  adopt: (p, b) => { profile = p; bests = b; adopted++; },
});

const payload = (phase: 'run' | 'endless') => ({
  run_nonce: 'bt-test-nonce1', mode: 'solo' as const, titan: 'molo' as const, biome: 'grideast' as const, result: 'clear' as const,
  duration_s: 1190, clear_s: 1189.4, level: 36, peak_rank: 4, kills: 2400, crushed: 300, tonnage: 98000, blocks: 410, bosses: 1,
  gate_kills: 3, endless_s: 0, endless_score: 0, rematches: 0, titans_eaten: 0, vs_match_id: null, build_version: null, phase,
});

// 1. boot: whoami only
pc.start();
ok(pc.state === 'waiting' && types().join() === 'forgeflow:whoami', 'boot sends exactly one whoami, state waiting');
// a run finishing before the answer is queued (nothing sent)
const queued = pc.submitRun(payload('run'));
pc.achievement('g_paperwork');
ok(types().length === 1, 'nothing but whoami before identity (run queued, achievement dropped)');
// spoofed identity from a non-parent source is ignored
fromParent({ type: 'forgeflow:identity', signedIn: true, id: 'evil' }, { other: 1 });
ok(pc.state === 'waiting', 'identity from a non-parent source ignored');

// 2. guest answer -> queued run dropped, nothing sent
fromParent({ type: 'forgeflow:identity', _reqId: 'btwho1', signedIn: false, id: null });
await flush();
ok(pc.state === 'guest', 'guest identity -> state guest');
ok((await queued) === null && types().length === 1, 'guest: queued run dropped, 0 posts');
pc.achievement('g_paperwork'); pc.saveCloud();
ok(types().length === 1, 'guest: achievement/save are no-ops');

// 3. sign-in push -> catch-up achievements (sorted done ids) + load
fromParent({ type: 'forgeflow:identity', signedIn: true, id: 'user-1', username: 'tester', avatar_url: null, level: 3 });
ok(pc.state === 'signedIn' && pc.identity.username === 'tester', 'signed-in push adopted');
const ach = sent.filter((m) => m.type === 'forgeflow:achievement').map((m) => m.achievementSlug);
ok(JSON.stringify(ach) === JSON.stringify(['g_first_broadcast', 'g_zoning_change']), 'catch-up posts every done goal once: ' + ach.join(','));
const load = sent.find((m) => m.type === 'forgeflow:load');
ok(!!load && load.slot === 1, 'cloud load requested on slot 1');
pc.saveCloud();
ok(!types().includes('forgeflow:save'), 'WRITE LOCK: no save before save_loaded');
pc.achievement('g_first_broadcast');
ok(sent.filter((m) => m.type === 'forgeflow:achievement').length === 2, 'an achievement is posted at most once per account');
pc.achievement('not_a_goal');
ok(sent.filter((m) => m.type === 'forgeflow:achievement').length === 2, 'unknown goal ids are not posted');

// 4. save_loaded with a cloud blob -> merge + adopt + push the union
const cloud = emptyProfile();
cloud.done['g_first_broadcast'] = 500; cloud.done['g_one_take'] = 3000;
cloud.life.runs = 9; cloud.life.clearedBy.molo = ['lockwater'];
fromParent({ type: 'forgeflow:save_loaded', _reqId: 'wrong', data: { blocktooth: { v: 1, profile: cloud, best: {} } } });
ok(adopted === 0, 'save_loaded with a foreign _reqId ignored');
fromParent({ type: 'forgeflow:save_loaded', _reqId: load!._reqId, data: { blocktooth: { v: 1, profile: cloud, best: { 'molo.grideast.tonnage': 900, 'molo.grideast.clearS': 1250 } } } });
ok(adopted === 1, 'merged profile adopted');
ok(profile.done['g_first_broadcast'] === 500 && profile.done['g_one_take'] === 3000 && profile.done['g_zoning_change'] === 2000, 'done = union, earliest stamp');
ok(profile.life.runs === 9 && profile.life.clearedBy.molo.join() === 'lockwater', 'life counters max, clearedBy union');
ok(bests['molo.grideast.tonnage'] === 900 && bests['molo.grideast.clearS'] === 1250, 'bests: higher tonnage, lower clearS');
const save = sent.filter((m) => m.type === 'forgeflow:save');
ok(save.length === 1 && (save[0].data as Msg).blocktooth !== undefined && save[0].slot === 1, 'one save of the union after the load answered');

// 5. run result -> run_result + game_over; ack -> rank
const p1 = pc.submitRun(payload('run'));
const rr = sent.filter((m) => m.type === 'forgeflow:run_result');
ok(rr.length === 1 && (rr[0].payload as Msg).run_nonce === 'bt-test-nonce1', 'exactly one run_result with the payload');
ok(sent.filter((m) => m.type === 'forgeflow:game_over').at(-1)!.score === 98000, 'game_over score = tonnage');
fromParent({ type: 'forgeflow:run_result_ack', _reqId: rr[0]._reqId, data: { new_bests: ['tonnage'], board_rank: { clear: 7, tonnage: 2 } } });
const f1 = await p1;
ok(!!f1 && f1.kind === 'ack' && f1.rank === 7 && !f1.already && f1.error === null, 'ack -> clear board rank 7: ' + JSON.stringify(f1));
// no ack -> noack after the wait
const p2 = pc.submitRun(payload('endless'));
advance(16000);
const f2 = await p2;
ok(!!f2 && f2.kind === 'noack', 'missing ack -> noack after 15 s');

// 6. sign-out -> lock closes, nothing more is sent
const before = sent.length;
fromParent({ type: 'forgeflow:identity', signedIn: false });
pc.saveCloud(); pc.achievement('g_paperwork');
ok(pc.state === 'guest' && sent.length === before, 'sign-out: saves/achievements stop');

// 7. silent parent: 3 whoami then silent, run dropped
sent.length = 0; listeners.length = 0;
const pc2 = new PortalClient({ cloudProfile: true, getProfile: () => profile, getBests: () => bests, adopt: () => {} });
pc2.start();
const q2 = pc2.submitRun(payload('run'));
advance(13000);
ok(pc2.state === 'silent' && types().join() === 'forgeflow:whoami,forgeflow:whoami,forgeflow:whoami', 'no answer: 3 whoami then silent');
ok((await q2) === null && types().length === 3, 'silent: queued run dropped, nothing else posted');

// 8. empty account (data null) is an answer: save allowed
sent.length = 0; listeners.length = 0;
const pc3 = new PortalClient({ cloudProfile: true, getProfile: () => profile, getBests: () => bests, adopt: () => {} });
pc3.start();
fromParent({ type: 'forgeflow:identity', signedIn: true, id: 'user-2' });
const l3 = sent.find((m) => m.type === 'forgeflow:load')!;
fromParent({ type: 'forgeflow:save_loaded', _reqId: l3._reqId, data: null });
ok(sent.filter((m) => m.type === 'forgeflow:save').length === 1, 'empty account: union pushed once');

// 9. cloudProfile:false never loads/saves
sent.length = 0; listeners.length = 0;
const pc4 = new PortalClient({ cloudProfile: false, getProfile: () => profile, getBests: () => bests, adopt: () => {} });
pc4.start();
fromParent({ type: 'forgeflow:identity', signedIn: true, id: 'user-3' });
pc4.saveCloud();
ok(!types().includes('forgeflow:load') && !types().includes('forgeflow:save'), 'cloudProfile:false: no load/save');

// helpers
ok(/^bt-[0-9a-z]+-[0-9a-z]{6,12}$/.test(newRunNonce()) && newRunNonce().length >= 8 && newRunNonce().length <= 64, 'nonce shape 8..64: ' + newRunNonce());
ok(buildVersionFromUrl('?v=20261001T161109Z-abc123') === '20261001T161109Z' && buildVersionFromUrl('') === null, 'build_version from ?v=');
const lp = emptyProfile(); lp.best['g_early_closing'] = 900;
const cp = emptyProfile(); cp.best['g_early_closing'] = 800;
const m = mergeProfiles(lp, cp);
const anyLower = Object.keys(m.best).length ? m.best['g_early_closing'] : -1;
console.log('  (info) lowerIsBetter merge sample g_early_closing ->', anyLower);
ok(mergeBests({ 'a.b.clearS': 10 }, { 'a.b.clearS': 12, 'a.b.kills': 3 })['a.b.clearS'] === 10, 'mergeBests clearS lower wins');

console.log(fails ? `\n${fails} FAILED` : '\nALL PASS');
process.exit(fails ? 1 : 0);
