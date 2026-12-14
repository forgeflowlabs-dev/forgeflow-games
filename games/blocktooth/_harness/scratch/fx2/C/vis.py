"""Lane C visual checks (headed Chrome, 1280x720): the LIMIT LIFTED kill stamp at Size II/III and the dead city
boss's nameplate through the Size V finale. Setup by cheats (state only); shots are page screenshots incl. the DOM HUD.
    python _harness/scratch/fx2/C/vis.py --base http://localhost:5282/ --out _harness/scratch/fx2/C/vis
"""
import sys, os, json, time, argparse
sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", "..")))
from common import Session, add_common_args, build_url, ensure_play, dismiss_slate

ap = argparse.ArgumentParser(); add_common_args(ap)
ap.add_argument("--out", required=True)
ap.add_argument("--what", default="kill2,kill3,finale")
ap.add_argument("--titan", default="voltkite")
ap.add_argument("--biome", default="grideast")
a = ap.parse_args()
a.width, a.height = 1280, 720
os.makedirs(a.out, exist_ok=True)
s = Session(a, "visC"); s.start()
PLATE_JS = r"""() => { const q = (x) => document.querySelector(x); const L = q('.bt-bossbar');
  const vis = (e) => { if (!e) return false; const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05; };
  const r = L ? L.getBoundingClientRect() : null; const su = q('.bt-sizeup'); const sr = su ? su.getBoundingClientRect() : null;
  return { plate: vis(L) && !(L && L.classList.contains('bt-hidden')), plateRect: r ? [r.x|0, r.y|0, r.width|0, r.height|0] : null,
    name: q('.bt-boss-name') ? q('.bt-boss-name').textContent : null,
    sizeUp: vis(su) && !(su && su.classList.contains('bt-hidden')), sizeUpRect: sr ? [sr.x|0, sr.y|0, sr.width|0, sr.height|0] : null,
    finaleT: window.__BT__.world.gates.finaleT, t: window.__BT__.world.t }; }"""
GQ = "() => { const W = window.__BT__.world, b = W.boss; return { t: W.t, rank: W.titan.rank, boss: b ? { id: b.id, role: b.role, alive: b.alive, introT: b.introT } : null, g: { pending: W.gates.pending, active: W.gates.active } }; }"

def run(seed):
    s.goto(build_url(a.base, dev=1, noslate=1, autostart=1, titan=a.titan, biome=a.biome, seed=seed))
    s.wait_bt(90); ok, scr = s.wait_screen(("play", "slate", "draft"), 90)
    if scr == "slate": dismiss_slate(s, 20)
    ensure_play(s, 20); s.cheat("god", True); s.cheat("noSpawns", True); s.cheat("killAll")

def field(slot, lv_below, pred, tmo=20):
    s.cheat("level", lv_below); time.sleep(0.4); ensure_play(s, 10)
    s.js("() => { const T = window.__BT__.world.titan; T.xp = Math.max(0, T.xpToNext - 1); }")
    s.cheat("xp", 2); time.sleep(0.3); ensure_play(s, 10)
    q = s.js(GQ)
    if q["g"]["pending"] != slot and q["g"]["active"] != slot: s.cheat("gateLock", slot)
    s.cheat("noSpawns", False)
    t_end = time.time() + tmo
    while time.time() < t_end:
        q = s.js(GQ); b = q.get("boss") or {}
        if b.get("alive") and pred(b) and (b.get("introT") or 0) <= 0: break
        if s.screen() != "play": ensure_play(s, 5)
        time.sleep(0.15)
    s.cheat("noSpawns", True); s.cheat("killAll")
    return s.js(GQ)

rep = {}
try:
    for what in a.what.split(","):
        if what in ("kill2", "kill3"):
            slot, lv, gid = (2, 15, "cordon2") if what == "kill2" else (3, 26, "switchboard5")
            run(71 if what == "kill2" else 73)
            s.cheat("gatesOpen", slot - 1); time.sleep(0.3)
            q = field(slot, lv, lambda b: b.get("id") == gid)
            print(what, "fielded", json.dumps(q))
            time.sleep(1.0)
            s.cheat("gateKill")
            t0 = time.time()
            for dt in (0.12, 0.3, 0.55, 0.9, 1.3):
                while time.time() - t0 < dt: time.sleep(0.01)
                p = os.path.join(a.out, "%s_%s_+%.2fs.png" % (what, gid, dt))
                s.screenshot(p)
                rep["%s+%.2f" % (what, dt)] = s.js(PLATE_JS)
                print(what, dt, json.dumps(rep["%s+%.2f" % (what, dt)]))
        elif what == "finale":
            run(81)
            s.js("() => { window.__BT__.world.gates.mainEarliestT = 0; }")
            s.cheat("gatesOpen", 3); time.sleep(0.3)
            q = field(4, 34, lambda b: b.get("role") == "main", 25)
            print("finale fielded", json.dumps(q))
            time.sleep(1.0)
            s.cheat("gateKill")
            t0 = time.time()
            for dt in (0.3, 1.0, 1.7, 2.0, 2.6, 5.0):
                while time.time() - t0 < dt: time.sleep(0.01)
                p = os.path.join(a.out, "finale_+%.1fs.png" % dt)
                s.screenshot(p)
                rep["finale+%.1f" % dt] = s.js(PLATE_JS)
                print("finale", dt, json.dumps(rep["finale+%.1f" % dt]))
finally:
    json.dump(rep, open(os.path.join(a.out, "vis.json"), "w"), indent=1)
    print("diag", json.dumps({k: len(v) if isinstance(v, list) else v for k, v in (s.diagnostics() or {}).items()})[:400])
    s.close()
