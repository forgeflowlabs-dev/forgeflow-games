// Gate scratch check: a thorns reflection must not stamp engagement rule (b); a real titan hit must.
const W = await import('../../../../src/core/world.ts');
const TS = await import('../../../../src/titans/titansim.ts');
const DMG = await import('../../../../src/combat/damage.ts');
const BI = await import('../../../../src/ai/bosses/index.ts');
const { EMPTY_RUN_META } = await import('../../../../src/core/types.ts');
const { RANK_LEVELS } = await import('../../../../src/core/config.ts');
const NO = { mx: 0, mz: 0, ability: false, abilityHeld: false, dash: false };
const w = W.createWorld({ titan: 'molo', biome: 'grideast', seed: 5, meta: { ...EMPTY_RUN_META, unlocked: [] } });
w.cheats.god = true; w.cheats.noSpawns = true; w.gates.unlocked = 1;
for (let g = 0; g < 200 && w.titan.level < RANK_LEVELS[2]; g++) { TS.gainGrowth(w, 1); w.upgrades.pending = 0; }
w.cheats.noSpawns = false;
for (let i = 0; i < 600 && !(w.boss && w.boss.alive); i++) W.stepWorld(w, NO);
const b = w.boss!;
console.log('boss', b && b.id, 'alive', b && b.alive);
for (let i = 0; i < 400 && b.introT > 0; i++) W.stepWorld(w, NO);
b.data.lastHitT = -1e9;
(w.titan.stats as any).thorns = 0.5;
DMG.reflectThorns(w, { kind: 'boss' }, 20);
const afterThorns = b.data.lastHitT;
BI.damageBoss(w, 0, 5, { src: 'titan', kind: 'bite' } as any);
const afterBite = b.data.lastHitT;
console.log(`thorns reflection -> lastHitT ${afterThorns} (want -1e9) · titan bite -> lastHitT ${afterBite} (want ${w.t})`);
const ok = afterThorns === -1e9 && afterBite === w.t;
console.log(ok ? 'THORNCHECK PASS' : 'THORNCHECK FAIL');
process.exit(ok ? 0 : 1);
