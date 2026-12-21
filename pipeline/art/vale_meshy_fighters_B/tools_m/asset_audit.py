"""Formal asset audit numbers for a pilot fighter GLB (uncompressed *_raw.glb + final optimised GLB).
Geometry, skinning and texture checks; prints JSON. Usage: python -I tools/asset_audit.py build/ardit/ardit_raw.glb build/ardit/ardit.glb
"""
import io, json, struct, sys
import numpy as np
from PIL import Image

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def load(path):
    b = open(path, "rb").read()
    jl = struct.unpack("<I", b[12:16])[0]
    js = json.loads(b[20:20 + jl])
    bo = 20 + jl + 8
    return js, b, bo


def acc(js, b, bo, i):
    a = js["accessors"][i]
    bv = js["bufferViews"][a["bufferView"]]
    dt = np.dtype(CT[a["componentType"]])
    n = NC[a["type"]]
    off = bo + bv.get("byteOffset", 0) + a.get("byteOffset", 0)
    stride = bv.get("byteStride", dt.itemsize * n)
    raw = np.frombuffer(b, dtype=np.uint8, count=stride * (a["count"] - 1) + dt.itemsize * n, offset=off)
    out = np.lib.stride_tricks.as_strided(raw, shape=(a["count"], dt.itemsize * n), strides=(stride, 1)).copy()
    arr = out.view(dt).reshape(a["count"], n)
    if a.get("normalized"):
        arr = arr.astype(np.float32) / np.iinfo(dt).max
    return arr


def audit(path):
    js, b, bo = load(path)
    r = {"file": path, "bytes": len(b)}
    prims = [p for m in js["meshes"] for p in m["primitives"]]
    tris = 0; deg = 0; dup = 0; nonman = 0; inf4 = 0; wsum_bad = 0; verts = 0; maxinf = 0
    allpos = []; uvoob = 0; uvcount = 0; zero_n = 0
    for p in prims:
        P = acc(js, b, bo, p["attributes"]["POSITION"]).astype(np.float64)
        I = acc(js, b, bo, p["indices"]).reshape(-1, 3).astype(np.int64)
        verts += len(P); tris += len(I); allpos.append(P)
        a = P[I[:, 1]] - P[I[:, 0]]; c = P[I[:, 2]] - P[I[:, 0]]
        area = 0.5 * np.linalg.norm(np.cross(a, c), axis=1)
        deg += int((area < 1e-10).sum())
        key = np.sort(I, axis=1)
        dup += len(key) - len(np.unique(key, axis=0))
        # non-manifold edges on welded positions (edge shared by >2 faces)
        q = np.round(P / 1e-5).astype(np.int64)
        _, wid = np.unique(q, axis=0, return_inverse=True)
        wid = wid.reshape(-1)
        W = wid[I]
        E = np.concatenate([W[:, [0, 1]], W[:, [1, 2]], W[:, [2, 0]]])
        E = np.sort(E, axis=1)
        E = E[E[:, 0] != E[:, 1]]
        _, cnt = np.unique(E, axis=0, return_counts=True)
        nonman += int((cnt > 2).sum())
        if "NORMAL" in p["attributes"]:
            N = acc(js, b, bo, p["attributes"]["NORMAL"]).astype(np.float64)
            zero_n += int((np.linalg.norm(N, axis=1) < 0.5).sum())
        if "TEXCOORD_0" in p["attributes"] and p.get("material") is not None and js["materials"][p["material"]].get("pbrMetallicRoughness", {}).get("baseColorTexture"):
            T = acc(js, b, bo, p["attributes"]["TEXCOORD_0"])
            uvcount += len(T); uvoob += int(((T < -1e-4) | (T > 1 + 1e-4)).any(axis=1).sum())
        if "WEIGHTS_0" in p["attributes"]:
            Wt = acc(js, b, bo, p["attributes"]["WEIGHTS_0"]).astype(np.float64)
            nz = (Wt > 1e-4).sum(axis=1)
            maxinf = max(maxinf, int(nz.max()))
            inf4 += int((nz > 4).sum())
            wsum_bad += int((np.abs(Wt.sum(axis=1) - 1) > 0.01).sum())
            if "WEIGHTS_1" in p["attributes"]:
                r["weights_1_present"] = True
    P = np.concatenate(allpos)
    r.update(tris=tris, verts=verts, degenerate_tris=deg, duplicate_tris=dup, nonmanifold_edges=nonman,
             zero_normals=zero_n, uv_out_of_0_1=uvoob, uv_count=uvcount, max_influences=maxinf,
             verts_over_4_influences=inf4, weight_sum_off=wsum_bad,
             mesh_bbox_min=P.min(0).round(3).tolist(), mesh_bbox_max=P.max(0).round(3).tolist())
    # symmetry about x (mirror distance, rest pose)
    from scipy.spatial import cKDTree
    kd = cKDTree(P); Pm = P * np.array([-1, 1, 1])
    d, _ = kd.query(Pm)
    r["symmetry_mirror_dist_cm_p50_p95"] = [round(float(np.percentile(d, 50)) * 100, 2), round(float(np.percentile(d, 95)) * 100, 2)]
    skins = js.get("skins", [])
    r["skins"] = len(skins); r["bones"] = len(skins[0]["joints"]) if skins else 0
    r["materials"] = [{"name": m.get("name"), "alphaMode": m.get("alphaMode", "OPAQUE"), "doubleSided": m.get("doubleSided", False),
                       "metallic": m.get("pbrMetallicRoughness", {}).get("metallicFactor", 1.0),
                       "roughness": m.get("pbrMetallicRoughness", {}).get("roughnessFactor", 1.0),
                       "emissive": m.get("emissiveFactor"), "textures": [k for k in ("baseColorTexture", "metallicRoughnessTexture") if k in m.get("pbrMetallicRoughness", {})] + [k for k in ("normalTexture", "emissiveTexture", "occlusionTexture") if k in m]} for m in js["materials"]]
    r["samplers"] = js.get("samplers", [])
    ims = []
    for im in js.get("images", []):
        bv = js["bufferViews"][im["bufferView"]]
        data = b[bo + bv.get("byteOffset", 0): bo + bv.get("byteOffset", 0) + bv["byteLength"]]
        try:
            I = Image.open(io.BytesIO(data)); w, h = I.size
            rgb = np.asarray(I.convert("RGB")).astype(np.float64) / 255
            lum = rgb @ np.array([0.2126, 0.7152, 0.0722])
            ims.append({"mime": im.get("mimeType"), "size": [w, h], "pot": (w & (w - 1) == 0) and (h & (h - 1) == 0),
                        "kb": round(len(data) / 1024, 1), "lum_mean": round(float(lum.mean()), 3), "lum_p5_p95": [round(float(np.percentile(lum, 5)), 3), round(float(np.percentile(lum, 95)), 3)]})
        except Exception as e:  # webp needs pillow webp support
            ims.append({"mime": im.get("mimeType"), "err": str(e)})
    r["images"] = ims
    r["animations"] = len(js.get("animations", []))
    interp = {}
    for a in js.get("animations", []):
        for s in a["samplers"]:
            interp[s.get("interpolation", "LINEAR")] = interp.get(s.get("interpolation", "LINEAR"), 0) + 1
    r["anim_interpolation"] = interp
    r["extensionsUsed"] = js.get("extensionsUsed", [])
    return r


if __name__ == "__main__":
    print(json.dumps([audit(f) for f in sys.argv[1:]], indent=1))
