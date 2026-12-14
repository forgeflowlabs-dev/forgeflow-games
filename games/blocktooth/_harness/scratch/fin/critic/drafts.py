# SCRATCH (critic): long draft run by KEY to the overflow draft. cheat.xp only fills the bar (state); every pick is a Digit key.
# pick rule (a player chasing a full build): UPGRADE of an owned card first, then SHARES, then NEW, then ONE-OFF; overflow: press 1..3 rotating
import json, os, re, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, xp_to_next, owned_total
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=vulkan', '--disable-gpu-vsync']
SRC = open(os.path.join(HERE, 'crit.py'), encoding='utf-8').read()
def grab(name):
    m = re.search(name + r' = r"""(.*?)"""', SRC, re.S); return m.group(1)
DRAFT_JS, OVERLAP_JS = grab('DRAFT_JS'), grab('OVERLAP_JS')
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--titan', default='molo'); ap.add_argument('--biome', default='grideast'); ap.add_argument('--max', type=int, default=70)
args = ap.parse_args(['--base', 'http://localhost:5403/', '--no-serve'] + sys.argv[1:])
OUT = os.path.join(HERE, 'drafts_' + args.titan); os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a); print(s, flush=True); LOG.write(s + '\n'); LOG.flush()
with Session(args, 'critic_drafts') as s:
    s.goto(build_url(args.base, dev=1, quality=0, autostart=1, titan=args.titan, biome=args.biome, seed=77, noslate=1), timeout_s=180)
    assert s.wait_bt(240); s.wait_screen(('slate', 'play', 'draft'), 240); ensure_play(s, 30)
    s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    n = 0; overflow = 0; rot = 0; maxlv = {}
    while n < args.max and overflow < 2:
        scr = s.screen()
        if scr != 'draft':
            if scr != 'play': ensure_play(s, 5) if scr in ('pause', 'slate') else time.sleep(0.4); continue
            st = s.state() or {}
            s.cheat('xp', max(1.0, xp_to_next(int(st.get('level') or 1)) - float(st.get('xp') or 0) + 0.5)); time.sleep(0.7); continue
        time.sleep(0.9)
        d = s.safe_js(DRAFT_JS, default=None)
        if not d: time.sleep(0.3); continue
        n += 1; st = s.state() or {}; owned = st.get('owned') or {}
        isov = any(('NOTHING NEW' in (x or '').upper()) or ('OVERFLOW' in (x or '').upper()) for x in (d.get('title'), d.get('kicker'), d.get('slots'), d.get('head'))) or all('OFF THE RECORD' in (c.get('slot') or '') for c in d['cards'])
        best, pick = -1, 0
        for i, c in enumerate(d['cards']):
            sl = (c.get('slot') or '').upper(); oid = (d.get('offer') or [None] * 3)[i] if d.get('offer') and i < len(d['offer']) else None
            sc = 60 + owned.get(oid, 0) if 'UPGRADE' in sl else 40 if 'SHARES' in sl else 30 if 'NEW' in sl else 10 if 'ONE-OFF' in sl else 5
            if sc > best: best, pick = sc, i
        tag = 'draft%02d' % n
        if isov:
            overflow += 1; pick = rot % 3; rot += 1; tag = 'overflow%02d' % n
        want_shot = isov or n in (1, 8, 9, 10) or 'FULL' in (d.get('slots') or '') and not os.path.exists(os.path.join(OUT, 'first_full.png'))
        if want_shot:
            p = os.path.join(OUT, '%s.png' % tag); s.screenshot(p)
            if 'FULL' in (d.get('slots') or '') and not os.path.exists(os.path.join(OUT, 'first_full.png')): s.screenshot(os.path.join(OUT, 'first_full.png'))
        ov = s.safe_js(OVERLAP_JS, '.bt-draft', default=None) if want_shot else None
        hp0 = st.get('hp'); mhp0 = st.get('maxHp')
        s.press('Digit%d' % (pick + 1)); time.sleep(0.9)
        st2 = s.state() or {}
        for c in d['cards']:
            m = re.search(r'LV (\d+) → (\d+)', c.get('slot') or '')
            if m: maxlv[c['name']] = max(maxlv.get(c['name'], 0), int(m.group(2)) if c is d['cards'][pick] else 0)
        log('%s lv %s %s | %s | %s -> key %d | owned %d->%d | hp %s/%s -> %s/%s | xp %s | uproar? | overlaps %s' % (tag, st.get('level'), d.get('slots'), d.get('title'), [(c['name'], c['slot'], c['stacks'], (c.get('desc') or '')[:70]) for c in d['cards']], pick + 1,
            owned_total(owned), owned_total(st2.get('owned')), hp0, mhp0, st2.get('hp'), st2.get('maxHp'), st2.get('xp'), (ov or {}).get('nOverlaps')))
    log('END drafts %d overflow %d owned %s maxlv-picked %s' % (n, overflow, json.dumps((s.state() or {}).get('owned')), json.dumps({k: v for k, v in maxlv.items() if v})))
    s.screenshot(os.path.join(OUT, 'hud_end.png'))
    ov = s.safe_js(OVERLAP_JS, None, default=None); log('HUD overlap', json.dumps(ov)[:1500])
