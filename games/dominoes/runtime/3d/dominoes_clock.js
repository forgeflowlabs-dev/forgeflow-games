/**
 * FFG runtime — 3d/dominoes_clock.js  (ES module)
 * An optional round clock for the human player: a bank of time for the WHOLE round that only runs on your turns
 * (the computer players are not timed). Measured with performance.now() timestamps, not by counting timer ticks,
 * so throttled background timers can't make it drift.
 *   const clock = createDominoesClock({ onTick(view), onFlag() });
 *   clock.configure(5 * 60 * 1000);   // ms per round; 0 = no clock
 *   clock.start(); clock.stop();      // your turn begins / ends
 *   clock.pause(); clock.resume();    // Esc pause menu
 *   clock.reset();                    // new round: full bank again
 * onFlag() fires once when the running bank reaches 0.
 */
export function createDominoesClock(h) {
  h = h || {};
  let total = 0, ms = 0, running = false, paused = false, t0 = 0, iv = null, flagged = false;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const live = () => ms - (running && !paused ? now() - t0 : 0);
  function settle() { if (running && !paused) { const t = now(); ms = Math.max(0, ms - (t - t0)); t0 = t; } }
  function view() { return { enabled: total > 0, ms: Math.max(0, live()), running: running && !paused, paused }; }
  function emit() { if (h.onTick) { try { h.onTick(view()); } catch (e) {} } }
  function tick() {
    if (!running || paused) return;
    emit();
    if (live() <= 0 && !flagged) { flagged = true; settle(); running = false; stopTimer(); emit(); if (h.onFlag) { try { h.onFlag(); } catch (e) {} } }
  }
  function startTimer() { if (!iv) iv = setInterval(tick, 100); }
  function stopTimer() { if (iv) { clearInterval(iv); iv = null; } }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  const api = {
    configure(totalMs) { total = Math.max(0, totalMs | 0); api.reset(); },
    reset() { stopTimer(); ms = total; running = false; paused = false; flagged = false; emit(); },
    get enabled() { return total > 0; },
    start() { if (!total || flagged) return; settle(); running = true; paused = false; t0 = now(); startTimer(); emit(); },
    stop() { settle(); running = false; paused = false; stopTimer(); emit(); },
    pause() { if (running && !paused) { settle(); paused = true; emit(); } },
    resume() { if (running && paused) { paused = false; t0 = now(); emit(); } },
    get() { return Math.max(0, live()); },
    dispose() { stopTimer(); },
  };
  return api;
}
