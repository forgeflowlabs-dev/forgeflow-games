"""VALE Meshy pilot, step 2: image-to-3d (smart-topology meshy-t2, textured) -> rig (mixamo skeleton, fingers).

usage: python meshy_pilot.py run <fighter> [<fighter> ...]     submit/resume + poll to done
       python meshy_pilot.py status

Budget: hard cap of 120 credits spent from the balance recorded at the first call (state file).
Every paid call: live balance check first, then ledgered to state/usage/meshy_3d.jsonl.
Key read from api_config.json meshy.api_key; never printed.
"""
import base64, json, os, sys, time, urllib.error, urllib.request
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
CONC = HERE / "concepts"
OUT = HERE / "meshy"
START_BALANCE = 3100  # observed live 2026-12-16 on the current key, before any pilot spend
LEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\meshy_3d.jsonl")
CAP = 120
API = "https://api.meshy.ai"
KEY = json.loads((Path(os.path.expandvars("%APPDATA%")) / "Nomi" / "api_config.json").read_text(encoding="utf-8"))["meshy"]["api_key"]

FIGHTERS = {  # height = catalog art.height (m)
    "ardit": {"img": "ardit_a.jpg", "height": 2.48},
    "vashil": {"img": "vashil_a.jpg", "height": 2.24},
    "marund": {"img": "marund_a.jpg", "height": 2.32},
    # the ONE allowed re-roll each (owner 2026-12-16): open-hand concepts so Meshy models and rigs real fingers;
    # Vashil also gets real colour, Marund slimmer arms/hands
    "vashil_v2": {"img": "vashil_v2s1.jpg", "height": 2.24,
                  "why": "re-roll: v1 hand modelled as a ring/OK shape with no closable finger bones; v1 near-colourless"},
    "marund_v2": {"img": "marund_v2s1.jpg", "height": 2.32,
                  "why": "re-roll: v1 solid fist mitts (thumb+middle bones only), owner asked slimmer arms/fists"},
    # owner 2026-12-16: ONE last Ardit attempt, max 25 credits, weapons built into the one mesh, chunky LoL-like style
    "ardit_v3": {"img": "ardit_v3q2.jpg", "height": 2.48, "symmetry": "off", "extra_cap": 25,
                 "why": "owner-approved last attempt: v1 with primitive box shield/stick spear lost to the old model in-game; "
                        "weapons now part of the mesh, chunky stylised vibrant concept"},
    # owner 2026-12-16: two MORE fighters, ONE attempt each, no re-roll, <=25 credits each, on top of the 125 above
    # (total approved 175 from START_BALANCE). own_cap = per-fighter ceiling on its own ledgered estimates.
    "lisvel_v3": {"img": "lisvel_v3_c.jpg", "height": 2.08, "symmetry": "off", "cap_total": 175, "own_cap": 25,
                  "why": "owner-approved new archer (Ardit v3 method, bow built into the mesh), one attempt"},
    "dunsom_v3": {"img": "dunsom_v3_wc.jpg", "height": 2.05, "symmetry": "off", "cap_total": 175, "own_cap": 25,
                  "why": "owner-approved new mage (Ardit v3 method, crook + lantern built into the mesh), one attempt"},
}
COST = {"img": 15, "rig": 5}


def api(path, body=None):
    req = urllib.request.Request(API + path, data=json.dumps(body).encode() if body is not None else None,
                                 method="POST" if body is not None else "GET",
                                 headers={"Authorization": f"Bearer {KEY}", "Content-Type": "application/json"})
    for attempt in range(4):
        try:
            return json.loads(urllib.request.urlopen(req, timeout=120).read().decode() or "{}")
        except urllib.error.HTTPError as e:
            msg = e.read().decode("utf-8", "replace")[:300]
            if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                time.sleep(2 ** (attempt + 1)); continue
            raise RuntimeError(f"HTTP {e.code} {path}: {msg}") from None
        except urllib.error.URLError:
            if attempt < 3:
                time.sleep(2 ** (attempt + 1)); continue
            raise


def balance():
    return api("/openapi/v1/balance")["balance"]


def _sp(fid):
    return OUT / f"_state_{fid}.json"


def load(fid):
    p = _sp(fid)
    st = json.loads(p.read_text(encoding="utf-8")) if p.exists() else {"chars": {}}
    st["start_balance"] = START_BALANCE
    st["fid"] = fid
    return st


def save(st):
    OUT.mkdir(parents=True, exist_ok=True)
    _sp(st["fid"]).write_text(json.dumps(st, indent=1), encoding="utf-8")


def ledger(entry):
    LEDGER.parent.mkdir(parents=True, exist_ok=True)
    with LEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps(entry) + "\n")


def gate(st, kind, fid):
    """live balance check before a paid call; raises if the cap would be exceeded"""
    bal = balance()
    spent = st["start_balance"] - bal
    cfg = FIGHTERS[fid]
    cap = cfg.get("cap_total", CAP + cfg.get("extra_cap", 0))
    if spent + COST[kind] > cap:
        raise SystemExit(f"BUDGET STOP: spent {spent}, next {kind} for {fid} costs {COST[kind]}, cap {cap}")
    if cfg.get("own_cap") is not None:
        own = st["chars"].setdefault(fid, {}).get("est_spent", 0)
        if own + COST[kind] > cfg["own_cap"]:
            raise SystemExit(f"BUDGET STOP: {fid} own spend {own} + {COST[kind]} > {cfg['own_cap']}")
        st["chars"][fid]["est_spent"] = own + COST[kind]
    return bal


def paid(st, kind, fid, path, body):
    bal = gate(st, kind, fid)
    tid = api(path, body)["result"]
    ledger({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "game": "vale", "op": f"pilot_{kind}", "char": fid,
            "task_id": tid, "est_credits": COST[kind], "balance_before": bal,
            **({"reason": FIGHTERS[fid]["why"]} if FIGHTERS[fid].get("why") else {})})
    save(st)
    return tid


def poll(kind, tid, label):
    last = None
    t0 = time.time()
    while time.time() - t0 < 1500:
        t = api(f"/openapi/v1/{kind}/{tid}")
        s, p = t.get("status"), t.get("progress", 0)
        if (s, p) != last:
            print(f"  {label}: {s} {p}%", flush=True); last = (s, p)
        if s == "SUCCEEDED":
            return t
        if s in ("FAILED", "CANCELED", "EXPIRED"):
            raise RuntimeError(f"{label} {s}: {json.dumps(t.get('task_error'))[:300]}")
        time.sleep(8)
    raise RuntimeError(f"{label} timed out")


def dl(url, dst):
    dst.parent.mkdir(parents=True, exist_ok=True)
    r = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    with urllib.request.urlopen(r, timeout=300) as resp, dst.open("wb") as f:
        f.write(resp.read())
    return dst.stat().st_size


def run(fid):
    st = load(fid)
    c = st["chars"].setdefault(fid, {})
    cfg = FIGHTERS[fid]
    d = OUT / fid
    if not c.get("img_id"):
        img = (CONC / cfg["img"]).read_bytes()
        c["img_id"] = paid(st, "img", fid, "/openapi/v1/image-to-3d", {
            "image_url": "data:image/jpeg;base64," + base64.b64encode(img).decode(),
            "model_type": "smart-topology", "ai_model": "meshy-t2", "should_texture": True,
            "target_polycount": 15000,
            **({"symmetry_mode": cfg["symmetry"]} if cfg.get("symmetry") else {})})   # weapons: never mirror
        save(st)
    if not c.get("img_done"):
        t = poll("image-to-3d", c["img_id"], f"{fid} image-to-3d")
        c["img_credits"] = t.get("consumed_credits")
        if (t.get("model_urls") or {}).get("glb"):
            dl(t["model_urls"]["glb"], d / "raw.glb")
        c["img_done"] = True
        save(st)
    if not c.get("rig_id"):
        c["rig_id"] = paid(st, "rig", fid, "/openapi/v1/rigging", {
            "input_task_id": c["img_id"], "height_meters": cfg["height"],
            "skeleton_template": "mixamo", "include_fingers": True})
        save(st)
    if not c.get("rig_done"):
        t = poll("rigging", c["rig_id"], f"{fid} rigging")
        c["rig_credits"] = t.get("consumed_credits")
        r = t.get("result") or {}
        dl(r["rigged_character_glb_url"], d / "rigged.glb")
        ba = r.get("basic_animations") or {}
        for k in ("walking_glb_url", "running_glb_url", "walking_armature_glb_url", "running_armature_glb_url"):
            if ba.get(k):
                dl(ba[k], d / (k.replace("_url", "").replace("_glb", "") + ".glb"))
        c["rig_done"] = True
        save(st)
    bal = balance()
    ledger({"ts": time.strftime("%Y-%m-%dT%H:%M:%S"), "game": "vale", "op": "pilot_char_done", "char": fid,
            "img_credits": c.get("img_credits"), "rig_credits": c.get("rig_credits"), "balance_after": bal})
    print(f"[{fid}] DONE img={c.get('img_credits')} rig={c.get('rig_credits')} balance={bal} "
          f"spent_total={st['start_balance'] - bal}", flush=True)


if __name__ == "__main__":
    if sys.argv[1] == "status":
        [print(json.dumps(load(f), indent=1)) for f in FIGHTERS]; print("balance", balance())
    else:
        for f in sys.argv[2:]:
            try:
                run(f)
            except Exception as e:  # report and continue with the next fighter
                st = load(f); st["chars"].setdefault(f, {})["error"] = str(e)[:300]; save(st)
                print(f"[{f}] ERROR {e}", flush=True)
