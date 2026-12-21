// HIT PARADE - the always-on SCREEN + SOUND DOCK (the ForgeFlow standard "FULL SCREEN / sound / pause" controls).
//
// WHY THIS EXISTS: HIT PARADE's only fullscreen buttons lived INSIDE the menus (the title's corner chip and a pause-card
// item) and its only speaker control was the SETTINGS sliders. Menus.hide() hides that whole layer the moment a bout
// loads, and the shared ForgeFlow controls bar (game_controls.js: fullscreen / mute / pause on every other published
// game) was never loaded here, so once a run started there was NO fullscreen or sound button on screen at all. This
// dock is mounted once in #ui (above the HUD, the touch overlay and the menus) and is never hidden by a screen change:
// title, menus, loading card aside, every bout, the pause card, results.
//
//   * FULL SCREEN button + F key. The button is hidden where the browser has no element fullscreen (iPhone Safari: the
//     M9 home-screen tip is the way to a bar-less page there; iPad uses the WebKit-prefixed API). The icon, aria-pressed
//     and tooltip follow `fullscreenchange` (Esc / F11 / the browser's own exit too). Leaving fullscreen in a live offline
//     bout opens the pause card (the ForgeFlow bar does the same), so an Esc that the browser ate still pauses.
//   * SOUND button + M key: the remembered SOUND ON / OFF (settings.muted; main.ts plays the master volume as 0 while on).
//     The speaker icon shows the state; aria-pressed too. A second button (desktop) opens MASTER / MUSIC / EFFECTS
//     sliders that write the same settings.volume the SETTINGS screen shows.
//   * MENU button (desktop, in a bout): the pause card (RESUME / RESTART / MOVE LIST / SETTINGS / SOUND / FULLSCREEN /
//     FORFEIT). On touch the overlay's own pause disc does this.
//   * F / M KEYS never fight the game: they ignore modifier chords, key repeat, text fields and the key-remap capture
//     (input.suspended), and while a bout is LIVE they stand aside for any key the players have bound (P1's default
//     THROW is F). The button is always there.
//   * Placement: a slim column on the right edge below the HUD's top band on desktop, the left edge below the HUD on touch
//     (the touch pad lives bottom-right / bottom-left and the pause disc top-centre), inside the safe area, 70 % opaque
//     until hovered / focused. Buttons never take keyboard focus (a Space press while fighting must not click them).

import { Fullscreen } from './boot.ts';
import { div, el, svg, ICON, touchModeOn, watchTouchMode } from './dom.ts';
import { t } from './strings.ts';
import type { UiSettingsStore } from './types.ts';
import './sysbar.css';

export interface SysBarHooks {
  /** the live bout accepts input right now (Input#live): F / M stand aside for bound keys while true */
  live(): boolean;
  /** the key-remap capture is listening (Input#suspended) */
  suspended(): boolean;
  /** is this KeyboardEvent.code bound to a fighter action (Input#isBound)? */
  bound(code: string): boolean;
  /** a bout is on screen (flow phase 'bout' | 'paused'): the MENU button shows in 'bout' only */
  phase(): string;
  /** the MENU button: open the pause card */
  menu(): void;
  /** fullscreen was left while a bout was live */
  fullscreenExit(): void;
  /** a user gesture: unlock / resume the AudioContext */
  unlock(): void;
}

export class SysBar {
  readonly root: HTMLElement;
  private readonly fsBtn: HTMLButtonElement;
  private readonly sndBtn: HTMLButtonElement;
  private readonly volBtn: HTMLButtonElement;
  private readonly menuBtn: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly sliders = new Map<string, HTMLInputElement>();
  private readonly offs: Array<() => void> = [];
  private touch = touchModeOn();
  private wasFs = Fullscreen.active();
  /** read-back: how many times each control fired (the harness) */
  fires = { fs: 0, sound: 0, vol: 0, menu: 0 };

  private readonly settings: UiSettingsStore;
  private readonly hooks: SysBarHooks;

  constructor(host: HTMLElement, settings: UiSettingsStore, hooks: SysBarHooks) {
    this.settings = settings;
    this.hooks = hooks;
    this.root = div('hp-sys', host);
    this.root.id = 'hp-sys';
    this.root.setAttribute('role', 'toolbar');
    this.root.setAttribute('aria-label', t('sys.label'));
    this.fsBtn = this.mk('hp-sys-fs', () => { this.fires.fs++; void Fullscreen.toggle(); });
    this.sndBtn = this.mk('hp-sys-sound', () => { this.fires.sound++; this.toggleMute(); });
    this.volBtn = this.mk('hp-sys-vol', () => { this.fires.vol++; this.togglePanel(); });
    this.menuBtn = this.mk('hp-sys-menu', () => { this.fires.menu++; this.closePanel(); this.hooks.menu(); });
    this.menuBtn.append(svg(ICON.menu));
    this.menuBtn.title = t('sys.menu');
    this.menuBtn.setAttribute('aria-label', t('sys.menu'));
    this.volBtn.append(svg(ICON.vol));
    this.volBtn.title = t('sys.vol');
    this.volBtn.setAttribute('aria-label', t('sys.vol'));
    this.volBtn.setAttribute('aria-expanded', 'false');
    this.root.append(this.fsBtn, this.sndBtn, this.volBtn, this.menuBtn);

    // volume panel: MASTER / MUSIC / EFFECTS (the same settings.volume the SETTINGS screen edits)
    this.panel = div('hp-sys-panel', this.root);
    this.panel.id = 'hp-sys-panel';
    this.panel.hidden = true;
    for (const k of ['master', 'music', 'sfx'] as const) {
      const row = div('row', this.panel);
      const lbl = el('label', 'lbl', t(`sys.${k}`));
      const inp = el('input');
      inp.type = 'range'; inp.min = '0'; inp.max = '100'; inp.step = '5';
      inp.id = `hp-sys-vol-${k}`;
      inp.tabIndex = -1;
      lbl.htmlFor = inp.id;
      const out = el('output', 'val');
      inp.addEventListener('input', () => {
        const v = Number(inp.value) / 100;
        out.textContent = String(Math.round(v * 100));
        const cur = this.settings.get().volume ?? {};
        // moving a slider while muted is a request to hear it
        this.settings.set({ volume: { master: 0.8, music: 0.5, sfx: 0.9, crowd: 0.7, voice: 0.9, ...cur, [k]: v }, ...(this.settings.get().muted ? { muted: false } : {}) });
      });
      inp.addEventListener('change', () => inp.blur());
      row.append(lbl, inp, out);
      this.sliders.set(k, inp);
    }
    const more = el('button', 'more', t('sys.settings'));
    more.type = 'button'; more.tabIndex = -1;
    more.addEventListener('click', () => { this.closePanel(); this.hooks.menu(); });
    this.panel.append(more);

    // a click must not leave keyboard focus on a dock button (Space / Enter would then re-click it mid-fight)
    for (const b of [this.fsBtn, this.sndBtn, this.volBtn, this.menuBtn, more]) {
      b.tabIndex = -1;
      b.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'touch') e.preventDefault(); this.hooks.unlock(); });
      b.addEventListener('click', () => b.blur());
    }
    // the panel closes on an outside press
    const outside = (e: Event): void => { if (!this.panel.hidden && !this.root.contains(e.target as Node)) this.closePanel(); };
    window.addEventListener('pointerdown', outside, true);
    this.offs.push(() => window.removeEventListener('pointerdown', outside, true));

    // keys: F = full screen, M = sound, Esc closes the open panel (and nothing else)
    const key = (e: KeyboardEvent): void => this.onKey(e);
    window.addEventListener('keydown', key);
    this.offs.push(() => window.removeEventListener('keydown', key));
    const esc = (e: KeyboardEvent): void => {
      if (e.code === 'Escape' && !this.panel.hidden) { this.closePanel(); e.stopImmediatePropagation(); e.preventDefault(); }
    };
    window.addEventListener('keydown', esc, true);
    this.offs.push(() => window.removeEventListener('keydown', esc, true));

    this.offs.push(Fullscreen.onChange(() => this.onFullscreenChange()));
    this.offs.push(watchTouchMode((on) => { this.touch = on; this.sync(); }));
    this.offs.push(this.settings.on(() => this.sync()));
    this.sync();
  }

  /** Flow change (game phase): the MENU button follows the bout */
  sync(): void {
    const fsOk = Fullscreen.enabled();
    const fs = Fullscreen.active();
    const live = this.hooks.live();
    const fKey = !live || !this.hooks.bound('KeyF');
    this.fsBtn.hidden = !fsOk;
    this.fsBtn.replaceChildren(svg(fs ? ICON.fsExit : ICON.fs));
    this.fsBtn.setAttribute('aria-pressed', String(fs));
    this.fsBtn.title = fs ? t(fKey ? 'sys.fsExit' : 'sys.fsExitFight') : t(fKey ? 'sys.fs' : 'sys.fsFight');
    this.fsBtn.setAttribute('aria-label', this.fsBtn.title);
    const muted = !!this.settings.get().muted;
    this.sndBtn.replaceChildren(svg(muted ? ICON.sndOff : ICON.snd));
    this.sndBtn.setAttribute('aria-pressed', String(!muted));
    this.sndBtn.classList.toggle('off', muted);
    this.sndBtn.title = muted ? t('sys.soundOff') : t('sys.sound');
    this.sndBtn.setAttribute('aria-label', this.sndBtn.title);
    this.volBtn.hidden = this.touch;
    this.menuBtn.hidden = this.touch || this.hooks.phase() !== 'bout';
    if (this.touch) this.closePanel();
    const vol = this.settings.get().volume ?? {};
    for (const [k, inp] of this.sliders) {
      const v = Math.round(((vol as Record<string, number | undefined>)[k] ?? ({ master: 0.8, music: 0.5, sfx: 0.9 } as Record<string, number>)[k]) * 100);
      if (document.activeElement !== inp) inp.value = String(v);
      const o = inp.nextElementSibling as HTMLElement | null;
      if (o) o.textContent = String(v);
    }
    this.root.classList.toggle('touch', this.touch);
    const ph = this.hooks.phase();
    this.root.classList.toggle('inbout', ph === 'bout' || ph === 'paused');
    this.root.classList.toggle('fs', fs);
  }

  private mk(id: string, fn: () => void): HTMLButtonElement {
    const b = el('button', 'hp-sys-btn');
    b.type = 'button';
    b.id = id;
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(); });
    return b;
  }

  private toggleMute(): void {
    this.settings.set({ muted: !this.settings.get().muted });
    this.sync();
  }

  private togglePanel(): void {
    const open = this.panel.hidden === true;
    this.panel.hidden = !open;
    this.volBtn.setAttribute('aria-expanded', String(open));
    this.root.classList.toggle('open', open);
  }

  private closePanel(): void {
    if (this.panel.hidden) return;
    this.panel.hidden = true;
    this.volBtn.setAttribute('aria-expanded', 'false');
    this.root.classList.remove('open');
  }

  private onFullscreenChange(): void {
    const fs = Fullscreen.active();
    const left = this.wasFs && !fs;
    this.wasFs = fs;
    this.sync();
    if (left) this.hooks.fullscreenExit();
  }

  private onKey(e: KeyboardEvent): void {
    if (e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return;
    if (e.code !== 'KeyF' && e.code !== 'KeyM') return;
    const tg = e.target as HTMLElement | null;
    if (tg && (tg.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName)) && !(tg instanceof HTMLInputElement && tg.type === 'range')) return;
    if (this.hooks.suspended()) return;
    // a live bout owns every key the players bound (F = P1's THROW): the dock's button works instead
    if (this.hooks.live() && this.hooks.bound(e.code)) return;
    if (e.code === 'KeyF') {
      if (!Fullscreen.enabled()) return;
      e.preventDefault();
      this.fires.fs++;
      void Fullscreen.toggle();
    } else {
      e.preventDefault();
      this.fires.sound++;
      this.hooks.unlock();
      this.toggleMute();
    }
  }

  readback(): Record<string, unknown> {
    const r = (b: HTMLElement): Record<string, unknown> => { const q = b.getBoundingClientRect(); return { hidden: b.hidden, x: Math.round(q.left), y: Math.round(q.top), w: Math.round(q.width), h: Math.round(q.height) }; };
    return { fs: r(this.fsBtn), sound: r(this.sndBtn), vol: r(this.volBtn), menu: r(this.menuBtn), panelOpen: !this.panel.hidden, touch: this.touch,
      muted: !!this.settings.get().muted, fullscreen: Fullscreen.active(), fires: { ...this.fires } };
  }

  dispose(): void { for (const f of this.offs) f(); this.offs.length = 0; this.root.remove(); }
}
