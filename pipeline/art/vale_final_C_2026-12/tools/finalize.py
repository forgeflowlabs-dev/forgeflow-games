"""Write the chosen generations at the live formats (portrait 512x512 webp q85, splash 1600x900 webp q85, icon 128x128 PNG RGB)
and art_manifest.json. Picks recorded here after critical review against the GLB renders (shots/review)."""
import json
from pathlib import Path
from PIL import Image
H = Path(__file__).resolve().parent.parent
G = H / "work" / "gen"
RC = H.parent / "vale_meshy_fighters_C" / "build"
PICK = {  # look: (splash tag, portrait tag)
 "kemdo_base": ("a", "a"), "kemdo_highrim": ("a", "a"), "kemdo_long_evening": ("a", "a"),
 "nurrow_base": ("b", "b"), "nurrow_noon_fair": ("b", "a"), "nurrow_shadeprint": ("b", "a"),
 "odrum_base": ("a", "b"), "odrum_noon_fair": ("a", "a"), "odrum_shadeprint": ("b", "a"),
 "ulkro_base": ("a", "b"), "ulkro_highrim": ("a", "b"), "ulkro_long_evening": ("a", "a")}
ICONF = H / "work" / "icon_pick.json"
ICON = json.loads(ICONF.read_text(encoding="utf-8")) if ICONF.exists() else {}  # fid: [tag, [l,t,r,b] crop of the 1024 gen]
SA = json.loads((H / "work" / "suggested_art.json").read_text(encoding="utf-8"))
man = {}
for look, (st, pt) in PICK.items():
    fid = look.split("_")[0]
    Image.open(G / f"{look}_splash_{st}.png").convert("RGB").resize((1600, 900), Image.LANCZOS).save(H / f"{look}_splash.webp", "WEBP", quality=85, method=6)
    Image.open(G / f"{look}_portrait_{pt}.png").convert("RGB").resize((512, 512), Image.LANCZOS).save(H / f"{look}_portrait.webp", "WEBP", quality=85, method=6)
    m = man.setdefault(fid, {"model": str(RC / f"_{fid}_v5a" / f"{fid}_2k.glb"), "icon": None,
                             "suggested_art": {"height": SA[fid]["height"], "scale": SA[fid]["scale"]}, "looks": {}})
    e = {"portrait": str(H / f"{look}_portrait.webp"), "splash": str(H / f"{look}_splash.webp")}
    if not look.endswith("_base"):
        e = {"model": str(H / f"{look}.glb"), **e}
    m["looks"][look] = e
for fid, (tag, box) in ICON.items():
    Image.open(G / f"{fid}_base_icon_{tag}.png").convert("RGB").crop(tuple(box)).resize((128, 128), Image.LANCZOS).save(H / f"{fid}_icon.png", "PNG", optimize=True)
    man[fid]["icon"] = str(H / f"{fid}_icon.png")
for fid, m in man.items():
    for p in [m["model"], m["icon"]] + [v for e in m["looks"].values() for v in e.values()]:
        assert p and Path(p).exists(), (fid, p)
(H / "art_manifest.json").write_text(json.dumps(man, indent=2), encoding="utf-8")
print("ok", {f: len(m["looks"]) for f, m in man.items()})
