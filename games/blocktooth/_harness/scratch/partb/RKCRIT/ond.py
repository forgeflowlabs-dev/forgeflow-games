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
from common import FLAGS, INIT_JS, world_to_keys  # noqa: E402
sys.path.insert(0, os.path.join(ROOT, "_harness"))
from playtest import OBS_JS  # noqa: E402
import math
PS = None
sys.path.insert(0, os.path.join(ROOT, "_harness", "portal"))

OUT = os.path.join(HERE, "shots")
_D = os.environ.get("DTAG", "")
CMDS = os.path.join(HERE, "cmds%s.txt" % _D)
RES = os.path.join(HERE, "res%s.log" % _D)


class Client:
    def __init__(self, pw, name, args, w, h):
        self.name = name
        self.console = []
        self.errors = []
        self.browser = pw.chromium.launch(channel="chrome", headless=bool(args.headless), args=FLAGS)
        self.context = self.browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=1)
        self.page = self.context.new_page()
        self.page.set_default_timeout(30_000)
        self.ev = self.page
        self.page.add_init_script(INIT_JS)
        self.page.on("console", lambda m: self.console.append((m.type, "%.1f " % (time.time() % 1000) + m.text[:300])))
        self.page.on("pageerror", lambda e: self.errors.append(str(e)[:400]))

    def screen(self):
        try:
            return self.ev.evaluate("() => (window.__BT__ && window.__BT__.state && window.__BT__.state().screen) || null")
        except Exception:
            return None

    held = None

    def close(self):
        try:
            self.browser.close()
        except Exception:
            pass


STATE_JS = r"""() => { try { const B = window.__BT__; const st = B.state(); let vs = null; try { vs = B.vs.state(); } catch (e) {}
  let on = null; try { on = window.__BTONLINE__ && window.__BTONLINE__.debug(); } catch (e) {}
  return { screen: st.screen, fps: st.fps, vs: vs ? { phase: vs.phase, clock: vs.clock, local: vs.local, view: vs.view, crown: vs.crown, winner: vs.winner, ring: vs.ring,
     seats: vs.seats.map(s => ({ slot: s.slot, titan: s.titan, name: s.name, bot: s.bot, level: s.level, hp: Math.round(100 * s.hp / Math.max(1, s.maxHp)), alive: s.alive, elim: s.eliminated, place: s.place, ko: s.koCount, ev: s.evictions, score: s.score, x: s.x, z: s.z, rail: s.rail })) } : null,
     on: on ? { tick: on.tick, conf: on.confirmed, state: on.state, auth: on.isAuthority, lead: on.lead, rtt: on.rtt, mism: on.mismatches, chk: on.checkpoints, late: on.lateSeen, fin: on.finished, agreed: on.agreed, hash: on.hash, conn: on.connection, catching: on.catchingUp, seat: on.seat, sent: on.sentMsgs, dropped: on.dropped } : null }; } catch (e) { return { err: String(e) }; } }"""


def play(clients, c):
    """drive the named clients with REAL keyboard events for c.secs seconds (WASD toward food, Space hook, Shift dash, 1/2/3 on the card rail)"""
    names = c.get("cs") or []
    secs = float(c.get("secs", 60))
    tag = c.get("tag", "p")
    shot_every = float(c.get("shot_every", 0))
    stop_on_end = bool(c.get("stop_on_end", True))
    log_every = float(c.get("log_every", 10))
    t0 = time.time()
    held = {n: set() for n in names}
    last = {n: {"space": 0, "shift": 0, "shot": t0, "log": 0, "rail": 0} for n in names}
    n_shot = {n: 0 for n in names}
    out = []
    logp = os.path.join(HERE, "play_%s.log" % tag)
    def L(m):
        line = "[%s +%4.0fs] %s" % (time.strftime("%H:%M:%S"), time.time() - t0, m)
        open(logp, "a", encoding="utf-8").write(line + chr(10))
    ended = set()
    while time.time() - t0 < secs and len(ended) < len(names):
        for n in names:
            cl = clients.get(n)
            if cl is None or n in ended:
                continue
            now = time.time()
            try:
                st = cl.ev.evaluate(STATE_JS)
            except Exception as e:
                L("%s: state eval failed %s" % (n, str(e)[:80]))
                ended.add(n)
                continue
            if not isinstance(st, dict) or st.get("err"):
                continue
            vs = st.get("vs") or {}
            scr = st.get("screen")
            if now - last[n]["log"] >= log_every:
                last[n]["log"] = now
                seats = " | ".join("%d:%s%s L%d %d%%%s ko%d ev%d" % (s["slot"], s["titan"][:4], "(b)" if s["bot"] else "", s["level"], s["hp"], " ELIM" if s["elim"] else ("" if s["alive"] else " dead"), s["ko"], s["ev"]) for s in vs.get("seats", []))
                L("%s scr=%s clk=%.1f %s fps=%s on=%s | %s" % (n, scr, vs.get("clock") or 0, vs.get("phase"), st.get("fps"), json.dumps(st.get("on")), seats))
            if scr in ("end",) or (vs and vs.get("winner", -1) is not None and vs.get("winner", -1) >= 0 and scr != "play"):
                if stop_on_end:
                    L("%s reached end screen (scr=%s winner=%s)" % (n, scr, vs.get("winner")))
                    ended.add(n)
                    continue
            if scr != "play" or not vs:
                continue
            me = None
            for s in vs.get("seats", []):
                if s["slot"] == vs.get("local"):
                    me = s
            if me is None:
                continue
            if me["elim"] or not me["alive"]:
                for k in list(held[n]):
                    cl.page.keyboard.up(k)
                held[n] = set()
                continue
            # rail
            if (me.get("rail") or {}).get("open") and now - last[n]["rail"] > 1.2:
                last[n]["rail"] = now
                time.sleep(0.4)
                cl.page.keyboard.press("Digit%d" % (1 + int(now) % 3))
                L("%s rail pick" % n)
            try:
                obs = cl.ev.evaluate(OBS_JS, {"banned": []}) or {}
            except Exception:
                obs = {}
            T = obs.get("t") or {}
            tx, tz = T.get("x"), T.get("z")
            dx = dz = 0.0
            if obs.get("threat"):
                dx, dz = obs["threat"]["dx"], obs["threat"]["dz"]
            elif obs.get("food") and isinstance(tx, (int, float)):
                f = obs["food"]
                dx, dz = f["x"] - tx, f["z"] - tz
            else:
                a = (now - t0) * 0.35
                dx, dz = math.sin(a), math.cos(a)
            bd = obs.get("bounds")
            H = T.get("height") or 1.2
            if bd and isinstance(tx, (int, float)):
                edge = max(4.0, 2 * H)
                if tx < bd["minX"] + edge: dx = abs(dx) + 0.5
                if tx > bd["maxX"] - edge: dx = -abs(dx) - 0.5
                if tz < bd["minZ"] + edge: dz = abs(dz) + 0.5
                if tz > bd["maxZ"] - edge: dz = -abs(dz) - 0.5
            keys = world_to_keys(dx, dz) or ({"KeyW"} if (dx or dz) else set())
            for k in sorted(held[n] - keys): cl.page.keyboard.up(k)
            for k in sorted(keys - held[n]): cl.page.keyboard.down(k)
            held[n] = set(keys)
            if now - last[n]["space"] > 2.2:
                last[n]["space"] = now
                cl.page.keyboard.press("Space")
            if now - last[n]["shift"] > 5.0:
                last[n]["shift"] = now
                cl.page.keyboard.press("Shift")
            if shot_every and now - last[n]["shot"] >= shot_every:
                last[n]["shot"] = now
                n_shot[n] += 1
                try:
                    cl.page.screenshot(path=os.path.join(OUT, "play_%s_%s_%02d.png" % (tag, n, n_shot[n])), timeout=60000)
                except Exception as e:
                    L("shot failed %s" % str(e)[:60])
        time.sleep(0.12)
    for n in names:
        cl = clients.get(n)
        if cl:
            for k in list(held[n]):
                try: cl.page.keyboard.up(k)
                except Exception: pass
    return {"elapsed": round(time.time() - t0, 1), "ended": sorted(ended)}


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
                    r["res"] = cl.ev.evaluate(c["code"])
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
                elif op == "portal":
                    import json as _j, urllib.parse as _up
                    import portalcheck as PC
                    global PS
                    if PS is None:
                        PS = PC.PortalServer().__enter__()
                        PC.PORTAL["origin"] = PS.origin
                    game = c["url"]
                    if game.startswith("?"):
                        game = args.base + game
                    q = {"mode": "signed", "frames": _j.dumps([{"game": game, "user": c.get("user", "u1")}]), "sandbox": PC.read_portal_attrs()[0] or "", "allow": ""}
                    cl.page.goto(PS.origin + PC.PORTAL_PATH + "?" + _up.urlencode(q), wait_until="load", timeout=90000)
                    gnet = _up.urlparse(game).netloc
                    end = time.time() + float(c.get("timeout", 300))
                    fr = None
                    while time.time() < end and fr is None:
                        fr = next((f for f in cl.page.frames if f != cl.page.main_frame and _up.urlparse(f.url).netloc == gnet), None)
                        time.sleep(0.25)
                    cl.ev = fr
                    while time.time() < end:
                        try:
                            if fr.evaluate("() => !!(window.__BT__ && typeof window.__BT__.state === 'function')"):
                                break
                        except Exception:
                            pass
                        time.sleep(0.25)
                    r["res"] = {"screen": cl.screen()}
                elif op == "bridge":
                    r["res"] = cl.page.evaluate("() => window.__BRIDGE ? window.__BRIDGE.log.filter(x => x.dir === 'in' && x.fromGame && x.type !== 'forgeflow:save').map(x => ({ t: Math.round(x.t), type: x.type, msg: x.msg })) : null")
                elif op == "bridgedb":
                    r["res"] = cl.page.evaluate("() => window.__BRIDGE && window.__BRIDGE.db ? JSON.parse(JSON.stringify({ matches: window.__BRIDGE.db.bt_vs_matches, results: window.__BRIDGE.db.bt_vs_results, stats: window.__BRIDGE.db.bt_player_stats, calls: window.__BRIDGE.db.calls })) : null")
                elif op == "bridgereplay":
                    r["res"] = cl.page.evaluate("(a) => { const out = []; for (const x of a) out.push(window.__BRIDGE.db.report(x.uid, x.payload)); return JSON.parse(JSON.stringify(out)); }", c["calls"])
                elif op == "freeze":
                    cl.cdp = cl.page.context.new_cdp_session(cl.page)
                    cl.cdp.send("Page.enable")
                    cl.cdp.send("Page.setWebLifecycleState", {"state": "frozen"})
                elif op == "thaw":
                    cl.cdp.send("Page.setWebLifecycleState", {"state": "active"})
                elif op == "alive":
                    t_a = time.time()
                    try:
                        cl.page.wait_for_function("() => typeof window.__BT__ !== 'undefined'", timeout=int(float(c.get("timeout", 10)) * 1000))
                        r["res"] = "alive after %.1fs" % (time.time() - t_a)
                    except Exception as e:
                        r["res"] = "NOT RESPONDING after %.1fs" % (time.time() - t_a)
                elif op == "closetab":
                    cl.page.close(run_before_unload=False)
                    r["res"] = "tab closed"
                elif op == "play":
                    r["res"] = play(clients, c)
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
