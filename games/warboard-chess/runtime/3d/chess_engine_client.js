/**
 * FFG runtime — 3d/chess_engine_client.js  (ES module)
 * Talks to the chess engine running in a Web Worker so a deep search never freezes
 * the 3D scene. Protocol is defined by sim/chess_engine_worker.js.
 *
 * Resilience (the AI must ALWAYS move):
 *   1. normal path: new Worker(sameOriginUrl)
 *   2. worker URL blocked (cross-origin CDN / CSP): fetch the two scripts and run
 *      them from a Blob worker
 *   3. no workers at all, a worker error, or a hard timeout: call opts.fallback()
 *      (the legacy in-thread search) so the game never stalls.
 * cancel() terminates the worker (the search is synchronous inside it); the next
 * search lazily spawns a fresh one.
 */
export function createEngineClient(opts) {
  const simBase = opts.simBase;                  // absolute URL of the sim/ folder
  const query = opts.query || "";                // "?v=..." cache-buster shared with the other modules
  const fallback = opts.fallback;                // ({moves, level}) -> {from,to,promotion}|null
  const HARD_TIMEOUT_MS = opts.hardTimeoutMs || 20000;

  let worker = null, ready = null, seq = 0, broken = false, blobUrl = null;
  const pending = new Map();                     // id -> {resolve, onInfo, timer}

  function failAll(result) {
    for (const [id, p] of pending) { clearTimeout(p.timer); p.resolve(result); }
    pending.clear();
  }
  function onMessage(ev) {
    const d = ev.data || {};
    if (d.type === "ready") return;
    const p = pending.get(d.id);
    if (!p) return;
    if (d.type === "info") { if (p.onInfo) { try { p.onInfo(d); } catch (e) {} } return; }
    clearTimeout(p.timer); pending.delete(d.id);
    if (d.type === "bestmove") p.resolve(d);
    else p.resolve(null);                        // {type:"error"} -> caller falls back
  }

  async function makeBlobWorker() {
    const [eng, wrk] = await Promise.all([
      fetch(simBase + "chess_engine.js" + query).then((r) => r.text()),
      fetch(simBase + "chess_engine_worker.js" + query).then((r) => r.text()),
    ]);
    // engine is inlined first, so the worker's own importScripts() becomes a no-op
    const src = "self.importScripts=function(){};\n" + eng + "\n;\n" + wrk;
    blobUrl = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    return new Worker(blobUrl);
  }

  function spawn() {
    if (worker || broken) return ready;
    if (typeof Worker === "undefined") { broken = true; return Promise.resolve(false); }
    ready = new Promise(async (resolve) => {
      let w = null;
      try { w = new Worker(simBase + "chess_engine_worker.js" + query); }
      catch (e) { try { w = await makeBlobWorker(); } catch (e2) { broken = true; resolve(false); return; } }
      worker = w;
      w.onmessage = onMessage;
      w.onerror = (e) => {
        try { console.warn("[chess-engine] worker error:", e && (e.message || e)); } catch (x) {}
        try { w.terminate(); } catch (x) {}
        if (worker === w) worker = null;
        broken = true;                            // stop retrying a worker that cannot load
        failAll(null);
        resolve(false);
      };
      resolve(true);
    });
    return ready;
  }

  /** moves: [[from,to,promo|null],...] from the standard start. Resolves with
   * {from,to,promotion,score,depth,nodes,...} or null if the engine couldn't answer. */
  async function search(o) {
    const ok = await spawn();
    if (ok && worker) {
      const id = ++seq;
      const w = worker;
      const result = await new Promise((resolve) => {
        const timer = setTimeout(() => {
          try { w.terminate(); } catch (e) {}
          if (worker === w) worker = null;
          failAll(null);
        }, HARD_TIMEOUT_MS);
        pending.set(id, { resolve, onInfo: o.onInfo, timer });
        try { w.postMessage({ id, cmd: "search", moves: o.moves, level: o.level, movetime: o.movetime, depth: o.depth }); }
        catch (e) { clearTimeout(timer); pending.delete(id); resolve(null); }
      });
      if (result === undefined) return undefined;        // cancelled by the caller — don't fall back
      if (result && result.from != null && result.from >= 0) return result;
      if (result && result.from === -1) return result;   // engine says: no legal moves
    }
    return fallback ? fallback(o) : null;
  }

  function cancel() {
    if (worker) { try { worker.terminate(); } catch (e) {} worker = null; ready = null; }
    failAll(undefined);                           // undefined = cancelled (distinct from null = failed)
  }
  function newGame() { if (worker) { try { worker.postMessage({ id: ++seq, cmd: "newgame" }); } catch (e) {} } }
  function dispose() { cancel(); if (blobUrl) { try { URL.revokeObjectURL(blobUrl); } catch (e) {} blobUrl = null; } }

  return { search, cancel, newGame, dispose, get usingWorker() { return !!worker && !broken; }, get broken() { return broken; } };
}
