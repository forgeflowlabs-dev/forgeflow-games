// Colosseum — the ceremonial gates.
//
// Four openings pierce the podium wall, and each carries meaning the player
// should feel before they read any UI:
//
//   Porta Triumphalis  (west, major axis)  — you enter here, to the horns
//   Porta Libitinaria  (east, major axis)  — the dead leave here
//   Beast gates        (north + south)     — portcullis to the pens
//
// The Triumphalis and Libitinaria are heavy double doors that swing inward;
// the beast gates are iron portcullises that grind straight up. Both share one
// normalised 0..1 timeline so the sequencing, dust and sound cues line up.
//
// Cost: each gate is 3 meshes (surround, leaf A, leaf B) and they are static
// geometry with a transform animation, so the whole system is 12 draw calls
// that never change count.

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { ARENA } from "../data/arena_spec.js";
import { clamp, smoothstep } from "../core/util.js";
import { paintDoor } from "./arena_paint.js";

// Depth of the passage behind each gate (m).
const TUNNEL_D = 10.0;

export class Gates {
  /**
   * @param {THREE.Object3D} parent
   * @param {object} opts { spec, materials, colosseum }
   */
  constructor(parent, { spec = ARENA, materials = null, colosseum = null } = {}) {
    this.parent = parent;
    this.spec = spec;
    this.colosseum = colosseum;

    this.group = new THREE.Group();
    this.group.name = "gates";
    parent.add(this.group);

    // 2026-11-30 (PD-08): the leaves are painted oak with iron straps and
    // bronze studs (arena_paint.js), and the passage behind is a TUNNEL —
    // unlit vertex colour, daylight-brown at the mouth, near black in the
    // middle, a warm lamp-lit back wall — instead of a flat black box. The
    // old box also sat in the podium's face plane, so it was drawn in front
    // of the shut doors: the black rectangle in every fight frame.
    const doorMap = paintDoor(20261130);
    this.mat = {
      stone: materials?.marble || new THREE.MeshStandardMaterial({ color: 0xd8cfb8, roughness: 0.7, name: "gate_stone" }),
      wood: new THREE.MeshStandardMaterial({
        color: doorMap ? 0xffffff : 0x5a4429, map: doorMap, roughness: 0.82, metalness: 0.05, name: "gate_door",
      }),
      iron: materials?.iron || new THREE.MeshStandardMaterial({ color: 0x33302c, roughness: 0.55, metalness: 0.72, name: "gate_iron" }),
      dark: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, name: "gate_tunnel" }),
    };
    // Cut-stone courses on the passage (local position: 0.45 m courses,
    // 0.9 m blocks, staggered, each block a slightly different tone), so the
    // little light in there falls on masonry, not on a flat colour.
    this.mat.dark.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLP;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvLP = position;");
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vLP;")
        .replace("#include <color_fragment>", `#include <color_fragment>
  float course = vLP.y / 0.45;
  float along = (vLP.x + vLP.z) / 0.9 + 0.5 * floor(course);
  vec2 cell = vec2(floor(along), floor(course));
  float tone = 0.82 + 0.36 * fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
  float joint = smoothstep(0.0, 0.05, fract(course)) * smoothstep(0.0, 0.035, fract(along));
  // the lamp-lit doorway at the far end (local z ~ -TUNNEL_D) is not masonry
  if (vLP.z > -${(TUNNEL_D - 0.03).toFixed(2)}) diffuseColor.rgb *= tone * mix(0.45, 1.0, joint);`);
    };
    this.mat.dark.customProgramCacheKey = () => "colosseum_gate_tunnel_v2";

    this.gates = {};
    for (const def of spec.gates) this.gates[def.id] = this._makeGate(def);
  }

  _makeGate(def) {
    const { floor, podium } = this.spec;
    // Anchor on the podium ellipse.
    const a = floor.a + 0.3;
    const b = floor.b + 0.3;
    const x = a * Math.cos(def.theta);
    const z = b * Math.sin(def.theta);

    const g = new THREE.Group();
    g.position.set(x, 0, z);
    // Orient so local +z faces INTO the arena (the doors you see from the sand)
    // and local -z runs outward through the wall (where the passage void and
    // the surround's depth extend).
    //
    // A yaw of t maps local +z to (sin t, 0, cos t). The inward direction here
    // is -(x,z) normalised, so we need sin t = -x/r and cos t = -z/r, i.e.
    // t = atan2(-x, -z). Adding PI on top of that (as this first did) points
    // local -z at the arena centre instead, which stood the whole gate — void
    // box, surround and all — out on the sand.
    g.rotation.y = Math.atan2(-x, -z);
    this.group.add(g);

    const W = def.width;
    // The opening has to live inside the podium: nothing may project above it
    // or the surround punches through the first tier of seating. It stops
    // ~0.6 m under the cornice so a flat arch of voussoirs fits between the
    // opening and the cornice (the cornice is the lintel above that). 3.0 m
    // still clears a mounted eques and the aurochs.
    const H = Math.min(def.height, podium.height - 1.0);
    const depth = podium.thickness + 1.4;

    // ---- the passage ------------------------------------------------------
    // A box seen from inside (BackSide), so its arena-facing end is culled
    // and the floor, walls, vault and back wall show. Unlit vertex colour,
    // modulated by a cut-stone course pattern in the shader.
    //
    // 2026-11-30 critic pass: an open gate read as a flat orange poster on
    // the wall. The camera sees mostly the BACK wall through the mouth, and
    // that wall was lit at lamp brightness — the colour test meant for it
    // (normal +z) actually matched the mouth face, which is culled, so the
    // back wall took the warm "far" gradient (0.33, 0.17, 0.07) over its whole
    // face. Now light falls off from the mouth (sand-bounced daylight) to near
    // black within a few metres, the back wall is dark, and the only warmth is
    // a small lamp-lit doorway at the far end: a dark passage with depth. The
    // passage is wider than the opening so the opened leaves lie along its
    // walls, where they are seen.
    const TD = TUNNEL_D, TW = W + 0.7;
    const voidGeo = new THREE.BoxGeometry(TW, H, TD, 4, 3, 14).toNonIndexed();
    voidGeo.translate(0, H / 2, -TD / 2 - 0.05);
    let passage;
    {
      const p = voidGeo.attributes.position, n = voidGeo.attributes.normal;
      const c = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) {
        const d = Math.max(0, -p.getZ(i) - 0.05);                    // metres from the mouth
        // BoxGeometry normals point OUT of the box: the far end wall's is -z
        // (the mouth's, +z, is the culled face), the floor's is -y.
        const endWall = n.getZ(i) < -0.5;
        const floor = n.getY(i) < -0.5;    // outward normal of the floor face points down
        const ceil = n.getY(i) > 0.5;
        // daylight bounced in off the sand, falling off with depth
        let k = 0.20 * Math.exp(-d / 1.7) + 0.014;
        if (floor) k *= 1.45;
        if (ceil) k *= 0.55;
        // a faint lamp half way down, on one wall
        const lamp = Math.exp(-((d - TD * 0.62) ** 2) / 2.2) * (p.getX(i) * Math.sign(def.theta + 0.1) > 0 ? 0.05 : 0.02);
        let r = k * 1.0 + lamp * 1.0, gg = k * 0.84 + lamp * 0.55, b = k * 0.66 + lamp * 0.22;
        // the end wall: dark (its lamp-lit doorway is a separate quad)
        if (endWall) { r = 0.016; gg = 0.012; b = 0.010; }
        c[i * 3] = r; c[i * 3 + 1] = gg; c[i * 3 + 2] = b;
      }
      voidGeo.setAttribute("color", new THREE.BufferAttribute(c, 3));
    }
    // the lit doorway at the far end: an arch-topped glow of lamplight, warm
    // and brightest low in the middle, falling to the dark of the wall at its
    // edges (a fan from a point near the threshold). Dim on purpose: a first
    // version at lamp brightness read as a small yellow poster.
    {
      const dw = Math.min(1.7, W * 0.3), dh = Math.min(2.5, H * 0.8), r = dw / 2;
      const out = [[-r, 0]];
      for (let k = 0; k <= 4; k++) out.push([-r, ((dh - r) * k) / 4]);
      for (let k = 1; k < 12; k++) { const a = Math.PI - (Math.PI * k) / 12; out.push([Math.cos(a) * r, dh - r + Math.sin(a) * r]); }
      for (let k = 4; k >= 0; k--) out.push([r, ((dh - r) * k) / 4]);
      const C = [0, 0], zD = -TD + 0.01;
      const hot = [0.13, 0.068, 0.026], rim = [0.03, 0.018, 0.010];
      const pos = [], col = [], nor = [];
      for (let k = 0; k < out.length - 1; k++) {
        let A = out[k], B = out[k + 1];
        // wound to face the mouth's camera through the BackSide material
        if ((A[0] - C[0]) * (B[1] - C[1]) - (A[1] - C[1]) * (B[0] - C[0]) > 0) [A, B] = [B, A];
        for (const [P, c] of [[C, hot], [A, rim], [B, rim]]) { pos.push(P[0], P[1], zD); col.push(...c); nor.push(0, 0, 1); }
      }
      const door = new THREE.BufferGeometry();
      door.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      door.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
      door.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
      voidGeo.deleteAttribute("uv");
      const merged = mergeGeometries([voidGeo, door], false);
      voidGeo.dispose(); door.dispose();
      passage = merged;
    }
    const voidMesh = new THREE.Mesh(passage, this.mat.dark);
    voidMesh.name = `${def.id}_void`;
    g.add(voidMesh);

    // ---- stone surround ---------------------------------------------------
    const surround = this._surround(W, H, depth, podium.height);
    const sMesh = new THREE.Mesh(surround, this.mat.stone);
    sMesh.name = `${def.id}_surround`;
    sMesh.castShadow = true;
    sMesh.receiveShadow = true;
    g.add(sMesh);

    const gate = { def, group: g, t: 0, state: "closed", width: W, height: H, tunnel: voidMesh };

    if (def.role === "beast") {
      // ---- portcullis -----------------------------------------------------
      const pc = this._portcullis(W * 0.92, H * 0.96);
      pc.name = `${def.id}_portcullis`;
      pc.position.z = -0.35;
      g.add(pc);
      gate.kind = "portcullis";
      gate.portcullis = pc;
      gate.travel = H * 1.02;
    } else {
      // ---- double doors ---------------------------------------------------
      // Hinged at the jambs, swinging inward (away from the arena, i.e. -z in
      // local space). Each leaf is a Group at the hinge with the panel offset
      // inward by half its width, so rotation is about the real hinge line.
      gate.kind = "doors";
      gate.leaves = [];
      for (const side of [-1, 1]) {
        const hinge = new THREE.Group();
        hinge.position.set(side * (W / 2), 0, -0.25);
        const panel = this._doorLeaf(W / 2, H);
        panel.position.x = -side * (W / 4);
        hinge.add(panel);
        hinge.userData.side = side;
        g.add(hinge);
        gate.leaves.push(hinge);
      }
      // open = flat against the passage walls (90 deg), where the player sees
      // them; past 90 they cut through the wall and vanished
      gate.swing = Math.PI * 0.5;
    }

    this._apply(gate);
    return gate;
  }

  /**
   * Rusticated jambs and a flat arch of voussoirs (with a projecting
   * keystone) filling the wall between the opening and the cornice. `top` is
   * the podium height; the voussoirs stop under its cornice.
   */
  _surround(W, H, depth, top) {
    const parts = [];
    const jw = 0.8;
    const zc = -depth / 2 + 0.25;
    // jambs in three courses, each slightly proud of the one above
    const courses = 3;
    for (const sx of [-1, 1]) {
      for (let k = 0; k < courses; k++) {
        const h = H / courses, inset = k === 0 ? 0.06 : 0;
        const j = new THREE.BoxGeometry(jw + inset, h - 0.03, depth + inset);
        j.translate(sx * (W / 2 + jw / 2), h * k + h / 2, zc + inset / 2);
        parts.push(j);
      }
    }
    // flat arch: wedge blocks radiating from a point well below the opening
    const archTop = top - 0.38;
    const span = W + jw * 2, n = 9;
    const cy = H - span * 0.9;
    for (let i = 0; i < n; i++) {
      const x0 = -span / 2 + (span * i) / n, x1 = x0 + span / n;
      const xm = (x0 + x1) / 2;
      const key = i === (n - 1) / 2;
      const b = new THREE.BoxGeometry(span / n - 0.04, archTop - H + (key ? 0.1 : 0), depth + (key ? 0.16 : 0));
      b.rotateZ(-Math.atan2(xm, H - cy) * 0.35);
      b.translate(xm, (H + archTop) / 2 + (key ? 0.03 : 0), zc + (key ? 0.08 : 0));
      parts.push(b);
    }
    // A colour per block. The shared marble material is vertex-coloured, and
    // a geometry with no colour attribute reads (0,0,0) there: the old
    // surround was drawn BLACK, half of the "black box" at every gate.
    const flat = parts.map((p, i) => {
      const g = p.toNonIndexed();
      const n = g.attributes.position.count, c = new Float32Array(n * 3);
      const v = 0.86 + ((i * 37) % 11) / 11 * 0.12;
      for (let k = 0; k < n; k++) { c[k * 3] = v; c[k * 3 + 1] = v * 0.97; c[k * 3 + 2] = v * 0.9; }
      g.setAttribute("color", new THREE.BufferAttribute(c, 3));
      return g;
    });
    const m = mergeGeometries(flat, false);
    parts.forEach((p) => p.dispose());
    return m;
  }

  /**
   * An oak leaf built to span 0..w from its hinge: one slab carrying the
   * painted planks, straps and studs, plus a raised frame rail top and
   * bottom so the edge catches light.
   */
  _doorLeaf(w, h) {
    const slab = new THREE.BoxGeometry(w * 0.99, h, 0.2);
    slab.translate(0, h / 2, 0);
    const mesh = new THREE.Mesh(slab, this.mat.wood);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** An iron grid that lifts straight up. */
  _portcullis(w, h) {
    const parts = [];
    const bar = 0.09;
    const N = Math.max(5, Math.round(w / 0.55));
    for (let i = 0; i <= N; i++) {
      const x = -w / 2 + (w * i) / N;
      const b = new THREE.BoxGeometry(bar, h, bar);
      b.translate(x, h / 2, 0);
      parts.push(b);
    }
    const M = Math.max(3, Math.round(h / 0.8));
    for (let j = 1; j <= M; j++) {
      const y = (h * j) / (M + 1);
      const b = new THREE.BoxGeometry(w, bar * 0.8, bar * 0.8);
      b.translate(0, y, 0);
      parts.push(b);
    }
    // spiked bottom edge — the detail that makes it read as a portcullis
    for (let i = 0; i <= N; i++) {
      const x = -w / 2 + (w * i) / N;
      const s = new THREE.ConeGeometry(bar * 1.1, 0.34, 4);
      s.rotateX(Math.PI);
      s.translate(x, -0.17, 0);
      parts.push(s.toNonIndexed());
      s.dispose();
    }
    const geo = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)), false);
    parts.forEach((p) => p.dispose());
    const mesh = new THREE.Mesh(geo, this.mat.iron);
    mesh.castShadow = true;
    return mesh;
  }

  // -- control -------------------------------------------------------------

  /** Open a gate by id. Returns the gate record. */
  open(id) {
    const g = this.gates[id];
    if (g && g.state !== "open") g.state = "opening";
    return g;
  }

  close(id) {
    const g = this.gates[id];
    if (g && g.state !== "closed") g.state = "closing";
    return g;
  }

  isOpen(id) {
    const g = this.gates[id];
    return !!g && g.t >= 0.995;
  }

  /** World position just inside a gate — where a fighter walks in to. */
  entryPoint(id, inset = 4.0) {
    const g = this.gates[id];
    if (!g) return new THREE.Vector3();
    const p = g.group.position;
    const dir = new THREE.Vector3(-p.x, 0, -p.z).normalize();
    return new THREE.Vector3(p.x, 0, p.z).addScaledVector(dir, inset);
  }

  /**
   * Advance all gates. Returns events for the audio/dust systems:
   * `{id, event}` with event in 'start' | 'moving' | 'done' | 'shut'.
   */
  update(dt) {
    const events = [];
    for (const id in this.gates) {
      const g = this.gates[id];
      if (g.state === "closed" || g.state === "open") continue;
      const prev = g.t;
      // Heavy doors take their time — 3.4 s open, 2.6 s shut. The weight is
      // most of the drama, so this is deliberately slower than feels efficient.
      if (g.state === "opening") {
        g.t = clamp(g.t + dt / 3.4, 0, 1);
        if (prev === 0) events.push({ id, event: "start", gate: g });
        if (g.t >= 1) { g.state = "open"; events.push({ id, event: "done", gate: g }); }
      } else if (g.state === "closing") {
        g.t = clamp(g.t - dt / 2.6, 0, 1);
        if (g.t <= 0) { g.state = "closed"; events.push({ id, event: "shut", gate: g }); }
      }
      this._apply(g);
    }
    return events;
  }

  _apply(g) {
    const e = smoothstep(g.t);
    if (g.kind === "portcullis") {
      g.portcullis.position.y = e * g.travel;
    } else {
      for (const hinge of g.leaves) {
        hinge.rotation.y = -hinge.userData.side * e * g.swing;
      }
      // Shut doors hide the passage entirely: do not draw it.
      if (g.tunnel) g.tunnel.visible = g.t > 0.001;
    }
  }

  stats() {
    const out = {};
    for (const id in this.gates) out[id] = { state: this.gates[id].state, t: +this.gates[id].t.toFixed(2) };
    return out;
  }

  dispose() {
    this.group.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
    Object.values(this.mat).forEach((m) => m.dispose && m.dispose());
    this.parent.remove(this.group);
  }
}
