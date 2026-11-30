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
import { paintCloth, CLOTH_COLS } from "./arena_paint.js";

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
  box(cx, cy, cz, hx, hy, hz, yaw, c, uv = [0.98, 0.5]) {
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
  cyl(x, y0, z, r0, r1, h, sides, c, uv = [0.98, 0.5], dx = 0, dz = 0) {
    for (let i = 0; i < sides; i++) {
      const a0 = (i / sides) * TAU, a1 = ((i + 1) / sides) * TAU, am = (a0 + a1) / 2;
      const n = [Math.cos(am), 0, Math.sin(am)];
      const B0 = [x + Math.cos(a0) * r0, y0, z + Math.sin(a0) * r0], B1 = [x + Math.cos(a1) * r0, y0, z + Math.sin(a1) * r0];
      const T0 = [x + dx + Math.cos(a0) * r1, y0 + h, z + dz + Math.sin(a0) * r1], T1 = [x + dx + Math.cos(a1) * r1, y0 + h, z + dz + Math.sin(a1) * r1];
      this.quad(B0, B1, T1, T0, n, [uv, uv, uv, uv], c);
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
    const BOX = { north: { hw: 6.2 }, south: { hw: 4.4 } };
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
    const Y_V0 = top + 3.15, Y_V1 = top + 3.8, Y_BACK = top + 4.5;
    const [vu0, vu1] = col(2);
    const STEP = 1.6;
    const nSeg = Math.round(pb.perimeter / STEP);
    for (let i = 0; i < nSeg; i++) {
      const tA = tAt(i * STEP), tB = tAt((i + 1) * STEP), tm = tAt((i + 0.5) * STEP);
      if (inBox(tm, 0.6)) continue;
      const n = inward(tm), ph = (i * 0.37) % TAU;
      const A0 = P(tA, 0, Y_V0, R_FRONT), B0 = P(tB, 0, Y_V0, R_FRONT);
      const A1 = P(tA, 0, Y_V1, R_FRONT), B1 = P(tB, 0, Y_V1, R_FRONT);
      cloth.quad(A0, B0, B1, A1, n, [[vu0, 0], [vu1, 0], [vu1, 1], [vu0, 1]], [1, 1, 1], [0.25, 0.25, 0, 0], ph);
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
    const boxAt = (side) => {
      const sgn = side === "north" ? -1 : 1;
      const hw = BOX[side].hw;
      const zf = sgn * (b0 - 1.0);           // balcony front, over the gate
      const zb = sgn * (b0 + 3.9);           // back wall
      const zc = (zf + zb) / 2, hd = Math.abs(zb - zf) / 2;
      // The floor stands clear of the podium tier's steps (they rise to
      // podium + 1.7 m under the box): a solid marble base fills below it.
      const yF = top + BOX_FLOOR;
      const yR = yF + 3.0;                    // canopy underside
      props.box(0, (top + yF) / 2, zc, hw + 0.3, (yF - top) / 2, hd + 0.1, 0, MARBLE);
      props.box(0, yF - 0.12, zf + sgn * -0.2, hw + 0.4, 0.14, 0.25, 0, [0.80, 0.74, 0.62]);
      // parapet with gilt rail
      props.box(0, yF + 0.5, zf + sgn * -0.12, hw, 0.5, 0.1, 0, MARBLE);
      props.box(0, yF + 1.02, zf + sgn * -0.12, hw + 0.05, 0.04, 0.14, 0, GOLD);
      // side walls and back wall
      for (const sx of [-1, 1]) props.box(sx * hw, (yF + yR) / 2, zc, 0.18, (yR - yF) / 2, hd, 0, [0.84, 0.80, 0.72]);
      props.box(0, (yF + yR) / 2, zb, hw, (yR - yF) / 2, 0.2, 0, [0.62, 0.20, 0.14]);
      // gilded columns on the front
      const cols = side === "north" ? [-hw + 0.35, -hw / 3, hw / 3, hw - 0.35] : [-hw + 0.35, hw - 0.35];
      for (const x of cols) {
        props.cyl(x, yF, zf + sgn * -0.35, 0.2, 0.17, yR - yF, 10, GOLD);
        props.box(x, yR - 0.08, zf + sgn * -0.35, 0.28, 0.08, 0.28, 0, GOLD);
        props.box(x, yF + 0.1, zf + sgn * -0.35, 0.28, 0.1, 0.28, 0, MARBLE);
      }
      // canopy slab: purple (emperor) / striped (editor), fringe on the face
      const [cu0, cu1] = col(side === "north" ? 3 : 2);
      const yT = yR + 0.35;
      const xL = -hw - 0.4, xR = hw + 0.4, zF = zf + sgn * 0.4, zB = zb;
      const cl = (u, v) => [cu0 + (cu1 - cu0) * u, v];
      cloth.quad([xL, yR, zF], [xR, yR, zF], [xR, yT, zF], [xL, yT, zF], [0, 0, sgn * -1], [cl(0, 0.0), cl(1, 0.0), cl(1, 0.22), cl(0, 0.22)], [1, 1, 1]);
      cloth.quad([xL, yT, zF], [xR, yT, zF], [xR, yT + 0.6, zB], [xL, yT + 0.6, zB], [0, 1, 0], [cl(0, 0.3), cl(1, 0.3), cl(1, 0.9), cl(0, 0.9)], [1, 1, 1]);
      cloth.quad([xL, yR, zF], [xR, yR, zF], [xR, yR, zB], [xL, yR, zB], [0, -1, 0], [cl(0, 0.3), cl(1, 0.3), cl(1, 0.9), cl(0, 0.9)], [0.7, 0.7, 0.7]);
      // drapes over the parapet: plain cloth, gold fringe at the hem (the
      // emperor's purple; the editor's in the awning stripe)
      const [du0, du1] = col(side === "north" ? 3 : 2);
      const nDr = side === "north" ? 4 : 3;
      for (let k = 0; k < nDr; k++) {
        const span = (2 * hw) / nDr;
        const x0 = -hw + k * span + 0.12, x1 = x0 + span - 0.24;
        const yb = top + 0.35 + (k % 2) * 0.25;
        cloth.quad([x0, yF + 1.0, zf + sgn * -0.25], [x1, yF + 1.0, zf + sgn * -0.25], [x1, yb, zf + sgn * -0.32], [x0, yb, zf + sgn * -0.32],
          [0, 0, sgn * -1], [[du0, 1.0], [du1, 1.0], [du1, 0.03], [du0, 0.03]], [1, 1, 1], [0, 0, 0.3, 0.3], k);
      }
      // throne (emperor) / curule chair (editor)
      props.box(0, yF + 0.25, zb - sgn * 1.0, 0.45, 0.25, 0.35, 0, GOLD);
      props.box(0, yF + 0.75, zb - sgn * 0.7, 0.45, 0.5, 0.07, 0, side === "north" ? [0.42, 0.12, 0.36] : GOLD);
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
    const propsMat = new THREE.MeshStandardMaterial({
      vertexColors: true, roughness: 0.55, metalness: 0.2, name: "dressing_props",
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
