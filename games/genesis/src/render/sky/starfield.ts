// GENESIS — the night sky (CONTRACT.md §15.3): thousands of procedural stars with blackbody colours and a
// magnitude distribution (many faint, few bright), a Milky Way band with dust lanes and a bright bulge, and faint
// emission nebulae. Drawn first, at "infinity" (camera-centred, no depth writes), in HDR so it only shows when the
// exposure opens up: in space, on the night side, at dusk.
//
// (lane sky, `?nightsky=0` = as before) The band was 15 simplex-noise evaluations for EVERY pixel of every frame, under
// the ground and by day too. It is baked once into a cube (512 a face, RGBA8, square-root coded, 6 MB) and read with one
// fetch; the bake costs nothing later, so it has finer star clouds and dust than the live one could afford. Seen from
// inside the air at night the stars and the band are lifted to what a dark-adapted eye sees, twinkle toward the horizon,
// and by day, when the composite erases them anyway, they are not drawn at all.

import {
  AdditiveBlending, BackSide, BufferGeometry, Float32BufferAttribute, Group, LinearFilter, Mesh, Points, RGBAFormat,
  ShaderMaterial, SphereGeometry, UnsignedByteType, Vector3, WebGLCubeRenderTarget, type WebGLRenderer,
} from 'three';
import { Rng } from '../../sim/core/rng.ts';
import { blackbody } from '../../client/orbits.ts';
import { NOISE_GLSL } from '../shaders/noise.glsl.ts';
import { FullscreenQuad, passMaterial } from '../post/fsquad.ts';
import { perfSwitch } from '../perfswitch.ts';

export const NIGHT_SKY = perfSwitch('nightsky');

const SKY_R = 1.2e7;

const STARS_VERT = /* glsl */ `
attribute float aMag;
attribute vec3 aColor;
uniform float uPixelRatio;
uniform float uTwinkle;
uniform float uTime;
uniform float uNight;   // 0..1: seen from inside the air at night
uniform vec3 uUp;       // world-frame up at the camera
varying vec3 vColor;
varying float vBright;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99999;
  float b = pow(2.512, -aMag);
  // a dark-adapted eye: the faint ones gain most (the counts of a country sky), the bright ones keep their place
  b = mix(b, 0.9 * pow(b, 0.62) + 0.4 * b, uNight);
  // scintillation: two slow beats per star, strong near the horizon, none overhead
  float el = dot(normalize(position), uUp);
  float ph = fract(aMag * 977.13) * 6.2831853;
  b *= 1.0 + uNight * 0.45 * (1.0 - smoothstep(0.05, 0.75, el)) * sin(uTime * (3.1 + 2.0 * fract(aMag * 311.7)) + ph) * sin(uTime * 1.7 + ph * 2.0);
  vBright = b;
  vColor = aColor;
  gl_PointSize = clamp((1.6 + sqrt(b) * mix(5.5, 3.2, uNight)) * uPixelRatio, 1.0, 9.0);
}
`;
const STARS_FRAG = /* glsl */ `
uniform float uIntensity;
varying vec3 vColor;
varying float vBright;
void main() {
  vec2 d = gl_PointCoord - 0.5;
  float r2 = dot(d, d) * 4.0;
  float core = exp(-r2 * 7.0);
  float halo = exp(-r2 * 2.0) * 0.15;
  gl_FragColor = vec4(vColor * vBright * (core + halo) * uIntensity, 1.0);
}
`;

const BAND_VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_Position.z = gl_Position.w * 0.99999;
}
`;
const BAND_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uGalN;
uniform vec3 uCore;
uniform float uIntensity;
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float lat = dot(d, uGalN);
  float coreD = max(dot(d, uCore), 0.0);
  float n = fbm3(d * 3.0) * 0.5 + 0.5;
  float fine = fbm3(d * 14.0 + 3.0) * 0.5 + 0.5;
  float width = 0.13 + 0.08 * n + 0.1 * pow(coreD, 6.0);
  float band = exp(-lat * lat / (width * width));
  float bulge = pow(coreD, 10.0) * exp(-lat * lat / 0.05);
  // dust lanes: dark filaments along the plane
  float dust = smoothstep(0.45, 0.75, fbm3(d * 7.0 + vec3(5.0)) * 0.5 + 0.5) * exp(-lat * lat / 0.004);
  vec3 col = mix(vec3(0.55, 0.62, 0.85), vec3(1.0, 0.82, 0.62), clamp(coreD * 1.2, 0.0, 1.0));
  float I = band * (0.25 + 0.75 * n * fine) * (1.0 - dust * 0.85) + bulge * 1.8;
  // faint emission / reflection nebulae
  float neb1 = smoothstep(0.62, 0.9, fbm3(d * 4.0 + vec3(11.0, 2.0, 7.0)) * 0.5 + 0.5);
  float neb2 = smoothstep(0.66, 0.92, fbm3(d * 5.0 + vec3(-3.0, 8.0, 1.0)) * 0.5 + 0.5);
  vec3 neb = vec3(0.9, 0.25, 0.35) * neb1 * (0.4 + band) + vec3(0.2, 0.45, 0.9) * neb2 * 0.6;
  gl_FragColor = vec4((col * I + neb * 0.25) * uIntensity, 1.0);
}
`;

// the same sky, baked once per cube face: a richer band (star clouds, a split by the great rift, side branches of dust)
const CUBE_FRAG = /* glsl */ `
${NOISE_GLSL}
uniform vec3 uGalN;
uniform vec3 uCore;
uniform float uFace;
uniform float uSize;
float fb(vec3 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * snoise(p); p = p * 2.07 + 11.3; a *= 0.52; } return s; }
void main() {
  vec2 st = gl_FragCoord.xy / uSize * 2.0 - 1.0;
  vec3 d = uFace < 0.5 ? vec3(1.0, -st.y, -st.x) : uFace < 1.5 ? vec3(-1.0, -st.y, st.x) : uFace < 2.5 ? vec3(st.x, 1.0, st.y)
         : uFace < 3.5 ? vec3(st.x, -1.0, -st.y) : uFace < 4.5 ? vec3(st.x, -st.y, 1.0) : vec3(-st.x, -st.y, -1.0);
  d = normalize(d);
  float lat = dot(d, uGalN);
  float coreD = max(dot(d, uCore), 0.0);
  float n = fb(d * 3.0) * 0.5 + 0.5;
  float fine = fb(d * 11.0 + 3.0) * 0.5 + 0.5;
  float width = 0.12 + 0.08 * n + 0.1 * pow(coreD, 6.0);
  float band = exp(-lat * lat / (width * width));
  float bulge = pow(coreD, 10.0) * exp(-lat * lat / 0.05);
  // the rift: a ragged dark lane that wanders about the plane and branches
  float wob = 0.05 * fb(d * 2.3 + 7.0);
  float l2 = lat - wob;
  float rift = exp(-l2 * l2 / 0.0022) * smoothstep(0.34, 0.66, fb(d * 5.0 + vec3(5.0)) * 0.5 + 0.55);
  float veins = smoothstep(0.55, 0.8, fb(d * 8.0 + vec3(9.0, 1.0, 4.0)) * 0.5 + 0.5) * band;
  float dust = clamp(rift * 0.95 + veins * 0.5, 0.0, 0.95);
  vec3 col = mix(vec3(0.58, 0.66, 0.9), vec3(1.0, 0.84, 0.66), clamp(coreD * 1.2, 0.0, 1.0));
  float I = (band * (0.18 + 1.0 * n * n * (0.45 + 1.1 * fine * fine)) + bulge * 1.6) * (1.0 - dust);
  float neb1 = smoothstep(0.62, 0.9, fbm3(d * 4.0 + vec3(11.0, 2.0, 7.0)) * 0.5 + 0.5);
  float neb2 = smoothstep(0.66, 0.92, fbm3(d * 5.0 + vec3(-3.0, 8.0, 1.0)) * 0.5 + 0.5);
  vec3 neb = vec3(0.9, 0.25, 0.35) * neb1 * (0.4 + band) + vec3(0.2, 0.45, 0.9) * neb2 * 0.6;
  // half a step of noise before the eight bits, so the faint slopes do not terrace
  float dn = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + uFace) * 43758.5453) - 0.5;
  gl_FragColor = vec4(sqrt((col * I + neb * 0.22) * 0.25) + dn / 255.0, 1.0);
}
`;
const CUBE_DRAW = /* glsl */ `
uniform samplerCube tBand;
uniform float uIntensity;
varying vec3 vDir;
void main() {
  vec3 c = texture(tBand, vec3(vDir)).rgb;
  gl_FragColor = vec4(c * c * 4.0 * uIntensity, 1.0);
}
`;
const BAND_I = 0.006;

export class Starfield {
  readonly group = new Group();
  private starMat: ShaderMaterial;
  private bandMat: ShaderMaterial;
  private cube: WebGLCubeRenderTarget | null = null;
  private band: Mesh;
  private geo: BufferGeometry;
  private base: number;
  /** whether the sky was drawn this frame (probe) */
  drawn = true;

  constructor(seed = 7, base = 9000) {
    const rng = new Rng(seed);
    // (the last ones are the faint crowd of a dark country sky: drawn from the ground at night only)
    const count = NIGHT_SKY ? base + 12000 : base;
    this.base = base;
    const pos = new Float32Array(count * 3);
    const mag = new Float32Array(count);
    const col = new Float32Array(count * 3);
    const galN = new Vector3(0.18, 0.86, 0.47).normalize();
    for (let i = 0; i < count; i++) {
      // concentrate ~45 % of stars toward the galactic plane
      let x = rng.gauss(), y = rng.gauss(), z = rng.gauss();
      const v = new Vector3(x, y, z).normalize();
      if (rng.chance(0.45)) {
        const d = v.dot(galN);
        v.addScaledVector(galN, -d * 0.85).normalize();
      }
      x = v.x; y = v.y; z = v.z;
      pos[i * 3] = x * SKY_R; pos[i * 3 + 1] = y * SKY_R; pos[i * 3 + 2] = z * SKY_R;
      // magnitude: exponential number counts (many faint stars)
      const m = i < base ? -1.4 + 7.4 * Math.pow(rng.float(), 0.42) : 4.0 + 2.0 * Math.sqrt(rng.float());
      mag[i] = m;
      // temperature distribution: mostly K/M/G, some hot blue
      const t = rng.chance(0.12) ? rng.range(9000, 25000) : rng.range(3000, 7500);
      const c = blackbody(t);
      col[i * 3] = c[0]; col[i * 3 + 1] = c[1]; col[i * 3 + 2] = c[2];
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('aMag', new Float32BufferAttribute(mag, 1));
    g.setAttribute('aColor', new Float32BufferAttribute(col, 3));
    if (NIGHT_SKY) g.setDrawRange(0, base);
    this.geo = g;
    this.starMat = new ShaderMaterial({
      vertexShader: STARS_VERT, fragmentShader: STARS_FRAG,
      uniforms: { uPixelRatio: { value: 1 }, uTwinkle: { value: 0 }, uIntensity: { value: 0.2 }, uTime: { value: 0 }, uNight: { value: 0 }, uUp: { value: new Vector3(0, 1, 0) } },
      // opaque queue (drawn first by renderOrder) with additive blending: everything else draws over the sky
      depthTest: false, depthWrite: false, blending: AdditiveBlending, transparent: false,
    });
    const pts = new Points(g, this.starMat);
    pts.frustumCulled = false;
    pts.renderOrder = -999;
    this.bandMat = new ShaderMaterial({
      vertexShader: BAND_VERT, fragmentShader: BAND_FRAG,
      uniforms: { uGalN: { value: galN }, uCore: { value: new Vector3(0.9, -0.2, -0.38).normalize() }, uIntensity: { value: BAND_I } },
      side: BackSide, depthTest: false, depthWrite: false,
    });
    const band = new Mesh(new SphereGeometry(SKY_R * 1.05, 64, 32), this.bandMat);
    band.frustumCulled = false;
    band.renderOrder = -1000;
    this.band = band;
    this.group.add(band, pts);
  }

  /** bake the band's cube (once, before the scene is drawn) */
  private bake(r: WebGLRenderer, fsq: FullscreenQuad): void {
    const size = 512;
    const rt = new WebGLCubeRenderTarget(size, { type: UnsignedByteType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false, generateMipmaps: false });
    rt.texture.name = 'milkyway';
    const u = this.bandMat.uniforms;
    const m = passMaterial(CUBE_FRAG, { uGalN: u.uGalN, uCore: u.uCore, uFace: { value: 0 }, uSize: { value: size } });
    const prev = r.getRenderTarget();
    for (let f = 0; f < 6; f++) { m.uniforms.uFace.value = f; fsq.render(r, m, rt, f); }
    r.setRenderTarget(prev);
    m.dispose();
    this.cube = rt;
    const old = this.bandMat;
    this.bandMat = new ShaderMaterial({
      vertexShader: BAND_VERT, fragmentShader: CUBE_DRAW, side: BackSide, depthTest: false, depthWrite: false,
      uniforms: { tBand: { value: rt.texture }, uIntensity: { value: BAND_I } },
    });
    this.band.material = this.bandMat;
    old.dispose();
  }

  /**
   * each frame before the scene. `inAir` 0..1: the camera is inside the air; `el` the sine of the sun's elevation there;
   * `lit` false while an eclipse darkens the day (then the stars come out).
   */
  update(r: WebGLRenderer, fsq: FullscreenQuad, time: number, up: Vector3, inAir: number, el: number, lit = true): void {
    if (!NIGHT_SKY) return;
    this.drawn = this.group.visible = !(lit && inAir >= 1 && el > 0.15);
    if (!this.drawn) return;
    if (!this.cube) this.bake(r, fsq);
    const n = Math.min(1, Math.max(0, (-0.02 - el) / 0.2)) * inAir;
    const u = this.starMat.uniforms;
    this.geo.setDrawRange(0, n > 0.05 ? Infinity : this.base);
    u.uTime.value = time % 3600;
    u.uNight.value = n;
    u.uIntensity.value = 0.2;
    (u.uUp.value as Vector3).copy(up);
    this.bandMat.uniforms.uIntensity.value = BAND_I * (1 + 0.9 * n);
  }

  setPixelRatio(pr: number): void {
    this.starMat.uniforms.uPixelRatio.value = pr;
  }
}
