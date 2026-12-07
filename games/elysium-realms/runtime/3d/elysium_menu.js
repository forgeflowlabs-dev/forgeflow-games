/**
 * FFG runtime — 3d/elysium_menu.js  (ES module)
 * Title screen, game setup, animated How to Play, Settings, Pause and the colour-blind palette for Elysium Realms.
 * It replaces the generic FFG.Shell screens (menu / settings / tutorial / pause) on the SAME shell object, so Esc, the page
 * control bar and the pause hooks keep working. Quit-to-menu calls hooks.goMenu() (no page reload, nothing bleeds over).
 * Pure DOM + inline SVG. The living 3D title scene is the controller's demo realm behind this overlay.
 */
const ICON = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18-3-3-3-15 0-18z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/><path d="M9 7h6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/><path d="M10 15v3h4v-3"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
  resume: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', back: '<path d="m15 18-6-6 6-6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>', users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14c3 0 5 2 5 5"/>',
  wand: '<path d="m4 20 10-10"/><path d="M14 4v3M12.5 5.5h3M19 9v2M18 10h2M5 5v2M4 6h2"/>', flame: '<path d="M12 22c4 0 7-2.7 7-6.6 0-3.4-2.4-5.3-3.6-7.4-.6 1.3-1.4 2-2.4 2.4C13.6 7 12.4 4.2 10 2c.2 3.6-1.6 5.2-3 7.2C5.6 11 5 12.8 5 15.4 5 19.3 8 22 12 22z"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', cards: '<rect x="4" y="5" width="12" height="16" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/>',
  clock: '<circle cx="12" cy="13" r="8"/><path d="M12 9v4l3 2"/><path d="M9 2h6"/>', field: '<path d="M3 20c3-6 6-9 9-9s6 3 9 9"/><path d="M12 11V4M9 7l3-3 3 3"/>',
  leaf: '<path d="M5 20c0-9 5-15 15-15 0 9-5 15-15 15z"/><path d="M5 20 14 11"/>', crown: '<path d="m3 8 4 4 5-7 5 7 4-4-2 11H5z"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', swap: '<path d="M7 7h12l-3-3M17 17H5l3 3"/>', home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>',
};
const ic = (n, s) => `<svg class="em-ic" viewBox="0 0 24 24" width="${s || 22}" height="${s || 22}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n] || ""}</svg>`;

const CSS = `
.em{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;overflow-y:auto;overflow-x:hidden;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#eef2f9;text-align:center;padding:max(14px,2.5vh) 12px 84px;-webkit-overflow-scrolling:touch}
.em *{box-sizing:border-box}
.em .sp{flex:1 1 0;min-height:6px}
.em-logo{font:900 clamp(40px,8.4vw,92px)/1 Georgia,'Times New Roman',serif;letter-spacing:.12em;background:linear-gradient(180deg,#fff3cf 0%,#f2c869 52%,#bd8128 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 22px rgba(0,0,0,.7));padding:0 8px}
.em-logo small{display:block;font-size:.34em;letter-spacing:.7em;margin-top:.15em;padding-left:.7em}
.em-tag{font-size:clamp(13px,2.1vw,17px);letter-spacing:.16em;opacity:.9;margin-top:10px;text-shadow:0 2px 10px #000;text-transform:uppercase}
.em-h{font:800 clamp(24px,4.2vw,36px)/1.1 Georgia,serif;letter-spacing:.1em;color:#f2d27c;text-shadow:0 3px 18px rgba(0,0,0,.7);margin:2px 0 4px}
.em-sub{font-size:13px;opacity:.7;margin-bottom:8px}
.em-menu{display:flex;flex-direction:column;gap:9px;width:min(340px,92vw);margin-top:22px}
.em-b{display:flex;align-items:center;justify-content:center;gap:10px;min-height:48px;padding:10px 20px;border-radius:12px;border:1px solid rgba(255,255,255,.16);background:rgba(15,21,32,.78);color:#eaf0fb;font:700 15px/1 'Segoe UI',system-ui,sans-serif;letter-spacing:.09em;text-transform:uppercase;cursor:pointer;backdrop-filter:blur(6px);-webkit-backdrop-filter:blur(6px);box-shadow:0 6px 20px rgba(0,0,0,.35);transition:transform .1s,background .14s,border-color .14s;-webkit-tap-highlight-color:transparent}
.em-b:hover{background:rgba(32,44,66,.9);border-color:rgba(242,210,124,.7);transform:translateY(-1px)}
.em-b:active{transform:scale(.97)}
.em-b:focus-visible,.em-card:focus-visible,.em-seg button:focus-visible{outline:2px solid #f2d27c;outline-offset:2px}
.em-b.pri{background:linear-gradient(#f0d27a,#c79a2c);color:#201605;border-color:#f6dc8c;box-shadow:0 6px 24px rgba(216,179,72,.38);font-size:17px;min-height:54px}
.em-b.pri:hover{background:linear-gradient(#f8e090,#d6a931)}
.em-b.net{background:linear-gradient(#a8e3ff,#4fb6e0);color:#06202c;border-color:#8fd6f5}
.em-b.sm{min-height:44px;font-size:13px;padding:8px 16px}
.em-b.danger:hover{border-color:#ff6b57;background:rgba(80,24,18,.85)}
.em-foot{font-size:11px;opacity:.5;margin-top:14px;letter-spacing:.06em}
.em-wrap{width:min(920px,100%);display:flex;flex-direction:column;gap:12px;margin:8px auto 0}
.em-sec{background:rgba(11,16,26,.74);border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:13px 14px;text-align:left;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px)}
.em-sec>.l{font-size:11px;letter-spacing:.2em;opacity:.62;text-transform:uppercase;margin-bottom:9px;display:flex;align-items:center;gap:7px}
.em-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:8px}
.em-card{position:relative;display:flex;flex-direction:column;gap:3px;align-items:flex-start;text-align:left;padding:10px 12px;min-height:64px;border-radius:11px;border:1.5px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:#e8eef9;cursor:pointer;font:inherit;transition:background .12s,border-color .12s,transform .08s;-webkit-tap-highlight-color:transparent}
.em-card:hover{background:rgba(255,255,255,.1)}
.em-card:active{transform:scale(.98)}
.em-card .t{display:flex;align-items:center;gap:8px;font-weight:800;font-size:14px;letter-spacing:.04em}
.em-card .d{font-size:12px;opacity:.68;line-height:1.35}
.em-card.on{border-color:#f2d27c;background:rgba(242,210,124,.14)}
.em-card.on::after{content:"";position:absolute;top:9px;right:10px;width:9px;height:9px;border-radius:50%;background:#f2d27c;box-shadow:0 0 8px #f2d27c}
.em-seg{display:flex;gap:6px;flex-wrap:wrap}
.em-seg button{flex:1 1 56px;min-height:44px;border-radius:10px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e8eef9;font:800 15px 'Segoe UI',sans-serif;cursor:pointer;padding:6px 10px}
.em-seg button.on{border-color:#f2d27c;background:rgba(242,210,124,.2);color:#fff}
.em-two{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media(max-width:640px){.em-two{grid-template-columns:1fr}}
.em-sw{display:flex;gap:8px;flex-wrap:wrap}
.em-sw button{width:62px;height:46px;border-radius:10px;border:2px solid transparent;cursor:pointer;padding:0;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.em-sw button.on{border-color:#fff}
.em-note{font-size:12px;opacity:.65;min-height:16px;margin-top:6px}
.em-bar{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:6px;width:min(920px,100%);position:sticky;bottom:58px;padding:8px 0;z-index:3;background:linear-gradient(transparent,rgba(4,8,16,.7) 55%)}
@media(max-width:640px){.em-sec{padding:10px 10px}.em-cards{grid-template-columns:1fr 1fr;gap:6px}.em-card{min-height:56px;padding:8px 10px}.em-card .d{font-size:11px}.em-slide{padding:12px}.em-wrap{gap:8px}.em-menu{margin-top:14px}}
@media(max-height:480px){.em-logo{font-size:44px}.em-menu{flex-direction:row;flex-wrap:wrap;justify-content:center;width:min(760px,96vw);margin-top:10px}.em-menu .em-b{flex:1 1 200px;min-height:44px}.em-foot{display:none}}
.em-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:8px 0;border-bottom:1px solid rgba(255,255,255,.07)}
.em-row:last-child{border:0}
.em-row .n{font-size:14px;font-weight:600}.em-row .d{font-size:12px;opacity:.6;margin-top:2px}
.em-row input[type=range]{width:min(220px,46vw);accent-color:#f2d27c;height:30px}
.em-tg{position:relative;width:52px;height:30px;border-radius:15px;border:1.5px solid rgba(255,255,255,.2);background:rgba(255,255,255,.08);cursor:pointer;padding:0;flex:none}
.em-tg::after{content:"";position:absolute;top:3px;left:3px;width:21px;height:21px;border-radius:50%;background:#cfd8e6;transition:left .15s,background .15s}
.em-tg.on{background:rgba(242,210,124,.35);border-color:#f2d27c}.em-tg.on::after{left:25px;background:#f2d27c}
.em-keys{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:13px}
.em-keys kbd{justify-self:start;font:700 12px monospace;background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.2);border-radius:5px;padding:2px 7px;white-space:nowrap}
.em-how{display:flex;flex-direction:column;align-items:center;gap:10px;width:min(760px,100%)}
.em-slide{display:grid;grid-template-columns:minmax(220px,1.1fr) 1fr;gap:16px;align-items:center;background:rgba(11,16,26,.78);border:1px solid rgba(255,255,255,.1);border-radius:16px;padding:16px;text-align:left;width:100%;backdrop-filter:blur(7px)}
@media(max-width:640px){.em-slide{grid-template-columns:1fr}}
.em-slide svg.fig{width:100%;height:auto;border-radius:12px;background:radial-gradient(circle at 50% 40%,#2b3a2f,#16201a);border:1px solid rgba(255,255,255,.08)}
.em-slide h3{margin:0 0 6px;font:800 21px Georgia,serif;color:#f2d27c;letter-spacing:.04em}
.em-slide p{margin:0 0 8px;font-size:14px;line-height:1.55;opacity:.92}
.em-dots{display:flex;gap:8px}.em-dots i{width:10px;height:10px;border-radius:50%;background:rgba(255,255,255,.25);cursor:pointer}.em-dots i.on{background:#f2d27c;box-shadow:0 0 8px #f2d27c}
.em-pill{display:inline-block;font-size:12px;font-weight:800;letter-spacing:.06em;color:#201605;background:#f2d27c;border-radius:20px;padding:3px 10px;margin-right:6px}
.em-wd{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:6px;font-size:12px;margin-top:6px}
.em-wd div{background:rgba(255,255,255,.06);border-radius:8px;padding:6px 8px;line-height:1.35}
.em-pause{width:min(360px,92vw);margin:auto;display:flex;flex-direction:column;align-items:stretch;gap:9px}
.em-pause .em-h{text-align:center;font-size:clamp(30px,6vw,44px);margin-bottom:10px}
.em-ov-bg{background:radial-gradient(ellipse at center,rgba(6,12,22,.28) 0%,rgba(4,8,16,.82) 100%)!important}
.em-ov-solid{background:radial-gradient(ellipse at center,rgba(6,12,22,.6) 0%,rgba(4,8,16,.9) 100%)!important}
.cg-calm *,.em-calm *{animation-duration:.01s!important;animation-iteration-count:1!important;transition-duration:.01s!important}
@keyframes em-slide{0%{transform:translateX(70px)}45%,100%{transform:translateX(0)}}
@keyframes em-glow{0%,40%{opacity:0}55%,100%{opacity:1}}
@keyframes em-pop{0%,var(--a,0%){opacity:0;transform:scale(.6)}calc(var(--a,0%) + 8%),100%{opacity:1;transform:scale(1)}}
@keyframes em-pulse{0%,100%{opacity:.45}50%{opacity:1}}
@keyframes em-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
@keyframes em-cycle{0%{opacity:0}8%,92%{opacity:1}100%{opacity:0}}
.fig .slide{animation:em-slide 3.6s ease-in-out infinite}
.fig .glow{animation:em-glow 3.6s ease-in-out infinite}
.fig .pop{transform-box:fill-box;transform-origin:center;animation:em-pop 5s ease-out infinite}
.fig .pulse{animation:em-pulse 1.6s ease-in-out infinite}
.fig .bob{animation:em-bob 2s ease-in-out infinite}
.fig text{font:700 11px 'Segoe UI',sans-serif;fill:#fff}
`;

// tiny SVG diagram builders (viewBox 240x150)
const T = (x, y, fill, extra) => `<rect x="${x}" y="${y}" width="48" height="48" rx="4" fill="${fill || "#6d9a55"}" stroke="#d8c9a0" stroke-width="2" ${extra || ""}/>`;
const FIG = {
  match: `<svg class="fig" viewBox="0 0 240 150"><g>${T(46, 51, "#6d9a55")}<rect x="46" y="68" width="48" height="14" fill="#c9b27a"/>${T(96, 51, "#6d9a55", 'class="ghost" opacity="0"')}</g>
    <g class="slide"><rect x="146" y="51" width="48" height="48" rx="4" fill="#6d9a55" stroke="#d8c9a0" stroke-width="2"/><rect x="146" y="68" width="48" height="14" fill="#c9b27a"/></g>
    <rect x="94" y="62" width="4" height="26" rx="2" fill="#7CFC9A" class="glow"/><text x="120" y="130" text-anchor="middle" class="glow">Road meets road</text></svg>`,
  road: `<svg class="fig" viewBox="0 0 240 150">${[0, 1, 2, 3].map((i) => `<g class="pop" style="--a:${i * 18}%"><rect x="${14 + i * 54}" y="46" width="50" height="50" rx="4" fill="#6d9a55" stroke="#d8c9a0" stroke-width="2"/><rect x="${14 + i * 54}" y="63" width="50" height="16" fill="#c9b27a"/><text x="${39 + i * 54}" y="125" text-anchor="middle">+1</text></g>`).join("")}<text x="120" y="24" text-anchor="middle">A finished road scores 1 per tile = 4</text></svg>`,
  city: `<svg class="fig" viewBox="0 0 240 150">${[0, 1, 2].map((i) => `<g class="pop" style="--a:${i * 22}%"><rect x="${36 + i * 56}" y="46" width="54" height="54" rx="4" fill="#9b6a3d" stroke="#e5c78c" stroke-width="2"/><path d="M${40 + i * 56} 96V70l8-8 8 8 8-8 8 8 8-8 8 8v26z" fill="#c79a5a" opacity=".7"/><text x="${63 + i * 56}" y="128" text-anchor="middle">+2</text></g>`).join("")}<g class="pop" style="--a:66%"><path d="M150 54l16 6-16 6z" fill="#f0c250"/><path d="M150 52v22" stroke="#f0c250" stroke-width="2"/><text x="170" y="56">+2</text></g><text x="120" y="24" text-anchor="middle">City: 2 per tile, +2 per pennant</text></svg>`,
  temple: `<svg class="fig" viewBox="0 0 240 150">${[0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => { const mid = r === 1 && c === 1; const k = r * 3 + c; return `<rect class="${mid ? "" : "pop"}" style="--a:${k * 9}%" x="${72 + c * 32}" y="${14 + r * 32}" width="30" height="30" rx="3" fill="${mid ? "#8a78c8" : "#6d9a55"}" stroke="#d8c9a0" stroke-width="1.5"/>`; })).join("")}<path d="M120 54l-8 12h16z M114 66h12v10h-12z" fill="#fff" opacity=".9"/><text x="120" y="135" text-anchor="middle" class="pulse">All 8 around it laid = +9</text></svg>`,
  field: `<svg class="fig" viewBox="0 0 240 150"><rect x="30" y="24" width="180" height="88" rx="8" fill="#5f8f4c"/><path d="M42 112V80l10-10 10 10 10-10 10 10 10-10 10 10v32z" fill="#9b6a3d"/><path d="M130 112V80l10-10 10 10 10-10 10 10v32z" fill="#9b6a3d"/><g class="bob"><circle cx="120" cy="58" r="7" fill="#56a8ff"/><rect x="114" y="64" width="12" height="16" rx="5" fill="#56a8ff"/></g><text x="120" y="134" text-anchor="middle">A farmer scores 3 per finished city touching the field (end of game)</text></svg>`,
  guard: `<svg class="fig" viewBox="0 0 240 150">${[["Guardian", 2], ["Warden", 2], ["Sentinel", 3], ["Ascendant", 3]].map(([n, w], i) => `<g class="pop" style="--a:${i * 20}%"><ellipse cx="${34 + i * 56}" cy="104" rx="14" ry="5" fill="#000" opacity=".3"/><rect x="${24 + i * 56}" y="62" width="20" height="40" rx="9" fill="#56a8ff" stroke="#fff" stroke-width="1.5"/><circle cx="${34 + i * 56}" cy="54" r="9" fill="#56a8ff" stroke="#fff" stroke-width="1.5"/>${i > 0 ? `<path d="M${26 + i * 56} 47l3-7 5 4 5-4 3 7z" fill="#f2d27c"/>` : ""}<text x="${34 + i * 56}" y="124" text-anchor="middle" style="font-size:10px">${n}</text><text x="${34 + i * 56}" y="138" text-anchor="middle" style="font-size:10px;fill:#f2d27c">weight ${w}</text></g>`).join("")}<text x="120" y="22" text-anchor="middle">Guardians rank up when a feature Awakens</text></svg>`,
  awaken: `<svg class="fig" viewBox="0 0 240 150">${[0, 1, 2].map((i) => `<rect x="${42 + i * 54}" y="52" width="50" height="50" rx="4" fill="#9b6a3d" stroke="#e5c78c" stroke-width="2"/><circle cx="${67 + i * 54}" cy="77" r="9" fill="#ff7a3c" class="pulse"/>`).join("")}<g class="pop" style="--a:10%"><circle cx="120" cy="77" r="46" fill="none" stroke="#f2d27c" stroke-width="3" class="pulse"/></g><text x="120" y="28" text-anchor="middle">Finish a feature of ONE element</text><text x="120" y="130" text-anchor="middle" style="fill:#f2d27c">Awakens: +3 Harmony, Guardians rank up</text></svg>`,
  wander: `<svg class="fig" viewBox="0 0 240 150">${["M", "P", "S", "C", "W", "R"].map((l, i) => `<g class="bob" style="animation-delay:${i * .25}s"><rect x="${22 + (i % 3) * 66}" y="${28 + Math.floor(i / 3) * 56}" width="44" height="44" rx="6" fill="#8a78c8" stroke="#fff" stroke-width="2"/><text x="${44 + (i % 3) * 66}" y="${56 + Math.floor(i / 3) * 56}" text-anchor="middle" style="font-size:18px">${l}</text></g>`).join("")}</svg>`,
};

export function createMenu(cfg) {
  const { shell, prefs, savePrefs, E, Themes, THEMES, THEME_ORDER, ach, HOW_WANDERERS, hooks } = cfg;
  const doc = document;
  const mk = (tag, cls, html) => { const e = doc.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; };
  if (!doc.getElementById("em-css")) { const st = doc.createElement("style"); st.id = "em-css"; st.textContent = CSS; doc.head.appendChild(st); }
  let screen = "title", from = "menu", howI = 0, root = null;
  const LV = [["gentle", "Gentle", "Relaxed rival. Great for learning.", "leaf"], ["balanced", "Balanced", "Plays fields, finishes features.", "swap"], ["fierce", "Fierce", "Contests everything. Plans ahead.", "flame"]];
  const OPT = [["wanderers", "Wanderer tiles", "Six special tiles with one-off events.", "wand"], ["affinityDepth", "Element bonuses", "Awakening and Resonance points.", "sparkle"], ["fieldAffinity", "Field glow", "+2 for a pure-element field.", "field"], ["draft", "Draft", "Choose 1 of 3 tiles each turn.", "cards"]];

  const setBg = (solid) => { shell.ov.classList.toggle("em-ov-bg", !solid); shell.ov.classList.toggle("em-ov-solid", !!solid); };
  function frame(cls) {
    shell.ov.innerHTML = ""; shell.ov.style.cssText = "position:absolute;inset:0;display:flex;z-index:60;"; setBg(cls === "solid");
    root = mk("div", "em" + (prefs.calm ? " em-calm" : "")); shell.ov.appendChild(root); shell._show(); return root;
  }
  const btn = (label, icon, cls, fn) => { const b = mk("button", "em-b " + (cls || ""), (icon ? ic(icon, 20) : "") + "<span>" + label + "</span>"); b.type = "button"; b.onclick = fn; return b; };
  const back = (fn) => btn("Back", "back", "sm", fn);
  const seg = (items, get, set, after) => { const r = mk("div", "em-seg"); const mark = () => Array.prototype.forEach.call(r.children, (b) => b.classList.toggle("on", String(b.dataset.v) === String(get()))); items.forEach(([v, t]) => { const b = mk("button", "", t); b.type = "button"; b.dataset.v = v; b.onclick = () => { set(v); savePrefs(); mark(); if (after) after(); }; r.appendChild(b); }); mark(); return r; };
  const sec = (label, icon, ...kids) => { const s = mk("div", "em-sec"); s.appendChild(mk("div", "l", (icon ? ic(icon, 15) : "") + label)); kids.forEach((k) => s.appendChild(k)); return s; };
  const toggle = (get, set) => { const t = mk("button", "em-tg" + (get() ? " on" : "")); t.type = "button"; t.setAttribute("role", "switch"); t.setAttribute("aria-checked", String(!!get())); t.onclick = () => { set(!get()); savePrefs(); t.classList.toggle("on", !!get()); t.setAttribute("aria-checked", String(!!get())); }; return t; };

  /* ───────── title ───────── */
  function title() {
    screen = "title"; const r = frame(); r.appendChild(mk("div", "sp"));
    r.appendChild(mk("div", "em-logo", "ELYSIUM<small>REALMS</small>")); r.appendChild(mk("div", "em-tag", shell.o.tagline || "Build the realm. Hold the land."));
    const m = mk("div", "em-menu");
    m.appendChild(btn("Play", "play", "pri", () => setup()));
    if (hooks.hasSave()) m.appendChild(btn("Resume saved realm", "resume", "", () => { shell.hide(); shell.phase = "playing"; hooks.resume(); }));
    if (hooks.hasOnline()) m.appendChild(btn("Play online", "globe", "net", () => { shell.hide(); shell.phase = "playing"; hooks.online(); }));
    m.appendChild(btn("How to play", "book", "", () => { howI = 0; how("menu"); }));
    m.appendChild(btn("Achievements (" + ach.count + "/" + ach.total + ")", "trophy", "", () => ach.openPanel()));
    m.appendChild(btn("Settings", "gear", "", () => settings("menu")));
    r.appendChild(m); r.appendChild(mk("div", "em-foot", "2 to 5 players · works on desktop and phone")); r.appendChild(mk("div", "sp"));
  }

  /* ───────── setup ───────── */
  function setup() {
    screen = "setup"; const r = frame(); const w = mk("div", "em-wrap");
    r.appendChild(mk("div", "em-h", "NEW REALM")); r.appendChild(mk("div", "em-sub", "Choose who plays and which rules to use."));
    const note = mk("div", "em-note"); const upd = () => { note.textContent = prefs.humans > 1 ? "Pass and play: the screen shows whose turn it is. Achievements and the clock are for one human only." : (prefs.n === 5 ? "Five players share 60 tiles: consider turning Draft on." : ""); };
    let hum = null; const humans = () => { const items = []; for (let i = 1; i <= prefs.n; i++) items.push([i, i === 1 ? "1 (you)" : i + ""]); const n = seg(items, () => prefs.humans, (v) => { prefs.humans = +v; }, upd); if (hum) hum.replaceWith(n); hum = n; return n; };
    prefs.humans = Math.min(prefs.humans, prefs.n);
    const pl = seg([[2, "2"], [3, "3"], [4, "4"], [5, "5"]], () => prefs.n, (v) => { prefs.n = +v; prefs.humans = Math.min(prefs.humans, prefs.n); }, () => { humans(); upd(); });
    const hs = humans();
    const two = mk("div", "em-two"); two.appendChild(sec("Players", "users", pl)); two.appendChild(sec("Humans at this screen", "user", hs)); w.appendChild(two);
    const dc = mk("div", "em-cards"); LV.forEach(([id, name, d, icon]) => { const c = mk("button", "em-card", `<span class="t">${ic(icon, 18)}${name}</span><span class="d">${d}</span>`); c.type = "button"; c.dataset.v = id; c.onclick = () => { prefs.level = id; savePrefs(); mark(); }; dc.appendChild(c); });
    const mark = () => Array.prototype.forEach.call(dc.children, (c) => c.classList.toggle("on", c.dataset.v === prefs.level)); mark();
    w.appendChild(sec("Computer difficulty", "crown", dc));
    const oc = mk("div", "em-cards"); OPT.forEach(([k, name, d, icon]) => { const c = mk("button", "em-card", `<span class="t">${ic(icon, 18)}${name}</span><span class="d">${d}</span>`); c.type = "button"; c.setAttribute("aria-pressed", String(!!prefs[k])); const sync = () => { c.classList.toggle("on", !!prefs[k]); c.setAttribute("aria-pressed", String(!!prefs[k])); }; c.onclick = () => { prefs[k] = !prefs[k]; savePrefs(); sync(); }; sync(); oc.appendChild(c); });
    w.appendChild(sec("Rules", "wand", oc));
    const two2 = mk("div", "em-two");
    two2.appendChild(sec("Clock (you, whole game)", "clock", seg([[0, "None"], [15, "15 min"], [25, "25 min"], [40, "40 min"]], () => prefs.minutes | 0, (v) => { prefs.minutes = +v; })));
    const sw = mk("div", "em-sw"), nm = mk("div", "em-note", THEMES[prefs.theme].name);
    const sm = () => Array.prototype.forEach.call(sw.children, (b) => b.classList.toggle("on", b.dataset.t === prefs.theme));
    THEME_ORDER.forEach((id) => { const th = THEMES[id], b = mk("button", ""); b.type = "button"; b.style.cssText = Themes.swatchCss(th); b.dataset.t = id; b.title = th.name; b.setAttribute("aria-label", th.name + " realm look"); b.onclick = () => { hooks.applyTheme(id); nm.textContent = th.name; sm(); }; sw.appendChild(b); }); sm();
    const lk = sec("Realm look", "palette", sw, nm); two2.appendChild(lk); w.appendChild(two2); w.appendChild(note); upd(); r.appendChild(w);
    const bar = mk("div", "em-bar"); bar.appendChild(back(() => title())); bar.appendChild(btn("Start the game", "play", "pri", () => { shell.hide(); shell.phase = "playing"; hooks.start(); })); r.appendChild(bar);
  }

  /* ───────── how to play ───────── */
  const SLIDES = [
    ["Match the edges", "match", "Each turn you draw a land tile and lay it next to the realm. Roads must meet roads, cities meet cities, meadows meet meadows. Glowing spots show where it fits; rotate the tile until it does."],
    ["Roads", "road", "A finished road scores <b>1 point per tile</b>. Put a follower on it after you lay a tile to claim it. When the road closes, the points are yours and the follower walks home."],
    ["Cities", "city", "A closed city pays <b>2 per tile and 2 per pennant</b>. An unfinished city pays less at the end, so close what you can."],
    ["Temples", "temple", "A temple pays <b>9 points</b> once all 8 tiles around it are laid. A follower on it waits until then."],
    ["Fields", "field", "A farmer lying in the meadow scores at the <b>end of the game</b>: 3 points for every finished city that touches the field. Fields are worth a lot, but the piece stays out of play."],
    ["Guardians", "guard", "You have 6 followers and 2 Guardians. A Guardian counts for more in a contest (2, 2, 3, 3 by rank). <b>Warden</b> +1 whenever it scores. <b>Sentinel</b> can be called home early to score. <b>Ascendant</b> pulses +2 for each nearby feature you hold."],
    ["Awakening", "awaken", "Tiles carry an element: Ember, Tide, Gale or Stone. Finish a feature whose tiles <b>all share one element</b> and it Awakens: <span class=\"em-pill\">+3</span> and your Guardians rank up."],
    ["Wanderers", "wander", "Six special tiles are shuffled in. Each triggers a one-time event when laid. A tile that fits nowhere is discarded."],
  ];
  function how(fromScreen) {
    screen = "how"; from = fromScreen || from; const r = frame("solid"); r.appendChild(mk("div", "em-h", "HOW TO PLAY"));
    const box = mk("div", "em-how"); r.appendChild(box);
    const draw = () => {
      box.innerHTML = ""; const [h, fig, p] = SLIDES[howI]; const s = mk("div", "em-slide"); s.innerHTML = FIG[fig] + `<div><h3>${h}</h3><p>${p}</p>${fig === "wander" ? '<div class="em-wd">' + Object.entries(HOW_WANDERERS).map(([k, t]) => `<div>${t}</div>`).join("") + "</div>" : ""}</div>`; box.appendChild(s);
      const dots = mk("div", "em-dots"); SLIDES.forEach((_, i) => { const d = mk("i", i === howI ? "on" : ""); d.onclick = () => { howI = i; draw(); }; dots.appendChild(d); }); box.appendChild(dots);
      const nav = mk("div", "em-bar"); const pv = btn("Previous", "back", "sm", () => { howI = Math.max(0, howI - 1); draw(); }); pv.disabled = howI === 0; pv.style.opacity = howI === 0 ? ".4" : "1";
      const last = howI === SLIDES.length - 1; const nx = btn(last ? "Done" : "Next", last ? "check" : "play", "sm pri", () => { if (last) goBack(); else { howI++; draw(); } }); nav.append(pv, nx); box.appendChild(nav);
      box.appendChild(mk("div", "em-note", "Tools: Hint (H), Undo (Z), Scoreboard (S). Q / E or scroll rotates the tile. R frames the realm."));
    };
    draw();
  }
  const goBack = () => { if (from === "pause") pause(); else title(); };

  /* ───────── settings ───────── */
  function settings(fromScreen) {
    screen = "settings"; from = fromScreen || from; const r = frame("solid"); r.appendChild(mk("div", "em-h", "SETTINGS")); const w = mk("div", "em-wrap");
    const slider = (name, desc, get, set) => { const row = mk("div", "em-row"); row.appendChild(mk("div", "", `<div class="n">${name}</div><div class="d">${desc}</div>`)); const s = mk("input"); s.type = "range"; s.min = 0; s.max = 100; s.value = Math.round(get() * 100); s.setAttribute("aria-label", name); s.oninput = () => set(s.value / 100); row.appendChild(s); return row; };
    const tgl = (name, desc, get, set) => { const row = mk("div", "em-row"); row.appendChild(mk("div", "", `<div class="n">${name}</div><div class="d">${desc}</div>`)); row.appendChild(toggle(get, set)); return row; };
    const au = mk("div"); au.append(
      slider("Music", "Background music volume", () => shell.musicVolume, (v) => { shell.musicVolume = v; try { shell.o.onMusicVolume(v); } catch (e) {} shell._persist(); }),
      slider("Sound effects", "Tile, piece and scoring sounds", () => shell.sfxVolume, (v) => { shell.sfxVolume = v; window.FFG.sfxVolume = v; shell._persist(); }));
    w.appendChild(sec("Audio", "play", au));
    const qr = mk("div", "em-row"); qr.appendChild(mk("div", "", '<div class="n">Graphics quality</div><div class="d">Low is best for older phones</div>'));
    qr.appendChild(seg([["low", "Low"], ["med", "Medium"], ["high", "High"]], () => shell.quality, (v) => { shell.quality = v; try { window.FFG.applyQuality && window.FFG.applyQuality(v); } catch (e) {} shell._persist(); }));
    qr.lastChild.style.flex = "0 1 230px";
    const vis = mk("div"); vis.append(qr,
      tgl("Camera follows the action", "Pans to each new tile", () => prefs.follow, (v) => { prefs.follow = v; }),
      tgl("Colour-blind palette", "Distinct blue / orange / teal / pink / yellow set", () => !!prefs.cb, (v) => { prefs.cb = v; hooks.setCb(v); }),
      tgl("Reduce motion", "Stops the slow camera spin and long animations", () => !!prefs.calm, (v) => { prefs.calm = v; hooks.setCalm(v); root.classList.toggle("em-calm", v); }),
      tgl("Show where a tile can go", "Glowing legal spots", () => prefs.pads, (v) => { prefs.pads = v; }),
      tgl("Preview points before placing", "Shows what a placement would score", () => prefs.preview, (v) => { prefs.preview = v; }));
    w.appendChild(sec("Display and play", "eye", vis));
    const k = mk("div", "em-keys"); [["Drag a tile", "Pick it from the stack, drop on a glowing spot"], ["R, Q / E, scroll, 2nd tap", "Rotate the held tile"], ["Drag a piece", "From your supply onto a marker"], ["Enter", "Confirm"], ["H / Z / S", "Hint / Undo / Scoreboard"], ["Right-drag, W A S D", "Orbit / pan; R frames the realm"], ["Esc", "Pause"]].forEach(([a, b]) => { k.appendChild(mk("kbd", "", a)); k.appendChild(mk("span", "", b)); });
    w.appendChild(sec("Controls", "book", k)); r.appendChild(w);
    const bar = mk("div", "em-bar"); bar.appendChild(back(goBack)); r.appendChild(bar);
  }

  /* ───────── pause ───────── */
  function pause() {
    screen = "pause"; from = "pause"; const r = frame("solid"); r.appendChild(mk("div", "sp")); const p = mk("div", "em-pause"); p.appendChild(mk("div", "em-h", "PAUSED"));
    p.appendChild(btn("Resume", "play", "pri", () => shell.resume()));
    p.appendChild(btn("Settings", "gear", "", () => settings("pause")));
    p.appendChild(btn("How to play", "book", "", () => { howI = 0; how("pause"); }));
    p.appendChild(btn("Achievements", "trophy", "", () => ach.openPanel()));
    p.appendChild(btn("Restart game", "resume", "", () => { shell.hide(); shell.phase = "playing"; shell.o.onResume && shell.o.onResume(); hooks.restart(); }));
    p.appendChild(btn("Quit to menu", "home", "danger", () => { shell.phase = "menu"; shell.o.onResume && shell.o.onResume(); hooks.goMenu(); }));
    r.appendChild(p); r.appendChild(mk("div", "sp"));
  }

  /* ───────── wiring ───────── */
  shell.menu = function () { shell.phase = "menu"; shell.ov.dataset.ended = ""; title(); };
  shell.settings = function () { settings(shell.phase === "paused" ? "pause" : "menu"); };
  shell.tutorial = function () { howI = 0; how(shell.phase === "paused" ? "pause" : "menu"); };
  shell.pause = function () { if (shell.phase !== "playing") return; shell.phase = "paused"; pause(); if (shell.o.onPause) shell.o.onPause(); };
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || shell.ov.style.display === "none" || ach.isOpen()) return;
    if (shell.phase === "menu" && screen !== "title") { e.preventDefault(); e.stopImmediatePropagation(); title(); }
    else if (shell.phase === "paused" && (screen === "settings" || screen === "how")) { e.preventDefault(); e.stopImmediatePropagation(); pause(); }
  }, true);
  return { title, setup, pause, how, settings, get screen() { return screen; } };
}

/** Okabe-Ito-leaning seat palette for colour-blind players (blue, orange, teal, pink, yellow remain distinct in lightness too) */
export const CB_COLORS = ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#f0e442"];
