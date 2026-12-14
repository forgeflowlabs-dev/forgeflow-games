# SCRATCH (critic): BRIARWICK look + feel at Size I with REAL keys (walk into foes, Space = POP-UP PARK). ?quality=2, zoom by '=' key.
# cheats: god only (state). Audio: a read-only wrapper logs the oscillator frequencies the game sets (pitch of the pod pops).
import json, math, os, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, world_to_keys
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=vulkan', '--disable-gpu-vsync']
import re
SRC = open(os.path.join(HERE, 'crit.py'), encoding='utf-8').read()
def grab(name): return re.search(name + r' = r"""(.*?)"""', SRC, re.S).group(1)
SNAP_JS, PROJ_JS, CR_INIT, EV_DRAIN = grab('SNAP_JS'), grab('PROJ_JS'), grab('CR_INIT'), '() => { const E = window.__CR_EV__; if (!E) return []; const l = E.list; E.list = []; return l; }'
COIL_JS = r"""() => { let n = -1, xs = []; window.__BT__.debugCore.scene.traverse((o) => { if (o.name === 'foe:rootCoils') { n = o.visible ? o.count : 0; const m = o.instanceMatrix.array; for (let i = 0; i < n; i += 3) xs.push([+m[i * 16 + 12].toFixed(1), +m[i * 16 + 14].toFixed(1)]); } });
  const W = window.__H_W__(); return [n, +W.t.toFixed(2), xs]; }"""
EV_PEEK = "() => { const E = window.__CR_EV__; return E ? E.list.filter((e) => e.type === 'rootSnap' || e.type === 'rooted').slice(-20) : []; }"
AUDIO_INIT = r"""(() => { const A = window.__AUD__ = []; const P = (window.AudioParam || {}).prototype; if (!P) return;
  const o1 = P.setValueAtTime; P.setValueAtTime = function (v, t) { try { if (this.__f) A.push([performance.now(), this.__ty, v]); } catch (_) {} return o1.call(this, v, t); };
  const C = (window.BaseAudioContext || window.AudioContext).prototype; const oc = C.createOscillator;
  C.createOscillator = function () { const n = oc.call(this); try { n.frequency.__f = 1; Object.defineProperty(n.frequency, '__ty', { get: () => n.type }); } catch (_) {} return n; };
  const ofs = Object.getOwnPropertyDescriptor(OscillatorNode.prototype, 'frequency'); })();"""
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--secs', type=int, default=150); ap.add_argument('--lv', type=int, default=0)
args = ap.parse_args(['--base', 'http://localhost:5404/', '--no-serve'] + sys.argv[1:])
OUT = os.path.join(HERE, 'cr', 'briar_snap2' + ('_lv%d' % args.lv if args.lv else '')); os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a); print(s, flush=True); LOG.write(s + '\n'); LOG.flush()
n = [0]
def shot(s, tag, clip=None):
    n[0] += 1; p = os.path.join(OUT, '%03d_%s.%s' % (n[0], tag, 'jpg' if clip else 'png'))
    if clip: s.page.screenshot(path=p, clip=clip, type='jpeg', quality=85, timeout=10000)
    else: s.screenshot(p)
    return p
def crop(p, cx, cy, half, tag, sc=3):
    from PIL import Image
    im = Image.open(p); half = int(max(30, half)); b = (max(0, int(cx - half)), max(0, int(cy - half)), min(im.width, int(cx + half)), min(im.height, int(cy + half)))
    if b[2] - b[0] < 20 or b[3] - b[1] < 20: return None
    c = im.crop(b).resize(((b[2] - b[0]) * sc, (b[3] - b[1]) * sc)); q = p[:-4] + '_crop_' + tag + '.png'; c.save(q); return q
with Session(args, 'critic_briar') as s:
    s.page.add_init_script(CR_INIT); s.page.add_init_script(AUDIO_INIT)
    s.goto(build_url(args.base, dev=1, quality=2, autostart=1, titan='briarwick', biome='whitestacks', seed=91, noslate=1), timeout_s=180)
    assert s.wait_bt(240); s.wait_screen(('slate', 'play', 'draft'), 240); ensure_play(s, 30)
    s.cheat('god', True)
    if args.lv:
        s.cheat('gatesOpen', 2); s.cheat('level', args.lv); time.sleep(3); ensure_play(s, 20)
    for _ in range(6): s.press('Equal'); time.sleep(0.15)
    got = {}; presses = 0; t0 = time.time(); lash = []; fires = []; last_space = 0
    while time.time() - t0 < args.secs and presses < 4:
        scr = s.screen()
        if scr == 'draft': s.release_all(); time.sleep(0.8); s.press('Digit1'); time.sleep(0.6); continue
        if scr != 'play': ensure_play(s, 5); continue
        sn = s.js(SNAP_JS); T = sn['T']; ev = s.js(EV_DRAIN) or []
        for e in ev:
            if e.get('type') == 'titanAttack' and e.get('attack') == 'vineLash': lash.append((e.get('_t'), round(e.get('r'), 2), e.get('hits'), round(T['h'], 2)))
            if e.get('type') == 'enemyFire' and e.get('kind') in ('android', 'squad'): fires.append((e.get('_t'), round(math.hypot(e['x'] - e['tx'], e['z'] - e['tz']), 2)))
        # pods: first unripe + first ripe near the titan -> crops
        for want in ('unripe', 'ripe'):
            if want in got: continue
            cand = [p for p in sn['pods'] if (p[2] < 0.5 if want == 'unripe' else p[2] >= 1) and math.hypot(p[0] - T['x'], p[1] - T['z']) < 6 * T['h']]
            if cand:
                p = shot(s, 'pod_' + want); pr = s.js(PROJ_JS, [[cand[0][0], 0.2, cand[0][1]], [T['x'], 0, T['z']], [T['x'] + T['h'], 0, T['z']]])
                q = crop(p, pr[0][0], pr[0][1], max(30, abs(pr[2][0] - pr[1][0]) * 1.0), want, 4)
                if q: got[want] = q; log('pod', want, cand[0], os.path.basename(q))
        # walk at the nearest foe (a player closes on the shooters)
        en = sn['en']
        if en:
            e = min(en, key=lambda e: math.hypot(e[1] - T['x'], e[2] - T['z'])); d = math.hypot(e[1] - T['x'], e[2] - T['z'])
            if d > 2.0 * T['h']: s.hold(world_to_keys(e[1] - T['x'], e[2] - T['z']) or {'KeyW'})
            else: s.hold(world_to_keys(-(e[2] - T['z']), e[1] - T['x']) or {'KeyW'})   # circle it
        if args.lv and int(time.time()) % 7 == 0 and len(en) < 25: s.cheat('spawn', 'buggy', 3); s.cheat('spawn', 'apc', 2)
        near = sum(1 for e in en if math.hypot(e[1] - T['x'], e[2] - T['z']) < 5 * T['h'])
        if sn['podsR'] >= 4 and near >= 3 and (T['cd'] or 0) <= 0 and time.time() - last_space > 3:
            s.release_all(); s.js(EV_DRAIN); s.js("() => { window.__AUD__.length = 0; }")
            pr = s.js(PROJ_JS, [[T['x'], 0, T['z']], [T['x'] + 12 * T['h'], 0, T['z']]]); rad = abs(pr[1][0] - pr[0][0])
            clip = {'x': max(0, pr[0][0] - 330), 'y': max(0, pr[0][1] - 230), 'width': 660, 'height': 460}
            podsR = sn['podsR']; t_press = time.time(); s.press('Space', 40); presses += 1; last_space = time.time()
            frames = []; coil_trace = []; snap_shot = None
            while time.time() - t_press < 1.6:
                cc = s.js(COIL_JS)
                evs = s.js(EV_PEEK) or []
                sn_ev = [e for e in evs if e.get('type') == 'rootSnap']
                coil_trace.append(cc)
                if sn_ev and snap_shot is None:
                    e0 = sn_ev[0]; p = shot(s, 'snap%d' % presses)
                    pr = s.js(PROJ_JS, [[e0['x'], e0.get('y', 0) + 0.3, e0['z']], [e0['x'] + 3, 0, e0['z']]])
                    q = crop(p, pr[0][0], pr[0][1], max(45, abs(pr[1][0] - pr[0][0]) * 1.2), 'snap', 4) if pr else None
                    snap_shot = (os.path.basename(p), os.path.basename(q) if q else None, round(time.time() - t_press, 2), cc)
                elif len(frames) < 3:
                    frames.append(os.path.basename(shot(s, 'popup%d' % presses, clip)))
                time.sleep(0.03)
            log('   coil [instances, sim t, loop-0 xz] over 1.6 s after the press:', coil_trace[:40], '| first snap shot:', snap_shot)
            log('   rootSnap events:', [(round(e.get('_t') or 0, 2), round(e['x'], 1), round(e['z'], 1), round(e.get('y', -9), 2), round(e.get('h', -9), 2)) for e in (s.js(EV_PEEK) or []) if e.get('type') == 'rootSnap'])
            time.sleep(0.3); ev = s.js(EV_DRAIN) or []
            bursts = [(round(e['_t'], 2), e.get('link'), e.get('ripe')) for e in ev if e.get('type') == 'bloomBurst']
            rooted = [e for e in ev if e.get('type') == 'rooted']
            snaps = [e for e in ev if e.get('type') == 'rootSnap']
            aud = s.js("() => window.__AUD__.slice(0, 400)") or []
            tri = [round(a[2]) for a in aud if a[1] == 'triangle']
            log('POP-UP #%d podsR %d near %d: bursts %d links %s span %.2fs; rooted %d; rootSnap %d; triangle freqs (pok, = 672*2^(link/12)*size) %s; frames %d (%s..%s)' % (
                presses, podsR, near, len(bursts), [b[1] for b in bursts], (bursts[-1][0] - bursts[0][0]) if bursts else 0, len(rooted), len(snaps), tri[:30], len(frames), frames[0] if frames else '', frames[-1] if frames else ''))
            if rooted:
                sn2 = s.js(SNAP_JS); ids = {e['id'] for e in rooted}; foes = [e for e in sn2['en'] if e[5] in ids]
                if foes:
                    p = shot(s, 'rooted%d' % presses); pr = s.js(PROJ_JS, [[foes[0][1], 0.3, foes[0][2]], [sn2['T']['x'], 0, sn2['T']['z']], [sn2['T']['x'] + sn2['T']['h'], 0, sn2['T']['z']]])
                    crop(p, pr[0][0], pr[0][1], max(35, abs(pr[2][0] - pr[1][0]) * 1.0), 'coil', 4); log('rooted foe crop', os.path.basename(p), foes[0])
        time.sleep(0.08)
    s.release_all()
    ld = [l for l in lash if l[3] <= 1.35]
    log('lash at H<=1.35 (LV1): n=%d r=%s hits=%d over %s s; shooter fire dist (t<40 s): %s' % (len(ld), sorted(set(l[1] for l in ld)), sum(l[2] or 0 for l in ld),
        (ld[-1][0] - ld[0][0]) if len(ld) > 1 else None, sorted(f[1] for f in fires if (f[0] or 0) < 40)[::5]))
    log('lash all: n=%d first %s last %s' % (len(lash), lash[:3], lash[-3:]))
