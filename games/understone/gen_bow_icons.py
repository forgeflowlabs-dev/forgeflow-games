#!/usr/bin/env python3
"""Understone v4.3 (Feel): ORIGINAL pixel-art bow icons, drawn by this script (no third-party art, no licence to credit).
The v2 PixelLab icon set shipped bow files that are not bows (woodenBow.png is a halberd, demonBow.png a demon mask, glacierBow.png a
bow-tie, moltenFury.png a lava pot ... found by reviewing assets/items/*.png on one contact sheet). This regenerates the 10 bow-class icons
(8 bows + Molten Fury + Rune Repeater) at 32x32 in the same dark-outline / 3-tone style. Re-run to regenerate; the originals stay in git history.
Usage: python gen_bow_icons.py            (writes assets/items/<id>.png)"""
import math, os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.environ.get('BOW_OUT') or os.path.join(HERE, 'assets', 'items')
OUTLINE = (26, 20, 32, 255)
S = 32

def hexc(h, a=255): h = h.lstrip('#'); return (int(h[0:2], 16), int(h[2:4], 16), int(h[4:6], 16), a)

class Canvas:
    def __init__(self): self.px = {}
    def dot(self, x, y, c):
        if 0 <= x < S and 0 <= y < S: self.px[(x, y)] = c
    def disk(self, x, y, r, c):
        for dy in range(-r, r + 1):
            for dx in range(-r, r + 1):
                if dx * dx + dy * dy <= r * r + r: self.dot(round(x) + dx, round(y) + dy, c)
    def line(self, x0, y0, x1, y1, c, r=0):
        n = int(max(abs(x1 - x0), abs(y1 - y0)) * 2) + 1
        for i in range(n + 1):
            t = i / n; self.disk(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, c)
    def rect(self, x, y, w, h, c):
        for yy in range(y, y + h):
            for xx in range(x, x + w): self.dot(xx, yy, c)
    def image(self):
        im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); body = set(self.px)
        for (x, y) in body:                                    # 1px dark outline around everything
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (x + dx, y + dy)
                if q not in body and 0 <= q[0] < S and 0 <= q[1] < S: im.putpixel(q, OUTLINE)
        for (x, y), c in self.px.items(): im.putpixel((x, y), c)
        return im

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(4))

def bow(limb, light, dark, wrap, tip, string='#e8e8f0', gem=None, spikes=None, glow=None):
    """a ')' bow: belly bulges to the RIGHT (toward the target), string on the left. Limbs shaded dark->light across their width."""
    cv = Canvas(); cx, cy, R = 11.0, 16.0, 14.5
    pts = [(cx + R * math.cos(math.radians(a)), cy + R * math.sin(math.radians(a))) for a in range(-72, 73, 3)]
    top, bot = pts[0], pts[-1]
    cv.line(top[0], top[1], bot[0], bot[1], hexc(string), 0)                # string
    for (x, y) in pts: cv.disk(x, y, 1, hexc(dark))                         # shadow side (3px limb)
    for (x, y) in pts: cv.disk(x - 0.0, y - 0.0, 1, hexc(limb)); cv.dot(round(x) - 1, round(y), hexc(limb))
    for (x, y) in pts: cv.dot(round(x) + 1, round(y), hexc(light))          # lit edge on the belly
    if glow:
        for (x, y) in pts[::5]: cv.dot(round(x), round(y), hexc(glow))
    mx, my = pts[len(pts) // 2]
    cv.rect(round(mx) - 1, 13, 4, 6, hexc(wrap)); cv.rect(round(mx) - 1, 13, 4, 1, hexc(light))        # leather grip wrap
    for (x, y) in (top, bot): cv.disk(x, y, 1, hexc(tip))                    # tip caps
    if gem: cv.dot(round(mx) + 1, 16, hexc(gem)); cv.dot(round(mx) + 1, 15, hexc('#ffffff'))
    if spikes:
        for (x, y), sgn in ((top, -1), (bot, 1)):
            cv.line(x, y, x + 2, y + sgn * 3, hexc(spikes), 0)
    return cv.image()

def crossbow(wood, light, dark, metal, glow):
    cv = Canvas()
    cv.rect(3, 15, 22, 3, hexc(wood)); cv.rect(3, 15, 22, 1, hexc(light)); cv.rect(3, 17, 22, 1, hexc(dark))       # stock
    cv.rect(2, 14, 4, 5, hexc(wood)); cv.rect(5, 18, 3, 5, hexc(dark)); cv.rect(5, 18, 2, 4, hexc(wood))          # butt + trigger grip
    pts = [(21 + 5 * math.cos(math.radians(a)) * 0.9, 16 + 12.5 * math.sin(math.radians(a))) for a in range(-80, 81, 4)]
    for (x, y) in pts: cv.disk(x, y, 1, hexc(metal))
    for (x, y) in pts[::4]: cv.dot(round(x), round(y), hexc(glow))
    cv.line(pts[0][0], pts[0][1], 11, 16, hexc('#e8e8f0'), 0); cv.line(pts[-1][0], pts[-1][1], 11, 16, hexc('#e8e8f0'), 0)   # bowstring drawn back to the nut
    cv.rect(10, 14, 2, 4, hexc(glow))                                                                                # glowing rune nut
    cv.line(11, 16, 28, 16, hexc('#cfd6e0'), 0); cv.dot(29, 16, hexc(glow))                                           # bolt on the rail
    return cv.image()

ICONS = {
    'woodenBow':  lambda: bow('#9a6a38', '#c89258', '#5a3a1e', '#4a2e18', '#5a3a1e'),
    'copperBow':  lambda: bow('#a8683a', '#e0925a', '#5e341a', '#3a2a28', '#e8a050'),
    'ironBow':    lambda: bow('#7e8494', '#c0c6d4', '#434a58', '#2a2e38', '#a0a6b4'),
    'silverBow':  lambda: bow('#b4bac8', '#f0f2fa', '#6a7080', '#40485a', '#e0e4f0'),
    'goldBow':    lambda: bow('#d4a02a', '#ffe27a', '#8a5e12', '#5a3a10', '#fff0a0', gem='#e8384a'),
    'demonBow':   lambda: bow('#6a3a8a', '#a868d8', '#34184c', '#2a1230', '#c8a0ff', gem='#ff3a3a', spikes='#c8a0ff'),
    'glacierBow': lambda: bow('#58b8e8', '#d8f4ff', '#2a6a98', '#1e4a6a', '#f0fcff', spikes='#d8f4ff', glow='#ffffff'),
    'tempestBow': lambda: bow('#3a5ac8', '#8aa8ff', '#1a2a78', '#2a2038', '#ffe84a', glow='#ffe84a'),
    'moltenFury': lambda: bow('#4a3030', '#ff8a2a', '#241414', '#1a1010', '#ffd04a', glow='#ffd04a', spikes='#ff6a1a'),
    'runeRepeater': lambda: crossbow('#6a5a48', '#9a8a72', '#3a3026', '#4a7a78', '#7affd8'),
}

if __name__ == '__main__':
    for name, fn in ICONS.items():
        fn().save(os.path.join(OUT, name + '.png')); print('wrote', name)
