import argparse, os, sys, time, json
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, set_rank
sys.path.insert(0, HERE)
from lashstrip import PLACE_JS
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--tag', default='lf_live'); ap.add_argument('--angle', default='vulkan')
args = ap.parse_args()
common.FLAGS[:] = [f if not f.startswith('--use-angle=') else '--use-angle=' + args.angle for f in common.FLAGS]
WAIT = r"""async () => { const B=window.__BT__; const seen=new Set(B.events(400).map(e=>JSON.stringify(e)));
 const raf=()=>new Promise(r=>requestAnimationFrame(()=>r())); const t0=performance.now();
 while(performance.now()-t0<8000){ await raf(); for(const e of B.events(60)) if(e.type==='titanAttack'&&e.attack==='vineLash'&&!seen.has(JSON.stringify(e))) return e; } return null; }"""
outdir = os.path.join(HERE, 'shots'); os.makedirs(outdir, exist_ok=True)
with Session(args, 'live') as s:
    s.goto(build_url(args.base, dev=1)); s.wait_bt(90); time.sleep(3)
    s.js("async () => { await window.__BT__.newRun({titan:'briarwick', biome:'grideast', seed:7, skipSlate:true}); }")
    ensure_play(s, 20); s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    ok, r = set_rank(s, 0, settle_s=1.5); ensure_play(s, 10); s.cheat('killAll')
    s.hold(['KeyS']); time.sleep(1.2); s.cheat('spawn', 'android', 11); time.sleep(0.15)
    print(s.js(PLACE_JS, [8, 3]))
    ev = s.js(WAIT)
    print('lash event', ev)
    for i in range(4):
        p = os.path.join(outdir, '%s_S1_%d.png' % (args.tag, i)); s.screenshot(p); print(p)
    print('version', s.js('() => window.__BT__.version'))
json.dump(ev, open(os.path.join(outdir, args.tag + '_ev.json'), 'w'))
