/**
 * FFG runtime — 3d/dominoes_engine_client.js  (ES module)
 * Runs the Elysium Realms AI in a Web Worker so the fierce look-ahead never freezes the 3D scene.
 * The AI must ALWAYS move, so there are three fallbacks:
 *   1. normal path: new Worker(sameOriginUrl)
 *   2. worker URL blocked (cross-origin / CSP): fetch the engine + worker text and run a Blob worker
 *   3. no workers at all, a worker error, or a hard timeout: decide on the main thread with a short budget
 */
export function createEngineClient(opts) {
  const simBase = opts.simBase;            // absolute URL of the sim/ folder
  const query = opts.query || "";          // "?v=..." cache-buster
  const HARD_TIMEOUT_MS = opts.hardTimeoutMs || 8000;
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
      fetch(simBase + "elysium_engine.js" + query).then((r) => r.text()),
      fetch(simBase + "elysium_engine_worker.js" + query).then((r) => r.text()),
    ]);
    blobUrl = URL.createObjectURL(new Blob(["self.importScripts=function(){};\n" + eng + "\n;\n" + wrk], { type: "text/javascript" }));
    return new Worker(blobUrl);
  }
  function spawn() {
    if (worker || broken) return ready;
    if (typeof Worker === "undefined") { broken = true; return Promise.resolve(false); }
    ready = new Promise(async (resolve) => {
      let w = null;
      try { w = new Worker(simBase + "elysium_engine_worker.js" + query); }
      catch (e) { try { w = await makeBlobWorker(); } catch (e2) { broken = true; resolve(false); return; } }
      worker = w; w.onmessage = onMessage;
      w.onerror = (e) => {
        try { console.warn("[elysium-engine] worker error:", e && (e.message || e)); } catch (x) {}
        try { w.terminate(); } catch (x) {}
        if (worker === w) worker = null;
        broken = true; failAll(null); resolve(false);
      };
      resolve(true);
    });
    return ready;
  }
  function loadLocal() {   // main-thread engine (classic script exposes FFG.sim.DominoesEngine)
    if (localEngine) return Promise.resolve(localEngine);
    if (window.FFG && window.FFG.sim && window.FFG.sim.ElysiumEngine) return Promise.resolve((localEngine = window.FFG.sim.ElysiumEngine));
    return new Promise((resolve) => {
      const s = document.createElement("script"); s.src = simBase + "elysium_engine.js" + query;
      s.onload = () => { localEngine = (window.FFG && window.FFG.sim && window.FFG.sim.ElysiumEngine) || null; resolve(localEngine); };
      s.onerror = () => resolve(null);
      document.head.appendChild(s);
    });
  }

  /** o: {state, level, timeMs?} -> {plan} | undefined (cancelled) | null (failed) */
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
    const E = await loadLocal();     // fallback: main thread (the look-ahead is time-boxed, so the page stays responsive)
    if (!E) return null;
    return fallback(E);
  }
  function plan(o) {
    return call({ cmd: "plan", state: o.state, level: o.level, timeMs: o.timeMs, seed: o.seed },
      (E) => ({ type: "plan", plan: E.planTurn(o.state, o.level, { timeMs: Math.min(o.timeMs || 600, 600), rand: o.seed != null ? E.rng(o.seed) : undefined }) }));
  }
  function cancel() { if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = null; } failAll(undefined); }
  function dispose() { cancel(); if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; } }
  return { plan, cancel, dispose, get usingWorker() { return !!worker && !broken; } };
}
