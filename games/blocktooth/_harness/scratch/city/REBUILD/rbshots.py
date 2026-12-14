"""REBUILD lane: Chrome check that a repair-crew rebuild reads (scaffold -> rising storeys -> topped out).

python rbshots.py --base http://localhost:6002/ --no-serve [--titan molo --biome grideast --rank 2 --dist 85]
Writes PNG frames to _harness/scratch/city/REBUILD/shots/<tag>_NN.png and prints the site state per frame.
"""
import argparse, json, os, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
HARN = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, HARN)
import common  # noqa: E402

ap = common.add_common_args(argparse.ArgumentParser())
ap.add_argument("--titan", default="molo")
ap.add_argument("--biome", default="grideast")
ap.add_argument("--seed", type=int, default=1337)
ap.add_argument("--rank", type=int, default=2)
ap.add_argument("--dist", type=float, default=85.0, help="titan distance from the site (m), up-screen")
ap.add_argument("--frames", type=int, default=12)
ap.add_argument("--every", type=float, default=1.2, help="seconds of sim between frames")
ap.add_argument("--tag", default="rb")
ap.add_argument("--dir", default="up", help="site direction on screen: up | right | left | ur | ul")
ap.add_argument("--zoomout", type=float, default=0.0, help="hold the zoom-out key this long (s) before the strip (player zoom)")
a = ap.parse_args()
OUT = os.path.join(HERE, "shots")
os.makedirs(OUT, exist_ok=True)

SETUP = r"""
async ([rank]) => {
  const BT = window.__BT__;
  const w = BT.world;
  BT.cheat.god(true); BT.cheat.noSpawns(true);
  BT.cheat.rank(rank);
  const CS = await import('/src/city/citysim.ts');
  // level ~85 % of the city (deterministic pick), as if the titan ate it
  let n = 0;
  for (const b of w.city.buildings) {
    if (b.id % 7 === 0) continue;
    for (let g = 0; g < 80 && !b.collapsed; g++) CS.damageBuilding(w, b.id, 1e9, { src: 'titan', kind: 'stomp' });
    n++;
  }
  for (const p of w.pickups) p.alive = false;
  return { leveled: n, rank: w.titan.rank, height: w.titan.height, startR: CS.rebuildStartR(w), nearR: CS.rebuildNearR(w) };
}
"""

PICK = r"""
async ([dist, dir]) => {
  const BT = window.__BT__, w = BT.world;
  const CS = await import('/src/city/citysim.ts');
  const bk = CS.rebuildBook(w.city);
  // newest scaffold-stage site of a building with >= 4 floors
  let best = -1;
  for (const id of bk.crews) { const b = w.city.buildings[id]; if (bk.stage[id] === CS.RB_SCAFFOLD && b.floors >= 4 && bk.prog[id] < 1) best = id; }
  if (best < 0) return { site: -1, crews: bk.crews.length };
  const b = w.city.buildings[best];
  // camera sits at +X+Z of the target looking -X-Z: "up-screen" = (-1,-1)/sqrt2 from the titan; screen-right = (1,-1)/sqrt2
  const S = Math.SQRT1_2;
  const d = dir === 'right' ? [S, -S] : dir === 'left' ? [-S, S] : dir === 'ur' ? [0, -1] : dir === 'ul' ? [-1, 0] : [-S, -S];
  const T = w.titan;
  T.x = b.x - d[0] * (dist + Math.max(b.w, b.d) / 2); T.z = b.z - d[1] * (dist + Math.max(b.w, b.d) / 2);
  T.px = T.x; T.pz = T.z; T.vx = 0; T.vz = 0;
  return { site: best, arch: b.arch, floors: b.floors, tier: b.tier, x: b.x, z: b.z, tx: T.x, tz: T.z, crews: bk.crews.length };
}
"""

SITE = r"""
async ([id]) => {
  const w = window.__BT__.world;
  const CS = await import('/src/city/citysim.ts');
  const bk = CS.rebuildBook(w.city);
  const b = w.city.buildings[id];
  return { t: +w.t.toFixed(2), stage: bk.stage[id], prog: +bk.prog[id].toFixed(2), paused: bk.paused[id], alive: b.alive, floors: b.floors,
           collapsed: b.collapsed, crews: bk.crews.length, stats: CS.rebuildStats(w), tx: +w.titan.x.toFixed(1), tz: +w.titan.z.toFixed(1) };
}
"""

with common.Session(a, "rbshots") as s:
    url = common.build_url(a.base, autostart=1, dev=1, noslate=1, titan=a.titan, biome=a.biome, seed=a.seed, quality=a.quality)
    s.goto(url, 120)
    s.wait_bt(120)
    s.wait_screen(["play"], 120)
    deadline = time.time() + 120
    while time.time() < deadline:
        if s.safe_js("() => { const w = window.__BT__.world; return !!w && w.t > 1.5; }", default=False):
            break
        time.sleep(0.3)
    info = s.page.evaluate(SETUP, [a.rank])
    print("setup", json.dumps(info))
    # let the lots age past REBUILD_MIN_DOWN_S and crews set up (sim steps; titan idle)
    s.bt_call("freeze", True)
    site = None
    for k in range(40):
        s.bt_call("step", 30)
        site = s.page.evaluate(PICK, [a.dist, a.dir])
        if site.get("site", -1) >= 0:
            break
    print("site", json.dumps(site))
    if not site or site.get("site", -1) < 0:
        print("NO SITE FOUND"); sys.exit(2)
    s.bt_call("freeze", False)
    if a.zoomout > 0:
        s.page.mouse.move(640, 360)
        for _ in range(int(a.zoomout * 4)):
            s.page.mouse.wheel(0, 120); time.sleep(0.35)
        time.sleep(1.5)
    sid = site["site"]
    for f in range(a.frames):
        st = s.page.evaluate(SITE, [sid])
        p = os.path.join(OUT, "%s_%02d.png" % (a.tag, f))
        s.screenshot(p)
        pf = s.safe_js("() => { const p = window.__BT__.perf(); const st = window.__BT__.state(); return { fps: p.fps, p99: p.p99, draws: st.draws, tris: st.tris }; }")
        print("frame %02d" % f, json.dumps(st), json.dumps(pf), p)
        # keep the titan parked (no input; god)
        t0 = st["t"]
        deadline = time.time() + 20
        while time.time() < deadline:
            time.sleep(0.15)
            t1 = s.page.evaluate("() => window.__BT__.world.t")
            if t1 - t0 >= a.every:
                break
    print("console errors:", [c for c in s.console if c[0] == "error"][:5], "page errors:", s.page_errors[:5])
