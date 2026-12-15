"""SLOW lane: Chrome frame strip -- the titan levels a district, leaves, comes back ~60 s later: buildings must be
mid-construction (scaffold / storeys rising), none popped in complete.

python leaveback.py --base http://localhost:6101/ --no-serve [--titan molo --biome grideast --rank 2 --away 60]
Writes PNGs to _harness/scratch/slow/SLOW/shots/<tag>_NN_<label>.png and prints the district's site states per frame.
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
ap.add_argument("--radius", type=float, default=150.0, help="district radius levelled around the titan (m)")
ap.add_argument("--away", type=float, default=60.0, help="sim seconds the titan stays away")
ap.add_argument("--frames", type=int, default=4, help="frames after the return")
ap.add_argument("--every", type=float, default=4.0, help="sim seconds between return frames")
ap.add_argument("--zoomout", type=float, default=0.0, help="hold the zoom-out wheel this long (s) before the strip")
ap.add_argument("--tag", default="lb")
a = ap.parse_args()
OUT = os.path.join(HERE, "shots")
os.makedirs(OUT, exist_ok=True)

SETUP = r"""
async ([rank, radius]) => {
  const BT = window.__BT__;
  const w = BT.world;
  BT.cheat.god(true); BT.cheat.noSpawns(true);
  BT.cheat.rank(rank);
  const CS = await import('/src/city/citysim.ts');
  const T = w.titan;
  const tk = w.tick; for (let g = 0; g < 200 && w.tick < tk + 3; g++) await new Promise((r) => setTimeout(r, 30));   // the rank applies on a tick
  const ax = T.x, az = T.z;
  // the titan "ate" the district: every building within radius levelled (every 6th spared so the street keeps a skyline)
  const ids = [];
  for (const b of w.city.buildings) {
    if (Math.hypot(b.x - ax, b.z - az) > radius || b.id % 6 === 0) continue;
    for (let g = 0; g < 80 && !b.collapsed; g++) CS.damageBuilding(w, b.id, 1e9, { src: 'titan', kind: 'stomp' });
    ids.push(b.id);
  }
  for (const p of w.pickups) p.alive = false;
  window.__LB__ = { ax, az, ids, t0: w.t, start: {}, firstFloor: {}, done: {}, floors: {}, prev: {}, pops: [] };
  // record the district's rebuild events with their sim time (the event list is per tick: poll it every animation frame)
  const L = window.__LB__;
  const set = new Set(ids);
  let lastTick = -1;
  const poll = () => {
    if (w.tick !== lastTick) {
      lastTick = w.tick;
      for (const e of w.events) {
        if (e.type !== 'rebuild' || !set.has(e.id)) continue;
        if (e.stage === 'start') { L.start[e.id] = w.t; delete L.done[e.id]; L.floors[e.id] = 0; delete L.firstFloor[e.id]; }
        else if (e.stage === 'floor') { L.floors[e.id] = (L.floors[e.id] || 0) + 1; if (!(e.id in L.firstFloor)) L.firstFloor[e.id] = w.t; }
        else L.done[e.id] = w.t;
      }
      // pop-in watch on every polled frame (a few ticks apart at most): a district building must never go from rubble /
      // site prep to complete, nor gain more than 2 storeys between two polls (a storey takes >= 3 s)
      const bk = CS.rebuildBook(w.city);
      for (const id of ids) {
        const b = w.city.buildings[id];
        const n = b.collapsed ? 0 : b.alive, pv = L.prev[id];
        if (pv !== undefined && n > pv.n) {
          const complete = n === b.floors;
          if ((complete && pv.n === 0 && b.floors > 1) || n - pv.n > 2) L.pops.push({ id, from: pv.n, to: n, floors: b.floors, t: +(w.t - L.t0).toFixed(2), dt: +(w.t - pv.t).toFixed(2) });
        }
        L.prev[id] = { n, t: w.t, st: bk.stage[id] };
      }
    }
    requestAnimationFrame(poll);
  };
  requestAnimationFrame(poll);
  return { levelled: ids.length, rank: T.rank, height: +T.height.toFixed(1), ax: +ax.toFixed(1), az: +az.toFixed(1),
           startR: +CS.rebuildStartR(w).toFixed(1), nearR: +CS.rebuildNearR(w).toFixed(1) };
}
"""

MOVE = r"""
([x, z]) => {
  const T = window.__BT__.world.titan;
  T.x = x; T.z = z; T.px = x; T.pz = z; T.vx = 0; T.vz = 0;
  return { tx: T.x, tz: T.z };
}
"""

AWAY = r"""
async () => {
  const w = window.__BT__.world, L = window.__LB__;
  const CS = await import('/src/city/citysim.ts');
  // the city point farthest from the district (a corner), at least 2.5 x startR away
  const bd = w.city.bounds;
  let best = null, bd2 = -1;
  for (const [x, z] of [[bd.minX + 40, bd.minZ + 40], [bd.minX + 40, bd.maxZ - 40], [bd.maxX - 40, bd.minZ + 40], [bd.maxX - 40, bd.maxZ - 40]]) {
    const d = Math.hypot(x - L.ax, z - L.az);
    if (d > bd2) { bd2 = d; best = [x, z]; }
  }
  return { x: best[0], z: best[1], dist: +bd2.toFixed(0), need: +(2.5 * CS.rebuildStartR(w)).toFixed(0) };
}
"""

STATE = r"""
async () => {
  const w = window.__BT__.world, L = window.__LB__;
  const CS = await import('/src/city/citysim.ts');
  const bk = CS.rebuildBook(w.city);
  let rubble = 0, prep = 0, rising = 0, mid = 0, topped = 0, abandoned = 0, popped = 0, fastest = 1e9;
  const midList = [];
  for (const id of L.ids) {
    const b = w.city.buildings[id], st = bk.stage[id];
    if (st === CS.RB_SCAFFOLD) prep++;
    else if (st === CS.RB_RISING) {
      rising++;
      if (!b.collapsed && b.alive < b.floors) { mid++; if (midList.length < 8) midList.push(`${id}:${b.alive}/${b.floors}`); }
    } else if (st === CS.RB_ABANDONED) abandoned++;
    else if (b.collapsed) rubble++;
    if (id in L.done) {
      topped++;
      const d = L.done[id] - (L.start[id] ?? -1e9);
      fastest = Math.min(fastest, d);
      if (d < 24) popped++;
    }
  }
  popped += L.pops.length;
  return { t: +(w.t - L.t0).toFixed(1), rubble, prep, rising, mid, topped, abandoned, popped, pops: L.pops.slice(0, 4), fastestTopOut: fastest < 1e9 ? +fastest.toFixed(1) : null,
           midSample: midList, crewsCity: bk.crews.length, stats: CS.rebuildStats(w), tx: +w.titan.x.toFixed(0), tz: +w.titan.z.toFixed(0) };
}
"""


def wait_sim(s, secs, poll_log=None):
    t0 = s.page.evaluate("() => window.__BT__.world.t")
    deadline = time.time() + max(60.0, secs * 6)
    nxt = 0.0
    while time.time() < deadline:
        time.sleep(0.25)
        t1 = s.page.evaluate("() => window.__BT__.world.t")
        if poll_log is not None and t1 - t0 >= nxt:
            st = s.page.evaluate(STATE)
            print("   away t+%5.1f %s" % (t1 - t0, json.dumps({k: st[k] for k in ("rubble", "prep", "rising", "mid", "topped", "popped", "crewsCity")})))
            nxt += poll_log
        if t1 - t0 >= secs:
            return True
    print("WARN: sim did not advance %.1f s in time" % secs)
    return False


def shot(s, n, label):
    p = os.path.join(OUT, "%s_%02d_%s.png" % (a.tag, n, label))
    s.screenshot(p)
    st = s.page.evaluate(STATE)
    pf = s.safe_js("() => { const p = window.__BT__.perf(); const st = window.__BT__.state(); return { fps: p.fps, p99: p.p99, draws: st.draws, tris: st.tris }; }")
    print("frame %02d %-10s %s %s %s" % (n, label, json.dumps(st), json.dumps(pf), p))
    return st


with common.Session(a, "leaveback") as s:
    url = common.build_url(a.base, autostart=1, dev=1, noslate=1, titan=a.titan, biome=a.biome, seed=a.seed, quality=a.quality)
    s.goto(url, 120)
    s.wait_bt(120)
    s.wait_screen(["play"], 120)
    deadline = time.time() + 120
    while time.time() < deadline:
        if s.safe_js("() => { const w = window.__BT__.world; return !!w && w.t > 1.5; }", default=False):
            break
        time.sleep(0.3)
    info = s.page.evaluate(SETUP, [a.rank, a.radius])
    print("setup", json.dumps(info))
    if a.zoomout > 0:
        s.page.mouse.move(640, 360)
        for _ in range(int(a.zoomout * 4)):
            s.page.mouse.wheel(0, 120); time.sleep(0.35)
    wait_sim(s, 2.0)
    n = 0
    shot(s, n, "levelled"); n += 1
    away = s.page.evaluate(AWAY)
    print("away point", json.dumps(away))
    s.page.evaluate(MOVE, [away["x"], away["z"]])
    wait_sim(s, 3.0)
    shot(s, n, "away"); n += 1
    wait_sim(s, max(0.0, a.away - 3.0), poll_log=10.0)
    st = s.page.evaluate(STATE)
    print("before return", json.dumps(st))
    s.page.evaluate(MOVE, [info["ax"], info["az"]])
    time.sleep(1.5)
    states = []
    for f in range(a.frames):
        states.append(shot(s, n, "back%02d" % f)); n += 1
        wait_sim(s, a.every)
    mids = [x["mid"] for x in states]
    pops = max(x["popped"] for x in states)
    print("RESULT mid-construction per return frame %s · popped %d · fastest top-out %s s" % (mids, pops, states[-1]["fastestTopOut"]))
    print("console errors:", [c for c in s.console if c[0] == "error"][:5], "page errors:", s.page_errors[:5])
