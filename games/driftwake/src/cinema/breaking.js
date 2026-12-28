/**
 * THE BREAKING [M8 SCENES]: what the opening shows of the old world. Light
 * standing up from the seven anchor-stones, the seam that opened over the
 * horizon, and two lands tearing away through it, each still wearing its own
 * landmark: the Sand's gate, the Ash's furnace.
 *
 * Built once, hidden, and thrown away after the opening has played.
 */
import * as THREE from "three";
import { S } from "../core/settings.js";
import { shader } from "../core/glsl.js";
import { emissionGain } from "../shaders/worldact.glsl.js";
import { rngSeed, rngNext } from "../core/rng.js";

const BEAMS = 7;

const landVertex = /* glsl */`
#include "lib/atmosphere"
in vec3 position;
in vec3 normal;
in vec3 aKind;             // top cover, wound glow, land
uniform vec4 uAt[2];       // x, y, z, scale
uniform vec4 uRot[2];      // quaternion
out vec3 vWorld;
out vec3 vNormal;
out vec3 vKind;
out vec3 vLocal;
vec3 turn(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
void main() {
    int i = int(aKind.z + 0.5);
    vec3 w = turn(uRot[i], position) * uAt[i].w + uAt[i].xyz;
    vWorld = w; vNormal = turn(uRot[i], normal); vKind = aKind; vLocal = position;
    gl_Position = uAt[i].w > 0.0 ? uViewProj * vec4(w, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const landFragment = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
uniform float uGain;
uniform float uHeat;
in vec3 vWorld;
in vec3 vNormal;
in vec3 vKind;
in vec3 vLocal;
layout(location = 0) out vec4 outColor;
void main() {
    vec3 N = normalize(vNormal);
    float ash = step(0.5, vKind.z);
    float g = noise3(vLocal * 0.09) * 0.6 + noise3(vLocal * 0.31) * 0.4;
    float strata = 0.5 + 0.5 * sin(vLocal.y * 0.55 + g * 5.0);
    vec3 rock = mix(mix(vec3(0.13, 0.075, 0.045), vec3(0.25, 0.155, 0.09), strata), mix(vec3(0.018, 0.015, 0.017), vec3(0.05, 0.04, 0.04), strata), ash);
    vec3 cover = mix(vec3(0.52, 0.36, 0.19), vec3(0.045, 0.038, 0.040), ash);
    vec3 alb = mix(rock, cover, smoothstep(0.35, 0.65, vKind.x)) * (0.75 + 0.5 * g);
    float sun = clamp(dot(N, uSunDir), 0.0, 1.0);
    vec3 col = alb * INV_PI * (uSunColor * sun + skyIrradiance(N));
    // The torn underside is still bleeding light.
    float vein = 1.0 - smoothstep(0.0, 0.045, abs(noise3(vLocal * vec3(0.10, 0.040, 0.10) + 3.0) - 0.5));
    vein *= 0.4 + 0.6 * noise3(vLocal * 0.05 + 9.0);
    vec3 hot = mix(vec3(1.0, 0.72, 0.30), vec3(1.0, 0.30, 0.10), ash);
    float wound = vKind.y * (0.03 + 1.5 * vein) * uHeat;
    vec3 v = normalize(vWorld - uCameraPos);
    // Hung closer than their size suggests, so the haze is thinned to match.
    float t = pow(aerialTransmittance(uCameraPos, vWorld, uFog.x, uFog.y, uFog.z), uFog.w * 0.22);
    t = max(t, 0.62);
    col = mix(aerialInscatterSky(v, uSunDir, uSunColor, 0.4), col, t);
    outColor = vec4(col + hot * wound * uGain * t, 1.0);
}
`;

const lightVertex = /* glsl */`
#include "lib/atmosphere"
in vec3 position;          // across -1..1, up 0..1, index (7 = the seam)
uniform vec4 uBeam[${BEAMS}];   // x, y, z, strength
uniform vec4 uSeam;             // x, y, z, open 0..1
uniform vec4 uSeam2;            // right x, right z, height m, flash
out vec3 vS;
out vec3 vWorld;
out float vK;
void main() {
    int i = int(position.z + 0.5);
    vec3 P;
    if (i < ${BEAMS}) {
        vec4 b = uBeam[i];
        vec3 to = b.xyz - uCameraPos;
        vec3 r = normalize(vec3(-to.z, 0.0, to.x));
        float d = length(to.xz);
        P = b.xyz + r * position.x * max(6.0, d * 0.022) + vec3(0.0, position.y * 460.0 - 2.0, 0.0);
        vK = b.w;
    } else {
        P = uSeam.xyz + vec3(uSeam2.x, 0.0, uSeam2.y) * position.x * uSeam2.z * 0.35 + vec3(0.0, (position.y - 0.12) * uSeam2.z, 0.0);
        vK = uSeam.w;
    }
    vS = position; vWorld = P;
    gl_Position = vK > 0.001 ? uViewProj * vec4(P, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

const lightFragment = /* glsl */`
#include "lib/atmosphere"
#include "lib/noise"
uniform float uGain;
uniform float uClock;
uniform vec4 uSeam2;
in vec3 vS;
in vec3 vWorld;
in float vK;
layout(location = 0) out vec4 outColor;
void main() {
    float x = vS.x, y = vS.y;
    vec3 c; float a;
    if (vS.z < ${BEAMS}.0 - 0.5) {
        float flow = noise2(vec2(vS.z * 9.0 + x * 1.2, y * 9.0 - uClock * 0.9)) * 0.5 + 0.5;
        float core = exp(-x * x * 90.0), halo = exp(-x * x * 5.5);
        float root = exp(-y * 22.0);
        a = (core * (0.55 + 0.45 * flow) + halo * (0.20 + 0.22 * flow + 0.45 * root)) * vK * pow(1.0 - y, 1.8);
        c = mix(vec3(0.30, 0.74, 1.0), vec3(0.92, 0.98, 1.0), core);
    } else {
        // A jagged line that opens: black Drift between two white lips.
        float j = (noise2(vec2(y * 3.1, 1.7)) * 0.34 + noise2(vec2(y * 9.0, 4.0)) * 0.13 + noise2(vec2(y * 27.0, 9.0)) * 0.04);
        float taper = smoothstep(0.0, 0.30, y) * (1.0 - smoothstep(0.55, 1.0, y));
        float w = 0.012 + 0.20 * vK * vK * taper * (0.7 + 0.6 * noise2(vec2(y * 5.0, 12.0)));
        float d = abs(x - j) - w;
        float grown = smoothstep(0.0, 0.08, vK * 1.6 - abs(y - 0.35));
        float lip = exp(-max(0.0, abs(d)) * 26.0);
        float glow = exp(-max(0.0, d) * 5.5) * 0.35;
        float inside = 1.0 - smoothstep(-0.02, 0.0, d);
        a = clamp((lip + glow) * taper + inside, 0.0, 1.0) * grown;
        c = mix(vec3(0.55, 0.86, 1.0), vec3(1.0), lip) * ((lip + glow) * taper * (1.0 + uSeam2.w * 2.0));
        // What is behind the world: near black, and other lights a long way down.
        float st = pow(max(0.0, noise2(vec2(x * 95.0, y * 150.0))), 7.0) * 9.0;
        float haze = noise2(vec2(x * 7.0 + 3.0, y * 5.0 - uClock * 0.08)) * 0.5 + 0.5;
        c = mix(c, vec3(0.010, 0.016, 0.045) + vec3(0.05, 0.09, 0.20) * haze * haze + st * vec3(0.7, 0.9, 1.0), inside) * grown;
        outColor = vec4(c * uGain, a);
        return;
    }
    outColor = vec4(c * a * uGain, a * 0.35);
}
`;

export class Breaking {
    /** @param {{scene:any, sky:any, meshChar:any}} d */
    constructor(d) {
        this.d = d;
        this.clock = 0;
        this._gain = { value: 1 }; this._clock = { value: 0 }; this._heat = { value: 1 };
        this.at = [new THREE.Vector4(0, 0, 0, 0), new THREE.Vector4(0, 0, 0, 0)];
        this.rot = [new THREE.Quaternion(), new THREE.Quaternion()];
        this.beam = Array.from({ length: BEAMS }, () => new THREE.Vector4());
        this.seam = new THREE.Vector4(); this.seam2 = new THREE.Vector4(1, 0, 600, 0);
        const base = Object.assign({}, d.meshChar.globals, d.sky.uniforms, { uGain: this._gain, uClock: this._clock });
        const land = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(landVertex), fragmentShader: shader(landFragment),
            uniforms: Object.assign({}, base, { uAt: { value: this.at }, uRot: { value: this.rot }, uHeat: this._heat }),
            side: THREE.DoubleSide,
        });
        const light = new THREE.RawShaderMaterial({
            glslVersion: THREE.GLSL3, vertexShader: shader(lightVertex), fragmentShader: shader(lightFragment),
            uniforms: Object.assign({}, base, { uBeam: { value: this.beam }, uSeam: { value: this.seam }, uSeam2: { value: this.seam2 } }),
            side: THREE.DoubleSide, transparent: true, depthWrite: false, premultipliedAlpha: true, blending: THREE.NormalBlending,
        });
        const add = (g, m, o) => {
            const x = new THREE.Mesh(g, m);
            x.frustumCulled = false; x.matrixAutoUpdate = false; x.renderOrder = o; x.name = "breaking"; x.raycast = () => {};
            d.scene.add(x);
            return x;
        };
        this.meshes = [add(landGeometry(), land, 1), add(lightGeometry(), light, 2)];
    }

    /** Something real on screen for the warm-up draw. */
    seed(x, y, z) {
        this.at[0].set(x, y, z, 0.01); this.at[1].set(x, y, z, 0.01);
        this.beam[0].set(x, y, z, 0.01); this.seam.set(x, y, z, 0.01);
    }

    show(on) { for (const m of this.meshes) m.visible = on; }
    quiet() { for (const b of this.beam) b.w = 0; this.seam.w = 0; this.at[0].w = this.at[1].w = 0; }

    step(dt) {
        this.clock += dt;
        this._clock.value = this.clock;
        this._gain.value = emissionGain(0.8, S);
    }

    dispose() {
        for (const m of this.meshes) { this.d.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
    }
}

function lightGeometry() {
    const p = [], idx = [];
    const strip = (k, cols, rows) => {
        const at = p.length / 3;
        for (let j = 0; j <= rows; j++) for (let i = 0; i <= cols; i++) p.push(i / cols * 2 - 1, j / rows, k);
        for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
            const a = at + j * (cols + 1) + i, b = a + cols + 1;
            idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
    };
    for (let k = 0; k < BEAMS; k++) strip(k, 1, 6);
    strip(BEAMS, 2, 8);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(p), 3));
    g.setIndex(idx);
    return g;
}

/** Two torn lands in one buffer. Units: metres at scale 1, about 200 across. */
function landGeometry() {
    const P = [], K = [], idx = [];
    const seed = new Uint32Array([rngSeed(7, 31, 5, 11)]);
    const rnd = (k) => rngNext(seed, k);
    const ph = Array.from({ length: 12 }, () => rnd(0) * 6.283);
    const rough = (a, r, s) => Math.sin(a * 3 + ph[s]) * 0.13 + Math.sin(a * 7 + ph[s + 1]) * 0.08 + Math.sin(a * 13 + r * 0.05 + ph[s + 2]) * 0.05 + Math.sin(a * 29 + ph[s + 3]) * 0.03;
    const RINGS = 34, SEG = 88;
    for (let L = 0; L < 2; L++) {
        const at = P.length / 3, s = L * 4;
        for (let side = 0; side < 2; side++) {
            for (let j = 0; j <= RINGS; j++) for (let i = 0; i <= SEG; i++) {
                const f = j / RINGS, a = (i % SEG) / SEG * Math.PI * 2;
                const R = 100 * (1 + rough(a, 0, s)), r = R * f;
                const x = Math.cos(a) * r, z = Math.sin(a) * r * 0.72;
                const hill = Math.sin(x * 0.055 + ph[8]) * 5 + Math.sin(z * 0.08 + x * 0.03 + ph[9]) * 4 + Math.sin(x * 0.19 + z * 0.13) * 1.4;
                let y, cover = 0, wound = 0;
                if (side === 0) {
                    y = hill * (1 - f * f * 0.4) - Math.pow(f, 6) * 7;
                    if (L === 1) { const c = Math.exp(-((x + 18) * (x + 18) + z * z) / 900); y += c * 58 - Math.exp(-((x + 18) * (x + 18) + z * z) / 90) * 26; }
                    cover = 1 - Math.pow(f, 10);
                    wound = Math.pow(f, 24) * 0.6 + (L === 1 ? Math.exp(-((x + 18) * (x + 18) + z * z) / 60) * 1.6 : 0);
                } else {
                    // Hanging roots of rock, deepest under the middle.
                    const spike = Math.pow(Math.abs(Math.sin(a * 1.5 + ph[10] + f * 2) * Math.sin(x * 0.045 + ph[11 - L]) + 0.3 * Math.sin(z * 0.13 + x * 0.17)), 1.2);
                    const step = Math.round((1 - f) * 7) / 7, body = (1 - f) * 0.55 + step * 0.45;
                    y = -7 * Math.pow(f, 6) - Math.pow(body, 0.8) * (46 + 66 * spike) - Math.sin(x * 0.4 + a * 9) * 2.2 * (1 - f * f);
                    wound = 0.25 + 0.75 * (1 - f) + Math.pow(f, 18);
                }
                P.push(x, y, z); K.push(cover, wound, L);
            }
        }
        const W = SEG + 1, N = (RINGS + 1) * W;
        for (let side = 0; side < 2; side++) for (let j = 0; j < RINGS; j++) for (let i = 0; i < SEG; i++) {
            const a = at + side * N + j * W + i, b = a + W;
            if (side === 0) idx.push(a, b, a + 1, a + 1, b, b + 1); else idx.push(a, a + 1, b, a + 1, b + 1, b);
        }
        // The Sand keeps its gate: two leaning pillars and what is left of the arch.
        if (L === 0) {
            pillar(P, K, idx, -13, -2, 5.5, 52, 0.07, L, ph);
            pillar(P, K, idx, 15, 1, 6.0, 44, -0.05, L, ph);
            for (let k = 0; k < 7; k++) {
                const t = k / 8, an = Math.PI * (1 - t);
                block(P, K, idx, 1 + Math.cos(an) * 15.5, 45 + Math.sin(an) * 13, 0, 4.6, 5.5, 3.8, an + Math.PI / 2, L);
            }
        } else for (let k = 0; k < 9; k++) {
            const a = k * 0.7 + ph[k], r = 40 + rnd(0) * 42;
            pillar(P, K, idx, Math.cos(a) * r, Math.sin(a) * r * 0.68, 2 + rnd(0) * 2.6, 10 + rnd(0) * 20, 0.1 * Math.sin(k * 3), L, ph);
        }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
    g.setAttribute("aKind", new THREE.BufferAttribute(new Float32Array(K), 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
}

function pillar(P, K, idx, x, z, r, h, lean, L, ph) {
    const at = P.length / 3, S0 = 9, H = 9;
    for (let j = 0; j <= H; j++) for (let i = 0; i <= S0; i++) {
        const t = j / H, a = (i % S0) / S0 * Math.PI * 2;
        const q = r * (1.15 - 0.35 * t) * (1 + 0.12 * Math.sin(a * 2 + j * 1.7 + ph[j]));
        P.push(x + Math.cos(a) * q + lean * t * h, -6 + t * (h + 6) + (j === H ? Math.sin(a * 2 + 1) * 3 : 0), z + Math.sin(a) * q);
        K.push(0.1, j < 1 ? 0.5 : 0.02, L);
    }
    for (let j = 0; j < H; j++) for (let i = 0; i < S0; i++) {
        const a = at + j * (S0 + 1) + i, b = a + S0 + 1;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
}

function block(P, K, idx, x, y, z, w, h, d, turn, L) {
    const at = P.length / 3, c = Math.cos(turn), s = Math.sin(turn);
    const F = [[0, 1, 3, 2], [5, 4, 6, 7], [4, 0, 2, 6], [1, 5, 7, 3], [2, 3, 7, 6], [4, 5, 1, 0]];
    const V = [];
    for (let i = 0; i < 8; i++) {
        const u = (i & 1 ? 1 : -1) * w * (i & 2 ? 0.86 : 1), v = (i & 2 ? 1 : -1) * h * 0.5, q = (i & 4 ? 1 : -1) * d;
        V.push([x + u * c - v * s, y + u * s + v * c, z + q]);
    }
    for (const f of F) {
        const b = P.length / 3;
        for (const i of f) { P.push(...V[i]); K.push(0.1, 0.05, L); }
        idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    return at;
}
