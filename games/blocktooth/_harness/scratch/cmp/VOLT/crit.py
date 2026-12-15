# SCRATCH (VOLT lane copy of the CFIX critic driver; pass --base http://localhost:5501/).
# Chrome on ANGLE vulkan (the d3d11 path is starved on this box, see STATUS). Real key events only (page.keyboard ->
# trusted keydown/keyup through the game's Input). ?dev=1 cheats only SET state (level, gates, clock, god for view checks).
#   P1  title -> menus by key -> slate -> 180 s (sim) of unassisted Size I play; drafts by key
#   P2  the first gatekeeper from its spawn (natural LV 7), god off, real keys
#   P3  city boss: cheat gatesOpen(3) + level(34) + clock past mainEarliestS, then real keys to LV 35 and the fight, god off
#   P4  drafts by key until >= 12 drafts and past the 8-slot cap (cheat.xp only fills the bar)
#   P5  titan checks (VOLT model/RECAST, BRIAR lash/pods/POP-UP/coils), ring trials
# usage: python crit.py --titan molo --biome grideast [--phases 1,2,3,4,5]
import json, math, os, sys, time, argparse, random
HERE = os.path.dirname(os.path.abspath(__file__))
HARN = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
sys.path.insert(0, HARN)
import common
from common import (Session, add_common_args, build_url, menus_to_slate, dismiss_slate, world_to_keys, xp_to_next,
                    owned_total, ensure_play)
from playtest import OBS_JS
common.FLAGS[:] = [f for f in common.FLAGS if not f.startswith('--use-angle')] + ['--use-angle=vulkan', '--disable-gpu-vsync']

ap = add_common_args(argparse.ArgumentParser())
ap.add_argument('--titan', required=True); ap.add_argument('--biome', required=True)
ap.add_argument('--phases', default='1,2,3,4,5'); ap.add_argument('--seed', type=int, default=0)
args = ap.parse_args(['--base', 'http://localhost:5404/', '--no-serve'] + sys.argv[1:])
TITAN, BIOME = args.titan, args.biome
PH = set(args.phases.split(','))
OUT = os.path.join(HERE, 'runs', TITAN + '_' + BIOME + ('_' + args.phases.replace(',', '') if args.phases != '1,2,3,4,5' else ''))
os.makedirs(OUT, exist_ok=True)
LOGF = open(os.path.join(OUT, 'log.txt'), 'a', encoding='utf-8')
JL = open(os.path.join(OUT, 'events.jsonl'), 'a', encoding='utf-8')
def log(*a):
    s = '[%s] ' % time.strftime('%H:%M:%S') + ' '.join(str(x) for x in a)
    print(s, flush=True); LOGF.write(s + '\n'); LOGF.flush()
def rec(kind, **kw):
    kw['kind'] = kind; kw['wall'] = round(time.time(), 2); JL.write(json.dumps(kw) + '\n'); JL.flush()

CR_INIT = r"""(() => { if (window.__CR_INIT__) return; window.__CR_INIT__ = true;
  const KEEP = new Set(['titanHurt','wireDetonate','bloomBurst','rooted','rootSnap','vine','dash','ability','telegraphStart','telegraphFire','bossSpawn',
    'bossPhase','bossAttack','bossStagger','bossDefeated','gateSpawn','gateDefeated','gateLocked','gateEscalate','gateReposition','gateRam',
    'levelUp','rankUp','runEnd','ultFire','finale','revive','upgradeProc','chest','eliteSpawn','explosion','arc','bloomSpawn','titanAttack','enemyFire']);
  const E = window.__CR_EV__ = { list: [], last: [] };
  setInterval(() => { const B = window.__BT__; if (!B || typeof B.events !== 'function') return; let arr; try { arr = B.events(512) || []; } catch (e) { return; }
    const S = arr.map((x) => { try { return JSON.stringify(x); } catch (_) { return ''; } }); const old = E.last; let k = 0;
    if (old.length && S.length) { for (let j = 0; j < old.length; j++) { if (old[j] !== S[0]) continue; const n = old.length - j; if (n > S.length) continue;
      let ok = true; for (let q = 1; q < n; q++) if (old[j + q] !== S[q]) { ok = false; break; } if (ok) { k = n; break; } } }
    const W = window.__H_W__ && window.__H_W__(); const t = W ? W.t : null;
    for (let i = k; i < arr.length; i++) { const e = arr[i]; if (e && KEEP.has(e.type)) { const o = Object.assign({ _t: t }, e); if (o.pts && o.pts.length > 40) o.pts = o.pts.slice(0, 40); E.list.push(o); } }
    if (E.list.length > 20000) E.list.splice(0, 5000); E.last = S; }, 50); })();"""
EV_DRAIN = "() => { const E = window.__CR_EV__; if (!E) return []; const l = E.list; E.list = []; return l; }"

PROJ_JS = r"""(pts) => { const c = window.__BT__ && window.__BT__.debugCore; if (!c) return null; const cam = c.camera;
  const r = c.renderer.domElement.getBoundingClientRect(); const V = new cam.position.constructor();
  return pts.map((p) => { V.set(p[0], p[1], p[2]); V.project(cam); return [r.left + (V.x + 1) / 2 * r.width, r.top + (1 - V.y) / 2 * r.height, V.z]; }); }"""

SNAP_JS = r"""() => { const W = window.__H_W__ && window.__H_W__(); if (!W) return null; const T = W.titan;
  const en = []; for (const e of W.enemies) if (e.alive) en.push([e.kind, +e.x.toFixed(1), +e.z.toFixed(1), Math.round(e.hp), +(e.stun || 0).toFixed(2), e.id]);
  const hz = {}; let wires = 0, podsU = 0, podsR = 0; const pods = [];
  for (const h of W.hazards) { if (!h.alive) continue; const k = h.owner + ':' + h.kind; hz[k] = (hz[k] || 0) + 1;
    if (h.owner === 'titan' && h.kind === 'wire') wires++;
    if (h.owner === 'titan' && h.kind === 'bloom' && h.data && h.data.pod) { if (h.data.ripe >= 1) podsR++; else podsU++; if (pods.length < 40) pods.push([+h.shape.x.toFixed(1), +h.shape.z.toFixed(1), +(h.data.ripe || 0).toFixed(2)]); } }
  const tg = []; for (const g of W.telegraphs) if (g.alive && g.owner !== 'titan') tg.push({ id: g.id, owner: g.owner, style: g.style, tag: g.tag, shape: g.shape, windup: +g.windup.toFixed(2), t: +g.t.toFixed(2), fired: g.fired, hit: g.hitTitan, dmg: +g.dmg.toFixed(1) });
  const b = W.boss; const U = W.upgrades;
  return { t: +W.t.toFixed(2), T: { x: T.x, z: T.z, h: T.height, r: T.radius, hp: T.hp, maxHp: T.maxHp, lv: T.level, rank: T.rank, heading: T.heading, cd: T.abilityCd, dash: T.dashCharges, dashT: T.dashT, alive: T.alive, sh: U.shield, dt: T.damageTaken },
    en, hz, wires, podsU, podsR, pods, tg,
    boss: b && b.alive ? { id: b.id, role: b.role, slot: b.slot, x: b.x, z: b.z, hp: b.hp, maxHp: b.maxHp, phase: b.phase, attack: b.attack, introT: b.introT, sub: b.subtitle, stag: b.staggerT } : null,
    gates: W.gates ? { unlocked: W.gates.unlocked, pending: W.gates.pending, dueT: W.gates.dueT, mainT: W.gates.mainEarliestT } : null,
    ult: W.ult ? { charge: W.ult.charge, ready: W.ult.ready, phase: W.ult.phase } : null,
    god: W.cheats && W.cheats.god }; }"""

DRAFT_JS = r"""() => { const L = document.querySelector('.bt-draft'); if (!L || L.classList.contains('bt-hidden')) return null;
  const tx = (e) => e ? e.textContent.replace(/\s+/g, ' ').trim() : null;
  const cards = [...L.querySelectorAll('.bt-dossier')].map((c) => ({ name: tx(c.querySelector('.bt-dossier-name')) || tx(c.querySelector('.bt2-dname')),
    slot: tx(c.querySelector('.bt3-slottab')), tab: tx(c.querySelector('.bt-dossier-tab')), stacks: tx(c.querySelector('.bt-dossier-stacks')),
    flags: tx(c.querySelector('.bt-dossier-flags')), desc: tx(c.querySelector('.bt-dossier-desc')), cls: c.className }));
  return { title: tx(L.querySelector('.bt-draft-title')), kicker: tx(L.querySelector('.bt-draft-kicker')), slots: tx(L.querySelector('.bt3-draft-slots')),
    head: tx(L.querySelector('.bt-draft-head')), cards, offer: (window.__BT__.state().drafts || {}).offer }; }"""

# every visible leaf text element: pairwise overlaps between elements with no ancestor relation, + clipped text
OVERLAP_JS = r"""(root) => { const R = root ? document.querySelector(root) : document.body; if (!R) return { err: 'no root ' + root };
  const vis = (el) => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; let e = el;
    while (e && e !== document.body) { const cs = getComputedStyle(e); if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.15) return false; e = e.parentElement; } return true; };
  const leaves = []; for (const el of R.querySelectorAll('*')) { if (!vis(el)) continue; const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue; const r = el.getBoundingClientRect(); leaves.push({ el, r, t: el.textContent.replace(/\s+/g, ' ').trim().slice(0, 40), c: (el.className && el.className.baseVal === undefined ? el.className : '') + '' }); }
  const ov = []; for (let i = 0; i < leaves.length; i++) for (let j = i + 1; j < leaves.length; j++) { const a = leaves[i], b = leaves[j];
    if (a.el.contains(b.el) || b.el.contains(a.el)) continue; const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    if (w > 2 && h > 2) ov.push({ a: a.t, ac: a.c.slice(0, 40), b: b.t, bc: b.c.slice(0, 40), px: Math.round(w * h) }); }
  const clip = []; for (const L of leaves) { const e = L.el; if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflow !== 'visible') clip.push({ t: L.t, c: L.c.slice(0, 40), sw: e.scrollWidth, cw: e.clientWidth }); }
  const off = leaves.filter((L) => L.r.right > innerWidth + 1 || L.r.bottom > innerHeight + 1 || L.r.left < -1 || L.r.top < -1).map((L) => ({ t: L.t, r: [L.r.left, L.r.top, L.r.right, L.r.bottom].map(Math.round) }));
  ov.sort((p, q) => q.px - p.px); return { n: leaves.length, overlaps: ov.slice(0, 30), nOverlaps: ov.length, clipped: clip.slice(0, 20), offscreen: off.slice(0, 20) }; }"""

RANGE = {'molo': 1.2, 'voltkite': 3.2, 'hearthback': 1.6, 'briarwick': 2.8}   # preferred standoff in body heights (from the kit ranges)

class Critic:
    def __init__(self, s):
        self.s = s; self.shotn = 0; self.drafts = []; self.hurt = []; self.stats = {'spacePresses': 0, 'shiftPresses': 0, 'ePresses': 0}
        self.ev = []; self.fightlog = []; self.last_shot = 0; self.ring_shots = 0; self.prefer = None
    def shot(self, tag):
        self.shotn += 1; p = os.path.join(OUT, '%03d_%s.png' % (self.shotn, tag)); self.s.screenshot(p); return p
    def crop(self, png, cx, cy, half, tag, scale=2):
        try:
            from PIL import Image
            im = Image.open(png); W, H = im.size; half = int(max(40, half))
            box = (max(0, int(cx - half)), max(0, int(cy - half)), min(W, int(cx + half)), min(H, int(cy + half)))
            c = im.crop(box); c = c.resize((c.width * scale, c.height * scale)); p = png[:-4] + '_crop_' + tag + '.png'; c.save(p); return p
        except Exception as e:
            log('  crop failed', e); return None
    def proj(self, pts):
        return self.s.safe_js(PROJ_JS, pts, default=None)
    def snap(self):
        return self.s.safe_js(SNAP_JS, default=None)
    def drain(self):
        ev = self.s.safe_js(EV_DRAIN, default=[]) or []
        for e in ev:
            if e.get('type') == 'titanHurt': self.hurt.append(e)
            if e.get('type') in ('gateSpawn', 'bossSpawn', 'bossDefeated', 'gateDefeated', 'runEnd', 'rankUp', 'bossPhase', 'revive', 'finale', 'gateLocked'):
                log('  EVENT', json.dumps(e)[:220])
            rec('ev', e=e)
        self.ev.extend(ev)
        if len(self.ev) > 30000: self.ev = self.ev[-20000:]
        return ev

    # ── drafts by key ──
    def draft(self, why=''):
        s = self.s; s.release_all(); time.sleep(0.9)
        d = s.safe_js(DRAFT_JS, default=None)
        st = s.state() or {}
        owned = dict(st.get('owned') or {})
        if not d:
            s.press('Digit1'); time.sleep(0.6); return
        n = len(self.drafts) + 1
        p = self.shot('draft%02d' % n)
        ov = s.safe_js(OVERLAP_JS, '.bt-draft', default=None)
        # pick: a card already owned at the highest level first (drive one card to Lv 3+), else a NEW card, else 1
        pick = 0; best = -1
        for i, c in enumerate(d['cards']):
            sl = (c.get('slot') or '').upper(); sc = 0
            if 'UPGRADE' in sl:
                oid = (d.get('offer') or [None] * 3)[i] if d.get('offer') and i < len(d['offer']) else None
                sc = 50 + (owned.get(oid, 0) if oid else 0) * 10
            elif 'NEW' in sl: sc = 30
            elif 'SHARES' in sl: sc = 40
            elif 'ONE-OFF' in sl: sc = 10
            else: sc = 20                     # overflow rewards etc.
            if sc > best: best, pick = sc, i
        before = owned_total(owned)
        s.press('Digit%d' % (pick + 1))
        time.sleep(0.8)
        st2 = s.state() or {}
        after = owned_total(st2.get('owned'))
        entry = {'n': n, 'why': why, 't': st.get('t'), 'lv': st.get('level'), 'slots': d.get('slots'), 'title': d.get('title'), 'kicker': d.get('kicker'),
                 'cards': [(c.get('name'), c.get('slot'), c.get('stacks')) for c in d['cards']], 'offer': d.get('offer'), 'pick': pick + 1,
                 'owned_before': before, 'owned_after': after, 'screen_after': st2.get('screen'), 'shot': os.path.basename(p),
                 'overlaps': (ov or {}).get('nOverlaps'), 'ov_top': (ov or {}).get('overlaps', [])[:6], 'clipped': (ov or {}).get('clipped', [])[:6], 'offscreen': (ov or {}).get('offscreen', [])[:6]}
        self.drafts.append(entry); rec('draft', **entry)
        log('  DRAFT %d (lv %s, %s | %s): %s -> key %d; owned %d->%d; overlaps %s %s' % (n, st.get('level'), d.get('slots'), d.get('title'),
            entry['cards'], pick + 1, before, after, entry['overlaps'], entry['ov_top'][:3]))

    # ── the real-key player ──
    def play(self, until, label, fight=False, shot_every=15.0, max_wall=900):
        """play with real keys until until(snap, state) is true. Returns the reason."""
        s = self.s; w0 = time.time(); last_space = last_shift = last_e = 0.0; prog = None; detour_until = 0; detour = (0, 0)
        orbit = 1; next_shot = time.time() + 2; last_ring_shot = 0; t_last = None
        while True:
            if time.time() - w0 > max_wall:
                s.release_all(); return 'wall-timeout'
            now = time.time()
            obs = s.safe_js(OBS_JS, {'banned': []}, default=None)
            st = (obs or {}).get('s') if isinstance(obs, dict) else None
            if not isinstance(st, dict):
                time.sleep(0.2); continue
            self.drain()
            scr = st.get('screen')
            if scr == 'end':
                s.release_all(); return 'end'
            if scr == 'draft':
                self.draft(label); continue
            if scr == 'pause':
                s.release_all(); s.press('Escape'); time.sleep(0.5); continue
            if scr == 'slate':
                s.release_all(); s.press('Enter'); time.sleep(0.8); continue
            if scr != 'play':
                s.release_all(); time.sleep(0.2)
                sn = self.snap()
                if sn and until(sn, st): return 'done'
                continue
            sn = self.snap()
            if not sn: time.sleep(0.1); continue
            if until(sn, st):
                s.release_all(); return 'done'
            T = sn['T']; H = T['h'] or 1.2; tx, tz = T['x'], T['z']
            if now >= next_shot:
                self.shot('%s_t%03d' % (label, int(sn['t']))); next_shot = now + shot_every
            # ring shots: a boss ring tell live
            rings = [g for g in sn['tg'] if g['shape'].get('k') == 'ring' and not g['fired']]
            if rings and now - last_ring_shot > 2.5 and self.ring_shots < 14:
                last_ring_shot = now; self.ring_shots += 1
                p = self.shot('%s_ring' % label)
                g = rings[0]; sh = g['shape']
                pr = self.proj([[sh['x'], 0, sh['z']], [sh['x'] + sh['r1'], 0, sh['z']], [tx, 0, tz]])
                rec('ringshot', shot=os.path.basename(p), tg=g, T=T, proj=pr)
                if pr:
                    self.crop(p, pr[0][0], pr[0][1], abs(pr[1][0] - pr[0][0]) * 1.5 + 40, 'ring', scale=1)
            # steering
            threat = obs.get('threat'); boss = sn.get('boss')
            dx = dz = 0.0
            if threat:
                dx, dz = threat['dx'], threat['dz']
            elif now < detour_until:
                dx, dz = detour
            elif boss and (boss.get('introT') or 0) <= 0:
                bx, bz = boss['x'] - tx, boss['z'] - tz; d = math.hypot(bx, bz) or 1
                want = RANGE.get(TITAN, 2) * H + 1.5 * H
                radial = (d - want) / max(1.0, want)
                dx = -bz / d * orbit + radial * bx / d * 1.5; dz = bx / d * orbit + radial * bz / d * 1.5
            else:
                # enemies nearby: kite toward the densest weak cluster, else food
                f = obs.get('food')
                if f: dx, dz = f['x'] - tx, f['z'] - tz
                else:
                    a = (now - w0) * 0.35; dx, dz = math.sin(a), math.cos(a)
            bd = obs.get('bounds')
            if bd:
                edge = max(4.0, 2 * H)
                if tx < bd['minX'] + edge: dx = abs(dx) + 0.5
                if tx > bd['maxX'] - edge: dx = -abs(dx) - 0.5
                if tz < bd['minZ'] + edge: dz = abs(dz) + 0.5
                if tz > bd['maxZ'] - edge: dz = -abs(dz) - 0.5
                if boss and (tx < bd['minX'] + edge or tx > bd['maxX'] - edge or tz < bd['minZ'] + edge or tz > bd['maxZ'] - edge):
                    orbit = -orbit
            keys = world_to_keys(dx, dz) or {'KeyW'}
            s.hold(keys)
            # stuck detector
            if prog is None: prog = (tx, tz, now)
            elif now - prog[2] > 1.5:
                if math.hypot(tx - prog[0], tz - prog[1]) < max(1.0, 0.4 * H) and not threat:
                    sg = random.choice((1, -1)); m = math.hypot(dx, dz) or 1
                    detour = (-dz / m * sg, dx / m * sg); detour_until = now + 1.0; orbit = -orbit
                prog = (tx, tz, now)
            # hook (Space)
            cd = T.get('cd'); near = sum(1 for e in sn['en'] if math.hypot(e[1] - tx, e[2] - tz) < 6 * H)
            want_space = False
            if cd is not None and cd <= 0 and now - last_space > 0.6:
                if TITAN == 'voltkite': want_space = sn['wires'] >= 2 or (boss and sn['wires'] >= 1)
                elif TITAN == 'briarwick': want_space = (sn['podsR'] >= 3 and (near >= 2 or boss)) or near >= 6
                else: want_space = near >= 2 or bool(boss)
            if want_space:
                s.press('Space'); self.stats['spacePresses'] += 1; last_space = now
            # dash: out of an imminent paint (a reflexive dash), else periodically when a fight is on (VOLT lays wires)
            ch = T.get('dash') or 0
            urgent = bool(threat) and threat.get('tLeft', 9) < 0.45
            periodic = (TITAN == 'voltkite' and near >= 3 and now - last_shift > 3.0)
            if (urgent or periodic) and ch >= 1 and now - last_shift > 0.35:
                s.press('ShiftLeft'); self.stats['shiftPresses'] += 1; last_shift = now
            # ult
            u = sn.get('ult') or {}
            if u.get('ready') and (boss or near >= 8) and now - last_e > 2:
                s.press('KeyE'); self.stats['ePresses'] += 1; last_e = now
            if fight and boss:
                self.fightlog.append((sn['t'], round(T['hp']), round(boss['hp']), boss['phase'], boss['attack'], round(T.get('sh') or 0, 1), round(T.get('dt') or 0, 1), sn.get('god'), sn.get('wires')))
            time.sleep(0.08)

    def overlap_hud(self, tag):
        r = self.s.safe_js(OVERLAP_JS, None, default=None)
        rec('hudoverlap', tag=tag, r=r)
        return r

def start_from_title(s, c):
    s.goto(build_url(args.base, dev=1, quality=0), timeout_s=180)
    assert s.wait_bt(240)
    ok, d = menus_to_slate(s, TITAN, BIOME, log=log, snap=lambda n: c.shot('menu_' + n), timeout_s=240)
    log('menus', ok, json.dumps(d)[:300])
    c.shot('slate')
    ok2 = dismiss_slate(s, 60); log('slate dismissed by Enter:', ok2)
    return ok and ok2[0]

def start_auto(s, c, seed):
    s.goto(build_url(args.base, dev=1, quality=0, autostart=1, titan=TITAN, biome=BIOME, seed=seed, noslate=1), timeout_s=180)
    assert s.wait_bt(240)
    ok, scr = s.wait_screen(('slate', 'play', 'draft'), 240)
    ok, scr = ensure_play(s, 30)
    log('autostart run', TITAN, BIOME, seed, '->', scr)
    return ok

def fps(s):
    a = s.frames(); w = time.time(); st0 = s.state() or {}; time.sleep(2); b = s.frames(); st1 = s.state() or {}
    return round((b - a) / (time.time() - w), 1), round(((st1.get('t') or 0) - (st0.get('t') or 0)) / 2.0, 2)

def summarize_hurt(c, since_t=None):
    agg = {}
    for e in c.hurt:
        if since_t is not None and (e.get('_t') or 0) < since_t: continue
        k = e.get('src'); agg[k] = round(agg.get(k, 0) + (e.get('dmg') or 0), 1)
    return agg

with Session(args, 'critic_' + TITAN) as s:
    s.page.add_init_script(CR_INIT)
    c = Critic(s)
    summary = {'titan': TITAN, 'biome': BIOME}
    try:
        if '1' in PH or '2' in PH:
            log('== P1 title -> real-key Size I play (%s / %s)' % (TITAN, BIOME))
            start_from_title(s, c)
            log('rAF fps / sim speed:', fps(s))
            st = s.state() or {}; log('god?', (c.snap() or {}).get('god'), 'hp', st.get('hp'), '/', st.get('maxHp'))
            # VOLT-KITE / all: Size I facing away / toward (hold W then S)
            for k, tag in (('KeyW', 'away'), ('KeyS', 'toward')):
                s.hold({k}); time.sleep(1.3); s.release_all(); time.sleep(0.15)
                sn = c.snap(); p = c.shot('sizeI_' + tag)
                pr = c.proj([[sn['T']['x'], sn['T']['h'] * 0.5, sn['T']['z']], [sn['T']['x'], sn['T']['h'] * 1.5, sn['T']['z']]])
                if pr: c.crop(p, pr[0][0], pr[0][1], abs(pr[1][1] - pr[0][1]) * 2.2, 'titan', 3)
            gate_seen = {'spawn': None, 'end': None}
            def until_p1(sn, st):
                b = sn.get('boss')
                if b and b['role'] == 'gate' and gate_seen['spawn'] is None:
                    gate_seen['spawn'] = sn['t']; log('  GATEKEEPER on the field at t=%.1f: %s (lv %s)' % (sn['t'], b['id'], sn['T']['lv']))
                    c.shot('gate_spawn')
                if gate_seen['spawn'] is not None and gate_seen['end'] is None and not b:
                    gate_seen['end'] = sn['t']; log('  gate fight over at t=%.1f (rank %s)' % (sn['t'], sn['T']['rank']))
                    c.shot('gate_over')
                if gate_seen['spawn'] is not None and gate_seen['end'] is None:
                    return False                  # fighting: keep going
                return sn['t'] >= 180 and (gate_seen['end'] is not None or sn['t'] >= 420)
            r = c.play(until_p1, 'p1', fight=True, max_wall=1500)
            sn = c.snap() or {}; st = s.state() or {}
            summary['p1'] = {'reason': r, 't': sn.get('t'), 'lv': st.get('level'), 'rank': st.get('rank'), 'hp': st.get('hp'), 'maxHp': st.get('maxHp'),
                             'kills': st.get('kills'), 'drafts': len(c.drafts), 'gate': gate_seen, 'hurt_by_src': summarize_hurt(c), 'stats': dict(c.stats)}
            log('P1 result', json.dumps(summary['p1']))
            if r == 'end':
                p = c.shot('tabloid_end'); summary['p1']['tabloid_overlap'] = c.overlap_hud('tabloid'); log('  tabloid overlap', json.dumps(summary['p1']['tabloid_overlap'])[:600])
            fl = [x for x in c.fightlog]
            summary['p2_fightlog_head'] = fl[:3]; summary['p2_fightlog_tail'] = fl[-5:]
            c.fightlog = []
            summary['hud_p1'] = c.overlap_hud('play_p1')
        if '3' in PH:
            log('== P3 city boss (cheat LV 34 + gates 3 + clock; real keys to LV 35 and the fight)')
            st = s.state() or {}
            if st.get('screen') in (None, 'end', 'title', 'select') or not (c.snap() or {}).get('T', {}).get('alive', False):
                start_auto(s, c, 3400 + args.seed)
            s.release_all()
            s.cheat('god', False); s.cheat('gatesOpen', 3); s.cheat('level', 34); s.cheat('heal')
            t = (c.snap() or {}).get('t') or 0
            s.cheat('time', max(t, 441.0))
            time.sleep(0.5); st = s.state() or {}
            log('  after cheats: lv %s rank %s t %s hp %s/%s gates %s' % (st.get('level'), st.get('rank'), st.get('t'), st.get('hp'), st.get('maxHp'), json.dumps((c.snap() or {}).get('gates'))))
            ensure_play(s, 20)
            c.hurt = []; boss_seen = {'spawn': None, 'end': None, 'id': None}
            t_p3 = (c.snap() or {}).get('t') or 0
            def until_p3(sn, st):
                b = sn.get('boss')
                if b and b['role'] == 'main' and boss_seen['spawn'] is None:
                    boss_seen['spawn'] = sn['t']; boss_seen['id'] = b['id']; log('  CITY BOSS on the field t=%.1f %s (lv %s)' % (sn['t'], b['id'], sn['T']['lv']))
                if boss_seen['spawn'] is not None and not b and boss_seen['end'] is None:
                    boss_seen['end'] = sn['t']; log('  city fight over at t=%.1f' % sn['t']); c.shot('boss_over'); return True
                return sn['t'] - t_p3 > 520
            # boss-attack shots: every tell start of the boss -> a screenshot + boss crop (throttled)
            r = c.play(until_p3, 'p3', fight=True, shot_every=6.0, max_wall=1500)
            st = s.state() or {}
            summary['p3'] = {'reason': r, 'boss': boss_seen, 'lv': st.get('level'), 'rank': st.get('rank'), 'hp': st.get('hp'), 'maxHp': st.get('maxHp'),
                             'hurt_by_src': summarize_hurt(c), 'fight_head': c.fightlog[:2], 'fight_tail': c.fightlog[-6:], 'stats': dict(c.stats)}
            atk = {}
            for e in c.ev:
                if e.get('type') == 'bossAttack': atk[e.get('attack') or e.get('id') or str(e)[:30]] = atk.get(e.get('attack') or e.get('id') or str(e)[:30], 0) + 1
            summary['p3']['attacks'] = atk
            fl = [x for x in c.fightlog if len(x) > 5]
            if fl:
                absorbed = sum(max(0, fl[i][5] - fl[i + 1][5]) for i in range(len(fl) - 1)); gained = sum(max(0, fl[i + 1][5] - fl[i][5]) for i in range(len(fl) - 1))
                summary['p3']['shield'] = {'absorbed_est': round(absorbed), 'gained_est': round(gained), 'hp_dmg': round(fl[-1][6] - fl[0][6], 1), 'god_values': sorted(set(str(x[7]) for x in fl)),
                                           'sh_max': max(x[5] for x in fl), 'sh_mean': round(sum(x[5] for x in fl) / len(fl), 1), 'wires_mean': round(sum((x[8] or 0) for x in fl) / len(fl), 2), 'samples': len(fl)}
            log('P3 result', json.dumps(summary['p3'])[:1500])
            if r == 'end' or s.screen() == 'end':
                c.shot('tabloid_p3'); summary['p3']['tabloid_overlap'] = c.overlap_hud('tabloid_p3')
                log('  tabloid overlap', json.dumps(summary['p3']['tabloid_overlap'])[:600])
            if st.get('screen') == 'play' or s.screen() in ('finale',):
                c.shot('after_boss')
            c.fightlog = []
        if '4' in PH:
            log('== P4 drafts by key to >= 12 and past the cap (have %d)' % len(c.drafts))
            st = s.state() or {}
            if st.get('screen') in (None, 'end', 'title', 'select'):
                start_auto(s, c, 4400 + args.seed)
            s.cheat('god', True)
            n0 = len(c.drafts); tries = 0
            def full_seen():
                return any('FULL' in ((d.get('slots') or '') + (d.get('title') or '') + (d.get('kicker') or '')).upper() for d in c.drafts)
            while (len(c.drafts) < 12 or not full_seen() or len(c.drafts) - n0 < 4) and tries < 40:
                tries += 1
                scr = s.screen()
                if scr == 'draft': c.draft('p4'); continue
                if scr == 'end': start_auto(s, c, 4500 + tries); s.cheat('god', True); continue
                if scr != 'play': ensure_play(s, 10) if scr in ('pause', 'slate') else s.press('Enter'); time.sleep(0.5); continue
                st = s.state() or {}
                s.cheat('xp', max(1.0, xp_to_next(int(st.get('level') or 1)) - float(st.get('xp') or 0) + 0.5))
                time.sleep(0.8)
            summary['p4'] = {'drafts': len(c.drafts), 'full_seen': full_seen(), 'owned': (s.state() or {}).get('owned')}
            log('P4', json.dumps(summary['p4']))
            c.shot('hud_after_drafts'); summary['hud_p4'] = c.overlap_hud('play_p4')
        if '5' in PH:
            log('== P5 titan checks')
            import crit_p5
            summary['p5'] = crit_p5.run(s, c, TITAN, BIOME, log, rec, start_auto, args)
    except Exception as e:
        import traceback; log('ERROR', traceback.format_exc()[-1500:])
        summary['error'] = str(e)[:500]
        try: c.shot('error')
        except Exception: pass
    summary['drafts'] = c.drafts
    d = s.diagnostics(); summary['diag'] = {k: (v[:6] if isinstance(v, list) else v) for k, v in d.items() if k != 'warnings'}
    log('diagnostics:', {k: len(v or []) for k, v in d.items()})
    json.dump(summary, open(os.path.join(OUT, 'summary.json'), 'w'), indent=1, default=str)
    log('DONE')
