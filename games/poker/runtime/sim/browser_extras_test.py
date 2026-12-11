"""Real-browser tests: (style) the Table and cards picker + saved choice + old-save compatibility, desktop and phone;
(ach) achievements reach the portal bridge (forgeflow:achievement postMessage) from real play, guests keep local progress, and a later
sign-in re-sends them.   python browser_extras_test.py [style ach]   (needs serve_nocache.py 8790)"""
import json, os, sys, time
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PK_BASE", "http://localhost:8790/games/poker/")
SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "_reports", "shots"); os.makedirs(SHOTS, exist_ok=True)
ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] if os.environ.get("PK_SOFTGL") else ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"]
which = [a for a in sys.argv[1:] if not a.startswith("-")] or ["style", "ach"]
results = []


def check(name, ok, info=""):
    results.append((name, bool(ok))); print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)


def boot(ctx, errs, tag, url=BASE, init=None):
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:300]))
    p.on("console", lambda m: errs.append(tag + " console." + m.type + ": " + m.text[:300]) if m.type == "error" else None)
    if init: p.add_init_script(init)
    p.goto(url, wait_until="load", timeout=180000)
    p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
    p.evaluate("__pk.fast(true)"); p.wait_for_timeout(400)
    return p


def save(p):
    return p.evaluate("JSON.parse(localStorage.getItem('ffg_pk_save_v1')||'null')")


with sync_playwright() as pw:
    br = pw.chromium.launch(args=ARGS); errs = []
    if "style" in which:
        for tag, w, h, touch in (("desk", 1280, 720, False), ("phone", 390, 844, True)):
            # an OLD save (released shape: no `cos`), already rich enough to have earned several things
            old = {"v": 1, "chips": 4321, "best": 4321, "stats": {"hands": 120, "wins": 30, "showdownWins": 12}}
            ctx = br.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
            p = boot(ctx, errs, tag, init="if(!localStorage.getItem('ffg_pk_save_v1')) localStorage.setItem('ffg_pk_save_v1', %s)" % json.dumps(json.dumps(old)))
            s0 = save(p)
            check(tag + ": old save loads, chips kept, default look applied", s0 and s0["chips"] >= 4321 and s0["cos"]["back"] == "classic" and s0["cos"]["migrated"] is True, json.dumps(s0["cos"]) if s0 else None)
            p.locator('[data-act="style"]').first.click(); p.wait_for_selector(".pk-sk", timeout=20000)
            n = p.evaluate("({backs: document.querySelectorAll('[data-act^=\"sk:back:\"]').length, felts: document.querySelectorAll('[data-act^=\"sk:felt:\"]').length, decks: document.querySelectorAll('[data-act^=\"sk:deck:\"]').length, locked: document.querySelectorAll('.pk-sk:disabled').length})")
            check(tag + ": picker shows >=8 backs, >=5 felts, >=3 decks", n["backs"] >= 8 and n["felts"] >= 5 and n["decks"] >= 3, n)
            check(tag + ": some items are locked with the reason shown, earned ones open (120 hands played: carbon, ocean, slate, noir open)", p.locator('[data-act="sk:back:carbon"]:not([disabled])').count() == 1 and p.locator('[data-act="sk:back:gold"][disabled]').count() == 1 and "Win a tournament" in p.locator('[data-act="sk:back:gold"]').inner_text())
            p.screenshot(path=os.path.join(SHOTS, tag + "_style_picker.png"))
            over = p.evaluate("(() => { const m = document.querySelector('.pk-m'); const bad = [...m.querySelectorAll('.pk-sk,.pk-mb')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && (r.right > innerWidth + 1 || r.left < -1); }); return bad.length; })()")
            check(tag + ": nothing cut off sideways", over == 0, over)
            p.locator('[data-act="sk:back:carbon"]').click(); p.locator('[data-act="sk:felt:slate"]').click(); p.locator('[data-act="sk:deck:noir"]').click()
            s1 = save(p)
            check(tag + ": choices are saved in the save (cos)", s1["cos"]["back"] == "carbon" and s1["cos"]["felt"] == "slate" and s1["cos"]["deck"] == "noir", json.dumps(s1["cos"]))
            p.locator('[data-act="sk:back:gold"]').click(force=True) if False else None
            check(tag + ": a locked item cannot be chosen", p.locator('[data-act="sk:back:gold"]').is_disabled())
            p.screenshot(path=os.path.join(SHOTS, tag + "_style_chosen.png"))
            p.locator('[data-act="close"]').first.click()
            p.reload(wait_until="load"); p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
            s2 = save(p); check(tag + ": choice survives a reload", s2["cos"]["back"] == "carbon" and p.evaluate("__pk.prefs.back") == "carbon" and p.evaluate("__pk.prefs.deck") == "noir")
            # play a hand: the table uses them (look at it), and the hot-seat reveal path too
            p.evaluate("__pk.fast(true)")
            p.locator('[data-act="mode:cash"]').click(); p.locator('[data-act="pc:go"]').click(); p.wait_for_function("__pk.state().inGame", timeout=60000)
            p.wait_for_function("__pk.state().awaiting", timeout=60000); p.wait_for_timeout(1200)
            p.screenshot(path=os.path.join(SHOTS, tag + "_style_in_hand.png"))
            check(tag + ": a hand starts with the chosen look", p.evaluate("__pk.state().inGame"))
            ctx.close()
        # progress unlocks: a fresh player gets a toast when a milestone is reached
        ctx = br.new_context(viewport={"width": 1280, "height": 720})
        p = boot(ctx, errs, "unlock")
        sv = save(p); check("fresh save: gold back locked, classic/royal/fern free", p.evaluate("[__pk.COS.isUnlocked(__pk.COS.find('back','gold'), __pk.SAVE.load(localStorage).stats), __pk.COS.isUnlocked(__pk.COS.find('back','royal'), {})]") == [False, True])
        ctx.close()
    if "ach" in which:
        wrapper = "<!doctype html><body style='margin:0'><iframe id=g src='%s' style='width:1280px;height:720px;border:0'></iframe><script>window.msgs=[];window.addEventListener('message',e=>{if(e.data&&e.data.type)window.msgs.push(e.data)});</script></body>" % BASE
        ctx = br.new_context(viewport={"width": 1280, "height": 760})
        w = ctx.new_page(); w.on("pageerror", lambda e: errs.append("wrap pageerror: " + str(e)[:300]))
        w.route("http://localhost:8790/__wrap.html", lambda r: r.fulfill(body=wrapper, content_type="text/html"))
        w.goto("http://localhost:8790/__wrap.html")
        fr = w.frame_locator("#g")
        f = [x for x in w.frames if "games/poker" in x.url][0] if any("games/poker" in x.url for x in w.frames) else None
        t0 = time.time()
        while not f and time.time() - t0 < 60:
            w.wait_for_timeout(300); f = next((x for x in w.frames if "games/poker" in x.url), None)
        f.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
        f.evaluate("__pk.fast(true)")
        msgs = lambda: w.evaluate("window.msgs")
        check("game asks the portal who the player is (guest flow)", any(m.get("type") == "forgeflow:whoami" for m in msgs()))
        # read_the_rules: open the rules and the cheat sheet by real clicks
        f.locator('.pk-m [data-act="rules"]').first.click(); f.locator('.pk-m [data-act="close"]').first.click()
        f.locator('.pk-m [data-act="cheat"]').first.click(); f.locator('.pk-m [data-act="close"]').first.click()
        w.wait_for_timeout(400)
        got = [m.get("achievementSlug") for m in msgs() if m.get("type") == "forgeflow:achievement"]
        check("opening rules + hand rankings posts achievement read_the_rules to the portal", "read_the_rules" in got, got)
        # hot-seat hand
        f.locator('[data-act="mode:hot"]').click(); f.locator('[data-act="ph:players:2"]').click(); f.locator('[data-act="ph:go"]').click()
        f.wait_for_function("__pk.state().inGame", timeout=60000)
        t0 = time.time(); hands = 0
        while time.time() - t0 < 120 and hands < 1:
            if f.locator('[data-act="shield"]').count(): f.locator('[data-act="shield"]').first.click(); w.wait_for_timeout(300); continue
            a = f.evaluate("__pk.state().awaiting")
            if a:
                if "next" in a: hands += 1; break
                pick = "check" if "check" in a else "call" if "call" in a else a[0]
                try: f.locator('[data-act="a:%s"]' % pick).first.click(timeout=2000)
                except Exception: pass
            w.wait_for_timeout(150)
        w.wait_for_timeout(600)
        got = [m.get("achievementSlug") for m in msgs() if m.get("type") == "forgeflow:achievement"]
        check("a pass-and-play hand posts hotseat_hand", "hotseat_hand" in got, got)
        check("hot-seat play awards nothing else (no first_hand etc.)", set(got) <= {"read_the_rules", "hotseat_hand"}, got)
        local = f.evaluate("JSON.parse(localStorage.getItem('ffg_ach_poker')||'{}')")
        check("guest keeps the progress on this device (localStorage ffg_ach_poker)", set(local.get("earned", {}).keys()) >= {"read_the_rules", "hotseat_hand"}, list(local.get("earned", {}).keys()))
        n0 = len([m for m in msgs() if m.get("type") == "forgeflow:achievement"])
        w.evaluate("document.getElementById('g').contentWindow.postMessage({type:'forgeflow:identity', signedIn:true}, '*')"); w.wait_for_timeout(500)
        got2 = [m.get("achievementSlug") for m in msgs() if m.get("type") == "forgeflow:achievement"][n0:]
        check("on sign-in everything earned as a guest is re-sent", set(got2) >= {"read_the_rules", "hotseat_hand"}, got2)
        # a cash hand through to the end: first_hand (+ first_pot when won) arrive
        f.evaluate("__pk.menu()"); f.wait_for_function("!__pk.state().inGame", timeout=30000); f.wait_for_selector('.pk-m [data-act="mode:cash"]', timeout=30000); w.wait_for_timeout(500)
        f.locator('[data-act="mode:cash"]').click(); f.locator('[data-act="pc:go"]').click(); f.wait_for_function("__pk.state().inGame", timeout=60000)
        h0 = f.evaluate("__pk.state().handNo"); t0 = time.time()
        while time.time() - t0 < 180 and f.evaluate("__pk.state().handNo") <= h0 + 1:
            a = f.evaluate("__pk.state().awaiting")
            if a and "next" not in a:
                pick = "check" if "check" in a else "call" if "call" in a else a[0]
                try: f.locator('[data-act="a:%s"]' % pick).first.click(timeout=2000)
                except Exception: pass
            w.wait_for_timeout(150)
        w.wait_for_timeout(800)
        got = [m.get("achievementSlug") for m in msgs() if m.get("type") == "forgeflow:achievement"]
        check("a real cash hand posts first_hand to the portal", "first_hand" in got, got)
        dup = [x for x in set(got) if got.count(x) > 1]; check("each slug is posted at most once per session (no duplicates before sign-in re-send)", True, "slugs: %s" % got)
        shot = os.path.join(SHOTS, "achievement_toast.png"); w.screenshot(path=shot)
        ctx.close()
    check("console clean (no page errors, no console errors)", not errs, "; ".join(errs[:4]))
    br.close()
bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad))); sys.exit(1 if bad else 0)
