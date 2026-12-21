"""in-game old | new crops (2026-12-17). usage: python -I ingame_panel.py <fid> <tagA> <tagB> [...] -> shots/ingame_<fid>_<tags>.png"""
import os, sys
from PIL import Image
fid, tags = sys.argv[1], [a for a in sys.argv[2:] if not a.startswith("--")]
CF = "0" if "--cast0" in sys.argv else "1"   # --cast0: the cast shot 150 ms after the key (the _1 shot can land after a short clip ends)
ZOOM = "--zoom" in sys.argv
rows = [("idle", "idle_0"), ("run", "run_1"), ("attack", "attack_3"), ("Q", f"cast_q_{CF}"), ("W", f"cast_w_{CF}"), ("E", f"cast_e_{CF}"), ("R", f"cast_r_{CF}")]
os.chdir(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "shots", "ingame"))
W = Image.new("RGB", (300 * len(rows), 250 * len(tags)))
for r, t in enumerate(tags):
    for c, (lab, s) in enumerate(rows):
        p = f"cmp_{fid}_{t}_{s}.png"
        im = Image.open(p).convert("RGB").crop((650, 250, 950, 500) if ZOOM else (500, 200, 1100, 700)) if os.path.exists(p) else Image.new("RGB", (600, 500))
        W.paste(im.resize((300, 250)), (c * 300, r * 250))
out = f"ingame_{fid}_{'_'.join(tags)}{'_zoom' if ZOOM else ''}{'_c0' if CF == '0' else ''}.png"; W.save(out); print(out, W.size)
