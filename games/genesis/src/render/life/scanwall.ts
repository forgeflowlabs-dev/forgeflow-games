// GENESIS — photographed walls and roofs (stage 1, lane surfaces; `?scans=0` = drawn by noise alone). The pictures come from
// render/gen/scans.ts, pack 'walls'; each is colour-neutral (mean 1), so a house keeps the colour its culture gave it.
//
// FOR LANE TOWN: WALL_PICTURE maps a surface id of buildingmat.ts to a picture; a surface without one is drawn as before.
// 'cobbles' (layer 10) paves the streets of the classical to the gunpowder age (roads.ts). To exchange a picture, change its entry in
// _harness/surfaces.json and run _harness/fetch-surfaces.mjs --group=walls (and --set=open for the CC0 set).
import { type IUniform } from 'three';
import { SCAN_UNIFORMS } from '../gen/scans.ts';
import { SCANS } from '../planet/scanground.ts';

/** the layers of the pack, in order */
export const WALL_LAYERS = ['plaster', 'mud', 'mudbrick', 'fieldstone', 'ashlar', 'planks', 'thatch', 'tiles', 'shingles', 'slate', 'cobbles'] as const;
/** buildingmat surface id -> picture; `relief` is the bump's strength (bs.h), `roof`: the picture's foot points down the slope */
export const WALL_PICTURE: Record<number, { layer: typeof WALL_LAYERS[number]; relief: number; roof?: boolean }> = {
  0: { layer: 'plaster', relief: 0.25 },
  1: { layer: 'ashlar', relief: 0.6 },
  2: { layer: 'fieldstone', relief: 0.7 },
  4: { layer: 'mudbrick', relief: 0.5 }, // and 'mud' where its coat of plaster still holds
  5: { layer: 'planks', relief: 0.45 },
  7: { layer: 'mud', relief: 0.4 },
  8: { layer: 'thatch', relief: 0.5, roof: true },
  9: { layer: 'tiles', relief: 0.9, roof: true },
  10: { layer: 'slate', relief: 0.6, roof: true },
  22: { layer: 'shingles', relief: 0.6, roof: true },
};

export const SCAN_WALL_UNIFORMS: Record<string, IUniform> = SCANS
  ? { uScanWall: SCAN_UNIFORMS.uScanWall, uScanWallOn: SCAN_UNIFORMS.uScanWallOn, uScanWallK: SCAN_UNIFORMS.uScanWallK } : {};

const pick = Object.entries(WALL_PICTURE).map(([s, p]) => `  ${Number(s) === 0 ? '' : 'else '}if (s == ${s}) { l = ${WALL_LAYERS.indexOf(p.layer)}; relief = ${p.relief.toFixed(2)}; up = ${p.roof ? '1.0' : '-1.0'}; }`).join('\n');

/** before surfaceOf; call it first there (uv in metres) and return its result where it says true */
export const SCAN_WALL_GLSL = !SCANS ? '' : /* glsl */ `
#define SCANS
uniform mediump sampler2DArray uScanWall;
uniform float uScanWallOn;
uniform vec4 uScanWallK[${WALL_LAYERS.length}];
vec3 scanWallAt(int l, vec2 uv, vec2 dx, vec2 dy) {
  vec2 k = uScanWallK[l].xy;
  return textureGrad(uScanWall, vec3(uv * k, float(l)), dx * k, dy * k).rgb * 4.0;
}
/** the picture of surface s here; coat: how much of a mudbrick wall still wears its mud plaster */
bool scanWall(int s, vec2 uv, vec2 dx, vec2 dy, float seed, float coat, out vec3 pic, out float h) {
  pic = vec3(1.0); h = 0.0;
  int l = -1; float relief = 0.0, up = 1.0;
${pick}
  if (uScanWallOn < 0.5 || l < 0) return false;
  // (every house starts elsewhere on the picture)
  vec2 q = uv * vec2(1.0, up) + floor(fract(seed * vec2(3.17, 7.77)) * 16.0) * 0.37, qx = dx * vec2(1.0, up), qy = dy * vec2(1.0, up);
  pic = s == 4 && coat > 0.5 ? scanWallAt(1, q, qx, qy) : scanWallAt(l, q, qx, qy);
  h = (min(dot(pic, vec3(0.25, 0.65, 0.1)), 2.2) - 1.0) * relief;
  return true;
}
`;
