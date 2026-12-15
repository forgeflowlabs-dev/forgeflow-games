/**
 * FFG runtime — 3d/backgammon_engine_client.js  (ES module)
 * Runs the backgammon engine in a Web Worker so a deep search never freezes the 3D scene.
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
    p.resolve(d.type === "error" ? null : d);
  }
  async function makeBlobWorker() {
    const [eng, wrk] = await Promise.all([
      fetch(simBase + "backgammon_engine.js" + query).then((r) => r.text()),
      fetch(simBase + "backgammon_engine_worker.js" + query).then((r) => r.text()),
    ]);
    blobUrl = URL.createObjectURL(new Blob(["self.importScripts=function(){};\n" + eng + "\n;\n" + wrk], { type: "text/javascript" }));
    return new Worker(blobUrl);
  }
  function spawn() {
    if (worker || broken) return ready;
    if (typeof Worker === "undefined") { broken = true; return Promise.resolve(false); }
    ready = new Promise(async (resolve) => {
      let w = null;
      try { w = new Worker(simBase + "backgammon_engine_worker.js" + query); }
      catch (e) { try { w = await makeBlobWorker(); } catch (e2) { broken = true; resolve(false); return; } }
      worker = w; w.onmessage = onMessage;
      w.onerror = (e) => {
        try { console.warn("[backgammon-engine] worker error:", e && (e.message || e)); } catch (x) {}
        try { w.terminate(); } catch (x) {}
        if (worker === w) worker = null;
        broken = true; failAll(null); resolve(false);
      };
      resolve(true);
    });
    return ready;
  }
  function loadLocal() {   // main-thread engine (classic script exposes FFG.sim.BackgammonEngine)
    if (localEngine) return Promise.resolve(localEngine);
    if (window.FFG && window.FFG.sim && window.FFG.sim.BackgammonEngine) return Promise.resolve((localEngine = window.FFG.sim.BackgammonEngine));
    return new Promise((resolve) => {
      const s = document.createElement("script"); s.src = simBase + "backgammon_engine.js" + query;
      s.onload = () => { localEngine = (window.FFG && window.FFG.sim && window.FFG.sim.BackgammonEngine) || null; resolve(localEngine); };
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
  const arr = (o) => ({ p: Array.from(o.p), bar: o.bar.slice(), off: o.off.slice() });
  function turn(o) {
    return call(Object.assign({ cmd: "turn", side: o.side, dice: o.dice, dl: o.dl, level: o.level }, arr(o)), (E) => {
      const s = E.fromArrays(o.p, o.bar, o.off), r = E.chooseTurn(s, o.side, o.dice, o.level, { dl: o.dl });
      return { type: "turn", moves: r.moves, score: r.score, count: r.count };
    });
  }
  function cube(o) {
    return call(Object.assign({ cmd: "cube", side: o.side, mode: o.mode, cube: o.cube }, arr(o)), (E) => {
      const s = E.fromArrays(o.p, o.bar, o.off);
      return { type: "cube", yes: o.mode === "double" ? E.shouldDouble(s, o.side, o.cube) : E.shouldTake(s, o.side), prob: E.winProb(s, o.side) };
    });
  }
  function cancel() { if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = null; } failAll(undefined); }
  function newGame() {}
  function dispose() { cancel(); if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; } }
  return { turn, cube, cancel, newGame, dispose, get usingWorker() { return !!worker && !broken; } };
}
