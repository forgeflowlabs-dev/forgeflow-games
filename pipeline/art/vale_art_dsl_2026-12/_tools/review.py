import sys
from pathlib import Path
from PIL import Image
W = Path(__file__).resolve().parent.parent / "_work"
fid, tag = sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else "a"
looks = {"ardit": ["ardit_base", "ardit_chalkline", "ardit_first_bell"], "dunsom": ["dunsom_base", "dunsom_highrim", "dunsom_almanac"],
         "lisvel": ["lisvel_base", "lisvel_gorgewalk", "lisvel_almanac"]}[fid]
s = Image.new("RGB", (800 + 450 + 350, 3 * 450), (20, 20, 20))
for r, l in enumerate(looks):
    def pick(k):
        c = sorted((W / "gen").glob(f"{l}_{k}_*.png"))
        sel = [p for p in c if p.stem.endswith("_" + tag)] or c[-1:]
        return sel[0]
    s.paste(Image.open(pick("splash")).resize((800, 450)), (0, r * 450))
    s.paste(Image.open(pick("portrait")).resize((450, 450)), (800, r * 450))
    s.paste(Image.open(W / "renders" / f"{l}_face.png").resize((350, 450)), (1250, r * 450))
s.save(W / f"review_{fid}_{tag}.png")
