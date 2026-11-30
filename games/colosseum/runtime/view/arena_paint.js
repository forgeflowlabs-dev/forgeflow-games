// Colosseum — painted surfaces for the arena band, drawn on canvases at load.
//
// Everything the fight camera sees between the sand and the first seats:
// the podium wall (marble veneer over a red dado, pilaster strip, frieze),
// the oak-and-iron gate leaves, and one cloth atlas shared by the banners and
// the awning valances. Generated, not downloaded: a few hundred kilobytes of
// pixels made in ~40 ms, deterministic from a seed, nothing in the shared
// library, nothing to cache-bust. Each painter returns a THREE.CanvasTexture,
// or null when there is no DOM (the headless probes build geometry only).

import * as THREE from "three";
import { mulberry32 } from "../core/util.js";

const hasDOM = () => typeof document !== "undefined";

function canvas(w, h) {
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  return [c, c.getContext("2d")];
}

function tex(c, { srgb = true, repeat = true, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

/** Speckle + soft blotches over a rect: stone and plaster never read flat. */
function mottle(ctx, rnd, x, y, w, h, colors, n = 400, size = [2, 9], alpha = [0.04, 0.14]) {
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = alpha[0] + rnd() * (alpha[1] - alpha[0]);
    ctx.fillStyle = colors[(rnd() * colors.length) | 0];
    const s = size[0] + rnd() * (size[1] - size[0]);
    ctx.beginPath();
    ctx.ellipse(x + rnd() * w, y + rnd() * h, s, s * (0.4 + rnd() * 0.8), rnd() * 3.14, 0, 6.283);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** Marble veins: long wandering strokes, faint, a few darker. */
function veins(ctx, rnd, x, y, w, h, color, n = 7) {
  ctx.save();
  ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
  for (let i = 0; i < n; i++) {
    ctx.globalAlpha = 0.10 + rnd() * 0.22;
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.6 + rnd() * 1.8;
    ctx.beginPath();
    let px = x + rnd() * w, py = y - 10;
    ctx.moveTo(px, py);
    const steps = 14;
    const dx = (rnd() - 0.5) * w * 0.9;
    for (let k = 1; k <= steps; k++) {
      px += dx / steps + (rnd() - 0.5) * 14;
      py += (h + 20) / steps;
      ctx.lineTo(px, py);
    }
    ctx.stroke();
  }
  ctx.restore();
  ctx.globalAlpha = 1;
}

// ---------------------------------------------------------------------------
// Podium wall: ONE bay (pilaster to pilaster, 6.3 m) x the face height.
// Layout of the 1024 x 512 canvas (y down; v = 1 at the top):
//   x 0..960      the bay: frieze (top 7 %), two veneer panels with a
//                 porphyry roundel each, a cream fillet, the red dado (lower
//                 33 %) on a dark plinth;
//   x 960..1024   the pilaster strip: fluted white marble with base and
//                 capital. The pilaster boxes map their faces here, and the
//                 wall behind a pilaster shows the same strip.
//   PLAIN         a flat marble patch (u 0.975, v 0.55) the cornice samples.
// ---------------------------------------------------------------------------
export const PODIUM_UV = { pilaster: [960 / 1024, 1], plain: [0.976, 0.55] };

export function paintPodium(seed = 7) {
  if (!hasDOM()) return null;
  const W = 1024, H = 512, BAYW = 960;
  const [c, ctx] = canvas(W, H);
  const rnd = mulberry32(seed);
  const dadoTop = Math.round(H * (1 - 0.33));      // 1.2 m of 3.62
  const friezeH = Math.round(H * 0.07);

  // Base marble everywhere above the dado.
  ctx.fillStyle = "#e9e3d5";
  ctx.fillRect(0, 0, BAYW, dadoTop);
  mottle(ctx, rnd, 0, 0, BAYW, dadoTop, ["#d8cfbd", "#f3efe6", "#cfc4ad"], 700, [3, 16], [0.05, 0.16]);
  veins(ctx, rnd, 0, 0, BAYW, dadoTop, "#9c9384", 14);

  // Frieze: Pompeian red band between gilt lines, with small rosettes.
  ctx.fillStyle = "#7a2417";
  ctx.fillRect(0, 0, BAYW, friezeH);
  mottle(ctx, rnd, 0, 0, BAYW, friezeH, ["#5e190f", "#93311f"], 160, [2, 7]);
  ctx.fillStyle = "#c9a052";
  ctx.fillRect(0, friezeH - 5, BAYW, 3);
  ctx.fillRect(0, 3, BAYW, 2);
  for (let x = 30; x < BAYW; x += 60) {
    ctx.beginPath(); ctx.arc(x, friezeH / 2 + 1, 6, 0, 6.283); ctx.fill();
  }

  // Two veneer panels: giallo antico frame, white slab, porphyry roundel.
  const panelTop = friezeH + 26, panelBot = dadoTop - 30;
  const gap = 34, pw = (BAYW - gap * 3) / 2;
  for (let i = 0; i < 2; i++) {
    const x = gap + i * (pw + gap);
    // frame
    ctx.fillStyle = "#c39a55";
    ctx.fillRect(x, panelTop, pw, panelBot - panelTop);
    mottle(ctx, rnd, x, panelTop, pw, panelBot - panelTop, ["#a87d3b", "#d8b673", "#8f6a31"], 260, [2, 10], [0.08, 0.2]);
    veins(ctx, rnd, x, panelTop, pw, panelBot - panelTop, "#7a5a28", 6);
    // inner slab: pavonazzetto-like white with violet veins
    const inset = 22;
    ctx.fillStyle = "#efe9de";
    ctx.fillRect(x + inset, panelTop + inset, pw - inset * 2, panelBot - panelTop - inset * 2);
    mottle(ctx, rnd, x + inset, panelTop + inset, pw - inset * 2, panelBot - panelTop - inset * 2,
      ["#ddd3c4", "#f7f3ea"], 220, [4, 18], [0.06, 0.14]);
    veins(ctx, rnd, x + inset, panelTop + inset, pw - inset * 2, panelBot - panelTop - inset * 2, "#7d6a78", 9);
    // dark border line
    ctx.strokeStyle = "#5a4a3a"; ctx.lineWidth = 3; ctx.globalAlpha = 0.6;
    ctx.strokeRect(x + inset, panelTop + inset, pw - inset * 2, panelBot - panelTop - inset * 2);
    ctx.globalAlpha = 1;
    // opus sectile centre: a verde-antico lozenge holding a small porphyry
    // disc. Kept low in contrast — a big dark disc per panel read as a row
    // of red dots from the sand.
    const cx = x + pw / 2, cy = (panelTop + panelBot) / 2, r = Math.min(pw, panelBot - panelTop) * 0.30;
    ctx.fillStyle = "#7d8a72";
    ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx + r * 1.25, cy); ctx.lineTo(cx, cy + r); ctx.lineTo(cx - r * 1.25, cy); ctx.closePath(); ctx.fill();
    mottle(ctx, rnd, cx - r * 1.25, cy - r, r * 2.5, r * 2, ["#5d6b55", "#a3ad94"], 120, [2, 6], [0.15, 0.3]);
    ctx.fillStyle = "#8d5a52";
    ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, 6.283); ctx.fill();
    ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r * 0.42, 0, 6.283); ctx.clip();
    mottle(ctx, rnd, cx - r, cy - r, r * 2, r * 2, ["#a8766c", "#6e3d38", "#d1aaa0"], 160, [1, 3], [0.3, 0.5]);
    ctx.restore();
  }

  // Cream fillet and a shadow line over the dado.
  ctx.fillStyle = "#e2d3b2"; ctx.fillRect(0, dadoTop - 12, BAYW, 9);
  ctx.fillStyle = "#3a2a1e"; ctx.globalAlpha = 0.5; ctx.fillRect(0, dadoTop - 3, BAYW, 3); ctx.globalAlpha = 1;

  // Red dado with a darker plinth: painted plaster, scuffed low down.
  ctx.fillStyle = "#8c2a1b";
  ctx.fillRect(0, dadoTop, BAYW, H - dadoTop);
  mottle(ctx, rnd, 0, dadoTop, BAYW, H - dadoTop, ["#6e1f13", "#a3402a", "#7c2618"], 900, [3, 18], [0.06, 0.18]);
  // simple painted panels in the dado
  ctx.strokeStyle = "#d1b277"; ctx.lineWidth = 3; ctx.globalAlpha = 0.75;
  for (let i = 0; i < 3; i++) {
    const w = (BAYW - 60) / 3;
    ctx.strokeRect(20 + i * (w + 10), dadoTop + 20, w, (H - dadoTop) - 70);
  }
  ctx.globalAlpha = 1;
  const plinth = H - 44;
  ctx.fillStyle = "#3e1a12"; ctx.fillRect(0, plinth, BAYW, H - plinth);
  mottle(ctx, rnd, 0, plinth - 30, BAYW, H - plinth + 30, ["#c9b48e", "#7d6a50"], 500, [2, 10], [0.05, 0.2]);

  // Pilaster strip: fluted shaft, darker base, capital with gilt band.
  const px = BAYW;
  ctx.fillStyle = "#efe9dd"; ctx.fillRect(px, 0, W - px, H);
  mottle(ctx, rnd, px, 0, W - px, H, ["#dcd2c0", "#f8f4ec"], 120, [2, 8]);
  ctx.strokeStyle = "#b5aa96"; ctx.lineWidth = 2; ctx.globalAlpha = 0.6;
  for (let x = px + 8; x < W - 4; x += 9) { ctx.beginPath(); ctx.moveTo(x, 40); ctx.lineTo(x, H - 50); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#cfc4ae"; ctx.fillRect(px, H - 50, W - px, 50);
  ctx.fillStyle = "#b4a78e"; ctx.fillRect(px, H - 16, W - px, 16);
  ctx.fillStyle = "#d9cfba"; ctx.fillRect(px, 0, W - px, 38);
  ctx.fillStyle = "#c9a052"; ctx.fillRect(px, 30, W - px, 6);
  // the plain patch the cornice samples (kept flat on purpose)
  ctx.fillStyle = "#e6dfd0"; ctx.fillRect(px + 10, H * 0.38, W - px - 20, H * 0.14);

  return tex(c);
}

// ---------------------------------------------------------------------------
// Gate leaf: oak planks, three iron straps, bronze studs. 256 x 512, one leaf.
// ---------------------------------------------------------------------------
export function paintDoor(seed = 11) {
  if (!hasDOM()) return null;
  const W = 256, H = 512;
  const [c, ctx] = canvas(W, H);
  const rnd = mulberry32(seed);
  const planks = 5, pw = W / planks;
  for (let i = 0; i < planks; i++) {
    const base = [0x6b, 0x4a, 0x2c].map((v) => Math.round(v * (0.82 + rnd() * 0.3)));
    ctx.fillStyle = `rgb(${base.join(",")})`;
    ctx.fillRect(i * pw, 0, pw, H);
    // grain
    ctx.strokeStyle = "rgba(40,24,10,0.35)";
    for (let k = 0; k < 9; k++) {
      ctx.lineWidth = 0.6 + rnd() * 1.4;
      ctx.beginPath();
      let x = i * pw + rnd() * pw;
      ctx.moveTo(x, 0);
      for (let y = 0; y <= H; y += 32) { x += (rnd() - 0.5) * 3; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    mottle(ctx, rnd, i * pw, 0, pw, H, ["#3b2612", "#8a643c"], 60, [2, 8], [0.06, 0.18]);
    // seam
    ctx.fillStyle = "rgba(20,12,6,0.85)"; ctx.fillRect(i * pw, 0, 2, H);
  }
  // weathering at the foot
  const g = ctx.createLinearGradient(0, H * 0.8, 0, H);
  g.addColorStop(0, "rgba(60,45,30,0)"); g.addColorStop(1, "rgba(150,120,85,0.45)");
  ctx.fillStyle = g; ctx.fillRect(0, H * 0.8, W, H * 0.2);
  // iron straps + studs
  for (const fy of [0.16, 0.5, 0.84]) {
    const y = H * (1 - fy) - 14;
    ctx.fillStyle = "#2b2724"; ctx.fillRect(0, y, W, 28);
    ctx.fillStyle = "rgba(255,255,255,0.10)"; ctx.fillRect(0, y + 2, W, 3);
    ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(0, y + 25, W, 3);
    mottle(ctx, rnd, 0, y, W, 28, ["#5b3a22", "#1b1816"], 40, [1, 4], [0.2, 0.4]);
    for (let x = 18; x < W; x += 40) {
      ctx.fillStyle = "#a07a3a"; ctx.beginPath(); ctx.arc(x, y + 14, 7, 0, 6.283); ctx.fill();
      ctx.fillStyle = "#e0c07a"; ctx.beginPath(); ctx.arc(x - 2, y + 12, 2.5, 0, 6.283); ctx.fill();
    }
  }
  return tex(c, { repeat: false });
}

// ---------------------------------------------------------------------------
// Cloth atlas, 640 x 512, five columns of 128 px:
//   col 0  banner, madder red, gold wreath, fringe
//   col 1  banner, imperial purple, gold eagle-and-wreath, fringe
//   col 2  awning valance stripes (red / cream), scalloped hem (alpha)
//   col 3  canopy cloth: purple with a gold fringe band at the bottom
//   col 4  drape cloth: madder red, fold shading, gold fringe at the bottom
// Banners use the full height; the valance and canopy tile in u.
// ---------------------------------------------------------------------------
export const CLOTH_COLS = 5;

export function paintCloth(seed = 5) {
  if (!hasDOM()) return null;
  const W = 640, H = 512, CW = 128;
  const [c, ctx] = canvas(W, H);
  const rnd = mulberry32(seed);
  ctx.clearRect(0, 0, W, H);

  const banner = (x0, base, dark) => {
    ctx.fillStyle = base; ctx.fillRect(x0 + 6, 0, CW - 12, H - 40);
    mottle(ctx, rnd, x0 + 6, 0, CW - 12, H - 40, [dark, "rgba(255,255,255,0.5)"], 120, [3, 14], [0.04, 0.1]);
    // folds: soft vertical shading
    for (let k = 0; k < 4; k++) {
      const g = ctx.createLinearGradient(x0 + 6 + k * 29, 0, x0 + 35 + k * 29, 0);
      g.addColorStop(0, "rgba(0,0,0,0.0)"); g.addColorStop(0.5, "rgba(0,0,0,0.18)"); g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g; ctx.fillRect(x0 + 6 + k * 29, 0, 29, H - 40);
    }
    // gilt borders
    ctx.fillStyle = "#d6b25e";
    ctx.fillRect(x0 + 6, 18, CW - 12, 6);
    ctx.fillRect(x0 + 6, H - 60, CW - 12, 6);
    ctx.fillRect(x0 + 12, 18, 4, H - 72); ctx.fillRect(x0 + CW - 16, 18, 4, H - 72);
    // pointed hem with tassels (alpha below it)
    ctx.beginPath();
    ctx.moveTo(x0 + 6, H - 40); ctx.lineTo(x0 + CW / 2, H - 8); ctx.lineTo(x0 + CW - 6, H - 40); ctx.closePath();
    ctx.fillStyle = base; ctx.fill();
    ctx.fillStyle = "#d6b25e";
    for (let k = 0; k < 7; k++) ctx.fillRect(x0 + 10 + k * 17, H - 42, 3, 14);
    ctx.beginPath(); ctx.arc(x0 + CW / 2, H - 8, 5, 0, 6.283); ctx.fill();
  };
  // col 0: red banner with a laurel wreath
  banner(0, "#9b2418", "#5e120a");
  ctx.strokeStyle = "#e0bd68"; ctx.lineWidth = 7;
  ctx.beginPath(); ctx.arc(64, 210, 34, 0.5, 2 * Math.PI - 0.5); ctx.stroke();
  ctx.fillStyle = "#e0bd68";
  for (let a = 0.6; a < 2 * Math.PI - 0.6; a += 0.38) {
    ctx.beginPath(); ctx.ellipse(64 + Math.cos(a) * 34, 210 + Math.sin(a) * 34, 9, 4, a + 1.2, 0, 6.283); ctx.fill();
  }
  ctx.font = "bold 30px Georgia, serif"; ctx.textAlign = "center";
  ctx.fillText("SPQR", 64, 330);
  // col 1: purple banner with an eagle over a wreath
  banner(CW, "#4a1748", "#260a24");
  ctx.fillStyle = "#e3c06c";
  ctx.beginPath();           // eagle: body + spread wings, a silhouette
  ctx.moveTo(CW + 64, 150); ctx.lineTo(CW + 74, 175); ctx.lineTo(CW + 112, 160); ctx.lineTo(CW + 86, 195);
  ctx.lineTo(CW + 74, 235); ctx.lineTo(CW + 64, 255); ctx.lineTo(CW + 54, 235); ctx.lineTo(CW + 42, 195);
  ctx.lineTo(CW + 16, 160); ctx.lineTo(CW + 54, 175); ctx.closePath(); ctx.fill();
  ctx.strokeStyle = "#e3c06c"; ctx.lineWidth = 6;
  ctx.beginPath(); ctx.arc(CW + 64, 300, 30, 0.4, Math.PI - 0.4); ctx.stroke();
  ctx.font = "bold 26px Georgia, serif"; ctx.fillText("IMP", CW + 64, 360);
  // col 2: valance stripes, scalloped hem
  const x2 = CW * 2, stripes = 4, sw = CW / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 ? "#e9dcc0" : "#a3291b";
    ctx.fillRect(x2 + i * sw, 0, sw, H - 90);
    // scallop per stripe
    ctx.beginPath(); ctx.arc(x2 + i * sw + sw / 2, H - 90, sw / 2, 0, Math.PI); ctx.fill();
  }
  mottle(ctx, rnd, x2, 0, CW, H - 60, ["rgba(0,0,0,0.6)", "rgba(255,255,255,0.6)"], 120, [3, 12], [0.03, 0.08]);
  ctx.fillStyle = "#c9a052"; ctx.fillRect(x2, 8, CW, 8);
  // col 3: canopy purple with gold fringe band
  const x3 = CW * 3;
  // Draped cloth (cols 3 and 4) carries its own fold shading: soft vertical
  // light-dark bands, so a swag reads as cloth hanging in folds and not as a
  // flat painted board.
  const drape = (x0, base, dark, light) => {
    ctx.fillStyle = base; ctx.fillRect(x0, 0, CW, H);
    mottle(ctx, rnd, x0, 0, CW, H, [dark, light], 200, [4, 16], [0.05, 0.14]);
    for (let k = 0; k < 6; k++) {
      const fx = x0 + (k * CW) / 6, fw = CW / 6;
      const g = ctx.createLinearGradient(fx, 0, fx + fw, 0);
      g.addColorStop(0, "rgba(0,0,0,0.30)"); g.addColorStop(0.35, "rgba(255,255,255,0.10)");
      g.addColorStop(0.6, "rgba(255,255,255,0.04)"); g.addColorStop(1, "rgba(0,0,0,0.30)");
      ctx.fillStyle = g; ctx.fillRect(fx, 0, fw, H - 52);
    }
    ctx.fillStyle = "#d7b25c"; ctx.fillRect(x0, H - 70, CW, 18);
    ctx.fillStyle = "rgba(0,0,0,0.35)"; ctx.fillRect(x0, H - 53, CW, 2);
    ctx.fillStyle = "#cfa957";
    for (let x = x0 + 2; x < x0 + CW; x += 6) ctx.fillRect(x, H - 52, 2, 30 + ((x * 7) % 9));
  };
  drape(CW * 3, "#4b1546", "#2a0a27", "#6a2a63");
  // col 4: madder-red drape (the editor's box: the striped valance cloth
  // there read as a red-and-white checker)
  drape(CW * 4, "#8e2216", "#5a1009", "#b2402a");

  const t = tex(c, { repeat: false });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

// ---------------------------------------------------------------------------
// The boxes (pulvinar and editor's box): one 1024 x 1024 atlas the dressing
// props mesh samples. Before this they were flat vertex colours — cream and
// grey slabs, gold sticks — and read as an untextured blockout. Tiles (canvas
// px, y down); BOX_UV gives each as [u0, v0, u1, v1] with v up:
//   PANEL    0..512   x 0..384     base front: moulded marble frame, gilt
//                                  fillet, a porphyry panel with a laurel
//   BALUS    512..1024 x 0..256    balustrade: a rail, balusters, plinth
//   COLUMN   512..768 x 256..512   fluted gilt shaft
//   MARBLE   768..1024 x 256..512  plain veined marble (slabs, dais, lips)
//   FRESCO   0..512   x 384..896   interior wall: Pompeian red, gilt-framed
//                                  panel, black dado, a frieze
//   WHITE    768..1024 x 768..1024 flat white: vertex colour shows as is
// ---------------------------------------------------------------------------
const BOX_PX = 1024;
const rectUV = (x0, y0, x1, y1, pad = 3) =>
  [(x0 + pad) / BOX_PX, 1 - (y1 - pad) / BOX_PX, (x1 - pad) / BOX_PX, 1 - (y0 + pad) / BOX_PX];
export const BOX_UV = {
  PANEL: rectUV(0, 0, 512, 384),
  BALUS: rectUV(512, 0, 1024, 256),
  COLUMN: rectUV(512, 256, 768, 512),
  MARBLE: rectUV(768, 256, 1024, 512),
  FRESCO: rectUV(0, 384, 512, 896),
  WHITE: [896 / BOX_PX, 1 - 896 / BOX_PX],
};

export function paintBox(seed = 17) {
  if (!hasDOM()) return null;
  const S = BOX_PX;
  const [c, ctx] = canvas(S, S);
  const rnd = mulberry32(seed);
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, S, S);

  const marble = (x, y, w, h, base = "#ece6da") => {
    ctx.fillStyle = base; ctx.fillRect(x, y, w, h);
    mottle(ctx, rnd, x, y, w, h, ["#d6ccb9", "#f6f2ea", "#cbbfa8"], (w * h) / 300, [3, 14], [0.05, 0.16]);
    veins(ctx, rnd, x, y, w, h, "#9a8f80", Math.max(4, (w * h) / 9000));
  };
  // relief: a lit top-left edge and a shadowed bottom-right one
  const bevel = (x, y, w, h, d = 6, light = "rgba(255,255,255,0.55)", dark = "rgba(40,28,18,0.45)") => {
    ctx.fillStyle = light; ctx.fillRect(x, y, w, d); ctx.fillRect(x, y, d, h);
    ctx.fillStyle = dark; ctx.fillRect(x, y + h - d, w, d); ctx.fillRect(x + w - d, y, d, h);
  };

  // PANEL (0,0 512x384): marble frame, gilt fillet, porphyry field, laurel
  marble(0, 0, 512, 384);
  bevel(14, 14, 484, 356, 7);
  ctx.fillStyle = "#c9a052"; ctx.fillRect(40, 40, 432, 304);
  ctx.fillStyle = "rgba(90,60,20,0.5)"; ctx.fillRect(40, 338, 432, 6); ctx.fillRect(466, 40, 6, 304);
  // the field: pale pavonazzetto (a dark porphyry field read as a black band
  // in the box's shade), with a porphyry roundel inside the laurel
  ctx.fillStyle = "#efe7da"; ctx.fillRect(52, 52, 408, 280);
  mottle(ctx, rnd, 52, 52, 408, 280, ["#ddd2c2", "#f8f4ec"], 260, [4, 16], [0.06, 0.14]);
  veins(ctx, rnd, 52, 52, 408, 280, "#7d6a78", 9);
  bevel(52, 52, 408, 280, 5, "rgba(0,0,0,0.28)", "rgba(255,240,220,0.25)");   // recessed field
  ctx.fillStyle = "#6e2a26"; ctx.beginPath(); ctx.arc(256, 192, 52, 0, 6.283); ctx.fill();
  ctx.save(); ctx.beginPath(); ctx.arc(256, 192, 52, 0, 6.283); ctx.clip();
  mottle(ctx, rnd, 200, 136, 112, 112, ["#8f4a42", "#4e1a17", "#b07468"], 220, [1, 3], [0.25, 0.5]);
  ctx.restore();
  ctx.strokeStyle = "#e0bd68"; ctx.lineWidth = 6; ctx.fillStyle = "#e0bd68";
  ctx.beginPath(); ctx.arc(256, 192, 74, 0.55, 2 * Math.PI - 0.55); ctx.stroke();
  for (let a = 0.7; a < 2 * Math.PI - 0.7; a += 0.3) {
    ctx.beginPath(); ctx.ellipse(256 + Math.cos(a) * 74, 192 + Math.sin(a) * 74, 15, 6, a + 1.3, 0, 6.283); ctx.fill();
  }
  ctx.beginPath(); ctx.moveTo(220, 260); ctx.quadraticCurveTo(256, 300, 292, 260); ctx.lineWidth = 5; ctx.stroke();

  // BALUS (512,0 512x256): top rail, 8 vase balusters, plinth; dark shadow
  // between the balusters (the box floor behind them).
  const bx = 512;
  ctx.fillStyle = "#2a1d14"; ctx.fillRect(bx, 0, 512, 256);
  const g = ctx.createLinearGradient(0, 40, 0, 220);
  g.addColorStop(0, "#3b2a1e"); g.addColorStop(1, "#18100b");
  ctx.fillStyle = g; ctx.fillRect(bx, 40, 512, 180);
  marble(bx, 0, 512, 44); bevel(bx, 0, 512, 44, 5);
  ctx.fillStyle = "#c9a052"; ctx.fillRect(bx, 40, 512, 5);
  marble(bx, 218, 512, 38); bevel(bx, 218, 512, 38, 5);
  for (let i = 0; i < 8; i++) {
    const cx = bx + 32 + i * 64;
    ctx.save();
    ctx.beginPath();
    // vase profile, top 48 -> bottom 216
    const prof = [[0, 14], [10, 10], [22, 9], [42, 14], [80, 24], [112, 22], [136, 14], [152, 10], [160, 15], [168, 16]];
    ctx.moveTo(cx - prof[0][1], 48 + prof[0][0]);
    for (const [y, r] of prof) ctx.lineTo(cx - r, 48 + y);
    for (let k = prof.length - 1; k >= 0; k--) ctx.lineTo(cx + prof[k][1], 48 + prof[k][0]);
    ctx.closePath();
    ctx.clip();
    const bg = ctx.createLinearGradient(cx - 26, 0, cx + 26, 0);
    bg.addColorStop(0, "#b9ae9b"); bg.addColorStop(0.35, "#f7f3ea"); bg.addColorStop(0.7, "#ddd3c2"); bg.addColorStop(1, "#8f8473");
    ctx.fillStyle = bg; ctx.fillRect(cx - 30, 40, 60, 180);
    mottle(ctx, rnd, cx - 30, 40, 60, 180, ["#cfc5b2", "#9c917f"], 30, [1, 4], [0.05, 0.15]);
    ctx.restore();
  }

  // COLUMN (512,256 256x256): fluted gilt bronze, wrapped round the shaft
  const cx0 = 512, cy0 = 256;
  for (let k = 0; k < 16; k++) {
    const x = cx0 + k * 16;
    const fg = ctx.createLinearGradient(x, 0, x + 16, 0);
    fg.addColorStop(0, "#7d5a22"); fg.addColorStop(0.3, "#e8c878"); fg.addColorStop(0.55, "#c79a45"); fg.addColorStop(1, "#6a4a1a");
    ctx.fillStyle = fg; ctx.fillRect(x, cy0, 16, 256);
  }
  mottle(ctx, rnd, cx0, cy0, 256, 256, ["#5a3f15", "#f3dc9a"], 120, [1, 4], [0.06, 0.16]);

  // MARBLE (768,256 256x256)
  marble(768, 256, 256, 256);

  // FRESCO (0,384 512x512): frieze, red field with a gilt-framed panel and a
  // painted candelabrum, black dado
  const fy = 384;
  ctx.fillStyle = "#8a2316"; ctx.fillRect(0, fy, 512, 512);
  mottle(ctx, rnd, 0, fy, 512, 512, ["#6e1a10", "#a5412c", "#7c2015"], 900, [3, 18], [0.06, 0.18]);
  ctx.fillStyle = "#1c1612"; ctx.fillRect(0, fy, 512, 46);
  ctx.fillStyle = "#c9a052";
  for (let x = 12; x < 512; x += 40) { ctx.beginPath(); ctx.arc(x, fy + 23, 7, 0, 6.283); ctx.fill(); }
  ctx.fillRect(0, fy + 44, 512, 4);
  ctx.strokeStyle = "#e0bd68"; ctx.lineWidth = 6; ctx.strokeRect(70, fy + 86, 372, 250);
  ctx.lineWidth = 2; ctx.strokeRect(84, fy + 100, 344, 222);
  ctx.fillStyle = "#e0bd68"; ctx.fillRect(252, fy + 130, 8, 170);                 // candelabrum
  ctx.beginPath(); ctx.ellipse(256, fy + 130, 30, 8, 0, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.ellipse(256, fy + 300, 22, 7, 0, 0, 6.283); ctx.fill();
  ctx.fillStyle = "#151110"; ctx.fillRect(0, fy + 380, 512, 132);
  mottle(ctx, rnd, 0, fy + 380, 512, 132, ["#2e2520", "#0b0908"], 300, [2, 10], [0.08, 0.2]);
  ctx.fillStyle = "#c9a052"; ctx.fillRect(0, fy + 378, 512, 4);

  return tex(c, { repeat: false });
}
