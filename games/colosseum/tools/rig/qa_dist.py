# python qa_dist.py <dir> a b  - per frame sim distance + hips distance between first two fighters
import json, sys, math
d = json.load(open(sys.argv[1] + "/rows.json")); rows = {r["i"]: r for r in d["rows"]}
a, b = int(sys.argv[2]), int(sys.argv[3])
for k in range(a, b + 1, 2):
    r = rows[d["index"][k]["row"]]; f = r["f"]
    p, o = f[0], f[1]
    sd = math.hypot(p["x"] - o["x"], p["z"] - o["z"])
    hd = math.hypot(p["hips"][0] - o["hips"][0], p["hips"][2] - o["hips"][2]) if p.get("hips") and o.get("hips") else None
    print(k, round(r["t"], 2), "sim %.2f hips %s" % (sd, hd and round(hd, 2)), p["ph"], p.get("clip"), "|", o["ph"], o.get("clip"))
