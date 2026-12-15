import time
from urllib.parse import quote
from playwright.sync_api import sync_playwright
FLAGS=["--ignore-gpu-blocklist","--use-angle=d3d11","--enable-gpu-rasterization","--autoplay-policy=no-user-gesture-required","--disable-background-timer-throttling","--disable-renderer-backgrounding","--disable-backgrounding-occluded-windows"]
GAME="http://localhost:5191/index.html?dev=1&autostart=1&noslate=1&titan=molo&biome=grideast&seed=7&cine=0"
with sync_playwright() as pw:
    br=pw.chromium.launch(channel="chrome",headless=True,args=FLAGS)
    p=br.new_page(); errs=[]
    p.on("console", lambda m: errs.append(m.type+": "+m.text))
    p.on("pageerror", lambda e: errs.append("PAGEERR "+str(e)))
    p.goto("http://127.0.0.1:5192/host.html?mode=signed&game="+quote(GAME,safe=''))
    for i in range(12):
        time.sleep(2)
        print(i, [f.url[:60] for f in p.frames])
        for f in p.frames:
            if '5191' in f.url:
                try: print('  ', f.evaluate("() => window.__BT__ ? __BT__.state().screen : 'no BT'"))
                except Exception as e: print('  ERR', str(e)[:300])
    print(p.evaluate("() => JSON.stringify(window.__LOG__)")[:500])
    print("\n".join(errs[:20]))
    br.close()
