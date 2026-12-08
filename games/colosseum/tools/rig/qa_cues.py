# python qa_cues.py <dir>...  QA lane: which sound cues land on the frame of each sim event; doubles and misses.
import json, sys, collections
tab = collections.defaultdict(collections.Counter); n = collections.Counter(); dup = collections.Counter(); ex = {}
for D in sys.argv[1:]:
    d = json.load(open(D + "/rows.json"))
    for r in d["rows"]:
        types = tuple(sorted(set(e["type"] + (":" + e["kind"] if e.get("kind") else "") for e in r["ev"] if e["type"] not in ("swing",))))
        if not types and not any(e["type"] == "swing" for e in r["ev"]): continue
        key = " + ".join(types) if types else "swing"
        if any(e["type"] == "swing" for e in r["ev"]) and types: key = "swing + " + key
        n[key] += 1
        c = collections.Counter(r.get("sfx") or [])
        for cue, k in c.items():
            tab[key][cue] += 1
            if k > 1: dup[(key, cue)] += 1; ex[(key, cue)] = (D.split("/")[-1], r["t"])
for key in sorted(n, key=lambda k: -n[k]):
    print(f"{n[key]:4d}  {key:45s} ", dict(tab[key]))
print("DOUBLED cue on one frame:")
for (k, c), v in dup.items(): print("  ", v, "x", k, "->", c, "e.g.", ex[(k, c)])
