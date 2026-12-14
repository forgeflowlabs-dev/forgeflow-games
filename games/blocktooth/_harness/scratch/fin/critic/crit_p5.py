# SCRATCH (critic): P5 titan checks + ring trials. Real keys act; cheats only set state (level/gates/god/heal/spawn/bossSpawn).
import json, math, os, time
from common import world_to_keys

RING_ONLY = False
RING_BOSS = {'molo': ('parkade6', 3, 34), 'hearthback': ('switchboard5', 2, 27), 'voltkite': ('cordon2', 1, 16), 'briarwick': ('stencil1', 0, 7)}

def hold_dir(s, dx, dz, secs):
    s.hold(world_to_keys(dx, dz) or {'KeyW'}); time.sleep(secs)


def clear_ui(s, c):
    """a level-up draft / pause owns the screen: pick by key (c.draft) until play"""
    for _ in range(10):
        scr = s.screen()
        if scr == 'play': return True
        if scr == 'draft': c.draft('p5')
        elif scr in ('pause', 'slate'): s.press('Escape' if scr == 'pause' else 'Enter'); time.sleep(0.5)
        else: time.sleep(0.3)
    return s.screen() == 'play'

def titan_shots(s, c, tag, log):
    out = []
    clear_ui(s, c)
    for k, face in (('KeyW', 'away'), ('KeyS', 'toward'), ('KeyD', 'right')):
        s.hold({k}); time.sleep(1.4); s.release_all(); time.sleep(0.2)
        sn = c.snap(); T = sn['T']
        p = c.shot('%s_%s' % (tag, face))
        pr = c.proj([[T['x'], T['h'] * 0.5, T['z']], [T['x'], T['h'] * 1.6, T['z']]])
        cp = c.crop(p, pr[0][0], pr[0][1], abs(pr[1][1] - pr[0][1]) * 2.0, 'titan', 3) if pr else None
        out.append({'face': face, 'shot': os.path.basename(p), 'crop': os.path.basename(cp) if cp else None, 'h': T['h'], 'rank': T['rank'], 'heading': round(T['heading'], 2)})
        log('   ', tag, face, 'H %.1f rank %s heading %.2f' % (T['h'], T['rank'], T['heading']))
    return out

def recast_test(s, c, log, rec):
    """VOLT-KITE at Size I: let FORK-ARC ground wires with NO dash, then Space = RECAST."""
    res = []
    for trial in range(3):
        s.cheat('spawn', 'android', 8); s.cheat('spawn', 'squad', 4)
        c.drain(); dashes = 0; t0 = time.time(); sn = None
        while time.time() - t0 < 25:
            clear_ui(s, c)
            sn = c.snap(); ev = c.drain(); dashes += sum(1 for e in ev if e.get('type') == 'dash')
            if sn and sn['wires'] >= 1 and (sn['T']['cd'] or 0) <= 0: break
            en = sn['en'] if sn else []
            if en:   # walk toward the nearest foe (walking only)
                T = sn['T']; e = min(en, key=lambda e: math.hypot(e[1] - T['x'], e[2] - T['z']))
                d = math.hypot(e[1] - T['x'], e[2] - T['z'])
                if d > 3 * T['h']: s.hold(world_to_keys(e[1] - T['x'], e[2] - T['z']) or {'KeyW'})
                else: s.release_all()
            time.sleep(0.1)
        s.release_all()
        wires_before = sn['wires'] if sn else None
        wire_hz = s.safe_js("() => window.__H_W__().hazards.filter((h) => h.alive && h.owner === 'titan' && h.kind === 'wire').map((h) => ({ s: h.shape, t: +h.t.toFixed(2), life: h.life }))", default=[])
        clear_ui(s, c); sn = c.snap(); wires_before = sn['wires']; cd_before = sn['T']['cd']
        s.press('Space')
        shots = []
        for k in range(3):
            time.sleep(0.07); shots.append(os.path.basename(c.shot('recast%d_f%d' % (trial, k))))
        time.sleep(0.8)
        ev = c.drain(); sn2 = c.snap()
        det = [e for e in ev if e.get('type') == 'wireDetonate']
        r = {'trial': trial, 'cd_before': cd_before, 'screen': s.screen(), 'dashes_before': dashes, 'wires_before': wires_before, 'wire_hz': wire_hz[:6], 'wireDetonate': len(det),
             'det_pts': (len(det[0].get('pts') or []) // 2) if det else 0, 'wires_after': sn2['wires'] if sn2 else None,
             'ability_ev': sum(1 for e in ev if e.get('type') == 'ability'), 'shots': shots}
        log('   RECAST trial', json.dumps(r)[:600]); rec('recast', **r); res.append(r)
        time.sleep(1.6)
    return res

def briar_test(s, c, log, rec):
    """BRIARWICK Size I: lash reach vs shooter standoff; pods unripe/ripe; POP-UP PARK ripple + link pitch; root coils."""
    out = {}
    s.cheat('spawn', 'squad', 6); s.cheat('spawn', 'android', 6)
    c.drain(); lashes = []; fires = []; t0 = time.time()
    while time.time() - t0 < 20:
        clear_ui(s, c)
        sn = c.snap(); ev = c.drain()
        T = sn['T']
        for e in ev:
            if e.get('type') == 'titanAttack' and e.get('attack') == 'vineLash': lashes.append((round(e.get('r', 0), 2), e.get('hits')))
            if e.get('type') == 'enemyFire': fires.append((e.get('kind'), round(math.hypot(e['x'] - T['x'], e['z'] - T['z']), 2)))
        time.sleep(0.1)
    out['H'] = sn['T']['h']; out['lash_len'] = sorted(set(l[0] for l in lashes)); out['lashes'] = len(lashes); out['lash_hits'] = sum(l[1] or 0 for l in lashes)
    fd = sorted(f[1] for f in fires)
    out['shooter_fire_dist'] = {'n': len(fd), 'min': fd[0] if fd else None, 'med': fd[len(fd) // 2] if fd else None, 'max': fd[-1] if fd else None,
                                'by_kind': {k: sorted(x[1] for x in fires if x[0] == k)[len([x for x in fires if x[0] == k]) // 2] for k in set(f[0] for f in fires)}}
    L = max(out['lash_len']) if out['lash_len'] else 0
    out['fires_within_lash'] = sum(1 for d in fd if d <= L) if fd else 0
    log('   BRIAR lash', json.dumps(out))
    # pods: find an unripe pod and a ripe pod, crop both
    for want in ('unripe', 'ripe'):
        t1 = time.time()
        while time.time() - t1 < 8:
            clear_ui(s, c)
            sn = c.snap(); pods = sn['pods']
            cand = [p for p in pods if (p[2] < 0.6 if want == 'unripe' else p[2] >= 1)]
            if cand:
                p = c.shot('pod_' + want); pr = c.proj([[q[0], 0.2, q[1]] for q in cand[:3]] + [[sn['T']['x'], 0, sn['T']['z']], [sn['T']['x'] + sn['T']['h'], 0, sn['T']['z']]])
                if pr:
                    scale = abs(pr[-1][0] - pr[-2][0])
                    c.crop(p, pr[0][0], pr[0][1], max(50, scale * 1.2), want, 4)
                out['pod_' + want] = {'shot': os.path.basename(p), 'pods': cand[:3]}
                break
            time.sleep(0.15)
    # POP-UP PARK: wait for >= 4 ripe pods, then Space; burst frames + link sequence
    for trial in range(2):
        s.cheat('spawn', 'android', 10)
        t1 = time.time()
        while time.time() - t1 < 20:
            clear_ui(s, c)
            sn = c.snap()
            if sn['podsR'] >= 4 and (sn['T']['cd'] or 0) <= 0: break
            time.sleep(0.2)
        clear_ui(s, c); sn = c.snap(); c.drain(); podsR = sn['podsR']
        s.press('Space'); frames = []
        for k in range(6):
            time.sleep(0.06); frames.append(os.path.basename(c.shot('popup%d_f%d' % (trial, k))))
        time.sleep(1.2); ev = c.drain()
        bursts = [(e.get('_t'), e.get('link'), e.get('ripe')) for e in ev if e.get('type') == 'bloomBurst']
        rooted = [e for e in ev if e.get('type') == 'rooted']
        r = {'trial': trial, 'podsR_before': podsR, 'bursts': len(bursts), 'links': [b[1] for b in bursts][:30], 'max_link': max([b[1] or 0 for b in bursts] or [0]),
             'burst_t_span': round((bursts[-1][0] or 0) - (bursts[0][0] or 0), 2) if bursts else None, 'rooted': len(rooted), 'frames': frames}
        log('   POP-UP', json.dumps(r)); rec('popup', **r); out['popup%d' % trial] = r
        # root coils: crop around a rooted foe right now
        if rooted:
            sn = c.snap(); ids = {e['id'] for e in rooted}
            foes = [e for e in sn['en'] if e[5] in ids and e[4] > 0]
            if foes:
                p = c.shot('rooted%d' % trial); pr = c.proj([[foes[0][1], 0.3, foes[0][2]], [sn['T']['x'], 0, sn['T']['z']], [sn['T']['x'] + sn['T']['h'], 0, sn['T']['z']]])
                if pr: c.crop(p, pr[0][0], pr[0][1], max(45, abs(pr[2][0] - pr[1][0]) * 1.2), 'coil', 4)
                out['rooted_shot%d' % trial] = os.path.basename(p)
        time.sleep(2)
    return out

def ring_trials(s, c, titan, log, rec, start_auto, args):
    boss, gates, lv = RING_BOSS[titan]
    start_auto(s, c, 5500 + args.seed)
    s.cheat('god', True); s.cheat('gatesOpen', gates); s.cheat('level', lv); s.cheat('noSpawns', True); s.cheat('killAll')
    time.sleep(2.5)
    ok, v = s.cheat('bossSpawn', boss); log('   ring trials: bossSpawn', boss, ok, v)
    s.cheat('god', False)
    trials = []; t0 = time.time(); mode = 0; seen = set()
    while time.time() - t0 < 300 and len(trials) < 10:
        sn = c.snap()
        if not sn or not sn.get('boss'):
            if s.screen() == 'end': break
            time.sleep(0.2); continue
        if s.screen() == 'draft': c.draft('ring'); continue
        T = sn['T']; R = T['r']
        rings = [g for g in sn['tg'] if g['shape'].get('k') == 'ring' and not g['fired'] and g['id'] not in seen]
        if not rings:
            # stay near the boss so its circle tells land on us
            b = sn['boss']; d = math.hypot(b['x'] - T['x'], b['z'] - T['z'])
            thr = [g for g in sn['tg'] if not g['fired']]
            if d > 3 * T['h']: s.hold(world_to_keys(b['x'] - T['x'], b['z'] - T['z']) or {'KeyW'})
            else: s.release_all()
            time.sleep(0.08); continue
        g = rings[0]; seen.add(g['id']); sh = g['shape']
        circ = [q for q in sn['tg'] if q['shape'].get('k') == 'circle' and abs(q['shape']['x'] - sh['x']) < 0.01 and abs(q['shape']['z'] - sh['z']) < 0.01]
        cr = circ[0]['shape']['r'] if circ else None
        d0 = math.hypot(T['x'] - sh['x'], T['z'] - sh['z'])
        inside = cr is not None and d0 < cr + R
        ex, ez = (T['x'] - sh['x']) / (d0 or 1), (T['z'] - sh['z']) / (d0 or 1)
        kind = ('blind' if mode % 2 == 0 else 'walk') if inside else 'outside'
        s.cheat('heal')
        hp0 = c.snap()['T']['hp']; c.drain()
        if kind == 'blind':
            s.hold(world_to_keys(ex, ez) or {'KeyW'}); time.sleep(0.05); s.press('ShiftLeft', 60); s.release_all()
            tw = time.time(); seen_dash = False
            while time.time() - tw < 1.5:
                q = c.snap()['T']
                if (q['dashT'] or 0) > 0: seen_dash = True
                elif seen_dash: break
                time.sleep(0.02)
        elif kind == 'walk':
            tw = time.time()
            while time.time() - tw < 4:
                q = c.snap()['T']; dd = math.hypot(q['x'] - sh['x'], q['z'] - sh['z'])
                if dd >= cr + R + 0.25 * q['h']: break
                s.hold(world_to_keys(ex, ez) or {'KeyW'}); time.sleep(0.04)
            s.release_all()
        p = c.shot('ringtrial%d_%s' % (len(trials), kind))
        pr = c.proj([[sh['x'], 0, sh['z']], [sh['x'] + sh['r1'], 0, sh['z']]])
        if pr: c.crop(p, pr[0][0], pr[0][1], abs(pr[1][0] - pr[0][0]) * 1.3 + 30, 'ring', 1)
        land = c.snap()['T']; dl = math.hypot(land['x'] - sh['x'], land['z'] - sh['z'])
        # wait for the ring to fire
        tw = time.time(); fired = None; pos_at_fire = None
        while time.time() - tw < 5:
            ev = c.drain()
            for e in ev:
                if e.get('type') == 'telegraphFire' and e.get('id') == g['id']: fired = e
            if fired: break
            q = c.snap()['T']; pos_at_fire = math.hypot(q['x'] - sh['x'], q['z'] - sh['z'])
            time.sleep(0.03)
        time.sleep(0.2); ev = c.drain(); hp1 = c.snap()['T']['hp']
        r = {'n': len(trials), 'mode': kind, 'boss': boss, 'circle_r': cr, 'r0': round(sh['r0'], 2), 'r1': round(sh['r1'], 2), 'R': round(R, 2), 'H': round(T['h'], 2),
             'windup': g['windup'], 'd_start': round(d0, 2), 'd_land': round(dl, 2), 'd_at_fire': round(pos_at_fire, 2) if pos_at_fire else None,
             'in_ring_band_at_fire': (pos_at_fire is not None and pos_at_fire + R > sh['r0'] and pos_at_fire - R < sh['r1']),
             'ring_hit': fired.get('hit') if fired else None, 'hp_lost': round(hp0 - hp1, 1), 'shot': os.path.basename(p)}
        log('   RING', json.dumps(r)); rec('ringtrial', **r)
        if kind != 'outside': trials.append(r); mode += 1
        time.sleep(0.3)
    s.release_all()
    return trials

def run(s, c, titan, biome, log, rec, start_auto, args):
    out = {}
    try:
        if titan in ('voltkite', 'briarwick') and not RING_ONLY:
            start_auto(s, c, 5100 + args.seed)
            s.cheat('god', True)
            if titan == 'voltkite':
                out['recast'] = recast_test(s, c, log, rec)
            else:
                out['briar'] = briar_test(s, c, log, rec)
            s.cheat('noSpawns', True); s.cheat('killAll'); time.sleep(1)
            out['model_I'] = titan_shots(s, c, 'model_I', log)
            s.cheat('gatesOpen', 2); s.cheat('level', 16); time.sleep(3.5)
            out['model_III'] = titan_shots(s, c, 'model_III', log)
            s.cheat('gatesOpen', 4); s.cheat('level', 35); time.sleep(4.5)
            if s.screen() != 'play':
                from common import ensure_play
                ensure_play(s, 20)
            out['model_V'] = titan_shots(s, c, 'model_V', log)
    except Exception as e:
        import traceback; log('P5 titan-check ERROR', traceback.format_exc()[-800:]); out['err1'] = str(e)[:300]
    try:
        out['rings'] = ring_trials(s, c, titan, log, rec, start_auto, args)
    except Exception as e:
        import traceback; log('P5 ring ERROR', traceback.format_exc()[-800:]); out['err2'] = str(e)[:300]
    return out
