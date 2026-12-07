// Three.js renderer: HDR bloom, warping grid, instanced glowing solids, GPU particles, shockwaves, post FX.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ARENA, SHAPES, ENEMY_COLORS, PALETTES } from "./data.js";
import { Grid } from "./grid.js";
import { snakeSegPos } from "./enemies.js";
import { plateAngles } from "./bosses.js";
import * as S from "./shaders.js";

const TAU = Math.PI * 2;
const QUALITY = {
  high:   { maxPx: 2.6e6, dpr: 2, bloom: 0.5, particles: 7000, grid: 40, nebula: true },
  medium: { maxPx: 1.5e6, dpr: 1.5, bloom: 0.34, particles: 4200, grid: 52, nebula: true },
  low:    { maxPx: 0.8e6, dpr: 1, bloom: 0.22, particles: 2200, grid: 68, nebula: false },
};
const CAP = { drifter: 360, swarm: 260, geom: 420, shard: 140, snakeseg: 200, pod: 80, mine: 80, default: 140 };
const HEADING = new Set(["snake", "kamikaze", "swarm", "prism", "guardian", "seeker"]);
const GEOM_COLOR = "#6dffa6";
const additive = { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true, depthWrite: false };
const rnd = Math.random;

export class View {
  constructor(container, settings = {}) {
    this.container = container; this.settings = settings;
    this.W = ARENA.W; this.H = ARENA.H;
    this.time = 0; this.shakeAmt = 0; this.punch = 0; this.flash = new THREE.Vector4(1, 1, 1, 0); this.aberKick = 0;
    this.cam = { x: this.W / 2, y: this.H / 2, vis: 640, cinematic: false };
    this.qName = settings.quality && settings.quality !== "auto" ? settings.quality : "medium";
    this.q = QUALITY[this.qName];
    this.colors = new Map();
    this.cbMode = settings.colorblind || "off";
    this.palette = PALETTES[0];
    this.theme = { a: new THREE.Color("#0a2a6a"), b: new THREE.Color("#4a1a8a"), wall: new THREE.Color("#19c8ff"), boss: 0, dim: 1 };
    this.hits = []; this.stats = { draw: 0, tris: 0, inst: 0, particles: 0, frameMs: 0, avgMs: 16 };
    this.autoCool = 0; this.slowFrames = 0; this.fastFrames = 0;
    this.chains = []; this.beamsDbg = 0;

    const r = this.renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance", alpha: false, stencil: false });
    r.setClearColor(0x03040a, 1);
    r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.domElement.style.cssText = "display:block;width:100%;height:100%;touch-action:none;outline:none";
    r.domElement.setAttribute("aria-label", "Vector Storm game view"); r.domElement.tabIndex = -1;
    container.appendChild(r.domElement);
    this.canvas = r.domElement;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 40, 6000);
    this.buildWorld();
    this.buildPost();
    this.resize();
  }

  col(hex) { let c = this.colors.get(hex); if (!c) { c = new THREE.Color(hex); this.colors.set(hex, c); } return c; }
  enemyColor(key) { const m = ENEMY_COLORS[this.cbMode] || ENEMY_COLORS.off; return this.col(m[key] || m.white); }

  // ------------------------------------------------------------------ construction
  buildWorld() {
    const scene = this.scene, W = this.W, H = this.H;
    this.uTime = { value: 0 };
    // nebula backdrop (far plane)
    const nebGeo = new THREE.PlaneGeometry(9000, 6200); nebGeo.rotateX(-Math.PI / 2);
    this.nebMat = new THREE.ShaderMaterial({ vertexShader: S.NEB_VERT, fragmentShader: S.NEB_FRAG, uniforms: { uTime: this.uTime, uA: { value: this.theme.a }, uB: { value: this.theme.b }, uDim: { value: 1 }, uBoss: { value: 0 } }, depthWrite: false });
    this.neb = new THREE.Mesh(nebGeo, this.nebMat); this.neb.position.set(W / 2, -380, H / 2); this.neb.renderOrder = -10; scene.add(this.neb);
    this.farGridMat = { color: new THREE.Color(), opacity: 1 };
    // stars
    {
      const n = 900, p = new Float32Array(n * 3), c = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { p[i * 3] = -1800 + rnd() * (W + 3600); p[i * 3 + 1] = -120 - rnd() * 520; p[i * 3 + 2] = -1400 + rnd() * (H + 2800); const b = 0.25 + rnd() * 0.9, t = rnd(); c[i * 3] = b * (0.7 + 0.3 * t); c[i * 3 + 1] = b * (0.8 + 0.2 * t); c[i * 3 + 2] = b; }
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(p, 3)); g.setAttribute("color", new THREE.BufferAttribute(c, 3));
      this.stars = new THREE.Points(g, new THREE.PointsMaterial({ size: 5, sizeAttenuation: true, vertexColors: true, ...additive })); this.stars.renderOrder = -8; scene.add(this.stars);
    }
    this.buildGrid(this.q.grid);
    // boundary: glowing lines + wall curtain
    {
      const m = 0, y = 2;
      const lp = [m, y, m, W - m, y, m, W - m, y, H - m, m, y, H - m, m, y, m];
      const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(lp, 3));
      this.edgeMat = new THREE.LineBasicMaterial({ color: new THREE.Color("#19c8ff").multiplyScalar(2.6), ...additive });
      this.edge = new THREE.Line(g, this.edgeMat); this.edge.renderOrder = 3; scene.add(this.edge);
      const wallH = 70, verts = [], uvs = [], idx = [];
      const quad = (ax, az, bx, bz) => { const b = verts.length / 3; verts.push(ax, 0, az, bx, 0, bz, bx, wallH, bz, ax, wallH, az); uvs.push(0, 0, 1, 0, 1, 1, 0, 1); idx.push(b, b + 1, b + 2, b, b + 2, b + 3); };
      quad(0, 0, W, 0); quad(W, 0, W, H); quad(W, H, 0, H); quad(0, H, 0, 0);
      const wg = new THREE.BufferGeometry(); wg.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3)); wg.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2)); wg.setIndex(idx);
      this.wallUniforms = { uColor: { value: this.theme.wall.clone() }, uTime: this.uTime, uHit: { value: Array.from({ length: 6 }, () => new THREE.Vector4(0, 0, -99, 0)) }, uPulse: { value: 0 } };
      this.wall = new THREE.Mesh(wg, new THREE.ShaderMaterial({ vertexShader: S.WALL_VERT, fragmentShader: S.WALL_FRAG, uniforms: this.wallUniforms, side: THREE.DoubleSide, ...additive })); this.wall.renderOrder = 2; scene.add(this.wall);
    }
    // instanced solids per shape
    this.bodyMat = new THREE.ShaderMaterial({ vertexShader: S.BODY_VERT, fragmentShader: S.BODY_FRAG, uniforms: { uTime: this.uTime, uDim: { value: 1 } } });
    this.batches = {};
    // streak quads (bullets, beams)
    const qg = new THREE.PlaneGeometry(1, 1); qg.rotateX(-Math.PI / 2); qg.translate(0.5, 0, 0);   // x in [0,1] so (x=0 is the tail/start)
    this.streakMat = new THREE.ShaderMaterial({ vertexShader: S.STREAK_VERT, fragmentShader: S.STREAK_FRAG, uniforms: { uTime: this.uTime, uBeam: { value: 0 } }, ...additive });
    this.beamMat = this.streakMat.clone(); this.beamMat.uniforms = { uTime: this.uTime, uBeam: { value: 1 } };
    this.pbatch = this.makeInst(qg.clone(), this.streakMat, 520, 4, 4); this.ebatch = this.makeInst(qg.clone(), this.streakMat, 780, 4, 4); this.beamBatch = this.makeInst(qg.clone(), this.beamMat, 40, 4, 5);
    // rings
    const rg = new THREE.PlaneGeometry(1, 1); rg.rotateX(-Math.PI / 2);
    this.ringBatch = this.makeInst(rg, new THREE.ShaderMaterial({ vertexShader: S.RING_VERT, fragmentShader: S.RING_FRAG, uniforms: { uTime: this.uTime }, ...additive }), 96, 4, 6);
    this.ringBatch.geo.setAttribute("aR", new THREE.InstancedBufferAttribute(new Float32Array(96 * 4), 4)); this.ringN = 0; this.ringData = this.ringBatch.geo.getAttribute("aR");
    this.ringList = [];
    this.buildParticles();
    // chain lightning lines
    {
      const cap = 1400, g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(cap * 3), 3)); g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(cap * 3), 3)); g.setDrawRange(0, 0);
      this.chainMesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, ...additive })); this.chainMesh.frustumCulled = false; this.chainMesh.renderOrder = 6; this.scene.add(this.chainMesh);
    }
  }

  buildGrid(spacing) {
    if (this.gridMesh) { this.scene.remove(this.gridMesh); this.gridMesh.geometry.dispose(); }
    const g = this.grid = new Grid(this.W, this.H, spacing);
    const n = g.n, nx = g.nx, nz = g.nz, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), idx = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; pos[k * 3] = i * spacing; pos[k * 3 + 1] = 0; pos[k * 3 + 2] = j * spacing; if (i < nx - 1) idx.push(k, k + 1); if (j < nz - 1) idx.push(k, k + nx); }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage)); geo.setAttribute("color", new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage)); geo.setIndex(idx);
    this.gridMesh = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, ...additive })); this.gridMesh.frustumCulled = false; this.gridMesh.renderOrder = 1; this.scene.add(this.gridMesh);
    this.gridPos = pos; this.gridCol = col; this.gridGeo = geo;
  }

  makeInst(geo, mat, cap, colSize = 4, order = 4) {
    const mesh = new THREE.InstancedMesh(geo, mat, cap);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage); mesh.frustumCulled = false; mesh.count = 0; mesh.renderOrder = order;
    const ca = new THREE.InstancedBufferAttribute(new Float32Array(cap * colSize), colSize).setUsage(THREE.DynamicDrawUsage); geo.setAttribute("aCol", ca);
    this.scene.add(mesh);
    return { mesh, geo, cap, n: 0, m: mesh.instanceMatrix.array, c: ca.array, ca };
  }

  shapeGeo(key) {
    const def = SHAPES[key]; if (!def) throw new Error("no shape " + key);
    const pts = def.pts, hole = def.hole || 0.7;
    const mk = (p) => { const sh = new THREE.Shape(); sh.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) sh.lineTo(p[i][0], p[i][1]); sh.closePath(); return sh; };
    const parts = [];
    const ext = (shape, depth, bevel) => { const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 1 }); g.deleteAttribute("uv"); return g; };
    const part = (g, v) => { g.setAttribute("aPart", new THREE.BufferAttribute(new Float32Array(g.attributes.position.count).fill(v), 1)); parts.push(g); };
    if (def.solid) { part(ext(mk(pts), 0.34, 0.04), 1); }
    else {
      const outer = mk(pts); const inner = pts.map((p) => [p[0] * hole, p[1] * hole]);
      if (!def.ringOnly) { const fillG = ext(mk(inner), 0.16, 0); part(fillG, 0); }
      const h = new THREE.Path(); h.moveTo(inner[0][0], inner[0][1]); for (let i = 1; i < inner.length; i++) h.lineTo(inner[i][0], inner[i][1]); h.closePath(); outer.holes.push(h);
      part(ext(outer, 0.34, 0.04), 1);
    }
    const g = mergeGeometries(parts, false); g.rotateX(Math.PI / 2); g.translate(0, 0.45, 0);
    return g;
  }

  batch(key) {
    let b = this.batches[key]; if (b) return b;
    const g = this.shapeGeo(key), cap = CAP[key] || CAP.default;
    b = this.batches[key] = this.makeInst(g, this.bodyMat, cap, 4, 4);
    b.geo.setAttribute("aPart", g.getAttribute("aPart"));
    return b;
  }

  buildParticles() {
    const cap = this.q.particles;
    this.pcap = cap; this.pi = 0; this.pdirty = false;
    if (this.pMesh) { this.scene.remove(this.pMesh); this.pMesh.geometry.dispose(); }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0, 0.5, 0.5, 0, 0.5], 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    const A = (n, s) => new THREE.InstancedBufferAttribute(new Float32Array(cap * s), s).setUsage(THREE.DynamicDrawUsage);
    this.pA = { p0: A("p0", 3), v: A("v", 3), t: A("t", 2), c: A("c", 4), s: A("s", 2) };
    this.pA.t.array.fill(-1e6); // all dead
    g.setAttribute("aP0", this.pA.p0); g.setAttribute("aV", this.pA.v); g.setAttribute("aT", this.pA.t); g.setAttribute("aC", this.pA.c); g.setAttribute("aS", this.pA.s);
    g.instanceCount = cap;
    this.pMat = this.pMat || new THREE.ShaderMaterial({ vertexShader: S.PART_VERT, fragmentShader: S.PART_FRAG, uniforms: { uTime: this.uTime }, ...additive });
    this.pMesh = new THREE.Mesh(g, this.pMat); this.pMesh.frustumCulled = false; this.pMesh.renderOrder = 7; this.scene.add(this.pMesh);
  }

  buildPost() {
    const r = this.renderer;
    this.composer = new EffectComposer(r);
    this.renderPass = new RenderPass(this.scene, this.camera); this.composer.addPass(this.renderPass);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.85, 0.6, 0.62); this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());
    this.fx = new ShaderPass({
      uniforms: { tDiffuse: { value: null }, uTime: this.uTime, uAber: { value: 0.0012 }, uVig: { value: 0.55 }, uScan: { value: 0.6 }, uGrain: { value: 0.025 }, uRes: { value: new THREE.Vector2(1, 1) }, uFlash: { value: this.flash }, uWarp: { value: 0 } },
      vertexShader: "varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }", fragmentShader: S.FX_FRAG,
    });
    this.fx.uniforms.uFlash = { value: this.flash }; this.fx.uniforms.uTime = this.uTime;
    this.composer.addPass(this.fx);
  }

  // ------------------------------------------------------------------ sizing / quality
  resize() {
    const el = this.container, w = Math.max(2, el.clientWidth), h = Math.max(2, el.clientHeight);
    const q = this.q; const dpr = Math.min(window.devicePixelRatio || 1, q.dpr, Math.sqrt(q.maxPx / (w * h)));
    this.dpr = Math.max(0.5, dpr);
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(w, h, false);
    this.composer.setPixelRatio(this.dpr); this.composer.setSize(w, h);
    this.bloom.resolution.set(Math.max(64, w * this.dpr * q.bloom), Math.max(64, h * this.dpr * q.bloom));
    this.bloom.setSize(Math.max(64, w * this.dpr * q.bloom * 2), Math.max(64, h * this.dpr * q.bloom * 2));
    this.fx.uniforms.uRes.value.set(w * this.dpr, h * this.dpr);
    this.w = w; this.h = h; this.aspect = w / h; this.camera.aspect = this.aspect; this.camera.updateProjectionMatrix();
  }
  setQuality(name) {
    if (!QUALITY[name]) return;
    this.qName = name; this.q = QUALITY[name];
    this.buildGrid(this.q.grid); this.buildParticles(); this.nebMat.uniforms.uDim.value = this.q.nebula ? 1 : 0.0;
    this.neb.visible = this.q.nebula; this.resize();
  }
  applySettings(s) {
    this.settings = s; this.cbMode = s.colorblind || "off";
    this.bloom.enabled = s.bloom !== false;
    this.fx.uniforms.uVig.value = s.vignette === false ? 0 : 0.55;
    this.fx.uniforms.uScan.value = s.scanlines === false ? 0 : 0.6;
    this.baseAber = s.aberration === false || s.reduceMotion ? 0 : 0.0012;
    if (s.quality && s.quality !== "auto" && s.quality !== this.qName) this.setQuality(s.quality);
    this.autoQuality = !s.quality || s.quality === "auto";
  }
  setPalette(id) { this.palette = PALETTES.find((p) => p.id === id) || PALETTES[0]; }
  /** ambient theme: hue by wave band; boss waves redden */
  setTheme(wave, boss) {
    const bands = [["#0a2a7a", "#3a1a9a", "#19c8ff"], ["#2a1280", "#8a1a9a", "#a05cff"], ["#7a0a5a", "#a01a4a", "#ff4dd2"], ["#0a6a5a", "#1a4a9a", "#3dffb0"], ["#7a3a0a", "#9a1a2a", "#ff9a2e"]];
    const b = bands[Math.floor(Math.max(0, wave - 1) / 5) % bands.length];
    this.theme.a.set(b[0]); this.theme.b.set(b[1]); this.theme.wall.set(b[2]); this.theme.bossTarget = boss ? 1 : 0;
    this.wallUniforms.uColor.value.copy(this.theme.wall);
    this.edgeMat.color.copy(this.theme.wall).multiplyScalar(2.6);
  }

  // ------------------------------------------------------------------ coordinate helpers
  project(x, y, out) {
    const v = this._v || (this._v = new THREE.Vector3()); v.set(x, 0, y).project(this.camera);
    out = out || {}; out.x = (v.x * 0.5 + 0.5) * this.w; out.y = (-v.y * 0.5 + 0.5) * this.h; out.z = v.z; return out;
  }
  unproject(px, py, out) {
    const v = this._u || (this._u = new THREE.Vector3()), d = this._d || (this._d = new THREE.Vector3());
    v.set((px / this.w) * 2 - 1, -(py / this.h) * 2 + 1, 0.5).unproject(this.camera); d.copy(v).sub(this.camera.position).normalize();
    const t = -this.camera.position.y / d.y; out = out || {}; out.x = this.camera.position.x + d.x * t; out.y = this.camera.position.z + d.z * t; return out;
  }

  // ------------------------------------------------------------------ particles
  emit(x, y, vx, vy, life, size, c, stretch = 0, drag = 0, h = 3) {
    const i = this.pi; this.pi = (i + 1) % this.pcap; const A = this.pA;
    A.p0.array[i * 3] = x; A.p0.array[i * 3 + 1] = h; A.p0.array[i * 3 + 2] = y;
    A.v.array[i * 3] = vx; A.v.array[i * 3 + 1] = 0; A.v.array[i * 3 + 2] = vy;
    A.t.array[i * 2] = this.time; A.t.array[i * 2 + 1] = life;
    A.c.array[i * 4] = c.r; A.c.array[i * 4 + 1] = c.g; A.c.array[i * 4 + 2] = c.b; A.c.array[i * 4 + 3] = size;
    A.s.array[i * 2] = stretch; A.s.array[i * 2 + 1] = drag; this.pdirty = true;
  }
  burst(x, y, n, smin, smax, life, size, c, o = {}) {
    const reduce = this.settings.reduceMotion ? 0.5 : 1, N = Math.max(1, Math.round(n * reduce * (this.qName === "low" ? 0.6 : 1)));
    const a0 = o.a0 != null ? o.a0 : 0, spread = o.spread != null ? o.spread : TAU;
    for (let i = 0; i < N; i++) { const a = a0 + (o.spread != null ? (rnd() - 0.5) * spread : rnd() * TAU), s = smin + rnd() * (smax - smin); this.emit(x, y, Math.cos(a) * s, Math.sin(a) * s, life * (0.6 + rnd() * 0.6), size * (0.6 + rnd() * 0.8), c, o.stretch != null ? o.stretch : 1, o.drag != null ? o.drag : 2.6); }
  }
  ring(x, y, r, c, life = 0.7, thick = 0.07, fill = 1, intensity = 1) {
    if (this.ringList.length >= 90) this.ringList.shift();
    this.ringList.push({ x, y, r, c, birth: this.time, life, thick, fill, i: intensity });
  }

  // ------------------------------------------------------------------ event -> fx
  shake(a) { if (this.settings.reduceMotion) a *= 0.2; this.shakeAmt = Math.min(34, this.shakeAmt + a * (this.settings.shake != null ? this.settings.shake : 1)); }
  doFlash(r, g, b, a) { const lim = this.settings.flashSafe ? 0.18 : 0.7; this.flash.set(r, g, b, Math.max(this.flash.w, Math.min(a, lim))); }
  evColor(name, sim) {
    if (name === "player") return this.col(this.palette.p);
    if (name === "hostile" || !name) return this.enemyColor("hostile");
    if (name === "boss") return this.enemyColor("pink");
    return this.enemyColor(name);
  }
  handle(evs, sim) {
    const g = this.grid, P = sim.player;
    for (const e of evs) {
      switch (e.k) {
        case "shoot": { const pc = this.col(this.palette.p); this.burst(e.x + Math.cos(e.a) * 20, e.y + Math.sin(e.a) * 20, 2, 80, 260, 0.14, 7, pc, { a0: e.a, spread: 0.7, stretch: 1.4 }); g.kick(e.x + Math.cos(e.a) * 30, e.y + Math.sin(e.a) * 30, 60, Math.cos(e.a) * 10, Math.sin(e.a) * 10); break; }
        case "thrust": { if (rnd() < 0.55 * (e.t > 0.4 ? 1 : 0.5)) { const c = this.col(this.palette.trail[rnd() < 0.5 ? 0 : 1]); const a = e.a + Math.PI + (rnd() - 0.5) * 0.9, sp = 80 + rnd() * 100; const ta = Math.atan2(e.vy, e.vx) + Math.PI; const style = this.trailStyle; const bx = e.x + Math.cos(ta) * 14, by = e.y + Math.sin(ta) * 14; if (style === "comet") this.emit(bx, by, Math.cos(ta) * 40 + (rnd() - 0.5) * 30, Math.sin(ta) * 40 + (rnd() - 0.5) * 30, 0.7, 14, c, 0, 2, 2); else if (style === "ribbon") this.emit(bx, by, 0, 0, 0.9, 10, c, 0, 0, 2); else this.emit(bx, by, Math.cos(a) * sp * 0.4, Math.sin(a) * sp * 0.4, 0.45, 8, c, 1.2, 3, 2); } g.push(e.x, e.y, 70, 1.1 * e.t, 0); break; }
        case "hit": { const c = this.evColor(e.col, sim); this.burst(e.x, e.y, e.big ? 7 : 4, 80, 280, 0.28, 6, c, { stretch: 1.2 }); g.push(e.x, e.y, 90, 120, 3); break; }
        case "bosshit": { this.burst(e.x, e.y, 2, 80, 220, 0.2, 5, this.col("#ffffff")); break; }
        case "spark": { const c = this.evColor(e.col, sim); this.burst(e.x, e.y, e.n || 3, 100, 320, 0.25, 5, c, { stretch: 1.4 }); break; }
        case "block": this.ring(e.x, e.y, 36, this.enemyColor("teal"), 0.25, 0.12, 0); break;
        case "wallhit": { this.hits.push({ x: e.x, z: e.y, t: this.time }); if (this.hits.length > 6) this.hits.shift(); this.burst(e.x, e.y, 3, 60, 200, 0.3, 5, this.wallColor(), { stretch: 1.2 }); break; }
        case "kill": {
          const c = this.evColor(e.col, sim), n = e.pop ? 6 : Math.round(10 + e.r * 1.1);
          this.burst(e.x, e.y, n, 80, 420 + e.r * 6, 0.6 + e.r * 0.012, 7 + e.r * 0.2, c, { stretch: 1.3, drag: 2.2 });
          if (!e.pop) this.burst(e.x, e.y, 4, 30, 140, 0.35, 15 + e.r * 0.4, this.col("#ffffff"), { stretch: 0, drag: 3 });
          this.ring(e.x, e.y, 70 + e.r * 3.2, c, 0.55, 0.09, 1);
          g.push(e.x, e.y, 150 + e.r * 5, 480 + e.r * 40, 8 + e.r * 0.4);
          if (e.big) { this.shake(5 + e.r * 0.15); this.ring(e.x, e.y, 200 + e.r * 4, c, 0.8, 0.05, 0); this.doFlash(c.r, c.g, c.b, 0.08); }
          else if (!e.pop) this.shake(0.9);
          break;
        }
        case "snakeboom": { const c = this.enemyColor("lime"); for (let i = 0; i + 1 < e.trail.length; i += 8) this.burst(e.trail[i], e.trail[i + 1], 5, 40, 240, 0.5, 8, c, { stretch: 1 }); break; }
        case "spawn": { const c = this.evColor(e.col, sim); this.ring(e.x, e.y, 40 + e.r * 2.2, c, 0.7, 0.14, 0.4); this.burst(e.x, e.y, 5, 60, 160, 0.5, 5, c, { stretch: 0.5, drag: 3 }); break; }
        case "warn": { const c = this.col("#ffd24a"); this.ring(e.x, e.y, e.kind === "big" ? 220 : 60, c, 0.5, 0.1, 0); break; }
        case "pulse": { this.ring(e.x, e.y, 130, this.enemyColor(e.col || "hostile"), 0.5, 0.06, 0); break; }
        case "reveal": { this.ring(e.x, e.y, 120, this.enemyColor("lime"), 0.5, 0.14, 1); this.burst(e.x, e.y, 10, 100, 300, 0.4, 6, this.enemyColor("lime")); this.shake(2); break; }
        case "snipe": { this.ring(e.x, e.y, 70, this.enemyColor("yellow"), 0.35, 0.1, 0); break; }
        case "blink": { const c = this.evColor(e.col, sim), n = 14; for (let i = 0; i < n; i++) { const t = i / n; this.burst(e.x + (e.x2 - e.x) * t, e.y + (e.y2 - e.y) * t, 1, 20, 120, 0.4, 7, c, { stretch: 0.6 }); } this.ring(e.x, e.y, 90, c, 0.4, 0.1, 1); this.ring(e.x2, e.y2, 110, c, 0.5, 0.1, 1); g.push(e.x2, e.y2, 200, 700, 8); this.chains.push({ pts: [[e.x, e.y], [e.x2, e.y2]], t: 0, life: 0.25, c }); break; }
        case "ring": { const c = this.evColor(e.col, sim); this.ring(e.x, e.y, e.r, c, e.big ? 1.0 : 0.7, e.big ? 0.05 : 0.08, 0.5); g.push(e.x, e.y, e.r * 0.9, e.big ? 2600 : 1500, 18); if (e.big) { this.shake(10); this.punch = Math.max(this.punch, 0.06); } break; }
        case "boom": { const c = this.evColor(e.col, sim); this.ring(e.x, e.y, e.r, c, e.big ? 0.9 : 0.55, 0.1, 1); this.ring(e.x, e.y, e.r * 0.6, this.col("#ffffff"), 0.35, 0.16, 1); this.burst(e.x, e.y, e.big ? 60 : 28, 120, 620, 0.8, 9, c); g.push(e.x, e.y, e.r * 1.4, 2400, 30); this.shake(e.big ? 12 : 6); if (e.big) this.doFlash(1, 1, 1, 0.2); break; }
        case "implode": { this.ring(e.x, e.y, 420, this.col("#c8a0ff"), 0.9, 0.05, 0); g.push(e.x, e.y, 620, -2200, 30); break; }
        case "bomb": {
          const c = this.col(this.palette.p), w = this.col("#ffffff");
          this.ring(e.x, e.y, e.r * 1.1, w, 0.9, 0.07, 1); this.ring(e.x, e.y, e.r * 0.8, c, 0.7, 0.1, 1); this.ring(e.x, e.y, e.r * 1.5, c, 1.2, 0.04, 0);
          this.burst(e.x, e.y, 90, 200, 1200, 0.9, 8, c, { stretch: 2 }); this.burst(e.x, e.y, 30, 100, 600, 0.7, 12, w);
          g.push(e.x, e.y, e.r * 1.6, 4200, 40); this.shake(16); this.punch = Math.max(this.punch, 0.09); this.doFlash(1, 1, 1, 0.5); this.aberKick = 0.012; break;
        }
        case "hurt": { const c = this.enemyColor("red"); this.ring(e.x, e.y, 260, c, 0.7, 0.1, 1); this.burst(e.x, e.y, 36, 100, 600, 0.7, 8, c); g.push(e.x, e.y, 320, 2800, 24); this.shake(20); this.doFlash(1, 0.1, 0.1, 0.34); this.aberKick = 0.02; this.punch = Math.max(this.punch, 0.05); break; }
        case "shieldbreak": { const c = this.enemyColor("teal"); this.ring(e.x, e.y, 220, c, 0.6, 0.12, 1); this.burst(e.x, e.y, 24, 100, 480, 0.6, 7, c); this.shake(9); break; }
        case "shieldup": this.ring(e.x, e.y, 90, this.enemyColor("teal"), 0.5, 0.1, 0); break;
        case "death": { const c = this.col(this.palette.p), w = this.col("#ffffff"); for (let i = 0; i < 4; i++) this.ring(e.x, e.y, 300 + i * 220, i % 2 ? c : w, 1.0 + i * 0.2, 0.05, 0.4); this.burst(e.x, e.y, 160, 100, 1100, 1.4, 9, c); this.burst(e.x, e.y, 40, 60, 500, 1.0, 14, w); g.push(e.x, e.y, 900, 5200, 60); this.shake(28); this.doFlash(1, 1, 1, 0.55); this.punch = 0.12; break; }
        case "geom": { const c = this.col(GEOM_COLOR); this.burst(e.x, e.y, 2, 40, 140, 0.25, 5, c); if (e.up) this.ring(e.x, e.y, 60, c, 0.35, 0.1, 0); break; }
        case "pickup": { const c = this.col(e.kind === "life" ? "#ff6ad0" : e.kind === "bomb" ? "#ffd24a" : "#5dffb0"); this.ring(e.x, e.y, 150, c, 0.6, 0.1, 1); this.burst(e.x, e.y, 22, 80, 360, 0.6, 7, c); break; }
        case "lifegain": case "bombgain": { const c = this.col(e.k === "lifegain" ? "#ff6ad0" : "#ffd24a"); this.ring(e.x, e.y, 200, c, 0.8, 0.08, 1); this.burst(e.x, e.y, 26, 80, 380, 0.7, 7, c); break; }
        case "dash": { const c = this.col(this.palette.p); this.burst(e.x, e.y, 18, 60, 500, 0.4, 8, c, { a0: e.a + Math.PI, spread: 0.8, stretch: 2 }); this.shake(3); g.push(e.x, e.y, 200, 800, 6); break; }
        case "slowfield": { this.ring(e.x, e.y, 700, this.col("#9fe8ff"), 1.0, 0.04, 0.3); this.doFlash(0.5, 0.8, 1, 0.12); break; }
        case "pulsewave": { g.push(e.x, e.y, 480, 3800, 30); this.shake(8); break; }
        case "overdrive": { this.ring(e.x, e.y, 160, this.col("#5dffb0"), 0.6, 0.1, 1); break; }
        case "chain": { this.chains.push({ pts: e.pts, t: 0, life: 0.22, c: this.col("#bfe6ff") }); for (const p of e.pts) this.burst(p[0], p[1], 3, 60, 220, 0.3, 5, this.col("#bfe6ff")); break; }
        case "bossspawn": { this.ring(e.x, e.y, 520, this.enemyColor("pink"), 1.4, 0.05, 0.2); break; }
        case "bossstart": { this.shake(12); this.ring(e.x, e.y, 900, this.col("#ffffff"), 1.0, 0.04, 0); this.punch = 0.08; break; }
        case "bossphase": { const c = this.enemyColor("white"); this.ring(e.x, e.y, 700, c, 1.0, 0.07, 1); this.burst(e.x, e.y, 70, 150, 900, 1, 9, c); g.push(e.x, e.y, 800, 3600, 30); this.shake(18); this.doFlash(1, 1, 1, 0.3); break; }
        case "bossdie": {
          const c = this.enemyColor(e.col);
          for (let i = 0; i < 6; i++) { const a = rnd() * TAU, d = rnd() * e.r; this.ring(e.x + Math.cos(a) * d, e.y + Math.sin(a) * d, 200 + rnd() * 300, i % 2 ? c : this.col("#ffffff"), 0.8 + rnd() * 0.9, 0.06, 0.6); }
          this.burst(e.x, e.y, 220, 100, 1400, 1.8, 10, c); this.burst(e.x, e.y, 60, 60, 600, 1.3, 16, this.col("#ffffff"));
          g.push(e.x, e.y, 1200, 6500, 70); this.shake(30); this.doFlash(1, 1, 1, 0.65); this.punch = 0.14; this.aberKick = 0.03; break;
        }
        case "wave": this.setTheme(e.n, e.boss); break;
        default: break;
      }
    }
  }
  wallColor() { return this.theme.wall; }
  get trailStyle() { return this._trail || "ion"; }
  set trailStyle(v) { this._trail = v; }

  // ------------------------------------------------------------------ per-frame
  setInst(b, x, h, z, ang, sx, sy, sz, c) {
    const i = b.n; if (i >= b.cap) return; b.n++;
    const m = b.m, o = i * 16, ca = Math.cos(ang), sa = Math.sin(ang);
    m[o] = ca * sx; m[o + 1] = 0; m[o + 2] = sa * sx; m[o + 3] = 0;
    m[o + 4] = 0; m[o + 5] = sy; m[o + 6] = 0; m[o + 7] = 0;
    m[o + 8] = -sa * sz; m[o + 9] = 0; m[o + 10] = ca * sz; m[o + 11] = 0;
    m[o + 12] = x; m[o + 13] = h; m[o + 14] = z; m[o + 15] = 1;
    const cc = b.c, k = i * 4; cc[k] = c.r; cc[k + 1] = c.g; cc[k + 2] = c.b; cc[k + 3] = c.a;
  }
  add(key, x, y, ang, sc, color, flash, h = 0, sy = 1) { const b = this.batches[key] || this.batch(key); const k = sc > 26 ? Math.max(0.4, Math.pow(26 / sc, 0.85)) : 1;   /* big bodies have wide outlines: keep their HDR energy bounded so they do not bloom to white */ this._c.r = color.r * k; this._c.g = color.g * k; this._c.b = color.b * k; this._c.a = flash * (k < 1 ? 0.28 : 1); this.setInst(b, x, h, y, ang, sc, sc * sy, sc, this._c); }

  /** write all entities, advance fx, render. cam: {x,y,vis} follow target handled by updateCamera */
  frame(sim, dt, evs) {
    const t0 = performance.now();
    this.time += dt; this.uTime.value = this.time;
    const P = sim.player, S2 = this.settings;
    this._c = this._c || { r: 0, g: 0, b: 0, a: 0 };
    if (evs && evs.length) this.handle(evs, sim);
    this.updateCamera(sim, dt);
    // reset batches
    for (const k in this.batches) this.batches[k].n = 0;
    this.pbatch.n = 0; this.ebatch.n = 0; this.beamBatch.n = 0;
    const pc = this.col(this.palette.p), pc2 = this.col(this.palette.p2);
    if (this.palette.cycle) { const h = (this.time * 0.15) % 1; this._cyc = this._cyc || new THREE.Color(); this._cyc.setHSL(h, 0.9, 0.55); }
    const shipCol = this.palette.cycle ? this._cyc : pc;
    // ---- player
    if (!P.dead) {
      const vis = P.inv > 0 ? (Math.floor(this.time * 18) % 2 === 0 || P.inv > 5 ? 1 : 0.25) : 1;
      this._c2 = this._c2 || new THREE.Color();
      this._c2.copy(shipCol).multiplyScalar(vis);
      this.add("ship_" + sim.shipId, P.x, P.y, P.aim, 21, this._c2, P.hurtT > 0 ? 1 : (sim.player.dashT > 0 ? 0.8 : 0), 0, 1);
      if (P.shield) { this._c3 = this._c3 || new THREE.Color(); this._c3.copy(this.enemyColor("teal")).multiplyScalar(0.7); this.add("wellring", P.x, P.y, this.time * 1.2, 30 + Math.sin(this.time * 6) * 1.5, this._c3, 0, 1, 0.5); }
      for (const d of sim.drones) this.add("drone", d.x, d.y, d.a * 3, 8, pc2, 0.1, 1);
    }
    // ---- bullets
    for (let i = 0; i < sim.pb.length; i++) { const b = sim.pb[i], sp = Math.hypot(b.vx, b.vy) || 1, len = 34 + b.r * 3.5, a = Math.atan2(b.vy, b.vx), w = b.r * 2.6; this._c.r = shipCol.r; this._c.g = shipCol.g; this._c.b = shipCol.b; this._c.a = 1; this.setInst(this.pbatch, b.x - Math.cos(a) * len * 0.85, 4, b.y - Math.sin(a) * len * 0.85, a, len, 1, w, this._c); void sp; }
    const hc = this.enemyColor("hostile"), nc = this.enemyColor("yellow");
    for (let i = 0; i < sim.eb.length; i++) {
      const b = sim.eb[i], a = Math.atan2(b.vy, b.vx), c = b.kind === "needle" ? nc : hc;
      const len = b.kind === "needle" ? 90 : b.kind === "dart" ? b.r * 5.5 : b.r * 2.6, w = b.kind === "needle" ? 7 : b.r * 2.4;
      this._c.r = c.r; this._c.g = c.g; this._c.b = c.b; this._c.a = 1; this.setInst(this.ebatch, b.x - Math.cos(a) * len * 0.8, 4, b.y - Math.sin(a) * len * 0.8, a, len, 1, w, this._c);
    }
    // ---- pickups
    const gc = this.col(GEOM_COLOR);
    for (const g of sim.geoms) { const fade = g.life < 2.2 ? (Math.floor(this.time * 14) % 2 ? 0.2 : 1) : 1; this._c3 = this._c3 || new THREE.Color(); this._c3.copy(gc).multiplyScalar(fade); this.add("geom", g.x, g.y, this.time * 2 + g.x, 6.5, this._c3, 0, 1); }
    for (const p of sim.pups) { const c = this.col(p.kind === "life" ? "#ff6ad0" : p.kind === "bomb" ? "#ffd24a" : "#5dffb0"); this.add(p.kind === "life" ? "life" : "powerup", p.x, p.y, this.time * 1.5, 15, c, 0.3 + 0.3 * Math.sin(this.time * 8), 2); }
    // ---- enemies
    for (const e of sim.enemies) {
      if (e.dead) continue;
      const def = e.def; let key = def.shape, col = e.type === "boss" ? this.enemyColor(def.col) : this.enemyColor(def.col);
      let sc = e.r, flash = e.flash > 0 ? 1 : 0;
      if (e.type === "mimic" && e.hidden) { key = "geom"; col = gc; sc = 6.5 + Math.sin(this.time * 9 + e.ph) * 0.4; }
      else if (e.type === "mimic") key = "mimic";
      if (e.frozen > 0) { col = this.col("#9fe8ff"); }
      if (e.warp > 0) { const wmax = e.type === "boss" ? 2.2 : 0.85, k = 1 - Math.min(1, e.warp / wmax); sc *= 0.25 + 0.75 * k * k; flash = 0.35 + 0.35 * Math.sin(this.time * 40); }
      const ang = HEADING.has(e.type) || (e.type === "boss" && def.move === "serpent") ? e.a : e.spin;
      if (e.type === "boss") { if (e.invuln > 0) flash = Math.max(flash, 0.5 + 0.5 * Math.sin(this.time * 30)); }
      if (e.type === "well" || e.type === "anomaly") {
        const wc = this.enemyColor(e.type === "well" ? "white" : "violet");
        this.add("well", e.x, e.y, 0, e.r * 0.95, wc, flash, 0, 1.4);
        this._c3 = this._c3 || new THREE.Color(); this._c3.copy(wc).multiplyScalar(0.55);
        this.add("wellring", e.x, e.y, this.time * 1.4, e.r * 1.6, this._c3, 0, 1, 0.4); this.add("wellring", e.x, e.y, -this.time * 1.1, e.r * 2.3, this._c3, 0, 1, 0.4);
        this.grid.push(e.x, e.y, e.st.pullR * 0.7, -2.2, 0.25); continue;
      }
      this.add(key, e.x, e.y, ang, sc, col, flash, 0, e.type === "boss" ? 1.8 : 1);
      switch (e.type) {
        case "snake": { for (let k = 0; k < e.st.segs; k++) { const p = snakeSegPos(e, k); if (!p) break; this._c3 = this._c3 || new THREE.Color(); this._c3.copy(col).multiplyScalar(1 - k * 0.05); this.add("snakeseg", p[0], p[1], k, 10.5 - k * 0.3, this._c3, e.flash > 0 ? 1 : 0); } break; }
        case "guardian": this.add("shieldarc", e.x, e.y, e.st.sh, e.r * 1.08, this.enemyColor("teal"), 0.2, 1); break;
        case "nest": for (let k = 0; k < 6; k++) { const a = e.spin * 1.5 + (k * TAU) / 6; this.add("pod", e.x + Math.cos(a) * e.r * 0.62, e.y + Math.sin(a) * e.r * 0.62, a, 6, col, 0.2, 1); } break;
        case "prism": case "sniper": if (e.st.mode === "aim") this.beamLine(e.x, e.y, e.st.ba, e.type === "prism" ? 2600 : 1400, e.type === "prism" ? 3 : 2, e.type === "prism" ? this.enemyColor("red") : nc, 0.35 + 0.4 * (1 - e.st.t)); break;
        case "kamikaze": if (e.st.mode === "aim") this.beamLine(e.x, e.y, e.a, 500, 2.5, this.enemyColor("red"), 0.5); break;
        case "boss": this.bossExtras(e, sim, col, flash); break;
        default: break;
      }
      if (e.type === "swarm" || e.type === "drifter") { /* lightweight: no grid push */ } else if (e.r >= 18 && e.type !== "boss") this.grid.push(e.x, e.y, e.r * 3.5, 0.06 * e.r, 0);
    }
    // ---- beams (sim hazards)
    for (const b of sim.beams) {
      const warm = b.t < b.warn, c = b.rain ? this.enemyColor("violet") : this.enemyColor("red");
      if (warm) { const k = b.t / b.warn; this.beamLine(b.x, b.y, b.a, b.len, 2 + 2 * k, c, 0.25 + 0.5 * k * (Math.floor(this.time * 20) % 2 ? 1 : 0.6)); }
      else { this.beamLine(b.x, b.y, b.a, b.len, b.w, c, 1.3); this.beamLine(b.x, b.y, b.a, b.len, b.w * 0.4, this.col("#ffffff"), 1.5); }
    }
    // ---- rings
    this.writeRings();
    // ---- commit instance buffers
    let tris = 0, inst = 0;
    const commit = (b) => { b.mesh.count = b.n; b.mesh.instanceMatrix.needsUpdate = b.n > 0; b.ca.needsUpdate = b.n > 0; inst += b.n; };
    for (const k in this.batches) commit(this.batches[k]); commit(this.pbatch); commit(this.ebatch); commit(this.beamBatch); this.ringBatch.mesh.count = this.ringN; this.ringBatch.mesh.instanceMatrix.needsUpdate = this.ringN > 0; this.ringBatch.ca.needsUpdate = this.ringN > 0; this.ringData.needsUpdate = this.ringN > 0;
    if (this.pdirty) { for (const k in this.pA) this.pA[k].needsUpdate = true; this.pdirty = false; }
    void tris;
    this.updateGrid(sim, dt);
    this.updateChains(dt);
    this.updateFx(sim, dt);
    this.renderer.info.autoReset = false; this.renderer.info.reset();
    this.composer.render(dt);
    const info = this.renderer.info;
    this.stats.draw = info.render.calls; this.stats.tris = info.render.triangles; this.stats.inst = inst; this.stats.frameMs = performance.now() - t0;
    this.stats.avgMs += (this.stats.frameMs - this.stats.avgMs) * 0.05;
  }
  beamLine(x, y, a, len, w, c, a2) { this._c.r = c.r; this._c.g = c.g; this._c.b = c.b; this._c.a = a2; this.setInst(this.beamBatch, x, 3, y, a, len, 1, w, this._c); }
  bossExtras(e, sim, col, flash) {
    const d = e.def;
    if (d.move === "serpent") { const tr = e.st.trail; for (let k = 0; k < d.tail; k++) { const i = (k + 1) * 9; if (i * 2 + 1 >= tr.length) break; this._c3 = this._c3 || new THREE.Color(); this._c3.copy(col).multiplyScalar(1 - k * 0.04); this.add("snakeseg", tr[i * 2], tr[i * 2 + 1], k * 0.7, Math.max(14, e.r * 0.62 - k * 2.2), this._c3, flash, 0, 1.4); } }
    if (d.plates) { const angs = plateAngles(e); for (const a of angs) this.add("plate", e.x + Math.cos(a) * (e.r + 36), e.y + Math.sin(a) * (e.r + 36), a, 34, this.enemyColor("teal"), flash, 0, 1.5); }
    if (d.pull) { this.add("wellring", e.x, e.y, this.time * 0.9, e.r * 1.35, this.enemyColor("violet"), 0, 1, 0.5); this.add("wellring", e.x, e.y, -this.time * 0.7, e.r * 1.75, this.enemyColor("white"), 0, 1, 0.5); this.grid.push(e.x, e.y, 520, -3.2, 0.4); }
    if (d.move === "orbit") { for (let k = 0; k < 3; k++) { const a = this.time * 1.4 + (k * TAU) / 3; this.add("drone", e.x + Math.cos(a) * e.r * 1.25, e.y + Math.sin(a) * e.r * 1.25, a * 2, 12, col, 0.2, 1); } }
    this.grid.push(e.x, e.y, e.r * 3, 0.03 * e.r, 0);
  }
  writeRings() {
    const t = this.time; let n = 0, k = 0;
    const keep = [];
    for (const r of this.ringList) {
      if (t - r.birth > r.life) continue; keep.push(r);
      if (n >= 96) continue;
      const m = this.ringBatch.m, o = n * 16, s = r.r * 2.2;
      m[o] = s; m[o + 1] = 0; m[o + 2] = 0; m[o + 3] = 0; m[o + 4] = 0; m[o + 5] = 1; m[o + 6] = 0; m[o + 7] = 0; m[o + 8] = 0; m[o + 9] = 0; m[o + 10] = s; m[o + 11] = 0; m[o + 12] = r.x; m[o + 13] = 1.5; m[o + 14] = r.y; m[o + 15] = 1;
      const c = this.ringBatch.c; c[n * 4] = r.c.r; c[n * 4 + 1] = r.c.g; c[n * 4 + 2] = r.c.b; c[n * 4 + 3] = r.i;
      const d = this.ringData.array; d[n * 4] = r.birth; d[n * 4 + 1] = r.life; d[n * 4 + 2] = r.fill; d[n * 4 + 3] = r.thick; n++;
    }
    this.ringList = keep; this.ringN = n; void k;
  }
  updateChains(dt) {
    const g = this.chainMesh.geometry, pos = g.getAttribute("position"), col = g.getAttribute("color");
    let n = 0; const keep = [];
    for (const c of this.chains) {
      c.t += dt; if (c.t > c.life) continue; keep.push(c);
      const fade = 1 - c.t / c.life;
      for (let i = 0; i + 1 < c.pts.length; i++) {
        const a = c.pts[i], b = c.pts[i + 1], segs = 6; let px = a[0], py = a[1];
        for (let s = 1; s <= segs; s++) {
          const t = s / segs, jx = s === segs ? 0 : (rnd() - 0.5) * 36, jy = s === segs ? 0 : (rnd() - 0.5) * 36, nx = a[0] + (b[0] - a[0]) * t + jx, ny = a[1] + (b[1] - a[1]) * t + jy;
          if (n + 2 > 1400) break;
          const o = n * 3; pos.array[o] = px; pos.array[o + 1] = 6; pos.array[o + 2] = py; pos.array[o + 3] = nx; pos.array[o + 4] = 6; pos.array[o + 5] = ny;
          for (let q = 0; q < 2; q++) { col.array[o + q * 3] = c.c.r * 3 * fade; col.array[o + q * 3 + 1] = c.c.g * 3 * fade; col.array[o + q * 3 + 2] = c.c.b * 3 * fade; }
          n += 2; px = nx; py = ny;
        }
      }
    }
    this.chains = keep; g.setDrawRange(0, n); pos.needsUpdate = true; col.needsUpdate = true;
  }
  updateGrid(sim, dt) {
    const g = this.grid, P = sim.player;
    // bullets wake the grid
    for (let i = 0; i < sim.pb.length; i += 2) { const b = sim.pb[i]; g.kick(b.x, b.y, 50, b.vx * 0.004, b.vy * 0.004); }
    for (let i = 0; i < sim.eb.length; i += 3) { const b = sim.eb[i]; g.kick(b.x, b.y, 44, b.vx * 0.003, b.vy * 0.003); }
    if (!P.dead) g.push(P.x, P.y, 90, 0.9, 0.1);
    g.step(Math.min(dt, 1 / 30));
    const pos = this.gridPos, col = this.gridCol, n = g.n, s = g.s, nx = g.nx;
    const base = this.theme.wall, bc = this._gb || (this._gb = new THREE.Color());
    bc.copy(base); const dim = 0.34 * this.theme.dim;
    const br = bc.r * dim, bg = bc.g * dim, bb = bc.b * dim;
    const hot = this.col("#ffffff");
    const px = P.x, pz = P.y;
    for (let k = 0; k < n; k++) {
      const i = k % nx, j = (k / nx) | 0, o = k * 3;
      pos[o] = i * s + g.dx[k]; pos[o + 1] = g.dy[k]; pos[o + 2] = j * s + g.dz[k];
      const disp = Math.abs(g.dx[k]) + Math.abs(g.dz[k]) + Math.abs(g.dy[k]) * 1.5, heat = Math.min(1.6, g.heat[k] + disp * 0.025);
      const ddx = i * s - px, ddz = j * s - pz, near = Math.max(0, 1 - Math.sqrt(ddx * ddx + ddz * ddz) / 420);
      const lum = 1 + near * 0.9;
      col[o] = br * lum + hot.r * heat * 0.9 + heat * bc.r * 1.2; col[o + 1] = bg * lum + hot.g * heat * 0.8 + heat * bc.g * 1.2; col[o + 2] = bb * lum + hot.b * heat * 0.95 + heat * bc.b * 1.2;
    }
    this.gridGeo.attributes.position.needsUpdate = true; this.gridGeo.attributes.color.needsUpdate = true;
  }
  updateCamera(sim, dt) {
    const P = sim.player, cam = this.cam, A = this.aspect;
    let visH = 640; if (A < 1.15) visH = Math.max(640, 540 / A);      // keep a playable width on portrait phones
    if (A < 0.7) visH = Math.max(visH, 620 / A);
    visH *= Math.min(2.2, Math.max(0.85, (this.settings && this.settings.zoom) || 1));
    visH *= 1 - this.punch; this.punch *= Math.exp(-4 * dt);
    if (sim.boss && !sim.boss.dead && sim.boss.warp <= 0) visH *= 1.12;
    cam.vis += (visH - cam.vis) * Math.min(1, 3 * dt);
    const visW = cam.vis * A;
    let tx = P.x + P.vx * 0.22 + Math.cos(P.aim) * 70, ty = P.y + P.vy * 0.22 + Math.sin(P.aim) * 50;
    if (cam.cinematic) { tx = this.W / 2 + Math.cos(this.time * 0.06) * 600; ty = this.H / 2 + Math.sin(this.time * 0.08) * 320; }
    const mx = Math.max(0, visW / 2 - 140), my = Math.max(0, cam.vis / 2 - 140);
    tx = visW > this.W ? this.W / 2 : Math.min(Math.max(tx, mx), this.W - mx); ty = cam.vis > this.H ? this.H / 2 : Math.min(Math.max(ty, my), this.H - my);
    const k = 1 - Math.exp(-5.5 * dt); cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    this.shakeAmt *= Math.exp(-7 * dt);
    const sh = this.shakeAmt, t = this.time;
    const sx = (Math.sin(t * 61.3) + Math.sin(t * 37.1)) * 0.5 * sh, sz = (Math.cos(t * 53.7) + Math.sin(t * 29.9)) * 0.5 * sh;
    const fov = this.camera.fov * Math.PI / 180, D = cam.vis / (2 * Math.tan(fov / 2));
    this.camera.position.set(cam.x + sx, D, cam.y + D * 0.3 + sz);
    this.camera.lookAt(cam.x + sx * 0.5, 0, cam.y + sz * 0.5);
    this.camera.rotateZ(sx * 0.0006);
    this.camera.updateMatrixWorld();
    // keep the shell of the world centred under the camera so parallax layers always cover the view
    this.neb.position.x = cam.x; this.neb.position.z = cam.y;
    this.nebMat.uniforms.uBoss.value += ((this.theme.bossTarget || 0) - this.nebMat.uniforms.uBoss.value) * Math.min(1, 1.5 * dt);
  }
  updateFx(sim, dt) {
    const u = this.fx.uniforms;
    this.aberKick *= Math.exp(-6 * dt);
    u.uAber.value = (this.baseAber != null ? this.baseAber : 0.0012) * (this.settings.aberration === false || this.settings.reduceMotion ? 0 : 1) + (this.settings.aberration === false || this.settings.reduceMotion ? 0 : this.aberKick);
    this.flash.w *= Math.exp(-6.5 * dt); if (this.flash.w < 0.003) this.flash.w = 0;
    // blackout dims the world but keeps glow
    const target = sim.blackout ? 0.12 : 1; this.theme.dim += (target - this.theme.dim) * Math.min(1, 3 * dt);
    this.nebMat.uniforms.uDim.value = this.q.nebula ? this.theme.dim : 0; this.farGridMat.opacity = 1;
    this.bloom.strength = this.settings.bloom === false ? 0 : 0.72 + (sim.blackout ? 0.35 : 0); this.bloom.threshold = sim.blackout ? 0.45 : 0.72;
    // wall hits
    const H = this.wallUniforms.uHit.value; for (let i = 0; i < 6; i++) { const h = this.hits[i]; if (h) H[i].set(h.x, h.z, h.t, 1); else H[i].set(0, 0, -99, 0); }
    this.wallUniforms.uPulse.value = sim.boss ? 0.6 + 0.4 * Math.sin(this.time * 4) : 0;
    // auto quality
    const ms = this.stats.frameMs;
    if (this.autoQuality && !this.cam.cinematic && dt > 0.005) {
      this.autoCool -= dt;
      const wall = Math.min(250, dt * 1000);   // wall-clock frame time catches GPU-bound slowness that the CPU timer cannot see
      this.wallEma = this.wallEma == null ? wall : this.wallEma + (wall - this.wallEma) * 0.1;
      if (ms > 24 || this.wallEma > 28) { this.slowFrames++; this.fastFrames = 0; } else if (ms < 11 && this.wallEma < 19) { this.fastFrames++; this.slowFrames = 0; } else { this.slowFrames = Math.max(0, this.slowFrames - 1); }
      if (this.slowFrames > 40 && this.autoCool <= 0) { this.autoCool = 4; this.slowFrames = 0; const nx = this.qName === "high" ? "medium" : this.qName === "medium" ? "low" : null; if (nx) { this.setQuality(nx); this.autoStepped = (this.autoStepped || 0) + 1; } }
      else if (this.fastFrames > 600 && this.autoCool <= 0 && this.qName !== "high") { this.autoCool = 12; this.fastFrames = 0; this.setQuality(this.qName === "low" ? "medium" : "high"); }
    }
  }

  dispose() { this.renderer.dispose(); this.canvas.remove(); }
}
