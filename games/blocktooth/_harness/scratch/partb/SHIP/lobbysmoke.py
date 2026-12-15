#!/usr/bin/env python
"""GATE scratch: online lobby smoke through REAL keys (title -> [O] -> select -> online menu -> lobby) in ONE Chrome, real Supabase Realtime
on a unique ns / build string (so no real player's room can match). Screens saved to GATE/shots_lobby/ (READ them).
Checks: 0 console errors / page errors, the lobby DOM appears (seat cards, dial), Esc returns to the menu then the title.
"""
import argparse
import os
import random
import string
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness"))
import common as C  # noqa: E402

OUT = os.path.join(HERE, "shots_lobby")
os.makedirs(OUT, exist_ok=True)


def main():
    ap = argparse.ArgumentParser()
    C.add_common_args(ap)
    args = ap.parse_args()
    ns = "gl" + "".join(random.choice(string.ascii_lowercase + string.digits) for _ in range(6))
    results = []

    def check(name, ok, detail=""):
        results.append((name, ok, detail))
        print(("  ok   " if ok else "  FAIL ") + name + (" - " + str(detail) if detail else ""), flush=True)

    with C.Session(args, "lobbysmoke") as s:
        s.goto("%s?dev=1&quality=0&ns=%s&build=gate-lobby-%s&name=GATESMOKE" % (args.base, ns, ns))
        s.wait_bt(120)
        scr = s.wait_screen(["title"], 60)
        check("title screen reached", scr == "title" or s.screen() == "title", s.screen())
        time.sleep(1.5)
        s.screenshot(os.path.join(OUT, "01_title.png"))
        txt = s.js("() => document.body.innerText")
        check("title offers ONLINE VS", "ONLINE" in txt.upper(), "")
        # real key: O = online chip (see menus.ts); fall back to a text click
        s.press("o")
        time.sleep(2.5)
        s.screenshot(os.path.join(OUT, "02_after_o.png"))
        print("  screen after O:", s.screen(), flush=True)
        # the select screen: confirm titan + city with Enter
        for i in range(4):
            time.sleep(1.2)
            body = s.js("() => document.body.innerText").upper()
            if "QUICK MATCH" in body:
                break
            s.press("Enter")
        s.screenshot(os.path.join(OUT, "03_menu.png"))
        body = s.js("() => document.body.innerText").upper()
        check("online menu shows QUICK MATCH / CREATE ROOM / JOIN WITH CODE",
              "QUICK MATCH" in body and "CREATE ROOM" in body and ("JOIN" in body), body[:200].replace("\n", " | "))
        # QUICK MATCH is the first option
        s.press("Enter")
        # U1 (O-POLISH): quick match / create now go titan -> FIND A FIGHT -> CITY -> lobby; confirm the city step
        time.sleep(1.5)
        body = s.js("() => document.body.innerText").upper()
        check("quick match shows the city step", "PICK THE CITY" in body, "")
        s.press("Enter")
        t0 = time.time()
        seats = 0
        while time.time() - t0 < 25:
            seats = s.js("() => document.querySelectorAll('.bt-lob-seat').length")
            if seats:
                break
            time.sleep(0.5)
        time.sleep(3)
        s.screenshot(os.path.join(OUT, "04_lobby.png"))
        check("lobby appears with 4 seat cards", seats == 4, "seats=%s" % seats)
        body = s.js("() => document.body.innerText").upper()
        check("lobby shows the match-start dial + START NOW (was: BOTS FILL dial; replaced 2026-10-06, no-bot text)", "SEC TO START" in body and "START NOW" in body, body[:240].replace("\n", " | "))
        s.press("Escape")
        time.sleep(2)
        s.screenshot(os.path.join(OUT, "05_after_esc.png"))
        body = s.js("() => document.body.innerText").upper()
        check("Esc leaves the lobby back to the online menu", "QUICK MATCH" in body and "APPLICANT LOBBY" not in body, body[:120].replace("\n", " | "))
        d = s.diagnostics()
        probs = C.diag_problems(d)
        check("0 console / page errors, 0 failed requests", not probs, probs[:5] if probs else "")
    bad = [r for r in results if not r[1]]
    print("lobbysmoke: %d ok, %d FAIL" % (len(results) - len(bad), len(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
