#!/usr/bin/env python3
"""Quick local inventory of Meshy GLBs (sizes + md5)."""
import hashlib
from pathlib import Path

ROOT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\games")
PACK = Path(r"F:\assets\meshy-characters\_web_mixamo_pack")


def md5_file(p: Path) -> str:
    h = hashlib.md5()
    with open(p, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def show(label: str, p: Path):
    if not p.exists():
        print(f"MISSING  {label}  {p}")
        return
    print(f"{p.stat().st_size:>12}  {md5_file(p)[:12]}  {label}  {p}")


print("=== DF party ===")
for cls in ["knight", "barbarian", "sorceress", "rogue"]:
    show(cls, ROOT / "dungeon-forge/assets/chars/meshy" / cls / "base.glb")

print("=== DF enemies ===")
for e in ["cultist", "ogre", "cyborg", "sentinel"]:
    show(e, ROOT / "dungeon-forge/assets/enemies/meshy" / e / "base.glb")

print("=== PC ===")
for name in ["captain", "gunner", "swashbuckler", "bosun"]:
    show(name, ROOT / "pirates-cove/assets/props/meshy" / f"{name}.glb")

print("=== LC meshy (any glb under chars/meshy) ===")
lc = ROOT / "last-circle/assets/chars/meshy"
if lc.exists():
    for p in sorted(lc.rglob("*.glb")):
        show(str(p.relative_to(ROOT / "last-circle")), p)
else:
    print("no last-circle/assets/chars/meshy")

print("=== ES meshy ===")
es = ROOT / "ember-sanctum/assets/chars/meshy"
if es.exists():
    for p in sorted(es.rglob("*.glb")):
        show(str(p.relative_to(ROOT / "ember-sanctum")), p)
else:
    print("no ember-sanctum/assets/chars/meshy")

print("=== mixamo pack base.glb ===")
if PACK.exists():
    for p in sorted(PACK.rglob("base.glb")):
        show(str(p.relative_to(PACK)), p)
else:
    print("pack missing", PACK)
