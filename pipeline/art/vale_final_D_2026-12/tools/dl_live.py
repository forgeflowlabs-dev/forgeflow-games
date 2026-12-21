"""Download the live VALE catalog + this job's fighters' live assets (models, portraits, splashes, icons) into live/.
Read-only fetch from the public CDN with a browser User-Agent (the CDN 403s without one). usage: python -I dl_live.py"""
import json, os, urllib.request
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
UA = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
FIDS = ("vashil", "tunlan", "rishal")
def get(u):
    return urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read()
b = get(CDN + "schema-1/2026.12.2/catalog.json")
open(os.path.join(P, "live", "catalog_2026.12.2.json"), "wb").write(b)
c = json.loads(b)
L = lambda x: x if isinstance(x, list) else list(x.values())
out = {}
def save(ref, name):
    if not ref: return
    ext = ref.rsplit(".", 1)[-1]; fn = os.path.join(P, "live", "old", f"{name}.{ext}")
    if not os.path.exists(fn): open(fn, "wb").write(get(CDN + ref))
    out[name] = ref
for f in L(c["fighters"]):
    if f["id"] in FIDS:
        save(f["art"].get("model"), f"{f['id']}_fighter_model")
        for k, v in f.items():
            if isinstance(v, str) and v.startswith("assets/"): save(v, f"{f['id']}_{k}")
        for k, v in f["art"].items():
            if isinstance(v, str) and v.startswith("assets/") and k != "model": save(v, f"{f['id']}_art_{k}")
for s in L(c["skins"]):
    if s["fighter"] in FIDS:
        for k, v in s.items():
            if isinstance(v, str) and v.startswith("assets/"): save(v, f"{s['id']}_{k}")
json.dump(out, open(os.path.join(P, "live", "old", "_refs.json"), "w"), indent=1)
print(json.dumps(out, indent=1))
