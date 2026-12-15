#!/usr/bin/env python3
"""Understone v4.3 (Feel) real-browser BOSS + DUNGEON fights with real mouse/keyboard input.
Usage: python forgeflow-games/serve_nocache.py 8788   (other shell)
       python forgeflow-games/games/understone/boss_play.py [--port 8788] [--only kingSlime,eye,cairn,spore,eater,dungeon] [--max 150]
One browser, one fight at a time. Set-up (kit, teleport, summon) goes through window.__US__ and is labelled ASSIST; the fight itself
(aim, swing/shoot, move, jump, quick-heal) is real input. If a boss is still alive at the time limit the script ASSISTS it down to a sliver of HP so
that the KILL (slow-mo, burst, loot) is still witnessed through a real hit; that is recorded as assisted_kill.
Screenshots (cropped around the player) are saved to _reports/boss_shots/ when a telegraph, a hit-stop freeze, a white flash, a damage-number
burst or a kill slow-mo is on screen; results go to boss_results.json."""
import argparse, json, os, sys, time, traceback
from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument('--port', type=int, default=8788)
ap.add_argument('--only', default='')
ap.add_argument('--max', type=int, default=150, help='seconds of real play per fight before the kill is assisted')
ap.add_argument('--headed', action='store_true')
args = ap.parse_args()
BASE = f'http://localhost:{args.port}/games/understone/index.html'
HERE = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(HERE, '_reports', 'boss_shots'); os.makedirs(SHOTS, exist_ok=True)
RES = []; OUT = {}

def rec(name, ok, detail=''):
    RES.append({'step': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(f"[{'PASS' if ok else 'FAIL'}] {name} {('- ' + str(detail)[:200]) if detail else ''}", flush=True)
    return ok

def ev(pg, js, arg=None):
    return pg.evaluate(js, arg) if arg is not None else pg.evaluate(js)

def boot(pg, url=BASE):
    pg.goto(url)
    pg.wait_for_selector('#us-new', timeout=180000)
    pg.click('#us-new'); pg.wait_for_selector('#us-create', timeout=10000)
    pg.click('.us-size[data-k="small"]'); pg.fill('#us-seed', '777'); pg.click('#us-create')
    pg.wait_for_function('window.__US__ && window.__US__.player && window.__US__.tick > 30', timeout=240000)
    pg.wait_for_timeout(1500)

SETUP = '''() => { const g = window.__US__; window.F = {
  cssW: (wx, wy) => { const cam = g.camera, [ox, oy] = cam.frameOrigin(1), k = g.canvas.clientWidth / g.canvas.width; return [(wx - ox) * cam.zoom * k, (wy - oy) * cam.zoom * k]; },
  clear: () => { g.enemies.length = 0; g.projectiles.list.length = 0; },
  floorY: (tx, from) => { const w = g.world; let y = from ?? Math.floor(g.player.py / 16) - 2; while (!w.isSolid(tx, y + 1)) y++; return y; },
  flat: (tx0, tx1, ty, up = 22) => { const w = g.world; for (let x = tx0; x <= tx1; x++) { for (let y = ty - up; y <= ty; y++) w.setTile(x, y, 0); w.setTile(x, ty + 1, g.T.stone); } },
  tp: (tx, ty) => { const p = g.player; p.px = tx * 16 - p.w / 2 + 8; p.py = ty * 16 - p.h; p.ppx = p.px; p.ppy = p.py; p.vx = 0; p.vy = 0; p.fallStartTy = ty; g.camera.x = p.x; g.camera.y = p.py + p.h / 2; g.camera.px = g.camera.x; g.camera.py = g.camera.y; },
  slot: (id) => { const s = g.inventory.slots; let i = s.findIndex((x) => x && x.id === id); if (i < 0) { g.inventory.add(id, 1); i = s.findIndex((x) => x && x.id === id); } if (i > 9) { [s[i], s[9]] = [s[9], s[i]]; i = 9; } return i; },
  kit: (weapon, ammo) => { const p = g.player, inv = g.inventory; p.hpMax = 400; p.hp = 400; p.iFrames = 0; p.dead = false; p.mana = p.manaMax;
    inv.armor = { head: { id: 'shadowHelmet', count: 1 }, chest: { id: 'shadowScalemail', count: 1 }, legs: { id: 'shadowGreaves', count: 1 }, feet: null };
    inv.add('healingPotion', 8); if (ammo) inv.add(ammo, 1500); return F.slot(weapon); },
  night: async () => { const { DAY_TICKS } = await import('./js/config.js'); g.tick = Math.ceil(g.tick / (DAY_TICKS * 2)) * (DAY_TICKS * 2) + DAY_TICKS + 600; },
}; return true; }'''

POLL = '''() => { const g = window.__US__, p = g.player, fx = g.fx;
  const boss = g.enemies.find(e => e.boss && e.hp > 0 && !e.despawn);
  const foes = g.enemies.filter(e => e.hp > 0 && !e.despawn);
  const stones = foes.filter(e => e.type === 'cairnStone' || e.type === 'sporePod');
  const body = foes.filter(e => e.boss);
  const tgt = stones.length ? stones.reduce((a, b) => Math.hypot(a.cx - p.x, a.cy - p.y) < Math.hypot(b.cx - p.x, b.cy - p.y) ? a : b) : (body.reduce((a, b) => !a || Math.hypot(b.cx - p.x, b.cy - p.y) < Math.hypot(a.cx - p.x, a.cy - p.y) ? b : a, null) ?? foes.reduce((a, b) => !a || Math.hypot(b.cx - p.x, b.cy - p.y) < Math.hypot(a.cx - p.x, a.cy - p.y) ? b : a, null));
  const near = g.projectiles.list.filter(q => q.owner === 'enemy' && Math.hypot(q.x - p.x, q.y - p.y) < 80).map(q => ({ dx: q.x - p.x, vx: q.vx }));
  return { tick: g.tick, dead: p.dead, hp: p.hp, hpMax: p.hpMax, px: p.x, py: p.py, vy: p.vy, now: performance.now(), pot: g.inventory.count('healingPotion'), potCd: p.potionCd,
    boss: boss ? { type: boss.type, hp: boss.hp, max: boss.def.hp, cx: boss.cx, cy: boss.cy, tell: boss.tellLevel ? boss.tellLevel() : 0, state: boss.state ?? boss.stage ?? null, flash: boss.flashUntil > (boss._tick ?? 0) } : null,
    tgt: tgt ? { type: tgt.type, cx: tgt.cx, cy: tgt.cy, hp: tgt.hp, flash: tgt.flashUntil > (tgt._tick ?? 0), tell: tgt.tellLevel ? tgt.tellLevel() : 0 } : null,
    foes: foes.length, near, freeze: fx.freezeMs, slow: fx.slowMs, slowScale: fx.slowScale, frozenTotal: fx.frozenMs, texts: g.combat ? g.combat.texts.length : 0,
    drops: g.drops.items.length, msgs: (g.msgs ?? []).length }; }'''

def shot(pg, tag, stats, S):
    """cropped screenshot around the player, throttled per tag"""
    key = f'{stats["name"]}_{tag}'
    n = stats['shots'].get(tag, 0)
    if n >= 2 or time.time() - stats['last_shot'] < 4: return
    stats['shots'][tag] = n + 1; stats['last_shot'] = time.time()
    try:
        x, y = ev(pg, '([a, b]) => F.cssW(a, b)', [S['px'], S['py']])
        clip = {'x': max(0, x - 400), 'y': max(0, y - 260), 'width': 800, 'height': 450}
        pg.screenshot(path=os.path.join(SHOTS, f'{key}_{n + 1}.png'), clip=clip)
        stats['files'].append(f'{key}_{n + 1}.png')
    except Exception as e:
        stats['errors'].append(f'shot {tag}: {e!r}')

def fight(pg, name, weapon, ammo, melee, max_s, setup_js, summon_id):
    stats = {'name': name, 'shots': {}, 'files': [], 'errors': [], 'last_shot': 0, 'assisted_kill': False, 'won': False, 'died': 0, 'potions': 0, 'maxFreeze': 0, 'maxSlow': 0, 'slowSeen': False, 'killSlowSeen': False}
    ev(pg, SETUP)
    ev(pg, '() => { const g = window.__US__; g.hud.open && g.hud.toggle && g.hud.toggle(); F.clear(); }')
    slot = ev(pg, '([w, a]) => F.kit(w, a)', [weapon, ammo])
    ok = ev(pg, setup_js)
    pg.keyboard.press(f'Digit{(slot + 1) % 10}'); pg.wait_for_timeout(200)
    summoned = ev(pg, f'async () => {{ const g = window.__US__; if (window.__preSummon) await window.__preSummon(); const r = g.summonBoss({json.dumps(summon_id)}); return !!r; }}')
    if not rec(f'{name}: summoned', summoned, f'setup={ok}'): OUT[name] = stats; return stats
    t0 = time.time(); S0 = ev(pg, POLL); frozen0 = S0['frozenTotal']; tick0 = S0['tick']; hp_prev = S0['hp']; heal_cd = 0
    boss_max = S0['boss']['max'] if S0['boss'] else 1; assisted = False; last_boss_hp = boss_max; last = S0
    # in-page watcher: the kill's slow-mo lasts 600 ms of REAL time, shorter than one poll of a loaded browser, so record the peak per frame
    ev(pg, '''() => { window.__slow = { max: 0, scale: 1, frames: 0, calls: [] }; { const ev0 = window.__US__.combat.events, od = ev0.onEnemyDeath.bind(ev0); window.__slow.deaths = []; ev0.onEnemyDeath = (g, e) => { window.__slow.deaths.push({ t: e.type, boss: !!e.boss, hp: e.hp, desp: !!e.despawn }); return od(g, e); }; } { const f0 = window.__US__.fx, orig = f0.slowMo.bind(f0); f0.slowMo = (ms, sc) => { window.__slow.calls.push({ ms, sc, on: f0.hitStopOn, before: f0.slowMs }); return orig(ms, sc); }; } (function w() { const f = window.__US__.fx; if (f.slowMs > 0) { window.__slow.frames++; if (f.slowMs > window.__slow.max) { window.__slow.max = f.slowMs; window.__slow.scale = f.slowScale; } } requestAnimationFrame(w); })(); }''')
    pg.mouse.down()
    held_dir = None
    while True:
        S = ev(pg, POLL); last = S
        el = time.time() - t0
        if S['dead']:
            stats['died'] += 1
            ev(pg, '() => { const g = window.__US__, p = g.player; p.dead = false; p.hp = p.hpMax; p.iFrames = 120; }')   # ASSIST: a deliberate re-raise so the fight can be observed to its end
            continue
        if not S['boss']:
            stats['won'] = True
            for _ in range(8):                      # the kill moment: slow-mo + burst; grab a screenshot while it plays
                S2 = ev(pg, POLL)
                if S2['slow'] > 0: shot(pg, 'slowmo_kill', stats, S2); break
                pg.wait_for_timeout(30)
            break
        last_boss_hp = S['boss']['hp']
        # --- triggers for screenshots / stats
        stats['maxFreeze'] = max(stats['maxFreeze'], S['freeze']); stats['maxSlow'] = max(stats['maxSlow'], S['slow'])
        if S['slow'] > 0: stats['slowSeen'] = True
        if S['tgt'] and S['tgt']['tell'] > 0.2 or S['boss']['tell'] > 0.2: shot(pg, 'telegraph', stats, S)
        if S['freeze'] > 20 and (S['tgt'] and S['tgt']['flash']): shot(pg, 'hitstop_flash', stats, S)
        if S['slow'] > 80: shot(pg, 'slowmo', stats, S)
        if S['texts'] >= 4: shot(pg, 'numbers', stats, S)
        # --- bot: aim + hold, keep range, hop projectiles, quick heal
        if S['tgt']:
            T = S['tgt']; dx = T['cx'] - S['px']; dist = abs(dx)
            want = 0
            if melee:
                want = 0 if dist < 34 else (1 if dx > 0 else -1)
            else:
                keep = 210
                want = (1 if dx > 0 else -1) if dist > keep + 50 else ((-1 if dx > 0 else 1) if dist < keep - 70 else 0)
            for d in S['near']:
                if abs(d['dx']) < 70 and (d['vx'] > 0) == (d['dx'] < 0): want = want or (-1 if d['dx'] > 0 else 1)
            if want != held_dir:
                pg.keyboard.up('KeyA'); pg.keyboard.up('KeyD')
                if want: pg.keyboard.down('KeyD' if want > 0 else 'KeyA')
                held_dir = want
            if (S['near'] and abs(S['vy']) < 0.1) or (T['cy'] < S['py'] - 14 and dist < 60 and abs(S['vy']) < 0.1): pg.keyboard.press('Space')
            x, y = ev(pg, '([a, b]) => F.cssW(a, b)', [T['cx'], T['cy']])
            pg.mouse.move(x, y)
        if S['hp'] < S['hpMax'] * 0.4 and S['pot'] > 0 and S['potCd'] <= 0 and time.time() - heal_cd > 3:
            pg.keyboard.press('KeyH'); heal_cd = time.time(); stats['potions'] += 1
        if el > max_s and not assisted:
            assisted = True; stats['assisted_kill'] = True
            ev(pg, '() => { const b = window.__US__.enemies.find(e => e.boss && e.hp > 0); if (b) { b.hp = Math.max(1, Math.min(b.hp, 70)); } for (const e of window.__US__.enemies) if (e.type === "cairnStone" || e.type === "sporePod") e.hp = 1; }')
        if el > max_s + 120: stats['errors'].append('fight did not end within max+120 s'); break
        pg.wait_for_timeout(60)
    pg.mouse.up(); pg.keyboard.up('KeyA'); pg.keyboard.up('KeyD')
    pg.wait_for_timeout(1200)
    # the kill slow-mo is armed in Combat.tick the frame the boss dies (fx.slowMo(600, .3)); poll right after the win to catch the screenshot
    Send = ev(pg, POLL)
    stats['secs'] = round(time.time() - t0, 1); stats['ticks'] = Send['tick'] - tick0
    stats['frozenMs'] = round(Send['frozenTotal'] - frozen0); stats['simPerReal'] = round(stats['ticks'] / 60 / max(1, stats['secs']), 2)
    stats['frozenPct'] = round(stats['frozenMs'] / max(1, stats['secs'] * 1000) * 100, 1)
    stats['drops'] = Send['drops']
    sl = ev(pg, 'window.__slow')
    stats['slowMax'] = round(sl['max']); stats['slowScale'] = sl['scale']; stats['slowFrames'] = sl['frames']
    stats['slowSeen'] = sl['max'] > 0
    stats['slowCalls'] = sl['calls']; stats['deaths'] = sl['deaths'][-6:]
    stats['bossDied'] = any(d['boss'] and not d['desp'] for d in sl['deaths'])
    OUT[name] = stats
    rec(f'{name}: fought to a finish with real input (boss really died, not despawned)', stats['won'] and stats['bossDied'], f"{stats['secs']}s wall, {stats['ticks']} ticks, assisted_kill={stats['assisted_kill']}, died={stats['died']}, potions={stats['potions']}")
    rec(f'{name}: hit-stop froze real time during the fight', stats['frozenMs'] > 200, f"frozen {stats['frozenMs']} ms = {stats['frozenPct']}% of wall, max single freeze {stats['maxFreeze']:.0f} ms")
    rec(f'{name}: single freeze never above the 180 ms cap', stats['maxFreeze'] <= 181, stats['maxFreeze'])
    rec(f'{name}: kill slow-mo played (fx.slowMs seen > 0)', stats['slowSeen'], f"peak {stats['slowMax']} ms left at {stats['slowScale']}x, seen on {stats['slowFrames']} frames, slowMo calls={stats['slowCalls']}, last deaths={stats['deaths']}")
    rec(f'{name}: boss paid out loot', stats['drops'] > 0, stats['drops'])
    return stats

def flat_clearing(extra=''):
    return '''() => { const g = window.__US__; const x = Math.floor(g.player.x / 16), y = F.floorY(x); F.flat(x - 34, x + 34, y); F.tp(x, y); ''' + extra + ' return true; }'

def run_all(pg, logs):
    only = set(filter(None, args.only.split(',')))
    want = lambda k: not only or k in only
    if want('kingSlime'):
        fight(pg, 'kingSlime', 'lightsBane', None, True, args.max, flat_clearing(), 'kingSlime')
    if want('eye'):
        fight(pg, 'eye', 'demonBow', 'unholyArrow', False, args.max, flat_clearing('window.__preSummon = () => F.night();'), 'eyeOfCthulhu')
    if want('cairn'):
        ok_setup = '''() => { const g = window.__US__, A = g.world.structures?.vault?.arena; if (!A) return false; const tx = Math.floor(A.x + A.w / 2); const ty = F.floorY(tx, A.y + 2); F.tp(tx, ty); return true; }'''
        fight(pg, 'cairnwarden', 'lightsBane', None, True, args.max, ok_setup, 'cairnwarden')
    if want('spore'):
        fight(pg, 'sporemother', 'lightsBane', None, True, args.max,
              flat_clearing('g.world.corruption = [...(g.world.corruption ?? []), [x - 80, x + 80]];'), 'sporemother')
    if want('eater'):
        fight(pg, 'eaterOfWorlds', 'demonBow', 'unholyArrow', False, args.max,
              flat_clearing('g.world.corruption = [...(g.world.corruption ?? []), [x - 80, x + 80]];'), 'eaterOfWorlds')

def main():
    logs = []
    with sync_playwright() as p:
        b = p.chromium.launch(headless=not args.headed, args=['--use-gl=swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
        pg = b.new_context(viewport={'width': 1280, 'height': 720}).new_page()
        pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'))
        pg.on('pageerror', lambda e: logs.append(f'PAGEERROR: {e}'))
        try:
            boot(pg)
            only = set(filter(None, args.only.split(',')))
            if not only or only - {'dungeon'}:
                try: run_all(pg, logs)
                except Exception as e:
                    rec('boss section aborted', False, repr(e)); traceback.print_exc()
            if not only or 'dungeon' in only:
                try: dungeon(pg, logs)
                except Exception as e:
                    rec('dungeon section aborted', False, repr(e)); traceback.print_exc()
        finally:
            errs = [l for l in logs if l.startswith('PAGEERROR') or (l.startswith('error') and 'favicon' not in l)]
            rec('no page errors / console errors during the run', not errs, errs[:3])
            b.close()
    json.dump({'when': time.strftime('%Y-%m-%d %H:%M:%S'), 'results': RES, 'fights': OUT, 'console': logs[-40:]}, open(os.path.join(HERE, 'boss_results.json'), 'w'), indent=1)
    bad = [r for r in RES if not r['ok']]
    print(f'\n== {len(RES) - len(bad)} passed, {len(bad)} failed ==')
    sys.exit(1 if bad else 0)

def dungeon(pg, logs):
    """fight inside a real discovery structure (the world agent's v4.3 dungeons): themed roster, traps, my hit-stop/knockback/tells together"""
    ev(pg, SETUP)
    info = ev(pg, '''() => { const g = window.__US__; const q = g.qa; if (!q) return { err: 'no qa handle' }; const list = q.list(); return { list: list.map(d => ({ id: d.id, kind: d.kind })).slice(0, 40) }; }''')
    print('dungeons:', info)
    kinds = [d['kind'] for d in info.get('list', [])]
    pick = next((k for k in ('crypt', 'temple', 'puzzle', 'forge', 'mine', 'camp') if k in kinds), kinds[0] if kinds else None)
    if not rec('a dungeon exists in the test world', pick is not None, info): return
    slot = ev(pg, '() => F.kit("lightsBane", null)')
    ev(pg, '([k]) => window.__US__.qa.tp(k)', [pick])
    pg.keyboard.press(f'Digit{(slot + 1) % 10}'); pg.wait_for_timeout(1500)
    stats = {'name': f'dungeon_{pick}', 'shots': {}, 'files': [], 'errors': [], 'last_shot': 0, 'kills': 0, 'seen': {}}
    ev(pg, '() => { const g = window.__US__; g.fx.frozenMs = 0; window.__k0 = g.combat ? 1 : 0; return true; }')
    t0 = time.time(); S0 = ev(pg, POLL); hp_taken = 0; prev_hp = S0['hp']; heal_cd = 0; held = None; killed_types = {}
    ev(pg, '''() => { const g = window.__US__; window.__seen = {}; window.__kills = 0; const orig = g.drops.spawn.bind(g.drops); window.__kills = 0; }''')
    pg.mouse.down()
    while time.time() - t0 < min(args.max, 150):
        S = ev(pg, '''() => { const g = window.__US__, p = g.player; const foes = g.enemies.filter(e => e.hp > 0 && !e.despawn); for (const e of foes) window.__seen[e.type] = (window.__seen[e.type] || 0) + 0.001;
            const tgt = foes.reduce((a, b) => !a || Math.hypot(b.cx - p.x, b.cy - p.y) < Math.hypot(a.cx - p.x, a.cy - p.y) ? b : a, null);
            return { dead: p.dead, hp: p.hp, hpMax: p.hpMax, px: p.x, py: p.py, vy: p.vy, pot: g.inventory.count('healingPotion'), potCd: p.potionCd, freeze: g.fx.freezeMs, frozenTotal: g.fx.frozenMs, texts: g.combat.texts.length,
              foes: foes.length, types: [...new Set(foes.map(e => e.type))], tgt: tgt ? { type: tgt.type, cx: tgt.cx, cy: tgt.cy, flash: tgt.flashUntil > (tgt._tick ?? 0), tell: tgt.tellLevel ? tgt.tellLevel() : 0 } : null,
              near: g.projectiles.list.filter(q => q.owner === 'enemy' && Math.hypot(q.x - p.x, q.y - p.y) < 80).map(q => ({ dx: q.x - p.x, vx: q.vx })) }; }''')
        if S['dead']:
            stats['errors'].append('player died in the dungeon (re-raised)'); ev(pg, '() => { const p = window.__US__.player; p.dead = false; p.hp = p.hpMax; p.iFrames = 120; }'); continue
        for ty in S['types']: stats['seen'][ty] = stats['seen'].get(ty, 0) + 1
        if S['tgt']:
            T = S['tgt']; dx = T['cx'] - S['px']; dist = abs(dx); want = 0 if dist < 34 else (1 if dx > 0 else -1)
            if want != held:
                pg.keyboard.up('KeyA'); pg.keyboard.up('KeyD')
                if want: pg.keyboard.down('KeyD' if want > 0 else 'KeyA')
                held = want
            if (S['near'] or T['cy'] < S['py'] - 14) and abs(S['vy']) < 0.1: pg.keyboard.press('Space')
            x, y = ev(pg, '([a, b]) => F.cssW(a, b)', [T['cx'], T['cy']]); pg.mouse.move(x, y)
            if T['tell'] > 0.2: shot(pg, 'telegraph', stats, {**S})
            if S['freeze'] > 20 and T['flash']: shot(pg, 'hitstop_flash', stats, {**S})
            if S['texts'] >= 4: shot(pg, 'numbers', stats, {**S})
        if S['hp'] < S['hpMax'] * 0.4 and S['pot'] > 0 and S['potCd'] <= 0 and time.time() - heal_cd > 3:
            pg.keyboard.press('KeyH'); heal_cd = time.time()
        pg.wait_for_timeout(60)
    pg.mouse.up(); pg.keyboard.up('KeyA'); pg.keyboard.up('KeyD')
    Send = ev(pg, 'window.__US__.fx.frozenMs'); secs = time.time() - t0
    stats['frozenMs'] = round(Send); stats['secs'] = round(secs, 1)
    OUT[stats['name']] = stats
    rec(f'dungeon {pick}: enemies present and fought with real input', len(stats['seen']) > 0, stats['seen'])
    rec(f'dungeon {pick}: hit-stop engaged in the dungeon', stats['frozenMs'] > 100, f"{stats['frozenMs']} ms over {stats['secs']} s")

main()
