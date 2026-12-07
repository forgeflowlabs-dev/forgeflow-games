#!/usr/bin/env python3
"""Dungeon Forge: wire-ready Draco pack for Mixamo party bases.

1) Copy Three.js Draco decoder files from Last Circle (or Colosseum) vendor.
2) Backup each meshy/*/base.glb → base.glb.pre_draco.bak (once).
3) Compress base.glb with gltf-transform draco (mesh only; keep textures).

Usage:
  python tools/df_draco_pack.py
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CHARS = ROOT / "assets" / "chars" / "meshy"
CLASSES = ("knight", "barbarian", "rogue", "sorceress")

DECODER_DEST = (
    ROOT / "assets" / "vendor" / "three" / "examples" / "jsm" / "libs" / "draco"
)
DECODER_NAMES = (
    "draco_decoder.js",
    "draco_decoder.wasm",
    "draco_wasm_wrapper.js",
)

# Prefer sibling games that already ship the decoder pack.
DECODER_SOURCES = [
    ROOT.parent / "last-circle" / "assets" / "vendor" / "three" / "examples" / "jsm" / "libs" / "draco",
    ROOT.parent / "pirates-cove" / "assets" / "vendor" / "three" / "examples" / "jsm" / "libs" / "draco",
    ROOT.parent / "colosseum" / "assets" / "vendor" / "three" / "examples" / "jsm" / "libs" / "draco",
]


def find_decoder_src() -> Path:
    for p in DECODER_SOURCES:
        if all((p / n).is_file() for n in DECODER_NAMES):
            return p
    raise SystemExit(
        "No Draco decoder source found. Expected under last-circle/pirates-cove/colosseum vendor."
    )


def copy_decoders() -> Path:
    src = find_decoder_src()
    DECODER_DEST.mkdir(parents=True, exist_ok=True)
    for n in DECODER_NAMES:
        dst = DECODER_DEST / n
        shutil.copy2(src / n, dst)
        print(f"  decoder: {dst} ({dst.stat().st_size} bytes)")
    return src


def find_gltf_transform() -> list[str]:
    """Return argv prefix to run gltf-transform CLI."""
    # Prefer global / PATH binary.
    which = shutil.which("gltf-transform")
    if which:
        return [which]
    # npx fallback (pinned major for stability)
    npx = shutil.which("npx")
    if npx:
        return [npx, "--yes", "@gltf-transform/cli@4.1.1"]
    raise SystemExit("gltf-transform not found (install globally or ensure npx works)")


def compress_base(cls: str, gt: list[str]) -> dict:
    base = CHARS / cls / "base.glb"
    if not base.is_file():
        return {"cls": cls, "ok": False, "err": f"missing {base}"}

    bak = CHARS / cls / "base.glb.pre_draco.bak"
    if not bak.is_file():
        shutil.copy2(base, bak)
        print(f"  backup: {bak.name} ({bak.stat().st_size} bytes)")
    else:
        print(f"  backup exists: {bak.name} ({bak.stat().st_size} bytes)")

    # Compress from backup so re-runs stay lossless relative to pre-draco mesh.
    src = bak if bak.is_file() else base
    tmp = CHARS / cls / "base.draco.tmp.glb"
    if tmp.exists():
        tmp.unlink()

    # Mesh Draco only; leave textures as-is (already 512 JPEG from Mixamo web pack).
    cmd = gt + [
        "draco",
        str(src),
        str(tmp),
        "--method",
        "edgebreaker",
        "--encode-speed",
        "5",
        "--decode-speed",
        "5",
        "--quantize-position",
        "14",
        "--quantize-normal",
        "10",
        "--quantize-texcoord",
        "12",
        "--quantize-color",
        "8",
        "--quantize-generic",
        "12",
    ]
    print(f"  run: {' '.join(cmd)}")
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0 or not tmp.is_file():
        err = (r.stderr or r.stdout or "gltf-transform failed").strip()
        if tmp.exists():
            tmp.unlink()
        return {"cls": cls, "ok": False, "err": err, "before": bak.stat().st_size if bak.is_file() else None}

    before = bak.stat().st_size if bak.is_file() else src.stat().st_size
    after = tmp.stat().st_size
    # Atomic-ish replace
    base_out = CHARS / cls / "base.glb"
    if base_out.exists():
        base_out.unlink()
    tmp.replace(base_out)
    ratio = after / before if before else 0
    print(f"  {cls}: {before} -> {after} ({ratio:.3f})")
    return {
        "cls": cls,
        "ok": True,
        "before": before,
        "after": after,
        "ratio": round(ratio, 3),
        "path": str(base_out),
    }


def main() -> int:
    print(f"ROOT={ROOT}")
    print("== copy Draco decoders ==")
    src = copy_decoders()
    print(f"  from: {src}")

    print("== compress bases ==")
    gt = find_gltf_transform()
    print(f"  tool: {gt}")
    results = []
    for cls in CLASSES:
        print(f"-- {cls}")
        results.append(compress_base(cls, gt))

    ok = all(r.get("ok") for r in results)
    print("== summary ==")
    for r in results:
        print(r)
    print(f"ALL_OK {ok}")

    report = ROOT / "tools" / "df_draco_report.md"
    lines = [
        "# Dungeon Forge Draco pack",
        "",
        f"- Decoder path: `{DECODER_DEST.as_posix()}`",
        f"- Decoder source: `{src.as_posix()}`",
        "",
        "| Class | Before | After | Ratio | OK |",
        "|-------|--------|-------|-------|----|",
    ]
    for r in results:
        if r.get("ok"):
            lines.append(
                f"| {r['cls']} | {r['before']} | {r['after']} | {r['ratio']} | yes |"
            )
        else:
            lines.append(f"| {r.get('cls')} | — | — | — | no: {r.get('err','')} |")
    lines.append("")
    lines.append(f"ALL_OK: `{ok}`")
    report.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"report: {report}")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
