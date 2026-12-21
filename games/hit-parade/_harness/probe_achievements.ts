// HIT PARADE - achievements probe (node only):   node _harness/probe_achievements.ts     (run_probes picks it up)
//   A1 lists      achievements.json == runtime/src/app/ach_defs.ts == the slugs ach_rules.ts can unlock; seeder fields valid
//   A2 drivers    EVERY slug is driven to unlock through the real AchTracker + the real ui/ffg_achievements.js bridge
//                 (stubbed window / localStorage): posts {type:'forgeflow:achievement'} once, idempotent, a negative case stays quiet
//   A3 guest      signed out: stored on the device, nothing re-posted, then re-sent when forgeflow:identity says signed in
//   A4 wiring     game.ts feeds the tracker (static call-site check) and the published save key is untouched
//   A5 real sim   a real CPU-vs-CPU bout and a real BRAWL BREAK feed the tracker with sim events (payload meanings the rules rely on)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
let pass = 0, fail = 0;
const ok = (c: unknown, m: string): void => { if (c) pass++; else { fail++; console.log('FAIL ' + m); } };
const say = (m: string): void => { console.log(m); };

// ---- browser stubs (set BEFORE the bridge module is loaded)
const posted: Array<Record<string, unknown>> = [];
const listeners: Array<(ev: { data: unknown }) => void> = [];
const mem = new Map<string, string>();
const el = (): Record<string, unknown> => {
  const kids = [{}, {}, {}];
  return { style: {}, children: kids, setAttribute() {}, appendChild() {}, remove() {}, set innerHTML(_v: string) {}, isConnected: true };
};
const g = globalThis as unknown as Record<string, unknown>;
const win: Record<string, unknown> = {
  addEventListener: (_t: string, fn: (ev: { data: unknown }) => void) => { listeners.push(fn); },
  removeEventListener() {},
  postMessage() {},
  parent: { postMessage: (m: Record<string, unknown>) => { posted.push(m); } },
};
g.window = win;
g.localStorage = { getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => { mem.set(k, v); } };
g.document = { createElement: el, getElementById: () => null, body: { appendChild() {} } };
g.requestAnimationFrame = (f: () => void) => { f(); return 0; };
const realSetTimeout = globalThis.setTimeout;
g.setTimeout = ((f: () => void, _ms?: number) => realSetTimeout(() => {}, 0)) as unknown;   // toast timers do nothing

const { createAchievements } = await import(pathToFileURL(path.join(ROOT, 'runtime/src/ui/ffg_achievements.js')).href);
const { ACH_DEFS, ACH_ROWS } = await import('../runtime/src/app/ach_defs.ts');
const R = await import('../runtime/src/app/ach_rules.ts');
const { EV, EV3D } = await import('../runtime/src/core/sim/events.ts');

// ---------------------------------------------------------------- A1 lists
const json = JSON.parse(fs.readFileSync(path.join(ROOT, 'achievements.json'), 'utf8')) as Array<Record<string, unknown>>;
ok(JSON.stringify(json.map(({ slug, name, description, tier }) => ({ slug, name, description, tier }))) === JSON.stringify(ACH_DEFS), 'A1 achievements.json equals the in-game ACH_DEFS');
const slugs = json.map((a) => a.slug as string);
ok(new Set(slugs).size === slugs.length, 'A1 slugs unique');
ok(JSON.stringify([...R.ALL].sort()) === JSON.stringify([...slugs].sort()), 'A1 ach_rules ALL == published slugs');
const PTS: Record<string, number> = { bronze: 5, silver: 15, gold: 30, diamond: 60 };
const tiers: Record<string, number> = { bronze: 0, silver: 0, gold: 0, diamond: 0 };
let secrets = 0;
for (const a of json) {
  ok(Object.keys(a).sort().join() === 'description,name,points,secret,slug,tier', 'A1 fields ' + a.slug);
  ok(/^[a-z][a-z0-9_]*$/.test(a.slug as string) && (a.slug as string).length <= 64, 'A1 slug format ' + a.slug);
  ok(PTS[a.tier as string] === a.points, 'A1 points match tier ' + a.slug);
  ok(typeof a.name === 'string' && (a.name as string).length > 0 && (a.name as string).length <= 40 && typeof a.description === 'string' && (a.description as string).length <= 240 && /\.$/.test(a.description as string), 'A1 text ' + a.slug);
  ok(!/\b(bot|bots|ai|cpu|computer|computers)\b/i.test(`${a.name} ${a.description}`), 'A1 no bot / AI / CPU wording ' + a.slug);
  tiers[a.tier as string]++;
  if (a.secret === true) secrets++;
}
ok(json.length >= 16 && json.length <= 26, 'A1 count 16..26 (' + json.length + ')');
ok(tiers.diamond >= 1 && tiers.diamond <= 3 && secrets >= 2 && secrets <= 3, 'A1 diamonds 1-3, secrets 2-3');
ok(ACH_ROWS.filter((r) => r.secret).length === secrets && json.filter((a) => a.secret === true).every((a) => ACH_ROWS.find((r) => r.slug === a.slug)?.secret === true), 'A1 secret flags agree');
say(`tiers ${JSON.stringify(tiers)} secrets ${secrets} total ${json.length}`);

// the roster the rules count == the playable fighters in data/fighters (everyone except the two unlockables)
const ids = fs.readdirSync(path.join(ROOT, 'data/fighters')).filter((f) => f.endsWith('.json')).map((f) => f.replace(/\.json$/, '')).filter((i) => i !== 'freak' && i !== 'ricky').sort();
ok(JSON.stringify([...R.ROSTER].sort()) === JSON.stringify(ids), 'A1 ROSTER == the 10 playable fighters in data/fighters');

// ---------------------------------------------------------------- A2 drivers
function fresh(game = 'hit-parade'): { ach: ReturnType<typeof createAchievements>; t: InstanceType<typeof R.AchTracker>; got: () => string[] } {
  mem.clear(); posted.length = 0; listeners.length = 0;
  const ach = createAchievements({ game, defs: ACH_DEFS });
  const t = new R.AchTracker(ach);
  return { ach, t, got: () => posted.filter((p) => p.type === 'forgeflow:achievement').map((p) => p.achievementSlug as string) };
}
const C = (o: Partial<import('../runtime/src/app/ach_rules.ts').BoutCtx> = {}) => ({ mode: 'versus', local: 0 as 0 | 1, online: false, opponentIsComputer: true, fighter: 'johnny', ...o });
const ev = (type: number, a: number, b: number) => ({ type, a, b });
const won = (rounds: Array<{ winner: 0 | 1 | -1; how: 'ko' | 'time' | 'perfect' | 'double' | 'draw' }>, extra: Record<string, unknown> = {}) => ({ winner: 0 as 0 | 1, reason: null, rounds, ...extra });
const KO = { winner: 0 as const, how: 'ko' as const }, PERF = { winner: 0 as const, how: 'perfect' as const }, TIME = { winner: 0 as const, how: 'time' as const };

type Case = { slug: string; fire: (t: InstanceType<typeof R.AchTracker>) => void; quiet: (t: InstanceType<typeof R.AchTracker>) => void };
const cases: Case[] = [
  { slug: 'first_hit', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.HIT, 0, 1)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.HIT, 1, 0)); } },
  { slug: 'first_block', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.BLOCK, 1, 0)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.BLOCK, 0, 1)); } },
  { slug: 'first_throw', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.THROW, 0, 1)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.THROW, 1, 0)); } },
  { slug: 'first_splat', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.WALL_SPLAT, 1, 0)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.WALL_SPLAT, 0, 0)); } },
  { slug: 'first_super', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.SUPER_FREEZE, 0, 0)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.SUPER_FREEZE, 1, 0)); } },
  { slug: 'perfect_parry', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV.PERFECT_PARRY, 1, 0)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV.PERFECT_PARRY, 0, 1)); t.onEvent(ev(EV.PARRY, 1, 0)); } },
  { slug: 'back_hit', fire: (t) => { t.startBout(C()); t.onEvent(ev(EV3D.BACK_HIT, 0, 1)); }, quiet: (t) => { t.startBout(C()); t.onEvent(ev(EV3D.BACK_HIT, 1, 0)); } },
  { slug: 'training_10', fire: (t) => { t.startBout(C({ mode: 'training' })); for (let i = 0; i < 10; i++) t.onEvent(ev(EV.HIT, 0, 1)); }, quiet: (t) => { t.startBout(C({ mode: 'training' })); for (let i = 0; i < 9; i++) t.onEvent(ev(EV.HIT, 0, 1)); t.startBout(C()); for (let i = 0; i < 5; i++) t.onEvent(ev(EV.HIT, 0, 1)); } },
  { slug: 'goons_8', fire: (t) => { t.startBout(C({ mode: 'brawl' })); for (let i = 0; i < 8; i++) t.onEvent(ev(EV.GOON_DOWN, 8 + i, 0)); }, quiet: (t) => { t.startBout(C({ mode: 'brawl' })); for (let i = 0; i < 7; i++) t.onEvent(ev(EV.GOON_DOWN, 8, 0)); t.startBout(C({ mode: 'brawl' })); for (let i = 0; i < 7; i++) t.onEvent(ev(EV.GOON_DOWN, 8, 0)); } },
  { slug: 'heckler_5', fire: (t) => { t.startBout(C({ mode: 'heckler' })); for (let i = 0; i < 4; i++) t.onEvent(ev(EV.PARRY, 2, 0)); t.onEvent(ev(EV.PERFECT_PARRY, 2, 0)); }, quiet: (t) => { t.startBout(C({ mode: 'heckler' })); for (let i = 0; i < 4; i++) t.onEvent(ev(EV.PARRY, 2, 0)); t.onEvent(ev(EV.PARRY, 8, 0)); t.onEvent(ev(EV.BLOCK, 2, 0)); } },
  { slug: 'combo_5', fire: (t) => { t.startBout(C()); t.onCombo(5); }, quiet: (t) => { t.startBout(C()); t.onCombo(4); } },
  { slug: 'combo_8', fire: (t) => { t.startBout(C()); t.onCombo(8); }, quiet: (t) => { t.startBout(C()); t.onCombo(7); } },
  { slug: 'perfect_round', fire: (t) => { t.startBout(C()); t.onRound(PERF); }, quiet: (t) => { t.startBout(C()); t.onRound(KO); t.onRound({ winner: 1, how: 'perfect' }); t.startBout(C({ opponentIsComputer: false })); t.onRound(PERF); t.startBout(C({ mode: 'training' })); t.onRound(PERF); } },
  { slug: 'time_out', fire: (t) => { t.startBout(C({ mode: 'arcade' })); t.onRound(TIME); }, quiet: (t) => { t.startBout(C({ mode: 'arcade' })); t.onRound({ winner: 1, how: 'time' }); t.onRound(KO); } },
  { slug: 'first_win', fire: (t) => { t.startBout(C()); t.onFinish(won([KO, KO])); }, quiet: (t) => { t.startBout(C()); t.onFinish({ ...won([KO]), winner: 1 }); t.onFinish({ ...won([KO]), reason: 'forfeit' }); t.startBout(C({ opponentIsComputer: false })); t.onFinish(won([KO])); t.startBout(C({ mode: 'training' })); t.onFinish(won([KO])); t.startBout(C({ mode: 'brawl' })); t.onFinish(won([KO])); } },
  { slug: 'online_win', fire: (t) => { t.startBout(C({ mode: 'online', online: true, opponentIsComputer: false, local: 1 })); t.onFinish({ winner: 1, reason: null, rounds: [{ winner: 1, how: 'ko' }] }); }, quiet: (t) => { t.startBout(C({ mode: 'online', online: true, opponentIsComputer: false, local: 1 })); t.onFinish(won([KO])); t.onFinish({ winner: 1, reason: 'disconnect', rounds: [] }); } },
  { slug: 'showboat', fire: (t) => { t.startBout(C()); for (let i = 0; i < 5; i++) t.onEvent(ev(EV.TAUNT, 0, 0)); t.onFinish(won([KO, KO])); }, quiet: (t) => { t.startBout(C()); for (let i = 0; i < 4; i++) t.onEvent(ev(EV.TAUNT, 0, 0)); for (let i = 0; i < 9; i++) t.onEvent(ev(EV.TAUNT, 1, 0)); t.onFinish(won([KO, KO])); } },
  { slug: 'host_suit', fire: (t) => { t.startBout(C({ fighter: 'ricky' })); t.onFinish(won([KO])); }, quiet: (t) => { t.startBout(C({ fighter: 'ricky' })); t.onFinish({ ...won([KO]), winner: 1 }); t.startBout(C({ fighter: 'freak' })); t.onFinish(won([KO])); } },
  { slug: 'beat_freak', fire: (t) => { t.startBout(C({ mode: 'arcade' })); t.onFinish(won([KO, KO], { seasonKind: 'miniboss' })); }, quiet: (t) => { t.startBout(C({ mode: 'arcade' })); t.onFinish(won([KO, KO], { seasonKind: 'boss' })); t.onFinish(won([KO], { seasonKind: 'rival' })); t.startBout(C()); t.onFinish(won([KO], { seasonKind: 'miniboss' })); } },
  { slug: 'perfect_bout', fire: (t) => { t.startBout(C({ mode: 'arcade' })); t.onFinish(won([PERF, PERF])); }, quiet: (t) => { t.startBout(C({ mode: 'arcade' })); t.onFinish(won([PERF, KO])); t.onFinish(won([PERF, TIME])); t.startBout(C()); t.onFinish(won([PERF, PERF])); } },
  { slug: 'wins_50', fire: (t) => { t.startBout(C()); for (let i = 0; i < 50; i++) t.onFinish(won([KO])); }, quiet: (t) => { t.startBout(C()); for (let i = 0; i < 49; i++) t.onFinish(won([KO])); } },
  { slug: 'full_roster', fire: (t) => { for (const f of R.ROSTER) { t.startBout(C({ fighter: f })); t.onFinish(won([KO])); } }, quiet: (t) => { for (const f of R.ROSTER.slice(1)) { t.startBout(C({ fighter: f })); t.onFinish(won([KO])); } t.startBout(C({ fighter: 'johnny' })); t.onFinish({ ...won([KO]), winner: 1 }); t.startBout(C({ fighter: 'freak' })); t.onFinish(won([KO])); } },
  { slug: 'pilot_clear', fire: (t) => t.onSeasonClear({ fighter: 'johnny', length: 'pilot', difficulty: 0 }), quiet: (t) => { t.onSeasonClear({ fighter: 'johnny', length: 'season', difficulty: 0 }); } },
  { slug: 'season_clear', fire: (t) => t.onSeasonClear({ fighter: 'johnny', length: 'season', difficulty: -2 }), quiet: (t) => t.onSeasonClear({ fighter: 'johnny', length: 'pilot', difficulty: 2 }) },
  { slug: 'hard_season', fire: (t) => t.onSeasonClear({ fighter: 'johnny', length: 'season', difficulty: 2 }), quiet: (t) => { t.onSeasonClear({ fighter: 'johnny', length: 'season', difficulty: 0 }); t.onSeasonClear({ fighter: 'johnny', length: 'pilot', difficulty: 2 }); } },
  { slug: 'all_seasons', fire: (t) => { for (const f of R.ROSTER) t.onSeasonClear({ fighter: f, length: 'season', difficulty: 0 }); }, quiet: (t) => { for (const f of R.ROSTER.slice(1)) t.onSeasonClear({ fighter: f, length: 'season', difficulty: 0 }); t.onSeasonClear({ fighter: 'johnny', length: 'pilot', difficulty: 0 }); t.onSeasonClear({ fighter: 'ricky', length: 'season', difficulty: 0 }); } },
];
ok(JSON.stringify(cases.map((c) => c.slug).sort()) === JSON.stringify([...slugs].sort()), 'A2 a driver exists for every published slug (' + cases.length + ')');
for (const c of cases) {
  let f = fresh(); c.fire(f.t);
  ok(f.ach.has(c.slug) && f.got().includes(c.slug), 'A2 fires + posts to the portal: ' + c.slug);
  ok(f.got().filter((s) => s === c.slug).length === 1, 'A2 posted exactly once: ' + c.slug);
  c.fire(f.t);                                                  // again: idempotent, no second post
  ok(f.got().filter((s) => s === c.slug).length === 1, 'A2 idempotent (no second post): ' + c.slug);
  f = fresh(); c.quiet(f.t);
  ok(!f.ach.has(c.slug), 'A2 stays quiet on the wrong play: ' + c.slug);
}

// ---------------------------------------------------------------- A3 guest -> signed in
{
  const f = fresh();
  ok(f.ach.signedIn === false, 'A3 starts signed out');
  cases[0].fire(f.t);
  ok(f.ach.has('first_hit'), 'A3 a guest still earns it on this device');
  const stored = JSON.parse(mem.get('ffg_ach_hit-parade') ?? '{}');
  ok(!!stored.earned?.first_hit, 'A3 stored under its own key ffg_ach_hit-parade (the published hitparade.save.v1 is not touched)');
  ok([...mem.keys()].every((k) => k !== 'hitparade.save.v1'), 'A3 nothing written to hitparade.save.v1');
  posted.length = 0;
  for (const l of listeners) l({ data: { type: 'forgeflow:identity', signedIn: true } });
  ok(posted.some((p) => p.type === 'forgeflow:achievement' && p.achievementSlug === 'first_hit'), 'A3 re-sent when the portal reports a signed-in player');
  // a second page load keeps the earned set
  const again = createAchievements({ game: 'hit-parade', defs: ACH_DEFS });
  ok(again.has('first_hit'), 'A3 progress survives a reload');
}

// ---------------------------------------------------------------- A4 wiring (static)
{
  const gsrc = fs.readFileSync(path.join(ROOT, 'runtime/src/game.ts'), 'utf8');
  const rsrc = fs.readFileSync(path.join(ROOT, 'runtime/src/app/ach_rules.ts'), 'utf8');
  for (const call of ['a.startBout(', 'a.onCombo(', 'a.onEvent(', 'a.onRound(', 'a.onFinish(', 'a.onSeasonClear(', 'a.endBout(']) ok(gsrc.includes(call), 'A4 game.ts calls ' + call);
  ok(/createAchievements\(\{ game: 'hit-parade'/.test(gsrc), 'A4 game.ts creates the bridge for game hit-parade');
  const unlocked = new Set([...rsrc.matchAll(/(?:u|unlock)\('([a-z0-9_]+)'\)/g)].map((m) => m[1]));
  ok(JSON.stringify([...unlocked].sort()) === JSON.stringify([...slugs].sort()), 'A4 slugs unlocked in code == achievements.json slugs (' + unlocked.size + ')');
  const save = fs.readFileSync(path.join(ROOT, 'runtime/src/ui/save.ts'), 'utf8');
  ok(save.includes("SAVE_KEY = 'hitparade.save.v1'"), 'A4 published save key unchanged');
  const kc = path.join(ROOT, '..', 'keep-crusher', 'runtime', 'ui', 'ffg_achievements.js');
  if (fs.existsSync(kc)) ok(fs.readFileSync(kc).equals(fs.readFileSync(path.join(ROOT, 'runtime/src/ui/ffg_achievements.js'))), 'A4 ffg_achievements.js is byte-identical to the shared copy');
}

// ---------------------------------------------------------------- A5 real sim
{
  g.setTimeout = realSetTimeout;
  const { loadGameData } = await import('../runtime/src/core/data.ts');
  const { createMatch, step, readFighter } = await import('../runtime/src/core/sim/match.ts');
  const { eventsSince } = await import('../runtime/src/core/sim/events.ts');
  const { createCpu } = await import('../runtime/src/core/ai/cpu.ts');
  const { playableStage } = await import('../runtime/src/ui/data.ts');
  const data = loadGameData();
  const stage = playableStage(data as never, 'rust_theater');
  const seen: Record<string, number> = {};
  const { readMatch } = await import('../runtime/src/core/sim/match.ts');
  const { F, fighterBase } = await import('../runtime/src/core/sim/layout.ts');
  // the scripted bonus-round player probe_season uses (walk to the locked goon, L then M; hold PARRY when a thrown object is near)
  const bonusPlayer = (m: never, fr: number): number => {
    const snap = readMatch(m);
    const me = readFighter(m, 0);
    const mz = (me as { z?: number }).z ?? 0;
    if (snap.brawl?.mode === 'heckler') return (snap.proj ?? []).some((p) => p.kind === 2 && Math.hypot(p.x - me.x, (p.z ?? 0) - mz) < 1.3) ? 1024 : 0;
    const goons = (snap.brawl?.goons ?? []).filter((x) => !x.down);
    if (!goons.length) return 0;
    const planar = (x: { x: number; z?: number }): number => Math.hypot(x.x - me.x, (x.z ?? 0) - mz);
    const tgt = snap.brawl?.target ?? -1;
    let best = goons.find((x) => x.slot === tgt) ?? null;
    if (!best) for (const x of goons) if (!best || planar(x) < planar(best)) best = x;
    if (!best) return 0;
    const forward = (m as { s: Int32Array }).s[fighterBase(0) + F.facing] >= 0 ? 8 : 4;
    if (planar(best) > 0.9) return forward;
    return fr % 6 === 0 ? 16 : fr % 6 === 3 ? 32 : 0;
  };
  const runSim = (mode: 'versus' | 'brawl' | 'heckler', seed: number, frames: number, fighter = 'johnny', opp = 'bruno'): string[] => {
    const f = fresh();
    f.t.startBout(C({ mode }));
    const cfg = { mode, stage, seed, p: [{ fighter, color: 0, scheme: 0 as const, cpu: -1 }, { fighter: mode === 'versus' ? opp : fighter, color: 1, scheme: 0 as const, cpu: mode === 'versus' ? 3 : 0 }] } as never;
    const m = createMatch(cfg, data);
    const a = createCpu(6, fighter, seed), b = createCpu(4, opp, seed + 1);
    let last = m.events.count, lastFrame = 0;
    for (let i = 0; i < frames; i++) {
      step(m, mode === 'versus' ? a.input(m, 0) : bonusPlayer(m as never, i), mode === 'versus' ? b.input(m, 1) : 0);
      if (m.events.count !== last) {
        const tmp: Array<{ frame: number; type: number; a: number; b: number; c: number; d: number }> = [];
        eventsSince(m.events, lastFrame, tmp);
        const fresh2 = tmp.slice(Math.max(0, tmp.length - (m.events.count - last)));
        for (const e of fresh2) { f.t.onEvent(e); seen[`${mode}:${e.type}`] = (seen[`${mode}:${e.type}`] ?? 0) + 1; }
        last = m.events.count; lastFrame = m.frame();
      }
      f.t.onCombo(readFighter(m, 0).combo);
    }
    return f.got();
  };
  const got1 = runSim('versus', 11, 6000);
  const got2 = runSim('brawl', 5, 3000);
  const got3 = runSim('heckler', 5, 2700);
  say('real sim versus fired: ' + (got1.join(',') || '(none)'));
  say('real sim brawl fired: ' + (got2.join(',') || '(none)') + ' | goons down ' + (seen[`brawl:${EV.GOON_DOWN}`] ?? 0));
  say('real sim heckler fired: ' + (got3.join(',') || '(none)') + ' | parries a=2: ' + (seen[`heckler:${EV.PARRY}`] ?? 0) + ' perfect: ' + (seen[`heckler:${EV.PERFECT_PARRY}`] ?? 0));
  ok(got1.includes('first_hit'), 'A5 a real sim bout fires first_hit from the sim HIT event (attacker = a)');
  ok((seen[`brawl:${EV.GOON_DOWN}`] ?? 0) > 0, 'A5 a real BRAWL BREAK emits GOON_DOWN events the tracker counts');
  ok(got2.includes('goons_8'), 'A5 a scripted player reaches goons_8 in one real 45 s BRAWL BREAK');
  ok(got3.includes('heckler_5'), 'A5 a scripted player reaches heckler_5 in one real HECKLER TOSS');
}

say(fail ? `${fail} FAILED, ${pass} passed` : `ACHIEVEMENTS ALL PASSED (${pass} checks, ${json.length} achievements)`);
process.exit(fail ? 1 : 0);
