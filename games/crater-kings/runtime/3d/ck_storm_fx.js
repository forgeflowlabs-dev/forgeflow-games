/**
 * Crater Kings — canyon storm weather (`runtime/3d/ck_storm_fx.js`, 2026-12).
 *
 * Purely cosmetic. Reads the sim's public `pressure` info ({ active, phase, stage, zoneCenter, zoneRadius,
 * nextZoneRadius, ... }) and draws natural-looking biome weather that thickens with each storm stage:
 *   desert   -> drifting sand haze and thin wind-blown sand streaks, warm tint
 *   snow     -> cold falling / blowing snow flakes, blue-white tint
 *   volcanic -> drifting ash with a few glowing embers
 *
 * Owner rule (2026-12-16): no ring, no zone outline, no markers. The weather is simply denser and slightly darker
 * toward the outer part of the arena (soft radial gradient driven by zoneCenter / zoneRadius), so the calmer centre
 * reads naturally. It is ONE THREE.Points draw; all motion runs in the vertex shader, so a frame only updates a few
 * uniforms (no buffer uploads, no per-frame allocations). Alpha is capped, particles fade near the camera, so tanks,
 * the aim line, shells and the HUD stay readable.
 *
 * A faint DOM edge haze (screen centre stays clear) is the only thing LOW quality shows.
 * Quality: HIGH full count, MED about half, LOW overlay only (AUTO follows world_view's tier).
 * prefers-reduced-motion: particles off; the static edge haze stays.
 */
import * as THREE from "three";
import { PRESSURE } from "../sim/hazards.js";

const MAX_STAGE = (PRESSURE && PRESSURE.stagePct && PRESSURE.stagePct.length) || 6;
const FULL_AT_STAGE = Math.min(8, MAX_STAGE); // weather reaches its (still subtle) peak here

const COUNT_BY_QUALITY = { high: 2600, med: 1300, low: 0 };
const FIELD = { x: 200, y: 30, z: 180 }; // whole arena (terrain is ~190 x 165 m)

const BIOME_STYLE = {
  desert: { kind: 0, color: 0xf0c08a, dark: 0x9a6438, alpha: 0.55, size: 760, stretch: 4.0, fall: -0.4, speed: 1.5, haze: "196,140,84" },
  snow: { kind: 1, color: 0xf6faff, dark: 0xc2d2e6, alpha: 0.85, size: 320, stretch: 1.0, fall: -3.2, speed: 1.1, haze: "200,222,250" },
  volcanic: { kind: 2, color: 0x8e837c, dark: 0x3e3430, alpha: 0.6, size: 380, stretch: 1.0, fall: 0.5, speed: 0.9, haze: "64,38,30" },
};

function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    return false;
  }
}

export class StormFX {
  /**
   * @param {THREE.Scene} scene
   * @param {HTMLElement} container  game container (for the DOM edge haze)
   */
  constructor(scene, container) {
    this.scene = scene;
    this.biome = "desert";
    this.quality = "high";
    this.reducedMotion = prefersReducedMotion();
    this.pressure = null;
    this.stage = 0;
    this._intensity = 0; // eased 0..1
    this._target = 0;
    this._time = 0;
    this._drawCount = 0;
    this._hazeStr = "";
    this._a = new THREE.Vector3();
    this._b = new THREE.Vector3();
    this._f = new THREE.Vector3();

    const max = COUNT_BY_QUALITY.high;
    const base = new Float32Array(max * 3);
    const seed = new Float32Array(max);
    let s = 1234567;
    const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
    for (let i = 0; i < max; i++) {
      base[i * 3] = rnd();
      base[i * 3 + 1] = rnd();
      base[i * 3 + 2] = rnd();
      seed[i] = rnd();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(base, 3));
    geo.setAttribute("aSeed", new THREE.BufferAttribute(seed, 1));
    geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6); // positions are produced in the shader
    this.uniforms = {
      uTime: { value: 0 },
      uCenter: { value: new THREE.Vector3(0, 22, 0) },
      uBox: { value: new THREE.Vector3(FIELD.x, FIELD.y, FIELD.z) },
      uVel: { value: new THREE.Vector3(2, -0.4, 0.5) },
      uZone: { value: new THREE.Vector3(0, 0, 60) }, // centre x, centre z, calm radius
      uSize: { value: 40 },
      uPx: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uColor: { value: new THREE.Color(0xe6b07a) },
      uDark: { value: new THREE.Color(0x8a5a34) },
      uAlpha: { value: 0 },
      uStage: { value: 0 },
      uAngle: { value: 0 },
      uStretch: { value: 4 },
      uKind: { value: 0 },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      fog: false,
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime; uniform vec3 uCenter; uniform vec3 uBox; uniform vec3 uVel; uniform vec3 uZone;
        uniform float uSize; uniform float uPx; uniform float uAlpha; uniform float uStage;
        varying float vAlpha; varying float vSeed; varying float vOuter;
        void main() {
          vec3 drift = uVel * uTime * (0.75 + 0.5 * aSeed);
          drift += vec3(sin(uTime * 0.7 + aSeed * 40.0), sin(uTime * 0.9 + aSeed * 17.0) * 0.4, cos(uTime * 0.6 + aSeed * 23.0)) * 1.4;
          vec3 p = position * uBox + drift;
          p = mod(p, uBox) - uBox * 0.5 + uCenter;            // wrap inside the arena box
          // Soft radial gradient: calm near the zone centre, thicker toward the rim. No edge, no line.
          float d = length(p.xz - uZone.xy);
          float outer = smoothstep(uZone.z * 0.45, uZone.z * 1.25, d);
          // Higher stages also let a little weather into the middle.
          float density = mix(0.12 + 0.05 * uStage, 1.0, outer);
          // Keep a share of particles only where density allows (stable per particle, no popping).
          float keep = step(aSeed, density);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float dist = max(0.5, -mv.z);
          float sz = uSize * (0.6 + 0.8 * fract(aSeed * 7.31));
          gl_PointSize = clamp(sz * uPx / dist, 2.0 * uPx, 20.0 * uPx);
          float nearFade = smoothstep(6.0, 18.0, dist);       // nothing big right in front of the lens
          float edge = max(abs(p.x - uCenter.x) / (uBox.x * 0.5), abs(p.z - uCenter.z) / (uBox.z * 0.5));
          float boxFade = 1.0 - smoothstep(0.82, 1.0, edge);
          float yFade = 1.0 - smoothstep(0.7, 1.0, abs(p.y - uCenter.y) / (uBox.y * 0.5));
          vAlpha = uAlpha * keep * nearFade * boxFade * yFade * mix(0.55, 1.0, outer);
          vSeed = aSeed;
          vOuter = outer;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform vec3 uDark; uniform float uAngle; uniform float uStretch; uniform float uKind; uniform float uTime;
        varying float vAlpha; varying float vSeed; varying float vOuter;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float ca = cos(uAngle), sa = sin(uAngle);
          vec2 r = vec2(ca * c.x + sa * c.y, -sa * c.x + ca * c.y);
          float d = length(vec2(r.x, r.y * uStretch));
          float a = smoothstep(0.5, 0.05, d);
          vec3 col = mix(uColor, uDark, vOuter * 0.55);       // slightly darker toward the rim
          if (uKind > 1.5 && vSeed < 0.06) {                  // volcanic: a few glowing embers among the ash
            float fl = 0.65 + 0.35 * sin(uTime * 7.0 + vSeed * 900.0);
            col = mix(vec3(1.0, 0.45, 0.12), vec3(1.0, 0.78, 0.35), fl);
            a *= 1.3;
          }
          float alpha = min(a * vAlpha, 0.55);
          if (alpha < 0.01) discard;
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
    this.points.visible = false;
    geo.setDrawRange(0, 0);
    scene.add(this.points);

    // Faint edge haze in screen space (centre of the screen stays clear).
    this.hazeEl = document.createElement("div");
    this.hazeEl.className = "ck-storm-haze";
    this.hazeEl.setAttribute("aria-hidden", "true");
    this.hazeEl.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:6;opacity:0;transition:opacity 1.2s ease;";
    if (container) container.appendChild(this.hazeEl);
    this.setBiome("desert");
  }

  setBiome(biome) {
    this.biome = BIOME_STYLE[biome] ? biome : "desert";
    const st = BIOME_STYLE[this.biome];
    const u = this.uniforms;
    u.uColor.value.setHex(st.color);
    u.uDark.value.setHex(st.dark);
    u.uSize.value = st.size;
    u.uStretch.value = st.stretch;
    u.uKind.value = st.kind;
    this.hazeEl.style.background = `radial-gradient(ellipse 78% 72% at 50% 55%, rgba(${st.haze},0) 52%, rgba(${st.haze},0.6) 100%), linear-gradient(to bottom, rgba(${st.haze},0.35) 0%, rgba(${st.haze},0) 34%)`;
    this._applyCount();
  }

  setQuality(q) {
    this.quality = COUNT_BY_QUALITY[q] != null ? q : "high";
    this._applyCount();
  }

  setReducedMotion(on) {
    this.reducedMotion = !!on;
    this._applyCount();
  }

  _applyCount() {
    this._drawCount = this.reducedMotion ? 0 : COUNT_BY_QUALITY[this.quality] ?? 0;
    this.points.geometry.setDrawRange(0, this._drawCount);
  }

  /** Accepts the sim's pressure info (or null). zoneCenter may be [x, z] or {x, z}. */
  setPressure(info) {
    this.pressure = info || null;
    const active = !!(info && (info.active || info.phase === "storm"));
    this.stage = active ? Math.max(1, Math.min(MAX_STAGE, info.stage || 1)) : 0;
    // Stage 1 is a light dusting; the peak is still subtle.
    const k = Math.min(1, this.stage / FULL_AT_STAGE);
    this._target = this.stage > 0 ? 0.3 + 0.7 * k : 0;
    const c = info && info.zoneCenter;
    const cx = Array.isArray(c) ? Number(c[0]) || 0 : c ? Number(c.x) || 0 : 0;
    const cz = Array.isArray(c) ? Number(c[1]) || 0 : c ? Number(c.z) || 0 : 0;
    const r = info && Number(info.zoneRadius) > 0 ? Number(info.zoneRadius) : Math.max(20, 80 - this.stage * 8);
    this.uniforms.uZone.value.set(cx, cz, Math.max(12, r));
    this.uniforms.uStage.value = 6 * k; // shader expects 0..6
  }

  reset() {
    this.pressure = null;
    this.stage = 0;
    this._target = 0;
    this._intensity = 0;
    this.points.visible = false;
    this._hazeStr = "0";
    this.hazeEl.style.opacity = "0";
  }

  /** Per frame. windVec {wx, wz} from the match; terrain sampler for the field height. */
  update(dt, camera, windVec, terrain, menuShowcase = false) {
    if (menuShowcase || (this._target === 0 && this._intensity < 0.005)) {
      if (this.points.visible) this.points.visible = false;
      if (this._hazeStr !== "0") {
        this._hazeStr = "0";
        this.hazeEl.style.opacity = "0";
      }
      if (menuShowcase) this._intensity = 0;
      return;
    }
    this._time += dt;
    const ease = 1 - Math.exp(-dt * 0.8); // ~1.5 s fade in / out
    this._intensity += (this._target - this._intensity) * ease;
    const k = this._intensity;

    const hazeOp = Math.min(0.22, k * 0.22).toFixed(2);
    if (this._hazeStr !== hazeOp) {
      this._hazeStr = hazeOp;
      this.hazeEl.style.opacity = hazeOp;
    }

    const st = BIOME_STYLE[this.biome];
    const show = this._drawCount > 0 && k > 0.01;
    this.points.visible = show;
    if (!show || !camera) return;
    const u = this.uniforms;
    u.uTime.value = this._time;
    u.uAlpha.value = st.alpha * k;
    const wx = windVec ? windVec.wx || 0 : 1.5;
    const wz = windVec ? windVec.wz || 0 : 0.4;
    const spd = st.speed * (1.6 + 2.1 * this._intensity);
    u.uVel.value.set(wx * spd + (wx >= 0 ? 1.2 : -1.2), st.fall, wz * spd);
    const zc = u.uZone.value;
    const gy = terrain ? terrain.sampleHeight(zc.x, zc.y) : 15;
    u.uCenter.value.set(zc.x, gy + 9, zc.y);
    u.uPx.value = Math.min(window.devicePixelRatio || 1, 2);
    if (st.stretch > 1.01) {
      // Screen-space wind angle so sand streaks line up with the wind.
      const a = this._a;
      const b = this._b;
      camera.getWorldDirection(this._f);
      a.copy(camera.position).addScaledVector(this._f, 25);
      b.set(a.x + wx, a.y, a.z + wz);
      a.project(camera);
      b.project(camera);
      const dx = (b.x - a.x) * (camera.aspect || 1);
      const dy = b.y - a.y;
      if (Math.abs(dx) + Math.abs(dy) > 1e-5) u.uAngle.value = Math.atan2(-dy, dx);
    }
  }

  getStats() {
    return {
      stage: this.stage,
      intensity: +this._intensity.toFixed(3),
      particles: this.points.visible ? this._drawCount : 0,
      biome: this.biome,
      quality: this.quality,
      reducedMotion: this.reducedMotion,
      haze: this._hazeStr,
    };
  }
}
