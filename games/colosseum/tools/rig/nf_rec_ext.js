// New-fight lane (2026-12-01): an extension of duel_rec.js (inject after it, and after ship_rec_ext.js).
// Adds to each recorder row, per cast fighter: vf (the DRAWN yaw), root (the drawn root x, y, z),
// roll (the actor's roll state: turn offset, warp offset, lastRoll), kitLow (lowest y of the weapon
// tip / grip and of the shield board, for "out of the sand"), and the camera's fov and position.
(() => {
  const R = window.__DREC__, G = window.__FFG3D__;
  if (!R || !R.onFrame || R.onFrame.__nf) return "no recorder / already";
  const base = R.onFrame;
  R.onFrame = (steps) => {
    const n0 = R.rows.length;
    base(steps);
    if (R.rows.length === n0) return;
    const row = R.rows[R.rows.length - 1];
    const bout = G.bout;
    const cam = G.camera || (bout && bout.deps && bout.deps.camera);
    if (cam) row.cam = { fov: +cam.fov.toFixed(3), p: [+cam.position.x.toFixed(3), +cam.position.y.toFixed(3), +cam.position.z.toFixed(3)] };
    for (const fr of row.f) {
      const rec = bout && bout.actors.get(fr.id);
      const a = rec && rec.actor;
      if (!a || !a.isCast) continue;
      fr.vf = +(a.visualFacing || 0).toFixed(4);
      fr.root = [+a.root.position.x.toFixed(4), +a.root.position.y.toFixed(4), +a.root.position.z.toFixed(4)];
      const d = a.debug ? null : null; void d;
      fr.roll = a._roll ? +a._roll.off.toFixed(4) : null;
      fr.warp = a._warp ? +a._warp.off.toFixed(4) : null;
      fr.lastRoll = a._lastRoll || null;
      fr.lift = +(a._lift || 0).toFixed(3);
      // (diagnosis) while rolling: which part of the body is lowest (the sampled skin vertex nearest bone)
      if (a._roll && a.lib && a.lib.bodySample && a.mesh) {
        const V = new a.root.position.constructor();
        let lo = Infinity, lp = null;
        for (const i of a.lib.bodySample) { a.mesh.getVertexPosition(i, V); V.applyMatrix4(a.mesh.matrixWorld); if (V.y < lo) { lo = V.y; lp = V.clone(); } }
        let best = null, bd = 1e9;
        for (const n of ["LeftHand", "RightHand", "Head", "Hips", "LeftFoot", "RightFoot", "LeftForeArm", "RightForeArm", "Spine2", "LeftShoulder", "RightShoulder", "LeftLeg", "RightLeg"]) {
          const b = a.bones.get("mixamorig" + n); if (!b) continue;
          const q = new a.root.position.constructor().setFromMatrixPosition(b.matrixWorld); const d = q.distanceTo(lp);
          if (d < bd) { bd = d; best = n; }
        }
        fr.low = { y: +lo.toFixed(3), part: best };
      }
      let low = Infinity;
      const k = a.kit && a.kit.weapon;
      if (k && k.tip) { const v = new k.tip.position.constructor().setFromMatrixPosition(k.tip.matrixWorld); low = Math.min(low, v.y); }
      if (k && k.holder) { const v = new k.holder.position.constructor().setFromMatrixPosition(k.holder.matrixWorld); low = Math.min(low, v.y); }
      fr.wLow = isFinite(low) ? +low.toFixed(3) : null;
      const sh = a.kit && a.kit.shield;
      if (sh && sh.holder && sh.holder.visible && a._shieldLowY) {
        let m = sh.mesh; if (!m) sh.holder.traverse((o) => { if (!m && o.isMesh) m = o; });
        if (m) { try { fr.sLow = +a._shieldLowY(m).toFixed(3); } catch (e) { /* */ } }
      }
    }
  };
  R.onFrame.__nf = true;
  return "nf rec ext ready";
})();
