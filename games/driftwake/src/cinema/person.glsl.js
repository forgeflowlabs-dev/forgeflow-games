/**
 * THE PEOPLE OF THE STORY, SOLID [M9 PEOPLE]. Skin, eyes, hair, cloth and metal
 * lit by the same sun, sky, shadows and spell lights as the rider. What is left
 * of the ghost is small: they gather out of light and go back into it, and a
 * thin line of their own colour lies along the edge.
 *
 * color attribute (made by the body builder): r how much a point follows the
 * jaw, g how much it follows the upper lid, b what it is (0 cloth, .33 hair,
 * .66 skin, 1 eye), a hem.
 */

import { PREPASS_VS_VARYINGS, PREPASS_EMIT } from "../shaders/prepass.glsl.js";
import { CROWD_MAX } from "./spirit.glsl.js";

const LIFE = /* glsl */`
uniform vec4 uFoot;        // ground x, y, z under the figure, figure height m
uniform vec4 uLife;        // formed 0..1, how much ghost is left 0..1, clock s, overall alpha
uniform vec3 uWind;        // m/s the cloth feels, world
uniform vec4 uCrowd[${CROWD_MAX}];   // offset x, y, z, alpha
`;

/** One place for a point of the body, so colour, shadow and prepass agree. */
const BODY_POINT = /* glsl */`
#include "lib/meshSkin"
in vec3 position;
in vec4 skinIndex;
in vec4 skinWeight;
in vec4 color;
uniform vec4 uFace;        // jaw open 0..1, lids shut 0..1, unused, unused
${LIFE}
vec3 bodyPoint(out float gone) {
    vec4 cr = uCrowd[gl_InstanceID];
    vec3 p = position;
    p += color.r * uFace.x * vec3(0.0, -0.0105, -0.0035);
    p += color.g * uFace.y * vec3(0.0, -0.0190, 0.0030);
    vec3 w = meshSkinPoint(p, skinIndex, skinWeight);
    float gust = 0.5 + 0.5 * sin(uLife.z * 2.3 + w.x * 3.0 + w.z * 2.0);
    w += vec3(uWind.x, 0.0, uWind.z) * color.a * color.a * (0.006 + 0.010 * gust);
    gone = min(uLife.w, cr.w);
    return w + cr.xyz;
}
`;

/** Is this point there yet? The figure gathers from the feet up. */
const GATHER = /* glsl */`
float gather(vec3 world, float h, float gone, out float seam) {
    float g = noise3(world * 13.0 + vec3(0.0, -uLife.z * 0.5, 0.0)) * 0.5 + 0.5;
    float f = uLife.x * 1.45 - h - g * 0.22;
    seam = (1.0 - smoothstep(0.0, 0.16, f)) * step(uLife.x, 0.995);
    float keep = min(step(0.0, f), step(g * 0.98 + 0.01, gone));
    return keep;
}
`;

export const personVertex = /* glsl */`
#include "lib/atmosphere"
${BODY_POINT}
in vec3 normal;
in vec2 uv;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUV;
out vec4 vInfo;            // kind, height 0..1, alpha, hem
void main() {
    float gone;
    vec3 w = bodyPoint(gone);
    vWorld = w;
    vNormal = meshSkinNormal(normal, skinIndex, skinWeight);
    vUV = uv;
    vInfo = vec4(color.b, clamp((w.y - uFoot.y - uCrowd[gl_InstanceID].y) / uFoot.w, 0.0, 1.2), gone, color.a);
    gl_Position = uViewProj * vec4(w, 1.0);
}
`;

const FAR_AWAY = "gl_Position = uLife.x < 0.6 || gone < 0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : ";

export const personDepthVertex = /* glsl */`
${BODY_POINT}
uniform mat4 lightViewProjection;
void main() {
    float gone;
    vec3 w = bodyPoint(gone);
    ${FAR_AWAY}lightViewProjection * vec4(w, 1.0);
}
`;

export const personPrepassVertex = /* glsl */`
${BODY_POINT}
uniform mat4 viewProjection;
${PREPASS_VS_VARYINGS}
${PREPASS_EMIT}
void main() {
    float gone;
    vec3 w = bodyPoint(gone);
    prepassEmit(viewProjection * vec4(w, 1.0), 0.0);
    if (uLife.x < 0.6 || gone < 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/** The hang of the cloak, shared by its three programs. */
const CLOAK_POINT = /* glsl */`
#include "lib/noise"
in vec2 position;          // across -1..1, down 0..1
${LIFE}
uniform vec3 uNeck;
uniform vec3 uBack;        // unit, level
uniform vec4 uCut;         // length m, wrap rad, flare m, split
uniform vec4 uCut2;        // shift rad, hem tatter, shoulder m, seed
vec3 cloakPoint(float u, float v) {
    vec3 side = vec3(-uBack.z, 0.0, uBack.x);
    float an = u * uCut.y * 0.5 + uCut2.x;
    vec3 dir = uBack * cos(an) + side * sin(an);
    float t = uLife.z;
    // Shoulders first, then the fall of the cloth.
    float r = mix(0.095, uCut2.z, smoothstep(0.0, 0.16, v)) + uCut.z * smoothstep(0.1, 1.0, v);
    r *= mix(1.0, 0.66, pow(abs(cos(an)), 2.0) * (1.0 - v));
    float fold = sin(an * 9.0 + uCut2.w + noise2(vec2(u * 3.0, v * 2.0 - t * 0.5)) * 2.0);
    r += fold * 0.030 * smoothstep(0.1, 0.8, v);
    float gust = noise2(vec2(t * 0.55 + uCut2.w, v * 1.3)) * 0.5 + 0.5;
    vec3 fall = normalize(vec3(0.0, -1.0, 0.0) + uWind * (0.030 + 0.045 * gust) * (0.25 + v));
    vec3 P = uNeck + dir * r + fall * uCut.x * v;
    P.y -= 0.085 * smoothstep(0.0, 0.16, v) * (1.0 - v);
    float wv = noise2(vec2(u * 2.2 + uCut2.w, v * 2.6 - t * 1.6));
    P += dir * wv * 0.15 * v * v * min(1.6, 0.3 + length(uWind) * 0.16);
    P.y = max(P.y, uFoot.y + 0.04 + 0.05 * v);
    return P;
}
`;

export const cloakVertex = /* glsl */`
#include "lib/atmosphere"
${CLOAK_POINT}
out vec3 vWorld;
out vec3 vNormal;
out vec4 vS;               // across, down, alpha, height
void main() {
    vec4 cr = uCrowd[gl_InstanceID];
    float u = position.x, v = position.y;
    vec3 P = cloakPoint(u, v);
    vec3 du = cloakPoint(u + 0.03, v) - cloakPoint(u - 0.03, v);
    vec3 dv = cloakPoint(u, v + 0.03) - cloakPoint(u, v - 0.03);
    vNormal = normalize(cross(du, dv) + vec3(0.0, 1e-5, 0.0));
    vS = vec4(u, v, min(uLife.w, cr.w), clamp((P.y - uFoot.y) / uFoot.w, 0.0, 1.2));
    P += cr.xyz;
    vWorld = P;
    gl_Position = uViewProj * vec4(P, 1.0);
}
`;

export const cloakDepthVertex = /* glsl */`
${CLOAK_POINT}
uniform mat4 lightViewProjection;
void main() {
    float gone = min(uLife.w, uCrowd[gl_InstanceID].w);
    vec3 w = cloakPoint(position.x, position.y) + uCrowd[gl_InstanceID].xyz;
    ${FAR_AWAY}lightViewProjection * vec4(w, 1.0);
}
`;

const BODY_SURFACE = /* glsl */`
    vec4 nr = texture(normalMap, vUV);
    vec3 albedo = texture(baseColorMap, vUV).rgb;
    float metallic = step(nr.b, 0.15);
    float roughness = mix(clamp((nr.b - 0.24) / 0.76, 0.10, 1.0), 0.46, metallic);
    albedo *= mix(1.0, 0.62, metallic);
    float kind = vInfo.x;
    float eye = smoothstep(0.86, 0.95, kind);
    float skin = smoothstep(0.55, 0.62, kind) * (1.0 - eye);
    float hair = smoothstep(0.22, 0.30, kind) * (1.0 - smoothstep(0.36, 0.45, kind));
    vec3 nm = nr.xyz * 2.0 - 1.0;
    nm = vec3(nm.x, -nm.y, sqrt(max(0.05, 1.0 - nm.x * nm.x - nm.y * nm.y)));
    nm.xy *= mix(1.25, 0.8, skin);
    N = normalize(cotangentFrame(N, dFdx(world), dFdy(world), dFdx(vUV), dFdy(vUV)) * nm);
    if (eye > 0.5) N = geoN;
    float cut = 1.0;
    float h = vInfo.y;
`;

const CLOAK_SURFACE = /* glsl */`
    float skin = 0.0, hair = 0.0, eye = 0.0, metallic = 0.0, roughness = 0.88;
    float h = vS.w;
    float lining = dot(vNormal, V) * uSide < 0.0 ? 1.0 : 0.0;
    vec3 albedo = mix(uCloth, uLining, lining);
    vec2 cm = vec2(vS.x * uCut.y * 0.25, vS.y * uCut.x);
    float px = max(fwidth(cm.x) + fwidth(cm.y), 1e-5);
    float th = 1.0 - smoothstep(0.0016, 0.004, px);
    albedo *= 1.0 + 0.22 * th * sin(cm.x * 1300.0) * sin(cm.y * 1300.0);
    albedo *= 1.0 + 0.22 * noise2(cm * 9.0 + uCut2.w) + 0.10 * noise2(cm * 41.0);
    float hem = noise2(vec2(vS.x * 5.0 + uCut2.w, 3.0)) * 0.5 + noise2(vec2(vS.x * 17.0, vS.y * 3.0 + uCut2.w)) * 0.25;
    float end = 1.0 - uCut2.y * (0.45 + hem);
    float cut = step(vS.y, end);
    // A split cloak falls as two tails.
    cut *= mix(1.0, step((vS.y - 0.36) * 0.30, abs(vS.x)), step(0.5, uCut.w) * step(0.36, vS.y));
    float line = min((end - vS.y) * uCut.x, (1.0 - abs(vS.x)) * uCut.y * 0.25);
    float band = 1.0 - smoothstep(0.004, 0.004 + px, abs(line - 0.045) - 0.007);
    albedo = mix(albedo, uTrim, band * (1.0 - lining));
    // dust and wet climb from the ground
    albedo *= mix(0.62, 1.0, smoothstep(0.0, 0.22, h));
`;

/** @param {{cloak?: boolean, spellLights?: boolean}} o */
export function personFragment(o) {
    const cloak = !!o.cloak, spells = !!o.spellLights;
    return /* glsl */`
#include "lib/shading"
#include "lib/atmosphere"
#include "lib/shadowLookup"
#include "lib/noise"
${spells ? '#include "lib/spellLights"' : ""}
${LIFE}
uniform vec3 uTint;
uniform float uGain;
in vec3 vWorld;
in vec3 vNormal;
${cloak ? `
in vec4 vS;
uniform vec4 uCut;
uniform vec4 uCut2;
uniform vec3 uCloth;
uniform vec3 uLining;
uniform vec3 uTrim;
const float uSide = 1.0;
` : `
in vec2 vUV;
in vec4 vInfo;
uniform sampler2D baseColorMap;
uniform sampler2D normalMap;      // rg normal, b roughness; b near zero is metal
`}
layout(location = 0) out vec4 outColor;
${GATHER}
vec3 envBRDFApprox(vec3 f0, float roughness, float NdotV) {
    vec4 c0 = vec4(-1.0, -0.0275, -0.572, 0.022);
    vec4 c1 = vec4(1.0, 0.0425, 1.04, -0.04);
    vec4 r = vec4(roughness) * c0 + c1;
    float a004 = min(r.x * r.x, exp2(-9.28 * NdotV)) * r.x + r.y;
    return f0 * (-1.04 * a004 + r.z) + (1.04 * a004 + r.w);
}
mat3 cotangentFrame(vec3 N, vec3 dp1, vec3 dp2, vec2 duv1, vec2 duv2) {
    vec3 dp2perp = cross(dp2, N);
    vec3 dp1perp = cross(N, dp1);
    vec3 T = dp2perp * duv1.x + dp1perp * duv2.x;
    vec3 Bv = dp2perp * duv1.y + dp1perp * duv2.y;
    float invmax = inversesqrt(max(max(dot(T, T), dot(Bv, Bv)), 1e-12));
    return mat3(T * invmax, Bv * invmax, N);
}
void main() {
    vec3 world = vWorld;
    vec3 V = normalize(uCameraPos - world);
    vec3 L = uSunDir;
    vec3 N = normalize(vNormal);
    if (dot(N, V) < 0.0) N = -N;
    vec3 geoN = N;
${cloak ? CLOAK_SURFACE : BODY_SURFACE}
    float seam;
    float keep = gather(world, h, ${cloak ? "vS.z" : "vInfo.z"}, seam);
    if (keep * cut < 0.5) discard;

    float dist = distance(world, uCameraPos);
    float NdotL = dot(N, L);
    float NdotV = clamp(dot(N, V), 1e-4, 1.0);
    float shadow = 1.0;
    if (NdotL > -0.4) shadow = sunShadow(world, geoN, dist, shadowIGN(gl_FragCoord.xy) * 6.28318530718);
    vec3 sun = uSunColor;
    vec3 diffColor = albedo * (1.0 - metallic);
    // Skin lets the light round the corner, and it comes back red.
    vec3 wrapK = mix(vec3(0.18), vec3(0.42, 0.22, 0.16), skin);
    vec3 diff = clamp((vec3(NdotL) + wrapK) / ((1.0 + wrapK) * (1.0 + wrapK)), 0.0, 1.0);
    vec3 color = diffColor * INV_PI * sun * diff * shadow;
    float back = backScatter(N, L, V, 0.4, 4.0, 1.0);
    color += sun * diffColor * back * (0.06 + 0.10 * hair) * sssStrength * mix(0.35, 1.0, shadow);

    vec3 f0 = mix(vec3(0.04), albedo, metallic);
    if (NdotL > 0.0) {
        vec3 H = normalize(V + L);
        float D = distributionGGX(clamp(dot(N, H), 0.0, 1.0), roughness);
        float Vis = visSmithGGXCorrelated(NdotV, max(NdotL, 1e-4), roughness);
        color += min(sun * D * Vis * fresnelSchlick(clamp(dot(V, H), 0.0, 1.0), f0) * NdotL * shadow, sun * 0.6);
    }
    vec3 irradiance = skyIrradiance(N);
    irradiance += skyIrradiance(vec3(0.0, 1.0, 0.0)) * 0.40 * clamp(-N.y * 0.5 + 0.5, 0.0, 1.0);
    color += diffColor * INV_PI * irradiance;

    // A fill from the eye's side, a share of the light in that part of the sky:
    // a face is read in every land, at every hour.
    vec3 behind = skyIrradiance(-V) * INV_PI;
    float bl = dot(behind, vec3(0.2126, 0.7152, 0.0722));
    float smoky = smoothstep(1.35, 2.1, behind.r / max(behind.g, 1e-5));
    behind = mix(behind, bl * vec3(1.04, 1.0, 1.02), max(smoky * 0.85, skin * 0.55));
    float snowy = smoothstep(0.0, 0.30, (behind.b - behind.r) / max(behind.b, 1e-5));
    vec3 body = (diffColor + f0 * metallic * 0.6) * 0.95 + 0.008;
    color += body * behind * mix(1.7, 2.3, snowy) * (0.35 + 0.65 * NdotV) * (0.78 + 0.22 * N.y);
    float edge = pow(1.0 - NdotV, 2.8);
    color += behind * edge * mix(0.45, 0.9, snowy) * (0.65 + 0.35 * N.y) * (1.0 - 0.5 * skin);
    vec3 R = reflect(-V, N);
    color += skySpecular(R, roughness) * envBRDFApprox(f0, roughness, NdotV) * uAmbientIntensity;
    // a catch light: a living eye always holds the sky
    if (eye > 0.5) {
        vec3 K = normalize(V + vec3(0.0, 0.42, 0.0) + normalize(vec3(L.x, 0.0, L.z) + 1e-4) * 0.28);
        color += bl * 5.0 * smoothstep(0.985, 0.996, dot(N, K));
    }
${spells ? "    if (spellLightCount > 0.5) color += spellLightingSurface(world, N, V, diffColor, f0, roughness, 0.35) * mix(1.0, 0.55, skin);" : ""}
    // What is left of the ghost.
    vec3 hot = mix(uTint, vec3(1.0), 0.35);
    vec3 ghost = hot * edge * edge * uLife.y * 0.75 + uTint * exp(-h * 16.0) * uLife.y * 0.22;
    ghost += hot * seam * 2.2;
    color += ghost * uGain;
    outColor = vec4(aerial(color, world), 1.0);
}
`;
}
