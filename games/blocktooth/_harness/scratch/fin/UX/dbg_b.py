import os, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
from common import Session, add_common_args, build_url, ensure_play
args = add_common_args(argparse.ArgumentParser()).parse_args(['--base', 'http://localhost:5402/', '--no-serve'])
with Session(args, 'uxb') as s:
    s.goto(build_url(args.base, autostart=1, dev=1, titan='briarwick', biome='grideast', seed=7, noslate=1)); s.wait_bt(90); s.wait_screen(('slate','play','draft'), 90); ensure_play(s, 20)
    s.cheat('god', True); s.cheat('noSpawns', True); time.sleep(1)
    s.js("() => { window.__UXA__ = []; const f = document.querySelector('.bt-lvflash'); const o = new MutationObserver(() => {}); window.__UXF__ = f; }")
    for how in ('level', 'xp'):
        lv = s.state().get('level')
        if how == 'level': print('cheat.level', s.cheat('level', lv + 1))
        else: print('cheat.xp', s.cheat('xp', 400))
        for i in range(8):
            time.sleep(0.1)
            r = s.js("() => { const f = document.querySelector('.bt-lvflash'); return [getComputedStyle(f).opacity, f.getAnimations().length, window.__BT__.state().screen, window.__BT__.state().level]; }")
            print(how, i, r)
        ensure_play(s, 8); time.sleep(1.5)
