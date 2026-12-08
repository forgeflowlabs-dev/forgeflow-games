/**
 * Dungeon Forge — runtime/3d/thumbs.js
 * Offscreen thumbnail renderer. Renders a 3D model (enemy / NPC / prop) once to
 * a cached PNG data URL so the builder's picker palettes can show an IMAGE of
 * each option instead of a text name. One dedicated WebGL context, reused for
 * the life of the session; results cached by key (theme:kind:id).
 */
import * as THREE from "three";

const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);   // enemy table (bosses) for the map legend + stats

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
 * dungeonStats(d) — plain numbers for the picker's detail panel.
 * { floors, cells, enemies, bosses, keys, chests, traps, doors, locked, npcs, stairs }
 */
export function dungeonStats(d) {
  const st = { floors: (d.floors || []).length, cells: 0, enemies: 0, bosses: 0, keys: 0, chests: 0, traps: 0, doors: 0, locked: 0, npcs: 0, stairs: 0 };
  const bosses = bossSet(d);
  for (const fl of d.floors || []) {
    st.cells += Object.keys(fl.cells || {}).length;
    for (const o of fl.objects || []) {
      switch (o.kind) {
        case "enemy": st.enemies++; if (bosses.has(o.etype)) st.bosses++; break;
        case "key": st.keys++; break;
        case "chest": st.chests++; break;
        case "trap": st.traps++; break;
        case "door": st.doors++; if (o.locked) st.locked++; break;
        case "npc": st.npcs++; break;
        case "stairs": st.stairs++; break;
        default: break;
      }
    }
    for (const w of Object.values(fl.walls || {})) if (w && w.door) { st.doors++; if (w.locked) st.locked++; }
  }
  return st;
}
function bossSet(d) {
  try { return new Set(Object.entries(D.ENEMIES[d.theme] || {}).filter(([, v]) => v.boss).map(([k]) => k)); } catch (e) { return new Set(); }
}

// Per-style map palettes: dark parchment (crypt / cavern / fortress) and a blueprint (sci-fi).
const MAP_PAL = {
  crypt:    { bg: ["#2d2439", "#100c17"], gridc: "#cbbcf0", floorA: "#6c6283", floorB: "#766b8f", ink: "#e4dcf5", edge: "#0b0810", glow: "#8f7bff", label: "#cdbff0", paper: 0.05 },
  cavern:   { bg: ["#22301f", "#0a110a"], gridc: "#cfe8b0", floorA: "#667451", floorB: "#718059", ink: "#dcebc0", edge: "#070c07", glow: "#9be8a0", label: "#c4e0a4", paper: 0.05 },
  fortress: { bg: ["#38261b", "#130c08"], gridc: "#f2d9b0", floorA: "#8b6c4c", floorB: "#977656", ink: "#f4e2c0", edge: "#0e0805", glow: "#ffb070", label: "#f0d6a8", paper: 0.06 },
  scifi:    { bg: ["#0d3150", "#041321"], gridc: "#7fd8ff", floorA: "#1b5576", floorB: "#206285", ink: "#b8f2ff", edge: "#03101c", glow: "#37e0ff", label: "#9fe8ff", paper: 0.10 },
};
let _styleOf = null;
try { const EA = await import("./env_art.js" + V); _styleOf = EA.deriveStyle; } catch (e) { _styleOf = null; }
/** crypt | cavern | fortress | scifi for a dungeon (env_art's own classifier, with a safe fallback). */
export function dungeonStyle(d) {
  if (d && d.theme === "scifi") return "scifi";
  try { if (_styleOf) return _styleOf(d) || "crypt"; } catch (e) { /* fall through */ }
  return "crypt";
}

const _tcache = new Map();
const f1 = (n) => (Math.round(n * 10) / 10);

/**
 * dungeonThumb(d, opts) — a resolution-independent top-down MAP of one floor,
 * returned as an SVG data URL (vector: stays razor sharp at any size / DPR when
 * used as a CSS background or <img>; never raster-scaled). Rooms, edge walls,
 * doors (gold) / locked doors (red), keys, chests, traps, stairs, spawn, exit,
 * enemies + bosses, water / lava, per-style paper + ink (crypt / cavern /
 * fortress / sci-fi blueprint). Cached by opts.cacheKey when given.
 * opts: { w, h (viewBox, default 640x352), floor, bossTypes:Set, cacheKey, detail }
 */
export function dungeonThumb(d, opts = {}) {
  try {
    const W = opts.w || 640, H = opts.h || 352;
    const ck = opts.cacheKey ? `${opts.cacheKey}|${opts.floor || 0}|${W}x${H}|${opts.detail ? 1 : 0}` : null;
    if (ck && _tcache.has(ck)) return _tcache.get(ck);
    const fi = Math.max(0, Math.min((d.floors || []).length - 1, opts.floor || 0));
    const fl = d.floors && d.floors[fi];
    if (!fl) return null;
    const style = dungeonStyle(d), P = MAP_PAL[style] || MAP_PAL.crypt, scifi = style === "scifi";
    const bosses = opts.bossTypes || bossSet(d);
    const keys = Object.keys(fl.cells || {});
    if (!keys.length) return null;
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9;
    const cells = new Map();
    for (const k of keys) {
      const [x, z] = k.split(",").map(Number); if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
      cells.set(k, fl.cells[k] | 0);
    }
    const gw = x1 - x0 + 1, gh = z1 - z0 + 1;
    const pad = Math.round(Math.min(W, H) * 0.09);
    const s = Math.max(3, Math.min((W - pad * 2) / gw, (H - pad * 2) / gh));
    const ox = (W - gw * s) / 2, oy = (H - gh * s) / 2;
    const X = (x) => f1(ox + (x - x0) * s), Y = (z) => f1(oy + (z1 - z) * s);   // +z is "up", like the in-game minimap
    const lw = Math.max(1.6, s * 0.2);                                          // wall ink weight
    const r0 = Math.max(5.2, Math.min(13, s * 0.46));                            // icon radius
    const id = "m" + (Math.random() * 1e9 | 0).toString(36);

    // floor cells → horizontal runs (one path per cell type, a few hundred bytes per room row)
    const runs = { 1: [], 2: [], 3: [], 4: [] };
    for (let z = z0; z <= z1; z++) {
      let x = x0;
      while (x <= x1) {
        const t = cells.get(x + "," + z);
        if (t == null) { x++; continue; }
        let e = x; while (cells.get((e + 1) + "," + z) === t) e++;
        (runs[t] || runs[1]).push([x, z, e - x + 1]); x = e + 1;
      }
    }
    const runPath = (arr, inset = 0) => arr.map(([x, z, n]) => `M${f1(X(x) + inset)} ${f1(Y(z) + inset)}h${f1(n * s - inset * 2)}v${f1(s - inset * 2)}h${f1(-(n * s - inset * 2))}z`).join("");
    const allRuns = [].concat(runs[1], runs[2], runs[3], runs[4]);
    const allPath = runPath(allRuns, 0);

    // edge walls / doors, merged into long lines
    const hs = new Map(), vs = new Map(), doorsP = [], lockP = [];
    for (const k of Object.keys(fl.walls || {})) {
      const [x, z, side] = k.split(",").map(Number); const w = fl.walls[k];
      if (w && w.door) {
        const dx = side === 0 ? X(x) + s / 2 : X(x + 1), dy = side === 0 ? Y(z) : Y(z) + s / 2;   // s0 = the +z edge (top of the cell), s1 = the +x edge
        (w.locked ? lockP : doorsP).push(side === 0 ? { x: dx, y: dy, h: true } : { x: dx, y: dy, h: false });
        continue;
      }
      if (side === 0) { if (!hs.has(z)) hs.set(z, []); hs.get(z).push(x); }
      else { if (!vs.has(x)) vs.set(x, []); vs.get(x).push(z); }
    }
    let wallPath = "";
    for (const [z, xs] of hs) { xs.sort((a, b) => a - b); let a = xs[0], b = a; const flush = () => { wallPath += `M${X(a)} ${Y(z)}H${X(b + 1)}`; };
      for (let i = 1; i < xs.length; i++) { if (xs[i] === b + 1) b = xs[i]; else { flush(); a = b = xs[i]; } } flush(); }
    for (const [x, zs] of vs) { zs.sort((a, b) => a - b); let a = zs[0], b = a; const flush = () => { wallPath += `M${X(x + 1)} ${Y(a)}V${f1(Y(b) - s)}`; };
      for (let i = 1; i < zs.length; i++) { if (zs[i] === b + 1) b = zs[i]; else { flush(); a = b = zs[i]; } } flush(); }

    // ── svg ──
    const o = [];
    o.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice">`);
    o.push(`<defs>
<radialGradient id="${id}b" cx="50%" cy="46%" r="75%"><stop offset="0" stop-color="${P.bg[0]}"/><stop offset="1" stop-color="${P.bg[1]}"/></radialGradient>
<radialGradient id="${id}v" cx="50%" cy="50%" r="72%"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".62"/></radialGradient>
<radialGradient id="${id}g"><stop offset="0" stop-color="${P.glow}" stop-opacity=".55"/><stop offset="1" stop-color="${P.glow}" stop-opacity="0"/></radialGradient>
<radialGradient id="${id}t"><stop offset="0" stop-color="#ffd28a" stop-opacity=".9"/><stop offset="1" stop-color="#ff8a2a" stop-opacity="0"/></radialGradient>
<pattern id="${id}c" patternUnits="userSpaceOnUse" x="${f1(ox)}" y="${f1(oy)}" width="${f1(s * 2)}" height="${f1(s * 2)}"><rect width="${f1(s * 2)}" height="${f1(s * 2)}" fill="${P.floorA}"/><rect x="${f1(s)}" width="${f1(s)}" height="${f1(s)}" fill="${P.floorB}"/><rect y="${f1(s)}" width="${f1(s)}" height="${f1(s)}" fill="${P.floorB}"/></pattern>
<clipPath id="${id}f"><path d="${allPath}"/></clipPath>
</defs>`);
    o.push(`<rect width="${W}" height="${H}" fill="url(#${id}b)"/>`);
    // map-paper grid (every cell faint, every 4th stronger) aligned to the cells
    let gp = "", gM = "";
    const gx0 = Math.floor(-ox / s) - 1, gx1 = Math.ceil((W - ox) / s) + 1, gz0 = Math.floor(-oy / s) - 1, gz1 = Math.ceil((H - oy) / s) + 1;
    for (let i = gx0; i <= gx1; i++) (i % 4 === 0 ? (gM += `M${f1(ox + i * s)} 0V${H}`) : (gp += `M${f1(ox + i * s)} 0V${H}`));
    for (let j = gz0; j <= gz1; j++) (j % 4 === 0 ? (gM += `M0 ${f1(oy + j * s)}H${W}`) : (gp += `M0 ${f1(oy + j * s)}H${W}`));
    o.push(`<path d="${gp}" stroke="${P.gridc}" stroke-opacity="${scifi ? 0.09 : 0.04}" stroke-width="1" fill="none"/><path d="${gM}" stroke="${P.gridc}" stroke-opacity="${scifi ? 0.2 : 0.09}" stroke-width="1.2" fill="none"/>`);
    // drop shadow + wall-outline underlay, then the floor
    o.push(`<path d="${allPath}" fill="#000" fill-opacity=".45" transform="translate(${f1(s * 0.16)} ${f1(s * 0.22)})"/>`);
    o.push(`<path d="${allPath}" fill="${P.edge}" stroke="${P.ink}" stroke-width="${f1(lw * 2.1)}" stroke-linejoin="round"/>`);
    o.push(`<path d="${allPath}" fill="url(#${id}c)"/>`);
    if (runs[4].length) o.push(`<path d="${runPath(runs[4])}" fill="#fff" fill-opacity=".16"/><path d="${runPath(runs[4], s * 0.12)}" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="${f1(Math.max(1, s * 0.08))}"/>`);
    if (runs[3].length) o.push(`<path d="${runPath(runs[3])}" fill="#2b7bc4"/><path d="${runPath(runs[3])}" fill="#bfe6ff" fill-opacity=".2"/>`);
    if (runs[2].length) o.push(`<path d="${runPath(runs[2])}" fill="#e2501a"/><path d="${runPath(runs[2], s * 0.18)}" fill="#ffb040" fill-opacity=".75"/>`);
    // soft inner light on the floor (reads as torchlight / depth)
    o.push(`<g clip-path="url(#${id}f)"><rect width="${W}" height="${H}" fill="url(#${id}g)" opacity=".35"/>`);
    for (const ob of fl.objects || []) if (ob.kind === "torch" || ob.kind === "light") { const rr = f1(Math.max(r0 * 2.2, s * 1.6)); o.push(`<circle cx="${f1(X(ob.x) + s / 2)}" cy="${f1(Y(ob.z) + s / 2)}" r="${rr}" fill="url(#${id}t)" opacity=".5"/>`); }
    o.push(`</g>`);
    if (wallPath) o.push(`<path d="${wallPath}" stroke="${P.edge}" stroke-width="${f1(lw * 1.9)}" stroke-linecap="round" fill="none"/><path d="${wallPath}" stroke="${P.ink}" stroke-width="${f1(lw)}" stroke-linecap="round" fill="none"/>`);
    const bar = (a, col) => { const L = s * 0.86, T = Math.max(2.4, s * 0.3); return a.map((q) => q.h
      ? `<rect x="${f1(q.x - L / 2)}" y="${f1(q.y - T / 2)}" width="${f1(L)}" height="${f1(T)}" rx="${f1(T * 0.3)}" fill="${col}" stroke="${P.edge}" stroke-width="${f1(Math.max(.8, lw * 0.4))}"/>`
      : `<rect x="${f1(q.x - T / 2)}" y="${f1(q.y - L / 2)}" width="${f1(T)}" height="${f1(L)}" rx="${f1(T * 0.3)}" fill="${col}" stroke="${P.edge}" stroke-width="${f1(Math.max(.8, lw * 0.4))}"/>`).join(""); };
    if (doorsP.length) o.push(bar(doorsP, "#e0b34a"));
    if (lockP.length) o.push(bar(lockP, "#ff5566"));

    // ── markers ──
    const cx = (ob) => f1(X(ob.x) + s / 2), cy = (ob) => f1(Y(ob.z) + s / 2);
    const ink = P.edge, sw = f1(Math.max(1, r0 * 0.18));
    const mk = { door: [], trap: [], chest: [], key: [], stairs: [], enemy: [], boss: [], npc: [], spawn: [], exit: [] };
    for (const ob of fl.objects || []) {
      if (ob.kind === "enemy") (bosses.has(ob.etype) ? mk.boss : mk.enemy).push(ob);
      else if (mk[ob.kind]) mk[ob.kind].push(ob);
    }
    for (const ob of mk.door) {                                  // door objects: a bar across the cell, locked = red
      const horiz = ((ob.rot | 0) & 1) === 0, L = s * 0.9, T = Math.max(2.6, s * 0.34);
      o.push(`<rect x="${f1(cx(ob) - (horiz ? L : T) / 2)}" y="${f1(cy(ob) - (horiz ? T : L) / 2)}" width="${f1(horiz ? L : T)}" height="${f1(horiz ? T : L)}" rx="${f1(T * 0.3)}" fill="${ob.locked ? "#ff5566" : "#e0b34a"}" stroke="${ink}" stroke-width="${sw}"/>`);
    }
    for (const ob of mk.trap) {                                  // trap: red hazard triangle
      const r = r0 * 0.78, x = cx(ob), y = cy(ob);
      o.push(`<path d="M${x} ${f1(y - r)}L${f1(x + r * 0.95)} ${f1(y + r * 0.7)}H${f1(x - r * 0.95)}z" fill="#ff7a3a" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/><path d="M${x} ${f1(y - r * 0.3)}V${f1(y + r * 0.2)}" stroke="${ink}" stroke-width="${f1(r * 0.22)}" stroke-linecap="round"/>`);
    }
    for (const ob of mk.chest) {
      const r = r0 * 0.8, x = cx(ob), y = cy(ob);
      o.push(`<rect x="${f1(x - r)}" y="${f1(y - r * 0.7)}" width="${f1(r * 2)}" height="${f1(r * 1.4)}" rx="${f1(r * 0.3)}" fill="#ffd769" stroke="${ink}" stroke-width="${sw}"/><path d="M${f1(x - r)} ${f1(y - r * 0.1)}H${f1(x + r)}" stroke="${ink}" stroke-width="${f1(sw * 0.8)}"/><circle cx="${x}" cy="${f1(y - r * 0.1)}" r="${f1(r * 0.2)}" fill="${ink}"/>`);
    }
    for (const ob of mk.key) {                                   // a small key
      const r = r0 * 0.8, x = cx(ob), y = cy(ob);
      o.push(`<g stroke="${ink}" stroke-width="${sw}" stroke-linecap="round" paint-order="stroke"><circle cx="${f1(x - r * 0.5)}" cy="${y}" r="${f1(r * 0.5)}" fill="#ffe27a"/><path d="M${f1(x)} ${y}H${f1(x + r)}M${f1(x + r * 0.62)} ${y}v${f1(r * 0.42)}M${f1(x + r)} ${y}v${f1(r * 0.34)}" fill="none" stroke="#ffe27a" stroke-width="${f1(r * 0.3)}"/></g>`);
    }
    for (const ob of mk.stairs) {                                // stairs glyph with direction
      const r = r0 * 0.95, x = cx(ob), y = cy(ob), down = ob.dir === -1;
      o.push(`<rect x="${f1(x - r)}" y="${f1(y - r)}" width="${f1(r * 2)}" height="${f1(r * 2)}" rx="${f1(r * 0.25)}" fill="#3aaee8" stroke="#d8f3ff" stroke-width="${sw}"/><path d="M${f1(x - r * 0.62)} ${f1(y + r * 0.6)}h${f1(r * 0.5)}v${f1(-r * 0.4)}h${f1(r * 0.5)}v${f1(-r * 0.4)}h${f1(r * 0.5)}" fill="none" stroke="#04243a" stroke-width="${f1(r * 0.22)}" stroke-linejoin="round"${down ? ` transform="rotate(180 ${x} ${y})"` : ""}/>`);
    }
    for (const ob of mk.npc) o.push(`<circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 0.7)}" fill="#6fd6ff" stroke="${ink}" stroke-width="${sw}"/>`);
    for (const ob of mk.enemy) o.push(`<circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 0.62)}" fill="#ff5a4a" stroke="${ink}" stroke-width="${sw}"/>`);
    for (const ob of mk.boss) {
      const r = r0 * 1.25, x = cx(ob), y = cy(ob);
      o.push(`<circle cx="${x}" cy="${y}" r="${f1(r * 1.55)}" fill="#ff3df0" fill-opacity=".22"/><path d="M${f1(x - r)} ${f1(y + r * 0.7)}L${f1(x - r * 0.95)} ${f1(y - r * 0.55)}L${f1(x - r * 0.4)} ${f1(y - r * 0.05)}L${x} ${f1(y - r * 0.85)}L${f1(x + r * 0.4)} ${f1(y - r * 0.05)}L${f1(x + r * 0.95)} ${f1(y - r * 0.55)}L${f1(x + r)} ${f1(y + r * 0.7)}z" fill="#ff3df0" stroke="${ink}" stroke-width="${sw}" stroke-linejoin="round"/>`);
    }
    for (const ob of mk.spawn) o.push(`<circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 1.15)}" fill="#59ff9c" stroke="#eaffef" stroke-width="${sw}"/><circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 0.42)}" fill="${ink}"/>`);
    for (const ob of mk.exit) o.push(`<circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 1.45)}" fill="#9d7bff" fill-opacity=".28"/><circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 1.1)}" fill="none" stroke="#c9b6ff" stroke-width="${f1(r0 * 0.32)}"/><circle cx="${cx(ob)}" cy="${cy(ob)}" r="${f1(r0 * 0.5)}" fill="#efe7ff"/>`);

    // frame, corner ticks, compass
    const m = Math.round(Math.min(W, H) * 0.035);
    o.push(`<rect width="${W}" height="${H}" fill="url(#${id}v)"/>`);
    o.push(`<rect x="${m}" y="${m}" width="${W - m * 2}" height="${H - m * 2}" rx="${m * 0.5}" fill="none" stroke="${P.ink}" stroke-opacity=".28" stroke-width="1.5"/>`);
    const tk = m * 1.5;
    o.push(`<path d="M${m} ${m + tk}V${m}H${m + tk}M${W - m - tk} ${m}H${W - m}V${m + tk}M${W - m} ${H - m - tk}V${H - m}H${W - m - tk}M${m + tk} ${H - m}H${m}V${H - m - tk}" fill="none" stroke="${P.ink}" stroke-opacity=".6" stroke-width="2.2" stroke-linecap="round"/>`);
    const cr = Math.round(Math.min(W, H) * 0.045), cxx = W - m * 2.4 - cr, cyy = m * 2.4 + cr;
    o.push(`<g fill="${P.label}" fill-opacity=".8"><path d="M${cxx} ${cyy - cr}L${f1(cxx + cr * 0.42)} ${cyy}L${cxx} ${f1(cyy - cr * 0.25)}L${f1(cxx - cr * 0.42)} ${cyy}z"/><path d="M${cxx} ${cyy + cr}L${f1(cxx + cr * 0.3)} ${cyy}L${cxx} ${f1(cyy + cr * 0.2)}L${f1(cxx - cr * 0.3)} ${cyy}z" fill-opacity=".35"/><text x="${cxx}" y="${f1(cyy - cr - 4)}" font-family="Georgia,serif" font-size="${f1(cr * 0.8)}" font-weight="700" text-anchor="middle">N</text></g>`);
    if (opts.detail) {
      const fs = Math.round(Math.min(W, H) * 0.045);
      o.push(`<text x="${m * 2.2}" y="${H - m * 2.2}" font-family="Georgia,serif" font-size="${fs}" letter-spacing="2" fill="${P.label}" fill-opacity=".85">FLOOR ${fi + 1}</text>`);
    }
    o.push(`</svg>`);
    const svg = o.join("");
    const url = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg).replace(/[()']/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase());
    if (ck) _tcache.set(ck, url);
    return url;
  } catch (e) { console.warn("[thumbs] dungeonThumb", e); return null; }
}
