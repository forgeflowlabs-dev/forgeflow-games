/**
 * FFG runtime - sim/chess_engine_worker.js   (classic Web Worker, NOT a module)
 *
 * Runs sim/chess_engine.js off the main thread so a deep search never freezes the 3D scene.
 * The search is synchronous inside the worker: the caller cancels by worker.terminate().
 *
 * Loads the engine with importScripts("chess_engine.js" + self.location.search) so the page's
 * "?v=" cache-buster (put on the worker URL) propagates. If the engine was already inlined in
 * front of this file (Blob-worker fallback) nothing is imported.
 *
 * Protocol - every message is a plain object:
 *   worker -> page   {type:"ready"}                               once, after the engine loaded
 *   page -> worker   {id, cmd:"newgame"}                     ->   {id, type:"ok"}
 *   page -> worker   {id, cmd:"search", moves:[[from,to,promo|null],...],   // whole game from the standard start
 *                      level:"master" | {custom params}, movetime?:ms, depth?:n, nodes?:n}
 *                                                              ->   {id, type:"info", depth, score, mate, nodes, nps, pv:[{from,to,promotion}]}  (0..n times)
 *                                                              ->   {id, type:"bestmove", from, to, promotion, score, mate, depth, nodes, nps, book, pv}
 *                                                                   from = to = -1 when the side to move has no legal move
 *                                                              ->   {id, type:"error", message}  (illegal move in `moves`, bad level, ...)
 *   page -> worker   {id, cmd:"levels"}                      ->   {id, type:"levels", order:[...], levels:{...}}
 * Squares are 0..63 (a1=0, h8=63); promotion letters are 'Q','R','B','N' or null.
 */
(function () {
  "use strict";

  var ENGINE = null, eng = null;

  function loadEngine() {
    if (self.FFG && self.FFG.sim && self.FFG.sim.ChessEngine) return self.FFG.sim.ChessEngine;
    var q = (self.location && self.location.search) ? self.location.search : "";
    importScripts("chess_engine.js" + q);
    return self.FFG && self.FFG.sim ? self.FFG.sim.ChessEngine : null;
  }

  function reply(msg) { self.postMessage(msg); }
  function fail(id, e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }

  function onMessage(ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!eng) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "newgame") {
        eng.newGame();
        reply({ id: id, type: "ok" });
      } else if (d.cmd === "levels") {
        reply({ id: id, type: "levels", order: ENGINE.LEVEL_ORDER, levels: ENGINE.LEVELS });
      } else if (d.cmd === "search") {
        eng.setPosition(d.moves || []);                      // throws on an illegal move
        var r = eng.search({
          level: d.level == null ? "grandmaster" : d.level,
          movetime: d.movetime, depth: d.depth, nodes: d.nodes,
          onInfo: function (i) {
            reply({ id: id, type: "info", depth: i.depth, score: i.score, mate: i.mate, nodes: i.nodes, nps: i.nps, pv: i.pv });
          }
        });
        if (!r || r.from < 0) reply({ id: id, type: "bestmove", from: -1, to: -1 });
        else reply({ id: id, type: "bestmove", from: r.from, to: r.to, promotion: r.promotion, score: r.score, mate: r.mate,
                     depth: r.depth, nodes: r.nodes, nps: r.nps, book: r.book, pv: r.pv });
      } else {
        throw new Error("unknown cmd: " + d.cmd);
      }
    } catch (e) {
      fail(id, e);
    }
  }

  var loadError = "";
  self.onmessage = onMessage;            // always answer, so a failed load surfaces as {type:"error"} per request
  try {
    ENGINE = loadEngine();
    if (!ENGINE) throw new Error("chess_engine.js did not register FFG.sim.ChessEngine");
    eng = ENGINE.createEngine({ hashMB: 16 });
    reply({ type: "ready" });
  } catch (e) {
    loadError = "engine load failed: " + String(e && e.message ? e.message : e);
    reply({ type: "error", message: loadError });
  }
})();
