# GENESIS — the foliage atlas out of photographed leaves and twigs (Poly Haven, CC0), called by fetch-surfaces.mjs --group=leaves.
#   python3 -I surfaces-leaves.py <folder with the pictures> <out.png>
# The same four tiles, attachment points, silhouettes and mean colours as the painted atlas (src/render/gen/leaftex.ts), so
# tree meshes, tints and far crowns fit both; 1024 px a tile instead of 256.
import sys
import numpy as np
from PIL import Image, ImageFilter, ImageDraw
D, OUT = sys.argv[1], sys.argv[2]
T = 1024
K = T / 256.0
PAD = int(6 * K)
rng = np.random.default_rng(4242)
lin = lambda a: np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
srgb = lambda a: np.where(a <= 0.0031308, a * 12.92, 1.055 * np.clip(a, 0, 1) ** (1 / 2.4) - 0.055)


def sheet(name, diff, alpha):
    c = Image.open(f'{D}/{name}.{diff}.png').convert('RGB')
    a = Image.open(f'{D}/{name}.{alpha}.png').convert('L').resize(c.size)
    c.putalpha(a)
    return c


def grow(mask, seed):
    """the part of the mask connected to the seed (at a quarter of the size)"""
    cur = np.zeros_like(mask); cur[seed] = True; cur &= mask
    while True:
        n = cur.copy()
        n[1:] |= cur[:-1]; n[:-1] |= cur[1:]; n[:, 1:] |= cur[:, :-1]; n[:, :-1] |= cur[:, 1:]
        n &= mask
        if n.sum() == cur.sum(): return n
        cur = n


def piece(im, box, thin=0):
    """cut one leaf / twig: its box in shares of the sheet, the connected part round the middle, stray slivers opened away"""
    w, h = im.size
    p = im.crop([int(box[0] * w), int(box[1] * h), int(box[2] * w), int(box[3] * h)])
    a = np.asarray(p.getchannel('A'))
    sm = p.getchannel('A').resize((max(8, p.width // 4), max(8, p.height // 4)), Image.BOX)
    if thin:
        sm = sm.filter(ImageFilter.MinFilter(thin)).filter(ImageFilter.MaxFilter(thin))
    m = np.asarray(sm) > 100
    ys, xs = np.nonzero(m)
    c = np.argmin((ys - m.shape[0] / 2) ** 2 + (xs - m.shape[1] / 2) ** 2)
    g = Image.fromarray((grow(m, (ys[c], xs[c])) * 255).astype('uint8')).filter(ImageFilter.MaxFilter(5)).resize(p.size, Image.BILINEAR)
    p.putalpha(Image.fromarray(np.minimum(a, np.asarray(g))))
    return p.crop(p.getbbox())


isl = sheet('island_tree_01', 'leaves_diff', 'leaves_alpha')
shr = sheet('shrub_03', 'Diffuse', 'Alpha')
fir = sheet('fir_tree_01', 'twig_diff', 'twig_alpha')
U = 386.0
big = [piece(isl, [x / U for x in b], 7) for b in ([5, 6, 60, 152], [62, 6, 134, 152], [264, 6, 320, 160], [4, 240, 74, 376], [80, 220, 142, 384])]
rnd = [piece(shr, [x / U for x in b], 9) for b in ([118, 42, 200, 142], [8, 116, 124, 256], [174, 142, 232, 216], [180, 230, 294, 364])]
twg = [piece(fir, [x / U for x in b]) for b in ([116, 153, 252, 302], [243, 173, 374, 322], [250, 12, 364, 146], [70, 12, 170, 122])]


def sharpen_hue(p, sat, k):
    """toward the piece's own mean hue (one yellow leaf would read as a stain on a thousand sprays), and a value factor"""
    a = np.asarray(p).astype(np.float32) / 255
    c = lin(a[..., :3]); L = c @ np.array([.2126, .7152, .0722]); m = a[..., 3] > .5
    mean = c[m].mean(0); ml = mean @ np.array([.2126, .7152, .0722])
    c = (c * sat + (L / ml)[..., None] * mean * (1 - sat)) * k
    a[..., :3] = srgb(np.clip(c, 0, 1))
    return Image.fromarray((a * 255).astype('uint8'), 'RGBA')


def put(tile, p, x, y, ang, length, width, k):
    """lay a piece with its foot at (x, y), pointing along `ang` (0 = right, y down)"""
    L, W = max(4, int(length)), max(3, int(width))
    q = sharpen_hue(p.resize((W, L), Image.LANCZOS), .55, k)
    S = int(2.4 * max(L, W)) + 4
    c = Image.new('RGBA', (S, S)); c.paste(q, (S // 2 - W // 2, S // 2 - L))   # foot at the centre, pointing up
    c = c.rotate(-(np.degrees(ang) + 90), Image.BICUBIC)
    # a soft shadow on what lies beneath
    sh = c.getchannel('A').filter(ImageFilter.GaussianBlur(5)).point(lambda v: int(v * .45))
    at = (int(x) - S // 2, int(y) - S // 2)
    base = tile.getchannel('A')
    dark = Image.new('L', tile.size, 0); dark.paste(sh, (at[0] + 3, at[1] + 5))
    rgb = Image.composite(Image.new('RGB', tile.size, (12, 16, 6)), tile.convert('RGB'), dark)
    tile.paste(rgb); tile.putalpha(base)
    tile.alpha_composite(c, (max(0, at[0]), max(0, at[1])), (max(0, -at[0]), max(0, -at[1])))


def path(x0, y0, ln, bend, n=10, a0=None):
    a0 = -np.pi / 2 + (rng.random() - .5) * .25 if a0 is None else a0
    P = [(x0, y0)]
    for i in range(1, n + 1):
        a = a0 + bend * (i / n) ** 2
        P.append((P[-1][0] + np.cos(a) * ln / n, P[-1][1] + np.sin(a) * ln / n))
    return P


def at(P, t):
    f = min(len(P) - 1.001, t * (len(P) - 1)); i = int(f); u = f - i
    a, b = P[i], P[i + 1]
    return a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, np.arctan2(b[1] - a[1], b[0] - a[0])


def twig(tile, P, w0, w1, col):
    d = ImageDraw.Draw(tile)
    for i in range(len(P) - 1):
        w = w0 + (w1 - w0) * i / max(1, len(P) - 2)
        for off, k in ((0, .7), (-.18, 1.15)):
            c = tuple(int(min(255, v * k)) for v in col) + (255,)
            d.line([(P[i][0] + off * w, P[i][1]), (P[i + 1][0] + off * w, P[i + 1][1])], fill=c, width=max(1, int(round(w * (1 if k < 1 else .4)))))


def side(P, t, s, ang, ln, bend, n=5):
    x, y, a = at(P, t)
    Q = [(x, y)]
    for k in range(1, n + 1):
        aa = a + s * ang - s * bend * k
        Q.append((Q[-1][0] + np.cos(aa) * ln / n, Q[-1][1] + np.sin(aa) * ln / n))
    return Q


def spray(small):
    """a leafy bough as wide as its tile: side twigs to both edges and twigs on them, many leaves of a natural size (a card is about 1.3 m:
    9-14 cm), so that a crown is full with the cards it has (before 2027-01-02: one strip of few leaves as long as an arm)"""
    tile = Image.new('RGBA', (T, T))
    main = path(T / 2, T - PAD - 2 * K, T * .86, (rng.random() - .5) * .3)
    bark = (74, 58, 40)
    tw = [(main, 0)]
    n = 7
    for i in range(n):
        t = .1 + i / n * .8 + rng.random() * .04; s = 1 if i % 2 == 0 else -1
        # longest a third of the way along and running out to a point, every twig a tuft of its own: a round solid end reads as a paddle from afar
        reach = T * .5 * (1 - t) ** .75 * (.62 + 1.3 * min(t, .3)) * (.8 + rng.random() * .36)
        q = side(main, t, s, 1.02 - .3 * t + rng.random() * .2, reach, .05)
        tw.append((q, 1))
        for j in range(3):
            tw.append((side(q, .3 + j * .24 + rng.random() * .06, s * (1 if j % 2 else -1), .6 + rng.random() * .3, reach * (.34 - .07 * j), .05, 4), 2))
    for P, d in tw: twig(tile, P, (3.0, 1.7, 1.1)[d] * K, (1.0, .7, .6)[d] * K, bark)
    src = rnd if small else big
    todo = []
    for P, d in tw:
        cnt = ((17, 9, 5) if small else (15, 7, 4))[d]
        for i in range(cnt):
            t = (.22 if d == 0 else .2) + i / cnt * (.78 if d == 0 else .8)
            x, y, a = at(P, min(1, t)); s = 1 if i % 2 == 0 else -1
            ln = (13 + rng.random() * 6 if small else 20 + rng.random() * 10) * K
            todo.append((t + rng.random() * .5 - .25 * d, x, y, a + s * (.65 + rng.random() * .55), ln, .52 + .58 * t))
        x, y, a = at(P, 1); todo.append((2 - .3 * d, x, y, a + (rng.random() - .5) * .3, (16 if small else 25) * K, 1.14))
    for _, x, y, a, ln, k in sorted(todo, key=lambda q: q[0]):
        p = src[rng.integers(len(src))]
        put(tile, p, x, y, a, ln, ln * (.84 if small else .44) * (.85 + rng.random() * .3), k * (.86 + rng.random() * .28))
    return tile


def needles():
    tile = Image.new('RGBA', (T, T))
    main = path(T / 2, T - PAD - 2 * K, T * .86, (rng.random() - .5) * .35, 12)
    twig(tile, main, 3.2 * K, 1.0 * K, (84, 66, 46))
    todo = []
    for i in range(9):
        t = .06 + i / 9 * .8; s = 1 if i % 2 == 0 else -1
        x, y, a = at(main, t)
        todo.append((t, x, y, a + s * (.8 + rng.random() * .2), T * .37 * (1 - t * .7) * (.9 + rng.random() * .25)))
    for i in range(13):
        t = .05 + i / 13 * .78; s = 1 if i % 2 else -1
        x, y, a = at(main, t)
        todo.append((t - .2, x, y, a + s * (.45 + rng.random() * .3), T * .2 * (1 - t * .5)))
    x, y, a = at(main, .8); todo.append((3, x, y, a, T * .2))
    for t, x, y, a, ln in sorted(todo, key=lambda q: q[0]):
        p = twg[rng.integers(len(twg))]
        put(tile, p, x, y, a, ln, ln * p.width / p.height * .95, .85 + .3 * rng.random())
    return tile


def frond():
    tile = Image.new('RGBA', (T, T))
    main = path(T / 2, T - PAD - 2 * K, T * .9, (rng.random() - .5) * .3, 12)
    n = 24
    for i in range(n):
        t = .06 + i / n * .92; x, y, a = at(main, t)
        for s in (1, -1):
            ln = T * .37 * np.sin(np.pi * (.2 + t * .75)) * (.85 + rng.random() * .25)
            p = big[rng.integers(len(big))]
            put(tile, p, x, y, a + s * (.9 - t * .35 + rng.random() * .12), ln, 4.3 * K * (.85 + .3 * rng.random()), .85 + .3 * rng.random())
    twig(tile, main, 3.8 * K, 1.2 * K, (150, 132, 84))
    return tile


# the painted tiles' mean colours (linear), which every species' tint is relative to
MEAN = {'spray': (.058, .150, .021), 'small': (.093, .184, .030), 'needles': (.033, .110, .037), 'frond': (.095, .205, .030)}


def finish(tile, mean, gap=.5):
    a = np.asarray(tile).astype(np.float32) / 255
    c, al = lin(a[..., :3]), a[..., 3]
    al[:PAD] = 0; al[-PAD:] = 0; al[:, :PAD] = 0; al[:, -PAD:] = 0
    w = al[..., None]
    c = c * (np.array(mean) / ((c * w).sum((0, 1)) / w.sum()))
    # the colour runs on under the clear parts, or the mips would mix black into every edge
    col, wt = c * w, w.copy()
    fill, have = col.copy(), wt.copy()
    for s in (2, 4, 8, 16, 32, 64, 128):
        h = T // s
        q = col.reshape(h, s, h, s, 3).mean((1, 3)); v = wt.reshape(h, s, h, s, 1).mean((1, 3))
        q = np.repeat(np.repeat(q, s, 0), s, 1); v = np.repeat(np.repeat(v, s, 0), s, 1)
        need = np.clip(1 - have, 0, 1) * (v > .002)
        fill += need * q / np.maximum(v, 1e-4); have += need
    c = np.where(have > .01, fill / np.maximum(have, .01), np.array(mean))
    # at half its light: the gaps of a spray are shade, and the painted atlas' mips darken the same way
    c = c * (gap + (1 - gap) * np.clip(al[..., None] * 1.3, 0, 1))
    print('coverage', round(float((al > .45).mean()), 3))
    return np.concatenate([srgb(np.clip(c, 0, 1)), al[..., None]], -1)


def kept(f):
    """needles and frond as they were: their own seed"""
    global rng
    rng = np.random.default_rng(77)
    return f()


tiles = [finish(spray(False), MEAN['spray']), finish(spray(True), MEAN['small']), finish(kept(needles), MEAN['needles']), finish(frond(), MEAN['frond'], .2)]
im = np.concatenate([np.concatenate(tiles[:2], 1), np.concatenate(tiles[2:], 1)], 0)
im = im[::-1]   # v = 0 is the first row in memory
Image.fromarray((im * 255 + .5).astype('uint8'), 'RGBA').save(OUT)
