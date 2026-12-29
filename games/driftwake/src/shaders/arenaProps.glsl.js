/**
 * Arena props — the solid things in a boss arena, their dust, and the storm at
 * the arena's edge. Three programs:
 *
 *   PROP    every solid prop, one draw. Geometry is PULLED: all templates live
 *           in one float texture cut into meshlets of PROP_TRIS triangles, and
 *           an instance is (slot, meshlet, mode). A pillar, an anvil and nine
 *           boulders are therefore one instanced draw, and the same placement
 *           function is compiled into the beauty, cascade and prepass stages
 *           (ARCHITECTURE §5: a shadow must be the shape that casts it).
 *   DUST    soft billboards: eruption dust, shatter bursts, flight trails,
 *           vent steam, core halo. One draw, stateless: every puff is a
 *           function of the prop's own clocks.
 *   STORM   the arena wall: blowing powder on a terrain-seated band.
 *
 * Geometry texture, two texels a vertex:
 *   0  (x, y, z, material + 16 * edge)    edge: 0 face, 1 bevel, 2 fresh break
 *   1  (nx, ny, nz, shard)
 * Shard table (uShardTex): (centre x, y, z, radius).
 *
 * Prop texture, one column a slot:
 *   0  (x, y, z, scale)
 *   1  (yaw, rise, broken s, glow)
 *   2  (kind, seed, flying, tumble rad)
 *   3  (up x, y, z, template height)
 *   4  (x0, y0, z0, flight s)
 *   5  (x1, y1, z1, flight clock s)
 *   6  (arc m, template radius, vein id, ring stones: 1 = ice)
 */

/** Triangles a meshlet; must match the lattice in world/arenaProps.js. */
export const PROP_TRIS = 32;
export const GEO_W = 1024;

export const MAT = Object.freeze({
    ICE: 0, BRASS: 1, IRON: 2, ROCK: 3, CLOTH: 4, CORE: 5, VENT: 6, WOOD: 7, CHIP: 8,
});

/** Quads of dust an effect instance owns. */
export const DUST_N = 26;

const PLACE = /* glsl */`
uniform sampler2D uGeoTex;
uniform sampler2D uShardTex;
uniform sampler2D uPropTex;

float ph(float n) { float p = fract(n * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

vec3 rotAxis(vec3 v, vec3 k, float a) {
    float c = cos(a);
    float s = sin(a);
    return v * c + cross(k, v) * s + k * dot(k, v) * (1.0 - c);
}

/// Yaw about +Y, clockwise from -Z like every bearing in the game.
vec3 yawed(vec3 v, float a) {
    float c = cos(a);
    float s = sin(a);
    return vec3(v.x * c - v.z * s, v.y, v.x * s + v.z * c);
}

/// Lean the +Y axis onto 'up'.
vec3 leaned(vec3 v, vec3 up) {
    vec3 ax = vec3(up.z, 0.0, -up.x);
    float s = length(ax);
    if (s < 1e-4) { return v; }
    return rotAxis(v, ax / s, atan(s, up.y));
}

/// Ballistic chunk: where it is 't' seconds after leaving height 'h' over the
/// floor. Lands, hops once, stays. Returns (travel seconds, height).
vec2 toss(float vy, float h, float t) {
    const float G = 11.0;
    float th = (vy + sqrt(max(vy * vy + 2.0 * G * max(h, 0.0), 0.0))) / G;
    if (t < th) { return vec2(t, h + vy * t - 0.5 * G * t * t); }
    float tb = t - th;
    return vec2(th + 0.14 * (1.0 - exp(-tb * 7.0)), max(0.0, 1.3 * tb - 5.5 * tb * tb));
}

/**
 * Place one vertex. Outputs the world normal, template-space position (so a
 * pattern stays on its shard), and (material, edge, shard, metres over ground).
 */
vec3 placeProp(float vtx, vec3 inst, out vec3 N, out vec3 loc, out vec4 misc) {
    int slot = int(inst.x);
    int vi = int(inst.y) * ${PROP_TRIS * 3} + int(vtx);
    int tx = vi * 2;
    vec4 g0 = texelFetch(uGeoTex, ivec2(tx % ${GEO_W}, tx / ${GEO_W}), 0);
    vec4 g1 = texelFetch(uGeoTex, ivec2((tx + 1) % ${GEO_W}, (tx + 1) / ${GEO_W}), 0);
    vec4 r0 = texelFetch(uPropTex, ivec2(slot, 0), 0);
    vec4 r1 = texelFetch(uPropTex, ivec2(slot, 1), 0);
    vec4 r2 = texelFetch(uPropTex, ivec2(slot, 2), 0);
    vec4 r3 = texelFetch(uPropTex, ivec2(slot, 3), 0);
    vec4 r6 = texelFetch(uPropTex, ivec2(slot, 6), 0);
    int si = int(g1.w);
    vec4 sh = vec4(0.0);
    if (r1.z > 0.0 || inst.z > 0.5) { sh = texelFetch(uShardTex, ivec2(si % ${GEO_W}, si / ${GEO_W}), 0); }

    float scale = r0.w;
    float rise = r1.y;
    float broken = r1.z;
    float mat = mod(g0.w, 16.0);
    float edge = floor(g0.w / 16.0);
    vec3 p = g0.xyz;
    vec3 n = g1.xyz;
    loc = p;
    N = n;
    vec3 up = r3.xyz;
    float seed = r2.y;
    float e1 = ph(float(si) * 1.37 + seed * 61.0);
    float e2 = ph(float(si) * 2.91 + seed * 23.0 + 7.0);
    float e3 = ph(float(si) * 4.73 + seed * 47.0 + 19.0);

    if (inst.z > 0.5) {
        // -------------------------------------------------------- loose chips
        // Thrown up out of the ground while a prop rises, and off its body when
        // it breaks. Same little stones for both; the material follows the prop.
        misc = vec4(r2.x, edge, float(si), 9.0);
        vec3 q = (p - sh.xyz) * (0.55 + 0.9 * e3) * mix(1.0, scale, 0.5);
        float ang = e1 * TAU;
        vec3 dir = vec3(sin(ang), 0.0, cos(ang));
        float t; vec3 from; float h; float vy; float vo; float life;
        if (broken > 0.0) {
            t = broken; life = 1.4;
            from = dir * r6.y * scale * 0.6 * e2;
            h = r3.w * scale * e3 * step(r2.z, 0.5) + 0.05;
            vy = 1.5 + 4.6 * e2;
            vo = 1.6 + 4.2 * e3;
        } else {
            t = (rise - e3 * 0.62) * 1.1; life = 0.95;
            from = dir * r6.y * scale * (0.75 + 0.5 * e2);
            h = 0.0;
            vy = 2.2 + 3.4 * e2;
            vo = 0.5 + 1.5 * e1 * e3;
            if (rise >= 1.0) { t = -1.0; }
        }
        float keep = t <= 0.0 ? 0.0 : 1.0 - smoothstep(life * 0.72, life, t);
        vec2 arc = toss(vy, h, max(t, 0.0));
        vec3 ax = normalize(vec3(e1 - 0.5, 0.35, e2 - 0.5));
        q = rotAxis(q, ax, arc.x * (6.0 + 9.0 * e1)) * keep;
        N = rotAxis(n, ax, arc.x * (6.0 + 9.0 * e1));
        vec3 flat2 = from + dir * vo * arc.x;
        float ground = r0.y - dot(flat2.xz, up.xz) / max(up.y, 0.35);
        return vec3(r0.x + flat2.x, ground + arc.y, r0.z + flat2.z) + q;
    }

    misc = vec4(mat, edge, float(si), 0.0);

    if (mat > 3.5 && mat < 4.5) {
        // Cloth: pinned at the bar, looser toward the torn hem.
        float hang = clamp((3.75 - p.y) * 0.42, 0.0, 1.0);
        float t = uTime * 2.6 + seed * 40.0;
        float sway = sin(t + p.y * 1.9 + p.x * 1.2) * 0.17 + sin(t * 1.83 + p.y * 3.7 - p.x * 2.0) * 0.07;
        p.z += (sway + 0.20) * hang * hang + 0.05 * sin(p.x * 9.0 + t * 0.6) * hang;
        p.x += sin(t * 0.77 + p.y * 1.3) * 0.06 * hang;
        float dz = (cos(t + p.y * 1.9 + p.x * 1.2) * 0.20 + cos(t * 1.83 + p.y * 3.7 - p.x * 2.0) * -0.14) * hang
                 + 0.45 * cos(p.x * 9.0 + t * 0.6) * hang;
        float dy = (cos(t + p.y * 1.9 + p.x * 1.2) * 0.32 + cos(t * 1.83 + p.y * 3.7 - p.x * 2.0) * 0.26) * hang;
        n = normalize(vec3(-dz, -dy, 1.0)) * sign(n.z);
    }

    if (r2.z > 0.5) {
        // Tumbling through the air.
        vec3 ax = normalize(vec3(0.8, 0.25, seed - 0.5));
        p = rotAxis(p - vec3(0.0, r3.w * 0.5, 0.0), ax, r2.w);
        N = rotAxis(n, ax, r2.w);
        misc.w = 9.0;
        return r0.xyz + vec3(0.0, r3.w * 0.5 * scale, 0.0) + yawed(p, r1.x) * scale * smoothstep(0.0, 0.12, rise);
    }

    // Out of the ground: fast, then a heavy settle.
    float k = 1.0 - rise;
    float ease = 1.0 - k * k * k;
    float sink = (r3.w + 0.35) * (1.0 - ease);
    float shake = (1.0 - rise) * step(0.001, rise) * 0.035;
    vec3 jolt = vec3(sin(rise * 190.0 + seed * 9.0), 0.0, cos(rise * 163.0 + seed * 5.0)) * shake;

    if (broken > 0.0) {
        // Every shard goes its own way, the ones nearest the blow first.
        vec3 c = sh.xyz;
        float t = max(0.0, broken - 0.05 * e3);
        vec3 ax = normalize(vec3(e1 - 0.5, e2 - 0.5, e3 - 0.5) + 1e-3);
        vec3 cw = leaned(yawed(c, r1.x), up) * scale;
        vec3 mid = up * r3.w * 0.42 * scale;
        vec3 o = cw - mid;
        vec3 dir = normalize(vec3(o.x, 0.0, o.z) + (vec3(e1, 0.0, e2) - vec3(0.5, 0.0, 0.5)) * 0.5 + 1e-3);
        float speed = (1.3 + 2.9 * e2) * mix(1.0, 0.65, clamp(sh.w * scale - 0.4, 0.0, 1.0));
        float vy = 0.6 + 3.2 * e3;
        float rad = sh.w * scale;
        float gy = -dot(cw.xz, up.xz) / max(up.y, 0.35);
        vec2 arc = toss(vy, max(0.0, cw.y - gy - rad * 0.45), t);
        float spin = arc.x * (2.0 + 5.0 * e1) / (0.6 + rad);
        float fade = 1.0 - smoothstep(0.95, 1.4, broken);
        vec3 q = leaned(yawed(p - c, r1.x), up) * scale;
        q = rotAxis(q, ax, spin) * mix(0.25, 1.0, fade) * step(0.001, fade);
        N = rotAxis(leaned(yawed(n, r1.x), up), ax, spin);
        vec3 pos = cw + dir * speed * arc.x;
        float g2 = -dot(pos.xz, up.xz) / max(up.y, 0.35);
        // Buried roots never fly: they were never above ground.
        float y = g2 + min(rad * 0.45, max(cw.y - gy, 0.0)) + arc.y - (1.0 - fade) * rad;
        misc.w = 9.0;
        return r0.xyz + vec3(pos.x, y, pos.z) + q;
    }

    vec3 v = leaned(yawed(p, r1.x), up);
    N = leaned(yawed(n, r1.x), up);
    float grow = mat > 4.5 && mat < 5.5 ? smoothstep(0.0, 1.0, rise * 1.6 - e1 * 0.6) : 1.0;
    if (r2.x > 6.5 && r2.x < 7.5) {
        // Cores bud from a body, not from the ground.
        misc.w = 9.0;
        return r0.xyz + v * scale * mix(0.02, 1.0, grow) * (1.0 + 0.035 * r1.w * sin(uTime * 5.0 + seed * 9.0));
    }
    misc.w = (p.y - sink) * scale;
    return r0.xyz + (v - up * sink) * scale + jolt;
}
`;

export const propVertex = /* glsl */`
#include "lib/common"
${PLACE}
in vec3 position;      // (vertex in meshlet, 0, 0)
in vec3 aInst;         // (slot, meshlet, mode)

out vec3 vWorld;
out vec3 vN;
out vec3 vLoc;
flat out vec4 vMisc;   // material, edge, shard, -
flat out vec4 vState;  // yaw, glow, seed, vein id
flat out vec4 vMore;   // kind, template height, broken, scale
out float vOver;       // metres over the ground it stands on

void main() {
    vec3 N; vec3 loc; vec4 misc;
    vec3 P = placeProp(position.x, aInst, N, loc, misc);
    int slot = int(aInst.x);
    vec4 r0 = texelFetch(uPropTex, ivec2(slot, 0), 0);
    vec4 r1 = texelFetch(uPropTex, ivec2(slot, 1), 0);
    vec4 r2 = texelFetch(uPropTex, ivec2(slot, 2), 0);
    vec4 r3 = texelFetch(uPropTex, ivec2(slot, 3), 0);
    vec4 r6 = texelFetch(uPropTex, ivec2(slot, 6), 0);
    if (aInst.z > 0.5) {
        // Chips are made of what they came off.
        float k = r2.x;
        misc.x = k < 0.5 ? 0.0 : (k < 1.5 ? (r1.z > 0.0 ? 1.0 : 3.0) : (k < 2.5 ? (r1.z > 0.0 ? 2.0 : 3.0) : (k > 6.5 && k < 7.5 ? 5.0 : 3.0)));
    }
    // Ring stones are ice where there is ice and the realm's rock elsewhere.
    if (misc.x > 7.5) { misc.x = r6.w > 0.5 ? 0.0 : 3.0; }
    vWorld = P;
    vN = N;
    vLoc = loc;
    vMisc = vec4(misc.xyz, 0.0);
    vState = vec4(r1.x, r1.w, r2.y, r6.z);
    vMore = vec4(r2.x, r3.w, r1.z, r0.w);
    // Ring stones are grown several times over: keep their grain life-size.
    if (r2.x > 8.5) { vLoc *= r0.w; vMore.y *= r0.w; vMore.w = 1.0; }
    vOver = misc.w;
    gl_Position = uViewProj * vec4(P, 1.0);
}
`;

export const propDepthVertex = /* glsl */`
#include "lib/common"
${PLACE}
in vec3 position;
in vec3 aInst;
uniform mat4 lightViewProjection;
void main() {
    vec3 N; vec3 loc; vec4 misc;
    gl_Position = lightViewProjection * vec4(placeProp(position.x, aInst, N, loc, misc), 1.0);
}
`;

/** Concatenated after PREPASS_VS_VARYINGS + PREPASS_EMIT. */
export const propPrepassBody = /* glsl */`
#include "lib/common"
${PLACE}
in vec3 position;
in vec3 aInst;
uniform mat4 viewProjection;
void main() {
    vec3 N; vec3 loc; vec4 misc;
    prepassEmit(viewProjection * vec4(placeProp(position.x, aInst, N, loc, misc), 1.0), 0.0);
}
`;

export const propFragment = /* glsl */`
#include "lib/common"
#include "lib/noise"
#include "lib/shading"
#include "lib/spellLights"
#include "lib/atmosphere"
#include "lib/shadowLookup"

in vec3 vWorld;
in vec3 vN;
in vec3 vLoc;
flat in vec4 vMisc;
flat in vec4 vState;
flat in vec4 vMore;
in float vOver;

uniform vec3 uGround;     // the realm's ground albedo: what drifts and settles
uniform vec3 uRockLo;
uniform vec3 uRockHi;
uniform vec3 uCloth;
uniform vec3 uVein[3];    // ice, sand, fire
uniform float uRockGlow;  // molten seams in the realm's rock
uniform float uPropUnit;  // 1 / exposure

layout(location = 0) out vec4 outColor;

/// Bump from a height field given in metres, by screen derivatives.
vec3 bumped(vec3 N, vec3 P, float h) {
    vec3 dpx = dFdx(P);
    vec3 dpy = dFdy(P);
    vec3 r1 = cross(dpy, N);
    vec3 r2 = cross(N, dpx);
    float det = dot(dpx, r1);
    vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
    return normalize(abs(det) * N - g);
}

void main() {
    float mat = vMisc.x;
    float edge = vMisc.y;
    float seed = vState.z;
    float glowAmt = vState.y;
    vec3 veinC = uVein[int(clamp(vState.w, 0.0, 2.0))];
    vec3 p = vLoc;
    vec3 V = normalize(uCameraPos - vWorld);
    vec3 L = uSunDir;
    vec3 N = normalize(vN);
    if (dot(N, V) < 0.0 && mat > 3.5 && mat < 4.5) { N = -N; }
    vec3 geoN = N;
    float viewDist = distance(vWorld, uCameraPos);
    // Between the eye and the rider it thins out: it must never hide the fight.
    if (shadowIGN(gl_FragCoord.xy) >= smoothstep(1.6, 4.2, viewDist)) discard;
    float shadow = sunShadow(vWorld, geoN, viewDist, ign(gl_FragCoord.xy) * TAU);
    vec3 sun = uSunColor;
    float bevel = edge > 0.5 && edge < 1.5 ? 1.0 : 0.0;
    float fresh = edge > 1.5 ? 1.0 : 0.0;
    float px = max(length(dFdx(vWorld)), length(dFdy(vWorld)));
    float fine = 1.0 - smoothstep(0.006, 0.05, px);      // detail that still resolves

    float nA = noise3(p * 2.1 + seed * 17.0);
    float nB = noise3(p * 7.3 + seed * 31.0);

    vec3 albedo = vec3(0.5);
    vec3 f0 = vec3(0.04);
    float rough = 0.7;
    float metal = 0.0;
    float wrap = 0.25;
    vec3 emit = vec3(0.0);
    vec3 color = vec3(0.0);
    bool done = false;

    if (mat < 0.5) {
        // ================================================================ ICE
        // Metres of it, so it is drawn solid: what you look into is a depth of
        // blue with fractures hanging in it, and only the thin edges let light
        // straight through.
        N = bumped(N, vWorld, (nB * 0.006 + noise3(p * vec3(9.0, 2.2, 9.0)) * 0.010) * fine * (1.0 - fresh * 0.6));
        float NdV = clamp(dot(N, V), 1e-3, 1.0);
        float NdL = dot(N, L);
        vec3 rd = refract(-V, N, 1.0 / 1.31);
        float cy = cos(-vState.x);
        float sy = sin(-vState.x);
        vec3 rl = vec3(rd.x * cy - rd.z * sy, rd.y, rd.x * sy + rd.z * cy) / max(vMore.w, 0.2);

        float thin = clamp(pow(1.0 - NdV, 1.8) * 0.95 + bevel * 0.55, 0.0, 1.0);
        vec3 amb = skyIrradiance(N) * INV_PI;
        vec3 lit = amb + sun * INV_PI * wrapDiffuse(NdL, 0.8) * mix(0.35, 1.0, shadow);
        vec3 body = mix(vec3(0.035, 0.150, 0.270), vec3(0.36, 0.68, 0.86), thin);
        // Lighter toward the crown, where there is less ice behind the ice.
        body = mix(body, vec3(0.40, 0.70, 0.88), 0.42 * smoothstep(0.35, 1.0, p.y / max(vMore.y, 0.5)));
        color = body * lit * 1.25;

        vec3 seen = vec3(0.0);
        float hot = 0.0;
        for (int i = 0; i < 4; i++) {
            float dpt = 0.07 + 0.20 * float(i) + 0.05 * float(i * i);
            vec3 q = p + rl * dpt;
            float pl = abs(noise3(q * vec3(1.7, 0.75, 1.7) + seed * 7.0));
            float fr = smoothstep(0.075, 0.0, pl);
            float cl = smoothstep(0.28, 0.85, noise3(q * vec3(3.4, 1.3, 3.4) + 19.0));
            vec3 T = exp(-vec3(2.35, 0.60, 0.24) * dpt * 1.5);
            seen += T * (fr * 0.42 + cl * 0.20) * (1.0 - 0.17 * float(i));
            hot += (fr + 0.25 * cl) * exp(-dpt * 1.2);
        }
        color += seen * lit * vec3(0.80, 0.93, 1.0);

        // Sun behind it: the whole column lights.
        float through = backScatter(N, L, V, 0.42, 2.2, 1.0);
        color += sun * INV_PI * vec3(0.36, 0.72, 0.95) * through * 0.85 * mix(0.3, 1.0, shadow);

        // Frost: packed at the foot, blown up the shaft in tongues, caught on
        // every ledge and arris.
        float tongues = noise3(p * vec3(3.2, 0.8, 3.2) + 5.0) * 0.5 + 0.5;
        float foot = smoothstep(1.35, 0.05, vOver - tongues * 0.75);
        float ledge = smoothstep(0.35, 0.75, geoN.y) * (0.55 + 0.45 * tongues);
        float frost = clamp(foot * (0.55 + 0.5 * tongues) + ledge * 0.8 + bevel * 0.35 * (0.6 + 0.4 * nB), 0.0, 1.0);
        frost *= 1.0 - fresh * 0.75;
        // Snow only where there is snow: elsewhere the rime takes the ground's dust.
        vec3 fa = mix(vec3(0.86, 0.905, 0.96), uGround, 0.35 * foot);
        vec3 fc = fa * (INV_PI * sun * wrapDiffuse(NdL, 0.6) * shadow + amb);
        color = mix(color, fc, frost * 0.88);

        float ro = mix(0.10, 0.50, frost);
        vec3 F = fresnelSchlickRough(NdV, vec3(0.03), ro);
        color = mix(color, skySpecular(reflect(-V, N), ro * 0.55), F * (1.0 - frost * 0.7));
        if (NdL > 0.0) {
            vec3 H = normalize(V + L);
            color += sun * min(distributionGGX(clamp(dot(N, H), 0.0, 1.0), ro + 0.05), 40.0)
                   * visSmithGGXCorrelated(NdV, NdL, ro + 0.05)
                   * fresnelSchlick(clamp(dot(V, H), 0.0, 1.0), vec3(0.03)) * NdL * shadow;
        }
        // About to go: light races up the fractures.
        color += veinC * uPropUnit * glowAmt * (hot * 0.75 + 0.18 + 0.35 * thin);
        if (spellLightCount > 0.5) {
            color += spellLightingSurface(vWorld, N, V, mix(vec3(0.3, 0.6, 0.85), vec3(0.88), frost), vec3(0.03), ro, 0.5);
        }
        done = true;
    } else if (mat < 1.5) {
        // ============================================================== BRASS
        // Cast, handled, weathered: bright where hands and sand reach it, green
        // and brown in every recess.
        float a = atan(p.x, p.z);
        float r = length(p.xz);
        float shaft = smoothstep(0.62, 0.70, p.y) * smoothstep(3.98, 3.90, p.y);
        float flute = cos(a * 16.0) * 0.5 + 0.5;
        // A band of cut chevrons between two lines, twice up the shaft.
        float y1 = abs(p.y - 1.42);
        float y2 = abs(p.y - 3.12);
        float yb = min(y1, y2);
        float band = smoothstep(0.25, 0.235, yb);
        float zig = abs(fract(a * 1.9098593) - 0.5) * 0.34;
        float yc = (y1 < y2 ? p.y - 1.42 : p.y - 3.12);
        float chev = smoothstep(0.030, 0.012, abs(yc - zig + 0.085)) * band;
        float line = smoothstep(0.018, 0.006, abs(yb - 0.205));
        float cut = max(chev, line) * step(0.30, r);
        float groove = shaft * (1.0 - band) * (1.0 - flute) * 0.8;
        float h = -cut * 0.012 - groove * 0.016 + nB * 0.0022 + nA * 0.004;
        N = bumped(N, vWorld, h * mix(0.35, 1.0, fine));
        float recess = clamp(cut + groove * 0.8 + smoothstep(0.7, 0.0, vOver) * 0.55, 0.0, 1.0);
        float pat = smoothstep(0.35, 0.95, recess + nA * 0.55 + nB * 0.22 + 0.10);
        pat *= 1.0 - 0.75 * bevel;
        vec3 metalC = mix(vec3(0.70, 0.45, 0.17), vec3(0.93, 0.70, 0.34), bevel * 0.8 + 0.25 * (nA + 0.5));
        vec3 pc = mix(vec3(0.115, 0.075, 0.040), vec3(0.16, 0.30, 0.245), smoothstep(-0.1, 0.5, nB + nA * 0.6));
        albedo = pc * pat;
        f0 = mix(metalC, vec3(0.05), pat);
        rough = mix(0.30 + 0.10 * nB - 0.08 * bevel, 0.82, pat);
        metal = 1.0 - pat;
        emit = veinC * glowAmt * (cut * 2.2 + 0.05);
    } else if (mat < 2.5) {
        // =============================================================== IRON
        // Black forge scale over hammered iron, worn bright along the arrises
        // and across the face.
        float dents = noise3(p * 5.2) * 0.6 + noise3(p * 11.0) * 0.3;
        N = bumped(N, vWorld, (dents * 0.010 + nB * 0.003) * mix(0.4, 1.0, fine));
        float face = smoothstep(0.92, 0.99, geoN.y) * smoothstep(1.35, 1.5, p.y);
        float worn = clamp(bevel * 0.9 + face * (0.55 + 0.4 * nA) + smoothstep(0.35, 0.8, dents) * 0.25, 0.0, 1.0);
        float rust = smoothstep(0.15, 0.75, nA * 0.8 + nB * 0.4 + 0.45 * smoothstep(0.9, 0.0, vOver)) * (1.0 - worn);
        albedo = mix(vec3(0.020, 0.020, 0.022), vec3(0.120, 0.048, 0.020), rust * 0.75);
        f0 = mix(vec3(0.085, 0.088, 0.095), vec3(0.50, 0.49, 0.47), worn);
        rough = mix(0.46 + 0.14 * nB, 0.30, worn);
        rough = mix(rough, 0.88, rust * 0.7);
        metal = worn;
        // Forge heat soaks in from the face downward.
        float heat = glowAmt * smoothstep(-0.2, 1.25, p.y / 1.55 + 0.25 * nA);
        emit = mix(vec3(1.1, 0.08, 0.01), vec3(1.9, 0.85, 0.22), heat * heat) * heat * heat * 1.7;
    } else if (mat < 3.5) {
        // =============================================================== ROCK
        float strata = noise2(vec2(p.y * 3.1 + nA * 0.6, seed * 12.0)) * 0.5 + 0.5;
        float chipN = fine > 0.02 ? noise3(p * 15.0 + 3.0) : 0.0;
        N = bumped(N, vWorld, (nA * 0.030 + nB * 0.014 + chipN * 0.004) * mix(0.45, 1.0, fine));
        // Seams branch, pinch out and come back: a line, never a patch.
        float sn = noise3(p * 1.5 + 31.0 + seed * 9.0) + 0.30 * nB;
        float run = smoothstep(-0.25, 0.35, noise3(p * 0.9 + 77.0 + seed * 5.0));
        float sg = max(length(vec2(dFdx(sn), dFdy(sn))), 1e-4);
        float sw = min(0.045, sg * 7.0);
        float seam = smoothstep(sw, 0.0, abs(sn)) * run;
        float core = smoothstep(sw * 0.38, 0.0, abs(sn)) * run;
        albedo = mix(uRockLo, uRockHi, clamp(0.45 * strata + 0.42 * (nB * 0.5 + 0.5) + 0.25 * bevel + 0.18 * nA, 0.0, 1.0));
        albedo = mix(albedo, uRockHi * 1.15, fresh * 0.5);
        albedo *= 1.0 - 0.62 * seam;
        f0 = vec3(0.035);
        rough = 0.84 - 0.10 * bevel;
        float breath = 0.75 + 0.25 * sin(uTime * 2.1 + seed * 30.0 + p.y * 3.0);
        float inner = fresh * smoothstep(0.0, 0.5, nA + 0.2);
        emit = uRockGlow * breath * (vec3(0.80, 0.105, 0.008) * (seam * seam + 0.50 * inner) + vec3(1.10, 0.40, 0.05) * core * core)
             + veinC * glowAmt * (seam * 1.8 + 0.10);
    } else if (mat < 4.5) {
        // ============================================================== CLOTH
        float weave = sin(p.x * 230.0) * sin(p.y * 230.0) * fine;
        N = bumped(N, vWorld, nB * 0.010);
        float x = p.x - 0.02;
        float y = p.y - 2.75;
        // The device: a cresting wave over three bars, in worn thread.
        float cr = length(vec2(x + 0.05, y - 0.02));
        float a2 = atan(y - 0.02, x + 0.05);
        float curl = smoothstep(0.030, 0.012, abs(cr - 0.235 + 0.030 * a2)) * step(-2.4, a2) * step(a2, 2.75);
        float bars = 0.0;
        for (int i = 0; i < 3; i++) {
            float yy = y + 0.36 + 0.105 * float(i) + 0.016 * sin(x * 13.0 + float(i) * 1.7);
            bars = max(bars, smoothstep(0.024, 0.010, abs(yy)) * step(abs(x), 0.30 - 0.06 * float(i)));
        }
        float hem = smoothstep(0.055, 0.045, abs(abs(p.x) - 0.50));
        float thread = max(max(curl, bars), hem) * smoothstep(-0.55, 0.05, nB + 0.25);
        albedo = uCloth * (0.80 + 0.35 * nA + 0.07 * weave);
        albedo = mix(albedo, vec3(0.62, 0.47, 0.22), thread * 0.85);
        albedo *= mix(0.42, 1.0, smoothstep(1.2, 2.4, p.y + 0.35 * nA));   // soot at the hem
        f0 = vec3(0.03);
        rough = 0.92;
        wrap = 0.5;
        // Sun through the weave.
        color += sun * INV_PI * albedo * max(0.0, dot(-geoN, L)) * 0.55 * shadow;
    } else if (mat < 5.5) {
        // =============================================================== CORE
        N = bumped(N, vWorld, nB * 0.003 * fine);
        float NdV = clamp(dot(N, V), 1e-3, 1.0);
        float NdL = dot(N, L);
        vec3 rd = refract(-V, N, 1.0 / 1.45);
        float inner = 0.0;
        for (int i = 0; i < 3; i++) {
            vec3 q = p + rd * (0.02 + 0.045 * float(i));
            inner += smoothstep(0.10, 0.0, abs(noise3(q * 13.0 + seed))) * (1.0 - 0.28 * float(i));
        }
        float root = smoothstep(0.42, 0.04, length(p));
        float beat = 0.80 + 0.20 * sin(uTime * 5.0 + seed * 9.0);
        float on = 0.16 + glowAmt * beat;
        vec3 lit = skyIrradiance(N) * INV_PI + sun * INV_PI * wrapDiffuse(NdL, 0.5) * shadow;
        color = mix(veinC * 0.16, vec3(0.7), 0.12) * lit;
        color += veinC * uPropUnit * on * (0.40 + 1.15 * root + 0.75 * inner + 0.9 * pow(1.0 - NdV, 2.0) + 0.6 * bevel);
        color += vec3(1.0, 0.95, 0.9) * uPropUnit * on * root * root * 0.9;
        color = mix(color, skySpecular(reflect(-V, N), 0.06), fresnelSchlick(NdV, vec3(0.05)));
        if (NdL > 0.0) {
            vec3 H = normalize(V + L);
            color += sun * min(distributionGGX(clamp(dot(N, H), 0.0, 1.0), 0.18), 30.0)
                   * visSmithGGXCorrelated(NdV, NdL, 0.18) * 0.05 * NdL * shadow;
        }
        done = true;
    } else if (mat < 6.5) {
        // =============================================================== VENT
        // The crust round a geyser's throat: mineral terraces, dark going down.
        float r = length(p.xz);
        float terr = sin(p.y * 46.0 + nA * 5.0) * 0.5 + 0.5;
        N = bumped(N, vWorld, (terr * 0.010 + nB * 0.012) * mix(0.4, 1.0, fine));
        float throat = smoothstep(0.50, 0.30, r) * smoothstep(0.75, 0.2, p.y);
        albedo = mix(uRockHi * 1.1, mix(uGround, vec3(0.62, 0.55, 0.40), 0.5), 0.55 * terr);
        albedo = mix(albedo, uRockLo * 0.35, throat);
        f0 = vec3(0.045);
        rough = mix(0.62, 0.30, smoothstep(0.75, 0.5, r));     // wet round the lip
        shadow *= 1.0 - 0.8 * throat;
        emit = veinC * throat * (0.25 * uRockGlow + 1.6 * glowAmt);
    } else {
        // =============================================================== WOOD
        float g2 = noise3(vec3(p.x * 30.0, p.y * 2.0, p.z * 30.0));
        N = bumped(N, vWorld, g2 * 0.004 * fine);
        albedo = mix(vec3(0.055, 0.036, 0.024), vec3(0.17, 0.115, 0.075), g2 * 0.5 + 0.5);
        rough = 0.82;
    }

    if (!done) {
        // What the wind has laid on it: up the foot, and on anything level.
        if (mat != 4.0 && vOver < 8.0) {
            float d2 = noise3(vWorld * 2.6) * 0.5 + 0.5;
            float drift = smoothstep(0.42, 0.02, vOver - d2 * 0.38);
            float lying = smoothstep(0.80, 0.97, geoN.y + 0.10 * nB) * smoothstep(0.30, 0.62, d2 + nA * 0.25);
            float dust = max(drift, lying * (mat > 1.5 && mat < 2.5 ? 0.30 : 0.80)) * (1.0 - fresh);
            albedo = mix(albedo, uGround, dust);
            f0 = mix(f0, vec3(0.03), dust);
            rough = mix(rough, 0.85, dust);
            metal *= 1.0 - dust;
            emit *= 1.0 - dust * 0.7;
        }
        // Sky the prop itself blocks, close to the ground.
        float ao = mix(0.50, 1.0, smoothstep(0.0, 0.9, vOver));
        float NdV = clamp(dot(N, V), 1e-3, 1.0);
        float NdL = dot(N, L);
        color += albedo * INV_PI * (sun * wrapDiffuse(NdL, wrap) * shadow + skyIrradiance(N) * ao);
        rough = clamp(rough, 0.08, 1.0);
        vec3 F = fresnelSchlickRough(NdV, f0, rough);
        color = color * (1.0 - metal) + skySpecular(reflect(-V, N), rough) * F * ao * mix(0.55, 1.0, metal);
        if (NdL > 0.0) {
            vec3 H = normalize(V + L);
            color += sun * min(distributionGGX(clamp(dot(N, H), 0.0, 1.0), rough), 40.0)
                   * visSmithGGXCorrelated(NdV, NdL, rough)
                   * fresnelSchlick(clamp(dot(V, H), 0.0, 1.0), f0) * NdL * shadow;
        }
        if (spellLightCount > 0.5) {
            color += spellLightingSurface(vWorld, N, V, albedo + f0 * metal, f0, rough, 0.35);
        }
        color += emit * uPropUnit;
    }

    color = aerial(color, vWorld);
    outColor = vec4(color, 1.0);
}
`;

// ----------------------------------------------------------------------- DUST

/**
 * Modes: 0 eruption, 1 shatter, 2 flight trail, 3 vent steam, 4 core halo.
 * `position` is (quad, corner, 0); `aFx` is (slot, mode).
 */
export const dustVertex = /* glsl */`
#include "lib/common"
uniform sampler2D uPropTex;
in vec3 position;
in vec2 aFx;

out vec2 vC;
flat out vec4 vD;      // age, seed, mode, kind
flat out vec2 vE;      // vein id, strength
out vec3 vWorld;
out vec3 vN;

float ph(float n) { float p = fract(n * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

void main() {
    int slot = int(aFx.x);
    float mode = aFx.y;
    float k = position.x;
    vec2 c = vec2(mod(position.y, 2.0) * 2.0 - 1.0, step(1.5, position.y) * 2.0 - 1.0);
    vec4 r0 = texelFetch(uPropTex, ivec2(slot, 0), 0);
    vec4 r1 = texelFetch(uPropTex, ivec2(slot, 1), 0);
    vec4 r2 = texelFetch(uPropTex, ivec2(slot, 2), 0);
    vec4 r3 = texelFetch(uPropTex, ivec2(slot, 3), 0);
    vec4 r4 = texelFetch(uPropTex, ivec2(slot, 4), 0);
    vec4 r5 = texelFetch(uPropTex, ivec2(slot, 5), 0);
    vec4 r6 = texelFetch(uPropTex, ivec2(slot, 6), 0);
    float s1 = ph(k * 7.1 + r2.y * 91.0);
    float s2 = ph(k * 3.3 + r2.y * 53.0 + 11.0);
    float s3 = ph(k * 5.9 + r2.y * 29.0 + 23.0);
    float sc = r0.w;
    float R = r6.y * sc;
    vec3 dir = vec3(sin(s1 * TAU), 0.0, cos(s1 * TAU));
    vec3 P = r0.xyz;
    float age = -1.0;
    float size = 0.0;
    float strength = 1.0;

    if (mode < 0.5) {
        age = (r1.y - s3 * 0.55) / 0.45;
        P += dir * R * (0.8 + 1.1 * age * s2) + vec3(0.0, 0.10 + 1.1 * age * s2 * sc, 0.0);
        size = (0.35 + 0.95 * sqrt(max(age, 0.0))) * (0.6 + 0.5 * R);
        if (r1.y >= 1.0) { age = -1.0; }
    } else if (mode < 1.5) {
        age = r1.z / (0.65 + 0.7 * s3);
        float h = r3.w * sc * s2 * (r4.w > 0.0 ? 0.6 : 1.0);
        float o = 1.0 - pow(1.0 - clamp(age, 0.0, 1.0), 3.0);
        P += dir * (R * 0.5 + (1.0 + 1.5 * s3) * o) + vec3(0.0, h * (1.0 - 0.45 * o) + 0.25 + 0.4 * o, 0.0);
        size = (0.40 + 1.05 * o) * (0.65 + 0.40 * R);
    } else if (mode < 2.5) {
        // Puffs dropped along the flight at a fixed beat, each left where it was.
        const float BEAT = 0.030;
        float born = (floor(r5.w / BEAT) - k) * BEAT;
        if (born >= 0.0 && born <= r4.w) {
            float u = born / r4.w;
            float life = 0.42 + 0.34 * s3;
            age = (r5.w - born) / life;
            P = mix(r4.xyz, r5.xyz, u);
            P.y += r6.x * 4.0 * u * (1.0 - u) + r3.w * 0.5 * sc;
            P += (vec3(s1, s2, s3) - 0.5) * R * (0.5 + 1.2 * age) + vec3(0.0, -0.5 * age * age, 0.0);
            size = R * (0.42 + 0.75 * age);
        }
    } else if (mode < 3.5) {
        float sp = 0.42 + 0.25 * s3;
        age = fract(uTime * sp + s1);
        float push = 1.0 + 2.2 * r1.w;
        P += vec3(sin(uTime * 0.6 + s2 * 6.0) * 0.35 * age + 0.45 * age * age, (0.55 + 2.3 * age * push) * sc,
                  cos(uTime * 0.5 + s3 * 6.0) * 0.30 * age) + dir * 0.13 * sc;
        size = (0.22 + 0.80 * age) * sc;
        strength = (0.50 + 0.5 * r1.w) * r1.y;
        if (k > 13.5) { age = -1.0; }
    } else {
        age = 0.5;
        size = (0.75 + 0.55 * r1.w) * sc;
        strength = (0.10 + r1.w * (0.85 + 0.15 * sin(uTime * 5.0 + r2.y * 9.0))) * r1.y;
        if (k > 0.5) { age = -1.0; }
    }
    if (age <= 0.0 || age >= 1.0) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        vC = vec2(0.0); vD = vec4(0.0); vE = vec2(0.0); vWorld = vec3(0.0); vN = vec3(0.0, 1.0, 0.0);
        return;
    }
    vec3 right = normalize(vec3(uViewProj[0][0], uViewProj[1][0], uViewProj[2][0]));
    vec3 upv = normalize(cross(right, -normalize(vec3(uViewProj[0][3], uViewProj[1][3], uViewProj[2][3]))));
    if (upv.y < 0.0) { upv = -upv; }
    float roll = mode > 3.5 ? 0.0 : s2 * 6.0 + age * (s1 - 0.5) * 1.6;
    vec2 rc = vec2(c.x * cos(roll) - c.y * sin(roll), c.x * sin(roll) + c.y * cos(roll));
    vC = c;
    vD = vec4(age, s3, mode, r2.x);
    vE = vec2(r6.z, strength);
    vec3 toEye = normalize(uCameraPos - P);
    if (mode > 3.5) { P += toEye * 0.35 * sc; }
    vN = right * rc.x + upv * (rc.y + 0.35) + toEye * 0.6;
    vWorld = P + (right * rc.x + upv * rc.y) * size;
    gl_Position = uViewProj * vec4(vWorld, 1.0);
}
`;

export const dustFragment = /* glsl */`
#include "lib/noise"
#include "lib/atmosphere"

in vec2 vC;
flat in vec4 vD;
flat in vec2 vE;
in vec3 vWorld;
in vec3 vN;

uniform vec3 uGround;
uniform vec3 uVein[3];
uniform float uRockGlow;
uniform float uPropUnit;

layout(location = 0) out vec4 outColor;

void main() {
    float r2 = dot(vC, vC);
    if (r2 >= 1.0) { discard; }
    float age = vD.x;
    float mode = vD.z;
    vec3 vein = uVein[int(clamp(vE.x, 0.0, 2.0))];
    if (mode > 3.5) {
        float g = pow(1.0 - r2, 3.0);
        outColor = vec4(vein * uPropUnit * g * vE.y * 0.34, 0.0);
        return;
    }
    float n = noise2(vC * 1.7 + vD.y * 37.0 + age * 0.8) * 0.65
            + noise2(vC * 4.1 - vD.y * 19.0 - age * 0.6) * 0.35;
    float body = pow(1.0 - r2, 1.2) * smoothstep(-0.55, 0.55, n + 0.75 * (1.0 - r2) - 0.40);
    float a = body * smoothstep(0.0, 0.07, age) * pow(1.0 - age, 1.25);
    bool ice = vD.w < 0.5 || vD.w > 6.5;
    vec3 al = uGround;
    if (mode > 0.5 && ice) { al = vec3(0.86, 0.92, 0.97); }
    if (mode > 2.5) { al = vec3(0.90, 0.92, 0.94); }
    a *= mode < 0.5 ? 0.60 : (mode < 1.5 ? 0.62 : (mode < 2.5 ? 0.46 : 0.26 * vE.y));
    vec3 N = normalize(vN);
    float mu = dot(normalize(vWorld - uCameraPos), uSunDir);
    vec3 c = al * INV_PI * (uSunColor * (max(0.0, (dot(N, uSunDir) + 0.7) / 2.89) + 0.30 * phaseMie(mu, 0.6))
                          + skyIrradiance(N));
    vec3 e = vec3(0.0);
    // Hot stone leaves fire behind it before it leaves smoke.
    if (mode > 0.5 && mode < 2.5 && !ice) { e = vein * uPropUnit * uRockGlow * 2.6 * exp(-age * 7.0) * body; }
    if (mode > 0.5 && mode < 1.5 && ice) { e = vein * uPropUnit * 0.55 * exp(-age * 9.0) * body; }
    c = aerial(c, vWorld);
    outColor = vec4(c * a + e * 0.45, a);
    if (a < 0.003) { discard; }
}
`;

// ---------------------------------------------------------------------- STORM

/** `position` is (bearing 0..1, height 0..1, layer 0 | 1); `aGround` metres. */
export const stormVertex = /* glsl */`
#include "lib/common"
in vec3 position;
in float aGround;

uniform vec4 uRing;     // x, z, r, ease 0..1

out vec3 vWorld;
out vec3 vS;            // arc metres, height 0..1, layer

const float TALL = 4.2;

void main() {
    float ang = position.x * TAU;
    vec2 dir = vec2(sin(ang), -cos(ang));
    float lay = position.z;
    float v = position.y;
    // Leans out as it climbs, so from inside it opens rather than closing in.
    float rad = uRing.z + 0.25 + lay * 1.5 + v * v * 1.1;
    float tall = TALL * (0.75 + 0.35 * lay)
               * (0.82 + 0.18 * sin(ang * 7.0 + uTime * 0.5 + lay * 2.0)) * smoothstep(0.0, 1.0, uRing.w);
    vec3 P = vec3(uRing.x + dir.x * rad, aGround - 0.30 + v * (tall + 0.30), uRing.y + dir.y * rad);
    vWorld = P;
    vS = vec3(position.x * TAU * uRing.z, v, lay);
    gl_Position = uViewProj * vec4(P, 1.0);
}
`;

export const stormFragment = /* glsl */`
#include "lib/noise"
#include "lib/atmosphere"

in vec3 vWorld;
in vec3 vS;

uniform vec4 uRing;
uniform vec3 uStormAlbedo;
uniform vec3 uStormVein;    // the tint's light, faint, in the foot of the wall
uniform float uPropUnit;

layout(location = 0) out vec4 outColor;

void main() {
    float v = vS.y;
    float lay = vS.z;
    float s = vS.x;
    // The arc wraps where the bearing does: blend two offset copies there.
    float whole = TAU * uRing.z;
    float seam = smoothstep(whole - 6.0, whole, s);
    float t = uTime * (lay > 0.5 ? 5.2 : 7.4);
    float y = v * 3.6;
    vec2 q = vec2((s - t) * 0.30, y * 1.5 + lay * 9.0 + sin(s * 0.35 - uTime * 0.8) * 0.35);
    float n = noise2(q) * 0.55 + noise2(q * vec2(2.3, 2.6) + vec2(-uTime * 0.7, 3.0)) * 0.30
            + noise2(q * vec2(5.1, 5.7) + vec2(-uTime * 1.9, 7.0)) * 0.15;
    if (seam > 0.0) {
        vec2 q2 = vec2((s - whole - t) * 0.30, q.y);
        float n2 = noise2(q2) * 0.55 + noise2(q2 * vec2(2.3, 2.6) + vec2(-uTime * 0.7, 3.0)) * 0.30
                 + noise2(q2 * vec2(5.1, 5.7) + vec2(-uTime * 1.9, 7.0)) * 0.15;
        n = mix(n, n2, seam);
    }
    // Thick along the ground, torn streamers above.
    float low = exp(-v * 4.2);
    float a = low * (0.55 + 0.45 * n) + smoothstep(v * 0.95 - 0.16, v * 0.95 + 0.42, n + 0.30) * (1.0 - v) * 0.85;
    a *= smoothstep(1.0, 0.55, v) * smoothstep(0.0, 0.05, v);
    float dist = distance(vWorld, uCameraPos);
    // Never a sheet across the lens.
    a *= smoothstep(1.2, 5.5, dist) * uRing.w * 0.88;
    if (a < 0.004) { discard; }

    vec3 V = normalize(uCameraPos - vWorld);
    vec3 N = normalize(vec3(uRing.x - vWorld.x, 0.0, uRing.y - vWorld.z) / uRing.z + vec3(n, 0.6 + n, -n) * 0.7);
    float mu = dot(-V, uSunDir);
    vec3 c = uStormAlbedo * INV_PI * (uSunColor * (max(0.0, (dot(N, uSunDir) + 0.8) / 3.24)
                                                   + 0.55 * phaseMie(mu, 0.62))
                                    + skyIrradiance(N));
    c = aerial(c, vWorld);
    vec3 e = uStormVein * uPropUnit * exp(-v * 9.0) * (0.35 + 0.65 * smoothstep(-0.1, 0.5, n)) * 0.46;
    outColor = vec4(c * a + e * a, a);
}
`;
