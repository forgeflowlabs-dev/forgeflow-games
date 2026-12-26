# -*- coding: utf-8 -*-
"""
f3_layout.py -- lane F3 browser layout check of the bottom-centre stack.

Boots the REAL integrated game once (one Chrome, Playwright, qa_clippitch's
launch pattern, qa_server.py on PORT), then at 1280x720 and 1920x1080 makes
these visible AT ONCE through their real show paths and reads
getBoundingClientRect after the CSS transitions settle:

  - #spellbar              (shows under input.locked; locked is PINNED true,
                            as qa_meaning_page.js does -- Playwright never gets
                            a real pointer lock)
  - #enemybars .bossbar    (registry body kind 'boss' named "The Icewall" --
                            enemybars.js shows the frame for the first boss
                            body; removed after the read)
  - #dw-dialogue           (bus 'dialogue' with the LONGEST storyText line, so
                            the box is at its tallest real height)
  - #dw-driftmark          (progression.driftmarks + 1, then the real
                            DriftmarkToast.show())

REQUIRED: no pairwise overlap among those four at both sizes. Also reported
(context, not the gate): the toast against the XP bar, minimap, HUD, the
#dw-toasts stack (4 real toasts pushed), the crosshair reticle zone (+-20 px
round the 0x0 anchor) and the #hint line.

    python _harness/f3_layout.py [PORT]        (default 8943)

Writes screenshots to <tmp>/driftwake_f3_layout_<w>x<h>.png. Starts and stops
its own server and browser; touches nothing else.
"""
import json
import socket
import subprocess
import sys
import tempfile
import time
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8", errors="replace")
HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PORT = int(sys.argv[1]) if len(sys.argv) > 1 and sys.argv[1].isdigit() else 8943
URL = "http://localhost:%d/games/driftwake/index.html?autoplay" % PORT
FLAGS = ["--ignore-gpu-blocklist", "--use-angle=d3d11", "--disable-gpu-sandbox",
         "--enable-gpu-rasterization", "--disable-features=CalculateNativeWinOcclusion"]
SIZES = [(1280, 720), (1920, 1080)]

SETUP = r"""(async () => {
    const SF = SNOWFLOW;
    const sh = globalThis.FFG && FFG.shell;
    if (sh && sh.phase === 'paused') { try { sh.resume(); } catch (e) {} }
    Object.defineProperty(SF.input, 'locked', { configurable: true, enumerable: true,
        get: () => true, set: () => {} });
    SF.progression.graceUntil = 1e12;
    const I = SF.ui.introCard;
    if (I && I.isOpen) { try { I.close(true); } catch (e) {} }
    return { shell: sh ? sh.phase : null, panel: SF.input.panel, intro: I ? !!I.isOpen : null,
             freeze: SF.S.freezeTime };
})()"""

SHOW = r"""(async () => {
    const SF = SNOWFLOW;
    const { STORY } = await import('/games/driftwake/src/quests/storyText.js');
    // longest real line anywhere in the story text (the tallest dialogue box)
    let longest = '';
    const walk = (o) => { if (typeof o === 'string') { if (o.length > longest.length) longest = o; }
        else if (o && typeof o === 'object') for (const k in o) walk(o[k]); };
    walk(STORY);
    const out = { longestChars: longest.length };
    // boss frame: a registry body of kind 'boss' far off-screen
    const c = SF.character, R = SF.combat.registry, T = SF.combat.data.TIER;
    if (window.__f3Boss == null || window.__f3Boss < 0) {
        window.__f3Boss = R.register({ x: c.position.x + 180, y: 0, z: c.position.z + 180,
            radius: 1, height: 2, tier: T.BOSS, level: 10, hp: 1000, poiseMax: 100,
            name: 'The Icewall', kind: 'boss' });
    }
    out.bossId = window.__f3Boss;
    // dialogue: the real bus event
    SF.bus.emit('dialogue', { speaker: STORY.ui ? STORY.ui.speaker : 'The Echo',
        lines: [longest], id: 'f3_layout_' + Date.now() });
    // driftmark toast: a real pending pick, the real show()
    SF.progression.driftmarks = (SF.progression.driftmarks | 0) + 1;
    SF.rewards.driftToast.show();
    // context: four real stack toasts
    for (let i = 0; i < 4; i++) SF.ui.toasts.push('relic', 'Relic Found', 'Brass Buckle ' + i, 'Undying Wake, once per realm');
    return out;
})()"""

# All four shown AND their CSS transitions finished (opacity at its shown value,
# so the translate-in offsets of the dialogue (6 px) and toast (8 px) are gone):
# at ~1 fps a fixed wall wait read the HIDDEN pose (run 1, 1280x720).
WAIT_ON = r"""() => {
    const q = (s) => document.querySelector(s);
    const op = (s) => { const e = q(s); return e ? +getComputedStyle(e).opacity : 0; };
    return !!(q('#spellbar.show') && q('#enemybars .bossbar.on') && q('#dw-dialogue.show')
        && q('#dw-driftmark.in')) && op('#spellbar') >= 0.9 && op('#enemybars .bossbar') >= 0.95
        && op('#dw-dialogue') >= 0.96 && op('#dw-driftmark') >= 0.99;
}"""

MEASURE = r"""(() => {
    const r = (sel) => {
        const e = document.querySelector(sel);
        if (!e) return null;
        const b = e.getBoundingClientRect();
        const cs = getComputedStyle(e);
        return { l: +b.left.toFixed(1), t: +b.top.toFixed(1), r: +b.right.toFixed(1), b: +b.bottom.toFixed(1),
                 w: +b.width.toFixed(1), h: +b.height.toFixed(1), opacity: +cs.opacity, display: cs.display };
    };
    const ch = document.querySelector('#crosshair').getBoundingClientRect();
    const reticle = { l: ch.left - 20, t: ch.top - 20, r: ch.left + 20, b: ch.top + 20, w: 40, h: 40, opacity: 1 };
    return {
        vw: innerWidth, vh: innerHeight,
        spellbar: r('#spellbar'), bossFrame: r('#enemybars .bossbar'), dialogue: r('#dw-dialogue'),
        driftmark: r('#dw-driftmark'),
        xpBar: r('#xphud'), minimap: r('#minimap'), hud: r('#hud'), toastStack: r('#dw-toasts'),
        hint: r('#hint'), reticle,
        dialogueText: (document.querySelector('#dw-dialogue .dl-text') || {}).textContent || '',
        driftKicker: (document.querySelector('#dw-driftmark .dwr-kicker') || {}).textContent || '',
    };
})()"""

CLEANUP = r"""(() => {
    const SF = SNOWFLOW;
    if (window.__f3Boss > 0) { SF.combat.registry.remove(window.__f3Boss); window.__f3Boss = -1; }
    SF.rewards.driftToast.hide();
    return true;
})()"""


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


def overlap(a, b):
    if not a or not b:
        return None
    x = min(a["r"], b["r"]) - max(a["l"], b["l"])
    y = min(a["b"], b["b"]) - max(a["t"], b["t"])
    return [round(x, 1), round(y, 1)] if x > 0 and y > 0 else 0


def main():
    from playwright.sync_api import sync_playwright
    srv = None
    if port_open(PORT):
        print("port %d already serving -- reusing it" % PORT)
    else:
        srv = subprocess.Popen([sys.executable, str(HERE / "qa_server.py"), str(PORT)], cwd=str(ROOT),
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1.5)
    report = {"sizes": {}, "required_pairs_overlapping": []}
    ok_all = True
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(channel="chrome", headless=False, args=FLAGS)
            try:
                pg = br.new_page(viewport={"width": SIZES[0][0], "height": SIZES[0][1]})
                errs = []
                pg.on("pageerror", lambda e: errs.append(str(e)[:300]))
                t0 = time.time()
                pg.goto(URL, wait_until="domcontentloaded", timeout=900000)
                pg.wait_for_function("() => globalThis.SNOWFLOW && SNOWFLOW.ui && !SNOWFLOW.S.freezeTime",
                                     timeout=900000, polling=1000)
                boot = round(time.time() - t0, 1)
                print("boot %.1f s" % boot, flush=True)
                fps = pg.evaluate("""() => new Promise((res) => { let n = 0; const w0 = performance.now();
                    const tick = () => { n++; if (performance.now() - w0 >= 3000) res(+(n / ((performance.now() - w0) / 1000)).toFixed(2));
                    else requestAnimationFrame(tick); }; requestAnimationFrame(tick); })""")
                print("frame rate %.2f fps" % fps, flush=True)
                report["bootS"] = boot
                report["fps"] = fps
                print("setup " + json.dumps(pg.evaluate(SETUP)), flush=True)
                for (w, h) in SIZES:
                    pg.set_viewport_size({"width": w, "height": h})
                    pg.wait_for_timeout(500)
                    print("show " + json.dumps(pg.evaluate(SHOW)), flush=True)
                    pg.wait_for_function(WAIT_ON, timeout=600000, polling=250)
                    pg.wait_for_timeout(600)           # one more settle beat after the opacity gate
                    m = pg.evaluate(MEASURE)
                    shot = Path(tempfile.gettempdir()) / ("driftwake_f3_layout_%dx%d.png" % (w, h))
                    pg.screenshot(path=str(shot))
                    req = ["spellbar", "bossFrame", "dialogue", "driftmark"]
                    pairs = {}
                    for i in range(len(req)):
                        for j in range(i + 1, len(req)):
                            o = overlap(m[req[i]], m[req[j]])
                            pairs[req[i] + "|" + req[j]] = o
                            if o:
                                ok_all = False
                                report["required_pairs_overlapping"].append("%dx%d %s|%s %s" % (w, h, req[i], req[j], o))
                    ctx = {k: overlap(m["driftmark"], m[k]) for k in ("xpBar", "minimap", "hud", "toastStack", "hint", "reticle")}
                    vis = {k: m[k]["opacity"] if m[k] else None for k in req}
                    for k in req:
                        if not m[k] or m[k]["opacity"] <= 0.5:
                            ok_all = False
                    print("\n== %dx%d" % (w, h))
                    for k in req + ["xpBar", "minimap", "toastStack", "reticle"]:
                        print("  %-11s %s" % (k, json.dumps(m[k])))
                    print("  dialogue text chars: %d; kicker: %s" % (len(m["dialogueText"]), m["driftKicker"]))
                    print("  REQUIRED pairwise overlap [x,y] px (0 = none): " + json.dumps(pairs))
                    print("  driftmark vs context: " + json.dumps(ctx))
                    print("  visible opacity: " + json.dumps(vis))
                    print("  screenshot: " + str(shot), flush=True)
                    report["sizes"]["%dx%d" % (w, h)] = {"rects": m, "pairs": pairs, "context": ctx}
                    pg.evaluate(CLEANUP)
                    pg.wait_for_timeout(400)
                report["pageErrors"] = errs[:5]
            finally:
                br.close()
    finally:
        if srv is not None:
            srv.terminate()
    out = Path(tempfile.gettempdir()) / "driftwake_f3_layout.json"
    out.write_text(json.dumps(report, indent=1), encoding="utf-8")
    print("\npage errors: %s" % json.dumps(report.get("pageErrors")))
    print("VERDICT " + ("PASS: spellbar, boss frame, dialogue and driftmark toast all visible at once with no pairwise overlap at 1280x720 and 1920x1080"
                        if ok_all else "FAIL: " + json.dumps(report["required_pairs_overlapping"])))
    return 0 if ok_all else 1


if __name__ == "__main__":
    sys.exit(main())
