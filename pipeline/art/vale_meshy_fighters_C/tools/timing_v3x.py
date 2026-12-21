"""Strike / release timing of the v3x fighters (Lisvel, Dunsom) vs the moment the game applies the hit.
VALE (render/actors.ts IMPACT_AT = 0.4) warps each attack/cast clip so 40 % of its length lands on the sim impact:
attack = catalog attack.windup / attackSpeed; cast = the ability's castTime (catalog, local pilot copy).
Dunsom (crook): the strike frame is measured on the exported hook-tip path (v3_checks.json) as in timing_table.py:
the first frame completing 95 % of the forward travel (Draw In: the haul BACK; Step Through Dusk: the plant DOWN).
Lisvel (bow): the bow tip barely moves at the release (the bow arm is held steady by design), so the release is the
authored key u = 0.40 snapped to the exported 30 fps frame grid; the table shows that frame's time in game.
usage: python -I tools/timing_v3x.py lisvel|dunsom"""
import json, sys, numpy as np
from pathlib import Path
F = sys.argv[1]
P = Path(__file__).resolve().parent.parent
B = P / "build" / F
cat = json.load(open(P / "live/site/catalog/schema-1/pilot/catalog.json", encoding="utf-8"))
fd = next(x for x in cat["fighters"] if x["id"] == F)
aspd, wind = fd["base"]["attackSpeed"] if "attackSpeed" in fd["base"] else fd["attack"]["speed"], fd["attack"]["windup"]
kit = fd["kit"]
imp = {"attack1": wind / aspd, "attack2": wind / aspd}
for k, r in (("a1", "cast_a1"), ("a2", "cast_a2"), ("a3", "cast_a3"), ("ult", "cast_ult")):
    imp[r] = kit[k].get("castTime") or 0.0
d = json.load(open(B / "v3_checks.json"))
axis = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, 1), "cast_a2": (1, -1), "cast_a3": (2, -1), "cast_ult": (1, -1)}
# fighters_C: the strike = the tip's travel along the axis the authored key drives (1 = forward is -y, 2 = up is +z)
AXES_C = {"kemdo": {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, 1), "cast_a3": (2, -1), "cast_ult": (1, -1)},
          # Nurrow (reverse grip): the striking end is the blade POINT = the weapon's bottom (butt_path); her W dart is
          # thrown by the free LEFT hand (free_hand_path). (path, axis, sign): forward = -y, down = -z
          "nurrow": {"attack1": ("butt_path", 1, -1), "attack2": ("butt_path", 1, -1), "crit": ("butt_path", 1, -1),
                     "cast_a1": ("butt_path", 2, 1), "cast_a2": ("free_hand_path", 1, -1),
                     "cast_a3": ("butt_path", 1, -1), "cast_ult": ("butt_path", 1, -1)},
          # Odrum: every throw is the ladle CUP (top) lobbed forward; W sweeps the cup from his right across to his left (+x)
          "odrum": {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (0, 1), "cast_a3": (2, 1),
                    "cast_ult": (1, -1)},
          # Ulkro: the dart point (top) driven forward in the throws; W is a held pose (rises); R lifts it overhead
          "ulkro": {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (2, 1), "cast_a3": (1, -1),
                    "cast_ult": (2, 1)}}
axis = AXES_C.get(F, axis)
if "crit" in axis:
    imp["crit"] = wind / aspd
rows = []
for r, e in imp.items():
    if r not in d or d[r].get("tip_path") is None:
        rows.append(dict(clip=r, note="not authored (Mixamo base clip, weapon arm locked)", expected_s=round(e, 3)))
        continue
    t = np.array(d[r]["tip_path"]); n = len(t) - 1
    if F == "lisvel":
        k = int(round(0.40 * n)); travel = None
    else:
        spec = axis[r]
        if len(spec) == 3:
            t = np.array(d[r][spec[0]]); spec = spec[1:]
        w = int(round(0.7 * n)); ax, sg = spec; s = sg * t[:, ax]
        lo = int(np.argmin(s[:w])); hi = lo + int(np.argmax(s[lo:w + 1]))
        k = next(i for i in range(lo, hi + 1) if s[i] - s[lo] >= 0.95 * (s[hi] - s[lo]))
        travel = round(float(s[hi] - s[lo]), 2)
    u = k / n
    game = u / 0.4 * e
    rows.append(dict(clip=r, frames=n + 1, strike_frame=k, strike_u=round(u, 3), strike_travel_m=travel,
                     strike_in_game_s=round(game, 3), expected_s=round(e, 3), diff_ms=round((game - e) * 1000),
                     one_frame_in_game_ms=round(e / 0.4 / n * 1000) if e else 0,
                     note="castTime 0: the game plays the clip as instant feedback, no impact moment" if not e else ""))
json.dump(rows, open(B / "timing_table.json", "w"), indent=1)
for x in rows:
    print(x)
