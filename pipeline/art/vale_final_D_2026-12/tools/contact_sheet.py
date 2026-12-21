"""Old-vs-new contact sheet per fighter (2026-12-20). Rows = looks (base, alt 1, alt 2). Columns: OLD model (live GLB,
Edge render) | NEW model (this look's GLB) | OLD portrait | NEW portrait | OLD splash | NEW splash. Top strip: old / new icon.
usage: python -I contact_sheet.py [fid ...] [--norender] -> shots/contact_<fid>.jpg"""
import json, sys
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(P / "tools"))
LOOKS = {"vashil": ["vashil_base", "vashil_chalkline", "vashil_first_bell"], "tunlan": ["tunlan_base", "tunlan_noon_fair", "tunlan_lamplit"],
         "rishal": ["rishal_base", "rishal_chalkline", "rishal_lamplit"]}
fids = [a for a in sys.argv[1:] if not a.startswith("--")] or list(LOOKS)
OLDR = P / "build" / "_ref" / "old"; OLDR.mkdir(parents=True, exist_ok=True)
if "--norender" not in sys.argv:
    from playwright.sync_api import sync_playwright
    from ref_renders import crop_fig
    V = "http://localhost:8765/pipeline/art/vale_final_D_2026-12/viewer.html"
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge", headless=False); pg = b.new_context(viewport={"width": 1100, "height": 1500}).new_page()
        for fid in fids:
            base = f"/pipeline/art/vale_final_D_2026-12/live/old/{fid}_fighter_model.glb"
            for look in LOOKS[fid]:
                m = f"/pipeline/art/vale_final_D_2026-12/live/old/{look}_model.glb"
                pg.goto(f"{V}?file={m}&clipsfrom={base}&clip=idle&t=0.3&yaw=28&cam=full&bg=ff00ff&grid=0")
                pg.wait_for_function("document.title==='ready'", timeout=120000)
                pg.screenshot(path=str(OLDR / "_tmp.png")); crop_fig(Image.open(OLDR / "_tmp.png").crop((200, 120, 900, 1460))).save(OLDR / f"{look}_full.png")
        b.close()
TH = 300
def fit(path, w, h):
    im = Image.open(path).convert("RGB"); im.thumbnail((w, h)); c = Image.new("RGB", (w, h), (34, 36, 40)); c.paste(im, ((w - im.width) // 2, (h - im.height) // 2)); return c
cols = [("OLD model", 200), ("NEW model", 200), ("OLD portrait", 300), ("NEW portrait", 300), ("OLD splash", 533), ("NEW splash", 533)]
for fid in fids:
    W = sum(w for _, w in cols); top = 160
    S = Image.new("RGB", (W, top + 24 + TH * 3), (22, 24, 28)); d = ImageDraw.Draw(S)
    d.text((8, 6), f"{fid}: old (live 2026.12.2) vs new (vale_final_D)", fill=(255, 230, 120))
    S.paste(fit(P / "live" / "old" / f"{fid}_art_icon.png", 128, 128), (8, 26)); d.text((140, 26), "OLD icon", fill=(220, 220, 220))
    ni = P / "images" / f"{fid}_icon.png"
    if ni.exists(): S.paste(fit(ni, 128, 128), (240, 26)); d.text((372, 26), "NEW icon", fill=(220, 220, 220))
    x = 0
    for name, w in cols: d.text((x + 6, top + 6), name, fill=(230, 230, 230)); x += w
    for r, look in enumerate(LOOKS[fid]):
        y = top + 24 + r * TH
        srcs = [OLDR / f"{look}_full.png", P / "build" / "_ref" / f"{look}_full.png", P / "live" / "old" / f"{look}_portrait.webp",
                P / "images" / f"{look}_portrait.webp", P / "live" / "old" / f"{look}_splash.webp", P / "images" / f"{look}_splash.webp"]
        x = 0
        for (name, w), s in zip(cols, srcs):
            if s.exists(): S.paste(fit(s, w - 4, TH - 4), (x + 2, y + 2))
            x += w
        d.text((6, y + 4), look, fill=(255, 230, 120))
    S.save(P / "shots" / f"contact_{fid}.jpg", quality=88); print(P / "shots" / f"contact_{fid}.jpg", S.size)
