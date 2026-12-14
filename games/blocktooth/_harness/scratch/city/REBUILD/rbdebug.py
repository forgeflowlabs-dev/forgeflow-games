import argparse, json, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, "..", "..", "..")))
import common  # noqa: E402
ap = common.add_common_args(argparse.ArgumentParser())
a = ap.parse_args()
with common.Session(a, "rbdebug") as s:
    s.goto(common.build_url(a.base, autostart=1, dev=1, noslate=1, titan="molo", biome="grideast", seed=1337), 120)
    s.wait_bt(120); s.wait_screen(["play"], 120); time.sleep(1)
    print(s.page.evaluate("""async () => {
      const w = window.__BT__.world;
      const urls = performance.getEntriesByType('resource').map(e => e.name).filter(n => n.includes('citysim'));
      return { phase: w.run.phase, t: w.t, urls };
    }"""))
    print(s.bt_call("freeze", True))
    print(s.bt_call("step", 30))
    print(s.page.evaluate("() => ({ t: window.__BT__.world.t, phase: window.__BT__.world.run.phase, frozen: window.__BT__.state().frozen, tf: window.__BT__.state().testFrozen })"))
