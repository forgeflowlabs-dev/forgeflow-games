import time
from playwright.sync_api import sync_playwright
FLAGS=["--ignore-gpu-blocklist","--use-angle=d3d11","--enable-gpu-rasterization","--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]
GAME="http://localhost:5191/index.html?dev=1&autostart=1&noslate=1&titan=molo&biome=grideast&seed=7&cine=0"
with sync_playwright() as pw:
    br=pw.chromium.launch(channel="chrome",headless=True,args=FLAGS)
    p=br.new_page(); errs=[]
    p.on("console", lambda m: errs.append(m.type+": "+m.text))
    p.on("pageerror", lambda e: errs.append("PAGEERR "+str(e)))
    p.goto(GAME)
    for i in range(30):
        time.sleep(2)
        try: print(i, p.evaluate("() => window.__BT__ ? JSON.stringify({s: __BT__.state().screen, m: __BT__.state().modal}) : 'no BT'"))
        except Exception as e: print(i, 'ERR', str(e)[:200])
    print("\n".join(errs[:20]))
    br.close()
