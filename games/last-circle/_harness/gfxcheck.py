#!/usr/bin/env python
"""w10_gfx - the HIGH / ULTRA desktop graphics work (owner 2026-12-21: "improve graphics on HIGH and ULTRA on desktop only"; MEDIUM, LOW and every touch
device draw exactly what they drew).

    python _harness/gfxcheck.py --disk                               # all parts
    python _harness/gfxcheck.py --disk --parts ground --maps ashgrid
    python _harness/gfxcheck.py --disk --plant flat-ground           # the detail's texture reads off             - MUST FAIL ground: detail
    python _harness/gfxcheck.py --disk --plant ground-on-medium      # the detail material on medium / touch too  - MUST FAIL lower tiers unchanged
    python _harness/gfxcheck.py --disk --plant ground-tint           # the detail 25 % too dark                    - MUST FAIL ground: colour kept
    python _harness/gfxcheck.py --disk --plant contact-off           # the shading's strengths at 0                - MUST FAIL contact: corners
    python _harness/gfxcheck.py --disk --plant contact-halo          # a tap counts whatever its distance          - MUST FAIL contact: no halo
    python _harness/gfxcheck.py --disk --plant contact-late          # drawn after water / glass / smoke           - MUST FAIL contact: see-through
    python _harness/gfxcheck.py --disk --plant contact-on-medium     # the composer + shading on medium / touch    - MUST FAIL lower tiers unchanged

Views: fixtures/gfx_views.json (gfxviews.py), 1920x1080, actors / loot / portals hidden, the map clock pinned. Rows:
  ground: detail (map)       HIGH, the lot + street + alley views: in the pixels the town ground draws (within 14 m), the fine contrast (the luminance's
                             departure from its 9 px mean, over that mean) is >= 2x the medium material's in the same session, and, on a ?hipost=0 page (no contrast curve over it: how the bar was set), >= 0.035; the roads, which wear a photo on both, keep >= 0.85x
  ground: colour kept (map)  the same pixels' mean colour moves <= 6 % of itself (each channel, linear) between the two materials: the photo terms average 1
  ground: same mesh (map)    the two materials draw the same calls and triangles; positions / indices are the same buffers
  ground: tier switch        ashgrid in a match: high -> medium -> high -> low -> high; the material in force follows each time, and after each swap 20 rendered
                             frames link 0 new programs
  ground: ladder step        the quality ladder's level that holds "ground" sets the uniform to 0 and links 0 new programs; level 0 restores it (part contract, ?ladder=1)
  contact: corners (map)     HIGH, the shading's own half-res buffer (light left + depth): the darkest 1 % of the interior view keeps <= 0.72 of its light and never < 0.41
  contact: open ground (map) the field view without the grass blades, 4-40 m from the camera: the median keeps >= 0.99, the mean >= 0.975 (no grey wash); the sky and past 90 m exactly 1
  contact: no halo (map)     field view with 4 bodies standing in it against without: within 24 half-res pixels of the bodies, clean background that lies > 1.7 m from
                             every body in reach is darkened by <= 0.02 (99.9th percentile)
  contact: steady (map)      the camera turning 0.03 degrees a frame (street): the shading adds <= 12 % to the frame-to-frame change of the picture
  contact: see-through       every mesh of the map that is not opaque draws after the shading; a transparent card across the interior view shows the same pixels with it on and off
  contact: window / scope    1311 x 737 and back, and a 10 degree scope view: the buffers follow, 0 GL errors, still shading
  contact: tier switch       high -> medium -> high -> low -> high: composer / shading there on high only (medium: neither, as booted), 0 new programs in the 20 frames after
  contact: ladder step       the level that holds "ao" stops the pass, links 0 programs; the level above it has it
  medium after high          high -> medium draws the calls, triangles and picture BASE_REV draws there
  lower tiers unchanged      desktop MEDIUM, LOW and a phone (Pixel 7) against BASE_REV: the same calls, triangles, programs (their compiled GLSL), textures and
                             requested assets, no gnd file, no gnd attribute, no detail material, no composer, no contact shading module
  contract                   ultra: the detail in force, the array has 4 layers and the tier's anisotropy; ?gnddetail=0: none of it, 0 gnd requests; ?ao=0: composer, no shading; ?hipost=0: neither
plus 0 page / console errors, 0 failed requests, 0 shader errors.
In plant mode only the planted row counts: exit 1 = the fault was detected.   Exit 0 pass / 1 fail / 2 could-not-judge."""
from __future__ import annotations

import argparse
import base64
import copy
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "p23"))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402
import mobilekit as MK  # noqa: E402
import waterlook as WL  # noqa: E402
import gfxviews as GV  # noqa: E402

import numpy as np  # noqa: E402

BASE_REV = "c4fa8f791"       # the release before this work: what medium / low / touch must still draw
MJ = "runtime/3d/royale/maps.js"
AO = "runtime/3d/lc_ao_pass.js"
RJ = "runtime/3d/ffg_royale3d.js"
PLANTS = {
    "flat-ground": ("ground: detail", [(MJ, [("  if ( uLcGndK.x > 0.0 ) {", "  if ( uLcGndK.x > 9.0 ) {")])]),
    "ground-on-medium": ("lower tiers unchanged", [(MJ, [('return GND_ON && !(W._gfx && W._gfx.touch) && (t === "high" || t === "ultra"); }', 'return GND_ON && t !== "low"; }')])]),
    "ground-tint": ("ground: colour kept", [(MJ, [("  diffuseColor.rgb *= tone;\n}`)", "  diffuseColor.rgb *= tone * 0.75;\n}`)")])]),
    "contact-off": ("contact: corners", [(AO, [("const STRENGTH = 1.5, STRENGTH_NEAR = 1.3;", "const STRENGTH = 0.01, STRENGTH_NEAR = 0.01;")])]),
    "contact-halo": ("contact: no halo", [(AO, [("max( 1.0 - vv / ( R[ k ] * R[ k ] ), 0.0 )", "0.5")])]),
    "contact-late": ("contact: see-through", [(AO, [("this.hook.renderOrder = -1e6;", "this.hook.renderOrder = 1e6;")])]),
    "contact-on-medium": ("lower tiers unchanged", [(RJ, [('const hiPost = HI_POST && !touch && (tier === "high" || tier === "ultra");', 'const hiPost = HI_POST && tier !== "low";')])]),
}
SWAP_JS = "(on) => { const S = window.__LC__.W._gnd; for (const it of S.items) it.mesh.material = on ? it.make() : it.base; return S.items.length; }"
HIDE_JS = "(v) => { const S = window.__LC__.W._gnd; for (const it of S.items) it.mesh.visible = v; return 1; }"
ROAD_JS = "(v) => { const S = window.__LC__.W._gnd; for (const it of S.items) if (it.mesh.name === 'roads') it.mesh.visible = v; return 1; }"
STATE_JS = r"""() => { const W = window.__LC__.W, S = W._gnd, U = W._lcU, t = U && U.uLcGnd ? U.uLcGnd.value : null, r = W.kernel.renderer;
  return { tier: W.gfxTier, on: S ? S.on : null, busy: !!(S && S.busy), swaps: S ? S.swaps : null, items: S ? S.items.length : 0, hi: S ? S.items.filter((it) => it.hi && it.mesh.material === it.hi).length : 0,
    attr: S ? S.items.filter((it) => it.mesh.geometry.attributes.gnd).length : 0, layers: t && t.image ? t.image.depth : 0, aniso: t ? t.anisotropy : 0, wantAniso: W._texAniso,
    post: W.kernel.composer ? (W.kernel.composer.isDirectPost ? "direct" : "composer") : "none", ao: !!(W._ao && W._ao.on && W._ao.hook.parent), aoFrames: W._ao ? W._ao.frames : 0,
    k: U && U.uLcGndK ? U.uLcGndK.value.x : null, programs: r.info.programs.length }; }"""
# every program by the GLSL three.js compiled for it (the renderer's own cache keys hold per-page ids, so two loads of ONE build differ in them)
KEYS_JS = r"""() => { const r = window.__LC__.W.kernel.renderer, gl = r.getContext(); const h = (s) => { let a = 5381, b = 52711; for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); a = (Math.imul(a, 33) ^ c) >>> 0; b = (Math.imul(b, 31) + c) >>> 0; } return a.toString(16) + b.toString(16); };
  return { keys: r.info.programs.map((p) => p.name + ":" + (gl.getAttachedShaders(p.program) || []).map((q) => h(gl.getShaderSource(q) || "")).sort().join("-")).sort(), textures: r.info.memory.textures }; }"""


def track(s):
    """every file the page asks for, from Chrome itself (the page's own resource list stops at 250 entries)"""
    s.reqs, s.aojs = set(), 0
    s.page.on("request", lambda q: setattr(s, "aojs", s.aojs + 1) if "lc_ao_pass" in q.url else None)
    s.page.on("request", lambda q: s.reqs.add(q.url.split("?")[0].split("/assets/", 1)[1]) if "/assets/" in q.url else None)


def gnd_reqs(s):
    return sorted(n for n in s.reqs if n.startswith("tex/gnd_"))


def frame(s, spec):
    s.js(WL.SETTLE_JS, 100.0)
    s.js(WL.WALL_PIN_JS, 100.0)
    r = s.js(WL.RENDER_JS, [spec, ["loot", "portals"], None])
    return np.asarray(WL.decode(r["png"])) / 255.0, r


def lin(a):
    return np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)


def box(a, r):
    n = 2 * r + 1
    p = np.pad(a, ((r + 1, r), (r + 1, r)), mode="edge").cumsum(0).cumsum(1)
    return (p[n:, n:] - p[:-n, n:] - p[n:, :-n] + p[:-n, :-n]) / (n * n)


def erode(m, r):
    return box(m.astype(np.float64), r) > 1 - 1e-6


def ground_map(v, chk, s, m, shots, post=True):
    """post: the picture the player gets (composer, contrast curve). Without (?hipost=0): the picture the 0.035 bar was set on - the curve takes near-black asphalt under the measure's own 0.02 floor"""
    tag = "" if post else ", no post"
    vw = GV.load_views()[m]
    det, col, same = [], [], []
    for n in ("lot", "street", "alley"):
        spec = vw.get(n)
        if not spec:
            chk("ground: detail (%s)" % m, None, "no %s view pinned" % n)
            return
        WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
        s.js(SWAP_JS, False)
        A, ra = frame(s, spec)
        s.js(SWAP_JS, True)
        B, rb = frame(s, spec)
        s.js(HIDE_JS, False)
        H, _ = frame(s, spec)
        s.js(HIDE_JS, True)
        s.js(ROAD_JS, False)
        R, _ = frame(s, spec)
        s.js(ROAD_JS, True)
        # (R is drawn with the detail on, so the roads are where it differs from B)
        # the ground's own pixels: they change when the two meshes are hidden, off its rims, in the frame's lower 45 % (the ground within ~14 m of the camera)
        k = np.abs(A - H).max(2) > 6 / 255
        k[: int(k.shape[0] * 0.55)] = False
        k = erode(k, 5)
        share = float(k.mean())
        if share < 0.03:
            v.info("ground view %s %s" % (m, n), "the town ground / roads fill %.1f %% of the frame: not judged" % (share * 100))
            continue

        road = erode(k & (np.abs(B - R).max(2) > 6 / 255), 4)           # roads had a photo on the medium material already: they must only not lose by it
        town = erode(k & ~(np.abs(B - R).max(2) > 2 / 255), 4)

        def fine(I, k):
            y = I @ np.array([0.2126, 0.7152, 0.0722])
            b = box(y, 4)
            return float((np.abs(y - b) / np.maximum(b, 0.02))[k].mean())
        for w, kk in (("town", town), ("road", road)):
            if kk.mean() >= 0.01:
                det.append((n, w, round(fine(A, kk), 4), round(fine(B, kk), 4), round(float(kk.mean()) * 100, 1)))
        ca, cb = lin(A)[k].mean(0), lin(B)[k].mean(0)
        d = float(np.abs(cb / np.maximum(ca, 1e-4) - 1).max())
        col.append((n, round(d * 100, 1), [round(float(x), 4) for x in ca], [round(float(x), 4) for x in cb]))
        same.append((n, [ra["calls"], ra["tris"]], [rb["calls"], rb["tris"]]))
        if shots:
            from PIL import Image
            os.makedirs(shots, exist_ok=True)
            for t, I in (("medium_material", A), ("detail", B)):
                Image.fromarray((I * 255 + 0.5).astype(np.uint8)).save(os.path.join(shots, "%s_%s_%s.png" % (m, n, t)))
    enough = len(col) >= 2 and sum(1 for d in det if d[1] == "town") >= 2
    chk("ground: detail (%s%s)" % (m, tag), (all((b >= 2 * a and (post or b >= 0.035)) if w == "town" else b >= 0.85 * a for _, w, a, b, _ in det)) if enough else None, "view, surface, medium material, detail, %% of the frame: %s" % det, "town ground: fine contrast >= 2x the medium material's%s (>= 2 views); roads (a photo on both): >= 0.85x" % ("" if post else " and >= 0.035"))
    chk("ground: colour kept (%s%s)" % (m, tag), (all(d <= 6 for _, d, _, _ in col)) if enough else None, "view, worst channel %%, linear means: %s" % col, "<= 6 %")
    chk("ground: same mesh (%s%s)" % (m, tag), (all(a == b for _, a, b in same)) if enough else None, "view, [calls, triangles] medium material / detail: %s" % same, "equal")


# the shading's buffer (half resolution): light left + view depth (m), the picture's rows top first
AO_JS = r"""([spec, bodies, card]) => { const W = window.__LC__.W, T = W.THREE, k = W.kernel, cam = k.camera, r = k.renderer, M = W.map, A = W._ao; const [px, py, pz, tx, ty, tz, fov] = spec, Hd = [];
  const G = (x, z) => (M.groundAt || M.heightAt)(x, z), l = Math.hypot(tx - px, tz - pz), fx = (tx - px) / l, fz = (tz - pz) / l;
  const off = (o) => { if (o && o.visible) { Hd.push(o); o.visible = false; } };
  const at = [[4.2, -0.7], [7, 1.6], [11, -2.4], [18, 0.5]], sel = (W.actors || []).filter((q) => q.obj).slice(0, bodies ? 4 : 0);
  for (const q of (W.actors || [])) { off(q.weaponMesh); off(q.nameTag); off(q.chute); off(q.hand); if (!sel.includes(q)) off(q.obj); }
  if (W._groups && W._groups.loot) off(W._groups.loot); off(W._grassBlades);
  sel.forEach((q, i) => { const [f, s] = at[i], x = px + fx * f - fz * s, z = pz + fz * f + fx * s; q.obj.visible = true; q.obj.position.set(x, G(x, z), z); q.obj.rotation.set(0, i, 0); q.obj.updateMatrixWorld(true); });
  const of = cam.fov; cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(px, py, pz); cam.lookAt(tx, ty, tz); cam.updateMatrixWorld(true); if (M.cullNow) M.cullNow();
  let c = null; if (card) { c = new T.Mesh(new T.PlaneGeometry(400, 400), new T.MeshBasicMaterial({ color: 0x808080, transparent: true, opacity: 1, depthWrite: false, fog: false })); c.position.copy(cam.position).addScaledVector(cam.getWorldDirection(new T.Vector3()), 1); c.quaternion.copy(cam.quaternion); k.scene.add(c); }
  const out = {}, gl = r.getContext(); while (gl.getError()) { /* drain */ }
  const shot = (on) => { A.on = on; A.hook.visible = on; r.shadowMap.needsUpdate = true; k.composer.render(1 / 60); return r.domElement.toDataURL('image/png'); };
  const f0 = A.frames; if (card) out.off = shot(false); out.png = shot(true); out.shaded = A.frames - f0; out.gl = gl.getError();
  const w = A.rtA.width, h = A.rtA.height, b = new Uint8Array(w * h * 4); r.readRenderTargetPixels(A.rtA, 0, 0, w, h, b); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
  out.buf = btoa(t); out.w = w; out.h = h; out.canvas = [r.domElement.width, r.domElement.height];
  if (c) { k.scene.remove(c); c.geometry.dispose(); c.material.dispose(); }
  for (const q of Hd) q.visible = true; cam.fov = of; cam.updateProjectionMatrix(); return out; }"""
# transparent meshes in the scene that three would draw before the hook (renderOrder), and that the hook itself is there
ORDER_JS = r"""() => { const W = window.__LC__.W, A = W._ao, bad = [], names = new Set(); let n = 0; W.scene.traverse((o) => { if (o === A.hook || !o.material) return; for (const m of [].concat(o.material)) if (m.transparent) { n++; names.add(o.name || m.name || m.type); if (o.renderOrder <= A.hook.renderOrder) bad.push(o.name || m.type); } });
  const w = W.map.water, q = W.map.water && [].concat(w.material || (w.children[0] && w.children[0].material) || []); return { n, bad: bad.slice(0, 6), names: [...names].slice(0, 14), hook: A.hook.renderOrder, water: q ? q.map((m) => m && m.transparent) : null }; }"""


def ao_read(s, spec, bodies=False, card=False):
    s.js(WL.SETTLE_JS, 100.0)
    s.js(WL.WALL_PIN_JS, 100.0)
    r = s.js(AO_JS, [spec, bodies, card])
    b = np.frombuffer(base64.b64decode(r["buf"]), np.uint8).reshape(r["h"], r["w"], 4)[::-1].astype(np.float64)
    r["light"], r["depth"] = b[..., 0] / 255, (b[..., 1] + b[..., 2] / 255) / 255 * 90
    return r


def contact_map(chk, s, m):
    vw = GV.load_views()[m]
    WL.view(s, vw["interior"], hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    r = ao_read(s, vw["interior"])
    p1, lo = float(np.percentile(r["light"], 1)), float(r["light"].min())
    chk("contact: corners (%s)" % m, r["shaded"] == 1 and p1 <= 0.72 and lo >= 0.41, "darkest 1 %%: %.3f, least %.3f, mean %.3f, shaded frames %d" % (p1, lo, r["light"].mean(), r["shaded"]), "<= 0.72, >= 0.41")
    WL.view(s, vw["field"], hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    a, b = ao_read(s, vw["field"]), ao_read(s, vw["field"], bodies=True)
    L, D = a["light"], a["depth"]
    g = (D > 4) & (D < 40)
    g[: int(g.shape[0] * 0.5)] = False
    far = D > 89.9
    ok = g.mean() > 0.15 and far.mean() > 0.1
    chk("contact: open ground (%s)" % m, (float(np.median(L[g])) >= 0.99 and float(L[g].mean()) >= 0.975 and float(L[far].min()) == 1.0) if ok else None,
        "median %.4f, mean %.4f over %.0f %% of the frame; sky / far least %.3f" % (np.median(L[g]), L[g].mean(), g.mean() * 100, L[far].min() if far.any() else -1), "median >= 0.99, mean >= 0.975, sky 1")
    body = np.abs(b["depth"] - D) > 0.05                                     # the bodies' own pixels
    near = np.full(D.shape, 1e9)                                             # how far in depth the closest body within a tap's reach is
    bd = np.where(body, b["depth"], np.nan)
    ys, xs = np.nonzero(body)
    if len(ys) < 500:
        chk("contact: no halo (%s)" % m, None, "the bodies fill %d pixels" % len(ys))
    else:
        for dy in range(-60, 61, 4):                                          # (as far as a tap reaches: 56 px + the blur)
            for dx in range(-60, 61, 4):
                near = np.fmin(near, np.abs(np.roll(np.roll(bd, dy, 0), dx, 1) - D))
        # clean background only (light >= 0.98 without the bodies): what a body HIDES from a tuft of grass behind it is not a halo
        ring = ~body & (box(body.astype(float), 24) > 0) & (near > 1.7) & (L >= 0.98)
        d = np.maximum(L - b["light"], 0)[ring]
        chk("contact: no halo (%s)" % m, float(np.percentile(d, 99.9)) <= 0.02 if ring.sum() > 2000 else None, "%d background pixels round the bodies: 99.9th percentile %.4f, max %.4f" % (ring.sum(), np.percentile(d, 99.9) if ring.any() else -1, d.max() if ring.any() else -1), "<= 0.02")
    sp = vw["street"]
    WL.view(s, sp, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    F = {0: [], 1: []}
    dx, dz = sp[3] - sp[0], sp[5] - sp[2]
    for i in range(6):
        w = np.radians(0.03) * i
        q = list(sp)
        q[3], q[5] = sp[0] + dx * np.cos(w) - dz * np.sin(w), sp[2] + dx * np.sin(w) + dz * np.cos(w)
        for on in (0, 1):
            s.js("(v) => { const A = window.__LC__.W._ao; A.on = !!v; A.hook.visible = !!v; return 1; }", on)
            F[on].append(frame(s, q)[0].mean(2))
    c = [float(np.abs(np.diff(np.stack(F[on]), axis=0)).mean()) * 255 for on in (0, 1)]
    chk("contact: steady (%s)" % m, c[1] <= c[0] * 1.12, "frame-to-frame change / 255, off %.3f, on %.3f (%+.1f %%)" % (c[0], c[1], (c[1] / c[0] - 1) * 100), "<= +12 %")


def contact_more(chk, s, m):
    vw = GV.load_views()[m]
    o = s.js(ORDER_JS)
    WL.view(s, vw["interior"], hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    r = ao_read(s, vw["interior"], card=True)
    d = np.abs(np.asarray(WL.decode(r["png"])).astype(int) - np.asarray(WL.decode(r["off"])).astype(int))
    chk("contact: see-through", o["n"] > 3 and not o["bad"] and (o["water"] is None or all(o["water"])) and int(d.max()) == 0 and r["shaded"] == 1, "%s; the card on / off: worst pixel %d / 255" % (json.dumps(o), d.max()), "none before the shading, water see-through, 0")
    rows, ok = [], True
    for w, h in ((1311, 737), (1920, 1080)):
        s.page.set_viewport_size({"width": w, "height": h})
        s.wait_js("(w) => window.__LC__.W.kernel.viewW === w || window.__LC__.W.kernel._viewDirty", 10, 0.1, w)
        s.step_frames(3, 1 / 60, render=True)
        r = ao_read(s, vw["interior"])
        good = r["canvas"] == [w, h] and [r["w"], r["h"]] == [(w + 1) // 2, (h + 1) // 2] and r["gl"] == 0 and r["shaded"] == 1 and np.percentile(r["light"], 1) <= 0.75
        ok &= bool(good)
        rows.append("%d x %d: canvas %s, buffer %d x %d, GL error %d, darkest 1 %% %.3f" % (w, h, r["canvas"], r["w"], r["h"], r["gl"], np.percentile(r["light"], 1)))
    z = list(vw["street"][:6]) + [10]
    WL.view(s, z, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    r = ao_read(s, z)
    ok &= r["gl"] == 0 and r["shaded"] == 1 and float(r["light"].min()) < 0.9 and float(r["light"].mean()) > 0.85
    rows.append("scope 10 degrees: GL error %d, least %.3f, mean %.3f" % (r["gl"], r["light"].min(), r["light"].mean()))
    chk("contact: window / scope", ok, "; ".join(rows), "the canvas, half of it rounded up, no GL error, shading in force")


def settle(s, want, secs=40):
    return s.wait_js("(w) => { const S = window.__LC__.W._gnd; return !!S && !S.busy && S.on === w && !window.__LC__.W._rewarmBusy; }", secs, 0.1, want)


def switching(chk, s):
    rows, ok, rowc, okc = [], True, [], True
    for tier, want in (("medium", False), ("high", True), ("low", False), ("high", True)):
        s.js("(t) => { window.__LC__.W.setGfx('tier', t); return 1; }", tier)
        t = settle(s, want)
        # (low <-> composer re-warms every scene program for the new route: wait until the program count holds still)
        s.wait_js("() => { const n = window.__LC__.W.kernel.renderer.info.programs.length, w = window; if (w.__pn !== n) { w.__pn = n; w.__pt = performance.now(); } return performance.now() - w.__pt > 4000; }", 90, 0.25)
        s.step_frames(3, 1 / 60, render=True)
        a = s.js(STATE_JS)
        s.step_frames(20, 1 / 60, render=True)
        b = s.js(STATE_JS)
        good = t is not None and a["on"] == want and a["hi"] == (a["items"] if want else 0) and b["programs"] == a["programs"]
        # contact shading: high only; medium before any visit to low has no composer (as it boots), low draws straight to the canvas
        post = {"medium": "none", "low": "direct", "high": "composer"}[tier]
        gc = a["post"] == post and a["ao"] == want and (b["aoFrames"] - a["aoFrames"] == (20 if want else 0)) and b["programs"] == a["programs"]
        okc &= gc
        rowc.append("%s: %s, shading %s, %d of 20 frames shaded, programs %d -> %d%s" % (tier, a["post"], a["ao"], b["aoFrames"] - a["aoFrames"], a["programs"], b["programs"], "" if gc else " BAD"))
        ok &= good
        rows.append("%s: detail %s in %s s, programs %d -> %d%s" % (tier, a["on"], t, a["programs"], b["programs"], "" if good else " BAD"))
    chk("ground: tier switch", ok, "; ".join(rows), "the material follows the tier, 0 new programs in the 20 frames after each swap")
    chk("contact: tier switch", okc, "; ".join(rowc), "composer + shading on high only, 0 new programs in the 20 frames after each switch")


def ladder(chk, s):
    """on a ?ladder=1 page (the ladder is off by default under automation); each read follows its set at once, before the controller can move the level itself"""
    p0 = s.js(STATE_JS)["programs"]
    rd = "(n) => { const W = window.__LC__.W, g = W._ladderSet(n, 'gfxcheck'); return { level: g.ladder.level, on: g.ladder.on, k: W._lcU.uLcGndK.value.x }; }"
    lv = s.js("() => window.__LC__.W.getGfx().ladder.stepList.indexOf('ground')")
    rows = [s.js(rd, n) for n in (lv, lv + 1, 0)]                       # the step above it, the step, all quality back
    s.js("(n) => window.__LC__.W._ladderSet(n, 'gfxcheck') && 1", lv + 1)
    s.step_frames(3, 1 / 60, render=True)
    p1 = s.js(STATE_JS)["programs"]
    s.js(rd, lv)
    s.step_frames(3, 1 / 60, render=True)
    p2 = s.js(STATE_JS)["programs"]
    al = s.js("() => window.__LC__.W.getGfx().ladder.stepList.indexOf('ao')")
    ra = []
    for n in (al, al + 1, al):
        s.js("(n) => window.__LC__.W._ladderSet(n, 'gfxcheck') && 1", n)
        a = s.js(STATE_JS)
        s.js("() => { const W = window.__LC__.W; W.kernel.composer.render(1 / 60); return 1; }")
        b = s.js(STATE_JS)
        ra.append([n, b["aoFrames"] - a["aoFrames"], b["programs"]])
    s.js(rd, 0)
    chk("contact: ladder step", al >= 0 and [x[1] for x in ra] == [1, 0, 1] and ra[1][2] == ra[0][2] == ra[2][2], "level, frames shaded of 1, programs: %s" % ra, "shaded 1 / 0 / 1, the same programs")
    ok = lv >= 0 and all(r["on"] for r in rows) and [r["k"] for r in rows] == [1, 0, 1] and p2 == p1
    chk("ground: ladder step", ok, "level %d / %d / 0: %s; programs %d, at the step %d, above it %d" % (lv, lv + 1, rows, p0, p1, p2), "uniform 1 / 0 / 1; the step itself links 0 programs")


def after_high(args, rev, plant):
    """a session booted on HIGH, then set to medium: calls, triangles and picture of two views"""
    a = copy.copy(args)
    a.rev = rev
    with C.Session(a, "w10_gfx") as s:
        if plant and not rev:
            for rel, ed in PLANTS[plant][1]:
                L.serve_patched(s, rel, ed)
        WL.start(s, "high", "ashgrid")
        s.js("() => { window.__LC__.W.setGfx('tier', 'medium'); return 1; }")
        s.wait_js("() => { const S = window.__LC__.W._gnd; return !S || (!S.busy && !S.on); }", 40)
        s.wait_js("() => { const n = window.__LC__.W.kernel.renderer.info.programs.length, w = window; if (w.__pn !== n) { w.__pn = n; w.__pt = performance.now(); } return performance.now() - w.__pt > 4000; }", 90, 0.25)
        out = []
        for n in ("lot", "street"):
            spec = GV.load_views()["ashgrid"][n]
            WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
            I, r = frame(s, spec)
            out.append((n, [r["calls"], r["tris"]], I))
        return out


def lower(args, tier, touch, rev, plant):
    a = copy.copy(args)
    a.rev = rev
    kw = {}
    if touch:
        d = MK.DEVICES["pixel7"]
        kw = {"viewport": {"width": d["w"], "height": d["h"]}, "context_kw": {"device_scale_factor": d["dpr"], "is_mobile": True, "has_touch": True, "user_agent": d["ua"]}, "init_scripts": [MK.PHONE_NO_LOCK]}
    with C.Session(a, "w10_gfx", **kw) as s:
        if plant and not rev:
            for rel, ed in PLANTS[plant][1]:
                L.serve_patched(s, rel, ed)
        track(s)
        WL.start(s, tier, "ashgrid")
        out = {"views": {}}
        for n in ("lot", "street", "field"):
            spec = GV.load_views()["ashgrid"][n]
            WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
            _, r = frame(s, spec)
            out["views"][n] = [r["calls"], r["tris"]]
        out.update(s.js(KEYS_JS))
        out["assets"] = sorted(s.reqs)
        out["blank"] = sum(1 for k in out["keys"] if "-" not in k.split(":")[-1])
        out["state"] = dict(s.js(STATE_JS), req=len(gnd_reqs(s)), mod=s.aojs) if not rev else None
        out["errors"] = [str(e)[:200] for e in s.page_errors][:3] + [str(e)[:200] for e in s.failed][:3]
        return out


def main_fn(v, args):
    plant = args.plant
    if plant and plant not in PLANTS:
        raise C.HarnessError("unknown --plant %r (known: %s)" % (plant, ", ".join(sorted(PLANTS))))
    prow = PLANTS[plant][0] if plant else None
    parts = args.parts.split(",") if args.parts else (["lower"] if plant and plant.endswith("on-medium") else ["contact"] if plant and plant.startswith("contact") else ["ground"] if plant else ["ground", "contact", "lower", "contract"])
    maps = args.maps.split(",") if args.maps else (["ashgrid"] if plant else GV.MAPS)

    def chk(name, ok, detail, expect=None):
        if prow and not name.startswith(prow):
            v.info(name + " (not counted in plant mode)", detail)
        elif ok is None:
            v.cnj(name, detail)
        else:
            v.check(name, ok, detail, expect)

    def errors(s, tag):
        sh = [c[1][:300] for c in s.console if C.is_shader_error(c[0], c[1])]
        er = [c[1][:200] for c in s.console if c[0] == "error"]
        chk("errors (%s)" % tag, not (sh or er or s.page_errors or s.failed), "shader %s, console %s, page %s, failed %s" % (sh[:2], er[:2], s.page_errors[:2], s.failed[:2]), "none")

    def boot(s, tier, m):
        if plant:
            for rel, ed in PLANTS[plant][1]:
                L.serve_patched(s, rel, ed)
        track(s)
        WL.start(s, tier, m)
        s.wait_js("() => { const S = window.__LC__.W._gnd; return !S || !S.busy; }", 30)

    if "ground" in parts:
        for m in maps:
            with C.Session(args, "w10_gfx") as s:
                boot(s, "high", m)
                st = s.js(STATE_JS)
                if not st["on"]:
                    chk("ground: detail (%s)" % m, False, "the detail is not in force on high: %s" % st)
                    continue
                ground_map(v, chk, s, m, args.shots)
                errors(s, m)
            a = copy.copy(args)
            a.base += ("&" if "?" in a.base else "?") + "hipost=0"
            with C.Session(a, "w10_gfx") as s:
                boot(s, "high", m)
                ground_map(v, chk, s, m, None, post=False)
                errors(s, m + ", no post")
        if not plant:                                                   # a page of its own: the medium material has never been linked, and low -> high builds the post composer (the views above are judged as booted)
            with C.Session(args, "w10_gfx") as s:
                boot(s, "high", maps[0])
                switching(chk, s)
                errors(s, "tier switch")
    if "contact" in parts:
        for m in maps:
            with C.Session(args, "w10_gfx") as s:
                boot(s, "high", m)
                if s.wait_js("() => { const A = window.__LC__.W._ao; return !!A && A.ready && A.on; }", 30) is None:
                    chk(prow or "contact: corners (%s)" % m, False, "the contact shading is not in force on high: %s" % s.js(STATE_JS))
                    continue
                contact_map(chk, s, m)
                if m == ("isla_viva" if "isla_viva" in maps else maps[0]):      # (the map with the sea)
                    contact_more(chk, s, m)
                errors(s, "contact " + m)
    if "lower" in parts:
        bad, rows = [], []
        for tier, touch in (("medium", False), ("low", False), ("medium", True)):
            nm = "phone" if touch else tier
            b, n = lower(args, tier, touch, BASE_REV, None), lower(args, tier, touch, BASE_REV if args.null else None, plant)
            n["state"] = n["state"] or dict.fromkeys(("on", "hi", "attr", "req", "layers", "ao", "mod"), 0)
            dif = [k for k in ("views", "keys", "assets", "textures") if b[k] != n[k]]
            st = n["state"]
            own = st["on"] or st["hi"] or st["attr"] or st["req"] or st["layers"] or st["ao"] or st["mod"] or st.get("post") == "composer"
            if dif or own or n["errors"] or b["blank"] or n["blank"]:           # blank = a program whose source could not be read: not a match
                bad.append(nm)
            det = {k: [b[k], n[k]] if k in ("views", "textures") else [sorted(set(b[k]) - set(n[k]))[:12], sorted(set(n[k]) - set(b[k]))[:12], len(b[k]), len(n[k])] for k in dif}
            rows.append("%s: views %s, %d programs, %d textures, %d assets%s%s" % (nm, n["views"], len(n["keys"]), n["textures"], len(n["assets"]), (" DIFFERS " + json.dumps(det)) if dif else "", (" DETAIL PRESENT " + json.dumps(st)) if own else ""))
        chk("lower tiers unchanged", not bad, "; ".join(rows), "medium, low, phone: calls / triangles / programs (GLSL) / textures / requested assets equal to %s, nothing of the detail or the contact shading" % BASE_REV)
        if not plant or plant.endswith("on-medium"):
            b, n = after_high(args, BASE_REV, None), after_high(args, BASE_REV if args.null else None, plant)
            rows = [(x[0], x[1], y[1], round(float((np.abs(x[2] - y[2]).max(2) > 3 / 255).mean()) * 100, 3)) for x, y in zip(b, n)]
            chk("medium after high", all(x[1] == x[2] and x[3] <= 0.1 for x in rows), "view, [calls, triangles] %s / now, %% of pixels off by > 3 / 255: %s" % (BASE_REV, rows), "equal, <= 0.1 %")
    if "contract" in parts:
        with C.Session(args, "w10_gfx") as s:
            boot(s, "ultra", "ashgrid")
            st = s.js(STATE_JS)
            chk("contract: ultra", st["on"] and st["hi"] == st["items"] == 2 and st["layers"] == 4 and st["aniso"] == st["wantAniso"] and len(gnd_reqs(s)) == 2, "%s; requested %s" % (json.dumps(st), gnd_reqs(s)), "in force on both meshes, 4 layers, the tier's anisotropy")
            q = s.js("() => { const W = window.__LC__.W; return { gfx: W._gfx.ao, tier: W._ao && W._ao.tier, taps: W._ao && +W._ao.mAO[W._ao.tier].defines.TAPS, high: W._ao && +W._ao.mAO.high.defines.TAPS, frames: W._ao && W._ao.frames }; }")
            chk("contract: ultra contact shading", q["gfx"] == q["tier"] == "ultra" and q["taps"] > q["high"] and q["frames"] > 0, json.dumps(q), "in force at its own quality, more taps than high")
            errors(s, "ultra")
        a = copy.copy(args)
        a.base += ("&" if "?" in a.base else "?") + "ladder=1"
        with C.Session(a, "w10_gfx") as s:
            boot(s, "high", "ashgrid")
            ladder(chk, s)
            errors(s, "ladder")
        a = copy.copy(args)
        a.base += ("&" if "?" in a.base else "?") + "gnddetail=0"
        with C.Session(a, "w10_gfx") as s:
            boot(s, "high", "ashgrid")
            st = s.js(STATE_JS)
            steps = s.js("() => window.__LC__.W.getGfx().ladder.stepList")
            chk("contract: ?gnddetail=0", not (st["on"] or st["hi"] or st["attr"] or gnd_reqs(s)) and "ground" not in steps, "%s; requested %s; ladder %s" % (json.dumps(st), gnd_reqs(s), steps), "off: no material, no request, no attribute, no ladder step")
            errors(s, "gnddetail=0")
        for sw, post in (("ao=0", "composer"), ("hipost=0", "none")):
            a = copy.copy(args)
            a.base += ("&" if "?" in a.base else "?") + sw
            with C.Session(a, "w10_gfx") as s:
                boot(s, "high", "ashgrid")
                st = s.js(STATE_JS)
                steps = s.js("() => window.__LC__.W.getGfx().ladder.stepList")
                chk("contract: ?" + sw, st["post"] == post and not st["ao"] and not s.aojs and "ao" not in steps, "%s; module requests %d; ladder %s" % (json.dumps(st), s.aojs, steps), "%s, no shading, not fetched, no ladder step" % post)
                errors(s, sw)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--plant", default=None)
    ap.add_argument("--parts", default=None, help="ground,contact,lower,contract")
    ap.add_argument("--maps", default=None)
    ap.add_argument("--null", action="store_true", help="part lower: BASE_REV against itself (the instrument's own control, must PASS)")
    ap.add_argument("--shots", default=os.path.join(C.SHOTS, "w10_gfx"))
    args = ap.parse_args()
    args.width, args.height = 1920, 1080
    return C.run_gate("w10_gfx", lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
