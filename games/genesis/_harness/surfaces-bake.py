# GENESIS — one layer picture out of a scan's colour and height (called by fetch-surfaces.mjs; numpy + Pillow).
#
#   python3 -I surfaces-bake.py job.json
#
# A layer does not hold the scan's colour: it holds the scan's colour DIVIDED BY ITS OWN MEAN (per channel), so the game
# multiplies its biome colours with it and every world keeps its look; seen from afar a layer averages to exactly 1. Patches
# broader than about a quarter of the tile are evened out (`hp`), or the tile's repeat would show as a grid from 20 m. The
# scan's relief is laid into the brightness (`relief`: hollows darker, crests lighter), because the game takes the bump from
# the brightness too: one read per layer instead of a colour map, a normal map and a height map.
# Stored as sRGB (1 = a quarter of full brightness, so 4x the mean fits); RGB only, 4 bits a pixel once compressed.
import json, sys
import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None


def to_lin(a):
    a = a.astype(np.float32) / 255.0
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4).astype(np.float32)


def to_srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)


def load(path, size, mode):
    im = Image.open(path).convert(mode)
    return im


def fit(im, size, job):
    """optional crop (x0, y0, x1, y1 as shares) and quarter turn, then the layer's size"""
    c = job.get('crop')
    if c:
        w, h = im.size
        im = im.crop((int(c[0] * w), int(c[1] * h), int(c[2] * w), int(c[3] * h)))
    if job.get('turn'):
        im = im.transpose(Image.Transpose.ROTATE_90)
    return im.resize(size, Image.LANCZOS) if im.size != size else im


def blur(a, sigma):
    """Gaussian, wrapping round (the tile repeats)"""
    h, w = a.shape
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.rfftfreq(w)[None, :]
    g = np.exp(-2 * (np.pi * sigma) ** 2 * (fx ** 2 + fy ** 2))
    return np.fft.irfft2(np.fft.rfft2(a) * g, s=a.shape).astype(np.float32)


def from_normal(n, gl):
    """the height whose slopes are the normal map's (periodic least squares)"""
    x, y, z = n[..., 0] * 2 - 1, n[..., 1] * 2 - 1, np.maximum(n[..., 2] * 2 - 1, 0.15)
    gx, gy = -x / z, (y if not gl else y) / z
    gx -= gx.mean(); gy -= gy.mean()
    h, w = gx.shape
    fy, fx = np.fft.fftfreq(h)[:, None] * 2 * np.pi, np.fft.rfftfreq(w)[None, :] * 2 * np.pi
    d = fx ** 2 + fy ** 2; d[0, 0] = 1
    H = (-1j * fx * np.fft.rfft2(gx) - 1j * fy * np.fft.rfft2(gy)) / d
    H[0, 0] = 0
    return np.fft.irfft2(H, s=gx.shape).astype(np.float32)


def seam(a):
    """blend the last 6 % of both directions over the first when a picture does not repeat by itself"""
    for ax in (0, 1):
        n = a.shape[ax]; k = int(n * 0.12)
        b = np.take(a, range(n - k), axis=ax).copy()
        t = np.linspace(0, 1, k, dtype=np.float32)
        sh = [1] * a.ndim; sh[ax] = k; t = t.reshape(sh); t = t * t * (3 - 2 * t)
        head, tail = np.take(a, range(k), axis=ax), np.take(a, range(n - k, n), axis=ax)
        mix = head * t + tail * (1 - t)
        idx = [slice(None)] * a.ndim; idx[ax] = slice(0, k); b[tuple(idx)] = mix
        a = b
    return a


def bake(job):
    W, H = job['size']
    c = to_lin(np.asarray(fit(load(job['base'], None, 'RGB'), (W, H), job)))
    hgt = None
    if job.get('height'):
        im = Image.open(job['height'])
        a = np.asarray(im if im.mode in ('I;16', 'I', 'F') else im.convert('L')).astype(np.float32)
        im = Image.fromarray(a, 'F')
        hgt = np.asarray(fit(im, (W, H), job)).copy()
    elif job.get('normal'):
        n = np.asarray(fit(load(job['normal'], None, 'RGB'), (W, H), job)).astype(np.float32) / 255
        hgt = from_normal(n, True)
    if job.get('seam'):
        c = np.stack([np.asarray(Image.fromarray(seam(c[..., i]), 'F').resize((W, H), Image.LANCZOS)) for i in range(3)], -1)
        if hgt is not None: hgt = np.asarray(Image.fromarray(seam(hgt), 'F').resize((W, H), Image.LANCZOS)).copy()
    hp, sig = job.get('hp', 0.8), job.get('sigma', 0.12) * W
    mean = c.reshape(-1, 3).mean(0)
    lum = c @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    even = (blur(lum, sig) / lum.mean()) ** hp
    r = c / np.maximum(mean, 1e-4) / np.maximum(even, 0.2)[..., None]
    L = r @ np.array([0.2126, 0.7152, 0.0722], np.float32)
    sat = job.get('sat', 1.0)
    r = L[..., None] + (r - L[..., None]) * sat
    g = job.get('gain', 1.0)
    r = np.maximum(r, 1e-3) ** g
    if hgt is not None and job.get('relief', 0) > 0:
        hgt = hgt - blur(hgt, job.get('hsigma', job.get('sigma', 0.12)) * W)
        hgt /= max(hgt.std(), 1e-6)
        r = r * np.exp(np.clip(hgt, -2.5, 2.5) * job['relief'])[..., None]
    for _ in range(3):
        r = np.minimum(r / r.reshape(-1, 3).mean(0), 3.9)
    Image.fromarray((to_srgb(r / 4) * 255 + 0.5).astype(np.uint8), 'RGB').save(job['out'], compress_level=1)
    print(job['id'], 'spread', round(float(r.mean(-1).std()), 3), 'scan mean', [round(float(x), 3) for x in mean])


for j in json.load(open(sys.argv[1])):
    bake(j)
