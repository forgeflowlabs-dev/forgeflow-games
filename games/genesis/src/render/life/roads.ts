// GENESIS — roads (CONTRACT.md §15.6 "Roads"): ribbon meshes along the most-worn edges of the `road` field near the
// camera (render/life/roadnet.ts extracts them), surfaced by the era of the settlement they serve:
//   trail (stone / fire)  → a narrow footpath of trodden earth (no wheel ruts), fading in as feet wear it from
//                           TRAIL wear, so a young camp's ways to the water and the woods read before they are roads
//   dirt (clay … iron)    → a soft-edged rutted earth road with wheel tracks
//   cobble (classical … gunpowder) → rounded setts with kerb stones
//   paved (steam →)       → flagstones (steam) / dark macadam with a painted line (electric and later)
// Each ribbon vertex is draped on the curved ground (groundHeight) at its own across-road offset, lifted a few cm and
// pulled a fraction of its distance toward the camera in the vertex shader (no z-fight under the logarithmic depth
// buffer, where polygon offset does nothing). Stretches inside a building's footprint are left out (a road leads up to
// a door rather than through a house). Rebuilt when the camera has moved ~120 m or the road field changes.
// Street lamps by the settlement's light technology (oil lanterns on posts from the medieval era, gas lamps with the
// steam age, tall electric lamps after) stand along the streets that have houses beside them, alternating sides; at
// night each throws a pool of light on the road surface (in the ribbon shader, matching the posts exactly), its glass
// glows (the building shader's lantern part), and the nearest become point lights (render/life/nightlights.ts).

import { putGrowable, uploadPrefix } from '../upload.ts';
import { FREEZE } from '../freeze.ts';
import {
  BufferAttribute, BufferGeometry, DoubleSide, DynamicDrawUsage, Float32BufferAttribute, Group, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh,
  MeshStandardMaterial, ShaderMaterial, Uint32BufferAttribute, type IUniform,
} from 'three';
import type { PlanetView } from '../../client/worldview.ts';
import { groundHeight } from '../../sim/grid/surface.ts';
import { eraIndex, lightKindForEra, paveTier } from './catalog.ts';
import { SCANS, SCAN_GROUND_UNIFORMS } from '../planet/scanground.ts';
import { SCAN_WALL_UNIFORMS, WALL_LAYERS } from './scanwall.ts';
import { lampPostMesh } from '../gen/buildinggen.ts';
import { makeBuildingDepthMaterial, makeBuildingMaterial } from './buildingmat.ts';
import type { LightSource } from './nightlights.ts';
import { extractRoads, roadWidth } from './roadnet.ts';
import { joinTowns, townChains, townStamp, type WayChain } from './townways.ts';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { ATMO_PARS, SKY_LOOKUP } from '../shaders/atmosphere.glsl.ts';
import { CLOUD_DENSITY_GLSL } from '../sky/clouds.ts';
import { SHADOW_GLSL } from '../planet/lights.ts';
import { MOON_PARS, moonDirect } from '../shaders/moon.glsl.ts';
import type { Buildings } from './buildings.ts';

const RANGE = 650;
/** wear at which ribbons start: footpaths (the live sim's camps wear 0.2–0.4 in their first weeks) */
const TRAIL = 0.2;
/** how far below TRAIL a drawn way's wear may fall before it stops being drawn */
const TRAIL_HOLD = 0.08;
/** within this distance (m) of the camera at a rebuild the ribbon is resampled every DENSE_STEP m and draped on the
 * ground itself (the camera moves < 120 m between rebuilds, so the ~40 m about it is always dense); farther out the
 * 2 m chain samples are lifted over the highest ground about them, where the terrain patches are coarser anyway */
const NEAR_DENSE = 160;
const DENSE_STEP = 0.75;
/** across-road columns (−1..1): a footpath or lane, and a wide street near the camera */
// (1 is the road's own edge; the ground beside it is trodden and strewn a little farther out)
const ACROSS_NARROW = [-1.4, -0.9, -0.45, 0, 0.45, 0.9, 1.4];
const ACROSS_WIDE = [-1.4, -1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1, 1.4];
/** across-road columns of an open place of radius r: about a metre and a half apart (near the camera), three farther out */
const columns = (r: number, dense: boolean): number[] => { const n = Math.max(4, 2 * Math.ceil(r / (dense ? 1.5 : 3))); return Array.from({ length: n + 1 }, (_, k) => (2 * k) / n - 1); };
/** a footpath's width (m) for a wear value — must match the trail branch of halfW in FRAG_SURFACE / FRAG_LAMPS */
function trailWidth(wear: number): number {
  return 0.55 + 0.75 * Math.max(0, Math.min(1, (wear - TRAIL) / 0.5)) + 1.9 * Math.max(0, Math.min(1, (wear - 0.7) / 0.3));
}
/** street lamps by light kind: spacing along the street (m) — must match lampSpec() in the ribbon shader */
const LAMP: Record<number, { spacing: number }> = { 2: { spacing: 34 }, 3: { spacing: 24 }, 4: { spacing: 30 } };
const _mat = new Matrix4();

const VERT_PARS = /* glsl */ `
attribute vec4 aRoad;   // along (m), across (−1..1), tier, wear
attribute float aLamp;  // street-lamp kind along this stretch (0 none, 2 oil, 3 gas, 4 electric)
attribute float aEnd;   // metres to a dead end of the chain (capped; junction ends do not count)
attribute float aLift;  // extra lift (m) far from the camera, where the terrain patches drop the ~3 m detail relief
varying vec4 vRoad;
varying float vLamp;
varying float vEnd;
varying vec3 vBodyPos;
`;
const FRAG_PARS = /* glsl */ `
${NOISE_GLSL}
${ATMO_PARS}
${SKY_LOOKUP}
${CLOUD_DENSITY_GLSL}
${SHADOW_GLSL}
uniform mat3 uBodyToView;
uniform vec3 uSunDirBody;
uniform vec3 uSunDirView;
${MOON_PARS}uniform samplerCube uCloudCov;
uniform vec2 uCloudShell;
uniform float uCloudOn;
uniform vec3 uNightAmbient;
varying float vEnd;
varying vec4 vRoad;
varying float vLamp;
varying vec3 vBodyPos;
// street lamps: spacing, pool radius and brightness by kind — must match LAMP in roads.ts
// (pools a few metres across, a few times the moonlit ground: wider, brighter pools merged along every street into
// glowing tubes seen from a god camera)
vec3 lampSpec(float k) { return k < 2.5 ? vec3(34.0, 3.2, 0.9) : k < 3.5 ? vec3(24.0, 3.8, 1.25) : vec3(30.0, 4.6, 1.7); }
vec3 lampTint(float k) { return k < 2.5 ? vec3(1.0, 0.6, 0.22) : k < 3.5 ? vec3(1.0, 0.76, 0.46) : vec3(1.0, 0.86, 0.66); }
float roadCloudShadow(vec3 P, vec3 sunB) {
  if (uCloudOn < 0.5) return 1.0;
  float mid = 0.5 * (uCloudShell.x + uCloudShell.y);
  vec2 hit = raySphere(P, sunB, mid);
  if (hit.y < 0.0) return 1.0;
  vec3 q = P + sunB * hit.y;
  vec2 cs = texture(uCloudCov, normalize(q)).rg;
  return max(exp(-cloudDensityAt(q, 0.35, cs.x, cs.y, false) * (uCloudShell.y - uCloudShell.x) * 0.4), 0.3);
}
${SCANS ? `#define SCANS
#define COBBLES ${WALL_LAYERS.indexOf('cobbles')}
uniform mediump sampler2DArray uScanWall;
uniform float uScanWallOn;
uniform vec4 uScanWallK[${WALL_LAYERS.length}];
uniform mediump sampler2DArray uScan;
uniform float uScanOn;
uniform vec4 uScanK[10];
#define SETTS ${WALL_LAYERS.indexOf('ashlar')}
#define FLAGS ${WALL_LAYERS.indexOf('fieldstone')}
// the packed pictures laid flat (each is 1 on average): the tile is shifted from patch to patch, read twice only between two
vec3 paving(int l, vec2 uv, vec2 dx, vec2 dy, float band) {
  vec2 k = uScanWallK[l].xy;
  uv *= k; dx *= k; dy *= k;
  float i = floor(band), w = smoothstep(0.42, 0.58, band - i);
  vec3 c = vec3(0.0);
  if (w < 1.0) c = textureGrad(uScanWall, vec3(uv + fract(i * vec2(0.75488, 0.56984)), float(l)), dx, dy).rgb * (1.0 - w);
  if (w > 0.0) c += textureGrad(uScanWall, vec3(uv + fract((i + 1.0) * vec2(0.75488, 0.56984)), float(l)), dx, dy).rgb * w;
  return c * 4.0;
}
vec3 soilPic(float l, vec2 uv, vec2 dx, vec2 dy, float band) {
  vec2 k = uScanK[int(l)].xy;
  float i = floor(band + 0.5);
  return textureGrad(uScan, vec3(uv * k + fract(i * vec2(0.75488, 0.56984)), l), dx * k, dy * k).rgb * 4.0;
}` : ''}
float rLum(vec3 c) { return dot(c, vec3(0.25, 0.65, 0.1)); }
float rAA(float fw, float f) { return 1.0 - smoothstep(0.15, 0.6, fw / f); }
`;

const FRAG_SURFACE = /* glsl */ `
  float along = vRoad.x, across = vRoad.y, tier = vRoad.z, wear = vRoad.w;
  float halfW = tier < 0.5 ? (0.55 + 0.75 * clamp((wear - 0.2) / 0.5, 0.0, 1.0) + 1.9 * clamp((wear - 0.7) / 0.3, 0.0, 1.0)) * 0.5 : max(0.8, 1.6 + clamp((wear - 0.55) / 0.4, 0.0, 1.0) * 4.4) * 0.5;
  // (a town's open place: its half width comes in aLamp, negative — a disc of trodden ground, no ruts, no kerbs)
  bool place = vLamp < -0.25;
  if (place) halfW = -vLamp;
  vec2 ruv = vec2(along, across * halfW);
  float fw = length(fwidth(ruv));
  vec3 alb;
  float h = 0.0, rgh = 0.9, alpha = 1.0;
  float edge = abs(across);
  float n1 = snoise(vec3(ruv * 0.5, 3.0)), n2 = snoise(vec3(ruv * 1.7, 5.0));
  // metres to the road's own edge (an open place: to its round rim; the chord's half width and the metres along it give the circle)
  float rim = (1.0 - edge) * halfW;
  if (place) { float a0 = max(along, 0.6), r0 = 0.5 * (halfW * halfW / a0 + a0); rim = min(r0 - length(vec2(along - r0, ruv.y)), vEnd); }
  // (no square is a drawn circle: its edge was laid by many hands and wanders in and out by a few metres)
  float disc = rim;
  if (place) rim -= 1.9 * max(0.0, 0.35 + snoise(vec3(ruv * 0.11, 41.0)) + 0.4 * snoise(vec3(ruv * 0.27, 43.0)));
  vec2 rdx = dFdx(ruv), rdy = dFdy(ruv);
  float band = 2.6 * snoise(vec3(ruv * 0.13, 17.0));
  // the trodden earth, seen close: crumbs and grit from the packed pictures (1 on average), and its brightness as the relief
  vec3 soil = vec3(1.0);
  float sl = 1.0;
#ifdef SCANS
  if (uScanOn > 0.5) {
    float gv = smoothstep(0.0, 0.7, n1 * 0.6 + n2 * 0.4) * 0.55;
    soil = soilPic(4.0, ruv, rdx, rdy, band);
    if (gv > 0.01) soil = mix(soil, soilPic(5.0, ruv, rdx, rdy, band), gv);
    sl = min(rLum(soil), 2.2);
  }
#endif
  // how much grass holds out here, in the low spots between the clods
  float tuft = smoothstep(0.25, 0.75, 0.5 + 0.35 * n2 + 0.3 * snoise(vec3(ruv * 5.0, 29.0)) * rAA(fw, 0.2) + 0.4 * (1.0 - sl));
#ifdef ROAD_BED
  if (tier >= 1.5) {
    // the bed a paved way or square lies in: where its stones thin out the earth shows, and it runs out into the meadow
    float e = rim + 0.45 * n1 + 0.3 * n2;
    alb = mix(vec3(0.2, 0.163, 0.116), vec3(0.15, 0.118, 0.08), 0.5 + 0.4 * n2) * soil;
    alb = mix(alb, vec3(0.07, 0.085, 0.035) * (0.7 + 0.3 * sl), tuft * (1.0 - smoothstep(-0.2, 0.9, e)) * 0.7);
    float reach = place ? 1.9 : 0.35 * halfW;
    alpha = smoothstep(-reach, -reach * 0.1 + 0.15, e + (sl - 1.0) * 0.35) * smoothstep(0.0, 1.6, vEnd + 0.6 * n2);
    // (beyond the ribbon's last column there is nothing: it is gone before)
    alpha *= place ? smoothstep(0.0, 0.9, disc + 0.3 * n2) * smoothstep(0.0, 0.2, disc) : 1.0 - smoothstep(1.2, 1.38, edge);
    h = (sl - 1.0) * 0.5 * rAA(fw, 0.08);
    rgh = 0.95;
  } else
#endif
  if (tier < 1.5) {
    // dirt: trodden earth, two wheel ruts (not on a footpath: no wheels yet), grass creeping in from the verges, soft
    // edges; a footpath is fainter where fewer feet have passed
    vec3 earth = vec3(0.16, 0.12, 0.08) * (0.88 + 0.14 * n1);
    float ruts = (1.0 - smoothstep(0.0, 0.18, abs(abs(ruv.y) - halfW * 0.45))) * rAA(fw, 0.2) * step(0.5, tier) * (place ? 0.0 : 1.0);
    float grit = snoise(vec3(ruv * 4.0, 7.0)) * rAA(fw, 0.12);
    alb = earth * (0.9 + 0.1 * grit) * (1.0 - 0.18 * ruts);
    float verge = smoothstep(0.5, 1.15, edge + 0.15 * snoise(vec3(ruv * 1.3, 1.0)));
    h = -ruts * 0.4 + grit * 0.05 + (sl - 1.0) * 0.45 * rAA(fw, 0.08);
    // (the edge: feet stray, so it thins out over half a stride, clod by clod, and tufts stand into it)
    alpha = 1.0 - smoothstep(0.62, 1.3, edge + 0.14 * snoise(vec3(ruv * 0.9, 5.0)) + 0.07 * n2);
    // a dead end fades into the ground over its last couple of metres
    alpha *= smoothstep(0.0, 2.2, vEnd + 0.7 * snoise(vec3(ruv * 0.8, 11.0)));
    if (place) {
      // many feet, no one line: packed in the middle, grass holding out in patches toward the rim
      verge = 1.0 - smoothstep(0.6, 4.0, rim + 1.2 * n1 + 0.5 * n2);
      alpha = smoothstep(0.1, 4.0, rim + 1.1 * snoise(vec3(ruv * 0.45, 5.0)) + 0.4 * n1) * smoothstep(0.0, 0.8, disc);
      alb = mix(earth * (0.95 + 0.12 * grit), vec3(0.235, 0.195, 0.143) * (0.92 + 0.12 * n1 + 0.06 * grit), 0.55);
      alpha *= 0.55 + 0.4 * wear;
    }
    if (tier < 0.5 && !place) {
      // a footpath: packed, dusty ground (lighter than a cart road's mud), see-through at its edges and where the grass
      // still wins — a trace over the ground beneath rather than a dark stripe painted on it
      alb = mix(alb, vec3(0.25, 0.205, 0.15) * (0.9 + 0.14 * n1), 0.65);
      alpha *= smoothstep(0.2, 0.42, wear + 0.08 * snoise(vec3(ruv * 0.35, 9.0))) * 0.7;
    }
    alb = mix(alb * soil, vec3(0.07, 0.085, 0.035) * (0.9 + 0.2 * n1) * (0.6 + 0.4 * sl), verge * mix(0.35, 0.85, tuft));
    // (half worn through: the crumbs hold on longest, the meadow shows between them)
    alpha = clamp(alpha + (sl - 1.0) * 1.1 * alpha * (1.0 - alpha) * rAA(fw, 0.15) * 2.0, 0.0, 1.0);
    rgh = 0.95;
  } else if (tier >= 3.5 && !place && halfW > 2.3) {
    // macadam: a broad road of the late ages: rolled chippings in tar, oil stains, a painted centre line, a kerb
    float grain = snoise(vec3(ruv * 9.0, 1.0)) * rAA(fw, 0.05);
    alb = vec3(0.07, 0.068, 0.067) * (0.92 + 0.12 * grain + 0.1 * n1) * mix(vec3(1.0), soil, 0.6);
    float line = (1.0 - smoothstep(0.05, 0.08, abs(ruv.y))) * step(0.4, fract(along / 6.0)) * smoothstep(2.3, 2.6, halfW);
    alb = mix(alb, vec3(0.62, 0.58, 0.45), line * 0.8 * (0.75 + 0.25 * n2));
    h = grain * 0.03 + (sl - 1.0) * 0.15 * rAA(fw, 0.06);
    rgh = 0.82;
    float kerb = smoothstep(0.9, 0.93, edge);
    alb = mix(alb, vec3(0.19, 0.185, 0.175) * (0.9 + 0.1 * n2), kerb);
    h += kerb * 0.6;
    alpha = 1.0 - smoothstep(0.995, 1.005 + fwidth(edge), edge);
    alpha *= smoothstep(-0.1, 0.1, vEnd - 1.2 + 0.9 * n2);
  } else {
    // stone underfoot: cobbles in the older towns; later flags on the squares and squared setts in the streets
    bool old = tier < 2.5, flags = !old && place;
    vec3 tone = old ? vec3(0.17, 0.157, 0.137) : flags ? vec3(0.235, 0.212, 0.178) : vec3(0.185, 0.168, 0.148);
    vec3 pic = vec3(1.0);
    float lum = 1.0;
#ifdef SCANS
    if (uScanWallOn > 0.5) {
      // (the photographed stones, gen/scans.ts, pack 'walls'; flags at one and a half times their size in a wall, the
      // setts' rows across the street)
      if (old) pic = paving(COBBLES, ruv, rdx, rdy, band);
      else if (flags) pic = paving(FLAGS, ruv * 0.62, rdx * 0.62, rdy * 0.62, band);
      else pic = paving(SETTS, ruv.yx, rdx.yx, rdy.yx, band);
      lum = min(rLum(pic), 2.0);
      // (a wall's stones are weathered evenly, a street's are polished: a little more of their own colour)
      pic = max(mix(vec3(lum), pic, 1.25), 0.0);
    } else
#endif
    {
      vec2 cuv = ruv / (old ? vec2(0.22, 0.18) : flags ? vec2(0.8, 0.7) : vec2(0.24, 0.4));
      float row = floor(cuv.y);
      cuv.x += fract(row * 0.5);
      vec3 vv = voronoi3(vec3(cuv * 1.1, row * 0.37));
      float stone = smoothstep(0.03, 0.16, vv.y - vv.x);
      pic = vec3(mix(0.95, mix(0.5, 0.85 + 0.35 * vv.z, stone), rAA(fw, 0.1)));
      lum = pic.r;
    }
    alb = tone * pic * (0.94 + 0.1 * n1);
    h = (lum - 1.0) * (flags ? 0.5 : 0.6) * rAA(fw, 0.08);
    // (patches where the stones have sunk and earth lies over them)
    float sunk = smoothstep(0.42, 0.8, snoise(vec3(ruv * 0.21, 37.0)) + 0.35 * n1);
    // dirt: trodden into the joints everywhere, over the stones in patches, more of it toward the edge
    float e = (place ? 0.55 * (rim - 0.9) : rim) + 0.3 * n1 + 0.22 * n2;
    float low = 1.0 - smoothstep(0.45, 1.05, lum);
    float silt = clamp(low * 0.55 + smoothstep(0.35, 0.95, 0.5 * n1 + 0.35 * n2 + 0.45 * (1.0 - lum)) * 0.55 + (1.0 - smoothstep(0.0, 1.8, e)) * 0.5 + sunk * (0.95 - 0.5 * lum), 0.0, 1.0);
    alb = mix(alb, vec3(0.16, 0.128, 0.09) * mix(vec3(1.0), soil, 0.8), silt * 0.72);
    // grass in the joints where few feet go
    alb = mix(alb, vec3(0.06, 0.078, 0.03) * (0.7 + 0.3 * sl), low * tuft * (1.0 - smoothstep(0.2, 2.0, e)) * 0.8);
    // the worn edge: stones thin out one by one into the bed (the dirt ribbon beneath)
    float keep = smoothstep(-0.35, 0.95, min(e, vEnd - 0.9 + 0.7 * n2));
    alpha = smoothstep(-0.16, 0.16, (lum - 0.95) * 0.8 + mix(-1.15, 1.0, keep) + 0.45 * snoise(vec3(ruv * 2.6, 23.0)) * (1.0 - keep));
    rgh = mix(0.86, old ? 0.7 : 0.62, (1.0 - silt) * smoothstep(0.5, 1.0, wear));
  }
  // wear: the busiest roads are darker and polished in the middle
  alb *= mix(1.0, 0.85, smoothstep(0.85, 1.0, wear) * max(0.0, 1.0 - edge));
  diffuseColor.rgb = alb;
  if (alpha < 0.004) discard;
  diffuseColor.a = alpha;
`;

const FRAG_LIGHT = /* glsl */ `
  {
    float rP = length(vBodyPos);
    vec3 upB = vBodyPos / rP;
    float sh = sunShadow(-vViewPosition, normal);
    vec3 sunCol = uSunE * sunTransmittance(rP, dot(upB, uSunDirBody)) * sh * roadCloudShadow(vBodyPos, uSunDirBody);
    IncidentLight sunL;
    sunL.direction = uSunDirView;
    sunL.color = sunCol;
    sunL.visible = true;
    RE_Direct(sunL, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    ${moonDirect('vBodyPos', '1.0')}
  }
`;
const FRAG_LAMPS = /* glsl */ `
  if (vLamp > 1.5) {
    float night = smoothstep(0.08, -0.1, dot(normalize(vBodyPos), uSunDirBody));
    if (night > 0.0) {
      vec3 ls = lampSpec(floor(vLamp + 0.5));
      float halfW2 = vRoad.z < 0.5 ? (0.55 + 0.75 * clamp((vRoad.w - 0.2) / 0.5, 0.0, 1.0) + 1.9 * clamp((vRoad.w - 0.7) / 0.3, 0.0, 1.0)) * 0.5 : max(0.8, 1.6 + clamp((vRoad.w - 0.55) / 0.4, 0.0, 1.0) * 4.4) * 0.5;
      float n0 = floor(vRoad.x / ls.x);
      float acrossM = vRoad.y * halfW2;
      float pool = 0.0;
      for (int j = -1; j <= 1; j++) {
        float n = n0 + float(j);
        float side = mod(n, 2.0) < 0.5 ? 1.0 : -1.0;
        vec2 dd = vec2(vRoad.x - (n + 0.5) * ls.x, acrossM - side * (halfW2 + 0.45));
        pool += exp(-dot(dd, dd) / (ls.y * ls.y));
      }
      // only the pools under the lamps (a constant glow along every lamp-lit stretch made streets read as neon tubes)
      totalEmissiveRadiance += lampTint(floor(vLamp + 0.5)) * diffuseColor.rgb * pool * ls.z * night * clamp(vLamp - 1.5, 0.0, 1.0);
    }
  }
`;

const FRAG_AMBIENT = /* glsl */ `
  {
    vec3 upB = normalize(vBodyPos);
    vec3 nB = normalize(transpose(uBodyToView) * normal);
    iblIrradiance += skyIrradiance(upB, nB, uSunDirBody) + uNightAmbient;
  }
`;

/** `bed`: the earth ribbon — dirt roads, and the soil every paved one lies in; else the stones, thinning out over it */
function makeRoadMaterial(shared: Record<string, IUniform>, bed: boolean): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.9, metalness: 0, transparent: true, depthWrite: false, side: DoubleSide });
  mat.onBeforeCompile = (shader) => {
    for (const k of Object.keys(shared)) shader.uniforms[k] = shared[k];
    Object.assign(shader.uniforms, SCAN_WALL_UNIFORMS, SCAN_GROUND_UNIFORMS);
    shader.vertexShader = shader.vertexShader
      .replace('#include <clipping_planes_pars_vertex>', `#include <clipping_planes_pars_vertex>\n${VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  // a ribbon draped on the full-detail ground near the camera rides over the smoother terrain of the coarser patches
  // farther out (full detail reaches ≥ ~110 m at every quality)
  transformed += normalize(position) * aLift * smoothstep(90.0, 150.0, length((modelViewMatrix * vec4(position, 1.0)).xyz));`)
      .replace('#include <project_vertex>', `#include <project_vertex>
  // pull toward the camera by a sliver of the distance: drawn over the terrain at any range, never floating
  mvPosition.xyz *= 0.9985;
  gl_Position = projectionMatrix * mvPosition;
  vRoad = aRoad;
  vLamp = aLamp;
  vEnd = aEnd;
  vBodyPos = position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${bed ? '#define ROAD_BED\n' : ''}${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_SURFACE}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rgh;')
      .replace('#include <normal_fragment_maps>', `{
    vec3 sx = dFdx(-vViewPosition); vec3 sy = dFdy(-vViewPosition);
    vec2 dh = vec2(dFdx(h * 0.02), dFdy(h * 0.02));
    vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 bn = abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2);
    float bl = length(bn);
    if (bl > 1e-20 && !isnan(bl)) normal = bn / bl;
  }`)
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FRAG_LAMPS}`)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FRAG_LIGHT}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${FRAG_AMBIENT}`);
  };
  mat.customProgramCacheKey = () => `genesis-road-v9${SCANS ? '-scan' : ''}-${bed ? 'bed' : 'top'}`;
  return mat;
}

/**
 * a ribbon with no vertices but the attributes a built one has (position, normal and the road's own): what a road mesh
 * holds before the first chain and after the last, so the program the load-time warm-up links is the one it draws with
 * (no index: Roads.update shows a ribbon only once it has one)
 */
/** one chain's built ribbon (vertex attributes, chain-local indices, normals) and its lamps */
interface ChainGeo {
  paved: boolean;
  p: Float32Array; n: Float32Array; a: Float32Array; l: Float32Array; e: Float32Array; f: Float32Array; i: Uint32Array;
  lamps: { kind: number; m: number[]; seed: number }[];
}

/** a chain's arrays, with its normals by three's computeVertexNormals over the chain alone (the same numbers as over
 * the whole ribbon: no two chains share a vertex, and each vertex sums its own triangles in the same order) */
function chainGeometry(g: { p: number[]; a: number[]; l: number[]; e: number[]; f: number[]; i: number[] }, paved: boolean, lamps: ChainGeo['lamps']): ChainGeo {
  const p = new Float32Array(g.p), i = new Uint32Array(g.i);
  let n: Float32Array = new Float32Array(p.length);
  if (i.length) {
    const bg = new BufferGeometry();
    bg.setAttribute('position', new Float32BufferAttribute(p, 3));
    bg.setIndex(new Uint32BufferAttribute(i, 1));
    bg.computeVertexNormals();
    n = bg.getAttribute('normal').array as Float32Array;
  }
  return { paved, p, n, a: new Float32Array(g.a), l: new Float32Array(g.l), e: new Float32Array(g.e), f: new Float32Array(g.f), i, lamps };
}

const _kf = new Float64Array(1);
const _ku = new Uint32Array(_kf.buffer);
/**
 * Everything a chain's ribbon reads, hashed (64 bits): its samples, wear and dense stretches, its dead ends, tier and
 * era, the footprints near it, and the ground (height, curvature, soil / sand / snow) and water of its cells and two
 * rings about them — every triangle a ribbon or lamp sample of the chain can fall in.
 */
function chainKey(pv: PlanetView, cells: number[], pts: number[], wr: number[], dense: boolean[], dead0: boolean, dead1: boolean, tier: number, era: number,
  foot: [number, number, number, number][], water: ArrayLike<number> | null): string {
  let h1 = 0x811c9dc5 | 0, h2 = 0x9747b28c | 0;
  const word = (w: number): void => {
    h1 = Math.imul(h1 ^ w, 0x01000193);
    h2 = Math.imul(h2 ^ w, 0x5bd1e995); h2 ^= h2 >>> 15;
  };
  const num = (x: number): void => { _kf[0] = x; word(_ku[0]); word(_ku[1]); };
  word(pts.length); word(cells.length);
  for (let k = 0; k < pts.length; k++) num(pts[k]);
  for (let k = 0; k < wr.length; k++) num(wr[k]);
  let m = 0;
  for (let k = 0; k < dense.length; k++) { m = (m << 1) | (dense[k] ? 1 : 0); if ((k & 31) === 31) { word(m); m = 0; } }
  word(m);
  word((dead0 ? 1 : 0) | (dead1 ? 2 : 0)); num(tier); num(era);
  word(foot.length);
  for (const f of foot) { num(f[0]); num(f[1]); num(f[2]); num(f[3]); }
  const g = pv.ground, grid = pv.grid, ns = grid.nbrStart, nb = grid.nbr;
  const ring = new Set<number>(cells);
  for (let r = 0; r < 2; r++) {
    for (const c of [...ring]) for (let k = ns[c]; k < ns[c + 1]; k++) ring.add(nb[k]);
  }
  const gr = g.grad ?? null;
  for (const c of ring) {
    word(c);
    num(g.surface[c]); num(g.soil[c]); num(g.sand[c]); num(g.snow[c]);
    if (gr) { num(gr[c * 4]); num(gr[c * 4 + 1]); num(gr[c * 4 + 2]); num(gr[c * 4 + 3]); }
    if (water) num(water[c]);
  }
  return `${h1 >>> 0}:${h2 >>> 0}:${pts.length}`;
}

export function emptyRibbon(): BufferGeometry {
  const bg = new BufferGeometry();
  bg.setAttribute('position', new Float32BufferAttribute([], 3));
  bg.setAttribute('normal', new Float32BufferAttribute([], 3));
  bg.setAttribute('aRoad', new Float32BufferAttribute([], 4));
  bg.setAttribute('aLamp', new Float32BufferAttribute([], 1));
  bg.setAttribute('aEnd', new Float32BufferAttribute([], 1));
  bg.setAttribute('aLift', new Float32BufferAttribute([], 1));
  return bg;
}

/** lamp posts cast sun shadows within this distance of the camera (m) */
const SHADOW_POST_M = 70;

export class Roads {
  /** (tests: off = every chain tests every footprint / every chain is rebuilt, as before session 5) */
  static localFootprints = true;
  static keepChains = true;
  readonly group = new Group();
  private dirt: Mesh;
  private paved: Mesh;
  private lastCam: [number, number, number] = [1e9, 0, 0];
  private stamp = '';
  private builtAt = -1e9;
  enabled = true;
  stats = { chains: 0, verts: 0, lamps: 0, rebuiltChains: 0 };
  /** PERF (session 5): each chain's built ribbon by everything it reads (chainKey); kept while it is still drawn */
  private chainCache = new Map<string, ChainGeo>();
  /** street lamps as light sources (the nearest become point lights at night) */
  lampLights: LightSource[] = [];
  lampVersion = 0;
  private lampMat: MeshStandardMaterial;
  private lampDepth: ShaderMaterial;
  /** lamp posts per light kind (index kind − 2) */
  private posts: { mesh: InstancedMesh; state: InstancedBufferAttribute; info: InstancedBufferAttribute; cap: number; geo: BufferGeometry; head: [number, number, number] }[] = [];
  /**
   * the posts' shadow casters: the far mesh of the posts within SHADOW_POST_M of the camera only (every post of a city
   * in every cascade at full detail was ~70 k triangles a frame for shadows a few pixels wide); the posts drawn in
   * colour never cast
   */
  private shadowPosts: Roads['posts'] = [];
  private lampsAll: { kind: number; m: number[]; seed: number }[] = [];
  private shadowCam: [number, number, number] = [1e9, 1e9, 1e9];
  private castShadows = false;
  /** hysteresis: the cells the drawn ways ran through last time, and the road field as the extraction sees it */
  private wasRoad = new Set<number>();
  private roadBuf: Float32Array | null = null;

  constructor(shared: Record<string, IUniform>) {
    this.group.name = 'roads';
    this.group.matrixAutoUpdate = false;
    // (hidden ribbons with the real geometry's attribute set, empty: a program's key holds whether the geometry has
    // normals, so a bare BufferGeometry made Renderer.warmUp link another program than the first road draws — the
    // first road a village laid linked 4 programs mid-play, macfix r2)
    this.dirt = new Mesh(emptyRibbon(), makeRoadMaterial(shared, true));
    this.paved = new Mesh(emptyRibbon(), makeRoadMaterial(shared, false));
    for (const m of [this.dirt, this.paved]) { m.frustumCulled = false; m.matrixAutoUpdate = false; m.visible = false; this.group.add(m); }
    this.dirt.renderOrder = 1;
    this.paved.renderOrder = 1.1; // (over its own bed)
    this.lampMat = makeBuildingMaterial(shared);
    this.lampDepth = makeBuildingDepthMaterial(shared);
    for (let kind = 2; kind <= 4; kind++) {
      const { geo, head } = lampPostMesh(kind, 0);
      this.posts.push(this.makePosts(geo, 64, head));
      const far = lampPostMesh(kind, 1);
      this.shadowPosts.push(this.makePosts(far.geo, 32, far.head, true));
    }
  }

  private makePosts(geo: BufferGeometry, cap: number, head: [number, number, number], shadowOnly = false): Roads['posts'][number] {
    const state = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    const info = new InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    state.setUsage(DynamicDrawUsage);
    info.setUsage(DynamicDrawUsage);
    geo.setAttribute('iState', state);
    geo.setAttribute('iInfo', info);
    const mesh = new InstancedMesh(geo, this.lampMat, cap);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    if (shadowOnly) { if (this.castShadows) mesh.layers.set(1); else mesh.layers.disableAll(); }
    this.group.add(mesh);
    return { mesh, state, info, cap, geo, head };
  }

  setShadowCasting(on: boolean): void {
    if (on === this.castShadows) return;
    this.castShadows = on;
    for (const p of this.shadowPosts) { if (on) p.mesh.layers.set(1); else p.mesh.layers.disableAll(); }
  }

  /** the shadow pass draws the posts with the building depth material */
  swapDepth(depth: boolean): void {
    for (const p of this.posts) p.mesh.material = depth ? this.lampDepth : this.lampMat;
    for (const p of this.shadowPosts) p.mesh.material = depth ? this.lampDepth : this.lampMat;
  }

  update(pv: PlanetView, camX: number, camY: number, camZ: number, buildings: Buildings): void {
    this.group.visible = this.enabled;
    if (!this.enabled) return;
    // (`?freeze=1`, ROADMAP step 2) frozen: no ribbon / lamp rebuilds
    if (FREEZE.active) return;
    const road = pv.fields.get('road');
    const R = pv.params.radius;
    const rc = Math.hypot(camX, camY, camZ);
    const alt = rc - R - Math.max(0, pv.maxSurface * 0.5);
    // out of range (or no roads): nothing drawn, and the next approach rebuilds
    const off = !road || alt > RANGE * 1.4;
    for (const p of this.posts) if (off) p.mesh.visible = false; else p.mesh.visible = p.mesh.count > 0;
    if (off) { for (const p of this.shadowPosts) p.mesh.visible = false; }
    else if (Math.hypot(camX - this.shadowCam[0], camY - this.shadowCam[1], camZ - this.shadowCam[2]) > 8) this.placeShadowPosts(camX, camY, camZ);
    if (off || !road) { this.dirt.visible = this.paved.visible = false; this.stamp = ''; if (this.lampLights.length) { this.lampLights = []; this.lampVersion++; } return; }
    this.dirt.visible = this.dirt.geometry.index !== null && this.dirt.geometry.drawRange.count > 0;
    this.paved.visible = this.paved.geometry.index !== null && this.paved.geometry.drawRange.count > 0;
    const fieldStamp = `${pv.fieldVersion.get('road') ?? 0}|${pv.fieldVersion.get('surface') ?? 0}|${pv.settlements.length}|${townStamp(pv, camX / rc, camY / rc, camZ / rc, RANGE / R)}`;
    const stamp = `${fieldStamp}|${buildings.layoutVersion}`;
    const moved = Math.hypot(camX - this.lastCam[0], camY - this.lastCam[1], camZ - this.lastCam[2]);
    if (stamp === this.stamp && moved < 120) return;
    // a living settlement lays out new building sites every few seconds: those alone re-route at most every 2.5 s
    const now = performance.now();
    if (this.stamp.startsWith(`${fieldStamp}|`) && moved < 120 && now - this.builtAt < 2500) return;
    this.builtAt = now;
    this.stamp = stamp;
    this.lastCam = [camX, camY, camZ];
    const dx = camX / rc, dy = camY / rc, dz = camZ / rc;
    const cells = pv.grid.cellsWithin(dx, dy, dz, RANGE / R).slice();
    // a way already drawn stays drawn until its wear falls a margin below the threshold: wear flickering about it
    // (a fire, a hard winter) broke streets into floating strips
    const buf = this.roadBuf && this.roadBuf.length === road.length ? this.roadBuf : (this.roadBuf = new Float32Array(road.length));
    for (const c of cells) buf[c] = this.wasRoad.has(c) ? Math.min(1, road[c] + TRAIL_HOLD) : road[c];
    const worn = extractRoads(pv.grid, buf, cells, R, TRAIL, 2);
    this.wasRoad.clear();
    for (const ch of worn) for (const c of ch.cells) this.wasRoad.add(c);
    // (stage 1 TOWN) inside a town its own ways are drawn (render/life/townways.ts); the roads of the field, which run
    // from cell centre to cell centre, are cut where the town begins and joined to them
    const own = townChains(pv, camX / rc, camY / rc, camZ / rc, RANGE / R);
    const chains: WayChain[] = own.length ? [...joinTowns(pv, worn, own), ...own] : worn;
    // the era a chain is paved by: the nearest settlement within reach
    let chainEra = -1;
    const tierAt = (ux: number, uy: number, uz: number): number => {
      let best = -1, bd = 900 / R;
      for (const s of pv.settlements) {
        const d = Math.acos(Math.min(1, ux * s.pos[0] + uy * s.pos[1] + uz * s.pos[2]));
        if (d < bd) { bd = d; best = eraIndex(s.era); }
      }
      chainEra = best;
      // stone- and fire-age peoples (and ways nobody lives by) wear footpaths; roads come with the clay age's carts
      return best < 0 ? 0 : paveTier(best) + (best >= 9 ? 1 : 0);
    };
    // houses near a point (lamps light the streets that have houses beside them)
    const housed = (x: number, y: number, z: number, r: number): boolean => {
      for (const f of curFoot) {
        const ddx = x - f[0], ddy = y - f[1], ddz = z - f[2];
        if (ddx * ddx + ddy * ddy + ddz * ddz < (r + f[3]) * (r + f[3])) return true;
      }
      return false;
    };
    const lamps: { kind: number; m: number[]; seed: number }[] = [];
    const foot = buildings.footprints();
    // PERF (session 5): each chain tests only the footprints near it (the same answers: a farther one can never pass
    // the distance tests below), and its built ribbon is kept while nothing it reads changes (chainKey)
    let curFoot: [number, number, number, number][] = foot;
    const footDir = new Float64Array(foot.length * 3);
    for (let k = 0; k < foot.length; k++) {
      const f = foot[k], l = Math.hypot(f[0], f[1], f[2]) || 1;
      footDir[k * 3] = f[0] / l; footDir[k * 3 + 1] = f[1] / l; footDir[k * 3 + 2] = f[2] / l;
    }
    const inside = (x: number, y: number, z: number): boolean => {
      for (const f of curFoot) {
        const ddx = x - f[0], ddy = y - f[1], ddz = z - f[2];
        if (ddx * ddx + ddy * ddy + ddz * ddz < f[3] * f[3]) return true;
      }
      return false;
    };
    const chainsDirt: ChainGeo[] = [], chainsPaved: ChainGeo[] = [];
    const nextCache = new Map<string, ChainGeo>();
    let rebuilt = 0;
    const waterF = pv.fields.get('water') ?? null;
    // dead ends: a chain end no other chain meets (junction ends run on into the next chain)
    const ends = new Map<number, number>();
    for (const ch of chains) if (!ch.loop && !ch.ends && ch.cells.length) for (const c of [ch.cells[0], ch.cells[ch.cells.length - 1]]) ends.set(c, (ends.get(c) ?? 0) + 1);
    // the highest of the ground under a ribbon vertex and half-way to its neighbours (detail relief between the
    // samples poked through the paving), plus a few centimetres
    const groundMax = (px: number, py: number, pz: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number): number => {
      let g = groundHeight(pv.ground, px, py, pz);
      for (const [qx, qy, qz] of [[ax, ay, az], [bx, by, bz]]) {
        let mx = (px + qx) * 0.5, my = (py + qy) * 0.5, mz = (pz + qz) * 0.5;
        const ml = Math.hypot(mx, my, mz) || 1;
        mx /= ml; my /= ml; mz /= ml;
        g = Math.max(g, groundHeight(pv.ground, mx, my, mz));
      }
      return g;
    };
    // near the camera the ribbon is resampled every DENSE_STEP m (along, and across a wide street) and draped on the
    // ground itself: the 2 m samples lifted over the highest ground about them floated it ~0.2–0.3 m over the hollows
    // of the 3 m detail relief, and a see-through footpath hung over the feet of everyone walking it veiled their
    // shins and hems in a pale haze
    const gCam = groundHeight(pv.ground, dx, dy, dz);
    const vCam = rc - gCam;
    const nearCam = (x: number, y: number, z: number): boolean => {
      const l = Math.hypot(x, y, z) || 1;
      const h = Math.acos(Math.min(1, (x * dx + y * dy + z * dz) / l)) * gCam;
      return h * h + vCam * vCam < NEAR_DENSE * NEAR_DENSE;
    };
    type Row = { skip: boolean; dense: boolean; u: number[]; g: number[]; along: number; tier: number; wear: number; lamp: number; end: number };
    for (const ch of chains) {
      const ns = ch.pts.length / 3;
      if (ns < 2) continue;
      // the chain's samples, with the stretches near the camera subdivided
      const pts: number[] = [], wr: number[] = [], dense: boolean[] = [];
      for (let i = 0; i < ns; i++) {
        const x1 = ch.pts[i * 3], y1 = ch.pts[i * 3 + 1], z1 = ch.pts[i * 3 + 2];
        if (i > 0) {
          const x0 = ch.pts[(i - 1) * 3], y0 = ch.pts[(i - 1) * 3 + 1], z0 = ch.pts[(i - 1) * 3 + 2];
          if (nearCam((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5)) {
            dense[dense.length - 1] = true;
            const k = Math.ceil((Math.hypot(x1 - x0, y1 - y0, z1 - z0) * R) / DENSE_STEP);
            for (let s = 1; s < k; s++) {
              const t = s / k;
              const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, z = z0 + (z1 - z0) * t;
              const l = Math.hypot(x, y, z) || 1;
              pts.push(x / l, y / l, z / l);
              wr.push(ch.wear[i - 1] + (ch.wear[i] - ch.wear[i - 1]) * t);
              dense.push(true);
            }
            pts.push(x1, y1, z1);
            wr.push(ch.wear[i]);
            dense.push(true);
            continue;
          }
        }
        pts.push(x1, y1, z1);
        wr.push(ch.wear[i]);
        dense.push(false);
      }
      const np = pts.length / 3;
      let total = 0;
      for (let i = 1; i < np; i++) total += Math.hypot(pts[i * 3] - pts[(i - 1) * 3], pts[i * 3 + 1] - pts[(i - 1) * 3 + 1], pts[i * 3 + 2] - pts[(i - 1) * 3 + 2]) * R;
      const dead0 = ch.ends ? ch.ends[0] : !ch.loop && ends.get(ch.cells[0]) === 1, dead1 = ch.ends ? ch.ends[1] : !ch.loop && ends.get(ch.cells[ch.cells.length - 1]) === 1;
      const mid = Math.floor(np / 2);
      const tier = tierAt(pts[mid * 3], pts[mid * 3 + 1], pts[mid * 3 + 2]);
      // the footprints near the chain: within its cap (centre + angular radius) and a generous margin of the 26 m
      // lamp-house test and the footprint's own radius (an angle θ apart stand at least 0.9R·θ·2/π apart)
      {
        let cx = 0, cy = 0, cz = 0;
        for (let i = 0; i < np; i++) { cx += pts[i * 3]; cy += pts[i * 3 + 1]; cz += pts[i * 3 + 2]; }
        const cl = Math.hypot(cx, cy, cz) || 1;
        cx /= cl; cy /= cl; cz /= cl;
        let cosMin = 1;
        for (let i = 0; i < np; i++) cosMin = Math.min(cosMin, pts[i * 3] * cx + pts[i * 3 + 1] * cy + pts[i * 3 + 2] * cz);
        const aR = Math.acos(Math.max(-1, Math.min(1, cosMin)));
        curFoot = Roads.localFootprints ? [] : foot;
        for (let k = 0; Roads.localFootprints && k < foot.length; k++) {
          const f = foot[k];
          const lim = aR + (1.6 * (26 + f[3] + 20)) / (0.9 * R);
          const cs = footDir[k * 3] * cx + footDir[k * 3 + 1] * cy + footDir[k * 3 + 2] * cz;
          if (lim >= Math.PI || cs >= Math.cos(lim)) curFoot.push(f);
        }
      }
      const disc = ch.place ?? 0;
      const key = `${disc}|` + chainKey(pv, ch.cells, pts, wr, dense, dead0, dead1, tier, chainEra, curFoot, waterF);
      const kept = Roads.keepChains ? this.chainCache.get(key) : undefined;
      if (kept) {
        nextCache.set(key, kept);
        chainsDirt.push(kept);
        if (kept.paved) chainsPaved.push(kept);
        for (const l of kept.lamps) lamps.push(l);
        continue;
      }
      rebuilt++;
      const out = { p: [] as number[], n: [] as number[], a: [] as number[], l: [] as number[], e: [] as number[], f: [] as number[], i: [] as number[] };
      const lampsAt = lamps.length;
      // street lamps from the medieval era (oil lanterns), gas with steam, electric after
      const lampKind = chainEra >= 6 ? lightKindForEra(chainEra) : 0;
      const spacing = LAMP[lampKind]?.spacing ?? 1e9;
      // a wide street resampled near the camera gets more columns (~0.75 m apart instead of up to 1.5 m)
      let wMax = 0, anyDense = false;
      for (let i = 0; i < np; i++) {
        const th = tier === 1 && wr[i] < 0.5 ? 0 : tier;
        wMax = Math.max(wMax, th === 0 ? trailWidth(wr[i]) : roadWidth(wr[i]));
        if (dense[i]) anyDense = true;
      }
      const ACROSS = disc ? columns(disc, anyDense) : anyDense && wMax > 2.4 ? ACROSS_WIDE : ACROSS_NARROW;
      const nc = ACROSS.length;
      let along = 0;
      let nextLamp = 0.5 * spacing, lampN = 0;
      const rows: Row[] = [];
      for (let i = 0; i < np; i++) {
        const ux = pts[i * 3], uy = pts[i * 3 + 1], uz = pts[i * 3 + 2];
        const j = Math.min(np - 1, i + 1), k = Math.max(0, i - 1);
        let tx = pts[j * 3] - pts[k * 3], ty = pts[j * 3 + 1] - pts[k * 3 + 1], tz = pts[j * 3 + 2] - pts[k * 3 + 2];
        const td = tx * ux + ty * uy + tz * uz;
        tx -= ux * td; ty -= uy * td; tz -= uz * td;
        const tl = Math.hypot(tx, ty, tz) || 1;
        tx /= tl; ty /= tl; tz /= tl;
        // side = up × tangent
        const sx = uy * tz - uz * ty, sy = uz * tx - ux * tz, sz = ux * ty - uy * tx;
        if (i > 0) along += Math.hypot(ux - pts[(i - 1) * 3], uy - pts[(i - 1) * 3 + 1], uz - pts[(i - 1) * 3 + 2]) * R;
        const wear = wr[i];
        // below a road's threshold, a road-era settlement's way is still only a path
        const tierHere = tier === 1 && wear < 0.5 ? 0 : tier;
        // a dead end narrows to a rounded tip over its last metres
        const endDist = Math.min(dead0 ? along : 1e3, dead1 ? total - along : 1e3);
        const tt = Math.min(1, endDist / 2.5);
        // (an open place is a disc: each row as wide as the circle there)
        const half = disc ? Math.max(0.3, Math.sqrt(Math.max(0, along * (2 * disc - along)))) : (tierHere === 0 ? trailWidth(wear) : roadWidth(wear)) * 0.5 * (0.45 + 0.55 * tt * tt * (3 - 2 * tt));
        const g0 = groundHeight(pv.ground, ux, uy, uz);
        // the lamp kind here: only where houses line the street
        const lampHere = disc ? -half : lampKind && housed(ux * g0, uy * g0, uz * g0, 26) ? lampKind : 0;
        while (lampKind && along >= nextLamp) {
          const side = lampN % 2 === 0 ? 1 : -1;
          const off = (half + 0.45) * side;
          let lx = ux + (sx * off) / R, ly = uy + (sy * off) / R, lz = uz + (sz * off) / R;
          const ll = Math.hypot(lx, ly, lz);
          lx /= ll; ly /= ll; lz /= ll;
          const gl = groundHeight(pv.ground, lx, ly, lz);
          if (lampHere > 0 && !inside(lx * gl, ly * gl, lz * gl)) {
            // local frame: Y up, +Z toward the road (−side), X = Y × Z
            const zx = -sx * side, zy = -sy * side, zz = -sz * side;
            const xx = ly * zz - lz * zy, xy = lz * zx - lx * zz, xz = lx * zy - ly * zx;
            lamps.push({ kind: lampKind, m: [xx, xy, xz, lx, ly, lz, zx, zy, zz, lx * gl, ly * gl, lz * gl], seed: (lampN * 0.618 + along * 0.013) % 1 });
          }
          lampN++;
          nextLamp += spacing;
        }
        // no ribbon under a building, nor through standing water (a road ran on under a pool, its caustics over it)
        // (judged on the nearest cell: an interpolated sample picks up the sea next to every coastal street)
        const row: Row = { skip: false, dense: dense[i], u: [], g: [], along, tier: tierHere, wear, lamp: lampHere, end: Math.min(endDist, 50) };
        rows.push(row);
        if ((!disc && inside(ux * g0, uy * g0, uz * g0)) || (waterF && waterF[pv.grid.nearestCell(ux, uy, uz)] > 0.25)) { row.skip = true; continue; }
        // the along-neighbours (half a step either way bounds the relief between coarse ribbon rows)
        const ip = Math.max(0, i - 1), inx = Math.min(np - 1, i + 1);
        for (const a of ACROSS) {
          const off = (a * half) / R;
          let px = ux + sx * off, py = uy + sy * off, pz = uz + sz * off;
          const pl = Math.hypot(px, py, pz);
          px /= pl; py /= pl; pz /= pl;
          row.u.push(px, py, pz);
          // dense: the ground right here (the chord errors are added below); coarse: the highest ground about the vertex
          row.g.push(dense[i] ? groundHeight(pv.ground, px, py, pz) : groundMax(px, py, pz, pts[ip * 3] + sx * off, pts[ip * 3 + 1] + sy * off, pts[ip * 3 + 2] + sz * off,
            pts[inx * 3] + sx * off, pts[inx * 3 + 1] + sy * off, pts[inx * 3 + 2] + sz * off));
        }
      }
      // dense rows: where the ground between two rows rises above the straight ribbon between them (a crest of the
      // detail relief), both rows are raised by that much; and the far lift (aLift, applied by the vertex shader beyond
      // ~90 m, where the terrain patches drop the 3 m relief) is the rise of the ground about the vertex
      const chord: number[][] = [];
      for (let i = 0; i + 1 < rows.length; i++) {
        const r0 = rows[i], r1 = rows[i + 1];
        const e: number[] = [];
        if (r0.dense && r1.dense && !r0.skip && !r1.skip) {
          for (let c = 0; c < nc; c++) {
            let mx = r0.u[c * 3] + r1.u[c * 3], my = r0.u[c * 3 + 1] + r1.u[c * 3 + 1], mz = r0.u[c * 3 + 2] + r1.u[c * 3 + 2];
            const ml = Math.hypot(mx, my, mz) || 1;
            mx /= ml; my /= ml; mz /= ml;
            e.push(Math.max(0, groundHeight(pv.ground, mx, my, mz) - 0.5 * (r0.g[c] + r1.g[c])));
          }
        }
        chord.push(e);
      }
      let prevRow = -1;
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        if (row.skip) { prevRow = -1; continue; }
        const base = out.p.length / 3;
        const pr = i > 0 && !rows[i - 1].skip ? rows[i - 1] : null, nx = i + 1 < rows.length && !rows[i + 1].skip ? rows[i + 1] : null;
        for (let c = 0; c < nc; c++) {
          const a = ACROSS[c];
          let lift = 0, far = 0;
          if (row.dense) {
            lift = Math.max(chord[i - 1]?.[c] ?? 0, chord[i]?.[c] ?? 0);
            // (an open place is as wide as a field: the ground between two columns is asked too, or tufts of meadow
            // came up through the paving)
            if (disc) {
              let up = 0;
              for (const q of [c - 1, c]) {
                if (q < 0 || q + 1 >= nc) continue;
                let mx = row.u[q * 3] + row.u[q * 3 + 3], my = row.u[q * 3 + 1] + row.u[q * 3 + 4], mz = row.u[q * 3 + 2] + row.u[q * 3 + 5];
                const ml = Math.hypot(mx, my, mz) || 1;
                mx /= ml; my /= ml; mz /= ml;
                up = Math.max(up, groundHeight(pv.ground, mx, my, mz) - 0.5 * (row.g[q] + row.g[q + 1]));
              }
              lift += up + 0.04;
            }
            let gm = row.g[c];
            const c0 = Math.max(0, c - 1), c1 = Math.min(nc - 1, c + 1);
            for (let cc = c0; cc <= c1; cc++) {
              gm = Math.max(gm, row.g[cc]);
              if (pr) gm = Math.max(gm, pr.g[cc]);
              if (nx) gm = Math.max(gm, nx.g[cc]);
            }
            far = Math.max(0, gm - row.g[c] - lift);
          }
          // a cambered road: the crown a few cm higher than the shoulders
          const g = row.g[c] + lift + 0.04 + Math.max(0, 1 - a * a) * (row.tier >= 2 ? 0.06 : 0.02);
          out.p.push(row.u[c * 3] * g, row.u[c * 3 + 1] * g, row.u[c * 3 + 2] * g);
          out.a.push(row.along, a, row.tier, row.wear);
          out.l.push(row.lamp);
          out.e.push(row.end);
          out.f.push(far);
        }
        if (prevRow >= 0) {
          for (let c = 0; c < nc - 1; c++) {
            const a0 = prevRow + c, a1 = prevRow + c + 1, b0 = base + c, b1 = base + c + 1;
            out.i.push(a0, b0, b1, a0, b1, a1);
          }
        }
        prevRow = base;
      }
      const co = chainGeometry(out, tier >= 2, lamps.slice(lampsAt));
      nextCache.set(key, co);
      chainsDirt.push(co); // (a paved chain's bed is drawn there)
      if (co.paved) chainsPaved.push(co);
    }
    this.chainCache = nextCache;
    this.stats.rebuiltChains = rebuilt;
    const put = (m: Mesh, list: ChainGeo[]) => {
      let nv = 0, ni = 0;
      for (const c of list) { nv += c.p.length / 3; ni += c.i.length; }
      // PERF F18 (session 8): the ribbon's buffers are KEPT and refilled (capacity in powers of two, the draw bounded
      // by the draw range) — a rebuild every ~120 m of camera travel made seven new GPU buffers of new sizes per
      // ribbon, fresh Metal allocations on a Mac (upload.ts putGrowable). Same vertices, same draw.
      const bg = m.geometry as BufferGeometry;
      if (ni) {
        const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), A = new Float32Array(nv * 4), L = new Float32Array(nv), E = new Float32Array(nv), F = new Float32Array(nv);
        const I = new Uint32Array(ni);
        let v = 0, k = 0;
        for (const c of list) {
          P.set(c.p, v * 3); N.set(c.n, v * 3); A.set(c.a, v * 4); L.set(c.l, v); E.set(c.e, v); F.set(c.f, v);
          for (let j = 0; j < c.i.length; j++) I[k + j] = c.i[j] + v;
          v += c.p.length / 3; k += c.i.length;
        }
        putGrowable(bg, 'position', P, 3);
        putGrowable(bg, 'aRoad', A, 4);
        putGrowable(bg, 'aLamp', L, 1);
        putGrowable(bg, 'aEnd', E, 1);
        putGrowable(bg, 'aLift', F, 1);
        putGrowable(bg, 'index', I, 1);
        // the ribbon's own normals (it follows the slopes), wound upward: per chain (chainGeometry; chains share no
        // vertex, so these are exactly the normals of the whole ribbon)
        putGrowable(bg, 'normal', N, 3);
      }
      bg.setDrawRange(0, ni);
      m.visible = ni > 0;
    };
    put(this.dirt, chainsDirt);
    put(this.paved, chainsPaved);
    this.placeLamps(lamps);
    this.stats.chains = chains.length;
    let verts = 0;
    for (const c of [...chainsDirt, ...chainsPaved]) verts += c.p.length / 3;
    this.stats.verts = verts;
  }

  /** the shadow casters: the posts near the camera */
  private placeShadowPosts(camX: number, camY: number, camZ: number): void {
    this.shadowCam = [camX, camY, camZ];
    const counts = [0, 0, 0];
    const near = this.lampsAll.filter((l) => Math.hypot(l.m[9] - camX, l.m[10] - camY, l.m[11] - camZ) < SHADOW_POST_M);
    for (const l of near) counts[l.kind - 2]++;
    for (let k = 0; k < 3; k++) {
      let p = this.shadowPosts[k];
      if (counts[k] > p.cap) {
        let cap = p.cap;
        while (cap < counts[k]) cap *= 2;
        this.group.remove(p.mesh);
        p.mesh.dispose();
        p = this.shadowPosts[k] = this.makePosts(p.geo, cap, p.head, true);
      }
      p.mesh.count = 0;
    }
    for (const l of near) {
      const p = this.shadowPosts[l.kind - 2];
      const i = p.mesh.count++;
      const m = l.m;
      _mat.set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1);
      p.mesh.setMatrixAt(i, _mat);
      p.state.setXYZW(i, 1, 0, 128, l.kind * 256 + 255);
      p.info.setXYZW(i, 7, 0.3, 0.3, l.seed);
    }
    for (const p of this.shadowPosts) {
      p.mesh.visible = p.mesh.count > 0;
      uploadPrefix(p.mesh.instanceMatrix, p.mesh.count);
      uploadPrefix(p.state, p.mesh.count);
      uploadPrefix(p.info, p.mesh.count);
    }
  }

  private placeLamps(lamps: { kind: number; m: number[]; seed: number }[]): void {
    this.lampsAll = lamps;
    this.shadowCam = [1e9, 1e9, 1e9];
    const counts = [0, 0, 0];
    for (const l of lamps) counts[l.kind - 2]++;
    for (let k = 0; k < 3; k++) {
      let p = this.posts[k];
      if (counts[k] > p.cap) {
        let cap = p.cap;
        while (cap < counts[k]) cap *= 2;
        this.group.remove(p.mesh);
        p.mesh.dispose();
        p = this.posts[k] = this.makePosts(p.geo, cap, p.head);
      }
      p.mesh.count = 0;
    }
    this.lampLights = [];
    for (const l of lamps) {
      const p = this.posts[l.kind - 2];
      const i = p.mesh.count++;
      const m = l.m;
      _mat.set(m[0], m[3], m[6], m[9], m[1], m[4], m[7], m[10], m[2], m[5], m[8], m[11], 0, 0, 0, 1);
      p.mesh.setMatrixAt(i, _mat);
      // iState: complete, intact, lit, light kind at full level; iInfo: height, half extents, seed
      p.state.setXYZW(i, 1, 0, 128, l.kind * 256 + 255);
      p.info.setXYZW(i, 7, 0.3, 0.3, l.seed);
      const h = p.head;
      this.lampLights.push({ x: m[9] + m[3] * h[1] + m[6] * h[2], y: m[10] + m[4] * h[1] + m[7] * h[2], z: m[11] + m[5] * h[1] + m[8] * h[2], kind: 12, power: l.kind === 4 ? 1.6 : l.kind === 3 ? 1.0 : 0.6, seed: l.seed });
    }
    for (const p of this.posts) {
      p.mesh.visible = p.mesh.count > 0;
      uploadPrefix(p.mesh.instanceMatrix, p.mesh.count);
      uploadPrefix(p.state, p.mesh.count);
      uploadPrefix(p.info, p.mesh.count);
    }
    this.stats.lamps = lamps.length;
    this.lampVersion++;
  }

  dispose(): void {
    for (const m of [this.dirt, this.paved]) { m.geometry.dispose(); (m.material as MeshStandardMaterial).dispose(); }
    for (const p of [...this.posts, ...this.shadowPosts]) { p.geo.dispose(); p.mesh.dispose(); }
    this.lampMat.dispose();
    this.lampDepth.dispose();
  }
}
