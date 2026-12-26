# -*- coding: utf-8 -*-
"""
f2_slope_live.py -- lane F2: the surf slope sign, measured in the LIVE game.

    python _harness/f2_slope_live.py [PORT]        (default 8942)

Serves the repo with _harness/qa_server.py (threaded, backlog 256), boots
index.html?autoplay&test in Chrome (the qa_clippitch.py Playwright pattern),
and for each realm (SNOWFLOW.enterRealm, the game's own realm path; the bake is
confirmed landed when live heightAt(0,0) equals the exported mirror's h00):

  * re-measures, with the LIVE terrain.heightAt, the per-metre grade of the
    three 30 m test lines that f2_slope_node.mjs picked deterministically
    (SITES below are its SITEJSON output): DOWN = top of a falling line heading
    down it, UP = the bottom of the SAME line heading up it, FLAT = the flattest
    line near spawn;
  * rides each from REST (surf blend from 0) and at top speed (13.65 m/s along
    the heading) for 2.0 s of CONTROLLER time (sum of min(dt, 1/30) -- the
    controller's own clamp -- over registry-clock frames), recording speed;
  * rides from rest off the SAND spawn shrine (5, 5.5) at 8 headings for 3 s.

SCRIPTED SHORTCUTS (reported): input.locked / surf / moveZ / moveX / lookX /
lookY are PINNED on SNOWFLOW.input (surf + W held, no mouse); the heading is
held by writing rig.yaw each frame (steer term exactly 0); the rider is
teleported onto each start; ambient spawns are pushed out (_nextSpawnAt = 1e9);
a shell pause the probe did not ask for is undone with FFG.shell.resume() and
counted. Frame rate is reported with every row.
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
URL = "http://localhost:%d/games/driftwake/index.html?autoplay&test" % PORT
FLAGS = ["--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-gpu-sandbox",
         "--enable-gpu-rasterization", "--disable-features=CalculateNativeWinOcclusion"]
META = json.loads((HERE / "_wa_heights" / "meta.json").read_text(encoding="utf-8"))

# f2_slope_node.mjs SITEJSON (deterministic search on the exported mirror).
SITES = {
    "cold": {"down": [-16.21320343559643, -15.713203435596423, 2.6179938779914944],
             "up": [-1.2132034355964318, 10.267558677936737, 5.759586531581288],
             "flat": [-14.696155060244159, 8.972963553338614, 2.6179938779914944]},
    "sand": {"down": [-16.130913087034966, 50.8153893518325, 1.3089969389957472],
             "up": [12.846861701637085, 43.05081799875688, 4.4505895925855405],
             "flat": [-158.8304088577984, -109.21528727020916, 0.5235987755982988]},
    "ash": {"down": [-178.52590699492296, 54.67561856947899, 3.141592653589793],
            "up": [-178.52590699492296, 84.67561856947898, 6.283185307179586],
            "flat": [-36.675562640063276, -230.85386072292994, 6.021385919380437]},
}

INSTALL = r"""() => {
    const SF = SNOWFLOW, inp = SF.input;
    const pin = (k, v) => Object.defineProperty(inp, k,
        { configurable: true, enumerable: true, get: () => v, set: () => {} });
    pin("locked", true); pin("surf", true); pin("moveZ", 1); pin("moveX", 0);
    pin("lookX", 0); pin("lookY", 0); pin("jumpPressed", false); pin("jump", false);
    window.__f2 = { resumes: 0 };
    // which slope term the LIVE page is running (source of the loaded method)
    const src = String(SF.character._surfStep);
    const m = src.match(/const slopeAssist = [^;]*;/);
    return { pinned: true, realm: SF.combat.encounters.realm, slopeTerm: m ? m[0] : null };
}"""

GRADES = r"""(a) => {
    const T = SNOWFLOW.terrain, [x, z, yaw] = a, fx = Math.sin(yaw), fz = -Math.cos(yaw);
    let hp = T.heightAt(x, z), mn = 1e9, mx = -1e9, s = 0;
    for (let i = 1; i <= 30; i++) {
        const h = T.heightAt(x + fx * i, z + fz * i), g = h - hp; hp = h;
        if (g < mn) mn = g; if (g > mx) mx = g; s += g;
    }
    const r = (v) => Math.round(v * 1000) / 1000;
    return { min: r(mn), max: r(mx), mean: r(s / 30) };
}"""

RIDE = r"""(a) => {
    const SF = SNOWFLOW, c = SF.character, reg = SF.combat.registry, rig = SF.rig;
    const [x, z, yaw, v0, sec] = a;
    const fx = Math.sin(yaw), fz = -Math.cos(yaw);
    try { SF.combat.encounters._nextSpawnAt = 1e9; } catch (e) {}
    try { if (SF.progression) SF.progression.graceUntil = 1e9; } catch (e) {}
    c.position.set(x, SF.terrain.heightAt(x, z), z);
    c.facing = yaw; rig.yaw = yaw;
    if (v0 > 0) { c.surf = 1; c.velocity.set(fx * v0, 0, fz * v0); }
    else { c.surf = 0; c.velocity.set(0, 0, 0); }
    const h0 = SF.terrain.heightAt(x, z);
    return new Promise((res) => {
        let tSim = 0, last = reg.time, sum = 0, frames = 0, next = 0.5, back = 0;
        const at = {}, w0 = performance.now();
        const tick = () => {
            const sh = globalThis.FFG && FFG.shell;
            if (sh && sh.phase === "paused") { window.__f2.resumes++; try { sh.resume(); } catch (e) {} }
            rig.yaw = yaw;
            const now = reg.time, d = now - last; last = now;
            if (d > 0) {
                const h = Math.min(d, 1 / 30);
                tSim += h; sum += c.speed * h; frames++;
                if (c.velocity.x * fx + c.velocity.z * fz < -1e-9) back++;
                while (tSim >= next - 1e-9 && next <= sec + 1e-9) { at[next.toFixed(1)] = +c.speed.toFixed(2); next += 0.5; }
            }
            const wall = (performance.now() - w0) / 1000;
            if (tSim >= sec - 1e-9 || wall > 600) {
                const along = (c.position.x - x) * fx + (c.position.z - z) * fz;
                return res({ speedAt: at, meanSpeed: +(sum / Math.max(tSim, 1e-9)).toFixed(3),
                    finalSpeed: +c.speed.toFixed(3), alongM: +along.toFixed(2),
                    dH: +(SF.terrain.heightAt(c.position.x, c.position.z) - h0).toFixed(2),
                    backwardFrames: back, simS: +tSim.toFixed(2), frames,
                    fps: +(frames / Math.max(wall, 1e-3)).toFixed(1), wallS: +wall.toFixed(1),
                    timedOut: wall > 600, surf: +c.surf.toFixed(2) });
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
    out = {}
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
            pg.wait_for_function("() => globalThis.SNOWFLOW && !SNOWFLOW.S.freezeTime",
                                 timeout=900000, polling=1000)
            print("BOOT %.0f s" % (time.time() - t0))
            pg.wait_for_timeout(3000)
            print("INSTALL", json.dumps(pg.evaluate(INSTALL)))
            for realm in ("cold", "sand", "ash"):
                cur = pg.evaluate("SNOWFLOW.combat.encounters.realm")
                if cur != realm:
                    pg.evaluate("(r) => { SNOWFLOW.enterRealm(r); }", realm)
                want = META[realm]["h00"]
                pg.wait_for_function(
                    "(w) => Math.abs(SNOWFLOW.terrain.heightAt(0, 0) - w) < 1e-6 && "
                    "SNOWFLOW.combat.encounters.realm === '%s'" % realm,
                    arg=want, timeout=900000, polling=500)
                pg.wait_for_timeout(1500)
                h00 = pg.evaluate("SNOWFLOW.terrain.heightAt(0, 0)")
                print("REALM %s live heightAt(0,0)=%r mirror h00=%r" % (realm, h00, want))
                rows = {}
                for name in ("down", "flat", "up"):
                    s = SITES[realm][name]
                    g = pg.evaluate(GRADES, s)
                    rest = pg.evaluate(RIDE, [s[0], s[1], s[2], 0, 2.0])
                    top = pg.evaluate(RIDE, [s[0], s[1], s[2], 13.65, 2.0])
                    rows[name] = {"grade30m": g, "fromRest": rest, "atTop": top}
                    print("LIVE %s %s grade30m %s" % (realm, name, json.dumps(g)))
                    print("LIVE %s %s fromRest %s" % (realm, name, json.dumps(rest)))
                    print("LIVE %s %s atTop13.65 %s" % (realm, name, json.dumps(top)))
                m = {k: rows[k]["fromRest"]["meanSpeed"] for k in rows}
                ft = {k: rows[k]["atTop"]["finalSpeed"] for k in rows}
                print("LIVE ORDER %s fromRest mean2s down=%s flat=%s up=%s -> %s | atTop final2s down=%s flat=%s up=%s"
                      % (realm, m["down"], m["flat"], m["up"],
                         "down>flat>up" if m["down"] > m["flat"] > m["up"] else
                         ("INVERTED up>flat>down" if m["up"] > m["flat"] > m["down"] else "MIXED"),
                         ft["down"], ft["flat"], ft["up"]))
                if realm == "sand":
                    spawn = []
                    for k in range(8):
                        yaw = k / 8 * 6.283185307179586
                        r = pg.evaluate(RIDE, [5.0, 5.5, yaw, 0, 3.0])
                        g = pg.evaluate(GRADES, [5.0, 5.5, yaw])
                        spawn.append({"yawDeg": k * 45, "grade30m": g["mean"], "alongM": r["alongM"],
                                      "finalSpeed": r["finalSpeed"], "backwardFrames": r["backwardFrames"],
                                      "fps": r["fps"]})
                    print("LIVE SAND SPAWN from rest 3 s: %s" % json.dumps(spawn))
                    print("LIVE SAND SPAWN min alongM %.2f" % min(x["alongM"] for x in spawn))
                    rows["spawn"] = spawn
                out[realm] = rows
            print("resumes", pg.evaluate("window.__f2.resumes"))
            print("page errors:", errs[:3] if errs else "none")
            br.close()
    finally:
        srv.terminate()
    return 0


if __name__ == "__main__":
    sys.exit(main())
