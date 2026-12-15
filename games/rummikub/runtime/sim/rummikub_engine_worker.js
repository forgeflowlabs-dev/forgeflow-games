/**
 * FFG runtime - sim/rummikub_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/rummikub_engine.js off the main thread so the AI's search never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"plan", table:[[ids]], rack:[ids], melded:bool, level:"expert", seed:int}
 *                                              -> {id, type:"plan", plan:{play, table, played, points, meldPoints}}
 *   page -> worker  {id, cmd:"ping"}           -> {id, type:"ok"}
 *                                              -> {id, type:"error", message}
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.RummikubEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("rummikub_engine.js" + q);
    }
    E = self.FFG.sim.RummikubEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      if (d.cmd === "plan") {
        var rng = E.mulberry32((d.seed | 0) || 1);
        var plan = E.planTurn(d.table, d.rack, !!d.melded, d.level == null ? "casual" : d.level, rng);
        reply({ id: id, type: "plan", plan: plan });
      } else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
