// SCRATCH (VIEW lane, never committed): turntable + silhouette metrics, a JS port of the titanpass look-study
// src/_tt.ts (same camera, lights and metrics) with a palette switch (0 canonical, 1/2 = TITAN_PALETTES[id]).
import * as THREE from 'three';
import { TITAN_IDS } from '/src/core/types.ts';
import { applyGlow, buildTitanModel, setTitanRim } from '/src/titans/models.ts';
import { TitanAnimator } from '/src/titans/anim.ts';
import { TITAN_PALETTES } from '/src/data/palettes.ts';
import { TITANS } from '/src/data/titans.ts';

function st(walk) {
  return {
    speed01: walk ? 1 : 0, moving: walk, turn: 0, attack: null, attackT: -1, dashT: -1, hurtT: -1, abilityT: -1, growT: -1,
    t: 1.1, kit: { stored: 0.8, cap: 1, wires: 3, turrets: 2 }, noFlash: true, deadT: -1, aim: 0,
  };
}

export const VIEWS = [
  { name: 'front', heading: 0, el: 12, az: 0 },
  { name: 'side', heading: 0, el: 12, az: 90 },
  { name: 'back', heading: 0, el: 12, az: 180 },
  { name: 'q34', heading: 0, el: 20, az: -40 },
  { name: 'gamecam', heading: 0.6, el: 54, az: 45 },
];

export async function turntable(opts = {}) {
  const S = opts.size ?? 512;
  const canvas = document.createElement('canvas');
  canvas.width = S; canvas.height = S;
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setPixelRatio(1);
  r.setSize(S, S, false);
  r.toneMapping = THREE.NeutralToneMapping;
  r.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const key = new THREE.DirectionalLight('#fff3e2', 1.7); key.position.set(2.2, 3.2, 3.4);
  const back = new THREE.DirectionalLight('#ffffff', 0.9); back.position.set(-3, 2.2, -2.6);
  const hemi = new THREE.HemisphereLight('#e2f4ff', '#40384f', 1.2);
  const amb = new THREE.AmbientLight('#ffffff', 0.3);
  scene.add(key, back, hemi, amb);
  const half = opts.half ?? 1.55;
  const cam = new THREE.OrthographicCamera(-half, half, half, -half, 0.01, 50);
  const out = {};
  const metrics = {};
  const gl = r.getContext();
  const px = new Uint8Array(S * S * 4);
  const ids = opts.ids ?? TITAN_IDS;
  for (const id of ids) {
    const pi = opts.palette ?? 0;
    const colors = pi > 0 ? { ...TITANS[id].colors, ...TITAN_PALETTES[id][pi - 1] } : undefined;
    const model = buildTitanModel(id, { outlinePx: 3, colors });
    if (opts.rim) setTitanRim(model, '#ffffff', opts.rim);
    scene.add(model.root);
    const anim = new TitanAnimator(model, id);
    const s = st((opts.walkT ?? 0) > 0);
    const n = Math.max(24, Math.round((opts.walkT ?? 0.8) * 30));
    for (let i = 0; i < n; i++) { s.t += 1 / 30; anim.update(s, 1 / 30); }
    applyGlow(model, 1);
    const box = new THREE.Box3();
    model.root.updateMatrixWorld(true);
    const v = new THREE.Vector3();
    for (const m of model.meshes) {
      const pos = m.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i += 2) { m.getVertexPosition(i, v); v.applyMatrix4(m.matrixWorld); box.expandByPoint(v); }
    }
    const ctr = box.getCenter(new THREE.Vector3());
    out[id] = {};
    const mm = { bbox: { min: box.min.toArray().map((x) => +x.toFixed(3)), max: box.max.toArray().map((x) => +x.toFixed(3)) } };
    for (const vw of VIEWS) {
      model.root.rotation.y = vw.heading;
      model.root.updateMatrixWorld(true);
      const az = (vw.az * Math.PI) / 180, el = (vw.el * Math.PI) / 180;
      const tgt = new THREE.Vector3(0, 0.5, ctr.z * 0.5);
      cam.position.set(tgt.x + Math.sin(az) * Math.cos(el) * 10, tgt.y + Math.sin(el) * 10, tgt.z + Math.cos(az) * Math.cos(el) * 10);
      cam.lookAt(tgt);
      cam.updateProjectionMatrix(); cam.updateMatrixWorld();
      r.setClearColor(0x000000, 0);
      r.render(scene, cam);
      gl.readPixels(0, 0, S, S, gl.RGBA, gl.UNSIGNED_BYTE, px);
      let area = 0, lum = 0, dark = 0;
      for (let i = 0; i < px.length; i += 4) {
        if (px[i + 3] > 128) {
          area++;
          const L = 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2];
          lum += L; if (L < 60) dark++;
        }
      }
      mm[vw.name] = { areaFrac: +(area / (S * S)).toFixed(4), meanLum: +(lum / Math.max(1, area)).toFixed(1), darkFrac: +(dark / Math.max(1, area)).toFixed(3) };
      if (opts.bg !== null) {
        r.setClearColor(new THREE.Color(opts.bg ?? '#8c8f96'), 1);
        r.render(scene, cam);
      }
      out[id][vw.name] = canvas.toDataURL('image/png');
    }
    metrics[id] = mm;
    scene.remove(model.root);
    model.dispose();
  }
  r.dispose();
  return { images: out, metrics };
}
