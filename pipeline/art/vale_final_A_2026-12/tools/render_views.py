"""Edge renders of a GLB in the local viewer (vale_final_A 2026-12-19). Clean background, no grid, no text.
usage: python -I render_views.py <glb rel to folder> <out_prefix> [--clipsfrom <glb>] [--views name:query,...] [--size WxH]
default views: front (idle, yaw 0), back (yaw 180), q34 (yaw 30), face (cam=face yaw 20), lobby (idle_lobby yaw 25)
-> shots/<out_prefix>_<view>.png and shots/<out_prefix>_sheet.jpg"""
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
B = "http://localhost:8765/pipeline/art/vale_final_A_2026-12/viewer.html"
a = sys.argv[1:]
glb, pre = a[0], a[1]
opt = {a[i]: a[i + 1] for i in range(2, len(a) - 1, 2)}
size = tuple(int(x) for x in opt.get("--size", "700x900").split("x"))
DEF = {"front": "clip=idle&t=0.3&yaw=0&cam=full&d=6.2&ty=1.15",
       "back": "clip=idle&t=0.3&yaw=180&cam=full&d=6.2&ty=1.15",
       "q34": "clip=idle&t=0.3&yaw=30&cam=full&d=6.2&ty=1.15",
       "face": "clip=idle&t=0.3&yaw=20&cam=face",
       "lobby": "clip=idle_lobby&t=0.4&yaw=25&cam=full&d=6.2&ty=1.15"}
views = DEF if "--views" not in opt else dict(v.split(":", 1) for v in opt["--views"].split(";"))
cf = ("&clipsfrom=" + opt["--clipsfrom"]) if "--clipsfrom" in opt else ""
bg = opt.get("--bg", "d8d8d8")
outs = []
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": size[0], "height": size[1]}).new_page()
    for name, q in views.items():
        pg.goto(f"{B}?file={glb}{cf}&{q}&bg={bg}&nogrid=1&noinfo=1")
        pg.wait_for_function("document.title==='ready'", timeout=120000)
        f = P / "shots" / f"{pre}_{name}.png"; pg.screenshot(path=str(f)); outs.append(f)
    b.close()
ims = [Image.open(f).convert("RGB") for f in outs]
H = 600; ims = [i.resize((int(i.width * H / i.height), H)) for i in ims]
S = Image.new("RGB", (sum(i.width for i in ims), H)); x = 0
for i in ims:
    S.paste(i, (x, 0)); x += i.width
S.save(P / "shots" / f"{pre}_sheet.jpg", quality=88); print(P / "shots" / f"{pre}_sheet.jpg")
