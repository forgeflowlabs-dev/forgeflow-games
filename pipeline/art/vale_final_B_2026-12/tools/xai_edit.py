"""xAI image edit (grok-imagine-image-2.0) for vale_final_B pictures (2026-12-20). Key from claw_lib.secrets, never printed.
usage: python -I xai_edit.py <out.png> <prompt.txt> <src.png> [src2 ...]
Skips (no call, no spend) when <out.png> already exists. Every call is logged to state/usage/xai_image.jsonl (house ledger)
and to logs/xai_spend.jsonl here. Per-fighter cap: refuses a call when this folder's logged spend for the fighter (the out
name's first token) would pass CAP (default $3.00)."""
import base64, datetime, io, json, os, sys, urllib.request, urllib.error
from pathlib import Path
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
XLEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl")
LOCAL = HERE / "logs" / "xai_spend.jsonl"
MODEL = "grok-imagine-image-2.0"
CAP = float(os.environ.get("XAI_CAP", "3.0"))


def data_uri(p):
    b = Path(p).read_bytes()
    mime = "image/png" if str(p).lower().endswith(".png") else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(b).decode()


def spent(fid):
    if not LOCAL.exists():
        return 0.0
    return sum(json.loads(l)["cost"] for l in LOCAL.read_text(encoding="utf-8").splitlines() if l.strip() and json.loads(l)["fighter"] == fid)


def main():
    out, pfile, srcs = Path(sys.argv[1]), sys.argv[2], sys.argv[3:]
    if out.exists():
        print("exists, skipped", out); return
    fid = out.stem.split("_")[0]
    if spent(fid) + 0.07 > CAP:
        raise SystemExit(f"CAP: {fid} spent ${spent(fid):.2f}, cap ${CAP:.2f}")
    prompt = Path(pfile).read_text(encoding="utf-8").strip()
    body = {"model": MODEL, "prompt": prompt, "response_format": "b64_json"}
    if len(srcs) == 1:
        body["image"] = {"url": data_uri(srcs[0]), "type": "image_url"}
    else:
        body["images"] = [{"url": data_uri(s), "type": "image_url"} for s in srcs]
    key = secrets.get("xai_api_key")
    req = urllib.request.Request("https://api.x.ai/v1/images/edits", data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    try:
        data = json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
    except urllib.error.HTTPError as e:
        raise SystemExit(f"HTTP {e.code}: {e.read().decode()[:600]}")
    raw = base64.b64decode(data["data"][0]["b64_json"])
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    out.parent.mkdir(parents=True, exist_ok=True); im.save(out)
    cost = round(data.get("usage", {}).get("cost_in_usd_ticks", 0) / 1e10, 4)
    now = datetime.datetime.now(datetime.timezone.utc)
    with XLEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1, "model": MODEL, "mode": "edit",
                            "inputs": len(srcs), "cost": cost, "note": f"vale_final_B picture {out.stem} (cost = usage.cost_in_usd_ticks / 1e10)"}) + "\n")
    LOCAL.parent.mkdir(exist_ok=True)
    with LOCAL.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "fighter": fid, "out": out.name, "cost": cost, "inputs": [Path(s).name for s in srcs]}) + "\n")
    print(out, im.size, "cost", cost, "fighter total", round(spent(fid), 3))


if __name__ == "__main__":
    main()
