/**
 * WAKE-LIGHT SPIRITS [M8 SCENES]: the rider's own mesh drawn as standing light,
 * a cloak hung from its shoulders, and the glow a spirit leaves on the snow.
 *
 * Output is premultiplied. The body is a dim, saturated veil with bright edges,
 * not an additive glow: additive light vanishes against sunlit snow.
 * `uGain` is display units / exposure, as in worldact.glsl.js.
 */

/** Copies of one figure in a single draw (the riders in the opening). */
export const CROWD_MAX = 4;
/** Trail samples kept per spirit, and spirits with a trail. */
export const TRAIL_N = 56;
export const TRAIL_SLOTS = 4;

const SHARED = /* glsl */`
uniform vec4 uFoot;        // ground x, y, z under the figure, figure height m
uniform vec3 uTint;
uniform vec4 uLife;        // formed 0..1, torn 0..1, clock s, overall alpha
uniform vec3 uWind;        // m/s the cloth feels, world
uniform float uGain;
uniform float uDeep;       // how dark the veil is: a pale figure needs it to stand off snow
uniform vec4 uCrowd[${CROWD_MAX}];   // offset x, y, z, alpha
`;

const FRAG_COMMON = /* glsl */`
// Fades into the air with distance the way everything else does.
vec4 spiritOut(vec3 body, float alpha, vec3 glow, vec3 world) {
    vec3 v = normalize(world - uCameraPos);
    float t = pow(aerialTransmittance(uCameraPos, world, uFog.x, uFog.y, uFog.z), uFog.w);
    vec3 far = aerialInscatterSky(v, uSunDir, uSunColor, 1.0 - t);
    return vec4((body * uGain * t + far * (1.0 - t)) * alpha + glow * uGain * mix(0.25, 1.0, t), alpha);
}
`;

export const bodyVertex = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
#include "lib/meshSkin"
in vec3 position;
in vec3 normal;
in vec2 uv;
in vec4 skinIndex;
in vec4 skinWeight;
${SHARED}
out vec3 vWorld;
out vec3 vNormal;
out vec3 vRest;
out vec2 vUV;
out vec3 vS;               // height 0..1, torn away 0..1, copy alpha

void main() {
    vec4 cr = uCrowd[gl_InstanceID];
    vec3 w = meshSkinPoint(position, skinIndex, skinWeight);
    vec3 n = meshSkinNormal(normal, skinIndex, skinWeight);
    float h = clamp((w.y - uFoot.y) / uFoot.w, 0.0, 1.2);
    // The side the wind leaves from is pulled out into it.
    vec3 wd = uWind / max(0.001, length(uWind));
    float lee = pow(clamp(dot(n, wd) * 0.5 + 0.5, 0.0, 1.0), 2.5);
    vec3 q = w * 3.1 - uWind * uLife.z * 0.55 + float(gl_InstanceID) * 7.3;
    float ns = noise3(q);
    float pull = lee * smoothstep(0.42, 0.9, ns) * uLife.y * min(1.0, length(uWind) * 0.22);
    w += wd * pull * 0.34 + vec3(0.0, pull * 0.05, 0.0);
    // Not yet formed: the light hangs loose and settles inward.
    float loose = 1.0 - smoothstep(0.0, 0.35, uLife.x * 1.4 - h);
    w += (n * 0.10 + wd * 0.35 * ns) * loose;
    vRest = position;
    vUV = uv;
    vS = vec3(h, pull, cr.w);
    w += cr.xyz;
    vWorld = w;
    vNormal = n;
    gl_Position = uViewProj * vec4(w, 1.0);
}
`;

/** Lays the nearest surface down first so the figure never shows its insides. */
export const bodyDepthFragment = /* glsl */`
#include "lib/atmosphere"
${SHARED}
in vec3 vS;
layout(location = 0) out vec4 outColor;
void main() {
    if (uLife.x * 1.4 - vS.x < 0.12 || vS.z < 0.02 || uLife.w < 0.02) discard;
    outColor = vec4(0.0);
}
`;

export const bodyFragment = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
${SHARED}
uniform sampler2D baseColorMap;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vRest;
in vec2 vUV;
in vec3 vS;
layout(location = 0) out vec4 outColor;
${FRAG_COMMON}
void main() {
    vec3 V = normalize(uCameraPos - vWorld);
    vec3 N = normalize(vNormal);
    float nv = abs(dot(N, V));
    float edge = pow(1.0 - nv, 2.4);
    float cloth = pow(luminance(texture(baseColorMap, vUV).rgb), 0.45);
    float day = clamp(dot(N, uSunDir) * 0.5 + 0.5, 0.0, 1.0);
    // Threads of light climbing through the weave.
    float th = noise3(vec3(vWorld.x * 7.0, vWorld.y * 2.1 - uLife.z * 0.55, vWorld.z * 7.0));
    float thread = smoothstep(0.60, 0.86, th);
    float grain = noise3(vWorld * 11.0 - uWind * uLife.z * 0.6);
    float form = smoothstep(0.0, 0.22, uLife.x * 1.4 - vS.x - grain * 0.16);
    float gone = smoothstep(0.10, 0.75, vS.y + (grain - 0.5) * 0.5 * uLife.y);
    float a = form * (1.0 - gone) * vS.z * uLife.w;
    float seam = form * (1.0 - form) * 4.0;
    vec3 body = uDeep * uTint * uTint * (0.10 + 0.42 * cloth * (0.35 + 0.65 * day));
    vec3 hot = mix(uTint, vec3(1.0), 0.45);
    vec3 glow = hot * (edge * 0.75 + thread * 0.16 + gone * 0.25) + uTint * seam * 1.1;
    float foot = exp(-vS.x * 9.0);
    glow += uTint * foot * 0.35;
    outColor = spiritOut(body, a * (0.70 + 0.22 * edge), glow * a, vWorld);
}
`;

export const cloakVertex = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
in vec2 position;          // across -1..1, down 0..1
${SHARED}
uniform vec3 uNeck;
uniform vec3 uBack;        // unit, level
uniform vec4 uCut;         // length m, wrap rad, flare m, split
uniform vec4 uCut2;        // shift rad, hem tatter, shoulder m, seed
out vec3 vWorld;
out vec4 vS;               // across, down, copy alpha, height

void main() {
    vec4 cr = uCrowd[gl_InstanceID];
    float u = position.x, v = position.y;
    vec3 side = vec3(-uBack.z, 0.0, uBack.x);
    float an = u * uCut.y * 0.5 + uCut2.x;
    vec3 dir = uBack * cos(an) + side * sin(an);
    float t = uLife.z;
    // Shoulders first, then the fall of the cloth.
    float r = mix(0.10, uCut2.z, smoothstep(0.0, 0.14, v)) + uCut.z * smoothstep(0.1, 1.0, v);
    r *= mix(1.0, 0.62, pow(abs(cos(an)), 2.0) * (1.0 - v));
    float fold = sin(an * 11.0 + uCut2.w + noise2(vec2(u * 3.0, v * 2.0 - t * 0.7)) * 3.0);
    r += fold * 0.035 * smoothstep(0.1, 0.8, v);
    float gust = noise2(vec2(t * 0.55 + uCut2.w, v * 1.3)) * 0.5 + 0.5;
    vec3 fall = normalize(vec3(0.0, -1.0, 0.0) + uWind * (0.045 + 0.05 * gust) * (0.25 + v));
    float len = uCut.x * v;
    vec3 P = uNeck + dir * r + fall * len;
    P.y -= 0.10 * smoothstep(0.0, 0.14, v) * (1.0 - v);
    float wv = noise2(vec2(u * 2.2 + uCut2.w, v * 2.6 - t * 1.9));
    P += dir * wv * 0.20 * v * v * min(1.6, 0.3 + length(uWind) * 0.16);
    P.y = max(P.y, uFoot.y + 0.04 + 0.05 * v);
    vS = vec4(u, v, cr.w, clamp((P.y - uFoot.y) / uFoot.w, 0.0, 1.2));
    P += cr.xyz;
    vWorld = P;
    gl_Position = uViewProj * vec4(P, 1.0);
}
`;

export const cloakFragment = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
${SHARED}
uniform vec4 uCut;
uniform vec4 uCut2;
in vec3 vWorld;
in vec4 vS;
layout(location = 0) out vec4 outColor;
${FRAG_COMMON}
void main() {
    vec3 N = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    vec3 V = normalize(uCameraPos - vWorld);
    float nv = abs(dot(N, V));
    float day = abs(dot(N, uSunDir));
    float hem = noise2(vec2(vS.x * 5.0 + uCut2.w, 3.0)) * 0.5 + noise2(vec2(vS.x * 17.0, vS.y * 3.0 + uCut2.w)) * 0.25;
    float cut = 1.0 - smoothstep(0.0, 0.10, vS.y - (1.0 - uCut2.y * (0.55 + hem)));
    // A split cloak falls as two tails.
    cut *= mix(1.0, smoothstep(0.0, 0.05, abs(vS.x) - (vS.y - 0.42) * 0.35), step(0.5, uCut.w) * step(0.42, vS.y));
    float weave = noise2(vec2(vS.x * 26.0, vS.y * 5.0 - uLife.z * 0.5));
    float worn = smoothstep(0.35, 0.75, noise2(vec2(vS.x * 4.0, vS.y * 3.0 - uLife.z * 0.18) + uCut2.w) * 0.5 + 0.5);
    float form = smoothstep(0.0, 0.25, uLife.x * 1.4 - vS.w - 0.1);
    float a = cut * form * vS.z * uLife.w * mix(1.0, 0.35 + 0.65 * worn, uLife.y * vS.y);
    if (a < 0.01) discard;
    float edge = pow(1.0 - nv, 2.0);
    float rim = smoothstep(0.86, 1.0, abs(vS.x)) * 0.5;
    vec3 body = uDeep * uTint * uTint * (0.09 + 0.22 * day);
    vec3 glow = mix(uTint, vec3(1.0), 0.3) * (edge * 0.34 + rim + smoothstep(0.35, 0.8, weave) * 0.12 * (0.4 + vS.y));
    glow += uTint * (1.0 - smoothstep(0.0, 0.16, (1.0 - uCut2.y * (0.55 + hem)) - vS.y)) * 0.35;
    outColor = spiritOut(body, a * 0.74, glow * a, vWorld);
}
`;

/** Two low walls of light standing either side of the line a spirit has ridden. */
export const trailVertex = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
in vec3 position;          // sample, across -1..1, slot
uniform sampler2D uTrail;  // row 2s: x y z age01   row 2s+1: right x, right z, strength, along m
uniform vec3 uTrailTint[${TRAIL_SLOTS}];
out vec4 vS;               // across, age, strength, along
out vec3 vC;
out vec3 vWorld;
void main() {
    int i = int(position.x), s = int(position.z);
    vec4 a = texelFetch(uTrail, ivec2(i, s * 2), 0);
    vec4 b = texelFetch(uTrail, ivec2(i, s * 2 + 1), 0);
    float w = position.y, age = clamp(a.w, 0.0, 1.0);
    vec3 right = vec3(b.x, 0.0, b.y);
    float half_ = 0.22 + 0.85 * age;
    float up = pow(abs(w), 1.6) * (0.75 * smoothstep(0.0, 0.10, age) * (1.0 - age) + 0.05);
    up *= 0.75 + 0.5 * noise2(vec2(b.w * 0.9, w * 2.0));
    vec3 P = a.xyz + right * w * half_ + vec3(0.0, 0.06 + up * b.z, 0.0);
    P += right * sign(w) * up * 0.35;
    vS = vec4(w, age, b.z, b.w);
    vC = uTrailTint[s];
    vWorld = P;
    gl_Position = b.z > 0.001 ? uViewProj * vec4(P, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

export const trailFragment = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
uniform float uGain;
in vec4 vS;
in vec3 vC;
in vec3 vWorld;
layout(location = 0) out vec4 outColor;
void main() {
    float w = abs(vS.x);
    float streak = noise2(vec2(vS.w * 0.55, vS.x * 7.0)) * 0.5 + 0.5;
    float fine = noise2(vec2(vS.w * 2.6, vS.x * 15.0)) * 0.5 + 0.5;
    float tip = 1.0 - smoothstep(0.72, 1.0, w + 0.25 * (1.0 - fine));
    float core = exp(-w * w * 26.0) * (1.0 - vS.y);
    float wall = smoothstep(0.25, 0.8, w) * tip * smoothstep(0.25, 0.8, streak);
    float a = (core * 0.9 + wall * 0.7) * pow(1.0 - vS.y, 1.5) * vS.z;
    float t = aerialTransmittance(uCameraPos, vWorld, uFog.x, uFog.y, uFog.z);
    vec3 c = mix(vC, vec3(1.0), 0.35 * core) * (0.55 * wall + 0.95 * core);
    outColor = vec4(c * uGain * pow(1.0 - vS.y, 1.5) * vS.z * t, a * 0.45 * t);
}
`;
