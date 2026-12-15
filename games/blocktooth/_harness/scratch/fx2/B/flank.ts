// Lane B scratch (fx2 item 1): the FLANK WINDOW. With CORDON-2 OVERHEATED, a titan standing at the hard keep-out
// (and 0.1 H outside it) at 0–75° off straight behind: does its own auto-attack targeting (findTarget with the kit's
// real reach, preferEnemies = true: the open weak point first) return the PACK? And is that spot inside the BACKFIRE
// cone? Home Size II, LV 16, each titan, the real module (sync grows the vented pack while d.overheated > 0).
//   node _harness/scratch/fx2/B/flank.ts
import type { TitanId, TitanInput, World } from '../../../../src/core/types.ts';
import { EMPTY_RUN_META, TITAN_IDS } from '../../../../src/core/types.ts';
import { RANK_LEVELS, SIM_HZ } from '../../../../src/core/config.ts';
import { circleInShape } from '../../../../src/core/math.ts';
import * as world from '../../../../src/core/world.ts';
import * as draft from '../../../../src/upgrades/draft.ts';
import * as bot from '../../../bot.ts';
import * as titansim from '../../../../src/titans/titansim.ts';
import * as bosses from '../../../../src/ai/bosses/index.ts';
import * as targeting from '../../../../src/combat/targeting.ts';
import * as kits from '../../../../src/titans/kits/index.ts';

const NO: TitanInput = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
function drafts(w: World): void {
  let g = 0;
  while (draft.hasPendingDraft(w) && g++ < 200) {
    const o = w.upgrades.offer && w.upgrades.offer.length ? w.upgrades.offer : draft.rollOffer(w, w.upgrades.chestDrafts > 0);
    if (!o || !o.length) break;
    draft.pickUpgrade(w, bot.botPickUpgrade(w, o));
  }
}
const HALF = (40 * Math.PI) / 180, REACH = 1.8;
let bad = 0;
for (const titan of TITAN_IDS) {
  const w = world.createWorld({ titan: titan as TitanId, biome: 'grideast', seed: 1337, meta: { ...EMPTY_RUN_META, unlocked: [] } });
  w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = 1;
  for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[2] - 1; g++) { titansim.gainGrowth(w, 1); drafts(w); }
  for (let i = 0; i < 150; i++) { drafts(w); world.stepWorld(w, NO); }
  titansim.gainGrowth(w, 1); drafts(w);
  w.cheats.noSpawns = false;
  for (let i = 0; i < 10 * SIM_HZ && !(w.boss && w.boss.alive); i++) world.stepWorld(w, NO);
  const b = w.boss!, T = w.titan;
  while (b.introT > 0) world.stepWorld(w, NO);
  for (const e of w.enemies) e.alive = false;
  w.enemies.length = 0;
  const H = bosses.bossH(w, b), keep = 1.2 * H + T.radius;
  const reach = kits.kitReach(w);
  const row: string[] = [];
  for (const shut of [false, true]) {
    const cells: string[] = [];
    for (const off of [0, 15, 30, 45, 60, 70, 75]) for (const ex of [0.0, 0.1]) {
      b.data.overheated = shut ? 0 : 1;
      b.attack = shut ? null : 'overheated';
      const a = b.heading + Math.PI + (off * Math.PI) / 180;
      T.x = b.x + Math.sin(a) * (keep + ex * H); T.z = b.z + Math.cos(a) * (keep + ex * H);
      // run one tick with no input so sync() rewrites the parts for this state (then restore our placement)
      const px = T.x, pz = T.z, hd = b.heading;
      b.cd = 99;
      world.stepWorld(w, NO);
      b.heading = hd; T.x = px; T.z = pz;
      b.data.overheated = shut ? 0 : 1; b.attack = shut ? null : 'overheated';
      bosses.refreshParts(b);
      const pk = b.parts[4];
      const t = targeting.findTarget(w, T.x, T.z, reach, true);
      const onPack = !!t && t.kind === 'boss' && t.part === 4;
      const apx = b.x - Math.sin(b.heading) * 0.95 * H, apz = b.z - Math.cos(b.heading) * 0.95 * H;
      const inCone = circleInShape({ k: 'cone', x: apx, z: apz, dir: b.heading + Math.PI, half: HALF, r: REACH * H }, T.x, T.z, T.radius);
      cells.push(`${String(off).padStart(2)}°${ex ? '+.1' : '   '} ${onPack ? 'PACK' : t ? (t.kind === 'boss' ? b.parts[t.part].name : t.kind) : '----'}${inCone ? '/cone' : '     '} (${((Math.hypot(pk.x - T.x, pk.z - T.z) - pk.r) / H).toFixed(2)})`);
      if (!shut && off <= 60 && !onPack) bad++;
    }
    row.push(`  ${shut ? 'pack SHUT (rear-arc open only)' : 'OVERHEATED (vented pack)     '}  ${cells.join(' | ')}`);
  }
  console.log(`${titan} reach ${(reach / H).toFixed(2)} H (weakMask ${b.data.weakMask})`);
  for (const r of row) console.log(r);
}
console.log(bad === 0 ? 'FLANK WINDOW OK: the vented pack is the auto-target from the keep-out within ±60° for every titan' : `FLANK WINDOW: ${bad} spot(s) within ±60° where the pack is NOT the auto-target`);
