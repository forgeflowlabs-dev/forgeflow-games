// GENESIS — stage 1: when something under the world fails (the graphics card is reset, the simulation dies), one calm
// card (index.html #fatal) says the world was kept, how long ago, and offers the way back to it. Static markup, no game
// UI: it must work when the rest does not.

/** the kept moment a return opens: its slot, and when it was kept (Date.now) */
export interface Kept { id: string; at: number }

/** "40 seconds ago", "3 minutes ago", "2 hours ago" */
export function ago(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  const [n, unit] = s < 90 ? [s, 'second'] : s < 5400 ? [Math.round(s / 60), 'minute'] : [Math.round(s / 3600), 'hour'];
  return `${n} ${unit}${n === 1 ? '' : 's'} ago`;
}

/** the page's query for a return to a kept moment (the render switches stay) */
export function returnQuery(search: string, id: string): string {
  const old = new URLSearchParams(search), p = new URLSearchParams();
  for (const k of ['quality', 'dev', 'source']) { const v = old.get(k); if (v !== null) p.set(k, v); }
  p.set('load', id);
  return `?${p.toString()}`;
}

/** …and for a new world (the opening's barren rock) */
export function newWorldQuery(search: string, seed: number): string {
  const q = returnQuery(search, '').replace(/&?load=$/, '');
  return `${q}${q === '?' ? '' : '&'}scenario=barren&seed=${seed}`;
}

export interface CardWords {
  title: string;
  sub?: string;
  words: string;
  /** technical text, folded under Details */
  detail?: string;
  /** offer the way back to this kept moment */
  back?: Kept | null;
  /** offer a new world */
  fresh?: boolean;
  /** a plain reload, when there is nothing to return to */
  again?: boolean;
}

/** the words of a dead simulation's card */
export function stoppedWords(kept: Kept | null, now: number, detail: string): CardWords {
  return {
    title: 'The world went still', sub: 'the simulation stopped',
    words: kept ? `Your world was kept ${ago(now - kept.at)}.` : 'This world had not been kept yet.',
    detail, back: kept, fresh: true,
  };
}

/** draw a card into #fatal (again: a later call replaces the words) */
export function showCard(c: CardWords, doc: Document = document): void {
  const el = (id: string) => doc.getElementById(id);
  const card = el('fatal');
  if (!card) return;
  const set = (id: string, text: string) => { const e = el(id); if (e) { e.textContent = text; e.hidden = !text; } };
  set('fatal-title', c.title);
  set('fatal-sub', c.sub ?? '');
  set('fatal-words', c.words);
  set('fatal-msg', c.detail ?? '');
  const details = el('fatal-details');
  if (details) details.hidden = !c.detail;
  const copy = el('fatal-copy');
  if (copy) copy.onclick = () => {
    const pre = el('fatal-msg');
    // (inside a frame the clipboard may be refused: the text is selected for the keys instead)
    void navigator.clipboard.writeText(c.detail ?? '').then(() => { copy.textContent = 'Copied'; }).catch(() => { if (pre) doc.getSelection()?.selectAllChildren(pre); });
  };
  const button = (id: string, show: boolean, run: () => void) => { const b = el(id); if (b) { b.hidden = !show; b.onclick = run; } };
  const back = c.back;
  button('fatal-return', !!back, () => { location.search = returnQuery(location.search, back!.id); });
  button('fatal-new', !!c.fresh, () => { location.search = newWorldQuery(location.search, 1 + Math.floor(Math.random() * 1e6)); });
  button('fatal-again', !!c.again, () => location.reload());
  card.hidden = false;
  el('boot')?.classList.add('gone');
}
