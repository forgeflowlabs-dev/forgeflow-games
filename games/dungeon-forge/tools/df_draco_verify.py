#!/usr/bin/env python3
"""Verify DF Draco pack: decoder files, base sizes, KHR_draco in GLB JSON chunk."""
from __future__ import annotations
import json
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CLASSES = ("knight", "barbarian", "rogue", "sorceress")
DECODER = ROOT / "assets" / "vendor" / "three" / "examples" / "jsm" / "libs" / "draco"
ASSETS_JS = ROOT / "runtime" / "3d" / "assets.js"


def glb_has_draco(path: Path) -> bool:
    data = path.read_bytes()
    if data[:4] != b"glTF":
        return False
    # GLB: 12-byte header, then JSON chunk
    if len(data) < 20:
        return False
    chunk_len = struct.unpack_from("<I", data, 12)[0]
    chunk_type = data[16:20]
    if chunk_type != b"JSON":
        return False
    js = data[20 : 20 + chunk_len].decode("utf-8", errors="replace")
    return "KHR_draco_mesh_compression" in js


def main() -> int:
    ok = True
    print("== assets.js ==")
    text = ASSETS_JS.read_text(encoding="utf-8")
    for needle in ("DRACOLoader", "setDRACOLoader", "libs/draco"):
        hit = needle in text
        print(f"  {needle}: {hit}")
        if not hit:
            ok = False

    print("== decoders ==")
    for n in ("draco_decoder.js", "draco_decoder.wasm", "draco_wasm_wrapper.js"):
        p = DECODER / n
        exists = p.is_file() and p.stat().st_size > 0
        print(f"  {n}: {exists} size={p.stat().st_size if p.is_file() else 0}")
        if not exists:
            ok = False

    print("== bases ==")
    for cls in CLASSES:
        base = ROOT / "assets" / "chars" / "meshy" / cls / "base.glb"
        bak = ROOT / "assets" / "chars" / "meshy" / cls / "base.glb.pre_draco.bak"
        if not base.is_file():
            print(f"  {cls}: MISSING base")
            ok = False
            continue
        after = base.stat().st_size
        before = bak.stat().st_size if bak.is_file() else None
        draco = glb_has_draco(base)
        shrink_ok = before is None or after < before
        print(
            f"  {cls}: after={after} before={before} draco={draco} shrink_ok={shrink_ok}"
        )
        if not draco or not shrink_ok:
            ok = False

    print(f"VERIFY_OK {ok}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
