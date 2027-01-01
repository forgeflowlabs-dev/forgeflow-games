// GENESIS — ARC §2.5: the Decision card. The one canonical placement and timing for the arc's great choices (the
// tower now; the covenant's vow in §4 reuses it). Top-centre, 380 px wide, at most 186 px tall, under the HUD's top
// row; never over the time controls, the selection or the inspector (with the inspector open it sits under the time
// panel instead). Not modal: the world keeps running and stays clickable.
//
// Timing: the sim opens a choice (TowerView.choiceOpen, at 25 % of the goal and once more at 75 %); the card opens
// on each new opening. "Decide later" or Esc collapses it to a pill ("The tower at Kel-Amar") that reopens it and lasts
// while the choice is open. Keys 1-4 choose while the card has focus. "Slow down for great moments" (prefs
// game.slowGreat): a card opening above 30x eases the speed to 10x; the previous speed comes back on an answer or on
// "Decide later". The tower's inspector card can reopen it on a standing tower (`openFor`).
//
// The covenant (§4.5) is the same card: on `PlanetSnap.covenantOffer` it offers the four vows, "Say nothing"
// (covenant.decline) and "Decide later" (the pill "After the Flood of Aru"); the offer lasts a game year.
//
// Split for tests: `towerChoice` (pure: TowerView + names -> the card's words and buttons) and `DecisionState` (pure:
// which choice is open or pilled, and the speed to ease to / restore); `DecisionCard` is the DOM.

import type { Command, CommandResult, EntityRef, MomentView, PlanetSnap, SettlementView, TowerView } from '../sim/types.ts';
import { h, clear } from './dom.ts';
import { icon } from './icons.ts';
import { covenantChoice, declineCommand } from './book.ts';

const NUM = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
/** numbers in words up to twelve, digits above (ARC §0.3 rule 8) */
export const numWords = (n: number): string => (n >= 0 && n <= 12 && Number.isInteger(n) ? NUM[n] : String(Math.round(n)));

export interface ChoiceOption {
  key: string;            // '1'..'4'
  id: string;             // 'confuse' | 'strike' | 'warn' | 'let' (or a vow)
  label: string;
  says: string;
  cmd: Command;
  disabled?: string;      // the reason, when it cannot be chosen now
}
export interface Choice {
  id: string;             // 'tower:<id>'
  pill: string;           // "The tower at Kel-Amar"
  title: string;          // "A tower rises at Kel-Amar"
  meta: string;           // "year two of the work · 38 m of about 80 · three towns of one speech"
  why: string;
  options: ChoiceOption[];
  look?: EntityRef;
}

/** the tower's choice (§2.5 content); `names` maps settlement id -> view (for names and the league's prophet) */
export function towerChoice(t: TowerView, planet: number, names: Map<number, Pick<SettlementView, 'name' | 'prophet'>>, workYear: number): Choice {
  const host = names.get(t.host)?.name ?? 'their town';
  const towns = t.league.length;
  const goal = Math.max(10, Math.round(t.goal / 10) * 10);
  const meta = [`year ${numWords(Math.max(1, workYear))} of the work`, `${Math.round(t.height)} m of about ${goal}`,
    towns > 1 ? `${numWords(towns)} towns of one speech` : 'one town alone'].join(' · ');
  const can = new Set(t.canAnswer);
  let prophet = '';
  for (const id of t.league) { const p = names.get(id)?.prophet; if (p?.name) { prophet = p.name; break; } }
  const base = { planet, tower: t.id };
  const opt = (key: string, id: 'confuse' | 'strike' | 'warn' | 'let', label: string, says: string, why?: string): ChoiceOption => ({
    key, id, label, says, cmd: { k: `tower.${id}`, ...base } as Command,
    // the sim lists 'warn' in canAnswer even while it is blocked (warnBlocked carries the reason, §2.4/§2.5)
    disabled: !can.has(id) ? (why || 'Not now') : (id === 'warn' && t.warnBlocked) ? t.warnBlocked : undefined,
  });
  return {
    id: `tower:${t.id}`,
    pill: `The tower at ${host}`,
    title: `A tower rises at ${host}`,
    meta,
    why: 'The towns say they want it seen from everywhere, and their name never forgotten.',
    options: [
      opt('1', 'confuse', 'Confuse their tongues', 'they will scatter, and speak apart for generations.'),
      opt('2', 'strike', 'Strike it down', 'they will fear you; some will hate you.'),
      opt('3', 'warn', 'Send a prophet to warn them', prophet && can.has('warn') && !t.warnBlocked ? `${prophet} will go. They may listen.` : 'they may listen.',
        t.warnBlocked || (prophet ? '' : "No prophet speaks for you among the builders. Call one first ('make Hesh my prophet').")),
      opt('4', 'let', 'Let it stand', 'they will be great, and need you less.'),
    ],
    look: { kind: 'building', id: -1, planet } as EntityRef,
  };
}

/** the choice the people have put to the god (sim/god/moments.ts has the words): the same card, silence the last answer */
export function momentChoice(m: MomentView): Choice {
  return {
    id: `moment:${m.id}`, pill: m.pill, title: m.title, meta: m.meta, why: m.why,
    options: m.options.map((o, i) => ({ key: String(i + 1), id: o.id, label: o.label, says: o.says, cmd: { k: 'moment.answer', answer: o.id, id: m.id } as unknown as Command })),
  };
}

/** the one open choice of the people, in whichever world it stands (one at a time in the whole of the sky) */
export function openMomentOf(planets: readonly { id: number; moment?: MomentView | null }[]): { planet: number; m: MomentView } | null {
  for (const p of planets) if (p.moment) return { planet: p.id, m: p.moment };
  return null;
}

/** time eases by itself for a great moment (seconds of real time): how long it stays at 10x, and the soonest the same
 *  thing eases it again (at 1000x a prayer comes every few seconds: time-lapse must still be time-lapse) */
export const EASE = {
  above: 30, to: 10,
  hold: { prayer: 14, defy: 12, tower: 10, age: 8 } as Record<string, number>,
  again: { prayer: 120, defy: 60, tower: 0, age: 45, moment: 180 } as Record<string, number>,
} as const;

/** the easing without a card (a prayer, a defiant act, the first course of a tower, the turn of an age); pure, for tests */
export class GreatEase {
  /** the speed to go back to (null: time is the player's) */
  prev: number | null = null;
  private until = 0;
  /** the eased speed takes a moment to reach the sim and come back */
  private since = 0;
  private last = new Map<string, number>();

  /** it happened, `now` in seconds: the speed to set, or null */
  on(why: string, speed: number, slow: boolean, now: number): number | null {
    const hold = EASE.hold[why];
    if (!slow || hold === undefined) return null;
    if (this.prev != null) { this.until = Math.max(this.until, now + hold); return null; }
    if (!(speed > EASE.above) || now - (this.last.get(why) ?? -1e9) < EASE.again[why]) return null;
    this.last.set(why, now);
    this.prev = speed;
    this.since = now;
    this.until = now + hold;
    return EASE.to;
  }
  /** one frame: the old speed once the moment is over (null: nothing to do). A speed someone else set stands */
  step(speed: number, now: number): number | null {
    if (this.prev == null) return null;
    if (speed !== EASE.to && speed !== 0) { if (now - this.since > 2) this.prev = null; return null; }
    if (speed === 0) { this.until = Math.max(this.until, now + 2); return null; }
    if (now < this.until) return null;
    const p = this.prev; this.prev = null;
    return p;
  }
  /** it was seen to (the prayer answered): a breath more, then on */
  settled(now: number): void { if (this.prev != null) this.until = Math.min(this.until, now + 3); }
  /** a card opened meanwhile: it keeps the old speed and gives it back with the answer */
  take(): number | null { const p = this.prev; this.prev = null; return p; }
  playerSpeed(): void { this.prev = null; }
}

const STATUS_WORDS: Record<TowerView['status'], string> = {
  rising: 'Rising', finished: 'Finished: it stands', scattered: 'Left unfinished: the builders scattered', struck: 'Struck down',
  abandoned: 'Abandoned: the builders listened',
};
const ANSWER_WORDS: Record<TowerView['answer'], string> = {
  none: 'None yet', confuse: 'You confused their tongues', strike: 'You struck it down', warn: 'You sent a prophet to warn them',
  let: 'You let it stand',
};
const prideWord = (p: number | undefined): string =>
  p == null ? 'unknown' : p >= 0.8 ? 'very proud' : p >= 0.6 ? 'proud' : p >= 0.4 ? 'sure of themselves' : p >= 0.2 ? 'modest' : 'humble';

export interface TowerCard {
  name: string;
  sub: string;
  rows: [string, string][];
  towns: { id: number; name: string; pride: string }[];
  /** the Decision card's buttons while it can still be answered (empty otherwise) */
  options: ChoiceOption[];
}

/** the tower's inspector card (§2.5 last bullet; pure): name, height and goal, tiers, builders, league towns with their
 *  pride in words, years building, material, the answer so far, and the same buttons while it can be answered */
export function towerCard(t: TowerView, planet: number, names: Map<number, Pick<SettlementView, 'name' | 'prophet' | 'heart'>>, years: number): TowerCard {
  const host = names.get(t.host)?.name ?? 'their town';
  const goal = Math.max(10, Math.round(t.goal / 10) * 10);
  const rows: [string, string][] = [
    ['Status', STATUS_WORDS[t.status] ?? t.status],
    ['Height', t.status === 'rising' ? `${Math.round(t.height)} m of about ${goal}` : `${Math.round(t.height)} m`],
    ['Tiers', numWords(t.tiers)],
    ['Built of', t.material === 'mudbrick' ? 'mud brick' : t.material],
    [t.status === 'rising' ? 'Years building' : 'Years of work', numWords(Math.max(1, years))],
  ];
  if (t.status === 'rising') rows.push(['Builders today', t.builders > 0 ? numWords(t.builders) : 'nobody']);
  rows.push(['Your answer', ANSWER_WORDS[t.answer] ?? t.answer]);
  const towns = t.league.map((id) => ({ id, name: names.get(id)?.name ?? 'a town', pride: prideWord(names.get(id)?.heart?.pride) }));
  const options = t.canAnswer.length ? towerChoice(t, planet, names, years).options.filter((o) => t.canAnswer.includes(o.id as TowerView['canAnswer'][number]) || (o.id === 'warn' && !!t.warnBlocked && t.status === 'rising')) : [];
  return { name: t.name || `The tower at ${host}`, sub: `At ${host}`, rows, towns, options };
}

/** the orbit distance that fits a tower of height `h` (m) in the 888x500 frame with room around it */
export function lookDist(h: number): number { return Math.round(3 * Math.max(10, h) + 150); }

/** which choice shows as a card and which as a pill; the speed to ease to and to restore (pure, for tests) */
export class DecisionState {
  /** the card shown now (a choice id) */
  open: string | null = null;
  /** choices put off: they show as pills while still offered */
  later = new Set<string>();
  /** the speed before the card eased it (restored on answer / later) */
  prevSpeed: number | null = null;
  private seen = new Set<string>();
  private forced: string | null = null;

  /**
   * one HUD frame: `offered` = choices the sim holds open now (in order), `answerable` = choices that could still be
   * answered (a standing tower), `speed` now, `slow` the pref. Returns the speed to set, or null.
   */
  step(offered: string[], answerable: string[], speed: number, slow: boolean): number | null {
    const on = new Set(offered), can = new Set(answerable);
    let setTo: number | null = null;
    // a choice newly offered opens the card (each fresh offer once: 25 %, then 75 %)
    for (const id of offered) if (!this.seen.has(id)) {
      this.seen.add(id);
      this.later.delete(id);
      if (this.open !== id) { this.open = id; if (slow && speed > 30 && this.prevSpeed == null) { this.prevSpeed = speed; setTo = 10; } }
    }
    for (const id of [...this.seen]) if (!on.has(id)) this.seen.delete(id); // closed: a later reopening is fresh
    for (const id of [...this.later]) if (!on.has(id)) this.later.delete(id);
    // looked at, then the choice went while it was a pill: the eased speed comes back
    if (!this.open && this.prevSpeed != null && !this.later.size) { setTo = this.prevSpeed; this.prevSpeed = null; }
    if (this.open && !on.has(this.open) && !(this.forced === this.open && can.has(this.open))) {
      // the choice expired (answered elsewhere, finished): the card goes, and the speed comes back
      this.open = null; this.forced = null;
      if (this.prevSpeed != null) { setTo = this.prevSpeed; this.prevSpeed = null; }
    }
    return setTo;
  }

  /** "Decide later" / Esc: the card becomes a pill; returns the speed to restore */
  putOff(): number | null {
    if (!this.open) return null;
    if (this.forced !== this.open) this.later.add(this.open);
    this.open = null; this.forced = null;
    const p = this.prevSpeed; this.prevSpeed = null;
    return p;
  }

  /**
   * The player set the speed themselves (a speed key, the HUD, the pad) while a card had eased time: their speed stands —
   * answering or putting off the card no longer brings the old (time-lapse) speed back over it.
   */
  playerSpeed(): void { this.prevSpeed = null; }

  /** was this choice offered before (and is it still)? */
  knows(id: string): boolean { return this.seen.has(id); }

  /** "Look at it": the card steps down to its pill so the tower can be seen, but time stays eased (prevSpeed kept) */
  peek(): void {
    if (!this.open) return;
    this.later.add(this.open);
    this.open = null; this.forced = null;
  }

  /** an answer was sent and taken: the card closes; returns the speed to restore */
  answered(): number | null {
    if (this.open) this.later.delete(this.open);
    this.open = null; this.forced = null;
    const p = this.prevSpeed; this.prevSpeed = null;
    return p;
  }

  /** the pill (or the tower's card) reopens a choice */
  reopen(id: string, force = false): void {
    this.later.delete(id);
    this.open = id;
    if (force) this.forced = id;
  }
}

export interface DecisionDeps {
  cmd(c: Command): Promise<CommandResult>;
  speed(): number;
  setSpeed(x: number): void;
  slowGreat(): boolean;
  /** `dist`/`lift` frame a tall thing standing on `pos` (see Host.lookAt) */
  lookAt(planet: number, pos: ArrayLike<number>, dist?: number, lift?: number): void;
  toast?(text: string, ok: boolean): void;
}

/** the DOM: the card and its pills (mounted in the HUD root) */
export class DecisionCard {
  readonly root: HTMLDivElement;
  readonly pills: HTMLDivElement;
  readonly state = new DecisionState();
  private choices = new Map<string, Choice>();
  private towers = new Map<string, { planet: number; t: TowerView }>();
  private offers = new Map<string, { planet: number; o: NonNullable<PlanetSnap['covenantOffer']> }>();
  private moments = new Map<string, { planet: number; m: MomentView }>();
  /** when a choice of the people last opened its card while time ran fast (seconds) */
  private momentAt = -1e9;
  readonly great = new GreatEase();
  private drawn = '';
  private busy = false;
  private note = '';

  private deps: DecisionDeps;

  constructor(parent: HTMLElement, deps: DecisionDeps) {
    this.deps = deps;
    this.root = h('div', { class: 'gn-panel gn-decision', role: 'dialog', aria: { modal: 'false', label: 'A great choice' } });
    this.root.tabIndex = -1;
    this.root.hidden = true;
    this.pills = h('div', { class: 'gn-decision-pills' });
    parent.append(this.root, this.pills);
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.later(); return; }
      if (/^[1-4]$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); void this.chooseKey(e.key); }
    });
  }

  /** each HUD frame, from the primary planet's towers */
  update(planet: number, towers: readonly TowerView[] | undefined | null, settlements: readonly SettlementView[], yearOf: (tick: number) => number, tick: number, offer?: PlanetSnap['covenantOffer'], moment?: { planet: number; m: MomentView } | null): void {
    const names = new Map(settlements.map((s) => [s.id, s]));
    const offered: string[] = [], answerable: string[] = [];
    this.choices.clear(); this.towers.clear(); this.offers.clear(); this.moments.clear();
    // the covenant's offer (§4.5): open while the sim holds it and its year has not run out
    if (offer && (offer.until == null || offer.until > tick)) {
      const c = covenantChoice(offer, planet, names);
      this.choices.set(c.id, c);
      this.offers.set(c.id, { planet, o: offer });
      offered.push(c.id); answerable.push(c.id);
    }
    for (const t of towers ?? []) {
      const c = towerChoice(t, planet, names, yearOf(tick) - yearOf(t.begun) + 1);
      this.choices.set(c.id, c);
      this.towers.set(c.id, { planet, t });
      if (t.choiceOpen && t.canAnswer.length) offered.push(c.id);
      if (t.canAnswer.length) answerable.push(c.id);
    }
    const speed = this.deps.speed(), slow = this.deps.slowGreat(), now = performance.now() / 1000;
    if (moment && moment.m.until > tick) {
      const c = momentChoice(moment.m);
      // while time runs fast they are put at most every few minutes (the rest go by unanswered); with easing off, only
      // when there is time to read
      const fast = speed > EASE.above && !this.state.knows(c.id);
      if (!fast || (slow ? now - this.momentAt >= EASE.again.moment : (moment.m.until - tick) / speed >= 8)) {
        if (fast) this.momentAt = now;
        this.choices.set(c.id, c);
        this.moments.set(c.id, moment);
        offered.push(c.id); answerable.push(c.id);
      }
    }
    const eased = this.state.step(offered, answerable, speed, slow);
    if (this.state.open && this.great.prev != null) this.state.prevSpeed ??= this.great.take();
    const sp = eased ?? this.great.step(speed, now);
    if (sp != null) this.deps.setSpeed(sp);
    this.draw();
    // the inspector opens and closes under an unchanged card, and news comes and goes: keep clear every frame
    if (!this.root.hidden) this.layout();
    else this.yieldToasts(null);
  }

  /** a great moment the sim told of (ui/toasts.ts hands the events on): time eases for it, and comes back */
  tell(t: string): void {
    const now = performance.now() / 1000;
    if (t === 'prayer.answered') { this.great.settled(now); return; }
    const why = t === 'prayer.raised' ? 'prayer' : t === 'defy' ? 'defy' : t === 'tower.begun' ? 'tower' : t === 'chronicle.age' ? 'age' : '';
    if (!why || this.state.open) return;
    const sp = this.great.on(why, this.deps.speed(), this.deps.slowGreat(), now);
    if (sp != null) this.deps.setSpeed(sp);
  }

  /** the tower's inspector card: open its choice now (while it can be answered) */
  openFor(towerId: number): boolean {
    const id = `tower:${towerId}`;
    if (!this.choices.has(id)) return false;
    this.state.reopen(id, true);
    this.draw(true);
    return true;
  }

  /** the tower's inspector card: answer a tower by its option key ('1'..'4') without opening the card */
  chooseFor(towerId: number, key: string): Promise<CommandResult | null> {
    const o = this.choices.get(`tower:${towerId}`)?.options.find((x) => x.key === key);
    return o ? this.choose(o) : Promise.resolve(null);
  }

  /** "Look at it": the card steps down to its pill (it sits over the screen centre at 888x500) and the camera frames
   *  the whole tower, about 3x its height plus 150 m away, aimed at its middle */
  look(): void {
    const id = this.state.open;
    const mo = id ? this.moments.get(id) : undefined;
    if (mo) { this.state.peek(); this.deps.lookAt(mo.planet, mo.m.pos, mo.m.kind === 'lost' ? 60 : 140, 4); this.draw(); return; }
    const tw = id ? this.towers.get(id) : undefined;
    if (!tw) return;
    this.state.peek();
    const hgt = Math.max(10, tw.t.height);
    this.deps.lookAt(tw.planet, tw.t.pos, lookDist(hgt), hgt / 2);
    this.draw();
  }

  /** "Say nothing" on the covenant's card: covenant.decline (the sky said nothing) */
  async silence(): Promise<CommandResult | null> {
    const id = this.state.open;
    const of = id ? this.offers.get(id) : undefined;
    if (!of || this.busy) return null;
    return this.choose({ key: '0', id: 'decline', label: 'Say nothing', says: '', cmd: declineCommand(of.o, of.planet) });
  }

  later(): void {
    const sp = this.state.putOff();
    if (sp != null) this.deps.setSpeed(sp);
    this.draw();
  }

  async choose(o: ChoiceOption): Promise<CommandResult | null> {
    if (o.disabled || this.busy) return null;
    this.busy = true;
    try {
      const r = await this.deps.cmd(o.cmd);
      this.deps.toast?.(r.msg || (r.ok ? `${o.label}.` : 'It could not be done.'), r.ok);
      if (r.ok) { const sp = this.state.answered(); if (sp != null) this.deps.setSpeed(sp); this.note = ''; }
      else this.note = r.msg || '';
      return r;
    } finally { this.busy = false; this.drawn = ''; this.draw(); }
  }

  /** choose an option of the open card by its key ('1'..'4'), as the keyboard does */
  chooseKey(key: string): Promise<CommandResult | null> {
    const c = this.state.open ? this.choices.get(this.state.open) : undefined;
    const o = c?.options.find((x) => x.key === key);
    return o ? this.choose(o) : Promise.resolve(null);
  }

  /** test surface */
  info(): { open: string | null; title: string; meta: string; pills: string[]; options: { key: string; label: string; disabled: string | null }[] } {
    const c = this.state.open ? this.choices.get(this.state.open) : undefined;
    return { open: this.state.open, title: c?.title ?? '', meta: c?.meta ?? '', pills: [...this.state.later], options: (c?.options ?? []).map((o) => ({ key: o.key, label: o.label, disabled: o.disabled ?? null })) };
  }

  private draw(focus = false): void {
    const id = this.state.open;
    const c = id ? this.choices.get(id) : undefined;
    const pills = [...this.state.later].filter((p) => this.choices.has(p));
    const sig = `${id}|${c ? `${c.meta}|${c.options.map((o) => o.disabled ?? '').join(',')}` : ''}|${pills.join(',')}|${this.note}|${this.busy}`;
    if (sig === this.drawn) return;
    const wasOpen = !this.root.hidden;
    this.drawn = sig;
    clear(this.pills);
    for (const p of pills) {
      const pc = this.choices.get(p)!;
      this.pills.append(h('button', { class: 'gn-btn gn-decision-pill', title: 'A choice waits: reopen it', on: { click: () => { this.state.reopen(p); this.draw(true); } } },
        h('span', { class: 'gn-decision-pill-i', html: icon(this.offers.has(p) ? 'rainbow' : this.moments.has(p) ? 'prayer' : 'heart-proud') }), h('span', { text: pc.pill }), h('span', { class: 'gn-decision-pill-k', text: 'decide' })));
    }
    clear(this.root);
    if (!c) { this.root.hidden = true; return; }
    this.root.hidden = false;
    this.root.dataset.choice = c.id;
    this.root.classList.toggle('gn-decision-covenant', this.offers.has(c.id));
    // (380 x 186 px: the title shares its row with Look at it / Decide later; the four answers sit two by two, each
    // with its words in full under its name)
    const tw = this.towers.get(c.id);
    const foot = h('div', { class: 'gn-decision-foot' });
    if (tw || this.moments.has(c.id)) foot.append(h('button', { class: 'gn-btn', text: 'Look at it', title: 'The card waits as a pill while you look', on: { click: () => this.look() } }));
    foot.append(h('button', { class: 'gn-btn', text: 'Decide later', title: 'Esc', on: { click: () => this.later() } }));
    this.root.append(
      h('div', { class: 'gn-decision-top' }, h('div', { class: 'gn-decision-h', title: c.title }, h('b', { text: c.title })), foot),
      h('div', { class: 'gn-decision-meta', text: c.meta }),
      h('div', { class: 'gn-decision-why', text: c.why }),
    );
    const list = h('div', { class: 'gn-decision-opts' });
    for (const o of c.options) {
      const b = h('button', { class: 'gn-btn gn-decision-opt', title: o.disabled ?? `${o.label}: ${o.says}`, data: { opt: o.id } });
      b.disabled = !!o.disabled || this.busy;
      b.append(h('span', { class: 'gn-decision-l' }, h('span', { class: 'gn-decision-k', text: o.key }), h('b', { text: o.label })),
        h('span', { class: 'gn-decision-says', text: o.disabled && o.id === 'warn' ? o.disabled : o.says }));
      b.addEventListener('click', () => void this.choose(o));
      list.append(b);
    }
    this.root.append(list);
    // the covenant's fifth answer is silence: under the vows, beside the year the offer lasts
    const of = this.offers.get(c.id);
    if (of) this.root.append(h('div', { class: 'gn-decision-bottom' }, h('small', { text: 'Or make no promise, and let them wait.' }),
      h('button', { class: 'gn-btn gn-decision-silence', text: 'Say nothing', title: 'Make no promise: the survivors will wait, and the sky will say nothing', on: { click: () => void this.silence() } })));
    if (this.note) this.root.append(h('div', { class: 'gn-decision-note', text: this.note }));
    this.layout();
    // focus for keys 1-4, unless the player is typing somewhere
    const ae = document.activeElement as HTMLElement | null;
    if ((focus || !wasOpen) && (!ae || ae === document.body || ae.closest?.('.gn-decision'))) this.root.focus({ preventScroll: true });
  }

  /** top-centre under the top row; under the time panel when the inspector would be covered */
  /** the card's own top (from the stylesheet) while it steps right */
  private baseTop = 0;

  private layout(): void {
    const vis = (q: string): DOMRect | null => {
      const e = document.querySelector<HTMLElement>(q);
      const r = e && e.offsetParent ? e.getBoundingClientRect() : null;
      return r && r.width > 0 && r.height > 0 ? r : null;
    };
    const ir = vis('.gn-insp:not([hidden])');
    const W = window.innerWidth, cr = this.root.getBoundingClientRect();
    const w = cr.width || 380, ch = cr.height || 186;
    const left = !!ir && W / 2 + w / 2 > ir.left - 8;
    if (left !== this.root.classList.contains('gn-decision-left')) this.root.classList.toggle('gn-decision-left', left);
    // the news column (bottom-left) and a centred card meet on a small screen: the card steps right of the news when
    // it fits there (below the worship panel); where it cannot (the inspector holds the right), the news column yields
    // its top to the card (the newest news stays, at the bottom)
    const tr = vis('.gn-toasts');
    let shift: number | null = null, yieldTo: number | null = null, aside = false;
    // on a small screen the centred card would cover the worship panel's edge: it stands beside it
    const fp = left ? null : vis('.gn-faith');
    if (fp && W / 2 + w / 2 > fp.left - 8) {
      const x = Math.floor(fp.left - 8 - w), top = cr.height ? cr.top : 0;
      if (x >= 12 && top < fp.bottom && top + ch > fp.top && fp.left > W / 2) { shift = x; aside = true; }
    }
    if (tr) {
      const top = cr.height ? cr.top : 0, bottom = top + ch;
      const cl = left ? cr.left : shift ?? W / 2 - w / 2;
      if (tr.right > cl - 4 && tr.top < bottom + 6) {
        const x = Math.ceil(tr.right + 10);
        if (!left && x + w <= W - 12) { shift = x; aside = false; }
        else yieldTo = Math.max(0, Math.floor(tr.bottom - bottom - 8));
      }
    }
    if (shift != null) {
      const fr = aside ? null : vis('.gn-faith');
      if (!this.root.style.top) this.baseTop = cr.top;
      const top = fr && fr.left < shift + w ? Math.max(this.baseTop, fr.bottom + 8) : null;
      this.root.style.left = `${shift}px`;
      this.root.style.transform = 'scale(var(--gn-ui-scale))';
      this.root.style.transformOrigin = 'top left';
      this.root.style.top = top != null && top > this.baseTop + 0.5 ? `${Math.round(top)}px` : '';
    } else if (this.root.style.left) {
      this.root.style.left = this.root.style.transform = this.root.style.transformOrigin = this.root.style.top = '';
    }
    this.yieldToasts(yieldTo);
  }

  /** the news column gives up its top to the card (null: all of it back) */
  private yieldToasts(px: number | null): void {
    const t = document.querySelector<HTMLElement>('.gn-toasts');
    if (!t) return;
    const v = px == null ? '' : `${px}px`;
    if (t.style.maxHeight !== v) {
      t.style.maxHeight = v;
      t.classList.toggle('gn-toasts-yield', px != null);
    }
    // a piece of news cut by the card's edge is hidden whole (it is in the chronicle, and back when the card closes)
    const edge = px == null ? -Infinity : t.getBoundingClientRect().top - 1;
    for (const c of Array.from(t.children) as HTMLElement[]) {
      const cut = px != null && c.getBoundingClientRect().top < edge;
      if (cut !== (c.style.visibility === 'hidden')) c.style.visibility = cut ? 'hidden' : '';
    }
  }
}

// ───────────────────────────── the covenant's confirm (§4.4 PLY) ─────────────────────────────

/**
 * A harmful cast the sim refused because it breaks the planet's promise: a small card under the Decision card's place,
 * "This breaks your promise to the people of Aru. They will remember." [Break it] [Hold]. Break it sends the same
 * command again with `covenant: 'break'`; Hold (or Esc, or 20 s) lets it go. Not modal. One at a time: a newer refusal
 * replaces it.
 */
export class CovenantConfirm {
  readonly root: HTMLDivElement;
  private resend: (() => Promise<unknown>) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** test surface: what it says now ('' when closed) */
  text = '';

  constructor(parent: HTMLElement) {
    this.root = h('div', { class: 'gn-panel gn-decision gn-covconfirm', role: 'alertdialog', aria: { modal: 'false', label: 'A promise' } });
    this.root.tabIndex = -1;
    this.root.hidden = true;
    parent.append(this.root);
    this.root.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); this.hold(); }
    });
  }

  get isOpen(): boolean { return !this.root.hidden; }

  /** show it; `resend` breaks the promise (the same command with covenant: 'break') */
  show(words: { text: string; vow: string }, resend: () => Promise<unknown>): void {
    this.resend = resend;
    this.text = words.text;
    clear(this.root);
    const brk = h('button', { class: 'gn-btn gn-btn-danger gn-covconfirm-break', text: 'Break it', title: 'Send it anyway: the promise is broken, and they will remember' });
    const hold = h('button', { class: 'gn-btn gn-btn-gold gn-covconfirm-hold', text: 'Hold', title: 'Keep your promise (Esc)' });
    brk.addEventListener('click', () => void this.breakIt());
    hold.addEventListener('click', () => this.hold());
    this.root.append(
      h('div', { class: 'gn-covconfirm-t' }, h('span', { class: 'gn-decision-pill-i', html: icon('rainbow') }), h('b', { text: words.text })),
      h('div', { class: 'gn-decision-meta', text: words.vow }),
      h('div', { class: 'gn-decision-foot gn-covconfirm-foot' }, hold, brk));
    this.root.hidden = false;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => this.hold(), 20000);
    const ae = document.activeElement as HTMLElement | null;
    if (!ae || ae === document.body || ae.closest?.('.gn-decision')) hold.focus({ preventScroll: true });
  }

  async breakIt(): Promise<unknown> {
    const f = this.resend;
    this.close();
    return f ? f() : null;
  }

  hold(): void { this.close(); }

  private close(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.resend = null;
    this.text = '';
    this.root.hidden = true;
    clear(this.root);
  }
}
