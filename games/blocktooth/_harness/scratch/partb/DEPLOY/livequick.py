#!/usr/bin/env python
"""DEPLOY: LIVE quick-match smoke from ONE browser through real keys: title -> [O] -> select -> QUICK MATCH -> lobby -> 20 s countdown -> bots fill -> VS world in play."""
import argparse, os, random, string, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness")); sys.path.insert(0, os.path.join(ROOT, "_harness", "vs"))
import common as C  # noqa
from vsmenu import VS_OBS_JS  # noqa
OUT = os.path.join(HERE, "shots_livequick"); os.makedirs(OUT, exist_ok=True)

def main():
    ap = argparse.ArgumentParser(); C.add_common_args(ap); args = ap.parse_args()
    ns = "dq" + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(6))
    res = []
    def check(n, ok, d=""):
        res.append(ok); print(("  ok   " if ok else "  FAIL ") + n + (" - " + str(d) if d else ""), flush=True)
    with C.Session(args, "livequick") as s:
        s.goto("%s?dev=1&quality=0&ns=%s&build=deploy-live-%s&name=DEPLOYSMOKE" % (args.base, ns, ns))
        s.wait_bt(180)
        s.wait_screen(["title"], 120)
        check("title reached", s.screen() == "title", s.screen())
        time.sleep(1.5); s.screenshot(os.path.join(OUT, "01_title.png"))
        s.press("o"); time.sleep(2.5)
        for i in range(6):
            time.sleep(1.2)
            if "QUICK MATCH" in s.js("() => document.body.innerText").upper(): break
            s.press("Enter")
        body = s.js("() => document.body.innerText").upper()
        check("online menu QUICK MATCH/CREATE ROOM/JOIN", "QUICK MATCH" in body and "CREATE ROOM" in body and "JOIN" in body)
        s.screenshot(os.path.join(OUT, "02_menu.png"))
        s.press("Enter"); t0 = time.time(); seats = 0
        while time.time() - t0 < 60:
            seats = s.js("() => document.querySelectorAll('.bt-lob-seat').length")
            if seats: break
            time.sleep(0.5)
        time.sleep(3); s.screenshot(os.path.join(OUT, "03_lobby.png"))
        body = s.js("() => document.body.innerText").upper()
        check("lobby: 4 seat cards + BOTS FILL dial", seats == 4 and "BOTS FILL" in body, "seats=%s %s" % (seats, body[:160].replace("\n", " | ")))
        # wait for the 20 s countdown to expire and the match to start (no START NOW press: natural bot fill)
        t0 = time.time(); o = {}
        while time.time() - t0 < 240:
            o = s.safe_js(VS_OBS_JS, default={"world": False}) or {"world": False}
            if o.get("world") and o.get("mode") == "vs" and o.get("players"): break
            time.sleep(1.0)
        waited = time.time() - t0
        check("quick match started a VS world (natural bot fill)", bool(o.get("world") and o.get("mode") == "vs"), "after %.0fs in lobby-wait" % waited)
        pl = o.get("players") or []
        nb = sum(1 for p in pl if p.get("bot")); 
        check("4 titans, 3 bots + 1 human (quick match, solo human)", len(pl) == 4 and nb == 3, "players=%d bots=%d" % (len(pl), nb))
        time.sleep(8); o2 = s.safe_js(VS_OBS_JS, default={}) or {}
        check("sim advancing in the match", (o2.get("tick") or 0) > (o.get("tick") or 0), "tick %s -> %s phase %s" % (o.get("tick"), o2.get("tick"), (o2.get("vs") or {}).get("phase")))
        s.screenshot(os.path.join(OUT, "04_match.png"))
        print("  screen:", s.screen(), "| vs:", o2.get("vs", {}).get("phase"), flush=True)
        probs = C.diag_problems(s.diagnostics())
        check("0 console/page errors, 0 failed requests", not probs, probs[:6] if probs else "")
    print("livequick: %d/%d ok" % (sum(res), len(res)))
    return 0 if all(res) else 1

if __name__ == "__main__":
    sys.exit(main())
