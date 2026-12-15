// Colosseum — the interface icon set.
//
// One inline SVG sprite, drawn here by hand (no icon pack, no download): every
// symbol is a single-colour silhouette in a 64-unit box that takes its colour
// from CSS `color`, so the same mark reads gold on a plaque, crimson on an
// enemy pip and bone-white in a tooltip. The gladiator TYPE emblems are not in
// here: those are silhouettes rendered from the game's own helmet and weapon
// files (assets/ui/emblems, tools/cast/bake_ui.mjs) and used as CSS masks.
//
//   icon("coin")                -> '<svg class="cl-ico" ...><use href="#cli-coin"/></svg>'
//   ensureIconSprite()          -> injects the <svg> sprite once

const N = 64;

/** One pointed laurel leaf from its base (x, y), `len` long, at `deg`. */
function leaf(x, y, len, wid, deg) {
  const a = deg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  const P = (u, v) => `${(x + u * c - v * s).toFixed(2)} ${(y + u * s + v * c).toFixed(2)}`;
  return `<path d="M${P(0, 0)}Q${P(len * 0.42, -wid)} ${P(len, 0)}Q${P(len * 0.42, wid)} ${P(0, 0)}Z"/>`;
}

/** Laurel leaves along an arc (a wreath branch). side 1 = left branch. */
function laurelBranch({ cx = 32, cy = 34, r = 24, a0 = 200, a1 = 330, n = 7, len = 10.5, wid = 6.6, side = 1, drop = [] } = {}) {
  let s = "";
  for (let i = 0; i < n; i++) {
    if (drop.includes(i)) continue;
    const t = i / (n - 1);
    const a = (a0 + (a1 - a0) * t) * Math.PI / 180;
    const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
    // tangent along the branch (toward its tip)
    const tang = Math.atan2(Math.cos(a) * (a1 > a0 ? 1 : -1), -Math.sin(a) * (a1 > a0 ? 1 : -1)) * 180 / Math.PI;
    const sc = 1 - t * 0.3;
    s += leaf(x, y, len * sc, wid * sc, tang - 36);
    s += leaf(x, y, len * sc, wid * sc, tang + 36);
  }
  const p = (deg) => [cx + Math.cos(deg * Math.PI / 180) * r, cy + Math.sin(deg * Math.PI / 180) * r];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  s += `<path d="M${x0.toFixed(2)} ${y0.toFixed(2)} A${r} ${r} 0 0 ${a1 > a0 ? 1 : 0} ${x1.toFixed(2)} ${y1.toFixed(2)}" fill="none" stroke="currentColor" stroke-width="1.8"/>`;
  return s;
}

/** A horizontal laurel sprig for the crowd meter (stem at the left, tip at the right; `flip` mirrors). */
function laurelSprig(w = 200, h = 24, n = 9, flip = false) {
  let s = "";
  const y = h / 2;
  for (let i = 0; i < n; i++) {
    const t = i / n;
    const sc = 1 - 0.35 * t;                 // leaves shrink toward the tip
    const x = 4 + t * (w - 16);
    s += leaf(x, y, 17 * sc, 9 * sc, -32);
    s += leaf(x + 7, y, 17 * sc, 9 * sc, 32);
  }
  s += leaf(w - 18, y, 17 * 0.62, 8 * 0.62, 0);
  s += `<rect x="0" y="${y - 0.9}" width="${w - 12}" height="1.8" rx="0.9"/>`;
  return flip ? `<g transform="translate(${w} 0) scale(-1 1)">${s}</g>` : s;
}

const S = {
  swords: `<g transform="rotate(42 32 32)"><path d="M29.5 6 32 1.5 34.5 6 34.5 39h-5z"/><rect x="23" y="39" width="18" height="4" rx="1.5"/><rect x="30" y="43" width="4" height="11" rx="1"/><circle cx="32" cy="57" r="3.6"/></g><g transform="rotate(-42 32 32)"><path d="M29.5 6 32 1.5 34.5 6 34.5 39h-5z"/><rect x="23" y="39" width="18" height="4" rx="1.5"/><rect x="30" y="43" width="4" height="11" rx="1"/><circle cx="32" cy="57" r="3.6"/></g>`,
  sword: `<path d="M29.4 8 32 2 34.6 8 34.6 41h-5.2z"/><path d="M31 9.5h2v29h-2z" opacity=".35"/><rect x="21" y="41" width="22" height="4.4" rx="2"/><rect x="29.8" y="45" width="4.4" height="11" rx="1.2"/><circle cx="32" cy="59" r="3.8"/>`,
  shield: `<path fill-rule="evenodd" d="M14 7Q32 1 50 7V57Q32 63 14 57ZM32 22a10 10 0 1 0 0 20 10 10 0 1 0 0-20ZM32 25.5a6.5 6.5 0 1 1 0 13 6.5 6.5 0 1 1 0-13ZM18 11.5Q32 7 46 11.5V12.8Q32 8.6 18 12.8ZM18 51.2Q32 55.4 46 51.2V52.5Q32 57 18 52.5Z"/>`,
  parma: `<path fill-rule="evenodd" d="M32 4a28 28 0 1 0 0 56 28 28 0 1 0 0-56ZM32 9a23 23 0 1 1 0 46 23 23 0 1 1 0-46ZM32 12a20 20 0 1 0 0 40 20 20 0 1 0 0-40ZM32 24a8 8 0 1 1 0 16 8 8 0 1 1 0-16Z"/>`,
  net: `<g fill="none" stroke="currentColor" stroke-width="3.2"><circle cx="32" cy="32" r="26"/><path d="M14 13 51 50M6 27 37 58M27 6 58 37M50 13 13 50M58 27 27 58M37 6 6 37" stroke-width="2.4"/></g><g><circle cx="32" cy="6" r="3.4"/><circle cx="58" cy="32" r="3.4"/><circle cx="32" cy="58" r="3.4"/><circle cx="6" cy="32" r="3.4"/></g>`,
  coin: `<path fill-rule="evenodd" d="M32 3a29 29 0 1 0 0 58 29 29 0 1 0 0-58ZM32 8.5a23.5 23.5 0 1 1 0 47 23.5 23.5 0 1 1 0-47ZM32 11a21 21 0 1 0 0 42 21 21 0 1 0 0-42ZM27 17c6-1 12 2 13 8 .5 3-1 5-.5 7l2.5 4-3 1c.5 3-1 5-4 5h-3v6h-9v-9c-3-3-4-7-3-11 1-6 3-10 7-11Z"/>`,
  laurel: laurelBranch({ a0: 115, a1: 255, r: 22, n: 7 }) + laurelBranch({ a0: 65, a1: -75, r: 22, n: 7 }),
  laurel_broken: `<g transform="rotate(-8 32 34)">${laurelBranch({ a0: 115, a1: 236, r: 22, n: 6, drop: [3] })}</g><g transform="rotate(12 32 34) translate(2 4)">${laurelBranch({ a0: 65, a1: -50, r: 22, n: 6, drop: [2] })}</g><ellipse cx="30" cy="56" rx="5.6" ry="2.2" transform="rotate(24 30 56)"/><ellipse cx="40" cy="58" rx="4.8" ry="2" transform="rotate(-38 40 58)"/>`,
  skull: `<path fill-rule="evenodd" d="M32 5C17 5 8 15 8 29c0 9 4 14 9 17v9c0 2 1.5 3 3 3h24c1.5 0 3-1 3-3v-9c5-3 9-8 9-17C56 15 47 5 32 5ZM21.5 25a6.5 7 0 1 1 0 14 6.5 7 0 1 1 0-14ZM42.5 25a6.5 7 0 1 1 0 14 6.5 7 0 1 1 0-14ZM32 38l4 7h-8ZM24 50h3v6h-3ZM30.5 50h3v6h-3ZM37 50h3v6h-3Z"/>`,
  lock: `<path fill-rule="evenodd" d="M20 28V20a12 12 0 0 1 24 0v8h-6v-8a6 6 0 0 0-12 0v8ZM12 28h40v30H12ZM32 36a4.5 4.5 0 0 0-2.5 8.2V51h5v-6.8A4.5 4.5 0 0 0 32 36Z"/>`,
  hourglass: `<rect x="12" y="3" width="40" height="6" rx="2"/><rect x="12" y="55" width="40" height="6" rx="2"/><path fill="none" stroke="currentColor" stroke-width="3" d="M18 9c0 13 9 17 12 23-3 6-12 10-12 23M46 9c0 13-9 17-12 23 3 6 12 10 12 23"/><path d="M22 52c2-7 7-9 10-12 3 3 8 5 10 12zM24 15h16c-2 5-5 8-8 10-3-2-6-5-8-10z"/>`,
  stamina: `<rect x="30" y="3" width="4" height="22" rx="2"/><path d="M29.5 22 24 28c-3-6-9-9-13-5-5 5-6 17-4 26 2 7 8 10 15 7 5-2 8-7 8-14V22z"/><path d="M34.5 22 40 28c3-6 9-9 13-5 5 5 6 17 4 26-2 7-8 10-15 7-5-2-8-7-8-14V22z"/>`,
  health: `<path d="M32 3S12 28 12 41a20 20 0 0 0 40 0C52 28 32 3 32 3Z"/><path d="M22 40c0 6 4 10 9 11" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3" stroke-linecap="round"/>`,
  cut: `<path d="M6 50C14 22 34 8 58 10l-4 7C36 17 22 28 14 52z"/><path d="M52 4l8 6-9 3z"/><path d="M8 58l6-4" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`,
  thrust: `<path d="M3 29h34v-8l24 11-24 11v-8H3z"/><path d="M6 20h18M10 44h16" stroke="currentColor" stroke-width="3" stroke-linecap="round" opacity=".6"/>`,
  heavy: `<path d="M10 14C26 4 48 8 54 30l6-1-9 17-11-15 6-1C42 17 28 14 16 20z"/><rect x="18" y="50" width="34" height="5" rx="2.5"/><path d="M14 47l-4-5M58 47l4-5M35 46v-5" stroke="currentColor" stroke-width="3" stroke-linecap="round"/>`,
  // the guard knocked open / broken: the shield split by a crack, the halves apart
  shield_broken: `<path d="M14 7Q23 4 30 3.6L27 17l6 7-5 9 4 9-3 17.6Q20 61 14 57Z"/><path d="M36 3.6Q43 4 50 7V57Q43 60 37 61l3-15-5-8 5-9-6-8z" transform="rotate(9 50 57) translate(3 0)"/>`,
  kick: `<path d="M22 3h11l2 27 19 8c5 2 7 6 6 10l-1 4H24c-4 0-7-3-6-7l2-8z"/><path d="M18 56h40" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>`,
  thumb_up: `<path fill-rule="evenodd" d="M24 26h18c5 0 8 3 8 7v15c0 6-4 10-10 10H27c-5 0-8-3-8-8V31c0-3 2-5 5-5Zm12 9.5v2.6h12v-2.6Zm0 7.5v2.6h12V43Zm0 7.5v2.4h11v-2.4Z"/><path d="M21 28V11c0-3.5 2.4-6 5.5-6S32 7.5 32 11v15z"/><rect x="8" y="29" width="9" height="27" rx="2.5"/>`,
  thumb_down: `<g transform="rotate(180 32 32)"><path fill-rule="evenodd" d="M24 26h18c5 0 8 3 8 7v15c0 6-4 10-10 10H27c-5 0-8-3-8-8V31c0-3 2-5 5-5Zm12 9.5v2.6h12v-2.6Zm0 7.5v2.6h12V43Zm0 7.5v2.4h11v-2.4Z"/><path d="M21 28V11c0-3.5 2.4-6 5.5-6S32 7.5 32 11v15z"/><rect x="8" y="29" width="9" height="27" rx="2.5"/></g>`,
  thumb_side: `<g transform="rotate(-90 32 32)"><path fill-rule="evenodd" d="M24 26h18c5 0 8 3 8 7v15c0 6-4 10-10 10H27c-5 0-8-3-8-8V31c0-3 2-5 5-5Zm12 9.5v2.6h12v-2.6Zm0 7.5v2.6h12V43Zm0 7.5v2.4h11v-2.4Z"/><path d="M21 28V11c0-3.5 2.4-6 5.5-6S32 7.5 32 11v15z"/><rect x="8" y="29" width="9" height="27" rx="2.5"/></g>`,
  chevron: `<path d="M6 14 32 40 58 14v12L32 52 6 26z"/>`,
  arrow: `<path d="M32 3 58 56 32 43 6 56z"/>`,
  reticle: `<g fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="square"><path d="M6 20V6h14M44 6h14v14M58 44v14H44M20 58H6V44"/></g><circle cx="32" cy="32" r="4"/>`,
  paw: `<ellipse cx="32" cy="42" rx="14" ry="12"/><ellipse cx="13" cy="27" rx="6" ry="8" transform="rotate(-20 13 27)"/><ellipse cx="24" cy="15" rx="6" ry="8.5" transform="rotate(-6 24 15)"/><ellipse cx="40" cy="15" rx="6" ry="8.5" transform="rotate(6 40 15)"/><ellipse cx="51" cy="27" rx="6" ry="8" transform="rotate(20 51 27)"/>`,
  anvil: `<path d="M4 14h40c6 0 12-3 16-8v14c-4 4-9 6-14 6l-6 2v6h-6l2 10h8v8H12v-8h8l2-10h-6v-6L6 24z"/>`,
  palus: `<rect x="27" y="4" width="10" height="46" rx="2"/><rect x="16" y="50" width="32" height="6" rx="2"/><rect x="10" y="56" width="44" height="5" rx="2"/><path d="M20 18l24-6M20 30l24-6" stroke="currentColor" stroke-width="3" opacity=".9"/>`,
  arch: `<path fill-rule="evenodd" d="M4 60V20C4 9 17 3 32 3s28 6 28 17v40H43V32c0-7-5-11-11-11s-11 4-11 11v28ZM8 15h48v3H8Z"/>`,
  cuirass: `<path d="M17 6l9-2c2 6 10 6 12 0l9 2 9 12-7 5v27c-6 6-14 8-17 8s-11-2-17-8V23l-7-5z"/><path d="M24 22c3 3 6 3 8 0 2 3 5 3 8 0M25 32c2 2 5 2 7 0 2 2 5 2 7 0" fill="none" stroke="#000" stroke-opacity=".45" stroke-width="2.2"/>`,
  manica: `<rect x="20" y="4" width="24" height="9" rx="3"/><rect x="21" y="14" width="22" height="9" rx="3"/><rect x="22" y="24" width="20" height="9" rx="3"/><rect x="23" y="34" width="18" height="9" rx="3"/><rect x="24" y="44" width="16" height="8" rx="3"/><path d="M25 53h14l-2 8H27z"/>`,
  greave: `<path d="M20 4h24c3 14 2 30-4 44-2 6-5 12-8 12s-6-6-8-12C18 34 17 18 20 4z"/><circle cx="32" cy="13" r="5" fill="#000" fill-opacity=".35"/>`,
  helmet: `<path d="M8 40c0-18 10-30 26-30 9 0 16 3 21 10l-5 4c4 5 6 11 6 18v8H40v-8h-7v8H8zM26 32h18v5H26z"/><path d="M20 10c4-6 14-8 22-5" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>`,
  wheel: `<path fill-rule="evenodd" d="M32 4a28 28 0 1 0 0 56 28 28 0 1 0 0-56Zm0 6a22 22 0 1 1 0 44 22 22 0 1 1 0-44Z"/><circle cx="32" cy="32" r="6"/><path d="M32 8v48M8 32h48M15 15l34 34M49 15 15 49" stroke="currentColor" stroke-width="3.4"/>`,
  exit: `<path fill-rule="evenodd" d="M6 60V22C6 11 14 5 24 5s18 6 18 17v8h-6v-8c0-7-5-11-12-11s-12 4-12 11v38Z"/><path d="M28 38h20v-8l14 12-14 12v-8H28z"/>`,
  fist: `<path d="M14 26c0-4 3-6 6-6h28c4 0 7 3 7 7v15c0 9-7 16-16 16H26c-7 0-12-5-12-12z"/><path d="M20 20v-6c0-3 2-5 5-5s5 2 5 5v6M30 20v-7c0-3 2-5 5-5s5 2 5 5v7M40 20v-5c0-3 2-5 5-5s5 2 5 5v8" /><path d="M22 34h16" stroke="#000" stroke-opacity=".4" stroke-width="2.5"/>`,
  wing: `<path d="M4 46C14 22 34 8 60 6c-3 6-8 10-14 12 5 0 9-1 12-3-3 7-9 11-16 12 4 1 8 0 11-2-4 7-11 10-18 10 3 1 6 1 8 0-5 6-12 9-19 9z"/><path d="M6 52h26v6H6z"/>`,
  weight: `<path fill-rule="evenodd" d="M32 4a8 8 0 0 0-6 13h-8L8 58h48L46 17h-8a8 8 0 0 0-6-13Zm0 5a3 3 0 1 1 0 6 3 3 0 1 1 0-6Z"/>`,
  spark: `<path d="M32 2l5 21 20-9-14 17 17 5-20 5 10 19-18-12-4 20-4-20-18 12 10-19-20-5 17-5L5 14l20 9z"/>`,
  check: `<path d="M6 34l8-8 12 12L50 12l8 8-32 32z"/>`,
  mouse: `<path fill-rule="evenodd" d="M32 4c-11 0-18 7-18 18v20c0 11 7 18 18 18s18-7 18-18V22C50 11 43 4 32 4Zm-2 5.3V26H19v-4c0-7 4-12 11-12.7ZM34 9.3C41 10 45 15 45 22v4H34Z"/>`,
  crown: `<path d="M6 50 10 18l12 14 10-22 10 22 12-14 4 32z"/><rect x="6" y="52" width="52" height="7" rx="2"/>`,
  horn: `<path d="M6 40c10-2 22-10 30-22l6 4c-6 10-6 20 2 30l10 4-4 6-10-4C32 50 18 48 6 48z"/><circle cx="52" cy="54" r="6" fill="none" stroke="currentColor" stroke-width="3"/>`,
  ally: `<path d="M32 60 6 30l9-9 17 19 17-19 9 9z"/><path d="M32 30 14 10h10l8 9 8-9h10z"/>`,
  foe: `<path d="M32 4 58 32 32 60 6 32z"/>`,
  key: `<rect x="6" y="14" width="52" height="36" rx="6"/>`,
};

const SPRIG = laurelSprig(200, 24, 8, false);
const SPRIG_R = laurelSprig(200, 24, 8, true);

export const ICON_NAMES = Object.keys(S);

export function ensureIconSprite() {
  if (typeof document === "undefined" || document.getElementById("cl-icons")) return;
  const syms = Object.entries(S).map(([k, body]) => `<symbol id="cli-${k}" viewBox="0 0 ${N} ${N}" fill="currentColor">${body}</symbol>`).join("") +
    `<symbol id="cli-sprig" viewBox="0 0 200 24" fill="currentColor">${SPRIG}</symbol>` +
    `<symbol id="cli-sprig_r" viewBox="0 0 200 24" fill="currentColor">${SPRIG_R}</symbol>`;
  const wrap = document.createElement("div");
  wrap.innerHTML = `<svg id="cl-icons" xmlns="http://www.w3.org/2000/svg" style="position:absolute;width:0;height:0;overflow:hidden" aria-hidden="true">${syms}</svg>`;
  document.body.appendChild(wrap.firstChild);
}

/** Markup for one icon. `cls` adds classes (size, tint). */
export function icon(name, cls = "") {
  return `<svg class="cl-ico ${cls}" aria-hidden="true" focusable="false"><use href="#cli-${name}"/></svg>`;
}
