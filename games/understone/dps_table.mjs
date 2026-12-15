// Weapon DPS parity table across the progression (read-only; prints a table from ITEMS).
import { ITEMS } from './js/items/items.js';
const ammoBest = { arrow: ITEMS.unholyArrow?.damage ?? 12, bullet: ITEMS.musketBall?.damage ?? 7 };
const woodAmmo = { arrow: ITEMS.woodenArrow.damage, bullet: ITEMS.musketBall.damage };
const rows = [];
for (const [id, it] of Object.entries(ITEMS)) {
  if (it.type !== 'weapon' || !it.damage || !it.useTime) continue;
  const a = it.ammo ? woodAmmo[it.ammo] : 0;
  const dmg = it.damage + a;
  const dps = dmg / it.useTime * 60;
  rows.push({ id, class: it.weapon, dmg, use: it.useTime, dps: +dps.toFixed(1), value: it.value ?? 0, mana: it.mana ?? 0 });
}
rows.sort((a, b) => a.value - b.value);
const pad = (s, n) => String(s).padEnd(n);
console.log(pad('item', 20) + pad('class', 10) + pad('dmg', 6) + pad('use', 5) + pad('dps', 7) + pad('value', 8) + 'mana');
for (const r of rows) console.log(pad(r.id, 20) + pad(r.class, 10) + pad(r.dmg, 6) + pad(r.use, 5) + pad(r.dps, 7) + pad(r.value, 8) + r.mana);
