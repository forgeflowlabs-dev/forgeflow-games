/**
 * FFG runtime - 3d/aether_dice.js  (ES module)
 * Two real 3D dice that live in a little tray beside the board. You pick them up (press, drag, release) or tap to throw;
 * the engine has already decided the roll, so the throw is a plausible tumble that ENDS on the engine's faces:
 * a ballistic arc, two bounces with damping, and a spin that unwinds into the exact final orientation.
 * Pure three.js: no rules in here.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

const PIPS = { 1: [[0.5, 0.5]], 2: [[0.28, 0.28], [0.72, 0.72]], 3: [[0.26, 0.26], [0.5, 0.5], [0.74, 0.74]], 4: [[0.28, 0.28], [0.72, 0.28], [0.28, 0.72], [0.72, 0.72]], 5: [[0.27, 0.27], [0.73, 0.27], [0.5, 0.5], [0.27, 0.73], [0.73, 0.73]], 6: [[0.3, 0.25], [0.7, 0.25], [0.3, 0.5], [0.7, 0.5], [0.3, 0.75], [0.7, 0.75]] };
// BoxGeometry face order is +x -x +y -y +z -z; opposite faces add up to 7
const FACE_VALUE = [3, 4, 1, 6, 2, 5];
const FACE_NORMAL = { 1: [0, 1, 0], 6: [0, -1, 0], 3: [1, 0, 0], 4: [-1, 0, 0], 2: [0, 0, 1], 5: [0, 0, -1] };

function faceTexture(v) {
  const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 128, 128); grd.addColorStop(0, "#fffaf0"); grd.addColorStop(1, "#ead9b4"); g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = "rgba(150,120,70,.35)"; g.lineWidth = 3; g.strokeRect(2, 2, 124, 124);
  for (const [x, y] of PIPS[v]) { const r = v === 1 ? 17 : 11.5; g.beginPath(); g.arc(x * 128, y * 128, r, 0, 7); g.fillStyle = v === 1 ? "#c03030" : "#2a2118"; g.fill(); g.beginPath(); g.arc(x * 128 - r * 0.25, y * 128 - r * 0.25, r * 0.4, 0, 7); g.fillStyle = "rgba(255,255,255,.18)"; g.fill(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}

export function createDice(scene, size) {
  size = size || 1.25;
  const group = new THREE.Group(); group.visible = false; scene.add(group);
  const mats = FACE_VALUE.map((v) => new THREE.MeshStandardMaterial({ map: faceTexture(v), roughness: 0.42, metalness: 0.02 }));
  const geo = new RoundedBoxGeometry(size, size, size, 3, size * 0.12);
  const dice = [0, 1].map(() => { const m = new THREE.Mesh(geo, mats); m.castShadow = true; m.receiveShadow = true; group.add(m); return m; });
  let tok = 0;
  const D = { group, dice, size, restY: 0, home: [new THREE.Vector3(), new THREE.Vector3()], busy: false, held: false, values: [1, 1], anim: [null, null] };
  const q = new THREE.Quaternion(), qy = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), tmp = new THREE.Vector3();
  /** orientation with face `v` up and a given yaw */
  D.faceQuat = (v, yaw) => { const n = FACE_NORMAL[v]; q.setFromUnitVectors(tmp.set(n[0], n[1], n[2]), up); qy.setFromAxisAngle(up, yaw); return new THREE.Quaternion().multiplyQuaternions(qy, q); };
  D.setRest = (x, y, z, values) => {   // the tray: two dice side by side
    D.restY = y; D.home[0].set(x - size * 0.78, y, z); D.home[1].set(x + size * 0.78, y, z);
    if (!D.busy && !D.held) { D.dice.forEach((m, i) => { m.position.copy(D.home[i]); m.quaternion.copy(D.faceQuat((values || D.values)[i], i ? -0.5 : 0.4)); }); }
    if (values) D.values = values.slice();
  };
  D.show = (b) => { group.visible = !!b; };
  /** follow a hand: points[i] = world position while carried */
  D.carry = (p) => { D.held = true; D.dice.forEach((m, i) => { const off = i ? 1 : -1; m.position.set(p.x + off * size * 0.7, p.y + Math.sin(performance.now() / 160 + i) * 0.06, p.z + off * size * 0.12); m.rotation.y += 0.02; }); };
  D.drop = () => { D.held = false; };
  D.hit = (ray) => { const h = ray.intersectObjects(D.dice, false); return h.length ? h[0] : null; };
  const ease = (x) => 1 - Math.pow(1 - x, 2.2);
  /** throw both dice from `from` (a Vector3) so they come to rest around `to` on the surface, showing `values`. Resolves when still. */
  D.throwTo = (values, from, to, ms, o) => {
    o = o || {}; D.busy = true; D.held = false; D.values = values.slice(); group.visible = true; const my = ++tok;
    return new Promise((resolve) => {
      const t0 = performance.now(), items = D.dice.map((m, i) => {
        const side = i ? 1 : -1, land = new THREE.Vector3(to.x + side * size * (0.78 + Math.random() * 0.3), D.restY, to.z + (Math.random() - 0.5) * size * 1.1);
        const start = m.position.clone().set(from.x + side * size * 0.5, from.y, from.z + side * size * 0.1);
        const yaw = Math.random() * Math.PI * 2, qF = D.faceQuat(values[i], yaw), axis = new THREE.Vector3(Math.random() - 0.5, Math.random() * 0.6 + 0.2, Math.random() - 0.5).normalize();
        return { m, start, land, qF, axis, turns: (2.2 + Math.random() * 1.4 + i * 0.35) * Math.PI * 2, apex: (o.apex || 3.4) + i * 0.5, delay: i * 70 };
      });
      const step = () => {
        if (my !== tok) { resolve(); return; }
        const now = performance.now(); let done = true;
        for (const it of items) {
          const t = Math.min(1, Math.max(0, (now - t0 - it.delay) / (ms - it.delay)));
          if (t < 1) done = false;
          const e = ease(Math.min(1, t / 0.94)); it.m.position.x = it.start.x + (it.land.x - it.start.x) * e; it.m.position.z = it.start.z + (it.land.z - it.start.z) * e;
          let y = 0; if (t < 0.5) { const u = t / 0.5; y = it.start.y + (D.restY - it.start.y) * u + it.apex * 4 * u * (1 - u) * (1 - u * 0.35); } else if (t < 0.76) { const u = (t - 0.5) / 0.26; y = D.restY + 0.95 * 4 * u * (1 - u); } else if (t < 0.9) { const u = (t - 0.76) / 0.14; y = D.restY + 0.26 * 4 * u * (1 - u); } else y = D.restY;
          it.m.position.y = Math.max(D.restY, y);
          const spin = it.turns * Math.pow(1 - Math.min(1, t / 0.9), 1.4); q.setFromAxisAngle(it.axis, spin); it.m.quaternion.multiplyQuaternions(q, it.qF);
        }
        if (done) { D.busy = false; resolve(); } else requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
      setTimeout(() => { if (D.busy && my === tok) { D.dice.forEach((m, i) => { m.position.copy(items[i].land); m.quaternion.copy(items[i].qF); }); D.busy = false; resolve(); } }, ms + 120);
    });
  };
  /** slide the dice back to the tray (they keep their faces) */
  D.goHome = (ms) => new Promise((resolve) => {
    const t0 = performance.now(), from = D.dice.map((m) => m.position.clone()), qs = D.dice.map((m) => m.quaternion.clone()), dur = ms || 520, my = ++tok; D.busy = true;
    const step = () => { if (my !== tok) { resolve(); return; } const t = Math.min(1, (performance.now() - t0) / dur), e = t * t * (3 - 2 * t); D.dice.forEach((m, i) => { m.position.lerpVectors(from[i], D.home[i], e); m.position.y += Math.sin(t * Math.PI) * 0.9; m.quaternion.copy(qs[i]).slerp(D.faceQuat(D.values[i], i ? -0.5 : 0.4), e); }); if (t < 1) requestAnimationFrame(step); else { D.busy = false; resolve(); } };
    requestAnimationFrame(step);
  });
  D.snapHome = () => { tok++; D.busy = false; D.held = false; D.dice.forEach((m, i) => { m.position.copy(D.home[i]); m.quaternion.copy(D.faceQuat(D.values[i], i ? -0.5 : 0.4)); }); };
  return D;
}
