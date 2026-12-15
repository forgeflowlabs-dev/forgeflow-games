"""GLB surgery for lane "beasts" (pure Python + numpy; runs in system Python and in Blender's Python).

read_glb / write_glb      parse and re-pack a binary glTF (garbage-collects unused accessors / views)
acc_read / acc_add        accessor IO (handles byteStride, normalized integer outputs)
reduce_animations         tolerance-based keyframe reduction on LINEAR samplers (slerp for rotations)
graft_animations          copy animations from another GLB onto this one's nodes, matched by node name
pose_compare              world-space comparison of two files' animations (skin matrices relative to
                          t0 + joint world positions), sampled at N times per clip
"""
import json
import math
import struct
from pathlib import Path

import numpy as np

CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}
NORM_DIV = {5120: 127.0, 5121: 255.0, 5122: 32767.0, 5123: 65535.0}


# ------------------------------------------------------------------------------------------- io
def read_glb(path):
    b = Path(path).read_bytes()
    assert b[:4] == b"glTF", path
    L = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + L])
    o = 20 + L
    binb = b""
    if o < len(b):
        bl = struct.unpack("<I", b[o:o + 4])[0]
        binb = b[o + 8:o + 8 + bl]
    return j, binb


def view_bytes(j, binb, vi):
    bv = j["bufferViews"][vi]
    o = bv.get("byteOffset", 0)
    return binb[o:o + bv["byteLength"]]


def acc_read(j, binb, ai):
    a = j["accessors"][ai]
    n, k, dt = a["count"], NC[a["type"]], CT[a["componentType"]]
    if "bufferView" not in a:
        out = np.zeros((n, k), np.float32)
    else:
        bv = j["bufferViews"][a["bufferView"]]
        base = bv.get("byteOffset", 0) + a.get("byteOffset", 0)
        es = np.dtype(dt).itemsize
        stride = bv.get("byteStride", es * k)
        raw = np.frombuffer(binb, np.uint8, count=stride * (n - 1) + es * k, offset=base) if n else np.zeros(0, np.uint8)
        if stride == es * k:
            out = np.frombuffer(raw.tobytes(), dt).reshape(n, k)
        else:
            out = np.stack([np.frombuffer(raw[i * stride:i * stride + es * k].tobytes(), dt) for i in range(n)])
    if a.get("normalized") and a["componentType"] in NORM_DIV:
        out = np.maximum(out.astype(np.float32) / NORM_DIV[a["componentType"]], -1.0)
    return out.astype(np.float32) if dt == np.float32 or a.get("normalized") else out


class Packer:
    """Collect new bufferView payloads while editing a parsed GLB."""

    def __init__(self, j, binb):
        self.j, self.binb = j, binb
        self.new = {}                               # bufferView index -> bytes (replacement or new)

    def add_view(self, data, target=None):
        bv = {"buffer": 0, "byteLength": len(data)}
        if target:
            bv["target"] = target
        self.j["bufferViews"].append(bv)
        i = len(self.j["bufferViews"]) - 1
        self.new[i] = bytes(data)
        return i

    def add_accessor(self, arr, typ, ctype=5126, normalized=False, minmax=False, target=None):
        arr = np.ascontiguousarray(arr)
        if ctype == 5126:
            data = arr.astype(np.float32)
        elif normalized:
            div = NORM_DIV[ctype]
            data = np.round(np.clip(arr, -1, 1) * div).astype(CT[ctype])
        else:
            data = arr.astype(CT[ctype])
        raw = data.tobytes()
        raw += b"\0" * ((-len(raw)) % 4)
        vi = self.add_view(raw, target)
        a = {"bufferView": vi, "componentType": ctype, "count": int(len(arr)), "type": typ}
        if normalized:
            a["normalized"] = True
        if minmax:
            flat = np.asarray(arr, np.float64).reshape(len(arr), -1)
            a["min"] = [float(x) for x in flat.min(0)]
            a["max"] = [float(x) for x in flat.max(0)]
        self.j["accessors"].append(a)
        return len(self.j["accessors"]) - 1

    def payload(self, vi):
        return self.new[vi] if vi in self.new else view_bytes(self.j, self.binb, vi)


def _refs_accessors(j):
    used = set()
    for m in j.get("meshes", []):
        for p in m["primitives"]:
            used.update(p["attributes"].values())
            if "indices" in p:
                used.add(p["indices"])
            for t in p.get("targets", []):
                used.update(t.values())
    for s in j.get("skins", []):
        if "inverseBindMatrices" in s:
            used.add(s["inverseBindMatrices"])
    for a in j.get("animations", []):
        for s in a["samplers"]:
            used.add(s["input"])
            used.add(s["output"])
    return used


def write_glb(path, pk):
    """Garbage-collect accessors / bufferViews / images nothing references, re-pack, write."""
    j = pk.j
    # images / textures still referenced by materials
    used_acc = sorted(_refs_accessors(j))
    amap = {o: n for n, o in enumerate(used_acc)}
    accs = [j["accessors"][o] for o in used_acc]

    def remap_acc(x):
        return amap[x]
    for m in j.get("meshes", []):
        for p in m["primitives"]:
            p["attributes"] = {k: remap_acc(v) for k, v in p["attributes"].items()}
            if "indices" in p:
                p["indices"] = remap_acc(p["indices"])
            if "targets" in p:
                p["targets"] = [{k: remap_acc(v) for k, v in t.items()} for t in p["targets"]]
    for s in j.get("skins", []):
        if "inverseBindMatrices" in s:
            s["inverseBindMatrices"] = remap_acc(s["inverseBindMatrices"])
    for a in j.get("animations", []):
        for s in a["samplers"]:
            s["input"], s["output"] = remap_acc(s["input"]), remap_acc(s["output"])
    j["accessors"] = accs
    # textures/images
    tex_used = set()

    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k.endswith("Texture") and isinstance(v, dict) and "index" in v:
                    tex_used.add(v["index"])
                walk(v)
        elif isinstance(o, list):
            for v in o:
                walk(v)
    walk(j.get("materials", []))
    if "textures" in j:
        tl = sorted(tex_used)
        tmap = {o: n for n, o in enumerate(tl)}

        def walk2(o):
            if isinstance(o, dict):
                for k, v in o.items():
                    if k.endswith("Texture") and isinstance(v, dict) and "index" in v:
                        v["index"] = tmap[v["index"]]
                    walk2(v)
            elif isinstance(o, list):
                for v in o:
                    walk2(v)
        walk2(j["materials"])
        j["textures"] = [j["textures"][o] for o in tl]
        img_used = sorted({t.get("source", (t.get("extensions", {}).get("EXT_texture_webp") or {}).get("source")) for t in j["textures"]} - {None})
        for t in j["textures"]:
            for ext in t.get("extensions", {}).values():
                if "source" in ext:
                    img_used = sorted(set(img_used) | {ext["source"]})
        imap = {o: n for n, o in enumerate(img_used)}
        for t in j["textures"]:
            if "source" in t:
                t["source"] = imap[t["source"]]
            for ext in t.get("extensions", {}).values():
                if "source" in ext:
                    ext["source"] = imap[ext["source"]]
        j["images"] = [j["images"][o] for o in img_used]
        if not j["textures"]:
            for k in ("textures", "images", "samplers"):
                j.pop(k, None)
    # bufferViews referenced
    vu = set()
    for a in j["accessors"]:
        if "bufferView" in a:
            vu.add(a["bufferView"])
    for im in j.get("images", []):
        if "bufferView" in im:
            vu.add(im["bufferView"])
    for m in j.get("meshes", []):
        for p in m["primitives"]:
            d = p.get("extensions", {}).get("KHR_draco_mesh_compression")
            if d:
                vu.add(d["bufferView"])
    vl = sorted(vu)
    out = bytearray()
    newviews = []
    for o in vl:
        data = pk.payload(o)
        while len(out) % 8:
            out += b"\0"
        bv = dict(j["bufferViews"][o])
        bv["byteOffset"] = len(out)
        bv["byteLength"] = len(data)
        out += data
        newviews.append(bv)
    vmap = {o: n for n, o in enumerate(vl)}
    for a in j["accessors"]:
        if "bufferView" in a:
            a["bufferView"] = vmap[a["bufferView"]]
    for im in j.get("images", []):
        if "bufferView" in im:
            im["bufferView"] = vmap[im["bufferView"]]
    for m in j.get("meshes", []):
        for p in m["primitives"]:
            d = p.get("extensions", {}).get("KHR_draco_mesh_compression")
            if d:
                d["bufferView"] = vmap[d["bufferView"]]
    j["bufferViews"] = newviews
    while len(out) % 4:
        out += b"\0"
    j["buffers"] = [{"byteLength": len(out)}]
    # extensions actually used
    used_ext = set()

    def walk3(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k == "extensions" and isinstance(v, dict):
                    used_ext.update(v.keys())
                walk3(v)
        elif isinstance(o, list):
            for v in o:
                walk3(v)
    walk3({k: v for k, v in j.items() if k not in ("extensionsUsed", "extensionsRequired")})
    if used_ext:
        j["extensionsUsed"] = sorted(used_ext)
        req = [e for e in j.get("extensionsRequired", []) if e in used_ext]
        if req:
            j["extensionsRequired"] = req
        else:
            j.pop("extensionsRequired", None)
    else:
        j.pop("extensionsUsed", None)
        j.pop("extensionsRequired", None)
    js = json.dumps(j, separators=(",", ":")).encode()
    js += b" " * ((-len(js)) % 4)
    total = 12 + 8 + len(js) + 8 + len(out)
    blob = struct.pack("<III", 0x46546C67, 2, total) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(out), 0x004E4942) + bytes(out)
    Path(path).write_bytes(blob)
    return len(blob)


# ---------------------------------------------------------------------------------- Draco (Blender's DLL)
DRACO_DLL = r"C:\Program Files\Blender Foundation\Blender 5.1\5.1\scripts\addons_core\io_scene_gltf2\extern_draco.dll"
_dll = None


def _draco():
    global _dll
    if _dll is None:
        from ctypes import cdll, c_void_p, c_uint32, c_size_t, c_char_p, c_bool, c_uint8, c_uint64
        d = cdll.LoadLibrary(DRACO_DLL)
        sig = {
            "encoderCreate": (c_void_p, [c_uint32]), "encoderRelease": (None, [c_void_p]),
            "encoderSetCompressionLevel": (None, [c_void_p, c_uint32]),
            "encoderSetQuantizationBits": (None, [c_void_p, c_uint32, c_uint32, c_uint32, c_uint32, c_uint32]),
            "encoderSetIndices": (None, [c_void_p, c_size_t, c_uint32, c_void_p]),
            "encoderSetAttribute": (c_uint32, [c_void_p, c_char_p, c_size_t, c_char_p, c_void_p, c_bool]),
            "encoderEncode": (c_bool, [c_void_p, c_uint8]),
            "encoderGetEncodedVertexCount": (c_uint32, [c_void_p]), "encoderGetEncodedIndexCount": (c_uint32, [c_void_p]),
            "encoderGetByteLength": (c_uint64, [c_void_p]), "encoderCopy": (None, [c_void_p, c_void_p]),
            "decoderCreate": (c_void_p, []), "decoderRelease": (None, [c_void_p]),
            "decoderDecode": (c_bool, [c_void_p, c_void_p, c_size_t]),
            "decoderReadAttribute": (c_bool, [c_void_p, c_uint32, c_size_t, c_char_p]),
            "decoderGetVertexCount": (c_uint32, [c_void_p]), "decoderGetIndexCount": (c_uint32, [c_void_p]),
            "decoderAttributeIsNormalized": (c_bool, [c_void_p, c_uint32]),
            "decoderGetAttributeByteLength": (c_size_t, [c_void_p, c_uint32]),
            "decoderCopyAttribute": (None, [c_void_p, c_uint32, c_void_p]),
            "decoderReadIndices": (c_bool, [c_void_p, c_size_t]),
            "decoderGetIndicesByteLength": (c_size_t, [c_void_p]), "decoderCopyIndices": (None, [c_void_p, c_void_p]),
        }
        for k, (r, a) in sig.items():
            f = getattr(d, k)
            f.restype, f.argtypes = r, a
        _dll = d
    return _dll


def draco_encode(attrs, indices, level=7, qbits=(14, 10, 12, 8, 12)):
    """attrs: {name: (np array (n,k), componentType, glTF type, normalized)} -> (bytes, ids, vcount, icount)."""
    d = _draco()
    n = len(next(iter(attrs.values()))[0])
    enc = d.encoderCreate(n)
    keep = []
    ids = {}
    for name, (arr, ct, typ, normd) in attrs.items():
        buf = np.ascontiguousarray(arr, dtype=CT[ct]).tobytes()
        keep.append(buf)
        ids[name] = int(d.encoderSetAttribute(enc, name.encode(), ct, typ.encode(), buf, bool(normd)))
    ib = np.ascontiguousarray(indices, np.uint32).tobytes()
    keep.append(ib)
    d.encoderSetIndices(enc, 5125, len(indices), ib)
    d.encoderSetCompressionLevel(enc, level)
    d.encoderSetQuantizationBits(enc, *qbits)
    if not d.encoderEncode(enc, 0):
        raise RuntimeError("draco encode failed")
    L = d.encoderGetByteLength(enc)
    out = bytes(L)
    d.encoderCopy(enc, out)
    vc, ic = d.encoderGetEncodedVertexCount(enc), d.encoderGetEncodedIndexCount(enc)
    d.encoderRelease(enc)
    return out, ids, vc, ic


def draco_decode(j, binb, prim):
    """Decode a KHR_draco_mesh_compression primitive -> ({attr: array}, indices)."""
    d = _draco()
    ext = prim["extensions"]["KHR_draco_mesh_compression"]
    data = view_bytes(j, binb, ext["bufferView"])
    dec = d.decoderCreate()
    if not d.decoderDecode(dec, data, len(data)):
        raise RuntimeError("draco decode failed")
    out = {}
    for name, did in ext["attributes"].items():
        acc = j["accessors"][prim["attributes"][name]]
        ct, typ = acc["componentType"], acc["type"]
        if not d.decoderReadAttribute(dec, did, ct, typ.encode()):
            raise RuntimeError("draco attribute " + name)
        L = d.decoderGetAttributeByteLength(dec, did)
        buf = bytes(L)
        d.decoderCopyAttribute(dec, did, buf)
        arr = np.frombuffer(buf, CT[ct]).reshape(-1, NC[typ])
        if acc.get("normalized") and ct in NORM_DIV:
            arr = arr.astype(np.float32) / NORM_DIV[ct]
        out[name] = arr
    ict = j["accessors"][prim["indices"]]["componentType"]
    d.decoderReadIndices(dec, ict)
    L = d.decoderGetIndicesByteLength(dec)
    buf = bytes(L)
    d.decoderCopyIndices(dec, buf)
    idx = np.frombuffer(buf, CT[ict]).astype(np.uint32)
    d.decoderRelease(dec)
    return out, idx


def prim_arrays(j, binb, prim):
    """All vertex attributes + indices of a primitive (Draco or plain)."""
    if "KHR_draco_mesh_compression" in prim.get("extensions", {}):
        return draco_decode(j, binb, prim)
    out = {k: acc_read(j, binb, a) for k, a in prim["attributes"].items()}
    idx = acc_read(j, binb, prim["indices"]).ravel().astype(np.uint32)
    return out, idx


def set_draco_primitive(pk, prim, attrs, indices, level=7, qbits=(14, 10, 12, 8, 12)):
    """Replace prim's data with a Draco-compressed copy of attrs/indices (accessors carry counts + POSITION bounds)."""
    data, ids, vc, ic = draco_encode(attrs, indices, level, qbits)
    vi = pk.add_view(data)
    j = pk.j
    newattr = {}
    for name, (arr, ct, typ, normd) in attrs.items():
        a = {"componentType": ct, "count": int(vc), "type": typ}
        if normd:
            a["normalized"] = True
        if name == "POSITION":
            a["min"] = [float(x) for x in np.asarray(arr, np.float64).min(0)]
            a["max"] = [float(x) for x in np.asarray(arr, np.float64).max(0)]
        j["accessors"].append(a)
        newattr[name] = len(j["accessors"]) - 1
    j["accessors"].append({"componentType": 5125 if vc > 65535 else 5123, "count": int(ic), "type": "SCALAR"})
    prim["attributes"] = newattr
    prim["indices"] = len(j["accessors"]) - 1
    prim["mode"] = 4
    prim.setdefault("extensions", {})["KHR_draco_mesh_compression"] = {"bufferView": vi, "attributes": ids}
    prim.pop("targets", None)
    j.setdefault("extensionsRequired", [])
    if "KHR_draco_mesh_compression" not in j["extensionsRequired"]:
        j["extensionsRequired"].append("KHR_draco_mesh_compression")
    return len(data)


def set_webp_material(pk, prim, webp_bytes, name, roughness=0.85, metallic=0.0, alpha_mode="OPAQUE",
                      alpha_cutoff=0.5, double_sided=False, mr_webp=None, color_factor=None):
    """One lit metallic-roughness material with a WebP base colour (EXT_texture_webp, required)."""
    j = pk.j
    j["images"] = j.get("images", [])
    j["textures"] = j.get("textures", [])
    j["samplers"] = j.get("samplers", [])
    j["samplers"].append({"magFilter": 9729, "minFilter": 9987, "wrapS": 33071, "wrapT": 33071})
    smp = len(j["samplers"]) - 1

    def tex(data, nm):
        vi = pk.add_view(data)
        j["images"].append({"bufferView": vi, "mimeType": "image/webp", "name": nm})
        j["textures"].append({"sampler": smp, "extensions": {"EXT_texture_webp": {"source": len(j["images"]) - 1}}})
        return len(j["textures"]) - 1
    pbr = {"baseColorTexture": {"index": tex(webp_bytes, name + "_basecolor")},
           "metallicFactor": float(metallic), "roughnessFactor": float(roughness)}
    if color_factor:
        pbr["baseColorFactor"] = list(color_factor)
    if mr_webp is not None:
        pbr["metallicRoughnessTexture"] = {"index": tex(mr_webp, name + "_mr")}
        pbr["metallicFactor"] = 1.0
        pbr["roughnessFactor"] = 1.0
    mat = {"name": name, "pbrMetallicRoughness": pbr, "doubleSided": bool(double_sided)}
    if alpha_mode != "OPAQUE":
        mat["alphaMode"] = alpha_mode
        mat["alphaCutoff"] = float(alpha_cutoff)
    j["materials"] = [mat]
    prim["material"] = 0
    j.setdefault("extensionsRequired", [])
    if "EXT_texture_webp" not in j["extensionsRequired"]:
        j["extensionsRequired"].append("EXT_texture_webp")


# ---------------------------------------------------------------------------------- quaternion math
def qnorm(q):
    return q / np.linalg.norm(q, axis=-1, keepdims=True)


def slerp(a, b, t):
    """a, b (n,4) xyzw; t (n,) -> (n,4)."""
    d = np.sum(a * b, -1)
    b = np.where(d[:, None] < 0, -b, b)
    d = np.abs(d)
    out = np.empty_like(a)
    lin = d > 0.9995
    t2 = t[:, None]
    out[lin] = (a + (b - a) * t2)[lin]
    th = np.arccos(np.clip(d, -1, 1))
    s = np.sin(th)
    with np.errstate(invalid="ignore", divide="ignore"):
        wa = np.sin((1 - t) * th) / s
        wb = np.sin(t * th) / s
    out[~lin] = (a * wa[:, None] + b * wb[:, None])[~lin]
    return qnorm(out)


def qangle(a, b):
    d = np.abs(np.sum(qnorm(a) * qnorm(b), -1))
    return 2 * np.degrees(np.arccos(np.clip(d, -1, 1)))


def q2m(q):
    x, y, z, w = q[..., 0], q[..., 1], q[..., 2], q[..., 3]
    return np.stack([
        np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], -1),
        np.stack([2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], -1),
        np.stack([2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1)], -2)


# ---------------------------------------------------------------------------------- sampling
def sample(times, vals, t, path, interp="LINEAR"):
    """Evaluate one sampler at times t (array)."""
    t = np.clip(t, times[0], times[-1])
    if interp == "CUBICSPLINE":
        vals = vals.reshape(len(times), 3, -1)[:, 1]
    i = np.clip(np.searchsorted(times, t, side="right") - 1, 0, len(times) - 1)
    j2 = np.minimum(i + 1, len(times) - 1)
    span = times[j2] - times[i]
    f = np.where(span > 0, (t - times[i]) / np.where(span > 0, span, 1), 0.0)
    if interp == "STEP":
        return vals[i]
    if path == "rotation":
        return slerp(vals[i], vals[j2], f)
    return vals[i] + (vals[j2] - vals[i]) * f[:, None]


def _err(path, a, b, scale):
    if path == "rotation":
        return qangle(a, b)                                   # degrees
    return np.linalg.norm(a - b, axis=-1) / scale              # fraction of model size


def reduce_keys(times, vals, path, tol, scale):
    """Greedy tolerance reduction; returns kept index list (first and last always kept)."""
    n = len(times)
    if n <= 2:
        return list(range(n))
    keep = [0]
    i = 0
    while i < n - 1:
        lo, hi = i + 1, n - 1
        # largest j such that every k in (i, j) is within tol of interp(i, j): exponential + binary search
        best = i + 1
        step = 1
        j = i + 1
        while True:
            j2 = min(i + step, n - 1)
            if _ok(times, vals, path, tol, scale, i, j2):
                best = j2
                if j2 == n - 1:
                    break
                step *= 2
            else:
                hi = j2 - 1
                lo = best + 1
                while lo <= hi:
                    m = (lo + hi) // 2
                    if _ok(times, vals, path, tol, scale, i, m):
                        best, lo = m, m + 1
                    else:
                        hi = m - 1
                break
        keep.append(best)
        i = best
    return keep


def _ok(times, vals, path, tol, scale, i, j):
    if j <= i + 1:
        return True
    ks = np.arange(i + 1, j)
    f = (times[ks] - times[i]) / (times[j] - times[i])
    a = np.repeat(vals[i:i + 1], len(ks), 0)
    b = np.repeat(vals[j:j + 1], len(ks), 0)
    if path == "rotation":
        r = slerp(a, b, f)
    else:
        r = a + (b - a) * f[:, None]
    return bool(np.all(_err(path, r, vals[ks], scale) <= tol))


def pk_read(pk, ai):
    """acc_read that also sees bufferViews added to the Packer (authored clips)."""
    a = pk.j["accessors"][ai]
    vi = a.get("bufferView")
    if vi is not None and vi in pk.new:
        tmp = {"accessors": [dict(a, bufferView=0)], "bufferViews": [{"byteOffset": 0, "byteLength": len(pk.new[vi])}]}
        return acc_read(tmp, pk.new[vi], 0)
    return acc_read(pk.j, pk.binb, ai)


def reduce_animations(pk, tol_deg=0.15, tol_frac=0.0004, quant_rot=True, drop_constant=True):
    """Reduce every LINEAR sampler of every animation in-place. All key times go into ONE bufferView and all
    values into another (accessors at byte offsets), so the JSON stays small. Returns stats."""
    j, binb = pk.j, pk.binb
    scale = model_scale(j, binb)
    # translations are stored in the PARENT's space: convert the world tolerance into that space
    Wr = world_mats(j, {})
    par = parents(j)
    pscale = {i: (float(np.linalg.norm(Wr[par[i]][:3, 0])) if i in par else 1.0) for i in range(len(j["nodes"]))}
    stats = {"keys_before": 0, "keys_after": 0}
    tbuf, vbuf = bytearray(), bytearray()
    pending = []                                   # (animation, sampler dict, times, values, path)
    for an in j.get("animations", []):
        new_ch, new_s = [], []
        for ch in an["channels"]:
            s = an["samplers"][ch["sampler"]]
            path = ch["target"]["path"]
            if path == "weights":
                continue
            times = pk_read(pk, s["input"]).ravel().astype(np.float64)
            vals = pk_read(pk, s["output"]).astype(np.float64)
            interp = s.get("interpolation", "LINEAR")
            if interp == "CUBICSPLINE":
                vals = vals.reshape(len(times), 3, -1)[:, 1]
                interp = "LINEAR"
            if path == "rotation":
                vals = qnorm(vals)
                for k in range(1, len(vals)):                     # hemisphere continuity
                    if np.dot(vals[k], vals[k - 1]) < 0:
                        vals[k] = -vals[k]
            stats["keys_before"] += len(times)
            if interp == "STEP":
                keep = list(range(len(times)))
            else:
                tol = tol_deg if path == "rotation" else (tol_frac if path == "translation" else 1e-4)
                keep = reduce_keys(times, vals, path, tol,
                                   scale / max(pscale.get(ch["target"]["node"], 1.0), 1e-9) if path == "translation" else 1.0)
            t2, v2 = times[keep], vals[keep]
            stats["keys_after"] += len(t2)
            smp = {"interpolation": interp}
            new_s.append(smp)
            new_ch.append({"sampler": len(new_s) - 1, "target": ch["target"]})
            pending.append((smp, t2, v2, path))
        an["channels"], an["samplers"] = new_ch, new_s
    tv = len(j["bufferViews"])
    j["bufferViews"].append({"buffer": 0, "byteLength": 0})
    vv = len(j["bufferViews"])
    j["bufferViews"].append({"buffer": 0, "byteLength": 0})
    seen_t = {}
    for smp, t2, v2, path in pending:
        tb = t2.astype(np.float32).tobytes()
        if tb not in seen_t:                       # identical key-time arrays share one accessor
            off = len(tbuf)
            tbuf += tb
            t32 = t2.astype(np.float32)
            j["accessors"].append({"bufferView": tv, "byteOffset": off, "componentType": 5126, "count": int(len(t2)),
                                   "type": "SCALAR", "min": [f32(t32.min())], "max": [f32(t32.max())]})
            seen_t[tb] = len(j["accessors"]) - 1
        smp["input"] = seen_t[tb]
        while len(vbuf) % 4:
            vbuf += b"\0"
        off = len(vbuf)
        if path == "rotation" and quant_rot:
            vbuf += np.round(np.clip(v2, -1, 1) * 32767).astype(np.int16).tobytes()
            j["accessors"].append({"bufferView": vv, "byteOffset": off, "componentType": 5122, "normalized": True,
                                   "count": int(len(v2)), "type": "VEC4"})
        else:
            vbuf += v2.astype(np.float32).tobytes()
            j["accessors"].append({"bufferView": vv, "byteOffset": off, "componentType": 5126,
                                   "count": int(len(v2)), "type": NC_TYPE[v2.shape[1]]})
        smp["output"] = len(j["accessors"]) - 1
    while len(vbuf) % 4:
        vbuf += b"\0"
    pk.new[tv] = bytes(tbuf)
    pk.new[vv] = bytes(vbuf)
    j["bufferViews"][tv]["byteLength"] = len(tbuf)
    j["bufferViews"][vv]["byteLength"] = len(vbuf)
    return stats


def f32(x):
    """Shortest decimal that reads back as the same float32 (keeps the JSON small)."""
    s = np.format_float_positional(np.float32(x), unique=True, trim='-')
    return float(s)


NC_TYPE = {1: "SCALAR", 2: "VEC2", 3: "VEC3", 4: "VEC4"}


# ---------------------------------------------------------------------------------- scene evaluation
def node_trs(n):
    if "matrix" in n:
        M = np.array(n["matrix"], np.float64).reshape(4, 4).T
        return M, None
    t = np.array(n.get("translation", [0, 0, 0]), np.float64)
    r = np.array(n.get("rotation", [0, 0, 0, 1]), np.float64)
    s = np.array(n.get("scale", [1, 1, 1]), np.float64)
    return None, (t, r, s)


def trs_mat(t, r, s):
    M = np.eye(4)
    M[:3, :3] = q2m(r) * s[None, :]
    M[:3, 3] = t
    return M


def parents(j):
    p = {}
    for i, n in enumerate(j["nodes"]):
        for c in n.get("children", []):
            p[c] = i
    return p


def world_mats(j, overrides):
    """overrides: {node: (t, r, s)}; returns list of 4x4 world matrices."""
    P = parents(j)
    N = len(j["nodes"])
    local = []
    for i, n in enumerate(j["nodes"]):
        M, trs = node_trs(n)
        if i in overrides:
            t, r, s = trs if trs else (np.zeros(3), np.array([0, 0, 0, 1.0]), np.ones(3))
            o = overrides[i]
            t = o.get("translation", t)
            r = o.get("rotation", r)
            s = o.get("scale", s)
            M = trs_mat(t, r, s)
        elif M is None:
            M = trs_mat(*trs)
        local.append(M)
    W = [None] * N

    def w(i):
        if W[i] is None:
            W[i] = local[i] if i not in P else w(P[i]) @ local[i]
        return W[i]
    for i in range(N):
        w(i)
    return W


def anim_by_name(j):
    return {a.get("name", f"anim{k}"): a for k, a in enumerate(j.get("animations", []))}


def anim_duration(j, binb, an):
    return max(float(acc_read(j, binb, s["input"]).max()) for s in an["samplers"])


def eval_anim(j, binb, an, t):
    ov = {}
    for ch in an["channels"]:
        s = an["samplers"][ch["sampler"]]
        times = acc_read(j, binb, s["input"]).ravel().astype(np.float64)
        vals = acc_read(j, binb, s["output"]).astype(np.float64)
        path = ch["target"]["path"]
        if path == "weights":
            continue
        v = sample(times, vals, np.array([t]), path, s.get("interpolation", "LINEAR"))[0]
        ov.setdefault(ch["target"]["node"], {})[path] = v
    return world_mats(j, ov)


def model_scale(j, binb):
    """Size of the skinned model in its own world units (joint spread in rest pose)."""
    W = world_mats(j, {})
    sk = j["skins"][0]
    P = np.array([W[n][:3, 3] for n in sk["joints"]])
    return float(np.linalg.norm(P.max(0) - P.min(0))) or 1.0


def skin_info(j, binb):
    sk = j["skins"][0]
    ibm = acc_read(j, binb, sk["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1).astype(np.float64)
    names = [j["nodes"][n].get("name", str(n)) for n in sk["joints"]]
    return sk["joints"], names, ibm


def pose_compare(file_a, file_b, clips=None, n=20, rename=None, yaw_a=0.0):
    """Compare clip poses of two GLBs that share joint names. Per clip: max rotation error (deg) of each
    joint's skinning motion relative to t=0 and max joint world-position error (fraction of model size).
    rename: {name_in_b: name_in_a} for clips renamed in b."""
    ja, ba = read_glb(file_a)
    jb, bb = read_glb(file_b)
    Ja, Na, IA = skin_info(ja, ba)
    Jb, Nb, IB = skin_info(jb, bb)
    common = [x for x in Na if x in Nb]
    ia = [Na.index(x) for x in common]
    ib = [Nb.index(x) for x in common]
    sa = model_scale(ja, ba)
    sb = model_scale(jb, bb)
    A, B = anim_by_name(ja), anim_by_name(jb)
    rename = rename or {}
    Ry = np.eye(4)
    Ry[:3, :3] = q2m(np.array([0.0, math.sin(yaw_a / 2), 0.0, math.cos(yaw_a / 2)]))
    _eval = eval_anim

    def eval_a(j_, b_, an_, t_):                 # file a seen through the facing yaw added to file b
        return [Ry @ W for W in _eval(j_, b_, an_, t_)]
    out = {}
    for nb_name, anb in B.items():
        na_name = rename.get(nb_name, nb_name)
        if na_name not in A or (clips and na_name not in clips):
            continue
        ana = A[na_name]
        da, db = anim_duration(ja, ba, ana), anim_duration(jb, bb, anb)
        ts = np.linspace(0, min(da, db), n)
        rot_err, pos_err = 0.0, 0.0
        worst = None
        Wa0 = eval_a(ja, ba, ana, 0.0)
        Wb0 = eval_anim(jb, bb, anb, 0.0)
        for t in ts:
            Wa = eval_a(ja, ba, ana, t)
            Wb = eval_anim(jb, bb, anb, t)
            # root-relative world positions, normalised by model size
            ra = Wa[Ja[0]][:3, 3]
            rb = Wb[Jb[0]][:3, 3]
            for k, (x, y) in enumerate(zip(ia, ib)):
                Sa = Wa[Ja[x]] @ IA[x]
                Sb = Wb[Jb[y]] @ IB[y]
                Sa0 = Wa0[Ja[x]] @ IA[x]
                Sb0 = Wb0[Jb[y]] @ IB[y]
                Ra = Sa[:3, :3] @ np.linalg.inv(Sa0[:3, :3])
                Rb = Sb[:3, :3] @ np.linalg.inv(Sb0[:3, :3])
                Ua, _, Va = np.linalg.svd(Ra)
                Ub, _, Vb = np.linalg.svd(Rb)
                Ra, Rb = Ua @ Va, Ub @ Vb
                c = (np.trace(Ra.T @ Rb) - 1) / 2
                ang = math.degrees(math.acos(max(-1.0, min(1.0, c))))
                pa = (Wa[Ja[x]][:3, 3]) / sa
                pb = (Wb[Jb[y]][:3, 3]) / sb
                pe = float(np.linalg.norm(pa - pb))
                if ang > rot_err:
                    rot_err, worst = ang, (common[k], round(float(t), 3))
                pos_err = max(pos_err, pe)
        out[nb_name] = {"max_rot_err_deg": round(rot_err, 4), "worst": worst, "max_pos_err_frac": round(pos_err, 6),
                        "dur_a": round(da, 4), "dur_b": round(db, 4)}
    return out
