"""Strike-frame timing of Ardit's authored attack / cast clips vs the moment the game applies the hit.
VALE (render/actors.ts IMPACT_AT = 0.4) warps each attack/cast clip so 40 % of its length lands on the sim impact:
attack = catalog attack.windup x (1 / attackSpeed); cast = the ability's castTime. The strike frame is measured on the
exported spear-tip path (v3_checks.json): the first frame that completes 95 % of the strike travel (thrust: forward;
Spire Strike: the drive DOWN after the lift; Muster: the raise UP), searched inside the strike phase (u <= 0.7)."""
import json, sys, numpy as np
from pathlib import Path
B = Path(__file__).resolve().parent.parent / "build" / (sys.argv[1] if len(sys.argv) > 1 else "ardit")   # FID (experiments)
cat = json.load(open(Path(__file__).resolve().parent.parent / "live/site/catalog/schema-1/pilot/catalog.json", encoding="utf-8"))
d = json.load(open(B / "v3_checks.json"))
aspd, wind = 0.64, 0.25
imp = {"attack1": wind / aspd, "attack2": wind / aspd, "cast_a1": 0.15, "cast_a2": 0.30, "cast_a3": 0.25, "cast_ult": 0.35}
axis = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, -1), "cast_a3": (2, -1), "cast_ult": (2, 1)}
rows = []
for r, e in imp.items():
    t = np.array(d[r]["tip_path"]); n = len(t) - 1; w = int(round(0.7 * n))
    ax, sg = axis[r]; s = sg * t[:, ax]
    lo = int(np.argmin(s[:w]))
    hi = lo + int(np.argmax(s[lo:w + 1]))
    k = next(i for i in range(lo, hi + 1) if s[i] - s[lo] >= 0.95 * (s[hi] - s[lo]))
    u = k / n; game = u / 0.4 * e
    rows.append(dict(clip=r, frames=n + 1, clip_s=round(n / 30, 3), strike_frame=k, strike_u=round(u, 3),
                     strike_travel_m=round(float(s[hi] - s[lo]), 2), strike_in_game_s=round(game, 3), expected_s=round(e, 3),
                     diff_ms=round((game - e) * 1000), one_frame_in_game_ms=round(e / 0.4 / n * 1000),
                     clip_end_in_game_s=round(e / 0.4, 3), attack_cycle_s=round(1 / aspd, 3) if r.startswith("attack") else None))
json.dump(rows, open(B / "timing_table.json", "w"), indent=1)
for x in rows:
    print(x)
