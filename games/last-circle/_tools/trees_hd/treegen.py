# light tree models built on the ORIGINAL prop's own trunk line and crown surface (same height, crown size, trunk): LOD0 / 1 / 2 per kind -> <kind>_hd.glb
import json, struct, sys, math, os
import numpy as np
P = os.environ.get('LC_PROPS', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', 'assets', 'props')); OUT = sys.argv[1] if len(sys.argv) > 1 else 'out'; os.makedirs(OUT, exist_ok=True)
BASEH = dict(tree=6.5, pine=8, birch=7, palm=7, bush=1.4)
rotm = lambda q: np.array([[1 - 2 * (q[1] ** 2 + q[2] ** 2), 2 * (q[0] * q[1] - q[2] * q[3]), 2 * (q[0] * q[2] + q[1] * q[3])], [2 * (q[0] * q[1] + q[2] * q[3]), 1 - 2 * (q[0] ** 2 + q[2] ** 2), 2 * (q[1] * q[2] - q[0] * q[3])], [2 * (q[0] * q[2] - q[1] * q[3]), 2 * (q[1] * q[2] + q[0] * q[3]), 1 - 2 * (q[0] ** 2 + q[1] ** 2)]])
def readglb(f):
    b = open(f, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; j = json.loads(b[20:20 + n]); B = b[28 + n:]
    def acc(i):
        a = j['accessors'][i]; v = j['bufferViews'][a['bufferView']]; o = v.get('byteOffset', 0) + a.get('byteOffset', 0); dt = {5126: '<f4', 5125: '<u4', 5123: '<u2', 5121: 'u1', 5120: 'i1'}[a['componentType']]; c = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[a['type']]
        st = v.get('byteStride', 0); it = np.dtype(dt).itemsize * c
        if st and st != it: return np.stack([np.frombuffer(B, dt, c, o + k * st) for k in range(a['count'])])
        return np.frombuffer(B, dt, a['count'] * c, o).reshape(-1, c)
    return j, acc
def original(kind):
    """[(material name, vertices in metres (y up, base at y = 0, the prop's anchor at x = z = 0), triangles)]"""
    j, acc = readglb(f'{P}/{kind}.glb'); nd = j['nodes'][1]; R = rotm(nd['rotation']) * np.asarray(nd['scale'])[None]; out = []
    for p in j['meshes'][nd['mesh']]['primitives']: out.append([j['materials'][p['material']]['name'], acc(p['attributes']['POSITION']) @ R.T, acc(p['indices']).reshape(-1, 3).astype(int)])
    V = np.vstack([o[1] for o in out]); mn, mx = V.min(0), V.max(0); n = BASEH[kind] / ((mx - mn).max() if kind == 'bush' else (mx - mn)[1])
    for o in out: o[1] = o[1] * n; o[1][:, 1] -= mn[1] * n
    return out
def join(ms): 
    V, T, k = [], [], 0
    for _, v, t in ms: V.append(v); T.append(t + k); k += len(v)
    return np.vstack(V), np.vstack(T)
def comps(V, T):
    q, inv = np.unique(np.round(V, 3), axis=0, return_inverse=True); inv = inv.ravel(); par = np.arange(len(q))
    def f(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    for t in T: a, b, c = (f(inv[x]) for x in t); par[b] = a; par[f(c)] = f(a)
    r = np.array([f(inv[t[0]]) for t in T]); return [T[r == k] for k in np.unique(r)]
def split(kind):
    o = original(kind)
    if kind == 'palm':
        V, T = join(o); C = comps(V, T); tr, fo = [], []
        for c in C: v = V[c.ravel()]; (tr if v[:, 1].min() < 4.2 and np.hypot(*(v - v.mean(0))[:, [0, 2]].T).max() < 1.0 and v[:, 1].max() < 6 else fo).append(c)
        return (V, np.vstack(tr)), (V, np.vstack(fo))
    if kind == 'bush': return None, join(o)
    w = [m for m in o if m[0] in ('Wood', 'White', 'Black')]; g = [m for m in o if 'reen' in m[0]]; return join(w), join(g)
def slicer(V, T, h):
    A = V[T]; y = A[:, :, 1] - h; s = []
    for a, b in ((0, 1), (1, 2), (2, 0)): m = (y[:, a] > 0) != (y[:, b] > 0); f = (y[m, a] / (y[m, a] - y[m, b]))[:, None]; s.append(A[m, a] + (A[m, b] - A[m, a]) * f)
    return np.vstack(s)
def centreline(V, T, top, step=.2):
    c = None; out = []
    for h in np.arange(.02, top, step):
        s = slicer(V, T, h)
        if len(s) < 3: break
        s = s[:, [0, 2]]
        if c is not None:
            d = np.hypot(*(s - c).T); s2 = s[d < max(.25, out[-1][3] * 1.5)]; s = s2 if len(s2) >= 3 else s
        a = np.arctan2(*(s - s.mean(0)).T); lo, hi = s.min(0), s.max(0); cc = (lo + hi) / 2 if c is None or len(out) < 2 else .5 * (lo + hi) / 2 + .5 * s.mean(0); r = np.hypot(*(s - cc).T).mean()
        if out and r > out[-1][3] * 1.6 and h > 1: break
        c = cc; out.append((c[0], h, c[1], r))
    return np.array(out)
def rayhit(o, d, A):   # rays (n,3) vs triangles (m,3,3): distance to the FARTHEST and nearest hit
    e1, e2 = A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]; far = np.zeros(len(o)); near = np.full(len(o), 1e9)
    for i in range(len(o)):
        p = np.cross(d[i], e2); det = (e1 * p).sum(1); ok = np.abs(det) > 1e-12; iv = np.where(ok, 1 / np.where(ok, det, 1), 0); s = o[i] - A[:, 0]; u = (s * p).sum(1) * iv; q = np.cross(s, e1); v = (d[i] * q).sum(1) * iv; t = (e2 * q).sum(1) * iv
        h = t[ok & (u >= -1e-6) & (v >= -1e-6) & (u + v <= 1 + 1e-6) & (t > 1e-4)]
        if len(h): far[i] = h.max(); near[i] = h.min()
    return far, near
unit = lambda v: v / np.maximum(1e-9, np.linalg.norm(v, axis=-1, keepdims=True))
UP = np.array([0, 1., 0])
class Mesh:
    def __init__(s): s.v, s.n, s.uv, s.c, s.t, s.k = [], [], [], [], [], 0
    def add(s, v, n, uv, c, t): v = np.asarray(v, float); s.v.append(v); s.n.append(np.asarray(n, float)); s.uv.append(np.asarray(uv, float)); s.c.append(np.broadcast_to(np.asarray(c, float), (len(v), 4))); s.t.append(np.asarray(t, int) + s.k); s.k += len(v)
    def out(s): return np.vstack(s.v), unit(np.vstack(s.n)), np.vstack(s.uv), np.vstack(s.c), np.vstack(s.t)
BU0, BU1 = .008, .242
def tube(M, pts, rad, sides, rep=1, tile=1.0, v0=0, ao=None, cap=True, rough=0, rng=None, phase=0):
    """a bark tube along pts; the strip repeats `rep` times round it"""
    pts = np.asarray(pts, float); n = len(pts); tg = np.gradient(pts, axis=0); tg = unit(tg); x = unit(np.cross(tg[0], [0, 0, 1.]) if abs(tg[0][2]) < .9 else np.cross(tg[0], [1., 0, 0])); ss = sides // rep; rad = np.asarray(rad, float) * (1 + .5 * (1 / math.cos(math.pi / sides) - 1) * 1.1); V, N, U = [], [], []; L = v0
    lob = rng.uniform(0, 6.28, 3) if rng is not None else (0, 0, 0)
    for i in range(n):
        if i: L += np.linalg.norm(pts[i] - pts[i - 1]) / tile
        x = unit(x - tg[i] * (x @ tg[i])); y = np.cross(tg[i], x)
        for r in range(rep):
            for k in range(ss + 1):
                a = 2 * math.pi * (r * ss + k) / sides; d = x * math.cos(a) + y * math.sin(a); f = 1 + rough * (.6 * math.sin(2 * a + lob[0] + i * .35) + .4 * math.sin(3 * a + lob[1] - i * .22)); V.append(pts[i] + d * rad[i] * f); N.append(d); U.append((BU0 + (BU1 - BU0) * k / ss, L))
    w = sides + rep; T = []
    for i in range(n - 1):
        for r in range(rep):
            for k in range(ss): a = i * w + r * (ss + 1) + k; b = a + 1; T += [(a, b, a + w), (b, b + w, a + w)]
    cl = np.zeros((len(V), 4)); cl[:, 0] = 1 if ao is None else np.repeat(ao, w); cl[:, 2] = phase; cl[:, 3] = 1; M.add(V, N, U, cl, np.array(T)[:, ::-1] if np.dot(np.cross(V[1] - V[0], V[w] - V[0]), N[0]) < 0 else T); return L
def smooth_line(cl, hs): return np.stack([np.interp(hs, cl[:, 1], cl[:, 0]), hs, np.interp(hs, cl[:, 1], cl[:, 2])], 1), np.interp(hs, cl[:, 1], cl[:, 3])
# bough cells in the atlas (u0, v0, u1, v1; image rows run down: v = row / 1024 with flipY off)
CELL2 = [(.256, .004, .996, .496), (.256, .504, .996, .996)]; FROND = [(.254, i / 4 + .004, .996, (i + 1) / 4 - .004) for i in range(4)]
def card(M, base, d, m, L, W, cell, nrm, ao, ph, fold=.22, quads=2, bend=0, trim=(0, 1, 1)):
    """one leaf card: a stem at `base` growing along d, facing m; quads 2 = folded on its midrib (4 triangles), 1 = flat (2)"""
    d = unit(d); m = unit(m - d * (m @ d)); s = np.cross(d, m); u0, v0, u1, v1 = cell; ut = u0 + (u1 - u0) * trim[0]; vc = (v0 + v1) / 2; base = base; tip = base + d * L - m * bend * L; e = s * W / 2; dn = -m * W * fold
    if quads == 2:
        V = [base, tip, base + e + dn, tip + e + dn, base - e + dn, tip - e + dn]; U = [(ut, vc), (u1, vc), (ut, v0), (u1, v0), (ut, v1), (u1, v1)]; T = [(0, 1, 2), (1, 3, 2), (0, 4, 1), (1, 4, 5)]; al = np.array([.82, 1, .9, 1, .9, 1])
    else:
        V = [base + e, tip + e, base - e, tip - e]; U = [(ut, v0), (u1, v0), (ut, v1), (u1, v1)]; T = [(0, 2, 1), (1, 2, 3)]; al = np.array([.86, 1, .86, 1])
    c = np.zeros((len(V), 4)); c[:, 0] = ao * al; c[:, 1] = 1; c[:, 2] = ph; M.add(V, nrm(np.array(V), m), U, c, T)
def sample(V, T, n, rng):
    A = V[T]; cr = np.cross(A[:, 1] - A[:, 0], A[:, 2] - A[:, 0]); ar = np.linalg.norm(cr, axis=1); i = rng.choice(len(T), n * 6, p=ar / ar.sum()); r = rng.random((n * 6, 2)); f = r.sum(1) > 1; r[f] = 1 - r[f]; a = A[i]; p = a[:, 0] + (a[:, 1] - a[:, 0]) * r[:, :1] + (a[:, 2] - a[:, 0]) * r[:, 1:]; return p, unit(cr[i])
def spread_pick(p, n, rng):   # farthest-point pick: an even cover
    k = [int(rng.integers(len(p)))]; d = np.linalg.norm(p - p[k[0]], axis=1)
    while len(k) < min(n, len(p)): j = int(d.argmax()); k.append(j); d = np.minimum(d, np.linalg.norm(p - p[j], axis=1))
    return np.array(k)
def shell(V, T, n, rng):
    """n even points of the crown's OUTSIDE (points buried in another blob dropped), with outward normals"""
    p, nn = sample(V, T, max(n, 300), rng); A = V[T]; c = V[np.unique(T)].mean(0)
    out = np.zeros(len(p), bool)
    for _ in range(5): d = unit(nn + .9 * rng.normal(size=p.shape) * .5); f, _n = rayhit(p + nn * .02, d, A); out |= f == 0
    p, nn = p[out], nn[out]; k = spread_pick(p, n, rng); return p[k], nn[k], c
def blob_core(M, V, T, k, nu, nv, cell, ao=(.34, .5), sq=1.0):
    """the opaque dark inside of a crown: a star surface at k x the crown's own radius"""
    A = V[T]; c = V[np.unique(T)]; c = (c.min(0) + c.max(0)) / 2; vs, ns, us, cs = [], [], [], []; u0, v0, u1, v1 = cell; u0, u1 = u0 + .42 * (u1 - u0), u0 + .74 * (u1 - u0); v0, v1 = v0 + .34 * (v1 - v0), v1 - .34 * (v1 - v0)
    dirs = [(math.cos(2 * math.pi * i / nu) * math.sin(math.pi * jj / nv), math.cos(math.pi * jj / nv), math.sin(2 * math.pi * i / nu) * math.sin(math.pi * jj / nv)) for jj in range(nv + 1) for i in range(nu + 1)]
    f, _ = rayhit(np.repeat(c[None], len(dirs), 0), np.array(dirs), A)
    for (d, r), idx in zip(zip(dirs, f), range(len(dirs))):
        jj, i = divmod(idx, nu + 1); d = np.array(d); vs.append(c + d * r * k); ns.append(d); us.append((u0 + (u1 - u0) * (i % 2), v0 + (v1 - v0) * (jj % 2))); cs.append((ao[0] + (ao[1] - ao[0]) * (d[1] * .5 + .5), 1, 0, 1))
    w = nu + 1; Tt = [q for jj in range(nv) for i in range(nu) for q in (((jj * w + i, jj * w + i + 1, (jj + 1) * w + i),) if jj < nv - 1 or True else ()) + ((jj * w + i + 1, (jj + 1) * w + i + 1, (jj + 1) * w + i),)]
    vs = np.array(vs); Tt = np.array(Tt); a = np.linalg.norm(np.cross(vs[Tt[:, 1]] - vs[Tt[:, 0]], vs[Tt[:, 2]] - vs[Tt[:, 0]]), axis=1); M.add(vs, ns, us, np.array(cs), Tt[a > 1e-6])

def broad(kind, lod, cfg):
    rng = np.random.default_rng(cfg['seed'] + lod); tr, fo = split(kind); M = Mesh(); V, T = fo; fv = V[np.unique(T)]; lo, hi = fv.min(0), fv.max(0); cc = (lo + hi) / 2; ex = (hi - lo) / 2
    if tr is not None:
        cl = centreline(*tr, cfg['fork'] + .3); top = cl[-1, 1]; fork = min(cfg['fork'], top)
        end = np.array([cc[0], lo[1] + (hi[1] - lo[1]) * cfg['spine'], cc[2]]); hs = np.concatenate([np.array([0, .12, .3]), np.arange(.6, fork, (.35, .7, 1.4)[lod])]) if lod < 2 else np.linspace(0, fork, 4); p, r = smooth_line(cl, hs); r = r * cfg['rk']; p = np.vstack([p, smooth_line(cl, np.array([fork]))[0]]); r = np.append(r, r[-1] * .97)
        q = p[-1]; ts = np.linspace(0, 1, (5, 4, 2)[lod])[1:]; up = np.array([q + (end - q) * t + np.array([0, .25 * math.sin(math.pi * t), 0]) for t in ts]); p = np.vstack([p, up]); r = np.append(r, r[-1] * (1 - .8 * ts)); p[0, 1] -= .25
        tube(M, p, r, (12, 6, 5)[lod], (cfg['rep'], 2, 1)[lod], cfg['tile'], ao=np.interp(p[:, 1], [0, .4, lo[1] - .3, lo[1] + .6], [.62, 1, .95, .5]), rough=(.06, 0, 0)[lod], rng=rng)
        nb = (cfg['limbs'], max(3, cfg['limbs'] - 3), 2 if kind == 'tree' else 0)[lod]
        for i in range(nb):
            a = 2 * math.pi * (i + rng.uniform(-.25, .25)) / cfg['limbs' if lod == 0 else 'limbs'] * (cfg['limbs'] / nb); t0 = rng.uniform(*cfg['limb0']); s0 = np.array([np.interp(t0, [0, 1], [q[0], end[0]]), 0, 0]); s0 = q + (end - q) * t0; e = np.array([cc[0] + math.cos(a) * ex[0] * .56, lo[1] + (hi[1] - lo[1]) * rng.uniform(.2, .4), cc[2] + math.sin(a) * ex[2] * .56])
            mid = s0 + (e - s0) * .45 + np.array([0, -.12 * np.linalg.norm(e - s0) * cfg['sagl'], 0]); tt = np.linspace(0, 1, (6, 4)[min(lod, 1)])[:, None]; b = (1 - tt) ** 2 * s0 + 2 * tt * (1 - tt) * mid + tt ** 2 * e; rb = cfg['rl'] * r[len(hs)] * (1 - .8 * tt[:, 0]); tube(M, b, rb, (6, 3)[min(lod, 1)], 1, cfg['tile'], ao=np.linspace(.8, .45, len(b)), rng=rng)
            if lod == 0:
                for sd in (-1, 1):
                    s1 = b[2]; e1 = s1 + (e - s1) * .8 + np.cross(unit(e - s1), UP) * sd * .55 + np.array([0, .35, 0]); tube(M, [s1, (s1 + e1) / 2 + [0, .06, 0], e1], [rb[2] * .7, rb[2] * .45, .012], 4, 1, cfg['tile'], ao=[.6, .5, .45])
    n = cfg['cards'][lod]; pt, nn, c = shell(V, T, n, rng); ex_n = cfg.get('low', (0, 0, 0))[lod]
    if ex_n: p2, n2, _ = shell(V, T, 400, rng); q = np.nonzero(p2[:, 1] < lo[1] + .75)[0][:ex_n]; pt, nn = np.vstack([pt, p2[q]]), np.vstack([nn, n2[q]])
    cen = cc.copy(); cen[1] = lo[1] + (hi[1] - lo[1]) * .35
    L0 = cfg['len'][lod]
    def nrm(vv, m): o = unit((vv - cen) / ex); return unit(.8 * o + .3 * (m if m @ (vv.mean(0) - cen) > 0 else -m) + .18 * UP)
    for i in range(len(pt)):
        g = nn[i]; t = unit(np.cross(g, rng.normal(size=3))); fl = cfg['flow'](g, pt[i], cc); t = unit(t * .8 + fl * 1.0); t = unit(t - g * (t @ g)); lift = rng.uniform(*cfg['lift']) if rng.random() > cfg['spike'] else rng.uniform(.8, 1.4); d = unit(t + g * lift); m = unit(g - d * (g @ d) + .25 * rng.normal(size=3)); L = L0 * rng.uniform(.8, 1.18); W = L * .667 * cfg['wide']
        hy = (pt[i][1] - lo[1]) / (hi[1] - lo[1]); ao = np.clip(.56 + .3 * hy + .22 * max(0, g[1]) - .16 * max(0, -g[1]), .4, 1) * rng.uniform(.88, 1.08); b = pt[i] - d * L * cfg['pull'] - g * cfg['inset']
        # held inside the crown's own height: a card's tip never stands over the original top nor hangs under its bottom
        tip = b + d * L; over = max(0, tip[1] - (hi[1] + cfg['slack'])); under = max(0, (lo[1] - cfg['slack']) - tip[1]); b = b - UP * over + UP * under
        card(M, b, d, m, L, W, CELL2[rng.integers(2)], nrm, min(1, ao), rng.random(), quads=(2, 1, 1)[lod], fold=cfg.get('fold', .2))
    blob_core(M, V, T, cfg['core'][lod], (12, 10, 8)[lod], (7, 5, 5)[lod], CELL2[0]); return M.out()

def pine(lod, cfg):
    rng = np.random.default_rng(31 + lod); tr, fo = split('pine'); M = Mesh(); V, T = fo; fv = V[np.unique(T)]; lo, hi = fv.min(0), fv.max(0); A = V[T]
    cl = centreline(*tr, 6.6); H = hi[1]; ax = lambda y: smooth_line(cl, np.atleast_1d(np.minimum(y, cl[-1, 1])))[0][0]
    hs = np.concatenate([[0, .15, .4], np.arange(.9, H - .5, (.8, 1.5, 3.)[lod]), [H - .12]]) if lod < 2 else np.array([0, 2.5, H - .3]); p, r = smooth_line(cl, hs); p[:, 1] = hs; r = np.where(hs > cl[-1, 1], r[0] * .3, r); r = np.minimum(r, np.interp(hs, [0, H], [r[0] * 1.0, .02])) if lod else np.minimum(r, np.interp(hs, [0, .4, H], [r[0], r[0], .02])); p[0, 1] -= .25
    tube(M, p, r, (12, 6, 5)[lod], (3, 2, 1)[lod], 1.35, ao=np.interp(p[:, 1], [0, .4, .9, 1.6], [.62, .95, .7, .42]), rough=(.05, 0, 0)[lod], rng=rng)
    # the crown's own radius by height and azimuth, the bare gaps between the original's skirts closed by a sparser fill
    nrm = lambda vv, m: unit(np.stack([vv[:, 0] - p[0, 0], np.full(len(vv), .62), vv[:, 2] - p[0, 2]], 1) * [1, 1, 1] + .55 * (m if m[1] > 0 else -m))
    n = cfg['cards'][lod]; pt, nn, c = shell(V, T, n * 2, rng); keep = nn[:, 1] > -.35; pt, nn = pt[keep][:n], nn[keep][:n]; L0 = cfg['len'][lod]
    def put(pp, g, L, ao, tilt):
        a = ax(pp[1]); o = np.array([pp[0] - a[0], 0, pp[2] - a[2]]); o = unit(o + rng.normal(size=3) * [.12, 0, .12]); d = unit(o * 1.0 - UP * tilt + g * rng.uniform(.02, .3)); rr = math.hypot(pp[0] - a[0], pp[2] - a[2]); s = rng.uniform(-.55, .55); m = unit(UP * 1.0 + np.cross(d, UP) * s + o * .35); b = pp - d * L * .72
        tip = b + d * L; b = b + UP * (max(0, lo[1] - .04 - tip[1] + abs(s) * L * .1) - max(0, tip[1] - H)); card(M, b, d, m, L, L * .66 * cfg['wide'], CELL2[rng.integers(2)], nrm, min(1, ao * rng.uniform(.85, 1.1)), rng.random(), quads=(2, 1, 1)[lod], fold=.26)
    for i in range(len(pt)):
        a = ax(pt[i][1]); rr = math.hypot(pt[i][0] - a[0], pt[i][2] - a[2]); L = min(L0 * rng.uniform(.8, 1.15), max(.45, rr * 1.25 + .2)); put(pt[i], nn[i], L, .5 + .5 * np.clip(rr / 1.5, 0, 1) * .7 + .2 * pt[i][1] / H, rng.uniform(.3, .6))
    nf = cfg['fill'][lod]; env = lambda y: np.interp(y, cfg['env'][0], cfg['env'][1])
    for i in range(nf):
        y = cfg['env'][0][0] + (H - .1 - cfg['env'][0][0]) * ((i + rng.random()) / nf) ** 1.08; a = 2.39996 * i + rng.uniform(-.3, .3); R = env(y) * rng.uniform(.82, 1.03); q = ax(y) + np.array([math.cos(a) * R * .86, 0, math.sin(a) * R * .86]); q[1] = y; put(q, UP * .2, min(max(.4, R * 1.15), L0 * 1.15), .55 + .35 * y / H, rng.uniform(.25, .5) if y < H - .9 else rng.uniform(-1.2, -.3))
    # a spire on top
    for i in range((3, 2, 2)[lod]): a = i * math.pi / (3 if lod == 0 else 2); card(M, np.array([*ax(H)]) * [1, 0, 1] + UP * (H - 1.15), UP, np.array([math.cos(a), 0, math.sin(a)]), 1.15, .5, CELL2[i % 2], nrm, .95, .3, quads=1)
    # the dark inside
    ys = np.linspace(cfg['env'][0][0] + .12, H - .7, (8, 6, 4)[lod]); nu = (9, 7, 5)[lod]; vs, ns, us = [], [], []
    for jj, y in enumerate(ys):
        a0 = ax(y); R = env(y) * cfg['core'][lod] * (1 if jj else .15) * np.interp(y, [4, 7], [1, .7])
        for i in range(nu + 1): a = 2 * math.pi * i / nu; d = np.array([math.cos(a), .4, math.sin(a)]); vs.append(np.array([a0[0], y, a0[2]]) + d * [R, 0, R]); ns.append(d); us.append((.5 + .3 * abs((i / nu * 4) % 2 - 1), .1 + .28 * abs((jj / 3) % 2 - 1)))
    w = nu + 1; Tt = [q for jj in range(len(ys) - 1) for i in range(nu) for q in ((jj * w + i, (jj + 1) * w + i, jj * w + i + 1), (jj * w + i + 1, (jj + 1) * w + i, (jj + 1) * w + i + 1))]; M.add(vs, ns, us, np.broadcast_to([.34, 1, 0, 1], (len(vs), 4)), Tt); return M.out()

def palm(lod, cfg):
    rng = np.random.default_rng(51); tr, fo = split('palm'); M = Mesh(); V, T = fo; fv = V[np.unique(T)]; lo, hi = fv.min(0), fv.max(0); cl = centreline(*tr, 5.6); top = cl[-1]; hs = np.linspace(0, top[1], (22, 9, 4)[lod]); p, r = smooth_line(cl, hs); q, r2 = smooth_line(np.column_stack([np.convolve(np.pad(cl[:, k], 3, 'edge'), np.ones(7) / 7, 'valid') for k in range(4)]), hs); r = (.55 * r2 + .45 * r) * np.interp(hs, [0, 2.2, 5.4], [1, 1, .7]); p[1:-1] = q[1:-1]; p[0, 1] -= .3
    tube(M, p, r, (14, 7, 5)[lod], (2, 1, 1)[lod], 2.2, ao=np.interp(hs, [0, .4, top[1] - .8, top[1]], [.6, 1, .95, .55]), rough=(.03, 0, 0)[lod], rng=rng); C = np.array([top[0], top[1] + .12, top[2]])
    # the original fronds' reach and tip height by azimuth
    rel = fv - C; az = np.arctan2(rel[:, 2], rel[:, 0]); rr = np.hypot(rel[:, 0], rel[:, 2]); far = rr > 1.6; F = []
    order = np.argsort(-rr); used = []
    for i in order:
        if rr[i] < 2.2: break
        if all(abs((az[i] - u + math.pi) % (2 * math.pi) - math.pi) > .42 for u in used): used.append(az[i]); F.append((az[i], rr[i], rel[i, 1]))
    F.sort(); nF = len(F)
    fr = [(a, R, y, 0) for a, R, y in F]
    for i in range(nF):   # a second, higher ring between them and a third short upright one
        a, R, y = F[i]; b, R2, y2 = F[(i + 1) % nF]; m = a + ((b - a) % (2 * math.pi)) / 2; fr.append((m, (R + R2) / 2 * .97, max(y, y2) * .5 + .15, 1)); 
        fr.append((a + .3, R * .93, min(1.0, y + 1.0), 2)); lod < 2 and fr.append((a - .33, R * .86, y - .25, 3))
    fr += [(i * 2.4, (1.3, 1.3, 1.6)[lod] + .25 * (i % 2), .75 + .35 * (i % 3), 4) for i in range((7, 5, 4)[lod])]
    if lod == 0: fr += [(rng.uniform(0, 6.28), rng.uniform(1.5, 1.9), rng.uniform(-2.3, -1.9), 9) for _ in range(5)]
    seg = (7, 4, 3)[lod]; w = cfg['w'][lod]; ymax = hi[1] - C[1]; ymin = lo[1] - C[1]
    for a, R, ty, kind in fr:
        o = np.array([math.cos(a), 0, math.sin(a)]); s = np.array([-o[2], 0, o[0]]); R *= rng.uniform(.96, 1.02); rise = {0: 1.15, 1: 1.45, 2: 1.75, 3: .9, 4: .9, 9: .2}[kind]; vs, us, ns, cs = [], [], [], []; cell = FROND[3 if kind == 9 else int(rng.integers(3))]; tw = rng.uniform(-.25, .25); ph = rng.random()
        for i in range(seg + 1):
            t = i / seg; y = ty * t ** 1.9 + rise * 2.2 * t * (1 - t) ** 1.15; c = C + o * R * (t ** .93) + UP * min(ymax, max(ymin, y)); dy = ty * 1.9 * max(t, .02) ** .9; up = unit(UP - o * dy / R * .5); sd = unit(s + up * tw * t); hw = w * .5; dr = .34 + .5 * t
            for e, v in ((-1, 0), (0, .5), (1, 1)): vs.append(c + sd * e * hw - up * abs(e) * hw * dr); us.append((cell[0] + (cell[2] - cell[0]) * t, cell[1] + (cell[3] - cell[1]) * v)); ns.append(unit(up * 1.0 + o * .35 + sd * e * .35)); cs.append(((.55 + .45 * min(1, t * 2.2)) * (.72 if kind in (3, 9) else 1), 1, ph, 0))
        Tt = [x for i in range(seg) for e in (0, 1) for x in ((i * 3 + e, i * 3 + e + 1, i * 3 + e + 3), (i * 3 + e + 1, i * 3 + e + 4, i * 3 + e + 3))]; M.add(vs, ns, us, cs, Tt)
    return M.out()

CFG = {
 'tree': dict(seed=21, fork=1.95, spine=.55, rk=1.0, rep=3, tile=1.5, limbs=7, limb0=(0, .22), sagl=.9, rl=.55, cards=(430, 250, 105), len=(1.25, 1.55, 2.3), wide=1.0, spike=.12, lift=(.05, .5), pull=.55, inset=.12, slack=.06, core=(.80, .82, .86), flow=lambda g, p, c: unit(np.array([p[0] - c[0], .25, p[2] - c[2]]))),
 'birch': dict(seed=22, low=(30, 16, 9), fork=2.0, spine=.8, rk=1.08, rep=2, tile=1.5, limbs=6, limb0=(.05, .5), sagl=.0, rl=.5, cards=(430, 250, 105), len=(1.05, 1.32, 2.0), wide=1.0, spike=.14, lift=(.05, .55), pull=.55, inset=.1, slack=.05, core=(.78, .8, .85), flow=lambda g, p, c: unit(np.array([(p[0] - c[0]) * .5, -.35, (p[2] - c[2]) * .5]))),
 'bush': dict(seed=23, cards=(170, 90, 44), len=(.52, .66, .9), wide=1.0, spike=.16, lift=(.1, .6), pull=.6, inset=.05, slack=.03, core=(.84, .86, .88), flow=lambda g, p, c: unit(np.array([p[0] - c[0], .9, p[2] - c[2]]))),
 'pine': dict(cards=(350, 210, 90), fill=(210, 130, 62), len=(1.15, 1.45, 2.0), wide=1.0, core=(.46, .46, .44), env=([1.2, 1.5, 2.6, 4.2, 5.6, 7.3, 8], [1.75, 1.75, 1.45, 1.15, .8, .28, .05])),
 'palm': dict(w=(1.6, 1.7, 2.0)),
}
def hold(kind, m, lod=0):
    """every leaf vertex inside the original crown's own surface (+ a small margin): the outline stays the original's, not a box"""
    v, n, uv, c, t = m; fo = split(kind)[1]; f = fo[0][np.unique(fo[1])]; lo, hi = f.min(0), f.max(0); leaf = c[:, 1] > .5; ce = (lo + hi) / 2; v = v.copy(); q = v[leaf]
    if kind in ('tree', 'birch', 'bush'):
        d = q - ce; L = np.linalg.norm(d, axis=1); far, _ = rayhit(np.repeat(ce[None], len(q), 0), unit(d), fo[0][fo[1]]); far = np.where(far > 0, far, L); lim = far * 1.02 + ((.18, .22, .34)[lod] if kind != 'bush' else (.05, .08, .15)[lod]); q = ce + d * np.minimum(1, lim / np.maximum(L, 1e-6))[:, None]
    if kind == 'pine':                                  # the lowest skirt: no bough hangs lower than the original's hem at that heading (what a player ducks under stays open)
        hv = f[f[:, 1] < 2.1]; ha, qa = np.arctan2(hv[:, 2], hv[:, 0]), np.arctan2(q[:, 2], q[:, 0]); w = np.abs((qa[:, None] - ha[None] + np.pi) % (2 * np.pi) - np.pi) < .3; hem = np.where(w, hv[None, :, 1], 9).min(1); q[:, 1] = np.maximum(q[:, 1], np.where(hem < 9, hem + .04, q[:, 1]))
    q[:, 1] = np.clip(q[:, 1], lo[1] - (.06 if kind != 'bush' else .1), hi[1] + .02); v[leaf] = q; return v, n, uv, c, t
def build(kind, lod): return hold(kind, build0(kind, lod), lod)
def build0(kind, lod): return pine(lod, CFG[kind]) if kind == 'pine' else palm(lod, CFG[kind]) if kind == 'palm' else broad(kind, lod, CFG[kind])
def weld(m):
    v, n, uv, c, t = m; key = np.round(np.hstack([v * 2000, n * 60, uv * 8192, c * 255])).astype(np.int64); _, i, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.ravel(); t = inv[t]; t = t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]; return v[i], n[i], uv[i], c[i], t
def writeglb(f, kind, lods, extras):
    B = b''; views, accs, meshes, nodes = [], [], [], []
    def put(a, ct, ty, norm=False, tgt=34962, mm=False):
        nonlocal B
        while len(B) % 4: B += b'\0'
        views.append(dict(buffer=0, byteOffset=len(B), byteLength=a.nbytes, target=tgt)); st = a.nbytes // len(a) if ty != 'SCALAR' else 0
        ac = dict(bufferView=len(views) - 1, componentType=ct, count=len(a) if ty != 'SCALAR' else a.size, type=ty)
        if norm: ac['normalized'] = True
        if ty == 'VEC3' and ct == 5120: views[-1]['byteStride'] = 4
        if mm: ac['min'], ac['max'] = a.min(0).tolist(), a.max(0).tolist()
        B += a.tobytes(); accs.append(ac); return len(accs) - 1
    for i, (v, n, uv, c, t) in enumerate(lods):
        nb = np.zeros((len(n), 4), np.int8); nb[:, :3] = np.round(n * 127)
        at = dict(POSITION=put(v.astype('<f4'), 5126, 'VEC3', mm=True), NORMAL=put(nb, 5120, 'VEC3', True), TEXCOORD_0=put(uv.astype('<f4'), 5126, 'VEC2'), _TREE=put(np.round(np.clip(c, 0, 1) * 255).astype(np.uint8), 5121, 'VEC4', True))
        meshes.append(dict(name=f'{kind}_lod{i}', primitives=[dict(attributes=at, indices=put(t.astype('<u2').ravel(), 5123, 'SCALAR', tgt=34963), mode=4)])); nodes.append(dict(mesh=i, name=f'{kind}_lod{i}'))
    while len(B) % 4: B += b'\0'
    j = dict(asset=dict(version='2.0', generator='last-circle treegen'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))))], nodes=nodes, meshes=meshes, accessors=accs, bufferViews=views, buffers=[dict(byteLength=len(B))], extras=extras)
    J = json.dumps(j, separators=(',', ':')).encode(); J += b' ' * (-len(J) % 4); open(f, 'wb').write(b'glTF' + struct.pack('<III', 2, 28 + len(J) + len(B), len(J)) + b'JSON' + J + struct.pack('<I', len(B)) + b'BIN\0' + B)
if __name__ == '__main__':
    for k in (sys.argv[2].split(',') if len(sys.argv) > 2 else CFG):
        L = [weld(build(k, i)) for i in range(3)]; f = f'{OUT}/{k}_hd.glb'; writeglb(f, k, L, dict(kind=k)); print(k, 'tris', [len(m[4]) for m in L], 'verts', [len(m[0]) for m in L], os.path.getsize(f) // 1024, 'KB', 'y', [(round(m[0][:, 1].min(), 2), round(m[0][:, 1].max(), 2)) for m in L])
