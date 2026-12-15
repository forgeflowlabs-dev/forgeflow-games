/**
 * FFG runtime - sim/elysium_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/elysium_engine.js off the main thread so the AI's look-ahead never freezes the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"plan", state:{...engine state}, level, timeMs?, seed?}   -> {id, type:"plan", plan:{x,y,rot,ev,dep,pick}|null}
 *   page -> worker  {id, cmd:"ping"}                                                   -> {id, type:"ok"}
 *                                                                                      -> {id, type:"error", message}
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.ElysiumEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("elysium_engine.js" + q);
    }
    E = self.FFG.sim.ElysiumEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      if (d.cmd === "plan") {
        var plan = E.planTurn(d.state, d.level || "balanced", { timeMs: d.timeMs || 1500, rand: d.seed != null ? E.rng(d.seed) : undefined });
        reply({ id: id, type: "plan", plan: plan });
      } else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
