/**
 * FFG runtime — 3d/backgammon_ui.js  (ES module)
 * All the DOM for Backgammon that sits on top of the canvas: status pill, view
 * + game toolbar, player/captured/move-list panel, board-theme popover,
 * confirm + result cards, toasts. Pure DOM — it knows nothing about three.js
 * or the rules; ffg_backgammon3d.js feeds it state and handles the callbacks.
 * (Same panel system as chess_ui.js, adapted: captured discs instead of glyphs, no promotion picker.)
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
  palette:'<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  copy:   '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  draw:   '<circle cx="12" cy="12" r="9"/><path d="M8 10h8"/><path d="M8 14h8"/>',
  dice:   '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1"/><circle cx="15.5" cy="15.5" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="15.5" cy="8.5" r="1"/><circle cx="8.5" cy="15.5" r="1"/>',
  cube:   '<path d="M12 2 3 7v10l9 5 9-5V7z"/><path d="m3 7 9 5 9-5"/><path d="M12 12v10"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  top:    '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
};
const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;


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
.cg-side{position:absolute;top:12px;left:12px;width:272px;display:flex;flex-direction:column;overflow:hidden}
.cg-player{display:flex;align-items:center;gap:9px;padding:9px 11px;min-height:50px}
.cg-player .av{width:30px;height:30px;border-radius:7px;flex:none;display:flex;align-items:center;justify-content:center;font-size:21px;line-height:1;border:1px solid var(--cg-line)}
.cg-player .av.r,.cg-player .av.b{background:rgba(255,255,255,.04)}
.cg-player .av i,.cg-cap i{display:block;border-radius:50%;box-shadow:inset 0 -2px 3px rgba(0,0,0,.45),inset 0 2px 3px rgba(255,255,255,.35),0 1px 3px rgba(0,0,0,.6)}
.cg-player .av i{width:22px;height:22px}
.cg-i-w{background:radial-gradient(circle at 35% 30%,#fffdf2,#e6dcc0 55%,#b9ad8c)}
.cg-i-b{background:radial-gradient(circle at 35% 30%,#5b5766,#26242c 55%,#121116)}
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
.cg-cap{display:flex;flex-wrap:wrap;align-items:center;gap:0;line-height:1;min-height:16px;margin-top:4px}
.cg-cap i{width:13px;height:13px;margin-right:-4px}
.cg-cap em{font-style:normal;font-size:11px;font-weight:700;margin-left:9px;color:var(--cg-ok)}
.cg-sep{height:1px;background:var(--cg-line)}
.cg-mhead{display:flex;align-items:center;justify-content:space-between;padding:6px 8px 5px 11px;font-size:10px;letter-spacing:1.5px;text-transform:uppercase;opacity:.75}
.cg-mhead .cg-btn{width:26px;height:26px;border-radius:7px}
.cg-moves{max-height:min(34vh,330px);min-height:70px;overflow-y:auto;padding:2px 8px 8px;font-size:12.5px;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-moves table{width:100%;border-collapse:collapse}
.cg-moves td{padding:2px 4px;border-radius:5px}
.cg-moves td.n{color:#6f7d92;text-align:right;width:26px;padding-right:6px}
.cg-moves td.m{font-weight:600;width:45%;font-size:11.5px;line-height:1.25;word-break:break-word}
.cg-moves td.cur{background:rgba(216,179,72,.24);color:#fff}
.cg-moves .empty{opacity:.45;font-style:italic;padding:14px 4px;text-align:center}
/* dice tiles + roll bar */
.cg-center{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;pointer-events:none}
.cg-dice{display:flex;gap:8px;padding:7px 10px;border-radius:12px;min-height:50px;align-items:center}
.cg-die{width:34px;height:34px;border-radius:8px;background:#f4efe0;box-shadow:inset 0 -2px 3px rgba(0,0,0,.22),0 2px 6px rgba(0,0,0,.5);position:relative;transition:opacity .2s,transform .2s,filter .2s}
.cg-die i{position:absolute;width:6px;height:6px;border-radius:50%;background:#1b1a1f;transform:translate(-50%,-50%)}
.cg-die.used{opacity:.28;transform:scale(.86);filter:grayscale(1)}
.cg-die.b{background:#2a2830}.cg-die.b i{background:#f1ead4}
.cg-dice .none{font-size:12px;opacity:.55;padding:0 6px}
.cg-roll{pointer-events:auto;padding:11px 24px;border-radius:11px;border:1px solid #e6c565;background:linear-gradient(#e6c565,#c79a2c);color:#201605;font-weight:900;font-size:15px;letter-spacing:1.2px;cursor:pointer;box-shadow:0 6px 22px rgba(216,179,72,.35);animation:cgbob 1.6s ease-in-out infinite}
.cg-roll:hover{background:linear-gradient(#f0d27a,#d6a931)}
.cg-roll.sec{background:rgba(255,255,255,.08);border-color:rgba(255,255,255,.22);color:#eef3fb;box-shadow:none;animation:none}
.cg-roll.sec:hover{background:rgba(255,255,255,.18)}
@keyframes cgbob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
.cg-cubeline{font-size:11px;opacity:.8;padding:3px 11px 6px;letter-spacing:.4px}
/* dice-cup hint: floats above the player's cup (positioned from the 3D scene every frame) */
.cg-cuphint{position:absolute;left:0;top:0;z-index:3;pointer-events:none;will-change:transform}
.cg-cuphint button{pointer-events:auto;cursor:pointer;position:relative;display:flex;align-items:center;gap:8px;min-height:44px;padding:9px 18px;border-radius:999px;border:1px solid #e6c565;background:linear-gradient(#e6c565,#c79a2c);color:#201605;font-weight:800;font-size:14px;letter-spacing:.6px;white-space:nowrap;box-shadow:0 6px 22px rgba(216,179,72,.42);animation:cgbob 1.6s ease-in-out infinite;-webkit-tap-highlight-color:transparent}
.cg-cuphint button:after{content:"";position:absolute;left:50%;bottom:-6px;width:12px;height:12px;margin-left:-6px;background:#c79a2c;border-right:1px solid #e6c565;border-bottom:1px solid #e6c565;transform:rotate(45deg)}
.cg-cuphint button:hover{background:linear-gradient(#f0d27a,#d6a931)}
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
  .cg-center{top:58px;bottom:auto;left:auto;right:8px;transform:none;flex-direction:column;align-items:flex-end;gap:8px;max-width:calc(100% - 16px)}
  .cg-toast{bottom:112px}
}
@media (min-width:821px) and (max-width:1199px){.cg-moves,.cg-mhead,.cg-sep.m{display:none}.cg-side{width:236px}}
@media (max-height:520px){.cg-moves{max-height:90px}.cg-tools .lbl{display:none}}
`;

export function createBackgammonUI(opts) {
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
      <div class="cg-player" data-r="pTop"><div class="av b" data-r="avTop"><i class="cg-i-b"></i></div><div class="info"><div class="nm" data-r="nmTop"></div><div class="sb" data-r="sbTop"></div><div class="cg-cap" data-r="capTop"></div></div><div class="clk off" data-r="clkTop" aria-label="Opponent clock"></div></div>
      <div class="cg-sep m"></div>
      <div class="cg-cubeline cg-hidden" data-r="cubeLine"></div>
      <div class="cg-mhead"><span>Moves</span><button class="cg-btn" data-act="copy" aria-label="Copy the move list" data-tip="Copy moves">${svg("copy", 15)}</button></div>
      <div class="cg-moves" data-r="moves"></div>
      <div class="cg-sep"></div>
      <div class="cg-player" data-r="pBot"><div class="av w" data-r="avBot"><i class="cg-i-w"></i></div><div class="info"><div class="nm" data-r="nmBot"></div><div class="sb" data-r="sbBot"></div><div class="cg-cap" data-r="capBot"></div></div><div class="clk off" data-r="clkBot" aria-label="Your clock"></div></div>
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
        <button class="cg-btn" data-act="double" aria-label="Offer the doubling cube" data-tip="Double (D)">${svg("cube")}</button>
        <button class="cg-btn danger" data-act="resign" aria-label="Resign (forfeit)" data-tip="Resign (forfeit)">${svg("flag")}</button>
        <button class="cg-btn" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="cg-row">
        <button class="cg-btn" data-act="style" aria-label="Board style and options" data-tip="Board style &amp; options">${svg("palette")}</button>
        <button class="cg-btn" data-act="ach" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button></div></div>
    </div>

    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Board theme</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Show point numbers</span><input type="checkbox" data-pref="coords"></label>
      <label class="cg-tog"><span>Show legal moves</span><input type="checkbox" data-pref="hints"></label>
      <label class="cg-tog"><span>Show the last move</span><input type="checkbox" data-pref="lastMove"></label>
    </div>

    <div class="cg-center" data-r="center"><div class="cg-dice cg-panel cg-hidden" data-r="dice"></div><button class="cg-roll sec cg-hidden" data-act="double" data-r="dblBtn">DOUBLE</button></div>
    <div class="cg-cuphint cg-hidden" data-r="cupHint"><button data-act="cup" aria-label="Roll the dice from your cup" data-r="cupHintBtn"><span data-r="cupHintText">Tap the cup to roll</span></button></div>
    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-help" data-r="help">Tap your dice cup (or press Space) to roll · click a checker, then a lit point · Right-drag orbit · Scroll zoom · Q / E rotate · R flip · T top view · Z take back · H hint · D double</div>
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
    setPlayers(o) {   // {youSide:'r'|'b', youName, youSub, oppName, oppSub}
      const you = o.youSide === "b" ? "b" : "w", opp = you === "w" ? "b" : "w";
      R.nmBot.textContent = o.youName; R.sbBot.textContent = o.youSub || "";
      R.nmTop.textContent = o.oppName; R.sbTop.textContent = o.oppSub || "";
      R.avBot.className = "av " + you; R.avBot.innerHTML = `<i class="cg-i-${you}"></i>`;
      R.avTop.className = "av " + opp; R.avTop.innerHTML = `<i class="cg-i-${opp}"></i>`;
    },
    /** off: {w:n, b:n} = checkers each side has borne off; youSide: 'w'|'b' */
    setOff(off, youSide) {
      const strip = (side) => { const n = off[side] || 0; return Array.from({ length: n }, () => `<i class="cg-i-${side}"></i>`).join("") + (n ? `<em>${n} off</em>` : ""); };
      const opp = youSide === "w" ? "b" : "w";
      R.capBot.innerHTML = strip(youSide); R.capTop.innerHTML = strip(opp);
    },
    /** dice: list of {v, used} (doubles: four), side: 'w'|'b' = whose roll */
    setDice(list, side) {
      if (!list || !list.length) { R.dice.classList.add("cg-hidden"); R.dice.innerHTML = ""; return; }
      const PIPS = { 1: [[50, 50]], 2: [[27, 27], [73, 73]], 3: [[27, 27], [50, 50], [73, 73]], 4: [[27, 27], [73, 27], [27, 73], [73, 73]], 5: [[27, 27], [73, 27], [50, 50], [27, 73], [73, 73]], 6: [[27, 25], [73, 25], [27, 50], [73, 50], [27, 75], [73, 75]] };
      R.dice.classList.remove("cg-hidden");
      R.dice.innerHTML = list.map((d) => `<div class="cg-die ${side === "b" ? "b" : ""}${d.used ? " used" : ""}">${(PIPS[d.v] || []).map((q) => `<i style="left:${q[0]}%;top:${q[1]}%"></i>`).join("")}</div>`).join("");
    },
    /** o: {double:bool} — the DOUBLE button under the status pill (rolling is done by pressing the 3D dice cup) */
    setRollBar(o) {
      o = o || {};
      R.dblBtn.classList.toggle("cg-hidden", !o.double);
    },
    /** o: {show, text, x, y} — the "Tap the cup to roll" pill; x/y are client pixels of the point just above the cup */
    setCupHint(o) {
      o = o || {};
      const show = !!o.show;
      R.cupHint.classList.toggle("cg-hidden", !show);
      if (!show) return;
      if (o.text != null && R.cupHintText.textContent !== o.text) R.cupHintText.textContent = o.text;
      if (o.x != null) {
        const w = root.clientWidth || innerWidth, h = root.clientHeight || innerHeight, bw = R.cupHint.offsetWidth || 190, bh = R.cupHint.offsetHeight || 44;
        const x = Math.max(bw / 2 + 8, Math.min(w - bw / 2 - 8, o.x)), y = Math.max(bh + 70, Math.min(h - 70, o.y));
        R.cupHint.style.transform = "translate(" + Math.round(x - bw / 2) + "px," + Math.round(y - bh) + "px)";
      }
    },
    setCubeLine(text) { R.cubeLine.classList.toggle("cg-hidden", !text); R.cubeLine.textContent = text || ""; },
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
    /** o: {enabled, w, b (ms remaining; w = RED, the first mover), running:'w'|'b'|null, youSide:'w'|'b'} — your clock is the bottom row */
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
    setOnlineMode(isOnline) {   // no take-back / hint / cube against a human
      api.setEnabled({ undo: !isOnline, hint: !isOnline, double: !isOnline });
    },
  };
  return api;
}
