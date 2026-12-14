import { createWorld, stepWorldN } from '../../../../src/core/world.ts';
import { growToRank } from '../../../../src/titans/titansim.ts';
import { withPlayer } from '../../../../src/core/players.ts';
import { vsSpawnPoints } from '../../../../src/vs/state.ts';
import { VS } from '../../../../src/core/config.ts';
import * as D from '../../../../src/upgrades/draft.ts';
import { botPickUpgrade } from '../../../bot.ts';
const a = (process.argv[2] ?? 'hearthback') as any, b = (process.argv[3] ?? 'hearthback') as any, rank = Number(process.argv[4] ?? 2);
const w = createWorld({ mode: 'vs', players: [{ titan: a, bot: 'regular' }, { titan: b, bot: 'regular' }], biome: 'grideast', seed: 1337 });
const geared = process.argv[5] === 'geared';
const draftsAtLevel = (level: number) => Math.max(0, Math.min(level - 1, VS.rail.everyLevelTo - 1)) + Math.floor(Math.max(0, level - VS.rail.everyLevelTo) / VS.rail.thenEvery);
for (let i = 0; i < 2; i++) withPlayer(w, i, () => { growToRank(w, rank);
  if (geared) { const n = draftsAtLevel(w.titan.level); for (let k = 0; k < n; k++) { w.upgrades.pendingDrafts = Math.max(1, w.upgrades.pendingDrafts); if (!D.hasPendingDraft(w)) break; const offer = D.rollOffer(w, false); D.pickUpgrade(w, botPickUpgrade(w, offer)); } w.upgrades.pendingDrafts = 0; w.upgrades.offer = null; }
  w.titan.hp = w.titan.maxHp; });
const sp = vsSpawnPoints(w.city, 1)[0];
const A = w.players[0].titan, B = w.players[1].titan;
const gap = 3 * Math.max(A.height, B.height);
A.x = A.px = sp.x; A.z = A.pz = sp.z; B.x = B.px = sp.x + gap; B.z = B.pz = sp.z;
w.cheats.noSpawns = true; for (const t of w.vs!.tenders) t.state = 'withdrawn';
w.t = w.vs!.startT + VS.phase.openEndS + 1; w.tick = Math.round(w.t / w.dt);
for (let i = 0; i < 30 * 90 && !w.run.result; i++) {
  stepWorldN(w, [null, null]);
  if (i % 15 === 0) console.log((i / 30).toFixed(1), `A ${(A.hp / A.maxHp).toFixed(2)} ${w.players[0].bot!.mode}/${w.players[0].bot!.targetSlot} dash${A.dashCharges}`, `B ${(B.hp / B.maxHp).toFixed(2)} ${w.players[1].bot!.mode}/${w.players[1].bot!.targetSlot} dash${B.dashCharges}`, 'd', Math.hypot(A.x - B.x, A.z - B.z).toFixed(0), 'H', A.height.toFixed(0), A.alive ? '' : 'Adead', B.alive ? '' : 'Bdead');
  for (const e of w.events) if (e.type === 'evicted') console.log('EVICT', JSON.stringify(e));
}
