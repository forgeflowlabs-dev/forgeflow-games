#!/usr/bin/env python
"""bldlook - the buildings look (lane r5/world, 2026-12-01; gate w10_bldlook). The owner playtest audit graded buildings C: ONE stained-concrete
photo laid over every wall, floor, ceiling and piece of furniture at strength 0.7 (rooms read as dirty marble), blank shaded walls as dark slabs,
the far skyline as flat cardboard. The fix (desktop medium and up only; low and phones keep their path): a CC0 photo detail + relief per surface
kind (maps.js BLD_*), the stain as a light outside-only weathering (LC_GRIME2), a ground bounce on outside walls (LC_BOUNCE), the blank walls'
dressing (bldDress), the far skyline's windows (citykit installFarLook).

    python _harness/p23/bldlook.py --disk                              # 3 maps on desktop MEDIUM + ashgrid LOW
    python _harness/p23/bldlook.py --disk --plant stain-indoors        # the weathering back on the insides / furniture  - MUST FAIL stain-indoors
    python _harness/p23/bldlook.py --disk --plant no-detail            # the detail strips never load (the stand-in)      - MUST FAIL detail
    python _harness/p23/bldlook.py --disk --plant bld-on-low           # the building path built on the low tier too      - MUST FAIL low-path

Views (seed 7; the same spot search as the lane's before / after shots, F:/lc_p23/r5/world/tools/bshots.py): the player's third-person camera
(eye 1.6 m, boom 4.2 m back, 0.7 m right; pulled in to a room's doorway indoors), actors / fx / loot beams / portal rings hidden, the map clock
pinned (t 100). Rows:
  contract       desktop medium: W._bldTex is the loaded array (>= 13 layers, not the 1-layer stand-in), W._lcU.uLcBld holds it
  stain-indoors  per map, the interior (doorway) view: the pixels of the houses' insides / furniture / door leaves (the BatchedMeshes: the pixels that
                 change by > 8 / 255 when they are hidden, both frames drawn without the batches' shadows; the mask eroded by 2 px: an opening's rim pixels blend the inside with the outside seen through it) do NOT change when the stain photo (W._lcU.uLcGrime) is swapped for a black / white checker:
                 <= 0.05 % of that mask (edge AA only); the mask must be >= 5 % of the frame (else could-not-judge)
  stain-outdoors the swap's own control: the street view's pixels change >= 2 % of the frame (the weathering is live on the outside faces -
                 a swap that reached no program would pass stain-indoors for nothing)
  detail         per map, the street view: >= 10 % of the frame's pixels move > 4 / 255 when the building detail array (W._lcU.uLcBld) is swapped
                 for the neutral 1-layer stand-in (the photo detail / relief is drawn); the interior view: >= 10 % of the insides mask. (The bar was
                 lowered to 2 % in round 1 on Isla Viva's street 3.77 % / the interiors 5.2-6.0 %; lead ruling 2026-12-08: a bar is never lowered -
                 restored to the original 10 % and the surfaces brought up to it; the no-detail plant reads 0 %)
  low-path       ashgrid LOW: no building array (W._bldTex null), no request for assets/tex/bld_*.jpg, no material program key with "bld" or
                 "far-look", no material carrying LC_GRIME2 / LC_BOUNCE - the low tier takes today's path (phones: the same W10V switch)
  programs       0 new shader programs after the warm frames (the swaps change uniforms, never a program)
plus 0 page / console errors / failed requests, 0 shader errors.
Exit 0 pass / 1 fail / 2 could-not-judge.
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402
import waterlook as WL  # noqa: E402

import numpy as np  # noqa: E402
from PIL import Image  # noqa: E402

MAPS = ["isla_viva", "ashgrid", "deepwood"]
PREF = {"ashgrid": "city", "isla_viva": "resort", "deepwood": "lodge"}
RP = "runtime/3d/royale/"
DETAIL_BAR = 10.0          # % (the original bar; round 1 lowered it to 2 - restored by lead ruling 2026-12-08)
PLANTS = {
    # the stain back on the insides, the furniture, the door leaves and the inside-facing faces of the outside mesh (the audit's "dirty marble"): the guards removed
    "stain-indoors": [(RP + "maps.js", [("if ( vLcBat < 0.5 && lcBIn < 0.5 && vLcN.y > -0.7 ) {", "if ( vLcN.y > -0.7 ) {")])],
    # the detail strips never arrive: the loader's 1-layer neutral stand-in
    "no-detail": [(RP + "maps.js", [('const BLD_FILES = { detail: "assets/tex/bld_detail.jpg", normal: "assets/tex/bld_normal.jpg", size: 512, layers: 13 };',
                                     'const BLD_FILES = { detail: "assets/tex/bld_detail_missing.jpg", normal: "assets/tex/bld_normal.jpg", size: 512, layers: 13 };')])],
    # the building path on the low tier too (and on phones): the strips loaded, the codes, the building programs (LCFX alone is false on low: a no-op plant, first try)
    "bld-on-low": [(RP + "maps.js", [("  const BLDV = W10V;", "  const BLDV = true;")])],
}

SPOTS_JS = r"""(pref) => { const W = window.__LC__.W, M = W.map, k = W.kernel; const G = (x, z) => (M.groundAt || M.heightAt)(x, z);
  let sun = [0, 1, 0]; k.scene.traverse((o) => { if (o.isDirectionalLight) { const d = o.position.clone().sub(o.target.position).normalize(); sun = [d.x, d.y, d.z]; } });
  const sl = Math.hypot(sun[0], sun[2]) || 1, sx = sun[0] / sl, sz = sun[2] / sl;
  const fov = k.camera.fov, EYE = 1.6, DIST = 4.2, SIDE = 0.7, wy = typeof M.waterY === 'number' ? M.waterY : -1e9;
  const HS = M.houses || [];
  const inHouse = (x, z, pad) => HS.some((H) => x > H.aabb.min[0] - pad && x < H.aabb.max[0] + pad && z > H.aabb.min[2] - pad && z < H.aabb.max[2] + pad);
  const camOk = (sp) => !inHouse(sp[0], sp[2], 0.6) && !(M.queryColliders && M.queryColliders(sp[0], sp[2], 0.6, []).some((q) => sp[1] > q.minY && sp[1] < q.maxY + 0.3 && sp[0] > q.minX - 0.6 && sp[0] < q.maxX + 0.6 && sp[2] > q.minZ - 0.6 && sp[2] < q.maxZ + 0.6));
  const tp = (px, py, pz, fx, fz, dist, pitch) => { const l = Math.hypot(fx, fz); fx /= l; fz /= l; const rx = -fz, rz = fx; const ty = py + EYE;
    const cx = px - fx * dist + rx * SIDE, cz = pz - fz * dist + rz * SIDE; const pp = pitch || 0;
    return [cx, ty, cz, cx + fx * 40, ty + Math.tan(pp) * 40, cz + fz * 40, fov]; };
  const lay = M.city && (M.city.layout || M.city.lay);
  const towns = lay ? (lay.towns || []).slice() : [];
  const count = {}; for (const H of HS) if (H.theme === pref) count[H.town] = (count[H.town] || 0) + 1;
  if (!Object.keys(count).length) for (const H of HS) if (H.theme !== 'ruin') count[H.town] = (count[H.town] || 0) + 1;
  towns.sort((a, b) => (count[b.id] || 0) - (count[a.id] || 0));
  const big = towns[0]; const bigId = big ? big.id : (HS[0] && HS[0].town);
  const out = { sun, bigTown: bigId, houses: HS.length, count };
  const mine = HS.filter((H) => H.town === bigId && H.theme !== 'ruin');
  // street: a front door on a sunlit facade, open ground 12 m out
  for (const H of mine) { if (out.street) break;
    for (const d of H.doors) { if (d.kind !== 'front' && d.kind !== 'back') continue; const dot = d.nx * sx + d.nz * sz; if (dot < 0.35) continue;
      const px = d.x + d.nx * 7 + d.nz * 2.5, pz = d.z + d.nz * 7 - d.nx * 2.5; let ok = true;
      for (let t = 2; t <= 12.5; t += 1.5) { const qx = d.x + d.nx * t, qz = d.z + d.nz * t; if (inHouse(qx, qz, 0.3) || G(qx, qz) < wy + 0.5) { ok = false; break; } }
      if (!ok || inHouse(px - (-d.nx) * 4.2, pz - (-d.nz) * 4.2, 0.5)) continue;
      const fx = -d.nx - d.nz * 0.3, fz = -d.nz + d.nx * 0.3; const spc = tp(px, G(px, pz), pz, fx, fz, DIST, 0.12);
      if (!camOk(spc)) continue;
      out.street = { house: H.id, spec: spc }; break; } }
  // shaded: the biggest blank wall facing away from the sun
  let best = null;
  for (const H of HS) { const a = H.aabb; const faces = [[1, 0, a.max[0], (a.min[2] + a.max[2]) / 2, a.max[2] - a.min[2]], [-1, 0, a.min[0], (a.min[2] + a.max[2]) / 2, a.max[2] - a.min[2]],
      [0, 1, (a.min[0] + a.max[0]) / 2, a.max[2], a.max[0] - a.min[0]], [0, -1, (a.min[0] + a.max[0]) / 2, a.min[2], a.max[0] - a.min[0]]];
    for (const [nx, nz, u, v, w] of faces) { const dot = nx * sx + nz * sz; if (dot > -0.5) continue;
      const wx = nx ? u : u, wz = nx ? v : v; const near = (o) => (nx ? Math.abs(o.x - u) < 1.6 : Math.abs(o.z - v) < 1.6);
      if (H.windows.some(near) || H.doors.some(near) || H.porch) continue;
      let ok = true; for (let t = 1.5; t <= 11; t += 1.5) { const qx = wx + nx * t, qz = wz + nz * t; if (inHouse(qx, qz, 0.3) || G(qx, qz) < wy + 0.5) { ok = false; break; } }
      if (!ok) continue; { const tx = -nz, tz = nx, px = wx + nx * 6 - tx * 2.5, pz = wz + nz * 6 - tz * 2.5; if (!camOk(tp(px, G(px, pz), pz, -nx + tx * 0.55, -nz + tz * 0.55, DIST, 0.18))) continue; }
      const area = w * (a.max[1] - a.min[1]) * (H.town === bigId ? 1.5 : 1) * (H.theme === 'ruin' ? 0.1 : 1);
      if (!best || area > best.area) best = { area, H, nx, nz, wx, wz, w }; } }
  if (best) { const { nx, nz, wx, wz } = best; const tx = -nz, tz = nx; const px = wx + nx * 6 - tx * 2.5, pz = wz + nz * 6 - tz * 2.5;
    out.shaded = { house: best.H.id, wall: [best.nx, best.nz, Math.round(best.w * 10) / 10], spec: tp(px, G(px, pz), pz, -nx + tx * 0.55, -nz + tz * 0.55, DIST, 0.18) }; }
  let bf = null;
  for (const H of mine) for (const d of H.doors) { if (d.kind === 'interior') continue; const dot = d.nx * sx + d.nz * sz; if (dot > -0.45) continue;
    const px = d.x + d.nx * 7 + d.nz * 2.5, pz = d.z + d.nz * 7 - d.nx * 2.5; let ok = true;
    for (let t = 2; t <= 12.5; t += 1.5) { const qx = d.x + d.nx * t, qz = d.z + d.nz * t; if (inHouse(qx, qz, 0.3) || G(qx, qz) < wy + 0.5) { ok = false; break; } }
    const spc = tp(px, G(px, pz), pz, -d.nx - d.nz * 0.3, -d.nz + d.nx * 0.3, DIST, 0.12);
    if (ok && !bf && camOk(spc)) bf = { house: H.id, spec: spc }; }
  if (bf) out.shadedf = bf;
  // interior: the biggest ground-floor room of a house in the big town that has a doorway view (housegen rooms[].views: the eye at a door, looking in);
  // the player one step in from the door, the camera pulled in to the doorway (the game's wall pull-in)
  let br = null; for (const H of mine) for (const r of H.rooms) if (r.floor === 0 && r.views && r.views.length && (!br || r.area > br.r.area)) br = { H, r };
  if (br) { const r = br.r, vw = r.views[0], fx = vw.dir[0], fz = vw.dir[1];
    const px = vw.x + fx * 1.4, pz = vw.z + fz * 1.4, sp = tp(px, r.y, pz, fx, fz, 1.5, -0.1);
    out.interior = { house: br.H.id, room: r.id, kind: r.kind, spec: sp }; }
  // skyline: open country ~230 m from the big town's centre, looking at it
  const c = big && big.centre ? big.centre : [0, 0], R0 = pref === 'city' ? 430 : 230;
  const blocked = (px, pz) => towns.some((t) => t !== big && t.centre && (() => { const ax = c[0] - px, az = c[1] - pz, L2 = ax * ax + az * az, u = Math.max(0, Math.min(1, ((t.centre[0] - px) * ax + (t.centre[1] - pz) * az) / L2)); return Math.hypot(px + ax * u - t.centre[0], pz + az * u - t.centre[1]) < 90; })());
  for (let a = 0; a < 24 && !out.skyline; a++) { const ang = a * Math.PI / 12 + 0.2; for (const R of [R0, R0 * 1.1, R0 * 0.9, R0 * 1.2]) { const px = c[0] + Math.cos(ang) * R, pz = c[1] + Math.sin(ang) * R; if (blocked(px, pz)) continue;
      if (Math.abs(px) > M.half - 40 || Math.abs(pz) > M.half - 40) continue; const g = G(px, pz); if (g < wy + 1.5 || inHouse(px, pz, 25)) continue;
      if (M.pois.some((p) => Math.hypot(p.x - px, p.z - pz) < (p.r || 60) + 20)) continue;
      const fx = c[0] - px, fz = c[1] - pz; const gc = G(c[0], c[1]); const pitch = Math.atan2(gc + 22 - (g + EYE), Math.hypot(fx, fz));
      out.skyline = { at: [Math.round(px), Math.round(pz)], spec: tp(px, g, pz, fx, fz, DIST, pitch) }; break; } }
  return out; }"""

# the frame at a pinned camera with a texture uniform swapped (kind: null | 'grime' | 'bld'), and the BatchedMeshes optionally hidden
SWAP_JS = r"""([spec, kind, hideBatches, noCast]) => { const W = window.__LC__.W, T = W.THREE, U = W._lcU; let old = null, slot = null;
  if (kind === 'grime') { slot = U.uLcGrime; const d = new Uint8Array(64 * 64 * 4); for (let i = 0; i < 64 * 64; i++) { const v = ((i % 64 >> 3) + (i >> 9)) & 1 ? 255 : 0; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; }
    const t = new T.DataTexture(d, 64, 64); t.wrapS = t.wrapT = T.RepeatWrapping; t.needsUpdate = true; W.__swapT = t; }
  if (kind === 'bld') { slot = U.uLcBld; const t = new T.DataArrayTexture(new Uint8Array([128, 0, 128, 128]), 1, 1, 1); t.needsUpdate = true; W.__swapT = t; }
  if (slot) { old = slot.value; slot.value = W.__swapT; }
  const hid = [], cast = []; W.kernel.scene.traverse((o) => { if (!o.isBatchedMesh) return; if (hideBatches && o.visible) { hid.push(o); o.visible = false; } if (noCast && o.castShadow) { cast.push(o); o.castShadow = false; } });
  window.__swapRestore = () => { if (slot) slot.value = old; for (const o of hid) o.visible = true; for (const o of cast) o.castShadow = true; if (W.__swapT) { W.__swapT.dispose(); W.__swapT = null; } };
  return { swapped: !!slot, had: !!old, hidden: hid.length }; }"""
RESTORE_JS = r"""() => { if (window.__swapRestore) { window.__swapRestore(); window.__swapRestore = null; return 1; } return 0; }"""

CONTRACT_JS = r"""() => { const W = window.__LC__.W, t = W._bldTex, U = W._lcU;
  return { tex: !!t, isArray: !!(t && t.isDataArrayTexture), depth: t && t.image ? t.image.depth : 0, size: t && t.image ? [t.image.width, t.image.height] : null,
           shared: !!(U && U.uLcBld && U.uLcBld.value === t && t) }; }"""

LOWPATH_JS = r"""() => { const W = window.__LC__.W; const keys = new Set(), defs = new Set();
  W.kernel.scene.traverse((o) => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    for (const m of ms) { try { const k = m.customProgramCacheKey && m.customProgramCacheKey(); if (typeof k === 'string' && /bld|far-look/.test(k)) keys.add(k); } catch (e) {}
      for (const d of Object.keys(m.defines || {})) if (d === 'LC_GRIME2' || d === 'LC_BOUNCE') defs.add(d); } });
  const req = performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /\/assets\/tex\/bld_/.test(n));
  return { bldTex: !!W._bldTex, keys: Array.from(keys), defines: Array.from(defs), requests: req }; }"""


def frame(s, spec, kind=None, hide_batches=False, no_cast=False):
    s.js(WL.SETTLE_JS, 100.0)
    s.js(WL.WALL_PIN_JS, 100.0)
    info = s.js(SWAP_JS, [spec, kind, hide_batches, no_cast])
    try:
        r = s.js(WL.RENDER_JS, [spec, ["loot", "portals"], None])
    finally:
        s.js(RESTORE_JS)
    return np.clip(np.asarray(WL.decode(r["png"])), 0, 255).astype(np.uint8), info


def erode(m, r):
    out = m.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            out &= np.roll(np.roll(m, dy, axis=0), dx, axis=1)
    return out


def diff(a, b, thr=0):
    return np.abs(a.astype(np.int16) - b.astype(np.int16)).max(axis=2) > thr


def part_map(s, R, map_id, shots):
    M = R.setdefault(map_id, {})
    sp = s.js(SPOTS_JS, PREF.get(map_id, "city"))
    M["spots"] = {k: (v["spec"] if isinstance(v, dict) and "spec" in v else v) for k, v in sp.items() if k in ("street", "interior", "bigTown")}
    for nm in ("street", "interior"):
        if not sp.get(nm):
            M[nm] = None
            continue
        spec = sp[nm]["spec"]
        WL.view(s, spec, hide=["loot", "portals"], settle=100.0, wall_t=100.0)
        A, _ = frame(s, spec)
        A2, _ = frame(s, spec)                                   # (the same frame again: the run-to-run noise of this view)
        G, gi = frame(s, spec, "grime")
        Bl, bi = frame(s, spec, "bld")
        # the pixels the BatchedMeshes (insides, furniture, door leaves) draw: both frames WITHOUT the batches' shadows (a shut door leaf casts one: hiding
        # it would change the lit pixels all round it, outside faces included), so only the batches' own pixels differ
        Anc, _ = frame(s, spec, None, False, True)
        Hb, hi = frame(s, spec, None, True, True)
        mask = diff(Anc, Hb, 8)                                  # (> 8 / 255: hiding the batches also nudges the whole frame by 1-3 / 255 - the bloom and the output grade read the frame -, never a real surface)
        mask = erode(mask, 2)                                    # (2 px off its rims: a window's / doorway's edge pixels blend the inside with the outside seen through it)
        noise = diff(A, A2)
        out = {"framePx": int(A.shape[0] * A.shape[1]), "noisePx": int(noise.sum()), "maskPct": round(float(mask.mean() * 100), 3),
               "grimeSwap": gi, "bldSwap": bi, "hidden": hi.get("hidden")}
        g = diff(A, G) & ~noise
        out["grimeChangedPct"] = round(float(g.mean() * 100), 4)
        out["grimeChangedInMaskPct"] = round(float((g & mask).sum()) / max(1, int(mask.sum())) * 100, 4)
        d4 = diff(A, Bl, 4) & ~noise
        out["detailChangedPct"] = round(float(d4.mean() * 100), 3)
        out["detailChangedInMaskPct"] = round(float((d4 & mask).sum()) / max(1, int(mask.sum())) * 100, 3)
        M[nm] = out
        os.makedirs(shots, exist_ok=True)
        Image.fromarray(A).save(os.path.join(shots, "%s_%s.png" % (map_id, nm)))
        Image.fromarray((mask * 255).astype(np.uint8)).save(os.path.join(shots, "%s_%s_insidemask.png" % (map_id, nm)))
        Image.fromarray(((g & mask) * 255).astype(np.uint8)).save(os.path.join(shots, "%s_%s_stain_in_mask.png" % (map_id, nm)))
        print("  [%s %s] %s" % (map_id, nm, json.dumps(out)), flush=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    L.add_args(ap, plants=PLANTS)
    ap.add_argument("--maps", default=",".join(MAPS))
    ap.add_argument("--no-low", action="store_true")
    ap.add_argument("--shots", default=None)
    args = L.parse(ap)
    maps = [m for m in args.maps.split(",") if m]
    tag = args.plant or ("rev-" + args.rev if getattr(args, "rev", None) else "disk")
    shots = args.shots or os.path.join(C.SHOTS, "bldlook_" + tag)

    def plant(s):
        if args.plant:
            for rel, edits in PLANTS[args.plant]:
                L.serve_patched(s, rel, edits)

    def body(v):
        R = v.data["rows"] = {}
        progs, diag, contract = [], [], {}
        for map_id in maps:
            with C.Session(args, "w10_bldlook") as s:
                plant(s)
                info = WL.start(s, "medium", map_id)
                v.info("%s medium" % map_id, {k: info.get(k) for k in ("setGfx", "start")})
                p0 = L.programs(s)
                contract[map_id] = s.js(CONTRACT_JS)
                part_map(s, R, map_id, shots)
                s.step_frames(6, 1 / 30, render=True)
                progs.append(["%s medium" % map_id, p0, L.programs(s)])
                L.errors_row(v, s, "0 page errors / console errors / failed requests [%s medium]" % map_id)
                diag.append(s.diagnostics())
        low = None
        if not args.no_low:
            with C.Session(args, "w10_bldlook_low") as s:
                plant(s)
                info = WL.start(s, "low", "ashgrid")
                v.info("ashgrid low", {k: info.get(k) for k in ("setGfx", "start")})
                low = s.js(LOWPATH_JS)
                diag.append(s.diagnostics())
        # ---------------- rows
        ok = all(c.get("tex") and c.get("isArray") and c.get("depth", 0) >= 13 and c.get("shared") for c in contract.values()) and bool(contract)
        v.check("contract: desktop medium - W._bldTex is the loaded detail array (>= 13 layers, not the 1-layer stand-in), shared as W._lcU.uLcBld", ok, contract, ">= 13 layers")
        si = {m: R[m].get("interior") for m in maps if m in R}
        if not all(x and x["maskPct"] >= 5 for x in si.values()):
            v.cnj("stain-indoors", "an interior view shows < 5 % of insides / furniture pixels (or no interior spot): %s" % {m: x and x["maskPct"] for m, x in si.items()})
        else:
            v.check("stain-indoors: the interior view's insides / furniture / door-leaf pixels do not change when the stain photo is swapped (<= 0.05 % of that mask, every map)",
                    all(x["grimeChangedInMaskPct"] <= 0.05 for x in si.values()), {m: {k: x[k] for k in ("maskPct", "grimeChangedInMaskPct", "noisePx")} for m, x in si.items()}, "<= 0.05 %")
        ss = {m: R[m].get("street") for m in maps if m in R}
        v.check("stain-outdoors: the street view changes >= 2 % of the frame when the stain photo is swapped (the outside weathering is live; the control of stain-indoors)",
                bool(ss) and all(x and x["grimeChangedPct"] >= 2 for x in ss.values()), {m: x and x["grimeChangedPct"] for m, x in ss.items()}, ">= 2 %")
        v.check("detail: the street view moves >= %g %% of the frame (> 4 / 255) and the interior view >= %g %% of its insides mask when the detail array is swapped for the neutral stand-in (every map)" % (DETAIL_BAR, DETAIL_BAR),
                bool(ss) and all(x and x["detailChangedPct"] >= DETAIL_BAR for x in ss.values()) and all(x and x["detailChangedInMaskPct"] >= DETAIL_BAR for x in si.values()),
                {m: {"street": ss[m] and ss[m]["detailChangedPct"], "interiorMask": si.get(m) and si[m]["detailChangedInMaskPct"]} for m in ss}, ">= %g %%" % DETAIL_BAR)
        if not args.no_low:
            if low is None:
                v.cnj("low-path", "no low session")
            else:
                v.check("low-path: ashgrid LOW - no building array, no bld_*.jpg request, no 'bld' / 'far-look' program key, no LC_GRIME2 / LC_BOUNCE define (today's path)",
                        not low["bldTex"] and not low["requests"] and not low["keys"] and not low["defines"], low, "none")
        v.check("programs: 0 new shader programs after the warm frames (the swaps change uniforms only)", all(a is not None and b is not None and b <= a for _, a, b in progs), progs, "no increase")
        sh_err = [x for d in diag for x in (d.get("shader") or [])]
        v.check("0 shader errors", not sh_err, sh_err[:4])
    return C.run_gate("w10_bldlook", body, args)


if __name__ == "__main__":
    sys.exit(main())
