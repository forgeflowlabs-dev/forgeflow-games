#!/usr/bin/env python3
"""Inventory Colosseum gladiator Meshy + Mixamo staging assets."""
from pathlib import Path
from datetime import datetime
import json
import struct

root = Path(__file__).resolve().parent.parent
chars = root / "assets" / "chars"
mm = root / "tools" / "mixamo_meshes"
mu = root / "tools" / "mixamo_upload"
refs = root / "tools" / "mixamo_refs"
state_path = root / "tools" / "_gladiator_state.json"
names = [
    "murmillo", "secutor", "retiarius", "thraex", "hoplomachus",
    "dimachaerus", "provocator", "crupellarius", "eques", "minotaur", "scissor",
]
state = json.loads(state_path.read_text(encoding="utf-8")) if state_path.exists() else {}


def info(p: Path) -> str:
    if not p.exists():
        return "MISSING"
    st = p.stat()
    return f"{st.st_size // 1024}KB {datetime.fromtimestamp(st.st_mtime).strftime('%Y-%m-%d %H:%M')}"


def glb_has_skin(p: Path) -> str:
    """Cheap GLB parse: look for SKIN/JOINTS/skin in JSON chunk."""
    if not p.exists():
        return "n/a"
    try:
        data = p.read_bytes()
        if data[:4] != b"glTF":
            return "?"
        # header: magic, version, length
        # chunk0: length, type JSON
        clen = struct.unpack_from("<I", data, 12)[0]
        ctype = data[16:20]
        if ctype != b"JSON":
            return "?"
        js = data[20 : 20 + clen].decode("utf-8", "replace")
        has_skin = '"skins"' in js and js.find('"skins":[]') < 0 and '"skins": []' not in js
        has_joints = "JOINTS_0" in js or "joints" in js
        n_nodes = js.count('"name"')
        if has_skin or has_joints:
            return "RIGGED"
        return "MESH_ONLY"
    except Exception as e:
        return f"err:{e}"


print("=== COUNTS ===")
print("state done:", sum(1 for n in names if state.get(n, {}).get("done")))
print("char base.glb:", sum(1 for n in names if (chars / n / "base.glb").exists()))
print("tpose jpg:", sum(1 for n in names if (chars / "_src" / f"{n}_tpose.jpg").exists()))
print("mixamo_meshes/*.glb:", sum(1 for n in names if (mm / f"{n}.glb").exists()))
print("mixamo_meshes/_raw:", sum(1 for n in names if (mm / "_raw" / f"{n}.glb").exists()))
print("mixamo_meshes/fbx:", sum(1 for n in names if (mm / "fbx" / f"{n}.fbx").exists()))
print("mixamo_upload fbx:", sum(1 for n in names if (mu / f"{n}.fbx").exists()))
print("mixamo_refs front+back:", sum(1 for n in names if (refs / f"{n}_front.png").exists() and (refs / f"{n}_back.png").exists()))
print()
print("name           | game base.glb          | skin?     | upload.fbx             | mixamo.glb   | raw.glb     | state")
for n in names:
    b = chars / n / "base.glb"
    u = mu / f"{n}.fbx"
    g = mm / f"{n}.glb"
    r = mm / "_raw" / f"{n}.glb"
    st = state.get(n, {})
    st_s = f"done={st.get('done')} rig={st.get('rig_id','')[:8]} base_kb={st.get('base_kb')}" if st else "no-state"
    print(f"{n:14} | {info(b):22} | {glb_has_skin(b):9} | {info(u):22} | {info(g):12} | {info(r):12} | {st_s}")

print()
print("=== CLIP SET per character (expected 12 files) ===")
expected = [
    "base.glb", "anim_idle.glb", "anim_slash1.glb", "anim_slash2.glb", "anim_thrust.glb",
    "anim_cleave.glb", "anim_parry.glb", "anim_hit.glb", "anim_death.glb", "anim_finisher.glb",
    "walk_arm.glb", "run_arm.glb",
]
for n in names:
    d = chars / n
    present = [e for e in expected if (d / e).exists()]
    missing = [e for e in expected if not (d / e).exists()]
    print(f"  {n:14} {len(present)}/12" + (f" MISSING {missing}" if missing else " OK"))

print()
print("=== mixamo_upload FBX sizes ===")
for n in names:
    p = mu / f"{n}.fbx"
    print(f"  {n:14} {info(p)}")

print()
print("=== SAMPLE: first gladiator game base vs upload vs raw ===")
for label, p in [
    ("game base", chars / "murmillo" / "base.glb"),
    ("mixamo glb", mm / "murmillo.glb"),
    ("raw glb", mm / "_raw" / "murmillo.glb"),
    ("upload fbx", mu / "murmillo.fbx"),
    ("fbx copy", mm / "fbx" / "murmillo.fbx"),
]:
    print(f"  {label:12} {info(p)} skin={glb_has_skin(p) if p.suffix=='.glb' else 'fbx'}")
