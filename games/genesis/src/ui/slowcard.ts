// GENESIS — stage 1: the one quiet offer when the picture really runs slowly (approved 2026-11-15): after 10 s of play
// under 12 frames a second, the measured rate, one button to try the next lighter setting and one to keep this one.
// Nothing changes without the click; 'keep' is remembered on this device.

import type { QualityName } from '../render/quality.ts';

export const SLOW_FPS = 12;
export const SLOW_WINDOW_MS = 10_000;
/** the world settles (shaders, terrain) before anything is measured */
export const SETTLE_MS = 15_000;
/** a gap this long is not a slow picture: a tab switched, a save, a load */
const GAP_MS = 3000;

const LIGHTER: Partial<Record<QualityName, QualityName>> = { cinematic: 'ultra', ultra: 'high', high: 'medium', medium: 'low' };
const KEY = 'genesis.slowcard.kept';

/** counts the frames of real play; says the rate once 10 s of it ran under SLOW_FPS */
export class SlowWatch {
  private since = -1;
  private last = -1;
  private start = -1;
  private frames = 0;
  frame(now: number, playing: boolean): number | null {
    const gap = this.last < 0 || now - this.last > GAP_MS;
    this.last = now;
    if (!playing || gap) { this.since = playing ? now : -1; this.start = -1; return null; }
    if (this.since < 0) this.since = now;
    if (now - this.since < SETTLE_MS) return null;
    if (this.start < 0) { this.start = now; this.frames = 0; return null; }
    this.frames++;
    const t = now - this.start;
    if (t < SLOW_WINDOW_MS) return null;
    const fps = (this.frames * 1000) / t;
    this.start = now;
    this.frames = 0;
    return fps < SLOW_FPS ? fps : null;
  }
}

export interface SlowCardDeps {
  /** the preset on screen ('' unknown, or forced by the page's address) */
  preset(): QualityName | '';
  /** the player chose the lighter one */
  choose(q: QualityName): void;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export class SlowCard {
  readonly watch = new SlowWatch();
  private box: HTMLElement | null = null;
  private parent: HTMLElement;
  private deps: SlowCardDeps;
  constructor(parent: HTMLElement, deps: SlowCardDeps) { this.parent = parent; this.deps = deps; }

  /** every rendered frame */
  frame(now: number, playing: boolean): void {
    const fps = this.watch.frame(now, playing && !this.box);
    if (fps !== null) this.offer(fps);
  }

  offer(fps: number): void {
    const now = this.deps.preset();
    const next = now ? LIGHTER[now] : undefined;
    if (!now || !next || this.box) return;
    try { if ((localStorage.getItem(KEY) ?? '').split(',').includes(now)) return; } catch { /* asked */ }
    const box = document.createElement('div');
    box.id = 'gn-slowcard';
    box.setAttribute('role', 'status');
    box.style.cssText = 'position:fixed;left:14px;bottom:76px;z-index:600;max-width:min(330px,calc(100vw - 28px));box-sizing:border-box;padding:11px 13px 10px;border-radius:8px;'
      + 'background:rgba(14,16,20,.9);border:1px solid rgba(214,178,94,.4);color:#ece6d6;font:13px/1.4 var(--gn-sans,system-ui,sans-serif);pointer-events:auto';
    const p = document.createElement('div');
    p.textContent = `The picture is running at ${Math.max(1, Math.round(fps))} frames a second on ${cap(now)}.`;
    p.style.cssText = 'margin:0 0 8px';
    const button = (text: string, run: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      b.style.cssText = 'margin:0 8px 0 0;padding:4px 12px;border-radius:5px;border:1px solid rgba(214,178,94,.6);background:rgba(214,178,94,.12);color:#ece6d6;font:inherit;cursor:pointer';
      b.addEventListener('click', () => { run(); box.remove(); this.box = null; });
      return b;
    };
    box.append(p, button(`Try ${cap(next)}`, () => this.deps.choose(next)), button(`Keep ${cap(now)}`, () => {
      try { localStorage.setItem(KEY, [localStorage.getItem(KEY), now].filter(Boolean).join(',')); } catch { /* asked again next time */ }
    }));
    this.box = box;
    this.parent.appendChild(box);
  }
}
