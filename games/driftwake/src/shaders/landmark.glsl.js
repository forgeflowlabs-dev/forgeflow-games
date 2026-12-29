/**
 * LANDMARK SHADERS [LANE WORLD]: the sculpted monuments and wonders.
 *
 * Geometry is baked in world space (world/wondersSculpt.js), so the vertex
 * stage only sways the floating pieces. The fragment stage weathers four
 * materials per realm, lays the realm's own ground on every ledge and against
 * every foot, and holds the haze back: a monument keeps a dark share of itself
 * at any range, so it reads as a shape on the horizon and not as a ghost.
 */
import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "./prepass.glsl.js";

const POINT = /* glsl */`
in vec4 position;   // xyz world, w metres over the local ground
in vec4 aN;         // normal, bob
in vec4 aM;         // cavity, glow, (material + 4 x lift row) / 255, seed
uniform float uLmLift[12];   // small props rise out of the ground on these; row 0 stays 0

vec3 lmPoint(float t) {
    vec3 p = position.xyz;
    p.y += uLmLift[int(aM.z * 255.0 + 0.5) >> 2];
    if (aN.w > 0.004) {
        float ph = aM.w * 41.0;
        p += vec3(sin(t * 0.23 + ph) * 0.8, sin(t * 0.41 + ph * 1.7) * 2.2, cos(t * 0.19 + ph) * 0.8) * aN.w;
    }
    return p;
}
`;

export const landmarkVertex = /* glsl */`
#include "lib/common"
` + POINT + /* glsl */`
out vec4 vP;
out vec3 vN;
out vec4 vM;

void main() {
    vec3 p = lmPoint(uTime);
    vP = vec4(p, position.w + p.y - position.y);
    vN = aN.xyz;
    vM = vec4(aM.xy, float(int(aM.z * 255.0 + 0.5) & 3), aM.w);
    gl_Position = uViewProj * vec4(p, 1.0);
}
`;

export const landmarkDepthVertex = /* glsl */`
uniform mat4 lightViewProjection;
uniform float uTime;
` + POINT + /* glsl */`
void main() { gl_Position = lightViewProjection * vec4(lmPoint(uTime), 1.0); }
`;

export const landmarkPrepassVertex = /* glsl */`
uniform mat4 viewProjection;
uniform float uTime;
` + POINT + PREPASS_VS_VARYINGS + PREPASS_EMIT + /* glsl */`
void main() { prepassEmit(viewProjection * vec4(lmPoint(uTime), 1.0), 0.0); }
`;

/** The same thinning for the prepass, or the stone would still shade what is behind it. */
export const landmarkPrepassFragment = /* glsl */`
in float vViewZ;
in float vMask;
layout(location = 0) out vec4 outColor;
void main() {
    if (vViewZ < 2.5) discard;
    outColor = vec4(vViewZ, vMask, 0.0, 1.0);
}
`;

/** The shading, shared with the small moving props (world/wondersRide.js). */
export const LM_SHADE = /* glsl */`
#include "lib/common"
#include "lib/noise"
#include "lib/shading"
#include "lib/spellLights"
#include "lib/atmosphere"
#include "lib/shadowLookup"

uniform vec3 uLmLo[6];     // 4 theirs and 5 yours are banner cloth
uniform vec3 uLmHi[6];
uniform vec4 uLmPar[6];     // roughness, metal, wrap, bump
uniform vec3 uLmCap;        // the realm's ground, lying on it
uniform vec4 uLmCapP;       // ledge threshold, amount, foot height m, ice amount
uniform vec3 uLmGlowA;      // low heat
uniform vec3 uLmGlowB;      // high heat
uniform vec4 uLmGlowP;      // gain (exposure-normalised), pulse speed, travel 1/m, breathe
uniform vec4 uLmHaze;
uniform float uLmHazeSun;       // density share, extra start m, ceiling at foot, ceiling high up

vec3 lmShade(vec4 P, vec3 Nin, vec4 M, float facet) {
    vec3 world = P.xyz;
    vec3 V = normalize(uCameraPos - world);
    vec3 L = uSunDir;
    float dist = distance(world, uCameraPos);
    int mi = int(clamp(M.z + 0.5, 0.0, 5.0));
    vec4 par = uLmPar[mi];

    vec3 Nf = normalize(cross(dFdx(world), dFdy(world)));
    if (dot(Nf, V) < 0.0) { Nf = -Nf; }
    vec3 Ns = normalize(Nin);
    if (dot(Ns, Nf) < 0.0) { Ns = Nf; }
    vec3 geoN = normalize(mix(Ns, Nf, facet));

    // ---- the grain, on the plane the face lies in
    vec3 an = abs(geoN);
    vec2 uv = an.y > max(an.x, an.z) ? world.xz : (an.x > an.z ? world.zy : world.xy);
    vec3 T = an.y > max(an.x, an.z) ? vec3(1.0, 0.0, 0.0) : (an.x > an.z ? vec3(0.0, 0.0, 1.0) : vec3(1.0, 0.0, 0.0));
    vec3 Bt = an.y > max(an.x, an.z) ? vec3(0.0, 0.0, 1.0) : vec3(0.0, 1.0, 0.0);
    vec3 g1 = noised(uv * 0.42 + M.w * 31.0);
    vec3 g2 = noised(uv * vec2(1.9, 2.6) + M.w * 17.0);
    float near = 1.0 - smoothstep(25.0, 110.0, dist);
    vec3 g3 = near > 0.01 ? noised(uv * 7.3 + 3.0) * near : vec3(0.0);
    float bed = noise2(vec2(world.y * 0.62 + g1.x * 0.7, M.w * 12.0 + g1.x * 0.4));
    float split = abs(noise2(uv * vec2(0.31, 0.16) + M.w * 7.0 + g2.x * 0.10));
    float crack = 1.0 - smoothstep(0.004, 0.030 + fwidth(split), split);

    vec2 bump = g1.yz * 0.30 + g2.yz * 0.20 + g3.yz * 0.10;
    vec3 N = normalize(geoN - (T * bump.x + Bt * bump.y) * par.w);

    // ---- what it is made of
    float cav = M.x;
    float worn = smoothstep(0.62, 0.95, cav);
    float hollow = 1.0 - smoothstep(0.18, 0.58, cav);
    float k = clamp(0.42 + bed * 0.55 + g2.x * 0.30 + worn * 0.42 - hollow * 0.40, 0.0, 1.0);
    vec3 albedo = mix(uLmLo[mi], uLmHi[mi], k);
    float ice = mi == 0 ? uLmCapP.w : 0.0;
    albedo = mix(albedo * (1.0 - crack * 0.24), mix(albedo, vec3(0.80, 0.90, 0.97), crack * 0.55), ice);
    float ao = mix(0.42, 1.0, smoothstep(0.10, 0.56, cav)) * mix(0.62, 1.0, smoothstep(-0.5, 5.0, P.w));

    // ---- the realm's ground on every ledge, and banked against the foot
    float bank = smoothstep(uLmCapP.z, uLmCapP.z * 0.15, P.w + g1.x * uLmCapP.z * 0.9);
    float ledge = smoothstep(uLmCapP.x, uLmCapP.x + 0.22, N.y + g1.x * 0.24 + bed * 0.10);
    float cap = clamp(max(ledge * uLmCapP.y, bank * smoothstep(-0.35, 0.5, N.y + 0.35)), 0.0, 1.0);
    albedo = mix(albedo, uLmCap * (0.92 + 0.16 * g2.x), cap);
    float metal = par.y * (1.0 - cap);
    float rough = clamp(mix(par.x - worn * 0.12 + g2.x * 0.10, 0.80, cap), 0.08, 1.0);
    ice *= 1.0 - cap;
    ao = mix(ao, 1.0, cap * 0.5);

    // ---- light
    float NdotL = dot(N, L);
    float NdotV = clamp(dot(N, V), 1e-4, 1.0);
    float shadow = 1.0;
    if (dot(geoN, L) > -0.4) { shadow = sunShadow(world, geoN, dist, ign(gl_FragCoord.xy) * TAU); }
    vec3 diffC = albedo * (1.0 - metal);
    vec3 f0 = mix(vec3(0.035), albedo, metal);
    vec3 color = diffC * INV_PI * uSunColor * wrapDiffuse(NdotL, mix(par.z, 0.4, cap)) * shadow;
    vec3 irr = skyIrradiance(N) + skyIrradiance(vec3(0.0, 1.0, 0.0)) * uLmCap * 0.45 * clamp(0.5 - 0.5 * N.y, 0.0, 1.0);
    color += diffC * INV_PI * irr * ao;
    if (NdotL > 0.0) {
        vec3 H = normalize(V + L);
        float D = distributionGGX(clamp(dot(N, H), 0.0, 1.0), rough);
        float Vis = visSmithGGXCorrelated(NdotV, NdotL, rough);
        color += uSunColor * D * Vis * fresnelSchlick(clamp(dot(V, H), 0.0, 1.0), f0) * NdotL * shadow * ao;
    }
    vec3 Fr = fresnelSchlickRough(NdotV, f0, rough);
    color += skySpecular(reflect(-V, N), rough) * Fr * ao * mix(0.55, 1.0, max(metal, ice));

    // ---- light inside the ice: blue where it is deep, clear at an edge
    if (ice > 0.01) {
        float thin = pow(1.0 - NdotV, 1.6) * 0.6 + worn * 0.5;
        vec3 body = mix(vec3(0.05, 0.24, 0.42), vec3(0.30, 0.72, 0.90), clamp(thin + g1.x * 0.5, 0.0, 1.0));
        float through = backScatter(N, L, V, 0.36, 2.2, 1.0);
        color += body * INV_PI * (uSunColor * (through * 1.25 + 0.06) * mix(0.4, 1.0, shadow) + irr * 0.55) * ice;
    }
    // a thin sky rim, so a mass never closes into one flat patch
    color += skyIrradiance(-V) * INV_PI * pow(1.0 - NdotV, 4.0) * 0.22 * ao;

    if (spellLightCount > 0.5) {
        color += spellLightingSurface(world, N, V, diffC, f0, rough, 0.35);
    }

    // ---- what still burns in it
    if (M.y > 0.004) {
        float run = 0.5 + 0.5 * sin(dot(world, vec3(0.8, 0.55, 0.6)) * uLmGlowP.z - uTime * uLmGlowP.y);
        run = run * run * run;
        float g = M.y * mix(1.0, 0.30 + 1.5 * run, uLmGlowP.w) * (0.85 + 0.3 * g2.x);
        color = mix(color, color * 0.25, clamp(g * 1.4, 0.0, 1.0));
        color += mix(uLmGlowA, uLmGlowB, clamp(g * 1.15, 0.0, 1.0)) * g * uLmGlowP.x;
    }

    // ---- the haze, held back
    vec3 vd = -V;
    float t = aerialTransmittance(uCameraPos, world, uFog.x * uLmHaze.x, uFog.y, uFog.z + uLmHaze.y);
    float ext = clamp(1.0 - pow(t, uFog.w), 0.0, 1.0);
    ext *= mix(uLmHaze.z, uLmHaze.w, smoothstep(0.0, 22.0, P.w));
    return mix(color, aerialInscatterSky(vd, uSunDir, uSunColor * uLmHazeSun, ext), ext);
}
`;

export const landmarkFragment = LM_SHADE + /* glsl */`
in vec4 vP;
in vec3 vN;
in vec4 vM;
uniform float uLmFacet;
layout(location = 0) out vec4 outColor;
void main() {
    // A stone the eye passes through thins out: it must never hide the rider.
    if (shadowIGN(gl_FragCoord.xy) >= smoothstep(1.6, 3.4, distance(vP.xyz, uCameraPos))) discard;
    outColor = vec4(lmShade(vP, vN, vM, uLmFacet), 1.0);
}
`;
