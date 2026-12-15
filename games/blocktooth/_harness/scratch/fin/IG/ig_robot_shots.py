#!/usr/bin/env python
"""IRON GULLY robot re-skin (scratch, not a gate): Size IV WHITE STACKS shots of every move mid-telegraph, the
PLOUGH RUN mid-charge, FRACTURE seams, stagger, defeat, a close-up turntable, and a CAISSON-4 / PARKADE-6
side-by-side (each spawned in the same WHITE STACKS run and shot from the same close-up camera).

    python _harness/scratch/ig_robot_shots.py --base http://localhost:5310/ --no-serve --out <dir>

?dev=1: cheat.rank(3) -> god + noSpawns -> cheat.boss; phases forced by lowering boss hp. Moves are frozen
(__BT__.freeze) 45-80 % through the live telegraph's windup. Stagger / defeat / meter are VIEW checks: while
frozen the script sets b.staggerT / b.alive / b.meter on the live world (views keep idling while frozen).
Close-ups render the live scene from an extra camera (debugCore) straight to a PNG data URL.
"""
import argparse
import base64
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..", "..")))
from common import Session, add_common_args, build_url  # noqa: E402

PROBE_JS = r"""
(p) => {
  const W = window.__H_W__ && window.__H_W__();
  if (!W || !W.titan) return null;
  const T = W.titan, b = W.boss;
  const out = { t: W.t, titan: { x: T.x, z: T.z, height: T.height, rank: T.rank } };
  if (!b) return out;
  if (b.alive && b.introT <= 0 && p.phase > 1) {
    const f = p.phase === 2 ? 0.6 : 0.3;
    if (b.hp > b.maxHp * f) b.hp = b.maxHp * f;
  }
  out.boss = { id: b.id, attack: b.attack, phase: b.phase, introT: b.introT, x: b.x, z: b.z, heading: b.heading,
    charge: b.data.charge || 0, alive: b.alive, staggerT: b.staggerT, meter: b.meter };
  let best = null;
  for (const tg of (W.telegraphs || [])) {
    if (!tg.alive || tg.owner !== 'boss' || tg.fired || !(tg.windup > 0)) continue;
    const frac = tg.t / tg.windup;
    if (!best || frac > best.frac) best = { tag: tg.tag, frac, windup: +tg.windup.toFixed(2) };
  }
  out.tg = best;
  let slush = 0, slushFresh = 0, sx = 0, sz = 0;
  for (const h of (W.hazards || [])) if (h.alive && h.kind === 'frost' && h.owner === 'boss') { slush++; sx += h.shape.x; sz += h.shape.z; if (h.t < 1.0) slushFresh++; }
  out.slush = slush; out.slushFresh = slushFresh; out.slushX = slush ? sx / slush : 0; out.slushZ = slush ? sz / slush : 0;
  out.coneTg = (W.telegraphs || []).some((tg) => tg.alive && tg.owner === 'boss' && tg.tag === 'coneBreath');
  let plate = null;
  for (const q of (W.projectiles || [])) if (q.alive && q.kind === 'plate' && q.y > 12 && (!plate || q.y > plate.y)) plate = { x: q.x, y: q.y, z: q.z };
  out.plate = plate;
  return out;
}
"""

SET_JS = r"""
(p) => { const W = window.__H_W__(); const b = W && W.boss; if (!b) return false;
  for (const k of Object.keys(p)) b[k] = p[k]; return true; }
"""

CLOSE_JS = r"""
(p) => {
  const B = window.__BT__, core = B && B.debugCore, W = window.__H_W__();
  if (!core || !W || !W.boss) return null;
  const b = W.boss, r = core.renderer, cv = r.domElement;
  const cam = core.camera.clone();
  cam.fov = p.fov; cam.aspect = cv.width / cv.height; cam.near = 1; cam.far = 4000; cam.updateProjectionMatrix();
  const a = b.heading + p.ang, ce = Math.cos(p.elev);
  const tx = p.ax !== undefined ? p.ax : b.x + (p.ox || 0), tz = p.az !== undefined ? p.az : b.z + (p.oz || 0);
  cam.position.set(tx + Math.sin(a) * p.dist * ce, p.ty + p.dist * Math.sin(p.elev), tz + Math.cos(a) * p.dist * ce);
  cam.lookAt(tx, p.ty, tz); cam.updateMatrixWorld();
  r.render(core.scene, cam);
  return cv.toDataURL('image/png');
}
"""

BODY_JS = r"""
() => { const core = window.__BT__ && window.__BT__.debugCore; if (!core) return null;
  const o = core.scene.getObjectByName('gu:body'); if (!o) return null;
  o.updateWorldMatrix(true, false); const e = o.matrixWorld.elements; return +e[13].toFixed(2); }
"""

DOTS_JS = r"""
() => { const core = window.__BT__ && window.__BT__.debugCore; const W = window.__H_W__(); if (!core) return null;
  const d = core.scene.getObjectByName('hz:dots'), sl = core.scene.getObjectByName('hz:slush');
  const ages = (W.hazards || []).filter((h) => h.alive && h.kind === 'frost').map((h) => +h.t.toFixed(2));
  return { dotsVis: d ? d.visible : null, dotsN: d ? (d.geometry.instanceCount ?? d.count) : null,
    slushVis: sl ? sl.visible : null, slushN: sl ? sl.count : null, ages }; }
"""

CLEAR_JS = r"""
() => { const W = window.__H_W__(); if (!W) return false; W.boss = null; return true; }
"""

PHASE = {"coneBreath": 1, "pawSlam": 1, "plateVolley": 2, "ridgeCharge": 2, "breathSlam": 3}


def save_data_url(url, path):
    if not url:
        return False
    with open(path, "wb") as f:
        f.write(base64.b64decode(url.split(",", 1)[1]))
    return True


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--titan", default="voltkite")
    ap.add_argument("--seed", type=int, default=4242)
    ap.add_argument("--out", required=True)
    ap.add_argument("--only", default="", help="comma list of sections: moves,charge,meter,stagger,turn,defeat,side")
    ap.add_argument("--seconds", type=float, default=90)
    ap.add_argument("--defeat-times", default="0.4,0.8,1.2,1.6,2.0,2.5,4.0")
    args = ap.parse_args()
    os.makedirs(args.out, exist_ok=True)
    only = set(x for x in args.only.split(",") if x)
    want = lambda s: not only or s in only  # noqa: E731
    rep = {"shots": []}
    sess = Session(args, "ig_robot_shots")
    sess.start()

    def shot(name, note=""):
        path = os.path.join(args.out, name + ".png")
        sess.screenshot(path)
        rep["shots"].append({"png": path, "note": note})
        print("shot", path, note, flush=True)
        return path

    def close(name, ang=0.6, dist=190, elev=0.42, ty=30, fov=40, **kw):
        path = os.path.join(args.out, name + ".png")
        ok = save_data_url(sess.safe_js(CLOSE_JS, dict(ang=ang, dist=dist, elev=elev, ty=ty, fov=fov, **kw)), path)
        rep["shots"].append({"png": path, "close": True, "ok": ok})
        print("close", path, ok, flush=True)
        return path

    def probe(ph=0):
        if sess.screen() == "draft":
            sess.press("Digit1")
            time.sleep(0.4)
        return sess.safe_js(PROBE_JS, {"phase": ph}) or {}

    try:
        url = build_url(args.base, autostart=1, dev=1, titan=args.titan, biome="whitestacks", seed=args.seed, noslate=1)
        sess.goto(url)
        sess.wait_bt(90)
        ok, scr = sess.wait_screen(("play",), 90)
        print("play", ok, scr, flush=True)
        sess.cheat("god", True)
        sess.cheat("noSpawns", True)
        sess.cheat("rank", 3)
        time.sleep(2.0)
        sess.cheat("killAll")
        sess.cheat("boss")
        # wait the intro out
        t_end = time.time() + 20
        while time.time() < t_end:
            o = probe()
            if (o.get("boss") or {}).get("introT", 1) <= 0:
                break
            time.sleep(0.2)
        rep["draws"] = sess.safe_js("() => { const B = window.__BT__; const r = B.renderBreakdown && B.renderBreakdown(80);"
                                    " return r ? r.groups : null; }")
        print("draws", json.dumps(rep["draws"]), flush=True)

        if want("moves"):
            for attack in ("coneBreath", "pawSlam", "plateVolley", "ridgeCharge", "breathSlam"):
                ph = PHASE[attack]
                got = False
                t_end = time.time() + args.seconds
                while time.time() < t_end:
                    o = probe(ph)
                    bo, tg = o.get("boss") or {}, o.get("tg")
                    if bo.get("attack") == attack and tg and 0.45 <= tg["frac"] <= 0.8:
                        sess.bt_call("freeze", True)
                        time.sleep(0.6)
                        shot("ig_%s_sizeIV" % attack, json.dumps(tg))
                        close("ig_%s_close" % attack, ang=0.55)
                        close("ig_%s_close_b" % attack, ang=-0.7)
                        close("ig_%s_close_hi" % attack, ang=0.25, dist=210, elev=0.95, ty=20)
                        sess.bt_call("freeze", False)
                        got = True
                        break
                    if want("charge") and attack == "ridgeCharge" and bo.get("attack") == "ridgeCharge" and bo.get("charge", 0) > 0:
                        pass
                    time.sleep(0.05)
                if attack == "coneBreath" and got:
                    t_end = time.time() + 10
                    while time.time() < t_end:
                        o = probe(ph)
                        if (o.get("boss") or {}).get("attack") == "coneBreath" and o.get("slushFresh", 0) > 0:
                            sess.bt_call("freeze", True)
                            time.sleep(0.6)
                            dbg = sess.safe_js(DOTS_JS)
                            print("spray debug", json.dumps(dbg), flush=True)
                            shot("ig_coneBreath_active_sizeIV", json.dumps({"slush": o.get("slush"), "dbg": dbg}))
                            bo = o.get("boss") or {}
                            import math
                            h = bo.get("heading", 0)
                            close("ig_coneBreath_active_close", ang=1.2, dist=210, elev=0.5, ty=18,
                                  ax=bo["x"] + math.sin(h) * 90, az=bo["z"] + math.cos(h) * 90)
                            close("ig_coneBreath_active_close_hi", ang=0.3, dist=240, elev=1.0, ty=10,
                                  ax=bo["x"] + math.sin(h) * 70, az=bo["z"] + math.cos(h) * 70)
                            sess.bt_call("freeze", False)
                            break
                        time.sleep(0.03)
                    else:
                        print("MISSED coneBreath active", flush=True)
                    # the brine slush left behind once the blast (and its pink cone) is over
                    t_end = time.time() + 8
                    while time.time() < t_end:
                        o = probe(ph)
                        if o.get("slush", 0) > 0 and not o.get("coneTg"):
                            time.sleep(0.4)
                            sess.bt_call("freeze", True)
                            time.sleep(0.6)
                            shot("ig_slush_after_sizeIV", json.dumps({"slush": o.get("slush")}))
                            close("ig_slush_after_close", ang=0.3, dist=200, elev=0.95, ty=0, ax=o["slushX"], az=o["slushZ"])
                            sess.bt_call("freeze", False)
                            break
                        time.sleep(0.05)
                    else:
                        print("MISSED slush after", flush=True)
                if attack == "plateVolley" and got:
                    t_end = time.time() + 10
                    while time.time() < t_end:
                        o = probe(ph)
                        pl = o.get("plate")
                        if pl:
                            sess.bt_call("freeze", True)
                            time.sleep(0.6)
                            shot("ig_plateVolley_flight_sizeIV", json.dumps(pl))
                            close("ig_plateVolley_flight_close", ang=0.5, dist=60, elev=0.35, ty=pl["y"], fov=40, ax=pl["x"], az=pl["z"])
                            sess.bt_call("freeze", False)
                            break
                        time.sleep(0.03)
                    else:
                        print("MISSED plate flight", flush=True)
                if attack == "ridgeCharge" and want("charge"):
                    t_end = time.time() + 12
                    while time.time() < t_end:
                        o = probe(ph)
                        bo = o.get("boss") or {}
                        if bo.get("attack") == "ridgeCharge" and bo.get("charge", 0) > 0:
                            time.sleep(0.25)
                            sess.bt_call("freeze", True)
                            time.sleep(0.6)
                            shot("ig_ridgeCharge_running_sizeIV")
                            close("ig_ridgeCharge_running_close", ang=0.9)
                            sess.bt_call("freeze", False)
                            break
                        time.sleep(0.05)
                if not got:
                    rep["shots"].append({"missed": attack})
                    print("MISSED", attack, flush=True)

        # quiet boss for the state shots: wait for no attack
        def idle(timeout=25):
            t_end = time.time() + timeout
            while time.time() < t_end:
                o = probe()
                bo = o.get("boss") or {}
                if bo.get("alive") and not bo.get("attack"):
                    return True
                time.sleep(0.05)
            return False

        if want("meter"):
            idle()
            sess.bt_call("freeze", True)
            sess.safe_js(SET_JS, {"meter": 0.9})
            time.sleep(1.0)
            shot("ig_meter90_sizeIV")
            close("ig_meter90_close", ang=-0.9, dist=150, elev=0.35, ty=40)
            sess.bt_call("freeze", False)
        if want("stagger"):
            idle()
            sess.bt_call("freeze", True)
            sess.safe_js(SET_JS, {"staggerT": 4.2, "meter": 0})
            time.sleep(1.4)
            shot("ig_stagger_sizeIV")
            close("ig_stagger_close", ang=0.7)
            sess.bt_call("freeze", False)
            time.sleep(0.3)
            sess.bt_call("freeze", True)
            sess.safe_js(SET_JS, {"staggerT": 0})
            sess.bt_call("freeze", False)
        if want("turn"):
            idle()
            sess.bt_call("freeze", True)
            time.sleep(0.8)
            for k in range(8):
                close("ig_turn_%d" % k, ang=k * 0.7853981634, dist=175, elev=0.38, ty=32)
            close("ig_top", ang=0.4, dist=190, elev=1.25, ty=20)
            sess.bt_call("freeze", False)
        if want("defeat"):
            times = [float(x) for x in args.defeat_times.split(",")]
            for pas in ("sizeIV", "close"):
                idle()
                sess.bt_call("freeze", True)
                sess.safe_js(SET_JS, {"alive": True})
                time.sleep(2.0)
                sess.safe_js(SET_JS, {"alive": False})
                t0 = time.time()
                for tt in times:
                    time.sleep(max(0, t0 + tt - time.time()))
                    el = time.time() - t0
                    y = sess.safe_js(BODY_JS)
                    if pas == "sizeIV":
                        shot("ig_defeat_%.2fs_sizeIV" % tt, json.dumps({"elapsed": round(el, 2), "bodyY": y}))
                    else:
                        close("ig_defeat_%.2fs_close" % tt, ang=1.45, dist=200, elev=0.38, ty=16)
                    print("defeat", pas, "t=%.2f elapsed=%.2f bodyY=%s" % (tt, el, y), flush=True)
                sess.safe_js(SET_JS, {"alive": True})
                sess.bt_call("freeze", False)
                time.sleep(1.0)
        if want("side"):
            for bid in ("irongully", "caisson4", "parkade6"):
                sess.bt_call("freeze", False)
                sess.safe_js(CLEAR_JS)
                time.sleep(0.3)
                print("bossSpawn", bid, sess.cheat("bossSpawn", bid), flush=True)
                t_end = time.time() + 25
                while time.time() < t_end:
                    o = probe()
                    bo = o.get("boss") or {}
                    if bo.get("id") == bid and bo.get("introT", 1) <= 0 and not bo.get("attack"):
                        break
                    time.sleep(0.1)
                print("side boss", (probe().get("boss") or {}).get("id"), flush=True)
                sess.bt_call("freeze", True)
                time.sleep(0.8)
                shot("side_%s_sizeIV" % bid)
                close("side_%s_close" % bid, ang=0.6, dist=230, elev=0.4, ty=34)
                sess.bt_call("freeze", False)
        rep["diag"] = sess.diagnostics() if hasattr(sess, "diagnostics") else None
    finally:
        sess.close()
    with open(os.path.join(args.out, "ig_shots.json"), "w", encoding="utf-8") as f:
        json.dump(rep, f, indent=1, default=str)


if __name__ == "__main__":
    main()
