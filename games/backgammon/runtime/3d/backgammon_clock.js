/**
 * FFG runtime — 3d/backgammon_clock.js  (ES module)
 * A real backgammon clock: each side gets a bank of time for the WHOLE game (not per turn).
 * Only the side to move is running; stop() when a move is made, start(otherSide) when the
 * opponent's turn begins. Time is measured with performance.now() timestamps (not by counting
 * timer ticks), so throttled/background timers can't make it drift.
 *
 *   const clock = createBackgammonClock({ onTick(state), onFlag(side) });
 *   clock.configure(10 * 60 * 1000);  // ms per side; 0 = untimed
 *   clock.start("w"); ... clock.stop(); clock.start("b");
 *   clock.pause()/resume()            // Esc pause menu (single player)
 *   clock.set(side, ms)               // adopt a remote player's authoritative remaining time
 *   clock.snapshot() -> {w, b}        // live remaining ms
 * onFlag(side) fires once, when the running side's time reaches 0.
 */
export function createBackgammonClock(h) {
  h = h || {};
  let total = 0, ms = { w: 0, b: 0 }, running = null, paused = false, t0 = 0, iv = null, flagged = false;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const live = (side) => ms[side] - (running === side && !paused ? now() - t0 : 0);
  function settle() { if (running && !paused) { const t = now(); ms[running] = Math.max(0, ms[running] - (t - t0)); t0 = t; } }
  function view() { return { enabled: total > 0, w: Math.max(0, live("w")), b: Math.max(0, live("b")), running: paused ? null : running, paused }; }
  function emit() { if (h.onTick) { try { h.onTick(view()); } catch (e) {} } }
  function tick() {
    if (!running || paused) return;
    emit();
    if (live(running) <= 0 && !flagged) {
      flagged = true;
      const side = running;
      settle(); running = null; stopTimer(); emit();
      if (h.onFlag) { try { h.onFlag(side); } catch (e) {} }
    }
  }
  function startTimer() { if (!iv) iv = setInterval(tick, 100); }
  function stopTimer() { if (iv) { clearInterval(iv); iv = null; } }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });

  const api = {
    configure(totalMs) { total = Math.max(0, totalMs | 0); api.reset(); },
    reset() { stopTimer(); ms = { w: total, b: total }; running = null; paused = false; flagged = false; emit(); },
    get enabled() { return total > 0; },
    get total() { return total; },
    /** start `side`'s clock (stops whichever was running) */
    start(side) {
      if (!total) return;
      settle(); running = side; paused = false; flagged = false; t0 = now(); startTimer(); emit();
    },
    /** stop the running clock (a move was made / the game ended); remaining time is kept */
    stop() { settle(); running = null; paused = false; stopTimer(); emit(); },
    pause() { if (running && !paused) { settle(); paused = true; emit(); } },
    resume() { if (running && paused) { paused = false; t0 = now(); emit(); } },
    get(side) { return Math.max(0, live(side)); },
    set(side, v) { if (!(v >= 0)) return; settle(); ms[side] = Math.min(+v, total * 4); t0 = now(); emit(); },
    snapshot() { return { w: Math.round(Math.max(0, live("w"))), b: Math.round(Math.max(0, live("b"))) }; },
    runningSide() { return paused ? null : running; },
    dispose() { stopTimer(); },
  };
  return api;
}
