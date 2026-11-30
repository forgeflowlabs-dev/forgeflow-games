"""Compose the damage-frame shots of tools/cast/qc_moves.mjs into tools/cast/qc/moves_<class>.jpg.

  python tools/cast/compose_moves.py [class ...]

One row per attack of the class (chain first): a label column (slot, clip, damage time, side, the
real-sword tip bearing / distance ahead / gap to the opponent post, the right elbow angle, and for
chain blows the pose jump from the previous blow) + the side view + the fight-camera view.
Reads _work/moves/qc/measure.json and runtime/data/moves.js (chainFlow, via the report json).
Width 760 px.
"""
import os, sys, json
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
QCW = os.path.join(HERE, "_work", "moves", "qc")
OUT = os.path.join(HERE, "qc")
REPORT = os.path.join(HERE, "_work", "moves", "report.json")
FONT = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 12)
BOLD = ImageFont.truetype(r"C:\Windows\Fonts\arialbd.ttf", 13)
SMALL = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 11)
LW, CW, CH = 236, 262, 204


def main():
    meas = json.load(open(os.path.join(QCW, "measure.json")))
    rep = json.load(open(REPORT))["sets"]
    only = sys.argv[1:]
    for cls, m in meas.items():
        if only and cls not in only:
            continue
        S = rep[cls]
        flow = {f["to"]: f for f in S.get("chainFlow", [])}
        rows = m["rows"]
        head = 30
        img = Image.new("RGB", (LW + 2 * CW, head + len(rows) * CH), (24, 24, 28))
        d = ImageDraw.Draw(img)
        d.text((8, 7), f"{cls}  on {m['body']} ({m['weapon_prop']}{'' if m['shield'] == 'none' else ' + ' + m['shield']})  "
               f"chain {' > '.join(S['chain'])}   side view | fight camera", font=BOLD, fill=(240, 240, 240))
        for i, r in enumerate(rows):
            y = head + i * CH
            mv = S["moves"][r["slot"]]
            for j, view in enumerate(("side", "fight")):
                im = Image.open(os.path.join(HERE, r["files"][view])).convert("RGB")
                im = im.resize((CW, int(CW * im.size[1] / im.size[0])))
                img.paste(im.crop((0, 0, CW, min(CH, im.size[1]))), (LW + j * CW, y))
            t = r["tip"] or {}
            lines = [
                (BOLD, f"{r['slot']}", (255, 214, 90)),
                (FONT, f"{r['clip']}" + (f"  (for {r['missing']})" if r["missing"] else ""), (235, 235, 235)),
                (SMALL, f"damage frame {r['t']} s ({mv.get('damageFrameRule', '')}), side {r['side']}", (200, 200, 200)),
                (SMALL, f"wind-up {mv['windup']} s at {mv['rate']}x from {mv['startOffset']} s" + (f", hold {mv['hold']}" if mv.get("hold") else ""), (200, 200, 200)),
                (SMALL, f"{r.get('limb', 'blade tip')}: {t.get('bearing_deg')} deg, {t.get('fwd_m')} m ahead, h {t.get('up_m')}", (200, 200, 200)),
                (SMALL, f"opponent post at {r['opponent_m']} m: gap {t.get('to_post_axis_m')} m", (255, 150, 120) if (t.get("to_post_axis_m") or 0) > 0.2 else (150, 230, 150)),
                (SMALL, f"right elbow {r['elbow_deg']} deg (180 = straight)", (200, 200, 200)),
                (SMALL, f"lunge cap {list(mv['lungeCapByBody'].values())[0]} m / design {mv['lungeDesign']}", (200, 200, 200)),
            ]
            f = flow.get(r["slot"])
            if f:
                pd = f["poseDistance"]
                lines.append((SMALL, f"from {f['from']}: pose jump {pd['mean_deg']} deg mean" + (" (same take)" if f["sameTake"] else f", max {pd['max_deg']} {pd['worst_bone']}"),
                              (255, 150, 120) if pd["mean_deg"] > 15 else (150, 230, 150)))
            yy = y + 6
            for fnt, txt, col in lines:
                d.text((8, yy), txt, font=fnt, fill=col)
                yy += 18 if fnt is BOLD else 16
            d.line((0, y, img.size[0], y), fill=(60, 60, 66))
        os.makedirs(OUT, exist_ok=True)
        p = os.path.join(OUT, f"moves_{cls}.jpg")
        img.save(p, quality=86)
        print(p, img.size)


main()
