#!/usr/bin/env python
"""chars - sharper characters, guns and pickups on desktop HIGH / ULTRA (gate w10_chars, owner decision 2026-12-21; royale/hd.js).

    python _harness/p23/chars.py --disk
    python _harness/p23/chars.py --disk --plant on-medium       # each plant MUST FAIL the row named beside it in PLANTS

Rows
  high       HIGH: the player's own skin wears the 2048 px pair, the other four the 1024 px pair, every body of the roster dressed (zHd 1); the three flat
             guns carry their 1024 px pair and unwrap in the hand prototype AND in the loot pools; all nine guns and the 7 ammo / grenade kinds run the close-up layer
  arrive     every 2048 px map reaches the GPU in strips over >= 20 frames (never one blocking upload)
  sharper    each skin as its own player wears it (the 2048 px pair) at the aiming distance (player.js: boom 1.7 m; 1920 x 1080; the 4.2 m chase boom is measured beside it and reported): the detail energy (rms of the 4-neighbour Laplacian over the body's own pixels) with HD on >= 1.10 x the
             same frozen frame with it off
  colours    in the same frames the mean luma stays within 12 % (the same colours, not a new look)
  shape      0 geometry / skeleton / instance change: triangles and draw calls of the frozen frame identical HD on and off
  drawn      after the look is switched off and on again every one of the nine guns and 7 pickups still draws: its own pixels >= 0.95 x the stock look's
  fair       every ammo / grenade pickup keeps its stock brightness (mean luma within 8 %): loot is as easy to see on every tier
  programs   0 programs linked after the match warm-up while the textures arrive and every skin, gun and pickup is drawn
  switch     HIGH -> MEDIUM -> HIGH -> ULTRA -> LOW in the match: MEDIUM and LOW give every material its stock maps and program key back and free every
             skin texture; HIGH dresses all again; ULTRA puts all five skins at 2048
  medium     a page booted on MEDIUM requests none of hd.js / chars/hd / wpn_hd and links no HD program
  touch      a phone with HIGH stored: the same
  errors     0 page / console errors, failed requests, shader errors
Exit 0 pass / 1 fail / 2 could-not-judge.
"""
from __future__ import annotations

import argparse
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.dirname(HERE))
import common as C  # noqa: E402
import p23lib as L  # noqa: E402

HD, RY = "runtime/3d/royale/hd.js", "runtime/3d/ffg_royale3d.js"
PLANTS = {
    # the module loads and dresses on MEDIUM too -> medium FAILS
    "on-medium": [(RY, [('if (HD.p || !HD.on || !(W.gfxTier === "high" || W.gfxTier === "ultra") || isTouchDevice()) return;', "if (HD.p || !HD.on || isTouchDevice()) return;")]),
                  (HD, [('(W.gfxTier === "high" || W.gfxTier === "ultra") && !(W._gfx', '(W.gfxTier !== "low") && !(W._gfx')])],
    # phones download it -> touch FAILS
    "on-touch": [(RY, [('W.gfxTier === "ultra") || isTouchDevice()) return;', 'W.gfxTier === "ultra")) return;')]), (HD, [(" && !(W._gfx && W._gfx.touch);", ";")])],
    # the maps never reach the bodies (the stock 512 px stay) -> high FAILS
    "stock-maps": [(HD, [("t = on ? best(skin) : null;\n  if (!h || !h.on) return;", "t = null;\n  if (!h || !h.on) return;")])],
    # leaving HIGH keeps the HD maps and program -> switch FAILS
    "sticky": [(HD, [("  if (!want) { m.map = h.stock.map; m.normalMap = h.stock.normalMap; }\n", ""), ("h.on = want;", "h.on = true;")])],
    # the stock compile drops the HD uniforms: back on the cached HD program the array sampler is unbound, the guns vanish -> drawn FAILS
    "lost-uniforms": [(HD, [("    Object.assign(sh.uniforms, uniforms);\n    if (h.on) inject(sh);\n", "    if (h.on) { Object.assign(sh.uniforms, uniforms); inject(sh); }\n")])],
    # the tier's anisotropy reaches the strip-uploaded textures: new empty storage at HIGH -> ULTRA, the own skin goes dark -> colours FAILS
    "aniso-realloc": [(HD, [('  Object.defineProperty(t, "anisotropy", { get: () => an, set() {} });', "  t.anisotropy = an;")])],
    # the whole texture in one call again -> arrive FAILS
    "one-gulp": [(HD, [("const STRIP = 1 << 20;", "const STRIP = 1 << 28;")])],
    # an arriving texture re-keys the program -> programs FAILS
    "late-program": [(HD, [("  h.u.value = t ? 1 : 0;\n", "  h.u.value = t ? 1 : 0; if (t && !h.late) { h.late = 1; m.defines = Object.assign({ LATE: 1 }, m.defines); m.needsUpdate = true; }\n")])],
}
# a plant run judges ONLY the row its fault belongs to: any other red row must not pass for a detection
PLANT_ROW = {"on-medium": "medium:", "on-touch": "touch:", "stock-maps": "high: every body", "sticky": "switch: MEDIUM", "lost-uniforms": "drawn:", "aniso-realloc": "colours:", "one-gulp": "arrive:",
             "late-program": "programs:"}
SKINS = ["soldier", "athlete", "juggernaut", "viper", "wraith"]
FLAT = ["burst", "dmr", "lmg"]
GUNS = ["pistol", "smg", "ar", "shotgun", "sniper", "glauncher"] + FLAT
RX = r"/runtime/3d/royale/hd\.js|/assets/chars/hd/|/assets/props/wpn_hd/"

READ_JS = r"""() => { const W = window.__LC__.W, out = { tier: W.gfxTier, bodies: {}, guns: {}, loot: {}, own: W.player.skin };
  const w = (t) => (t && t.image ? t.image.width : 0);
  for (const a of W.actors) for (const b of a._bodies || []) { const m = b.material, h = m.userData.lcHd; const r = out.bodies[a.skin] || (out.bodies[a.skin] = { n: 0, dressed: 0, map: [], nor: [], key: 0 });
    r.n++; if (h && h.on && h.u.value === 1) r.dressed++; if (/Hd1/.test(m.customProgramCacheKey())) r.key++;
    if (!r.map.includes(w(m.map))) r.map.push(w(m.map)); if (!r.nor.includes(w(m.normalMap))) r.nor.push(w(m.normalMap)); }
  for (const id in W._weaponProtos) W._weaponProtos[id].traverse((o) => { if (o.isMesh && o.material.isMeshStandardMaterial) { const m = o.material; out.guns[id] = { key: /lcGunHd/.test(m.customProgramCacheKey()), map: w(m.map), uv1: !!o.geometry.attributes.uv1 && o.geometry.attributes.uv.array instanceof Uint16Array }; } });
  W._groups.loot.traverse((o) => { if (o.isInstancedMesh && /^loot-model:/.test(o.name)) { const m = o.material; out.loot[o.name.slice(11)] = { key: /Hd/.test(m.customProgramCacheKey ? m.customProgramCacheKey() : ''), uv1: !!o.geometry.attributes.uv1 && o.geometry.attributes.uv.array instanceof Uint16Array, map: w(m.map) }; } });
  out.programs = W.kernel.renderer.info.programs.map((p) => p.cacheKey); out.hdPrograms = out.programs.filter((k) => /Hd1|lcGunHd|HdF1/.test(k)).length; out.programs = out.programs.length;
  out.hd = W.hdStats ? W.hdStats() : null; return out; }"""

# one skin on open ground at the chase distance: the same frozen frame with HD off, on, and without the body (its own pixels)
SKIN_JS = r"""([skin, x, z, D]) => { const W = window.__LC__.W, k = W.kernel, cam = k.camera, R = k.renderer, gl = R.getContext();
  const y = W.map.heightAt(x, z), seen = [];
  const run = (a, full) => { const o = a.obj, b = a._bodies[0]; let q = o; while (q) { q.visible = true; q = q.parent; }
  const keep = [o.position.clone(), o.quaternion.clone(), cam.position.clone(), cam.quaternion.clone(), b.geometry, b.frustumCulled];
  o.position.set(x, y, z); o.rotation.set(0, 0, 0); b.geometry = a._lod0Geo; b.visible = true; b.frustumCulled = false;
  cam.position.set(x + 0.55, y + 1.75, z - D); cam.lookAt(x + 0.1, y + 1.15, z); W.scene.updateMatrixWorld(true); cam.updateMatrixWorld(true);
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, auto = R.info.autoReset;
  const shot = () => { const p = new Uint8Array(w * h * 4); R.info.autoReset = false; R.info.reset(); if (k.composer) k.composer.render(1 / 60); else R.render(k.scene, cam); const c = [R.info.render.triangles, R.info.render.calls]; R.info.autoReset = auto; gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p);
    const L = new Float32Array(w * h); for (let i = 0; i < L.length; i++) L[i] = 0.2126 * p[i * 4] + 0.7152 * p[i * 4 + 1] + 0.0722 * p[i * 4 + 2]; return { L, c }; };
  const back = () => { o.position.copy(keep[0]); o.quaternion.copy(keep[1]); cam.position.copy(keep[2]); cam.quaternion.copy(keep[3]); b.geometry = keep[4]; b.frustumCulled = keep[5]; };
  W._hd.force(false); shot(); const off = shot();
  if (!full) { b.visible = false; const no = shot(); b.visible = true; W._hd.force(true); let c = 0; for (let i = 0; i < off.L.length; i++) if (Math.abs(off.L[i] - no.L[i]) > 6) c++; back(); return c; }
  W._hd.force(true); shot(); const on = shot(); b.visible = false; const no = shot(); b.visible = true;
  const M = new Uint8Array(w * h); let n = 0; for (let i = 0; i < M.length; i++) if (Math.abs(off.L[i] - no.L[i]) > 6) M[i] = 1;
  const e = (I) => { let s = 0, m = 0; n = 0; for (let v = 2; v < h - 2; v++) for (let u = 2; u < w - 2; u++) { const i = v * w + u; if (!(M[i] && M[i - 2] && M[i + 2] && M[i - 2 * w] && M[i + 2 * w])) continue; const d = 4 * I[i] - I[i - 1] - I[i + 1] - I[i - w] - I[i + w]; s += d * d; m += I[i]; n++; } return [Math.sqrt(s / Math.max(1, n)), m / Math.max(1, n)]; };
  const A = e(off.L), B = e(on.L);
  back();
  return { px: n, off: +A[0].toFixed(3), on: +B[0].toFixed(3), ratio: +(B[0] / A[0]).toFixed(3), luma: [+A[1].toFixed(1), +B[1].toFixed(1)], drawn: [off.c, on.c], stockPx: seen }; };
  // the subject is chosen in the STOCK look (a bot can be dead, faded or riding by now), before HD is looked at: the first with enough pixels, else the largest
  let best = null, top = -1;
  for (const a of W.actors) { if (a === W.player || a.skin !== skin || !a.obj || !a._bodies || !a._bodies.length) continue; const c = run(a, false); seen.push([c, !!a.alive]); if (c > top) { top = c; best = a; } if (c > (D > 3 ? 14000 : 60000)) break; }
  return best && run(best, true); }"""


# every gun prototype and pickup pool material on a copy in front of the camera: the pixels it covers with HD off, then on (the off -> on round trip)
DRAWN_JS = r"""([x, z]) => { const W = window.__LC__.W, k = W.kernel, cam = k.camera, R = k.renderer, gl = R.getContext(), T = W.THREE, out = {};
  const w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, keep = [cam.position.clone(), cam.quaternion.clone(), cam.near]; const list = {};
  for (const id in W._weaponProtos) list[id] = W._weaponProtos[id].clone();
  W._groups.loot.traverse((o) => { if (o.isInstancedMesh && /^loot-model:(ammo:|c:(frag|smoke)$)/.test(o.name)) { const m = new T.InstancedMesh(o.geometry, o.material, 1); m.setMatrixAt(0, new T.Matrix4()); if (o.instanceColor) m.setColorAt(0, new T.Color(1, 1, 1)); m.frustumCulled = false; list[o.name.slice(11)] = m; } });
  const shot = () => { const p = new Uint8Array(w * h * 4); if (k.composer) k.composer.render(1 / 60); else R.render(k.scene, cam); gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, p); return p; };
  const px = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 18) n++; return n; };
  const mean = (a, b) => { let n = 0, s = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 18) { n++; s += 0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]; } return +(s / Math.max(1, n)).toFixed(1); };
  cam.near = 0.05; cam.updateProjectionMatrix();
  for (const id in list) { const g = new T.Group(); g.add(list[id]); g.position.set(x, W.map.heightAt(x, z) + 1.4, z); W.scene.add(g); g.updateMatrixWorld(true);
    const b = new T.Box3().setFromObject(g), c = b.getCenter(new T.Vector3()), q = b.getSize(new T.Vector3()), L = Math.max(q.x, q.y, q.z);
    cam.position.set(c.x + L * (q.x > q.z ? 0.25 : 1.1), c.y + 0.3 * L, c.z + L * (q.x > q.z ? 1.1 : 0.25)); cam.lookAt(c); cam.updateMatrixWorld(true);
    W._hd.force(false); shot(); const off = shot(); W._hd.force(true); shot(); const on = shot(); g.visible = false; const no = shot(); W.scene.remove(g); out[id] = [px(off, no), px(on, no), mean(off, no), mean(on, no)]; }
  cam.position.copy(keep[0]); cam.quaternion.copy(keep[1]); cam.near = keep[2]; cam.updateProjectionMatrix(); return out; }"""


KEYS_JS = "() => window.__LC__.W.kernel.renderer.info.programs.map((p) => p.cacheKey)"


def init(tier):
    return ("try{localStorage.setItem('lc_settings',JSON.stringify(Object.assign(JSON.parse(localStorage.getItem('lc_settings')||'{}'),{graphics:'%s',gfxUser:true})))}catch(e){}" % tier)


def patch(s, args):
    for rel, edits in (PLANTS[args.plant] if args.plant else ()):
        L.serve_patched(s, rel, edits)


def asked(s):
    return s.js("(rx) => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => new RegExp(rx).test(n)).map((n) => n.split('/').pop())", RX)


def settle(s):
    return s.wait_js("() => { const h = window.__LC__.W.hdStats && window.__LC__.W.hdStats(); return !!h && !h.busy && !h.queued; }", 180, 0.5)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    L.add_args(ap, plants=PLANTS)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--map", default="isla_viva", choices=C.MAPS)
    ap.add_argument("--control", action="store_true", help="HIGH with ?charhd=0 (must FAIL): which programs link late without the HD set")
    ap.add_argument("--parts", default="high,medium,touch")
    args = L.parse(ap)
    parts = args.parts.split(",")

    def high(v, R):
        with C.Session(args, "chars-high", viewport={"width": 1920, "height": 1080}, init_scripts=[init("high")]) as s:
            patch(s, args)
            # every skin's files (and the guns queued behind them) wait until the player has landed: the programs row must see textures ARRIVE in the running match
            held, hold = [], [not args.control]
            s.context.route(re.compile(r"/assets/chars/hd/"), lambda route: held.append(route) if hold[0] else s.disk.handle(route))
            s.boot(C.build_url(args.base, charhd=0) if args.control else None)
            L.dismiss_cards(s)
            R["start"] = s.start_match("standard", args.seed, args.map, enter=True, guard=True)
            keys0 = s.js(KEYS_JS)                                    # after the warm-up, before most textures
            R["land"] = s.land(120, protect=True)
            if args.control:
                s.sleep(20)
                late = [k for k in s.js(KEYS_JS) if k not in keys0]
                v.check("control (?charhd=0): the HD set is absent", s.js("() => !!window.__LC__.W.hdStats") and not asked(s), {"late programs without HD": [k[:160] for k in late], "asked": asked(s)[:4]})
                return
            R["dressedBeforeRelease"] = n0 = sum(b["dressed"] for b in s.js(READ_JS)["bodies"].values())
            hold[0] = False
            for route in held:
                s.disk.handle(route)
            if settle(s) is None:
                v.cnj("high", "the HD queue did not drain in 180 s: %s" % s.safe_js("() => window.__LC__.W.hdStats()"))
                return
            s.freeze_loop()
            s.install_pump()
            s.guard_player(True)
            s.step_frames(20, 1 / 60, render=True)
            R["high"] = h = s.js(READ_JS)
            keys1 = s.js(KEYS_JS)
            big = [u for u in h["hd"]["uploads"] if u["what"].endswith("2k")]
            v.check("arrive: every 2048 px map uploaded over >= 20 frames", len(big) >= 2 and all(u["frames"] >= 20 for u in big), h["hd"]["uploads"])
            B, G, T = h["bodies"], h["guns"], h["loot"]
            want = {k: 2048 if k == h["own"] else 1024 for k in SKINS}
            bad = {k: B.get(k) for k in SKINS if k in B and not (B[k]["dressed"] == B[k]["n"] and B[k]["map"] == [want[k]] and B[k]["nor"] == [want[k]])}
            v.check("high: every body wears its HD pair (own skin 2048 px, the others 1024 px)", len(B) == 5 and not bad and not h["hd"]["failed"], {"bad": bad, "own": h["own"], "skins": sorted(B), "failed": h["hd"]["failed"], "mb": h["hd"]["mb"]})
            badg = {g: G.get(g) for g in GUNS if not (G.get(g) and G[g]["key"] and (g not in FLAT or (G[g]["map"] == 1024 and G[g]["uv1"])))}
            v.check("high: nine guns on the close-up layer, the three flat guns textured (1024 px, unwrap in uv)", not badg and h["hd"]["detail"] == 1, {"bad": badg, "detail": h["hd"]["detail"]})
            lk = [k for k in T if k.startswith("ammo:") or k in ("c:frag", "c:smoke")]
            badl = {k: T[k] for k in T if (k in lk and not T[k]["key"]) or (k in ["w:" + g for g in FLAT] and not (T[k]["uv1"] and T[k]["map"] == 1024))}
            v.check("high: the 7 ammo / grenade pools on the close-up layer, the flat guns' loot pools carry the unwrap", len(lk) == 7 and all("w:" + g in T for g in FLAT) and not badl, {"bad": badl, "pools": sorted(T)})
            sp = L.flat_spot(s)
            R["shape"] = sh = {k: s.js(SKIN_JS, [k, sp["x"], sp["z"], 1.7]) for k in SKINS}
            v.check("shape: the frozen frame's triangles and draw calls identical on / off", all(x and x["drawn"][0] == x["drawn"][1] for x in sh.values()), {k: x and x["drawn"] for k, x in sh.items()})
            R["drawn"] = dr = s.js(DRAWN_JS, [sp["x"], sp["z"]])
            v.check("drawn: nine guns and 7 pickups cover >= 0.95 x their stock pixels after off -> on", len(dr) == 16 and all(x[0] > 500 and x[1] >= 0.95 * x[0] for x in dr.values()), dr)
            pk = {k: x[2:] for k, x in dr.items() if ":" in k}
            v.check("fair: every ammo / grenade pickup as bright as stock (mean luma within 8 %)", len(pk) == 7 and all(abs(b / max(1, a) - 1) <= 0.08 for a, b in pk.values()), pk)
            s.step_frames(30, 1 / 60, render=True)
            # (force(false) above re-links the stock keys on purpose: count only the HD side)
            late = [k for k in keys1 if k not in keys0]
            R["programs"] = {"n": [len(keys0), len(keys1)], "late": late}
            v.check("programs: 0 linked after the warm-up while the textures arrived", bool(keys0) and not late and len(held) > 0 and n0 == 0, {"n": R["programs"]["n"], "heldFiles": len(held), "dressedBefore": n0, "late": [k[:160] for k in late]}, "none")
            s.thaw_loop()
            st = R["switch"] = {}
            for i, t in enumerate(("medium", "high", "ultra", "low")):
                s.js("(t) => { window.__LC__.W.setGfx('tier', t); return 1; }", t)
                s.sleep(1.0)
                if t in ("high", "ultra"):
                    settle(s)
                s.sleep(3.0)
                st["%d-%s" % (i, t)] = s.js(READ_JS)
                if t == "ultra":                                     # every skin as its own player wears it (2048 px)
                    s.freeze_loop()
                    s.step_frames(5, 1 / 60, render=True)
                    R["skins"] = sk = {k: s.js(SKIN_JS, [k, sp["x"], sp["z"], 1.7]) for k in SKINS}
                    R["skinsChase"] = ch = {k: s.js(SKIN_JS, [k, sp["x"], sp["z"], 4.2]) for k in SKINS}
                    v.info("detail energy on / off at the 4.2 m chase boom", {k: x and [x["ratio"], x["luma"]] for k, x in ch.items()})
                    seen = all(x and x["px"] > 20000 for x in sk.values())
                    v.check("sharper: detail energy on / off >= 1.10 on every skin", seen and all(x["ratio"] >= 1.10 for x in sk.values()), sk)
                    v.check("colours: mean luma on / off within 12 % on every skin", seen and all(abs(x["luma"][1] / max(1, x["luma"][0]) - 1) <= 0.12 for x in sk.values()), {k: x and [x["px"], x["luma"]] for k, x in sk.items()})
                    s.thaw_loop()
            off = [st["0-medium"], st["3-low"]]
            v.check("switch: MEDIUM and LOW hand every stock map and program key back and free the skin textures",
                    all(all(b["dressed"] == 0 and b["key"] == 0 and max(b["map"] + b["nor"]) <= 512 for b in x["bodies"].values()) and not any(g["key"] for g in x["guns"].values())
                        and not any(q["key"] for q in x["loot"].values()) and not [k for k in x["hd"]["loaded"] if ":" in k and not k.startswith("gun:")] for x in off),
                    [{"tier": x["tier"], "bodies": x["bodies"], "loaded": x["hd"]["loaded"]} for x in off])
            hi, ul = st["1-high"], st["2-ultra"]
            v.check("switch: HIGH dresses everything again, ULTRA puts all five skins at 2048 px",
                    all(b["dressed"] == b["n"] and b["map"] == [want[k]] for k, b in hi["bodies"].items()) and all(b["dressed"] == b["n"] and b["map"] == [2048] and b["nor"] == [2048] for b in ul["bodies"].values()),
                    {"high": hi["bodies"], "ultra": ul["bodies"], "ultraMB": ul["hd"]["mb"]})
            L.errors_row(v, s, "errors (high): 0 page / console errors / failed requests")
            v.check("errors (high): 0 shader errors", not s.diagnostics()["shader"], s.diagnostics()["shader"][:3])

    def quiet(v, R, name, tier, kw):
        with C.Session(args, "chars-" + name, init_scripts=[init(tier)], **kw) as s:
            patch(s, args)
            s.boot()
            L.dismiss_cards(s)
            s.sleep(3)
            s.start_match("standard", args.seed, args.map, enter=False)
            s.sleep(4)
            R[name] = {"asked": asked(s), "read": s.js(READ_JS), "touch": s.js("() => !!window.__LC__.W._gfx.touch")}
            r = R[name]["read"]
            v.check("%s: nothing of the HD set requested, 0 HD programs, every body on its stock map" % name,
                    not R[name]["asked"] and r["hdPrograms"] == 0 and r["bodies"] and all(b["dressed"] == 0 and max(b["map"]) <= 512 for b in r["bodies"].values()) and (name != "touch" or R[name]["touch"]),
                    {"asked": R[name]["asked"][:6], "hdPrograms": r["hdPrograms"], "tier": r["tier"], "touch": R[name]["touch"]})
            L.errors_row(v, s, "errors (%s): 0 page / console errors / failed requests" % name)

    def body(v):
        R = v.data["rows"] = {}
        if args.plant:
            real = v.check
            v.check = lambda name, ok, *a, **k: real(name, ok, *a, **k) if name.startswith(PLANT_ROW[args.plant]) else v.info("(not judged under this plant) " + name, bool(ok))
        if "high" in parts:
            high(v, R)
        if "medium" in parts:
            quiet(v, R, "medium", "medium", {})
        if "touch" in parts:
            quiet(v, R, "touch", "high", {"viewport": {"width": 844, "height": 390}, "context_kw": {"device_scale_factor": 2, "is_mobile": True, "has_touch": True,
                  "user_agent": "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/129.0.0.0 Mobile Safari/537.36"}})
    return C.run_gate("w10_chars" + ("_" + args.plant if args.plant else ""), body, args)


if __name__ == "__main__":
    sys.exit(main())
