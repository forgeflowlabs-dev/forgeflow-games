# python qa_ev.py <shotdir>  - list sim events per captured frame (QA lane)
import json, sys
d = json.load(open(sys.argv[1] + "/rows.json"))
rows = {r["i"]: r for r in d["rows"]}
print("bout", d["bout"], "frames", len(d["index"]), "log", d["log"][:20])
for k, ix in enumerate(d["index"]):
    r = rows.get(ix["row"])
    if not r: continue
    evs = []
    for e in r["ev"]:
        s = e["type"]
        for key in ("move", "kind", "why", "step", "rule", "leak", "guarded", "upgrade", "windupT", "elapsed"):
            if key in e and e[key] not in (None, False): s += f":{key[0:3]}={e[key] if not isinstance(e[key], float) else round(e[key],2)}"
        s += "@" + str(e.get("id") or e.get("attacker") or "") + ">" + str(e.get("target") or "")
        evs.append(s)
    if evs or r.get("sfx") or r.get("fx"):
        ph = " ".join(f"{f['id'][:6]}:{f['ph']}/{f.get('clip','')}" for f in r["f"])
        print(k, round(r["t"], 3), "|", " ".join(evs), "| sfx", r.get("sfx"), "fx", r.get("fx"), "|", ph)
