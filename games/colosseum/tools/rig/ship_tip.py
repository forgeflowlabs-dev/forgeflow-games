"""python ship_tip.py <run>... : for every polearm thrust HIT (attacker carries 'tip'), how far the
point is past the target's body along the attacker->target line on the hit frame and the next two
(positive = through him). Ship-screen lane (the levelled jab at ~1 m)."""
import sys, os, json, math
HERE = os.path.dirname(os.path.abspath(__file__))
for L in sys.argv[1:]:
    rows = json.load(open(os.path.join(HERE, "shots", "ship_screen", "runs", L, "rows.json")))["rows"]
    for i, r in enumerate(rows):
        for e in r["ev"]:
            if e["type"] != "hit" or e.get("move") != "thrust": continue
            out = []
            for k in range(3):
                if i + k >= len(rows): break
                F = {f["id"]: f for f in rows[i + k]["f"]}
                a, t = F.get(e["attacker"]), F.get(e["target"])
                if not a or not t or "tip" not in a or "hips" not in t: continue
                lx, lz = t["x"] - a["x"], t["z"] - a["z"]; D = math.hypot(lx, lz); ux, uz = lx / D, lz / D
                tip = a["tip"]; body = (t["hips"][0] - a["x"]) * ux + (t["hips"][2] - a["z"]) * uz
                out.append(round((tip[0] - a["x"]) * ux + (tip[2] - a["z"]) * uz - body, 3))
            F = {f["id"]: f for f in r["f"]}
            a, t = F.get(e["attacker"]), F.get(e["target"])
            print(L, r["t"], e["attacker"][:16], "dist %.2f" % math.hypot(t["x"] - a["x"], t["z"] - a["z"]), "tip past body (m), hit frame +2:", out)
