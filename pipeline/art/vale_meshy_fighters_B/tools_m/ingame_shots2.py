"""In-game capture v2 (LOCAL VALE copy, offline practice, local catalog) - headed Chromium on the NVIDIA GPU with
background/occlusion throttling off (the v1 freeze). usage: python -I ingame_shots2.py <fighter>
Saves shots/ingame2_<fighter>_<state>.png + console log."""
import json, re, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright

FID = sys.argv[1]
NAME = {"ardit": "Ardit", "vashil": "Vashil", "marund": "Marund"}[FID]
URL = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/live/site/index.html"
OUT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12\shots")
W, H = 1600, 900
ARGS = ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--force_high_performance_gpu", "--window-position=0,0",
        "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
        "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"]
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, args=ARGS)
    ctx = b.new_context(viewport={"width": W, "height": H})
    pg = ctx.new_page()
    logs = []
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}"))
    pg.on("response", lambda r: logs.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    shot = lambda tag: pg.screenshot(path=str(OUT / f"ingame2_{FID}_{tag}.png"))
    pg.goto(URL); pg.wait_for_timeout(6000)
    for _ in range(4):
        if pg.get_by_text("Sparring practice", exact=False).count():
            break
        pg.keyboard.press("Escape"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name=re.compile("^Sparring practice")).first.click(timeout=15000)
    pg.wait_for_timeout(2000)
    pg.get_by_text("Start practice", exact=False).first.click(timeout=10000)
    pg.wait_for_timeout(2500)
    pg.get_by_role("button", name=f"{NAME}, ").first.click(timeout=10000)
    pg.wait_for_timeout(1500)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    pg.wait_for_timeout(4000)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    for _ in range(60):
        if pg.get_by_text("PRACTICE BENCH", exact=False).count():
            break
        pg.wait_for_timeout(1000)
    pg.wait_for_timeout(8000)
    gpu = pg.evaluate("(()=>{const gl=document.createElement('canvas').getContext('webgl2');const e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e.UNMASKED_RENDERER_WEBGL)})()")
    logs.append("[probe] renderer " + gpu)
    cx, cy = W // 2, H // 2
    pg.mouse.move(cx + 200, cy)
    for _ in range(12):
        pg.mouse.wheel(0, -400); pg.wait_for_timeout(60)
    pg.keyboard.press("s"); pg.wait_for_timeout(2500)
    shot("idle")
    # attack: training targets stand near the spawn; the fighter auto-attacks them - capture a burst
    for i in range(6):
        pg.wait_for_timeout(350); shot(f"attack_{i}")
    pg.keyboard.press("s")
    # run
    pg.mouse.click(cx + 320, cy + 120, button="right"); pg.wait_for_timeout(500); shot("run_0")
    pg.wait_for_timeout(300); shot("run_1")
    pg.wait_for_timeout(1500)
    # casts
    for k in ("q", "w", "e", "r"):
        pg.mouse.move(cx + 250, cy - 80)
        pg.keyboard.press(k)
        pg.wait_for_timeout(200); shot(f"cast_{k}_a")
        pg.wait_for_timeout(350); shot(f"cast_{k}_b")
        pg.wait_for_timeout(1500)
    # death: speed x16, march at the enemy core via a right-click on the far end of the minimap until hurt,
    # then x1 and capture the fall
    hp_re = re.compile(r"(\d+)\s*/\s*(\d+)")
    def hp():
        t = pg.inner_text("body")
        m = [(int(a), int(b_)) for a, b_ in hp_re.findall(t) if int(b_) >= 300]
        return m[0] if m else None
    try:
        pg.get_by_text("×16", exact=True).first.click(timeout=3000)
    except Exception as e:
        logs.append("[probe] no x16: " + str(e)[:80])
    mm = pg.locator("canvas").last.bounding_box()
    died = False
    t0 = time.time()
    while time.time() - t0 < 150 and not died:
        pg.mouse.click(int(W * 0.985), int(H * 0.86), button="right")
        pg.wait_for_timeout(700)
        h = hp()
        if h and h[0] < 0.45 * h[1]:
            try:
                pg.get_by_text("×1", exact=True).first.click(timeout=2000)
            except Exception:
                pass
            for i in range(16):
                shot(f"death_{i:02d}"); pg.wait_for_timeout(300)
            died = True
    logs.append(f"[probe] death reached: {died}, last hp {hp()}")
    shot("end")
    (OUT / f"ingame2_{FID}_console.txt").write_text("\n".join(logs), encoding="utf-8")
    b.close()
print("done", FID)
