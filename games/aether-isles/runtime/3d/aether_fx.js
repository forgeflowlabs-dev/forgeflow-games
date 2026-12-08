/**
 * FFG runtime - 3d/aether_fx.js  (ES module)
 * Atmosphere and effects for Aether Isles: pooled particle systems (build dust, sparkles, production glints, drifting
 * aether motes, rain), drifting cloud sprites, the Storm Spirit (storm-cloud body, whirl, lightning, rain, point-light
 * flash) and the production / surge / block halo rings. All of it is time-driven from the render loop so it keeps working
 * (and finishes instantly) if the tab is throttled.
 */
import * as THREE from "three";
const _V = new URL(import.meta.url).search;   // siblings load with the same cache-bust stamp so every module is one instance
const { SCALE, TOPY } = await import("./aether_props.js" + _V);

function softDot() {
  const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)"); gr.addColorStop(0.35, "rgba(255,255,255,.55)"); gr.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
let _dot = null; const dotTex = () => (_dot = _dot || softDot());

export class Particles {
  constructor(max, size, opts) {
    opts = opts || {}; this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.life = new Float32Array(max); this.life0 = new Float32Array(max); this.base = new Float32Array(max * 3); this.grav = new Float32Array(max);
    this.geo = new THREE.BufferGeometry(); this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3)); this.geo.setAttribute("color", new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.PointsMaterial({ size, map: dotTex(), vertexColors: true, transparent: true, blending: opts.normal ? THREE.NormalBlending : THREE.AdditiveBlending, depthWrite: false, sizeAttenuation: true, toneMapped: false, opacity: opts.opacity == null ? 1 : opts.opacity });
    this.points = new THREE.Points(this.geo, this.mat); this.points.frustumCulled = false; this.cursor = 0; this.geo.setDrawRange(0, 0);
  }
  emit(x, y, z, vx, vy, vz, life, color, grav) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.max; if (this.n < this.max) this.n++;
    const c = color.isColor ? color : new THREE.Color(color);
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.life0[i] = life; this.base[i * 3] = c.r; this.base[i * 3 + 1] = c.g; this.base[i * 3 + 2] = c.b; this.grav[i] = grav == null ? 0 : grav;
  }
  update(dt) {
    let any = false, lo = 1e9, hi = -1;
    for (let i = 0; i < this.n; i++) {
      if (this.life[i] <= 0) { this.col[i * 3] = this.col[i * 3 + 1] = this.col[i * 3 + 2] = 0; continue; }
      any = true; if (i < lo) lo = i; if (i > hi) hi = i; this.life[i] -= dt; const f = Math.max(0, this.life[i] / this.life0[i]);
      this.vel[i * 3 + 1] -= this.grav[i] * dt; this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      const k = f < 0.5 ? f * 2 : 1; this.col[i * 3] = this.base[i * 3] * k; this.col[i * 3 + 1] = this.base[i * 3 + 1] * k; this.col[i * 3 + 2] = this.base[i * 3 + 2] * k;
    }
    this.geo.setDrawRange(any ? lo : 0, any ? hi - lo + 1 : 0); this.points.visible = any; this.geo.attributes.position.needsUpdate = true; this.geo.attributes.color.needsUpdate = true; return any;
  }
}

export function createFx(scene) {
  const sparks = new Particles(900, 0.22), dust = new Particles(500, 0.7, { opacity: 0.55 }), motes = new Particles(160, 0.18, { opacity: 0.8 }), rain = new Particles(380, 0.12, { opacity: 0.8 });
  [dust, sparks, motes, rain].forEach((p) => scene.add(p.points));
  const rnd = Math.random;
  const api = {
    sparks, dust, motes, rain, on: true,
    burst(x, y, z, o) {
      o = o || {}; if (!api.on) return; const n = o.n || 24, col = new THREE.Color(o.color || 0xffffff), sp = o.speed || 3, up = o.up == null ? 2.5 : o.up;
      for (let i = 0; i < n; i++) { const a = rnd() * 6.283, s = sp * (0.35 + rnd() * 0.65); sparks.emit(x + (rnd() - 0.5) * 0.3, y, z + (rnd() - 0.5) * 0.3, Math.cos(a) * s, up * (0.4 + rnd()), Math.sin(a) * s, (o.life || 0.9) * (0.6 + rnd() * 0.6), col.clone().multiplyScalar(0.8 + rnd() * 0.5), o.grav == null ? 5 : o.grav); }
    },
    puff(x, y, z, o) {
      o = o || {}; if (!api.on) return; const n = o.n || 14, col = new THREE.Color(o.color || 0xc9bfa6);
      for (let i = 0; i < n; i++) { const a = (i / n) * 6.283 + rnd() * 0.4, s = 0.9 + rnd() * 1.1; dust.emit(x + Math.cos(a) * 0.3, y, z + Math.sin(a) * 0.3, Math.cos(a) * s, 0.35 + rnd() * 0.5, Math.sin(a) * s, 0.7 + rnd() * 0.5, col.clone().multiplyScalar(0.45), -0.3); }
    },
    column(x, y, z, o) { o = o || {}; if (!api.on) return; const col = new THREE.Color(o.color || 0xffffff); for (let i = 0; i < (o.n || 18); i++) sparks.emit(x + (rnd() - 0.5) * 0.7, y + rnd() * 0.4, z + (rnd() - 0.5) * 0.7, (rnd() - 0.5) * 0.4, 2 + rnd() * 3, (rnd() - 0.5) * 0.4, 0.9 + rnd() * 0.8, col.clone().multiplyScalar(0.9), 0); },
    ambient(dt, t, color, center) {
      if (!api.on) return; if (rnd() < dt * 22) motes.emit((rnd() - 0.5) * 46, -2 + rnd() * 12, (rnd() - 0.5) * 46, (rnd() - 0.5) * 0.4, 0.15 + rnd() * 0.3, (rnd() - 0.5) * 0.4, 7 + rnd() * 5, color, 0);
    },
    update(dt) { sparks.update(dt); dust.update(dt); motes.update(dt); rain.update(dt); },
  };
  return api;
}

/* ------------------------------ clouds + sky dome ------------------------------ */
export function createClouds(scene, tex, rnd) {
  const group = new THREE.Group(), list = [];
  for (let i = 0; i < 16; i++) {
    const m = new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0.5, depthWrite: false, fog: false, color: 0xffffff }), s = new THREE.Sprite(m), a = rnd() * 6.283, d = 30 + rnd() * 60;
    s.scale.set(34 + rnd() * 40, 14 + rnd() * 14, 1); s.position.set(Math.cos(a) * d, -9 - rnd() * 14, Math.sin(a) * d - 6); s.userData = { vx: (rnd() < 0.5 ? -1 : 1) * (0.25 + rnd() * 0.5), base: 0.3 + rnd() * 0.4 }; group.add(s); list.push(s);
  }
  scene.add(group);
  return { group, tint(color, op) { list.forEach((s) => { s.material.color.set(color); s.material.opacity = op * s.userData.base * 1.8; }); }, update(dt) { list.forEach((s) => { s.position.x += s.userData.vx * dt; if (s.position.x > 95) s.position.x = -95; if (s.position.x < -95) s.position.x = 95; }); } };
}

/* ------------------------------ halo rings (production flash / surge / blocked isle) ------------------------------ */
export function createHalos(hexPos) {
  const group = new THREE.Group(), geo = new THREE.RingGeometry(SCALE * 0.8, SCALE * 0.97, 6, 1); geo.rotateX(-Math.PI / 2);
  const mk = (color, op) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const items = hexPos.map((p, i) => { const prod = new THREE.Mesh(geo, mk(0xfff2b0, 0)), surge = new THREE.Mesh(geo, mk(0x7fe0f5, 0)), tail = new THREE.Mesh(geo, mk(0xffd36a, 0)), pick = new THREE.Mesh(geo, mk(0x8affb0, 0)); [prod, surge, tail, pick].forEach((m, k) => { m.position.set(p.x, TOPY + 0.05 + k * 0.01, p.z); m.visible = false; group.add(m); }); return { prod, surge, tail, pick }; });
  return { group, items };
}

/* ------------------------------ the Storm Spirit ------------------------------ */
export function createSpirit(fx) {
  const g = new THREE.Group(), body = new THREE.Group(); g.add(body);
  const cloudMat = new THREE.MeshStandardMaterial({ color: 0x5a5478, emissive: 0x2a2450, emissiveIntensity: 0.55, roughness: 0.9, flatShading: true, transparent: true, opacity: 0.95 });
  for (const [x, y, z, s] of [[0, 0, 0, 1.0], [0.8, -0.1, 0.2, 0.7], [-0.8, -0.05, -0.1, 0.75], [0.3, 0.35, -0.4, 0.62], [-0.3, 0.3, 0.45, 0.6]]) { const m = new THREE.Mesh(new THREE.IcosahedronGeometry(s, 1), cloudMat); m.position.set(x, y, z); m.scale.y = 0.72; body.add(m); }
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xffe27a, toneMapped: false });
  for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), eyeMat); e.position.set(0.28 * s, 0.08, 0.86); e.scale.set(1, 1.4, 0.6); body.add(e); }
  const mouth = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.03, 6, 12, Math.PI), eyeMat); mouth.position.set(0, -0.2, 0.9); mouth.rotation.z = Math.PI; body.add(mouth);
  const whirlMat = new THREE.MeshBasicMaterial({ color: 0x9fb4ff, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const whirl = new THREE.Mesh(new THREE.ConeGeometry(1.0, 2.3, 14, 1, true), whirlMat); whirl.rotation.x = Math.PI; whirl.position.y = -1.5; g.add(whirl);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(1.55, 0.05, 6, 32), new THREE.MeshBasicMaterial({ color: 0x9fe8ff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false })); halo.rotation.x = Math.PI / 2; halo.position.y = -0.35; g.add(halo);
  const boltGeo = new THREE.BufferGeometry(), bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: 0xe8f4ff, transparent: true, opacity: 0.95, toneMapped: false })); bolt.visible = false; bolt.frustumCulled = false; g.add(bolt);
  const light = new THREE.PointLight(0x9fc8ff, 0, 16, 1.6); light.position.y = 0.6; g.add(light);
  const S = { group: g, hexXZ: { x: 0, z: 0 }, calm: false, flashT: 0, nextFlash: 2, tx: 0, tz: 0, moving: null, t: 0 };
  function strike() {
    const pts = []; let x = (Math.random() - 0.5) * 1.2, y = -0.3, z = (Math.random() - 0.5) * 1.2; pts.push(x, y, z);
    for (let i = 0; i < 6; i++) { x += (Math.random() - 0.5) * 0.7; y -= 0.34 + Math.random() * 0.3; z += (Math.random() - 0.5) * 0.7; pts.push(x, y, z); }
    boltGeo.setAttribute("position", new THREE.Float32BufferAttribute(pts, 3)); bolt.visible = true; S.flashT = 0.16; light.intensity = 90; fx.burst(g.position.x + x, g.position.y + y, g.position.z + z, { n: 10, color: 0xcfe8ff, speed: 1.6, up: 1.2, life: 0.5 });
  }
  S.strike = strike;
  S.place = (x, z, instant) => { S.tx = x; S.tz = z; if (instant) { S.hexXZ = { x, z }; g.position.set(x, TOPY + 3.1, z); S.moving = null; } };
  /** fly to (x,z) over `ms`; returns when time is up (driven by update) */
  S.flyTo = (x, z, ms) => { const from = g.position.clone(); S.moving = { t0: performance.now(), ms, from, to: new THREE.Vector3(x, TOPY + 3.1, z) }; S.hexXZ = { x, z }; };
  S.setCalm = (calm) => { S.calm = calm; cloudMat.color.set(calm ? 0x8aa6c8 : 0x5a5478); cloudMat.emissive.set(calm ? 0x38507a : 0x2a2450); whirlMat.color.set(calm ? 0x9fe8ff : 0x9fb4ff); };
  S.update = (dt, t, rainOn) => {
    S.t = t; body.rotation.y = Math.sin(t * 0.6) * 0.35; body.position.y = Math.sin(t * 1.4) * 0.16; whirl.rotation.y += dt * 3.2; halo.rotation.z += dt * 0.9;
    if (S.held) { /* carried by the player's hand: the controller sets the position */ }
    else if (S.moving) { const m = S.moving, p = Math.min(1, (performance.now() - m.t0) / m.ms), e = p * p * (3 - 2 * p); g.position.lerpVectors(m.from, m.to, e); g.position.y += Math.sin(p * Math.PI) * 3.2; if (Math.random() < dt * 60) fx.burst(g.position.x, g.position.y - 0.6, g.position.z, { n: 2, color: 0x9fb4ff, speed: 0.6, up: -0.2, life: 0.7, grav: 0 }); if (p >= 1) S.moving = null; }
    else g.position.y = TOPY + 3.1 + Math.sin(t * 1.1) * 0.12;
    if (S.flashT > 0) { S.flashT -= dt; light.intensity = Math.max(0, light.intensity * 0.82); if (S.flashT <= 0) { bolt.visible = false; light.intensity = 0; } }
    else if (!S.calm && fx.on) { S.nextFlash -= dt; if (S.nextFlash <= 0) { strike(); S.nextFlash = 1.4 + Math.random() * 2.6; } }
    if (rainOn && !S.calm && fx.on) for (let i = 0; i < Math.ceil(dt * 160); i++) { const a = Math.random() * 6.283, d = Math.sqrt(Math.random()) * 2.0; fx.rain.emit(g.position.x + Math.cos(a) * d, g.position.y - 0.4, g.position.z + Math.sin(a) * d, 0, -9, 0, 0.55, 0xa8c4ff, 0); }
  };
  return S;
}
