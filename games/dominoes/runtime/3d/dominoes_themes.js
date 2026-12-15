/**
 * FFG runtime — 3d/dominoes_themes.js  (ES module)
 * Table THEMES for Dominoes + procedural surface textures (cloth weave, wood grain, slate, marble). Pure data +
 * canvas drawing — no scene logic; the renderer (ffg_dominoes3d.js) owns the meshes and calls applyTheme().
 * A theme is: the playing surface (colour + texture kind), rail / trim colours, and the tile set (body + pip colour).
 */
import * as THREE from "three";

export const TABLE_THEMES = {
  baize:    { name: "Green Baize",   surface: 0x1a7a45, tex: "cloth",  rail: 0x3a2414, trim: 0xd8b348, tile: 0xf3ecd6, pip: 0x110e0a, tileName: "Ivory",   rough: 0.82, env: 0.3 },
  royal:    { name: "Royal Blue",    surface: 0x1f4f8c, tex: "cloth",  rail: 0x2a1a10, trim: 0xe0b94a, tile: 0xf3ecd6, pip: 0x0e1626, tileName: "Ivory",   rough: 0.82, env: 0.3 },
  burgundy: { name: "Burgundy",      surface: 0x7d2230, tex: "cloth",  rail: 0x2a1812, trim: 0xd8b348, tile: 0xefe4cb, pip: 0x1a0c0c, tileName: "Bone",    rough: 0.82, env: 0.3 },
  walnut:   { name: "Walnut Table",  surface: 0x8a5632, tex: "wood",   rail: 0x2f1b0e, trim: 0xc9a24b, tile: 0xf3ecd6, pip: 0x110e0a, tileName: "Ivory",   rough: 0.5,  env: 0.35 },
  slate:    { name: "Slate & Onyx",  surface: 0x3d434d, tex: "stone",  rail: 0x1c1f24, trim: 0xb08d3c, tile: 0x1d1d24, pip: 0xf2ead2, tileName: "Onyx",    rough: 0.78, env: 0.25 },
  marble:   { name: "Carrara & Jet", surface: 0xe4e1da, tex: "marble", rail: 0x1d1f23, trim: 0xe3c46a, tile: 0x2a211c, pip: 0xe8c862, tileName: "Ebony",   rough: 0.26, env: 0.6 },
};
export const TABLE_THEME_ORDER = ["baize", "royal", "burgundy", "walnut", "slate", "marble"];
export const DEFAULT_TABLE_THEME = "baize";

const css = (hex) => "#" + (hex & 0xffffff).toString(16).padStart(6, "0");
function mix(hex, to, f) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255, R = (to >> 16) & 255, G = (to >> 8) & 255, B = to & 255;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (c(r + (R - r) * f) << 16) | (c(g + (G - g) * f) << 8) | c(b + (B - b) * f);
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const SZ = 512;

function drawCloth(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const img = ctx.getImageData(0, 0, SZ, SZ), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 24; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.06; ctx.strokeStyle = "#000";
  for (let x = 0; x < SZ; x += 3) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, SZ); ctx.stroke(); }
  ctx.globalAlpha = 0.04; ctx.strokeStyle = "#fff";
  for (let y = 0; y < SZ; y += 3) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(SZ, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
}
function drawWood(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const dark = mix(base, 0x000000, 0.45), light = mix(base, 0xffffff, 0.3);
  for (let i = 0; i < 110; i++) {
    const y0 = rnd() * SZ, amp = 1 + rnd() * 5, ph = rnd() * 6.28, fr = 0.01 + rnd() * 0.03;
    ctx.strokeStyle = rnd() < 0.7 ? css(dark) : css(light); ctx.globalAlpha = 0.05 + rnd() * 0.16; ctx.lineWidth = 0.6 + rnd() * 2.4;
    ctx.beginPath(); for (let x = 0; x <= SZ; x += 8) { const y = y0 + Math.sin(x * fr + ph) * amp; if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); } ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
function drawStone(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const img = ctx.getImageData(0, 0, SZ, SZ), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (rnd() - 0.5) * 34; d[i] += n; d[i + 1] += n; d[i + 2] += n + 2; }
  ctx.putImageData(img, 0, 0);
  for (let i = 0; i < 26; i++) { ctx.globalAlpha = 0.05 + rnd() * 0.06; ctx.fillStyle = rnd() < 0.5 ? css(mix(base, 0, 0.5)) : css(mix(base, 0xffffff, 0.3)); ctx.beginPath(); ctx.ellipse(rnd() * SZ, rnd() * SZ, 12 + rnd() * 60, 8 + rnd() * 40, rnd() * 3, 0, 6.28); ctx.fill(); }
  ctx.globalAlpha = 1;
}
function drawMarble(ctx, base, rnd) {
  ctx.fillStyle = css(base); ctx.fillRect(0, 0, SZ, SZ);
  const vein = mix(base, 0x20242a, 0.5);
  for (let k = 0; k < 7; k++) {
    ctx.strokeStyle = css(vein); ctx.globalAlpha = 0.1 + rnd() * 0.25; ctx.lineWidth = 0.6 + rnd() * 2.2;
    let x = rnd() * SZ, y = 0; ctx.beginPath(); ctx.moveTo(x, y);
    while (y < SZ) { x += (rnd() - 0.5) * 70; y += 18 + rnd() * 26; ctx.lineTo(x, y); }
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}
const DRAW = { cloth: drawCloth, wood: drawWood, stone: drawStone, marble: drawMarble };
const _cache = {};
/** Seamless 512px surface texture for (kind, colour); cached. `repeat` = tiles across the table. */
export function surfaceTexture(kind, baseHex, repeatX, repeatY, maxAniso) {
  const key = kind + ":" + baseHex;
  if (!_cache[key]) {
    const c = document.createElement("canvas"); c.width = c.height = SZ;
    (DRAW[kind] || drawCloth)(c.getContext("2d"), baseHex, rng(baseHex ^ 0x5bd1e995));
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso || 4;
    _cache[key] = t;
  }
  const t = _cache[key]; t.repeat.set(repeatX || 6, repeatY || 6); return t;
}
/** CSS preview for a theme chip: the table colour with one tile of the set laid on it. */
export function swatchCss(th) {
  return `background:linear-gradient(90deg,transparent 48%,${css(th.pip)} 48% 52%,transparent 52%) center/62% 34% no-repeat,linear-gradient(${css(th.tile)},${css(th.tile)}) center/62% 34% no-repeat,${css(th.surface)};border-color:${css(th.rail)}`;
}
export function hexCss(hex) { return css(hex); }
