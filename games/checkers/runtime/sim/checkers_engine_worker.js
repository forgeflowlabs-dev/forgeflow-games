/**
 * FFG runtime - sim/checkers_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/checkers_engine.js off the main thread so a deep search never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"newgame"}                                   -> {id, type:"ok"}
 *   page -> worker  {id, cmd:"search", b:[64 ints], side:1|-1, half:n, hist:[[key,count],...],
 *                    level:"expert"|{custom}, movetime?:ms, depth?:n}
 *                                                                         -> {id, type:"bestmove", path:[sq...]|null, score, depth, nodes, ms,
 *                                                                              scores:[{path,score}]}
 *                                                                         -> {id, type:"error", message}
 * Squares are 0..63 (y*8 + x).
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.CheckersEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("checkers_engine.js" + q);
    }
    E = self.FFG.sim.CheckersEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }

  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "newgame") { E.resetSearch(); reply({ id: id, type: "ok" }); return; }
      if (d.cmd !== "search") throw new Error("unknown cmd: " + d.cmd);
      var st = { b: Int8Array.from(d.b), side: d.side, half: d.half | 0, h1: 0, h2: 0 };
      E.rehash(st);
      var hist = new Map(d.hist || []);
      var r = E.search(st, { level: d.level == null ? "casual" : d.level, movetime: d.movetime, depth: d.depth, history: hist });
      reply({
        id: id, type: "bestmove", path: r.move ? r.move.path : null, score: r.score, depth: r.depth, nodes: r.nodes, ms: r.ms,
        scores: (r.rootScores || []).map(function (x) { return { path: x.mv.path, score: x.score }; }),
      });
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
