"""quick GLB facts: node world heights (rest), triangle count, textures, clip lengths. usage: python tools/glbinfo.py a.glb [nodes...]"""
import json, struct, sys
import numpy as np
def quat(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)], [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)], [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])
def local(n):
    M = np.eye(4)
    if "matrix" in n: return np.array(n["matrix"]).reshape(4, 4).T
    S = np.diag(n.get("scale", [1, 1, 1])); R = quat(n.get("rotation", [0, 0, 0, 1]))
    M[:3, :3] = R @ S; M[:3, 3] = n.get("translation", [0, 0, 0]); return M
b = open(sys.argv[1], "rb").read(); n = struct.unpack("<I", b[12:16])[0]; j = json.loads(b[20:20 + n])
par = {}
for i, nd in enumerate(j["nodes"]):
    for c in nd.get("children", []): par[c] = i
W = {}
def world(i):
    if i not in W: W[i] = (world(par[i]) if i in par else np.eye(4)) @ local(j["nodes"][i])
    return W[i]
names = {nd.get("name"): i for i, nd in enumerate(j["nodes"])}
for q in sys.argv[2:]:
    if q in names: print(q, np.round(world(names[q])[:3, 3], 3))
tris = 0
for m in j["meshes"]:
    for p in m["primitives"]:
        tris += j["accessors"][p["indices"]]["count"] // 3 if "indices" in p else 0
print("tris", tris, "images", [(im.get("name"), im.get("mimeType")) for im in j.get("images", [])])
for a in j.get("animations", []):
    t = max(j["accessors"][s["input"]].get("max", [0])[0] for s in a["samplers"])
    print("  clip", a["name"], round(t, 3))
