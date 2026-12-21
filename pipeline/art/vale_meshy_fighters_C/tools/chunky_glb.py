"""'Scaled chunkier' variant of a built fighter (no credits; 2026-12-17, owner to choose slim vs chunky Ardit).
usage: python -I chunky_glb.py <in_raw.glb> <out_raw.glb> [factor=1.15]
Every BODY vertex is pushed away from the bones it is skinned to: v += sum_j w_j (f - 1) * radial_j(v), radial_j = the
offset from bone j's segment (head -> first child joint), for the torso + limb joints only (hips, spine, chest, shoulders,
upper arms, forearms, thighs, shins). Head, neck, hands, fingers, feet and the weapons (their own bones) do not move.
Bind pose only: the rig, inverse bind matrices and animations are untouched. Normals are left as they are (small change)."""
import json, struct, sys
import numpy as np
src, dst = sys.argv[1], sys.argv[2]; F = float(sys.argv[3]) if len(sys.argv) > 3 else 1.15
b = bytearray(open(src, "rb").read())
jl = struct.unpack("<I", b[12:16])[0]; J = json.loads(b[20:20 + jl]); bin0 = 20 + jl + 8
SCALE = ("hips", "spine", "x_spinemid", "chest", "shoulder.L", "shoulder.R", "upper_arm.L", "upper_arm.R",
         "forearm.L", "forearm.R", "thigh.L", "thigh.R", "shin.L", "shin.R")
CT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}
NC = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def view(ai):
    a = J["accessors"][ai]; bv = J["bufferViews"][a["bufferView"]]
    off = bin0 + bv.get("byteOffset", 0) + a.get("byteOffset", 0); n, c = a["count"], NC[a["type"]]
    dt = np.dtype(CT[a["componentType"]]); stride = bv.get("byteStride", dt.itemsize * c)
    assert stride == dt.itemsize * c, "interleaved buffers not handled"
    return np.frombuffer(b, dtype=dt, count=n * c, offset=off).reshape(n, c), off
skin = J["skins"][0]; joints = skin["joints"]
ibm, _ = view(skin["inverseBindMatrices"])
bind = [np.linalg.inv(m.reshape(4, 4).T) for m in ibm]           # joint bind matrix (mesh space)
names = [J["nodes"][j].get("name") for j in joints]
head = np.array([m[:3, 3] for m in bind])
seg_end = []
for k, j in enumerate(joints):
    ch = [c for c in J["nodes"][j].get("children", []) if c in joints and not J["nodes"][c].get("name", "").startswith("x_")]
    if ch:
        seg_end.append(np.mean([head[joints.index(c)] for c in ch], axis=0))
    else:
        seg_end.append(head[k] + bind[k][:3, 1] * 0.1)
seg_end = np.array(seg_end)
active = np.array([n in SCALE for n in names])
mats = [m.get("name") for m in J["materials"]]
done = set(); rep = {}
for mesh in J["meshes"]:
    for pr in mesh["primitives"]:
        mn = mats[pr["material"]] if "material" in pr else None
        if mn and mn.startswith("prop_"):
            continue
        ai = pr["attributes"]["POSITION"]
        if ai in done:
            continue
        done.add(ai)
        P, off = view(ai); Jt, _ = view(pr["attributes"]["JOINTS_0"]); W, _ = view(pr["attributes"]["WEIGHTS_0"])
        W = W.astype(np.float64)
        if W.max() > 1.5:      # normalized integer weights
            W = W / (255.0 if W.max() <= 255 else 65535.0)
        Pn = P.astype(np.float64).copy(); delta = np.zeros_like(Pn)
        for c in range(4):
            jj = Jt[:, c].astype(int); w = W[:, c] * active[jj]
            h = head[jj]; e = seg_end[jj]; d = e - h; L2 = (d * d).sum(1) + 1e-12
            t = np.clip(((Pn - h) * d).sum(1) / L2, 0, 1)
            radial = Pn - (h + d * t[:, None])
            delta += (w * (F - 1))[:, None] * radial
        Pn += delta
        a = J["accessors"][ai]; a["min"] = Pn.min(0).tolist(); a["max"] = Pn.max(0).tolist()
        b[off:off + Pn.size * 4] = Pn.astype(np.float32).tobytes()
        rep[mn] = {"verts": len(Pn), "moved": int((np.linalg.norm(delta, axis=1) > 1e-4).sum()), "max_move_cm": round(float(np.linalg.norm(delta, axis=1).max()) * 100, 2)}
js = json.dumps(J, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
out = bytearray(struct.pack("<III", 0x46546C67, 2, 0)) + struct.pack("<II", len(js), 0x4E4F534A) + js + b[20 + jl:]
out[8:12] = struct.pack("<I", len(out))
open(dst, "wb").write(out)
print(json.dumps({"factor": F, "primitives": rep}))
