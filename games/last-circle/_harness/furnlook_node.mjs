// furnlook_node.mjs (r5/furniture, gate 'furnlook' - Node half; read-only). Builds a map with the game code (or a planted / base copy via --root) through
// the harness's world_env and reads the BAKED house batches ("houses:pieces@all": every authored piece + every baked Kenney kit GLB; "houses:inside@all"):
//  - colours: per-triangle-area histogram of the albedo the shader starts from (the first vertex's colour, linear 8-bit) and the surface code (tki), keyed
//    "r,g,b|code" (the format of r5/furniture/tools/furnbatch.mjs, which the audit used)
//  - fp: a sha256 over each batch's FULL used buffers (position, normal, uv, color, tki, index, per-geometry ranges) - the LOW / phone byte-identity row
//  - meshes: how many objects / BatchedMeshes the map added (draw-call proxy), and the house batches' triangle counts
//   node _harness/furnlook_node.mjs --root <game> --maps isla_viva,ashgrid,deepwood --seed 7 --tier medium|high|low [--touch] --out out.json
import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto"; import { pathToFileURL, fileURLToPath } from "node:url";
const argv = process.argv.slice(2), arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; }, flag = (k) => argv.includes("--" + k);
const ROOT = path.resolve(arg("root", path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")));
const MAPS = arg("maps", "isla_viva,ashgrid,deepwood").split(","), SEED = +arg("seed", "7"), TIER = arg("tier", "medium"), TOUCH = flag("touch");
const { makeEnv } = await import("./world_env.mjs");                  // (this harness's env: --root may be a base / scratch copy without a _harness)
const E = await makeEnv({ root: ROOT, vendor: arg("vendor", null) });
const { buildMap } = await E.importMaps();
const JSM = path.join(E.ROOT, "assets", "vendor", "three", "examples", "jsm");
const { GLTFLoader } = await import(pathToFileURL(path.join(JSM, "loaders", "GLTFLoader.js")).href);
const { MeshoptDecoder } = await import(pathToFileURL(path.join(JSM, "libs", "meshopt_decoder.module.js")).href);
await MeshoptDecoder.ready;
const GL = new GLTFLoader(); GL.setMeshoptDecoder(MeshoptDecoder);
const cache = {};
async function loadGLTF(url) {
  const rel = String(url).replace(/^.*?assets\//, "assets/").split("?")[0];
  if (!/^assets\/props\/city\/furniture\//.test(rel)) return E.loadGLTF(url);
  if (!cache[rel]) { const b = fs.readFileSync(path.join(E.ROOT, rel)); cache[rel] = await GL.parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), ""); }
  return cache[rel].scene.clone(true);
}
const out = { root: ROOT, seed: SEED, tier: TIER, touch: TOUCH, maps: {} };
for (const MAP of MAPS) {
  const t0 = Date.now();
  const W = E.makeW(SEED); W.kernel.loadGLTF = loadGLTF; W.settings = Object.assign({}, W.settings, { graphics: TIER });
  if (TOUCH) W._gfx = Object.assign({}, W._gfx || {}, { touch: true });
  const added = []; const sc = W.scene; const add0 = sc.add; sc.add = function (...o) { added.push(...o); return add0 ? add0.apply(this, o) : undefined; };
  const M = await buildMap(W, MAP);
  const all = [], seen = new Set();
  const walk = (o) => { if (!o || seen.has(o)) return; seen.add(o); all.push(o); for (const c of o.children || []) walk(c); };
  for (const o of added) walk(o);
  for (const g of Object.values(W._groups || {})) walk(g);
  const found = {};
  for (const o of all) if (o.name && /^houses:(pieces|inside)@/.test(o.name)) found[o.name] = o;
  const res = { batches: {}, meshes: 0, batched: 0, programs: [], cars: { meshes: 0, programs: [] } };
  const progs = new Set();
  for (const o of all) {
    // (r5/cars, owner 2026-12-07 "bring the cars back") the car set's ONE BatchedMesh is not furniture: it is counted apart (res.cars) and judged by
    // carscheck (budget) and perf_district (calls / triangles); every other object still counts here exactly as before
    if (o.name === "props:cars") {
      res.cars.meshes++;
      for (const m of (o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [])) if (m && typeof m.customProgramCacheKey === "function") res.cars.programs.push(m.type + ":" + m.customProgramCacheKey());
      continue;
    }
    if (o.isMesh || o.isBatchedMesh || o.isInstancedMesh) { res.meshes++; if (o.isBatchedMesh) res.batched++; }
    const ms = o.material ? (Array.isArray(o.material) ? o.material : [o.material]) : [];
    for (const m of ms) if (m && typeof m.customProgramCacheKey === "function") { try { const k = m.customProgramCacheKey(); if (k && k !== m.onBeforeCompile?.toString()) progs.add(m.type + ":" + k); } catch (e) { /* */ } }
  }
  res.programs = [...progs].sort();
  for (const [name, bm] of Object.entries(found)) {
    const g = bm.geometry, P = g.attributes.position, C = g.attributes.color, T = g.attributes.tki, I = g.index;
    const idx = (k) => (I ? I.getX(k) : k);
    const infos = bm._geometryInfo || [];
    const agg = {}; let tris = 0, area = 0;
    const h = crypto.createHash("sha256");
    for (const gi of infos) {
      if (!gi || gi.active === false) continue;
      const vs = gi.vertexStart, vc = gi.vertexCount, is = gi.indexStart, ic = gi.indexCount;
      h.update(`${vs},${vc},${is},${ic};`);
      for (const at of ["position", "normal", "uv", "color", "tki"]) {
        const A = g.attributes[at]; if (!A) continue;
        const arr = A.array, s = A.itemSize;
        h.update(Buffer.from(arr.buffer, arr.byteOffset + vs * s * arr.BYTES_PER_ELEMENT, vc * s * arr.BYTES_PER_ELEMENT));
      }
      if (I) { const arr = I.array; h.update(Buffer.from(arr.buffer, arr.byteOffset + is * arr.BYTES_PER_ELEMENT, ic * arr.BYTES_PER_ELEMENT)); }
      for (let k = is; k < is + ic; k += 3) {
        const a = idx(k) + vs, b = idx(k + 1) + vs, c = idx(k + 2) + vs;
        const ux = P.getX(b) - P.getX(a), uy = P.getY(b) - P.getY(a), uz = P.getZ(b) - P.getZ(a), wx = P.getX(c) - P.getX(a), wy = P.getY(c) - P.getY(a), wz = P.getZ(c) - P.getZ(a);
        const ar = 0.5 * Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx);
        tris++;
        if (!(ar > 0)) continue;
        area += ar;
        const key = [C.getX(a), C.getY(a), C.getZ(a)].map((x) => Math.round(x * 255)).join(",") + "|" + (T ? T.getX(a) : -1);
        agg[key] = (agg[key] || 0) + ar;
      }
    }
    // the material's state that decides the look (program key, metalness, roughness, colour)
    const mt = Array.isArray(bm.material) ? bm.material[0] : bm.material;
    h.update(JSON.stringify([mt.type, mt.metalness, mt.roughness, mt.color && mt.color.getHex(), mt.vertexColors, typeof mt.customProgramCacheKey === "function" ? String(mt.customProgramCacheKey()) : ""]));
    res.batches[name] = { tris, area, colours: agg, geometries: infos.length, fp: h.digest("hex").slice(0, 32), metalness: mt.metalness, programKey: typeof mt.customProgramCacheKey === "function" ? String(mt.customProgramCacheKey()) : "" };
  }
  res.kitBoxes = (W._hgKitBoxes != null) ? W._hgKitBoxes : null;
  res.ms = Date.now() - t0;
  out.maps[MAP] = res;
  console.log(`furnlook_node ${MAP} s${SEED} ${TIER}${TOUCH ? "+touch" : ""}: ` + Object.entries(res.batches).map(([n, b]) => `${n} tris ${b.tris} fp ${b.fp.slice(0, 16)}`).join("; ") + `; meshes ${res.meshes} batched ${res.batched}; ${res.ms} ms`);
  if (!Object.keys(found).length) console.log("NO house batch found");
  try { if (M && typeof M.dispose === "function") M.dispose(); } catch (e) { /* */ }
}
fs.writeFileSync(arg("out", "furnlook_node.json"), JSON.stringify(out));
