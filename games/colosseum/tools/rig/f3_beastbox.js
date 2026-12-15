// f3_beastbox.js (fix-3 lane): where the beast's mesh really is, in its root frame, vs the keep-out capsule
(() => {
  const b = __FFG3D__.bout; const r = [...b.actors.values()].find((r) => r.fighter.isBeast); if (!r) return null;
  const a = r.actor, V = a.root.position.constructor, v = new V();
  a.model.updateMatrixWorld(true); a.root.updateMatrixWorld(true);
  const inv = a.root.matrixWorld.clone().invert();
  const bins = {};
  a.model.traverse((o) => { if (!o.isSkinnedMesh) return; const c = o.geometry.attributes.position.count; for (let i = 0; i < c; i += 4) { o.getVertexPosition(i, v); v.applyMatrix4(o.matrixWorld).applyMatrix4(inv); const k = Math.round(v.z * 5) / 5; const e = bins[k] || (bins[k] = { x: 0, ylo: 9, yhi: -9 }); e.x = Math.max(e.x, Math.abs(v.x)); e.ylo = Math.min(e.ylo, v.y); e.yhi = Math.max(e.yhi, v.y); } });
  const out = Object.keys(bins).map(Number).sort((p, q) => p - q).map((k) => [k, +bins[k].x.toFixed(2), +bins[k].ylo.toFixed(2), +bins[k].yhi.toFixed(2)]);
  return { clip: a.currentName, phase: r.fighter.phase, hw: a.bodyHalfW, head: a.headHalfW, front: a.bodyFront, back: a.bodyBack, push: r.beastPush, scale: a.root.scale.x, bins: out };
})()
