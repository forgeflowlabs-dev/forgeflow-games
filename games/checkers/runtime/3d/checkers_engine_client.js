/**
 * FFG runtime — 3d/checkers_engine_client.js  (ES module)
 * Runs the checkers engine in a Web Worker so a deep search never freezes the 3D scene.
 * The AI must ALWAYS move, so there are three fallbacks:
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
    p.resolve(d.type === "bestmove" ? d : null);
  }
  async function makeBlobWorker() {
    const [eng, wrk] = await Promise.all([
      fetch(simBase + "checkers_engine.js" + query).then((r) => r.text()),
      fetch(simBase + "checkers_engine_worker.js" + query).then((r) => r.text()),
    ]);
    blobUrl = URL.createObjectURL(new Blob(["self.importScripts=function(){};\n" + eng + "\n;\n" + wrk], { type: "text/javascript" }));
    return new Worker(blobUrl);
  }
  function spawn() {
    if (worker || broken) return ready;
    if (typeof Worker === "undefined") { broken = true; return Promise.resolve(false); }
    ready = new Promise(async (resolve) => {
      let w = null;
      try { w = new Worker(simBase + "checkers_engine_worker.js" + query); }
      catch (e) { try { w = await makeBlobWorker(); } catch (e2) { broken = true; resolve(false); return; } }
      worker = w; w.onmessage = onMessage;
      w.onerror = (e) => {
        try { console.warn("[checkers-engine] worker error:", e && (e.message || e)); } catch (x) {}
        try { w.terminate(); } catch (x) {}
        if (worker === w) worker = null;
        broken = true; failAll(null); resolve(false);
      };
      resolve(true);
    });
    return ready;
  }
  function loadLocal() {   // main-thread engine (classic script exposes FFG.sim.CheckersEngine)
    if (localEngine) return Promise.resolve(localEngine);
    if (window.FFG && window.FFG.sim && window.FFG.sim.CheckersEngine) return Promise.resolve((localEngine = window.FFG.sim.CheckersEngine));
    return new Promise((resolve) => {
      const s = document.createElement("script"); s.src = simBase + "checkers_engine.js" + query;
      s.onload = () => { localEngine = (window.FFG && window.FFG.sim && window.FFG.sim.CheckersEngine) || null; resolve(localEngine); };
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }

  /** o: {b:Int8Array|[64], side, half, hist:[[key,count]], level, movetime?, depth?} -> {path, score, depth, nodes, ms, scores} | null */
  async function search(o) {
    const ok = await spawn();
    if (ok && worker) {
      const id = ++seq, w = worker;
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => { try { w.terminate(); } catch (e) {} if (worker === w) worker = null; failAll(null); }, HARD_TIMEOUT_MS);
        pending.set(id, { resolve, timer });
        try { w.postMessage({ id, cmd: "search", b: Array.from(o.b), side: o.side, half: o.half, hist: o.hist, level: o.level, movetime: o.movetime, depth: o.depth }); }
        catch (e) { clearTimeout(timer); pending.delete(id); resolve(null); }
      });
      if (result === undefined) return undefined;   // cancelled by the caller
      if (result) return result;
    }
    // fallback: main thread, shortened so the page stays responsive
    const E = await loadLocal();
    if (!E) return null;
    const st = { b: Int8Array.from(o.b), side: o.side, half: o.half | 0, h1: 0, h2: 0 }; E.rehash(st);
    const r = E.search(st, { level: o.level, movetime: Math.min(o.movetime || 400, 450), depth: Math.min(o.depth || 8, 8), history: new Map(o.hist || []) });
    return { path: r.move ? r.move.path : null, score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms, scores: (r.rootScores || []).map((x) => ({ path: x.mv.path, score: x.score })) };
  }
  function cancel() { if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = null; } failAll(undefined); }
  function newGame() { if (worker) { try { worker.postMessage({ id: ++seq, cmd: "newgame" }); } catch (e) {} } }
  function dispose() { cancel(); if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; } }
  return { search, cancel, newGame, dispose, get usingWorker() { return !!worker && !broken; } };
}
