# tree foliage atlases (1024 x 1024 RGBA: bark strip x 0..255, two boughs or four fronds right of it) + a bark normal strip (256 x 1024)
import glob, math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage as ndi
D = os.environ.get('TREES_DL', 'dl')  # the Poly Haven 1K downloads, one folder per asset (names and links: CREDITS.md)
OUT = sys.argv[1] if len(sys.argv) > 1 else 'atlas'; os.makedirs(OUT, exist_ok=True)
SS = 2
def lin(c): c = np.asarray(c, np.float32); return np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
def srgb(c): c = np.clip(c, 0, 1); return np.where(c <= .0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - .055)
def load(a, sfx):
    f = [g for g in glob.glob(f'{D}/{a}/*') if sfx in os.path.basename(g)][0]; im = Image.open(f)
    x = np.asarray(im).astype(np.float32); x = x / (65535. if x.max() > 255 else 255.)
    return x[..., 0] if (sfx.startswith('alpha') or '_alpha' in sfx) and x.ndim == 3 else x[..., :3] if x.ndim == 3 else x
def dilate_rgb(rgb, a, n=24):
    m = a > .5; i = ndi.distance_transform_edt(~m, return_distances=False, return_indices=True); return rgb[i[0], i[1]]
def sprites(asset, box=None, minarea=1500, thr=.5, k=None):
    al, di = load(asset, '_alpha'), load(asset, '_diff'); al = np.where(al > thr, al, 0)
    lab, n = ndi.label(al > 0); out = []
    for i, s in enumerate(ndi.find_objects(lab)):
        m = lab[s] == i + 1
        if m.sum() < minarea: continue
        y0, x0 = s[0].start, s[1].start
        if box and not (box[0] <= x0 and s[1].stop <= box[2] and box[1] <= y0 and s[0].stop <= box[3]): continue
        a = np.where(m, al[s], 0); out.append((a, dilate_rgb(di[s], a), (x0, y0, s[1].stop, s[0].stop)))
    return out
class Sprite:
    """image with its base at `b` (px) and its tip at `t`"""
    def __init__(s, a, rgb, b, t): 
        s.im = Image.fromarray((np.dstack([rgb, a]) * 255).astype(np.uint8), 'RGBA'); s.b = b; s.t = t; s.L = math.dist(b, t); s.ang = math.atan2(t[1] - b[1], t[0] - b[0])
class Canvas:
    def __init__(s, w, h): s.w, s.h = w * SS, h * SS; s.rgb = np.zeros((s.h, s.w, 3), np.float32); s.a = np.zeros((s.h, s.w), np.float32)
    def put(s, sp, x, y, ang, L, mul=(1, 1, 1), widen=1.0, flip=False):
        x, y, L = x * SS, y * SS, L * SS; k = L / sp.L; f = -1 if flip else 1
        # the transformed corners bound the work area
        W0, H0 = sp.im.size; c0, s0 = math.cos(-sp.ang), math.sin(-sp.ang); c1, s1 = math.cos(ang), math.sin(ang); X = []; Y = []
        for qx, qy in ((0, 0), (W0, 0), (0, H0), (W0, H0)):
            du, dv = qx - sp.b[0], qy - sp.b[1]; u, v = (du * c0 - dv * s0) * k, (du * s0 + dv * c0) * k * widen * f; X.append(x + u * c1 - v * s1); Y.append(y + u * s1 + v * c1)
        x0, y0 = max(0, int(min(X)) - 3), max(0, int(min(Y)) - 3); x1, y1 = min(s.w, int(max(X)) + 4), min(s.h, int(max(Y)) + 4)
        if x1 <= x0 or y1 <= y0: return
        ca, sa = math.cos(-ang), math.sin(-ang); cb, sb = math.cos(sp.ang), math.sin(sp.ang)
        # out px -> along / across the sprite axis -> source px
        def m(px, py): u, v = (px * ca - py * sa) / k, (px * sa + py * ca) / k / widen * f; return u * cb - v * sb, u * sb + v * cb
        o = m(x0 - x, y0 - y); ex = m(1, 0); ey = m(0, 1)
        q = sp.im.transform((x1 - x0, y1 - y0), Image.AFFINE, (ex[0], ey[0], sp.b[0] + o[0], ex[1], ey[1], sp.b[1] + o[1]), Image.BICUBIC)
        q = np.asarray(q).astype(np.float32) / 255; a = q[..., 3:4]; S = np.s_[y0:y1, x0:x1]
        # a soft contact shade under every leaf onto what lies behind it
        sh = ndi.uniform_filter(ndi.uniform_filter(a[..., 0], 7), 7)[..., None] * .38
        s.rgb[S] = (s.rgb[S] * (1 - sh * (1 - a))) * (1 - a) + srgb(lin(q[..., :3]) * np.asarray(mul, np.float32)) * a
        s.a[S] = np.maximum(s.a[S], a[..., 0])
    def twig(s, pts, w0, w1, col):
        n = len(pts) - 1; im = Image.new('L', (s.w, s.h)); d = ImageDraw.Draw(im)
        for i in range(n):
            w = (w0 + (w1 - w0) * i / n) * SS; d.line([(pts[i][0] * SS, pts[i][1] * SS), (pts[i + 1][0] * SS, pts[i + 1][1] * SS)], fill=255, width=max(1, int(w)))
        a = np.asarray(im.filter(ImageFilter.GaussianBlur(.6 * SS))).astype(np.float32)[..., None] / 255
        shade = np.asarray(col, np.float32); s.rgb = s.rgb * (1 - a) + shade * a; s.a = np.maximum(s.a, a[..., 0])
    def done(s):
        im = np.dstack([s.rgb, s.a]); im = im.reshape(s.h // SS, SS, s.w // SS, SS, 4); w = im[..., 3:4] + 1e-4
        rgb = (im[..., :3] * w).sum((1, 3)) / w.sum((1, 3)); return rgb, im[..., 3].mean((1, 3))
def curve(x0, y0, ang, L, bend, n=14):
    p = [(x0, y0)]; 
    for i in range(n): ang += bend / n; p.append((p[-1][0] + math.cos(ang) * L / n, p[-1][1] + math.sin(ang) * L / n))
    return p
def at(p, t): i = min(len(p) - 2, int(t * (len(p) - 1))); f = t * (len(p) - 1) - i; a, b = p[i], p[i + 1]; return a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, math.atan2(b[1] - a[1], b[0] - a[0])
def meancol(rgb, a): m = a > .5; return lin(rgb[m]).mean(0)
def grade(rgb, a, target, keep=.75):
    """move the leaves' linear mean to `target`, keeping `keep` of the hue variation"""
    L = lin(rgb); mu = meancol(rgb, a); g = L * (np.asarray(target) / mu); y = g @ np.array([.2126, .7152, .0722], np.float32); ty = np.asarray(target) / np.dot(target, [.2126, .7152, .0722])
    return srgb(g * keep + y[..., None] * ty * (1 - keep))
def crisp(rgb, a, k=.8, s=16):
    """leaf-against-leaf contrast (each texel against its neighbourhood): the shade inside a bough reads at 5 m, where the scan's own is a flat green"""
    L = lin(rgb); y = L @ np.array([.2126, .7152, .0722], np.float32) + 1e-4; m = (a > .5).astype(np.float32); lo = ndi.gaussian_filter(y * m, s) / np.maximum(1e-3, ndi.gaussian_filter(m, s)); return srgb(L * np.clip((ndi.gaussian_filter(y, .7) / np.maximum(lo, 1e-4)) ** k, .3, 2.1)[..., None])
def up(a, rgb): h, w = a.shape; c = np.nonzero(a[-max(3, h // 30):].max(0) > .3)[0]; t = np.nonzero(a[:max(3, h // 30)].max(0) > .3)[0]; return Sprite(a, rgb, (c.mean() if len(c) else w / 2, h - 1), (t.mean() if len(t) else w / 2, 0))

def bough(rng, leaf, W=768, H=512, twigs=9, spread=.95, llen=(.16, .24), nl=9, wood=(.23, .17, .12), droop=.0, tone=.16, layers=2, taper=.55, leafang=.9, deep=.4):
    c = Canvas(W, H); main = curve(4, H / 2, rng.uniform(-.06, .06), W * (.97 - llen[1]), rng.uniform(-.15, .15) + droop)
    for lay in range(layers):
        dark = deep + (1 - deep) * ((lay + 1) / layers) ** 1.4
        tw = []
        for i in range(twigs):
            t = .06 + .9 * (i + rng.uniform(0, .6)) / twigs; x, y, a = at(main, t); sd = 1 if (i + lay) % 2 else -1
            Lt = H * .56 * (1 - taper * t) * (.55 + .45 * min(1, t * 4)) * rng.uniform(.85, 1.1); tw.append(curve(x, y, a + sd * spread * rng.uniform(.75, 1.15) * (1 - .35 * t), Lt, -sd * rng.uniform(.15, .5)))
        tw.append(main)
        for p in tw: c.twig(p, 5 if p is main else 3, 1.5, np.array(wood) * dark)
        jobs = []
        for p in tw:
            n = nl if p is not main else int(nl * 1.3)
            for j in range(n):
                t = (.12 if p is not main else .3) + (.88 if p is not main else .7) * (j + rng.uniform(0, .7)) / n; x, y, a = at(p, min(t, 1)); sd = 1 if j % 2 else -1
                jobs.append((x, y, a + sd * leafang * rng.uniform(.6, 1.15) * (1.05 - .6 * t), W * rng.uniform(*llen) * (1.05 - .3 * t)))
            x, y, a = at(p, 1); jobs.append((x, y, a, W * llen[1] * .9))
        rng.shuffle(jobs)
        for (x, y, a, L) in jobs:
            v = dark * (1 + rng.uniform(-tone, tone)); h = rng.uniform(-.07, .07); c.put(leaf[rng.integers(len(leaf))], x, y, a, L, (v * (1 + h), v, v * (1 - h)), rng.uniform(.85, 1.1), rng.random() < .5)
    return c.done()
def frond(rng, blades, W=768, H=256, n=46, dead=0):
    c = Canvas(W, H); sag = rng.uniform(-.05, .05); r = curve(2, H / 2, -sag / 2, W * .93, sag)
    for lay in (0, 1):
        dk = (.62, 1.)[lay]
        for i in range(n):
            t = .07 + .93 * i / (n - 1); x, y, a = at(r, min(1, t))
            for sd in (-1, 1):
                if rng.random() < .04 + dead * .25: continue
                L = H * .56 * min(1, .35 + t * 3.2) * (1 - .62 * max(0, t - .45) / .55) * rng.uniform(.88, 1.06)
                v = dk * rng.uniform(.8, 1.18); c.put(blades[rng.integers(len(blades))], x, y, a + sd * (1.12 - .62 * t + rng.uniform(-.1, .1)), L, (v * (1 + dead * .8), v * (1 + dead * .1), v * (1 - dead * .3)), rng.uniform(1.0, 1.5) * (1.5 if t > .9 else 1), sd < 0)
    c.twig(r, 6, 2, (.42, .40, .2)); return c.done()

def bark(asset, W=256, H=1024, crop=(0, 0, 1024, 1024), target=None, white=0, keep=1.0):
    """a wrap-tiled W x H strip of a 1K bark scan + its normal strip"""
    di, no = load(asset, '_diff'), load(asset, '_nor_gl')
    def fit(x):
        x = x[crop[1]:crop[3], crop[0]:crop[2]]; h, w = x.shape[:2]; im = [np.asarray(Image.fromarray((np.clip(x[..., k], 0, 1) * 65535).astype(np.uint16).astype(np.int32), 'I').convert('F').resize((W + 40, H + 80), Image.LANCZOS)) / 65535 for k in range(3)]; x = np.dstack(im)
        f = np.linspace(0, 1, 40)[None, :, None]; x[:, :40] = x[:, :40] * f + x[:, W:W + 40] * (1 - f); x = x[:, :W]
        f = np.linspace(0, 1, 80)[:, None, None]; x[:80] = x[:80] * f + x[H:H + 80] * (1 - f); return x[:H]
    d, n = fit(di), fit(no); L = lin(d); lo = ndi.gaussian_filter(L, (90, 60, 0), mode='wrap'); L = L / (lo / lo.mean((0, 1))) ** .7    # flatten the scan's big light / moss patches (they would tile)
    if target is not None: 
        g = L @ np.array([.2126, .7152, .0722], np.float32); m = L.mean((0, 1)); L = (L / m * keep + (g / g.mean())[..., None] * (1 - keep)) * np.asarray(target)
    return srgb(L), n
def birchbark(rng, W=256, H=1024):
    d, n = bark('sakura_bark', W, H, target=(.5, .47, .41), keep=.25); L = lin(d); L = .5 * L.mean((0, 1)) + .62 * (L - .18 * L.mean((0, 1)))
    # lenticels and the black branch scars of a silver birch, wrapped
    m = np.zeros((H * 2, W * 2), np.float32)
    def mark(cx, cy, rx, ry, k, tri=0):
        ys = np.arange(int(cy - ry * 2) - 2, int(cy + ry * 2) + 3); xs = np.arange(int(cx - rx * 1.3) - 2, int(cx + rx * 1.3) + 3); X, Y = np.meshgrid(xs, ys); wob = 5 * np.sin(X * .09 + cy) + 3 * np.sin(X * .23 + cx); u, v = (X - cx) / rx, (Y - cy + wob * (ry > 5) - tri * (rx * .5 - np.abs(X - cx) * .35)) / (ry * (1 + .4 * np.sin(X * .17 + cx)))
        r = u * u + v * v + .35 * np.sin(X * .31 + cy) * np.sin(Y * .47 + cx); q = np.clip((1.05 - r) * 3, 0, 1) * k; np.maximum.at(m, (ys[:, None] % (H * 2), xs[None] % (W * 2)), q)
    for i in range(150): mark(rng.uniform(0, W * 2), rng.uniform(0, H * 2), rng.uniform(8, 46), rng.uniform(1.4, 3.6), rng.uniform(.3, .85))
    for i in range(9): mark(rng.uniform(0, W * 2), (i + rng.uniform(.1, .9)) * H * 2 / 9, rng.uniform(30, 62), rng.uniform(8, 17), .93, .5)
    for i in range(26): mark(rng.uniform(0, W * 2), rng.uniform(0, H * 2), rng.uniform(6, 22), rng.uniform(4, 11), .85)
    m = m.reshape(H, 2, W, 2).mean((1, 3)); L = L * (1 - m[..., None]) + np.array([.028, .025, .022]) * m[..., None]
    gy, gx = np.gradient(ndi.gaussian_filter(m, 1.2, mode='wrap')); n = n.copy(); n[..., 0] += gx * .9; n[..., 1] -= gy * .9; return srgb(L), np.clip(n, 0, 1)

def save(name, bk, nor, parts):
    A = np.zeros((1024, 1024, 4), np.float32); A[:, :256, :3] = bk; A[:, :256, 3] = 1
    for (rgb, a), y in parts:
        h, w = a.shape; a = a.copy(); e = 3; a[:e] = 0; a[-e:] = 0; a[:, -e:] = 0; a[:, :e] = 0; rgb = dilate_rgb(rgb, a); A[y:y + h, 256:256 + w, :3] = rgb; A[y:y + h, 256:256 + w, 3] = a; print(name, 'cover %.2f' % (a > .5).mean(), 'mean lin', np.round(meancol(rgb, a), 3))
    im = Image.fromarray((np.clip(A, 0, 1) * 255 + .5).astype(np.uint8), 'RGBA'); im.save(f'{OUT}/{name}.png'); im.save(f'{OUT}/{name}.webp', quality=82, alpha_quality=90, method=6, exact=True)
    n = Image.fromarray((np.clip(nor, 0, 1) * 255 + .5).astype(np.uint8), 'RGB'); n.save(f'{OUT}/{name}_n.webp', quality=84, method=6); n.save(f'{OUT}/{name}_n.png')
    print('   ', [os.path.getsize(f'{OUT}/{name}{s}.webp') // 1024 for s in ('', '_n')], 'KB')

if __name__ == '__main__':
    want = sys.argv[2].split(',') if len(sys.argv) > 2 else ['tree', 'pine', 'birch', 'palm', 'bush']
    for k in want:
        rng = np.random.default_rng({'tree': 11, 'pine': 12, 'birch': 13, 'palm': 14, 'bush': 15}[k])
        if k == 'tree':
            S = sprites('jacaranda_tree', minarea=20000); fr = []
            for a, rgb, b in S:
                h, w = a.shape; print('frond', b); left = b[0] < 220 and b[2] > 900; yb = lambda xs: float(np.nonzero(a[:, xs].max(1) > .4)[0].mean())
                if left: fr.append(Sprite(a, rgb, (0, yb(np.s_[:12])), (w - 1, h * .5)))
                elif b[2] > 1000: fr.append(Sprite(a, rgb, (w - 1, yb(np.s_[-12:])), (0, h * .45)))
            P = [bough(rng, fr, twigs=8, nl=5, llen=(.17, .26), spread=.95, layers=3, tone=.3, deep=.22) for _ in range(2)]; T = (.098, .134, .036); bk, nr = bark('bark_brown_02', crop=(230, 0, 520, 1024), target=(.19, .135, .092), keep=.35)
        elif k == 'pine':
            S = [up(a, r) for a, r, b in sprites('fir_tree_01', box=(170, 0, 1000, 880), minarea=6000)]; print(len(S))
            P = [bough(rng, S, twigs=11, nl=6, llen=(.17, .26), spread=.8, layers=2, wood=(.2, .15, .11), tone=.18, leafang=.75, taper=.72) for _ in range(2)]; T = (.052, .088, .034); bk, nr = bark('pine_bark', crop=(0, 0, 512, 1024), target=(.15, .1, .07), keep=.5)
        elif k == 'birch':
            S = [up(a, grade(r, a, (.1, .15, .036), .45)) for a, r, b in sprites('shrub_03', box=(0, 0, 610, 960), minarea=6000)]; print(len(S))
            P = [bough(rng, S, twigs=11, nl=12, llen=(.07, .105), spread=.85, layers=3, wood=(.2, .15, .12), tone=.2, leafang=1.0, deep=.3) for _ in range(2)]; T = (.095, .148, .036); bk, nr = birchbark(rng)
        elif k == 'bush':
            S = [up(a, r) for a, r, b in sprites('shrub_04', box=(0, 0, 720, 1024), minarea=5000)] + [up(a, r) for a, r, b in sprites('island_tree_01', minarea=9000)]; print(len(S))
            P = [bough(rng, S, twigs=9, nl=9, llen=(.11, .16), spread=.95, layers=3, tone=.26, deep=.3) for _ in range(2)]; T = (.088, .134, .042); bk, nr = bark('bark_brown_02', crop=(230, 0, 520, 1024), target=(.15, .11, .08), keep=.35)
        else:
            S = [s for s in (up(a, r) for a, r, b in sprites('grass_medium_02', minarea=6000) if (b[3] - b[1]) > 850 and (b[2] - b[0]) < 140)]; print(len(S))
            P = [frond(rng, S) for _ in range(3)] + [frond(rng, S, dead=1)]; T = (.082, .13, .036); bk, nr = bark('palm_tree_bark', crop=(512, 0, 1024, 1024), target=(.27, .215, .155), keep=.6)
        H = P[0][1].shape[0]; out = []
        for i, (rgb, a) in enumerate(P):
            tt = np.asarray(T) if not (k == 'palm' and i == 3) else np.array([.2, .135, .06]); out.append(((grade(crisp(rgb, a) if k != 'palm' else rgb, a, tt), a), i * H))
        save(k, bk, nr, out)
