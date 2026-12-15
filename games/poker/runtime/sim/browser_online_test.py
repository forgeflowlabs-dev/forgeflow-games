"""Real-browser test of the ONLINE room path: lobby (create / join by code), host start, a full multi-player online table with
mental-poker dealing, betting by real clicks, state agreement between clients, a player leaving mid-game, and the end screen.
Runs two or three pages of ONE browser context against the BroadcastChannel test transport (page opened with ?pkmock=1), so no network
is needed.  (The real transport, Supabase Realtime over esm.sh, is a separate smoke: python browser_online_test.py live  -- needs internet.)
  python forgeflow-games/serve_nocache.py 8790   then   python browser_online_test.py [players=3] [hands=4] [live]
"""
import json, os, random, sys, time
from playwright.sync_api import sync_playwright

args = [a for a in sys.argv[1:] if not a.startswith("-")]
LIVE = "live" in args
nums = [int(a) for a in args if a.isdigit()]
PLAYERS = nums[0] if nums else 3
HANDS = nums[1] if len(nums) > 1 else 4
BASE = os.environ.get("PK_BASE", "http://localhost:8790/games/poker/") + ("" if LIVE else "?pkmock=1")
BROWSER_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] if os.environ.get("PK_SOFTGL") else ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization"]
SHOTS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "_reports", "shots"); os.makedirs(SHOTS, exist_ok=True)
results = []


def check(name, ok, info=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)


def st(p):
    return p.evaluate("__pk.state()")


def opened(ctx, errs, tag):
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:300]))
    p.on("console", lambda m: errs.append(tag + " console." + m.type + ": " + m.text[:300]) if m.type == "error" else None)
    p.goto(BASE, wait_until="load", timeout=180000)
    p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
    p.evaluate("__pk.fast(true)")
    return p


def click(p, act, timeout=60000):
    loc = p.locator('[data-act="%s"]' % act).first
    loc.wait_for(state="visible", timeout=timeout)
    loc.click(timeout=timeout)


def drive(pages, seconds, stop):
    """each page plays by real clicks: check / call (sometimes a raise or fold); returns when stop() is true"""
    t0 = time.time()
    while time.time() - t0 < seconds and not stop():
        for p in pages:
            try:
                s = st(p)
            except Exception:
                continue
            a = s.get("awaiting")
            if not a:
                continue
            if "next" in a:
                try: p.locator('[data-act="a:next"]').first.click(timeout=1500)
                except Exception: pass
                continue
            r = random.random()
            pick = "check" if "check" in a else "call" if "call" in a else a[0]
            if "raise" in a and r < 0.15: pick = "raise"
            elif "fold" in a and r > 0.93: pick = "fold"
            try: p.locator('[data-act="a:%s"]' % pick).first.click(timeout=1500)
            except Exception: pass
        time.sleep(0.15)


with sync_playwright() as pw:
    br = pw.chromium.launch(args=BROWSER_ARGS)
    ctx = br.new_context(viewport={"width": 1280, "height": 720})
    errs = []
    pages = [opened(ctx, errs, "p%d" % i) for i in range(PLAYERS)]
    for i, p in enumerate(pages):
        click(p, "mode:online")
        p.locator('[data-po="name"]').fill("Tester%d" % (i + 1))
    check("online home shows name box, create and join", pages[0].locator('[data-act="po:create"]').count() == 1 and pages[0].locator('[data-act="po:join"]').count() == 1)
    pages[0].screenshot(path=os.path.join(SHOTS, "online_home.png"))
    click(pages[0], "po:create")
    pages[0].locator('[data-po="code"]').first.wait_for(timeout=30000)
    code = pages[0].locator('span[data-po="code"]').inner_text().strip()
    check("host got a 4-letter room code", len(code) == 4 and code.isalnum(), code)
    for p in pages[1:]:
        click(p, "po:join")
        p.locator('[data-po="code"]').fill("zzzz"); click(p, "po:go")           # a wrong code: the room is empty, nobody is host
    time.sleep(0.5)
    for p in pages[1:]:
        p.locator('[data-act="po:home"]').first.click()
        click(p, "po:join"); p.locator('[data-po="code"]').fill(code.lower()); click(p, "po:go")
    pages[0].wait_for_function("document.querySelectorAll('[data-po=pl]').length === %d" % PLAYERS, timeout=60000)
    check("lobby lists all %d players on the host screen" % PLAYERS, True)
    pages[1].wait_for_function("document.querySelectorAll('[data-po=pl]').length === %d" % PLAYERS, timeout=60000)
    check("a joiner sees everyone and 'waiting for host'", "Waiting for the host" in pages[1].locator(".pk-m").inner_text())
    pages[0].screenshot(path=os.path.join(SHOTS, "online_lobby.png"))
    click(pages[0], "po:start")
    for p in pages:
        p.wait_for_function("__pk.state().inGame", timeout=60000)
    check("all clients are in the game after the host presses Start", True)
    # play
    t0 = time.time()
    drive(pages, 600, lambda: min(st(p)["handNo"] for p in pages) > HANDS)
    ss = [st(p) for p in pages]
    check("%d hands completed on every client" % HANDS, min(s["handNo"] for s in ss) > HANDS, "hand numbers %s" % [s["handNo"] for s in ss])
    # agreement: same seat order, same stacks at a hand boundary (wait for a quiet moment when all are between hands)
    time.sleep(3)
    ss = [st(p) for p in pages]
    same_names = all(s["names"] == ss[0]["names"] for s in ss)
    check("every client shows the same players in the same seats", same_names, ss[0]["names"])
    if len({s["handNo"] for s in ss}) == 1:
        check("stacks agree across clients at the same hand", all(s["stacks"] == ss[0]["stacks"] for s in ss), [s["stacks"] for s in ss])
    tot = sum(ss[0]["stacks"]); check("chips are conserved (sum of stacks = players x starting stack)", tot == PLAYERS * 1000, "total %s" % tot)
    pages[0].screenshot(path=os.path.join(SHOTS, "online_table.png"))
    # a player leaves mid-game by closing the page tab path: Menu -> quit
    leaver = pages[-1]
    leaver.evaluate("__pk.menu()")
    time.sleep(1.0)
    rest = pages[:-1]
    if PLAYERS == 2:
        rest[0].wait_for_function("document.querySelector('.pk-m') && /Table over|You win the table/.test(document.querySelector('.pk-m').innerText)", timeout=120000)
        check("the last player is told the table is over", True)
    else:
        drive(rest, 240, lambda: all(st(p)["handNo"] > max(s["handNo"] for s in ss) + 1 for p in rest))
        ss2 = [st(p) for p in rest]
        check("after a player leaves the others keep playing", all(s["handNo"] > max(x["handNo"] for x in ss) for s in ss2), [s["handNo"] for s in ss2])
        outs = [p.evaluate("__pk.G.S.seats[%d].out === true" % (PLAYERS - 1)) for p in rest]
        check("the leaver's seat is marked out on every remaining client", all(outs), outs)
    check("console clean (no page errors, no console errors)", not errs, "; ".join(errs[:5]))
    br.close()

bad = [n for n, ok in results if not ok]
print("\n%d checks, %d failed" % (len(results), len(bad)))
sys.exit(1 if bad else 0)
