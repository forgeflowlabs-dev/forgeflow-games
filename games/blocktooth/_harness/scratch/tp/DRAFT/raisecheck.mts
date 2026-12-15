import { readFileSync } from 'node:fs';
import { UPGRADE_BY_ID, STACK_SCALED_KEYS } from '../../../../src/data/upgrades.ts';
const R = JSON.parse(readFileSync(new URL('./raise.json', import.meta.url), 'utf8')) as Record<string, [number, number]>;
const cls: Record<string, string[]> = {};
for (const [id, [a, b]] of Object.entries(R)) {
  const u = UPGRADE_BY_ID[id];
  if (!u) { (cls.missing ??= []).push(id); continue; }
  const parts: string[] = [];
  let kind = 'stat';
  for (const e of u.effects) {
    if (e.stat) parts.push(`${e.stat}${e.add ? '+' + e.add : ''}${e.mul ? '*' + e.mul : ''}`);
    else if (e.trigger) {
      const p = e.trigger.p as Record<string, number | string>;
      const sc = STACK_SCALED_KEYS.filter((k) => typeof p[k] === 'number' && p[k] !== 0);
      parts.push(`${e.trigger.on}/${e.trigger.action}[${sc.join(',') || 'NOSCALE'}]`);
      if (!sc.length) kind = kind === 'stat' ? 'trigger-noscale' : kind;
      else if (kind === 'stat') kind = 'trigger-scaled';
    }
  }
  const cur = u.maxStacks;
  (cls[kind] ??= []).push(`${id} ${u.rarity} ${a}->${b}${cur !== b ? ' (NOW ' + cur + ')' : ''} [${parts.join('; ')}]`);
}
for (const k of Object.keys(cls)) { console.log(`== ${k} (${cls[k].length})`); for (const l of cls[k]) console.log('  ' + l); }
