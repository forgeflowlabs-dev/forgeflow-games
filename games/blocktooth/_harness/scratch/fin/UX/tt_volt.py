# SCRATCH (UX lane): VOLT-KITE turntable metrics per palette via VIEW's tt.js, on OUR dev server (:5402), real Chrome.
import base64, json, os, sys
from playwright.sync_api import sync_playwright
OUT = os.path.join(os.path.dirname(__file__), 'tt', sys.argv[1] if len(sys.argv) > 1 else 'run')
os.makedirs(OUT, exist_ok=True)
with sync_playwright() as pw:
    b = pw.chromium.launch(channel='chrome', headless=False, args=['--use-angle=d3d11'])
    p = b.new_page(viewport={'width': 800, 'height': 600})
    p.goto('http://localhost:5402/_harness/scratch/tp/VIEW/tt_blank.html' if False else 'http://localhost:5402/?dev=1&nomenu=1')
    p.wait_for_timeout(3000)
    res = {}
    for pal in (0, 1, 2):
        r = p.evaluate("""async (pal) => { const m = await import('/_harness/scratch/tp/VIEW/tt.js');
            const o = await m.turntable({ ids: ['voltkite'], palette: pal, bg: '#e8edf2' });
            return { metrics: o.metrics.voltkite, img: o.images.voltkite.gamecam, q34: o.images.voltkite.q34 }; }""", pal)
        res[pal] = r['metrics']
        for k in ('img', 'q34'):
            open(os.path.join(OUT, 'pal%d_%s.png' % (pal, k)), 'wb').write(base64.b64decode(r[k].split(',')[1]))
    print(json.dumps({k: {v: res[k][v] for v in ('gamecam', 'q34')} for k in res}, indent=1))
    b.close()
