#!/usr/bin/env python
"""trees - the real trees, bushes and tufts of desktop HIGH / ULTRA (lane gfx-trees, 2026-12-21; gate w10_trees). Owner: better graphics on high and ultra,
medium / low / phones untouched, and never a fairness difference between tiers. The drawing is runtime/3d/royale/trees.js + assets/props/trees_hd/.

    python _harness/p23/trees.py --disk                             # files + live rows (one Chrome at a time; ~10 min)
    python _harness/p23/trees.py --disk --part files                # no browser (~1 min)
    python _harness/p23/trees.py --disk --plant <name>              # MUST FAIL:
      fat-crown     the mid level drawn 1.25 x as wide (the picture hides more than the medium one)          - silhouette
      bare-bush     the bush's leaves 25 % smaller (medium hides a player the new bush shows)                - silhouette
      collider      trees.js widens the trunk colliders of the map it dresses                                 - colliders
      offset        every new tree drawn 0.6 m beside its trunk                                               - placement
      on-medium     the module made on medium too                                                             - medium / touch identical
      stuck         a drop to medium leaves the new trees drawn                                               - switch
      cold-program  the program of a level changes once the match runs                                        - programs
      loot-hidden   tufts at full size on top of loot                                                         - loot

Rows:
  silhouette [kind]  files only: the shipped levels against the shipped original prop, orthographic, alpha-tested at 0.5, 12 yaws, 2.5 cm pixels. Every level:
                     crown width 0.93-1.12 x, top within -0.10 / +0.05 m, the band a standing player fills (0-1.9 m over the ground) covers 0.84-1.16 x the
                     original's area (mean) and the whole outline covers >= 80 % of the original's (palm >= 62 %: fronds, not slabs; bush >= 95 %)
  triangles          near <= 3,500, mid <= 1,000, far <= 450
  colliders          one seed: every collider of the map (box, kind, hp) hashes the same on high with the new trees, on high with ?trees=0 and on medium;
                     concealAt answers the same at 4,000 points
  placement          every instance trees.js draws stands on its prop's own spot, yaw and scale (<= 1 mm), and every prop in range is drawn once
  medium / low / touch identical
                     against BASE_REV (the build before this lane): the same view draws the same pixels (<= 0.001 %), calls and triangles; the same set of program
                     keys; the same files requested; trees.js / trees_hd never requested; no object of the module in the scene
  switch             medium -> high -> ultra -> medium -> high inside one match: on high / ultra the new trees draw and the old ones do not; back on medium
                     the frame is the one the same steps draw with ?trees=0 (pixels <= 0.001 %; calls and triangles also as before)
  programs           no program is linked in 90 rendered frames around the map after the new trees have come in, at match start and after a mid-match raise
  loot               no tuft at more than half its size within 1.6 m of a loot or chest spot in the ring; no new tuft taller than the tallest old one
  errors             0 page / console errors, 0 failed requests
Exit 0 pass / 1 fail / 2 could-not-judge.
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import re
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402
import waterlook as WL  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

BASE_REV = "c4fa8f791"       # the build before this lane (the house flicker fix); NEVER moves
KINDS = {"tree": 6.5, "pine": 8, "birch": 7, "palm": 7, "bush": 1.4}      # maps.js baseH (bush: its largest dimension)
TRIS = (3500, 1000, 450)
COVER = {"palm": 0.62, "bush": 0.95}
T, M = "runtime/3d/royale/trees.js", "runtime/3d/royale/maps.js"
FILE_PLANTS = {"fat-crown": (1, 1.25, "xz"), "bare-bush": (0, 0.75, "leaf")}
PLANTS = {
    "collider": [(T, [("  let want = true, dead = false, fx = 1e9, fz = 1e9;", "  let want = true, dead = false, fx = 1e9, fz = 1e9; W.__treePlant = 0.3;")]),
                 (M, [("    colliders, queryColliders, destroyProp,", "    colliders: W.__treePlant ? colliders.map((c) => (/tree|pine|palm|birch/.test(c.prop || '') ? Object.assign({}, c, { maxX: c.maxX + W.__treePlant }) : c)) : colliders, queryColliders, destroyProp,")])],
    "offset": [(T, [("_p.set(it.x, it.y, it.z)", "_p.set(it.x + 0.6, it.y, it.z)")])],
    "on-medium": [(M, [('const hd = (t) => !treesOff && (t === "high" || t === "ultra") && !(W._gfx && W._gfx.touch);', "const hd = (t) => !treesOff;")])],
    "stuck": [(T, [("T.on = want; if (want) { T.fade = 1; uIn.x = 1; } else hide();", "T.on = true;")])],
    "cold-program": [(T, [('m.customProgramCacheKey = () => "lc-trees-1";', 'm.customProgramCacheKey = () => "lc-trees-1" + (W0.on ? "b" : ""); setInterval(() => { if (W0.on) m.version++; }, 200);'),
                          ("function leafMaterial(ctx, U) {", "const W0 = { get on() { const W = window.__LC__ && window.__LC__.W; return !!(W && W.__treesIn); } };\nfunction leafMaterial(ctx, U) {")])],
    "loot-hidden": [(M, [("(clLoot !== null && lootNear(x, z) ? 0.45 : 1)", "1")])],
}


# ───────────────────────── files: the silhouettes ─────────────────────────
def glb(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    B = b[28 + n:]

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        o = v.get("byteOffset", 0) + a.get("byteOffset", 0)
        dt = np.dtype({5126: "<f4", 5125: "<u4", 5123: "<u2", 5122: "<i2", 5121: "u1", 5120: "i1"}[a["componentType"]])
        c = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        st = v.get("byteStride", 0) or dt.itemsize * c
        q = np.lib.stride_tricks.as_strided(np.frombuffer(B, "u1", (a["count"] - 1) * st + dt.itemsize * c, o), (a["count"], dt.itemsize * c), (st, 1)).copy()
        r = q.view(dt).reshape(a["count"], c)
        if a.get("normalized"):
            r = r.astype(float) / np.iinfo(dt).max
        return r
    return j, acc


def node_mat(nd):
    m = np.eye(4)
    if "matrix" in nd:
        return np.array(nd["matrix"], float).reshape(4, 4).T
    x, y, z, w = nd.get("rotation", [0, 0, 0, 1])
    r = np.array([[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)], [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)], [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]])
    m[:3, :3] = r * np.asarray(nd.get("scale", [1, 1, 1]), float)[None]
    m[:3, 3] = nd.get("translation", [0, 0, 0])
    return m


def meshes(path):
    """every primitive in the file's own scene space: [(mesh node name, V, T, attributes accessor dict, acc)]"""
    j, acc = glb(path)
    out = []

    def walk(i, P):
        nd = j["nodes"][i]
        W = P @ node_mat(nd)
        if "mesh" in nd:
            for p in j["meshes"][nd["mesh"]]["primitives"]:
                v = acc(p["attributes"]["POSITION"]).astype(float)
                out.append((nd.get("name", ""), v @ W[:3, :3].T + W[:3, 3], acc(p["indices"]).reshape(-1, 3).astype(int), p["attributes"], acc))
        for c in nd.get("children", []):
            walk(c, W)
    for r in j["scenes"][j.get("scene", 0)]["nodes"]:
        walk(r, np.eye(4))
    return out


def original(kind):
    """the prop as maps.js draws it at it.s = 1: normalised to its base height, base at y = 0"""
    V, Tr, k = [], [], 0
    for _n, v, t, _a, _c in meshes(os.path.join(C.ROOT, "assets", "props", kind + ".glb")):
        V.append(v)
        Tr.append(t + k)
        k += len(v)
    V, Tr = np.vstack(V), np.vstack(Tr)
    sz = V.max(0) - V.min(0)
    n = KINDS[kind] / (sz.max() if kind == "bush" else sz[1])
    V = V * n
    V[:, 1] -= V[:, 1].min()
    return V, Tr


def raster(v, t, yaw, box, px, uv=None, al=None, solid=None):
    c, s = np.cos(yaw), np.sin(yaw)
    X = (v[:, 0] * c + v[:, 2] * s - box[0]) / px
    Y = (v[:, 1] - box[1]) / px
    Wd, Hg = int((box[2] - box[0]) / px), int((box[3] - box[1]) / px)
    Mk = np.zeros((Hg, Wd), bool)
    for a, b, d in t:
        x0, x1, x2, y0, y1, y2 = X[a], X[b], X[d], Y[a], Y[b], Y[d]
        D = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0)
        if abs(D) < 1e-9:
            continue
        i0, i1 = max(0, int(min(x0, x1, x2))), min(Wd, int(max(x0, x1, x2)) + 2)
        j0, j1 = max(0, int(min(y0, y1, y2))), min(Hg, int(max(y0, y1, y2)) + 2)
        if i1 <= i0 or j1 <= j0:
            continue
        gx, gy = np.meshgrid(np.arange(i0, i1) + .5, np.arange(j0, j1) + .5)
        u = ((gx - x0) * (y2 - y0) - (x2 - x0) * (gy - y0)) / D
        w = ((x1 - x0) * (gy - y0) - (gx - x0) * (y1 - y0)) / D
        m = (u >= 0) & (w >= 0) & (u + w <= 1)
        if al is not None and not solid[a]:
            q = uv[a] + u[..., None] * (uv[b] - uv[a]) + w[..., None] * (uv[d] - uv[a])
            h = al.shape[0]
            m &= al[np.clip((q[..., 1] * h).astype(int), 0, h - 1), np.clip((q[..., 0] * h).astype(int), 0, h - 1)]
        Mk[j0:j1, i0:i1] |= m
    return Mk


def silhouettes(kind, plant=None, nyaw=12, px=.025):
    V, Tr = original(kind)
    d = os.path.join(C.ROOT, "assets", "props", "trees_hd")
    al = np.asarray(Image.open(os.path.join(d, kind + ".webp")).convert("RGBA"))[..., 3] > 127
    r = np.hypot(V[:, 0], V[:, 2]).max() + 1.2
    box = (-r, 0, r, V[:, 1].max() + .8)
    ya = [k * 2 * np.pi / nyaw for k in range(nyaw)]
    O = [raster(V, Tr, a, box, px) for a in ya]
    out = []
    ms = sorted(meshes(os.path.join(d, kind + "_hd.glb")), key=lambda m: m[0])
    for lod, (_n, v, t, at, acc) in enumerate(ms):
        uv, tr = acc(at["TEXCOORD_0"]).astype(float), acc(at["_TREE"]).astype(float)
        leaf, solid = tr[:, 1] > .5, tr[:, 3] > .5
        if plant and plant[0] == lod and plant[2] == "xz":
            v = v * np.array([plant[1], 1, plant[1]])
        if plant and plant[2] == "leaf" and kind == "bush":
            v = v.copy()
            c = v[leaf].mean(0)
            v[leaf] = c + (v[leaf] - c) * plant[1]
        rows = []
        for a, o in zip(ya, O):
            N = raster(v, t, a, box, px, uv, al, solid)
            band = np.arange(o.shape[0]) * px < 1.9
            wd = lambda q: (lambda z: (z[-1] - z[0]) if len(z) else 0)(np.nonzero(q.sum(0) > 2)[0])
            top = lambda q: np.nonzero(q.sum(1) > 1)[0].max() * px
            rows.append((wd(N) / wd(o), top(N) - top(o), N[band].sum() / max(1, o[band].sum()), (N & o).sum() / o.sum()))
        m = np.array(rows).mean(0)
        out.append({"lod": lod, "tris": len(t), "width": round(m[0], 3), "dTop": round(m[1], 3), "body": round(m[2], 3), "covered": round(m[3], 3)})
    return out


def part_files(v, plant):
    fp = FILE_PLANTS.get(plant)
    tris = {}
    for kind in KINDS:
        rows = silhouettes(kind, fp)
        tris[kind] = [q["tris"] for q in rows]
        ok = len(rows) == 3 and all(.93 <= q["width"] <= 1.12 and -.10 <= q["dTop"] <= .05 and .84 <= q["body"] <= 1.16 and q["covered"] >= COVER.get(kind, .80) for q in rows)
        v.check("silhouette [%s]" % kind, ok, rows, "width .93-1.12, top -.10/+.05 m, body band .84-1.16, covered >= %.2f" % COVER.get(kind, .80))
    v.check("triangles", all(a <= b for t in tris.values() for a, b in zip(t, TRIS)), tris, "near / mid / far <= %s" % (TRIS,))


# ───────────────────────── live ─────────────────────────
WORLD_JS = r"""() => { const W = window.__LC__.W, M = W.map; let h = 2166136261; const mix = (n) => { h ^= Math.round(n * 1000) | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; };
  for (const c of M.colliders) { mix(c.minX); mix(c.maxX); mix(c.minY); mix(c.maxY); mix(c.minZ); mix(c.maxZ); mix(c.hp || 0); for (const q of String(c.prop || '')) mix(q.charCodeAt(0)); }
  const cols = (h >>> 0).toString(16); h = 2166136261; let hid = 0; const P = M.propInstances.bush || [];
  for (let i = 0; i < 4000; i++) { const b = P[i % Math.max(1, P.length)] || { x: 0, z: 0 }, a = i * 2.39996, r = (i % 40) * 0.08, x = b.x + Math.cos(a) * r, z = b.z + Math.sin(a) * r;
    const q = M.concealAt ? M.concealAt(x, z, M.heightAt(x, z) + 0.7) : null, n = typeof q === 'number' ? q : q ? 1 : 0; mix(n); if (n) hid++; }
  return { n: M.colliders.length, cols, conceal: (h >>> 0).toString(16), hid }; }"""
PLACE_JS = r"""() => { const W = window.__LC__.W, T = W._treesHD; if (!T) return null; W.map.cullNow(); const cam = W.camera.position; let worst = 0, drawn = 0, orphan = 0, miss = 0, twice = 0;
  for (const kd in T.kinds) { const k = T.kinds[kd], P = W.map.propInstances[kd] || [], C = (W.map.coverInstances && W.map.coverInstances[kd]) || [], L = P.concat(C), at = new Map(); L.forEach((t, i) => at.set(Math.round(t.x) + ',' + Math.round(t.z), (at.get(Math.round(t.x) + ',' + Math.round(t.z)) || []).concat(i)));
    const seen = new Map();
    for (let l = 0; l < 3; l++) { const im = k.lods[l].im, e = im.instanceMatrix.array; for (let j = 0; j < im.count; j++) { const o = j * 16, x = e[o + 12], y = e[o + 13], z = e[o + 14]; let b = null, bd = 9;
        for (let dx = -1; dx < 2; dx++) for (let dz = -1; dz < 2; dz++) for (const i of at.get((Math.round(x) + dx) + ',' + (Math.round(z) + dz)) || []) { const t = L[i], d = Math.hypot(t.x - x, t.y - y, t.z - z); if (d < bd) { bd = d; b = i; } }
        if (b == null) { if (!k.list.some((t) => !L.includes(t) && Math.hypot(t.x - x, t.y - y, t.z - z) < 1e-2)) orphan++; continue; } drawn++; const t = L[b], s = Math.hypot(e[o], e[o + 1], e[o + 2]), far = Math.hypot(x - cam.x, y - cam.y, z - cam.z) > 1000;
        worst = Math.max(worst, bd, far ? 0 : Math.abs(s - t.s), far ? 0 : Math.abs(e[o] / s - Math.cos(t.ry || 0)), far ? 0 : Math.abs(-e[o + 2] / s - Math.sin(t.ry || 0))); if (!seen.has(b)) seen.set(b, []); seen.get(b).push(l); } }
    for (const [i, ls] of seen) if (new Set(ls).size !== ls.length) twice++;
    const V = new W.THREE.Vector3(); L.forEach((t, i) => { if (t.dead || seen.has(i)) return; V.set(t.x, t.y + 1, t.z); const d = V.distanceTo(cam); V.project(W.camera); if (d < 500 && V.z < 1 && Math.abs(V.x) < 1 && Math.abs(V.y) < 1) miss++; }); }
  return { drawn, worst: +worst.toFixed(5), orphan, twice, miss }; }"""
TIER_JS = r"""() => { const W = window.__LC__.W, r = W.kernel.renderer, g = W._groups.map, old = {}; let hd = 0, hdMeshes = 0;
  g.traverse((o) => { if (o.userData && o.userData.lcCulled && /^(tree|pine|birch|palm|bush)$/.test(o.userData.lcCulled)) old[o.userData.lcCulled] = (old[o.userData.lcCulled] || 0) + o.count; if (/^trees-hd:/.test(o.name)) { hdMeshes++; hd += o.count; } });
  return { tier: W.gfxTier, old, hd, hdMeshes, handle: !!W._treesHD, state: W._treesHD && W._treesHD.state, fade: W._treesHD && W._treesHD.fade, err: W._treesHD && W._treesHD.error }; }"""
PROG_JS = r"""() => window.__LC__.W.kernel.renderer.info.programs.map((p) => p.name + '|' + p.cacheKey.length + '|' + p.cacheKey)"""
LOOT_JS = r"""() => { const W = window.__LC__.W, T = W.THREE, cl = W._groups.map.children.find((o) => o.name === 'clutter'), e = cl.instanceMatrix.array, P = W.map.lootPoints.concat(W.map.chestPoints || []); cl.geometry.computeBoundingBox(); const hy = cl.geometry.boundingBox.max.y;
  let near = 0, big = 0, top = 0; for (let i = 0; i < cl.count; i++) { const o = i * 16, s = Math.hypot(e[o], e[o + 1], e[o + 2]); top = Math.max(top, s * hy); for (const p of P) if ((p.x - e[o + 12]) ** 2 + (p.z - e[o + 14]) ** 2 < 2.56) { near++; if (s > 0.66) big++; break; } }
  return { tufts: cl.count, near, big, tallest: +top.toFixed(3) }; }"""
VIEWS_JS = r"""() => { const W = window.__LC__.W, M = W.map, P = M.propInstances, out = []; const A = (P.tree || []).concat(P.palm || [], P.pine || []);
  for (let n = 0; n < A.length && out.length < 3; n += Math.max(1, Math.floor(A.length / 40))) { const t = A[n]; if (t.y < M.waterY + 1.5) continue; for (let i = 0; i < 8; i++) { const a = i * 0.785, x = t.x + Math.cos(a) * 14, z = t.z + Math.sin(a) * 14, y = M.heightAt(x, z);
      if (y < M.waterY + 1 || M.queryColliders(x, z, 2, []).length || M.losBlocked(x, y + 2, z, t.x + Math.cos(a) * 2, t.y + 2, t.z + Math.sin(a) * 2)) continue; out.push([x, y + 2.2, z, t.x, t.y + 2.4, t.z, 60]); break; } }
  return out; }"""
UPD_JS = "() => { const W = window.__LC__.W; for (let k = 0; k < 2; k++) for (const f of W._mapUpdaters) { try { f(0.6, 100); } catch (e) {} } return 1; }"


def watch(s):
    """every request the page makes, from now on (the page's own resource-timing buffer holds 250 entries and overflows during the boot)"""
    s.reqs = set()
    s.page.on("request", lambda r: s.reqs.add(re.sub(r"^.*?/(assets|runtime|sim)/", r"\1/", r.url.split("?")[0])))


def requests(s):
    return sorted(s.reqs)


def view(s, spec, settle_view=False):
    if settle_view:
        WL.view(s, spec, hide=["loot", "portals", "doors"], settle=100.0, wall_t=100.0)
    s.js("([p]) => { const c = window.__LC__.W.kernel.camera; c.position.set(p[0], p[1], p[2]); c.lookAt(p[3], p[4], p[5]); c.updateMatrixWorld(true); return 1; }", [spec])
    s.js(UPD_JS)
    s.js("() => { window.__LC__.W.map.cullNow(); return 1; }")
    s.js(WL.WALL_PIN_JS, 100.0)
    r = s.js(WL.RENDER_JS, [spec, ["loot", "portals", "doors"], None])
    r["A"] = WL.decode(r.pop("png"))
    return r


def px_diff(a, b):
    return 100.0 * float((np.abs(a - b).max(axis=2) > 0).mean())


def trees_in(s, budget=150, rounds=None):
    """step until the new trees are fully in (they load while the match runs); rounds: exactly so many steps (the control run)"""
    for n in range(rounds or budget):
        s.step_frames(4, 1 / 30, render=True)
        t = s.js(TIER_JS)
        t["rounds"] = n + 1
        if rounds is None and (t["state"] == "failed" or (t["state"] == "on" and t["fade"] == 1)):
            break
        s.sleep(0.4)
    s.js("() => { window.__LC__.W.__treesIn = 1; return 1; }")
    s.sleep(0.5)
    return dict(s.js(TIER_JS), rounds=n + 1)


def roam(s, views):
    """90 rendered frames over the views at 3 distances: the set of programs linked meanwhile"""
    p0 = set(s.js(PROG_JS))
    for sp in views:
        for back in (0, 30, 110):
            q = list(sp)
            dx, dz = sp[0] - sp[3], sp[2] - sp[5]
            q[0] += dx / 14 * back
            q[2] += dz / 14 * back
            q[1] += back * .2
            view(s, q)
            s.step_frames(9, 1 / 30, render=True)
    return [k[:90] for k in set(s.js(PROG_JS)) - p0]


TOUCH_KW = {"device_scale_factor": 2, "is_mobile": True, "has_touch": True,
            "user_agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"}


def tier_run(args, tier, map_id, plant, touch=False, views=None):
    kw = {"context_kw": dict(TOUCH_KW), "viewport": {"width": 915, "height": 412}} if touch else {}
    with C.Session(args, "w10_trees_" + tier, **kw) as s:
        watch(s)
        plant(s)
        WL.start(s, tier, map_id)
        s.step_frames(30, 1 / 30, render=True)
        s.sleep(2)
        s.step_frames(30, 1 / 30, render=True)
        views = views or s.js(VIEWS_JS)
        fr = [view(s, sp, True) for sp in views]
        return {"views": views, "A": [f["A"] for f in fr], "calls": [f["calls"] for f in fr], "tris": [f["tris"] for f in fr], "progs": sorted(set(s.js(PROG_JS))),
                "req": requests(s), "state": s.js(TIER_JS), "world": s.js(WORLD_JS), "diag": C.diag_problems(s.diagnostics(), rig=False)}


def part_identical(args, v, name, tier, map_id, plant, touch=False):
    b = copy.copy(args)
    b.rev, b.disk, b.plant = BASE_REV, True, None
    stem = os.path.join(C.REPORTS, "w10_trees_base_%s_%s_%s" % (BASE_REV, name, map_id))
    if os.path.exists(stem + ".json"):
        base = json.load(open(stem + ".json"))
        z = np.load(stem + ".npz")
        base["A"] = [z["a%d" % i] for i in range(len(base["views"]))]
    else:
        base = tier_run(b, tier, map_id, lambda s: None, touch)
        os.makedirs(C.REPORTS, exist_ok=True)
        np.savez_compressed(stem + ".npz", **{"a%d" % i: a for i, a in enumerate(base["A"])})
        json.dump({k: q for k, q in base.items() if k != "A"}, open(stem + ".json", "w"))
    now = tier_run(args, tier, map_id, plant, touch, base["views"])
    d = [round(px_diff(a, c), 5) for a, c in zip(now["A"], base["A"])]
    new_req = [r for r in now["req"] if r not in base["req"]]
    ours = [r for r in now["req"] if "trees_hd" in r or r.endswith("royale/trees.js")]
    key = lambda p: (lambda q: q[0] + "|" + q[2].replace("\r", ""))(p.split("|", 2))     # (a key holds the source of the material's hook: the base comes from git with LF, the disk copy has CRLF)
    prog = sorted(set(map(key, now["progs"])) ^ set(map(key, base["progs"])))
    ok = len(d) >= 2 and max(d) <= .001 and now["calls"] == base["calls"] and now["tris"] == base["tris"] and not ours and not prog and not now["state"]["handle"] and not now["state"]["hdMeshes"]
    v.check("%s identical to %s" % (name, BASE_REV), ok, {"pixels %": d, "calls": [now["calls"], base["calls"]], "tris": [now["tris"], base["tris"]], "programs differ": [p[:80] for p in prog[:4]], "nPrograms": len(now["progs"]),
            "trees files": ours, "other new requests": new_req[:6], "state": now["state"]}, "pixels <= .001 %, same calls / triangles / programs, no trees file")
    return now


def part_live(args, v, map_id, plant):
    off = copy.copy(args)
    off.base = args.base + ("&" if "?" in args.base else "?") + "trees=0"
    with C.Session(off, "w10_trees_off") as s:
        watch(s)
        WL.start(s, "high", map_id)
        w_off = s.js(WORLD_JS)
        off_state = s.js(TIER_JS)
        off_req = [r for r in requests(s) if "trees" in r]
    with C.Session(args, "w10_trees_high") as s:
        watch(s)
        plant(s)
        WL.start(s, "high", map_id)
        views = s.js(VIEWS_JS)
        if len(views) < 2:
            raise C.EnvFailure("no open view of a tree on %s" % map_id)
        p0 = set(s.js(PROG_JS))
        st = trees_in(s)
        late = [k[:90] for k in set(s.js(PROG_JS)) - p0]
        dl = [r for r in requests(s) if "trees_hd" in r]
        v.check("the new trees come in on high", st["state"] == "on" and st["hdMeshes"] >= 8 and len(dl) >= 7, dict(st, files=len(dl)))
        w_on = s.js(WORLD_JS)
        more = roam(s, views)
        pl = []
        for sp in views:
            view(s, sp)
            pl.append(s.js(PLACE_JS))
        view(s, views[0])
        hi = s.js(TIER_JS)
        loot = None
        spot = s.js("() => { const M = window.__LC__.W.map, H = M.houses || []; const c = M.lootPoints.filter((p) => p.house == null && Math.abs(p.y - M.heightAt(p.x, p.z)) < 0.6); let b = null, bn = -1; for (const p of c) { const n = c.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < 40).length; if (n > bn) { bn = n; b = p; } } return b && [b.x, b.y + 2, b.z, b.x + 9, b.y, b.z + 9, 60]; }")
        if spot:
            view(s, spot)
            loot = s.js(LOOT_JS)
        v.check("programs: none linked after the warm-up [match start]", not late and not more, {"while coming in": late, "roaming": more})
        v.check("placement", all(q and q["drawn"] > 0 and q["worst"] <= .001 and not q["orphan"] and not q["twice"] and not q["miss"] for q in pl), pl, "worst <= 1 mm, no orphan / double / missing")
        if loot is None or loot["near"] < 1:
            v.cnj("loot", "no tuft near a loot spot in the ring: %s" % loot)
        else:
            v.check("loot", loot["big"] == 0 and loot["tallest"] <= .653, loot, "no full tuft within 1.6 m of loot; tallest <= 0.65 m")
        v.check("high: the old models rest", hi["hd"] > 0 and sum(hi["old"].values()) == 0, hi)
        L.errors_row(v, s, "0 errors [high]")
    def switch(s, rounds=None):
        """medium -> high -> ultra -> medium -> high in one match -> (first medium frame, medium again, tier log, programs)"""
        a0 = view(s, views[0], True)
        a0 = view(s, views[0])
        log = []
        setg = lambda t: s.js("(t) => { window.__LC__.W.setGfx('tier', t); return 1; }", t)
        setg("high")
        s.js("() => { window.__LC__.W.__treesIn = 0; return 1; }")
        log.append(trees_in(s, rounds=rounds))
        s.step_frames(20, 1 / 30, render=True)
        more = roam(s, views)
        view(s, views[0])
        log.append(s.js(TIER_JS))
        setg("ultra")
        view(s, views[0])
        log.append(s.js(TIER_JS))
        setg("medium")
        view(s, views[0])
        a1 = view(s, views[0])
        log.append(s.js(TIER_JS))
        setg("high")
        view(s, views[0])
        log.append(s.js(TIER_JS))
        return a0, a1, log, more

    with C.Session(args, "w10_trees_switch") as s:
        watch(s)
        plant(s)
        WL.start(s, "medium", map_id)
        w_med = s.js(WORLD_JS)
        a0, a1, log, more = switch(s)
        v.check("programs: none linked after a mid-match raise", not more, more)
        L.errors_row(v, s, "0 errors [switch]")
    # the match moves on meanwhile (bots, birds, water: ~.55 % of the pixels with no tier change at all), so the control is the same switch, step for step, without
    # this lane's trees: back on medium the two must be the same picture
    with C.Session(off, "w10_trees_switch_off") as s:
        WL.start(s, "medium", map_id)
        b0, b1, _, _ = switch(s, log[0]["rounds"])
    on = lambda q: q["hd"] > 0 and sum(q["old"].values()) == 0
    d0, d1 = round(px_diff(a0["A"], b0["A"]), 5), round(px_diff(a1["A"], b1["A"]), 5)
    v.check("switch: medium -> high -> ultra -> medium -> high", on(log[1]) and on(log[2]) and log[3]["hd"] == 0 and sum(log[3]["old"].values()) > 0 and on(log[4])
            and a0["calls"] == a1["calls"] == b1["calls"] and a0["tris"] == a1["tris"] == b1["tris"] and d0 <= .001 and d1 <= .001,
            {"medium first, against ?trees=0: pixels %": d0, "medium again, against ?trees=0: pixels %": d1, "calls": [a0["calls"], a1["calls"], b1["calls"]], "tris": [a0["tris"], a1["tris"], b1["tris"]], "states": log[1:]},
            "drawn on high / ultra, gone on medium; both medium frames the ones ?trees=0 draws (<= .001 %)")
    v.check("?trees=0 keeps the old models on high", not off_state["handle"] and not off_req, {"state": off_state, "requests": off_req})
    v.check("colliders and hiding places: the same on every tier", w_on == w_off == w_med and w_on["n"] > 100 and w_on["hid"] > 100, {"high": w_on, "high, old models": w_off, "medium": w_med}, "identical hashes, > 100 of the 4,000 points hidden")


def main():
    ap = argparse.ArgumentParser()
    L.add_args(ap, plants=list(PLANTS) + list(FILE_PLANTS))
    ap.add_argument("--part", default="files,live,identical")
    ap.add_argument("--map", default="isla_viva")
    ap.add_argument("--tiers", default="medium,low,touch")
    args = L.parse(ap)
    parts = args.part.split(",")

    def plant(s):
        for rel, edits in PLANTS.get(args.plant, []):
            L.serve_patched(s, rel, edits)

    def body(v):
        if "files" in parts:
            part_files(v, args.plant)
        if "live" in parts:
            part_live(args, v, args.map, plant)
        if "identical" in parts:
            for t in args.tiers.split(","):
                part_identical(args, v, t, "high" if t == "touch" else t, args.map, plant, touch=t == "touch")

    return C.run_gate("w10_trees", body, args)


if __name__ == "__main__":
    sys.exit(main())
