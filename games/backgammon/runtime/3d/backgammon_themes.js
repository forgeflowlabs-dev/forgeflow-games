/**
 * FFG runtime — 3d/checkers_themes.js  (ES module)
 * Board colour THEMES for Backgammon + procedural square textures (wood grain,
 * marble veining, castle stone). Pure data + canvas drawing — no scene logic; the
 * renderer (ffg_backgammon3d.js) owns the meshes and calls applyTheme().
 *
 * A theme is: two point colours (light/dark), an optional texture kind for the
 * squares, plus the frame / trim / table / label colours so the whole board
 * dresses together when the player switches theme.
 */
import * as THREE from "three";

export const BOARD_THEMES = {
  parlour: { name: "Grand Parlour",  light: 0xdccfaa, dark: 0x8a2f2a, field: 0x1c6a41, tex: null,     frame: 0x3a2414, trim: 0xd8b348, felt: 0x1a1008, label: 0xe8c860, rough: 0.78, env: 0.25 },
  walnut:  { name: "Walnut & Maple", light: 0xf0d9b5, dark: 0x7a4a2a, field: 0x4a2c17, tex: "wood",   frame: 0x2f1b0e, trim: 0xc9a24b, felt: 0x140c06, label: 0xf0d9a0, rough: 0.50, env: 0.30 },
  marble:  { name: "Carrara Marble", light: 0xe9e6df, dark: 0x565a61, field: 0x2b2e34, tex: "marble", frame: 0x1d1f23, trim: 0xdcdcdc, felt: 0x0e0f12, label: 0xdddddd, rough: 0.26, env: 0.60 },
  emerald: { name: "Emerald Court",  light: 0xe8e0c0, dark: 0x0f5a3c, field: 0x0b2a22, tex: null,     frame: 0x20140c, trim: 0xe0b94a, felt: 0x0a0806, label: 0xe8d38a, rough: 0.55, env: 0.30 },
  royal:   { name: "Royal Amethyst", light: 0xdccfe8, dark: 0x6a4c93, field: 0x1c1230, tex: null,     frame: 0x2a1a3d, trim: 0xe0b94a, felt: 0x0d0814, label: 0xf0d98a, rough: 0.50, env: 0.30 },
  stone:   { name: "Castle Stone",   light: 0xcfc6ae, dark: 0x2f4b52, field: 0x2b2f2c, tex: "stone",  frame: 0x3a342c, trim: 0xb08d3c, felt: 0x100f0c, label: 0xd9c58a, rough: 0.82, env: 0.18 },
  ice:     { name: "Glacier Blue",   light: 0xdee3e6, dark: 0x5f8fa6, field: 0x16222c, tex: null,     frame: 0x2b3a46, trim: 0x9fe6ff, felt: 0x0a1118, label: 0xbfe8ff, rough: 0.45, env: 0.35 },
  midnight:{ name: "Midnight",       light: 0x9aa5b8, dark: 0x3b4a66, field: 0x0f1722, tex: null,     frame: 0x0b0f16, trim: 0x7aa2f7, felt: 0x06080c, label: 0x9db8f5, rough: 0.48, env: 0.30 },
};
export const BOARD_THEME_ORDER = ["parlour", "walnut", "marble", "emerald", "royal", "stone", "ice", "midnight"];
export const DEFAULT_BOARD_THEME = "parlour";

const css = (hex) => "#" + (hex & 0xffffff).toString(16).padStart(6, "0");
function mix(hex, to, f) {   // blend hex toward `to` (0xrrggbb) by f
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  const R = (to >> 16) & 255, G = (to >> 8) & 255, B = to & 255;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (c(r + (R - r) * f) << 16) | (c(g + (G - g) * f) << 8) | c(b + (B - b) * f);
}
function rng(seed) {   // mulberry32 — deterministic, so a theme always looks the same
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

const SZ = 128;
function newCanvas() { const c = document.createElement("canvas"); c.width = c.height = SZ; return [c, c.getContext("2d")]; }

function drawWood(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const dark = mix(base, 0x000000, 0.45), light = mix(base, 0xffffff, 0.30);
  const lines = 46 + ((rnd() * 20) | 0);
  const tilt = (rnd() - 0.5) * 0.10;
  for (let i = 0; i < lines; i++) {
    const y0 = rnd() * SZ, amp = 0.8 + rnd() * 3.2, ph = rnd() * 6.28, fr = 0.02 + rnd() * 0.05;
    ctx.strokeStyle = (rnd() < 0.72 ? css(dark) : css(light));
    ctx.globalAlpha = 0.05 + rnd() * 0.16;
    ctx.lineWidth = 0.4 + rnd() * 1.8;
    ctx.beginPath();
    for (let x = 0; x <= SZ; x += 6) { const y = y0 + x * tilt + Math.sin(x * fr + ph) * amp; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
    ctx.stroke();
  }
  if (rnd() < 0.5) {   // a soft knot
    const kx = rnd() * SZ, ky = rnd() * SZ;
    for (let r = 14; r > 2; r -= 3) { ctx.globalAlpha = 0.07; ctx.strokeStyle = css(dark); ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(kx, ky, r * 1.9, r * 0.8, 0, 0, 6.28); ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}
function drawMarble(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  // soft clouds
  for (let i = 0; i < 9; i++) {
    const x = rnd() * SZ, y = rnd() * SZ, r = 26 + rnd() * 46;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const c = rnd() < 0.5 ? mix(base, 0xffffff, 0.22) : mix(base, 0x000000, 0.14);
    g.addColorStop(0, css(c)); g.addColorStop(1, css(base));
    ctx.globalAlpha = 0.22; ctx.fillStyle = g; ctx.fillRect(0, 0, SZ, SZ);
  }
  // veins
  const vein = mix(base, 0x000000, 0.52), n = 3 + ((rnd() * 4) | 0);
  for (let v = 0; v < n; v++) {
    let x = rnd() * SZ, y = rnd() < 0.5 ? 0 : SZ, ang = (rnd() - 0.5) * 1.6 + (y === 0 ? Math.PI / 2 : -Math.PI / 2);
    const pts = [[x, y]];
    for (let s = 0; s < 14; s++) { ang += (rnd() - 0.5) * 1.1; x += Math.cos(ang) * 11; y += Math.sin(ang) * 11; pts.push([x, y]); }
    for (const [lw, al] of [[3.2, 0.07], [1.6, 0.16], [0.6, 0.34]]) {
      ctx.globalAlpha = al; ctx.strokeStyle = css(vein); ctx.lineWidth = lw; ctx.lineJoin = "round";
      ctx.beginPath(); pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]))); ctx.stroke();
    }
  }
  ctx.globalAlpha = 1;
}
function drawStone(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const dark = mix(base, 0x000000, 0.4), light = mix(base, 0xffffff, 0.28);
  for (let i = 0; i < 1400; i++) {   // grain
    ctx.globalAlpha = 0.04 + rnd() * 0.10;
    ctx.fillStyle = css(rnd() < 0.55 ? dark : light);
    const s = 0.6 + rnd() * 1.9; ctx.fillRect(rnd() * SZ, rnd() * SZ, s, s);
  }
  for (let i = 0; i < 5; i++) {   // hairline cracks
    let x = rnd() * SZ, y = rnd() * SZ, a = rnd() * 6.28;
    ctx.globalAlpha = 0.10 + rnd() * 0.10; ctx.strokeStyle = css(dark); ctx.lineWidth = 0.6;
    ctx.beginPath(); ctx.moveTo(x, y);
    for (let s = 0; s < 6; s++) { a += (rnd() - 0.5) * 1.2; x += Math.cos(a) * 7; y += Math.sin(a) * 7; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
const DRAW = { wood: drawWood, marble: drawMarble, stone: drawStone };

const _texCache = {};
/** 4 texture variants for a (kind, colour) pair — squares pick one by hash, so the
 * board never shows an obvious repeating tile. Cached per kind+colour. */
export function squareTextures(kind, baseHex, seedBase) {
  if (!kind || !DRAW[kind]) return null;
  const key = kind + ":" + baseHex + ":" + seedBase;
  if (_texCache[key]) return _texCache[key];
  const out = [];
  for (let i = 0; i < 4; i++) {
    const [c, ctx] = newCanvas();
    DRAW[kind](ctx, baseHex, rng(seedBase * 977 + i * 131 + 7));
    const t = new THREE.CanvasTexture(c);
    if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    out.push(t);
  }
  _texCache[key] = out;
  return out;
}

/** Small CSS gradient preview for a swatch chip: a 2x2 checker of the theme colours. */
export function swatchCss(th) {
  const l = css(th.light), d = css(th.dark), f = css(th.field);
  return `background:linear-gradient(115deg,${l} 0 30%,${f} 30% 36%,${d} 36% 64%,${f} 64% 70%,${l} 70%)`;
}
export function hexCss(hex) { return css(hex); }

/** Flat white label glyph texture (tinted per theme through material.color). */
export function labelTexture(ch) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.clearRect(0, 0, 128, 128);
  g.font = "600 92px Georgia, 'Times New Roman', serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillStyle = "#fff"; g.fillText(ch, 64, 70);
  const t = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
