import sys, os, json, time, argparse
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))
from common import Session, add_common_args, build_url, ensure_play, dismiss_slate
ap = argparse.ArgumentParser(); add_common_args(ap); a = ap.parse_args()
s = Session(a, "lp"); s.start()
try:
    s.goto(build_url(a.base, dev=1, noslate=1, autostart=1, titan="molo", biome="grideast", seed=36))
    s.wait_bt(90); ok, scr = s.wait_screen(("play","slate","draft"), 90)
    if scr == "slate": dismiss_slate(s, 20)
    ensure_play(s, 20)
    s.cheat("god", True); s.cheat("gatesOpen", 1); s.cheat("level", 16); time.sleep(1); ensure_play(s, 8)
    r = s.js("""() => { const W = window.__BT__.world, c = W.city, T = W.titan;
      const tiers = {}; for (const b of c.buildings) tiers[b.tier] = (tiers[b.tier]||0)+1;
      return { blocksX: c.blocksX, blocksZ: c.blocksZ, pitch: c.pitch, roadW: c.roadW, sidewalkW: c.sidewalkW,
        originX: c.originX, originZ: c.originZ, bounds: c.bounds, nb: c.buildings.length, tiers,
        T: { x: T.x, z: T.z, h: T.height, r: T.radius, rank: T.rank, lvl: T.level, spd: T.stats.moveSpeed, dash: T.dashCharges } }; }""")
    print(json.dumps(r, indent=1))
    ks = [k for k in ("RANKS",)]
    r2 = s.js("async () => { const m = await import('/src/core/config.ts'); return { flat: m.RANKS.map(x => x.canFlatten), GATES: { huntClose: m.GATES.huntClose, ring: m.GATES.repositionRingMul } }; }")
    print(json.dumps(r2))
    r3 = s.js("async () => { const m = await import('/src/ai/bosses/index.ts'); const W = window.__BT__.world; return { walk: m.titanWalk(W) }; }")
    print(json.dumps(r3))
finally:
    s.close()
