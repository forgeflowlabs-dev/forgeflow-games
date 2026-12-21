"""2K vs 4K in game, desktop, on the default GPU Chrome picks (this PC: Intel UHD iGPU, as the owner's). 2026-12-17.
A FRAY match (ten fighters, offline bots) on a catalog tag; frame times sampled in the page with requestAnimationFrame.
usage: python -I perf_fray.py <tag> [seconds]  -> shots/perf_<tag>_*.png + build/_perf_<tag>.json
tags: old (live models) | a2k a4k b2k b4k (only Dunsom new) | sa2k sa4k sb2k sb4k (every fighter = its own Dunsom copy)"""
import json, os, re, sys, time
from pathlib import Path
from playwright.sync_api import sync_playwright
TAG = sys.argv[1]; SECS = int(sys.argv[2]) if len(sys.argv) > 2 else 20
PIL = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\pipeline\art\vale_meshy_pilot_2026-12")
URL = "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/live/site/index.html?cat=" + TAG
W, H = 1600, 900
ARGS = ["--ignore-gpu-blocklist", "--window-position=0,0", "--disable-backgrounding-occluded-windows",
        "--disable-renderer-backgrounding", "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion",
        "--enable-precise-memory-info"]
FT = """async (ms) => { const t = []; let last = performance.now(); const end = last + ms;
  await new Promise((res) => { const f = (now) => { t.push(now - last); last = now; if (now < end) requestAnimationFrame(f); else res(); }; requestAnimationFrame(f); });
  t.shift(); t.sort((a, b) => a - b); const n = t.length, mean = t.reduce((a, b) => a + b, 0) / n;
  return { frames: n, fps: +(1000 / mean).toFixed(1), mean_ms: +mean.toFixed(2), p50_ms: +t[Math.floor(n * 0.5)].toFixed(2),
           p95_ms: +t[Math.floor(n * 0.95)].toFixed(2), p99_ms: +t[Math.floor(n * 0.99)].toFixed(2), worst_ms: +t[n - 1].toFixed(2),
           over_33ms: t.filter((x) => x > 33.4).length, heap_mb: performance.memory ? +(performance.memory.usedJSHeapSize / 1048576).toFixed(0) : null }; }"""
res = {"tag": TAG}
logs = []
with sync_playwright() as p:
    # 2026-12-17: Edge (bundled Chromium 145 renders the AO pass black). PERF_EDGE=0 = bundled Chromium
    b = p.chromium.launch(headless=False, args=ARGS, **({"channel": "msedge"} if os.environ.get("PERF_EDGE", "1") == "1" else {}))
    pg = b.new_context(viewport={"width": W, "height": H}).new_page()
    pg.on("console", lambda m: logs.append(f"[{m.type}] {m.text}") if m.type in ("error", "warning") else None)
    pg.on("response", lambda r: logs.append(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    t0 = time.time()
    pg.goto(URL); pg.wait_for_timeout(6000)
    res["renderer"] = pg.evaluate("(()=>{const gl=document.createElement('canvas').getContext('webgl2');const e=gl.getExtension('WEBGL_debug_renderer_info');return gl.getParameter(e.UNMASKED_RENDERER_WEBGL)})()")
    pg.get_by_role("button", name="PLAY FRAY").click(); pg.wait_for_timeout(2000)
    pg.get_by_role("button", name=re.compile("^FIND MATCH", re.I)).first.click()
    pg.get_by_role("button", name="READY").first.click(timeout=60000); pg.wait_for_timeout(3000)
    pg.screenshot(path=str(PIL / "shots" / f"perf_{TAG}_select.png"))
    pg.get_by_role("button", name=re.compile("^Dunsom, ")).first.click(timeout=20000); pg.wait_for_timeout(1500)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    t_lock = time.time()
    # 2026-12-17 fix: FRAY has a second "Skin and loadout" screen with its own LOCK IN; its "HOUR SPELLS" text
    # fooled the old wait, so run 1 sampled the menus. Lock that too, then wait for the in-match HOUR BOARD.
    pg.wait_for_timeout(3000)
    if pg.get_by_text("Skin and loadout", exact=False).count():
        pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    for _ in range(150):
        body = pg.inner_text("body")
        if "HOUR BOARD" in body.upper() and "Loading the map" not in body and "Skin and loadout" not in body:
            break
        pg.wait_for_timeout(1000)
    for _ in range(90):
        if "match begins" not in pg.inner_text("body"):
            break
        pg.wait_for_timeout(1000)
    res["lock_to_play_s"] = round(time.time() - t_lock, 1)
    pg.wait_for_timeout(3000)
    glbs = pg.evaluate("performance.getEntriesByType('resource').filter(e=>/\\.glb/.test(e.name)).map(e=>({n:e.name.split('/').pop(),kb:Math.round(e.transferSize/1024),ms:Math.round(e.duration)}))")
    res["glb_loads"] = glbs; res["glb_total_kb"] = sum(g["kb"] for g in glbs)
    pg.screenshot(path=str(PIL / "shots" / f"perf_{TAG}_start.png"))
    res["start"] = pg.evaluate(FT, SECS * 1000)
    # walk to the middle of the map where the bots fight (right-click toward screen centre-up repeatedly)
    for i in range(6):
        pg.mouse.click(W // 2 + 300, H // 2 - 250, button="right"); pg.wait_for_timeout(2500)
    pg.screenshot(path=str(PIL / "shots" / f"perf_{TAG}_mid.png"))
    res["mid"] = pg.evaluate(FT, SECS * 1000)
    pg.screenshot(path=str(PIL / "shots" / f"perf_{TAG}_mid2.png"))
    res["total_s"] = round(time.time() - t0, 1)
    b.close()
res["console_errors"] = logs[:20]
json.dump(res, open(PIL / "build" / f"_perf_{TAG}.json", "w"), indent=1)
print(json.dumps({k: v for k, v in res.items() if k not in ("glb_loads",)}))
