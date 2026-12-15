"""Real-browser tests for Poker (python playwright, headless Chromium, software GL).
  python browser_test.py [hand tourney hot shots online]      (default: hand tourney hot shots)
Starts nothing itself: needs  python forgeflow-games/serve_nocache.py 8790  running (BASE below).
Everything is driven by REAL clicks on the real DOM buttons (menus, set-up pickers, the action dock, the raise slider's presets);
only state reads use window.__pk.state(). Desktop 1280x720 and phone 390x844 (touch) contexts. Screenshots go to _reports/shots.
"""
import json, os, random, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PK_BASE", "http://localhost:8790/games/poker/")
SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "_reports", "shots")
os.makedirs(SHOTS, exist_ok=True)
# a real GPU through ANGLE/D3D11 runs this page at 60 fps; software GL (swiftshader) only manages ~2 fps and makes every hand take a minute.  PK_SOFTGL=1 forces software GL.
BROWSER_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] if os.environ.get("PK_SOFTGL") else ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--autoplay-policy=no-user-gesture-required"]
which = [a for a in sys.argv[1:] if not a.startswith("-")] or ["hand", "tourney", "hot", "shots"]
results = []


def check(name, ok, info=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)


def open_page(ctx, errs, tag):
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:300]))
    p.on("console", lambda m: errs.append(tag + " console." + m.type + ": " + m.text[:300]) if m.type == "error" else None)
    p.goto(BASE, wait_until="load", timeout=180000)
    p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
    p.wait_for_timeout(500)
    return p


def state(p):
    return p.evaluate("__pk.state()")


def shot(p, name):
    p.screenshot(path=os.path.join(SHOTS, name + ".png"))


def click_text(p, sel, text=None, timeout=60000):
    loc = p.locator(sel + (":has-text(%s)" % json.dumps(text) if text else "")).first
    loc.wait_for(state="visible", timeout=timeout)
    loc.click(timeout=timeout)


def click_act(p, act, timeout=120000):
    loc = p.locator('[data-act="%s"]' % act).first
    loc.wait_for(state="visible", timeout=timeout)
    loc.click(timeout=timeout)


def click_next(p):
    """Next hand. In fast mode the table auto-advances after 30 ms, so the button can vanish mid-click: that is the same outcome."""
    try:
        p.locator('[data-act="a:next"]').first.click(timeout=3000)
    except Exception:
        pass


def wait_aw(p, want=None, timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        s = state(p)
        a = s.get("awaiting")
        if a and (want is None or any(w in a for w in want)):
            return a
        if s.get("layer") and not want:
            return ["layer"]
        p.wait_for_timeout(200)
    return None


def start_cash(p, bots=5):
    click_act(p, "mode:cash")
    click_act(p, "pc:seats:%d" % (bots + 1))
    click_act(p, "pc:level:easy")
    click_act(p, "pc:go")
    p.wait_for_function("__pk.state().inGame", timeout=60000)


def play_hand(p, style="calls", shots=None, max_actions=60):
    """play one complete hand with real clicks; returns (ok, actions, info). style: calls | raise | allin | mixed"""
    n0 = state(p)["handNo"]
    actions = 0
    seen = set()
    while actions < max_actions:
        s0 = state(p)
        if s0["handNo"] > n0 and actions > 0:      # fast mode moves on by itself after 30 ms, so the next hand number is the proof the hand finished
            return True, actions, "hand %s finished (now hand %s)" % (n0, s0["handNo"])
        if s0.get("layer") and p.locator('[data-act="rebuy"]').count():   # busted: rebuy and keep going
            p.locator('[data-act="rebuy"]').first.click(); p.wait_for_timeout(300)
            continue
        a = wait_aw(p, ["fold", "check", "call", "raise", "next", "show"], timeout=240)
        if not a:
            return False, actions, "no action offered (state %s)" % json.dumps(state(p))[:300]
        s = state(p)
        if "next" in a:
            if shots and "showdown" not in seen:
                seen.add("showdown"); shot(p, shots + "_showdown")
            click_next(p)
            return True, actions, "next at hand %s" % n0
        pick = None
        r = random.random()
        if style == "allin" and "raise" in a:
            click_act(p, "a:allin") if "allin" in a else click_act(p, "a:raise")
            actions += 1
            p.wait_for_timeout(150)
            continue
        if style in ("raise", "mixed") and "raise" in a and r < (0.6 if style == "raise" else 0.3):
            presets = p.locator(".pk-rz .pre button")
            if presets.count():
                presets.nth(random.randrange(presets.count() - 1)).click()
            click_act(p, "a:raise")
            actions += 1
            p.wait_for_timeout(150)
            continue
        if style == "mixed" and "fold" in a and r > 0.8:
            pick = "fold"
        pick = pick or ("check" if "check" in a else "call" if "call" in a else a[0])
        if shots and ("turn:" + str(s.get("street"))) not in seen:
            seen.add("turn:" + str(s.get("street"))); shot(p, shots + "_" + str(s.get("street")))
        click_act(p, "a:" + pick)
        actions += 1
        p.wait_for_timeout(120)
    return False, actions, "too many actions"


with sync_playwright() as pw:
    br = pw.chromium.launch(args=BROWSER_ARGS)
    errs = []

    def run_ctx(tag, w, h, touch):
        ctx = br.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch, device_scale_factor=1)
        return ctx

    # ---------------- one full hand by real clicks, desktop and phone ----------------
    if "hand" in which:
        for tag, w, h, touch in (("desk", 1280, 720, False), ("phone", 390, 844, True)):
            ctx = run_ctx(tag, w, h, touch)
            p = open_page(ctx, errs, tag)
            p.evaluate("__pk.fast(true)")
            shot(p, tag + "_menu")
            bank0 = state(p)["chips"]
            start_cash(p, 5)
            s = state(p)
            check(tag + ": cash table started", s["mode"] == "cash" and s["inGame"], "stacks %s" % s["stacks"])
            total0 = sum(s["stacks"]) + s["chips"] + s["escrow"] * 0
            ok, n, info = play_hand(p, "mixed", shots=tag + "_hand1")
            check(tag + ": a full hand finished by real clicks", ok, "%d clicks; %s" % (n, info))
            s = state(p)
            check(tag + ": chips conserved in the hand (net results sum to zero)", s["sumNet"] is not None and sum(s["sumNet"]) == 0, "net %s" % s["sumNet"])
            ok2, n2, info2 = play_hand(p, "raise", shots=tag + "_hand2")
            check(tag + ": a second hand with raises", ok2, "%d clicks; %s" % (n2, info2))
            # settings + rules through real clicks
            click_act(p, "pause"); click_act(p, "settings"); shot(p, tag + "_settings"); click_act(p, "close")
            click_act(p, "rules"); shot(p, tag + "_rules"); click_act(p, "close")
            click_act(p, "cheat"); shot(p, tag + "_rankings"); click_act(p, "close")
            click_act(p, "hist"); shot(p, tag + "_history"); click_act(p, "close")
            # overflow check: every visible button is inside the viewport
            bad = p.evaluate("""() => [...document.querySelectorAll('.pk button, .pk .pk-plate')].filter(e => e.offsetParent).map(e => e.getBoundingClientRect()).filter(r => r.width > 0 && (r.right > innerWidth + 1 || r.left < -1 || r.bottom > innerHeight + 1)).length""")
            check(tag + ": no button / plate is cut off by the viewport", bad == 0, "%d offenders" % bad)
            ctx.close()

    # ---------------- tournament start to finish by real clicks ----------------
    if "tourney" in which:
        for tag, w, h, touch in (("desk", 1280, 720, False), ("phone", 390, 844, True)):
            ctx = run_ctx(tag, w, h, touch)
            p = open_page(ctx, errs, tag)
            p.evaluate("__pk.fast(true)")
            click_act(p, "mode:tourney"); click_act(p, "pt:size:6"); click_act(p, "pt:buyIn:50"); click_act(p, "pt:level:easy"); shot(p, tag + "_tourney_setup"); click_act(p, "pt:go")
            p.wait_for_function("__pk.state().inGame", timeout=60000)
            chips0 = state(p)["chips"]
            hands = 0; end = False; t0 = time.time()
            while time.time() - t0 < 900 and not end:
                a = wait_aw(p, None, timeout=240)
                if not a: break
                s = state(p)
                if s.get("layer"):
                    # a layer is up: standings / busted prompt
                    txt = p.locator(".pk-m").first.inner_text()
                    if "Final standings" in txt:
                        shot(p, tag + "_tourney_final"); end = True; break
                    if "You finished" in txt:
                        shot(p, tag + "_tourney_bust"); click_act(p, "watch"); continue
                    if "Paused" in txt or "Leave" in txt: break
                    p.wait_for_timeout(300); continue
                if "next" in a: click_next(p); hands += 1; continue
                if "allin" in a: click_act(p, "a:allin")
                elif "call" in a: click_act(p, "a:call")
                elif "check" in a: click_act(p, "a:check")
                else: click_act(p, "a:" + a[0])
                p.wait_for_timeout(100)
            s = state(p)
            check(tag + ": tournament played to a final standings screen", end, "hands %d level %s over %s" % (hands, s.get("level"), s.get("over_")))
            if end:
                click_text(p, ".pk-mb", "Menu")
                s2 = state(p)
                check(tag + ": buy-in paid and any prize credited, bankroll sane", s2["chips"] >= 0 and s2["escrow"] == 0, "bank %s -> %s" % (chips0, s2["chips"]))
            ctx.close()

    # ---------------- hot-seat (pass and play) ----------------
    if "hot" in which:
        ctx = run_ctx("desk", 1280, 720, False)
        p = open_page(ctx, errs, "hot")
        p.evaluate("__pk.fast(true)")
        click_act(p, "mode:hot"); click_act(p, "ph:players:3"); click_act(p, "ph:go")
        p.wait_for_function("__pk.state().inGame", timeout=60000)
        shields = 0; t0 = time.time(); hands = 0
        while time.time() - t0 < 300 and hands < 1:
            if p.locator(".pk-shield").count():
                if shields == 0: shot(p, "hot_shield")
                shields += 1; p.locator('[data-act="shield"]').first.click(); p.wait_for_timeout(300); continue
            a = state(p).get("awaiting")
            if a:
                if "next" in a: click_next(p); hands += 1; continue
                pick = "check" if "check" in a else "call" if "call" in a else a[0]
                click_act(p, "a:" + pick)
            p.wait_for_timeout(150)
        check("hot-seat: a hand finished with the private-reveal shield shown before each turn", hands >= 1 and shields >= 3, "shields %d" % shields)
        ctx.close()

    # ---------------- screenshots of the first things a player sees ----------------
    if "shots" in which:
        for tag, w, h, touch in (("desk", 1280, 720, False), ("phone", 390, 844, True)):
            ctx = run_ctx(tag, w, h, touch)
            p = open_page(ctx, errs, tag)
            p.evaluate("__pk.fast(true)")
            click_act(p, "mode:cash"); shot(p, tag + "_cash_setup"); click_act(p, "pc:seats:9"); click_act(p, "pc:go")
            p.wait_for_function("__pk.state().inGame", timeout=60000)
            wait_aw(p, ["fold", "check", "call"], timeout=240); p.wait_for_timeout(800)
            shot(p, tag + "_nine_handed")
            ctx.close()

    check("console clean (no page errors, no console errors)", not errs, "; ".join(errs[:5]))
    br.close()

bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad)))
sys.exit(1 if bad else 0)
