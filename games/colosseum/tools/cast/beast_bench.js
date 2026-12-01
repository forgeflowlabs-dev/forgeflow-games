// tools/cast/beast_bench.js — lane "beasts": an animal on the cast test bench, next to the gladiator.
// Loaded by viewer.js only when the URL has ?beast=<file> (additive; other lanes never load it).
//
//   viewer.html?beast=assets/beasts/leopard.glb&beastClip=run&beastT=0.3&beastLen=1.8&cam=beastFight
//   (beastSpecies=leopard reads length + clip map from assets/beasts/beasts.json instead)
//
// Sizing and grounding copy the game's Actor (runtime/view/actors.js): the rest clip is played for
// 0.4 s, the bone span gives the scale (length / span), the lowest skinned vertex sits on the sand.
// The game's prepScene material repair (metalness 0, roughness 0.78, no emissive) is applied unless
// beastRepair=0, so the bench shows what the game will draw.
//
// window.__CAST__.beast: load(url, {length, restClip}), play(name, {fade, loop}), setTime(s), pause(b),
// info(), probe() (head height, lowest point, scale), clips, cam presets beastFight / beastClose / beastSide.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/addons/loaders/DRACOLoader.js";
import { clone as skeletonClone } from "three/addons/utils/SkeletonUtils.js";

const ROOT = "../../";
const P = new URLSearchParams(location.search);

export async function install(CAST) {
  await CAST.ready;
  const { scene, camera } = CAST;
  const loader = new GLTFLoader();
  const draco = new DRACOLoader();
  draco.setDecoderPath(ROOT + "assets/vendor/three/examples/jsm/libs/draco/");
  draco.setDecoderConfig({ type: "js" });
  loader.setDRACOLoader(draco);

  const B = {
    root: new THREE.Group(), model: null, mixer: null, actions: {}, action: null, clip: null, scale: 1,
    paused: P.get("pause") === "1", info: null, clipMap: {}, species: null,
  };
  B.root.name = "beast";
  scene.add(B.root);
  // the beast stands to the gladiator's left, side-on, facing him (-X)
  B.root.position.set(+(P.get("beastX") || 2.4), 0, +(P.get("beastZ") || 0.2));
  B.root.rotation.y = -Math.PI / 2;

  function measure(root) {
    root.updateMatrixWorld(true);
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], v = new THREE.Vector3();
    root.traverse((o) => {
      if (!o.isBone) return;
      o.getWorldPosition(v);
      for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], v.getComponent(i)); hi[i] = Math.max(hi[i], v.getComponent(i)); }
    });
    const span = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
    return { height: span[1] * 1.09, length: Math.max(span[0], span[2]), min: lo[1], span };
  }
  function lowest(root) {
    let lo = Infinity;
    const v = new THREE.Vector3();
    root.updateMatrixWorld(true);
    root.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const n = o.geometry.attributes.position.count;
      for (let i = 0; i < n; i += 3) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld); lo = Math.min(lo, v.y); }
    });
    return lo;
  }
  function highestHead() {
    // head height: highest skinned vertex whose dominant bone name contains "head"
    let hiY = -Infinity;
    const v = new THREE.Vector3();
    B.model.updateMatrixWorld(true);
    B.model.traverse((o) => {
      if (!o.isSkinnedMesh) return;
      const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight, bones = o.skeleton.bones;
      for (let i = 0; i < si.count; i += 2) {
        let best = 0, bw = -1;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > bw) { bw = w; best = si.getComponent(i, k); } }
        if (!/head/i.test(bones[best].name)) continue;
        o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
        hiY = Math.max(hiY, v.y);
      }
    });
    return hiY;
  }
  function resolve(name) {
    const mapped = B.clipMap[name] || name;
    if (B.actions[mapped]) return mapped;
    const lower = String(mapped).toLowerCase();
    for (const k in B.actions) if (k.toLowerCase().includes(lower)) return k;
    return null;
  }

  async function load(url, { length = 2.0, restClip = "idle", clipMap = {}, repair = P.get("beastRepair") !== "0" } = {}) {
    const g = await new Promise((res, rej) => loader.load(ROOT + url, res, undefined, rej));
    if (B.model) B.root.remove(B.model);
    B.clipMap = clipMap;
    B.model = skeletonClone(g.scene);
    B.root.add(B.model);
    const mats = [];
    B.model.traverse((o) => {
      if (o.isLight) o.visible = false;
      if (o.isMesh || o.isSkinnedMesh) {
        o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
        for (const m of Array.isArray(o.material) ? o.material : [o.material]) {
          mats.push({ type: m.type, transparent: m.transparent, alphaTest: m.alphaTest, map: !!m.map,
            metalnessMap: !!m.metalnessMap, roughness: m.roughness, metalness: m.metalness, side: m.side });
          if (repair && m.metalness !== undefined) {   // = actors.js repairMeshyMaterial
            m.metalness = 0.0; m.roughness = 0.78;
            if (m.emissive) m.emissive.setRGB(0, 0, 0);
            m.emissiveMap = null; m.needsUpdate = true;
          }
        }
      }
    });
    B.mixer = new THREE.AnimationMixer(B.model);
    B.actions = {};
    for (const c of g.animations) B.actions[c.name] = B.mixer.clipAction(c);
    const rest = resolve(restClip) || resolve("idle") || Object.keys(B.actions)[0];
    B.model.scale.setScalar(1);
    B.model.position.set(0, 0, 0);
    if (rest) { const a = B.actions[rest]; a.reset(); a.play(); B.mixer.update(0.4); }
    const m = measure(B.model);
    B.scale = length / m.length;
    B.model.scale.setScalar(B.scale);
    B.model.position.y = 0;
    const lo = lowest(B.model);
    B.model.position.y = -lo;
    B.action = rest ? B.actions[rest] : null;
    B.clip = rest;
    B.info = { url, clips: Object.keys(B.actions), materials: mats, scale: B.scale, rest, bone_span: m.span, length_m: length,
      repaired: repair };
    return B.info;
  }

  function play(name, { fade = 0, loop = true } = {}) {
    const n = resolve(name);
    if (!n) throw new Error("beast has no clip " + name + " (" + Object.keys(B.actions).join(", ") + ")");
    const a = B.actions[n];
    if (fade <= 0) B.mixer.stopAllAction();
    a.reset();
    a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity);
    a.clampWhenFinished = true;
    a.play();
    if (B.action && B.action !== a && fade > 0) B.action.crossFadeTo(a, fade, false);
    B.action = a; B.clip = n;
    return { clip: n, seconds: a.getClip().duration };
  }
  function setTime(s) {
    if (!B.action) return;
    B.mixer.stopAllAction();
    B.action.reset(); B.action.play();
    B.action.time = Math.max(0, Math.min(s, B.action.getClip().duration));
    B.mixer.update(0);
  }
  function probe() {
    B.model.updateMatrixWorld(true);
    return { clip: B.clip, t: B.action ? +B.action.time.toFixed(3) : null, head_y: +highestHead().toFixed(3),
      lowest_y: +lowest(B.model).toFixed(3), scale: +B.scale.toFixed(5) };
  }
  function beastCam(preset) {
    const c = new THREE.Vector3();
    const box = new THREE.Box3().setFromObject(B.model, true);
    box.getCenter(c);
    const gl = new THREE.Vector3(0, 0, 0);                 // the gladiator
    if (preset === "beastFight") {
      // the game's bout camera: ~6.5 m out, 2.9 m up, looking at 1.15 m, between the two fighters
      const look = c.clone().lerp(gl, 0.35).setY(1.0);
      camera.position.copy(look).add(new THREE.Vector3(-1.2, 0, 6.3)).setY(2.9);
      camera.lookAt(look);
    } else if (preset === "beastClose") {
      const look = c.clone();
      camera.position.copy(look).add(new THREE.Vector3(1.9, 0.9, 2.9));
      camera.lookAt(look);
    } else if (preset === "beastSide") {
      const look = c.clone();
      camera.position.copy(look).add(new THREE.Vector3(0, 0.5, 4.6));
      camera.lookAt(look);
    }
  }

  // render loop hook: tick the beast's own mixer (viewer.js renders every frame)
  let last = performance.now();
  (function tick() {
    const now = performance.now(), dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    if (B.mixer && !B.paused) B.mixer.update(dt);
    requestAnimationFrame(tick);
  })();

  CAST.beast = {
    B, load, play, setTime, probe, cam: beastCam, info: () => B.info,
    pause: (b = true) => { B.paused = b; },
    render: (preset) => { if (preset) beastCam(preset); CAST.renderer.render(scene, camera); return true; },
  };

  // URL driven start
  let opts = { length: +(P.get("beastLen") || 2.0) };
  const sp = P.get("beastSpecies");
  if (sp) {
    try {
      const man = await (await fetch(ROOT + "assets/beasts/beasts.json", { cache: "no-store" })).json();
      const r = man.species[sp];
      opts = { length: r.length_m, clipMap: r.clip_map || {}, restClip: (r.clip_map || {}).idle || "idle" };
    } catch (e) { CAST.errors.push("beast manifest: " + e.message); }
  }
  await load(P.get("beast"), opts);
  if (P.get("beastClip")) play(P.get("beastClip"));
  if (P.has("beastT")) setTime(+P.get("beastT"));
  if ((P.get("cam") || "").startsWith("beast")) beastCam(P.get("cam"));
  CAST.beastReady = true;
  return CAST.beast;
}
