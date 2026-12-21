"""Identity reference sheets for the picture generations (2026-12-20, final_C): the NEW base / skin GLB in Edge
(viewer.html copy), skins played with the base model's clips by bone name, as in game.
usage: python -I render_refs.py [fid ...] -> work/renders/<look>_<view>.png + work/refs/ref_<look>.png
(sheet: full idle_lobby 3/4 front | full attack 3/4 | head-and-shoulders close-up)"""
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
B = "http://localhost:8765/pipeline/art/vale_final_C_2026-12/viewer.html"
RC = "../vale_meshy_fighters_C/build/_{f}_v5a/{f}_2k.glb"
SK = {"kemdo": ["kemdo_highrim", "kemdo_long_evening"], "nurrow": ["nurrow_noon_fair", "nurrow_shadeprint"],
      "odrum": ["odrum_noon_fair", "odrum_shadeprint"], "ulkro": ["ulkro_highrim", "ulkro_long_evening"]}
HEAD_Y = {"kemdo": 1.80, "nurrow": 1.55, "odrum": 1.62, "ulkro": 1.55}
VIEWS = [("full", "clip=idle_lobby&t=0.3&yaw=20&cam=full&d=6.6&ty=1.2&pitch=8"),
         ("attack", "clip=attack1&t=0.42&yaw=40&cam=full&d=6.6&ty=1.2&pitch=8"),
         ("face", "clip=idle_lobby&t=0.3&yaw=18&cam=full&d=1.9&ty={hy}&pitch=6")]
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 700, "height": 900}).new_page()
    for fid in sys.argv[1:] or list(SK):
        base = RC.format(f=fid)
        for look in [fid + "_base"] + SK[fid]:
            model = base if look.endswith("_base") else f"{look}.glb"
            tiles = []
            for vn, q in VIEWS:
                pg.goto(f"{B}?file={model}&clipsfrom={base}&{q.format(hy=HEAD_Y[fid])}&bg=3a3f47&grid=0&info=0")
                pg.wait_for_function("document.title==='ready'", timeout=90000)
                f = P / "work/renders" / f"{look}_{vn}.png"; pg.screenshot(path=str(f)); tiles.append(Image.open(f).convert("RGB"))
            S = Image.new("RGB", (700 * 3, 900))
            for i, t in enumerate(tiles): S.paste(t, (i * 700, 0))
            S.save(P / "work/refs" / f"ref_{look}.png"); print(look)
    b.close()
