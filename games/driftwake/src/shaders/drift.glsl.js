/**
 * DRIFT-LIGHT SHADERS [LANE WORLD]: the moving half of the open world.
 *
 *   PARTICLES  snow off a crest, falling sand, smoke, embers, motes. One draw;
 *              every grain is computed from its emitter, nothing is simulated.
 *   PATHS      glide lines on the ground, wind gates, leap rings. One draw.
 *   LIFE       birds, sand rays, ember moths. One instanced draw.
 *
 * Signals are authored in display units (`gain / S.exposure`), like the gates
 * in worldact.glsl.js; matter (snow, sand, smoke) is lit by the realm's sky.
 */

/** Emitters alive at once, and grains in each. */
export const EM_MAX = 28;
export const EM_PER = 44;

export const particleVertex = /* glsl */`
#include "lib/common"
#include "lib/atmosphere"
in vec2 position;
uniform vec4 uEmA[${EM_MAX}];   // x, y, z, spread radius
uniform vec4 uEmB[${EM_MAX}];   // velocity, life s
uniform vec4 uEmC[${EM_MAX}];   // colour, 1 = light 0 = matter
uniform vec4 uEmD[${EM_MAX}];   // grain radius, spread height, sway, strength
uniform float uEmS[${EM_MAX}];  // seed: a source keeps its grains in any slot
uniform float uFxGain;
out vec2 vQ;
out vec4 vC;
flat out float vLight;

vec3 h3(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1130, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.xxy + p.yxx) * p.zyx);
}

void main() {
    int e = gl_InstanceID / ${EM_PER};
    float k = float(gl_InstanceID - e * ${EM_PER});
    vec4 A = uEmA[e], B = uEmB[e], C = uEmC[e], D = uEmD[e];
    vQ = position;
    vLight = C.w;
    if (D.w < 0.004) { vC = vec4(0.0); gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    vec3 q = h3(vec3(k + 1.0, uEmS[e] * 7.0 + 3.0, 5.0));
    float life = B.w * (0.72 + 0.56 * q.y);
    float c = uTime / life + q.x;
    float age = fract(c);
    vec3 r = h3(vec3(k + 1.0, floor(c) + 2.0, uEmS[e] * 3.0 + 9.0));
    float a = r.x * TAU, rr = sqrt(r.y) * A.w;
    vec3 p = A.xyz + vec3(cos(a) * rr, (r.z - 0.5) * D.y, sin(a) * rr);
    p += B.xyz * (age * life) * (0.75 + 0.5 * q.z);
    float t = age * life;
    p += vec3(sin(t * 1.7 + q.x * 40.0), 0.6 * sin(t * 1.3 + q.y * 40.0), cos(t * 1.5 + q.z * 40.0)) * D.z * (0.3 + age);

    float dist = distance(p, uCameraPos);
    float size = D.x * mix(0.55 + 1.7 * age, 1.0 - 0.55 * age, C.w) * (0.6 + 0.8 * q.z);
    // never thinner than a pixel: it dims instead
    float least = dist * 0.0016;
    float dim = min(1.0, size / least);
    size = max(size, least);
    float fade = smoothstep(0.0, 0.16, age) * (1.0 - smoothstep(0.55, 1.0, age));
    float T = pow(aerialTransmittance(uCameraPos, p, uFog.x * 0.6, uFog.y, uFog.z + 20.0), uFog.w);
    float alpha = D.w * fade * dim * dim * smoothstep(0.8, 3.0, dist) * mix(0.35, 1.0, T);
    vec3 V = normalize(uCameraPos - p);
    if (C.w > 0.5) {
        float tw = 0.65 + 0.35 * sin(uTime * (3.0 + 5.0 * q.y) + q.x * 50.0);
        vC = vec4(C.rgb * alpha * tw * uFxGain, 0.0);
    } else {
        float fwd = pow(clamp(dot(-V, uSunDir), 0.0, 1.0), 6.0);
        vec3 lit = skyIrradiance(vec3(0.0, 1.0, 0.0)) + uSunColor * (0.22 + 0.75 * fwd);
        vec3 col = C.rgb * lit * INV_PI;
        col = mix(aerialNearSky(-V), col, T);
        vC = vec4(col * alpha, alpha);
    }
    vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), V));
    vec3 up = cross(V, right);
    float s = sin(q.x * TAU + age * 0.8), co = cos(q.x * TAU + age * 0.8);
    vec2 o = C.w > 0.5 ? position : vec2(position.x * co - position.y * s, position.x * s + position.y * co);
    p += (right * o.x + up * o.y) * size;
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const particleFragment = /* glsl */`
in vec2 vQ;
in vec4 vC;
flat in float vLight;
layout(location = 0) out vec4 outColor;
void main() {
    float d = dot(vQ, vQ);
    if (d > 1.0) discard;
    float soft = (1.0 - d) * (1.0 - d);
    float k = vLight > 0.5 ? soft * 0.30 + exp(-d * 14.0) : soft * 0.8;
    outColor = vC * k;
}
`;

/** Lines, gates and rings each own one of these state rows. */
export const PATH_MAX = 24;

export const pathVertex = /* glsl */`
#include "lib/common"
in vec3 position;
in vec4 aU;     // along m, across -1..1, kind (0 line, 1 gate, 2 ring), row
uniform vec4 uPath[${PATH_MAX}];    // strength, flash, head (m along), length m
out vec4 vU;
out vec4 vS;
out vec3 vW;
void main() {
    vec3 p = position;
    float d = distance(p, uCameraPos);
    // the far ground mesh is coarser than the line: lift it clear
    if (aU.z < 0.5) { p.y += min(d * 0.0045, 1.4); }
    vU = aU;
    vS = uPath[int(aU.w + 0.5)];
    vW = p;
    gl_Position = vS.x < 0.002 ? vec4(0.0, 0.0, 2.0, 1.0) : uViewProj * vec4(p, 1.0);
}
`;

export const pathFragment = /* glsl */`
#include "lib/common"
#include "lib/noise"
#include "lib/atmosphere"
in vec4 vU;
in vec4 vS;
in vec3 vW;
uniform vec3 uPathCol;
uniform vec3 uPathHot;
uniform float uPathGain;
layout(location = 0) out vec4 outColor;
void main() {
    float I = 0.0, hot = 0.0;
    float d = distance(vW, uCameraPos);
    if (vU.z < 0.5) {
        // two strands of light that cross and part, running the way they lead
        float s = vU.x, v = vU.y;
        float w = max(0.10, fwidth(v) * 0.9);
        float a = sin(s * 0.42 - uTime * 1.6) * 0.46;
        float st = exp(-pow((v - a) / w, 2.0)) + exp(-pow((v + a) / w, 2.0));
        float run = 0.32 + 1.1 * pow(0.5 + 0.5 * sin(s * 0.36 - uTime * 6.0), 5.0);
        float n = 0.7 + 0.5 * noise2(vec2(s * 0.5 - uTime * 2.0, v * 2.0));
        float veil = (1.0 - v * v) * (1.0 - v * v) * 0.10;
        float ends = smoothstep(0.0, 9.0, s) * (1.0 - smoothstep(vS.w - 9.0, vS.w, s));
        float head = exp(-pow((s - vS.z - 5.0) / 7.0, 2.0)) * vS.y;
        I = (st * run * n * (1.0 + 2.2 * head) + veil) * ends;
        hot = clamp(head + st * run * 0.35, 0.0, 1.0);
        I *= mix(1.0, 0.45, smoothstep(60.0, 260.0, d));
    } else if (vU.z < 1.5) {
        // wind drawn into an arch: streaks wheel round it, the middle stays open
        float r = length(vU.xy), th = atan(vU.y, vU.x);
        float ring = smoothstep(0.52, 0.86, r) * (1.0 - smoothstep(0.88, 1.0, r));
        float k = th * 3.0 + uTime * 2.6 + r * 7.0;
        float streak = pow(0.5 + 0.5 * noise2(vec2(k, r * 9.0 - uTime * 0.7)), 2.0);
        float arms = pow(0.5 + 0.5 * sin(k * 1.0), 3.0);
        I = ring * (0.18 + 1.0 * streak * arms) + smoothstep(0.9, 0.2, r) * 0.02;
        I *= 1.0 + 3.0 * vS.y;
        hot = clamp(arms * 0.5 + vS.y, 0.0, 1.0);
    } else {
        float v = abs(vU.y);
        float run = 0.6 + 0.4 * sin(vU.x * 6.0 - uTime * 4.0);
        I = pow(1.0 - v, 1.5) * run * (1.0 + 2.5 * vS.y);
        hot = 0.4 + vS.y;
    }
    I *= vS.x * smoothstep(0.5, 2.5, d);
    float T = pow(aerialTransmittance(uCameraPos, vW, uFog.x * 0.6, uFog.y, uFog.z + 20.0), uFog.w);
    I *= mix(0.25, 1.0, T);
    if (I < 0.002) discard;
    outColor = vec4(mix(uPathCol, uPathHot, clamp(hot, 0.0, 1.0)) * (I * uPathGain), min(0.34, I * 0.30));   // it dims what lies under it, or bright sand swallows it
}
`;

export const LIFE_MAX = 42;

export const lifeVertex = /* glsl */`
#include "lib/common"
#include "lib/atmosphere"
in vec3 position;   // span -1..1, chord 0..1, part (0 wing, 1 body, 2 tail)
in vec4 aA;         // x, y, z, yaw
in vec4 aB;         // flap phase, flap amount 0..1, bank, scale
uniform vec3 uKind; // 0 bird, 1 ray, 2 moth; span m; glow gain
uniform vec3 uCoat[2];
out vec3 vN;
out vec3 vW;
out vec3 vK;        // span, chord, part
void main() {
    float sc = aB.w;
    vK = position;
    if (sc < 0.01) { vN = vec3(0.0, 1.0, 0.0); vW = vec3(0.0); gl_Position = vec4(0.0, 0.0, 2.0, 1.0); return; }
    float u = position.x, c = position.y, au = abs(u), part = position.z;
    vec3 p;
    float slope = 0.0;
    if (part < 0.5) {
        float chord, sweep, lift;
        if (uKind.x < 0.5) {            // a bird: long hand, swept back
            chord = 0.34 * (1.0 - 0.80 * au * au);
            sweep = 0.55 * au * au - 0.16;
            float beat = sin(aB.x - au * 1.1);
            lift = (beat * (0.30 * au + 0.45 * au * au) + 0.10 * au) * mix(0.16, 1.0, aB.y);
            // on the ground the wings are folded away
            u *= mix(0.16, 1.0, smoothstep(0.0, 0.25, aB.y));
            slope = beat * 0.6 * aB.y;
        } else if (uKind.x < 1.5) {     // a ray: one broad wing, a wave through it
            chord = 1.05 * pow(1.0 - au, 0.75) + 0.02;
            sweep = -0.45 + 0.42 * au;
            float beat = sin(aB.x - au * 2.2 - c * 1.5);
            lift = beat * 0.34 * au * au * (0.35 + 0.65 * aB.y) + 0.05 * (1.0 - au);
            slope = beat * 0.5 * au;
        } else {                        // a moth: broad, quick, nearly shut at the top
            chord = 0.75 * sqrt(max(0.0, 1.0 - pow(au * 1.9 - 0.95, 2.0) * 0.95)) + 0.02;
            sweep = -0.35 + 0.12 * au;
            float ang = 0.30 + 0.95 * sin(aB.x);
            lift = au * sin(ang);
            u *= cos(ang);
            slope = sin(ang);
        }
        p = vec3(u, lift, sweep + c * chord);
    } else if (part < 1.5) {            // the body, a slim keel
        float w = uKind.x < 0.5 ? 0.085 : (uKind.x < 1.5 ? 0.13 : 0.06);
        float L = uKind.x < 0.5 ? 0.62 : (uKind.x < 1.5 ? 0.95 : 0.5);
        float s = sin(clamp(c, 0.02, 0.98) * PI);
        p = vec3(u * w * s, (0.5 - au) * w * 1.8 * s, (c - 0.42) * L);
    } else {                            // the tail
        float L = uKind.x < 0.5 ? 0.24 : (uKind.x < 1.5 ? 1.3 : 0.02);
        float w = uKind.x < 0.5 ? 0.05 + 0.10 * c : 0.03 * (1.0 - c);
        float back = uKind.x < 0.5 ? 0.24 : 0.50;
        p = vec3(u * w + (uKind.x > 0.5 ? sin(aB.x * 0.8 - c * 3.0) * 0.09 * c : 0.0), 0.01, back + c * L);
    }
    vec3 n = normalize(vec3(-sign(position.x) * slope, 1.0, 0.0));
    float cb = cos(aB.z), sb = sin(aB.z);
    p.xy = vec2(p.x * cb - p.y * sb, p.x * sb + p.y * cb);
    n.xy = vec2(n.x * cb - n.y * sb, n.x * sb + n.y * cb);
    float cy = cos(aA.w), sy = sin(aA.w);
    p = vec3(p.x * cy - p.z * sy, p.y, p.x * sy + p.z * cy) * (uKind.y * 0.5 * sc) + aA.xyz;
    vN = vec3(n.x * cy - n.z * sy, n.y, n.x * sy + n.z * cy);
    vW = p;
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const lifeFragment = /* glsl */`
#include "lib/common"
#include "lib/atmosphere"
in vec3 vN;
in vec3 vW;
in vec3 vK;
uniform vec3 uKind;
uniform vec3 uCoat[2];
uniform vec3 uLifeGlow;
layout(location = 0) out vec4 outColor;
void main() {
    vec3 V = normalize(uCameraPos - vW);
    vec3 N = normalize(vN);
    if (dot(N, V) < 0.0) N = -N;
    float au = abs(vK.x);
    // dark tips on a bird, a pale rim on a ray, eyes on a moth
    float mark = uKind.x < 0.5 ? smoothstep(0.62, 0.80, au) * step(vK.z, 0.5)
        : (uKind.x < 1.5 ? smoothstep(0.72, 1.0, max(au, 1.0 - vK.y * 1.1)) : smoothstep(0.55, 0.9, au));
    vec3 al = mix(uCoat[0], uCoat[1], mark);
    float nl = dot(N, uSunDir);
    vec3 col = al * INV_PI * (uSunColor * (clamp(nl, 0.0, 1.0) + 0.45 * clamp(-nl, 0.0, 1.0)) + skyIrradiance(N) * 1.1);
    if (uKind.z > 0.0) {
        float eye = exp(-pow(length(vec2(au - 0.52, (vK.y - 0.45) * 0.8)) * 5.5, 2.0));
        float vein = pow(0.5 + 0.5 * sin(vK.x * 34.0 + vK.y * 9.0), 8.0);
        col += uLifeGlow * uKind.z * (eye * 1.2 + mark * 0.55 + vein * 0.18 + step(0.5, vK.z) * 0.3);
    }
    outColor = vec4(aerial(col, vW), 1.0);
}
`;
