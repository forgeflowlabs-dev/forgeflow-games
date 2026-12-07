"""Audit Mixamo remesh packs vs live game assets + CDN."""
import hashlib
import os
import ssl
import urllib.request
from pathlib import Path

def md5(p):
    h = hashlib.md5()
    with open(p, "rb") as f:
        for c in iter(lambda: f.read(1 << 20), b""):
            h.update(c)
    return h.hexdigest()[:12]

def md5_bytes(data):
    return hashlib.md5(data).hexdigest()[:12]

def sz(p):
    return os.path.getsize(p)

ROOT = Path(r"C:\Users\TestRun\Claude Claw\forgeflow-games\games")
PACK = Path(r"F:\assets\meshy-characters\_web_mixamo_pack")
DF = ROOT / "dungeon-forge" / "assets" / "chars" / "meshy"
BACKUP = ROOT / "dungeon-forge" / "assets" / "chars" / "meshy_backup_pre_tpose"
EMBER = ROOT / "ember-sanctum" / "assets" / "chars" / "meshy"
PC = ROOT / "pirates-cove"
LC = ROOT / "last-circle"

print("=== DF PARTY vs MIXAMO PACK vs BACKUP vs EMBER ===")
for cls in ["knight", "barbarian", "rogue", "sorceress"]:
    live = DF / cls / "base.glb"
    live_bak = DF / cls / "base.glb.pre_draco.bak"
    draco = PACK / cls / "base_draco.glb"
    base = PACK / cls / "base.glb"
    pre = BACKUP / cls / "base.glb"
    emb = EMBER / cls / "base.glb"
    print(f"--- {cls} ---")
    if live.exists():
        print(f"  DF live:      {sz(live):8d}  {md5(live)}")
    if live_bak.exists():
        print(f"  DF pre_draco: {sz(live_bak):8d}  {md5(live_bak)}")
    if draco.exists():
        print(f"  pack_draco:   {sz(draco):8d}  {md5(draco)}")
    if base.exists():
        print(f"  pack_base:    {sz(base):8d}  {md5(base)}")
    if pre.exists():
        print(f"  pre_tpose:    {sz(pre):8d}  {md5(pre)}")
    if emb.exists():
        print(f"  ember live:   {sz(emb):8d}  {md5(emb)}")
    if live.exists() and draco.exists():
        print(f"  match pack_draco: {md5(live) == md5(draco)}")
    if live.exists() and base.exists():
        print(f"  match pack_base:  {md5(live) == md5(base)}")
    if live.exists() and pre.exists():
        print(f"  match pre_tpose:  {md5(live) == md5(pre)}")
    if live.exists() and emb.exists():
        print(f"  match ember:      {md5(live) == md5(emb)}")
    # barbarian != knight
    if cls == "barbarian" and live.exists():
        kn = DF / "knight" / "base.glb"
        if kn.exists():
            print(f"  barb != knight:   {md5(live) != md5(kn)}")

print()
print("=== PIRATES COVE CAPTAIN ===")
for p in [
    PC / "assets" / "props" / "meshy" / "captain.glb",
    PC / "assets" / "chars" / "meshy" / "captain" / "base.glb",
]:
    if p.exists():
        print(f"  live: {p} size={sz(p)} md5={md5(p)}")
pack_cap = PACK / "pc" / "captain" / "base.glb"
if pack_cap.exists():
    print(f"  pack: {pack_cap} size={sz(pack_cap)} md5={md5(pack_cap)}")
    live_cap = PC / "assets" / "props" / "meshy" / "captain.glb"
    if live_cap.exists():
        print(f"  match pack: {md5(live_cap) == md5(pack_cap)}")

# list meshy under PC
meshy_pc = PC / "assets" / "props" / "meshy"
if meshy_pc.exists():
    print("  PC meshy props:")
    for f in sorted(meshy_pc.glob("*.glb")):
        print(f"    {f.name} {sz(f)} {md5(f)}")

print()
print("=== LAST CIRCLE vs PACK ===")
for name in ["athlete", "juggernaut", "soldier", "viper", "wraith"]:
    pack_b = PACK / "lc" / name / "base.glb"
    live = LC / "assets" / "chars" / "meshy" / f"{name}.glb"
    pre_mix = LC / "assets" / "chars" / "meshy" / f"{name}.glb.pre_mixamo.bak"
    print(f"--- {name} ---")
    if pack_b.exists():
        print(f"  pack:     {sz(pack_b):8d}  {md5(pack_b)}")
    if live.exists():
        print(f"  LC live:  {sz(live):8d}  {md5(live)}")
        if pack_b.exists():
            print(f"  match pack: {md5(live) == md5(pack_b)}")
    if pre_mix.exists():
        print(f"  pre_mix:  {sz(pre_mix):8d}  {md5(pre_mix)}")
        if live.exists():
            print(f"  live != pre_mixamo: {md5(live) != md5(pre_mix)}")

print()
print("=== CDN dungeon-forge party base.glb ===")
ctx = ssl.create_default_context()
cdn_base = "https://forgeflow-games-cdn.isimcha85.workers.dev/dungeon-forge/assets/chars/meshy"
for cls in ["knight", "barbarian", "rogue", "sorceress"]:
    url = f"{cdn_base}/{cls}/base.glb"
    try:
        req = urllib.request.Request(url, method="GET")
        with urllib.request.urlopen(req, context=ctx, timeout=45) as r:
            data = r.read()
            h = md5_bytes(data)
            live_h = md5(DF / cls / "base.glb") if (DF / cls / "base.glb").exists() else None
            print(f"  {cls}: size={len(data)} md5={h} ctype={r.headers.get('Content-Type','?')[:50]}")
            if live_h:
                print(f"         match_local_DF: {h == live_h}")
    except Exception as e:
        print(f"  {cls}: ERROR {e}")

print()
print("=== CDN pirates-cove captain ===")
for slug_path in [
    "https://forgeflow-games-cdn.isimcha85.workers.dev/pirates-cove/assets/props/meshy/captain.glb",
    "https://forgeflow-games-cdn.isimcha85.workers.dev/pirates/assets/props/meshy/captain.glb",
]:
    try:
        req = urllib.request.Request(slug_path, method="GET")
        with urllib.request.urlopen(req, context=ctx, timeout=45) as r:
            data = r.read()
            print(f"  {slug_path.split('.dev/')[-1]}: size={len(data)} md5={md5_bytes(data)} ctype={r.headers.get('Content-Type','?')[:40]}")
    except Exception as e:
        print(f"  {slug_path}: ERROR {e}")

print()
print("=== DONE ===")
