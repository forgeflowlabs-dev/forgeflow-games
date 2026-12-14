#!/usr/bin/env python
"""B-VIEW scratch DAEMON: one Chrome for the whole session (a cold load of the page takes minutes while the GPU is shared).

    python -u vsd.py --base http://localhost:5397/ [--headless]      # runs until a {"op":"quit"} command

Commands are JSON lines appended to cmds.txt:  {"id": 1, "op": "goto", "url": "?autostart=1&dev=1&vs=1&titan=molo", "wait": "play", "timeout": 600}
  op goto   {url, wait?: screen name, timeout?}            -> {screen}
  op js     {code}                                          -> the JS value (code is an arrow function source string)
  op shot   {name, timeout?}                                -> path
  op press  {key, hold?}   real keyboard key (page.keyboard)
  op hold   {keys: [...]}  make exactly these keys held
  op sleep  {s}
  op viewport {w, h}
  op diag                                                   -> console / page errors collected so far
  op quit
Results are appended to res.log as JSON lines {id, ok, res|err}.
"""
import argparse
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "_harness"))
from common import Session, add_common_args, diag_problems  # noqa: E402

OUT = os.path.join(HERE, "shots")
CMDS = os.path.join(HERE, "cmds.txt")
RES = os.path.join(HERE, "res.log")


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--angle", default="")
    args = ap.parse_args()
    args.no_serve = True
    if args.angle:
        import common
        common.FLAGS[:] = [f.replace('d3d11', args.angle) for f in common.FLAGS]
        print('flags', common.FLAGS, flush=True)
    os.makedirs(OUT, exist_ok=True)
    open(CMDS, "a").close()
    open(RES, "w").close()
    done = 0
    with Session(args, "vsd") as sess:
        print("daemon up", flush=True)
        while True:
            try:
                lines = open(CMDS, encoding="utf-8").read().splitlines()
            except Exception:
                lines = []
            if len(lines) <= done:
                time.sleep(0.4)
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
                if op == "quit":
                    open(RES, "a", encoding="utf-8").write(json.dumps({"id": c.get("id"), "ok": True, "res": "bye"}) + "\n")
                    break
                elif op == "goto":
                    url = c["url"]
                    if url.startswith("?"):
                        url = args.base + url
                    sess.goto(url, timeout_s=c.get("timeout", 600))
                    sess.wait_bt(120)
                    w = c.get("wait")
                    if w:
                        ok, scr = sess.wait_screen((w,), c.get("timeout", 600))
                        r["res"] = {"screen": scr, "reached": ok}
                    else:
                        r["res"] = {"screen": sess.screen()}
                elif op == "js":
                    r["res"] = sess.page.evaluate(c["code"])
                elif op == "shot":
                    p = os.path.join(OUT, c["name"] + ".png")
                    if c.get("clip"):
                        cl = c["clip"]
                        sess.page.screenshot(path=p, clip={"x": cl[0], "y": cl[1], "width": cl[2], "height": cl[3]}, timeout=int(c.get("timeout", 120) * 1000))
                        ok = True
                    else:
                        ok = sess.screenshot(p, timeout_s=c.get("timeout", 120))
                    r["res"] = {"path": p, "ok": ok}
                elif op == "press":
                    sess.press(c["key"], c.get("hold", 60))
                elif op == "hold":
                    sess.hold(c.get("keys", []))
                elif op == "sleep":
                    time.sleep(float(c.get("s", 1)))
                elif op == "viewport":
                    sess.page.set_viewport_size({"width": int(c["w"]), "height": int(c["h"])})
                elif op == "diag":
                    d = sess.diagnostics()
                    r["res"] = {"problems": diag_problems(d), "console": [x for x in sess.console][-20:], "page_errors": sess.page_errors[-10:]}
                else:
                    r = {"id": c.get("id"), "ok": False, "err": "unknown op %r" % op}
            except Exception as e:
                r = {"id": c.get("id"), "ok": False, "err": str(e)[:600]}
            r["s"] = round(time.time() - t0, 1)
            open(RES, "a", encoding="utf-8").write(json.dumps(r, default=str) + "\n")
    print("daemon down", flush=True)


if __name__ == "__main__":
    main()
