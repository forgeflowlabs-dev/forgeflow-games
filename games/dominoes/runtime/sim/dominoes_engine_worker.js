/**
 * FFG runtime - sim/dominoes_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/dominoes_engine.js off the main thread so the expert AI's look-ahead never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"move", state:{...full engine state}, seat, level, samples?, timeMs?}
 *                                              -> {id, type:"move", move:{id,end}|null}
 *                   (the worker masks every hidden tile before deciding — the AI never reads other hands)
 *   page -> worker  {id, cmd:"ping"}           -> {id, type:"ok"}
 *                                              -> {id, type:"error", message}
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.DominoesEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("dominoes_engine.js" + q);
    }
    E = self.FFG.sim.DominoesEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      if (d.cmd === "move") {
        var mv = E.chooseMove(d.state, d.seat, d.level == null ? "casual" : d.level, { samples: d.samples, timeMs: d.timeMs });
        reply({ id: id, type: "move", move: mv });
      } else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
