/**
 * cars.js - r5/cars (owner 2026-12-07: "yes credit line is fine, bring the cars back"): the realistic CC-BY car set that replaces the toy cars.
 *
 * ASSETS (assets/props/cars_cc/, built by F:/lc_p23/r5/cars/tools from the Sketchfab packs credited in CREDITS.md; CC-BY 4.0, modified: decimated / atlased /
 * recoloured): cars.glb (medium and up: 14 models x near 6-9.6k / far 1.4k / lod2 0.5k triangles) and cars_low.glb (LOW and phones: far + lod2 only, a 256 x 384
 * atlas). ONE material (car_atlas: albedo + ORM, ORM red = the paint mask), metres, front = +Z, base at y = 0, footprint centred on the origin.
 *
 * DRAWING: every car of the map is ONE THREE.BatchedMesh (one multi-draw call, one more per shadow pass), each car one instance whose geometry is switched
 * near / far / lod2 by its distance to the camera (cull(), run from maps.js's prop cull pass, so map.cullNow() covers it); per-object frustum culling is
 * three's (perObjectFrustumCulled). A paintable model is tinted per instance (setColorAt): the atlas stores its paint as neutral grey (0.8 sRGB) and the
 * fragment shader mixes base x tint over the paint mask only (glass, tyres, lamps, liveries, rust keep their texels).
 *
 * WHAT EACH CAR IS (model, paint, colliders, keep-out) is decided in maps.js (assignCar / carBoxes / carFootprint next to its WORLD_CARS export): pure functions of
 * the anchor and the baked table (_tools/bake_prop_colliders.mjs -> prop_colliders.json `cars`), so every client builds the same world whether or not this
 * module or the GLB loaded. This module only DRAWS (a page that fails to load it has invisible-but-solid cars, like a prop whose GLB failed).
 */
import * as THREE from "three";

// LOD distances (m) per tier: near model within R0, far within R1, lod2 beyond (to the props' draw distance). LOW has no near model (cars_low.glb).
const LOD = { low: [0, 60], medium: [30, 120], high: [35, 150], ultra: [50, 220] };

/** float copy of a (quantized) glTF geometry with its node transform baked in: position, normal, uv, index */
function bakeGeo(mesh) {
  const src = mesh.geometry, out = new THREE.BufferGeometry();
  for (const name of ["position", "normal", "uv"]) {
    const a = src.attributes[name];
    if (!a) continue;
    const k = a.itemSize, arr = new Float32Array(a.count * k);
    for (let i = 0; i < a.count; i++) for (let j = 0; j < k; j++) arr[i * k + j] = a.getComponent(i, j);
    out.setAttribute(name, new THREE.BufferAttribute(arr, k));
  }
  if (src.index) out.setIndex(new THREE.BufferAttribute(Uint32Array.from(src.index.array), 1));
  out.applyMatrix4(mesh.matrixWorld);
  out.computeBoundingBox(); out.computeBoundingSphere();
  return out;
}

/** The paint: the batch colour only over the paint mask (ORM red). diffuse = mix(texel, tint * texel / 0.6, mask); 0.6 = the linear value of the atlas's 0.8 sRGB grey. */
function paintMaterial(mat) {
  const m = mat.clone();
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <color_fragment>", "")
      .replace("#include <roughnessmap_fragment>", [
        "#include <roughnessmap_fragment>",
        "#if defined( USE_BATCHING_COLOR ) && defined( USE_ROUGHNESSMAP )",
        "  diffuseColor.rgb = mix( diffuseColor.rgb, vColor * diffuseColor.rgb * 1.65, texelRoughness.r );",
        "#endif",
      ].join("\n"));
  };
  m.customProgramCacheKey = () => "lc-carpaint-1";
  m.name = "car_atlas_paint";
  return m;
}

/**
 * Build the drawn cars. items: [{x, y, z, ry, tx, tz, model, paint}] (maps.js, after grounding and the keep-out filter). opts: { url, tier }.
 * -> null if the GLB did not load (the colliders stand regardless), else { mesh, models, cull(px, py, pz, D), stats }.
 */
export async function buildCars(W, group, items, opts) {
  if (!items.length) return null;
  let root;
  try { root = await W.kernel.loadGLTF(opts.url); } catch (e) { console.warn("[cars] load failed", opts.url, e); return null; }
  root.updateMatrixWorld(true);
  const models = {};
  let mat = null;
  root.traverse((o) => {
    if (!o.isMesh) return;
    const m = /^(near|far|lod2)_(\w+)$/.exec(o.name);
    if (!m) return;
    (models[m[2]] = models[m[2]] || {})[m[1]] = bakeGeo(o);
    if (!mat && o.material) mat = Array.isArray(o.material) ? o.material[0] : o.material;
  });
  for (const id in models) { const L = models[id]; if (!L.near) L.near = L.far || L.lod2; if (!L.far) L.far = L.near; if (!L.lod2) L.lod2 = L.far; }
  const used = [...new Set(items.map((it) => it.model))].filter((id) => models[id]);
  if (!used.length || !mat) return null;
  let nv = 0, ni = 0;
  const geos = [];
  for (const id of used) for (const lv of ["near", "far", "lod2"]) { const gq = models[id][lv]; if (geos.indexOf(gq) < 0) { geos.push(gq); nv += gq.attributes.position.count; ni += gq.index.count; } }
  const bm = new THREE.BatchedMesh(items.length, nv, ni, paintMaterial(mat));
  const gid = new Map();
  for (const gq of geos) gid.set(gq, bm.addGeometry(gq));
  const tier = opts.tier in LOD ? opts.tier : "medium", R = LOD[tier];
  const inst = new Int32Array(items.length).fill(-1), cur = new Int8Array(items.length).fill(-1), lv = [];
  const Mx = new THREE.Matrix4(), Q = new THREE.Quaternion(), Qt = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), vt = new THREE.Vector3(), col = new THREE.Color();
  const px = new Float32Array(items.length), pz = new Float32Array(items.length);
  for (let i = 0; i < items.length; i++) {
    const it = items[i], L = models[it.model];
    if (!L) continue;
    const ids = [gid.get(L.near), gid.get(L.far), gid.get(L.lod2)];
    lv.push(ids);
    const k = bm.addInstance(ids[R[0] > 0 ? 0 : 1]);
    inst[i] = k; cur[i] = R[0] > 0 ? 0 : 1;
    Q.setFromAxisAngle(up, it.ry || 0);
    if (it.tx || it.tz) { Qt.setFromUnitVectors(up, vt.set(-it.tx, 1, -it.tz).normalize()); Q.premultiply(Qt); }   // laid on its ground plane, as maps.js lays a prop
    Mx.compose(P.set(it.x, it.y, it.z), Q, S);
    bm.setMatrixAt(k, Mx);
    col.setHex(it.paint != null ? it.paint : 0xffffff);
    bm.setColorAt(k, col);
    px[i] = it.x; pz[i] = it.z;
  }
  bm.name = "props:cars"; bm.userData.lcCars = true;
  bm.perObjectFrustumCulled = true; bm.sortObjects = false; bm.frustumCulled = false;
  bm.castShadow = tier !== "low"; bm.receiveShadow = true;
  group.add(bm);
  const levelIds = lv;
  let li = 0;
  const lvOf = new Array(items.length);
  for (let i = 0; i < items.length; i++) if (inst[i] >= 0) lvOf[i] = levelIds[li++];
  const stats = { cars: items.length, drawn: 0, near: 0, far: 0, lod2: 0, R0: R[0], R1: R[1], tier, verts: nv, indices: ni };
  function cull(cx, cy, cz, D) {
    const D2 = D * D, A2 = R[0] * R[0], B2 = R[1] * R[1];
    let n = 0, a = 0, b = 0, c = 0;
    for (let i = 0; i < items.length; i++) {
      const k = inst[i];
      if (k < 0) continue;
      const dx = px[i] - cx, dz = pz[i] - cz, d2 = dx * dx + dz * dz;
      const vis = d2 <= D2;
      bm.setVisibleAt(k, vis);
      if (!vis) continue;
      n++;
      const want = d2 < A2 ? 0 : d2 < B2 ? 1 : 2;
      if (want === 0) a++; else if (want === 1) b++; else c++;
      if (want !== cur[i]) { bm.setGeometryIdAt(k, lvOf[i][want]); cur[i] = want; }
    }
    stats.drawn = n; stats.near = a; stats.far = b; stats.lod2 = c;
  }
  return { mesh: bm, models, cull, stats };
}
