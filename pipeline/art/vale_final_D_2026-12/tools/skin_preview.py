"""Skin preview panels + integrity check in Edge (2026-12-20). Rows = base look and each alt skin of a fighter, columns =
front / back / side (idle) and an attack pose. Skins are played with the BASE model's clips by bone name (viewer
clipsfrom=, as the game does). Integrity: triangle count, every socket's world position and the posed bounding box of the
skin must equal the base model's in the same pose (same mesh + skeleton => identical numbers).
usage: python -I skin_preview.py <fid> [--big] -> shots/skins_<fid>.jpg, shots/skins_<fid>.json; --big also saves
build/_ref/<look>_<view>.png at 1000x1400 (pose / colour references for the pictures)"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
ROOT = "/pipeline/art/vale_final_D_2026-12/"
V = "http://localhost:8765" + ROOT + "viewer.html"
BASE = {"vashil": "/pipeline/art/vale_meshy_fighters_D/build/_vashil_v5a/vashil_2k.glb",
        "tunlan": "/pipeline/art/vale_meshy_fighters_D/build/_tunlan_v5c/tunlan_2k.glb",
        "rishal": "/pipeline/art/vale_meshy_fighters_D/build/rishal/rishal_2k.glb"}
LOOKS = {"vashil": ["vashil_chalkline", "vashil_first_bell"], "tunlan": ["tunlan_noon_fair", "tunlan_lamplit"],
         "rishal": ["rishal_chalkline", "rishal_lamplit"]}
fid = sys.argv[1]; BIG = "--big" in sys.argv
ATK = "attack1"
COLS = [("front", f"clip=idle&t=0.3&yaw=0"), ("back", "clip=idle&t=0.3&yaw=180"), ("side", "clip=idle&t=0.3&yaw=90"),
        ("attack", f"clip={ATK}&t=0.42&yaw=35")]
looks = [(f"{fid}_base", BASE[fid])] + [(s, ROOT + s + ".glb") for s in LOOKS[fid]]
TW, TH = 330, 460
panel = Image.new("RGB", (TW * len(COLS), TH * len(looks) + 26), (24, 26, 30)); d = ImageDraw.Draw(panel)
for i, (c, _) in enumerate(COLS): d.text((i * TW + 8, 7), c, fill=(230, 230, 230))
res = {}
(P / "build" / "_ref").mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 1000, "height": 1400}).new_page()
    for r, (lid, model) in enumerate(looks):
        res[lid] = {}
        for c, (cn, q) in enumerate(COLS):
            pg.goto(f"{V}?file={model}&clipsfrom={BASE[fid]}&{q}&cam=full")
            pg.wait_for_function("document.title==='ready'", timeout=120000)
            o = pg.evaluate("window.__out"); res[lid][cn] = {k: o.get(k) for k in ("tris", "sockets", "bbox", "headTop", "handToProp_R_m", "handToProp_L_m")}
            tmp = P / "build" / "_ref" / f"{lid}_{cn}.png"; pg.screenshot(path=str(tmp))
            im = Image.open(tmp).convert("RGB")
            if not BIG: tmp.unlink()
            panel.paste(im.crop((250, 200, 750, 900)).resize((TW, TH)), (c * TW, 26 + r * TH))
        d.text((8, 26 + r * TH + 6), lid, fill=(255, 230, 120))
    b.close()
# integrity: every skin == base in every column
base = res[f"{fid}_base"]; issues = []
for lid in res:
    for cn in base:
        a, z = base[cn], res[lid][cn]
        if a["tris"] != z["tris"]: issues.append(f"{lid} {cn} tris {z['tris']} != {a['tris']}")
        for k, pv in a["sockets"].items():
            if pv != z["sockets"].get(k): issues.append(f"{lid} {cn} socket {k} {z['sockets'].get(k)} != {pv}")
        if a["bbox"] != z["bbox"]: issues.append(f"{lid} {cn} bbox differs")
        for k in ("handToProp_R_m", "handToProp_L_m"):
            if a.get(k) != z.get(k): issues.append(f"{lid} {cn} {k} {z.get(k)} != {a.get(k)}")
json.dump({"looks": res, "issues": issues}, open(P / "shots" / f"skins_{fid}.json", "w"), indent=1)
panel.save(P / "shots" / f"skins_{fid}.jpg", quality=88)
print(fid, "integrity issues:", len(issues), issues[:8]); print("tris", base["front"]["tris"], "hand->prop", base["front"].get("handToProp_R_m"), base["front"].get("handToProp_L_m"))
