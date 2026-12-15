# SCRATCH (lane VIEW, 2026-09-30): real-Chrome checks for the VIEW polish items. One phase per run (one Chrome at a time).
#   draft    (b) every molo-legal card (+ the critic's DOGGY BAG / EMERGENCY EXIT PLAN / ARTERIAL BYPASS triple) rendered in a
#                real draft; per card: photo state + text-vs-photo overlap + text past the body (independent JS measure)
#   overflow (e)+(f) slots full + nothing to deepen: level-ups auto-file (no draft screen), HUD stamp, heal/uproar effect;
#                the SLOTS badge on a mixed offer; the ability bar at SLOTS 8/8 (no empty trailing box)
#   ig       (c)+(d) IRON GULLY at WHITE STACKS: DOUBLE STAMP dash-through ring, PLOUGH RUN lane start, AUGER BLAST plume
#   briar    (a) BRIARWICK Size I: POP-UP coils / rootSnap visible >= 0.8 s (per-frame in-page sampler), lash reach
# Cheats only SET UP state (dev state: owned stacks, HP, an offer + a pending draft); every pick / level-up / Space is real.
import json, math, os, re, sys, time, argparse
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.abspath(os.path.join(HERE, '..', '..', '..')))
import common
from common import Session, add_common_args, build_url, ensure_play, xp_to_next, world_to_keys

ap = add_common_args(argparse.ArgumentParser())
ap.add_argument('phase', choices=('draft', 'overflow', 'ig', 'briar', 'coilab'))
ap.add_argument('--angle', default='')
ap.add_argument('--tag', default='')
args = ap.parse_args(['--base', 'http://localhost:5502/', '--no-serve'] + sys.argv[1:])
if args.angle:
    common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=' + args.angle]
OUT = os.path.join(HERE, 'chrome', args.phase + (('_' + args.tag) if args.tag else ''))
os.makedirs(OUT, exist_ok=True)
LOG = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
RES = {}
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a)
    print(s, flush=True); LOG.write(s + '\n'); LOG.flush()
NSHOT = [0]
def shot(s, tag, clip=None):
    NSHOT[0] += 1
    p = os.path.join(OUT, '%03d_%s.png' % (NSHOT[0], tag))
    if clip: s.page.screenshot(path=p, clip=clip, timeout=60000)
    else: s.screenshot(p, timeout_s=60)
    return p

EV_INIT = r"""(() => { if (window.__VW_EV__) return;
  const KEEP = new Set(['rootSnap','rooted','bloomBurst','titanAttack','enemyFire','levelUp','telegraphStart','telegraphFire','bossAttack','bossPhase','titanHeal']);
  const E = window.__VW_EV__ = { list: [], last: [] };
  setInterval(() => { const B = window.__BT__; if (!B || typeof B.events !== 'function') return; let arr; try { arr = B.events(400) || []; } catch (e) { return; }
    const S = arr.map((x) => { try { return JSON.stringify(x); } catch (_) { return ''; } }); const old = E.last; let k = 0;
    if (old.length && S.length) { for (let j = 0; j < old.length; j++) { if (old[j] !== S[0]) continue; const n = old.length - j; if (n > S.length) continue;
      let ok = true; for (let q = 1; q < n; q++) if (old[j + q] !== S[q]) { ok = false; break; } if (ok) { k = n; break; } } }
    const W = B.world; const t = W ? W.t : null;
    for (let i = k; i < arr.length; i++) { const e = arr[i]; if (e && KEEP.has(e.type)) E.list.push(Object.assign({ _t: t, _ms: performance.now() }, e)); }
    if (E.list.length > 20000) E.list.splice(0, 5000); E.last = S; }, 40); })();"""
EV_DRAIN = "() => { const E = window.__VW_EV__; if (!E) return []; const l = E.list; E.list = []; return l; }"

def start(s, titan, biome, seed, quality=0):
    s.page.add_init_script(EV_INIT)
    s.goto(build_url(args.base, dev=1, quality=quality, autostart=1, titan=titan, biome=biome, seed=seed, noslate=1), timeout_s=300)
    if not s.wait_bt(300): raise SystemExit('NOT RUN (environment): __BT__ never appeared')
    ok, scr = s.wait_screen(('slate', 'play', 'draft'), 300)
    if not ok: raise SystemExit('NOT RUN (environment): no play screen (%s)' % scr)
    ensure_play(s, 60)
    adv = s.frames_advancing(10)
    log('run up: %s/%s seed %d screen %s frames %s' % (titan, biome, seed, s.screen(), adv))

def pick_until_play(s, limit=12):
    for _ in range(limit):
        if s.screen() != 'draft': return True
        s.press('Digit1'); time.sleep(1.2)
    return s.screen() != 'draft'

# ─────────────────────────────── (b) draft card layout ───────────────────────────────
CARD_MEASURE = r"""() => { const out = [];
  for (const c of document.querySelectorAll('.bt-draft .bt-dossier')) {
    const body = c.querySelector('.bt-dossier-body'), desc = c.querySelector('.bt-dossier-desc'), emb = c.querySelector('.bt-dossier-emblem');
    const clip = emb && emb.querySelector('.bt-dossier-clip');
    const st = body.classList.contains('emb-off') ? 'off' : body.classList.contains('emb-mini') ? 'mini' : 'full';
    const shown = emb && getComputedStyle(emb).display !== 'none';
    const b = body.getBoundingClientRect(); let E = shown ? emb.getBoundingClientRect() : null;
    if (E && clip) { const k = clip.getBoundingClientRect(); E = { left: Math.min(E.left, k.left), right: Math.max(E.right, k.right), top: Math.min(E.top, k.top), bottom: E.bottom }; }
    const tn = [...desc.childNodes].filter((n) => n.nodeType === 3); let area = 0, past = 0, lines = 0, maxBottom = 0;
    for (const t of tn) { const rg = document.createRange(); rg.selectNodeContents(t);
      for (const r of rg.getClientRects()) { if (r.width < 1) continue; lines++; maxBottom = Math.max(maxBottom, r.bottom);
        if (r.bottom > b.bottom + 1) past++;
        if (E) { const w = Math.min(r.right, E.right) - Math.max(r.left, E.left), h = Math.min(r.bottom, E.bottom) - Math.max(r.top, E.top); if (w > 0 && h > 0) area += w * h; } } }
    const name = (c.querySelector('.bt-dossier-name') || {}).textContent || '';
    const tags = c.querySelector('.bt-dossier-tags'); const tg = tags ? tags.getBoundingClientRect() : null;
    out.push({ id: c.dataset.card, name, st, overlapPx: Math.round(area), linesPastBody: past, lines, textBottom: Math.round(maxBottom), bodyBottom: Math.round(b.bottom), tagsTop: tg ? Math.round(tg.top) : null,
      desc: (desc.textContent || '').length });
  } return out; }"""
SET_OFFER = r"""async (ids) => { const W = window.__BT__.world; const U = W.upgrades; U.offer = ids.slice(); U.pendingDrafts = Math.max(1, U.pendingDrafts); return true; }"""
CARD_LIST = r"""async (titan) => { const u = await import('/src/data/upgrades.ts');
  return u.UPGRADES.filter((d) => !d.perk && (!d.titan || d.titan === titan)).map((d) => [d.id, d.desc.length]); }"""

def phase_draft(s):
    start(s, 'molo', 'grideast', 404)
    s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    cards = s.js(CARD_LIST, 'molo')
    ids = [c[0] for c in sorted(cards, key=lambda c: -c[1])]
    first = ['doggy_bag', 'emergency_exit_plan', 'evo_arterial_bypass']
    rest = [i for i in ids if i not in first]
    triples = [first] + [rest[i:i + 3] for i in range(0, len(rest), 3)]
    log('cards legal for molo: %d -> %d drafts' % (len(ids), len(triples)))
    allm = []; bad = []
    for n, tri in enumerate(triples):
        if len(tri) < 3: tri = tri + [x for x in first if x not in tri][:3 - len(tri)]
        if not pick_until_play(s): log('stuck in a draft'); break
        ensure_play(s, 20)
        s.js(SET_OFFER, tri)
        ok, scr = s.wait_screen(('draft',), 90)
        if not ok: log('draft %d did not open (%s)' % (n, scr)); continue
        time.sleep(1.4)                     # the deal-in animation settles
        m = s.js(CARD_MEASURE)
        got = [c['id'] for c in m]
        if got != tri: log('offer mismatch', tri, got)
        allm += m
        for c in m:
            if c['overlapPx'] > 0 or c['linesPastBody'] > 0: bad.append(c)
        if n == 0 or any(c['overlapPx'] > 0 or c['linesPastBody'] > 0 for c in m) or any(c['st'] != 'full' for c in m) and n < 12:
            p = shot(s, 'draft%02d' % n)
            log('shot', os.path.basename(p), [(c['name'], c['st'], c['overlapPx'], c['linesPastBody']) for c in m])
        s.press('Digit1'); time.sleep(1.0)
    st = {}
    for c in allm: st[c['st']] = st.get(c['st'], 0) + 1
    log('RESULT draft layout: cards measured %d; photo state %s; cards with text over the photo %d; cards with text past the body %d' % (
        len(allm), json.dumps(st), sum(1 for c in allm if c['overlapPx'] > 0), sum(1 for c in allm if c['linesPastBody'] > 0)))
    for c in allm:
        if c['st'] != 'full' or c['overlapPx'] > 0 or c['linesPastBody'] > 0: log('  ', json.dumps(c))
    RES['draft'] = {'n': len(allm), 'states': st, 'bad': bad}

# ─────────────────────────────── (e)+(f) overflow ───────────────────────────────
FILL_JS = r"""async () => { const u = await import('/src/data/upgrades.ts'); const d = await import('/src/upgrades/draft.ts');
  const W = window.__BT__.world; const U = W.upgrades;
  const inRecipe = new Set(); for (const e of u.UPGRADES) if (e.evo) { inRecipe.add(e.evo.base); inRecipe.add(e.evo.with); }
  const picks = u.UPGRADES.filter((x) => !x.perk && !x.evo && !x.titan && !inRecipe.has(x.id) && !d.isOneOff(x)).slice(0, 8).map((x) => x.id);
  for (const id of picks) { const def = u.UPGRADE_BY_ID[id]; U.owned[id] = def.maxStacks; if (!U.order.includes(id)) U.order.push(id); }
  return { picks, used: d.slotsUsed(W), full: d.slotsFull(W), cap: d.SLOT_CAP }; }"""
WATCH_JS = r"""() => { const V = window.__VW_OV__ = { screens: [], draftShown: 0, toasts: [] };
  new MutationObserver(() => V.screens.push(document.body.dataset.screen)).observe(document.body, { attributes: true, attributeFilter: ['data-screen'] });
  const L = document.querySelector('.bt-draft');
  new MutationObserver(() => { if (!L.classList.contains('bt-hidden')) V.draftShown++; }).observe(L, { attributes: true, attributeFilter: ['class'] });
  const T = document.querySelector('.bt-v2toasts');
  if (T) new MutationObserver(() => { for (const n of T.querySelectorAll('.bt-toast:not(.off)')) { const s = n.textContent; if (!V.toasts.includes(s)) V.toasts.push(s); } }).observe(T, { subtree: true, childList: true, characterData: true, attributes: true });
  return !!L; }"""
OV_STATE = r"""() => { const W = window.__BT__.world, T = W.titan, U = W.upgrades; const V = window.__VW_OV__;
  return { lv: T.level, hp: Math.round(T.hp), maxHp: Math.round(T.maxHp), shield: Math.round(U.shield), ult: W.ult ? +(W.ult.charge.toFixed(1)) : null, ready: W.ult ? W.ult.ready : null,
    pend: U.pendingDrafts, offer: U.offer, screen: document.body.dataset.screen, draftShown: V.draftShown, screens: V.screens.slice(-12), toasts: V.toasts.slice(-6) }; }"""
BAR_JS = r"""() => { const bar = document.querySelector('.bt-abar'); if (!bar) return null; const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).display !== 'none'; };
  const sl = [...bar.querySelectorAll('.bt-slot')]; const r = bar.getBoundingClientRect(); const tag = bar.querySelector('.bt-abar-slots');
  return { cap: bar.classList.contains('cap'), filled: sl.filter((e) => !e.classList.contains('empty') && vis(e)).length, emptyVisible: sl.filter((e) => e.classList.contains('empty') && vis(e)).length,
    tag: tag ? tag.textContent : null, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] }; }"""
HEAD_JS = r"""() => { const q = (s) => { const e = document.querySelector(s); return e ? { t: e.textContent, hidden: e.classList.contains('bt-hidden') || getComputedStyle(e).display === 'none' } : null; };
  return { title: q('.bt-draft-title'), kicker: q('.bt-draft-kicker'), slots: q('.bt3-draft-slots'), cards: [...document.querySelectorAll('.bt-draft .bt-dossier')].map((e) => e.dataset.card) }; }"""

def level_up(s, n=1):
    st = s.state() or {}
    need = 0.0; lv = int(st.get('level') or 1); xp = float(st.get('xp') or 0)
    for k in range(n): need += xp_to_next(lv + k)
    s.cheat('xp', max(1.0, need - xp + 0.5))

def phase_overflow(s):
    start(s, 'molo', 'grideast', 505)
    s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    f = s.js(FILL_JS); log('dev state: 8 cards at max stacks', json.dumps(f))
    time.sleep(1.5)
    s.js(WATCH_JS)
    b = s.js(BAR_JS); log('(f) ability bar at slots full:', json.dumps(b))
    RES['bar'] = b
    if b:
        x, y, w, h = b['rect']; p = shot(s, 'bar_slots_full', {'x': max(0, x - 60), 'y': max(0, y - 60), 'width': min(1280 - max(0, x - 60), w + 200), 'height': min(720 - max(0, y - 60), h + 90)})
        log('shot', os.path.basename(p)); shot(s, 'hud_slots_full')
    # case A: hurt -> SICK DAY
    s.js("() => { const T = window.__BT__.world.titan; T.hp = Math.round(T.maxHp * 0.5); }")
    a0 = s.js(OV_STATE); level_up(s, 1)
    t0 = time.time(); a1 = a0
    while time.time() - t0 < 20:
        a1 = s.js(OV_STATE)
        if a1['lv'] > a0['lv'] and a1['pend'] == 0 and a1['toasts']: break
        time.sleep(0.15)
    p = shot(s, 'autofile_hurt'); log('(e) hurt: before', json.dumps(a0)); log('(e) hurt: after ', json.dumps(a1), os.path.basename(p))
    time.sleep(3.2)
    # case B: full HP, UPROAR not ready -> HOT TIP
    s.js("() => { const W = window.__BT__.world; W.titan.hp = W.titan.maxHp; if (W.ult) { W.ult.charge = 0; W.ult.ready = false; } }")
    b0 = s.js(OV_STATE); level_up(s, 1)
    t0 = time.time(); b1 = b0
    while time.time() - t0 < 20:
        b1 = s.js(OV_STATE)
        if b1['lv'] > b0['lv'] and b1['pend'] == 0 and len(b1['toasts']) > len(b0['toasts']): break
        time.sleep(0.15)
    p = shot(s, 'autofile_full_hp'); log('(e) full HP: before', json.dumps(b0)); log('(e) full HP: after ', json.dumps(b1), os.path.basename(p))
    time.sleep(3.2)
    # case C: three level-ups at once
    c0 = s.js(OV_STATE); level_up(s, 3); time.sleep(6)
    c1 = s.js(OV_STATE); log('(e) x3 level-ups: before', json.dumps(c0)); log('(e) x3 level-ups: after ', json.dumps(c1))
    RES['overflow'] = {'hurt': [a0, a1], 'full': [b0, b1], 'x3': [c0, c1]}
    # header: a mixed offer with an UPGRADE on the table, then one with no upgrade
    first = f['picks'][0]
    s.js("(id) => { const W = window.__BT__.world; W.upgrades.owned[id] -= 1; }", first)
    s.js(SET_OFFER, [first, 'ovf_hot_tip', 'ovf_hard_hat'])
    ok, _ = s.wait_screen(('draft',), 60); time.sleep(1.4)
    h1 = s.js(HEAD_JS); p = shot(s, 'header_upgrade_offered'); log('(e) header, upgrade offered:', json.dumps(h1), os.path.basename(p))
    s.press('Digit2'); time.sleep(1.5); pick_until_play(s)
    s.js(SET_OFFER, ['evo_arterial_bypass', 'ovf_hot_tip', 'ovf_hard_hat'])
    ok, _ = s.wait_screen(('draft',), 60); time.sleep(1.4)
    h2 = s.js(HEAD_JS); p = shot(s, 'header_no_upgrade'); log('(e) header, no upgrade offered:', json.dumps(h2), os.path.basename(p))
    s.press('Digit2'); time.sleep(1.5); pick_until_play(s)
    RES['header'] = [h1, h2]
    log('screens seen (data-screen) during the auto-files:', json.dumps((s.js(OV_STATE) or {}).get('screens')))

# ─────────────────────────────── (c)+(d) IRON GULLY ───────────────────────────────
TG_JS = r"""() => { const W = window.__BT__.world; if (!W || !W.boss) return null; const b = W.boss;
  return { id: b.id, phase: b.phase, attack: b.attack, x: +b.x.toFixed(1), z: +b.z.toFixed(1), h: +b.heading.toFixed(3), alive: b.alive,
    tg: W.telegraphs.filter((g) => g.alive && g.owner === 'boss').map((g) => ({ tag: g.tag, style: g.style, t: +g.t.toFixed(2), wu: +g.windup.toFixed(2), fired: g.fired, s: g.shape })) }; }"""
PROJ_JS = r"""(pts) => { const C = window.__BT__.debugCore; if (!C || !C.camera) return null; const cam = C.camera; const el = C.renderer ? C.renderer.domElement : document.querySelector('canvas');
  const r = el.getBoundingClientRect(); return pts.map((p) => { const v = { x: p[0], y: p[1], z: p[2] }; const V = new cam.position.constructor(v.x, v.y, v.z); V.project(cam);
  return [r.left + (V.x + 1) / 2 * r.width, r.top + (1 - V.y) / 2 * r.height]; }); }"""
PLUME_JS = r"""() => { let o = null; window.__BT__.debugCore.scene.traverse((x) => { if (x.name === 'gu:augerPlume') o = x; }); if (!o) return null;
  const m = o.children[0].material; return { visible: o.visible, op: +m.opacity.toFixed(2), pos: o.position.toArray().map((v) => +v.toFixed(1)), sc: o.scale.toArray().map((v) => +v.toFixed(1)) }; }"""

def phase_ig(s):
    start(s, 'molo', 'whitestacks', 606, quality=1)
    s.cheat('god', True); s.cheat('noSpawns', True); s.cheat('killAll')
    s.cheat('gatesOpen', 3); time.sleep(1)
    ok, v = s.cheat('rank', 3); log('rank IV:', ok, v); time.sleep(4); pick_until_play(s); ensure_play(s, 30)
    ok, v = s.cheat('bossSpawn', 'irongully'); log('bossSpawn irongully:', ok, v)
    want = {'pawSlamInner': 0, 'ridgeCharge': 0, 'coneBreath': 0, 'coneBreathFired': 0}
    t0 = time.time(); phase_set = False; lastlog = 0
    while time.time() - t0 < 900 and not all(want.values()):
        scr = s.screen()
        if scr == 'draft': pick_until_play(s); continue
        if scr != 'play': ensure_play(s, 10); continue
        g = s.js(TG_JS)
        if not g: time.sleep(0.3); continue
        if time.time() - lastlog > 20: lastlog = time.time(); log('boss', g['id'], 'P%s' % g['phase'], g['attack'], [(x['tag'], x['t'], x['fired']) for x in g['tg']], 'got', want)
        if not phase_set and want['pawSlamInner'] and want['coneBreath'] and want['coneBreathFired']:
            ok, v = s.cheat('gateHp', 0.6); log('boss HP -> 0.6 (P2 for PLOUGH RUN):', ok, v); phase_set = True
        if not phase_set and time.time() - t0 > 300:
            ok, v = s.cheat('gateHp', 0.6); log('boss HP -> 0.6 (timeout, P2):', ok, v); phase_set = True
        # keep the titan close to the rig (DOUBLE STAMP only reaches the near fight)
        stt = s.state() or {}
        tx, tz = stt.get('x'), stt.get('z')
        if tx is not None:
            dx, dz = g['x'] - tx, g['z'] - tz; d = math.hypot(dx, dz)
            s.hold(world_to_keys(dx, dz) if d > 70 else set())
        for x in g['tg']:
            key = None
            if x['tag'] == 'pawSlamInner' and not want['pawSlamInner'] and x['t'] > 0.25 * x['wu']: key = 'pawSlamInner'
            elif x['tag'] == 'ridgeCharge' and not want['ridgeCharge'] and x['t'] > 0.3 * x['wu']: key = 'ridgeCharge'
            elif x['tag'] == 'coneBreath' and not x['fired'] and not want['coneBreath'] and x['t'] > 0.5 * x['wu']: key = 'coneBreath'
            elif x['tag'] == 'coneBreath' and x['fired'] and not want['coneBreathFired']: key = 'coneBreathFired'
            if not key: continue
            s.release_all(); s.bt_call('freeze', True); time.sleep(1.5)
            g2 = s.js(TG_JS); pl = s.js(PLUME_JS) if key.startswith('cone') else None
            p = shot(s, 'ig_' + key)
            pts = [[g2['x'], 0, g2['z']]]
            for y in g2['tg']:
                sh = y['s']
                if sh['k'] in ('lane', 'cone'): pts.append([sh['x'], 0, sh['z']])
                if sh['k'] == 'lane':   # sim lane far end + the view start (IG_PLOUGH_FRONT_M = 54 ahead, capped at 40 %)
                    off = min(54.0, sh['len'] * 0.4)
                    pts.append([sh['x'] + math.sin(sh['dir']) * sh['len'], 0, sh['z'] + math.cos(sh['dir']) * sh['len']])
                    pts.append([sh['x'] + math.sin(sh['dir']) * off, 0, sh['z'] + math.cos(sh['dir']) * off])
                if sh['k'] == 'ring':
                    pts.append([sh['x'], 0, sh['z']]); pts.append([sh['x'] + sh['r1'], 0, sh['z']])
            pr = s.js(PROJ_JS, pts)
            try:
                from PIL import Image
                im = Image.open(p); xs = [q[0] for q in pr]; ys = [q[1] for q in pr]
                cx, cy = sum(xs) / len(xs), sum(ys) / len(ys); half = max(150, min(330, 0.75 * max(max(xs) - min(xs), max(ys) - min(ys)) + 90))
                box = (int(max(0, cx - half)), int(max(0, cy - half)), int(min(im.width, cx + half)), int(min(im.height, cy + half)))
                cp = p.replace('.png', '_crop.png'); im.crop(box).resize(((box[2] - box[0]) * 2, (box[3] - box[1]) * 2)).save(cp)
                log('crop', os.path.basename(cp), box)
            except Exception as ex: log('crop failed', ex)
            log('IG', key, 'P%s' % g2['phase'], json.dumps([(y['tag'], y['style'], y['t'], y['wu'], y['fired'], y['s']) for y in g2['tg']])[:900], 'plume', json.dumps(pl), 'proj(boss, shape origins)', json.dumps(pr), os.path.basename(p))
            want[key] = 1
            s.bt_call('freeze', False); time.sleep(0.2)
            break
        time.sleep(0.12)
    s.release_all()
    RES['ig'] = want
    log('RESULT ig captured', json.dumps(want))

# ─────────────────────────────── (a) BRIARWICK coils ───────────────────────────────
COIL_INIT = r"""() => { const V = window.__VW_CO__ = { f: [], on: true, mesh: null };
  const find = () => { let m = null; window.__BT__.debugCore.scene.traverse((o) => { if (o.name === 'foe:rootCoils') m = o; }); return m; };
  const tick = () => { if (!V.on) return; try { if (!V.mesh) V.mesh = find(); const m = V.mesh; const W = window.__BT__.world;
    if (m && W) { const n = m.visible ? m.count : 0; const a = m.instanceMatrix.array; const xs = [];
      for (let i = 0; i < n; i++) xs.push([+a[i * 16 + 12].toFixed(2), +a[i * 16 + 14].toFixed(2)]);
      V.f.push([performance.now(), +W.t.toFixed(3), n, xs]); if (V.f.length > 6000) V.f.splice(0, 1000); } } catch (e) {} requestAnimationFrame(tick); };
  requestAnimationFrame(tick); return true; }"""
SNAP_JS = r"""() => { const W = window.__BT__.world; if (!W) return null; const T = W.titan; const K = T.kit || {};
  const en = W.enemies.filter((e) => e.alive).map((e) => [e.kind, +e.x.toFixed(1), +e.z.toFixed(1)]);
  const pods = W.hazards.filter((h) => h.alive && h.kind === 'bloom').length; const ripe = K.ripe || 0;
  return { T: { x: T.x, z: T.z, h: T.height, rank: T.rank, cd: T.abilityCd !== undefined ? T.abilityCd : (T.hookCd || 0), lv: T.level }, en, pods, ripe }; }"""

def phase_briar(s):
    start(s, 'briarwick', 'whitestacks', 91, quality=1)
    s.cheat('god', True)
    for _ in range(5): s.press('Equal'); time.sleep(0.15)
    s.js(COIL_INIT)
    t0 = time.time(); presses = 0; last_space = 0; lash = []; fires = []
    while time.time() - t0 < 420 and presses < 6:
        scr = s.screen()
        if scr == 'draft': s.release_all(); pick_until_play(s); continue
        if scr != 'play': ensure_play(s, 10); continue
        sn = s.js(SNAP_JS); T = sn['T']
        for e in s.js(EV_DRAIN) or []:
            if e.get('type') == 'titanAttack' and e.get('attack') == 'vineLash': lash.append((e.get('_t'), round(e.get('r') or 0, 2), e.get('hits'), round(T['h'], 2)))
            if e.get('type') == 'enemyFire' and e.get('kind') in ('android', 'squad') and 'tx' in e: fires.append(round(math.hypot(e['x'] - e['tx'], e['z'] - e['tz']), 2))
        en = sn['en']
        if en:
            e = min(en, key=lambda e: math.hypot(e[1] - T['x'], e[2] - T['z'])); d = math.hypot(e[1] - T['x'], e[2] - T['z'])
            if d > 2.0 * T['h']: s.hold(world_to_keys(e[1] - T['x'], e[2] - T['z']) or {'KeyW'})
            else: s.hold(world_to_keys(-(e[2] - T['z']), e[1] - T['x']) or {'KeyW'})
        near = sum(1 for e in en if math.hypot(e[1] - T['x'], e[2] - T['z']) < 5 * T['h'])
        if presses >= 3 and len(en) < 12 and int(time.time()) % 5 == 0: s.cheat('spawn', 'apc', 2); s.cheat('spawn', 'buggy', 2)
        if sn['pods'] >= 4 and near >= 3 and time.time() - last_space > 6:
            s.release_all(); s.js(EV_DRAIN); s.js("() => { window.__VW_CO__.f = []; }")
            tp = time.time(); s.press('Space', 40); presses += 1; last_space = time.time()
            time.sleep(0.25); p = shot(s, 'popup%d' % presses); time.sleep(2.6)
            fr = s.js("() => window.__VW_CO__.f.slice()") or []
            ev = [e for e in (s.js(EV_DRAIN) or []) if e.get('type') in ('rootSnap', 'rooted')]
            res = []
            for e in ev:
                x, z = e['x'], e['z']
                hit = [f for f in fr if any(math.hypot(q[0] - x, q[1] - z) < 2.5 for q in f[3])]
                dur = (hit[-1][0] - hit[0][0]) / 1000.0 if hit else 0.0
                res.append((e['type'], round(e.get('_t') or 0, 2), round(x, 1), round(z, 1), len(hit), round(dur, 2)))
            fps = (len(fr) - 1) / ((fr[-1][0] - fr[0][0]) / 1000.0) if len(fr) > 1 else 0
            log('POP-UP #%d pods %d near %d | frames sampled %d (%.1f fps) | coil max %d | per event (type, simT, x, z, frames with a coil at it, visible s): %s | %s' % (
                presses, sn['pods'], near, len(fr), fps, max([f[2] for f in fr] or [0]), res, os.path.basename(p)))
            RES.setdefault('briar', []).append(res)
        time.sleep(0.08)
    s.release_all()
    ld = [l for l in lash if l[3] <= 1.35]
    log('lash at H<=1.35: n=%d reach %s hits %d; shooter fire distances (sample) %s' % (len(ld), sorted(set(l[1] for l in ld)), sum(l[2] or 0 for l in ld), sorted(fires)[::4][:15]))
    allr = [r for rr in RES.get('briar', []) for r in rr]
    snaps = [r for r in allr if r[0] == 'rootSnap']; rooted = [r for r in allr if r[0] == 'rooted']
    log('RESULT briar: rootSnap %d (visible >= 0.8 s: %d, min %.2f s) | rooted %d (visible >= 0.8 s: %d, min %.2f s)' % (
        len(snaps), sum(1 for r in snaps if r[5] >= 0.8), min([r[5] for r in snaps] or [0]), len(rooted), sum(1 for r in rooted if r[5] >= 0.8), min([r[5] for r in rooted] or [0])))


# ─────────────────────────────── (a) coil A/B: the same frozen frame with the coil material on / off ───────────────────────────────
COIL_STATE = r"""() => { const V = window.__VW_CO__; let m = null; window.__BT__.debugCore.scene.traverse((o) => { if (o.name === 'foe:rootCoils') m = o; });
  if (!m) return null; const a = m.instanceMatrix.array; const xs = []; for (let i = 0; i < (m.visible ? m.count : 0); i++) xs.push([a[i * 16 + 12], a[i * 16 + 13], a[i * 16 + 14]]);
  return { n: m.visible ? m.count : 0, xs }; }"""
COIL_MAT = r"""(on) => { let m = null; window.__BT__.debugCore.scene.traverse((o) => { if (o.name === 'foe:rootCoils') m = o; }); if (!m) return false;
  m.material.visible = on; m.children.forEach((c) => { c.visible = on; }); return true; }"""

def phase_coilab(s):
    SNAPS = []
    start(s, 'briarwick', 'whitestacks', 91, quality=1)
    s.cheat('god', True)
    for _ in range(5): s.press('Equal'); time.sleep(0.15)
    s.js(COIL_INIT)
    t0 = time.time(); got = 0; last_space = 0
    while time.time() - t0 < 480 and got < 3:
        scr = s.screen()
        if scr == 'draft': s.release_all(); pick_until_play(s); continue
        if scr != 'play': ensure_play(s, 10); continue
        cs = s.js(COIL_STATE) or {'n': 0}
        wt = (s.js("() => performance.now()") or 0) / 1000.0   # WALL clock (what the player sees; the sim here runs slower than real time)
        for e in s.js(EV_DRAIN) or []:
            if e.get('type') == 'rootSnap': SNAPS.append((e['_ms'] / 1000.0, e['x'], e.get('y', 0), e['z']))
        ripe = [q for q in SNAPS if 1.2 <= wt - q[0] <= 1.6] if args.tag.startswith('late') else None
        if ripe:
            pj = s.js(PROJ_JS, [[q[1], q[2], q[3]] for q in ripe]) or []
            ripe = [q for q, pp in zip(ripe, pj) if 200 < pp[0] < 1080 and 150 < pp[1] < 600]
        if args.tag.startswith('late'): SNAPS[:] = [q for q in SNAPS if wt - q[0] <= 1.6]
        if (cs['n'] >= 3 and ripe is None) or ripe:
            s.release_all(); s.bt_call('freeze', True); time.sleep(1.2)
            cs = s.js(COIL_STATE)
            if not cs or cs['n'] == 0: s.bt_call('freeze', False); continue
            pr = s.js(PROJ_JS, [[q[1], q[2], q[3]] for q in ripe] if ripe else [[q[0], q[1], q[2]] for q in cs['xs']])
            if ripe:
                log('late A/B: snap WALL age %.2f s at freeze' % (wt - ripe[0][0]), 'ripe xyz', [(round(q[1], 1), round(q[2], 1), round(q[3], 1)) for q in ripe],
                    'coil instances xyz', [(round(q[0], 1), round(q[1], 1), round(q[2], 1)) for q in cs['xs']], 'all snaps (wall age, x, z)', [(round(wt - q[0], 2), round(q[1], 1), round(q[3], 1)) for q in SNAPS])
                SNAPS.clear()
            xs = [q[0] for q in pr]; ys = [q[1] for q in pr]
            cx, cy = sum(xs) / len(xs), sum(ys) / len(ys)
            box = (int(max(0, cx - 170)), int(max(0, cy - 120)), int(min(1280, cx + 170)), int(min(720, cy + 120)))
            got += 1
            pa = shot(s, 'coil%d_on' % got); s.js(COIL_MAT, False); time.sleep(0.6); pb = shot(s, 'coil%d_off' % got); s.js(COIL_MAT, True)
            try:
                from PIL import Image, ImageChops
                A = Image.open(pa).convert('RGB').crop(box); B = Image.open(pb).convert('RGB').crop(box)
                d = ImageChops.difference(A, B).convert('L'); px = sum(1 for v in d.getdata() if v > 40)
                from PIL import ImageDraw
                Cm = A.copy(); dr = ImageDraw.Draw(Cm)
                for (qx, qy) in pr:
                    X, Y = qx - box[0], qy - box[1]; dr.line((X - 6, Y, X + 6, Y), fill=(255, 0, 0), width=2); dr.line((X, Y - 6, X, Y + 6), fill=(255, 0, 0), width=2)
                W = Image.new('RGB', (A.width * 3 + 20, A.height), 'white'); W.paste(A, (0, 0)); W.paste(B, (A.width + 10, 0)); W.paste(Cm, (A.width * 2 + 20, 0))
                W = W.resize((W.width * 2, W.height * 2)); pc = pa.replace('_on.png', '_ab.png'); W.save(pc)
                log('COIL A/B #%d: %d coil instances, screen centre (%d, %d); pixels changed (>40) by hiding the coil material: %d | %s' % (got, cs['n'], cx, cy, px, os.path.basename(pc)))
                RES.setdefault('coilab', []).append({'n': cs['n'], 'px': px})
            except Exception as ex: log('ab failed', ex)
            s.bt_call('freeze', False); time.sleep(0.5)
            continue
        sn = s.js(SNAP_JS); T = sn['T']; en = sn['en']
        if args.tag.startswith('late') and time.time() - last_space < 2.5: s.release_all(); time.sleep(0.05); continue   # stand still: the camera holds
        if en:
            e = min(en, key=lambda e: math.hypot(e[1] - T['x'], e[2] - T['z'])); d = math.hypot(e[1] - T['x'], e[2] - T['z'])
            if d > 2.0 * T['h']: s.hold(world_to_keys(e[1] - T['x'], e[2] - T['z']) or {'KeyW'})
            else: s.hold(world_to_keys(-(e[2] - T['z']), e[1] - T['x']) or {'KeyW'})
        near = sum(1 for e in en if math.hypot(e[1] - T['x'], e[2] - T['z']) < 5 * T['h'])
        if sn['pods'] >= 4 and near >= 3 and time.time() - last_space > 6:
            s.release_all(); s.press('Space', 40); last_space = time.time(); time.sleep(0.15)
        time.sleep(0.05)
    s.release_all()
    log('RESULT coilab', json.dumps(RES.get('coilab')))

with Session(args, 'view_' + args.phase) as s:
    try:
        {'draft': phase_draft, 'overflow': phase_overflow, 'ig': phase_ig, 'briar': phase_briar, 'coilab': phase_coilab}[args.phase](s)
    finally:
        d = s.diagnostics()
        log('diagnostics: page errors %d, console errors %s' % (len(s.page_errors), json.dumps([t for (k, t) in s.console if k == 'error'][:5])[:600]))
        json.dump(RES, open(os.path.join(OUT, 'result.json'), 'w'), indent=1, default=str)
