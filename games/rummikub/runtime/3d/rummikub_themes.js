/**
 * FFG runtime — 3d/rummikub_themes.js  (ES module)
 * Table THEMES for Rummikub: the felt, the wooden frame, the gold trim and the mood of the room.
 * Pure data + canvas drawing — the renderer (ffg_rummikub3d.js) owns the meshes and calls applyTable().
 */
export const TABLE_THEMES = {
  casino:   { name: "Casino Green",   felt: 0x1a7d43, frame: 0x3a2414, trim: 0xd8b348, sky: ["#2a1f15", "#1c140d", "#120c07", "#0c0805"], fog: 0x120c07, glow: 0xfff1d6 },
  midnight: { name: "Midnight Blue",  felt: 0x1d3f75, frame: 0x1b222e, trim: 0xc9d6ee, sky: ["#141a28", "#0e1320", "#0a0e18", "#06080e"], fog: 0x0a0e18, glow: 0xdfe8ff },
  merlot:   { name: "Merlot",         felt: 0x7a1f35, frame: 0x2e1a14, trim: 0xe0b94a, sky: ["#2a1519", "#1c0f12", "#120a0c", "#0c0607"], fog: 0x150a0c, glow: 0xffe2d0 },
  slate:    { name: "Slate Grey",     felt: 0x4a5560, frame: 0x22262b, trim: 0xb9c2cc, sky: ["#1b1f24", "#13161a", "#0d0f12", "#08090b"], fog: 0x0d0f12, glow: 0xf2f4ff },
  teal:     { name: "Teal Lagoon",    felt: 0x14717a, frame: 0x1c2a2b, trim: 0x9fe6ff, sky: ["#102226", "#0b1a1d", "#071114", "#040a0c"], fog: 0x071114, glow: 0xe8ffff },
  walnut:   { name: "Walnut Board",   felt: 0x5b3a20, frame: 0x2a170b, trim: 0xc9a24b, sky: ["#2a1d12", "#1d130b", "#130c06", "#0c0804"], fog: 0x130c06, glow: 0xffe9c4 },
};
export const TABLE_THEME_ORDER = ["casino", "midnight", "merlot", "slate", "teal", "walnut"];
export const DEFAULT_TABLE_THEME = "casino";

const css = (hex) => "#" + (hex & 0xffffff).toString(16).padStart(6, "0");
export function hexCss(hex) { return css(hex); }
export function swatchCss(th) {
  return "background:radial-gradient(circle at 50% 38%," + css(mix(th.felt, 0xffffff, 0.18)) + "," + css(th.felt) + " 62%," + css(mix(th.felt, 0x000000, 0.45)) + ");box-shadow:inset 0 0 0 3px " + css(th.frame) + ",inset 0 0 0 4px " + css(th.trim) + "55,0 2px 8px rgba(0,0,0,.45)";
}
export function mix(hex, to, f) {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255, R = (to >> 16) & 255, G = (to >> 8) & 255, B = to & 255;
  const c = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return (c(r + (R - r) * f) << 16) | (c(g + (G - g) * f) << 8) | c(b + (B - b) * f);
}
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** the felt: a woven look in the theme colour (deterministic, so a theme always looks the same) */
export function feltCanvas(hex, size) {
  const s = size || 512, cv = document.createElement("canvas"); cv.width = cv.height = s; const ctx = cv.getContext("2d"), r = rng(hex ^ 0x5a5a);
  ctx.fillStyle = css(hex); ctx.fillRect(0, 0, s, s);
  const img = ctx.getImageData(0, 0, s, s), d = img.data;
  for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 24; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
  ctx.putImageData(img, 0, 0);
  ctx.globalAlpha = 0.06; ctx.strokeStyle = "#000"; for (let x = 0; x < s; x += 3) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, s); ctx.stroke(); }
  ctx.globalAlpha = 0.045; ctx.strokeStyle = "#e8f2ec"; for (let y = 0; y < s; y += 3) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke(); }
  ctx.globalAlpha = 1; return cv;
}
export function woodCanvas(hex) {
  const s = 256, cv = document.createElement("canvas"); cv.width = cv.height = s; const ctx = cv.getContext("2d"), r = rng(hex ^ 0xa5a5);
  ctx.fillStyle = css(hex); ctx.fillRect(0, 0, s, s);
  for (let i = 0; i < 70; i++) {
    const y = r() * s, dark = r() < 0.55; ctx.strokeStyle = dark ? "rgba(0,0,0,0.15)" : "rgba(255,228,196,0.07)"; ctx.lineWidth = 0.6 + r() * 2.6;
    ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= s; x += 14) ctx.lineTo(x, y + Math.sin(x * 0.018 + i) * 3.5 + (r() - 0.5) * 2.4); ctx.stroke();
  }
  return cv;
}
export function sky(stops) {
  const c = document.createElement("canvas"); c.width = 16; c.height = 256; const g = c.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0.0, stops[0]); grd.addColorStop(0.45, stops[1]); grd.addColorStop(0.8, stops[2]); grd.addColorStop(1.0, stops[3]);
  g.fillStyle = grd; g.fillRect(0, 0, 16, 256); return c;
}
