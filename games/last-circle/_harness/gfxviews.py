#!/usr/bin/env python
"""gfxviews - the pinned chase-camera views of the graphics work (w10_gfx, owner 2026-12-21) with pictures and GPU frame costs.

    python _harness/gfxviews.py --disk --find                              # search the views on every map, write fixtures/gfx_views.json
    python _harness/gfxviews.py --rev c4fa8f791 --tiers high,ultra --tag base   # pictures + GPU cost of every pinned view
    python _harness/gfxviews.py --disk --ab gnd --tiers high               # paired A/B (one session, the switch flipped every frame)

Views (seed 7, the third-person camera: eye 1.6 m, boom 4.2 m, 0.7 m right): street, alley (between two houses), lot (looking down at a parcel),
field (open country), interior (a doorway). Shots go to --shots (default F:/lc_p23/r9/gfx/shots/<tag>). Information only: gfxcheck.py judges."""
from __future__ import annotations

import argparse
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(HERE, "p23"))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402
import waterlook as WL  # noqa: E402
import bldlook as BL  # noqa: E402

FIX = os.path.join(HERE, "fixtures", "gfx_views.json")
MAPS = ["ashgrid", "isla_viva", "deepwood"]
NAMES = ["street", "alley", "lot", "field", "interior"]

FIND_JS = r"""(pref) => { const W = window.__LC__.W, M = W.map; const G = (x, z) => (M.groundAt || M.heightAt)(x, z), fov = W.kernel.camera.fov, HS = M.houses || [];
  const wy = typeof M.waterY === 'number' ? M.waterY : -1e9, out = {};
  const solid = (x, y, z, r) => M.queryColliders(x, z, r, []).some((q) => y > q.minY && y < q.maxY + 0.3 && x > q.minX - r && x < q.maxX + r && z > q.minZ - r && z < q.maxZ + r);
  const tp = (px, pz, fx, fz, pitch) => { const l = Math.hypot(fx, fz); fx /= l; fz /= l; const cx = px - fx * 4.2 - fz * 0.7, cz = pz - fz * 4.2 + fx * 0.7, y = G(px, pz) + 1.6 - Math.sin(pitch) * 4.2;
    return [cx, y, cz, cx + fx * 40, y + Math.tan(pitch) * 40, cz + fz * 40, fov]; };
  const clear = (sp, fx, fz, n) => { for (const up of [0, 1.2, 2.4]) if (solid(sp[0], sp[1] + up, sp[2], up ? 0.6 : 1)) return false;
    for (let t = 1; t <= n; t += 1) for (const dn of [0, 0.9]) if (solid(sp[0] + fx * t, sp[1] - dn, sp[2] + fz * t, 0.9)) return false; return true; };
  const mine = HS.filter((H) => H.theme === pref);
  // alley: two houses facing each other over a 3..8 m gap with >= 8 m of shared length
  let best = null;
  for (let i = 0; i < mine.length; i++) for (let j = 0; j < mine.length; j++) { if (i === j) continue; const a = mine[i].aabb, b = mine[j].aabb;
    for (const ax of [0, 2]) { const o = 2 - ax, gap = b.min[ax] - a.max[ax], lo = Math.max(a.min[o], b.min[o]), hi = Math.min(a.max[o], b.max[o]);
      if (gap < 3 || gap > 8 || hi - lo < 8) continue;
      for (const d of [1, -1]) { const mid = (a.max[ax] + b.min[ax]) / 2, s = d > 0 ? lo + 1 : hi - 1, px = ax === 0 ? mid : s, pz = ax === 0 ? s : mid, fx = ax === 0 ? 0 : d, fz = ax === 0 ? d : 0;
        const sp = tp(px, pz, fx, fz, -0.14); if (!clear(sp, fx, fz, 14)) continue; const sc = hi - lo - Math.abs(gap - 5) * 2; if (!best || sc > best.sc) best = { sc, spec: sp, gap }; } } }
  out.alley = best;
  // lot: the biggest open parcel of a built block, looking down at it
  const lay = M.city && (M.city.layout || M.city.lay); let lot = null;
  for (const T of (lay ? lay.towns : [])) for (const p of T.parcels || []) { if (p.use !== 'lot') continue; const r = p.rect, w = r[2] - r[0], d = r[3] - r[1];
    for (const [fx, fz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const px = (r[0] + r[2]) / 2 - fx * w * 0.3, pz = (r[1] + r[3]) / 2 - fz * d * 0.3, sp = tp(px, pz, fx, fz, -0.3); if (!clear(sp, fx, fz, 9)) continue;
      const sc = Math.min(w, d) + (p.lot === 'parking' ? 20 : 0); if (!lot || sc > lot.sc) lot = { sc, lot: p.lot, spec: sp }; } }
  out.lot = lot;
  // field: open country, no house within 60 m, 25 m clear ahead
  for (let k = 0; k < 4000 && !out.field; k++) { const a = k * 2.399963, R = 60 + (k % 97) * 6, x = Math.cos(a) * R, z = Math.sin(a) * R; if (G(x, z) < wy + 2) continue;
    if (HS.some((H) => x > H.aabb.min[0] - 60 && x < H.aabb.max[0] + 60 && z > H.aabb.min[2] - 60 && z < H.aabb.max[2] + 60)) continue; const fx = Math.cos(a * 3), fz = Math.sin(a * 3), sp = tp(x, z, fx, fz, -0.14);
    if (Math.abs(G(x + fx * 20, z + fz * 20) - G(x, z)) > 1.5 || G(x + fx * 30, z + fz * 30) < wy + 1 || !clear(sp, fx, fz, 25)) continue; out.field = { spec: sp }; }
  return out; }"""

# n frames of one pinned view, the GPU timer round each composer frame; sw = null or the page function name flipped off / on every frame
COST_JS = r"""async ([spec, n, sw]) => { const W = window.__LC__.W, k = W.kernel, g = k.gpuTimer, cam = k.camera, r = k.renderer; if (!g || !g.supported) return null;
  const [px, py, pz, tx, ty, tz, fov] = spec, of = cam.fov, res = { a: [], b: [] }; const was = g.on; g.on = true;
  cam.fov = fov; cam.updateProjectionMatrix(); cam.position.set(px, py, pz); cam.lookAt(tx, ty, tz); cam.updateMatrixWorld(true); if (W.map.cullNow) W.map.cullNow();
  for (let i = 0; i < n; i++) { const on = sw ? (((i >> 1) + i) & 1) === 1 : true; if (sw) window[sw](on);
    if (r.shadowMap.enabled) r.shadowMap.needsUpdate = true; r.info.reset(); const c0 = g.count; g.begin(); if (k.composer) k.composer.render(1 / 60); else r.render(k.scene, cam); g.end();
    const t0 = performance.now(); while (g.count === c0 && performance.now() - t0 < 500) { await new Promise((q) => setTimeout(q, 1)); g.poll(); }
    if (g.count > c0 && i > 5) (on ? res.a : res.b).push(g.ms[g.ms.length - 1]); }
  if (sw) window[sw](true); g.on = was; cam.fov = of; cam.updateProjectionMatrix();
  res.calls = r.info.render.calls; res.tris = r.info.render.triangles; res.programs = r.info.programs.length; return res; }"""
GPU_JS = r"""() => { const gl = window.__LC__.W.kernel.renderer.getContext(), e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : '?'; }"""


def stat(xs):
    xs = sorted(xs)
    if not xs:
        return None
    return {"n": len(xs), "med": round(xs[len(xs) // 2], 2), "p25": round(xs[len(xs) // 4], 2), "p75": round(xs[len(xs) * 3 // 4], 2)}


def load_views():
    with open(FIX, encoding="utf-8") as fh:
        return json.load(fh)


def shoot(s, spec, path):
    """one settled frame of a pinned view, actors / loot / portals hidden, the map clock at 100"""
    WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
    s.js(WL.SETTLE_JS, 100.0)
    s.js(WL.WALL_PIN_JS, 100.0)
    r = s.js(WL.RENDER_JS, [spec, ["loot", "portals"], None])
    if path:
        WL.save(r["png"], os.path.dirname(path), os.path.basename(path))
    return r


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--find", action="store_true")
    ap.add_argument("--maps", default=",".join(MAPS))
    ap.add_argument("--tiers", default="high")
    ap.add_argument("--views", default=",".join(NAMES))
    ap.add_argument("--frames", type=int, default=46)
    ap.add_argument("--query", default="", help="extra page switches, e.g. gnddetail=0")
    ap.add_argument("--ab", default=None, help="page function flipped per frame, e.g. __gfxAB")
    ap.add_argument("--ab-js", default=None, help="file with the JS that installs it")
    ap.add_argument("--no-cost", action="store_true")
    ap.add_argument("--tag", default="shot")
    ap.add_argument("--shots", default="F:/lc_p23/r9/gfx/shots")
    a = ap.parse_args()
    a.width, a.height = 1920, 1080
    if a.query:
        a.base += ("&" if "?" in a.base else "?") + a.query
    out = os.path.join(a.shots, a.tag)
    os.makedirs(out, exist_ok=True)
    fx = {} if a.find and not os.path.exists(FIX) else load_views()
    res = {}
    for m in a.maps.split(","):
        for t in a.tiers.split(","):
            with C.Session(a, "gfxviews") as s:
                WL.start(s, t, m)
                gpu = s.js(GPU_JS)
                if a.find:
                    sp = s.js(FIND_JS, BL.PREF[m])
                    b = s.js(BL.SPOTS_JS, BL.PREF[m])
                    fx[m] = {n: (sp.get(n) or b.get(n) or {}).get("spec") for n in NAMES}
                    print(m, json.dumps(sp)[:600], flush=True)
                    json.dump(fx, open(FIX, "w", encoding="utf-8"), indent=1)
                if a.ab_js:
                    s.js(open(a.ab_js, encoding="utf-8").read())
                for n in a.views.split(","):
                    spec = fx[m].get(n)
                    if not spec:
                        print("no view", m, n)
                        continue
                    r = shoot(s, spec, os.path.join(out, "%s_%s_%s.png" % (m, t, n)))
                    c = None if a.no_cost else s.js(COST_JS, [spec, a.frames, a.ab])
                    row = {"calls": r["calls"], "tris": r["tris"], "on": c and stat(c["a"]), "off": c and stat(c["b"]), "programs": c and c["programs"]}
                    res["%s %s %s" % (m, t, n)] = row
                    print("%s %s %s %s" % (m, t, n, json.dumps(row)), flush=True)
                print(gpu, "| page errors", s.page_errors[:3], "| failed", s.failed[:3], "| shader", [c[1][:300] for c in s.console if C.is_shader_error(c[0], c[1])][:2], flush=True)
    with open(os.path.join(out, "costs.json"), "w", encoding="utf-8") as fh:
        json.dump(res, fh, indent=1)


if __name__ == "__main__":
    main()
