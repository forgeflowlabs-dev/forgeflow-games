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
cat = json.load(open(P / "live/catalog.json", encoding="utf-8"))   # fighters_D: the live catalog (our three are not in the pilot copy)
fd = next(x for x in cat["fighters"] if x["id"] == F)
aspd, wind = fd["base"]["attackSpeed"] if "attackSpeed" in fd["base"] else fd["attack"]["speed"], fd["attack"]["windup"]
kit = fd["kit"]
imp = {"attack1": wind / aspd, "attack2": wind / aspd}
for k, r in (("a1", "cast_a1"), ("a2", "cast_a2"), ("a3", "cast_a3"), ("ult", "cast_ult")):
    imp[r] = kit[k].get("castTime") or 0.0
d = json.load(open(B / "v3_checks.json"))
# 2026-12-18 Rishal: the crit clip lands like an attack; cuts made by the LEFT knife read its tip path (v3_checks _left)
if F == "rishal":
    imp["crit"] = wind / aspd
    LEFT = {"attack2", "cast_a2"}
    for r in LEFT:
        if r in d.get("_left", {}):
            d[r] = d["_left"][r]
axis = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, 1), "cast_a2": (1, -1), "cast_a3": (2, -1), "cast_ult": (1, -1)}
# fighters_D: Vashil every strike ends FORWARD at the target; E sweeps from his right (-X) across to the left (+X)
if F == "tunlan": axis = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, -1), "cast_a3": (2, 1), "cast_ult": (1, -1)}   # 2026-12-18: forward strikes; E = lantern thrust UP
if F == "rishal": axis = {"attack1": (1, -1), "attack2": (1, -1), "crit": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, -1), "cast_a3": (1, -1), "cast_ult": (1, -1)}   # every cut sweeps the knife tip forward through the target
if F == "vashil": axis = {"attack1": (1, -1), "attack2": (1, -1), "cast_a1": (1, -1), "cast_a2": (1, -1), "cast_a3": (0, 1), "cast_ult": (1, -1)}
rows = []
for r, e in imp.items():
    if r not in d or d[r].get("tip_path") is None:
        rows.append(dict(clip=r, note="not authored (Mixamo base clip, weapon arm locked)", expected_s=round(e, 3)))
        continue
    t = np.array(d[r]["tip_path"]); n = len(t) - 1
    if F == "lisvel":
        k = int(round(0.40 * n)); travel = None
    else:
        w = int(round(0.7 * n)); ax, sg = axis[r]; s = sg * t[:, ax]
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
