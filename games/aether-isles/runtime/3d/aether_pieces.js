/**
 * FFG runtime - 3d/aether_pieces.js  (ES module)
 * The player pieces of Aether Isles - outposts, crystal citadels and sky bridges - as INSTANCED meshes: one geometry per
 * piece type (vertex-coloured, so every seat shares one material) and one InstancedMesh per seat and type. Thirty pieces
 * on the board cost a handful of draw calls instead of a mesh per roof tile. Also holds the pooled glowing markers that
 * show where a player may build.
 */
import * as THREE from "three";
const _V = new URL(import.meta.url).search;   // siblings load with the same cache-bust stamp so every module is one instance
const { Bake, M, SCALE, TOPY } = await import("./aether_props.js" + _V);

const shade = (hex, f) => new THREE.Color(hex).multiplyScalar(f);
function seatColors(hex) { const c = new THREE.Color(hex); return { wall: c.clone().lerp(new THREE.Color(0xffffff), 0.18), roof: c.clone().multiplyScalar(0.55), dark: c.clone().multiplyScalar(0.34) }; }

/** builds {solid, glow} BufferGeometries for a piece in seat colour `hex` */
function bakePiece(group) { const b = new Bake(); b.addObj(group, new THREE.Matrix4()); const g = b.build(false); const out = {}; g.children.forEach((m) => { out[m.name.replace("merged-", "")] = m.geometry; }); return out; }
function mesh(geo, color, bucket) { return new THREE.Mesh(geo, M(color.isColor ? color.getHex() : color, bucket)); }
export function settlementGeo(hex) {
  const c = seatColors(hex), g = new THREE.Group();
  const base = mesh(new THREE.BoxGeometry(0.62, 0.46, 0.62), c.wall); base.position.y = 0.23; g.add(base);
  const roof = mesh(new THREE.ConeGeometry(0.52, 0.46, 4), c.roof); roof.rotation.y = Math.PI / 4; roof.position.y = 0.69; g.add(roof);
  const door = mesh(new THREE.BoxGeometry(0.15, 0.24, 0.04), 0x1a2230); door.position.set(0, 0.14, 0.32); g.add(door);
  const win = mesh(new THREE.BoxGeometry(0.11, 0.11, 0.04), 0xcff6ff, "glow"); win.position.set(-0.17, 0.29, 0.32); g.add(win);
  const win2 = mesh(new THREE.BoxGeometry(0.11, 0.11, 0.04), 0xcff6ff, "glow"); win2.position.set(0.17, 0.29, 0.32); g.add(win2);
  const chim = mesh(new THREE.BoxGeometry(0.1, 0.26, 0.1), c.dark); chim.position.set(0.18, 0.74, 0.1); g.add(chim);
  const step = mesh(new THREE.BoxGeometry(0.78, 0.07, 0.78), 0x8a8478); step.position.y = 0.035; g.add(step);
  const pole = mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.36, 5), 0xdcd2b8); pole.position.set(-0.14, 1.02, -0.06); g.add(pole);
  const flag = mesh(new THREE.BoxGeometry(0.2, 0.11, 0.015), c.wall, "glow"); flag.position.set(-0.04, 1.12, -0.06); g.add(flag);
  const porch = mesh(new THREE.BoxGeometry(0.3, 0.05, 0.16), 0x7a5a34); porch.position.set(0, 0.075, 0.4); g.add(porch);
  const lamp = mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), 0xffe9a8, "glow"); lamp.position.set(0.18, 0.4, 0.34); g.add(lamp);
  const rail = mesh(new THREE.BoxGeometry(0.66, 0.03, 0.03), c.dark); rail.position.set(0, 0.5, 0.31); g.add(rail);
  return bakePiece(g);
}
export function cityGeo(hex) {
  const c = seatColors(hex), g = new THREE.Group();
  const step = mesh(new THREE.CylinderGeometry(0.62, 0.7, 0.1, 8), 0x8a8478); step.position.y = 0.05; g.add(step);
  const keep = mesh(new THREE.BoxGeometry(0.56, 0.95, 0.56), c.wall); keep.position.y = 0.58; g.add(keep);
  const kr = mesh(new THREE.ConeGeometry(0.47, 0.48, 4), c.roof); kr.rotation.y = Math.PI / 4; kr.position.y = 1.29; g.add(kr);
  for (const s of [-1, 1]) {
    const t = mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.74, 8), c.wall); t.position.set(0.38 * s, 0.47, 0.1); g.add(t);
    const tr = mesh(new THREE.ConeGeometry(0.24, 0.34, 8), c.roof); tr.position.set(0.38 * s, 0.97, 0.1); g.add(tr);
    const w = mesh(new THREE.BoxGeometry(0.08, 0.14, 0.04), 0xcff6ff, "glow"); w.position.set(0.38 * s, 0.55, 0.28); g.add(w);
  }
  const spire = mesh(new THREE.CylinderGeometry(0.02, 0.1, 0.6, 6), 0xdff6ff, "glow"); spire.position.y = 1.82; g.add(spire);
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2, m = mesh(new THREE.BoxGeometry(0.11, 0.09, 0.11), c.dark); m.position.set(Math.cos(a) * 0.3, 1.07, Math.sin(a) * 0.3); m.rotation.y = -a; g.add(m); }
  const ban = mesh(new THREE.BoxGeometry(0.22, 0.34, 0.015), c.roof); ban.position.set(0, 0.62, 0.3); g.add(ban);
  const crest = mesh(new THREE.BoxGeometry(0.08, 0.08, 0.02), 0xffe9a8, "glow"); crest.position.set(0, 0.66, 0.31); g.add(crest);
  const door = mesh(new THREE.BoxGeometry(0.16, 0.28, 0.04), 0x1a2230); door.position.set(0, 0.24, 0.3); g.add(door);
  for (const y of [0.62, 0.86]) { const w = mesh(new THREE.BoxGeometry(0.1, 0.12, 0.04), 0xcff6ff, "glow"); w.position.set(0, y, 0.3); g.add(w); }
  return bakePiece(g);
}
/** a unit-length bridge along +x; scale x to the edge length */
export function bridgeGeo(hex) {
  const c = seatColors(hex), g = new THREE.Group();
  const bed = mesh(new THREE.BoxGeometry(1, 0.1, 0.34), 0x7a5a34); bed.position.y = 0.05; g.add(bed);
  for (const z of [-0.18, 0.18]) { const r = mesh(new THREE.BoxGeometry(1, 0.13, 0.07), c.wall); r.position.set(0, 0.16, z); g.add(r); }
  for (let i = 0; i < 6; i++) { const p = mesh(new THREE.BoxGeometry(0.02, 0.025, 0.36), 0x4a3a22); p.position.set(-0.42 + i * 0.168, 0.108, 0); g.add(p); }
  return bakePiece(g);
}

export class InstSet {
  constructor(geos, cap, mats) {
    this.group = new THREE.Group(); this.cap = cap; this.meshes = [];
    for (const k of Object.keys(geos)) { const m = new THREE.InstancedMesh(geos[k], k === "glow" ? mats.glow : mats.solid, cap); m.count = 0; m.frustumCulled = false; if (k === "solid") { m.castShadow = true; m.receiveShadow = true; } this.group.add(m); this.meshes.push(m); }
    this._m = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3(); this._e = new THREE.Euler();
  }
  /** items: [{x,y,z,ry,sx,sy,sz}] */
  set(items) {
    const n = Math.min(items.length, this.cap);
    for (const m of this.meshes) {
      for (let i = 0; i < n; i++) { const it = items[i]; this._e.set(0, it.ry || 0, 0); this._q.setFromEuler(this._e); this._p.set(it.x, it.y, it.z); this._s.set(it.sx == null ? 1 : it.sx, it.sy == null ? 1 : it.sy, it.sz == null ? 1 : it.sz); this._m.compose(this._p, this._q, this._s); m.setMatrixAt(i, this._m); }
      m.count = n; m.instanceMatrix.needsUpdate = true;
    }
  }
}
export function pieceMaterials() {
  return { solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.04, flatShading: true }), glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }) };
}

/* ------------------------------ glowing "you can build here" markers ------------------------------ */
export function makeMarkers(B, accentHex) {
  const group = new THREE.Group(), vmat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const ring = new THREE.RingGeometry(0.3, 0.5, 24); ring.rotateX(-Math.PI / 2);
  const disc = new THREE.CircleGeometry(0.2, 16); disc.rotateX(-Math.PI / 2);
  const beam = new THREE.CylinderGeometry(0.05, 0.12, 1.5, 8, 1, true); beam.translate(0, 0.75, 0);
  const verts = B.verts.map((v) => { const g = new THREE.Group(); g.add(new THREE.Mesh(ring, vmat)); const d = new THREE.Mesh(disc, vmat); d.position.y = 0.02; g.add(d); g.add(new THREE.Mesh(beam, vmat)); g.position.set(v.x * SCALE, TOPY + 0.2, v.z * SCALE); g.visible = false; g.userData = { vid: v.id }; group.add(g); return g; });
  const emat = new THREE.MeshBasicMaterial({ color: accentHex, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
  const edges = B.edges.map((e) => { const a = B.verts[e.a], b = B.verts[e.b], ax = a.x * SCALE, az = a.z * SCALE, bx = b.x * SCALE, bz = b.z * SCALE, len = Math.hypot(bx - ax, bz - az); const m = new THREE.Mesh(new THREE.BoxGeometry(len * 0.62, 0.12, 0.34), emat); m.position.set((ax + bx) / 2, TOPY + 0.3, (az + bz) / 2); m.rotation.y = -Math.atan2(bz - az, bx - ax); m.visible = false; m.userData = { eid: e.id }; group.add(m); return m; });
  return { group, verts, edges, vmat, emat };
}
