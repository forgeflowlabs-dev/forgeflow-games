import argparse, os, sys, time, json, base64
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, set_rank
sys.path.insert(0, HERE)
from lashstrip import PLACE_JS, CAPTURE_JS
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--tag', default='lf_live'); ap.add_argument('--angle', default='vulkan')
args = ap.parse_args()
common.FLAGS[:] = [f if not f.startswith('--use-angle=') else '--use-angle=' + args.angle for f in common.FLAGS]
SHIM = r"""() => { window.__SHOTS__ = {}; const of = window.fetch.bind(window);
 window.fetch = (u, o) => { if (typeof u === 'string' && u.startsWith('/__shot/')) { window.__SHOTS__[decodeURIComponent(u.slice(8))] = o.body; return Promise.resolve(new Response(JSON.stringify({ok:true, path:u.slice(8)}), {status:200, headers:{'Content-Type':'application/json'}})); } return of(u, o); }; }"""
outdir = os.path.join(HERE, 'shots'); os.makedirs(outdir, exist_ok=True)
with Session(args, 'live') as s:
    s.goto(build_url(args.base, dev=1)); s.wait_bt(90); time.sleep(3)
    s.js(SHIM)
    s.js("async () => { await window.__BT__.newRun({titan:'briarwick', biome:'grideast', seed:7, skipSlate:true}); }")
    ensure_play(s, 20); s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    ok, r = set_rank(s, 0, settle_s=1.5); ensure_play(s, 10); s.cheat('killAll')
    s.hold(['KeyS']); time.sleep(1.2); s.cheat('spawn', 'android', 11); time.sleep(0.15)
    print(s.js(PLACE_JS, [8, 3]))
    cap = s.js(CAPTURE_JS, [args.tag, 6])
    print('ev', cap['ev'], [o.get('ms') for o in cap['out']])
    shots = s.js("() => window.__SHOTS__")
    for k, v in shots.items():
        b = v.split(',', 1)[1]
        open(os.path.join(outdir, k + '.png'), 'wb').write(base64.b64decode(b)); print('saved', k)
