"""Crater Kings UI smoke + screenshot + layout test (real Chromium via Playwright).

Plays menu -> mode select -> garage -> campaign -> settings -> how-to -> online lobby -> solo match
(aim, power, fire, volley, impact) -> pause -> result, at several viewports, screenshotting each screen,
measuring frame times while aiming, and asserting that key HUD/menu elements stay inside the viewport
and do not overlap each other (or the phone touch controls).

Usage:
  python _harness/ui_smoke_test.py --prefix after                # starts its own static server
  python _harness/ui_smoke_test.py --prefix after --base http://127.0.0.1:8811/index.html
      (--base pointing at the room dev server also exercises a real online lobby; with the static
       server the lobby is rendered from a sample lobby state instead, and the report says so)
  --views desktop,portrait,landscape,tablet   --no-perf   --no-shots

Exit code 0 only when every viewport reaches the result screen with zero page/console errors and zero
layout violations. The last line printed is the summary.
"""
import argparse, http.server, json, os, socket, socketserver, sys, threading, time, urllib.request

from playwright.sync_api import sync_playwright

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_OUT = os.path.join(ROOT, "screenshots", "redesign_2026-12")

VIEWS = {
    "desktop": dict(viewport={"width": 1920, "height": 1080}, device_scale_factor=1, is_mobile=False, has_touch=False),
    "portrait": dict(viewport={"width": 390, "height": 844}, device_scale_factor=3, is_mobile=True, has_touch=True),
    "landscape": dict(viewport={"width": 844, "height": 390}, device_scale_factor=3, is_mobile=True, has_touch=True),
    "tablet": dict(viewport={"width": 768, "height": 1024}, device_scale_factor=2, is_mobile=True, has_touch=True),
}

# Elements that must stay inside the viewport and must not overlap one another while aiming.
# Missing selectors are skipped (the pre-redesign UI does not have all of them).
HUD_KEYS = [
    "[data-hud-el='topbar']", "[data-hud-el='turn']", "[data-hud-el='wind']", "[data-hud-el='minimap']",
    "[data-hud-el='dock']", "[data-hud-el='fire']", "[data-hud-el='power']", "[data-hud-el='feed']",
    "[data-hud-el='camtools']", "[data-hud-el='pause']",
]
TOUCH_KEYS = ["#__ffg_touch__ .ffgt-stick", "#__ffg_touch__ .ffgt-btn"]


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


def start_static_server():
    port = free_port()

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **kw):
            super().__init__(*a, directory=ROOT, **kw)

        def end_headers(self):
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def guess_type(self, path):
            return "text/javascript" if path.endswith((".js", ".mjs")) else super().guess_type(path)

        def log_message(self, *a):
            pass

    class S(socketserver.ThreadingMixIn, http.server.HTTPServer):
        daemon_threads = True

    srv = S(("127.0.0.1", port), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, f"http://127.0.0.1:{port}/index.html"


def has_room_server(base):
    try:
        u = base.rsplit("/", 1)[0] + "/health"
        with urllib.request.urlopen(u, timeout=2) as r:
            return b"room-server" in r.read()
    except Exception:
        return False


def wait_js(pg, expr, timeout=40.0):
    t0 = time.time()
    while time.time() - t0 < timeout:
        try:
            v = pg.evaluate(expr)
            if v:
                return v
        except Exception:
            pass
        pg.wait_for_timeout(120)
    return None


RECTS_JS = """(sels) => {
  const out = [];
  for (const sel of sels) {
    document.querySelectorAll(sel).forEach((el, i) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return;
      let r = el.getBoundingClientRect();
      // Content inside a scrolling panel is only what the panel shows: clip to the panel's box.
      for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
        const o = getComputedStyle(p).overflowY;
        if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight + 1) {
          const pr = p.getBoundingClientRect();
          const top = Math.max(r.top, pr.top), bottom = Math.min(r.bottom, pr.bottom);
          r = { left: r.left, top, width: r.width, height: bottom - top };
          break;
        }
      }
      if (r.width < 1 || r.height < 1) return;
      out.push({ sel, i, x: r.left, y: r.top, w: r.width, h: r.height });
    });
  }
  return { rects: out, vw: innerWidth, vh: innerHeight };
}"""

SMALL_TARGETS_JS = """() => {
  const bad = [];
  document.querySelectorAll('#ck-ui-root button, #ck-ui-root [role=button], #ck-ui-root input, #ck-ui-root select').forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || el.disabled) return;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return;
    if (r.width < 43.5 || r.height < 43.5) bad.push((el.id || el.dataset.action || el.textContent.trim().slice(0, 24)) + ` ${Math.round(r.width)}x${Math.round(r.height)}`);
  });
  return bad;
}"""

OVERFLOW_JS = """() => {
  // Any visible text-bearing element of the UI root that leaves the viewport horizontally (clipping).
  const bad = [];
  const vw = innerWidth;
  document.querySelectorAll('#ck-ui-root *').forEach((el) => {
    if (!el.childElementCount && el.textContent.trim()) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return;
      let p = el, scrollParent = false;
      while (p && p !== document.body) { const o = getComputedStyle(p).overflowY; if ((o === 'auto' || o === 'scroll') && p.scrollHeight > p.clientHeight) { scrollParent = true; break; } p = p.parentElement; }
      const r = el.getBoundingClientRect();
      if (r.width < 1) return;
      if (r.left < -1 || r.right > vw + 1) bad.push(el.textContent.trim().slice(0, 30) + ` [${Math.round(r.left)}..${Math.round(r.right)}]`);
    }
  });
  return bad.slice(0, 12);
}"""


def overlaps(a, b, pad=0):
    return not (a["x"] + a["w"] <= b["x"] + pad or b["x"] + b["w"] <= a["x"] + pad or a["y"] + a["h"] <= b["y"] + pad or b["y"] + b["h"] <= a["y"] + pad)


def layout_check(pg, keys, label, touch=False):
    data = pg.evaluate(RECTS_JS, keys + (TOUCH_KEYS if touch else []))
    rects, vw, vh = data["rects"], data["vw"], data["vh"]
    issues = []
    for r in rects:
        if r["x"] < -0.5 or r["y"] < -0.5 or r["x"] + r["w"] > vw + 0.5 or r["y"] + r["h"] > vh + 0.5:
            issues.append(f"{label}: {r['sel']}#{r['i']} outside viewport ({r['x']:.0f},{r['y']:.0f},{r['w']:.0f}x{r['h']:.0f} in {vw}x{vh})")
    for i in range(len(rects)):
        for j in range(i + 1, len(rects)):
            a, b = rects[i], rects[j]
            if a["sel"] == b["sel"]:
                continue
            if a["sel"].startswith("#__ffg") and b["sel"].startswith("#__ffg"):
                continue
            if overlaps(a, b, pad=0.5):
                issues.append(f"{label}: {a['sel']}#{a['i']} overlaps {b['sel']}#{b['i']}")
    return issues, rects


def own_tank_check(pg, label):
    """The player's own tank (screen projection) must not sit under the dock / fire / power controls."""
    res = pg.evaluate("""() => {
      const a = window.__CK__.app; const st = window.__CK__.getState();
      const me = st.sim && st.sim.tanks[st.mySeat]; if (!me) return null;
      const lo = a.worldView.worldToScreen(me.x, me.y + 0.4, me.z || 0);
      const hi = a.worldView.worldToScreen(me.x, me.y + 2.6, me.z || 0);
      const els = [...document.querySelectorAll("[data-hud-el='dock'],[data-hud-el='fire'],[data-hud-el='power'],#__ffg_touch__ .ffgt-btn,#__ffg_touch__ .ffgt-stick,.ck-dock-stack .ck-hud-bottom")]
        .filter((e) => getComputedStyle(e).display !== 'none').map((e) => { const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, c: e.className || e.dataset.hudEl }; });
      return { lo, hi, els };
    }""")
    if not res or not res["lo"]["visible"]:
        return []
    tank = {"x": min(res["lo"]["x"], res["hi"]["x"]) - 18, "y": res["hi"]["y"], "w": abs(res["lo"]["x"] - res["hi"]["x"]) + 36, "h": max(8, res["lo"]["y"] - res["hi"]["y"])}
    return [f"{label}: own tank at ({tank['x']:.0f},{tank['y']:.0f}) is covered by {e['c']}" for e in res["els"] if overlaps(tank, e)]


def measure_frames(pg, seconds=8.0):
    return pg.evaluate("""(ms) => new Promise((res) => {
      const d = []; let last = performance.now(); const t0 = last;
      function f(now) { d.push(now - last); last = now; if (now - t0 < ms) requestAnimationFrame(f); else {
        d.shift(); d.sort((a, b) => a - b); const q = (p) => d[Math.min(d.length - 1, Math.floor(d.length * p))];
        res({ n: d.length, mean: d.reduce((a, b) => a + b, 0) / d.length, p50: q(0.5), p95: q(0.95), p99: q(0.99) }); } }
      requestAnimationFrame(f);
    })""", seconds * 1000)


def measure_perf(pg):
    """rAF gaps (vsync-capped in headless Chrome) plus, with ?prof=1, the frame's own CPU and GPU milliseconds."""
    pg.evaluate("() => { window.__CK__.resetPerf(); const p = window.__CK__.app.worldView.prof; if (p && p.enabled) p.reset(); }")
    res = measure_frames(pg, 8.0)
    res["engine"] = pg.evaluate("() => window.__CK__.getPerf()")
    res["prof"] = pg.evaluate("""() => {
      const p = window.__CK__.app.worldView.prof; if (!p || !p.enabled) return null;
      const d = p.dump(); const cols = d.seriesCols; const ci = cols.indexOf('cpu'), gi = cols.indexOf('gpu'), di = cols.indexOf('draws');
      const q = (arr, f) => { const s = arr.filter((v) => v >= 0).sort((a, b) => a - b); return s.length ? +s[Math.min(s.length - 1, Math.floor(s.length * f))].toFixed(2) : null; };
      const cpu = d.series.map((r) => r[ci]), gpu = d.series.map((r) => r[gi]), dr = d.series.map((r) => r[di]);
      return { frames: d.frames, cpuP50: q(cpu, 0.5), cpuP95: q(cpu, 0.95), gpuP50: q(gpu, 0.5), gpuP95: q(gpu, 0.95), drawsP50: q(dr, 0.5) };
    }""")
    return res


# Forces the canyon storm to its top stage (sand/snow/ash weather + HUD storm meter; no ring) for a visual + cost check.
STORM_MOCK_JS = """() => {
  const a = window.__CK__.app;
  const info = { active: true, phase: 'storm', stage: 8, startsAfter: 8, unit: 'round', dmgPct: 30, nextDmgPct: 40, shellBoostPct: 50,
                 zoneRadius: 45, zoneCenter: [0, 0], message: 'The canyon is closing in' };
  a.worldView.setStormPressure && a.worldView.setStormPressure(info);
  a.ui.setPressureState && a.ui.setPressureState(info);
  a.ui.showPressureBanner && a.ui.showPressureBanner(info);
}"""


SAMPLE_LOBBY_JS = """() => {
  const ui = window.__CK__.app.ui;
  ui.showRoomLobby({ roomCode: 'K7QX', hostPeerId: 'p1', arenaId: 'redrock_rift', modeId: 'team_2v2', friendlyFire: false,
    availableModes: ['team_2v2', 'ffa'], notice: '',
    seats: [ { peerId: 'p1', name: 'Ava', kind: 'human', team: 0, ready: true, connected: true },
             { peerId: 'p2', name: 'Marco', kind: 'human', team: 1, ready: true, connected: true },
             { peerId: null, name: 'Rook', kind: 'bot', team: 0, difficulty: 'normal' },
             { peerId: 'p4', name: 'Jun', kind: 'human', team: 1, ready: false, connected: true } ] }, 'p1');
  return true;
}"""


def run_view(p, name, base, out, prefix, shots, perf, room, storm_mock=False, arena=""):
    opts = VIEWS[name]
    br = p.chromium.launch(headless=True, args=["--use-gl=angle", "--ignore-gpu-blocklist", "--autoplay-policy=no-user-gesture-required",
                                                "--disable-background-timer-throttling", "--disable-renderer-backgrounding"])
    ctx = br.new_context(**opts)
    ctx.add_init_script("try{localStorage.setItem('crater_kings_settings_v4', JSON.stringify({quality:'med'}))}catch(e){}")
    pg = ctx.new_page()
    errors, issues, notes = [], [], []
    pg.on("pageerror", lambda e: errors.append("PAGEERROR " + str(e)))
    pg.on("console", lambda m: errors.append("CONSOLE " + m.text) if m.type == "error" else None)
    touch = opts["has_touch"]

    def shot(tag):
        if shots:
            # 90 s: on a shared machine other headless runs can starve the GPU process for tens of seconds.
            pg.screenshot(path=os.path.join(out, f"{prefix}_{name}_{tag}.png"), timeout=90000)

    def scr():
        return pg.evaluate("() => window.__CK__ && window.__CK__.getState().screen")

    pg.goto(base, wait_until="domcontentloaded", timeout=60000)
    assert wait_js(pg, "() => window.__CK__ && window.__CK__.getState().screen === 'menu'", 60), f"{name}: menu did not boot"
    pg.wait_for_timeout(900)
    shot("01_menu")
    issues += layout_check(pg, ["[data-menu-el]"], f"{name}/menu")[0]
    small = pg.evaluate(SMALL_TARGETS_JS) if touch else []
    if small:
        issues.append(f"{name}/menu: touch targets under 44px: {small[:8]}")
    ov = pg.evaluate(OVERFLOW_JS)
    if ov:
        issues.append(f"{name}/menu: text outside viewport: {ov}")

    # Mode select (new screen; absent before the redesign)
    if pg.evaluate("() => !!document.querySelector('[data-action=\"open-play\"]')"):
        pg.click("[data-action='open-play']")
        assert wait_js(pg, "() => window.__CK__.getState().screen === 'play'", 10), f"{name}: mode select did not open"
        pg.wait_for_timeout(350)
        shot("02_modes")
        issues += layout_check(pg, ["[data-menu-el]"], f"{name}/modes")[0]
        if touch:
            small = pg.evaluate(SMALL_TARGETS_JS)
            if small:
                issues.append(f"{name}/modes: touch targets under 44px: {small[:8]}")
        pg.evaluate("() => window.__CK__.app.ui.cb.onBackToMenu()")
        wait_js(pg, "() => window.__CK__.getState().screen === 'menu'", 10)
    else:
        notes.append("no separate mode-select screen (modes live on the main menu)")

    pg.evaluate("() => window.__CK__.openArmory()")
    assert wait_js(pg, "() => window.__CK__.getState().screen === 'armory'", 20), f"{name}: garage did not open"
    pg.wait_for_timeout(700)
    shot("03_garage")
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/garage: touch targets under 44px: {small[:8]}")
    pg.evaluate("() => window.__CK__.openCampaign()")
    assert wait_js(pg, "() => window.__CK__.getState().screen === 'campaign'", 20), f"{name}: campaign did not open"
    pg.wait_for_timeout(700)
    shot("04_campaign")
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/campaign: touch targets under 44px: {small[:8]}")
    pg.evaluate("() => { const a = window.__CK__.app; a.ui.screenBefore = 'menu'; a.ui.showSettings(a.settings); }")
    pg.wait_for_timeout(300)
    shot("05_settings")
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/settings: touch targets under 44px: {small[:8]}")
    pg.evaluate("() => { const a = window.__CK__.app; a.ui.screenBefore = 'menu'; a.ui.showHowToPlay(); }")
    pg.wait_for_timeout(300)
    shot("06_howto")
    pg.evaluate("() => window.__CK__.app.ui.cb.onBackToMenu()")
    wait_js(pg, "() => window.__CK__.getState().screen === 'menu'", 10)

    # Online lobby
    lobby_ok = False
    if room:
        pg.evaluate("() => window.__CK__.app.ui.cb.onCreateRoom('Ava')")
        lobby_ok = bool(wait_js(pg, "() => window.__CK__.getState().screen === 'lobby' && window.__CK__.getState().roomCode", 20))
        if lobby_ok:
            if pg.evaluate("() => !!document.querySelector('#ck-lob-addbot')"):
                pg.click("#ck-lob-addbot")
                pg.wait_for_timeout(600)
            notes.append("lobby: real room on the local room server")
        else:
            notes.append("lobby: real room did not open; used the sample lobby")
    if not lobby_ok:
        pg.evaluate(SAMPLE_LOBBY_JS)
        notes.append("lobby: rendered from a sample lobby state (no room server)")
    pg.wait_for_timeout(400)
    shot("07_lobby")
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/lobby: touch targets under 44px: {small[:8]}")
    lob_text = pg.evaluate("() => document.getElementById('ck-ui-root').innerText")
    for bad in ("BOT", "Bot", " AI ", "COMPUTER", "Computer", "CPU"):
        if bad in lob_text:
            issues.append(f"{name}/lobby: player-visible text contains '{bad.strip()}'")
    pg.evaluate("() => window.__CK__.app.ui.cb.onLeaveRoom()")
    wait_js(pg, "() => window.__CK__.getState().screen === 'menu'", 15)
    pg.wait_for_timeout(500)

    # Solo match
    pg.evaluate("(ar) => window.__CK__.startSolo({ playerName: 'Ava', difficulty: 'normal', arenaId: ar, modeId: 'solo' })", arena or "redrock_rift")
    turn_cond = "(() => { const s = window.__CK__.getState(); return s.screen === 'playing' && s.sim && s.sim.phase === 'planning' && s.sim.actingSeats.includes(s.mySeat) && !s.playingVolley; })()"
    my_turn = "() => " + turn_cond
    assert wait_js(pg, my_turn, 60), f"{name}: never reached the player's turn"
    pg.wait_for_timeout(1400)
    pg.evaluate("() => window.__CK__.setDraft({ pitchDeg: 38, powerPct: 72 })")
    pg.wait_for_timeout(400)
    shot("08_hud_aim")
    li, _ = layout_check(pg, HUD_KEYS, f"{name}/hud", touch)
    issues += li
    issues += own_tank_check(pg, f"{name}/hud")
    ov = pg.evaluate(OVERFLOW_JS)
    if ov:
        issues.append(f"{name}/hud: text outside viewport: {ov}")
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/hud: touch targets under 44px: {small[:8]}")
    perf_res = None
    if perf:
        perf_res = measure_perf(pg)
        if storm_mock:
            # Same aiming scene with the canyon storm forced to its top stage (visual cost check).
            pg.evaluate(STORM_MOCK_JS)
            pg.wait_for_timeout(2500)
            shot("08b_hud_storm")
            perf_res["storm"] = measure_perf(pg)
            pg.evaluate("() => { const a = window.__CK__.app; a.worldView.setStormPressure && a.worldView.setStormPressure(null); a.ui.setPressureState && a.ui.setPressureState(null); }")

    pg.evaluate("() => window.__CK__.lockIn()")
    pg.wait_for_timeout(900)
    shot("09_volley")
    pg.wait_for_timeout(1500)
    shot("10_impact")
    assert wait_js(pg, "() => " + turn_cond + " || window.__CK__.getState().screen === 'ended'", 90), f"{name}: volley never finished"
    if pg.evaluate("() => window.__CK__.getState().screen") == "playing":
        pg.wait_for_timeout(600)
        shot("11_hud_turn2")
        pg.evaluate("() => window.__CK__.app.pause()")
        pg.wait_for_timeout(300)
        shot("12_pause")
        pg.evaluate("() => window.__CK__.app.resume()")
        wait_js(pg, my_turn, 20)
        # Finish the match: leave the rival on its last hit point and finish it with this volley.
        pg.evaluate("""() => { const a = window.__CK__.app; const t = a.sim.tanks.find((x) => x.seat !== a.mySeat && x.alive);
                        t.hp = 0; t.alive = false; }""")
        pg.evaluate("() => window.__CK__.lockIn()")
    assert wait_js(pg, "() => window.__CK__.getState().screen === 'ended'", 90), f"{name}: no result screen"
    pg.wait_for_timeout(900)
    shot("13_result")
    issues += layout_check(pg, ["[data-result-el]"], f"{name}/result")[0]
    if touch:
        small = pg.evaluate(SMALL_TARGETS_JS)
        if small:
            issues.append(f"{name}/result: touch targets under 44px: {small[:8]}")
    all_text = pg.evaluate("() => document.body.innerText")
    for bad in ("forgeflowgames.com",):
        if bad in all_text:
            issues.append(f"{name}: page text contains {bad}")
    br.close()
    return errors, issues, notes, perf_res


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--prefix", default="after")
    ap.add_argument("--base", default="")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--views", default="desktop,portrait,landscape,tablet")
    ap.add_argument("--no-perf", action="store_true")
    ap.add_argument("--storm", action="store_true", help="also measure + screenshot with the canyon storm forced to max stage")
    ap.add_argument("--arena", default="", help="arena id for the solo match (e.g. frostbite_pass)")
    ap.add_argument("--no-shots", action="store_true")
    ap.add_argument("--json", default="")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    srv = None
    base = a.base
    if not base:
        srv, base = start_static_server()
    room = has_room_server(base)
    total_err, total_issues, results = 0, 0, {}
    with sync_playwright() as p:
        for v in a.views.split(","):
            v = v.strip()
            try:
                errors, issues, notes, perf = run_view(p, v, base, a.out, a.prefix, not a.no_shots, not a.no_perf and v in ("desktop", "portrait"), room, a.storm, a.arena)
            except AssertionError as e:
                errors, issues, notes, perf = [f"FLOW {e}"], [], [], None
            total_err += len(errors)
            total_issues += len(issues)
            results[v] = {"errors": errors, "issues": issues, "notes": notes, "perf": perf}
            status = "PASS" if not errors and not issues else "FAIL"
            print(f"{status}  {v}: {len(errors)} console/page errors, {len(issues)} layout issues")
            for e in errors[:10]:
                print("   error:", e[:300])
            for i in issues[:25]:
                print("   layout:", i)
            for n in notes:
                print("   note:", n)
            if perf:
                eng = perf.get("engine") or {}
                for tag, pf in (("frames", perf), ("storm ", perf.get("storm"))):
                    if not pf:
                        continue
                    eng = pf.get("engine") or {}
                    pr = pf.get("prof") or {}
                    print(f"   {tag}: n={pf['n']} rAF p50={pf['p50']:.2f} p95={pf['p95']:.2f} p99={pf['p99']:.2f}ms | frame CPU p50={pr.get('cpuP50')} p95={pr.get('cpuP95')}ms GPU p50={pr.get('gpuP50')} p95={pr.get('gpuP95')}ms | quality={eng.get('quality')} dpr={eng.get('dpr')} draws={eng.get('drawCalls')}")
    if a.json:
        with open(a.json, "w", encoding="utf-8") as f:
            json.dump(results, f, indent=1)
    if srv:
        srv.shutdown()
    print(f"SUMMARY  views={len(results)}  errors={total_err}  layout_issues={total_issues}  -> {'ALL UI SMOKE CHECKS PASSED' if total_err == 0 and total_issues == 0 else 'UI SMOKE CHECKS FAILED'}")
    sys.exit(0 if total_err == 0 and total_issues == 0 else 1)


if __name__ == "__main__":
    main()
