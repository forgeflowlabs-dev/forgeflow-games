"""Pick the chosen generation per slot and write final files at the live formats (portrait 512x512 webp, splash 1600x900 webp, icon 128x128 png RGB)."""
import json
from pathlib import Path
from PIL import Image
HERE = Path(__file__).resolve().parent.parent
G = HERE / "_work" / "gen"
PICK = {  # look: (splash tag, portrait tag)
 "dunsom_base": ("a", "a"), "dunsom_highrim": ("b", "b"), "dunsom_almanac": ("a", "a"),
 "ardit_base": ("a", "a"), "ardit_chalkline": ("a", "a"), "ardit_first_bell": ("a", "a"),
 "lisvel_base": ("a", "b"), "lisvel_gorgewalk": ("b", "b"), "lisvel_almanac": ("b", "a")}
ICON = json.loads((HERE / "_work" / "icon_pick.json").read_text(encoding="utf-8")) if (HERE / "_work" / "icon_pick.json").exists() else {}
# head-and-shoulders crop of the 1024 icon generation, measured from the review sheet
ICON_CROP = {"dunsom": (300, 30, 940, 670), "ardit": (192, 20, 832, 660), "lisvel": (192, 20, 832, 660)}
man = {}
for look, (st, pt) in PICK.items():
    fid = look.split("_")[0]
    sp = Image.open(G / f"{look}_splash_{st}.png").convert("RGB").resize((1600, 900), Image.LANCZOS)
    po = Image.open(G / f"{look}_portrait_{pt}.png").convert("RGB").resize((512, 512), Image.LANCZOS)
    sp.save(HERE / f"{look}_splash.webp", "WEBP", quality=85, method=6)
    po.save(HERE / f"{look}_portrait.webp", "WEBP", quality=85, method=6)
    m = man.setdefault(fid, {"icon": None, "looks": {}})
    m["looks"][look] = {"portrait": str(HERE / f"{look}_portrait.webp"), "splash": str(HERE / f"{look}_splash.webp")}
for fid, tag in ICON.items():
    ic = Image.open(G / f"{fid}_base_icon_{tag}.png").convert("RGB")
    ic = ic.crop(ICON_CROP[fid]).resize((128, 128), Image.LANCZOS)  # tighter head crop like the live icons
    ic.save(HERE / f"{fid}_icon.png", "PNG", optimize=True)
    man[fid]["icon"] = str(HERE / f"{fid}_icon.png")
(HERE / "art_manifest.json").write_text(json.dumps(man, indent=2), encoding="utf-8")
print("ok", {f: bool(m["icon"]) for f, m in man.items()})
