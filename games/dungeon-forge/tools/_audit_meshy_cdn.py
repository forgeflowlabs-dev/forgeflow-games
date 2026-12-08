#!/usr/bin/env python3
"""Audit local Meshy/rework GLBs vs live CDN for DF, PC, LC, Ember."""
import hashlib
import os
import urllib.request
from pathlib import Path

CDN = "https://forgeflow-games-cdn.isimcha85.workers.dev"
ROOT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\games")
PACK = Path(r"F:\assets\meshy-characters\_web_mixamo_pack")


def md5_file(p: Path) -> str:
    h = hashlib.md5()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"


def cdn_info(slug: str, rel: str):
    url = f"{CDN}/{slug}/{rel}"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": UA})
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
        return len(data), hashlib.md5(data).hexdigest()
    except Exception as e:
        return None, str(e)[:120]


def row(label, local: Path | None, slug: str, rel: str):
    if local is None or not local.exists():
        ls, lm = None, "MISSING"
    else:
        ls, lm = local.stat().st_size, md5_file(local)
    cs, cm = cdn_info(slug, rel)
    if ls is None:
        status = "LOCAL_MISSING"
    elif cs is None:
        status = "CDN_MISSING"
    elif ls == cs and lm == cm:
        status = "MATCH"
    else:
        status = "DIFF"
    lm_s = lm[:12] if isinstance(lm, str) and len(lm) > 12 else lm
    cm_s = cm[:12] if isinstance(cm, str) and len(cm) > 12 else cm
    print(f"{status:12} {label}")
    print(f"             local={ls} {lm_s}")
    print(f"             cdn  ={cs} {cm_s}")
    return status


print("=== DUNGEON-FORGE party base.glb ===")
for cls in ["knight", "barbarian", "sorceress", "rogue"]:
    local = ROOT / "dungeon-forge" / "assets" / "chars" / "meshy" / cls / "base.glb"
    row(cls, local, "dungeon-forge", f"assets/chars/meshy/{cls}/base.glb")

print("\n=== DUNGEON-FORGE meshy enemies ===")
for e in ["cultist", "ogre", "cyborg", "sentinel"]:
    local = ROOT / "dungeon-forge" / "assets" / "enemies" / "meshy" / e / "base.glb"
    row(e, local, "dungeon-forge", f"assets/enemies/meshy/{e}/base.glb")

print("\n=== PIRATES-COVE meshy ===")
for name in ["captain", "gunner", "swashbuckler", "bosun"]:
    local = ROOT / "pirates-cove" / "assets" / "props" / "meshy" / f"{name}.glb"
    row(name, local, "pirates-cove", f"assets/props/meshy/{name}.glb")

print("\n=== WEB MIXAMO PACK vs live PC captain ===")
pack_cap = PACK / "pc" / "captain" / "base.glb"
live_cap = ROOT / "pirates-cove" / "assets" / "props" / "meshy" / "captain.glb"
if pack_cap.exists() and live_cap.exists():
    ps, pm = pack_cap.stat().st_size, md5_file(pack_cap)[:12]
    ls, lm = live_cap.stat().st_size, md5_file(live_cap)[:12]
    print(f"pack captain  {ps} {pm}")
    print(f"live captain  {ls} {lm}")
    print(f"installed latest mixamo? {pm == lm}")
else:
    print("pack or live missing", pack_cap.exists(), live_cap.exists())

print("\n=== LAST-CIRCLE heroes (flat .glb under chars/meshy) ===")
lc_meshy = ROOT / "last-circle" / "assets" / "chars" / "meshy"
for cls in ["athlete", "juggernaut", "soldier", "viper", "wraith"]:
    # LC uses athlete.glb not athlete/base.glb
    flat = lc_meshy / f"{cls}.glb"
    nested = lc_meshy / cls / "base.glb"
    if flat.exists():
        row(f"{cls}.glb", flat, "last-circle", f"assets/chars/meshy/{cls}.glb")
    elif nested.exists():
        row(f"{cls}/base.glb", nested, "last-circle", f"assets/chars/meshy/{cls}/base.glb")
    else:
        print(f"LOCAL_MISSING {cls}")

print("\n=== LAST-CIRCLE pack classes vs install ===")
for cls in ["athlete", "juggernaut", "soldier", "viper", "wraith"]:
    pack_p = PACK / "lc" / cls / "base.glb"
    install = lc_meshy / f"{cls}.glb"
    if pack_p.exists():
        ps, pm = pack_p.stat().st_size, md5_file(pack_p)[:12]
        if install.exists():
            ls, lm = install.stat().st_size, md5_file(install)[:12]
            print(f"{cls:12} pack={ps} {pm}  install={ls} {lm}  same={pm==lm}")
        else:
            print(f"{cls:12} pack={ps} {pm}  install=MISSING")
    else:
        print(f"{cls:12} pack=MISSING")

print("\n=== EMBER-SANCTUM party base.glb ===")
for cls in ["knight", "barbarian", "sorceress", "rogue"]:
    local = ROOT / "ember-sanctum" / "assets" / "chars" / "meshy" / cls / "base.glb"
    row(cls, local, "ember-sanctum", f"assets/chars/meshy/{cls}/base.glb")

print("\n=== DF pack (knight/barb/etc) vs DF install ===")
for cls, pack_name in [
    ("knight", "knight"),
    ("barbarian", "barbarian"),
    ("sorceress", "sorceress"),
    ("rogue", "rogue"),
]:
    pack_p = PACK / pack_name / "base.glb"
    install = ROOT / "dungeon-forge" / "assets" / "chars" / "meshy" / cls / "base.glb"
    if pack_p.exists() and install.exists():
        print(f"{cls:12} pack={pack_p.stat().st_size} {md5_file(pack_p)[:12]}  "
              f"install={install.stat().st_size} {md5_file(install)[:12]}  "
              f"same={md5_file(pack_p)==md5_file(install)}")
    else:
        print(f"{cls:12} pack_exists={pack_p.exists()} install_exists={install.exists()}")

print("\n=== DONE ===")
