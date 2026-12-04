/**
 * FFG runtime - sim/mahjong_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/mahjong_engine.js off the main thread so the winning-line search never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"solve", layout, kind:[N ints], live:[N 0/1], maxNodes?, timeMs?, restarts?}
 *                                              -> {id, type:"solve", result:"win"|"lost"|"unknown", line:[[a,b]...]|null, nodes}
 *   page -> worker  {id, cmd:"hint", layout, kind, live, maxNodes?, timeMs?}
 *                                              -> {id, type:"hint", a, b, proven, result, line?}  | {id, type:"hint", none:true}
 *   page -> worker  {id, cmd:"ping"}           -> {id, type:"ok"}
 *                                              -> {id, type:"error", message}
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.MahjongEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("mahjong_engine.js" + q);
    }
    E = self.FFG.sim.MahjongEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      var g = E.fromArrays(d.layout, d.kind, d.live), o = { maxNodes: d.maxNodes, timeMs: d.timeMs, restarts: d.restarts, seed: d.seed };
      if (d.cmd === "solve") {
        var r = E.solve(g, o);
        reply({ id: id, type: "solve", result: r.result, line: r.line, nodes: r.nodes });
      } else if (d.cmd === "hint") {
        var h = E.hint(g, o);
        if (!h) reply({ id: id, type: "hint", none: true }); else reply({ id: id, type: "hint", a: h.a, b: h.b, proven: !!h.proven, result: h.result, line: h.line || null });
      } else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
