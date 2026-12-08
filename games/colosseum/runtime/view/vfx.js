// Colosseum — combat VFX.
//
// ONE InstancedMesh for every particle in the game. Blood, sparks and dust all
// come out of the same pool and differ only by per-instance colour, size and
// physics parameters. That keeps the entire effects system at ONE draw call
// no matter how violent the bout gets, which is the only way it fits alongside
// an 18,000-strong crowd.
//
// Particles are simulated on the CPU because the counts are small (a few
// hundred live at once) and CPU simulation lets them collide with the sand and
// hand off to the persistent damage layer — a GPU-only system could not tell
// sand.js where a droplet landed.

import * as THREE from "three";

const MAX = 420;
const TRAIL_N = 9;        // blade samples per trail (~150 ms at 60 fps)
const clamp01 = (v) => Math.max(0, Math.min(1, v));

// --- ground telegraph fan ---------------------------------------------------
// One geometry for every fan: a strip of SEG angular cells whose vertices hold
// only (angle fraction, 0, inner/outer flag). The vertex shader turns that into
// the sector for THIS swing from uReach / uInner / uArc, so a fan of any weapon
// costs no geometry build and no buffer upload.
const TELE_SEG = 26;
// The unparryable blow's fan (kicks, the giant's sweeps): a cold violet that
// neither the hostile red nor the player's gold, nor the sand, is mistaken for.
const TELE_UNPARRYABLE = 0x9a6cff;
function makeTeleGeometry() {
  const pos = [];
  for (let i = 0; i < TELE_SEG; i++) {
    const f0 = i / TELE_SEG, f1 = (i + 1) / TELE_SEG;
    // (f, 0, t): t = 0 on the inner edge, 1 on the outer — same two triangles
    // per cell as the per-swing mesh this replaced.
    pos.push(f0, 0, 0, f1, 0, 0, f1, 0, 1);
    pos.push(f0, 0, 0, f1, 0, 1, f0, 0, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.name = "telegraph_fan";
  return g;
}
const TELE_VERT = /* glsl */ `
  uniform float uReach, uInner, uArc;
  varying vec2 vUv;
  void main() {
    float f = position.x, t = position.z;
    float a = -uArc + 2.0 * uArc * f;
    float r = mix(uInner, uReach, t);
    vUv = vec2(f, r / uReach);
    vec3 p = vec3(sin(a) * r, 0.0, cos(a) * r);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }`;
const TELE_FRAG = /* glsl */ `
  varying vec2 vUv; uniform float uProgress, uFlash, uOpacity, uFront; uniform vec3 uColor;
  void main(){
    // border: outer rim + angular edges, always on
    float border = smoothstep(0.955, 0.985, vUv.y)
                 + smoothstep(0.045, 0.015, vUv.x) + smoothstep(0.955, 0.985, vUv.x);
    // fill sweeps outward with the windup, dimmer than the border
    float fill = step(vUv.y, uProgress) * 0.28;
    // (new cast) the fill's leading edge is a bright band: "almost full" is
    // that band meeting the rim, readable at a glance
    float front = uFront * step(vUv.y, uProgress) * smoothstep(uProgress - 0.09, uProgress, vUv.y) * step(0.02, uProgress) * 0.75;
    float a = clamp(border * 0.85 + fill + front, 0.0, 1.0) + uFlash * 0.5;
    gl_FragColor = vec4(uColor * (1.0 + uFlash), a * uOpacity);
  }`;
function makeTeleMaterial() {
  return new THREE.ShaderMaterial({
    name: "telegraph",
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uReach: { value: 1 }, uInner: { value: 0.2 }, uArc: { value: 0.5 },
      uProgress: { value: 0 },              // 0..1 across the windup
      uFlash: { value: 0 },                 // active-frame pop
      uColor: { value: new THREE.Color(0xd8402a) },
      uOpacity: { value: 1 },
      uFront: { value: 0 },                 // 1: the fill's leading edge is drawn bright
    },
    vertexShader: TELE_VERT,
    fragmentShader: TELE_FRAG,
  });
}

export class VFX {
  constructor(scene, { sand = null, camera = null } = {}) {
    this.scene = scene;
    this.sand = sand;
    this.camera = camera;

    const geo = new THREE.PlaneGeometry(1, 1);

    // A WHITE per-vertex colour attribute is REQUIRED. `vertexColors: true`
    // defines USE_COLOR, and three's fragment chunk only applies vColor when
    // USE_COLOR is set — but USE_COLOR also makes the vertex stage multiply by
    // the `color` attribute. With no such attribute the shader reads zero and
    // every particle renders as a BLACK RECTANGLE. White here means the final
    // colour is exactly instanceColor.
    const n = geo.attributes.position.count;
    geo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));

    // A soft radial alpha ramp turns every quad from a hard SQUARE into a
    // droplet. Without it blood reads as red confetti and dust as pale slabs.
    // Generated in code so there is no texture to ship.
    const S = 64;
    const cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const cx = cv.getContext("2d");
    const grd = cx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    grd.addColorStop(0.0, "rgba(255,255,255,1)");
    grd.addColorStop(0.45, "rgba(255,255,255,0.92)");
    grd.addColorStop(1.0, "rgba(255,255,255,0)");
    cx.fillStyle = grd;
    cx.fillRect(0, 0, S, S);
    const sprite = new THREE.CanvasTexture(cv);
    sprite.colorSpace = THREE.SRGBColorSpace;

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false,
      map: sprite, alphaMap: sprite, alphaTest: 0.02,
      side: THREE.DoubleSide, name: "vfx",
    });
    // Billboarding is done on the CPU by copying the camera's rotation into
    // each instance matrix. An earlier version patched gl_Position inside
    // begin_vertex, which three's own project_vertex chunk then overwrote —
    // the particles ended up mispositioned AND black. At =<420 instances the
    // CPU cost is irrelevant and this cannot silently break.

    this.mesh = new THREE.InstancedMesh(geo, mat, MAX);
    this.mesh.name = "vfx";
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 3), 3);
    scene.add(this.mesh);

    // DUST HAS ITS OWN SOFT MESH. The pool above fades a particle by DARKENING
    // its colour (blood going dark reads right); a sand puff faded that way
    // turned into opaque white, grey and finally BLACK discs hanging over the
    // sunlit sand after every step (critic frames, 2026-12-01). Dust fades by
    // transparency instead: a very soft disc (no opaque core) whose per-instance
    // alpha rises, then thins out as it spreads. One more draw call, same pool.
    {
      const dg = new THREE.PlaneGeometry(1, 1);
      const da = new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
      da.setUsage(THREE.DynamicDrawUsage);
      dg.setAttribute("iCol", da);
      const dm = new THREE.ShaderMaterial({
        name: "vfx_dust", transparent: true, depthWrite: false, side: THREE.DoubleSide,
        vertexShader: /* glsl */ `
          attribute vec4 iCol; varying vec2 vUv; varying vec4 vCol;
          void main() { vUv = uv; vCol = iCol; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          varying vec2 vUv; varying vec4 vCol;
          void main() {
            float r = length(vUv - 0.5) * 2.0;
            float a = vCol.a * pow(clamp(1.0 - r, 0.0, 1.0), 1.6);
            if (a < 0.004) discard;
            gl_FragColor = vec4(vCol.rgb, a);
            #include <tonemapping_fragment>
            #include <colorspace_fragment>
          }`,
      });
      this.dustMesh = new THREE.InstancedMesh(dg, dm, MAX);
      this.dustMesh.name = "vfx_dust";
      this.dustMesh.frustumCulled = false;
      this.dustMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      this.dustMesh.count = 0;
      this.dustMesh.renderOrder = 2;
      this._dustCol = da;
      scene.add(this.dustMesh);
    }

    // Pooled particle state. Never allocated during play.
    this.p = Array.from({ length: MAX }, () => ({
      alive: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0,
      life: 0, maxLife: 1, size: 0.1, grav: -9.8, drag: 0.0,
      r: 1, g: 1, b: 1, kind: "blood", stain: 0,
    }));
    this.live = 0;

    this._m = new THREE.Matrix4();
    this._v = new THREE.Vector3();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
  }

  _take() {
    for (let i = 0; i < MAX; i++) if (!this.p[i].alive) return this.p[i];
    return null;                    // saturated — dropping is correct, not a bug
  }

  /**
   * Arterial spray. Droplets arc, then stain the sand where they land — which
   * is why this is CPU-side: it has to report the landing point.
   */
  blood(origin, strength = 1) {
    const n = Math.round(10 + strength * 16);
    for (let i = 0; i < n; i++) {
      const p = this._take();
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const up = 1.4 + Math.random() * 3.2 * strength;
      const out = 0.8 + Math.random() * 2.6 * strength;
      Object.assign(p, {
        alive: true, x: origin.x, y: origin.y, z: origin.z,
        vx: Math.cos(a) * out, vy: up, vz: Math.sin(a) * out,
        life: 0, maxLife: 0.55 + Math.random() * 0.5,
        size: 0.035 + Math.random() * 0.055 * strength,
        grav: -14, drag: 0.6,
        r: 0.42 + Math.random() * 0.16, g: 0.03, b: 0.025,
        kind: "blood", stain: 0.28 + Math.random() * 0.3,
      });
    }
  }

  /** The net lands — a burst of dust and rope-fibre at the catch point. */
  net(origin) {
    for (let i = 0; i < 16; i++) {
      const p = this._take();
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      Object.assign(p, {
        alive: true, x: origin.x, y: origin.y, z: origin.z,
        vx: Math.cos(a) * (0.6 + Math.random() * 1.4),
        vy: 0.8 + Math.random() * 1.6,
        vz: Math.sin(a) * (0.6 + Math.random() * 1.4),
        life: 0, maxLife: 0.4 + Math.random() * 0.3,
        size: 0.03 + Math.random() * 0.04,
        grav: -9, drag: 1.2,
        r: 0.42, g: 0.34, b: 0.21,
        kind: "fibre", stain: 0,
      });
    }
  }

  /** Steel on steel. Fast, short-lived, no stain. */
  sparks(origin, strength = 1) {
    const n = Math.round(8 + strength * 14);
    for (let i = 0; i < n; i++) {
      const p = this._take();
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const e = Math.random() * Math.PI * 0.5;
      const sp = 3.5 + Math.random() * 6 * strength;
      Object.assign(p, {
        alive: true, x: origin.x, y: origin.y, z: origin.z,
        vx: Math.cos(a) * Math.cos(e) * sp, vy: Math.sin(e) * sp, vz: Math.sin(a) * Math.cos(e) * sp,
        life: 0, maxLife: 0.18 + Math.random() * 0.22,
        size: 0.018 + Math.random() * 0.03,
        grav: -18, drag: 1.8,
        r: 1.0, g: 0.82 + Math.random() * 0.18, b: 0.42,
        kind: "spark", stain: 0,
      });
    }
  }

  /**
   * BLOOD AWAY FROM THE BLADE (PD-07 "Wounding hit"): droplets in a 35 deg
   * cone along (dx, dz) — the way the cut was travelling — from the hit
   * zone, plus one mist puff. 10 droplets for a light blow, 22 for a heavy.
   */
  bloodDir(origin, dx, dz, strength = 1) {
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const n = Math.round(10 + clamp01(strength - 0.6) * 18);
    for (let i = 0; i < n; i++) {
      const p = this._take();
      if (!p) return;
      const a = (Math.random() - 0.5) * 0.61 * 2, ca = Math.cos(a), sa = Math.sin(a);
      const ex = dx * ca - dz * sa, ez = dx * sa + dz * ca;
      const sp = 2.5 + Math.random() * 3.5 * Math.min(1.4, strength);
      Object.assign(p, {
        alive: true, x: origin.x, y: origin.y, z: origin.z,
        vx: ex * sp, vy: 0.6 + Math.random() * 1.8, vz: ez * sp,
        life: 0, maxLife: 0.5 + Math.random() * 0.4,
        size: 0.02 + Math.random() * 0.03, grav: -14, drag: 0.5,
        r: 0.36 + Math.random() * 0.12, g: 0.02, b: 0.02,
        kind: "blood", stain: 0.25 + Math.random() * 0.3,
      });
    }
    // (no mist puff: this pool fades a particle by darkening it, so a soft red
    // cloud became a dark disc hanging at the wound — seen in the rig frames)
  }

  /** Steel sparks leaving in a cone around (dx, dz) (PD-07 "Block clang"). */
  sparksDir(origin, dx, dz, count = 14, speed = 1) {
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    for (let i = 0; i < count; i++) {
      const p = this._take();
      if (!p) return;
      const a = (Math.random() - 0.5) * 1.22, ca = Math.cos(a), sa = Math.sin(a);
      const ex = dx * ca - dz * sa, ez = dx * sa + dz * ca;
      const sp = (5 + Math.random() * 6) * speed;
      const up = (Math.random() - 0.25) * 0.9;
      Object.assign(p, {
        alive: true, x: origin.x, y: origin.y, z: origin.z,
        vx: ex * sp, vy: up * sp, vz: ez * sp,
        life: 0, maxLife: 0.18 + Math.random() * 0.17,
        size: 0.014 + Math.random() * 0.02, grav: -18, drag: 2.2,
        r: 1.0, g: 0.75 + Math.random() * 0.2, b: 0.35,
        kind: "spark", stain: 0,
      });
    }
  }

  /**
   * One-shot additive flash card at a contact point (PD-07 pool C): a white
   * hot core for 2-4 frames that opens into a ring and fades. `size` m.
   * Six cards, built here and compiled at boot (warmupMeshes).
   */
  flash(origin, size = 0.3, life = 0.12, tint = 0xfff2d0) {
    this._ensureFlash();
    let c = this._flash.find((x) => x.t >= x.life);
    if (!c) c = this._flash.reduce((a, b) => (a.t > b.t ? a : b));
    c.t = 0; c.life = life; c.size = size;
    c.sp.position.set(origin.x, origin.y, origin.z);
    c.sp.material.color.setHex(tint);
    c.sp.visible = true;
  }
  _ensureFlash() {
    if (this._flash) return;
    const S = 64, cv = document.createElement("canvas");
    cv.width = cv.height = S;
    const cx = cv.getContext("2d");
    const g = cx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
    g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.18, "rgba(255,250,235,0.95)");
    g.addColorStop(0.45, "rgba(255,220,150,0.35)"); g.addColorStop(1, "rgba(255,200,120,0)");
    cx.fillStyle = g; cx.fillRect(0, 0, S, S);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    this._flashMat = new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, name: "vfx_flash" });
    this._flash = [];
    for (let i = 0; i < 6; i++) {
      const sp = new THREE.Sprite(this._flashMat.clone());
      sp.name = "vfx_flash"; sp.frustumCulled = false; sp.visible = false; sp.renderOrder = 6;
      this.scene.add(sp);
      this._flash.push({ sp, t: 9, life: 0.1, size: 0.3 });
    }
  }
  _updateFlash(dt) {
    if (!this._flash) return;
    for (const c of this._flash) {
      if (c.t >= c.life) { if (c.sp.visible) c.sp.visible = false; continue; }
      c.t += dt;
      const k = Math.min(1, c.t / c.life);
      const s = c.size * (0.6 + 1.4 * k);
      c.sp.scale.set(s, s, s);
      c.sp.material.opacity = (1 - k) * (1 - k) * 1.6;
    }
  }

  /**
   * BLADE TRAILS (PD-07 "Weapon trail"): a pale ribbon between the last
   * samples of a blade's tip and base, shown from late wind-up through the
   * strike. One pre-built strip per armed fighter (pool of 8), one shared
   * additive material. `trail(id, base, tip, w)` each frame while it should
   * show (w = 0..1 strength), nothing when it should not: it fades by itself.
   */
  trail(id, base, tip, w = 1, heavy = false) {
    this._ensureTrails();
    let tr = this._trailBy.get(id);
    if (!tr) {
      tr = this._trails.find((x) => !x.owner || (x.idle > 0.6));
      if (!tr) return;
      if (tr.owner) this._trailBy.delete(tr.owner);
      tr.owner = id; tr.n = 0; this._trailBy.set(id, tr);
    }
    tr.idle = 0; tr.w = w; tr.heavy = heavy;
    // shift the ring of samples
    const N = TRAIL_N;
    for (let i = N - 1; i > 0; i--) { tr.b[i].copy(tr.b[i - 1]); tr.t[i].copy(tr.t[i - 1]); }
    tr.b[0].copy(base); tr.t[0].copy(tip);
    tr.n = Math.min(N, tr.n + 1);
  }
  _ensureTrails() {
    if (this._trails) return;
    this._trailMat = new THREE.MeshBasicMaterial({ color: 0xfff2d8, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending, vertexColors: true, name: "vfx_trail" });
    this._trails = []; this._trailBy = new Map();
    for (let k = 0; k < 8; k++) {
      const g = new THREE.BufferGeometry();
      const pos = new Float32Array(TRAIL_N * 2 * 3), col = new Float32Array(TRAIL_N * 2 * 3), idx = [];
      for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      g.setIndex(idx);
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
      const m = new THREE.Mesh(g, this._trailMat);
      m.frustumCulled = false; m.visible = false; m.renderOrder = 5; m.name = "vfx_trail";
      this.scene.add(m);
      const mk = () => Array.from({ length: TRAIL_N }, () => new THREE.Vector3());
      this._trails.push({ m, g, b: mk(), t: mk(), n: 0, owner: null, idle: 9, w: 0, fade: 0, heavy: false });
    }
  }
  _updateTrails(dt) {
    if (!this._trails) return;
    for (const tr of this._trails) {
      const fed = tr.idle === 0;           // trail() ran this frame
      tr.idle += dt;
      tr.fade = fed ? Math.min(1, tr.fade + dt * 14) : Math.max(0, tr.fade - dt * 7);
      if (tr.fade <= 0.01 || tr.n < 2) { if (tr.m.visible) tr.m.visible = false; if (tr.idle > 0.3) tr.n = 0; continue; }
      const P = tr.g.attributes.position.array, C = tr.g.attributes.color.array;
      const n = tr.n, op = (tr.heavy ? 0.5 : 0.35) * tr.fade * tr.w;
      for (let i = 0; i < TRAIL_N; i++) {
        const j = Math.min(i, n - 1);
        const b = tr.b[j], t = tr.t[j];
        // the ribbon hugs the outer two-thirds of the blade
        const bx = b.x + (t.x - b.x) * 0.3, by = b.y + (t.y - b.y) * 0.3, bz = b.z + (t.z - b.z) * 0.3;
        P.set([bx, by, bz, t.x, t.y, t.z], i * 6);
        const a = op * Math.pow(1 - i / (TRAIL_N - 1), 1.6);
        C.set([a * 0.5, a * 0.48, a * 0.44, a, a * 0.96, a * 0.86], i * 6);
      }
      tr.g.attributes.position.needsUpdate = true; tr.g.attributes.color.needsUpdate = true;
      if (!tr.m.visible) tr.m.visible = true;
    }
  }

  /** Kicked sand — a dodge, a landing, a lift breaking the surface. */
  dust(origin, strength = 1) {
    // a low cloud of sand round the feet: a few soft puffs that roll out and
    // thin away (see the dust mesh in the constructor), never confetti
    const n = Math.round(5 + strength * 6);
    const y0 = Math.min(origin.y, 0.25);
    for (let i = 0; i < n; i++) {
      const p = this._take();
      if (!p) return;
      const a = Math.random() * Math.PI * 2;
      const out = 0.35 + Math.random() * 1.1 * strength;
      const k = 0.9 + Math.random() * 0.2;
      Object.assign(p, {
        alive: true, x: origin.x + Math.cos(a) * 0.12, y: y0 + 0.06 + Math.random() * 0.08, z: origin.z + Math.sin(a) * 0.12,
        vx: Math.cos(a) * out, vy: 0.25 + Math.random() * 0.55, vz: Math.sin(a) * out,
        life: 0, maxLife: 0.8 + Math.random() * 0.7,
        size: 0.22 + Math.random() * 0.22 * Math.min(1.5, strength),
        grav: -0.6, drag: 2.6,
        r: 0.60 * k, g: 0.49 * k, b: 0.33 * k, alpha: 0.16 + 0.10 * Math.min(1.5, strength),
        kind: "dust", stain: 0,
      });
    }
  }

  update(dt) {
    this._updateTelegraphs(dt);
    this._updateArcs(dt);
    this._updateFlash(dt);
    this._updateTrails(dt);
    let n = 0, nd = 0;
    const col = this.mesh.instanceColor.array;
    const dcol = this._dustCol.array;
    // Face the camera. One quaternion read, reused for every particle.
    if (this.camera) this.camera.getWorldQuaternion(this._q);
    for (let i = 0; i < MAX; i++) {
      const p = this.p[i];
      if (!p.alive) continue;

      p.life += dt;
      if (p.life >= p.maxLife) { p.alive = false; continue; }

      const d = Math.exp(-p.drag * dt);
      p.vx *= d; p.vz *= d;
      p.vy = (p.vy + p.grav * dt) * d;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;

      // Ground contact. Blood stains and dies; dust settles (it hangs just
      // over the sand and thins out there); sparks wink out.
      if (p.kind === "dust" && p.y <= 0.05) { p.y = 0.05; p.vy = 0; }
      else if (p.y <= 0.02) {
        if (p.kind === "blood" && this.sand && p.stain > 0) {
          this.sand.splat(p.x, p.z, 0.06 + p.stain * 0.22, "blood", 0.35 + p.stain * 0.5);
        }
        p.alive = false;
        continue;
      }

      const t = p.life / p.maxLife;
      this._v.set(p.x, p.y, p.z);
      if (p.kind === "dust") {
        // a soft cloud: it swells as it spreads and thins out (alpha), never darkens
        const scale = p.size * (1 + t * 1.6);
        this._s.set(scale, scale, scale);
        this._m.compose(this._v, this._q, this._s);
        this.dustMesh.setMatrixAt(nd, this._m);
        const a = (p.alpha || 0.3) * Math.min(1, t / 0.08) * (1 - t) * (1 - t);
        dcol[nd * 4] = p.r; dcol[nd * 4 + 1] = p.g; dcol[nd * 4 + 2] = p.b; dcol[nd * 4 + 3] = a;
        nd++;
        continue;
      }
      // everything else shrinks as it dies
      const scale = p.size * (1 - t * 0.55);
      const fade = p.kind === "spark" ? (1 - t) * (1 - t) : 1 - t;

      this._s.set(scale, scale, scale);
      this._m.compose(this._v, this._q, this._s);
      this.mesh.setMatrixAt(n, this._m);
      col[n * 3] = p.r * fade;
      col[n * 3 + 1] = p.g * fade;
      col[n * 3 + 2] = p.b * fade;
      n++;
    }
    this.live = n + nd;
    this.mesh.count = n;
    if (n > 0) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor.needsUpdate = true;
    }
    this.dustMesh.count = nd;
    if (nd > 0) {
      this.dustMesh.instanceMatrix.needsUpdate = true;
      this._dustCol.needsUpdate = true;
    }
  }

  /**
   * The cleave arc — a blade's path drawn as a ribbon through the swing.
   *
   * A cleaving weapon takes up to three men across a 132-degree sweep, and
   * without a visual the player has no way to learn that: the second and third
   * bodies simply fall over with nothing connecting them to the swing. The arc
   * IS the tell, and it is the difference between a mechanic the player
   * exploits deliberately and one they never notice.
   *
   * Built as a flat ring-segment on the ground plane at chest height, faded
   * out over its life, drawn additively so it reads as motion rather than as
   * an object. One mesh per swing, pooled, so a flurry costs one draw call.
   */
  /**
   * GROUND ATTACK TELEGRAPH — the modern action-game contract: before any
   * blow lands, its landing zone is drawn on the sand. The sector is built
   * from the sim's OWN reach and half-angle, so the telegraph IS the hitbox —
   * what the player learns from it is the truth. A border appears at commit;
   * the interior fills radially across the windup and flashes at the active
   * frames. Enemy telegraphs are blood-red, the player's own are gold.
   *
   * Keyed by fighter id; the caller (bout.js) re-anchors it every frame so a
   * lunging attacker carries his zone with him, and kills it on interrupt.
   */
  telegraph(id, { x, z, facing, reach, arc, windupT = 0.45, activeT = 0.12, mine = false, unparryable = false, opacity = 1, front = false }) {
    this._tele = this._tele || new Map();
    // HARD removal, not a soft fade — see dropTelegraph. The map entry is
    // about to be replaced, so anything still holding this id is unreachable
    // the moment we return.
    this.dropTelegraph(id);
    const m = this._takeTeleMesh();
    // The fan's shape lives in uniforms (see TELE_VERT): every telegraph
    // shares one geometry and one compiled program, and each pooled mesh has
    // its OWN material so two fighters' concurrent fans never share state.
    const u = m.material.uniforms;
    u.uReach.value = reach;
    u.uInner.value = Math.min(0.35, reach * 0.2);
    u.uArc.value = arc;
    u.uProgress.value = 0;
    u.uFlash.value = 0;
    u.uOpacity.value = opacity;
    u.uFront.value = front ? 1 : 0;
    // A blow that CANNOT be parried (every kick, the giant's sweeps: the sim's
    // `unparryable`) has a colour of its own — the guard-tap read the red fan
    // teaches does not apply to it: attack him or step.
    u.uColor.value.setHex(unparryable ? TELE_UNPARRYABLE : mine ? 0xd8a63a : 0xd8402a);
    m.position.set(x, 0.03, z);
    m.rotation.y = facing;
    this.scene.add(m);
    this._tele.set(id, { m, t: 0, windupT: Math.max(0.05, windupT), activeT, state: "windup", op: opacity, simP: null, unparryable: !!unparryable });
  }

  /**
   * The fan's fill FROM THE SIM (0..1 of the wind-up), set each frame by the
   * bout view from the fighter's own clock. A delayed blow (swing_hold) stops
   * the fill where the blade stops, and the fill is full on the impact tick
   * whatever the per-blow tempo; hit-stop freezes it with the sim. Without a
   * sync the fan runs on the view's clock as before.
   */
  teleSync(id, p) {
    const t = this._tele && this._tele.get(id);
    if (t && t.state === "windup") t.simP = clamp01(p);
  }

  /** The live fan of `id`, for the rig: { state, progress, unparryable } or null. */
  teleState(id) {
    const t = this._tele && this._tele.get(id);
    return t ? { state: t.state, progress: +t.m.material.uniforms.uProgress.value.toFixed(4), unparryable: t.unparryable, color: t.m.material.uniforms.uColor.value.getHex() } : null;
  }

  /**
   * A telegraph mesh from the pool.
   *
   * THE HITCH THIS FIXES (audit 2026-11-29): every swing used to build a new
   * ShaderMaterial and dispose it afterwards. When the last material using a
   * program is disposed, three destroys the program, so the next swing
   * compiled and linked it again — 14 links in 18 swings, and a 140-200 ms
   * frame after 5 of 13 swings on an Intel chip. Pooled meshes keep their
   * materials for the life of the game, so the program is linked once (all
   * clones share it: same source, same cache key) and never released.
   */
  _takeTeleMesh() {
    if (!this._telePool) this._telePool = [];
    const m = this._telePool.pop();
    if (m) return m;
    if (!this._teleGeo) this._teleGeo = makeTeleGeometry();
    if (!this._teleMat) this._teleMat = makeTeleMaterial();
    const mesh = new THREE.Mesh(this._teleGeo, this._teleMat.clone());
    mesh.name = "telegraph";
    mesh.frustumCulled = false;
    mesh.renderOrder = 4;
    return mesh;
  }

  /**
   * Meshes for the boot-time shader pre-warm to compile (boot.js adds them to
   * the scene for the compile and removes them again). Without this the
   * telegraph program is built on the first swing of the first bout.
   */
  warmupMeshes() {
    const m = this._takeTeleMesh();
    this._telePool.push(m);
    // The cleave arc's material too (first cleave otherwise compiles it). A
    // compile needs a position attribute to exist, so give it one triangle.
    if (!this._arcPool) { this._arcPool = []; this._arcLive = []; }
    const arc = this._arcPool.pop() || this._makeArcMesh();
    if (!arc.geometry.attributes.position) arc.geometry.setAttribute("position", new THREE.Float32BufferAttribute([0, 0, 0, 0, 0, 0, 0, 0, 0], 3));
    this._arcPool.push(arc);
    // the flash cards and the blade trails (already in the scene, hidden):
    // a visible stand-in of each material for the compile
    this._ensureFlash(); this._ensureTrails();
    const fw = new THREE.Sprite(this._flash[0].sp.material); fw.scale.set(0.001, 0.001, 0.001);
    const tw = new THREE.Mesh(this._trails[0].g, this._trailMat); tw.frustumCulled = false;
    return [m, arc, fw, tw];
  }

  /** Take a telegraph off the sand and back into the pool. Never disposed. */
  _releaseTele(t) {
    this.scene.remove(t.m);
    this._telePool.push(t.m);
  }

  /** Re-anchor a live telegraph to its (moving) attacker. */
  moveTelegraph(id, x, z, facing) {
    const t = this._tele && this._tele.get(id);
    if (t) { t.m.position.set(x, 0.03, z); t.m.rotation.y = facing; }
  }

  /** The swing resolved — flash, then fade. */
  resolveTelegraph(id) {
    const t = this._tele && this._tele.get(id);
    if (t && t.state === "windup") { t.state = "flash"; t.t = 0; }
  }

  /** The swing died early (interrupt, cancel, clash) — fade fast, no flash. */
  killTelegraph(id) {
    const t = this._tele && this._tele.get(id);
    // (bout.js calls this EVERY frame a man is idle or staggered: a fade that
    // is already running must not be restarted, or it never ends — a dead fan
    // stayed on the sand at ~80 % until his next blow)
    if (t && t.state !== "fade") { t.state = "fade"; t.t = 0; }
  }

  /**
   * Remove a telegraph from the world THIS INSTANT, mesh and all.
   *
   * THE LEAK THIS FIXES: telegraph() opened by calling killTelegraph(), which
   * only marks the existing entry as fading, and then OVERWROTE the map entry
   * with the new swing. The old mesh was no longer reachable from `_tele`, so
   * _updateTelegraphs never advanced its fade and never removed it — it stayed
   * on the sand at full opacity, forever, one per swing. A minute of fighting
   * left a carpet of dead fans (player screenshot). Nothing caught it because
   * `_tele.size` stays small: the leaked meshes are precisely the ones missing
   * from the map. Count scene children, not map entries.
   */
  dropTelegraph(id) {
    const t = this._tele && this._tele.get(id);
    if (!t) return;
    this._releaseTele(t);
    this._tele.delete(id);
  }

  _updateTelegraphs(dt) {
    if (!this._tele) return;
    for (const [id, t] of this._tele) {
      t.t += dt;
      const u = t.m.material.uniforms;
      if (t.state === "windup") {
        if (t.simP != null) {
          // the sim's clock (teleSync): the flash comes from resolveTelegraph
          // when the sim's ACTIVE phase begins, never from the view's timer
          u.uProgress.value = t.simP;
        } else {
          u.uProgress.value = Math.min(1, t.t / t.windupT);
          if (t.t >= t.windupT) { t.state = "flash"; t.t = 0; }
        }
      } else if (t.state === "flash") {
        u.uProgress.value = 1;
        u.uFlash.value = Math.max(0, 1 - t.t / Math.max(0.05, t.activeT));
        if (t.t >= t.activeT + 0.1) { t.state = "fade"; t.t = 0; }
      } else {
        u.uFlash.value = 0;
        // 0.15 -> 0.08 (2026-07-28): with both fighters telegraphing and
        // clash-interrupted swings re-triggering, the slower fade stacked
        // three or four dying fans on the sand at once (player screenshot).
        u.uOpacity.value = Math.max(0, 1 - t.t / 0.08) * (t.op ?? 1);
        if (t.t >= 0.08) {
          this._releaseTele(t);
          this._tele.delete(id);
        }
      }
    }
  }

  cleaveArc(origin, facing, radius, halfAngle, life = 0.22) {
    if (!this._arcPool) {
      this._arcPool = [];
      this._arcLive = [];
    }
    const m = this._arcPool.pop() || this._makeArcMesh();
    // Rebuild the wedge for this weapon's actual arc and reach, so a gladius
    // flicks and a spatha sweeps — the shape carries the information.
    const SEG = 18;
    const pos = [];
    const inner = radius * 0.30;
    for (let i = 0; i < SEG; i++) {
      const a0 = facing - halfAngle + (2 * halfAngle * i) / SEG;
      const a1 = facing - halfAngle + (2 * halfAngle * (i + 1)) / SEG;
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1);
      pos.push(s0 * inner, 0, c0 * inner, s1 * inner, 0, c1 * inner, s1 * radius, 0, c1 * radius);
      pos.push(s0 * inner, 0, c0 * inner, s1 * radius, 0, c1 * radius, s0 * radius, 0, c0 * radius);
    }
    m.geometry.dispose();
    m.geometry = new THREE.BufferGeometry();
    m.geometry.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    m.position.set(origin.x, origin.y, origin.z);
    m.material.opacity = 0.5;
    this.scene.add(m);
    this._arcLive.push({ mesh: m, t: 0, life });
    return m;
  }

  _makeArcMesh() {
    const mat = new THREE.MeshBasicMaterial({
      color: 0xfff0d0, transparent: true, opacity: 0.5,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    });
    const m = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    m.frustumCulled = false;
    return m;
  }

  /** Advance and retire cleave arcs. Called from update(). */
  _updateArcs(dt) {
    if (!this._arcLive || !this._arcLive.length) return;
    for (let i = this._arcLive.length - 1; i >= 0; i--) {
      const a = this._arcLive[i];
      a.t += dt;
      const k = a.t / a.life;
      if (k >= 1) {
        this.scene.remove(a.mesh);
        this._arcPool.push(a.mesh);
        this._arcLive.splice(i, 1);
        continue;
      }
      // Fade and expand slightly — the blade's wake spreading as it passes.
      a.mesh.material.opacity = 0.5 * (1 - k) * (1 - k);
      const s = 1 + k * 0.12;
      a.mesh.scale.set(s, 1, s);
    }
  }

  stats() {
    return {
      live: this.live, capacity: MAX,
      arcs: this._arcLive ? this._arcLive.length : 0,
      drawCalls: (this.live > 0 ? 1 : 0) + (this._arcLive ? this._arcLive.length : 0),
    };
  }

  dispose() {
    this.dustMesh.geometry.dispose();
    this.dustMesh.material.dispose();
    this.scene.remove(this.dustMesh);
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
    if (this._tele) for (const t of this._tele.values()) this._releaseTele(t);
    if (this._telePool) for (const m of this._telePool) m.material.dispose();
    if (this._teleMat) this._teleMat.dispose();
    if (this._teleGeo) this._teleGeo.dispose();
  }
}
