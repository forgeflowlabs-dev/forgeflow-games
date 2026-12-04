/**
 * FFG runtime — 3d/mahjong_ui.js  (ES module)
 * All the DOM for Mahjong Solitaire that sits on top of the canvas: status pill, view + game toolbar, the stats /
 * matched-pairs panel, the table + tile style popover, confirm + result cards, toasts. Pure DOM — it knows nothing about
 * three.js or the rules; ffg_mahjong3d.js feeds it state and handles the callbacks. (The same cg- panel system as the
 * chess / checkers / backgammon games, adapted: tiles-left progress and a matched-pairs list instead of players.)
 *
 * Kept SEPARATE from kernel.hud(): that call rewrites hudEl.innerHTML on every update, which would destroy buttons
 * mid-click. Everything here is created once and patched.
 */

const ICON = {
  rotCW:  '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  rotCCW: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  top:    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  undo:   '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  hint:   '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  shuffle:'<path d="M16 3h5v5"/><path d="M4 20 21 3"/><path d="M21 16v5h-5"/><path d="m15 15 6 6"/><path d="M4 4l5 5"/>',
  redo:   '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  plus:   '<path d="M5 12h14"/><path d="M12 5v14"/>',
  palette:'<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  menu:   '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
};
const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

const CSS = `
.cg-root{position:absolute;inset:0;pointer-events:none;z-index:30;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#e9eef7;--cg-accent:#d8b348;--cg-ok:#58d68d;--cg-bad:#ff6b57;--cg-panel:rgba(13,17,25,.80);--cg-line:rgba(255,255,255,.09)}
.cg-root *{box-sizing:border-box}
.cg-root button{font-family:inherit}
.cg-panel{background:var(--cg-panel);border:1px solid var(--cg-line);border-radius:12px;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:auto}
.cg-hidden{display:none!important}
.cg-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:7px 20px 8px;text-align:center;pointer-events:none;min-width:200px;max-width:calc(100% - 640px)}
.cg-status .t{font-size:17px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:9px;color:var(--cg-ok)}
.cg-status .t i{width:9px;height:9px;border-radius:50%;background:currentColor;box-shadow:0 0 10px currentColor}
.cg-status.opp .t{color:#ffb089}.cg-status.think .t{color:#9ecbff}.cg-status.over .t{color:var(--cg-accent)}
.cg-status.think .t i{animation:cgpulse 1s ease-in-out infinite}
.cg-status .s{font-size:11.5px;opacity:.72;margin-top:2px;letter-spacing:.4px}
@keyframes cgpulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.cg-tools{position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.cg-grp{display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:12px}
.cg-grp .lbl{font-size:9px;letter-spacing:1.6px;opacity:.5;text-align:center;margin:1px 0 0;text-transform:uppercase}
.cg-row{display:flex;gap:4px}
.cg-btn{position:relative;width:40px;height:40px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.05);color:#dde5f2;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,transform .08s,color .12s,border-color .12s;padding:0;-webkit-tap-highlight-color:transparent}
.cg-btn:hover{background:rgba(255,255,255,.14);color:#fff;border-color:var(--cg-line)}
.cg-btn:active{transform:scale(.93)}
.cg-btn:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-btn[disabled]{opacity:.32;cursor:default;pointer-events:none}
.cg-btn.on{background:rgba(216,179,72,.22);border-color:var(--cg-accent);color:#fff}
.cg-btn.pri{background:linear-gradient(#e6c565,#c79a2c);color:#201605}
.cg-btn.pri:hover{background:linear-gradient(#f0d27a,#d6a931);color:#201605}
.cg-btn .bd{position:absolute;right:2px;top:1px;min-width:15px;height:15px;padding:0 3px;border-radius:8px;background:#0b0f16;border:1px solid var(--cg-line);font-size:9.5px;font-weight:800;line-height:13px;text-align:center;color:#e6c565;pointer-events:none}
.cg-btn.pulse{animation:cgglow 1.1s ease-in-out infinite}
@keyframes cgglow{0%,100%{box-shadow:0 0 0 rgba(230,197,101,0)}50%{box-shadow:0 0 14px rgba(230,197,101,.95)}}
.cg-btn[data-tip]:hover::after{content:attr(data-tip);position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;background:rgba(5,8,12,.94);color:#fff;font-size:12px;padding:5px 9px;border-radius:6px;border:1px solid var(--cg-line);pointer-events:none;z-index:5}
.cg-side{position:absolute;top:12px;left:12px;width:272px;display:flex;flex-direction:column;overflow:hidden}
.cg-stats{padding:11px 13px 10px}
.cg-stats .ly{display:flex;justify-content:space-between;align-items:baseline;font-size:11px;letter-spacing:1.3px;text-transform:uppercase;opacity:.7}
.cg-stats .big{display:flex;align-items:baseline;gap:8px;margin-top:5px}
.cg-stats .big b{font-size:34px;font-weight:900;line-height:1;font-variant-numeric:tabular-nums}
.cg-stats .big span{font-size:12px;opacity:.65;letter-spacing:.5px}
.cg-bar{height:6px;border-radius:4px;background:rgba(255,255,255,.1);margin-top:8px;overflow:hidden}
.cg-bar i{display:block;height:100%;width:0;background:linear-gradient(90deg,#58d68d,#e6c565);transition:width .25s}
.cg-kv{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin-top:10px}
.cg-kv div{background:rgba(255,255,255,.05);border-radius:8px;padding:5px 4px 6px;text-align:center}
.cg-kv b{display:block;font-size:16px;font-weight:800;font-variant-numeric:tabular-nums}
.cg-kv span{display:block;font-size:9px;letter-spacing:1.1px;text-transform:uppercase;opacity:.6;margin-top:1px}
.cg-clk{font:800 22px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.5px}
.cg-clk.low{color:#ff9a88}.cg-clk.crit{animation:cgblink .8s ease-in-out infinite}
@keyframes cgblink{0%,100%{opacity:1}50%{opacity:.55}}
.cg-sep{height:1px;background:var(--cg-line)}
.cg-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 10px 5px 13px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
.cg-moves{max-height:min(30vh,300px);min-height:60px;overflow-y:auto;padding:2px 8px 8px;font-size:12.5px;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-moves table{width:100%;border-collapse:collapse}
.cg-moves td{padding:2px 4px;border-radius:5px}
.cg-moves td.n{color:#6f7d92;text-align:right;width:28px;padding-right:6px}
.cg-moves td.m{font-weight:600;font-size:12px;line-height:1.25}
.cg-moves tr.cur td{background:rgba(216,179,72,.24);color:#fff}
.cg-moves .empty{opacity:.45;font-style:italic;padding:14px 4px;text-align:center}
.cg-pop{position:absolute;top:12px;right:256px;width:286px;padding:12px 13px 11px;z-index:4;max-height:calc(100% - 24px);overflow:auto}
.cg-pop h4{margin:0 0 8px;font-size:10.5px;letter-spacing:1.6px;opacity:.65;font-weight:700;text-transform:uppercase}
.cg-sw{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.cg-chip{display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:inherit;cursor:pointer;padding:0;font-size:9.5px;opacity:.85;-webkit-tap-highlight-color:transparent}
.cg-chip b{display:block;width:100%;aspect-ratio:1.6;border-radius:8px;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.45);transition:transform .1s,border-color .1s}
.cg-chip:hover b{transform:scale(1.06)}.cg-chip.sel b{border-color:#fff}.cg-chip.sel{opacity:1;font-weight:700}
.cg-chip span{line-height:1.15;text-align:center}
.cg-tog{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:7px 0 0;gap:10px}
.cg-tog input{accent-color:var(--cg-accent);width:18px;height:18px;flex:none}
.cg-pop hr{border:0;height:1px;background:var(--cg-line);margin:11px 0 3px}
.cg-modal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,10,.5);pointer-events:auto;z-index:8;animation:cgfade .18s ease-out}
.cg-card{background:linear-gradient(#171d2a,#0f131c);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:22px 26px;min-width:280px;max-width:min(430px,92vw);text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.6);animation:cgpop .22s cubic-bezier(.2,1.2,.4,1)}
.cg-card h2{margin:0;font-size:30px;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.cg-card p{margin:8px 0 0;opacity:.8;font-size:14px;line-height:1.45}
.cg-card .rec{margin-top:10px;font-size:12px;opacity:.7;letter-spacing:.4px}
.cg-card .acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px}
.cg-act{padding:10px 20px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#eef3fb;font-weight:700;letter-spacing:.8px;font-size:13px;cursor:pointer;min-width:112px;min-height:44px}
.cg-act:hover{background:rgba(255,255,255,.16)}
.cg-act.pri{background:linear-gradient(#e6c565,#c79a2c);border-color:#e6c565;color:#201605}
.cg-act.pri:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-act.bad{background:linear-gradient(#ff8a78,#d9493a);border-color:#ff8a78;color:#2a0a05}
.cg-toast{position:absolute;left:50%;bottom:62px;transform:translateX(-50%);padding:8px 16px;font-size:13px;font-weight:600;pointer-events:none;opacity:0;transition:opacity .2s;max-width:calc(100% - 24px);text-align:center}
.cg-toast.show{opacity:1}
.cg-help{position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.55;pointer-events:none;max-width:44vw;line-height:1.5}
.cg-warn{position:absolute;left:50%;bottom:62px;transform:translateX(-50%);padding:9px 16px;font-size:13px;font-weight:700;text-align:center;border-color:rgba(255,176,137,.55);color:#ffd2bd;max-width:calc(100% - 24px)}
@keyframes cgfade{from{opacity:0}to{opacity:1}}
@keyframes cgpop{from{opacity:0;transform:translateY(14px) scale(.94)}to{opacity:1;transform:none}}
@media (max-width:1199px){.cg-status{max-width:calc(100% - 340px)}}
@media (max-width:820px){
  .cg-status{max-width:calc(100% - 24px);top:8px;padding:5px 14px 6px;min-width:150px}.cg-status .t{font-size:14px}
  .cg-tools{top:auto;bottom:8px;right:8px;left:8px;flex-direction:row;align-items:flex-end;justify-content:center;gap:6px;flex-wrap:wrap}
  .cg-grp{flex-direction:column;padding:4px}.cg-grp .lbl{display:none}
  .cg-btn{width:42px;height:42px}
  .cg-btn[data-act="rotL"],.cg-btn[data-act="rotR"]{display:none}
  .cg-btn[data-tip]:hover::after{display:none}
  .cg-side{top:58px;left:8px;width:min(190px,48vw)}
  .cg-stats{padding:7px 10px 7px}.cg-stats .big b{font-size:24px}.cg-kv{margin-top:6px;gap:4px}.cg-kv b{font-size:13px}.cg-clk{font-size:16px}
  .cg-moves,.cg-mhead,.cg-sep.m{display:none}
  .cg-pop{top:auto;bottom:100px;right:auto;left:8px;width:min(286px,calc(100% - 16px));max-height:56vh}
  .cg-help{display:none}
  .cg-toast,.cg-warn{bottom:104px}
}
@media (min-width:821px) and (max-width:1199px){.cg-moves,.cg-mhead,.cg-sep.m{display:none}.cg-side{width:236px}.cg-pop{right:12px;top:auto;bottom:70px}
  .cg-tools{top:auto;bottom:8px;right:12px;left:12px;flex-direction:row;align-items:flex-end;justify-content:center;gap:8px;flex-wrap:nowrap}
  .cg-grp .lbl{display:none}.cg-grp{flex-direction:column}.cg-help{display:none}.cg-toast,.cg-warn{bottom:76px}}
@media (max-height:520px){.cg-moves{max-height:90px}.cg-tools .lbl{display:none}}
`;

export function createMahjongUI(opts) {
  const parent = opts.parent;
  const tables = opts.tables, tableOrder = opts.tableOrder, tileSets = opts.tileSets, tileSetOrder = opts.tileSetOrder;
  const swatchCss = opts.swatchCss, tileSwatchCss = opts.tileSwatchCss, hexCss = opts.hexCss;
  const prefs = opts.prefs;
  const on = opts.on || {};

  if (!document.getElementById("cg-style")) {
    const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st);
  }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status"><div class="t"><i></i><span data-r="stext"></span></div><div class="s" data-r="ssub"></div></div>

    <div class="cg-side cg-panel" data-r="side">
      <div class="cg-stats">
        <div class="ly"><span data-r="layout"></span><span data-r="deal"></span></div>
        <div class="big"><b data-r="tiles">144</b><span>tiles left</span></div>
        <div class="cg-bar"><i data-r="bar"></i></div>
        <div class="cg-kv">
          <div><b class="cg-clk" data-r="clock">0:00</b><span data-r="clockLbl">Time</span></div>
          <div><b data-r="free">0</b><span>Free pairs</span></div>
          <div><b data-r="moves">0</b><span>Matches</span></div>
        </div>
      </div>
      <div class="cg-sep m"></div>
      <div class="cg-mhead"><span>Matched pairs</span></div>
      <div class="cg-moves" data-r="moves2"></div>
    </div>

    <div class="cg-tools">
      <div class="cg-grp cg-panel"><div class="lbl">View</div><div class="cg-row">
        <button class="cg-btn" data-act="rotL" aria-label="Rotate view 90 degrees left" data-tip="Rotate view left (Q)">${svg("rotCCW")}</button>
        <button class="cg-btn" data-act="rotR" aria-label="Rotate view 90 degrees right" data-tip="Rotate view right (E)">${svg("rotCW")}</button>
        <button class="cg-btn" data-act="top" aria-label="Toggle top-down view" data-tip="Top-down view (T)">${svg("top")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Take back the last match" data-tip="Take back (Z)">${svg("undo")}<span class="bd cg-hidden" data-r="bdUndo"></span></button>
        <button class="cg-btn" data-act="hint" aria-label="Show a hint" data-tip="Hint (H)">${svg("hint")}<span class="bd cg-hidden" data-r="bdHint"></span></button>
        <button class="cg-btn" data-act="shuffle" aria-label="Shuffle the remaining tiles" data-tip="Shuffle (S)">${svg("shuffle")}<span class="bd cg-hidden" data-r="bdShuf"></span></button>
        <button class="cg-btn" data-act="restart" aria-label="Start this deal again" data-tip="Same deal again (R)">${svg("redo")}</button>
        <button class="cg-btn" data-act="new" aria-label="Deal a new board" data-tip="New deal (N)">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="cg-row">
        <button class="cg-btn" data-act="ach" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button>
        <button class="cg-btn" data-act="style" aria-label="Table, tiles and options" data-tip="Table, tiles &amp; options">${svg("palette")}</button>
        <button class="cg-btn" data-act="menu" aria-label="Pause menu" data-tip="Pause menu (Esc)">${svg("menu")}</button></div></div>
    </div>

    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Table</h4><div class="cg-sw" data-r="tableSw"></div>
      <h4 style="margin-top:12px">Tiles</h4><div class="cg-sw" data-r="tileSw"></div>
      <hr>
      <label class="cg-tog"><span>Dim blocked tiles</span><input type="checkbox" data-pref="dim"></label>
      <label class="cg-tog"><span>Large tile numbers</span><input type="checkbox" data-pref="corner"></label>
      <label class="cg-tog"><span>Show the timer</span><input type="checkbox" data-pref="showTimer"></label>
      <label class="cg-tog"><span>Warn me when a board can no longer be won</span><input type="checkbox" data-pref="warn"></label>
    </div>

    <div class="cg-warn cg-panel cg-hidden" data-r="warn"></div>
    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-help" data-r="help">Click a free tile, then its match · Right-drag orbit · Scroll zoom · Q / E rotate · T top view · Z take back · H hint · S shuffle</div>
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
  function chips(host, order, map, css, label, getId, setter) {
    order.forEach((id) => {
      const o = map[id], chip = document.createElement("button");
      chip.className = "cg-chip"; chip.dataset.id = id; chip.setAttribute("aria-label", o.name + " " + label);
      chip.innerHTML = `<b style="${css(o)}"></b><span>${o.name}</span>`;
      chip.onclick = (e) => { e.stopPropagation(); setter(id); };
      host.appendChild(chip);
    });
  }
  chips(R.tableSw, tableOrder, tables, swatchCss, "table", null, (id) => { if (on.table) on.table(id); });
  chips(R.tileSw, tileSetOrder, tileSets, tileSwatchCss, "tiles", null, (id) => { if (on.tileSet) on.tileSet(id); });
  root.querySelectorAll("[data-pref]").forEach((inp) => {
    const k = inp.getAttribute("data-pref");
    inp.checked = !!prefs[k];
    inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); };
  });
  const styleBtn = () => root.querySelector('[data-act="style"]');
  function togglePop() { R.pop.classList.toggle("cg-hidden"); styleBtn().classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); styleBtn().classList.remove("on"); }

  const fmtTime = (ms) => { const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60; return (h ? h + ":" + String(m).padStart(2, "0") : m) + ":" + String(s).padStart(2, "0"); };
  let toastT = null, lastPairs = -1;
  const api = {
    root, fmtTime,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", hexCss(hex)); },
    selectTable(id) { R.tableSw.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.id === id)); },
    selectTileSet(id) { R.tileSw.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.id === id)); },
    /** tone: you | opp | think | over */
    setStatus(o) { R.status.className = "cg-status cg-panel " + (o.tone || "you"); R.stext.textContent = o.text || ""; R.ssub.textContent = o.sub || ""; },
    /** {layout, deal, tiles, total, free, matches} */
    setStats(o) {
      R.layout.textContent = o.layout || ""; R.deal.textContent = o.deal != null ? "Deal #" + o.deal : "";
      R.tiles.textContent = o.tiles; R.free.textContent = o.free; R.moves.textContent = o.matches;
      R.bar.style.width = o.total ? Math.round((1 - o.tiles / o.total) * 100) + "%" : "0%";
    },
    /** v = clock view {elapsed, limit, remaining}; shown = the "show timer" preference */
    setClock(v, shown) {
      const lim = v && v.limit > 0;
      R.clockLbl.textContent = lim ? "Time left" : "Time";
      const ms = lim ? v.remaining : (v ? v.elapsed : 0);
      const txt = shown || lim ? fmtTime(ms) : "–:––";
      if (R.clock.textContent !== txt) R.clock.textContent = txt;
      const cls = "cg-clk" + (lim && ms < 60000 ? " low" : "") + (lim && ms < 10000 ? " crit" : "");
      if (R.clock.className !== cls) R.clock.className = cls;
    },
    /** counters under the toolbar buttons: {hint, shuffle, undo} (Infinity = no badge) */
    setCounters(o) {
      const put = (el, v) => { const show = v !== Infinity && v != null; el.classList.toggle("cg-hidden", !show); if (show) el.textContent = String(v); };
      put(R.bdHint, o.hint); put(R.bdShuf, o.shuffle); put(R.bdUndo, o.undo);
    },
    /** list: [{label}] oldest first */
    setPairs(list) {
      if (list.length === lastPairs && list.length > 40) return; lastPairs = list.length;
      R.moves2.innerHTML = list.length
        ? "<table>" + list.map((p, i) => `<tr class="${i === list.length - 1 ? "cur" : ""}"><td class="n">${i + 1}.</td><td class="m">${p.label}</td></tr>`).join("") + "</table>"
        : '<div class="empty">No pairs yet</div>';
      R.moves2.scrollTop = R.moves2.scrollHeight;
    },
    setActive(act, v) { const b = root.querySelector(`[data-act="${act}"]`); if (b) b.classList.toggle("on", !!v); },
    pulse(act, v) { const b = root.querySelector(`[data-act="${act}"]`); if (b) b.classList.toggle("pulse", !!v); },
    setEnabled(map) { for (const k in map) { const b = root.querySelector(`[data-act="${k}"]`); if (b) b.disabled = !map[k]; } },
    /** a standing advisory above the toolbar ("no winning line from here"); pass "" to clear */
    setWarn(text) { R.warn.classList.toggle("cg-hidden", !text); R.warn.textContent = text || ""; },
    toast(text, ms) { R.toast.textContent = text; R.toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 1800); },
    confirm(o) {   // {title, text, ok, cancel} -> Promise<boolean>
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div></div></div>`;
        host.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-v") === "1"); }; });
      });
    },
    /** result card: {kind:'win'|'loss', title, text, record?, buttons:[{id,label,primary}]} -> Promise<id> */
    showResult(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff6b57" : "#e6c565";
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p>${o.record ? `<div class="rec">${o.record}</div>` : ""}<div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-id]").forEach((b) => {
          const id = b.getAttribute("data-id"), spec = o.buttons.find((x) => x.id === id);
          b.onclick = () => { if (spec && spec.keep) { if (o.onAction) o.onAction(id); return; } host.innerHTML = ""; resolve(id); };   // keep:true buttons act without closing the card
        });
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    hasModal() { return !!R.modalHost.firstChild; },
  };
  return api;
}
