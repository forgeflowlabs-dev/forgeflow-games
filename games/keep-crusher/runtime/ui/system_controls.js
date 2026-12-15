/**
 * Keep Crusher — system controls: fullscreen, global sound, pause hooks, tab-hidden auto-pause, audio unlock.
 *
 * game_controls.js (the standard ForgeFlow page-level layer, identical in every game) owns the floating
 * Fullscreen / Mute bar and persists the mute choice under its own `ff_muted` localStorage key. This module
 * adds what that layer cannot know about this game:
 *   - the bar also gets Settings and Help buttons, loses its Pause button (pause only exists in a battle,
 *     where the HUD has its own), and drops Fullscreen where the browser has none (iPhone Safari, or an
 *     iframe without allow="fullscreen")
 *   - window.__PAUSE__ so the layer's "pause when fullscreen is left" rule opens this game's War Tent
 *   - the battle auto-pauses when the tab is hidden, and the audio context is suspended while hidden
 *   - the audio context is unlocked / resumed on the first real gesture (pointer, key, touch, click)
 *   - body[data-screen] / body[data-modal] so CSS can place the bar per screen
 * Volumes, quality, accessibility and key bindings stay in profile.settings (the existing save key).
 */

const SVG_GEAR =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor"><path d="M19.4 13c.1-.3.1-.7.1-1s0-.7-.1-1l2.1-1.6-2-3.4-2.5 1c-.5-.4-1.1-.7-1.7-1l-.4-2.6h-4l-.4 2.6c-.6.3-1.2.6-1.7 1l-2.5-1-2 3.4L4.6 11c-.1.3-.1.7-.1 1s0 .7.1 1l-2.1 1.6 2 3.4 2.5-1c.5.4 1.1.7 1.7 1l.4 2.6h4l.4-2.6c.6-.3 1.2-.6 1.7-1l2.5 1 2-3.4-2.1-1.6zM12 15.5A3.5 3.5 0 1112 8.5a3.5 3.5 0 010 7z"/></svg>';
const SVG_HELP =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M9.1 9.2a3 3 0 015.8 1c0 2-3 2.3-3 4.3"/><circle cx="12" cy="17.6" r=".6" fill="currentColor"/></svg>';

export function fullscreenSupported() {
  try {
    return Boolean(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  } catch (e) {
    return false;
  }
}

export function isFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

export function toggleFullscreen() {
  if (!fullscreenSupported()) return Promise.resolve(false);
  try {
    if (isFullscreen()) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      return Promise.resolve(exit?.call(document)).then(() => true, () => false);
    }
    const el = document.documentElement;
    const req = el.requestFullscreen || el.webkitRequestFullscreen;
    return Promise.resolve(req?.call(el)).then(() => true, () => false);
  } catch (e) {
    return Promise.resolve(false);
  }
}

export class SystemControls {
  constructor(app) {
    this.app = app;
    this._muted = false; // fallback when the shared layer is absent
    this._audioWasRunning = false;

    this._installPauseHook();
    this._installAudioUnlock();
    this._installVisibility();
    this._observeModalLayer();
    this._decorateBar();

    window.addEventListener('mutechange', (e) => {
      this._muted = Boolean(e.detail?.muted);
      this._afterStateChange();
    });
    document.addEventListener('fullscreenchange', () => this._afterStateChange());
    document.addEventListener('webkitfullscreenchange', () => this._afterStateChange());
  }

  isMuted() {
    const c = window.__CONTROLS__;
    return c && typeof c.isMuted === 'function' ? Boolean(c.isMuted()) : this._muted;
  }

  toggleMute() {
    const c = window.__CONTROLS__;
    if (c && typeof c.toggleMute === 'function') c.toggleMute();
    else {
      this._muted = !this._muted;
      this.app.sound.setMuted(this._muted || this.app.profile.audioMuted);
    }
    this._afterStateChange();
  }

  toggleFullscreen() {
    return toggleFullscreen().then((ok) => {
      this._afterStateChange();
      return ok;
    });
  }

  _afterStateChange() {
    this.app.ui?.refreshSystemButtons?.();
    if (this.app.screen === 'title' && this.app.ui?.modalLayer?.classList.contains('hidden')) {
      this.app.ui.renderTitleScreen(this.app.profile);
    }
    const bar = document.getElementById('__ff_controls__');
    const fsBtn = bar && bar.querySelector('button[aria-label^="Fullscreen"]');
    if (fsBtn) fsBtn.style.display = fullscreenSupported() ? '' : 'none';
  }

  /** The shared layer's "pause" hooks: Pause button (hidden here) and auto-pause on leaving fullscreen. */
  _installPauseHook() {
    const app = this.app;
    window.__PAUSE__ = {
      pause: () => app.pauseBattle?.('hook'),
      resume: () => app.resumeBattle?.(),
      toggle: () => (app.isBattlePaused() ? app.resumeBattle?.() : app.pauseBattle?.('hook'))
    };
  }

  /** Unlock / resume the Web Audio context on the first real gesture, and again after any interruption. */
  _installAudioUnlock() {
    const unlock = () => {
      const s = this.app.sound;
      if (!s) return;
      if (!s.ctx || s.ctx.state === 'suspended' || s.ctx.state === 'interrupted') s.init();
    };
    // Capture phase so the unlock still runs when a button handler stops propagation.
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) {
      window.addEventListener(ev, unlock, { capture: true, passive: true });
    }
  }

  _installVisibility() {
    document.addEventListener('visibilitychange', () => {
      const s = this.app.sound;
      if (document.hidden) {
        this.app.pauseBattle?.('hidden');
        try {
          if (s?.ctx && s.ctx.state === 'running') {
            this._audioWasRunning = true;
            s.ctx.suspend();
          }
        } catch (e) {
          /* ignore */
        }
      } else if (this._audioWasRunning) {
        this._audioWasRunning = false;
        if (!this.isMuted()) s?.init();
      }
    });
  }

  /** body[data-modal]: lets CSS show the system bar over a battle while a menu or result card is open. */
  _observeModalLayer() {
    const layer = this.app.ui?.modalLayer;
    if (!layer) return;
    const sync = () => {
      document.body.dataset.modal = layer.classList.contains('hidden') ? '0' : '1';
    };
    new MutationObserver(sync).observe(layer, { attributes: true, attributeFilter: ['class'] });
    sync();
  }

  /** Add Settings + Help to the shared bar, drop Pause, hide Fullscreen when the browser has none. */
  _decorateBar() {
    let tries = 0;
    const attempt = () => {
      const bar = document.getElementById('__ff_controls__');
      if (!bar) {
        if (++tries < 60) setTimeout(attempt, 100);
        return;
      }
      if (bar.dataset.kcDecorated) return;
      bar.dataset.kcDecorated = '1';
      const proto = bar.querySelector('button');
      const make = (label, svg, onClick) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.title = label;
        b.setAttribute('aria-label', label);
        if (proto) b.style.cssText = proto.style.cssText;
        b.innerHTML = svg;
        b.addEventListener('mouseenter', () => (b.style.background = 'rgba(255,255,255,0.2)'));
        b.addEventListener('mouseleave', () => (b.style.background = 'rgba(255,255,255,0.08)'));
        b.addEventListener('click', onClick);
        return b;
      };
      // The layer labels these for F / M; this game keeps F and M for the camera, so say the real keys.
      const hot = (a, d) => this.app.profile?.settings?.bindings?.[a] || d;
      const code = (c) => String(c).replace(/^Key/, '');
      const fsBtn = bar.querySelector('button[aria-label^="Fullscreen"]');
      if (fsBtn) fsBtn.title = `Fullscreen (${code(hot('fullscreen', 'KeyG'))})`;
      const muteBtn = bar.querySelector('button[aria-label^="Mute"]');
      if (muteBtn) {
        muteBtn.setAttribute('aria-label', 'Sound on / off');
        muteBtn.title = `Sound on / off (${code(hot('mute', 'KeyN'))})`;
      }
      const pauseBtn = bar.querySelector('button[aria-label^="Pause"]');
      if (pauseBtn) pauseBtn.style.display = 'none';
      const help = make('How to play', SVG_HELP, () => this.app.openHelp?.());
      const settings = make('Settings (volume, graphics, keys)', SVG_GEAR, () => this.app.openSettings?.());
      help.id = 'kc-bar-help';
      settings.id = 'kc-bar-settings';
      bar.insertBefore(settings, bar.firstChild);
      bar.insertBefore(help, bar.firstChild);
      this._afterStateChange();
    };
    attempt();
  }
}
