// v71 view lane: how far two drawn men pass into each other, every rendered frame (after the game's own rAF).
// Capsules in world space: torso hips->spine2 (r .14) and spine2->neck (r .15), head sphere (r .10) at the
// head bone + 0.08 up, forearm segments elbow->hand (r .045), the shield's own collision spheres, the tutor's
// board (4 points of its mesh box). Pen = r1 + r2 - distance (> 0 = drawn inside the other).
// __OV__.start(), __OV__.stop(), __OV__.report()
(() => {
  const OV = window.__OV__ = window.__OV__ || {};
  const T = window.THREE_REF || null;
  Object.assign(OV, { on: false, rows: [] });
  const V = () => ({ x: 0, y: 0, z: 0 });
  const wp = (o) => { const e = o.matrixWorld.elements; return { x: e[12], y: e[13], z: e[14] }; };
  const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
  const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
  const segDist = (p, a, b) => { const ab = sub(b, a), ap = sub(p, a); const t = Math.max(0, Math.min(1, dot(ap, ab) / (dot(ab, ab) || 1))); const q = { x: a.x + ab.x * t, y: a.y + ab.y * t, z: a.z + ab.z * t }; const d = sub(p, q); return Math.sqrt(dot(d, d)); };
  const segSeg = (a, b, c, d) => { let m = 1e9; for (let i = 0; i <= 8; i++) { const t = i / 8; const p = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t }; m = Math.min(m, segDist(p, c, d)); } return m; };
  function body(a) {
    const B = (n) => a.bones && a.bones.get("mixamorig" + n);
    const need = ["Hips", "Spine2", "Neck", "Head", "LeftArm", "LeftForeArm", "LeftHand", "RightArm", "RightForeArm", "RightHand"];
    if (!need.every((n) => B(n))) return null;
    const P = {}; for (const n of need) P[n] = wp(B(n));
    const head = { x: P.Head.x, y: P.Head.y + 0.08, z: P.Head.z };
    const hr = a.kit && a.kit.helmet ? 0.14 : 0.11;
    const caps = [[P.Hips, P.Spine2, 0.14, "torso"], [P.Spine2, P.Neck, 0.15, "torso"], [head, head, hr, "head"],
      [P.LeftArm, P.LeftForeArm, 0.055, "larm"], [P.RightArm, P.RightForeArm, 0.055, "rarm"],
      [P.LeftForeArm, P.LeftHand, 0.045, "larm"], [P.RightForeArm, P.RightHand, 0.045, "rarm"]];
    const sh = a.kit && a.kit.shield && a.kit.shield.holder && a.kit.shield.spheres;
    if (sh) { const m = a.kit.shield.holder.matrixWorld.elements; for (const s of sh) { const x = s[0], y = s[1], z = s[2]; const p = { x: m[0] * x + m[4] * y + m[8] * z + m[12], y: m[1] * x + m[5] * y + m[9] * z + m[13], z: m[2] * x + m[6] * y + m[10] * z + m[14] }; caps.push([p, p, s[3] * 0.85, "shield"]); } }
    const bd = a.kit && a.kit.board && a.kit.board.holder;
    if (bd) { let mesh = null; bd.traverse((o) => { if (!mesh && o.isMesh && o.geometry) mesh = o; });
      if (mesh) { const g = mesh.geometry; if (!g.boundingBox) g.computeBoundingBox(); const b = g.boundingBox, m = mesh.matrixWorld.elements;
        const ext = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z]; const big = ext.indexOf(Math.max(...ext));
        for (const u of [0.2, 0.5, 0.8]) { const c = [(b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2]; c[big] = [b.min.x, b.min.y, b.min.z][big] + ext[big] * u;
          const p = { x: m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12], y: m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13], z: m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14] };
          caps.push([p, p, 0.12, "board"]); } } }
    return caps;
  }
  function pen(A, B) {
    let best = { p: -9, k: "" };
    for (const a of A) for (const b of B) {
      if (a[3] !== "torso" && a[3] !== "head" && b[3] !== "torso" && b[3] !== "head") { if (!((a[3] === "shield" || a[3] === "board") && (b[3] === "shield" || b[3] === "board"))) continue; }
      const d = (a[0] === a[1] && b[0] === b[1]) ? Math.sqrt(dot(sub(a[0], b[0]), sub(a[0], b[0]))) : a[0] === a[1] ? segDist(a[0], b[0], b[1]) : b[0] === b[1] ? segDist(b[0], a[0], a[1]) : segSeg(a[0], a[1], b[0], b[1]);
      const p = a[2] + b[2] - d;
      if (p > best.p) best = { p, k: a[3] + ">" + b[3] };
    }
    return best;
  }
  OV.measure = () => {
    const G = window.__FFG3D__, bv = G && G.bout, m = G && G.match;
    if (!(bv && m && m.combat && m.state === "fight")) return null;
    let best = null;
    const recs = [...bv.actors.values()].filter((r) => r.fighter && r.fighter.alive && !r.fighter.isBeast && !r.mounted && r.actor && r.actor.bones);
    for (let i = 0; i < recs.length; i++) for (let j = i + 1; j < recs.length; j++) {
      const A = recs[i], B = recs[j]; if (A.fighter.team === B.fighter.team) continue;
      const d = Math.hypot(A.fighter.x - B.fighter.x, A.fighter.z - B.fighter.z); if (d > 1.8) continue;
      const ca = body(A.actor), cb = body(B.actor); if (!ca || !cb) continue;
      const x = pen(ca, cb), y = pen(cb, ca); const w = x.p >= y.p ? { p: x.p, k: A.fighter.id + ":" + x.k } : { p: y.p, k: B.fighter.id + ":" + y.k };
      let scr = null;
      const cam = G.camera, hA = A.actor.bones.get("mixamorigHead"), hB = B.actor.bones.get("mixamorigHead");
      if (cam && hA && hB) {
        const pr = (b, r) => { const e = b.matrixWorld.elements; const v = new hA.position.constructor(e[12], e[13] + 0.08, e[14]); const d = v.distanceTo(cam.position); v.project(cam); return { x: v.x * innerWidth / 2, y: v.y * innerHeight / 2, r: r / (d * Math.tan(cam.fov * Math.PI / 360)) * innerHeight / 2 }; };
        const a = pr(hA, 0.12), b = pr(hB, 0.12); scr = +(Math.hypot(a.x - b.x, a.y - b.y) / (a.r + b.r)).toFixed(2);
      }
      const hh = (hA && hB) ? +Math.hypot(hA.matrixWorld.elements[12] - hB.matrixWorld.elements[12], hA.matrixWorld.elements[13] - hB.matrixWorld.elements[13], hA.matrixWorld.elements[14] - hB.matrixWorld.elements[14]).toFixed(3) : null;
      const row = { hh, scr, t: +m.combat.time.toFixed(3), d: +d.toFixed(3), p: +w.p.toFixed(3), k: w.k, ph: [A.fighter.phase, B.fighter.phase], mv: [A.fighter._move ? A.fighter._move.id : null, B.fighter._move ? B.fighter._move.id : null] };
      if (!best || row.p > best.p) best = row;
    }
    return best;
  };
  function tick() {
    if (OV.on) { const r = OV.measure(); if (r) { r.ms = +performance.now().toFixed(0); OV.rows.push(r); } }
    requestAnimationFrame(tick);
  }
  if (!OV.loop) { OV.loop = true; requestAnimationFrame(tick); }
  OV.start = () => { OV.rows = []; OV.on = true; return 1; };
  OV.stop = () => { OV.on = false; return OV.rows.length; };
  OV.report = () => {
    const R = OV.rows; if (!R.length) return { n: 0 };
    const q = (arr, p) => { const s = [...arr].sort((a, b) => a - b); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(3); };
    const ds = R.map((r) => r.d), ps = R.map((r) => r.p);
    const kinds = {}; for (const r of R) if (r.p > 0.03) { const k = r.k.split(":")[1]; kinds[k] = (kinds[k] || 0) + 1; }
    const worst = [...R].sort((a, b) => b.p - a.p).slice(0, 6);
    return { n: R.length, dMin: q(ds, 0), dP05: q(ds, 0.05), penMed: q(ps, 0.5), penP90: q(ps, 0.9), penP99: q(ps, 0.99), penMax: q(ps, 1), over3cm: +(R.filter((r) => r.p > 0.03).length / R.length).toFixed(3), over8cm: +(R.filter((r) => r.p > 0.08).length / R.length).toFixed(3), kinds, worst };
  };
})();
