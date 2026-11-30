/**
 * Post-processing — the finishing pass over the raw forward render.
 *
 * Measured before this existed: 1.40 ms/frame GPU-inclusive at 1920x1080 on an
 * RTX A2000 Laptop, against a 16.6 ms budget at 60 Hz. Roughly 15 ms of unused
 * headroom, and the image was reading flat: sunlight on bronze made no bloom,
 * fighters cast a shadow but had no contact darkening tying them to the sand,
 * and a midday desert arena had no atmosphere at the edges of frame.
 *
 * WHY A COMPOSER IS SAFE HERE
 * The one real cost of EffectComposer is losing the driver's MSAA, because you
 * render into an offscreen target instead of the default framebuffer. WebGL2
 * gives that back: a WebGLRenderTarget with `samples` is multisampled, so edge
 * quality is preserved rather than traded for bloom.
 *
 * TONE MAPPING MOVES.
 * Once a composer is in play, ACES must run ONCE, at the very end, on the
 * accumulated HDR result — not on the render pass and again on output. That is
 * exactly what OutputPass does: it reads `renderer.toneMapping` and
 * `toneMappingExposure` and applies them last. boot.js keeps driving
 * `toneMappingExposure` per frame from the sky, and it keeps working, because
 * OutputPass reads that live value. Applying it twice is what turns a sunset
 * into a white page.
 *
 * Everything degrades. `enabled === false` restores a plain
 * `renderer.render(scene, camera)` with no behavioural change, and any pass
 * that fails to construct is skipped rather than taking the frame down — a
 * CDN hiccup on one addon must not cost the player the whole game.
 */

import * as THREE from "three";

// Passes are imported dynamically so a single failed CDN fetch degrades to the
// plain renderer instead of throwing during module evaluation and blanking the
// canvas before the loading overlay has even cleared.
let EffectComposer, RenderPass, UnrealBloomPass, OutputPass, ShaderPass;

async function loadPasses() {
  const base = "three/addons/postprocessing/";
  [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }, { ShaderPass }] =
    await Promise.all([
      import(base + "EffectComposer.js"),
      import(base + "RenderPass.js"),
      import(base + "UnrealBloomPass.js"),
      import(base + "OutputPass.js"),
      import(base + "ShaderPass.js"),
    ]);
}

/**
 * Grade + vignette, one full-screen triangle's worth of work.
 *
 * Deliberately restrained. The arena is a real place with real reference: warm
 * bounce off ochre sand into the shadow side of everything, and a slight cool
 * fall-off toward the stone. Pushing further than this makes it look like a
 * filter rather than light.
 */
const GradeShader = {
  uniforms: {
    tDiffuse:   { value: null },
    uTexel:     { value: new THREE.Vector2(1 / 1280, 1 / 720) },  // 1/size, for the edge filter
    uVignette:  { value: 0.42 },   // 0 = none
    uWarmth:    { value: 0.055 },  // warm lift in the low end (sand bounce)
    uContrast:  { value: 1.055 },
    uSaturation:{ value: 1.06 },
    uDust:      { value: 0.0 },    // raised during a bout: haze kicked off the sand
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    uniform sampler2D tDiffuse;
    uniform vec2 uTexel;
    uniform float uVignette, uWarmth, uContrast, uSaturation, uDust;
    varying vec2 vUv;

  #ifdef USE_FXAA
    // FXAA-class edge filter (the classic 9-tap "FXAA lite": four diagonal
    // luma taps find the edge direction, two/four taps along it blend it).
    // Used on the integrated budget INSTEAD of multisampling: one extra
    // handful of texture reads in a pass that already runs, against a 4x
    // multisampled half-float buffer that cost ~40% of the GPU frame there.
    // The input is linear HDR, so luma is taken on a cheap tonemapped proxy —
    // otherwise a sun glint would swamp every threshold. textureLod, not
    // texture2D: the taps sit inside a branch, where implicit derivatives are
    // undefined.
    float fxLuma(vec3 c) { float l = dot(c, vec3(0.299, 0.587, 0.114)); return l / (1.0 + l); }
    vec3 fxTap(vec2 uv) { return textureLod(tDiffuse, uv, 0.0).rgb; }
    vec3 fxaa(vec2 uv, vec3 rgbM) {
      vec2 px = uTexel;
      vec3 rgbNW = fxTap(uv + vec2(-1.0, -1.0) * px);
      vec3 rgbNE = fxTap(uv + vec2( 1.0, -1.0) * px);
      vec3 rgbSW = fxTap(uv + vec2(-1.0,  1.0) * px);
      vec3 rgbSE = fxTap(uv + vec2( 1.0,  1.0) * px);
      float lNW = fxLuma(rgbNW), lNE = fxLuma(rgbNE), lSW = fxLuma(rgbSW), lSE = fxLuma(rgbSE), lM = fxLuma(rgbM);
      float lMin = min(lM, min(min(lNW, lNE), min(lSW, lSE)));
      float lMax = max(lM, max(max(lNW, lNE), max(lSW, lSE)));
      // Flat area: nothing to smooth (most of the screen exits here).
      if (lMax - lMin < max(0.0312, lMax * 0.125)) return rgbM;
      vec2 dir = vec2(-((lNW + lNE) - (lSW + lSE)), (lNW + lSW) - (lNE + lSE));
      float dirReduce = max((lNW + lNE + lSW + lSE) * (0.25 * (1.0 / 8.0)), 1.0 / 128.0);
      float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
      dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * px;
      vec3 rgbA = 0.5 * (fxTap(uv + dir * (1.0 / 3.0 - 0.5)) + fxTap(uv + dir * (2.0 / 3.0 - 0.5)));
      vec3 rgbB = rgbA * 0.5 + 0.25 * (fxTap(uv - dir * 0.5) + fxTap(uv + dir * 0.5));
      float lB = fxLuma(rgbB);
      return (lB < lMin || lB > lMax) ? rgbA : rgbB;
    }
  #endif

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      vec3 c = texel.rgb;
    #ifdef USE_FXAA
      c = fxaa(vUv, c);
    #endif

      // Warm bounce, weighted into the shadows so highlights stay neutral.
      float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c += vec3(uWarmth, uWarmth * 0.62, uWarmth * 0.18) * (1.0 - luma);

      // Contrast about mid-grey, then saturation about luma.
      c = (c - 0.5) * uContrast + 0.5;
      c = mix(vec3(dot(c, vec3(0.2126, 0.7152, 0.0722))), c, uSaturation);

      // Airborne dust: lifts the black point slightly and warms it. Driven by
      // the bout so the arena literally gets hazier as the sand is churned.
      c = mix(c, c + vec3(0.055, 0.040, 0.022), uDust);

      // Vignette on a squared radial falloff — cheap, and it pulls the eye to
      // the centre of the sand where the fight is.
      vec2 p = vUv - 0.5;
      float r = dot(p, p);
      c *= 1.0 - uVignette * r * 1.25;

      gl_FragColor = vec4(max(c, 0.0), texel.a);
    }
  `,
};

export class Post {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   * @param {object} opts
   *   quality  "low"|"medium"|"high"|"ultra"
   *   samples  multisampling of the SCENE buffer (0 = none). Default follows
   *            the tier as it always has: 2 on medium, 4 above.
   *   fxaa     true = cheap edge filter in the grade pass (the integrated
   *            budget, which runs with samples 0).
   */
  constructor(renderer, scene, camera, { quality = "high", samples = null, fxaa = false } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.samples = samples == null ? (quality === "medium" ? 2 : 4) : samples;
    this.fxaa = !!fxaa;
    this._sceneRT = null;
    this.composer = null;
    this.bloom = null;
    this.grade = null;
    this.enabled = false;
    this.ready = false;
    this._dust = 0;
    this._shake = { t: 0, dur: 0, amp: 0 };
  }

  /** Build the chain. Safe to await; never throws. */
  async init() {
    // "low" is an explicit opt-out: the tier exists for machines that are
    // already struggling, and post is the first thing that should go.
    if (this.quality === "low") return false;
    try {
      if (!EffectComposer) await loadPasses();

      const size = this.renderer.getDrawingBufferSize(new THREE.Vector2());
      // Two half-float ping-pong buffers (HDR headroom so bloom has something
      // to find). Created WITHOUT multisampling: only the buffer the scene is
      // drawn into needs it (set below). The composer clones the target it is
      // handed, so a multisampled target here used to make BOTH full-screen
      // float buffers 4x — the grade/output passes are full-screen quads that
      // gain nothing from it, and on an integrated chip that alone was ~40%
      // of the GPU frame (audit 2026-11-29, toggles run).
      const target = new THREE.WebGLRenderTarget(size.x, size.y, {
        type: THREE.HalfFloatType,
        samples: 0,
      });

      this.composer = new EffectComposer(this.renderer, target);
      // The sizes handed to resize() are ALREADY in drawing-buffer pixels
      // (CSS size x the renderer's pixel ratio). EffectComposer multiplies by
      // the renderer's pixel ratio a second time unless told otherwise, which
      // made the post buffers 1.56x the canvas's pixels (1760x914 for a
      // 1408x731 canvas): accidental supersampling the GPU paid for on every
      // pass. Must happen before addPass, which sizes each pass with it.
      this.composer.setPixelRatio(1);

      // RenderPass draws into the composer's readBuffer, and the chain below
      // swaps exactly twice per frame (grade, output), so the scene lands in
      // the same buffer every frame: renderTarget2. That one — and only that
      // one — is multisampled. render() re-asserts the parity each frame so a
      // future pass that changes the swap count cannot silently move the scene
      // into the plain buffer.
      const rtScene = this.composer.renderTarget2;
      const rtPlain = this.composer.renderTarget1;
      rtScene.samples = this.samples;
      // Nothing samples scene depth after the scene pass, so a multisampled
      // depth buffer need not be resolved (three then invalidates it instead).
      rtScene.resolveDepthBuffer = false;
      // The other buffer only ever receives full-screen quads: no depth at all.
      rtPlain.depthBuffer = false;
      this._sceneRT = rtScene;

      this.composer.addPass(new RenderPass(this.scene, this.camera));

      // Bloom: threshold high enough that only genuine speculars and the sun
      // disc bloom. A low threshold makes bright sand glow, which reads as fog.
      this.bloom = new UnrealBloomPass(
        new THREE.Vector2(size.x, size.y),
        this.quality === "ultra" ? 0.38 : 0.30,   // strength
        0.55,                                      // radius
        0.86                                       // threshold
      );
      this.composer.addPass(this.bloom);

      this.grade = new ShaderPass(this.fxaa ? { ...GradeShader, defines: { USE_FXAA: 1 } } : GradeShader);
      this.grade.uniforms.uTexel.value.set(1 / Math.max(1, size.x), 1 / Math.max(1, size.y));
      this.composer.addPass(this.grade);

      // MUST be last: applies renderer.toneMapping + exposure once, on the
      // accumulated result, then converts to the output colour space.
      this.composer.addPass(new OutputPass());

      this.enabled = true;
      this.ready = true;
      return true;
    } catch (e) {
      console.warn("[post] disabled — falling back to direct render:", e && e.message);
      this.composer = null;
      this.enabled = false;
      return false;
    }
  }

  setQuality(q) {
    this.quality = q;
    if (q === "low") { this.enabled = false; return; }
    if (this.bloom) this.bloom.strength = q === "ultra" ? 0.38 : 0.30;
    this.enabled = !!this.composer;
  }

  setEnabled(on) { this.enabled = !!on && !!this.composer; }

  /**
   * Dust haze, 0..1. The bout raises this as the sand is churned so the arena
   * visibly thickens over a long fight instead of staying pristine.
   */
  setDust(v) { this._dust = Math.max(0, Math.min(1, v)); }

  /**
   * A screen-space impact punch: a brief contrast/vignette bite on the frame.
   *
   * Deliberately NOT a camera shake. CombatCamera.addShake already owns moving
   * the camera, and a second system nudging the same transform would fight the
   * damping it does to keep a fight readable. This is the other half of the
   * effect — the image reacting, not the lens moving — so the two layer
   * instead of competing.
   */
  impact(amp = 1, dur = 0.22) {
    // Strongest wins rather than summing; a flurry should not stack into an
    // unreadable strobe.
    if (amp * dur >= this._shake.amp * Math.max(this._shake.dur - this._shake.t, 0)) {
      this._shake = { t: 0, dur, amp: Math.min(amp, 1.4) };
    }
  }

  /** @param w,h drawing-buffer pixels (CSS size x pixel ratio), used as-is. */
  resize(w, h) {
    w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloom && this.bloom.resolution) this.bloom.resolution.set(w, h);
    if (this.grade) this.grade.uniforms.uTexel.value.set(1 / w, 1 / h);
  }

  /**
   * Persistent low-health screen state. 0 = healthy, 1 = at death's door:
   * the vignette closes in and colour drains. Being near death finally LOOKS
   * like something beyond a 15 px bar in the corner.
   */
  setDanger(f) { this._danger = Math.max(0, Math.min(1, f)); }

  update(dt) {
    if (!this.grade) return;
    const u = this.grade.uniforms;
    // Ease toward the target so haze builds and clears smoothly.
    u.uDust.value += (this._dust - u.uDust.value) * Math.min(1, dt * 1.6);

    const s = this._shake;
    let punch = 0;
    if (s.dur > 0) {
      s.t += dt;
      if (s.t >= s.dur) this._shake = { t: 0, dur: 0, amp: 0 };
      else { const k = 1 - s.t / s.dur; punch = s.amp * k * k; }
    }
    // Bite the vignette in and lift contrast for the duration of the punch.
    const danger = this._danger || 0;
    u.uVignette.value = 0.42 + punch * 0.30 + danger * 0.26;
    u.uContrast.value = 1.055 + punch * 0.085;
    u.uSaturation.value = 1.06 - danger * 0.30;
  }

  /** Draw one frame. Falls back to a plain render whenever post is off. */
  render() {
    if (this.enabled && this.composer) {
      // Keep the scene in the multisampled buffer (see init).
      if (this._sceneRT && this.composer.readBuffer !== this._sceneRT) this.composer.swapBuffers();
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }

  stats() {
    return {
      enabled: this.enabled, ready: this.ready, quality: this.quality,
      samples: this.samples, fxaa: this.fxaa,
      size: this.composer ? [this.composer.renderTarget1.width, this.composer.renderTarget1.height] : null,
      passes: this.composer ? this.composer.passes.length : 0,
      bloomStrength: this.bloom ? this.bloom.strength : null,
      dust: this.grade ? +this.grade.uniforms.uDust.value.toFixed(3) : null,
    };
  }
}
