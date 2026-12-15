/**
 * FFG runtime — 3d/rummikub_clock.js  (ES module)
 * The optional per-turn timer for the human player. Measured with performance.now() timestamps
 * (not by counting ticks), so a throttled background tab cannot make it drift.
 *
 *   const clock = createTurnClock({ onTick(v), onFlag() });
 *   clock.configure(60);   // seconds per turn; 0 = no timer
 *   clock.start();         // your turn begins      clock.stop();   // your turn ends
 *   clock.pause()/resume() // Esc pause menu
 * onTick({enabled, left (seconds, fractional), total, running}) ~10 times a second; onFlag() once when time runs out.
 */
export function createTurnClock(h) {
  h = h || {};
  let total = 0, left = 0, running = false, paused = false, t0 = 0, iv = null, flagged = false;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const live = () => Math.max(0, left - (running && !paused ? (now() - t0) / 1000 : 0));
  const view = () => ({ enabled: total > 0, left: live(), total, running: running && !paused, paused });
  const emit = () => { if (h.onTick) { try { h.onTick(view()); } catch (e) { /* ignore */ } } };
  function tick() {
    if (!running || paused) return;
    emit();
    if (live() <= 0 && !flagged) { flagged = true; left = 0; running = false; stopTimer(); emit(); if (h.onFlag) { try { h.onFlag(); } catch (e) { /* ignore */ } } }
  }
  const startTimer = () => { if (!iv) iv = setInterval(tick, 100); };
  const stopTimer = () => { if (iv) { clearInterval(iv); iv = null; } };
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  return {
    configure(seconds) { total = Math.max(0, seconds | 0); this.stop(); },
    get enabled() { return total > 0; },
    start() { if (!total) return; left = total; flagged = false; paused = false; running = true; t0 = now(); startTimer(); emit(); },
    stop() { running = false; paused = false; stopTimer(); left = total; flagged = false; emit(); },
    pause() { if (running && !paused) { left = live(); paused = true; emit(); } },
    resume() { if (running && paused) { paused = false; t0 = now(); emit(); } },
    get left() { return live(); },
    dispose() { stopTimer(); },
  };
}
