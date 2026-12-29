/**
 * WAKE-LIGHT [M8 SCENES]: the glow a story figure leaves on the snow as it rides.
 * (Their bodies are solid now: person.glsl.js.) Output is premultiplied.
 * `uGain` is display units / exposure, as in worldact.glsl.js.
 */

/** Copies of one figure in a single draw (the riders in the opening). */
export const CROWD_MAX = 4;
/** Trail samples kept per spirit, and spirits with a trail. */
export const TRAIL_N = 56;
export const TRAIL_SLOTS = 4;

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
