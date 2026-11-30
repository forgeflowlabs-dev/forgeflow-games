// Page probe for viewer.html (run: node tools/rig/ev.mjs --port=9444 @tools/cast/probes/hand_twist.js).
// Per body: bind-frame twist about each bone axis vs the X Bot rest (from a clip GLB).
(async () => {
  const C = __CAST__, T = C.THREE, S = C.S;
  // X Bot rest frames from a clip GLB (armature-only, X Bot rest TRS)
  const { GLTFLoader } = await import("three/addons/loaders/GLTFLoader.js");
  const g = await new Promise((res, rej) => new GLTFLoader().load("../../assets/cast/clips/ss_guard_idle.glb", res, undefined, rej));
  g.scene.updateMatrixWorld(true);
  const X = new Map(); g.scene.traverse((o) => { if (o.name.startsWith("mixamorig")) X.set(o.name, o.getWorldQuaternion(new T.Quaternion())); });
  const out = {};
  const watch = ["mixamorigSpine2", "mixamorigNeck", "mixamorigHead", "mixamorigRightShoulder", "mixamorigRightArm", "mixamorigRightForeArm", "mixamorigRightHand", "mixamorigLeftArm", "mixamorigLeftForeArm", "mixamorigLeftHand", "mixamorigRightUpLeg", "mixamorigRightLeg", "mixamorigRightFoot", "mixamorigLeftFoot"];
  for (const b of Object.keys(S.bodies.bodies)) {
    await C.load(b, { weapon: "none", shield: "none" });
    const r = {};
    for (const n of watch) {
      const m = S.restWorld.get(n); if (!m) continue;
      const qb = new T.Quaternion(); m.decompose(new T.Vector3(), qb, new T.Vector3());
      const qx = X.get(n);
      const d = qx.clone().invert().multiply(qb);            // body bind frame in X Bot frame
      // swing-twist about Y (bone axis)
      const tw = new T.Quaternion(0, d.y, 0, d.w).normalize();
      const twist = 2 * Math.atan2(tw.y, tw.w) * 180 / Math.PI;
      const yb = new T.Vector3(0, 1, 0).applyQuaternion(qb), yx = new T.Vector3(0, 1, 0).applyQuaternion(qx);
      r[n.replace("mixamorig", "")] = { twist_deg: +twist.toFixed(1), axis_deg: +(Math.acos(Math.min(1, yb.dot(yx))) * 57.3).toFixed(1) };
    }
    out[b] = r;
  }
  return out;
})()
