import json, sys, os
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shots", sys.argv[1])
L = json.load(open(os.path.join(d, "log.json")))
want = sys.argv[2] if len(sys.argv) > 2 else ""
for l in L["log"]:
    if l.get("none"): continue
    ca = l.get("ca") or []
    s = " | ".join("%s:%s" % (a["id"][:6], a.get("ovr") or a.get("play")) for a in ca if isinstance(a, dict))
    ph = " ".join("%s:%s:%s" % (f["id"][:6], f["phase"], f["hp"]) for f in l["f"])
    line = "#%s sheet %d t=%s %s  %s  || %s" % (l["tag"], 0, l.get("t"), l["state"], ph, s)
    if want in line: print(line)
print("errs", L["errs"][:5], "standIns", L["cast"].get("standIns"), "fallbacks", L["cast"].get("fallbacks"), "errors", L["cast"].get("errors"))
