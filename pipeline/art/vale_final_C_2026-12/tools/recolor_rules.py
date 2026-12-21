"""Rule helpers for skin_recolor_c.py / skin_defs_c.py (final_C, 2026-12-20)."""
import numpy as np


def R(h0, h1, smin, to_h, ks, kv, sadd=0.0, vadd=0.0, vmin=0.0, vmax=1.0, smax=1.0, soft=14.0, where=None, blend=1.0):
    return dict(h0=h0, h1=h1, smin=smin, smax=smax, vmin=vmin, vmax=vmax, to_h=to_h, ks=ks, sadd=sadd, kv=kv, vadd=vadd,
                soft=soft, where=where, blend=blend, keep=False)


def KEEP(h0, h1, smin, smax=1.0, vmin=0.0, vmax=1.0, where=None, soft=8.0):
    r = R(h0, h1, smin, None, 1, 1, vmin=vmin, vmax=vmax, smax=smax, soft=soft, where=where); r["keep"] = True; return r


def ss(e0, e1, x):   # smoothstep
    t = np.clip((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t)


def box(x0=-9, x1=9, y0=-9, y1=9, z0=-9, z1=9, ax=False, e=0.02):
    """soft 3D box; ax=True tests |x| (both sides)"""
    def f(X, Y, Z):
        XX = np.abs(X) if ax else X
        return ss(x0 - e, x0 + e, XX) * (1 - ss(x1 - e, x1 + e, XX)) * ss(y0 - e, y0 + e, Y) * (1 - ss(y1 - e, y1 + e, Y)) * \
            ss(z0 - e, z0 + e, Z) * (1 - ss(z1 - e, z1 + e, Z))
    return f


def NOT(f):
    return lambda X, Y, Z: 1 - f(X, Y, Z)


def OR(*fs):
    return lambda X, Y, Z: np.clip(sum(f(X, Y, Z) for f in fs), 0, 1)


def AND(*fs):
    def g(X, Y, Z):
        o = 1.0
        for f in fs: o = o * f(X, Y, Z)
        return o
    return g
