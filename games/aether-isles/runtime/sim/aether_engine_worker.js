/**
 * FFG runtime - sim/aether_engine_worker.js   (classic Web Worker, NOT a module)
 * Runs sim/aether_engine.js off the main thread so the AI's thinking never stalls the 3D scene.
 *
 * Protocol (plain objects):
 *   page -> worker  {id, cmd:"move", state:{...full engine state}, seat, kind, level?, rseed}
 *                                              -> {id, type:"move", move:{t,seat,...}}   (no rng: the page adds it with genRng)
 *   page -> worker  {id, cmd:"hint", state, seat} -> {id, type:"move", move|null}
 *   page -> worker  {id, cmd:"ping"}           -> {id, type:"ok"}
 *                                              -> {id, type:"error", message}
 * The state is complete (the engine is a perfect-information model of one table); the page only ever asks the worker
 * to decide for an AI seat, and the AI decides from its own seat's view of the rules.
 */
(function () {
  "use strict";
  var E = null, loadError = "";
  try {
    if (!(self.FFG && self.FFG.sim && self.FFG.sim.AetherEngine)) {
      var q = (self.location && self.location.search) ? self.location.search : "";
      importScripts("aether_engine.js" + q);
    }
    E = self.FFG.sim.AetherEngine;
  } catch (e) { loadError = String(e && e.message ? e.message : e); }
  function reply(m) { self.postMessage(m); }
  self.onmessage = function (ev) {
    var d = (ev && ev.data) || {}, id = d.id;
    try {
      if (!E) throw new Error(loadError || "engine not loaded");
      if (d.cmd === "ping") { reply({ id: id, type: "ok" }); return; }
      if (d.cmd === "move") {
        var s = d.state; if (d.level) s.seats[d.seat].level = d.level;
        reply({ id: id, type: "move", move: E.aiMove(s, d.seat, E.rng(d.rseed >>> 0), d.kind) });
      } else if (d.cmd === "hint") { reply({ id: id, type: "move", move: E.hint(d.state, d.seat) }); }
      else throw new Error("unknown cmd: " + d.cmd);
    } catch (e) { reply({ id: id, type: "error", message: String(e && e.message ? e.message : e) }); }
  };
  reply({ type: "ready" });
})();
