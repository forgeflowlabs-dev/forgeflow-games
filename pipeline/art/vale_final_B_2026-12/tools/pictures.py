"""Store / UI pictures for the NEW Sukri / Ilsheta / Marund looks (vale_final_B, 2026-12-20).
Stages (each skips outputs that exist; FORCE=1 for render redo; never re-spends an existing xAI output):
  render    Edge renders (transparent) of the look's GLB, idle t=0.3: full body (splash), bust (portrait), head (icon)
  comp      composites: splash 1280x720 on the look's cleaned live backdrop (work/gen/<look>_backdrop.png);
            portrait 1024x1024 on a blurred backdrop crop; icon 1024x1024 head on the live icon's glow colours
  gen       xAI painterly pass on each composite (tools/xai_edit.py; prompt work/gen/prompts/<out>.txt)
  final     resize / encode to the live formats: <look>_splash.webp 1600x900, <look>_portrait.webp 512x512,
            <fighter>_icon.png 128x128 (RGB) -> output folder root
usage: python -I pictures.py <stage> [look ...]    looks: <fighter>_base | alt skin ids"""
import json, os, subprocess, sys
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
P = Path(__file__).resolve().parent.parent
T = P / "tools"; G = P / "work" / "gen"; R = P / "work" / "pic_r"; C = P / "work" / "pic_c"
LOOKS = {"sukri": ["sukri_base", "sukri_stillwater", "sukri_shadeprint"],
         "ilsheta": ["ilsheta_base", "ilsheta_stillwater", "ilsheta_first_bell"],
         "marund": ["marund_base", "marund_gorgewalk", "marund_long_evening"]}
FID = {l: f for f, ls in LOOKS.items() for l in ls}
RC = "../vale_meshy_fighters_B/build/{f}/{f}_2k.glb"
# camera per fighter: full body (ty, d), bust (ty, d), head (ty, d)  (viewer cam=body, fov 30)
CAM = {"sukri": {"full": (0.92, 5.2), "bust": (1.38, 2.1), "head": (1.52, 1.05)},
       "ilsheta": {"full": (1.0, 5.6), "bust": (1.45, 2.1), "head": (1.50, 1.15)},
       "marund": {"full": (1.15, 6.2), "bust": (1.65, 2.6), "head": (1.72, 1.7)}}
# light per look: sun dir, sun colour, rim colour (matched to the live splash mood)
LIGHT = {"base": ("-3,5,5", "fff1dc", "ffd9a8"), "stillwater": ("-3,6,4", "e4f2f0", "cfe8ff"), "shadeprint": ("-3,5,5", "eee6ff", "d8c8ff"),
         "first_bell": ("-3,5,5", "fff0d8", "ffcf90"), "gorgewalk": ("-3,6,4", "eef2ff", "dfe8ff"), "long_evening": ("-3,5,5", "ffe6d0", "ffb080")}


def look_file(look):
    f = FID[look]
    return RC.format(f=f) if look.endswith("_base") else f"work/skins/{look}.glb"


def light_q(look):
    key = "base" if look.endswith("_base") else look.split("_", 1)[1]
    s, sc, rc = LIGHT[key]
    return f"sun={s}&sunc={sc}&suni=2.4&hemi=1.3&rim=2.2&rimc={rc}&rimp=4,5,-5"


def render(looks):
    jobs = []
    for look in looks:
        f = FID[look]
        for kind, (w, h) in (("full", (1000, 1250)), ("bust", (1000, 1000)), ("head", (1000, 1000))):
            if kind == "head" and not look.endswith("_base"):
                continue
            ty, d = CAM[f][kind]
            jobs.append({"out": str(R / f"{look}_{kind}.png"), "w": w, "h": h,
                         "q": f"file={look_file(look)}&clipsfrom={RC.format(f=f)}&clip=idle&t=0.3&yaw=-25&cam=body&ty={ty}&d={d}&bg=none&grid=0&{light_q(look)}"})
    R.mkdir(parents=True, exist_ok=True); jf = R / "_jobs.json"; json.dump(jobs, open(jf, "w"), indent=1)
    subprocess.run([sys.executable, "-I", str(T / "render.py"), str(jf)], check=True)


def alpha_bbox(im):
    a = np.asarray(im)[..., 3] > 8; ys, xs = np.flatnonzero(a.any(1)), np.flatnonzero(a.any(0))
    return xs.min(), ys.min(), xs.max() + 1, ys.max() + 1


def grade(fig, bg_mean, k=0.12):
    """pull the render's colour slightly toward the backdrop's mean tone (scene light), alpha kept"""
    a = np.asarray(fig).astype(np.float64); rgb = a[..., :3]
    tint = np.asarray(bg_mean, np.float64) / max(np.mean(bg_mean), 1) * rgb.mean(-1, keepdims=True)
    a[..., :3] = rgb * (1 - k) + tint * k
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8), "RGBA")


def comp(looks):
    C.mkdir(parents=True, exist_ok=True)
    for look in looks:
        f = FID[look]; bd = Image.open(G / f"{look}_backdrop.png").convert("RGB").resize((1280, 720), Image.LANCZOS)
        mean = np.asarray(bd).reshape(-1, 3).mean(0)
        # splash: figure (incl. prop) 78 % of frame height, feet at 91 %, centred at 63 % of the width
        fig = Image.open(R / f"{look}_full.png").convert("RGBA"); fig = fig.crop(alpha_bbox(fig))
        H = int(720 * 0.78); fig = grade(fig.resize((int(fig.width * H / fig.height), H), Image.LANCZOS), mean)
        x = int(1280 * 0.63 - fig.width / 2); y = int(720 * 0.91) - H
        sh = Image.new("L", (1280, 720), 0); ImageDraw.Draw(sh).ellipse((x + fig.width * 0.18, y + H - 16, x + fig.width * 0.82, y + H + 14), fill=120)
        sh = sh.filter(ImageFilter.GaussianBlur(9)); out = bd.copy()
        out.paste(Image.new("RGB", out.size, (20, 18, 24)), (0, 0), sh); out.paste(fig, (x, y), fig)
        out.save(C / f"{look}_splash.png")
        # portrait: bust on the backdrop region around the figure's head, blurred
        bust = Image.open(R / f"{look}_bust.png").convert("RGBA")
        cx = x + fig.width // 2; cy = y + int(H * 0.25)
        crop = bd.crop((max(cx - 230, 0), max(cy - 230, 0), max(cx - 230, 0) + 460, max(cy - 230, 0) + 460)).resize((1024, 1024), Image.LANCZOS).filter(ImageFilter.GaussianBlur(7))
        bb = alpha_bbox(bust); s = 1024 * 1.0 / 1000; b2 = grade(bust.resize((int(bust.width * s), int(bust.height * s)), Image.LANCZOS), mean)
        crop.paste(b2, (0, 0), b2); crop.save(C / f"{look}_portrait.png")
        if look.endswith("_base"):
            # icon: head close-up on the live icon's own ground (radial glow between its centre-top and corner colours)
            li = np.asarray(Image.open(P / "live" / "img" / f"{f}_art_icon.png").convert("RGB")).astype(float)
            c_edge = li[:6, :6].reshape(-1, 3).mean(0); c_glow = li[2:12, 54:74].reshape(-1, 3).mean(0)
            yy, xx = np.mgrid[0:1024, 0:1024]; r = np.clip(np.hypot(xx - 512, yy - 380) / 700, 0, 1)[..., None]
            ground = Image.fromarray((c_glow * (1 - r) + c_edge * r).astype(np.uint8))
            head = Image.open(R / f"{look}_head.png").convert("RGBA").resize((1024, 1024), Image.LANCZOS)
            ground.paste(head, (0, 0), head); ground.save(C / f"{f}_icon.png")
        print("comp", look)


def gen(looks):
    for look in looks:
        f = FID[look]
        names = [f"{look}_splash", f"{look}_portrait"] + ([f"{f}_icon"] if look.endswith("_base") else [])
        for n in names:
            pf = G / "prompts" / f"{n}.txt"
            if not pf.exists():
                print("NO PROMPT", pf); continue
            r = subprocess.run([sys.executable, "-I", str(T / "xai_edit.py"), str(G / f"{n}.png"), str(pf), str(C / f"{n}.png")], capture_output=True, text=True, encoding="utf-8")
            print(r.stdout.strip(), r.stderr.strip()[-300:])


def final(looks):
    for look in looks:
        f = FID[look]
        sp = Image.open(G / f"{look}_splash.png").convert("RGB").resize((1600, 900), Image.LANCZOS)
        sp.save(P / f"{look}_splash.webp", "WEBP", quality=82, method=6)
        pp = [G / f"{look}_portrait_r{k}.png" for k in (3, 2)] + [G / f"{look}_portrait.png"]   # 2026-12-20: latest accepted retry wins
        po = Image.open(next(x for x in pp if x.exists())).convert("RGB"); w = min(po.size)
        po = po.crop(((po.width - w) // 2, (po.height - w) // 2, (po.width + w) // 2, (po.height + w) // 2)).resize((512, 512), Image.LANCZOS)
        po.save(P / f"{look}_portrait.webp", "WEBP", quality=82, method=6)
        if look.endswith("_base"):
            icp = G / f"{f}_icon_r2.png"   # 2026-12-20: r1 icons zoomed out (full body) = rejected; r2 = tight head framing
            ic = Image.open(icp if icp.exists() else G / f"{f}_icon.png").convert("RGB"); w = min(ic.size)
            ic = ic.crop(((ic.width - w) // 2, (ic.height - w) // 2, (ic.width + w) // 2, (ic.height + w) // 2)).resize((128, 128), Image.LANCZOS)
            ic.save(P / f"{f}_icon.png", "PNG", optimize=True)
        print("final", look)


if __name__ == "__main__":
    stage = sys.argv[1]; looks = sys.argv[2:] or [l for ls in LOOKS.values() for l in ls]
    {"render": render, "comp": comp, "gen": gen, "final": final}[stage](looks)
