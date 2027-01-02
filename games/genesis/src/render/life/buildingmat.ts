// GENESIS — the building material (CONTRACT.md §15.6, §15.7): MeshStandardMaterial + onBeforeCompile for the kit
// meshes of render/gen/buildinggen.ts, instanced per variant.
//
// Surfaces are procedural, laid out in the per-face uv (metres) the kit bakes: ashlar, fieldstone, brick and mudbrick
// courses with mortar, planks, logs, wattle-and-daub with exposed weave, thatch courses with strands, pantiles,
// slate, shingles, hide with stitching, woven cloth with stripes, corrugated metal, concrete formwork, chitin plates,
// ice blocks — each with per-element tone, a height for bump shading, roughness, and a pixel-footprint fade so
// nothing shimmers from afar. Walls get ground splash and rain streaks.
//
// Per instance (iState = progress, damage, flags, packed light; iInfo = height, half-width, half-depth, seed):
//   * construction: everything above a rising, slightly uneven course line is cut away, the newest course is fresh
//     and pale, the roof appears last (the scaffold is its own instanced mesh);
//   * damage chars the surfaces; ruins cut the walls to a jagged line and drop the roof, and the broken wall cores
//     (back faces) read as rubble;
//   * burning: embers glow and crawl in the charred cracks;
//   * night: glass glows by the settlement's light technology (hearth flicker → oil lamps → gas → electric), window by
//     window (some dark), forge / kiln mouths glow whenever the building works, beacons and mast lights shine.
// Lighting matches the vegetation / terrain: this planet's sun through the transmittance LUT, cascaded and cloud
// shadows, sky irradiance and sky reflections (windows mirror the sky by day), plus three's point lights (fires).

import { shadeCut } from '../shaders/shadecut.ts';
/** PERF s19 bisection `?bshade=` (shaders/shadecut.ts): nonoise novor fbm1 noshadow all */
const BSHADE = shadeCut('bshade');
import { BackSide, DoubleSide, FrontSide, MeshStandardMaterial, ShaderMaterial, type IUniform } from 'three';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { ATMO_PARS, SKY_LOOKUP } from '../shaders/atmosphere.glsl.ts';
import { CLOUD_DENSITY_GLSL } from '../sky/clouds.ts';
import { SHADOW_GLSL } from '../planet/lights.ts';
import { MARKET_EDGE } from '../gen/buildinggen.ts';
import { MOON_PARS, moonDirect } from '../shaders/moon.glsl.ts';
import { orthoDepth } from '../shaders/zcons.ts';
import { SCANS } from '../planet/scanground.ts';
import { SCAN_UNIFORMS } from '../gen/scans.ts';
import { SCAN_WALL_GLSL, SCAN_WALL_UNIFORMS } from './scanwall.ts';

/** instances per row of a batch's instance-data texture (render/life/bldbatch.ts): 3 texels each */
export const BLD_INST_PER_ROW = 128;

/**
 * Per-instance state: instanced attributes (InstancedMesh: the street-lamp posts) or, in a BatchedMesh (the buildings,
 * render/life/bldbatch.ts), three texels of the batch's instance-data texture read by the instance's batch id.
 *   iState: progress, damage, flags, light (kind*256 + level*255) · iInfo: height, half x, half z, seed
 *   iFade:  x: 1 − the LOD cross-fade f (f ≥ 0 keeps the pixels whose dither < f, f < 0 those whose dither ≥ 1 + f;
 *           a mesh without the attribute reads 0: whole); yz: ground slope
 */
const INST_PARS = /* glsl */ `
#ifdef USE_BATCHING
uniform highp sampler2D uBldInst;
vec4 bldInst(int k) {
  int id = int(getIndirectIndex(gl_DrawID) + 0.5);
  return texelFetch(uBldInst, ivec2(3 * (id % ${BLD_INST_PER_ROW}) + k, id / ${BLD_INST_PER_ROW}), 0);
}
#define I_STATE bldInst(0)
#define I_INFO bldInst(1)
#define I_FADE (bldInst(2).xyz)
#define I_MATRIX batchingMatrix
#else
attribute vec4 iState;
attribute vec4 iInfo;
attribute vec3 iFade;
#define I_STATE iState
#define I_INFO iInfo
#define I_FADE iFade
#define I_MATRIX instanceMatrix
#endif
`;

const VERT_PARS = /* glsl */ `
attribute vec4 aKit;
${INST_PARS}
uniform float uTime;
varying float vFade;
varying vec3 vBodyPos;
varying vec3 vLocal;
varying vec2 vKUv;
varying vec4 vKit;
varying vec4 vState;
varying vec4 vInfo;
`;

/**
 * A boat's sail (PART.cloth, buildinggen lugRig): its belly is its local X, so scaling X breathes the cloth in the
 * gusts (luff, yard and boom have none and stay put) with a ripple running aft and up; the instance's seed sets the
 * tack (which side the belly fills to). Real time (uTime), like the windmill: the wind does not stop with the sim.
 */
const CLOTH_GLSL = /* glsl */ `
float clothTack(float seed) { return fract(seed * 7.31) > 0.5 ? 1.0 : -1.0; }
float clothBreath(vec3 p, float seed) {
  float ph = uTime * 2.2 + seed * 6.28 - p.z * 1.4 + p.y * 0.6;
  return 1.0 + 0.13 * sin(ph) + 0.05 * sin(ph * 2.7 + 1.3) + 0.08 * sin(uTime * 0.43 + seed * 3.0);
}
`;

/** windmill sails turn about the local Z axis through (0, uv.x); everything else is static */
const VERT_BEGIN = /* glsl */ `
  vec3 transformed = vec3(position);
  vec4 bInfo = I_INFO;
  vec3 bFade = I_FADE;
  // open works follow the ground's slope: a shear (verticals stay plumb)
  transformed.y += bFade.y * transformed.x + bFade.z * transformed.z;
  if (abs(aKit.y - 15.0) < 0.5) transformed.x *= clothTack(bInfo.w) * clothBreath(transformed, bInfo.w);
  if (abs(aKit.y - 9.0) < 0.5) {
    float a = uTime * 0.7 + bInfo.w * 6.28;
    float ca = cos(a), sa = sin(a);
    vec2 r = vec2(transformed.x, transformed.y - uv.x);
    transformed.xy = vec2(ca * r.x - sa * r.y, sa * r.x + ca * r.y + uv.x);
  }
`;

/**
 * Where a building under construction or in ruins has no fabric (true = discard). Shared by the colour material and the
 * shadow caster: the caster drew the whole intact building, so a ruin lay in the shadow of its fallen roof and its
 * broken walls were speckled with self-shadowing, and a rising house cast the shadow of the finished one.
 */
const CUT_GLSL = /* glsl */ `
// a ruined wall's broken height along it: two octaves of noise (no regular teeth: a row of near-identical triangles
// read as a paper crown), one or two deep breaches, one wall in five keeping its gable
float ruinProfile(float along, float wallId, float halfL, float wh, float small, float cseed, bool gable, float cH) {
  float jag = (vnoise(vec3(along * 0.55, wallId * 3.1, cseed * 5.0)) - 0.5) * 0.95 + (vnoise(vec3(along * 2.2, wallId * 1.7 + 4.0, cseed * 3.0)) - 0.5) * 0.4;
  float nb = gn_hash12(vec2(wallId + 11.0, cseed * 3.0));
  float breach = 1.0 - smoothstep(0.35, 1.1 + 0.6 * nb, abs(along - (nb - 0.5) * 1.5 * halfL));
  if (nb > 0.55) breach = max(breach, 1.0 - smoothstep(0.3, 0.8, abs(along + (nb - 0.5) * 1.1 * halfL - 0.35 * halfL)));
  float h = (mix(0.3, 1.5, wh) + jag) * small - breach * 0.85 * small;
  if (gable) h = max(h, cH * 0.78 - abs(along) * 0.95 + jag);
  return h;
}
bool bldCut(vec3 cp, float cprt, float cprog, float cdmg, bool cruin, float cH, vec2 cinf, float cseed, float croof, float csurf) {
  // construction: the walls rise course by course; the roof comes last
  if (cprog < 0.999) {
    // a ragged top: courses laid unevenly along each wall, not a cut by a plane
    float course = cH * 1.02 * clamp(cprog / 0.9, 0.0, 1.0) - 0.25 + 0.14 * gn_hash12(floor(cp.xz * 1.6) + 3.0)
      + 0.16 * vnoise(vec3(cp.x * 2.7, cp.z * 2.7, cseed * 3.0));
    if (cp.y > course || (croof > 0.5 && cprog < 0.92)) return true;
    // the openings stay raw holes until the walls are up: glass, frames, doors, shutters and sills go in last
    if (cprog < 0.9 && (abs(cprt - 2.0) < 0.5 || abs(cprt - 7.0) < 0.5 || abs(cprt - 3.0) < 0.5 || (abs(cprt - 6.0) < 0.5 && cp.y > 0.6))) return true;
  }
  // ruins: a collapse, not a cut-away. Each wall breaks off at its own height (0.3-1.5 m; a hut's ring of posts and
  // daub to knee height) with a ragged top, one wall in five keeps its gable; the roof is down (on the rubble heap) and
  // no beam, rafter or frame stands above the knee
  float broken = cruin ? 1.0 : smoothstep(0.62, 0.9, cdmg);
  if (broken > 0.0) {
    vec2 hxz = max(cinf, vec2(0.5));
    vec2 q = cp.xz / hxz;
    bool xSide = abs(q.x) > abs(q.y);
    float wallId = xSide ? (q.x > 0.0 ? 0.0 : 1.0) : (q.y > 0.0 ? 2.0 : 3.0);
    float along = xSide ? cp.z : cp.x;
    float halfL = xSide ? hxz.y : hxz.x;
    float wh = gn_hash12(vec2(wallId + 1.0, cseed * 7.0));
    float small = cH < 4.2 ? 0.45 : 1.0;
    bool gable = wh > 0.8 && !xSide && small > 0.5;
    // one broken top for every face of a wall (the inner face of a plank or stone wall is plaster: broken by its own
    // surface it stood above or below the outer face's boards and blocks — a fence of teeth along the top; and blocks
    // stepped course by course read as battlements): the wall's profile, a ragged run along it, and short pieces of
    // uneven length (~0.3–0.6 m) standing a little proud or short
    float seg = floor(along / 0.45 + 0.6 * vnoise(vec3(along * 0.7, wallId * 1.3, cseed * 11.0)));
    float ruinH = ruinProfile(along, wallId, halfL, wh, small, cseed, gable, cH)
      + (vnoise(vec3(along * 1.1, wallId * 2.3, cseed * 17.0)) - 0.5) * 0.4 * small
      + (gn_hash12(vec2(seg, wallId + cseed * 5.0)) - 0.5) * 0.16 * small;
    ruinH = mix(cH * 1.2, ruinH, broken);
    bool structural = cprt < 0.5 || abs(cprt - 4.0) < 0.5 || abs(cprt - 3.0) < 0.5;
    float outside = max(abs(q.x), abs(q.y));
    if (cp.y > ruinH || (croof > 0.5 && broken > 0.5) || (broken > 0.5 && !structural && cp.y > 0.45) || (broken > 0.5 && outside > 1.08 && cp.y > 0.3)) return true;
  }
  return false;
}
`;

const FRAG_PARS = /* glsl */ `
${NOISE_GLSL}
${CUT_GLSL}
${ATMO_PARS}
${SKY_LOOKUP}
${CLOUD_DENSITY_GLSL}
${SHADOW_GLSL}
${BSHADE.glsl}
uniform mat3 uBodyToView;
uniform vec3 uSunDirBody;
uniform vec3 uSunDirView;
${MOON_PARS}uniform samplerCube uCloudCov;
uniform vec2 uCloudShell;
uniform float uCloudOn;
uniform vec3 uNightAmbient;
uniform float uTime;
uniform float uBldDebug;  // dev: 1 no bump, 2 flat albedo + no bump, 3 back faces red
varying float vFade;
varying vec3 vBodyPos;
varying vec3 vLocal;
varying vec2 vKUv;
varying vec4 vKit;
varying vec4 vState;
varying vec4 vInfo;

float bCloudShadow(vec3 P, vec3 sunB) {
  if (uCloudOn < 0.5) return 1.0;
  float mid = 0.5 * (uCloudShell.x + uCloudShell.y);
  vec2 hit = raySphere(P, sunB, mid);
  if (hit.y < 0.0) return 1.0;
  vec3 q = P + sunB * hit.y;
  vec2 cs = texture(uCloudCov, normalize(q)).rg;
  return max(exp(-cloudDensityAt(q, 0.35, cs.x, cs.y, false) * (uCloudShell.y - uCloudShell.x) * 0.4), 0.3);
}

float aaK(float fw, float feature) { return 1.0 - smoothstep(0.15, 0.6, fw / feature); }
// a LINE of width w (m) — a joint, a seam, an overlap shadow — is drawn while it covers about a pixel or more; thinner
// than that it is replaced by its average darkening (point-sampled, sub-pixel lines alias into dark dashes, and their
// bump into black specks)
float aaL(float fw, float w) { return 1.0 - smoothstep(w * 0.3, w * 1.2, fw); }

// running-bond courses: returns 1 on the unit face, 0 in the joint (antialiased: the joint fades to its mean cover as
// it thins below a pixel; la = how much of the joint is still drawn, for the bump); id = per-unit hash
float courses(vec2 uv, vec2 size, float joint, float offset, float salt, float fw, out float id, out vec2 f, out float la) {
  vec2 p = uv / size;
  float row = floor(p.y);
  p.x += fract(row * offset);
  vec2 cell = floor(p);
  f = fract(p);
  id = gn_hash12(cell + vec2(salt * 17.0, salt * 3.0));
  vec2 e = min(f, 1.0 - f) * size;
  float m = smoothstep(0.0, joint, min(e.x, e.y));
  float cover = clamp(joint * (1.0 / size.x + 1.0 / size.y), 0.0, 0.5);
  la = aaL(fw, joint * 2.0);
  return mix(1.0 - cover, m, la);
}
// an overlap shadow along the bottom of each course (fraction w of the course height h): antialiased the same way
float overlapAA(float fy, float w, float h, float fw) { return mix(1.0 - w * 0.5, smoothstep(0.0, w, fy), aaL(fw, w * h)); }

${SCANS ? 'uniform mediump sampler2DArray uScanThing;' : ''}
struct BSurf { vec3 col; float h; float rough; float metal; };

${SCAN_WALL_GLSL}
BSurf surfaceOf(int s, vec2 uv, vec3 base, float seed, float fw, float isRoof) {
  BSurf o;
  o.col = base; o.h = 0.0; o.rough = 0.85; o.metal = 0.0;
#ifdef SCANS
  // (lane town, things.ts) a thing of the village: its own picture, read from the things' sheet
  if (s == 60) {
    o.col = base * texture(uScanThing, vec3(uv, 0.0)).rgb;
    o.rough = texture(uScanThing, vec3(uv, 1.0)).b;
    return o;
  }
#endif
  float id; vec2 f;
  float n1 = snoise(vec3(uv * 0.9, seed * 13.0));
#ifdef SCANS
  // (lane surfaces, scanwall.ts) a photographed wall or roof where there is one, with the broad stains of the drawn one
  {
    vec2 sdx = dFdx(uv), sdy = dFdy(uv);
    vec3 pic; float ph;
    float coat = s == 4 ? smoothstep(0.08, 0.32, fbm3(vec3(uv * 0.6, seed * 5.0))) : 0.0;
    if (scanWall(s, uv, sdx, sdy, seed, coat, pic, ph)) {
      float st = fbm3(vec3(uv * 0.35, seed * 7.0));
      o.col = base * pic * (0.92 + 0.12 * st + 0.04 * n1);
      o.h = ph;
      o.rough = s == 9 ? 0.65 : s == 10 ? 0.55 : s == 1 || s == 5 ? 0.8 : 0.92;
      if (s == 8) {
        // thatch: weathered silver-brown patches, golden mended ones, moss (as drawn below)
        float aged = smoothstep(0.45, 0.8, fbm3(vec3(uv * 0.28, seed * 5.0))), mended = smoothstep(0.62, 0.85, fbm3(vec3(uv * 0.35 + 7.0, seed * 2.0)));
        float moss = smoothstep(0.2, 0.6, fbm3(vec3(uv * 0.5, seed * 3.0))) * 0.5 * isRoof;
        o.col = mix(o.col, vec3(dot(o.col, vec3(0.33))) * vec3(1.02, 0.95, 0.84), aged * 0.42);
        o.col = mix(o.col, base * pic * vec3(1.3, 1.18, 0.85), mended * 0.45);
        o.col = mix(o.col, vec3(0.07, 0.09, 0.035) * pic, moss * aaK(fw, 0.1));
      }
      return o;
    }
  }
#endif
  if (s == 0) {
    // plaster: broad stains, a little trowel texture
    float st = fbm3(vec3(uv * 0.35, seed * 7.0));
    o.col *= 0.9 + 0.14 * st + 0.04 * n1 * aaK(fw, 1.0);
    o.h = snoise(vec3(uv * 6.0, seed)) * 0.02 * aaK(fw, 0.15);
    o.rough = 0.9;
  } else if (s == 1) {
    // ashlar: dressed blocks, their arrises (the edges by the joints) worn round and weathered paler
    float la;
    float m = courses(uv, vec2(0.62, 0.34), 0.014, 0.5, seed, fw, id, f, la);
    float k = aaK(fw, 0.12);
    vec2 eb = min(f, 1.0 - f) * vec2(0.62, 0.34);
    float arris = (1.0 - smoothstep(0.014, 0.045, min(eb.x, eb.y))) * m * aaL(fw, 0.06);
    o.col *= mix(1.0, (0.86 + 0.24 * id) * mix(0.62, 1.0, m) * (1.0 + 0.3 * arris), k);
    o.h = (m * 0.8 * la + snoise(vec3(uv * 4.0, seed)) * 0.06) * k;
    o.rough = 0.8;
  } else if (s == 2) {
    // fieldstone / rubble: irregular stones in mortar
    vec3 v = voronoi3(vec3(uv * vec2(2.4, 3.2), seed * 3.0));
    float la = aaL(fw, 0.035);
    float m = mix(0.85, smoothstep(0.02, 0.09, v.y - v.x), la);
    float k = aaK(fw, 0.18);
    o.col *= mix(1.0, mix(0.55, 0.78 + 0.42 * v.z, m), k);
    o.h = (m * (0.7 + 0.3 * v.z) * la + n1 * 0.1) * k;
    o.rough = 0.9;
  } else if (s == 3) {
    // fired brick: running bond, light mortar, tone per brick, a few dark headers
    float la;
    float m = courses(uv, vec2(0.23, 0.077), 0.011, 0.5, seed, fw, id, f, la);
    float k = aaK(fw, 0.05);
    vec3 bc = base * (0.82 + 0.3 * id) * (id > 0.93 ? 0.55 : 1.0);
    o.col = mix(base * 0.95, mix(vec3(0.38, 0.36, 0.33) * (0.9 + 0.1 * n1), bc, m), k);
    o.h = m * 0.6 * k * la;
    o.rough = 0.85;
  } else if (s == 4) {
    // mudbrick: big soft bricks laid by hand — courses that wander in height and run off level, joints eroded deep,
    // each brick's arrises worn round; a coat of mud plaster over most of it, fallen away in patches (the bricks show
    // through), crazed with hairline cracks and stained in broad blotches
    float la;
    // (uneven courses: the wall's rows drift up and down along it and differ in height by a few centimetres)
    vec2 wuv = vec2(uv.x, uv.y + 0.035 * sin(uv.x * 0.9 + seed * 7.0) + 0.02 * snoise(vec3(uv.x * 0.35, floor(uv.y / 0.13), seed)));
    float m = courses(wuv, vec2(0.42, 0.13), 0.025, 0.5, seed, fw, id, f, la);
    float k = aaK(fw, 0.08) * mix(0.5, 1.0, la);
    vec2 eb = min(f, 1.0 - f) * vec2(0.42, 0.13);
    float worn = (1.0 - smoothstep(0.012, 0.05, min(eb.x, eb.y))) * m * aaL(fw, 0.05);
    float plaster = smoothstep(0.08, 0.32, fbm3(vec3(uv * 0.6, seed * 5.0)));
    // the plaster's edge where it has spalled: a dark lip, a little relief
    float edgeP = (1.0 - smoothstep(0.0, 0.08, abs(plaster - 0.5))) * aaK(fw, 0.06);
    // hairline cracks crazing the plaster (the Voronoi network's borders, broken up)
    vec3 cv = voronoi3(vec3(uv * vec2(1.6, 2.1), seed * 11.0));
    float crack = (1.0 - smoothstep(0.0, 0.035, cv.y - cv.x)) * smoothstep(0.3, 0.6, snoise(vec3(uv * 1.3, seed * 2.0)) * 0.5 + 0.5) * aaK(fw, 0.04) * plaster;
    float blot = fbm3(vec3(uv * vec2(0.4, 0.25), seed * 9.0)) * 0.5 + 0.5;
    vec3 bc = base * (0.82 + 0.28 * id) * (1.0 - 0.18 * worn);
    vec3 pl = base * (1.05 + 0.1 * blot) * (1.0 - 0.45 * crack) * (1.0 - 0.25 * edgeP);
    o.col = mix(base, mix(mix(base * 0.66, bc, m), pl, plaster), k) * mix(1.0, 0.86 + 0.18 * blot, aaK(fw, 0.5));
    o.h = mix(m * 0.55 - worn * 0.2, 0.3 - crack * 0.15, plaster) * k + edgeP * 0.15;
    o.rough = 0.95;
  } else if (s == 5) {
    // planks: boards 0.2 m wide with dark gaps and grain along them
    float w = 0.2;
    float b = floor(uv.x / w);
    float fx = fract(uv.x / w);
    float pid = gn_hash12(vec2(b, seed * 9.0));
    float laP = aaL(fw, 0.024);
    float gap = mix(0.94, smoothstep(0.0, 0.06, min(fx, 1.0 - fx)), laP);
    float grain = snoise(vec3(uv.x * 30.0, uv.y * 1.2 + pid * 9.0, seed)) * aaK(fw, 0.03);
    float k = aaK(fw, 0.05);
    o.col *= mix(1.0, (0.78 + 0.34 * pid) * mix(0.35, 1.0, gap) * (0.92 + 0.1 * grain), k);
    o.h = gap * 0.5 * k * laP + grain * 0.03;
    o.rough = 0.8;
  } else if (s == 6) {
    // logs: horizontal rounded logs with dark seams
    float d = 0.3;
    float r = fract(uv.y / d);
    float lid = gn_hash12(vec2(floor(uv.y / d), seed * 5.0));
    float round_ = sqrt(max(0.0, 1.0 - pow(r * 2.0 - 1.0, 2.0)));
    float k = aaK(fw, 0.06);
    float grain = snoise(vec3(uv.x * 1.5 + lid * 20.0, uv.y * 25.0, seed)) * aaK(fw, 0.03);
    o.col *= mix(1.0, (0.75 + 0.35 * lid) * mix(0.3, 1.0, smoothstep(0.0, 0.35, round_)) * (0.92 + 0.08 * grain), k);
    o.h = round_ * 0.9 * k;
    o.rough = 0.85;
  } else if (s == 7) {
    // wattle and daub: rough clay plaster; where it has fallen away the woven withies show
    float fall = smoothstep(0.42, 0.55, fbm3(vec3(uv * 0.8, seed * 11.0)) + 0.15 * n1);
    float weave = sin(uv.x * 31.4) * sin(uv.y * 9.0 + floor(uv.x * 10.0) * 3.14);
    vec3 withy = vec3(0.17, 0.12, 0.07) * (0.8 + 0.3 * weave);
    float k = aaK(fw, 0.08);
    o.col = mix(base * (0.88 + 0.16 * fbm3(vec3(uv * 1.3, seed))), withy, fall * k);
    o.h = (snoise(vec3(uv * 3.0, seed)) * 0.08 + fall * (-0.3 + 0.2 * weave)) * k;
    o.rough = 0.95;
  } else if (s == 8) {
    // thatch: courses down the slope — uneven (0.22–0.43 m) and wavy, not machined bands — strands along them, a soft
    // shadow under each course's lip, weathering (grey patches, golden mended ones) and moss
    float c = 0.3;
    float yv = uv.y + 0.06 * sin(uv.x * 1.7 + seed * 6.3) + 0.04 * snoise(vec3(uv.x * 0.9, seed, 1.0));
    yv += 0.5 * sin(0.6 * yv + seed * 7.0);
    // bundles of straw laid down the slope (~0.15 m wide, streaks a metre long): the read that survives to god-view
    // distance, where single strands are long gone — without them a cone at 15-60 m was smooth bands, plaster-like.
    // Each course's butt line wanders with the bundles (ragged, not a ruled seam)
    float bun = snoise(vec3(uv.x * 6.5, uv.y * 0.7, seed + 5.0)) * 0.65 + snoise(vec3(uv.x * 13.0, uv.y * 1.3, seed + 9.0)) * 0.35;
    float kb = aaK(fw, 0.15);
    yv += 0.07 * bun * kb;
    float cr = fract(yv / c);
    float cid = gn_hash12(vec2(floor(yv / c), seed));
    float strands = snoise(vec3(uv.x * 38.0, yv * 2.0 + cid * 5.0, seed)) * 0.5 + snoise(vec3(uv.x * 90.0, yv * 4.0, seed + 3.0)) * 0.5;
    float k1 = aaK(fw, 0.02), k2 = aaK(fw, 0.1);
    float lip = overlapAA(cr, 0.22 + 0.06 * cid, 0.32, fw);
    float moss = smoothstep(0.2, 0.6, fbm3(vec3(uv * 0.5, seed * 3.0))) * 0.5 * isRoof;
    // (courses vary less in tone than before — whole bright and dark rings read as machined bands)
    vec3 tc = base * (0.9 + 0.18 * cid) * mix(0.8, 1.04, lip * k2 + (1.0 - k2) * 0.85) * (0.85 + 0.25 * strands * k1);
    tc *= mix(1.0, 0.8 + 0.34 * smoothstep(-0.55, 0.6, bun), kb);
    float aged = smoothstep(0.45, 0.8, fbm3(vec3(uv * 0.28, seed * 5.0)));
    float mended = smoothstep(0.62, 0.85, fbm3(vec3(uv * 0.35 + 7.0, seed * 2.0)));
    // (weathered straw greys toward a warm silver-brown, not to neutral grey: whole grey cones read as concrete)
    tc = mix(tc, vec3(dot(tc, vec3(0.33))) * vec3(1.02, 0.95, 0.84), aged * 0.42);
    tc = mix(tc, base * vec3(1.3, 1.18, 0.85), mended * 0.45);
    o.col = mix(tc, vec3(0.07, 0.09, 0.035), moss * k2);
    // (the lip's bump eases back to zero before the course wraps: a step there in one pixel row made the bump's screen
    // derivatives spike per 2×2 quad — a dashed line of white seams along every course)
    o.h = (lip * 0.3 * (1.0 - smoothstep(0.86, 1.0, cr)) + strands * 0.2 * k1) * k2 + bun * 0.22 * kb;
    o.rough = 0.95;
  } else if (s == 9) {
    // clay pantiles: courses with rounded waves, a dark overlap line, tone per tile
    float la;
    float m = courses(uv, vec2(0.24, 0.3), 0.01, 0.0, seed, fw, id, f, la);
    float wave = sin(f.x * 6.2831853) * 0.5 + 0.5;
    float over = overlapAA(f.y, 0.18, 0.3, fw);
    float k = aaK(fw, 0.06);
    o.col *= mix(1.0, (0.82 + 0.3 * id) * mix(0.5, 1.0, over) * (0.82 + 0.25 * wave), k);
    o.h = (wave * 0.6 + over * 0.4) * k * aaL(fw, 0.054);
    o.rough = 0.65;
  } else if (s == 10) {
    // slate: overlapping dark rectangles
    float la;
    float m = courses(uv, vec2(0.3, 0.2), 0.008, 0.5, seed, fw, id, f, la);
    float k = aaK(fw, 0.05);
    float over = overlapAA(f.y, 0.25, 0.2, fw);
    o.col *= mix(1.0, (0.75 + 0.45 * id) * mix(0.5, 1.0, over * m), k);
    o.h = over * m * 0.5 * k * aaL(fw, 0.05);
    o.rough = 0.55;
  } else if (s == 11) {
    // hide: mottled leather with stitched seams
    float mott = fbm3(vec3(uv * 1.6, seed * 4.0));
    vec2 g = abs(fract(uv / vec2(1.1, 0.9)) - 0.5);
    float seam = smoothstep(0.03, 0.0, min(0.5 - g.x, 0.5 - g.y) * 1.0);
    float stitch = step(0.5, fract((uv.x + uv.y) * 12.0));
    float k = aaK(fw, 0.08);
    o.col *= (0.82 + 0.3 * mott) * (1.0 - seam * 0.45 * k * (0.6 + 0.4 * stitch));
    o.h = (mott * 0.15 - seam * 0.3) * k;
    o.rough = 0.75;
  } else if (s == 12) {
    // woven cloth: fine weave, stripes on awnings
    float weave = (sin(uv.x * 220.0) * sin(uv.y * 220.0)) * aaK(fw, 0.01);
    // awnings in two colours: the dye and undyed cream, in stripes
    float stripe = fract(seed * 3.7) > 0.45 ? mix(1.0, step(0.5, fract(uv.x / 0.5)), aaK(fw, 0.12)) : 1.0;
    // (the undyed stripes are weathered linen, not a white: and stains and sun-fade over the whole cloth)
    o.col = mix(vec3(0.42, 0.39, 0.33), base, stripe) * (0.92 + 0.08 * weave) * (0.82 + 0.2 * fbm3(vec3(uv * 0.8, seed)));
    o.h = weave * 0.02;
    o.rough = 0.9;
  } else if (s == 13) {
    // metal: corrugation or standing seams, a little rust
    float cor = sin(uv.x * 6.2831853 / 0.09);
    float rust = smoothstep(0.35, 0.75, fbm3(vec3(uv * 0.4, seed * 2.0)) + 0.3 * (1.0 - smoothstep(0.0, 1.5, uv.y)));
    float k = aaK(fw, 0.03);
    o.col = mix(base * (0.95 + 0.06 * cor * k), vec3(0.2, 0.07, 0.02), rust * 0.5);
    o.h = cor * 0.25 * k;
    o.rough = mix(0.42, 0.8, rust);
    o.metal = mix(0.55, 0.1, rust);
  } else if (s == 14) {
    // concrete: formwork lines, pores, water stains
    float board = mix(0.96, smoothstep(0.0, 0.012, abs(fract(uv.y / 0.3) - 0.5) - 0.48), aaL(fw, 0.012));
    float stain = smoothstep(0.2, 0.7, fbm3(vec3(uv.x * 0.6, uv.y * 0.15, seed)));
    float k = aaK(fw, 0.05);
    o.col *= (0.94 + 0.08 * n1) * mix(1.0, 0.86, stain) * mix(1.0, 0.85, (1.0 - board) * k * 0.6);
    o.h = snoise(vec3(uv * 8.0, seed)) * 0.03 * aaK(fw, 0.08);
    o.rough = 0.9;
  } else if (s == 16) {
    // dark beams: grain along the length
    float grain = snoise(vec3(uv * vec2(3.0, 18.0), seed)) * aaK(fw, 0.03);
    o.col *= 0.88 + 0.16 * grain + 0.06 * n1;
    o.h = grain * 0.1;
    o.rough = 0.8;
  } else if (s == 17) {
    o.col *= 0.8 + 0.3 * fbm3(vec3(uv * 2.0, seed));
    o.h = snoise(vec3(uv * 5.0, seed)) * 0.1;
    o.rough = 0.95;
  } else if (s == 18) {
    // chitin / resin: glossy plates
    vec3 v = voronoi3(vec3(uv * 1.6, seed * 2.0));
    float la = aaL(fw, 0.05);
    float m = mix(0.8, smoothstep(0.02, 0.12, v.y - v.x), la);
    o.col *= (0.75 + 0.4 * v.z) * mix(0.5, 1.0, m);
    o.h = m * (0.6 + 0.4 * (1.0 - v.x)) * la;
    o.rough = 0.3;
  } else if (s == 19) {
    // ice blocks
    float la;
    float m = courses(uv, vec2(0.55, 0.36), 0.02, 0.5, seed, fw, id, f, la);
    o.col *= mix(0.8, 0.95 + 0.1 * id, m);
    o.h = m * 0.4 * la;
    o.rough = 0.18;
  } else if (s == 21) {
    // bark: furrows along the pole
    float fur = abs(snoise(vec3(uv.x * 9.0, uv.y * 1.4, seed)));
    o.col *= 0.7 + 0.45 * fur;
    o.h = fur * 0.6 * aaK(fw, 0.04);
    o.rough = 0.9;
  } else if (s == 22) {
    // shingles / split shakes: boards in courses with a dark shadow under each course's butt, each board its own tone,
    // and each course its own weathering — a banding that still reads from afar, where the boards themselves blur
    float la;
    float m = courses(uv, vec2(0.19, 0.3), 0.009, 0.5, seed, fw, id, f, la);
    float over = overlapAA(f.y, 0.22, 0.3, fw);
    float k = aaK(fw, 0.04);
    float rowT = gn_hash12(vec2(floor(uv.y / 0.3), seed * 3.0 + 1.0));
    float split = snoise(vec3(uv.x * 26.0, uv.y * 1.6, seed)) * aaK(fw, 0.025);
    o.col *= mix(1.0, (0.7 + 0.5 * id) * mix(0.45, 1.0, over * m) * (0.94 + 0.08 * split), k);
    o.col *= mix(1.0, 0.8 + 0.36 * rowT, aaK(fw, 0.3)) * mix(1.0, 0.82, (1.0 - k) * aaK(fw, 0.3));
    o.h = (over * m * 0.5 * aaL(fw, 0.066) + split * 0.08) * k;
    o.rough = 0.85;
  } else if (s == 25) {
    // lacquered timber: smooth and glossy, a faint grain under the gloss
    float grain = snoise(vec3(uv * vec2(2.0, 14.0), seed)) * aaK(fw, 0.04);
    o.col *= 0.93 + 0.08 * grain + 0.04 * n1;
    o.h = grain * 0.03;
    o.rough = 0.3;
  } else if (s == 26) {
    // foliage of a clipped hedge or a garden shrub: clusters of leaves, darker in the hollows between them
    vec3 v = voronoi3(vec3(uv * 5.0, seed * 3.0));
    vec3 v2 = voronoi3(vec3(uv * 13.0, seed * 5.0 + 2.0));
    float k = aaK(fw, 0.1), k2 = aaK(fw, 0.04);
    float cl = (1.0 - smoothstep(0.1, 0.65, v.x));
    o.col *= mix(0.85, (0.5 + 0.7 * cl) * (0.82 + 0.36 * v.z), k) * mix(1.0, 0.85 + 0.3 * (1.0 - v2.x), k2);
    o.col = mix(o.col, o.col * vec3(1.15, 1.1, 0.7), 0.25 * v.z * k);
    o.h = (cl * 0.7 + (1.0 - v2.x) * 0.3 * k2) * k;
    o.rough = 0.75;
  } else if (s == 24) {
    o.col *= 0.9 + 0.15 * n1;
    o.rough = 0.5;
    o.metal = 0.7;
  } else {
    o.col *= 0.9 + 0.1 * n1;
  }
  return o;
}

// night light colour by kind (1 hearth, 2 oil, 3 gas, 4 electric)
vec3 lightTint(float kind) {
  return kind < 1.5 ? vec3(1.0, 0.42, 0.11) : kind < 2.5 ? vec3(1.0, 0.6, 0.22) : kind < 3.5 ? vec3(1.0, 0.78, 0.48) : vec3(0.95, 0.9, 0.8);
}
`;

const FRAG_SURFACE = /* glsl */ `
  // LOD cross-fade (buildings.ts): the near and far meshes share the pixels of a screen-space dither in the band
  if (vFade < 0.999) {
    float hd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (vFade >= 0.0 ? hd >= vFade : hd < 1.0 + vFade) discard;
  }
  float part = vKit.y;
  float surfId = vKit.x;
  float seed = vKit.z + vInfo.w * 7.13;
  // the per-instance state reaches the fragment through interpolation: 160.0 can arrive as 159.99998, and a bit test
  // on that reads "ruined" and "burning" in scattered pixels (holes and embers all over a sound roof) — round first
  float progress = vState.x, damage = vState.y, flags = floor(vState.z + 0.5);
  bool burning = mod(flags, 2.0) > 0.5;
  bool ruined = mod(floor(flags / 2.0), 2.0) > 0.5;
  // a ruin carries its age in the light slot (2000 + 0..999 a burnt ruin: fresh char -> weathered over ~6 days; 3000 +
  // 0..999 one fallen from neglect, flood or abandonment: no soot); others their light
  float weather = vState.w >= 1999.5 ? clamp(mod(vState.w - 2000.0, 1000.0) / 999.0, 0.0, 1.0) : 0.0;
  bool burntRuin = vState.w >= 1999.5 && vState.w < 2999.5;
  float lightPacked = vState.w >= 1999.5 ? 0.0 : floor(vState.w + 0.5);
  float lightKind = floor(lightPacked / 256.0 + 0.001);
  float lightLevel = mod(lightPacked, 256.0) / 255.0;
  bool working = mod(floor(flags / 64.0), 2.0) > 0.5;
  bool lit = mod(floor(flags / 128.0), 2.0) > 0.5 || lightLevel > 0.01;
  float isRoof = abs(part - 1.0) < 0.5 ? 1.0 : 0.0;
  float H = max(vInfo.x, 0.5);
  // construction and ruin cut-aways (CUT_GLSL: the shadow pass cuts the same, so a ruin casts no shadow of its roof)
  // (a ruin's rubble heap carries a negative height: it is the collapse, never cut itself)
  if (vInfo.x > -0.5 && bldCut(vLocal, part, progress, damage, ruined, H, vInfo.yz, seed, isRoof, surfId)) discard;
  // weeds and grass on an old ruin's heap (rubbleMesh PART growth): each tuft comes up on its own day
  if (abs(part - 13.0) < 0.5 && (!ruined || weather < 0.22 + 0.7 * fract(vKit.z * 13.7))) discard;
  float fwUv = length(fwidth(vKUv));
  BSurf bs = surfaceOf(int(surfId + 0.5), vKUv, vColor.rgb, seed, fwUv, isRoof);
  vec3 alb = bs.col;
${MARKET_EDGE ? `  if (abs(part - 14.0) < 0.5) {
    // a market square: metres in from its round-cornered border, which wanders; the outer metre is trodden earth, the
    // flags end one by one in it
    vec2 mq = abs(vLocal.xz) - (vInfo.yz - 3.0);
    float min_ = 3.0 - length(max(mq, 0.0)) - min(max(mq.x, mq.y), 0.0);
    float mw = 0.75 * snoise(vec3(vLocal.xz * 0.33, seed)) + 0.3 * snoise(vec3(vLocal.xz * 1.3, seed + 3.0));
    float mclod = 0.3 * snoise(vec3(vLocal.xz * 5.0, seed + 7.0)) * aaK(fwUv, 0.2);
    float mi = min_ + mw + mclod;
    if (mi < 0.75) discard;
    float mstone = vnoise(vec3(floor(vKUv * 2.2) * 7.3, seed));
    float mearth = 1.0 - smoothstep(-0.08, 0.08, min_ + mw - 1.5 - 1.5 * mstone);
    alb = mix(alb, vec3(0.17, 0.13, 0.088) * (0.85 + 0.3 * vnoise(vec3(vLocal.xz * 1.7, seed))), mearth);
    bs.h *= 1.0 - mearth;
  }` : ''}
  // weathered roofs (tiles, slate, shingles): lichen and grime in broad patches and streaks down the slope, darker and
  // greyer toward the eaves — no roof is a fresh, even colour
  if (isRoof > 0.5 && (surfId > 8.5 && surfId < 10.5 || abs(surfId - 22.0) < 0.5)) {
    float wz = fbm3(vec3(vKUv.x * 0.22, vKUv.y * 0.08, seed * 3.0)) * 0.5 + 0.5;
    float lich = smoothstep(0.55, 0.85, fbm3(vec3(vKUv * 0.6, seed * 7.0)) * 0.5 + 0.5);
    alb = mix(alb, vec3(dot(alb, vec3(0.33))) * vec3(0.95, 0.93, 0.85), 0.1 + 0.3 * wz);
    alb *= 0.82 + 0.25 * wz;
    alb = mix(alb, alb * 0.62 + vec3(0.025, 0.032, 0.012), lich * 0.45);
  }
  // weathering: ground splash on walls, rain streaks, fresh courses during construction
  if (part < 0.5 || abs(part - 4.0) < 0.5) {
    alb *= mix(0.72, 1.0, smoothstep(-0.2, 0.9, vLocal.y));
    float streak = snoise(vec3(vKUv.x * 2.2, vKUv.y * 0.12, seed * 5.0));
    alb *= 1.0 - 0.08 * smoothstep(0.2, 0.8, streak) * aaK(fwUv, 0.4);
    // (additive, close-up pass) the top of a wall under its roof or parapet: shade and grime where the eaves keep
    // the sky off and water runs down from the roof edge — dark drip lines hanging from it
    float top = smoothstep(H - 1.1, H - 0.15, vLocal.y) * step(isRoof, 0.5);
    float drip = smoothstep(0.55, 0.95, snoise(vec3(vKUv.x * 3.4, 0.0, seed * 3.0)) * 0.5 + 0.5) * smoothstep(H - 2.4, H - 0.3, vLocal.y);
    alb *= 1.0 - (0.18 * top + 0.16 * drip * step(isRoof, 0.5)) * aaK(fwUv, 0.3);
  }
  if (progress < 0.999) alb = mix(alb, alb * 1.25 + 0.03, smoothstep(0.6, 0.0, abs(vLocal.y - H * progress / 0.9)) * 0.5);
  // a wall still rising has no roof: its inner faces are daylit raw wall (rough core, unplastered), not the dark of a
  // closed room (the open top read as a black hole); the kit's inner faces are dark plaster
  // (and a ruin, roofless, the same: its inner faces and floor lie open to the sky — the floor is trodden earth and
  // fallen debris, ash where it burnt, never the dark room's planks that read as a navy panel from above)
  bool ruinFloor = false;
  if ((progress < 0.999 || ruined) && part < 0.5 && (int(surfId + 0.5) == 0 || int(surfId + 0.5) == 5) && dot(vColor.rgb, vec3(1.0)) < 0.16) {
    alb = (int(surfId + 0.5) == 5 ? vec3(0.2, 0.15, 0.1) : vec3(0.3, 0.28, 0.25)) * (0.78 + 0.3 * vnoise(vec3(vLocal * 3.0 + seed)));
    ruinFloor = ruined && int(surfId + 0.5) == 5 && abs(normalize(cross(dFdx(vLocal), dFdy(vLocal))).y) > 0.7;
  }
  // broken wall cores (seen through the cut) read as rubble: the wall's own stuff, darker and broken up
  // (a wall still rising shows its fresh core in its own material; only a ruin's broken core is dark)
  if (!gl_FrontFacing) alb = bs.col * (progress < 0.999 && !ruined ? 0.78 : 0.45) * (0.75 + 0.5 * snoise(vLocal * 3.0)) + 0.02;
  if (uBldDebug > 1.5) alb = uBldDebug > 2.5 ? (gl_FrontFacing ? vec3(0.5) : vec3(1.0, 0.0, 0.0)) : vec3(0.5);
  // fire: a burn front (buildings.ts: damage climbs while it burns) — what it has passed is charred, the front itself
  // an ember band; fresh char is soot-black with ash-grey bloom, and over days it weathers to grey-brown
  float burnB = burning ? clamp(damage * 1.35 + 0.12, 0.0, 1.0) : 0.0;
  float eave = H * 0.58;
  float fnoise = vnoise(vec3(vLocal.xz * 0.7, vLocal.y * 0.5 + seed * 3.0)) * 1.1 + 0.4 * vnoise(vec3(vLocal * 2.3));
  // distance from where the fire took hold — a point on the eave line along the building's length (buildings.ts puts
  // its biggest blaze there): up the roof, down the walls and along the house as the burn goes on
  bool longX = vInfo.y >= vInfo.z;
  float fAlong = longX ? vLocal.x : vLocal.z;
  float fOrigin = (fract(vInfo.w * 7.31) - 0.5) * 1.4 * (longX ? vInfo.y : vInfo.z);
  float fd = abs(vLocal.y - eave) + fnoise * 0.8 + abs(fAlong - fOrigin) * 0.38;
  float reach = burnB * (H * 0.75 + 1.0 + 0.38 * (longX ? vInfo.y : vInfo.z) * 1.7);
  float burnt = burning ? 1.0 - smoothstep(reach - 0.35, reach + 0.05, fd) : 0.0;
  // the front: glowing patches and tongues, not a constant band — its width (0.2–0.8 m) and its heat wander along it,
  // and here and there it is only dark char
  float fn1 = vnoise(vec3(vLocal.xz * 0.9 + vec2(0.0, uTime * 0.05), vLocal.y * 0.6 + seed * 5.0));
  float fn2 = vnoise(vec3(vLocal * 2.6 + vec3(0.0, -uTime * 0.3, 0.0)));
  float frontW = mix(0.2, 0.8, fn1);
  float front = burning ? smoothstep(reach - frontW - 0.05, reach - frontW * 0.35, fd) * (1.0 - smoothstep(reach - 0.05, reach + 0.25, fd)) : 0.0;
  float heat = smoothstep(0.25, 0.75, fn1 * 0.6 + fn2 * 0.6);
  front *= heat;
  // late in the burn the thatch and boards fall in: holes open behind the front, their edges smouldering
  float holeN = vnoise(vec3(vLocal * 0.9 + seed)), holeT = 1.35 - burnB * 0.85;
  bool holes = burning && isRoof > 0.5 && burnB > 0.55 && burnt > 0.9;
  if (holes && holeN > holeT) discard;
  float holeEdge = holes ? smoothstep(holeT - 0.09, holeT, holeN) : 0.0;
  // char: a burnt ruin is black (weathering to grey-brown); one fallen from neglect keeps its own wall, darkened and
  // streaked by rain
  float charOld = ruined ? (burntRuin ? 1.0 : 0.0) : smoothstep(0.35, 0.8, fbm3(vLocal * 0.35 + seed) * 0.5 + 0.5 + damage * 0.9 - 0.55) * damage * 1.4;
  float charK = clamp(max(charOld, burnt), 0.0, 1.0) * (ruined ? 0.92 : 1.0);
  float ash = smoothstep(0.35, 0.85, snoise(vLocal * 1.7 + seed * 2.0) * 0.5 + 0.5);
  vec3 charCol = mix(vec3(0.055, 0.05, 0.045), vec3(0.17, 0.165, 0.155), ash * 0.6);
  // weathered: rain washes the soot to grey-brown, the stuff of the wall shows again in places
  charCol = mix(charCol, mix(vec3(0.2, 0.18, 0.15), bs.col * 0.75, 0.4) * (0.85 + 0.3 * ash), weather);
  alb = mix(alb, charCol, charK);
  if (ruinFloor) {
    float fn = vnoise(vec3(vLocal.xz * 1.9, seed * 4.0)), fd2 = vnoise(vec3(vLocal.xz * 6.0, seed));
    vec3 dirt = mix(vec3(0.15, 0.125, 0.095), vec3(0.23, 0.2, 0.16), fn);
    if (burntRuin) dirt = mix(mix(vec3(0.07, 0.065, 0.06), vec3(0.25, 0.24, 0.225), smoothstep(0.3, 0.7, fd2)), dirt, weather * 0.8);
    alb = dirt * (0.85 + 0.3 * fd2);
  }
  float bAoK = ruinFloor ? 2.0 : 1.0;
  if (ruined && !burntRuin) {
    float streak = smoothstep(0.1, 0.8, snoise(vec3(vKUv.x * 3.1, vKUv.y * 0.35, seed * 9.0)) * 0.5 + 0.5);
    alb *= mix(0.78, 0.6, streak * (1.0 - smoothstep(0.0, 1.8, vLocal.y) * 0.4)) * (0.92 + 0.12 * ash);
  }
  // and a ruin greens over: moss, grass and soil creep over the stumps' tops and the heap, and up the foot of its walls
  if (ruined && weather > 0.05) {
    vec3 ln = normalize(cross(dFdx(vLocal), dFdy(vLocal)));
    float up = smoothstep(0.35, 0.85, abs(ln.y));
    float upward = mix(0.55 * (1.0 - smoothstep(0.0, 0.9, vLocal.y)), 1.0, up) * (1.0 - smoothstep(0.4, 2.2, vLocal.y));
    // (patchy and earthy: moss, dead grass and soil, broken up at a hand's scale — not a green coat of paint)
    float creep = smoothstep(0.42, 0.8, vnoise(vec3(vLocal.xz * 1.3, seed)) * 0.75 + weather * 0.5);
    float fine = vnoise(vec3(vLocal * 7.0 + seed));
    vec3 growth = mix(vec3(0.07, 0.095, 0.035), vec3(0.15, 0.13, 0.065), smoothstep(0.35, 0.75, fine)) * (0.85 + 0.3 * ash);
    alb = mix(alb, growth, clamp(creep * upward * weather * smoothstep(0.15, 0.5, fine + 0.25) * 1.2, 0.0, 0.92));
  }
  float bRough = mix(bs.rough, 0.95, charK);
  float bMetal = bs.metal * (1.0 - charK);
  // glass by day: dark, smooth, reflective
  if (abs(part - 2.0) < 0.5) { alb = vec3(0.02, 0.025, 0.03); bRough = 0.06; bMetal = 0.0; }
  // street-lamp glass: frosted, faintly warm by day (a paper lantern's shade keeps its paper)
  if (abs(part - 12.0) < 0.5) { if (int(surfId + 0.5) != 0) { alb = vec3(0.5, 0.45, 0.36); bRough = 0.3; } else bRough = 0.9; bMetal = 0.0; }
  diffuseColor.rgb = alb;
`;

const FRAG_LIGHT = /* glsl */ `
  {
    float rP = length(vBodyPos);
    vec3 upB = vBodyPos / rP;
    float sh = sunShadow(-vViewPosition, normal);
    vec3 sunCol = uSunE * sunTransmittance(rP, dot(upB, uSunDirBody)) * sh * bCloudShadow(vBodyPos, uSunDirBody);
    IncidentLight sunL;
    sunL.direction = uSunDirView;
    sunL.color = sunCol;
    sunL.visible = true;
    RE_Direct(sunL, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    ${moonDirect('vBodyPos', '1.0')}
  }
`;

const FRAG_AMBIENT = /* glsl */ `
  {
    vec3 upB = normalize(vBodyPos);
    mat3 viewToBody = transpose(uBodyToView);
    vec3 nB = normalize(viewToBody * normal);
    vec3 vB = normalize(viewToBody * geometryViewDir);
    // ambient occlusion: the kit's baked AO, darker low on the walls and inside openings
    float ao = min(1.0, vKit.w * bAoK) * mix(0.65, 1.0, smoothstep(-0.3, 1.2, vLocal.y));
    iblIrradiance += (skyIrradiance(upB, nB, uSunDirBody) + uNightAmbient) * ao;
    // (owner #9) the sunlit ground's bounce: a wall in shade under a clear sky is lit by the warm earth in front of it
    // as well as the blue sky above (sky alone turned every shaded face of a stone or brick wall blue-grey; a tall
    // face, a tower's, most). A lambertian ground of a dry earth's albedo under the sun, seen by the lower half of the
    // wall's hemisphere; ~0.7 of it lit (the wall's own shadow lies on the near part)
    {
      float muSg = dot(upB, uSunDirBody);
      if (muSg > 0.0) {
        vec3 eG = uSunE * sunTransmittance(length(vBodyPos), muSg) * muSg * bCloudShadow(vBodyPos, uSunDirBody);
        iblIrradiance += eG * vec3(0.17, 0.13, 0.085) * 0.7 * (0.5 - 0.5 * dot(nB, upB)) * ao;
      }
    }
    vec3 rB = reflect(-vB, nB);
    float horizonK = smoothstep(-0.05, 0.3, dot(rB, upB));
    rB = normalize(rB + upB * max(0.0, -dot(rB, upB)) * 1.05);
    radiance += skyRadiance(upB, rB, uSunDirBody) * horizonK * ao;
  }
`;

const FRAG_EMISSIVE = /* glsl */ `
  {
    float night = smoothstep(0.1, -0.08, dot(normalize(vBodyPos), uSunDirBody));
    vec3 em = vec3(0.0);
    // windows: lit by the settlement's light technology, window by window (some stay dark, they change slowly)
    if (abs(part - 2.0) < 0.5 && lit && progress > 0.999 && !ruined) {
      float slot = floor(uTime / 240.0 + seed * 5.0);
      float on = step(0.32, gn_hash12(vec2(seed * 97.0, slot)));
      float flick = lightKind < 1.5 ? 0.8 + 0.2 * sin(uTime * 7.0 + seed * 40.0) * sin(uTime * 2.3 + seed * 9.0) : lightKind < 2.5 ? 0.94 + 0.06 * sin(uTime * 3.0 + seed * 20.0) : 1.0;
      float lvl = max(lightLevel, 0.45);
      // a warm room behind the glass: brighter toward the bottom of the pane, curtains darken some
      float pane = 0.75 + 0.25 * smoothstep(1.0, 0.0, fract(vKUv.y * 0.8));
      em += lightTint(lightKind) * (lightKind > 3.5 ? 3.2 : 2.2) * lvl * on * flick * pane * night * (0.6 + 0.4 * gn_hash12(vec2(seed, 7.0)));
    }
    // lamp-lit streets: the lower walls of lit houses catch the warm light of the street lamps and the windows of
    // the houses opposite (gas and electric eras, where the streets are lit)
    if (lit && lightKind > 2.5 && !ruined && part < 0.5 && progress > 0.999) {
      float low = 1.0 - smoothstep(0.0, 6.0, vLocal.y);
      em += lightTint(lightKind) * diffuseColor.rgb * low * night * (0.35 + 0.25 * gn_hash12(vec2(seed, 3.0)));
    }
    // fire mouths / embers: whenever the building works or is lit, day and night
    if (abs(part - 5.0) < 0.5 && (working || lit || burning)) {
      float fl = 0.75 + 0.25 * sin(uTime * 9.0 + seed * 30.0) * sin(uTime * 3.7 + vLocal.x * 4.0);
      float ember = 0.6 + 0.4 * snoise(vec3(vLocal * 6.0 + vec3(0.0, uTime * 0.6, 0.0)));
      em += vec3(4.5, 1.3, 0.25) * fl * ember * 2.2;
    }
    // lighthouse beacon: a slow sweeping lamp
    if (abs(part - 10.0) < 0.5 && lit) {
      vec2 dir = normalize(vLocal.xz + 1e-4);
      float sweep = pow(max(0.0, cos(atan(dir.y, dir.x) - uTime * 0.9)), 6.0);
      em += vec3(6.0, 5.2, 3.6) * (0.25 + 0.75 * sweep) * (0.15 + 0.85 * night) * 3.0;
    }
    // street lamps: lit from dusk to dawn in the settlement's light (oil, gas, electric)
    if (abs(part - 12.0) < 0.5 && lit) em += lightTint(lightKind) * (lightKind > 3.5 ? 16.0 : 9.0) * smoothstep(0.0, 0.6, night);
    // mast lights: blinking red
    if (abs(part - 8.0) < 0.5) em += vec3(5.0, 0.25, 0.1) * step(0.5, fract(uTime * 0.6 + seed)) * (0.2 + 0.8 * night) * 2.0;
    // burning: the front glows in patches and tongues (deep red where it smoulders, orange where it is hottest —
    // never white: a white-hot line along every eave read as neon tubing), the holes' edges smoulder, and behind the
    // front a few embers still speckle the char (a sparse ~5 % — not a glowing crack net over the whole building)
    if (burning) {
      float fl = 0.65 + 0.35 * sin(uTime * 7.0 + vLocal.x * 3.0 + seed * 20.0) * sin(uTime * 3.1 + vLocal.z * 2.0);
      float lick = 0.7 + 0.3 * vnoise(vec3(vLocal * 3.0 + vec3(0.0, -uTime * 1.2, 0.0)));
      float t = clamp(front * heat * fl, 0.0, 1.0);
      vec3 fireC = mix(vec3(0.5, 0.08, 0.02), vec3(1.0, 0.35, 0.08), t);
      em += fireC * front * lick * (1.2 + 2.3 * t);
      em += vec3(0.6, 0.12, 0.03) * holeEdge * (0.6 + 0.4 * fl) * 1.8;
      float speck = step(0.95, gn_hash12(floor(vLocal.xz * 7.0 + vLocal.y * 3.0) + floor(uTime * 0.7 + seed)));
      em += vec3(3.0, 0.75, 0.1) * speck * burnt * (1.0 - front) * (0.5 + 0.5 * sin(uTime * 4.0 + vLocal.y * 9.0));
    }
    totalEmissiveRadiance = em;
  }
`;

/** the instanced building material (one shared by every variant mesh of a planet) */
/** doubleSided: for buildings cut open (construction, ruin, fire) — their back faces read as broken wall cores */
export function makeBuildingMaterial(shared: Record<string, IUniform>, doubleSided = false, instData?: IUniform): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: doubleSided ? DoubleSide : FrontSide });
  const debug: IUniform<number> = { value: 0 };
  mat.userData.debug = debug;
  mat.onBeforeCompile = (shader) => {
    for (const k of Object.keys(shared)) shader.uniforms[k] = shared[k];
    shader.uniforms.uBldDebug = debug;
    Object.assign(shader.uniforms, SCAN_WALL_UNIFORMS);
    if (SCANS) shader.uniforms.uScanThing = SCAN_UNIFORMS.uScanThing;
    if (instData) shader.uniforms.uBldInst = instData;
    shader.vertexShader = shader.vertexShader
      .replace('#include <clipping_planes_pars_vertex>', `#include <clipping_planes_pars_vertex>\n${VERT_PARS}\n${CLOTH_GLSL}`)
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n  {\n    vec3 nRot = objectNormal;\n    if (abs(aKit.y - 9.0) < 0.5) { float a = uTime * 0.7 + I_INFO.w * 6.28; nRot.xy = vec2(cos(a) * nRot.x - sin(a) * nRot.y, sin(a) * nRot.x + cos(a) * nRot.y); }\n    if (abs(aKit.y - 15.0) < 0.5) nRot.x *= clothTack(I_INFO.w);\n    objectNormal = nRot;\n  }')
      .replace('#include <begin_vertex>', VERT_BEGIN)
      .replace('#include <project_vertex>', `#include <project_vertex>
  // the building meshes sit at the identity inside the planet's body-frame group: instance space IS the body frame
  vBodyPos = (I_MATRIX * vec4(transformed, 1.0)).xyz;
  vLocal = transformed;
  vKUv = uv;
  vKit = aKit;
  vState = I_STATE;
  vInfo = bInfo;
  vFade = 1.0 - bFade.x;
  // a draped paving (a market square) is drawn a hair toward the camera (0.1 % of the distance, like the road
  // ribbons): the terrain mesh's chords over a hollow can stand a few cm above the ground it is draped on
  if (abs(aKit.y - 14.0) < 0.5) { mvPosition.xyz *= 0.999; gl_Position = projectionMatrix * mvPosition; }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_SURFACE}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMetal;')
      .replace('#include <normal_fragment_maps>', `{
    vec3 sx = dFdx(-vViewPosition); vec3 sy = dFdy(-vViewPosition);
    // bump only where its relief is resolved (within ~20 m): further out the derivatives of course steps and joints
    // between neighbouring pixels tilt the normal wildly — dark and bright specks — and the colour carries the pattern
    float hb = uBldDebug > 0.5 ? 0.0 : bs.h * 0.03 * (1.0 - smoothstep(0.008, 0.03, fwUv));
    vec2 dh = vec2(dFdx(hb), dFdy(hb));
    vec3 r1 = cross(sy, normal); vec3 r2 = cross(normal, sx);
    float det = dot(sx, r1);
    vec3 bn = abs(det) * normal - sign(det) * (dh.x * r1 + dh.y * r2);
    float bl = length(bn);
    if (bl > 1e-20 && !isnan(bl)) normal = bn / bl;
#ifdef SCANS
    if (surfId > 59.5) {
      // (lane town) a village thing: the normal of its own picture, its tangents from how the sheet lies on the face
      vec2 du = dFdx(vKUv), dv = dFdy(vKUv);
      vec3 tp = cross(sy, normal), bp = cross(normal, sx);
      vec3 T = tp * du.x + bp * dv.x, B = tp * du.y + bp * dv.y;
      float mx = max(dot(T, T), dot(B, B));
      vec2 nt = texture(uScanThing, vec3(vKUv, 1.0)).rg * 2.0 - 1.0;
      if (mx > 1e-20) { float im = inversesqrt(mx); vec3 tn = T * im * nt.x - B * im * nt.y + normal * sqrt(max(0.05, 1.0 - dot(nt, nt))); normal = normalize(tn); }
    }
#endif
  }`)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FRAG_LIGHT}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${FRAG_AMBIENT}`);
  };
  mat.customProgramCacheKey = () => 'genesis-building-v8' + BSHADE.key + (SCANS ? '-scan' : '');
  return mat;
}

const DEPTH_VERT = /* glsl */ `
#include <common>
#include <batching_pars_vertex>
attribute vec4 aKit;
${INST_PARS}
uniform float uTime;
${CLOTH_GLSL}
varying vec3 vLocal;
varying vec4 vKit;
varying vec4 vState;
varying vec4 vInfo;
#include <logdepthbuf_pars_vertex>
void main() {
#include <batching_vertex>
  vec3 transformed = position;
  vec4 bInfo = I_INFO;
  vec3 bFade = I_FADE;
  transformed.y += bFade.y * transformed.x + bFade.z * transformed.z;
  vLocal = transformed; vKit = aKit; vState = I_STATE; vInfo = bInfo;
  if (abs(aKit.y - 15.0) < 0.5) transformed.x *= clothTack(bInfo.w) * clothBreath(transformed, bInfo.w);
  if (abs(aKit.y - 9.0) < 0.5) {
    float a = uTime * 0.7 + bInfo.w * 6.28;
    vec2 r = vec2(transformed.x, transformed.y - uv.x);
    transformed.xy = vec2(cos(a) * r.x - sin(a) * r.y, sin(a) * r.x + cos(a) * r.y + uv.x);
  }
  vec4 mv = modelViewMatrix * I_MATRIX * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mv;
// (early depth rejection, shaders/zcons.ts: the reference distance is this building's own origin)
#define GENESIS_ZREF (-(modelViewMatrix * vec4(I_MATRIX[3].xyz, 1.0)).z)
#include <logdepthbuf_vertex>
}
`;
const DEPTH_FRAG = /* glsl */ `
${NOISE_GLSL}
${CUT_GLSL}
varying vec3 vLocal;
varying vec4 vKit;
varying vec4 vState;
varying vec4 vInfo;
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  float flags = floor(vState.z + 0.5);
  bool ruined = mod(floor(flags / 2.0), 2.0) > 0.5;
  float part = vKit.y;
  if (vInfo.x > -0.5 && bldCut(vLocal, part, vState.x, vState.y, ruined, max(vInfo.x, 0.5), vInfo.yz, vKit.z + vInfo.w * 7.13, abs(part - 1.0) < 0.5 ? 1.0 : 0.0, vKit.x)) discard;
  if (abs(part - 13.0) < 0.5) {
    float w = vState.w >= 1999.5 ? clamp((mod(vState.w - 2000.0, 1000.0)) / 999.0, 0.0, 1.0) : 0.0;
    if (!ruined || w < 0.22 + 0.7 * fract(vKit.z * 13.7)) discard;
  }
  gl_FragColor = vec4(1.0);
}
`;

/**
 * Shadow-caster material for the building variants (sails turn in the shadows too). Kit walls and roofs are closed
 * shells (outer face, inner face, slab undersides), so only their BACK faces cast: a sunlit wall then compares
 * against its own inner face 0.3–0.6 m behind it instead of itself (no acne on lit facades and roofs).
 */
export function makeBuildingDepthMaterial(shared: Record<string, IUniform>, instData?: IUniform): ShaderMaterial {
  const uniforms: Record<string, IUniform> = { uTime: shared.uTime };
  if (instData) uniforms.uBldInst = instData;
  return orthoDepth(new ShaderMaterial({ vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, uniforms, colorWrite: false, side: BackSide }));
}
