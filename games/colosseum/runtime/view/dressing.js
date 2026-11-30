// Colosseum — dressing the arena band (presentation spec 6.1, work item PD-08).
//
// Everything the fight camera sees in the band between the sand and the
// first seats that is not stone or people: banners hanging from the podium
// cornice, a striped awning (valance + canopy) over the senators, the
// emperor's box (pulvinar) over the north beast gate and the editor's box
// over the south one, eagle standards, awning poles and bronze braziers on
// the cornice — and the braziers' flames at the golden hour.
//
// COST: two merged meshes (cloth, props) and one small instanced flame mesh
// that is only visible when the preset says `torches`. No per-frame CPU work
// beyond one uniform write (cloth sway time). Nothing casts a shadow (the
// shadow pass is the expensive one on the integrated chip); cloth and props
// receive the sun's shadow so they sit in the wall's shade like the stone.
// Everything is inside the bowl, so the exterior-hiding in colosseum.js
// needs nothing from here.

import * as THREE from "three";
import { TAU, mulberry32 } from "../core/util.js";
import { paintCloth, CLOTH_COLS, paintBox, BOX_UV } from "./arena_paint.js";
import { ARENA } from "../data/arena_spec.js";

const WHITE_UV = BOX_UV.WHITE;

// ---------------------------------------------------------------------------
// Geometry builder: non-indexed, with optional sway weight and phase.
// Quads are wound to face their normal whatever order the corners come in.
// ---------------------------------------------------------------------------
class Builder {
  constructor() { this.pos = []; this.nor = []; this.uv = []; this.col = []; this.sway = []; this.ph = []; }
  _v(p, n, u, c, s, ph) {
    this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]);
    this.uv.push(u[0], u[1]); this.col.push(c[0], c[1], c[2]); this.sway.push(s); this.ph.push(ph);
  }
  quad(A, B, C, D, n, uvs = [[0, 0], [1, 0], [1, 1], [0, 1]], c = [1, 1, 1], sw = [0, 0, 0, 0], ph = 0) {
    const cs = Array.isArray(c[0]) ? c : [c, c, c, c];
    const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const P = [A, B, C, D];
    const order = (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2]) < 0 ? [0, 2, 1, 0, 3, 2] : [0, 1, 2, 0, 2, 3];
    for (const i of order) this._v(P[i], n, uvs[i], cs[i], sw[i], ph);
  }
  /** Oriented box: centre, half sizes [hx, hy, hz] in its own frame, yaw. */
  box(cx, cy, cz, hx, hy, hz, yaw, c, uv = WHITE_UV) {
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    const W = (x, y, z) => [cx + x * cs + z * sn, cy + y, cz - x * sn + z * cs];
    const N = (x, y, z) => [x * cs + z * sn, y, -x * sn + z * cs];
    const U = [uv, uv, uv, uv];
    const f = (a, b, d, e, n, shade) => this.quad(a, b, d, e, n, U, c.map((v) => v * shade));
    f(W(-hx, -hy, hz), W(hx, -hy, hz), W(hx, hy, hz), W(-hx, hy, hz), N(0, 0, 1), 1);
    f(W(hx, -hy, -hz), W(-hx, -hy, -hz), W(-hx, hy, -hz), W(hx, hy, -hz), N(0, 0, -1), 1);
    f(W(hx, -hy, hz), W(hx, -hy, -hz), W(hx, hy, -hz), W(hx, hy, hz), N(1, 0, 0), 0.95);
    f(W(-hx, -hy, -hz), W(-hx, -hy, hz), W(-hx, hy, hz), W(-hx, hy, -hz), N(-1, 0, 0), 0.95);
    f(W(-hx, hy, hz), W(hx, hy, hz), W(hx, hy, -hz), W(-hx, hy, -hz), [0, 1, 0], 1.05);
    f(W(-hx, -hy, -hz), W(hx, -hy, -hz), W(hx, -hy, hz), W(-hx, -hy, hz), [0, -1, 0], 0.6);
  }
  /** Vertical prism (column, pole, leg). */
  cyl(x, y0, z, r0, r1, h, sides, c, uv = WHITE_UV, dx = 0, dz = 0, rect = null) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU, am = (a0 + a1) / 2;
      const n = [Math.cos(am), 0, Math.sin(am)];
      const B0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], B1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const T0 = [x + dx + Math.cos(a0) * r1, y0 + h, z + dz + Math.sin(a0) * r1], T1 = [x + dx + Math.cos(a1) * r1, y0 + h, z + dz + Math.sin(a1) * r1];
      if (rect) {
        // a tile from the box atlas wrapped once round the shaft
        const ua = rect[0] + (rect[2] - rect[0]) * (i / sides), ub = rect[0] + (rect[2] - rect[0]) * ((i + 1) / sides);
        this.quad(B0, B1, T1, T0, n, [[ua, rect[1]], [ub, rect[1]], [ub, rect[3]], [ua, rect[3]]], c);
      } else this.quad(B0, B1, T1, T0, n, [uv, uv, uv, uv], c);
    }
    // cap
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU;
      const C = [x + dx, y0 + h, z + dz];
      const P0 = [x + dx + Math.cos(a0) * r1, y0 + h, z + dz + Math.sin(a0) * r1];
      const P1 = [x + dx + Math.cos(a1) * r1, y0 + h, z + dz + Math.sin(a1) * r1];
      this.quad(C, P0, P1, C, [0, 1, 0], [uv, uv, uv, uv], c);
    }
  }
  /**
   * A textured wall face: corners bottom-left A, bottom-right B, top-right C,
   * top-left D, split along AB into `k` panels that each show the whole atlas
   * tile `rect` ([u0, v0, u1, v1]). `c` is a vertex colour (AO), per corner
   * or one for all.
   */
  panels(A, B, C, D, n, rect, k = 1, c = [1, 1, 1]) {
    const L = (P, Q, f) => [P[0] + (Q[0] - P[0]) * f, P[1] + (Q[1] - P[1]) * f, P[2] + (Q[2] - P[2]) * f];
    const cs = Array.isArray(c[0]) ? c : [c, c, c, c];
    const [u0, v0, u1, v1] = rect;
    for (let i = 0; i < k; i++) {
      const f0 = i / k, f1 = (i + 1) / k;
      this.quad(L(A, B, f0), L(A, B, f1), L(D, C, f1), L(D, C, f0), n,
        [[u0, v0], [u1, v0], [u1, v1], [u0, v1]], [cs[0], cs[1], cs[2], cs[3]]);
    }
  }
  /** Axis-aligned slab whose six faces all show one atlas tile (k panels along x). */
  slab(cx, cy, cz, hx, hy, hz, rect, k = 1, c = [1, 1, 1]) {
    const x0 = cx - hx, x1 = cx + hx, y0 = cy - hy, y1 = cy + hy, z0 = cz - hz, z1 = cz + hz;
    this.panels([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], rect, k, c);
    this.panels([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], rect, k, c);
    this.panels([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], rect, 1, c.map((v) => v * 0.95));
    this.panels([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], rect, 1, c.map((v) => v * 0.95));
    this.panels([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], rect, k, c);
    this.panels([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], rect, 1, c.map((v) => v * 0.6));
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("aSway", new THREE.Float32BufferAttribute(this.sway, 1));
    g.setAttribute("aPhase", new THREE.Float32BufferAttribute(this.ph, 1));
    g.computeBoundingSphere();
    return g;
  }
  get tris() { return this.pos.length / 9; }
}

/** Height of the boxes' floor above the podium top (crowd.js seats the VIPs on it). */
export const BOX_FLOOR = 1.75;
/** The dais the emperor (north) and the editor (south) sit on, above the box floor. */
const DAIS = 0.8;
/** The front row sits on a marble step this high behind the balustrade, so heads and shoulders clear it. */
const STEP_H = 0.38;
/** Balustrade height above the box floor: low enough that the seated party shows over it from the sand. */
const BALUS_H = 0.82;
/** Box half-widths (x): the emperor's pulvinar (north, -z) and the editor's box (south, +z). */
const BOX = { north: { hw: 6.2 }, south: { hw: 4.4 } };

/**
 * Who sits in the boxes (crowd.js reads this). The front row sits just
 * behind the balustrade, with a gap in the middle so the emperor on his dais
 * is seen between them; from the fight camera the old seats, 2-3 m back
 * behind a 1 m parapet, were hidden entirely and the box looked empty.
 */
export const BOX_SEATS = (() => {
  const b0 = ARENA.floor.b + 0.3, top = ARENA.podium.height;
  const yF = top + BOX_FLOOR + 0.45, yD = yF + DAIS, yS = yF + STEP_H;
  const out = [];
  for (const [side, xs] of [["north", [-4.4, -3.0, -1.6, 1.6, 3.0, 4.4]], ["south", [-2.8, -1.4, 1.4, 2.8]]]) {
    const sgn = side === "north" ? -1 : 1;
    for (const x of xs) out.push({ x, y: yS, z: sgn * (b0 - 0.25), side });
    out.push({ x: 0, y: yD, z: sgn * (b0 + 0.85), side, emperor: side === "north" });
  }
  return out;
})();

const BRONZE = [0.42, 0.28, 0.13];
const GOLD = [0.78, 0.58, 0.24];
const MARBLE = [0.90, 0.87, 0.80];
const WOOD = [0.36, 0.25, 0.15];
const DARK = [0.10, 0.07, 0.05];

// Cloth atlas column -> u range
const col = (k) => [k / CLOTH_COLS + 0.004, (k + 1) / CLOTH_COLS - 0.004];

export class Dressing {
  /**
   * @param {Colosseum} colosseum  built far enough to have `podiumBay`
   */
  constructor(colosseum) {
    this.col = colosseum;
    this.spec = colosseum.spec;
    this.group = new THREE.Group();
    this.group.name = "dressing";
    this.rnd = mulberry32(1130);
    this.uniforms = { uTime: { value: 0 } };
    this.torches = false;
    this._build();
    colosseum.group.add(this.group);
  }

  _build() {
    const pb = this.col.podiumBay;
    const { a0, b0, faceTop, top, BAY, bays } = pb;
    const gates = this.spec.gates;
    const rnd = this.rnd;

    // Arc-length parameterisation of the podium face (same chart as the
    // painted bays, so banners hang in the middle of a bay).
    const N = 2048;
    const ts = [0], ss = [0];
    for (let i = 1; i <= N; i++) {
      const t = (i / N) * TAU, tp = ((i - 1) / N) * TAU;
      ss.push(ss[i - 1] + Math.hypot(a0 * (Math.cos(t) - Math.cos(tp)), b0 * (Math.sin(t) - Math.sin(tp))));
      ts.push(t);
    }
    const tAt = (s) => {
      s = ((s % pb.perimeter) + pb.perimeter) % pb.perimeter;
      let lo = 0, hi = N;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (ss[m] < s) lo = m; else hi = m; }
      const f = (s - ss[lo]) / Math.max(1e-6, ss[hi] - ss[lo]);
      return ts[lo] + (ts[hi] - ts[lo]) * f;
    };
    const inward = (t) => { const nx = Math.cos(t) / a0, nz = Math.sin(t) / b0, l = Math.hypot(nx, nz); return [-nx / l, 0, -nz / l]; };
    const tang = (t) => { const x = -a0 * Math.sin(t), z = b0 * Math.cos(t), l = Math.hypot(x, z); return [x / l, 0, z / l]; };
    const P = (t, off, y, radial = 0) => {
      const n = inward(t);
      // caveaLayout grows both semi-axes by the same run, so does this
      return [(a0 + radial) * Math.cos(t) + n[0] * off, y, (b0 + radial) * Math.sin(t) + n[2] * off];
    };
    const nearGate = (t, m) => gates.some((g) => {
      const d = Math.atan2(Math.sin(t - g.theta), Math.cos(t - g.theta));
      return Math.abs(d) * Math.hypot(a0 * Math.sin(t), b0 * Math.cos(t)) < g.width / 2 + m;
    });
    // The boxes sit on the short axis: north (emperor, -z), south (editor, +z).
    const inBox = (t, m = 0) => {
      const x = a0 * Math.cos(t), z = b0 * Math.sin(t);
      return Math.abs(x) < (z < 0 ? BOX.north.hw : BOX.south.hw) + m && Math.abs(z) > b0 * 0.8;
    };

    const cloth = new Builder();
    const props = new Builder();

    // --- banners: one per bay, clear of gates and boxes ----------------------
    const BW = 0.95, BH = 2.35, SEGS = 6;
    let banners = 0;
    for (let b = 0; b < bays; b++) {
      const s = (b + 0.47) * BAY;
      const t = tAt(s);
      if (nearGate(t, 2.2) || inBox(t, 1.5)) continue;
      const x = a0 * Math.cos(t), z = b0 * Math.sin(t);
      const imperial = z < 0 && Math.abs(x) < 18;
      const [u0, u1] = col(imperial ? 1 : 0);
      const n = inward(t), tg = tang(t), ph = rnd() * TAU;
      const yTop = faceTop - 0.04;
      for (let k = 0; k < SEGS; k++) {
        const f0 = k / SEGS, f1 = (k + 1) / SEGS;
        const y0 = yTop - f0 * BH, y1 = yTop - f1 * BH;
        // the cloth stands slightly off the wall and bellies at mid height
        const off = (f) => 0.05 + Math.sin(f * Math.PI) * 0.05;
        const c0 = P(t, off(f0), y0), c1 = P(t, off(f1), y1);
        const L0 = [c0[0] - tg[0] * BW / 2, y0, c0[2] - tg[2] * BW / 2], R0 = [c0[0] + tg[0] * BW / 2, y0, c0[2] + tg[2] * BW / 2];
        const L1 = [c1[0] - tg[0] * BW / 2, y1, c1[2] - tg[2] * BW / 2], R1 = [c1[0] + tg[0] * BW / 2, y1, c1[2] + tg[2] * BW / 2];
        const s0 = Math.pow(f0, 1.4), s1 = Math.pow(f1, 1.4);
        cloth.quad(L1, R1, R0, L0, n, [[u0, 1 - f1], [u1, 1 - f1], [u1, 1 - f0], [u0, 1 - f0]], [1, 1, 1], [s1, s1, s0, s0], ph);
      }
      // gilt rod the banner hangs from
      const c = P(t, 0.08, yTop + 0.03);
      props.box(c[0], c[1], c[2], BW / 2 + 0.08, 0.025, 0.025, Math.atan2(tg[0], tg[2]) - Math.PI / 2, GOLD);
      banners++;
    }

    // --- the awning over the podium tier: poles, valance, striped canopy ------
    const R_FRONT = 0.45;            // radial offset of the poles behind the face
    const R_BACK = 6.9;              // canopy reaches past the last senators' row
    // Critic pass: from the fight camera a 0.65 m valance at one height read
    // as barrier tape. It is now 1.1 m deep with the scalloped hem, its top
    // rope sags between the poles (one pole per bay), and the stripes are
    // 0.8 m wide instead of 0.4 m.
    const Y_V0 = top + 2.7, Y_V1 = top + 3.8, Y_BACK = top + 4.5;
    const [vu0, vu1] = col(2);
    const vuH = vu0 + (vu1 - vu0) * 0.5;
    const STEP = 1.6;
    const nSeg = Math.round(pb.perimeter / STEP);
    const sagAt = (s) => 0.32 * Math.sin(Math.PI * ((((s + BAY * 0.03) / BAY) % 1 + 1) % 1));
    for (let i = 0; i < nSeg; i++) {
      const tA = tAt(i * STEP), tB = tAt((i + 1) * STEP), tm = tAt((i + 0.5) * STEP);
      if (inBox(tm, 0.6)) continue;
      const n = inward(tm), ph = (i * 0.37) % TAU;
      const sA = sagAt(i * STEP), sB = sagAt((i + 1) * STEP);
      const A0 = P(tA, 0, Y_V0 - sA, R_FRONT), B0 = P(tB, 0, Y_V0 - sB, R_FRONT);
      const A1 = P(tA, 0, Y_V1 - sA, R_FRONT), B1 = P(tB, 0, Y_V1 - sB, R_FRONT);
      cloth.quad(A0, B0, B1, A1, n, [[vu0, 0], [vuH, 0], [vuH, 1], [vu0, 1]],
        [[0.92, 0.92, 0.92], [0.92, 0.92, 0.92], [0.7, 0.7, 0.7], [0.7, 0.7, 0.7]], [0.25, 0.25, 0, 0], ph);
      // canopy: from the valance top back and up over the tier
      const C0 = P(tA, 0, Y_BACK, R_BACK), D0 = P(tB, 0, Y_BACK, R_BACK);
      const up = [n[0] * 0.1, -0.99, n[2] * 0.1];
      cloth.quad(A1, B1, D0, C0, up, [[vu0, 0.25], [vu1, 0.25], [vu1, 0.85], [vu0, 0.85]], [0.92, 0.92, 0.92], [0, 0, 0, 0], ph);
    }
    for (let b = 0; b < bays; b++) {
      const t = tAt((b + 1) * BAY - BAY * 0.03);
      if (inBox(t, 0.3)) continue;
      const p = P(t, 0, top, R_FRONT);
      props.cyl(p[0], top, p[2], 0.07, 0.06, Y_V1 - top + 0.05, 6, WOOD);
      const q = P(t, 0, top, R_BACK);
      props.cyl(q[0], top + 2.4, q[2], 0.07, 0.06, Y_BACK - top - 2.35, 5, WOOD);
    }

    // --- braziers on the cornice: every other bay ----------------------------
    const braziers = [];
    for (let b = 0; b < bays; b += 2) {
      const t = tAt((b + 0.97) * BAY);
      if (nearGate(t, 1.2) || inBox(t, 1.0)) continue;
      const p = P(t, 0.05, top);
      // tripod: three splayed bronze legs, a ring, the bowl, the coals
      for (let k = 0; k < 3; k++) {
        const a = (k / 3) * TAU + 0.3;
        props.cyl(p[0] + Math.cos(a) * 0.26, top, p[2] + Math.sin(a) * 0.26, 0.03, 0.025, 0.95, 4, BRONZE, undefined,
          -Math.cos(a) * 0.14, -Math.sin(a) * 0.14);
      }
      props.cyl(p[0], top + 0.92, p[2], 0.12, 0.34, 0.26, 10, BRONZE);
      props.cyl(p[0], top + 1.16, p[2], 0.30, 0.30, 0.02, 10, DARK);
      braziers.push([p[0], top + 1.25, p[2]]);
    }

    // --- the emperor's box (north) and the editor's box (south) --------------
    // 2026-11-30 critic pass: these read as an untextured blockout (cream and
    // grey slabs, flat purple boards, a red-and-white checker parapet) and
    // the emperor's box was empty. Now every surface samples the box atlas
    // (arena_paint.js paintBox): moulded marble panels with porphyry fields on
    // the base, a carved balustrade, fluted gilt columns, frescoed walls; the
    // cloth hangs in swags with a gold fringe; and the party (BOX_SEATS, seated
    // by crowd.js) sits where the sand can see it: the front row just behind
    // a low balustrade, the emperor on a dais between them.
    const UV = BOX_UV;
    const boxAt = (side) => {
      const sgn = side === "north" ? -1 : 1;
      const hw = BOX[side].hw;
      const X = (x) => -sgn * x;                // viewer's left -> right, seen from the sand
      const zf = sgn * (b0 - 1.0);           // balcony front, over the gate
      const zb = sgn * (b0 + 3.9);           // back wall
      const zc = (zf + zb) / 2, hd = Math.abs(zb - zf) / 2;
      const zA = zf - sgn * 0.1;             // the base's front face
      const nOut = [0, 0, -sgn];             // facing the arena
      // The floor stands clear of the podium tier's steps (they rise to
      // podium + 1.7 m under the box): a solid marble base fills below it.
      const yF = top + BOX_FLOOR;
      const yR = yF + 3.0;                    // canopy underside
      const ao = (y) => { const v = 0.72 + 0.28 * Math.min(1, (y - top) / (yF - top)); return [v, v, v]; };
      props.slab(0, (top + yF) / 2, zc, hw + 0.3, (yF - top) / 2, hd + 0.1, UV.MARBLE, 4, [0.92, 0.9, 0.86]);
      // base front: moulded panels, darker at the foot
      const wB = hw + 0.3, yB1 = yF - 0.27, zP0 = zA - sgn * 0.02;
      props.panels([X(-wB), top, zP0], [X(wB), top, zP0], [X(wB), yB1, zP0], [X(-wB), yB1, zP0], nOut, UV.PANEL,
        Math.max(2, Math.round((2 * wB) / 2.4)), [ao(top), ao(top), ao(yB1), ao(yB1)]);
      // the base's two flanks, seen from the title camera and the far side of
      // the sand: panelled like the front (plain marble read as a blank slab)
      for (const sx of [-1, 1]) {
        const xs = sx * (wB + 0.02), z0 = zA, z1 = zb + sgn * 0.1;
        props.panels([xs, top, z0], [xs, top, z1], [xs, yB1, z1], [xs, yB1, z0], [sx, 0, 0], UV.PANEL,
          Math.max(1, Math.round(Math.abs(z1 - z0) / 2.4)), [ao(top), ao(top), ao(yB1), ao(yB1)]);
      }
      // cornice lip under the box floor, with a gilt bead
      props.slab(0, yF - 0.13, zA - sgn * 0.12, hw + 0.45, 0.14, 0.2, UV.MARBLE, 6, [0.95, 0.93, 0.88]);
      props.box(0, yF - 0.28, zA - sgn * 0.31, hw + 0.45, 0.02, 0.02, 0, GOLD);
      // carved balustrade and its rail
      const zBal = zf - sgn * 0.12;
      props.slab(0, yF + BALUS_H / 2, zBal, hw, BALUS_H / 2, 0.09, UV.BALUS, Math.max(3, Math.round((2 * hw) / 1.7)));
      props.slab(0, yF + BALUS_H + 0.05, zBal, hw + 0.06, 0.05, 0.15, UV.MARBLE, 6);
      props.box(0, yF + BALUS_H + 0.105, zBal - sgn * 0.13, hw + 0.06, 0.012, 0.02, 0, GOLD);
      // side walls (marble outside, fresco inside) and the frescoed back wall
      for (const sx of [-1, 1]) {
        props.slab(sx * hw, (yF + yR) / 2, zc, 0.18, (yR - yF) / 2, hd, UV.MARBLE, 1, [0.9, 0.88, 0.84]);
        const xi = sx * (hw - 0.19);
        props.panels([xi, yF, zf], [xi, yF, zb], [xi, yR, zb], [xi, yR, zf], [-sx, 0, 0], UV.FRESCO, 2, [0.8, 0.8, 0.8]);
      }
      props.slab(0, (yF + yR) / 2, zb, hw, (yR - yF) / 2, 0.2, UV.FRESCO, Math.max(2, Math.round((2 * hw) / 2.6)), [0.85, 0.85, 0.85]);
      // gilded columns on the front, on marble bases, under gilt capitals
      const cols = side === "north" ? [-hw + 0.35, -hw / 3, hw / 3, hw - 0.35] : [-hw + 0.35, hw - 0.35];
      const zCol = zf - sgn * 0.32;
      for (const x of cols) {
        props.cyl(x, yF + 0.2, zCol, 0.19, 0.16, yR - yF - 0.36, 12, [1, 1, 1], undefined, 0, 0, UV.COLUMN);
        props.slab(x, yR - 0.08, zCol, 0.28, 0.08, 0.28, UV.COLUMN, 1);
        props.slab(x, yF + 0.1, zCol, 0.27, 0.1, 0.27, UV.MARBLE, 1);
      }
      // the marble step the front row sits on, behind the balustrade
      props.slab(0, yF + STEP_H / 2, sgn * (b0 - 0.2), hw - 0.25, STEP_H / 2, 0.36, UV.MARBLE, 4, [0.93, 0.91, 0.87]);
      // dais and throne (the emperor's purple-cushioned, the editor's curule)
      const zD = sgn * (b0 + 0.85);
      props.slab(0, yF + DAIS / 2, zD + sgn * 0.25, 1.5, DAIS / 2, 1.05, UV.MARBLE, 2, [0.95, 0.93, 0.9]);
      const yS = yF + DAIS;
      props.box(0, yS + 0.75, zD + sgn * 0.42, 0.5, 0.75, 0.07, 0, GOLD);              // throne back
      props.box(0, yS + 0.72, zD + sgn * 0.34, 0.42, 0.6, 0.02, 0, side === "north" ? [0.36, 0.08, 0.3] : [0.55, 0.12, 0.08]);
      for (const sx of [-1, 1]) props.box(sx * 0.52, yS + 0.32, zD + sgn * 0.12, 0.05, 0.32, 0.32, 0, GOLD);   // arms
      // canopy: purple for the emperor, madder red for the editor; a deep
      // fringed valance on the face, the cloth roof, its underside in shade
      const [cu0, cu1] = col(side === "north" ? 3 : 4);
      const yT = yR + 0.55;
      const xL = -hw - 0.4, xR = hw + 0.4, zF = zf - sgn * 0.45, zB = zb;
      const cl = (u, v) => [cu0 + (cu1 - cu0) * u, v];
      for (let k = 0; k < 6; k++) {
        const x0 = xL + ((xR - xL) * k) / 6, x1 = xL + ((xR - xL) * (k + 1)) / 6;
        cloth.quad([x0, yR - 0.05, zF], [x1, yR - 0.05, zF], [x1, yT, zF], [x0, yT, zF], nOut,
          [cl(0, 0.03), cl(1, 0.03), cl(1, 0.42), cl(0, 0.42)], [1, 1, 1], [0.15, 0.15, 0, 0], k);
      }
      cloth.quad([xL, yT, zF], [xR, yT, zF], [xR, yT + 0.6, zB], [xL, yT + 0.6, zB], [0, 1, 0], [cl(0, 0.3), cl(1, 0.3), cl(1, 0.9), cl(0, 0.9)], [1, 1, 1]);
      // swags over the base front between the columns, and tails at each
      // column: cloth hanging in a curve, gold fringe on the hem
      const [du0, du1] = col(side === "north" ? 3 : 4);
      const zS = zA - sgn * 0.2, ySw = yF - 0.24;
      const stops = [-hw - 0.2, ...cols, hw + 0.2].sort((p, q) => p - q);
      for (let j = 0; j < stops.length - 1; j++) {
        const xa = stops[j] + 0.18, xb = stops[j + 1] - 0.18;
        if (xb - xa < 0.6) continue;
        const SEG = 10;
        for (let k = 0; k < SEG; k++) {
          const f0 = k / SEG, f1 = (k + 1) / SEG;
          const sag = (f) => 0.22 + 0.42 * Math.sin(f * Math.PI);
          const bulge = (f) => 0.05 + 0.1 * Math.sin(f * Math.PI);
          const xa0 = xa + (xb - xa) * f0, xa1 = xa + (xb - xa) * f1;
          const ua = du0 + (du1 - du0) * f0, ub = du0 + (du1 - du0) * f1;
          const zb0 = zS - sgn * bulge(f0), zb1 = zS - sgn * bulge(f1);
          cloth.quad([X(xa0), ySw - sag(f0), zb0], [X(xa1), ySw - sag(f1), zb1], [X(xa1), ySw, zS], [X(xa0), ySw, zS], nOut,
            [[ua, 0.03], [ub, 0.03], [ub, 0.62], [ua, 0.62]], [[0.85, 0.85, 0.85], [0.85, 0.85, 0.85], [1, 1, 1], [1, 1, 1]], [0.2, 0.2, 0, 0], j);
        }
      }
      for (const x of stops.slice(1, -1)) {
        const w = 0.22, yb = top + 0.55;
        cloth.quad([X(x - w), yb, zS - sgn * 0.06], [X(x + w), yb, zS - sgn * 0.06], [X(x + w), ySw, zS], [X(x - w), ySw, zS], nOut,
          [[du0, 0.03], [du0 + (du1 - du0) * 0.4, 0.03], [du0 + (du1 - du0) * 0.4, 0.95], [du0, 0.95]], [1, 1, 1], [0.3, 0.3, 0, 0], x);
      }
      // eagle standards either side
      for (const sx of side === "north" ? [-1, 1] : []) {
        const x = sx * (hw + 1.0), z = zf + sgn * -0.3;
        const H0 = top + BOX_FLOOR + 1.6;
        props.cyl(x, top, z, 0.05, 0.04, H0 + 1.4 - top, 6, WOOD);
        props.box(x, H0 + 1.45, z, 0.1, 0.12, 0.08, 0, GOLD);                  // body
        props.box(x, H0 + 1.55, z, 0.42, 0.05, 0.04, 0, GOLD);                 // wings
        props.box(x, H0 + 1.05, z, 0.32, 0.03, 0.03, 0, GOLD);                 // cross-bar
        const [ru0, ru1] = col(0);
        cloth.quad([x - 0.3, H0 + 0.2, z], [x + 0.3, H0 + 0.2, z], [x + 0.3, H0 + 1.02, z], [x - 0.3, H0 + 1.02, z],
          [0, 0, sgn * -1], [[ru0, 0.35], [ru1, 0.35], [ru1, 0.97], [ru0, 0.97]], [1, 1, 1], [0.35, 0.35, 0, 0], sx);
      }
    };
    boxAt("north");
    boxAt("south");

    // --- materials ------------------------------------------------------------
    const clothMap = paintCloth(1130);
    const clothMat = new THREE.MeshStandardMaterial({
      map: clothMap, vertexColors: true, side: THREE.DoubleSide, alphaTest: 0.5,
      roughness: 0.92, metalness: 0, name: "dressing_cloth",
    });
    if (!clothMap) clothMat.color.set(0x8a2a1c);
    const U = this.uniforms;
    clothMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nattribute float aSway;\nattribute float aPhase;\nuniform float uTime;")
        .replace("#include <begin_vertex>", `#include <begin_vertex>
  float sw = sin(uTime * 1.25 + aPhase + position.y * 0.9) * 0.6 + sin(uTime * 2.3 + aPhase * 1.7) * 0.4;
  transformed += objectNormal * (sw * 0.09 * aSway);`);
    };
    clothMat.customProgramCacheKey = () => "colosseum_dressing_cloth_v1";
    // Props sample the box atlas; everything else points at its white tile,
    // so poles, braziers and rods keep their vertex colours.
    const boxMap = paintBox(1130);
    const propsMat = new THREE.MeshStandardMaterial({
      map: boxMap, vertexColors: true, roughness: 0.55, metalness: 0.2, name: "dressing_props",
    });

    const clothGeo = cloth.geometry();
    const clothMesh = new THREE.Mesh(clothGeo, clothMat);
    clothMesh.name = "dressing_cloth";
    clothMesh.castShadow = false;
    clothMesh.receiveShadow = true;
    const propsGeo = props.geometry();
    const propsMesh = new THREE.Mesh(propsGeo, propsMat);
    propsMesh.name = "dressing_props";
    propsMesh.castShadow = false;
    propsMesh.receiveShadow = true;
    this.group.add(clothMesh, propsMesh);

    // --- flames: billboards over each brazier, golden hour only --------------
    const fq = new THREE.PlaneGeometry(0.75, 1.1);
    fq.translate(0, 0.45, 0);
    const flameMat = new THREE.MeshBasicMaterial({
      color: 0xffffff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, name: "dressing_flame",
    });
    flameMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = U.uTime;
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vF;\nvarying float vSeed;")
        .replace("#include <project_vertex>", `
  vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vSeed = fract(sin(dot(c.xz, vec2(12.9898, 78.233))) * 43758.5453);
  vF = uv;
  vec3 toCam = cameraPosition - c; toCam.y = 0.0;
  vec3 rt = normalize(vec3(toCam.z, 0.0, -toCam.x) + 1e-5);
  float lick = 1.0 + 0.12 * sin(uTime * 9.0 + vSeed * 40.0) + 0.08 * sin(uTime * 15.0 + vSeed * 17.0);
  vec3 wp = c + rt * transformed.x + vec3(0.0, transformed.y * lick, 0.0);
  vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
  gl_Position = projectionMatrix * mvPosition;`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying vec2 vF;\nvarying float vSeed;")
        .replace("#include <map_fragment>", `
  vec2 q = vF - vec2(0.5, 0.0);
  float wob = sin(vF.y * 9.0 - uTime * 11.0 + vSeed * 30.0) * 0.06 * vF.y;
  float w = 0.42 * (1.0 - vF.y) * (0.6 + 0.4 * sin(vF.y * 3.1416));
  float body = smoothstep(w, w * 0.25, abs(q.x + wob)) * smoothstep(1.0, 0.55, vF.y) * smoothstep(0.0, 0.08, vF.y);
  vec3 hot = mix(vec3(1.0, 0.36, 0.06), vec3(1.0, 0.85, 0.45), smoothstep(0.35, 0.0, abs(q.x + wob)) * (1.0 - vF.y));
  diffuseColor = vec4(hot * 3.2 * body, 1.0);`);
    };
    flameMat.customProgramCacheKey = () => "colosseum_dressing_flame_v1";
    const flames = new THREE.InstancedMesh(fq, flameMat, Math.max(1, braziers.length));
    flames.name = "dressing_flames";
    const m = new THREE.Matrix4();
    braziers.forEach((p, i) => { m.makeTranslation(p[0], p[1], p[2]); flames.setMatrixAt(i, m); });
    flames.count = braziers.length;
    flames.instanceMatrix.needsUpdate = true;
    flames.frustumCulled = false;
    flames.renderOrder = 5;
    flames.visible = false;
    this.group.add(flames);

    this.parts = { cloth: clothMesh, props: propsMesh, flames };
    this.counts = { banners, braziers: braziers.length, clothTris: cloth.tris, propsTris: props.tris };
  }

  /** Per frame: cloth sway time. `torches` follows the lighting preset. */
  tick(timeSec, torches) {
    this.uniforms.uTime.value = timeSec;
    const on = !!torches;
    if (on !== this.torches) { this.torches = on; this.parts.flames.visible = on; }
  }
}

/** Build and attach the dressing to a built Colosseum. */
export function buildDressing(colosseum) {
  return new Dressing(colosseum);
}
