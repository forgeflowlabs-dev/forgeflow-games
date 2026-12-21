"""In-game panel per fighter (2026-12-20): rows = catalog tags old | fdb (new base) | fd1 (alt skin 1) | fd2 (alt skin 2),
columns = idle, run, attack, Q, W, E, R frames from tools/compare_shots.py, cropped around the fighter and enlarged x1.4,
plus the model each run fetched (console probe). usage: python -I ingame_panel.py <fid> -> shots/ingame_<fid>.jpg"""
import re, sys
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent; I = P / "shots" / "ingame"
fid = sys.argv[1]
COLS = [("idle", "idle_0"), ("run", "run_1"), ("attack", "attack_3"), ("Q", "cast_q_1"), ("W", "cast_w_1"), ("E", "cast_e_1"), ("R", "cast_r_1")]
TAGS = [("old", "OLD live"), ("fdb", "NEW base"), ("fd1", "NEW skin 1"), ("fd2", "NEW skin 2")]
BOX = (600, 230, 1060, 600); K = 1.0
tw, th = BOX[2] - BOX[0], BOX[3] - BOX[1]
S = Image.new("RGB", (tw * len(COLS), (th + 18) * len(TAGS) + 20), (20, 20, 22)); d = ImageDraw.Draw(S)
for c, (lab, _) in enumerate(COLS): d.text((c * tw + 6, 4), lab, fill=(230, 230, 230))
for r, (tag, name) in enumerate(TAGS):
    y = 20 + r * (th + 18)
    con = I / f"cmp_{fid}_{tag}_console.txt"
    fetched = re.findall(r"assets/([0-9a-f]{12}-[a-z_]+\.glb)", con.read_text(encoding="utf-8")) if con.exists() else []
    d.text((6, y + 2), f"{name}: {', '.join(fetched) or 'no capture'}", fill=(255, 230, 120))
    for c, (_, s) in enumerate(COLS):
        f = I / f"cmp_{fid}_{tag}_{s}.png"
        if f.exists(): S.paste(Image.open(f).convert("RGB").crop(BOX), (c * tw, y + 16))
S.save(P / "shots" / f"ingame_{fid}.jpg", quality=86); print(P / "shots" / f"ingame_{fid}.jpg", S.size)
