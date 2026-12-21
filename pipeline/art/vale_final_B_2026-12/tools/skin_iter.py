"""One recolour iteration: textures -> skin GLB -> Edge renders (front, back, 3/4 + face close-up) next to the base model.
usage: python -I skin_iter.py <skin_id ...> [--debug]  -> work/skins/<sid>[_debug].glb, work/skins/_sheet_<sid>[_debug].jpg"""
import json, os, subprocess, sys
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
T = P / "tools"
debug = "--debug" in sys.argv
sids = [x for x in sys.argv[1:] if not x.startswith("--")]
sys.path.insert(0, str(T))
from recolor_b import SKINS
RC = "../vale_meshy_fighters_B/build/{f}/{f}_2k.glb"
subprocess.run([sys.executable, "-I", str(T / "recolor_b.py")] + sids + (["--debug"] if debug else []), check=True)
jobs = []; sheets = {}
for sid in sids:
    fid = SKINS[sid]["fighter"]; suf = "_debug" if debug else ""
    glb = P / "work" / "skins" / f"{sid}{suf}.glb"
    subprocess.run(["node", str(T / "skin_variant.mjs"), "build", str(P.parent / "vale_meshy_fighters_B" / "build" / fid / f"{fid}_2k.glb"),
                    str(P / "work" / "skins" / f"{sid}{suf}"), str(glb)], check=True)
    ty = {"sukri": 0.95, "ilsheta": 1.0, "marund": 1.15}[fid]; d = {"sukri": 5.4, "ilsheta": 5.6, "marund": 6.4}[fid]
    face = {"sukri": (1.52, 1.3), "ilsheta": (1.62, 1.2), "marund": (1.85, 1.6)}[fid]
    views = [("front", 15, f"cam=body&ty={ty}&d={d}"), ("back", 195, f"cam=body&ty={ty}&d={d}"), ("side", 90, f"cam=body&ty={ty}&d={d}"),
             ("face", 20, f"cam=body&ty={face[0]}&d={face[1]}")]
    rows = []
    for label, file in ((f"{fid}_base", RC.format(f=fid)), (sid + suf, f"work/skins/{sid}{suf}.glb")):
        for v, yaw, cam in views:
            out = P / "work" / "skins" / "_r" / f"{label}_{v}.png"
            jobs.append({"out": str(out), "w": 600, "h": 800, "q": f"file={file}&clipsfrom={RC.format(f=fid)}&clip=idle&t=0.3&yaw={yaw}&{cam}&bg=8a8f98&grid=0"})
            rows.append(out)
    sheets[sid + suf] = rows
jf = P / "work" / "skins" / "_jobs.json"; json.dump(jobs, open(jf, "w"), indent=1)
env = dict(os.environ, FORCE="1")
subprocess.run([sys.executable, "-I", str(T / "render.py"), str(jf)], check=True, env=env)
for name, rows in sheets.items():
    W = Image.new("RGB", (4 * 450, 2 * 600), (30, 30, 30)); d = ImageDraw.Draw(W)
    for i, f in enumerate(rows):
        W.paste(Image.open(f).convert("RGB").resize((450, 600)), ((i % 4) * 450, (i // 4) * 600))
    d.text((8, 8), "BASE", fill=(255, 255, 0)); d.text((8, 608), name, fill=(255, 255, 0))
    W.save(P / "work" / "skins" / f"_sheet_{name}.jpg", quality=88); print("sheet", name)
