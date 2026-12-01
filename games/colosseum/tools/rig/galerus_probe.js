// node ev.mjs --port=9337 @galerus_probe.js
// Connected pieces (welded by position) of the player's body mesh around the
// left shoulder: is the retiarius' galerus a loose shell over skin?
(() => {
  const a = __FFG3D__.showcase.actor, lib = a.lib, g = lib.mesh.geometry;
  const P = g.attributes.position, idx = g.index.array, n = P.count;
  const key = new Map(), weld = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(P.getX(i) * 1e4)},${Math.round(P.getY(i) * 1e4)},${Math.round(P.getZ(i) * 1e4)}`;
    if (!key.has(k)) key.set(k, i);
    weld[i] = key.get(k);
  }
  const par = new Int32Array(n).map((_, i) => i);
  const root = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < idx.length; t += 3) {
    const r0 = root(weld[idx[t]]);
    for (const v of [idx[t + 1], idx[t + 2]]) { const r = root(weld[v]); if (r !== r0) par[r] = r0; }
  }
  const comp = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = root(weld[idx[t]]);
    let c = comp.get(r);
    if (!c) comp.set(r, c = { tris: 0, mn: [9, 9, 9], mx: [-9, -9, -9], first: t / 3 });
    c.tris++;
    for (const v of [idx[t], idx[t + 1], idx[t + 2]]) { const p = [P.getX(v), P.getY(v), P.getZ(v)]; for (let k = 0; k < 3; k++) { c.mn[k] = Math.min(c.mn[k], p[k]); c.mx[k] = Math.max(c.mx[k], p[k]); } }
  }
  const list = [...comp.entries()].map(([r, c]) => ({ r, ...c, mn: c.mn.map((x) => +x.toFixed(3)), mx: c.mx.map((x) => +x.toFixed(3)) }));
  list.sort((p, q) => q.tris - p.tris);
  window.__GAL__ = { root, weld, idx };
  return { pieces: list.length, biggest: list.slice(0, 12) };
})()
