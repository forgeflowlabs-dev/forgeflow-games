#!/usr/bin/env python
"""Does the CUTTING YOU OFF subtitle ever show after a gateReposition? (read-only diag)
Setup by cheats (level + xp -> real lock -> STENCIL-1 or CORDON-2), god on; then real keys run straight away.
A world.events push-hook stamps every gateReposition with the tick; a per-rAF watcher records b.attack and
b.subtitle for 2 s after each one."""
import argparse, json, math, os, sys, time
GAME = r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
sys.path.insert(0, os.path.join(GAME, "_harness"))
from common import Session, add_common_args, build_url, dismiss_slate, ensure_play, world_to_keys  # noqa
HERE = os.path.dirname(os.path.abspath(__file__))

HOOK = r"""
() => { const W = window.__BT__.world; const K = window.__CO__ = { rep: [], obs: [] };
  const orig = Array.prototype.push;
  W.events.push = function (...a) { for (const e of a) if (e && e.type === 'gateReposition') K.rep.push({ tick: W.tick, t: W.t, attack: W.boss && W.boss.attack, stack: (new Error()).stack.split('\n').slice(2, 5).join(' | ') }); return orig.apply(this, a); };
  const f = () => { const b = W.boss; if (b && b.alive && K.rep.length) { const last = K.rep[K.rep.length - 1]; if (W.t - last.t < 2.0) K.obs.push([+(W.t - last.t).toFixed(2), b.attack, b.subtitle]); }
    requestAnimationFrame(f); }; requestAnimationFrame(f); return true; }
"""


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--slot", type=int, default=1)
    ap.add_argument("--budget", type=float, default=50)
    args = ap.parse_args()
    args.base = "http://localhost:5285/"; args.no_serve = True
    S = Session(args, "co"); S.start()
    try:
        S.goto(build_url(args.base, dev=1, noslate=1, autostart=1, titan="molo", biome="grideast", seed=41))
        S.wait_bt(90); ok, scr = S.wait_screen(("play", "slate", "draft"), 90)
        if scr == "slate": dismiss_slate(S, 20)
        ensure_play(S, 20)
        S.js(HOOK)
        if args.slot > 1: S.cheat("gatesOpen", args.slot - 1)
        S.cheat("level", {1: 6, 2: 15, 3: 26}[args.slot]); time.sleep(0.5); ensure_play(S, 8)
        S.js("() => { const T = window.__BT__.world.titan; T.xp = T.xpToNext - 1; }"); S.cheat("xp", 2); time.sleep(0.3); ensure_play(S, 8)
        t_end = time.time() + 30
        while time.time() < t_end:
            st = S.state() or {}; b = st.get("boss") or {}
            if b.get("alive") and (b.get("introT") or 0) <= 0: break
            ensure_play(S, 3); time.sleep(0.2)
        S.cheat("god", True)
        t_end = time.time() + args.budget
        while time.time() < t_end:
            if S.screen() != "play": ensure_play(S, 3); continue
            g = S.js("() => { const W = window.__BT__.world, T = W.titan, b = W.boss; const B = W.city.bounds; return {tx: T.x, tz: T.z, bx: b.x, bz: b.z, H: b.data.H, B}; }")
            dx, dz = g["tx"] - g["bx"], g["tz"] - g["bz"]; d = math.hypot(dx, dz) or 1; ux, uz = dx / d, dz / d
            B = g["B"]; e = 3 * g["H"]
            if g["tx"] < B["minX"] + e: ux += 1.2
            if g["tx"] > B["maxX"] - e: ux -= 1.2
            if g["tz"] < B["minZ"] + e: uz += 1.2
            if g["tz"] > B["maxZ"] - e: uz -= 1.2
            S.hold(world_to_keys(ux, uz) or {"KeyW"}); time.sleep(0.08)
        S.release_all()
        K = S.js("() => window.__CO__")
        print("gateReposition events: %d" % len(K["rep"]))
        for r in K["rep"][:6]: print("  REP tick %s t %.2f attack %s  from: %s" % (r["tick"], r["t"], r["attack"], r["stack"][:300]))
        subs = {}
        for o in K["obs"]: subs[o[2]] = subs.get(o[2], 0) + 1
        print("subtitles seen per rAF within 2 s after a reposition:", json.dumps(subs))
        print("attacks seen:", json.dumps(sorted(set(str(o[1]) for o in K["obs"]))))
    finally:
        S.close()


if __name__ == "__main__":
    main()
