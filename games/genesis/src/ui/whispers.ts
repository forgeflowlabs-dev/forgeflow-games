// GENESIS — quiet hints after the opening (stage 1, lane play, G9). Each is one plain line, said once, the first time
// the thing it is about happens: the first prayer, the first heart sign, the first choice, the first age, the first empty
// store of worship, the first new standing. It stands at the foot of the screen for a while and goes by itself; a click on
// it hushes it, "No more hints" hushes them all (kept in this browser). One at a time, never over the opening, the title
// or a wheel in the hand.
//
// `WhisperState` is pure (tests); `Whispers` is the DOM.

import type { SimEvent } from '../sim/types.ts';
import { h, clear } from './dom.ts';

export type WhisperId = 'prayer' | 'heart' | 'choice' | 'age' | 'pool' | 'standing';
export const WHISPERS: Record<WhisperId, string> = {
  prayer: 'They are praying. Answer on the card, or send what they ask for yourself: they will speak of it for days.',
  heart: 'The sign beside a town\'s name is its heart. Click the name to read what they make of you.',
  choice: 'The people have put something to you. Every answer is free, and silence is an answer too.',
  age: 'An age has begun. The Book of Ages keeps it, and what you did in it.',
  pool: 'Your worship is spent. The people give again tomorrow, and the free acts cost nothing.',
  standing: 'More of them know you now. New works are open to you on the wheel.',
};
/** seconds a hint stands, and the least time between two */
export const WHISPER = { life: 16, apart: 12 } as const;
export const WHISPER_KEY = 'genesis.whispers';

/** which hint shows (pure): each once, one at a time, in the order they came */
export class WhisperState {
  seen: Set<string>;
  off: boolean;
  current: WhisperId | null = null;
  private queue: WhisperId[] = [];
  private until = 0;
  private next = 0;

  constructor(saved: { seen?: string[]; off?: boolean } = {}) { this.seen = new Set(saved.seen ?? []); this.off = !!saved.off; }

  /** the thing has happened (again): true when it is new and waits to be said */
  offer(id: WhisperId): boolean {
    if (this.off || this.seen.has(id) || this.queue.includes(id)) return false;
    this.queue.push(id);
    return true;
  }
  /** one frame, `now` in seconds; `hold`: not now (the opening, the title, a tool in the hand). Returns what shows */
  step(now: number, hold: boolean): WhisperId | null {
    if (this.current) {
      if (hold || now >= this.until) { this.current = null; this.next = now + WHISPER.apart; }
      return this.current;
    }
    if (hold || this.off || now < this.next || !this.queue.length) return null;
    this.current = this.queue.shift()!;
    this.seen.add(this.current);
    this.until = now + WHISPER.life;
    return this.current;
  }
  /** a click on it: gone now, and not said again */
  hush(now: number): void { if (this.current) { this.current = null; this.next = now + WHISPER.apart; } }
  hushAll(): void { this.off = true; this.current = null; this.queue = []; }
  save(): { seen: string[]; off: boolean } { return { seen: [...this.seen].sort(), off: this.off }; }
}

/** the event that calls for a hint */
export function whisperOf(e: Pick<SimEvent, 't' | 'data'>): WhisperId | null {
  switch (e.t) {
    case 'prayer.raised': return 'prayer';
    case 'heart': return 'heart';
    case 'moment.open': case 'tower.choice': case 'covenant.offered': return 'choice';
    // (the age of the world's making is the opening's own)
    case 'chronicle.age': { const k = String((e.data as { kind?: string } | undefined)?.kind ?? ''); return k && k !== 'making' && k !== 'plenty' ? 'age' : null; }
    case 'reach.rose': return Number((e.data as { to?: number } | undefined)?.to ?? 2) >= 2 ? 'standing' : null;
    default: return null;
  }
}

export class Whispers {
  readonly root: HTMLDivElement;
  readonly state: WhisperState;
  private drawn: WhisperId | null = null;
  private hadPool = false;

  constructor(parent: HTMLElement) {
    let saved: { seen?: string[]; off?: boolean } = {};
    try { saved = JSON.parse(localStorage.getItem(WHISPER_KEY) ?? '{}') ?? {}; } catch { /* a blocked store: they are said again next visit */ }
    this.state = new WhisperState(saved);
    this.root = h('div', { class: 'gn-whisper', role: 'note' });
    this.root.hidden = true;
    parent.append(this.root);
  }

  /** a sim event (ui/toasts.ts hands them on) */
  note(e: SimEvent): void { const id = whisperOf(e); if (id) this.state.offer(id); }

  /** each HUD frame; `pool`: the worship gathered (null: an unbound world) */
  frame(nowMs: number, hold: boolean, pool: number | null): void {
    if (pool != null) { if (pool >= 5) this.hadPool = true; else if (pool < 1 && this.hadPool) { this.hadPool = false; this.state.offer('pool'); } }
    const before = this.state.seen.size;
    const id = this.state.step(nowMs / 1000, hold);
    if (this.state.seen.size !== before) this.store();
    if (id === this.drawn) return;
    this.drawn = id;
    clear(this.root);
    this.root.hidden = !id;
    if (!id) return;
    this.root.dataset.whisper = id;
    const off = h('button', { class: 'gn-whisper-off', text: 'No more hints', title: 'Hush every hint' });
    const shut = h('button', { class: 'gn-whisper-x', text: '×', title: 'Hush this hint', aria: { label: 'Hush this hint' } });
    off.addEventListener('click', (ev) => { ev.stopPropagation(); this.state.hushAll(); this.store(); });
    shut.addEventListener('click', (ev) => { ev.stopPropagation(); this.state.hush(performance.now() / 1000); });
    this.root.append(h('span', { text: WHISPERS[id] }), off, shut);
  }

  private store(): void { try { localStorage.setItem(WHISPER_KEY, JSON.stringify(this.state.save())); } catch { /* shown again next visit */ } }
}
