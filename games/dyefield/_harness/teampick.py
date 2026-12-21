#!/usr/bin/env python
"""DYEFIELD — TEAM PICKS, two real clients (owner 2026-12-21: "if i create a room and a friend joins ... players should be able
to select their teams. if i play with a friend now we both are ORANGE but when the game starts they are switched to blue").

The REAL dev build + a LOCAL relay (wrangler dev, port 8790; reused when already up), Microsoft Edge (Playwright channel
'msedge'), real input only: page A is a desktop (mouse clicks), page B a phone (iPhone-size landscape, touch taps).

  python _harness/teampick.py            (vite :5224 + relay :8790 started if down)

Checks: CREATE ROOM / JOIN ROOM; each joiner is placed on the crew its lobby shows (one a side); B taps SUNCREW → both pages
show both on SUNCREW and Ann does not move (friends stack); DUEL moves the crossed pick back to AUTO with a note and refuses a
press on the full side; split teams; the lobby fits a phone (landscape touch; a 390 x 844 narrow window; a touch phone held
upright shows the turn-sideways card); START → in the match each page's own runner, every human's runner and the spawn side
equal what both lobbies showed. Shots: _shots/teampick/.
Exit: 0 all pass - 1 a check failed - 2 setup failure.
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
import time
import traceback

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import common as C  # noqa: E402
import online as O  # noqa: E402

SHOTS = os.path.join(C.ROOT, "_shots", "teampick")

LOBBY_JS = """() => {
  const r = document.querySelector('#df-online .dfo-s-room');
  if (!r || r.hidden) return null;
  const rows = [...r.querySelectorAll('.dfo-seat')].filter((li) => !li.hidden).map((li) => ({
    order: Number(li.style.order || 0), name: li.querySelector('.nm').textContent, bot: li.classList.contains('bot'),
    team: Number(li.dataset.team || 0), you: li.classList.contains('you'), auto: !!li.querySelector('.bdg.auto') }))
    .sort((a, b) => a.order - b.order);
  const box = r.querySelector('.dfo-teampick');
  const btn = (k) => { const b = document.getElementById('dfo-team-' + k); if (!b) return null; const q = b.getBoundingClientRect(); const tl = b.querySelector('.tl');
    return { on: b.classList.contains('on'), full: b.classList.contains('full'), ct: (b.querySelector('.ct') || {}).textContent || '',
             x: q.left, y: q.top, w: q.width, h: q.height, clipped: !!tl && tl.scrollWidth > tl.clientWidth + 1 }; };
  const card = r.querySelector('.dfo-seats');
  return { rows, picker: box && !box.hidden && box.offsetParent !== null ? { sun: btn('sun'), auto: btn('auto'), gulf: btn('gulf') } : null,
           mode: (r.querySelector('[data-opt=mode] .dfo-val') || {}).textContent, W: innerWidth, H: innerHeight,
           cardOverflowX: card ? card.scrollWidth > card.clientWidth + 1 : null,
           toasts: [...document.querySelectorAll('#df-online .dfo-toast')].map((t) => t.textContent) };
}"""
# (the card is position: fixed, so offsetParent is always null: judge it by hidden / display / its box)
ROTATE_JS = "() => { const e = document.getElementById('df-rotate'); if (!e || e.hidden || getComputedStyle(e).display === 'none') return null; const r = e.getBoundingClientRect(); return r.width >= innerWidth - 1 && r.height >= innerHeight - 1 ? true : null; }"


class EdgeRun(O.Run):
    def launch(self):
        if self.browser:
            try:
                self.browser.close()
            except Exception:
                pass
        flags = O.lna(C.FLAGS)
        self.browser = self.pw.chromium.launch(channel="msedge", headless=True, args=flags)
        self.report["browser"] = "msedge " + self.browser.version
        print("browser: Microsoft Edge %s (headless)" % self.browser.version)


def shot(p, tag):
    try:
        os.makedirs(SHOTS, exist_ok=True)
        p.page.screenshot(path=os.path.join(SHOTS, "%s_%s.png" % (tag, p.name)), scale="css", timeout=30_000)
    except Exception as e:
        print("shot %s failed: %s" % (tag, e))


def lobby(p):
    return p.ev(LOBBY_JS) or {}


def humans(lb):
    """{name: team} of the human rows as shown"""
    return {r["name"]: r["team"] for r in lb.get("rows", []) if not r["bot"]}


def wait_lobby(p, pred, timeout_s=15):
    t0 = time.time()
    lb = {}
    while time.time() - t0 < timeout_s:
        lb = lobby(p)
        try:
            if lb and pred(lb):
                return lb
        except Exception:
            pass
        time.sleep(0.25)
    return lb


def scenario(run):
    run.scenario("T", "team picks: CREATE ROOM (desktop, Edge) + JOIN ROOM (phone, touch), lobby = match")
    # quality=low on both pages: the box these runs share is often saturated, and a full-quality WebGL page there renders at ~4 fps
    A = O.Peer(run, "A", run.url(quality="low"), profile=run.profile("Ann", crew=1), viewport=(1100, 640), meter=False)
    B = O.Peer(run, "B", run.url(quality="low"), profile=run.profile("Ben", crew=1), viewport=O.PHONE_VIEW, touch=True, meter=False)
    peers = [A, B]
    try:
        run.ok(A.open_online() and B.open_online(), "both pages reach PLAY ONLINE", "%s / %s" % (A.screen(), B.screen()))
        A.pick("teams", "turf")
        run.ok(A.press("#dfo-door-create") and bool(A.wait_screen("room", 60)), "A: CREATE ROOM by a click -> the room screen", str(A.screen()))
        code = A.room_code()
        run.ok(len(code) == 4, "A: the room code shows", code)
        ok = B.press("#dfo-door-join") and bool(B.wait_screen("join", 30))
        B.type_code(code)
        time.sleep(0.3)
        ok = ok and B.press("#dfo-join-go") and bool(B.wait_screen("room", 60))
        run.ok(ok and bool(O.members_connected(A, 2)), "B: JOIN ROOM %s by touch taps; the room lists 2 humans" % code, str(B.screen()))

        # 1) joined: each player is placed on the crew the lobby shows it (one a side), as its own pick
        both = lambda lb: humans(lb).get("Ann") == 1 and humans(lb).get("Ben") == 2
        la, lb_ = wait_lobby(A, both), wait_lobby(B, both)
        run.ok(both(la) and both(lb_), "joined (both LOADOUT crews are SUNCREW): both lobbies show Ann SUNCREW, Ben GULF CREW",
               "A %s / B %s" % (humans(la), humans(lb_)))
        on = lambda lb, k: ((lb.get("picker") or {}).get(k) or {}).get("on")
        la = wait_lobby(A, lambda lb: on(lb, "sun"))
        lb_ = wait_lobby(B, lambda lb: on(lb, "gulf"))
        run.ok(on(la, "sun") and on(lb_, "gulf"), "YOUR TEAM shows on both pages with the shown crew pressed (A SUNCREW, B GULF CREW)", "%s / %s" % (json.dumps(la.get("picker")), json.dumps(lb_.get("picker"))))
        teams_seq = [r["team"] for r in la.get("rows", [])]
        run.ok(teams_seq == [1, 1, 1, 1, 2, 2, 2, 2], "the seat list is grouped: 4 SUNCREW rows then 4 GULF CREW rows (open seats tinted by the crew they fill)", teams_seq)
        pk = la.get("picker") or {}
        run.ok(bool(pk) and all(b and not b["clipped"] for b in pk.values()), "desktop 1100x640: the YOUR TEAM labels are not cut off", json.dumps(pk))
        shot(A, "1_joined"); shot(B, "1_joined")

        # 2) the owner's case: the friend taps SUNCREW → both on SUNCREW on both pages; Ann (who did nothing) does not move
        B.tap("#dfo-team-sun")
        sun = lambda lb: humans(lb).get("Ann") == 1 and humans(lb).get("Ben") == 1
        la, lb_ = wait_lobby(A, sun), wait_lobby(B, sun)
        run.ok(sun(la) and sun(lb_), "B taps SUNCREW: both lobbies show Ann + Ben on SUNCREW (Ann stays put)", "A %s / B %s" % (humans(la), humans(lb_)))
        lb_ = wait_lobby(B, lambda lb: on(lb, "sun") and lb["picker"]["sun"]["ct"] == "2/4")
        run.ok(on(lb_, "sun") and lb_["picker"]["sun"]["ct"] == "2/4", "B's SUNCREW button is pressed and reads 2/4", json.dumps(lb_.get("picker")))
        shot(A, "2_both_sun"); shot(B, "2_both_sun")

        # 3) DUEL (one a side): Ben's SUNCREW pick no longer fits → back to AUTO with a note; a press on the full side is refused
        A.press("#dfo-rmode-duel")
        duel_ok = lambda lb: humans(lb) == {"Ann": 1, "Ben": 2}
        dA, dB = wait_lobby(A, duel_ok), wait_lobby(B, duel_ok)
        run.ok(duel_ok(dA) and duel_ok(dB), "DUEL: Ann (lower slot) keeps SUNCREW, Ben plays GULF CREW on both pages", "%s / %s" % (humans(dA), humans(dB)))
        dB = wait_lobby(B, lambda lb: any("filled up" in t for t in lb.get("toasts", [])) and on(lb, "auto"), 6)
        run.ok(any("SUNCREW filled up" in t for t in dB.get("toasts", [])) and on(dB, "auto"), "DUEL: B is told SUNCREW filled up and its pick shows AUTO", "%s %s" % (dB.get("toasts"), json.dumps(dB.get("picker"))))
        run.ok(((dB.get("picker") or {}).get("sun") or {}).get("full"), "DUEL: B's SUNCREW button reads FULL", json.dumps(dB.get("picker")))
        B.tap("#dfo-team-sun")
        refused = wait_lobby(B, lambda lb: any("is full" in t for t in lb.get("toasts", [])), 6)
        run.ok(any("SUNCREW is full" in t for t in refused.get("toasts", [])) and humans(refused) == {"Ann": 1, "Ben": 2},
               "DUEL: B's tap on the full SUNCREW is refused with a short note, teams unchanged", "%s %s" % (refused.get("toasts"), humans(refused)))
        shot(B, "3_duel_full")
        A.press("#dfo-rmode-teams")
        wait_lobby(A, lambda lb: len(lb.get("rows", [])) == 8)

        # 4) split teams the other way round: Ben SUNCREW, Ann GULF CREW
        B.tap("#dfo-team-sun")
        wait_lobby(A, lambda lb: humans(lb).get("Ben") == 1)
        A.press("#dfo-team-gulf")
        split = lambda lb: humans(lb).get("Ann") == 2 and humans(lb).get("Ben") == 1
        la, lb_ = wait_lobby(A, split), wait_lobby(B, split)
        run.ok(split(la) and split(lb_), "B taps SUNCREW, A picks GULF CREW: both lobbies show Ann GULF CREW, Ben SUNCREW", "A %s / B %s" % (humans(la), humans(lb_)))
        run.ok(not any(r["auto"] for r in la["rows"] if not r["bot"]), "no AUTO tags once both picked", json.dumps(la.get("rows")))
        shot(A, "4_split"); shot(B, "4_split")

        # 5) phone fit: B (touch, 844 x 390 landscape) — the picker's buttons are on screen, >= 40 px tall, labels not clipped
        pk = lb_.get("picker") or {}
        fit = all(b and b["h"] >= 40 and b["x"] >= 0 and b["y"] >= 0 and b["x"] + b["w"] <= lb_["W"] + 1 and b["y"] + b["h"] <= lb_["H"] + 1 and not b["clipped"] for b in pk.values())
        run.ok(fit and lb_.get("cardOverflowX") is False, "phone landscape 844x390 (touch): YOUR TEAM buttons on screen, >= 40 px tall, labels unclipped, no sideways overflow", json.dumps(pk))
        nm = B.ev("() => [...document.querySelectorAll('.dfo-seat:not(.bot)')].filter(e => !e.hidden && e.offsetParent).map(e => { const n = e.querySelector('.nm'), w = e.querySelector('.who'); return { name: n.textContent, w: n.clientWidth, cut: n.scrollWidth > n.clientWidth + 1, over: w.scrollWidth > w.clientWidth + 1 }; })") or []
        run.ok(len(nm) == 2 and not any(x["cut"] or x["over"] or x["w"] < 10 for x in nm), "phone landscape: both players' names show in full in their rows", json.dumps(nm))
        # the smallest supported phone (iPhone SE landscape)
        B.page.set_viewport_size({"width": 667, "height": 375})
        time.sleep(0.8)
        ls = lobby(B)
        pk = ls.get("picker") or {}
        fits = bool(pk) and all(b and b["h"] >= 40 and b["x"] >= 0 and b["x"] + b["w"] <= ls["W"] + 1 and not b["clipped"] for b in pk.values())
        run.ok(fits and ls.get("cardOverflowX") is False, "small phone 667x375 (touch): YOUR TEAM fits, labels unclipped", json.dumps(pk))
        shot(B, "5_se_667")
        # a touch phone held upright: the turn-sideways card (existing behaviour); back to landscape
        B.page.set_viewport_size({"width": 390, "height": 844})
        rot = B.wait(ROTATE_JS, 10)
        run.ok(bool(rot), "phone portrait 390x844 (touch): the 'turn your device sideways' card covers the lobby, as everywhere in the game", "")
        shot(B, "5_portrait_touch")
        B.page.set_viewport_size({"width": O.PHONE_VIEW[0], "height": O.PHONE_VIEW[1]})
        # a 390 x 844 narrow window (page A, mouse): the one-column layout — the picker fits and a press works
        A.page.set_viewport_size({"width": 390, "height": 844})
        time.sleep(0.8)
        try:
            A.f.locator("#dfo-team-sun").first.scroll_into_view_if_needed(timeout=5000)
        except Exception:
            pass
        time.sleep(0.4)
        lp = lobby(A)
        pk = lp.get("picker") or {}
        fitp = bool(pk) and all(b and b["h"] >= 40 and b["x"] >= 0 and b["x"] + b["w"] <= lp["W"] + 1 and not b["clipped"] for b in pk.values())
        run.ok(fitp and lp.get("cardOverflowX") is False, "narrow window 390x844: YOUR TEAM fits (buttons inside the width, >= 40 px, labels unclipped, no sideways overflow)", json.dumps(pk))
        nm = A.ev("() => [...document.querySelectorAll('.dfo-seat:not(.bot)')].filter(e => !e.hidden && e.offsetParent).map(e => { const n = e.querySelector('.nm'), w = e.querySelector('.who'); return { name: n.textContent, w: n.clientWidth, cut: n.scrollWidth > n.clientWidth + 1, over: w.scrollWidth > w.clientWidth + 1 }; })") or []
        run.ok(len(nm) == 2 and not any(x["cut"] or x["over"] or x["w"] < 10 for x in nm), "narrow window: both players' names show in full in their rows", json.dumps(nm))
        shot(A, "5_narrow_390")
        A.press("#dfo-team-auto")
        lp2 = wait_lobby(B, lambda lb: any(r["name"] == "Ann" and r["auto"] for r in lb.get("rows", [])))
        run.ok(any(r["name"] == "Ann" and r["auto"] for r in lp2.get("rows", [])), "narrow window: a press on AUTO works (B's page shows Ann with the AUTO tag)", json.dumps(lp2.get("rows")))
        nm = A.ev("() => [...document.querySelectorAll('.dfo-seat:not(.bot)')].filter(e => !e.hidden && e.offsetParent).map(e => { const n = e.querySelector('.nm'), w = e.querySelector('.who'); return { name: n.textContent, w: n.clientWidth, cut: n.scrollWidth > n.clientWidth + 1, over: w.scrollWidth > w.clientWidth + 1 }; })") or []
        run.ok(len(nm) == 2 and not any(x["cut"] or x["over"] or x["w"] < 10 for x in nm), "narrow window, AUTO tag on: both players' names show in full in their rows", json.dumps(nm))
        A.press("#dfo-team-gulf")
        wait_lobby(B, lambda lb: split(lb) and not any(r["auto"] for r in lb.get("rows", []) if not r["bot"]))
        A.page.set_viewport_size({"width": 1100, "height": 640})
        time.sleep(0.5)

        # 6) START → the match uses exactly the lobby's teams, on both pages
        lobby_final = humans(wait_lobby(A, split))
        A.page.set_viewport_size({"width": 640, "height": 360})          # a smaller desktop canvas for the match (render cost ~ pixels)
        time.sleep(0.5)
        run.ok(A.press("#dfo-start"), "A presses START", "")
        # The crews and the spawn spots are fixed when each page's match world is built (the countdown included), so the
        # roster checks run as soon as BOTH pages are in the match (countdown or live, with their online session). Reaching
        # LIVE is then waited for separately and reported on its own line (on a saturated box a page can crawl through the
        # countdown at a few frames a second).
        t0 = time.time()
        inm = lambda s: bool(s) and s.get("mphase") in ("countdown", "live") and s.get("role") and s.get("pid") is not None
        sa = sb = None
        while time.time() - t0 < 600:
            A.play_gate()
            sa, sb = A.snap(), B.snap()
            if inm(sa) and inm(sb):
                break
            time.sleep(0.5)
        run.ok(inm(sa) and inm(sb), "both pages are in the match (its world built, online session up)", "A %s / B %s" % ((sa or {}).get("mphase"), (sb or {}).get("mphase")))
        if inm(sa) and inm(sb):
            time.sleep(1.0)
            sa, sb = A.snap(), B.snap()
            run.info("roles", {"A": sa.get("role"), "B": sb.get("role"), "phase": [sa.get("mphase"), sb.get("mphase")]})
            for p, s, want in ((A, sa, 2), (B, sb, 1)):
                me = (s or {}).get("me") or {}
                run.ok(me.get("team") == want, "%s: its own runner plays on %s, as its lobby showed" % (p.name, "GULF CREW" if want == 2 else "SUNCREW"), "me.team %s, pid %s" % (me.get("team"), (s or {}).get("pid")))
            for p, s in ((A, sa), (B, sb)):
                rs = (s or {}).get("runners") or []
                byname = {r[9]: r[7] for r in rs}
                run.ok(byname.get("Ann") == 2 and byname.get("Ben") == 1 and sum(1 for r in rs if r[7] == 1) == 4 and sum(1 for r in rs if r[7] == 2) == 4,
                       "%s's match roster: Ann GULF CREW, Ben SUNCREW, 4 a side (= the lobby %s)" % (p.name, lobby_final), json.dumps([[r[9], r[7]] for r in rs]))
                # spawn side: each human starts with its own crew (nearer its crew's centroid than the other crew's)
                def cen(t):
                    pts = [(r[0], r[2]) for r in rs if r[7] == t]
                    return (sum(x for x, _ in pts) / len(pts), sum(z for _, z in pts) / len(pts)) if pts else (0, 0)
                c1, c2 = cen(1), cen(2)
                okspawn = True
                det = []
                for r in rs:
                    if r[9] in ("Ann", "Ben"):
                        d1, d2 = math.dist((r[0], r[2]), c1), math.dist((r[0], r[2]), c2)
                        det.append("%s team %s d1 %.1f d2 %.1f" % (r[9], r[7], d1, d2))
                        okspawn = okspawn and ((d1 < d2) == (r[7] == 1))
                run.ok(okspawn, "%s: Ann and Ben start among their own crews (spawn side matches the team)" % p.name, "; ".join(det))
            shot(A, "6_match"); shot(B, "6_match")
            live = O.bring_live(run, "T", [A, B], timeout_s=420)
            if len(live) == 2:
                shot(A, "7_live"); shot(B, "7_live")
        O.page_errors_ok(run, [A, B], "T")
    finally:
        for p in peers:
            p.close()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=O.DEFAULT_PORT)
    args = ap.parse_args()
    args.dist, args.soft, args.host_stall_ms = None, False, 0
    run = EdgeRun(args)
    code = 0
    try:
        run.start()
        try:
            scenario(run)
        except Exception as e:
            print(traceback.format_exc())
            run.ok(False, "scenario completed without an exception", str(e)[:300])
        code = 1 if run.fails else 0
    except C.HarnessError as e:
        print("SETUP FAILURE: %s" % e)
        code = 2
    finally:
        try:
            os.makedirs(C.REPORTS, exist_ok=True)
            with open(os.path.join(C.REPORTS, "teampick.json"), "w", encoding="utf-8") as f:
                json.dump(run.report, f, indent=2, default=str)
        except Exception:
            pass
        run.stop()
    n_ok = sum(1 for s in run.report["scenarios"].values() for c in s["checks"] if c["pass"])
    n_all = sum(len(s["checks"]) for s in run.report["scenarios"].values())
    print("\nteampick.py: %d/%d checks pass" % (n_ok, n_all))
    for f in run.fails:
        print("FAILED: " + f)
    print("RESULT: " + ("OK" if code == 0 else "FAIL" if code == 1 else "SETUP FAILURE"))
    return code


if __name__ == "__main__":
    sys.exit(main())
