/* Grid Rush — render.js
 * Render pipeline: image-based lighting (RoomEnvironment → PMREM, generated
 * locally), gradient sky dome with stars + horizon glow, MSAA HDR composer with
 * a deliberately restrained bloom (threshold high so only true light sources —
 * neon strips, thrusters, gates — glow; the owner rejected blown-out glare in
 * Neon Veil), quality presets and an adaptive fallback.
 */
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

export const QUALITY = {
  low: { dpr: 0.75, bloom: false, samples: 0, label: 'LOW' },
  medium: { dpr: 1.25, bloom: true, samples: 2, label: 'MEDIUM' },
  high: { dpr: 2, bloom: true, samples: 4, label: 'HIGH' },
};
const ORDER = ['low', 'medium', 'high'];

export class RenderPipeline {
  constructor(renderer, scene, camera) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.preset = 'high';
    this.bloomStrength = 0.55;
    this.composer = null;
    this.bloom = null;

    // Image-based lighting: gives clear-coat paint, metal and glass real reflections.
    try {
      const pmrem = new THREE.PMREMGenerator(renderer);
      this.envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
      pmrem.dispose();
      scene.environment = this.envTex;
      scene.environmentIntensity = 0.42;
    } catch (e) {
      console.warn('[render] environment map unavailable', e);
    }
  }

  /**
   * Per-circuit reflection environment: a dark dome in the circuit's sky colours
   * with a few neon light panels in its rail/accent colours. A generic bright
   * "studio" environment made metal walls read beige at night; this keeps
   * reflections on paint, glass and metal in the scene's own palette.
   */
  setEnvironment(def) {
    try {
      const env = new THREE.Scene();
      const dome = new THREE.SphereGeometry(10, 24, 12);
      const cols = new Float32Array(dome.attributes.position.count * 3);
      const top = new THREE.Color(def.skyTop);
      const hor = new THREE.Color(def.skyBot).multiplyScalar(1.4);
      const gnd = new THREE.Color(def.fog).multiplyScalar(0.5);
      const c = new THREE.Color();
      for (let i = 0; i < dome.attributes.position.count; i++) {
        const y = dome.attributes.position.getY(i) / 10;
        if (y >= 0) c.copy(hor).lerp(top, Math.min(1, y * 1.6));
        else c.copy(hor).lerp(gnd, Math.min(1, -y * 3));
        cols.set([c.r, c.g, c.b], i * 3);
      }
      dome.setAttribute('color', new THREE.BufferAttribute(cols, 3));
      env.add(new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
      const panel = (color, intensity, x, y, z, w, h) => {
        const m = new THREE.Mesh(
          new THREE.PlaneGeometry(w, h),
          new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
        );
        m.position.set(x, y, z);
        m.lookAt(0, 0, 0);
        env.add(m);
      };
      panel(def.rail, 3.2, -6, 1.2, 4, 7, 1.0);
      panel(def.accent, 3.0, 6, 1.6, -3, 6, 1.2);
      panel(def.rail, 2.4, 2, 0.6, 7, 9, 0.5);
      panel(0xffffff, 1.6, 0, 8, 0, 6, 6); // soft overhead key so dark paint still reads
      panel(def.accent, 2.0, -3, 3, -7, 4, 2);
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      const tex = pmrem.fromScene(env, 0.02).texture;
      pmrem.dispose();
      env.traverse((o) => {
        o.geometry?.dispose();
        o.material?.dispose();
      });
      if (this.envTex && this.envTex !== tex) this.envTex.dispose();
      this.envTex = tex;
      // Scenery gets only a faint share (big rough-metal walls would average the
      // neon panels into a flat olive/beige wash); karts opt in at full strength
      // via applyKartEnv().
      this.scene.environment = tex;
      this.scene.environmentIntensity = 0.22;
    } catch (e) {
      console.warn('[render] circuit environment unavailable', e);
    }
  }

  /** Give a kart's paint/glass/metal the full-strength circuit reflections. */
  applyKartEnv(root, intensity = 1.0) {
    if (!this.envTex || !root) return;
    root.traverse((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      for (const m of mats) {
        if (!m.isMeshStandardMaterial) continue;
        m.envMap = this.envTex;
        m.envMapIntensity = intensity;
        m.needsUpdate = true;
      }
    });
  }

  _w() {
    return Math.max(1, globalThis.innerWidth || 1280);
  }
  _h() {
    return Math.max(1, globalThis.innerHeight || 720);
  }

  setQuality(preset) {
    const q = QUALITY[preset] || QUALITY.high;
    this.preset = QUALITY[preset] ? preset : 'high';
    const dpr = Math.min(globalThis.devicePixelRatio || 1, q.dpr);
    this.renderer.setPixelRatio(preset === 'low' ? q.dpr : dpr);
    this.renderer.setSize(this._w(), this._h());
    if (this.composer) {
      this.composer.dispose?.();
      this.composer = null;
      this.bloom = null;
    }
    if (q.bloom) {
      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      const rt = new THREE.WebGLRenderTarget(size.x, size.y, {
        type: THREE.HalfFloatType,
        samples: q.samples,
      });
      const c = new EffectComposer(this.renderer, rt);
      c.setPixelRatio(this.renderer.getPixelRatio());
      c.setSize(this._w(), this._h());
      c.addPass(new RenderPass(this.scene, this.camera));
      // Bloom at half the drawing-buffer resolution on medium (cheaper, softer).
      const bw = preset === 'medium' ? size.x / 2 : size.x;
      const bh = preset === 'medium' ? size.y / 2 : size.y;
      this.bloom = new UnrealBloomPass(new THREE.Vector2(bw, bh), this.bloomStrength, 0.32, 0.82);
      c.addPass(this.bloom);
      c.addPass(new OutputPass());
      this.composer = c;
    }
    return this.preset;
  }

  setBloomStrength(v) {
    this.bloomStrength = v;
    if (this.bloom) {
      this.bloom.strength = v;
      this.bloom.enabled = v > 0.01;
    }
  }

  resize() {
    this.renderer.setSize(this._w(), this._h());
    if (this.composer) this.composer.setSize(this._w(), this._h());
  }

  render() {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  static lower(preset) {
    const i = ORDER.indexOf(preset);
    return i > 0 ? ORDER[i - 1] : null;
  }
}

/**
 * Adaptive quality: if the average frame time stays above budget for a few
 * seconds of actual racing, step the preset down once (never up on its own, so
 * it cannot oscillate). Returns the new preset or null.
 */
export class AdaptiveQuality {
  constructor() {
    this.ema = 1 / 60;
    this.badT = 0;
    this.warm = 0;
  }
  reset() {
    this.badT = 0;
    this.warm = 0;
  }
  sample(dt, racing) {
    if (!racing || dt <= 0 || dt > 0.25) return false; // ignore stalls/tab switches
    this.warm += dt;
    this.ema += (dt - this.ema) * 0.05;
    if (this.warm < 4) return false;
    if (this.ema > 1 / 47) this.badT += dt;
    else this.badT = Math.max(0, this.badT - dt * 2);
    if (this.badT > 3) {
      this.badT = 0;
      this.warm = 0;
      return true;
    }
    return false;
  }
}

const SKY_VERT = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // pinned to the far plane
  }`;
const SKY_FRAG = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uHorizon;
  uniform vec3 uGlow;
  uniform vec3 uGround;
  uniform float uStars;
  varying vec3 vDir;
  float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uTop, smoothstep(-0.02, 0.55, h));
    col = mix(col, uGround, smoothstep(0.0, -0.12, h));
    // warm city/neon glow hugging the horizon
    col += uGlow * exp(-abs(h - 0.02) * 16.0) * 0.55;
    // sparse twinkle-free stars above the haze
    if (h > 0.12) {
      vec3 g = floor(d * 420.0);
      float s = hash(g);
      float star = step(0.9965, s) * smoothstep(0.12, 0.4, h);
      col += vec3(star) * (0.5 + 0.5 * hash(g + 3.1)) * uStars;
    }
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/** Big gradient sky dome; follow the camera each frame (sky.position.copy(cam)). */
export function makeSky() {
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uTop: { value: new THREE.Color(0x0a0618) },
      uHorizon: { value: new THREE.Color(0x4a1238) },
      uGlow: { value: new THREE.Color(0xff2bd6) },
      uGround: { value: new THREE.Color(0x05030a) },
      uStars: { value: 1 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(100, 32, 16), mat);
  sky.frustumCulled = false;
  sky.renderOrder = -10;
  sky.name = 'sky';
  return sky;
}

export function paintSky(sky, def) {
  const u = sky.material.uniforms;
  u.uTop.value.setHex(def.skyTop);
  u.uHorizon.value.setHex(def.skyBot);
  u.uGlow.value.setHex(def.accent).multiplyScalar(0.35);
  u.uGround.value.setHex(def.fog).multiplyScalar(0.6);
  // brighter skies (Glass Harbor dusk) get fewer stars
  const c = new THREE.Color(def.skyTop);
  u.uStars.value = c.r + c.g + c.b > 0.25 ? 0.25 : 1;
}
