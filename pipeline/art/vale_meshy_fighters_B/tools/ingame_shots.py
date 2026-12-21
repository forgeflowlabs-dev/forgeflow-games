"""In-game capture of the pilot fighters in the LOCAL VALE copy (offline practice, local catalog).
usage: python ingame_shots.py <fighter> [desktop|phone]
Saves shots/ingame_<fighter>_<viewport>_<state>.png and the console log."""
import json, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

FID = sys.argv[1]
VP = sys.argv[2] if len(sys.argv) > 2 else "desktop"
NAME = {"ardit": "Ardit", "vashil": "Vashil", "marund": "Marund"}[FID]
URL = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/live/site/index.html"
OUT = Path(__file__).resolve().parent.parent / "shots"
size = {"width": 1600, "height": 900} if VP == "desktop" else {"width": 844, "height": 390}

with sync_playwright() as p:
    b = p.chromium.launch(headless=False, args=["--use-angle=d3d11", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--window-position=0,0"])
    ctx = b.new_context(viewport=size, device_scale_factor=1 if VP == "desktop" else 2,
                        is_mobile=(VP == "phone"), has_touch=(VP == "phone"))
    pg = ctx.new_page()
    logs = []
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    pg.on("requestfailed", lambda r: logs.append(f"[reqfail] {r.url}"))
    pg.on("response", lambda r: logs.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    pg.goto(URL)
    pg.wait_for_timeout(5000)
    for txt in ("Make it full screen", "Try anyway"):
        loc = pg.get_by_text(txt)
        if loc.count():
            loc.first.click(); pg.wait_for_timeout(3000)
    shot = lambda tag: pg.screenshot(path=str(OUT / f"ingame_{FID}_{VP}_{tag}.png"))
    shot("_boot")
    for _ in range(4):  # first-run screens (welcome / name) - press through with Escape / Enter
        if pg.get_by_text("Sparring practice", exact=False).count():
            break
        pg.keyboard.press("Escape"); pg.wait_for_timeout(1500)
    pg.get_by_text("Sparring practice", exact=False).first.click(force=True, timeout=10000)
    pg.wait_for_timeout(2500)
    shot("_practice")
    pg.get_by_role("button", name=f"{NAME}, ").first.click(force=True, timeout=10000)
    pg.wait_for_timeout(500)
    pg.get_by_text("Start practice", exact=False).first.click(force=True, timeout=10000)
    # wait for the match HUD
    for _ in range(90):
        if pg.get_by_text("PRACTICE BENCH", exact=False).count() or pg.get_by_text("Practice bench", exact=False).count():
            break
        pg.wait_for_timeout(1000)
    pg.wait_for_timeout(12000)
    W, H = size["width"], size["height"]
    cx, cy = W // 2, H // 2
    # zoom the camera in as far as the game allows
    pg.mouse.move(cx, cy)
    for _ in range(12):
        pg.mouse.wheel(0, -400); pg.wait_for_timeout(60)
    pg.wait_for_timeout(1200)
    shot("idle")
    # run: right-click a point to the side, capture mid-stride
    pg.mouse.click(cx + W // 5, cy + H // 8, button="right")
    pg.wait_for_timeout(700); shot("run")
    pg.wait_for_timeout(2500)
    # casts: Q / W / E / R (practice: infinite gleam), each captured mid-cast
    for k in ("q", "w", "e", "r"):
        pg.mouse.move(cx + W // 6, cy - H // 10)
        pg.keyboard.press(k)
        pg.wait_for_timeout(250); shot(f"cast_{k}")
        pg.wait_for_timeout(1600)
    # attack: right-click each spot the training targets could be near the spawn, capture swings
    pg.keyboard.press("s")
    pg.mouse.click(cx - W // 6, cy - H // 6, button="right"); pg.wait_for_timeout(2500)
    shot("after_move2")
    Path(OUT / f"ingame_{FID}_{VP}_console.txt").write_text("\n".join(logs), encoding="utf-8")
    b.close()
print("done", FID, VP)
