// Colosseum — the interface's one visual language.
//
// Aged bronze, tooled dark leather, marble, deep red and pale gold; Roman
// capitals. Everything the HUD, the menus and the armoury draw comes from here:
//
//   * TOKENS     colours and a type scale that follows the window
//                (--u = clamp(10.5px, 1.25vmin, 20px); every size is in u, so
//                1080p gets ~13.5 px per u and a 390-px-tall phone 10.5 px)
//   * TEXTURES   painted once on canvases at load (the arena_paint.js pattern):
//                the 9-slice bronze-and-leather panel frame, the bronze plaque
//                button (plain / lit / red enamel / dead iron), the leather
//                field, the sunken bar channel, the red vexillum cloth with its
//                gold meander, a marble tablet. No file, no download, ~30 ms.
//   * COMPONENTS one injected stylesheet (index.html is not touched)
//   * ART        URLs of the renders baked from the game's own models
//                (assets/ui: busts, item icons, emblem silhouettes, beasts)
//   * FOCUS      arrow-key / gamepad focus movement for every menu
//
// Fonts: the two bundled SIL OFL faces in assets/ui/fonts (owner approved
// 2026-12-01): Cinzel (Roman inscriptional capitals) for titles, names, buttons
// and numbers; EB Garamond for body text, declared here a little larger
// (size-adjust) because its x-height is small next to Palatino. The system
// serif stack stays as the fallback while they load (font-display: swap).

import { ensureIconSprite } from "./icons.js";

export const UI_REV = 2;      // bump when anything under assets/ui is re-baked

const BUSTS = new Set(["murmillo", "thraex", "retiarius", "secutor", "hoplomachus", "dimachaerus", "paegniarius",
  "provocator", "crupellarius", "eques", "scissor", "minotaur"]);
const BARE = new Set(["murmillo", "thraex", "secutor", "hoplomachus", "provocator", "crupellarius", "eques"]);
const BEASTS = new Set(["panther", "tiger", "lion", "bison"]);
const ITEMS = new Set(["gladius", "rudis", "spatha", "sica", "trident", "hasta", "contus", "dimachaerus", "parmula",
  "scutum", "galea", "manica", "ocreae", "lorica", "subligaculum"]);

const v = `?v=${UI_REV}`;
/** Head-and-shoulders render of a gladiator type (bare = his helmet off). */
export function bustUrl(armatura, bare = false) {
  const a = BUSTS.has(armatura) ? armatura : "murmillo";
  return `assets/ui/busts/${a}${bare && BARE.has(a) ? "_bare" : ""}.webp${v}`;
}
/**
 * The player's own portrait. Since 2026-12-01 the player is always his own
 * body (view/cast.js PLAYER_BODY) wearing what he owns on it, never a type's
 * body, so his bust is his own too: bare-headed, or in the galea when he wears it.
 */
export function playerBustUrl(helmet = false) { return `assets/ui/busts/player${helmet ? "_galea" : ""}.webp${v}`; }
export function beastUrl(id) { return BEASTS.has(id) ? `assets/ui/beasts/${id}.webp${v}` : null; }
export function itemUrl(id) { return ITEMS.has(id) ? `assets/ui/items/${id}.webp${v}` : null; }

// Emblems drawn by hand where the type's defining object is a long, thin
// weapon: a render of a rudis or a trident shrinks to a one-pixel line at
// emblem size, so these two are bold vector silhouettes (64-unit grid).
const svgMask = (body) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="#fff">${body}</svg>`)}`;
const DRAWN_EMBLEMS = {
  // the trident head: three barbed tines on a crossbar, a stub of shaft
  retiarius: svgMask(`<path d="M32 1l6 10h-2.6v51h-6.8V11H26z"/><path d="M9.5 15h7v9q0 4 4 4h23q4 0 4-4v-9h7v11q0 9-9 9H18.5q-9 0-9-9z"/>
    <path d="M13 3l6 10.5h-2.5V18h-7v-4.5H7z"/><path d="M51 3l6 10.5h-2.5V18h-7v-4.5H45z"/>`),
  // two wooden practice swords crossed: blunt round tips, plain guards
  paegniarius: svgMask(`<g transform="rotate(40 32 32)"><rect x="27.5" y="2" width="9" height="40" rx="4.5"/><rect x="19" y="41" width="26" height="5.5" rx="2"/><rect x="29" y="46" width="6" height="10"/><circle cx="32" cy="58.5" r="4.2"/></g>
    <g transform="rotate(-40 32 32)"><rect x="27.5" y="2" width="9" height="40" rx="4.5"/><rect x="19" y="41" width="26" height="5.5" rx="2"/><rect x="29" y="46" width="6" height="10"/><circle cx="32" cy="58.5" r="4.2"/></g>`),
};
export function emblemUrl(armatura) {
  if (DRAWN_EMBLEMS[armatura]) return DRAWN_EMBLEMS[armatura];
  return BUSTS.has(armatura) ? `assets/ui/emblems/${armatura}.png${v}` : null;
}

/**
 * The bundled faces' folder, resolved from this module (works wherever the
 * page that imports the game lives).
 */
const FONT_DIR = (() => { try { return new URL("../../assets/ui/fonts/", import.meta.url).href; } catch (e) { return "assets/ui/fonts/"; } })();

/**
 * Text-size floors. Every size in the stylesheets is a multiple of --u; on a
 * phone --u bottoms out at 11 px, so 0.8u would be 8.8 px. Any font-size below
 * 1.15u gets a floor (11 px under 1u, 12 px up to 1.15u) — applied once, to
 * every stylesheet the interface injects.
 */
export function floorText(css) {
  return css.replace(/font-size:calc\(var\(--u\)\*([\d.]+)\)/g, (m, k) => {
    const f = +k;
    if (f >= 1.15) return m;
    return `font-size:max(${f < 1 ? 11 : 12}px,calc(var(--u)*${k}))`;
  });
}

/** A type emblem: the armatura's helmet / weapon silhouette tinted by CSS. */
export function emblem(armatura, cls = "") {
  const u = emblemUrl(armatura);
  if (!u) return `<span class="cl-emb cl-emb--paw ${cls}"><svg class="cl-ico"><use href="#cli-paw"/></svg></span>`;
  return `<span class="cl-emb ${cls}" style="--emb:url('${u}')"></span>`;
}

// ---------------------------------------------------------------------------
// Painters
// ---------------------------------------------------------------------------

function rng(seed) {
  let a = seed >>> 0;
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function cv(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }

/** Leather grain over a rect; `wrap` draws each speck at the tile's edges too. */
function leather(x, r, X, Y, W, H, wrap = false, base = ["#2a1a0e", "#1b1009"]) {
  const g = x.createLinearGradient(X, Y, X, Y + H);
  g.addColorStop(0, base[0]); g.addColorStop(1, base[1]);
  x.fillStyle = g; x.fillRect(X, Y, W, H);
  const n = Math.round(W * H / 18);
  for (let i = 0; i < n; i++) {
    const px = X + r() * W, py = Y + r() * H, s = 0.6 + r() * 1.6;
    x.globalAlpha = 0.05 + r() * 0.12;
    x.fillStyle = r() < 0.5 ? "#000" : "#6a4a2c";
    const dots = wrap ? [[0, 0], [W, 0], [-W, 0], [0, H], [0, -H]] : [[0, 0]];
    for (const [dx, dy] of dots) { x.beginPath(); x.ellipse(px + dx, py + dy, s, s * (0.5 + r() * 0.6), r() * 3, 0, 6.283); x.fill(); }
  }
  // soft creases
  for (let i = 0; i < W * H / 2600; i++) {
    x.globalAlpha = 0.06 + r() * 0.06;
    x.strokeStyle = r() < 0.5 ? "#000" : "#5a3c22";
    x.lineWidth = 0.6 + r();
    x.beginPath();
    const sx = X + r() * W, sy = Y + r() * H;
    x.moveTo(sx, sy); x.quadraticCurveTo(sx + (r() - 0.5) * 30, sy + (r() - 0.5) * 30, sx + (r() - 0.5) * 50, sy + (r() - 0.5) * 50);
    x.stroke();
  }
  x.globalAlpha = 1;
}

function bronzeGrad(x, x0, y0, x1, y1, lit = 1) {
  const g = x.createLinearGradient(x0, y0, x1, y1);
  const L = (c) => c;
  g.addColorStop(0, lit > 1 ? "#fff0bf" : "#f2d48c");
  g.addColorStop(0.18, lit > 1 ? "#e9c272" : "#c79546");
  g.addColorStop(0.5, lit > 1 ? "#a8722e" : "#8a5a24");
  g.addColorStop(0.78, L("#4c2e10"));
  g.addColorStop(1, lit > 1 ? "#b98a40" : "#7a5020");
  return g;
}

function hammer(x, r, X, Y, W, H, n, a = 0.1) {
  for (let i = 0; i < n; i++) {
    x.globalAlpha = a * (0.4 + r() * 0.8);
    x.fillStyle = r() < 0.5 ? "#2a1606" : "#ffe7b0";
    x.beginPath(); x.ellipse(X + r() * W, Y + r() * H, 0.6 + r() * 1.8, 0.5 + r() * 1.2, r() * 3, 0, 6.283); x.fill();
  }
  x.globalAlpha = 1;
}

function stud(x, cx, cy, rad) {
  const g = x.createRadialGradient(cx - rad * 0.35, cy - rad * 0.4, rad * 0.1, cx, cy, rad);
  g.addColorStop(0, "#fff3c8"); g.addColorStop(0.35, "#d6a552"); g.addColorStop(0.8, "#6a4214"); g.addColorStop(1, "#2a1606");
  x.fillStyle = "rgba(0,0,0,.55)"; x.beginPath(); x.arc(cx + 0.8, cy + 1.2, rad, 0, 6.283); x.fill();
  x.fillStyle = g; x.beginPath(); x.arc(cx, cy, rad, 0, 6.283); x.fill();
}

/** The 9-slice panel: bronze rim, gold fillet, tooled leather band, corner studs. */
function paintFrame() {
  const S = 192, R = rng(11);
  const [c, x] = cv(S, S);
  leather(x, R, 0, 0, S, S);
  const ch = 7;   // chamfer
  const oct = (i) => { x.moveTo(i + ch, i); x.lineTo(S - i - ch, i); x.lineTo(S - i, i + ch); x.lineTo(S - i, S - i - ch); x.lineTo(S - i - ch, S - i); x.lineTo(i + ch, S - i); x.lineTo(i, S - i - ch); x.lineTo(i, i + ch); x.closePath(); };
  // shadow the rim casts on the leather
  x.save(); x.beginPath(); x.rect(0, 0, S, S); x.rect(13, 13, S - 26, S - 26);
  x.restore();
  x.strokeStyle = "rgba(0,0,0,.65)"; x.lineWidth = 6; x.strokeRect(16, 16, S - 32, S - 32);
  // the rim
  x.beginPath(); oct(0); x.moveTo(13, 13); x.lineTo(13, S - 13); x.lineTo(S - 13, S - 13); x.lineTo(S - 13, 13); x.closePath();
  x.fillStyle = bronzeGrad(x, 0, 0, S, S); x.fill("evenodd");
  x.save(); x.beginPath(); oct(0); x.rect(13, 13, S - 26, S - 26); x.clip("evenodd");
  hammer(x, R, 0, 0, S, S, 900, 0.16);
  // verdigris in the corners
  for (let i = 0; i < 26; i++) { x.globalAlpha = 0.08 + R() * 0.1; x.fillStyle = "#4f7a62"; const cx = R() < 0.5 ? R() * 30 : S - R() * 30, cy = R() < 0.5 ? R() * 30 : S - R() * 30; x.beginPath(); x.arc(cx, cy, 1 + R() * 4, 0, 6.283); x.fill(); }
  x.globalAlpha = 1; x.restore();
  // bevels: outer light top-left, inner dark top-left (the rim stands proud)
  x.lineWidth = 1.4;
  x.strokeStyle = "rgba(255,236,190,.75)"; x.beginPath(); x.moveTo(1, S - ch - 1); x.lineTo(1, ch + 1); x.lineTo(ch + 1, 1); x.lineTo(S - ch - 1, 1); x.stroke();
  x.strokeStyle = "rgba(20,10,2,.85)"; x.beginPath(); x.moveTo(S - 1, ch + 1); x.lineTo(S - 1, S - ch - 1); x.lineTo(S - ch - 1, S - 1); x.lineTo(ch + 1, S - 1); x.stroke();
  x.strokeStyle = "rgba(20,10,2,.8)"; x.beginPath(); x.moveTo(13, S - 13); x.lineTo(13, 13); x.lineTo(S - 13, 13); x.stroke();
  x.strokeStyle = "rgba(255,226,160,.55)"; x.beginPath(); x.moveTo(S - 13, 13); x.lineTo(S - 13, S - 13); x.lineTo(13, S - 13); x.stroke();
  // gold fillet
  x.strokeStyle = "#e2b659"; x.lineWidth = 1.6; x.strokeRect(18.5, 18.5, S - 37, S - 37);
  x.strokeStyle = "rgba(0,0,0,.6)"; x.lineWidth = 1; x.strokeRect(20.5, 20.5, S - 41, S - 41);
  // tooled groove (pressed into the leather: dark line, light lip below)
  x.strokeStyle = "rgba(0,0,0,.7)"; x.lineWidth = 1.6; x.strokeRect(36, 36, S - 72, S - 72);
  x.strokeStyle = "rgba(150,110,70,.35)"; x.lineWidth = 1; x.strokeRect(37.5, 37.5, S - 75, S - 75);
  // tooled lozenges along the band at the corners
  for (const [cx, cy] of [[36, 36], [S - 36, 36], [36, S - 36], [S - 36, S - 36]]) {
    x.save(); x.translate(cx, cy); x.rotate(Math.PI / 4);
    x.fillStyle = "rgba(0,0,0,.55)"; x.fillRect(-4.5, -4.5, 9, 9);
    x.strokeStyle = "rgba(226,182,89,.55)"; x.lineWidth = 1; x.strokeRect(-4.5, -4.5, 9, 9);
    x.restore();
  }
  for (const [cx, cy] of [[6.5, 6.5], [S - 6.5, 6.5], [6.5, S - 6.5], [S - 6.5, S - 6.5]]) stud(x, cx, cy, 4.2);
  return c.toDataURL("image/png");
}

/** Seamless leather tile for panel fields. */
function paintLeather() {
  const [c, x] = cv(160, 160);
  leather(x, rng(5), 0, 0, 160, 160, true, ["#24170c", "#1f140b"]);
  return c.toDataURL("image/png");
}

/** Bronze plaque button. kind: plain | lit | red | off. */
function paintPlaque(kind = "plain") {
  const W = 240, H = 72, R = rng(kind.length * 31 + 3);
  const [c, x] = cv(W, H);
  const ch = 6, rim = 6;
  const shape = (i) => { x.beginPath(); x.moveTo(i + ch, i); x.lineTo(W - i - ch, i); x.lineTo(W - i, i + ch); x.lineTo(W - i, H - i - ch); x.lineTo(W - i - ch, H - i); x.lineTo(i + ch, H - i); x.lineTo(i, H - i - ch); x.lineTo(i, i + ch); x.closePath(); };
  // rim
  shape(0);
  if (kind === "off") { const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#8a7e6c"); g.addColorStop(0.5, "#4a4236"); g.addColorStop(1, "#2a241c"); x.fillStyle = g; }
  else x.fillStyle = bronzeGrad(x, 0, 0, W * 0.25, H * 1.4, kind === "lit" ? 2 : 1);
  x.fill();
  x.save(); shape(0); x.clip(); hammer(x, R, 0, 0, W, H, 500, kind === "off" ? 0.08 : 0.14); x.restore();
  // field
  shape(rim);
  const f = x.createLinearGradient(0, rim, 0, H - rim);
  if (kind === "red") { f.addColorStop(0, "#9a2a1c"); f.addColorStop(0.5, "#6e1610"); f.addColorStop(1, "#430b07"); }
  else if (kind === "off") { f.addColorStop(0, "#221d17"); f.addColorStop(1, "#15110d"); }
  else if (kind === "lit") { f.addColorStop(0, "#4e3418"); f.addColorStop(0.5, "#35210e"); f.addColorStop(1, "#24160a"); }
  else { f.addColorStop(0, "#3a2614"); f.addColorStop(0.5, "#2a1a0d"); f.addColorStop(1, "#1c1108"); }
  x.fillStyle = f; x.fill();
  x.save(); shape(rim); x.clip(); leather(x, R, rim, rim, W - 2 * rim, H - 2 * rim, false, kind === "red" ? ["rgba(0,0,0,0)", "rgba(0,0,0,0)"] : ["rgba(0,0,0,0)", "rgba(0,0,0,0)"]); x.restore();
  // inner bevel: the field is sunk into the rim
  x.lineWidth = 1.5;
  x.strokeStyle = "rgba(0,0,0,.75)"; x.beginPath(); x.moveTo(rim, H - rim - ch); x.lineTo(rim, rim + ch); x.lineTo(rim + ch, rim); x.lineTo(W - rim - ch, rim); x.stroke();
  x.strokeStyle = kind === "off" ? "rgba(200,190,170,.25)" : "rgba(255,226,160,.5)"; x.beginPath(); x.moveTo(W - rim, rim + ch); x.lineTo(W - rim, H - rim - ch); x.lineTo(W - rim - ch, H - rim); x.lineTo(rim + ch, H - rim); x.stroke();
  // outer bevel
  x.strokeStyle = kind === "off" ? "rgba(220,210,190,.35)" : "rgba(255,240,200,.8)"; x.lineWidth = 1.2;
  x.beginPath(); x.moveTo(1, H - ch); x.lineTo(1, ch); x.lineTo(ch, 1); x.lineTo(W - ch, 1); x.stroke();
  x.strokeStyle = "rgba(15,8,2,.9)"; x.beginPath(); x.moveTo(W - 1, ch); x.lineTo(W - 1, H - ch); x.lineTo(W - ch, H - 1); x.lineTo(ch, H - 1); x.stroke();
  if (kind === "lit" || kind === "red") {   // the gold inlay line
    x.strokeStyle = kind === "lit" ? "rgba(255,214,120,.85)" : "rgba(226,182,89,.8)"; x.lineWidth = 1;
    x.strokeRect(rim + 3.5, rim + 3.5, W - 2 * rim - 7, H - 2 * rim - 7);
  }
  if (kind !== "off") { stud(x, 15, H / 2, 3.4); stud(x, W - 15, H / 2, 3.4); }
  return c.toDataURL("image/png");
}

/** The sunken channel a bar runs in. */
function paintChannel() {
  const W = 64, H = 24, R = rng(19);
  const [c, x] = cv(W, H);
  x.fillStyle = bronzeGrad(x, 0, 0, 0, H); x.fillRect(0, 0, W, H);
  hammer(x, R, 0, 0, W, H, 120, 0.15);
  x.fillStyle = "#0b0704"; x.fillRect(3, 3, W - 6, H - 6);
  const g = x.createLinearGradient(0, 3, 0, H - 3); g.addColorStop(0, "rgba(0,0,0,.9)"); g.addColorStop(0.35, "rgba(0,0,0,0)"); g.addColorStop(1, "rgba(90,60,30,.25)");
  x.fillStyle = g; x.fillRect(3, 3, W - 6, H - 6);
  x.strokeStyle = "rgba(255,236,190,.7)"; x.lineWidth = 1; x.beginPath(); x.moveTo(0.5, H); x.lineTo(0.5, 0.5); x.lineTo(W, 0.5); x.stroke();
  x.strokeStyle = "rgba(10,5,0,.9)"; x.beginPath(); x.moveTo(W - 0.5, 0); x.lineTo(W - 0.5, H - 0.5); x.lineTo(0, H - 0.5); x.stroke();
  return c.toDataURL("image/png");
}

/** Red vexillum cloth with a gold meander top and bottom; tiles in x. */
function paintCloth() {
  const W = 256, H = 128, R = rng(23);
  const [c, x] = cv(W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, "#5c0e0a"); g.addColorStop(0.45, "#8e1a12"); g.addColorStop(0.6, "#7c150f"); g.addColorStop(1, "#4a0b08");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  // weave
  for (let i = 0; i < 1800; i++) { x.globalAlpha = 0.05 + R() * 0.06; x.fillStyle = R() < 0.5 ? "#000" : "#d05a40"; x.fillRect((R() * W) | 0, (R() * H) | 0, 1, 2 + R() * 4); }
  for (let y = 0; y < H; y += 2) { x.globalAlpha = 0.05; x.fillStyle = "#000"; x.fillRect(0, y, W, 1); }
  x.globalAlpha = 1;
  // gold borders with the meander
  const band = (y0) => {
    x.fillStyle = "#2a0705"; x.fillRect(0, y0, W, 16);
    x.strokeStyle = "#d8ad4e"; x.lineWidth = 1.4;
    x.beginPath(); x.moveTo(0, y0 + 1); x.lineTo(W, y0 + 1); x.moveTo(0, y0 + 15); x.lineTo(W, y0 + 15); x.stroke();
    x.lineWidth = 1.8; x.beginPath();
    for (let u = 0; u < W; u += 16) {           // one key per 16 px
      const a = u, b = y0 + 12.5, t = y0 + 3.5;
      x.moveTo(a, b); x.lineTo(a, t); x.lineTo(a + 11, t); x.lineTo(a + 11, b - 4); x.lineTo(a + 5, b - 4); x.lineTo(a + 5, t + 4);
      x.moveTo(a + 11, b - 4); x.lineTo(a + 11, b); x.lineTo(a + 16, b);
    }
    x.stroke();
  };
  band(0); band(H - 16);
  return c.toDataURL("image/png");
}

/** A pale marble tablet (tiles in x). */
function paintMarble() {
  const W = 256, H = 96, R = rng(29);
  const [c, x] = cv(W, H);
  const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#efe7d6"); g.addColorStop(1, "#d9cdb3");
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) { x.globalAlpha = 0.04 + R() * 0.08; x.fillStyle = R() < 0.6 ? "#9b8b70" : "#fff"; x.beginPath(); x.ellipse(R() * W, R() * H, 2 + R() * 10, 1 + R() * 5, R() * 3, 0, 6.283); x.fill(); }
  for (let i = 0; i < 6; i++) {
    x.globalAlpha = 0.12 + R() * 0.2; x.strokeStyle = "#8c7b62"; x.lineWidth = 0.6 + R() * 1.4;
    x.beginPath(); let px = R() * W, py = 0; x.moveTo(px, py);
    for (let k = 0; k < 10; k++) { px += (R() - 0.3) * 30; py += H / 10; x.lineTo(px, py); }
    x.stroke();
  }
  x.globalAlpha = 1;
  return c.toDataURL("image/jpeg", 0.86);
}

// ---------------------------------------------------------------------------
// Stylesheet
// ---------------------------------------------------------------------------

const fontFaces = () => String.raw`
@font-face{font-family:"CL Cinzel";font-style:normal;font-weight:400 900;font-display:swap;src:url("${FONT_DIR}cinzel-latin.woff2") format("woff2")}
@font-face{font-family:"CL Garamond";font-style:normal;font-weight:400 800;font-display:swap;size-adjust:112%;src:url("${FONT_DIR}ebgaramond-latin.woff2") format("woff2")}
@font-face{font-family:"CL Garamond";font-style:italic;font-weight:400 800;font-display:swap;size-adjust:112%;src:url("${FONT_DIR}ebgaramond-italic-latin.woff2") format("woff2")}
`;

const CSS = String.raw`
:root{
  /* the type unit: ~11 px on a phone or a small window, ~13.5 px at 1536x864
     CSS, ~16 px at 2048x1064, ~19 px at 2560x1330 (grows with the window) */
  --u:clamp(11px,calc(1.25vmin + 2.7px),24px);
  --f-cap:"CL Cinzel","Cinzel","Trajan Pro","Palatino Linotype","Book Antiqua",Palatino,"Noto Serif",Georgia,serif;
  --f-body:"CL Garamond","EB Garamond","Palatino Linotype","Book Antiqua",Palatino,"Iowan Old Style","Noto Serif",Georgia,"Times New Roman",serif;
  --gold:#e2b659; --gold-hi:#ffe7a6; --gold-deep:#a8742a; --bronze:#b8873e; --bronze-dk:#5a3812;
  --marble:#efe6d2; --stone:#c9b891; --dim:#a8977a; --faint:#857458;
  --crimson:#b3261e; --crimson-dk:#7a1410; --blood:#e0553f; --steel:#8fa5bb; --stam:#e6d08a;
  --panel:#17100a; --ink:#0b0704;
}
.cl-root{font-family:var(--f-body);color:var(--marble);-webkit-font-smoothing:antialiased;font-variant-numeric:lining-nums tabular-nums}
.cl-root *{box-sizing:border-box}
.cl-caps{font-family:var(--f-cap);text-transform:uppercase;letter-spacing:.14em;font-weight:700}
.cl-gilt{background:linear-gradient(180deg,#fff4cf 0%,#f2cf7c 38%,#c48a32 62%,#8a5420 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.cl-ico{width:1em;height:1em;display:inline-block;vertical-align:-.14em;flex:none;fill:currentColor}
.cl-kicker{font-family:var(--f-cap);text-transform:uppercase;letter-spacing:.32em;font-size:calc(var(--u)*1.02);color:var(--faint);font-weight:700}
.cl-sub{font-family:var(--f-body);font-style:italic;letter-spacing:0;text-transform:none;font-weight:400;color:var(--dim);font-size:calc(var(--u)*1.06);line-height:1.3}

/* --- the framed panel --------------------------------------------------- */
.cl-panel{position:relative;border-style:solid;border-width:calc(var(--u)*2.3);border-image:var(--cl-frame) 56 / calc(var(--u)*2.3) stretch;
  background:radial-gradient(ellipse at 50% 30%,rgba(70,44,22,.35),rgba(0,0,0,.25) 80%),var(--cl-leather) repeat;background-clip:padding-box;
  box-shadow:0 calc(var(--u)*1) calc(var(--u)*4) rgba(0,0,0,.7)}
.cl-panel--thin{border-width:calc(var(--u)*1.5);border-image:var(--cl-frame) 56 / calc(var(--u)*1.5) stretch}
.cl-rule{display:flex;align-items:center;gap:calc(var(--u)*.8);color:var(--gold);margin:calc(var(--u)*.7) 0 calc(var(--u)*1.1)}
.cl-rule::before,.cl-rule::after{content:"";flex:1;height:2px;background:linear-gradient(90deg,transparent,var(--gold-deep) 20%,var(--gold) 50%,var(--gold-deep) 80%,transparent);box-shadow:0 1px 0 rgba(0,0,0,.6)}
.cl-rule .cl-ico{font-size:calc(var(--u)*2.6)}
.cl-h{font-family:var(--f-cap);text-transform:uppercase;font-weight:700;letter-spacing:.1em;font-size:calc(var(--u)*2.5);line-height:1.05;margin:calc(var(--u)*.25) 0 0}
.cl-h2{font-family:var(--f-cap);text-transform:uppercase;font-weight:700;letter-spacing:.24em;font-size:calc(var(--u)*1.1);color:var(--gold);display:flex;align-items:center;gap:calc(var(--u)*.7);margin:calc(var(--u)*1.2) 0 calc(var(--u)*.6)}
.cl-h2::after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(226,182,89,.55),transparent)}

/* --- plaque buttons ------------------------------------------------------ */
.cl-btn{position:relative;display:flex;align-items:center;gap:calc(var(--u)*1);width:100%;min-height:max(44px,calc(var(--u)*3.6));
  margin:0 0 calc(var(--u)*.55);padding:calc(var(--u)*.35) calc(var(--u)*1.2) calc(var(--u)*.35) calc(var(--u)*1.6);
  border-style:solid;border-width:calc(var(--u)*.75);border-image:var(--cl-plaque) 24 fill / calc(var(--u)*.75) stretch;
  background:none;color:var(--marble);font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.12em;
  font-size:calc(var(--u)*1.2);text-align:left;cursor:pointer;text-shadow:0 1px 2px #000,0 0 6px rgba(0,0,0,.6);
  transition:transform .12s ease,filter .12s ease;outline:none;-webkit-tap-highlight-color:transparent}
.cl-btn > .cl-btxt{display:flex;flex-direction:column;min-width:0;flex:1}
.cl-btn .cl-sub{margin-top:.1em}
.cl-btn > .cl-ico{font-size:calc(var(--u)*1.7);color:var(--gold);filter:drop-shadow(0 1px 1px #000)}
.cl-btn:hover,.cl-btn.is-focus{border-image-source:var(--cl-plaque-lit);color:#fff3d4;transform:scale(1.02)}
.cl-kb .cl-btn:focus{border-image-source:var(--cl-plaque-lit);color:#fff3d4;box-shadow:0 0 0 2px var(--ink),0 0 0 calc(2px + var(--u)*.22) var(--gold),0 0 calc(var(--u)*1.4) rgba(226,182,89,.55)}
.cl-btn:active{transform:translateY(1px) scale(1.0)}
.cl-btn--accent{border-image-source:var(--cl-plaque-red);color:#fff1cf}
.cl-btn--accent:hover,.cl-btn--accent.is-focus,.cl-kb .cl-btn--accent:focus{border-image-source:var(--cl-plaque-red);filter:brightness(1.18) saturate(1.05)}
.cl-btn--accent .cl-sub{color:#e8c9a0}
.cl-btn[disabled],.cl-btn.is-off{border-image-source:var(--cl-plaque-off);color:#8c8170;cursor:not-allowed;transform:none;filter:none;text-shadow:0 1px 1px #000}
.cl-btn[disabled] .cl-ico,.cl-btn.is-off .cl-ico{color:#6f6556}
.cl-btn[disabled] .cl-sub{color:#7a705f}
.cl-btn--small{min-height:max(40px,calc(var(--u)*2.8));font-size:calc(var(--u)*1.0);padding-left:calc(var(--u)*1.1)}
.cl-btn--center{justify-content:center;text-align:center}
.cl-btn--center > .cl-btxt{align-items:center;flex:none}
.cl-row{display:flex;gap:calc(var(--u)*.7);flex-wrap:wrap}
.cl-row > .cl-btn{flex:1 1 0;width:auto;margin:0}

/* --- keycaps -------------------------------------------------------------- */
.cl-key{display:inline-flex;align-items:center;justify-content:center;gap:.2em;min-width:1.75em;height:1.6em;padding:0 .45em;margin:0 .12em;
  border-radius:.28em;border:1px solid #c49a52;background:linear-gradient(180deg,#5e4428 0%,#3a2612 60%,#2a1a0c 100%);
  box-shadow:0 .14em 0 #0d0703,0 .2em .4em rgba(0,0,0,.6),inset 0 1px 0 rgba(255,232,176,.45);
  color:#fff0cf;font-family:var(--f-cap);font-weight:700;font-size:max(11px,.86em);letter-spacing:.06em;line-height:1;vertical-align:.06em;text-transform:uppercase;text-shadow:0 1px 1px #000}
.cl-key .cl-ico{font-size:1.1em}

/* --- framed bars ------------------------------------------------------- */
.cl-bar{position:relative;border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch;overflow:hidden}
.cl-bar > i{position:absolute;inset:0;transform-origin:0 50%;will-change:transform}
.cl-bar > .g{background:linear-gradient(180deg,#fff2d8,#f0c8a0);opacity:.75;transition:transform .45s cubic-bezier(.3,.1,.3,1) .4s}
.cl-bar > .f{transition:transform .12s linear}
.cl-bar--hp > .f{background:linear-gradient(180deg,#ff8a6a 0%,#e0553f 18%,#b3261e 55%,#7a1410 100%)}
.cl-bar--st > .f{background:linear-gradient(180deg,#fff6d2 0%,#f0dc96 30%,#d8b660 70%,#9a7a34 100%)}
.cl-bar--sh > .f{background:linear-gradient(180deg,#dbe8f4 0%,#8fa5bb 45%,#4a5a6b 100%)}
.cl-bar--xp > .f{background:linear-gradient(180deg,#ffe9a8 0%,#e2b659 45%,#8a5a20 100%)}
.cl-bar--bad > .f{background:linear-gradient(180deg,#ff8a6a 0%,#c0432c 50%,#6e1610 100%)}
.cl-bar--ok > .f{background:linear-gradient(180deg,#e8f0b0 0%,#a8b860 50%,#5a6a26 100%)}
.cl-bar::after{content:"";position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(180deg,rgba(255,255,255,.28),rgba(255,255,255,0) 45%,rgba(0,0,0,.25)),
  repeating-linear-gradient(90deg,transparent 0 calc(25% - 1.5px),rgba(10,5,0,.75) calc(25% - 1.5px) 25%)}
.cl-bar--plain::after{background:linear-gradient(180deg,rgba(255,255,255,.28),rgba(255,255,255,0) 45%,rgba(0,0,0,.25))}
.cl-bar.is-ex{box-shadow:0 0 0 2px var(--crimson),0 0 calc(var(--u)*.8) rgba(224,85,63,.8);animation:clPulse .55s ease-in-out infinite alternate}
.cl-bar.is-ex > .f{background:linear-gradient(180deg,#ffb08a,#e0553f 50%,#8a1e14)}
.cl-bar.is-low{animation:clPulse .5s ease-in-out infinite alternate}
@keyframes clPulse{from{filter:brightness(1)}to{filter:brightness(1.45)}}

/* --- level pips: one bronze cell per level up to the rank's ceiling; the
   cell being trained fills with that level's progress ------------------- */
.cl-pips{display:flex;gap:max(2px,calc(var(--u)*.18));height:calc(var(--u)*1.0)}
.cl-pip{position:relative;flex:1;min-width:0;border-style:solid;border-width:2px;border-image:var(--cl-chan) 8 fill / 2px stretch;overflow:hidden}
.cl-pip > i{position:absolute;inset:0;transform-origin:0 50%;background:linear-gradient(180deg,#fff0bf 0%,#f2cf7c 30%,#c48a32 70%,#7a4c18 100%);box-shadow:inset 0 1px 0 rgba(255,255,255,.45)}
.cl-pip.is-part > i{background:linear-gradient(180deg,#d8c08a,#8a6a34);opacity:.8}
.cl-pip.is-cap{border-image-source:var(--cl-plaque-off)}

/* --- medallions, emblems, busts ---------------------------------------- */
.cl-medal{position:relative;border-radius:50%;flex:none;border:calc(var(--u)*.42) solid transparent;
  background:var(--bust,none) 50% 30%/cover no-repeat padding-box,radial-gradient(circle at 50% 38%,#6a3a1e,#2a140a 62%,#120904) padding-box,
  conic-gradient(from 200deg,#fff0bf,#a8722e,#f2d48c,#4c2e10,#e2b659,#7a5020,#fff0bf) border-box;
  box-shadow:0 0 0 1px #1a0d04,0 calc(var(--u)*.3) calc(var(--u)*.9) rgba(0,0,0,.7),inset 0 0 calc(var(--u)*.6) rgba(0,0,0,.8)}
.cl-medal--foe{background:var(--bust,none) 50% 30%/cover no-repeat padding-box,radial-gradient(circle at 50% 38%,#7a2416,#2a0a06 62%,#120403) padding-box,
  conic-gradient(from 200deg,#fff0bf,#a8722e,#f2d48c,#4c2e10,#e2b659,#7a5020,#fff0bf) border-box}
.cl-emb{display:inline-block;flex:none;width:1em;height:1em;background:linear-gradient(180deg,#fff0bf,#e2b659 45%,#a8742a);
  -webkit-mask:var(--emb) center/contain no-repeat;mask:var(--emb) center/contain no-repeat}
.cl-emb--paw{background:none;-webkit-mask:none;mask:none;color:var(--gold)}
.cl-emb--paw .cl-ico{width:100%;height:100%}
.cl-roundel{display:inline-flex;align-items:center;justify-content:center;border-radius:50%;flex:none;
  background:radial-gradient(circle at 40% 35%,#4a2e16,#1a0f07 70%);border:2px solid var(--bronze);box-shadow:inset 0 0 0 1px rgba(0,0,0,.7),0 1px 3px rgba(0,0,0,.7)}
.cl-roundel > .cl-emb,.cl-roundel > .cl-ico{width:64%;height:64%}

/* --- coins ------------------------------------------------------------- */
.cl-coin{display:inline-flex;align-items:center;gap:.35em;color:var(--gold);font-family:var(--f-cap);font-weight:700;letter-spacing:.04em;white-space:nowrap}
.cl-coin .cl-ico{color:#f0c860;filter:drop-shadow(0 1px 1px rgba(0,0,0,.8))}
.cl-coin.is-poor{color:#8a6a5a}
.cl-coin.is-poor .cl-ico{color:#8a7a60}

/* --- tooltips ---------------------------------------------------------- */
.cl-tip{position:absolute;pointer-events:none;z-index:70;max-width:min(30em,46vw);padding:calc(var(--u)*.3) calc(var(--u)*.4);font-size:calc(var(--u)*1.05);line-height:1.5}
.cl-tip .cl-tip-name{font-family:var(--f-cap);text-transform:uppercase;letter-spacing:.12em;font-weight:700;color:var(--gold);font-size:calc(var(--u)*1.25)}
.cl-tip .cl-stat{display:grid;grid-template-columns:7.5em 1fr auto;align-items:center;gap:.6em;margin:.18em 0}
.cl-tip .cl-stat .cl-bar{height:calc(var(--u)*.75);border-width:2px;border-image-width:2px}
.cl-good{color:#b8d27a}.cl-bad{color:#f08a6a}

/* --- scrollbars inside panels --------------------------------------- */
.cl-scroll{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin;scrollbar-color:#8a5a24 rgba(0,0,0,.35)}
.cl-scroll::-webkit-scrollbar{width:8px}
.cl-scroll::-webkit-scrollbar-thumb{background:linear-gradient(90deg,#c79546,#6a4214);border-radius:4px}
.cl-scroll::-webkit-scrollbar-track{background:rgba(0,0,0,.35)}

/* --- range sliders and toggles ------------------------------------- */
.cl-range{-webkit-appearance:none;appearance:none;flex:1;height:max(32px,calc(var(--u)*2.4));background:transparent;cursor:pointer;margin:0;min-width:0}
.cl-range:focus{outline:none}
.cl-range::-webkit-slider-runnable-track{height:calc(var(--u)*.8);border-radius:calc(var(--u)*.4);border:1px solid #6a4214;
  background:linear-gradient(90deg,#e2b659 0,#a8742a var(--p,50%),#0d0805 var(--p,50%));box-shadow:inset 0 1px 3px rgba(0,0,0,.9),0 1px 0 rgba(255,226,160,.25)}
.cl-range::-webkit-slider-thumb{-webkit-appearance:none;width:max(22px,calc(var(--u)*1.9));height:max(22px,calc(var(--u)*1.9));margin-top:calc(var(--u)*-.6 - 1px);border-radius:50%;
  background:radial-gradient(circle at 38% 32%,#fff3c8,#d6a552 35%,#6a4214 80%,#2a1606);box-shadow:0 2px 4px rgba(0,0,0,.8),0 0 0 2px #2a1606}
.cl-range::-moz-range-track{height:calc(var(--u)*.8);border-radius:calc(var(--u)*.4);background:#0d0805;border:1px solid #6a4214}
.cl-range::-moz-range-progress{height:calc(var(--u)*.8);border-radius:calc(var(--u)*.4);background:linear-gradient(90deg,#e2b659,#a8742a)}
.cl-range::-moz-range-thumb{width:calc(var(--u)*1.8);height:calc(var(--u)*1.8);border-radius:50%;border:0;background:radial-gradient(circle at 38% 32%,#fff3c8,#d6a552 35%,#6a4214 80%)}
.cl-kb .cl-range:focus::-webkit-slider-thumb{box-shadow:0 0 0 2px #000,0 0 0 calc(2px + var(--u)*.25) var(--gold)}
.cl-seg{display:flex;gap:0;flex:1;border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch;padding:2px}
.cl-seg > button{flex:1;min-height:max(40px,calc(var(--u)*2.6));border:0;background:transparent;color:var(--dim);font-family:var(--f-cap);font-weight:700;
  letter-spacing:.12em;text-transform:uppercase;font-size:calc(var(--u)*.98);cursor:pointer;border-radius:2px;outline:none;padding:0 .4em}
.cl-seg > button:hover{color:var(--marble)}
.cl-seg > button.is-on{background:linear-gradient(180deg,#e9c272,#a8722e 60%,#6a4214);color:#1a0d04;text-shadow:0 1px 0 rgba(255,240,200,.5);box-shadow:inset 0 1px 0 rgba(255,240,200,.7),0 1px 3px rgba(0,0,0,.6)}
.cl-kb .cl-seg > button:focus{box-shadow:0 0 0 2px var(--gold)}

/* --- menu screens ---------------------------------------------------- */
#menu.cl-root{position:absolute;inset:0;display:none;pointer-events:auto;z-index:50;overflow:hidden}
.cl-screen{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;padding:calc(var(--u)*2.2) calc(var(--u)*2) calc(var(--u)*3.4)}
.cl-shade{background:linear-gradient(90deg,rgba(8,5,3,.72),rgba(8,5,3,.28) 32%,rgba(8,5,3,.28) 68%,rgba(8,5,3,.72))}
.cl-card{width:min(calc(var(--u)*56),94vw);max-height:100%;display:flex;flex-direction:column}
.cl-card--wide{width:min(calc(var(--u)*84),96vw)}
.cl-card > .cl-body{overflow-y:auto;min-height:0;padding:calc(var(--u)*.4) calc(var(--u)*.8) calc(var(--u)*.4) calc(var(--u)*.4);margin-right:calc(var(--u)*-.5)}
.cl-card .cl-head{padding:0 calc(var(--u)*.3) 0}
.cl-back{width:auto;margin:calc(var(--u)*.8) 0 0;align-self:flex-start;padding-right:calc(var(--u)*2)}

/* the title: the logo sits on a dark plate (a soft-edged shadow pool, so the
   podium wall and the banners behind never run through the letters), the
   subtitle on a red vexillum ribbon with gold meander edges */
.cl-title-wrap{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
  background:radial-gradient(ellipse at 50% 42%,rgba(10,7,4,.10),rgba(10,7,4,.22) 45%,rgba(6,4,2,.70) 82%)}
.cl-title-plate{position:relative;display:flex;flex-direction:column;align-items:center;padding:calc(var(--u)*1.4) calc(var(--u)*6) calc(var(--u)*.6)}
.cl-title-plate::before{content:"";position:absolute;inset:-12% -6% -8%;z-index:-1;pointer-events:none;
  background:radial-gradient(ellipse 50% 50% at 50% 50%,rgba(8,5,2,.84) 0%,rgba(8,5,2,.74) 45%,rgba(8,5,2,.38) 70%,rgba(8,5,2,0) 100%)}
.cl-logo{font-family:var(--f-cap);font-weight:800;text-transform:uppercase;letter-spacing:.1em;font-size:min(calc(var(--u)*7.4),11.5vw);line-height:1;padding-left:.1em;
  filter:drop-shadow(0 .025em 0 #3a1c06) drop-shadow(0 0 .02em #1a0c02) drop-shadow(0 .06em .1em rgba(0,0,0,.9))}
.cl-logo-sub{position:relative;margin-top:calc(var(--u)*.9);padding:calc(var(--u)*.95) calc(var(--u)*3.2) calc(var(--u)*.9);
  background:var(--cl-cloth) 0 50%/auto 100% repeat-x;box-shadow:0 calc(var(--u)*.3) calc(var(--u)*1.2) rgba(0,0,0,.7),0 0 0 1px #2a0705}
.cl-logo-sub::before,.cl-logo-sub::after{content:"";position:absolute;top:0;bottom:0;width:calc(var(--u)*1.4);background:inherit;background-size:auto 100%;
  clip-path:polygon(0 0,100% 0,100% 100%,0 100%,40% 50%)}
.cl-logo-sub::before{right:100%;transform:scaleX(1)}
.cl-logo-sub::after{left:100%;transform:scaleX(-1)}
.cl-logo-sub > span{display:block;font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.5em;padding-left:.5em;font-size:calc(var(--u)*1.55);line-height:1;
  color:#ffe7a6;text-shadow:0 1px 0 #3a0604,0 2px 4px rgba(0,0,0,.8)}
.cl-title-rule{width:min(calc(var(--u)*40),80vw);margin:calc(var(--u)*1.1) 0 calc(var(--u)*1.6)}
.cl-title-rule .cl-ico{font-size:calc(var(--u)*3.4)}
.cl-title-menu{width:min(calc(var(--u)*30),88vw)}
.cl-title-menu .cl-btn{font-size:calc(var(--u)*1.35)}
.cl-foot{position:absolute;left:calc(var(--u)*1.4);bottom:calc(var(--u)*1.1);font-size:calc(var(--u)*1.0);color:rgba(239,230,210,.6);letter-spacing:.2em;text-shadow:0 1px 3px #000}

/* the ludus */
.cl-hubtop{display:grid;grid-template-columns:auto 1fr auto;gap:calc(var(--u)*1.3);align-items:center}
.cl-hubtop .cl-medal{width:calc(var(--u)*7.5);height:calc(var(--u)*7.5)}
.cl-statline{display:flex;flex-wrap:wrap;gap:calc(var(--u)*.4) calc(var(--u)*1.4);font-size:calc(var(--u)*1.1);color:var(--stone);margin-top:calc(var(--u)*.4)}
.cl-statline > span{display:inline-flex;align-items:center;gap:.4em;white-space:nowrap}
.cl-statline .cl-ico{color:var(--gold)}
.cl-attrs{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(var(--u)*.5) calc(var(--u)*2);margin:calc(var(--u)*.4) 0 calc(var(--u)*.2)}
.cl-attr{display:grid;grid-template-columns:calc(var(--u)*1.8) 1fr auto;gap:calc(var(--u)*.6);align-items:center;font-size:calc(var(--u)*1.1)}
.cl-attr .cl-ico{font-size:calc(var(--u)*1.6);color:var(--gold)}
.cl-attr b{font-family:var(--f-cap);letter-spacing:.1em;font-size:calc(var(--u)*.98);color:var(--stone);text-transform:uppercase}
.cl-attr .cl-pips{margin-top:.3em}
.cl-attr .cl-lv{font-family:var(--f-cap);font-weight:700;font-size:calc(var(--u)*1.5);color:var(--marble)}
.cl-attr .cl-cap{font-size:calc(var(--u)*.95);color:var(--faint)}
.cl-dest{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--u)*.7)}
.cl-dest > .cl-btn{margin:0;flex-direction:column;align-items:center;justify-content:center;text-align:center;min-height:calc(var(--u)*7.8);padding:calc(var(--u)*.6) calc(var(--u)*.7);gap:calc(var(--u)*.3)}
.cl-dest > .cl-btn > .cl-ico{font-size:calc(var(--u)*2.5)}
.cl-dest > .cl-btn > .cl-btxt{align-items:center;flex:none}
.cl-dest > .cl-btn .cl-sub{font-size:calc(var(--u)*.98)}

/* the card of bouts */
.cl-rank{display:flex;align-items:center;gap:calc(var(--u)*.8);margin:calc(var(--u)*1.2) 0 calc(var(--u)*.6);padding:calc(var(--u)*.3) calc(var(--u)*.9);
  background:var(--cl-marble) center/cover;color:#3a2a18;border:1px solid #8a7a60;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35),inset 0 0 calc(var(--u)*1) rgba(90,70,40,.35),0 2px 4px rgba(0,0,0,.6)}
.cl-rank b{font-family:var(--f-cap);font-weight:700;letter-spacing:.3em;font-size:calc(var(--u)*1.1);text-shadow:0 1px 0 rgba(255,255,255,.6)}
.cl-rank span{font-style:italic;font-size:calc(var(--u)*1);color:#5a4a34}
.cl-rank .cl-ico{color:#6a4a24;font-size:calc(var(--u)*1.3)}
.cl-bouts{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(var(--u)*.6)}
.cl-bout{margin:0;min-height:calc(var(--u)*5.6);padding-left:calc(var(--u)*.9);gap:calc(var(--u)*.9)}
.cl-bout .cl-roundel{width:calc(var(--u)*3.6);height:calc(var(--u)*3.6)}
.cl-bout .cl-meta{display:flex;flex-wrap:wrap;gap:.15em .9em;align-items:center;margin-top:.2em;font-family:var(--f-body);text-transform:none;letter-spacing:0;font-weight:400;font-size:calc(var(--u)*1.0);color:var(--dim)}
.cl-bout .cl-meta .cl-coin{font-size:calc(var(--u)*1.0)}
.cl-bout .cl-state{position:absolute;right:calc(var(--u)*.6);top:50%;transform:translateY(-50%);font-size:calc(var(--u)*1.6);color:var(--gold)}
.cl-bout.is-off .cl-state{color:#8a7a68}
.cl-bout .cl-btxt{padding-right:calc(var(--u)*2.2)}
.cl-bout .cl-why{color:#c9a27a;font-style:italic}

/* settings */
.cl-set{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 calc(var(--u)*2.4)}
.cl-field{display:flex;align-items:center;gap:calc(var(--u)*.8);margin:calc(var(--u)*.25) 0;min-height:max(40px,calc(var(--u)*2.6))}
.cl-field > label,.cl-field > .lab{width:calc(var(--u)*8);font-size:calc(var(--u)*1.1);color:var(--stone);flex:none}
.cl-field > .val{width:calc(var(--u)*3.6);text-align:right;font-family:var(--f-cap);font-weight:700;color:var(--gold);font-size:calc(var(--u)*1.05)}
.cl-note{font-size:calc(var(--u)*1.0);color:var(--dim);font-style:italic;margin:calc(var(--u)*.3) 0 calc(var(--u)*.5)}
.cl-ctl{display:grid;grid-template-columns:auto 1fr;gap:calc(var(--u)*.45) calc(var(--u)*1.2);align-items:center;font-size:calc(var(--u)*1.08);color:var(--stone)}
.cl-ctl > div:nth-child(odd){text-align:right;white-space:nowrap}

/* credits */
.cl-prose{font-size:calc(var(--u)*1.15);line-height:1.65;color:var(--stone)}
.cl-prose b{color:var(--marble);font-weight:700}
.cl-prose p{margin:0 0 calc(var(--u)*.8)}
.cl-prose ul{margin:0 0 calc(var(--u)*.8) 1.3em;padding:0}

/* results */
.cl-res{position:absolute;inset:0;display:flex;align-items:center;justify-content:flex-end;padding:calc(var(--u)*2) calc(var(--u)*5) calc(var(--u)*3.2) calc(var(--u)*2);
  background:linear-gradient(90deg,rgba(8,5,3,0) 30%,rgba(8,5,3,.62) 62%,rgba(8,5,3,.78))}
.cl-res .cl-card{width:min(calc(var(--u)*44),92vw)}
/* the verdict: bout name, then the crest (a gilt wreath, a broken red one, or
   a stone one for missio) in its own row, then the word, then the line —
   nothing is drawn over anything else */
.cl-verdict{position:relative;text-align:center;padding:calc(var(--u)*.2) 0 calc(var(--u)*.5);display:flex;flex-direction:column;align-items:center}
.cl-crest{display:flex;align-items:center;justify-content:center;gap:calc(var(--u)*.5);margin:calc(var(--u)*.5) 0 calc(var(--u)*.2);color:#e2b659;filter:drop-shadow(0 2px 2px rgba(0,0,0,.85))}
.cl-crest .cl-wreath{width:calc(var(--u)*5.2);height:calc(var(--u)*5.2)}
.cl-crest .cl-thumb{width:calc(var(--u)*2.2);height:calc(var(--u)*2.2)}
.cl-crest::before,.cl-crest::after{content:"";width:calc(var(--u)*7);height:2px;background:linear-gradient(90deg,transparent,currentColor)}
.cl-crest::after{transform:scaleX(-1)}
.cl-verdict.is-def .cl-crest{color:#c0432c}
.cl-verdict.is-mis .cl-crest{color:#cdbf9e}
.cl-word{position:relative;font-family:var(--f-cap);font-weight:800;text-transform:uppercase;letter-spacing:.14em;padding-left:.14em;font-size:min(calc(var(--u)*5.0),10vw);line-height:1.05;
  filter:drop-shadow(0 .04em 0 #2a1204) drop-shadow(0 .05em .1em rgba(0,0,0,.9))}
.cl-word.is-def{background:linear-gradient(180deg,#ffd0b8 0%,#e0553f 40%,#8e1a12 70%,#4a0806 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.cl-word.is-mis{background:linear-gradient(180deg,#ffffff 0%,#e8dcc0 40%,#a8977a 70%,#5a4a34 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.cl-verdict .cl-sub{position:relative;font-size:calc(var(--u)*1.2);margin-top:calc(var(--u)*.3);color:#e8d8b8;text-shadow:0 1px 3px #000}
.cl-stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:calc(var(--u)*.6);margin:calc(var(--u)*.8) 0 calc(var(--u)*1)}
.cl-tile{display:flex;align-items:center;gap:calc(var(--u)*.7);padding:calc(var(--u)*.55) calc(var(--u)*.8);min-width:0;
  border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch;background:radial-gradient(ellipse at 30% 30%,rgba(90,60,30,.35),rgba(0,0,0,.15))}
.cl-tile .cl-ico{font-size:calc(var(--u)*2);color:var(--gold);flex:none}
.cl-tile .k{font-size:calc(var(--u)*.95);color:var(--dim);font-family:var(--f-cap);letter-spacing:.14em;text-transform:uppercase;font-weight:700;white-space:nowrap}
.cl-tile .v{font-family:var(--f-cap);font-weight:700;font-size:calc(var(--u)*1.55);color:var(--marble);line-height:1.1;white-space:nowrap}
.cl-tile--purse{grid-column:1 / -1;justify-content:center;background:radial-gradient(ellipse at 50% 50%,rgba(140,95,25,.45),rgba(0,0,0,.2))}
.cl-tile--purse .v{font-size:calc(var(--u)*2.4);color:var(--gold)}
.cl-seal{display:flex;align-items:center;gap:calc(var(--u)*1);margin:0 0 calc(var(--u)*1);padding:calc(var(--u)*.6) calc(var(--u)*1);background:var(--cl-marble) center/cover;color:#3a2a18;border:1px solid #8a7a60;box-shadow:inset 0 0 0 2px rgba(255,255,255,.35),0 2px 5px rgba(0,0,0,.6)}
.cl-seal .wax{width:calc(var(--u)*4);height:calc(var(--u)*4);border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;color:#f0c8a0;
  background:radial-gradient(circle at 38% 32%,#d04a30,#8e1a12 55%,#4a0806);box-shadow:0 2px 4px rgba(0,0,0,.6),inset 0 0 0 3px rgba(0,0,0,.25)}
.cl-seal .wax .cl-ico{font-size:calc(var(--u)*2.2)}
.cl-seal small{display:block;font-family:var(--f-cap);font-weight:700;letter-spacing:.24em;font-size:calc(var(--u)*.9);color:#5a4a34}
.cl-seal b{font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;font-size:calc(var(--u)*1.8);color:#6e1610}

/* --- narrow screens (phone landscape) --------------------------------- */
@media (max-width: 900px), (max-height: 560px){
  .cl-screen{padding:6px 10px 8px}
  .cl-panel{border-width:calc(var(--u)*1.5);border-image-width:calc(var(--u)*1.5)}
  .cl-card,.cl-card--wide{width:min(96vw,calc(var(--u)*84))}
  .cl-h{font-size:calc(var(--u)*1.9)}
  .cl-bouts{grid-template-columns:repeat(2,minmax(0,1fr))}
  .cl-res{justify-content:center;padding:6px 10px 8px;background:rgba(8,5,3,.5)}
  .cl-res .cl-card{width:min(96vw,calc(var(--u)*62))}
  .cl-verdict{padding:0}
  .cl-crest{margin:calc(var(--u)*.2) 0 0}
  .cl-crest .cl-wreath{width:calc(var(--u)*3);height:calc(var(--u)*3)}
  .cl-word{font-size:calc(var(--u)*3.4)}
  .cl-stats{grid-template-columns:repeat(4,minmax(0,1fr));margin:calc(var(--u)*.5) 0;gap:4px}
  .cl-tile--purse{grid-column:auto}
  .cl-tile--purse .v{font-size:calc(var(--u)*1.6)}
  .cl-tile{padding:4px 6px;gap:5px}
  .cl-tile .cl-ico{font-size:calc(var(--u)*1.5)}
  .cl-tile .k{letter-spacing:.06em}
  .cl-tile .v{font-size:calc(var(--u)*1.3)}
  .cl-title-plate{padding:calc(var(--u)*.6) calc(var(--u)*3) calc(var(--u)*.2)}
  .cl-logo-sub{margin-top:calc(var(--u)*.5);padding:calc(var(--u)*.6) calc(var(--u)*2) calc(var(--u)*.55)}
  .cl-logo-sub > span{font-size:calc(var(--u)*1.2);letter-spacing:.4em;padding-left:.4em}
  .cl-title-rule{margin:calc(var(--u)*.6) 0 calc(var(--u)*.9)}
  .cl-dest > .cl-btn{min-height:calc(var(--u)*5.4)}
  .cl-dest > .cl-btn .cl-sub{display:none}
}
/* short screens (a phone in landscape): every screen fits without scrolling
   its main choices out of sight */
@media (max-height: 560px){
  .cl-rule{margin:calc(var(--u)*.3) 0 calc(var(--u)*.5)}
  .cl-rule .cl-ico{font-size:calc(var(--u)*2)}
  .cl-dest{gap:5px}
  /* (finish-3) icon BESIDE the word: stacked, the six ludus choices were 81 px tall and the second row
     (Training, Settings, Abandon) sat below the fold of a 390-px phone (critic 2) */
  .cl-dest > .cl-btn{min-height:48px;gap:6px;padding-top:4px;padding-bottom:4px;flex-direction:row}
  .cl-dest > .cl-btn > .cl-ico{font-size:calc(var(--u)*1.6);flex:none}
  .cl-dest > .cl-btn > .cl-btxt{align-items:flex-start;text-align:left;flex:0 1 auto;min-width:0}
  .cl-stats .cl-tile--purse{grid-column:span 2}
  .cl-stats .cl-tile:nth-child(4),.cl-stats .cl-tile:nth-child(5){grid-column:span 2}
  .cl-title-plate{padding-top:4px}
  .cl-logo{font-size:min(calc(var(--u)*6),10vw)}
  .cl-title-rule{margin:4px 0 8px}
  .cl-title-rule .cl-ico{font-size:calc(var(--u)*2.2)}
}
@media (max-width: 900px), (max-height: 560px){
  .cl-back{position:absolute;top:0;right:0;margin:0}
}
@media (max-height: 560px){ .cl-hide-short{display:none!important} }
/* touch screens: the shell's stick (bottom-left) and buttons (bottom-right) stay
   on screen over the menus and take any tap that lands on them — keep every
   menu control out of those two zones */
/* (the page bar sits at the bottom right, ~100 px wide: nothing of ours goes under it) */
html.ffg-touch .cl-screen,html.ffg-touch .cl-res{padding-left:calc(env(safe-area-inset-left,0px) + 158px);padding-right:calc(env(safe-area-inset-right,0px) + 110px)}
html.ffg-touch .cl-card,html.ffg-touch .cl-card--wide,html.ffg-touch .cl-res .cl-card{width:100%}
@media (max-width: 620px){ .cl-set,.cl-attrs,.cl-bouts{grid-template-columns:1fr} .cl-dest{grid-template-columns:repeat(2,minmax(0,1fr))} }
`;

let _ready = false;
/** Paint the textures, inject the stylesheet and the icon sprite. Idempotent. */
export function ensureTheme() {
  if (_ready || typeof document === "undefined") return;
  _ready = true;
  const t0 = performance.now();
  const r = document.documentElement.style;
  try {
    r.setProperty("--cl-frame", `url(${paintFrame()})`);
    r.setProperty("--cl-leather", `url(${paintLeather()})`);
    r.setProperty("--cl-plaque", `url(${paintPlaque("plain")})`);
    r.setProperty("--cl-plaque-lit", `url(${paintPlaque("lit")})`);
    r.setProperty("--cl-plaque-red", `url(${paintPlaque("red")})`);
    r.setProperty("--cl-plaque-off", `url(${paintPlaque("off")})`);
    r.setProperty("--cl-chan", `url(${paintChannel()})`);
    r.setProperty("--cl-cloth", `url(${paintCloth()})`);
    r.setProperty("--cl-marble", `url(${paintMarble()})`);
  } catch (e) { console.warn("[ui] texture paint failed:", e && e.message); }
  const st = document.createElement("style");
  st.id = "cl-theme";
  st.textContent = fontFaces() + floorText(CSS);
  document.head.appendChild(st);
  // start both faces now, so the first menu is set in them rather than
  // swapping under the player's eyes a moment later
  try {
    if (document.fonts && document.fonts.load) {
      for (const f of ['700 20px "CL Cinzel"', '800 20px "CL Cinzel"', '400 16px "CL Garamond"', 'italic 400 16px "CL Garamond"']) document.fonts.load(f).catch(() => {});
    }
  } catch (e) { /* no FontFaceSet */ }
  ensureIconSprite();
  // keyboard modality: focus rings only when the keyboard / pad is driving
  const root = document.documentElement;
  window.addEventListener("keydown", (e) => { if (/^(Arrow|Tab|Enter|Space)/.test(e.code)) root.classList.add("cl-kb"); }, true);
  window.addEventListener("pointerdown", () => root.classList.remove("cl-kb"), true);
  console.log(`[ui] theme ready in ${(performance.now() - t0).toFixed(1)} ms`);
}

// ---------------------------------------------------------------------------
// Focus navigation (keyboard arrows + gamepad) for any visible container
// ---------------------------------------------------------------------------

const _navs = new Set();
/**
 * Make `container` navigable while `isOpen()` is true: arrows / d-pad / left
 * stick move focus to the nearest focusable in that direction; Enter / A
 * press; `onBack` (Esc / B) if given and it returns true the key is consumed.
 */
export function navigable(container, { isOpen, onBack = null } = {}) {
  const nav = { container, isOpen, onBack };
  _navs.add(nav);
  startPadPoll();
  return nav;
}

const FOCUSABLE = "button:not([disabled]),input[type=range],[data-nav]";
function activeNav() { for (const n of _navs) if (n.isOpen()) return n; return null; }
function items(n) { return [...n.container.querySelectorAll(FOCUSABLE)].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 2 && r.height > 2; }); }

function move(n, dx, dy) {
  const list = items(n);
  if (!list.length) return;
  const cur = document.activeElement && n.container.contains(document.activeElement) ? document.activeElement : null;
  if (!cur) { (list.find((b) => b.classList.contains("cl-btn--accent")) || list[0]).focus(); return; }
  if (cur.type === "range" && dx) { return; }      // the slider takes left/right itself
  const a = cur.getBoundingClientRect(), ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best = null, bs = Infinity;
  for (const b of list) {
    if (b === cur) continue;
    const r = b.getBoundingClientRect(), bx = r.left + r.width / 2, by = r.top + r.height / 2;
    const ddx = bx - ax, ddy = by - ay;
    const along = dx ? ddx * dx : ddy * dy;
    if (along <= 2) continue;
    const across = dx ? Math.abs(ddy) : Math.abs(ddx);
    const s = along + across * 2.2;
    if (s < bs) { bs = s; best = b; }
  }
  if (!best && dy) {          // wrap vertically
    best = dy > 0 ? list[0] : list[list.length - 1];
  }
  if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
}

function onKey(e) {
  const n = activeNav();
  if (!n) return;
  const k = e.code;
  const dir = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[k];
  if (dir) {
    const el = document.activeElement;
    if (el && el.type === "range" && dir[0]) return;     // native slider step
    if (el && el.tagName === "INPUT" && el.type === "text" && dir[0]) return;   // (finish lane) the caret in the name field
    e.preventDefault(); e.stopPropagation();
    move(n, dir[0], dir[1]);
  } else if (k === "Enter" || k === "NumpadEnter") {
    // press the focused control (one path for every browser; no double fire)
    const el = document.activeElement;
    if (el && n.container.contains(el) && el.tagName === "BUTTON" && !el.disabled) { e.preventDefault(); e.stopPropagation(); el.click(); }
  } else if (k === "Escape" && n.onBack) {
    if (n.onBack()) { e.preventDefault(); e.stopImmediatePropagation(); }
  }
}
if (typeof window !== "undefined") window.addEventListener("keydown", onKey, true);

let _pad = false;
function startPadPoll() {
  if (_pad || typeof navigator === "undefined" || !navigator.getGamepads) return;
  _pad = true;
  const prev = {};
  let rep = 0;
  const tick = () => {
    requestAnimationFrame(tick);
    const n = activeNav();
    if (!n) return;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const p = pads && [...pads].find((x) => x && x.connected);
    if (!p) return;
    const b = (i) => !!(p.buttons[i] && p.buttons[i].pressed);
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0;
    const st = { up: b(12) || ay < -0.6, down: b(13) || ay > 0.6, left: b(14) || ax < -0.6, right: b(15) || ax > 0.6, a: b(0), back: b(1) };
    const edge = (k) => st[k] && !prev[k];
    const now = performance.now();
    const held = ["up", "down", "left", "right"].find((k) => st[k]);
    if (held && (edge(held) || now > rep)) {
      document.documentElement.classList.add("cl-kb");
      move(n, held === "left" ? -1 : held === "right" ? 1 : 0, held === "up" ? -1 : held === "down" ? 1 : 0);
      rep = now + (edge(held) ? 380 : 140);
    }
    if (edge("a")) { const el = document.activeElement; if (el && n.container.contains(el) && el.click) el.click(); }
    if (edge("back") && n.onBack) n.onBack();
    Object.assign(prev, st);
  };
  requestAnimationFrame(tick);
}

/** Focus the first (accent first) button of a container on the next frame. */
export function focusFirst(container) {
  requestAnimationFrame(() => {
    const list = [...container.querySelectorAll("button:not([disabled])")];
    const b = list.find((x) => x.classList.contains("cl-btn--accent")) || list[0];
    if (b) b.focus({ preventScroll: true });
  });
}

/**
 * Level pips: `cap` bronze cells, the first `level` filled gold, the next one
 * filled to `frac` (training progress toward the next level). At the ceiling
 * every cell is full and the row reads as complete.
 */
export function pips(level, cap, frac = 0, label = "") {
  const n = Math.max(1, Math.min(30, Math.round(cap || 1)));
  const lv = Math.max(0, Math.min(n, Math.floor(level || 0)));
  const f = Math.max(0, Math.min(1, frac || 0));
  let h = "";
  for (let i = 0; i < n; i++) {
    if (i < lv) h += `<span class="cl-pip"><i></i></span>`;
    else if (i === lv && f > 0.001) h += `<span class="cl-pip is-part"><i style="transform:scaleX(${f.toFixed(3)})"></i></span>`;
    else h += `<span class="cl-pip"></span>`;
  }
  return `<div class="cl-pips" role="img" aria-label="${esc(label || `level ${lv} of ${n}`)}">${h}</div>`;
}

/** Escape for HTML text we insert. */
export function esc(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
