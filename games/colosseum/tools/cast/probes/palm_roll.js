// Page probe for viewer.html (run: node tools/rig/ev.mjs --port=9444 @tools/cast/probes/palm_roll.js).
// Per body: roll of the modelled palm (PCA of hand-dominant vertices) vs the hand bone X axis roll.
(async () => {
  const C = __CAST__, T = C.THREE, S = C.S;
  const out = {};
  for (const b of Object.keys(S.bodies.bodies)) {
    await C.load(b, { weapon: "none", shield: "none" });
    const geo = S.mesh.geometry, pa = geo.attributes.position, si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, bones = S.mesh.skeleton.bones;
    const res = {};
    for (const side of ["Right", "Left"]) {
      const ids = new Set(bones.map((x, i) => [x.name, i]).filter(([n]) => n === `mixamorig${side}Hand` || n.startsWith(`mixamorig${side}Hand`)).map(([, i]) => i));
      // palm only: dominant bone = the hand bone itself (fingers curl differently per rig)
      const handIdx = bones.findIndex((x) => x.name === `mixamorig${side}Hand`);
      const pts = [];
      for (let v = 0; v < pa.count; v++) {
        let best = -1, bw = 0;
        for (let k = 0; k < 4; k++) { const w = sw.getComponent(v, k); if (w > bw) { bw = w; best = si.getComponent(v, k); } }
        if (best === handIdx) pts.push(new T.Vector3().fromBufferAttribute(pa, v));
      }
      const c = new T.Vector3(); pts.forEach((p) => c.add(p)); c.multiplyScalar(1 / pts.length);
      // covariance in the YZ plane (hand lies along X in the T-pose): the palm normal is the
      // direction of least spread across the hand
      let yy = 0, zz = 0, yz = 0;
      for (const p of pts) { const y = p.y - c.y, z = p.z - c.z; yy += y * y; zz += z * z; yz += y * z; }
      const ang = 0.5 * Math.atan2(2 * yz, zz - yy);          // major axis angle from +Z toward +Y
      const major = [Math.cos(ang), Math.sin(ang)];            // (z, y) components
      const knuckleRollDeg = Math.atan2(major[1], major[0]) * 180 / Math.PI;   // 0 = knuckle line along Z (palm flat down)
      const q = new T.Quaternion(); S.restWorld.get(`mixamorig${side}Hand`).decompose(new T.Vector3(), q, new T.Vector3());
      const hx = new T.Vector3(1, 0, 0).applyQuaternion(q);
      res[side] = { n: pts.length, mesh_palm_width_axis_roll_deg: +knuckleRollDeg.toFixed(1), flatness: +(Math.min(yy, zz) / Math.max(yy, zz)).toFixed(2),
        bone_X_roll_deg: +(Math.atan2(hx.y, hx.z) * 180 / Math.PI).toFixed(1) };
    }
    out[b] = res;
  }
  return out;
})()
