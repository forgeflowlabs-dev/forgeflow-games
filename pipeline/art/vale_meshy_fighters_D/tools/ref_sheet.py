"""reference-set contact sheet (fighters_D). usage: python -I ref_sheet.py <fid> <front> <side> <back> <prop|-> <design> <hand boxes x0,y0,x1,y1;...>
-> shots/<fid>_reference_set.jpg (finals from concepts/views/final, design from concepts/views)"""
import sys
from PIL import Image, ImageDraw, ImageFont
fid, fr, sd, bk, pr, ds, hb = sys.argv[1:8]
V = "concepts/views/final/"
def flat(im):
    im = im.convert("RGBA"); b = Image.new("RGB", im.size, (214, 214, 218)); b.paste(im, mask=im.split()[3]); return b
order = [(fr, "FRONT (sent 1st)"), (sd, "SIDE (sent)"), (bk, "BACK (sent)")] + ([(pr, "PROP (single image to 3D)")] if pr != "-" else [])
tw, th = 432, 576; sh = Image.new("RGB", (tw * 4 + 50, th + 60 + 250), (236, 236, 240)); d = ImageDraw.Draw(sh); ft = ImageFont.truetype("arial.ttf", 16)
d.text((10, 8), f"{fid} reference set: xAI grok-imagine-image-2.0 (design front generated, other views edited from the empty-hand front); backgrounds removed", fill=(20, 20, 20), font=ft)
for i, (n, lab) in enumerate(order):
    sh.paste(flat(Image.open(V + n + ".png")).resize((tw, th)), (10 + i * (tw + 10), 35)); d.text((10 + i * (tw + 10), 35 + th + 3), lab + ": " + n, fill=(20, 20, 20), font=ft)
f = flat(Image.open(V + fr + ".png"))
for k, b in enumerate(hb.split(";")):
    x0, y0, x1, y1 = map(int, b.split(",")); h = f.crop((x0, y0, x1, y1)); h = h.resize((int(h.width * 240 / h.height), 240)); sh.paste(h, (10 + k * 380, th + 75))
d.text((10, th + 55), "Hands (cropped from the front, enlarged): right | left", fill=(20, 20, 20), font=ft)
dz = flat(Image.open("concepts/views/" + ds + ".png")); dz = dz.resize((int(dz.width * 240 / dz.height), 240)); sh.paste(dz, (800, th + 75)); d.text((810 + dz.width, th + 80), "design front: " + ds, fill=(20, 20, 20), font=ft)
sh.save(f"shots/{fid}_reference_set.jpg", quality=90); print(sh.size)
