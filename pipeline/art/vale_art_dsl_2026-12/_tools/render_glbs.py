"""Render the NEW base + skin GLBs (read-only use of the pilot viewer) as identity references."""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
OUT = Path(__file__).resolve().parent.parent / "_work" / "renders"
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
PB = "build/"
NEW = {"ardit": "build/_ardit_v5b_chunky30/ardit_2k_chunky30.glb", "dunsom": "build/_dunsom_v4a/dunsom_2k.glb",
       "lisvel": "build/_lisvel_v5a/lisvel_2k.glb"}
SK = {"ardit": ["ardit_chalkline", "ardit_first_bell"], "dunsom": ["dunsom_highrim", "dunsom_almanac"],
      "lisvel": ["lisvel_gorgewalk", "lisvel_almanac"]}
VIEWS = [("full", "clip=idle_lobby&t=0.3&yaw=20&cam=full"), ("face", "clip=idle_lobby&t=0.3&yaw=15&cam=face"),
         ("full34", "clip=attack1&t=0.42&yaw=40&cam=full"), ("back", "clip=idle&t=0.3&yaw=160&cam=full")]
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 700, "height": 900}).new_page()
    for fid in sys.argv[1:] or NEW:
        for look in [fid + "_base"] + SK[fid]:
            model = NEW[fid] if look.endswith("_base") else f"build/_skins/{look}.glb"
            for vn, q in VIEWS:
                pg.goto(f"{B}?file={model}&clipsfrom={NEW[fid]}&{q}")
                pg.wait_for_function("document.title==='ready'", timeout=90000)
                pg.evaluate("document.getElementById('info').style.display='none'")
                pg.screenshot(path=str(OUT / f"{look}_{vn}.png"))
    b.close()
print("ok")
