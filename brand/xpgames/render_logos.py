#!/usr/bin/env python3
"""Renders PNG exports and the contact sheet with headless Chromium (Playwright)."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_logos as B
from playwright.sync_api import sync_playwright

HERE = B.HERE


def html_wrap(inner, w, h, bg="transparent"):
    return ("<!doctype html><meta charset=utf-8><style>html,body{margin:0;background:%s}"
            "svg{display:block;width:%spx;height:%spx}</style>%s" % (bg, w, h, inner))


def render_png(page, svg, w, h, path):
    page.set_viewport_size({"width": w, "height": h})
    page.set_content(html_wrap(svg, w, h))
    page.screenshot(path=path, omit_background=True, clip={"x": 0, "y": 0, "width": w, "height": h})


def sheet_html():
    cards = []
    for cid, cfg in B.CONCEPTS.items():
        halves = ""
        for theme, bg, fg in (("light", "#FFFFFF", "#0B1020"), ("dark", "#0B1020", "#F3F6FF")):
            lock, (vw, vh) = B.build_lockup(cid, theme, uid_prefix="s%s" % theme[0])
            icon_t = "dark" if theme == "dark" else "light"
            icons = ""
            for px in (96, 48, 32, 16):
                ic = B.build_icon(cid, icon_t, uid_prefix="s%s%d" % (theme[0], px))
                icons += '<div style="width:%dpx;height:%dpx">%s</div>' % (px, px, ic)
            halves += ('<div class="half" style="background:%s;color:%s">'
                       '<div class="lock" style="aspect-ratio:%s/%s">%s</div>'
                       '<div class="icons">%s</div></div>' % (bg, fg, B.n(vw), B.n(vh), lock, icons))
        cards.append('<div class="card"><div class="lbl">%s &nbsp;%s</div>%s</div>' % (cid, cfg["name"], halves))
    return ("<!doctype html><meta charset=utf-8><style>"
            "html,body{margin:0;background:#E5E8F0;font-family:Segoe UI,Arial,sans-serif}"
            ".grid{display:grid;grid-template-columns:repeat(3,560px);gap:24px;padding:28px;width:max-content}"
            ".card{display:flex;flex-direction:column;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 2px 10px #0003}"
            ".lbl{padding:10px 16px;font-weight:700;font-size:15px;background:#222;color:#fff}"
            ".half{flex:1;padding:22px 24px;display:flex;flex-direction:column;gap:18px}"
            ".lock{width:100%%}.lock svg{width:100%%;height:100%%;display:block}"
            ".icons{display:flex;gap:18px;align-items:flex-end}.icons svg{width:100%%;height:100%%;display:block}"
            "</style><div class=grid>" + "".join(cards) + "</div>")


def main():
    outs = B.main()
    with sync_playwright() as p:
        b = p.chromium.launch()
        page = b.new_page()
        for cid, cfg in B.CONCEPTS.items():
            d = os.path.join(HERE, cfg["slug"], "png")
            os.makedirs(d, exist_ok=True)
            for name in ("icon", "icon-light"):
                svg = outs[cid][name][0]
                for s in (1024, 512, 192, 32):
                    render_png(page, svg, s, s, os.path.join(d, "%s-%d.png" % (name, s)))
            for name in ("lockup-on-light", "lockup-on-dark", "lockup-mono-black", "lockup-mono-white"):
                svg, vw, vh = outs[cid][name]
                for wpx in (1024, 512):
                    h = round(wpx * vh / vw)
                    render_png(page, svg, wpx, h, os.path.join(d, "%s-%d.png" % (name, wpx)))
        page.set_viewport_size({"width": 1840, "height": 900})
        page.set_content(sheet_html())
        page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(HERE, "contact-sheet.png"), full_page=True)
        b.close()
    print("done")


if __name__ == "__main__":
    main()
