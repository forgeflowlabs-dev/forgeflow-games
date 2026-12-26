# -*- coding: utf-8 -*-
"""
f1_browser_save.py -- lane F1 browser proof, on the REAL build (?menu=1, the
title screen and real CONTINUE clicks), of the two save-flow fixes:

  T  TITLE UNLOAD (hunt bug 2): a saved run standing in SAND at (123.5, -45.25)
     boots to the title; the tab is RELOADED on the title (beforeunload fires
     there); the saved stand must be unchanged, and CONTINUE must land the
     rider in Sand on that stand. Then 12 s of game time: the heartbeat save
     must carry the LIVE stand (Sand, ~123.5/-45.25), not the boot spawn.
  G  CONTINUE IN COLD WITH A STANDING GATE (hunt bug 1): a run saved after the
     Cold realm boss died, gate standing, quest at cold.8 "Cross the Drift",
     the rider 56 m from the gate. CONTINUE (same realm as the boot) must
     raise the gate at the recorded spot (-> Sand) and the quest waypoint
     must point at it.

The save blobs are DERIVED from a real v4 blob the build itself wrote
(a PLAY, then the pause save), with only the fields under test changed.

Rules: qa_server.py on the port, ONE browser, boot wait up to 15 min, two
attempts then NOT RUN with the measured frame rate, game-time waits only,
browser closed after.

    python _harness/f1_browser_save.py [port=8941]
"""
import json
import socket
import subprocess
import sys
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8941
BASE = "http://localhost:%d/games/driftwake/" % PORT
URL = BASE + "index.html?menu=1"
SAME_ORIGIN = BASE + "game_meta.json"
FLAGS = ["--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-gpu-sandbox",
         "--enable-gpu-rasterization", "--disable-features=CalculateNativeWinOcclusion"]
KEY = "driftwake_save"
_T0 = time.time()
CHECKS = []


def stamp(what):
    print("[wall %6.0f s] %s" % (time.time() - _T0, what), flush=True)


def check(name, ok, detail=""):
    CHECKS.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + "  " + json.dumps(detail, ensure_ascii=False)[:1500], flush=True)


def port_open(p):
    s = socket.socket()
    s.settimeout(1.0)
    try:
        s.connect(("127.0.0.1", p))
        return True
    except Exception:
        return False
    finally:
        s.close()


# A game-time wait (registry clock, frozen frames do not count) inside the page.
GAMEWAIT = """(sec) => new Promise((res) => {
    const reg = SNOWFLOW.combat ? SNOWFLOW.combat.registry : null;
    const t0 = reg ? reg.time : 0, w0 = performance.now();
    const tick = () => {
        const t = reg ? reg.time - t0 : 0;
        if (t >= sec || performance.now() - w0 > 900000) res({ gameS: t, wallS: (performance.now() - w0) / 1000 });
        else requestAnimationFrame(tick);
    };
    tick();
})"""
UNTIL = """([src, wallS]) => new Promise((res) => {
    const f = new Function('return (' + src + ')');
    const w0 = performance.now();
    const tick = () => {
        let ok = false; try { ok = !!f(); } catch (e) {}
        if (ok || performance.now() - w0 > wallS * 1000) res({ ok, wallS: (performance.now() - w0) / 1000 });
        else requestAnimationFrame(tick);
    };
    tick();
})"""
STATE = """() => {
    const SF = SNOWFLOW, P = SF.progression, c = SF.character, Q = SF.quests, pt = SF.portal;
    const b = JSON.parse(localStorage.getItem('driftwake_save') || 'null');
    return {
        phase: FFG.shell.phase, freeze: SF.S.freezeTime, realm: P.realm, shrineRealm: SF.shrine.realm,
        pos: { x: +c.position.x.toFixed(2), z: +c.position.z.toFixed(2) },
        runLive: P._runLive, standLive: P._standLive,
        portal: { open: pt.isOpen, x: pt.isOpen ? +pt.x.toFixed(2) : null, z: pt.isOpen ? +pt.z.toFixed(2) : null,
                  token: pt.token, from: pt.from },
        tracked: Q && Q.tracked ? Q.tracked.stepId : null,
        waypoint: Q && Q.waypoint ? { kind: Q.waypoint.kind, x: +Q.waypoint.x.toFixed(2), z: +Q.waypoint.z.toFixed(2) } : null,
        savedPos: b ? b.pos : null, savedSchema: b ? b.schemaVer : null,
    };
}"""


def main():
    from playwright.sync_api import sync_playwright
    srv = None
    if not port_open(PORT):
        srv = subprocess.Popen([sys.executable, str(HERE / "qa_server.py"), str(PORT)],
                               cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)
    errors = []
    br = None
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(channel="chrome", headless=False, args=FLAGS)
            bctx = br.new_context(viewport={"width": 1280, "height": 720})
            pg = bctx.new_page()
            pg.set_default_timeout(1800000)
            pg.on("pageerror", lambda e: (errors.append("pageerror: %s" % e), print("[page] pageerror " + str(e)[:300], flush=True)))
            pg.on("console", lambda m: (errors.append("console.error: %s @ %s" % (m.text, (m.location or {}).get("url", "?"))),
                                        print("[page] console.error " + m.text[:300] + " @ " + str((m.location or {}).get("url", "?")), flush=True))
                  if m.type == "error" else None)
            ev = lambda js, arg=None: pg.evaluate(js, arg) if arg is not None else pg.evaluate(js)
            bad = []   # every HTTP >= 400 with its URL, so a console 404 is attributable
            pg.on("response", lambda r: bad.append("%d %s" % (r.status, r.url)) if r.status >= 400 else None)

            def boot_menu(label):
                for attempt in (1, 2):
                    stamp("%s: boot attempt %d" % (label, attempt))
                    try:
                        if attempt == 1:
                            pg.goto(URL, wait_until="commit", timeout=300000)
                        else:
                            pg.reload(wait_until="commit", timeout=300000)
                        r = ev(UNTIL, ["globalThis.SNOWFLOW && SNOWFLOW.quests && globalThis.FFG && FFG.shell && FFG.shell.phase === 'menu'", 900])
                        if r["ok"]:
                            stamp("%s: title menu up after %.0f s" % (label, r["wallS"]))
                            return True
                    except Exception as e:
                        stamp("%s: boot error %s" % (label, str(e).splitlines()[0][:160]))
                try:
                    fps = ev("() => new Promise(res => { let n = 0; const w0 = performance.now(); const t = () => { n++;"
                             " if (performance.now() - w0 > 20000) res(n / ((performance.now() - w0) / 1000)); else requestAnimationFrame(t); };"
                             " requestAnimationFrame(t); })")
                except Exception:
                    fps = None
                print("NOT RUN (environment): %s did not reach the title in two attempts; measured rAF fps %s" % (label, fps))
                return False

            def put_blob(blob):
                # Same origin, NOT the game page: no game is running to save over it.
                pg.goto(SAME_ORIGIN, wait_until="load", timeout=300000)
                ev("([k, v]) => { localStorage.setItem(k, v); return true; }", [KEY, json.dumps(blob)])

            def cont(label):
                btn = pg.get_by_role("button", name="CONTINUE")
                if btn.count() == 0:
                    check(label + " CONTINUE offered", False, ev("() => Array.from(document.querySelectorAll('button')).map(b => b.textContent.trim())"))
                    return False
                stamp(label + ": click CONTINUE")
                btn.first.click(timeout=600000)
                r = ev(UNTIL, ["FFG.shell.phase === 'playing' && !SNOWFLOW.S.freezeTime && SNOWFLOW.progression._standLive !== false", 900])
                ev("() => { SNOWFLOW.progression.graceUntil = 1e12; return true; }")
                stamp(label + ": playing, time running (%.0f s wall)" % r["wallS"])
                return True

            # -------------------------------------------- a real v4 blob from the build
            if not boot_menu("seed"):
                return 2
            stamp("seed: click PLAY")
            pg.get_by_role("button", name="PLAY").first.click(timeout=600000)
            ev(UNTIL, ["FFG.shell.phase === 'playing'", 900])
            # A NEW RUN opens the intro card (time held); any key closes it.
            io = ev(UNTIL, ["(document.getElementById('dw-intro') || {classList: {contains: () => false}}).classList.contains('open')", 300])
            stamp("seed: intro open=%s" % io["ok"])
            for _ in range(5):
                if not ev("() => SNOWFLOW.S.freezeTime"):
                    break
                pg.keyboard.press("Enter")
                ev(UNTIL, ["!SNOWFLOW.S.freezeTime", 60])
            ev(GAMEWAIT, 1)
            ev("() => { SNOWFLOW.progression.save(); return true; }")
            real = ev("() => JSON.parse(localStorage.getItem('driftwake_save'))")
            stamp("seed: real v4 blob keys %s" % sorted(real.keys()))

            # -------------------------------------------- T: title unload
            t_blob = json.loads(json.dumps(real))
            t_blob["level"] = 9
            t_blob["realmsUnlocked"] = ["cold", "sand"]
            t_blob["pos"] = {"x": 123.5, "z": -45.25, "facing": 1.2, "realm": "sand"}
            put_blob(t_blob)
            if not boot_menu("T"):
                return 2
            s0 = ev(STATE)
            stamp("T: on the title " + json.dumps(s0))
            stamp("T: RELOAD on the title (beforeunload fires here)")
            if not boot_menu("T-reload"):
                return 2
            s1 = ev(STATE)
            check("T1 a reload ON THE TITLE leaves the saved stand alone (Sand 123.5,-45.25)",
                  s1["savedPos"] == t_blob["pos"] and s1["runLive"] is False,
                  {"savedBefore": s0["savedPos"], "savedAfterTitleReload": s1["savedPos"], "runLive": s1["runLive"]})
            if cont("T"):
                ev(GAMEWAIT, 2)
                s2 = ev(STATE)
                d = ((s2["pos"]["x"] - 123.5) ** 2 + (s2["pos"]["z"] + 45.25) ** 2) ** 0.5
                check("T2 CONTINUE lands the rider in Sand on the saved stand", s2["realm"] == "sand" and d < 3,
                      {"realm": s2["realm"], "pos": s2["pos"], "distM": round(d, 2), "standLive": s2["standLive"]})
                w = ev(GAMEWAIT, 12)
                s3 = ev(STATE)
                sp = s3["savedPos"] or {}
                d3 = ((sp.get("x", 0) - s3["pos"]["x"]) ** 2 + (sp.get("z", 0) - s3["pos"]["z"]) ** 2) ** 0.5
                check("T3 after 12 game-s the heartbeat save carries the LIVE stand in Sand (not the boot spawn)",
                      sp.get("realm") == "sand" and d3 < 3 and abs(sp.get("x", 0)) > 50,
                      {"saved": sp, "live": s3["pos"], "wait": w})

            # -------------------------------------------- G: CONTINUE in Cold with a standing gate
            gx, gz = -60.1, -33.0
            g_blob = json.loads(json.dumps(real))
            g_blob["level"] = 9
            g_blob["realmsUnlocked"] = ["cold"]
            g_blob["bossesKilled"] = {"cold:mini": True, "cold:realm": True}
            g_blob["bossGates"] = {"cold": {"x": gx, "z": gz, "token": "sand"}}
            g_blob["pos"] = {"x": gx + 40, "z": gz + 40, "facing": 0, "realm": "cold"}
            q = g_blob.get("quest") or {}
            q["main"] = {"cold": 7, "sand": 0, "ash": 0}
            g_blob["quest"] = q
            put_blob(g_blob)
            if not boot_menu("G"):
                return 2
            g0 = ev(STATE)
            stamp("G: on the title " + json.dumps(g0))
            if cont("G"):
                ev(GAMEWAIT, 3)
                g1 = ev(STATE)
                check("G1 CONTINUE in Cold re-raises the standing gate at the recorded spot (-> Sand) and cold.8 points at it",
                      g1["realm"] == "cold" and g1["portal"]["open"] and abs((g1["portal"]["x"] or 0) - gx) < 0.01
                      and abs((g1["portal"]["z"] or 0) - gz) < 0.01 and g1["portal"]["token"] == "sand"
                      and g1["tracked"] == "cold.8" and (g1["waypoint"] or {}).get("kind") == "portal",
                      {"portal": g1["portal"], "tracked": g1["tracked"], "waypoint": g1["waypoint"], "titlePortal": g0["portal"]})
            # The helper hop to game_meta.json (a non-HTML page, used only to write
            # localStorage) makes Chrome ask for /favicon.ico; that 404 belongs to
            # the probe, not the game. Every other HTTP error and every page error counts.
            # (Chrome's favicon fetch is browser-internal: no page 'response'
            # event, only a console 404 whose location is that favicon URL.)
            probe_only = [e for e in errors if "status of 404" in e and e.endswith("/favicon.ico")]
            other = [e for e in errors if e not in probe_only]
            check("E0 zero page errors / console errors from the game (probe-only favicon 404s excluded)",
                  not other and not bad, {"gameErrors": other[:8], "http>=400": bad[:8], "probeFavicon404s": probe_only})
            fps = ev("() => new Promise(res => { let n = 0; const w0 = performance.now(); const t = () => { n++;"
                     " if (performance.now() - w0 > 5000) res(n / ((performance.now() - w0) / 1000)); else requestAnimationFrame(t); };"
                     " requestAnimationFrame(t); })")
            stamp("measured rAF fps at the end: %.2f" % fps)
            br.close()
            br = None
    finally:
        if br is not None:
            try:
                br.close()
            except Exception:
                pass
        if srv is not None:
            srv.terminate()
    fails = [c for c in CHECKS if not c[1]]
    print("\n=== %d / %d F1 browser save-flow checks PASS ===" % (len(CHECKS) - len(fails), len(CHECKS)))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
