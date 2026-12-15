// Sky, sun/moon, stars, and depth-based backdrop. Drawn before tiles each frame.

import { TILE, DAY_TICKS, CYCLE_TICKS, LAYERS } from '../config.js';

// time helpers ---------------------------------------------------------------
export function cycleTick(tick) { return tick % CYCLE_TICKS; }
export function isDay(tick) { return cycleTick(tick) < DAY_TICKS; }
// 0..1 across current day or night segment
export function segFrac(tick) {
  const c = cycleTick(tick);
  return isDay(tick) ? c / DAY_TICKS : (c - DAY_TICKS) / (CYCLE_TICKS - DAY_TICKS);
}
// surface sunlight intensity 0..1 (dawn/dusk ramps)
export function sunlight(tick) {
  if (!isDay(tick)) {
    // faint moonlight
    return 0.08;
  }
  const f = segFrac(tick);
  const ramp = 0.12; // fraction of day spent ramping at each end
  if (f < ramp) return 0.08 + 0.92 * (f / ramp);
  if (f > 1 - ramp) return 0.08 + 0.92 * ((1 - f) / ramp);
  return 1;
}

function lerpColor(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}
const SKY_DAY_TOP = [88, 156, 226], SKY_DAY_BOT = [176, 216, 245];
const SKY_NIGHT_TOP = [8, 10, 26], SKY_NIGHT_BOT = [24, 30, 56];
const SKY_DUSK = [226, 130, 74];

// The parallax PNGs have an OPAQUE daytime sky baked in. Left alone they painted a bright blue day sky over the
// night/dawn gradient (night looked like noon with a dark ground). Each frame we (a) blend the gradient into the
// image's own sky colour so there is no seam at the image's top edge, and (b) multiply-grade the image region by
// time of day (night blue, dawn/dusk warm).
const NIGHT_GRADE = [0.13, 0.17, 0.34], WARM_GRADE = [1.0, 0.76, 0.6];
const _skySample = new WeakMap();
function skySampleOf(img) {
  let c = _skySample.get(img);
  if (c) return c;
  c = [150, 196, 232];
  try {
    const cv = document.createElement('canvas'); cv.width = Math.min(64, img.width); cv.height = 8;
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, img.width, Math.min(8, img.height), 0, 0, cv.width, 8);
    const d = g.getImageData(0, 0, cv.width, 8).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 200) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    if (n) c = [r / n, gg / n, b / n];
  } catch (_) { /* tainted/unsupported: keep default */ }
  _skySample.set(img, c);
  return c;
}
const mixC = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

export class Background {
  constructor(world, camera, assets = null) {
    this.world = world;
    this.camera = camera;
    this.assets = assets;
    // deterministic star field
    this.stars = [];
    let s = 12345;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 140; i++) this.stars.push([rnd(), rnd() * 0.6, 0.5 + rnd() * 1.5]);
  }

  draw(ctx, game, alpha) {
    const { canvas } = ctx;
    const w = canvas.width, h = canvas.height;
    const tick = game.tick;
    const day = isDay(tick);
    const f = segFrac(tick);
    const sun = sunlight(tick);

    // depth factor: how far below surface the camera is (0 surface, 1 deep)
    const camTy = this.camera.y / TILE;
    const surfaceY = this.world.h * LAYERS.underground;
    const depth = Math.min(1, Math.max(0, (camTy - surfaceY) / (this.world.h * 0.12)));

    // sky gradient
    let top = day ? lerpColor(SKY_NIGHT_TOP, SKY_DAY_TOP, sun) : SKY_NIGHT_TOP;
    let bot = day ? lerpColor(SKY_NIGHT_BOT, SKY_DAY_BOT, sun) : SKY_NIGHT_BOT;
    // dusk/dawn tint near segment edges of day
    if (day && (f < 0.12 || f > 0.88)) {
      const t = f < 0.12 ? 1 - f / 0.12 : (f - 0.88) / 0.12;
      bot = lerpColor(bot, SKY_DUSK, t * 0.6);
    }
    // underground fades sky to cave black
    top = lerpColor(top, [6, 6, 10], depth);
    bot = lerpColor(bot, [10, 9, 14], depth);

    // time-of-day grade for the baked-in sky of the parallax image (multiplied over the image region only)
    let grade;
    {
      const d = day ? Math.min(1, Math.pow(sun, 0.6)) : 0;
      grade = mixC(NIGHT_GRADE, [1, 1, 1], d);
      if (day && (f < 0.12 || f > 0.88)) grade = mixC(grade, WARM_GRADE, (f < 0.12 ? 1 - f / 0.12 : (f - 0.88) / 0.12) * 0.55);
    }

    // parallax layers (research 07 P0-1), biome-specific backdrop
    let bgName = 'hills';
    {
      const b = this.world.biomes;
      const camX = this.camera.px + (this.camera.x - this.camera.px) * alpha;   // interpolated, matches the scrolling world
      const camTx = camX / TILE;
      if (b) {
        // tolerant of interval-pairs (current) and legacy single ranges
        const inR = (r) => r && (typeof r[0] === 'number' ? (camTx >= r[0] && camTx <= r[1]) : r.some((s) => camTx >= s[0] && camTx <= s[1]));
        const inC = (this.world.corruption ?? []).some(([a, bb]) => camTx >= a && camTx <= bb);
        if (inC) bgName = 'corruption';
        else if (camTx <= (b.oceanW ?? 0) + 10 || camTx >= this.world.w - (b.oceanW ?? 0) - 10) bgName = 'ocean';
        else if (inR(b.snow)) bgName = 'snow';
        else if (inR(b.desert)) bgName = 'desert';
        else if (inR(b.graveyard)) bgName = 'graveyard';   // dedicated moonlit-graveyard backdrop
        else if (inR(b.jungle)) bgName = 'jungle';           // legacy saves only
      }
    }
    const hills = this.assets?.bg?.[bgName] ?? this.assets?.bg?.hills;
    const drawHills = hills && depth < 0.6;
    let imgTop = h;                       // y where the parallax image's sky starts (gradient must meet it)
    const LAYERS_DRAW = [[0.07, 0.55, 0.35], [0.18, 0.8, 0]];
    let horizonY = 0;
    if (drawHills) {
      horizonY = h * (0.62 - depth * 0.5);
      for (const [ratio, scale] of LAYERS_DRAW) {
        const dw = w * 1.3 * scale + w * 0.7;
        const dh = dw * (hills.height / hills.width) * 0.5;
        imgTop = Math.min(imgTop, horizonY - dh * (0.9 - ratio));
      }
      imgTop = Math.max(0, imgTop);
    }

    // sky gradient — meets the image's own sky colour exactly at the image's top edge (no visible seam)
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, `rgb(${top.map(Math.round)})`);
    if (drawHills && imgTop > 2) {
      const sc = skySampleOf(hills);
      const atImg = [sc[0] * grade[0], sc[1] * grade[1], sc[2] * grade[2]];
      const blended = mixC(atImg, [6, 6, 10], depth);
      grad.addColorStop(Math.min(0.99, imgTop / h), `rgb(${blended.map(Math.round)})`);
    }
    grad.addColorStop(1, `rgb(${bot.map(Math.round)})`);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    if (depth > 0.95) return; // fully underground: no celestial bodies or hills

    if (drawHills) {
      const [ox] = this.camera.frameOrigin(alpha);
      ctx.globalAlpha = (1 - depth) * 0.9;
      for (const [ratio, scale, tint] of LAYERS_DRAW) {
        const dw = w * 1.3 * scale + w * 0.7;
        const dh = dw * (hills.height / hills.width) * 0.5;
        let sx = -((ox * ratio) % dw);
        if (sx > 0) sx -= dw;
        for (let x = sx; x < w; x += dw) {
          ctx.drawImage(hills, x, horizonY - dh * (0.9 - ratio), dw, dh);
        }
        if (tint > 0) {
          // atmospheric haze on the far layer: repaint with sky color at low alpha
          ctx.fillStyle = `rgba(${bot.map(Math.round)},${tint})`;
          ctx.fillRect(0, horizonY - dh, w, dh * 1.2);
        }
      }
      ctx.globalAlpha = 1;
      if (imgTop > 2) {       // hide the image's anti-aliased top row (a faint 1px line against the gradient)
        const sc = skySampleOf(hills);
        ctx.fillStyle = `rgb(${sc.map(Math.round)})`;
        ctx.fillRect(0, imgTop - 1, w, 4);
      }
      if (grade[0] < 0.999 || grade[1] < 0.999 || grade[2] < 0.999) {
        ctx.save();
        ctx.globalCompositeOperation = 'multiply';
        ctx.fillStyle = `rgb(${Math.round(grade[0] * 255)},${Math.round(grade[1] * 255)},${Math.round(grade[2] * 255)})`;
        ctx.fillRect(0, Math.max(0, imgTop - 1), w, h - imgTop + 1);
        ctx.restore();
      }
    }

    // stars at night
    if (!day) {
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      for (const [sx, sy, r] of this.stars) {
        const tw = 0.55 + 0.45 * Math.sin(tick * 0.02 + sx * 40);
        ctx.globalAlpha = tw * (1 - depth);
        ctx.fillRect(sx * w, sy * h, r, r);
      }
      ctx.globalAlpha = 1;
    }

    // sun / moon arc
    const bodyF = f; // 0..1 across segment
    const bx = w * bodyF;
    const by = h * 0.16 + Math.pow(bodyF * 2 - 1, 2) * h * 0.35;
    ctx.globalAlpha = 1 - depth;
    if (day) {
      const sunGrad = ctx.createRadialGradient(bx, by, 4, bx, by, 42);
      sunGrad.addColorStop(0, '#fff6cf');
      sunGrad.addColorStop(0.4, '#ffd75e');
      sunGrad.addColorStop(1, 'rgba(255,200,80,0)');
      ctx.fillStyle = sunGrad;
      ctx.beginPath(); ctx.arc(bx, by, 42, 0, Math.PI * 2); ctx.fill();
    } else {
      ctx.fillStyle = '#e8e8dc';
      ctx.beginPath(); ctx.arc(bx, by, 16, 0, Math.PI * 2); ctx.fill();
      // crescent = a disc of the SKY colour at the moon's height (not a fixed near-black one)
      const skyHere = mixC(top, bot, Math.min(1, by / h));
      const sc2 = drawHills && by > imgTop ? skySampleOf(hills) : null;
      const cc = sc2 ? [sc2[0] * grade[0], sc2[1] * grade[1], sc2[2] * grade[2]] : skyHere;
      ctx.fillStyle = `rgb(${cc.map(Math.round)})`;
      ctx.beginPath(); ctx.arc(bx - 6, by - 4, 14, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
}
