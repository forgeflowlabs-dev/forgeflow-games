"""Crater Kings LIVE battle + matchmaking browser smoke test (real headless Chromium via Playwright).

Per viewport:
  1. main menu shows the Live battle button (layout check, 44 px touch targets on phones)
  2. matchmaking: the "Finding opponents" screen appears (timer runs, a tip shows, no invented numbers, no wording
     about what kind of player the opponent is), Cancel returns to the menu; a second search ends in a Live match
     (desktop + portrait wait the full seeded time; landscape cancels, then starts through the test hook)
  3. first-time hint overlay, then the countdown; the player drives (keys on desktop, the stick on phones)
  4. fires: a shell is launched, the selected shell's reload ring and seconds-left label show the reload
  5. HUD layout: in the viewport, no overlaps (and the phone controls do not cover each other)
  6. the match is run to its end (sim fast-forward; storm included) and the results screen shows
  7. rematch goes through the short 2-4 s wait into a new match; then back to the menu
  8. Quick battle also opens the matchmaking screen and can be cancelled (desktop)
  Zero page errors / console errors allowed.

Usage:  python _harness/live_smoke_test.py [--views desktop,portrait,landscape] [--no-shots] [--base URL]
The last line printed is the summary; exit code 0 only when every view passes.
"""
import argparse, os, re, sys, time

from playwright.sync_api import sync_playwright

sys.path.insert(0, os.path.dirname(__file__))
from ui_smoke_test import VIEWS, ROOT, start_static_server, wait_js, layout_check, SMALL_TARGETS_JS, OVERFLOW_JS  # noqa: E402

try:
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")
except Exception:
    pass

DEFAULT_OUT = os.path.join(ROOT, "screenshots", "live_2026-12")
LIVE_HUD_KEYS = [
    "[data-live-el='top']", "[data-live-el='pause']", "[data-live-el='wind']", "[data-live-el='dock']",
    "[data-live-el='stick']", "[data-live-el='fire']", "[data-live-el='arc']", "#ck-hud-feed",
    "#__ff_controls__",  # the portal's own fullscreen / sound / pause strip
]
BANNED_WORDS = re.compile(r"\b(bot|bots|ai|a\.i\.|cpu|computer|human|humans|real player|real players)\b", re.I)
INVENTED_NUMBERS = re.compile(r"(players? online|in queue|queue position|searching \d|\d[\d,]{2,} (players|people|commanders))", re.I)  # "2 players, 1 screen" (Pass & play) is a fact, not a count


def run_view(p, name, base, out, shots, full_wait):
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
            pg.screenshot(path=os.path.join(out, f"live_{name}_{tag}.png"), timeout=90000)

    def screen():
        return pg.evaluate("() => window.__CK__ && window.__CK__.app.ui.screen")

    def text_checks(label):
        txt = pg.evaluate("() => document.getElementById('ck-ui-root').innerText")
        m = BANNED_WORDS.search(txt)
        if m:
            issues.append(f"{label}: player-visible text contains '{m.group(0)}'")
        m = INVENTED_NUMBERS.search(txt)
        if m:
            issues.append(f"{label}: player-visible text shows an invented number '{m.group(0)}'")
        ov = pg.evaluate(OVERFLOW_JS)
        if ov:
            issues.append(f"{label}: text outside viewport: {ov}")
        if touch:
            small = pg.evaluate(SMALL_TARGETS_JS)
            if small:
                issues.append(f"{label}: touch targets under 44px: {small[:8]}")

    pg.goto(base, wait_until="domcontentloaded", timeout=60000)
    assert wait_js(pg, "() => window.__CK__ && window.__CK__.getState().screen === 'menu'", 60), f"{name}: menu did not boot"
    pg.wait_for_timeout(800)

    # 1. Menu
    assert pg.evaluate("() => !!document.querySelector('[data-action=\"start-live\"]')"), f"{name}: no Live battle button on the main menu"
    shot("01_menu")
    issues += layout_check(pg, ["[data-menu-el]"], f"{name}/menu")[0]
    text_checks(f"{name}/menu")

    # 2. Matchmaking: appear + cancel
    pg.click("[data-action='start-live']")
    assert wait_js(pg, "() => window.__CK__.app.ui.screen === 'matchmaking'", 10), f"{name}: matchmaking screen did not appear"
    c0 = pg.evaluate("() => document.querySelector('[data-mm-el=clock]').textContent")
    pg.wait_for_timeout(2300)
    c1 = pg.evaluate("() => document.querySelector('[data-mm-el=clock]').textContent")
    if c0 == c1:
        issues.append(f"{name}/matchmaking: elapsed timer did not advance ({c0!r} -> {c1!r})")
    if not pg.evaluate("() => (document.querySelector('[data-mm-el=tiptext]')?.textContent || '').length > 20"):
        issues.append(f"{name}/matchmaking: no gameplay tip shown")
    shot("02_matchmaking")
    issues += layout_check(pg, ["[data-mm-el]"], f"{name}/matchmaking")[0]
    text_checks(f"{name}/matchmaking")
    pg.click("#ck-mm-cancel")
    if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'menu' && window.__CK__.app.sessionKind === 'none'", 10):
        issues.append(f"{name}/matchmaking: Cancel did not return to the menu")
    pg.wait_for_timeout(400)

    # 2b. Search again, this time to a match
    pg.click("[data-action='start-live']")
    assert wait_js(pg, "() => window.__CK__.app.ui.screen === 'matchmaking'", 10), f"{name}: matchmaking did not reopen"
    if full_wait:
        t0 = time.time()
        found = wait_js(pg, "() => !document.querySelector('[data-mm-el=found]')?.hidden", 30)
        waited = time.time() - t0
        if not found:
            issues.append(f"{name}/matchmaking: no opponent found within 30 s")
        else:
            notes.append(f"matchmaking wait {waited:.1f} s before 'Opponent found'")
            if waited < 5.5:
                issues.append(f"{name}/matchmaking: wait too short ({waited:.1f} s)")
            pg.wait_for_timeout(300)
            shot("03_found")
            text_checks(f"{name}/found")
        ok = wait_js(pg, "() => window.__CK__.app.sessionKind === 'live' && window.__CK__.live()", 20)
        assert ok, f"{name}: matchmaking never ended in a Live match"
    else:
        pg.click("#ck-mm-cancel")
        wait_js(pg, "() => window.__CK__.app.ui.screen === 'menu'", 10)
        pg.evaluate("() => window.__CK__.startLive({ playerName: 'Ava', difficulty: 'normal', arenaId: 'frostbite_pass', modeId: 'live_2v2' })")
        assert wait_js(pg, "() => window.__CK__.app.sessionKind === 'live' && window.__CK__.live()", 30), f"{name}: Live match did not start"
        notes.append(f"{name}: Live started through the test hook after a cancelled search (2v2, Frostbite Pass)")

    # 3. Hint overlay, countdown
    assert wait_js(pg, "() => window.__CK__.app.ui.screen === 'live'", 30), f"{name}: Live HUD did not mount"
    if pg.evaluate("() => !!document.querySelector('.ck-live-hint')"):
        pg.wait_for_timeout(300)
        shot("04_hint")
        text_checks(f"{name}/hint")
        pg.click("[data-live-el='hintok']")
    else:
        issues.append(f"{name}/live: first-time hint did not show")
    assert wait_js(pg, "() => window.__CK__.live().phase === 'live'", 15), f"{name}: countdown never ended"
    pg.wait_for_timeout(300)

    # 4. Drive
    before = pg.evaluate("() => window.__CK__.live().me")
    if touch:
        box = pg.evaluate("() => { const r = document.querySelector('[data-live-el=stick]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }")
        pg.mouse.move(box["x"], box["y"])
        pg.mouse.down()
        pg.mouse.move(box["x"], box["y"] - box["w"] * 0.45, steps=4)
        pg.wait_for_timeout(1600)
        pg.mouse.up()
    else:
        pg.mouse.move(opts["viewport"]["width"] * 0.5, opts["viewport"]["height"] * 0.45)
        pg.keyboard.down("KeyW")
        pg.wait_for_timeout(1600)
        pg.keyboard.up("KeyW")
    after = pg.evaluate("() => window.__CK__.live().me")
    moved = ((after["x"] - before["x"]) ** 2 + (after["z"] - before["z"]) ** 2) ** 0.5
    notes.append(f"drove {moved:.1f} m in 1.6 s")
    if moved < 3:
        issues.append(f"{name}/live: tank did not drive (moved {moved:.2f} m)")

    # 5. Fire and see the reload ring
    pg.wait_for_timeout(200)
    shots0 = pg.evaluate("() => window.__CK__.live().me.shotsFired")
    if touch:
        pg.click("[data-live-el='fire']")
    else:
        # aim at the nearest opponent on screen, then click
        tgt = pg.evaluate("""() => { const a = window.__CK__.app; const L = a.live; const me = L.sim.tanks[L.mySeat];
            const foe = L.sim.tanks.filter((t) => t.alive && L.sim.isOpponent(me, t))[0];
            const s = a.worldView.worldToScreen(foe.x, foe.y + 0.5, foe.z); return s; }""")
        if tgt and tgt["visible"]:
            pg.mouse.move(tgt["x"], tgt["y"])
        pg.wait_for_timeout(150)
        pg.mouse.click(opts["viewport"]["width"] * 0.5 if not (tgt and tgt["visible"]) else tgt["x"], opts["viewport"]["height"] * 0.45 if not (tgt and tgt["visible"]) else tgt["y"])
    fired = wait_js(pg, f"() => window.__CK__.live().me.shotsFired > {shots0}", 5)
    if not fired:
        issues.append(f"{name}/live: firing did not launch a shell")
    pg.wait_for_timeout(250)
    ring = pg.evaluate("""() => { const b = document.querySelector('.ck-live-wpn.sel'); if (!b) return null;
        return { cd: +getComputedStyle(b).getPropertyValue('--cd'), label: b.querySelector('.ck-live-cd').textContent, reloading: b.classList.contains('reloading') }; }""")
    notes.append(f"reload ring after firing: {ring}")
    if not ring or not ring["reloading"] or ring["cd"] <= 0 or not ring["label"].endswith("s"):
        issues.append(f"{name}/live: reload ring / seconds-left not showing after firing ({ring})")
    shot("05_fired")
    li, _ = layout_check(pg, LIVE_HUD_KEYS, f"{name}/livehud")
    issues += li
    text_checks(f"{name}/livehud")
    # The game's own phone overlay (#__ffg_touch__) must stay hidden during Live (Live has its own controls).
    if pg.evaluate("() => { const t = document.getElementById('__ffg_touch__'); return !!t && getComputedStyle(t).display !== 'none' && t.getBoundingClientRect().height > 0; }"):
        issues.append(f"{name}/live: the turn-game touch overlay is visible during Live")
    pg.wait_for_timeout(1500)
    shot("06_combat")

    # 5b. Storm on screen (opponents hold fire so the match reaches it): weather + storm clock + HUD still clean
    if name != "landscape":
        st = pg.evaluate("""() => { const L = window.__CK__.app.live; L.bots.forEach((b) => (b.passive = true));
            const target = L.sim.stormAt + 12; let n = 0;
            while (L.sim.time < target && L.sim.phase !== 'ended' && n < 20000) { window.__CK__.liveFastForward(60); n += 60; }
            return window.__CK__.live(); }""")
        if st["phase"] == "ended":
            notes.append("storm view skipped: the match ended before the storm")
        else:
            pg.wait_for_timeout(1500)
            tone = pg.evaluate("() => document.querySelector('[data-live-el=clock]').dataset.tone")
            if tone != "storm":
                issues.append(f"{name}/storm: storm clock not showing (tone={tone!r} at t={st['time']:.0f})")
            shot("06b_storm")
            issues += layout_check(pg, LIVE_HUD_KEYS + ["[data-live-el='alert']"], f"{name}/storm")[0]
            text_checks(f"{name}/storm")
        pg.evaluate("() => window.__CK__.app.live.bots.forEach((b) => (b.passive = false))")

    # 6. Run the match to its end (bots keep fighting; the storm arrives) and wait for the results screen
    t0 = time.time()
    st = None
    while time.time() - t0 < 60:
        st = pg.evaluate("() => window.__CK__.liveFastForward(900)")
        if not st or st["phase"] == "ended":
            break
    if not st or st["phase"] != "ended":
        issues.append(f"{name}/live: match did not end (last state {st and st['phase']} t={st and st['time']})")
    else:
        notes.append(f"match ended at {st['time']:.0f} s sim time: {st['result'].get('outcome')} ({st['result'].get('reason', '')})")
    if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'ended'", 15):
        issues.append(f"{name}/live: no results screen")
    pg.wait_for_timeout(700)
    shot("07_result")
    issues += layout_check(pg, ["[data-result-el]"], f"{name}/result")[0]
    text_checks(f"{name}/result")

    # 7. Rematch through the short wait
    pg.click("#ck-end-rematch")
    if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'matchmaking'", 5):
        issues.append(f"{name}/rematch: no matchmaking screen")
    t0 = time.time()
    found = wait_js(pg, "() => !document.querySelector('[data-mm-el=found]')?.hidden", 10)
    rw = time.time() - t0
    notes.append(f"rematch wait {rw:.1f} s")
    if not found or rw > 6:
        issues.append(f"{name}/rematch: wait not in the short range ({rw:.1f} s)")
    if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'live'", 20):
        issues.append(f"{name}/rematch: did not start a new Live match")
    pg.wait_for_timeout(600)
    # Pause (Esc) -> resume -> pause -> forfeit ends on the results screen
    if pg.evaluate("() => !!document.querySelector('.ck-live-hint')"):
        pg.click("[data-live-el='hintok']")
    pg.keyboard.press("Escape")
    if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'paused'", 5):
        issues.append(f"{name}/pause: Esc did not pause Live")
    else:
        t_pause = pg.evaluate("() => window.__CK__.live().tick")
        pg.wait_for_timeout(700)
        if pg.evaluate("() => window.__CK__.live().tick") != t_pause:
            issues.append(f"{name}/pause: the match kept running while paused")
        pg.evaluate("() => window.__CK__.app.resume()")
        if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'live' && document.querySelector('[data-live-el=dock]')", 5):
            issues.append(f"{name}/pause: resume did not bring the Live HUD back")
        pg.evaluate("() => window.__CK__.app.pause()")
        pg.evaluate("() => window.__CK__.app.ui.cb.onConfirmForfeit()")
        if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'ended'", 5):
            issues.append(f"{name}/pause: forfeit did not show the results")
    pg.evaluate("() => window.__CK__.app.returnToMainMenu()")
    wait_js(pg, "() => window.__CK__.app.ui.screen === 'menu'", 10)

    # 8. Quick battle also waits (desktop)
    if name == "desktop":
        pg.click("[data-action='start-solo']")
        if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'matchmaking'", 5):
            issues.append(f"{name}/quick: Quick battle did not open the matchmaking screen")
        else:
            pg.wait_for_timeout(1200)
            text_checks(f"{name}/quick-mm")
            pg.keyboard.press("Escape")
            if not wait_js(pg, "() => window.__CK__.app.ui.screen === 'menu' && window.__CK__.app.sessionKind === 'none'", 10):
                issues.append(f"{name}/quick: Escape did not cancel the search")
    br.close()
    return errors, issues, notes


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--views", default="desktop,portrait,landscape")
    ap.add_argument("--base", default="")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--no-shots", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.out, exist_ok=True)
    srv = None
    base = a.base
    if not base:
        srv, base = start_static_server()
    total_err = total_issues = 0
    n = 0
    with sync_playwright() as p:
        for v in [x.strip() for x in a.views.split(",") if x.strip()]:
            n += 1
            try:
                errors, issues, notes = run_view(p, v, base, a.out, not a.no_shots, v in ("desktop", "portrait"))
            except AssertionError as e:
                errors, issues, notes = [f"FLOW {e}"], [], []
            total_err += len(errors)
            total_issues += len(issues)
            print(f"{'PASS' if not errors and not issues else 'FAIL'}  {v}: {len(errors)} console/page errors, {len(issues)} issues")
            for e in errors[:10]:
                print("   error:", e[:300])
            for i in issues[:25]:
                print("   issue:", i)
            for nn in notes:
                print("   note:", nn)
    if srv:
        srv.shutdown()
    ok = total_err == 0 and total_issues == 0
    print(f"SUMMARY  views={n}  errors={total_err}  issues={total_issues}  -> {'ALL LIVE SMOKE CHECKS PASSED' if ok else 'LIVE SMOKE CHECKS FAILED'}")
    sys.exit(0 if ok else 1)


if __name__ == "__main__":
    main()
