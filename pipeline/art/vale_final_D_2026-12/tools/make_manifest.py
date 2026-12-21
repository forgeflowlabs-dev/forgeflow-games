"""art_manifest.json (2026-12-20): per fighter the final base GLB (release candidate), icon, suggested_art and every look's
model / portrait / splash as absolute paths. Refuses if any file is missing. usage: python -I make_manifest.py"""
import json, os
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RC = {"vashil": "_vashil_v5a/vashil_2k.glb", "tunlan": "_tunlan_v5c/tunlan_2k.glb", "rishal": "rishal/rishal_2k.glb"}
LOOKS = {"vashil": ["vashil_chalkline", "vashil_first_bell"], "tunlan": ["tunlan_noon_fair", "tunlan_lamplit"], "rishal": ["rishal_chalkline", "rishal_lamplit"]}
ART = json.load(open(os.path.join(P, "build", "suggested_art.json")))
A = lambda *x: os.path.normpath(os.path.join(P, *x))
m, miss = {}, []
for fid, rc in RC.items():
    base = A("..", "vale_meshy_fighters_D", "build", *rc.split("/"))
    looks = {f"{fid}_base": {"model": base, "portrait": A("images", f"{fid}_base_portrait.webp"), "splash": A("images", f"{fid}_base_splash.webp")}}
    for s in LOOKS[fid]:
        looks[s] = {"model": A(f"{s}.glb"), "portrait": A("images", f"{s}_portrait.webp"), "splash": A("images", f"{s}_splash.webp")}
    m[fid] = {"model": base, "icon": A("images", f"{fid}_icon.png"), "suggested_art": ART[fid], "looks": looks}
    for p in [m[fid]["model"], m[fid]["icon"]] + [v for l in looks.values() for v in l.values()]:
        if not os.path.exists(p): miss.append(p)
if miss: raise SystemExit("MISSING " + "\n".join(miss))
json.dump(m, open(A("art_manifest.json"), "w", encoding="utf-8"), indent=1)
print("ok", sum(1 + len(v["looks"]) * 3 for v in m.values()), "paths")
