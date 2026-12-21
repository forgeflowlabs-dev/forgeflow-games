"""Game-angle panel (pitch 52, far, Edge) of many clip moments for old | new GLBs (2026-12-17 bow / pavise re-pose).
usage: python -I gamecam_states.py <fid> <label=glb> [<label=glb> ...] [--yaw=0,180] -> shots/gc_<fid>_<labels>.png
rows = files x yaws, columns = states. A viewer check at the game's angle, not an in-game check."""
import sys
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright
B = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/viewer.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
fid = sys.argv[1]
files = [a.split("=", 1) for a in sys.argv[2:] if not a.startswith("--")]
yaws = next((a.split("=")[1] for a in sys.argv[2:] if a.startswith("--yaw=")), "0,180").split(",")
ST = [("idle", "clip=idle&t=0.3"), ("attack", "clip=attack1&t=0.38"), ("Q", "clip=cast_a1&t=0.40"),
      ("W", "clip=cast_a2&t=0.40"), ("E", "clip=cast_a3&t=0.45"), ("R", "clip=cast_ult&t=0.40"), ("run", "clip=run&t=0.25")]
if fid == "ardit":
    ST = [("idle", "clip=idle&t=0.3"), ("attack", "clip=attack1&t=0.42"), ("Q", "clip=cast_a1&t=0.42"),
          ("W", "clip=cast_a2&t=0.42"), ("E", "clip=cast_a3&t=0.42"), ("R", "clip=cast_ult&t=0.42"), ("run", "clip=run&t=0.25")]
W, H = 360, 300
panel = Image.new("RGB", (W * len(ST), H * len(files) * len(yaws)))
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge", headless=False, args=["--ignore-gpu-blocklist"])
    pg = b.new_context(viewport={"width": 480, "height": 400}).new_page()
    row = 0
    for lab, f in files:
        for y in yaws:
            for c, (s, q) in enumerate(ST):
                pg.goto(f"{B}?file={f}&{q}&cam=full&pitch=52&yaw={y}&d=7")
                pg.wait_for_function("document.title==='ready'", timeout=60000)
                tmp = OUT / f"_gc_tmp.png"
                pg.screenshot(path=str(tmp))
                im = Image.open(tmp).convert("RGB").crop((60, 40, 420, 340))
                panel.paste(im, (c * W, row * H))
            row += 1
    b.close()
out = OUT / f"gc_{fid}_{'_'.join(l for l, _ in files)}.png"
panel.save(out)
(OUT / "_gc_tmp.png").unlink(missing_ok=True)
print(out, panel.size, "rows:", [(l, y) for l, _ in files for y in yaws], "cols:", [s for s, _ in ST])
