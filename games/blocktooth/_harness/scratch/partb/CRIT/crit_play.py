#!/usr/bin/env python
"""CRIT lane: REAL-KEY critic run of BLOCKTOOTH VS PRACTICE (no cheats; __BT__ / the World are read-only observation).

  python crit_play.py --tag m1 --titan molo --biome grideast [--then-rematch voltkite] [--seconds 1500]

Walks the real menus from the title (V chip -> titan -> city -> start), then plays with page.keyboard only
(WASD held toward food / ring / rival / tender, Space hook, Shift dash, 1/2/3 on the CARD RAIL). Logs a timeline
(phase changes, level ups, KOs, evictions, tender events, ring steps, crown, rail) to <tag>_timeline.log and takes
screenshots at moments of interest into shots/<tag>_*.png. With --then-rematch <titan> it presses the end-card keys
(Enter, pick the titan, Enter) to start the second match and plays it with the same loop (tag m2).
"""
import argparse
import json
import math
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
BT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(BT, "_harness"))
sys.path.insert(0, os.path.join(BT, "_harness", "vs"))
import common  # noqa: E402
from common import Session, add_common_args, diag_problems, world_to_keys  # noqa: E402
from playtest import OBS_JS  # noqa: E402
from vsmenu import goto_vs_practice, page_text, vs_obs  # noqa: E402

SHOTS = os.path.join(HERE, "shots")
DOM_JS = r"""() => { try { const B = window.__BT__; const d = B.vs.dom(); const v = B.vs.state();
  return { dom: d, st: v ? { crown: v.crown, ring: v.ring, tenders: v.tenders, cam: v.camera, mode: v.mode, view: v.view, local: v.local, winner: v.winner } : null, fps: B.state().fps, screen: B.state().screen };
 } catch (e) { return { err: String(e) }; } }"""


class Logger:
    def __init__(self, path):
        self.path = path
        self.t0 = time.time()

    def __call__(self, msg):
        line = "[%s +%4.0fs] %s" % (time.strftime("%H:%M:%S"), time.time() - self.t0, msg)
        print(line, flush=True)
        with open(self.path, "a", encoding="utf-8") as f:
            f.write(line + "\n")


def play_match(sess, args, tag, log, titan_slot_hint=None):
    """Play one VS match to its end card. Returns a summary dict."""
    S = {"tag": tag, "phases": [], "kos": [], "tenders": [], "ringSteps": [], "crowns": [], "railOpens": 0, "railPicks": 0, "railKeys": 0,
         "railClockStall": 0, "maxLevel": 1, "result": None, "pause": 0, "draft": 0, "samples": 0, "fpsMin": 999, "fpsSum": 0.0, "shots": [], "endText": ""}
    t_start = time.time()
    t_end = t_start + args.seconds
    shot_n = 0
    next_shot = t_start + 4.0
    last_sample = 0.0
    last_space = last_shift = 0.0
    prev_seats = {}
    prev_tender = []
    prev_ring_step = None
    prev_crown = None
    prev_phase = None
    prev_rail = False
    rail_open_clock = None
    detour_until = 0.0
    detour = (0.0, 0.0)
    prog_t = time.time()
    prog_pos = None
    banned = []
    draft_i = 0
    me_slot = None
    spec_pressed = 0
    ev_shots = {}
    clock_wall = []   # (wall, matchclock) for sim-rate
    no_state = 0

    def shot(name, force=False):
        nonlocal shot_n
        if not force and ev_shots.get(name.split("_")[0], 0) >= 6:
            return
        ev_shots[name.split("_")[0]] = ev_shots.get(name.split("_")[0], 0) + 1
        p = os.path.join(SHOTS, "%s_%s.png" % (tag, name))
        if sess.screenshot(p):
            S["shots"].append(os.path.basename(p))

    while time.time() < t_end:
        t0 = time.time()
        now = t0
        banned = [b for b in banned if b[2] > now]
        obs = sess.safe_js(OBS_JS, {"banned": [[b[0], b[1]] for b in banned]})
        s = (obs or {}).get("s") if isinstance(obs, dict) else None
        vo = vs_obs(sess)
        if not isinstance(s, dict) or not vo.get("world"):
            no_state += 1
            if no_state > 100:
                S["fatal"] = "state/World unavailable for 10 s"
                break
            time.sleep(0.1)
            continue
        no_state = 0
        scr = s.get("screen")
        vs = vo.get("vs") or {}
        players = vo.get("players") or []
        view = vo.get("view") or 0
        me = players[view] if players and view < len(players) else {}
        if me_slot is None and me:
            me_slot = me.get("slot")
        clock = vs.get("clock") or 0.0
        ph = vs.get("phase")
        clock_wall.append((now, clock))

        # ---- timeline events
        if ph != prev_phase:
            S["phases"].append((ph, round(clock, 1), round(now - t_start, 1)))
            log("PHASE %s at match clock %.1f s (wall +%.0f s)" % (ph, clock, now - t_start))
            shot("phase_%s" % ph, True)
            prev_phase = ph
        for p in players:
            k = p["slot"]
            pv = prev_seats.get(k)
            if pv is not None:
                if p["level"] != pv["level"] and k == me_slot:
                    log("LEVEL me LV %d -> %d (clock %.0f)" % (pv["level"], p["level"], clock))
                if p["level"] > pv["level"] and p["level"] in (7, 16, 27, 35) :
                    log("RANK-UP seat %d reached LV %d (clock %.0f)" % (k, p["level"], clock))
                if (p["evictions"] or 0) > (pv["evictions"] or 0):
                    log("EVICTED seat %d (%s) LV %d -> %d (clock %.0f, evictions %d)" % (k, p["titan"], pv["level"], p["level"], clock, p["evictions"]))
                    S["kos"].append(("evict", k, round(clock, 1)))
                    shot("ko_evict_s%d" % k)
                if p["elim"] and not pv["elim"]:
                    log("ELIMINATED seat %d (%s) place %s (clock %.0f)" % (k, p["titan"], p.get("place"), clock))
                    S["kos"].append(("elim", k, round(clock, 1)))
                    shot("ko_elim_s%d" % k, True)
            prev_seats[k] = p
        for i, t in enumerate(vs.get("tenders") or []):
            old = prev_tender[i]["state"] if i < len(prev_tender) else None
            if t["state"] != old:
                log("TENDER %d %s: %s -> %s (clock %.0f)" % (i + 1, t["gate"], old, t["state"], clock))
                S["tenders"].append((i + 1, t["gate"], old, t["state"], round(clock, 1)))
                shot("tender%d_%s" % (i + 1, t["state"]))
        prev_tender = vs.get("tenders") or []
        rg = vs.get("ring") or {}
        if rg and rg.get("step") != prev_ring_step:
            log("RING step %s radius %.0f (clock %.0f)" % (rg.get("step"), rg.get("r", 0), clock))
            S["ringSteps"].append((rg.get("step"), round(rg.get("r", 0)), round(clock, 1)))
            if prev_ring_step is not None:
                shot("ring_%s" % rg.get("step"))
            prev_ring_step = rg.get("step")
        if vs.get("crown") != prev_crown:
            log("CROWN (FRONT PAGE) -> seat %s (clock %.0f)" % (vs.get("crown"), clock))
            S["crowns"].append((vs.get("crown"), round(clock, 1)))
            prev_crown = vs.get("crown")
        S["maxLevel"] = max(S["maxLevel"], int(me.get("level") or 1))

        # ---- periodic sample
        if now - last_sample > 6.0:
            last_sample = now
            d = sess.safe_js(DOM_JS) or {}
            fps = d.get("fps") or 0
            S["samples"] += 1
            if fps:
                S["fpsMin"] = min(S["fpsMin"], fps)
                S["fpsSum"] += fps
            seats = " | ".join("%d:%s LV%d %d%%%s%s ko%s ev%s" % (p["slot"], p["titan"][:4], p["level"], round(100 * (p["hp"] or 0) / max(1, p["maxHp"] or 1)),
                                                               "" if p["alive"] else " DEAD", " ELIM" if p["elim"] else "", p["ko"], p["evictions"]) for p in players)
            dm = d.get("dom") or {}
            log("T %5.1fs %s fps %.0f ring %s | %s | feed %s | banner %s rail %s" % (clock, ph, fps, round(rg.get("r", 0)) if rg else "-", seats,
                                                                                        (dm.get("feed") or [])[:2], dm.get("bannerText"), dm.get("railOn")))
        if now >= next_shot:
            shot("auto_%03d" % shot_n, True)
            shot_n += 1
            next_shot = now + 25.0

        # ---- end of match
        if vo.get("result"):
            sess.release_all()
            S["result"] = {"result": vo.get("result"), "winner": vs.get("winner"), "clock": round(clock, 1), "phase": ph,
                           "places": [p.get("place") for p in players], "levels": [p.get("level") for p in players],
                           "ko": [p.get("ko") for p in players], "ev": [p.get("evictions") for p in players], "score": [p.get("score") for p in players]}
            log("MATCH OVER %s" % json.dumps(S["result"]))
            break
        if scr == "pause":
            sess.release_all()
            S["pause"] += 1
            sess.press("Escape")
            time.sleep(0.5)
            continue
        if scr == "draft":
            S["draft"] += 1
            log("!! modal DRAFT screen opened during VS (sim frozen)")
            sess.release_all()
            sess.press("Digit1")
            time.sleep(0.5)
            continue

        # ---- eliminated / evicted: spectate or wait
        if me and (me.get("elim") or not me.get("alive")):
            sess.release_all()
            if me.get("elim") and spec_pressed < 3 and now - last_space > 3.0:
                sess.press("KeyE")
                spec_pressed += 1
                last_space = now
                log("spectate key E (seat %s eliminated)" % me_slot)
                time.sleep(0.8)
                shot("spectate_%d" % spec_pressed, True)
            time.sleep(0.2)
            continue

        # ---- CARD RAIL (real 1/2/3 key); sim must keep running (match clock advances, screen stays 'play')
        rail_now = bool(me.get("railOpen") or me.get("offer"))
        if rail_now and not prev_rail:
            S["railOpens"] += 1
            rail_open_clock = clock
            log("RAIL open for me (offer %s, LV %s, clock %.1f)" % (me.get("offer"), me.get("level"), clock))
            shot("rail_open")
        prev_rail = rail_now
        if rail_now and now - last_shift >= 0:
            key = ["Digit1", "Digit2", "Digit3"][draft_i % 3]
            before = int(me.get("owned") or 0)
            c_before = clock
            time.sleep(0.8)   # let the rail be seen (and screenshot) before picking
            sess.press(key)
            S["railKeys"] += 1
            deadline = time.time() + 2.0
            grew = False
            while time.time() < deadline:
                v2 = vs_obs(sess)
                pl = (v2.get("players") or [{}])[v2.get("view") or 0]
                if int(pl.get("owned") or 0) > before:
                    grew = True
                    c_after = (v2.get("vs") or {}).get("clock") or 0
                    if c_after <= c_before + 0.05:
                        S["railClockStall"] += 1
                    log("RAIL pick key %s -> owned %d -> %d, match clock %.2f -> %.2f (sim kept running: %s), screen %s" % (
                        key, before, int(pl.get("owned") or 0), c_before, c_after, c_after > c_before, sess.screen()))
                    break
                time.sleep(0.1)
            if grew:
                S["railPicks"] += 1
            else:
                log("RAIL key %s did not grow owned (%d)" % (key, before))
            draft_i += 1

        # ---- steering: paint > ring > tender (OPEN HOUSE/TAKEOVER, trailing) > rival > food
        T = obs.get("t") or {}
        tx, tz = T.get("x"), T.get("z")
        x, z = me.get("x"), me.get("z")
        H = T.get("height") or 1.2
        threat = obs.get("threat")
        dx = dz = 0.0
        ring = vs.get("ring")
        rivals = [p for p in players if p.get("slot") != me.get("slot") and p.get("alive") and not p.get("elim")]
        near = None
        if rivals and isinstance(tx, (int, float)):
            near = min(rivals, key=lambda p: math.hypot(p["x"] - tx, p["z"] - tz))
        hpf = (me.get("hp") or 0) / (me.get("maxHp") or 1)
        vst = sess.safe_js("() => { const B = window.__BT__; const v = B.vs.state(); return v ? v.tenders : []; }", default=[]) or []
        live_t = [t for t in vst if t.get("state") == "live"]
        if threat:
            dx, dz = threat["dx"], threat["dz"]
        elif now < detour_until:
            dx, dz = detour
        elif ring and ph in ("final", "last") and isinstance(tx, (int, float)) and math.hypot(ring["cx"] - tx, ring["cz"] - tz) > max(5.0, ring["r"] - 2.0 * H):
            dx, dz = ring["cx"] - tx, ring["cz"] - tz
        elif live_t and isinstance(tx, (int, float)) and ph in ("open", "takeover") and hpf > 0.5 and math.hypot(live_t[0]["x"] - tx, live_t[0]["z"] - tz) < 90:
            t0_ = live_t[0]
            ddx, ddz = t0_["x"] - tx, t0_["z"] - tz
            dd = math.hypot(ddx, ddz) or 1
            dx, dz = (ddx / dd, ddz / dd) if dd > 1.2 * H else (0.0, 0.0)
        elif near and ph in ("takeover", "final", "last") and isinstance(tx, (int, float)):
            rx, rz = near["x"] - tx, near["z"] - tz
            d = math.hypot(rx, rz) or 1.0
            if hpf < 0.3 or (near.get("rank", 0) > me.get("rank", 0) + 1 and hpf < 0.8):
                dx, dz = -rx / d, -rz / d
            elif hpf > 0.55 and near.get("rank", 0) <= me.get("rank", 0) + 1:
                dx, dz = (rx / d, rz / d) if d > 0.8 * H else (0.0, 0.0)
            elif obs.get("food"):
                f = obs["food"]
                dx, dz = f["x"] - tx, f["z"] - tz
        elif obs.get("food") and isinstance(tx, (int, float)):
            f = obs["food"]
            dx, dz = f["x"] - tx, f["z"] - tz
        else:
            a = (now - t_start) * 0.35
            dx, dz = math.sin(a), math.cos(a)
        bd = obs.get("bounds")
        if bd and isinstance(tx, (int, float)):
            edge = max(4.0, 2 * H)
            if tx < bd["minX"] + edge:
                dx = abs(dx) + 0.5
            if tx > bd["maxX"] - edge:
                dx = -abs(dx) - 0.5
            if tz < bd["minZ"] + edge:
                dz = abs(dz) + 0.5
            if tz > bd["maxZ"] - edge:
                dz = -abs(dz) - 0.5
        keys = world_to_keys(dx, dz) or ({"KeyW"} if (dx or dz) else set())
        sess.hold(keys)

        if prog_pos is None:
            prog_pos, prog_t = (x, z), now
        elif now - prog_t >= 1.5:
            if isinstance(x, (int, float)) and prog_pos[0] is not None and keys:
                moved = math.hypot(x - prog_pos[0], z - prog_pos[1])
                if moved < max(1.0, 0.4 * H) and not threat and not (near and math.hypot(near["x"] - x, near["z"] - z) < 1.2 * H):
                    mag = math.hypot(dx, dz) or 1.0
                    sgn = 1 if int(now) % 2 else -1
                    detour = (-dz / mag * sgn, dx / mag * sgn)
                    detour_until = now + 1.0
                    f = obs.get("food")
                    if f:
                        banned.append((f["x"], f["z"], now + 12.0))
            prog_pos, prog_t = (x, z), now

        cd = T.get("abilityCd")
        if (cd is not None and cd <= 0 and now - last_space > 1.0) or (cd is None and now - last_space > 2.5):
            sess.press("Space")
            last_space = now
        charges = T.get("dashCharges")
        urgent = bool(threat) and threat.get("tLeft", 9) < 0.45
        if (urgent or now - last_shift > 5.0) and (charges is None or charges >= 1) and now - last_shift > 0.35:
            sess.press("Shift")
            last_shift = now
        dt = time.time() - t0
        if dt < 0.1:
            time.sleep(0.1 - dt)
    sess.release_all()
    # sim rate
    if len(clock_wall) > 10:
        w0, c0 = clock_wall[0]
        w1, c1 = clock_wall[-1]
        S["simRate"] = round((c1 - c0) / max(1e-6, (w1 - w0)), 3)
    if S["samples"]:
        S["fpsAvg"] = round(S["fpsSum"] / S["samples"], 1)
    return S


def end_card(sess, tag, log, S):
    time.sleep(1.5)
    sess.screenshot(os.path.join(SHOTS, "%s_end_1.png" % tag))
    time.sleep(4.0)
    sess.screenshot(os.path.join(SHOTS, "%s_end_2.png" % tag))
    txt = page_text(sess)
    S["endText"] = txt[:1800]
    d = sess.safe_js(DOM_JS) or {}
    log("END CARD screen=%s text: %s" % (sess.screen(), " / ".join(txt.split("\n")[:60])[:1500]))


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--angle", default="")
    ap.add_argument("--tag", default="m1")
    ap.add_argument("--titan", default="molo")
    ap.add_argument("--biome", default="grideast")
    ap.add_argument("--seconds", type=float, default=1500.0)
    ap.add_argument("--then-rematch", default="")
    ap.add_argument("--seconds2", type=float, default=1500.0)
    ap.add_argument("--seed", type=int, default=0)
    args = ap.parse_args()
    args.no_serve = True
    if args.angle:
        common.FLAGS[:] = [f.replace("d3d11", args.angle) for f in common.FLAGS]
    os.makedirs(SHOTS, exist_ok=True)
    log = Logger(os.path.join(HERE, "%s_timeline.log" % args.tag))
    out = {}
    sess = Session(args, "crit")
    sess.start()
    try:
        url = args.base + "?dev=1&quality=0" + ("&seed=%d" % args.seed if args.seed else "")
        log("open %s (dev=1 only exposes __BT__ for observation; NO cheat.* / vs.dev.* is called)" % url)
        sess.goto(url, timeout_s=600)
        if not sess.wait_bt(120):
            log("FATAL __BT__ missing")
            return 2
        ok, det = goto_vs_practice(sess, args.titan, args.biome, log=log, timeout_s=300)
        log("menus %s %s" % ("OK" if ok else "FAIL", json.dumps(det)[:500]))
        if not ok:
            return 2
        sess.release_all()
        S = play_match(sess, args, args.tag, log)
        end_card(sess, args.tag, log, S)
        out[args.tag] = S
        if args.then_rematch and S.get("result"):
            # end card: Enter = REMATCH -> TITAN SWAP window -> pick -> Enter
            idx = {"molo": 0, "voltkite": 1, "hearthback": 2, "briarwick": 3}[args.then_rematch]
            sess.press("Enter")
            time.sleep(1.5)
            sess.screenshot(os.path.join(SHOTS, "%s_swap.png" % args.tag))
            cur = 0
            for _ in range(idx):
                sess.press("ArrowRight")
                time.sleep(0.4)
            sess.screenshot(os.path.join(SHOTS, "%s_swap_picked.png" % args.tag))
            sess.press("Enter")
            log("rematch: TITAN SWAP -> %s locked with Enter" % args.then_rematch)
            t0 = time.time()
            while time.time() - t0 < 300:
                o = vs_obs(sess)
                if o.get("world") and o.get("mode") == "vs" and not o.get("result") and (o.get("vs") or {}).get("phase"):
                    break
                time.sleep(0.5)
            log("second match world up after %.0f s; seats %s" % (time.time() - t0, [(p["slot"], p["titan"], p["bot"]) for p in (vs_obs(sess).get("players") or [])]))
            args.seconds = args.seconds2
            S2 = play_match(sess, args, "m2", log)
            end_card(sess, "m2", log, S2)
            out["m2"] = S2
        d = sess.diagnostics()
        out["diag_problems"] = diag_problems(d)
        log("DIAG problems: %s" % json.dumps(out["diag_problems"])[:800])
    finally:
        sess.release_all()
        with open(os.path.join(HERE, "%s_summary.json" % args.tag), "w", encoding="utf-8") as f:
            json.dump(out, f, indent=1, default=str)
        sess.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
