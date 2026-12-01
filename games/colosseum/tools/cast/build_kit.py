"""Lane "kit" -- the system-Python half of tools/cast/model_kit.py (Blender builds the pieces).

    python tools/cast/build_kit.py blazons          # shield paintings + the net's rope texture -> _work/kit/*.png
    python tools/cast/build_kit.py manifest         # merge measured body frames + attach conventions into kit.json
    python tools/cast/build_kit.py gate             # node tools/ingest_assets.mjs gate assets/props/kit
    python tools/cast/build_kit.py shots [piece..] [--port=9666] [--force]   # bench: each piece in a carrier's hands
    python tools/cast/build_kit.py sheet            # qc/_sheet_kit.jpg: every type in full kit + helmet, fight camera

Bench (needs the rig Chrome on --port, default 9666):
    node tools/rig/launch.mjs kit --port=9666 --size=1280x800 --force_high_performance_gpu
    ... shots / sheet ...
    node tools/rig/close.mjs --port=9666
"""
import json
import math
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
GAME = HERE.parent.parent
WORK = HERE / "_work" / "kit"
QC = HERE / "qc"
OUT = GAME / "assets" / "props" / "kit"
MANIFEST = OUT / "kit.json"
sys.path.insert(0, str(HERE))


def log(*a):
    print("[kit]", *a, flush=True)


def read_json(p, default):
    try:
        return json.loads(Path(p).read_text(encoding="utf-8"))
    except FileNotFoundError:
        return default


def write_json(p, obj):
    import os
    Path(p).parent.mkdir(parents=True, exist_ok=True)
    tmp = Path(str(p) + ".tmp")
    tmp.write_text(json.dumps(obj, indent=1), encoding="utf-8")
    os.replace(tmp, p)


# ================================================================================================
# blazons: painted in board space (pUV: u across as seen from the front, v up), supersampled
# ================================================================================================
def _canvas(w_m, h_m, ppm=2000):
    from PIL import Image, ImageDraw
    W, H = int(w_m * ppm), int(h_m * ppm)
    return Image.new("RGB", (W, H)), W, H


def _finish(img, mask, name, size=1024):
    from PIL import Image
    img.resize((size, size), Image.LANCZOS).save(WORK / f"blazon_{name}.png")
    if mask is not None:
        mask.resize((size, size), Image.LANCZOS).save(WORK / f"blazon_{name}_metal.png")
    log("wrote blazon", name)


def _feather(dr, dm, root, ang, L, w, fill, line, lw):
    """A feather: rounded-tip quill shape from root along ang (radians, image coords y down)."""
    ca, sa = math.cos(ang), -math.sin(ang)
    nx, ny = -sa, ca
    pts_l, pts_r = [], []
    for k in range(13):
        s = k / 12
        half = w / 2 * (0.55 + 0.45 * math.sin(math.pi * min(1.0, s * 1.15)) ** 0.6) * (1 - max(0.0, s - 0.82) / 0.18 * 0.85 if s > 0.82 else 1)
        cx, cy = root[0] + ca * L * s, root[1] + sa * L * s
        pts_l.append((cx + nx * half, cy + ny * half))
        pts_r.append((cx - nx * half, cy - ny * half))
    poly = pts_l + list(reversed(pts_r))
    dr.polygon(poly, fill=fill, outline=line, width=lw)
    dr.line([root, (root[0] + ca * L * 0.9, root[1] + sa * L * 0.9)], fill=line, width=max(2, lw // 2))
    if dm is not None:
        dm.polygon(poly, fill=255)


def _wing(dr, dm, anchor, side, gold, dark, scale=1.0, vflip=False):
    """A heraldic eagle wing 'displayed': a leading edge rising up and out from the shoulder, the
    flight feathers hanging from it (down at the shoulder, turning outward and lengthening toward the
    tip), a row of coverts along the edge. side +1 = to the viewer's right."""
    vs = -1 if vflip else 1
    def P(x, y):
        return (anchor[0] + side * x * scale, anchor[1] + vs * y * scale)
    edge = [P(0, 0), P(40, -110), P(130, -210), P(260, -270), P(400, -300)]
    def lead(t):
        k = min(int(t * (len(edge) - 1)), len(edge) - 2)
        u = t * (len(edge) - 1) - k
        a, b = edge[k], edge[k + 1]
        return (a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u)
    n = 11
    for i in reversed(range(n)):          # the tip feathers first, the inner ones on top
        t = 0.08 + 0.92 * i / (n - 1)
        deg = (-84 + 80 * t ** 0.9) * vs
        ang = math.radians(deg) if side > 0 else math.radians(180 - deg)
        L = (170 + 250 * t) * scale
        _feather(dr, dm, lead(t), ang, L, 74 * scale, gold, dark, 6)
    for i in range(9):                    # coverts: short rounded feathers along the leading edge
        t = 0.05 + 0.85 * i / 8
        deg = (-70 + 50 * t) * vs
        ang = math.radians(deg) if side > 0 else math.radians(180 - deg)
        _feather(dr, dm, lead(t), ang, (110 - 30 * t) * scale, 70 * scale, gold, dark, 6)
    dr.line([lead(t / 20) for t in range(21)], fill=dark, width=int(30 * scale))
    dr.line([lead(t / 20) for t in range(21)], fill=gold, width=int(20 * scale))
    if dm is not None:
        dm.line([lead(t / 20) for t in range(21)], fill=255, width=int(30 * scale))
    r = 46 * scale
    dr.ellipse([anchor[0] - r, anchor[1] - r, anchor[0] + r, anchor[1] + r], fill=gold, outline=dark, width=6)
    if dm is not None:
        dm.ellipse([anchor[0] - r, anchor[1] - r, anchor[0] + r, anchor[1] + r], fill=255)


def _star(dr, dm, c, r, fill, line):
    pts = []
    for k in range(8):
        a = math.pi / 4 * k - math.pi / 2
        rr = r if k % 2 == 0 else r * 0.32
        pts.append((c[0] + rr * math.cos(a), c[1] + rr * math.sin(a)))
    dr.polygon(pts, fill=fill, outline=line, width=4)
    if dm is not None:
        dm.polygon(pts, fill=255)


def _bolt(dr, dm, p0, p1, w, fill, line, zig=4, amp=60):
    """A thunderbolt from p0 to p1: a zigzag band ending in an arrow head."""
    dx, dy = p1[0] - p0[0], p1[1] - p0[1]
    L = math.hypot(dx, dy)
    ux, uy = dx / L, dy / L
    nx, ny = -uy, ux
    cen = [p0]
    for k in range(1, zig):
        s = k / zig
        o = amp * (1 if k % 2 else -1)
        cen.append((p0[0] + dx * s + nx * o, p0[1] + dy * s + ny * o))
    head = (p0[0] + dx * 0.9, p0[1] + dy * 0.9)
    cen.append(head)
    for a, b in zip(cen, cen[1:]):
        dr.line([a, b], fill=line, width=int(w + 10))
    for a, b in zip(cen, cen[1:]):
        dr.line([a, b], fill=fill, width=int(w))
        if dm is not None:
            dm.line([a, b], fill=255, width=int(w))
    for c in cen[1:-1]:
        dr.ellipse([c[0] - w / 2, c[1] - w / 2, c[0] + w / 2, c[1] + w / 2], fill=fill)
    tri = [(p1[0], p1[1]), (head[0] + nx * w * 1.4, head[1] + ny * w * 1.4), (head[0] - nx * w * 1.4, head[1] - ny * w * 1.4)]
    dr.polygon(tri, fill=fill, outline=line, width=5)
    if dm is not None:
        dm.polygon(tri, fill=255)


def _grain(img, amount=10, seed=1):
    """Uneven hand-painted field: low-frequency value variation."""
    import numpy as np
    from PIL import Image
    a = np.asarray(img).astype(np.float32)
    rng = np.random.default_rng(seed)
    h, w = a.shape[:2]
    small = rng.normal(0, 1, (max(2, h // 120), max(2, w // 120)))
    big = np.asarray(Image.fromarray(((small - small.min()) / (np.ptp(small) + 1e-6) * 255).astype(np.uint8)).resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 - 0.5
    a += big[..., None] * amount * 2
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


def blazons():
    from PIL import Image, ImageDraw
    WORK.mkdir(parents=True, exist_ok=True)
    W_M, H_M = 0.66, 1.02
    # ---- murmillo: red, gold eagle wings round the boss, gold border, corner stars
    img, W, H = _canvas(W_M, H_M)
    mask = Image.new("L", (W, H), 0)
    dr, dm = ImageDraw.Draw(img), ImageDraw.Draw(mask)
    dr.rectangle([0, 0, W, H], fill=(138, 36, 26))
    gold, dark = (214, 166, 66), (96, 52, 18)
    for inset, wdt in ((52, 22), (96, 7)):
        dr.rectangle([inset, inset, W - inset, H - inset], outline=gold, width=wdt)
        dm.rectangle([inset, inset, W - inset, H - inset], outline=255, width=wdt)
    cx, cy = W / 2, H / 2
    for sd in (1, -1):        # wings raised above the boss, a smaller pair lowered beneath it
        _wing(dr, dm, (cx + sd * 120, cy - 70), sd, gold, dark, 0.66)
        _wing(dr, dm, (cx + sd * 120, cy + 90), sd, gold, dark, 0.48, vflip=True)
    for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):   # thunderbolts on the diagonals
        _bolt(dr, dm, (cx + sx * 300, cy + sy * 420), (cx + sx * 470, cy + sy * 800), 22, gold, dark, zig=3, amp=30)
    dr.ellipse([cx - 255, cy - 255, cx + 255, cy + 255], outline=gold, width=14)
    dm.ellipse([cx - 255, cy - 255, cx + 255, cy + 255], outline=255, width=14)
    for c in ((190, 190), (W - 190, 190), (190, H - 190), (W - 190, H - 190)):
        _star(dr, dm, c, 62, gold, dark)
    _finish(_grain(img, 6, 1), mask, "scutum_red_wings")
    # ---- secutor: black-blue, silver thunderbolts radiating from the boss, silver border
    img, W, H = _canvas(W_M, H_M)
    mask = Image.new("L", (W, H), 0)
    dr, dm = ImageDraw.Draw(img), ImageDraw.Draw(mask)
    dr.rectangle([0, 0, W, H], fill=(30, 38, 54))
    silver, sdark = (196, 202, 210), (70, 78, 92)
    for inset, wdt in ((50, 20), (92, 6)):
        dr.rectangle([inset, inset, W - inset, H - inset], outline=silver, width=wdt)
        dm.rectangle([inset, inset, W - inset, H - inset], outline=255, width=wdt)
    cx, cy = W / 2, H / 2
    for sx, sy in ((1, 1), (1, -1), (-1, 1), (-1, -1)):
        _bolt(dr, dm, (cx + sx * 150, cy + sy * 150), (cx + sx * (W / 2 - 170), cy + sy * (H / 2 - 190)), 34, silver, sdark, zig=4, amp=46)
    for sy in (1, -1):        # the fulmen's spindles above and below the boss
        pts = [(cx, cy + sy * 260), (cx + 46, cy + sy * 560), (cx, cy + sy * (H / 2 - 150)), (cx - 46, cy + sy * 560)]
        dr.polygon(pts, fill=silver, outline=sdark, width=8)
        dm.polygon(pts, fill=255)
        for sx in (1, -1):    # wavy lightning beside the spindle
            pp = [(cx + sx * (90 + 34 * (k % 2)), cy + sy * (300 + 70 * k)) for k in range(6)]
            dr.line(pp, fill=silver, width=16)
            dm.line(pp, fill=255, width=16)
    for sx in (1, -1):        # small wings at the boss (the fulmen is winged)
        _wing(dr, dm, (cx + sx * 150, cy - 10), sx, silver, sdark, 0.45)
    _finish(_grain(img, 6, 2), mask, "scutum_blue_bolts")
    # ---- provocator: ochre with a broad black border and a thin red line
    img, W, H = _canvas(W_M, H_M)
    dr = ImageDraw.Draw(img)
    dr.rectangle([0, 0, W, H], fill=(184, 136, 58))
    dr.rectangle([0, 0, W, H], outline=(26, 22, 20), width=150)
    dr.rectangle([182, 182, W - 182, H - 182], outline=(122, 30, 22), width=16)
    cx, cy = W / 2, H / 2
    dr.ellipse([cx - 250, cy - 250, cx + 250, cy + 250], outline=(26, 22, 20), width=28)
    _finish(_grain(img, 6, 3), None, "scutum_ochre_border")
    # ---- the player's first shield: plain oxblood
    img, W, H = _canvas(W_M, H_M)
    ImageDraw.Draw(img).rectangle([0, 0, W, H], fill=(92, 28, 22))
    _finish(_grain(img, 5, 4), None, "scutum_oxblood")
    # ---- thraex parmula: green, a yellow-ochre painted border line and a ring round the boss
    img, W, H = _canvas(0.50, 0.56)
    dr = ImageDraw.Draw(img)
    dr.rectangle([0, 0, W, H], fill=(40, 118, 44))
    dr.rectangle([70, 70, W - 70, H - 70], outline=(196, 160, 72), width=18)
    cx, cy = W / 2, H / 2
    dr.ellipse([cx - 200, cy - 200, cx + 200, cy + 200], outline=(196, 160, 72), width=16)
    for a in range(0, 360, 30):
        r = 250
        x, y = cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))
        dr.ellipse([x - 14, y - 14, x + 14, y + 14], fill=(196, 160, 72))
    _finish(_grain(img, 6, 5), None, "parmula_green")


def net_texture(size=512, cells=4):
    """Knotted hemp net tile: ropes along u and v, knots at the crossings, alpha = rope coverage
    (alpha-tested), plus a tangent normal map from the rope height. Tiles seamlessly."""
    import numpy as np
    from PIL import Image
    c = size // cells
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) + 0.5
    w = 9.0                                         # rope half width (px)
    du = np.abs(((x - c / 2) % c) - c / 2)          # distance to the nearest vertical rope (at x = c/2 + k c)
    dv = np.abs(((y - c / 2) % c) - c / 2)
    hu = np.sqrt(np.clip(1 - (du / w) ** 2, 0, 1))
    hv = np.sqrt(np.clip(1 - (dv / w) ** 2, 0, 1))
    twist_u = 0.78 + 0.22 * np.cos(2 * math.pi * (y + du * 0.9) / 11.0)      # laid rope: diagonal strands
    twist_v = 0.78 + 0.22 * np.cos(2 * math.pi * (x - dv * 0.9) / 11.0)
    h = np.maximum(hu * twist_u, hv * twist_v)
    # knots at the crossings: a bulging lump a little larger than the rope
    kx = ((x - c / 2) % c) - c / 2
    ky = ((y - c / 2) % c) - c / 2
    rk = np.sqrt(kx ** 2 + ky ** 2)
    knot = np.sqrt(np.clip(1 - (rk / 15.0) ** 2, 0, 1)) * (0.92 + 0.08 * np.cos(np.arctan2(ky, kx) * 4))
    h = np.maximum(h, knot * 1.15)
    alpha = np.clip((np.maximum(np.maximum(hu, hv), np.sqrt(np.clip(1 - (rk / 15.0) ** 2, 0, 1))) - 0.08) * 3.0, 0, 1)
    rng = np.random.default_rng(7)
    fibre = rng.normal(0, 1, (size, size)).astype(np.float32)
    base = np.array([168, 142, 100], np.float32) / 255
    shade = 0.45 + 0.55 * np.clip(h, 0, 1.15) / 1.15 + fibre[..., None].squeeze() * 0.03
    col = base[None, None, :] * shade[..., None]
    col = np.clip(col, 0, 1)
    rgba = np.dstack([col * 255, alpha * 255]).astype(np.uint8)
    Image.fromarray(rgba, "RGBA").save(WORK / "net_rope.png")
    # normal from height (tangent space, +Y up = v up; OpenGL convention as glTF)
    hh = h * 6.0
    gx = (np.roll(hh, -1, 1) - np.roll(hh, 1, 1)) / 2
    gy = (np.roll(hh, 1, 0) - np.roll(hh, -1, 0)) / 2
    n = np.dstack([-gx, -gy, np.ones_like(gx)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), "RGB").save(WORK / "net_rope_normal.png")
    log("wrote net texture", size, "cells", cells, "coverage", round(float(alpha.mean()), 3))


# ================================================================================================
CONVENTIONS = {
    "units": "metres; glTF +Y up; one primitive, one MeshStandardMaterial per file (gate: tools/ingest_assets.mjs)",
    "weapon_frame": "origin = the centre of the fist's grip; +Y along the blade / shaft toward the point; +X toward the fingertips "
                    "(the edge); +Z = X x Y. Mount under the hand's grip frame (solveGrip in runtime/view/cast.js: hand joint + 0.075 m "
                    "toward Middle1 + 0.028 m palm-side; +Y = the knuckle line Pinky1->Index1 made perpendicular; +X toward the fingers) "
                    "with NO offset, NO scale, NO seatSword shift. Left hand: the same rule with the Left bones.",
    "fist": "the guard's underside is at y = guard_bottom_y_m (0.042-0.048) and the pommel below 0: the fist sits under the guard",
    "tip_base": "child nodes 'tip' and 'base' in each weapon file (also tip / base here): the trail / hit points",
    "polearm": "the right (rear) hand at the origin; the shaft is the local Y axis (shaft_line); put the left grip point ON that "
               "line at hands.front_left.range_along_y_m (pull it there: the clips leave it 0.17-0.25 m off on real bodies)",
    "shield_frame": "origin = the forearm contact = shield frame (55 % LeftForeArm->LeftHand, 0.075 m out of the back of the forearm); "
                    "+Z out of the face, +Y up the long axis (thumb side), +X toward the elbow; parent LeftForeArm. grip_bar = where "
                    "the left fist closes (knuckle line along the bar = +Y); per-body grip offsets in bodies.<slug>.left_grip_in_shield_frame_m",
    "arm_blade_frame": "origin = the LeftHand joint; +Y = LeftForeArm->LeftHand; +Z = the back of the forearm (T-pose +Y, orthogonalised); "
                       "+X = Y x Z; parent LeftForeArm (bodies.<slug>.armblade has the bone-local transform)",
    "belt_dagger": "bodies.<slug>.belt_dagger: bone-local position + quaternion (x, y, z, w) under mixamorigHips",
    "net": "net_bundle: the left-hand grip frame; net_disc: centre, flat in XZ, +Y up (scale it open in flight); net_drape: origin = "
           "the crown of the head (HeadTop_End), upright, yaw = the victim's facing, scale = victim height / 1.80. alphaMode MASK "
           "cutoff 0.4, doubleSided; consider material.alphaToCoverage = true (thin rope thins out with mipmaps at distance)",
    "variants": "texture variants: WebP files; TextureLoader, flipY = false; baseColor SRGBColorSpace, metallicRoughness NoColorSpace; "
                "set material.map (and metalnessMap + roughnessMap) on a clone of the file's material",
    "bodies_bone_local": "bodies.<slug>.{grip_R, grip_L, shield, armblade}: the same frames solved once in the bind pose, bone-local "
                         "(position, quaternion_xyzw) -- what viewer.js / cast.js compute at load; for reference / checks",
}


def manifest():
    """Merge the measured body frames (_work/kit/bodies.json, from `model_kit.py -- measure`) and the conventions into kit.json."""
    m = read_json(MANIFEST, {})
    bodies = read_json(WORK / "bodies.json", {})
    if not bodies:
        log("no _work/kit/bodies.json: run `blender -b --python tools/cast/model_kit.py -- measure` first")
        return 1
    m["conventions"] = CONVENTIONS
    m["bodies"] = bodies
    m["about"] = ("Lane 'kit' (tools/cast/model_kit.py, build_kit.py, kit_bench.py): weapons, shields and the net for the new cast. "
                  "Bench measurements: tools/cast/kit_bench.json. Looks: tools/cast/qc/kit_*.jpg, qc/_sheet_kit.jpg. Notes: tools/cast/progress_kit.md")
    write_json(MANIFEST, m)
    log("kit.json: conventions + bodies for", len(bodies), "bodies")
    return 0


def gate():
    r = subprocess.run(["node", "tools/ingest_assets.mjs", "gate", "assets/props/kit"], cwd=GAME, capture_output=True, text=True, encoding="utf-8")
    print(r.stdout[-4000:], r.stderr[-2000:])
    return r.returncode


def main(argv):
    args = argv[1:]
    if not args:
        print(__doc__)
        return 1
    if args[0] == "blazons":
        WORK.mkdir(parents=True, exist_ok=True)
        blazons()
        net_texture()
        return 0
    if args[0] == "gate":
        return gate()
    if args[0] == "manifest":
        return manifest()
    if args[0] == "shots":
        import kit_bench
        port = int(next((a.split("=")[1] for a in args if a.startswith("--port=")), 9666))
        return kit_bench.shots([a for a in args[1:] if not a.startswith("--")], port, "--force" in args)
    if args[0] == "sheet":
        import kit_bench
        port = int(next((a.split("=")[1] for a in args if a.startswith("--port=")), 9666))
        return kit_bench.sheet(port, "--force" in args)
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
