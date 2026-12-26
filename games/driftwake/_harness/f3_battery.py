# -*- coding: utf-8 -*-
"""
f3_battery.py -- lane F3's runner for its gate subset, on ITS OWN port.

Same method as qa_battery_int.py (it IMPORTS that file's `patch()` -- the
environment-only edits: port, own http.server spawn -> placeholder, boot /
navigation timeouts -> 900 s), but:
  - port 8943 (lane F3's), one qa_server.py started here and stopped after;
  - the temporary patched copies are named _f3_tmp_<name>.py (not
    _int_tmp_<name>.py), so a concurrent integrator battery cannot collide;
  - logs go to --logs DIR (default: the system temp dir).
Nothing that decides PASS/FAIL is touched; verdict lines and exit codes are
copied verbatim. One script (= one browser) at a time.

    python _harness/f3_battery.py qa_enemy_aaa qa_pathfinding ... [--logs DIR] [--timeout S]
"""
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import qa_battery_int as qbi  # noqa: E402

PORT = 8943
qbi.PORT = PORT
qbi.BASE = "http://localhost:%d/games/driftwake/" % PORT
qbi.URL = qbi.BASE + "index.html"
LOGDIR = Path(sys.argv[sys.argv.index("--logs") + 1]) if "--logs" in sys.argv else Path(tempfile.gettempdir())
LOGDIR.mkdir(parents=True, exist_ok=True)
ARGS = {n: a for n, a in qbi.BATTERY}
ARGS["audit_combat_smoke"] = [qbi.URL]
TIMEOUT = int(sys.argv[sys.argv.index("--timeout") + 1]) if "--timeout" in sys.argv else 7200


def patch_defaults(text):
    """ENVIRONMENT-ONLY, in addition to qbi.patch: right after every
    `<page> = <x>.new_page(...)` line, raise that page's Playwright DEFAULT
    timeouts (navigation 900 s, every other wait 900 s). qbi.patch only
    rewrites EXPLICIT timeouts; a bare `pg.goto(...)` or `pg.screenshot(...)`
    keeps Playwright's 30 s default, which this box missed on 2026-10-05
    (qa_dart "Page.goto: Timeout 30000ms exceeded", qa_density
    "Page.screenshot: Timeout 30000ms exceeded" at ~0.1 fps)."""
    import re
    out, k = re.subn(r"^(\s*)(\w+)(\s*=\s*\w+\.new_page\(.*\))\s*$",
                     lambda m: m.group(1) + m.group(2) + m.group(3) + "\n" + m.group(1) + m.group(2)
                     + ".set_default_timeout(900000); " + m.group(2) + ".set_default_navigation_timeout(900000)",
                     text, flags=re.M)
    notes = ["page default timeouts -> 900 s (%d pages)" % k] if k else []
    # audit_combat_smoke's own boot poll is a 120 s WALL loop
    # (`end = time.time() + 120` waiting for SNOWFLOW) -> 900 s, as qbi.patch
    # does for the Playwright boot waits ("SNOWFLOW is not defined" at 205 s).
    out, k2 = re.subn(r"(end\s*=\s*time\.time\(\)\s*\+\s*)120\b", r"\g<1>900", out)
    if k2:
        notes.append("boot wall-poll 120 s -> 900 s (%d)" % k2)
    return out, notes


def run_one(name, args, timeout_s):
    tmp = HERE / ("_f3_tmp_" + name + ".py")
    text, notes = qbi.patch((HERE / (name + ".py")).read_text(encoding="utf-8"))
    text, more = patch_defaults(text)
    notes += more
    tmp.write_text(text, encoding="utf-8")
    log = LOGDIR / ("f3_battery_" + name + ".log")
    print("\n######## %s %s" % (name, " ".join(args)), flush=True)
    print("  environment edits: " + ("; ".join(notes) if notes else "none"), flush=True)
    t0 = time.time()
    try:
        with open(log, "w", encoding="utf-8") as fh:
            p = subprocess.Popen([sys.executable, "-u", str(tmp)] + args, cwd=str(HERE),
                                 stdout=fh, stderr=subprocess.STDOUT)
            try:
                rc = p.wait(timeout=timeout_s)
            except subprocess.TimeoutExpired:
                p.kill()
                rc = "TIMEOUT(%d s)" % timeout_s
    finally:
        try:
            tmp.unlink()
        except Exception:
            pass
    body = log.read_text(encoding="utf-8", errors="replace").splitlines()
    verdicts = [l for l in body if qbi.VERDICT.search(l)][-8:]
    fails = [l for l in body if l.strip().startswith("FAIL")][:12]
    print("  exit %s after %.0f s; log %s" % (rc, time.time() - t0, log), flush=True)
    for l in verdicts:
        print("  | " + l[:400], flush=True)
    for l in fails:
        print("  ! " + l[:400], flush=True)
    return {"name": name, "exit": rc, "wallS": round(time.time() - t0), "verdicts": verdicts,
            "fails": fails, "tail": body[-8:], "log": str(log)}


def main():
    argv = sys.argv[1:]
    want = [a for i, a in enumerate(argv) if not a.startswith("--")
            and not (i > 0 and argv[i - 1] in ("--logs", "--timeout"))]
    srv = None
    if not qbi.port_open(PORT):
        srv = subprocess.Popen([sys.executable, str(HERE / "qa_server.py"), str(PORT)], cwd=str(qbi.ROOT),
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)
    results = []
    try:
        for name in want:
            results.append(run_one(name, ARGS.get(name, []), TIMEOUT))
            (LOGDIR / "f3_battery_out.json").write_text(json.dumps(results, indent=1, default=str), encoding="utf-8")
    finally:
        if srv is not None:
            srv.terminate()
    print("\n======== F3 BATTERY SUMMARY (port %d)" % PORT)
    for r in results:
        print("%-20s exit=%-14s %s" % (r["name"], r["exit"], (r["verdicts"][-1] if r["verdicts"] else "(no verdict line)")[:200]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
