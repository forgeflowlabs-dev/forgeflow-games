// Lane sky: the level seam over the horizon, the night's lights, rain seen from afar, the shaders that carry them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { AtmospherePass } from '../src/render/sky/atmosphere.ts';
import { lightRank } from '../src/render/life/nightlights.ts';
import { shaftPower } from '../src/render/fx/rainshafts.ts';
import { flashInCloud, flashOnLand } from '../src/render/fx/boltlight.ts';
import { EMIT } from '../src/render/gen/buildinggen.ts';

const src = new AtmospherePass().material.fragmentShader;

// the forest haze's path along a ray, as the composite computes it (the chord inside the canopy's shell)
const hazePath = (camH: number, canopy: number, el: number, R = 3000) => {
  const r0 = R + camH, rc = R + canopy, b = r0 * Math.sin(el), q = r0 * Math.cos(el), h = rc * rc - q * q;
  if (h < 0) return 0;
  let path = Math.max(0, -b + Math.sqrt(h) - Math.max(-b - Math.sqrt(h), 0));
  const x = Math.min(1, Math.max(0, (rc - (b < 0 ? q : r0)) / 9));
  if (camH > canopy) path *= x * x * (3 - 2 * x);
  return 260 * (1 - Math.exp(-path / 260));
};

test('the forest haze has no level edge in the sky, over the crowns or under them', () => {
  assert.match(src, /raySphere\(o, d, length\(o\) - uForest\.y \+ uForest\.z\)/);
  assert.doesNotMatch(src, /muV > 0\.02/);
  for (const camH of [2, 17, 21, 29]) {
    let worst = 0;
    for (let el = -0.15; el < 0.3; el += 0.0005) worst = Math.max(worst, Math.abs(hazePath(camH, 18, el + 0.0005) - hazePath(camH, 18, el)));
    // (the old rule jumped by 260 m within one pixel; one pixel is about 0.0015 rad)
    assert.ok(worst < 30, `camera at ${camH} m: ${worst.toFixed(1)} m of haze between neighbouring rays`);
  }
});

test('the moonlit sky reaches down to the real horizon of a raised eye', () => {
  assert.match(src, /muV - muG\) \/ \(1\.0 - muG\)/);
});

test('a hearth in the middle of the view outranks the dim windows beside the camera', () => {
  const window = lightRank(11, 1, 30 * 30), hearth = lightRank(EMIT.hearth, 1, 70 * 70);
  assert.ok(hearth < window);
  // but not every far hearth over a lamp at the feet
  assert.ok(lightRank(12, 1, 4 * 4) < hearth);
  assert.ok(lightRank(EMIT.blaze, 1, 100 * 100) < hearth, 'a burning house comes first');
});

test('rain shafts: none from inside the rain or for a drizzle, clear at a kilometre, gone in the far haze', () => {
  assert.equal(shaftPower(200, 20), 0);
  assert.equal(shaftPower(1000, 1), 0);
  assert.ok(shaftPower(1000, 9) > 0.9);
  assert.equal(shaftPower(2400, 20), 0);
});

test('lightning lights the land under it, not the whole planet, and leaves the night cloud its shape', () => {
  const f = { x: 0, y: 3300, z: 0, w: 26, r: 280 };
  assert.ok(flashOnLand([f], { x: 700, y: 3000, z: 0 }) > 0.5, 'dark land under the flash');
  assert.equal(flashOnLand([f], { x: 0, y: 9000, z: 0 }), 0, 'seen from orbit the land must not flare');
  assert.equal(flashOnLand([], { x: 0, y: 3000, z: 0 }), 0);
  assert.ok(flashInCloud(f, { x: 0, y: -1, z: 0 }) < 0.1);
  assert.equal(flashInCloud(f, { x: 0, y: 1, z: 0 }), 1);
});

test('the far sea mirrors the clouds along its mean slope, near waves each their own', () => {
  const ocean = readFileSync(new URL('../src/render/planet/oceanfast.ts', import.meta.url), 'utf8');
  const m = ocean.match(/gradLong \* mix\(1\.0, ([\d.]+), smoothstep\(([\d.]+), ([\d.]+), viewD\)\)/);
  assert.ok(m, 'the mirrored deck follows every wave to the horizon (hard streaks)');
  // a crest of slope 0.06 seen from 330 m may throw the mirrored edge (2 x slope x distance to a deck 500 m up at 15
  // degrees) less than the soft edge of a cloud, 60 m
  assert.ok(2 * 0.06 * Number(m[1]) * (500 / Math.sin(0.26)) < 60);
  assert.ok(Number(m[3]) < 330);
});
