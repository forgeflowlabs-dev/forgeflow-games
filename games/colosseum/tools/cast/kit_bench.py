"""Lane "kit": bench shots of every kit piece in a carrier's hands + the full-kit sheet (system Python, CDP).

Called through build_kit.py:  python tools/cast/build_kit.py shots [piece ...] [--port=9666] [--force]
                              python tools/cast/build_kit.py sheet [--port=9666]
Needs the rig Chrome:         node tools/rig/launch.mjs kit --port=9666 --size=1280x800 --force_high_performance_gpu
Writes qc/kit_bench_<piece>.jpg (guard / strike / block close-ups + the fight camera), qc/_sheet_kit.jpg,
and the measurements (kitProbe in each pose) into tools/cast/kit_bench.json -> bench / sheet.
"""
import json
import time
from pathlib import Path

import build_helmets as BH

HERE = Path(__file__).resolve().parent
GAME = HERE.parent.parent
QC = HERE / "qc"
WORK = HERE / "_work" / "kit"
MANIFEST = GAME / "assets" / "props" / "kit" / "kit.json"
BENCH_JSON = HERE / "kit_bench.json"          # bench measurements (kit.json is written by Blender)

CLS = {"murmillo": "sword_shield", "secutor": "sword_shield", "provocator": "sword_shield", "thraex": "curved_shield",
       "hoplomachus": "spear_shield", "eques": "spear_shield", "retiarius": "trident_net", "dimachaerus": "dual_swords",
       "crupellarius": "onehand_heavy", "scissor": "arm_blade", "minotaur": "boss_greatblade"}
ATTACK = {"sword_shield": "ss_attack_r2l", "curved_shield": "ss_attack_r2l", "spear_shield": "thrust_spear_overhand",
          "trident_net": "thrust_2h_polearm", "dual_swords": "ax_attack_horizontal", "onehand_heavy": "ax_attack_horizontal",
          "arm_blade": "ax_attack_horizontal", "boss_greatblade": "gs_attack_r2l"}
GUARD = {"trident_net": "guard_2h_polearm"}
HELMET = {"murmillo": "murmillo", "secutor": "secutor", "thraex": "thraex", "hoplomachus": "hoplomachus", "provocator": "provocator",
          "eques": "eques", "crupellarius": "crupellarius", "scissor": "scissor"}

# piece -> [(carrier body, URL params, close camera)]
SHOTS = {
    "gladius": [("murmillo", "", "hand"), ("crupellarius", "", "hand"), ("dimachaerus", "", "lhand")],
    "sica": [("thraex", "", "hand"), ("scissor", "", "hand")],
    "spatha": [("secutor", "&weapon=spatha&blazon=oxblood", "hand")],
    "pugio": [("retiarius", "", "kitWide")],
    "rudis": [("murmillo", "&weapon=rudis&shield=practice_board", "hand")],
    "hasta": [("hoplomachus", "", "hand"), ("eques", "", "hand")],
    "trident": [("retiarius", "", "kitWide")],
    "contus": [("eques", "&weapon=contus", "kitWide")],
    "labrys": [("minotaur", "", "kitWide")],
    "scissor_blade": [("scissor", "", "lhand")],
    "scutum": [("murmillo", "", "lhand"), ("secutor", "", "shieldBack"), ("provocator", "", "lhand")],
    "parmula": [("thraex", "", "lhand")],
    "round_bronze": [("hoplomachus", "", "shieldBack")],
    "cavalry": [("eques", "", "lhand")],
    "practice_board": [("murmillo", "&weapon=rudis&shield=practice_board", "shieldBack")],
    "net_bundle": [("retiarius", "", "lhand")],
    "net_drape": [("secutor", "&drape=1&weapon=gladius", "kitWide")],
}


def read_json(p, d):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return d


def poses(c, slug, manifest_eval):
    cls = CLS[slug]
    bc = c.eval(f"__CAST__.S.manifest.by_class[{json.dumps(cls)}]")
    guard = GUARD.get(cls, bc["guard_idle"][0])
    atk = ATTACK[cls]
    blk = bc["block_hold"][0]
    proofj = read_json(HERE / "proof.json", {"bodies": {}})
    pcl = {x["clip"]: x for x in (proofj["bodies"].get(slug) or {}).get("clips", [])}
    t_atk = ((pcl.get(atk) or {}).get("attack") or {}).get("cone_t")
    if not t_atk:
        st = c.eval(f"__CAST__.S.manifest.clips[{json.dumps(atk)}].strike")
        t_atk = (st or {}).get("strike_t", 0.5)
    t_blk = c.eval(f"__CAST__.S.manifest.clips[{json.dumps(blk)}].seconds") * 0.5
    return [("guard", guard, 0.8), ("strike", atk, t_atk), ("block", blk, t_blk)], (proofj["bodies"].get(slug) or {}).get("ground_fit_lift_m", 0)


def pose_js(clip, t, cam, rm=False):
    return (f"(async () => {{ await __CAST__.play({json.dumps(clip)}, {{ fade: 0 }}); __CAST__.pause(true); "
            f"__CAST__.rootMotion({str(rm).lower()}); __CAST__.setTime({t}); __CAST__.cam({json.dumps(cam)}); __CAST__.render(); "
            f"return __CAST__.kitProbe(); }})()")


def compose(cells, out, cw=384, ch=240, cols=4, title=None):
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 13)
    rows = (len(cells) + cols - 1) // cols
    top = 20 if title else 0
    sh = Image.new("RGB", (cols * cw, rows * (ch + 18) + top), (24, 22, 20))
    dr = ImageDraw.Draw(sh)
    if title:
        dr.text((6, 3), title, fill=(255, 236, 200), font=font)
    for i, (f, label) in enumerate(cells):
        x, y = (i % cols) * cw, (i // cols) * (ch + 18) + top
        if f and Path(f).exists():
            sh.paste(Image.open(f).resize((cw, ch)), (x, y + 18))
        dr.text((x + 4, y + 2), label, fill=(240, 230, 210), font=font)
    sh.save(out, quality=88)


def shots(pieces, port, force):
    QC.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    c = BH.CDP(port)
    bench = {}
    for piece in (pieces or list(SHOTS)):
        cells = []
        rec = {}
        for slug, extra, cam in SHOTS[piece]:
            helm = HELMET.get(slug)
            q = f"&kit=1&body={slug}" + (f"&helmet={helm}" if helm else "") + extra
            BH.open_bench(c, q)
            errs = c.eval("__CAST__.errors.slice()")
            ps, lift = poses(c, slug, None)
            c.eval(f"__CAST__.setLift({lift})")
            r = {"query": q, "page_errors": errs, "kit": c.eval("__CAST__.kitInfo()").get("extras"), "poses": {}}
            for name, clip, t in ps:
                f = WORK / f"bench_{piece}_{slug}_{name}.jpg"
                r["poses"][name] = {"clip": clip, "t": round(t, 3), "probe": c.eval(pose_js(clip, t, cam))}
                time.sleep(0.3)
                c.shot(f)
                cells.append((f, f"{slug} {name} ({clip} @ {t:.2f}s)"))
            f = WORK / f"bench_{piece}_{slug}_fight.jpg"
            c.eval(pose_js(ps[0][1], ps[0][2], "fight", True))
            time.sleep(0.3)
            c.shot(f)
            cells.append((f, f"{slug} guard, fight camera"))
            rec[slug] = r
            BH.log(piece, slug, json.dumps({k: v["probe"] for k, v in r["poses"].items()})[:600], "errors", len(errs))
        compose(cells, QC / f"kit_bench_{piece}.jpg", title=f"kit: {piece} on the bench (closed fists come from the runtime's grip layer, not shown here)")
        bench[piece] = rec
    m = read_json(BENCH_JSON, {})
    m.setdefault("bench", {}).update(bench)
    BH.write_json(BENCH_JSON, m)
    return 0


SHEET = ["murmillo", "secutor", "provocator", "thraex", "hoplomachus", "eques", "retiarius", "dimachaerus", "crupellarius",
         "scissor", "minotaur", "paegniarius"]


def sheet(port, force=False):
    c = BH.CDP(port)
    cells, rec = [], {}
    for slug in SHEET:
        body = "murmillo" if slug == "paegniarius" else slug
        helm = HELMET.get(slug)
        extra = "&weapon=rudis&shield=practice_board" if slug == "paegniarius" else ""
        q = f"&kit=1&body={body}" + (f"&helmet={helm}" if helm else "") + extra
        BH.open_bench(c, q)
        ps, lift = poses(c, body, None)
        c.eval(f"__CAST__.setLift({lift})")
        rec[slug] = {"query": q, "errors": c.eval("__CAST__.errors.slice()"), "poses": {}}
        for name, clip, t in ps[:2]:
            f = WORK / f"sheet_{slug}_{name}.jpg"
            rec[slug]["poses"][name] = c.eval(pose_js(clip, t, "fight", True))
            time.sleep(0.3)
            c.shot(f)
        BH.log("sheet", slug, "errors", len(rec[slug]["errors"]))
    # crop the fighter out of each 768x480 fight view (he stands round x 0.5 W, y 0.53 H), two rows: guard, strike
    from PIL import Image, ImageDraw, ImageFont
    font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 13)
    cw, ch = 170, 290
    sh = Image.new("RGB", (cw * len(SHEET), 2 * (ch + 18)), (24, 22, 20))
    dr = ImageDraw.Draw(sh)
    for i, slug in enumerate(SHEET):
        for r, name in enumerate(("guard", "strike")):
            f = WORK / f"sheet_{slug}_{name}.jpg"
            im = Image.open(f)
            W, H = im.size
            bh = 0.62 * H
            bw = bh * cw / ch
            box = (int(W * 0.5 - bw / 2), int(0.52 * H - bh / 2), int(W * 0.5 + bw / 2), int(0.52 * H + bh / 2))
            sh.paste(im.crop(box).resize((cw, ch)), (i * cw, r * (ch + 18) + 18))
            dr.text((i * cw + 4, r * (ch + 18) + 2), f"{slug} {name}" + (" (murmillo body)" if slug == "paegniarius" and r == 0 else ""), fill=(240, 230, 210), font=font)
    sh.save(QC / "_sheet_kit.jpg", quality=88)
    m = read_json(BENCH_JSON, {})
    m["sheet"] = rec
    BH.write_json(BENCH_JSON, m)
    BH.log("wrote", QC / "_sheet_kit.jpg")
    return 0
