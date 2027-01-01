// GENESIS — photographed ground (stage 1, lane surfaces; `?scans=0` = the noise alone): ten 2048² pictures of real turf, dry
// grass, pine needles, leaf litter, soil, gravel, sand, cliff, stone and snow in one array texture (render/gen/scans.ts).
//
// Each layer is colour-neutral (its mean is 1 in every channel, _harness/surfaces-bake.py), so evalTerrain multiplies its
// own biome colours with it: a world's look from 200 m and from orbit is the one it had. The pictures take the place of the
// noise that drew the same detail (blades, tufts, clods, pebbles, single leaves, needles, ripples, the 1-5 m rock joints):
// one read where there were five to twenty noise evaluations. The brightness doubles as the relief (bumpNormal).
//
// REPEAT: a tile is 1-11 m. The offset changes from patch to patch (bands of a slow noise, about 2 m wide for a 1 m tile);
// only in the narrow zone between two patches is the layer read twice.
// MAP: flat ground takes its coordinates from the cube face its point lies on (metres along the sphere, no stretch beyond
// 1.3 at the corners); rock takes the body plane its own normal faces, so cliffs do not smear.
// FOOTPRINT: explicit gradients: the pixel's own, in a tile's bake those of the pixel it is baked for (tcache.ts tcFwLive).

import { type IUniform } from 'three';
import { perfSwitch } from '../perfswitch.ts';
import { SCAN_UNIFORMS } from '../gen/scans.ts';

export const SCANS = perfSwitch('scans'); // (on; `?scans=0`: everything drawn by noise, as before)
export const SCAN_GROUND_UNIFORMS: Record<string, IUniform> = SCANS
  ? { uScan: SCAN_UNIFORMS.uScan, uScanOn: SCAN_UNIFORMS.uScanOn, uScanK: SCAN_UNIFORMS.uScanK } : {};

/** before the noise functions that ask scG (groundfloor.ts) */
export const SCAN_GLSL = /* glsl */ `
bool scG = false;   // this fragment takes its fine ground detail from the pictures
bool scR = false;   // and its rock
vec3 tcLx, tcLy;           // a tile's bake: the live pixel's two axes (tcache.ts tcFwLive)
#define SC_TURF 0
#define SC_STRAW 1
#define SC_NEEDLES 2
#define SC_LEAVES 3
#define SC_SOIL 4
#define SC_GRAVEL 5
#define SC_SAND 6
#define SC_CLIFF 7
#define SC_STONE 8
#define SC_SNOW 9
#ifdef SCANS
uniform mediump sampler2DArray uScan;
uniform float uScanOn;
uniform vec4 uScanK[10];   // 1 / tile (m) in u and v
vec2 scUv, scDx, scDy;     // flat ground: metres on the cube face, and their change over a pixel
vec2 scRv, scRx, scRy;     // rock: metres on the body plane its normal faces
float scBand;              // the slow noise whose bands shift the tile
float scFg, scFr;          // the pictures' strength: they ease out before the footprint at which they stop

void scanInit(vec3 P, vec3 Nb, vec3 up, float fw, float m2) {
#ifdef TC_BAKE
  // (the live pixel's two axes, neither shorter than the tile's texel)
  float tx = length(fwidth(P)) * 0.6;
  vec3 dx = tcLx * max(1.0, tx / max(length(tcLx), 1e-6)), dy = tcLy * max(1.0, tx / max(length(tcLy), 1e-6));
#else
  vec3 dx = dFdx(P), dy = dFdy(P);
#endif
  scBand = m2;
  scFg = 1.0 - smoothstep(0.25, 0.44, fw);
  scFr = 1.0 - smoothstep(2.5, 4.9, fw);
  // (the face's border wanders by a few metres, so it never rules a line)
  vec3 a = abs(up) + vec3(0.0, 0.0013, -0.0009) * m2;
  vec3 q, qx, qy;
  if (a.x >= a.y && a.x >= a.z) { q = P.yzx; qx = dx.yzx; qy = dy.yzx; }
  else if (a.y >= a.z) { q = P.zxy; qx = dx.zxy; qy = dy.zxy; }
  else { q = P; qx = dx; qy = dy; }
  vec2 t = q.xy / q.z, h = abs(t);
  scUv = uRadius * t * (1.0586 - 0.2732 * h);          // radius x atan(t)
  vec2 k = uRadius * (1.0586 - 0.5464 * h) / q.z;
  scDx = (qx.xy - t * qx.z) * k;
  scDy = (qy.xy - t * qy.z) * k;
  vec3 b = abs(Nb) + vec3(0.03, -0.02, 0.0) * m2;
  if (b.x >= b.y && b.x >= b.z) { scRv = P.zy; scRx = dx.zy; scRy = dy.zy; }
  else if (b.y >= b.z) { scRv = P.xz; scRx = dx.xz; scRy = dy.xz; }
  else { scRv = P.xy; scRx = dx.xy; scRy = dy.xy; }
}
vec3 scanAt(int layer, vec2 uv, vec2 dx, vec2 dy, float band) {
  vec2 k = uScanK[layer].xy;
  uv *= k; dx *= k; dy *= k;
  float i = floor(band), w = smoothstep(0.38, 0.62, band - i);
  vec3 c = vec3(0.0);
  float l = float(layer);
  if (w < 1.0) c = textureGrad(uScan, vec3(fract(uv) + fract(i * vec2(0.75488, 0.56984)), l), dx, dy).rgb * (1.0 - w);
  if (w > 0.0) c += textureGrad(uScan, vec3(fract(uv) + fract((i + 1.0) * vec2(0.75488, 0.56984)), l), dx, dy).rgb * w;
  return c * 4.0;
}
vec3 scan(int layer) { return mix(vec3(1.0), scanAt(layer, scUv, scDx, scDy, scBand * 5.0), scFg); }
vec3 scanRock(int layer, float band) { return mix(vec3(1.0), scanAt(layer, scRv, scRx, scRy, band), layer == SC_CLIFF ? scFr : scFg); }
vec3 scan2(int la, int lb, float w) {
  if (w <= 0.02) return scan(la);
  if (w >= 0.98) return scan(lb);
  // (whichever stands higher here shows through first: leaves lie on needles, tufts stand in straw — not a double exposure)
  vec3 a = scan(la), b = scan(lb);
  return mix(a, b, smoothstep(0.3, 0.7, w + 0.35 * (w * (1.0 - w) * 4.0) * (dot(b - a, vec3(0.25, 0.65, 0.1)))));
}
float scLum(vec3 c) { return dot(c, vec3(0.25, 0.65, 0.1)); }
/** the relief a picture's brightness stands for, -1 .. 1.5 */
float scRel(vec3 c) { return min(scLum(c), 2.5) - 1.0; }
#endif
`;
