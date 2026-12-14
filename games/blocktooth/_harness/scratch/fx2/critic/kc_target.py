#!/usr/bin/env python
"""Targeted gatekeeper fights (cheats only SET UP: level + a real lock; the fight is real keys, god OFF).
   --mode tank  : never dodge (react 99) — walk in and attack. How much does ignoring every tell cost?
   --mode avoid : run away from the gatekeeper with real keys; pressure / hunt / cut-off / fatigue bound.
"""
import argparse, json, math, os, sys, time, traceback
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from fcrit import HOOK_JS, DRAIN_JS, POLICY_JS  # noqa
from common import Session, add_common_args, build_url, dismiss_slate, ensure_play, world_to_keys  # noqa

GID = {1: "stencil1", 2: "cordon2", 3: "switchboard5"}
LV = {1: 7, 2: 16, 3: 27}


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--titan", default="voltkite")
    ap.add_argument("--biome", default="grideast")
    ap.add_argument("--seed", type=int, default=31)
    ap.add_argument("--mode", default="tank")
    ap.add_argument("--slots", default="1,2,3")
    ap.add_argument("--budget", type=float, default=150)
    ap.add_argument("--tag", default="t1")
    args = ap.parse_args()
    args.base = "http://localhost:5283/"; args.no_serve = True
    out = os.path.join(HERE, args.tag); os.makedirs(out, exist_ok=True)
    logf = open(os.path.join(out, "log.txt"), "a", encoding="utf-8")
    evf = open(os.path.join(out, "events.jsonl"), "a", encoding="utf-8")
    camf = open(os.path.join(out, "cam.jsonl"), "a", encoding="utf-8")
    t0 = time.time()

    def log(m):
        line = "[%7.1f] %s" % (time.time() - t0, m); print(line, flush=True); logf.write(line + "\n"); logf.flush()

    S = Session(args, "kct")
    S.start()
    n = [0]

    def shot(nm):
        n[0] += 1; p = os.path.join(out, "%03d_%s.png" % (n[0], nm)); S.screenshot(p); log("shot " + os.path.basename(p))

    def flush():
        d = S.safe_js(DRAIN_JS)
        if isinstance(d, dict):
            for e in d.get("log") or []: evf.write(json.dumps(e) + "\n")
            for c in d.get("cam") or []: camf.write(json.dumps(c) + "\n")
            evf.flush(); camf.flush()
            return d.get("log") or []
        return []

    def cheat(nm, *a):
        ok, v = S.cheat(nm, *a); log("CHEAT %s%r -> %s %s" % (nm, a, ok, v)); return v

    try:
        for slot in [int(x) for x in args.slots.split(",")]:
            gid = GID[slot]
            S.release_all()
            S.goto(build_url(args.base, dev=1, noslate=1, autostart=1, titan=args.titan, biome=args.biome, seed=args.seed + slot))
            S.wait_bt(90)
            ok, scr = S.wait_screen(("play", "slate", "draft"), 90)
            if scr == "slate": dismiss_slate(S, 20)
            ensure_play(S, 20)
            log("slot %d %s: %s" % (slot, gid, S.safe_js(HOOK_JS)))
            if slot > 1: cheat("gatesOpen", slot - 1)
            cheat("level", LV[slot] - 1)
            time.sleep(0.6); ensure_play(S, 8)
            S.js("() => { const T = window.__BT__.world.titan; T.xp = T.xpToNext - 1; }")
            cheat("xp", 2)
            dl = time.time() + 30
            spawned = False
            while time.time() < dl:
                ensure_play(S, 3)
                st = S.state() or {}
                b = st.get("boss") or {}
                if b.get("id") == gid and b.get("alive") and (b.get("introT") or 0) <= 0:
                    spawned = True; break
                time.sleep(0.2)
            if not spawned:
                log("gate %s never arrived: %s" % (gid, json.dumps((S.state() or {}).get("gates"))[:300])); continue
            st = S.state() or {}
            hp0, mx = st.get("hp"), st.get("maxHp")
            if args.mode == "avoid": cheat("god", True)
            log("FIGHT %s mode %s start t=%.1f hp %s/%s" % (gid, args.mode, st.get("t"), hp0, mx))
            tstart = st.get("t") or 0
            shot("%s_%s_start" % (args.mode, gid))
            last_space = 0; ended = None; last_shot = time.time(); mind = 1e9; maxd = 0; subs_last = [None]; subs_time = {}
            while True:
                st = S.state() or {}
                scr = st.get("screen")
                if scr == "end":
                    ended = "DEAD" if (st.get("run") or {}).get("result") == "dead" else "end"; break
                if scr in ("draft", "pause"):
                    ensure_play(S, 5); continue
                b = st.get("boss") or {}
                if not b.get("alive") or b.get("id") != gid:
                    ended = "killed"; break
                if (st.get("t") or 0) - tstart > args.budget:
                    ended = "budget"; break
                if args.mode == "tank":
                    pol = S.safe_js(POLICY_JS, {"react": 99, "reachH": 0.9, "holdH": 3.2, "chase": True, "dash": False}) or {}
                    dx, dz = pol.get("dx") or 0, pol.get("dz") or 0
                    S.hold(world_to_keys(dx, dz) if (dx or dz) else set())
                    if pol.get("space") and time.time() - last_space > 0.9:
                        S.press("Space", 40); last_space = time.time()
                else:   # avoid: walk directly away from the rig, steer off map edges, dash when it closes
                    g = S.js("() => { const W = window.__BT__.world, T = W.titan, b = W.boss; const B = W.city.bounds;"
                             " return {tx: T.x, tz: T.z, bx: b.x, bz: b.z, H: b.data.H, B, pr: W.gates.pressure, ign: W.gates.ignoredS, eng: W.gates.engagedS,"
                             " hp: b.hp / b.maxHp, dc: T.dashCharges, sub: b.subtitle, t: W.t}; }")
                    dx, dz = g["tx"] - g["bx"], g["tz"] - g["bz"]; d = math.hypot(dx, dz) or 1
                    mind = min(mind, d / g["H"]); maxd = max(maxd, d / g["H"])
                    sub = g.get("sub") or ""
                    if sub != subs_last[0]:
                        subs_last[0] = sub; log("SUB +%.1f '%s' d=%.2fH pr %s ign %.1f" % (g["t"] - tstart, sub, d / g["H"], g["pr"], g["ign"]))
                    for kk in ("RAMMING", "CUTTING"):
                        if kk in sub: subs_time[kk] = subs_time.get(kk, 0) + 1
                    ux, uz = dx / d, dz / d
                    B = g["B"]; e = 3 * g["H"]
                    if g["tx"] < B["minX"] + e: ux += 1.2
                    if g["tx"] > B["maxX"] - e: ux -= 1.2
                    if g["tz"] < B["minZ"] + e: uz += 1.2
                    if g["tz"] > B["maxZ"] - e: uz -= 1.2
                    S.hold(world_to_keys(ux, uz) or {"KeyW"})
                    if d / g["H"] < 4 and (g.get("dc") or 0) >= 1 and time.time() - last_space > 1.0:
                        S.press("ShiftLeft", 50); last_space = time.time()
                for e in flush():
                    if e["type"] in ("gateEscalate", "gateReposition", "gateRam", "bossStagger", "bossPhase"):
                        log("EV %s %s t=+%.1f bHp %s" % (e["type"], e.get("level", ""), e["t"] - tstart, e.get("bHp")))
                if time.time() - last_shot > 20:
                    last_shot = time.time(); shot("%s_%s_%03d" % (args.mode, gid, int((st.get("t") or 0) - tstart)))
                time.sleep(0.08)
            if ended == "killed":
                for i, dt in enumerate((0.0, 0.5, 0.8, 1.2)):
                    time.sleep(dt); shot("%s_kill_%d" % (gid, i))
            S.release_all()
            st = S.state() or {}
            g = st.get("gates") or {}
            log("RESULT %s mode %s: %s at +%.1f s; titan hp %s/%s (start %s); pressure %s ignoredS %.1f engagedS %.1f; dist H min %.1f max %.1f" % (
                gid, args.mode, ended, (st.get("t") or 0) - tstart, int(st.get("hp") or 0), int(st.get("maxHp") or 0), hp0,
                g.get("pressure"), g.get("ignoredS") or 0, g.get("engagedS") or 0, mind if mind < 1e9 else -1, maxd))
            log("SUBTIME samples (x ~0.1 s) %s" % subs_time)
            shot("%s_%s_end_%s" % (args.mode, gid, ended))
            flush()
    except Exception:
        log("EXC " + traceback.format_exc())
    finally:
        flush()
        d = S.diagnostics()
        log("diag consoleErrors %d pageErrors %d" % (len(d["consoleErrors"]), len(d["pageErrors"])))
        S.close()


if __name__ == "__main__":
    main()
