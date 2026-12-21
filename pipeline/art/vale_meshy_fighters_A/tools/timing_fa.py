"""fighters_A strike timing vs the moment the game applies the hit (render/actors.ts IMPACT_AT = 0.4 of the clip:
attack = catalog attack.windup / attackSpeed, cast = the ability's castTime). The strike frame is measured on the
exported weapon-tip path (v3_checks.json): the first frame completing 95 % of the strike travel along the clip's strike
axis (same axes the build's retime uses, v3x_weapons.STRIKE_AXES), searched inside u <= 0.7.
Clips with castTime 0 (instant) or no strike are listed with the reason.  usage: python tools/timing_fa.py <fid>"""
import json, sys, numpy as np
from pathlib import Path
F = sys.argv[1]
P = Path(__file__).resolve().parent.parent
cat = json.load(open(P / "live/site/catalog/schema-1/pilot/catalog.json", encoding="utf-8"))
fd = next(x for x in cat["fighters"] if x["id"] == F)
aspd, wind = fd["base"]["attackSpeed"], fd["attack"]["windup"]
AX = {"burdam": {"attack1": (2, -1), "attack2": (2, -1), "cast_a1": (2, -1), "cast_a3": (0, 1), "cast_ult": (2, -1)},
      "ervet": {"attack1": (2, -1), "attack2": (2, -1), "cast_a1": (0, 1), "cast_a3": (2, -1), "cast_ult": (2, 1)}}[F]
imp = {"attack1": wind / aspd, "attack2": wind / aspd}
for k, r in (("a1", "cast_a1"), ("a2", "cast_a2"), ("a3", "cast_a3"), ("ult", "cast_ult")):
    imp[r] = fd["kit"][k].get("castTime") or 0.0
d = json.load(open(P / "build" / F / "v3_checks.json"))
rows = []
for r, e in imp.items():
    if r not in AX:
        rows.append(dict(clip=r, note="no strike in this clip (instant cast %.2f s)" % e)); continue
    t = np.array(d[r]["tip_path"]); n = len(t) - 1; w = int(round(0.7 * n))
    ax, sg = AX[r]; s = sg * t[:, ax]
    lo = int(np.argmin(s[:w])); hi = lo + int(np.argmax(s[lo:w + 1]))
    k = next(i for i in range(lo, hi + 1) if s[i] - s[lo] >= 0.95 * (s[hi] - s[lo]))
    u = k / n; game = u / 0.4 * e; one = e / 0.4 / n
    rows.append(dict(clip=r, frames=n + 1, strike_frame=k, strike_u=round(u, 3), travel_m=round(float(s[hi] - s[lo]), 2),
                     strike_in_game_s=round(game, 3), expected_s=round(e, 3), diff_ms=round((game - e) * 1000),
                     one_frame_in_game_ms=round(one * 1000), within_one_frame=abs(game - e) <= one + 1e-6))
json.dump(rows, open(P / "build" / F / "timing_table.json", "w"), indent=1)
for x in rows: print(x)
