import * as THREE from 'three';
import { softDotTexture } from './materials.js';

/**
 * Particle / decal / screen FX for Grid Rush.
 *
 * - One pooled THREE.Points draw call for every spark, burst and trail puff
 *   (soft additive sprites). The old version created a Mesh + material per
 *   particle (~25/s per racer) — constant GC churn and draw-call spikes.
 * - Skid marks: a ring buffer of glowing road decals laid while drifting.
 * - Speed streaks: camera-space light streaks that fade in near top speed/boost.
 * - Camera shake is an additive offset (never accumulates into the camera rig).
 */
const MAX_P = 2400;
const MAX_SKID = 700;
const STREAKS = 56;

const PT_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute vec3 aColor;
  varying float vAlpha;
  varying vec3 vColor;
  uniform float uScale;
  void main() {
    vAlpha = aAlpha;
    vColor = aColor;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * uScale / max(0.1, -mv.z);
    gl_Position = projectionMatrix * mv;
  }`;
const PT_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  varying float vAlpha;
  varying vec3 vColor;
  void main() {
    vec4 t = texture2D(uMap, gl_PointCoord);
    float a = t.a * vAlpha;
    if (a < 0.003) discard;
    gl_FragColor = vec4(vColor, a);
  }`;

export class RaceFX {
  constructor(scene) {
    this.scene = scene;
    this.shake = 0;
    this.shakeScale = 1;
    this._shakeOff = new THREE.Vector3();
    this.rings = [];
    this.bolts = [];
    this.quality = 'high';

    // ── pooled particles ──
    const g = new THREE.BufferGeometry();
    this.pPos = new Float32Array(MAX_P * 3);
    this.pCol = new Float32Array(MAX_P * 3);
    this.pSize = new Float32Array(MAX_P);
    this.pAlpha = new Float32Array(MAX_P);
    this.pVel = new Float32Array(MAX_P * 3);
    this.pLife = new Float32Array(MAX_P);
    this.pMax = new Float32Array(MAX_P);
    this.pS0 = new Float32Array(MAX_P);
    this.pS1 = new Float32Array(MAX_P);
    this.pGrav = new Float32Array(MAX_P);
    this.pDrag = new Float32Array(MAX_P);
    this.pA0 = new Float32Array(MAX_P);
    this.pNext = 0;
    g.setAttribute('position', new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.pSize, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.pAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.pMat = new THREE.ShaderMaterial({
      vertexShader: PT_VERT,
      fragmentShader: PT_FRAG,
      uniforms: { uMap: { value: softDotTexture() }, uScale: { value: 400 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, this.pMat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);

    // ── skid decals (ring buffer of quads) ──
    const sg = new THREE.BufferGeometry();
    this.sPos = new Float32Array(MAX_SKID * 4 * 3);
    this.sCol = new Float32Array(MAX_SKID * 4 * 4);
    this.sAge = new Float32Array(MAX_SKID);
    this.sBase = new Float32Array(MAX_SKID * 3);
    const sIdx = new Uint16Array(MAX_SKID * 6);
    for (let i = 0; i < MAX_SKID; i++) {
      const v = i * 4;
      sIdx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
      this.sAge[i] = 99;
    }
    sg.setAttribute('position', new THREE.BufferAttribute(this.sPos, 3).setUsage(THREE.DynamicDrawUsage));
    sg.setAttribute('color', new THREE.BufferAttribute(this.sCol, 4).setUsage(THREE.DynamicDrawUsage));
    sg.setIndex(new THREE.BufferAttribute(sIdx, 1));
    sg.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
    this.skidMesh = new THREE.Mesh(
      sg,
      new THREE.MeshBasicMaterial({
        vertexColors: true,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -3,
      })
    );
    this.skidMesh.frustumCulled = false;
    scene.add(this.skidMesh);
    this.sNext = 0;
    this._skidDirty = false;

    // ── speed streaks (camera-space) ──
    this.streakGroup = null;
    this.streakAmt = 0;
  }

  /** Called when the camera is known (game constructor). */
  attachCamera(camera) {
    const g = new THREE.BufferGeometry();
    const pos = new Float32Array(STREAKS * 4 * 3);
    const fade = new Float32Array(STREAKS * 4);
    const idx = new Uint16Array(STREAKS * 6);
    this.stk = [];
    for (let i = 0; i < STREAKS; i++) {
      const v = i * 4;
      idx.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], i * 6);
      fade.set([0, 0, 1, 1], v);
      this.stk.push(this._newStreak({}, true));
    }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aFade', new THREE.BufferAttribute(fade, 1));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    const mat = new THREE.ShaderMaterial({
      vertexShader: `attribute float aFade; varying float vF; void main(){ vF=aFade; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);} `,
      fragmentShader: `uniform float uA; uniform vec3 uC; varying float vF; void main(){ float a=uA*vF*vF; gl_FragColor=vec4(uC,a);} `,
      uniforms: { uA: { value: 0 }, uC: { value: new THREE.Color(0xbfefff) } },
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    });
    this.streakMesh = new THREE.Mesh(g, mat);
    this.streakMesh.frustumCulled = false;
    this.streakMesh.renderOrder = 20;
    camera.add(this.streakMesh);
    if (!camera.parent) this.scene.add(camera);
  }

  _newStreak(o, spread) {
    const a = Math.random() * Math.PI * 2;
    const r = 2.2 + Math.random() * 3.8;
    o.x = Math.cos(a) * r * 1.5;
    o.y = Math.sin(a) * r * 0.85;
    o.z = -(spread ? 4 + Math.random() * 40 : 40 + Math.random() * 8);
    o.len = 2.5 + Math.random() * 5;
    o.w = 0.018 + Math.random() * 0.025;
    return o;
  }

  clear() {
    this.pLife.fill(0);
    this.pAlpha.fill(0);
    this.pSize.fill(0);
    this.points.geometry.attributes.aAlpha.needsUpdate = true;
    for (const r of this.rings) this._dispose(r.mesh);
    for (const b of this.bolts) this._dispose(b.mesh);
    this.rings = [];
    this.bolts = [];
    this.sAge.fill(99);
    this.sCol.fill(0);
    this.skidMesh.geometry.attributes.color.needsUpdate = true;
    this.shake = 0;
    this.streakAmt = 0;
  }

  _dispose(mesh) {
    this.scene.remove(mesh);
    mesh.geometry?.dispose();
    mesh.material?.dispose();
  }

  /** Low quality spawns fewer particles. */
  _count(n) {
    return this.quality === 'low' ? Math.max(1, Math.round(n * 0.5)) : n;
  }

  _emit(x, y, z, vx, vy, vz, life, s0, s1, color, alpha = 1, grav = 6, drag = 1.5) {
    const i = this.pNext;
    this.pNext = (i + 1) % MAX_P;
    const o = i * 3;
    this.pPos[o] = x;
    this.pPos[o + 1] = y;
    this.pPos[o + 2] = z;
    this.pVel[o] = vx;
    this.pVel[o + 1] = vy;
    this.pVel[o + 2] = vz;
    this.pCol[o] = color.r;
    this.pCol[o + 1] = color.g;
    this.pCol[o + 2] = color.b;
    this.pLife[i] = life;
    this.pMax[i] = life;
    this.pS0[i] = s0;
    this.pS1[i] = s1;
    this.pA0[i] = alpha;
    this.pGrav[i] = grav;
    this.pDrag[i] = drag;
    this.pSize[i] = s0;
    this.pAlpha[i] = alpha;
  }

  burst(pos, color = 0x00f0ff, count = 14, speed = 12) {
    const c = _col.set(color);
    for (let i = 0, n = this._count(count); i < n; i++) {
      this._emit(
        pos.x,
        pos.y + 0.4,
        pos.z,
        (Math.random() - 0.5) * speed,
        Math.random() * speed * 0.7,
        (Math.random() - 0.5) * speed,
        0.45 + Math.random() * 0.35,
        1.1,
        0.2,
        c,
        1,
        9,
        1.2
      );
    }
  }

  sparks(pos, forward, color = 0xffe566, count = 6) {
    const c = _col.set(color);
    for (let i = 0, n = this._count(count); i < n; i++) {
      const k = -4 - Math.random() * 8;
      this._emit(
        pos.x,
        pos.y + 0.15,
        pos.z,
        forward.x * k + (Math.random() - 0.5) * 6,
        Math.random() * 4,
        forward.z * k + (Math.random() - 0.5) * 6,
        0.25 + Math.random() * 0.2,
        0.55,
        0.1,
        c,
        1,
        14,
        0.6
      );
    }
  }

  /** Thruster exhaust puff (boost / overclock). */
  trail(pos, color = 0xff6622) {
    const c = _col.set(color);
    this._emit(pos.x, pos.y + 0.25, pos.z, (Math.random() - 0.5) * 0.6, 0.5, (Math.random() - 0.5) * 0.6, 0.32, 1.6, 0.4, c, 0.75, 0, 2.5);
  }

  /** Wall scrape: hot sparks thrown along the barrier. */
  scrape(pos, side, vel, color = 0xffd27a) {
    const c = _col.set(color);
    for (let i = 0, n = this._count(3); i < n; i++) {
      this._emit(
        pos.x + side.x * 1.1,
        pos.y + 0.2,
        pos.z + side.z * 1.1,
        vel.x * 0.6 - side.x * Math.random() * 4 + (Math.random() - 0.5) * 3,
        1 + Math.random() * 4,
        vel.z * 0.6 - side.z * Math.random() * 4 + (Math.random() - 0.5) * 3,
        0.22 + Math.random() * 0.25,
        0.5,
        0.08,
        c,
        1,
        16,
        0.4
      );
    }
  }

  /** Lay one skid-decal segment between the last and current pad positions. */
  skidMark(r, color) {
    const fwd = r.forward;
    const right = r.right;
    const pads = r._skidPads || (r._skidPads = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]);
    const y = (r.roadY ?? r.position.y - 1.15) + 0.07; // road surface + a hair
    const back = -1.3;
    for (let k = 0; k < 2; k++) {
      const sx = k === 0 ? -0.8 : 0.8;
      const cur = pads[k + 2].set(
        r.position.x + fwd.x * back + right.x * sx,
        y,
        r.position.z + fwd.z * back + right.z * sx
      );
      if (r._skidLive) this._skidQuad(pads[k], cur, right, color);
      pads[k].copy(cur);
    }
    r._skidLive = true;
  }

  endSkid(r) {
    r._skidLive = false;
  }

  _skidQuad(a, b, right, color) {
    const i = this.sNext;
    this.sNext = (i + 1) % MAX_SKID;
    const w = 0.22;
    const o = i * 12;
    this.sPos.set(
      [
        a.x - right.x * w, a.y, a.z - right.z * w,
        a.x + right.x * w, a.y, a.z + right.z * w,
        b.x - right.x * w, b.y, b.z - right.z * w,
        b.x + right.x * w, b.y, b.z + right.z * w,
      ],
      o
    );
    const c = _col.set(color);
    this.sBase[i * 3] = c.r;
    this.sBase[i * 3 + 1] = c.g;
    this.sBase[i * 3 + 2] = c.b;
    this.sAge[i] = 0;
    this.skidMesh.geometry.attributes.position.needsUpdate = true;
    this._skidDirty = true;
  }

  empRing(pos, color = 0xff2bd6) {
    const mesh = new THREE.Mesh(
      new THREE.TorusGeometry(1.2, 0.12, 6, 40),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, toneMapped: false, depthWrite: false })
    );
    mesh.rotation.x = Math.PI / 2;
    mesh.position.copy(pos);
    mesh.position.y += 0.6;
    this.scene.add(mesh);
    this.rings.push({ mesh, life: 0.55, max: 0.55, grow: 28 });
  }

  lashBolt(from, to, color = 0xffe566) {
    const dir = to.clone().sub(from);
    const len = dir.length();
    const mesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.09, Math.max(0.5, len), 5),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.95, toneMapped: false })
    );
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.position.y += 0.8;
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    this.scene.add(mesh);
    this.bolts.push({ mesh, life: 0.18, max: 0.18 });
    this.burst(to, color, 10, 10);
  }

  addShake(amount = 0.35) {
    this.shake = Math.min(1.2, this.shake + amount);
  }

  /** Target 0..1 for the speed streak overlay (set each frame by the game). */
  setSpeedStreaks(amount) {
    this.streakAmt = amount;
  }

  update(dt, speedForStreaks = 0) {
    // particles
    for (let i = 0; i < MAX_P; i++) {
      if (this.pLife[i] <= 0) continue;
      const o = i * 3;
      this.pLife[i] -= dt;
      if (this.pLife[i] <= 0) {
        this.pAlpha[i] = 0;
        this.pSize[i] = 0;
        continue;
      }
      const dk = Math.exp(-this.pDrag[i] * dt);
      this.pVel[o] *= dk;
      this.pVel[o + 2] *= dk;
      this.pVel[o + 1] = this.pVel[o + 1] * dk - this.pGrav[i] * dt;
      this.pPos[o] += this.pVel[o] * dt;
      this.pPos[o + 1] += this.pVel[o + 1] * dt;
      this.pPos[o + 2] += this.pVel[o + 2] * dt;
      const t = this.pLife[i] / this.pMax[i];
      this.pAlpha[i] = this.pA0[i] * t;
      this.pSize[i] = this.pS1[i] + (this.pS0[i] - this.pS1[i]) * t;
    }
    const ga = this.points.geometry.attributes;
    ga.position.needsUpdate = true;
    ga.aAlpha.needsUpdate = true;
    ga.aSize.needsUpdate = true;
    ga.aColor.needsUpdate = true;

    // skid fade (8 s)
    let any = this._skidDirty;
    for (let i = 0; i < MAX_SKID; i++) {
      if (this.sAge[i] > 8) continue;
      this.sAge[i] += dt;
      const a = Math.max(0, 1 - this.sAge[i] / 8) * 0.55;
      const o = i * 16;
      for (let k = 0; k < 4; k++) {
        this.sCol[o + k * 4] = this.sBase[i * 3];
        this.sCol[o + k * 4 + 1] = this.sBase[i * 3 + 1];
        this.sCol[o + k * 4 + 2] = this.sBase[i * 3 + 2];
        this.sCol[o + k * 4 + 3] = a;
      }
      any = true;
    }
    if (any) this.skidMesh.geometry.attributes.color.needsUpdate = true;
    this._skidDirty = false;

    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      const t = 1 - r.life / r.max;
      const s = 1 + t * r.grow;
      r.mesh.scale.set(s, s, s);
      r.mesh.material.opacity = Math.max(0, 1 - t);
      if (r.life <= 0) {
        this._dispose(r.mesh);
        this.rings.splice(i, 1);
      }
    }
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      b.mesh.material.opacity = Math.max(0, b.life / b.max);
      if (b.life <= 0) {
        this._dispose(b.mesh);
        this.bolts.splice(i, 1);
      }
    }
    this.shake = Math.max(0, this.shake - dt * 2.2);

    // speed streaks: camera-space quads rushing past
    if (this.streakMesh) {
      const amt = this.streakAmt;
      const mat = this.streakMesh.material;
      mat.uniforms.uA.value += (amt * 0.5 - mat.uniforms.uA.value) * Math.min(1, dt * 6);
      this.streakMesh.visible = mat.uniforms.uA.value > 0.01;
      if (this.streakMesh.visible) {
        const pos = this.streakMesh.geometry.attributes.position.array;
        const sp = 40 + speedForStreaks * 1.6;
        for (let i = 0; i < STREAKS; i++) {
          const s = this.stk[i];
          s.z += sp * dt;
          if (s.z > -1.5) this._newStreak(s, false);
          const r = Math.hypot(s.x, s.y) || 1;
          const px = (-s.y / r) * s.w;
          const py = (s.x / r) * s.w;
          const o = i * 12;
          // tail (fade 0) at z - len, head (fade 1) at z
          pos[o] = s.x - px; pos[o + 1] = s.y - py; pos[o + 2] = s.z - s.len;
          pos[o + 3] = s.x + px; pos[o + 4] = s.y + py; pos[o + 5] = s.z - s.len;
          pos[o + 6] = s.x - px; pos[o + 7] = s.y - py; pos[o + 8] = s.z;
          pos[o + 9] = s.x + px; pos[o + 10] = s.y + py; pos[o + 11] = s.z;
        }
        this.streakMesh.geometry.attributes.position.needsUpdate = true;
      }
    }
  }

  /** Additive, non-accumulating shake (camera is rebuilt from the rig each frame). */
  applyCameraShake(camera) {
    if (this.shake <= 0 || this.shakeScale <= 0) return;
    const a = this.shake * 0.35 * this.shakeScale;
    camera.position.x += (Math.random() - 0.5) * a;
    camera.position.y += (Math.random() - 0.5) * a * 0.6;
  }

  /** Pixels per world metre at unit depth = H / (2·tan(fov/2)) — keeps sprites
   *  world-sized when the FOV changes (speed FOV, wide portrait FOV). */
  setPixelScale(heightPx, fovDeg = 68) {
    this._pxH = heightPx;
    this.pMat.uniforms.uScale.value = heightPx / (2 * Math.tan((fovDeg * Math.PI) / 360));
  }
  syncFov(fovDeg) {
    if (this._pxH) this.setPixelScale(this._pxH, fovDeg);
  }
}

const _col = new THREE.Color();
