// Injected into the page BEFORE any game code (Page.addScriptToEvaluateOnNewDocument).
// Passive telemetry only: it reads timings and counters, it never changes what
// the game does. Everything lands on window.__AUD__ and is pulled out over CDP.
(() => {
  if (window.__AUD__) return;
  const R = window.__AUD__ = {
    raf: [],        // rAF timestamps (ms) — one per frame the main thread produced
    work: [],       // JS ms spent inside the frame's rAF callbacks (CPU side of a frame)
    steps: [],      // fixed sim steps the game ran in that frame
    gpu: [],        // [t, gpuMs] from EXT_disjoint_timer_query_webgl2, when available
    long: [],       // long tasks  [start, duration]
    loaf: [],       // long animation frames with script attribution
    marks: {},      // named moments, ms since navigation start
    ev: [],         // [t, kind, detail] — sim events, state changes, counter changes
    net: 0,
  };
  const mark = (k) => { if (!(k in R.marks)) R.marks[k] = performance.now(); };
  const ev = (kind, detail) => R.ev.push([+performance.now().toFixed(1), kind, detail]);

  // Every shader program link, timestamped (passive wrapper: calls straight
  // through). renderer.info.programs only shows the live COUNT, which hides a
  // program destroyed and re-linked between two samples.
  R.links = [];
  for (const C of [window.WebGL2RenderingContext, window.WebGLRenderingContext]) {
    if (!C || !C.prototype.linkProgram || C.prototype.linkProgram.__aud) continue;
    const orig = C.prototype.linkProgram;
    const wrapped = function (prog) { R.links.push(+performance.now().toFixed(1)); return orig.call(this, prog); };
    wrapped.__aud = true;
    C.prototype.linkProgram = wrapped;
  }

  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) R.long.push([+e.startTime.toFixed(1), +e.duration.toFixed(1)]); }).observe({ type: "longtask", buffered: true }); } catch (e) { R.marks.noLongtask = 1; }
  try {
    new PerformanceObserver((l) => {
      for (const e of l.getEntries()) {
        R.loaf.push({
          s: +e.startTime.toFixed(1), d: +e.duration.toFixed(1), block: +e.blockingDuration.toFixed(1),
          render: +(e.renderStart ? e.renderStart - e.startTime : 0).toFixed(1),
          scripts: (e.scripts || []).map((x) => ({
            d: +x.duration.toFixed(1), src: (x.sourceURL || "").split("/").slice(-2).join("/").split("?")[0],
            fn: x.sourceFunctionName || "", inv: x.invoker || "", type: x.invokerType || "",
            layout: +(x.forcedStyleAndLayoutDuration || 0).toFixed(1),
          })).filter((x) => x.d >= 2),
        });
      }
    }).observe({ type: "long-animation-frame", buffered: true });
  } catch (e) { R.marks.noLoaf = 1; }

  let stepCount = 0, t0 = 0, hooked = false, gl = null, ext = null, q = null, pending = [];
  let last = { dpr: 0, programs: 0, textures: 0, geometries: 0, state: null, phase: null, calls: 0 };

  // HEAD of the frame: registered first, so it runs before the game's callback.
  function head(ts) {
    requestAnimationFrame(head);
    R.raf.push(+ts.toFixed(2));
    t0 = performance.now();
    if (ext && gl && !q) {
      try { q = gl.createQuery(); gl.beginQuery(ext.TIME_ELAPSED_EXT, q); } catch (e) { ext = null; q = null; }
    }
  }
  requestAnimationFrame(head);

  // TAIL of the frame: registered after the game exists, so it runs after it.
  function tail() {
    requestAnimationFrame(tail);
    R.work.push(+(performance.now() - t0).toFixed(2));
    R.steps.push(stepCount); stepCount = 0;
    if (q && gl) {
      try { gl.endQuery(ext.TIME_ELAPSED_EXT); pending.push([performance.now(), q]); } catch (e) { /* lost */ }
      q = null;
      while (pending.length) {
        const [t, pq] = pending[0];
        if (!gl.getQueryParameter(pq, gl.QUERY_RESULT_AVAILABLE)) { if (pending.length > 8) { gl.deleteQuery(pq); pending.shift(); continue; } break; }
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) R.gpu.push([+t.toFixed(1), +(gl.getQueryParameter(pq, gl.QUERY_RESULT) / 1e6).toFixed(2)]);
        gl.deleteQuery(pq); pending.shift();
      }
    }
    const G = window.__FFG3D__;
    if (!G) return;
    const r = G.renderer, info = r.info;
    const dpr = +r.getPixelRatio().toFixed(3);
    if (dpr !== last.dpr) { ev("dpr", dpr); last.dpr = dpr; }
    const pr = info.programs ? info.programs.length : 0;
    if (pr !== last.programs) { ev("programs", pr); last.programs = pr; }
    if (info.memory.textures !== last.textures) { ev("textures", info.memory.textures); last.textures = info.memory.textures; }
    if (info.memory.geometries !== last.geometries) { ev("geometries", info.memory.geometries); last.geometries = info.memory.geometries; }
    last.calls = info.render.calls; last.tris = info.render.triangles;
    const m = G.match;
    const st = m ? m.state : null;
    if (st !== last.state) { ev("match", st); last.state = st; if (st) mark("first_" + st); }
    const p = m && m.player;
    const ph = p ? p.phase : null;
    if (ph !== last.phase) { ev("pphase", ph); last.phase = ph; }
    if (m && m.combat && !m.combat.__aud) {
      m.combat.__aud = true;
      const emit = m.combat.emit.bind(m.combat);
      m.combat.emit = (type, data) => { ev("sim", type); return emit(type, data); };
    }
  }

  const iv = setInterval(() => {
    const G = window.__FFG3D__;
    if (G && !hooked) {
      hooked = true; mark("ffg");
      // One crowd.update per fixed sim step -> an exact count of steps per frame.
      const cu = G.crowd.update.bind(G.crowd);
      G.crowd.update = (dt) => { stepCount++; return cu(dt); };
      try {
        gl = G.renderer.getContext();
        ext = gl.getExtension("EXT_disjoint_timer_query_webgl2");
        R.marks.gpuTimer = ext ? 1 : 0;
      } catch (e) { ext = null; }
      requestAnimationFrame(tail);
    }
    if (G && !R.marks.title && document.querySelector("#hud button")) mark("title");
    if (!document.getElementById("cl-bar") && document.readyState === "complete") mark("loaderGone");
  }, 25);
  R.snapshotCounters = () => ({ ...last });
})();
