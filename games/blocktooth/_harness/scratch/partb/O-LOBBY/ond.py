#!/usr/bin/env python
"""O-LOBBY scratch DAEMON: several named Chrome clients in one Playwright process (multi-client online tests).

    python -u ond.py --base http://localhost:5911/ [--headless] [--angle vulkan]

Commands are JSON lines appended to cmds.txt ({"c": "A", "op": ..., "id": N}); results are appended to res.log.
  open   {c, w?, h?}                  new Chrome client named c (own browser = own GPU process, own storage)
  goto   {c, url, wait?, timeout?}    navigate (url starting with ? is relative to --base); wait = a screen name to wait for
  js     {c, code}                    page.evaluate(code) (code = arrow function source)
  shot   {c, name}                    screenshot -> shots/<name>.png
  press  {c, key, hold?}              real keyboard key
  type   {c, text}                    real typing
  click  {c, x, y}                    real mouse click
  sleep  {s}
  diag   {c}                          console errors / page errors so far
  close  {c}
  quit
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness"))
import common  # noqa: E402
from common import FLAGS, INIT_JS  # noqa: E402

OUT = os.path.join(HERE, "shots")
CMDS = os.path.join(HERE, "cmds.txt")
RES = os.path.join(HERE, "res.log")


class Client:
    def __init__(self, pw, name, args, w, h):
        self.name = name
        self.console = []
        self.errors = []
        self.browser = pw.chromium.launch(channel="chrome", headless=bool(args.headless), args=FLAGS)
        self.context = self.browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
        self.page = self.context.new_page()
        self.page.set_default_timeout(30_000)
        self.page.add_init_script(INIT_JS)
        self.page.on("console", lambda m: self.console.append((m.type, "%.1f " % (time.time() % 1000) + m.text[:300])))
        self.page.on("pageerror", lambda e: self.errors.append(str(e)[:400]))

    def screen(self):
        try:
            return self.page.evaluate("() => (window.__BT__ && window.__BT__.state && window.__BT__.state().screen) || null")
        except Exception:
            return None

    def close(self):
        try:
            self.browser.close()
        except Exception:
            pass


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://localhost:5911/")
    ap.add_argument("--headless", action="store_true")
    ap.add_argument("--angle", default="")
    args = ap.parse_args()
    if args.angle:
        FLAGS[:] = [f.replace("d3d11", args.angle) for f in FLAGS]
    # separate Chrome processes on one machine: WebRTC host candidates must be real IPs (not mDNS names) to find each other
    FLAGS[:] = [("--disable-features=CalculateNativeWinOcclusion,WebRtcHideLocalIpsWithMdns" if f.startswith("--disable-features=") else f) for f in FLAGS]
    os.makedirs(OUT, exist_ok=True)
    open(CMDS, "a").close()
    open(RES, "w").close()
    from playwright.sync_api import sync_playwright
    pw = sync_playwright().start()
    clients = {}
    done = 0
    print("daemon up", flush=True)
    try:
        while True:
            try:
                lines = open(CMDS, encoding="utf-8").read().splitlines()
            except Exception:
                lines = []
            if len(lines) <= done:
                time.sleep(0.3)
                continue
            line = lines[done]
            done += 1
            if not line.strip():
                continue
            try:
                c = json.loads(line)
            except Exception as e:
                open(RES, "a", encoding="utf-8").write(json.dumps({"id": None, "ok": False, "err": "bad json: %s" % e}) + "\n")
                continue
            r = {"id": c.get("id"), "ok": True}
            t0 = time.time()
            try:
                op = c.get("op")
                cl = clients.get(c.get("c"))
                if op == "quit":
                    open(RES, "a", encoding="utf-8").write(json.dumps({"id": c.get("id"), "ok": True, "res": "bye"}) + "\n")
                    break
                elif op == "open":
                    clients[c["c"]] = Client(pw, c["c"], args, int(c.get("w", 1280)), int(c.get("h", 720)))
                elif op == "close":
                    if cl:
                        cl.close()
                        clients.pop(c["c"], None)
                elif op == "sleep":
                    time.sleep(float(c.get("s", 1)))
                elif cl is None:
                    r = {"id": c.get("id"), "ok": False, "err": "no such client %r" % c.get("c")}
                elif op == "goto":
                    url = c["url"]
                    if url.startswith("?"):
                        url = args.base + url
                    cl.page.goto(url, wait_until="load", timeout=int(c.get("timeout", 600)) * 1000)
                    end = time.time() + float(c.get("timeout", 600))
                    while not c.get("nobt") and time.time() < end:
                        if cl.page.evaluate("() => !!(window.__BT__ && typeof window.__BT__.state === 'function')"):
                            break
                        time.sleep(0.25)
                    w = c.get("wait") if not c.get("nobt") else None
                    scr = cl.screen()
                    while w and scr != w and time.time() < end:
                        time.sleep(0.4)
                        scr = cl.screen()
                    r["res"] = {"screen": scr}
                elif op == "js":
                    r["res"] = cl.page.evaluate(c["code"])
                elif op == "fjs":
                    fr = cl.page.frames[int(c.get("frame", 0)) + 1]
                    r["res"] = fr.evaluate(c["code"])
                elif op == "shot":
                    p = os.path.join(OUT, c["name"] + ".png")
                    cl.page.screenshot(path=p, timeout=int(c.get("timeout", 120)) * 1000)
                    r["res"] = p
                elif op == "press":
                    k = c["key"]
                    cl.page.keyboard.down(k)
                    time.sleep(c.get("hold", 60) / 1000.0)
                    cl.page.keyboard.up(k)
                elif op == "type":
                    cl.page.keyboard.type(c["text"], delay=int(c.get("delay", 80)))
                elif op == "click":
                    cl.page.mouse.click(float(c["x"]), float(c["y"]))
                elif op == "log":
                    pat = c.get("pat", "[net]")
                    r["res"] = [x[1] for x in cl.console if pat in x[1]][-int(c.get("n", 40)):]
                elif op == "diag":
                    r["res"] = {"errors": cl.errors[-10:], "console_err": [x for x in cl.console if x[0] in ("error", "warning")][-15:]}
                else:
                    r = {"id": c.get("id"), "ok": False, "err": "unknown op %r" % op}
            except Exception as e:
                r = {"id": c.get("id"), "ok": False, "err": str(e)[:600]}
            r["s"] = round(time.time() - t0, 1)
            open(RES, "a", encoding="utf-8").write(json.dumps(r, default=str) + "\n")
    finally:
        for cl in list(clients.values()):
            cl.close()
        try:
            pw.stop()
        except Exception:
            pass
    print("daemon down", flush=True)


if __name__ == "__main__":
    main()
