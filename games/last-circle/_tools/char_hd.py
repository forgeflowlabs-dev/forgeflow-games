#!/usr/bin/env python3
"""char_hd.py - pack the HIGH / ULTRA skin textures (dev-only; _tools/ never ships).

In   <work>/src2k/<skin>/{base.jpg, mr.jpg, nbake.png}
       base / mr = the Meshy original's own 2048 px maps (F:/assets/meshy-characters/remesh/lc_<skin>/static.glb; the game GLB carries a 512 px
       downscale of the same base in the same UV layout and never carried the roughness map)
       nbake     = the original's 245k-632k triangle surface x its 2K normal map, transferred texel by texel onto the game's 15k mesh in three's
       derivative tangent frame (work tool bake.py)
Out  assets/chars/hd/<skin>_{c,n}{2k,1k}.avif    c = albedo (sRGB, 4:2:0); n = normal x, normal y, blue = 0.5 + (roughness - the
     skin's mean) (4:4:4; normal z is rebuilt in the shader)

    python _tools/char_hd.py --work F:/lc_p23/r9/chars [--out DIR]
"""
import argparse, os
import numpy as np
from PIL import Image

SKINS = ["soldier", "athlete", "juggernaut", "viper", "wraith"]
HERE = os.path.dirname(os.path.abspath(__file__))


def half(a, normal=False):
    a = a.reshape(a.shape[0] // 2, 2, a.shape[1] // 2, 2, 3).mean((1, 3))
    if normal:
        a[..., :3] /= np.maximum(1e-6, np.linalg.norm(a[..., :3], axis=-1, keepdims=True))
    return a


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--work", required=True)
    ap.add_argument("--out", default=os.path.join(HERE, "..", "assets", "chars", "hd"))
    o = ap.parse_args()
    os.makedirs(o.out, exist_ok=True)
    tot = {"2k": 0, "1k": 0}
    for s in SKINS:
        d = os.path.join(o.work, "src2k", s)
        rd = lambda f: np.asarray(Image.open(os.path.join(d, f)).convert("RGB"), np.float64)
        c, n, r = rd("base.jpg"), rd("nbake.png") / 127.5 - 1, rd("mr.jpg")[..., 1:2]
        r = 127.5 + (r - r.mean())                       # the difference from the skin's own mean: the game keeps its tuned cloth / skin levels
        lin = np.where(c / 255 <= .04045, c / 255 / 12.92, ((c / 255 + .055) / 1.055) ** 2.4)
        for tag in ("2k", "1k"):
            if tag == "1k":
                lin, n = half(lin), half(n, True)
                r = r.reshape(1024, 2, 1024, 2).mean((1, 3))[..., None]
            srgb = np.where(lin <= .0031308, lin * 12.92, 1.055 * np.maximum(lin, 1e-9) ** (1 / 2.4) - .055) * 255
            pk = np.concatenate([n[..., :2] * 127.5 + 127.5, r], -1)
            for k, a, kw in (("c", srgb, dict(quality=64, subsampling="4:2:0")), ("n", pk, dict(quality=62, subsampling="4:4:4"))):
                p = os.path.join(o.out, "%s_%s%s.avif" % (s, k, tag))
                im = np.uint8(np.clip(a + .5, 0, 255))
                Image.fromarray(im).save(p, "AVIF", speed=4, **kw)
                e = np.abs(np.asarray(Image.open(p).convert("RGB"), float) - im).mean((0, 1)).round(2)
                tot[tag] += os.path.getsize(p)
                print("%-22s %7d B  mean abs error %s" % (os.path.basename(p), os.path.getsize(p), e), flush=True)
    print("total 2k %.2f MB, 1k %.2f MB" % (tot["2k"] / 1e6, tot["1k"] / 1e6))


if __name__ == "__main__":
    main()
