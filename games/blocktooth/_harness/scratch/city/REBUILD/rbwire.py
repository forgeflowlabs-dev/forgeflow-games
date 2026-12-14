"""REBUILD lane: the WARD-7 wire beat in Chrome (real-time play, no frozen steps): level most of the city, let the
crews start, and read the ticker DOM until the PUBLIC WORKS line has been shown. Screenshot when it is on screen."""
import argparse, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..", "..")))
import common  # noqa: E402
ap = common.add_common_args(argparse.ArgumentParser())
a = ap.parse_args()
OUT = os.path.join(HERE, "shots"); os.makedirs(OUT, exist_ok=True)
with common.Session(a, "rbwire") as s:
    s.goto(common.build_url(a.base, autostart=1, dev=1, noslate=1, titan="voltkite", biome="whitestacks", seed=7), 120)
    s.wait_bt(120); s.wait_screen(["play"], 120)
    deadline = time.time() + 120
    while time.time() < deadline and not s.safe_js("() => { const w = window.__BT__.world; return !!w && w.t > 1.5; }", default=False):
        time.sleep(0.3)
    print(s.page.evaluate("""async () => {
      const BT = window.__BT__, w = BT.world; BT.cheat.god(true); BT.cheat.noSpawns(true);
      const CS = await import('/src/city/citysim.ts');
      w.t = Math.max(w.t, 0);
      for (const b of w.city.buildings) { if (b.id % 6 === 0) continue; for (let g = 0; g < 80 && !b.collapsed; g++) CS.damageBuilding(w, b.id, 1e9, { src: 'titan', kind: 'stomp' }); }
      for (const p of w.pickups) p.alive = false;
      return { t: w.t };
    }"""))
    seen = False
    t0 = time.time()
    while time.time() - t0 < 420:
        items = s.safe_js("() => [...document.querySelectorAll('.bt-tk-item')].map(n => ({ text: n.textContent, live: n.classList.contains('live'), x: n.getBoundingClientRect().left }))", default=[]) or []
        st = s.safe_js("async () => { const CS = await import('/src/city/citysim.ts'); const w = window.__BT__.world; return { t: w.t, ...CS.rebuildStats(w) }; }", default={})
        hit = [i for i in items if "PUBLIC WORKS DISPATCHES" in i["text"]]
        if hit and 0 <= hit[0]["x"] < 1100:
            print("WIRE ON SCREEN", json.dumps(hit[0]), json.dumps(st))
            s.screenshot(os.path.join(OUT, "wire.png")); seen = True
            break
        time.sleep(2.0)
    print("seen", seen, "stats", json.dumps(st), "last items", json.dumps([i["text"][:80] for i in items][-6:]))
    print("console errors:", [c for c in s.console if c[0] == "error"][:5], "page errors:", s.page_errors[:5])
