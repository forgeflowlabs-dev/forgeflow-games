/**
 * FFG runtime — 3d/dominoes_ui.js  (ES module)
 * All the DOM for Dominoes that sits on top of the canvas: status pill, players panel (tile counts, match score,
 * your clock), move list, view + game toolbar, table-theme popover, draw / pass buttons, confirm + result cards, toasts.
 * Pure DOM — it knows nothing about three.js or the rules; ffg_dominoes3d.js feeds it state and handles the callbacks.
 * (Same cg- panel system as backgammon_ui.js / checkers_ui.js.)
 *
 * Kept SEPARATE from kernel.hud(): that call rewrites hudEl.innerHTML on every update, which would destroy
 * buttons mid-click. Everything here is created once and patched.
 */
const ICON = {
  reset:  '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  top:    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  undo:   '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  hint:   '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  flag:   '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  plus:   '<path d="M5 12h14"/><path d="M12 5v14"/>',
  palette:'<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  copy:   '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-1.97 1.5C7.2 18.8 7 19.4 7 20v2"/><path d="M14 14.66V17c0 .55.47.98 1.97 1.5.83.3 1.03.9 1.03 1.5v2"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
};
const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const CSS = `
.cg-root{position:absolute;inset:0;pointer-events:none;z-index:30;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#e9eef7;--cg-accent:#d8b348;--cg-ok:#58d68d;--cg-bad:#ff6b57;--cg-panel:rgba(13,17,25,.80);--cg-line:rgba(255,255,255,.09)}
.cg-root *{box-sizing:border-box}
.cg-root button{font-family:inherit}
.cg-panel{background:var(--cg-panel);border:1px solid var(--cg-line);border-radius:12px;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:auto}
.cg-hidden{display:none!important}
.cg-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:7px 20px 8px;text-align:center;pointer-events:none;min-width:190px;max-width:calc(100% - 640px)}
.cg-status .t{font-size:17px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:9px;color:var(--cg-ok)}
.cg-status .t i{width:9px;height:9px;border-radius:50%;background:currentColor;box-shadow:0 0 10px currentColor}
.cg-status.opp .t{color:#ffb089}.cg-status.think .t{color:#9ecbff}.cg-status.over .t{color:var(--cg-accent)}
.cg-status.think .t i{animation:cgpulse 1s ease-in-out infinite}
.cg-status .s{font-size:11.5px;opacity:.74;margin-top:2px;letter-spacing:.4px}
@keyframes cgpulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.cg-tools{position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.cg-grp{display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:12px}
.cg-grp .lbl{font-size:9px;letter-spacing:1.6px;opacity:.5;text-align:center;margin:1px 0 0;text-transform:uppercase}
.cg-row{display:flex;gap:4px}
.cg-btn{position:relative;width:40px;height:40px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.05);color:#dde5f2;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,transform .08s,color .12s,border-color .12s;padding:0;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.cg-btn:hover{background:rgba(255,255,255,.14);color:#fff;border-color:var(--cg-line)}
.cg-btn:active{transform:scale(.93)}
.cg-btn:focus-visible{outline:2px solid var(--cg-accent);outline-offset:1px}
.cg-btn[disabled]{opacity:.32;cursor:default;pointer-events:none}
.cg-btn.on{background:rgba(216,179,72,.22);border-color:var(--cg-accent);color:#fff}
.cg-btn.pri{background:linear-gradient(#e6c565,#c79a2c);color:#201605}
.cg-btn.pri:hover{background:linear-gradient(#f0d27a,#d6a931);color:#201605}
.cg-btn.danger:hover{background:rgba(255,107,87,.22);color:#ffd6cf}
.cg-btn[data-tip]:hover::after{content:attr(data-tip);position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;background:rgba(5,8,12,.94);color:#fff;font-size:12px;padding:5px 9px;border-radius:6px;border:1px solid var(--cg-line);pointer-events:none;z-index:5}
.cg-side{position:absolute;top:12px;left:12px;width:272px;display:flex;flex-direction:column;overflow:hidden}
.cg-match{padding:8px 11px 7px;font-size:11px;letter-spacing:.6px;white-space:nowrap;text-transform:uppercase;opacity:.82;display:flex;justify-content:space-between;gap:8px}
.cg-match b{color:var(--cg-accent);font-weight:800}
.cg-players{display:flex;flex-direction:column}
.cg-player{display:flex;align-items:center;gap:9px;padding:8px 11px;min-height:48px;border-top:1px solid var(--cg-line);position:relative}
.cg-player.turn{background:rgba(88,214,141,.10)}
.cg-player.turn::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:2px;background:var(--cg-ok)}
.cg-player .av{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;color:#10131a;border:1px solid rgba(255,255,255,.25)}
.cg-player .info{min-width:0;flex:1}
.cg-player .nm{font-size:13px;font-weight:700;line-height:1.15}
.cg-player .sb{font-size:10.5px;opacity:.65;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cg-player .sc{flex:none;min-width:34px;text-align:right;font:800 19px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums}
.cg-player .sc small{display:block;font-size:9px;font-weight:600;opacity:.55;letter-spacing:.8px;margin-top:2px}
.cg-clk{flex:none;min-width:62px;text-align:center;padding:6px 8px;border-radius:8px;background:rgba(255,255,255,.07);color:#c5cfdf;font:700 17px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums}
.cg-clk.off{display:none}.cg-clk.run{background:#e9edf5;color:#0f141d}.cg-clk.low{color:#ff9a88}.cg-clk.run.low{background:#ff6b57;color:#fff}.cg-clk.crit{animation:cgblink .8s ease-in-out infinite}
@keyframes cgblink{0%,100%{opacity:1}50%{opacity:.55}}
.cg-sep{height:1px;background:var(--cg-line)}
.cg-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 5px 11px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75;border-top:1px solid var(--cg-line)}
.cg-mhead .cg-btn{width:26px;height:26px;border-radius:7px}
.cg-moves{max-height:min(30vh,300px);min-height:64px;overflow-y:auto;padding:2px 8px 8px;font-size:12px;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-moves table{width:100%;border-collapse:collapse}
.cg-moves td{padding:2px 3px;border-radius:5px;font-weight:600;font-size:11.5px;white-space:nowrap}
.cg-moves td.n{color:#6f7d92;text-align:right;width:24px;padding-right:5px;font-weight:500}
.cg-moves td.cur{background:rgba(216,179,72,.24);color:#fff}
.cg-moves td.d{opacity:.55;font-style:italic;font-weight:500}
.cg-moves .empty{opacity:.45;font-style:italic;padding:14px 4px;text-align:center}
.cg-center{position:absolute;inset:0;pointer-events:none}
.cg-roll{pointer-events:auto;padding:11px 24px;border-radius:11px;border:1px solid #e6c565;background:linear-gradient(#e6c565,#c79a2c);color:#201605;font-weight:900;font-size:15px;letter-spacing:1.2px;cursor:pointer;box-shadow:0 6px 22px rgba(216,179,72,.35);animation:cgbob 1.6s ease-in-out infinite;touch-action:manipulation}
.cg-roll:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-roll.sec{background:rgba(255,255,255,.1);border-color:rgba(255,255,255,.25);color:#eef3fb;box-shadow:none;animation:none}
@keyframes cgbob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.cg-pop{position:absolute;top:12px;right:256px;width:274px;padding:12px 13px 11px;z-index:4;max-height:calc(100% - 24px);overflow:auto}
.cg-pop h4{margin:0 0 8px;font-size:10.5px;letter-spacing:1.6px;opacity:.65;font-weight:700;text-transform:uppercase}
.cg-sw{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.cg-chip{display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:inherit;cursor:pointer;padding:0;font-size:9.5px;opacity:.85;-webkit-tap-highlight-color:transparent}
.cg-chip b{display:block;width:100%;aspect-ratio:1.5;border-radius:8px;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.45);transition:transform .1s}
.cg-chip:hover b{transform:scale(1.07)}.cg-chip.sel b{outline:2px solid #fff;outline-offset:1px}.cg-chip.sel{opacity:1;font-weight:700}
.cg-chip span{line-height:1.15;text-align:center}
.cg-tog{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:7px 0 0}
.cg-tog input{accent-color:var(--cg-accent);width:16px;height:16px}
.cg-pop hr{border:0;height:1px;background:var(--cg-line);margin:11px 0 3px}
.cg-modal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,10,.5);pointer-events:auto;z-index:8;animation:cgfade .18s ease-out}
.cg-card{background:linear-gradient(#171d2a,#0f131c);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:22px 26px;min-width:280px;max-width:min(430px,92vw);max-height:92%;overflow:auto;text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.6);animation:cgpop .22s cubic-bezier(.2,1.2,.4,1)}
.cg-card h2{margin:0;font-size:30px;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.cg-card p{margin:8px 0 0;opacity:.82;font-size:14px;line-height:1.45}
.cg-card .tbl{margin:12px auto 0;border-collapse:collapse;font-size:13px;min-width:230px}
.cg-card .tbl td{padding:4px 10px;border-top:1px solid var(--cg-line)}.cg-card .tbl td:last-child{text-align:right;font-weight:800;font-variant-numeric:tabular-nums}
.cg-card .tbl tr.w td{color:var(--cg-accent)}
.cg-card .acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px}
.cg-act{padding:10px 20px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#eef3fb;font-weight:700;letter-spacing:.8px;font-size:13px;cursor:pointer;min-width:112px;touch-action:manipulation}
.cg-act:hover{background:rgba(255,255,255,.16)}
.cg-act.pri{background:linear-gradient(#e6c565,#c79a2c);border-color:#e6c565;color:#201605}
.cg-act.pri:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-act.bad{background:linear-gradient(#ff8a78,#d9493a);border-color:#ff8a78;color:#2a0a05}
.cg-toast{position:absolute;left:50%;top:132px;transform:translateX(-50%);padding:8px 16px;font-size:13px;font-weight:600;pointer-events:none;opacity:0;transition:opacity .2s;text-align:center;max-width:calc(100% - 24px)}
.cg-toast.show{opacity:1}
.cg-help{position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.55;pointer-events:none;max-width:40vw;line-height:1.5}
@keyframes cgfade{from{opacity:0}to{opacity:1}}
@keyframes cgpop{from{opacity:0;transform:translateY(14px) scale(.94)}to{opacity:1;transform:none}}
/* the playing-field centre column on wide screens: panel (left) + toolbar (right) are accounted for by the camera offset */
.cg-root.mid .cg-moves,.cg-root.mid .cg-mhead{display:none}.cg-root.mid .cg-side{width:236px}.cg-root.mid .cg-status{max-width:calc(100% - 600px)}.cg-root.mid .cg-help{display:none}
@media (max-height:520px){.cg-moves{max-height:90px}.cg-tools .lbl{display:none}.cg-match{display:none}.cg-player{padding:5px 9px;min-height:40px}.cg-help{display:none}}
/* narrow / portrait: players become a chip strip under the status pill, toolbar a strip along the bottom */
.cg-root.strip .cg-status{width:max-content;white-space:nowrap;max-width:calc(100% - 16px);top:6px;padding:4px 12px 5px;min-width:150px}.cg-root.strip .cg-status .t{font-size:14px}.cg-root.strip .cg-status .s{font-size:10.5px}
.cg-root.strip .cg-tools{top:auto;bottom:46px;right:auto;left:50%;transform:translateX(-50%);flex-direction:row;align-items:flex-end;gap:6px;width:max-content;max-width:calc(100% - 12px)}
.cg-root.strip .cg-grp{flex-direction:column;padding:4px}.cg-root.strip .cg-grp .lbl{display:none}
.cg-root.strip .cg-btn{width:38px;height:38px}.cg-btn[data-tip]:hover::after{display:none}
.cg-root.strip .cg-side{top:56px;left:6px;right:6px;width:auto;flex-direction:column}
.cg-root.strip .cg-match{padding:4px 10px;font-size:10px}
.cg-root.strip .cg-players{flex-direction:row}
.cg-root.strip .cg-player{flex:1;min-width:0;flex-direction:column;gap:2px;padding:5px 4px;min-height:0;text-align:center;border-top:0;border-left:1px solid var(--cg-line)}
.cg-root.strip .cg-player:first-child{border-left:0}
.cg-root.strip .cg-player.turn::before{left:6px;right:6px;top:0;bottom:auto;width:auto;height:3px}
.cg-root.strip .cg-player .av{width:22px;height:22px;font-size:11px}
.cg-root.strip .cg-player .info{flex:none;width:100%}.cg-root.strip .cg-player .nm{font-size:12px}.cg-root.strip .cg-player .sb{font-size:10px}
.cg-root.strip .cg-player .sc{font-size:15px;text-align:center}.cg-root.strip .cg-player .sc small{display:none}
.cg-root.strip .cg-clk{min-width:50px;font-size:14px;padding:4px 6px}
.cg-moves,.cg-mhead{display:none}
.cg-root.strip .cg-pop{top:auto;bottom:104px;right:auto;left:50%;transform:translateX(-50%);width:min(300px,calc(100% - 16px))}
.cg-root.strip .cg-help{display:none}
.cg-root.strip .cg-toast{top:auto;bottom:150px}
`;

export function createDominoesUI(opts) {
  const parent = opts.parent, themes = opts.themes, themeOrder = opts.themeOrder, swatchCss = opts.swatchCss, hexCss = opts.hexCss, prefs = opts.prefs, on = opts.on || {};
  if (!document.getElementById("cg-style")) { const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status"><div class="t"><i></i><span data-r="stext"></span></div><div class="s" data-r="ssub"></div></div>
    <div class="cg-side cg-panel" data-r="side">
      <div class="cg-match" data-r="match"></div>
      <div class="cg-players" data-r="players"></div>
      <div class="cg-mhead"><span>Plays</span><button class="cg-btn" data-act="copy" aria-label="Copy the play list" data-tip="Copy plays">${svg("copy", 15)}</button></div>
      <div class="cg-moves" data-r="moves"></div>
    </div>
    <div class="cg-tools">
      <div class="cg-grp cg-panel"><div class="lbl">View</div><div class="cg-row">
        <button class="cg-btn pri" data-act="reset" aria-label="Reset the view" data-tip="Reset view (R)">${svg("reset")}</button>
        <button class="cg-btn" data-act="top" aria-label="Toggle top-down view" data-tip="Top-down view (T)">${svg("top")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Take back" data-tip="Take back (Z)">${svg("undo")}</button>
        <button class="cg-btn" data-act="hint" aria-label="Hint" data-tip="Hint (H)">${svg("hint")}</button>
        <button class="cg-btn danger" data-act="resign" aria-label="Resign this round" data-tip="Resign this round">${svg("flag")}</button>
        <button class="cg-btn" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="cg-row">
        <button class="cg-btn" data-act="achievements" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button>
        <button class="cg-btn" data-act="style" aria-label="Table style and options" data-tip="Table style &amp; options">${svg("palette")}</button></div></div>
    </div>
    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Table &amp; tiles</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Highlight tiles I can play</span><input type="checkbox" data-pref="hints"></label>
      <label class="cg-tog"><span>Draw from the boneyard for me</span><input type="checkbox" data-pref="autoDraw"></label>
      <label class="cg-tog"><span>Show the last tile played</span><input type="checkbox" data-pref="lastMove"></label>
      <label class="cg-tog"><span>Show pip count of my hand</span><input type="checkbox" data-pref="showPips"></label>
    </div>
    <div class="cg-center" data-r="center"><button class="cg-roll cg-hidden" data-act="draw" data-r="drawBtn">DRAW</button><button class="cg-roll sec cg-hidden" data-act="pass" data-r="passBtn">PASS</button></div>
    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-help" data-r="help">Click a tile, then a lit end · click the boneyard (or Space) to draw · Right-drag orbit · Scroll zoom · R reset view · T top view · Z take back · H hint</div>
    <div data-r="modalHost"></div>`;
  parent.appendChild(root);
  const R = {}; root.querySelectorAll("[data-r]").forEach((e) => { R[e.getAttribute("data-r")] = e; });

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
    chip.className = "cg-chip"; chip.dataset.theme = id; chip.setAttribute("aria-label", th.name + " table");
    chip.innerHTML = `<b style="${swatchCss(th)}"></b><span>${esc(th.name)}</span>`;
    chip.onclick = (e) => { e.stopPropagation(); if (on.theme) on.theme(id); };
    R.swatches.appendChild(chip);
  });
  root.querySelectorAll("[data-pref]").forEach((inp) => { const k = inp.getAttribute("data-pref"); inp.checked = !!prefs[k]; inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); }; });
  function togglePop() { R.pop.classList.toggle("cg-hidden"); root.querySelector('[data-act="style"]').classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); root.querySelector('[data-act="style"]').classList.remove("on"); }

  let toastT = null, lastPlayers = "";
  const fmt = (ms) => { if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1); const t = Math.ceil(ms / 1000), m = Math.floor(t / 60), sec = t % 60; return m + ":" + (sec < 10 ? "0" : "") + sec; };
  const api = {
    root,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", hexCss(hex)); },
    selectTheme(id) { R.swatches.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.theme === id)); },
    /** tone: you | opp | think | over */
    setStatus(o) { R.status.className = "cg-status cg-panel " + (o.tone || "you"); R.stext.textContent = o.text || ""; R.ssub.textContent = o.sub || ""; },
    setMatch(left, right) { R.match.innerHTML = `<span>${left || ""}</span><span>${right || ""}</span>`; },
    /** list: [{name, sub, score, scoreLabel, color, initial, turn, you, clock:{...}|null}] */
    setPlayers(list) {
      const key = JSON.stringify(list.map((p) => [p.name, p.sub, p.score, p.turn, p.color]));
      if (key === lastPlayers) return; lastPlayers = key;
      R.players.innerHTML = list.map((p, i) => `<div class="cg-player${p.turn ? " turn" : ""}"><div class="av" style="background:${p.color}">${esc(p.initial || p.name.charAt(0))}</div><div class="info"><div class="nm">${esc(p.name)}</div><div class="sb">${esc(p.sub || "")}</div></div>${p.you ? '<div class="cg-clk off" data-r2="clk" aria-label="Your clock"></div>' : ""}<div class="sc">${p.score == null ? "" : p.score}<small>${esc(p.scoreLabel || "")}</small></div></div>`).join("");
      api._clkEl = R.players.querySelector('[data-r2="clk"]');
      if (api._lastClock) api.setClock(api._lastClock);
    },
    /** moves: [{seat, text, kind:'play'|'draw'|'pass'}], names: [short names] */
    setMoves(moves, n) {
      const rows = []; let row = null, lastSeat = 99;
      moves.forEach((m, i) => { if (!row || m.seat <= lastSeat) { row = { n: rows.length + 1, cells: new Array(n).fill(null) }; rows.push(row); } if (row.cells[m.seat] == null) row.cells[m.seat] = { t: m.text, k: m.kind, i }; else { row.cells[m.seat].t += " " + m.text; row.cells[m.seat].i = i; } lastSeat = m.seat; });
      const last = moves.length - 1;
      R.moves.innerHTML = rows.length ? "<table>" + rows.map((r) => `<tr><td class="n">${r.n}.</td>${r.cells.map((c) => c ? `<td class="${c.i === last ? "cur" : ""}${c.k !== "play" ? " d" : ""}">${esc(c.t)}</td>` : "<td></td>").join("")}</tr>`).join("") + "</table>" : '<div class="empty">No plays yet</div>';
      R.moves.scrollTop = R.moves.scrollHeight;
    },
    /** o: {draw:{text}|null, pass:bool} — the buttons under the status pill */
    setActionBar(o) {
      o = o || {};
      R.drawBtn.classList.toggle("cg-hidden", !o.draw); if (o.draw) R.drawBtn.textContent = o.draw.text || "DRAW";
      R.passBtn.classList.toggle("cg-hidden", !o.pass);
    },
    setActive(act, v) { const b = root.querySelector(`[data-act="${act}"]`); if (b) b.classList.toggle("on", !!v); },
    setClock(o) {
      api._lastClock = o; const el = api._clkEl; if (!el) return;
      if (!o || !o.enabled) { el.className = "cg-clk off"; return; }
      const txt = fmt(o.ms), cls = "cg-clk" + (o.running ? " run" : "") + (o.ms < 60000 ? " low" : "") + (o.ms < 10000 && o.running ? " crit" : "");
      if (el.textContent !== txt) el.textContent = txt; if (el.className !== cls) el.className = cls;
    },
    setEnabled(map) { for (const k in map) { const b = root.querySelector(`[data-act="${k}"]`); if (b) b.disabled = !map[k]; } },
    toast(text, ms) { R.toast.textContent = text; R.toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 1800); },
    confirm(o) {
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div></div></div>`;
        host.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-v") === "1"); }; });
      });
    },
    /** result card: {kind:'win'|'loss'|'draw', title, text, rows:[{label,value,win}], buttons:[{id,label,primary}]} -> Promise<id> */
    showResult(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff6b57" : "#e6c565", host = R.modalHost;
        const tbl = o.rows && o.rows.length ? `<table class="tbl">${o.rows.map((r) => `<tr class="${r.win ? "w" : ""}"><td>${esc(r.label)}</td><td>${esc(r.value)}</td></tr>`).join("")}</table>` : "";
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p>${tbl}<div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-id")); }; });
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    hasModal() { return !!R.modalHost.firstChild; },
    get toolsHeight() { return R.side.getBoundingClientRect().height; },
  };
  return api;
}
