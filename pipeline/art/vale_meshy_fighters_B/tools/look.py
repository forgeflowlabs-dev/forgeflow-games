"""quick viewer shots into one sheet: python -I look.py <out.jpg> <file1> [file2 ...] [--views idle:0.3:25,...] [--cam full]"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw
B = "http://localhost:8765/pipeline/art/vale_meshy_fighters_B/viewer.html"
args = [a for a in sys.argv[1:]]
views = "idle:0.3:20,idle:0.3:90,idle:0.3:200,attack1:0.4:30,cast_a1:0.4:30,cast_ult:0.4:30"
cam = "full"
if "--views" in args:
    i = args.index("--views"); views = args[i + 1]; del args[i:i + 2]
if "--cam" in args:
    i = args.index("--cam"); cam = args[i + 1]; del args[i:i + 2]
out, files = args[0], args[1:]
V = [v.split(":") for v in views.split(",")]
tw, th = 300, 400
sheet = Image.new("RGB", (tw * len(V), th * len(files)), (30, 30, 30)); d = ImageDraw.Draw(sheet)
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=True)
    pg = b.new_context(viewport={"width": 450, "height": 600}).new_page()
    for r, f in enumerate(files):
        for c, (clip, t, yaw, *rest) in enumerate(V):
            extra = "&" + rest[0] if rest else ""
            pg.goto(f"{B}?file={f}&clip={clip}&t={t}&cam={cam}&yaw={yaw}{extra}")
            pg.wait_for_function("document.title==='ready'", timeout=60000)
            png = Path(out).with_suffix(".tmp.png"); pg.screenshot(path=str(png))
            sheet.paste(Image.open(png).resize((tw, th)), (c * tw, r * th))
            d.text((c * tw + 4, r * th + 4), f"{Path(f).stem} {clip} {t} y{yaw}", fill=(255, 255, 0))
        print(f, pg.evaluate("JSON.stringify({clips:window.__out.clips,tris:window.__out.tris,bbox:window.__out.bbox,sockets:window.__out.sockets})"))
    b.close()
sheet.save(out, quality=88); Path(out).with_suffix(".tmp.png").unlink(missing_ok=True); print(out)
