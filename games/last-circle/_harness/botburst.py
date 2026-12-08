#!/usr/bin/env python
"""botburst - are the bots' burst counters numbers, and does a bot that has fired a burst rifle still shoot?  (lane r5/bots, fix 1)

    python _harness/botburst.py --disk                                  # isla_viva seed 3 + deepwood seed 5, 360 s of match time each (~4-6 min)
    python _harness/botburst.py --disk --plant burst-object             # the planted fault: the burst count is the fire-mode OBJECT again - MUST FAIL
    python _harness/botburst.py --disk --runs 3:isla_viva --seconds 240

THE DEFECT (audit 2026-12, approach A fix 1). bots.js actEngage took a burst gun's count from def.burst, which for the burst rifle is the fire-mode
object {n: 3, gapS, delayS} (sim/royale.js WEAPONS.burst). It was stored in bb.burstLeft, one field per brain: from then on `burstLeft <= 0` and
`burstLeft > 0` were both false, the counter never reset, and the bot never fired an automatic gun (pistol, SMG, AR, LMG, burst rifle) from ENGAGE
again. 10-14 of 49 bots per real match were muted that way; nothing in the harness read it.

What is measured (whole standard bot matches, fastForward at 30 Hz with the kernel loop frozen; every brain read in the sim's own tick hook):
  burst-finite      every tick, every living brain: bb.burstLeft and bb.burstPause are finite numbers. Exactly 0 bad (brain, tick) samples.
  burst-exercised   the path was really taken: at least MIN_BURST_BOTS bots fired a burst rifle from ENGAGE at a man in reach (a probe that
                    never saw one is could-not-judge, never a pass)
  burst-fires-again the effect: AFTER a bot's first burst-rifle round, every 0.5 s sample in which it is in ENGAGE with its target in sight
                    (seen < 0.4 s ago, acquired > 1 s ago), inside the held gun's reach (bots.js fireRangeM), out of cover, holding a LOADED,
                    READY automatic or burst gun (fire auto / burst) - had a round fired in the previous 1.0 s in at least FIRE_SHARE of those
                    samples (n >= MIN_SAMPLES, else could-not-judge). The audit read 72-81 % for healthy bots and 1.3-3.8 % for muted ones
                    (real matches, 1 Hz) - the bar sits between.
  errors            0 page errors
  INFO: bots per run that fired the burst rifle, samples, the share, the worst bots (lowest share, n >= 10).

--plant burst-object (needs --disk / --rev): actEngage's burst count served as `def.burst || BURST_CLS.burst` again (the fire-mode object). The
self-heal stays in (it clears a non-number at the top of the frame; the object is stored again the same frame), so burst-finite and
burst-fires-again MUST both FAIL.

Exit 0 pass / 1 fail / 2 could-not-judge.
"""
from __future__ import annotations

import argparse
import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(1, os.path.join(os.path.dirname(os.path.abspath(__file__)), "p23"))   # p23lib (serve_patched)
import common as C  # noqa: E402

GATE = "botburst"
DEFAULT_RUNS = "3:isla_viva,5:deepwood"
MIN_BURST_BOTS = 3
MIN_SAMPLES = 100
FIRE_SHARE = 0.50
PLANTS = {
    "burst-object": [('const burstN = def.fire === "burst" ? burstCountOf(def) : BURST_CLS[def.cls];',
                      'const burstN = def.fire === "burst" ? (def.burst || BURST_CLS.burst) : BURST_CLS[def.cls];')],
}

WATCH_JS = r"""async (o) => {
  const C = window.__LC__, W = C.W, K = W.SIM;
  const lastShot = new Map();
  const emit = W.events.emit;
  W.events.emit = function (name, a1) { try { if (name === 'shotFired' && a1) lastShot.set(a1.id, W.t); } catch (e) {} return emit.apply(this, arguments); };
  const firstBurst = new Map();          // bot id -> W.t of its first burst-rifle round fired from ENGAGE at a man in reach
  const per = new Map();                 // bot id -> [samples, with a shot in the last 1 s]
  let bad = 0, badEx = [], ticks = 0, nextSample = 0;
  const reach = (d) => d ? (d.reachM > 0 ? d.reachM : d.falloff ? d.falloff[1] * 1.3 : 30) : 0;
  const prev = W._tickHook;
  W._tickHook = (W2) => {
    if (prev) prev(W2);
    ticks++;
    const sample = W.t >= nextSample;
    if (sample) nextSample = W.t + 0.5;
    for (const a of W.actors) {
      const b = a.brain;
      if (!b || !a.alive || a.netRemote) continue;
      const bb = b.bb;
      if (!Number.isFinite(bb.burstLeft) || !Number.isFinite(bb.burstPause)) {
        bad++; if (badEx.length < 8) badEx.push([a.id, +W.t.toFixed(2), typeof bb.burstLeft, typeof bb.burstPause]);
      }
      if (a.gliding || a.downed || b.state !== 'ENGAGE' || !bb.target) continue;
      const t = W.actorById.get(bb.target);
      if (!t || !t.alive || !a.weapon) continue;
      const d = K.WEAPONS[a.weapon.id];
      const dist = Math.hypot(t.pos.x - a.pos.x, t.pos.z - a.pos.z);
      const seen = W.t - bb.targetSeenT < 0.4;
      if (!d || !seen || dist >= reach(d)) continue;
      const ls = lastShot.get(a.id);
      if (a.weapon.id === 'burst' && ls != null && W.t - ls < 0.05 && !firstBurst.has(a.id)) firstBurst.set(a.id, W.t);
      if (!sample || !firstBurst.has(a.id) || W.t <= firstBurst.get(a.id) + 0.5) continue;
      if (!(d.fire === 'auto' || d.fire === 'burst')) continue;
      if (W.t - bb.acquireT <= 1.0 || (bb.coverState && bb.coverState !== 'NONE')) continue;
      if (a.weapon.state !== 'ready' || !(a.weapon.magAmmo > 0)) continue;
      let p = per.get(a.id); if (!p) { p = [0, 0]; per.set(a.id, p); }
      p[0]++; if (ls != null && W.t - ls <= 1.0) p[1]++;
    }
  };
  let n = 0;
  try {
    for (let el = 0; el < o.seconds; el += 1) { C.fastForward(1, o.step); n++; if (W.match && W.match.over) break; }
  } finally { W._tickHook = prev; W.events.emit = emit; }
  const rows = [...per.entries()].map(([id, p]) => [id, p[0], p[1]]);
  return { bad, badEx, ticks, simT: +W.t.toFixed(1), seconds: n, burstBots: firstBurst.size, rows,
           objectNow: W.actors.filter((a) => a.brain && typeof a.brain.bb.burstLeft === 'object').length };
}"""


def main_fn(v, args):
    runs = [(int(x.split(":")[0]), x.split(":")[1]) for x in args.runs.split(",") if x.strip()]
    v.data.update({"runs": runs, "seconds": args.seconds, "bars": {"minBurstBots": MIN_BURST_BOTS, "minSamples": MIN_SAMPLES, "fireShare": FIRE_SHARE}})
    print("%s: runs %s | %.0f s of match time each%s" % (GATE, args.runs, args.seconds, (" | PLANT " + args.plant) if args.plant else ""), flush=True)
    tot_bad, bad_ex, burst_bots, samples, shot, worst, out = 0, [], 0, 0, 0, [], []
    with C.Session(args, GATE, viewport={"width": 960, "height": 600}) as s:
        if args.plant:
            import p23lib  # noqa: E402
            v.data["plant"] = {"name": args.plant, "edits": p23lib.serve_patched(s, "runtime/3d/royale/bots.js", PLANTS[args.plant])}
        s.boot()
        s.freeze_loop()
        for sd, mp in runs:
            t0 = time.time()
            st = s.start_match(mode="standard", seed=sd, map_id=mp, enter=True)
            s.freeze_loop()
            r = s.js(WATCH_JS, {"seconds": args.seconds, "step": args.step})
            n_s = sum(x[1] for x in r["rows"]); n_f = sum(x[2] for x in r["rows"])
            tot_bad += r["bad"]; bad_ex += r["badEx"]; burst_bots += r["burstBots"]; samples += n_s; shot += n_f
            for x in r["rows"]:
                if x[1] >= 10:
                    worst.append((round(x[2] / x[1], 2), x[1], mp, sd, x[0]))
            out.append({"seed": sd, "map": mp, "simT": r["simT"], "ticks": r["ticks"], "bad": r["bad"], "burstBots": r["burstBots"],
                        "samples": n_s, "shot": n_f, "objectNow": r["objectNow"]})
            print("  %s seed %d: sim t %.0f s, %d ticks | non-finite burst counters %d (brains holding an OBJECT at the end: %d) | %d bots fired the burst rifle in reach | "
                  "after it: %d of %d samples shot within 1 s [%.0f s wall, load %s s]" % (
                      mp, sd, r["simT"], r["ticks"], r["bad"], r["objectNow"], r["burstBots"], n_f, n_s, time.time() - t0, st.get("load_s")), flush=True)
        errs = [e[1][:160] for e in s.page_errors][:4]
    v.data["perRun"] = out
    v.check("burst-finite", tot_bad == 0,
            "%d (brain, tick) samples with a non-finite bb.burstLeft / bb.burstPause%s" % (tot_bad, (": first %s" % bad_ex[:6]) if bad_ex else ""), "exactly 0")
    v.check("burst-exercised", True if burst_bots >= MIN_BURST_BOTS else None,
            "%d bots fired a burst rifle from ENGAGE at a man in reach" % burst_bots, ">= %d (fewer: the probe did not exercise the path)" % MIN_BURST_BOTS)
    share = shot / samples if samples else None
    v.check("burst-fires-again", (share >= FIRE_SHARE) if samples >= MIN_SAMPLES else None,
            "after their first burst-rifle round, bots in ENGAGE with the man seen, in reach, out of cover, a loaded ready auto / burst gun in hand: "
            "%d of %d samples had a round fired in the previous 1.0 s (%s)" % (shot, samples, ("%.1f %%" % (100 * share)) if share is not None else "n/a"),
            ">= %.0f %% (n >= %d)" % (100 * FIRE_SHARE, MIN_SAMPLES))
    v.info("worst bots", "lowest shares (share, samples, map, seed, bot): %s" % sorted(worst)[:8])
    v.check("errors", not errs, "page errors %s" % errs, "0")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    C.add_common_args(ap)
    ap.add_argument("--runs", default=DEFAULT_RUNS, help="seed:map list (default %(default)s)")
    ap.add_argument("--seconds", type=float, default=360.0, help="match seconds simulated per run")
    ap.add_argument("--step", type=float, default=1 / 30)
    ap.add_argument("--plant", default=None, choices=sorted(PLANTS), help="a planted fault served into bots.js (this gate must then FAIL); needs --disk / --rev")
    args = ap.parse_args()
    if args.plant and not (args.disk or getattr(args, "rev", None)):
        ap.error("--plant needs --disk or --rev")
    return C.run_gate(GATE, lambda v: main_fn(v, args), args)


if __name__ == "__main__":
    sys.exit(main())
