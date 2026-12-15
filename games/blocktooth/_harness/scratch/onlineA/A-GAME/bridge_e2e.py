"""A-GAME scratch end-to-end check of the game's portal bridge client in the BUILT game.

Needs: `vite preview --outDir <A-GAME>/dist --port 5191` and a static server for this folder on 5192.
Runs three scenarios in fresh browser contexts (clean localStorage each):
  signed  : one finished run -> exactly 1 run_result (fields checked), achievements, load before save, account line
  guest   : same run -> 0 run_result / achievement / save posts; guest line shown
  standalone: the game alone (no parent) -> 0 page errors, no __BTPORTAL__
"""
import json, sys, time
from playwright.sync_api import sync_playwright

GAME = "http://localhost:5191/index.html?dev=1&autostart=1&noslate=1&titan=molo&biome=grideast&seed=7&cine=0&v=20261001TESTZ-abc"
HOST = "http://127.0.0.1:5192/host.html"
FLAGS = ["--ignore-gpu-blocklist", "--use-angle=d3d11", "--enable-gpu-rasterization",
         "--disable-features=CalculateNativeWinOcclusion", "--autoplay-policy=no-user-gesture-required",
         "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
         "--disable-backgrounding-occluded-windows"]
fails = 0


def check(cond, what):
    global fails
    print(("PASS " if cond else "FAIL ") + what, flush=True)
    if not cond:
        fails += 1


def game_frame(page):
    for f in page.frames:
        if f.url.startswith("http://localhost:5191"):
            return f
    return None


def wait_for(fn, timeout_s, what):
    t0 = time.time()
    while time.time() - t0 < timeout_s:
        try:
            v = fn()
            if v:
                return v
        except Exception:
            pass
        time.sleep(0.25)
    raise RuntimeError("timeout waiting for " + what)


def end_run(fr):
    # into play, then a 2-minute clock and a dead titan (test-only world write; the sim files the death)
    wait_for(lambda: fr.evaluate("() => window.__BT__ && window.__BT__.state().screen") == "play", 90, "play screen")
    fr.evaluate("() => { __BT__.cheat.time(125); const w = __BT__.world; w.titan.hp = 0; w.titan.alive = false; }")
    wait_for(lambda: fr.evaluate("() => __BT__.state().screen") == "end", 30, "end screen")
    time.sleep(1.5)


def scenario(pw, mode):
    br = pw.chromium.launch(channel="chrome", headless=True, args=FLAGS)
    ctx = br.new_context(viewport={"width": 1300, "height": 760})
    page = ctx.new_page()
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.on("console", lambda m: errors.append(m.text) if m.type == "error" else None)
    from urllib.parse import quote
    page.goto(f"{HOST}?mode={mode}&game={quote(GAME, safe='')}")
    fr = wait_for(lambda: game_frame(page), 30, "game frame")
    end_run(fr)
    log = page.evaluate("() => window.__LOG__")
    types = [m["type"] for m in log]
    line = fr.evaluate("() => { const e = document.querySelector('[data-portal=account]'); return e ? {hidden: e.classList.contains('bt-hidden'), text: e.textContent, tone: e.dataset.tone} : null; }")
    shot = f"_harness/scratch/onlineA/A-GAME/end_{mode}.png"
    page.screenshot(path=shot)
    br.close()
    return log, types, line, errors


with sync_playwright() as pw:
    # ── signed in ──
    log, types, line, errors = scenario(pw, "signed")
    print("signed: messages", json.dumps(types))
    rr = [m for m in log if m["type"] == "forgeflow:run_result"]
    check(len(rr) == 1, f"signed: exactly one run_result (got {len(rr)})")
    if rr:
        p = rr[0]["payload"]
        print("payload", json.dumps(p))
        check(8 <= len(p["run_nonce"]) <= 64, "run_nonce 8..64")
        check(p["mode"] == "solo" and p["titan"] == "molo" and p["biome"] == "grideast", "mode/titan/biome")
        check(p["result"] == "dead" and p["clear_s"] is None, "result dead, clear_s null")
        check(5 <= p["duration_s"] <= 14400 and p["duration_s"] >= 125, f"duration_s {p['duration_s']}")
        check(1 <= p["level"] <= 99 and 0 <= p["peak_rank"] <= 4, "level / peak_rank bounds")
        check(0 <= p["kills"] <= p["duration_s"] * 60 and p["tonnage"] >= 0, "kills / tonnage bounds")
        check(p["build_version"] == "20261001TESTZ" and p["phase"] == "run", "build_version from ?v= + phase run")
    check(types.index("forgeflow:whoami") == 0, "whoami first")
    go = [m for m in log if m["type"] == "forgeflow:game_over"]
    check(len(go) == 1 and rr and go[0]["score"] == rr[0]["payload"]["tonnage"], "one game_over, score = tonnage")
    ach = [m["achievementSlug"] for m in log if m["type"] == "forgeflow:achievement"]
    print("achievements", ach)
    check(len(ach) == len(set(ach)) and all(a.startswith("g_") for a in ach), "achievement slugs are goal ids, no repeats")
    check("g_first_broadcast" in ach, "finishing a run sent g_first_broadcast")
    li = types.index("forgeflow:load") if "forgeflow:load" in types else 99
    si = types.index("forgeflow:save") if "forgeflow:save" in types else -1
    check(li < si, f"load before the first save (load@{li}, save@{si})")
    check(line is not None and not line["hidden"] and "QA_TESTER" in line["text"] and "#7 ON THE GRID-EAST BOARD" in line["text"], f"account line: {line}")
    check(not [e for e in errors if "Failed to load resource" not in e], f"signed: no page errors {errors[:3]}")

    # ── guest ──
    log, types, line, errors = scenario(pw, "guest")
    print("guest: messages", json.dumps(types))
    check(not [t for t in types if t in ("forgeflow:run_result", "forgeflow:achievement", "forgeflow:save", "forgeflow:load", "forgeflow:game_over")], "guest: zero run_result/achievement/save/load/game_over")
    check(line is not None and not line["hidden"] and "SIGN IN" in line["text"], f"guest line: {line}")

    # ── standalone ──
    br = pw.chromium.launch(channel="chrome", headless=True, args=FLAGS)
    page = br.new_page()
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(GAME)
    end_run(page.main_frame)
    st = page.evaluate("() => ({portal: typeof window.__BTPORTAL__, line: (document.querySelector('[data-portal=account]')||{}).className})")
    print("standalone", st)
    check(st["portal"] == "undefined" and "bt-hidden" in (st["line"] or ""), "standalone: no portal client, account line hidden")
    check(not errs, f"standalone: 0 page errors {errs[:3]}")
    br.close()

print("ALL PASS" if not fails else f"{fails} FAILED")
sys.exit(1 if fails else 0)
