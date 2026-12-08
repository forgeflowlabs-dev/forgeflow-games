// Effects: particles, projectiles, ribbon trails, shockwaves, debris, rail beams.
import {
  AdditiveBlending, BoxGeometry, BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, Float32BufferAttribute, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh,
  MeshBasicMaterial, MeshStandardMaterial, NormalBlending, PerspectiveCamera, Points, Quaternion, ShaderMaterial, SphereGeometry, TetrahedronGeometry, Vector3, CylinderGeometry,
} from 'three';
import type { Projectile } from '../sim/types';

// ---------------------------------------------------------------- particles
export class Particles {
  points: Points;
  private cap: number; private next = 0;
  pos: Float32Array; vel: Float32Array; col: Float32Array; size: Float32Array;
  life: Float32Array; max: Float32Array; s0: Float32Array; s1: Float32Array; c0: Float32Array; drag: Float32Array; grav: Float32Array;
  uScale = { value: 600 };
  constructor(cap: number, additive: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3); this.vel = new Float32Array(cap * 3); this.col = new Float32Array(cap * 4); this.size = new Float32Array(cap);
    this.life = new Float32Array(cap); this.max = new Float32Array(cap).fill(1); this.s0 = new Float32Array(cap); this.s1 = new Float32Array(cap); this.c0 = new Float32Array(cap * 4); this.drag = new Float32Array(cap); this.grav = new Float32Array(cap);
    const g = new BufferGeometry();
    const pa = new BufferAttribute(this.pos, 3), ca = new BufferAttribute(this.col, 4), sa = new BufferAttribute(this.size, 1);
    pa.setUsage(DynamicDrawUsage); ca.setUsage(DynamicDrawUsage); sa.setUsage(DynamicDrawUsage);
    g.setAttribute('position', pa); g.setAttribute('aCol', ca); g.setAttribute('aSize', sa);
    const mat = new ShaderMaterial({
      uniforms: { uScale: this.uScale }, transparent: true, depthWrite: false, blending: additive ? AdditiveBlending : NormalBlending,
      vertexShader: `attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vC; void main(){ vC = aCol; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aSize * uScale / max(0.1, -mv.z), 0.0, 900.0); }`,
      fragmentShader: additive
        ? `varying vec4 vC; void main(){ float d = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - d), 1.6); if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb * a * vC.a, a * vC.a); }`
        : `varying vec4 vC; void main(){ vec2 p = gl_PointCoord - 0.5; float d = length(p) * 2.0; float a = smoothstep(1.0, 0.25, d) * vC.a; if (a < 0.004) discard; gl_FragColor = vec4(vC.rgb, a); }`,
    });
    this.points = new Points(g, mat); this.points.frustumCulled = false;
  }
  emit(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, s0: number, s1: number, r: number, g: number, b: number, a: number, drag = 0, grav = 0) {
    const i = this.next; this.next = (this.next + 1) % this.cap;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z; this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.life[i] = life; this.max[i] = life; this.s0[i] = s0; this.s1[i] = s1; this.c0[i * 4] = r; this.c0[i * 4 + 1] = g; this.c0[i * 4 + 2] = b; this.c0[i * 4 + 3] = a; this.drag[i] = drag; this.grav[i] = grav;
  }
  update(dt: number) {
    const { pos, vel, col, size, life, max, s0, s1, c0, drag, grav } = this;
    for (let i = 0; i < this.cap; i++) {
      if (life[i] <= 0) { size[i] = 0; continue; }
      life[i] -= dt;
      if (life[i] <= 0) { size[i] = 0; col[i * 4 + 3] = 0; continue; }
      const k = 1 - life[i] / max[i];
      const d = Math.exp(-drag[i] * dt);
      vel[i * 3] *= d; vel[i * 3 + 1] = vel[i * 3 + 1] * d - grav[i] * dt; vel[i * 3 + 2] *= d;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      size[i] = s0[i] + (s1[i] - s0[i]) * k;
      const fade = k < 0.1 ? k / 0.1 : 1 - (k - 0.1) / 0.9;
      col[i * 4] = c0[i * 4]; col[i * 4 + 1] = c0[i * 4 + 1]; col[i * 4 + 2] = c0[i * 4 + 2]; col[i * 4 + 3] = c0[i * 4 + 3] * fade * fade;
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true; (g.getAttribute('aCol') as BufferAttribute).needsUpdate = true; (g.getAttribute('aSize') as BufferAttribute).needsUpdate = true;
  }
  clear() { this.life.fill(0); }
}

// ---------------------------------------------------------------- ribbon trails
export class Ribbon {
  mesh: Mesh; private n: number; private pts: Vector3[] = []; private ages: number[] = [];
  private posA: Float32Array; private alphaA: Float32Array; width = 1; color = new Color();
  intensity = 1;
  constructor(n = 26) {
    this.n = n;
    this.posA = new Float32Array(n * 2 * 3); this.alphaA = new Float32Array(n * 2);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(this.posA, 3).setUsage(DynamicDrawUsage)); g.setAttribute('aA', new BufferAttribute(this.alphaA, 1).setUsage(DynamicDrawUsage));
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    g.setIndex(idx);
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { uCol: { value: this.color } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2,
      vertexShader: `attribute float aA; varying float vA; void main(){ vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying float vA; uniform vec3 uCol; void main(){ gl_FragColor = vec4(uCol * vA * 2.2, vA); }`,
    }));
    this.mesh.frustumCulled = false;
  }
  reset() { this.pts.length = 0; this.ages.length = 0; }
  push(p: Vector3, dt: number) {
    for (let i = 0; i < this.ages.length; i++) this.ages[i] += dt;
    this.pts.unshift(p.clone()); this.ages.unshift(0);
    if (this.pts.length > this.n) { this.pts.pop(); this.ages.pop(); }
  }
  update(cam: Vector3, life: number) {
    const m = this.pts.length;
    const _d = new Vector3(), _s = new Vector3(), _v = new Vector3();
    for (let i = 0; i < this.n; i++) {
      const j = Math.min(i, m - 1);
      if (m < 2) { this.alphaA[i * 2] = this.alphaA[i * 2 + 1] = 0; continue; }
      const p = this.pts[j];
      const a = this.pts[Math.max(0, j - 1)], b = this.pts[Math.min(m - 1, j + 1)];
      _d.copy(a).sub(b); if (_d.lengthSq() < 1e-8) _d.set(0, 0, 1); _d.normalize();
      _v.copy(p).sub(cam);
      _s.crossVectors(_d, _v).normalize().multiplyScalar(this.width * (1 - j / this.n) * 0.5);
      this.posA.set([p.x + _s.x, p.y + _s.y, p.z + _s.z, p.x - _s.x, p.y - _s.y, p.z - _s.z], i * 6);
      const age = this.ages[j] / life;
      const al = Math.max(0, 1 - age) * (1 - j / this.n) * this.intensity;
      this.alphaA[i * 2] = this.alphaA[i * 2 + 1] = i < m ? al : 0;
    }
    const g = this.mesh.geometry;
    (g.getAttribute('position') as BufferAttribute).needsUpdate = true; (g.getAttribute('aA') as BufferAttribute).needsUpdate = true;
  }
}

// ---------------------------------------------------------------- the effects hub
interface Shock { mesh: Mesh; t: number; dur: number; r: number; mat: ShaderMaterial }
interface Beam { mesh: Mesh; t: number; mat: MeshBasicMaterial }
const _q = new Quaternion(), _m = new Matrix4(), _v = new Vector3(), _z = new Vector3(0, 0, 1), _s = new Vector3(), _p = new Vector3();

export class FX {
  group = new Group();
  glow = new Particles(7000, true);
  smoke = new Particles(2600, false);
  shocks: Shock[] = [];
  beams: Beam[] = [];
  debris: InstancedMesh; private dData: { p: Vector3; v: Vector3; r: Vector3; w: Vector3; life: number; max: number; s: number }[] = [];
  private projMeshes: Record<string, InstancedMesh> = {};
  flash = 0; shake = 0;
  lightFlash = 0;
  reduceFlash = false;
  quality = 1;

  constructor() {
    this.group.add(this.glow.points, this.smoke.points);
    const sg = new SphereGeometry(1, 28, 18);
    for (let i = 0; i < 10; i++) {
      const mat = new ShaderMaterial({
        uniforms: { uA: { value: 0 }, uCol: { value: new Color(1, 0.6, 0.2) } }, transparent: true, depthWrite: false, blending: AdditiveBlending, side: 2,
        vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position,1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vN; varying vec3 vV; uniform float uA; uniform vec3 uCol; void main(){ float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2); gl_FragColor = vec4(uCol * f * uA * 3.0, f * uA); }`,
      });
      const mesh = new Mesh(sg, mat); mesh.visible = false; mesh.frustumCulled = false; this.group.add(mesh);
      this.shocks.push({ mesh, t: 99, dur: 1, r: 1, mat });
    }
    for (let i = 0; i < 8; i++) {
      const g = new BoxGeometry(1, 1, 1).translate(0, 0, 0.5);
      const mat = new MeshBasicMaterial({ color: 0xffffff, transparent: true, blending: AdditiveBlending, depthWrite: false });
      const mesh = new Mesh(g, mat); mesh.visible = false; mesh.frustumCulled = false; this.group.add(mesh); this.beams.push({ mesh, t: 99, mat });
    }
    const dg = new TetrahedronGeometry(1);
    this.debris = new InstancedMesh(dg, new MeshStandardMaterial({ color: 0x1a1d2a, emissive: 0xff5a1a, emissiveIntensity: 1.6, metalness: 0.8, roughness: 0.5 }), 220);
    this.debris.instanceMatrix.setUsage(DynamicDrawUsage); this.debris.frustumCulled = false; this.debris.count = 0;
    this.group.add(this.debris);
    const mk = (g: BufferGeometry, cap = 460) => { const m = new InstancedMesh(g, new MeshBasicMaterial({ color: 0xffffff }), cap); m.frustumCulled = false; m.count = 0; m.instanceMatrix.setUsage(DynamicDrawUsage); this.group.add(m); return m; };
    this.projMeshes.cannon = mk(new BoxGeometry(0.45, 0.45, 1).translate(0, 0, 0.5));
    this.projMeshes.rocket = mk(new CylinderGeometry(0.32, 0.32, 1, 8).rotateX(Math.PI / 2));
    this.projMeshes.flak = mk(new IcosahedronGeometry(1, 1));
    this.projMeshes.mine = mk(new IcosahedronGeometry(1, 0));
    this.projMeshes.decoy = mk(new IcosahedronGeometry(1, 1));
    for (const k of Object.keys(this.projMeshes)) { const m = this.projMeshes[k]; m.setColorAt(0, new Color()); }
  }

  setViewport(h: number, fovDeg: number) { const s = h / (2 * Math.tan((fovDeg * Math.PI) / 360)); this.glow.uScale.value = s; this.smoke.uScale.value = s; }

  update(dt: number, cam: PerspectiveCamera, time: number) {
    this.glow.update(dt); this.smoke.update(dt);
    this.flash = Math.max(0, this.flash - dt * 2.4);
    this.lightFlash = Math.max(0, this.lightFlash - dt * 3);
    this.shake = Math.max(0, this.shake - dt * 1.7);
    for (const s of this.shocks) {
      if (s.t >= s.dur) { s.mesh.visible = false; continue; }
      s.t += dt; const k = Math.min(1, s.t / s.dur);
      s.mesh.visible = true; s.mesh.scale.setScalar(s.r * (1 - Math.pow(1 - k, 3)) + 0.01); s.mat.uniforms.uA.value = Math.pow(1 - k, 1.6);
    }
    for (const b of this.beams) {
      if (b.t >= 0.4) { b.mesh.visible = false; continue; }
      b.t += dt; b.mesh.visible = true; b.mat.opacity = Math.max(0, 1 - b.t / 0.4);
      const k = b.t / 0.4; b.mesh.scale.x = b.mesh.scale.y = (1 - k) * 1.1 + 0.05;
    }
    // debris
    let n = 0;
    for (let i = this.dData.length - 1; i >= 0; i--) {
      const d = this.dData[i]; d.life -= dt;
      if (d.life <= 0) { this.dData.splice(i, 1); continue; }
      d.v.y -= 22 * dt; d.v.multiplyScalar(Math.exp(-0.25 * dt)); d.p.addScaledVector(d.v, dt); d.r.addScaledVector(d.w, dt);
    }
    for (const d of this.dData) {
      _q.setFromAxisAngle(_p.set(d.r.x, d.r.y, d.r.z).normalize(), d.r.length());
      const k = Math.min(1, d.life / 0.6);
      _m.compose(d.p, _q, _s.setScalar(d.s * k)); this.debris.setMatrixAt(n++, _m);
      if (n >= 220) break;
    }
    this.debris.count = n; this.debris.instanceMatrix.needsUpdate = true;
    void cam; void time;
  }

  // ---- projectiles drawn each frame from the sim list
  drawProjectiles(list: Projectile[], time: number) {
    const cnt: Record<string, number> = { cannon: 0, rocket: 0, flak: 0, mine: 0, decoy: 0 };
    const c = new Color();
    for (const p of list) {
      const mesh = this.projMeshes[p.kind]; if (!mesh) continue;
      const i = cnt[p.kind]++; if (i >= 460) continue;
      const sp = p.vel.length();
      if (p.kind === 'cannon') {
        _v.copy(p.vel).divideScalar(sp || 1); _q.setFromUnitVectors(_z, _v);
        _m.compose(p.pos, _q, _s.set(1, 1, Math.min(11, sp * 0.03))); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, c.setRGB(0.5, 4.2, 5.2));
        if (p.team !== 0) mesh.setColorAt(i, c.setRGB(5.2, 1.2, 3.4));
      } else if (p.kind === 'rocket') {
        _v.copy(p.vel).divideScalar(sp || 1); _q.setFromUnitVectors(_z, _v);
        _m.compose(p.pos, _q, _s.set(1, 1, 3.6)); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, c.setRGB(3.4, 1.8, 0.8));
        this.glow.emit(p.pos.x, p.pos.y, p.pos.z, -p.vel.x * 0.05, -p.vel.y * 0.05, -p.vel.z * 0.05, 0.22, 2.2, 0.4, 1.0, 0.55, 0.2, 0.9, 2);
        if (this.quality > 0) this.smoke.emit(p.pos.x - _v.x * 2, p.pos.y - _v.y * 2, p.pos.z - _v.z * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, (Math.random() - 0.5) * 2, 1.6, 1.0, 5.5, 0.5, 0.5, 0.55, 0.38, 1.2);
      } else if (p.kind === 'flak') {
        _m.compose(p.pos, _q.identity(), _s.setScalar(1.2)); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, c.setRGB(4, 3, 0.8));
        this.glow.emit(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, 0.18, 2.4, 0.6, 1, 0.8, 0.3, 0.8, 3);
      } else if (p.kind === 'mine') {
        const blink = Math.sin(time * 8 + p.id) > 0 ? 1 : 0.25;
        _m.compose(p.pos, _q.identity(), _s.setScalar(1.6)); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, c.setRGB(4 * blink, 0.4 * blink, 0.9 * blink));
        if (blink > 0.9 && Math.random() < 0.25) this.glow.emit(p.pos.x, p.pos.y, p.pos.z, 0, 0, 0, 0.3, 5, 0.5, 1, 0.2, 0.4, 0.8, 0);
      } else {
        const f = 0.7 + Math.random() * 0.6;
        _m.compose(p.pos, _q.identity(), _s.setScalar(1.4)); mesh.setMatrixAt(i, _m); mesh.setColorAt(i, c.setRGB(5 * f, 4 * f, 1.5 * f));
        this.glow.emit(p.pos.x, p.pos.y, p.pos.z, (Math.random() - 0.5) * 6, (Math.random() - 0.5) * 6 - 3, (Math.random() - 0.5) * 6, 0.7, 3.5, 0.5, 1, 0.85, 0.4, 0.8, 1);
      }
    }
    for (const k of Object.keys(this.projMeshes)) { const m = this.projMeshes[k]; m.count = Math.min(460, cnt[k]); m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
  }

  // ---- one-shot effects
  explosion(pos: Vector3, radius: number, kind: string) {
    const R = radius, big = R > 30;
    const nGlow = Math.round((kind === 'small' ? 6 : 26 + R * 0.6) * (this.quality > 0 ? 1 : 0.5));
    for (let i = 0; i < nGlow; i++) {
      const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = (0.4 + Math.random()) * R * (kind === 'small' ? 1.2 : 0.9);
      const dx = Math.sin(b) * Math.cos(a), dy = Math.cos(b), dz = Math.sin(b) * Math.sin(a);
      this.glow.emit(pos.x + dx * R * 0.1, pos.y + dy * R * 0.1, pos.z + dz * R * 0.1, dx * sp, dy * sp, dz * sp, 0.5 + Math.random() * 0.7, R * 0.32, R * 0.08, 1, 0.55 + Math.random() * 0.3, 0.15, 0.95, 2.2);
    }
    // core flash
    this.glow.emit(pos.x, pos.y, pos.z, 0, 0, 0, 0.28, R * 2.4, R * 3.4, 1, 0.9, 0.7, 1, 0);
    if (kind !== 'small') {
      const nS = Math.round((10 + R * 0.5) * (this.quality > 0 ? 1 : 0.4));
      for (let i = 0; i < nS; i++) {
        const sp = Math.random() * R * 0.5;
        this.smoke.emit(pos.x, pos.y, pos.z, (Math.random() - 0.5) * sp, (Math.random() - 0.3) * sp, (Math.random() - 0.5) * sp, 2 + Math.random() * 2.2, R * 0.25, R * 0.9, 0.13, 0.12, 0.15, 0.7, 0.8);
      }
      const nSp = 30 + Math.round(R);
      for (let i = 0; i < nSp; i++) {
        const sp = (0.6 + Math.random()) * R * 2.2;
        const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1);
        this.glow.emit(pos.x, pos.y, pos.z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp, Math.sin(b) * Math.sin(a) * sp, 0.6 + Math.random(), 0.5, 0.2, 1, 0.8, 0.4, 1, 0.8, 18);
      }
      this.shockwave(pos, R * (big ? 3.2 : 2.4), big ? 0.9 : 0.6, new Color(1, 0.55, 0.2));
      if (kind === 'ship' || kind === 'capital') {
        const nD = kind === 'capital' ? 40 : 14;
        for (let i = 0; i < nD && this.dData.length < 220; i++) {
          const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = (0.4 + Math.random()) * R * 1.8;
          this.dData.push({ p: pos.clone(), v: new Vector3(Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp * 0.7 + 8, Math.sin(b) * Math.sin(a) * sp), r: new Vector3(Math.random(), Math.random(), Math.random()), w: new Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6), life: 1.6 + Math.random() * 1.8, max: 3, s: 0.35 + Math.random() * (kind === 'capital' ? 3.2 : 0.9) });
        }
      }
      this.lightFlash = Math.max(this.lightFlash, Math.min(1, R / 40));
      if (!this.reduceFlash) this.flash = Math.max(this.flash, Math.min(0.5, R / 120));
    }
  }
  shockwave(pos: Vector3, r: number, dur: number, color: Color) {
    const s = this.shocks.find((x) => x.t >= x.dur) ?? this.shocks[0];
    s.t = 0; s.dur = dur; s.r = r; s.mesh.position.copy(pos); s.mat.uniforms.uCol.value.copy(color); s.mesh.visible = true;
  }
  empBurst(pos: Vector3, r: number) { this.shockwave(pos, r, 0.8, new Color(0.6, 0.4, 1)); this.shockwave(pos, r * 0.6, 0.5, new Color(0.9, 0.8, 1)); }
  muzzle(pos: Vector3, dir: Vector3, c: [number, number, number]) { this.glow.emit(pos.x, pos.y, pos.z, dir.x * 8, dir.y * 8, dir.z * 8, 0.09, 2.2, 0.5, c[0], c[1], c[2], 0.9, 0); }
  sparks(pos: Vector3, n: number, c: [number, number, number], speed = 30) {
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, b = Math.acos(2 * Math.random() - 1), sp = Math.random() * speed; this.glow.emit(pos.x, pos.y, pos.z, Math.sin(b) * Math.cos(a) * sp, Math.cos(b) * sp, Math.sin(b) * Math.sin(a) * sp, 0.25 + Math.random() * 0.4, 0.8, 0.1, c[0], c[1], c[2], 1, 4, 12); }
  }
  railBeam(from: Vector3, to: Vector3) {
    const b = this.beams.find((x) => x.t >= 0.4) ?? this.beams[0];
    b.t = 0; b.mesh.position.copy(from); b.mesh.lookAt(to); b.mesh.scale.set(1.1, 1.1, from.distanceTo(to)); b.mat.color.setRGB(2.5, 0.5, 2.2); b.mesh.visible = true;
    const n = Math.min(60, Math.floor(from.distanceTo(to) / 12));
    for (let i = 0; i < n; i++) { const t = i / n; this.glow.emit(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t, from.z + (to.z - from.z) * t, 0, 0, 0, 0.6, 3, 1, 1, 0.3, 0.9, 0.8, 0); }
  }
  clear() { this.glow.clear(); this.smoke.clear(); this.dData.length = 0; for (const s of this.shocks) s.t = 99; for (const b of this.beams) b.t = 99; }
}
