// Small shared helpers: seeded RNG, daily seed, math. No DOM, no THREE (node-testable).
export const TAU = Math.PI * 2;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const hypot = Math.hypot;
export function angDiff(a, b) { let d = (b - a) % TAU; if (d > Math.PI) d -= TAU; else if (d < -Math.PI) d += TAU; return d; }

export function hashStr(s) {            // FNV-1a 32-bit
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h >>> 0;
}

export class RNG {
  constructor(seed) { this.s = (seed >>> 0) || 0x9e3779b9; }
  next() {                                // mulberry32
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) { return a + (b - a) * this.next(); }
  int(n) { return Math.floor(this.next() * n); }
  chance(p) { return this.next() < p; }
  pick(arr) { return arr[this.int(arr.length)]; }
  angle() { return this.next() * TAU; }
  sign() { return this.next() < 0.5 ? -1 : 1; }
  weighted(items, wfn) {                  // items with weight function
    let tot = 0; for (const it of items) tot += wfn(it);
    if (tot <= 0) return items[0];
    let r = this.next() * tot;
    for (const it of items) { r -= wfn(it); if (r <= 0) return it; }
    return items[items.length - 1];
  }
  fork(salt) { return new RNG((this.s ^ hashStr(String(salt))) >>> 0); }
}

/** Same seed for every player on a given UTC day. */
export function dailyInfo(date) {
  const d = date instanceof Date ? date : new Date(date == null ? Date.now() : date);
  const key = d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0") + "-" + String(d.getUTCDate()).padStart(2, "0");
  return { key, seed: hashStr("vector-storm:daily:" + key) };
}

export function fmtNum(n) { n = Math.floor(n || 0); return n.toLocaleString("en-US"); }
export function fmtTime(s) { s = Math.max(0, Math.floor(s || 0)); return Math.floor(s / 60) + ":" + String(s % 60).padStart(2, "0"); }
