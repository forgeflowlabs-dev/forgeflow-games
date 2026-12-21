// DYEFIELD — online TEAM PICKS probe (owner 2026-12-21: "if i create a room and a friend joins ... players should be able to
// select their teams. if i play with a friend now we both are ORANGE but when the game starts they are switched to blue").
//
//   node _harness/probe_teams.ts                                  # the pure roster checks (no network, < 1 s)
//   node _harness/probe_teams.ts --relay ws://127.0.0.1:8790      # + END TO END through net/api.ts over a local relay
//                                                                  #   (`npm run dev` in workers/dyefield-net: DEV=1, localhost origins)
//
// Pure (net/roster.ts):
//   P1  code room ('picks'): two humans who both pick SUNCREW play on SUNCREW together; GULF CREW is four bots
//   P2  split picks; P3 both AUTO → one a side (owner SUNCREW); P4 a full crew refuses the 5th pick (canPickSide), AUTO goes
//       to the other crew; P5 five crossed picks for SUNCREW → the four lowest slots, the fifth plays GULF CREW
//   P6  DUEL: one a side, a second SUNCREW pick refused / overflowed
//   P7  property, 20 000 random rooms × both policies × TEAMS / DUEL: the roster's team for every seated human equals
//       resolveTeams (= what the lobby draws); no crew over its size; every honourable pick honoured ('picks')
//   P8  differential: 'balance' (quick match, and the default) gives the exact roster of the pre-change algorithm
//   P9  FFA unchanged by the policy
// End to end (--relay): 3 NetApi devices in a code room — picks reach every device; a dropped socket and a page reload
// (a new NetApi on the same sessionStorage) keep the pick; the owner leaves (owner handover) and the new owner starts: every
// device's match roster = its lobby's teams; a mid-match host handoff keeps the teams; a pick changed after the match is
// honoured by the next match after PLAY AGAIN. And a QUICK MATCH of two players who both prefer SUNCREW is still balanced (one a side).
// Exit: 0 all pass · 1 a check failed · 2 setup failure.

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildOnlineRoster, canPickSide, resolveTeams, sideSize, mixedKits, type TeamPolicy } from '../runtime/src/net/roster.ts';
import type { WireMember } from '../runtime/src/net/proto.ts';
import { sanitizeName } from '../runtime/src/net/proto.ts';
import { hash32 } from '../runtime/src/core/rng.ts';
import { randomHandles } from '../runtime/src/core/match/handles.ts';
import { WEAPONS } from '../runtime/src/core/data.ts';
import type { RosterEntry } from '../runtime/src/core/match/roster.ts';

const HERE = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const arg = (k: string, d: string): string => { const i = argv.indexOf(k); return i >= 0 && i + 1 < argv.length ? argv[i + 1] : d; };

interface Check { name: string; pass: boolean; detail: string }
const checks: Check[] = [];
function check(name: string, pass: boolean, detail = ''): void {
  checks.push({ name, pass, detail });
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${detail ? `  —  ${detail}` : ''}`);
}

const mem = (slot: number, crew: number, name = `P${slot}`): WireMember =>
  ({ slot, name, kit: 'mist-rasp', crew, color: slot + 1, device: 'kbm', conn: true, owner: slot === 0, host: false, rttMs: 40 });
/** slot → team of the humans in a built roster */
const teamsOf = (r: { roster: RosterEntry[]; seats: { slot: number; runner: number }[] }): Record<number, number> =>
  Object.fromEntries(r.seats.map((s) => [s.slot, r.roster[s.runner].team]));
const sideCounts = (r: { roster: RosterEntry[] }): [number, number] => [r.roster.filter((e) => e.team === 1).length, r.roster.filter((e) => e.team === 2).length];

// ───────────────────────────── the pre-change TEAMS algorithm (verbatim copy, for P8) ─────────────────────────────
function oldRoster(members: readonly WireMember[], mode: 'teams' | 'duel', seed: number): { roster: RosterEntry[]; seats: { slot: number; runner: number }[] } {
  const perSide = mode === 'duel' ? 1 : 4;
  const hs = [...members].sort((a, b) => a.slot - b.slot).slice(0, perSide * 2);
  const names = hs.map((m) => sanitizeName(m.name, hash32(seed, m.slot)));
  const pool = randomHandles(seed, 12, names);
  const validKit = (k: string): string => (WEAPONS.kits.some((x) => x.id === k) ? k : 'mist-rasp');
  const kits = mixedKits(validKit(hs[0]?.kit ?? 'mist-rasp'));
  let botIx = 0;
  const nextBot = (): { name: string; kit: string } => { const k = botIx++; return { name: pool[k % pool.length], kit: kits[k % kits.length] }; };
  const roster: RosterEntry[] = [];
  const seats: { slot: number; runner: number }[] = [];
  const n = hs.length;
  const cap = Math.ceil(n / 2);
  const side: number[] = new Array(n).fill(0);
  const cnt = [0, 0, 0];
  const deferred: number[] = [];
  hs.forEach((m, i) => {
    const pref = m.crew === 1 || m.crew === 2 ? m.crew : 0;
    if (pref && cnt[pref] < cap) { side[i] = pref; cnt[pref]++; } else deferred.push(i);
  });
  for (const i of deferred) { const s = cnt[1] <= cnt[2] ? 1 : 2; side[i] = s; cnt[s]++; }
  for (const team of [1, 2] as const) {
    const mine = hs.map((m, i) => ({ m, i })).filter((x) => side[x.i] === team);
    for (const { m, i } of mine) {
      seats.push({ slot: m.slot, runner: roster.length });
      roster.push({ id: roster.length, name: names[i], team, kit: validKit(m.kit), bot: true, skill: 'swell' });
    }
    while (roster.length < (team === 1 ? perSide : perSide * 2)) {
      const b = nextBot();
      roster.push({ id: roster.length, name: b.name, team, kit: b.kit, bot: true, skill: 'swell' });
    }
  }
  return { roster, seats };
}

function pure(): void {
  // P1 — the owner's case: both pick SUNCREW in a code room → both SUNCREW in the match
  {
    const r = buildOnlineRoster([mem(0, 1), mem(1, 1)], 'teams', 7, 'swell', 'picks');
    const t = teamsOf(r);
    check('P1 code room: two humans who both pick SUNCREW both play SUNCREW', t[0] === 1 && t[1] === 1, JSON.stringify(t));
    check('P1 the roster still has 4 a side (bots fill)', JSON.stringify(sideCounts(r)) === '[4,4]', JSON.stringify(sideCounts(r)));
    const lobby = resolveTeams([mem(0, 1), mem(1, 1)], 'teams', 'picks');
    check('P1 the lobby shows the same (resolveTeams)', lobby.get(0) === 1 && lobby.get(1) === 1, JSON.stringify([...lobby]));
    // the bug as it was: the default ('balance', the old algorithm) moves the second human to GULF CREW
    const old = teamsOf(oldRoster([mem(0, 1), mem(1, 1)], 'teams', 7));
    check('P1 (the reported bug) the pre-change roster moved the friend to GULF CREW', old[0] === 1 && old[1] === 2, JSON.stringify(old));
  }
  // P2 — split picks
  {
    const t = teamsOf(buildOnlineRoster([mem(0, 2), mem(1, 1)], 'teams', 3, 'swell', 'picks'));
    check('P2 split picks: owner GULF CREW, friend SUNCREW', t[0] === 2 && t[1] === 1, JSON.stringify(t));
  }
  // P3 — both AUTO
  {
    const t = teamsOf(buildOnlineRoster([mem(0, 0), mem(1, 0)], 'teams', 3, 'swell', 'picks'));
    check('P3 both AUTO: one a side, the lower slot SUNCREW', t[0] === 1 && t[1] === 2, JSON.stringify(t));
    const t2 = teamsOf(buildOnlineRoster([mem(0, 2), mem(1, 0), mem(2, 0)], 'teams', 3, 'swell', 'picks'));
    check('P3 AUTO fills the crew with fewer humans (GULF pick + 2 AUTO → SUN, SUN)', t2[0] === 2 && t2[1] === 1 && t2[2] === 1, JSON.stringify(t2));
  }
  // P4 — a full crew refuses the 5th pick
  {
    const four = [mem(0, 1), mem(1, 1), mem(2, 1), mem(3, 1), mem(4, 0)];
    check('P4 four SUNCREW picks: a fifth player may NOT pick SUNCREW', !canPickSide(four, 'teams', 4, 1));
    check('P4 … but may pick GULF CREW', canPickSide(four, 'teams', 4, 2));
    check('P4 one of the four may re-pick SUNCREW (it does not count itself)', canPickSide(four, 'teams', 2, 1));
    check('P4 three SUNCREW picks + AUTO players there: SUNCREW still open', canPickSide([mem(0, 1), mem(1, 1), mem(2, 1), mem(3, 0)], 'teams', 4, 1));
    const t = teamsOf(buildOnlineRoster(four, 'teams', 5, 'swell', 'picks'));
    check('P4 the AUTO fifth plays GULF CREW', t[4] === 2 && [0, 1, 2, 3].every((s) => t[s] === 1), JSON.stringify(t));
  }
  // P5 — crossed picks (two presses for the last SUNCREW place in flight at once)
  {
    const five = [mem(0, 1), mem(1, 1), mem(2, 1), mem(3, 1), mem(4, 1), mem(5, 2)];
    const r = buildOnlineRoster(five, 'teams', 9, 'swell', 'picks');
    const t = teamsOf(r);
    check('P5 five SUNCREW picks: slots 0-3 SUNCREW, slot 4 GULF CREW, crews never over 4', [0, 1, 2, 3].every((s) => t[s] === 1) && t[4] === 2 && t[5] === 2 && JSON.stringify(sideCounts(r)) === '[4,4]', JSON.stringify(t));
    const lobby = resolveTeams(five, 'teams', 'picks');
    check('P5 the lobby places slot 4 on GULF CREW too', lobby.get(4) === 2, JSON.stringify([...lobby]));
  }
  // P6 — DUEL
  {
    check('P6 DUEL: a second SUNCREW pick is refused', !canPickSide([mem(0, 1), mem(1, 0)], 'duel', 1, 1));
    const t = teamsOf(buildOnlineRoster([mem(0, 1), mem(1, 1)], 'duel', 2, 'swell', 'picks'));
    check('P6 DUEL crossed picks: one a side', t[0] === 1 && t[1] === 2, JSON.stringify(t));
    const t2 = teamsOf(buildOnlineRoster([mem(0, 2), mem(1, 0)], 'duel', 2, 'swell', 'picks'));
    check('P6 DUEL: owner picks GULF CREW, the AUTO friend plays SUNCREW', t2[0] === 2 && t2[1] === 1, JSON.stringify(t2));
  }
  // P7 — property: roster = lobby, sizes, picks honoured
  {
    let seed = 12345;
    const rnd = (): number => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 2 ** 32; };
    let bad = '', n = 0;
    for (let k = 0; k < 20000 && !bad; k++) {
      const mode = rnd() < 0.2 ? 'duel' : 'teams';
      const policy: TeamPolicy = rnd() < 0.5 ? 'picks' : 'balance';
      const per = sideSize(mode);
      const humans = 1 + Math.floor(rnd() * (per * 2 + 1));     // may exceed 2 × size: the extra must be ignored
      const slots = [...Array(8).keys()].sort(() => rnd() - 0.5).slice(0, humans);
      const ms = slots.map((s) => mem(s, Math.floor(rnd() * 3)));
      const r = buildOnlineRoster(ms, mode, k, 'swell', policy);
      const lob = resolveTeams(ms, mode, policy);
      const t = teamsOf(r);
      n++;
      for (const s of r.seats) if (lob.get(s.slot) !== r.roster[s.runner].team) bad = `k${k} ${mode} ${policy}: slot ${s.slot} lobby ${lob.get(s.slot)} roster ${r.roster[s.runner].team}`;
      const [a, b] = sideCounts(r);
      if (a !== per || b !== per) bad ||= `k${k}: sides ${a}/${b}`;
      if (r.seats.length !== Math.min(humans, per * 2)) bad ||= `k${k}: ${r.seats.length} seats for ${humans} humans`;
      if (policy === 'picks') {
        const seated = [...ms].sort((x, y) => x.slot - y.slot).slice(0, per * 2);
        for (const side of [1, 2]) {
          const pickers = seated.filter((m) => m.crew === side);
          if (pickers.length <= per && pickers.some((m) => t[m.slot] !== side)) bad ||= `k${k}: a ${side} pick not honoured ${JSON.stringify(ms.map((m) => [m.slot, m.crew]))} → ${JSON.stringify(t)}`;
        }
      } else {
        const h1 = Object.values(t).filter((x) => x === 1).length, h2 = Object.values(t).filter((x) => x === 2).length;
        if (Math.abs(h1 - h2) > 1) bad ||= `k${k}: 'balance' left ${h1} v ${h2} humans`;
      }
    }
    check(`P7 property over ${n} random rooms: roster team = lobby team for every human, 4 (DUEL 1) a side, picks honoured / quick matches balanced`, !bad, bad || 'ok');
  }
  // P8 — differential: 'balance' = the old algorithm, exactly (names, kits, teams, seats)
  {
    let seed = 777;
    const rnd = (): number => { seed = (Math.imul(seed, 1103515245) + 12345) >>> 0; return seed / 2 ** 32; };
    const kits = WEAPONS.kits.map((x) => x.id);
    let bad = '', n = 0;
    for (let k = 0; k < 5000 && !bad; k++) {
      const mode = rnd() < 0.2 ? 'duel' : 'teams';
      const humans = 1 + Math.floor(rnd() * 8);
      const slots = [...Array(8).keys()].sort(() => rnd() - 0.5).slice(0, humans);
      const ms = slots.map((s) => ({ ...mem(s, Math.floor(rnd() * 3), `Hu${s}${k % 7}`), kit: kits[Math.floor(rnd() * kits.length)] }));
      const a = JSON.stringify(buildOnlineRoster(ms, mode, k * 31, 'swell'));
      const b = JSON.stringify(buildOnlineRoster(ms, mode, k * 31, 'swell', 'balance'));
      const o = JSON.stringify(oldRoster(ms, mode, k * 31));
      n++;
      if (a !== o || b !== o) bad = `k${k} ${mode}: ${a.slice(0, 160)} ≠ ${o.slice(0, 160)}`;
    }
    check(`P8 differential over ${n} rooms: the default / 'balance' roster is byte-identical to the pre-change algorithm (quick match unchanged)`, !bad, bad || 'ok');
  }
  // P9 — FFA ignores the team policy
  {
    const ms = [mem(0, 1), mem(1, 1), mem(2, 0)];
    const a = JSON.stringify(buildOnlineRoster(ms, 'ffa', 4, 'swell', 'picks'));
    const b = JSON.stringify(buildOnlineRoster(ms, 'ffa', 4, 'swell', 'balance'));
    check('P9 FFA: the same roster with either policy (crew colours as before)', a === b);
  }
}

// ───────────────────────────── end to end over a local relay ─────────────────────────────
async function e2e(url: string): Promise<void> {
  const { loadRapier, PhysicsWorld } = await import('../runtime/src/core/physics.ts');
  const { loadMapGeometry } = await import('../runtime/src/core/mapgeo.ts');
  const { buildAtlas } = await import('../runtime/src/core/paint/atlas.ts');
  const { Painter } = await import('../runtime/src/core/paint/painter.ts');
  const { mapById } = await import('../runtime/src/core/data.ts');
  const { TICK } = await import('../runtime/src/core/config.ts');
  const { emptyIntent, simMode } = await import('../runtime/src/core/types.ts');
  const { MatchWorld } = await import('../runtime/src/core/match/world.ts');
  const { buildNav } = await import('../runtime/src/core/bots/nav.ts');
  const { NetApi } = await import('../runtime/src/net/api.ts');
  const { WsTransport } = await import('../runtime/src/net/transport.ts');
  type NetApiT = InstanceType<typeof NetApi>;
  type Session = NonNullable<NetApiT['session']>;
  const R = await loadRapier();
  const origin = arg('--origin', 'http://127.0.0.1:5224');
  WsTransport.factory = (u: string): WebSocket => new (globalThis as unknown as { WebSocket: new (u: string, o: unknown) => WebSocket }).WebSocket(u, { headers: { Origin: origin } });
  const mapCache = new Map<string, unknown>();
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  async function mapData(id: string): Promise<any> {
    if (mapCache.has(id)) return mapCache.get(id);
    const def = mapById(id);
    const geo = await loadMapGeometry(def);
    const sc = def.scoring ?? { wallWeight: 0.35, floorMinNy: 0.45 };
    const atlas = buildAtlas(geo.paint, geo.atlasSize, { wallWeight: sc.wallWeight, floorMinNy: sc.floorMinNy });
    const nav = buildNav(geo, new PhysicsWorld(R, geo), def);
    const md = { def, geo, atlas, nav };
    mapCache.set(id, md);
    return md;
  }
  const TICK_MS = TICK * 1000;
  interface Dev { name: string; api: NetApiT; tok: Map<string, string>; net: Session | null; rosters: Array<{ matchNo: number; teams: number[]; localPid: number }>; intents: ReturnType<typeof emptyIntent>[]; local: ReturnType<typeof emptyIntent>; ended: number }
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  function device(name: string, netdur: number, tok = new Map<string, string>()): Dev {
    const d: Dev = { name, api: null as unknown as NetApiT, tok, net: null, rosters: [], intents: [], local: emptyIntent(), ended: 0 };
    d.api = new NetApi({
      relay: url, build: 'dyefield-teams:probe', dev: { netdur, autopilot: 950 + name.length },
      tokens: { get: (k) => tok.get(k) ?? null, set: (k, v) => { tok.set(k, v); }, del: (k) => { tok.delete(k); } },
      driver: {
        load: async (spec) => {
          const md = await mapData(spec.map);
          const atlas = { ...md.atlas, team: new Uint8Array(md.atlas.team.length) };
          const arena = { def: md.def, geo: md.geo, physics: new PhysicsWorld(R, md.geo), painter: new Painter(atlas), nav: md.nav };
          const world = new MatchWorld({ def: arena.def, geo: arena.geo, physics: arena.physics, painter: arena.painter, roster: spec.roster, seed: spec.seed,
            durationS: spec.durationS, countdownS: spec.countdownS, mode: simMode(spec.mode), ...(spec.rule === 'washout' ? { rule: 'washout' as const } : {}) });
          d.rosters.push({ matchNo: spec.matchNo, teams: spec.roster.map((e) => e.team), localPid: spec.localPid });
          d.intents = spec.roster.map(() => emptyIntent());
          return { world, arena, attach: (n) => { d.net = n as Session; }, adopt: () => undefined, courtReload: () => undefined, renamed: () => undefined };
        },
        ended: () => { d.ended++; },
        toLobby: () => undefined, playOffline: () => undefined, simMs: () => 1.5, device: () => 'kbm',
      },
    });
    return d;
  }
  async function loop(devs: Dev[], maxS: number, stop: () => boolean): Promise<boolean> {
    const t0 = performance.now();
    let last = t0, acc = 0;
    while (performance.now() - t0 < maxS * 1000) {
      if (stop()) return true;
      await sleep(3);
      const now = performance.now();
      const dt = now - last; acc += dt; last = now;
      let steps = 0;
      while (acc >= TICK_MS && steps < 5) { for (const d of devs) { const n = d.api.session; if (n) n.tick(d.intents, d.local, now); } acc -= TICK_MS; steps++; }
      if (acc >= TICK_MS) acc %= TICK_MS;
      for (const d of devs) { const n = d.api.session; if (n) { n.frame(dt / 1000, now); n.drain([]); } }
    }
    return stop();
  }
  const room = (d: Dev): import('../runtime/src/net/api.ts').RoomView | null => { const s = d.api.status(); return s.kind === 'room' ? s.room : null; };
  const crewOf = (d: Dev, slot: number): number | null => room(d)?.members.find((m) => m.slot === slot)?.crew ?? null;
  const prof = (name: string, crew: 1 | 2) => ({ name, kit: 'mist-rasp', crew, ffaColor: 1 });
  /** a device's lobby teams (resolveTeams over its connected members, the policy its screens use) */
  const lobbyTeams = (d: Dev): Map<number, number> => { const r = room(d)!; return resolveTeams(r.members.filter((m) => m.conn), r.mode, r.quick ? 'balance' : 'picks'); };
  /** every device's match roster for matchNo: its seats' teams = what its lobby showed */
  const rosterOf = (d: Dev): Map<number, number> => {
    const s = d.api.session;
    const out = new Map<number, number>();
    if (!s) return out;
    for (const [slot, runner] of s.seats) out.set(slot, s.world.runners[runner].team);
    return out;
  };
  const fmt = (m: Map<number, number>): string => JSON.stringify([...m].sort((a, b) => a[0] - b[0]));

  // ── code room: A (owner), B, C
  const ND = Number(arg('--netdur', '14'));
  const A = device('A', ND), B = device('B', ND), C = device('C', ND);
  let devs = [A, B, C];
  A.api.createRoom('teams', 'turf', prof('Ann', 1));
  await loop(devs, 15, () => !!room(A));
  const code = room(A)?.code ?? '';
  check('E1 CREATE ROOM gave a code', code.length === 4, code);
  if (!code) return;
  B.api.joinRoom(code, prof('Ben', 1));
  C.api.joinRoom(code, prof('Cal', 1));
  await loop(devs, 20, () => (room(A)?.members.filter((m) => m.conn).length ?? 0) === 3);
  const slotOf = (d: Dev): number => room(d)?.mySlot ?? -1;
  await loop(devs, 10, () => devs.every((d) => (room(d)?.members.filter((m) => m.conn).length ?? 0) === 3));
  const [sa, sb, sc] = [slotOf(A), slotOf(B), slotOf(C)];
  await loop(devs, 10, () => devs.every((d) => [sa, sb, sc].every((s) => crewOf(d, s) !== 0)));
  check('E1 three humans seated; each joiner takes the crew the lobby showed it as its pick (1 / 2 / 1 by join), whatever the LOADOUT crew (all SUNCREW)',
    crewOf(A, sa) === 1 && crewOf(A, sb) === 2 && crewOf(A, sc) === 1, JSON.stringify(room(A)?.members.map((m) => [m.slot, m.crew])));
  check('E1 every device draws the same lobby teams (1 / 2 / 1 by slot)', [B, C].every((d) => fmt(lobbyTeams(d)) === fmt(lobbyTeams(A))) && lobbyTeams(A).get(sa) === 1 && lobbyTeams(A).get(sb) === 2, fmt(lobbyTeams(A)));
  // picks: B taps SUNCREW to join A (friends stack) — A, who did nothing, stays on SUNCREW; C taps GULF CREW
  A.api.setProfile({ crew: 1 }); B.api.setProfile({ crew: 1 }); C.api.setProfile({ crew: 2 });
  await loop(devs, 10, () => [A, B, C].every((d) => crewOf(d, sa) === 1 && crewOf(d, sb) === 1 && crewOf(d, sc) === 2));
  check('E2 the picks (A SUNCREW, B SUNCREW, C GULF CREW) reach every device', [A, B, C].every((d) => crewOf(d, sa) === 1 && crewOf(d, sb) === 1 && crewOf(d, sc) === 2), [A, B, C].map((d) => fmt(lobbyTeams(d))).join(' '));
  // reconnect: B's socket drops (network blip) → it rejoins with its token and keeps its pick
  B.api.dropSocket();
  await loop(devs, 3, () => false);
  await loop(devs, 15, () => room(A)?.members.find((m) => m.slot === sb)?.conn === true && crewOf(A, sb) === 1 && room(B)?.mySlot === sb);
  check('E3 B\'s socket drops and reconnects: same seat, pick still SUNCREW', room(A)?.members.find((m) => m.slot === sb)?.conn === true && crewOf(A, sb) === 1 && room(B)?.mySlot === sb, JSON.stringify(room(A)?.members.map((m) => [m.slot, m.crew, m.conn])));
  // page reload: B's tab dies (no LEAVE), a new page in the same tab (same sessionStorage) joins with a LOADOUT crew of GULF
  (B.api as unknown as { leaving: boolean }).leaving = true;
  B.api.dropSocket();
  const B2 = device('B2', ND, B.tok);
  devs = [A, B2, C];
  B2.api.joinRoom(code, prof('Ben', 2));
  await loop(devs, 20, () => room(B2)?.mySlot === sb && room(A)?.members.find((m) => m.slot === sb)?.conn === true);
  await loop(devs, 3, () => false);
  check('E4 a page reload rejoins the same seat with the room pick (SUNCREW), not the LOADOUT crew (GULF)', room(B2)?.mySlot === sb && crewOf(A, sb) === 1 && crewOf(B2, sb) === 1, JSON.stringify(room(A)?.members.map((m) => [m.slot, m.crew, m.conn])));
  // owner handover: A leaves before the match; B2 or C owns the room now; the picks stay
  A.api.leave(false);
  devs = [B2, C];
  await loop(devs, 10, () => (room(C)?.members.length ?? 0) === 2 && (room(C)?.ownerSlot ?? -1) !== sa);
  const owner = [B2, C].find((d) => room(d)?.ownerSlot === slotOf(d));
  check('E5 the owner leaves: another player owns the room, picks unchanged (B SUNCREW, C GULF CREW)', !!owner && crewOf(C, sb) === 1 && crewOf(C, sc) === 2, `owner ${owner?.name} · ${JSON.stringify(room(C)?.members.map((m) => [m.slot, m.crew]))}`);
  if (!owner) return;
  // a fourth player joins (placed on the crew it is shown), then C taps SUNCREW and D presses AUTO → D balanced to GULF CREW
  const D = device('D', ND);
  devs = [B2, C, D];
  D.api.joinRoom(code, prof('Dot', 1));
  await loop(devs, 20, () => (room(B2)?.members.filter((m) => m.conn).length ?? 0) === 3);
  const sd = slotOf(D);
  await loop(devs, 10, () => devs.every((d) => crewOf(d, sd) !== 0));
  check('E6 D joins and is placed on the crew its lobby showed (B SUNCREW, C GULF CREW → D SUNCREW, the lower count tie)', crewOf(B2, sd) === 1, JSON.stringify(room(B2)?.members.map((m) => [m.slot, m.crew])));
  C.api.setProfile({ crew: 1 });
  D.api.setProfile({ crew: 0 });
  await loop(devs, 10, () => devs.every((d) => crewOf(d, sc) === 1 && crewOf(d, sd) === 0));
  const lob1 = lobbyTeams(B2);
  check('E6 lobby before START: B SUNCREW, C SUNCREW, D (AUTO) GULF CREW, on every device', lob1.get(sb) === 1 && lob1.get(sc) === 1 && lob1.get(sd) === 2 && devs.every((d) => fmt(lobbyTeams(d)) === fmt(lob1)), fmt(lob1));
  owner.api.configure({ map: 'pier18' });
  await loop(devs, 1, () => false);
  owner.api.start();
  await loop(devs, 60, () => devs.every((d) => !!d.api.session && d.rosters.length === 1));
  check('E7 START: every device loaded the match', devs.every((d) => !!d.api.session), devs.map((d) => `${d.name}:${d.api.session?.role ?? '-'}`).join(' '));
  check('E7 every device\'s match seats its humans on exactly the lobby\'s teams', devs.every((d) => fmt(rosterOf(d)) === fmt(lob1)), devs.map((d) => `${d.name} ${fmt(rosterOf(d))}`).join(' · '));
  check('E7 each device\'s OWN runner is on its lobby team', devs.every((d) => { const s = d.api.session; return !!s && s.world.runners[s.localPid].team === lob1.get(slotOf(d)); }),
    devs.map((d) => { const s = d.api.session; return `${d.name}: pid ${s?.localPid} team ${s ? s.world.runners[s.localPid].team : '-'}`; }).join(' · '));
  check('E7 4 runners a side (bots fill)', devs.every((d) => { const t = d.rosters[0]?.teams ?? []; return t.filter((x) => x === 1).length === 4 && t.filter((x) => x === 2).length === 4; }), JSON.stringify(devs.map((d) => d.rosters[0]?.teams)));
  // mid-match host handoff: the teams do not move
  await loop(devs, 5, () => false);
  const host = devs.find((d) => d.api.session?.role === 'host');
  host?.api.forceHandoff();
  await loop(devs, 12, () => { const h = devs.find((d) => d.api.session?.role === 'host'); return !!h && h !== host; });
  const host2 = devs.find((d) => d.api.session?.role === 'host');
  check('E8 a mid-match host handoff: a new host, and every device still seats the humans on the lobby teams', !!host2 && host2 !== host && devs.every((d) => fmt(rosterOf(d)) === fmt(lob1)),
    `host ${host?.name} → ${host2?.name} · ${devs.map((d) => `${d.name} ${fmt(rosterOf(d))}`).join(' · ')}`);
  // to the horn, then C switches to GULF in the post screen and everyone votes REMATCH
  await loop(devs, ND + 30, () => devs.every((d) => d.ended > 0));
  check('E9 the match ends on every device', devs.every((d) => d.ended > 0), devs.map((d) => `${d.name}:${d.ended}`).join(' '));
  await loop(devs, 2, () => false);
  C.api.setProfile({ crew: 2 });
  await loop(devs, 8, () => devs.every((d) => crewOf(d, sc) === 2));
  check('E9 a pick changed after the match reaches every device (C → GULF CREW)', devs.every((d) => crewOf(d, sc) === 2), JSON.stringify(room(B2)?.members.map((m) => [m.slot, m.crew])));
  // a code room's PLAY AGAIN: the owner takes everyone back to the room screen (relay: post → room), then START again
  owner.api.rematch();
  await loop(devs, 15, () => devs.every((d) => room(d)?.phase === 'room'));
  check('E10 PLAY AGAIN: every device is back in the room', devs.every((d) => room(d)?.phase === 'room'), devs.map((d) => `${d.name}:${room(d)?.phase}`).join(' '));
  check('E10 the picks survived the match (B SUNCREW, C GULF CREW, D AUTO)', devs.every((d) => crewOf(d, sb) === 1 && crewOf(d, sc) === 2 && crewOf(d, sd) === 0), JSON.stringify(room(B2)?.members.map((m) => [m.slot, m.crew])));
  const lob2 = lobbyTeams(B2);
  owner.api.start();
  await loop(devs, 60, () => devs.every((d) => d.rosters.length === 2 && !!d.api.session && d.api.session.spec.matchNo === d.rosters[1].matchNo));
  check('E11 the second match loads on every device', devs.every((d) => d.rosters.length === 2), devs.map((d) => `${d.name}:${d.rosters.length}`).join(' '));
  check('E11 the second match honours the picks = the lobby, on every device', devs.every((d) => fmt(rosterOf(d)) === fmt(lob2)) && lob2.get(sb) === 1 && lob2.get(sc) === 2,
    `lobby ${fmt(lob2)} · ${devs.map((d) => `${d.name} ${fmt(rosterOf(d))}`).join(' · ')}`);
  for (const d of devs) d.api.leave(false);
  await sleep(400);

  // ── quick match: two players who both prefer SUNCREW are balanced
  const Q1 = device('Q1', 20), Q2 = device('Q2', 20);
  const qd = [Q1, Q2];
  Q1.api.quickMatch('teams', 'turf', prof('Quin', 1));
  await loop(qd, 2, () => false);
  Q2.api.quickMatch('teams', 'turf', prof('Quill', 1));
  await loop(qd, 70, () => qd.every((d) => !!d.api.session));
  check('Q1 QUICK MATCH: both players are in one match', qd.every((d) => !!d.api.session) && room(Q1)?.code === room(Q2)?.code, qd.map((d) => `${d.name}:${d.api.status().kind}:${d.api.session?.role ?? '-'}`).join(' '));
  const qt = qd.map((d) => { const s = d.api.session; return s ? s.world.runners[s.localPid].team : 0; });
  check('Q1 QUICK MATCH stays balanced: both prefer SUNCREW, one plays each crew', qt.includes(1) && qt.includes(2), JSON.stringify(qt));
  for (const d of qd) d.api.leave(false);
  await sleep(300);
}

async function main(): Promise<number> {
  const t0 = performance.now();
  try { pure(); } catch (e) { check('pure checks ran without an exception', false, (e as Error).stack ?? String(e)); }
  const relay = arg('--relay', '');
  if (relay) {
    try { await e2e(relay); } catch (e) { check('relay e2e ran without an exception', false, (e as Error).stack ?? String(e)); }
  }
  const fails = checks.filter((c) => !c.pass);
  console.log('-'.repeat(100));
  console.log(`probe_teams${relay ? ' --relay' : ''}: ${fails.length ? 'FAIL' : 'PASS'} (${checks.length - fails.length}/${checks.length} checks, ${((performance.now() - t0) / 1000).toFixed(1)} s)`);
  try {
    const dir = resolve(HERE, '_reports');
    mkdirSync(dir, { recursive: true });
    writeFileSync(resolve(dir, relay ? 'probe_teams_relay.json' : 'probe_teams.json'), JSON.stringify({ at: new Date().toISOString(), checks }, null, 2));
  } catch { /* report only */ }
  return fails.length ? 1 : 0;
}

main().then((code) => process.exit(code), (e) => { console.log('SETUP FAILED:', e); process.exit(2); });
