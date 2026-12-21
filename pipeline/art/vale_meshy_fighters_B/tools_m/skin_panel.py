"""Before/after skin panel at the game camera (pitch 52, distance 7, Edge) - 2026-12-17 recolour skins.
Before = the live skin GLB from the CDN, played with the live base model's clips (as the game does); after = the new
recolour skin GLB played with the new base model's clips. Rows = skins, columns = before front / back / attack,
after front / back / attack. Viewer check at the game's angle, not an in-game check.
usage: python -I skin_panel.py <fid> -> shots/skinpanel_<fid>.png"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
NEW = {"ardit": "build/_ardit_v5b_chunky30/ardit_2k_chunky30.glb", "dunsom": "build/_dunsom_v4a/dunsom_2k.glb",
       "lisvel": "build/_lisvel_v5a/lisvel_2k.glb"}
fid = sys.argv[1]
cat = json.load(open(P.parent / "vale_release_2026-12/cdn/vale/catalog/schema-1/2026.12.1/catalog.json", encoding="utf-8"))
old_base = CDN + next(f for f in cat["fighters"] if f["id"] == fid)["art"]["model"]
skins = [s for s in cat["skins"] if s["fighter"] == fid]
COLS = [("front", "clip=idle&t=0.3&yaw=0"), ("back", "clip=idle&t=0.3&yaw=180"), ("attack", "clip=attack1&t=0.42&yaw=35")]
W, H = 240, 300
panel = Image.new("RGB", (W * 6, H * len(skins) + 24), (20, 22, 26))
d = ImageDraw.Draw(panel)
for i, t in enumerate(["OLD front", "OLD back", "OLD attack", "NEW front", "NEW back", "NEW attack"]):
    d.text((i * W + 8, 6), t, fill=(230, 230, 230))
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 480, "height": 400}).new_page()
    for r, s in enumerate(skins):
        new = NEW[fid] if s["tier"] == "base" else f"build/_skins/{s['id']}.glb"
        for half, (model, clips) in enumerate(((CDN + s["model"], old_base), (new, NEW[fid]))):
            for c, (_, q) in enumerate(COLS):
                pg.goto(f"{B}?file={model}&clipsfrom={clips}&{q}&cam=full&pitch=52&d=7")
                pg.wait_for_function("document.title==='ready'", timeout=90000)
                tmp = P / "shots" / "_sp_tmp.png"; pg.screenshot(path=str(tmp))
                im = Image.open(tmp).convert("RGB").crop((160, 70, 320, 270)).resize((W, H))
                panel.paste(im, ((half * 3 + c) * W, 24 + r * H))
        d.text((8, 24 + r * H + 6), s["id"], fill=(255, 230, 120))
    b.close()
(P / "shots" / "_sp_tmp.png").unlink(missing_ok=True)
out = P / "shots" / f"skinpanel_{fid}.png"; panel.save(out); print(out, panel.size)
