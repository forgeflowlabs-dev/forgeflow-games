"""fx2 C: where do scenario (d)'s ~1.6 M triangles/frame go? Diagnostic only (not a gate).

Sets up perfcheck scenario (d) exactly as perfcheck does (gate_setup + spawn_mix 150 + gate_maintain), then
wraps WebGL2 draw calls for N frames and buckets triangles by render target (the default framebuffer vs each
bound FBO, keyed by its viewport size) and by program. Also optionally A/B's with prof=1.
"""
import argparse, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
H = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, H)
from common import Session, add_common_args, build_url  # noqa
import perfcheck as pc  # noqa

HOOK_JS = r"""(frames) => new Promise((res) => {
  const P = WebGL2RenderingContext.prototype;
  const names = ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'drawRangeElements'];
  const orig = {}; for (const n of names) orig[n] = P[n];
  const buckets = {}; let calls = 0;
  const TRI = (mode, n) => (mode === 4 ? n / 3 : mode === 5 || mode === 6 ? Math.max(0, n - 2) : 0);
  function rec(gl, mode, count, inst) {
    const fb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
    const vp = gl.getParameter(gl.VIEWPORT);
    const key = (fb ? 'FBO ' : 'screen ') + vp[2] + 'x' + vp[3];
    const b = buckets[key] || (buckets[key] = { draws: 0, tris: 0, inst: 0, byCount: {} });
    const t = TRI(mode, count) * (inst || 1);
    b.draws++; b.tris += t; b.inst += (inst || 1);
    const ck = count + (inst ? ' x' + inst : '');
    b.byCount[ck] = (b.byCount[ck] || 0) + t;
    calls++;
  }
  P.drawElements = function (m, c, ty, o) { rec(this, m, c, 0); return orig.drawElements.call(this, m, c, ty, o); };
  P.drawArrays = function (m, f, c) { rec(this, m, c, 0); return orig.drawArrays.call(this, m, f, c); };
  P.drawElementsInstanced = function (m, c, ty, o, i) { rec(this, m, c, i); return orig.drawElementsInstanced.call(this, m, c, ty, o, i); };
  P.drawArraysInstanced = function (m, f, c, i) { rec(this, m, c, i); return orig.drawArraysInstanced.call(this, m, f, c, i); };
  P.drawRangeElements = function (m, s, e, c, ty, o) { rec(this, m, c, 0); return orig.drawRangeElements.call(this, m, s, e, c, ty, o); };
  let k = 0;
  const tick = () => { if (++k < frames) { requestAnimationFrame(tick); return; }
    for (const n of names) P[n] = orig[n];
    for (const key in buckets) { const b = buckets[key]; b.tris = Math.round(b.tris / frames); b.draws = Math.round(b.draws / frames);
      const top = Object.entries(b.byCount).sort((u, v) => v[1] - u[1]).slice(0, 12).map(([c, t]) => [c, Math.round(t / frames)]);
      b.top = top; delete b.byCount; }
    res({ frames, buckets, callsPerFrame: calls / frames, info: window.__BT__.state().draws });
  };
  requestAnimationFrame(tick);
})"""


def main():
    ap = argparse.ArgumentParser()
    add_common_args(ap)
    ap.add_argument("--prof", action="store_true")
    ap.add_argument("--out", default=os.path.join(HERE, "tris.json"))
    a = ap.parse_args()
    a.gate, a.enemies, a.titan, a.biome, a.seed, a.boss, a.v2 = "d", 150, "molo", "grideast", 5, None, False
    sess = Session(a, "tris")
    sess.start()
    out = {}
    try:
        url = build_url(a.base, autostart=1, dev=1, noslate=1, titan="molo", biome="grideast", seed=5,
                        prof=(1 if a.prof else None))
        sess.goto(url)
        sess.wait_bt(90)
        sess.events_off()
        sess.wait_screen(("play", "slate"), 90)
        sess.cheat("god", True); sess.cheat("noSpawns", True)
        info = {}
        err = pc.gate_setup(sess, a, print, info)
        print("setup:", err or "ok", json.dumps(info)[:200])
        time.sleep(2.5)
        pc.spawn_mix(sess, 150, print)
        for _ in range(8):
            pc.gate_maintain(sess, a, info)
            s = sess.state() or {}
            if s.get("screen") in ("draft", "pause"):
                pc.clear_overlay(sess, s.get("screen"))
            time.sleep(0.5)
        s = sess.state() or {}
        print("state: screen %s enemies %s draws %s" % (s.get("screen"), s.get("enemies"), s.get("draws")))
        r = sess.page.evaluate(HOOK_JS, 30)
        out["hook"] = r
        out["shadow"] = sess.safe_js("() => { const W = window.__BT__; return W.state().shadow || null; }")
        print(json.dumps(r, indent=1)[:6000])
        sess.page.screenshot(path=os.path.join(HERE, "tris_d.png"))
    finally:
        json.dump(out, open(a.out, "w"), indent=1)
        sess.close()


if __name__ == "__main__":
    main()
