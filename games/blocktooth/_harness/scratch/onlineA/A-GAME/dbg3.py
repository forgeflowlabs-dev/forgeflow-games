import time, json
from urllib.parse import quote
from playwright.sync_api import sync_playwright
from bridge_e2e_lib import FLAGS, GAME, HOST, wait_for, game_frame
with sync_playwright() as pw:
    br = pw.chromium.launch(channel="chrome", headless=True, args=FLAGS)
    page = br.new_page()
    page.goto(f"{HOST}?mode=signed&game={quote(GAME, safe='')}")
    fr = wait_for(lambda: game_frame(page), 30, "frame")
    wait_for(lambda: fr.evaluate("() => window.__BT__ && __BT__.state().screen") == "play", 90, "play")
    fr.evaluate("() => { __BT__.cheat.time(61.37); __BT__.cheat.endless(true); }")
    wait_for(lambda: fr.evaluate("() => !!(__BT__.world && __BT__.world.endless) && __BT__.state().screen === 'play'"), 90, "endless play")
    time.sleep(2)
    fr.evaluate("() => { const w = __BT__.world; w.titan.hp = 0; w.titan.alive = false; }")
    for i in range(20):
        time.sleep(1)
        print(i, fr.evaluate("() => { const w = __BT__.world; return JSON.stringify({s: __BT__.state().screen, res: w.run.result, phase: w.run.phase, endless: !!w.endless, alive: w.titan.alive, hp: w.titan.hp, fin: w.gates.finaleDone}); }"))
    print(json.dumps([m['type'] for m in page.evaluate("() => window.__LOG__")]))
    br.close()
