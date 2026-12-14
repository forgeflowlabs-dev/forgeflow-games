#!/usr/bin/env python
"""Critic: are gatekeeper telegraphs VISIBLE at Size V (EXTENDED COVERAGE rematch) — and at home for control?
Cheats only set state (gatesOpen / level / gateKill / finaleSkip / nextBossT); K is a real key. For each of the first
N boss telegraphs caught at 30-60 % windup: freeze, record the shape + its screen projection (camera.project) and
screenshot; then unfreeze."""
import argparse, json, os, sys, time
GAME = r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth"
sys.path.insert(0, os.path.join(GAME, "_harness"))
from common import Session, add_common_args, build_url, dismiss_slate, ensure_play  # noqa
HERE = os.path.dirname(os.path.abspath(__file__))

TG_JS = r"""
() => {
  const W = window.__BT__.world; if (!W) return null; const b = W.boss, T = W.titan; const c = window.__BTCAM__;
  const out = { t: W.t, boss: b && b.alive ? { id: b.id, role: b.role, slot: b.slot, H: b.data.H, x: b.x, z: b.z, attack: b.attack, introT: b.introT } : null,
                titan: { x: T.x, z: T.z, H: T.height, rank: T.rank }, tgs: [] };
  const proj = (x, z) => { if (!c) return null; const v = c.camera.position.clone(); v.set(x, 0, z); v.project(c.camera);
    return [Math.round((v.x + 1) / 2 * innerWidth), Math.round((1 - v.y) / 2 * innerHeight), +v.z.toFixed(3)]; };
  for (const tg of W.telegraphs) {
    if (!tg.alive || tg.owner !== 'boss' || tg.fired) continue;
    const s = tg.shape; const o = { id: tg.id, k: s.k, prog: +(tg.t / tg.windup).toFixed(2), windup: +tg.windup.toFixed(2), style: tg.style };
    if (s.k === 'lane') { o.len = s.len; o.w = s.w; o.a = proj(s.x, s.z); o.b = proj(s.x + Math.sin(s.dir) * s.len, s.z + Math.cos(s.dir) * s.len); }
    else if (s.k === 'circle' || s.k === 'ring') { o.r = s.r || s.r1; o.c = proj(s.x, s.z); o.edge = proj(s.x + (s.r || s.r1), s.z); }
    else if (s.k === 'cone') { o.r = s.r; o.c = proj(s.x, s.z); }
    else if (s.k === 'capsule') { o.a = proj(s.x0, s.z0); o.b = proj(s.x1, s.z1); o.r = s.r; }
    out.tgs.push(o);
  }
  out.titanPx = proj(T.x, T.z); out.bossPx = b ? proj(b.x, b.z) : null;
  return out;
}
"""


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument("--titan", default="molo")
    ap.add_argument("--biome", default="grideast")
    ap.add_argument("--seed", type=int, default=77)
    ap.add_argument("--mode", default="v", help="v = Size V rematch; home1/home2/home3 = that gatekeeper at home")
    ap.add_argument("--n", type=int, default=5)
    ap.add_argument("--tag", default="telev")
    args = ap.parse_args()
    args.base = "http://localhost:5285/"; args.no_serve = True
    out = os.path.join(HERE, args.tag); os.makedirs(out, exist_ok=True)
    logf = open(os.path.join(out, "log.txt"), "a", encoding="utf-8")
    t0 = time.time()

    def log(m):
        line = "[%6.1f] %s" % (time.time() - t0, m); print(line, flush=True); logf.write(line + "\n"); logf.flush()

    S = Session(args, "telev"); S.start()
    try:
        S.goto(build_url(args.base, dev=1, noslate=1, autostart=1, titan=args.titan, biome=args.biome, seed=args.seed))
        S.wait_bt(90)
        ok, scr = S.wait_screen(("play", "slate", "draft"), 90)
        if scr == "slate": dismiss_slate(S, 20)
        ensure_play(S, 20)
        S.cheat("god", True)
        if args.mode == "v":
            S.cheat("gatesOpen", 3)
            S.js("() => { window.__BT__.world.gates.mainEarliestT = 0; }")
            S.cheat("level", 34); time.sleep(0.4); ensure_play(S, 10)
            S.js("() => { const T = window.__BT__.world.titan; T.xp = Math.max(0, T.xpToNext - 1); }")
            S.cheat("xp", 2); time.sleep(0.3); ensure_play(S, 10)
            t_end = time.time() + 40
            while time.time() < t_end:
                g = S.safe_js(TG_JS) or {}
                bo = g.get("boss") or {}
                if bo.get("role") == "main" and (bo.get("introT") or 1) <= 0: break
                if S.screen() != "play": ensure_play(S, 5)
                time.sleep(0.3)
            log("city boss %s" % json.dumps((S.safe_js(TG_JS) or {}).get("boss")))
            S.cheat("gateKill"); time.sleep(1.5); S.cheat("finaleSkip")
            ok, scr = S.wait_screen(("end",), 40)
            log("end screen %s %s" % (ok, scr)); time.sleep(2.5)
            S.press("KeyK"); time.sleep(1.0); ensure_play(S, 20)
            S.js("() => { const W = window.__BT__.world; if (W.endless) W.endless.nextBossT = W.t + 1; }")
        elif args.mode == "v0":      # falsifier: Size V WITHOUT a runEnd (no clear, no KEEP GOING)
            S.cheat("gatesOpen", 3)
            ok, v = S.cheat("rank", 4); log("rank 4 -> %s %s" % (ok, v)); time.sleep(2.5); ensure_play(S, 10)
            ok, v = S.cheat("bossSpawn", "stencil1"); log("bossSpawn stencil1 -> %s %s" % (ok, v))
        else:
            slot = int(args.mode[-1])
            if slot > 1: S.cheat("gatesOpen", slot - 1)
            S.cheat("level", {1: 6, 2: 15, 3: 26}[slot]); time.sleep(0.4); ensure_play(S, 10)
            S.js("() => { const T = window.__BT__.world.titan; T.xp = Math.max(0, T.xpToNext - 1); }")
            S.cheat("xp", 2); time.sleep(0.3); ensure_play(S, 10)
        seen = set(); n = 0
        t_end = time.time() + 150
        while time.time() < t_end and n < args.n:
            if S.screen() != "play": ensure_play(S, 5); continue
            g = S.safe_js(TG_JS) or {}
            bo = g.get("boss") or {}
            if not bo or bo.get("role") != "gate" or (bo.get("introT") or 0) > 0:
                time.sleep(0.1); continue
            # stay near the rig so it attacks: walk toward it if far (real keys)
            cand = [q for q in g.get("tgs") or [] if 0.3 <= q["prog"] <= 0.6 and (bo.get("attack"), q["k"]) not in seen]
            if cand:
                S.release_all(); S.bt_call("freeze", True); time.sleep(0.9)
                g = S.safe_js(TG_JS) or {}
                n += 1
                p = os.path.join(out, "%02d_%s_%s_%s.png" % (n, bo.get("id"), bo.get("attack"), cand[0]["k"]))
                S.screenshot(p)
                seen.add((bo.get("attack"), cand[0]["k"]))
                log("SHOT %s t=%.1f boss %s titan %s titanPx %s bossPx %s tgs %s" % (os.path.basename(p), g.get("t"), json.dumps(bo), json.dumps(g.get("titan")),
                    g.get("titanPx"), g.get("bossPx"), json.dumps(g.get("tgs"))[:900]))
                S.bt_call("freeze", False)
                continue
            time.sleep(0.05)
        log("done n=%d" % n)
    finally:
        d = S.diagnostics()
        log("diag consoleErrors %d pageErrors %d" % (len(d["consoleErrors"]), len(d["pageErrors"])))
        S.close()


if __name__ == "__main__":
    main()
