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
 * THE CHAIN (presentation spec PD-01, 2026-11-30)
 *   scene (HDR, linear) -> bloom -> FinalPass
 * FinalPass is ONE full-screen pass that does, in order: the FXAA-class edge
 * filter on the HDR input (integrated budget only), adds the bloom, applies
 * exposure + ACES Filmic + the sRGB transfer (the same chunks OutputPass
 * uses), and only THEN grades, in display space. It replaced two passes: a
 * grade on LINEAR HDR before tone mapping, and OutputPass.
 *
 * Why the grade moved: the old one added a warm lift (0.055, 0.034, 0.010) to
 * linear black and pivoted contrast on linear 0.5 (mid-grey is 0.18), which
 * pushed every dark blue value below zero. After ACES, black came out orange
 * — measured in the rig (2026-11-30, v1 afternoon fight, Intel): darkest 1 %
 * of the frame (43.7, 20.4, 0.0), 0 % cool pixels, podium saturation 0.73;
 * the same frame with that pass switched off: (0, 0, 0), 5.5 % cool, 0.47.
 * No lighting change could fix the picture while it ran.
 *
 * Tone mapping still runs ONCE, at the very end, on the accumulated HDR
 * result. boot.js keeps driving `renderer.toneMappingExposure` per preset and
 * FinalPass reads the live value every frame, exactly as OutputPass did.
 *
 * Bloom is tiered. Discrete/unknown GPUs keep UnrealBloomPass (threshold 1.0,
 * so sunlit sand never blooms — only speculars, sparks and the sun). The
 * integrated budget gets a three-level chain (bright-pass + 13-tap down to 1/4,
 * down to 1/8 and 1/16, two tent upsamples): five small draws over about a
 * twelfth of the frame's pixels in total, composited inside FinalPass.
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
let EffectComposer, RenderPass, UnrealBloomPass, FullScreenQuad;

async function loadPasses() {
  const base = "three/addons/postprocessing/";
  [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { FullScreenQuad }] =
    await Promise.all([
      import(base + "EffectComposer.js"),
      import(base + "RenderPass.js"),
      import(base + "UnrealBloomPass.js"),
      import(base + "Pass.js"),
    ]);
}

// All post shaders are RawShaderMaterial / GLSL 3: nothing of three's own
// prefix (tone mapping, output colour space) is injected behind our back, so
// tone mapping and the sRGB transfer happen exactly once, where written.
const FS_VERT = /* glsl */`
  precision highp float;
  uniform mat4 modelViewMatrix;
  uniform mat4 projectionMatrix;
  in vec3 position;
  in vec2 uv;
  out vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

function rawMaterial(fragmentShader, uniforms, defines = {}) {
  return new THREE.RawShaderMaterial({
    glslVersion: THREE.GLSL3,
    vertexShader: FS_VERT,
    fragmentShader,
    uniforms,
    defines,
    depthTest: false,
    depthWrite: false,
  });
}

/**
 * The final pass: edge filter (integrated) + bloom + exposure/ACES/sRGB +
 * display-space grade + vignette + dither.
 *
 * Grade, in display space (0..1 after tone mapping), per spec 3.5:
 *   split tone   cool shadows (-0.010, 0, +0.018) fading out by luma 0.45,
 *                warm highlights (+0.015, +0.006, -0.012) from luma 0.55;
 *   contrast     mix toward smoothstep(c) by uContrast (0.18 at rest);
 *   saturation   1.08 (minus up to 0.30 from setDanger);
 *   dust         a veil toward uDustColor, at most 0.10 x uDust, weighted
 *                toward the highlights so it can never lift black by more
 *                than 0.02;
 *   vignette     0.30 at rest, plus the impact punch and danger terms;
 *   dither       +-0.5/255 against banding in the sky and the shade.
 * Rule (tested by Post.probeBlack): an HDR input of 0 leaves this pass at or
 * below 6/255 in every channel with uDust = 0.
 */
const FINAL_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D tDiffuse;
  uniform sampler2D tBloom;
  uniform vec2 uTexel;
  uniform float uBloom, uVignette, uContrast, uSaturation, uDust;
  uniform vec3 uDustColor;
  in vec2 vUv;
  out vec4 fragColor;

  #include <tonemapping_pars_fragment>
  #include <colorspace_pars_fragment>

#ifdef USE_FXAA
  // FXAA-class edge filter (the classic 9-tap "FXAA lite": four diagonal
  // luma taps find the edge direction, two/four taps along it blend it).
  // Used on the integrated budget INSTEAD of multisampling: one extra
  // handful of texture reads in a pass that already runs, against a 4x
  // multisampled half-float buffer that cost ~40% of the GPU frame there.
  // The input is linear HDR, so luma is taken on a cheap tonemapped proxy —
  // otherwise a sun glint would swamp every threshold. textureLod, not
  // texture: the taps sit inside a branch, where implicit derivatives are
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

  const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

  void main() {
    vec3 c = texture(tDiffuse, vUv).rgb;
  #ifdef USE_FXAA
    c = fxaa(vUv, c);
  #endif
  #ifdef USE_BLOOM_TEX
    c += texture(tBloom, vUv).rgb * uBloom;
  #endif

    // Exposure + tone mapping (the renderer's operator; ACES Filmic here).
  #if defined( LINEAR_TONE_MAPPING )
    c = LinearToneMapping(c);
  #elif defined( REINHARD_TONE_MAPPING )
    c = ReinhardToneMapping(c);
  #elif defined( CINEON_TONE_MAPPING )
    c = CineonToneMapping(c);
  #elif defined( ACES_FILMIC_TONE_MAPPING )
    c = ACESFilmicToneMapping(c);
  #elif defined( AGX_TONE_MAPPING )
    c = AgXToneMapping(c);
  #elif defined( NEUTRAL_TONE_MAPPING )
    c = NeutralToneMapping(c);
  #endif
  #ifdef SRGB_TRANSFER
    c = sRGBTransferOETF(vec4(c, 1.0)).rgb;
  #endif
    c = clamp(c, 0.0, 1.0);

    // --- grade, display space ---------------------------------------------
    float l = dot(c, LUMA);
    c += vec3(-0.010, 0.0, 0.018) * (1.0 - smoothstep(0.0, 0.45, l))
       + vec3(0.015, 0.006, -0.012) * smoothstep(0.55, 1.0, l);
    c = clamp(c, 0.0, 1.0);
    c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
    l = dot(c, LUMA);
    c = mix(vec3(l), c, uSaturation);
    c = mix(c, uDustColor, uDust * 0.10 * (0.4 + 0.6 * l));

    vec2 p = vUv - 0.5;
    c *= 1.0 - uVignette * dot(p, p) * 1.25;

    float n = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
    c += (n - 0.5) / 255.0;
    fragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
  }
`;

// --- integrated-tier bloom: three levels -----------------------------------

// 13-tap "dual box" downsample (Jimenez, CoD:AW). With BRIGHT defined it is
// also the bright pass: a soft-kneed threshold on the averaged colour, so only
// values above ~1.0 linear (speculars, sparks, the sun disc) survive — sunlit
// sand sits near 0.5 and contributes nothing.
const DOWN_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D tSrc;
  uniform vec2 uSrcTexel;
  uniform float uThreshold, uKnee;
  in vec2 vUv;
  out vec4 fragColor;
  vec3 T(vec2 o) { return texture(tSrc, vUv + o * uSrcTexel).rgb; }
  void main() {
    vec3 c = T(vec2(0.0)) * 0.125
      + (T(vec2(-2.0, 2.0)) + T(vec2(2.0, 2.0)) + T(vec2(-2.0, -2.0)) + T(vec2(2.0, -2.0))) * 0.03125
      + (T(vec2(0.0, 2.0)) + T(vec2(-2.0, 0.0)) + T(vec2(2.0, 0.0)) + T(vec2(0.0, -2.0))) * 0.0625
      + (T(vec2(-1.0, 1.0)) + T(vec2(1.0, 1.0)) + T(vec2(-1.0, -1.0)) + T(vec2(1.0, -1.0))) * 0.125;
  #ifdef BRIGHT
    c = min(c, vec3(64.0));
    float br = max(c.r, max(c.g, c.b));
    float rq = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    rq = rq * rq / (4.0 * uKnee + 1e-4);
    c *= max(rq, br - uThreshold) / max(br, 1e-4);
  #endif
    fragColor = vec4(c, 1.0);
  }
`;

// 9-tap tent upsample of the lower level, added to the level above it.
const UP_FRAG = /* glsl */`
  precision highp float;
  uniform sampler2D tLow;
  uniform sampler2D tHigh;
  uniform vec2 uLowTexel;
  in vec2 vUv;
  out vec4 fragColor;
  vec3 T(vec2 o) { return texture(tLow, vUv + o * uLowTexel).rgb; }
  void main() {
    vec3 s = T(vec2(0.0)) * 4.0
      + (T(vec2(-1.0, 0.0)) + T(vec2(1.0, 0.0)) + T(vec2(0.0, -1.0)) + T(vec2(0.0, 1.0))) * 2.0
      + (T(vec2(-1.0, -1.0)) + T(vec2(1.0, -1.0)) + T(vec2(-1.0, 1.0)) + T(vec2(1.0, 1.0)));
    fragColor = vec4(texture(tHigh, vUv).rgb + s * (1.0 / 16.0), 1.0);
  }
`;

/**
 * Integrated-tier bloom (spec 3.5). Duck-types an EffectComposer pass: it reads
 * the scene buffer, writes only its own small targets, never swaps, and
 * FinalPass samples `texture`. `renderTargetBright` is the 1/4 level, named
 * like UnrealBloomPass's so the rig's toggles script can report its size.
 */
class LiteBloomPass {
  constructor({ threshold = 1.0, knee = 0.5 } = {}) {
    this.enabled = true;
    this.needsSwap = false;
    this.clear = false;
    this.renderToScreen = false;
    const mk = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.rtA = mk(); this.rtB = mk(); this.rtC = mk(); this.rtB2 = mk(); this.rtA2 = mk();
    this.renderTargetBright = this.rtA;
    this.texture = this.rtA2.texture;
    this.down = rawMaterial(DOWN_FRAG, {
      tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() },
      uThreshold: { value: threshold }, uKnee: { value: knee },
    });
    this.bright = rawMaterial(DOWN_FRAG, {
      tSrc: { value: null }, uSrcTexel: { value: new THREE.Vector2() },
      uThreshold: { value: threshold }, uKnee: { value: knee },
    }, { BRIGHT: 1 });
    this.up = rawMaterial(UP_FRAG, { tLow: { value: null }, tHigh: { value: null }, uLowTexel: { value: new THREE.Vector2() } });
    this.quad = new FullScreenQuad(null);
  }

  setSize(w, h) {
    const s = (d) => [Math.max(1, Math.round(w / d)), Math.max(1, Math.round(h / d))];
    this.rtA.setSize(...s(4)); this.rtA2.setSize(...s(4));
    this.rtB.setSize(...s(8)); this.rtB2.setSize(...s(8));
    this.rtC.setSize(...s(16));
  }

  _draw(renderer, mat, target) {
    this.quad.material = mat;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }

  render(renderer, writeBuffer, readBuffer) {
    const src = readBuffer;
    const b = this.bright.uniforms, d = this.down.uniforms, u = this.up.uniforms;
    b.tSrc.value = src.texture; b.uSrcTexel.value.set(1 / src.width, 1 / src.height);
    this._draw(renderer, this.bright, this.rtA);
    d.tSrc.value = this.rtA.texture; d.uSrcTexel.value.set(1 / this.rtA.width, 1 / this.rtA.height);
    this._draw(renderer, this.down, this.rtB);
    d.tSrc.value = this.rtB.texture; d.uSrcTexel.value.set(1 / this.rtB.width, 1 / this.rtB.height);
    this._draw(renderer, this.down, this.rtC);
    u.tLow.value = this.rtC.texture; u.tHigh.value = this.rtB.texture; u.uLowTexel.value.set(1 / this.rtC.width, 1 / this.rtC.height);
    this._draw(renderer, this.up, this.rtB2);
    u.tLow.value = this.rtB2.texture; u.tHigh.value = this.rtA.texture; u.uLowTexel.value.set(1 / this.rtB2.width, 1 / this.rtB2.height);
    this._draw(renderer, this.up, this.rtA2);
  }

  dispose() {
    for (const t of [this.rtA, this.rtB, this.rtC, this.rtB2, this.rtA2]) t.dispose();
    this.down.dispose(); this.bright.dispose(); this.up.dispose(); this.quad.dispose();
  }
}

/** Exposure + tone mapping + sRGB + grade, one full-screen pass. */
class FinalPass {
  constructor({ fxaa = false, bloomTex = null } = {}) {
    this.enabled = true;
    this.needsSwap = true;
    this.clear = false;
    this.renderToScreen = false;
    this.bloomTex = bloomTex;     // LiteBloomPass, or null (Unreal composites itself)
    this.uniforms = {
      tDiffuse: { value: null },
      tBloom: { value: null },
      uTexel: { value: new THREE.Vector2(1 / 1280, 1 / 720) },  // 1/size, for the edge filter
      toneMappingExposure: { value: 1 },
      uBloom: { value: 0.22 },
      uVignette: { value: 0.30 },
      uContrast: { value: 0.18 },
      uSaturation: { value: 1.08 },
      uDust: { value: 0.0 },
      uDustColor: { value: new THREE.Color(0.80, 0.70, 0.56) },  // display-space sand dust
    };
    this._baseDefines = {};
    if (fxaa) this._baseDefines.USE_FXAA = 1;
    if (bloomTex) this._baseDefines.USE_BLOOM_TEX = 1;
    this.material = rawMaterial(FINAL_FRAG, this.uniforms, { ...this._baseDefines });
    this.quad = new FullScreenQuad(this.material);
    this._outputColorSpace = null;
    this._toneMapping = null;
  }

  setSize(w, h) { this.uniforms.uTexel.value.set(1 / Math.max(1, w), 1 / Math.max(1, h)); }

  /** Same define logic as three's OutputPass, so the operator follows the renderer. */
  _syncDefines(renderer) {
    if (this._outputColorSpace === renderer.outputColorSpace && this._toneMapping === renderer.toneMapping) return;
    this._outputColorSpace = renderer.outputColorSpace;
    this._toneMapping = renderer.toneMapping;
    const d = { ...this._baseDefines };
    if (THREE.ColorManagement.getTransfer(this._outputColorSpace) === THREE.SRGBTransfer) d.SRGB_TRANSFER = "";
    const tm = this._toneMapping;
    if (tm === THREE.LinearToneMapping) d.LINEAR_TONE_MAPPING = "";
    else if (tm === THREE.ReinhardToneMapping) d.REINHARD_TONE_MAPPING = "";
    else if (tm === THREE.CineonToneMapping) d.CINEON_TONE_MAPPING = "";
    else if (tm === THREE.ACESFilmicToneMapping) d.ACES_FILMIC_TONE_MAPPING = "";
    else if (tm === THREE.AgXToneMapping) d.AGX_TONE_MAPPING = "";
    else if (tm === THREE.NeutralToneMapping) d.NEUTRAL_TONE_MAPPING = "";
    this.material.defines = d;
    this.material.needsUpdate = true;
  }

  render(renderer, writeBuffer, readBuffer) {
    this._syncDefines(renderer);
    const u = this.uniforms;
    u.tDiffuse.value = readBuffer.texture;
    u.toneMappingExposure.value = renderer.toneMappingExposure;
    if (this.bloomTex) {
      u.tBloom.value = this.bloomTex.texture;
      if (!this.bloomTex.enabled) u.uBloom.value = 0;
    }
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  dispose() { this.material.dispose(); this.quad.dispose(); }
}

export class Post {
  /**
   * @param {THREE.WebGLRenderer} renderer
   * @param {THREE.Scene} scene
   * @param {THREE.Camera} camera
   * @param {object} opts
   *   quality  "low"|"medium"|"high"|"ultra"
   *   samples  multisampling of the SCENE buffer (0 = none). Default follows
   *            the tier as it always has: 2 on medium, 4 above.
   *   fxaa     true = cheap edge filter in the final pass (the integrated
   *            budget, which runs with samples 0).
   *   bloom    "unreal" (UnrealBloomPass, default) | "lite" (the three-level
   *            chain for the integrated budget)
   */
  constructor(renderer, scene, camera, { quality = "high", samples = null, fxaa = false, bloom = "unreal" } = {}) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.samples = samples == null ? (quality === "medium" ? 2 : 4) : samples;
    this.fxaa = !!fxaa;
    this.bloomKind = bloom === "lite" ? "lite" : "unreal";
    this._sceneRT = null;
    this.composer = null;
    this.bloom = null;
    this.grade = null;      // the FinalPass (named for the old grade pass: toggles and probes use it)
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
      // float buffers 4x — the final pass is a full-screen quad that gains
      // nothing from it, and on an integrated chip that alone was ~40% of the
      // GPU frame (audit 2026-11-29, toggles run).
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

      // RenderPass draws into the composer's readBuffer. The chain now swaps
      // ONCE per frame (FinalPass), so render() swaps back before every frame
      // to keep the scene landing in renderTarget2 — that one, and only that
      // one, is multisampled.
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

      // Bloom: threshold 1.0 linear, so only genuine speculars, sparks and the
      // sun disc bloom. A low threshold makes bright sand glow, which reads as fog.
      if (this.bloomKind === "lite") {
        this.bloom = new LiteBloomPass({ threshold: 1.0, knee: 0.5 });
      } else {
        this.bloom = new UnrealBloomPass(
          new THREE.Vector2(size.x, size.y),
          this.quality === "ultra" ? 0.38 : 0.30,   // strength
          0.55,                                      // radius
          1.0                                        // threshold
        );
      }
      this.composer.addPass(this.bloom);

      // MUST be last: exposure + tone mapping + output colour space, once, on
      // the accumulated result; then the display-space grade.
      this.grade = new FinalPass({ fxaa: this.fxaa, bloomTex: this.bloomKind === "lite" ? this.bloom : null });
      this.composer.addPass(this.grade);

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
    if (this.bloom && this.bloomKind === "unreal") this.bloom.strength = q === "ultra" ? 0.38 : 0.30;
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
    if (this.composer) this.composer.setSize(w, h);   // sizes every pass, FinalPass's texel included
    if (this.bloom && this.bloom.resolution) this.bloom.resolution.set(w, h);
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
    u.uVignette.value = 0.30 + punch * 0.30 + danger * 0.26;
    u.uContrast.value = 0.18 + punch * 0.20;
    u.uSaturation.value = 1.08 - danger * 0.30;
    if (this.bloomKind === "lite") u.uBloom.value = this.bloom && this.bloom.enabled ? 0.22 : 0;
  }

  /** Draw one frame. Falls back to a plain render whenever post is off. */
  render() {
    if (this.enabled && this.composer) {
      // Keep the scene in the multisampled buffer (see init).
      if (this._sceneRT && this.composer.readBuffer !== this._sceneRT) this.composer.swapBuffers();
      this.composer.render();
    } else this.renderer.render(this.scene, this.camera);
  }

  /**
   * The black-level rule of spec 3.5, measured on the GPU: feed FinalPass an
   * all-zero HDR input (dust 0, no bloom, at rest) and read back the output.
   * Returns the max channel in 0..255; must be <= 6. Restores all state.
   */
  probeBlack() {
    if (!this.grade) return null;
    const r = this.renderer, g = this.grade, u = g.uniforms;
    const src = new THREE.WebGLRenderTarget(8, 8, { type: THREE.HalfFloatType, depthBuffer: false });
    const dst = new THREE.WebGLRenderTarget(8, 8, { type: THREE.UnsignedByteType, depthBuffer: false });
    const prev = r.getRenderTarget(), prevClear = r.getClearColor(new THREE.Color()), prevA = r.getClearAlpha();
    const keep = { dust: u.uDust.value, bloom: u.uBloom.value, vig: u.uVignette.value, con: u.uContrast.value, sat: u.uSaturation.value, rts: g.renderToScreen };
    r.setRenderTarget(src); r.setClearColor(0x000000, 1); r.clear(true, false, false);
    u.uDust.value = 0; u.uBloom.value = 0; u.uVignette.value = 0.30; u.uContrast.value = 0.18; u.uSaturation.value = 1.08;
    g.renderToScreen = false;
    g.render(r, dst, src);
    const buf = new Uint8Array(8 * 8 * 4);
    r.readRenderTargetPixels(dst, 0, 0, 8, 8, buf);
    let mx = 0, sum = [0, 0, 0];
    for (let i = 0; i < 64; i++) for (let c = 0; c < 3; c++) { mx = Math.max(mx, buf[i * 4 + c]); sum[c] += buf[i * 4 + c]; }
    u.uDust.value = keep.dust; u.uBloom.value = keep.bloom; u.uVignette.value = keep.vig; u.uContrast.value = keep.con; u.uSaturation.value = keep.sat;
    g.renderToScreen = keep.rts;
    r.setRenderTarget(prev); r.setClearColor(prevClear, prevA);
    src.dispose(); dst.dispose();
    return { max: mx, mean: sum.map((s) => +(s / 64).toFixed(2)), pass: mx <= 6 };
  }

  stats() {
    return {
      enabled: this.enabled, ready: this.ready, quality: this.quality,
      samples: this.samples, fxaa: this.fxaa, bloom: this.bloomKind,
      size: this.composer ? [this.composer.renderTarget1.width, this.composer.renderTarget1.height] : null,
      passes: this.composer ? this.composer.passes.length : 0,
      bloomStrength: this.bloom ? (this.bloomKind === "lite" ? 0.22 : this.bloom.strength) : null,
      dust: this.grade ? +this.grade.uniforms.uDust.value.toFixed(3) : null,
    };
  }
}
