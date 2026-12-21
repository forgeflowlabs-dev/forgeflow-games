"""Rest-pose splat of a material's texels (front x-y, side z-y), coloured by the texture, with a 10 cm grid, to place
3D region boxes for recolour rules. usage: python -I rest_splat.py <fid> [mask.npy] -> shots/_splat_<fid>.png"""
import sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
fid = sys.argv[1]
S = 300  # px per metre
W, H = int(2.6 * S), int(2.6 * S)
out = Image.new("RGB", (W * 2 * 2, H), (60, 60, 66))
for mi, mat in enumerate(sorted(x.stem[:-4] for x in (P / "build/_geo" / fid).glob("*_xyz.npy"))):
    tex = np.asarray(Image.open(P / "build/_skins" / fid / "base" / f"{mat}.webp").convert("RGB").resize((1024, 1024)))
    xyz = np.load(P / "build/_geo" / fid / f"{mat}_xyz.npy"); cov = np.load(P / "build/_geo" / fid / f"{mat}_cov.npy")
    q = xyz[cov]; c = tex[cov]
    for v, (ax, sgn) in enumerate(((0, 1), (2, 1))):     # front: +x right (viewer looks along -z... model faces +z) ; side: +z right
        img = np.full((H, W, 3), 60, np.uint8)
        # paint far-to-near so the nearest surface wins: front view near = +z ; side view (from +x) near = +x
        depth = q[:, 2] if ax == 0 else q[:, 0]
        o = np.argsort(depth)
        px = (W / 2 + q[o, ax] * sgn * S).astype(int); py = (H - 20 - q[o, 1] * S).astype(int)
        ok = (px >= 0) & (px < W) & (py >= 0) & (py < H)
        img[py[ok], px[ok]] = c[o][ok]
        im = Image.fromarray(img); d = ImageDraw.Draw(im)
        for g in range(-13, 14):
            x = W / 2 + g * 0.1 * S; d.line([(x, 0), (x, H)], fill=(90, 90, 100) if g % 5 else (140, 140, 160))
        for g in range(0, 26):
            y = H - 20 - g * 0.1 * S; d.line([(0, y), (W, y)], fill=(90, 90, 100) if g % 5 else (140, 140, 160))
        d.text((4, 4), f"{mat} {'front x' if ax == 0 else 'side z'} (0.1 m grid, bright = 0.5 m)", fill=(255, 255, 0))
        out.paste(im, ((mi * 2 + v) * W, 0))
out.save(P / "shots" / f"_splat_{fid}.png"); print("ok")
