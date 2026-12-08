import * as THREE from 'three';
import { TRACK_HALF_WIDTH } from './config.js';
import { mulberry32 } from './math.js';
import { buildTheme } from './scenery/index.js';
import { roadTextures, barrierTextures, checkerTexture } from './materials.js';

/** Layout resolution — pads, hazards, gates and themed scenery are placed on
 *  these 220 points exactly as before, so every circuit keeps its layout. */
export const TRACK_LAYOUT_N = 220;
/** Physics + road resolution: 8x finer (≈2.3 m segments instead of ≈18 m), so
 *  height, lateral and heading are smooth instead of a 220-gon of facets. */
export const TRACK_SUB = 8;
/** Kerb/run-off band beyond the drivable half-width; the barrier stands here. */
export const ROAD_EXTRA = 2.0;

/**
 * Closed ribbon track with sampled centerline, gates, item pads, hazards.
 * Road is TRACK_HALF_WIDTH (widened for roomier racing lines).
 * opts.headless = true builds only the geometry data (no textures/scenery) so
 * the driving model can be tested in Node.
 */
export class Track {
  constructor(scene, def, opts = {}) {
    this.scene = scene;
    this.def = def;
    this.headless = !!opts.headless;
    this.group = new THREE.Group();
    this.scene.add(this.group);
    this.samples = [];
    this.coarse = [];
    this.totalLength = 0;
    this.checkpoints = [];
    this.itemPads = [];
    this.hazards = [];
    this.roadMeshes = [];
    this._proj = {
      sampleIndex: 0,
      s: 0,
      lateral: 0,
      onTrack: true,
      y: 0,
      pos: new THREE.Vector3(),
      side: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      sample: null,
    };
    this.build();
  }

  dispose() {
    this.scene.remove(this.group);
    this.group.traverse((o) => {
      if (o.isInstancedMesh) o.dispose(); // frees instanceMatrix / instanceColor buffers
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
        else o.material.dispose();
      }
    });
  }

  /** Centre-line curve (2π-periodic: integer harmonics only — no seam cliff). */
  _curve(t, out) {
    const def = this.def;
    const waves = Math.round(def.waves) || 1;
    const r = def.radius * (0.82 + 0.18 * Math.sin(t * waves + def.seed * 0.01) + 0.06 * Math.sin(t * 5));
    const x = Math.cos(t) * r + Math.sin(t * 2) * (def.radius * 0.1);
    const z = Math.sin(t) * r * 0.72 + Math.cos(t * 3) * (def.radius * 0.07);
    let y = 4 + Math.sin(t * waves) * def.heightAmp + Math.cos(t * 2) * (def.heightAmp * 0.35);
    if (def.id === 'null_spire') {
      // NULL SPIRE's towering climbs/dives (integer harmonics keep the seam closed).
      y += Math.sin(t * 2 * waves) * def.heightAmp * 0.35 + (1 - Math.cos(t * 4)) * def.heightAmp * 0.6;
    }
    return out.set(x, y, z);
  }

  build() {
    const def = this.def;
    const rnd = mulberry32(def.seed);
    const NC = TRACK_LAYOUT_N;
    const SUB = TRACK_SUB;
    const N = NC * SUB;

    const pts = [];
    for (let i = 0; i < N; i++) pts.push(this._curve((i / N) * Math.PI * 2, new THREE.Vector3()));

    // Arc-length samples with central-difference tangents (smooth frames).
    const up = new THREE.Vector3(0, 1, 0);
    this.samples = [];
    let len = 0;
    for (let i = 0; i < N; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % N];
      const p = pts[(i - 1 + N) % N];
      const tangent = b.clone().sub(p).normalize();
      const side = new THREE.Vector3().crossVectors(up, tangent);
      if (side.lengthSq() < 1e-6) side.set(1, 0, 0);
      side.normalize();
      const normal = new THREE.Vector3().crossVectors(tangent, side).normalize();
      this.samples.push({ pos: a.clone(), tangent, side, normal, s: len, index: i });
      len += a.distanceTo(b);
    }
    this.totalLength = len;
    // Layout points = every SUB-th fine sample (identical positions to the old 220).
    let layoutLen = 0;
    this.coarse = [];
    for (let c = 0; c < NC; c++) {
      this.coarse.push(this.samples[c * SUB]);
      layoutLen += pts[c * SUB].distanceTo(pts[((c + 1) * SUB) % N]);
    }

    const half = TRACK_HALF_WIDTH;
    if (!this.headless) this._buildRoad(def);

    // Gates — posts stand outside the barrier now, arch spans the whole road.
    const gateR = half + ROAD_EXTRA + 0.9;
    const cpCount = 12;
    for (let c = 0; c < cpCount; c++) {
      const idx = Math.floor((c / cpCount) * NC) % NC;
      const s = this.coarse[idx];
      const gate = this.makeGate(def, c === 0, gateR);
      gate.position.copy(s.pos);
      gate.position.y += 0.1;
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), s.tangent);
      gate.quaternion.copy(q);
      this.group.add(gate);
      this.checkpoints.push({
        index: c,
        sampleIndex: idx * SUB,
        s: s.s,
        pos: s.pos.clone(),
        tangent: s.tangent.clone(),
        mesh: gate,
      });
    }

    // Item pads — scaled with lap length (layout length keeps the old counts).
    const padCount = Math.max(10, Math.round(layoutLen / 200));
    const laneSpread = half * 0.45;
    for (let i = 0; i < padCount; i++) {
      const idx = Math.floor(((i + 0.5) / padCount) * NC) % NC;
      const s = this.coarse[idx];
      const lane = (i % 3) - 1;
      const p = s.pos.clone().addScaledVector(s.side, lane * laneSpread);
      p.y += 1.4;
      const pad = this.makeItemPad(def.accent);
      pad.position.copy(p);
      this.group.add(pad);
      this.itemPads.push({ mesh: pad, pos: p.clone(), alive: true, respawn: 0, sampleIndex: idx });
    }

    // Hazards: edge pillars + short side spinners — never block the full road
    const hazardCount = Math.max(14, Math.round(layoutLen / 180));
    for (let i = 0; i < hazardCount; i++) {
      const idx = Math.floor(rnd() * NC);
      const s = this.coarse[idx];
      const kind = rnd();
      if (kind < 0.6) {
        const sign = rnd() < 0.5 ? -1 : 1;
        const lat = sign * (half * 0.72 + rnd() * half * 0.12);
        const p = s.pos.clone().addScaledVector(s.side, lat);
        p.y += 2;
        const pillar = this.makePillar(def);
        pillar.position.copy(p);
        this.group.add(pillar);
        this.hazards.push({ type: 'static', mesh: pillar, radius: 1.45, pos: p.clone(), knock: 1 });
      } else {
        const sign = rnd() < 0.5 ? -1 : 1;
        const lat = sign * (half * 0.4 + rnd() * half * 0.15);
        const p = s.pos.clone().addScaledVector(s.side, lat);
        p.y += 2.2;
        const spin = new THREE.Group();
        const barLen = half * 0.55;
        const bar = new THREE.Mesh(
          new THREE.BoxGeometry(barLen, 0.4, 0.4),
          new THREE.MeshStandardMaterial({
            color: 0x1a1020,
            emissive: def.rail,
            emissiveIntensity: 0.7,
            metalness: 0.6,
            roughness: 0.35,
          })
        );
        spin.add(bar);
        // hub post so the spinner reads as anchored, not floating
        const hub = new THREE.Mesh(
          new THREE.CylinderGeometry(0.35, 0.6, 2.2, 10),
          new THREE.MeshStandardMaterial({ color: 0x15111f, metalness: 0.7, roughness: 0.3 })
        );
        hub.position.y = -1.1;
        spin.add(hub);
        spin.position.copy(p);
        this.group.add(spin);
        this.hazards.push({
          type: 'spin',
          mesh: spin,
          len: barLen,
          radius: barLen * 0.42,
          pos: p.clone(),
          speed: 1.1 + rnd() * 1.6,
          knock: 1.15,
        });
      }
    }

    if (!this.headless) this.buildScenery(def, rnd);
  }

  /** Textured road ribbon + kerbs + armoured barriers with a light strip + start line. */
  _buildRoad(def) {
    const S = this.samples;
    const N = S.length;
    const L = this.totalLength;
    const half = TRACK_HALF_WIDTH;
    const RW = half + ROAD_EXTRA;
    const tiles = Math.max(1, Math.round(L / 46));
    const vScale = tiles / L;

    // ── road surface ──
    const pos = new Float32Array((N + 1) * 2 * 3);
    const nrm = new Float32Array((N + 1) * 2 * 3);
    const uv = new Float32Array((N + 1) * 2 * 2);
    for (let i = 0; i <= N; i++) {
      const s = S[i % N];
      const v = (i === N ? L : s.s) * vScale;
      for (let k = 0; k < 2; k++) {
        const sg = k === 0 ? -1 : 1;
        const o = (i * 2 + k) * 3;
        pos[o] = s.pos.x + s.side.x * RW * sg;
        pos[o + 1] = s.pos.y + 0.02;
        pos[o + 2] = s.pos.z + s.side.z * RW * sg;
        nrm[o] = s.normal.x;
        nrm[o + 1] = s.normal.y;
        nrm[o + 2] = s.normal.z;
        uv[(i * 2 + k) * 2] = k;
        uv[(i * 2 + k) * 2 + 1] = v;
      }
    }
    const idx = [];
    for (let i = 0; i < N; i++) {
      const a = i * 2;
      idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    roadGeo.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    roadGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    roadGeo.setIndex(idx);
    const tex = roadTextures(def.rail, def.accent, ROAD_EXTRA / (RW * 2), def.seed);
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: tex.map,
      emissive: 0xffffff,
      emissiveMap: tex.emissiveMap,
      emissiveIntensity: 0.85,
      roughness: 1.0,
      roughnessMap: tex.roughnessMap,
      metalness: 0.18,
    });
    const roadMesh = new THREE.Mesh(roadGeo, roadMat);
    roadMesh.name = 'road';
    this.group.add(roadMesh);
    this.roadMeshes.push(roadMesh);

    // ── barriers: inner face + top cap per side, one geometry each ──
    const WH = 1.3;
    const TOP = 0.45;
    const btex = barrierTextures(def.rail);
    const wallMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: btex.map,
      emissive: 0xffffff,
      emissiveMap: btex.emissiveMap,
      emissiveIntensity: 0.9,
      metalness: 0.55,
      roughness: 0.42,
      side: THREE.DoubleSide,
    });
    const stripMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(def.rail).multiplyScalar(1.35),
      toneMapped: false,
    });
    for (const sg of [-1, 1]) {
      const wp = new Float32Array((N + 1) * 3 * 3);
      const wu = new Float32Array((N + 1) * 3 * 2);
      const sp = new Float32Array((N + 1) * 2 * 3);
      for (let i = 0; i <= N; i++) {
        const s = S[i % N];
        const u = (i === N ? L : s.s) / 8;
        const bx = s.pos.x + s.side.x * RW * sg;
        const bz = s.pos.z + s.side.z * RW * sg;
        const ox = s.pos.x + s.side.x * (RW + TOP) * sg;
        const oz = s.pos.z + s.side.z * (RW + TOP) * sg;
        const y0 = s.pos.y - 0.4;
        const y1 = s.pos.y + WH;
        const o = i * 9;
        wp.set([bx, y0, bz, bx, y1, bz, ox, y1, oz], o);
        wu.set([u, 0, u, 1, u, 1], i * 6);
        const so = i * 6;
        const ix = s.pos.x + s.side.x * (RW + 0.04) * sg;
        const iz = s.pos.z + s.side.z * (RW + 0.04) * sg;
        const jx = s.pos.x + s.side.x * (RW + 0.3) * sg;
        const jz = s.pos.z + s.side.z * (RW + 0.3) * sg;
        sp.set([ix, y1 + 0.03, iz, jx, y1 + 0.03, jz], so);
      }
      const wi = [];
      const si = [];
      for (let i = 0; i < N; i++) {
        const a = i * 3;
        const b = a + 3;
        wi.push(a, b, a + 1, a + 1, b, b + 1); // inner face
        wi.push(a + 1, b + 1, a + 2, a + 2, b + 1, b + 2); // top cap
        const c = i * 2;
        si.push(c, c + 2, c + 1, c + 1, c + 2, c + 3);
      }
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.BufferAttribute(wp, 3));
      wg.setAttribute('uv', new THREE.BufferAttribute(wu, 2));
      wg.setIndex(wi);
      wg.computeVertexNormals();
      const wall = new THREE.Mesh(wg, wallMat);
      wall.name = 'barrier';
      this.group.add(wall);
      this.roadMeshes.push(wall);
      const sgeo = new THREE.BufferGeometry();
      sgeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
      sgeo.setIndex(si);
      const strip = new THREE.Mesh(sgeo, stripMat);
      strip.material.side = THREE.DoubleSide;
      this.group.add(strip);
      this.roadMeshes.push(strip);
    }

    // ── start / finish checker across the road at s = 0 ──
    const s0 = S[0];
    const chk = new THREE.Mesh(
      new THREE.PlaneGeometry(half * 2, 3.2),
      new THREE.MeshStandardMaterial({
        map: checkerTexture(),
        roughness: 0.6,
        metalness: 0.1,
        emissive: 0xffffff,
        emissiveMap: checkerTexture(),
        emissiveIntensity: 0.25,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    chk.position.copy(s0.pos);
    chk.position.y += 0.05;
    const m = new THREE.Matrix4().makeBasis(s0.side, s0.tangent.clone().negate(), s0.normal);
    chk.quaternion.setFromRotationMatrix(m);
    // plane is XY: basis maps X→side, Y→-tangent, Z→normal, so it lies flat facing up
    this.group.add(chk);
  }

  makePillar(def) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.CylinderGeometry(0.85, 1.1, 5, 12),
      new THREE.MeshStandardMaterial({ color: 0x17101f, metalness: 0.75, roughness: 0.3 })
    );
    g.add(body);
    const bandMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(def.accent).multiplyScalar(1.2), toneMapped: false });
    for (const y of [-1.2, 0.4, 2.0]) {
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.98, 0.07, 6, 20), bandMat);
      band.rotation.x = Math.PI / 2;
      band.position.y = y;
      g.add(band);
    }
    return g;
  }
  makeBeam(a, b, radius, mat) {
    const dir = b.clone().sub(a);
    const len = dir.length();
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), mat);
    mesh.position.copy(a).add(b).multiplyScalar(0.5);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
    return mesh;
  }

  /** Checkpoint gantry: two pylons outside the barriers, a lit crossbar overhead.
   *  The start gantry is green with a checker banner. Origin = road centre. */
  makeGate(def, isStart, halfW) {
    const g = new THREE.Group();
    const col = isStart ? 0x39ff88 : def.rail;
    const H = 9.5;
    const R = halfW;
    const frame = new THREE.MeshStandardMaterial({ color: 0x15121f, metalness: 0.8, roughness: 0.32 });
    // just over the bloom threshold: a crisp lit edge, not a glare band when you
    // drive right under it
    const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(0.95), toneMapped: false });
    for (const x of [-R, R]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.9), frame);
      post.position.set(x, H / 2, 0);
      g.add(post);
      const strip = new THREE.Mesh(new THREE.BoxGeometry(0.12, H * 0.8, 0.95), glow);
      strip.position.set(x - Math.sign(x) * 0.47, H * 0.45, 0);
      g.add(strip);
    }
    const beam = new THREE.Mesh(new THREE.BoxGeometry(R * 2 + 0.9, 0.9, 0.9), frame);
    beam.position.set(0, H, 0);
    g.add(beam);
    const lit = new THREE.Mesh(new THREE.BoxGeometry(R * 2 - 0.4, 0.16, 0.95), glow);
    lit.position.set(0, H - 0.5, 0);
    g.add(lit);
    if (isStart) {
      const banner = new THREE.Mesh(
        new THREE.PlaneGeometry(R * 1.2, 1.6),
        // grey-tinted so the white squares sit below the bloom threshold
        new THREE.MeshBasicMaterial({ map: this.headless ? null : checkerTexture(), color: 0xa8a8b4, side: THREE.DoubleSide })
      );
      banner.position.set(0, H + 1.4, 0);
      g.add(banner);
    }
    return g;
  }

  makeItemPad(color) {
    const g = new THREE.Group();
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.85, 0),
      new THREE.MeshStandardMaterial({
        color: 0x101020,
        emissive: color,
        emissiveIntensity: 0.7,
        metalness: 0.4,
        roughness: 0.3,
        transparent: true,
        opacity: 0.95,
      })
    );
    g.add(core);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(1.15, 0.08, 6, 20),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.7, toneMapped: false })
    );
    ring.rotation.x = Math.PI / 2;
    g.add(ring);
    g.userData.core = core;
    g.userData.ring = ring;
    return g;
  }

  /** Per-track scenery density + feature flags — makes each circuit read distinct. */
  _sceneryProfile(def) {
    const base = {
      towerCount: 36,
      towerW: 5,
      towerWRand: 10,
      towerH: 18,
      towerHRand: 90,
      spreadMin: 1.35,
      spreadRange: 1.1,
      boardCount: 14,
      ringCount: 6,
      spire: false,
    };
    let prof;
    switch (def.id) {
      case 'prism_boulevard': // dense downtown wall of glass towers
        prof = { ...base, towerCount: 52, towerH: 22, towerHRand: 95, spreadMin: 1.25, spreadRange: 1.05, boardCount: 16 }; break;
      case 'volt_canyon': // tight gorge — few, very tall towers hugging the track
        prof = { ...base, towerCount: 22, towerW: 6, towerWRand: 7, towerH: 44, towerHRand: 70, spreadMin: 1.1, spreadRange: 0.5, boardCount: 8, ringCount: 8 }; break;
      case 'glass_harbor': // wide, sparse, low — more billboards drifting over the fog
        prof = { ...base, towerCount: 18, towerW: 6, towerWRand: 12, towerH: 10, towerHRand: 34, spreadMin: 1.5, spreadRange: 1.6, boardCount: 22, ringCount: 5 }; break;
      case 'null_spire': // dead antenna — thin vertical masts + a towering central spire
        prof = { ...base, towerCount: 34, towerW: 3, towerWRand: 5, towerH: 40, towerHRand: 120, spreadMin: 1.2, spreadRange: 0.75, boardCount: 8, ringCount: 7, spire: true }; break;
      case 'echo_yards': // industrial freight — stocky cargo blocks + many cargo ghosts
        prof = { ...base, towerCount: 46, towerW: 8, towerWRand: 9, towerH: 12, towerHRand: 40, spreadMin: 1.2, spreadRange: 0.9, boardCount: 26, ringCount: 5 }; break;
      default:
        prof = base;
    }
    // Scale scenery density with circuit size (baseline radius ~150) so the now
    // ~5x-longer 60-90s circuits stay full of things to see, not sparse.
    const mul = Math.max(1, def.radius / 150);
    prof.towerCount = Math.round(prof.towerCount * mul);
    prof.boardCount = Math.round(prof.boardCount * mul);
    prof.ringCount = Math.round(prof.ringCount * mul);
    return prof;
  }

  /** NULL SPIRE centerpiece: the towering dead antenna the circuit loops around. */
  _buildSpire(def) {
    const g = new THREE.Group();
    const mastMat = new THREE.MeshStandardMaterial({
      color: 0x0a0612,
      metalness: 0.6,
      roughness: 0.4,
      emissive: def.rail,
      emissiveIntensity: 0.12,
    });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 7, 210, 10), mastMat);
    mast.position.y = 105;
    g.add(mast);
    const ringMat = new THREE.MeshBasicMaterial({
      color: def.accent,
      transparent: true,
      opacity: 0.55,
      toneMapped: false,
    });
    for (let i = 0; i < 8; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(6 - i * 0.4, 0.5, 6, 24), ringMat);
      ring.position.y = 30 + i * 22;
      ring.rotation.x = Math.PI / 2;
      g.add(ring);
    }
    const strutMat = new THREE.MeshBasicMaterial({
      color: def.rail,
      transparent: true,
      opacity: 0.5,
      toneMapped: false,
    });
    for (let k = 0; k < 4; k++) {
      const a = (k / 4) * Math.PI * 2;
      const foot = new THREE.Vector3(Math.cos(a) * 34, 0, Math.sin(a) * 34);
      g.add(this.makeBeam(foot, new THREE.Vector3(0, 150, 0), 0.4, strutMat));
    }
    const beacon = new THREE.Mesh(
      new THREE.OctahedronGeometry(4, 0),
      new THREE.MeshBasicMaterial({ color: def.rail, transparent: true, opacity: 0.85, toneMapped: false })
    );
    beacon.position.y = 214;
    g.add(beacon);
    return g;
  }

  buildScenery(def, rnd) {
    // Per-circuit AAA themed environment (runtime/scenery/*.js). Falls back to the
    // generic scenery below if a theme module is missing or throws.
    const themed = buildTheme({
      group: this.group,
      samples: this.samples,
      def,
      rnd,
      HALF: TRACK_HALF_WIDTH,
      totalLength: this.totalLength,
    });
    if (themed) {
      if (def.id === 'null_spire') this.group.add(this._buildSpire(def));
      return;
    }
    const prof = this._sceneryProfile(def);
    const dummy = new THREE.Object3D();

    // Towers — one InstancedMesh per emissive bucket (rail / accent). A shared unit
    // box is scaled per instance, so N towers cost 2 draw calls instead of N meshes.
    // (Per-tower emissiveIntensity jitter is dropped in favor of a fixed 0.16 — an
    // imperceptible change on distant background props, and this scenery is being
    // re-densified per track anyway.)
    const towerGeo = new THREE.BoxGeometry(1, 1, 1);
    const towerMats = {
      rail: new THREE.MeshStandardMaterial({ color: 0x0c0614, metalness: 0.55, roughness: 0.45, emissive: def.rail, emissiveIntensity: 0.16 }),
      accent: new THREE.MeshStandardMaterial({ color: 0x0c0614, metalness: 0.55, roughness: 0.45, emissive: def.accent, emissiveIntensity: 0.16 }),
    };
    const railT = [];
    const accentT = [];
    for (let i = 0; i < prof.towerCount; i++) {
      const a = rnd() * Math.PI * 2;
      const r = def.radius * (prof.spreadMin + rnd() * prof.spreadRange);
      const h = prof.towerH + rnd() * prof.towerHRand;
      const w = prof.towerW + rnd() * prof.towerWRand;
      const d = prof.towerW + rnd() * prof.towerWRand;
      dummy.position.set(Math.cos(a) * r, h * 0.45, Math.sin(a) * r);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      (rnd() < 0.5 ? railT : accentT).push(dummy.matrix.clone());
    }
    for (const [key, mats] of [['rail', railT], ['accent', accentT]]) {
      if (!mats.length) {
        towerMats[key].dispose();
        continue;
      }
      const inst = new THREE.InstancedMesh(towerGeo, towerMats[key], mats.length);
      mats.forEach((m, i) => inst.setMatrixAt(i, m));
      inst.instanceMatrix.needsUpdate = true;
      this.group.add(inst);
    }

    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(def.radius * 2.6, 56),
      new THREE.MeshStandardMaterial({
        color: 0x07040e,
        metalness: 0.3,
        roughness: 0.9,
        emissive: 0x12081c,
        emissiveIntensity: 0.2,
      })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -2;
    this.group.add(ground);

    // Billboards — one InstancedMesh. Per-instance instanceColor lets a single white
    // MeshBasicMaterial render both rail- and accent-tinted boards (white × tint).
    if (prof.boardCount > 0) {
      const boardGeo = new THREE.BoxGeometry(1, 1, 0.4);
      const boardMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55, toneMapped: false });
      const boards = new THREE.InstancedMesh(boardGeo, boardMat, prof.boardCount);
      const col = new THREE.Color();
      for (let i = 0; i < prof.boardCount; i++) {
        const a = rnd() * Math.PI * 2;
        const r = def.radius * (1.15 + rnd() * 0.35);
        const h = 12 + rnd() * 28;
        dummy.position.set(Math.cos(a) * r, h, Math.sin(a) * r);
        dummy.scale.set(8 + rnd() * 10, 3 + rnd() * 4, 1);
        dummy.lookAt(0, h, 0);
        dummy.updateMatrix();
        boards.setMatrixAt(i, dummy.matrix);
        boards.setColorAt(i, col.setHex(rnd() < 0.5 ? def.rail : def.accent));
      }
      boards.instanceMatrix.needsUpdate = true;
      if (boards.instanceColor) boards.instanceColor.needsUpdate = true;
      this.group.add(boards);
    }

    // Floating accent rings over the centerline — one InstancedMesh.
    if (prof.ringCount > 0) {
      const ringGeo = new THREE.TorusGeometry(TRACK_HALF_WIDTH * 1.15, 0.12, 6, 36);
      const ringMat = new THREE.MeshBasicMaterial({ color: def.accent, transparent: true, opacity: 0.35, toneMapped: false });
      const rings = new THREE.InstancedMesh(ringGeo, ringMat, prof.ringCount);
      const look = new THREE.Vector3();
      for (let i = 0; i < prof.ringCount; i++) {
        const idx = Math.floor((i / prof.ringCount) * this.samples.length) % this.samples.length;
        const s = this.samples[idx];
        dummy.position.copy(s.pos);
        dummy.position.y += 6;
        dummy.scale.set(1, 1, 1);
        dummy.lookAt(look.copy(s.pos).add(s.tangent));
        dummy.updateMatrix();
        rings.setMatrixAt(i, dummy.matrix);
      }
      rings.instanceMatrix.needsUpdate = true;
      this.group.add(rings);
    }

    // NULL SPIRE's signature feature: the dead antenna the circuit loops around.
    if (prof.spire) this.group.add(this._buildSpire(def));

    const grid = new THREE.GridHelper(def.radius * 3.5, 48, def.rail, 0x1a0a28);
    grid.position.y = -1.9;
    grid.material.opacity = 0.22;
    grid.material.transparent = true;
    this.group.add(grid);
  }

  update(dt, time) {
    for (const h of this.hazards) {
      if (h.type === 'spin') h.mesh.rotation.y += h.speed * dt;
    }
    for (const pad of this.itemPads) {
      if (!pad.alive) {
        pad.respawn -= dt;
        pad.mesh.visible = false;
        if (pad.respawn <= 0) {
          pad.alive = true;
          pad.mesh.visible = true;
        }
      } else {
        pad.mesh.rotation.y += dt * 1.8;
        pad.mesh.position.y = pad.pos.y + Math.sin(time * 3 + pad.sampleIndex) * 0.25;
      }
    }
  }

  /** Allocating sample (kept for callers that keep/mutate the result). */
  sampleAt(s) {
    return this.sampleInto(s, {
      pos: new THREE.Vector3(),
      tangent: new THREE.Vector3(),
      side: new THREE.Vector3(),
      normal: new THREE.Vector3(),
      s: 0,
      index: 0,
    });
  }

  /** Non-allocating sample at arc length s (any value; wraps), binary search. */
  sampleInto(s, out) {
    const S = this.samples;
    const N = S.length;
    const L = this.totalLength;
    const u = ((s % L) + L) % L;
    let lo = 0;
    let hi = N - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (S[mid].s <= u) lo = mid;
      else hi = mid - 1;
    }
    const a = S[lo];
    const b = S[(lo + 1) % N];
    const segLen = lo === N - 1 ? L - a.s : b.s - a.s;
    const t = segLen > 1e-6 ? Math.min(1, Math.max(0, (u - a.s) / segLen)) : 0;
    out.pos.copy(a.pos).lerp(b.pos, t);
    out.tangent.copy(a.tangent).lerp(b.tangent, t).normalize();
    out.side.copy(a.side).lerp(b.side, t).normalize();
    out.normal.copy(a.normal).lerp(b.normal, t).normalize();
    out.s = u;
    out.index = lo;
    return out;
  }

  /**
   * Project a world point onto the centre line: continuous (segment-interpolated)
   * arc length, lateral offset, road height and frame. `hint` = last sample index
   * for an O(window) local search. Returns a SHARED object — read it before the
   * next call.
   */
  project(worldPos, hint = -1) {
    const S = this.samples;
    const N = S.length;
    let bi = -1;
    let bd = Infinity;
    if (hint >= 0 && hint < N) {
      const W = 24;
      let bk = 0;
      for (let k = -W; k <= W; k++) {
        const i = (hint + k + N) % N;
        const d = S[i].pos.distanceToSquared(worldPos);
        if (d < bd) {
          bd = d;
          bi = i;
          bk = k;
        }
      }
      if (Math.abs(bk) === W) bi = -1; // left the window (teleport) → global search
    }
    if (bi < 0) {
      bd = Infinity;
      for (let i = 0; i < N; i += 8) {
        const d = S[i].pos.distanceToSquared(worldPos);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
      for (let k = -10; k <= 10; k++) {
        const i = (bi + k + N) % N;
        const d = S[i].pos.distanceToSquared(worldPos);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      }
    }
    // Pick the adjacent segment the point actually projects onto.
    const prev = (bi - 1 + N) % N;
    const next = (bi + 1) % N;
    const t1 = this._segT(S[bi].pos, S[next].pos, worldPos);
    const t0 = this._segT(S[prev].pos, S[bi].pos, worldPos);
    const d1 = this._segD2(S[bi].pos, S[next].pos, t1, worldPos);
    const d0 = this._segD2(S[prev].pos, S[bi].pos, t0, worldPos);
    let i0;
    let t;
    if (d1 <= d0) {
      i0 = bi;
      t = t1;
    } else {
      i0 = prev;
      t = t0;
    }
    // Refine on the "swept frame": the along-track error f = (P − sample)·tangent
    // is continuous across sample joints, so solving f(t)=0 between two samples
    // gives an arc-length that advances smoothly even off the centre line on a
    // bend (chord projection made s — and so the hover height — jitter there).
    let fa = 0;
    let fb = 0;
    for (let k = 0; k < 4; k++) {
      const A = S[i0];
      const B = S[(i0 + 1) % N];
      fa = (worldPos.x - A.pos.x) * A.tangent.x + (worldPos.z - A.pos.z) * A.tangent.z;
      fb = (worldPos.x - B.pos.x) * B.tangent.x + (worldPos.z - B.pos.z) * B.tangent.z;
      if (fa < 0) i0 = (i0 - 1 + N) % N;
      else if (fb > 0) i0 = (i0 + 1) % N;
      else break;
    }
    t = fa - fb > 1e-9 ? Math.min(1, Math.max(0, fa / (fa - fb))) : t;
    const a = S[i0];
    const b = S[(i0 + 1) % N];
    const L = this.totalLength;
    const segLen = i0 === N - 1 ? L - a.s : b.s - a.s;
    const o = this._proj;
    o.pos.copy(a.pos).lerp(b.pos, t);
    o.side.copy(a.side).lerp(b.side, t).normalize();
    o.tangent.copy(a.tangent).lerp(b.tangent, t).normalize();
    o.normal.copy(a.normal).lerp(b.normal, t).normalize();
    const rx = worldPos.x - o.pos.x;
    const rz = worldPos.z - o.pos.z;
    o.lateral = rx * o.side.x + rz * o.side.z;
    let s = a.s + t * segLen;
    if (s >= L) s -= L;
    o.s = s;
    // Height: cubic Hermite with the samples' slopes (C1-continuous) instead of
    // the chord, so the hover follows a smooth surface with no facet "buzz".
    const t2 = t * t;
    const t3 = t2 * t;
    o.y =
      (2 * t3 - 3 * t2 + 1) * a.pos.y +
      (t3 - 2 * t2 + t) * segLen * a.tangent.y +
      (-2 * t3 + 3 * t2) * b.pos.y +
      (t3 - t2) * segLen * b.tangent.y;
    o.sampleIndex = t < 0.5 ? i0 : (i0 + 1) % N;
    o.onTrack = Math.abs(o.lateral) < TRACK_HALF_WIDTH + 1.2;
    o.sample = a;
    return o;
  }

  _segT(a, b, p) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const l2 = dx * dx + dy * dy + dz * dz;
    if (l2 < 1e-9) return 0;
    const t = ((p.x - a.x) * dx + (p.y - a.y) * dy + (p.z - a.z) * dz) / l2;
    return t < 0 ? 0 : t > 1 ? 1 : t;
  }

  _segD2(a, b, t, p) {
    const x = a.x + (b.x - a.x) * t - p.x;
    const y = a.y + (b.y - a.y) * t - p.y;
    const z = a.z + (b.z - a.z) * t - p.z;
    return x * x + y * y + z * z;
  }

  startPose(gridIndex, total) {
    const start = this.checkpoints[0];
    const back = 8 + Math.floor(gridIndex / 2) * 5.5;
    const lane = (gridIndex % 2 === 0 ? -1 : 1) * (TRACK_HALF_WIDTH * 0.28);
    const s = start.s - back;
    const samp = this.sampleAt(s);
    const pos = samp.pos.clone().addScaledVector(samp.side, lane);
    pos.y += 1.15;
    return { pos, tangent: samp.tangent.clone(), s, lateral: lane };
  }
  /** 2D outline samples for menu/minimap previews */
  outline2D(count = 48) {
    const out = [];
    for (let i = 0; i < count; i++) {
      const s = this.samples[Math.floor((i / count) * this.samples.length) % this.samples.length];
      out.push({ x: s.pos.x, z: s.pos.z });
    }
    return out;
  }
}
