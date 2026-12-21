"""Drives the REAL Harpoon Pop in Chromium and checks every achievement slug unlocks from real game code paths.
Usage: python tests/achievements_browser.py <game_dir>   (needs playwright + internet for the three.js CDN)
Helpers place objects (a wire, a bubble, a stinger) and then step the real game with __hp.advance(); the pop, graze, glass,
item, shield, life, timer and stage-clear code is the game's own. STAGED = a counter was preset (combo, score, lives) or the
stage was emptied to trigger the real levelClear(); the unlock itself still comes from the game's call site.
"""
import functools, http.server, json, sys, threading
from playwright.sync_api import sync_playwright

GAME = sys.argv[1] if len(sys.argv) > 1 else '.'
ARGS = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required']


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass


srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=GAME))
threading.Thread(target=srv.serve_forever, daemon=True).start()
URL = f'http://127.0.0.1:{srv.server_address[1]}/index.html'
fails, errors, first = 0, [], {}


def check(name, cond, detail=''):
    global fails
    if not cond: fails += 1
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail != '' else ''), flush=True)


with sync_playwright() as pw:
    b = pw.chromium.launch(args=ARGS)
    page = b.new_page(viewport={'width': 1100, 'height': 700})
    page.on('pageerror', lambda e: errors.append(f'pageerror: {e}'))
    page.goto(URL)
    page.wait_for_function('window.__hp && window.__hp.game', timeout=60000)
    page.evaluate('__hp.setManualClock(true)')
    # one-time JS helpers living in the page
    page.evaluate("""() => {
      const hp = window.__hp, g = hp.game;
      window.T = {
        earned: () => Object.keys(JSON.parse(localStorage.getItem('ffg_ach_harpoon-pop') || '{"earned":{}}').earned),
        run: (sec) => hp.advance(sec, false),
        play: (lv, coop = false) => { hp.newGame(coop); if (lv > 1) hp.loadLevel(lv); hp.advance(2.2, false); },
        wire: (x, owner = 0) => g.harpoons.push({ id: ++g.uid, x, tip: hp.ARENA.b - 46, state: 'rise', kind: 'wire', dead: false, owner }),
        // one calm bubble (no horizontal drift) at (x,y), moving up slowly so it is near its apex when the wire arrives; a parked huge bubble far right keeps the stage from clearing
        bubble: (size, x, y, o = {}) => { const b = g.bubbles[0]; const r = [10, 17, 28, 42, 58][size];
          const nb = Object.assign({}, b, { size, r, x, y, vx: 0, vy: o.vy ?? -60, age: o.age ?? 1, fromSplit: !!o.fromSplit, kind: o.kind || 'normal', dead: false, nearDone: false, id: ++g.uid }); g.bubbles = [nb, Object.assign({}, b, { size: 4, r: 58, x: 900, y: 200, vx: 0, vy: 0, age: 1, kind: 'normal', dead: false, nearDone: true, id: ++g.uid })]; return nb; },
        clearStage: () => { g.bubbles = []; g.pending = []; hp.advance(0.3, false); },
      };
    }""")
    ev = lambda js: page.evaluate(js)
    def step(label, js, expect):
        before = set(ev('T.earned()'))
        ev(js)
        now = set(ev('T.earned()'))
        new = now - before
        for s in expect:
            check(f'{label}: {s}', s in now)
            if s in new: first[s] = label
    # --- the title -> a real solo run
    ev("hp = window.__hp; hp.newGame(false)")
    ev('T.run(2.2)')
    check('run starts in play', ev('__hp.game.state') == 'play', ev('__hp.game.state'))
    # first_pop + first_apex: a wire pops a bubble near its apex (age>0.3, |vy|<85)
    step('wire pops a bubble at its apex', "T.bubble(0, 480, 320); T.wire(480); T.run(0.3)", ['first_pop', 'first_apex'])
    # juggler: five fresh splits popped within half a second of the split
    step('five juggles', "for (let i = 0; i < 5; i++) { T.bubble(0, 480, 320, { fromSplit: true, age: 0.05 }); T.wire(480); T.run(0.25); }", ['juggler'])
    # combos (STAGED: combo counter preset, the pop and the unlock are real)
    for n, slug in ((4, 'combo_5'), (9, 'combo_10'), (19, 'combo_20')):
        step(f'combo preset {n}', f"__hp.game.combo = {n}; __hp.game.comboT = 1.2; T.bubble(0, 480, 320); T.wire(480); T.run(0.3)", [slug])
    # score (STAGED)
    step('score preset', "__hp.game.score = 99990; T.bubble(0, 480, 320); T.wire(480); T.run(0.3)", ['score_100k'])
    # power-ups: all six real kinds through the real applyItem, one with a bubble on top of the diver (daring)
    step('power-up catches', "const p = __hp.game.player; for (const k of ['double','power','gun','slow','shield','life']) __hp.applyItem({ type: k }, p)", ['first_item', 'all_items'])
    step('daring catch', "const p = __hp.game.player; T.bubble(2, p.x, __hp.ARENA.b - 20, { vy: 0 }); __hp.applyItem({ type: 'slow' }, p)", ['daring'])
    # graze: a tiny bubble passes close without touching
    step('graze', "const p = __hp.game.player; p.invuln = 0; __hp.game.nearCd = 0; T.bubble(0, p.x + 28, __hp.ARENA.b - 22, { vy: 0 }); T.run(0.05)", ['first_graze'])
    # shield soaks a hit
    step('force field soaks a hit', "const p = __hp.game.player; p.shield = true; p.invuln = 0; T.bubble(3, p.x, __hp.ARENA.b - 42, { vy: 0 }); T.run(0.05)", ['shield_save'])
    # glass shelf (stage 3 has one) + stinger (stage 3+)
    ev('T.play(3)')
    step('glass shelf broken by a wire', "__hp.game.bubbles.forEach((b) => { b.x = 100; b.y = 400; b.vx = 0; b.vy = 0; }); T.wire(480); T.run(0.4)", ['first_glass'])
    step('stinger shot down', "__hp.game.enemies.push({ id: 9001, x: 700, y: 120, baseY: 120, dir: 0, t: 0, fireT: 99, charge: 0, dying: 0, vy: 0, dead: false }); T.wire(700); T.run(0.6)", ['first_stinger'])
    # losing a life, then the timer
    ev('T.play(1)')
    step('stage timer runs out', "__hp.game.timeLeft = 0.02; T.run(0.2)", ['time_over'])
    # chain reaction: stage 7 has a bomb + five medium bubbles
    ev('T.play(7)')
    step('bomb chain', """const g = __hp.game; const bombs = g.bubbles.filter((b) => b.kind === 'bomb'); const bomb = bombs[0];
      bomb.x = 480; bomb.y = 300; bomb.vx = 0; bomb.vy = -60; bomb.age = 1;
      g.bubbles.filter((b) => b !== bomb).slice(0, 5).forEach((b, i) => { b.x = 480 + [-110, 110, -140, 140, -170][i]; b.y = 300; b.vx = 0; b.vy = -60; });
      T.wire(480); T.run(1.0)""", ['domino'])
    # stage clears: the real levelClear() (STAGED: bubbles removed to trigger it)
    ev('T.play(1)')
    step('stage 1 cleared', "T.clearStage()", ['first_clear'])
    ev('T.play(2, true)')
    step('co-op stage cleared', "T.clearStage()", ['coop_clear'])
    ev('T.play(3)')
    step('last stand (one life)', "__hp.game.players[0].lives = 1; T.clearStage()", ['last_stand'])
    ev('hp = window.__hp; hp.newGame(false); T.run(2.2)')
    step('stages 1-3 in a row, no lives lost', "for (let l = 1; l <= 3; l++) { if (l > 1) { __hp.loadLevel(l); T.run(2.2); } T.clearStage(); }", ['clean_sweep'])
    step('untouchable: stages 1-12', "__hp.newGame(false); T.run(2.2); for (let l = 1; l <= 12; l++) { if (l > 1) { __hp.loadLevel(l); T.run(2.2); } T.clearStage(); }", ['stage_6', 'stage_12', 'untouchable'])
    step('25 clears in total', "for (let l = 13; l <= 24; l++) { __hp.loadLevel(l); T.run(2.2); T.clearStage(); }", ['stage_24', 'clears_25'])
    # online: the quick-match partner joining runs the game's own botJoin path (which starts a co-op game that presents as online)
    ev('__hp.openLobby()')
    before = set(ev('T.earned()'))
    ev('__hp.botJoin()')
    page.wait_for_timeout(2200)
    check('online co-op started', 'online_coop' in set(ev('T.earned()')))
    # the guest path: a real host snapshot after a real clear
    snap_unlocked = page.evaluate("""async () => {
      const m = await import('./achievements.js'); const got = new Set();
      const t = m.createTracker({ unlock: (s) => { got.add(s); return true; }, get: () => 0, bump: () => 1, setMax: () => 0 });
      const hp = window.__hp; hp.newGame(true); T.run(2.2); T.clearStage();
      const S = JSON.parse(JSON.stringify(hp.buildSnap())); t.guestSnap(S);
      return { state: S.s, got: [...got] };
    }""")
    check('guest reads a real host clear snapshot', snap_unlocked['state'] == 'clear' and 'first_clear' in snap_unlocked['got'] and 'coop_clear' in snap_unlocked['got'], json.dumps(snap_unlocked))
    final = set(ev('T.earned()'))
    slugs = [a['slug'] for a in json.load(open(GAME + '/achievements.json'))]
    missing = [s for s in slugs if s not in final]
    check(f'all {len(slugs)} slugs unlocked through the real game', not missing, 'missing: ' + ','.join(missing))
    check('no page errors', not errors, '; '.join(errors[:3]))
    print('first unlocked by:', json.dumps(first))
    b.close()
print('FAILED' if fails else 'harpoon-pop BROWSER ACHIEVEMENTS PASS')
sys.exit(1 if fails else 0)
