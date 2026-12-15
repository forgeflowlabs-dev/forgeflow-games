#!/usr/bin/env python3
"""Seed a board game's achievements from games/<slug>/achievements.json into the ForgeFlow Games platform.

  python pipeline/seed_board_achievements.py dominoes              # dry run: validate + print rows, no network
  python pipeline/seed_board_achievements.py dominoes --apply      # seed (service key), then read back with the public key
  python pipeline/seed_board_achievements.py dominoes --verify     # read-only count

achievements.json = [{"slug","name","description","tier"}]; tier in bronze|silver|gold|diamond (points = 5/15/30/60).
Same RPC as scripts/run_game_pipeline.py: seed_game_achievements(p_game_id, p_rows), idempotent per (game_id, slug)
(ON CONFLICT DO NOTHING), service-role only. Existing rows are NOT updated by the RPC — change a slug's text in the DB by hand.
The service key is read from api_config.json providers.supabase_forgeflow.service_role_key and never printed.
The game's own code must unlock the same slugs (runtime/3d/ffg_achievements.js).
"""
import json, os, sys, urllib.request, urllib.error
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
API_CONFIG = Path(os.environ.get("APPDATA", str(Path.home() / "AppData" / "Roaming"))) / "Nomi" / "api_config.json"
POINTS = {"bronze": 5, "silver": 15, "gold": 30, "diamond": 60}
UA = "forgeflow-board-seed/1.0 (python-urllib)"   # not a browser UA: Supabase rejects sb_secret keys sent with one


def env():
    d = {}
    for l in (REPO / ".env").read_text(encoding="utf-8").splitlines():
        if "=" in l and not l.strip().startswith("#"):
            k, v = l.split("=", 1); d[k.strip()] = v.strip().strip('"').strip("'")
    return d


def req(method, url, key, body=None):
    h = {"apikey": key, "Authorization": "Bearer " + key, "User-Agent": UA, "Accept": "application/json"}
    data = None
    if body is not None:
        data = json.dumps(body).encode("utf-8"); h["Content-Type"] = "application/json"
    try:
        with urllib.request.urlopen(urllib.request.Request(url, data=data, method=method, headers=h), timeout=25) as r:
            return r.status, r.read().decode("utf-8")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")[:400]


def main():
    a = [x for x in sys.argv[1:] if not x.startswith("--")]
    if len(a) != 1:
        print(__doc__); return 2
    slug = a[0]
    rows = json.loads((REPO / "games" / slug / "achievements.json").read_text(encoding="utf-8"))
    seen = set()
    for r in rows:
        assert r.get("slug") and r.get("name") and r.get("tier") in POINTS, f"bad row {r}"
        assert r["slug"] not in seen, f"duplicate slug {r['slug']}"; seen.add(r["slug"])
        assert len(r["slug"]) <= 64 and len(r["name"]) <= 80 and len(r.get("description", "")) <= 240, f"too long {r['slug']}"
    e = env(); purl, pkey = e["VITE_SUPABASE_URL"].rstrip("/"), e["VITE_SUPABASE_PUBLISHABLE_KEY"]
    st, body = req("GET", f"{purl}/rest/v1/games?select=id,slug&slug=eq.{slug}", pkey)
    gid = json.loads(body)[0]["id"]
    xp = sum(POINTS[r["tier"]] for r in rows)
    print(f"[seed] {slug} = game {gid}: {len(rows)} rows, {xp} XP, tiers " + str({t: sum(1 for r in rows if r['tier'] == t) for t in POINTS}))
    if "--verify" in sys.argv or "--apply" not in sys.argv:
        st, body = req("GET", f"{purl}/rest/v1/achievements?select=slug&game_id=eq.{gid}", pkey)
        print(f"[seed] live rows for game {gid}: {len(json.loads(body))}")
        if "--apply" not in sys.argv:
            return 0
    cfg = json.loads(API_CONFIG.read_text(encoding="utf-8"))["providers"]["supabase_forgeflow"]
    payload = [dict(game_id=gid, slug=r["slug"], name=r["name"], description=r.get("description", ""), tier=r["tier"],
                    points=POINTS[r["tier"]], secret=bool(r.get("secret", False))) for r in rows]
    st, body = req("POST", f"{cfg['url'].rstrip('/')}/rest/v1/rpc/seed_game_achievements", cfg["service_role_key"], {"p_game_id": gid, "p_rows": payload})
    print(f"[seed] RPC HTTP {st}: inserted {body.strip()[:80]}")
    if st != 200:
        return 1
    st, body = req("GET", f"{purl}/rest/v1/achievements?select=slug&game_id=eq.{gid}", pkey)
    have = {x["slug"] for x in json.loads(body)}
    miss = [r["slug"] for r in rows if r["slug"] not in have]
    print("[seed] APPLY " + ("PASS" if not miss else f"FAIL, missing {miss}"))
    return 0 if not miss else 1


if __name__ == "__main__":
    sys.exit(main())
