/**
 * Keep Crusher — Static Sub-Mesh Batching (draw-call reduction)
 *
 * Castle blocks, garrison characters, the launcher rig and the diorama are authored as many small
 * meshes (merlons, arrow-slits, rafters, straps, armour plates...). Each one costs a draw call in the
 * main pass AND another in the shadow pass. This helper merges every leaf mesh that does not move
 * relative to its nearest *animated* ancestor into one geometry per (material, shadow-flags) bucket.
 *
 * Rules (so behaviour is unchanged):
 *  - `keep` nodes (animated pivots / meshes referenced by game code) are never merged away, and
 *    meshes below a keep node are merged into that node's local frame, so the node still animates them.
 *  - Only leaf meshes (no children) with a single material are merged.
 *  - A bucket with only one mesh is left as-is.
 *  - Created geometries are recorded on root.userData.batchedGeometries so callers can dispose them.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const _inv = new THREE.Matrix4();
const _rel = new THREE.Matrix4();

function collectUserDataRefs(obj, out) {
  const visit = (v, depth) => {
    if (!v || depth > 3) return;
    if (v.isObject3D) {
      out.add(v);
      return;
    }
    if (Array.isArray(v)) {
      for (const x of v) visit(x, depth + 1);
      return;
    }
    if (typeof v === 'object' && !(v.isMaterial || v.isColor || v.isTexture || v.isBufferGeometry)) {
      for (const k of Object.keys(v)) visit(v[k], depth + 1);
    }
  };
  visit(obj.userData, 0);
}

function normalizeGeometry(geo, keepUv) {
  let g = geo.index ? geo.toNonIndexed() : geo.clone();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && !(keepUv && name === 'uv')) {
      g.deleteAttribute(name);
    }
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  g.morphAttributes = {};
  g.clearGroups();
  return g;
}

/**
 * @param {THREE.Object3D} root
 * @param {{ keep?: Iterable<THREE.Object3D> }} opts
 * @returns {{ before: number, after: number }} mesh counts
 */
export function batchStaticSubmeshes(root, opts = {}) {
  const keep = new Set(opts.keep || []);
  keep.add(root);
  root.traverse((o) => collectUserDataRefs(o, keep));

  // Any ancestor of a keep node must also stay (we never delete it, and its transform matters).
  const protectedAncestors = new Set();
  for (const k of keep) {
    let p = k.parent;
    while (p && p !== root) {
      protectedAncestors.add(p);
      p = p.parent;
    }
  }

  root.updateMatrixWorld(true);

  let before = 0;
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    before++;
    if (keep.has(o) || protectedAncestors.has(o)) return;
    if (o.isInstancedMesh || o.isSkinnedMesh || Array.isArray(o.material)) return;
    if (o.children.length > 0 || !o.visible) return;
    if (o.morphTargetInfluences) return;

    // Nearest animated ancestor (or root) defines the frame we merge into.
    let anchor = o.parent;
    while (anchor && anchor !== root && !keep.has(anchor)) anchor = anchor.parent;
    if (!anchor) return;
    // Every node between mesh and anchor must be static & visible (not an animated pivot).
    let p = o.parent;
    let ok = true;
    while (p && p !== anchor) {
      if (!p.visible) ok = false;
      p = p.parent;
    }
    if (!ok) return;

    const key = `${anchor.uuid}|${o.material.uuid}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${o.renderOrder}`;
    if (!buckets.has(key)) buckets.set(key, { anchor, material: o.material, meshes: [], cast: o.castShadow, recv: o.receiveShadow, renderOrder: o.renderOrder });
    buckets.get(key).meshes.push(o);
  });

  const created = root.userData.batchedGeometries || [];
  let removed = 0;
  let added = 0;
  for (const b of buckets.values()) {
    if (b.meshes.length < 2) continue;
    const keepUv = b.meshes.every((m) => m.geometry.attributes.uv);
    _inv.copy(b.anchor.matrixWorld).invert();
    const geos = [];
    for (const m of b.meshes) {
      const g = normalizeGeometry(m.geometry, keepUv);
      _rel.multiplyMatrices(_inv, m.matrixWorld);
      g.applyMatrix4(_rel);
      geos.push(g);
    }
    const merged = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!merged) continue;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    const mesh = new THREE.Mesh(merged, b.material);
    mesh.castShadow = b.cast;
    mesh.receiveShadow = b.recv;
    mesh.renderOrder = b.renderOrder;
    mesh.name = 'batched';
    b.anchor.add(mesh);
    created.push(merged);
    added++;
    for (const m of b.meshes) {
      m.parent?.remove(m);
      removed++;
    }
  }
  root.userData.batchedGeometries = created;
  return { before, after: before - removed + added };
}

/**
 * Disposes every geometry owned by an Object3D subtree except shared/cached ones.
 * `sharedGeometries` lists module-level geometries that must survive.
 */
export function disposeObjectGeometries(root, sharedGeometries = null) {
  root.traverse((o) => {
    if (!o.geometry) return;
    if (sharedGeometries && sharedGeometries.has(o.geometry)) return;
    if (o.geometry.userData?.shared) return;
    o.geometry.dispose();
  });
}
