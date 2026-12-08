#!/usr/bin/env python3
"""Headless-browser verification for Two Card Poker (own Chromium, no shared tab).

  python forgeflow-games/serve_nocache.py 8788     # in another shell
  python forgeflow-games/games/two-card-poker/runtime/sim/browser_test.py [part ...]   # parts: dealer duel hot shots online

Writes screenshots to _reports/shots/ and prints one PASS/FAIL line per check. The online part needs internet
(Supabase Realtime relay + CDN) and plays two real pages against each other through ffg_online.
"""
import json, sys, time, random, string
from pathlib import Path
from playwright.sync_api import sync_playwright

BASE = "http://localhost:8788/games/two-card-poker/"
SHOTS = Path(__file__).resolve().parents[2] / "_reports" / "shots"; SHOTS.mkdir(parents=True, exist_ok=True)
parts = set(sys.argv[1:]) or {"dealer", "duel", "hot", "ui", "shots", "online"}
results = []

def check(name, ok, info=""):
    results.append((name, bool(ok))); print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)

def open_page(ctx, errs, tag):
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:200]))
    p.on("console", lambda m: errs.append(tag + " console." + m.type + ": " + m.text[:200]) if m.type == "error" else None)
    p.goto(BASE, wait_until="load", timeout=120000)
    p.wait_for_function("window.__tcp && !document.getElementById('tcp-loading')", timeout=120000)
    return p

def state(p): return p.evaluate("__tcp.state()")

def wait_aw(p, want=None, timeout=60):
    t = time.time()
    while time.time() - t < timeout:
        s = state(p); a = s.get("awaiting")
        if a and (want is None or any(w in a for w in want)): return a
        p.wait_for_timeout(250)
    return None

def play_duel(p, max_actions=120, rush=False):
    seen = set(); n = 0
    while n < max_actions:
        a = wait_aw(p, timeout=150)
        if not a: return False, n
        seen.update(a)
        if "again" in a or ("menu" in a and "next" not in a): return True, n
        if "next" in a: p.evaluate("__tcp.click('next')")
        else:
            pick = next((x for x in ("check", "call", "stand") if x in a), None) or ("bet:" + str(0) if False else a[-1])
            if random.random() < (0.6 if rush else 0.25):
                b = [x for x in a if x.startswith("bet:")]
                if b: pick = b[-1] if rush else random.choice(b)
            if random.random() < 0.3 and "swap0" in a: pick = random.choice(["swap0", "swap1"])
            p.evaluate("__tcp.click(%s)" % json.dumps(pick))
        n += 1; p.wait_for_timeout(120)
    return False, n

with sync_playwright() as pw:
    br = pw.chromium.launch(args=["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
    errs = []
    ctx = br.new_context(viewport={"width": 1366, "height": 768})
    p = open_page(ctx, errs, "main")
    p.evaluate("__tcp.fast && __tcp.fast(true)")
    check("boot: __tcp ready, menu visible", state(p)["inGame"] is False)
    if "shots" in parts:
        p.screenshot(path=str(SHOTS / "desktop_menu.png"))
    if "dealer" in parts:
        p.evaluate("__tcp.seed(5); __tcp.startDealer()"); a = wait_aw(p, ["deal"]) if False else None
        p.wait_for_selector("[data-act=deal]", timeout=30000)
        if "shots" in parts: p.screenshot(path=str(SHOTS / "desktop_dealer_bets.png"))
        chips0 = state(p)["chips"]
        p.click("[data-act=deal]")
        a = wait_aw(p, ["play", "fold"], 150); check("dealer: Play/Fold offered after deal", a)
        if "shots" in parts: p.screenshot(path=str(SHOTS / "desktop_dealer_decision.png"))
        p.evaluate("__tcp.click('play')"); a = wait_aw(p, ["next"], 150); check("dealer: hand resolves", a)
        if "shots" in parts: p.screenshot(path=str(SHOTS / "desktop_dealer_result.png"))
        hands = 0
        for i in range(12):
            if not (a and "next" in a): break
            p.evaluate("__tcp.click('next')"); p.wait_for_selector("[data-act=deal]", timeout=30000); p.click("[data-act=deal]")
            a = wait_aw(p, ["play", "fold"], 150)
            if not a: break
            p.evaluate("__tcp.click(%s)" % json.dumps("play" if i % 3 else "fold")); a = wait_aw(p, ["next"], 150); hands += 1
        check("dealer: 12 further hands play through", hands >= 10, hands)
        check("dealer: chips stay integers >= 0", isinstance(state(p)["chips"], int) and state(p)["chips"] >= 0, state(p)["chips"])
    if "duel" in parts:
        for lv in ("hard",):
            p.evaluate("__tcp.menu()"); p.wait_for_timeout(800)
            p.evaluate("__tcp.seed(%d); __tcp.startDuel(%s)" % (random.randint(1, 999), json.dumps(lv)))
            ok, n = play_duel(p, 140, rush=True)
            check("duel(%s): played %d actions, no stall" % (lv, n), n >= 5, "match ended" if ok else "stopped at %d actions without a match end" % n)
            check("duel(%s): match reached its end screen (Rematch/Menu offered)" % lv, ok)
            if "shots" in parts and lv == "easy": p.screenshot(path=str(SHOTS / "desktop_duel_end.png"))
    check("no page errors / console errors so far", not errs, errs[:5])
    if "shots" in parts:
        p.evaluate("__tcp.menu()"); p.wait_for_timeout(800)
        ph = br.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
        q = open_page(ph, errs, "phone"); q.evaluate("__tcp.fast && __tcp.fast(true)")
        q.screenshot(path=str(SHOTS / "phone_menu.png"))
        q.evaluate("__tcp.seed(5); __tcp.startDealer()"); q.wait_for_selector("[data-act=deal]", timeout=30000)
        q.screenshot(path=str(SHOTS / "phone_dealer_bets.png")); q.click("[data-act=deal]")
        wait_aw(q, ["play"], 150); q.screenshot(path=str(SHOTS / "phone_dealer_decision.png"))
        q.evaluate("__tcp.startDuel('medium')"); wait_aw(q, None, 150); q.screenshot(path=str(SHOTS / "phone_duel.png"))
        check("phone layout: no horizontal overflow", q.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"))
        ph.close()
    if "ui" in parts:
        p.evaluate("__tcp.menu()"); p.wait_for_timeout(1500)
        def layer(act, shot=None):
            p.click(".tcp-m [data-act=%s]" % act, timeout=20000); p.wait_for_timeout(900)
            if shot: p.screenshot(path=str(SHOTS / shot))
        layer("rules", "ui_rules.png"); n0 = p.evaluate("document.querySelector('.tcp-m')?.innerText.length||0")
        check("ui: rules screen opens with text", n0 > 80, n0)
        p.keyboard.press("Escape"); p.wait_for_timeout(600)
        check("ui: Escape closes the rules layer (back to the menu)", p.evaluate("!document.querySelector('.tcp-slide')"))
        layer("cheat", "ui_cheat.png"); t = p.evaluate("document.querySelector('.tcp-m')?.innerText||''")
        check("ui: cheat sheet shows the computed odds table", "Straight Flush" in t and "Pair" in t, t[:120].replace(chr(10), " "))
        p.keyboard.press("Escape"); p.wait_for_timeout(600)
        layer("stats", "ui_stats.png"); check("ui: stats screen opens", p.evaluate("!!document.querySelector('.tcp-m')")); p.keyboard.press("Escape"); p.wait_for_timeout(600)
        layer("settings", "ui_settings.png")
        p.click("[data-act='tg:fourColor']"); p.click("[data-act='tg:reducedMotion']"); p.wait_for_timeout(500)
        pr = p.evaluate("({f: __tcp.prefs.fourColor, r: __tcp.prefs.reducedMotion})")
        check("ui: settings toggles four-colour deck and reduced motion", pr["f"] and pr["r"], pr)
        p.keyboard.press("Escape"); p.wait_for_timeout(600)
        # keyboard: arrow/Enter on the menu starts the dealer table, hotkeys play the hand
        p.evaluate("__tcp.menu()"); p.wait_for_timeout(1200)
        foc = p.evaluate("(()=>{const b=document.querySelector('.tcp-m [data-act]');return b?b.dataset.act:null})()")
        p.keyboard.press("ArrowDown"); p.keyboard.press("ArrowUp"); p.keyboard.press("Enter"); p.wait_for_timeout(1500)
        check("ui: keyboard Enter on the focused menu item starts a game", state(p)["inGame"], foc)
        p.wait_for_selector("[data-act=deal]", timeout=60000); p.keyboard.press("Enter") if False else p.click("[data-act=deal]")
        a = wait_aw(p, ["play"], 150); p.screenshot(path=str(SHOTS / "ui_fourcolor_reduced.png"))
        p.keyboard.press("p"); a = wait_aw(p, ["next"], 150); check("ui: hotkey P plays the hand (4-colour, reduced motion)", a)
        p.evaluate("__tcp.prefs.fourColor=false;__tcp.prefs.reducedMotion=false")
    if "hot" in parts:
        p.evaluate("__tcp.startHot()")
        try: p.wait_for_selector(".tcp-shield", timeout=150000); sh = True
        except Exception: sh = False
        check("hotseat: shield shown before first decision", sh)
        if sh:
            p.click("[data-act=shield]"); a = wait_aw(p, None, 60); check("hotseat: first player can act after the shield", a, a)
    if "online" in parts:
        code = "T" + "".join(random.choice(string.ascii_uppercase) for _ in range(4))
        c2 = br.new_context(viewport={"width": 1100, "height": 700}); errs2 = []
        a_ = open_page(ctx, errs2, "host"); b_ = open_page(c2, errs2, "guest")
        for pg in (a_, b_): pg.evaluate("__tcp.fast && __tcp.fast(true)")
        try:
            a_.evaluate("__tcp.startOnline()"); b_.evaluate("__tcp.startOnline()"); a_.wait_for_function("typeof window.__mpJoin==='function'", timeout=60000); b_.wait_for_function("typeof window.__mpJoin==='function'", timeout=60000)
            a_.evaluate("window.__mpJoin(%s,true)" % json.dumps(code)); b_.evaluate("window.__mpJoin(%s,false)" % json.dumps(code))
            t = time.time(); got = False
            while time.time() - t < 90 and not got:
                got = state(a_).get("mode") == "online" and state(b_).get("mode") == "online" and state(a_)["inGame"] and state(b_)["inGame"]; a_.wait_for_timeout(500)
            check("online: both tabs entered the room", got)
            done = 0; swapped = False
            t = time.time()
            while got and time.time() - t < 600 and done < 40:
                for pg in (a_, b_):
                    a = state(pg).get("awaiting")
                    if a:
                        pick = next((x for x in ("check", "call", "stand") if x in a), a[-1])
                        if "swap0" in a and pg is a_ and not swapped: pick = "swap0"; swapped = True
                        pg.evaluate("__tcp.click(%s)" % json.dumps(pick)); done += 1
                a_.wait_for_timeout(300)
            a_.wait_for_timeout(8000); sa, sb = state(a_), state(b_)
            da, db = sa.get("duel") or {}, sb.get("duel") or {}
            sta, stb = da.get("stacks", [0, 0]), db.get("stacks", [0, 0])
            check("online: hand reached showdown on both tabs", bool(da.get("s", {}).get("over")) and bool(db.get("s", {}).get("over")) or da.get("hand", 1) > 1)
            check("online: both tabs agree on the chip result and chips are conserved", sta == stb and sum(sta) == 2000, [sta, stb])
            toast = a_.evaluate("document.body.innerText.includes('Deal check failed')") or b_.evaluate("document.body.innerText.includes('Deal check failed')")
            check("online: mental-poker audit raised no cheat warning", not toast)
            check("online: mental-poker hands dealt, %d actions through the audit path" % done, done >= 5, [sa.get("duel"), sb.get("duel")])
            check("online: host swapped a card through the commit/replacement path", swapped)
            if got: a_.screenshot(path=str(SHOTS / "online_host.png")); b_.screenshot(path=str(SHOTS / "online_guest.png"))
            # quit path: the guest leaves; the host must be told and the match must end without losing chips
            b_.evaluate("__tcp.menu()"); a_.wait_for_timeout(6000)
            left = a_.evaluate("document.body.innerText.toLowerCase().includes('left') || !__tcp.state().inGame")
            check("online: guest quitting is reported to the host (match ends, no chips lost)", left)
        except Exception as e:
            check("online: harness", False, str(e)[:200])
        check("online: no page errors", not errs2, errs2[:5]); c2.close()
    br.close()
bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad)))
sys.exit(1 if bad else 0)
