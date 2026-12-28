/**
 * ONE LOOK for everything drawn over the game: type sizes, spacing, frame.
 *
 *   type    --t-title 26  --t-name 18  --t-body 14  --t-small 12.5  --t-label 12
 *           titles and names in the book face, everything read at speed in the plain one
 *   space   4 / 8 / 12 / 16 / 24
 *   frame   ink ground, one hairline in the realm's colour, a second faint one inside
 *           it, bright corner ticks. Square corners: cut, not moulded.
 *
 * Loaded once by the first block that needs it. Every rule starts with `html`, so
 * it wins over the block's own sheet whichever is added first.
 */
const FACE = '"Palatino Linotype", Palatino, "Book Antiqua", "URW Palladio L", Georgia, "Noto Serif", serif';
const TICK = "linear-gradient(var(--wk), var(--wk))";

const THEME = `
:root {
  --f-book: ${FACE};
  --f-read: "Segoe UI", system-ui, -apple-system, Roboto, sans-serif;
  --t-title: 26px; --t-name: 18px; --t-body: 14px; --t-small: 12.5px; --t-label: 12px;
  --ink-0: rgba(7, 12, 19, 0.94); --ink-1: rgba(12, 20, 30, 0.90); --ink-2: rgba(20, 32, 45, 0.72);
  --tx-1: rgba(243, 249, 253, 0.96); --tx-2: rgba(212, 229, 241, 0.80); --tx-3: rgba(196, 218, 234, 0.62);
  --hair: rgba(168, 206, 230, 0.24); --hair-2: rgba(168, 206, 230, 0.12);
  --brass: #e8c078; --wake: #8fe0ff;
}

/* ---- panels: map, journal, shrine, picks ---- */
html .dwu-panel, html .dwr-modal { font-family: var(--f-read); color: var(--tx-1); }
/* Panels are not scaled as blocks: their type follows the text size instead. */
html .dwu-panel, html .dwr-modal {
  --pk: clamp(1, var(--dw-ui, 1), 1.5);
  --t-title: calc(26px * var(--pk)); --t-name: calc(18px * var(--pk)); --t-body: calc(14px * var(--pk));
  --t-small: calc(12.5px * var(--pk)); --t-label: calc(12px * var(--pk));
}
html .dwu-kicker, html .dwu-foot, html .dwu-sec, html .dwu-sub, html .dwu-row .rt, html .dwu-pill, html .dwu-stat i, html .dwu-tab span,
html .dwr-kicker, html .dwr-foot, html .dwr-key, html .dwr-rowlabel, html .dwr-chip i, html .dwr-navb span,
html .dwr-sec, html .dwr-shoprow .dwr-sname i, html .dwr-slot i, html .dwm-mark i { font-size: var(--t-label) !important; }
html .dwu-panel { --wk: var(--dwu-accent); }
html .dwr-modal, html #dw-driftmark { --wk: var(--dwr-accent); }
html .dwu-card, html .dwr-panel {
  border-radius: 3px; border: 1px solid var(--hair);
  background:
    ${TICK} left top / 22px 2px no-repeat, ${TICK} left top / 2px 22px no-repeat,
    ${TICK} right top / 22px 2px no-repeat, ${TICK} right top / 2px 22px no-repeat,
    ${TICK} left bottom / 22px 2px no-repeat, ${TICK} left bottom / 2px 22px no-repeat,
    ${TICK} right bottom / 22px 2px no-repeat, ${TICK} right bottom / 2px 22px no-repeat,
    radial-gradient(120% 70% at 50% 0%, rgba(38, 60, 80, 0.50), transparent 70%),
    linear-gradient(180deg, var(--ink-1), var(--ink-0));
  box-shadow: 0 18px 60px rgba(0, 0, 0, 0.62);
}
html .dwu-card::after, html .dwr-panel::after {
  left: 6px; right: 6px; top: 6px; bottom: 6px; height: auto; border-radius: 0;
  background: none; border: 1px solid var(--hair-2); pointer-events: none;
}
html .dwu-kicker, html .dwr-kicker { font: 600 var(--t-label)/1 var(--f-read); letter-spacing: 0.20em; }
html .dwu-title, html .dwr-title {
  font: 400 var(--t-title)/1.15 var(--f-book); letter-spacing: 0.01em; margin-top: 8px;
}
html .dwu-foot, html .dwr-foot { font: 500 var(--t-label)/1.5 var(--f-read); letter-spacing: 0.02em; color: var(--tx-3); }
html .dwu-tab, html #dw-shrine .dwr-navb, html .dwr-btn, html #dw-map .dwm-btn {
  border-radius: 2px; border: 1px solid var(--hair-2); background: rgba(14, 24, 35, 0.60);
  font: 600 var(--t-body)/1 var(--f-read); letter-spacing: 0.01em;
  transition: background 120ms ease, border-color 120ms ease, color 120ms ease;
}
html .dwu-tab:hover, html #dw-shrine .dwr-navb:hover, html .dwr-btn:hover, html #dw-map .dwm-btn:hover {
  border-color: var(--hair); background: rgba(34, 54, 72, 0.70);
}
html .dwu-tab.cur, html #dw-shrine .dwr-navb.cur {
  color: var(--tx-1); border-color: var(--hair);
  background: linear-gradient(90deg, rgba(52, 82, 106, 0.72), rgba(24, 40, 55, 0.66));
  box-shadow: inset 3px 0 0 var(--wk);
}
html #dw-shrine .dwr-navb.cur.zone { box-shadow: inset 3px 0 0 var(--wk), 0 0 0 1px var(--wk); }
html .dwr-btn { border-color: var(--wk); background: linear-gradient(180deg, rgba(48, 78, 102, 0.85), rgba(24, 42, 58, 0.9)); }
html .dwr-btn.dim { border-color: var(--hair-2); background: none; }
html #dw-shrine .dwr-purse { border-radius: 2px; border-color: var(--hair-2); background: rgba(14, 24, 35, 0.60); }
html .dwu-row, html .dwu-lore, html .dwu-stat, html #dw-shrine .dwr-shoprow, html #dw-shrine .dwr-slot,
html .dwr-chip { border-radius: 2px; }
html .dwr-chip { border-color: var(--hair-2); background: rgba(18, 29, 41, 0.72); }
html .dwr-chip:not(.dim):hover { border-color: var(--hair); background: rgba(34, 54, 72, 0.70); }
html .dwr-chip.on { border-color: var(--wk); box-shadow: inset 3px 0 0 var(--wk); }
html .dwr-chip b, html #dw-shrine .dwr-shoprow .dwr-sname b, html #dw-shrine .dwr-slot b { font: 600 var(--t-body)/1.3 var(--f-read); }
html .dwr-chip i, html #dw-shrine .dwr-shoprow .dwr-sname i, html #dw-shrine .dwr-slot i, html .dwr-note {
  font: 500 var(--t-small)/1.4 var(--f-read); color: var(--tx-2);
}
html #dw-shrine .dwr-sec { font: 600 var(--t-label)/1.2 var(--f-read); letter-spacing: 0.12em; color: var(--tx-3); }
html .dwr-rowlabel { font: 600 var(--t-small)/1.35 var(--f-read); font-size: var(--t-small) !important; letter-spacing: 0; text-transform: none; color: var(--tx-2); }
html #dw-shrine .dwr-rowlabel { width: calc(150px * var(--pk)); }
html #dw-shrine .dwr-panel { width: min(calc(860px * var(--pk)), calc(100vw - 24px)); padding: 22px 26px 16px; }
html #dw-shrine .dwr-nav { width: calc(164px * var(--pk)); }
html #dw-shrine .dwr-navb span { left: 12px; }
html #dw-shrine .dwr-navb { padding: 11px 12px 11px calc(14px + 20px * var(--pk)); }
html #dw-shrine .dwr-pane { max-height: min(calc(460px * var(--pk)), calc(100vh - 190px * var(--pk))); }
html #dw-shrine .dwr-purse { font: 600 var(--t-body)/1 var(--f-read); }
html #dw-shrine .dwr-status { font: 600 var(--t-small)/1.4 var(--f-read); }
html #dw-boonpick .dwr-panel { padding: 22px 26px 16px; }
html .dwr-chip.focus, html .dwr-card.focus, html .dwr-btn.focus { outline: 2px solid var(--wk); outline-offset: 1px; }

/* a pick is the one moment the game stops for: give the two cards the room */
html .dwr-card {
  width: calc(290px * var(--pk)); min-height: calc(236px * var(--pk)); padding: 58px 22px 20px; border-radius: 3px;
  display: flex; flex-direction: column; justify-content: flex-start;
  border: 1px solid var(--hair); background:
    radial-gradient(70% 46% at 50% 0%, rgba(120, 190, 226, 0.16), transparent 72%),
    linear-gradient(180deg, rgba(24, 38, 52, 0.86), rgba(10, 17, 25, 0.92));
}
html .dwr-card::before { content: ""; position: absolute; left: 22px; top: 22px; width: 34px; height: 22px;
  background: var(--wk); opacity: 0.55; -webkit-mask: var(--m-wave) center / contain no-repeat; mask: var(--m-wave) center / contain no-repeat; }
html .dwr-card.sel { border-color: var(--wk); box-shadow: 0 0 0 1px var(--wk), 0 10px 34px rgba(0, 0, 0, 0.5); }
html .dwr-card.sel::before { opacity: 1; }
html .dwr-cname { font: 400 calc(22px * var(--pk))/1.2 var(--f-book); }
html .dwr-ceff { font: 600 var(--t-body)/1.4 var(--f-read); margin: 8px 0 14px; }
html .dwr-cflav { font: italic 400 var(--t-body)/1.5 var(--f-book); color: var(--tx-2); margin-top: auto; }
html .dwr-key { border-radius: 2px; right: 14px; top: 14px; padding: 4px 8px; border-color: var(--hair); }
:root { --m-wave: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 34 22' fill='none' stroke='%23000' stroke-width='2' stroke-linecap='round'%3E%3Cpath d='M1 17c7 0 9-14 17-14 6 0 8 4 7 8-1 3-5 3-6 1'/%3E%3Cpath d='M9 20c5-1 7-4 9-6M22 19c4 0 7-1 11-4'/%3E%3C/svg%3E"); }

/* nothing there yet: say so, quietly, in the same place every time */
html .dw-empty { padding: 18px 14px; border: 1px dashed var(--hair-2); text-align: center;
  font: 500 var(--t-small)/1.5 var(--f-read); color: var(--tx-3); }

/* ---- the riding HUD ---- */
html .hud-bar { height: 18px; border-radius: 2px; border-color: rgba(180, 214, 236, 0.34); background: rgba(6, 11, 17, 0.72); }
html .hud-fill { border-radius: 1px; }
html .hud-health { height: 20px; }
html .hud-bar::after { display: none; }
html #hud .hud-health .hud-fill { background: linear-gradient(180deg, #f0a468, #c4582e 55%, #963b20); }
html #hud .hud-mana .hud-fill { background: linear-gradient(180deg, #b8e8ff, #58a8d6 55%, #357aa6); }
html .hud-val { font: 600 var(--t-label)/1 var(--f-read); font-variant-numeric: tabular-nums; }
html .hud-glass { border-radius: 2px; height: 22px; border-color: var(--hair-2); background: rgba(6, 11, 17, 0.62); }
html .hud-glass .hud-glass-l { color: var(--tx-2); }
html .sb-slot { border-radius: 3px; border-color: rgba(180, 214, 236, 0.32);
  background: linear-gradient(180deg, rgba(20, 32, 44, 0.72), rgba(7, 12, 18, 0.84)); }
html .sb-cd { border-radius: 2px; }
html .sb-slot svg { stroke: #e2f1fb; opacity: 1; stroke-width: 1.6; }
html .sb-bind { color: var(--tx-1); right: 0; bottom: 0; padding: 2px 4px 1px; background: rgba(5, 9, 14, 0.72); border-top-left-radius: 2px; }
html .sb-slot[data-spell="6"], html .sb-slot[data-spell="0"] { border-color: rgba(190, 226, 246, 0.5); }
html #minimap { border: 0; box-shadow: 0 0 0 1px rgba(8, 14, 20, 0.9), 0 0 0 3px rgba(186, 214, 232, 0.55), 0 0 0 4px rgba(8, 14, 20, 0.75), 0 4px 14px rgba(0, 0, 0, 0.5); }
html #minimap .mm-n { font: 700 var(--t-label)/1 var(--f-read); color: #fff; }

/* the quest card, hints and prompts: the same ink, hairline and corners */
html #dw-tracker { border-radius: 3px; border: 0; border-left: 2px solid var(--qt-accent); padding: 11px 14px 12px;
  background: linear-gradient(270deg, rgba(8, 14, 21, 0.80), rgba(10, 18, 27, 0.66)); box-shadow: none; }
html #dw-tracker .qt-title { font: 400 18px/1.2 var(--f-book); }
html #dw-tracker .qt-text { font: 500 13px/1.4 var(--f-read); }
html .dw-hint { border-radius: 3px; }
/* the opening list of keys: two short lines under the bar, never through it */
html #hint { text-transform: none; letter-spacing: 0.01em; line-height: 1.25 !important; bottom: 5px !important;
  max-width: calc((100vw - 270px) / var(--dw-ui)) !important; color: rgba(226, 236, 246, 0.66); }
@media (max-width: 860px) { html #hint { display: none; } }

/* nothing on the riding screen is set smaller than this */
html #dw-tracker .qt-kicker, html #dw-dialogue .dl-who, html #dw-banner .tb-kick, html .dw-toast .tt-kick {
  font: 600 11.5px/1.1 var(--f-read); letter-spacing: 0.14em; }
html #dw-dialogue .dl-more { font: 600 11px/1 var(--f-read); letter-spacing: 0.02em; }
html .dw-toast .tt-sub { font-size: 12px; }
html #enemybars .eb-name { font: 600 11.5px/1 var(--f-read); }
html #enemybars .st-slow { font-size: 11px; }
html #wa-trial .wa-t-name, html #wa-trial .wa-t-sub { font-size: 12px; letter-spacing: 0.08em; }

/* An errand's panel: two thin lines on the bar, not a box over the rider's legs */
html #dw-act { display: grid; grid-template-columns: auto 1fr auto; column-gap: 12px; align-items: center; row-gap: 4px;
  bottom: calc(112px * var(--dw-ui, 1)); width: 360px; padding: 6px 13px 7px; border-radius: 3px;
  background: linear-gradient(180deg, rgba(8, 14, 21, 0.50), rgba(8, 14, 21, 0.68)); box-shadow: none; }
html #dw-act .ja-top { display: contents; }
html #dw-act .ja-name { grid-area: 1 / 1; }
html #dw-act .ja-bar { grid-area: 1 / 2; margin: 0; height: 6px; }
html #dw-act .ja-num { grid-area: 1 / 3; }
html #dw-act .ja-num:empty { display: none; }
html #dw-act .ja-help { grid-area: 2 / 1 / 3 / 4; line-height: 1.2; }
@media (max-height: 520px) { html #dw-act { bottom: calc(80px * var(--dw-ui, 1)); width: 300px; } }

/* a big window: the journal, the choice card and the pause pages grow with the rest */
html #dw-journal .dwu-card { width: min(calc(980px * var(--pk)), calc(100vw - 32px)); height: min(calc(660px * var(--pk)), calc(100vh - 40px)); }
html .dwu-row .tx b { font-size: calc(13.5px * var(--pk)); }
html .dwu-row .tx i, html .dwu-row .rt { font-size: var(--t-label) !important; }
html .dwu-lore b, html .dwu-lore p { font-size: calc(13px * var(--pk)); }
html .dwu-note, html .dwj-head i { font-size: var(--t-small); }
html .dwu-stat b { font-size: calc(20px * var(--pk)); }
html .dwu-stat i, html .dwu-stat small, html .dwu-pill, html .dwu-sub { font-size: var(--t-label) !important; }
html #dw-journeypick .dwr-panel { max-width: calc(680px * var(--pk)); }
html #dw-journeypick .jp-ask, html #dw-journeypick .dwr-cflav, html #dw-journeypick .dwr-ceff { font-size: var(--t-body); }
html .ffg-shell-overlay > * { zoom: clamp(1, var(--dw-ui, 1), 1.5); }

/* toasts and the banner */
html .dw-toast { border-radius: 3px; }
html #dw-banner .tb-title { font-family: var(--f-book); font-weight: 400; }
html #dw-driftmark { border-radius: 3px; border-color: var(--hair); background: linear-gradient(180deg, var(--ink-1), var(--ink-0)); }

/* ---- small and narrow windows ---- */
@media (max-width: 760px) {
  html #dw-shrine .dwr-body { flex-direction: column; min-height: 0; gap: 10px; }
  html #dw-shrine .dwr-nav { width: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(calc(84px * var(--pk)), 1fr)); gap: 4px; }
  html #dw-shrine .dwr-navb { padding: 11px 2px 11px 20px; white-space: nowrap; font-size: var(--t-small); }
  html .dwu-foot, html .dwr-foot { display: none; }
  html #dw-shrine .dwr-navb span { left: 8px; }
  html #dw-shrine .dwr-pane { max-height: calc(100vh - 250px); }
  html #dw-shrine .dwr-rowlabel { width: 100%; }
  html #dw-shrine .dwr-panel, html #dw-boonpick .dwr-panel { width: calc(100vw - 16px); max-height: calc(100vh - 16px); overflow-y: auto; padding: 16px 14px 12px; }
  html .dwr-rows { min-width: 0; }
  html .dwr-row { flex-wrap: wrap; }
  html .dwr-rowlabel { width: 100%; }
  html .dwr-card { width: 100%; min-height: 0; padding: 16px 48px 14px 62px; }
  html .dwr-card::before { left: 16px; top: 18px; }
  html .dwr-cards { gap: 10px; }
}
/* a phone on its side: the pages close up so all eight are in reach */
@media (max-height: 480px) and (min-width: 761px) {
  html #dw-shrine .dwr-panel { padding: 12px 18px 8px; }
  html #dw-shrine .dwr-body { gap: 14px; }
  html #dw-shrine .dwr-nav { gap: 3px; }
  html #dw-shrine .dwr-navb { padding-top: 8px; padding-bottom: 8px; min-height: 0; }
  html #dw-shrine .dwr-pane { max-height: calc(100vh - 100px); }
  html #dw-shrine .dwr-foot { display: none; }
  /* both cards, reward and all, without a scroll */
  html #dw-journeypick .dwr-panel { max-width: 700px; padding: 12px 18px 12px; }
  html #dw-journeypick .dwr-title { font-size: 20px; margin: 4px 0 2px; }
  html #dw-journeypick .jp-ask { margin: 0 0 8px; }
  html #dw-journeypick .dwr-card { padding: 14px 16px 12px; }
  html #dw-journeypick .dwr-card::before { display: none; }
  html #dw-journeypick .dwr-foot { display: none; }
}
/* a chapter's list on a phone: what is left, one line each, clear of the thumb buttons */
@media (max-height: 520px) {
  html body.dw-touch #dw-tracker.chapter .qt-text, html body.dw-touch #dw-tracker .qt-deed.done { display: none; }
  html body.dw-touch #dw-tracker.chapter { width: 268px; }
  html body.dw-touch #dw-tracker .qt-deed { font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; margin-top: 3px; }
}
/* The bar and the round map share the bottom edge. In a narrow window the bar
   keeps it (it is pressed) and the map moves up over its left end. */
@media (max-width: 860px) {
  html body:not(.dw-touch) #minimap { bottom: calc(118px * var(--dw-ui)) !important; scale: calc(var(--dw-ui) * 0.72); }
}
/* Upright: beside the quest card, under the bars. */
@media (max-width: 600px) {
  html body:not(.dw-touch) #minimap { left: 12px; bottom: auto !important; top: calc(100px * var(--dw-ui)) !important;
    scale: calc(var(--dw-ui) * 0.64); transform-origin: 0 0; }
  html #dw-compass { top: 30vh; }
}
@media (max-width: 860px) {
  html body:not(.dw-touch) #spellbar { gap: 5px; }
}
@media (max-width: 460px) {
  html body #spellbar .sb-slot { width: 40px; height: 40px; }
  html body #spellbar .sb-slot svg { width: 22px; height: 22px; margin: -13px 0 0 -11px; }
}
`;

let _done = false;
export function ensureTheme() {
    if (_done || typeof document === "undefined") return;
    _done = true;
    const s = document.createElement("style");
    s.id = "dw-theme";
    s.textContent = THEME;
    document.head.appendChild(s);
}
