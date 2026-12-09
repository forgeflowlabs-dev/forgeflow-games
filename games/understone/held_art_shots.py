#!/usr/bin/env python3
"""Understone v4.3 (Feel): screenshot the player holding one weapon of every class, facing right and left, then stitch a contact sheet
_reports/held_items_sheet.png so the in-hand art/orientation can be REVIEWED by eye. Real mouse aim; item set-up via window.__US__ (ASSIST).
Usage: python held_art_shots.py [--port 8788] [--tag before|after]"""
import argparse, os, time
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser(); ap.add_argument('--port', type=int, default=8788); ap.add_argument('--tag', default='after'); ap.add_argument('--items', default=''); ap.add_argument('--quick', action='store_true'); args = ap.parse_args()
BASE = f'http://localhost:{args.port}/games/understone/index.html'
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '_reports'); os.makedirs(OUT, exist_ok=True)
ALL = ['woodenSword', 'copperShortsword', 'spear', 'darkLance', 'woodenBow', 'flintlockPistol', 'musket', 'rubyStaff', 'vilethorn', 'slimeStaff', 'ballOHurt', 'enchantedBoomerang']
ITEMS = [i for i in args.items.split(',') if i] or ALL

with sync_playwright() as p:
    b = p.chromium.launch(args=['--use-gl=swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
    pg.goto(BASE); pg.wait_for_selector('#us-new', timeout=180000); pg.click('#us-new'); pg.wait_for_selector('#us-create')
    pg.click('.us-size[data-k="small"]'); pg.fill('#us-seed', '777'); pg.click('#us-create')
    pg.wait_for_function('window.__US__ && window.__US__.player && window.__US__.tick > 30', timeout=240000); pg.wait_for_timeout(1500)
    pg.evaluate('''() => { const g = window.__US__; window.F = { cssW: (wx, wy) => { const cam = g.camera, [ox, oy] = cam.frameOrigin(1), k = g.canvas.clientWidth / g.canvas.width; return [(wx - ox) * cam.zoom * k, (wy - oy) * cam.zoom * k]; } };
      g.enemies.length = 0; const p = g.player; const w = g.world; const x = Math.floor(p.x / 16); let y = Math.floor(p.py / 16) - 2; while (!w.isSolid(x, y + 1)) y++;
      for (let i = x - 14; i <= x + 14; i++) { for (let j = y - 14; j <= y; j++) w.setTile(i, j, 0); w.setTile(i, y + 1, g.T.stone); }
      p.px = x * 16 - p.w / 2 + 8; p.py = y * 16 - p.h; p.ppx = p.px; p.ppy = p.py; g.camera.x = p.x; g.camera.y = p.py + p.h / 2; g.camera.px = g.camera.x; g.camera.py = g.camera.y;
      p.hp = p.hpMax = 1e6; p.iFrames = 1e9; for (const id of %s) g.inventory.add(id, 1); g.inventory.add('woodenArrow', 99); g.inventory.add('musketBall', 99); }''' % repr(ITEMS))
    tiles = []
    for id_ in ITEMS:
        row = []
        for side in ((1,) if args.quick else (1, -1)):
            pg.evaluate('''([id]) => { const g = window.__US__, s = g.inventory.slots; let i = s.findIndex(x => x && x.id === id); if (i > 9) { [s[i], s[9]] = [s[9], s[i]]; i = 9; } g.inventory.selected = i; g.enemies.length = 0; g.projectiles.list.length = 0; }''', [id_])
            px, py = pg.evaluate('() => F.cssW(window.__US__.player.x, window.__US__.player.py + 20)')
            pg.mouse.move(px + side * 200, py - 10); pg.wait_for_timeout(500)
            pg.evaluate('() => { window.__US__.player.facing = %d; }' % side)
            pg.wait_for_timeout(250)
            # idle (not swinging) shot, then mid-action shot
            img = f'{OUT}/_tmp_{id_}_{side}_idle.png'; pg.screenshot(path=img, clip={'x': px - 60, 'y': py - 60, 'width': 120, 'height': 100}); row.append(img)
            pg.mouse.down(); pg.wait_for_timeout(120)
            img2 = f'{OUT}/_tmp_{id_}_{side}_act.png'; pg.screenshot(path=img2, clip={'x': px - 60, 'y': py - 60, 'width': 120, 'height': 100}); row.append(img2)
            pg.mouse.up(); pg.wait_for_timeout(250)
        tiles.append((id_, row))
    b.close()

cell_w, cell_h, scale = 120, 100, 2
ncols = 2 if args.quick else 4
sheet = Image.new('RGB', (cell_w * scale * ncols + 150, cell_h * scale * len(tiles)), (30, 30, 36)); d = ImageDraw.Draw(sheet)
for r, (id_, row) in enumerate(tiles):
    d.text((6, r * cell_h * scale + 8), id_, fill=(255, 255, 255))
    for c, f in enumerate(row):
        im = Image.open(f).resize((cell_w * scale, cell_h * scale), Image.NEAREST); sheet.paste(im, (150 + c * cell_w * scale, r * cell_h * scale)); os.remove(f)
d.text((150, 2), 'right idle | right action | left idle | left action', fill=(200, 200, 120))
path = f'{OUT}/held_items_sheet_{args.tag}.png'; sheet.save(path); print('saved', path)
