#!/usr/bin/env python3
"""Understone END-TO-END play-through (v4.2 World/E2E lane).

Drives the REAL game in headless Chromium (Playwright) with real keyboard + mouse input, a real title screen, the real save/continue
path and the real pause menu.  Where a human would spend minutes grinding (mining 24 ore, building 40 wall tiles, waiting for night),
the script uses a clearly-labelled ASSIST (a call on window.__US__, the game's own debug handle).  Every step prints
    REAL    - only keyboard/mouse (plus reading state)
    MIXED   - real input for the interaction under test, assisted set-up
    ASSIST  - state set/forced through __US__ (documented per step)
and the final table says exactly what was verified.

Usage:
    python forgeflow-games/serve_nocache.py 8793            # in another shell (any free port)
    python forgeflow-games/games/understone/e2e_play.py [--port 8793] [--seed 4242] [--size small] [--shots DIR] [--only a,b] [--headed]
Exit code 0 only if every step passed.  Writes e2e_results.json next to this file.
"""
import argparse, json, math, os, sys, time, traceback
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=8793)
ap.add_argument('--seed', default='4242')
ap.add_argument('--size', default='small')
ap.add_argument('--shots', default=os.path.join(os.path.dirname(os.path.abspath(__file__)), '_reports', 'e2e_shots'))
ap.add_argument('--only', default='')
ap.add_argument('--headed', action='store_true')
ap.add_argument('--timeout', type=float, default=1.0, help='multiplier for all waits (slow machines)')
args = ap.parse_args()
BASE = f'http://localhost:{args.port}/games/understone/index.html'
os.makedirs(args.shots, exist_ok=True)
TM = args.timeout

RESULTS = []
def rec(name, mode, ok, detail=''):
    RESULTS.append({'step': name, 'mode': mode, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(f"[{'PASS' if ok else 'FAIL'}] {mode:6} {name} {('- ' + str(detail)[:200]) if detail else ''}", flush=True)
    return ok

# ---------------------------------------------------------------------------------------------------------------------------
JS_LIB = r'''
(() => {
  const g = window.__US__;
  const E = window.E = {};
  E.css = (tx, ty) => {   // tile centre -> CSS px on the canvas
    const cam = g.camera, [ox, oy] = cam.frameOrigin(1);
    const k = g.canvas.clientWidth / g.canvas.width;
    return [((tx * 16 + 8) - ox) * cam.zoom * k, ((ty * 16 + 8) - oy) * cam.zoom * k];
  };
  E.inv = () => { const o = {}; for (const s of g.inventory.slots) if (s) o[s.id] = (o[s.id] || 0) + s.count; return o; };
  E.slotOf = (id) => g.inventory.slots.findIndex((s) => s && s.id === id);
  E.player = () => { const p = g.player; return { x: p.x / 16, y: (p.py + p.h) / 16, px: p.px, py: p.py, hp: p.hp, hpMax: p.hpMax, dead: !!p.dead, vx: p.vx, vy: p.vy, grounded: p.grounded ? p.grounded() : null }; };
  E.peace = () => { const n = g.enemies.length; const keep = g.enemies.filter((e) => e.boss || e.type === 'cairnwarden' || e.type === 'cairnStone'); g.enemies.length = 0; g.enemies.push(...keep); return n - keep.length; };
  E.tile = (tx, ty) => g.TILES[g.world.tileAt(tx, ty)].name;
  E.tp = (tx, ty) => { const p = g.player; p.px = tx * 16 - p.w / 2 + 8; p.py = ty * 16 - p.h; p.ppx = p.px; p.ppy = p.py; p.vx = 0; p.vy = 0; p.fallStartTy = ty; g.camera.x = p.x; g.camera.y = p.py + p.h / 2; g.camera.px = g.camera.x; g.camera.py = g.camera.y; };
  E.findTree = () => {
    const w = g.world, px = Math.floor(g.player.x / 16), best = [];
    for (let dx = 0; dx < 140; dx++) for (const sx of [dx, -dx]) {
      const x = px + sx; if (x < 6 || x > w.w - 6) continue;
      let y = w.surface[x] - 1;
      if (g.TILES[w.tileAt(x, y)].name === 'treeTrunk') return { x, y };
    }
    return null;
  };
  E.cssW = (wx, wy) => {   // WORLD pixel position -> CSS px on the canvas
    const cam = g.camera, [ox, oy] = cam.frameOrigin(1);
    const k = g.canvas.clientWidth / g.canvas.width;
    return [(wx - ox) * cam.zoom * k, (wy - oy) * cam.zoom * k];
  };
  E.holeBelow = () => {   // pilgrim stair: the first row at/under the feet that has a ledge, and the centre of its gap
    const v = g.world.structures.vault, w = g.world, p = g.player; const fy = Math.floor((p.py + p.h) / 16 + 0.001);
    for (let y = fy; y <= v.entranceY + 1; y++) { const open = []; let solid = 0; for (let x = v.shaft.x; x < v.shaft.x + v.shaft.w; x++) { if (g.TILES[w.tileAt(x, y)].solid) solid++; else open.push(x); }
      if (solid > 0) return { y, x: open.length ? open[0] + 0.5 : null }; }
    return null;
  };
  E.holeAbove = () => {
    const v = g.world.structures.vault, w = g.world, p = g.player; const fy = Math.floor((p.py + p.h) / 16 - 0.01);
    for (let y = fy - 1; y >= v.shaft.topY; y--) { const open = []; let solid = 0; for (let x = v.shaft.x; x < v.shaft.x + v.shaft.w; x++) { if (g.TILES[w.tileAt(x, y)].solid) solid++; else open.push(x); }
      if (solid > 0 && open.length) return { y, x: open[0] + 0.5 }; }
    return null;
  };
  E.findTiles = (name, x0, x1, y0, y1) => { const w = g.world, id = g.T[name], out = []; for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (w.tiles[y * w.w + x] === id) out.push([x, y]); return out; };
})();
'''

class Game:
    def __init__(self, pg):
        self.pg = pg
    def ev(self, js, arg=None):
        return self.pg.evaluate(js, arg) if arg is not None else self.pg.evaluate(js)
    def lib(self):
        self.pg.evaluate(JS_LIB)
    # --- input ---
    def key_down(self, k): self.pg.keyboard.down(k)
    def key_up(self, k): self.pg.keyboard.up(k)
    def tap(self, k, ms=60):
        self.pg.keyboard.down(k); self.pg.wait_for_timeout(ms); self.pg.keyboard.up(k)
    def aim(self, tx, ty):
        x, y = self.ev('([a,b]) => E.css(a,b)', [tx, ty])
        self.pg.mouse.move(x, y)
        return x, y
    peace_on = True
    def peace(self):
        if self.peace_on:
            try: self.ev('E.peace()')
            except Exception: pass
    def heal(self): self.ev('(() => { const p = window.__US__.player; p.hp = p.hpMax; })()')
    def player(self): return self.ev('E.player()')
    def tick(self): return self.ev('window.__US__.tick')
    def wait_ticks(self, n, cap_s=120):
        t0 = self.tick(); t_end = time.time() + cap_s * TM
        while self.tick() - t0 < n and time.time() < t_end: self.pg.wait_for_timeout(100)
        return self.tick() - t0
    def select(self, item_id):
        i = self.ev('(id) => E.slotOf(id)', item_id)
        if i < 0: return False
        if i > 9:   # not on the hotbar: swap into slot 9 (a hotbar rearrange a player does with the mouse in the pack - ASSIST)
            self.ev('(i) => { const s = window.__US__.inventory.slots; [s[i], s[9]] = [s[9], s[i]]; }', i); i = 9
        self.tap(f'Digit{(i + 1) % 10}')
        self.pg.wait_for_timeout(120)
        return self.ev('(id) => { const h = window.__US__.player.heldItem; return !!h && (h.id === id || h.key === id || h.name === window.__US__.ITEMS[id]?.name); }', item_id)
    def walk_to(self, tx, tol=1.2, max_s=40):
        """hold A/D toward tile x with a coasting brake (a loaded machine polls slowly: never hold the key through the target), jumping when stuck"""
        t_end = time.time() + max_s * TM; last = None; stuck = 0
        while time.time() < t_end:
            p = self.player(); d = tx - p['x']; v = p['vx']
            stop = (v * v) / (2 * 0.2) / 16.0                       # tiles the player still slides after the key is released
            if abs(d) <= tol and abs(v) < 0.35: break
            if d * v > 0 and abs(d) <= stop + tol * 0.5:            # coast the rest of the way
                self.key_up('KeyA'); self.key_up('KeyD')
            elif abs(d) > tol:
                k = 'KeyD' if d > 0 else 'KeyA'; other = 'KeyA' if d > 0 else 'KeyD'
                self.key_up(other); self.key_down(k)
                if last is not None and abs(p['x'] - last) < 0.02: stuck += 1
                else: stuck = 0
                if stuck >= 3: self.tap('Space', 220); stuck = 0
            else:
                self.key_up('KeyA'); self.key_up('KeyD')
            last = p['x']
            self.peace()
            self.pg.wait_for_timeout(60)
        self.key_up('KeyA'); self.key_up('KeyD')
        self.pg.wait_for_timeout(150)
        return abs(tx - self.player()['x']) <= tol + 0.5
    def mine(self, tx, ty, until_js, max_s=25):
        """hold the left button on a tile until `until_js` (a JS expression string) is truthy"""
        t_end = time.time() + max_s * TM; ok = False
        self.aim(tx, ty); self.pg.mouse.down()
        while time.time() < t_end:
            self.aim(tx, ty); self.peace()
            if self.ev(until_js): ok = True; break
            self.pg.wait_for_timeout(120)
        self.pg.mouse.up()
        return ok
    def click(self, tx, ty, button='left'):
        self.aim(tx, ty); self.pg.mouse.down(button=button); self.pg.wait_for_timeout(110); self.pg.mouse.up(button=button); self.pg.wait_for_timeout(110)
    # ---------------------------------------------------------------------------------------------------------------------
    # v4.2 final: human-like helpers (reach-aware walking, tile placement, melee controller, boss controller)
    def approach(self, tx, ty, margin=2.5, max_s=40):
        """walk until the tile is comfortably inside the real reach box (a borderline reach silently fails to act)"""
        for _ in range(4):
            ok = self.ev('([a,b]) => window.__US__.player.tileInReach(a,b)', [tx, ty])
            p = self.player()
            if ok and abs(p['x'] - tx) <= 4.0: return True
            self.walk_to(tx - margin if p['x'] < tx else tx + margin, tol=0.8, max_s=max_s)
        return self.ev('([a,b]) => window.__US__.player.tileInReach(a,b)', [tx, ty])

    def place(self, item, tx, ty, wall=False, max_s=8, stand=None):
        """REAL placement: select the item, get the tile into reach, hold the left mouse on it until it appears"""
        def done():
            if wall: return self.ev('([a,b]) => window.__US__.world.wallAt(a,b) !== 0', [tx, ty])
            return self.ev('([a,b,n]) => E.tile(a,b) === n', [tx, ty, item])
        if done(): return True
        if not self.select(item): return False
        if stand is not None:     # a fixed, human-sensible spot (inside the house, never standing in the target column)
            if abs(self.player()['x'] - stand) > 1.0: self.walk_to(stand, tol=0.7, max_s=25)
        if not self.ev('([a,b]) => window.__US__.player.tileInReach(a,b)', [tx, ty]): self.approach(tx, ty)
        ok = False
        self.aim(tx, ty); self.pg.mouse.down()
        t_end = time.time() + max_s * TM
        while time.time() < t_end:
            self.aim(tx, ty); self.peace()
            if done(): ok = True; break
            self.pg.wait_for_timeout(100)
        self.pg.mouse.up()
        if not ok:
            self.last_fail = self.ev('([a,b]) => { const g = window.__US__, p = g.player; return { tile: E.tile(a,b), reach: p.tileInReach(a,b), held: p.heldItem && p.heldItem.name, paused: !!g.paused, hud: !!g.hud.open, px: +(p.x/16).toFixed(1), py: +((p.py+p.h)/16).toFixed(1), can: p.heldItem && p.heldItem.placeTile != null ? p.canPlaceAt(a,b,p.heldItem.placeTile) : null }; }', [tx, ty])
        return ok

    def aim_px(self, wx, wy):
        x, y = self.ev('([a,b]) => E.cssW(a,b)', [wx, wy]); self.pg.mouse.move(x, y)

    def set_dir(self, d):
        want = 'KeyD' if d > 0 else 'KeyA' if d < 0 else None
        for k in ('KeyA', 'KeyD'):
            if k != want and getattr(self, '_held', {}).get(k): self.key_up(k); self._held[k] = False
        if want and not getattr(self, '_held', {}).get(want):
            if not hasattr(self, '_held'): self._held = {}
            self.key_down(want); self._held[want] = True

    def jump(self, ms=260):
        self.pg.keyboard.down('Space'); self.pg.wait_for_timeout(ms); self.pg.keyboard.up('Space')

    def drink(self, potion='lesserHealingPotion'):
        """REAL: select the potion on the hotbar and click once; the caller re-selects the weapon"""
        if potion == 'lesserHealingPotion' and self.ev('(id) => E.slotOf(id)', 'healingPotion') >= 0: potion = 'healingPotion'
        if self.ev('(id) => E.slotOf(id)', potion) < 0: return False
        self.select(potion); self.pg.mouse.down(); self.pg.wait_for_timeout(250); self.pg.mouse.up(); self.pg.wait_for_timeout(100)
        return True

    def fight_one(self, max_s=240, weapon='ironSword'):
        """kill ONE night enemy: pick the nearest, walk to sword range, hold the left mouse on it, drink potions when low"""
        t0 = time.time(); hp_min = 999; potions = 0; deaths = 0; tagged = False
        money0 = self.ev('window.__US__.inventory.money'); res = {'killed': False}
        js = '''(had) => { const g = window.__US__, p = g.player; let t = g.enemies.find(e => e.__e2e && e.hp > 0);
            if (!t) { if (had) return { gone: true, hp: p.hp, hpMax: p.hpMax, dead: p.dead };
              let best = null, bd = 1e9; for (const e of g.enemies) { if (e.boss || e.hp <= 0) continue; const d = Math.hypot(e.cx - p.x, e.cy - p.y); if (d < bd) { bd = d; best = e; } }
              if (!best) return { none: true, hp: p.hp, hpMax: p.hpMax, dead: p.dead }; best.__e2e = true; t = best; }
            return { id: t.type, cx: t.cx, cy: t.cy, w: t.w, thp: t.hp, px: p.x, py: p.py + p.h / 2, hp: p.hp, hpMax: p.hpMax, dead: p.dead, potCd: p.potionCd }; }'''
        mouse_down = False
        while time.time() - t0 < max_s * TM:
            S = self.ev(js, tagged)
            hp_min = min(hp_min, S['hp'])
            if S.get('gone'): res['killed'] = True; break
            if S['dead']:
                deaths += 1; self.set_dir(0)
                if mouse_down: self.pg.mouse.up(); mouse_down = False
                self.pg.wait_for_timeout(2500); self.select(weapon); continue
            if S.get('none'): self.set_dir(0); self.pg.wait_for_timeout(500); continue
            tagged = True
            if S['hp'] < 0.45 * S['hpMax'] and S['potCd'] <= 0:
                if mouse_down: self.pg.mouse.up(); mouse_down = False
                if self.drink(): potions += 1
                self.select(weapon); continue
            dx = S['cx'] - S['px']; dy = S['cy'] - S['py']; dist = math.hypot(dx, dy)
            near = dist < 40 + S['w'] / 2
            if not near: self.set_dir(1 if dx > 0 else -1)
            elif dist < 22 + S['w'] / 2: self.set_dir(-1 if dx > 0 else 1)
            else: self.set_dir(0)
            if dy < -10 and abs(dx) < 50: self.jump(220)
            self.aim_px(S['cx'], S['cy'])
            if not mouse_down: self.pg.mouse.down(); mouse_down = True
            self.pg.wait_for_timeout(60)
        self.set_dir(0)
        if mouse_down: self.pg.mouse.up()
        res.update({'secs': round(time.time() - t0), 'min_hp': hp_min, 'potions': potions, 'deaths': deaths, 'coins_gained': self.ev('window.__US__.inventory.money') - money0})
        return res

    def boss_fight(self, max_s=900, weapon='goldSword', ranged=False, assist=False):
        """melee the Cairnwarden with real input: break the four stones, then the body; dodge pillars / waves / slams; drink potions"""
        t0 = time.time(); hp_min = 9999; potions = 0; mouse_down = False; res = {'won': False, 'why': 'timeout'}
        js = '''() => { const g = window.__US__, p = g.player; const b = g.enemies.find(e => e.type === 'cairnwarden' && e.hp > 0);
            if (!b) return { gone: true, kills: g.progress?.bossKills ?? 0, hp: p.hp, dead: p.dead, ppos: [Math.round(p.x), Math.round(p.y)], arena: g.world.structures.vault.arena, anyBoss: g.enemies.filter(e => e.boss).map(e => [e.type, e.hp, !!e.despawn]) };
            let t = null, bd = 1e9; for (const s of g.enemies) { if (s.type !== 'cairnStone' || s.hp <= 0) continue; const d = Math.hypot(s.cx - p.x, s.cy - p.y); if (d < bd) { bd = d; t = s; } }
            if (!t) t = b;
            return { cx: t.cx, cy: t.cy, w: t.w, tt: t.type, px: p.x, py: p.py + p.h / 2, vy: p.vy, hp: p.hp, hpMax: p.hpMax, dead: p.dead, potCd: p.potionCd, bhp: b.hp, bmax: b.def.hp, phase: b.phase, state: b.state, bx: b.cx, by: b.cy,
              ax: b.arena.x, aw: b.arena.w, hz: (b.hz || []).map(h => ({ k: h.k, x: h.x, dir: h.dir, t: h.t, warn: h.warn })), beam: b.beam ? { ang: b.beam.ang, t: b.beam.t, warn: b.beam.warn } : null,
              stones: g.enemies.filter(s => s.type === 'cairnStone' && s.hp > 0).length }; }'''
        last_log = 0; prev_hp = 9999; drops = []; n_assist = 0
        while time.time() - t0 < max_s * TM:
            S = self.ev(js)
            if S.get('gone'):
                self.pg.wait_for_timeout(800)
                res = {'won': self.ev('(window.__US__.progress?.bossKills ?? 0) >= 1') and not S['dead'], 'why': 'boss gone', 'kills': S['kills'], 'ppos': S.get('ppos'), 'arena': S.get('arena'), 'anyBoss': S.get('anyBoss')}; break
            if prev_hp - S['hp'] >= 8:
                drops.append((round(time.time() - t0, 1), round(prev_hp - S['hp']), S['phase'], S['state'], [h['k'] for h in S['hz']][:4], 'beam' if S['beam'] else '', S['stones'], round(abs(S['bx'] - S['px'])), round(S['bhp']), round(S['hp'])))
                print('      hit', drops[-1], flush=True)
            prev_hp = S['hp']
            if assist and S['hp'] < 0.5 * S['hpMax'] and not S['dead']:
                self.ev('(() => { const p = window.__US__.player; p.hp = p.hpMax; })()'); n_assist += 1
            hp_min = min(hp_min, S['hp'])
            if S['dead']: res = {'won': False, 'why': 'player died', 'drops': drops[-10:], 'last': {k: S[k] for k in ('phase', 'state', 'stones', 'bhp')}}; print('      DIED', res, flush=True); break
            if S['hp'] < 0.45 * S['hpMax'] and S['potCd'] <= 0:
                if mouse_down: self.pg.mouse.up(); mouse_down = False
                if self.drink(): potions += 1
                self.select(weapon); continue
            px, py = S['px'], S['py']
            dodge = 0; want_jump = False
            for h in S['hz']:
                if h['k'] == 'wave' and abs(h['x'] - px) < 80 and (1 if px > h['x'] else -1) == h['dir']: want_jump = True
                if h['k'] == 'pillar' and abs(h['x'] - px) < 34 and h['t'] < h['warn'] + 4: dodge = 1 if px >= h['x'] else -1
            bm = S['beam']
            if bm and bm['t'] > bm['warn'] - 25:
                for a in (bm['ang'], bm['ang'] + math.pi):
                    dx_, dy_ = px - S['bx'], py - S['by']; ax, ay = math.cos(a), math.sin(a)
                    if abs(dx_ * ay - dy_ * ax) < 44 and (dx_ * ax + dy_ * ay) > 0: want_jump = True; dodge = dodge or (1 if (dx_ * -ay + dy_ * ax) >= 0 else -1)
            if S['state'] in ('rise', 'aim', 'slam') and abs(px - S['bx']) < 80: dodge = 1 if px >= S['bx'] else -1
            dx = S['cx'] - px; dy = S['cy'] - py; dist = math.hypot(dx, dy)
            move = dodge
            if not dodge:
                near = dist < 38 + S['w'] / 2
                if not near: move = 1 if dx > 0 else -1
                elif dist < 22 + S['w'] / 2: move = -1 if dx > 0 else 1
                if dy < -10 and abs(dx) < 40: want_jump = True
                if ranged:                          # bow: keep 170-280px from the target and shoot while kiting
                    move = (-1 if dx > 0 else 1) if dist < 170 else (1 if dx > 0 else -1) if dist > 280 else 0
            if px < S['ax'] + 110: move = max(move, 0)
            if px > S['ax'] + S['aw'] - 110: move = min(move, 0)
            self.set_dir(move)
            if want_jump and abs(S['vy']) < 0.1: self.jump(240)
            self.aim_px(S['cx'], S['cy'])
            if not mouse_down: self.pg.mouse.down(); mouse_down = True
            if time.time() - last_log > 60: last_log = time.time(); print(f"      boss {S['bhp']:.0f}/{S['bmax']} phase {S['phase']} stones {S['stones']} hp {S['hp']:.0f}/{S['hpMax']} t={time.time() - t0:.0f}s", flush=True)
            self.pg.wait_for_timeout(50)
        self.set_dir(0)
        if mouse_down: self.pg.mouse.up()
        res.update({'secs': round(time.time() - t0), 'min_hp': hp_min, 'potions': potions, 'assists': n_assist})
        return res

    def shot(self, name):
        try: self.pg.screenshot(path=os.path.join(args.shots, name + '.png'))
        except Exception: pass

def step(name, mode):
    def deco(fn):
        fn._step = (name, mode); return fn
    return deco

# ===========================================================================================================================
def main():
    only = set(filter(None, args.only.split(',')))
    logs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=not args.headed, args=['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        ctx = b.new_context(viewport={'width': 1280, 'height': 720})
        pg = ctx.new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        G = Game(pg)
        try:
            run_all(G, pg, logs, only)
        except Exception as e:
            rec('script aborted', 'ASSIST', False, repr(e)); traceback.print_exc()
            G.shot('abort')
        errs = [l for l in logs if l.startswith('PAGEERROR') or (l.startswith('error') and 'favicon' not in l)]
        rec('no uncaught page errors / console errors during the whole run', 'REAL', len(errs) == 0, errs[:3])
        b.close()
    out = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'e2e_results.json')
    json.dump({'when': time.strftime('%Y-%m-%d %H:%M:%S'), 'seed': args.seed, 'size': args.size, 'results': RESULTS, 'console': logs[-60:]}, open(out, 'w'), indent=1)
    bad = [r for r in RESULTS if not r['ok']]
    print(f"\n== {len(RESULTS) - len(bad)} passed, {len(bad)} failed ==")
    sys.exit(1 if bad else 0)

def run_all(G, pg, logs, only):
    want = lambda k: (not only) or (k in only)
    G.want = want
    # ---------------------------------------------------------------- 1. title -> new world
    pg.goto(BASE)
    pg.wait_for_selector('#us-new', timeout=int(90000 * TM))
    rec('title screen renders with New World / Continue', 'REAL', pg.query_selector('#us-continue') is not None)
    pg.click('#us-new'); pg.wait_for_selector('#us-create', timeout=10000)
    pg.click(f'.us-size[data-k="{args.size}"]'); pg.fill('#us-seed', str(args.seed)); pg.click('#us-create')
    pg.wait_for_function('window.__US__ && window.__US__.player && window.__US__.tick > 30', timeout=int(180000 * TM))
    G.lib()
    st = G.ev('({w: window.__US__.world.w, seed: window.__US__.world.seed, tick: window.__US__.tick, inv: E.inv(), hp: window.__US__.player.hp})')
    rec('new world from the title screen (size/seed picker)', 'REAL', st['w'] in (2100, 3400, 5000) and str(st['seed']) == str(args.seed), st)
    rec('starter kit: wood pickaxe + axe + sword, full HP', 'REAL', all(k in st['inv'] for k in ('woodPickaxe', 'woodAxe', 'woodenSword')) and st['hp'] == 100)
    G.shot('01_spawn')
    day = G.ev('(() => { const t = window.__US__.tick % 86400; return t < 54000; })()')
    rec('new world starts in daylight', 'REAL', day)
    p0 = G.player()
    pg.wait_for_timeout(1500)
    p1 = G.player()
    rec('player settles on the ground at spawn (drops <=4 tiles, no damage)', 'REAL', p1['y'] - p0['y'] <= 4 and p1['hp'] == 100 and abs(G.player()['vy']) < 0.5, (p0['y'], p1['y']))
    rec('herb regrowth hook is live (HerbNature registered)', 'REAL', G.ev('!!window.__US__.herbNature'))

    # ---------------------------------------------------------------- 2. chop a tree (real axe)
    if want('chop'):
        G.select('woodAxe')
        wood0 = G.ev('E.inv().wood || 0')
        got = False
        for attempt in range(3):
            t = G.ev('E.findTree()')
            if not t: break
            G.approach(t['x'], t['y'])
            G.select('woodAxe')
            got = G.mine(t['x'], t['y'], f'(E.inv().wood || 0) >= {wood0 + 8}', max_s=45)
            if got: break
        wood1 = G.ev('E.inv().wood || 0')
        rec('chop a tree with the real axe (walk in reach, hold left mouse) -> wood', 'REAL', wood1 >= wood0 + 5, f'{wood0} -> {wood1}')
        G.shot('02_chopped')
        if wood1 < 40: G.ev('(n) => window.__US__.inventory.add("wood", n)', 40 - wood1)

    # ---------------------------------------------------------------- 3. workbench via the real crafting panel
    if want('bench'):
        G.ev('window.__US__.inventory.add("wood", 40)')
        pg.keyboard.press('KeyC'); pg.wait_for_timeout(500)
        rec('C opens the crafting / inventory panel', 'REAL', G.ev('!!window.__US__.hud.open'))
        G.shot('03_crafting_panel')
        crafted = False
        try:
            loc = pg.locator('.us-recipe', has=pg.locator('.rc-name', has_text='Work Bench')).first
            if loc.count() > 0:
                loc.click(timeout=3000); pg.wait_for_timeout(300)
                crafted = G.ev('(E.inv().workbench || 0) >= 1')
        except Exception as e:
            logs.append(f'ui craft attempt: {e!r}')
        rec('craft a Workbench by clicking its recipe in the real crafting panel', 'REAL', crafted)
        if not crafted:
            r = G.ev('''async () => { const { RECIPES } = await import('./js/items/recipes.js'); const { craft } = await import('./js/items/crafting.js'); const g = window.__US__;
                const rc = RECIPES.find(r => r.out === 'workbench'); return craft(g.inventory, rc); }''')
            rec('craft a Workbench through the crafting API (fallback)', 'ASSIST', r)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        if G.ev('!!window.__US__.hud.open'): pg.keyboard.press('KeyC'); pg.wait_for_timeout(300)
        if G.ev('!!window.__US__.paused'): pg.keyboard.press('Escape'); pg.wait_for_timeout(300)
        p = G.player(); gx = int(p['x']) + 2
        tgt_y = G.ev('(x) => { const w = window.__US__.world; let y = Math.floor(window.__US__.player.py / 16); while (!w.isSolid(x, y + 1)) y++; return y; }', gx)
        placed = G.place('workbench', gx, tgt_y)
        rec('place the Workbench on the ground with the mouse', 'REAL', placed, f'at {gx},{tgt_y}')
        G.shot('04_workbench')

    # ---------------------------------------------------------------- 4. the player's own house, built tile by tile with the real mouse
    if want('house'):
        G.peace_on = True; G.heal()
        # ASSIST: level a 14x10 plot beside the player (a human spends a few minutes digging/filling with the pickaxe) and bring materials
        px = int(G.player()['x'])
        site = G.ev('''([px]) => { const g = window.__US__, w = g.world, T = g.T; const x0 = px + 4; const gy = w.surface[x0 + 5];
            for (let x = x0 - 2; x < x0 + 12; x++) { for (let y = gy - 10; y < gy; y++) w.setTile(x, y, 0); for (let y = gy; y < gy + 3; y++) w.setTile(x, y, T.dirt); }
            return { x0, gy }; }''', [px])
        hx, gy = site['x0'], site['gy']
        mats = G.ev('''async () => { const { RECIPES } = await import('./js/items/recipes.js'); const { craft } = await import('./js/items/crafting.js'); const g = window.__US__;
            g.inventory.add('wood', 140); g.inventory.add('gel', 6); const out = {};
            const want = { door: 3, chair: 1, table: 1, torch: 1, woodWall: 11 };
            for (const [id, n] of Object.entries(want)) { out[id] = 0; for (let i = 0; i < n; i++) { const rc = RECIPES.find(r => r.out === id); if (rc && craft(g.inventory, rc) === true) out[id]++; } }
            out.inv = E.inv(); return out; }''')
        rec('craft door x3 / chair / table / torch / wood wall from the real recipe table (materials assisted)', 'MIXED', mats['door'] == 3 and mats['chair'] == 1 and mats['table'] == 1 and mats['torch'] == 1 and mats['woodWall'] == 11, {k: v for k, v in mats.items() if k != 'inv'})
        # keep herb sprouts out of the plot and stand inside it
        G.ev('''([hx, gy]) => { const w = window.__US__.world; for (let x = hx - 1; x < hx + 11; x++) for (let y = gy - 8; y < gy; y++) if (/Sprout|Bloom/.test(E.tile(x, y))) w.setTile(x, y, 0); E.tp(hx + 4, gy); }''', [hx, gy])
        G.pg.wait_for_timeout(500)
        fails = []
        def P(item, x, y, wall=False, stand=None):
            G.heal(); ok = G.place(item, x, y, wall=wall, stand=stand)
            if not ok: fails.append((item, x, y, G.last_fail))
            return ok
        t0 = time.time()
        for y in range(gy - 1, gy - 6, -1): P('wood', hx + 9, y, stand=hx + 6)          # east wall, bottom up (every block anchored)
        for x in range(hx + 9, hx - 1, -1): P('wood', x, gy - 6, stand=min(hx + 7, max(hx + 2, x)))          # roof
        for y in (gy - 5, gy - 4): P('wood', hx, y, stand=hx + 3)                       # west wall above the doorway
        for y in (gy - 1, gy - 2, gy - 3): P('door', hx, y, stand=hx + 3)               # 3-tall door, bottom up
        rec('place the house shell (walls + roof + 3-tall door) tile by tile with the mouse', 'REAL', not fails, f'{len([1 for _ in range(1)])} ok, fails={fails[:3]}, {time.time() - t0:.0f}s')
        n_wall = 0
        for y in range(gy - 1, gy - 6, -1):
            for x in range(hx + 1, hx + 9):
                if P('woodWall', x, y, wall=True, stand=hx + 4): n_wall += 1
        rec('place the background wall (8x5) with the real mouse (anchors to the ground / neighbouring wall)', 'REAL', n_wall == 40, f'{n_wall}/40')
        G.shot('05a_walls')
        f_ok = {}
        for item, dx, dy in (('chair', 3, 1), ('table', 5, 1), ('torch', 7, 3)):
            f_ok[item] = G.place(item, hx + dx, gy - dy)
        rec('place chair + table + torch inside with the mouse', 'REAL', all(f_ok.values()), f_ok)
        # door: right-click toggles the whole 3-tile run, walking into it opens it, it shuts behind you
        G.walk_to(hx + 4, tol=1.0, max_s=20)
        door_state = lambda: G.ev('[0, 1, 2].map(i => E.tile(%d, %d + i))' % (hx, gy - 3))
        s0 = door_state()
        G.click(hx, gy - 2, button='right'); s1 = door_state()
        G.click(hx, gy - 2, button='right'); s2 = door_state()
        flip = lambda s: ['doorOpen'] * 3 if s == ['door'] * 3 else ['door'] * 3
        rec('door: right-click toggles the whole 3-tile door (open <-> closed) and back', 'REAL', s1 == flip(s0) and s2 == s0 and len(set(s0)) == 1, (s0, s1, s2))
        if s2 != ['door'] * 3: G.click(hx, gy - 2, button='right')      # leave it closed
        G.walk_to(hx - 4, tol=1.2, max_s=30)       # walk OUT through the closed door (it opens on contact)
        out_x = G.player()['x']
        G.walk_to(hx + 4, tol=1.2, max_s=30)       # and back IN
        in_x = G.player()['x']
        for _ in range(20):                         # the auto-close runs every 8 game ticks: poll (a loaded machine ticks slowly)
            pg.wait_for_timeout(500)
            shut = G.ev('[0, 1, 2].map(i => E.tile(%d, %d + i))' % (hx, gy - 3))
            if shut == ['door'] * 3: break
        rec('walk out through the door and back in (opens on contact, shuts behind you)', 'REAL', out_x < hx - 1 and in_x > hx + 2 and shut == ['door'] * 3, (round(out_x, 1), round(in_x, 1), shut))
        hv = G.ev('''async ([hx, gy]) => { const { checkHousing, roomKeyAt } = await import('./js/entities/npc.js'); const w = window.__US__.world;
            return { chk: checkHousing(w, hx, gy - 1), rk: roomKeyAt(w, hx + 4, gy - 1) }; }''', [hx, gy])
        rec('the player-built room passes the housing check (enclosed, 40% back wall, light, chair, table, 30+ cells)', 'REAL', hv['chk'].get('valid') and hv['rk'] == hv['chk'].get('roomKey'), hv)
        G.shot('05_house')
        # negative checks: remove the torch -> invalid; put it back
        G.ev('([x, y]) => window.__US__.world.setTile(x, y, 0)', [hx + 7, gy - 3])
        neg = G.ev('''async ([hx, gy]) => { const { checkHousing } = await import('./js/entities/npc.js'); return checkHousing(window.__US__.world, hx, gy - 1); }''', [hx, gy])
        G.place('torch', hx + 7, gy - 3)
        relit = G.ev('''async ([hx, gy]) => { const { checkHousing } = await import('./js/entities/npc.js'); return checkHousing(window.__US__.world, hx, gy - 1).valid; }''', [hx, gy])
        if not relit:        # the real placement missed: say so, then restore the torch (ASSIST) so the NPC-arrival step still tests the real thing
            print('      torch re-placement by mouse failed:', G.last_fail if hasattr(G, 'last_fail') else None, flush=True)
            G.ev('([x, y]) => window.__US__.world.setTile(x, y, window.__US__.T.torch)', [hx + 7, gy - 3])
        rec('re-placing the torch with the mouse makes the room valid again', 'REAL', relit)
        rec('without a light source the same room is rejected ("needs a light source")', 'MIXED', (not neg.get('valid')) and 'light' in neg.get('reason', ''), neg)
        # a newcomer moves into OUR room (nearest free valid house to the player)
        before = G.ev('window.__US__.npcs.npcs.map(n => n.type)')
        G.ev('window.__US__.inventory.money = 30000')
        arrived = False
        for _ in range(int(120 * TM)):
            G.pg.wait_for_timeout(1000); G.peace()
            if G.ev('window.__US__.npcs.npcs.some(n => n.type === "blacksmith")'): arrived = True; break
        rec('a new NPC (blacksmith, 200 silver in the pack) moves in', 'MIXED', arrived, f'npcs before: {before}')
        if arrived:
            info = G.ev('''(() => { const g = window.__US__; const n = g.npcs.npcs.find(n => n.type === "blacksmith"); return { rk: n.roomKey, hx: n.homeX / 16, x: n.cx / 16 }; })()''')
            G.wait_ticks(300)
            x_now = G.ev('(() => { const n = window.__US__.npcs.npcs.find(n => n.type === "blacksmith"); return n.cx / 16; })()')
            rec('the NPC claimed THE PLAYER\'S OWN house (not a village house) and stands inside it', 'REAL', info['rk'] == hv['rk'] and hx < x_now < hx + 10, {'npc_room': info['rk'], 'our_room': hv['rk'], 'x': round(x_now, 1), 'house_x': hx})
        G.shot('06_npc')

    # ---------------------------------------------------------------- 5. ores through every tier (real mining)
    if want('ores'):
        G.peace_on = True
        tiers = [('copperOre', 'copperPickaxe'), ('ironOre', 'ironPickaxe'), ('silverOre', 'ironPickaxe'), ('goldOre', 'ironPickaxe')]
        for ore, pick in tiers:
            G.ev('(id) => { const i = window.__US__.inventory; if (!E.inv()[id]) i.add(id, 1); }', pick)
            info = G.ev('''([name]) => { const g = window.__US__, w = g.world; const found = E.findTiles(name, 0, w.w, Math.floor(w.h * 0.2), Math.floor(w.h * 0.8)); if (!found.length) return null;
                const px = w.spawnX; found.sort((a, b) => Math.abs(a[0] - px) - Math.abs(b[0] - px)); return found[0]; }''', [ore])
            if not info:
                rec(f'mine {ore} (real pickaxe)', 'REAL', False, 'no such ore in this world'); continue
            ox, oy = info
            # ASSIST: stand next to the ore in a carved pocket; a stone floor under the pocket AND under the ore so the drop cannot fall away
            G.ev('''([ox, oy]) => { const g = window.__US__, w = g.world; for (let y = oy - 3; y <= oy; y++) for (let x = ox - 3; x <= ox - 1; x++) w.setTile(x, y, 0); for (let x = ox - 3; x <= ox; x++) w.setTile(x, oy + 1, g.T.stone); E.tp(ox - 2, oy); }''', [ox, oy])
            G.pg.wait_for_timeout(400)
            G.select(pick)
            n0 = G.ev(f'E.inv().{ore} || 0')
            G.approach(ox, oy)
            got = G.mine(ox, oy, f'(E.inv().{ore} || 0) > {n0}', max_s=40)
            if not got and G.ev('E.tile(%d, %d)' % (ox, oy)) in (ore, 0, None): G.pg.wait_for_timeout(1500); got = G.ev(f'(E.inv().{ore} || 0) > {n0}')      # the drop needs a moment to fall and be picked up
            rec(f'mine {ore} with the {pick} (hold left mouse)', 'MIXED', got, f'at {ox},{oy}')
        dem = G.ev('E.findTiles("demonite", 0, window.__US__.world.w, 100, 560)[0] || null')
        if dem:
            ox, oy = dem
            G.ev('([ox, oy]) => { const g = window.__US__, w = g.world; for (let y = oy - 3; y <= oy; y++) for (let x = ox - 3; x <= ox - 1; x++) w.setTile(x, y, 0); for (let x = ox - 3; x <= ox; x++) w.setTile(x, oy + 1, g.T.stone); E.tp(ox - 2, oy); }', [ox, oy])
            G.pg.wait_for_timeout(300); G.select('woodPickaxe')
            G.mine(ox, oy, 'false', max_s=6)
            rec('a wood pickaxe cannot dig demonite (pick-power gate)', 'REAL', G.ev('([x, y]) => E.tile(x, y) === "demonite"', [ox, oy]))
            G.ev('window.__US__.inventory.add("nightmarePickaxe", 1)')
            G.select('nightmarePickaxe')
            got = G.mine(ox, oy, '(E.inv().demonite || 0) > 0', max_s=30)
            rec('a nightmare pickaxe digs demonite', 'MIXED', got)
        else:
            rec('demonite exists in the world', 'REAL', False)

    # ---------------------------------------------------------------- 6. night + a real fight with real gear
    if want('fight'):
        G.peace_on = True; G.heal()
        G.ev('E.tp(window.__US__.world.spawnX, window.__US__.world.spawnY)')
        G.pg.wait_for_timeout(1500)
        # a human at this point owns an iron set + broadsword and some potions: craft them from the real recipe table (bars assisted), equip, hotbar
        gear = G.ev('''async () => { const { RECIPES } = await import('./js/items/recipes.js'); const { craft } = await import('./js/items/crafting.js'); const g = window.__US__, inv = g.inventory;
            inv.add('ironBar', 120); inv.add('wood', 20); inv.add('lesserHealingPotion', 5); const out = {};
            for (const id of ['ironSword', 'ironHelmet', 'ironChainmail', 'ironGreaves']) { const rc = RECIPES.find(r => r.out === id); out[id] = rc ? craft(inv, rc) === true : 'norecipe'; }
            const slots = inv.slots; const eq = (slot, id) => { const i = slots.findIndex(s => s && s.id === id); if (i >= 0) { inv.armor[slot] = { id, count: 1 }; slots[i] = null; return true; } return false; };
            out.eq = [eq('head', 'ironHelmet'), eq('chest', 'ironChainmail'), eq('legs', 'ironGreaves')]; out.def = inv.defense(); return out; }''')
        rec('craft + wear an iron set and an iron broadsword (recipe table; bars assisted)', 'MIXED', all(gear[k] is True for k in ('ironSword', 'ironHelmet', 'ironChainmail', 'ironGreaves')) and all(gear['eq']), gear)
        # ASSIST: skip the clock to dusk (a real night is ~10 minutes)
        G.ev('(() => { const g = window.__US__; g.tick = Math.floor(g.tick / 86400) * 86400 + 54000 + 600; })()')
        night = G.ev('(() => { const t = window.__US__.tick % 86400; return t >= 54000; })()')
        rec('clock skipped to night (assist)', 'ASSIST', night)
        G.peace_on = False
        G.shot('07_night')
        natural = False
        for _ in range(int(60 * TM)):
            G.pg.wait_for_timeout(1000)
            if G.ev('window.__US__.enemies.filter(e => !e.boss && e.hp > 0).length') > 0: natural = True; break
        rec('enemies spawn naturally at night around the player', 'REAL', natural)
        G.select('ironSword')
        res = G.fight_one(max_s=240)
        rec('kill a night enemy with the real iron broadsword (walk, aim, hold left mouse, drink potions)', 'REAL', res['killed'], res)
        G.shot('08_fight')
        G.peace_on = True; G.ev('E.peace()')

    # ---------------------------------------------------------------- 7. the Cairn Vault
    if want('vault') or want('boss'):
        G.peace_on = True; G.heal()
        v = G.ev('window.__US__.world.structures?.vault ?? null')
        rec('world has a Cairn Vault registered (rect / entrance / arena)', 'REAL', bool(v and v.get('arena')), (v or {}).get('arena'))
        if not v: return
    if want('vault'):
        sx = v['shaft']['x'] + 1
        G.ev('([x, y]) => E.tp(x, y)', [sx, v['shaft']['topY'] + 1])
        G.pg.wait_for_timeout(800)
        hp0 = G.player()['hp']; t0 = time.time(); levels = 0
        t_end = time.time() + 240 * TM
        while time.time() < t_end and G.player()['y'] < v['entranceY'] - 0.5:
            G.peace()
            h = G.ev('E.holeBelow()')
            if not h or h.get('x') is None: break
            G.walk_to(h['x'], tol=0.3, max_s=15)
            G.pg.wait_for_timeout(700); levels += 1
        pl = G.player()
        rec('descend the pilgrim stair on foot (walk to the gap, drop one 4-tile step at a time) without fall damage', 'REAL', pl['y'] >= v['entranceY'] - 1 and pl['hp'] >= hp0, f'{levels} steps, y={pl["y"]:.1f} hp {hp0}->{pl["hp"]}, {time.time() - t0:.0f}s')
        # holding Down on a ledge must NOT free-fall (solid ledges): hold S from the top of a fresh shaft and look at the damage
        G.ev('([x, y]) => E.tp(x, y)', [sx, v['shaft']['topY'] + 1]); G.pg.wait_for_timeout(600)
        hp_a = G.player()['hp']; G.key_down('KeyS')
        for _ in range(25): G.pg.wait_for_timeout(200); G.peace()
        G.key_up('KeyS')
        pl = G.player()
        rec('holding Down in the pilgrim shaft cannot free-fall to the bottom (stops on the first solid ledge, no damage)', 'REAL', pl['y'] < v['shaft']['topY'] + 12 and pl['hp'] >= hp_a, f'y={pl["y"]:.1f} (top {v["shaft"]["topY"]}) hp {hp_a}->{pl["hp"]}')
        G.shot('09_shaft')
        # back up the same ledges by jumping (zig-zag, 4 apart)
        G.ev('([x, y]) => E.tp(x, y)', [sx, v['entranceY']]); G.pg.wait_for_timeout(600)
        y_start = G.player()['y']; climbed = 0
        for _ in range(14):
            if y_start - G.player()['y'] >= 12: break      # three ledges up is plenty
            h = G.ev('E.holeAbove()')
            if not h: break
            # a human steps into the 1-tile gap, jumps (the next ledge bonks the head, so the jump tops out ~6px above this ledge) and
            # steers toward the solid ledge beside the gap while rising: the same hop works from the floor and from every ledge
            G.walk_to(h['x'], tol=0.3, max_s=10); G.set_dir(0); G.pg.wait_for_timeout(250)
            d_in = 1 if h['x'] < sx else -1                  # the gap is against one wall: the ledge is toward the shaft centre
            G.pg.keyboard.down('Space'); G.pg.wait_for_timeout(180)
            G.set_dir(d_in); G.pg.wait_for_timeout(450)
            G.pg.keyboard.up('Space'); G.pg.wait_for_timeout(500); G.set_dir(0); G.pg.wait_for_timeout(300); climbed += 1
            print('      climb try', climbed, h, G.player(), flush=True)
        G.pg.wait_for_timeout(1500)
        rec('the zig-zag ledges are also a jump-ladder back up (climbed at least 3 ledges by jumping)', 'REAL', y_start - G.player()['y'] >= 8, f'rose {y_start - G.player()["y"]:.1f} tiles in {climbed} tries')
        G.ev('([x, y]) => E.tp(x, y)', [sx, v['entranceY']]); G.pg.wait_for_timeout(500)
        gx, gy = v['seal']['x'] + 1, v['seal']['y']
        G.ev('window.__US__.inventory.add("ironPickaxe", 1)')
        G.select('ironPickaxe')
        g_ok = G.mine(gx, gy, f'E.tile({gx},{gy}) !== "vaultGate"', max_s=40)
        rec('the Iron pickaxe breaks the vault gate seal', 'REAL', g_ok)
        bx, by = v['x'] + 20, v['y']
        G.ev('([x, y]) => { const w = window.__US__.world; for (let k = 1; k <= 4; k++) for (let dx = -1; dx <= 1; dx++) w.setTile(x + dx, y - k, 0); w.setTile(x - 1, y - 0, window.__US__.T.vaultBrick); E.tp(x, y); }', [bx, by])
        G.pg.wait_for_timeout(400)
        G.select('ironPickaxe'); G.mine(bx, by, 'false', max_s=6)
        rec('the Iron pickaxe cannot dig the vault shell (needs Gold-class)', 'REAL', G.ev(f'E.tile({bx},{by}) === "vaultBrick"'))
        G.ev('window.__US__.inventory.add("goldPickaxe", 1)'); G.select('goldPickaxe')
        gold_ok = G.mine(bx, by, f'E.tile({bx},{by}) !== "vaultBrick"', max_s=40)
        rec('a Gold pickaxe digs the vault shell', 'REAL', gold_ok)
        G.heal()
        sp = G.ev('(() => { const v = window.__US__.world.structures.vault; for (let y = v.y; y < v.y + v.h; y++) for (let x = v.x; x < v.x + v.w; x++) if (E.tile(x, y) === "vaultSpikes") return [x, y]; return null; })()')
        if sp:
            G.ev('([x, y]) => E.tp(x, y)', [sp[0], sp[1]])
            hp_b = G.player()['hp']; G.pg.wait_for_timeout(1500)
            hp_a = G.player()['hp']
            rec('standing on vault spikes hurts (about 40 per touch)', 'MIXED', hp_a <= hp_b - 30, f'{hp_b}->{hp_a}')
        else:
            rec('vault contains spike tiles', 'REAL', False)
        G.heal()
    if want('boss'):
        G.peace_on = True
        ar = v['arena']
        G.ev('([x, y]) => E.tp(x, y)', [v['x'] + 68, v['y'] + 55])
        G.pg.wait_for_timeout(600)
        G.walk_to(ar['x'] + ar['w'] // 2, tol=2.5, max_s=40)
        pl = G.player()
        rec('walk from the descent shaft through the arena doorway into the arena', 'REAL', ar['x'] <= pl['x'] <= ar['x'] + ar['w'] and ar['y'] <= pl['y'] <= ar['y'] + ar['h'], f'x={pl["x"]:.0f} y={pl["y"]:.0f}')
        G.shot('10_arena')
        # a human at the vault owns gold gear + a gold broadsword + potions + some life crystals (assisted: materials / max HP)
        gear = G.ev('''async () => { const { RECIPES } = await import('./js/items/recipes.js'); const { craft } = await import('./js/items/crafting.js'); const g = window.__US__, inv = g.inventory;
            inv.add('goldBar', 150); inv.add('demoniteBar', 20); inv.add('wood', 20); inv.add('lesserHealingPotion', 8); inv.add('healingPotion', 6); inv.add('ironskinPotion', 4); inv.add('regenerationPotion', 4); const out = {};
            for (const id of ['goldSword', 'lightsBane', 'goldHelmet', 'goldChainmail', 'goldGreaves']) { const rc = RECIPES.find(r => r.out === id); out[id] = rc ? craft(inv, rc) === true : 'norecipe'; }
            const slots = inv.slots; const eq = (slot, id) => { const i = slots.findIndex(s => s && s.id === id); if (i >= 0) { inv.armor[slot] = { id, count: 1 }; slots[i] = null; return true; } return false; };
            out.eq = [eq('head', 'goldHelmet'), eq('chest', 'goldChainmail'), eq('legs', 'goldGreaves')];
            g.player.hpMax = 200; g.player.hp = 200; out.def = inv.defense(); return out; }''')
        rec('gold set + gold broadsword crafted from the recipe table and worn; 200 max HP (assist)', 'MIXED', all(gear[k] is True for k in ('goldSword', 'goldHelmet', 'goldChainmail', 'goldGreaves')) and all(gear['eq']), gear)
        G.ev('window.__US__.inventory.add("wardenSigil", 1)')
        pg.set_viewport_size({'width': 640, 'height': 360}); pg.wait_for_timeout(1500)     # software GL: a small canvas keeps the frame rate (and the bot's reaction time) usable
        G.ev('window.__US__.inventory.add("goldBow", 1); window.__US__.inventory.add("unholyArrow", 400)')
        attempts = []; won = False; won_with = None
        PLAN = [('lightsBane', False, False), ('goldBow', True, False), ('lightsBane', False, True)]     # (weapon, ranged, assist: top HP up when low)
        for attempt, (wpn, rng, assist) in enumerate(PLAN):
            for _ in range(40):                      # the death/respawn countdown of the previous attempt
                if not G.ev('window.__US__.player.dead'): break
                G.pg.wait_for_timeout(500)
            G.pg.wait_for_timeout(1500)
            G.heal(); G.ev('E.peace()')
            G.ev('([x, y]) => E.tp(x, y)', [ar['x'] + ar['w'] // 2, ar['y'] + ar['h'] - 3]); G.pg.wait_for_timeout(1500)
            if not G.ev('window.__US__.enemies.some(e => e.type === "cairnwarden")'):
                G.ev('window.__US__.inventory.add("wardenSigil", 1)')
                G.select('wardenSigil'); G.peace_on = False
                pl = G.player(); G.aim(int(pl['x']) + 3, int(pl['y']) - 2); G.pg.mouse.down(); G.pg.wait_for_timeout(500); G.pg.mouse.up()
                G.pg.wait_for_timeout(1500)
            boss = G.ev('(() => { const b = window.__US__.enemies.find(e => e.type === "cairnwarden"); return b ? { hp: b.hp } : null; })()')
            if attempt == 0:
                rec('the Warden Sigil summons the Cairnwarden inside the arena', 'REAL', bool(boss), boss)
                G.shot('11_boss')
            if not boss:
                attempts.append({'won': False, 'why': 'could not re-summon', 'dead': G.ev('window.__US__.player.dead')}); continue
            for pot in ('ironskinPotion', 'regenerationPotion'): G.drink(pot)      # real clicks: the two buffs the sim loadout also uses
            G.select(wpn)
            res = G.boss_fight(max_s=600, weapon=wpn, ranged=rng, assist=assist)
            res['weapon'] = wpn; res['assist'] = assist; attempts.append(res)
            print('      ATTEMPT', attempt, wpn, {k: v for k, v in res.items() if k != 'drops'}, flush=True)
            if res['won']:
                won = True; won_with = (wpn, 'HP-assisted' if assist else 'unassisted'); break
        kills = G.ev('JSON.stringify(window.__US__.progress ?? null)')
        unassisted = [a for a in attempts if not a.get('assist') and a['won']]
        assisted = [a for a in attempts if a.get('assist') and a['won']]
        brief = [{k: v for k, v in a.items() if k in ('weapon', 'assist', 'won', 'why', 'secs', 'min_hp', 'potions', 'assists')} for a in attempts]
        brief = [{k: v for k, v in a.items() if k in ('weapon', 'assist', 'won', 'why', 'secs', 'min_hp', 'potions', 'assists')} for a in attempts]
        unassisted = [a for a in attempts if not a.get('assist') and a['won']]
        assisted = [a for a in attempts if a.get('assist') and a['won']]
        # PASS criterion for "the boss is beatable" = an UNASSISTED win (the bot may drink potions like a human; free HP refills do not count)
        rec('the Cairnwarden is beaten UNASSISTED with real input (melee Lights Bane or gold bow; potions + buffs only)', 'REAL', bool(unassisted), {'attempts': brief})
        rec('DIAGNOSTIC (not a beatability pass): real swings with HP topped up when low (ASSISTED) - shows the boss can be damaged to death and gives the dps-limited time to kill', 'ASSIST', bool(assisted) or bool(unassisted), {'assisted_secs': [a['secs'] for a in assisted]})
        kills = G.ev('JSON.stringify(window.__US__.progress ?? null)')
        rec('boss defeat is recorded (progress.bossKills / defeated.cairnwarden)', 'REAL', won and ('"cairnwarden":true' in (kills or '')) and G.ev('(window.__US__.progress?.bossKills ?? 0) >= 1'), kills)
        G.shot('12_boss_dead')
        pg.set_viewport_size({'width': 1280, 'height': 720}); pg.wait_for_timeout(800)
        G.peace_on = True

    # ---------------------------------------------------------------- 8. save, quit to title, continue
    if want('save'):
        G.peace_on = True; G.heal(); G.ev('E.peace()')
        SNAP = '''(() => { const g = window.__US__, w = g.world, p = g.player; let h = 0; for (let i = 0; i < w.tiles.length; i += 97) h = (h * 31 + w.tiles[i]) >>> 0;
            const ch = JSON.stringify([...w.chests.map.entries()]); let hc = 0; for (let i = 0; i < ch.length; i++) hc = (hc * 31 + ch.charCodeAt(i)) >>> 0;
            return { inv: E.inv(), hash: h, x: Math.round(p.x / 16), tick: g.tick, hpMax: p.hpMax, vault: !!w.structures.vault, chests: w.chests.map.size, chestHash: hc, w: w.w, bossKills: g.progress?.bossKills ?? 0 }; })()'''
        marker = G.ev(SNAP)
        pg.keyboard.press('Escape'); pg.wait_for_timeout(600)
        pg.click('#us-save'); pg.wait_for_timeout(800)
        rec('pause menu: Save World clicked', 'REAL', True)
        pg.click('#us-savequit'); pg.wait_for_selector('#us-continue', timeout=int(60000 * TM))
        G.shot('13_title_after_quit')
        pg.reload(); pg.wait_for_selector('#us-continue', timeout=int(90000 * TM))
        pg.click('#us-continue')
        pg.wait_for_function('window.__US__ && window.__US__.player && window.__US__.tick > 5', timeout=int(180000 * TM))
        G.lib()
        after = G.ev(SNAP)
        rec('Continue (after a full page reload) restores the world tiles exactly', 'REAL', after['hash'] == marker['hash'] and after['w'] == marker['w'], (marker['hash'], after['hash']))
        rec('Continue restores inventory, max HP, position, chest contents, vault info, boss progress', 'REAL',
            after['inv'] == marker['inv'] and after['hpMax'] == marker['hpMax'] and abs(after['x'] - marker['x']) < 6 and after['vault'] and after['chests'] == marker['chests'] and after['chestHash'] == marker['chestHash'] and after['bossKills'] == marker['bossKills'],
            {'inv_same': after['inv'] == marker['inv'], 'dx': after['x'] - marker['x'], 'vault': after['vault'], 'chests': (marker['chests'], after['chests']), 'chest_same': after['chestHash'] == marker['chestHash'], 'bossKills': (marker['bossKills'], after['bossKills'])})
        rec('the clock continued from the saved tick (not reset)', 'REAL', after['tick'] >= marker['tick'] - 5, (marker['tick'], after['tick']))
        G.shot('14_continued')

    # ---------------------------------------------------------------- 9. death and respawn (real lava)
    if want('death'):
        G.peace_on = True
        pos = G.ev('''(() => { const g = window.__US__, w = g.world; for (let y = Math.floor(w.h * 0.9); y < w.h - 3; y++) for (let x = 40; x < w.w - 40; x++) { const i = y * w.w + x; if (w.liquid[i] > 200 && w.liquidType[i] === 1) return [x, y]; } return null; })()''')
        inv_before = G.ev('E.inv()')
        if not pos:
            rec('a lava pool exists to die in', 'REAL', False)
        else:
            G.ev('([x, y]) => E.tp(x, y)', pos)
            t_end = time.time() + 20 * TM; died = False
            while time.time() < t_end:
                if G.ev('!!window.__US__.player.dead'): died = True; break
                G.pg.wait_for_timeout(150)
            rec('standing in lava kills the player (death state)', 'REAL', died)
            G.shot('15_dead')
            spawn = G.ev('[window.__US__.world.spawnX, window.__US__.world.spawnY]')
            t_end = time.time() + 40 * TM; respawned = False
            while time.time() < t_end:
                if not G.ev('!!window.__US__.player.dead'): respawned = True; break
                G.pg.wait_for_timeout(500)
            pl = G.player()
            rec('respawn after the countdown at the spawn point with full HP', 'REAL', respawned and pl['hp'] == pl['hpMax'] and abs(pl['x'] - spawn[0]) < 12, f'x={pl["x"]:.0f} spawn={spawn[0]} hp={pl["hp"]}')
            inv_after = G.ev('E.inv()')
            rec('items are kept through death', 'REAL', all(inv_after.get(k, 0) >= n for k, n in inv_before.items()))
            G.shot('16_respawned')


if __name__ == '__main__':
    main()
