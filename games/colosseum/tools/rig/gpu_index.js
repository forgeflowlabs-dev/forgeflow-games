// GPU speed index (inject with ev.mjs @gpu_index.js): a FIXED synthetic load on
// a separate WebGL2 context in the same page (OffscreenCanvas, so three.js
// state is never touched): 12 full-target draws of a 512x512 fragment shader
// with a fixed 64-step loop, then a 1-pixel readPixels to wait for the GPU.
// The same work every time, so its ms track the Intel chip's throughput for
// this page (clocks, throttling, other clients), independent of the game.
// window.__GI__.once() -> ms;  __GI__.timeline(n) -> per-second [frameMed, gpuTimerMed, indexMs]
(() => {
  if (window.__GI__) return "already";
  const cv = new OffscreenCanvas(512, 512);
  const gl = cv.getContext("webgl2", { antialias: false, powerPreference: "default" });
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, "#version 300 es\nvoid main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.0-1.0,0,1);}"));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, "#version 300 es\nprecision highp float;uniform float k;out vec4 o;void main(){vec2 u=gl_FragCoord.xy/512.0;float a=k;for(int i=0;i<64;i++){a=fract(sin(dot(u,vec2(12.9898,78.233))+a)*43758.5453);}o=vec4(a,u,1);}"));
  gl.linkProgram(pr);
  const uk = gl.getUniformLocation(pr, "k");
  const px = new Uint8Array(4);
  const GI = window.__GI__ = {};
  GI.once = () => {
    gl.useProgram(pr); gl.viewport(0, 0, 512, 512);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    const t0 = performance.now();
    for (let i = 0; i < 12; i++) { gl.uniform1f(uk, i * 0.37); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return +(performance.now() - t0).toFixed(2);
  };
  GI.timeline = async (n = 10) => {
    const R = window.__AUD__, out = [];
    for (let k = 0; k < n; k++) {
      const t0 = performance.now();
      await new Promise((r) => setTimeout(r, 1000));
      const raf = R.raf.filter((t) => t >= t0), iv = []; for (let i = 1; i < raf.length; i++) iv.push(raf[i] - raf[i - 1]);
      iv.sort((a, b) => a - b);
      const g = R.gpu.filter((x) => x[0] >= t0).map((x) => x[1]).sort((a, b) => a - b);
      out.push([Math.round(iv[iv.length >> 1] || 0), Math.round(g[g.length >> 1] || 0), GI.once()]);
    }
    return out;
  };
  GI.once();
  return "gpu index installed";
})();
