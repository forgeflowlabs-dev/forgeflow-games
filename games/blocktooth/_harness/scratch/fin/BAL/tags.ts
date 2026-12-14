export {};
const um = await import('../../../../src/data/upgrades.ts');
const c: Record<string, number> = {};
for (const u of um.UPGRADES) { if (u.evo || u.perk) continue; const k = u.tags[0] + (u.maxStacks <= 1 ? '(1)' : ''); c[k] = (c[k] ?? 0) + 1; }
console.log(c);
for (const id of process.argv.slice(2)) { const u = (um.UPGRADE_BY_ID as any)[id]; console.log(id, u.tags.join('/'), u.rarity, u.maxStacks, u.titan ?? '', JSON.stringify(u.effects).slice(0, 200)); }
