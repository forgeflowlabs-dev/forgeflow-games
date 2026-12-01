// f3_ovdbg.js (fix-3 lane): one sample -- the keep-out model's clearance vs the mesh overlap, same frame
(() => {
  const m = __FFG3D__.match, b = __FFG3D__.bout; if (!m || !b || m.state !== 'fight') return null;
  m.player.hp = Math.max(m.player.hp, 80);
  let br = null, pr = null;
  for (const r of b.actors.values()) { if (r.fighter.isBeast) br = r; else if (r.fighter === m.player) pr = r; }
  br.fighter.hp = Math.max(br.fighter.hp, 30);
  const a = br.actor, V = a.root.position.constructor, v = new V();
  a.root.updateMatrixWorld(true); pr.actor.root.updateMatrixWorld(true);
  const Bn = (n) => { const x = pr.actor.bones.get('mixamorig' + n); return x ? new V().setFromMatrixPosition(x.matrixWorld) : null; };
  const segs = [['Hips', 'Spine2', 0.16], ['Spine2', 'Neck', 0.15], ['Neck', 'Head', 0.1], ['Head', 'HeadTop_End', 0.12], ['LeftUpLeg', 'LeftLeg', 0.1], ['LeftLeg', 'LeftFoot', 0.08], ['RightUpLeg', 'RightLeg', 0.1], ['RightLeg', 'RightFoot', 0.08], ['LeftArm', 'LeftForeArm', 0.08], ['LeftForeArm', 'LeftHand', 0.07], ['RightArm', 'RightForeArm', 0.08], ['RightForeArm', 'RightHand', 0.07]].map(([p, q, r]) => [Bn(p), Bn(q), r, p]).filter((s) => s[0] && s[1]);
  const segD = (pt, A, C) => { const ab = C.clone().sub(A), t = Math.max(0, Math.min(1, pt.clone().sub(A).dot(ab) / Math.max(1e-9, ab.lengthSq()))); return pt.distanceTo(A.clone().addScaledVector(ab, t)); };
  let inside = 0; const parts = {}, mine = {};
  const bonesOf = {}; 
  a.model.traverse((o) => { if (!o.isSkinnedMesh) return; const c = o.geometry.attributes.position.count; const sk = o.skeleton; const si = o.geometry.attributes.skinIndex, sw = o.geometry.attributes.skinWeight;
    for (let i = 0; i < c; i += 6) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld);
      for (const [A, C, r, nm] of segs) if (segD(v, A, C) < r) { inside++; mine[nm] = (mine[nm] || 0) + 1; let bi = 0, bw = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); bi = si.getComponent(i, k); } const bn = sk.bones[bi].name.replace('Bip01 ', ''); parts[bn] = (parts[bn] || 0) + 1; break; } } });
  // keep-out model clearance (2D, as the keep-out sees it)
  let minC = 9, who = null;
  for (const bb of a.bodyBalls) { const p = new V().setFromMatrixPosition(bb.bone.matrixWorld); for (const [A, C, r, nm] of segs) for (const t of [0, 0.5, 1]) { const q = A.clone().lerp(C, t); if (Math.abs(q.y - p.y) > bb.r + r + 0.25) continue; const d = Math.hypot(q.x - p.x, q.z - p.z) - bb.r - r; if (d < minC) { minC = d; who = bb.bone.name.replace('Bip01 ', '') + '/' + nm; } } }
  return { inside, parts, mine, minC: +minC.toFixed(3), who, ph: br.fighter.phase, clip: a.currentName, push: br.beastPush };
})()
