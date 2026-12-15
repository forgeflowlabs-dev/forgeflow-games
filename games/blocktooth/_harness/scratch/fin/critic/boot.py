# critic: boot the real title with swiftshader, menus by key, measure fps + sim speed
import os, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, menus_to_slate, dismiss_slate
ANG = os.environ.get('ANG', 'swiftshader')
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=' + ANG, '--disable-gpu-vsync', '--enable-unsafe-swiftshader']
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--titan', default='molo'); ap.add_argument('--biome', default='grideast')
args = ap.parse_args(['--base', 'http://localhost:5403/', '--no-serve'] + sys.argv[1:])
OUT = os.path.join(HERE, 'boot_' + ANG + str(args.quality)); os.makedirs(OUT, exist_ok=True)
t0 = time.time()
with Session(args, 'critic') as s:
    s.goto(build_url(args.base, dev=1, **({'quality': args.quality} if args.quality is not None else {})), timeout_s=180)
    print('goto %.1fs' % (time.time() - t0), flush=True)
    ok = s.wait_bt(240); print('bt', ok, '%.1fs' % (time.time() - t0), flush=True)
    ok, d = menus_to_slate(s, args.titan, args.biome, log=print, snap=lambda n: s.screenshot(os.path.join(OUT, n + '.png')), timeout_s=240)
    print('menus', ok, d, '%.1fs' % (time.time() - t0), flush=True)
    s.screenshot(os.path.join(OUT, 'slate.png'))
    print(dismiss_slate(s, 60), flush=True)
    for k in range(4):
        a = s.state(); f0 = s.frames(); w0 = time.time(); time.sleep(5); b = s.state(); f1 = s.frames()
        print('rAF %.1f fps; sim t %.2f -> %.2f over %.1f s wall; game fps %s renderScale %s' % ((f1 - f0) / (time.time() - w0), a['t'] or 0, b['t'] or 0, time.time() - w0, b['fps'], b['renderScale']), flush=True)
    s.screenshot(os.path.join(OUT, 'play.png'))
    d = s.diagnostics(); print('diag', {k: len(v or []) for k, v in d.items()}, (d['consoleErrors'] + d['pageErrors'] + d['shader'])[:5])
