// Lane B scratch (fx2 item 2): does each gatekeeper's P3 SIGNATURE show up in fights that reach P3?
//   node _harness/scratch/fx2/B/p3sig.ts [gate|all] [--quick] [--god]
// The gate bot (bot.ts botInput → bot_gate.ts), home Size, 4 titans × 3 cities × seeds 1337 / 7 / 99, spawns ON,
// no god (unless --god): the titan is held one level short of the gate (probe_gatekeepers atGate), takes the last
// level (the real lock), and fights until a kill, a death or 120 s. Signature = U-TURN (STENCIL-1), a SQUAD BEHIND
// THE LINE spawn (CORDON-2), HOLD MUSIC (SWITCHBOARD-5), counted from `bossAttack` events after the P3 `bossPhase`.
// Also prints: P3 decisions (bossAttack count in P3), fight s, titan HP lost %, deaths.
import type { BiomeId, GateId, TitanId, TitanInput, World } from '../../../../src/core/types.ts';
import { BIOME_IDS, EMPTY_RUN_META, GATE_IDS, TITAN_IDS } from '../../../../src/core/types.ts';
import { RANK_LEVELS, SIM_HZ } from '../../../../src/core/config.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';

const argv = process.argv.slice(2);
const which = argv.find((a) => !a.startsWith('--')) ?? 'all';
const QUICK = argv.includes('--quick');
const GOD = argv.includes('--god');
const SEEDS = QUICK ? [1337] : [1337, 7, 99];
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
const SIG: Record<GateId, string> = { stencil1: 'uTurn', cordon2: 'squadBehind', switchboard5: 'holdMusic' };

function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}

interface Row { gate: GateId; titan: TitanId; biome: BiomeId; seed: number; p3: boolean; sig: number; p3dec: number; fightS: number; killed: boolean; died: boolean; hpLost: number; p3S: number; atk: Record<string, number> }

function fight(gate: GateId, titan: TitanId, biome: BiomeId, seed: number): Row | null {
  const s = (GATE_IDS.indexOf(gate) + 1) as 1 | 2 | 3;
  const w = world.createWorld({ titan, biome, seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true;
  w.gates.unlocked = (s - 1) as 0 | 1 | 2;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[s] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  for (const e of w.enemies) e.alive = false;
  w.enemies.length = 0;
  titansim.gainGrowth(w, 1); drafts(w);
  w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
  const b = w.boss;
  if (!b || !b.alive || b.id !== gate) return null;
  w.cheats.god = GOD;
  const T = w.titan;
  const hp0 = T.maxHp;
  let lost = 0, lastHp = T.hp;
  const t0 = w.t;
  let p3 = false, p3T = NaN, sig = 0, p3dec = 0;
  const atk: Record<string, number> = {};
  bot.resetBot(w);
  for (let i = 0; i < 120 * SIM_HZ && b.alive && T.alive; i++) {
    drafts(w);
    world.stepWorld(w, bot.botInput(w));
    for (const e of w.events) {
      if (e.type === 'bossPhase' && e.phase === 3) { p3 = true; p3T = w.t; }
      if (e.type === 'bossAttack') {
        const a = (e as { attack: string }).attack;
        if (p3) { p3dec++; atk[a] = (atk[a] ?? 0) + 1; if (a === SIG[gate]) sig++; }
      }
    }
    if (T.hp < lastHp) lost += lastHp - T.hp;
    lastHp = T.hp;
  }
  return { gate, titan, biome, seed, p3, sig, p3dec, fightS: w.t - t0, killed: !b.alive, died: !T.alive, hpLost: lost / hp0, p3S: p3 ? w.t - p3T : 0, atk };
}

const gates = which === 'all' ? GATE_IDS : [which as GateId];
for (const gate of gates) {
  const rows: Row[] = [];
  const t0 = performance.now();
  for (const titan of TITAN_IDS) for (const biome of BIOME_IDS) for (const seed of SEEDS) {
    const r = fight(gate, titan, biome, seed);
    if (!r) { console.log(`${gate} ${titan}/${biome}/${seed}: not fielded`); continue; }
    rows.push(r);
    const at = Object.entries(r.atk).map(([k, v]) => `${k}:${v}`).join(' ');
    console.log(`${gate} ${titan.padEnd(10)} ${biome.padEnd(11)} ${String(seed).padStart(4)}  fight ${r.fightS.toFixed(1).padStart(5)} s ${r.killed ? 'KILL' : r.died ? 'DEAD' : 'open'}  hpLost ${(100 * r.hpLost).toFixed(0).padStart(3)} %  P3 ${r.p3 ? `yes ${r.p3S.toFixed(1)} s` : 'no '}  sig ${r.sig}  P3 attacks ${r.p3dec} [${at}]  HMD ${JSON.stringify((globalThis as any).__HMD)}`); (globalThis as any).__HMD = { far: 0, wall: 0, ok: 0 };
  }
  const reach = rows.filter((r) => r.p3);
  const withSig = reach.filter((r) => r.sig >= 1);
  const med = (xs: number[]) => { const s = xs.slice().sort((a, b) => a - b); return s.length ? (s.length % 2 ? s[s.length >> 1] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : NaN; };
  console.log(`== ${gate}: fights ${rows.length}, kills ${rows.filter((r) => r.killed).length}, deaths ${rows.filter((r) => r.died).length}, fight median ${med(rows.map((r) => r.fightS)).toFixed(1)} s, reached P3 ${reach.length}, signature >= 1 in ${withSig.length}/${reach.length} = ${reach.length ? (100 * withSig.length / reach.length).toFixed(0) : 'NaN'} %, hpLost median ${(100 * med(rows.map((r) => r.hpLost))).toFixed(0)} % (${((performance.now() - t0) / 1000).toFixed(0)} s wall)`);
  for (const titan of TITAN_IDS) {
    const tr = rows.filter((r) => r.titan === titan);
    console.log(`   ${titan.padEnd(10)} fight median ${med(tr.map((r) => r.fightS)).toFixed(1)} s · P3 ${tr.filter((r) => r.p3).length}/${tr.length} · sig ${tr.filter((r) => r.p3 && r.sig >= 1).length} · deaths ${tr.filter((r) => r.died).length}`);
  }
}
