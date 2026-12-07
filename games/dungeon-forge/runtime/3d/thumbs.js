/**
 * Dungeon Forge — runtime/3d/thumbs.js
 * Offscreen thumbnail renderer. Renders a 3D model (enemy / NPC / prop) once to
 * a cached PNG data URL so the builder's picker palettes can show an IMAGE of
 * each option instead of a text name. One dedicated WebGL context, reused for
 * the life of the session; results cached by key (theme:kind:id).
 */
import * as THREE from "three";

export class Thumbnailer {
  constructor(size = 128) {
    this.size = size;
    this.canvas = document.createElement("canvas");
    this.canvas.width = this.canvas.height = size;
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true, preserveDrawingBuffer: true });
    this.renderer.setSize(size, size, false);
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x3a4056, 1.15));
    const key = new THREE.DirectionalLight(0xffffff, 1.6); key.position.set(3, 6, 5); this.scene.add(key);
    const fill = new THREE.DirectionalLight(0x99aaff, 0.5); fill.position.set(-4, 2, -4); this.scene.add(fill);
    this.cam = new THREE.PerspectiveCamera(30, 1, 0.02, 500);
    this.cache = new Map();
  }

  /** Render `obj` (added then removed; recentred + framed) to a PNG data URL. */
  render(obj) {
    const holder = new THREE.Group();
    holder.add(obj);
    obj.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(obj);
    if (!isFinite(box.min.x) || !isFinite(box.max.x)) return null;
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    obj.position.sub(center);                 // recentre model at the holder origin
    holder.rotation.y = -0.5;                 // 3/4 view
    this.scene.add(holder);
    const radius = Math.max(size.x, size.y, size.z, 0.001) * 0.5;
    const dist = (radius / Math.sin((this.cam.fov * Math.PI / 180) / 2)) * 1.18;
    this.cam.position.set(dist * 0.42, dist * 0.46, dist * 0.9);
    this.cam.lookAt(0, 0, 0);
    this.cam.updateMatrixWorld(true);
    let url = null;
    try { this.renderer.render(this.scene, this.cam); url = this.canvas.toDataURL("image/png"); }
    catch (e) { url = null; }
    this.scene.remove(holder);
    return url;
  }

  /** Cached lookup: `make()` builds the model only on first request for `key`. */
  get(key, make) {
    if (this.cache.has(key)) return this.cache.get(key);
    let url = null;
    try { const obj = make(); if (obj) url = this.render(obj); } catch (e) { url = null; }
    this.cache.set(key, url);
    return url;
  }

  dispose() { try { this.renderer.forceContextLoss(); this.renderer.dispose(); } catch (e) {} this.cache.clear(); }
}

/**
 * dungeonThumb(d, opts) — a top-down 2D "map card" of a dungeon's first floor,
 * drawn from its saved data (cells, edge walls, doors, spawn/exit/stairs,
 * enemies, chests). Returns a PNG data URL for the Play / Build browsers, so
 * every dungeon shows what it looks like instead of just a name. Pure canvas
 * (no WebGL context), cheap enough to run for the whole catalogue on idle.
 * opts: { w, h, floor, bossTypes:Set }  — all optional.
 */
export function dungeonThumb(d, opts = {}) {
  try {
    const W = opts.w || 320, H = opts.h || 176;
    const fi = Math.max(0, Math.min((d.floors || []).length - 1, opts.floor || 0));
    const fl = d.floors && d.floors[fi];
    if (!fl) return null;
    const scifi = d.theme === "scifi";
    const keys = Object.keys(fl.cells || {});
    if (!keys.length) return null;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    for (const k of keys) { const [x, z] = k.split(",").map(Number); if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z; }
    const gw = x1 - x0 + 1, gh = z1 - z0 + 1;
    const pad = 14;
    const s = Math.max(2, Math.floor(Math.min((W - pad * 2) / gw, (H - pad * 2) / gh) * 4) / 4);
    const ox = (W - gw * s) / 2, oy = (H - gh * s) / 2;
    const cx = (x) => ox + (x - x0) * s, cz = (z) => oy + (z1 - z) * s;   // +z is "up" like the in-game minimap
    const c = document.createElement("canvas"); c.width = W; c.height = H;
    const g = c.getContext("2d");
    // backdrop: deep vignette
    const bg = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, Math.max(W, H) * 0.7);
    bg.addColorStop(0, scifi ? "#0c1d26" : "#1d1410"); bg.addColorStop(1, "#07050a");
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    // faint grid
    g.strokeStyle = "rgba(255,255,255,.035)"; g.lineWidth = 1;
    for (let x = 0; x < W; x += 16) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, H); g.stroke(); }
    for (let y = 0; y < H; y += 16) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
    const FLOOR = scifi ? "#2a4a58" : "#5a4a3e", FLOOR2 = scifi ? "#335a6a" : "#6a5848";
    g.shadowColor = scifi ? "rgba(55,224,255,.35)" : "rgba(255,160,70,.30)"; g.shadowBlur = 8;
    for (const k of keys) {
      const [x, z] = k.split(",").map(Number); const t = fl.cells[k] | 0;
      g.fillStyle = t === 2 ? "#d4501c" : t === 3 ? "#2f6fae" : t === 4 ? "#8c93ad" : ((x + z) & 1 ? FLOOR : FLOOR2);
      g.fillRect(cx(x), cz(z), s + 0.4, s + 0.4);
    }
    g.shadowBlur = 0;
    // edge walls (key "x,z,s": s 0 = +z edge, 1 = +x edge)
    g.strokeStyle = scifi ? "#9fe8ff" : "#e9d7b6"; g.lineWidth = Math.max(1.5, s * 0.22); g.lineCap = "round";
    for (const k of Object.keys(fl.walls || {})) {
      const [x, z, side] = k.split(",").map(Number); const w = fl.walls[k];
      g.strokeStyle = w && w.door ? (w.locked ? "#ff5566" : "#e0b34a") : (scifi ? "#9fe8ff" : "#e9d7b6");
      g.beginPath();
      if (side === 0) { g.moveTo(cx(x), cz(z + 1)); g.lineTo(cx(x + 1), cz(z + 1)); }
      else { g.moveTo(cx(x + 1), cz(z)); g.lineTo(cx(x + 1), cz(z + 1)); }
      g.stroke();
    }
    const dot = (x, z, col, r, ring) => {
      const px = cx(x) + s / 2, pz = cz(z) + s / 2;
      g.fillStyle = col; g.beginPath(); g.arc(px, pz, r, 0, 6.2832); g.fill();
      if (ring) { g.strokeStyle = ring; g.lineWidth = 1.4; g.stroke(); }
    };
    const r0 = Math.max(1.8, Math.min(4.2, s * 0.34));
    for (const o of fl.objects || []) {
      switch (o.kind) {
        case "door": dot(o.x, o.z, o.locked ? "#ff5566" : "#e0b34a", r0 * 0.9); break;
        case "chest": dot(o.x, o.z, "#ffd769", r0 * 0.8); break;
        case "stairs": dot(o.x, o.z, "#4ac3ff", r0, "#d8f3ff"); break;
        case "enemy": dot(o.x, o.z, opts.bossTypes && opts.bossTypes.has(o.etype) ? "#ff3df0" : "#ff6a5a", opts.bossTypes && opts.bossTypes.has(o.etype) ? r0 * 1.35 : r0 * 0.8); break;
        default: break;
      }
    }
    for (const o of fl.objects || []) {
      if (o.kind === "spawn") dot(o.x, o.z, "#59ff9c", r0 * 1.2, "#eaffef");
      if (o.kind === "exit") dot(o.x, o.z, "#9d7bff", r0 * 1.3, "#efe7ff");
    }
    // bottom fade so card text stays legible when overlaid
    const fade = g.createLinearGradient(0, H * 0.55, 0, H);
    fade.addColorStop(0, "rgba(7,5,10,0)"); fade.addColorStop(1, "rgba(7,5,10,.78)");
    g.fillStyle = fade; g.fillRect(0, H * 0.55, W, H * 0.45);
    return c.toDataURL("image/png");
  } catch (e) { return null; }
}
