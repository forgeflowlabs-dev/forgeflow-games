// One settings panel used by BOTH the title screen and the in-game pause menu, so they can never drift apart.
// All values live in the single persisted object `S` (localStorage 'understone.settings.v1'); key bindings in
// 'understone.binds.v1'. Pure DOM, no game dependencies beyond the callbacks passed in.

export const SETTINGS_KEY = 'understone.settings.v1';
export const BINDS_KEY = 'understone.binds.v1';

export function loadSettings() { try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (_) { return {}; } }
// OS-level "reduce motion": hit-stop, slow-motion and screen shake default to OFF for these players (an explicit choice in Settings wins).
export function prefersReducedMotion() {
  try { return !!(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_) { return false; }
}
export function saveSettings(S) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(S)); } catch (_) { /* quota: ignore */ } }

// bindings the player may change: [action, label]
export const REBINDABLE = [
  ['left', 'Move left'], ['right', 'Move right'], ['jump', 'Jump'], ['down', 'Drop through platform'],
  ['crouch', 'Crouch'], ['interact', 'Interact'], ['quickHeal', 'Quick heal'], ['quickMana', 'Quick mana'], ['crafting', 'Inventory / crafting'],
];
export const DEFAULT_BINDS = {
  left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], jump: ['Space'], down: ['KeyS', 'ArrowDown'],
  crouch: ['ShiftLeft'], interact: ['KeyE'], quickHeal: ['KeyH'], quickMana: ['KeyJ'], crafting: ['KeyC'],
};
export function loadBinds(binds) {
  try {
    const saved = JSON.parse(localStorage.getItem(BINDS_KEY));
    if (saved && typeof saved === 'object') for (const [a] of REBINDABLE) if (Array.isArray(saved[a]) && saved[a].length) binds[a] = saved[a].slice(0, 3);
  } catch (_) { /* corrupt: keep defaults */ }
}
function saveBinds(binds) {
  try { const o = {}; for (const [a] of REBINDABLE) o[a] = binds[a]; localStorage.setItem(BINDS_KEY, JSON.stringify(o)); } catch (_) { /* ignore */ }
}
export function keyLabel(code) {
  if (!code) return '—';
  return code.replace(/^Key/, '').replace(/^Digit/, '').replace('ArrowLeft', '←').replace('ArrowRight', '→').replace('ArrowUp', '↑').replace('ArrowDown', '↓')
    .replace('ShiftLeft', 'L-Shift').replace('ShiftRight', 'R-Shift').replace('ControlLeft', 'L-Ctrl').replace('Space', 'Space').replace('Backquote', '`');
}

const H = (html) => { const d = document.createElement('div'); d.innerHTML = html; return d.firstElementChild; };
const cat = (t) => H(`<div style="color:#d9b98a;font:700 10px 'Segoe UI';letter-spacing:1.5px;text-transform:uppercase;margin:14px 0 8px">${t}</div>`);

/**
 * @param S        persisted settings object (mutated)
 * @param o.apply  (key) => void   called after any change so the game can react live
 * @param o.binds  the live `binds` map from core/input.js
 * @param o.inGame boolean
 */
export function buildSettings(S, o) {
  const root = document.createElement('div');
  root.style.cssText = 'text-align:left;color:#c8d0e8;font:13px "Segoe UI",sans-serif';
  const persist = (key) => { saveSettings(S); o.apply?.(key); };

  const slider = (key, label, def, min, max, fmt = (v) => `${v}%`, scale = 100) => {
    const row = H(`<label style="display:flex;align-items:center;gap:10px;margin-bottom:8px">${label}<input type="range" min="${min}" max="${max}" style="flex:1;min-height:28px"><span style="width:44px;text-align:right;color:#9aa3c0"></span></label>`);
    const inp = row.querySelector('input'), val = row.querySelector('span');
    inp.value = Math.round((S[key] ?? def) * scale); val.textContent = fmt(+inp.value);
    inp.addEventListener('input', () => { S[key] = +inp.value / scale; val.textContent = fmt(+inp.value); persist(key); });
    return row;
  };
  const toggle = (key, label, def) => {
    const row = H(`<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px"><span>${label}</span><div class="us-menu-btn" style="font-size:12px;padding:5px 14px;margin:0;min-width:56px;text-align:center"></div></div>`);
    const btn = row.querySelector('.us-menu-btn');
    const val = () => S[key] ?? def;
    const r = () => { btn.textContent = val() ? 'On' : 'Off'; btn.style.color = val() ? '#8ad48a' : '#9aa3c0'; };
    r(); btn.onclick = () => { S[key] = !val(); r(); persist(key); };
    return row;
  };
  const choice = (key, label, opts, def) => {
    const row = H(`<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px"><span>${label}</span><div class="us-menu-btn" style="font-size:12px;padding:5px 14px;margin:0;min-width:72px;text-align:center"></div></div>`);
    const btn = row.querySelector('.us-menu-btn');
    const r = () => { btn.textContent = opts.find((x) => x[0] === (S[key] ?? def))?.[1] ?? '?'; };
    r(); btn.onclick = () => { const i = opts.findIndex((x) => x[0] === (S[key] ?? def)); S[key] = opts[(i + 1) % opts.length][0]; r(); persist(key); };
    return row;
  };

  root.append(
    cat('Audio'),
    slider('master', 'Master', 1, 0, 100), slider('music', 'Music', 0.35, 0, 100), slider('sfx', 'Sound', 0.7, 0, 100),
    cat('Video'),
    toggle('screenShake', 'Screen shake', !prefersReducedMotion()), toggle('hitStop', 'Hit-stop (impact freeze)', !prefersReducedMotion()), toggle('smoothLighting', 'Smooth lighting', true), toggle('showFps', 'Show FPS', false),
    choice('particles', 'Particles', [['full', 'Full'], ['low', 'Reduced'], ['off', 'Minimal']], 'full'),
    toggle('minimap', 'Minimap', true),
    toggle('dungeonMarkers', 'Map markers for found structures', true),
    slider('zoom', 'Zoom', 2, 12, 40, (v) => `${(v / 10).toFixed(1)}×`, 10),
    slider('uiScale', 'UI size', 1, 70, 150),
    cat('Controls'),
    choice('touch', 'Touch controls', [['auto', 'Auto'], ['on', 'On'], ['off', 'Off']], 'auto'),
  );

  // --- key rebinding -------------------------------------------------------------
  const tbl = H('<div style="display:grid;grid-template-columns:1fr auto;gap:5px 10px;align-items:center"></div>');
  const renderBinds = () => {
    tbl.innerHTML = '';
    for (const [action, label] of REBINDABLE) {
      const l = document.createElement('span'); l.textContent = label; l.style.fontSize = '12.5px';
      const b = document.createElement('div'); b.className = 'us-menu-btn';
      b.style.cssText = 'font-size:12px;padding:5px 12px;margin:0;min-width:110px;text-align:center';
      b.textContent = (o.binds[action] ?? []).map(keyLabel).join(' / ') || '—';
      b.title = 'Click, then press the new key (Esc cancels, Backspace clears extras)';
      b.onclick = () => {
        b.textContent = 'press a key…'; b.style.color = '#ffd24a';
        const onKey = (e) => {
          e.preventDefault(); e.stopImmediatePropagation();
          window.removeEventListener('keydown', onKey, true);
          if (e.code !== 'Escape') {
            // a key can only drive one action: steal it from any other binding
            for (const [a2] of REBINDABLE) o.binds[a2] = (o.binds[a2] ?? []).filter((c) => c !== e.code);
            o.binds[action] = [e.code, ...(o.binds[action] ?? []).filter((c) => c !== e.code)].slice(0, 2);
            for (const [a2] of REBINDABLE) if (!o.binds[a2].length) o.binds[a2] = [DEFAULT_BINDS[a2][0]];   // never leave an action unbound
            saveBinds(o.binds);
          }
          renderBinds();
        };
        window.addEventListener('keydown', onKey, true);
      };
      tbl.append(l, b);
    }
  };
  renderBinds();
  root.appendChild(tbl);
  const reset = H('<div class="us-menu-btn" style="margin:10px 0 0;font-size:12px;padding:5px 10px;min-width:0;text-align:center">Reset keys to default</div>');
  reset.onclick = () => { for (const [a] of REBINDABLE) o.binds[a] = [...DEFAULT_BINDS[a]]; saveBinds(o.binds); renderBinds(); };
  root.appendChild(reset);
  root.appendChild(H(`<div style="color:#8a93b0;font-size:11.5px;line-height:1.8;margin-top:10px">
    Mine / use — <b>Left-click</b> · Interact — <b>E</b> / <b>Right-click</b> · Hotbar — <b>1–0</b><br>
    Map — <b>M</b> · Pause — <b>Esc</b> · Zoom — <b>mouse wheel</b> or pinch · Debug — <b>F3</b><br>
    Gamepad: stick move · A jump · RT use · LT interact · Y inventory · Start pause</div>`));
  return root;
}
