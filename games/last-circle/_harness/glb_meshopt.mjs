// glb_meshopt.mjs - read a GLB whose buffer views may be EXT_meshopt_compression-compressed (r5/cars: assets/props/cars_cc/*.glb).
//
//   const { json, view } = await readGLBViews(bytes)   // view(i) -> Uint8Array of buffer view i, DECODED when it is meshopt-compressed
//   readAccessorF32(json, view, ai)                      // -> Float32Array (normalized integer accessors de-normalized, KHR_mesh_quantization)
//
// The decoder is the game's own vendored copy (three r172 examples/jsm/libs/meshopt_decoder.module.js, the one ffg_kernel_3d.js loads in the
// browser), so a harness reads exactly the vertices a player's client decodes. Node only; no file is written.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DECODER = path.resolve(HERE, "..", "assets", "vendor", "three", "examples", "jsm", "libs", "meshopt_decoder.module.js");
let _dec = null;
async function decoder() {
  if (!_dec) { const m = await import(pathToFileURL(DECODER).href); _dec = m.MeshoptDecoder; await _dec.ready; }
  return _dec;
}

export async function readGLBViews(b) {
  if (typeof b === "string") b = fs.readFileSync(b);
  if (b.readUInt32LE(0) !== 0x46546c67) throw new Error("not a GLB");
  const jl = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jl).toString("utf8"));
  const bin = b.subarray(20 + jl + 8);
  const req = (json.extensionsRequired || []).filter((e) => e !== "EXT_meshopt_compression" && e !== "KHR_mesh_quantization");
  if (req.length) throw new Error("GLB needs extensions this reader does not handle: " + req.join(","));
  // a GLB carries ONE binary chunk: buffer 0. A meshopt file's fallback buffer has no bytes (its views are filled by the decoder).
  const cache = new Map();
  const views = json.bufferViews || [];
  const D = views.some((v) => v.extensions && v.extensions.EXT_meshopt_compression) ? await decoder() : null;
  const view = (i) => {
    if (cache.has(i)) return cache.get(i);
    const v = views[i], mx = v.extensions && v.extensions.EXT_meshopt_compression;
    let out;
    if (mx) {
      const src = bin.subarray(mx.byteOffset || 0, (mx.byteOffset || 0) + mx.byteLength);
      out = new Uint8Array(mx.count * mx.byteStride);
      D.decodeGltfBuffer(out, mx.count, mx.byteStride, new Uint8Array(src), mx.mode, mx.filter || "NONE");
    } else {
      if (v.buffer !== 0) throw new Error("buffer view " + i + " is not in the GLB binary chunk");
      out = new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset || 0), v.byteLength);
    }
    cache.set(i, out);
    return out;
  };
  return { json, view };
}

const NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const CSIZE = { 5126: 4, 5125: 4, 5123: 2, 5121: 1, 5122: 2, 5120: 1 };
export function readAccessorF32(json, view, ai) {
  const a = json.accessors[ai], bvi = a.bufferView, ncomp = NCOMP[a.type], csize = CSIZE[a.componentType];
  const out = new Float32Array(a.count * ncomp);
  if (bvi === undefined) return out;
  const bv = json.bufferViews[bvi], mx = bv.extensions && bv.extensions.EXT_meshopt_compression;
  const stride = (mx ? mx.byteStride : bv.byteStride) || ncomp * csize;
  const data = view(bvi), dv = new DataView(data.buffer, data.byteOffset, data.byteLength), off = a.byteOffset || 0;
  for (let i = 0; i < a.count; i++) for (let c = 0; c < ncomp; c++) {
    const p = off + i * stride + c * csize;
    let x;
    switch (a.componentType) {
      case 5126: x = dv.getFloat32(p, true); break;
      case 5125: x = dv.getUint32(p, true); break;
      case 5123: x = dv.getUint16(p, true); break;
      case 5121: x = dv.getUint8(p); break;
      case 5122: x = dv.getInt16(p, true); break;
      default: x = dv.getInt8(p);
    }
    if (a.normalized && a.componentType !== 5126) x = a.componentType === 5123 ? x / 65535 : a.componentType === 5121 ? x / 255 : a.componentType === 5122 ? Math.max(x / 32767, -1) : Math.max(x / 127, -1);
    out[i * ncomp + c] = x;
  }
  return out;
}

/** A THREE scene graph of a (meshopt / quantized) GLB for the Node harnesses (world_env.mjs, placement_census.mjs): every node with its TRS, every primitive a
 *  Mesh of a float BufferGeometry (POSITION, NORMAL, TEXCOORD_0 when present, the index) and a MeshBasicMaterial, each geometry tagged userData.kind. */
export async function glbToThree(THREE, bytes, kind) {
  const { json, view } = await readGLBViews(bytes);
  const meshGeos = (json.meshes || []).map((m) => m.primitives.map((p) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(readAccessorF32(json, view, p.attributes.POSITION), 3));
    if (p.attributes.NORMAL != null) g.setAttribute("normal", new THREE.BufferAttribute(readAccessorF32(json, view, p.attributes.NORMAL), 3));
    if (p.attributes.TEXCOORD_0 != null) g.setAttribute("uv", new THREE.BufferAttribute(readAccessorF32(json, view, p.attributes.TEXCOORD_0), 2));
    if (p.indices != null) g.setIndex(Array.from(readAccessorF32(json, view, p.indices)));
    g.userData.kind = kind;
    return g;
  }));
  const mkNode = (ni) => {
    const n = json.nodes[ni];
    const o = new THREE.Group(); o.name = n.name || "";
    if (n.matrix) new THREE.Matrix4().fromArray(n.matrix).decompose(o.position, o.quaternion, o.scale);
    else { if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); }
    if (n.mesh != null) {
      const gs = meshGeos[n.mesh];
      // (a single-primitive mesh node IS the mesh, as GLTFLoader builds it: the node's name is the mesh's name - cars.js reads near_<id> / far_<id> / lod2_<id> off it)
      if (gs.length === 1 && !(n.children || []).length) { const me = new THREE.Mesh(gs[0], new THREE.MeshBasicMaterial()); me.name = o.name; me.position.copy(o.position); me.quaternion.copy(o.quaternion); me.scale.copy(o.scale); return me; }
      for (const g of gs) o.add(new THREE.Mesh(g, new THREE.MeshBasicMaterial()));
    }
    for (const c of n.children || []) o.add(mkNode(c));
    return o;
  };
  const root = new THREE.Group();
  for (const ni of json.scenes[json.scene || 0].nodes) root.add(mkNode(ni));
  root.updateMatrixWorld(true);
  return root;
}
