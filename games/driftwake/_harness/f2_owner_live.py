# -*- coding: utf-8 -*-
"""
f2_owner_live.py -- lane F2: qa_ownerrepro.py's surf ride, made to survive a
starved machine.

    python _harness/f2_owner_live.py [PORT] [SECONDS]     (default 8942, 50)

The same ride as qa_ownerrepro.py part 1 (the owner's 2026-08-16 report:
"if i surf out to a certain distance, it stops letting me go forward and pulls
me back automatically"): menu -> real PLAY click -> in every realm start at the
spawn shrine (5, 5.5), heading +X, surf + W held, ride outward; FAIL if the
rider ever loses > 1.5 m of radius off its peak, or never reaches 450 m.

Two things differ, both because qa_ownerrepro.py hung / mis-measured on this
machine (2026-10-05, CPU 99-100 %): (1) the ride lasts SECONDS of CONTROLLER
time -- sum of min(dt, 1/30) per registry-clock frame, the controller's own
step clamp -- not of game time: below 10 fps main.js clamps a frame to 100 ms of
game time but the controller integrates 1/30 s, so a 75 s game-time ride is
only ~25 s of surfing; (2) a shell pause the probe did not ask for (lost
pointer lock -> pause menu -> frozen clock, which hung the original's Sand
ride for an hour) is undone with FFG.shell.resume() and counted.
SCRIPTED SHORTCUTS (reported): input locked / surf / moveZ PINNED (no real
key/mouse focus needed); realm change via SNOWFLOW.enterRealm (the game's own
path), bake confirmed by heightAt(0,0) == the exported mirror's h00; ambient
spawns pushed out; rider invulnerable (progression.graceUntil).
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
PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8942
SECS = float(sys.argv[2]) if len(sys.argv) > 2 else 50.0
URL = "http://localhost:%d/games/driftwake/index.html?menu&test" % PORT
FLAGS = ["--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-gpu-sandbox",
         "--enable-gpu-rasterization", "--disable-features=CalculateNativeWinOcclusion"]
META = json.loads((HERE / "_wa_heights" / "meta.json").read_text(encoding="utf-8"))

INSTALL = r"""() => {
    const SF = SNOWFLOW, inp = SF.input;
    const pin = (k, v) => Object.defineProperty(inp, k,
        { configurable: true, enumerable: true, get: () => v, set: () => {} });
    pin("locked", true); pin("surf", true); pin("moveZ", 1); pin("moveX", 0);
    pin("lookX", 0); pin("lookY", 0);
    window.__f2 = { resumes: 0 };
    const m = String(SF.character._surfStep).match(/const slopeAssist = [^;]*;/);
    return { realm: SF.combat.encounters.realm, slopeTerm: m ? m[0] : null };
}"""

RIDE = r"""(sec) => {
    const SF = SNOWFLOW, c = SF.character, reg = SF.combat.registry, rig = SF.rig;
    try { SF.combat.encounters._nextSpawnAt = 1e9; } catch (e) {}
    try { if (SF.progression) SF.progression.graceUntil = 1e9; } catch (e) {}
    // qa_ownerrepro.py's start, verbatim
    c.position.set(5, SF.terrain.heightAt(5, 5.5), 5.5);
    if (c.velocity) c.velocity.set(0, 0, 0);
    rig.yaw = Math.PI / 2; rig.pitch = 0.17; c.facing = Math.PI / 2;
    const r0 = Math.hypot(c.position.x, c.position.z);
    return new Promise((res) => {
        let tSim = 0, last = reg.time, frames = 0, rMax = r0, worst = 0, back = 0;
        const track = [], w0 = performance.now();
        let nextS = 0;
        const tick = () => {
            const sh = globalThis.FFG && FFG.shell;
            if (sh && sh.phase === "paused") { window.__f2.resumes++; try { sh.resume(); } catch (e) {} }
            rig.yaw = Math.PI / 2;
            const now = reg.time, d = now - last; last = now;
            const r = Math.hypot(c.position.x, c.position.z);
            if (d > 0) {
                tSim += Math.min(d, 1 / 30); frames++;
                if (r > rMax) rMax = r;
                if (rMax - r > worst) worst = rMax - r;
                if (c.velocity.x < -1e-9) back++;          // heading +X: x-velocity < 0 = backward
                if (tSim >= nextS) { track.push([+tSim.toFixed(1), +r.toFixed(1), +c.speed.toFixed(2)]); nextS += 5; }
            }
            const wall = (performance.now() - w0) / 1000;
            if (tSim >= sec || wall > 2400) {
                return res({ r0: +r0.toFixed(1), rEnd: +r.toFixed(1), rMax: +rMax.toFixed(1),
                    worstDropFromPeak: +worst.toFixed(2), backwardFrames: back,
                    speed: +c.speed.toFixed(2), edge01: +SF.terrain.edge01(c.position.x, c.position.z).toFixed(3),
                    simS: +tSim.toFixed(1), frames, fps: +(frames / Math.max(wall, 1e-3)).toFixed(1),
                    wallS: +wall.toFixed(0), timedOut: wall > 2400, track });
            }
            requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
    });
}"""


def wait_port(port, sec=30):
    t0 = time.time()
    while time.time() - t0 < sec:
        try:
            with socket.create_connection(("127.0.0.1", port), timeout=1):
                return True
        except OSError:
            time.sleep(0.5)
    return False


def main():
    from playwright.sync_api import sync_playwright
    srv = subprocess.Popen([sys.executable, str(HERE / "qa_server.py"), str(PORT)],
                           cwd=str(ROOT), stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    fails = []
    try:
        if not wait_port(PORT):
            print("FAIL server never listened on", PORT)
            return 2
        with sync_playwright() as pw:
            br = pw.chromium.launch(channel="chrome", headless=False, args=FLAGS)
            pg = br.new_page(viewport={"width": 1280, "height": 720})
            errs = []
            pg.on("pageerror", lambda e: errs.append(str(e)))
            t0 = time.time()
            pg.goto(URL, wait_until="domcontentloaded", timeout=900000)
            pg.wait_for_function("() => globalThis.SNOWFLOW && globalThis.FFG", timeout=900000, polling=1000)
            pg.wait_for_timeout(4000)
            # the REAL user path: a real PLAY click (qa_ownerrepro.py's own selector)
            pg.evaluate("""() => {
                const b = [...FFG.shell.ov.querySelectorAll('button')]
                    .find(x => /PLAY|NEW RUN/i.test(x.textContent));
                b.click();
            }""")
            pg.wait_for_function("() => !SNOWFLOW.S.freezeTime", timeout=900000, polling=1000)
            print("BOOT+PLAY %.0f s" % (time.time() - t0), flush=True)
            pg.wait_for_timeout(2500)
            print("INSTALL", json.dumps(pg.evaluate(INSTALL)), flush=True)
            for realm in ("cold", "sand", "ash"):
                if pg.evaluate("SNOWFLOW.combat.encounters.realm") != realm:
                    pg.evaluate("(r) => { SNOWFLOW.enterRealm(r); }", realm)
                pg.wait_for_function(
                    "(w) => Math.abs(SNOWFLOW.terrain.heightAt(0, 0) - w) < 1e-6 && "
                    "SNOWFLOW.combat.encounters.realm === '%s'" % realm,
                    arg=META[realm]["h00"], timeout=900000, polling=500)
                pg.wait_for_timeout(1500)
                ride = pg.evaluate(RIDE, SECS)
                pulled = ride["worstDropFromPeak"] > 1.5
                far = ride["rMax"] >= 450
                ok = (not pulled) and far and not ride["timedOut"]
                print(("PASS " if ok else "FAIL ")
                      + "[%s] rode out to %.0f m in %.1f s of surf, worst drop off peak %.2f m  %s"
                      % (realm, ride["rMax"], ride["simS"], ride["worstDropFromPeak"],
                         json.dumps({k: ride[k] for k in ("r0", "rEnd", "speed", "edge01", "backwardFrames",
                                                          "frames", "fps", "wallS", "timedOut")})), flush=True)
                print("      track [surfS, r, speed]:", json.dumps(ride["track"]), flush=True)
                if not ok:
                    fails.append(realm)
            print("resumes", pg.evaluate("window.__f2.resumes"))
            print("page errors:", errs[:3] if errs else "none")
            if errs:
                fails.append("page errors")
            br.close()
    finally:
        srv.terminate()
    print("\nRESULT:", "OK" if not fails else "FAIL: " + ", ".join(fails))
    return 0 if not fails else 1


if __name__ == "__main__":
    sys.exit(main())
