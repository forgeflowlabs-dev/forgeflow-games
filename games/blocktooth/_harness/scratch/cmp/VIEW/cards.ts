import { UPGRADES } from '../../../../src/data/upgrades.ts';
const rows = UPGRADES.map((u) => ({ id: u.id, name: u.name, n: u.desc.length, evo: !!u.evo, titan: (u as { titan?: string }).titan ?? '', perk: !!(u as { perk?: boolean }).perk }));
const pick = (nm: string) => rows.find((r) => r.name.toUpperCase() === nm);
console.log(JSON.stringify({ arterial: pick('ARTERIAL BYPASS'), exitplan: pick('EMERGENCY EXIT PLAN'), doggy: pick('DOGGY BAG') }));
const long = rows.filter((r) => !r.perk).sort((a, b) => b.n - a.n);
console.log('total', rows.length, 'evo', rows.filter((r) => r.evo).length, 'longest', JSON.stringify(long.slice(0, 12)));
