# critic env probe: trivial WebGL rAF under variants (headed/headless, priority raise of OUR chrome tree only)
import sys, time, subprocess
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness")
from common import FLAGS
from playwright.sync_api import sync_playwright
import psutil
html = r"""<canvas id=c width=640 height=360></canvas><script>
window.n=0; let gl=document.getElementById('c').getContext('webgl2'); window.hasgl=!!gl;
function f(){ window.n++; if(gl){gl.clearColor(Math.random(),0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);} requestAnimationFrame(f);} requestAnimationFrame(f);
</script>"""
variant = sys.argv[1]
extra = sys.argv[2:]
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=(variant == 'headless'), args=FLAGS + extra)
    pg = b.new_page(viewport={"width": 800, "height": 500}); pg.set_content(html)
    if 'prio' in variant:
        me = psutil.Process()
        n = 0
        for c in me.children(recursive=True):
            try:
                if 'chrome' in c.name().lower():
                    c.nice(psutil.HIGH_PRIORITY_CLASS if variant == 'priohigh' else psutil.ABOVE_NORMAL_PRIORITY_CLASS); n += 1
            except Exception as e: pass
        print('raised', n, flush=True)
    for k in range(3):
        n0 = pg.evaluate("window.n"); t0 = time.time(); time.sleep(4); n1 = pg.evaluate("window.n"); dt = time.time() - t0
        print(variant, extra, "window %d: rAF %.1f fps" % (k, (n1 - n0) / dt), flush=True)
    b.close()
