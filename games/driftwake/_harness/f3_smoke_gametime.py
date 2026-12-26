# -*- coding: utf-8 -*-
"""
f3_smoke_gametime.py -- lane F3: audit_combat_smoke.py replayed on GAME time.

audit_combat_smoke.py waits on the WALL clock (A: 48 x 250 ms for a rimeImp
to close 4 m and hurt the player; B: 400 ms + a 12 s wall `quiet()` per wave
cast; C: 1.2 s + 3 s). On this shared box (CPU 74-100 %, ~1 fps, dt clamped
at 100 ms) 12 wall seconds are ~1 game second, so a FAIL there cannot tell a
regression from starvation. This script generates a copy of the CURRENT
audit_combat_smoke.py with exactly these edits, printed before the run, and
nothing else changed (same steps, same assertions, same RESULT line):

  - every `pg.wait_for_timeout(N)` AFTER the boot loop -> wait N/1000 s of
    GAME time (registry clock; wall backstop 900 s);
  - `quiet()`'s 12 s wall loop -> 12 s of GAME time;
  - the boot poll 120 s -> 900 s, goto/default timeouts -> 900 s, port PORT.

It also prints the frame rate and game-seconds per wall-second it measured.

    python _harness/f3_smoke_gametime.py [PORT]     (default 8943; serves itself)
"""
import re
import socket
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8943

GW = '''
def gw(ms):
    """GAME-time wait: ms/1000 s of registry time (wall backstop 900 s)."""
    pg.evaluate("""(s) => new Promise((res) => {
        const r = SNOWFLOW.combat.registry, t0 = r.time, w0 = performance.now();
        const tick = () => (r.time - t0 >= s || performance.now() - w0 > 900000) ? res(true)
            : requestAnimationFrame(tick);
        tick();
    })""", ms / 1000.0)


def game_now():
    return pg.evaluate("SNOWFLOW.combat.registry.time")

'''


def build():
    src = (HERE / "audit_combat_smoke.py").read_text(encoding="utf-8")
    notes = []
    head, sep, body = src.partition("    pg.mouse.click(640, 360)\n")
    assert sep, "boot anchor not found"
    n0 = body.count("pg.wait_for_timeout(")
    body = body.replace("pg.wait_for_timeout(", "gw(")
    notes.append("post-boot wall waits -> game-time gw(): %d" % n0)
    q_old = ("        t0 = time.time()\n"
             "        while time.time() - t0 < timeout_s:\n")
    q_new = ("        t0 = game_now()\n"
             "        w0 = time.time()\n"
             "        while game_now() - t0 < timeout_s and time.time() - w0 < 900:\n")
    assert body.count(q_old) == 1, "quiet() loop not found"
    body = body.replace(q_old, q_new)
    notes.append("quiet(): 12 s wall -> 12 s game (900 s wall backstop)")
    # gw/game_now are defined right after the page exists (they close over pg)
    m = re.search(r"^(\s*)pg = br\.new_page\(.*\)\s*$", head, flags=re.M)
    assert m, "new_page not found"
    ind = m.group(1)
    inject = (ind + "pg.set_default_timeout(900000); pg.set_default_navigation_timeout(900000)\n"
              + "\n".join((ind + l) if l.strip() else "" for l in GW.strip("\n").splitlines()) + "\n")
    head = head[:m.end()] + "\n" + inject + head[m.end():].lstrip("\n")
    notes.append("page default timeouts -> 900 s")
    head, k = re.subn(r"(end\s*=\s*time\.time\(\)\s*\+\s*)120\b", r"\g<1>900", head)
    notes.append("boot wall-poll 120 s -> 900 s (%d)" % k)
    head, k = re.subn(r"timeout=60000", "timeout=900000", head)
    notes.append("goto timeout 60 s -> 900 s (%d)" % k)
    rate = ('    print("RATE " + str(pg.evaluate("""() => new Promise((res) => { const r = SNOWFLOW.combat.registry;'
            ' const g0 = r.time, w0 = performance.now(); let n = 0; const tick = () => { n++;'
            ' if (performance.now() - w0 >= 5000) { const w = (performance.now() - w0) / 1000;'
            ' res({ fps: +(n / w).toFixed(2), gameSPerWallS: +((r.time - g0) / w).toFixed(3) }); }'
            ' else requestAnimationFrame(tick); }; requestAnimationFrame(tick); })""")), flush=True)\n')
    return head + sep + rate + body, notes


def main():
    text, notes = build()
    text = text.replace("http://localhost:8799/", "http://localhost:%d/" % PORT)
    tmp = HERE / "_f3_tmp_smoke_gametime.py"
    tmp.write_text(text, encoding="utf-8")
    print("edits vs audit_combat_smoke.py: " + "; ".join(notes), flush=True)
    srv = None
    s = socket.socket()
    s.settimeout(1.0)
    try:
        s.connect(("127.0.0.1", PORT))
    except Exception:
        srv = subprocess.Popen([sys.executable, str(HERE / "qa_server.py"), str(PORT)], cwd=str(ROOT),
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)
    finally:
        s.close()
    try:
        url = "http://localhost:%d/games/driftwake/index.html" % PORT
        # Relay the child's output explicitly: run under a Git-Bash pipe the
        # inherited handle reached the child as NO stdout (print() silently
        # dropped every line of a 37-minute run, 2026-10-05).
        p = subprocess.Popen([sys.executable, "-u", str(tmp), url], cwd=str(HERE),
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                             encoding="utf-8", errors="replace")
        for line in p.stdout:
            print(line.rstrip("\n"), flush=True)
        rc = p.wait(timeout=7000)
        print("child exit %s" % rc, flush=True)
    finally:
        try:
            tmp.unlink()
        except Exception:
            pass
        if srv is not None:
            srv.terminate()
    return rc


if __name__ == "__main__":
    sys.exit(main())
