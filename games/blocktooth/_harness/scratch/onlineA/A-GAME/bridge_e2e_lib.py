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


