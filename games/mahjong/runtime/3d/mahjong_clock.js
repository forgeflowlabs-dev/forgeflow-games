/**
 * FFG runtime — 3d/mahjong_clock.js  (ES module)
 * The game clock for mahjong solitaire. It always counts UP (your solve time, for records and the "under six minutes"
 * achievement); with a time limit set it also counts the limit DOWN and flags when it runs out.
 * Time is measured with performance.now() stamps (not by counting timer ticks), so throttled or background timers
 * cannot make it drift, and pause()/resume() (Esc menu, hidden tab) stop it exactly.
 *
 *   const clock = createMahjongClock({ onTick(view), onFlag() });
 *   clock.configure(20 * 60 * 1000);   // limit in ms; 0 = no limit (count up only)
 *   clock.start(); clock.pause(); clock.resume(); clock.stop();
 *   clock.elapsed()  -> ms played so far (excludes paused time)
 * view = { elapsed, limit, remaining, running, paused }
 */
export function createMahjongClock(h) {
  h = h || {};
  let limit = 0, acc = 0, t0 = 0, running = false, paused = false, iv = null, flagged = false;
  const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());
  const elapsed = () => acc + (running && !paused ? now() - t0 : 0);
  function view() { const e = elapsed(); return { elapsed: e, limit, remaining: limit ? Math.max(0, limit - e) : 0, running, paused }; }
  function emit() { if (h.onTick) { try { h.onTick(view()); } catch (e) {} } }
  function tick() {
    if (!running || paused) return;
    emit();
    if (limit && elapsed() >= limit && !flagged) {
      flagged = true; acc = limit; running = false; stopTimer(); emit();
      if (h.onFlag) { try { h.onFlag(); } catch (e) {} }
    }
  }
  function startTimer() { if (!iv) iv = setInterval(tick, 200); }
  function stopTimer() { if (iv) { clearInterval(iv); iv = null; } }
  if (typeof document !== "undefined") document.addEventListener("visibilitychange", () => { if (!document.hidden) tick(); });
  const api = {
    configure(ms) { limit = Math.max(0, ms | 0); api.reset(); },
    reset() { stopTimer(); acc = 0; running = false; paused = false; flagged = false; emit(); },
    get limit() { return limit; },
    start() { acc = 0; flagged = false; running = true; paused = false; t0 = now(); startTimer(); emit(); },
    /** freeze the clock for good (the board was cleared or the game ended); the elapsed time is kept */
    stop() { if (running) { acc = elapsed(); running = false; paused = false; stopTimer(); emit(); } },
    pause() { if (running && !paused) { acc += now() - t0; paused = true; emit(); } },
    resume() { if (running && paused) { paused = false; t0 = now(); emit(); } },
    elapsed,
    get running() { return running && !paused; },
    dispose() { stopTimer(); },
  };
  return api;
}
