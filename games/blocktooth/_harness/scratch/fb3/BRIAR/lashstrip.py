#!/usr/bin/env python
"""fb3 BRIAR lane: BURR LASH frame strips in real Chrome (dev cheats; a camera, not a playtest).

    python _harness/scratch/fb3/BRIAR/lashstrip.py --base http://localhost:5605/ [--sizes 0,2] [--headless]

Per Size: a fresh BRIARWICK run (GRID-EAST), god + no spawns, Size set by cheat.rank, real W held so the titan walks;
a fan of foes is placed AHEAD (2-4 H, +-35 deg) plus 3 foes behind/beside. Real time (fx ignores frozen events): the
page waits for the wind-up (kit.lashWind >= 0) and shoots it, then for the next `vine` event and shoots the frames after
it (each shot = one rendered frame through __BT__.shot). Also logs every cast in a 12 s window: angle vs heading, foes hit.
Shots are moved to _harness/scratch/fb3/BRIAR/shots/.
"""
import argparse, json, os, shutil, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common  # noqa: E402
from common import Session, add_common_args, build_url, ensure_play, set_rank, ROOT, SHOTS  # noqa: E402

PLACE_JS = r"""
([nAhead, nBack]) => {
  const W = window.__BT__.world, T = W.titan, H = T.height;
  const alive = W.enemies.filter((e) => e.alive);
  let k = 0;
  for (const e of alive) {
    let a, d;
    if (k < nAhead) { a = T.heading + (-35 + 70 * (k / Math.max(1, nAhead - 1))) * Math.PI / 180; d = Math.max(T.radius + 2, H * (2.0 + 1.6 * ((k * 7) % 5) / 4)); }
    else if (k < nAhead + nBack) { a = T.heading + Math.PI * (0.55 + 0.45 * (k - nAhead) / Math.max(1, nBack)); d = H * 2.2; }
    else { e.alive = false; e.hp = 0; continue; }
    e.x = T.x + Math.sin(a) * d; e.z = T.z + Math.cos(a) * d; e.px = e.x; e.pz = e.z;
    k++;
  }
  return { placed: k, H, heading: T.heading };
}
"""

CAPTURE_JS = r"""
async ([tag, nAfter]) => {
  const B = window.__BT__, W = B.world, T = W.titan;
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  const out = [];
  // 1) wait for the wind-up
  let t0 = performance.now();
  while (!(T.kit.lashWind >= 0) && performance.now() - t0 < 6000) await raf();
  if (T.kit.lashWind >= 0) {
    await raf();
    const p = await B.shot(tag + '_0wind');
    out.push({ shot: p, kit: { lashWind: T.kit.lashWind, lashDir: T.kit.lashDir, lashSide: T.kit.lashSide }, heading: T.heading });
  }
  // 2) wait for the crack (a new vineLash titanAttack in the event ring)
  const seen = new Set(B.events(400).map((e) => JSON.stringify(e)));
  t0 = performance.now();
  let ev = null;
  while (!ev && performance.now() - t0 < 6000) {
    await raf();
    for (const e of B.events(60)) if (e.type === 'titanAttack' && e.attack === 'vineLash' && !seen.has(JSON.stringify(e))) { ev = e; break; }
  }
  const tc = performance.now();
  for (let i = 0; i < nAfter; i++) {
    const p = await B.shot(tag + '_' + (i + 1) + 'crack');
    out.push({ shot: p, ms: Math.round(performance.now() - tc) });
    await raf(); await raf();
  }
  return { ev, out, heading: T.heading, hp: T.hp };
}
"""

LOG_JS = r"""
async ([secs]) => {
  const B = window.__BT__, W = B.world, T = W.titan;
  const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
  const casts = []; const seen = new Set(B.events(400).map((e) => JSON.stringify(e)));
  const t0 = performance.now();
  while (performance.now() - t0 < secs * 1000) {
    await raf();
    for (const e of B.events(80)) {
      const k = JSON.stringify(e); if (seen.has(k)) continue; seen.add(k);
      if (e.type === 'titanAttack' && e.attack === 'vineLash') {
        let off = e.dir - T.heading; while (off > Math.PI) off -= 2 * Math.PI; while (off < -Math.PI) off += 2 * Math.PI;
        casts.push({ t: +W.t.toFixed(2), dirDeg: +(e.dir * 180 / Math.PI).toFixed(1), offHeadingDeg: +(off * 180 / Math.PI).toFixed(1), hits: e.hits, side: T.kit.lashSide });
      }
    }
  }
  return casts;
}
"""


def main():
    ap = add_common_args(argparse.ArgumentParser())
    ap.add_argument('--sizes', default='0,2')
    ap.add_argument('--after', type=int, default=6)
    ap.add_argument('--tag', default='fb3briar')
    ap.add_argument('--angle', default='vulkan')
    ap.add_argument('--key', default='KeyS')
    args = ap.parse_args()
    common.FLAGS[:] = [f if not f.startswith('--use-angle=') else '--use-angle=' + args.angle for f in common.FLAGS]
    print('flags', common.FLAGS)
    outdir = os.path.join(HERE, 'shots')
    os.makedirs(outdir, exist_ok=True)
    rep = {}
    with Session(args, 'fb3briar') as s:
        s.goto(build_url(args.base, dev=1))
        s.wait_bt(90)
        time.sleep(3)
        print('perf', s.js('() => window.__BT__.perf()'))
        for si in [int(x) for x in args.sizes.split(',')]:
            tag = '%s_S%d' % (args.tag, si + 1)
            s.js("async () => { await window.__BT__.newRun({titan: 'briarwick', biome: 'grideast', seed: 7, skipSlate: true}); }")
            ensure_play(s, 20)
            s.cheat('god', True)
            s.cheat('noSpawns', True)
            s.cheat('killAll')
            ok, r = set_rank(s, si, settle_s=1.5)
            ensure_play(s, 10)
            s.cheat('killAll')
            s.hold([args.key])
            time.sleep(1.2)
            s.cheat('spawn', 'android', 11)
            time.sleep(0.15)
            pl = s.js(PLACE_JS, [8, 3])
            print('perf', s.js('() => window.__BT__.perf()'))
            cap = s.js(CAPTURE_JS, [tag, args.after])
            s.cheat('spawn', 'android', 11)
            time.sleep(0.15)
            s.js(PLACE_JS, [8, 3])
            casts = s.js(LOG_JS, [6])
            s.cheat('noSpawns', False)
            crowd = s.js(LOG_JS, [14])
            s.cheat('noSpawns', True)
            s.hold([])
            for o in cap['out']:
                src = o['shot']
                if src and os.path.exists(src):
                    dst = os.path.join(outdir, os.path.basename(src))
                    shutil.move(src, dst)
                    o['shot'] = dst
            rep[tag] = {'rankOk': ok, 'rank': r, 'place': pl, 'capture': cap, 'casts': casts, 'crowd': crowd}
            print(json.dumps(rep[tag], indent=1)[:4000])
        print('page errors:', s.page_errors[:5])
        print('console errors:', [c for c in s.console if c[0] in ('error', 'warning')][:10])
    with open(os.path.join(outdir, args.tag + '_report.json'), 'w', encoding='utf8') as f:
        json.dump(rep, f, indent=1)


if __name__ == '__main__':
    main()
