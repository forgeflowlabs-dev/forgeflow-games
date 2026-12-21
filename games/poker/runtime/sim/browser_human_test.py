"""Avatars, low-time warning and human-like thinking time, in the real page (Playwright, real clicks).
  python browser_human_test.py [avatars lowtime timing online sharp layout shots]

  avatars  picker saves / loads under the NEW key ffg_pk_avatar_v1; an old save (prefs + save key, no avatar key) still loads with the automatic
           avatar; the chosen avatar shows on the menu chip and on your seat; opponents at a table never share a face (and never yours)
  lowtime  the turn clock warns at 10 s (amber, "Time is running low") and 5 s (red, tick each second, one vibration), only on YOUR turn,
           silent when muted; cleared when you act
  timing   at Normal speed opponents really pause (obvious < ordinary < hard); fast/headless mode waits ~0; tapping the table hurries them
  online   two tabs over the mock transport: each sees the other's chosen avatar; a client that sends no avatar (an older version) gets a
           deterministic face from its id
  sharp    avatar edges at DPR 1 / 2 / 3 (same acutance maths as the card test)
  layout   the avatar picker at 390x844, 768x1024, 1920x1080: 44 px targets, nothing overlapping or off screen
  shots    screenshots to screenshots/avatars_2026-12
"""
import os, sys, time, json
from playwright.sync_api import sync_playwright
sys.path.insert(0, os.path.dirname(__file__))
import numpy as np
from PIL import Image

BASE = os.environ.get("PK_BASE", "http://localhost:8790/games/poker/")
OUT = os.path.join(os.path.dirname(__file__), "..", "..", "screenshots", "avatars_2026-12")
os.makedirs(OUT, exist_ok=True)
ARGS = ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--autoplay-policy=no-user-gesture-required"]
CFG = {"desk1": (1920, 1080, 1, False), "desk2": (1920, 1080, 2, False), "phone3": (390, 844, 3, True), "tab2": (768, 1024, 2, True)}
which = [a for a in sys.argv[1:] if not a.startswith("-")] or ["avatars", "lowtime", "timing", "online", "sharp", "layout", "shots"]
results = []


def check(name, ok, info=""):
    results.append((name, bool(ok))); print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)


def page(br, cfg, errs, tag, init=None, url=None):
    w, h, dpr, touch = CFG[cfg]
    ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, has_touch=touch, is_mobile=touch)
    if init: ctx.add_init_script(init)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:300]))
    p.on("console", lambda m: errs.append(tag + " console.error: " + m.text[:300]) if m.type == "error" else None)
    p.goto(url or BASE, wait_until="load", timeout=180000)
    p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
    p.wait_for_timeout(500)
    return ctx, p


def st(p): return p.evaluate("__pk.state()")


def act(p, a, timeout=60000):
    loc = p.locator('[data-act="%s"]' % a).first; loc.wait_for(state="visible", timeout=timeout); loc.click(timeout=timeout)


def wait_aw(p, want, timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        a = st(p).get("awaiting")
        if a and any(w in a for w in want): return a
        p.wait_for_timeout(100)
    return None


def start_cash(p, seats=6, level="medium"):
    act(p, "mode:cash"); act(p, "pc:seats:%d" % seats); act(p, "pc:level:" + level); act(p, "pc:go")
    p.wait_for_function("__pk.state().inGame", timeout=60000)


def t_avatars(br, errs):
    # an OLD player: prefs and save from before this change, no avatar key -> loads, automatic avatar, nothing lost
    old = "localStorage.setItem('ffg_pk_prefs1', JSON.stringify({timer:30, speed:'fast', felt:'emerald', level:'easy', stake:'s1', seats:4})); localStorage.setItem('ffg_pk_save_v1', JSON.stringify({v:1, chips:4321, best:5000, stats:{hands:77, wins:20}}));"
    ctx, p = page(br, "desk1", errs, "av-old", init="if(!sessionStorage.getItem('x')){sessionStorage.setItem('x','1');" + old + "}")
    s = p.evaluate("({av: __pk.avatar(), auto: __pk.AV.fallbackId('You'), key: localStorage.getItem('ffg_pk_avatar_v1'), chips: __pk.SV().chips, hands: __pk.SV().stats.hands, pace: __pk.pace(), prefsKept: JSON.parse(localStorage.getItem('ffg_pk_prefs1')).level})")
    check("old save loads: chips and stats kept (%d chips, %d hands), prefs kept (level %s)" % (s["chips"], s["hands"], s["prefsKept"]), s["chips"] == 4321 and s["hands"] == 77 and s["prefsKept"] == "easy")
    check("old player with no avatar key gets the automatic avatar (%s) and nothing is written until they choose" % s["av"], s["av"] == s["auto"] and s["key"] is None)
    check("old 'Fast' speed carries over as Quick (%s)" % s["pace"], s["pace"] == "quick")
    chip = p.locator(".pk-prof .av svg"); check("menu shows the profile chip with the avatar", chip.count() == 1)
    # pick an avatar through the UI: Settings -> Choose -> grid
    act(p, "settings"); act(p, "avatar"); p.wait_for_timeout(200)
    n = p.locator(".pk-avg button").count(); check("avatar picker lists %d portraits" % n, n >= 30)
    p.screenshot(path=os.path.join(OUT, "desk1_picker.png"))
    act(p, "av:grace"); p.wait_for_timeout(150)
    sel = p.evaluate("Array.from(document.querySelectorAll('.pk-avg button.on')).map(b => b.dataset.act)")
    prev = p.evaluate("document.querySelector('[data-avp]').innerHTML.length")
    check("selected state is on exactly the chosen portrait %s; live preview redrawn" % sel, sel == ["av:grace"] and prev > 200)
    # keyboard: arrow to the next portrait and Enter picks it
    p.keyboard.press("ArrowRight"); p.keyboard.press("Enter"); p.wait_for_timeout(150)
    k = p.evaluate("localStorage.getItem('ffg_pk_avatar_v1')")
    check("keyboard (arrow + Enter) picks a portrait and saves it under ffg_pk_avatar_v1 (%s)" % k, k and k != "grace")
    act(p, "av:grace"); act(p, "av:done"); p.wait_for_timeout(150)
    check("Done returns to Settings", p.locator(".pk-h", has_text="Settings").count() == 1)
    act(p, "close"); p.wait_for_timeout(200)
    p.reload(wait_until="load"); p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000); p.wait_for_timeout(400)
    check("choice survives a reload (%s)" % p.evaluate("__pk.avatar()"), p.evaluate("__pk.avatar()") == "grace")
    p.evaluate("__pk.fast(true)"); start_cash(p, 9, "medium"); wait_aw(p, ["fold", "check", "call", "next"], 60)
    seats = p.evaluate("__pk.G.S.seats.map(s => ({n: s.name, a: s.avatar, k: s.kind}))")
    opp = [x["a"] for x in seats if x["k"] == "bot"]
    check("9-seat table: your seat shows your avatar", seats[0]["a"] == "grace")
    check("no two opponents share a face, none uses yours: %s" % opp, len(set(opp)) == len(opp) and "grace" not in opp)
    hp = p.evaluate("document.querySelector('.pk-hero [data-hp]').innerHTML.includes('pkav_grace')")
    check("the hero seat plate draws the chosen portrait", hp)
    bad = [x["n"] for x in seats if any(w in x["n"].lower() for w in ("bot", "cpu", "ai ", "_", "plays", "poker"))]
    check("opponent names read like people (%s)" % ", ".join(x["n"] for x in seats[1:]), not bad, bad)
    # many tables: distinct faces every time
    dup = 0
    for i in range(40):
        f = p.evaluate("(i) => __pk.AV.pickDistinct(8, __pk.E.mkRng(i), ['grace'])", i)
        if len(set(f)) != 8 or "grace" in f: dup += 1
    check("40 more seeded tables of 8 opponents: always distinct faces", dup == 0)
    ctx.close()


def t_lowtime(br, errs):
    stub = "window.__vib = []; navigator.vibrate = (x) => { window.__vib.push(x); return true; };"
    ctx, p = page(br, "phone3", errs, "low", init=stub)
    p.evaluate("__pk.prefs.timer = 20")      # 20 s clock: amber at 10 s, red at 5 s
    p.evaluate("__pk.pace('instant')")       # opponents act quickly so the hero's turn comes soon (their warning must never fire)
    start_cash(p, 4, "medium")
    a = wait_aw(p, ["fold", "check", "call"], 120)
    check("hero's turn reached", bool(a))
    p.evaluate("__pk.G.lowLog.length = 0; __pk.sfx.resetCounts(); __pk.clockScale(4)")    # the 20 s clock runs 4x faster (5 s real)
    seen = {"amber": False, "red": False, "warnText": False, "urgentText": False}; shots = {}
    t0 = time.time()
    while time.time() - t0 < 7:
        r = p.evaluate("({cls: (document.querySelector('.pk-hero .avw') || {}).className || '', status: document.querySelector('.pk-status').innerText, scls: document.querySelector('.pk-status').className, aw: __pk.state().awaiting})")
        if "amber" in r["cls"]: seen["amber"] = True
        if "low" in r["cls"]: seen["red"] = True
        if "running low" in r["status"]: seen["warnText"] = True
        if "seconds left" in r["status"] and "urgent" in r["scls"]: seen["urgentText"] = True
        if not r["aw"] or not any(x in r["aw"] for x in ("fold", "check", "call")): break
        if seen["amber"] and not seen["red"] and not shots.get("a"): shots["a"] = 1; p.screenshot(path=os.path.join(OUT, "phone3_lowtime_amber.png"))
        if seen["red"] and not shots.get("r"): shots["r"] = 1; p.screenshot(path=os.path.join(OUT, "phone3_lowtime_red.png"))
        p.wait_for_timeout(150)
    log = p.evaluate("__pk.G.lowLog"); ticks = p.evaluate("__pk.sfx.counts().tick || 0"); vib = p.evaluate("window.__vib")
    check("10 s warning: amber pulsing ring + 'Time is running low' (log %s)" % log, seen["amber"] and seen["warnText"] and any(x["level"] == 1 and 9 <= x["at"] <= 10.1 for x in log))
    check("5 s warning: red ring + 'Hurry - N seconds left'", seen["red"] and seen["urgentText"] and any(x["level"] == 2 and 4 <= x["at"] <= 5.1 for x in log))
    check("a short tick each of the last seconds (%d ticks) and one vibration %s" % (ticks, vib), 4 <= ticks <= 6 and vib == [120])
    check("all warnings were for the hero's seat", all(x["ts"] == 0 for x in log))
    p.wait_for_timeout(600)
    cls = p.evaluate("(document.querySelector('.pk-hero .avw') || {}).className || ''")
    check("cleared after the turn ends (timed out -> auto check/fold): ring back to normal (%s)" % cls.strip(), "amber" not in cls and "low" not in cls)
    # opponents' turns: no warning, no tick
    p.evaluate("__pk.clockScale(1); __pk.G.lowLog.length = 0; __pk.sfx.resetCounts(); __pk.pace('normal')")
    t0 = time.time(); opp_turns = 0
    while time.time() - t0 < 12:
        s = st(p)
        if s["toAct"] >= 0 and not s["heroTurn"]: opp_turns += 1
        if s.get("awaiting") and any(x in s["awaiting"] for x in ("fold", "check", "call")):
            act(p, "a:" + ("check" if "check" in s["awaiting"] else "call" if "call" in s["awaiting"] else "fold"))
        elif s.get("awaiting") and "next" in s["awaiting"]:
            try: p.locator('[data-act="a:next"]').first.click(timeout=1500)
            except Exception: pass
        p.wait_for_timeout(200)
    log = p.evaluate("__pk.G.lowLog"); ticks = p.evaluate("__pk.sfx.counts().tick || 0")
    check("no warning and no tick during %d polls of opponents' turns or when you act quickly" % opp_turns, not log and ticks == 0 and opp_turns > 5)
    # muted: warning still visible but silent and no vibration
    p.evaluate("window.__vib.length = 0; window.dispatchEvent(new CustomEvent('mutechange', {detail: {muted: true}}))")
    a = wait_aw(p, ["fold", "check", "call"], 120)
    p.evaluate("__pk.G.lowLog.length = 0; __pk.clockScale(6)")
    p.wait_for_function("__pk.G.lowLog.some(x => x.level === 2)", timeout=20000); p.wait_for_timeout(1200)
    played = p.evaluate("__pk.sfx.counts().tick || 0")
    audible = p.evaluate("__pk.sfx.isMuted()")
    check("muted: warning still shown (log %d entries), sound engine reports muted, no vibration %s" % (len(p.evaluate("__pk.G.lowLog")), p.evaluate("window.__vib")), audible and p.evaluate("window.__vib") == [])
    ctx.close()


def t_timing(br, errs):
    ctx, p = page(br, "desk1", errs, "timing")
    p.evaluate("__pk.setChips(100000)"); p.evaluate("__pk.pace('normal')"); start_cash(p, 6, "medium")

    def hero_turn(s):
        # the hero checks or folds (never calls): a hero that calls everything can bust, and the "Out of chips" dialog would stall the run
        if p.locator('[data-act="rebuy"]').count():
            p.locator('[data-act="rebuy"]').first.click(); return True
        aw = s.get("awaiting") or []
        if any(x in aw for x in ("fold", "check", "call")): act(p, "a:check" if "check" in aw else "a:fold"); return True
        if "next" in aw:
            try: p.locator('[data-act="a:next"]').first.click(timeout=1500)
            except Exception: pass
            return True
        return False
    t0 = time.time()
    while time.time() - t0 < 60 and len(p.evaluate("__pk.G.thinkLog")) < 24:
        hero_turn(st(p))
        if p.locator(".pk-plate .thk").count() and not os.path.exists(os.path.join(OUT, "desk1_thinking.png")): p.screenshot(path=os.path.join(OUT, "desk1_thinking.png"))
        p.wait_for_timeout(150)
    L = p.evaluate("__pk.G.thinkLog")
    by = {}
    for x in L: by.setdefault(x["cls"], []).append(x["ms"])
    med = {k: sorted(v)[len(v) // 2] for k, v in by.items()}
    check("Normal speed, real table: %d opponent decisions, medians %s ms" % (len(L), med), len(L) >= 10 and min(x["ms"] for x in L) >= 400 and max(x["ms"] for x in L) <= 9000)
    if "obvious" in med and "ordinary" in med: check("obvious decisions are quicker than ordinary ones in play", med["obvious"] < med["ordinary"])
    # hurry: a tap on the table ends the wait at once
    p.evaluate("__pk.pace('relaxed')")
    got = False; t0 = time.time()
    while time.time() - t0 < 30 and not got:
        if hero_turn(st(p)): pass
        elif p.evaluate("!!__pk.G.skipThink"):
            n0 = len(p.evaluate("__pk.G.thinkLog")); ta = time.time(); p.keyboard.press("Space")
            p.wait_for_function("!__pk.G.skipThink || __pk.G.thinkLog.length > %d" % n0, timeout=3000); got = time.time() - ta < 0.6
        p.wait_for_timeout(80)
    check("Space hurries a player who is thinking (the wait ends at once)", got)
    # fast (headless) mode: tests do not wait in real time
    p.evaluate("__pk.fast(true)"); n0 = st(p)["handNo"]; t0 = time.time()
    while time.time() - t0 < 20 and st(p)["handNo"] < n0 + 3:
        hero_turn(st(p))
        p.wait_for_timeout(60)
    check("fast / headless mode: 3 hands in %.1f s" % (time.time() - t0), st(p)["handNo"] >= n0 + 3)
    ctx.close()


def t_online(br, errs):
    url = BASE + "?pkmock=1"
    strip = "const _pm = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) { if (m && m.d && typeof m.d === 'object' && 'av' in m.d) { m = JSON.parse(JSON.stringify(m)); delete m.d.av; } return _pm.call(this, m); };"

    def tab(ctx, e, tag, init):
        p = ctx.new_page(); p.add_init_script(init)
        p.on("pageerror", lambda x: e.append(tag + " pageerror: " + str(x)[:300]))
        p.on("console", lambda m: e.append(tag + " console.error: " + m.text[:300]) if m.type == "error" else None)
        p.goto(url, wait_until="load", timeout=180000); p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000); p.wait_for_timeout(400)
        return p
    for old_client in (False, True):
        e = []; ctx = br.new_context(viewport={"width": 1280, "height": 800})     # one browser profile: the mock room is a BroadcastChannel
        a = tab(ctx, e, "onA", "localStorage.setItem('ffg_pk_avatar_v1', 'kofi'); localStorage.setItem('ffg_pk_online_name', 'Alice');")
        act(a, "mode:online"); act(a, "po:create")
        a.wait_for_selector('[data-po="code"]', timeout=30000); code = a.locator('[data-po="code"]').first.inner_text().strip()
        b = tab(ctx, e, "onB", "localStorage.setItem('ffg_pk_avatar_v1', 'priya'); localStorage.setItem('ffg_pk_online_name', 'Bruno');" + (strip if old_client else ""))
        act(b, "mode:online"); act(b, "po:join"); b.fill('[data-po="code"]', code); act(b, "po:go")
        a.wait_for_function("document.querySelectorAll('[data-po=pl]').length >= 2", timeout=30000); a.wait_for_timeout(300)
        if not old_client: a.screenshot(path=os.path.join(OUT, "desk1_online_lobby.png"))
        act(a, "po:start")
        for q in (a, b): q.wait_for_function("__pk.state().inGame && __pk.G.S", timeout=60000)
        sa = a.evaluate("__pk.G.S.seats.map(s => ({id: s.id, n: s.name, av: s.avatar}))"); sb = b.evaluate("__pk.G.S.seats.map(s => ({id: s.id, n: s.name, av: s.avatar}))")
        A = {x["n"]: x["av"] for x in sa}; B = {x["n"]: x["av"] for x in sb}
        if not old_client:
            check("online: both tables show Alice as kofi and Bruno as priya (A %s, B %s)" % (A, B), A.get("Alice") == "kofi" and B.get("Alice") == "kofi" and A.get("Bruno") == "priya" and B.get("Bruno") == "priya")
        else:
            bid = [x["id"] for x in sa if x["n"] == "Bruno"][0]; fb = a.evaluate("(id) => __pk.AV.fallbackId(id)", bid)
            # the stripped tab plays the part of an older client on the wire; it still runs this code, so on its own screen it keeps its own pick
            check("online with a client whose avatar never arrives (an older version): the host shows it the deterministic face %s from its id, it still sees the host as kofi (A %s, B %s)" % (fb, A, B), A.get("Bruno") == fb and fb == a.evaluate("(id) => __pk.AV.fallbackId(id)", bid) and B.get("Alice") == "kofi")
        check("online%s: no console errors" % (" (old client)" if old_client else ""), not e, "; ".join(e[:3]))
        ctx.close()


def lum(img): a = np.asarray(img.convert("RGB")).astype(np.float32); return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def edge_acut(g):
    # steepest horizontal/vertical step against the local contrast: 1.0 = a one-pixel edge, ~0.4 = a blurred / resampled edge
    dx = np.abs(np.diff(g, axis=1)); dy = np.abs(np.diff(g, axis=0)); c = float(np.percentile(g, 98) - np.percentile(g, 2)) or 1
    return min(1.0, max(float(np.percentile(dx, 99.7)), float(np.percentile(dy, 99.7))) / c)


def t_sharp(br, errs):
    """each portrait as drawn in the game vs the same SVG drawn alone at the same size and DPR: a blurred / resampled layer loses edge
    acutance against its own reference (ratio < 0.9); a crisp vector render matches it.  Absolute acutance is printed too."""
    for cfg in ("desk1", "desk2", "phone3"):
        ctx, p = page(br, cfg, errs, "sharp-" + cfg)
        act(p, "settings"); act(p, "avatar"); p.wait_for_timeout(300)
        shot = os.path.join(OUT, "_sharp_%s.png" % cfg); p.screenshot(path=shot); img = Image.open(shot); dpr = CFG[cfg][2]
        items = p.evaluate("Array.from(document.querySelectorAll('.pk-avg button .av')).slice(0, 12).map(e => { const r = e.getBoundingClientRect(); return {b: [r.left, r.top, r.right, r.bottom], svg: e.innerHTML, bg: getComputedStyle(e.parentNode).backgroundColor}; }).filter(x => x.b[3] < innerHeight && x.b[1] > 0)")
        ref = ctx.new_page(); vals = []; ratios = []
        for it in items:
            x0, y0, x1, y1 = it["b"]; w = x1 - x0; pad = int(4 * dpr)
            ref.set_content('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;background:#0c0f17"><div style="position:absolute;left:%.3fpx;top:%.3fpx;width:%.3fpx;height:%.3fpx;border-radius:50%%;overflow:hidden">%s</div><style>svg{display:block;width:100%%;height:100%%}</style></body>' % (x0, y0, w, y1 - y0, it["svg"]))
            rs = os.path.join(OUT, "_ref.png"); ref.screenshot(path=rs); rimg = Image.open(rs)
            box = (int(round(x0 * dpr)) + pad, int(round(y0 * dpr)) + pad, int(round(x1 * dpr)) - pad, int(round(y1 * dpr)) - pad)
            a = edge_acut(lum(img.crop(box))); r = edge_acut(lum(rimg.crop(box))); vals.append(a); ratios.append(a / max(1e-6, r))
        os.remove(shot); os.remove(rs); ref.close()
        check("%s: avatar portraits crisp at DPR %d: in-game edges match a standalone render of the same SVG (ratio min %.2f, median %.2f; acutance median %.2f; %d portraits)" % (cfg, dpr, min(ratios), sorted(ratios)[len(ratios) // 2], sorted(vals)[len(vals) // 2], len(vals)), len(vals) >= 6 and 0.9 <= min(ratios) and max(ratios) <= 1.6)
        ctx.close()


def t_layout(br, errs):
    for cfg in ("phone3", "tab2", "desk1"):
        ctx, p = page(br, cfg, errs, "lay-" + cfg)
        act(p, "settings"); act(p, "avatar"); p.wait_for_timeout(300)
        r = p.evaluate("""() => { const bs = Array.from(document.querySelectorAll('.pk-avg button')).map(b => b.getBoundingClientRect()); const W = innerWidth;
          let small = 0, off = 0, ov = 0; bs.forEach((a, i) => { if (a.width < 44 || a.height < 44) small++; if (a.left < 0 || a.right > W + 0.5) off++; for (let j = i + 1; j < bs.length; j++) { const b = bs[j]; if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) ov++; } });
          const done = document.querySelector('[data-act="av:done"]').getBoundingClientRect(); return {n: bs.length, small, off, ov, done: [done.width, done.height]}; }""")
        check("%s: avatar picker %d targets, none under 44 px (%d), none off screen (%d), none overlapping (%d)" % (cfg, r["n"], r["small"], r["off"], r["ov"]), r["small"] == 0 and r["off"] == 0 and r["ov"] == 0 and r["done"][1] >= 44)
        p.screenshot(path=os.path.join(OUT, "%s_picker.png" % cfg))
        ctx.close()


def t_shots(br, errs):
    for cfg in ("desk1", "phone3"):
        ctx, p = page(br, cfg, errs, "shots-" + cfg, init="localStorage.setItem('ffg_pk_avatar_v1', 'sofia');")
        p.screenshot(path=os.path.join(OUT, "%s_menu.png" % cfg))
        act(p, "settings"); p.screenshot(path=os.path.join(OUT, "%s_settings.png" % cfg)); act(p, "close")
        p.evaluate("__pk.pace('instant')"); start_cash(p, 9 if cfg == "desk1" else 6, "medium")
        wait_aw(p, ["fold", "check", "call"], 120); p.wait_for_timeout(700)
        p.screenshot(path=os.path.join(OUT, "%s_table.png" % cfg))
        ctx.close()


def main():
    errs = []
    with sync_playwright() as pw:
        br = pw.chromium.launch(args=ARGS)
        for k in ["avatars", "lowtime", "timing", "online", "sharp", "layout", "shots"]:
            if k in which:
                try: globals()["t_" + k](br, errs)
                except Exception as e: check(k + " ran without an exception", False, repr(e)[:400])
        br.close()
    real = [e for e in errs if "favicon" not in e]
    check("no console errors / page errors across the run", not real, "; ".join(real[:4]))
    bad = [n for n, ok in results if not ok]
    print("\n%d checks, %d failed%s" % (len(results), len(bad), (": " + "; ".join(bad)) if bad else ""))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
