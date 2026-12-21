"""vale_final_A (2026-12-19): write the chosen generations at the live formats (portrait 512x512 webp, splash 1600x900 webp,
icon 128x128 png RGB) into the folder root, then art_manifest.json at the folder root. Picks: images/_work/picks.json
{"<look>": {"splash": tag, "portrait": tag}, "<fid>_icon": {"tag": t, "crop": [x0, y0, x1, y1]}}."""
import json
from pathlib import Path
from PIL import Image
HERE = Path(__file__).resolve().parent.parent
G = HERE / "images" / "_work" / "gen"
OUT = HERE   # final files at the folder root, next to the skin GLBs
PICK = json.loads((HERE / "images" / "_work" / "picks.json").read_text(encoding="utf-8"))
RC = HERE.parent / "vale_meshy_fighters_A" / "build"
cat = json.loads((HERE / "live" / "catalog_2026.12.2.json").read_text(encoding="utf-8"))
man = {}
for fid in ("burdam", "ervet", "hesmi"):
    m = man[fid] = {"model": str((RC / f"_{fid}_v5a" / f"{fid}_2k.glb").resolve()), "icon": None, "looks": {}}
    for s in [s for s in cat["skins"] if s["fighter"] == fid]:
        look = s["id"]; p = PICK.get(look, {})
        e = {}
        if s["tier"] != "base":
            e["model"] = str((HERE / f"{look}.glb").resolve())
        for kind, size in (("portrait", (512, 512)), ("splash", (1600, 900))):
            if kind in p:
                im = Image.open(G / f"{look}_{kind}_{p[kind]}.png").convert("RGB").resize(size, Image.LANCZOS)
                dst = OUT / f"{look}_{kind}.webp"; im.save(dst, "WEBP", quality=85, method=6); e[kind] = str(dst.resolve())
        m["looks"][look] = e
    ic = PICK.get(f"{fid}_icon")
    if ic:
        im = Image.open(G / f"{fid}_base_icon_{ic['tag']}.png").convert("RGB")
        if ic.get("crop"):
            im = im.crop(tuple(ic["crop"]))
        dst = OUT / f"{fid}_icon.png"; im.resize((128, 128), Image.LANCZOS).save(dst, "PNG", optimize=True); m["icon"] = str(dst.resolve())
(HERE / "art_manifest.json").write_text(json.dumps(man, indent=2), encoding="utf-8")
for fid, m in man.items():
    print(fid, "icon" if m["icon"] else "NO ICON", {k: sorted(v) for k, v in m["looks"].items()})
