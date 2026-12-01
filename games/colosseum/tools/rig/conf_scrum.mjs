// Switches for scrum.mjs ab: the seven-fighter scrum held still (or live).
// Every switch is undone by its off-expression; all state lives on window.__SW__.
export const SETUP = `(() => {
  const G = __FFG3D__;
  G.res.pinned = true; G.res.apply(${process.env.SCALE || 0.55});
  const roots = [], meshes = [];
  for (const [id, r] of G.bout.actors) { const a = r.actor; if (!a || !a.root) continue; roots.push(a.root);
    a.root.traverse((o) => { if (o.isMesh) meshes.push(o); }); }
  // nearest-first by distance to the camera
  const c = G.camera.position;
  roots.sort((x, y) => x.position.distanceToSquared(c) - y.position.distanceToSquared(c));
  const W = window.__SW__ = { roots, meshes, saved: new Map() };
  W.hideFrom = (k) => { roots.forEach((r, i) => { r.visible = i < k; }); return k; };
  W.normals = (on) => { for (const m of meshes) for (const mat of [].concat(m.material)) {
      if (!on) { if (mat.normalMap) { W.saved.set(mat, mat.normalMap); mat.normalMap = null; mat.needsUpdate = true; } }
      else if (W.saved.has(mat)) { mat.normalMap = W.saved.get(mat); W.saved.delete(mat); mat.needsUpdate = true; } } return true; };
  W.kit = (on) => { for (const m of meshes) if (!m.isSkinnedMesh) m.visible = on; return true; };
  W.recv = (on) => { for (const m of meshes) { m.receiveShadow = on; for (const mat of [].concat(m.material)) mat.needsUpdate = true; } return true; };
  return { roots: roots.length, meshes: meshes.length, skinned: meshes.filter((m) => m.isSkinnedMesh).length, scale: G.res.scale, canvas: [G.renderer.domElement.width, G.renderer.domElement.height] };
})()`;
export const TEARDOWN = `(() => { const W = __SW__; W.hideFrom(99); W.normals(true); W.kit(true); __FFG3D__.grounding.ground.cast = __FFG3D__.grounding.castProjected; __FFG3D__.res.pinned = false; return true; })()`;
export const SWITCHES = [
  ["visible 4 nearest", "__SW__.hideFrom(4)", "__SW__.hideFrom(99)"],
  ["visible 2 nearest", "__SW__.hideFrom(2)", "__SW__.hideFrom(99)"],
  ["ground cast pass off", "__FFG3D__.grounding.ground.cast = false", "__FFG3D__.grounding.ground.cast = __FFG3D__.grounding.castProjected"],
  ["normal maps off", "__SW__.normals(false)", "__SW__.normals(true)"],
  ["helmets+kit hidden", "__SW__.kit(false)", "__SW__.kit(true)"],
  ["fighters hidden (all)", "__SW__.hideFrom(0)", "__SW__.hideFrom(99)"],
];
