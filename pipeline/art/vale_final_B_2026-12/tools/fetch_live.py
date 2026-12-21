import json, subprocess, os, sys
o = sys.argv[1]
c = json.load(open(os.path.join(o, "live", "cat", "catalog.json"), encoding="utf-8"))
ua = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0"
base = "https://forgeflow-games-cdn.isimcha85.workers.dev/vale/catalog/"
want = {}
for f in c["fighters"]:
    if f["id"] in ("sukri", "ilsheta", "marund"):
        for k in ("portrait", "splash", "icon", "model"):
            want[f"{f['id']}_art_{k}"] = f["art"][k]
for s in c["skins"]:
    if s["fighter"] in ("sukri", "ilsheta", "marund"):
        for k in ("portrait", "splash", "model"):
            want[f"{s['id']}_{k}"] = s[k]
os.makedirs(os.path.join(o, "live", "img"), exist_ok=True)
for name, ref in want.items():
    ext = ref.rsplit(".", 1)[1]
    dst = os.path.join(o, "live", "img", f"{name}.{ext}")
    if not os.path.exists(dst):
        subprocess.run(["curl.exe", "-s", "-A", ua, "-o", dst, base + ref], check=True)
    print(name, ref, os.path.getsize(dst))
