"""Identity references for the pictures (2026-12-20): Edge renders of each LOOK's GLB (the skin recolour, played with the
base clips) - a three-quarter full body (idle) and a bust - cropped to the figure on a plain light-gray background.
usage: python -I ref_renders.py [fid ...] -> build/_ref/<look>_full.png, <look>_bust.png, shots/refs_<fid>.jpg"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright
P = Path(__file__).resolve().parent.parent
ROOT = "/pipeline/art/vale_final_D_2026-12/"
V = "http://localhost:8765" + ROOT + "viewer.html"
BASE = {"vashil": "/pipeline/art/vale_meshy_fighters_D/build/_vashil_v5a/vashil_2k.glb",
        "tunlan": "/pipeline/art/vale_meshy_fighters_D/build/_tunlan_v5c/tunlan_2k.glb",
        "rishal": "/pipeline/art/vale_meshy_fighters_D/build/rishal/rishal_2k.glb"}
LOOKS = {"vashil": ["vashil_chalkline", "vashil_first_bell"], "tunlan": ["tunlan_noon_fair", "tunlan_lamplit"],
         "rishal": ["rishal_chalkline", "rishal_lamplit"]}
BG = np.array([0xff, 0x00, 0xff])   # magenta key (viewer bg=ff00ff, grid=0): no model colour is near it


def crop_fig(im, pad=40, bg=(208, 210, 214)):
    a = np.asarray(im.convert("RGB")).astype(int)
    m = np.abs(a - BG).sum(-1) > 90
    ys, xs = np.where(m)
    y0, y1, x0, x1 = max(ys.min() - pad, 0), min(ys.max() + pad, a.shape[0]), max(xs.min() - pad, 0), min(xs.max() + pad, a.shape[1])
    a2 = a.copy(); a2[~m] = bg   # plain light background: the image model reads the figure, not the viewer
    return Image.fromarray(a2.astype(np.uint8)[y0:y1, x0:x1])


if __name__ == "__main__":
    fids = sys.argv[1:] or list(BASE)
    with sync_playwright() as p:
        b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
        pg = b.new_context(viewport={"width": 1100, "height": 1500}).new_page()
        for fid in fids:
            tiles = []
            for lid, model in [(f"{fid}_base", BASE[fid])] + [(s, ROOT + s + ".glb") for s in LOOKS[fid]]:
                for kind, q in (("full", "clip=idle&t=0.3&yaw=28&cam=full"), ("bust", "clip=idle&t=0.3&yaw=22&cam=face")):
                    pg.goto(f"{V}?file={model}&clipsfrom={BASE[fid]}&{q}&bg=ff00ff&grid=0")
                    pg.wait_for_function("document.title==='ready'", timeout=120000)
                    tmp = P / "build" / "_ref" / "_tmp.png"; pg.screenshot(path=str(tmp))
                    im = Image.open(tmp)
                    if kind == "full":
                        im = crop_fig(im.crop((200, 120, 900, 1460)))
                    else:
                        im = crop_fig(im.crop((100, 60, 1000, 1400)), pad=0)
                    out = P / "build" / "_ref" / f"{lid}_{kind}.png"; im.save(out); tiles.append(im)
            W = Image.new("RGB", (len(tiles) * 300, 420), (30, 30, 30))
            for i, t in enumerate(tiles):
                t2 = t.copy(); t2.thumbnail((300, 420)); W.paste(t2, (i * 300, 0))
            W.save(P / "shots" / f"refs_{fid}.jpg", quality=85)
        b.close()
    (P / "build" / "_ref" / "_tmp.png").unlink(missing_ok=True)
    print("ok", fids)
