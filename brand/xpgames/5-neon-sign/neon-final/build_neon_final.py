"""Neon-final exports for logo 5 (Neon Sign). The tube-sign art (magenta #FF2BD6 -> cyan #19E3FF, white-hot core, blurred bloom layers)
comes from ../lockup-on-dark.svg and ../icon.svg unchanged; this adds a stronger outer bloom, a legible monogram favicon (a lone X,
because XP in a frame turns to mush at 16px), the apple-touch icon, the favicon PNG set and the OG share image.
Run: python build_neon_final.py  (needs Playwright + Chromium). Copies the finished SVG/PNG into sites/thexpgames/public + src/assets."""
import pathlib, shutil
from playwright.sync_api import sync_playwright

H = pathlib.Path(__file__).parent
P = H.parent
SITE = H.parents[3] / "sites" / "thexpgames"
MAG, CY, BG = "#FF2BD6", "#19E3FF", "#070914"

lock = (P / "lockup-on-dark.svg").read_text(encoding="utf-8")
icon = (P / "icon.svg").read_text(encoding="utf-8")
(H / "lockup-neon.svg").write_text(lock, encoding="utf-8")
(H / "icon-neon.svg").write_text(icon, encoding="utf-8")

# monogram favicon: single thick X in the tube gradient, tight glow only (reads at 16px)
def mono(glow):
    g = (f'<filter id="g" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB"><feGaussianBlur stdDeviation="{glow}"/></filter>' if glow else "")
    bloom = f'<g filter="url(#g)" opacity=".9"><path d="M-5,-8 L67,108 M67,-8 L-5,108" clip-path="url(#c)" stroke="url(#gr)" stroke-width="24" fill="none"/></g>' if glow else ""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="gr" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="64" y2="64"><stop offset="0" stop-color="{MAG}"/><stop offset="1" stop-color="{CY}"/></linearGradient>'
            f'{g}<clipPath id="c"><rect x="0" y="0" width="62" height="100"/></clipPath></defs><rect width="64" height="64" rx="14" fill="{BG}"/>'
            f'<rect x="2.5" y="2.5" width="59" height="59" rx="12" fill="none" stroke="url(#gr)" stroke-width="2.4" opacity=".9"/>'
            f'<g transform="translate(17 14) scale(.3)">{bloom}<path d="M-5,-8 L67,108 M67,-8 L-5,108" clip-path="url(#c)" stroke="url(#gr)" stroke-width="{26 if not glow else 20}" fill="none"/>'
            f'<path d="M-5,-8 L67,108 M67,-8 L-5,108" clip-path="url(#c)" stroke="#fff" stroke-opacity=".8" stroke-width="5" fill="none"/></g></svg>')
(H / "favicon.svg").write_text(mono(2.2), encoding="utf-8")
(H / "favicon-small.svg").write_text(mono(0), encoding="utf-8")

def html(svg, w, h, bg="transparent", extra=""):
    return f'<html><body style="margin:0;background:{bg};width:{w}px;height:{h}px;display:grid;place-items:center">{svg.replace("<svg ", f"<svg width=\'{w}\' height=\'{h}\' ", 1)}</body></html>'

OG = f'''<html><body style="margin:0;width:1200px;height:630px;background:{BG};position:relative;overflow:hidden;font-family:'Segoe UI',Arial,sans-serif">
<div style="position:absolute;inset:0;background:radial-gradient(800px 460px at 8% 0%,rgba(255,43,214,.28),transparent 65%),radial-gradient(800px 460px at 100% 100%,rgba(25,227,255,.24),transparent 65%)"></div>
<div style="position:absolute;inset:0;background-image:linear-gradient(rgba(255,255,255,.05) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.05) 1px,transparent 1px);background-size:60px 60px;-webkit-mask-image:radial-gradient(70% 70% at 50% 40%,#000,transparent)"></div>
<div style="position:absolute;left:64px;top:56px;width:560px;filter:drop-shadow(0 0 18px rgba(255,43,214,.45)) drop-shadow(0 0 40px rgba(25,227,255,.25))">{lock.replace("<svg ","<svg width='560' ",1)}</div>
<div style="position:absolute;left:84px;top:300px;color:#F4F5FF;font-weight:900;font-size:104px;line-height:1.02;letter-spacing:-2px">Play free.<br><span style="background:linear-gradient(100deg,{MAG},{CY});-webkit-background-clip:text;color:transparent;filter:drop-shadow(0 0 16px rgba(255,43,214,.55))">Level up.</span></div>
<div style="position:absolute;left:88px;bottom:50px;color:#A9B2D6;font-size:30px">Free browser games. No downloads. No ads.</div></body></html>'''

with sync_playwright() as p:
    b = p.chromium.launch()
    def shot(content, name, w, h, transparent=False):
        pg = b.new_page(viewport=dict(width=w, height=h)); pg.set_content(content); pg.wait_for_timeout(300)
        pg.screenshot(path=str(H / name), omit_background=transparent); pg.close()
    shot(html(lock, 1280, 460, BG), "lockup-neon-on-dark-1280.png", 1280, 460)
    shot(html(lock, 1280, 460), "lockup-neon-transparent-1280.png", 1280, 460, True)
    shot(html(icon, 1024, 1024), "icon-neon-1024.png", 1024, 1024, True)
    shot(html(icon, 512, 512), "favicon-512.png", 512, 512, True)
    shot(html(icon, 192, 192), "favicon-192.png", 192, 192, True)
    shot(html(icon.replace('rx="112"', 'rx="0"'), 180, 180), "apple-touch-icon.png", 180, 180)
    shot(html((H / "favicon.svg").read_text(), 32, 32), "favicon-32.png", 32, 32, True)
    shot(html((H / "favicon-small.svg").read_text(), 16, 16), "favicon-16.png", 16, 16, True)
    shot(OG, "og-share-1200x630.png", 1200, 630)
    b.close()

# ship into the site
pub = SITE / "public"; (pub / "brand").mkdir(parents=True, exist_ok=True)
for n in ["favicon-16.png", "favicon-32.png", "favicon-192.png", "favicon-512.png", "apple-touch-icon.png", "favicon.svg"]:
    shutil.copy(H / n, pub / n)
shutil.copy(H / "og-share-1200x630.png", pub / "og.png")
shutil.copy(H / "lockup-neon.svg", pub / "brand" / "logo.svg"); shutil.copy(H / "icon-neon.svg", pub / "brand" / "icon.svg")
(SITE / "src/assets").mkdir(exist_ok=True)
shutil.copy(H / "lockup-neon.svg", SITE / "src/assets/lockup-neon.svg"); shutil.copy(H / "icon-neon.svg", SITE / "src/assets/icon-neon.svg")
print("ok")
