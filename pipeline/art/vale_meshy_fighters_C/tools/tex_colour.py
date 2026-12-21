"""mean saturation / colour of every embedded texture: Meshy source vs our raw export vs optimised GLB"""
import json, struct, io, sys
from PIL import Image
def images(path):
    b = open(path, "rb").read()
    jl = struct.unpack("<I", b[12:16])[0]; js = json.loads(b[20:20 + jl]); bo = 20 + jl + 8
    out = []
    for i, im in enumerate(js.get("images", [])):
        bv = js["bufferViews"][im["bufferView"]]; o = bo + bv.get("byteOffset", 0)
        data = b[o:o + bv["byteLength"]]
        out.append((i, im.get("mimeType"), Image.open(io.BytesIO(data)).convert("RGB")))
    mats = [(m.get("name"), m.get("pbrMetallicRoughness", {}).get("baseColorTexture"), m.get("pbrMetallicRoughness", {}).get("baseColorFactor")) for m in js.get("materials", [])]
    return out, mats
for f in sys.argv[1:]:
    for tag, p in (("meshy", f"meshy/{f}/rigged.glb"), ("meshy_raw", f"meshy/{f}/raw.glb"), ("ours_raw", f"build/{f}/{f}_raw.glb"), ("final", f"build/{f}/{f}.glb")):
        try:
            ims, mats = images(p)
        except Exception as e:
            print(f, tag, "ERR", e); continue
        for i, mt, im in ims:
            sm = im.resize((256, 256)).convert("HSV")
            px = list(sm.getdata()); n = len(px)
            sat = sum(q[1] for q in px) / n / 255; val = sum(q[2] for q in px) / n / 255
            rgb = im.resize((1, 1), Image.LANCZOS).getpixel((0, 0))
            print(f"{f:7s} {tag:9s} img{i} {mt:10s} {im.size} meanSat={sat:.3f} meanVal={val:.3f} avgRGB={rgb}")
        print(f"{f:7s} {tag:9s} materials:", [(m[0], m[2]) for m in mats][:6])
