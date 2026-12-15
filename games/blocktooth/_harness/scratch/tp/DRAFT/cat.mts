import { UPGRADES } from '../../../../src/data/upgrades.ts';
const rows: Record<string, Record<number, number>> = {};
const list: string[] = [];
for (const u of UPGRADES) {
  if (u.evo || u.perk || u.locked) continue;
  const k = (u.titan ?? 'generic') + ':' + u.rarity;
  (rows[k] ??= {})[u.maxStacks] = (rows[k][u.maxStacks] ?? 0) + 1;
  if (u.maxStacks < 3) list.push(`${u.id} ${u.rarity} ${u.maxStacks} [${u.effects.map((e) => e.stat ? e.stat + (e.add ? '+' + e.add : '') + (e.mul ? '*' + e.mul : '') : e.trigger!.on + '/' + e.trigger!.action + JSON.stringify(e.trigger!.p)).join('; ')}]`);
}
for (const k of Object.keys(rows).sort()) console.log(k, JSON.stringify(rows[k]));
console.log(list.join('\n'));
