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
import { perfNum, perfSwitch } from '../perfswitch.ts';
import { SCAN_UNIFORMS } from '../gen/scans.ts';

export const SCANS = perfSwitch('scans'); // (on; `?scans=0`: everything drawn by noise, as before)
export const SCAN_GROUND_UNIFORMS: Record<string, IUniform> = SCANS
  ? { uScan: SCAN_UNIFORMS.uScan, uScanOn: SCAN_UNIFORMS.uScanOn, uScanK: SCAN_UNIFORMS.uScanK } : {};

/** `?scnear=0`: no sharp layer over the tiles; `=2`: the pixels that pay for it in magenta */
const SCAN_NEAR = perfNum('scnear', 1)!;
/**
 * NEAR THE EYE (to ~14 m) a tile's texel is wider than a pixel, so the picture baked into it arrives soft, and where a fine
 * and a coarse tile meet the step in softness is a line. Here the pixels whose tile is magnified get the difference back:
 * the picture at the pixel's own footprint over the same picture at the texel's — two reads and one noise (the band that
 * shifts the tile), none where the tile is as fine as the screen. It is 1 on average and fades in with the magnification,
 * so nothing steps and the colours stay.
 */
const SCAN_NEAR_GLSL = /* glsl */ `
void scanNear(vec3 P, vec3 Nb, vec2 tx, vec2 ty, float camD, float code, inout vec3 alb, inout vec3 D) {
  float h = 0.0, fw = length(fwidth(P));
  float id = floor(code * 12.0 + 0.5);
  // how many pixels a texel covers, along the pixel's two axes
  float gx = 1.0 / max(length(tx), 1e-3), gy = 1.0 / max(length(ty), 1e-3);
  float w = (1.0 - smoothstep(8.0, 14.0, camD)) * smoothstep(1.15, 1.9, max(gx, gy)) * step(0.5, uScanOn) * step(0.5, id);
  vec3 dPx = dFdx(P), dPy = dFdy(P);
  if (w > 0.01) {
    scanInit(P, Nb, normalize(P), 0.0, snoise(P * 0.061));
    int l = id < 1.5 ? SC_SNOW : id < 2.5 ? SC_SAND : id < 3.5 ? SC_SOIL : id < 4.5 ? SC_GRAVEL : id < 5.5 ? SC_STRAW : id < 6.5 ? SC_TURF : id < 7.5 ? SC_LEAVES : id < 8.5 ? SC_NEEDLES : SC_STONE;
    bool rk = l == SC_STONE;
    vec2 uv = rk ? scRv : scUv, dx = rk ? scRx : scDx, dy = rk ? scRy : scDy, k = uScanK[l].xy;
    float i = floor(scBand * (rk ? 3.0 : 5.0) + 0.5);
    vec3 q = vec3(fract(uv * k) + fract(i * vec2(0.75488, 0.56984)), float(l));
    vec3 a = textureGrad(uScan, q, dx * k, dy * k).rgb * 4.0;
    vec3 b = textureGrad(uScan, q, dx * k * max(1.0, gx * 1.4), dy * k * max(1.0, gy * 1.4)).rgb * 4.0;
    w *= l == SC_SNOW ? 0.4 : 1.0;
    alb *= mix(vec3(1.0), clamp((a + 0.06) / (b + 0.06), 0.3, 2.6), w);
    h = (scLum(a) - scLum(b)) * w * scAmp(l == SC_SAND ? 0.02 : l == SC_GRAVEL ? 0.012 : 0.005, fw);
    ${SCAN_NEAR > 1.5 ? 'alb = vec3(1.0, 0.0, 1.0);' : ''}
  }
  // its relief, as the tile's own (TC_FRAG_BAKE_OUT): a slope added to the baked one
  vec3 r1 = cross(dPy, Nb), r2 = cross(Nb, dPx);
  float det = dot(dPx, r1);
  vec3 g = abs(det) > 1e-20 ? (dFdx(h) * r1 + dFdy(h) * r2) / det : vec3(0.0);
  D += g * min(1.0, 0.6 / max(length(g), 1e-6));
}
`;

/** before the noise functions that ask scG (groundfloor.ts) */
export const SCAN_GLSL = /* glsl */ `
bool scG = false;   // this fragment takes its fine ground detail from the pictures
bool scR = false;   // and its rock
// the layer a tile's texel shows, told to the display (scanNear), 0 none; neighbours in the list are neighbours on the
// ground, as the tile's bilinear tap passes through the numbers between two
float scId = 0.0;
#define SCN_SNOW 1.0
#define SCN_SAND 2.0
#define SCN_SOIL 3.0
#define SCN_GRAVEL 4.0
#define SCN_STRAW 5.0
#define SCN_TURF 6.0
#define SCN_LEAVES 7.0
#define SCN_NEEDLES 8.0
#define SCN_STONE 9.0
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
/** how high that relief stands (m) at this footprint: a slope is taken from pixel to pixel, so close up, where the brightness
 *  still changes with every pixel, the full height made needles of a rock's grain (a cliff at 2 m: black and white salt) */
float scAmp(float amp, float fw) { return min(amp, 0.7 * fw); }
${SCAN_NEAR > 0 ? SCAN_NEAR_GLSL : 'void scanNear(vec3 P, vec3 Nb, vec2 tx, vec2 ty, float camD, float code, inout vec3 alb, inout vec3 D) {}'}
#endif
`;
