"""VALE Meshy pilot v4 (BUILD_SPEC_2026-12-16.md): ONE pilot fighter, multi-view reference -> meshy-7.5 4K.

usage:
  python meshy_v4.py balance
  python meshy_v4.py i2i <name> <prompt_file> <ref.png> [ref2 ...]     Meshy image-to-image nano-banana-2 (bake-off)
  python meshy_v4.py multi3d <fid> <front> <v2> [<v3> <v4>]            Multi-Image-to-3D, spec settings
  python meshy_v4.py rigcheck <fid> | rig <fid> | remesh <fid> <polys> | retexture <fid> <style.png>
  python meshy_v4.py get <kind> <task_id>                               free: re-read a task (consumed_credits)

Budget (coordinator 2026-12-16): this pilot fighter's cap is 90 credits INCLUDING the bake-off and one Retexture.
Spend is measured live: start balance recorded at the first paid call of the pilot; every paid call does a live
balance check first and is ledgered to state/usage/meshy_3d.jsonl, then its consumed_credits is recorded when it ends.
Key read from api_config.json meshy.api_key; never printed.
"""
import base64, json, os, sys, time, urllib.error, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
OUT = HERE / "meshy" / "v4"
LEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\meshy_3d.jsonl")
STATE = OUT / "_state.json"
CAP = 360   # fighters_A batch (burdam, ervet, hesmi), 2026-12-17: 120 per fighter; spend counted from THIS state file (the balance is shared with 3 parallel agents)
CHAR_CAP = {"burdam": 120, "ervet": 120, "hesmi": 120}   # per fighter this round; counts every task whose char starts with the name
ROUND2_START = "2026-12-17T00:00:00"
API = "https://api.meshy.ai"
KEY = json.loads((Path(os.path.expandvars("%APPDATA%")) / "Nomi" / "api_config.json").read_text(encoding="utf-8"))["meshy"]["api_key"]
# list prices (docs.meshy.ai/en/api/pricing, read 2026-12-16); the gate uses these, the ledger records the real value
EST = {"animate": 3, "i2i": 6, "multi3d": 45, "i23d": 15, "rigcheck": 1, "rig": 5, "remesh": 5, "retexture": 10}
HEIGHT = {"burdam": 2.16, "ervet": 2.15, "hesmi": 2.30}   # catalog art.height (m), as meshy_pilot.py


def api(path, body=None, method=None):
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(4):
        req = urllib.request.Request(API + path, data=data, method=method or ("POST" if data else "GET"),
                                     headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
        try:
            return json.loads(urllib.request.urlopen(req, timeout=120).read().decode())
        except urllib.error.HTTPError as e:
            msg = e.read().decode()[:600]
            if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                time.sleep(2 ** (attempt + 1)); continue
            raise SystemExit(f"HTTP {e.code} on {path}: {msg}")
        except urllib.error.URLError:
            if attempt < 3:
                time.sleep(2 ** (attempt + 1)); continue
            raise


def st_load():
    return json.loads(STATE.read_text(encoding="utf-8")) if STATE.exists() else {"tasks": []}


def st_save(s):
    OUT.mkdir(parents=True, exist_ok=True)
    STATE.write_text(json.dumps(s, indent=1), encoding="utf-8")


def ledger(e):
    with LEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps(e) + "\n")


def balance():
    return api("/openapi/v1/balance")["balance"]


def paid(kind, fid, path, body, note=""):
    s = st_load()
    bal = balance()
    s.setdefault("start_balance", bal)
    # fighters_A: the account balance is shared with other agents, so this batch's spend is the sum of its own tasks
    spent = sum((r.get("consumed_credits") if r.get("consumed_credits") is not None else r["est_credits"])
                for r in s["tasks"] if r.get("status") != "FAILED")
    if spent + EST[kind] > CAP:
        raise SystemExit(f"BUDGET STOP: pilot spent {spent}, next {kind} est {EST[kind]}, cap {CAP}")
    for c, cap in CHAR_CAP.items():
        if fid.startswith(c):
            used = sum((r.get("consumed_credits") if r.get("consumed_credits") is not None else r["est_credits"])
                       for r in s["tasks"] if r["char"].startswith(c) and r["ts"] >= ROUND2_START and r.get("status") != "FAILED")
            if used + EST[kind] > cap:
                raise SystemExit(f"BUDGET STOP: {c} used {used}, next {kind} est {EST[kind]}, cap {cap}")
    tid = api(path, body)["result"]
    e = {"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "game": "vale", "batch": "fighters_A", "op": f"pilot_v4_{kind}", "char": fid,
         "task_id": tid, "est_credits": EST[kind], "balance_before": bal, "pilot_spent_before": spent, "note": note}
    ledger(e); s["tasks"].append({**e, "path": path}); st_save(s)
    print(f"[{kind}] task {tid} (balance {bal}, pilot spent so far {spent})", flush=True)
    return tid


def poll(kind, tid, label):
    last = None; t0 = time.time()
    while time.time() - t0 < 3600:
        t = api(f"/openapi/v1/{kind}/{tid}")
        stt, p = t.get("status"), t.get("progress", 0)
        if (stt, p) != last:
            print(f"  {label}: {stt} {p}%", flush=True); last = (stt, p)
        if stt in ("SUCCEEDED", "FAILED", "CANCELED", "EXPIRED"):
            s = st_load()
            for r in s["tasks"]:
                if r["task_id"] == tid:
                    r["status"] = stt; r["consumed_credits"] = t.get("consumed_credits")
            st_save(s)
            ledger({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "game": "vale", "op": f"pilot_v4_{label}_done",
                    "task_id": tid, "status": stt, "consumed_credits": t.get("consumed_credits"), "balance_after": balance()})
            if stt != "SUCCEEDED":
                raise SystemExit(f"{label} {stt}: {json.dumps(t.get('task_error'))[:400]}")
            return t
        time.sleep(10)
    raise SystemExit(f"{label} timed out (task {tid} still running; resume with: get {kind} {tid})")


def dl(url, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"}), timeout=300).read())
    print("  saved", dst, dst.stat().st_size, flush=True)


def uri(p):
    b = Path(p).read_bytes()
    m = "image/png" if str(p).lower().endswith(".png") else "image/jpeg"
    return f"data:{m};base64," + base64.b64encode(b).decode()


def task_of(fid, kind):
    for r in reversed(st_load()["tasks"]):
        if r["char"] == fid and r["op"] == f"pilot_v4_{kind}" and r.get("status") == "SUCCEEDED":
            return r["task_id"]
    raise SystemExit(f"no succeeded {kind} task for {fid}")


def main():
    cmd = sys.argv[1]
    if cmd == "balance":
        print(balance(), st_load().get("start_balance")); return
    if cmd == "get":
        t = api(f"/openapi/v1/{sys.argv[2]}/{sys.argv[3]}")
        print(json.dumps({k: t.get(k) for k in ("status", "progress", "consumed_credits", "task_error")})); return
    if cmd == "i2i":
        name, pf, refs = sys.argv[2], sys.argv[3], sys.argv[4:]
        body = {"ai_model": "nano-banana-2", "prompt": Path(pf).read_text(encoding="utf-8").strip()[:2000],
                "reference_image_urls": [uri(r) for r in refs], "aspect_ratio": "3:4", "remove_background": False}
        tid = paid("i2i", name.split("_")[1] if "_" in name else name, "/openapi/v1/image-to-image", body, note=name)
        t = poll("image-to-image", tid, "i2i")
        for k, u in enumerate(t.get("image_urls") or []):
            dl(u, HERE / "concepts" / "views" / f"{name}{'' if k == 0 else '_' + str(k)}.png")
        return
    fid = sys.argv[2]
    d = OUT / fid
    if cmd == "multi3d":
        imgs = sys.argv[3:]
        tp = (d / "texture_prompt.txt")
        body = {"image_urls": [uri(i) for i in imgs], "ai_model": "meshy-7.5", "geometry_resolution": "4k",
                "should_texture": True, "enable_pbr": True, "texture_resolution": "4k", "image_enhancement": False,
                **({} if os.environ.get("NOPOSE") == "1" else {"pose_mode": "a-pose"}),   # route B: pose_mode omitted
                **({"add_low_poly": True, "low_poly_detail": "high"} if os.environ.get("LOWPOLY") == "1" else {}),   # owner: do not pay +10; Remesh keeps the 4K textures
                "target_formats": ["glb"], "multi_view_thumbnails": True}
        if tp.exists():
            body["texture_prompt"] = tp.read_text(encoding="utf-8").strip()[:800]
        tid = paid("multi3d", fid, "/openapi/v1/multi-image-to-3d", body, note=" | ".join(Path(i).name for i in imgs))
        t = poll("multi-image-to-3d", tid, "multi3d")
        (d / "multi3d_task.json").write_text(json.dumps(t, indent=1), encoding="utf-8")
        mu = t.get("model_urls") or {}
        if mu.get("glb"): dl(mu["glb"], d / "high.glb")
        lp = t.get("low_poly") or {}
        if (lp.get("model_urls") or {}).get("glb"): dl(lp["model_urls"]["glb"], d / "low.glb")
        for k, u in (t.get("thumbnail_urls") or {}).items(): dl(u, d / f"thumb_{k}.png")
        for k, v in t.items():   # the low-poly output: field name read from the task, not assumed
            if "low" in k.lower() and isinstance(v, dict) and v.get("glb"):
                dl(v["glb"], d / "low.glb")
        for i, u in enumerate(t.get("texture_urls") or []):
            for kk, uu in (u or {}).items():
                dl(uu, d / "tex" / f"{i}_{kk}.png")
        return
    if cmd == "i23d":    # route A prop: single image, smart topology, 4K PBR texture
        img = sys.argv[3]
        tp = d / "texture_prompt.txt"
        body = {"image_url": uri(img), "model_type": "smart-topology", "ai_model": "meshy-t2.5", "target_polycount": 3000,
                "should_texture": True, "enable_pbr": True, "texture_resolution": "4k",   # image_enhancement: 400 on smart-topology
                "target_formats": ["glb"]}
        if tp.exists():
            body["texture_prompt"] = tp.read_text(encoding="utf-8").strip()[:800]
        tid = paid("i23d", fid, "/openapi/v1/image-to-3d", body, note=Path(img).name)
        t = poll("image-to-3d", tid, "i23d")
        (d / "i23d_task.json").write_text(json.dumps(t, indent=1), encoding="utf-8")
        if (t.get("model_urls") or {}).get("glb"): dl(t["model_urls"]["glb"], d / "prop.glb")
        return
    if cmd == "rigcheck":
        # endpoint read from docs before use; see report
        src = sys.argv[3] if len(sys.argv) > 3 else task_of(fid, "multi3d")   # e.g. the low_poly id
        tid = paid("rigcheck", fid, "/openapi/v1/rigging/check", {"input_task_id": src}, note=f"input {src}")
        t = poll("rigging/check", tid, "rigcheck"); (d / "rigcheck.json").write_text(json.dumps(t, indent=1)); print(json.dumps(t)[:1500]); return
    if cmd in ("rig", "rigresume"):   # rigresume <fid> <task_id>: free, polls + downloads an already-paid rig task
        if cmd == "rigresume":
            tid = sys.argv[3]
        else:
            src = sys.argv[3] if len(sys.argv) > 3 else None
            body = {"height_meters": HEIGHT.get(fid, 2.0), "skeleton_template": "mixamo", "include_fingers": True}
            if src and src.startswith("task:"): body["input_task_id"] = src[5:]
            elif src: body["model_url"] = uri(src)
            else: body["input_task_id"] = task_of(fid, "multi3d")
            tid = paid("rig", fid, "/openapi/v1/rigging", body)
        t = poll("rigging", tid, "rig"); (d / "rig_task.json").write_text(json.dumps(t, indent=1))
        r = t.get("result") or {}
        if r.get("rigged_character_glb_url"): dl(r["rigged_character_glb_url"], d / "rigged.glb")
        for k, v in (r.get("basic_animations") or {}).items():
            if k.endswith("glb_url") and v: dl(v, d / f"anim_{k.replace('_glb_url', '')}.glb")
        return
    if cmd == "remesh":
        body = {"input_task_id": task_of(fid, "multi3d"), "target_formats": ["glb"], "topology": "triangle",
                "target_polycount": int(sys.argv[3])}   # UNKNOWN under test: does Remesh keep the textures?
        tid = paid("remesh", fid, "/openapi/v1/remesh", body)
        t = poll("remesh", tid, "remesh"); (d / "remesh_task.json").write_text(json.dumps(t, indent=1))
        if (t.get("model_urls") or {}).get("glb"): dl(t["model_urls"]["glb"], d / "remesh.glb")
        return
    if cmd == "animate":   # fighters_A 2026-12-18 (Hesmi, a fist fighter: no punch clips in the free pack): one Meshy
        # library action on the fighter's rig. usage: animate <fid> <action_id> <name>  -> meshy/v4/<fid>/lib_<name>.glb
        # endpoint + fields read from docs.meshy.ai/en/api/animation 2026-12-18; ids from GET /openapi/v1/animations/library
        aid, name = int(sys.argv[3]), sys.argv[4]
        body = {"rig_task_id": task_of(fid, "rig"), "action_id": aid, "post_process": {"operation_type": "change_fps", "fps": 30}}
        tid = paid("animate", fid, "/openapi/v1/animations", body, note=f"action {aid} {name}")
        t = poll("animations", tid, f"animate_{name}"); (d / f"lib_{name}_task.json").write_text(json.dumps(t, indent=1))
        r = t.get("result") or {}
        if r.get("animation_glb_url"): dl(r["animation_glb_url"], d / f"lib_{name}.glb")
        return
    raise SystemExit("unknown command")


if __name__ == "__main__":
    main()
