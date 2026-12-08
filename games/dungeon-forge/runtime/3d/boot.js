/**
 * Dungeon Forge — runtime/3d/boot.js (ES module entry)
 * Renderer + composer + Game boot. The ?v= on THIS module propagates to every
 * intra-runtime import so a redeploy never mixes stale modules (FFG house rule).
 */
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const V = new URL(import.meta.url).search;

/** Final display-space grade: gentle filmic contrast, saturation, split-tone
 *  (cool shadows / warm highlights, tinted per theme), vignette and a faint
 *  animated grain. One full-screen pass — affordable on integrated GPUs. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uContrast: { value: 1.08 },
    uSat: { value: 1.12 },
    uShadow: { value: new THREE.Vector3(0.93, 0.97, 1.08) },
    uHigh: { value: new THREE.Vector3(1.06, 1.0, 0.92) },
    uVignette: { value: 0.38 },
    uGrain: { value: 0.035 },
    uLift: { value: 0.012 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float uTime, uContrast, uSat, uVignette, uGrain, uLift;
    uniform vec3 uShadow, uHigh; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 col = c.rgb;
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);                                   // saturation
      col = (col - 0.5) * uContrast + 0.5;                             // contrast around mid-grey
      col *= mix(uShadow, uHigh, smoothstep(0.08, 0.75, l));           // split-tone
      col += uLift * (1.0 - l);                                        // keep blacks from crushing
      vec2 q = vUv - 0.5;
      col *= 1.0 - uVignette * smoothstep(0.32, 0.85, length(q * vec2(1.15, 1.0)));
      col += (hash(vUv * 1024.0 + fract(uTime * 7.0) * 97.0) - 0.5) * uGrain;
      gl_FragColor = vec4(clamp(col, 0.0, 1.0), c.a);
    }`,
};
const { Game } = await import("./game.js" + V);

async function resolveContent() {
  if (window.FFG_CONTENT) return window.FFG_CONTENT;
  const r = await fetch("./content.json");
  return r.json();
}

function makeRenderer(container) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = false; // torch pools + bloom carry the mood — big perf win
  container.appendChild(renderer.domElement);
  return renderer;
}

try {
  const content = await resolveContent();
  const container = document.getElementById("game-container");
  const renderer = makeRenderer(container);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 600);
  camera.position.set(30, 40, 30);

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(container.clientWidth, container.clientHeight), 0.85, 0.5, 0.62);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GradeShader);
  composer.addPass(grade);

  // Image-based fill light: without an environment map every metallic / glossy
  // PBR surface (the Meshy party wears metalness 0.4, roughness 0.27) reflects
  // pure black, so player characters read as silhouettes. A prefiltered studio
  // room at low intensity gives them real specular shape at ~zero per-frame cost.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const roomEnv = new RoomEnvironment();
  scene.environment = pmrem.fromScene(roomEnv, 0.04).texture;
  scene.environmentIntensity = 0.3;
  roomEnv.dispose && roomEnv.dispose();
  pmrem.dispose();

  window.addEventListener("resize", () => {
    const w = container.clientWidth, h = container.clientHeight;
    camera.aspect = w / h; camera.updateProjectionMatrix();
    renderer.setSize(w, h); composer.setSize(w, h);
  });

  const game = new Game({ THREE, renderer, scene, camera, composer, bloom, grade, container, content, V });
  await game.init();
  game.start();

  renderer.domElement.addEventListener("webglcontextlost", (e) => {
    e.preventDefault();
    const d = document.createElement("div");
    d.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#0b0910;color:#ffb347;z-index:99;font-family:system-ui;font-size:18px;cursor:pointer";
    d.textContent = "Graphics context lost — click to reload";
    d.onclick = () => location.reload();
    container.appendChild(d);
  });
} catch (e) {
  console.error("[DF] boot failed:", e);
  const d = document.createElement("div");
  d.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#f66;font-family:system-ui;white-space:pre-wrap;padding:30px";
  d.textContent = "Dungeon Forge failed to start:\n" + (e && e.stack || e);
  document.body.appendChild(d);
}
