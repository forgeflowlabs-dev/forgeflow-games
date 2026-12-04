/**
 * FFG runtime — 3d/chess_ui.js  (ES module)
 * All the DOM for Warboard Chess that sits on top of the canvas: status pill, view
 * + game toolbar, player/captured/move-list panel, board-theme popover, promotion
 * picker, confirm + result cards, toasts. Pure DOM — it knows nothing about three.js
 * or the rules; ffg_chess3d.js feeds it state and handles the callbacks.
 *
 * Kept SEPARATE from kernel.hud(): that call rewrites hudEl.innerHTML on every update,
 * which would destroy buttons mid-click. Everything here is created once and patched.
 */

const ICON = {
  rotCW:  '<path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>',
  rotCCW: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  flip:   '<path d="m21 16-4 4-4-4"/><path d="M17 20V4"/><path d="m3 8 4-4 4 4"/><path d="M7 4v16"/>',
  undo:   '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  hint:   '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  flag:   '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  plus:   '<path d="M5 12h14"/><path d="M12 5v14"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  palette:'<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  copy:   '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  draw:   '<circle cx="12" cy="12" r="9"/><path d="M8 10h8"/><path d="M8 14h8"/>',
  top:    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
};
const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;

// filled chess glyphs (text-style variation selector keeps iOS from drawing emoji)
const GLYPH = { K: "♚︎", Q: "♛︎", R: "♜︎", B: "♝︎", N: "♞︎", P: "♟︎" };
const PIECE_VAL = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };
const CAP_ORDER = ["Q", "R", "B", "N", "P"];

const CSS = `
.cg-root{position:absolute;inset:0;pointer-events:none;z-index:30;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#e9eef7;--cg-accent:#d8b348;--cg-ok:#58d68d;--cg-bad:#ff6b57;--cg-panel:rgba(13,17,25,.80);--cg-line:rgba(255,255,255,.09)}
.cg-root *{box-sizing:border-box}
.cg-root button{font-family:inherit}
.cg-panel{background:var(--cg-panel);border:1px solid var(--cg-line);border-radius:12px;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:auto}
.cg-hidden{display:none!important}
/* status pill */
.cg-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:7px 20px 8px;text-align:center;pointer-events:none;min-width:190px;max-width:calc(100% - 340px)}
.cg-status .t{font-size:17px;font-weight:800;letter-spacing:1.2px;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:9px;color:var(--cg-ok)}
.cg-status .t i{width:9px;height:9px;border-radius:50%;background:currentColor;box-shadow:0 0 10px currentColor}
.cg-status.opp .t{color:#ffb089}.cg-status.think .t{color:#9ecbff}.cg-status.over .t{color:var(--cg-accent)}
.cg-status.think .t i{animation:cgpulse 1s ease-in-out infinite}
.cg-status .chk{color:var(--cg-bad);margin-left:4px}
.cg-status .s{font-size:11.5px;opacity:.72;margin-top:2px;letter-spacing:.4px}
@keyframes cgpulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
/* toolbar */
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
.cg-btn.danger:hover{background:rgba(255,107,87,.22);color:#ffd6cf}
.cg-btn[data-tip]:hover::after{content:attr(data-tip);position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;background:rgba(5,8,12,.94);color:#fff;font-size:12px;padding:5px 9px;border-radius:6px;border:1px solid var(--cg-line);pointer-events:none;z-index:5}
/* side panel */
.cg-side{position:absolute;top:12px;left:12px;width:256px;display:flex;flex-direction:column;overflow:hidden}
.cg-player{display:flex;align-items:center;gap:9px;padding:9px 11px;min-height:50px}
.cg-player .av{width:30px;height:30px;border-radius:7px;flex:none;display:flex;align-items:center;justify-content:center;font-size:21px;line-height:1;border:1px solid var(--cg-line)}
.cg-player .av.w{background:#efe6cf;color:#3a2f1a}.cg-player .av.b{background:#23252d;color:#e8e1cf}
.cg-player .nm{font-size:13px;font-weight:700;line-height:1.15}.cg-player .sb{font-size:10.5px;opacity:.6;margin-top:1px}
.cg-player .info{min-width:0;flex:1}
.cg-player .sb{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cg-player .clk{flex:none;min-width:72px;text-align:center;padding:7px 9px;border-radius:8px;background:rgba(255,255,255,.07);color:#c5cfdf;font:700 20px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums;letter-spacing:.4px}
.cg-player .clk.off{display:none}
.cg-player .clk.run{background:#e9edf5;color:#0f141d}
.cg-player .clk.low{color:#ff9a88}
.cg-player .clk.run.low{background:#ff6b57;color:#fff}
.cg-player .clk.crit{animation:cgblink .8s ease-in-out infinite}
@keyframes cgblink{0%,100%{opacity:1}50%{opacity:.55}}
.cg-cap{display:flex;flex-wrap:wrap;align-items:center;gap:0;font-size:15px;line-height:1;min-height:16px;margin-top:3px}
.cg-cap span{margin-right:-3px;text-shadow:0 0 2px rgba(0,0,0,.6)}.cg-cap .w{color:#f3ead0}.cg-cap .b{color:#555a68;text-shadow:0 0 1px #cdd}
.cg-cap em{font-style:normal;font-size:11px;font-weight:700;margin-left:9px;color:var(--cg-ok)}
.cg-sep{height:1px;background:var(--cg-line)}
.cg-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 5px 11px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
.cg-mhead .cg-btn{width:26px;height:26px;border-radius:7px}
.cg-moves{max-height:min(34vh,330px);min-height:70px;overflow-y:auto;padding:2px 8px 8px;font-size:12.5px;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-moves table{width:100%;border-collapse:collapse}
.cg-moves td{padding:2px 4px;border-radius:5px}
.cg-moves td.n{color:#6f7d92;text-align:right;width:26px;padding-right:6px}
.cg-moves td.m{font-weight:600;width:42%}
.cg-moves td.cur{background:rgba(216,179,72,.24);color:#fff}
.cg-moves .empty{opacity:.45;font-style:italic;padding:14px 4px;text-align:center}
/* popover */
.cg-pop{position:absolute;top:12px;right:256px;width:262px;padding:12px 13px 11px;z-index:4}
.cg-pop h4{margin:0 0 8px;font-size:10.5px;letter-spacing:1.6px;opacity:.65;font-weight:700;text-transform:uppercase}
.cg-sw{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.cg-chip{display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:inherit;cursor:pointer;padding:0;font-size:9.5px;opacity:.85;-webkit-tap-highlight-color:transparent}
.cg-chip b{display:block;width:100%;aspect-ratio:1;border-radius:8px;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.45);transition:transform .1s,border-color .1s}
.cg-chip:hover b{transform:scale(1.07)}.cg-chip.sel b{border-color:#fff}.cg-chip.sel{opacity:1;font-weight:700}
.cg-chip span{line-height:1.15;text-align:center}
.cg-tog{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:7px 0 0}
.cg-tog input{accent-color:var(--cg-accent);width:16px;height:16px}
.cg-pop hr{border:0;height:1px;background:var(--cg-line);margin:11px 0 3px}
/* modal / dialogs */
.cg-modal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,10,.5);pointer-events:auto;z-index:8;animation:cgfade .18s ease-out}
.cg-card{background:linear-gradient(#171d2a,#0f131c);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:22px 26px;min-width:280px;max-width:min(420px,92vw);text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.6);animation:cgpop .22s cubic-bezier(.2,1.2,.4,1)}
.cg-card h2{margin:0;font-size:30px;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.cg-card p{margin:8px 0 0;opacity:.8;font-size:14px;line-height:1.45}
.cg-card .acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:18px}
.cg-act{padding:10px 20px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#eef3fb;font-weight:700;letter-spacing:.8px;font-size:13px;cursor:pointer;min-width:112px}
.cg-act:hover{background:rgba(255,255,255,.16)}
.cg-act.pri{background:linear-gradient(#e6c565,#c79a2c);border-color:#e6c565;color:#201605}
.cg-act.pri:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-act.bad{background:linear-gradient(#ff8a78,#d9493a);border-color:#ff8a78;color:#2a0a05}
.cg-promo{display:flex;gap:10px;justify-content:center;margin-top:14px}
.cg-promo button{width:74px;height:74px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(255,255,255,.07);font-size:50px;line-height:1;cursor:pointer;color:#fff;display:flex;align-items:center;justify-content:center;transition:transform .1s,background .12s}
.cg-promo button:hover{background:rgba(216,179,72,.28);transform:translateY(-3px)}
.cg-promo button.w{color:#f6edd5;text-shadow:0 2px 4px #000}.cg-promo button.b{color:#272a33;text-shadow:0 0 3px #dde}
.cg-promo small{display:block;font-size:10px;letter-spacing:1px;margin-top:-2px;color:#bcc8da;font-weight:700;text-shadow:none}
/* toast + help */
.cg-toast{position:absolute;left:50%;bottom:62px;transform:translateX(-50%);padding:8px 16px;font-size:13px;font-weight:600;pointer-events:none;opacity:0;transition:opacity .2s}
.cg-toast.show{opacity:1}
.cg-help{position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.55;pointer-events:none;max-width:44vw;line-height:1.5}
@keyframes cgfade{from{opacity:0}to{opacity:1}}
@keyframes cgpop{from{opacity:0;transform:translateY(14px) scale(.94)}to{opacity:1;transform:none}}
/* narrow screens: toolbar -> bottom strip, panel collapses to a captured/last-move strip */
@media (max-width:820px){
  .cg-status{max-width:calc(100% - 24px);top:8px;padding:5px 14px 6px;min-width:150px}.cg-status .t{font-size:14px}
  .cg-tools{top:auto;bottom:8px;right:auto;left:8px;flex-direction:row;align-items:flex-end;gap:6px;max-width:calc(100% - 150px);flex-wrap:wrap}
  .cg-grp{flex-direction:column}.cg-grp .lbl{display:none}
  .cg-btn{width:38px;height:38px}
  .cg-btn[data-tip]:hover::after{display:none}
  .cg-side{top:56px;left:8px;width:min(236px,70vw)}
  .cg-player .clk{min-width:58px;font-size:16px;padding:6px 7px}
  .cg-moves{display:none}.cg-mhead{display:none}.cg-sep.m{display:none}
  .cg-pop{top:auto;bottom:62px;right:auto;left:8px;width:min(262px,calc(100% - 16px))}
  .cg-help{display:none}
  .cg-toast{bottom:112px}
}
@media (max-height:520px){.cg-moves{max-height:90px}.cg-tools .lbl{display:none}}
`;

export function createChessUI(opts) {
  const parent = opts.parent;
  const themes = opts.themes, themeOrder = opts.themeOrder;
  const swatchCss = opts.swatchCss, hexCss = opts.hexCss;
  const prefs = opts.prefs;                         // {coords, hints, autoQueen}
  const on = opts.on || {};                         // callbacks: action(act), theme(id), pref(k,v)

  if (!document.getElementById("cg-style")) {
    const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st);
  }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status"><div class="t"><i></i><span data-r="stext"></span><span class="chk" data-r="schk"></span></div><div class="s" data-r="ssub"></div></div>

    <div class="cg-side cg-panel" data-r="side">
      <div class="cg-player" data-r="pTop"><div class="av b" data-r="avTop">♚︎</div><div class="info"><div class="nm" data-r="nmTop"></div><div class="sb" data-r="sbTop"></div><div class="cg-cap" data-r="capTop"></div></div><div class="clk off" data-r="clkTop" aria-label="Opponent clock"></div></div>
      <div class="cg-sep m"></div>
      <div class="cg-mhead"><span>Moves</span><button class="cg-btn" data-act="pgn" aria-label="Copy PGN" data-tip="Copy PGN">${svg("copy", 15)}</button></div>
      <div class="cg-moves" data-r="moves"></div>
      <div class="cg-sep"></div>
      <div class="cg-player" data-r="pBot"><div class="av w" data-r="avBot">♔︎</div><div class="info"><div class="nm" data-r="nmBot"></div><div class="sb" data-r="sbBot"></div><div class="cg-cap" data-r="capBot"></div></div><div class="clk off" data-r="clkBot" aria-label="Your clock"></div></div>
    </div>

    <div class="cg-tools">
      <div class="cg-grp cg-panel"><div class="lbl">View</div><div class="cg-row">
        <button class="cg-btn" data-act="rotL" aria-label="Rotate view 90 degrees left" data-tip="Rotate view 90° left (Q)">${svg("rotCCW")}</button>
        <button class="cg-btn pri" data-act="rotR" aria-label="Rotate view 90 degrees" data-tip="Rotate view 90° (E)">${svg("rotCW")}</button>
        <button class="cg-btn" data-act="flip" aria-label="Flip to the other side" data-tip="Flip to the other side (R)">${svg("flip")}</button>
        <button class="cg-btn" data-act="top" aria-label="Toggle top-down view" data-tip="Top-down view (T)">${svg("top")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Take back" data-tip="Take back (Z)">${svg("undo")}</button>
        <button class="cg-btn" data-act="hint" aria-label="Hint" data-tip="Hint (H)">${svg("hint")}</button>
        <button class="cg-btn" data-act="draw" aria-label="Offer a draw" data-tip="Offer a draw">${svg("draw")}</button>
        <button class="cg-btn danger" data-act="resign" aria-label="Resign (forfeit)" data-tip="Resign (forfeit)">${svg("flag")}</button>
        <button class="cg-btn" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="cg-row">
        <button class="cg-btn" data-act="style" aria-label="Board style and options" data-tip="Board style &amp; options">${svg("palette")}</button>
        <button class="cg-btn" data-act="ach" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button></div></div>
    </div>

    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Board theme</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Show coordinates</span><input type="checkbox" data-pref="coords"></label>
      <label class="cg-tog"><span>Show legal moves</span><input type="checkbox" data-pref="hints"></label>
      <label class="cg-tog"><span>Always promote to queen</span><input type="checkbox" data-pref="autoQueen"></label>
    </div>

    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-help" data-r="help">Click a piece, then a highlighted square · Right-drag orbit · Scroll zoom · Q / E rotate 90° · R flip · T top view</div>
    <div data-r="modalHost"></div>`;
  parent.appendChild(root);
  const R = {};
  root.querySelectorAll("[data-r]").forEach((e) => { R[e.getAttribute("data-r")] = e; });

  // ── wiring ───────────────────────────────────────────────────────────────────
  root.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-act]");
    if (b && !b.disabled) {
      const act = b.getAttribute("data-act");
      if (act === "style") { togglePop(); return; }
      closePop();
      if (on.action) on.action(act);
    } else if (!ev.target.closest(".cg-pop")) closePop();
  });
  // swatches
  themeOrder.forEach((id) => {
    const th = themes[id];
    const chip = document.createElement("button");
    chip.className = "cg-chip"; chip.dataset.theme = id; chip.setAttribute("aria-label", th.name + " board");
    chip.innerHTML = `<b style="${swatchCss(th)}"></b><span>${th.name}</span>`;
    chip.onclick = (e) => { e.stopPropagation(); if (on.theme) on.theme(id); };
    R.swatches.appendChild(chip);
  });
  root.querySelectorAll("[data-pref]").forEach((inp) => {
    const k = inp.getAttribute("data-pref");
    inp.checked = !!prefs[k];
    inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); };
  });
  function togglePop() { R.pop.classList.toggle("cg-hidden"); root.querySelector('[data-act="style"]').classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); root.querySelector('[data-act="style"]').classList.remove("on"); }

  // ── state patchers ───────────────────────────────────────────────────────────
  let toastT = null;
  const api = {
    root,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", hexCss(hex)); },
    selectTheme(id) {
      R.swatches.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.theme === id));
    },
    /** tone: you | opp | think | over */
    setStatus(o) {
      R.status.className = "cg-status cg-panel " + (o.tone || "you");
      R.stext.textContent = o.text || "";
      R.schk.textContent = o.check ? "· CHECK" : "";
      R.ssub.textContent = o.sub || "";
    },
    setPlayers(o) {   // {youSide, youName, youSub, oppName, oppSub}
      const youW = o.youSide === "w";
      R.nmBot.textContent = o.youName; R.sbBot.textContent = o.youSub || "";
      R.nmTop.textContent = o.oppName; R.sbTop.textContent = o.oppSub || "";
      R.avBot.className = "av " + (youW ? "w" : "b"); R.avBot.textContent = youW ? "♔︎" : "♚︎";
      R.avTop.className = "av " + (youW ? "b" : "w"); R.avTop.textContent = youW ? "♚︎" : "♔︎";
    },
    /** capturedBy: {w:[types captured BY white], b:[...]} ; youSide decides which strip is whose */
    setCaptured(capturedBy, youSide) {
      const adv = (side) => {   // material lead for `side`, in pawns
        const sum = (arr) => arr.reduce((a, t) => a + PIECE_VAL[t], 0);
        return sum(capturedBy[side]) - sum(capturedBy[side === "w" ? "b" : "w"]);
      };
      const strip = (side) => {   // pieces side has captured are the OTHER colour
        const other = side === "w" ? "b" : "w";
        const arr = capturedBy[side].slice().sort((a, b) => CAP_ORDER.indexOf(a) - CAP_ORDER.indexOf(b));
        const d = adv(side);
        return arr.map((t) => `<span class="${other}">${GLYPH[t]}</span>`).join("") + (d > 0 ? `<em>+${d}</em>` : "");
      };
      const opp = youSide === "w" ? "b" : "w";
      R.capBot.innerHTML = strip(youSide);
      R.capTop.innerHTML = strip(opp);
    },
    /** moves: [{side,san}] */
    setMoves(moves) {
      const rows = [];
      for (let i = 0; i < moves.length; i++) {
        const m = moves[i], isW = m.side === "w";
        let row = rows.length ? rows[rows.length - 1] : null;
        if (isW || !row || row.b) { row = { n: rows.length + 1, w: "", b: "", wi: -1, bi: -1 }; rows.push(row); }
        if (isW) { row.w = m.san; row.wi = i; } else { row.b = m.san; row.bi = i; }
      }
      const last = moves.length - 1;
      R.moves.innerHTML = rows.length
        ? "<table>" + rows.map((r) => `<tr><td class="n">${r.n}.</td><td class="m${r.wi === last ? " cur" : ""}">${r.w}</td><td class="m${r.bi === last ? " cur" : ""}">${r.b}</td></tr>`).join("") + "</table>"
        : '<div class="empty">No moves yet</div>';
      R.moves.scrollTop = R.moves.scrollHeight;
    },
    setActive(act, on) { const b = root.querySelector(`[data-act="${act}"]`); if (b) b.classList.toggle("on", !!on); },
    /** o: {enabled, w, b (ms remaining), running:'w'|'b'|null, youSide} — your clock is the bottom row */
    setClocks(o) {
      const on = !!(o && o.enabled);
      R.clkTop.classList.toggle("off", !on); R.clkBot.classList.toggle("off", !on);
      if (!on) return;
      const fmt = (ms) => {
        if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
        const t = Math.ceil(ms / 1000), m = Math.floor(t / 60), sec = t % 60;
        return m + ":" + (sec < 10 ? "0" : "") + sec;
      };
      const put = (el, side) => {
        const v = o[side], txt = fmt(v), cls = "clk" + (o.running === side ? " run" : "") + (v < 60000 ? " low" : "") + (v < 10000 && o.running === side ? " crit" : "");
        if (el.textContent !== txt) el.textContent = txt;
        if (el.className !== cls) el.className = cls;
      };
      const you = o.youSide || "w", opp = you === "w" ? "b" : "w";
      put(R.clkBot, you); put(R.clkTop, opp);
    },
    setEnabled(map) {   // {undo, hint, resign}
      for (const k in map) { const b = root.querySelector(`[data-act="${k}"]`); if (b) b.disabled = !map[k]; }
    },
    toast(text, ms) {
      R.toast.textContent = text; R.toast.classList.add("show");
      clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 1800);
    },
    /** resolves 'Q'|'R'|'B'|'N' (or null if dismissed) */
    askPromotion(side) {
      return new Promise((resolve) => {
        const host = R.modalHost;
        const names = { Q: "Queen", R: "Rook", B: "Bishop", N: "Knight" };
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="font-size:20px;letter-spacing:1.5px">Promote pawn</h2><p style="margin-top:4px">Choose a piece</p><div class="cg-promo">${["Q", "R", "B", "N"].map((t) => `<button class="${side}" data-p="${t}" aria-label="${names[t]}">${GLYPH[t]}<small>${names[t].toUpperCase()}</small></button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-p]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-p")); }; });
      });
    },
    confirm(o) {   // {title, text, ok, cancel} -> Promise<boolean>
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div></div></div>`;
        host.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-v") === "1"); }; });
      });
    },
    /** result card: {kind:'win'|'loss'|'draw', title, text, buttons:[{id,label,primary}]} -> Promise<id> */
    showResult(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff6b57" : "#e6c565";
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal"><div class="cg-card"><h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p><div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-id")); }; });
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    hasModal() { return !!R.modalHost.firstChild; },
    setOnlineMode(isOnline) {   // no take-back / hint / new-game against a human
      api.setEnabled({ undo: !isOnline, hint: !isOnline });
    },
  };
  return api;
}
