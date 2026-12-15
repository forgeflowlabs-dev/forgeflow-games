/**
 * FFG runtime — 3d/rummikub_ui.js  (ES module)
 * All the DOM for Rummikub that sits on top of the canvas: status pill, player panel + turn log,
 * the tool buttons, the Draw / End turn bar with the opening-meld progress, the table-style
 * popover, confirm + result cards and toasts. Pure DOM — it knows nothing about three.js or the
 * rules; ffg_rummikub3d.js feeds it state and handles the callbacks. (Same cg- panel system as the
 * chess / checkers / backgammon games.)
 *
 * Kept SEPARATE from kernel.hud(): that call rewrites hudEl.innerHTML on every update, which would
 * destroy buttons mid-click. Everything here is created once and patched.
 */

const ICON = {
  undo:   '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  reset:  '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  hint:   '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  sort:   '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="m21 8-4-4-4 4"/><path d="M17 4v16"/>',
  flag:   '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  plus:   '<path d="M5 12h14"/><path d="M12 5v14"/>',
  palette:'<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  tile:   '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M12 8v8"/><path d="M8 12h8"/>',
  check:  '<path d="M20 6 9 17l-5-5"/>',
};
const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

const CSS = `
.cg-root{position:absolute;inset:0;pointer-events:none;z-index:30;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#e9eef7;--cg-accent:#d8b348;--cg-ok:#58d68d;--cg-bad:#ff6b57;--cg-panel:rgba(13,17,25,.80);--cg-line:rgba(255,255,255,.09)}
.cg-root *{box-sizing:border-box}
.cg-root button{font-family:inherit}
.cg-panel{background:var(--cg-panel);border:1px solid var(--cg-line);border-radius:12px;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:auto}
.cg-hidden{display:none!important}
.cg-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:7px 20px 8px;text-align:center;pointer-events:none;min-width:210px;max-width:calc(100% - 700px)}
.cg-status .t{font-size:17px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:9px;color:var(--cg-ok);white-space:nowrap}
.cg-status .t i{width:9px;height:9px;border-radius:50%;background:currentColor;box-shadow:0 0 10px currentColor;flex:none}
.cg-status.opp .t{color:#ffb089}.cg-status.think .t{color:#9ecbff}.cg-status.over .t{color:var(--cg-accent)}
.cg-status.think .t i{animation:cgpulse 1s ease-in-out infinite}
.cg-status .s{font-size:11.5px;opacity:.75;margin-top:2px;letter-spacing:.3px}
.cg-status .s.warn{color:#ffd27a;opacity:1}
@keyframes cgpulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.cg-tools{position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.cg-grp{display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:12px}
.cg-grp .lbl{font-size:9px;letter-spacing:1.6px;opacity:.5;text-align:center;margin:1px 0 0;text-transform:uppercase}
.cg-row{display:flex;gap:4px}
.cg-btn{position:relative;width:40px;height:40px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.05);color:#dde5f2;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,transform .08s,color .12s,border-color .12s;padding:0;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.cg-btn:hover{background:rgba(255,255,255,.14);color:#fff;border-color:var(--cg-line)}
.cg-btn:active{transform:scale(.93)}
.cg-btn:focus-visible,.cg-act:focus-visible,.cg-go:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-btn[disabled]{opacity:.32;cursor:default;pointer-events:none}
.cg-btn.on{background:rgba(216,179,72,.22);border-color:var(--cg-accent);color:#fff}
.cg-btn.pri{background:linear-gradient(#e6c565,#c79a2c);color:#201605}
.cg-btn.danger:hover{background:rgba(255,107,87,.22);color:#ffd6cf}
.cg-btn[data-tip]:hover::after{content:attr(data-tip);position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;background:rgba(5,8,12,.94);color:#fff;font-size:12px;padding:5px 9px;border-radius:6px;border:1px solid var(--cg-line);pointer-events:none;z-index:5}
.cg-btn .badge{position:absolute;right:-3px;top:-3px;min-width:15px;height:15px;border-radius:8px;background:var(--cg-accent);color:#201605;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 3px}
.cg-side{position:absolute;top:12px;left:12px;width:272px;display:flex;flex-direction:column;overflow:hidden}
.cg-pl{display:flex;align-items:center;gap:9px;padding:8px 11px;min-height:46px;border-left:3px solid transparent;transition:background .2s,border-color .2s}
.cg-pl.act{background:rgba(216,179,72,.13);border-left-color:var(--cg-accent)}
.cg-pl .av{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;color:#10131a;border:1px solid var(--cg-line)}
.cg-pl .info{min-width:0;flex:1}
.cg-pl .nm{font-size:13px;font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cg-pl .sb{font-size:10.5px;opacity:.62;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cg-pl .cnt{flex:none;text-align:center;min-width:42px;padding:4px 7px;border-radius:8px;background:rgba(255,255,255,.07);font:800 17px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums}
.cg-pl .cnt small{display:block;font:600 8.5px/1.2 'Segoe UI',sans-serif;opacity:.55;letter-spacing:.6px;margin-top:2px;text-transform:uppercase}
.cg-sep{height:1px;background:var(--cg-line)}
.cg-pl+.cg-pl{border-top:1px solid var(--cg-line)}
.cg-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 11px 5px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
.cg-log{max-height:min(30vh,260px);min-height:60px;overflow-y:auto;padding:2px 11px 8px;font-size:12px;line-height:1.4;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-log div{padding:2px 0;border-bottom:1px solid rgba(255,255,255,.04)}
.cg-log div b{font-weight:700}
.cg-log .empty{opacity:.45;font-style:italic;padding:12px 0;text-align:center;border:0}
.cg-chips{position:absolute;top:58px;left:8px;right:8px;display:none;gap:6px;justify-content:center;flex-wrap:wrap;pointer-events:none}
.cg-chip{display:flex;align-items:center;gap:6px;padding:3px 9px 3px 4px;border-radius:14px;font-size:12px;font-weight:700;background:var(--cg-panel);border:1px solid var(--cg-line)}
.cg-chip.act{border-color:var(--cg-accent);background:rgba(216,179,72,.22)}
.cg-chip .av{width:20px;height:20px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:800;color:#10131a}
.cg-center{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;align-items:center;gap:10px;pointer-events:none}
.cg-meld{padding:7px 12px;border-radius:11px;font-size:12.5px;font-weight:700;letter-spacing:.3px;min-height:40px;display:flex;flex-direction:column;justify-content:center;text-align:center;line-height:1.25;max-width:210px}
.cg-meld small{font-weight:600;opacity:.65;font-size:10.5px}
.cg-meld.ok{color:var(--cg-ok)}.cg-meld.warn{color:#ffd27a}.cg-meld.bad{color:#ff9a88}
.cg-go{pointer-events:auto;padding:11px 22px;border-radius:11px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);color:#eef3fb;font-weight:800;font-size:14px;letter-spacing:1px;cursor:pointer;display:flex;align-items:center;gap:7px;min-height:44px;touch-action:manipulation;-webkit-tap-highlight-color:transparent;transition:transform .08s,background .12s}
.cg-go:hover{background:rgba(255,255,255,.18)}
.cg-go:active{transform:scale(.96)}
.cg-go.pri{border-color:#e6c565;background:linear-gradient(#e6c565,#c79a2c);color:#201605;box-shadow:0 6px 22px rgba(216,179,72,.35)}
.cg-go.pri:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-go[disabled]{opacity:.38;cursor:default;pointer-events:none;box-shadow:none;animation:none}
.cg-go.pulse:not([disabled]){animation:cgbob 1.6s ease-in-out infinite}
@keyframes cgbob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.cg-timer{pointer-events:none;font:800 20px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums;padding:9px 12px;min-width:62px;text-align:center;border-radius:11px}
.cg-timer.low{color:#ff9a88}.cg-timer.crit{background:#ff6b57;color:#fff;animation:cgblink .8s ease-in-out infinite}
@keyframes cgblink{0%,100%{opacity:1}50%{opacity:.55}}
.cg-pop{position:absolute;top:12px;right:68px;width:272px;padding:12px 13px 11px;z-index:4}
.cg-pop h4{margin:0 0 8px;font-size:10.5px;letter-spacing:1.6px;opacity:.65;font-weight:700;text-transform:uppercase}
.cg-sw{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.cg-sw button{display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:inherit;cursor:pointer;padding:0;font-size:9.5px;opacity:.85;-webkit-tap-highlight-color:transparent}
.cg-sw b{display:block;width:100%;aspect-ratio:1.5;border-radius:8px;border:2px solid transparent;transition:transform .1s,border-color .1s}
.cg-sw button:hover b{transform:scale(1.05)}.cg-sw button.sel b{border-color:#fff}.cg-sw button.sel{opacity:1;font-weight:700}
.cg-tog{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:7px 0 0}
.cg-tog input{accent-color:var(--cg-accent);width:16px;height:16px}
.cg-pop hr{border:0;height:1px;background:var(--cg-line);margin:11px 0 3px}
.cg-modal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,10,.5);pointer-events:auto;z-index:8;animation:cgfade .18s ease-out}
.cg-card{background:linear-gradient(#171d2a,#0f131c);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:22px 26px;min-width:280px;max-width:min(440px,92vw);max-height:92%;overflow:auto;text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.6);animation:cgpop .22s cubic-bezier(.2,1.2,.4,1)}
.cg-card h2{margin:0;font-size:30px;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.cg-card p{margin:8px 0 0;opacity:.8;font-size:14px;line-height:1.45}
.cg-card .acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px}
.cg-card table{margin:12px auto 0;border-collapse:collapse;font-size:13px;min-width:70%}
.cg-card td,.cg-card th{padding:4px 10px;text-align:right}.cg-card td:first-child,.cg-card th:first-child{text-align:left}
.cg-card th{font-size:10px;letter-spacing:1.2px;opacity:.55;font-weight:700;text-transform:uppercase}
.cg-card tr.me td{font-weight:800;color:var(--cg-accent)}
.cg-act{padding:10px 20px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#eef3fb;font-weight:700;letter-spacing:.8px;font-size:13px;cursor:pointer;min-width:112px;min-height:42px}
.cg-act:hover{background:rgba(255,255,255,.16)}
.cg-act.pri{background:linear-gradient(#e6c565,#c79a2c);border-color:#e6c565;color:#201605}
.cg-act.bad{background:linear-gradient(#ff8a78,#d9493a);border-color:#ff8a78;color:#2a0a05}
.cg-toast{position:absolute;left:50%;bottom:74px;transform:translateX(-50%);padding:8px 16px;font-size:13px;font-weight:600;pointer-events:none;opacity:0;transition:opacity .2s;max-width:min(92vw,520px);text-align:center}
.cg-toast.show{opacity:1}
.cg-help{position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.55;pointer-events:none;max-width:30vw;line-height:1.5}
@keyframes cgfade{from{opacity:0}to{opacity:1}}
@keyframes cgpop{from{opacity:0;transform:translateY(14px) scale(.94)}to{opacity:1;transform:none}}
@media (min-width:821px) and (max-width:1199px){.cg-log,.cg-mhead,.cg-sep.m{display:none}.cg-side{width:236px}.cg-status{max-width:calc(100% - 640px)}.cg-help{display:none}}
@media (max-width:820px){
  .cg-status{max-width:calc(100% - 16px);top:6px;padding:4px 14px 5px;min-width:150px}.cg-status .t{font-size:14px}.cg-status .s{font-size:11px}
  .cg-side{display:none}.cg-chips{display:flex}
  .cg-tools{top:auto;bottom:6px;right:auto;left:6px;flex-direction:row;align-items:flex-end;justify-content:flex-start;gap:0;flex-wrap:wrap;max-width:calc(100% - 146px)}
  .cg-grp{flex-direction:row;padding:3px;background:none;border:0;box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none}.cg-grp .lbl{display:none}
  .cg-btn{width:40px;height:40px;background:rgba(13,17,25,.82);border:1px solid var(--cg-line)}
  .cg-btn[data-tip]:hover::after{display:none}
  .cg-pop{top:auto;bottom:104px;right:8px;left:8px;width:auto}
  .cg-help{display:none}
  .cg-center{bottom:100px;gap:8px;max-width:calc(100% - 12px);flex-wrap:nowrap}
  .cg-meld{max-width:128px;font-size:11.5px;padding:5px 8px;min-height:38px}.cg-meld small{font-size:10px}
  .cg-go{padding:9px 14px;font-size:13px}
  .cg-timer{font-size:16px;min-width:48px;padding:7px 8px}
  .cg-toast{bottom:162px}
}
@media (max-width:820px) and (max-height:560px){.cg-chips{display:none}}
@media (max-height:520px){.cg-log{max-height:80px}.cg-tools .lbl{display:none}}
`;

export function createRummikubUI(opts) {
  const parent = opts.parent;
  const themes = opts.themes, themeOrder = opts.themeOrder, swatchCss = opts.swatchCss, hexCss = opts.hexCss;
  const prefs = opts.prefs;
  const on = opts.on || {};

  if (!document.getElementById("cg-style")) {
    const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st);
  }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status"><div class="t"><i></i><span data-r="stext"></span></div><div class="s" data-r="ssub"></div></div>
    <div class="cg-chips" data-r="chips"></div>

    <div class="cg-side cg-panel" data-r="side">
      <div data-r="players"></div>
      <div class="cg-sep m"></div>
      <div class="cg-mhead m"><span>Turns</span></div>
      <div class="cg-log" data-r="log"></div>
    </div>

    <div class="cg-tools">
      <div class="cg-grp cg-panel"><div class="lbl">Turn</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Undo the last move" data-tip="Undo (Z)">${svg("undo")}</button>
        <button class="cg-btn" data-act="reset" aria-label="Reset this turn" data-tip="Reset turn (R)">${svg("reset")}</button>
        <button class="cg-btn" data-act="hint" aria-label="Hint" data-tip="Hint (H)">${svg("hint")}</button>
        <button class="cg-btn" data-act="sort" aria-label="Sort the rack" data-tip="Sort rack: runs / groups (S)">${svg("sort")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="style" aria-label="Table style and options" data-tip="Table style &amp; options">${svg("palette")}</button>
        <button class="cg-btn" data-act="ach" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button>
        <button class="cg-btn danger" data-act="resign" aria-label="Resign (forfeit)" data-tip="Resign (forfeit)">${svg("flag")}</button>
        <button class="cg-btn" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
    </div>

    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Table</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Shapes on tiles (colour-blind help)</span><input type="checkbox" data-pref="shapes"></label>
      <label class="cg-tog"><span>Show sets that are not valid yet</span><input type="checkbox" data-pref="flagBad"></label>
      <label class="cg-tog"><span>Mark the tiles I played this turn</span><input type="checkbox" data-pref="markPlayed"></label>
      <label class="cg-tog"><span>Keep my rack sorted</span><input type="checkbox" data-pref="autoSort"></label>
    </div>

    <div class="cg-center" data-r="center">
      <div class="cg-timer cg-panel cg-hidden" data-r="timer"></div>
      <div class="cg-meld cg-panel cg-hidden" data-r="meld"></div>
      <button class="cg-go" data-act="draw" data-r="drawBtn">${svg("tile", 18)}<span data-r="drawTxt">DRAW</span></button>
      <button class="cg-go pri" data-act="end" data-r="endBtn">${svg("check", 18)}<span data-r="endTxt">END TURN</span></button>
    </div>
    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-help" data-r="help">Drag tiles, or tap a tile then tap where it goes · tap a set to add to it · tap empty felt for a new set · Enter ends the turn · D draw · Z undo · H hint</div>
    <div data-r="modalHost"></div>`;
  parent.appendChild(root);
  const R = {};
  root.querySelectorAll("[data-r]").forEach((e) => { R[e.getAttribute("data-r")] = e; });

  root.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-act]");
    if (b && !b.disabled) {
      const act = b.getAttribute("data-act");
      if (act === "style") { togglePop(); return; }
      closePop();
      if (on.action) on.action(act);
    } else if (!ev.target.closest(".cg-pop")) closePop();
  });
  themeOrder.forEach((id) => {
    const th = themes[id], chip = document.createElement("button");
    chip.dataset.theme = id; chip.setAttribute("aria-label", th.name + " table");
    chip.innerHTML = `<b style="${swatchCss(th)}"></b><span>${th.name}</span>`;
    chip.onclick = (e) => { e.stopPropagation(); if (on.theme) on.theme(id); };
    R.swatches.appendChild(chip);
  });
  root.querySelectorAll("[data-pref]").forEach((inp) => {
    const k = inp.getAttribute("data-pref");
    inp.checked = !!prefs[k];
    inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); };
  });
  const styleBtn = () => root.querySelector('[data-act="style"]');
  function togglePop() { R.pop.classList.toggle("cg-hidden"); styleBtn().classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); styleBtn().classList.remove("on"); }

  let toastT = null;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const api = {
    root,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", hexCss(hex)); },
    selectTheme(id) { R.swatches.querySelectorAll("button").forEach((c) => c.classList.toggle("sel", c.dataset.theme === id)); },
    /** tone: you | opp | think | over;  warn: show the sub line in amber */
    setStatus(o) {
      R.status.className = "cg-status cg-panel " + (o.tone || "you");
      R.stext.textContent = o.text || ""; R.ssub.textContent = o.sub || ""; R.ssub.classList.toggle("warn", !!o.warn);
    },
    /** players: [{name, sub, tiles, active, color (css), initial, melded}] */
    setPlayers(players) {
      R.players.innerHTML = players.map((p, i) => `<div class="cg-pl${p.active ? " act" : ""}"><div class="av" style="background:${p.color}">${esc(p.initial)}</div><div class="info"><div class="nm">${esc(p.name)}</div><div class="sb">${esc(p.sub || "")}</div></div><div class="cnt">${p.tiles}<small>tiles</small></div></div>`).join("");
      R.chips.innerHTML = players.map((p) => `<div class="cg-chip${p.active ? " act" : ""}"><div class="av" style="background:${p.color}">${esc(p.initial)}</div>${esc(p.name)} · ${p.tiles}</div>`).join("");
    },
    /** log: [{who, text}] newest last */
    setLog(log) {
      R.log.innerHTML = log.length ? log.map((l) => `<div><b>${esc(l.who)}</b> ${esc(l.text)}</div>`).join("") : '<div class="empty">No plays yet</div>';
      R.log.scrollTop = R.log.scrollHeight;
    },
    /** the opening-meld / validity chip: {text, sub, tone:'ok'|'warn'|'bad'} or null */
    setMeld(o) {
      if (!o) { R.meld.classList.add("cg-hidden"); return; }
      R.meld.classList.remove("cg-hidden"); R.meld.className = "cg-meld cg-panel " + (o.tone || "ok");
      R.meld.innerHTML = esc(o.text) + (o.sub ? "<small>" + esc(o.sub) + "</small>" : "");
    },
    /** o: {end:bool, endText, draw:bool, drawText, endPulse} */
    setActions(o) {
      R.endBtn.disabled = !o.end; R.drawBtn.disabled = !o.draw;
      R.endTxt.textContent = o.endText || "END TURN"; R.drawTxt.textContent = o.drawText || "DRAW";
      R.endBtn.classList.toggle("pulse", !!o.endPulse);
      R.endBtn.setAttribute("aria-disabled", String(!o.end)); R.drawBtn.setAttribute("aria-disabled", String(!o.draw));
    },
    setTimer(v) {   // v: {enabled, left, total, running}
      if (!v || !v.enabled) { R.timer.classList.add("cg-hidden"); return; }
      R.timer.classList.remove("cg-hidden");
      const s = Math.ceil(v.left), txt = Math.floor(s / 60) + ":" + (s % 60 < 10 ? "0" : "") + (s % 60);
      if (R.timer.textContent !== txt) R.timer.textContent = txt;
      const cls = "cg-timer cg-panel" + (v.left < 15 ? " low" : "") + (v.left < 6 && v.running ? " crit" : "");
      if (R.timer.className !== cls) R.timer.className = cls;
    },
    setSortMode(mode) {
      const b = root.querySelector('[data-act="sort"]');
      b.setAttribute("aria-label", "Sort the rack by " + (mode === "run" ? "runs (now) — switch to groups" : "groups (now) — switch to runs"));
      b.setAttribute("data-tip", "Rack sorted by " + (mode === "run" ? "runs" : "groups") + " — click to switch (S)");
    },
    setActive(act, onState) { const b = root.querySelector(`[data-act="${act}"]`); if (b) b.classList.toggle("on", !!onState); },
    setEnabled(map) { for (const k in map) { const b = root.querySelector(`.cg-btn[data-act="${k}"]`); if (b) b.disabled = !map[k]; } },
    setBadge(act, n) {
      const b = root.querySelector(`[data-act="${act}"]`); if (!b) return;
      let el = b.querySelector(".badge");
      if (!n) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement("span"); el.className = "badge"; b.appendChild(el); }
      el.textContent = String(n);
    },
    toast(text, ms) {
      R.toast.textContent = text; R.toast.classList.add("show");
      clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 2000);
    },
    confirm(o) {   // {title, text, ok, cancel, okTone} -> Promise<boolean>
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal" role="dialog" aria-modal="true"><div class="cg-card"><h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div></div></div>`;
        host.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-v") === "1"); }; });
      });
    },
    /** result card: {kind:'win'|'loss'|'draw', title, text, rows:[{name, delta, total, me}], buttons:[{id,label,primary}]} -> Promise<id> */
    showResult(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff6b57" : "#e6c565";
        const host = R.modalHost;
        const table = o.rows && o.rows.length ? `<table><tr><th>Player</th><th>Left</th><th>Game</th><th>Session</th></tr>${o.rows.map((r) => `<tr class="${r.me ? "me" : ""}"><td>${esc(r.name)}</td><td>${r.left}</td><td>${r.delta > 0 ? "+" : ""}${r.delta}</td><td>${r.total > 0 ? "+" : ""}${r.total}</td></tr>`).join("")}</table>` : "";
        host.innerHTML = `<div class="cg-modal" role="dialog" aria-modal="true"><div class="cg-card"><h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p>${table}<div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-id")); }; });
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    hasModal() { return !!R.modalHost.firstChild; },
    /** pixels of the canvas that the panels cover: {left, right, top, bottom} — the 3D camera frames the table in what is left */
    insets() {
      const box = parent.getBoundingClientRect(), W = box.width, H = box.height;
      if (root.classList.contains("cg-hidden")) return { left: 0, right: 0, top: 0, bottom: 0 };
      const rel = (el) => { if (!el || el.offsetParent === null && getComputedStyle(el).position !== "fixed") return null; const r = el.getBoundingClientRect(); return { l: r.left - box.left, r: r.right - box.left, t: r.top - box.top, b: r.bottom - box.top }; };
      const narrow = W <= 820;
      const status = rel(R.status), side = rel(R.side), tools = rel(root.querySelector(".cg-tools")), center = rel(R.center), chips = narrow ? rel(R.chips) : null;
      let left = 0, right = 0, top = 0, bottom = 0;
      if (!narrow) {
        if (side) left = Math.max(left, side.r + 10);
        if (tools) right = Math.max(right, W - tools.l + 10);
        if (status) top = Math.max(top, status.b + 8);
        if (center) bottom = Math.max(bottom, H - center.t + 8);
      } else {
        if (status) top = Math.max(top, status.b + 4);
        if (chips && chips.b > chips.t) top = Math.max(top, chips.b + 2);
        if (tools) bottom = Math.max(bottom, H - tools.t + 4);
        if (center) bottom = Math.max(bottom, H - center.t + 6);
      }
      return { left, right, top, bottom };
    },
  };
  return api;
}
