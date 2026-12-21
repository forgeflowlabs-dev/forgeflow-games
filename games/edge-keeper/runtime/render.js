import { CFG } from './config.js';
import { edgeGeom, add, mul, sub, padModOf, cacheSlotPos } from './sim.js';

const FX_SRC = {
  spark: './assets/fx/spark.png',
  flare: './assets/fx/flare.png',
  star: './assets/fx/star.png',
  glow: './assets/fx/glow.png',
  twirl: './assets/fx/twirl.png',
};

const IM = {};
for (const [k, src] of Object.entries(FX_SRC)) {
  const img = new Image();
  img.src = src;
  IM[k] = img;
}

function hexAlpha(hex, a) {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  return `rgba(${r},${g},${b},${a})`;
}

function pathPoly(ctx, verts) {
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i++) ctx.lineTo(verts[i].x, verts[i].y);
  ctx.closePath();
}

const CACHE_INK = {
  surge: '#6cffa8',
  wide: '#5ad4ec',
  split: '#a78bfa',
  shrink: '#ff6f43',
  marked: '#f5d245',
  salvo: '#ee5da1',
};

function blit(ctx, img, x, y, s, a) {
  if (!img || !img.complete || !img.naturalWidth) return false;
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(x, y);
  ctx.drawImage(img, -s / 2, -s / 2, s, s);
  ctx.restore();
  return true;
}

function cacheGlyph(ctx, kind, x, y, s, a) {
  ctx.save();
  ctx.globalAlpha = a;
  ctx.translate(x, y);
  ctx.strokeStyle = CACHE_INK[kind] || '#d3f2d8';
  ctx.fillStyle = CACHE_INK[kind] || '#d3f2d8';
  ctx.lineWidth = 2.2;
  ctx.shadowColor = CACHE_INK[kind] || '#d3f2d8';
  ctx.shadowBlur = 10;
  if (kind === 'wide') {
    ctx.strokeRect(-s * 0.7, -s * 0.28, s * 1.4, s * 0.56);
  } else if (kind === 'shrink') {
    ctx.strokeRect(-s * 0.38, -s * 0.22, s * 0.76, s * 0.44);
  } else if (kind === 'split') {
    ctx.beginPath();
    ctx.arc(-s * 0.28, 0, s * 0.28, 0, Math.PI * 2);
    ctx.arc(s * 0.28, 0, s * 0.28, 0, Math.PI * 2);
    ctx.stroke();
  } else if (kind === 'surge') {
    ctx.beginPath();
    ctx.moveTo(-s * 0.15, s * 0.5);
    ctx.lineTo(s * 0.1, 0);
    ctx.lineTo(-s * 0.08, 0);
    ctx.lineTo(s * 0.18, -s * 0.5);
    ctx.stroke();
  } else if (kind === 'marked') {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.42, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (kind === 'salvo') {
    ctx.beginPath();
    ctx.arc(0, -s * 0.22, s * 0.2, 0, Math.PI * 2);
    ctx.arc(-s * 0.22, s * 0.18, s * 0.2, 0, Math.PI * 2);
    ctx.arc(s * 0.22, s * 0.18, s * 0.2, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.4, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export function draw(ctx, state, w, h) {
  const dpr = ctx._dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#04080a';
  ctx.fillRect(0, 0, w, h);

  const shake = state.shake || 0;
  const ox = shake ? (Math.random() - 0.5) * shake : 0;
  const oy = shake ? (Math.random() - 0.5) * shake : 0;
  const fit = Math.min(w, h);
  const viewR = (state.drawR || state.radius) * 1.28;
  const scale = (fit * 0.46) / viewR;

  ctx.save();
  ctx.translate(w * 0.5 + ox, h * 0.5 + oy);
  ctx.scale(scale, scale);

  ctx.save();
  ctx.strokeStyle = 'rgba(80,160,120,0.07)';
  ctx.lineWidth = 1 / scale;
  const gstep = 28;
  for (let x = -800; x <= 800; x += gstep) {
    ctx.beginPath();
    ctx.moveTo(x, -800);
    ctx.lineTo(x, 800);
    ctx.stroke();
  }
  for (let y = -800; y <= 800; y += gstep) {
    ctx.beginPath();
    ctx.moveTo(-800, y);
    ctx.lineTo(800, y);
    ctx.stroke();
  }
  ctx.restore();

  if (state.verts.length) {
    pathPoly(ctx, state.verts);
    ctx.fillStyle = 'rgba(8,28,22,0.92)';
    ctx.fill();
    const grd = ctx.createRadialGradient(0, 0, 10, 0, 0, state.drawR || state.radius);
    grd.addColorStop(0, 'rgba(40,90,70,0.12)');
    grd.addColorStop(1, 'rgba(0,0,0,0.35)');
    pathPoly(ctx, state.verts);
    ctx.fillStyle = grd;
    ctx.fill();
  }

  if (state.coreR > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, state.coreR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(4, 10, 12, 0.92)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(108,255,168,0.35)';
    ctx.lineWidth = 3.5;
    ctx.shadowColor = '#6cffa8';
    ctx.shadowBlur = 18;
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  if (state.caches && state.coreR > 0) {
    for (let i = 0; i < state.caches.slots.length; i++) {
      const slot = state.caches.slots[i];
      const p = cacheSlotPos(state, i);
      const live = state.time >= slot.at;
      const pulse = 0.55 + 0.45 * Math.sin(state.time * 6 + i);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 16, 0, Math.PI * 2);
      ctx.fillStyle = hexAlpha(CACHE_INK[slot.k] || '#d3f2d8', live ? 0.14 : 0.05);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(CACHE_INK[slot.k] || '#d3f2d8', live ? 0.85 : 0.25);
      ctx.lineWidth = 2;
      ctx.stroke();
      if (live) cacheGlyph(ctx, slot.k, p.x, p.y, 11, 0.7 + 0.3 * pulse);
      else cacheGlyph(ctx, slot.k, p.x, p.y, 9, 0.22);
    }
  }

  for (const hz of state.hazards) {
    const live = state.time >= (hz.liveAt || 0);
    const tfrac = live ? 1 : 1 - Math.max(0, (hz.liveAt - state.time) / CFG.telegraph);
    ctx.save();
    ctx.translate(hz.x, hz.y);
    ctx.globalAlpha = live ? 1 : 0.35 + 0.65 * tfrac;
    if (!live) {
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2 * tfrac);
      ctx.strokeStyle = hexAlpha(hz.color || '#ffc457', 0.9);
      ctx.lineWidth = 3;
      ctx.stroke();
    }
    if (hz.kind === 'peg') {
      ctx.beginPath();
      ctx.arc(0, 0, CFG.pegR, 0, Math.PI * 2);
      ctx.strokeStyle = hexAlpha(hz.color || '#ffc457', 0.95);
      ctx.lineWidth = 4;
      ctx.shadowColor = hz.color || '#ffc457';
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 4, 0, Math.PI * 2);
      ctx.fillStyle = hexAlpha(hz.color || '#ffc457', 0.8);
      ctx.fill();
    } else if (hz.kind === 'well') {
      const col = hz.color || '#5ad4ec';
      ctx.beginPath();
      ctx.arc(0, 0, 11, 0, Math.PI * 2);
      ctx.fillStyle = hexAlpha(col, live ? 0.38 : 0.12);
      ctx.fill();
      ctx.strokeStyle = hexAlpha(col, live ? 0.85 : 0.4);
      ctx.lineWidth = 2.4;
      ctx.shadowColor = col;
      ctx.shadowBlur = live ? 16 : 0;
      ctx.stroke();
      ctx.shadowBlur = 0;
      ctx.strokeStyle = hexAlpha(col, 0.55);
      ctx.lineWidth = 2;
      const spin = state.time * 1.4;
      for (let i = 1; i <= 4; i++) {
        ctx.beginPath();
        ctx.arc(0, 0, 8 + i * 9, spin - 0.4, spin + Math.PI * 1.4);
        ctx.stroke();
      }
    } else {
      ctx.rotate(hz.ang || 0);
      ctx.fillStyle = hexAlpha(hz.color || '#ee5da1', 0.95);
      ctx.shadowColor = hz.color || '#ee5da1';
      ctx.shadowBlur = 12;
      ctx.fillRect(-CFG.spinLen * 0.5, -3.2, CFG.spinLen, 6.4);
    }
    ctx.restore();
  }

  for (let i = 0; i < state.verts.length; i++) {
    const e = edgeGeom(state.verts, i);
    const owner = state.edgeOwners[i];
    const p = owner === 'dead' ? null : state.players[owner];
    const col = p ? p.color : '#33544a';
    ctx.beginPath();
    ctx.moveTo(e.a.x, e.a.y);
    ctx.lineTo(e.b.x, e.b.y);
    ctx.strokeStyle = hexAlpha(col, p && !p.dead ? 0.95 : 0.35);
    ctx.lineWidth = CFG.wallW;
    ctx.lineCap = 'butt';
    ctx.shadowColor = p ? col : 'transparent';
    ctx.shadowBlur = p && !p.dead ? 18 : 0;
    ctx.stroke();
    ctx.shadowBlur = 0;

    if (p && !p.dead) {
      const half = (e.L * state.paddleFrac * padModOf(state, p)) / 2;
      const midT = p.paddleT;
      const c = add(e.a, mul(sub(e.b, e.a), midT));
      const a = add(c, mul(e.tangent, -half));
      const b = add(c, mul(e.tangent, half));
      const thick = mul(e.inward, CFG.paddleThick);
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.lineTo(b.x + thick.x, b.y + thick.y);
      ctx.lineTo(a.x + thick.x, a.y + thick.y);
      ctx.closePath();
      ctx.fillStyle = col;
      ctx.shadowColor = col;
      ctx.shadowBlur = 22;
      ctx.fill();
      ctx.shadowBlur = 0;

      if (p.armed) {
        const face = add(c, mul(e.inward, CFG.paddleThick * 0.55));
        cacheGlyph(ctx, p.armed, face.x, face.y, 9, 0.95);
      }
      if (state.crown === p.id) {
        const cr = add(e.mid, mul(e.outward, 8));
        ctx.beginPath();
        ctx.arc(cr.x, cr.y, 4.5, 0, Math.PI * 2);
        ctx.fillStyle = '#f5d245';
        ctx.shadowColor = '#f5d245';
        ctx.shadowBlur = 12;
        ctx.fill();
        ctx.shadowBlur = 0;
      }

      const label = add(e.mid, mul(e.outward, 22));
      ctx.save();
      ctx.translate(label.x, label.y);
      ctx.rotate(Math.atan2(e.tangent.y, e.tangent.x));
      ctx.fillStyle = hexAlpha(col, 0.9);
      ctx.font = '700 13px ui-sans-serif, Arial';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(p.name, 0, 0);
      if (p.id === state.youId) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(0, 12);
        ctx.lineTo(-6, 20);
        ctx.lineTo(6, 20);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }
  }

  for (const f of state.flashes || []) {
    const a = Math.max(0, f.life / 0.16);
    blit(ctx, IM.flare, f.x, f.y, 48 + (1 - a) * 40, a * 0.85)
      || blit(ctx, IM.glow, f.x, f.y, 36, a * 0.7);
    if (!IM.flare.complete) {
      ctx.beginPath();
      ctx.arc(f.x, f.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = hexAlpha(f.color, a * 0.45);
      ctx.fill();
    }
  }

  for (const pr of state.particles) {
    const a = Math.max(0, Math.min(1, pr.life));
    if (pr.kind === 'spark' && blit(ctx, IM.spark, pr.x, pr.y, 8 + pr.s * 2, a * 0.9)) continue;
    if (pr.kind === 'shard' && blit(ctx, IM.star, pr.x, pr.y, 6 + pr.s, a * 0.8)) continue;
    ctx.globalAlpha = a;
    ctx.fillStyle = pr.color;
    ctx.fillRect(pr.x, pr.y, pr.s, pr.s);
    ctx.globalAlpha = 1;
  }

  for (const b of state.balls) {
    if (b.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(b.trail[0].x, b.trail[0].y);
      for (let i = 1; i < b.trail.length; i++) ctx.lineTo(b.trail[i].x, b.trail[i].y);
      ctx.strokeStyle = hexAlpha(b.color, 0.55);
      ctx.lineWidth = b.r * 1.6;
      ctx.lineCap = 'round';
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 16;
      ctx.stroke();
      ctx.shadowBlur = 0;
    }
    blit(ctx, IM.glow, b.x, b.y, b.r * 5.5, 0.35);
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fillStyle = '#f4fff7';
    ctx.shadowColor = b.color;
    ctx.shadowBlur = 20;
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(b.x - 1.6, b.y - 1.8, b.r * 0.35, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fill();
  }

  ctx.restore();
}

export function viewRadius(state) {
  return (state.drawR || state.radius) * 1.28;
}
