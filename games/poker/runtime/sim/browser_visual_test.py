"""Poker visual-quality tests (python playwright, real Chromium, real clicks for play).
  python browser_visual_test.py [shots sharp smoke layout perf menusfx] [--tag after|before]
      default: all six, tag "after".  Needs  python forgeflow-games/serve_nocache.py 8790  running (PK_BASE overrides the URL).

  shots    screenshots of menu / table (hole + board + chips + opponents) / showdown / settings at
           desktop 1920x1080 DPR 1 and 2 and phone 390x844 DPR 3  ->  games/poker/screenshots/modern_2026-12/<tag>_*.png
  sharp    card sharpness: crops every visible card index (hero hole cards, community cards, opponents' shown cards) from the
           real screenshot at DPR 1 / 2 / 3 and measures edge acutance (steepest edge step / glyph contrast; a one-pixel step = 1.0,
           a two-pixel blur ~0.5) and contrast-normalised Laplacian variance.  FAIL below ACUT_MIN.  Also reports the 3D canvas
           resolution versus the screen (canvas px / (css px * devicePixelRatio)).
  smoke    plays several hands by real clicks (desktop and phone) with zero console errors / page errors.
  layout   at 390x844, 768x1024 and 1920x1080: nothing the player needs overlaps or is clipped (hero cards, board cards, seat plates,
           action dock, HUD, pot); screenshots saved.
  perf     frame times (requestAnimationFrame deltas) while a hand is dealt and played at normal speed, desktop and phone.
  menusfx  on the menu (living title scene deals cards) ZERO card / chip sounds play; in a hand they still play.
  bet      the typed bet amount: an exact typed raise is what the engine receives; below-minimum and above-stack amounts clamp with a
           message and need a second Enter; all-in by typing; letters typed into the box never fire the F / C / R / A hotkeys; slider and
           box stay in sync. Cash at all three stakes + a tournament, desktop; one typed bet on the phone.
  smoke also scans the visible text of menu, table and settings: no "bot", "AI", "computer" or "CPU" anywhere (owner rule).
"""
import json, os, re, sys, time, math
import numpy as np
from PIL import Image
from playwright.sync_api import sync_playwright

BASE = os.environ.get("PK_BASE", "http://localhost:8790/games/poker/")
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "screenshots", "modern_2026-12"))
os.makedirs(OUT, exist_ok=True)
BROWSER_ARGS = ["--use-gl=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] if os.environ.get("PK_SOFTGL") else ["--use-angle=d3d11", "--ignore-gpu-blocklist", "--enable-gpu-rasterization", "--autoplay-policy=no-user-gesture-required"]
args = sys.argv[1:]
TAG = "after"
if "--tag" in args:
    TAG = args[args.index("--tag") + 1]; args = [a for i, a in enumerate(args) if a != "--tag" and (i == 0 or args[i - 1] != "--tag")]
which = [a for a in args if not a.startswith("-")] or ["shots", "sharp", "smoke", "layout", "perf", "menusfx", "bet"]
ACUT_MIN = 0.62          # crisp text/vector edges measure 0.75-1.0; a layer resampled at a sub-pixel offset or upscaled canvas measures ~0.4-0.55
results = []
CONFIGS = {"desk1": (1920, 1080, 1, False), "desk2": (1920, 1080, 2, False), "phone3": (390, 844, 3, True), "tab2": (768, 1024, 2, True)}


def check(name, ok, info=""):
    results.append((name, bool(ok)))
    print(("PASS " if ok else "FAIL ") + name + (" - " + str(info) if info else ""), flush=True)


def new_page(br, cfg, errs, tag):
    w, h, dpr, touch = CONFIGS[cfg]
    ctx = br.new_context(viewport={"width": w, "height": h}, device_scale_factor=dpr, has_touch=touch, is_mobile=touch)
    p = ctx.new_page()
    p.on("pageerror", lambda e: errs.append(tag + " pageerror: " + str(e)[:300]))
    p.on("console", lambda m: errs.append(tag + " console." + m.type + ": " + m.text[:300]) if m.type == "error" else None)
    p.goto(BASE, wait_until="load", timeout=180000)
    p.wait_for_function("window.__pk && !document.getElementById('pk-loading')", timeout=240000)
    p.wait_for_timeout(600)
    return ctx, p


def st(p):
    return p.evaluate("__pk.state()")


def act(p, a, timeout=60000):
    loc = p.locator('[data-act="%s"]' % a).first
    loc.wait_for(state="visible", timeout=timeout)
    loc.click(timeout=timeout)


def wait_aw(p, want, timeout=120):
    t = time.time()
    while time.time() - t < timeout:
        a = st(p).get("awaiting")
        if a and any(w in a for w in want):
            return a
        p.wait_for_timeout(120)
    return None


def start_cash(p, bots=5, level="easy"):
    act(p, "mode:cash"); act(p, "pc:seats:%d" % (bots + 1)); act(p, "pc:level:" + level); act(p, "pc:go")
    p.wait_for_function("__pk.state().inGame", timeout=60000)


def passive(p, a, avoid_allin=False):
    """check, else call.  avoid_allin: fold rather than call all-in, so a layout run is not ended by the hero busting on hand 1
    (screenshot runs keep calling: a called all-in is what puts opponents' cards face up for the showdown measurement)"""
    if avoid_allin and "check" not in a and "call" in a and "fold" in a:
        b = p.locator('[data-act="a:call"]')
        if b.count() and "all-in" in (b.first.inner_text() or "").lower():
            act(p, "a:fold"); return
    act(p, "a:" + ("check" if "check" in a else "call" if "call" in a else a[0]))


def reach_river_and_showdown(p, on_river=None, on_showdown=None, max_hands=12, avoid_allin=False):
    """fast-forward (fast mode) until the hero is to act on the river with all five community cards out, then play the rest at
    normal speed so the showdown stays on screen.  Hero only checks / calls.  Returns True when a showdown with 5 cards was seen."""
    p.evaluate("__pk.fast(true)")
    for _ in range(max_hands):
        n0 = st(p)["handNo"]
        while True:
            a = wait_aw(p, ["fold", "check", "call", "next"], timeout=180)
            if not a:
                print("    (no hero action available: %s)" % json.dumps(p.evaluate("(() => { const s = __pk.state(); return { hand: s.handNo, street: s.street, layer: s.layer, chips: s.chips, inGame: s.inGame }; })()")))
                return False
            s = st(p)
            if "next" in a:
                # the Next hand button also times out by itself (fast mode: 30 ms), so it can be gone before the click lands
                try: p.locator('[data-act="a:next"]').first.click(timeout=3000)
                except Exception: pass
                break
            if s["street"] == "river" or len(s["board"]) == 5:
                p.evaluate("__pk.fast(false)"); p.wait_for_timeout(1400)
                if on_river: on_river()
                passive(p, a, avoid_allin)
                a2 = wait_aw(p, ["next", "check", "call", "fold"], timeout=120)
                while a2 and "next" not in a2:
                    passive(p, a2, avoid_allin); a2 = wait_aw(p, ["next", "check", "call", "fold"], timeout=120)
                p.wait_for_timeout(1600)
                if on_showdown: on_showdown()
                return True
            passive(p, a, avoid_allin)
            p.wait_for_timeout(60)
        p.wait_for_function("__pk.state().handNo > %d || __pk.state().layer" % n0, timeout=30000)
    print("    (no river reached in %d hands)" % max_hands)
    return False


# ---------------------------------------------------------------- sharpness maths
def lum(img):
    a = np.asarray(img.convert("RGB")).astype(np.float64)
    return 0.2126 * a[..., 0] + 0.7152 * a[..., 1] + 0.0722 * a[..., 2]


def sharp_metrics(gray):
    if gray.shape[0] < 6 or gray.shape[1] < 6:
        return None
    lo, hi = np.percentile(gray, 2), np.percentile(gray, 98)
    contrast = hi - lo
    if contrast < 40:
        return None
    gx = np.abs(np.diff(gray, axis=1)); gy = np.abs(np.diff(gray, axis=0))
    steep = max(np.percentile(gx, 99.7), np.percentile(gy, 99.7))
    lap = gray[1:-1, 1:-1] * -4 + gray[:-2, 1:-1] + gray[2:, 1:-1] + gray[1:-1, :-2] + gray[1:-1, 2:]
    return {"acut": round(float(min(1.0, steep / contrast)), 3), "lapvar": round(float(lap.var() / (contrast ** 2) * 1000), 1), "contrast": round(float(contrast))}


CROPS_JS = r"""() => {
  const out = [], dpr = devicePixelRatio, vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 4 && r.height > 4 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight && getComputedStyle(e).visibility !== 'hidden'; };
  document.querySelectorAll('.pk-hero .hc:not(.down), .pk-board .hc:not(.down), .pk-lab .hc:not(.down)').forEach((c) => {
    const ix = c.querySelector('.cr.tl') || c.querySelector('[data-ix]'); if (!ix || !vis(c)) return; const r = ix.getBoundingClientRect();
    out.push({ kind: c.closest('.pk-hero') ? 'hero' : c.closest('.pk-board') ? 'board' : 'seat', x: r.left, y: r.top, w: r.width, h: r.height, id: c.dataset.id });
  });
  // showdown hand labels: the mini cards that show an opponent's hole cards (they sit over the 3D cards, so they are what the player reads)
  document.querySelectorAll('.pk-lab .mc').forEach((c) => { const b = c.querySelector('b'); if (!b || !vis(c)) return; const r = b.getBoundingClientRect();
    out.push({ kind: 'seat', x: r.left - 1, y: r.top - 1, w: r.width + 2, h: r.height + 2 }); });
  // 3D face-up cards (menu title scene, opponents at showdown): project the index corner of the card face to the screen
  // painted UI boxes: visible elements with a background, border image, picture or their own text; full-screen containers are skipped
  const PAINT = [];
  document.querySelectorAll('.pk *, .pk-labels *').forEach((e) => { const st = getComputedStyle(e); if (st.display === 'none' || st.visibility === 'hidden') return;
    let op = 1; for (let a = e; a && a !== document.body; a = a.parentElement) op *= +getComputedStyle(a).opacity; if (op < 0.05) return;
    const b = e.getBoundingClientRect(); if (b.width < 2 || b.height < 2 || (b.width > innerWidth * 0.9 && b.height > innerHeight * 0.9)) return;
    const bg = st.backgroundColor, paints = (bg && !/rgba\(.*, ?0\)$/.test(bg) && bg !== 'transparent') || st.backgroundImage !== 'none' || /^(svg|img|canvas)$/i.test(e.tagName) || [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (paints) PAINT.push({ x: b.left, y: b.top, w: b.width, h: b.height }); });
  const T = __pk.table, cv = T && T.cards ? [...T.cards] : [];
  cv.forEach((c) => { if (!c.userData.faceUp || c.userData.id == null || !c.visible) return; c.updateMatrixWorld(true); const f = c.userData.front; const g = f.geometry; g.computeBoundingBox && g.computeBoundingBox();
    const bb = g.boundingBox, pts = []; const V = new T.THREE.Vector3();
    // index corner = top-left 30% x 28% of the face (in plane coords: x from min, y from max)
    for (const [u, v] of [[0, 0], [0.3, 0], [0, 0.28], [0.3, 0.28]]) { V.set(bb.min.x + (bb.max.x - bb.min.x) * u, bb.max.y - (bb.max.y - bb.min.y) * v, 0); f.localToWorld(V); const s = T.toScreen(V.x, V.y, V.z); pts.push(s); }
    const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y); const r = { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
    // only cards the player can actually see: skip a card whose index corner lies under a UI element that paints something
    // (a menu tile, seat plate, banner...). A card under a translucent menu tile measured 0.38 - that was the tile, not the card.
    const covered = PAINT.some((q) => q.x < r.x + r.w && q.x + q.w > r.x && q.y < r.y + r.h && q.y + q.h > r.y);
    if (r.w > 6 && r.h > 6 && r.x > 0 && r.y > 0 && r.x + r.w < innerWidth && r.y + r.h < innerHeight && !covered) out.push(Object.assign({ kind: '3d', id: c.userData.id }, r)); });
  const cvs = document.querySelector('canvas'); const res = cvs ? +(cvs.width / (cvs.clientWidth * dpr)).toFixed(3) : null;
  return { dpr, crops: out, canvasRes: res };
}"""


def measure_cards(p, shot_path, info=None):
    info = info or p.evaluate(CROPS_JS)
    img = Image.open(shot_path); dpr = info["dpr"]; rows = []
    for c in info["crops"]:
        box = (int(round(c["x"] * dpr)), int(round(c["y"] * dpr)), int(round((c["x"] + c["w"]) * dpr)), int(round((c["y"] + c["h"]) * dpr)))
        m = sharp_metrics(lum(img.crop(box)))
        if m:
            rows.append(dict(kind=c["kind"], px=box[2] - box[0], **m))
    return info, rows


def summarize(rows, kind):
    r = [x for x in rows if x["kind"] == kind]
    if not r:
        return None
    return {"n": len(r), "acut_min": min(x["acut"] for x in r), "acut_med": float(np.median([x["acut"] for x in r])), "lap_med": float(np.median([x["lapvar"] for x in r])), "glyph_px": int(np.median([x["px"] for x in r]))}


# ---------------------------------------------------------------- tests
def t_shots_and_sharp(br, errs, do_shots, do_sharp):
    report = {}
    for cfg in ("desk1", "desk2", "phone3"):
        ctx, p = new_page(br, cfg, errs, cfg)
        def snap(name):
            path = os.path.join(OUT, "%s_%s_%s.png" % (TAG, cfg, name)); p.screenshot(path=path); return path
        menu = snap("menu")
        p.wait_for_timeout(5200)          # let the title scene turn the board face up (3D cards)
        menu3d = snap("menu_board")
        if do_sharp:
            info, rows = measure_cards(p, menu3d)
            report.setdefault(cfg, {})["menu3d"] = summarize(rows, "3d"); report[cfg]["canvasRes"] = info["canvasRes"]
        start_cash(p, 5)
        got = {}
        def on_river():
            got["table"] = snap("table")
            if do_sharp:
                _, rows = measure_cards(p, got["table"])
                report[cfg]["hero"] = summarize(rows, "hero"); report[cfg]["board"] = summarize(rows, "board")
        def on_show():
            # read the page first, then take the screenshot at once: the showdown moves on by itself after ~4 s,
            # and a 4K screenshot can take longer than that, so reading the page afterwards could see the next hand
            info = p.evaluate(CROPS_JS) if do_sharp else None
            ov = p.evaluate("""() => { const R = (e) => e.getBoundingClientRect(), hit = (a, b) => a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
              const board = [...document.querySelectorAll('.pk-lab.boardwrap .hc')].map(R), hands = [...document.querySelectorAll('.pk-lab.hand')].filter((e) => getComputedStyle(e).display !== 'none' && R(e).width > 4).map(R);
              return { hands: hands.length, board: board.length, overlaps: hands.filter((h) => board.some((b) => hit(h, b))).length }; }""")
            got["show"] = snap("showdown")
            # showdown hand labels must not cover the board cards
            check(cfg + ": showdown hand labels do not cover the board cards", ov["overlaps"] == 0, json.dumps(ov))
            if do_sharp:
                _, rows = measure_cards(p, got["show"], info)
                report[cfg]["showdown3d"] = summarize(rows, "3d"); report[cfg]["showdownSeat"] = summarize(rows, "seat")
                kinds = {}
                for c in info["crops"]: kinds[c["kind"]] = kinds.get(c["kind"], 0) + 1
                report[cfg]["showdownCrops"] = kinds
        ok = reach_river_and_showdown(p, on_river, on_show)
        check(cfg + ": reached the river and a showdown for screenshots", ok and "table" in got and "show" in got)
        p.evaluate("__pk.fast(true)")
        try:
            act(p, "pause"); act(p, "settings"); p.wait_for_timeout(400); snap("settings"); act(p, "close")
        except Exception as e:
            m = str(e); check(cfg + ": settings opened", False, m[:160] + " ... " + " | ".join(l.strip() for l in m.splitlines() if "intercept" in l or "not visible" in l or "not stable" in l)[:400])
        ctx.close()
    if do_sharp:
        print("SHARPNESS " + TAG + " " + json.dumps(report), flush=True)
        for cfg, r in report.items():
            print("  %-6s 3D canvas resolution vs screen: %s" % (cfg, r.get("canvasRes")), flush=True)
            for k in ("hero", "board", "showdownSeat", "showdown3d", "menu3d"):
                s = r.get(k)
                if s:
                    print("  %-6s %-13s n=%d acutance min %.3f median %.3f  laplacian(norm) median %.1f  glyph %dpx" % (cfg, k, s["n"], s["acut_min"], s["acut_med"], s["lap_med"], s["glyph_px"]), flush=True)
        for cfg, r in report.items():
            for k in ("hero", "board", "showdownSeat", "showdown3d", "menu3d"):
                s = r.get(k)
                if s:
                    check("%s: %s cards crisp (acutance min %.3f >= %.2f)" % (cfg, k, s["acut_min"], ACUT_MIN), s["acut_min"] >= ACUT_MIN)
            check("%s: hero and board cards measured" % cfg, bool(r.get("hero")) and bool(r.get("board")))
            check("%s: opponent cards at the showdown measured (hand-label mini cards or 3D cards)" % cfg, bool(r.get("showdownSeat")) or bool(r.get("showdown3d")))
            if not r.get("menu3d"):
                print("  %-6s menu3d: no face-up 3D card is uncovered and bright enough to measure (they sit under the menu or its dimming)" % cfg, flush=True)
        with open(os.path.join(OUT, TAG + "_sharpness.json"), "w") as f:
            json.dump(report, f, indent=1)


def t_smoke(br, errs):
    for cfg in ("desk1", "phone3"):
        e0 = len(errs)
        ctx, p = new_page(br, cfg, errs, "smoke-" + cfg)
        p.evaluate("__pk.fast(true)"); p.evaluate("__pk.testDriven(true)")
        p.evaluate("__pk.setChips(100000)")     # bankroll for a rebuy: the hero only checks / calls and can bust on any hand
        start_cash(p, 5, "medium")
        hands = 0; t0 = time.time(); rebuys = 0
        while hands < 6 and time.time() - t0 < 300:
            n0 = st(p)["handNo"]; a = None; tw = time.time()
            while not a and time.time() - tw < 120:
                a = wait_aw(p, ["fold", "check", "call", "raise", "next"], timeout=8)
                if not a and p.locator('[data-act="rebuy"]').count():
                    p.locator('[data-act="rebuy"]').first.click(); rebuys += 1
            if not a: break
            s = st(p)
            if "next" in a:
                try: p.locator('[data-act="a:next"]').first.click(timeout=2000)
                except Exception: pass
            elif "raise" in a and hands % 3 == 1 and s["street"] == "preflop":
                act(p, "a:raise")
            else:
                passive(p, a)
            p.wait_for_timeout(60)
            if st(p)["handNo"] > n0: hands += 1
            if st(p).get("layer") and p.locator('[data-act="rebuy"]').count(): p.locator('[data-act="rebuy"]').first.click()
        s = st(p)
        check(cfg + ": played %d hands by real clicks" % hands, hands >= 5, "hand #%s, %d rebuys" % (s["handNo"], rebuys))
        texts = [p.evaluate("document.body.innerText")]
        try:
            act(p, "pause"); act(p, "settings"); texts.append(p.evaluate("document.body.innerText")); act(p, "close"); p.evaluate("__pk.menu()"); p.wait_for_timeout(300)
            texts.append(p.evaluate("document.body.innerText"))
        except Exception as e:
            texts.append("")
        bad = sorted(set(m.group(0) for t in texts for m in re.finditer(r"\b(bots?|AI|computer|CPU)\b", t, re.I)))
        check(cfg + ": no visible text mentions bots / AI / computer / CPU (menu, table, settings)", not bad, bad)
        mine = errs[e0:]
        check(cfg + ": zero console errors / page errors during play", not mine, "; ".join(mine[:3]))
        ctx.close()


LAYOUT_JS = r"""() => {
  const R = (e) => { const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const shown = (e) => { if (!e || !e.isConnected) return false; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false; const r = e.getBoundingClientRect(); return r.width > 1 && r.height > 1; };
  const items = [];
  const add = (sel, kind) => document.querySelectorAll(sel).forEach((e, i) => { if (shown(e)) items.push({ kind, i, sel, ...R(e) }); });
  add('.pk-hero .hc', 'hero'); add('.pk-board .hc, .pk-board .bs', 'board'); add('.pk-lab.plate .pk-plate', 'plate'); add('.pk-hero .pk-plate', 'heroplate');
  add('.pk-dock button', 'dock'); add('.pk-hud', 'hud'); add('.pk-status', 'status'); add('.pk-lab.pot', 'pot'); add('.pk-lab.amt', 'bet');
  const clipped = items.filter((a) => a.l < -1 || a.t < -1 || a.r > innerWidth + 1 || a.b > innerHeight + 1).map((a) => a.kind + '#' + a.i);
  const ov = (a, b, pad) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > pad && Math.min(a.b, b.b) - Math.max(a.t, b.t) > pad;
  const bad = [], pairs = [['plate', 'plate'], ['plate', 'board'], ['plate', 'hero'], ['plate', 'dock'], ['plate', 'hud'], ['board', 'hero'], ['board', 'dock'], ['hero', 'dock'], ['hud', 'board'], ['pot', 'board'], ['pot', 'plate'], ['heroplate', 'dock'], ['heroplate', 'hero'], ['bet', 'plate'], ['bet', 'board'], ['status', 'plate'], ['status', 'board']];
  for (const [k1, k2] of pairs) { const A = items.filter((x) => x.kind === k1), B = items.filter((x) => x.kind === k2); A.forEach((a) => B.forEach((b) => { if (a === b || (k1 === k2 && a.i >= b.i)) return; if (ov(a, b, 3)) bad.push(k1 + '#' + a.i + ' x ' + k2 + '#' + b.i + ' ' + JSON.stringify([a.l, a.t, a.r, a.b].map(Math.round)) + ' ' + JSON.stringify([b.l, b.t, b.r, b.b].map(Math.round))); })); }
  const kinds = {}; items.forEach((x) => kinds[x.kind] = (kinds[x.kind] || 0) + 1);
  const small = [...document.querySelectorAll('.pk-dock button, .pk-hud button, .pk-rz button')].filter(shown).map(R).filter((r) => r.w < 43.5 || r.h < 43.5).length;
  return { clipped, overlaps: bad, kinds, smallTargets: small };
}"""


def t_layout(br, errs):
    seat_counts = [int(x) for x in os.environ.get("PK_LAYOUT_SEATS", "9,6,3").split(",")]
    for cfg in [c for c in os.environ.get("PK_LAYOUT_CFGS", "phone3,tab2,desk1").split(",") if c]:
        for seats in seat_counts:
            ctx, p = new_page(br, cfg, errs, "layout-" + cfg)
            start_cash(p, seats - 1)
            res = {}
            def on_river():
                p.screenshot(path=os.path.join(OUT, "%s_layout_%s_%dseats.png" % (TAG, cfg, seats)))
                res["r"] = p.evaluate(LAYOUT_JS)
            ok = reach_river_and_showdown(p, on_river, None, avoid_allin=True)
            r = res.get("r") or {}
            tag = "%s %d seats" % (cfg, seats)
            check(tag + ": layout measured at the river", ok and bool(r), json.dumps(r.get("kinds")))
            if r:
                check(tag + ": nothing clipped by the viewport", not r["clipped"], r["clipped"][:6])
                check(tag + ": no overlaps between cards / seat plates / dock / HUD / pot", not r["overlaps"], r["overlaps"][:8])
                check(tag + ": every action / HUD button is at least 44 px", r["smallTargets"] == 0, "%d too small" % r["smallTargets"])
            ctx.close()


PERF_JS = r"""(ms) => new Promise((res) => { const d = []; let last = performance.now(); const t0 = last; const f = (t) => { d.push(t - last); last = t; if (t - t0 < ms) requestAnimationFrame(f); else { d.sort((a, b) => a - b); const q = (x) => d[Math.min(d.length - 1, Math.floor(d.length * x))]; res({ frames: d.length, avg: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(2), p50: +q(0.5).toFixed(2), p95: +q(0.95).toFixed(2), p99: +q(0.99).toFixed(2), max: +d[d.length - 1].toFixed(2), over33: d.filter((x) => x > 33.4).length }); } }; requestAnimationFrame(f); })"""


def t_perf(br, errs):
    out = {}
    for cfg in ("desk1", "desk2", "phone3"):     # desk2: a 4K-class canvas (1920x1080 at DPR 2), the heaviest case for the 3D table
        ctx, p = new_page(br, cfg, errs, "perf-" + cfg)
        menu = p.evaluate(PERF_JS, 4000)
        start_cash(p, 5)
        hand = p.evaluate(PERF_JS, 6000)       # deal + first bets at normal speed
        rend = p.evaluate("__pk.render ? __pk.render() : null")    # the 3D resolution actually used (the frame watchdog may step it down)
        out[cfg] = {"menu": menu, "hand": hand, "render": rend}
        print("PERF %s %s menu %s | hand %s | render %s" % (TAG, cfg, json.dumps(menu), json.dumps(hand), json.dumps(rend)), flush=True)
        check(cfg + ": frame time p95 under 25 ms during a hand", hand["p95"] < 25, "p95 %.1f ms, avg %.1f ms" % (hand["p95"], hand["avg"]))
        ctx.close()
    with open(os.path.join(OUT, TAG + "_perf.json"), "w") as f:
        json.dump(out, f, indent=1)


COUNT_JS = r"""() => { const s = __pk.sfx; if (s.counts) { s.resetCounts(); return 'module'; }
  const c = {}; window.__sfxc = c; for (const k of Object.keys(s)) { if (typeof s[k] !== 'function' || ['unlock', 'setMuted', 'setScene'].includes(k)) continue; const f = s[k]; s[k] = function () { c[k] = (c[k] || 0) + 1; return f.apply(this, arguments); }; } return 'wrapped'; }"""
READ_JS = r"""() => { const s = __pk.sfx; return s.counts ? Object.assign({}, s.counts()) : Object.assign({}, window.__sfxc || {}); }"""
TABLE_SFX = ("cardSlide", "cardFlip", "cardDeal", "shuffle", "chip", "chipStack", "chipThrow", "check", "allIn", "fold", "win", "bigWin", "lose", "push", "fanfare", "bell", "turn")


def t_menusfx(br, errs):
    ctx, p = new_page(br, "desk1", errs, "menusfx")
    p.mouse.click(5, 5)                       # a real gesture so audio is unlocked exactly like a player's first click
    how = p.evaluate(COUNT_JS)
    p.wait_for_timeout(9000)                  # a full title-scene deal: hole cards, flip, burn, board, sweep
    menu = p.evaluate(READ_JS)
    n_menu = sum(v for k, v in menu.items() if k in TABLE_SFX)
    music = p.evaluate("(() => { try { const m = __pk.music; return m ? (m.state ? m.state().mode : m.mode) : null; } catch (e) { return 'err'; } })()")
    check("menu: zero card / chip sounds during the title-scene deal (%s counting)" % how, n_menu == 0, json.dumps(menu))
    p.evaluate(COUNT_JS)
    start_cash(p, 5)
    p.wait_for_timeout(4000)
    hand = p.evaluate(READ_JS)
    n_hand = sum(v for k, v in hand.items() if k in TABLE_SFX)
    check("hand: card / chip sounds still play in a hand", n_hand > 0 and hand.get("cardDeal", 0) > 0, json.dumps(hand))
    p.evaluate("__pk.menu()"); p.wait_for_timeout(300); p.evaluate(COUNT_JS); p.wait_for_timeout(6000)
    back = p.evaluate(READ_JS); n_back = sum(v for k, v in back.items() if k in TABLE_SFX)
    check("menu again after leaving a table: zero card / chip sounds", n_back == 0, json.dumps(back))
    check("music is in menu mode on the title screen (music keeps playing; only table sounds are gated)", music == "menu", str(music))
    ctx.close()


BET_JS_LIMITS = """() => { const r = document.querySelector('.pk-rz input[type=range]'), v = document.querySelector('.pk-rz .val'); if (!r || !v) return null;
  const b = v.getBoundingClientRect(); return { min: +r.min, max: +r.max, slider: +r.value, box: v.value, msg: (document.querySelector('.pk-rz .rzmsg') || {}).textContent || '', inputmode: v.getAttribute('inputmode'), w: b.width, h: b.height,
  btn: (document.querySelector('[data-act="a:raise"]') || {}).textContent || '', logLen: __pk.G.hand.log.length, me: __pk.G.inv[__pk.G.hero] }; }"""


def wait_raise_turn(p, timeout=120):
    """until the hero may raise with a slider (not all-in-only); passive play in between"""
    t = time.time()
    while time.time() - t < timeout:
        a = wait_aw(p, ["fold", "check", "call", "raise", "next"], timeout=120)
        if not a: return None
        if "raise" in a and p.locator(".pk-rz .val").count():
            return p.evaluate(BET_JS_LIMITS)
        if "next" in a:
            try: p.locator('[data-act="a:next"]').first.click(timeout=2000)
            except Exception: pass
        else:
            passive(p, a)
        p.wait_for_timeout(80)
        if st(p).get("layer") and p.locator('[data-act="rebuy"]').count(): p.locator('[data-act="rebuy"]').first.click()
    return None


def hero_entry(p, L, timeout=15):
    t = time.time()
    while time.time() - t < timeout:
        e = p.evaluate("(n) => { const h = __pk.G.hand; if (!h) return null; const me = %d; return h.log.slice(n).find((x) => x.seat === me && x.street) || null; }" % L["me"], L["logLen"])
        if e: return e
        p.wait_for_timeout(60)
    return None


def type_amount(p, txt):
    box = p.locator(".pk-rz .val").first
    box.click(); p.keyboard.press("Control+A"); p.keyboard.type(txt, delay=15); p.wait_for_timeout(60)


def fmt(n):
    return "{:,}".format(int(n))


def t_bet(br, errs):
    plans = [("s2", "full"), ("s1", "basic"), ("s3", "basic"), ("tourney", "basic")]
    for stake, depth in plans:
        ctx, p = new_page(br, "desk1", errs, "bet-" + stake)
        p.evaluate("__pk.setChips(200000)"); p.evaluate("__pk.fast(true)")
        if stake == "tourney":
            act(p, "mode:tourney"); act(p, "pt:size:6"); act(p, "pt:buyIn:500"); act(p, "pt:level:easy"); act(p, "pt:go")
        else:
            act(p, "mode:cash"); act(p, "pc:stake:" + stake); act(p, "pc:seats:6"); act(p, "pc:level:easy"); act(p, "pc:go")
        p.wait_for_function("__pk.state().inGame", timeout=60000)
        tag = "bet " + stake
        # A: an exact amount in range is what gets bet; slider and button follow the typing
        L = wait_raise_turn(p)
        if not L:
            check(tag + ": a raise turn came up", False); ctx.close(); continue
        check(tag + ": amount box is a 44 px numeric field", L["h"] >= 43.5 and L["w"] >= 43.5 and L["inputmode"] == "numeric", "%dx%d inputmode=%s" % (L["w"], L["h"], L["inputmode"]))
        v = L["min"] + max(1, (L["max"] - L["min"]) // 3) if L["max"] > L["min"] + 2 else L["min"]
        type_amount(p, str(v)); L2 = p.evaluate(BET_JS_LIMITS)
        check(tag + ": slider and raise button follow the typed amount", L2["slider"] == v and fmt(v) in L2["btn"], "typed %d slider %s button %r" % (v, L2["slider"], L2["btn"]))
        p.keyboard.press("Enter"); e = hero_entry(p, L)
        check(tag + ": typed %s + Enter bets exactly that" % fmt(v), bool(e) and e.get("t") in ("raise", "bet") and e.get("to") == v, json.dumps(e))
        if depth != "full":
            ctx.close(); continue
        # B: below the minimum clamps to the minimum, says so, and waits for a second Enter
        L = wait_raise_turn(p)
        if L and L["min"] > 1:
            type_amount(p, str(max(1, L["min"] // 2)))
            live = p.evaluate(BET_JS_LIMITS)
            p.keyboard.press("Enter"); p.wait_for_timeout(150); L2 = p.evaluate(BET_JS_LIMITS)
            sent = p.evaluate("(n) => __pk.G.hand.log.slice(n).some((x) => x.seat === %d)" % L["me"], L["logLen"])
            check(tag + ": below-minimum amount is clamped up with a message and NOT sent on the first Enter", (not sent) and L2["box"] == fmt(L["min"]) and "minimum" in L2["msg"].lower() and "minimum" in live["msg"].lower(), "box %r msg %r (while typing %r)" % (L2["box"], L2["msg"], live["msg"]))
            p.keyboard.press("Enter"); e = hero_entry(p, L)
            check(tag + ": second Enter bets the minimum %s" % fmt(L["min"]), bool(e) and e.get("to") == L["min"], json.dumps(e))
        else:
            check(tag + ": below-minimum case ran", False, "no raise turn")
        # D: letters typed into the box never trigger hotkeys (F fold, C call/check, R raise, A all-in); Escape leaves the box
        L = wait_raise_turn(p)
        if L:
            box = p.locator(".pk-rz .val").first; box.click(); p.keyboard.type("fcra", delay=20); p.wait_for_timeout(300)
            sent = p.evaluate("(n) => __pk.G.hand.log.slice(n).some((x) => x.seat === %d)" % L["me"], L["logLen"])
            aw = st(p).get("awaiting") or []
            check(tag + ": typing F C R A in the amount box fires no action", (not sent) and "raise" in aw, "awaiting %s" % aw)
            p.keyboard.press("Escape"); p.wait_for_timeout(100)
            check(tag + ": Escape leaves the box without acting", p.evaluate("document.activeElement && document.activeElement.classList.contains('val')") is False and st(p).get("awaiting") is not None)
            # C: more than the stack clamps to all-in, then the second Enter goes all-in
            type_amount(p, str(L["max"] + 5000)); p.keyboard.press("Enter"); p.wait_for_timeout(150); L2 = p.evaluate(BET_JS_LIMITS)
            sent = p.evaluate("(n) => __pk.G.hand.log.slice(n).some((x) => x.seat === %d)" % L["me"], L["logLen"])
            check(tag + ": above-stack amount clamps to all-in (%s) with a message, not sent yet" % fmt(L["max"]), (not sent) and L2["box"] == fmt(L["max"]) and "all-in" in L2["msg"].lower(), "box %r msg %r" % (L2["box"], L2["msg"]))
            p.keyboard.press("Enter"); e = hero_entry(p, L)
            check(tag + ": second Enter goes all-in", bool(e) and e.get("allIn") is True and e.get("to") == L["max"], json.dumps(e))
        else:
            check(tag + ": hotkey / all-in case ran", False, "no raise turn")
        ctx.close()
    # phone: tap the box, type with the (numeric) keyboard, Enter
    ctx, p = new_page(br, "phone3", errs, "bet-phone")
    p.evaluate("__pk.fast(true)"); start_cash(p, 5)
    L = wait_raise_turn(p)
    if L:
        v = L["min"] + (1 if L["max"] > L["min"] else 0)
        p.locator(".pk-rz .val").first.tap(); p.keyboard.press("Control+A"); p.keyboard.type(str(v), delay=15)
        p.screenshot(path=os.path.join(OUT, TAG + "_phone3_bet_typed.png"))
        p.keyboard.press("Enter"); e = hero_entry(p, L)
        check("phone: tap the amount box, type %s, Enter bets exactly that" % fmt(v), bool(e) and e.get("to") == v, json.dumps(e))
    else:
        check("phone: a raise turn came up", False)
    ctx.close()


def main():
  with sync_playwright() as pw:
    br = pw.chromium.launch(args=BROWSER_ARGS)
    errs = []
    if "shots" in which or "sharp" in which:
        t_shots_and_sharp(br, errs, "shots" in which, "sharp" in which)
    if "smoke" in which:
        t_smoke(br, errs)
    if "layout" in which:
        t_layout(br, errs)
    if "perf" in which:
        t_perf(br, errs)
    if "menusfx" in which:
        t_menusfx(br, errs)
    if "bet" in which:
        t_bet(br, errs)
    br.close()
    other = [e for e in errs if not e.startswith("smoke-")]
    if other:
        print("console / page errors seen outside the smoke test:\n  " + "\n  ".join(other[:12]), flush=True)
    passed = sum(1 for _, ok in results if ok)
    print("SUMMARY %s: %d/%d passed" % (TAG, passed, len(results)), flush=True)
    sys.exit(0 if passed == len(results) else 1)


if __name__ == "__main__":
    main()
