/**
 * A COARSER BODY FOR A CROWD [M10 WAR]. Every foe is about 26,000 triangles, drawn
 * for the picture, the depth and the shadow; twenty of them was the cost of a
 * fight. coarse() makes a second index over the SAME vertices: all that fall in one
 * cell of a grid are drawn as the one nearest its middle, and triangles that
 * close up are left out. Same skin, same clips, no new vertex data.
 *
 * `cells` = grid cells along the tallest side. `charts` > 0 keeps vertices apart
 * that lie far from each other in the texture (needed wherever it is seen).
 */
import * as THREE from "three";

export function coarse(geometry, cells, charts = 0) {
    const P = geometry.attributes.position, T = charts > 0 ? geometry.attributes.uv : null, I = geometry.index, n = P.count;
    if (geometry.boundingBox === null) geometry.computeBoundingBox();
    const b = geometry.boundingBox, size = Math.max(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) / cells || 1;
    const rep = new Uint32Array(n), of = new Map(), best = [], off = [];
    for (let i = 0; i < n; i++) {
        const x = (P.getX(i) - b.min.x) / size, y = (P.getY(i) - b.min.y) / size, z = (P.getZ(i) - b.min.z) / size;
        const cx = Math.floor(x), cy = Math.floor(y), cz = Math.floor(z);
        let key = (cx * 512 + cy) * 512 + cz;
        if (T !== null) key = (key * 64 + (Math.floor(T.getX(i) * charts) & 63)) * 64 + (Math.floor(T.getY(i) * charts) & 63);
        const dx = x - cx - 0.5, dy = y - cy - 0.5, dz = z - cz - 0.5, d = dx * dx + dy * dy + dz * dz;
        let k = of.get(key);
        if (k === undefined) { k = best.length; of.set(key, k); best.push(i); off.push(d); }
        else if (d < off[k]) { best[k] = i; off[k] = d; }
        rep[i] = k;
    }
    const out = [], m = I !== null ? I.count : n;
    for (let t = 0; t < m; t += 3) {
        const p = rep[I !== null ? I.getX(t) : t], q = rep[I !== null ? I.getX(t + 1) : t + 1], r = rep[I !== null ? I.getX(t + 2) : t + 2];
        if (p !== q && q !== r && r !== p) out.push(best[p], best[q], best[r]);
    }
    const g = new THREE.BufferGeometry();
    for (const name in geometry.attributes) g.setAttribute(name, geometry.attributes[name]);
    g.setIndex(new THREE.BufferAttribute(n > 65535 ? new Uint32Array(out) : new Uint16Array(out), 1));
    if (geometry.boundingSphere === null) geometry.computeBoundingSphere();
    g.boundingSphere = geometry.boundingSphere; g.boundingBox = b;
    return g;
}
