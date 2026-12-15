import { HalfFloatType, Vector2, WebGLRenderer, WebGLRenderTarget, type PerspectiveCamera, type Scene, Vector3 } from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';

export type Tier = 0 | 1 | 2 | 3; // low, medium, high, ultra
export const TIER_NAMES = ['low', 'medium', 'high', 'ultra'] as const;

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as unknown }, uTime: { value: 0 }, uSun: { value: new Vector2(0.5, 0.5) }, uSunVis: { value: 0 }, uRays: { value: 0 },
    uRadial: { value: 0 }, uHeat: { value: new Vector2(0.5, 0.5) }, uHeatAmt: { value: 0 }, uChroma: { value: 0.0015 }, uVig: { value: 0.35 }, uDamage: { value: 0 }, uAspect: { value: 1 }, uSamples: { value: 10 }, uTint: { value: new Vector3(1, 1, 1) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
  uniform sampler2D tDiffuse; uniform float uTime, uSunVis, uRays, uRadial, uHeatAmt, uChroma, uVig, uDamage, uAspect; uniform int uSamples;
  uniform vec2 uSun, uHeat; uniform vec3 uTint; varying vec2 vUv;
  void main(){
    vec2 uv = vUv; vec2 c = vec2(0.5);
    // heat distortion near the exhaust
    if (uHeatAmt > 0.001) { vec2 d = uv - uHeat; float r = length(d*vec2(uAspect,1.0)); float k = exp(-r*9.0) * uHeatAmt; uv += vec2(sin(uv.y*90.0 + uTime*30.0), cos(uv.x*70.0 - uTime*26.0)) * 0.004 * k; }
    vec2 toC = uv - c; float rr = length(toC);
    // chroma + radial speed blur
    vec3 col = vec3(0.0);
    float blur = uRadial * rr;
    int N = 6; float wsum = 0.0;
    for (int i = 0; i < 6; i++) {
      float f = float(i) / 5.0;
      vec2 p = uv - toC * blur * f;
      float ca = uChroma * (1.0 + rr*2.0);
      vec3 s = vec3(texture2D(tDiffuse, p + toC*ca).r, texture2D(tDiffuse, p).g, texture2D(tDiffuse, p - toC*ca).b);
      float w = 1.0 - f*0.5; col += s*w; wsum += w;
    }
    col /= wsum;
    // god rays: march toward the sun, accumulating bright sky
    if (uRays > 0.001 && uSunVis > 0.0) {
      vec2 dl = (uSun - uv) * (1.0 / float(uSamples)) * 0.9; vec2 p = uv; float acc = 0.0; float dec = 1.0;
      for (int i = 0; i < 16; i++) { if (i >= uSamples) break; p += dl; vec3 s = texture2D(tDiffuse, p).rgb; float l = max(max(s.r, s.g), s.b); acc += smoothstep(1.1, 3.0, l) * dec; dec *= 0.93; }
      float fall = exp(-length(uv - uSun) * 1.6);
      col += vec3(1.0, 0.72, 0.5) * acc / float(uSamples) * uRays * uSunVis * fall * 2.2;
    }
    col *= uTint;
    col = mix(col, vec3(1.0, 0.1, 0.15) * (0.3 + rr), uDamage * smoothstep(0.2, 0.8, rr) * 0.8);
    col *= 1.0 - uVig * smoothstep(0.35, 0.95, rr);
    // film grain
    float g = fract(sin(dot(uv*vec2(913.1, 517.7) + uTime, vec2(12.9898, 78.233))) * 43758.5453);
    col += (g - 0.5) * 0.012;
    gl_FragColor = vec4(col, 1.0);
  }`,
};

export class Post {
  composer: EffectComposer;
  renderPass: RenderPass;
  bloom: UnrealBloomPass;
  final: ShaderPass;
  tier: Tier = 2;
  bloomScale = 0.8;
  private size = new Vector2(1, 1);
  constructor(public renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType });
    this.composer = new EffectComposer(renderer, rt);
    this.renderPass = new RenderPass(scene, camera);
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.8, 0.5, 1.9);
    this.final = new ShaderPass(FinalShader);
    this.composer.addPass(this.renderPass);
    this.composer.addPass(this.bloom);
    this.composer.addPass(this.final);
    this.composer.addPass(new OutputPass());
  }
  setScene(scene: Scene, camera: PerspectiveCamera) { this.renderPass.scene = scene; this.renderPass.camera = camera; }
  setTier(t: Tier, bloomScale: number) {
    this.tier = t; this.bloomScale = bloomScale;
    this.bloom.enabled = t >= 1 && bloomScale > 0.01;
    this.bloom.strength = 0.62 * bloomScale * (t === 1 ? 0.9 : 1);
    this.final.uniforms.uSamples.value = t >= 3 ? 16 : t === 2 ? 11 : 6;
    this.final.uniforms.uRays.value = t >= 2 ? 0.28 : 0;
    this.final.uniforms.uChroma.value = t >= 2 ? 0.0016 : 0.0006;
  }
  resize(w: number, h: number, pr: number) {
    this.size.set(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.final.uniforms.uAspect.value = w / h;
    this.bloom.setSize(Math.max(64, w * pr * (this.tier >= 3 ? 1 : 0.5)), Math.max(64, h * pr * (this.tier >= 3 ? 1 : 0.5)));
  }
  render(dt: number) { this.composer.render(dt); }
}
