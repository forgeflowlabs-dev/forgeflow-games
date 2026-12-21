"""fighters_B strike timing: python -I timing_fb.py <fid>. The game warps each attack/cast clip so 40 % of it lands on
the sim impact (attack: windup / attackSpeed, cast: castTime; catalog _cat/catalog.json). Weapon strikes are measured on
the exported weapon-tip path (v3_checks.json): the first frame completing 95 % of the strike travel along the clip's
strike axis inside u <= 0.7. Clips whose strike is the FREE hand or the body (no weapon travel) are reported at their
authored key (u = 0.42, v3x SK)."""
import json, sys, numpy as np
from pathlib import Path
fid = sys.argv[1]; H = Path(__file__).resolve().parent.parent; B = H / "build" / fid
cat = json.load(open(H / "_cat/catalog.json", encoding="utf-8")); F = next(f for f in cat["fighters"] if f["id"] == fid)
d = json.load(open(B / "v3_checks.json"))
asp = F["base"]["attackSpeed"]; imp = {"attack1": F["attack"]["windup"] / asp, "attack2": F["attack"]["windup"] / asp}
for k, r in (("a1", "cast_a1"), ("a2", "cast_a2"), ("a3", "cast_a3"), ("ult", "cast_ult")):
    imp[r] = F["kit"][k]["castTime"]
imp["crit"] = imp["attack1"]   # 2026-12-18 Ilsheta: crit is an attack clip (same windup)
AX = json.loads(sys.argv[2]) if len(sys.argv) > 2 else {}   # role -> [axis index, sign] | "key"
rows = []
for r, e in imp.items():
    if r not in d or not d[r].get("tip_path"):
        continue
    t = np.array(d[r]["tip_path"]); n = len(t) - 1
    how = AX.get(r, [1, -1])
    if how == "key" or e == 0:
        k = round(0.42 * n); travel = None
    else:
        w = int(round(0.7 * n)); ax, sg = how; s = sg * t[:, ax]
        lo = int(np.argmin(s[:w])); hi = lo + int(np.argmax(s[lo:w + 1]))
        k = next(i for i in range(lo, hi + 1) if s[i] - s[lo] >= 0.95 * (s[hi] - s[lo])); travel = round(float(s[hi] - s[lo]), 2)
    u = k / n; game = u / 0.4 * e if e else 0.0
    one = (e / 0.4 / n * 1000) if e else 0
    rows.append(dict(clip=r, frames=n + 1, strike_frame=k, strike_u=round(u, 3), measured="key" if travel is None else "weapon tip",
                     strike_travel_m=travel, strike_in_game_s=round(game, 3), expected_s=round(e, 3),
                     diff_ms=round((game - e) * 1000), one_frame_in_game_ms=round(one), within_one_frame=abs(game - e) * 1000 <= one + 0.5))
json.dump(rows, open(B / "timing_table.json", "w"), indent=1)
for x in rows: print(x)
