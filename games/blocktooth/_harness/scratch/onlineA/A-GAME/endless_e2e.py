"""A-GAME scratch: signed-in clear (cheat.endless(true) = field + kill the city boss, auto KEEP GOING), then death in
EXTENDED COVERAGE -> exactly 2 run_result with the SAME nonce: phase run (clear, clear_s <= duration_s) + phase endless."""
import json, sys, time
from urllib.parse import quote
from playwright.sync_api import sync_playwright
sys.path.insert(0, '.')
from bridge_e2e_lib import FLAGS, GAME, HOST, wait_for, game_frame
fails = 0
def check(c, w):
    global fails
    print(("PASS " if c else "FAIL ") + w, flush=True)
    fails += 0 if c else 1
PAGE = []
def pick(fr):
    fr.locator('body').focus() if False else None
    PAGE[0].locator('#g').focus()
    fr.evaluate("() => window.focus()")
    PAGE[0].keyboard.down('Digit1'); time.sleep(0.12); PAGE[0].keyboard.up('Digit1')
    time.sleep(0.8)

with sync_playwright() as pw:
    br = pw.chromium.launch(channel="chrome", headless=True, args=FLAGS)
    page = br.new_page(viewport={"width": 1300, "height": 760})
    PAGE.append(page)
    errs = []
    page.on("pageerror", lambda e: errs.append(str(e)))
    page.goto(f"{HOST}?mode=signed&game={quote(GAME, safe='')}")
    fr = wait_for(lambda: game_frame(page), 30, "frame")
    wait_for(lambda: fr.evaluate("() => window.__BT__ && __BT__.state().screen") == "play", 90, "play")
    fr.evaluate("() => { __BT__.cheat.time(61.37); __BT__.cheat.endless(true); }")
    def in_endless():
        sc = fr.evaluate("() => __BT__.state().screen")
        if sc == "draft": pick(fr)
        return sc == "play" and fr.evaluate("() => !!(__BT__.world && __BT__.world.endless)")
    wait_for(in_endless, 120, "endless play")
    fr.evaluate("() => { __BT__.freeze(true); const w = __BT__.world; w.titan.hp = 0; w.titan.alive = false; __BT__.step(1); __BT__.freeze(false); }")
    def at_end():
        sc = fr.evaluate("() => __BT__.state().screen")
        st = fr.evaluate("() => { const w = __BT__.world; return JSON.stringify({res: w && w.run.result, alive: w && w.titan.alive, modal: __BT__.state().modal, ending: __BT__.state().ending}); }")
        print('  at_end', sc, st, flush=True)
        if sc == "draft": pick(fr)
        time.sleep(1)
        return sc == "end"
    wait_for(at_end, 60, "end")
    time.sleep(1.5)
    log = page.evaluate("() => window.__LOG__")
    rr = [m["payload"] for m in log if m["type"] == "forgeflow:run_result"]
    for p in rr: print(json.dumps(p))
    check(len(rr) == 2, f"two run_result (got {len(rr)})")
    if len(rr) == 2:
        a, b = rr
        check(a["run_nonce"] == b["run_nonce"], "same run_nonce")
        check(a["phase"] == "run" and a["result"] == "clear" and a["clear_s"] is not None and a["clear_s"] <= a["duration_s"], f"phase run: clear, clear_s {a['clear_s']} <= duration_s {a['duration_s']}")
        check(b["phase"] == "endless" and b["result"] == "clear" and b["clear_s"] == a["clear_s"] and b["duration_s"] >= a["duration_s"], "phase endless: result clear, same clear_s, duration grew")
        truth = fr.evaluate("() => { const w = __BT__.world; return Math.max(0, Math.floor(w.t - w.endless.startT)); }")
        check(b["endless_s"] == truth and b["endless_score"] >= 0, f"endless_s {b['endless_s']} == floor(w.t - endless.startT) {truth}")
    line = fr.evaluate("() => document.querySelector('[data-portal=account]').textContent")
    print("line:", line)
    check(not errs, f"no page errors {errs[:3]}")
    page.screenshot(path="end_endless.png")
    br.close()
print("ALL PASS" if not fails else f"{fails} FAILED"); sys.exit(1 if fails else 0)
