from playwright.sync_api import sync_playwright
with sync_playwright() as p:
    b = p.chromium.launch(); pg = b.new_page()
    pg.goto("http://127.0.0.1:8765/pipeline/art/vale_meshy_pilot_2026-12/stride_check.html?file=build/ardit/ardit.glb&clip=run"); pg.wait_for_function("document.title==='ready'")
    d = pg.evaluate("window.__dbg")
    for side, rows in zip("LR", d):
        print(side, " ".join(f"{i}:{h}/{v}" for i, h, v in rows if h <= 0.03))
    b.close()
