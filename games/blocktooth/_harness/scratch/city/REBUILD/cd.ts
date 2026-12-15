import { cameraDistance } from '../../../../src/core/config.ts';
import { BIOMES } from '../../../../src/data/biomes.ts';
import { generateCity } from '../../../../src/city/citygen.ts';
import { makeStreams } from '../../../../src/core/rng.ts';
for (const H of [1.2, 3, 5, 9, 14, 22, 32, 45, 60, 67]) console.log('H', H, 'D', cameraDistance(H).toFixed(1));
for (const id of Object.keys(BIOMES)) {
  const c = generateCity((BIOMES as any)[id], 1337, makeStreams(1337).city);
  let fl = 0; for (const b of c.buildings) fl += b.floors;
  const tiers = [0,0,0,0,0]; for (const b of c.buildings) tiers[b.tier]++;
  console.log(id, c.blocksX, 'x', c.blocksZ, 'bldg', c.buildings.length, 'floors', fl, 'tiers', tiers.join(','));
}
