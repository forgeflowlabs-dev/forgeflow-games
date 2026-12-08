// Thronedrift — realm dressing (v2.0): IBL environment, instanced props (columns /
// crystals / obelisks, braziers, rubble), distant floating islands, star field,
// animated light shafts, scrolling ground fog and an animated floor-emissive
// patch (lava flow / frost shimmer / lightning pulse / void swirl / gold glint).
// Everything is instanced or a handful of meshes: ~14 extra draw calls total.

import * as THREE from "three";
import { rand, pick } from "../core/util.js";

const STYLE = {
  ember: { kind: "spire", col: 0x2a1c1a, emis: 0xff4a12, emisK: 0.35, rubble: 0x3a2622, far: 0x2a1410, fire: 0xff7a22, flow: 1.0 },
  ice: { kind: "crystal", col: 0x9fd8f0, emis: 0x58d8ff, emisK: 0.28, rubble: 0xb8dcee, far: 0x1c3a50, fire: 0x8ae8ff, flow: 0.35 },
  storm: { kind: "monolith", col: 0x2a2640, emis: 0x9a55ff, emisK: 0.8, rubble: 0x34304c, far: 0x1c1838, fire: 0xb48aff, flow: 1.6 },
  void: { kind: "obelisk", col: 0x1a0f24, emis: 0xe03ab8, emisK: 0.3, rubble: 0x2a1838, far: 0x18082a, fire: 0xff5ad8, flow: 0.8 },
  solar: { kind: "column", col: 0xe8dcc0, emis: 0xffc63a, emisK: 0.2, rubble: 0xcdbf9a, far: 0x6a4a14, fire: 0xffd060, flow: 0.5 },
};

function noiseTex(size = 128, seed = 1) {
  const c = document.createElement("canvas"); c.width = c.height = size;
  const g = c.getContext("2d");
  const img = g.createImageData(size, size);
  // tileable value-noise: sum of wrapped sines (cheap, seamless)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size * Math.PI * 2, v = y / size * Math.PI * 2;
    let n = Math.sin(u * 2 + seed) * Math.cos(v * 3 + seed * 1.7) + Math.sin(u * 5 + v * 3 + seed * 2.3) * 0.6
      + Math.cos(u * 3 - v * 4 + seed * 0.7) * 0.5 + Math.sin(u * 9 + v * 7) * 0.25;
    n = Math.max(0, Math.min(1, n * 0.28 + 0.5));
    const i = (y * size + x) * 4; const a = Math.pow(n, 2.2) * 255;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255; img.data[i + 3] = a;
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** IBL: bake a tiny gradient "sky + sun" scene into a PMREM environment. */
export function applyEnvironment(scene, renderer, def) {
  try {
    const pm = new THREE.PMREMGenerator(renderer);
    const s = new THREE.Scene();
    const geo = new THREE.SphereGeometry(10, 24, 16);
    const top = new THREE.Color(def.hemi.sky), bot = new THREE.Color(def.hemi.ground).lerp(new THREE.Color(def.sky.bottom), 0.5);
    const cols = [], pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const t = THREE.MathUtils.clamp(pos.getY(i) / 10 * 0.5 + 0.5, 0, 1);
      const c = bot.clone().lerp(top, Math.pow(t, 0.8)).multiplyScalar(1.4); cols.push(c.r, c.g, c.b);
    }
    geo.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
    s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
    const sun = new THREE.Mesh(new THREE.SphereGeometry(1.6, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.sun.color).multiplyScalar(6) }));
    sun.position.set(...def.sun.pos).normalize().multiplyScalar(8); s.add(sun);
    const rt = pm.fromScene(s, 0.04);
    scene.environment = rt.texture; scene.environmentIntensity = 0.28;
    pm.dispose(); geo.dispose();
    return rt;
  } catch (e) { console.warn("[dressing] env failed", e); return null; }
}

export class RealmDressing {
  constructor(group, def, R) {
    this.group = group; this.def = def; this.R = R; this.t = 0;
    this.st = STYLE[def.floor]; this._disp = []; this.flames = []; this.shafts = [];
    this.root = new THREE.Group(); group.add(this.root);
    this._columns(); this._braziers(); this._rubble(); this._islands(); this._stars(); this._shafts(); this._fog();
    if (def.floor === "storm") this._arcs();
  }
  _keep(...o) { for (const x of o) this._disp.push(x); }

  _mat(color, emis, k, rough = 0.75, metal = 0.1) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, emissive: emis, emissiveIntensity: k });
    this._keep(m); return m;
  }

  _columns() {
    const { R, st } = this, kind = st.kind;
    let geo;
    if (kind === "crystal") geo = new THREE.OctahedronGeometry(0.7, 0);
    else if (kind === "spire") geo = new THREE.ConeGeometry(0.62, 1, 6);
    else if (kind === "obelisk") geo = new THREE.BoxGeometry(0.7, 1, 0.7);
    else if (kind === "monolith") geo = new THREE.BoxGeometry(0.9, 1, 0.38);
    else geo = new THREE.CylinderGeometry(0.46, 0.56, 1, 12);
    const N = 22;
    const mat = this._mat(st.col, st.emis, st.emisK * (kind === "column" ? 0.15 : 0.5), kind === "crystal" ? 0.18 : 0.8, kind === "column" ? 0.15 : 0.1);
    const mesh = new THREE.InstancedMesh(geo, mat, N);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    const col = new THREE.Color();
    for (let i = 0; i < N; i++) {
      // far (z<0) half gets tall pieces; near half stays low so the camera never loses the floor
      const a = (i / N) * Math.PI * 2 + rand(-0.06, 0.06);
      const far = Math.sin(a) < -0.15;
      const h = far ? rand(2.0, 3.8) : rand(0.4, 1.0);
      const w = rand(0.8, 1.35);
      const rr = R + (far ? rand(0.4, 1.4) : rand(0.2, 0.9));
      p.set(Math.cos(a) * rr, h * 0.5 - 0.1, Math.sin(a) * rr);
      e.set(kind === "crystal" ? rand(-0.15, 0.15) : 0, rand(Math.PI), kind === "crystal" ? rand(-0.18, 0.18) : kind === "column" && Math.random() < 0.3 ? rand(-0.1, 0.1) : 0);
      q.setFromEuler(e);
      sc.set(w, h * (kind === "crystal" ? 1.4 : 1), w);
      m4.compose(p, q, sc); mesh.setMatrixAt(i, m4);
      col.set(st.col).offsetHSL(rand(-0.02, 0.02), 0, rand(-0.05, 0.05)); mesh.setColorAt(i, col);
    }
    this.root.add(mesh); this._keep(geo);
    // solar: gold capitals on the columns
    if (kind === "column") {
      const cap = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.72, 0.5, 0.18, 12), this._mat(0xe6b84a, 0xffc63a, 0.4, 0.3, 0.8), N);
      for (let i = 0; i < N; i++) { mesh.getMatrixAt(i, m4); m4.decompose(p, q, sc); p.y += sc.y * 0.5 + 0.05; sc.set(sc.x * 0.95, 1, sc.z * 0.95); m4.compose(p, q, sc); cap.setMatrixAt(i, m4); }
      this.root.add(cap); this._keep(cap.geometry);
    }
  }

  _braziers() {
    const { R, st } = this;
    const N = 8;
    const bowl = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.42, 0.26, 0.38, 10), this._mat(0x241c22, 0x000000, 0, 0.5, 0.8), N);
    const stand = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.1, 0.16, 0.8, 8), this._mat(0x241c22, 0x000000, 0, 0.5, 0.8), N);
    const flameMat = new THREE.MeshBasicMaterial({ color: st.fire, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
    const flame = new THREE.InstancedMesh(new THREE.ConeGeometry(0.34, 0.9, 7), flameMat, N);
    this._keep(bowl.geometry, stand.geometry, flame.geometry, flameMat);
    const m4 = new THREE.Matrix4();
    this.flameBase = [];
    for (let i = 0; i < N; i++) {
      const a = ((i + 0.5) / N) * Math.PI * 2;
      const x = Math.cos(a) * (R - 0.9), z = Math.sin(a) * (R - 0.9);
      m4.makeTranslation(x, 0.8, z); stand.setMatrixAt(i, m4);
      m4.makeTranslation(x, 1.3, z); bowl.setMatrixAt(i, m4);
      this.flameBase.push([x, 1.55, z, rand(6.28)]);
    }
    this.flame = flame; this._flameM = new THREE.Matrix4();
    this.root.add(stand, bowl, flame);
    // soft glow sprites over the flames (additive, no real lights)
    const tex = this._glow();
    const mat = new THREE.SpriteMaterial({ map: tex, color: st.fire, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    this._keep(mat);
    for (let i = 0; i < N; i++) { const s = new THREE.Sprite(mat); s.position.set(this.flameBase[i][0], 1.6, this.flameBase[i][2]); s.scale.setScalar(2.6); this.root.add(s); }
  }

  _glow() {
    if (!this.__g) {
      const S = 64, c = document.createElement("canvas"); c.width = c.height = S;
      const g = c.getContext("2d"), grd = g.createRadialGradient(S / 2, S / 2, 1, S / 2, S / 2, S / 2);
      grd.addColorStop(0, "rgba(255,255,255,1)"); grd.addColorStop(0.4, "rgba(255,255,255,0.35)"); grd.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grd; g.fillRect(0, 0, S, S); this.__g = new THREE.CanvasTexture(c); this._keep(this.__g);
    }
    return this.__g;
  }

  _rubble() {
    const { R, st } = this, N = 46;
    const geo = new THREE.DodecahedronGeometry(0.28, 0);
    const mesh = new THREE.InstancedMesh(geo, this._mat(st.rubble, 0x000000, 0, 0.95), N);
    mesh.castShadow = true; mesh.receiveShadow = true;
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    for (let i = 0; i < N; i++) {
      const a = rand(Math.PI * 2), r = rand(R * 0.55, R * 0.97);
      const s = rand(0.35, 1.1);
      p.set(Math.cos(a) * r, 0.04 + s * 0.08, Math.sin(a) * r);
      q.setFromEuler(e.set(rand(6), rand(6), rand(6))); sc.set(s * rand(0.8, 1.6), s * 0.6, s);
      m4.compose(p, q, sc); mesh.setMatrixAt(i, m4);
    }
    this.root.add(mesh); this._keep(geo);
  }

  /** distant floating islands + big fog-swallowed shapes give the void depth */
  _islands() {
    const { st } = this, N = 12;
    const geo = new THREE.DodecahedronGeometry(1, 1);
    const top = new THREE.InstancedMesh(geo, this._mat(st.far, st.emis, 0.05, 1), N);
    const spike = new THREE.InstancedMesh(new THREE.ConeGeometry(1, 1.8, 7), this._mat(st.far, 0x000000, 0, 1), N);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
    this.islands = [];
    for (let i = 0; i < N; i++) {
      const a = (i / N) * Math.PI * 2 + rand(-0.2, 0.2), r = rand(34, 62), y = rand(-14, 6), s = rand(3, 8);
      p.set(Math.cos(a) * r, y, Math.sin(a) * r);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand(6));
      sc.set(s, s * 0.35, s); m4.compose(p, q, sc); top.setMatrixAt(i, m4);
      p.y -= s * 0.35 + s * 0.7; q.setFromAxisAngle(new THREE.Vector3(1, 0, 0), Math.PI);
      sc.set(s * 0.8, s * 0.8, s * 0.8); m4.compose(p, q, sc); spike.setMatrixAt(i, m4);
    }
    this.root.add(top, spike); this._keep(geo, spike.geometry);
  }

  _stars() {
    const N = 380, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = rand(Math.PI * 2), b = rand(0.1, 1.35), r = 120;
      pos[i * 3] = Math.cos(a) * Math.cos(b) * r; pos[i * 3 + 1] = Math.sin(b) * r; pos[i * 3 + 2] = Math.sin(a) * Math.cos(b) * r;
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color: this.def.floor === "solar" ? 0xfff0c0 : 0xdfe8ff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: this.def.floor === "solar" ? 0.25 : 0.8, fog: false, depthWrite: false });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; this.root.add(pts); this._keep(geo, mat);
  }

  _shafts() {
    const c = new THREE.Color(this.def.sun.color).lerp(new THREE.Color(this.def.accent), 0.3);
    const mat = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.018, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    const geo = new THREE.CylinderGeometry(0.5, 2.8, 30, 14, 1, true);
    for (let i = 0; i < 5; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(rand(-9, 9), 13, rand(-9, 3)); m.rotation.z = rand(-0.22, 0.22); m.rotation.x = rand(-0.15, 0.15);
      m.userData = { ph: rand(6.28), sp: rand(0.15, 0.4), bx: m.position.x };
      this.root.add(m); this.shafts.push(m);
    }
    this._keep(geo, mat);
  }

  _fog() {
    const tex = noiseTex(128, this.def.order * 1.7);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: new THREE.Color(this.def.fog.color).lerp(new THREE.Color(this.def.accent), 0.25).multiplyScalar(2.2), transparent: true, opacity: 0.2, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const geo = new THREE.CircleGeometry(this.R * 1.05, 40);
    this.fogs = [];
    for (let i = 0; i < 2; i++) {
      const m = new THREE.Mesh(geo, mat.clone());
      m.rotation.x = -Math.PI / 2; m.position.y = 0.55 + i * 0.7;
      m.material.map = tex.clone(); m.material.map.needsUpdate = true; m.material.map.repeat.set(2.2 + i, 2.2 + i);
      m.material.opacity = 0.055 - i * 0.02; m.renderOrder = 3;
      this.root.add(m); this.fogs.push(m); this._keep(m.material.map, m.material);
    }
    this._keep(tex, geo, mat);
  }

  /** storm realm: flickering lightning arcs between far pylons */
  _arcs() {
    const N = 4, pts = 10;
    this.arcs = [];
    for (let k = 0; k < N; k++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(pts * 3), 3));
      const m = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xd8c4ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.frustumCulled = false; this.root.add(m); this.arcs.push({ m, geo, pts, ttl: 0, cd: rand(0.5, 3) }); this._keep(geo, m.material);
    }
  }

  update(dt) {
    this.t += dt; const t = this.t;
    // flames flicker (instanced)
    if (this.flame) {
      const m4 = this._flameM, q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
      for (let i = 0; i < this.flameBase.length; i++) {
        const b = this.flameBase[i];
        const f = 0.85 + Math.sin(t * 9 + b[3]) * 0.15 + Math.sin(t * 17 + b[3] * 2) * 0.08;
        p.set(b[0], b[1] + f * 0.05, b[2]); sc.set(f * 0.95, f * 1.1, f * 0.95);
        m4.compose(p, q, sc); this.flame.setMatrixAt(i, m4);
      }
      this.flame.instanceMatrix.needsUpdate = true;
    }
    for (const s of this.shafts) { s.rotation.z += Math.sin(t * s.userData.sp + s.userData.ph) * dt * 0.02;  s.position.x = s.userData.bx + Math.sin(t * s.userData.sp + s.userData.ph) * 1.2; }
    if (this.fogs) this.fogs.forEach((f, i) => { const m = f.material.map; m.offset.x = (t * (0.012 + i * 0.008)) % 1; m.offset.y = (t * (0.007 - i * 0.004)) % 1; });
    if (this.arcs) for (const a of this.arcs) {
      a.cd -= dt;
      if (a.ttl > 0) { a.ttl -= dt; a.m.material.opacity = Math.max(0, a.ttl / 0.16) * (Math.random() < 0.5 ? 1 : 0.5); }
      else if (a.cd <= 0) {
        a.cd = rand(1.2, 4.5); a.ttl = 0.16;
        const a0 = rand(Math.PI * 2), a1 = a0 + rand(0.7, 1.6), R = this.R + 0.6;
        const p = a.geo.attributes.position;
        for (let i = 0; i < a.pts; i++) {
          const f = i / (a.pts - 1), ang = a0 + (a1 - a0) * f;
          p.setXYZ(i, Math.cos(ang) * R + rand(-0.4, 0.4), 2.6 + Math.sin(f * Math.PI) * 2.4 + rand(-0.4, 0.4), Math.sin(ang) * R + rand(-0.4, 0.4));
        }
        p.needsUpdate = true;
      }
    }
  }

  dispose() {
    this.group.remove(this.root);
    for (const d of this._disp) { try { d.dispose(); } catch (e) {} }
  }
}

/** animate the floor's emissive map (lava flow / frost shimmer / pulses) via a light shader patch */
export function patchFloorMaterial(mat, def) {
  const flow = STYLE[def.floor].flow;
  const u = { uTime: { value: 0 }, uFlow: { value: flow } };
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = u.uTime; sh.uniforms.uFlow = u.uFlow;
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uTime; uniform float uFlow;")
      .replace("#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
         #ifdef USE_EMISSIVEMAP
         float tf = uTime * uFlow;
         float w = 0.62 + 0.38 * sin(tf * 1.4 + vEmissiveMapUv.x * 21.0 + sin(vEmissiveMapUv.y * 17.0 + tf * 0.7) * 2.6)
                 + 0.18 * sin(tf * 3.1 + vEmissiveMapUv.y * 40.0);
         totalEmissiveRadiance *= clamp(w, 0.25, 1.5);
         #endif`);
  };
  mat.customProgramCacheKey = () => "td-floor-" + def.floor;
  return u;
}
