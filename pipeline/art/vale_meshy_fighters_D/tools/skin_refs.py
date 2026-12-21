"""Old live skins, rendered in the pilot viewer from the live CDN (viewed in the browser, nothing saved but screenshots), in bind
pose from the front and the back at close range, for the recolour targets (2026-12-17).
usage: python -I skin_refs.py -> shots/skinref_<skin id>_<front|back>.png + shots/skinref_panel.png"""
import json
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
cat = json.load(open(P.parent / "vale_release_2026-12/cdn/vale/catalog/schema-1/2026.12.1/catalog.json", encoding="utf-8"))
skins = [s for s in cat["skins"] if s["fighter"] in ("ardit", "dunsom", "lisvel")]
OUT = P / "shots"
tiles = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False)
    pg = b.new_page(viewport={"width": 520, "height": 640})
    for s in skins:
        for side, yaw in (("front", 0), ("back", 180)):
            pg.goto(f"{B}?file={CDN}{s['model']}&clip=none&cam=full&yaw={yaw}")
            pg.wait_for_function("document.title==='ready'", timeout=90000)
            f = OUT / f"skinref_{s['id']}_{side}.png"; pg.screenshot(path=str(f)); tiles.append((s["id"], side, f))
    b.close()
W = Image.new("RGB", (6 * 260, 3 * 320))
for i, (sid, side, f) in enumerate(tiles):
    r = i // 6; c = i % 6
    W.paste(Image.open(f).convert("RGB").crop((130, 100, 390, 420)), (c * 260, r * 320))
W.save(OUT / "skinref_panel.png"); print([t[:2] for t in tiles])
