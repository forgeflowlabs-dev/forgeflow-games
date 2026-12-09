// Colosseum — the crowd.
//
// ~50,000 Romans watched from the cavea and the crowd IS the spectacle: the
// arena is dead without it. The constraint is that a crowd cannot cost more
// than a handful of draw calls, so:
//
//   * Every spectator is a 2-triangle card sampling a baked atlas of REAL
//     people (Meshy civilians photographed at load, bakeImpostors below). The
//     cards are grouped in 16 angular wedges so the GPU skips the two thirds
//     of the bowl behind the camera: 16 draw calls, ~6-9 survive culling.
//     Before the bake (and in the headless probes) the seats carry a cheap
//     geometric figure instead, split near/mid/far by tier.
//
//   * ALL animation happens in the vertex shader. Zero per-instance CPU work
//     per frame — the matrices are uploaded once at build time and never
//     touched again. The crowd reacts through *uniforms*:
//         uExcitement  0..1   global arousal — bounce, who stands up
//         uWave        travelling Mexican wave (position + width + strength)
//         uFocus       where the action is; heads turn toward it
//         uPulse       a ripple of bounce on the side of the bowl nearest a
//                      hit or a kill, fading over ~1 s
//     A uniform write is free, so "18,000 people leap to their feet when the
//     lion hits the sand" costs exactly nothing.
//
// 2026-11-30 REBUILD (owner: "audience looks terrible"). What the photographs
// from the fight camera showed, and what each change below answers:
//   - the nearest rows were 40 % occupied (every row was scaled by the same
//     factor to fit the budget, so the rows the camera resolves had the most
//     visible gaps) -> the podium and first maenianum are filled to their
//     density and the far tiers, where nobody can count heads, take the cut;
//   - the people were photographs under a fixed studio light, unlit at
//     runtime, so they glowed in shade and never matched the sun on the
//     fighters -> the bake now stores albedo AND normals, and the card is lit
//     by the scene's own sun and hemisphere, with per-seat sun visibility from
//     the building's occluders (sky.js sunlitAt, recomputed when the hour
//     changes, not per frame);
//   - standing was a 1.55x vertical stretch of the photograph (giraffes), the
//     cards were 23 % narrower than the bake frustum, and seated people stood
//     on the step at standing height -> seated and standing people are baked
//     at their real heights into their own cell sizes; a seated card puts the
//     feet on the step below and the hips on the edge of the person's own
//     step, a standing card puts the feet on that step;
//   - three seated people repeated with their clothes multiplied by a palette
//     (skin included) -> upright and leaning-forward bakes of each person,
//     per-seat mirroring, and cloth RECOLOURED at its own luminance outside a
//     skin/hair mask, so a saffron stola can be madder red two seats along;
//   - the senator stood up as a green-clad youth -> standing rows are chosen
//     per person (same identity where a standing bake of them exists, same
//     sex otherwise) and senators keep their seats;
//   - no aisles, no tunnel mouths, nobody at the rail -> radial stairways cut
//     through every tier, the emperor's and editor's boxes are cleared, and a
//     standing row lines the top of the cavea.
//
// 2026-11-30 CRITIC PASS. In play the seated crowd was still one mustard and
// khaki grid: the skin test that guarded the recolour (warm hue, moderate
// saturation) also accepted the saffron stola and the beige tunic, so the
// palette mostly repainted the stone bench baked under each person (the
// recolour moved the frame's mean colour by < 0.3/255). And people changed
// clothes when they stood up (the standing bakes are other people, in their
// own red/green/blue). Now:
//   - which texels are cloth is KNOWN, not guessed: tools/gen_crowd_masks.py
//     classifies every texel of each civilian's texture from its colour and
//     the 3D position of its triangle (runtime/data/crowd_masks.js). The bake
//     writes the classes into the normal atlas (rg = normal xy, b = primary
//     garment, a = secondary garment), removes the baked bench, and stores
//     each garment as a neutral fold shade normalised to its own mean
//     brightness;
//   - every seat carries a primary and a secondary cloth colour, and its
//     seated and standing cards use the SAME two colours, so a woman in a
//     madder stola stands up in a madder robe;
//   - the front podium rows mix matrons and equestrians among the senators,
//     and the togas vary (bleached, cream, natural) with the clavus in purple,
//     crimson or violet; the emperor wears the purple toga picta;
//   - seats are jittered in depth as well as along the row, and the odd seat
//     in the upper tiers is empty, so the columns of the grid break up.

import * as THREE from "three";
import { SPECTATOR_LODS } from "./spectator_geo.js";
import { ARENA, caveaLayout } from "../data/arena_spec.js";
import { TAU, mulberry32, ellipsePerimeter } from "../core/util.js";
import { sunlitAt } from "./sky.js";
import { BOX_FLOOR, BOX_SEATS } from "./dressing.js";
import { CROWD_MASKS, MASK_RES } from "../data/crowd_masks.js";

// ---------------------------------------------------------------------------
// Who is in the atlas
// ---------------------------------------------------------------------------

/**
 * Per-file facts the bake needs. `h` is the height (m) the model's bounding
 * box is normalised to: head-top for a seated person, raised hands for a
 * cheering one (an arms-up model normalised to 1.72 m was a 1.4 m adult).
 * `pair` names the standing bake of the same person, if it exists.
 */
export const PEOPLE_META = {
  plebs_m1:        { sex: "m", h: 1.24, pair: "plebs_m1_cheer" },
  matron_f1:       { sex: "f", h: 1.28, pair: "matron_f1_cheer" },
  senator_m1:      { sex: "m", h: 1.30, role: "senator", pair: "senator_m1_cheer" },
  plebs_m2_seat:   { sex: "m", h: 1.26, pair: "plebs_m2_cheer" },
  woman_f2_seat:   { sex: "f", h: 1.22, pair: "woman_f2_cheer" },
  youth_m3_seat:   { sex: "m", h: 1.24, pair: "youth_m3_cheer" },
  plebs_m2_cheer:  { sex: "m", h: 2.10 },
  woman_f2_cheer:  { sex: "f", h: 2.02 },
  youth_m3_cheer:  { sex: "m", h: 1.86 },
  plebs_m1_cheer:  { sex: "m", h: 1.98 },
  matron_f1_cheer: { sex: "f", h: 2.04 },
  senator_m1_cheer:{ sex: "m", h: 1.74, role: "senator" },
};

// Garment colours (linear albedo at the garment's mean brightness; the bake
// stores the folds normalised to that mean). Weighted toward what Rome wore:
// undyed wool and natural browns, then the cheap dyes (madder, ochre, weld,
// woad, walnut), with purple, saffron and teal rare. Values are deliberately
// mid-dark: wool is not white, and pale colours all collapse to one beige
// under the noon sun.
const CLOTH = [
  [0.50, 0.46, 0.38, 8], [0.40, 0.33, 0.23, 7], [0.24, 0.16, 0.10, 6], [0.62, 0.59, 0.52, 5],
  [0.13, 0.09, 0.06, 4], [0.26, 0.25, 0.23, 4], [0.38, 0.09, 0.06, 5], [0.33, 0.13, 0.07, 4],
  [0.44, 0.29, 0.09, 4], [0.50, 0.36, 0.10, 1], [0.20, 0.21, 0.10, 3], [0.10, 0.17, 0.10, 2],
  [0.09, 0.13, 0.26, 3], [0.17, 0.20, 0.25, 3], [0.18, 0.07, 0.15, 1], [0.05, 0.045, 0.04, 3],
  [0.08, 0.16, 0.16, 1], [0.40, 0.20, 0.19, 2],
];
const CLOTH_W = CLOTH.reduce((n, c) => n + c[3], 0);

// Secondary garment (chemise, waved cloth, the senator's clavus). Indexed in
// the shader, so this list and SEC_GLSL below must match.
const SEC = [
  [0.62, 0.59, 0.52], [0.50, 0.44, 0.33], [0.48, 0.33, 0.08], [0.36, 0.07, 0.05],
  [0.08, 0.11, 0.25], [0.22, 0.15, 0.09], [0.20, 0.04, 0.17], [0.60, 0.43, 0.13],
  [0.30, 0.04, 0.08], [0.11, 0.04, 0.21],
];
const SEC_GLSL = `const vec3 SEC[${SEC.length}] = vec3[${SEC.length}](${SEC.map((c) => `vec3(${c.map((v) => v.toFixed(3)).join(",")})`).join(",")});`;
// Senators: the toga's white varies (bleached, cream, natural wool) and the
// clavus is purple, crimson or violet. The emperor wears the toga picta.
const TOGA = [[0.74, 0.72, 0.66], [0.66, 0.61, 0.50], [0.78, 0.77, 0.74], [0.58, 0.55, 0.47]];
const CLAVUS = [6, 8, 9];
const EMPEROR = { tint: [0.20, 0.04, 0.17], sec: 7 };

/** Decode a run-length class map into a one-hot RGBA texture (r primary, g secondary, b remove). */
function maskTexture(file) {
  const m = CROWD_MASKS[file];
  if (!m || typeof atob !== "function") return null;
  const bin = atob(m.rle);
  const N = MASK_RES * MASK_RES;
  const data = new Uint8Array(N * 4);
  let p = 0;
  for (let i = 0; i + 1 < bin.length && p < N; i += 2) {
    const v = bin.charCodeAt(i), n = bin.charCodeAt(i + 1);
    for (let k = 0; k < n && p < N; k++, p++) {
      if (v === 1) data[p * 4] = 255;
      else if (v === 2) data[p * 4 + 1] = 255;
      else if (v === 3) data[p * 4 + 2] = 255;
    }
  }
  const t = new THREE.DataTexture(data, MASK_RES, MASK_RES, THREE.RGBAFormat);
  t.colorSpace = THREE.NoColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.flipY = false;                       // glTF UV convention, rows top-down
  t.needsUpdate = true;
  return t;
}

// Card / bake geometry (metres). One frustum width for every cell; seated and
// standing cells differ only in height, so neither wastes half its pixels.
const CARD_W = 1.15;
const SEAT_H = 1.50;      // cell + card height for a seated person
const STAND_H = 2.30;     // cell + card height for a standing (arms-up) one
const FOOT_PAD = 0.05;    // frustum starts this far below the feet
const RISE = 0.44;        // seated: feet rest one step (≈ one rise) below the seat
const COLS = 5;           // baked yaws 0,45,90,135,180; the other side is mirrored

// ---------------------------------------------------------------------------
// Fallback geometry (probes, or a failed bake)
// ---------------------------------------------------------------------------

/** Seated-spectator geometry, one of three LODs (tools/gen_spectator.py). */
function spectatorLOD(level) {
  const src = SPECTATOR_LODS[level];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(src.position.slice(), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(src.normal.slice(), 3));
  return g;
}

const CROWD_PARS = /* glsl */ `
  attribute float aPhase;
  attribute float aScale;
  attribute float aTheta;
  attribute float aEager;
  uniform float uTime;
  uniform float uExcitement;
  uniform float uWavePos;
  uniform float uWaveWidth;
  uniform float uWaveStrength;
  uniform vec3  uFocus;
  uniform float uJeer;        // (v72) 0..1 the stands boo: sit down, stop bouncing, rock side to side
  uniform float uChant;       // (v72) 0..1 the stands chant: everyone stamps on one beat
  varying float vStand;
`;

const CROWD_VERT = /* glsl */ `
  float idle = sin(uTime * 1.7 + aPhase) * 0.018 + sin(uTime * 0.9 + aPhase * 1.7) * 0.012;
  float ex = uExcitement * clamp(aEager, 0.0, 1.0);
  float bounce = abs(sin(uTime * (3.2 + aEager * 2.4) + aPhase)) * 0.085 * ex * (1.0 - uJeer);
  bounce += abs(sin(uTime * 6.2832)) * 0.07 * uChant * clamp(aEager + 0.3, 0.0, 1.0);
  float stand = 0.0;
  if (uWavePos >= 0.0) {
    float d = aTheta - uWavePos;
    d = atan(sin(d), cos(d));
    stand = exp(-(d * d) / (uWaveWidth * uWaveWidth)) * uWaveStrength;
  }
  stand = max(stand, smoothstep(0.55, 1.0, ex) * step(0.45, aEager)) * (1.0 - uJeer);
  vStand = stand;
  transformed.y *= abs(aScale) * (1.0 + stand * 0.55);
  transformed.xz *= abs(aScale);
  transformed.y += idle + bounce + stand * 0.42;
  transformed.x += sin(uTime * 2.4 + aPhase * 3.1) * 0.06 * uJeer * transformed.y;
`;

function makeCrowdMaterial() {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.name = "crowd";
  mat.userData.uniforms = {
    uTime: { value: 0 }, uExcitement: { value: 0.25 },
    uWavePos: { value: -1 }, uWaveWidth: { value: 0.5 }, uWaveStrength: { value: 0 },
    uFocus: { value: new THREE.Vector3() },
    uJeer: { value: 0 }, uChant: { value: 0 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + CROWD_PARS)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + CROWD_VERT);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vStand;");
  };
  mat.customProgramCacheKey = () => "colosseum_crowd_v3";
  return mat;
}

// ---------------------------------------------------------------------------
// Impostor material — lit cards
// ---------------------------------------------------------------------------

/**
 * Cards sampling the baked albedo atlas and lit per pixel from a baked normal
 * atlas under the scene's live sun and hemisphere. MeshBasicMaterial base so
 * fog, tone mapping and boot's crowdDim (material.color) still apply; the
 * lighting is computed here, not by three's light loop, because each card
 * carries its own sun visibility (aShade.y) that a shadow map 60 m wide
 * cannot give the far stands.
 */
function makeImpostorMaterial(colorRT, normalRT, layout) {
  const mat = new THREE.MeshBasicMaterial({ map: colorRT.texture, side: THREE.DoubleSide });
  mat.name = "crowd_impostor";
  mat.userData.uniforms = {
    uTime: { value: 0 },
    uExcitement: { value: 0.25 },
    uWavePos: { value: -1 },
    uWaveWidth: { value: 0.5 },
    uWaveStrength: { value: 0 },
    uFocus: { value: new THREE.Vector3() },
    uPulse: { value: new THREE.Vector3(0, -100, 0) },
    uJeer: { value: 0 }, uChant: { value: 0 },
    uCells: { value: new THREE.Vector4(layout.seatV, layout.standV, layout.S, layout.T) },
    uAtlasPx: { value: new THREE.Vector2(layout.W, layout.H) },
    uNormalAtlas: { value: normalRT.texture },
    uSunDir: { value: new THREE.Vector3(0.4, 0.7, 0.3).normalize() },
    uSunCol: { value: new THREE.Color(3, 2.8, 2.6) },
    uSkyCol: { value: new THREE.Color(0.6, 0.7, 0.9) },
    uGndCol: { value: new THREE.Color(0.7, 0.6, 0.45) },
    uAmb: { value: 0.1 },
    uRecolor: { value: 1 },
  };
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, mat.userData.uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
  attribute float aPhase;
  attribute float aScale;     // body size; NEGATIVE = this seat is mirrored
  attribute float aTheta;     // angle round the bowl (wave, pulse)
  attribute float aEager;     // 0..1 readiness to stand; >= 2 always standing
  attribute float aVariant;   // seatedRow + 16 * standingRow + 256 * secondary colour
  attribute vec3  aTint;      // primary garment colour (linear)
  attribute vec2  aShade;     // x row occlusion, y sun visibility
  uniform float uTime, uExcitement, uWavePos, uWaveWidth, uWaveStrength;
  uniform vec3  uFocus;
  uniform vec3  uPulse;       // theta, start time, strength
  uniform float uJeer, uChant; // (v72) booing / chanting stands
  uniform vec4  uCells;       // seated cell v-height, standing v-height, S, T
  ${SEC_GLSL}
  varying vec2  vAtlasUv;
  varying float vFlip;
  varying vec3  vRight, vFwd, vTint, vTint2;
  varying vec2  vShade;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
  vec3 seatW = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  float eager = clamp(aEager, 0.0, 1.0);
  float ex = uExcitement * eager;
  // --- who is on their feet ------------------------------------------------
  float stand = 0.0;
  if (uWavePos >= 0.0) {
    float d = aTheta - uWavePos;
    d = atan(sin(d), cos(d));
    stand = exp(-(d * d) / (uWaveWidth * uWaveWidth)) * uWaveStrength;
  }
  stand = max(stand, smoothstep(0.55, 1.0, ex) * step(0.45, eager));
  float pd = aTheta - uPulse.x;
  pd = atan(sin(pd), cos(pd));
  float pAge = uTime - uPulse.y;
  float pe = uPulse.z * exp(-(pd * pd) / 0.55) * exp(-max(pAge, 0.0) * 2.0) * step(0.0, pAge);
  stand = max(stand, step(0.6, pe * eager * 1.5));
  // (v72) BOOING STANDS SIT: nobody is on his feet for this fight (the wave and the always-standing excepted)
  stand *= 1.0 - step(0.5, uJeer) * step(aEager, 1.5);
  if (aEager > 1.5) stand = 1.0;
  float up = step(0.5, stand);
  float s = abs(aScale);
  // --- life: settle, shuffle, bounce ----------------------------------------
  float idle = sin(uTime * 1.7 + aPhase) * 0.010 + sin(uTime * 0.9 + aPhase * 1.7) * 0.007;
  float bounce = abs(sin(uTime * (3.4 + eager * 2.6) + aPhase)) * (0.025 + 0.07 * up) * min(1.0, ex + pe) * (1.0 - uJeer);
  // (v72) THE CHANT: the whole bowl stamps on one beat (2 a second), the eager ones on their feet
  bounce += pow(abs(sin(uTime * 6.2832)), 4.0) * 0.06 * uChant * (0.4 + eager);
  // (v72) THE JEER: a sullen rock side to side, each man in his own time (heads shaking, arms waved off)
  float sway = sin(uTime * 0.55 + aPhase * 2.3) * 0.03 + sin(uTime * 2.6 + aPhase * 4.1) * 0.075 * uJeer;
  // --- what they look at: half the arena centre, half the fight -------------
  vec2 toC = -seatW.xz / max(length(seatW.xz), 1e-3);
  vec2 toF = uFocus.xz - seatW.xz;
  toF /= max(length(toF), 1e-3);
  vec2 face = normalize(toC * 0.6 + toF + vec2(1e-4));
  vec2 tc = normalize(cameraPosition.xz - seatW.xz + vec2(1e-5));
  float rel = atan(tc.x, tc.y) - atan(face.x, face.y);
  rel = atan(sin(rel), cos(rel));
  // Baked yaws cover 0..180 deg; the other side is the same bake mirrored,
  // and a mirrored seat flips it again (XOR) so neighbours differ.
  float flip = abs(step(rel, 0.0) - step(aScale, 0.0));
  float col = min(4.0, floor(abs(rel) / 0.7853982 + 0.5));
  float seatRow = mod(aVariant, 16.0);
  float standRow = mod(floor(aVariant / 16.0), 16.0);
  vTint2 = SEC[int(min(floor(aVariant / 256.0), ${SEC.length - 1}.0))];
  float v0 = up > 0.5 ? (uCells.z * uCells.x + standRow * uCells.y) : seatRow * uCells.x;
  float vh = up > 0.5 ? uCells.y : uCells.x;
  float ux = flip > 0.5 ? 1.0 - uv.x : uv.x;
  vAtlasUv = vec2((col + ux) / 5.0, v0 + uv.y * vh);
  vFlip = flip;
  vTint = aTint;
  vShade = aShade;
  // --- the card: upright, turned to the camera about the vertical -----------
  vec3 fwd = vec3(tc.x, 0.0, tc.y);
  vec3 right = vec3(tc.y, 0.0, -tc.x);
  vRight = right;
  vFwd = fwd;
  float cardH = mix(${SEAT_H.toFixed(3)}, ${STAND_H.toFixed(3)}, up);
  // Seated: the card stands at the front edge of the step (hips on the edge,
  // feet on the step below). Standing: back on the tread, feet on it.
  vec3 outw = vec3(-toC.x, 0.0, -toC.y);
  vec3 base = seatW + outw * (0.40 * up) + right * (sway * s);
  base.y += (up > 0.5 ? 0.0 : -${RISE.toFixed(3)}) - ${FOOT_PAD.toFixed(3)} * s + idle + bounce;
  vec3 cornerW = base + right * (position.x * ${CARD_W.toFixed(3)} * s) + vec3(0.0, position.y * cardH * s, 0.0);
`)
      .replace("#include <project_vertex>", `
  vec4 mvPosition = viewMatrix * vec4(cornerW, 1.0);
  gl_Position = projectionMatrix * mvPosition;
`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
  uniform sampler2D uNormalAtlas;
  uniform vec2 uAtlasPx;
  uniform vec3 uSunDir, uSunCol, uSkyCol, uGndCol;
  uniform float uAmb, uRecolor;
  varying vec2 vAtlasUv;
  varying float vFlip;
  varying vec3 vRight, vFwd, vTint, vTint2;
  varying vec2 vShade;`)
      .replace("#include <map_fragment>", `
  vec4 texel = texture2D(map, vAtlasUv);
  // Mip-aware cutout: alpha averages down in the small mips, so a fixed
  // threshold would erode distant people to nothing. Lower it per level.
  vec2 dd = fwidth(vAtlasUv * uAtlasPx);
  float lod = max(0.0, log2(max(max(dd.x, dd.y), 1e-4)));
  if (texel.a < clamp(0.45 - 0.08 * lod, 0.14, 0.45)) discard;
  vec3 c = texel.rgb;
  // Normal atlas: rg = view normal xy, b = primary garment, a = secondary
  // (baked from tools/gen_crowd_masks.py). Garment texels hold a neutral
  // fold shade at 0.5 = the garment's mean brightness, so the seat's colour
  // is painted at the cloth's own shading.
  vec4 na = texture2D(uNormalAtlas, vAtlasUv);
  float w1 = na.b, w2 = na.a;
  float fold = dot(c, vec3(0.2126, 0.7152, 0.0722)) * 2.0;
  vec3 t1 = uRecolor > 0.5 ? vTint : vec3(0.42, 0.40, 0.36);
  vec3 t2 = uRecolor > 0.5 ? vTint2 : vec3(0.42, 0.40, 0.36);
  c = c * max(0.0, 1.0 - w1 - w2) + (t1 * w1 + t2 * w2) * fold;
  vec3 n;
  n.xy = na.rg * 2.0 - 1.0;
  n.z = sqrt(max(0.0, 1.0 - dot(n.xy, n.xy)));
  n.x = vFlip > 0.5 ? -n.x : n.x;
  vec3 nW = normalize(vRight * n.x + vec3(0.0, n.y, 0.0) + vFwd * n.z);
  float ndl = max(dot(nW, uSunDir), 0.0);
  vec3 irr = uSunCol * (ndl * vShade.y) + mix(uGndCol, uSkyCol, nW.y * 0.5 + 0.5);
  vec3 lit = c * (irr * RECIPROCAL_PI + uAmb) * vShade.x;
  diffuseColor = vec4(lit * diffuse, 1.0);
`);
    mat.userData.shader = shader;
  };
  mat.customProgramCacheKey = () => "colosseum_crowd_impostor_v4";
  return mat;
}

// ---------------------------------------------------------------------------
// Crowd
// ---------------------------------------------------------------------------

export class Crowd {
  /**
   * @param {THREE.Scene|THREE.Group} parent
   * @param {object} opts  { quality, seed, spec, sky }
   *   sky — the Sky (sun + hemisphere). Optional: without it the cards keep a
   *         fixed afternoon light (headless probes).
   */
  constructor(parent, { quality = "high", seed = 4242, spec = ARENA, sky = null } = {}) {
    this.parent = parent;
    this.spec = spec;
    this.sky = sky;
    this.rnd = mulberry32(seed);
    this.quality = quality;

    // Population scales with quality. Even 'low' keeps a full ring of people —
    // an empty Colosseum is worse than a coarse one — it just thins the rows.
    this.budget = { low: 5000, medium: 11000, high: 18000, ultra: 26000 }[quality] || 18000;

    this.mat = makeCrowdMaterial();
    this.group = new THREE.Group();
    this.group.name = "crowd";
    parent.add(this.group);

    this.excitement = 0.25;
    this.targetExcitement = 0.25;
    this.wave = { active: false, pos: 0, speed: 2.4, laps: 0, maxLaps: 1, strength: 0 };
    this.focus = new THREE.Vector3(0, 0, 0);
    this.pulse = new THREE.Vector3(0, -100, 0);
    this._t = 0;
    this._sunKey = "";

    this._build();
  }

  // -- seating ---------------------------------------------------------------

  /**
   * Seats, decided once. Fill order is by what the camera resolves: the
   * podium and the first maenianum are seated to their tier density, the
   * upper two tiers share what is left of the budget. Radial stairways cut
   * every tier (40 of them, staggered between the lower and upper maeniana as
   * the real cavea's were), the boxes on the short axis are cleared, and a
   * standing row lines the top.
   */
  _seatPlan() {
    const spec = this.spec;
    const layout = caveaLayout(spec);
    const pitch = spec.crowd.seatPitch;
    const rows = [];
    layout.forEach((tier, ti) => {
      for (let r = 0; r < tier.rows; r++) {
        const edgeA = tier.startA + r * tier.run, edgeB = tier.startB + r * tier.run;
        // Hips just behind the step's front edge (the card itself is placed
        // relative to this in the shader).
        const a = edgeA + 0.15, b = edgeB + 0.15;
        const y = tier.startY + (r + 1) * tier.rise;
        const perim = ellipsePerimeter(a, b);
        // The podium tier's spec density (0.62, "sparse and grand") left a
        // metre of bare marble between senators — read from the sand as an
        // empty front row. Bisellia were wide, not empty: 0.8.
        const density = ti === 0 ? Math.max(0.8, tier.density) : tier.density;
        rows.push({ a, b, y, ti, r, tier, perim, cap: Math.floor((perim / pitch) * density),
          rowFrac: tier.rows > 1 ? r / (tier.rows - 1) : 0 });
      }
    });
    const top = layout[layout.length - 1];
    // The rail: people standing along the back of the summum.
    const railA = top.endA - 0.35, railB = top.endB - 0.35;
    const railPerim = ellipsePerimeter(railA, railB);
    rows.push({ a: railA, b: railB, y: top.endY, ti: layout.length - 1, r: top.rows, tier: top,
      perim: railPerim, cap: Math.floor((railPerim / 0.7) * 0.75), rowFrac: 1, rail: true });

    // Occupancy: near tiers full, the rest scaled to the budget.
    const NEAR = 2;
    const nearCap = rows.filter((r) => r.ti < NEAR && !r.rail).reduce((n, r) => n + r.cap, 0);
    const farCap = rows.filter((r) => r.ti >= NEAR || r.rail).reduce((n, r) => n + r.cap, 0);
    const nearOcc = Math.min(1, (this.budget * 0.8) / Math.max(1, nearCap));
    const farOcc = Math.max(0.08, Math.min(1, (this.budget - nearCap * nearOcc) / Math.max(1, farCap)));
    return { layout, rows, nearOcc, farOcc, NEAR };
  }

  _build() {
    const { rows, nearOcc, farOcc, NEAR } = this._seatPlan();
    const rnd = this.rnd;
    const AISLES = 40;
    const seats = [];
    for (const row of rows) {
      const occ = (row.ti < NEAR && !row.rail) ? nearOcc : farOcc;
      const n = Math.max(0, Math.floor(row.cap * occ));
      if (!n) continue;
      // Aisle half-width as an angle on this row (~0.55 m each side).
      const meanR = row.perim / TAU;
      const aisleHalf = 0.55 / meanR;
      const aisleOff = row.ti < NEAR ? 0 : 0.5;          // staggered upper stairways
      const off = rnd() * TAU;
      for (let i = 0; i < n; i++) {
        const t = off + ((i + (rnd() - 0.5) * 0.5) / n) * TAU;
        const tw = ((t % TAU) + TAU) % TAU;
        if (!row.rail) {
          const k = tw / TAU * AISLES - aisleOff;
          const frac = Math.abs(k - Math.round(k)) * (TAU / AISLES);
          if (frac < aisleHalf) continue;
        }
        // Nobody sits on a grid: a few centimetres forward or back on the
        // tread, and in the upper tiers the odd seat is empty.
        const uj = rnd(), ue = rnd();
        if (row.ti >= NEAR && !row.rail && ue < 0.05) continue;
        const dr = (uj - 0.5) * (row.ti === 0 ? 0.10 : 0.16);
        const x = (row.a + dr) * Math.cos(t), z = (row.b + dr) * Math.sin(t);
        // The emperor's box (north, -z) and the editor's (south, +z) stand on
        // the podium tier over the beast gates: nobody sits inside them.
        if (row.ti === 0 && Math.abs(x) < (z < 0 ? 8.2 : 6.2)) continue;
        seats.push({
          x, y: row.y, z, theta: Math.atan2(z, x), tier: row.ti, rowIndex: row.r,
          rowFrac: row.rowFrac, rail: !!row.rail,
          u: [rnd(), rnd(), rnd(), rnd(), rnd(), rnd(), rnd()],
        });
      }
    }
    // The emperor's party in the pulvinar (north) and the editor of the games
    // in his box (south), on the box floors built by dressing.js. BOX_SEATS
    // puts the front row just behind the balustrade and the emperor (and the
    // editor) on a dais behind them, where the arena floor can see them.
    for (const v of BOX_SEATS) {
      seats.push({ x: v.x, y: v.y, z: v.z, theta: Math.atan2(v.z, v.x), tier: 0, rowIndex: 0, rowFrac: 0, rail: false,
        vip: true, emperor: !!v.emperor, u: [rnd(), rnd(), 0, rnd(), rnd(), 0.99, rnd()] });
    }
    this.seats = seats;
    this.count = seats.length;
    this.tierCounts = {
      near: seats.filter((s) => s.tier === 0).length,
      mid: seats.filter((s) => s.tier === 1 || s.tier === 2).length,
      far: seats.filter((s) => s.tier >= 3).length,
    };

    // Fallback (pre-bake / headless): the geometric figure, LOD by tier.
    const palette = this.spec.crowd.palette.map((h) => new THREE.Color(h));
    this.parts = {};
    const pick = (lo, hi) => seats.filter((s) => s.tier >= lo && s.tier < hi);
    this.parts.near = this._makeSectors(spectatorLOD(0), pick(0, 1), (inst, ss) => this._fallbackAttrs(inst, ss, palette), "crowd_near");
    this.parts.mid = this._makeSectors(spectatorLOD(1), pick(1, 3), (inst, ss) => this._fallbackAttrs(inst, ss, palette), "crowd_mid");
    this.parts.far = this._makeSectors(spectatorLOD(2), pick(3, 99), (inst, ss) => this._fallbackAttrs(inst, ss, palette), "crowd_far");
  }

  /** Split seats into 16 angular wedges, each its own cullable InstancedMesh. */
  _makeSectors(geo, seats, fillAttrs, name, material = this.mat) {
    if (!seats.length) return [];
    const SECTORS = 16;
    const buckets = Array.from({ length: SECTORS }, () => []);
    for (const s of seats) {
      const a = Math.atan2(s.z, s.x);
      buckets[Math.min(SECTORS - 1, Math.floor(((a + Math.PI) / TAU) * SECTORS))].push(s);
    }
    const out = [];
    buckets.forEach((b, i) => {
      if (!b.length) return;
      // One geometry per wedge: instance attributes live on the geometry.
      const g = geo.clone();
      const inst = new THREE.InstancedMesh(g, material, b.length);
      inst.name = `${name}_s${i}`;
      inst.castShadow = false;
      inst.receiveShadow = false;
      inst.frustumCulled = true;
      inst.instanceMatrix.setUsage(THREE.StaticDrawUsage);
      const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
      const pos = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
      b.forEach((s, k) => {
        q.setFromAxisAngle(up, Math.atan2(-s.x, -s.z));
        pos.set(s.x, s.y, s.z);
        m.compose(pos, q, one);
        inst.setMatrixAt(k, m);
      });
      inst.userData.seats = b;
      fillAttrs(inst, b);
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      if (inst.boundingSphere) inst.boundingSphere.radius += 2.6;
      this.group.add(inst);
      out.push(inst);
    });
    geo.dispose();
    return out;
  }

  _fallbackAttrs(inst, seats, palette) {
    const n = seats.length, g = inst.geometry;
    const phase = new Float32Array(n), sc = new Float32Array(n), th = new Float32Array(n),
      eg = new Float32Array(n), col = new Float32Array(n * 3);
    seats.forEach((s, i) => {
      phase[i] = s.u[0] * TAU;
      sc[i] = 0.88 + s.u[1] * 0.24;
      th[i] = s.theta;
      eg[i] = Math.min(1, 0.25 + s.u[2] * 0.75 + s.tier * 0.06);
      const c = palette[(s.u[3] * palette.length) | 0];
      const ao = 1 - s.rowFrac * 0.3;
      col[i * 3] = c.r * ao; col[i * 3 + 1] = c.g * ao; col[i * 3 + 2] = c.b * ao;
    });
    g.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
    g.setAttribute("aScale", new THREE.InstancedBufferAttribute(sc, 1));
    g.setAttribute("aTheta", new THREE.InstancedBufferAttribute(th, 1));
    g.setAttribute("aEager", new THREE.InstancedBufferAttribute(eg, 1));
    g.setAttribute("color", new THREE.InstancedBufferAttribute(col, 3));
  }

  // -- reactions ------------------------------------------------------------

  /** Set the crowd's arousal (0..1). It swells and settles unless `instant`. */
  setExcitement(v, instant = false) {
    this.targetExcitement = Math.max(0, Math.min(1, v));
    if (instant) this.excitement = this.targetExcitement;
  }

  /**
   * Bump excitement by a delta that decays back down over time. A big
   * reaction (a heavy hit, a kill, a lift opening) also sends a ripple of
   * bounce, and the eager ones to their feet, through the side of the bowl
   * nearest the action.
   */
  react(amount) {
    this.targetExcitement = Math.min(1, this.targetExcitement + amount);
    if (amount >= 0.4) {
      const { a, b } = this.spec.floor;
      this.pulse.set(Math.atan2(this.focus.z / b, this.focus.x / a), this._t, Math.min(1, amount));
    }
  }

  /** Kick off a Mexican wave travelling round the bowl. */
  startWave({ laps = 1, speed = 2.6, strength = 1, width = 0.6 } = {}) {
    Object.assign(this.wave, { active: true, pos: -Math.PI, laps: 0, maxLaps: laps, speed, strength, width });
  }

  /** Point the crowd's attention at a world position (usually the player). */
  lookAt(v3) {
    this.focus.copy(v3);
  }

  /**
   * (v72) THE STANDS AS A JUDGE: `jeer` 0..1 (booing: they sit, stop bouncing and rock in disgust) and
   * `chant` 0..1 (a great stretch: the bowl stamps on one beat). Eased toward the target in update().
   */
  setMood({ jeer = 0, chant = 0 } = {}) { this._jeerTo = Math.max(0, Math.min(1, jeer)); this._chantTo = Math.max(0, Math.min(1, chant)); }

  update(dt) {
    this._t += dt;
    this.jeer = (this.jeer || 0) + ((this._jeerTo || 0) - (this.jeer || 0)) * Math.min(1, 3.0 * dt);
    this.chant = (this.chant || 0) + ((this._chantTo || 0) - (this.chant || 0)) * Math.min(1, 4.0 * dt);
    const rate = this.targetExcitement > this.excitement ? 4.5 : 1.1;
    this.excitement += (this.targetExcitement - this.excitement) * Math.min(1, rate * dt);
    // (v72) the resting arousal follows the crowd's mood when a bout sets it (view/drama.js tickMood)
    this.targetExcitement += ((this.rest ?? 0.22) - this.targetExcitement) * Math.min(1, 0.35 * dt);

    if (this.wave.active) {
      this.wave.pos += this.wave.speed * dt;
      if (this.wave.pos > Math.PI) {
        this.wave.pos -= TAU;
        this.wave.laps++;
        if (this.wave.laps >= this.wave.maxLaps) this.wave.active = false;
      }
    }

    const mats = this._impostorMat ? [this.mat, this._impostorMat] : [this.mat];
    for (const m of mats) {
      const u = m.userData.uniforms;
      u.uTime.value = this._t;
      u.uExcitement.value = this.excitement;
      u.uWavePos.value = this.wave.active ? this.wave.pos : -1;
      u.uWaveWidth.value = this.wave.width || 0.6;
      u.uWaveStrength.value = this.wave.active ? this.wave.strength : 0;
      u.uFocus.value.copy(this.focus);
      if (u.uPulse) u.uPulse.value.copy(this.pulse);
      if (u.uJeer) { u.uJeer.value = this.jeer; u.uChant.value = this.chant; }
    }
    if (this._impostorMat) this._syncLight();
  }

  /**
   * Copy the live sun and hemisphere into the card shader (a few uniform
   * writes), and when the sun has MOVED (a new hour: once per bout) recompute
   * every seat's sun visibility against the building. That loop is the only
   * per-seat CPU work after boot, and it runs on a time-of-day change.
   */
  _syncLight() {
    const sky = this.sky;
    if (!sky || !sky.sun) return;
    const u = this._impostorMat.userData.uniforms;
    const sun = sky.sun;
    const d = u.uSunDir.value.copy(sun.position).sub(sun.target.position).normalize();
    u.uSunCol.value.copy(sun.color).multiplyScalar(sun.intensity);
    if (sky.hemi) {
      u.uSkyCol.value.copy(sky.hemi.color).multiplyScalar(sky.hemi.intensity);
      u.uGndCol.value.copy(sky.hemi.groundColor).multiplyScalar(sky.hemi.intensity);
    }
    // Stand-in for the environment light the stone receives (env map IBL).
    const envI = (sky.scene && sky.scene.environmentIntensity) ?? 0.8;
    u.uAmb.value = 0.24 * envI;
    const key = `${d.x.toFixed(3)},${d.y.toFixed(3)},${d.z.toFixed(3)}`;
    if (key !== this._sunKey) {
      this._sunKey = key;
      this._computeSun(d);
    }
  }

  _computeSun(d) {
    const dir = { x: d.x, y: d.y, z: d.z };
    for (const inst of this.parts.cards || []) {
      const a = inst.geometry.getAttribute("aShade");
      const seats = inst.userData.seats;
      for (let i = 0; i < seats.length; i++) {
        const s = seats[i];
        // Head and chest: half-lit when the shadow line crosses the body.
        const h1 = sunlitAt(s.x, s.z, dir, s.y + 0.85) ? 0.5 : 0;
        const h2 = sunlitAt(s.x, s.z, dir, s.y + 0.35) ? 0.5 : 0;
        // The podium tier sits under the striped awning (dressing.js): only
        // a low sun reaches under its edge, and then only the front rows.
        const awning = s.tier === 0 && !s.vip ? (d.y > 0.55 ? 0.15 : s.rowIndex <= 1 ? 0.7 : 0.3) : 1;
        a.setY(i, (h1 + h2) * awning);
      }
      a.needsUpdate = true;
    }
  }

  // -- the bake --------------------------------------------------------------

  /**
   * Photograph the civilians into the atlases and move every seat onto lit
   * cards.
   *
   * Atlas layout: 5 columns (yaw 0, 45, 90, 135, 180 deg; the other side is
   * the mirror image). Rows from the bottom: every seated person upright,
   * then the same people leaning forward, then every standing person. Seated
   * cells are 1.15 x 1.50 m, standing cells 1.15 x 2.30 m, at one pixel
   * density, so neither wastes half its texels. Two targets: albedo (sRGB)
   * and view-space normals at half resolution (linear); both mipmapped.
   *
   * @param {object} opts
   *   makeBody  () => Actor — the fallback body (the player's own gladiator)
   *   people    [{ scene, cheer, file }] — Meshy civilians; `file` keys
   *             PEOPLE_META (height, sex, pairing).
   */
  bakeImpostors(renderer, fighterLib, { makeBody = null, people = null } = {}) {
    if (this._impostorMat) return false;
    const civ = (people || []).filter((p) => p && p.scene);
    const calm = civ.filter((p) => !p.cheer);
    const cheer = civ.filter((p) => p.cheer);
    const useCivilians = calm.length >= 1 && cheer.length >= 1;
    if (!useCivilians && (!fighterLib || !fighterLib.scene || !makeBody)) return false;

    const meta = (p) => PEOPLE_META[p.file] || { sex: "m", h: p.cheer ? 1.95 : 1.26 };

    // Subjects: [{obj, kind:'seat'|'stand', h, lean}]
    let seated = [], standing = [], actorBody = null;
    if (useCivilians) {
      for (const p of calm) seated.push({ obj: p.scene, h: meta(p).h, lean: 0, person: p });
      for (const p of calm) seated.push({ obj: p.scene, h: meta(p).h, lean: 0.24, person: p });
      for (const p of cheer) standing.push({ obj: p.scene, h: meta(p).h, lean: 0, person: p });
    } else {
      actorBody = makeBody();
      seated = [{ obj: actorBody.root, h: 1.45, lean: 0 }];
      standing = [{ obj: actorBody.root, h: 1.80, lean: 0 }];
    }
    const S = seated.length, T = standing.length;

    // Pixel density: as sharp as fits a 4096-tall atlas.
    const PX = Math.min(168, Math.floor(4096 / (S * SEAT_H + T * STAND_H)));
    const cellW = Math.round(CARD_W * PX), seatPx = Math.round(SEAT_H * PX), standPx = Math.round(STAND_H * PX);
    const W = COLS * cellW, H = S * seatPx + T * standPx;

    const mk = (w, h, srgb) => {
      const rt = new THREE.WebGLRenderTarget(w, h, {
        samples: 0, generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      });
      rt.texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      rt.texture.anisotropy = 2;
      return rt;
    };
    const colorRT = mk(W, H, true);
    const normalRT = mk(Math.max(8, W >> 1), Math.max(8, H >> 1), false);

    const stage = new THREE.Scene();
    const norm = (obj, h) => {
      obj.position.set(0, 0, 0);
      obj.rotation.set(0, 0, 0);
      obj.scale.setScalar(1);
      obj.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(obj);
      obj.scale.setScalar(h / Math.max(0.05, box.max.y - box.min.y));
      obj.updateMatrixWorld(true);
      const b2 = new THREE.Box3().setFromObject(obj);
      obj.position.x -= (b2.min.x + b2.max.x) / 2;
      obj.position.z -= (b2.min.z + b2.max.z) / 2;
      obj.position.y -= b2.min.y;
    };
    // yaw -> [lean pivot at the hips] -> normalised subject
    const rig = (sub) => {
      const yaw = new THREE.Group(), pivot = new THREE.Group(), inner = new THREE.Group();
      norm(sub.obj, sub.h);
      inner.add(sub.obj);
      pivot.position.y = 0.48;
      inner.position.y = -0.48;
      pivot.rotation.x = sub.lean;
      pivot.add(inner);
      yaw.add(pivot);
      return yaw;
    };

    // Material passes: albedo (unlit) and view-space normals.
    const meshes = [];
    const allObjs = new Set([...seated, ...standing].map((s) => s.obj));
    for (const o of allObjs) o.traverse((m) => { if (m.isMesh) meshes.push(m); });
    const orig = new Map(meshes.map((m) => [m, m.material]));
    // Garment masks (gen_crowd_masks.py), one per civilian file.
    const fileOf = new Map();
    for (const s of [...seated, ...standing]) {
      if (s.person && s.person.file) s.obj.traverse((m) => { if (m.isMesh) fileOf.set(m, s.person.file); });
    }
    const masks = new Map();
    for (const f of new Set(fileOf.values())) masks.set(f, maskTexture(f));
    const maskOf = (m) => masks.get(fileOf.get(m)) || null;
    const statsOf = (m) => (CROWD_MASKS[fileOf.get(m)] || {}).stats || {};
    // Albedo pass: the model's own colour, except that garment texels are
    // written as a neutral fold shade (0.5 = the garment's median brightness)
    // and the baked bench is cut away.
    const albedo = new Map(meshes.map((m) => {
      const src = Array.isArray(m.material) ? m.material[0] : m.material;
      const mat = new THREE.MeshBasicMaterial({
        map: src.map || null, color: src.color ? src.color.clone() : new THREE.Color(1, 1, 1),
        vertexColors: !!src.vertexColors, side: THREE.DoubleSide,
        alphaTest: src.alphaTest || 0, transparent: false,
      });
      const mk = maskOf(m), st = statsOf(m);
      if (mk && mat.map) {
        const L = new THREE.Vector2((st["1"] && st["1"].L) || 0.4, (st["2"] && st["2"].L) || 0.4);
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uMask = { value: mk };
          sh.uniforms.uL = { value: L };
          sh.fragmentShader = sh.fragmentShader
            .replace("#include <common>", "#include <common>\nuniform sampler2D uMask;\nuniform vec2 uL;")
            .replace("#include <map_fragment>", `#include <map_fragment>
  vec4 mk = texture2D(uMask, vMapUv);
  if (mk.b > 0.5) discard;
  float lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  vec3 f1 = vec3(min(1.0, 0.5 * lum / uL.x)), f2 = vec3(min(1.0, 0.5 * lum / uL.y));
  diffuseColor.rgb = diffuseColor.rgb * max(0.0, 1.0 - mk.r - mk.g) + f1 * mk.r + f2 * mk.g;`);
        };
        mat.customProgramCacheKey = () => "crowd_bake_albedo_mask";
      }
      return [m, mat];
    }));
    // Normal + garment pass: rg = view-space normal xy, b = primary garment
    // weight, a = secondary. Written raw (no blending) so alpha survives.
    const NVS = `varying vec3 vN; varying vec2 vUv;
      void main() { vN = normalize(normalMatrix * normal); vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const NFS = `uniform sampler2D uMask; uniform float uHasMask; varying vec3 vN; varying vec2 vUv;
      void main() {
        vec4 m = uHasMask > 0.5 ? texture2D(uMask, vUv) : vec4(0.0);
        if (m.b > 0.5) discard;
        vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
        gl_FragColor = vec4(n.xy * 0.5 + 0.5, m.r, m.g);
      }`;
    const normalMats = new Map();
    const normalMat = (m) => {
      if (m.isSkinnedMesh) {
        // fallback body (the gladiator): plain normals, no garments
        if (!normalMats.has("skinned")) {
          const nm = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide, blending: THREE.NoBlending });
          nm.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace(/}\s*$/, "  gl_FragColor = vec4(gl_FragColor.xy, 0.0, 0.0);\n}"); };
          normalMats.set("skinned", nm);
        }
        return normalMats.get("skinned");
      }
      const key = fileOf.get(m) || "none";
      if (!normalMats.has(key)) {
        const mk = maskOf(m);
        normalMats.set(key, new THREE.ShaderMaterial({
          vertexShader: NVS, fragmentShader: NFS, side: THREE.DoubleSide, blending: THREE.NoBlending,
          uniforms: { uMask: { value: mk }, uHasMask: { value: mk ? 1 : 0 } },
        }));
      }
      return normalMats.get(key);
    };

    const cams = {
      seat: new THREE.OrthographicCamera(-CARD_W / 2, CARD_W / 2, SEAT_H - FOOT_PAD, -FOOT_PAD, 0.1, 20),
      stand: new THREE.OrthographicCamera(-CARD_W / 2, CARD_W / 2, STAND_H - FOOT_PAD, -FOOT_PAD, 0.1, 20),
    };
    for (const c of Object.values(cams)) { c.position.set(0, 0, 6); c.lookAt(0, 0, 0); c.updateMatrixWorld(); }

    const cells = [];
    let vy = 0;
    seated.forEach((s) => { cells.push({ sub: s, cam: cams.seat, y: vy, h: seatPx }); vy += seatPx; });
    standing.forEach((s) => { cells.push({ sub: s, cam: cams.stand, y: vy, h: standPx }); vy += standPx; });

    const prevRT = renderer.getRenderTarget();
    const prevClearCol = new THREE.Color();
    renderer.getClearColor(prevClearCol);
    const prevClearA = renderer.getClearAlpha();
    const prevAuto = renderer.autoClear;
    const prevSort = renderer.sortObjects;
    const prevShadow = renderer.shadowMap.enabled;
    renderer.shadowMap.enabled = false;

    // Cells are addressed through the TARGET's own viewport/scissor:
    // renderer.setViewport multiplies by the canvas pixel ratio even while a
    // render target is bound, which on a 1.25-DPR screen spreads every cell
    // 25 % past its slot.
    const pass = (rt, scale, setMat, clear) => {
      for (const m of meshes) m.material = setMat(m);
      renderer.setClearColor(clear, 0);
      renderer.autoClear = false;
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissor.set(0, 0, rt.width, rt.height);
      rt.scissorTest = false;
      renderer.setRenderTarget(rt);
      renderer.clear();
      for (const cell of cells) {
        const r = rig(cell.sub);
        stage.add(r);
        for (let col = 0; col < COLS; col++) {
          r.rotation.y = (col / 8) * TAU;            // 45-degree steps, 0..180
          r.updateMatrixWorld(true);
          const x = Math.round(col * cellW * scale), y = Math.round(cell.y * scale);
          const w = Math.round(cellW * scale), h = Math.round(cell.h * scale);
          rt.viewport.set(x, y, w, h);
          rt.scissor.set(x, y, w, h);
          rt.scissorTest = true;
          renderer.setRenderTarget(rt);
          renderer.render(stage, cell.cam);
        }
        stage.remove(r);
      }
      rt.viewport.set(0, 0, rt.width, rt.height);
      rt.scissor.set(0, 0, rt.width, rt.height);
      rt.scissorTest = false;
    };
    try {
      // The clear colour bleeds into the edge texels of every mip: a neutral
      // crowd tone instead of black, so distant people get no dark halo.
      pass(colorRT, 1, (m) => albedo.get(m), new THREE.Color(0.32, 0.27, 0.21));
      pass(normalRT, normalRT.width / W, normalMat, new THREE.Color(0.5, 0.5, 0.0));
    } finally {
      for (const m of meshes) m.material = orig.get(m);
      for (const mat of albedo.values()) mat.dispose();
      for (const mat of normalMats.values()) mat.dispose();
      for (const t of masks.values()) if (t) t.dispose();
      renderer.autoClear = prevAuto;
      renderer.sortObjects = prevSort;
      renderer.shadowMap.enabled = prevShadow;
      renderer.setRenderTarget(prevRT);
      renderer.setClearColor(prevClearCol, prevClearA);
    }

    // --- who sits where ----------------------------------------------------
    const seatIdx = (lean, i) => (lean ? calm.length : 0) + i;
    const calmMeta = useCivilians ? calm.map(meta) : [{ sex: "m" }];
    const cheerMeta = useCivilians ? cheer.map(meta) : [{ sex: "m" }];
    const senators = calmMeta.map((m, i) => (m.role === "senator" ? i : -1)).filter((i) => i >= 0);
    const others = calmMeta.map((m, i) => (m.role === "senator" ? -1 : i)).filter((i) => i >= 0);
    const standFor = (ci, u) => {
      if (!useCivilians) return 0;
      const pair = calmMeta[ci].pair;
      const pi = cheer.findIndex((p) => p.file && p.file === pair);
      if (pi >= 0) return pi;
      const same = cheerMeta.map((m, i) => (m.sex === calmMeta[ci].sex && m.role !== "senator" ? i : -1)).filter((i) => i >= 0);
      const pool = same.length ? same : cheerMeta.map((_, i) => i);
      return pool[Math.floor(u * pool.length) % pool.length];
    };

    const layout = { seatV: seatPx / H, standV: standPx / H, S, T, W, H };
    this._impostorMat = makeImpostorMaterial(colorRT, normalRT, layout);

    // Replace the fallback figures: one card mesh per wedge, all tiers.
    for (const k of ["near", "mid", "far"]) {
      for (const p of this.parts[k] || []) { p.geometry.dispose(); this.group.remove(p); }
      this.parts[k] = [];
    }
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0);
    this.parts.cards = this._makeSectors(quad, this.seats, (inst, seats) => {
      const n = seats.length, g = inst.geometry;
      const phase = new Float32Array(n), sc = new Float32Array(n), th = new Float32Array(n),
        eg = new Float32Array(n), vr = new Float32Array(n), tint = new Float32Array(n * 3),
        shade = new Float32Array(n * 2);
      seats.forEach((s, i) => {
        const u = s.u;
        phase[i] = u[0] * TAU;
        // Build: 0.9..1.1, a few children and big men at the ends.
        const build = 0.9 + u[1] * 0.2 + (u[5] > 0.96 ? -0.12 : 0);
        sc[i] = build * (u[4] < 0.5 ? -1 : 1);
        th[i] = s.theta;
        // Who: senators are a share of the podium (with their wives and the
        // equestrians beside them, not a solid white row), rarely elsewhere.
        const senP = s.tier === 0 ? (s.rowIndex <= 2 ? 0.28 : 0.2) : 0.02;
        let ci;
        if (useCivilians && senators.length && u[2] < senP) ci = senators[Math.floor(u[3] * senators.length) % senators.length];
        else if (useCivilians && others.length) ci = others[Math.floor(u[3] * others.length) % others.length];
        else ci = 0;
        if (s.vip && useCivilians && senators.length) ci = senators[0];
        const isSen = useCivilians && calmMeta[ci].role === "senator";
        const lean = useCivilians && !s.vip && u[5] < (isSen ? 0.25 : 0.45);
        const row = useCivilians ? seatIdx(lean, ci) : 0;
        // Eagerness: the cheap seats stand first; senators keep their dignity
        // unless a standing bake of them exists.
        const senHasPair = isSen && cheer.some((p) => p.file === calmMeta[ci].pair);
        eg[i] = s.rail ? 2.0 : isSen && !senHasPair ? 0.1 : Math.min(1, 0.2 + u[2] * 0.6 + s.tier * 0.08);
        // Clothes: two colours per seat, used by BOTH the seated and the
        // standing card, so a person stands up in what they sat in.
        const pick = (r) => { r = (r % 1) * CLOTH_W; for (const e of CLOTH) { r -= e[3]; if (r <= 0) return e; } return CLOTH[0]; };
        const r1 = (u[3] * 7919 + u[0] * 104729) % 1, r2 = u[6] ?? ((u[1] * 3571) % 1);
        let c, sec;
        if (s.emperor) { c = EMPEROR.tint; sec = EMPEROR.sec; }
        else if (isSen) { c = TOGA[Math.floor(r1 * TOGA.length) % TOGA.length]; sec = CLAVUS[Math.floor(r2 * CLAVUS.length) % CLAVUS.length]; }
        else if (u[1] < 0.12 && useCivilians) {
          // one in eight wears what the model was made in
          const st = (CROWD_MASKS[calm[ci].file] || {}).stats || {};
          c = (st["1"] && st["1"].rgb) || pick(r1);
          sec = Math.floor(r2 * 3) % 3;                  // linen, cream, saffron
        } else {
          c = pick(r1);
          // secondary: linen and cream mostly, a dyed one now and then
          sec = r2 < 0.55 ? 0 : r2 < 0.75 ? 1 : 2 + Math.floor(((r2 - 0.75) / 0.25) * 6) % 6;
        }
        vr[i] = row + 16 * standFor(ci, u[4]) + 256 * sec;
        tint[i * 3] = c[0]; tint[i * 3 + 1] = c[1]; tint[i * 3 + 2] = c[2];
        // Row occlusion: the back of each tier sits under the next tier's
        // people; the far tiers lose a little more to haze and to scale.
        shade[i * 2] = 1 - s.rowFrac * 0.22 - (s.tier >= 3 ? 0.05 : 0) + (u[0] - 0.5) * 0.08;
        shade[i * 2 + 1] = 1;
      });
      g.setAttribute("aPhase", new THREE.InstancedBufferAttribute(phase, 1));
      g.setAttribute("aScale", new THREE.InstancedBufferAttribute(sc, 1));
      g.setAttribute("aTheta", new THREE.InstancedBufferAttribute(th, 1));
      g.setAttribute("aEager", new THREE.InstancedBufferAttribute(eg, 1));
      g.setAttribute("aVariant", new THREE.InstancedBufferAttribute(vr, 1));
      g.setAttribute("aTint", new THREE.InstancedBufferAttribute(tint, 3));
      g.setAttribute("aShade", new THREE.InstancedBufferAttribute(shade, 2));
    }, "crowd_cards", this._impostorMat);

    this._atlas = colorRT;
    this._normalAtlas = normalRT;
    this._atlasLayout = layout;
    this._people = S + T;
    this._sunKey = "";
    if (this.sky) this._syncLight();
    return true;
  }

  /**
   * Live stats for the perf HUD / verification hooks. `instances` is the
   * ACTUAL seated population (aisles, boxes and the rail included).
   */
  stats() {
    const all = ["near", "mid", "far", "cards"].flatMap((k) => this.parts[k] || []);
    const tris = all.reduce((n, m) => n + m.count * (m.geometry.index ? m.geometry.index.count / 3 : m.geometry.attributes.position.count / 3), 0);
    return {
      instances: this.count,
      count: this.count,
      budget: this.budget,
      near: this.tierCounts.near,
      mid: this.tierCounts.mid,
      far: this.tierCounts.far,
      drawCalls: all.length,
      sectors: all.length,
      visibleSectors: all.filter((m) => m.visible).length,
      tris: Math.round(tris),
      people: this._people || 0,
      atlas: this._atlas ? [this._atlas.width, this._atlas.height] : null,
      excitement: +this.excitement.toFixed(3),
      wave: this.wave.active,
    };
  }

  dispose() {
    for (const k of ["near", "mid", "far", "cards"]) {
      for (const p of this.parts[k] || []) { p.geometry.dispose(); this.group.remove(p); }
    }
    this.mat.dispose();
    if (this._impostorMat) this._impostorMat.dispose();
    if (this._atlas) this._atlas.dispose();
    if (this._normalAtlas) this._normalAtlas.dispose();
    this.parent.remove(this.group);
  }
}
