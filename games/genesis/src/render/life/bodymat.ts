// GENESIS — the animated body material (CONTRACT.md §15.6 "GPU vertex animation"): every person and animal is posed
// in the vertex shader from per-instance (animation A, animation B, blend, phase), so thousands of instanced bodies
// animate with no CPU skinning.
//
//   * Each body plan (render/gen/bodygen.ts) has bones with rest pivots and parents (uniform arrays per mesh). A
//     vertex belongs to up to two bones (blended at the joints); its position is rotated about each pivot of its bone
//     chain, child first, then the root pose (bob, crouch, kneel, lie down, swim, tumble) is applied.
//   * Joint angles come from per-plan pose functions of (state, cycle angle) for every AnimState: walk, run, flee,
//     carry (load on the chest, shoulder, head or back), work, build (hammer), chop (overhead swing), dig (hoe), fish,
//     pray (kneeling bow), mourn, sleep (on the side), sit, eat, teach (gesturing), dance, cheer, fight, swim, dead,
//     held, thrown, idle (breathing, weight shift, looking about); quadrupeds walk / trot / gallop, graze, sleep;
//     birds flap and glide; fish undulate (whales pitch); insects whir; rays ripple; drifters pulse.
//   * Two states are posed and their angles blended (a person turning from walking to praying eases over it).
//   * Style bits per instance switch hair, clothing tiers, dresses, hats, beards; a tool id shows one held tool.
// Fragment: per-part albedo (skin / cloth / dyed trim / hair / leather / fur / carapace / coats / bellies / horn /
// wood / metal / loads), woven or hide texture up close, skin wrap-lighting, the planet's sun, shadows and sky.

import { DataTexture, DoubleSide, FloatType, FrontSide, MeshStandardMaterial, NearestFilter, RGBAFormat, ShaderMaterial, Vector3, Vector4, type IUniform } from 'three';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { ATMO_PARS, SKY_LOOKUP } from '../shaders/atmosphere.glsl.ts';
import { CLOUD_DENSITY_GLSL } from '../sky/clouds.ts';
import { SHADOW_GLSL } from '../planet/lights.ts';
import { MOON_PARS, moonDirect } from '../shaders/moon.glsl.ts';
import type { Rig } from '../gen/bodygen.ts';
import { SIDE_LIN } from './wardrobe.ts';
import { MOVES, MOVE_DATA, MOVE_FRAMES } from '../gen/moves.ts';
import { orthoDepth } from '../shaders/zcons.ts';

/**
 * The baked movements (gen/moves.ts, CC0 clips carried over by _harness/bake-moves.mjs): one row of 12 texels per pose
 * (joints 1-10, the root's turn and offset), MOVE_FRAMES + 1 rows per clip. A pose that has a clip is two texel reads a
 * joint in place of the hand-made formulas' long chain of tests, so a person costs no more than before.
 */
let moveTex: DataTexture | null = null;
function moveSheet(): DataTexture {
  if (moveTex) return moveTex;
  const raw = atob(MOVE_DATA), n = raw.length / 2, rows = n / 36;
  const px = new Float32Array(12 * rows * 4);
  for (let i = 0; i < n; i++) {
    const v = ((raw.charCodeAt(i * 2) | (raw.charCodeAt(i * 2 + 1) << 8)) << 16) >> 16;
    px[Math.floor(i / 3) * 4 + (i % 3)] = v / 4000;
  }
  moveTex = new DataTexture(px, 12, rows, RGBAFormat, FloatType);
  moveTex.magFilter = moveTex.minFilter = NearestFilter;
  moveTex.needsUpdate = true;
  return moveTex;
}
/** the ground a pair of steps covers in a pose's own clip (crowds.ts strideOf); 0: no such clip */
export function moveWay(a: number): number { return MOVES.find((m) => m.a === a)?.way ?? 0; }
const MOVE_ROW = Array.from({ length: 64 }, (_, a) => { const i = MOVES.findIndex((m) => m.a === a); return i < 0 ? -1 : i * (MOVE_FRAMES + 1); });
const MOVE_HZ = Array.from({ length: 64 }, (_, a) => (MOVES.find((m) => m.a === a)?.hz ?? 0).toFixed(3));
const SIDE_GLSL = `vec3 sideDye(int i) { return ${SIDE_LIN.map((c, i) => (i < SIDE_LIN.length - 1 ? `i == ${i} ? ` : '') + `vec3(${c.map((v) => v.toFixed(4)).join(', ')})`).join(' : ')}; }`;
const MOVE_GLSL = /* glsl */ `
#if PLAN == 0
uniform highp sampler2D uMoves;
const int MOVE_ROW[64] = int[64](${MOVE_ROW.join(', ')});
const float MOVE_HZ[64] = float[64](${MOVE_HZ.join(', ')});
vec3 moveAt(int row, float t, int col) {
  float f = fract(t / 6.2831853) * ${MOVE_FRAMES.toFixed(1)};
  int i = int(f);
  return mix(texelFetch(uMoves, ivec2(col, row + i), 0).xyz, texelFetch(uMoves, ivec2(col, row + i + 1), 0).xyz, f - float(i));
}
#endif
`;

/** the skinning + pose GLSL shared by the colour and depth materials (PLAN is a define) */
export const BODY_ANIM_GLSL = /* glsl */ `
uniform vec3 uPivot[16];
uniform int uParent[16];
uniform float uAnimTime;
uniform float uFreqK;
uniform float uPitchSwim;
#if PLAN == 3 || PLAN == 4
uniform vec4 uPose;
uniform vec3 uWay;
#endif
attribute vec4 aRig;
attribute vec4 aSel;
attribute vec4 iAnim;
attribute vec4 iStyle;
#define BPI 3.14159265
${MOVE_GLSL}
float animFreq(int a) {
#if PLAN == 0
  if (MOVE_ROW[a] >= 0) return MOVE_HZ[a];
#endif
  if (a == 1) return 0.95; if (a == 2) return 1.45; if (a == 3) return 0.9; if (a == 4) return 0.85; if (a == 5) return 0.12;
  if (a == 6) return 0.07; if (a == 7) return 1.6; if (a == 8) return 1.1; if (a == 9) return 0.75; if (a == 10) return 0.55;
  if (a == 11) return 0.0; if (a == 12) return 0.6; if (a == 13) return 1.4; if (a == 14) return 0.45; if (a == 15) return 1.3;
  if (a == 16) return 0.55; if (a == 17) return 0.5; if (a == 18) return 0.18; if (a == 19) return 0.35; if (a == 20) return 0.15;
  if (a == 21) return 1.1; if (a == 22) return 0.3; if (a == 23) return 2.2; if (a == 24) return 0.15; if (a == 25) return 0.2;
  // the living land's states (play, hunt, herd, carryGame, shelter) and their still / moving variants (crowds.ts RANIM)
  if (a == 26) return 1.3; if (a == 27) return 0.55; if (a == 28) return 0.8; if (a == 29) return 0.75; if (a == 30) return 0.6;
  if (a == 31) return 1.5; if (a == 32) return 0.22; if (a == 33) return 0.3; if (a == 34) return 0.3; if (a == 35) return 1.1;
  // a festival's ring dance (crowds.ts RANIM.ringDance)
  if (a == 36) return 0.85;
  // ARC §1.4 the heart's poses (crowds.ts HEART_ANIM): looking up in fear, a fist raised, throwing at the sky, cursing
  if (a == 40) return 0.3; if (a == 41) return 1.7; if (a == 42) return 0.45; if (a == 43) return 0.95;
  // walking with the sign (crowds.ts HEART_WALK): the walk's cadence
  if (a == 44) return 0.95; if (a == 45) return 0.95;
  // the dead carried, and the common jobs (AnimState 46-54; the sim's people/tasks.ts workAnim)
  if (a == 46) return 0.7; if (a == 47) return 0.3; if (a == 48) return 0.5; if (a == 49) return 0.42; if (a == 50) return 0.45;
  if (a == 51) return 0.22; if (a == 52) return 0.3; if (a == 53) return 0.25; if (a == 54) return 0.0;
  return 0.25;
}

// rotate by euler (x pitch, y yaw, z roll): roll first, then pitch, then yaw
vec3 rotE(vec3 p, vec3 e) {
  float c = cos(e.z), s = sin(e.z);
  p = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
  c = cos(e.x); s = sin(e.x);
  p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  c = cos(e.y); s = sin(e.y);
  return vec3(c * p.x + s * p.z, p.y, -s * p.x + c * p.z);
}

// a smooth chop / hammer stroke: a slow lift, a fast fall
float strike(float t) { float f = fract(t / (2.0 * BPI)); return f < 0.7 ? smoothstep(0.0, 0.7, f) : 1.0 - smoothstep(0.7, 0.82, f); }

#if PLAN == 0
// ── biped: 0 pelvis 1 chest 2 head 3/4 arm L 5/6 arm R 7/8 leg L 9/10 leg R ──
vec3 carryUpper(float tool, float side, float t) {
  if (tool == 5.0 || tool == 13.0) return vec3(-0.55, 0.0, -0.22 * side);              // a load held in front
  if (tool == 6.0) return side < 0.0 ? vec3(-0.35, 0.0, -0.55) : vec3(0.25 * sin(t), 0.0, 0.08); // logs on the right shoulder
  if (tool == 7.0) return side < 0.0 ? vec3(-2.75, 0.0, -0.25) : vec3(0.25 * sin(t), 0.0, 0.08); // a pot on the head
  if (tool == 12.0) return vec3(-0.1, 0.0, 0.12 * side);                                  // a bundle on the back
  return vec3(0.3 * side * sin(t), 0.0, 0.06 * side);
}
vec3 carryFore(float tool, float side) {
  if (tool == 5.0 || tool == 13.0) return vec3(-1.15, 0.0, 0.0);
  if (tool == 6.0) return side < 0.0 ? vec3(-2.3, 0.0, 0.0) : vec3(-0.3, 0.0, 0.0);
  if (tool == 7.0) return side < 0.0 ? vec3(-0.75, 0.0, 0.0) : vec3(-0.3, 0.0, 0.0);
  if (tool == 12.0) return vec3(-1.5, 0.0, 0.0);
  return vec3(-0.35, 0.0, 0.0);
}
// hips sunk into a crouch: the thighs forward by base, the knees folded 1.6x that (the shins lean back 0.6x, the feet
// stay under the hips); the root drops by what the folded legs lose in height (thigh 0.43 m, shin 0.5 m)
float crouchDrop(float base) { return 0.93 - 0.43 * cos(base) - 0.5 * cos(0.6 * base); }
vec3 gaitLegs(int b, float t, float leg, float knee, float base) {
  float s = sin(t), c = cos(t);
  if (b == 7) return vec3(-base - leg * s, 0.0, 0.0);
  if (b == 9) return vec3(-base + leg * s, 0.0, 0.0);
  if (b == 8) return vec3(0.06 + 1.6 * base + knee * pow(max(0.0, c), 1.5), 0.0, 0.0);
  if (b == 10) return vec3(0.06 + 1.6 * base + knee * pow(max(0.0, -c), 1.5), 0.0, 0.0);
  return vec3(0.0);
}
// the living land (LIVING §6.3): 26 play (skipping chase) / 35 play in place (hopping, clapping), 27 hunt stalking /
// 33 hunt aiming and throwing or loosing, 28 herding on the move with the crook / 32 standing with the flock,
// 29 carrying game across the shoulders / 34 standing with it, 30 sheltering (hunched, arms over the head) /
// 31 hurrying to shelter (running, arms over the head). Tools: 3 spear, 17 rifle, 19 bow, 20 crook, 21 game.
vec3 livingRot(int a, float t, int b, float tool) {
  float s = sin(t), c = cos(t);
  vec3 r = vec3(0.0);
  if (a == 26) {
    r = gaitLegs(b, t, 0.75, 1.35, 0.05);
    if (b == 3) r = vec3(0.55 * s - 0.45, 0.0, 0.85 + 0.3 * sin(t * 2.0));
    if (b == 5) r = vec3(-0.55 * s - 0.45, 0.0, -0.85 - 0.3 * sin(t * 2.0));
    if (b == 4 || b == 6) r = vec3(-0.55, 0.0, 0.0);
    if (b == 1) r = vec3(0.16, 0.18 * s, 0.0);
    if (b == 2) r = vec3(-0.18, 0.35 * sin(t * 0.5), 0.0);
    return r;
  }
  if (a == 35) {
    float clap = pow(max(0.0, sin(t * 2.0)), 6.0);
    if (b == 7) r.x = -0.55 * max(0.0, s); if (b == 9) r.x = -0.55 * max(0.0, -s);
    if (b == 8) r.x = 1.1 * max(0.0, s); if (b == 10) r.x = 1.1 * max(0.0, -s);
    if (b == 3) r = vec3(-1.15, 0.0, 0.45 - 0.5 * clap); if (b == 5) r = vec3(-1.15, 0.0, -0.45 + 0.5 * clap);
    if (b == 4 || b == 6) r = vec3(-0.55, 0.0, 0.0);
    if (b == 2) r = vec3(-0.12, 0.2 * sin(t * 0.5), 0.0);
    return r;
  }
  if (a == 27 || a == 33) {
    // stalking: low, short creeping steps, the head up on the game, the weapon ready; still: the aim, then a quick
    // throw (the spear) or loose (the bow) every few seconds
    bool still = a == 33;
    float th = still ? pow(max(0.0, sin(t)), 10.0) : 0.0;
    r = still ? gaitLegs(b, 0.0, 0.0, 0.0, 0.5) + (b == 7 ? vec3(-0.25, 0.0, 0.12) : b == 9 ? vec3(0.2, 0.0, -0.12) : vec3(0.0))
              : gaitLegs(b, t, 0.28, 0.45, 0.55);
    bool bow = tool == 19.0;
    float lean = bow ? 0.2 : 0.42;
    if (b == 1) r = vec3(lean - 0.1 * th, (still ? -0.3 : 0.0) + 0.25 * th, 0.0);
    if (b == 2) r = vec3(-0.38 + lean * 0.5, still ? 0.25 - 0.2 * th : 0.0, 0.0);
    if (bow) {
      // the bow held out level in the right hand (the chest's lean taken back), the left hand drawing the string to
      // the cheek (angles solved for the hand's place); the loose lets the hand fly back open
      if (b == 5) r = vec3(-1.57 - lean, 0.0, -0.05);
      if (b == 6) r = vec3(-0.05, 0.0, 0.0);
      if (b == 3) r = vec3(-1.45 + 0.2 * th, 0.0, 0.05 + 0.25 * th);
      if (b == 4) r = vec3(-2.15 + 0.5 * th, -0.7, 0.0);
    } else if (tool == 17.0) {
      // a rifle carried sloped on the shoulder
      if (b == 5) r = vec3(-0.25, 0.0, -0.1); if (b == 6) r = vec3(-0.5, 0.0, 0.0);
      if (b == 3) r = vec3(-0.5, 0.0, -0.2); if (b == 4) r = vec3(-1.2, 0.0, 0.0);
    } else {
      // a spear cocked over the shoulder (elbow high, the hand by the ear, the point forward and a little down); the
      // thrust drives the arm forward with the shaft kept level (the upper arm and forearm angles sum to the same)
      if (b == 5) r = vec3(-2.55 + 0.2 * th, 0.0, -0.3);
      if (b == 6) r = vec3(-2.45 - 0.2 * th, 0.0, 0.0);
      if (b == 3) r = vec3(-1.15 + 0.4 * th, 0.0, 0.18);
      if (b == 4) r = vec3(-0.25, 0.0, 0.0);
    }
    return r;
  }
  if (a == 28 || a == 32) {
    // herding: walking with the crook (the arm swinging it lightly), the head turning to the flock; standing: leaning
    // on it, looking about, now and then raising it to turn a stray
    bool still = a == 32;
    float raise = still ? smoothstep(0.55, 0.9, sin(t * 0.5)) : 0.0;
    r = still ? (b == 7 ? vec3(0.03, 0.0, 0.05) : b == 9 ? vec3(-0.05, 0.0, -0.05) : b == 8 || b == 10 ? vec3(0.05, 0.0, 0.0) : vec3(0.0))
              : gaitLegs(b, t, 0.36, 0.62, 0.0);
    if (b == 5) r = still ? vec3(-0.22 - 1.2 * raise, 0.0, -0.12 - 0.35 * raise) : vec3(-0.25 + 0.12 * s, 0.0, -0.1);
    if (b == 6) r = vec3(still ? -0.55 + 0.3 * raise : -0.3, 0.0, 0.0);
    if (b == 3) r = still ? vec3(0.04 * s, 0.0, 0.1) : vec3(0.4 * s, 0.0, 0.07);
    if (b == 4) r = vec3(still ? -0.2 : -0.3 - 0.2 * max(0.0, -s), 0.0, 0.0);
    if (b == 1) r = vec3(0.06, still ? 0.15 * sin(t * 0.7) : 0.06 * s, 0.0);
    if (b == 2) r = vec3(0.02, 0.55 * sin(t * (still ? 0.9 : 0.23)), 0.0);
    return r;
  }
  if (a == 29 || a == 34) {
    // game across the shoulders: both hands up at the chest holding its legs; a heavier, shorter stride
    r = a == 29 ? gaitLegs(b, t, 0.36, 0.6, 0.04) : vec3(0.0);
    // (solved: the hands meet the bunched legs at the breastbone)
    if (b == 3) r = vec3(-0.1, 0.0, 0.1); if (b == 5) r = vec3(-0.1, 0.0, -0.1);
    if (b == 4) r = vec3(-2.15, -0.6, 0.0); if (b == 6) r = vec3(-2.15, 0.6, 0.0);
    if (b == 1) r = vec3(0.14, a == 29 ? 0.05 * s : 0.0, 0.0);
    if (b == 2) r = vec3(0.12, 0.0, 0.0);
    return r;
  }
  if (a == 30 || a == 31) {
    // sheltering: squatting, bent over, both arms wrapped over the head, a shiver; hurrying to shelter: running bent
    // with the arms over the head
    bool run = a == 31;
    r = run ? gaitLegs(b, t, 0.68, 1.25, 0.12) : gaitLegs(b, 0.0, 0.0, 0.0, 1.05);
    float shiver = run ? 0.0 : 0.03 * sin(t * 9.0);
    // hands clasped on the top of the head, elbows high and out (solved for the hands' place)
    if (b == 3) r = vec3(-0.6, 0.0, 2.45 + shiver); if (b == 5) r = vec3(-0.6, 0.0, -2.45 - shiver);
    if (b == 4) r = vec3(-1.85, 0.9, 0.0); if (b == 6) r = vec3(-1.85, -0.9, 0.0);
    if (b == 1) r = vec3(run ? 0.42 : 0.6, run ? 0.08 * s : 0.0, shiver);
    if (b == 2) r = vec3(run ? 0.25 : 0.45, 0.0, 0.0);
    return r;
  }
  if (a == 40) {
    // looking up in fear: the head thrown back to the sky, the body recoiling (leaning back, knees bent), BOTH hands
    // raised before the face, palms out, warding off the sky, trembling. (Owner bar: noticed without clicking at
    // 40-80 m, ~15 px: the old one-hand-at-the-throat pose was invisible there; this is a wide raised Y on a shorter
    // body, unlike the cheer's tall V, the fist's single straight arm and the kneeling prayer)
    float glance = smoothstep(0.7, 0.95, sin(t * 0.37));
    float tremble = 0.06 * sin(t * 11.0);
    if (b == 1) r = vec3(-0.24, 0.05 * s, 0.0);
    if (b == 2) r = vec3(-0.95 + 0.2 * glance, 0.3 * glance * sin(t * 1.3), 0.0);
    if (b == 3) r = vec3(-2.05 + tremble, 0.0, -0.75); if (b == 5) r = vec3(-2.05 - tremble, 0.0, 0.75);
    if (b == 4 || b == 6) r = vec3(-0.75, 0.0, 0.0);
    if (b == 7 || b == 9) r.x = -0.42; if (b == 8 || b == 10) r.x = 0.75;
    return r;
  }
  if (a == 41) {
    // a fist raised at the sky and shaken, the head up and thrust forward, the other arm hard at the side, feet apart
    float shake = sin(t * 2.0) * 0.5 + 0.5;
    // (the arm straight up, the clearest single line at play distance; the shake is in the forearm)
    if (b == 5) r = vec3(-3.0 - 0.1 * shake, 0.0, 0.12); if (b == 6) r = vec3(-0.08 - 0.35 * shake, 0.0, 0.0);
    if (b == 3) r = vec3(0.12, 0.0, 0.22); if (b == 4) r = vec3(-0.55, 0.0, 0.0);
    if (b == 1) r = vec3(-0.06 + 0.05 * shake, 0.0, 0.05);
    if (b == 2) r = vec3(-0.45 + 0.08 * shake, 0.0, 0.0);
    if (b == 7) r = vec3(-0.12, 0.0, 0.1); if (b == 9) r = vec3(0.12, 0.0, -0.1); if (b == 8 || b == 10) r.x = 0.1;
    return r;
  }
  if (a == 42) {
    // throwing at the sky: the stone or spear drawn back over the shoulder with the body leaning back, then the arm
    // whipped up and forward with a step into it; the other hand points the aim
    float th = pow(max(0.0, sin(t)), 8.0);
    float back = smoothstep(-0.2, 0.9, -cos(t)) * (1.0 - th);
    if (b == 5) r = vec3(-2.3 - 0.5 * back + 0.25 * th, 0.0, -0.25); if (b == 6) r = vec3(-1.9 * back - 0.15, 0.0, 0.0);
    if (b == 3) r = vec3(-2.0 + 0.6 * th, 0.0, 0.12); if (b == 4) r = vec3(-0.3, 0.0, 0.0);
    if (b == 1) r = vec3(-0.22 * back + 0.25 * th, -0.35 * back + 0.2 * th, 0.0);
    if (b == 2) r = vec3(-0.55 + 0.15 * th, 0.25 * back, 0.0);
    if (b == 7) r.x = -0.3 - 0.15 * th; if (b == 9) r.x = 0.3; if (b == 8) r.x = 0.2; if (b == 10) r.x = 0.35 + 0.2 * back;
    return r;
  }
  if (a == 43) {
    // cursing the sky: both fists up by the head and pumped with each shout, the chest thrown forward into it
    float pump = pow(max(0.0, sin(t)), 2.0);
    if (b == 3) r = vec3(-2.4 - 0.3 * pump, 0.0, -0.45); if (b == 5) r = vec3(-2.4 - 0.3 * pump, 0.0, 0.45);
    if (b == 4 || b == 6) r = vec3(-1.25 + 0.75 * pump, 0.0, 0.0);
    if (b == 1) r = vec3(0.04 + 0.14 * pump, 0.0, 0.0);
    if (b == 2) r = vec3(-0.5 - 0.15 * pump, 0.0, 0.0);
    if (b == 7) r.x = -0.08; if (b == 9) r.x = 0.08; if (b == 8 || b == 10) r.x = 0.08 + 0.1 * pump;
    return r;
  }
  if (a == 44 || a == 45) {
    // walking with the heart's sign: the walk's legs and hips; 44 the head tipped back watching the sky, one hand at the
    // throat and the other swinging short; 45 a fist raised and shaken at the sky, the other arm swinging
    r = gaitLegs(b, t, 0.42, 0.72, 0.0);
    if (b == 1) r = vec3(-0.04, 0.06 * s, 0.0);
    if (a == 44) {
      if (b == 2) r = vec3(-0.85, -0.04 * s, 0.0);
      if (b == 3) r = vec3(-1.95, 0.0, -0.7); if (b == 5) r = vec3(-1.95, 0.0, 0.7);
      if (b == 4 || b == 6) r = vec3(-0.8, 0.0, 0.0);
    } else {
      float shake = sin(t * 2.0) * 0.5 + 0.5;
      if (b == 2) r = vec3(-0.4 + 0.06 * shake, -0.04 * s, 0.0);
      if (b == 5) r = vec3(-3.0 - 0.1 * shake, 0.0, 0.12); if (b == 6) r = vec3(-0.08 - 0.35 * shake, 0.0, 0.0);
      if (b == 3) r = vec3(0.5 * s, 0.0, 0.07); if (b == 4) r = vec3(-0.36 - 0.3 * max(0.0, -s), 0.0, 0.0);
    }
    return r;
  }
  if (a == 46) {
    // carrying the dead on a bier, one before and one behind: a pole in each hand, the arms straight, a slow short step
    r = gaitLegs(b, t, 0.3, 0.5, 0.05);
    if (b == 3) r = vec3(0.02, 0.0, 0.12); if (b == 5) r = vec3(0.02, 0.0, -0.12);
    if (b == 4 || b == 6) r = vec3(-0.12, 0.0, 0.0);
    if (b == 1) r = vec3(-0.07, 0.03 * s, 0.0);
    if (b == 2) r = vec3(0.34, 0.0, 0.0);
    return r;
  }
  if (a == 47) {
    // foraging: squatting, one hand after the other down to the plant and back to the basket at the side
    float u = sin(t), dn = smoothstep(-0.2, 0.7, u), dn2 = smoothstep(-0.2, 0.7, -u);
    r = gaitLegs(b, 0.0, 0.0, 0.0, 0.95);
    if (b == 7) r.z = 0.2; if (b == 9) r.z = -0.2;
    if (b == 1) r = vec3(0.5 + 0.1 * dn, 0.22 * u, 0.0);
    if (b == 2) r = vec3(0.2, 0.25 * u, 0.0);
    if (b == 5) r = vec3(-0.85 - 0.55 * dn, 0.0, -0.1); if (b == 6) r = vec3(-0.9 + 0.65 * dn, 0.0, 0.0);
    if (b == 3) r = vec3(-0.85 - 0.5 * dn2, 0.0, 0.12); if (b == 4) r = vec3(-0.9 + 0.6 * dn2, 0.0, 0.0);
    return r;
  }
  if (a == 48) {
    // field work: the hoe drawn through the soil toward the feet, low and steady, a step now and then
    float pull = 0.5 + 0.5 * s, lift = pow(max(0.0, c), 2.0);
    if (b == 1) r = vec3(0.62 - 0.14 * pull, 0.1, 0.0);
    if (b == 2) r = vec3(0.05, 0.0, 0.0);
    if (b == 5) r = vec3(-1.35 + 0.6 * pull - 0.25 * lift, 0.0, 0.18); if (b == 6) r = vec3(-0.3 - 0.55 * pull, 0.0, 0.0);
    if (b == 3) r = vec3(-1.15 + 0.5 * pull - 0.25 * lift, 0.0, -0.3); if (b == 4) r = vec3(-0.5 - 0.5 * pull, 0.0, 0.0);
    if (b == 7) r.x = -0.42; if (b == 8) r.x = 0.34; if (b == 9) r.x = 0.24; if (b == 10) r.x = 0.14;
    return r;
  }
  if (a == 49) {
    // mining: a wide stance, the pick swung up over the shoulder with a twist and driven into the rock before them
    float k = strike(t);
    if (b == 1) r = vec3(mix(0.42, -0.14, k), mix(0.12, -0.5, k), 0.0);
    if (b == 2) r = vec3(mix(0.05, 0.1, k), mix(-0.1, 0.4, k), 0.0);
    if (b == 5) r = vec3(mix(-0.95, -2.5, k), 0.0, mix(0.2, -0.3, k)); if (b == 6) r = vec3(mix(-0.35, -1.1, k), 0.0, 0.0);
    if (b == 3) r = vec3(mix(-1.05, -2.1, k), 0.0, mix(-0.35, -0.75, k)); if (b == 4) r = vec3(mix(-0.35, -0.9, k), 0.0, 0.0);
    if (b == 7) r = vec3(-0.5, 0.0, 0.18); if (b == 8) r.x = 0.55; if (b == 9) r = vec3(0.3, 0.0, -0.18); if (b == 10) r.x = 0.2;
    return r;
  }
  if (a == 50) {
    // cooking: bent over the pot, one hand stirring round and round, the other on the knee; now and then a taste
    float taste = smoothstep(0.9, 0.99, sin(t * 0.17));
    if (b == 1) r = vec3(0.55 - 0.35 * taste, 0.06 * s, 0.0);
    if (b == 2) r = vec3(0.3 - 0.2 * taste, 0.0, 0.0);
    if (b == 5) r = vec3(-1.15 + 0.14 * s, 0.0, 0.02 + 0.16 * c); if (b == 6) r = vec3(-0.55 - 0.18 * s - 1.45 * taste, 0.0, 0.0);
    if (b == 3) r = vec3(-0.5, 0.0, 0.16); if (b == 4) r = vec3(-0.35, 0.0, 0.0);
    if (b == 7 || b == 9) r.x = -0.34; if (b == 8 || b == 10) r.x = 0.5;
    return r;
  }
  if (a == 51) {
    // healing: on the knees beside the sick, both hands on them, leaning in and listening
    float in_ = 0.5 + 0.5 * s;
    if (b == 7 || b == 9) r.x = -0.25; if (b == 8 || b == 10) r.x = 1.72;
    if (b == 1) r = vec3(0.5 + 0.16 * in_, 0.0, 0.05 * sin(t * 0.5));
    if (b == 2) r = vec3(0.25, 0.3 * smoothstep(0.3, 0.9, sin(t * 0.37)), 0.0);
    if (b == 3) r = vec3(-1.05, 0.0, -0.1); if (b == 5) r = vec3(-1.05 + 0.18 * sin(t * 2.0), 0.0, 0.1);
    if (b == 4) r = vec3(-0.35, 0.0, 0.0); if (b == 6) r = vec3(-0.45 - 0.2 * sin(t * 2.0), 0.0, 0.0);
    return r;
  }
  if (a == 52) {
    // trading: a load shown on one arm, the open hand weighing the price, a nod, a shake of the head
    float say = sin(t * 1.3);
    if (b == 1) r = vec3(0.07, 0.12 * sin(t * 0.5), 0.0);
    if (b == 2) r = vec3(0.1 + 0.12 * sin(t * 2.0) * step(0.0, sin(t * 0.4)), 0.22 * sin(t * 2.6) * step(0.0, -sin(t * 0.4)), 0.0);
    if (b == 3) r = vec3(-0.55, 0.0, -0.1); if (b == 4) r = vec3(-1.15, 0.0, 0.0);
    if (b == 5) r = vec3(-0.75 - 0.25 * say, 0.0, -0.22); if (b == 6) r = vec3(-0.95 + 0.25 * say, 0.0, 0.0);
    if (b == 7) r = vec3(0.02, 0.0, 0.07); if (b == 9) r = vec3(-0.06, 0.0, -0.07); if (b == 8 || b == 10) r.x = 0.05;
    return r;
  }
  if (a == 53) {
    // tending the fire: squatting before it, feeding a stick in, then warming the hands
    float feed = smoothstep(0.1, 0.8, s);
    r = gaitLegs(b, 0.0, 0.0, 0.0, 1.0);
    if (b == 7) r.z = 0.24; if (b == 9) r.z = -0.24;
    if (b == 1) r = vec3(0.34 + 0.12 * feed, 0.0, 0.0);
    if (b == 2) r = vec3(0.08, 0.0, 0.0);
    if (b == 5) r = vec3(-0.9 - 0.25 * feed, 0.0, 0.0); if (b == 6) r = vec3(-0.75 + 0.5 * feed, 0.0, 0.0);
    if (b == 3) r = vec3(-1.0, 0.0, -0.06); if (b == 4) r = vec3(-0.6, 0.0, 0.0);
    return r;
  }
  if (a == 54) {
    // laid out: on the back, the legs together, the hands joined over the breast
    if (b == 3) r = vec3(-0.35, 0.0, 0.05); if (b == 5) r = vec3(-0.35, 0.0, -0.05);
    if (b == 4) r = vec3(-1.75, -0.7, 0.0); if (b == 6) r = vec3(-1.75, 0.7, 0.0);
    return r;
  }
  if (a == 36) {
    // a festival's ring dance: arms held out low to the sides (hands joined with the neighbours'), knees lifted and
    // stamped down in turn, the shoulders bouncing on the beat, the head turned along the ring
    float lift = pow(max(0.0, s), 1.4), lift2 = pow(max(0.0, -s), 1.4);
    float bounce = 0.07 * sin(t * 2.0);
    if (b == 7) r.x = -0.95 * lift; if (b == 9) r.x = -0.95 * lift2;
    if (b == 8) r.x = 0.06 + 1.45 * lift; if (b == 10) r.x = 0.06 + 1.45 * lift2;
    if (b == 3) r = vec3(-0.25, 0.0, 1.05 + bounce); if (b == 5) r = vec3(-0.25, 0.0, -1.05 - bounce);
    if (b == 4 || b == 6) r = vec3(-0.3, 0.0, 0.0);
    if (b == 1) r = vec3(0.04, 0.0, -0.06 * s);
    if (b == 2) r = vec3(-0.06 + 0.06 * abs(s), 0.35, 0.0);
    return r;
  }
  return r;
}
vec3 jointRot(int a, float t, int b, float tool) {
  float s = sin(t), c = cos(t);
  vec3 r = vec3(0.0);
  int mv = MOVE_ROW[a];
  if (mv >= 0) return b == 0 ? vec3(0.0) : moveAt(mv, t, b - 1);
  if (a >= 26) return livingRot(a, t, b, tool);
  if (a == 1 || a == 2 || a == 4 || a == 7 || a == 25) {
    bool fast = a == 2 || a == 7;
    // (a walking arm swings ±28°, the elbow bending as it comes forward; at ±18° with a straight elbow arms hung dead)
    float leg = fast ? 0.78 : 0.42, kneeA = fast ? 1.4 : 0.72, arm = fast ? 0.8 : 0.5;
    if (b == 7) r.x = -leg * s;
    if (b == 9) r.x = leg * s;
    if (b == 8) r.x = 0.06 + kneeA * pow(max(0.0, c), 1.5);
    if (b == 10) r.x = 0.06 + kneeA * pow(max(0.0, -c), 1.5);
    if (a == 4) {
      if (b == 3) r = carryUpper(tool, 1.0, t);
      if (b == 5) r = carryUpper(tool, -1.0, t + BPI);
      if (b == 4) r = carryFore(tool, 1.0);
      if (b == 6) r = carryFore(tool, -1.0);
    } else {
      if (b == 3) r = vec3(arm * s, 0.0, 0.07);
      if (b == 5) r = vec3(-arm * s, 0.0, -0.07);
      if (b == 4) r = vec3(-0.2 - (fast ? 1.1 : 0.16) - (fast ? 0.12 : 0.3) * max(0.0, -s) - 0.05 * s, 0.0, 0.0);
      if (b == 6) r = vec3(-0.2 - (fast ? 1.1 : 0.16) - (fast ? 0.12 : 0.3) * max(0.0, s) + 0.05 * s, 0.0, 0.0);
      if (a == 7 && (b == 3 || b == 5)) r.z += (b == 3 ? 0.5 : -0.5) * (0.6 + 0.4 * sin(t * 1.7));
    }
    if (b == 1) r = vec3(fast ? 0.24 : 0.05, 0.1 * s * (fast ? 1.0 : 0.6), 0.0);
    if (b == 2) r = vec3(-0.05 - (fast ? 0.15 : 0.0), -0.06 * s + (a == 7 ? 0.9 * sin(t * 0.37) : 0.0), 0.0);
    return r;
  }
  if (a == 3 || a == 15) {
    // work at a bench / build: hammering (build strikes higher), the other hand steadies
    float k = strike(t);
    float hi = a == 15 ? 1.0 : 0.0;
    if (b == 1) r = vec3(0.32 - 0.25 * hi + 0.06 * k, 0.1, 0.0);
    if (b == 5) r = vec3(-0.6 - 0.9 * hi - 1.2 * k, 0.0, -0.15);
    if (b == 6) r = vec3(-1.0 + 0.5 * k, 0.0, 0.0);
    if (b == 3) r = vec3(-0.75 - 0.6 * hi, 0.0, -0.15);
    if (b == 4) r = vec3(-0.9, 0.0, 0.0);
    if (b == 7 || b == 9) r.x = -0.25;
    if (b == 8 || b == 10) r.x = 0.4;
    if (b == 2) r = vec3(0.3 - 0.4 * hi, 0.0, 0.0);
    return r;
  }
  if (a == 16 || a == 17) {
    // chop (axe overhead) / dig (hoe): both hands on the haft, a raise and a hard fall; the back bends into it
    float k = strike(t);
    float dig = a == 17 ? 1.0 : 0.0;
    float up = mix(-0.35, -2.8 + 0.6 * dig, k);
    if (b == 3) r = vec3(up, 0.0, -0.35);
    if (b == 5) r = vec3(up, 0.0, 0.35);
    if (b == 4) r = vec3(-0.35 - 0.3 * k, 0.0, 0.0);
    if (b == 6) r = vec3(-0.25 - 0.3 * k, 0.0, 0.0);
    if (b == 1) r = vec3(mix(0.5 + 0.2 * dig, 0.0, k), 0.0, 0.0);
    if (b == 2) r = vec3(mix(0.2, -0.25, k), 0.0, 0.0);
    if (b == 7) r.x = -0.35; if (b == 9) r.x = 0.15;
    if (b == 8) r.x = 0.45; if (b == 10) r.x = 0.25;
    return r;
  }
  if (a == 18 || a == 25) {
    // fishing: the rod held up and out, a jerk now and then
    float j = pow(max(0.0, sin(t * 0.5)), 12.0);
    if (b == 5) r = vec3(-0.95 - 0.4 * j, 0.0, -0.1);
    if (b == 6) r = vec3(-0.5, 0.0, 0.0);
    if (b == 3) r = vec3(-0.8, 0.0, -0.4);
    if (b == 4) r = vec3(-0.9, 0.0, 0.0);
    if (b == 1) r = vec3(0.08, 0.0, 0.0);
    return r;
  }
  if (a == 5 || a == 24) {
    // kneeling prayer (a slow bow) / mourning (bowed, hands to the face)
    float bow = a == 5 ? 0.05 + 0.4 * (0.5 - 0.5 * sin(t)) : 0.75;
    if (b == 7 || b == 9) r.x = -0.12;
    if (b == 8 || b == 10) r.x = 1.62;
    if (b == 1) r = vec3(bow, 0.0, 0.0);
    if (b == 2) r = vec3(a == 5 ? 0.25 : 0.55, 0.0, 0.0);
    if (a == 5) {
      // (kneeling with both arms lifted high to the sky and lowered with the bow: at 40-80 m a short figure with a
      // raised V; the old forward reach read as nothing past ~30 m)
      float lift = 0.5 + 0.5 * sin(t);
      if (b == 3) r = vec3(-2.0 - 0.6 * lift, 0.0, -0.45);
      if (b == 5) r = vec3(-2.0 - 0.6 * lift, 0.0, 0.45);
      if (b == 4 || b == 6) r = vec3(-0.25, 0.0, 0.0);
    } else {
      if (b == 3) r = vec3(-0.85, 0.0, -0.3);
      if (b == 5) r = vec3(-0.85, 0.0, 0.3);
      if (b == 4 || b == 6) r = vec3(-2.1, 0.0, 0.0);
    }
    return r;
  }
  if (a == 20 || a == 14) {
    // sitting on the ground, legs forward and a little apart; eating brings a hand to the mouth
    if (b == 7) r = vec3(-1.45, 0.0, 0.22);
    if (b == 9) r = vec3(-1.45, 0.0, -0.22);
    if (b == 8 || b == 10) r.x = 1.0;
    if (b == 1) r = vec3(0.12 + 0.02 * s, 0.0, 0.0);
    if (b == 3) r = vec3(-0.5, 0.0, 0.1);
    if (b == 4) r = vec3(-0.7, 0.0, 0.0);
    if (a == 14) { if (b == 5) r = vec3(-0.6 - 0.25 * s, 0.0, -0.1); if (b == 6) r = vec3(-2.1 - 0.3 * s, 0.0, 0.0); }
    else { if (b == 5) r = vec3(-0.5, 0.0, -0.1); if (b == 6) r = vec3(-0.7, 0.0, 0.0); }
    if (b == 2) r = vec3(0.05, 0.25 * sin(t * 0.31), 0.0);
    return r;
  }
  if (a == 6) {
    // asleep on the side, knees drawn up, an arm under the head
    if (b == 7 || b == 9) r.x = -0.8;
    if (b == 8 || b == 10) r.x = 1.1;
    if (b == 3) r = vec3(-2.6, 0.0, 0.0);
    if (b == 4) r = vec3(-1.2, 0.0, 0.0);
    if (b == 5) r = vec3(-0.6, 0.0, 0.0);
    if (b == 6) r = vec3(-0.8, 0.0, 0.0);
    if (b == 1) r.x = 0.15 + 0.02 * s;
    if (b == 2) r.x = 0.2;
    return r;
  }
  if (a == 19 || a == 0 || a == 8 || a == 12) {
    // idle / teach (gesturing) / fight (stance and thrust) / held (dangling)
    if (a == 12) {
      if (b == 3) r = vec3(-2.9, 0.0, -0.2); if (b == 5) r = vec3(-2.9, 0.0, 0.2);
      if (b == 7) r.x = 0.3 * s; if (b == 9) r.x = -0.3 * s; if (b == 8 || b == 10) r.x = 0.3;
      return r;
    }
    if (a == 8) {
      float k = strike(t * 1.2);
      if (b == 5) r = vec3(-1.4 + 0.9 * k, 0.0, -0.2);
      if (b == 6) r = vec3(-0.9 + 0.8 * k, 0.0, 0.0);
      if (b == 3) r = vec3(-1.1, 0.0, -0.3); if (b == 4) r = vec3(-1.3, 0.0, 0.0);
      if (b == 7) r = vec3(-0.5, 0.0, 0.15); if (b == 9) r = vec3(0.3, 0.0, -0.15);
      if (b == 8) r.x = 0.5; if (b == 10) r.x = 0.3;
      if (b == 1) r = vec3(0.25, -0.3 + 0.2 * k, 0.0);
      return r;
    }
    float br = sin(t);
    float look = sin(t * 0.23) * 0.45 + sin(t * 0.61) * 0.12;
    if (b == 1) r = vec3(0.03 + 0.015 * br, 0.06 * sin(t * 0.17), 0.0);
    if (b == 2) r = vec3(0.04 + 0.05 * sin(t * 0.4), look, 0.0);
    if (b == 3) r = vec3(0.04 * br, 0.0, 0.1);
    if (b == 5) r = vec3(-0.04 * br, 0.0, -0.1);
    if (b == 4 || b == 6) r = vec3(-0.18, 0.0, 0.0);
    if (b == 7) r = vec3(0.02, 0.0, 0.04 + 0.03 * sin(t * 0.21));
    if (b == 9) r = vec3(-0.02, 0.0, -0.04 + 0.03 * sin(t * 0.21));
    if (b == 8 || b == 10) r.x = 0.04;
    if (a == 0) {
      // standers differ: hands clasped behind the back, arms folded, a hand on the hip, or hanging loose with the
      // weight on one leg (a crowd under a market hall stood as one identical wall)
      float v = fract(iAnim.w * 7.31 + 0.17);
      float shift = 0.06 * sin(t * 0.13 + iAnim.w * 9.0);
      if (b == 0 || b == 1) r.z += shift * (b == 0 ? 1.0 : -0.6);
      if (v < 0.28) {
        if (b == 3) r = vec3(0.35, 0.0, 0.18); if (b == 5) r = vec3(0.35, 0.0, -0.18);
        if (b == 4 || b == 6) r = vec3(-1.2, 0.0, 0.0);
      } else if (v < 0.52) {
        if (b == 3) r = vec3(-0.35, -0.35, -0.12); if (b == 5) r = vec3(-0.35, 0.35, 0.12);
        if (b == 4) r = vec3(-1.75, 0.0, 0.0); if (b == 6) r = vec3(-1.65, 0.0, 0.0);
      } else if (v < 0.72) {
        if (b == 3) r = vec3(0.05, 0.0, 0.55); if (b == 4) r = vec3(-1.55, 0.0, 0.0);
        if (b == 7) r.z += 0.06; if (b == 9) r.z += 0.06;
      }
    }
    if (a == 19) {
      // talking with the hands, nodding
      if (b == 5) r = vec3(-0.9 + 0.35 * sin(t * 1.3), 0.0, -0.35 + 0.15 * sin(t * 0.7));
      if (b == 6) r = vec3(-0.9 - 0.3 * sin(t * 1.3 + 1.0), 0.0, 0.0);
      if (b == 3) r = vec3(-0.35 + 0.2 * sin(t * 0.9), 0.0, 0.25);
      if (b == 4) r = vec3(-0.9, 0.0, 0.0);
      if (b == 2) r.x += 0.12 * sin(t * 2.1);
    }
    return r;
  }
  if (a == 9 || a == 21) {
    // dance (arms swaying overhead, hips swinging, stepping) / cheer (both arms up, jumping)
    if (a == 21) {
      float k = 0.5 + 0.5 * sin(t);
      if (b == 3) r = vec3(-2.7 - 0.25 * k, 0.0, -0.35); if (b == 5) r = vec3(-2.7 - 0.25 * k, 0.0, 0.35);
      if (b == 4 || b == 6) r = vec3(-0.3 - 0.4 * k, 0.0, 0.0);
      if (b == 7 || b == 9) r.x = -0.2 * k; if (b == 8 || b == 10) r.x = 0.4 * k;
      if (b == 2) r.x = -0.25;
      return r;
    }
    if (b == 3) r = vec3(-1.6 - 0.6 * sin(t), 0.0, 0.5 + 0.3 * sin(t * 2.0));
    if (b == 5) r = vec3(-1.6 + 0.6 * sin(t), 0.0, -0.5 - 0.3 * sin(t * 2.0));
    if (b == 4 || b == 6) r = vec3(-0.6, 0.0, 0.0);
    if (b == 7) r.x = -0.45 * max(0.0, s); if (b == 9) r.x = -0.45 * max(0.0, -s);
    if (b == 8) r.x = 0.8 * max(0.0, s); if (b == 10) r.x = 0.8 * max(0.0, -s);
    if (b == 1) r = vec3(0.05, 0.2 * s, 0.12 * sin(t * 2.0));
    return r;
  }
  if (a == 10) {
    // swimming: crawl strokes, flutter kick (the root lays the body flat)
    if (b == 3) r = vec3(-t, 0.0, -0.2); if (b == 5) r = vec3(-t - BPI, 0.0, 0.2);
    if (b == 7) r.x = 0.25 * sin(t * 3.0); if (b == 9) r.x = -0.25 * sin(t * 3.0);
    if (b == 2) r.x = -0.6;
    return r;
  }
  if (a == 11) {
    if (b == 3) r = vec3(-1.4, 0.0, 0.6); if (b == 5) r = vec3(-0.4, 0.0, -0.9);
    if (b == 7) r = vec3(-0.2, 0.0, 0.25); if (b == 9) r = vec3(0.1, 0.0, -0.15);
    if (b == 2) r = vec3(0.0, 0.6, 0.0);
    return r;
  }
  if (a == 13) {
    if (b == 3) r = vec3(-2.5 + sin(t * 2.0), 0.0, -0.6); if (b == 5) r = vec3(-2.0 + sin(t * 2.3), 0.0, 0.6);
    if (b == 7) r.x = -0.8 * sin(t * 1.7); if (b == 9) r.x = 0.8 * sin(t * 1.7);
    return r;
  }
  return r;
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) {
  off = vec3(0.0); rot = vec3(0.0);
  int mv = MOVE_ROW[a];
  if (mv >= 0) { rot = moveAt(mv, t, 10); off = moveAt(mv, t, 11); return; }
  float s = sin(t), c = cos(t);
  if (a == 1 || a == 4 || a == 25) { off.y = 0.022 * cos(2.0 * t) - 0.012; off.x = 0.012 * s; }
  else if (a == 2 || a == 7) { off.y = 0.05 * abs(s) - 0.035; }
  else if (a == 3 || a == 15 || a == 16 || a == 17) off.y = -0.05;
  else if (a == 5 || a == 24) { off.y = -0.47; off.z = -0.06; }
  else if (a == 20 || a == 14) off.y = -0.74;
  else if (a == 6) { rot.z = 1.52; off = vec3(0.12, -0.78, 0.0); }
  else if (a == 11) { rot.x = -1.52; off = vec3(0.0, -0.82, 0.0); }
  else if (a == 10) { rot.x = 1.45; off = vec3(0.0, -0.78, 0.0); }
  else if (a == 9) { off.y = 0.045 * abs(s); rot.y = 0.7 * sin(t * 0.5); }
  else if (a == 21) off.y = 0.14 * max(0.0, s);
  else if (a == 13) rot = vec3(t * 2.0, 0.0, t * 1.3);
  else if (a == 26) { off.y = 0.075 * abs(s) - 0.03; rot.y = 0.3 * sin(t * 0.37); }
  else if (a == 35) off.y = 0.07 * abs(s);
  else if (a == 27) off.y = -crouchDrop(0.55) + 0.008 * cos(2.0 * t);
  else if (a == 33) off.y = -crouchDrop(0.5);
  else if (a == 28 || a == 29) { off.y = 0.02 * cos(2.0 * t) - (a == 29 ? 0.03 : 0.012); off.x = 0.012 * s; }
  else if (a == 30) { off.y = -crouchDrop(1.05); off.x = 0.004 * sin(t * 9.0); }
  else if (a == 31) off.y = 0.05 * abs(s) - 0.05;
  else if (a == 36) { off.y = 0.04 * abs(s) - 0.01; off.x = 0.05 * s; }
  else if (a == 44 || a == 45) { off.y = 0.022 * cos(2.0 * t) - 0.012; off.x = 0.012 * s; }
  else if (a == 40) { off.y = -crouchDrop(0.75); off.z = -0.05; off.x = 0.01 * sin(t * 0.37); }
  else if (a == 42) { off.z = 0.06 * pow(max(0.0, s), 8.0) - 0.03; }
  else if (a == 43) off.y = 0.035 * pow(max(0.0, s), 2.0);
  else if (a == 46) { off.y = 0.014 * cos(2.0 * t) - 0.02; off.x = 0.016 * s; }
  else if (a == 47) off.y = -crouchDrop(0.95);
  else if (a == 48) off.y = -0.05 - 0.02 * s;
  else if (a == 49) off.y = -0.1;
  else if (a == 50) off.y = -0.05;
  else if (a == 51) { off.y = -0.47; off.z = -0.06; }
  else if (a == 53) off.y = -crouchDrop(1.0);
  else if (a == 54) { rot.x = -1.57; off = vec3(0.0, -0.82, 0.0); }
  else off.x = 0.01 * sin(t * 0.37);
}
#endif

#if PLAN == 1
// ── hexapod (the hive): 0 thorax 1 abdomen 2 head 3/4 arm L 5/6 arm R 7 FL 8 FR 9 BL 10 BR 11 antennae ──
vec3 jointRot(int a, float t, int b, float tool) {
  float s = sin(t);
  vec3 r = vec3(0.0);
  bool moving = a == 1 || a == 2 || a == 4 || a == 7;
  float amp = (a == 2 || a == 7) ? 0.6 : 0.38;
  if (b >= 7 && b <= 10) {
    // alternating pairs (FL+BR, FR+BL): swing about the vertical, lift on the return stroke
    float ph = (b == 7 || b == 10) ? 0.0 : BPI;
    float side = (b == 7 || b == 9) ? 1.0 : -1.0;
    if (moving) { r.y = amp * sin(t + ph); r.z = side * 0.3 * max(0.0, cos(t + ph)); }
    if (a == 6 || a == 11) r.z = side * -0.6;
    return r;
  }
  if (b == 1) r = vec3(0.05 * sin(t * 0.5), 0.12 * sin(t * 0.5 + 1.0), 0.0);
  if (b == 2) r = vec3(0.05, 0.4 * sin(t * 0.21), 0.0);
  if (b == 11) r = vec3(0.25 * sin(t * 3.1), 0.15 * sin(t * 2.3), 0.0);
  if (a == 3 || a == 15 || a == 17 || a == 16) {
    float k = strike(t);
    if (b == 3) r = vec3(-0.6 - 1.0 * k, 0.0, -0.2); if (b == 5) r = vec3(-0.6 - 1.0 * strike(t + 1.6), 0.0, 0.2);
    if (b == 4 || b == 6) r = vec3(-0.8, 0.0, 0.0);
    if (b == 0) r = vec3(0.2, 0.0, 0.0);
  } else if (a == 4) {
    if (b == 3 || b == 5) r = vec3(-0.7, 0.0, 0.0); if (b == 4 || b == 6) r = vec3(-1.2, 0.0, 0.0);
  } else if (a == 5) {
    if (b == 3 || b == 5) r = vec3(-2.4, 0.0, 0.0); if (b == 2) r.x = 0.5;
  } else if (moving) {
    if (b == 3) r = vec3(0.3 * s, 0.0, 0.1); if (b == 5) r = vec3(-0.3 * s, 0.0, -0.1);
    if (b == 4 || b == 6) r = vec3(-0.6, 0.0, 0.0);
  } else {
    if (b == 3 || b == 5) r = vec3(-0.25 + 0.05 * s, 0.0, 0.0); if (b == 4 || b == 6) r = vec3(-0.7, 0.0, 0.0);
  }
  return r;
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) {
  off = vec3(0.0); rot = vec3(0.0);
  if (a == 1 || a == 2 || a == 4 || a == 7) off.y = 0.015 * sin(t * 2.0);
  if (a == 6 || a == 11) off.y = -0.4;
  if (a == 5) rot.x = 0.4;
}
#endif

#if PLAN == 2
// ── drifter: 0 bell, 1..8 tentacles ──
vec3 jointRot(int a, float t, int b, float tool) {
  if (b == 0) return vec3(0.04 * sin(t * 0.5), 0.0, 0.04 * cos(t * 0.37));
  float k = float(b);
  return vec3(0.22 * sin(t + k * 0.8), 0.0, 0.18 * cos(t * 0.7 + k));
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) { off = vec3(0.0, 0.12 * sin(t * 0.5), 0.0); rot = vec3(0.0); }
#endif

#if PLAN == 3
// ── quadruped: 0 body 1 neck 2 head 3 tail 4/5 FL 6/7 FR 8/9 BL 10/11 BR, 12-15 the hooves or paws FL FR BL BR ──
// A leg is set by where its foot is: while it stands the foot goes back under the body by exactly the ground covered (t is the distance over the
// stride: animals.ts), so it holds its place; the shoulder glides along with it and the two joints follow. uPose: the neck's and head's turn that
// bring the muzzle to the grass, how far the body sinks lying down (0: the older bodies), its lean at graze; uWay: metres a stride, walk / trot / gallop.
void rootPose(int a, float t, out vec3 off, out vec3 rot) {
  off = vec3(0.0); rot = vec3(0.0);
  if (a == 1) off.y = -0.016 + 0.007 * cos(2.0 * t);
  if (a == 4) off.y = -0.02 + 0.022 * cos(2.0 * t);
  if (a == 2 || a == 7) { off.y = 0.045 * sin(t - 2.4); rot.x = 0.085 * sin(t + 0.3); }
  if (a == 22 || a == 14) rot.x = uPose.w; // (grazing, it leans on its forelegs)
  if (a == 6) off.y = uPose.z > 0.0 ? -uPose.z : -0.42;
  if (a == 11) { rot.z = 1.45; off = vec3(0.0, uPose.z > 0.0 ? 0.22 - uPivot[0].y : -0.28, 0.0); }
}
bool gaited(int a) { return a == 1 || a == 2 || a == 4 || a == 7; }
// where a foot is against its standing place: ahead (z), up (y), and how far the toe points down
vec3 footPath(int a, float t, int k) {
  float u = t / (2.0 * BPI);
  if (!gaited(a)) {
    // (nobody stands on four posts: each foot a little before or behind, and grazing with a foreleg stepped out)
    float h = fract(float(k) * 0.37 + iAnim.w * 5.3);
    float g = (a == 22 || a == 14) && k < 2 ? ((k == 0) == (fract(iAnim.w * 3.1) < 0.5) ? 0.1 : -0.06) : 0.0;
    return vec3((h - 0.5) * 0.09 + g, 0.0, 0.0);
  }
  bool run = a == 2 || a == 7;
  // a walk: hind left, fore left, hind right, fore right; a trot: the diagonal pairs; a gallop: the hind feet, then the fore feet
  float o = a == 1 ? (k == 0 ? 0.75 : k == 1 ? 0.25 : k == 2 ? 0.0 : 0.5) : a == 4 ? (k == 0 || k == 3 ? 0.5 : 0.0) : (k == 0 ? 0.58 : k == 1 ? 0.44 : k == 2 ? 0.0 : 0.88);
  float duty = a == 1 ? 0.63 : a == 4 ? 0.45 : 0.22;
  float reach = (a == 1 ? uWay.x : a == 4 ? uWay.y : uWay.z) * duty;
  float f = fract(u + o);
  if (f < duty) return vec3(reach * (0.5 - f / duty), 0.0, 0.35 * smoothstep(0.8, 1.0, f / duty));
  float s = (f - duty) / (1.0 - duty);
  float up = (a == 1 ? 0.027 : a == 4 ? 0.075 : 0.2) * (k < 2 ? 1.0 : a == 1 ? 1.3 : 0.85);
  return vec3(reach * (s * s * (3.0 - 2.0 * s) - 0.5), up * sin(BPI * s), 0.35 * (1.0 - s) + (a == 1 ? 0.5 : 0.75) * sin(BPI * s) * (1.0 - s));
}
// the shoulder blade (and a little the hip) goes with the foot
vec3 legShift(int a, float t, int b) {
  int k = (b - 4) / 2;
  if (b < 4 || b > 10 || b != 4 + 2 * k || a == 6 || a == 11) return vec3(0.0);
  vec3 f = footPath(a, t, k);
  float g = k < 2 ? 0.32 : 0.14;
  return vec3(0.0, -0.09 * abs(f.x) * g / 0.32, clamp(f.x, -0.4, 0.4) * g);
}
float hang(vec2 v) { return atan(v.y, -v.x); } // the angle ahead of straight down of a (y, z) line; a turn x takes it back by x
vec3 legTurn(int a, float t, int k) {
  vec2 H = uPivot[4 + 2 * k].yz, K = uPivot[5 + 2 * k].yz, F = uPivot[12 + k].yz;
  float la = length(K - H), lb = length(F - K), pk = hang(K - H), pf = hang(F - K);
  if (a == 6) {
    // folded: the fore knees ahead on the ground with the shins back under the chest, the hind shins forward beside the belly
    float w = acos(clamp((H.x - uPose.z - 0.05) / la, 0.1, 0.98)), x = pk - w;
    return vec3(x, pf - (k < 2 ? -1.5 : 1.45) - x, 0.0);
  }
  if (a == 11) return vec3(k < 2 ? -0.25 : 0.2, k < 2 ? 0.35 : -0.25, 0.0);
  vec3 path = footPath(a, t, k), off, rot;
  rootPose(a, t, off, rot);
  // the foot's place as the (moved, pitched) body sees it
  vec2 T = F + path.yx - uPivot[0].yz - off.yz;
  float c = cos(rot.x), s = sin(rot.x);
  T = vec2(c * T.x + s * T.y, -s * T.x + c * T.y) + uPivot[0].yz;
  H += legShift(a, t, 4 + 2 * k).yz;
  vec2 r0 = F - uPivot[4 + 2 * k].yz, r1 = T - H;
  float d0 = length(r0), d1 = clamp(length(r1), abs(la - lb) + 0.02, la + lb - 0.001);
  float q0 = acos(clamp((la * la + d0 * d0 - lb * lb) / (2.0 * la * d0), -1.0, 1.0)), q1 = acos(clamp((la * la + d1 * d1 - lb * lb) / (2.0 * la * d1), -1.0, 1.0));
  // (a fore knee bends forward, a hock back)
  float bend = pk - hang(r0) >= 0.0 ? q0 : -q0;
  float nk = hang(r1) + bend + (k < 2 ? 1.0 : -1.0) * (q1 - q0);
  vec2 K1 = H + la * vec2(-cos(nk), sin(nk));
  float x = pk - nk, y = pf - hang(T - K1) - x;
  return vec3(x, y, path.z - x - y - rot.x);
}
vec3 jointRot(int a, float t, int b, float tool) {
  vec3 r = vec3(0.0);
  bool lie = a == 6 || a == 11;
  if (b >= 4 && (uPose.z > 0.0 || !lie)) {
    vec3 l = legTurn(a, t, b >= 12 ? b - 12 : (b - 4) / 2);
    r.x = b >= 12 ? l.z : ((b & 1) == 0 ? l.x : l.y);
    return r;
  }
  if (gaited(a)) {
    bool run = a == 2 || a == 7;
    if (b == 1) r.x = (a == 1 ? 0.045 * sin(2.0 * t + 0.6) + 0.05 : a == 4 ? -0.04 + 0.02 * sin(2.0 * t) : 0.16 - 0.1 * sin(t + 0.3));
    if (b == 2) r.x = run ? -0.1 : -0.03 * sin(2.0 * t + 0.2);
    if (b == 3) r = vec3(run ? 0.55 : 0.08, 0.14 * sin(t), 0.0);
    return r;
  }
  if (a == 22 || a == 14) {
    // grazing: the muzzle at the grass, cropping along to one side and the other, now and then up to look and chew, the tail at the flies
    float up = smoothstep(0.86, 0.97, sin(t * 0.13 + iAnim.w * 40.0)) * (uPose.x > 0.0 ? 1.0 : 0.0);
    if (b == 1) r = vec3((uPose.x > 0.0 ? uPose.x : 1.05) * (1.0 - 0.85 * up) + 0.025 * sin(t * 2.0), 0.3 * sin(t * 0.21 + iAnim.w * 9.0) * (1.0 - 0.5 * up), 0.0);
    if (b == 2) r.x = (uPose.x > 0.0 ? uPose.y : 0.45) * (1.0 - up) + 0.05 * sin(t * 3.1);
    if (b == 3) r = vec3(0.05, 0.0, 0.3 * sin(t * 1.1) * smoothstep(0.1, 0.7, sin(t * 0.23 + iAnim.w * 20.0)));
    return r;
  }
  if (lie) {
    // (the older bodies) lying down, legs folded under (asleep) / on its side (dead: the root rolls it over)
    if (b == 4 || b == 6) r.x = -1.3; if (b == 5 || b == 7) r.x = 2.2;
    if (b == 8 || b == 10) r.x = 1.25; if (b == 9 || b == 11) r.x = -2.2;
    if (b == 1) r.x = a == 6 ? (uPose.z > 0.0 ? 0.35 : 0.6) : 0.2;
    if (b == 2) r = vec3(a == 6 ? 0.25 : 0.0, a == 6 ? 0.5 : 0.0, 0.0);
    if (b == 3 && uPose.z > 0.0) r = vec3(a == 6 ? 0.75 : 0.5, a == 6 ? 0.5 : 0.0, 0.0); // the tail laid out on the ground
    return r;
  }
  if (a == 8) {
    float k = strike(t);
    if (b == 1) r.x = 0.4 + 0.5 * k; if (b == 2) r.x = 0.3;
    return r;
  }
  // idle: head up, looking around; the tail swishes at times
  if (b == 1) r = vec3(-0.04 + 0.05 * sin(t * 0.5), 0.35 * sin(t * 0.23), 0.0);
  if (b == 2) r = vec3(0.1 * sin(t * 0.7), 0.15 * sin(t * 0.4), 0.0);
  if (b == 3) r = vec3(0.02, 0.0, 0.28 * sin(t * 1.3) * smoothstep(0.0, 0.7, sin(t * 0.31)));
  return r;
}
#endif

#if PLAN == 4
// ── bird: 0 body 1 head 2/3 wing L 4/5 wing R 6 tail 7/8 legs (baked birds) ──
// uPose.x: 1 for a baked bird (spread wings and folded ones are parts of their own), uPose.y how high the back must tip to peck, uPose.z its leg
bool gaited(int a) { return a == 1 || a == 2 || a == 4 || a == 7; }
vec2 birdFoot(float t, int b) { float f = fract(t / (2.0 * BPI) + (b == 7 ? 0.0 : 0.5)), w = uWay.x * 0.6; if (f < 0.6) return vec2(w * (0.5 - f / 0.6), 0.0); float s = (f - 0.6) / 0.4; return vec2(w * (s - 0.5), sin(BPI * s)); }
vec3 legShift(int a, float t, int b) {
  // a walking hen holds its head still in the air, then thrusts it on
  if (b == 1 && uPose.x > 0.0 && gaited(a)) { float f = fract(t / BPI); return vec3(0.0, 0.0, 0.06 * (f < 0.65 ? 0.5 - f / 0.65 : (f - 0.65) / 0.35 - 0.5)); }
  return vec3(0.0);
}
vec3 jointRot(int a, float t, int b, float tool) {
  vec3 r = vec3(0.0);
  if (a == 23) {
    // flap-flap-glide: the wingbeat fades in and out over a slow envelope
    float env = 0.35 + 0.65 * smoothstep(-0.3, 0.6, sin(t * 0.17));
    float f = sin(t) * env;
    float g = sin(t - 0.7) * env;
    if (b == 2) r.z = 0.9 * f + 0.1; if (b == 4) r.z = -0.9 * f - 0.1;
    if (b == 3) r.z = 0.5 * g; if (b == 5) r.z = -0.5 * g;
    if (b == 1) r.x = -0.05;
    if (b == 6) r.x = 0.08 * sin(t * 0.3);
    return r;
  }
  bool peck = a == 22 || a == 14;
  if (uPose.x > 0.0) {
    // down to peck, twice or three times, then up to look about
    float dn = peck ? smoothstep(-0.2, 0.3, sin(t * 0.55)) : 0.0;
    if (b == 1) r = vec3(dn * (1.15 + 0.3 * sin(t * 4.0)) + (peck ? 0.0 : 0.08 * sin(t * 0.6)), (1.0 - dn) * 0.5 * (floor(3.0 * fract(t * 0.11)) - 1.0) * 0.8, 0.0);
    if (b == 0) r.x = dn * uPose.y;
    if (b == 7 || b == 8) r.x = gaited(a) ? -asin(clamp(birdFoot(t, b).x / uPose.z, -0.9, 0.9)) : -dn * uPose.y;
    return r;
  }
  // perched / walking: wings folded back along the body, the head bobbing and pecking
  if (b == 2) r = vec3(0.0, 1.45, -1.2); if (b == 4) r = vec3(0.0, -1.45, 1.2);
  if (b == 3) r = vec3(0.0, 1.3, 0.0); if (b == 5) r = vec3(0.0, -1.3, 0.0);
  if (b == 1) r.x = peck ? 0.9 * max(0.0, sin(t * 2.0)) : 0.1 * sin(t * 0.6);
  if (b == 0) r.x = (a == 1) ? 0.1 * sin(t * 2.0) : 0.0;
  return r;
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) {
  off = vec3(0.0); rot = vec3(0.0);
  if (a == 23) { off.y = 0.04 * sin(t); rot.z = 0.15 * sin(t * 0.13); }
  else if (uPose.x > 0.0 && gaited(a)) off.y = -0.018 + 0.012 * cos(2.0 * t);
  // (roosting or dead)
  else if (uPose.x > 0.0 && a == 6) off.y = -uPose.z * 0.85;
  else if (uPose.x > 0.0 && a == 11) { rot.z = 1.45; off.y = 0.14 - uPivot[0].y; }
}
#endif

#if PLAN == 5
// ── fish / whale: a travelling wave toward the tail (a yaw wave; whales pitch) ──
vec3 jointRot(int a, float t, int b, float tool) {
  float k = float(b);
  float w = (0.12 + 0.12 * k) * sin(t - k * 0.8);
  return uPitchSwim > 0.5 ? vec3(w * 0.6, 0.0, 0.0) : vec3(0.0, w, 0.0);
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) { off = vec3(0.0); rot = vec3(0.0); }
#endif

#if PLAN == 6
vec3 jointRot(int a, float t, int b, float tool) { return b == 1 ? vec3(0.0, 0.0, 0.7 * sin(t * 13.0)) : vec3(0.0); }
void rootPose(int a, float t, out vec3 off, out vec3 rot) { off = vec3(0.0); rot = vec3(0.0, 0.0, 0.3 * sin(t * 0.7)); }
#endif

#if PLAN == 7
vec3 jointRot(int a, float t, int b, float tool) {
  if (b == 1) return vec3(0.0, 0.0, 0.45 * sin(t));
  if (b == 2) return vec3(0.0, 0.0, -0.45 * sin(t));
  if (b == 3) return vec3(0.1 * sin(t - 1.0), 0.15 * sin(t * 0.5), 0.0);
  return vec3(0.0);
}
void rootPose(int a, float t, out vec3 off, out vec3 rot) { off = vec3(0.0, 0.1 * sin(t - 0.5), 0.0); rot = vec3(0.05 * sin(t - 1.5), 0.0, 0.0); }
#endif

// pose one point / normal through bone b's chain, the two states' joint angles blended per bone (and the root's
// offset and rotation lerped) before posing once. (Mixing two fully posed positions collapsed a body changing between
// upright and lying or sitting: mid-blend a person lay flat a metre above the ground.)
// iStyle.y: the tool (0-31), + 32 with a shield on the other arm, + 64 x the side's colour (crowds.ts)
${SIDE_GLSL}
float heldOf() { return mod(floor(iStyle.y + 0.5), 32.0); }
bool shielded() { return mod(floor(iStyle.y / 32.0 + 0.01), 2.0) > 0.5; }
vec3 poseChain(int b, vec3 p, inout vec3 n, int aA, float tA, int aB, float tB, float w, float tool, float childHead) {
  bool both = w < 0.999;
  for (int k = 0; k < 6; k++) {
    if (b < 0) break;
    vec3 piv = uPivot[b];
#if PLAN == 0
    if (b == 2 && childHead > 0.5) p = piv + (p - piv) * 1.22;
#endif
#if PLAN == 2
    if (b == 0) p.xz *= 1.0 + 0.07 * sin(w >= 0.5 ? tA : tB);
#endif
    vec3 e = jointRot(aA, tA, b, tool);
    if (both) e = mix(jointRot(aB, tB, b, tool), e, w);
#if PLAN == 0
    // the shield arm in a fight: held up before the body, whatever the other does
    if ((b == 3 || b == 4) && (aA == 8 || aA == 55) && shielded()) e = b == 3 ? vec3(-0.62 + 0.1 * sin(tA), 0.0, 0.12) : vec3(-1.05, -1.15, 0.0);
#endif
    p = rotE(p - piv, e) + piv;
    n = rotE(n, e);
#if PLAN == 3
    if (b == 2 && childHead > 0.5) p = piv + (p - piv) * 1.16;
#endif
#if PLAN == 3 || PLAN == 4
    vec3 sh = legShift(aA, tA, b);
    if (both) sh = mix(legShift(aB, tB, b), sh, w);
    p += sh;
#endif
    b = uParent[b];
  }
  vec3 off, rot;
  rootPose(aA, tA, off, rot);
  if (both) {
    vec3 offB, rotB;
    rootPose(aB, tB, offB, rotB);
    off = mix(offB, off, w);
    rot = mix(rotB, rot, w);
  }
  vec3 rp = uPivot[0];
  p = rotE(p - rp, rot) + rp + off;
  n = rotE(n, rot);
  return p;
}

// the two states blended (a quarter-second ease on a change)
vec3 posed(int b, vec3 p, inout vec3 n) {
  int aA = int(iAnim.x + 0.5), aB = int(iAnim.y + 0.5);
  float speed = max(iStyle.z, 0.05) * uFreqK;
  float tA = uAnimTime * animFreq(aA) * speed * 6.2831853 + iAnim.w * 6.2831853;
  float tB = uAnimTime * animFreq(aB) * speed * 6.2831853 + iAnim.w * 6.2831853;
  // (a walker: the phase is the ground covered over the stride, crowds.ts, so the feet hold where they are set down)
  if (iStyle.z < 0.0) tA = iAnim.w * 6.2831853;
#if PLAN == 3 || PLAN == 4
  // (an animal's legs go by the ground it has covered over its stride: animals.ts)
  if (gaited(aA)) tA = iStyle.w * 6.2831853;
  if (gaited(aB)) tB = iStyle.w * 6.2831853;
#endif
  float child = mod(floor(iStyle.x / 512.0), 2.0);
  vec3 q = poseChain(b, p, n, aA, tA, aB, tB, iAnim.z, heldOf(), child);
  n = normalize(n);
  return q;
}

// selection: hair / clothing / hat / beard / tool per instance (a hidden vertex collapses)
bool bodyVisible() {
  int st = int(iStyle.x + 0.5);
  int req = int(aSel.x + 0.5), forbid = int(aSel.y + 0.5);
  if (req != 0 && (st & req) == 0) return false;
#if PLAN == 3
  return true; // (y and z carry the coat's zones)
#endif
#if PLAN == 4
  // (baked birds: z 1 is the spread wing, 2 the folded one and the legs)
  { bool fl = (iAnim.z > 0.5 ? iAnim.x : iAnim.y) > 22.5; if (aSel.z > 0.5 && aSel.z < 2.5 && (aSel.z < 1.5) != fl) return false; return true; }
#endif
  if ((st & forbid) != 0) return false;
  if (aSel.z > 30.5) return shielded();
#if PLAN == 0
  // (wrapped on a bier: the shroud is all there is to see)
  if (abs(heldOf() - 23.0) < 0.5 && abs(aSel.z - 23.0) > 0.5) return false;
#endif
  if (aSel.z > 0.5 && abs(aSel.z - heldOf()) > 0.5) return false;
  return true;
}
`;

const VERT_BEGIN = /* glsl */ `
  vec3 bodyN = objectNormal;
  vec3 transformed = vec3(0.0, -1000.0, 0.0);
  // hidden parts (other hair styles, clothing tiers, tools) collapse before any posing work
  if (bodyVisible()) {
    int b0 = int(aRig.x + 0.5), b1 = int(aRig.y + 0.5);
    vec3 n0 = objectNormal;
    vec3 pr = position;
#if PLAN == 0
    // (a spear is levelled in the thrust: its point past the hand)
    int sa = int(iAnim.x + 0.5);
    if (abs(aSel.z - 3.0) < 0.5 && (sa == 55 || sa == 8)) { pr.yz = vec2(1.57, 0.06) - pr.yz; n0.yz = -n0.yz; }
    // (a robe is caught up at a run)
    if (b0 == 0 && b1 >= 7 && (sa == 2 || sa == 7 || sa == 55 || sa == 8) && pr.y < 0.5) pr = vec3(pr.x * 0.9, 0.5 - (0.5 - pr.y) * 0.45, pr.z * 0.9);
#endif
    vec3 p0 = posed(b0, pr, n0);
    if (aRig.z < 0.999 && b1 != b0) {
      vec3 n1 = objectNormal;
      vec3 p1 = posed(b1, pr, n1);
#if PLAN == 0
      // (the hem follows the thighs, but cloth hangs: the further a leg would pull the hem, the less it goes along; over the
      // knee it does, or the knee came through)
      if (b0 == 0 && b1 >= 7) { vec3 dl = p1 - p0; p1 = p0 + dl / (1.0 + 2.2 * smoothstep(0.55, 0.35, position.y) * max(0.0, length(dl) - 0.2)); }
#endif
      transformed = mix(p1, p0, aRig.z);
      bodyN = normalize(mix(n1, n0, aRig.z));
    } else { transformed = p0; bodyN = n0; }
  }
`;

const VERT_PARS = /* glsl */ `
${BODY_ANIM_GLSL}
attribute vec3 iColA;
attribute vec3 iColB;
attribute vec3 iColC;
attribute float iFade;
varying float vFade;
varying vec3 vBodyPos;
varying vec3 vColA;
varying vec3 vColB;
varying vec3 vColC;
varying float vPart;
varying float vAO;
varying vec3 vLocal;
varying float vStyle;
#if PLAN == 3 || PLAN == 4
varying vec4 vZone;
#endif
`;

// the culture's accent dye (STYLE dye bits 18-19: crowds.ts cultureBits): madder red, indigo, weld yellow, undyed linen
const FRAG_FUNCS = /* glsl */ `
vec3 dyeOf(int st) {
  int d = (st >> 18) & 3;
  return d == 0 ? vec3(0.4, 0.07, 0.045) : d == 1 ? vec3(0.055, 0.085, 0.25) : d == 2 ? vec3(0.52, 0.36, 0.07) : vec3(0.6, 0.57, 0.5);
}
// the culture's woven trim at rest-pose point p: the cloth's darker companion as the ground, the settlement's motif in
// its accent dye — stripes, zigzag, checks or lozenges (STYLE pat bits 16-17), ~2.5 cm a repeat
vec3 trimOf(vec3 colA, int st, vec3 p, float detail) {
  float l = dot(colA, vec3(0.3, 0.55, 0.15));
  vec3 ground = mix(colA * 0.45, vec3(l) * 0.5, 0.45);
  float mu = atan(p.x, p.z) * 0.18 * 40.0, mv = p.y * 40.0;
  int pat = (st >> 16) & 3;
  float m;
  if (pat == 0) m = step(0.45, abs(sin(mv * 4.7)));
  else if (pat == 1) m = 1.0 - smoothstep(0.1, 0.22, abs(fract(mv) - abs(fract(mu) - 0.5) * 2.0));
  else if (pat == 2) m = mod(floor(mu * 2.0) + floor(mv * 2.0), 2.0);
  else { vec2 c = fract(vec2(mu, mv)) - 0.5; m = 1.0 - step(0.3, abs(c.x) + abs(c.y)); }
  return mix(ground, dyeOf(st), m * mix(0.55, 1.0, detail));
}
`;

// the coats of the animals. z.x points (legs, muzzle, tips), z.y wool or face, z.z the coat (animals.ts COAT): pattern + 16 x the points' colour
// (0 black-brown, 1 white, 2 the coat itself, 3 the coat darker) + 256 x a seed; vColB the coat, vColA the second colour, vColC the belly
const COAT_FUNCS = /* glsl */ `
#if PLAN == 3 || PLAN == 4
void animalCoat(int part, vec4 z, float vp, vec3 p, float detail, inout vec3 alb, inout float rough, inout float bh, inout float bk) {
  int code = int(z.z + 0.5);
  if (code == 0) return; // (the older bodies)
  int pat = code & 15, tone = (code >> 4) & 15;
  vec3 sd = vec3(float((code >> 8) & 255) * 1.37);
  vec3 pc = tone == 0 ? vec3(0.018, 0.014, 0.011) : tone == 1 ? vec3(0.62, 0.58, 0.5) : tone == 3 ? vColB * 0.4 : vColB;
  float big = snoise(p * 2.3 + sd), mid = snoise(p * 7.0 + sd);
#if PLAN == 3
  // hair lies back along the body and down the legs
  float strand = detail > 0.01 ? snoise(vec3(p.x * 70.0, p.y * 60.0 + p.z * 14.0, p.z * 16.0) + sd) : 0.0;
  if (part == 13) {
    float wool = 0.0;
    vec3 c = vColB * (1.0 + 0.1 * big + 0.07 * mid);
    float bw = clamp((vp - 13.0) / 0.4 + mid * 0.1, 0.0, 1.0);
    if (pat == 1) { float m = smoothstep(-0.03, 0.03, snoise(vec3(p.x * 1.2 * sign(p.x + 0.01), p.y * 1.5, p.z * 1.8) + sd + step(0.0, p.x) * 3.7) + 0.25 * mid * 0.5 + 0.12); c = mix(vColA, c, m); bw *= 0.3; }          // pied
    else if (pat == 2) c = mix(c, vColA, smoothstep(0.35, 0.6, z.y));                                                                       // a white face or blaze
    else if (pat == 3) { vec3 q = p * vec3(9.0, 10.0, 9.0) + sd; c = mix(c, vColA, smoothstep(0.34, 0.24, length(fract(q + 0.25 * vec3(snoise(q * 0.5), snoise(q * 0.5 + 5.0), 0.0)) - 0.5)) * smoothstep(0.62, 0.72, p.y) * (1.0 - bw)); } // a fawn's spots
    else if (pat == 4) c *= mix(1.0, 0.62 + 0.55 * smoothstep(-0.7, 0.9, strand + 0.45 * mid), 0.8);                                          // grizzled
    else if (pat == 5) c = mix(c, vColA, smoothstep(0.1, 0.5, sin(p.z * 42.0 + 5.0 * mid + p.y * 9.0)) * (1.0 - bw) * 0.75);               // brindled
    else if (pat == 6) { float s = smoothstep(0.6, 0.74, p.y + 0.05 * mid) * smoothstep(0.66, 0.42, p.z); c = mix(c, vColA, s); bw *= 1.0 - s; } // a dark saddle
    else if (pat == 7) c = mix(c, vColA, smoothstep(0.03, -0.01, abs(p.z - 0.3 + 0.03 * big) - 0.1));                                      // belted
    else if (pat == 8) c = mix(c, vColA, smoothstep(0.1, 0.55, snoise(p * 16.0 + sd) + 0.4 * mid));                                        // speckled, dappled
    else if (pat == 9) c = mix(c, vColA, smoothstep(0.2, 0.6, sin(p.y * 48.0 + 2.0 * p.z + mid)) * smoothstep(0.45, 0.55, p.y));            // a piglet's stripes
    c = mix(c, vColC * (1.0 + 0.08 * mid), smoothstep(0.1, 0.9, bw));
    c = mix(c, pc, clamp(z.x, 0.0, 1.0) * (tone == 2 ? 0.0 : 0.95));
    if (pat == 10) {
      // a fleece: locks with shade between them; the face and legs are hair
      wool = smoothstep(0.35, 0.65, z.y);
      float lock = snoise(p * 21.0 + sd) * 0.6 + 0.4 * snoise(p * 47.0);
      vec3 f = vColB * (0.84 + 0.2 * lock) * mix(vec3(1.0), vec3(0.8, 0.74, 0.64), smoothstep(0.75, 0.45, p.y) * 0.8);
      c = mix(mix(c, vColA, clamp(z.x, 0.0, 1.0)), f, wool);
      bh = 0.006 * lock * wool;
    }
    alb = c * (1.0 + 0.16 * strand * (1.0 - wool) * detail);
    bh += 0.0012 * strand * (1.0 - wool); bk = detail; rough = mix(0.72, 0.95, wool);
  } else if (part == 3) { alb = mix(vColB * 0.5, tone == 2 ? vColB * 0.6 : pc, clamp(z.x, 0.0, 1.0)) * (0.85 + 0.3 * strand); rough = 0.65; bh = 0.002 * strand; bk = detail; }
  else if (part == 15) { float ring = 0.9 + 0.12 * sin(length(p.xy) * 160.0); alb = mix(vec3(0.36, 0.3, 0.21) * ring, vec3(0.04, 0.034, 0.03), z.x); rough = 0.45; }
  else alb = z.y > 0.5 ? vec3(0.6, 0.55, 0.45) : vec3(0.48, 0.3, 0.25);
#else
  if (part == 13) {
    float bw = clamp((vp - 13.0) / 0.4, 0.0, 1.0);
    // rows of feathers, darker at their edges on the wings and the back
    float fe = detail > 0.01 ? smoothstep(0.55, 1.0, sin(p.z * 75.0 + 2.0 * sin(p.y * 60.0 + p.x * 50.0))) : 0.0;
    vec3 c = vColB * (1.0 + 0.1 * mid);
    if (pat == 8) c = mix(c, vColA, smoothstep(-0.05, 0.25, snoise(p * 48.0 + sd)));
    c = mix(c, vColC, smoothstep(0.1, 0.9, bw));
    c = mix(c, pc, clamp(z.x, 0.0, 1.0));
    alb = c * (1.0 - 0.28 * fe * detail * (1.0 - 0.5 * bw));
    if (z.y > 2.5) alb = vec3(0.42, 0.022, 0.016);
    rough = 0.7;
  } else if (part == 15) { alb = z.x > 0.1 ? vec3(0.3, 0.21, 0.09) : vec3(0.6, 0.36, 0.05); rough = 0.5; }
#endif
}
#endif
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
uniform float uTime;
varying vec3 vBodyPos;
varying vec3 vColA;
varying vec3 vColB;
varying vec3 vColC;
varying float vPart;
varying float vAO;
varying vec3 vLocal;
varying float vStyle;
#if PLAN == 3 || PLAN == 4
varying vec4 vZone;
#endif
varying float vFade;
// a tailored coat: the clothing colour as heavier wool, a little darker (at × 0.55 a steam-age crowd went black)
vec3 coatOf(vec3 c) { return c * 0.8 + 0.006; }
${FRAG_FUNCS}
${COAT_FUNCS}
float bodyCloudShadow(vec3 P, vec3 sunB) {
  if (uCloudOn < 0.5) return 1.0;
  float mid = 0.5 * (uCloudShell.x + uCloudShell.y);
  vec2 hit = raySphere(P, sunB, mid);
  if (hit.y < 0.0) return 1.0;
  vec3 q = P + sunB * hit.y;
  vec2 cs = texture(uCloudCov, normalize(q)).rg;
  return max(exp(-cloudDensityAt(q, 0.35, cs.x, cs.y, false) * (uCloudShell.y - uCloudShell.x) * 0.4), 0.3);
}
`;

const FRAG_SURFACE = /* glsl */ `
  // LOD cross-fade (crowds.ts / animals.ts): the two LODs share the pixels of a screen-space dither across the band
  if (vFade < 0.999) {
    float hd = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    if (vFade >= 0.0 ? hd >= vFade : hd < 1.0 + vFade) discard;
  }
  int part = int(vPart + 0.5);
  int st = int(vStyle + 0.5);
  float fwL = length(fwidth(vLocal));
  float detail = 1.0 - smoothstep(0.004, 0.02, fwL);
  // the finest patterns (a weave, single hair strands: ~6 mm) only where they span several pixels, or they alias
  float fineD = 1.0 - smoothstep(0.0012, 0.003, fwL);
  vec3 alb = vec3(0.5);
  float bRough = 0.8, bMetal = 0.0;
  vec3 bEmit = vec3(0.0);
  float skinK = 0.0;
  // woven cloth and wool: a soft sheen at grazing angles (dark coats keep their form under the sun)
  float clothK = 0.0;
  // relief drawn as a bump on the normal (FRAG_NORMAL): folds in the cloth, strands in the hair (metres; faded out
  // with the detail so it never sparkles at a distance)
  float bumpH = 0.0, bumpK = 0.0;
  if (part == 0) {
    // skin: a little less saturated than the palette (with the grade's saturation it read as flat orange plasticine),
    // matte with a soft sheen, and alive — blood under the cheeks, nose, ears, knuckles and knees, paler palms
    float sl = dot(vColB, vec3(0.2126, 0.7152, 0.0722));
    alb = mix(vec3(sl), vColB, 0.78) * (0.95 + 0.08 * fbm3(vLocal * 45.0) * detail);
#if PLAN == 0
    float face = smoothstep(0.07, 0.0, abs(vLocal.y - 1.6)) * smoothstep(0.03, 0.065, abs(vLocal.x)) * smoothstep(0.04, 0.08, vLocal.z);
    float nose = smoothstep(0.03, 0.0, length(vLocal - vec3(0.0, 1.6, 0.115)));
    float ear = smoothstep(0.03, 0.0, length(vec3(abs(vLocal.x) - 0.088, vLocal.y - 1.625, vLocal.z)));
    float hand = smoothstep(0.06, 0.0, length(vec3(abs(vLocal.x) - 0.233, vLocal.y - 0.79, vLocal.z - 0.022)));
    float knee = smoothstep(0.06, 0.0, length(vec3(abs(vLocal.x) - 0.1, vLocal.y - 0.5, vLocal.z - 0.05)));
    float flush = max(max(face * 0.8, nose), max(ear, max(hand * 0.6, knee * 0.5)));
    alb *= mix(vec3(1.0), vec3(1.1, 0.88, 0.84), flush);
    // weathered extremities: hands, forearms and feet darker and ruddier, the face and neck a little sun-browned, the
    // body paler where it is clothed most of the time; a faint blotchy mottle (skin is never one flat colour)
    float ext = max(smoothstep(0.98, 0.84, vLocal.y) * smoothstep(0.16, 0.21, abs(vLocal.x)), smoothstep(0.14, 0.06, vLocal.y));
    alb *= mix(vec3(1.0), vec3(0.86, 0.8, 0.78), ext * 0.8);
    alb *= mix(vec3(1.0), vec3(0.94, 0.91, 0.88), smoothstep(1.4, 1.5, vLocal.y) * (1.0 - face * 0.5));
    alb *= mix(vec3(1.0), vec3(1.05, 1.03, 1.02), smoothstep(1.0, 1.15, vLocal.y) * smoothstep(1.42, 1.3, vLocal.y) * smoothstep(0.17, 0.12, abs(vLocal.x)));
    alb *= 0.94 + 0.12 * fbm3(vLocal * 11.0 + 3.0);
    // palms (the inner side of the hand) paler
    alb = mix(alb, alb * vec3(1.12, 1.05, 1.0), hand * smoothstep(0.0, -0.01, sign(vLocal.x) * (vLocal.x - sign(vLocal.x) * 0.233)) * 0.6);
#endif
    bRough = 0.68; skinK = 1.0;
  }
  else if (part == 1 || part == 13) {
    // cloth: hides are mottled, woven cloth has a weave, tailored coats are darker wool
#if PLAN == 0
    vec3 base = part == 13 ? coatOf(vColA) : vColA;
#else
    vec3 base = part == 13 ? vColB : vColA;
#endif
    float weave = sin(vLocal.x * 900.0) * sin(vLocal.y * 900.0 + vLocal.z * 600.0);
    float mott = fbm3(vLocal * 22.0);
    alb = base * (0.9 + 0.08 * weave * fineD + 0.12 * mott);
    bRough = 0.9; clothK = 1.0;
#if PLAN == 0
    if ((st & 4) != 0 && (st & (8 | 16 | 32)) == 0) alb = vColA * (0.72 + 0.45 * mott);
    // folds: below the waist the cloth hangs in pleats that deepen toward the hem; above the belt it bunches in
    // horizontal creases; on the chest and back it drapes in long soft folds
    float fa = atan(vLocal.x, vLocal.z);
    float sk = smoothstep(0.93, 0.62, vLocal.y);
    float pleat = sin(fa * 11.0 + 1.7 * snoise(vec3(vLocal.x * 5.0, vLocal.y * 2.5, vLocal.z * 5.0)));
    // (a few soft, broken creases where a belt or sash gathers it: not on hides, nor on a beltless dress)
    float bunch = (st & (8 | 16 | 32)) != 0 ? smoothstep(1.03, 0.97, vLocal.y) * smoothstep(0.92, 0.95, vLocal.y) * sin(vLocal.y * 170.0 + fa * 2.0 + 3.0 * snoise(vLocal * 9.0)) * (0.5 + 0.5 * snoise(vec3(fa * 3.0, 0.0, 1.0))) : 0.0;
    float drape = smoothstep(0.96, 1.06, vLocal.y) * smoothstep(1.44, 1.3, vLocal.y) * sin(fa * 6.0 + vLocal.y * 9.0 + 2.0 * snoise(vLocal * 7.0));
    float fold = sk * pleat + 0.35 * bunch + 0.3 * drape;
    alb *= 1.0 - 0.16 * detail * max(0.0, -fold);
    // the hem: grubby and worn darker over its last hand's breadth (dress, coat tails, tunic skirt)
    float hemY = (st & 64) != 0 ? 0.12 : (st & 32) != 0 ? 0.5 : (st & 16) != 0 ? 0.66 : 0.55;
    alb *= mix(vec3(1.0), vec3(0.8, 0.76, 0.7), smoothstep(hemY + 0.08, hemY, vLocal.y) * sk);
    bumpH = 0.006 * fold; bumpK = detail;
#endif
  }
  else if (part == 2) {
    // the dyed trim / trousers: a darker, less saturated companion of the main colour
    float l = dot(vColA, vec3(0.3, 0.55, 0.15));
    alb = mix(vColA * 0.45, vec3(l) * 0.5, 0.45) * (0.92 + 0.1 * fbm3(vLocal * 30.0));
#if PLAN == 0
    // the dyed tunic's hem band shares this part with the trousers: off the legs (over 11 cm from either thigh's axis)
    // below the knee-length hem's top it is the band, woven with the culture's motif
    if (vLocal.y < 0.72 && length(vec2(abs(vLocal.x) - 0.1, vLocal.z)) > 0.113) alb = trimOf(vColA, st, vLocal, detail) * (0.92 + 0.1 * fbm3(vLocal * 30.0));
#endif
    bRough = 0.9; clothK = 1.0;
  }
#if PLAN == 0
  else if (part == 3) {
    // hair: strands running from the crown down over the head and along the locks, plaits and beard, fine light and
    // dark ones; the scalp shows along a parting (centred in long hair, to one side in short), not on the bald
    float ph = atan(vLocal.x, vLocal.z);
    float sw = 6.0 * snoise(vec3(ph * 2.0, vLocal.y * 9.0, 0.5));
    float strands = 0.5 + 0.5 * sin(ph * 44.0 + sw);
    float fine = 0.5 + 0.5 * sin(ph * 130.0 + sw * 2.0 + 3.0 * snoise(vec3(ph * 9.0, vLocal.y * 30.0, 2.0)));
    alb = vColC * (0.74 + 0.3 * strands * detail + 0.22 * (fine - 0.5) * fineD);
    float px = vLocal.x - ((st & 2) != 0 ? 0.0 : 0.02);
    float partL = smoothstep(0.0035, 0.001, abs(px)) * smoothstep(1.7, 1.73, vLocal.y) * step(-0.03, vLocal.z) * fineD;
    alb = mix(alb, mix(vColB, vColC, 0.4), partL * ((st & (8192 | 16384)) != 0 ? 0.0 : 0.5));
    bRough = 0.55;
    bumpH = 0.0012 * strands; bumpK = detail;
  }
#else
  else if (part == 3) { alb = vColC * (0.85 + 0.3 * abs(snoise(vec3(vLocal.x * 120.0, vLocal.y * 30.0, vLocal.z * 120.0))) * detail); bRough = 0.6; }
#endif
  else if (part == 4) { alb = vec3(0.012, 0.01, 0.01); bRough = 0.3; }
  else if (part == 5) { alb = vec3(0.17, 0.1, 0.05) * (0.85 + 0.25 * snoise(vLocal * vec3(8.0, 60.0, 8.0))); bRough = 0.75; }
  else if (part == 6) { alb = vec3(0.32, 0.31, 0.3); bRough = 0.38; bMetal = 0.75; }
  else if (part == 7 || part == 17) { alb = vec3(0.42, 0.32, 0.14) * (0.8 + 0.3 * sin(vLocal.y * 240.0 + sin(vLocal.x * 200.0))); bRough = 0.9; }
  else if (part == 8) { alb = vec3(0.1, 0.06, 0.035); bRough = 0.65; }
  else if (part == 9) {
#if PLAN == 0
    // fur: a hide cape (people) or the cold folk's own pelt
    vec3 fc = (st & 4) != 0 ? mix(vColA, vec3(0.16, 0.13, 0.1), 0.4) : vColC;
#else
    vec3 fc = vColB;
#endif
    alb = fc * (0.7 + 0.45 * fbm3(vLocal * 40.0)); bRough = 0.95;
  }
  else if (part == 10) { alb = vColB * (0.8 + 0.3 * fbm3(vLocal * 8.0)); bRough = 0.32; }
  else if (part == 11) { alb = vec3(0.72, 0.7, 0.66); bRough = 0.25; }
  else if (part == 12) { float f = 0.7 + 0.3 * snoise(vLocal * 30.0 + vec3(0.0, -uTime * 4.0, 0.0)); bEmit = vec3(6.0, 2.2, 0.5) * f; alb = vec3(0.0); }
  else if (part == 14) { alb = vColC; bRough = 0.85; }
  else if (part == 15) { alb = vec3(0.3, 0.26, 0.2); bRough = 0.5; }
  else if (part == 16) { bEmit = mix(vColA, vec3(1.0, 0.8, 0.9), 0.4) * (1.6 + 0.6 * sin(uTime * 1.3)); alb = vColA * 0.2; }
  else if (part == 18) { alb = vec3(0.42, 0.19, 0.08) * (0.9 + 0.1 * snoise(vLocal * 40.0)); bRough = 0.7; }
  else if (part == 19) { alb = vec3(0.3, 0.29, 0.27) * (0.85 + 0.2 * snoise(vLocal * 30.0)); bRough = 0.85; }
  // game carried home: a tawny coat, paler underneath
  else if (part == 26) { alb = mix(vec3(0.36, 0.24, 0.13), vec3(0.62, 0.52, 0.4), smoothstep(0.02, -0.06, vLocal.y - 1.5)) * (0.75 + 0.4 * fbm3(vLocal * 40.0)); bRough = 0.95; }
#if PLAN == 0
  else if (part >= 20 && part <= 24) {
    // the mid / far bipeds (bodygen.ts bipedLow): one mesh for every clothing tier, each piece coloured by the
    // instance's tier — garment (hide / tunic / coat), legwear (bare / trousers), sleeves, forearms, a hair cap
    bool t0 = (st & 4) != 0, t2 = (st & 16) != 0, t3 = (st & 32) != 0;
    float sl = dot(vColB, vec3(0.2126, 0.7152, 0.0722));
    vec3 skinC = mix(vec3(sl), vColB, 0.78) * 0.94;
    float cl = dot(vColA, vec3(0.3, 0.55, 0.15));
    vec3 trouserC = mix(vColA * 0.45, vec3(cl) * 0.5, 0.45);
    vec3 coatC = coatOf(vColA);
    if (part == 20) alb = t3 ? coatC : vColA;
    else if (part == 21) alb = (t2 || t3) ? trouserC : skinC;
    else if (part == 22) alb = t0 ? skinC : t3 ? coatC : vColA;
    else if (part == 23) alb = t3 ? coatC : skinC;
    else if (part == 24) alb = (st & 32768) != 0 ? mix(dyeOf(st) * 0.5, vec3(0.3, 0.25, 0.18), 0.3) : (st & 3) != 0 ? vColC : skinC;
    else alb = vec3(0.58, 0.55, 0.48);
    bRough = 0.88;
    clothK = part == 24 || (part == 21 && !(t2 || t3)) || (part == 23 && !t3) ? 0.0 : 1.0;
  }
  else if (part == 25) {
    // linen: an apron, a shirt front — off-white, a little greyed and creased
    alb = vec3(0.6, 0.57, 0.5) * (0.88 + 0.14 * fbm3(vLocal * 30.0));
    bRough = 0.85; clothK = 1.0;
    bumpH = 0.003 * sin(atan(vLocal.x, vLocal.z) * 16.0 + 2.0 * snoise(vLocal * 6.0)) * smoothstep(0.93, 0.6, vLocal.y); bumpK = detail;
  }
  else if (part == 27) {
    // the culture's woven trim (hem bands, necklines, sashes, plait ties): the cloth's darker companion as the ground,
    // the settlement's motif in its accent dye — stripes, zigzag, checks or lozenges (STYLE pat bits 16-17)
    alb = trimOf(vColA, st, vLocal, detail) * (0.92 + 0.1 * fbm3(vLocal * 30.0));
    bRough = 0.88; clothK = 1.0;
  }
  else if (part == 29) {
    // a shield's face: its side's colour over boards or hide, a dark ring and rim, scuffed
    float q = length(vLocal.yz - vec2(0.93, 0.02)) / 0.36;
    alb = mix(vColA, vec3(0.5, 0.46, 0.38), smoothstep(0.5, 0.47, q) * smoothstep(0.36, 0.39, q));
    alb = mix(alb, vec3(0.09, 0.065, 0.045), smoothstep(0.88, 0.92, q));
    alb *= 0.78 + 0.3 * fbm3(vLocal * 14.0); bRough = 0.75;
  }
  else if (part == 28) {
    // a headscarf: the culture's accent dye a little sun-faded (or linen), soft folds gathered toward the knot
    alb = mix(dyeOf(st) * 0.5, vec3(0.3, 0.25, 0.18), 0.3) * (0.88 + 0.16 * fbm3(vLocal * 26.0));
    bRough = 0.9; clothK = 1.0;
    bumpH = 0.0025 * sin(atan(vLocal.x, vLocal.z) * 9.0 + vLocal.y * 40.0 + 1.5 * snoise(vLocal * 20.0)); bumpK = detail;
  }
#endif
#if PLAN == 3 || PLAN == 4 || PLAN == 5 || PLAN == 6 || PLAN == 7
  // animals: the coat is the base colour, with a darker back stripe and lighter flanks
  if (part == 13 || part == 1) {
    float cm = fbm3(vLocal * 9.0);
    alb = vColB * (0.82 + 0.25 * cm); bRough = 0.85;
    // the countershaded belly, blended in by the body's part code (bodygen quadMesh: 13 + 0.4 w), mottled at its edge
    float bw = clamp((vPart - 13.0) / 0.4 + (cm - 0.5) * 0.35, 0.0, 1.0);
    alb = mix(alb, vColC * (0.9 + 0.15 * cm), smoothstep(0.2, 0.85, bw));
  }
  if (part == 9) { alb = mix(vColB, vec3(0.75, 0.72, 0.66), 0.55) * (0.75 + 0.35 * fbm3(vLocal * 30.0)); }
  if (part == 3) alb = vColB * 0.45;
#endif
#if PLAN == 3 || PLAN == 4
  if (part == 13 || part == 3 || part == 15 || part == 11) animalCoat(part, vZone, vPart, vLocal, detail, alb, bRough, bumpH, bumpK);
#endif
  alb *= vAO;
  diffuseColor.rgb = alb;
`;

// the cloth folds and hair strands of FRAG_SURFACE as a bump on the shading normal (derivative bump mapping; the
// height's slope is clamped so a part's edge, where bumpH jumps, never draws a bright seam)
const FRAG_NORMAL = /* glsl */ `
  {
    vec3 bsp = -vViewPosition;
    vec3 bsx = dFdx(bsp), bsy = dFdy(bsp);
    vec2 bdh = clamp(vec2(dFdx(bumpH), dFdy(bumpH)), -0.0015, 0.0015) * bumpK;
    vec3 br1 = cross(bsy, normal), br2 = cross(normal, bsx);
    float bdet = dot(bsx, br1);
    if (abs(bdet) > 1e-12) normal = normalize(abs(bdet) * normal - sign(bdet) * (bdh.x * br1 + bdh.y * br2));
  }
`;

const FRAG_LIGHT = /* glsl */ `
  {
    float rP = length(vBodyPos);
    vec3 upB = vBodyPos / rP;
    float sh = sunShadow(-vViewPosition, normal);
    vec3 sunCol = uSunE * sunTransmittance(rP, dot(upB, uSunDirBody)) * sh * bodyCloudShadow(vBodyPos, uSunDirBody);
    IncidentLight sunL;
    sunL.direction = uSunDirView;
    sunL.color = sunCol;
    sunL.visible = true;
    RE_Direct(sunL, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
    ${moonDirect('vBodyPos', '1.0')}
    // cloth sheen: light caught by the nap of wool and the weave at grazing angles
    if (clothK > 0.5) {
      float nv = max(dot(geometryNormal, geometryViewDir), 0.0), nl = max(dot(geometryNormal, uSunDirView), 0.0);
      reflectedLight.directDiffuse += sunCol * (diffuseColor.rgb * 0.6 + 0.025) * pow(1.0 - nv, 3.0) * (0.35 + 0.65 * nl) * 0.7;
    }
    // skin lets light in: a warm wrap term (subsurface approximation) on the terminator
    if (skinK > 0.5) {
      float wrap = max(0.0, dot(geometryNormal, uSunDirView) * 0.5 + 0.5) - max(0.0, dot(geometryNormal, uSunDirView));
      reflectedLight.directDiffuse += sunCol * diffuseColor.rgb * vec3(1.0, 0.45, 0.3) * wrap * 0.35;
    }
  }
`;

const FRAG_AMBIENT = /* glsl */ `
  {
    vec3 upB = normalize(vBodyPos);
    vec3 nB = normalize(transpose(uBodyToView) * normal);
    iblIrradiance += (skyIrradiance(upB, nB, uSunDirBody) + uNightAmbient) * mix(0.7, 1.0, max(0.0, dot(nB, upB)) * 0.5 + 0.5);
  }
`;

/** the body shader's own chunks, for a plain-lit preview (the life lane's dev pages): pose + varyings, the surface */
export const BODY_CHUNKS = { VERT_PARS, VERT_BEGIN, FRAG_SURFACE, FRAG_FUNCS, FRAG_NORMAL } as const;

export interface BodyMaterialOpts { plan: number; rig: Rig; freqK?: number; pitchSwim?: boolean;
  /** animals: quadrupeds' graze turns (neck, head), sinking when lying, lean at graze; baked birds' 1, peck tip, leg length, 0; and the metres a stride covers */
  pose?: [number, number, number, number]; way?: [number, number, number] }

function rigUniforms(rig: Rig, opts: BodyMaterialOpts): Record<string, IUniform> {
  const piv: Vector3[] = [];
  const par: number[] = [];
  for (let i = 0; i < 16; i++) {
    const p = rig.pivots[i] ?? [0, 0, 0];
    piv.push(new Vector3(p[0], p[1], p[2]));
    par.push(i < rig.parents.length ? rig.parents[i] : -1);
  }
  return { uPivot: { value: piv }, uParent: { value: par }, uFreqK: { value: opts.freqK ?? 1 }, uPitchSwim: { value: opts.pitchSwim ? 1 : 0 }, ...(opts.plan === 0 ? { uMoves: { value: moveSheet() } } : {}),
    ...(opts.plan === 3 || opts.plan === 4 ? { uPose: { value: new Vector4(...(opts.pose ?? [0, 0, 0, 0])) }, uWay: { value: new Vector3(...(opts.way ?? [1.1, 1.8, 2.8])) } } : {}) };
}

/** the body material for one mesh (rig uniforms are per mesh; programs are shared per plan) */
export function makeBodyMaterial(shared: Record<string, IUniform>, animTime: IUniform, opts: BodyMaterialOpts): MeshStandardMaterial {
  const mat = new MeshStandardMaterial({ roughness: 0.8, metalness: 0, side: opts.plan >= 4 ? DoubleSide : FrontSide });
  const rigU = rigUniforms(opts.rig, opts);
  mat.defines = { PLAN: opts.plan };
  mat.onBeforeCompile = (shader) => {
    for (const k of Object.keys(shared)) shader.uniforms[k] = shared[k];
    for (const k of Object.keys(rigU)) shader.uniforms[k] = rigU[k];
    shader.uniforms.uAnimTime = animTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <clipping_planes_pars_vertex>', `#include <clipping_planes_pars_vertex>\n${VERT_PARS}`)
      .replace('#include <beginnormal_vertex>', `vec3 objectNormal = vec3(normal);\n${VERT_BEGIN}\n  objectNormal = bodyN;`)
      .replace('#include <begin_vertex>', '')
      .replace('#include <project_vertex>', `#include <project_vertex>
  vBodyPos = (instanceMatrix * vec4(transformed, 1.0)).xyz;
  vColA = iColA; vColB = iColB; vColC = iColC;
#if PLAN == 0
  if (aRig.w > 28.5 && aRig.w < 29.5) vColA = sideDye(int(iStyle.y / 64.0 + 0.01));
#endif
  vPart = aRig.w; vAO = aSel.w; vLocal = position; vStyle = iStyle.x; vFade = 1.0 - iFade;
#if PLAN == 3 || PLAN == 4
  vZone = vec4(aSel.y, aSel.z, iStyle.y, fract(iAnim.w * 7.31));
#endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <clipping_planes_pars_fragment>', `#include <clipping_planes_pars_fragment>\n${FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${FRAG_SURFACE}`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = bRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = bMetal;')
      // a skinned normal can turn away from the eye where a joint bends hard (blended between two bones): reflected
      // back toward the viewer it shades as the surface it is, instead of a pale Fresnel glow on a bent shin or hem
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n  { vec3 vv = normalize(vViewPosition); float nv = dot(normal, vv); if (nv < 0.0) normal = normalize(normal - 1.05 * nv * vv); }\n' + FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = bEmit;')
      .replace('#include <lights_fragment_begin>', `#include <lights_fragment_begin>\n${FRAG_LIGHT}`)
      .replace('#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${FRAG_AMBIENT}`);
  };
  mat.customProgramCacheKey = () => `genesis-body-v5-${opts.plan}`;
  return mat;
}

const DEPTH_VERT = /* glsl */ `
#include <common>
${BODY_ANIM_GLSL}
#include <logdepthbuf_pars_vertex>
void main() {
  vec3 objectNormal = vec3(normal);
${VERT_BEGIN}
  vec4 mv = modelViewMatrix * instanceMatrix * vec4(transformed, 1.0);
  gl_Position = projectionMatrix * mv;
#include <logdepthbuf_vertex>
}
`;
const DEPTH_FRAG = /* glsl */ `
#include <logdepthbuf_pars_fragment>
void main() {
#include <logdepthbuf_fragment>
  gl_FragColor = vec4(1.0);
}
`;

/** shadow caster with the same pose */
export function makeBodyDepthMaterial(animTime: IUniform, opts: BodyMaterialOpts): ShaderMaterial {
  return orthoDepth(new ShaderMaterial({
    vertexShader: DEPTH_VERT, fragmentShader: DEPTH_FRAG, defines: { PLAN: opts.plan },
    uniforms: { ...rigUniforms(opts.rig, opts), uAnimTime: animTime }, colorWrite: false, side: DoubleSide,
  }));
}
