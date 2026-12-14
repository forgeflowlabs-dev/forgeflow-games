/**
 * Keep Crusher — Settings: Graphics Quality, Accessibility, Audio Volumes & Key Rebinding
 *
 * Settings live inside the existing profile object (profile.settings) so the save key
 * `forgeflow_keep_crusher_save_v1` is unchanged and old saves load with defaults.
 */

export const DEFAULT_BINDINGS = {
  fire: 'Enter',
  ability: 'Space',
  powerUp: 'Equal',
  powerDown: 'Minus',
  aimLeft: 'ArrowLeft',
  aimRight: 'ArrowRight',
  aimUp: 'ArrowUp',
  aimDown: 'ArrowDown',
  camSiege: 'KeyC',
  camKeep: 'KeyF',
  camMap: 'KeyM',
  fullscreen: 'KeyG',
  mute: 'KeyN'
};

export const BINDING_LABELS = {
  fire: 'Fire Shot',
  ability: 'Mid-Air Ability / Fast-Forward',
  powerUp: 'Power +',
  powerDown: 'Power −',
  aimLeft: 'Aim Left',
  aimRight: 'Aim Right',
  aimUp: 'Aim Up (raise arc)',
  aimDown: 'Aim Down (lower arc)',
  camSiege: 'Camera: Behind Launcher',
  camKeep: 'Camera: Frame Keep',
  camMap: 'Camera: Full Map',
  fullscreen: 'Fullscreen on / off',
  mute: 'Sound on / off'
};

/** Keys that were added after launch: if an older save already uses the default for something else, pick a free one. */
const NEW_BINDING_FALLBACKS = {
  fullscreen: ['KeyG', 'KeyH', 'KeyJ', 'KeyK'],
  mute: ['KeyN', 'KeyU', 'KeyI', 'KeyO']
};

function prefersReducedMotion() {
  try {
    return Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  } catch (e) {
    return false;
  }
}

export function createDefaultSettings() {
  return {
    quality: 'auto', // 'auto' | 'low' | 'medium' | 'high'
    reducedShake: prefersReducedMotion(), // honours the OS "reduce motion" setting until the player picks
    reducedFlash: prefersReducedMotion(),
    masterVolume: 1,
    sfxVolume: 1,
    musicVolume: 1,
    chargeMode: 'hold', // 'hold' = tap fires / hold charges; 'tap' = every click fires instantly at dialled power
    showTutorialHints: true,
    bindings: { ...DEFAULT_BINDINGS }
  };
}

export function normalizeSettings(raw) {
  const base = createDefaultSettings();
  const s = { ...base, ...(raw || {}) };
  s.bindings = { ...base.bindings, ...((raw && raw.bindings) || {}) };
  // New actions on an old save: never let a default collide with a key the player already bound.
  const savedB = (raw && raw.bindings) || {};
  for (const k of Object.keys(NEW_BINDING_FALLBACKS)) {
    if (savedB[k]) continue;
    const used = new Set(Object.keys(s.bindings).filter((o) => o !== k).map((o) => s.bindings[o]));
    s.bindings[k] = NEW_BINDING_FALLBACKS[k].find((c) => !used.has(c)) || '';
  }
  if (!['auto', 'low', 'medium', 'high'].includes(s.quality)) s.quality = 'auto';
  for (const k of ['masterVolume', 'sfxVolume', 'musicVolume']) {
    s[k] = Math.max(0, Math.min(1, Number(s[k])));
    if (!Number.isFinite(s[k])) s[k] = 1;
  }
  return s;
}

/** Resolve 'auto' to a concrete preset for this device. */
export function resolveAutoQuality() {
  if (typeof window === 'undefined') return 'high';
  const coarse = window.matchMedia?.('(pointer: coarse)')?.matches;
  const small = Math.min(window.innerWidth, window.innerHeight) < 600;
  const cores = navigator.hardwareConcurrency || 4;
  if (coarse && small) return 'low';
  if (coarse || cores <= 4) return 'medium';
  return 'high';
}

export function keyLabel(code) {
  if (!code) return '—';
  return code
    .replace(/^Key/, '')
    .replace(/^Digit/, '')
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('Equal', '=/+')
    .replace('Minus', '−')
    .replace('BracketLeft', '[')
    .replace('BracketRight', ']')
    .replace('Space', 'Space');
}

const RESERVED_CODES = new Set(['Escape', 'Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'ShiftLeft', 'ShiftRight']);

/**
 * Renders the settings modal into the given modal layer.
 * callbacks: { onChange(settings), onClose() }
 */
export function openSettingsModal(modalLayer, settings, callbacks) {
  const s = normalizeSettings(settings);
  let waitingFor = null;

  const render = () => {
    modalLayer.dataset.kind = 'settings';
    modalLayer.classList.remove('hidden');
    const qBtn = (q, label) =>
      `<button class="seg-btn ${s.quality === q ? 'active' : ''}" data-quality="${q}">${label}</button>`;
    const bindRows = Object.keys(DEFAULT_BINDINGS)
      .map(
        (k) => `
        <div class="bind-row">
          <span>${BINDING_LABELS[k]}</span>
          <button class="bind-key ${waitingFor === k ? 'listening' : ''}" data-bind="${k}">${
            waitingFor === k ? 'Press a key…' : keyLabel(s.bindings[k])
          }</button>
        </div>`
      )
      .join('');
    const slider = (key, label) => `
      <label class="vol-row">
        <span>${label}</span>
        <input type="range" min="0" max="100" step="5" value="${Math.round(s[key] * 100)}" data-vol="${key}" aria-label="${label}" />
        <strong>${Math.round(s[key] * 100)}%</strong>
      </label>`;

    modalLayer.innerHTML = `
      <div class="siege-modal-card settings-card" role="dialog" aria-label="Settings">
        <div class="studio-crest">COMMANDER’S PREFERENCES</div>
        <h3>SETTINGS</h3>
        <div class="settings-grid">
          <section>
            <h4>Graphics Quality</h4>
            <div class="seg-row">${qBtn('auto', 'Auto')}${qBtn('low', 'Low')}${qBtn('medium', 'Medium')}${qBtn('high', 'High')}</div>
            <p class="settings-note">Low: no shadows / bloom, reduced resolution — best for laptops &amp; phones. High: soft shadows, bloom &amp; ambient occlusion.</p>
            <h4>Accessibility</h4>
            <label class="toggle-row"><input type="checkbox" data-toggle="reducedShake" ${s.reducedShake ? 'checked' : ''}/> Reduced camera shake</label>
            <label class="toggle-row"><input type="checkbox" data-toggle="reducedFlash" ${s.reducedFlash ? 'checked' : ''}/> Reduced flashes &amp; screen distortion</label>
            <label class="toggle-row"><input type="checkbox" data-toggle="tapOnly" ${s.chargeMode === 'tap' ? 'checked' : ''}/> Tap-only firing (no hold-to-charge; set power with +/− or the power bar)</label>
            <label class="toggle-row"><input type="checkbox" data-toggle="showTutorialHints" ${s.showTutorialHints ? 'checked' : ''}/> Show first-battle tutorial hints</label>
            <h4>Display &amp; Sound</h4>
            <div class="seg-row sys-row">
              ${callbacks.fullscreenSupported?.() === false ? '' : `<button class="seg-btn" id="btn-settings-fs">${callbacks.isFullscreen?.() ? 'Exit Fullscreen' : '⛶ Fullscreen'}</button>`}
              <button class="seg-btn ${callbacks.isMuted?.() ? 'active' : ''}" id="btn-settings-mute">${callbacks.isMuted?.() ? '🔇 Sound OFF — tap to turn on' : '🔊 Sound ON'}</button>
            </div>
            <h4>Audio</h4>
            ${slider('masterVolume', 'Master')}
            ${slider('sfxVolume', 'Effects')}
            ${slider('musicVolume', 'Music')}
          </section>
          <section>
            <h4>Key Bindings</h4>
            <div class="bind-list">${bindRows}</div>
            <button class="btn-ghost btn-sm" id="btn-settings-reset-binds">Reset keys to default</button>
            <div class="settings-msg" id="settings-msg"></div>
          </section>
        </div>
        <div class="modal-btn-row">
          <button class="btn-primary-siege btn-sm" id="btn-settings-close">Done</button>
        </div>
      </div>`;

    modalLayer.querySelectorAll('[data-quality]').forEach((b) =>
      b.addEventListener('click', () => {
        s.quality = b.dataset.quality;
        callbacks.onChange?.(s);
        render();
      })
    );
    modalLayer.querySelectorAll('[data-toggle]').forEach((el) =>
      el.addEventListener('change', () => {
        const k = el.dataset.toggle;
        if (k === 'tapOnly') s.chargeMode = el.checked ? 'tap' : 'hold';
        else s[k] = el.checked;
        callbacks.onChange?.(s);
      })
    );
    modalLayer.querySelectorAll('[data-vol]').forEach((el) =>
      el.addEventListener('input', () => {
        s[el.dataset.vol] = Number(el.value) / 100;
        el.nextElementSibling.textContent = `${el.value}%`;
        callbacks.onChange?.(s);
      })
    );
    modalLayer.querySelectorAll('[data-bind]').forEach((b) =>
      b.addEventListener('click', () => {
        waitingFor = b.dataset.bind;
        render();
      })
    );
    modalLayer.querySelector('#btn-settings-reset-binds')?.addEventListener('click', () => {
      s.bindings = { ...DEFAULT_BINDINGS };
      callbacks.onChange?.(s);
      render();
    });
    modalLayer.querySelector('#btn-settings-fs')?.addEventListener('click', () => {
      callbacks.onToggleFullscreen?.();
      setTimeout(render, 250);
    });
    modalLayer.querySelector('#btn-settings-mute')?.addEventListener('click', () => {
      callbacks.onToggleMute?.();
      render();
    });
    modalLayer.querySelector('#btn-settings-close')?.addEventListener('click', close);
  };

  const onKey = (e) => {
    if (!waitingFor) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') {
      waitingFor = null;
      render();
      return;
    }
    const msg = () => modalLayer.querySelector('#settings-msg');
    if (RESERVED_CODES.has(e.code)) {
      waitingFor = null;
      render();
      if (msg()) msg().textContent = `${keyLabel(e.code)} is reserved (pause / quiver slots / spyglass).`;
      return;
    }
    // Swap if the key is already used by another action, so no action is ever left unbound twice.
    const clash = Object.keys(s.bindings).find((k) => k !== waitingFor && s.bindings[k] === e.code);
    if (clash) s.bindings[clash] = s.bindings[waitingFor];
    s.bindings[waitingFor] = e.code;
    const bound = waitingFor;
    waitingFor = null;
    callbacks.onChange?.(s);
    render();
    if (clash && msg()) msg().textContent = `Swapped with “${BINDING_LABELS[clash]}”.`;
    else if (msg()) msg().textContent = `${BINDING_LABELS[bound]} → ${keyLabel(e.code)}`;
  };

  function close() {
    window.removeEventListener('keydown', onKey, true);
    modalLayer.classList.add('hidden');
    modalLayer.dataset.kind = '';
    callbacks.onClose?.(s);
  }

  window.addEventListener('keydown', onKey, true);
  render();
  return { close };
}
