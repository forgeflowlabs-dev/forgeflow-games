/**
 * Crater Kings — AAA Stylized 3D Open-World Renderer, PBR Normal-Mapped Biomes, Custom GLSL Water/Lava,
 * Supply Drop Crates & Multi-Stage Explosion/Spark/Shockwave VFX (`runtime/3d/world_view.js`).
 */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

import { FrameProf, NOOP_PROF } from "./ffg_frameprof.js";
import { StormFX } from "./ck_storm_fx.js";
import { createTankRig, createProjectileMesh } from "./tank_factory.js";
import { getArena } from "../data/arenas.js";
import { getWeapon } from "../data/weapons.js";
import { traceLaunchPreview3D, MAX_FUEL_MOVE, shortestAngleRad } from "../sim/match_sim.js";
import { clamp, lerp, mulberry32, hashSeed } from "../sim/prng.js";

const QUALITY_TIERS = Object.freeze({
  low:  Object.freeze({ dpr: 1.0,  shadows: false, shadowRes: 512,  bloom: false, fxaa: false, rockPerHit: 8,  dustPerHit: 10, sparkPerHit: 16, bgCliffs: 28, props: 30, motes: 60 }),
  med:  Object.freeze({ dpr: 1.35, shadows: true,  shadowRes: 1024, bloom: true,  fxaa: false, rockPerHit: 18, dustPerHit: 22, sparkPerHit: 38, bgCliffs: 48, props: 64, motes: 140 }),
  high: Object.freeze({ dpr: 1.5,  shadows: true,  shadowRes: 1024, bloom: true,  fxaa: true,  rockPerHit: 30, dustPerHit: 34, sparkPerHit: 64, bgCliffs: 68, props: 92, motes: 220 }),
});

export const CAMERA_PRESETS = Object.freeze({
  chase:    Object.freeze({ id: "chase",    label: "CHASE 3D",     fov: 55 }),
  tactical: Object.freeze({ id: "tactical", label: "TACTICAL MAP", fov: 48 }),
  gunner:   Object.freeze({ id: "gunner",   label: "SNIPER SIGHT", fov: 32 }),
});
const PRESET_ORDER = ["chase", "tactical", "gunner"];
const TACTICAL_MAX_HORIZ_RADIUS = 185;
// Adaptive quality thresholds (mean frame time over a 4s window): drop a tier above ~40fps-equivalent 25ms,
// climb back only after three consecutive windows under 14.5ms (~69fps) and at most after two drops.
const AUTO_QUALITY_DOWN_MS = 25;
const AUTO_QUALITY_UP_MS = 14.5;
function initialAutoTier() {
  try {
    const coarse = window.matchMedia && window.matchMedia("(pointer: coarse)").matches;
    const small = Math.min(window.innerWidth, window.innerHeight) < 500;
    const lowMem = navigator.deviceMemory != null && navigator.deviceMemory <= 4;
    if (coarse && (small || lowMem)) return "low";
    if (coarse || lowMem) return "med";
  } catch (e) {}
  return "high";
}

const MAX_ROCK_PARTICLES = 320;
const MAX_DUST_PARTICLES = 480;
const MAX_SPARK_PARTICLES = 420;
const MAX_CASING_PARTICLES = 24;
const MAX_RING_FX = 24;
const MAX_DOME_FX = 16;
const MAX_FLASH_FX = 24;
const MAX_TREAD_DECALS = 360;
const MAX_SCORCH_DECALS = 64;
const EXPLOSION_LIGHT_POOL = 5;

const _xAxis = new THREE.Vector3(1, 0, 0);
const _upAxis = new THREE.Vector3(0, 1, 0);
const _velDir = new THREE.Vector3();
const _tmpColor = new THREE.Color();

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / Math.max(1e-5, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Unit-sized (≈1 wide, 1 tall, centred at origin) eroded rock formation for the distant 360° ring.
 * Desert/volcanic: stepped mesa with wobbly radius, ledges and a slightly domed cap. Snow: jagged peak.
 * Vertex colours carry strata (lighter bands, darker base) so instancing still gets visual variety.
 */
function buildErodedMesaGeometry(biome, rng) {
  const isPeak = biome === "snow";
  const radial = 28;
  const rows = 14;
  const geo = isPeak
    ? new THREE.ConeGeometry(1.05, 1.25, radial, rows, false)
    : new THREE.CylinderGeometry(0.56, 0.96, 1.0, radial, rows, false);
  const pos = geo.attributes.position;
  const height = isPeak ? 1.25 : 1.0;
  const phases = [rng() * 6.283, rng() * 6.283, rng() * 6.283];
  const cols = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    const v = y / height + 0.5; // 0 bottom .. 1 top
    if (r > 1e-4) {
      const a = Math.atan2(z, x);
      // Low-frequency lobes + higher-frequency gullies, stronger near the base (talus) than at the cap.
      let wob = 0.09 * Math.sin(a * 3 + phases[0]) + 0.05 * Math.sin(a * 7 + phases[1] + v * 2.0) + 0.025 * Math.sin(a * 17 + phases[2]);
      if (!isPeak) {
        // Terraces: pull the wall in a little just under each ledge.
        const ledge = Math.abs(Math.sin(v * Math.PI * 3.0));
        wob -= (1 - ledge) * 0.04;
      }
      const k = 1 + wob * (isPeak ? 1.4 : 1.0);
      pos.setX(i, x * k);
      pos.setZ(i, z * k);
    } else if (!isPeak && v > 0.99) {
      pos.setY(i, y + 0.02); // gently domed cap centre
    }
    const band = 0.5 + 0.5 * Math.sin(v * 19.0 + Math.sin(Math.atan2(z, x) * 2.0) * 0.6);
    const base = isPeak ? lerp(0.78, 1.06, v) : lerp(0.62, 1.0, Math.min(1, v * 1.4));
    const shade = base * (isPeak ? 1.0 : lerp(0.88, 1.1, band));
    const snowCap = isPeak ? smoothstep(0.62, 0.8, v) * 0.35 : 0;
    cols[i * 3] = Math.min(1.25, shade + snowCap);
    cols[i * 3 + 1] = Math.min(1.25, shade + snowCap);
    cols[i * 3 + 2] = Math.min(1.25, shade + snowCap);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Sculpted Weathered Natural Stone Arch Geometry (wide buttress piers, craggy eroded span & layered strata vertex colors)
 * replacing smooth geometric TorusGeometry pipe rings on the outer horizon.
 */
function buildWeatheredArchGeometry(biome, rng) {
  const geo = new THREE.TorusGeometry(26, 4.4, 12, 34, Math.PI);
  const pos = geo.attributes.position;
  const cols = new Float32Array(pos.count * 3);
  const p0 = rng() * 6.283;
  const p1 = rng() * 6.283;
  const p2 = rng() * 6.283;
  const isSnow = biome === "snow";

  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const archAng = Math.atan2(Math.max(0, y), x); // 0 .. PI along arch span
    const cx = Math.cos(archAng) * 26;
    const cy = Math.sin(archAng) * 26;
    const rx = x - cx;
    const ry = y - cy;
    const rz = z;
    const tubeAng = Math.atan2(rz, rx * Math.cos(archAng) + ry * Math.sin(archAng));

    // Wide flared sandstone/basalt buttress bases tapering into a chiseled keystone span at the crown
    const crownT = Math.sin(archAng);
    const thickness = lerp(1.55, 0.76, Math.pow(crownT, 0.8));
    const flatTop = ry > 0 ? 0.78 : 1.08;
    const crag =
      1.0 +
      0.14 * Math.sin(archAng * 7.0 + p0) +
      0.1 * Math.sin(tubeAng * 3.0 + archAng * 5.0 + p1) +
      0.06 * Math.cos(tubeAng * 5.0 - archAng * 11.0 + p2);

    const nx = cx + rx * thickness * crag;
    const ny = cy + ry * thickness * flatTop * crag;
    const nz = rz * lerp(1.45, 0.85, crownT) * crag;
    pos.setXYZ(i, nx, ny, nz);

    const hNorm = clamp((ny + 4.0) / 31.0, 0, 1);
    const strata = 0.5 + 0.5 * Math.sin(ny * 0.68 + Math.sin(nx * 0.12) * 1.1);
    let shade = lerp(0.66, 1.06, hNorm) * lerp(0.86, 1.12, strata);
    const snowDust = isSnow && ry > 0 ? smoothstep(0.35, 0.85, crownT) * 0.28 : 0;
    cols[i * 3] = Math.min(1.25, shade + snowDust);
    cols[i * 3 + 1] = Math.min(1.25, shade + snowDust);
    cols[i * 3 + 2] = Math.min(1.25, shade + snowDust);
  }
  geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tileable 2D Value Noise + 4-Octave Isotropic FBM (eliminates 1D corduroy stripes completely!).
 */
function hash2Tile(ix, iy, period) {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function noise2Tile(x, y, period) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2Tile(ix, iy, period);
  const b = hash2Tile(ix + 1, iy, period);
  const c = hash2Tile(ix, iy + 1, period);
  const d = hash2Tile(ix + 1, iy + 1, period);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

let _terrainTexBundle = null;
function getTerrainTextures() {
  if (_terrainTexBundle) return _terrainTexBundle;

  const N = 512;
  const hField = new Float32Array(N * N);
  const albData = new Uint8Array(N * N * 4);
  const normData = new Uint8Array(N * N * 4);

  for (let y = 0; y < N; y++) {
    const v = y / N;
    for (let x = 0; x < N; x++) {
      const u = x / N;
      // Isotropic 4-octave 2D FBM + fine mineral grain
      const n1 = noise2Tile(u * 8, v * 8, 8);
      const n2 = noise2Tile(u * 16, v * 16, 16);
      const n3 = noise2Tile(u * 32, v * 32, 32);
      const n4 = noise2Tile(u * 64, v * 64, 64);
      const grain = hash2Tile(x, y, N);

      // Ridge-folded rock micro-crevices (`1 - |2n - 1|`)
      const ridge = 1.0 - Math.abs(2.0 * n2 - 1.0);
      const h = n1 * 0.42 + ridge * 0.28 + n3 * 0.18 + n4 * 0.08 + grain * 0.04;
      hField[y * N + x] = h;

      // Neutral high-frequency albedo modulation (`0.84 .. 1.08`) so vertex biome colors stay vibrant & clean!
      const shade = Math.round(clamp(206 + (h - 0.5) * 68 + (grain - 0.5) * 16, 165, 252));
      const p = (y * N + x) * 4;
      albData[p] = shade;
      albData[p + 1] = shade - 2;
      albData[p + 2] = shade - 5;
      albData[p + 3] = 255;
    }
  }

  // Convert heightfield to crisp Tangent-Space RGB Normal Map!
  const strength = 4.2;
  for (let y = 0; y < N; y++) {
    const ym = (y - 1 + N) % N;
    const yp = (y + 1) % N;
    for (let x = 0; x < N; x++) {
      const xm = (x - 1 + N) % N;
      const xp = (x + 1) % N;
      const dx = (hField[y * N + xp] - hField[y * N + xm]) * strength;
      const dy = (hField[yp * N + x] - hField[ym * N + x]) * strength;
      let nx = -dx;
      let ny = dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      const p = (y * N + x) * 4;
      normData[p] = Math.round(((nx / len) * 0.5 + 0.5) * 255);
      normData[p + 1] = Math.round(((ny / len) * 0.5 + 0.5) * 255);
      normData[p + 2] = Math.round(((nz / len) * 0.5 + 0.5) * 255);
      normData[p + 3] = 255;
    }
  }

  const albedo = new THREE.DataTexture(albData, N, N, THREE.RGBAFormat);
  albedo.wrapS = albedo.wrapT = THREE.RepeatWrapping;
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.needsUpdate = true;

  const normalMap = new THREE.DataTexture(normData, N, N, THREE.RGBAFormat);
  normalMap.wrapS = normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.needsUpdate = true;

  _terrainTexBundle = { albedo, normalMap };
  return _terrainTexBundle;
}

function makeSkyEquirect(topHex, horizonHex, biome = "desert") {
  const c = document.createElement("canvas");
  c.width = 1024;
  c.height = 512;
  const g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 0, 512);
  if (biome === "snow") {
    grad.addColorStop(0.0, "#081c3a");
    grad.addColorStop(0.32, "#1f568a");
    grad.addColorStop(0.48, "#9bd2f5");
    grad.addColorStop(0.54, "#e0f2fe");
    grad.addColorStop(0.72, "#3b526b");
    grad.addColorStop(1.0, "#0f172a");
  } else if (biome === "volcanic") {
    grad.addColorStop(0.0, "#0c0a1d");
    grad.addColorStop(0.34, "#3b1c32");
    grad.addColorStop(0.49, "#e05328");
    grad.addColorStop(0.55, "#ffb066");
    grad.addColorStop(0.72, "#291218");
    grad.addColorStop(1.0, "#09060c");
  } else {
    grad.addColorStop(0.0, "#0b284a");
    grad.addColorStop(0.34, "#245d8c");
    grad.addColorStop(0.48, horizonHex);
    grad.addColorStop(0.54, "#ffe2a8");
    grad.addColorStop(0.72, "#5c3324");
    grad.addColorStop(1.0, "#120c10");
  }
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 512);

  // Soft layered atmospheric clouds
  let s = 0x2468ace1;
  const rnd = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 48; i++) {
    const cx = rnd() * 1024;
    const cy = 55 + rnd() * 175;
    const rw = 85 + rnd() * 185;
    const rh = 7 + rnd() * 20;
    const cg = g.createRadialGradient(cx, cy, 2, cx, cy, rw);
    cg.addColorStop(0, biome === "volcanic" ? "rgba(255,165,115,0.28)" : "rgba(255,250,242,0.36)");
    cg.addColorStop(1, "rgba(255,220,190,0)");
    g.fillStyle = cg;
    g.save();
    g.translate(cx, cy);
    g.scale(1, rh / rw);
    g.beginPath();
    g.arc(0, 0, rw, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }

  // Blazing sun disc & warm corona
  const sun = g.createRadialGradient(740, 208, 5, 740, 208, 175);
  sun.addColorStop(0, "rgba(255,255,245,1)");
  sun.addColorStop(0.2, biome === "snow" ? "rgba(224,242,254,0.65)" : "rgba(255,214,135,0.62)");
  sun.addColorStop(1, "rgba(255,150,80,0)");
  g.fillStyle = sun;
  g.fillRect(550, 30, 380, 360);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

let _softCircleTex = null;
function makeSoftCircleTexture() {
  if (_softCircleTex) return _softCircleTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 64;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(32, 32, 1, 32, 32, 30);
  grd.addColorStop(0.0, "rgba(255,255,255,1)");
  grd.addColorStop(0.38, "rgba(255,250,240,0.82)");
  grd.addColorStop(0.75, "rgba(255,240,220,0.25)");
  grd.addColorStop(1.0, "rgba(255,240,220,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  _softCircleTex = t;
  return t;
}

let _treadDecalTex = null;
function makeTreadDecalTexture() {
  if (_treadDecalTex) return _treadDecalTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 128, 128);
  // Twin tank track ladder cleats along X (at Y=22..44 and Y=84..106)
  for (const bandY of [20, 84]) {
    g.fillStyle = "rgba(18, 16, 15, 0.42)";
    g.fillRect(8, bandY, 112, 24);
    g.fillStyle = "rgba(8, 8, 10, 0.72)";
    for (let x = 12; x < 114; x += 18) {
      g.fillRect(x, bandY + 2, 10, 20);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _treadDecalTex = tex;
  return tex;
}

let _scorchDecalTex = null;
function makeScorchDecalTexture() {
  if (_scorchDecalTex) return _scorchDecalTex;
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const g = c.getContext("2d");
  const grd = g.createRadialGradient(64, 64, 4, 64, 64, 62);
  grd.addColorStop(0.0, "rgba(10, 8, 8, 0.88)");
  grd.addColorStop(0.45, "rgba(22, 16, 14, 0.62)");
  grd.addColorStop(0.78, "rgba(35, 24, 18, 0.22)");
  grd.addColorStop(1.0, "rgba(0, 0, 0, 0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  // Radial soot ejecta streaks
  g.strokeStyle = "rgba(12, 9, 8, 0.45)";
  g.lineWidth = 2.2;
  for (let i = 0; i < 22; i++) {
    const a = (i / 22) * Math.PI * 2 + (i % 3) * 0.11;
    const r1 = 36 + (i % 4) * 7;
    g.beginPath();
    g.moveTo(64 + Math.cos(a) * 10, 64 + Math.sin(a) * 10);
    g.lineTo(64 + Math.cos(a) * r1, 64 + Math.sin(a) * r1);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  _scorchDecalTex = tex;
  return tex;
}

/**
 * Custom GLSL Animated Oasis Water / Glacier Ice / Volcanic Magma Shader!
 */
function createFluidMaterial(biome) {
  const mode = biome === "volcanic" ? 2.0 : biome === "snow" ? 1.0 : 0.0;
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uMode: { value: mode },
      uSunDir: { value: new THREE.Vector3(0.55, 0.72, 0.42).normalize() },
    },
    vertexShader: `
      attribute float aDepth;
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vDepth;
      uniform float uTime;
      uniform float uMode;
      void main() {
        vUv = uv;
        vDepth = aDepth;
        vec3 p = position;
        float wave = sin(p.x * 0.22 + uTime * 1.8) * cos(p.z * 0.24 - uTime * 1.4) * (uMode > 0.5 && uMode < 1.5 ? 0.02 : 0.09);
        p.y += wave;
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      varying vec3 vWorldPos;
      varying vec2 vUv;
      varying float vDepth;
      uniform float uTime;
      uniform float uMode;
      uniform vec3 uSunDir;

      float h21(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }
      float vnoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), u.x),
                   mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), u.x), u.y);
      }

      void main() {
        vec2 p = vWorldPos.xz;
        if (uMode > 1.5) {
          // Cohesive volcanic magma veins with dark cooled obsidian crust on shallow shelves (eliminates noisy centre specks!)
          float n1 = vnoise(p * 0.11 + vec2(uTime * 0.11, -uTime * 0.08));
          float n2 = vnoise(p * 0.24 - vec2(uTime * 0.15, uTime * 0.12));
          float flow = n1 * 0.68 + n2 * 0.32;
          float deepPool = smoothstep(0.28, 0.85, vDepth);
          float crack = smoothstep(0.44, 0.74, flow) * deepPool;
          vec3 crust = vec3(0.11, 0.05, 0.05);
          vec3 emberRim = vec3(0.72, 0.16, 0.02);
          vec3 lavaCore = mix(vec3(0.96, 0.26, 0.03), vec3(1.0, 0.84, 0.24), smoothstep(0.35, 0.88, crack));
          vec3 col = mix(crust, mix(emberRim, lavaCore, smoothstep(0.12, 0.55, crack)), smoothstep(0.08, 0.52, crack + deepPool * 0.28));
          float edgeM = smoothstep(0.03, 0.26, vDepth);
          gl_FragColor = vec4(col, 0.94 * edgeM);
          return;
        }

        // Animated dual-wave normal for shimmering oasis water or crystalline glacier ice
        float w1 = vnoise(p * 0.42 + vec2(uTime * 0.55, uTime * 0.35));
        float w2 = vnoise(p * 0.85 - vec2(uTime * 0.45, -uTime * 0.5));
        vec3 n = normalize(vec3((w1 - 0.5) * 0.55, 1.0, (w2 - 0.5) * 0.55));
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(0.0, dot(viewDir, n)), 3.2);
        vec3 halfVec = normalize(uSunDir + viewDir);
        float spec = pow(max(0.0, dot(n, halfVec)), uMode > 0.5 ? 90.0 : 64.0);

        if (uMode > 0.5) {
          // Glacier ice sheet
          vec3 iceDeep = vec3(0.28, 0.58, 0.82);
          vec3 iceSurface = vec3(0.76, 0.92, 1.0);
          float frost = smoothstep(0.45, 0.82, w1 * 0.6 + w2 * 0.4);
          vec3 col = mix(iceDeep, iceSurface, clamp(fresnel * 0.7 + frost * 0.45, 0.0, 1.0)) + vec3(1.0) * spec * 0.75;
          col = mix(vec3(0.9, 0.96, 1.0), col, smoothstep(0.0, 0.25, vDepth));
          gl_FragColor = vec4(col, 0.88 * smoothstep(0.0, 0.12, vDepth));
        } else {
          // Turquoise desert oasis water with crisp sun glints & deep pool absorption (no washed-out overhead glare!)
          float depthT = smoothstep(0.15, 1.65, vDepth);
          vec3 deepCol = mix(vec3(0.07, 0.50, 0.58), vec3(0.02, 0.28, 0.40), depthT);
          vec3 skyRefl = vec3(0.32, 0.70, 0.88);
          float caustic = smoothstep(0.54, 0.80, w1 * 0.55 + w2 * 0.45) * 0.12;
          float overheadDamp = 1.0 - smoothstep(0.62, 0.92, viewDir.y) * 0.72;
          float glint = pow(max(0.0, dot(n, halfVec)), 145.0) * 1.1 * overheadDamp;
          vec3 col = mix(deepCol, skyRefl, clamp(fresnel * 0.78, 0.0, 0.82)) + vec3(0.18, 0.55, 0.60) * caustic + vec3(1.0, 0.94, 0.78) * glint;
          // Shallow-water turquoise tint + animated shoreline foam + smooth shore alpha
          float shallow = 1.0 - smoothstep(0.0, 0.65, vDepth);
          col = mix(col, vec3(0.28, 0.68, 0.68), shallow * 0.34);
          float foam = (1.0 - smoothstep(0.03, 0.15, vDepth)) * (0.58 + 0.42 * sin(uTime * 2.2 + (w1 + w2) * 6.0));
          col = mix(col, vec3(0.92, 0.97, 0.95), clamp(foam, 0.0, 1.0) * 0.40);
          gl_FragColor = vec4(col, mix(0.72, 0.88, smoothstep(0.0, 0.8, vDepth)) * smoothstep(0.0, 0.11, vDepth));
        }
      }
    `,
  });
}

export class WorldView3D {
  constructor(parentEl, settings = {}) {
    this.parent = parentEl;
    this._startAuto = settings.quality === "auto";
    this.quality = QUALITY_TIERS[settings.quality] ? settings.quality : this._startAuto ? initialAutoTier() : "high";
    this.autoQuality = false;
    this.reducedShake = !!settings.reducedShake;
    this.reducedFlashes = !!settings.reducedFlashes;
    this.duelFollowCam = settings.duelFollowCam !== false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.5, 1850);
    this.camera.position.set(-85, 28, -22);
    this.camera.lookAt(0, 15, 0);

    this.renderer = new THREE.WebGLRenderer({
      alpha: false,
      antialias: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.info.autoReset = false;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.parent.appendChild(this.renderer.domElement);

    const profFlag = (() => {
      try {
        return new URLSearchParams(location.search).get("prof") === "1";
      } catch (e) {
        return false;
      }
    })();
    this.prof = profFlag ? new FrameProf(this.renderer, { budget: { drawCallsMax: 260, p99Ms: 25 } }) : NOOP_PROF;

    this.frameTimesMs = [];
    this._lastRafNow = performance.now();
    this._raycaster = new THREE.Raycaster();
    this._ndcVec = new THREE.Vector2();

    this._initLights();
    this._initComposer();
    this._initFxPools();
    this._initAimHelpers();

    this.arenaId = "redrock_rift";
    this.terrainField = null;
    this.terrainMesh = null;
    this.sceneryGroup = new THREE.Group();
    this.scene.add(this.sceneryGroup);
    this.motePoints = null;
    this.oasisWater = null;
    this.fluidMat = null;

    this.tankRigs = new Map();
    this.activeProjViews = new Map();
    this.pingMarkers = new THREE.Group();
    this.scene.add(this.pingMarkers);

    this.crateGroup = new THREE.Group();
    this.scene.add(this.crateGroup);
    this.crateViews = new Map();

    this.structGroup = new THREE.Group();
    this.scene.add(this.structGroup);
    this.structViews = new Map();

    this.fireZoneGroup = new THREE.Group();
    this.scene.add(this.fireZoneGroup);
    this.activeFireZones = [];
    this._ambientVfxAccum = 0;
    this.currentWindVec = { wx: 2.0, wz: 0.5, speed: 2.1, dirDeg: 14 };
    // Canyon storm weather (cosmetic; reads the sim's pressure info). One Points draw, see ck_storm_fx.js.
    this.stormFx = new StormFX(this.scene, this.parent);
    this.stormFx.setQuality(this.quality);
    this._lightningTimer = 4.5;
    this._shockScreenAge = 99.0;
    this._lastTreadPos = new Map();

    // Corner Picture-in-Picture (PiP) Shell Impact Cam!
    this.pipCamera = new THREE.PerspectiveCamera(42, 228 / 134, 0.5, 650);
    this.pipFocus = null;

    this.cameraPresetId = "chase";
    this._savedPresetBeforeSniper = "chase";
    this.menuShowcase = false;
    this._showcaseClock = 0;
    this._showcaseNextShot = 1.8;
    this._showcaseShell = null;
    this.armoryFocusTank = false;

    this.focusSeat = 0;
    this.camChaseYaw = 0;
    this.camOrbitPitch = 0.25;
    this.camManualOrbit = false;
    this.camTacticalYaw = -Math.PI * 0.5;
    this.camTacticalPitch = 0.62;
    this.camUserPan = new THREE.Vector3(0, 0, 0);
    this.camZoomScale = 1.0;

    this.camCurPos = new THREE.Vector3(-85, 32, 0);
    this.camCurTarget = new THREE.Vector3(0, 15, 0);
    this.camFollowFocus = null;
    this.shakeAmp = 0;
    this.shakeTime = 0;
    this._tracerAnimPhase = 0;

    // Wheel adjusts cannon launch power (`±5%` per notch) unless Alt is held for camera zoom!
    this.onWheelPowerDelta = null;

    this.applyQuality(this._startAuto ? "auto" : this.quality);
    this._bindCameraInput();
    this._resize();
    this._onResize = () => this._resize();
    window.addEventListener("resize", this._onResize);
  }

  setMenuShowcase(active, armoryFocus = false) {
    this.menuShowcase = !!active;
    this.armoryFocusTank = !!armoryFocus;
    if (!active && this._showcaseShell) {
      this.removeProjectileView("menu_demo_shell");
      this._showcaseShell = null;
    }
  }

  setFocusSeat(seat, alignToAimYawDeg = null) {
    this.focusSeat = seat ?? 0;
    if (alignToAimYawDeg != null) {
      this.camChaseYaw = (alignToAimYawDeg * Math.PI) / 180;
      this.camManualOrbit = false;
    }
  }

  toggleSniperSight() {
    if (this.cameraPresetId === "gunner") {
      return this.cycleCameraPreset(this._savedPresetBeforeSniper || "chase");
    }
    this._savedPresetBeforeSniper = this.cameraPresetId;
    return this.cycleCameraPreset("gunner");
  }

  cycleCameraPreset(presetId = null) {
    if (presetId && CAMERA_PRESETS[presetId]) {
      this.cameraPresetId = presetId;
    } else {
      const idx = PRESET_ORDER.indexOf(this.cameraPresetId);
      this.cameraPresetId = PRESET_ORDER[(idx + 1) % PRESET_ORDER.length];
    }
    const p = CAMERA_PRESETS[this.cameraPresetId];
    this.camera.fov = p.fov;
    this.camera.updateProjectionMatrix();
    this.camManualOrbit = false;
    return p;
  }

  getCameraPreset() {
    return CAMERA_PRESETS[this.cameraPresetId] || CAMERA_PRESETS.chase;
  }

  getCameraPlanarBasis() {
    const fx = this.camCurTarget.x - this.camCurPos.x;
    const fz = this.camCurTarget.z - this.camCurPos.z;
    const len = Math.hypot(fx, fz) || 1;
    const fwdX = fx / len;
    const fwdZ = fz / len;
    return { fwdX, fwdZ, rightX: -fwdZ, rightZ: fwdX };
  }

  _initLights() {
    this.hemiLight = new THREE.HemisphereLight(0x8ed0ff, 0x4a2b1d, 1.02);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe4b8, 2.45);
    this.sunLight.position.set(84, 118, 66);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.left = -168;
    this.sunLight.shadow.camera.right = 168;
    this.sunLight.shadow.camera.top = 168;
    this.sunLight.shadow.camera.bottom = -168;
    this.sunLight.shadow.camera.near = 12;
    this.sunLight.shadow.camera.far = 425;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.045;
    this.sunLight.shadow.camera.updateProjectionMatrix();
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    this.rimLight = new THREE.DirectionalLight(0x60b5ff, 0.8);
    this.rimLight.position.set(-88, 62, -82);
    this.scene.add(this.rimLight);

    this.blastLights = [];
    for (let i = 0; i < EXPLOSION_LIGHT_POOL; i++) {
      const pl = new THREE.PointLight(0xff8c2b, 0, 52, 1.4);
      pl.visible = true;
      pl.position.set(0, -500, 0);
      this.scene.add(pl);
      this.blastLights.push({ light: pl, life: 0, maxLife: 0.35, peak: 0 });
    }
  }

  _initComposer() {
    const w = Math.max(1, this.parent.clientWidth || window.innerWidth);
    const h = Math.max(1, this.parent.clientHeight || window.innerHeight);
    this.composer = new EffectComposer(this.renderer);

    // Hardware Scene DepthTextures on RenderTarget1 & RenderTarget2 for Screen-Space Crevice SSAO!
    this._dummyDepthTex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat);
    this._dummyDepthTex.needsUpdate = true;
    this.sceneDepthTex1 = new THREE.DepthTexture(w, h);
    this.sceneDepthTex1.type = THREE.UnsignedShortType;
    this.sceneDepthTex2 = new THREE.DepthTexture(w, h);
    this.sceneDepthTex2.type = THREE.UnsignedShortType;
    this.composer.renderTarget1.depthTexture = this.sceneDepthTex1;
    this.composer.renderTarget2.depthTexture = this.sceneDepthTex2;

    this.renderPass = new RenderPass(this.scene, this.camera);
    this.composer.addPass(this.renderPass);

    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.42, 0.46, 0.84);
    this.composer.addPass(this.bloomPass);

    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.fxaaPass = new ShaderPass(FXAAShader);
    this.fxaaPass.material.uniforms.resolution.value.set(1 / w, 1 / h);
    this.composer.addPass(this.fxaaPass);

    // Final Screen Pass (`renderToScreen` = null FBO, zero FBO feedback loop!): SSAO + Shockwave + Color-Grade!
    this.gradePass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        tDepth: { value: this._dummyDepthTex },
        uTexel: { value: new THREE.Vector2(1 / w, 1 / h) },
        uCamNear: { value: 0.5 },
        uCamFar: { value: 1850.0 },
        uSsaoStrength: { value: 0.36 },
        uShockCenter: { value: new THREE.Vector2(0.5, 0.5) },
        uShockAge: { value: 99.0 },
        uAspect: { value: w / Math.max(1, h) },
      },
      vertexShader: `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform sampler2D tDiffuse;
        uniform sampler2D tDepth;
        uniform vec2 uTexel;
        uniform float uCamNear;
        uniform float uCamFar;
        uniform float uSsaoStrength;
        uniform vec2 uShockCenter;
        uniform float uShockAge;
        uniform float uAspect;
        varying vec2 vUv;

        float linearizeDepth(vec2 uv) {
          float z = texture2D(tDepth, uv).r;
          float ndc = z * 2.0 - 1.0;
          return (2.0 * uCamNear * uCamFar) / max(0.001, uCamFar + uCamNear - ndc * (uCamFar - uCamNear));
        }

        void main() {
          vec2 sampleUv = vUv;
          // Supersonic Radial Shockwave Screen Distortion!
          if (uShockAge < 1.0) {
            vec2 delta = sampleUv - uShockCenter;
            vec2 corr = vec2(delta.x * uAspect, delta.y);
            float dist = length(corr);
            float ringR = uShockAge * 0.54;
            float wave = exp(-pow((dist - ringR) * 28.0, 2.0)) * (1.0 - uShockAge) * 0.015;
            if (dist > 0.001) {
              sampleUv = clamp(sampleUv + normalize(delta) * wave, vec2(0.001), vec2(0.999));
            }
          }

          vec3 c = texture2D(tDiffuse, sampleUv).rgb;

          // 8-Tap Screen-Space Crevice SSAO (darkens contact seams under tank tracks, boulders & canyon cliffs!)
          if (uSsaoStrength > 0.01) {
            float dCenter = linearizeDepth(sampleUv);
            if (dCenter < uCamFar * 0.85) {
              float occ = 0.0;
              vec2 rad = uTexel * 5.0;
              float d0 = linearizeDepth(sampleUv + vec2(rad.x, 0.0));
              float d1 = linearizeDepth(sampleUv - vec2(rad.x, 0.0));
              float d2 = linearizeDepth(sampleUv + vec2(0.0, rad.y));
              float d3 = linearizeDepth(sampleUv - vec2(0.0, rad.y));
              float d4 = linearizeDepth(sampleUv + rad * 0.75);
              float d5 = linearizeDepth(sampleUv - rad * 0.75);
              float d6 = linearizeDepth(sampleUv + vec2(rad.x, -rad.y) * 0.75);
              float d7 = linearizeDepth(sampleUv + vec2(-rad.x, rad.y) * 0.75);

              float s0 = dCenter - d0; if (s0 > 0.06 && s0 < 3.6) occ += 1.0;
              float s1 = dCenter - d1; if (s1 > 0.06 && s1 < 3.6) occ += 1.0;
              float s2 = dCenter - d2; if (s2 > 0.06 && s2 < 3.6) occ += 1.0;
              float s3 = dCenter - d3; if (s3 > 0.06 && s3 < 3.6) occ += 1.0;
              float s4 = dCenter - d4; if (s4 > 0.06 && s4 < 3.6) occ += 1.0;
              float s5 = dCenter - d5; if (s5 > 0.06 && s5 < 3.6) occ += 1.0;
              float s6 = dCenter - d6; if (s6 > 0.06 && s6 < 3.6) occ += 1.0;
              float s7 = dCenter - d7; if (s7 > 0.06 && s7 < 3.6) occ += 1.0;

              float aoFactor = 1.0 - (occ / 8.0) * uSsaoStrength;
              c *= clamp(aoFactor, 0.62, 1.0);
            }
          }

          // Crisp 4-tap unsharp micro-contrast boost
          vec3 blur = 0.25 * (
            texture2D(tDiffuse, sampleUv + vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(uTexel.x, 0.0)).rgb +
            texture2D(tDiffuse, sampleUv + vec2(0.0, uTexel.y)).rgb +
            texture2D(tDiffuse, sampleUv - vec2(0.0, uTexel.y)).rgb
          );
          c = clamp(c + (c - blur) * 0.32, 0.0, 1.0);
          // Rich cinematic S-curve & subtle shadow/highlight split-tone
          c = mix(c, smoothstep(0.0, 1.0, c), 0.16);
          float luma = dot(c, vec3(0.299, 0.587, 0.114));
          c += mix(vec3(-0.01, 0.005, 0.022), vec3(0.022, 0.01, -0.01), luma);
          // Subtle cinema vignette
          vec2 d = (vUv - 0.5) * vec2(1.15, 1.0);
          float vig = clamp(1.0 - dot(d, d) * 0.34, 0.72, 1.0);
          gl_FragColor = vec4(clamp(c * vig, 0.0, 1.0), 1.0);
        }
      `,
    });
    this.composer.addPass(this.gradePass);
  }

  _initFxPools() {
    this._dummy = new THREE.Object3D();

    // 1. Tumbling 3D Rock & Wreckage Shards
    const rockGeo = new THREE.DodecahedronGeometry(0.42, 0);
    const rockMat = new THREE.MeshStandardMaterial({
      color: 0xb86b43,
      roughness: 0.82,
      metalness: 0.08,
    });
    this.rockInst = new THREE.InstancedMesh(rockGeo, rockMat, MAX_ROCK_PARTICLES);
    this.rockInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.rockInst.frustumCulled = false;
    this.rockInst.count = 0;
    this.scene.add(this.rockInst);
    this.rocks = [];

    // 2. Color-Ramped Fireball & Rolling Smoke Billboards (`instanceColor`: white-gold -> fiery orange -> dark charcoal smoke!)
    const softTex = makeSoftCircleTexture();
    const dustGeo = new THREE.PlaneGeometry(1.0, 1.0);
    const dustMat = new THREE.MeshBasicMaterial({
      map: softTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.dustInst = new THREE.InstancedMesh(dustGeo, dustMat, MAX_DUST_PARTICLES);
    this.dustInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.dustInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DUST_PARTICLES * 3), 3);
    this.dustInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.dustInst.frustumCulled = false;
    this.dustInst.count = 0;
    this.scene.add(this.dustInst);
    this.dusts = [];

    // 3. Additive Glowing Hot Sparks & Bouncing Embers (`sparkInst`)!
    const sparkGeo = new THREE.PlaneGeometry(1.0, 0.28);
    const sparkMat = new THREE.MeshBasicMaterial({
      map: softTex,
      color: 0xffffff,
      transparent: true,
      opacity: 0.95,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.sparkInst = new THREE.InstancedMesh(sparkGeo, sparkMat, MAX_SPARK_PARTICLES);
    this.sparkInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.sparkInst.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SPARK_PARTICLES * 3), 3);
    this.sparkInst.instanceColor.setUsage(THREE.DynamicDrawUsage);
    this.sparkInst.frustumCulled = false;
    this.sparkInst.count = 0;
    this.scene.add(this.sparkInst);
    this.sparks = [];

    // 4. Spinning Ejected Brass Shell Casings (`casingInst`)!
    const casingGeo = new THREE.CylinderGeometry(0.08, 0.09, 0.42, 8);
    const casingMat = new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      metalness: 0.85,
      roughness: 0.25,
    });
    this.casingInst = new THREE.InstancedMesh(casingGeo, casingMat, MAX_CASING_PARTICLES);
    this.casingInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.casingInst.frustumCulled = false;
    this.casingInst.count = 0;
    this.scene.add(this.casingInst);
    this.casings = [];

    // 5. Flat Ground Seismic Shockwave Rings
    this.ringPool = [];
    const ringGeo = new THREE.RingGeometry(0.76, 1.0, 36);
    for (let i = 0; i < MAX_RING_FX; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe2a8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(ringGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      this.scene.add(m);
      this.ringPool.push({ mesh: m, mat, age: 0, maxAge: 0.4, maxRadius: 7, active: false });
    }

    // 6. 3D Spherical Supersonic Shockwave Domes (`shockDomePool`)!
    this.shockDomePool = [];
    const domeGeo = new THREE.SphereGeometry(1.0, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.55);
    for (let i = 0; i < MAX_DOME_FX; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffedd5,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const m = new THREE.Mesh(domeGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      this.scene.add(m);
      this.shockDomePool.push({ mesh: m, mat, age: 0, maxAge: 0.34, maxRadius: 8, active: false });
    }

    // 7. Blinding Detonation Core Flashes
    this.flashPool = [];
    const flashGeo = new THREE.SphereGeometry(1.0, 16, 12);
    for (let i = 0; i < MAX_FLASH_FX; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfff7ed,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const m = new THREE.Mesh(flashGeo, mat);
      m.visible = false;
      m.frustumCulled = false;
      this.scene.add(m);
      this.flashPool.push({ mesh: m, mat, age: 0, maxAge: 0.18, maxRadius: 4.5, active: false });
    }

    // 8. Persistent 3D Tank Tread Track Decals (`treadInst`)!
    const treadGeo = new THREE.PlaneGeometry(2.1, 3.0);
    treadGeo.rotateX(-Math.PI * 0.5);
    const treadMat = new THREE.MeshBasicMaterial({
      map: makeTreadDecalTexture(),
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    this.treadInst = new THREE.InstancedMesh(treadGeo, treadMat, MAX_TREAD_DECALS);
    this.treadInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.treadInst.frustumCulled = false;
    this.treadInst.count = 0;
    this.scene.add(this.treadInst);
    this._treadCursor = 0;

    // 9. Persistent Crater Blast Scorch Decals (`scorchDecalInst`)!
    const scorchGeo = new THREE.PlaneGeometry(1.0, 1.0);
    scorchGeo.rotateX(-Math.PI * 0.5);
    const scorchMat = new THREE.MeshBasicMaterial({
      map: makeScorchDecalTexture(),
      transparent: true,
      opacity: 0.76,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.scorchDecalInst = new THREE.InstancedMesh(scorchGeo, scorchMat, MAX_SCORCH_DECALS);
    this.scorchDecalInst.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.scorchDecalInst.frustumCulled = false;
    this.scorchDecalInst.count = 0;
    this.scene.add(this.scorchDecalInst);
    this._scorchCursor = 0;
  }

  _initAimHelpers() {
    this.aimGroup = new THREE.Group();
    this.scene.add(this.aimGroup);

    // Short Fading 3D Launch Arc (`0.85s` out of muzzle — shows exact direction & elevation without landing spoiler!)
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
    arcGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(24 * 3), 3));
    this.fullArcMat = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.94,
    });
    this.fullArcLine = new THREE.Line(arcGeo, this.fullArcMat);
    this.fullArcLine.frustumCulled = false;
    this.fullArcLine.visible = false;
    this.aimGroup.add(this.fullArcLine);

    const tracerGeo = new THREE.SphereGeometry(0.28, 8, 8);
    this.arcTracerMat = new THREE.MeshBasicMaterial({
      color: 0xfef08a,
      transparent: true,
      opacity: 0.9,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.arcTracerInst = new THREE.InstancedMesh(tracerGeo, this.arcTracerMat, 8);
    this.arcTracerInst.frustumCulled = false;
    this.arcTracerInst.count = 0;
    this.aimGroup.add(this.arcTracerInst);

    const shadowGeo = new THREE.BufferGeometry().setFromPoints(new Array(24).fill(0).map(() => new THREE.Vector3()));
    this.previewGroundShadow = new THREE.Line(
      shadowGeo,
      new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 1.2, gapSize: 0.8, transparent: true, opacity: 0.36 })
    );
    this.previewGroundShadow.frustumCulled = false;
    this.previewGroundShadow.visible = false;
    this.aimGroup.add(this.previewGroundShadow);

    const fuelPts = new Array(65).fill(0).map(() => new THREE.Vector3());
    this.fuelRingLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(fuelPts),
      new THREE.LineBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.25 })
    );
    this.fuelRingLine.frustumCulled = false;
    this.fuelRingLine.visible = false;
    this.aimGroup.add(this.fuelRingLine);

    const pathGeo = new THREE.BufferGeometry().setFromPoints(new Array(26).fill(0).map(() => new THREE.Vector3()));
    this.drivePathLine = new THREE.Line(
      pathGeo,
      new THREE.LineBasicMaterial({ color: 0x4ade80, transparent: true, opacity: 0.72 })
    );
    this.drivePathLine.frustumCulled = false;
    this.drivePathLine.visible = false;
    this.aimGroup.add(this.drivePathLine);

    const activeHaloGeo = new THREE.RingGeometry(2.65, 3.05, 48);
    activeHaloGeo.rotateX(-Math.PI * 0.5);
    this.activeTankHalo = new THREE.Mesh(
      activeHaloGeo,
      new THREE.MeshBasicMaterial({ color: 0xfbbf24, side: THREE.DoubleSide, transparent: true, opacity: 0.58, depthWrite: false })
    );
    this.activeTankHalo.visible = false;
    this.aimGroup.add(this.activeTankHalo);

    // Diegetic 3D Holographic Rangefinder & Sloped Front-Armor Arc (`-18% DMG` Front Glacis Cone + Bearing Tick)!
    this.diegeticRingGroup = new THREE.Group();
    this.diegeticRingGroup.visible = false;
    const frontArcGeo = new THREE.RingGeometry(3.15, 3.62, 24, 1, -Math.PI / 6, Math.PI / 3);
    frontArcGeo.rotateX(-Math.PI * 0.5);
    this.frontArmorArc = new THREE.Mesh(
      frontArcGeo,
      new THREE.MeshBasicMaterial({
        color: 0x4ade80,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.82,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    const rearArcGeo = new THREE.RingGeometry(3.15, 3.48, 24, 1, Math.PI - Math.PI / 5.5, (Math.PI * 2) / 5.5);
    rearArcGeo.rotateX(-Math.PI * 0.5);
    this.rearVulnArc = new THREE.Mesh(
      rearArcGeo,
      new THREE.MeshBasicMaterial({
        color: 0xf87171,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.5,
        depthWrite: false,
      })
    );
    const bearingPtrGeo = new THREE.ConeGeometry(0.32, 0.95, 4);
    bearingPtrGeo.rotateZ(-Math.PI * 0.5);
    bearingPtrGeo.translate(4.15, 0.05, 0);
    this.turretBearingPtr = new THREE.Mesh(
      bearingPtrGeo,
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.92, depthWrite: false })
    );
    this.diegeticRingGroup.add(this.frontArmorArc, this.rearVulnArc, this.turretBearingPtr);
    this.aimGroup.add(this.diegeticRingGroup);

    this.allyPreviewLines = [];
    for (let i = 0; i < 2; i++) {
      const g = new THREE.BufferGeometry().setFromPoints(new Array(24).fill(0).map(() => new THREE.Vector3()));
      const l = new THREE.Line(
        g,
        new THREE.LineDashedMaterial({ color: 0x38bdf8, dashSize: 1.1, gapSize: 0.65, transparent: true, opacity: 0.72 })
      );
      l.frustumCulled = false;
      l.visible = false;
      this.aimGroup.add(l);
      this.allyPreviewLines.push(l);
    }
  }

  _bindCameraInput() {
    const dom = this.renderer.domElement;
    let mode = null;
    let lastX = 0;
    let lastY = 0;

    dom.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        const dir = Math.sign(e.deltaY);
        if (!dir) return;
        // Shift+Wheel or Alt+Wheel adjusts Launch Power; plain Mouse Wheel ALWAYS zooms camera (all the way out to full platform)!
        if ((e.shiftKey || e.altKey) && !this.menuShowcase && this.onWheelPowerDelta) {
          this.onWheelPowerDelta(-dir * 4.0);
          return;
        }
        const maxZoom = this.cameraPresetId === "tactical" ? 3.2 : 10.8;
        this.camZoomScale = clamp(this.camZoomScale * (dir > 0 ? 1.15 : 1 / 1.15), 0.38, maxZoom);
        this.onCameraViewChanged?.();
      },
      { passive: false }
    );

    let activeOrbitPointerId = null;
    const clearOrbitMode = () => {
      if (activeOrbitPointerId != null) {
        try {
          if (dom.hasPointerCapture?.(activeOrbitPointerId)) dom.releasePointerCapture(activeOrbitPointerId);
        } catch (err) {}
        activeOrbitPointerId = null;
      }
      mode = null;
    };

    dom.addEventListener("pointerdown", (e) => {
      if (e.button === 2) {
        mode = e.shiftKey ? "pan" : "orbit";
        lastX = e.clientX;
        lastY = e.clientY;
        activeOrbitPointerId = e.pointerId;
        try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      } else if (e.button === 1) {
        mode = "pan";
        lastX = e.clientX;
        lastY = e.clientY;
        activeOrbitPointerId = e.pointerId;
        try { dom.setPointerCapture(e.pointerId); } catch (err) {}
      }
    });

    window.addEventListener("pointermove", (e) => {
      if (!mode) return;
      if ((e.buttons & 6) === 0) {
        clearOrbitMode();
        return;
      }
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      if (mode === "orbit") {
        if (this.cameraPresetId === "tactical") {
          this.camTacticalYaw += dx * 0.0065;
          this.camTacticalPitch = clamp(this.camTacticalPitch + dy * 0.005, 0.18, 1.18);
        } else {
          this.camManualOrbit = true;
          this.camChaseYaw += dx * 0.0065;
          this.camOrbitPitch = clamp(this.camOrbitPitch + dy * 0.005, 0.06, 0.88);
        }
      } else {
        const basis = this.getCameraPlanarBasis();
        const panSpeed = 0.16 * Math.max(1.0, this.camZoomScale * 0.45);
        this.camUserPan.x = clamp(this.camUserPan.x - (basis.rightX * dx - basis.fwdX * dy) * panSpeed, -110, 110);
        this.camUserPan.z = clamp(this.camUserPan.z - (basis.rightZ * dx - basis.fwdZ * dy) * panSpeed, -95, 95);
      }
      this.onCameraViewChanged?.();
    });

    window.addEventListener("pointerup", (e) => {
      if (e.button === 1 || e.button === 2 || activeOrbitPointerId === e.pointerId) {
        clearOrbitMode();
      }
    });
    window.addEventListener("pointercancel", clearOrbitMode);
    window.addEventListener("blur", clearOrbitMode);
  }

  zoomByStep(steps = 1) {
    const maxZoom = this.cameraPresetId === "tactical" ? 3.2 : 10.8;
    const factor = Math.pow(1.18, steps);
    this.camZoomScale = clamp(this.camZoomScale * factor, 0.38, maxZoom);
    return this.camZoomScale;
  }

  toggleFullMapZoom() {
    const threshold = this.cameraPresetId === "tactical" ? 1.6 : 4.5;
    if (this.camZoomScale >= threshold) {
      this.camZoomScale = 1.0;
    } else {
      this.camZoomScale = this.cameraPresetId === "tactical" ? 2.25 : 8.6;
    }
    return this.camZoomScale;
  }

  isFullMapZoomed() {
    return this.cameraPresetId === "tactical" ? this.camZoomScale >= 1.6 : this.camZoomScale >= 4.5;
  }

  resetCameraOffset(aimYawDeg = null) {
    this.camUserPan.set(0, 0, 0);
    this.camZoomScale = 1.0;
    this.camOrbitPitch = 0.25;
    this.camManualOrbit = false;
    if (aimYawDeg != null) {
      this.camChaseYaw = (aimYawDeg * Math.PI) / 180;
    }
  }

  applyQuality(q) {
    if (q === "auto") {
      // Adaptive: start from a device-appropriate tier, then renderFrame steps it down/up from measured frame time.
      const wasAuto = this.autoQuality;
      this.autoQuality = true;
      if (!wasAuto) {
        this._autoWin = { sum: 0, n: 0, t0: performance.now(), goodStreak: 0, downs: 0 };
        q = initialAutoTier();
      } else {
        q = this.quality;
      }
    } else {
      this.autoQuality = false;
    }
    if (!QUALITY_TIERS[q]) q = "high";
    this.quality = q;
    if (this.stormFx) this.stormFx.setQuality(q);
    const cfg = QUALITY_TIERS[q];
    const dpr = Math.min(window.devicePixelRatio || 1, cfg.dpr);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = cfg.shadows;
    if (this.sunLight.shadow.mapSize.x !== cfg.shadowRes) {
      this.sunLight.shadow.mapSize.set(cfg.shadowRes, cfg.shadowRes);
      if (this.sunLight.shadow.map) {
        this.sunLight.shadow.map.dispose();
        this.sunLight.shadow.map = null;
      }
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.sunLight.castShadow = cfg.shadows;
    if (this.bloomPass) this.bloomPass.enabled = cfg.bloom;
    if (this.fxaaPass) this.fxaaPass.enabled = cfg.fxaa;
    this._resize();
    if (this.terrainField && this.sceneryGroup) {
      this._buildBackdropScenery(getArena(this.arenaId), this.terrainField.seed);
    }
  }

  /** Adaptive quality governor (only when the player picked AUTO). Called once per rendered frame. */
  _stepAutoQuality(rawGapMs) {
    if (!this.autoQuality || this.menuShowcase || document.hidden) return;
    const w = this._autoWin;
    if (!w) return;
    // Throttled / backgrounded frames (>=200ms) say nothing about GPU load: drop the window.
    if (rawGapMs >= 200) {
      w.sum = 0;
      w.n = 0;
      w.t0 = performance.now();
      return;
    }
    w.sum += rawGapMs;
    w.n++;
    const now = performance.now();
    if (now - w.t0 < 4000 || w.n < 60) return;
    const mean = w.sum / w.n;
    w.sum = 0;
    w.n = 0;
    w.t0 = now;
    const order = ["low", "med", "high"];
    const idx = order.indexOf(this.quality);
    let next = null;
    if (mean > AUTO_QUALITY_DOWN_MS && idx > 0) {
      next = order[idx - 1];
      w.downs++;
      w.goodStreak = 0;
    } else if (mean < AUTO_QUALITY_UP_MS && idx < 2 && w.downs < 2) {
      w.goodStreak++;
      if (w.goodStreak >= 3) {
        next = order[idx + 1];
        w.goodStreak = 0;
      }
    } else {
      w.goodStreak = 0;
    }
    if (next) {
      this.lastAutoQualityChange = { from: this.quality, to: next, meanMs: Math.round(mean * 10) / 10, at: Date.now() };
      this.applyQuality(next);
      this.autoQuality = true; // applyQuality(tier) clears the flag; AUTO stays selected
      this.frameTimesMs.length = 0;
    }
  }

  setAccessibility({ reducedShake, reducedFlashes, duelFollowCam }) {
    if (reducedShake != null) this.reducedShake = !!reducedShake;
    if (reducedFlashes != null) this.reducedFlashes = !!reducedFlashes;
    if (duelFollowCam != null) this.duelFollowCam = !!duelFollowCam;
  }

  _resize() {
    const w = Math.max(1, this.parent.clientWidth || window.innerWidth);
    const h = Math.max(1, this.parent.clientHeight || window.innerHeight);
    const dpr = this.renderer.getPixelRatio();
    const pw = Math.max(1, Math.round(w * dpr));
    const ph = Math.max(1, Math.round(h * dpr));
    this.renderer.setSize(w, h, true);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    if (this.composer) {
      this.composer.setPixelRatio(dpr);
      this.composer.setSize(w, h);
    }
    if (this.gradePass) {
      this.gradePass.material.uniforms.uTexel.value.set(1 / pw, 1 / ph);
      this.gradePass.material.uniforms.uAspect.value = w / h;
    }
    if (this.fxaaPass) {
      this.fxaaPass.material.uniforms.resolution.value.set(1 / pw, 1 / ph);
    }
  }

  /**
   * Returns exact 3D camera ray `(origin, dir, ndcX, ndcY)` through the cursor `(clientX, clientY)`
   * so moving your mouse left/right/up/down aims your tank turret & barrel directly in that 3D direction!
   */
  getScreenAimRay(clientX, clientY) {
    this.camera.updateMatrixWorld();
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndcX = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    const ndcY = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this._ndcVec.set(ndcX, ndcY);
    this._raycaster.setFromCamera(this._ndcVec, this.camera);
    const r = this._raycaster.ray;
    return {
      origin: { x: r.origin.x, y: r.origin.y, z: r.origin.z },
      dir: { x: r.direction.x, y: r.direction.y, z: r.direction.z },
      ndcX,
      ndcY,
    };
  }

  sampleCursorAimTarget(clientX, clientY, originX, originY, originZ, enemyTanks = null) {
    const ray = this.getScreenAimRay(clientX, clientY);
    const ro = ray.origin;
    const rd = ray.dir;

    let bestT = Infinity;
    let hitPt = null;

    if (Array.isArray(enemyTanks)) {
      for (let i = 0; i < enemyTanks.length; i++) {
        const t = enemyTanks[i];
        if (!t || !t.alive) continue;
        const cx = t.x;
        const cy = (t.y || 14) + 1.35 * (t.scale || 1.0);
        const cz = t.z || 0;
        if (Math.hypot(cx - originX, cz - originZ) < 3.2) continue;
        const rad = 2.65 * (t.scale || 1.0);
        const ocx = ro.x - cx;
        const ocy = ro.y - cy;
        const ocz = ro.z - cz;
        const b = ocx * rd.x + ocy * rd.y + ocz * rd.z;
        const c = ocx * ocx + ocy * ocy + ocz * ocz - rad * rad;
        const disc = b * b - c;
        if (disc >= 0) {
          const hitT = -b - Math.sqrt(disc);
          if (hitT > 1.5 && hitT < bestT) {
            bestT = hitT;
            hitPt = { x: ro.x + rd.x * hitT, y: ro.y + rd.y * hitT, z: ro.z + rd.z * hitT };
          }
        }
      }
    }

    const meshes = [];
    if (this.terrainMesh) meshes.push(this.terrainMesh);
    if (this.outerTerrainMesh) meshes.push(this.outerTerrainMesh);
    if (meshes.length > 0) {
      const hits = this._raycaster.intersectObjects(meshes, false);
      if (hits && hits.length > 0) {
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          if (h.distance >= bestT) break;
          if (Math.hypot(h.point.x - originX, h.point.z - originZ) >= 3.4) {
            bestT = h.distance;
            hitPt = { x: h.point.x, y: h.point.y, z: h.point.z };
            break;
          }
        }
      }
    }

    if (hitPt) {
      return {
        hitSurface: true,
        x: hitPt.x,
        y: hitPt.y,
        z: hitPt.z,
        rayOrigin: ro,
        rayDir: rd,
        ndcX: ray.ndcX,
        ndcY: ray.ndcY,
      };
    }

    const camDist = Math.hypot(originX - ro.x, originY - ro.y, originZ - ro.z);
    const lookDist = Math.max(96.0, camDist + 72.0);
    return {
      hitSurface: false,
      x: ro.x + rd.x * lookDist,
      y: ro.y + rd.y * lookDist,
      z: ro.z + rd.z * lookDist,
      rayOrigin: ro,
      rayDir: rd,
      ndcX: ray.ndcX,
      ndcY: ray.ndcY,
    };
  }

  screenToTerrainPoint(clientX, clientY) {
    this.camera.updateMatrixWorld();
    const rect = this.renderer.domElement.getBoundingClientRect();
    this._ndcVec.x = ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1;
    this._ndcVec.y = -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1;
    this._raycaster.setFromCamera(this._ndcVec, this.camera);

    const meshes = [];
    if (this.terrainMesh) meshes.push(this.terrainMesh);
    if (this.outerTerrainMesh) meshes.push(this.outerTerrainMesh);
    if (meshes.length > 0) {
      const hits = this._raycaster.intersectObjects(meshes, false);
      if (hits && hits.length > 0) {
        const pt = hits[0].point;
        return { x: clamp(pt.x, -94, 94), y: pt.y, z: clamp(pt.z, -82, 82), hitTerrain: true };
      }
    }

    const ray = this._raycaster.ray;
    const rawX = ray.origin.x + ray.direction.x * 95;
    const rawZ = ray.origin.z + ray.direction.z * 95;
    const sx = Math.abs(rawX) > 94 ? 94 / Math.abs(rawX) : 1;
    const sz = Math.abs(rawZ) > 82 ? 82 / Math.abs(rawZ) : 1;
    const s = Math.min(sx, sz);
    const fx = rawX * s;
    const fz = rawZ * s;
    const fy = this.terrainField ? this.terrainField.sampleHeight(fx, fz) : 14;
    return { x: fx, y: fy, z: fz, hitTerrain: false };
  }

  screenToGameplayPlane(clientX, clientY) {
    return this.screenToTerrainPoint(clientX, clientY);
  }

  worldToScreen(wx, wy, wz = 0) {
    const v = new THREE.Vector3(wx, wy, wz).project(this.camera);
    const w = this.parent.clientWidth || window.innerWidth;
    const h = this.parent.clientHeight || window.innerHeight;
    return {
      x: (v.x * 0.5 + 0.5) * w,
      y: (-v.y * 0.5 + 0.5) * h,
      visible: v.z >= -1 && v.z <= 1,
    };
  }

  async loadMatchScene(terrainField, tanks) {
    this.terrainField = terrainField;
    this.arenaId = terrainField.arenaId;
    const arena = getArena(this.arenaId);
    const biome = arena.biome || (arena.id === "basalt_caldera" ? "volcanic" : "desert");
    if (this.stormFx) {
      this._stormSimKey = "";
      this.stormFx.reset();
      this.stormFx.setBiome(biome);
    }

    const skyTex = makeSkyEquirect(arena.skyTop, arena.skyHorizon, biome);
    this.scene.background = new THREE.Color(arena.skyTop);
    if (!this.skyDome) {
      const domeGeo = new THREE.SphereGeometry(1350, 32, 20);
      const domeMat = new THREE.MeshBasicMaterial({
        map: skyTex,
        side: THREE.BackSide,
        fog: false,
        depthWrite: false,
      });
      this.skyDome = new THREE.Mesh(domeGeo, domeMat);
      this.skyDome.frustumCulled = false;
      this.skyDome.renderOrder = -100;
      this.scene.add(this.skyDome);
    } else {
      if (this.skyDome.material.map) this.skyDome.material.map.dispose();
      this.skyDome.material.map = skyTex;
      this.skyDome.material.needsUpdate = true;
    }

    this._baseFogDensity = arena.fogDensity;
    this.scene.fog = new THREE.FogExp2(arena.fogColor, arena.fogDensity);
    this.sunLight.color.set(arena.sunColor);
    this.sunLight.intensity = arena.sunIntensity;
    this.hemiLight.color.set(arena.hemiSky);
    this.hemiLight.groundColor.set(arena.hemiGround);
    this.hemiLight.intensity = arena.hemiIntensity;

    // Tint rock debris shards to match current biome!
    if (this.rockInst && this.rockInst.material) {
      this.rockInst.material.color.set(
        biome === "snow" ? "#64748b" : biome === "volcanic" ? "#332936" : "#b86b43"
      );
    }

    this._buildTerrainSlab(terrainField);
    this._buildBackdropScenery(arena, terrainField.seed);
    this._rebuildTanks(tanks);
    this.syncSupplyCrates([]);
    this.syncStructures([]);
    this.syncFireZones([]);
    this.clearProjectiles();
    if (this.treadInst) {
      this.treadInst.count = 0;
      this._treadCursor = 0;
    }
    if (this.scorchDecalInst) {
      this.scorchDecalInst.count = 0;
      this._scorchCursor = 0;
    }
    this._lastTreadPos.clear();
    this.pipFocus = null;

    const firstTank = (tanks && tanks[this.focusSeat]) || (tanks && tanks[0]);
    this.resetCameraOffset(firstTank ? firstTank.aimYawDeg : 0);
    const desired = this._computeDesiredCamera(tanks);
    this.camCurPos.copy(desired.pos);
    this.camCurTarget.copy(desired.target);
    this.camera.position.copy(this.camCurPos);
    this.camera.lookAt(this.camCurTarget);

    if (!this._warmedUp) {
      this._warmedUp = true;
      if (this.quality === "low") {
        this.renderer.render(this.scene, this.camera);
      } else {
        this.composer.render();
      }
      this.prof.resync();
    }
  }

  _buildTerrainSlab(tf) {
    if (this.terrainMesh) {
      this.scene.remove(this.terrainMesh);
      this.terrainMesh.geometry.dispose();
      this.terrainMesh.material.dispose();
      this.terrainMesh = null;
    }

    const nx = tf.nx;
    const nz = tf.nz;
    const vertCount = nx * nz;
    const positions = new Float32Array(vertCount * 3);
    const normals = new Float32Array(vertCount * 3);
    const colors = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);

    for (let iz = 0; iz < nz; iz++) {
      const z = tf.zAt(iz);
      for (let ix = 0; ix < nx; ix++) {
        const p = iz * nx + ix;
        const x = tf.xAt(ix);
        // Rotated UV tiling so terrain micro-normals never align with grid axes!
        uvs[p * 2] = (x * 0.866 - z * 0.5) * 0.055;
        uvs[p * 2 + 1] = (x * 0.5 + z * 0.866) * 0.055;
      }
    }

    const indices = new Uint32Array((nz - 1) * (nx - 1) * 6);
    let ptr = 0;
    for (let iz = 0; iz < nz - 1; iz++) {
      for (let ix = 0; ix < nx - 1; ix++) {
        const a = iz * nx + ix;
        const b = a + 1;
        const c0 = (iz + 1) * nx + ix;
        const d = c0 + 1;
        indices[ptr++] = a;
        indices[ptr++] = c0;
        indices[ptr++] = b;
        indices[ptr++] = b;
        indices[ptr++] = c0;
        indices[ptr++] = d;
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(new THREE.BufferAttribute(indices, 1));

    const { albedo, normalMap } = getTerrainTextures();
    const arena = getArena(tf.arenaId);
    const isSnow = arena.biome === "snow";
    const mat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      vertexColors: true,
      roughness: isSnow ? 0.65 : 0.8,
      metalness: 0.05,
    });

    // Triplanar World-Space Cliff Rock Projection (eliminates stretched UVs on steep cliffs & deep blast craters!)
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vTriWPos;\nvarying vec3 vTriWNorm;"
        )
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvTriWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTriWNorm = normalize(mat3(modelMatrix) * objectNormal);"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          "#include <common>\nvarying vec3 vTriWPos;\nvarying vec3 vTriWNorm;"
        )
        .replace(
          "#include <map_fragment>",
          `#ifdef USE_MAP
            vec3 triW = pow(abs(normalize(vTriWNorm)), vec3(4.0));
            triW /= max(0.0001, triW.x + triW.y + triW.z);
            vec4 texXZ = texture2D(map, vMapUv);
            vec4 texXY = texture2D(map, vTriWPos.xy * 0.065);
            vec4 texZY = texture2D(map, vTriWPos.zy * 0.065);
            vec4 sampledDiffuseColor = texZY * triW.x + texXZ * triW.y + texXY * triW.z;
            diffuseColor *= sampledDiffuseColor;
          #endif`
        );
    };
    mat.customProgramCacheKey = () => "ck_triplanar_terrain_v6";

    this.terrainMesh = new THREE.Mesh(geo, mat);
    this.terrainMesh.castShadow = true;
    this.terrainMesh.receiveShadow = true;
    this.terrainMesh.frustumCulled = false;
    this.scene.add(this.terrainMesh);

    this.updateTerrainGeometry(tf);
  }

  updateTerrainGeometry(tf = this.terrainField) {
    if (!tf || !this.terrainMesh) return;
    const arena = getArena(tf.arenaId);
    const biome = arena.biome || "desert";
    const waterY = arena.waterY ?? 10.15;
    const pal = arena.rockPalette;
    const nx = tf.nx;
    const nz = tf.nz;
    const geo = this.terrainMesh.geometry;
    const pos = geo.attributes.position.array;
    const col = geo.attributes.color.array;

    for (let iz = 0; iz < nz; iz++) {
      const z = tf.zAt(iz);
      for (let ix = 0; ix < nx; ix++) {
        const p = iz * nx + ix;
        const x = tf.xAt(ix);
        const y = tf.heights[p];
        const origH = tf.initialHeights[p];
        const scorch = tf.scorch[p];

        pos[p * 3] = x;
        pos[p * 3 + 1] = y;
        pos[p * 3 + 2] = z;

        const hx1 = tf.heights[iz * nx + Math.min(nx - 1, ix + 1)];
        const hx0 = tf.heights[iz * nx + Math.max(0, ix - 1)];
        const hz1 = tf.heights[Math.min(nz - 1, iz + 1) * nx + ix];
        const hz0 = tf.heights[Math.max(0, iz - 1) * nx + ix];
        const slope = Math.hypot(hx1 - hx0, hz1 - hz0) / (2 * tf.cellSize);

        const avgNeighbors = (hx1 + hx0 + hz1 + hz0) * 0.25;
        const cavityAo = clamp(1.0 - Math.max(0, avgNeighbors - y) * 0.16, 0.72, 1.03);

        const carvedDepth = Math.max(0, origH - y);
        const elevT = clamp((y - 11.0) / 11.5, 0, 1);
        const vf = pal.valleyFloor || pal.topSand;
        let flatR = lerp(vf[0], pal.topSand[0], elevT);
        let flatG = lerp(vf[1], pal.topSand[1], elevT);
        let flatB = lerp(vf[2], pal.topSand[2], elevT);

        // Damp wet sand / icy shore near water edge
        if (biome === "desert" && y < waterY + 0.7) {
          const wet = clamp((waterY + 0.7 - y) / 1.2, 0, 0.5);
          flatR = lerp(flatR, 0.34, wet);
          flatG = lerp(flatG, 0.36, wet);
          flatB = lerp(flatB, 0.32, wet);
        }

        // Smooth natural geological strata on cliffs & carved crater walls (no harsh stripes!)
        const strataWave = 0.5 + 0.5 * Math.sin(y * 0.42 + Math.sin(x * 0.04) * 1.4 + Math.cos(z * 0.04) * 1.4);
        const cliffR = lerp(pal.strataWarm[0], pal.strataBand[0], strataWave);
        const cliffG = lerp(pal.strataWarm[1], pal.strataBand[1], strataWave);
        const cliffB = lerp(pal.strataWarm[2], pal.strataBand[2], strataWave);

        const rockBlend = clamp(smoothstep(0.26, 0.62, slope) + smoothstep(0.15, 0.9, carvedDepth) * 0.75, 0, 1);
        let cr = lerp(flatR, cliffR, rockBlend) * cavityAo;
        let cg = lerp(flatG, cliffG, rockBlend) * cavityAo;
        let cb = lerp(flatB, cliffB, rockBlend) * cavityAo;

        if (scorch > 0.01) {
          const sAmt = clamp(scorch * 0.78, 0, 0.88);
          cr = lerp(cr, pal.scorch[0], sAmt);
          cg = lerp(cg, pal.scorch[1], sAmt);
          cb = lerp(cb, pal.scorch[2], sAmt);
          if (scorch > 0.45 && carvedDepth > 0.9) {
            const heat = clamp((scorch - 0.45) * 1.85, 0, biome === "volcanic" ? 0.9 : 0.52);
            cr = lerp(cr, 1.0, heat);
            cg = lerp(cg, 0.42, heat);
            cb = lerp(cb, 0.06, heat);
          }
        }

        col[p * 3] = cr;
        col[p * 3 + 1] = cg;
        col[p * 3 + 2] = cb;
      }
    }

    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.computeVertexNormals();
    if (tf === this.terrainField) this._updateWaterDepth();

    if (this.outerTerrainMesh && this.outerSkirtSeamPairs && this.outerSkirtSeamPairs.length) {
      const oGeo = this.outerTerrainMesh.geometry;
      const oPos = oGeo.attributes.position.array;
      const oCol = oGeo.attributes.color.array;
      let seamPosChanged = false;
      let seamColChanged = false;
      for (let i = 0; i < this.outerSkirtSeamPairs.length; i++) {
        const pair = this.outerSkirtSeamPairs[i];
        const ny = tf.heights[pair.tfIdx];
        if (Math.abs(oPos[pair.outerIdx * 3 + 1] - ny) > 1e-5) {
          oPos[pair.outerIdx * 3 + 1] = ny;
          seamPosChanged = true;
        }
        const cr = col[pair.tfIdx * 3];
        const cg = col[pair.tfIdx * 3 + 1];
        const cb = col[pair.tfIdx * 3 + 2];
        if (
          Math.abs(oCol[pair.outerIdx * 3] - cr) > 1e-4 ||
          Math.abs(oCol[pair.outerIdx * 3 + 1] - cg) > 1e-4 ||
          Math.abs(oCol[pair.outerIdx * 3 + 2] - cb) > 1e-4
        ) {
          oCol[pair.outerIdx * 3] = cr;
          oCol[pair.outerIdx * 3 + 1] = cg;
          oCol[pair.outerIdx * 3 + 2] = cb;
          seamColChanged = true;
        }
      }
      if (seamColChanged) oGeo.attributes.color.needsUpdate = true;
      if (seamPosChanged) {
        oGeo.attributes.position.needsUpdate = true;
        oGeo.computeVertexNormals();
        const iNorm = geo.attributes.normal.array;
        const oNorm = oGeo.attributes.normal.array;
        for (let i = 0; i < this.outerSkirtSeamPairs.length; i++) {
          const pair = this.outerSkirtSeamPairs[i];
          oNorm[pair.outerIdx * 3] = iNorm[pair.tfIdx * 3];
          oNorm[pair.outerIdx * 3 + 1] = iNorm[pair.tfIdx * 3 + 1];
          oNorm[pair.outerIdx * 3 + 2] = iNorm[pair.tfIdx * 3 + 2];
        }
        oGeo.attributes.normal.needsUpdate = true;
      }
    }
  }

  _updateWaterDepth() {
    const water = this.oasisWater;
    const tf = this.terrainField;
    if (!water || !tf) return;
    const pos = water.geometry.attributes.position;
    const dep = water.geometry.attributes.aDepth;
    if (!dep) return;
    const wy = water.position.y;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + water.position.x;
      const z = pos.getZ(i) + water.position.z;
      dep.array[i] = wy - tf.sampleHeight(x, z);
    }
    dep.needsUpdate = true;
  }

  _buildBackdropScenery(arena, seed) {
    while (this.sceneryGroup.children.length) {
      const ch = this.sceneryGroup.children.pop();
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (Array.isArray(ch.material)) ch.material.forEach((m) => m.dispose());
        else ch.material.dispose();
      }
    }
    this.motePoints = null;
    this.oasisWater = null;
    this.outerTerrainMesh = null;
    this.outerSkirtSeamPairs = null;

    const rng = mulberry32(hashSeed(seed, "scenery360v4:" + arena.id));
    const pal = arena.rockPalette;
    const biome = arena.biome || "desert";
    const waterY = arena.waterY ?? 10.15;
    const { albedo, normalMap } = getTerrainTextures();
    const isSnow = biome === "snow";
    const tf = this.terrainField;

    // 1. Custom GLSL Animated Oasis Water / Glacier Ice / Volcanic Magma Plane!
    // v11: ~1.5m water grid with a per-vertex depth attribute (water level minus terrain) so the shader can
    // fade / foam the shoreline; refreshed whenever craters reshape the terrain.
    const waterGeo = new THREE.PlaneGeometry(162, 140, 108, 94);
    waterGeo.rotateX(-Math.PI * 0.5);
    waterGeo.setAttribute("aDepth", new THREE.BufferAttribute(new Float32Array(waterGeo.attributes.position.count).fill(5), 1));
    this.fluidMat = createFluidMaterial(biome);
    const water = new THREE.Mesh(waterGeo, this.fluidMat);
    water.position.set(0, waterY, 0);
    this.sceneryGroup.add(water);
    this.oasisWater = water;
    this._updateWaterDepth();

    // 2. Seamless Full-Screen 1760m x 1760m 3D Outer Sand / Snow / Volcanic Terrain Skirt!
    // Stitches vertex-for-vertex to `terrainField` along `[xMin..xMax] x [zMin..zMax]` so there is ZERO
    // square grid cutoff, ZERO pedestal box, and ZERO empty off-grid void anywhere on screen at any zoom!
    const xMin = tf ? tf.xMin : -96;
    const xMax = tf ? tf.xMax : 96;
    const zMin = tf ? tf.zMin : -84;
    const zMax = tf ? tf.zMax : 84;
    const OUTER_EXTENT = 880;
    const RING_STEPS = 26;

    const sampleOuterDuneHeight = (x, z) => {
      const cx = clamp(x, xMin, xMax);
      const cz = clamp(z, zMin, zMax);
      let edgeH = tf ? tf.sampleHeight(cx, cz) : 21.0;
      const outDist = Math.hypot(x - cx, z - cz);
      if (outDist <= 1e-4) return edgeH;

      // Smoothly blur clamped perimeter height as distance grows so the 4 outer corner quadrants have zero clamp kinks!
      if (tf) {
        const sp = Math.min(26.0, outDist * 0.72);
        const hA = tf.sampleHeight(clamp(x - sp, xMin, xMax), clamp(z - sp, zMin, zMax));
        const hB = tf.sampleHeight(clamp(x + sp, xMin, xMax), clamp(z - sp, zMin, zMax));
        const hC = tf.sampleHeight(clamp(x - sp, xMin, xMax), clamp(z + sp, zMin, zMax));
        const hD = tf.sampleHeight(clamp(x + sp, xMin, xMax), clamp(z + sp, zMin, zMax));
        edgeH = edgeH * 0.36 + (hA + hB + hC + hD) * 0.16;
      }

      // C^1 smooth slope continuation across edges, tapering cleanly at the 4 corners so zero diagonal spoke ridges form!
      let slopeLift = 0;
      if (tf) {
        const cornerDist = (xMax - Math.abs(cx)) + (zMax - Math.abs(cz));
        const cornerSmooth = smoothstep(0.0, 26.0, cornerDist);
        if (cornerSmooth > 0.001) {
          const grad = tf.sampleGradient(cx, cz, 1.5);
          const tangentSlope = (grad.gx * (x - cx) + grad.gz * (z - cz)) / outDist;
          slopeLift =
            cornerSmooth *
            clamp(tangentSlope, -0.5, 0.5) *
            16.0 *
            (1.0 - Math.exp(-outDist / 16.0)) *
            Math.exp(-outDist / 58.0);
        }
      }

      const duneBase =
        18.6 +
        4.6 * Math.sin(x * 0.015 + z * 0.011) +
        3.4 * Math.cos(z * 0.021 - x * 0.013) +
        1.9 * Math.sin((x + z) * 0.036) +
        1.1 * Math.cos((x - z) * 0.062);
      const horizonRise = Math.min(34.0, Math.pow(Math.max(0, outDist - 185) / 290, 1.55) * 26.0);
      const targetH = duneBase + horizonRise;
      const t = clamp(outDist / 92.0, 0, 1);
      const smoothBlend = t * t * (3.0 - 2.0 * t);
      return lerp(edgeH + slopeLift, targetH, smoothBlend);
    };

    const xs = [];
    for (let i = RING_STEPS; i >= 1; i--) {
      const u = i / RING_STEPS;
      xs.push(xMin - Math.pow(u, 1.55) * (OUTER_EXTENT - Math.abs(xMin)));
    }
    const iX0 = xs.length;
    if (tf) {
      for (let ix = 0; ix < tf.nx; ix++) xs.push(tf.xAt(ix));
    } else {
      for (let ix = 0; ix <= 64; ix++) xs.push(lerp(xMin, xMax, ix / 64));
    }
    const iX1 = xs.length - 1;
    for (let i = 1; i <= RING_STEPS; i++) {
      const u = i / RING_STEPS;
      xs.push(xMax + Math.pow(u, 1.55) * (OUTER_EXTENT - Math.abs(xMax)));
    }

    const zs = [];
    for (let i = RING_STEPS; i >= 1; i--) {
      const u = i / RING_STEPS;
      zs.push(zMin - Math.pow(u, 1.55) * (OUTER_EXTENT - Math.abs(zMin)));
    }
    const iZ0 = zs.length;
    if (tf) {
      for (let iz = 0; iz < tf.nz; iz++) zs.push(tf.zAt(iz));
    } else {
      for (let iz = 0; iz <= 56; iz++) zs.push(lerp(zMin, zMax, iz / 56));
    }
    const iZ1 = zs.length - 1;
    for (let i = 1; i <= RING_STEPS; i++) {
      const u = i / RING_STEPS;
      zs.push(zMax + Math.pow(u, 1.55) * (OUTER_EXTENT - Math.abs(zMax)));
    }

    const gNx = xs.length;
    const gNz = zs.length;
    const oVertCount = gNx * gNz;
    const oPos = new Float32Array(oVertCount * 3);
    const oCol = new Float32Array(oVertCount * 3);
    const oUv = new Float32Array(oVertCount * 2);
    const seamPairs = [];
    const vf = pal.valleyFloor || pal.topSand;

    for (let gz = 0; gz < gNz; gz++) {
      const z = zs[gz];
      for (let gx = 0; gx < gNx; gx++) {
        const x = xs[gx];
        const p = gz * gNx + gx;
        let y;
        const onSeam =
          tf &&
          gx >= iX0 &&
          gx <= iX1 &&
          gz >= iZ0 &&
          gz <= iZ1 &&
          (gx === iX0 || gx === iX1 || gz === iZ0 || gz === iZ1);
        if (onSeam) {
          const tfIx = gx - iX0;
          const tfIz = gz - iZ0;
          const tfIdx = tfIz * tf.nx + tfIx;
          y = tf.heights[tfIdx];
          seamPairs.push({ outerIdx: p, tfIdx });
        } else {
          y = sampleOuterDuneHeight(x, z);
        }

        oPos[p * 3] = x;
        oPos[p * 3 + 1] = y;
        oPos[p * 3 + 2] = z;
        oUv[p * 2] = (x * 0.866 - z * 0.5) * 0.055;
        oUv[p * 2 + 1] = (x * 0.5 + z * 0.866) * 0.055;
      }
    }

    // Color outer terrain with the exact same sand / snow / volcanic rock strata shading as `terrainMesh`!
    for (let gz = 0; gz < gNz; gz++) {
      for (let gx = 0; gx < gNx; gx++) {
        const p = gz * gNx + gx;
        const y = oPos[p * 3 + 1];
        const gx1 = Math.min(gNx - 1, gx + 1);
        const gx0 = Math.max(0, gx - 1);
        const gz1 = Math.min(gNz - 1, gz + 1);
        const gz0 = Math.max(0, gz - 1);
        const dxSpan = Math.max(0.5, xs[gx1] - xs[gx0]);
        const dzSpan = Math.max(0.5, zs[gz1] - zs[gz0]);
        const hx1 = oPos[(gz * gNx + gx1) * 3 + 1];
        const hx0 = oPos[(gz * gNx + gx0) * 3 + 1];
        const hz1 = oPos[(gz1 * gNx + gx) * 3 + 1];
        const hz0 = oPos[(gz0 * gNx + gx) * 3 + 1];
        const slope = Math.hypot((hx1 - hx0) / dxSpan, (hz1 - hz0) / dzSpan);

        const elevT = clamp((y - 11.0) / 11.5, 0, 1);
        const flatR = lerp(vf[0], pal.topSand[0], elevT);
        const flatG = lerp(vf[1], pal.topSand[1], elevT);
        const flatB = lerp(vf[2], pal.topSand[2], elevT);

        const band = 0.5 + 0.5 * Math.sin(y * 1.15);
        const cliffR = lerp(pal.strataWarm[0], pal.strataBand[0], band);
        const cliffG = lerp(pal.strataWarm[1], pal.strataBand[1], band);
        const cliffB = lerp(pal.strataWarm[2], pal.strataBand[2], band);
        const cliffMix = clamp((slope - 0.36) * 0.9, 0, 0.92);

        oCol[p * 3] = lerp(flatR, cliffR, cliffMix);
        oCol[p * 3 + 1] = lerp(flatG, cliffG, cliffMix);
        oCol[p * 3 + 2] = lerp(flatB, cliffB, cliffMix);
      }
    }

    const oIndices = [];
    for (let gz = 0; gz < gNz - 1; gz++) {
      for (let gx = 0; gx < gNx - 1; gx++) {
        // Cut out exact inner playable slab `[iX0..iX1-1] x [iZ0..iZ1-1]` so zero triangles overlap!
        if (gx >= iX0 && gx < iX1 && gz >= iZ0 && gz < iZ1) continue;
        const a = gz * gNx + gx;
        const b = a + 1;
        const c0 = (gz + 1) * gNx + gx;
        const d = c0 + 1;
        oIndices.push(a, c0, b, b, c0, d);
      }
    }

    const oGeo = new THREE.BufferGeometry();
    oGeo.setAttribute("position", new THREE.BufferAttribute(oPos, 3));
    oGeo.setAttribute("color", new THREE.BufferAttribute(oCol, 3));
    oGeo.setAttribute("uv", new THREE.BufferAttribute(oUv, 2));
    oGeo.setIndex(oIndices);
    oGeo.computeVertexNormals();

    const oMat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap,
      normalScale: new THREE.Vector2(0.72, 0.72),
      vertexColors: true,
      roughness: isSnow ? 0.65 : 0.8,
      metalness: 0.05,
    });
    oMat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vTriWPos;\nvarying vec3 vTriWNorm;")
        .replace(
          "#include <worldpos_vertex>",
          "#include <worldpos_vertex>\nvTriWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvTriWNorm = normalize(mat3(modelMatrix) * objectNormal);"
        );
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vTriWPos;\nvarying vec3 vTriWNorm;")
        .replace(
          "#include <map_fragment>",
          `#ifdef USE_MAP
            vec3 triW = pow(abs(normalize(vTriWNorm)), vec3(4.0));
            triW /= max(0.0001, triW.x + triW.y + triW.z);
            vec4 texXZ = texture2D(map, vMapUv);
            vec4 texXY = texture2D(map, vTriWPos.xy * 0.065);
            vec4 texZY = texture2D(map, vTriWPos.zy * 0.065);
            vec4 sampledDiffuseColor = texZY * triW.x + texXZ * triW.y + texXY * triW.z;
            diffuseColor *= sampledDiffuseColor;
          #endif`
        );
    };
    oMat.customProgramCacheKey = () => "ck_triplanar_terrain_v6";

    const outerMesh = new THREE.Mesh(oGeo, oMat);
    outerMesh.receiveShadow = true;
    outerMesh.frustumCulled = false;
    this.sceneryGroup.add(outerMesh);
    this.outerTerrainMesh = outerMesh;
    this.outerSkirtSeamPairs = seamPairs;

    // Copy exact seam vertex colors & normals from `terrainMesh` so the boundary is 100% optically invisible!
    if (this.terrainMesh && seamPairs.length) {
      const iCol = this.terrainMesh.geometry.attributes.color.array;
      const iNorm = this.terrainMesh.geometry.attributes.normal.array;
      const oNorm = oGeo.attributes.normal.array;
      for (let i = 0; i < seamPairs.length; i++) {
        const pair = seamPairs[i];
        oCol[pair.outerIdx * 3] = iCol[pair.tfIdx * 3];
        oCol[pair.outerIdx * 3 + 1] = iCol[pair.tfIdx * 3 + 1];
        oCol[pair.outerIdx * 3 + 2] = iCol[pair.tfIdx * 3 + 2];
        oNorm[pair.outerIdx * 3] = iNorm[pair.tfIdx * 3];
        oNorm[pair.outerIdx * 3 + 1] = iNorm[pair.tfIdx * 3 + 1];
        oNorm[pair.outerIdx * 3 + 2] = iNorm[pair.tfIdx * 3 + 2];
      }
      oGeo.attributes.color.needsUpdate = true;
      oGeo.attributes.normal.needsUpdate = true;
    }

    // 3. Distant 360° Ring of Normal-Mapped Canyon Mesas / Alpine Peaks / Volcanic Spires (grounded on outer dunes!)
    const cliffCount = QUALITY_TIERS[this.quality].bgCliffs;
    // v11: eroded, terraced rock silhouettes instead of 7/10-sided flat-shaded prisms.
    const mesaGeo = buildErodedMesaGeometry(biome, mulberry32(hashSeed(seed, "mesa-geo:" + arena.id)));
    const mesaMat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap,
      normalScale: new THREE.Vector2(0.5, 0.5),
      color:
        biome === "snow"
          ? new THREE.Color(0.76, 0.85, 0.96)
          : new THREE.Color(pal.strataWarm[0] * 1.05, pal.strataWarm[1] * 0.98, pal.strataWarm[2] * 0.95),
      roughness: 0.84,
      vertexColors: true,
    });
    const inst = new THREE.InstancedMesh(mesaGeo, mesaMat, cliffCount);
    for (let i = 0; i < cliffCount; i++) {
      const ang = (i / cliffCount) * Math.PI * 2 + (rng() - 0.5) * 0.14;
      const ring = i % 2;
      const rad = ring === 0 ? 245 + rng() * 55 : 335 + rng() * 115;
      const x = Math.cos(ang) * rad * 1.08;
      const z = Math.sin(ang) * rad * 0.98;
      const sx = 16 + rng() * 24;
      const sy = (ring === 0 ? 46 : 78) + rng() * 42;
      const sz = 16 + rng() * 24;
      const baseH = sampleOuterDuneHeight(x, z);
      this._dummy.position.set(x, baseH - 4.0 + sy * 0.5, z);
      this._dummy.rotation.set(0, rng() * Math.PI * 2, 0);
      this._dummy.scale.set(sx, sy, sz);
      this._dummy.updateMatrix();
      inst.setMatrixAt(i, this._dummy.matrix);
    }
    inst.instanceMatrix.needsUpdate = true;
    this.sceneryGroup.add(inst);

    // 4. Sculpted Weathered Natural Stone Arches on the Outer Dunes (replaces smooth geometric torus pipes!)
    const archMat = new THREE.MeshStandardMaterial({
      map: albedo,
      normalMap,
      normalScale: new THREE.Vector2(0.55, 0.55),
      color:
        biome === "snow"
          ? new THREE.Color(0.74, 0.83, 0.94)
          : new THREE.Color(pal.strataBand[0] * 0.96, pal.strataBand[1] * 0.9, pal.strataBand[2] * 0.88),
      roughness: 0.86,
      vertexColors: true,
    });
    const archRng = mulberry32(hashSeed(seed, "arch-geo:" + arena.id));
    for (let a = 0; a < 4; a++) {
      const ang = a * Math.PI * 0.5 + 0.38;
      const ax = Math.cos(ang) * 218;
      const az = Math.sin(ang) * 198;
      const ay = sampleOuterDuneHeight(ax, az);
      const archGeo = buildWeatheredArchGeometry(biome, archRng);
      const arch = new THREE.Mesh(archGeo, archMat);
      arch.position.set(ax, ay - 2.6, az);
      arch.rotation.y = -ang + Math.PI * 0.5;
      this.sceneryGroup.add(arch);
    }

    // 5. Biome-Specific Boulders, Multi-Arm Saguaro Cacti, Snow Pines & Obsidian Spires spread naturally across dunes!
    if (this.terrainField) {
      const propCount = Math.round(QUALITY_TIERS[this.quality].props * 1.35);
      const boulderGeo = new THREE.DodecahedronGeometry(1.0, 1);
      const boulderMat = new THREE.MeshStandardMaterial({
        map: albedo,
        normalMap,
        color: biome === "snow" ? 0x64748b : biome === "volcanic" ? 0x2d2836 : 0xb45d36,
        roughness: 0.86,
        flatShading: true,
      });
      const bInst = new THREE.InstancedMesh(boulderGeo, boulderMat, propCount);
      bInst.castShadow = true;
      bInst.receiveShadow = true;

      const sampleAnyTerrainHeight = (wx, wz) =>
        wx >= xMin && wx <= xMax && wz >= zMin && wz <= zMax
          ? this.terrainField.sampleHeight(wx, wz)
          : sampleOuterDuneHeight(wx, wz);

      for (let i = 0; i < propCount; i++) {
        const edgeAng = (i / propCount) * Math.PI * 2 + (rng() - 0.5) * 0.35;
        const inOuterDunes = i % 3 !== 0;
        let bx, bz;
        if (inOuterDunes) {
          const r = 98 + Math.pow(rng(), 0.85) * 165;
          bx = Math.cos(edgeAng) * r * 1.06;
          bz = Math.sin(edgeAng) * r * 0.94;
        } else {
          bx = (rng() - 0.5) * 155;
          bz = (rng() - 0.5) * 135;
          if (arena.ffaSpawns && arena.ffaSpawns.some((sp) => Math.hypot(sp[0] - bx, sp[1] - bz) < 12.0)) {
            bx = Math.cos(edgeAng) * 125;
            bz = Math.sin(edgeAng) * 110;
          }
        }
        const by = sampleAnyTerrainHeight(bx, bz);
        const s = inOuterDunes ? 1.1 + rng() * 2.6 : 0.35 + rng() * 0.42;
        this._dummy.position.set(bx, by + s * 0.2, bz);
        this._dummy.rotation.set(rng() * 3, rng() * 3, rng() * 3);
        this._dummy.scale.set(s * 1.3, s * 0.72, s);
        this._dummy.updateMatrix();
        bInst.setMatrixAt(i, this._dummy.matrix);
      }
      bInst.instanceMatrix.needsUpdate = true;
      this.sceneryGroup.add(bInst);

      // Multi-part Flora spread across outer canyon dunes (`desert` = Saguaro Cacti, `snow` = Alpine Pines, `volcanic` = Shards)
      const floraCount = Math.floor(propCount * 0.45);
      const floraMat = new THREE.MeshStandardMaterial({
        color: biome === "volcanic" ? 0x1e1b29 : biome === "snow" ? 0x1e4638 : 0x3b6e3e,
        emissive: biome === "volcanic" ? 0xff4500 : 0x000000,
        emissiveIntensity: biome === "volcanic" ? 0.5 : 0,
        roughness: 0.78,
        flatShading: true,
      });

      const floraBake = [];
      const trunkBake = [];
      for (let i = 0; i < floraCount; i++) {
        const a = (i / floraCount) * Math.PI * 2 + rng() * 0.32;
        const r = 86 + Math.pow(rng(), 0.85) * 155;
        const fx = Math.cos(a) * r * 1.06;
        const fz = Math.sin(a) * r * 0.94;
        const fy = sampleAnyTerrainHeight(fx, fz);
        const sc = 0.85 + rng() * 0.7;

        const treeGrp = new THREE.Group();
        treeGrp.position.set(fx, fy, fz);
        treeGrp.rotation.y = rng() * Math.PI * 2;
        treeGrp.scale.setScalar(sc);

        if (biome === "snow") {
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, 1.2, 6), boulderMat);
          trunk.position.y = 0.6;
          treeGrp.add(trunk);
          for (let t = 0; t < 3; t++) {
            const cone = new THREE.Mesh(new THREE.ConeGeometry(1.35 - t * 0.3, 1.65, 7), floraMat);
            cone.position.y = 1.5 + t * 0.95;
            cone.castShadow = true;
            treeGrp.add(cone);
          }
        } else if (biome === "volcanic") {
          const shard = new THREE.Mesh(new THREE.ConeGeometry(0.55, 3.2, 5), floraMat);
          shard.position.y = 1.4;
          shard.rotation.z = (rng() - 0.5) * 0.3;
          treeGrp.add(shard);
        } else {
          // Iconic Saguaro Cactus with curved side arms!
          const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 3.0, 8), floraMat);
          trunk.position.y = 1.5;
          trunk.castShadow = true;
          treeGrp.add(trunk);
          for (const side of [-1, 1]) {
            if (rng() > 0.2) {
              const armH = 1.0 + rng() * 0.6;
              const elbow = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.55, 6), floraMat);
              elbow.rotation.z = Math.PI * 0.5;
              elbow.position.set(side * 0.34, armH, 0);
              const upArm = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.15, 0.95, 6), floraMat);
              upArm.position.set(side * 0.58, armH + 0.42, 0);
              treeGrp.add(elbow, upArm);
            }
          }
        }
        // v11 perf: bake each plant into one merged mesh per material instead of ~4 draw calls per plant
        // (desert maps had ~250 flora draw calls, doubled again by the shadow pass).
        treeGrp.updateMatrixWorld(true);
        treeGrp.traverse((ch) => {
          if (!ch.isMesh) return;
          const g = ch.geometry.index ? ch.geometry.toNonIndexed() : ch.geometry.clone();
          g.applyMatrix4(ch.matrixWorld);
          const bucket = ch.material === floraMat ? floraBake : trunkBake;
          bucket.push(g);
        });
      }
      for (const [geos, mat] of [
        [floraBake, floraMat],
        [trunkBake, boulderMat],
      ]) {
        if (!geos.length) continue;
        const merged = mergeGeometries(geos, false);
        geos.forEach((g) => g.dispose());
        if (!merged) continue;
        const bakedMesh = new THREE.Mesh(merged, mat);
        bakedMesh.castShadow = true;
        bakedMesh.receiveShadow = false;
        this.sceneryGroup.add(bakedMesh);
      }
    }

    // 6. Soft Circular Glowing Atmospheric Motes / Snowflakes / Volcanic Embers (NO square dots!)
    const moteCount = QUALITY_TIERS[this.quality].motes;
    const motePos = new Float32Array(moteCount * 3);
    for (let i = 0; i < moteCount; i++) {
      motePos[i * 3] = (rng() - 0.5) * 190;
      motePos[i * 3 + 1] = 11 + rng() * 36;
      motePos[i * 3 + 2] = (rng() - 0.5) * 165;
    }
    const moteGeo = new THREE.BufferGeometry();
    moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
    const moteMat = new THREE.PointsMaterial({
      map: makeSoftCircleTexture(),
      color: biome === "volcanic" ? 0xff7b29 : biome === "snow" ? 0xf0f9ff : 0xffe8c2,
      size: biome === "volcanic" ? 0.95 : biome === "snow" ? 0.85 : 0.72,
      transparent: true,
      opacity: biome === "volcanic" ? 0.85 : 0.58,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.motePoints = new THREE.Points(moteGeo, moteMat);
    this.sceneryGroup.add(this.motePoints);

    // 7. Volumetric-Style Atmospheric Sun God-Ray Shafts streaming across the high canyon!
    const rayColor = biome === "snow" ? 0xdbeafe : biome === "volcanic" ? 0xff7b29 : 0xffe4a8;
    const rayMat = new THREE.MeshBasicMaterial({
      color: rayColor,
      transparent: true,
      opacity: biome === "volcanic" ? 0.055 : 0.048,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    // v11: shafts fade toward both ends (vertex colour → black under additive blending) and the whole set fades
    // out as the camera climbs (renderFrame), so zoomed-out / tactical views never show hard-edged light wedges.
    this.godRayMat = rayMat;
    this.godRayBaseOpacity = rayMat.opacity;
    rayMat.vertexColors = true;
    for (let r = 0; r < 5; r++) {
      const rayGeo = new THREE.CylinderGeometry(3.5, 22 + r * 4, 155, 14, 6, true);
      const rp = rayGeo.attributes.position;
      const rc = new Float32Array(rp.count * 3);
      for (let i = 0; i < rp.count; i++) {
        const v = rp.getY(i) / 155 + 0.5; // 0 = wide bottom, 1 = narrow top
        const fade = Math.sin(Math.PI * clamp(v, 0, 1)) ** 1.6;
        rc[i * 3] = rc[i * 3 + 1] = rc[i * 3 + 2] = fade;
      }
      rayGeo.setAttribute("color", new THREE.BufferAttribute(rc, 3));
      const cone = new THREE.Mesh(rayGeo, rayMat);
      cone.position.set(52 - r * 24, 68, 42 - r * 18);
      cone.rotation.set(0.32, 0.2, 0.44);
      this.sceneryGroup.add(cone);
    }
  }

  _rebuildTanks(tanks) {
    for (const rig of this.tankRigs.values()) {
      this.scene.remove(rig.root);
    }
    this.tankRigs.clear();

    for (const t of tanks) {
      const rig = createTankRig(t);
      rig.root.scale.setScalar(1.42 * (t.scale || 1.0));
      if (this.terrainField) {
        const sup = this.terrainField.sampleTankSupport(t.x, t.z || 0, t.hullYaw || 0, t.chassis || "bastion", t.scale || 1.0);
        rig.setState({ ...t, y: sup.y, normal: sup.normal });
      } else {
        rig.setState(t);
      }
      this.scene.add(rig.root);
      this.tankRigs.set(t.seat, rig);
    }
  }

  syncTanksFromState(tanks, skipSeat = null) {
    if (this.tankRigs.size !== tanks.length) {
      this._rebuildTanks(tanks);
      return;
    }
    for (const t of tanks) {
      if (skipSeat != null && t.seat === skipSeat) continue;
      let rig = this.tankRigs.get(t.seat);
      const wantChassis = t.chassis || "bastion";
      const wantKey = `${wantChassis}|${t.colorHex || "#f59e0b"}|${t.secondaryHex || "#fef08a"}|${t.emblem || ""}|${Number(t.armorTier) || 1}|${Number(t.cannonTier) || 1}|${Number(t.engineTier) || 1}|${t.isBoss ? 1 : 0}`;
      if (!rig || (rig.specKey && rig.specKey !== wantKey && rig.chassis !== wantChassis)) {
        if (rig) this.scene.remove(rig.root);
        rig = createTankRig(t);
        this.scene.add(rig.root);
        this.tankRigs.set(t.seat, rig);
      }
      rig.root.scale.setScalar(1.42 * (t.scale || 1.0));
      if (this.terrainField) {
        const sup = this.terrainField.sampleTankSupport(t.x, t.z || 0, t.hullYaw || 0, wantChassis, t.scale || 1.0);
        rig.setState({ ...t, y: sup.y, normal: sup.normal });
      } else {
        rig.setState(t);
      }
      this._maybeStampTankTread(t.seat, t.x, t.z || 0, t.hullYaw || 0);
    }
  }

  _maybeStampTankTread(seat, x, z, hullYaw) {
    if (this.menuShowcase || !this.terrainField || !this.treadInst) return;
    const prev = this._lastTreadPos.get(seat);
    if (!prev) {
      this._lastTreadPos.set(seat, { x, z });
      return;
    }
    const dist = Math.hypot(x - prev.x, z - prev.z);
    if (dist >= 1.05) {
      this._lastTreadPos.set(seat, { x, z });
      this.stampTreadMark(x, z, hullYaw);
    }
  }

  stampTreadMark(x, z, hullYaw = 0) {
    if (!this.terrainField || !this.treadInst) return;
    const gy = this.terrainField.sampleHeight(x, z);
    const n = this.terrainField.sampleNormal(x, z);
    const idx = this._treadCursor % MAX_TREAD_DECALS;
    this._treadCursor += 1;
    this._dummy.position.set(x, gy + 0.08, z);
    const up = _upAxis;
    const norm = new THREE.Vector3(n.nx || 0, n.ny || 1, n.nz || 0).normalize();
    const qTilt = new THREE.Quaternion().setFromUnitVectors(up, norm);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(up, -hullYaw);
    this._dummy.quaternion.multiplyQuaternions(qTilt, qYaw);
    this._dummy.scale.set(1, 1, 1);
    this._dummy.updateMatrix();
    this.treadInst.setMatrixAt(idx, this._dummy.matrix);
    this.treadInst.count = Math.min(MAX_TREAD_DECALS, Math.max(this.treadInst.count, this._treadCursor));
    this.treadInst.instanceMatrix.needsUpdate = true;
  }

  stampScorchDecal(x, z, radius = 5.5) {
    if (!this.terrainField || !this.scorchDecalInst) return;
    const gy = this.terrainField.sampleHeight(x, z);
    const n = this.terrainField.sampleNormal(x, z);
    const idx = this._scorchCursor % MAX_SCORCH_DECALS;
    this._scorchCursor += 1;
    this._dummy.position.set(x, gy + 0.11, z);
    const norm = new THREE.Vector3(n.nx || 0, n.ny || 1, n.nz || 0).normalize();
    const qTilt = new THREE.Quaternion().setFromUnitVectors(_upAxis, norm);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(_upAxis, (idx * 1.7) % (Math.PI * 2));
    this._dummy.quaternion.multiplyQuaternions(qTilt, qYaw);
    this._dummy.scale.setScalar(Math.max(3.5, radius * 2.1));
    this._dummy.updateMatrix();
    this.scorchDecalInst.setMatrixAt(idx, this._dummy.matrix);
    this.scorchDecalInst.count = Math.min(MAX_SCORCH_DECALS, Math.max(this.scorchDecalInst.count, this._scorchCursor));
    this.scorchDecalInst.instanceMatrix.needsUpdate = true;
  }

  /**
   * Render Destructible 3D Battlefield Structures (`fuel_depot`, `bunker`, `watchtower`)!
   */
  syncStructures(structures = []) {
    const aliveIds = new Set();
    for (const st of structures) {
      if (st.hp <= 0) continue;
      aliveIds.add(st.id);
      let view = this.structViews.get(st.id);
      if (!view) {
        const grp = new THREE.Group();
        const steelMat = new THREE.MeshStandardMaterial({ color: 0x334155, metalness: 0.72, roughness: 0.38 });
        const concreteMat = new THREE.MeshStandardMaterial({ color: 0x64748b, metalness: 0.12, roughness: 0.85 });

        if (st.kind === "fuel_depot") {
          // Twin Explosive Pressurized Red Fuel Tanks + Hazard Frame + Glowing Amber Beacon!
          const pad = new THREE.Mesh(new THREE.BoxGeometry(3.8, 0.28, 3.0), steelMat);
          pad.position.y = 0.14;
          grp.add(pad);
          const tankMat = new THREE.MeshStandardMaterial({
            color: 0xdc2626,
            emissive: 0x991b1b,
            emissiveIntensity: 0.25,
            metalness: 0.48,
            roughness: 0.34,
          });
          const stripeMat = new THREE.MeshBasicMaterial({ color: 0xfbbf24 });
          for (const tz of [-0.75, 0.75]) {
            const cyl = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 3.1, 14), tankMat);
            cyl.rotation.z = Math.PI * 0.5;
            cyl.position.set(0, 1.05, tz);
            cyl.castShadow = true;
            const band = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.42, 14), stripeMat);
            band.rotation.z = Math.PI * 0.5;
            band.position.set(0, 1.05, tz);
            grp.add(cyl, band);
          }
          const beacon = new THREE.Mesh(
            new THREE.SphereGeometry(0.24, 10, 8),
            new THREE.MeshBasicMaterial({ color: 0xff6b00 })
          );
          beacon.position.set(0, 2.05, 0);
          grp.add(beacon);
        } else if (st.kind === "bunker") {
          // Reinforced Octagonal Concrete Pillbox Bunker + Firing Slit!
          const body = new THREE.Mesh(new THREE.CylinderGeometry(2.45, 2.85, 1.95, 8), concreteMat);
          body.position.y = 0.98;
          body.castShadow = true;
          body.receiveShadow = true;
          const roof = new THREE.Mesh(new THREE.CylinderGeometry(1.5, 2.55, 0.55, 8), steelMat);
          roof.position.y = 2.2;
          roof.castShadow = true;
          const slit = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.28, 2.6), new THREE.MeshBasicMaterial({ color: 0x090d16 }));
          slit.position.y = 1.45;
          grp.add(body, roof, slit);
        } else {
          // 4-Legged Steel Watchtower + Observation Cab!
          for (const lx of [-0.95, 0.95]) {
            for (const lz of [-0.95, 0.95]) {
              const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.14, 3.6, 6), steelMat);
              leg.position.set(lx, 1.8, lz);
              leg.castShadow = true;
              grp.add(leg);
            }
          }
          const cab = new THREE.Mesh(new THREE.BoxGeometry(2.3, 1.25, 2.3), concreteMat);
          cab.position.y = 3.95;
          cab.castShadow = true;
          const roof = new THREE.Mesh(new THREE.ConeGeometry(1.85, 0.75, 4), steelMat);
          roof.position.y = 4.92;
          roof.rotation.y = Math.PI * 0.25;
          grp.add(cab, roof);
        }

        grp.rotation.y = st.yaw || 0;
        this.structGroup.add(grp);
        view = { grp, kind: st.kind };
        this.structViews.set(st.id, view);
      }
      const gy = this.terrainField ? this.terrainField.sampleHeight(st.x, st.z) : st.y;
      view.grp.position.set(st.x, gy - 0.08, st.z);
    }

    for (const [id, view] of [...this.structViews.entries()]) {
      if (!aliveIds.has(id)) {
        this.structGroup.remove(view.grp);
        this.structViews.delete(id);
      }
    }
  }

  spawnStructureDestroyFX(x, y, z, kind = "fuel_depot") {
    const isFuel = kind === "fuel_depot";
    const col = isFuel ? 0xff4500 : 0xfbbf24;
    this._spawnFlash(x, y + 1.4, z, isFuel ? 6.8 : 4.2, 0.26, col);
    this._spawnShockDome(x, y + 0.2, z, isFuel ? 12.5 : 7.5, 0.42, col);
    this._spawnShockRing(x, y + 0.35, z, isFuel ? 11.5 : 6.8, 0.46, col, true);
    this._triggerBlastLight(x, y + 3.0, z, isFuel ? 38 : 18, 0.45, col);
    this.stampScorchDecal(x, z, isFuel ? 7.5 : 4.5);
    for (let i = 0; i < (isFuel ? 42 : 22); i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 20;
      this._pushSpark({
        x,
        y: y + 1.2,
        z,
        vx: Math.cos(a) * spd,
        vy: 6 + Math.random() * 16,
        vz: Math.sin(a) * spd,
        colorHex: isFuel ? 0xff6b00 : 0xfde047,
        scale: 1.35,
        maxAge: 0.75,
      });
    }
  }

  /**
   * Render glowing 3D Battlefield Supply Drop Crates (`gold`, `repair`, `overcharge`) with sky-beams!
   */
  syncSupplyCrates(crates = []) {
    const seen = new Set();
    for (const c of crates) {
      seen.add(c.id);
      let view = this.crateViews.get(c.id);
      if (!view) {
        const grp = new THREE.Group();
        const colHex = c.kind === "repair" ? 0x22c55e : c.kind === "overcharge" ? 0x38bdf8 : 0xfbbf24;
        const box = new THREE.Mesh(
          new THREE.BoxGeometry(1.65, 1.35, 1.65),
          new THREE.MeshStandardMaterial({
            color: 0x1e293b,
            emissive: colHex,
            emissiveIntensity: 0.35,
            metalness: 0.65,
            roughness: 0.3,
          })
        );
        box.position.y = 0.85;
        box.castShadow = true;

        const strap = new THREE.Mesh(
          new THREE.BoxGeometry(1.74, 0.32, 1.74),
          new THREE.MeshBasicMaterial({ color: colHex })
        );
        strap.position.y = 0.85;

        const halo = new THREE.Mesh(
          new THREE.RingGeometry(1.6, 2.05, 24),
          new THREE.MeshBasicMaterial({ color: colHex, side: THREE.DoubleSide, transparent: true, opacity: 0.75, depthWrite: false })
        );
        halo.rotation.x = -Math.PI * 0.5;
        halo.position.y = 0.16;

        const beamGeo = new THREE.CylinderGeometry(0.18, 0.65, 14, 12, 1, true);
        beamGeo.translate(0, 7, 0);
        const beam = new THREE.Mesh(
          beamGeo,
          new THREE.MeshBasicMaterial({
            color: colHex,
            transparent: true,
            opacity: 0.22,
            blending: THREE.AdditiveBlending,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );

        grp.add(box, strap, halo, beam);
        this.crateGroup.add(grp);
        view = { grp, box, strap };
        this.crateViews.set(c.id, view);
      }
      const gy = this.terrainField ? this.terrainField.sampleHeight(c.x, c.z) : c.y;
      view.grp.position.set(c.x, gy, c.z);
    }

    for (const [id, view] of [...this.crateViews.entries()]) {
      if (!seen.has(id)) {
        this.crateGroup.remove(view.grp);
        this.crateViews.delete(id);
      }
    }
  }

  syncFireZones(fireZones = []) {
    this.activeFireZones = fireZones;
    while (this.fireZoneGroup.children.length > fireZones.length) {
      const m = this.fireZoneGroup.children.pop();
      m.geometry.dispose();
      m.material.dispose();
    }
    while (this.fireZoneGroup.children.length < fireZones.length) {
      const g = new THREE.CircleGeometry(1.0, 28);
      g.rotateX(-Math.PI * 0.5);
      const m = new THREE.Mesh(
        g,
        new THREE.MeshBasicMaterial({
          map: makeSoftCircleTexture(),
          color: 0xff4500,
          transparent: true,
          opacity: 0.58,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      this.fireZoneGroup.add(m);
    }
    for (let i = 0; i < fireZones.length; i++) {
      const fz = fireZones[i];
      const mesh = this.fireZoneGroup.children[i];
      const gy = this.terrainField ? this.terrainField.sampleHeight(fz.x, fz.z) : fz.y;
      mesh.position.set(fz.x, gy + 0.28, fz.z);
      mesh.scale.setScalar(fz.radius || 7.5);
    }
  }

  _sampleSafeCamHeight(x, z, minClearance = 3.2) {
    if (!this.terrainField) return 12;
    const h0 = this.terrainField.sampleHeight(x, z);
    const h1 = this.terrainField.sampleHeight(x + 1.1, z);
    const h2 = this.terrainField.sampleHeight(x - 1.1, z);
    const h3 = this.terrainField.sampleHeight(x, z + 1.1);
    const h4 = this.terrainField.sampleHeight(x, z - 1.1);
    return Math.max(h0, h1, h2, h3, h4) + minClearance;
  }

  _computeDesiredCamera(tanks) {
    if (this.menuShowcase) {
      if (this.armoryFocusTank) {
        // Close-up 360° Turntable Hangar Camera framed cleanly in the open right-hand Hangar viewport!
        const list = tanks || [];
        const myRig = this.tankRigs.get(0);
        const tx = myRig ? myRig.root.position.x : list[0] ? list[0].x : -18;
        const ty = myRig ? myRig.root.position.y : list[0] ? list[0].y : 14;
        const tz = myRig ? myRig.root.position.z : list[0] ? list[0].z || 0 : -10;
        const ang = this._showcaseClock * 0.42 - 0.55;
        const camDist = 10.6;
        const pos = new THREE.Vector3(tx + Math.cos(ang) * camDist, ty + 4.1, tz + Math.sin(ang) * camDist);
        pos.y = Math.max(pos.y, this._sampleSafeCamHeight(pos.x, pos.z, 2.2));
        // Shift look-at slightly toward camera-left so the tank sits squarely in the right-hand 62% of the screen!
        const fwdX = -Math.cos(ang);
        const fwdZ = -Math.sin(ang);
        const rightX = -fwdZ;
        const rightZ = fwdX;
        const target = new THREE.Vector3(tx - rightX * 2.35, ty + 1.45, tz - rightZ * 2.35);
        return { pos, target };
      }

      // 2026-12 hero shot: a slow three-quarter sway around the PLAYER's tank (seat 0), the rival in the distance.
      // The tank is framed in the part of the screen the menu leaves open: right of the rail on wide screens,
      // the upper band on portrait phones.
      const list = tanks || [];
      const myRig = this.tankRigs.get(0);
      const rival = list.find((t) => t.seat === 1);
      const tx = myRig ? myRig.root.position.x : list[0] ? list[0].x : -18;
      const ty = myRig ? myRig.root.position.y : list[0] ? list[0].y : 14;
      const tz = myRig ? myRig.root.position.z : list[0] ? list[0].z || 0 : -10;
      const rx = rival ? rival.x : 18;
      const rz = rival ? rival.z || 0 : 10;
      const toRival = Math.atan2(rz - tz, rx - tx);
      const aspect = this.camera.aspect || 16 / 9;
      const portrait = aspect < 0.9;
      const ang = toRival + 0.95 + Math.sin(this._showcaseClock * 0.16) * 0.38;
      const camDist = portrait ? 19 : 15.5;
      const pos = new THREE.Vector3(tx + Math.cos(ang) * camDist, ty + 5.2 + Math.sin(this._showcaseClock * 0.23) * 0.6, tz + Math.sin(ang) * camDist);
      pos.y = Math.max(pos.y, this._sampleSafeCamHeight(pos.x, pos.z, 2.6));
      const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov * 0.5)) * camDist;
      const fwdX = -Math.cos(ang);
      const fwdZ = -Math.sin(ang);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      // wide: tank ~40% right of centre (open area beside the rail); portrait: tank in the upper third.
      const side = portrait ? 0 : Math.min(0.5, aspect > 1.9 ? 0.5 : 0.4) * halfH * aspect;
      const lift = portrait ? -0.42 * halfH : 0;
      const target = new THREE.Vector3(tx - rightX * side, ty + 1.3 + lift, tz - rightZ * side);
      return { pos, target };
    }

    if (this.camFollowFocus && this.camFollowFocus.weight > 0.05) {
      const f = this.camFollowFocus;
      const hLen = Math.hypot(f.vx || 1, f.vz || 0) || 1;
      const dirX = (f.vx || 1) / hLen;
      const dirZ = (f.vz || 0) / hLen;
      const target = new THREE.Vector3(f.x, f.y, f.z || 0);
      const pos = new THREE.Vector3(
        f.x - dirX * 22 + -dirZ * 8,
        Math.max(f.y + 9.5, this._sampleSafeCamHeight(f.x - dirX * 22, (f.z || 0) - dirZ * 22, 3.5)),
        (f.z || 0) - dirZ * 22 + dirX * 8
      );
      return { pos, target };
    }

    const list = tanks || [];
    const focusTank =
      list[this.focusSeat] && list[this.focusSeat].alive
        ? list[this.focusSeat]
        : list.find((t) => t.alive) || list[0];

    const focusRig = focusTank ? this.tankRigs.get(focusTank.seat) : null;
    const tx = focusRig ? focusRig.root.position.x : focusTank ? focusTank.x : 0;
    const ty = focusRig ? focusRig.root.position.y : focusTank ? focusTank.y : 15;
    const tz = focusRig ? focusRig.root.position.z : focusTank ? focusTank.z || 0 : 0;

    if (this.cameraPresetId === "tactical") {
      const r = 115 * this.camZoomScale;
      // v11: keep the orbit inside the distant mesa ring (inner ring footprint starts ~200m out). Low pitch +
      // full zoom used to park the camera behind a 60m mesa that hid the whole battlefield.
      const panR = Math.hypot(this.camUserPan.x, this.camUserPan.z);
      const maxHoriz = Math.max(60, TACTICAL_MAX_HORIZ_RADIUS - panR);
      const pitch = Math.max(this.camTacticalPitch, Math.acos(clamp(maxHoriz / r, 0, 1)));
      const cosP = Math.cos(pitch);
      const target = new THREE.Vector3(this.camUserPan.x, 14.5, this.camUserPan.z);
      const pos = new THREE.Vector3(
        target.x - Math.cos(this.camTacticalYaw) * cosP * r,
        target.y + Math.sin(pitch) * r,
        target.z - Math.sin(this.camTacticalYaw) * cosP * r
      );
      pos.y = Math.max(pos.y, this._sampleSafeCamHeight(pos.x, pos.z, 5.0));
      return { pos, target };
    }

    if (this.cameraPresetId === "gunner") {
      const yaw = this.camChaseYaw;
      const pos = new THREE.Vector3(tx + Math.cos(yaw) * 0.55, ty + 2.48, tz + Math.sin(yaw) * 0.55);
      const target = new THREE.Vector3(
        tx + Math.cos(yaw) * 48,
        ty + 2.48 + (0.25 - this.camOrbitPitch) * 26,
        tz + Math.sin(yaw) * 48
      );
      return { pos, target };
    }

    // Seamless Zoom Curve: from 9m close over-the-shoulder all the way back to 259m Full-Platform Aerial Survey!
    // On narrow portrait phone screens (`aspect < 0.88`), tilt look-target slightly lower so the tank sits cleanly above the bottom dock!
    const portraitT = clamp((0.88 - (this.camera.aspect || 1.77)) / 0.42, 0, 1);
    const dist = 24.0 * this.camZoomScale * (1.0 + portraitT * 0.22 * (1.0 - smoothstep(1.8, 4.0, this.camZoomScale)));
    const highBlend = smoothstep(1.45, 6.2, this.camZoomScale);
    const centerBlend = smoothstep(2.4, 7.4, this.camZoomScale);
    const pitch = lerp(this.camOrbitPitch + portraitT * 0.08, Math.max(this.camOrbitPitch, 0.78), highBlend);
    const yaw = this.camChaseYaw;

    const anchorX = lerp(tx, this.camUserPan.x, centerBlend);
    const anchorY = lerp(ty, 14.5, centerBlend);
    const anchorZ = lerp(tz, this.camUserPan.z, centerBlend);

    const backX = anchorX - Math.cos(yaw) * Math.cos(pitch) * dist;
    const backZ = anchorZ - Math.sin(yaw) * Math.cos(pitch) * dist;
    const rawY = anchorY + 4.4 + Math.sin(pitch) * dist;
    const safeY = Math.max(rawY, this._sampleSafeCamHeight(backX, backZ, 3.0));

    const pos = new THREE.Vector3(backX, safeY, backZ);
    const lookAhead = lerp(lerp(24.0, 11.5, portraitT), 0.0, highBlend);
    const portraitTargetDrop = portraitT * 7.4 * (1.0 - centerBlend);
    const target = new THREE.Vector3(
      anchorX + Math.cos(yaw) * lookAhead,
      lerp(anchorY + 2.4 - portraitTargetDrop, 14.0, centerBlend),
      anchorZ + Math.sin(yaw) * lookAhead
    );
    return { pos, target };
  }

  steerCameraToYawDeg(yawDeg, force = false, rate = 0.14) {
    const rad = (yawDeg * Math.PI) / 180;
    if (force) {
      this.camChaseYaw = rad;
      this.camManualOrbit = false;
      return;
    }
    if (!this.camManualOrbit) {
      this.camChaseYaw += shortestAngleRad(this.camChaseYaw, rad) * rate;
    }
  }

  updatePlanningGuides({ mySeat, simState, terrainField, localDraft }) {
    if (simState && simState.crates) this.syncSupplyCrates(simState.crates);
    if (simState && simState.structures) this.syncStructures(simState.structures);
    if (simState && simState.fireZones) this.syncFireZones(simState.fireZones);
    if (simState && simState.windVec) this.currentWindVec = simState.windVec;
    if (simState && "pressure" in simState && this.stormFx) {
      // Apply only when the sim's storm state changes (cheap per-frame check; lets setStormPressure() previews stand).
      const sp = simState.pressure;
      const key = sp ? `${sp.phase}|${sp.stage}|${sp.zoneRadius}` : "none";
      if (key !== this._stormSimKey) {
        this._stormSimKey = key;
        this.stormFx.setPressure(sp);
      }
    }

    if (!simState || simState.phase !== "planning" || this.menuShowcase) {
      this.fullArcLine.visible = false;
      this.arcTracerInst.count = 0;
      this.previewGroundShadow.visible = false;
      this.fuelRingLine.visible = false;
      this.drivePathLine.visible = false;
      this.activeTankHalo.visible = false;
      if (this.diegeticRingGroup) this.diegeticRingGroup.visible = false;
      for (const l of this.allyPreviewLines) l.visible = false;
      return null;
    }

    const me = mySeat != null ? simState.tanks[mySeat] : null;
    const myTurn = me && me.alive && simState.actingSeats.includes(mySeat);
    let traceResult = null;

    if (myTurn && localDraft && !localDraft.locked) {
      const liveX = clamp(me.x + (localDraft.moveDeltaX || 0), terrainField.xMin + 4, terrainField.xMax - 4);
      const liveZ = clamp((me.z || 0) + (localDraft.moveDeltaZ || 0), terrainField.zMin + 4, terrainField.zMax - 4);
      const curHullYaw = localDraft.hullYaw != null ? localDraft.hullYaw : me.hullYaw || 0;
      const liveSup = terrainField.sampleTankSupport(liveX, liveZ, curHullYaw, me.chassis || "bastion", me.scale || 1.0);
      const liveY = liveSup.y;
      const liveNormal = liveSup.normal;
      const maxFuel = me.fuelMax || MAX_FUEL_MOVE;
      const curAimYawDeg = localDraft.yawDeg != null ? localDraft.yawDeg : me.aimYawDeg || 0;

      const myRig = this.tankRigs.get(mySeat);
      if (myRig) {
        myRig.setState({
          ...me,
          x: liveX,
          y: liveY,
          z: liveZ,
          hullYaw: curHullYaw,
          normal: liveNormal,
          aimYawDeg: curAimYawDeg,
          aimPitchDeg: localDraft.pitchDeg != null ? localDraft.pitchDeg : me.aimPitchDeg,
        });
      }
      this._maybeStampTankTread(mySeat, liveX, liveZ, curHullYaw);

      this.activeTankHalo.position.set(liveX, liveY + 0.18, liveZ);
      this.activeTankHalo.visible = true;

      if (this.diegeticRingGroup) {
        this.diegeticRingGroup.position.set(liveX, liveY + 0.22, liveZ);
        this.frontArmorArc.rotation.y = -curHullYaw;
        this.rearVulnArc.rotation.y = -curHullYaw;
        this.turretBearingPtr.rotation.y = -(curAimYawDeg * Math.PI) / 180;
        this.diegeticRingGroup.visible = true;
      }

      const fArr = this.fuelRingLine.geometry.attributes.position.array;
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        const rx = clamp(me.x + Math.cos(a) * maxFuel, terrainField.xMin + 2, terrainField.xMax - 2);
        const rz = clamp((me.z || 0) + Math.sin(a) * maxFuel, terrainField.zMin + 2, terrainField.zMax - 2);
        fArr[i * 3] = rx;
        fArr[i * 3 + 1] = terrainField.sampleHeight(rx, rz) + 0.24;
        fArr[i * 3 + 2] = rz;
      }
      this.fuelRingLine.geometry.attributes.position.needsUpdate = true;
      this.fuelRingLine.visible = true;

      const movedDist = Math.hypot(liveX - me.x, liveZ - (me.z || 0));
      if (movedDist > 0.35) {
        const wps =
          localDraft.waypoints && localDraft.waypoints.length >= 2
            ? localDraft.waypoints
            : [
                { x: me.x, z: me.z || 0 },
                { x: liveX, z: liveZ },
              ];
        const pArr = this.drivePathLine.geometry.attributes.position.array;
        const count = Math.min(26, wps.length);
        for (let i = 0; i < count; i++) {
          const wp = wps[Math.min(wps.length - 1, Math.round((i * (wps.length - 1)) / Math.max(1, count - 1)))];
          pArr[i * 3] = wp.x;
          pArr[i * 3 + 1] = terrainField.sampleHeight(wp.x, wp.z) + 0.32;
          pArr[i * 3 + 2] = wp.z;
        }
        this.drivePathLine.geometry.setDrawRange(0, count);
        this.drivePathLine.geometry.attributes.position.needsUpdate = true;
        this.drivePathLine.visible = true;
      } else {
        this.drivePathLine.visible = false;
      }

      const trace = traceLaunchPreview3D(
        terrainField,
        { x: liveX, y: liveY, z: liveZ },
        localDraft,
        simState.windVec || { wx: simState.wind || 0, wz: 0 },
        0.85
      );
      traceResult = trace;

      const wep = getWeapon(localDraft.weaponId);
      const wepCol = new THREE.Color(wep.accentHex || "#ffd166");
      const arcArr = this.fullArcLine.geometry.attributes.position.array;
      const colArr = this.fullArcLine.geometry.attributes.color.array;
      const shArr = this.previewGroundShadow.geometry.attributes.position.array;

      for (let i = 0; i < 24; i++) {
        const pt = trace.points[i];
        const fade = Math.pow(1.0 - pt.frac * 0.85, 1.3);
        arcArr[i * 3] = pt.x;
        arcArr[i * 3 + 1] = pt.y;
        arcArr[i * 3 + 2] = pt.z;

        colArr[i * 3] = (trace.blockedEarly ? 0.98 : wepCol.r) * fade;
        colArr[i * 3 + 1] = (trace.blockedEarly ? 0.35 : wepCol.g) * fade;
        colArr[i * 3 + 2] = (trace.blockedEarly ? 0.12 : wepCol.b) * fade;

        shArr[i * 3] = pt.x;
        shArr[i * 3 + 1] = terrainField.sampleHeight(pt.x, pt.z) + 0.2;
        shArr[i * 3 + 2] = pt.z;
      }
      this.fullArcLine.geometry.attributes.position.needsUpdate = true;
      this.fullArcLine.geometry.attributes.color.needsUpdate = true;
      this.fullArcLine.visible = true;

      this.previewGroundShadow.geometry.attributes.position.needsUpdate = true;
      this.previewGroundShadow.computeLineDistances();
      this.previewGroundShadow.visible = true;

      this._tracerAnimPhase = (this._tracerAnimPhase + 0.028) % 1.0;
      for (let b = 0; b < 8; b++) {
        const frac = (b + this._tracerAnimPhase) / 8;
        const u = frac * 23;
        const i0 = Math.min(22, Math.floor(u));
        const f = u - i0;
        const p0 = trace.points[i0];
        const p1 = trace.points[i0 + 1];
        this._dummy.position.set(lerp(p0.x, p1.x, f), lerp(p0.y, p1.y, f), lerp(p0.z, p1.z, f));
        this._dummy.rotation.set(0, 0, 0);
        this._dummy.scale.setScalar(lerp(1.05, 0.16, frac));
        this._dummy.updateMatrix();
        this.arcTracerInst.setMatrixAt(b, this._dummy.matrix);
      }
      this.arcTracerInst.count = 8;
      this.arcTracerInst.instanceMatrix.needsUpdate = true;
    } else {
      this.fullArcLine.visible = false;
      this.arcTracerInst.count = 0;
      this.previewGroundShadow.visible = false;
      this.fuelRingLine.visible = false;
      this.drivePathLine.visible = false;
      this.activeTankHalo.visible = false;
      if (this.diegeticRingGroup) this.diegeticRingGroup.visible = false;
    }

    let allyIdx = 0;
    if (me && simState.drafts) {
      for (const t of simState.tanks) {
        if (t.seat === mySeat || !t.alive || t.team !== me.team) continue;
        const d = simState.drafts[t.seat];
        if (d && (d.yawDeg != null || d.angleDeg != null) && allyIdx < this.allyPreviewLines.length) {
          const line = this.allyPreviewLines[allyIdx++];
          const mx = clamp(t.x + (d.moveDeltaX || 0), terrainField.xMin + 4, terrainField.xMax - 4);
          const mz = clamp((t.z || 0) + (d.moveDeltaZ || 0), terrainField.zMin + 4, terrainField.zMax - 4);
          const my = terrainField.sampleHeight(mx, mz);
          const allyTrace = traceLaunchPreview3D(
            terrainField,
            { x: mx, y: my, z: mz },
            d,
            simState.windVec || { wx: simState.wind || 0, wz: 0 },
            0.85
          );
          const arr = line.geometry.attributes.position.array;
          for (let k = 0; k < 24; k++) {
            const p = allyTrace.points[k];
            arr[k * 3] = p.x;
            arr[k * 3 + 1] = p.y;
            arr[k * 3 + 2] = p.z;
          }
          line.geometry.attributes.position.needsUpdate = true;
          line.computeLineDistances();
          line.visible = true;
        }
      }
    }
    for (let i = allyIdx; i < this.allyPreviewLines.length; i++) {
      this.allyPreviewLines[i].visible = false;
    }

    this._syncPingMarkers(simState.pings || []);
    return traceResult;
  }

  _syncPingMarkers(pings) {
    while (this.pingMarkers.children.length > pings.length) {
      const m = this.pingMarkers.children.pop();
      m.geometry.dispose();
      m.material.dispose();
    }
    while (this.pingMarkers.children.length < pings.length) {
      const m = new THREE.Mesh(
        new THREE.OctahedronGeometry(1.15, 0),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8, wireframe: true })
      );
      this.pingMarkers.add(m);
    }
    const pulse = 1 + 0.2 * Math.sin(performance.now() * 0.009);
    for (let i = 0; i < pings.length; i++) {
      const p = pings[i];
      const m = this.pingMarkers.children[i];
      m.position.set(p.x, p.y + 3.2, p.z || 0);
      m.scale.setScalar(pulse);
      m.rotation.y += 0.03;
    }
  }

  // ── Multi-Layered AAA VFX Emitters ─────────────────────────────────────────

  _pushDust({ x, y, z, vx, vy, vz, size0, size1, maxAge, mode = "dust" }) {
    if (this.dusts.length >= MAX_DUST_PARTICLES) return;
    this.dusts.push({ x, y, z, vx, vy, vz, size0, size1, age: 0, maxAge, mode });
  }

  _pushSpark({ x, y, z, vx, vy, vz, colorHex = 0xffb703, scale = 1.0, maxAge = 0.65 }) {
    if (this.sparks.length >= MAX_SPARK_PARTICLES) return;
    const c = new THREE.Color(colorHex);
    this.sparks.push({ x, y, z, vx, vy, vz, r: c.r, g: c.g, b: c.b, scale, age: 0, maxAge });
  }

  spawnDriveDust(x, y, z) {
    for (let i = 0; i < 2; i++) {
      this._pushDust({
        x: x + (Math.random() - 0.5) * 1.4,
        y: y + 0.3,
        z: z + (Math.random() - 0.5) * 1.4,
        vx: (Math.random() - 0.5) * 2.2,
        vy: 1.0 + Math.random() * 1.4,
        vz: (Math.random() - 0.5) * 2.2,
        size0: 0.75,
        size1: 2.3,
        maxAge: 0.48,
        mode: "dust",
      });
    }
  }

  /** v12 fall landing: dust burst scaled by the fall damage + camera shake (respects reduced shake). */
  spawnLandingImpactFX(x, y, z, strength = 1.0) {
    const s = Math.max(0.4, Math.min(2.0, strength));
    const n = Math.round(10 + 14 * s);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 3.5 + Math.random() * 4.5 * s;
      this._pushDust({
        x: x + Math.cos(a) * 1.6,
        y: y + 0.25,
        z: z + Math.sin(a) * 1.6,
        vx: Math.cos(a) * spd,
        vy: 0.6 + Math.random() * 1.6,
        vz: Math.sin(a) * spd,
        size0: 1.0,
        size1: 3.4 * s,
        maxAge: 0.75,
        mode: "dust",
      });
    }
    this._spawnShockRing(x, y + 0.3, z, 4.5 * s, 0.32, 0xd6b48a, true);
    this.shakeAmp = Math.min(2.4, Math.max(this.shakeAmp, 0.45 * s));
  }

  /** v12 rust: a few orange flakes + steam wisps off a rusting hull. */
  spawnRustFX(x, y, z, rust = 0.5) {
    const n = Math.round(4 + 8 * Math.max(0, Math.min(1, rust)));
    for (let i = 0; i < n; i++) {
      this._pushDust({
        x: x + (Math.random() - 0.5) * 2.4,
        y: y + 1.0 + Math.random() * 0.6,
        z: z + (Math.random() - 0.5) * 2.4,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0.9 + Math.random() * 1.2,
        vz: (Math.random() - 0.5) * 1.2,
        size0: 0.5,
        size1: 1.6,
        maxAge: 0.9,
        mode: "dust",
      });
    }
  }

  spawnCratePickupFX(x, y, z, kind = "gold") {
    const col = kind === "repair" ? 0x4ade80 : kind === "overcharge" ? 0x38bdf8 : 0xfde047;
    this._spawnShockRing(x, y + 0.5, z, 5.5, 0.38, col, true);
    this._spawnFlash(x, y + 1.0, z, 3.0, 0.2, col);
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6 + Math.random() * 14;
      this._pushSpark({
        x,
        y: y + 1.0,
        z,
        vx: Math.cos(a) * spd,
        vy: 5 + Math.random() * 12,
        vz: Math.sin(a) * spd,
        colorHex: col,
        scale: 1.2,
        maxAge: 0.65,
      });
    }
  }

  spawnLaunchFX(launch, tankMeta) {
    const rig = this.tankRigs.get(launch.seat);
    const wep = getWeapon(launch.weaponId);
    if (rig) rig.triggerLaunchKick(wep.shakePower || 1.0);

    const flashColor = launch.weaponId === "railgun" ? 0x7dd3fc : launch.weaponId === "napalm" ? 0xff6b00 : 0xfff3c4;
    if (!this.reducedFlashes) {
      this._spawnFlash(launch.x, launch.y, launch.z || 0, 2.8, 0.14, flashColor);
      this._triggerBlastLight(launch.x, launch.y, launch.z || 0, 14.0, 0.18, flashColor);
    }

    // Ground muzzle shockwave dust ring around firing tank!
    this._spawnShockRing(launch.tankX, launch.tankY + 0.25, launch.tankZ || 0, 4.8, 0.3, 0xfde68a, true);

    // Eject spinning brass shell casing sideways out of the turret breech!
    if (this.casings.length < MAX_CASING_PARTICLES) {
      const yawRad = ((launch.yawDeg || 0) * Math.PI) / 180;
      const rightX = -Math.sin(yawRad);
      const rightZ = Math.cos(yawRad);
      this.casings.push({
        x: launch.tankX + rightX * 0.9,
        y: launch.tankY + 2.1,
        z: (launch.tankZ || 0) + rightZ * 0.9,
        vx: rightX * (4.5 + Math.random() * 2.5),
        vy: 6.5 + Math.random() * 2.5,
        vz: rightZ * (4.5 + Math.random() * 2.5),
        rx: Math.random() * 3,
        ry: Math.random() * 3,
        age: 0,
        maxAge: 1.35,
      });
    }

    // Muzzle flame & sparks shooting along barrel vector
    const vLen = Math.hypot(launch.vx, launch.vy, launch.vz) || 1;
    const dx = launch.vx / vLen;
    const dy = launch.vy / vLen;
    const dz = (launch.vz || 0) / vLen;
    for (let i = 0; i < 16; i++) {
      const sp = 10 + Math.random() * 18;
      this._pushSpark({
        x: launch.x,
        y: launch.y,
        z: launch.z || 0,
        vx: dx * sp + (Math.random() - 0.5) * 6,
        vy: dy * sp + (Math.random() - 0.5) * 6,
        vz: dz * sp + (Math.random() - 0.5) * 6,
        colorHex: flashColor,
        scale: 0.95,
        maxAge: 0.28 + Math.random() * 0.18,
      });
    }

    for (let i = 0; i < 7; i++) {
      this._pushDust({
        x: launch.x + dx * i * 0.4,
        y: launch.y + dy * i * 0.4,
        z: (launch.z || 0) + dz * i * 0.4,
        vx: dx * (3 + Math.random() * 5) + (Math.random() - 0.5) * 3,
        vy: 1.5 + Math.random() * 3,
        vz: dz * (3 + Math.random() * 5) + (Math.random() - 0.5) * 3,
        size0: 1.0,
        size1: 3.4,
        maxAge: 0.58,
        mode: "fire_smoke",
      });
    }
  }

  spawnSplitFX(x, y, z = 0) {
    if (!this.reducedFlashes) {
      this._spawnFlash(x, y, z, 3.2, 0.18, 0xffb36b);
      this._triggerBlastLight(x, y, z, 12.0, 0.2, 0xff9248);
    }
    this._spawnShockRing(x, y, z, 5.2, 0.32, 0xffd166, false);
    for (let i = 0; i < 24; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 14;
      this._pushSpark({
        x,
        y,
        z,
        vx: Math.cos(a) * spd,
        vy: (Math.random() - 0.3) * 10,
        vz: Math.sin(a) * spd,
        colorHex: 0xff9e00,
        scale: 1.1,
        maxAge: 0.45,
      });
    }
  }

  spawnImpactFX(ev, viewerTank = null) {
    const wep = getWeapon(ev.weaponId);
    const cfg = QUALITY_TIERS[this.quality];
    const scale = ev.isSubmunition ? 0.62 : wep.id === "buster" ? 1.55 : wep.id === "napalm" ? 1.38 : 1.12;
    const iz = ev.z || 0;

    const isPlasma = wep.id === "railgun";
    const flashCol = isPlasma ? 0x7dd3fc : wep.id === "napalm" ? 0xff5500 : ev.impactType === "direct_hit" ? 0xffffff : 0xffdf9e;

    if (!this.reducedFlashes) {
      this._spawnFlash(ev.x, ev.y + 0.6, iz, 4.8 * scale, 0.22, flashCol);
      this._triggerBlastLight(ev.x, ev.y + 2.8, iz, 28 * scale, 0.38, flashCol);
    }

    // Supersonic 3D Spherical Shockwave Dome + Ground Seismic Wave Ring + Persistent Scorch Decal!
    this._spawnShockDome(ev.x, ev.y + 0.15, iz, (wep.splashRadius + 3.2) * scale, 0.36 * scale, isPlasma ? 0x38bdf8 : 0xffedd5);
    this._spawnShockRing(ev.x, ev.y + 0.35, iz, (wep.splashRadius + 2.4) * scale, 0.42 * scale, isPlasma ? 0x38bdf8 : 0xfbbf24, true);
    this.stampScorchDecal(ev.x, iz, (ev.crater?.radius || wep.craterRadius || 4.8) * scale);

    // Screen-Space Supersonic Refractive Shockwave Pulse!
    if (!this.reducedFlashes && this.gradePass) {
      const scr = this.worldToScreen(ev.x, ev.y + 1.0, iz);
      if (scr.visible) {
        const w = Math.max(1, this.parent.clientWidth || window.innerWidth);
        const h = Math.max(1, this.parent.clientHeight || window.innerHeight);
        this.gradePass.material.uniforms.uShockCenter.value.set(scr.x / w, 1.0 - scr.y / h);
        this._shockScreenAge = 0.0;
      }
    }

    // 3D Rock Debris Chunks
    const rockCount = Math.round(cfg.rockPerHit * scale);
    for (let i = 0; i < rockCount; i++) {
      if (this.rocks.length >= MAX_ROCK_PARTICLES) break;
      const az = Math.random() * Math.PI * 2;
      const el = 0.32 + Math.random() * 1.05;
      const spd = (9 + Math.random() * 19) * scale;
      this.rocks.push({
        x: ev.x + (Math.random() - 0.5) * 1.6,
        y: ev.y + 0.55,
        z: iz + (Math.random() - 0.5) * 1.6,
        vx: Math.cos(az) * Math.cos(el) * spd,
        vy: Math.sin(el) * spd + 3.5,
        vz: Math.sin(az) * Math.cos(el) * spd,
        rx: Math.random() * 6,
        ry: Math.random() * 6,
        scale: (0.45 + Math.random() * 0.95) * scale,
        age: 0,
        maxAge: 0.78 + Math.random() * 0.55,
      });
    }

    // Additive Bouncing Hot Ember Sparks!
    const sparkCount = Math.round(cfg.sparkPerHit * scale);
    const sparkHex = isPlasma ? 0x38bdf8 : wep.id === "napalm" ? 0xff4500 : 0xffbe0b;
    for (let i = 0; i < sparkCount; i++) {
      const az = Math.random() * Math.PI * 2;
      const el = 0.15 + Math.random() * 1.25;
      const spd = (12 + Math.random() * 26) * scale;
      this._pushSpark({
        x: ev.x + (Math.random() - 0.5) * 1.2,
        y: ev.y + 0.7,
        z: iz + (Math.random() - 0.5) * 1.2,
        vx: Math.cos(az) * Math.cos(el) * spd,
        vy: Math.sin(el) * spd + 4.0,
        vz: Math.sin(az) * Math.cos(el) * spd,
        colorHex: i % 3 === 0 ? 0xffffff : sparkHex,
        scale: (0.85 + Math.random() * 0.9) * scale,
        maxAge: 0.55 + Math.random() * 0.55,
      });
    }

    // Color-Ramped Rolling Fireball -> Dark Smoke Plume!
    const dustCount = Math.round(cfg.dustPerHit * scale);
    const dustLifeBase = wep.dustDuration || 0.95;
    for (let i = 0; i < dustCount; i++) {
      const az = (i / Math.max(1, dustCount)) * Math.PI * 2 + Math.random() * 0.4;
      const spd = (2.5 + Math.random() * 8.5) * scale;
      this._pushDust({
        x: ev.x + (Math.random() - 0.5) * 2.4,
        y: ev.y + 0.65 + Math.random() * 1.2,
        z: iz + (Math.random() - 0.5) * 2.4,
        vx: Math.cos(az) * spd,
        vy: (2.8 + Math.random() * 6.5) * scale,
        vz: Math.sin(az) * spd,
        size0: 1.6 * scale,
        size1: (5.2 + Math.random() * 3.8) * scale,
        maxAge: dustLifeBase * (0.75 + Math.random() * 0.5),
        mode: isPlasma ? "plasma_smoke" : "fire_smoke",
      });
    }

    for (const h of ev.hits || []) {
      const r = this.tankRigs.get(h.seat);
      if (r) r.triggerHitJolt(ev.x < r.root.position.x ? 1 : -1);
    }

    if (!this.reducedShake) {
      let prox = 0.75;
      if (viewerTank) {
        const d = Math.hypot(ev.x - viewerTank.x, ev.y - viewerTank.y, iz - (viewerTank.z || 0));
        prox = clamp(1.28 - d / 115, 0.28, 1.28);
      }
      const strength = (wep.shakePower || 1.0) * (ev.impactType === "direct_hit" ? 1.35 : 1.0) * prox;
      this.shakeAmp = Math.min(2.4, Math.max(this.shakeAmp, 0.62 * strength));
    }
  }

  _triggerBlastLight(x, y, z, intensity, duration, colorHex = 0xff9b42) {
    let slot = this.blastLights.find((b) => b.life <= 0);
    if (!slot) slot = this.blastLights[0];
    slot.light.color.setHex(colorHex);
    slot.light.position.set(x, y, z);
    slot.light.intensity = intensity;
    slot.life = duration;
    slot.maxLife = duration;
    slot.peak = intensity;
  }

  _spawnFlash(x, y, z, maxRadius, maxAge, colorHex) {
    const slot = this.flashPool.find((f) => !f.active) || this.flashPool[0];
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.maxRadius = maxRadius;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.96;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(0.35);
    slot.mesh.visible = true;
  }

  _spawnShockRing(x, y, z, maxRadius, maxAge, colorHex, flatOnGround = true) {
    const slot = this.ringPool.find((r) => !r.active) || this.ringPool[0];
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.maxRadius = maxRadius;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.92;
    slot.mesh.position.set(x, y, z);
    if (flatOnGround) {
      slot.mesh.rotation.set(-Math.PI * 0.5, 0, 0);
    } else {
      slot.mesh.quaternion.copy(this.camera.quaternion);
    }
    slot.mesh.scale.setScalar(0.45);
    slot.mesh.visible = true;
  }

  _spawnShockDome(x, y, z, maxRadius, maxAge, colorHex) {
    const slot = this.shockDomePool.find((d) => !d.active) || this.shockDomePool[0];
    slot.active = true;
    slot.age = 0;
    slot.maxAge = maxAge;
    slot.maxRadius = maxRadius;
    slot.mat.color.setHex(colorHex);
    slot.mat.opacity = 0.55;
    slot.mesh.position.set(x, y, z);
    slot.mesh.scale.setScalar(0.4);
    slot.mesh.visible = true;
  }

  updateProjectileView(proj, x, y, z, vx, vy, vz, tankMeta, isOwnShot = false) {
    let view = this.activeProjViews.get(proj.id);
    if (!view) {
      const colorHex = tankMeta ? tankMeta.colorHex : "#ffd166";
      const secHex = tankMeta ? tankMeta.secondaryHex : "#ffffff";
      const wep = getWeapon(proj.weaponId);
      const head = createProjectileMesh(proj.weaponId, isOwnShot ? wep.accentHex : colorHex, secHex);
      if (proj.isSubmunition) head.scale.setScalar(0.76);
      else if (isOwnShot) head.scale.setScalar(1.25);
      this.scene.add(head);

      const trailCap = 46;
      const trailPositions = new Float32Array(trailCap * 3);
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute("position", new THREE.BufferAttribute(trailPositions, 3));
      const trailColor = isOwnShot ? wep.accentHex : colorHex;
      const trailMat = new THREE.LineBasicMaterial({
        color: new THREE.Color(trailColor),
        transparent: true,
        opacity: isOwnShot ? 0.96 : 0.84,
      });
      const trail = new THREE.Line(trailGeo, trailMat);
      trail.frustumCulled = false;
      this.scene.add(trail);

      view = { head, trail, pts: [], cap: trailCap, smokeAccum: 0 };
      this.activeProjViews.set(proj.id, view);
    }

    view.head.position.set(x, y, z);
    _velDir.set(vx, vy, vz);
    if (_velDir.lengthSq() > 1e-5) {
      _velDir.normalize();
      view.head.quaternion.setFromUnitVectors(_xAxis, _velDir);
    }

    // Continuous Soft-Particle Contrail & Glowing Sparks Behind Every Flying Shell!
    view.smokeAccum += 1;
    if (view.smokeAccum % 2 === 0) {
      const isRail = proj.weaponId === "railgun";
      const isNapalm = proj.weaponId === "napalm";
      this._pushDust({
        x: x + (Math.random() - 0.5) * 0.35,
        y: y + (Math.random() - 0.5) * 0.35,
        z: z + (Math.random() - 0.5) * 0.35,
        vx: (Math.random() - 0.5) * 1.2,
        vy: 0.6 + Math.random() * 1.0,
        vz: (Math.random() - 0.5) * 1.2,
        size0: isRail ? 0.65 : 0.85,
        size1: isRail ? 1.6 : 2.6,
        maxAge: isRail ? 0.32 : 0.48,
        mode: isRail ? "plasma_smoke" : isNapalm ? "fire_smoke" : "dust",
      });
      this._pushSpark({
        x,
        y,
        z,
        vx: -vx * 0.08 + (Math.random() - 0.5) * 3,
        vy: -vy * 0.08 + (Math.random() - 0.5) * 3,
        vz: -vz * 0.08 + (Math.random() - 0.5) * 3,
        colorHex: isRail ? 0x38bdf8 : isNapalm ? 0xff5500 : 0xfde047,
        scale: 0.75,
        maxAge: 0.22,
      });
    }

    view.pts.push(x, y, z);
    if (view.pts.length > view.cap * 3) {
      view.pts.splice(0, 3);
    }
    const count = view.pts.length / 3;
    const arr = view.trail.geometry.attributes.position.array;
    for (let i = 0; i < view.pts.length; i++) arr[i] = view.pts[i];
    view.trail.geometry.setDrawRange(0, count);
    view.trail.geometry.attributes.position.needsUpdate = true;
  }

  removeProjectileView(projId) {
    const view = this.activeProjViews.get(projId);
    if (!view) return;
    this.scene.remove(view.head);
    this.scene.remove(view.trail);
    view.trail.geometry.dispose();
    view.trail.material.dispose();
    this.activeProjViews.delete(projId);
  }

  clearProjectiles() {
    for (const id of [...this.activeProjViews.keys()]) {
      this.removeProjectileView(id);
    }
  }

  setFollowFocus(focus) {
    this.camFollowFocus = focus;
  }

  setPipFocus(focus) {
    this.pipFocus = focus;
  }

  _stepMenuShowcase(dt) {
    this._showcaseClock += dt;
    let idx = 0;
    for (const rig of this.tankRigs.values()) {
      const baseYaw = idx === 0 ? 18 : 198;
      const scan = Math.sin(this._showcaseClock * 0.8 + idx * 2.0) * 28;
      const tx = rig.root.position.x;
      const tz = rig.root.position.z;
      const hy = idx === 0 ? 0.3 : Math.PI + 0.3;
      const sup = this.terrainField
        ? this.terrainField.sampleTankSupport(tx, tz, hy, rig.chassis || "bastion", 1.0)
        : { y: rig.root.position.y, normal: null };
      rig.setState({
        x: tx,
        y: sup.y,
        z: tz,
        hullYaw: hy,
        normal: sup.normal,
        aimYawDeg: baseYaw + scan,
        aimPitchDeg: 28 + Math.cos(this._showcaseClock + idx) * 6,
        alive: true,
      });
      idx++;
    }

    if (this.armoryFocusTank) return;

    this._showcaseNextShot -= dt;
    if (this._showcaseNextShot <= 0 && !this._showcaseShell && this.tankRigs.size >= 2) {
      this._showcaseNextShot = 3.2;
      const rigs = [...this.tankRigs.values()];
      const shooterIdx = Math.floor(this._showcaseClock) % 2;
      const shooter = rigs[shooterIdx];
      const target = rigs[1 - shooterIdx];
      const sx = shooter.root.position.x;
      const sy = shooter.root.position.y + 2.2;
      const sz = shooter.root.position.z;
      const tx = target.root.position.x + (Math.random() - 0.5) * 6;
      const tz = target.root.position.z + (Math.random() - 0.5) * 6;
      const ty = this.terrainField ? this.terrainField.sampleHeight(tx, tz) : target.root.position.y;

      shooter.triggerLaunchKick(1.1);
      this._spawnFlash(sx, sy, sz, 2.2, 0.14, 0xfff1bd);
      this._triggerBlastLight(sx, sy, sz, 11.0, 0.16);

      const flightT = 1.35;
      this._showcaseShell = {
        x: sx,
        y: sy,
        z: sz,
        vx: (tx - sx) / flightT,
        vy: (ty - sy + 0.5 * 26 * flightT * flightT) / flightT,
        vz: (tz - sz) / flightT,
        age: 0,
        maxAge: flightT,
        colorHex: shooterIdx === 0 ? "#f59e0b" : "#38bdf8",
      };
    }

    if (this._showcaseShell) {
      const sh = this._showcaseShell;
      sh.age += dt;
      sh.vy -= 26 * dt;
      sh.x += sh.vx * dt;
      sh.y += sh.vy * dt;
      sh.z += sh.vz * dt;
      this.updateProjectileView(
        { id: "menu_demo_shell", weaponId: "standard", isSubmunition: false },
        sh.x,
        sh.y,
        sh.z,
        sh.vx,
        sh.vy,
        sh.vz,
        { colorHex: sh.colorHex, secondaryHex: "#ffffff", trailPattern: "solid" },
        false
      );
      if (sh.age >= sh.maxAge) {
        this.removeProjectileView("menu_demo_shell");
        this.spawnImpactFX({
          x: sh.x,
          y: sh.y,
          z: sh.z,
          weaponId: "standard",
          impactType: "terrain_break",
          hits: [],
          nearMisses: [],
        });
        this._showcaseShell = null;
      }
    }
  }

  renderFrame(dt, tanksForFraming) {
    const now = performance.now();
    const rawGap = Math.min(250, Math.max(0.1, now - this._lastRafNow));
    this._lastRafNow = now;
    this.frameTimesMs.push(rawGap);
    if (this.frameTimesMs.length > 360) this.frameTimesMs.shift();
    this._stepAutoQuality(rawGap);

    this.prof.frameBegin();
    this.prof.begin("fx");

    const clampedDt = Math.min(0.05, Math.max(0.001, dt));

    if (this.menuShowcase) {
      this._stepMenuShowcase(clampedDt);
    }

    if (this.fluidMat) {
      this.fluidMat.uniforms.uTime.value = now * 0.001;
    }

    if (this.stormFx) this.stormFx.update(clampedDt, this.camera, this.currentWindVec, this.terrainField, !!this.menuShowcase);

    if (this.motePoints) {
      // Dynamic 3D Wind-Driven Weather Velocity (blowing desert sand, blizzard snow, or rising volcanic ash)!
      const posAttr = this.motePoints.geometry.attributes.position;
      const arr = posAttr.array;
      const wx = (this.currentWindVec?.wx || 1.5) * 1.65;
      const wz = (this.currentWindVec?.wz || 0.4) * 1.65;
      const isVolc = this.arenaId === "basalt_caldera";
      const isSnow = this.arenaId === "frostbite_pass";
      const wy = isVolc ? 2.4 : isSnow ? -3.2 : -0.5;
      for (let i = 0; i < arr.length; i += 3) {
        arr[i] += wx * clampedDt;
        arr[i + 1] += wy * clampedDt;
        arr[i + 2] += wz * clampedDt;
        if (arr[i] > 95) arr[i] -= 190;
        else if (arr[i] < -95) arr[i] += 190;
        if (arr[i + 2] > 82) arr[i + 2] -= 164;
        else if (arr[i + 2] < -82) arr[i + 2] += 164;
        if (arr[i + 1] > 48) arr[i + 1] = 10;
        else if (arr[i + 1] < 9) arr[i + 1] = 46;
      }
      posAttr.needsUpdate = true;
    }

    // Occasional Volcanic Dry-Lightning Sky Flash in Basalt Caldera!
    if (this.arenaId === "basalt_caldera" && !this.reducedFlashes) {
      this._lightningTimer -= clampedDt;
      if (this._lightningTimer <= 0) {
        this._lightningTimer = 5.5 + Math.random() * 6.5;
        this._triggerBlastLight((Math.random() - 0.5) * 90, 58, (Math.random() - 0.5) * 70, 26, 0.14, 0xff9e64);
      }
    }

    // Bob & rotate 3D Supply Drop Crates!
    for (const view of this.crateViews.values()) {
      const bob = Math.sin(now * 0.0035) * 0.25;
      view.box.position.y = 0.95 + bob;
      view.strap.position.y = 0.95 + bob;
      view.box.rotation.y += clampedDt * 1.1;
      view.strap.rotation.y = view.box.rotation.y;
    }

    // Continuous Fire & Smoke VFX for Active Napalm Pools & Damaged / Knocked-Out Tanks!
    this._ambientVfxAccum += clampedDt;
    if (this._ambientVfxAccum >= 0.085) {
      this._ambientVfxAccum = 0;
      for (const fz of this.activeFireZones) {
        const a = Math.random() * Math.PI * 2;
        const r = Math.sqrt(Math.random()) * (fz.radius || 7.5) * 0.85;
        const fx = fz.x + Math.cos(a) * r;
        const fzPos = fz.z + Math.sin(a) * r;
        const fy = this.terrainField ? this.terrainField.sampleHeight(fx, fzPos) : fz.y;
        this._pushDust({
          x: fx,
          y: fy + 0.4,
          z: fzPos,
          vx: (Math.random() - 0.5) * 1.6,
          vy: 2.8 + Math.random() * 3.5,
          vz: (Math.random() - 0.5) * 1.6,
          size0: 1.4,
          size1: 3.8,
          maxAge: 0.75,
          mode: "fire_smoke",
        });
        this._pushSpark({
          x: fx,
          y: fy + 0.5,
          z: fzPos,
          vx: (Math.random() - 0.5) * 4,
          vy: 4 + Math.random() * 6,
          vz: (Math.random() - 0.5) * 4,
          colorHex: 0xff5500,
          scale: 0.9,
          maxAge: 0.45,
        });
      }

      if (tanksForFraming) {
        for (const t of tanksForFraming) {
          const hpRatio = t.hp / Math.max(1, t.maxHp || 100);
          if (!t.alive || hpRatio < 0.45) {
            this._pushDust({
              x: t.x + (Math.random() - 0.5) * 0.9,
              y: t.y + 1.5,
              z: (t.z || 0) + (Math.random() - 0.5) * 0.9,
              vx: (Math.random() - 0.5) * 1.2,
              vy: 2.2 + Math.random() * 2.4,
              vz: (Math.random() - 0.5) * 1.2,
              size0: 0.9,
              size1: !t.alive ? 3.4 : 2.2,
              maxAge: 0.85,
              mode: !t.alive ? "fire_smoke" : "dark_smoke",
            });
          }
        }
      }
    }

    for (const rig of this.tankRigs.values()) rig.tickFeel(clampedDt);

    for (const b of this.blastLights) {
      if (b.life > 0) {
        b.life -= clampedDt;
        if (b.life <= 0) {
          b.life = 0;
          b.light.intensity = 0;
          b.light.position.set(0, -500, 0);
        } else {
          b.light.intensity = b.peak * (b.life / b.maxLife);
        }
      }
    }

    for (const f of this.flashPool) {
      if (!f.active) continue;
      f.age += clampedDt;
      if (f.age >= f.maxAge) {
        f.active = false;
        f.mesh.visible = false;
      } else {
        const u = f.age / f.maxAge;
        f.mesh.scale.setScalar(lerp(f.maxRadius * 0.35, f.maxRadius, u));
        f.mat.opacity = 0.96 * (1 - u);
      }
    }

    for (const r of this.ringPool) {
      if (!r.active) continue;
      r.age += clampedDt;
      if (r.age >= r.maxAge) {
        r.active = false;
        r.mesh.visible = false;
      } else {
        const u = r.age / r.maxAge;
        const ease = 1 - Math.pow(1 - u, 2.3);
        r.mesh.scale.setScalar(lerp(0.5, r.maxRadius, ease));
        r.mat.opacity = 0.94 * (1 - u);
      }
    }

    for (const d of this.shockDomePool) {
      if (!d.active) continue;
      d.age += clampedDt;
      if (d.age >= d.maxAge) {
        d.active = false;
        d.mesh.visible = false;
      } else {
        const u = d.age / d.maxAge;
        const ease = 1 - Math.pow(1 - u, 2.5);
        d.mesh.scale.setScalar(lerp(0.5, d.maxRadius, ease));
        d.mat.opacity = 0.55 * Math.pow(1 - u, 1.5);
      }
    }

    // Update Rock Chunks
    let rOut = 0;
    for (let i = 0; i < this.rocks.length; i++) {
      const p = this.rocks[i];
      p.age += clampedDt;
      if (p.age >= p.maxAge) continue;
      p.vy -= 28.0 * clampedDt;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.z += p.vz * clampedDt;
      if (this.terrainField) {
        const gh = this.terrainField.sampleHeight(p.x, p.z);
        if (p.y < gh + 0.2 && p.vy < 0) {
          p.y = gh + 0.2;
          p.vy = -p.vy * 0.38;
          p.vx *= 0.65;
          p.vz *= 0.65;
        }
      }
      p.rx += 5.8 * clampedDt;
      p.ry += 4.5 * clampedDt;
      const shrink = clamp(1 - (p.age / p.maxAge) * 0.55, 0.15, 1);
      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.rotation.set(p.rx, p.ry, 0);
      this._dummy.scale.setScalar(p.scale * shrink);
      this._dummy.updateMatrix();
      this.rockInst.setMatrixAt(rOut, this._dummy.matrix);
      this.rocks[rOut] = p;
      rOut++;
    }
    this.rocks.length = rOut;
    this.rockInst.count = rOut;
    if (rOut > 0) this.rockInst.instanceMatrix.needsUpdate = true;

    // Update Bouncing Additive Ember Sparks (`sparkInst`)
    let sOut = 0;
    for (let i = 0; i < this.sparks.length; i++) {
      const sp = this.sparks[i];
      sp.age += clampedDt;
      if (sp.age >= sp.maxAge) continue;
      sp.vy -= 24.0 * clampedDt;
      sp.x += sp.vx * clampedDt;
      sp.y += sp.vy * clampedDt;
      sp.z += sp.vz * clampedDt;
      if (this.terrainField) {
        const gh = this.terrainField.sampleHeight(sp.x, sp.z);
        if (sp.y < gh + 0.15 && sp.vy < 0) {
          sp.y = gh + 0.15;
          sp.vy = -sp.vy * 0.52;
          sp.vx *= 0.72;
          sp.vz *= 0.72;
        }
      }
      const u = sp.age / sp.maxAge;
      const fade = 1 - u;
      this._dummy.position.set(sp.x, sp.y, sp.z);
      this._dummy.quaternion.copy(this.camera.quaternion);
      this._dummy.scale.set(sp.scale * fade * 1.35, sp.scale * fade * 0.45, 1.0);
      this._dummy.updateMatrix();
      this.sparkInst.setMatrixAt(sOut, this._dummy.matrix);
      _tmpColor.setRGB(sp.r * fade, sp.g * fade, sp.b * fade);
      this.sparkInst.setColorAt(sOut, _tmpColor);
      this.sparks[sOut] = sp;
      sOut++;
    }
    this.sparks.length = sOut;
    this.sparkInst.count = sOut;
    if (sOut > 0) {
      this.sparkInst.instanceMatrix.needsUpdate = true;
      if (this.sparkInst.instanceColor) this.sparkInst.instanceColor.needsUpdate = true;
    }

    // Update Ejected Brass Casings
    let cOut = 0;
    for (let i = 0; i < this.casings.length; i++) {
      const cs = this.casings[i];
      cs.age += clampedDt;
      if (cs.age >= cs.maxAge) continue;
      cs.vy -= 26.0 * clampedDt;
      cs.x += cs.vx * clampedDt;
      cs.y += cs.vy * clampedDt;
      cs.z += cs.vz * clampedDt;
      if (this.terrainField) {
        const gh = this.terrainField.sampleHeight(cs.x, cs.z);
        if (cs.y < gh + 0.12 && cs.vy < 0) {
          cs.y = gh + 0.12;
          cs.vy = -cs.vy * 0.42;
          cs.vx *= 0.6;
          cs.vz *= 0.6;
        }
      }
      cs.rx += 12 * clampedDt;
      cs.ry += 9 * clampedDt;
      this._dummy.position.set(cs.x, cs.y, cs.z);
      this._dummy.rotation.set(cs.rx, cs.ry, 0);
      this._dummy.scale.setScalar(1.0);
      this._dummy.updateMatrix();
      this.casingInst.setMatrixAt(cOut, this._dummy.matrix);
      this.casings[cOut] = cs;
      cOut++;
    }
    this.casings.length = cOut;
    this.casingInst.count = cOut;
    if (cOut > 0) this.casingInst.instanceMatrix.needsUpdate = true;

    // Update Color-Ramped Fire-to-Smoke Plumes (`dustInst`)
    let dOut = 0;
    for (let i = 0; i < this.dusts.length; i++) {
      const p = this.dusts[i];
      p.age += clampedDt;
      if (p.age >= p.maxAge) continue;
      const u = p.age / p.maxAge;
      p.vx *= 0.96;
      p.vy *= 0.96;
      p.vz *= 0.96;
      p.x += p.vx * clampedDt;
      p.y += p.vy * clampedDt;
      p.z += p.vz * clampedDt;
      const sz = lerp(p.size0, p.size1, Math.sqrt(u)) * (u > 0.68 ? 1 - (u - 0.68) / 0.32 : 1);
      this._dummy.position.set(p.x, p.y, p.z);
      this._dummy.quaternion.copy(this.camera.quaternion);
      this._dummy.scale.setScalar(Math.max(0.05, sz));
      this._dummy.updateMatrix();
      this.dustInst.setMatrixAt(dOut, this._dummy.matrix);

      if (p.mode === "fire_smoke") {
        // White-yellow hot core -> fiery orange -> dark charcoal smoke!
        if (u < 0.22) {
          const k = u / 0.22;
          _tmpColor.setRGB(1.0, lerp(0.95, 0.48, k), lerp(0.65, 0.08, k));
        } else if (u < 0.52) {
          const k = (u - 0.22) / 0.3;
          _tmpColor.setRGB(lerp(0.98, 0.24, k), lerp(0.42, 0.20, k), lerp(0.08, 0.19, k));
        } else {
          const k = (u - 0.52) / 0.48;
          _tmpColor.setRGB(lerp(0.24, 0.14, k), lerp(0.20, 0.13, k), lerp(0.19, 0.14, k));
        }
      } else if (p.mode === "plasma_smoke") {
        _tmpColor.setRGB(lerp(0.45, 0.15, u), lerp(0.85, 0.35, u), lerp(1.0, 0.55, u));
      } else if (p.mode === "dark_smoke") {
        _tmpColor.setRGB(0.18, 0.17, 0.19);
      } else if (p.mode === "snow_gust") {
        _tmpColor.setRGB(0.9, 0.95, 1.0);
      } else if (p.mode === "ash_gust") {
        _tmpColor.setRGB(0.42, 0.38, 0.36);
      } else {
        _tmpColor.setRGB(0.86, 0.72, 0.58);
      }
      this.dustInst.setColorAt(dOut, _tmpColor);

      this.dusts[dOut] = p;
      dOut++;
    }
    this.dusts.length = dOut;
    this.dustInst.count = dOut;
    if (dOut > 0) {
      this.dustInst.instanceMatrix.needsUpdate = true;
      if (this.dustInst.instanceColor) this.dustInst.instanceColor.needsUpdate = true;
    }

    const desired = this._computeDesiredCamera(tanksForFraming);
    const camEase = Math.min(1, clampedDt * 8.5);
    this.camCurPos.lerp(desired.pos, camEase);
    this.camCurTarget.lerp(desired.target, camEase);

    let sx = 0,
      sy = 0;
    if (this.shakeAmp > 0.005 && !this.reducedShake) {
      this.shakeTime += clampedDt * 44;
      sx = Math.sin(this.shakeTime * 1.7) * this.shakeAmp;
      sy = Math.cos(this.shakeTime * 2.3) * this.shakeAmp * 0.85;
      this.shakeAmp *= Math.pow(0.03, clampedDt);
      if (this.shakeAmp < 0.01) this.shakeAmp = 0;
    } else {
      this.shakeAmp = 0;
    }

    this.camera.position.set(this.camCurPos.x + sx, this.camCurPos.y + sy, this.camCurPos.z);
    this.camera.lookAt(this.camCurTarget.x + sx * 0.4, this.camCurTarget.y + sy * 0.4, this.camCurTarget.z);
    if (this.skyDome) {
      this.skyDome.position.copy(this.camera.position);
    }
    if (this.godRayMat) {
      // Shafts read as atmosphere from ground level only; from high up they look like flat glowing wedges.
      const camH = this.camera.position.y;
      this.godRayMat.opacity = this.godRayBaseOpacity * (1 - smoothstep(52, 95, camH)) * (this.reducedFlashes ? 0.6 : 1);
      this.godRayMat.visible = this.godRayMat.opacity > 0.002;
    }
    if (this.scene.fog && this._baseFogDensity != null) {
      const camOriginDist = Math.hypot(this.camera.position.x, this.camera.position.y - 14, this.camera.position.z);
      this.scene.fog.density = this._baseFogDensity * lerp(1.0, 0.2, smoothstep(55, 225, camOriginDist));
    }

    this._shockScreenAge = Math.min(99.0, this._shockScreenAge + clampedDt * 2.5);
    if (this.gradePass) {
      this.gradePass.material.uniforms.uShockAge.value = this._shockScreenAge;
      const activeDepthTex = this.composer && this.composer.writeBuffer ? this.composer.writeBuffer.depthTexture : null;
      if (activeDepthTex) {
        this.gradePass.material.uniforms.tDepth.value = activeDepthTex;
        this.gradePass.material.uniforms.uSsaoStrength.value = 0.36;
      } else {
        this.gradePass.material.uniforms.tDepth.value = this._dummyDepthTex;
        this.gradePass.material.uniforms.uSsaoStrength.value = 0.0;
      }
    }

    this.prof.end("fx");

    this.renderer.info.reset();
    this.prof.begin("render");
    this.prof.gpuBegin();
    if (this.quality === "low") {
      this.renderer.render(this.scene, this.camera);
    } else {
      this.composer.render();
      // Unbind scene DepthTexture from WebGL texture units so next frame's RenderPass never hits FBO feedback!
      if (this.gradePass) {
        this.gradePass.material.uniforms.tDepth.value = this._dummyDepthTex;
      }
      const gl = this.renderer.getContext();
      if (this.renderer.state && this.renderer.state.activeTexture) {
        for (let u = 0; u < 4; u++) {
          this.renderer.state.activeTexture(gl.TEXTURE0 + u);
          this.renderer.state.bindTexture(gl.TEXTURE_2D, null);
        }
        this.renderer.state.activeTexture(gl.TEXTURE0);
      }
    }

    // Corner Picture-in-Picture (PiP) Live Shell Tracking Cam during multi-shell volleys!
    if (this.pipFocus && !this.menuShowcase) {
      const pf = this.pipFocus;
      const w = Math.max(1, this.parent.clientWidth || window.innerWidth);
      const h = Math.max(1, this.parent.clientHeight || window.innerHeight);
      if (w >= 900 && h >= 540) {
        const pw = 228;
        const ph = 134;
        const px = 18;
        const py = h - ph - 94; // Neatly tucked below top-left squad HUD!
        const hLen = Math.hypot(pf.vx || 1, pf.vz || 0) || 1;
        const dx = (pf.vx || 1) / hLen;
        const dz = (pf.vz || 0) / hLen;
        this.pipCamera.aspect = pw / ph;
        this.pipCamera.updateProjectionMatrix();
        this.pipCamera.position.set(pf.x - dx * 9.5 - dz * 3.5, Math.max(pf.y + 3.2, this._sampleSafeCamHeight(pf.x - dx * 9.5, (pf.z || 0) - dz * 9.5, 2.0)), (pf.z || 0) - dz * 9.5 + dx * 3.5);
        this.pipCamera.lookAt(pf.x + dx * 4.0, pf.y - 0.5, (pf.z || 0) + dz * 4.0);

        const prevAutoClear = this.renderer.autoClear;
        const prevShadowAuto = this.renderer.shadowMap.autoUpdate;
        this.renderer.autoClear = false;
        this.renderer.shadowMap.autoUpdate = false;
        this.renderer.setRenderTarget(null);
        this.renderer.setScissorTest(true);
        this.renderer.setViewport(px, py, pw, ph);
        this.renderer.setScissor(px, py, pw, ph);
        this.renderer.clearDepth();
        this.renderer.render(this.scene, this.pipCamera);
        this.renderer.setScissorTest(false);
        this.renderer.setViewport(0, 0, w, h);
        this.renderer.shadowMap.autoUpdate = prevShadowAuto;
        this.renderer.autoClear = prevAutoClear;
      }
    }

    this.prof.gpuEnd();
    this.prof.end("render");
    this.prof.frameEnd(rawGap, this.renderer.info);
  }

  /** Canyon storm weather: pass the sim's pressure info (or null). Cosmetic only. */
  setStormPressure(info) {
    if (this.stormFx) this.stormFx.setPressure(info);
  }

  /** Storm damage on a tank: a short gust of the arena's weather sweeps across it (uses the shared dust batch). */
  stormGust(x, y, z) {
    if (!this.stormFx || this.stormFx.reducedMotion) return;
    const biome = this.stormFx.biome;
    const mode = biome === "snow" ? "snow_gust" : biome === "volcanic" ? "ash_gust" : "dust";
    const w = this.currentWindVec || { wx: 1.5, wz: 0.4 };
    const len = Math.hypot(w.wx || 0, w.wz || 0) || 1;
    const dx = (w.wx || 1) / len;
    const dz = (w.wz || 0) / len;
    const n = this.quality === "low" ? 6 : 12;
    for (let i = 0; i < n; i++) {
      const back = 3 + Math.random() * 4;
      this._pushDust({
        x: x - dx * back + (Math.random() - 0.5) * 2.4,
        y: y + 0.6 + Math.random() * 2.2,
        z: z - dz * back + (Math.random() - 0.5) * 2.4,
        vx: dx * (9 + Math.random() * 5),
        vy: 0.6 + Math.random() * 0.8,
        vz: dz * (9 + Math.random() * 5),
        size0: 0.5 + Math.random() * 0.5,
        size1: 1.6 + Math.random() * 1.2,
        maxAge: 0.7 + Math.random() * 0.4,
        mode,
      });
    }
  }

  getPerfMetrics() {
    const sorted = [...this.frameTimesMs].sort((a, b) => a - b);
    const pick = (q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))] : 16.6);
    const meanMs = sorted.length ? sorted.reduce((a, b) => a + b, 0) / sorted.length : 16.6;
    const info = this.renderer.info;
    return {
      quality: this.quality,
      autoQuality: !!this.autoQuality,
      lastAutoQualityChange: this.lastAutoQualityChange || null,
      cameraPreset: this.cameraPresetId,
      dpr: this.renderer.getPixelRatio(),
      samples: sorted.length,
      meanFrameMs: Math.round(meanMs * 100) / 100,
      approxFps: Math.round(1000 / Math.max(1, meanMs)),
      p50Ms: Math.round(pick(0.5) * 100) / 100,
      p95Ms: Math.round(pick(0.95) * 100) / 100,
      p99Ms: Math.round(pick(0.99) * 100) / 100,
      drawCalls: info.render.calls,
      triangles: info.render.triangles,
      programs: info.programs ? info.programs.length : 0,
      activeRocks: this.rocks.length,
      activeDust: this.dusts.length,
      activeSparks: this.sparks.length,
    };
  }

  resetPerfMetrics() {
    this.frameTimesMs.length = 0;
    this.prof.reset();
  }
}
