"""Sheet of the live store pictures per fighter (portrait 512, splash 1600x900, icon 128). usage: python -I live_sheet.py
-> shots/live_<fid>.jpg"""
from pathlib import Path
from PIL import Image, ImageDraw
P = Path(__file__).resolve().parent.parent
SK = {"kemdo": ["base", "highrim", "long_evening"], "nurrow": ["base", "noon_fair", "shadeprint"],
      "odrum": ["base", "noon_fair", "shadeprint"], "ulkro": ["base", "highrim", "long_evening"]}
for fid, sks in SK.items():
    W = Image.new("RGB", (256 + 640 + 10, 3 * 360 + 140), (20, 20, 24)); d = ImageDraw.Draw(W)
    for r, s in enumerate(sks):
        po = Image.open(P / "live/img" / f"{fid}_{s}_portrait_live.webp").convert("RGB").resize((256, 256))
        sp = Image.open(P / "live/img" / f"{fid}_{s}_splash_live.webp").convert("RGB").resize((640, 360))
        W.paste(po, (0, r * 360)); W.paste(sp, (266, r * 360)); d.text((4, r * 360 + 260), s, fill=(255, 230, 120))
    W.paste(Image.open(P / "live/img" / f"{fid}_icon_live.png").convert("RGB"), (0, 3 * 360 + 6))
    W.save(P / "shots" / f"live_{fid}.jpg", quality=88)
