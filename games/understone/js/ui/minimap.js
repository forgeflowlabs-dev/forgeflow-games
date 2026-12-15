// Minimap + full-screen world map (Terraria's "M").
// One 1-pixel-per-tile canvas for the WHOLE world holds everything the player has uncovered ("fog of war").
// The corner minimap is a window onto that canvas; the full map is the whole canvas scaled to fit.
// The explored mask persists in its own localStorage key (never touches the world save format) and is
// ignored if the world seed differs, so a new world starts with a blank map.

import { TILES, WALLS } from '../world/world.js';

const KEY = 'understone.map.v1';
const SKY = [92, 150, 214], CAVE = [16, 13, 20], WATER = [48, 96, 200], LAVA = [255, 110, 30];
const hexRGB = (h) => {
  if (typeof h !== 'string' || h[0] !== '#') return null;
  const v = h.length === 4 ? h.slice(1).split('').map((c) => parseInt(c + c, 16)) : [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  return v.some(Number.isNaN) ? null : v;
};

export function rle(bytes) {            // [runLen u16][val u8]...
  const out = [];
  for (let i = 0; i < bytes.length;) {
    const v = bytes[i]; let run = 1;
    while (i + run < bytes.length && bytes[i + run] === v && run < 0xffff) run++;
    out.push(run & 255, run >> 8, v); i += run;
  }
  return new Uint8Array(out);
}
export function unrle(bytes, len) {
  const out = new Uint8Array(len); let o = 0;
  for (let i = 0; i + 2 < bytes.length; i += 3) { const run = bytes[i] | (bytes[i + 1] << 8); out.fill(bytes[i + 2], o, o + run); o += run; }
  return out;
}
const b64 = (u8) => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s) => { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; };

export class WorldMap {
  constructor(game, hudEl) {
    this.game = game;
    const w = game.world;
    this.w = w.w; this.h = w.h;
    this.explored = new Uint8Array(w.w * w.h);
    this.canvas = document.createElement('canvas');
    this.canvas.width = w.w; this.canvas.height = w.h;
    this.mctx = this.canvas.getContext('2d');
    this.img = this.mctx.createImageData(w.w, w.h);
    this.tileRGB = TILES.map((t) => hexRGB(t.color));
    this.wallRGB = (WALLS ?? []).map((t) => hexRGB(t?.color));
    this.mode = 'mini';          // 'mini' | 'off'
    this.full = false;
    this.fullZoom = 1;
    this.dirtyY0 = 1e9; this.dirtyY1 = -1; this.dirtyX0 = 1e9; this.dirtyX1 = -1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);

    // --- DOM -------------------------------------------------------------------
    const mini = document.createElement('canvas');
    mini.id = 'us-minimap'; mini.className = 'us-panel interactive';
    mini.title = 'Map (M)';
    hudEl.appendChild(mini);
    this.mini = mini; this.mctx2 = mini.getContext('2d');
    const full = document.createElement('div');
    full.id = 'us-fullmap';
    full.style.cssText = 'position:fixed;inset:0;z-index:95;display:none;background:rgba(4,6,12,.94);touch-action:none;pointer-events:auto';
    full.innerHTML = '<canvas id="us-fullmap-cv" style="position:absolute;inset:0;width:100%;height:100%"></canvas><div style="position:absolute;top:12px;left:0;right:0;text-align:center;font:600 13px Segoe UI,sans-serif;color:#d9b98a;letter-spacing:2px;pointer-events:none">WORLD MAP &nbsp;·&nbsp; M / Esc / tap to close &nbsp;·&nbsp; wheel or pinch to zoom</div>';
    document.body.appendChild(full);
    this.fullEl = full; this.fullCv = full.querySelector('canvas');
    this.layout();
    window.addEventListener('resize', () => this.layout());
    mini.addEventListener('pointerdown', (e) => { e.preventDefault(); this.toggleFull(true); });
    full.addEventListener('pointerdown', (e) => { if (e.target === full || e.target === this.fullCv) this.toggleFull(false); });
    full.addEventListener('wheel', (e) => { e.preventDefault(); this.fullZoom = Math.max(1, Math.min(8, this.fullZoom * (e.deltaY < 0 ? 1.25 : 0.8))); }, { passive: false });
    // pinch
    const pts = new Map(); let pd0 = 0, z0 = 1;
    full.addEventListener('pointermove', (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pd0) this.fullZoom = Math.max(1, Math.min(8, z0 * d / pd0)); } });
    full.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pd0 = Math.hypot(a[0] - b[0], a[1] - b[1]); z0 = this.fullZoom; } });
    const up = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pd0 = 0; };
    full.addEventListener('pointerup', up); full.addEventListener('pointercancel', up);
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.isContentEditable)) return;
      if (e.code === 'KeyM' && !e.repeat) { if (this.full) this.toggleFull(false); else if (e.shiftKey) this.cycleMini(); else this.toggleFull(true); }
      else if (e.code === 'Escape' && this.full) { this.toggleFull(false); e.stopImmediatePropagation(); }
    }, true);

    game.world.onTileChanged.push((tx, ty) => { if (this.explored[ty * this.w + tx]) this.paint(tx, ty); });
    this.load();
  }

  layout() {
    const small = Math.min(window.innerWidth, window.innerHeight) < 560 || window.innerWidth < 640;
    this.vw = small ? 104 : 168; this.vh = small ? 64 : 104;   // tiles shown (1 tile = 1 css px)
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.mini.width = this.vw * this.dpr; this.mini.height = this.vh * this.dpr;
    this.mini.style.width = this.vw + 'px'; this.mini.style.height = this.vh + 'px';
  }

  toggleFull(on) {
    this.full = on;
    this.fullEl.style.display = on ? 'block' : 'none';
    if (on) { this.fullZoom = 1; this.flush(); }
    this.game.audio?.play(on ? 'uiOpen' : 'uiClose', { volume: 0.4 });
  }
  cycleMini() { this.mode = this.mode === 'mini' ? 'off' : 'mini'; this.mini.style.display = this.mode === 'mini' ? 'block' : 'none'; }
  setMiniVisible(v) { this.mode = v ? 'mini' : 'off'; this.mini.style.display = v ? 'block' : 'none'; }

  // colour of one tile → writes into img.data
  paint(tx, ty) {
    const { world } = this.game;
    const i = ty * this.w + tx, o = i * 4, d = this.img.data;
    let c = null;
    const id = world.tiles[i];
    if (id !== 0) c = this.tileRGB[id];
    if (!c) {
      const wl = world.walls[i];
      if (wl && this.wallRGB[wl]) { const q = this.wallRGB[wl]; c = [q[0] * 0.55, q[1] * 0.55, q[2] * 0.55]; }
      else c = ty < world.surface[tx] ? SKY : CAVE;
    }
    if (world.liquid[i] >= 32) c = world.liquidType[i] === 1 ? LAVA : WATER;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
    if (tx < this.dirtyX0) this.dirtyX0 = tx; if (tx > this.dirtyX1) this.dirtyX1 = tx;
    if (ty < this.dirtyY0) this.dirtyY0 = ty; if (ty > this.dirtyY1) this.dirtyY1 = ty;
  }

  flush() {
    if (this.dirtyY1 < 0) return;
    const x0 = this.dirtyX0, y0 = this.dirtyY0, x1 = this.dirtyX1, y1 = this.dirtyY1;
    this.mctx.putImageData(this.img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
    this.dirtyX0 = this.dirtyY0 = 1e9; this.dirtyX1 = this.dirtyY1 = -1;
  }

  reveal(cx, cy, rx, ry, refresh = false) {
    const x0 = Math.max(0, cx - rx), x1 = Math.min(this.w - 1, cx + rx);
    const y0 = Math.max(0, cy - ry), y1 = Math.min(this.h - 1, cy + ry);
    for (let y = y0; y <= y1; y++) {
      const dy = (y - cy) / ry;
      for (let x = x0; x <= x1; x++) {
        const dx = (x - cx) / rx;
        if (dx * dx + dy * dy > 1) continue;
        const i = y * this.w + x;
        if (!this.explored[i]) { this.explored[i] = 1; this.paint(x, y); }
        else if (refresh) this.paint(x, y);
      }
    }
  }

  tick() {
    const g = this.game, p = g.player;
    if (!p) return;
    const t = g.tick;
    if (t % 8 === 0) {
      const tx = (p.x / 16) | 0, ty = (p.y / 16) | 0;
      // the sky is open: see far above ground; underground only a torch-radius
      const above = ty < (g.world.surface[tx] ?? 100) + 2;
      this.reveal(tx, ty, above ? 46 : 22, above ? 24 : 16, t % 48 === 0);
      this.flush();
    }
    if (t % 6 === 0) this.drawMini();
    if (this.full && t % 3 === 0) this.drawFull();
  }

  drawMini() {
    if (this.mode === 'off') return;
    const g = this.game, p = g.player, c = this.mctx2, d = this.dpr;
    const ptx = (p.x / 16) | 0, pty = (p.y / 16) | 0;
    const x0 = Math.max(0, Math.min(this.w - this.vw, ptx - (this.vw >> 1)));
    const y0 = Math.max(0, Math.min(this.h - this.vh, pty - (this.vh >> 1)));
    c.imageSmoothingEnabled = false;
    c.fillStyle = '#05060a'; c.fillRect(0, 0, this.mini.width, this.mini.height);
    // only explored cells are shown: draw the map canvas, fog is simply black (never painted) because
    // unexplored pixels have alpha 0 in the canvas
    c.drawImage(this.canvas, x0, y0, this.vw, this.vh, 0, 0, this.vw * d, this.vh * d);
    this.dots(c, x0, y0, d, 1);
    c.strokeStyle = 'rgba(232,217,160,.55)'; c.lineWidth = 2 * d; c.strokeRect(0, 0, this.mini.width, this.mini.height);
  }

  dots(c, x0, y0, scale, tileScale) {
    const g = this.game;
    const put = (wx, wy, col, r) => {
      const sx = (wx / 16 - x0) * scale * tileScale, sy = (wy / 16 - y0) * scale * tileScale;
      c.fillStyle = col; c.fillRect(sx - r, sy - r, r * 2, r * 2);
    };
    const r1 = Math.max(1.5, scale * tileScale * 1.2);
    const seen = (wx, wy) => this.explored[(((wy / 16) | 0) * this.w) + ((wx / 16) | 0)] === 1;   // fog of war: never reveal unexplored residents/enemies
    for (const n of g.npcs?.npcs ?? []) if (seen(n.x, n.y)) put(n.x, n.y, '#7be08a', r1);
    for (const e of g.enemies ?? []) { if (this.explored[(((e.cy ?? e.y) / 16) | 0) * this.w + (((e.cx ?? e.x) / 16) | 0)]) put(e.cx ?? e.x, e.cy ?? e.y, e.boss ? '#ff3030' : '#e06060', e.boss ? r1 * 2 : r1 * 0.8); }
    // v4.3: permanent markers for DISCOVERED underground structures (additive: reads world.structures.dungeons[].found, saved with the world)
    if (g.settings?.dungeonMarkers !== false) for (const d of g.world.structures?.dungeons ?? []) {
      if (!d.found) continue;
      const cx = (d.cx ?? d.x + (d.w >> 1)) * 16 + 8, cy = (d.cy ?? d.y + (d.h >> 1)) * 16 + 8, col = d.hint?.color || '#ffd24a', rr = Math.max(2.5, r1 * 1.5);
      const sx = (cx / 16 - x0) * scale * tileScale, sy = (cy / 16 - y0) * scale * tileScale;
      c.save(); c.translate(sx, sy); c.rotate(Math.PI / 4); c.fillStyle = '#05060a'; c.fillRect(-rr - 1, -rr - 1, rr * 2 + 2, rr * 2 + 2); c.fillStyle = col; c.fillRect(-rr, -rr, rr * 2, rr * 2); c.restore();
    }
    const p = g.player;
    put(p.x, p.y, (g.tick >> 4) & 1 ? '#ffffff' : '#ffe58a', r1 * 1.3);
    const sp = g.world;
    if (sp.spawnX != null) put(sp.spawnX * 16 + 8, sp.spawnY * 16, '#ffd24a', r1 * 0.9);
  }

  drawFull() {
    const cv = this.fullCv, dpr = this.dpr;
    const W = Math.floor(cv.clientWidth * dpr), H = Math.floor(cv.clientHeight * dpr);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const c = cv.getContext('2d');
    c.imageSmoothingEnabled = false;
    c.clearRect(0, 0, W, H);
    this.flush();
    const base = Math.min((W * 0.96) / this.w, (H * 0.84) / this.h);
    const s = base * this.fullZoom;
    const p = this.game.player;
    let ox = (W - this.w * s) / 2, oy = (H - this.h * s) / 2 + 10 * dpr;
    if (this.fullZoom > 1) { ox = W / 2 - (p.x / 16) * s; oy = H / 2 - (p.y / 16) * s; }
    c.fillStyle = '#05060a'; c.fillRect(ox, oy, this.w * s, this.h * s);
    c.drawImage(this.canvas, ox, oy, this.w * s, this.h * s);
    c.strokeStyle = 'rgba(232,217,160,.6)'; c.lineWidth = 2; c.strokeRect(ox, oy, this.w * s, this.h * s);
    c.save(); c.translate(ox, oy);
    this.dots(c, 0, 0, s, 1);
    c.restore();
  }

  // ---- persistence (own key; world-signature-guarded) --------------------------
  sig() { const w = this.game.world; return `${w.seed}:${w.spawnX}:${w.spawnY}:${w.surface[1700] ?? 0}`; }
  save() {
    try {
      localStorage.setItem(KEY, JSON.stringify({ seed: this.sig(), w: this.w, h: this.h, rle: b64(rle(this.explored)) }));
      return true;
    } catch (_) { return false; }
  }
  load() {
    try {
      const d = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!d || d.seed !== this.sig() || d.w !== this.w || d.h !== this.h) return false;
      const ex = unrle(unb64(d.rle), this.w * this.h);
      this.explored.set(ex);
      for (let ty = 0; ty < this.h; ty++) for (let tx = 0; tx < this.w; tx++) if (this.explored[ty * this.w + tx]) this.paint(tx, ty);
      this.flush();
      return true;
    } catch (_) { return false; }
  }
  reset() { this.explored.fill(0); this.img.data.fill(0); this.mctx.clearRect(0, 0, this.w, this.h); try { localStorage.removeItem(KEY); } catch (_) { /* ignore */ } }
}
