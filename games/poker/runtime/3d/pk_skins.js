/**
 * Poker - procedural card-back art and card-deck styles (ES module).  Everything is drawn with canvas 2D code written for this game:
 * no image files, nothing downloaded, nothing licensed.  The catalogue (ids, names, unlock rules) is sim/pk_cosmetics.js.
 *   paintBack(g, W, H, id)   draws one card back onto a context whose logical size is W x H (358 x 500 for the table texture)
 *   backPreview(id, w)       a small data: URL of that back, for the picker
 *   DECK_STYLE[id]           card-face colours: bg gradient, edge, ink per suit (0 spade 1 heart 2 diamond 3 club), pip highlight
 */
const GOLD = "#e5c06a";
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function seeded(seed) { let s = seed >>> 0 || 1; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
function lin(g, W, H, a, b, vertical) { const gr = vertical ? g.createLinearGradient(0, 0, 0, H) : g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, a); gr.addColorStop(1, b); return gr; }
/** the cream card edge, then the inner panel (returns after clipping to the panel; caller must g.restore()) */
function frame(g, W, H, a, b, edge) {
  g.clearRect(0, 0, W, H); rr(g, 0, 0, W, H, 30); g.fillStyle = edge || "#f6f1e2"; g.fill();
  rr(g, 16, 16, W - 32, H - 32, 18); g.fillStyle = lin(g, W, H, a, b); g.fill(); g.save(); rr(g, 16, 16, W - 32, H - 32, 18); g.clip();
}
function inner(g, W, H, col, lw) { g.strokeStyle = col || GOLD; g.lineWidth = lw || 3; rr(g, 30, 30, W - 60, H - 60, 12); g.stroke(); }
function glyph(g, ch, x, y, size, fill, stroke, font) { g.font = "700 " + size + "px " + (font || "Georgia,'Segoe UI Symbol',serif"); g.textAlign = "center"; g.textBaseline = "middle"; if (stroke) { g.strokeStyle = stroke; g.lineWidth = 3; g.strokeText(ch, x, y); } g.fillStyle = fill; g.fillText(ch, x, y); }
function medallion(g, W, H, fill, line, ch, chFill, label) {
  g.fillStyle = fill; g.beginPath(); g.ellipse(W / 2, H / 2, 70, 100, 0, 0, 7); g.fill(); g.strokeStyle = line; g.lineWidth = 3; g.stroke();
  glyph(g, ch, W / 2, H / 2 - 12, 76, chFill); if (label) { g.fillStyle = chFill; g.font = "700 17px Georgia"; g.textAlign = "center"; g.fillText(label, W / 2, H / 2 + 52); }
}
const PAINTERS = {
  classic(g, W, H) {
    frame(g, W, H, "#5a1530", "#350a1c"); g.strokeStyle = "rgba(235,200,110,.5)"; g.lineWidth = 2;
    for (let i = -H; i < W + H; i += 34) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
    g.fillStyle = "rgba(235,200,110,.2)"; for (let y = 17; y < H; y += 34) for (let x = 17; x < W; x += 34) { g.beginPath(); g.arc(x, y, 2.4, 0, 7); g.fill(); }
    g.restore(); inner(g, W, H); medallion(g, W, H, "#3d0c20", GOLD, "\u2660", GOLD, "POKER");
  },
  royal(g, W, H) {
    frame(g, W, H, "#16336b", "#0a1a3f");
    for (let i = 0; i < 7; i++) { g.strokeStyle = "rgba(229,192,106," + (0.55 - i * 0.05) + ")"; g.lineWidth = 2; rr(g, 26 + i * 14, 26 + i * 14, W - 52 - i * 28, H - 52 - i * 28, 12); g.stroke(); }
    g.fillStyle = "rgba(229,192,106,.28)"; for (let y = 60; y < H - 40; y += 40) for (let x = 60 + ((y / 40) % 2 ? 20 : 0); x < W - 50; x += 40) { g.beginPath(); g.moveTo(x, y - 7); g.lineTo(x + 7, y); g.lineTo(x, y + 7); g.lineTo(x - 7, y); g.closePath(); g.fill(); }
    g.restore(); medallion(g, W, H, "#0a1a3f", GOLD, "\u2666", GOLD, "ROYAL");
  },
  fern(g, W, H) {
    frame(g, W, H, "#0f5a3a", "#06301f"); g.strokeStyle = "rgba(170,235,190,.32)"; g.lineWidth = 2.5;
    for (let y = 0; y < H + 40; y += 26) for (let x = -10; x < W + 40; x += 38) { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 19, y - 16); g.lineTo(x + 38, y); g.stroke(); }
    g.restore(); inner(g, W, H, "#a7e8bd"); medallion(g, W, H, "#06301f", "#a7e8bd", "\u2663", "#a7e8bd", "FERN");
  },
  carbon(g, W, H) {
    frame(g, W, H, "#1b1d22", "#0b0c0f"); const s = 18;
    for (let y = 0; y < H; y += s) for (let x = 0; x < W; x += s) { const k = ((x / s) + (y / s)) % 2; g.fillStyle = k ? "rgba(255,255,255,.07)" : "rgba(0,0,0,.35)"; g.beginPath(); g.moveTo(x + s / 2, y); g.lineTo(x + s, y + s / 2); g.lineTo(x + s / 2, y + s); g.lineTo(x, y + s / 2); g.closePath(); g.fill(); }
    g.restore(); inner(g, W, H, "#b9c0cc", 2.5); medallion(g, W, H, "#0b0c0f", "#b9c0cc", "\u2660", "#d7dce6", "CARBON");
  },
  sunburst(g, W, H) {
    frame(g, W, H, "#7a2a05", "#3a1000"); const cx = W / 2, cy = H / 2, n = 28;
    for (let i = 0; i < n; i++) { const a0 = (i / n) * Math.PI * 2, a1 = ((i + 0.5) / n) * Math.PI * 2; g.fillStyle = i % 2 ? "rgba(255,170,60,.42)" : "rgba(255,110,20,.28)"; g.beginPath(); g.moveTo(cx, cy); g.arc(cx, cy, 700, a0, a1); g.closePath(); g.fill(); }
    g.restore(); inner(g, W, H, "#ffc36b"); medallion(g, W, H, "#4a1600", "#ffc36b", "\u2605", "#ffc36b", "SUN");
  },
  ocean(g, W, H) {
    frame(g, W, H, "#0c6fa8", "#04264a"); g.lineWidth = 2.5;
    for (let y = 10; y < H + 20; y += 22) { g.strokeStyle = "rgba(190,235,255," + (0.18 + ((y / 22) % 3) * 0.08) + ")"; g.beginPath(); for (let x = 0; x <= W; x += 6) { const yy = y + Math.sin(x / 22 + y / 9) * 6; if (x === 0) g.moveTo(x, yy); else g.lineTo(x, yy); } g.stroke(); }
    g.restore(); inner(g, W, H, "#bfe9ff"); medallion(g, W, H, "#04264a", "#bfe9ff", "\u2248", "#bfe9ff", "OCEAN");
  },
  circuit(g, W, H) {
    frame(g, W, H, "#07363b", "#031a1d"); const r = seeded(7); g.strokeStyle = "rgba(90,235,215,.4)"; g.fillStyle = "rgba(90,235,215,.7)"; g.lineWidth = 2.5;
    for (let i = 0; i < 46; i++) { let x = 20 + Math.floor(r() * 16) * 20, y = 20 + Math.floor(r() * 23) * 20; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 3; k++) { if (r() < 0.5) x += (r() < 0.5 ? -1 : 1) * 20 * (1 + Math.floor(r() * 3)); else y += (r() < 0.5 ? -1 : 1) * 20 * (1 + Math.floor(r() * 3)); g.lineTo(x, y); } g.stroke(); g.beginPath(); g.arc(x, y, 4.5, 0, 7); g.fill(); }
    g.restore(); g.fillStyle = "#031a1d"; rr(g, W / 2 - 58, H / 2 - 58, 116, 116, 14); g.fill(); g.strokeStyle = "#5aebd7"; g.lineWidth = 3; g.stroke();
    for (let i = -2; i <= 2; i++) { g.beginPath(); g.moveTo(W / 2 + i * 20, H / 2 - 58); g.lineTo(W / 2 + i * 20, H / 2 - 74); g.moveTo(W / 2 + i * 20, H / 2 + 58); g.lineTo(W / 2 + i * 20, H / 2 + 74); g.stroke(); }
    glyph(g, "\u2660", W / 2, H / 2, 74, "#5aebd7");
  },
  ace(g, W, H) {
    frame(g, W, H, "#16161a", "#050507"); g.fillStyle = "rgba(200,30,45,.18)"; for (let y = 30; y < H; y += 54) for (let x = 30 + ((y / 54) % 2 ? 27 : 0); x < W; x += 54) glyph(g, "\u2660", x, y, 30, "rgba(200,30,45,.22)");
    g.restore(); inner(g, W, H, "#d02a3a", 4); glyph(g, "\u2660", W / 2, H / 2 + 6, 220, "#f5f5f7", "#d02a3a"); glyph(g, "A", 70, 76, 54, "#d02a3a"); glyph(g, "A", W - 70, H - 76, 54, "#d02a3a");
  },
  starfield(g, W, H) {
    frame(g, W, H, "#1a1050", "#05031a"); const r = seeded(11); for (let i = 0; i < 160; i++) { const x = 20 + r() * (W - 40), y = 20 + r() * (H - 40), s = r(); g.fillStyle = "rgba(255,255,255," + (0.35 + s * 0.65) + ")"; g.beginPath(); g.arc(x, y, 0.6 + s * s * 2.4, 0, 7); g.fill(); }
    g.fillStyle = "rgba(120,90,255,.18)"; g.beginPath(); g.ellipse(W * 0.35, H * 0.3, 90, 50, -0.6, 0, 7); g.fill(); g.beginPath(); g.ellipse(W * 0.65, H * 0.72, 110, 46, 0.5, 0, 7); g.fill();
    g.restore(); inner(g, W, H, "#c6b8ff"); glyph(g, "\u2726", W / 2, H / 2, 120, "#f1ecff"); glyph(g, "\u2736", W / 2 - 60, H / 2 - 70, 30, "#c6b8ff"); glyph(g, "\u2736", W / 2 + 62, H / 2 + 74, 26, "#c6b8ff");
  },
  gold(g, W, H) {
    frame(g, W, H, "#f6d98a", "#a97a1f"); g.strokeStyle = "rgba(90,55,5,.35)"; g.lineWidth = 1.6;
    for (let i = -H; i < W + H; i += 20) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); }
    const sh = g.createLinearGradient(0, 0, W, H); sh.addColorStop(0.3, "rgba(255,255,255,0)"); sh.addColorStop(0.5, "rgba(255,255,255,.35)"); sh.addColorStop(0.7, "rgba(255,255,255,0)"); g.fillStyle = sh; g.fillRect(0, 0, W, H);
    g.restore(); inner(g, W, H, "#5a3705", 3); medallion(g, W, H, "#4a2e05", "#f6d98a", "\u265B", "#f6d98a", "CHAMPION");
  },
  crown(g, W, H) {
    frame(g, W, H, "#5d1670", "#260736"); g.fillStyle = "rgba(255,210,120,.22)"; for (let y = 24; y < H; y += 44) for (let x = 24 + ((y / 44) % 2 ? 22 : 0); x < W; x += 44) glyph(g, "\u2666", x, y, 18, "rgba(255,210,120,.26)");
    g.restore(); inner(g, W, H, "#ffd278"); medallion(g, W, H, "#260736", "#ffd278", "\u265A", "#ffd278", "KING");
  },
};
export function paintBack(g, W, H, id) { (PAINTERS[id] || PAINTERS.classic)(g, W, H); }
export function backPreview(id, w) { w = w || 72; const h = Math.round(w * 500 / 358), c = document.createElement("canvas"); c.width = w * 2; c.height = h * 2; const g = c.getContext("2d"); g.scale((w * 2) / 358, (h * 2) / 500); paintBack(g, 358, 500, id); return c.toDataURL("image/png"); }
export const DECK_STYLE = {
  classic: { bg: ["#fffdf6", "#ece6d4"], edge: "rgba(0,0,0,.18)", ink: ["#15171c", "#c4252f", "#c4252f", "#15171c"], inv: "#fff", rough: 0.45 },
  four: { bg: ["#fffdf6", "#ece6d4"], edge: "rgba(0,0,0,.18)", ink: ["#15171c", "#c4252f", "#1b63c9", "#1d8a46"], inv: "#fff", rough: 0.45 },
  noir: { bg: ["#2b2f3b", "#14161d"], edge: "rgba(255,255,255,.28)", ink: ["#f1f3fa", "#ff5d6c", "#ff9d5c", "#8fe3a8"], inv: "#14161d", rough: 1 },
  parchment: { bg: ["#f4e5c0", "#dcc593"], edge: "rgba(70,40,10,.4)", ink: ["#2b1d10", "#8a2a1c", "#8a2a1c", "#2b1d10"], inv: "#f4e5c0", rough: 0.7 },
};
