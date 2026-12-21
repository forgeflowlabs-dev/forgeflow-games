"""2026-12-18 (Ilsheta): fill AO pinholes. The rest-pose AO bake (bl_orm.py) reads faces that interpenetrate in the bind
pose (the gripping fingers, the cuff folded by the wrist bend) as fully occluded: black slivers a few texels wide inside
bright UV islands, seen as black flecks on the hand and sleeve. A grey closing (max then min filter) bridges them; only
texels the closing raises by more than DEPTH are replaced, so real crevices and the dark coat interior stay.
usage: python ao_fill.py <fid> [size_px=9] [depth=0.35]  -> rewrites R of build/<fid>/<fid>_orm.png (backup _orm_prefill.png)"""
import sys, shutil
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter
fid = sys.argv[1]; k = int(sys.argv[2]) if len(sys.argv) > 2 else 9; depth = float(sys.argv[3]) if len(sys.argv) > 3 else 0.35
p = Path(__file__).resolve().parent.parent / "build" / fid / f"{fid}_orm.png"
shutil.copy(p, p.with_name(f"{fid}_orm_prefill.png"))
im = Image.open(p).convert("RGB"); a = np.array(im)
r = Image.fromarray(a[:, :, 0])
closed = np.array(r.filter(ImageFilter.MaxFilter(k)).filter(ImageFilter.MinFilter(k))).astype(int)
lift = closed - a[:, :, 0].astype(int)
m = lift > depth * 255
a[:, :, 0] = np.where(m, closed, a[:, :, 0])
Image.fromarray(a).save(p)
print("[aofill]", fid, "texels filled %d (%.2f %%), AO mean %.3f -> %.3f" % (m.sum(), 100 * m.mean(), (a[:, :, 0].mean() if False else np.array(Image.open(p.with_name(f'{fid}_orm_prefill.png')))[:, :, 0].mean() / 255), a[:, :, 0].mean() / 255))
