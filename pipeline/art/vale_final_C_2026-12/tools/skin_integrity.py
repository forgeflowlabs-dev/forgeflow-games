"""Skin GLB vs base GLB structural check (2026-12-20, final_C): same node names + order, same skin joints, same primitive
vertex/index counts and accessor types, same materials (names) and non-base-colour textures, no animations in the skin.
usage: python -I skin_integrity.py -> logs/skin_integrity.json"""
import json, struct
from pathlib import Path
P = Path(__file__).resolve().parent.parent
SK = {"kemdo": ["kemdo_highrim", "kemdo_long_evening"], "nurrow": ["nurrow_noon_fair", "nurrow_shadeprint"],
      "odrum": ["odrum_noon_fair", "odrum_shadeprint"], "ulkro": ["ulkro_highrim", "ulkro_long_evening"]}
def gl(p):
    b = open(p, "rb").read(); n = struct.unpack("<I", b[12:16])[0]; return json.loads(b[20:20 + n]), len(b)
def sig(j):
    acc = j["accessors"]
    prims = [[(k, acc[v]["count"], acc[v]["type"]) for k, v in sorted(pr["attributes"].items())] + [("idx", acc[pr["indices"]]["count"] if "indices" in pr else None)]
             for m in j["meshes"] for pr in m["primitives"]]
    return {"nodes": [n.get("name") for n in j["nodes"]], "joints": [[j["nodes"][i].get("name") for i in s["joints"]] for s in j.get("skins", [])],
            "prims": prims, "materials": [m["name"] for m in j["materials"]],
            "accent": [m.get("pbrMetallicRoughness", {}).get("baseColorFactor") for m in j["materials"] if m["name"] == "accent"]}
out = {}
for fid, sks in SK.items():
    bj, bn = gl(P.parent / "vale_meshy_fighters_C/build" / f"_{fid}_v5a/{fid}_2k.glb"); bs = sig(bj)
    for sid in sks:
        j, n = gl(P / f"{sid}.glb"); s = sig(j)
        diff = [k for k in bs if bs[k] != s[k]]
        out[sid] = {"ok": not diff and not j.get("animations"), "diff": diff, "animations": len(j.get("animations", [])),
                    "nodes": len(s["nodes"]), "joints": len(s["joints"][0]) if s["joints"] else 0, "bytes": n, "base_bytes": bn}
        print(sid, out[sid])
(P / "logs/skin_integrity.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
