// A-SQL scratch: standing tonnage per city at generation (buildings floors x tonsPerFloor + props), for bt_submit_run bounds.
import { createWorld } from '../../../../src/core/world.ts';
import { TIERS } from '../../../../src/core/config.ts';
import { BIOME_IDS } from '../../../../src/core/types.ts';
for (const biome of BIOME_IDS) {
  const rows: string[] = [];
  for (const seed of [1, 7, 99, 1337, 4242, 90001]) {
    const w: any = createWorld({ titan: 'molo', biome, seed });
    let bt = 0, floors = 0; for (const b of w.city.buildings) { bt += b.floors * TIERS[b.tier].tonsPerFloor; floors += b.floors; }
    let pt = 0; const props = w.city.props || []; for (const p of props) pt += TIERS[p.tier].tonsPerFloor;
    const blocks = new Set(w.city.buildings.map((b: any) => b.block)).size;
    rows.push(`seed ${seed}: bldgs ${w.city.buildings.length} floors ${floors} bldgTons ${bt} props ${props.length} propTons ${pt} total ${bt + pt} blocksWithBldgs ${blocks}`);
  }
  console.log(biome); for (const r of rows) console.log('  ' + r);
}
