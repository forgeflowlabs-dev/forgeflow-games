"""look_stats.py <image> <rects.json> [--json]

PD-00 look probe, pixel half. Reads a screenshot and the region rectangles that
look.mjs projected from world points in the same frame, and prints the numbers
the presentation spec (section 3.7) judges the look by:

  frame   share of warm / cool / neutral / other pixels, the black point (mean
          RGB of the darkest 1 % of pixels by luma, its max channel and |R-B|)
  region  mean RGB, saturation-weighted circular mean hue, mean saturation,
          mean and median value, p15 / p85 value, pixel count

Hue classes (HSV on 0-255 sRGB): achromatic ("neutral") = saturation < 0.05 or
value < 0.05; warm = hue < 75 or >= 330 deg; cool = 150-300 deg; other = the
rest (greens, magentas). Shares are of ALL pixels in the frame.
"""
import json
import sys

import numpy as np
from PIL import Image


def hsv(rgb):
    """rgb float array (..., 3) in 0..1 -> h (deg), s, v."""
    mx = rgb.max(-1)
    mn = rgb.min(-1)
    d = mx - mn
    s = np.where(mx > 0, d / np.maximum(mx, 1e-9), 0.0)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    dd = np.maximum(d, 1e-9)
    h = np.where(mx == r, ((g - b) / dd) % 6.0,
        np.where(mx == g, (b - r) / dd + 2.0, (r - g) / dd + 4.0)) * 60.0
    h = np.where(d > 0, h, 0.0)
    return h, s, mx


def region_stats(px):
    """px: (N, 3) uint8."""
    if len(px) == 0:
        return None
    f = px.astype(np.float64) / 255.0
    h, s, v = hsv(f)
    w = s + 1e-6
    hr = np.deg2rad(h)
    hue = (np.rad2deg(np.arctan2((np.sin(hr) * w).sum(), (np.cos(hr) * w).sum())) + 360.0) % 360.0
    return {
        "n": int(len(px)),
        "rgb": [round(float(x), 1) for x in px.mean(0)],
        "hue": round(float(hue), 1),
        "sat": round(float(s.mean()), 3),
        "val": round(float(v.mean()), 3),
        "val_med": round(float(np.median(v)), 3),
        "val_p15": round(float(np.percentile(v, 15)), 3),
        "val_p85": round(float(np.percentile(v, 85)), 3),
        "max_p99": round(float(np.percentile(px.max(1), 99)), 1),
    }


def main():
    img = np.asarray(Image.open(sys.argv[1]).convert("RGB"))
    spec = json.load(open(sys.argv[2], encoding="utf-8"))
    H, W = img.shape[:2]
    sx = W / spec["W"]
    sy = H / spec["H"]

    flat = img.reshape(-1, 3)
    f = flat.astype(np.float64) / 255.0
    h, s, v = hsv(f)
    neutral = (s < 0.05) | (v < 0.05)
    warm = ~neutral & ((h < 75) | (h >= 330))
    cool = ~neutral & (h >= 150) & (h < 300)
    other = ~neutral & ~warm & ~cool
    n = len(flat)
    luma = f @ np.array([0.2126, 0.7152, 0.0722])
    k = max(1, n // 100)
    dark = flat[np.argpartition(luma, k)[:k]].astype(np.float64).mean(0)
    chrom = (~neutral).sum()
    out = {
        "image": sys.argv[1],
        "tag": spec.get("tag"),
        "frame": {
            "warm": round(float(warm.sum() / n), 4),
            "cool": round(float(cool.sum() / n), 4),
            "neutral": round(float(neutral.sum() / n), 4),
            "other": round(float(other.sum() / n), 4),
            "cool_of_chromatic": round(float(cool.sum() / max(1, chrom)), 4),
            "dark1pct_rgb": [round(float(x), 1) for x in dark],
            "dark1pct_max": round(float(dark.max()), 1),
            "dark1pct_RminusB": round(float(abs(dark[0] - dark[2])), 1),
            "mean_rgb": [round(float(x), 1) for x in flat.mean(0)],
            "sat_mean": round(float(s.mean()), 3),
        },
        "regions": {},
        "meta": spec.get("meta", {}),
    }
    for name, rects in spec.get("regions", {}).items():
        chunks = []
        for (x0, y0, x1, y1) in rects:
            a0, a1 = int(round(x0 * sx)), int(round(x1 * sx))
            b0, b1 = int(round(y0 * sy)), int(round(y1 * sy))
            a0, b0 = max(0, a0), max(0, b0)
            a1, b1 = min(W, a1), min(H, b1)
            if a1 > a0 and b1 > b0:
                chunks.append(img[b0:b1, a0:a1].reshape(-1, 3))
        st = region_stats(np.concatenate(chunks)) if chunks else None
        if st:
            st["patches"] = len(chunks)
        out["regions"][name] = st

    if "--json" in sys.argv:
        print(json.dumps(out))
        return
    fr = out["frame"]
    print(f"[{out['tag']}] {sys.argv[1]}")
    print(f"  frame   warm {fr['warm']*100:5.1f} %  cool {fr['cool']*100:5.1f} %  neutral {fr['neutral']*100:5.1f} %  other {fr['other']*100:4.1f} %"
          f"  (cool of chromatic {fr['cool_of_chromatic']*100:.1f} %)")
    print(f"  black   darkest 1 % = {fr['dark1pct_rgb']}  max {fr['dark1pct_max']}  |R-B| {fr['dark1pct_RminusB']}   mean sat {fr['sat_mean']}")
    for name, st in out["regions"].items():
        if not st:
            print(f"  {name:14s} (not in frame)")
            continue
        print(f"  {name:14s} rgb {str(st['rgb']):22s} hue {st['hue']:5.1f}  sat {st['sat']:.3f}  val {st['val']:.3f} (p15 {st['val_p15']:.2f} p85 {st['val_p85']:.2f})  max p99 {st['max_p99']:5.1f}  n {st['n']} in {st['patches']}")
    for k2, v2 in out["meta"].items():
        print(f"  {k2}: {v2}")


if __name__ == "__main__":
    main()
