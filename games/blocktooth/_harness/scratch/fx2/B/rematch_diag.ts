// Lane B scratch: why does the CORDON-2 rematch rig cover < 5 H in its first 10 s after the intro? (probe case 12 port)
//   node _harness/scratch/fx2/B/rematch_diag.ts [gate] [titan] [seed]
import type { BossState, GateId, TitanId, TitanInput, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, GATE_IDS } from '../../../../src/core/types.ts';
import { SIM_HZ } from '../../../../src/core/config.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as endless from '../../../../src/meta/endless.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';

const gate = (process.argv[2] ?? 'cordon2') as GateId;
const titan = (process.argv[3] ?? 'molo') as TitanId;
const seed = Number(process.argv[4] ?? 1337);
const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
function avoidInput(w: World, b: BossState): TitanInput {
  const T = w.titan, Bd = w.city.bounds;
  T.stats.damage = 0; T.stats.smashDamage = 0;
  let dx = T.x - b.x, dz = T.z - b.z;
  const d = Math.hypot(dx, dz) || 1; dx /= d; dz /= d;
  const edge = Math.max(3, 2 * T.radius);
  const atMinX = T.x < Bd.minX + edge, atMaxX = T.x > Bd.maxX - edge, atMinZ = T.z < Bd.minZ + edge, atMaxZ = T.z > Bd.maxZ - edge;
  if ((atMinX && dx < 0) || (atMaxX && dx > 0)) dx = 0;
  if ((atMinZ && dz < 0) || (atMaxZ && dz > 0)) dz = 0;
  if (Math.hypot(dx, dz) < 0.2) {
    const cx = (Bd.minX + Bd.maxX) / 2, cz = (Bd.minZ + Bd.maxZ) / 2;
    dx = Math.sign(cx - T.x) || 1; dz = Math.sign(cz - T.z) || 1;
    if (Math.abs(b.x - T.x) > Math.abs(b.z - T.z)) dx = 0; else dz = 0;
  }
  const m = Math.hypot(dx, dz) || 1;
  return { mx: dx / m, mz: dz / m, ability: false, abilityHeld: false, dash: false };
}
const w = world.createWorld({ titan, biome: 'grideast', seed, meta: { ...EMPTY_RUN_META, unlocked: [] } });
w.cheats.god = true; w.cheats.noSpawns = true;
w.gates.unlocked = 4;
for (let g = 0; g < 200 && w.titan.level < 36; g++) { titansim.gainGrowth(w, 1); drafts(w); }
for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
for (const e of w.enemies) e.alive = false;
w.enemies.length = 0;
w.gates.finaleDone = true; w.gates.mainKillT = w.t;
w.run.result = 'clear';
if (!endless.continueEndless(w)) throw new Error('no endless');
w.gates.rematchSeq = 2 * GATE_IDS.indexOf(gate);
w.endless!.nextBossT = w.t;
for (let i = 0; i < 5 && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
const b = w.boss!;
console.log(`boss ${b.id} slot ${b.slot}; titan walk ${bosses.titanWalk(w).toFixed(1)} m/s; H ${bosses.bossH(w, b).toFixed(1)}`);
w.cheats.noSpawns = false;
let it = 0;
while (b.introT > 0 && b.alive) { world.stepWorld(w, avoidInput(w, b)); it++; }
const H = bosses.bossH(w, b);
console.log(`intro ticks ${it}; d at intro end ${(Math.hypot(b.x - w.titan.x, b.z - w.titan.z) / H).toFixed(2)} H; walk ${(bosses.titanWalk(w) / H).toFixed(2)} H/s`);
const x0 = b.x, z0 = b.z;
let maxD = 0;
for (let i = 0; i < 10 * SIM_HZ && b.alive; i++) {
  world.stepWorld(w, avoidInput(w, b));
  maxD = Math.max(maxD, Math.hypot(b.x - x0, b.z - z0));
  if (i % (SIM_HZ / 2) === 0) {
    const d = Math.hypot(b.x - w.titan.x, b.z - w.titan.z) / H;
    const tv = Math.hypot(w.titan.vx, w.titan.vz) / H;
    console.log(`t+${(i / SIM_HZ).toFixed(1)} d ${d.toFixed(2)} H · moved ${(maxD / H).toFixed(2)} H · attack ${b.attack} cd ${b.cd.toFixed(2)} · rig speed ${((b.data.speed ?? 0) / H).toFixed(2)} H/s · titan v ${tv.toFixed(2)} H/s · ramT ${(b.data.ramT ?? 0).toFixed(1)} detourT ${(b.data.detourT ?? 0).toFixed(1)}`);
  }
}
console.log(`moved ${(maxD / H).toFixed(2)} H in 10 s`);
