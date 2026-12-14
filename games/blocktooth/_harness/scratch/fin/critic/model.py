# SCRATCH (critic): high-quality look checks. ?quality=2, zoom in with the real '=' key; cheats only set Size / gates / god / noSpawns.
#   volt   VOLT-KITE at Size I / III / V, facing away (W), toward (S), side (D)
#   ig     IRON GULLY at Size IV (WHITE STACKS): the robot at rest + every tell (shot at each boss telegraphStart / attack change)
# usage: python model.py volt|ig|briar
import json, math, os, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, world_to_keys
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=vulkan', '--disable-gpu-vsync']
import crit_p5  # noqa
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('what'); ap.add_argument('--q', type=int, default=2)
args = ap.parse_args(['--base', 'http://localhost:5403/', '--no-serve'] + sys.argv[1:])
OUT = os.path.join(HERE, 'model_' + args.what); os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a); print(s, flush=True); LOG.write(s + '\n'); LOG.flush()
PROJ_JS = r"""(pts) => { const c = window.__BT__.debugCore; const cam = c.camera; const r = c.renderer.domElement.getBoundingClientRect(); const V = new cam.position.constructor();
  return pts.map((p) => { V.set(p[0], p[1], p[2]); V.project(cam); return [r.left + (V.x + 1) / 2 * r.width, r.top + (1 - V.y) / 2 * r.height]; }); }"""
TJS = "() => { const T = window.__H_W__().titan; return { x: T.x, z: T.z, h: T.height, rank: T.rank, heading: T.heading }; }"
n = [0]
def shot(s, tag):
    n[0] += 1; p = os.path.join(OUT, '%03d_%s.png' % (n[0], tag)); s.screenshot(p); return p
def crop(p, cx, cy, half, tag, sc=2):
    from PIL import Image
    im = Image.open(p); half = int(max(40, half)); b = (max(0, int(cx - half)), max(0, int(cy - half)), min(im.width, int(cx + half)), min(im.height, int(cy + half)))
    c = im.crop(b); c = c.resize((c.width * sc, c.height * sc)); q = p[:-4] + '_crop_' + tag + '.png'; c.save(q); return q
def start(s, titan, biome, seed):
    s.goto(build_url(args.base, dev=1, quality=args.q, autostart=1, titan=titan, biome=biome, seed=seed, noslate=1), timeout_s=180)
    assert s.wait_bt(240); s.wait_screen(('slate', 'play', 'draft'), 240); ensure_play(s, 30)
    log('run', titan, biome, s.screen())
def titan_views(s, tag, zoom_presses):
    for _ in range(zoom_presses): s.press('Equal'); time.sleep(0.15)
    time.sleep(1.0)
    for k, face in (('KeyW', 'away'), ('KeyS', 'toward'), ('KeyD', 'side'), ('KeyA', 'side2')):
        s.hold({k}); time.sleep(1.2); s.release_all(); time.sleep(0.35)
        T = s.js(TJS); p = shot(s, '%s_%s' % (tag, face))
        pr = s.js(PROJ_JS, [[T['x'], T['h'] * 0.5, T['z']], [T['x'], T['h'] * 1.5, T['z']]])
        crop(p, pr[0][0], pr[0][1], abs(pr[1][1] - pr[0][1]) * 1.8, 'titan', 2)
        log(tag, face, 'H %.1f rank %s heading %.2f' % (T['h'], T['rank'], T['heading']))
    s.press('KeyZ'); time.sleep(0.5)

with Session(args, 'critic_model') as s:
    try:
        if args.what == 'volt' or args.what == 'briar':
            titan = 'voltkite' if args.what == 'volt' else 'briarwick'
            start(s, titan, 'whitestacks', 61)
            s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll'); time.sleep(1)
            titan_views(s, 'sizeI', 4)
            s.cheat('gatesOpen', 2); s.cheat('level', 16); time.sleep(4)
            titan_views(s, 'sizeIII', 4)
            s.cheat('gatesOpen', 4); s.cheat('level', 35); time.sleep(5); ensure_play(s, 30); time.sleep(1)
            titan_views(s, 'sizeV', 4)
        elif args.what == 'ig':
            start(s, 'molo', 'whitestacks', 62)
            s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('gatesOpen', 3); s.cheat('level', 34); s.cheat('killAll'); time.sleep(3)
            ok, v = s.cheat('bossSpawn', 'irongully'); log('bossSpawn', ok, v)
            last_atk = None; t0 = time.time(); seen = {}; k = 0
            while time.time() - t0 < 200 and len(seen) < 12:
                b = s.js("() => { const b = window.__H_W__().boss; if (!b || !b.alive) return null; const T = window.__H_W__().titan; const tg = window.__H_W__().telegraphs.filter((g) => g.alive && g.owner === 'boss' && !g.fired).map((g) => g.tag + ':' + g.style + ':' + g.shape.k);"
                         " return { x: b.x, z: b.z, attack: b.attack, at: b.attackT, phase: b.phase, intro: b.introT, sub: b.subtitle, hp: b.hp / b.maxHp, tg, Tx: T.x, Tz: T.z, Th: T.height }; }")
                if not b:
                    if s.screen() == 'draft': s.press('Digit1')
                    time.sleep(0.3); continue
                if s.screen() != 'play': ensure_play(s, 5)
                key = (b['attack'], tuple(sorted(set(b['tg']))))
                if b['attack'] != last_atk or (b['tg'] and key not in seen):
                    last_atk = b['attack']
                    if key not in seen or seen[key] < 2:
                        seen[key] = seen.get(key, 0) + 1
                        p = shot(s, 'ig_%s_p%d' % (b['attack'] or 'idle', b['phase']))
                        pr = s.js(PROJ_JS, [[b['x'], 0, b['z']], [b['x'], b['Th'] * 1.2, b['z']]])
                        crop(p, pr[0][0], (pr[0][1] + pr[1][1]) / 2, abs(pr[1][1] - pr[0][1]) * 1.6 + 60, 'boss', 1)
                        log('IG', json.dumps(b))
                # keep a mid-range stance, walk around it (real keys)
                dx, dz = b['x'] - b['Tx'], b['z'] - b['Tz']; d = math.hypot(dx, dz) or 1
                want = 3.0 * b['Th']; rad = (d - want) / want
                s.hold(world_to_keys(-dz / d + rad * dx / d, dx / d + rad * dz / d) or {'KeyW'})
                k += 1
                if k % 40 == 0: s.cheat('heal')
                el = time.time() - t0
                if el > 65 and b['hp'] > 0.6: s.cheat('gateHp', 0.55); log('state: boss hp -> 0.55 (phase 2 look)')
                if el > 130 and b['hp'] > 0.3: s.cheat('gateHp', 0.25); log('state: boss hp -> 0.25 (phase 3 look)')
                time.sleep(0.1)
            s.release_all()
            log('IG tells seen', json.dumps({'%s|%s' % (a, ','.join(t)): v for (a, t), v in seen.items()}))
    except Exception:
        import traceback; log('ERROR', traceback.format_exc()[-1200:])
    d = s.diagnostics(); log('diag', {k: len(v or []) for k, v in d.items()})
