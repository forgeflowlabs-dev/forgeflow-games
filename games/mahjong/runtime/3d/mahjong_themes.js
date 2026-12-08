/**
 * FFG runtime — 3d/mahjong_themes.js  (ES module)
 * Table THEMES (felt, wood frame, trim) and tile SETS (face paper, ink palette, back colour) for Mahjong Solitaire, plus the
 * canvas drawing of every tile face into ONE texture atlas (42 faces). Pure data + 2D drawing — no scene logic; the renderer
 * (ffg_mahjong3d.js) owns the meshes. All art is drawn here from scratch (no fonts or images are bundled); the Chinese
 * characters use the device's own CJK font, with a plain-letter fallback if the device has none.
 */

export const TABLE_THEMES = {
  parlour:  { name: "Green Felt",     felt: 0x1a7d43, frame: 0x3a2414, trim: 0xd8b348, floor: 0x241811, sky: [0x241a12, 0x0e0905] },
  crimson:  { name: "Crimson",        felt: 0x7a2230, frame: 0x2d1810, trim: 0xe0b94a, floor: 0x1e1210, sky: [0x2a1414, 0x0e0707] },
  midnight: { name: "Midnight Blue",  felt: 0x1d3a66, frame: 0x161d2c, trim: 0x9fc0ff, floor: 0x10151f, sky: [0x131c2c, 0x070a10] },
  slate:    { name: "Slate",          felt: 0x3a3f48, frame: 0x24262b, trim: 0xc8ccd4, floor: 0x15171a, sky: [0x1e2126, 0x0a0b0d] },
  teal:     { name: "Lagoon",         felt: 0x137872, frame: 0x1f2a28, trim: 0xe9d78a, floor: 0x121a19, sky: [0x12302d, 0x060e0d] },
  plum:     { name: "Plum",           felt: 0x55306b, frame: 0x241628, trim: 0xe6c565, floor: 0x181019, sky: [0x261530, 0x0c060f] },
};
export const TABLE_ORDER = ["parlour", "crimson", "midnight", "slate", "teal", "plum"];
export const DEFAULT_TABLE = "parlour";

// face = the tile's top; ink = glyph palette; body = the visible ivory side; back = the coloured underside (seen on the edges)
export const TILE_SETS = {
  ivory: {
    name: "Ivory", paper: "#f6f0dc", paper2: "#e9e0c4", edge: "rgba(120,100,70,.45)", body: 0xf1e9d0, back: 0x2f7d52,
    dots: ["#1c58a3", "#f6f0dc", "#c0392b"], bam: ["#2c7a33", "#18501f"], bamBird: ["#2c7a33", "#d9822b"],
    charNum: "#1f2d4a", charWan: "#b3302a", wind: "#22304d", dragonR: "#c0392b", dragonG: "#1c8a4a", dragonW: "#2a66ad",
    flower: ["#d9608a", "#8c62d6", "#e0a22d", "#3fae60"], season: ["#3f9a3a", "#e48a1f", "#c0562b", "#3a86cf"], text: "#3b3320", chip: "#fff6d6",
  },
  jade: {
    name: "Jade", paper: "#e3f0e2", paper2: "#c9e0cb", edge: "rgba(40,90,70,.5)", body: 0xcfe6d4, back: 0x1b5a45,
    dots: ["#14507a", "#e3f0e2", "#b83a2e"], bam: ["#1f7a3a", "#0f4a22"], bamBird: ["#1f7a3a", "#d9822b"],
    charNum: "#12304a", charWan: "#a8322a", wind: "#133a55", dragonR: "#b83a2e", dragonG: "#12803f", dragonW: "#1f5f9e",
    flower: ["#d4527f", "#7a58c8", "#d19a1f", "#2fa457"], season: ["#2f8f3a", "#dc7f17", "#b94d24", "#2f7ec4"], text: "#1d3a30", chip: "#f2fff0",
  },
  onyx: {
    name: "Onyx", paper: "#242a38", paper2: "#171b26", edge: "rgba(255,255,255,.2)", body: 0x2a303f, back: 0xc9a13e,
    dots: ["#6fc2ff", "#242a38", "#ff7a66"], bam: ["#5fdc7a", "#2c9c4a"], bamBird: ["#5fdc7a", "#ffb04a"],
    charNum: "#ffd36a", charWan: "#ff8a74", wind: "#bcd7ff", dragonR: "#ff6b57", dragonG: "#4fe08a", dragonW: "#7fc0ff",
    flower: ["#ff8ab4", "#b894ff", "#ffc24a", "#6fe08c"], season: ["#6fe08c", "#ffa83a", "#ff8a5a", "#7fc4ff"], text: "#e8edf7", chip: "#3a4256",
  },
};
export const TILE_SET_ORDER = ["ivory", "jade", "onyx"];
export const DEFAULT_TILE_SET = "ivory";

const css = (hex) => "#" + (hex & 0xffffff).toString(16).padStart(6, "0");
export const hexCss = css;
export const swatchCss = (th) => `background:linear-gradient(135deg,${css(th.felt)} 0 62%,${css(th.trim)} 62% 70%,${css(th.frame)} 70%)`;
export const tileSwatchCss = (ts) => `background:linear-gradient(135deg,${ts.paper} 0 60%,${css(ts.back)} 60%);border-color:rgba(255,255,255,.18)`;

// ── atlas ────────────────────────────────────────────────────────────────────
export const ATLAS = { cols: 7, rows: 6, cw: 224, ch: 252 };
export const kindCell = (kind) => ({ col: kind % ATLAS.cols, row: Math.floor(kind / ATLAS.cols) });

const SANS = "'Segoe UI',system-ui,-apple-system,Roboto,sans-serif";
const CJK = "'Microsoft YaHei','PingFang SC','Noto Sans CJK SC','Noto Sans SC','Hiragino Sans GB','SimSun','Segoe UI',system-ui,sans-serif";
let _cjk = null;
function hasCjk() {   // does this device render 萬 differently from the "missing glyph" box?
  if (_cjk != null) return _cjk;
  try {
    const c = document.createElement("canvas"); c.width = 64; c.height = 64; const g = c.getContext("2d", { willReadFrequently: true });
    const sample = (ch) => { g.clearRect(0, 0, 64, 64); g.fillStyle = "#000"; g.font = "48px " + CJK; g.textBaseline = "middle"; g.fillText(ch, 4, 32); return Array.from(g.getImageData(0, 0, 64, 64).data.filter((v, i) => i % 4 === 3)).join(","); };
    const a = sample("萬"), b = sample("發"), box = sample("");
    _cjk = a !== box && b !== box && a !== b;
  } catch (e) { _cjk = true; }
  return _cjk;
}
function rr(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
const PIPS = {
  1: [[1, 1]], 2: [[1, 0], [1, 2]], 3: [[0, 0], [1, 1], [2, 2]], 4: [[0, 0], [2, 0], [0, 2], [2, 2]], 5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
  6: [[0, 0], [2, 0], [0, 1], [2, 1], [0, 2], [2, 2]], 7: [[0, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [2, 2]],
  8: [[0, 0], [1, 0], [2, 0], [0, 1], [2, 1], [0, 2], [1, 2], [2, 2]], 9: [[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2], [2, 2]],
};
const NUM_COLOR = (P, suit) => (suit === "dots" ? P.dots[0] : suit === "bam" ? P.bam[0] : P.charWan);

function drawPaper(g, W, H, P) {
  rr(g, 3, 3, W - 6, H - 6, 22); const grad = g.createLinearGradient(0, 0, W * 0.5, H);
  grad.addColorStop(0, P.paper); grad.addColorStop(1, P.paper2); g.fillStyle = grad; g.fill();
  rr(g, 11, 11, W - 22, H - 22, 16); g.lineWidth = 2.5; g.strokeStyle = P.edge; g.stroke();
}
function badge(g, n, suit, W, H, P) {   // a big corner numeral: the quickest read at phone size
  g.save(); g.textAlign = "center"; g.textBaseline = "middle";
  g.font = "900 " + Math.round(H * 0.25) + "px " + SANS; g.fillStyle = NUM_COLOR(P, suit);
  g.lineWidth = Math.round(H * 0.02); g.strokeStyle = P.paper; g.lineJoin = "round";
  g.strokeText(String(n), W * 0.2, H * 0.17); g.fillText(String(n), W * 0.2, H * 0.17); g.restore();
}
function dot(g, x, y, r, P) {
  g.beginPath(); g.arc(x, y, r, 0, 7); g.fillStyle = P.dots[0]; g.fill();
  g.beginPath(); g.arc(x, y, r * 0.64, 0, 7); g.fillStyle = P.dots[1]; g.fill();
  g.beginPath(); g.arc(x, y, r * 0.36, 0, 7); g.fillStyle = P.dots[2]; g.fill();
}
function drawDots(g, n, W, H, P, corner) {
  const x0 = W * 0.2, x1 = W * 0.8, y0 = H * (corner ? 0.3 : 0.2), y1 = H * 0.86;
  const xs = [x0 + (x1 - x0) * 0.1, (x0 + x1) / 2, x1 - (x1 - x0) * 0.1], ys = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1];
  const r = n === 1 ? W * 0.3 : n <= 3 ? W * 0.17 : n <= 6 ? W * 0.145 : W * 0.115;
  if (n === 1) { dot(g, W / 2, H * (corner ? 0.58 : 0.5), r, P); return; }
  for (const [c, rw] of PIPS[n]) dot(g, xs[c], ys[rw], r, P);
}
function stick(g, x, y, h, w, P, tint) {
  rr(g, x - w / 2, y - h / 2, w, h, w / 2); g.fillStyle = tint || P.bam[0]; g.fill();
  g.fillStyle = P.bam[1]; g.fillRect(x - w / 2, y - h * 0.04, w, h * 0.08);
  g.fillStyle = "rgba(255,255,255,.28)"; g.fillRect(x - w / 2 + w * 0.18, y - h / 2 + h * 0.08, w * 0.14, h * 0.84);
}
function drawBamboo(g, n, W, H, P, corner) {
  if (n === 1) {   // the bird
    const cx = W * 0.5, cy = H * (corner ? 0.6 : 0.52);
    g.fillStyle = P.bamBird[0]; g.beginPath(); g.ellipse(cx, cy, W * 0.2, H * 0.22, 0, 0, 7); g.fill();
    g.fillStyle = P.bam[1]; g.beginPath(); g.ellipse(cx - W * 0.04, cy + H * 0.02, W * 0.1, H * 0.13, 0.5, 0, 7); g.fill();
    g.fillStyle = P.bamBird[0]; g.beginPath(); g.arc(cx + W * 0.1, cy - H * 0.2, W * 0.1, 0, 7); g.fill();
    g.fillStyle = P.bamBird[1]; g.beginPath(); g.moveTo(cx + W * 0.17, cy - H * 0.22); g.lineTo(cx + W * 0.3, cy - H * 0.18); g.lineTo(cx + W * 0.17, cy - H * 0.14); g.closePath(); g.fill();
    g.fillStyle = P.paper; g.beginPath(); g.arc(cx + W * 0.115, cy - H * 0.22, W * 0.03, 0, 7); g.fill();
    g.fillStyle = "#111"; g.beginPath(); g.arc(cx + W * 0.12, cy - H * 0.22, W * 0.014, 0, 7); g.fill();
    g.strokeStyle = P.bamBird[1]; g.lineWidth = W * 0.03; g.beginPath(); g.moveTo(cx - W * 0.2, cy + H * 0.2); g.lineTo(cx - W * 0.3, cy + H * 0.34); g.moveTo(cx - W * 0.12, cy + H * 0.2); g.lineTo(cx - W * 0.2, cy + H * 0.36); g.stroke();
    return;
  }
  const x0 = W * 0.22, x1 = W * 0.78, y0 = H * (corner ? 0.33 : 0.22), y1 = H * 0.85;
  const xs = [x0, (x0 + x1) / 2, x1], ys = [y0 + (y1 - y0) * 0.14, (y0 + y1) / 2, y1 - (y1 - y0) * 0.14];
  const h = n <= 3 ? (y1 - y0) * 0.36 : n <= 6 ? (y1 - y0) * 0.3 : (y1 - y0) * 0.27, w = Math.max(W * 0.08, h * 0.26);
  PIPS[n].forEach(([c, rw]) => stick(g, xs[c], ys[rw], h, w, P, ((n === 5 || n === 7) && c === 1 && rw === 1) ? P.dragonR : null));
}
function drawChar(g, n, W, H, P, cjk, corner) {
  g.textAlign = "center"; g.textBaseline = "middle";
  const numY = corner ? H * 0.2 : H * 0.28, wanY = corner ? H * 0.68 : H * 0.7;
  g.fillStyle = P.charNum; g.font = "900 " + Math.round(H * (corner ? 0.3 : 0.34)) + "px " + (cjk ? CJK : SANS);
  const han = ["", "一", "二", "三", "四", "五", "六", "七", "八", "九"][n];
  g.fillText(cjk ? han : String(n), W * (corner ? 0.62 : 0.5), numY);
  g.fillStyle = P.charWan;
  if (cjk) { g.font = "900 " + Math.round(H * 0.4) + "px " + CJK; g.fillText("萬", W / 2, wanY); }
  else { g.font = "900 " + Math.round(H * 0.22) + "px " + SANS; g.fillText("WAN", W / 2, wanY); }
}
function drawWind(g, d, W, H, P, cjk) {
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = P.wind;
  const han = { e: "東", s: "南", w: "西", n: "北" }[d], name = { e: "EAST", s: "SOUTH", w: "WEST", n: "NORTH" }[d];
  if (cjk) { g.font = "900 " + Math.round(H * 0.5) + "px " + CJK; g.fillText(han, W / 2, H * 0.44); g.font = "800 " + Math.round(H * 0.17) + "px " + SANS; g.fillText(name, W / 2, H * 0.83); }
  else { g.font = "900 " + Math.round(H * 0.6) + "px " + SANS; g.fillText(d.toUpperCase(), W / 2, H * 0.44); g.font = "800 " + Math.round(H * 0.17) + "px " + SANS; g.fillText(name, W / 2, H * 0.83); }
}
function drawDragon(g, d, W, H, P, cjk) {
  g.textAlign = "center"; g.textBaseline = "middle";
  if (d === "w") {
    g.strokeStyle = P.dragonW; g.lineWidth = W * 0.07; rr(g, W * 0.2, H * 0.17, W * 0.6, H * 0.66, 12); g.stroke();
    g.lineWidth = W * 0.022; rr(g, W * 0.28, H * 0.25, W * 0.44, H * 0.5, 7); g.stroke(); return;
  }
  const col = d === "r" ? P.dragonR : P.dragonG, ch = d === "r" ? "中" : "發";
  g.fillStyle = col;
  if (cjk) { g.font = "900 " + Math.round(H * 0.62) + "px " + CJK; g.fillText(ch, W / 2, H * 0.5); }
  else { g.font = "900 " + Math.round(H * 0.2) + "px " + SANS; g.fillText(d === "r" ? "RED" : "GREEN", W / 2, H * 0.4); g.font = "900 " + Math.round(H * 0.2) + "px " + SANS; g.fillText("DRAGON", W / 2, H * 0.62); }
}
function drawFlower(g, n, W, H, P) {
  const col = P.flower[n - 1], cx = W / 2, cy = H * 0.42, R = W * 0.26;
  for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2 - Math.PI / 2; g.beginPath(); g.ellipse(cx + Math.cos(a) * R * 0.62, cy + Math.sin(a) * R * 0.62, R * 0.52, R * 0.32, a, 0, 7); g.fillStyle = col; g.fill(); }
  g.beginPath(); g.arc(cx, cy, R * 0.4, 0, 7); g.fillStyle = "#f4d152"; g.fill();
  g.fillStyle = "#3a3320"; g.font = "900 " + Math.round(H * 0.17) + "px " + SANS; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), cx, cy + 1);
  g.fillStyle = P.text; g.font = "800 " + Math.round(H * 0.105) + "px " + SANS; g.fillText("FLOWER", cx, H * 0.84);
}
function drawSeason(g, n, W, H, P) {
  const cx = W / 2, cy = H * 0.42, col = P.season[n - 1];
  g.lineCap = "round";
  if (n === 1) { g.strokeStyle = col; g.lineWidth = W * 0.045; g.beginPath(); g.moveTo(cx, cy + H * 0.18); g.lineTo(cx, cy - H * 0.06); g.stroke(); g.fillStyle = col; for (const s of [-1, 1]) { g.beginPath(); g.ellipse(cx + s * W * 0.12, cy - H * 0.04, W * 0.13, H * 0.065, s * 0.6, 0, 7); g.fill(); } }
  else if (n === 2) { g.fillStyle = col; g.beginPath(); g.arc(cx, cy, W * 0.14, 0, 7); g.fill(); g.strokeStyle = col; g.lineWidth = W * 0.04; for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; g.beginPath(); g.moveTo(cx + Math.cos(a) * W * 0.2, cy + Math.sin(a) * W * 0.2); g.lineTo(cx + Math.cos(a) * W * 0.29, cy + Math.sin(a) * W * 0.29); g.stroke(); } }
  else if (n === 3) { g.fillStyle = col; g.beginPath(); g.moveTo(cx, cy - H * 0.2); g.bezierCurveTo(cx + W * 0.3, cy - H * 0.1, cx + W * 0.3, cy + H * 0.12, cx, cy + H * 0.22); g.bezierCurveTo(cx - W * 0.3, cy + H * 0.12, cx - W * 0.3, cy - H * 0.1, cx, cy - H * 0.2); g.fill(); g.strokeStyle = P.paper; g.lineWidth = W * 0.025; g.beginPath(); g.moveTo(cx, cy - H * 0.16); g.lineTo(cx, cy + H * 0.2); g.stroke(); }
  else { g.strokeStyle = col; g.lineWidth = W * 0.04; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * W * 0.27, cy + Math.sin(a) * W * 0.27); g.stroke(); g.beginPath(); g.moveTo(cx + Math.cos(a) * W * 0.15, cy + Math.sin(a) * W * 0.15); g.lineTo(cx + Math.cos(a) * W * 0.15 + Math.cos(a + 1) * W * 0.07, cy + Math.sin(a) * W * 0.15 + Math.sin(a + 1) * W * 0.07); g.stroke(); } }
  g.fillStyle = P.text; g.textAlign = "center"; g.textBaseline = "middle"; g.font = "900 " + Math.round(H * 0.14) + "px " + SANS; g.fillText(String(n), W * 0.82, H * 0.17);
  g.font = "800 " + Math.round(H * 0.105) + "px " + SANS; g.fillText(["SPRING", "SUMMER", "AUTUMN", "WINTER"][n - 1], cx, H * 0.84);
}
function drawFace(g, kindName, W, H, P, cjk, corner) {
  let m;
  if ((m = /^dots(\d)$/.exec(kindName))) { if (corner) badge(g, +m[1], "dots", W, H, P); drawDots(g, +m[1], W, H, P, corner); }
  else if ((m = /^bam(\d)$/.exec(kindName))) { if (corner) badge(g, +m[1], "bam", W, H, P); drawBamboo(g, +m[1], W, H, P, corner); }
  else if ((m = /^char(\d)$/.exec(kindName))) { if (corner) badge(g, +m[1], "char", W, H, P); drawChar(g, +m[1], W, H, P, cjk, corner); }
  else if ((m = /^wind_(.)$/.exec(kindName))) drawWind(g, m[1], W, H, P, cjk);
  else if ((m = /^dragon_(.)$/.exec(kindName))) drawDragon(g, m[1], W, H, P, cjk);
  else if ((m = /^flower_(\d)$/.exec(kindName))) drawFlower(g, +m[1], W, H, P);
  else if ((m = /^season_(\d)$/.exec(kindName))) drawSeason(g, +m[1], W, H, P);
}
/** draw the whole 42-face atlas. kinds = FFG.sim.MahjongEngine.KINDS. In the character tiles the cell's corner numeral is
 *  the Arabic digit and the big glyph the Chinese numeral + 萬 (wan). Returns a canvas. */
export function drawAtlas(setKey, kinds, corner) {
  const P = TILE_SETS[setKey] || TILE_SETS[DEFAULT_TILE_SET], { cols, rows, cw, ch } = ATLAS, cjk = hasCjk();
  const cv = document.createElement("canvas"); cv.width = cols * cw; cv.height = rows * ch;
  const g = cv.getContext("2d");
  kinds.forEach((k, i) => {
    g.save(); g.translate((i % cols) * cw, Math.floor(i / cols) * ch);
    g.beginPath(); g.rect(0, 0, cw, ch); g.clip();
    drawPaper(g, cw, ch, P); drawFace(g, k, cw, ch, P, cjk, corner !== false);
    g.restore();
  });
  return cv;
}
/** one face as a small canvas (for DOM chips such as the matched-pairs list) */
export function drawFaceChip(setKey, kindName, kindsCorner, px) {
  const P = TILE_SETS[setKey] || TILE_SETS[DEFAULT_TILE_SET], W = ATLAS.cw, H = ATLAS.ch, cv = document.createElement("canvas");
  cv.width = px || 44; cv.height = Math.round((px || 44) * H / W);
  const g = cv.getContext("2d"); g.scale(cv.width / W, cv.height / H);
  drawPaper(g, W, H, P); drawFace(g, kindName, W, H, P, hasCjk(), kindsCorner !== false);
  return cv;
}
