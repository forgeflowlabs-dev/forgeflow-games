import sys, time
sys.path.insert(0, r"C:\Users\TestRun\Claude Claw\forgeflow-games\games\blocktooth\_harness")
from common import FLAGS
from playwright.sync_api import sync_playwright
html = r"""<canvas id=c width=640 height=360></canvas><script>
window.n=0; let gl=document.getElementById('c').getContext('webgl2'); window.hasgl=!!gl;
function f(){ window.n++; if(gl){gl.clearColor(Math.random(),0,0,1); gl.clear(gl.COLOR_BUFFER_BIT);} requestAnimationFrame(f);} requestAnimationFrame(f);
window.compile=function(){ if(!gl) return -1; const t=performance.now(); const p=gl.createProgram();
 const vs=gl.createShader(gl.VERTEX_SHADER); gl.shaderSource(vs,'#version 300 es\nin vec4 a; void main(){gl_Position=a;}'); gl.compileShader(vs);
 const fs=gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(fs,'#version 300 es\nprecision highp float; out vec4 o; uniform float u; void main(){ float s=0.; for(int i=0;i<64;i++){ s+=sin(u*float(i)); } o=vec4(s); }'); gl.compileShader(fs);
 gl.attachShader(p,vs); gl.attachShader(p,fs); gl.linkProgram(p); gl.getProgramParameter(p, gl.LINK_STATUS); return performance.now()-t; };
</script>"""
with sync_playwright() as p:
    b = p.chromium.launch(channel="chrome", headless=False, args=FLAGS)
    pg = b.new_page(viewport={"width": 800, "height": 500}); pg.set_content(html)
    print("hasgl", pg.evaluate("window.hasgl"), flush=True)
    for k in range(4):
        n0 = pg.evaluate("window.n"); t0 = time.time(); time.sleep(5); n1 = pg.evaluate("window.n"); dt = time.time() - t0
        c = pg.evaluate("window.compile()")
        print("window %d: rAF %.1f fps over %.1f s; tiny shader compile+link %.0f ms" % (k, (n1 - n0) / dt, dt, c), flush=True)
    b.close()
