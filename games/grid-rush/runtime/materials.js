/* Grid Rush — materials.js
 * Procedural, licence-free textures generated on a canvas at load (no image
 * downloads): textured road with lane markings + kerbs, barrier panels with a
 * light strip, start/finish checker, soft particle sprite, kart contact shadow.
 * Cached per palette so a track rebuild doesn't regenerate them.
 */
import * as THREE from 'three';
import { mulberry32 } from './math.js';

const cache = new Map();
const hex = (c) => `#${(c >>> 0).toString(16).padStart(6, '0')}`;

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(tex, { repeat = true, srgb = true, aniso = 8 } = {}) {
  if (repeat) tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Road surface. u = across the full road incl. kerbs (0..1), v = along.
 * `kerbFrac` = fraction of the width on EACH side that is kerb/run-off.
 * Returns { map, emissiveMap, roughnessMap }.
 */
export function roadTextures(rail, accent, kerbFrac, seed = 1) {
  const key = `road:${rail}:${accent}:${kerbFrac.toFixed(4)}`;
  if (cache.has(key)) return cache.get(key);
  const W = 1024;
  const H = 1024;
  const rnd = mulberry32(seed * 7919 + 13);
  const col = canvas(W, H);
  const emi = canvas(W, H);
  const rough = canvas(W, H);
  const c = col.getContext('2d');
  const e = emi.getContext('2d');
  const r = rough.getContext('2d');

  // base: deep slate asphalt, slightly cool, with aggregate speckle
  c.fillStyle = '#26243c';
  c.fillRect(0, 0, W, H);
  const g = c.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, 'rgba(0,0,0,0.25)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.03)');
  g.addColorStop(1, 'rgba(0,0,0,0.25)');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  r.fillStyle = 'rgb(165,165,165)'; // roughness ~0.65
  r.fillRect(0, 0, W, H);
  e.fillStyle = '#07060e'; // faint self-illumination so the road never reads as a void
  e.fillRect(0, 0, W, H);
  for (let i = 0; i < 26000; i++) {
    const x = rnd() * W;
    const y = rnd() * H;
    const l = rnd();
    c.fillStyle = l < 0.5 ? `rgba(10,8,20,${0.25 + rnd() * 0.3})` : `rgba(120,118,160,${0.08 + rnd() * 0.12})`;
    c.fillRect(x, y, 1 + rnd() * 2, 1 + rnd() * 2);
    r.fillStyle = l < 0.5 ? 'rgba(220,220,220,0.4)' : 'rgba(110,110,110,0.4)';
    r.fillRect(x, y, 2, 2);
  }
  // panel seams (every quarter of the tile along, and the lane edges)
  c.strokeStyle = 'rgba(0,0,0,0.35)';
  c.lineWidth = 3;
  for (let k = 0; k < 4; k++) {
    const y = (k / 4) * H + 1;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(W, y);
    c.stroke();
  }
  // tyre-polished racing groove: darker, smoother bands in the middle lanes
  for (const cx of [0.36, 0.64]) {
    const gg = c.createLinearGradient((cx - 0.08) * W, 0, (cx + 0.08) * W, 0);
    gg.addColorStop(0, 'rgba(0,0,0,0)');
    gg.addColorStop(0.5, 'rgba(0,0,0,0.18)');
    gg.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = gg;
    c.fillRect((cx - 0.08) * W, 0, 0.16 * W, H);
    r.fillStyle = 'rgba(70,70,70,0.35)';
    r.fillRect((cx - 0.05) * W, 0, 0.1 * W, H);
  }

  const kerbPx = Math.max(8, Math.round(kerbFrac * W));
  // kerbs: alternating neon/dark blocks, 8 per tile
  const kerbCols = [hex(rail), '#10101c'];
  for (const side of [0, 1]) {
    const x0 = side === 0 ? 0 : W - kerbPx;
    for (let k = 0; k < 8; k++) {
      const on = k % 2 === 0;
      c.fillStyle = on ? kerbCols[0] : kerbCols[1];
      c.fillRect(x0, (k / 8) * H, kerbPx, H / 8);
      e.fillStyle = on ? hex(rail) : '#000';
      e.fillRect(x0, (k / 8) * H, kerbPx, H / 8);
      r.fillStyle = 'rgb(90,90,90)';
      r.fillRect(x0, (k / 8) * H, kerbPx, H / 8);
    }
  }
  // edge lines (solid, rail colour) just inside the kerbs
  const lineW = 10;
  for (const x of [kerbPx + 6, W - kerbPx - 6 - lineW]) {
    c.fillStyle = hex(rail);
    c.fillRect(x, 0, lineW, H);
    e.fillStyle = hex(rail);
    e.fillRect(x, 0, lineW, H);
    r.fillStyle = 'rgb(80,80,80)';
    r.fillRect(x, 0, lineW, H);
  }
  // lane dashes at 1/3 and 2/3 of the drivable width (white-ish), centre dash in accent
  const inner0 = kerbPx;
  const innerW = W - kerbPx * 2;
  const dash = (cx, color, glow, w) => {
    for (let k = 0; k < 2; k++) {
      const y = (k / 2) * H + H * 0.05;
      c.fillStyle = color;
      c.fillRect(cx - w / 2, y, w, H * 0.25);
      e.fillStyle = glow;
      e.fillRect(cx - w / 2, y, w, H * 0.25);
      r.fillStyle = 'rgb(80,80,80)';
      r.fillRect(cx - w / 2, y, w, H * 0.25);
    }
  };
  dash(inner0 + innerW / 3, '#c9d2ff', '#3a3e58', 6);
  dash(inner0 + (innerW * 2) / 3, '#c9d2ff', '#3a3e58', 6);
  dash(W / 2, hex(accent), hex(accent), 8);

  const out = {
    map: finish(new THREE.CanvasTexture(col)),
    emissiveMap: finish(new THREE.CanvasTexture(emi)),
    roughnessMap: finish(new THREE.CanvasTexture(rough), { srgb: false }),
  };
  cache.set(key, out);
  return out;
}

/** Barrier inner face: dark armour panels, bolts, a bright light strip near the top. */
export function barrierTextures(rail) {
  const key = `barrier:${rail}`;
  if (cache.has(key)) return cache.get(key);
  const W = 512;
  const H = 128;
  const col = canvas(W, H);
  const emi = canvas(W, H);
  const c = col.getContext('2d');
  const e = emi.getContext('2d');
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a2840');
  g.addColorStop(1, '#121020');
  c.fillStyle = g;
  c.fillRect(0, 0, W, H);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  // panel joints + chevrons
  for (let k = 0; k < 4; k++) {
    const x = (k / 4) * W;
    c.fillStyle = 'rgba(0,0,0,0.55)';
    c.fillRect(x, 0, 4, H);
    c.fillStyle = 'rgba(255,255,255,0.05)';
    c.fillRect(x + 4, 0, 2, H);
    // chevron pointing along travel, faint glow
    c.strokeStyle = hex(rail);
    e.strokeStyle = hex(rail);
    c.lineWidth = e.lineWidth = 6;
    for (const ctx of [c, e]) {
      ctx.beginPath();
      ctx.moveTo(x + 40, H * 0.38);
      ctx.lineTo(x + 70, H * 0.58);
      ctx.lineTo(x + 40, H * 0.78);
      ctx.stroke();
    }
  }
  // light strip (top 14%)
  c.fillStyle = hex(rail);
  c.fillRect(0, H * 0.06, W, H * 0.1);
  e.fillStyle = hex(rail);
  e.fillRect(0, H * 0.06, W, H * 0.1);
  const out = { map: finish(new THREE.CanvasTexture(col)), emissiveMap: finish(new THREE.CanvasTexture(emi)) };
  cache.set(key, out);
  return out;
}

/** Start/finish checker strip. */
export function checkerTexture() {
  if (cache.has('checker')) return cache.get('checker');
  const W = 512;
  const H = 64;
  const cv = canvas(W, H);
  const c = cv.getContext('2d');
  const n = 32;
  const m = 4;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m; j++) {
      c.fillStyle = (i + j) % 2 ? '#f4f6ff' : '#0b0a14';
      c.fillRect((i / n) * W, (j / m) * H, W / n + 1, H / m + 1);
    }
  }
  const t = finish(new THREE.CanvasTexture(cv), { repeat: false });
  cache.set('checker', t);
  return t;
}

/** Soft round sprite for additive particles. */
export function softDotTexture() {
  if (cache.has('dot')) return cache.get('dot');
  const S = 64;
  const cv = canvas(S, S);
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.25, 'rgba(255,255,255,0.85)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.22)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const t = finish(new THREE.CanvasTexture(cv), { repeat: false, srgb: false });
  cache.set('dot', t);
  return t;
}

/** Contact shadow under a kart (radial, elongated by the mesh scale). */
export function shadowTexture() {
  if (cache.has('shadow')) return cache.get('shadow');
  const S = 128;
  const cv = canvas(S, S);
  const c = cv.getContext('2d');
  const g = c.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.85)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, S, S);
  const t = finish(new THREE.CanvasTexture(cv), { repeat: false, srgb: false });
  cache.set('shadow', t);
  return t;
}
