// GENESIS — resizing the window without reallocating every full-screen buffer on every event (stage 1, `?resizegate=0` off).
//
// Dragging a window's edge sends a resize event a frame; each one threw away and made anew some thirty full-screen targets
// (up to ~400 MB on Ultra): a stall per event, and the picture froze while the edge moved. Now the canvas stretches by CSS
// at once (styles.css: it fills the window), the camera takes the new shape at once (nothing looks squashed: the next frame is
// drawn for the new shape into the old buffers), and the buffers are made once, WAIT ms after the last event.

import { perfSwitch } from './perfswitch.ts';

export const RESIZE_GATE = perfSwitch('resizegate');
const WAIT = 150;

export interface SizeSink {
  /** the new shape, now: CSS size and camera aspect, no buffers */
  shape(cssW: number, cssH: number): void;
  /** the buffers at the new size */
  size(cssW: number, cssH: number, dpr: number): void;
}

export class ResizeGate {
  private due = Infinity;
  private w = 0; private h = 0; private dpr = 0;
  /** (probes, tests) how often the buffers were made */
  made = 0;
  private readonly sink: SizeSink;
  constructor(sink: SizeSink) { this.sink = sink; }

  /** a window event: the first size is taken at once (boot), later ones when they settle */
  want(w: number, h: number, dpr: number, now: number): void {
    const first = this.w === 0;
    if (!first && w === this.w && h === this.h && dpr === this.dpr) return;
    this.w = w; this.h = h; this.dpr = dpr;
    if (first || !RESIZE_GATE) { this.due = Infinity; this.made++; this.sink.size(w, h, dpr); return; }
    this.sink.shape(w, h);
    this.due = now + WAIT;
  }

  /** once a frame, before drawing */
  tick(now: number): void {
    if (now < this.due) return;
    this.due = Infinity;
    this.made++;
    this.sink.size(this.w, this.h, this.dpr);
  }
}

/** call `f` whenever the page's pixel ratio changes (moved to another screen, browser zoom): no resize event need come */
export function watchPixelRatio(f: () => void): void {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
  const arm = (): void => {
    const m = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`);
    const on = (): void => { m.removeEventListener('change', on); arm(); f(); };
    m.addEventListener('change', on);
  };
  arm();
}
