# v71 critic: one-line summary of a crit71_bout.sh run. python crit71_sum.py <dir>
import sys, json, os
d = sys.argv[1]; L = json.load(open(os.path.join(d, "live.json")))
r = L.get("result", {}); ev = L["ev"]
c = lambda ty, k=None, v=None: sum(1 for e in ev if e["type"] == ty and (k is None or e.get(k) == v))
types = {}
for e in ev: types[e["type"]] = types.get(e["type"], 0) + 1
print(json.dumps({"verdict": r.get("verdict"), "t": r.get("t"), "php": r.get("php"), "errs": r.get("errs"), "menu": (r.get("menu") or "")[:160],
  "hitsBy": c("hit", "attacker", "player"), "hitsOn": c("hit", "target", "player"), "uncovered": c("uncovered"), "types": types,
  "hints": [h for h in L["hints"] if h.get("hint") or h.get("prompt")][:10]}))
