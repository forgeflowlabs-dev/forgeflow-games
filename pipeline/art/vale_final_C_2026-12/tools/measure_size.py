"""On-screen size match OLD live model vs NEW release candidate (2026-12-20, final_C), in Edge (viewer.html ?measure=1).
Both are posed in their own `idle` clip (t=0.3); per-material posed vertex bounds. The body material's height x art.scale
is what the player sees (props excluded: a raised glaive or ladle is not body size).
usage: python -I measure_size.py -> work/size_measure.json"""
import json
from pathlib import Path
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
B = "http://localhost:8765/pipeline/art/vale_final_C_2026-12/viewer.html"
cat = json.load(open(P / "live/catalog.json", encoding="utf-8"))
art = {f["id"]: f["art"] for f in cat["fighters"] if f["id"] in ("kemdo", "nurrow", "odrum", "ulkro")}
res = {}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 400, "height": 500}).new_page()
    for fid in art:
        r = {}
        for tag, f in (("old", f"live/glb/{fid}_base_live.glb"), ("new", f"../vale_meshy_fighters_C/build/_{fid}_v5a/{fid}_2k.glb")):
            pg.goto(f"{B}?file={f}&clip=idle&t=0.3&measure=1&info=0"); pg.wait_for_function("document.title==='ready'", timeout=90000)
            o = pg.evaluate("window.__out")
            r[tag] = {"matBox": o["matBox"], "headY": o["headY"], "crownY": o.get("crownY"), "bbox": o["bbox"]}
        res[fid] = r; print(fid, json.dumps({t: {m: round(v["max"][1] - v["min"][1], 3) for m, v in r[t]["matBox"].items()} | {"headY": r[t]["headY"], "crownY": r[t]["crownY"]} for t in r}))
    b.close()
(P / "work/size_measure.json").write_text(json.dumps({"art_live": art, "measure": res}, indent=1), encoding="utf-8")
