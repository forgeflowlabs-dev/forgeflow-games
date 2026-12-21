"""Darkness probe: same flow as compare_shots.py, logs over time. usage: python -I dark_probe.py <local|cdn> <tag> [gpu]"""
import re, sys, os, time, json
from pathlib import Path
from playwright.sync_api import sync_playwright
WHICH, TAG = sys.argv[1], sys.argv[2]
GPU = len(sys.argv) > 3 and sys.argv[3] == "gpu"
URL = {"local": "http://localhost:8765/pipeline/art/vale_meshy_pilot_2026-12/live/site/index.html",
       "cdn": "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/index.html?server="}[WHICH]
if len(sys.argv) > 4: URL += sys.argv[4]
OUT = Path(os.environ.get("OUT", "."))
W, H = int(os.environ.get("VW","1600")), int(os.environ.get("VH","900"))
ARGS = (["--use-angle=d3d11", "--ignore-gpu-blocklist", "--force_high_performance_gpu"] if GPU else ["--ignore-gpu-blocklist"]) + [
    "--window-position=0,0", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding",
    "--disable-background-timer-throttling", "--disable-features=CalculateNativeWinOcclusion"]
log = []
t0 = time.time()
def L(s): log.append(f"{time.time()-t0:6.1f} {s}")
with sync_playwright() as p:
    b = p.chromium.launch(headless=False, args=ARGS, **({"channel": os.environ["CHANNEL"]} if os.environ.get("CHANNEL") else {}))
    pg = b.new_context(viewport={"width": W, "height": H}).new_page()
    pg.on("console", lambda m: L(f"[{m.type}] {m.text[:300]}"))
    pg.on("pageerror", lambda e: L(f"[pageerror] {e}"))
    pg.on("response", lambda r: L(f"[http {r.status}] {r.url}") if r.status >= 400 else None)
    pg.on("requestfailed", lambda r: L(f"[reqfail] {r.url} {r.failure}"))
    pg.goto(URL); pg.wait_for_timeout(6000)
    if os.environ.get("VIDEO"):
        r = pg.evaluate("""(v)=>{const p=JSON.parse(localStorage.getItem('vale.profile.v1'));p.settings.video=Object.assign(p.settings.video,JSON.parse(v));localStorage.setItem('vale.profile.v1',JSON.stringify(p));return JSON.stringify(p.settings.video)}""", os.environ["VIDEO"])
        L("video set " + r); pg.reload(); pg.wait_for_timeout(6000)
    for _ in range(4):
        if pg.get_by_text("Sparring practice", exact=False).count(): break
        pg.keyboard.press("Escape"); pg.wait_for_timeout(1500)
    pg.get_by_role("button", name=re.compile("^Sparring practice")).first.click(timeout=15000); pg.wait_for_timeout(2000)
    pg.get_by_text("Start practice", exact=False).first.click(timeout=10000); pg.wait_for_timeout(2500)
    pg.get_by_role("button", name="Dunsom, ").first.click(timeout=10000); pg.wait_for_timeout(1500)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000); pg.wait_for_timeout(4000)
    pg.get_by_text("Lock in", exact=False).first.click(timeout=10000)
    for _ in range(60):
        if pg.get_by_text("PRACTICE BENCH", exact=False).count(): break
        pg.wait_for_timeout(1000)
    L("bench visible")
    for i, wait in enumerate([0, 5, 10, 20, 40]):
        pg.wait_for_timeout(wait * 1000 if i == 0 else (wait - [0, 5, 10, 20, 40][i - 1]) * 1000)
        clock = pg.evaluate("(()=>{const t=document.body.innerText;const m=/(match begins in\\s*)?\\d+:\\d\\d/.exec(t);return m?m[0]:''})()")
        res = pg.evaluate("performance.getEntriesByType('resource').filter(e=>/\\.(glb|hdr|cube|ktx2|webp|png)$/.test(e.name)).length")
        L(f"shot t+{wait}s clock='{clock}' img/model resources={res}")
        pg.screenshot(path=str(OUT / f"dark_{WHICH}_{TAG}_t{wait:02d}.png"))
    if os.environ.get("ZOOM"):
        pg.mouse.move(W//2, H//2)
        for _ in range(int(os.environ["ZOOM"])):
            pg.mouse.wheel(0, -400 if int(os.environ["ZOOM"])>0 else 400); pg.wait_for_timeout(60)
        pg.wait_for_timeout(1500); pg.screenshot(path=str(OUT / f"dark_{WHICH}_{TAG}_zoom.png")); L("zoom shot")
    diag = pg.evaluate("""(()=>{try{return JSON.stringify(Object.keys(window).filter(k=>/vale|three|__/i.test(k)).slice(0,30))}catch(e){return String(e)}})()""")
    L("window keys " + diag)
    L("valeStart " + json.dumps(pg.evaluate("window.__valeStart||null"))[:800])
    L("diag " + pg.evaluate("(()=>{const t=document.body.innerText;const i=t.indexOf('class ');return t.slice(Math.max(0,i-200),i+700)})()").replace("\n"," | "))
    env = pg.evaluate("""(()=>{const o={};for(const k of Object.keys(localStorage))o[k]=localStorage.getItem(k).slice(0,300);
      const r=performance.getEntriesByType('resource').filter(e=>/(hdr|cube|map_|\\.glb)/.test(e.name)).map(e=>[e.name.split('/').pop(),Math.round(e.startTime),Math.round(e.duration),e.transferSize]);return {ls:o,res:r}})()""")
    L("localStorage keys " + json.dumps(list(env['ls'].keys())))
    for k, v in env['ls'].items():
        if 'profile' not in k: L(f"LS {k} = {v}")
    for r in env['res']: L(f"RES {r}")
    b.close()
(OUT / f"dark_{WHICH}_{TAG}_log.txt").write_text("\n".join(log), encoding="utf-8")
print("\n".join(l for l in log if "RES" not in l)[-6000:])
