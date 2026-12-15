// Thronedrift — performance probe + F3 overlay + adaptive quality governor.
// Measures CPU cost (sim ms, render-submit ms), draw calls, triangles and live
// entity counts. The governor only reacts to REAL frame-time pressure: when the
// measured frame interval stays above ~22 ms (under ~45 fps) for 3 s while the
// tab is visible, it steps the quality tier down once (high > medium > low).

const ORDER = ["high", "medium", "low"];

export class Perf {
  constructor(renderer, post, setQuality, getUserQuality) {
    this.renderer = renderer; this.post = post;
    this.setQuality = setQuality; this.getUserQuality = getUserQuality;
    renderer.info.autoReset = false;
    this.simMs = 0; this.renderMs = 0; this.frameMs = 16.7; this.fps = 60;
    this.calls = 0; this.tris = 0; this.slowT = 0; this.stepped = 0;
    this.adaptive = true; this.overlayOn = false; this.el = null; this._acc = 0;
    this.sampleFn = () => ({});
    window.addEventListener("keydown", (e) => {
      if (e.code === "F3") { e.preventDefault(); this.toggle(); }
    });
  }

  frame(dt, simMs, renderMs) {
    const a = 0.08;
    this.simMs += (simMs - this.simMs) * a;
    this.renderMs += (renderMs - this.renderMs) * a;
    const ms = Math.min(250, dt * 1000);
    this.frameMs += (ms - this.frameMs) * a;
    this.fps = 1000 / Math.max(1, this.frameMs);
    this.calls = this.renderer.info.render.calls;
    this.tris = this.renderer.info.render.triangles;
    this.renderer.info.reset();
    // governor: only when the page is actually visible and frames are slow
    this.age = (this.age || 0) + dt;
    if (this.adaptive && !document.hidden && this.age > 8 && dt < 0.2 && this.frameMs > 22) this.slowT += dt; else this.slowT = Math.max(0, this.slowT - dt * 2);
    if (this.slowT > 3) {
      this.slowT = 0;
      const cur = this.post ? this.post.tier : "high";
      const i = ORDER.indexOf(cur);
      if (i >= 0 && i < ORDER.length - 1) { this.stepped++; this.setQuality(ORDER[i + 1]); this.lastStep = ORDER[i + 1]; }
    }
    if (this.overlayOn) { this._acc += dt; if (this._acc > 0.25) { this._acc = 0; this._draw(); } }
  }

  toggle() {
    this.overlayOn = !this.overlayOn;
    if (!this.el) {
      this.el = document.createElement("pre");
      this.el.style.cssText = "position:fixed;left:8px;top:8px;z-index:50;margin:0;padding:8px 10px;font:11px/1.35 Consolas,monospace;color:#9dffb0;background:rgba(0,0,0,.72);border:1px solid #2a6;border-radius:6px;pointer-events:none;white-space:pre";
      document.body.appendChild(this.el);
    }
    this.el.style.display = this.overlayOn ? "block" : "none";
  }

  _draw() {
    const s = this.sampleFn();
    this.el.textContent =
      `FPS ${this.fps.toFixed(0)}  frame ${this.frameMs.toFixed(1)}ms\n` +
      `CPU sim ${this.simMs.toFixed(2)}ms  render-submit ${this.renderMs.toFixed(2)}ms\n` +
      `calls ${this.calls}  tris ${(this.tris / 1000).toFixed(1)}k\n` +
      `quality ${this.post ? this.post.tier : "?"}${this.stepped ? " (auto-lowered x" + this.stepped + ")" : ""}\n` +
      `foes ${s.enemies ?? 0}  proj ${s.proj ?? 0}  parts ${s.parts ?? 0}  decals ${s.decals ?? 0}`;
  }
}
