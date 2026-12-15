/**
 * FFG runtime - sim/backgammon_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/backgammon_engine.js off the main thread so the AI's lookahead never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"turn", p:[24 ints], bar:[w,b], off:[w,b], side:1|-1, dice:[a,b], dl?:[...], level:"expert"|{custom}}
 *                                              -> {id, type:"turn", moves:[{from,to,die,hit}], score, count}
 *   page -> worker  {id, cmd:"cube", p, bar, off, side, mode:"double"|"take", cube:{value,owner}}
 *                                              -> {id, type:"cube", yes:bool, prob}
 *   page -> worker  {id, cmd:"ping"}           -> {id, type:"ok"}
 *                                              -> {id, type:"error", message}
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.BackgammonEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("backgammon_engine.js" + q);
    }
    E = self.FFG.sim.BackgammonEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      var s = E.fromArrays(d.p, d.bar, d.off);
      if (d.cmd === "turn") {
        var r = E.chooseTurn(s, d.side, d.dice, d.level == null ? "casual" : d.level, { dl: d.dl });
        reply({ id: id, type: "turn", moves: r.moves, score: r.score, count: r.count });
      } else if (d.cmd === "cube") {
        var prob = E.winProb(s, d.side);
        var yes = d.mode === "double" ? E.shouldDouble(s, d.side, d.cube) : E.shouldTake(s, d.side);
        reply({ id: id, type: "cube", yes: !!yes, prob: prob });
      } else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
