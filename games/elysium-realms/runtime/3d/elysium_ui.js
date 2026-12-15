/**
 * FFG runtime — 3d/elysium_ui.js  (ES module)
 * All the DOM for Elysium Realms that sits on top of the canvas: status pill, players panel (score, pieces, Guardian ranks),
 * the tile tray (current tile, rotate / place / piece buttons, draft cards), toolbar, style popover, scoreboard + result cards,
 * Wanderer choice cards, popups and toasts. Pure DOM: it knows nothing about three.js or the rules; ffg_elysium3d.js feeds it
 * state and handles the callbacks. (Same cg- panel system as dominoes_ui.js / backgammon_ui.js.)
 * Kept SEPARATE from kernel.hud(), which rewrites its innerHTML on every update.
 */
const ICON = {
  rotL:   '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
  rotR:   '<path d="M21 12a9 9 0 1 1-3-6.7L21 8"/><path d="M21 3v5h-5"/>',
  check:  '<path d="M20 6 9 17l-5-5"/>',
  skip:   '<circle cx="12" cy="12" r="9"/><path d="m5.6 5.6 12.8 12.8"/>',
  scores: '<path d="M4 20V10"/><path d="M10 20V4"/><path d="M16 20v-7"/><path d="M22 20H2"/>',
  more:   '<circle cx="5" cy="12" r="1.4"/><circle cx="12" cy="12" r="1.4"/><circle cx="19" cy="12" r="1.4"/>',
  menu:   '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  sword:  '<path d="m14.5 17.5 5-5"/><path d="M13 19l-2 2-4-4 2-2"/><path d="m3 21 3-3"/><path d="M14 4h6v6l-9.5 9.5-6-6z"/>',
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
.cg-help{display:none!important;position:absolute;left:12px;bottom:10px;font-size:11px;opacity:.55;pointer-events:none;max-width:min(330px,calc(50vw - 330px));line-height:1.5}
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

.cg-root{--cg-accent:#8fe3ff}
.cg-btn{width:44px;height:44px}
.cg-root.strip .cg-btn{width:44px;height:44px}
.cg-btn.pri{background:linear-gradient(#bff3ff,#58c4e6);color:#06202b}.cg-btn.pri:hover{background:linear-gradient(#d4f8ff,#6fd0f0);color:#06202b}
.cg-btn.on{background:rgba(143,227,255,.2)}
.cg-act.pri,.cg-roll{background:linear-gradient(#bff3ff,#58c4e6);border-color:#bff3ff;color:#06202b}.cg-act.pri:hover,.cg-roll:hover{background:linear-gradient(#d4f8ff,#6fd0f0)}
.cg-roll{box-shadow:0 6px 22px rgba(88,196,230,.35)}
.cg-card h2{font-size:28px}
.cg-match b{color:var(--cg-accent)}
.cg-mhead{display:flex}
.cg-root.mid .cg-log,.cg-root.strip .cg-log,.cg-root.mid .cg-mhead,.cg-root.strip .cg-mhead{display:none}
.cg-root:not(.strip):not(.mid) .cg-tools .cg-row{flex-direction:column}
@media (max-height:700px){.cg-root:not(.strip):not(.mid) .cg-tools .cg-row{flex-direction:row}}
.cg-tray{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:8px 12px;max-width:calc(100% - 700px);min-width:260px;pointer-events:auto}
.cg-tray.cg-hidden{display:none}
.cg-tray .card{flex:none;width:76px;height:76px;border-radius:10px;overflow:hidden;position:relative;border:2px solid rgba(255,255,255,.22);box-shadow:0 4px 14px rgba(0,0,0,.5);background:#101820}
.cg-tray .card canvas{width:100%;height:100%;display:block}
.cg-tray .card .gl{position:absolute;right:2px;bottom:2px;width:26px;height:26px}
.cg-tray .txt{min-width:140px;flex:1 1 220px;max-width:330px}
.cg-tray .tt{font-size:14px;font-weight:800;letter-spacing:.6px;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cg-tray .ss{font-size:11.5px;opacity:.78;margin-top:2px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.cg-tray .acts{display:flex;gap:6px;flex:none;align-items:center;flex-wrap:wrap;justify-content:flex-end}
.cg-tb{min-width:44px;height:48px;padding:0 14px;border-radius:10px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.08);color:#eef3fb;font-weight:800;font-size:13px;letter-spacing:.7px;cursor:pointer;display:flex;align-items:center;gap:6px;justify-content:center;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.cg-tb:hover{background:rgba(255,255,255,.18)}.cg-tb:active{transform:scale(.95)}
.cg-tb.pri{background:linear-gradient(#bff3ff,#58c4e6);border-color:#bff3ff;color:#06202b}.cg-tb.pri:hover{background:linear-gradient(#d4f8ff,#6fd0f0)}
.cg-tb.on{outline:2px solid #fff;outline-offset:1px;background:rgba(143,227,255,.25)}
.cg-tb[disabled]{opacity:.35;pointer-events:none}
.cg-tb:focus-visible{outline:2px solid #fff;outline-offset:2px}
.cg-offers{display:flex;gap:8px;flex:none}
.cg-offer{width:74px;height:74px;border-radius:10px;border:2px solid rgba(255,255,255,.25);padding:0;overflow:hidden;cursor:pointer;background:#101820;position:relative;touch-action:manipulation}
.cg-offer canvas{width:100%;height:100%}.cg-offer:hover{border-color:#fff}
.cg-pc{display:inline-flex;gap:2px;align-items:center;vertical-align:middle}
.cg-pc i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--c);opacity:.95}
.cg-pc i.e{opacity:.22;background:transparent;border:1px solid var(--c)}
.cg-pc b{display:inline-block;width:9px;height:9px;transform:rotate(45deg);background:var(--c);margin:0 2px}
.cg-pc b.e{opacity:.22;background:transparent;border:1px solid var(--c)}
.cg-rank{font-size:9.5px;letter-spacing:.6px;opacity:.85;margin-left:4px;text-transform:uppercase}
.cg-log{max-height:min(26vh,230px);min-height:56px;overflow-y:auto;padding:4px 10px 8px;font-size:11.5px;line-height:1.45;scrollbar-width:thin;scrollbar-color:#3a4658 transparent}
.cg-log div{opacity:.8}.cg-log div:last-child{opacity:1;font-weight:700}
.cg-log b{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:5px}
.cg-pop2{position:absolute;pointer-events:none;font-weight:900;font-size:22px;text-shadow:0 2px 10px #000,0 0 14px currentColor;z-index:34;white-space:nowrap;transform:translate(-50%,-50%);animation:cgrise 1.7s ease-out forwards}
.cg-pop2 small{display:block;font-size:11px;font-weight:700;letter-spacing:.6px;opacity:.9;text-align:center}
@keyframes cgrise{0%{opacity:0;transform:translate(-50%,-30%) scale(.6)}12%{opacity:1;transform:translate(-50%,-60%) scale(1.15)}22%{transform:translate(-50%,-70%) scale(1)}80%{opacity:1}100%{opacity:0;transform:translate(-50%,-170%) scale(1)}}
.cg-choices{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:14px}
.cg-choice{width:104px;padding:7px;border-radius:12px;border:2px solid rgba(255,255,255,.2);background:rgba(255,255,255,.06);color:#eef3fb;cursor:pointer;font-size:12px;font-weight:700;touch-action:manipulation}
.cg-choice canvas{width:86px;height:86px;border-radius:8px;display:block;margin:0 auto 5px}
.cg-choice:hover{border-color:#bff3ff;background:rgba(143,227,255,.14)}
.cg-score{margin:12px auto 0;border-collapse:collapse;font-size:12.5px;width:100%}
.cg-score th{font-size:10px;letter-spacing:1px;text-transform:uppercase;opacity:.65;font-weight:700;padding:3px 6px;text-align:right}
.cg-score th:first-child,.cg-score td:first-child{text-align:left}
.cg-score td{padding:4px 6px;border-top:1px solid var(--cg-line);text-align:right;font-variant-numeric:tabular-nums}
.cg-score tr.tot td{font-weight:900;font-size:14px;color:var(--cg-accent)}
.cg-score th i{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:4px}
.cg-score td.w{color:var(--cg-accent);font-weight:800}
.cg-pop .grp{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px}
.cg-pop .grp .cg-tb{height:44px;flex:1 1 120px}
.cg-pop .stripOnly{display:none}
.cg-root.strip .cg-pop .stripOnly{display:flex}
.cg-root.strip .wideOnly{display:none}
.cg-hl{position:absolute;pointer-events:none;border:2px solid #fff;border-radius:10px;box-shadow:0 0 18px #8fe3ff}
.cg-root .cg-tray{bottom:12px}
.cg-root.mid .cg-tray{max-width:calc(100% - 330px);left:calc(50% + 0px)}
.cg-root.mid .cg-tray .ss{display:none}
.cg-root.mid .cg-tray{padding:6px 9px;gap:8px}
.cg-root.mid .cg-tray .card{width:60px;height:60px}
.cg-root.strip .cg-tray{bottom:50px;left:6px;right:6px;transform:none;max-width:none;min-width:0;gap:6px 8px;padding:6px 8px;flex-wrap:wrap;align-items:center}
.cg-root.strip .cg-tray .txt{order:-1;flex:1 1 100%;min-width:100%;max-width:none;display:flex;gap:8px;align-items:baseline}
.cg-root.strip .cg-tray .tt{font-size:13px;flex:none;max-width:55%;display:block;white-space:nowrap;text-overflow:ellipsis}.cg-root.strip .cg-tray .ss{font-size:11px;-webkit-line-clamp:1;flex:1;min-width:0}
.cg-root.strip .cg-tray .card{width:56px;height:56px}
.cg-root.strip .cg-tray .acts{flex:1;flex-wrap:nowrap;justify-content:flex-end}
.cg-root.strip .cg-tb{padding:0 10px;min-width:44px}.cg-root.strip .cg-tb span{display:none}
.cg-root.strip .cg-tb.pri span,.cg-root.strip .cg-tb.keep span{display:inline}
.cg-root.strip .cg-tools{bottom:150px}
@media (max-height:520px){.cg-card{padding:12px 18px;max-width:min(520px,94vw)}.cg-card h2{font-size:18px!important;margin:0}.cg-card p{margin:4px 0;font-size:12px}.cg-score{margin-top:6px;font-size:11px}.cg-score td{padding:2px 6px}.cg-score tr.tot td{font-size:12px}.cg-card .acts{margin-top:8px}.cg-root .cg-tray,.cg-root.mid .cg-tray{left:10px;right:128px;transform:none;max-width:none;width:auto;min-width:0}}
@media (max-height:520px){.cg-tray{bottom:6px}.cg-tray .card{width:56px;height:56px}.cg-tray .ss{display:none}.cg-log{max-height:60px}.cg-tb{height:44px}}
@media (max-height:520px) and (min-width:560px){.cg-root.mid .cg-tray{max-width:calc(100% - 320px)}}
@media (prefers-reduced-motion:reduce){.cg-pop2{animation-duration:.01s;opacity:1}.cg-roll{animation:none}}

/* ── round 2: table stack label, drag note, quick buttons, roomier tray ── */
.cg-stk{position:absolute;transform:translateX(-50%);z-index:12;pointer-events:none;text-align:center;font:800 13px/1.1 'Segoe UI',system-ui,sans-serif;color:#fff;text-shadow:0 2px 8px #000,0 0 3px #000;white-space:nowrap}
.cg-stk b{display:inline-block;min-width:26px;padding:1px 8px 2px;margin-right:5px;border-radius:10px;background:rgba(13,17,25,.82);border:1px solid rgba(143,227,255,.5);color:#bff3ff;font-size:14px}
.cg-stk span{opacity:.8;font-weight:700;font-size:11px;letter-spacing:.5px}
.cg-note{position:absolute;z-index:36;pointer-events:none;max-width:min(300px,86vw);padding:7px 12px;border-radius:10px;font-size:13px;font-weight:700;line-height:1.25;text-align:center;transform:translate(-50%,-100%);background:rgba(13,17,25,.9);border:1px solid rgba(255,255,255,.25);box-shadow:0 6px 20px rgba(0,0,0,.45);transition:opacity .12s}
.cg-note.ok{border-color:#58d68d;color:#d6ffe6}.cg-note.bad{border-color:#ff6b57;color:#ffd6cf;background:rgba(48,12,8,.92)}.cg-note.info{border-color:#8fe3ff;color:#e8fbff}
.cg-note small{display:block;font-weight:600;opacity:.8;font-size:11.5px;margin-top:2px}
.cg-quick{position:absolute;display:none;gap:6px;pointer-events:auto;z-index:11}
.cg-root.strip .cg-quick{display:flex}
.cg-tray .gly{flex:none;width:34px;height:34px;border-radius:8px;overflow:hidden;border:1px solid rgba(255,255,255,.25);background:#101820}
.cg-tray .gly canvas{width:100%;height:100%;display:block}
.cg-tray .tt{-webkit-line-clamp:1}
.cg-tray .ss{-webkit-line-clamp:3;font-size:12px}
.cg-root .cg-tray.free{transform:none;max-width:none;min-width:0;width:auto}
.cg-root .cg-tray.free .txt{max-width:none;min-width:80px}
.cg-root .cg-tray.free .acts{flex-wrap:wrap;min-width:0;flex:0 1 auto}
.cg-root .cg-tray.free{overflow:hidden}.cg-root .cg-tray.free .txt{min-width:70px;flex:1 1 90px}
.cg-menu-btn{display:none}
.cg-root.strip .cg-menu-btn{display:flex}
@media (max-height:520px){.cg-tray.free .ss{display:none}.cg-tray.free .gly{display:none}}
.cg-root .cg-pop{z-index:14}
.cg-modal{z-index:40}
.cg-resume-note{opacity:.7;font-size:12px;margin-top:6px}

/* portrait: one menu button top right; undo / hint sit beside the stack */
.cg-root.strip .cg-tools{top:6px;right:6px;bottom:auto;left:auto;transform:none;flex-direction:column}
.cg-root.strip .g-view,.cg-root.strip .g-game{display:none}
.cg-root.strip .cg-pop{top:56px;bottom:auto;right:6px;left:auto;transform:none;width:min(320px,calc(100% - 12px));max-height:calc(100% - 140px)}
.cg-root.strip .cg-tray{bottom:62px}
.cg-root.strip .cg-status{max-width:calc(100% - 112px)}
.cg-root.strip .cg-toast{bottom:170px}
@media (max-height:520px){.cg-root.mid .cg-tray.free{padding:5px 8px}}
`;

export function createElysiumUI(opts) {
  const parent = opts.parent, themes = opts.themes, themeOrder = opts.themeOrder, swatchCss = opts.swatchCss, hexCss = opts.hexCss, prefs = opts.prefs, on = opts.on || {};
  if (!document.getElementById("cg-style")) { const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status" role="status" aria-live="polite"><div class="t"><i></i><span data-r="stext"></span></div><div class="s" data-r="ssub"></div></div>
    <div class="cg-side cg-panel" data-r="side">
      <div class="cg-match" data-r="match"></div>
      <div class="cg-players" data-r="players"></div>
      <div class="cg-mhead"><span>Realm log</span></div>
      <div class="cg-log" data-r="log"></div>
    </div>
    <div class="cg-tools">
      <div class="cg-grp cg-panel g-view"><div class="lbl">View</div><div class="cg-row">
        <button class="cg-btn pri" data-act="reset" aria-label="Frame the realm" data-tip="Frame the realm (R)">${svg("reset")}</button>
        <button class="cg-btn wideOnly" data-act="top" aria-label="Toggle top-down view" data-tip="Top-down view (T)">${svg("top")}</button></div></div>
      <div class="cg-grp cg-panel g-game"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Undo this turn" data-tip="Undo this turn (Z)">${svg("undo")}</button>
        <button class="cg-btn" data-act="hint" aria-label="Hint" data-tip="Hint (H)">${svg("hint")}</button>
        <button class="cg-btn" data-act="scores" aria-label="Scoreboard" data-tip="Scoreboard (S)">${svg("scores")}</button>
        <button class="cg-btn danger wideOnly" data-act="resign" aria-label="Resign" data-tip="Resign">${svg("flag")}</button>
        <button class="cg-btn wideOnly" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel g-style"><div class="cg-row">
        <button class="cg-btn wideOnly" data-act="achievements" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button>
        <button class="cg-btn" data-act="style" aria-label="Realm look and options" data-tip="Realm look &amp; options">${svg("palette")}</button></div></div>
    </div>
    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Realm look</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Show where a tile can go</span><input type="checkbox" data-pref="pads"></label>
      <label class="cg-tog"><span>Preview points before placing</span><input type="checkbox" data-pref="preview"></label>
      <label class="cg-tog"><span>Follow the action with the camera</span><input type="checkbox" data-pref="follow"></label>
      <label class="cg-tog"><span>Show element glyph on tiles</span><input type="checkbox" data-pref="glyphs"></label>
      <div class="grp stripOnly"><button class="cg-tb" data-act="scores">${svg("scores", 18)}<span>Scoreboard</span></button><button class="cg-tb" data-act="reset">${svg("reset", 18)}<span>Frame realm</span></button><button class="cg-tb" data-act="achievements">${svg("trophy", 18)}<span>Achievements</span></button><button class="cg-tb" data-act="top">${svg("top", 18)}<span>Top view</span></button><button class="cg-tb" data-act="resign">${svg("flag", 18)}<span>Resign</span></button><button class="cg-tb" data-act="new">${svg("plus", 18)}<span>New game</span></button></div>
    </div>
    <div class="cg-tray cg-panel cg-hidden" data-r="tray"></div>
    <div class="cg-toast cg-panel" data-r="toast"></div>
    <div class="cg-note cg-hidden" data-r="note"></div>
    <div class="cg-quick" data-r="quick"><button class="cg-btn cg-panel" data-act="undo" aria-label="Undo this turn">${svg("undo")}</button><button class="cg-btn cg-panel" data-act="hint" aria-label="Hint">${svg("hint")}</button></div>
    <div class="cg-help" data-r="help">Click a glowing spot, rotate, then Place · pick a spot for your piece, then Confirm · Right-drag orbit · Scroll zoom · R frame · H hint · Z undo · Esc pause</div>
    <div data-r="modalHost"></div>`;
  parent.appendChild(root);
  const R = {}; root.querySelectorAll("[data-r]").forEach((e) => { R[e.getAttribute("data-r")] = e; });

  root.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-act]");
    if (b && !b.disabled && !b.closest(".cg-tray")) {
      const act = b.getAttribute("data-act");
      if (act === "style") { togglePop(); return; }
      closePop();
      if (on.action) on.action(act);
    } else if (!ev.target.closest(".cg-pop")) closePop();
  });
  themeOrder.forEach((id) => {
    const th = themes[id], chip = document.createElement("button");
    chip.className = "cg-chip"; chip.dataset.theme = id; chip.setAttribute("aria-label", th.name + " realm");
    chip.innerHTML = `<b style="${swatchCss(th)}"></b><span>${esc(th.name)}</span>`;
    chip.onclick = (e) => { e.stopPropagation(); if (on.theme) on.theme(id); };
    R.swatches.appendChild(chip);
  });
  root.querySelectorAll("[data-pref]").forEach((inp) => { const k = inp.getAttribute("data-pref"); inp.checked = !!prefs[k]; inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); }; });
  function togglePop() { R.pop.classList.toggle("cg-hidden"); root.querySelector('.cg-tools [data-act="style"]').classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); root.querySelector('.cg-tools [data-act="style"]').classList.remove("on"); }

  let toastT = null, lastPlayers = "", lastTray = "";
  const fmt = (ms) => { if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1); const t = Math.ceil(ms / 1000), m = Math.floor(t / 60), sec = t % 60; return m + ":" + (sec < 10 ? "0" : "") + sec; };
  const api = {
    root, esc, svg,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", hexCss(hex)); },
    selectTheme(id) { R.swatches.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.theme === id)); },
    /** tone: you | opp | think | over */
    setStatus(o) { R.status.className = "cg-status cg-panel " + (o.tone || "you"); R.stext.textContent = o.text || ""; R.ssub.textContent = o.sub || ""; },
    setMatch(left, right) { R.match.innerHTML = `<span>${left || ""}</span><span>${right || ""}</span>`; },
    /** list: [{name, sub(html), score, color, initial, turn, you, label}] */
    setPlayers(list) {
      const key = JSON.stringify(list.map((p) => [p.name, p.sub, p.score, p.turn, p.color]));
      if (key === lastPlayers) return; lastPlayers = key;
      R.players.innerHTML = list.map((p) => `<div class="cg-player${p.turn ? " turn" : ""}"><div class="av" style="background:${p.color}">${esc(p.initial || p.name.charAt(0))}</div><div class="info"><div class="nm">${esc(p.name)}</div><div class="sb">${p.sub || ""}</div></div>${p.you ? '<div class="cg-clk off" data-r2="clk" aria-label="Your clock"></div>' : ""}<div class="sc">${p.score == null ? "" : p.score}<small>${esc(p.label || "pts")}</small></div></div>`).join("");
      api._clkEl = R.players.querySelector('[data-r2="clk"]');
      if (api._lastClock) api.setClock(api._lastClock);
    },
    /** lines: [{seat,text,color}] */
    setLog(lines) { R.log.innerHTML = lines.slice(-40).map((l) => `<div><b style="background:${l.color}"></b>${esc(l.text)}</div>`).join("") || '<div style="opacity:.45;font-style:italic">The realm is quiet.</div>'; R.log.scrollTop = R.log.scrollHeight; },
    /** tray: {card:canvas|null, glyph:canvas|null, title, sub, offers:[{canvas,id}], buttons:[{id,label,icon,primary,disabled,on,keep}]} or null to hide */
    setTray(t) {
      if (!t) { if (lastTray !== "") { lastTray = ""; R.tray.classList.add("cg-hidden"); R.tray.innerHTML = ""; } return; }
      const key = JSON.stringify([t.title, t.sub, (t.buttons || []).map((b) => [b.id, b.label, b.disabled, b.on]), (t.offers || []).length, t.cardKey]);
      if (key === lastTray) return; lastTray = key;
      R.tray.classList.remove("cg-hidden");
      R.tray.innerHTML = `${t.card || t.offers ? '<div class="card" data-r2="card"></div>' : ""}${t.glyph && !t.card ? '<div class="gly" data-r2="gly"></div>' : ""}${t.offers && t.offers.length ? '<div class="cg-offers" data-r2="offers"></div>' : ""}<div class="txt"><div class="tt">${esc(t.title || "")}</div><div class="ss">${t.sub || ""}</div></div><div class="acts">${(t.buttons || []).map((b) => `<button class="cg-tb${b.primary ? " pri" : ""}${b.on ? " on" : ""}${b.keep ? " keep" : ""}" data-tid="${b.id}"${b.disabled ? " disabled" : ""} aria-label="${esc(b.aria || b.label)}">${b.icon ? svg(b.icon, 20) : ""}<span>${esc(b.label || "")}</span></button>`).join("")}</div>`;
      const cardEl = R.tray.querySelector('[data-r2="card"]');
      if (cardEl) { if (t.offers && t.offers.length) cardEl.remove(); else if (t.card) { t.card.style.cssText = ""; cardEl.appendChild(t.card); if (t.glyph) { t.glyph.className = "gl"; cardEl.appendChild(t.glyph); } } }
      const gl = R.tray.querySelector('[data-r2="gly"]'); if (gl && t.glyph) { t.glyph.className = ""; gl.appendChild(t.glyph); }
      const of = R.tray.querySelector('[data-r2="offers"]');
      if (of) (t.offers || []).forEach((o, i) => { const b = document.createElement("button"); b.className = "cg-offer"; b.setAttribute("aria-label", "Tile option " + (i + 1) + ": " + (o.label || "")); b.appendChild(o.canvas); b.onclick = () => on.offer && on.offer(i); of.appendChild(b); });
      R.tray.querySelectorAll("[data-tid]").forEach((b) => { b.onclick = (e) => { e.stopPropagation(); if (!b.disabled && on.tray) on.tray(b.getAttribute("data-tid")); }; });
    },
    /** drag feedback bubble near a screen point: tone ok | bad | info; null hides it */
    setNote(o) { if (!o) { R.note.classList.add("cg-hidden"); return; } R.note.className = "cg-note " + (o.tone || "info"); R.note.innerHTML = esc(o.text) + (o.sub ? "<small>" + esc(o.sub) + "</small>" : ""); R.note.style.left = o.x + "px"; R.note.style.top = o.y + "px"; },
    /** fix the tray between the stack and the supply (px from the container edges), or release it to the stylesheet (null) */
    setTrayBounds(l, r, bottom) { const t = R.tray; if (l == null) { t.classList.remove("free"); t.style.left = t.style.right = t.style.bottom = ""; return; } t.classList.add("free"); t.style.left = l + "px"; t.style.right = r + "px"; if (bottom != null) t.style.bottom = bottom + "px"; },
    quickAt(x, y) { if (x == null) { R.quick.style.display = ""; return; } R.quick.style.left = x + "px"; R.quick.style.top = y + "px"; },
    setActive(act, v) { root.querySelectorAll(`[data-act="${act}"]`).forEach((b) => b.classList.toggle("on", !!v)); },
    setClock(o) {
      api._lastClock = o; const el = api._clkEl; if (!el) return;
      if (!o || !o.enabled) { el.className = "cg-clk off"; return; }
      const txt = fmt(o.ms), cls = "cg-clk" + (o.running ? " run" : "") + (o.ms < 60000 ? " low" : "") + (o.ms < 10000 && o.running ? " crit" : "");
      if (el.textContent !== txt) el.textContent = txt; if (el.className !== cls) el.className = cls;
    },
    setEnabled(map) { for (const k in map) root.querySelectorAll(`[data-act="${k}"]`).forEach((b) => { b.disabled = !map[k]; }); },
    toast(text, ms) { R.toast.textContent = text; R.toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 1800); },
    /** a floating score / note at a screen point (px relative to the game container) */
    popup(x, y, text, color, sub) { const e = document.createElement("div"); e.className = "cg-pop2"; e.style.cssText = `left:${x}px;top:${y}px;color:${color || "#fff"}`; e.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : ""); root.appendChild(e); setTimeout(() => e.remove(), 1800); return e; },
    confirm(o) {
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal" role="dialog" aria-modal="true"><div class="cg-card"><h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div></div></div>`;
        host.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-v") === "1"); }; });
      });
    },
    /** Wanderer choice: {title, text, choices:[{id,label,canvas?}], cancel?} -> Promise<id> */
    choose(o) {
      return new Promise((resolve) => {
        const host = R.modalHost;
        host.innerHTML = `<div class="cg-modal" role="dialog" aria-modal="true"><div class="cg-card"><h2 style="font-size:24px">${o.title}</h2><p>${o.text || ""}</p><div class="cg-choices" data-r2="ch"></div>${o.cancel ? `<div class="acts"><button class="cg-act" data-v="__cancel">${o.cancel}</button></div>` : ""}</div></div>`;
        const ch = host.querySelector('[data-r2="ch"]');
        o.choices.forEach((c) => { const b = document.createElement("button"); b.className = "cg-choice"; b.setAttribute("aria-label", c.label); if (c.canvas) b.appendChild(c.canvas); b.appendChild(document.createTextNode(c.label)); b.onclick = () => { host.innerHTML = ""; resolve(c.id); }; ch.appendChild(b); });
        const cb = host.querySelector("[data-v]"); if (cb) cb.onclick = () => { host.innerHTML = ""; resolve(null); };
      });
    },
    /** result / scoreboard card: {kind, title, text, table:{cols:[{name,color}], rows:[{label, v:[..], tot?, win:[idx]}]}, buttons:[{id,label,primary}]} -> Promise<id> */
    showCard(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff6b57" : "#bff3ff", host = R.modalHost;
        let tbl = "";
        if (o.table) tbl = `<table class="cg-score"><tr><th></th>${o.table.cols.map((c) => `<th><i style="background:${c.color}"></i>${esc(c.name)}</th>`).join("")}</tr>${o.table.rows.map((r) => `<tr class="${r.tot ? "tot" : ""}"><td>${esc(r.label)}</td>${r.v.map((x, i) => `<td class="${r.win && r.win.includes(i) ? "w" : ""}">${x}</td>`).join("")}</tr>`).join("")}</table>`;
        host.innerHTML = `<div class="cg-modal" role="dialog" aria-modal="true"><div class="cg-card" style="min-width:min(380px,92vw)"><h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p>${tbl}<div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div></div></div>`;
        host.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { host.innerHTML = ""; resolve(b.getAttribute("data-id")); }; });
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    hasModal() { return !!R.modalHost.firstChild; },
    get sideBottom() { return R.side.getBoundingClientRect().bottom; },
    get trayTop() { return R.tray.classList.contains("cg-hidden") ? null : R.tray.getBoundingClientRect().top; },
  };
  return api;
}
