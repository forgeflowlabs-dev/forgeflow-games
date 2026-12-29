/**
 * FORM SHADERS [M10 PLACE]: the landmark stone (landmark.glsl.js) for things with
 * parts that move: a gate that falls, a pillar that topples, a lid, an anchor
 * stone that wakes, banners. Used by world/formMesh.js.
 *
 * Every vertex belongs to one of ROWS parts. A part turns about a level axis
 * through its own pivot, moves up or down, and has its own share of the glow.
 * Cloth (material 3 on a piece that has `bob`) hangs from its glow channel:
 * 0 at the pole, 1 at the free end. It waves in the wind and gives way to a rider.
 */
import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "./prepass.glsl.js";
import { LM_SHADE } from "./landmark.glsl.js";

export const ROWS = 32;

const POINT = /* glsl */`
in vec4 position;   // xyz world, w metres over the local ground
in vec4 aN;         // normal, bob
in vec4 aM;         // cavity, glow (cloth: how loose), (material + 4 x part) / 255, seed
uniform vec4 uFmA[${ROWS}];   // pivot xyz, angle
uniform vec4 uFmB[${ROWS}];   // axis x, axis z, lift, glow share
uniform vec4 uFmWind;       // wind x, z, strength, time
uniform vec4 uFmRider;      // rider xyz, how hard he brushes by

int fmRow() { return int(aM.z * 255.0 + 0.5) >> 2; }
bool fmCloth() { return aN.w > 0.004 && (int(aM.z * 255.0 + 0.5) & 3) == 3; }

vec3 fmTurn(vec3 v, vec3 k, float c, float s) { return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c); }

vec3 fmPoint() {
    vec3 p = position.xyz;
    int r = fmRow();
    vec4 A = uFmA[r], B = uFmB[r];
    if (fmCloth()) {
        float w = aM.y, ph = aM.w * 41.0 + p.y * 0.55 + dot(p.xz, uFmWind.xy) * 0.9;
        float t = uFmWind.w;
        vec2 side = vec2(-uFmWind.y, uFmWind.x);
        float sway = sin(t * 2.3 - ph) * 0.55 + sin(t * 3.9 - ph * 1.7) * 0.28;
        p.xz += (uFmWind.xy * (0.35 + 0.35 * sin(t * 0.7 + ph * 0.2)) + side * sway) * w * w * (0.25 + 0.55 * uFmWind.z);
        p.y += w * w * 0.16 * sin(t * 1.9 - ph);
        vec3 d = p - uFmRider.xyz - vec3(0.0, 1.0, 0.0);
        float q = 1.0 - smoothstep(0.3, 2.1, length(d * vec3(1.0, 0.6, 1.0)));
        p.xz += normalize(d.xz + 1e-4) * q * w * (0.5 + uFmRider.w);
    } else if (aN.w > 0.004) {
        float ph = aM.w * 41.0;
        p.y += sin(uFmWind.w * 0.41 + ph * 1.7) * 2.2 * aN.w;
    }
    if (A.w != 0.0) p = A.xyz + fmTurn(p - A.xyz, vec3(B.x, 0.0, B.y), cos(A.w), sin(A.w));
    p.y += B.z;
    return p;
}
`;

export const formVertex = /* glsl */`
#include "lib/common"
` + POINT + /* glsl */`
uniform float uFmOwn;       // 0 their colours, 1 yours
out vec4 vP;
out vec3 vN;
out vec4 vM;
void main() {
    vec3 p = fmPoint();
    int r = fmRow();
    vec3 n = aN.xyz;
    if (uFmA[r].w != 0.0) n = fmTurn(n, vec3(uFmB[r].x, 0.0, uFmB[r].y), cos(uFmA[r].w), sin(uFmA[r].w));
    vP = vec4(p, position.w + p.y - position.y);
    vN = n;
    float mat = float(int(aM.z * 255.0 + 0.5) & 3);
    vM = fmCloth() ? vec4(aM.x, 0.0, 4.0 + uFmOwn, aM.w) : vec4(aM.x, aM.y * uFmB[r].w, mat, aM.w);
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const formDepthVertex = /* glsl */`
uniform mat4 lightViewProjection;
` + POINT + /* glsl */`
void main() { gl_Position = lightViewProjection * vec4(fmPoint(), 1.0); }
`;

export const formPrepassVertex = /* glsl */`
uniform mat4 viewProjection;
` + POINT + PREPASS_VS_VARYINGS + PREPASS_EMIT + /* glsl */`
void main() { prepassEmit(viewProjection * vec4(fmPoint(), 1.0), 0.0); }
`;

export const formFragment = LM_SHADE + /* glsl */`
in vec4 vP;
in vec3 vN;
in vec4 vM;
uniform float uLmFacet;
layout(location = 0) out vec4 outColor;
void main() {
    // A stone the eye passes through thins out: it must never hide the rider.
    if (shadowIGN(gl_FragCoord.xy) >= smoothstep(0.9, 2.2, distance(vP.xyz, uCameraPos))) discard;
    outColor = vec4(lmShade(vP, vN, vM, vM.z > 3.5 ? 0.0 : uLmFacet), 1.0);
}
`;

/* ------------------------------------------------------------------ *
 * The storm that stands on a held anchor, and the veil in a gate
 * ------------------------------------------------------------------ */

/** Two crossed sheaths of cloud on a tall open cylinder; torn open as uStorm.x falls. */
export const stormVertex = /* glsl */`
#include "lib/common"
in vec3 position;           // x: turn 0..1, y: height 0..1, z: shell 0 or 1
uniform vec4 uStormAt;      // xyz foot, height
uniform vec4 uStorm;        // amount, tear, radius, seed
out vec3 vQ;
out vec3 vW;
void main() {
    float a = position.x * TAU, h = position.y;
    float flare = 0.42 + 1.35 * pow(h, 1.7) + 0.55 * exp(-h * 16.0);
    float r = uStorm.z * flare * (1.0 + position.z * 0.45) * (1.0 + uStorm.y * 2.2);
    float lean = h * h;
    vec3 p = uStormAt.xyz + vec3(cos(a) * r + sin(uTime * 0.31 + h * 3.0) * lean * 9.0, h * uStormAt.w, sin(a) * r + cos(uTime * 0.27 + h * 2.6) * lean * 9.0);
    vQ = vec3(position.x, h, position.z);
    vW = p;
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const stormFragment = /* glsl */`
#include "lib/common"
#include "lib/noise"
#include "lib/shading"
#include "lib/atmosphere"
in vec3 vQ;
in vec3 vW;
uniform vec4 uStormAt;
uniform vec4 uStorm;
uniform vec3 uStormLo;      // the body of the cloud
uniform vec3 uStormHi;      // its lit edge
uniform vec3 uStormVein;    // what runs in it, exposure-normalised
layout(location = 0) out vec4 outColor;
void main() {
    float h = vQ.y, dir = 1.0 - 2.0 * vQ.z;
    // the seam of the turn is hidden by mixing two samples half a turn apart
    float a = vQ.x, t = uTime * (0.10 + 0.05 * vQ.z);
    float seam = smoothstep(0.0, 0.12, a) * smoothstep(1.0, 0.88, a);
    vec2 q = vec2(a * 5.0 + dir * h * 2.2 - t * 5.0, h * 5.2 - uTime * 0.55);
    vec2 q2 = vec2(fract(a + 0.5) * 5.0 + dir * h * 2.2 - t * 5.0 + 17.0, h * 5.2 - uTime * 0.55);
    float n = mix(noise2(q2) + 0.5 * noise2(q2 * 2.7), noise2(q) + 0.5 * noise2(q * 2.7), seam);
    float d = smoothstep(-0.34 + uStorm.y * 1.3, 0.62 + uStorm.y * 0.6, n + 0.16);
    vec3 V = normalize(uCameraPos - vW);
    vec3 N = normalize(vec3(vW.x - uStormAt.x, 0.0, vW.z - uStormAt.z));
    float rim = abs(dot(N, V));
    d *= smoothstep(0.02, 0.55, rim) * smoothstep(1.0, 0.55, h) * smoothstep(0.0, 0.05, h);
    float vein = pow(1.0 - abs(noise2(vec2(q.x * 0.8, q.y * 0.35 + 3.0))), 14.0) * (0.35 + 0.65 * step(0.55, fract(sin(floor(uTime * 5.0) + uStorm.w) * 43.7)));
    float lit = clamp(0.5 + 0.5 * dot(N, uSunDir), 0.0, 1.0) * 0.6 + 0.4 * smoothstep(0.1, 0.8, n);
    vec3 col = mix(uStormLo, uStormHi, lit) * INV_PI * (uSunColor * 0.5 + skyIrradiance(vec3(0.0, 1.0, 0.0)) * 0.6);
    float dist = distance(vW, uCameraPos);
    float ext = clamp(1.0 - exp(-dist * 0.0011), 0.0, 0.55);
    col = mix(col, aerialInscatterSky(-V, uSunDir, uSunColor * 0.5, ext) , ext) + uStormVein * vein * smoothstep(0.9, 0.2, h);
    // close to, the eye must see through it: the fight is in there
    float near = smoothstep(34.0, 90.0, dist);
    outColor = vec4(col, d * uStorm.x * 0.86 * near);
}
`;

/** The sheet of the next land in a portal. */
export const veilVertex = /* glsl */`
#include "lib/common"
in vec3 position;           // xy on the unit disc
uniform vec4 uVeilAt;       // xyz centre, yaw
uniform float uVeilG;
uniform vec2 uVeilR;        // half width and height, m
out vec2 vU;
out vec3 vW;
void main() {
    float c = cos(uVeilAt.w), s = sin(uVeilAt.w);
    vec3 p = uVeilAt.xyz + vec3(position.x * c * uVeilR.x, position.y * uVeilR.y * uVeilG, position.x * s * uVeilR.x);
    vU = position.xy; vW = p;
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const veilFragment = /* glsl */`
#include "lib/common"
#include "lib/noise"
in vec2 vU;
in vec3 vW;
uniform vec3 uVeilLo;
uniform vec3 uVeilHi;
uniform float uVeilG;
layout(location = 0) out vec4 outColor;
void main() {
    float r = length(vU), a = atan(vU.y, vU.x);
    float n = noise2(vec2(a * 1.4 + r * 3.0 - uTime * 0.5, r * 4.0 - uTime * 0.9)) + 0.5 * noise2(vU * 5.0 + uTime * 0.3);
    float core = 1.0 - smoothstep(0.15, 1.0, r + n * 0.12);
    float rib = pow(clamp(0.5 + 0.5 * n, 0.0, 1.0), 3.0);
    vec3 col = mix(uVeilLo, uVeilHi, clamp(core * 0.5 + rib * 0.6, 0.0, 1.0));
    outColor = vec4(col, clamp(0.72 + 0.25 * core + rib * 0.2, 0.0, 0.96) * smoothstep(0.0, 0.5, uVeilG) * (1.0 - smoothstep(0.90, 1.0, r)));
}
`;
