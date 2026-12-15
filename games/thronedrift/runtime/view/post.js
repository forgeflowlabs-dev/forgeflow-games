// Thronedrift — post-processing stack (v2.0): MSAA HDR scene -> bloom -> per-realm
// colour grade + vignette + chromatic/hit pulse + film grain -> tone map (OutputPass).
// Quality tiers: "low" bypasses the composer entirely (direct render), "medium"
// = bloom at 1/2 res without grain, "high" = full. An adaptive governor (see
// perf.js) can step the tier down when CPU frame cost climbs.

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

export const NEUTRAL_GRADE = {
  tint: [1, 1, 1], lift: [0, 0, 0], gain: 1.0, sat: 1.0, contrast: 1.0,
  vignette: 0.32, bloom: 0.45, bloomRadius: 0.55, bloomThreshold: 0.82,
};

// Sanitiser: runs BEFORE bloom. One NaN/Inf texel in the HDR buffer is smeared by the bloom mip chain into a
// big black blob (seen once in a boss fight); this swaps any non-finite texel for the mean of its finite
// neighbours and clamps absurd values, so a bad pixel can never poison the frame.
const ScrubShader = {
  uniforms: { tDiffuse: { value: null }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 800) } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uTexel; varying vec2 vUv;
    bool ok(vec3 c){ return c.r > -1.0e6 && c.r < 1.0e6 && c.g > -1.0e6 && c.g < 1.0e6 && c.b > -1.0e6 && c.b < 1.0e6; }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      if (!ok(c.rgb)) {
        vec3 acc = vec3(0.0); float n = 0.0;
        for (int i = 0; i < 4; i++) {
          vec2 o = (i == 0) ? vec2(1.5, 0.0) : (i == 1) ? vec2(-1.5, 0.0) : (i == 2) ? vec2(0.0, 1.5) : vec2(0.0, -1.5);
          vec3 t = texture2D(tDiffuse, vUv + o * uTexel).rgb;
          if (ok(t)) { acc += t; n += 1.0; }
        }
        c.rgb = n > 0.0 ? acc / n : vec3(0.0);
      }
      c.rgb = min(max(c.rgb, vec3(0.0)), vec3(48.0));
      gl_FragColor = vec4(c.rgb, 1.0);
    }`,
};

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTint: { value: new THREE.Vector3(1, 1, 1) },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    uGain: { value: 1 }, uSat: { value: 1 }, uContrast: { value: 1 },
    uVig: { value: 0.32 }, uHit: { value: 0 }, uHitCol: { value: new THREE.Vector3(1, 0.1, 0.1) },
    uCA: { value: 0 }, uGrain: { value: 0.025 }, uTime: { value: 0 }, uAspect: { value: 1.6 },
    uLow: { value: 0 }, uBlur: { value: 0 }, uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 800) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    uniform vec3 uTint,uLift,uHitCol; uniform float uGain,uSat,uContrast,uVig,uHit,uCA,uGrain,uTime,uAspect,uLow,uBlur; uniform vec2 uTexel;
    float h(vec2 p){ return fract(sin(dot(p,vec2(12.9898,78.233))+uTime)*43758.5453); }
    void main(){
      vec2 uv=vUv; vec2 d=uv-0.5;
      float ca=uCA*(0.4+dot(d,d)*3.0);
      vec3 c;
      c.r=texture2D(tDiffuse,uv+d*ca).r; c.g=texture2D(tDiffuse,uv).g; c.b=texture2D(tDiffuse,uv-d*ca).b;
      if (uBlur > 0.0) {                       // edge focus: the periphery softens, the action in the middle stays sharp
        float e = smoothstep(0.42, 1.0, length(d*vec2(uAspect,1.0))) * uBlur;
        if (e > 0.01) {
          vec3 acc = c; float r = e * 3.2;
          for (int i = 0; i < 8; i++) { float a = float(i) * 0.7853982; acc += texture2D(tDiffuse, uv + vec2(cos(a), sin(a)) * uTexel * r).rgb; }
          c = mix(c, acc / 9.0, min(1.0, e * 1.6));
        }
      }
      c=c*uTint*uGain+uLift;
      float l=dot(c,vec3(0.2126,0.7152,0.0722));
      c=mix(vec3(l),c,uSat);
      c=(c-0.18)*uContrast+0.18;
      vec2 q=d*vec2(uAspect,1.0);
      float v=smoothstep(0.35,1.05,length(q));
      c*=1.0-v*uVig;
      c=mix(c,c+uHitCol*0.5,uHit*smoothstep(0.25,1.0,length(q))*1.4);
      c+=(h(uv*vec2(1920.0,1080.0))-0.5)*uGrain*(1.0-uLow);
      gl_FragColor=vec4(max(c,0.0),1.0);
    }`,
};

export class Post {
  constructor(renderer, scene, camera) {
    this.renderer = renderer; this.scene = scene; this.camera = camera;
    this.tier = "high"; this.enabled = true; this.userPost = true; this.focus = true;
    this.hit = 0; this.ca = 0; this.hitCol = new THREE.Vector3(1, 0.1, 0.1);
    this.grade = { ...NEUTRAL_GRADE };
    this.target = { ...NEUTRAL_GRADE }; this.t = 0;
    this._build();
  }

  _size() {
    const r = this.renderer; const v = r.getSize(new THREE.Vector2());
    return { w: v.x, h: v.y, pr: r.getPixelRatio() };
  }

  _build() {
    const { w, h, pr } = this._size();
    const rt = new THREE.WebGLRenderTarget(w * pr, h * pr, { type: THREE.HalfFloatType, samples: this.tier === "high" ? 4 : 0 });
    this.composer = new EffectComposer(this.renderer, rt);
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.renderPass = new RenderPass(this.scene, this.camera);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(w / 2, h / 2), 0.45, 0.55, 0.82);
    this.scrubPass = new ShaderPass(ScrubShader);
    this.gradePass = new ShaderPass(GradeShader);
    this.outPass = new OutputPass();
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.scrubPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.gradePass);
    this.composer.addPass(this.outPass);
    this.gradePass.uniforms.uTexel.value.set(1 / Math.max(1, w * pr), 1 / Math.max(1, h * pr));
    this.scrubPass.uniforms.uTexel.value.copy(this.gradePass.uniforms.uTexel.value);
  }

  setTier(t) {
    if (t === this.tier) return;
    this.tier = t;
    this.enabled = t !== "low" && this.userPost;
    this.bloom.enabled = t !== "low";
    this.gradePass.uniforms.uLow.value = t === "high" ? 0 : 1;
    // MSAA only on high: rebuild the target
    const { w, h, pr } = this._size();
    const rt = this.composer.renderTarget1; const want = t === "high" ? 4 : 0;
    if (rt.samples !== want) {
      this.composer.renderTarget1.dispose(); this.composer.renderTarget2.dispose();
      this.composer.renderTarget1.samples = want; this.composer.renderTarget2.samples = want;
      this.composer.setSize(w, h);
    }
  }

  /** player master switch for the whole post stack (bloom + grade + vignette). Off = direct render. */
  setUserPost(on) { this.userPost = !!on; this.enabled = this.tier !== "low" && this.userPost; }
  setFocus(on) { this.focus = !!on; }

  /** realm grade; blended each frame so realm changes fade in */
  setGrade(g, snap = false) {
    this.target = { ...NEUTRAL_GRADE, ...(g || {}) };
    if (snap) this.grade = { ...this.target };
  }

  /** hurt / heavy-hit screen pulse. strength 0..1 */
  pulse(strength = 0.5, color = [1, 0.1, 0.1], ca = 0.004) {
    this.hit = Math.max(this.hit, strength);
    this.hitCol.set(color[0], color[1], color[2]);
    this.ca = Math.max(this.ca, ca * strength * 2);
  }

  resize(w, h) {
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.bloom.resolution.set(w / 2, h / 2);
    this.gradePass.uniforms.uAspect.value = w / h;
    const tx = 1 / Math.max(1, w * pr), ty = 1 / Math.max(1, h * pr);
    this.gradePass.uniforms.uTexel.value.set(tx, ty); this.scrubPass.uniforms.uTexel.value.set(tx, ty);
  }

  render(dt) {
    if (!this.enabled) { this.renderer.render(this.scene, this.camera); return; }
    this.t += dt;
    const k = Math.min(1, dt * 2.5), G = this.grade, T = this.target;
    const lerp = (a, b) => a + (b - a) * k;
    for (let i = 0; i < 3; i++) { G.tint[i] = lerp(G.tint[i], T.tint[i]); G.lift[i] = lerp(G.lift[i], T.lift[i]); }
    for (const key of ["gain", "sat", "contrast", "vignette", "bloom", "bloomRadius", "bloomThreshold"]) G[key] = lerp(G[key], T[key]);
    const u = this.gradePass.uniforms;
    u.uTint.value.set(G.tint[0], G.tint[1], G.tint[2]);
    u.uLift.value.set(G.lift[0], G.lift[1], G.lift[2]);
    u.uGain.value = G.gain; u.uSat.value = G.sat; u.uContrast.value = G.contrast; u.uVig.value = G.vignette;
    this.hit = Math.max(0, this.hit - dt * 2.4); this.ca = Math.max(0, this.ca - dt * 0.02);
    u.uHit.value = this.hit; u.uHitCol.value.copy(this.hitCol); u.uCA.value = this.ca;
    u.uTime.value = (this.t % 7) * 0.13;
    u.uBlur.value = this.focus && this.tier === "high" ? 0.55 : 0;
    this.bloom.strength = G.bloom; this.bloom.radius = G.bloomRadius; this.bloom.threshold = G.bloomThreshold;
    this.composer.render(dt);
  }
}
