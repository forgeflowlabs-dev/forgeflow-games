/**
 * Boss hazards on the ground — every shape in `combat/bosses/hazards.js`,
 * draped on the terrain, in one draw.
 *
 * THE RULE: the outer lip of the bright rim line sits at signed distance 0 of
 * `hazSd()`, and `hazSd()` is `Hazards.inside()` written as a distance. That
 * function uses scalars only, on purpose: `_harness/arena_sd_node.mjs` lifts it
 * out of this string, runs it as JavaScript and compares it with `inside()`
 * point by point, so the picture and the hit box cannot drift apart quietly.
 *
 * READING IT ON ANY GROUND. Additive light vanishes on sunlit snow and a dark
 * stain vanishes on black ash, so every tell is both at once: a dark bed under
 * the whole footprint and a hot line on a dark backing at its edge. Output is
 * premultiplied (ONE, ONE_MINUS_SRC_ALPHA): alpha darkens, rgb glows, one pass.
 *
 * COLOUR LANGUAGE. A red-hot rim is danger in every realm (it matches the small
 * enemy telegraphs); the material INSIDE the rim is what the boss is made of.
 * Gold rim over calm blue is the one shape to stand in. `uHazPattern` = 1 adds
 * a hue-free second code: moving stripes = danger, dotted rings = safe.
 *
 * Emissive values are in EXPOSED units and multiplied by `uHazUnit`
 * (1 / exposure): the realms run exposures 0.105 to 0.95, and a fixed radiance
 * that glows on snow would be a searchlight on ash.
 *
 * Geometry attribute `position` is not a position:
 *   lattice  (column, u 0..64, v 0..14)     polar for round shapes, a strip for LINE
 *   sprites  (column, 1000 + k, corner)     dust, chips and embers, same draw
 */

export const HAZ_COLUMNS = 32;
export const HAZ_U = 64;
export const HAZ_V = 14;
export const HAZ_SPRITES = 30;

/** Shared by both stages. Scalars only inside hazSd — see the header. */
export const HAZ_SD = /* glsl */`
float hazSd(float kind, float x, float z, float yaw, float r0, float r, float half_, float len, float front) {
    float d = sqrt(x * x + z * z);
    if (kind < 0.5) { return d - r; }
    if (kind < 1.5) { return abs(d - front) - half_; }
    if (kind < 2.5) {
        float da = atan(x, -z) - yaw;
        da = abs(da - 6.283185307179586 * floor(da / 6.283185307179586 + 0.5)) - half_;
        float side = da > 1.5707963 ? d : (da < -1.5707963 ? -d : sin(da) * d);
        float s = max(side, d - r);
        if (r0 > 0.0) { return max(s, max(r0, 0.6) - d); }
        return min(s, d - 0.6);
    }
    float fx = sin(yaw);
    float fz = -cos(yaw);
    float along = x * fx + z * fz;
    float side2 = abs(z * fx - x * fz);
    return max(max(-along, along - len), side2 - half_);
}
`;

export const vertex = /* glsl */`
#include "lib/common"
#include "lib/groundfx"
${HAZ_SD}
in vec3 position;

uniform vec4 uHazA[${HAZ_COLUMNS}];   // x, z, yaw, kind
uniform vec4 uHazB[${HAZ_COLUMNS}];   // r0, r, half, len
uniform vec4 uHazC[${HAZ_COLUMNS}];   // state, fill, live, tint
uniform vec4 uHazD[${HAZ_COLUMNS}];   // seconds since live (-1 = not yet), active s, flags, seed
uniform vec4 uHazE[${HAZ_COLUMNS}];   // ring front m, visibility, tele s, linger s

flat out vec4 fA;
flat out vec4 fB;
flat out vec4 fC;
flat out vec4 fD;
flat out vec4 fE;
out vec4 vPos;      // lattice: local x, z, -, 0    sprite: corner x, y, age, 1 + type
out vec3 vWorld;
out vec3 vNrm;

const float MARGIN = 0.75;

float hh(float n) { float p = fract(n * 0.1031); p *= p + 33.33; p *= p + p; return fract(p); }

float macroAt(vec2 p) {
    return sampleHeightBicubic(worldToHeightUV(p, worldOrigin, worldSize), heightRes);
}

void main() {
    int i = int(position.x);
    vec4 A = uHazA[i]; vec4 B = uHazB[i]; vec4 C = uHazC[i];
    vec4 D = uHazD[i]; vec4 E = uHazE[i];
    fA = A; fB = B; fC = C; fD = D; fE = E;
    float kind = A.w;
    float state = C.x;
    vec2 fwd = vec2(sin(A.z), -cos(A.z));
    vec2 sid = vec2(-fwd.y, fwd.x);
    vNrm = vec3(0.0, 1.0, 0.0);

    if (position.y < 900.0) {
        // ------------------------------------------------ the draped lattice
        float a = position.y * ${(1 / HAZ_U).toFixed(8)};
        float b = position.z * ${(1 / HAZ_V).toFixed(8)};
        vec2 p;
        float cell;
        float lift = 0.0;
        if (kind > 2.5) {
            float al = mix(-MARGIN, B.w + MARGIN, a);
            float si = mix(-(B.z + MARGIN), B.z + MARGIN, b);
            p = fwd * al + sid * si;
            cell = max((B.w + 2.0 * MARGIN) * ${(1 / HAZ_U).toFixed(8)},
                       (B.z + MARGIN) * ${(2 / HAZ_V).toFixed(8)});
            // A strip you can jump swells while it bites.
            if (D.z > 1.5 && state > 1.5 && state < 2.5) {
                lift = 0.26 * (1.0 - smoothstep(0.2, 1.0, abs(si) / B.z));
            }
        } else {
            float ra = 0.0;
            float rb = B.y + MARGIN;
            float ang = a * TAU;
            if (kind > 1.5) {
                ra = max(0.0, B.x - MARGIN);
            } else if (kind > 0.5) {
                if (state > 1.5) {
                    ra = max(0.0, E.x - B.z - 3.4);
                    rb = E.x + B.z + 0.6;
                } else {
                    rb = B.y + B.z + MARGIN;
                }
            }
            float rad = mix(ra, rb, b);
            if (kind > 1.5) {
                float hw = min(PI, B.z + MARGIN / max(rad, 0.3));
                ang = A.z + mix(-hw, hw, a);
            }
            p = vec2(sin(ang), -cos(ang)) * rad;
            cell = max((rb - ra) * ${(1 / HAZ_V).toFixed(8)}, rad * ${(TAU_JS() / HAZ_U).toFixed(8)});
            // The shock front is a real swell of ground: a thing to jump.
            if (kind > 0.5 && kind < 1.5 && state > 1.5) {
                float k = (rad - E.x) / B.z;
                float settle = state > 2.5 ? C.z : 1.0;
                lift = 0.36 * exp(-k * k * 2.2) * settle * smoothstep(0.0, 1.2, E.x);
            }
        }

        vec2 w = A.xy + p;
        float h = groundFxHeight(w, cell) + 0.03 + lift;
        const float EPS = 0.7;
        float h0 = macroAt(w);
        vNrm = normalize(vec3(h0 - macroAt(w + vec2(EPS, 0.0)), EPS, h0 - macroAt(w + vec2(0.0, EPS))));
        vec3 P = vec3(w.x, h, w.y);
        vWorld = P;
        vPos = vec4(p, 0.0, 0.0);
        // Pulled toward the eye ALONG the view ray: unresolved ripples cannot
        // poke through, and the drawn edge does not move on screen the way it
        // would if the decal were simply lifted.
        vec3 ray = uCameraPos - P;
        float dist = length(ray);
        P += ray / max(dist, 1e-3) * min(0.22 + 0.022 * dist, 0.35 * dist);
        gl_Position = uViewProj * vec4(P, 1.0);
        return;
    }

    // ---------------------------------------------------------------- sprites
    float k = position.y - 1000.0;
    vec2 corner = vec2(mod(position.z, 2.0) * 2.0 - 1.0, step(1.5, position.z) * 2.0 - 1.0);
    float s1 = hh(k * 7.13 + D.w * 91.7);
    float s2 = hh(k * 3.71 + D.w * 53.1 + 11.0);
    float s3 = hh(k * 5.37 + D.w * 17.9 + 29.0);
    float s4 = hh(k * 9.91 + D.w * 37.3 + 47.0);
    bool chip = mod(k, 2.0) < 0.5;
    float tint = C.w;
    float since = D.x;
    float area = clamp((kind > 2.5 ? B.w * B.z * 0.3 : B.y) * 0.25, 0.45, 1.6);

    vec2 p = vec2(0.0);
    vec2 outw = vec2(sin(s1 * TAU), -cos(s1 * TAU));
    if (kind > 2.5) {
        float si = s2 * 2.0 - 1.0;
        p = fwd * (s1 * B.w) + sid * (si * B.z * 0.95);
        outw = sid * sign(si);
    } else if (kind > 1.5) {
        float an = A.z + (s1 * 2.0 - 1.0) * B.z * 0.96;
        outw = vec2(sin(an), -cos(an));
        p = outw * mix(B.x, B.y, sqrt(s2));
    } else if (kind < 0.5) {
        p = outw * B.y * sqrt(s2) * 0.97;
    }

    float age = 2.0;        // 0..1 alive
    float type = 1.0;       // 1 puff, 2 chip, 3 ember
    float size = 0.0;
    float up = 0.0;
    if (kind > 0.5 && kind < 1.5) {
        // Kicked up where the front was when it passed.
        float born = s2 * D.y;
        age = since < 0.0 ? 2.0 : (since - born) / (0.42 + 0.3 * s3);
        p = outw * mix(B.x, B.y, clamp(s2, 0.0, 1.0));
        if (age > 0.0 && age < 1.0) {
            p += outw * age * 0.9;
            type = chip ? 2.0 : 1.0;
            up = chip ? (2.6 * age - 2.6 * age * age) * (0.5 + s4) : 0.15 + 0.8 * age;
            size = chip ? 0.045 + 0.05 * s4 : (0.30 + 0.75 * age);
        }
    } else if (tint > 2.5) {
        // Safe ground: a few gold motes drifting up, slowly.
        if (chip && state < 2.5) {
            age = fract(uTime * (0.22 + 0.12 * s3) + s4);
            type = 3.0; up = 0.1 + 1.5 * age; size = 0.03 + 0.02 * s3;
        }
    } else if (since >= 0.0) {
        float burst = since / (chip ? 0.55 + 0.35 * s3 : 0.75 + 0.45 * s3);
        if (burst < 1.0) {
            age = burst;
            float v = 0.7 + 0.9 * s4;
            p += outw * age * v * (chip ? 1.5 : 0.7) * area;
            type = chip ? 2.0 : 1.0;
            up = chip ? 5.4 * v * area * age * (1.0 - age) : (0.1 + 1.15 * age * v) * area;
            size = chip ? 0.05 + 0.08 * s3 * s3 : (0.35 + 1.0 * sqrt(age)) * area;
        } else if (D.z > 0.5 && mod(D.z, 2.0) > 0.5 && (chip || s3 > 0.5)) {
            // A burning scar keeps breathing sparks.
            age = fract(uTime * (0.35 + 0.35 * s3) + s4);
            type = 3.0;
            up = 0.05 + (0.9 + 0.9 * s4) * age;
            p += vec2(sin(uTime * 1.7 + s1 * 20.0), cos(uTime * 1.3 + s2 * 20.0)) * 0.22 * age;
            size = 0.022 + 0.026 * s3;
        }
    }
    if (age <= 0.0 || age >= 1.0) {
        gl_Position = vec4(0.0, 0.0, 2.0, 1.0);
        vPos = vec4(0.0); vWorld = vec3(0.0);
        return;
    }
    vec3 right = normalize(vec3(uViewProj[0][0], uViewProj[1][0], uViewProj[2][0]));
    vec3 upv = normalize(cross(right, -normalize(vec3(uViewProj[0][3], uViewProj[1][3], uViewProj[2][3]))));
    if (upv.y < 0.0) { upv = -upv; }
    vec2 w = A.xy + p;
    vec3 c = vec3(w.x, macroAt(w) + up, w.y);
    float roll = s1 * 6.0 + (type > 1.5 ? age * 9.0 * (s2 - 0.5) : age * 0.6);
    vec2 rc = vec2(corner.x * cos(roll) - corner.y * sin(roll), corner.x * sin(roll) + corner.y * cos(roll));
    vec3 P = c + (right * rc.x + upv * rc.y) * size;
    vWorld = P;
    vNrm = normalize(right * rc.x * 0.6 + upv * (rc.y * 0.6 + 0.5) + (uCameraPos - c) / max(distance(uCameraPos, c), 1e-3));
    vPos = vec4(corner, age, type);
    gl_Position = uViewProj * vec4(P, 1.0);
}
`;

/** @returns {number} */
function TAU_JS() { return Math.PI * 2; }

export const fragment = /* glsl */`
#include "lib/noise"
#include "lib/shading"
#include "lib/atmosphere"
#include "lib/shadowLookup"
${HAZ_SD}
flat in vec4 fA;
flat in vec4 fB;
flat in vec4 fC;
flat in vec4 fD;
flat in vec4 fE;
in vec4 vPos;
in vec3 vWorld;
in vec3 vNrm;

uniform float uHazUnit;      // 1 / exposure
uniform float uHazPattern;   // 1 = stripes / dots as well as colour

layout(location = 0) out vec4 outColor;

vec4 acc;
/// Lay a colour OVER what is there. rgb is radiance, a is cover.
void over(vec3 c, float a) { acc = vec4(mix(acc.rgb, c, a), acc.a + (1.0 - acc.a) * a); }
/// Add light without covering.
void glow(vec3 c) { acc.rgb += c; }

/// x = distance to the nearest cell wall (0 on the crack), y = cell hash.
vec2 cracks(vec2 p) {
    vec2 ip = floor(p);
    vec2 fp = p - ip;
    float f1 = 9.0;
    float f2 = 9.0;
    float id = 0.0;
    for (int y = -1; y <= 1; y++) {
        for (int x = -1; x <= 1; x++) {
            vec2 g = vec2(float(x), float(y));
            vec2 o = hash22(ip + g);
            float d = length(g + o - fp);
            if (d < f1) { f2 = f1; f1 = d; id = o.x; }
            else if (d < f2) { f2 = d; }
        }
    }
    return vec2(f2 - f1, id);
}

vec3 hotOf(float tint) {
    if (tint < 0.5) { return vec3(1.50, 0.07, 0.06); }
    if (tint < 1.5) { return vec3(1.55, 0.17, 0.05); }
    // Not the orange of the seams in the Ash floor it is drawn on.
    if (tint < 2.5) { return vec3(1.18, 0.035, 0.02); }   // [M10 CLEAR] brighter, the film turns it pink
    return vec3(1.35, 0.86, 0.24);
}
/// What glows in the cracks: the boss's own element.
vec3 veinOf(float tint) {
    if (tint < 0.5) { return vec3(0.55, 1.00, 1.45); }
    if (tint < 1.5) { return vec3(1.45, 0.72, 0.20); }
    if (tint < 2.5) { return vec3(1.70, 0.46, 0.06); }
    return vec3(0.30, 0.72, 1.40);
}
/// The dark bed.
vec3 bedOf(float tint) {
    if (tint < 0.5) { return vec3(0.045, 0.085, 0.16); }
    if (tint < 1.5) { return vec3(0.115, 0.060, 0.026); }
    if (tint < 2.5) { return vec3(0.040, 0.014, 0.010); }
    return vec3(0.030, 0.115, 0.26);
}

void main() {
    float state = fC.x;
    float fill = fC.y;
    float live = fC.z;
    float tint = fC.w;
    float kind = fA.w;
    float since = fD.x;
    float seed = fD.w;
    bool safe = tint > 2.5;
    bool burn = mod(fD.z, 2.0) > 0.5;
    float vis = fE.y;
    vec3 hot = hotOf(tint);
    vec3 vein = veinOf(tint);
    vec3 bed = bedOf(tint) * uHazUnit;
    float U = uHazUnit;
    acc = vec4(0.0);

    // ------------------------------------------------------------- sprites
    if (vPos.w > 0.5) {
        float r2 = dot(vPos.xy, vPos.xy);
        float age = vPos.z;
        if (vPos.w < 1.5) {
            if (r2 > 1.0) { discard; }
            // Lit powder: the ground's own dust, soft and broken at the rim.
            float n = noise2(vPos.xy * 1.9 + seed * 31.0 + age * 0.7) * 0.5 + 0.5;
            float a = pow(1.0 - r2, 1.4) * smoothstep(0.12, 0.75, n + 0.35 * (1.0 - r2));
            a *= (1.0 - age) * smoothstep(0.0, 0.08, age) * 0.46;
            vec3 al = tint < 0.5 ? vec3(0.86, 0.90, 0.96)
                : (tint < 1.5 ? vec3(0.66, 0.52, 0.34) : vec3(0.20, 0.17, 0.16));
            vec3 N = normalize(vNrm);
            vec3 c = al * INV_PI * (uSunColor * wrapDiffuse(dot(N, uSunDir), 0.7) + skyIrradiance(N));
            if (tint > 1.5) { c += vein * U * 0.5 * exp(-age * 7.0); }
            over(c, a);
        } else if (vPos.w < 2.5) {
            // A chip: a hard little four-sided splinter with a lit and a dark half.
            vec2 q = abs(vPos.xy) * vec2(1.0, 1.8);
            float e = q.x + q.y;
            if (e > 1.0) { discard; }
            float side = step(0.0, vPos.x * 0.8 + vPos.y);
            vec3 al = tint < 0.5 ? vec3(0.62, 0.82, 0.96)
                : (tint < 1.5 ? vec3(0.50, 0.37, 0.22) : vec3(0.10, 0.08, 0.08));
            vec3 c = al * INV_PI * (uSunColor * mix(0.12, 0.75, side) + skyIrradiance(vec3(0.0, 1.0, 0.0)));
            if (tint > 1.5) { c += vein * U * 1.6 * (1.0 - age); }
            over(c, smoothstep(1.0, 0.85, e) * smoothstep(1.0, 0.75, age));
        } else {
            if (r2 > 1.0) { discard; }
            float core = pow(1.0 - r2, 2.5);
            float a = smoothstep(0.0, 0.15, age) * smoothstep(1.0, 0.45, age);
            glow((safe ? hot : vein) * U * 2.6 * core * a);
        }
        outColor = acc * vis;
        return;
    }

    // --------------------------------------------------------- the footprint
    vec2 p = vPos.xy;
    vec2 w = vWorld.xz;
    float d = length(p);
    float sd = hazSd(kind, p.x, p.y, fA.z, fB.x, fB.y, fB.z, fB.w, fE.x);
    bool ring = kind > 0.5 && kind < 1.5;
    float core = max(fB.x + fB.z, 1.5);
    if (ring && state < 1.5) { sd = d - core; }
    // Screen size of a metre here, from the smooth local coordinate.
    float px = max(length(dFdx(p)), length(dFdy(p)));
    float aa = px * 0.75 + 0.004;
    float inside = smoothstep(aa, -aa, sd);

    // Bearing round the shape in metres, for the notches; and the fill axis.
    float ang = atan(p.x, -p.y);
    float arc;
    float f01;
    if (kind > 2.5) {
        vec2 fw = vec2(sin(fA.z), -cos(fA.z));
        arc = dot(p, fw);
        f01 = arc / fB.w;
    } else if (kind > 1.5) {
        arc = (ang - fA.z) * fB.y;
        f01 = (d - fB.x) / max(fB.y - fB.x, 0.1);
    } else {
        float R = ring ? core : fB.y;
        float n = max(6.0, floor(TAU * R / 0.95 + 0.5));
        arc = ang / TAU * n * 0.95;
        f01 = d / R;
    }

    float grain = noise2(w * 3.1 + seed * 13.0);
    float broad = noise2(w * 0.7 + seed * 5.0);
    // Never thinner than two pixels, so a rim forty metres off still reads.
    float lw = max(0.13, 2.3 * px);

    // =========================================================== the shock ring
    if (ring && state > 1.5) {
        float fade = state > 2.5 ? live : 1.0;
        float k = (d - fE.x) / fB.z;                      // -1..1 across the front
        float streak = noise2(vec2(ang * 26.0, d * 0.55 - uTime * 1.2) + seed * 9.0) * 0.5 + 0.5;
        // Scoured ground behind the front.
        float wake = smoothstep(-5.0, -1.0, k) * step(k, -1.0 + aa);
        over(bed * 1.4, wake * (0.16 + 0.34 * streak) * fade);
        // Dark lip just ahead: the edge is legible on snow.
        over(bed * 0.5, smoothstep(0.34 / fB.z, 0.0, k - 1.0) * step(1.0, k) * 0.72 * fade);
        float body = smoothstep(1.0 + aa, 1.0 - aa, abs(k));
        float heat = smoothstep(-1.0, 0.75, k);
        over(mix(bed * 2.0, hot * U * 1.1, heat * heat), body * (0.50 + 0.45 * heat) * fade);
        float curl = smoothstep(0.35, 0.95, streak + heat * 0.55 - 0.25);
        glow(mix(hot, vec3(1.6), 0.45) * U * body * curl * heat * 0.5 * fade);
        float lead = smoothstep(lw, 0.0, abs((k - 1.0) * fB.z + lw * 0.5));
        over(mix(hot, vec3(1.9, 1.7, 1.5), 0.72) * U * 1.45, lead * fade);
        float tail = smoothstep(lw * 0.7, 0.0, abs((k + 1.0) * fB.z - lw * 0.4));
        over(hot * U * 0.9, tail * 0.7 * fade);
        if (uHazPattern > 0.5) {
            float st = step(0.5, fract(arc * 0.55));
            over(vec3(st * 2.2 * U), body * 0.75 * fade);
        }
        outColor = acc * vis;
        if (outColor.a < 0.003 && dot(acc.rgb, vec3(1.0)) < 1e-4) { discard; }
        return;
    }

    // Reach of a coming shock ring: a fine line where it dies, and faint
    // ripples walking out to it.
    if (ring) {
        float R = fB.y + fB.z;
        float reach = d - R;
        float lineR = smoothstep(lw * 0.8, 0.0, abs(reach + lw * 0.4));
        float dash = smoothstep(0.30, 0.36, abs(fract(ang / TAU * max(12.0, floor(R * 3.0))) - 0.5) + 0.14);
        over(bed, smoothstep(0.3, 0.0, abs(reach)) * 0.34 * dash);
        over(hot * U * 0.85, lineR * dash * 0.85);
        float wv = fract((d - core) / 3.0 - uTime * 0.9);
        float rip = smoothstep(0.80, 0.97, wv) * smoothstep(1.0, 0.985, wv)
                  * step(core, d) * smoothstep(0.0, -1.5, reach);
        over(bed, rip * 0.30);
        glow(hot * U * rip * 0.30 * (0.4 + 0.6 * fill));
    }

    // Cracks live inside the mark; outside it only lines and ripples are drawn.
    vec2 cr = vec2(1.0, 0.0);
    if (sd < 0.05 + aa) { cr = cracks(w * (tint < 0.5 ? 0.95 : 0.8) + vec2(grain, broad) * 0.22 + seed * 7.0); }
    float crack = smoothstep(0.055 + px * 1.2, 0.0, cr.x);
    float crackSoft = smoothstep(0.30, 0.0, cr.x);

    // ================================================================ the tell
    if (state < 1.5 || safe) {
        float urgent = smoothstep(0.72, 1.0, fill);
        float pulse = 1.0 + urgent * 0.55 * sin(uTime * 34.0);
        float appear = smoothstep(0.0, 0.10, fill);
        float sFade = state > 2.5 ? live : 1.0;
        appear *= sFade;

        // The bed: the whole footprint, from the first frame.
        // On Ash it has to put the floor's own glowing seams out first.
        float ashy = step(1.5, tint) * step(tint, 2.5);
        over(bed, inside * (safe ? 0.40 : 0.62 + 0.12 * ashy) * (0.82 + 0.18 * broad) * appear);

        // What has filled: a hard front that meets the rim exactly when it hits.
        float reachM = kind > 2.5 ? fB.w : (ring ? core : max(fB.y - fB.x, 0.1));
        float gap = (f01 - fill) * reachM;            // metres past the front
        float done = smoothstep(aa, -aa, gap) * inside;
        if (!safe) {
            over(bed * 0.8, done * 0.26 * appear);
            // Red laid over the ground, not light added to it: added to snow or sand it came out pink.
            over(hot * U * (0.42 + 0.20 * urgent), done * (0.46 + 0.20 * fill) * (0.85 + 0.3 * grain) * appear);
            // The ground gives way behind the front.
            float open = smoothstep(0.0, -1.6, gap) * done;
            over(bed * 0.35, crackSoft * open * 0.55 * appear);
            glow(vein * U * crack * open * (0.45 + 1.1 * fill) * pulse * appear);
            float edgeF = smoothstep(lw * 0.75, 0.0, abs(gap)) * inside * step(0.015, fill);
            float trail = exp(min(gap, 0.0) * 2.4) * done;
            over(hot * U * 0.8, trail * 0.40 * appear);
            over(mix(hot, vec3(1.5, 0.72, 0.14), 0.7) * U * 0.95, edgeF * 0.92 * appear);   // hot, never white
        } else {
            // Calm ground: slow rings of light breathing outward, blue on blue.
            float wv = 0.5 + 0.5 * sin((sd * 2.6) + uTime * 1.6);
            glow(vein * U * inside * (0.13 + 0.20 * wv * wv) * appear);
            glow(hot * U * exp(min(sd, 0.0) * 1.9) * inside * 0.40 * appear);
        }

        // The rim. Its outer lip is sd = 0: the tested edge.
        float back = smoothstep(0.26 + px, 0.05, abs(sd + lw * 0.5) - lw * 0.5);
        over(bed * 0.30, back * 0.80 * appear);
        float rim = smoothstep(lw * 0.5 + aa, lw * 0.5 - aa, abs(sd + lw * 0.5));
        float wear = safe ? 1.0 : 0.80 + 0.35 * grain;
        // [M10 CLEAR] at twice this strength the film turned the red edge pale pink on snow and sand
        vec3 rimC = (safe ? mix(hot, vec3(1.5), 0.18) : mix(hot, vec3(1.5, 0.62, 0.10), 0.45 * urgent)) * U;
        over(rimC * (safe ? 1.35 : 0.62 + 0.26 * fill) * wear * pulse, rim * appear);
        // Notches bitten inward from the rim, one about every metre.
        float nt = abs(fract(arc / 0.95) - 0.5) * 0.95;
        float depth = safe ? 0.0 : 0.34;
        float notch = smoothstep(0.045 + px, 0.02, abs(nt - 0.0) - 0.01)
                    * smoothstep(-depth - 0.1, -depth, sd) * step(sd, -lw);
        over(hot * U * (safe ? 1.1 : 0.6), notch * 0.8 * appear * smoothstep(0.16, 0.05, px));

        if (safe) {
            // A second, finer line inside: the calm shape is the double one.
            float in2 = smoothstep(lw * 0.3 + aa, lw * 0.3 - aa, abs(sd + 0.55));
            over(hot * U * 1.05, in2 * 0.85 * appear);
        }
        if (uHazPattern > 0.5) {
            if (safe) {
                vec2 q = fract(w * 1.25) - 0.5;
                float dotp = smoothstep(0.17 + aa, 0.17 - aa, length(q));
                over(vec3(2.4) * U, dotp * inside * 0.85 * appear);
                over(vec3(2.6) * U, rim * appear);
            } else {
                float st = smoothstep(-0.1, 0.1, sin((w.x + w.y) * 4.2 - uTime * 2.2));
                over(vec3(st * 1.9) * U, inside * (0.30 + 0.38 * done) * appear);
                over(vec3(step(0.5, fract(arc / 1.9)) * 2.8) * U, rim * appear);
            }
        }
    }

    // ================================================================= it hits
    if (!safe && state > 1.5) {
        float hold = state < 2.5 ? 1.0 : 0.0;
        // Ground that has been hit: ragged just inside the tested edge, never past it.
        float rag = sd + 0.10 + 0.16 * (grain * 0.5 + 0.5) + 0.22 * (broad * 0.5 + 0.5) * (1.0 - hold);
        float scarM = smoothstep(0.10, -0.06, rag);
        float fadeT = state < 2.5 ? 1.0 : smoothstep(0.0, burn ? 0.18 : 0.75, live);
        float cool = exp(-since * (burn ? 0.35 : 2.4));

        if (scarM * fadeT > 0.002) {
            vec3 N = normalize(vNrm);
            vec3 V = normalize(uCameraPos - vWorld);
            // Plates tilt a little, each its own way, so the sun picks them out.
            float tilt = tint < 0.5 ? 0.20 : 0.10;
            N = normalize(N + vec3(cr.y - 0.5, 0.0, fract(cr.y * 7.7) - 0.5) * tilt
                          + vec3(grain, 0.0, broad) * 0.10);
            float vd = distance(vWorld, uCameraPos);
            float sh = sunShadow(vWorld, normalize(vNrm), vd, ign(gl_FragCoord.xy) * TAU);
            float NdL = dot(N, uSunDir);
            vec3 E = INV_PI * (uSunColor * wrapDiffuse(NdL, 0.4) * sh + skyIrradiance(N));
            if (tint < 0.5) {
                // Cracked ice: a blue plate, white bruises, dark seams, sky in it.
                float bruise = smoothstep(0.1, 0.8, broad * 0.6 + 0.4 * grain + 0.35);
                vec3 ice = mix(vec3(0.20, 0.42, 0.58), vec3(0.70, 0.84, 0.92), bruise * 0.65) * E;
                float NdV = clamp(dot(N, V), 1e-3, 1.0);
                ice = mix(ice, skySpecular(reflect(-V, N), 0.12), fresnelSchlick(NdV, vec3(0.05)));
                if (NdL > 0.0) {
                    vec3 H = normalize(V + uSunDir);
                    ice += uSunColor * sh * min(distributionGGX(max(dot(N, H), 0.0), 0.22), 6.0) * 0.012 * NdL;
                }
                over(ice, scarM * 0.86 * fadeT);
                over(vec3(0.05, 0.16, 0.27) * E, scarM * crackSoft * 0.55 * fadeT);
                over(vec3(0.02, 0.07, 0.13) * E, scarM * crack * 0.9 * fadeT);
                float hair = smoothstep(0.05, 0.0, abs(noise2(w * 2.3 + cr.y * 9.0)) * 0.6);
                over(vec3(0.85, 0.93, 0.98) * E, scarM * hair * 0.45 * fadeT);
            } else if (tint < 1.5) {
                // Blown sand: wind-combed streaks away from the strike, darker
                // where the damp layer shows.
                float comb = kind > 2.5
                    ? noise2(vec2(arc * 0.5, sd * 4.0) + seed * 9.0)
                    : noise2(vec2(ang * 11.0, d * 0.5) + seed * 9.0);
                float c2 = smoothstep(-0.35, 0.55, comb + 0.35 * grain);
                over(mix(vec3(0.20, 0.13, 0.072), vec3(0.62, 0.48, 0.30), c2) * E,
                     scarM * (0.85 - 0.45 * c2) * fadeT);
                over(vec3(0.10, 0.062, 0.034) * E, scarM * crackSoft * 0.42 * fadeT);
            } else {
                // Char, with the fire still under it.
                over(mix(vec3(0.016, 0.013, 0.012), vec3(0.11, 0.095, 0.085), crackSoft * 0.2 + 0.4 * max(grain, 0.0)) * E,
                     scarM * 0.90 * fadeT);
            }
            float breathe = 0.72 + 0.28 * sin(uTime * 2.3 + cr.y * 17.0 + broad * 5.0);
            float glowAmt = burn ? 1.0 : cool;
            glow(vein * U * scarM * (crack * 1.9 + crackSoft * crackSoft * 0.42) * glowAmt * breathe * fadeT);
            if (burn) {
                // Slow heat crawling through the plates.
                float crawl = noise2(w * 1.1 + vec2(uTime * 0.35, -uTime * 0.22)) * 0.5 + 0.5;
                glow(vein * U * scarM * 0.26 * smoothstep(0.45, 0.9, crawl) * fadeT);
            }
        }
        // While it bites, or while it burns, the rim stays: that is still an edge.
        float keep = max(hold, burn ? fadeT * 0.85 : 0.0);
        if (keep > 0.01) {
            over(bed * 0.30, smoothstep(0.24 + px, 0.05, abs(sd + lw * 0.5) - lw * 0.5) * 0.72 * keep);
            float rim = smoothstep(lw * 0.5 + aa, lw * 0.5 - aa, abs(sd + lw * 0.5));
            over(hot * U * (0.75 + 0.25 * hold), rim * keep);
            glow(hot * U * exp(min(sd, 0.0) * 2.2) * inside * 0.35 * keep);
            if (uHazPattern > 0.5) {
                float st = smoothstep(-0.1, 0.1, sin((w.x + w.y) * 4.2 - uTime * 2.2));
                over(vec3(st * 1.9) * U, inside * 0.45 * keep);
            }
        }
        glow(hot * U * inside * hold * 0.22);
        // The live frame: hot, whole footprint, no soft edge. [M10 CLEAR] It was white,
        // and a strike under the rider laid a cream sheet over a third of the picture.
        float fl = since < 0.05 ? 1.0 : exp(-(since - 0.05) * 15.0);
        over(mix(vec3(1.0, 0.50, 0.14), hot, 0.55) * U * 0.50, inside * fl * 0.70);
        glow(hot * U * 0.3 * fl * smoothstep(0.5, 0.0, sd) * (1.0 - inside));
    } else if (safe && since >= 0.0) {
        glow(hot * U * inside * 0.7 * exp(-since * 5.0));
    }

    outColor = acc * vis;
    if (outColor.a < 0.003 && dot(acc.rgb, vec3(1.0)) < 1e-4) { discard; }
}
`;
