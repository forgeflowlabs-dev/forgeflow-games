"""Compose rendered cells into labelled contact sheets (system Python + Pillow).

  python tools/cast/compose_sheets.py [group ...]      default: every group with cells
  python tools/cast/compose_sheets.py --verify          compose the verify renders instead

Sheet width stays <= 768 px. Row label: clip name, pack, seconds, loop / in-place flags and
ground travel, read from clip_inventory.json. Each cell is stamped with its time in seconds.
"""
import os, sys, json, glob
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
CELLS = os.path.join(HERE, "_work", "cells")
QC = os.path.join(HERE, "qc")
INV = os.path.join(HERE, "clip_inventory.json")
CW, CH, LABEL = 80, 102, 196
FONT = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 11)
SMALL = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 9)
SHORT = {"Sword_and_Shield_Pack": "S&S", "Pro_Sword_and_Shield_Pack": "ProS&S", "Great_Sword_Pack": "GreatSword",
         "Pro_Melee_Axe_Pack": "Axe", "Male_Injured_Pack": "Injured", "Male_Locomotion_Pack": "Loco",
         "Action_Adventure_Pack": "Adventure"}


def compose_grid(group):
    """verify_* groups: one cell per test pose, 4 per row, label under each."""
    d = os.path.join(CELLS, group)
    meta = json.load(open(os.path.join(d, "meta.json")))
    cw, ch, lab, cols = 176, 224, 30, 4
    if group.startswith("verify_all"):
        # every shipped clip, paginated: 6 x 4 small cells per page
        per = 24
        for pg in range(0, len(meta), per):
            sub = meta[pg:pg + per]
            W, H = 6 * 96, 16 + 4 * (122 + 22)
            sheet = Image.new("RGB", (W, H), (245, 243, 238))
            dr = ImageDraw.Draw(sheet)
            dr.text((4, 2), "%s p%d  (key pose of every shipped clip)" % (group, pg // per + 1), fill=(0, 0, 0), font=FONT)
            for i, m in enumerate(sub):
                x, y = (i % 6) * 96, 16 + (i // 6) * 144
                p = os.path.join(d, "%02d_0.png" % m["idx"])
                if os.path.exists(p):
                    sheet.paste(Image.open(p).convert("RGB").resize((96, 122), Image.LANCZOS), (x, y))
                dr.text((x + 1, y + 123), m["name"][:20], fill=(0, 0, 0), font=SMALL)
                dr.text((x + 1, y + 133), m.get("info", "").replace("mesh z ", "z")[:24], fill=(60, 60, 60), font=SMALL)
            out = os.path.join(QC, "%s_p%d.png" % (group, pg // per + 1))
            sheet.save(out)
            print("SHEET", out, sheet.size)
        return
    rows = (len(meta) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * cw, 16 + rows * (ch + lab)), (245, 243, 238))
    dr = ImageDraw.Draw(sheet)
    dr.text((4, 2), "%s  (game body + shared clip GLB, three.js pose semantics)" % group, fill=(0, 0, 0), font=FONT)
    for i, m in enumerate(meta):
        x, y = (i % cols) * cw, 16 + (i // cols) * (ch + lab)
        p = os.path.join(d, "%02d_0.png" % m["idx"])
        if os.path.exists(p):
            sheet.paste(Image.open(p).convert("RGB"), (x, y))
        name = m["name"]
        dr.text((x + 2, y + ch + 1), name[:34], fill=(0, 0, 0), font=SMALL)
        dr.text((x + 2, y + ch + 15), m.get("info", "")[:38], fill=(60, 60, 60), font=SMALL)
    out = os.path.join(QC, "%s.png" % group)
    sheet.save(out)
    print("SHEET", out, sheet.size)


def compose(group, inv):
    if group.startswith("verify_"):
        return compose_grid(group)
    d = os.path.join(CELLS, group)
    meta = json.load(open(os.path.join(d, "meta.json")))
    ncol = max(len(m["frames"]) for m in meta)
    cw, ch = (96, 122) if group.startswith("z_") else (CW, CH)
    W, H = LABEL + ncol * cw, 16 + len(meta) * ch
    sheet = Image.new("RGB", (W, H), (245, 243, 238))
    dr = ImageDraw.Draw(sheet)
    dr.text((4, 2), "sheet_%s  (X Bot, 3/4 front-right, red bar = sword axis of right fist)" % group, fill=(0, 0, 0), font=FONT)
    for r, m in enumerate(meta):
        y = 16 + r * ch
        rec = inv.get((m["pack"], m["name"]), {})
        lines = [m["name"].replace("sword and shield ", "s&s ").replace("great sword ", "gs ").replace("standing ", ""),
                 "%s  %.2fs  %df" % (SHORT.get(m["pack"], m["pack"]), rec.get("seconds", 0), rec.get("frames", 0)),
                 "%s %s travel %.2fm" % ("LOOP" if rec.get("loops") else "once", "inplace" if rec.get("in_place") else "moves", rec.get("hips_travel_m", 0)),
                 "R-hand %.1fm/s @%.2fs" % (rec.get("rhand_peak_speed_mps", 0), rec.get("rhand_peak_t", 0)),
                 "hips %.2f->min %.2f" % (rec.get("hips_height_start_m", 0), rec.get("hips_height_min_m", 0))]
        for i, t in enumerate(lines):
            dr.text((4, y + 4 + i * 14), t, fill=(0, 0, 0) if i == 0 else (60, 60, 60), font=FONT if i == 0 else SMALL)
        dr.line([(0, y), (W, y)], fill=(180, 180, 180))
        for k, f in enumerate(m["frames"]):
            p = os.path.join(d, "%02d_%d.png" % (m["idx"], k))
            if not os.path.exists(p):
                continue
            im = Image.open(p).convert("RGB").resize((cw, ch), Image.LANCZOS)
            sheet.paste(im, (LABEL + k * cw, y))
            t = (f - m["frames"][0]) / m.get("fps", 30)
            dr.text((LABEL + k * cw + 2, y + ch - 11), "%.2f" % t, fill=(0, 0, 0), font=SMALL)
    out = os.path.join(QC, "sheet_%s.png" % group)
    sheet.save(out)
    print("SHEET", out, sheet.size)


def main():
    os.makedirs(QC, exist_ok=True)
    inv = {}
    if os.path.exists(INV):
        for r in json.load(open(INV))["clips"]:
            inv[(r["pack"], r["name"])] = r
    groups = [a for a in sys.argv[1:] if not a.startswith("--")]
    if not groups:
        groups = sorted(os.path.basename(os.path.dirname(p)) for p in glob.glob(os.path.join(CELLS, "*", "meta.json")))
    for g in groups:
        compose(g, inv)


main()
