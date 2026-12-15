/**
 * FFG runtime — 3d/mahjong_engine_client.js  (ES module)
 * Runs the mahjong engine in a Web Worker so a winning-line search never freezes the 3D scene.
 * The hint must ALWAYS answer, so there are three fallbacks:
 *   1. normal path: new Worker(sameOriginUrl)
 *   2. worker URL blocked (cross-origin / CSP): fetch the engine + worker text and run a Blob worker
 *   3. no workers at all, a worker error, or a hard timeout: search on the main thread with a short budget
 */
export function createEngineClient(opts) {
  const simBase = opts.simBase;            // absolute URL of the sim/ folder
  const query = opts.query || "";          // "?v=..." cache-buster
  const HARD_TIMEOUT_MS = opts.hardTimeoutMs || 12000;
  let worker = null, ready = null, seq = 0, broken = false, blobUrl = null, localEngine = null;
  const pending = new Map();

  function failAll(v) { for (const [, p] of pending) { clearTimeout(p.timer); p.resolve(v); } pending.clear(); }
  function onMessage(ev) {
    const d = ev.data || {}; if (d.type === "ready") return;
    const p = pending.get(d.id); if (!p) return;
    clearTimeout(p.timer); pending.delete(d.id);
    p.resolve(d.type === "error" ? null : d);
  }
  async function makeBlobWorker() {
    const [eng, wrk] = await Promise.all([
      fetch(simBase + "mahjong_engine.js" + query).then((r) => r.text()),
      fetch(simBase + "mahjong_engine_worker.js" + query).then((r) => r.text()),
    ]);
    blobUrl = URL.createObjectURL(new Blob(["self.importScripts=function(){};\n" + eng + "\n;\n" + wrk], { type: "text/javascript" }));
    return new Worker(blobUrl);
  }
  function spawn() {
    if (worker || broken) return ready;
    if (typeof Worker === "undefined") { broken = true; return Promise.resolve(false); }
    ready = new Promise(async (resolve) => {
      let w = null;
      try { w = new Worker(simBase + "mahjong_engine_worker.js" + query); }
      catch (e) { try { w = await makeBlobWorker(); } catch (e2) { broken = true; resolve(false); return; } }
      worker = w; w.onmessage = onMessage;
      w.onerror = (e) => {
        try { console.warn("[mahjong-engine] worker error:", e && (e.message || e)); } catch (x) {}
        try { w.terminate(); } catch (x) {}
        if (worker === w) worker = null;
        broken = true; failAll(null); resolve(false);
      };
      resolve(true);
    });
    return ready;
  }
  function loadLocal() {   // main-thread engine (classic script exposes FFG.sim.MahjongEngine)
    if (localEngine) return Promise.resolve(localEngine);
    if (window.FFG && window.FFG.sim && window.FFG.sim.MahjongEngine) return Promise.resolve((localEngine = window.FFG.sim.MahjongEngine));
    return new Promise((resolve) => {
      const s = document.createElement("script"); s.src = simBase + "mahjong_engine.js" + query;
      s.onload = () => { localEngine = (window.FFG && window.FFG.sim && window.FFG.sim.MahjongEngine) || null; resolve(localEngine); };
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }

  /** o: {p,bar,off,side,dice,dl?,level} -> {moves, score, count} | undefined (cancelled) | null (failed) */
  async function call(msg, fallback) {
    const ok = await spawn();
    if (ok && worker) {
      const id = ++seq, w = worker;
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => { try { w.terminate(); } catch (e) {} if (worker === w) worker = null; failAll(null); }, HARD_TIMEOUT_MS);
        pending.set(id, { resolve, timer });
        try { w.postMessage(Object.assign({ id }, msg)); } catch (e) { clearTimeout(timer); pending.delete(id); resolve(null); }
      });
      if (result === undefined) return undefined;   // cancelled by the caller
      if (result) return result;
    }
    const E = await loadLocal();     // fallback: main thread (the lookahead is bounded, so the page stays responsive)
    if (!E) return null;
    return fallback(E);
  }
  const pack = (o) => ({ layout: o.layout, kind: Array.from(o.kind), live: Array.from(o.live), maxNodes: o.maxNodes, timeMs: o.timeMs, restarts: o.restarts, seed: o.seed });
  /** o: {layout, kind, live, maxNodes?, timeMs?} -> {result:"win"|"lost"|"unknown", line, nodes} | undefined (cancelled) | null (failed) */
  function solve(o) {
    return call(Object.assign({ cmd: "solve" }, pack(o)), (E) => {
      const r = E.solve(E.fromArrays(o.layout, o.kind, o.live), { maxNodes: Math.min(o.maxNodes || 20000, 20000), timeMs: o.timeMs || 150, restarts: o.restarts });
      return { type: "solve", result: r.result, line: r.line, nodes: r.nodes };
    });
  }
  /** -> {a, b, proven, result, line} | {none:true} | undefined | null */
  function hint(o) {
    return call(Object.assign({ cmd: "hint" }, pack(o)), (E) => {
      const h = E.hint(E.fromArrays(o.layout, o.kind, o.live), { maxNodes: Math.min(o.maxNodes || 20000, 20000), timeMs: o.timeMs || 150 });
      return h ? { type: "hint", a: h.a, b: h.b, proven: !!h.proven, result: h.result, line: h.line || null } : { type: "hint", none: true };
    });
  }
  function cancel() { if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = null; } failAll(undefined); }
  function newGame() {}
  function dispose() { cancel(); if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; } }
  return { solve, hint, cancel, newGame, dispose, get usingWorker() { return !!worker && !broken; } };
}
