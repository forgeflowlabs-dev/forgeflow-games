# SCRATCH (UX lane, never committed): real-Chrome checks for the UX leftovers on OUR dev server (:5402).
#   A  draft: BANISH on an OWNED card is refused (state untouched, reason stamp shown); BANISH on an unowned card works
#   B  LEVEL UP stamp vs the HUD titan nameplate (as shipped, and with the proposed styles.css patch injected)
#   C  burst words vs HUD panels (fx HUD-rect avoidance): word-frames overlapping a HUD panel
#   D  camera trauma during a POP-UP PARK cascade (per-link micro-shake capped at link 8)
# usage: python ux_chrome.py [A,B,C,D]
import json, math, os, sys, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import argparse
from common import Session, add_common_args, build_url, ensure_play, xp_to_next  # noqa: E402

OUT = os.path.join(HERE, 'chrome')
os.makedirs(OUT, exist_ok=True)
ap = add_common_args(argparse.ArgumentParser())
ap.add_argument('parts', nargs='?', default='A,B,C,D')
args = ap.parse_args(['--base', 'http://localhost:5402/', '--no-serve'] + sys.argv[1:])
PARTS = args.parts.split(',')
LOG = []
def log(*a):
    s = ' '.join(str(x) for x in a); print(s, flush=True); LOG.append(s)

def start(sess, titan, biome, seed):
    sess.goto(build_url(args.base, autostart=1, dev=1, titan=titan, biome=biome, seed=seed, noslate=1))
    assert sess.wait_bt(90), '__BT__ never appeared'
    ok, scr = sess.wait_screen(('slate', 'play', 'draft'), 90)
    ok, scr = ensure_play(sess, 20)
    log('  run', titan, biome, seed, '->', scr)
    return ok

DRAFT_JS = r"""() => { const W = window.__BT__.world; const U = W.upgrades; const cards = [...document.querySelectorAll('.bt-draft .bt-dossier')];
  return { offer: (U.offer || []).slice(), owned: (U.offer || []).map((id) => (U.owned[id] || 0) > 0), banishLeft: U.banishLeft,
    banished: (U.banished || []).length, tally: W.tally.banishes,
    sel: cards.findIndex((c) => c.classList.contains('is-sel')),
    notes: cards.map((c) => { const n = c.querySelector('.bt3-refusenote'); return n ? { text: n.textContent, show: n.classList.contains('show'), op: getComputedStyle(n).opacity } : null; }),
    corners: cards.map((c) => { const b = c.querySelector('.bt2-corner.b'); return b ? { cls: b.className, title: b.title } : null; }) }; }"""

def part_A(sess):
    log('== A  BANISH on an owned card')
    start(sess, 'molo', 'grideast', 5402)
    sess.cheat('god', True); sess.cheat('noSpawns', True)
    refused = worked = False
    picks = 0
    deadline = time.time() + 180
    while time.time() < deadline and not (refused and worked) and picks < 60:
        if sess.screen() != 'draft':
            ensure_play(sess, 6); sess.cheat('xp', 3000); time.sleep(0.6); continue
        time.sleep(0.9)                                       # deal-in + DRAFT_V2.banishArmS
        d = sess.js(DRAFT_JS)
        idx_own = next((i for i, o in enumerate(d['owned']) if o and not d['offer'][i].startswith('ovf_')), -1)
        idx_new = next((i for i, o in enumerate(d['owned']) if not o and not d['offer'][i].startswith('ovf_')), -1)
        if not refused and idx_own >= 0 and d['banishLeft'] > 0:
            for _ in range(idx_own): sess.press('ArrowRight'); time.sleep(0.12)
            before = sess.js(DRAFT_JS)
            sess.press('KeyX'); time.sleep(0.35)
            after = sess.js(DRAFT_JS)
            sess.screenshot(os.path.join(OUT, 'A1_banish_owned_refused.png'))
            ok = (after['offer'] == before['offer'] and after['banishLeft'] == before['banishLeft'] and after['banished'] == before['banished']
                  and after['tally'] == before['tally'] and sess.screen() == 'draft' and after['notes'][idx_own] and after['notes'][idx_own]['show'])
            log('  owned card %s in slot %d, sel %d: X -> offer %s banishLeft %s->%s banished %s->%s tally %s->%s note %s corner %s  => %s' % (
                d['offer'][idx_own], idx_own, before['sel'], after['offer'] == before['offer'], before['banishLeft'], after['banishLeft'],
                before['banished'], after['banished'], before['tally'], after['tally'], after['notes'][idx_own], after['corners'][idx_own], 'PASS' if ok else 'FAIL'))
            # the stamp goes away again
            time.sleep(2.0)
            n2 = sess.js(DRAFT_JS)['notes'][idx_own]
            log('  after 2.35 s the stamp shows=%s' % (n2 and n2['show']))
            refused = True
            continue
        if not worked and refused and idx_new >= 0 and d['banishLeft'] > 0:
            # select the unowned card (from wherever the selection is) and banish it with X
            cur = d['sel'] if d['sel'] >= 0 else 0
            for _ in range((idx_new - cur) % len(d['offer'])): sess.press('ArrowRight'); time.sleep(0.12)
            before = sess.js(DRAFT_JS)
            sess.press('KeyX'); time.sleep(1.2)
            after = sess.js(DRAFT_JS)
            ok = after['banishLeft'] == before['banishLeft'] - 1 and after['offer'] != before['offer'] and before['offer'][idx_new] not in after['offer']
            log('  unowned card %s (slot %d): X -> banishLeft %s->%s offer %s -> %s  => %s' % (before['offer'][idx_new], idx_new, before['banishLeft'],
                after['banishLeft'], before['offer'], after['offer'], 'PASS' if ok else 'FAIL'))
            sess.screenshot(os.path.join(OUT, 'A2_banish_unowned_ok.png'))
            worked = True
            continue
        sess.press('Digit1'); picks += 1; time.sleep(0.5)
    log('  A done: refused-case seen=%s, unowned-case seen=%s, picks=%d' % (refused, worked, picks))

LVL_CSS = ".bt-lvflash { top: auto !important; bottom: 100% !important; }"
def part_B(sess):
    log('== B  LEVEL UP stamp vs the titan nameplate')
    start(sess, 'briarwick', 'grideast', 7)
    sess.cheat('god', True); sess.cheat('noSpawns', True)
    for tag, css in (('B1_levelup_asis', None), ('B2_levelup_patched', LVL_CSS)):
        if css: sess.js("(c) => { const s = document.createElement('style'); s.dataset.ux = 'lvflash'; s.textContent = c; document.head.appendChild(s); }", css)
        ensure_play(sess, 8)
        st = sess.state() or {}
        lv = st.get('level') or 1
        sess.cheat('xp', max(1.0, xp_to_next(int(lv)) - float(st.get('xp') or 0) + 0.5))   # one real level-up (opens a draft)
        time.sleep(0.25)
        # the draft layer covers the HUD while the stamp plays: hide it for this capture only (view-only, no input)
        sess.js("() => { const s = document.createElement('style'); s.dataset.ux = 'hidedraft'; s.textContent = '.bt-draft { visibility: hidden !important; }'; document.head.appendChild(s); }")
        r = sess.js("""() => { const f = document.querySelector('.bt-lvflash'), n = document.querySelector('.bt-status-name'), h = document.querySelector('.bt-status-head');
          const a = f.getBoundingClientRect(), b = n.getBoundingClientRect(), c = h.getBoundingClientRect();
          const ov = (p, q) => Math.max(0, Math.min(p.right, q.right) - Math.max(p.left, q.left)) * Math.max(0, Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top));
          return { op: getComputedStyle(f).opacity, flash: [a.left, a.top, a.right, a.bottom].map(Math.round), name: [b.left, b.top, b.right, b.bottom].map(Math.round),
            head: [c.left, c.top, c.right, c.bottom].map(Math.round), ovName: Math.round(ov(a, b)), ovHead: Math.round(ov(a, c)) }; }""")
        sess.screenshot(os.path.join(OUT, tag + '.png'))
        sess.js("() => { document.querySelectorAll('style[data-ux=hidedraft]').forEach((s) => s.remove()); }")
        log('  %s: level %s -> %s; stamp opacity %s rect %s; nameplate %s; overlap with name %s px2, with header row %s px2' % (
            tag, lv, (sess.state() or {}).get('level'), r['op'], r['flash'], r['name'], r['ovName'], r['ovHead']))
        time.sleep(1.4)
    sess.js("() => { document.querySelectorAll('style[data-ux=lvflash]').forEach((s) => s.remove()); }")

WORDS_JS = r"""() => { const core = window.__BT__.debugCore; if (!core) return null; let m = null;
  core.scene.traverse((o) => { if (o.name === 'fx:words') m = o; });
  if (!m) return { err: 'no fx:words' };
  const cam = core.camera, cv = core.renderer.domElement.getBoundingClientRect();
  const P = m.geometry.getAttribute('aPos').array, S = m.geometry.getAttribute('aSize').array, n = m.geometry.instanceCount;
  const sel = '.bt-hud > *, .bt-v2hud > *, .bt-v2track > .bt-trk, .bt-bossbar > *';
  const hud = [...document.querySelectorAll(sel)].map((e) => [e.className.split(' ')[0], e.getBoundingClientRect()])
    .filter(([, r]) => r.width > 0 && r.height > 0 && r.width * r.height < 0.35 * cv.width * cv.height);
  const V = new cam.position.constructor();
  const out = [];
  const pxPerM = (y) => { return null; };
  for (let i = 0; i < n; i++) {
    V.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); const d = V.distanceTo(cam.position); V.project(cam);
    const hPx = S[i * 3 + 1] / (2 * d * Math.tan(cam.fov * Math.PI / 360)) * cv.height, wPx = S[i * 3] / S[i * 3 + 1] * hPx;
    const cx = cv.left + (V.x + 1) / 2 * cv.width, cy = cv.top + (1 - V.y) / 2 * cv.height;
    const r = { left: cx - wPx / 2, right: cx + wPx / 2, top: cy - hPx / 2, bottom: cy + hPx / 2 };
    let hit = null, area = 0;
    for (const [nm, q] of hud) { const a = Math.max(0, Math.min(r.right, q.right) - Math.max(r.left, q.left)) * Math.max(0, Math.min(r.bottom, q.bottom) - Math.max(r.top, q.top)); if (a > area) { area = a; hit = nm; } }
    out.push({ hit, frac: area / Math.max(1, wPx * hPx) });
  }
  return { n, words: out, hud: hud.map(([nm]) => nm) }; }"""

def part_C(sess):
    log('== C  burst words vs HUD panels')
    tot = over = over25 = 0
    hits = {}
    for titan, biome, seed in (('molo', 'grideast', 11), ('hearthback', 'whitestacks', 12), ('briarwick', 'lockwater', 13)):
        start(sess, titan, biome, seed)
        sess.cheat('god', True)
        sess.cheat('level', 12)
        t_end = time.time() + 30
        keys = [{'KeyW'}, {'KeyD'}, {'KeyS'}, {'KeyA'}]
        k = 0
        while time.time() < t_end:
            if sess.screen() != 'play':
                sess.release_all(); ensure_play(sess, 6); continue
            if int(time.time() * 2) % 6 == 0:
                sess.cheat('spawn', 'android', 6)
            sess.hold(keys[(k // 25) % 4] | ({'Space'} if k % 15 == 0 else set())); k += 1
            r = sess.js(WORDS_JS)
            if r and r.get('words') is not None:
                for wd in r['words']:
                    tot += 1
                    if wd['frac'] > 0.02: over += 1; hits[wd['hit']] = hits.get(wd['hit'], 0) + 1
                    if wd['frac'] > 0.25: over25 += 1
            time.sleep(0.1)
        sess.release_all()
        sess.screenshot(os.path.join(OUT, 'C_%s.png' % titan))
    log('  word-frames sampled %d; overlapping a HUD panel > 2%% of the word: %d (%.1f %%), > 25%%: %d; by panel %s' % (
        tot, over, 100.0 * over / max(1, tot), over25, json.dumps(hits)))

PODS_JS = r"""async ([n, rMin, rMax]) => {
  const m = await import('/src/combat/hazards.ts'); const W = window.__BT__.world; const T = W.titan, H = T.height;
  for (const h of W.hazards) if (h.alive && h.owner === 'titan' && h.kind === 'bloom') h.alive = false;
  for (let i = 0; i < n; i++) { const a = T.heading + Math.PI * 2 * i / n, d = (rMin + (rMax - rMin) * ((i * 7) % n) / n) * H;
    m.spawnHazard(W, { owner: 'titan', kind: 'bloom', shape: { k: 'circle', x: T.x + Math.sin(a) * d, z: T.z + Math.cos(a) * d, r: Math.max(0.3, 0.3 * H) },
      life: 9, dps: 0, data: { pod: 1, ripe: 1, fuse: -1, link: 0, src: 3, h: H, vol: 0 } }); }
  W.titan.abilityCd = 0; return n; }"""
SAMPLE_JS = r"""(ms) => new Promise((res) => { const cam = window.__BTCAM__, W = window.__BT__; const out = []; const t0 = performance.now();
  const step = () => { const w = W.world; out.push({ t: Math.round(performance.now() - t0), tr: +(cam.trauma || 0).toFixed(4), chain: (w.titan.kit.chain || 0) });
    if (performance.now() - t0 < ms) requestAnimationFrame(step); else res(out); }; requestAnimationFrame(step); })"""

WRAP_JS = r"""() => { const cam = window.__BTCAM__; if (cam.__ux) { cam.__ux.frames = []; return 'reset'; }
  const log = { frames: [] }; cam.__ux = log;
  const origRead = cam.readEvents.bind(cam), origShake = cam.shake.bind(cam);
  let cur = null;
  cam.shake = (a) => { if (cur) cur.add += a; return origShake(a); };
  cam.readEvents = (w, ev, H) => { cur = { t: Math.round(performance.now()), add: 0, lo: 0, hi: 0, seed: 0, other: [] };
    for (const e of ev) { if (e.type === 'bloomBurst') { if (e.link <= 8) cur.lo++; else cur.hi++; }
      else if (e.type === 'explosion' && e.kind === 'seed') cur.seed++;
      else if (!['footstep'].includes(e.type)) cur.other.push(e.type); }
    const r = origRead(w, ev, H); if (cur.add > 0 || cur.lo || cur.hi || cur.seed) log.frames.push(cur); cur = null; return r; };
  return 'wrapped'; }"""

def part_D(sess):
    log('== D  camera trauma through a POP-UP PARK cascade (camera.readEvents / shake wrapped: per-frame trauma added)')
    start(sess, 'briarwick', 'grideast', 21)
    sess.cheat('god', True); sess.cheat('noSpawns', True)
    for trial in range(3):
        sess.cheat('killAll')
        ensure_play(sess, 8)
        time.sleep(1.0)
        n = sess.js(PODS_JS, [22, 1.0, 2.2 + 1.2 * trial])
        time.sleep(2.3)                                        # the planted pods ripen (2 s)
        sess.js(WRAP_JS)
        sess.page.evaluate("() => { window.__BT__.world.titan.abilityCd = 0; }")
        sess.press('Space')
        time.sleep(3.0)
        fr = sess.js("() => window.__BTCAM__.__ux.frames")
        lo = sum(f['lo'] for f in fr); hi = sum(f['hi'] for f in fr); seed = sum(f['seed'] for f in fr)
        tot = sum(f['add'] for f in fr)
        bad = [f for f in fr if f['add'] > 0.04 * f['lo'] + 0.121 * (1 if 'ability' in f['other'] else 0) + (0.3 if [o for o in f['other'] if o not in ('ability', 'bloomSpawn', 'rooted', 'enemyKilled', 'titanHeal', 'hazardSpawn')] else 0) + 1e-6]
        only_hi = [f for f in fr if f['hi'] > 0 and f['lo'] == 0 and not f['other']]
        log('  trial %d: %d pods planted; bursts link<=8: %d, link>8: %d; seed explosions %d; trauma added in total %.3f over %d frames; '
            'frames with ONLY link>8 bursts: %d, their trauma %.3f; frames over the per-link budget: %d %s' % (
            trial, n, lo, hi, seed, tot, len(fr), len(only_hi), sum(f['add'] for f in only_hi), len(bad), [(f['add'], f['lo'], f['other'][:4]) for f in bad[:3]]))
        json.dump(fr, open(os.path.join(OUT, 'D_trial%d.json' % trial), 'w'))

with Session(args, 'ux') as sess:
    for p in PARTS:
        try:
            {'A': part_A, 'B': part_B, 'C': part_C, 'D': part_D}[p](sess)
        except Exception as e:
            log('  PART %s ERROR: %s' % (p, str(e).splitlines()[0][:300]))
    d = sess.diagnostics()
    log('diagnostics: console errors %d, shader %d, page errors %d, window errors %d, failed requests %d' % (len(d['consoleErrors']), len(d['shader']), len(d['pageErrors']), len(d['windowErrors'] or []), len(d['failedRequests'])))
    for k in ('consoleErrors', 'pageErrors', 'shader'):
        for x in (d.get(k) or [])[:8]: log('   ', k, str(x)[:200])
open(os.path.join(OUT, 'log_%s.txt' % args.parts.replace(',', '')), 'w').write('\n'.join(LOG))
