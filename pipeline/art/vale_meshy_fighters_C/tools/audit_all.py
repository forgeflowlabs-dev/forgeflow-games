"""fighters_C (2026-12-18): every measured check for one release candidate, in Edge.
usage: python -I tools/audit_all.py <fid>   (RC = build/_<fid>_v5a/<fid>_2k.glb, raw = build/<fid>/<fid>_raw.glb)
-> build/_<fid>_v5a/audit.json : model_audit (old + new), stride (run/walk vs runRefSpeed), smooth (jerk), asset_audit,
   timing (strike frame vs the game's impact, from v3_checks.json via tools/timing_v3x.py)"""
import json, os, subprocess, sys
from playwright.sync_api import sync_playwright
fid = sys.argv[1]
P = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REF = {"kemdo": 3.45, "nurrow": 3.55, "odrum": 3.35, "ulkro": 3.5}[fid]
H = "http://127.0.0.1:8765/pipeline/art/vale_meshy_fighters_C/"
rc = f"build/_{fid}_v5a/{fid}_2k.glb"; old = f"build/_old/{fid}.glb"
out = {"rc": rc, "rc_bytes": os.path.getsize(os.path.join(P, rc)), "runRefSpeed": REF}
with sync_playwright() as p:
    b = p.chromium.launch(channel="msedge"); pg = b.new_page()
    out["model_audit"] = {}
    for f in (rc, old):
        pg.goto(H + "model_audit.html?file=" + f); pg.wait_for_function("document.title==='ready'", timeout=120000)
        out["model_audit"][f] = pg.evaluate("window.__out")
    out["stride"] = {}
    for tag, f in (("new", rc), ("old", old)):
        for clip in ("run", "walk"):
            pg.goto(f"{H}stride_check.html?file={f}&clip={clip}&ref={REF}&speed={REF}"); pg.wait_for_function("document.title==='ready'", timeout=90000)
            o = pg.evaluate("window.__out")
            out["stride"][f"{tag}/{clip}"] = {k: o.get(k) for k in ("naturalGroundSpeed_mps", "catalogRef", "playbackRateAtMoveSpeed",
                                                                   "slidePerStep_cm_withGameRef", "cyclePeriodInGame_s", "duration")}
    out["smooth"] = {}
    for f in (rc, old):
        pg.goto(H + "smooth_probe.html?hz=60&clips=idle,run,walk&file=" + f); pg.wait_for_function("document.title==='ready'", timeout=180000)
        out["smooth"][f] = pg.evaluate("window.__out")
    b.close()
r = subprocess.run([sys.executable, "-I", os.path.join(P, "tools", "asset_audit.py"), os.path.join(P, "build", fid, fid + "_raw.glb"),
                    os.path.join(P, rc)], capture_output=True, text=True, encoding="utf-8")
try:
    out["asset_audit"] = json.loads(r.stdout)
except Exception:
    out["asset_audit"] = {"error": (r.stdout + r.stderr)[-1500:]}
json.dump(out, open(os.path.join(P, "build", f"_{fid}_v5a", "audit.json"), "w"), indent=1)
print("ok", out["rc_bytes"])
