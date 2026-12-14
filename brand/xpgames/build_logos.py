#!/usr/bin/env python3
"""Generates the six XP Games logo concepts (pure vector, no fonts, no external assets).

Letterforms are drawn from a small original geometric stroke alphabet defined below, so every
wordmark is already outlined geometry: no font files, no licence questions.

Run:  python build_logos.py            (writes SVGs, PNGs, contact sheet next to this file)
"""
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def n(v):
    return ("%.2f" % v).rstrip("0").rstrip(".")


# --------------------------------------------------------------------------------------
# Geometric stroke alphabet (cap height 100; stroke width w; outer box [0,W]x[0,100])
# --------------------------------------------------------------------------------------
WIDTH = {"T": 60, "H": 60, "E": 52, "X": 62, "P": 56, "G": 62, "A": 60, "M": 76, "S": 56}
SPACE = 34


def glyph_d(ch, w):
    """Return (path_d, needs_clip) for a glyph with stroke width w."""
    h = w / 2.0
    W = WIDTH[ch]
    if ch == "T":
        return "M0,%s H%s M%s,%s V100" % (n(h), W, n(W / 2), n(h)), False
    if ch == "H":
        return "M%s,0 V100 M%s,0 V100 M%s,50 H%s" % (n(h), n(W - h), n(h), n(W - h)), False
    if ch == "E":
        return ("M%s,%s H%s V%s H%s M%s,50 H%s" % (W, n(h), n(h), n(100 - h), W, n(h), W - 6)), False
    if ch == "X":
        return "M-5,-8 L67,108 M67,-8 L-5,108", True
    if ch == "P":
        bh = 58
        r = (bh - w) / 2.0
        return ("M%s,100 V%s H%s A%s,%s 0 0 1 %s,%s H%s" %
                (n(h), n(h), n(W - h - r), n(r), n(r), n(W - h - r), n(h + 2 * r), n(h))), False
    if ch == "G":
        R = 22
        return ("M%s,%s H%s A%s,%s 0 0 0 %s,%s V%s A%s,%s 0 0 0 %s,%s H%s A%s,%s 0 0 0 %s,%s V54 H%s" %
                (W, n(h), n(h + R), R, R, n(h), n(h + R), n(100 - h - R), R, R, n(h + R), n(100 - h),
                 n(W - h - R), R, R, n(W - h), n(100 - h - R), n(W / 2 + 2))), False
    if ch == "A":
        r = W / 2.0 - h
        return ("M%s,100 V%s A%s,%s 0 0 1 %s,%s V100 M%s,64 H%s" %
                (n(h), n(h + r), n(r), n(r), n(W - h), n(h + r), n(h), n(W - h))), False
    if ch == "M":
        return ("M%s,100 V0 M%s,100 V0 M%s,0 L%s,50 L%s,0" %
                (n(h), n(W - h), n(h), n(W / 2), n(W - h))), True
    if ch == "S":
        R = 20
        return ("M%s,%s A%s,%s 0 0 0 %s,%s H%s A%s,%s 0 0 0 %s,%s V%s A%s,%s 0 0 0 %s,50 H%s "
                "A%s,%s 0 0 1 %s,%s V%s A%s,%s 0 0 1 %s,%s H%s A%s,%s 0 0 1 %s,%s" %
                (n(W - h), n(h + R), R, R, n(W - h - R), n(h), n(h + R), R, R, n(h), n(h + R),
                 n(50 - R), R, R, n(h + R), n(W - h - R), R, R, n(W - h), n(50 + R),
                 n(100 - h - R), R, R, n(W - h - R), n(100 - h), n(h + R), R, R, n(h), n(100 - h - R))), False
    raise KeyError(ch)


def text_width(s, gap):
    x = 0.0
    for i, ch in enumerate(s):
        x += SPACE if ch == " " else WIDTH[ch]
        if i < len(s) - 1:
            x += gap
    return x


def stroke_text(s, w, gap, uid, colors=None, sw=None, miter=6):
    """Return (defs, body, width). Body is in glyph units (cap height 100).
    colors: optional {char_index: color}; others inherit the caller's stroke."""
    defs = []
    out = []
    x = 0.0
    sw = w if sw is None else sw
    for i, ch in enumerate(s):
        if ch == " ":
            x += SPACE + gap
            continue
        d, clip = glyph_d(ch, w)
        W = WIDTH[ch]
        attrs = ""
        if clip:
            cid = "%scp%d" % (uid, W)
            defs.append('<clipPath id="%s"><rect x="0" y="0" width="%d" height="100"/></clipPath>' % (cid, W))
            attrs = ' clip-path="url(#%s)"' % cid
        col = ""
        if colors and i in colors:
            col = ' stroke="%s"' % colors[i]
        out.append('<g transform="translate(%s 0)"%s><path d="%s"%s/></g>' % (n(x), col, d, attrs))
        x += W + gap
    width = x - gap
    body = ('<g fill="none" stroke-width="%s" stroke-linejoin="miter" stroke-miterlimit="%d">%s</g>'
            % (n(sw), miter, "".join(out)))
    return defs, body, width


# --------------------------------------------------------------------------------------
# 5x7 pixel alphabet (concept 2)
# --------------------------------------------------------------------------------------
PIX = {
    "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
    "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
    "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
    "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
    "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
    "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
    "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
}


def pixel_text(s, gap=1, space=3):
    """Return ({color_key: path_d}, width_in_cells). color_key 'a' for first two chars (XP), 'b' for the rest."""
    paths = {"a": [], "b": []}
    x = 0
    idx = 0
    for ch in s:
        if ch == " ":
            x += space
            continue
        key = "a" if idx < 2 else "b"
        for r, row in enumerate(PIX[ch]):
            for cc, v in enumerate(row):
                if v == "1":
                    paths[key].append("M%d,%d h1 v1 h-1z" % (x + cc, r))
        x += 5 + gap
        idx += 1
    return {k: "".join(v) for k, v in paths.items()}, x - gap


# --------------------------------------------------------------------------------------
# Palette
# --------------------------------------------------------------------------------------
PAL = {
    "1": dict(dark=("#22D3EE", "#B8F53D", "#0B1020"), light=("#0891B2", "#5BA30A", "#0B1020")),
    "2": dict(dark=("#8B6CFF", "#2EE6C5", "#110D2A"), light=("#5B3FE0", "#0FA58C", "#110D2A")),
    "3": dict(dark=("#FFC247", "#8C9BFF", "#0D1130"), light=("#D98E00", "#4256E0", "#0D1130")),
    "4": dict(dark=("#4F8CFF", "#FF5C8A", "#0A1224"), light=("#1F5FD6", "#E0285F", "#0A1224")),
    "5": dict(dark=("#FF2BD6", "#19E3FF", "#070914"), light=("#C21FA4", "#0090B0", "#070914")),
    "6": dict(dark=("#14D4B4", "#FF6B4A", "#0A1220"), light=("#0A9C84", "#E5482A", "#0A1220")),
}
TXT_DARK = "#F3F6FF"
TXT_LIGHT = "#0B1020"
TILE_LIGHT = "#EEF2FF"


def palette(cid, theme):
    pri, acc, tile = PAL[cid]["dark" if theme in ("dark",) else "light"][0:3]
    if theme == "dark":
        return dict(pri=pri, acc=acc, txt=TXT_DARK, tile=tile, mono=False, theme=theme)
    if theme == "light":
        return dict(pri=pri, acc=acc, txt=TXT_LIGHT, tile=TILE_LIGHT, mono=False, theme=theme)
    col = "#000000" if theme == "black" else "#FFFFFF"
    return dict(pri=col, acc=col, txt=col, tile=None, mono=True, theme=theme)


# --------------------------------------------------------------------------------------
# Marks (100 x 100 box). Each returns (defs_list, body)
# --------------------------------------------------------------------------------------
def mark1(c, uid, ctx="lockup"):
    """Level-up monogram: bold XP over a segmented XP bar."""
    s = 0.694
    d1, b1, w1 = stroke_text("X", 24, 0, uid + "a")
    d2, b2, w2 = stroke_text("P", 24, 0, uid + "b")
    x0 = 7
    px = x0 + (62 + 6) * s
    body = ('<g stroke="%s"><g transform="translate(%s 4) scale(%s)">%s</g></g>' % (c["txt"], n(x0), n(s), b1) +
            '<g stroke="%s"><g transform="translate(%s 4) scale(%s)">%s</g></g>' % (c["pri"], n(px), n(s), b2))
    cells = 10
    gapc = 2.0
    total = 86.0
    cw = (total - gapc * (cells - 1)) / cells
    y, hh = 82.5, 13.5
    filled = 7
    for i in range(cells):
        x = 7 + i * (cw + gapc)
        if i < filled:
            body += '<rect x="%s" y="%s" width="%s" height="%s" rx="2.2" fill="%s"/>' % (n(x), n(y), n(cw), n(hh), c["acc"])
        elif c["mono"]:
            body += ('<rect x="%s" y="%s" width="%s" height="%s" rx="1.4" fill="none" stroke="%s" stroke-width="1.7"/>' %
                     (n(x + .85), n(y + .85), n(cw - 1.7), n(hh - 1.7), c["acc"]))
        else:
            body += '<rect x="%s" y="%s" width="%s" height="%s" rx="2.2" fill="%s" opacity=".24"/>' % (n(x), n(y), n(cw), n(hh), c["txt"])
    return d1 + d2, body


def word1(c, uid):
    d, b, w = stroke_text("XP GAMES", 22, 9, uid + "w")
    # colour XP vs GAMES by splitting: draw XP chars in primary via per-glyph colours
    d, b, w = stroke_text("XP GAMES", 22, 9, uid + "w", colors={0: c["pri"], 1: c["pri"]})
    cap = 36
    s = cap / 100.0
    body = '<g stroke="%s" transform="scale(%s)">%s</g>' % (c["txt"], n(s), b)
    return d, body, w * s, cap


def mark2(c, uid, ctx="lockup"):
    """Pixel controller with a pixel X in the middle."""
    left = [
        "...####......",
        "..###########",
        ".############",
        "#############",
        "#############",
        "#############",
        "#############",
        "#############",
        "#############",
        "#########....",
        "########.....",
        ".#######.....",
        ".######......",
        "..#####......",
        "...###.......",
    ]
    rows = len(left)
    grid = set()
    for r, row in enumerate(left):
        for cc, ch in enumerate(row):
            if ch == "#":
                grid.add((r, cc))
                grid.add((r, 24 - cc))
    xcells = {(4 + i, 10 + i) for i in range(5)} | {(4 + i, 14 - i) for i in range(5)}
    dpad = {(6, 5), (5, 5), (7, 5), (6, 4), (6, 6)}
    btn = {(4, 19), (8, 19), (6, 17), (6, 21)}
    holes = xcells | dpad | btn
    body_cells = sorted(grid - holes)
    cell = 3.8
    ox = (100 - 25 * cell) / 2.0
    oy = (100 - rows * cell) / 2.0
    # merge horizontal runs
    d = []
    for r in range(rows):
        run = None
        for cc in range(25):
            on = (r, cc) in set(body_cells)
            if on and run is None:
                run = cc
            if (not on or cc == 24) and run is not None:
                end = cc + 1 if (on and cc == 24) else cc
                d.append("M%d,%d h%d v1 h-%dz" % (run, r, end - run, end - run))
                run = None
    body = '<g transform="translate(%s %s) scale(%s)">' % (n(ox), n(oy), n(cell))
    body += '<path d="%s" fill="%s"/>' % ("".join(d), c["pri"])
    if not c["mono"]:
        xd = "".join("M%d,%d h1 v1 h-1z" % (cc, r) for r, cc in sorted(xcells))
        body += '<path d="%s" fill="%s"/>' % (xd, c["acc"])
    body += "</g>"
    return [], body


def word2(c, uid):
    paths, wc = pixel_text("XP GAMES")
    cell = 5.4
    body = '<g transform="scale(%s)">' % n(cell)
    body += '<path d="%s" fill="%s"/>' % (paths["a"], c["pri"])
    body += '<path d="%s" fill="%s"/>' % (paths["b"], c["txt"])
    body += "</g>"
    return [], body, wc * cell, 7 * cell


def shield_d(cx=50, cy=50, k=1.0):
    pts = ("M50,2 C62,10 76,13 90,14 V50 C90,74 72,89 50,98 C28,89 10,74 10,50 V14 C24,13 38,10 50,2 Z")
    return pts


def star4(cx, cy, R, r, rot=0):
    pts = []
    for i in range(8):
        a = math.radians(rot + i * 45 - 90)
        rad = R if i % 2 == 0 else r
        pts.append("%s,%s" % (n(cx + rad * math.cos(a)), n(cy + rad * math.sin(a))))
    return "M" + " L".join(pts) + " Z"


def mark3(c, uid, ctx="lockup"):
    """Crest: ring-shield with an X and a four-point XP star at the crossing."""
    outer = shield_d()
    k = 0.80
    inner = ('<g/>')
    # inner shield by scaling about (50,52)
    defs = []
    mid = "%sm" % uid
    defs.append('<mask id="%s" maskUnits="userSpaceOnUse" x="0" y="0" width="100" height="100">'
                '<rect width="100" height="100" fill="#fff"/>'
                '<path d="%s" fill="#000" stroke="#000" stroke-width="4" stroke-linejoin="round"/>'
                '</mask>' % (mid, star4(50, 56, 15, 4.2)))
    inner_tf = "translate(50 53) scale(%s) translate(-50 -53)" % n(k)
    body = ('<path fill-rule="evenodd" fill="%s" d="%s %s"/>' %
            (c["pri"], outer, _transform_path_scale(outer, 50, 53, k)))
    # X
    body += ('<g mask="url(#%s)" stroke="%s" stroke-width="10.5" stroke-linecap="butt" fill="none">'
             '<path d="M31,34 L69,78 M69,34 L31,78"/></g>' % (mid, c["txt"]))
    body += '<path d="%s" fill="%s"/>' % (star4(50, 56, 13.5, 3.8), c["pri"] if not c["mono"] else c["pri"])
    # accent pips at the top of the field
    body += '<path d="M42,29 L50,23 L58,29" fill="none" stroke="%s" stroke-width="4" stroke-linejoin="miter" stroke-linecap="butt"/>' % c["acc"]
    return defs, body


def _transform_path_scale(d, cx, cy, k):
    """Scale an absolute path made of M/C/V/H/L/Z commands about (cx,cy)."""
    import re
    toks = re.findall(r"[MCVHLZ]|-?\d+\.?\d*", d)
    out = []
    cmd = None
    nums = []

    def flush():
        nonlocal nums
        if cmd is None:
            return
        if cmd in "MLC":
            vals = []
            for i in range(0, len(nums), 2):
                vals.append("%s,%s" % (n(cx + (nums[i] - cx) * k), n(cy + (nums[i + 1] - cy) * k)))
            out.append(cmd + " ".join(vals))
        elif cmd == "V":
            out.append("V" + n(cy + (nums[0] - cy) * k))
        elif cmd == "H":
            out.append("H" + n(cx + (nums[0] - cx) * k))
        elif cmd == "Z":
            out.append("Z")
        nums = []

    for t in toks:
        if t in "MCVHLZ":
            flush()
            cmd = t
        else:
            nums.append(float(t))
    flush()
    return " ".join(out)


def word3(c, uid):
    d1, b1, w1 = stroke_text("THE", 13, 22, uid + "t")
    d2, b2, w2 = stroke_text("XP GAMES", 17, 10, uid + "w", colors={0: c["pri"], 1: c["pri"]})
    cap2 = 30
    s2 = cap2 / 100.0
    cap1 = 11
    s1 = cap1 / 100.0
    wtotal = w2 * s2
    y2 = cap1 + 9
    body = '<g stroke="%s" transform="scale(%s)">%s</g>' % (c["acc"] if not c["mono"] else c["txt"], n(s1), b1)
    body += '<g stroke="%s" transform="translate(0 %s) scale(%s)">%s</g>' % (c["txt"], n(y2), n(s2), b2)
    return d1 + d2, body, wtotal, y2 + cap2


def mark4(c, uid, ctx="lockup"):
    """Orbiting X: four d-pad arms, an orbit ring weaving through them, and an XP orb."""
    cx = cy = 50
    arms = ""
    for a in (45, 135, 225, 315):
        arms += ('<rect x="%s" y="%s" width="%s" height="%s" rx="5" transform="rotate(%d %d %d)"/>' %
                 (n(cx + 8), n(cy - 10), 39, 20, a, cx, cy))
    rx, ry, rot = 49, 15, -22
    ringw = 3.6

    tf = "rotate(%d %d %d) translate(%d %d)" % (rot, cx, cy, cx, cy)
    back = "M%d,0 A%d,%d 0 0 1 %d,0" % (-rx, rx, ry, rx)
    front = "M%d,0 A%d,%d 0 0 0 %d,0" % (-rx, rx, ry, rx)
    gapw = 6
    defs = []
    defs.append('<g id="%sa">%s</g>' % (uid, arms))
    defs.append('<mask id="%smb" maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">'
                '<rect x="-10" y="-10" width="120" height="120" fill="#fff"/>'
                '<use xlink:href="#%sa" fill="#000" stroke="#000" stroke-width="%s"/></mask>' % (uid, uid, n(gapw)))
    defs.append('<mask id="%sma" maskUnits="userSpaceOnUse" x="-10" y="-10" width="120" height="120">'
                '<rect x="-10" y="-10" width="120" height="120" fill="#fff"/>'
                '<g transform="%s"><path d="%s" fill="none" stroke="#000" stroke-width="%s"/></g></mask>'
                % (uid, tf, front, n(ringw + gapw)))
    body = '<g transform="%s" mask="url(#%smb)"><path d="%s" fill="none" stroke="%s" stroke-width="%s"/></g>' % (tf, uid, back, c["pri"], n(ringw))
    body += '<g mask="url(#%sma)"><use xlink:href="#%sa" fill="%s"/></g>' % (uid, uid, c["pri"])
    body += '<g transform="%s"><path d="%s" fill="none" stroke="%s" stroke-width="%s"/></g>' % (tf, front, c["pri"], n(ringw))
    # orb on the front arc, right-hand side
    t = math.radians(38)
    lx, ly = rx * math.cos(t), ry * math.sin(t)
    a = math.radians(rot)
    ox = cx + lx * math.cos(a) - ly * math.sin(a)
    oy = cy + lx * math.sin(a) + ly * math.cos(a)
    if c["mono"]:
        body += '<circle cx="%s" cy="%s" r="9.5" fill="%s"/>' % (n(ox), n(oy), c["acc"])
    else:
        body += '<circle cx="%s" cy="%s" r="8.2" fill="%s"/>' % (n(ox), n(oy), c["acc"])
    return defs, body


def word4(c, uid):
    d, b, w = stroke_text("XP GAMES", 13, 17, uid + "w", colors={0: c["pri"], 1: c["pri"]})
    cap = 34
    s = cap / 100.0
    return d, '<g stroke="%s" transform="scale(%s)">%s</g>' % (c["txt"], n(s), b), w * s, cap


def neon_layers(inner_fn, c, uid, width_units_hint=100):
    pass


def grad_defs(uid, c, x1=0, x2=100, y1=0, y2=0):
    return ('<linearGradient id="%sg" gradientUnits="userSpaceOnUse" x1="%s" y1="%s" x2="%s" y2="%s">'
            '<stop offset="0" stop-color="%s"/><stop offset="1" stop-color="%s"/></linearGradient>' %
            (uid, n(x1), n(y1), n(x2), n(y2), c["pri"], c["acc"]))


def glow_defs(uid, sd=2.4):
    return ('<filter id="%sf" x="-40%%" y="-40%%" width="180%%" height="180%%" color-interpolation-filters="sRGB">'
            '<feGaussianBlur stdDeviation="%s"/></filter>' % (uid, sd))


def mark5(c, uid, ctx="lockup"):
    """Neon sign: gradient-tube XP monogram in a tube frame, glow on dark."""
    defs = []
    neon = (c["theme"] == "dark")
    mono = c["mono"]
    framed = (ctx == "lockup")
    if not mono:
        defs.append(grad_defs(uid, c, 8, 92, 8, 92))
    if neon:
        defs.append(glow_defs(uid, 2.6))
    stroke = "url(#%sg)" % uid if not mono else c["pri"]
    if framed:
        s = 0.43
        gx = 50 - (62 + 8 + 56) * s / 2
        gy = 50 - 100 * s / 2
        frame = '<rect x="9" y="9" width="82" height="82" rx="21" fill="none"/>'
        sw_frame = 4.4
        sw = 11
        left = gx
    else:
        s = 0.62
        gx = 50 - (62 + 8 + 56) * s / 2
        gy = 50 - 100 * s / 2
        frame = ""
        sw_frame = 0
        sw = 11
    gw = sw
    d1, b1, w1 = stroke_text("XP", 11.5, 8, uid + "m", sw=gw)
    defs += d1
    sc = s
    mono_group = lambda extra, wscale=1.0: ""
    layers = ""
    def layer(stroke_col, k, opacity=1.0, filt=False):
        out = ""
        if frame:
            out += ('<rect x="9" y="9" width="82" height="82" rx="21" fill="none" stroke="%s" stroke-width="%s"%s%s/>' %
                    (stroke_col, n(sw_frame * k), ' opacity="%s"' % opacity if opacity != 1 else "",
                     ' filter="url(#%sf)"' % uid if filt else ""))
        g = ('<g transform="translate(%s %s) scale(%s)" stroke="%s"%s%s>%s</g>' %
             (n(gx), n(gy), n(sc), stroke_col,
              ' opacity="%s"' % opacity if opacity != 1 else "",
              ' filter="url(#%sf)"' % uid if filt else "",
              b1.replace('stroke-width="%s"' % n(gw), 'stroke-width="%s"' % n(gw * k), 1)))
        return out + g
    body = ""
    if neon:
        body += layer(stroke, 2.0, 0.85, True)
    body += layer(stroke, 1.0)
    if neon:
        body += layer("#FFFFFF", 0.32, 0.85)
    return defs, body


def word5(c, uid):
    defs = []
    neon = (c["theme"] == "dark")
    mono = c["mono"]
    cap = 34
    s = cap / 100.0
    d, b, w = stroke_text("GAMES", 13, 15, uid + "w")
    W = w * s
    defs += d
    if not mono:
        defs.append(grad_defs(uid, c, 0, W, 0, 0))
    if neon:
        defs.append(glow_defs(uid, 2.2))
    stroke = "url(#%sg)" % uid if not mono else c["pri"]

    def lay(col, k, op=1.0, filt=False):
        bb = b.replace('stroke-width="13"', 'stroke-width="%s"' % n(13 * k), 1)
        return ('<g stroke="%s" transform="scale(%s)"%s%s>%s</g>' %
                (col, n(s), ' opacity="%s"' % op if op != 1 else "",
                 ' filter="url(#%sf)"' % uid if filt else "", bb))
    body = ""
    if neon:
        body += lay(stroke, 2.0, 0.9, True)
    body += lay(stroke, 1.0)
    if neon:
        body += lay("#FFFFFF", 0.3, 0.85)
    return defs, body, W, cap


def poly_clip(poly, a, b, cc):
    """Clip polygon to half-plane a*x+b*y <= cc."""
    out = []
    for i in range(len(poly)):
        p, q = poly[i], poly[(i + 1) % len(poly)]
        fp = a * p[0] + b * p[1] - cc
        fq = a * q[0] + b * q[1] - cc
        if fp <= 0:
            out.append(p)
        if (fp < 0 < fq) or (fq < 0 < fp):
            t = fp / (fp - fq)
            out.append((p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])))
    return out


def mark6(c, uid, ctx="lockup"):
    """Minimal geometric X: four facets cut square by the frame, an orb at the centre, one arm lifts."""
    lo, hi = 9.0, 91.0
    cx = cy = 50.0
    half = 13.0  # half-thickness measured perpendicular to the diagonal
    inner = 15.0  # distance of inner cut from centre along the diagonal
    arms = []
    for ux, uy in ((1, -1), (-1, -1), (1, 1), (-1, 1)):
        # band along (ux,uy): |(-uy)*(x-cx) + ux*(y-cy)| / sqrt2 <= half
        poly = [(lo, lo), (hi, lo), (hi, hi), (lo, hi)]
        k = math.sqrt(2)
        nx, ny = -uy / k, ux / k
        poly = poly_clip(poly, nx, ny, half + nx * cx + ny * cy)
        poly = poly_clip(poly, -nx, -ny, half - nx * cx - ny * cy)
        dx, dy = ux / k, uy / k
        # inner cut: keep s >= inner  ->  -(dx*x+dy*y) <= -(inner + dx*cx+dy*cy)
        poly = poly_clip(poly, -dx, -dy, -(inner + dx * cx + dy * cy))
        arms.append(((ux, uy), poly))
    body = ""
    for (ux, uy), poly in arms:
        d = "M" + " L".join("%s,%s" % (n(x), n(y)) for x, y in poly) + " Z"
        lift = (ux, uy) == (1, -1)
        col = c["acc"] if lift else c["pri"]
        body += '<path d="%s" fill="%s"/>' % (d, col)
    body += '<circle cx="50" cy="50" r="7.2" fill="%s"/>' % c["acc"] if not c["mono"] else '<circle cx="50" cy="50" r="7.2" fill="%s"/>' % c["pri"]
    return [], body


def word6(c, uid):
    d, b, w = stroke_text("XP GAMES", 9, 22, uid + "w", colors={0: c["pri"], 1: c["pri"]})
    cap = 32
    s = cap / 100.0
    return d, '<g stroke="%s" transform="scale(%s)">%s</g>' % (c["txt"], n(s), b), w * s, cap


CONCEPTS = {
    "1": dict(slug="1-level-up", name="Level-Up Monogram", mark=mark1, word=word1, gap=15, icon_k=3.35, radius=112),
    "2": dict(slug="2-pixel-pad", name="Pixel Pad", mark=mark2, word=word2, gap=12, icon_k=3.6, radius=112),
    "3": dict(slug="3-crest", name="Crest", mark=mark3, word=word3, gap=14, icon_k=3.45, radius=112),
    "4": dict(slug="4-orbit-pad", name="Orbit Pad", mark=mark4, word=word4, gap=10, icon_k=3.6, radius=112),
    "5": dict(slug="5-neon-sign", name="Neon Sign", mark=mark5, word=word5, gap=12, icon_k=4.6, radius=112),
    "6": dict(slug="6-facet", name="Facet", mark=mark6, word=word6, gap=12, icon_k=3.7, radius=112),
}


# --------------------------------------------------------------------------------------
# Composition
# --------------------------------------------------------------------------------------
def wrap(vw, vh, defs, body, title, px=None):
    ud = []
    for d in defs:
        if d not in ud:
            ud.append(d)
    size = ""
    if px:
        size = ' width="%s" height="%s"' % (n(px[0]), n(px[1]))
    return ('<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 %s %s"%s '
            'role="img" aria-label="%s"><title>%s</title>%s%s</svg>\n' %
            (n(vw), n(vh), size, title, title, "<defs>%s</defs>" % "".join(ud) if ud else "", body))


def build_lockup(cid, theme, uid_prefix=""):
    cfg = CONCEPTS[cid]
    c = palette(cid, theme)
    uid = "%sc%s%s" % (uid_prefix, cid, theme[0])
    md, mb = cfg["mark"](c, uid + "k", "lockup")
    wd, wb, ww, wh = cfg["word"](c, uid + "z")
    pad = 6
    H = 100
    gap = cfg["gap"]
    wy = (H - wh) / 2.0
    W = 100 + gap + ww
    body = mb + '<g transform="translate(%s %s)">%s</g>' % (n(100 + gap), n(wy), wb)
    body = '<g transform="translate(%d %d)">%s</g>' % (pad, pad, body)
    vw, vh = W + 2 * pad, H + 2 * pad
    return wrap(vw, vh, md + wd, body, "XP Games logo, %s" % cfg["name"]), (vw, vh)


def build_icon(cid, theme, uid_prefix="", tile=True):
    cfg = CONCEPTS[cid]
    c = palette(cid, theme)
    uid = "%sc%s%si" % (uid_prefix, cid, theme[0])
    md, mb = cfg["mark"](c, uid + "k", "icon")
    k = cfg["icon_k"] / 3.6 * 3.6
    k = cfg["icon_k"]
    off = (512 - 100 * k) / 2.0
    body = ""
    if tile and not c["mono"]:
        body += '<rect width="512" height="512" rx="%d" fill="%s"/>' % (cfg["radius"], c["tile"])
    body += '<g transform="translate(%s %s) scale(%s)">%s</g>' % (n(off), n(off), n(k), mb)
    return wrap(512, 512, md, body, "XP Games icon, %s" % cfg["name"])


def save(path, txt):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(txt)


def main():
    outputs = {}
    for cid, cfg in CONCEPTS.items():
        d = os.path.join(HERE, cfg["slug"])
        os.makedirs(os.path.join(d, "png"), exist_ok=True)
        files = {}
        for name, theme in (("lockup-on-light", "light"), ("lockup-on-dark", "dark"),
                            ("lockup-mono-black", "black"), ("lockup-mono-white", "white")):
            svg, (vw, vh) = build_lockup(cid, theme)
            save(os.path.join(d, name + ".svg"), svg)
            files[name] = (svg, vw, vh)
        for name, theme, tile in (("icon", "dark", True), ("icon-light", "light", True),
                                  ("icon-mono-black", "black", False), ("icon-mono-white", "white", False)):
            svg = build_icon(cid, theme, tile=tile)
            save(os.path.join(d, name + ".svg"), svg)
            files[name] = (svg, 512, 512)
        outputs[cid] = files
    return outputs


if __name__ == "__main__":
    main()
    print("svgs written")
