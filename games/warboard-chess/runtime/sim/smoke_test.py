#!/usr/bin/env python
"""
Playwright smoke test for Warboard Chess.

Serves games/warboard-chess/ on a FREE port, loads it in headless Chromium,
auto-starts a game, then drives the test controller (window.__FFG3D__.controller
.__test) to:
  1. confirm the scene built (pieces spawned, 0 console errors on load)
  2. make a legal player move (1. e4) and let the AI reply
  3. FORCE A CAPTURE (the fight animation) — 1.e4 d5 2.exd5 captures a black pawn
  4. assert piece counts dropped, no console errors, and the canvas RENDERED
     (canvas.toDataURL — NEVER page.screenshot on WebGL; it hangs)
Saves 1-2 canvas PNGs to the system temp dir. Exits non-zero on any failure.

Run:  python runtime/sim/smoke_test.py
"""
import base64, http.server, os, socket, socketserver, sys, threading, time, tempfile

# Windows consoles default to cp1252 — force UTF-8 so unicode in logs never crashes.
try:
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
except Exception:
    pass

GAME_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
TMP = tempfile.gettempdir()


def free_port():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.bind(("127.0.0.1", 0))
    p = s.getsockname()[1]
    s.close()
    return p


class Handler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=GAME_DIR, **k)

    def log_message(self, *a):
        pass  # quiet


def serve(port):
    httpd = socketserver.TCPServer(("127.0.0.1", port), Handler)
    httpd.allow_reuse_address = True
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd


def main():
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print("SKIP: playwright not installed")
        return 0

    port = free_port()
    httpd = serve(port)
    url = f"http://127.0.0.1:{port}/index.html"
    print(f"• serving {GAME_DIR}\n• at {url}")

    failures = []
    console_errors = []
    page_errors = []

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 960, "height": 600})

        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: page_errors.append(str(e)))

        # arm autostart BEFORE loading so beginGame() runs without a menu click
        page.add_init_script("try{sessionStorage.setItem('ffg_autostart_warboard-chess','1');}catch(e){}")

        page.goto(url, wait_until="domcontentloaded", timeout=20000)

        # wait for the controller + pieces to exist (GLBs load over the network)
        def ctrl_ready():
            return page.evaluate(
                "() => !!(window.__FFG3D__ && window.__FFG3D__.controller && window.__FFG3D__.controller.__test "
                "&& window.__FFG3D__.controller.__test.state().pieces >= 32)"
            )
        ok = wait_for(ctrl_ready, 25, "controller + 32 pieces")
        if not ok:
            failures.append("controller/pieces never became ready")

        # Headless Chromium here renders in SOFTWARE GL at ~1-2 fps and the kernel caps dt at
        # 0.05/frame, so animations would take ~30x real time. Take over the loop: stop the rAF
        # loop and step tweens + updaters from a timer (render only on demand, see save_canvas).
        page.evaluate("""() => {
          const k = window.__FFG3D__.kernel; k.stop(); window.__T = 0;
          window.__render = () => { if (k.composer) k.composer.render(); else k.renderer.render(k.scene, k.camera); };
          window.__pump = setInterval(() => { const dt = 1 / 30; window.__T += dt; k._stepTweens(dt); for (const u of k._updaters.slice()) u(dt, window.__T); }, 12);
          window.__render();
        }""")

        st0 = page.evaluate("() => window.__FFG3D__.controller.__test.state()")
        print(f"• initial state: {st0}")
        if not st0:
            failures.append("no initial state")
        else:
            if st0.get("pieces", 0) < 32:
                failures.append(f"expected >=32 piece views, got {st0.get('pieces')}")
            if st0.get("phase") != "playing":
                failures.append(f"expected phase=playing (autostart), got {st0.get('phase')}")
            if st0.get("sceneChildren", 0) < 40:
                failures.append(f"scene too sparse: {st0.get('sceneChildren')} children")

        # capture #1 — opening position rendered
        save_canvas(page, os.path.join(TMP, "warboard_chess_opening.png"), failures, "opening")

        # ── 1. e4 (legal player move) + GENUINE AI reply ─────────────────────────
        r1 = page.evaluate("() => window.__FFG3D__.controller.__test.move('e2','e4')")
        if not r1:
            failures.append("player move e2-e4 was rejected")
        # The AI reply fires ~420ms after the player's animation settles, so we
        # can't just wait on !busy (there's a gap between the two animations). Wait
        # until the AI has actually moved: white to move again AND >=2 plies logged.
        ai_replied = wait_for(
            lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().turn") == "w"
            and page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog.length") >= 2,
            12, "e4 animation + AI reply")
        time.sleep(0.3)
        st1 = page.evaluate("() => window.__FFG3D__.controller.__test.state()")
        print(f"• after 1.e4 (+AI reply): turn={st1.get('turn')} log={st1.get('moveLog')}")
        if not ai_replied:
            failures.append(f"AI did not reply within 12s (turn={st1.get('turn')}, log={st1.get('moveLog')})")
        if len(st1.get("moveLog", [])) < 2:
            failures.append(f"expected >=2 moves logged (e4 + AI), got {st1.get('moveLog')}")

        # ── 2. force a CAPTURE (the FIGHT) ───────────────────────────────────────
        # Restart to a clean game, then play a deterministic capture line via the
        # test-only playLine (no AI interjection): 1.e4 d5 2.exd5 — white captures
        # the black d-pawn. This exercises the full fight-animation + removal path.
        page.evaluate("() => window.__FFG3D__.controller.__test.start()")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().pieces >= 32"), 15, "restart")
        wait_for(lambda: not page.evaluate("() => window.__FFG3D__.controller.__test.busy()"), 8, "restart settle")
        counts_before = page.evaluate("() => window.__FFG3D__.controller.__test.counts()")
        print(f"• playing capture line 1.e4 d5 2.exd5 (deterministic, no AI)")
        page.evaluate(
            "() => window.__FFG3D__.controller.__test.playLine([['e2','e4'],['d7','d5'],['e4','d5']])"
        )
        # playLine resolves when done, but evaluate doesn't await the returned
        # promise here; poll busy + the move log until the capture is applied.
        wait_for(lambda: not page.evaluate("() => window.__FFG3D__.controller.__test.busy()")
                 and page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog.length") >= 3, 14, "capture line + fight")
        time.sleep(0.8)
        counts_after = page.evaluate("() => window.__FFG3D__.controller.__test.counts()")
        log_after = page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog")
        print(f"• move log after capture line: {log_after}")
        print(f"• piece counts before capture: {counts_before} -> after: {counts_after}")
        total_before = counts_before["w"] + counts_before["b"]
        total_after = counts_after["w"] + counts_after["b"]
        if not (total_after < total_before):
            failures.append(f"capture did not remove a piece view ({total_before} -> {total_after})")
        # the SAN log should show a pawn capture (contains 'x')
        if not any("x" in ((s or {}).get("san") or "") for s in (log_after or [])):
            failures.append(f"no capture (x) recorded in move log: {log_after}")

        # capture #2 — mid-fight / post-capture frame rendered
        save_canvas(page, os.path.join(TMP, "warboard_chess_capture.png"), failures, "capture")

        # board themes: every theme can be applied without error
        for tk in ["parlour", "classic", "walnut", "marble", "ice", "stone", "royal", "midnight"]:
            got = page.evaluate(f"() => window.__FFG3D__.controller.__test.setBoardTheme('{tk}')")
            if got != tk:
                failures.append(f"setBoardTheme({tk}) returned {got}")

        # ── STANDARD ORIENTATION (White at the bottom, a-file on the left) ──────
        page.evaluate("() => window.__FFG3D__.controller.__test.setSide('w')")
        page.evaluate("() => window.__FFG3D__.controller.__test.start()")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().pieces >= 32"), 15, "restart as white")
        wait_for(lambda: abs(page.evaluate("() => window.__FFG3D__.controller.__test.camAz()")) < 0.03, 8, "intro camera settle")
        sc = page.evaluate("() => { const t = window.__FFG3D__.controller.__test; return {a1: t.screen('a1'), h1: t.screen('h1'), a8: t.screen('a8'), d1: t.screen('d1'), e1: t.screen('e1')}; }")
        print(f"• white view squares: {sc}")
        if not sc["a1"]["x"] < sc["h1"]["x"]:
            failures.append(f"board is mirrored: a1.x={sc['a1']['x']:.2f} should be LEFT of h1.x={sc['h1']['x']:.2f}")
        if not sc["a1"]["y"] > sc["a8"]["y"]:
            failures.append("White's rank 1 is not at the bottom of the screen")
        if not sc["d1"]["x"] < sc["e1"]["x"]:
            failures.append("queen (d1) should be left of the king (e1) from White's seat")

        # ── ROTATE VIEW 90 degrees ───────────────────────────────────────────────
        page.evaluate("() => document.querySelector('[data-act=\"rotR\"]').click()")
        wait_for(lambda: abs(page.evaluate("() => window.__FFG3D__.controller.__test.camAz()") - 1.5708) < 0.03, 6, "rotate 90")
        az = page.evaluate("() => window.__FFG3D__.controller.__test.camAz()")
        print(f"• camera azimuth after the rotate button: {az:.3f} rad (expect 1.571)")
        if abs(az - 1.5708) > 0.05:
            failures.append(f"rotate button did not turn the view 90 degrees (az={az:.3f})")

        # ── PLAY AS BLACK: view flips behind Black and the computer opens ────────
        page.evaluate("() => window.__FFG3D__.controller.__test.setSide('b')")
        page.evaluate("() => window.__FFG3D__.controller.__test.start()")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().playerSide") == "b", 10, "black start")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog.length") >= 1, 20, "AI (white) opening move")
        stb = page.evaluate("() => window.__FFG3D__.controller.__test.state()")
        azb = page.evaluate("() => window.__FFG3D__.controller.__test.camAz()")
        print(f"• black game: side={stb.get('playerSide')} log={stb.get('moveLog')} engine={stb.get('engine')}")
        if stb.get("playerSide") != "b":
            failures.append("playing as Black was not honoured")
        if len(stb.get("moveLog", [])) < 1:
            failures.append("computer (White) did not open when the player chose Black")
        if abs(abs(azb) - 3.1416) > 0.35:
            failures.append(f"view should start behind Black (az~pi), got {azb:.2f}")
        page.evaluate("() => window.__FFG3D__.controller.__test.setSide('w')")

        # ── HINT (engine) + TAKE BACK ────────────────────────────────────────────
        page.evaluate("() => window.__FFG3D__.controller.__test.start()")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().playerSide") == "w"
                 and page.evaluate("() => window.__FFG3D__.controller.__test.state().pieces") >= 32, 10, "white restart")
        wait_for(lambda: abs(page.evaluate("() => window.__FFG3D__.controller.__test.camAz()")) < 0.05, 8, "camera settle")
        page.evaluate("() => document.querySelector('[data-act=\"hint\"]').click()")
        got_hint = wait_for(lambda: (page.evaluate("() => (document.querySelector('.cg-toast')||{}).textContent") or "").startswith("Try "), 20, "hint toast")
        print('• hint toast:', page.evaluate("() => (document.querySelector('.cg-toast')||{}).textContent"))
        if not got_hint:
            failures.append("Hint button produced no suggestion")
        page.evaluate("() => window.__FFG3D__.controller.__test.move('e2','e4')")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog.length") >= 2
                 and not page.evaluate("() => window.__FFG3D__.controller.__test.busy()"), 20, "e4 + AI reply (for take back)")
        page.evaluate("() => document.querySelector('[data-act=\"undo\"]').click()")
        wait_for(lambda: page.evaluate("() => window.__FFG3D__.controller.__test.state().moveLog.length") == 0, 10, "take back")
        stu = page.evaluate("() => window.__FFG3D__.controller.__test.state()")
        print(f"• after take back: turn={stu.get('turn')} log={stu.get('moveLog')} pieces={stu.get('pieces')}")
        if stu.get("moveLog") or stu.get("turn") != "w" or stu.get("pieces") != 32:
            failures.append(f"take back did not restore the start position: {stu.get('moveLog')} turn={stu.get('turn')} pieces={stu.get('pieces')}")

        # ── CHESS CLOCK: 10:00 per player for the WHOLE game, runs only on your turn ──────────
        T = "window.__FFG3D__.controller.__test"
        page.evaluate(f"() => {{ {T}.setSide('w'); {T}.setMinutes(10); return {T}.start(); }}")
        wait_for(lambda: page.evaluate(f"() => {T}.state().pieces") >= 32, 15, "restart for clock test")
        wait_for(lambda: page.evaluate(f"() => {T}.state().clockRunning") == "w", 8, "white clock starts")
        c0 = page.evaluate(f"() => {T}.state().clock")
        print(f"• clock after start: {c0}")
        if page.evaluate(f"() => {T}.state().clockOn") is not True:
            failures.append("clock should be on by default (10 min)")
        if not (590000 <= c0["w"] <= 600000 and c0["b"] == 600000):
            failures.append(f"clocks should start at 10:00 (got {c0})")
        page.evaluate(f"() => {T}.playLine([['e2','e4']])")      # deterministic: no AI reply
        wait_for(lambda: page.evaluate(f"() => {T}.state().clockRunning") == "b", 8, "black clock starts after the move lands")
        a = page.evaluate(f"() => {T}.state().clock")
        time.sleep(1.4)
        b = page.evaluate(f"() => {T}.state().clock")
        print(f"• after 1.e4: white {a['w']/1000:.1f}s -> {b['w']/1000:.1f}s (should be frozen), black {a['b']/1000:.1f}s -> {b['b']/1000:.1f}s (should drain)")
        if page.evaluate(f"() => {T}.state().clockRunning") != "b":
            failures.append("after White's move the clock should be running for Black")
        if b["w"] != a["w"]:
            failures.append(f"White's clock must stop when White moves ({a['w']} -> {b['w']})")
        if not (a["b"] - b["b"] >= 800):
            failures.append(f"Black's clock should be running ({a['b']} -> {b['b']})")
        # running out of time loses the game: give Black 0.3s and let it flag
        page.evaluate(f"() => {T}.setClockMs('b', 300)")
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 6, "time forfeit")
        stt = page.evaluate(f"() => {T}.state()")
        print(f"• time forfeit: phase={stt.get('phase')} result={stt.get('gameResult')}")
        if stt.get("phase") != "ended" or stt.get("gameResult") != "1-0":
            failures.append(f"Black running out of time should end the game 1-0 (phase={stt.get('phase')} result={stt.get('gameResult')})")
        wait_for(lambda: bool(page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")), 8, "time-out card")
        card = page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")
        print(f"• result card: {card!r}")
        if not card or "Time out" not in card:
            failures.append(f"expected a 'Time out' result card, got {card!r}")
        # ── simulated ONLINE game: 10:00 fixed, opponent's clock adopted from their move, `flag` message ends it ──
        page.evaluate(f"() => {{ {T}.setMinutes(0); {T}.setSide('w'); {T}.setNet(true); return {T}.start(); }}")   # prefs say "no clock" — online must ignore that
        wait_for(lambda: page.evaluate(f"() => {T}.state().pieces") >= 32, 15, "online-sim start")
        wait_for(lambda: page.evaluate(f"() => {T}.state().clockRunning") == "w", 8, "online clock starts")
        if page.evaluate(f"() => {T}.state().clockOn") is not True:
            failures.append("online games must always be timed, whatever the single-player setting")
        page.evaluate(f"() => {T}.playLine([['e2','e4']])")
        wait_for(lambda: page.evaluate(f"() => {T}.state().clockRunning") == "b", 8, "opponent's clock runs after my move")
        page.evaluate(f"() => {T}.remoteMove('e7','e5', null, {{w: 1000, b: 585000}})")       # opponent says: I have 9:45 left
        wait_for(lambda: page.evaluate(f"() => {T}.state().clockRunning") == "w", 8, "my clock restarts after the opponent's move")
        co = page.evaluate(f"() => {T}.state().clock")
        print(f"• online-sim clocks after the opponent's move: {co}")
        if not (584000 <= co["b"] <= 585000):
            failures.append(f"opponent's clock should be taken from their move payload (585000), got {co['b']}")
        if co["w"] < 590000:   # the report claimed w=1000ms; my own clock is mine to keep (~9:59)
            failures.append(f"my own clock must not be overwritten by the opponent's report: {co['w']}")
        page.evaluate(f"() => {T}.peerMessage('flag', {{side: 'b'}})")                           # opponent's clock ran out
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 6, "opponent flag")
        stf = page.evaluate(f"() => {T}.state()")
        if stf.get("phase") != "ended" or stf.get("gameResult") != "1-0":
            failures.append(f"opponent's flag should win the game for White (phase={stf.get('phase')} result={stf.get('gameResult')})")
        page.evaluate(f"() => {{ {T}.setNet(false); {T}.setMinutes(10); }}")

        # ── DRAW OFFERS + RESIGN ──────────────────────────────────────────────────────────────
        def click(sel):
            return page.evaluate("(sel) => { const e = document.querySelector(sel); if (e) { e.click(); return true; } return false; }", sel)
        def fresh(net=False):
            page.evaluate(f"() => {{ {T}.setSide('w'); {T}.setNet({'true' if net else 'false'}); return {T}.start(); }}")
            wait_for(lambda: page.evaluate(f"() => {T}.state().pieces") >= 32, 15, "restart")
            wait_for(lambda: abs(page.evaluate(f"() => {T}.camAz()")) < 0.05, 8, "camera settle")
        def modal(sel):
            return wait_for(lambda: page.evaluate("(sel) => !!document.querySelector(sel)", sel), 6, "dialog " + sel)
        # vs the computer: declines a draw it does not like (and then makes you wait before asking again)
        fresh(); page.evaluate(f"() => {T}.setDrawEval(50)")
        if not page.evaluate(f"() => {T}.drawState().can"):
            failures.append("draw offer should be available on my turn")
        click('[data-act="draw"]'); modal(".cg-modal .cg-act.pri"); click(".cg-modal .cg-act.pri")
        wait_for(lambda: "declines" in (page.evaluate("() => (document.querySelector('.cg-toast')||{}).textContent") or ""), 8, "computer declines")
        toast = page.evaluate("() => (document.querySelector('.cg-toast')||{}).textContent")
        ds = page.evaluate(f"() => {T}.drawState()")
        print(f"• draw offer vs computer (even position, move 1): {toast!r} playing={page.evaluate(f'() => {T}.state().phase')} can_offer_again={ds['can']}")
        if page.evaluate(f"() => {T}.state().phase") != "playing" or "declines" not in (toast or ""):
            failures.append(f"the computer should decline an early, equal draw offer (toast={toast!r})")
        if ds["can"]:
            failures.append("after a refused offer you must wait a few moves before offering again")
        # ...and accepts when it is clearly worse
        fresh(); page.evaluate(f"() => {T}.setDrawEval(400)")   # +400 for the player = the computer is a rook down
        click('[data-act="draw"]'); modal(".cg-modal .cg-act.pri"); click(".cg-modal .cg-act.pri")
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 8, "computer accepts the draw")
        st1 = page.evaluate(f"() => {T}.state()")
        wait_for(lambda: bool(page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")), 6, "draw card")
        card = page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")
        print(f"• draw offer when the computer is losing: result={st1.get('gameResult')} card={card!r}")
        if st1.get("gameResult") != "1/2-1/2" or card != "Draw agreed":
            failures.append(f"computer should accept a draw when losing (result={st1.get('gameResult')} card={card!r})")
        page.evaluate(f"() => {T}.setDrawEval(null)")
        # RESIGN (forfeit) vs the computer
        fresh(); click('[data-act="resign"]'); modal(".cg-modal .cg-act.bad"); click(".cg-modal .cg-act.bad")
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 6, "resign")
        st2 = page.evaluate(f"() => {T}.state()")
        if st2.get("gameResult") != "0-1":
            failures.append(f"resigning as White should record 0-1, got {st2.get('gameResult')}")
        # ONLINE (simulated): the resign button is available online, the opponent's draw offer pops up, accept ends it
        fresh(net=True)
        if page.evaluate("() => { const b = document.querySelector('[data-act=\"resign\"]'); return !!b && !b.disabled; }") is not True:
            failures.append("Resign must be available in online games")
        page.evaluate(f"() => {T}.peerMessage('draw_offer', {{}})")
        modal(".cg-modal .cg-act.pri")
        if "offers a draw" not in (page.evaluate("() => (document.querySelector('.cg-card p')||{}).textContent") or ""):
            failures.append("the opponent's draw offer prompt did not appear")
        click(".cg-modal .cg-act.pri")                                                            # Accept draw
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 6, "online draw accepted")
        st3 = page.evaluate(f"() => {T}.state()")
        wait_for(lambda: bool(page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")), 6, "online draw card")
        card3 = page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")
        print(f"• online draw accepted: result={st3.get('gameResult')} card={card3!r}")
        if st3.get("gameResult") != "1/2-1/2" or card3 != "Draw agreed":
            failures.append(f"accepting an online draw offer should end it as a draw (result={st3.get('gameResult')} card={card3!r})")
        # declining keeps the game going; a withdrawn offer closes the prompt
        fresh(net=True)
        page.evaluate(f"() => {T}.peerMessage('draw_offer', {{}})"); modal(".cg-modal .cg-act:not(.pri)")
        click(".cg-modal .cg-act:not(.pri)")                                                       # Decline
        time.sleep(0.4)
        if page.evaluate(f"() => {T}.state().phase") != "playing" or page.evaluate(f"() => {T}.drawState().pending") is not None:
            failures.append("declining a draw offer should leave the game running with no pending offer")
        page.evaluate(f"() => {T}.peerMessage('draw_offer', {{}})"); modal(".cg-modal .cg-card")
        page.evaluate(f"() => {T}.peerMessage('draw_withdraw', {{}})"); time.sleep(0.4)
        if page.evaluate("() => !!document.querySelector('.cg-modal')"):
            failures.append("a withdrawn draw offer should close the prompt")
        # the opponent resigns -> I win
        page.evaluate(f"() => {T}.peerMessage('resign', {{side: 'b'}})")
        wait_for(lambda: page.evaluate(f"() => {T}.state().phase") == "ended", 6, "opponent resigned")
        st4 = page.evaluate(f"() => {T}.state()")
        wait_for(lambda: bool(page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")), 6, "opponent-resigned card")
        card4 = page.evaluate("() => (document.querySelector('.cg-card h2')||{}).textContent")
        print(f"• opponent resigned: result={st4.get('gameResult')} card={card4!r}")
        if st4.get("gameResult") != "1-0" or card4 != "Opponent resigned":
            failures.append(f"the opponent's resignation should win the game (result={st4.get('gameResult')} card={card4!r})")
        page.evaluate(f"() => {{ {T}.setNet(false); {T}.setMinutes(10); }}")

        # no clock option really removes the clock
        page.evaluate(f"() => {{ {T}.setMinutes(0); return {T}.start(); }}")
        wait_for(lambda: page.evaluate(f"() => {T}.state().pieces") >= 32, 15, "restart without clock")
        if page.evaluate(f"() => {T}.state().clockOn") is not False:
            failures.append("'No clock' did not turn the clock off")
        page.evaluate(f"() => {T}.setMinutes(10)")

        browser.close()

    httpd.shutdown()

    print("\n" + "=" * 52)
    if console_errors:
        print(f"CONSOLE ERRORS ({len(console_errors)}):")
        for e in console_errors[:10]:
            print("  •", e[:200])
    if page_errors:
        print(f"PAGE ERRORS ({len(page_errors)}):")
        for e in page_errors[:10]:
            print("  •", e[:200])
    if console_errors:
        failures.append(f"{len(console_errors)} console error(s)")
    if page_errors:
        failures.append(f"{len(page_errors)} page error(s)")

    if failures:
        print(f"SMOKE TEST FAILED - {len(failures)} issue(s):")
        for f in failures:
            print("  [X]", f)
        print("=" * 52)
        return 1
    print("SMOKE TEST PASSED - scene rendered, legal move + AI reply + capture (fight) verified, 0 console errors.")
    print("=" * 52)
    return 0




def wait_for(pred, timeout_s, label):
    start = time.time()
    while time.time() - start < timeout_s:
        try:
            if pred():
                return True
        except Exception:
            pass
        time.sleep(0.15)
    print(f"  ! timeout waiting for: {label}")
    return False


def save_canvas(page, path, failures, label):
    """Capture the WebGL canvas via toDataURL (NOT page.screenshot — that hangs on
    WebGL). preserveDrawingBuffer is true in the kernel, so this returns the frame."""
    data_url = page.evaluate(
        """() => {
          if (window.__render) window.__render();
          const c = document.querySelector('#game-container canvas') || document.querySelector('canvas');
          if (!c) return null;
          try { return c.toDataURL('image/png'); } catch (e) { return 'ERR:' + e.message; }
        }"""
    )
    if not data_url or not data_url.startswith("data:image/png"):
        failures.append(f"canvas toDataURL failed for {label}: {str(data_url)[:80]}")
        return
    b64 = data_url.split(",", 1)[1]
    raw = base64.b64decode(b64)
    if len(raw) < 2000:
        failures.append(f"canvas {label} too small ({len(raw)} bytes) — likely blank")
    with open(path, "wb") as f:
        f.write(raw)
    print(f"• saved canvas [{label}] -> {path} ({len(raw)} bytes)")


if __name__ == "__main__":
    sys.exit(main())
