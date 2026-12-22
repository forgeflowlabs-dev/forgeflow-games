#!/usr/bin/env python
"""w10_walls - 2K walls and crisp grass / sand on desktop HIGH / ULTRA (owner 2026-12-21; runtime/3d/royale/surf2k.js + surf2k_worker.js, _tools/surf2k_tex.py).

    python _harness/surfcheck.py --disk                              # all parts: files (Node, no browser), look, switch, lower, contract
    python _harness/surfcheck.py --disk --parts files                # the offline part alone (~1 min)
    python _harness/surfcheck.py --disk --plant blur-walls           # the wall layers only magnified               - MUST FAIL walls: sharper
    python _harness/surfcheck.py --disk --plant wall-tint            # the wall photos 15 % darker                   - MUST FAIL walls: colour kept
    python _harness/surfcheck.py --disk --plant flat-near            # no close-up layer underfoot                   - MUST FAIL ground: sharper underfoot
    python _harness/surfcheck.py --disk --plant ground-tint          # the ground term 20 % darker                   - MUST FAIL ground: colour kept
    python _harness/surfcheck.py --disk --plant one-lattice          # every photo laid as one lattice again         - MUST FAIL ground: repeat broken
    python _harness/surfcheck.py --disk --plant on-medium            # the feature on every tier and on phones       - MUST FAIL lower tiers unchanged
    python _harness/surfcheck.py --disk --plant bad-blocks           # the encoder's shared low bits swapped          - MUST FAIL files: encoder

Rows (1920x1080, seed 7, actors / loot / portals hidden, the map clock pinned; "old" = the medium tier's texture / material in the SAME session and frame):
  files: sources          12 files, the expected planes, <= 12 MB together
  files: encoder          every 2K layer through the game's encoder, decoded by Pillow (an independent BC7 decoder): rms error <= 14 / 255 per channel
  files: magnified        the six small layers at their own size (level 2): mean within 1 / 255, fine contrast 0.8 - 1.2 x the shipped texels' (the rms is printed:
                          the fabric weave, three unrelated channels, is BC7's worst case, about 20 / 255)
  files: same surface     the 512 px mip of each wall layer against the shipped 512 px layer: mean within 2.5 / 255, coarse structure (16 px means) correlation >= 0.8
  files: finer            level 0's fine contrast >= 1.5 x the shipped layer magnified
  walls: sharper (map)    1.5 m from a wall, building pixels: fine contrast (|Y - 5 px mean| / mean) >= 1.15 x old. (From 4 m a 512 px layer has about a
                          texel per pixel already: that view is an INFO line)
  walls: colour kept      both wall views, the same pixels' mean colour within 4 % (each channel, linear)
  ground: sharper underfoot (map)  the view at the feet, terrain pixels: fine contrast >= 2.0 x old (1.5 let the flat-near plant pass at x1.50; the real layer gives x2.9-3.3)
  ground: colour kept     two places straight down from 170 m, terrain pixels' mean colour within 5 % (what the minimap and the tufts share); at the feet the close-up layer alone (on / off) within 3 %
  ground: repeat broken   straight down from 170 m: grass and sand each: the highest autocorrelation at any lag of 12-26 m <= 0.6 x old
  same mesh               old / new: the same calls and triangles
  tier switch             in a match high -> medium -> high -> low -> high: walls + ground follow, both arrays freed off high, 0 new programs in the 20 frames after
  lower tiers unchanged   medium, low, a phone against BASE_REV: calls, triangles, programs, shader sources, textures, requested files equal
  contract                ultra: in force, 13 + 5 layers, the tier's anisotropy; loaded after the start; no upload step > 40 ms; ?surf2k=0: nothing requested
plus 0 page / console errors, 0 failed requests, 0 shader errors.   Exit 0 pass / 1 fail / 2 could-not-judge. In plant mode only the planted row counts."""
from __future__ import annotations

import argparse
import copy
import io
import json
import os
import struct
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "p23"))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402
import mobilekit as MK  # noqa: E402
import waterlook as WL  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

BASE_REV = "c4fa8f791"        # the release before this work: what medium / low / touch must still draw
MAPS = ["ashgrid", "isla_viva", "deepwood"]
FIX = os.path.join(HERE, "fixtures", "surf_views.json")
S2 = "runtime/3d/royale/surf2k.js"
WK = "runtime/3d/royale/surf2k_worker.js"
MJ = "runtime/3d/royale/maps.js"
PLANTS = {
    "blur-walls": ("walls: sharper", [(S2, [("const WALL = [0, 1, 2, 3, 4, 5, 10];", "const WALL = [];")])]),
    "wall-tint": ("walls: colour kept", [(WK, [("p[i] = d[j]; r.push(p); }", "p[i] = d[j] * (k ? 1 : 0.85); r.push(p); }")])]),
    "flat-near": ("ground: sharper underfoot", [(S2, [("new THREE.Vector4(1, 1, 1, 1)", "new THREE.Vector4(0, 1, 1, 1)")])]),
    "ground-tint": ("ground: colour kept", [(S2, [("mix( vec3( 1.0 ), d / ws, min( 1.0, ws ) )", "mix( vec3( 1.0 ), d * 0.8 / ws, min( 1.0, ws ) )")])]),
    "one-lattice": ("ground: repeat broken", [(S2, [("new THREE.Vector4(1, 1, 1, 1)", "new THREE.Vector4(1, 1, 1, 0)")])]),
    "on-medium": ("lower tiers unchanged", [(MJ, [('hi = (t === "high" || t === "ultra") && !(W._gfx && W._gfx.touch);', "hi = true;")]),
                                            (S2, [('const on = () => W.gfxTier && !(W._gfx && W._gfx.touch) && (A.tier(W) === "high" || A.tier(W) === "ultra") && !S.failed;', "const on = () => W.gfxTier && !S.failed;")])]),
    "bad-blocks": ("files: encoder", [(WK, [("put(f ? p1 : p0, 1); put(f ? p0 : p1, 1);", "put(0, 2);"), ("put(fs ? up : lo, 8); put(fs ? lo : up, 8);", "put(fs ? lo : up, 8); put(fs ? up : lo, 8);")])]),
}
PLANT_PARTS = {"on-medium": ["lower"], "bad-blocks": ["files"]}
WALLS = {0: 4, 1: 3, 2: 3, 3: 4, 4: 4, 5: 3, 10: 3}              # layer -> planes (4 = with a joint mask)
AB_JS = r"""([walls, ter]) => { const W = window.__LC__.W, S = W._surf, T = W._terr; W._lcU.uLcBld.value = walls ? S.walls : W._bldTex; for (const c of T.group.children) if (c.isMesh) c.material = ter ? T.hi : T.base; return 1; }"""
MASK_JS = r"""([what, v]) => { const W = window.__LC__.W; if (what === 'terrain') { W._terr.group.visible = v; return 1; }
  let n = 0; W.scene.traverse((o) => { for (const m of (Array.isArray(o.material) ? o.material : [o.material])) if (m && m.customProgramCacheKey && /^lc-struct-bld/.test(String(m.customProgramCacheKey()))) { m.visible = v; n++; } }); return n; }"""
STATE_JS = r"""() => { const W = window.__LC__.W, S = W._surf, T = W._terr, U = W._lcU, r = W.kernel.renderer, b = U.uLcBld.value, t = S && S.ter;
  return { tier: W.gfxTier, loaded: !!S, busy: !!(S && S.busy), failed: !!(S && S.failed), walls: !!(S && S.walls && b === S.walls), ground: !!(T && T.hi && T.cur === T.hi && T.group.children.every((c) => !c.isMesh || c.material === T.hi)),
    held: S ? (S.walls ? 1 : 0) + (S.ter ? 1 : 0) : 0, layers: [b && b.image ? b.image.depth : 0, t ? t.image.depth : 0], aniso: [b ? b.anisotropy : 0, t ? t.anisotropy : 0, W._texAniso], ms: S && S.ms, steps: S && S.steps, maxStep: S && S.maxStep, began: S && S.began,
    programs: r.info.programs.length, req: performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /assets\/tex\/hi\/|surf2k/.test(n)).length }; }"""
# the browser's request list stops at 250 entries, and three's program keys hold running shader numbers (load order): count every request, hash the shader sources of each program in use
INIT_JS = r"""(() => { performance.setResourceTimingBufferSize(20000); const S = window.__src = new WeakMap(), P = WebGL2RenderingContext.prototype, o = P.shaderSource, at = P.attachShader;
  P.attachShader = function (p, sh) { S.set(p, (S.get(p) || '') + ' ' + S.get(sh)); return at.call(this, p, sh); };
  P.shaderSource = function (sh, s) { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (Math.imul(a, 33) ^ c) >>> 0; b = (Math.imul(b, 31) + c) >>> 0; } S.set(sh, a.toString(16) + b.toString(16) + ':' + s.length); return o.call(this, sh, s); }; })();"""
KEYS_JS = r"""() => { const r = window.__LC__.W.kernel.renderer;
  const own = performance.getEntriesByType('resource').map((e) => e.name.split('?')[0]).filter((n) => /\/(assets|runtime)\//.test(n)).map((n) => n.replace(/^.*?\/(assets|runtime)\//, '$1/'));
  return { shaders: r.info.programs.map((p) => window.__src.get(p.program) || '?').sort(), programs: r.info.programs.length, files: Array.from(new Set(own)).sort(), textures: r.info.memory.textures }; }"""


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def box(a, r):
    n = 2 * r + 1
    p = np.pad(a, ((r + 1, r), (r + 1, r)), mode="edge").cumsum(0).cumsum(1)
    return (p[n:, n:] - p[:-n, n:] - p[n:, :-n] + p[:-n, :-n]) / (n * n)


def erode(m, r):
    return box(m.astype(np.float64), r) > 1 - 1e-6


def fine(Y, k=None, r=2):
    b = box(Y, r)
    d = np.abs(Y - b) / np.maximum(b, 0.02)
    return float(d.mean() if k is None else d[k].mean())


# ── files (no browser) ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
def bc7(b, s):
    h = b"DDS " + struct.pack("<7I", 124, 0x81007, s, s, len(b), 0, 1) + b"\0" * 44 + struct.pack("<2I4s5I", 32, 4, b"DX10", 0, 0, 0, 0, 0) + struct.pack("<5I", 0x1000, 0, 0, 0, 0) + struct.pack("<5I", 98, 3, 0, 1, 0)
    return np.asarray(Image.open(io.BytesIO(h + b)).convert("RGBA"), dtype=np.float32)


def part_files(chk, plant):
    tex = os.path.join(C.ROOT, "assets", "tex")
    want = {"b%d" % k: (n, 2048) for k, n in WALLS.items()}
    want.update({"t_aerial_grass_rock": (3, 2048), "t_aerial_beach_01": (3, 2048), "t_aerial_sand": (3, 2048), "n_grass": (4, 1024), "n_sand": (4, 1024)})
    have = sorted(f[:-5] for f in os.listdir(os.path.join(tex, "hi")) if f.endswith(".avif"))
    size = sum(os.path.getsize(os.path.join(tex, "hi", f)) for f in os.listdir(os.path.join(tex, "hi")))
    bad, raws = [], {}
    old = np.dstack([np.asarray(Image.open(os.path.join(tex, "bld_detail.jpg")).convert("RGB"))[..., :2], np.asarray(Image.open(os.path.join(tex, "bld_normal.jpg")).convert("RGB"))[..., :2]])
    for n, (k, w) in want.items():
        if n in have:
            a = np.asarray(Image.open(os.path.join(tex, "hi", n + ".avif")).convert("L"))
            raws[n] = a
            if a.shape[1] != w or a.shape[0] not in (k * w, k * w // 2):
                bad.append((n, a.shape))
    chk("files: sources", have == sorted(want) and not bad and size <= 12 * 1048576, "%d files, %.2f MB, wrong shape %s" % (len(have), size / 1048576, bad), "the 12 expected files, <= 12 MB")
    if len(raws) != len(want):
        return
    with tempfile.TemporaryDirectory(prefix="surfcheck_") as d:
        wk = os.path.join(d, "surf2k_worker.js")
        src = open(os.path.join(C.ROOT, WK), encoding="utf-8").read()
        for rel, ed in PLANTS[plant][1] if plant else []:
            for a, b in ed if rel == WK else []:
                if src.count(a) != 1:
                    raise C.HarnessError("plant anchor found %d times: %s" % (src.count(a), a))
                src = src.replace(a, b)
        open(wk, "w", encoding="utf-8").write(src)
        open(os.path.join(d, "package.json"), "w").write("{}")
        jobs = []
        for n, (k, w) in want.items():
            raws[n].tofile(os.path.join(d, n + ".raw"))
            jobs.append("%s:%s:%d:%d" % ({"b": "wall", "t": "photo", "n": "tile"}[n[0]], n, w, k))
        for lay in (6, 8, 9, 11, 12):
            np.ascontiguousarray(old[lay * 512:(lay + 1) * 512]).tofile(os.path.join(d, "up%d.raw" % lay))
            jobs.append("up:up%d:512:4" % lay)
        ps = [subprocess.Popen(["node", os.path.join(HERE, "surfcheck_node.mjs"), wk, d] + jobs[i::5], stdout=subprocess.PIPE, stderr=subprocess.STDOUT) for i in range(5)]
        for p in ps:
            o = p.communicate(timeout=600)[0]
            if p.returncode:
                raise C.HarnessError("encoder run failed: " + o.decode("utf-8", "replace")[-600:])
        enc, same, finer, mag, eok, sok, fok, mok = [], [], [], [], True, True, True, True
        for j in jobs:
            kind, n, w, k = j.split(":")
            b = open(os.path.join(d, n + ".bc7"), "rb").read()
            L0, L2 = bc7(b[:4194304], 2048), bc7(b[4194304 + 1048576:4194304 + 1048576 + 262144], 512)
            if kind == "up":
                src512 = old[int(n[2:]) * 512:(int(n[2:]) + 1) * 512].astype(np.float32)
                e = max(float(np.sqrt(((L2[..., c] - src512[..., c]) ** 2).mean())) for c in range(4))
                dm = float(np.abs(L2.mean((0, 1)) - src512.mean((0, 1))).max())
                r = [fine(L2[..., c] / 255) / fine(src512[..., c] / 255) for c in range(4) if src512[..., c].std() > 5]
                mok &= dm <= 1 and min(r) >= 0.8 and max(r) <= 1.2
                mag.append("%s mean %.2f contrast x%.2f..%.2f rms %.1f" % (n, dm, min(r), max(r), e))
                continue
            else:
                a = raws[n].astype(np.float32)
                h = a.shape[0] // int(k)
                pl = [a[i * h:(i + 1) * h] for i in range(int(k))]
                pl = [np.repeat(p, 2, 0) if h * 2 == a.shape[1] else p for p in pl]
                pl = [np.tile(p, (2, 2)) if kind == "tile" else p for p in pl]
                ch = [0, 2, 3] if kind == "wall" and k == "3" else range(int(k))
                e = [float(np.sqrt(((L0[..., c] - p) ** 2).mean())) for c, p in zip(ch, pl)]
            eok &= max(e) <= 14
            enc.append("%s %.1f" % (n, max(e)))
            if kind == "wall":
                o = old[int(n[1:]) * 512:(int(n[1:]) + 1) * 512].astype(np.float32)
                dm = max(abs(float(L2[..., c].mean() - o[..., c].mean())) for c in (0, 2, 3))
                q = [x[..., 0].reshape(32, 16, 32, 16).mean((1, 3)).ravel() for x in (L2, o)]
                cc = float(np.corrcoef(q[0], q[1])[0, 1])
                sok &= dm <= 2.5 and cc >= 0.8
                same.append("%s mean %.2f corr %.2f" % (n, dm, cc))
                up = np.asarray(Image.fromarray(o[..., 0].astype(np.uint8)).resize((2048, 2048), Image.BILINEAR), dtype=np.float32)
                r = fine(L0[..., 0] / 255) / max(1e-6, fine(up / 255))
                fok &= r >= 1.5
                finer.append("%s x%.1f" % (n, r))
        chk("files: encoder", eok, "worst channel rms / 255: " + ", ".join(enc), "<= 14")
        chk("files: magnified", mok, ", ".join(mag), "mean <= 1 / 255, contrast 0.8 .. 1.2")
        chk("files: same surface", sok, "512 px level against the shipped layer: " + ", ".join(same), "mean <= 2.5 / 255, coarse correlation >= 0.8")
        chk("files: finer", fok, "level 0 fine contrast / the shipped layer magnified: " + ", ".join(finer), ">= 1.5")


# ── browser ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
def frame(s, spec, fresh=False):
    if fresh:
        WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    s.js(WL.SETTLE_JS, 100.0)
    s.js(WL.WALL_PIN_JS, 100.0)
    r = s.js(WL.RENDER_JS, [spec, ["loot", "portals"], None])
    return np.asarray(WL.decode(r["png"]))[..., :3] / 255.0, [r["calls"], r["tris"]]


def ready(s, secs=150):
    return s.wait_js("() => { const S = window.__LC__.W._surf; return !!S && !S.busy; }", secs, 0.25)


def repeat_peak(A, mpp, k):
    """the highest normalised autocorrelation of the ground's brightness at any lag of 12 .. 26 m (the photos' tiles are 15, 18, 21, 23 m);
    k = the terrain's pixels, the only ones that count (a shore line, a road or a house is no repeat)"""
    Y = lin(A) @ np.array([0.2126, 0.7152, 0.0722])
    n = 1024
    y0, x0 = (Y.shape[0] - n) // 2, (Y.shape[1] - n) // 2
    Y = Y[y0:y0 + n, x0:x0 + n]
    Y = np.log(np.maximum(Y, 1e-3))
    k = k[y0:y0 + n, x0:x0 + n].astype(np.float64)
    Y = np.clip(Y - box(Y * k, int(16 / mpp)) / np.maximum(box(k, int(16 / mpp)), 1e-3), -0.4, 0.4)
    w = np.outer(np.hanning(n), np.hanning(n)) * k
    Y = (Y - (Y * w).sum() / w.sum()) * w
    F = np.fft.rfft2(Y, (2 * n, 2 * n))
    ac = np.fft.fftshift(np.fft.irfft2(np.abs(F) ** 2))
    wa = np.fft.fftshift(np.fft.irfft2(np.abs(np.fft.rfft2(w, (2 * n, 2 * n))) ** 2))
    ac = ac / np.maximum(wa, wa.max() * 0.05)
    ac /= ac[n, n]
    yy, xx = np.mgrid[-n:n, -n:n] * mpp
    d = np.hypot(yy, xx)
    m = (d >= 12) & (d <= 26)
    i = np.argmax(np.where(m, ac, -1))
    return float(ac.flat[i]), float(d.flat[i])


def repeats(A, B, k, mpp):
    """each surface on its own (the outline of a beach between grass and sea is no repeat either): [(ok, text, judged)]; one with < 12 % of the window is left out"""
    n, out = 1024, []
    sm = [box(lin(A)[..., c] * k, 8) for c in range(2)]
    green = sm[1] > 1.3 * sm[0]
    y0, x0, w = (A.shape[0] - n) // 2, (A.shape[1] - n) // 2, np.outer(np.hanning(n), np.hanning(n))
    for name, kk in (("grass", green), ("sand / dry / snow", ~green)):
        kk = erode(kk & k, 6)
        share = float((w * kk[y0:y0 + n, x0:x0 + n]).sum() / w.sum())
        if share < 0.12:
            continue
        (a, la), (b, lb) = repeat_peak(A, mpp, kk), repeat_peak(B, mpp, kk)
        t = "%s (%.0f %% of the window) %.3f at %.1f m -> %.3f at %.1f m" % (name, share * 100, a, la, b, lb)
        out.append((b < 0.12, t + " (no repeat before)", 0) if a < 0.12 else (b <= 0.6 * a, t, 1))
    return out


def look(v, chk, s, m, shots, plant):
    vw = json.load(open(FIX, encoding="utf-8"))[m]
    same = []

    def pair(name, what):
        s.js(AB_JS, [True, True])
        B, rb = frame(s, vw[name], True)
        s.js(MASK_JS, [what, False])
        H, _ = frame(s, vw[name])
        s.js(MASK_JS, [what, True])
        s.js(AB_JS, [what != "walls", what != "terrain"])
        A, ra = frame(s, vw[name])
        s.js(AB_JS, [True, True])
        same.append((name, ra, rb))
        if shots:
            os.makedirs(shots, exist_ok=True)
            for t, I in (("old", A), ("new", B)):
                Image.fromarray((I * 255 + 0.5).astype(np.uint8)).save(os.path.join(shots, "%s_%s_%s.png" % (m, name, t)))
        return A, B, erode(np.abs(B - H).max(2) > 4 / 255, 4)

    lum = np.array([0.2126, 0.7152, 0.0722])

    def shift(A, B, k):
        a, b = lin(A)[k].mean(0), lin(B)[k].mean(0)
        return round(float(np.abs(b / np.maximum(a, 1e-4) - 1).max()) * 100, 1)
    A, B, k = pair("wall", "walls")
    far = shift(A, B, k)
    v.info("walls from 4 m (%s)" % m, "fine contrast x%.2f, worst channel moves %.1f %%" % (fine(B @ lum, k) / fine(A @ lum, k), far))
    A, B, k = pair("wallclose", "walls")
    if k.mean() < 0.3:
        chk("walls: sharper (%s)" % m, None, "the wall fills %.1f %% of the view" % (k.mean() * 100))
    else:
        a, b = fine(A @ lum, k), fine(B @ lum, k)
        chk("walls: sharper (%s)" % m, b >= 1.15 * a, "fine contrast %.4f -> %.4f (x%.2f), %.0f %% of the frame" % (a, b, b / a, k.mean() * 100), ">= 1.15 x")
        chk("walls: colour kept (%s)" % m, max(far, shift(A, B, k)) <= 4, "worst channel moves %.1f %% close, %.1f %% from 4 m" % (shift(A, B, k), far), "<= 4 %")
    A, B, k = pair("feet", "terrain")
    if k.mean() < 0.15:
        chk("ground: sharper underfoot (%s)" % m, None, "the terrain fills %.1f %% of the view" % (k.mean() * 100))
    else:
        a, b = fine(A @ lum, k), fine(B @ lum, k)
        chk("ground: sharper underfoot (%s)" % m, b >= 2.0 * a, "fine contrast %.4f -> %.4f (x%.2f), %.0f %% of the frame" % (a, b, b / a, k.mean() * 100), ">= 2.0 x")
    s.js("(x) => { window.__LC__.W._surf.U.uLcTerK.value.x = x; return 1; }", 0)
    N, _ = frame(s, vw["feet"])
    s.js("(x) => { window.__LC__.W._surf.U.uLcTerK.value.x = x; return 1; }", 0 if plant == "flat-near" else 1)
    near, col = shift(N, B, k), []
    A, B, k = pair("field", "terrain")
    v.info("ground at the player's height (%s)" % m, "worst channel moves %.1f %% (a foreground of a few metres: another part of the photo lies there)" % shift(A, B, k))
    rep, rok, seen = [], True, 0
    for n in ("down2", "down"):
        A, B, k = pair(n, "terrain")
        col.append((n, shift(A, B, k) if k.mean() > 0.3 else 99))
    # the repeat is the bare photo's: the real grass tufts (trees.js, W10 gfx-trees) hide a quarter of it from above, so they step aside for these two views
    tufts = "(t) => { const T = window.__LC__.W._treesHD; if (T) T.setTier(t); return T ? 1 : 0; }"
    s.js(tufts, "medium")
    for n in ("down2", "down"):
        A, B, k = pair(n, "terrain")
        r = repeats(A, B, k, 2 * 170 * np.tan(np.radians(vw[n][6] / 2)) / A.shape[0])
        rep += ["%s %s" % (n, x[1]) for x in r]
        rok = rok and all(x[0] for x in r)
        seen += sum(x[2] for x in r)
    s.js(tufts, "high")
    chk("ground: colour kept (%s)" % m, all(x[1] <= 5 for x in col) and near <= 3, "view, worst channel %%: %s; the close-up layer alone %.1f %%" % (col, near), "<= 5 %, <= 3 %")
    chk("ground: repeat broken (%s)" % m, rok if seen else None, "autocorrelation peak: " + "; ".join(rep), "<= 0.6 x (old must show a repeat, >= 0.12)")
    chk("same mesh (%s)" % m, all(a == b for _, a, b in same), "view, [calls, triangles] old / new: %s" % same, "equal")


def switching(chk, s):
    rows, ok = [], True
    for tier, want in (("medium", False), ("high", True), ("low", False), ("high", True)):
        s.js("(t) => { window.__LC__.W.setGfx('tier', t); return 1; }", tier)
        s.wait_js("() => !window.__LC__.W._rewarmBusy", 60, 0.1)
        ready(s)
        s.wait_js("() => { const n = window.__LC__.W.kernel.renderer.info.programs.length, w = window; if (w.__pn !== n) { w.__pn = n; w.__pt = performance.now(); } return performance.now() - w.__pt > 4000; }", 90, 0.25)
        s.step_frames(3, 1 / 60, render=True)
        a = s.js(STATE_JS)
        s.step_frames(20, 1 / 60, render=True)
        b = s.js(STATE_JS)
        good = a["walls"] == want and a["ground"] == want and a["held"] == (2 if want else 0) and b["programs"] == a["programs"] and not a["failed"]
        ok &= good
        rows.append("%s: walls %s ground %s arrays %d programs %d -> %d%s" % (tier, a["walls"], a["ground"], a["held"], a["programs"], b["programs"], "" if good else " BAD"))
    chk("tier switch", ok, "; ".join(rows), "both follow the tier, both arrays freed off high, 0 new programs after")


def lower(args, tier, touch, rev, plant):
    a = copy.copy(args)
    a.rev = rev
    kw = {"init_scripts": [INIT_JS]}
    if touch:
        d = MK.DEVICES["pixel7"]
        kw = {"viewport": {"width": d["w"], "height": d["h"]}, "context_kw": {"device_scale_factor": d["dpr"], "is_mobile": True, "has_touch": True, "user_agent": d["ua"]}, "init_scripts": [MK.PHONE_NO_LOCK, INIT_JS]}
    with C.Session(a, "w10_walls", **kw) as s:
        for rel, ed in PLANTS[plant][1] if plant and not rev else []:
            L.serve_patched(s, rel, ed)
        WL.start(s, tier, "ashgrid")
        if plant and not rev:
            ready(s)
        vw = json.load(open(FIX, encoding="utf-8"))["ashgrid"]
        out = {"views": {n: frame(s, vw[n], True)[1] for n in ("wall", "field", "feet")}}
        out.update(s.js(KEYS_JS))
        out["errors"] = [str(e)[:200] for e in s.page_errors][:3] + [str(e)[:200] for e in s.failed][:3]
        return out


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANTS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANTS))))
    prow = PLANTS[plant][0] if plant else None
    parts = args.parts.split(",") if args.parts else PLANT_PARTS.get(plant, ["look"]) if plant else ["files", "look", "switch", "lower", "contract"]
    maps = args.maps.split(",") if args.maps else (["ashgrid"] if plant else MAPS)

    def chk(name, ok, detail, expect=None):
        if prow and not name.startswith(prow):
            v.info(name + " (not counted in plant mode)", detail)
        elif ok is None:
            v.cnj(name, detail)
        else:
            v.check(name, bool(ok), detail, expect)

    def errors(s, tag):
        sh = [c[1][:300] for c in s.console if C.is_shader_error(c[0], c[1])]
        er = [c[1][:200] for c in s.console if c[0] == "error" or "surf2k" in c[1]]
        chk("errors (%s)" % tag, not (sh or er or s.page_errors or s.failed), "shader %s, console %s, page %s, failed %s" % (sh[:2], er[:2], s.page_errors[:2], s.failed[:2]), "none")

    def boot(s, tier, m):
        for rel, ed in PLANTS[plant][1] if plant else []:
            L.serve_patched(s, rel, ed)
        WL.start(s, tier, m)
        return ready(s)

    if "files" in parts:
        part_files(chk, plant)
    if "look" in parts:
        for m in maps:
            with C.Session(args, "w10_walls", init_scripts=[INIT_JS]) as s:
                boot(s, "high", m)
                st = s.js(STATE_JS)
                if not (st["walls"] and st["ground"]):
                    chk((prow or "in force") + " (%s)" % m, None if plant else False, "not in force on high: %s; console %s" % (st, [c for c in s.console if "surf2k" in c[1]][:2]))
                    continue
                look(v, chk, s, m, args.shots, plant)
                if m == maps[0] and "switch" in parts:
                    switching(chk, s)
                errors(s, m)
    if "lower" in parts:
        bad, rows = [], []
        for tier, touch in (("medium", False), ("low", False), ("medium", True)):
            nm = "phone" if touch else tier
            b, n = lower(args, tier, touch, BASE_REV, None), lower(args, tier, touch, None, plant)
            dif = [k for k in ("views", "programs", "shaders", "files", "textures") if b[k] != n[k]]
            if dif or n["errors"] or any("?" in x or "undefined" in x for x in n["shaders"]):
                bad.append(nm)
            det = {k: [b[k], n[k]] if k in ("views", "programs", "textures") else [sorted(set(b[k]) - set(n[k]))[:4], sorted(set(n[k]) - set(b[k]))[:6], len(b[k]), len(n[k])] for k in dif}
            rows.append("%s: views %s, %d programs (%d with their sources), %d textures, %d files%s%s" % (nm, n["views"], n["programs"], sum("?" not in x and "undefined" not in x for x in n["shaders"]), n["textures"], len(n["files"]), (" DIFFERS " + json.dumps(det)) if dif else "", (" ERRORS %s" % n["errors"]) if n["errors"] else ""))
        chk("lower tiers unchanged", not bad, "; ".join(rows), "medium, low, phone: calls / triangles / programs / their shader sources / textures / requested files equal to %s" % BASE_REV)
    if "contract" in parts:
        with C.Session(args, "w10_walls", init_scripts=[INIT_JS]) as s:
            boot(s, "ultra", "isla_viva")
            st = s.js(STATE_JS)
            ok = st["walls"] and st["ground"] and st["layers"] == [13, 5] and st["aniso"][0] == st["aniso"][1] == st["aniso"][2] and st["began"] is False and st["req"] >= 2 and st["maxStep"] <= 40
            chk("contract: ultra", ok, json.dumps(st), "in force, 13 + 5 layers, the tier's anisotropy, loading began after the match start, the two scripts in the request list (what the ?surf2k=0 row must not find; the workers' own texture requests are not listed there), upload steps <= 40 ms")
            errors(s, "ultra")
        a = copy.copy(args)
        a.base += ("&" if "?" in a.base else "?") + "surf2k=0"
        with C.Session(a, "w10_walls", init_scripts=[INIT_JS]) as s:
            WL.start(s, "high", "ashgrid")
            s.sleep(3)
            st = s.js(STATE_JS)
            chk("contract: ?surf2k=0", not (st["loaded"] or st["req"]), json.dumps(st), "nothing requested, nothing changed")
            errors(s, "surf2k=0")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None)
    ap.add_argument("--parts", default=None, help="files,look,switch,lower,contract (switch runs inside look's first map)")
    ap.add_argument("--maps", default=None)
    ap.add_argument("--shots", default=os.path.join(C.SHOTS, "w10_walls"))
    args = ap.parse_args()
    args.width, args.height = 1920, 1080
    return C.run_gate("w10_walls", lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
