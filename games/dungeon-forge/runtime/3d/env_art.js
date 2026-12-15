/**
 * Dungeon Forge — runtime/3d/env_art.js  (1.16.0 Graphics)
 * ENVIRONMENT ART layer: everything that makes a delve read as a place rather
 * than a grid of kit tiles. Pure presentation — it reads the dungeon model but
 * never writes it, never touches the sim, and every random choice is seeded from
 * the dungeon so all co-op players see the same room.
 *
 *  - deriveStyle / setEnvStyle : a per-delve ART STYLE (crypt / cavern / fortress /
 *    sci-fi) read from the dungeon's own data (floor textures, name, seed, lava),
 *    pushed into the shared ENV uniforms (moss, damp, grime, tints, rim light).
 *  - Dressing : per-floor set dressing — floor decals (cracks, blood, moss,
 *    scorch, hazard marks), banners, hanging chains, cobwebs, rubble, stalagmites,
 *    sci-fi screens; torch light-pools + halos; god-ray light shafts; lava glow +
 *    embers; drifting dust/spore motes; a gradient "void" dome beyond the map;
 *    and a baked contact-AO map (cell-distance field) the floor shaders sample.
 *
 * Performance: decals/props/pools are InstancedMesh (1 draw call per kind per
 * floor); halos are a handful of sprites; shafts <= 5/floor; motes are one Points.
 * Quality-gated: tier 0 (Low / auto-quality step >= 4) drops motes, shafts, halos
 * and the sky detail; tier 1 halves the motes.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

const V = new URL(import.meta.url).search;
const { ENV, makeProp, makeInstanced, stripLights } = await import("./assets.js" + V);

// ── art styles ───────────────────────────────────────────────────────────────
export const STYLES = {
  crypt: {
    label: "Crypt", styleA: [0.10, 0.45, 0.20, 0.55], tint: [0.90, 0.95, 1.06], floorTint: [0.93, 0.96, 1.05],
    rim: 0x8f7bff, rimAmt: 0.34, shaft: 0x8aa4ff, mote: 0xc4ccff, void: [0x07050c, 0x1b1230, 0x120e18],
    decals: { crack: 0.14, blood: 0.05, moss: 0.04, scorch: 0.0 }, banner: [0x8a4cb8, 0x4a68b8], web: 0.8, rubble: 0.5, stalag: 0, bones: 5, chains: 0.07, banners: 0.07,
  },
  cavern: {
    label: "Cavern", styleA: [0.28, 0.30, 0.42, 0.40], tint: [1.14, 0.92, 0.66], floorTint: [0.96, 0.90, 0.78],
    rim: 0x9be8a0, rimAmt: 0.30, shaft: 0xcdf7a8, mote: 0xb8ff9a, void: [0x050a06, 0x142414, 0x0d140e],
    decals: { crack: 0.09, blood: 0.02, moss: 0.10, scorch: 0.0 }, banner: [0x6c9a3e], web: 0.5, rubble: 1.0, stalag: 1.0, bones: 2, chains: 0.0, banners: 0.025,
  },
  fortress: {
    label: "Fortress", styleA: [0.04, 0.22, 0.06, 0.32], tint: [1.14, 1.0, 0.86], floorTint: [1.04, 1.0, 0.93],
    rim: 0xffb070, rimAmt: 0.30, shaft: 0xffd9a0, mote: 0xffe2b0, void: [0x0a0707, 0x2a1810, 0x160e0c],
    decals: { crack: 0.11, blood: 0.07, moss: 0.0, scorch: 0.06 }, banner: [0xc03040, 0xc09a2a, 0x2f5fc0], web: 0.2, rubble: 0.4, stalag: 0, bones: 1, chains: 0.08, banners: 0.12,
  },
  scifi: {
    label: "Sci-fi", styleA: [0.0, 0.0, 0.22, 0.25], tint: [1.0, 1.0, 1.0], floorTint: [1.0, 1.0, 1.0],
    rim: 0x37e0ff, rimAmt: 0.42, shaft: 0x7fe9ff, mote: 0x9ff4ff, void: [0x02060c, 0x0a2236, 0x0a1420],
    decals: { crack: 0.03, blood: 0.0, moss: 0.0, scorch: 0.05, hazard: 0.08 }, banner: [], web: 0, rubble: 0.15, stalag: 0, bones: 0, chains: 0, banners: 0, screens: 0.1,
  },
};

const _hash = (s) => { let h = 2166136261 >>> 0; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; } return h; };
function rngFrom(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** Pick the art style for a dungeon from its own data. */
export function deriveStyle(d) {
  if (!d) return "crypt";
  if (d.theme === "scifi") return "scifi";
  const tally = { cavern: 0, fortress: 0, crypt: 0 };
  let lava = 0;
  for (const fl of d.floors || []) {
    for (const t of Object.values(fl.tex || {})) {
      if (t === "cave" || t === "dirt" || t === "moss" || t === "sand") tally.cavern++;
      else if (t === "brick" || t === "cobble" || t === "marble" || t === "wood") tally.fortress++;
      else if (t === "flagstone") tally.crypt++;
    }
    for (const t of Object.values(fl.cells || {})) if ((t | 0) === 2) lava++;
  }
  const best = Object.entries(tally).sort((a, b) => b[1] - a[1])[0];
  if (best[1] >= 6) return best[0];
  const n = String(d.name || "").toLowerCase();
  if (/(crypt|tomb|bone|catacomb|grave|vault|sepulch|ossu|wight|lich|haunt)/.test(n)) return "crypt";
  if (/(cave|cavern|deep|warren|marsh|thorn|frost|sunken|drown|cellar|hollow|mine|grotto|swamp|bath)/.test(n)) return "cavern";
  if (/(forge|foundry|fort|keep|gauntlet|spire|bastion|sanctum|castle|citadel|throne|arena|colosseum)/.test(n) || lava > 8) return "fortress";
  return ["crypt", "cavern", "fortress"][(_hash(String(d.seed != null ? d.seed : n)) >>> 3) % 3];
}

/** Push a dungeon's art style into the shared ENV uniforms. Returns the style id. */
export function setEnvStyle(d) {
  const id = deriveStyle(d);
  const S = STYLES[id];
  ENV.styleA.value.set(...S.styleA);
  ENV.tint.value.setRGB(...S.tint);
  ENV.floorTint.value.setRGB(...S.floorTint);
  ENV.rimCol.value.setHex(S.rim); ENV.rimAmt.value = S.rimAmt;
  return id;
}

// ── vendored CC0 assets (see CREDITS.md): ambientCG photo PBR sets + PolyPizza props ──
const ROOT = new URL("../../assets/", import.meta.url).href;
const TEX_SCALE = { crypt: [3.2, 3.6], cavern: [4.0, 3.2], fortress: [2.8, 3.2], scifi: [3.5, 3.2] };
const TEX_GAIN = { crypt: [1.35, 1.3], cavern: [2.3, 1.7], fortress: [1.4, 1.9], scifi: [1.4, 1.35] };
const _setCache = new Map();
const _tl = new THREE.TextureLoader();
function loadTex(url, srgb, aniso) {
  return new Promise((res, rej) => _tl.load(url, (t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace; res(t);
  }, undefined, rej));
}
function loadSet(name, aniso) {
  if (!_setCache.has(name)) _setCache.set(name, Promise.all([loadTex(`${ROOT}tex/${name}_c.webp`, true, aniso), loadTex(`${ROOT}tex/${name}_n.webp`, false, aniso), loadTex(`${ROOT}tex/${name}_o.webp`, false, aniso)]).catch((e) => { _setCache.delete(name); throw e; }));
  return _setCache.get(name);
}
const PROP_DEFS = {   // file, height (world units), grounded
  barrel: ["barrel", 1.05], barrel2: ["barrel2", 1.0], crate: ["crate", 0.95], cage: ["cage", 1.5], rockmoss: ["rockmoss", 0.9],
  bone: ["bone", 0.22], sbarrel: ["sbarrel", 1.15], scrate: ["scrate", 0.95],
};
const _propCache = new Map();
function loadProp(key) {
  if (!_propCache.has(key)) {
    const [file, h] = PROP_DEFS[key];
    _propCache.set(key, new Promise((res) => new GLTFLoader().load(`${ROOT}props/df16/${file}.glb`, (g) => {
      const root = g.scene; stripLights(root);
      root.traverse((o) => { if (o.isMesh && o.material) { o.material.side = THREE.FrontSide; if (o.material.map) o.material.map.anisotropy = 4; } });
      let b = new THREE.Box3().setFromObject(root), sz = b.getSize(new THREE.Vector3());
      const k = h / Math.max(0.001, sz.y); root.scale.multiplyScalar(k);
      b = new THREE.Box3().setFromObject(root); const c = b.getCenter(new THREE.Vector3());
      root.position.set(-c.x, -b.min.y, -c.z);
      const wrap = new THREE.Group(); wrap.add(root); wrap.updateMatrixWorld(true);
      res(wrap);
    }, undefined, (e) => { console.warn("[env_art] prop failed:", key, e); res(null); })));
  }
  return _propCache.get(key);
}
const STYLE_PROPS = { crypt: { barrel: 8, crate: 5, cage: 2, bone: 10 }, cavern: { rockmoss: 12, barrel2: 3, bone: 6 }, fortress: { barrel2: 9, crate: 7, barrel: 3 }, scifi: { sbarrel: 7, scrate: 8 } };

// ── tiny canvas texture factory ──────────────────────────────────────────────
const _texCache = new Map();
function ctex(key, w, h, draw, srgb = true) {
  if (_texCache.has(key)) return _texCache.get(key);
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  draw(c.getContext("2d"), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
  _texCache.set(key, t);
  return t;
}
const radial = (g, w, h, stops) => { const r = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); for (const [o, c] of stops) r.addColorStop(o, c); g.fillStyle = r; g.fillRect(0, 0, w, h); };

const TEX = {
  glow: () => ctex("glow", 128, 128, (g, w, h) => radial(g, w, h, [[0, "rgba(255,255,255,1)"], [0.25, "rgba(255,255,255,.55)"], [0.6, "rgba(255,255,255,.14)"], [1, "rgba(255,255,255,0)"]])),
  dot: () => ctex("dot", 32, 32, (g, w, h) => radial(g, w, h, [[0, "rgba(255,255,255,1)"], [0.5, "rgba(255,255,255,.35)"], [1, "rgba(255,255,255,0)"]])),
  crack: () => ctex("crack", 256, 256, (g) => {
    g.strokeStyle = "rgba(8,6,8,.92)"; g.lineCap = "round";
    const r = rngFrom(11);
    const branch = (x, y, a, len, wd, depth) => {
      if (depth > 4 || len < 8) return;
      g.lineWidth = wd; g.beginPath(); g.moveTo(x, y);
      let px = x, py = y;
      for (let i = 0; i < 5; i++) { a += (r() - 0.5) * 0.9; px += Math.cos(a) * len / 5; py += Math.sin(a) * len / 5; g.lineTo(px, py); }
      g.stroke();
      branch(px, py, a + 0.5 + r() * 0.4, len * 0.62, wd * 0.7, depth + 1);
      if (r() < 0.7) branch((x + px) / 2, (y + py) / 2, a - 0.6 - r() * 0.5, len * 0.55, wd * 0.65, depth + 1);
    };
    branch(128, 128, 0.3, 90, 5, 0); branch(128, 128, 3.5, 80, 4.5, 0);
  }),
  blood: () => ctex("blood", 256, 256, (g) => {
    const r = rngFrom(23);
    for (let i = 0; i < 38; i++) {
      const a = r() * 6.28, d = Math.pow(r(), 1.6) * 95, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, s = (1 - d / 110) * (3 + r() * 16) + 1.5;
      g.fillStyle = `rgba(${70 + r() * 30 | 0},${r() * 8 | 0},${8 + r() * 10 | 0},${0.55 + r() * 0.4})`;
      g.beginPath(); g.ellipse(x, y, s * (1 + r() * 0.8), s, a, 0, 6.28); g.fill();
    }
    g.fillStyle = "rgba(78,4,8,.85)"; g.beginPath(); g.ellipse(128, 128, 26, 20, 0.5, 0, 6.28); g.fill();
  }),
  moss: () => ctex("moss", 256, 256, (g) => {
    const r = rngFrom(37);
    for (let i = 0; i < 90; i++) {
      const a = r() * 6.28, d = Math.pow(r(), 0.8) * 100, x = 128 + Math.cos(a) * d, y = 128 + Math.sin(a) * d, s = (1 - d / 125) * (6 + r() * 18) + 2;
      g.fillStyle = `rgba(${30 + r() * 30 | 0},${62 + r() * 50 | 0},${18 + r() * 20 | 0},${0.22 + r() * 0.4})`;
      g.beginPath(); g.arc(x, y, s, 0, 6.28); g.fill();
    }
  }),
  scorch: () => ctex("scorch", 256, 256, (g, w, h) => radial(g, w, h, [[0, "rgba(6,5,5,.88)"], [0.4, "rgba(10,8,8,.62)"], [0.75, "rgba(14,10,10,.2)"], [1, "rgba(0,0,0,0)"]])),
  hazard: () => ctex("hazard", 256, 64, (g, w, h) => {
    g.fillStyle = "rgba(20,20,22,.78)"; g.fillRect(0, 0, w, h);
    g.save(); g.beginPath(); g.rect(6, 6, w - 12, h - 12); g.clip();
    g.fillStyle = "rgba(235,185,20,.82)";
    for (let x = -h; x < w + h; x += 44) { g.beginPath(); g.moveTo(x, h); g.lineTo(x + 22, h); g.lineTo(x + 22 + h, 0); g.lineTo(x + h, 0); g.fill(); }
    g.restore();
  }),
  shaft: () => ctex("shaft", 64, 256, (g, w, h) => {
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, "rgba(255,255,255,.95)"); v.addColorStop(0.55, "rgba(255,255,255,.35)"); v.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = v; g.fillRect(0, 0, w, h);
    g.globalCompositeOperation = "destination-in";
    const hz = g.createLinearGradient(0, 0, w, 0); hz.addColorStop(0, "rgba(0,0,0,0)"); hz.addColorStop(0.5, "rgba(0,0,0,1)"); hz.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = hz; g.fillRect(0, 0, w, h);
  }),
  web: () => ctex("web", 128, 128, (g) => {
    g.strokeStyle = "rgba(225,228,235,.7)"; g.lineWidth = 1.2;
    const o = [0, 0];
    for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2; g.beginPath(); g.moveTo(o[0], o[1]); g.lineTo(Math.cos(a) * 160, Math.sin(a) * 160); g.stroke(); }
    for (let r = 18; r < 130; r += 17) { g.beginPath(); for (let i = 0; i <= 6; i++) { const a = (i / 6) * Math.PI / 2, rr = r * (1 + (i % 2 ? -0.1 : 0.04)); const x = Math.cos(a) * rr, y = Math.sin(a) * rr; i ? g.lineTo(x, y) : g.moveTo(x, y); } g.stroke(); }
  }),
  banner: (kind) => ctex("banner" + kind, 128, 256, (g, w, h) => {
    g.fillStyle = "#fff"; g.beginPath(); g.moveTo(4, 0); g.lineTo(w - 4, 0); g.lineTo(w - 4, h - 34); g.lineTo(w / 2, h - 8); g.lineTo(4, h - 34); g.closePath(); g.fill();
    g.globalCompositeOperation = "source-atop";
    const v = g.createLinearGradient(0, 0, 0, h); v.addColorStop(0, "rgba(0,0,0,.05)"); v.addColorStop(1, "rgba(0,0,0,.35)"); g.fillStyle = v; g.fillRect(0, 0, w, h);
    g.strokeStyle = "rgba(235,200,110,.75)"; g.lineWidth = 5; g.strokeRect(12, 10, w - 24, h - 56);
    g.fillStyle = "rgba(235,200,110,.8)";
    if (kind === 1) { g.beginPath(); g.arc(w / 2, 92, 26, 0, 6.28); g.fill(); g.fillStyle = "rgba(20,12,24,.9)"; g.fillRect(w / 2 - 14, 104, 28, 12); g.beginPath(); g.arc(w / 2 - 9, 88, 6, 0, 6.28); g.arc(w / 2 + 9, 88, 6, 0, 6.28); g.fill(); }
    else { g.beginPath(); g.moveTo(w / 2, 52); g.lineTo(w - 30, 112); g.lineTo(w - 30, 138); g.lineTo(w / 2, 90); g.lineTo(30, 138); g.lineTo(30, 112); g.closePath(); g.fill(); g.fillRect(w / 2 - 6, 130, 12, 50); }
    g.globalCompositeOperation = "destination-out";           // moth-eaten edge
    const r = rngFrom(5 + kind); for (let i = 0; i < 14; i++) { g.beginPath(); g.arc(r() < 0.5 ? 6 : w - 6, r() * (h - 40), 3 + r() * 6, 0, 6.28); g.fill(); }
  }),
  screen: () => ctex("screen", 128, 72, (g, w, h) => {
    g.fillStyle = "#031018"; g.fillRect(0, 0, w, h);
    g.strokeStyle = "#7fe9ff"; g.lineWidth = 2; g.strokeRect(3, 3, w - 6, h - 6);
    const r = rngFrom(71);
    for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(127,233,255,${0.45 + r() * 0.5})`; g.fillRect(10, 10 + i * 8, 10 + r() * (w - 40), 4); }
    g.beginPath(); g.moveTo(8, h - 14); for (let x = 8; x < w - 8; x += 6) g.lineTo(x, h - 14 - r() * 14); g.stroke();
  }),
};

// ── baked contact AO: cell-distance field -> DataTexture the floor shaders sample ──
function buildAO(d, f, CELL) {
  const fl = d.floors[f];
  let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
  const keys = Object.keys(fl.cells);
  if (!keys.length) return null;
  for (const k of keys) { const [x, z] = k.split(",").map(Number); x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  x0 -= 1; z0 -= 1; x1 += 1; z1 += 1;
  const W = x1 - x0 + 1, H = z1 - z0 + 1, S = 4;                       // 4 texels per cell
  const tw = Math.min(W * S, 512), th = Math.min(H * S, 512);
  const has = (cx, cz) => fl.cells[cx + "," + cz] != null;
  const data = new Uint8Array(tw * th);
  for (let ty = 0; ty < th; ty++) {
    const wz = z0 + (ty + 0.5) / th * H;
    for (let tx = 0; tx < tw; tx++) {
      const wx = x0 + (tx + 0.5) / tw * W;
      const cx = Math.floor(wx), cz = Math.floor(wz);
      let dmin = 2;                                                      // distance (cells) to the nearest void cell
      if (!has(cx, cz)) dmin = 0;
      else for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (has(cx + dx, cz + dz)) continue;
        const nx = Math.max(cx + dx - wx, 0, wx - (cx + dx + 1)), nz = Math.max(cz + dz - wz, 0, wz - (cz + dz + 1));
        dmin = Math.min(dmin, Math.hypot(nx, nz));
      }
      const t = Math.min(1, dmin / 0.85);                                // within ~0.85 cell of a wall
      data[ty * tw + tx] = Math.round((0.38 + 0.62 * (t * t * (3 - 2 * t))) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, tw, th, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = tex.magFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.needsUpdate = true;
  return { tex, org: new THREE.Vector2(x0 * CELL, z0 * CELL), size: new THREE.Vector2(W * CELL, H * CELL) };
}

/** Shared AO uniforms (live in ENV so assets.js shaders can read them). */
export const AO = { tex: ENV.aoTex, org: ENV.aoOrg, size: ENV.aoSize };

const _tier = (g) => {
  const s = g.settings || {}, aq = (g._aq && g._aq.step) || 0;
  if (s.quality === "low" || aq >= 4) return 0;
  if (s.quality === "med" || aq >= 2) return 1;
  return 2;
};

// ════════════════════════════════════════════════════════════════════════════
export class Dressing {
  /** @param esc the Escape renderer (reads esc.d, esc.g, esc.kit, esc.lightPool, esc.wallSets) */
  constructor(esc, D, CELL, FLOOR_H) {
    this.esc = esc; this.D = D; this.CELL = CELL; this.FLOOR_H = FLOOR_H;
    this.g = esc.g; this.d = esc.d;
    this.styleId = setEnvStyle(this.d);
    this.S = STYLES[this.styleId];
    this.floors = [];            // per-floor { wall:[...], pools, halos, shafts, embers, ao }
    this._lit = false;
    this._tier = -1;
    this._m4 = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._p = new THREE.Vector3(); this._s = new THREE.Vector3();
    this._y = new THREE.Vector3(0, 1, 0);
    this.sky = null; this.motes = null; this._aoFloor = -1;
    // topY of the kit floor tile
    this.topY = 0.2;
    try { esc.kit.floor.scene.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(esc.kit.floor.scene); if (isFinite(b.max.y)) this.topY = b.max.y; } catch (_) { /* default */ }
    this._buildGlobal();
    // photo PBR sets: procedural look stays until they load (and on Low quality)
    this._texReady = { w: false, f: false }; ENV.texW.value = ENV.texF.value = 0; this._texAmt = 0;
    const sc = TEX_SCALE[this.styleId] || [3, 3]; ENV.texScale.value.set(sc[0], sc[1]); const tg = TEX_GAIN[this.styleId] || [1.3, 1.3]; ENV.texGain.value.set(tg[0], tg[1]);
    const lowQ = (this.g.settings && this.g.settings.quality) === "low";
    const an = Math.min(8, (this.g.renderer.capabilities.getMaxAnisotropy && this.g.renderer.capabilities.getMaxAnisotropy()) || 4);
    if (!lowQ) {
      loadSet(this.styleId + "_wall", an).then(([c, n, o]) => { ENV.twC.value = c; ENV.twN.value = n; ENV.twO.value = o; this._texReady.w = true; }).catch((e) => console.warn("[env_art] wall textures failed, keeping procedural", e));
      loadSet(this.styleId + "_floor", an).then(([c, n, o]) => { ENV.tfC.value = c; ENV.tfN.value = n; ENV.tfO.value = o; this._texReady.f = true; }).catch((e) => console.warn("[env_art] floor textures failed, keeping procedural", e));
    }
    // props (awaited by Escape.enter before the floors are built)
    this.props = {};
    this.ready = Promise.all(Object.keys(STYLE_PROPS[this.styleId] || {}).map((k) => loadProp(k).then((t) => { if (t) this.props[k] = t; })));
  }

  // ── sky / void dome + motes (global, follow the camera/player) ──────────────
  _buildGlobal() {
    const S = this.S, root = this.esc.root;
    const c = (h) => new THREE.Color(h);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { uTop: { value: c(S.void[1]) }, uHor: { value: c(S.void[2]) }, uBot: { value: c(S.void[0]) }, uTime: ENV.time, uStar: { value: this.styleId === "cavern" ? 0.0 : 1.0 } },
      vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `varying vec3 vDir; uniform vec3 uTop, uHor, uBot; uniform float uTime, uStar;
        float h21(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        void main(){
          vec3 d = normalize(vDir); float y = d.y;
          vec3 col = y > 0.0 ? mix(uHor, uTop, pow(y, 0.55)) : mix(uHor, uBot, pow(-y, 0.5));
          vec2 sp = vec2(atan(d.x, d.z) * 38.0, y * 70.0);
          float s = step(0.9965, h21(floor(sp))) * (0.5 + 0.5 * sin(uTime * 1.7 + h21(floor(sp)) * 40.0)) * smoothstep(0.02, 0.35, y);
          col += uStar * s * 0.55;
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(380, 20, 12), this.skyMat);
    this.sky.renderOrder = -1000; this.sky.frustumCulled = false;
    root.add(this.sky);

    // drifting motes (dust / spores / embers / data-motes)
    const n = (window.matchMedia && matchMedia("(pointer:coarse)").matches) ? 56 : 110;
    this._moteN = n; this._moteBox = new THREE.Vector3(34, 9, 34);
    const pos = new Float32Array(n * 3), seed = new Float32Array(n);
    const r = rngFrom(_hash("motes" + (this.d.name || "")));
    for (let i = 0; i < n; i++) { pos[i * 3] = (r() - 0.5) * this._moteBox.x; pos[i * 3 + 1] = r() * this._moteBox.y; pos[i * 3 + 2] = (r() - 0.5) * this._moteBox.z; seed[i] = r() * 6.28; }
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this._moteBase = pos.slice(); this._moteSeed = seed;
    this.motes = new THREE.Points(geo, new THREE.PointsMaterial({ map: TEX.dot(), color: S.mote, size: 0.16, sizeAttenuation: true, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.motes.frustumCulled = false;
    root.add(this.motes);
  }

  // ── per-floor dressing (called at the end of Escape._buildFloor) ─────────────
  buildFloor(f, group, segs, segData) {
    const D = this.D, d = this.d, CELL = this.CELL, S = this.S, fl = d.floors[f];
    const rng = rngFrom(_hash(`${this.styleId}|${d.seed}|${d.name}|${f}`));
    const entry = { f, group, wall: [], shafts: [], embers: null, pools: null, halos: [] };
    this.floors[f] = entry;
    const scifi = this.styleId === "scifi";
    const m4 = this._m4, q = this._q, p = this._p, s3 = this._s, up = this._y;
    const occupied = new Set(fl.objects.map((o) => o.x + "," + o.z));
    const flat = [];                       // plain floor cells (decals / rubble allowed)
    const lava = [];
    for (const [k, t] of Object.entries(fl.cells)) {
      const [x, z] = k.split(",").map(Number);
      if ((t | 0) === 2) lava.push([x, z]);
      else if ((t | 0) === 1 && D.cellHeight(d, f, x, z) === 0) flat.push([x, z]);
    }
    const walls = segs || [];
    const wallCells = new Map();           // cell -> [sides with a wall]
    for (const w of walls) { const k = w.x + "," + w.z; (wallCells.get(k) || wallCells.set(k, []).get(k)).push(w.side); }

    // baked contact AO
    entry.ao = buildAO(d, f, CELL);

    // ---- floor decals (instanced, one draw call per kind) ----
    const decalDefs = { ...S.decals };
    const mk = (kind, count, sMin, sMax, rough, yOff) => {
      if (count <= 0 || !flat.length) return;
      const tex = TEX[kind]();
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, depthWrite: false, roughness: rough, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat, count);
      inst.frustumCulled = false; inst.renderOrder = 1;
      let n = 0;
      for (let i = 0; i < count; i++) {
        const [cx, cz] = flat[(rng() * flat.length) | 0];
        const sc = sMin + rng() * (sMax - sMin);
        p.set(cx * CELL + CELL / 2 + (rng() - 0.5) * 3.2, this.topY + 0.02 + yOff + i * 0.0004, cz * CELL + CELL / 2 + (rng() - 0.5) * 3.2);
        q.setFromAxisAngle(up, rng() * 6.283); s3.set(sc, 1, sc);
        m4.compose(p, q, s3); inst.setMatrixAt(n++, m4);
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true;
      group.add(inst);
    };
    const nc = flat.length;
    const cap = (v) => Math.min(Math.round(nc * v), 80);
    mk("crack", cap(decalDefs.crack || 0), 1.6, 3.4, 0.9, 0);
    mk("blood", cap(decalDefs.blood || 0), 1.2, 2.6, 0.32, 0.004);
    mk("moss", cap(decalDefs.moss || 0), 1.8, 3.6, 1.0, 0.008);
    mk("scorch", cap(decalDefs.scorch || 0), 2.0, 3.8, 0.95, 0.012);
    if (decalDefs.hazard) {                              // sci-fi: hazard bars laid across floor cells
      const count = cap(decalDefs.hazard);
      const mat = new THREE.MeshStandardMaterial({ map: TEX.hazard(), transparent: true, depthWrite: false, roughness: 0.5, metalness: 0.2, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(2.6, 0.65).rotateX(-Math.PI / 2), mat, count);
      inst.frustumCulled = false; inst.renderOrder = 1; let n = 0;
      for (let i = 0; i < count && flat.length; i++) {
        const [cx, cz] = flat[(rng() * flat.length) | 0];
        p.set(cx * CELL + CELL / 2, this.topY + 0.03, cz * CELL + CELL / 2); q.setFromAxisAngle(up, (rng() < 0.5 ? 0 : Math.PI / 2)); s3.set(1, 1, 1);
        m4.compose(p, q, s3); inst.setMatrixAt(n++, m4);
      }
      inst.count = n; inst.instanceMatrix.needsUpdate = true; group.add(inst);
    }

    // ---- rubble + stalagmites (instanced, hug the walls) ----
    const nearWall = flat.filter(([x, z]) => wallCells.has(x + "," + z) && !occupied.has(x + "," + z));
    const rubbleN = Math.min(Math.round(nearWall.length * 1.6 * S.rubble), 70);
    if (rubbleN > 0 && nearWall.length) {
      const geo = new THREE.IcosahedronGeometry(0.5, 0);
      const mat = new THREE.MeshStandardMaterial({ color: scifi ? 0x59626c : 0x77716a, roughness: 0.95, flatShading: true, metalness: scifi ? 0.3 : 0 });
      const inst = new THREE.InstancedMesh(geo, mat, rubbleN); inst.frustumCulled = false;
      const col = new THREE.Color();
      for (let i = 0; i < rubbleN; i++) {
        const [cx, cz] = nearWall[(rng() * nearWall.length) | 0];
        const sides = wallCells.get(cx + "," + cz), side = sides[(rng() * sides.length) | 0], dir = D.DIRS[side];
        const sc = 0.12 + rng() * rng() * 0.5;
        p.set(cx * CELL + CELL / 2 + dir.dx * (1.2 + rng() * 0.6) + dir.dz * (rng() - 0.5) * 3, this.topY + sc * 0.28, cz * CELL + CELL / 2 + dir.dz * (1.2 + rng() * 0.6) + dir.dx * (rng() - 0.5) * 3);
        q.setFromEuler(new THREE.Euler(rng() * 3, rng() * 6, rng() * 3)); s3.set(sc * (0.8 + rng() * 0.8), sc * (0.6 + rng() * 0.5), sc * (0.8 + rng() * 0.8));
        m4.compose(p, q, s3); inst.setMatrixAt(i, m4);
        const t = 0.55 + rng() * 0.5; col.setRGB(t, t * 0.97, t * 0.93); inst.setColorAt(i, col);
      }
      inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      group.add(inst);
    }
    if (S.stalag > 0 && nearWall.length) {                // cavern: stalagmite clusters
      const n = Math.min(Math.round(nearWall.length * 0.5 * S.stalag), 28);
      const geo = new THREE.ConeGeometry(0.28, 1.0, 6, 1).translate(0, 0.5, 0);
      const mat = new THREE.MeshStandardMaterial({ color: 0x6d675c, roughness: 0.9, flatShading: true });
      const inst = new THREE.InstancedMesh(geo, mat, n * 3); inst.frustumCulled = false; let k = 0;
      for (let i = 0; i < n; i++) {
        const [cx, cz] = nearWall[(rng() * nearWall.length) | 0];
        const sides = wallCells.get(cx + "," + cz), dir = D.DIRS[sides[(rng() * sides.length) | 0]];
        const bx = cx * CELL + CELL / 2 + dir.dx * 1.55, bz = cz * CELL + CELL / 2 + dir.dz * 1.55;
        for (let j = 0; j < 3; j++) {
          const h = 0.5 + rng() * 1.5, w = 0.5 + rng() * 0.7;
          p.set(bx + (rng() - 0.5) * 0.9, this.topY - 0.02, bz + (rng() - 0.5) * 0.9); q.setFromAxisAngle(up, rng() * 6); s3.set(w, h, w);
          m4.compose(p, q, s3); inst.setMatrixAt(k++, m4);
        }
      }
      inst.count = k; inst.instanceMatrix.needsUpdate = true; group.add(inst);
    }
    // bone piles (reuse the breakable-prop model; few, so no instancing needed)
    if (S.bones > 0 && nearWall.length) {
      const bones = makeProp("bones", "fantasy");
      for (let i = 0; i < S.bones; i++) {
        const [cx, cz] = nearWall[(rng() * nearWall.length) | 0];
        if (occupied.has(cx + "," + cz)) continue;
        const sides = wallCells.get(cx + "," + cz), dir = D.DIRS[sides[(rng() * sides.length) | 0]];
        const b = bones.clone(); b.scale.setScalar(1.15 + rng() * 0.5);
        b.position.set(cx * CELL + CELL / 2 + dir.dx * 1.2 + dir.dz * (rng() - 0.5) * 2, this.topY - 0.01, cz * CELL + CELL / 2 + dir.dz * 1.2 + dir.dx * (rng() - 0.5) * 2);
        b.rotation.y = rng() * 6.28; group.add(b);
      }
    }

    // ---- CC0 GLB props (instanced; hug walls in rooms >= 3 wide so they never plug a corridor) ----
    {
      const spots = nearWall.filter(([x, z]) => wallCells.get(x + "," + z).some((sd) => {
        const dr = D.DIRS[sd]; const ox = x - dr.dx, oz = z - dr.dz;
        return fl.cells[ox + "," + oz] != null && fl.cells[(ox - dr.dx) + "," + (oz - dr.dz)] != null;
      }));
      const want = STYLE_PROPS[this.styleId] || {};
      const rp = rngFrom(_hash(`props|${d.seed}|${d.name}|${f}`));
      for (const [key, perThousand] of Object.entries(want)) {
        const tpl = this.props[key]; if (!tpl || !spots.length) continue;
        const n = Math.max(key === "bone" ? 2 : 1, Math.min(Math.round(spots.length * perThousand / 60), perThousand * 2));
        const inst = makeInstanced(tpl, n * 2); let k = 0;
        for (let i = 0; i < n; i++) {
          const [cx, cz] = spots[(rp() * spots.length) | 0];
          const sides = wallCells.get(cx + "," + cz).filter((sd) => { const dr = D.DIRS[sd]; return fl.cells[(cx - dr.dx) + "," + (cz - dr.dz)] != null; });
          if (!sides.length) continue;
          const dr = D.DIRS[sides[(rp() * sides.length) | 0]];
          const along = (rp() - 0.5) * 2.4, off = key === "bone" ? 0.9 + rp() * 0.8 : 1.15 + rp() * 0.15;
          const px = cx * CELL + CELL / 2 + dr.dx * off + dr.dz * along, pz = cz * CELL + CELL / 2 + dr.dz * off + dr.dx * along;
          const yaw = rp() * 6.283, sc = 0.9 + rp() * 0.25;
          p.set(px, this.topY, pz); q.setFromAxisAngle(up, yaw); s3.set(sc, sc, sc); m4.compose(p, q, s3); inst.setMatrixAt(k++, m4);
          if ((key === "crate" || key === "scrate") && rp() < 0.4 && k < n * 2) {     // stack a second crate
            p.set(px + (rp() - 0.5) * 0.15, this.topY + 0.95 * sc, pz); q.setFromAxisAngle(up, rp() * 6.283); m4.compose(p, q, s3); inst.setMatrixAt(k++, m4);
          }
        }
        inst.setCount(k); inst.commit(); group.add(inst.group);
      }
    }

    // ---- wall dressing (follows the camera cutaway: scales with the wall segment) ----
    const IN = 0.22;                                  // distance off the wall face, into the room
    const addWall = (inst, segIdx, lx, ly, lz, sx, sy, extraYaw, geoTall) => {
      entry.wall.push({ inst, segIdx, lx, ly, lz, sx, sy, extraYaw: extraYaw || 0, idx: -1, last: -1, tall: geoTall || 0 });
    };
    const finishWall = (inst, items) => { items.forEach((it, i) => { it.idx = i; }); inst.count = items.length; };
    const wallPose = (seg, sd) => {                   // base pose of segment i's inward-facing plane
      const dir = D.DIRS[seg.side];
      return { x: sd.wx, z: sd.wz, inX: -dir.dx, inZ: -dir.dz, theta: Math.atan2(-dir.dx, -dir.dz) };
    };
    const pick = (prob, filter) => {
      const out = [];
      for (let i = 0; i < walls.length; i++) { if (rng() < prob && (!filter || filter(walls[i], i))) out.push(i); }
      return out;
    };
    // banners (+ rods)
    if (S.banners > 0 && S.banner.length) {
      const idxs = pick(S.banners).slice(0, 26);
      if (idxs.length) {
        const kind = this.styleId === "crypt" ? 1 : 0;
        const geo = new THREE.PlaneGeometry(1.15, 2.4, 1, 8).translate(0, -1.2, 0);
        const mat = new THREE.MeshStandardMaterial({ map: TEX.banner(kind), roughness: 0.92, alphaTest: 0.5, side: THREE.DoubleSide, emissive: 0x241a2a, emissiveMap: TEX.banner(kind) });
        mat.onBeforeCompile = (sh) => {
          sh.uniforms.uDfTime = ENV.time;
          sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nuniform float uDfTime;")
            .replace("#include <begin_vertex>", `#include <begin_vertex>
              float swF = clamp(-position.y / 2.4, 0.0, 1.0);
              transformed.z += sin(uDfTime * 1.4 + instanceMatrix[3].x * 0.6 + instanceMatrix[3].z * 0.8 + position.y * 2.4) * 0.055 * swF * swF;`);
        };
        mat.customProgramCacheKey = () => "df-banner";
        const inst = new THREE.InstancedMesh(geo, mat, idxs.length); inst.frustumCulled = false;
        const rod = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.035, 1.35, 6).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x2a2622, roughness: 0.5, metalness: 0.8 }), idxs.length);
        rod.frustumCulled = false;
        const col = new THREE.Color();
        const items = [], ritems = [];
        idxs.forEach((si, i) => {
          col.setHex(S.banner[(rng() * S.banner.length) | 0]); inst.setColorAt(i, col);
          items.push(addWall(inst, si, 0, 3.95, IN, 1, 1, 0));
          ritems.push(addWall(rod, si, 0, 3.97, IN + 0.02, 1, 1, 0));
        });
        entry.wall.filter((w) => w.inst === inst).forEach((w, i) => { w.idx = i; });
        entry.wall.filter((w) => w.inst === rod).forEach((w, i) => { w.idx = i; });
        inst.count = rod.count = idxs.length;
        if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        group.add(inst, rod);
      }
    }
    // hanging chains
    if (S.chains > 0) {
      const idxs = pick(S.chains).slice(0, 20);
      if (idxs.length) {
        const links = [];
        for (let i = 0; i < 17; i++) { const t = new THREE.TorusGeometry(0.07, 0.019, 5, 8); if (i % 2) t.rotateY(Math.PI / 2); t.translate(0, -i * 0.115, 0); links.push(t); }
        const geo = mergeGeometries(links);
        const inst = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ color: 0x3a3733, roughness: 0.45, metalness: 0.9 }), idxs.length * 2); inst.frustumCulled = false;
        let n = 0;
        idxs.forEach((si) => { for (const ox of [-0.32, 0.32]) { addWall(inst, si, ox, 4.15 - rng() * 0.5, IN + 0.05, 1, 1, 0); } });
        entry.wall.filter((w) => w.inst === inst).forEach((w, i) => { w.idx = i; n++; });
        inst.count = n; group.add(inst);
      }
    }
    // sci-fi wall screens
    if (S.screens) {
      const idxs = pick(S.screens).slice(0, 22);
      if (idxs.length) {
        const mat = new THREE.MeshStandardMaterial({ color: 0x0a1218, emissive: 0xffffff, emissiveMap: TEX.screen(), emissiveIntensity: 1.5, roughness: 0.4, metalness: 0.4 });
        const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.7, 0.96), mat, idxs.length); inst.frustumCulled = false;
        const col = new THREE.Color(); const cols = [0x7fe9ff, 0xff7fb8, 0x8dff9a];
        idxs.forEach((si, i) => { col.setHex(cols[(rng() * 3) | 0]); inst.setColorAt(i, col); addWall(inst, si, (rng() - 0.5) * 1.2, 2.1 + rng() * 0.5, IN - 0.03, 1, 1, 0); });
        entry.wall.filter((w) => w.inst === inst).forEach((w, i) => { w.idx = i; });
        inst.count = idxs.length; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
        // emissive tint = instance colour: material.emissive stays white and the map is multiplied by colour via the instanceColor path
        mat.color.set(0xffffff); group.add(inst);
      }
    }
    // cobwebs in the top corners of rooms
    if (S.web > 0) {
      const corner = [];
      for (const [k, sides] of wallCells) {
        const [cx, cz] = k.split(",").map(Number);
        for (const a of sides) for (const b of sides) if (a < b && (b - a) % 2 === 1 && rng() < 0.55 * S.web) {
          const si = walls.findIndex((w) => w.x === cx && w.z === cz && w.side === a);
          if (si >= 0) corner.push({ cx, cz, da: D.DIRS[a], db: D.DIRS[b], si });
        }
      }
      const list = corner.slice(0, 18);
      if (list.length) {
        const mat = new THREE.MeshBasicMaterial({ map: TEX.web(), transparent: true, depthWrite: false, side: THREE.DoubleSide, opacity: 0.85 });
        const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.7, 1.7).translate(0.85, -0.85, 0), mat, list.length); inst.frustumCulled = false;
        list.forEach((c, i) => {
          // diagonal plane across the corner, hanging from the ceiling line
          const ix = -(c.da.dx + c.db.dx), iz = -(c.da.dz + c.db.dz);
          const cxw = c.cx * CELL + CELL / 2 + (c.da.dx + c.db.dx) * (CELL / 2 - 0.2), czw = c.cz * CELL + CELL / 2 + (c.da.dz + c.db.dz) * (CELL / 2 - 0.2);
          p.set(cxw, 4.3, czw); q.setFromAxisAngle(up, Math.atan2(ix, iz) + Math.PI / 2 + (rng() - 0.5) * 0.2); s3.set(0.8 + rng() * 0.5, 0.8 + rng() * 0.5, 1);
          m4.compose(p, q, s3); inst.setMatrixAt(i, m4);
          entry.wall.push({ inst, segIdx: c.si, raw: m4.clone(), idx: i, last: -1 });   // raw matrix: scaled about y=0 on cutaway
        });
        inst.count = list.length; inst.instanceMatrix.needsUpdate = true; group.add(inst);
      }
    }
    // segment-anchored instances need their pose written once (and again on cutaway)
    entry._wallPose = (w, cur) => {
      const seg = walls[w.segIdx], sd = segData[w.segIdx];
      if (!seg || !sd) return;
      if (w.raw) { m4.copy(w.raw); const e = m4.elements; e[1] *= 1; m4.premultiply(this._scaleY(cur)); w.inst.setMatrixAt(w.idx, m4); return; }
      const wp = wallPose(seg, sd);
      q.setFromAxisAngle(up, wp.theta);
      // base: T(wall point) * Ry(theta) * S(1,cur,1) * T(lx, ly, lz) * S(sx, sy, 1)
      p.set(wp.x, 0, wp.z); s3.set(1, cur, 1);
      const base = this._m2.compose(p, q, s3);
      const loc = this._m3.makeTranslation(w.lx, w.ly, w.lz);
      m4.multiplyMatrices(base, loc);
      if (w.sx !== 1 || w.sy !== 1) m4.scale(s3.set(w.sx, w.sy, 1));
      w.inst.setMatrixAt(w.idx, m4);
    };
    this._m2 = this._m2 || new THREE.Matrix4(); this._m3 = this._m3 || new THREE.Matrix4();
    for (const w of entry.wall) { entry._wallPose(w, 1); w.last = 1; w.inst.instanceMatrix.needsUpdate = true; }

    // ---- light shafts ("god rays") — roomy cells only ----
    if (!scifi || true) {
      const roomy = flat.filter(([x, z]) => !occupied.has(x + "," + z) && [-1, 0, 1].every((dx) => [-1, 0, 1].every((dz) => fl.cells[(x + dx) + "," + (z + dz)] != null)));
      const want = Math.min(this.styleId === "scifi" ? 2 : 5, Math.floor(roomy.length / 9));
      const taken = [];
      for (let tries = 0; tries < 60 && entry.shafts.length < want && roomy.length; tries++) {
        const [cx, cz] = roomy[(rng() * roomy.length) | 0];
        if (taken.some(([a, b]) => Math.hypot(a - cx, b - cz) < 6)) continue;
        taken.push([cx, cz]);
        const grp = new THREE.Group();
        const mat = new THREE.MeshBasicMaterial({ map: TEX.shaft(), color: S.shaft, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: true });
        for (let k = 0; k < 2; k++) {
          const pl = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 5.4).translate(0, 2.7, 0), mat);
          pl.rotation.y = k * Math.PI / 2 + rng(); grp.add(pl);
        }
        grp.position.set(cx * CELL + CELL / 2, this.topY, cz * CELL + CELL / 2);
        grp.rotation.z = 0.2; grp.rotation.x = 0.12;
        grp.userData = { mat, phase: rng() * 6.28, base: 0.1 + rng() * 0.07 };
        group.add(grp); entry.shafts.push(grp);
      }
    }

    // ---- lava glow + rising embers ----
    if (lava.length) {
      const pm = new THREE.MeshBasicMaterial({ map: TEX.glow(), color: 0xff5a1a, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pm, Math.min(lava.length, 120));
      inst.frustumCulled = false; let n = 0;
      for (const [cx, cz] of lava.slice(0, 120)) { p.set(cx * CELL + CELL / 2, this.topY + 0.28, cz * CELL + CELL / 2); q.identity(); s3.set(8.5, 1, 8.5); m4.compose(p, q, s3); inst.setMatrixAt(n++, m4); }
      inst.count = n; inst.instanceMatrix.needsUpdate = true; group.add(inst); entry.lavaGlow = inst;
      const en = Math.min(70, lava.length * 6);
      const ep = new Float32Array(en * 3), es = new Float32Array(en);
      for (let i = 0; i < en; i++) { const [cx, cz] = lava[(rng() * lava.length) | 0]; ep[i * 3] = cx * CELL + CELL / 2 + (rng() - 0.5) * CELL; ep[i * 3 + 1] = rng() * 6; ep[i * 3 + 2] = cz * CELL + CELL / 2 + (rng() - 0.5) * CELL; es[i] = 0.4 + rng() * 0.9; }
      const eg = new THREE.BufferGeometry(); eg.setAttribute("position", new THREE.BufferAttribute(ep, 3));
      const pts = new THREE.Points(eg, new THREE.PointsMaterial({ map: TEX.dot(), color: 0xff9a3a, size: 0.2, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }));
      pts.frustumCulled = false; group.add(pts);
      entry.embers = { pts, pos: ep, speed: es, n: en, base: ep.slice() };
    }
    return entry;
  }

  _scaleY(cur) { return (this._sy = this._sy || new THREE.Matrix4()).makeScale(1, cur, 1); }

  // torch pools + halos for every registered light source (built lazily on the first update,
  // after _buildFloor has registered every object's light)
  _buildLights() {
    this._lit = true;
    const esc = this.esc, S = this.S, CELL = this.CELL;
    const m4 = this._m4, p = this._p, q = this._q, s3 = this._s;
    const byFloor = new Map();
    for (const L of esc.lightPool) { (byFloor.get(L.f) || byFloor.set(L.f, []).get(L.f)).push(L); }
    for (const [f, list] of byFloor) {
      const entry = this.floors[f]; if (!entry) continue;
      const group = entry.group;
      group.updateMatrixWorld(true);
      const pm = new THREE.MeshBasicMaterial({ map: TEX.glow(), color: 0xffffff, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending });
      const inst = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), pm, list.length);
      inst.frustumCulled = false; inst.renderOrder = 2;
      entry.poolInfo = [];
      list.forEach((L, i) => {
        L.grp.updateWorldMatrix(true, false);
        const wp = new THREE.Vector3().setFromMatrixPosition(L.grp.matrixWorld);
        group.worldToLocal(wp);
        const size = Math.max(5.5, Math.min(10, L.dist * 0.5));
        p.set(wp.x, wp.y + 0.06 + (i % 7) * 0.0005, wp.z); q.identity(); s3.set(size, 1, size);
        m4.compose(p, q, s3); inst.setMatrixAt(i, m4);
        inst.setColorAt(i, L.color);
        entry.poolInfo.push({ color: L.color, phase: (i * 1.713) % 6.28, k: Math.min(1, L.base / 14) });
        if (L.y >= 2.2) {                      // flame halo sprite
          const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: TEX.glow(), color: L.color, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
          spr.position.set(wp.x, wp.y + L.y + 0.1, wp.z); spr.scale.setScalar(2.3);
          spr.userData = { phase: (i * 2.31) % 6.28 };
          group.add(spr); entry.halos.push(spr);
        }
      });
      inst.instanceMatrix.needsUpdate = true; if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      group.add(inst); entry.pools = inst;
    }
  }

  // ── per frame ───────────────────────────────────────────────────────────────
  update(t, dt) {
    const esc = this.esc, me = esc.me && esc.me();
    if (!this._lit) this._buildLights();
    ENV.time.value = t;
    const tier = _tier(this.g);
    {   // fade the photo textures in once loaded (never on Low / auto-quality step >= 4)
      const target = tier > 0 ? 1 : 0;
      this._texAmt += (target - this._texAmt) * Math.min(1, dt * 3);
      ENV.texW.value = this._texReady.w ? this._texAmt : 0; ENV.texF.value = this._texReady.f ? this._texAmt : 0;
    }
    if (tier !== this._tier) {
      this._tier = tier;
      if (this.motes) this.motes.visible = tier > 0;
      this.motes.geometry.setDrawRange(0, tier === 1 ? this._moteN >> 1 : this._moteN);
    }
    const f = me ? me.f : 0, entry = this.floors[f];
    // baked AO follows the visible floor
    if (entry && entry.ao && this._aoFloor !== f) { this._aoFloor = f; AO.tex.value = entry.ao.tex; AO.org.value.copy(entry.ao.org); AO.size.value.copy(entry.ao.size); }
    // sky follows the camera
    const cam = this.g.camera.position;
    this.sky.position.copy(cam);
    // focus for the motes
    const fx = me ? me.x : cam.x, fz = me ? me.z : cam.z, fy = f * this.FLOOR_H;
    if (this.motes.visible) {
      const pos = this.motes.geometry.attributes.position.array, b = this._moteBase, bx = this._moteBox;
      for (let i = 0; i < this._moteN; i++) {
        const ph = this._moteSeed[i];
        let x = b[i * 3] + Math.sin(t * 0.21 + ph) * 1.4, y = (b[i * 3 + 1] + t * 0.22 * (0.5 + (ph % 1))) % bx.y, z = b[i * 3 + 2] + Math.cos(t * 0.17 + ph * 1.3) * 1.4;
        // wrap around the focus so the cloud always surrounds the player
        x = ((x - fx + bx.x * 0.5) % bx.x + bx.x) % bx.x - bx.x * 0.5 + fx;
        z = ((z - fz + bx.z * 0.5) % bx.z + bx.z) % bx.z - bx.z * 0.5 + fz;
        pos[i * 3] = x; pos[i * 3 + 1] = y + fy; pos[i * 3 + 2] = z;
      }
      this.motes.geometry.attributes.position.needsUpdate = true;
    }
    if (!entry) return;
    // wall dressing follows the camera cutaway
    const ws = esc.wallSets && esc.wallSets[f];
    if (ws && entry.wall.length) {
      const dirty = new Set();
      for (const w of entry.wall) {
        const cur = ws.cur[w.segIdx]; if (cur === undefined) continue;
        if (Math.abs(cur - w.last) < 0.004) continue;
        w.last = cur; entry._wallPose(w, cur); dirty.add(w.inst);
      }
      for (const i of dirty) i.instanceMatrix.needsUpdate = true;
    }
    // torch pools + halos flicker
    if (entry.pools) {
      const arr = entry.pools.instanceColor, c = this._c = this._c || new THREE.Color();
      for (let i = 0; i < entry.poolInfo.length; i++) {
        const P = entry.poolInfo[i];
        const fl = 0.8 + 0.12 * Math.sin(t * 9 + P.phase) + 0.07 * Math.sin(t * 23 + P.phase * 2.3);
        c.copy(P.color).multiplyScalar(fl * (0.55 + 0.45 * P.k));
        entry.pools.setColorAt(i, c);
      }
      arr.needsUpdate = true;
      for (const h of entry.halos) {
        h.visible = tier > 0;
        h.material.opacity = (0.42 + 0.14 * Math.sin(t * 9 + h.userData.phase) + 0.07 * Math.sin(t * 23 + h.userData.phase * 2.3));
      }
    }
    for (const sh of entry.shafts) {
      sh.visible = tier > 0;
      const u = sh.userData; u.mat.opacity = u.base * (0.8 + 0.2 * Math.sin(t * 0.5 + u.phase)) * (this.styleId === "scifi" ? 0.7 : 1);
    }
    if (entry.embers) {
      const E = entry.embers, pos = E.pos;
      E.pts.visible = tier > 0;
      if (E.pts.visible) {
        for (let i = 0; i < E.n; i++) {
          const y = (E.base[i * 3 + 1] + t * E.speed[i]) % 6.5;
          pos[i * 3 + 1] = this.topY + 0.3 + y;
          pos[i * 3] = E.base[i * 3] + Math.sin(t * 0.9 + i) * 0.5 * (y / 6);
          pos[i * 3 + 2] = E.base[i * 3 + 2] + Math.cos(t * 0.7 + i * 1.7) * 0.5 * (y / 6);
        }
        E.pts.geometry.attributes.position.needsUpdate = true;
        E.pts.material.opacity = 0.85;
      }
    }
    if (entry.lavaGlow) entry.lavaGlow.material.opacity = 0.45 + 0.12 * Math.sin(t * 2.1) + 0.05 * Math.sin(t * 5.3);
  }
}
