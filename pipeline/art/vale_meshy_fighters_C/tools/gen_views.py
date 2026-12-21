"""VALE Meshy pilot (BUILD_SPEC_2026-12-16): reference views via xAI grok-imagine-image-2.0.

usage:
  python gen_views.py gen  <out_name> <prompt_file> [aspect]          -> concepts/views/<out_name>.png
  python gen_views.py edit <out_name> <prompt_file> <src.png> [src2 ...] -> concepts/views/<out_name>.png
Key from claw_lib.secrets (never printed). Every call is logged to state/usage/xai_image.jsonl.
"""
import base64, datetime, io, json, sys, urllib.request, urllib.error
from pathlib import Path

sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\scripts")
from claw_lib import secrets  # noqa: E402

HERE = Path(__file__).resolve().parent.parent
import os
OUT = HERE / "concepts" / os.environ.get("VDIR", "views")
XLEDGER = Path(r"C:\Users\TestRun\Claude Claw\state\usage\xai_image.jsonl")
MODEL = "grok-imagine-image-2.0"   # GET /v1/image-generation-models 2026-12-16: grok-imagine-image, grok-imagine-image-2.0


def data_uri(p):
    b = Path(p).read_bytes()
    mime = "image/png" if str(p).lower().endswith(".png") else "image/jpeg"
    return f"data:{mime};base64," + base64.b64encode(b).decode()


def call(path, body):
    key = secrets.get("xai_api_key")
    req = urllib.request.Request("https://api.x.ai/v1/" + path, data=json.dumps(body).encode(), method="POST",
                                 headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
    import time
    for attempt in range(4):
        req = urllib.request.Request("https://api.x.ai/v1/" + path, data=json.dumps(body).encode(), method="POST",
                                     headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json"})
        try:
            return json.loads(urllib.request.urlopen(req, timeout=300).read().decode())
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 3:
                time.sleep(2 ** (attempt + 1)); continue
            raise SystemExit(f"HTTP {e.code}: {e.read().decode()[:600]}")


def main():
    mode, name, pfile = sys.argv[1:4]
    prompt = Path(pfile).read_text(encoding="utf-8").strip()
    if mode == "gen":
        body = {"model": MODEL, "prompt": prompt, "n": 1, "response_format": "b64_json"}
        if len(sys.argv) > 4:
            body["aspect_ratio"] = sys.argv[4]
        data = call("images/generations", body)
        n_in = 0
    else:
        srcs = sys.argv[4:]
        body = {"model": MODEL, "prompt": prompt, "response_format": "b64_json"}
        if len(srcs) == 1:
            body["image"] = {"url": data_uri(srcs[0]), "type": "image_url"}
        else:
            body["images"] = [{"url": data_uri(s), "type": "image_url"} for s in srcs]
        data = call("images/edits", body)
        n_in = len(srcs)
    raw = base64.b64decode(data["data"][0]["b64_json"])
    from PIL import Image
    im = Image.open(io.BytesIO(raw)).convert("RGB")
    OUT.mkdir(parents=True, exist_ok=True)
    dst = OUT / f"{name}.png"
    im.save(dst)
    now = datetime.datetime.now(datetime.timezone.utc)
    with XLEDGER.open("a", encoding="utf-8") as f:
        f.write(json.dumps({"ts": now.isoformat(), "date": now.date().isoformat(), "api": "xai_image", "n": 1,
                            "model": MODEL, "mode": mode, "inputs": n_in, "cost": round(data.get("usage", {}).get("cost_in_usd_ticks", 0) / 1e10, 4),
                            "note": f"vale fighters_C view {name} (cost = usage.cost_in_usd_ticks / 1e10)"}) + "\n")
    print(dst, im.size, {k: v for k, v in data.items() if k != "data"})


if __name__ == "__main__":
    main()
