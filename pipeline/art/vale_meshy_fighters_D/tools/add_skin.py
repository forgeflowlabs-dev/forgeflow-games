"""Give a skeleton-only Mixamo clip GLB a skin over its joint nodes so Blender's glTF importer builds an armature.
usage: python add_skin.py <in.glb> <out.glb>
No inverseBindMatrices: import with guess_original_bind_pose=False (rest = the nodes' authored TRS)."""
import json, struct, sys

src, dst = sys.argv[1], sys.argv[2]
b = open(src, "rb").read()
jl = struct.unpack_from("<I", b, 12)[0]
j = json.loads(b[20:20 + jl])
rest = b[20 + jl:]
nodes = j["nodes"]
joints = [i for i, n in enumerate(nodes) if n.get("name", "").startswith("mixamorig:")]
# skeleton root: the topmost mixamorig node
child_of = {c: i for i, n in enumerate(nodes) for c in n.get("children", [])}
roots = [i for i in joints if child_of.get(i) not in joints]
j["skins"] = [{"joints": joints, "skeleton": roots[0], "name": "clip_skin"}]
js = json.dumps(j, separators=(",", ":")).encode()
js += b" " * ((4 - len(js) % 4) % 4)
total = 12 + 8 + len(js) + len(rest)
with open(dst, "wb") as f:
    f.write(struct.pack("<III", 0x46546C67, 2, total))
    f.write(struct.pack("<II", len(js), 0x4E4F534A)); f.write(js); f.write(rest)
print(dst, len(joints), "joints, root", nodes[roots[0]]["name"])
