# SCRATCH (CFIX): does a building that is being CHEWED (floor breaks, pancake) still ghost when it hides the titan's core?
# VOLT-KITE at Size V on WHITE STACKS (?dev=1: god / gates / level / noSpawns / killAll only set state). The titan is placed
# (test-only position write) so a tall silo ('cylinder' archetype) stands between the camera and its chest; FORK-ARC then
# chews the silo (no foes -> arcs hit buildings). Samples: silo floors, ghost-batch instances of that archetype, shots.
import json, math, os, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, world_to_keys
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=vulkan', '--disable-gpu-vsync']
ap = add_common_args(argparse.ArgumentParser()); ap.add_argument('--titan', default='voltkite'); ap.add_argument('--biome', default='whitestacks')
ap.add_argument('--lv', type=int, default=35); ap.add_argument('--gates', type=int, default=4); ap.add_argument('--tag', default='v'); ap.add_argument('--push', type=int, default=1)
args = ap.parse_args(['--base', 'http://localhost:5404/', '--no-serve'] + sys.argv[1:])
OUT = os.path.join(HERE, 'cr', 'occl_' + args.tag); os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a); print(s, flush=True); LOG.write(s + '\n'); LOG.flush()
n = [0]
def shot(s, tag):
    n[0] += 1; p = os.path.join(OUT, '%03d_%s.png' % (n[0], tag)); s.screenshot(p); return p

PICK_JS = r"""() => { const W = window.__H_W__(); const T = W.titan; const cam = window.__BT__.debugCore.camera.position;
  let fx = cam.x - T.x, fz = cam.z - T.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const c = []; for (const b of W.city.buildings) { if (b.collapsed || b.alive <= 2) continue; if (b.shape !== 'cylinder' && b.shape !== 'chimney') continue;
    const h = b.alive * b.floorH; const d = Math.hypot(b.x - T.x, b.z - T.z); if (d > 900) continue; c.push({ id: b.id, arch: b.arch, shape: b.shape, x: b.x, z: b.z, w: b.w, d: b.d, h, alive: b.alive, dist: d }); }
  c.sort((a, b) => b.h - a.h); return { fx, fz, H: T.height, R: T.radius, rank: T.rank, list: c.slice(0, 8) }; }"""
PLACE_JS = r"""(a) => { const T = window.__H_W__().titan; T.x = a.x; T.z = a.z; T.px = a.x; T.pz = a.z; if ('vx' in T) { T.vx = 0; T.vz = 0; } return [T.x, T.z]; }"""
SAMPLE_JS = r"""(a) => { const W = window.__H_W__(); const b = W.city.buildings[a.id]; const T = W.titan; const core = window.__BT__.debugCore; const sc = core.scene;
  // this silo's instances in the ghost vs solid batches of its archetype (matched by instance translation x/z)
  let ghost = 0, solid = 0; sc.traverse((o) => { if (!o.isInstancedMesh || !o.visible || !o.name || !o.name.startsWith('city:' + a.arch + ':')) return;
    const m = o.instanceMatrix.array; let k = 0; for (let i = 0; i < o.count; i++) if (Math.abs(m[i * 16 + 12] - b.x) < 0.5 && Math.abs(m[i * 16 + 14] - b.z) < 0.5) k++;
    if (o.name.endsWith(':ghost')) ghost += k; else solid += k; });
  // does the camera -> chest / head / crown segment (cityview CORE_SIGHT points) cut the silo box?
  const cam = core.camera.position; let fx = cam.x - T.x, fz = cam.z - T.z; const fl = Math.hypot(fx, fz) || 1; fx /= fl; fz /= fl;
  const H = Math.max(0.5, T.height), r = Math.max(0.3, T.radius);
  const pts = [[T.x + fx * r, H * 0.55, T.z + fz * r], [T.x + fx * r * 0.5, H * 0.92, T.z + fz * r * 0.5], [T.x + fx * r * 0.3, H * 1.04, T.z + fz * r * 0.3]];
  const top = (b.alive + 0.3) * b.floorH, x0 = b.x - b.w / 2, x1 = b.x + b.w / 2, z0 = b.z - b.d / 2, z1 = b.z + b.d / 2;
  const seg = (p) => { let t0 = 0, t1 = 1; const o = [cam.x, cam.y, cam.z], d = [p[0] - cam.x, p[1] - cam.y, p[2] - cam.z], lo = [x0, 0, z0], hi = [x1, top, z1];
    for (let i = 0; i < 3; i++) { if (Math.abs(d[i]) < 1e-9) { if (o[i] < lo[i] || o[i] > hi[i]) return false; continue; }
      let a1 = (lo[i] - o[i]) / d[i], a2 = (hi[i] - o[i]) / d[i]; if (a1 > a2) { const q = a1; a1 = a2; a2 = q; } t0 = Math.max(t0, a1); t1 = Math.min(t1, a2); if (t0 > t1) return false; } return true; };
  const coreHit = pts.some(seg);
  return { t: +W.t.toFixed(2), alive: b.alive, collapsed: b.collapsed, ghostInst: ghost, solidInst: solid, coreHit, tx: +T.x.toFixed(1), tz: +T.z.toFixed(1), H: +T.height.toFixed(1) }; }"""
PROJ_JS = r"""(pts) => { const c = window.__BT__.debugCore; const cam = c.camera; const r = c.renderer.domElement.getBoundingClientRect(); const V = new cam.position.constructor();
  return pts.map((p) => { V.set(p[0], p[1], p[2]); V.project(cam); return [r.left + (V.x + 1) / 2 * r.width, r.top + (1 - V.y) / 2 * r.height]; }); }"""

with Session(args, 'cfix_occl') as s:
    s.goto(build_url(args.base, dev=1, quality=2, autostart=1, titan=args.titan, biome=args.biome, seed=77, noslate=1), timeout_s=180)
    assert s.wait_bt(240); s.wait_screen(('slate', 'play', 'draft'), 240); ensure_play(s, 30)
    s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('gatesOpen', args.gates); s.cheat('level', args.lv); s.cheat('killAll')
    time.sleep(5); ensure_play(s, 20); s.cheat('killAll'); time.sleep(1.5)
    P = s.js(PICK_JS); log('titan H %.1f R %.1f rank %s; cam dir %.2f %.2f; tall silos %s' % (P['H'], P['R'], P['rank'], P['fx'], P['fz'], json.dumps(P['list'][:4])))
    results = []
    for k, b in enumerate(P['list'][:3]):
        # titan BEHIND the silo as seen from the camera: silo centre - camDir * (silo half-width + titan radius + 0.35 H)
        off = max(b['w'], b['d']) / 2 + P['R'] + 0.35 * P['H']
        tx, tz = b['x'] - P['fx'] * off, b['z'] - P['fz'] * off
        s.js(PLACE_JS, {'x': tx, 'z': tz}); time.sleep(0.8)
        samples = []; shots = []
        if args.push: s.hold(world_to_keys(P['fx'], P['fz']) or {'KeyS'})   # walk INTO the silo, toward the camera: contact chews it
        t0 = time.time()
        while time.time() - t0 < 10:
            sm = s.js(SAMPLE_JS, {'id': b['id'], 'arch': b['arch']}); samples.append(sm)
            if len(shots) < 8 and (len(samples) % 4 == 1):
                shots.append(os.path.basename(shot(s, 'silo%d_%02d' % (k, len(samples)))))
            if sm['collapsed']: break
            time.sleep(0.1)
        s.release_all()
        broke = samples[0]['alive'] - samples[-1]['alive']
        # a sample is CHEWED when the silo lost a floor within the previous 1.4 s of sim time (PANCAKE_SOLID_S = 1.5)
        brk = [samples[i]['t'] for i in range(1, len(samples)) if samples[i]['alive'] < samples[i - 1]['alive']]
        chewed = [sm for sm in samples if any(0 <= sm['t'] - tb <= 1.4 for tb in brk) and not sm['collapsed']]
        chewed_n = len(chewed); ghost_while_chewed = sum(1 for sm in chewed if sm['ghostInst'] > 0)
        ch_core = [sm for sm in chewed if sm['coreHit']]
        json.dump(samples, open(os.path.join(OUT, 'samples_%d.json' % k), 'w'))
        r = {'silo': b['id'], 'arch': b['arch'], 'h': round(b['h'], 1), 'floors_broken': broke, 'samples': len(samples),
             'chewed_samples': chewed_n, 'of_them_ghosted': ghost_while_chewed, 'chewed_and_core_hidden': len(ch_core), 'of_those_ghosted': sum(1 for sm in ch_core if sm['ghostInst'] > 0), 'chewed_not_core_solid': sum(1 for sm in chewed if not sm['coreHit'] and sm['ghostInst'] == 0 and sm['solidInst'] > 0), 'first': samples[0], 'last': samples[-1], 'shots': shots}
        log('SILO', json.dumps(r)); results.append(r)
    json.dump(results, open(os.path.join(OUT, 'result.json'), 'w'), indent=1)
