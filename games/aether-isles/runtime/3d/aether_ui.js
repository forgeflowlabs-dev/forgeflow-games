/**
 * FFG runtime - 3d/aether_ui.js  (ES module)
 * All the DOM for Aether Isles that sits on top of the canvas: status pill, dice, players panel (stars, cards, relics,
 * awards), the Aether Current + bank panel, the card hand and relic shelf, the build bar, view / game toolbars, the
 * sky-theme popover, trade / discard / storm / relic dialogs, placement bubble, tooltips, toasts, banners and the end
 * of game card. Pure DOM: it knows nothing about three.js or the rules; ffg_aether3d.js feeds it state.
 * (Same cg- panel system as dominoes_ui.js / backgammon_ui.js.)
 *
 * Kept SEPARATE from kernel.hud(): that call rewrites hudEl.innerHTML on every update, which would destroy buttons
 * mid-click. Everything here is created once and patched.
 */
export const RES_META = {
  lumber: { name: "Skywood", short: "Wood", color: "#4fae6a", img: "assets/cards/card_lumber.jpg", src: "Forest isles", what: "Timber cut from the floating groves.", used: "Bridges, Outposts" },
  brick:  { name: "Sky Clay", short: "Clay", color: "#d9794a", img: "assets/cards/card_brick.jpg", src: "Clay quarries", what: "Clay fired in the red quarries.", used: "Bridges, Outposts" },
  wool:   { name: "Cloudwool", short: "Wool", color: "#7fe0c8", img: "assets/cards/card_wool.jpg", src: "Pasture isles", what: "Fleece from the cloud pastures.", used: "Outposts, Relics" },
  grain:  { name: "Sungrain", short: "Grain", color: "#f0c84a", img: "assets/cards/card_grain.jpg", src: "Wheat terraces", what: "Wheat from the terraced sky-fields.", used: "Outposts, Citadels (x2), Relics" },
  ore:    { name: "Aether Crystal", short: "Crystal", color: "#b078f0", img: "assets/cards/card_ore.jpg", src: "Crystal mines", what: "Violet crystal from the deep mines.", used: "Citadels (x3), Relics" },
};
export const RES_LIST = ["lumber", "brick", "wool", "grain", "ore"];
export const RELIC_META = {
  stormWard: { name: "Storm-Ward", img: "assets/cards/relic_stormward.jpg", text: "Move the Storm Spirit to another isle and steal one card from a rival there. Play three to become the Storm Warden (+2 stars)." },
  leyLine: { name: "Skybridge", img: "assets/cards/relic_leyline.jpg", text: "Lay two bridges for free." },
  bounty: { name: "Bounty", img: "assets/cards/relic_bounty.jpg", text: "Take any two cards from the bank." },
  levy: { name: "Tithe", img: "assets/cards/relic_levy.jpg", text: "Name a resource: every rival hands you all of it." },
  sigil: { name: "Crown", img: "assets/cards/relic_sigil.jpg", text: "A secret star. It counts toward your win, but nobody can see it." },
};
export const CURRENT_META = {
  calm: { name: "Calm Skies", text: "No current this round.", icon: "calm" },
  tailwind: { name: "Tailwind", text: "Every outpost touching the highlighted resource pays one extra card.", icon: "wind" },
  tradewind: { name: "Trade Wind", text: "Bank and skyport trades cost one card less (never below 2).", icon: "sails" },
  crosswind: { name: "Crosswind", text: "Each turn you may swap one card 1:1 with the bank.", icon: "swap" },
  surge: { name: "Aether Surge", text: "The two glowing isles pay double.", icon: "surge" },
  doldrums: { name: "Doldrums", text: "The leader's outposts pay one card less.", icon: "still" },
};
const ICON = {
  reset: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
  top: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18"/><path d="M3 15h18"/><path d="M9 3v18"/><path d="M15 3v18"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5 5.5 5.5 0 0 1-5.5 5.5H11"/>',
  hint: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
  flag: '<path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><path d="M4 22v-7"/>',
  plus: '<path d="M5 12h14"/><path d="M12 5v14"/>',
  palette: '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".6"/><circle cx="17.5" cy="10.5" r=".6"/><circle cx="6.5" cy="12.5" r=".6"/><circle cx="8.5" cy="7.5" r=".6"/>',
  trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-1.97 1.5C7.2 18.8 7 19.4 7 20v2"/><path d="M14 14.66V17c0 .55.47.98 1.97 1.5.83.3 1.03.9 1.03 1.5v2"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  menu: '<path d="M4 6h16"/><path d="M4 12h16"/><path d="M4 18h16"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
  road: '<path d="M4 20 10 4"/><path d="M14 4l6 16"/><path d="M12 6v2"/><path d="M12 11v2"/><path d="M12 16v2"/>',
  house: '<path d="M3 11 12 3l9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
  castle: '<path d="M4 21V8l3-2 2 2V4l3-2 3 2v4l2-2 3 2v13z"/><path d="M10 21v-5h4v5"/>',
  gem: '<path d="M6 3h12l4 6-10 13L2 9z"/><path d="M2 9h20"/><path d="M12 22 8 9l4-6 4 6z"/>',
  swap: '<path d="M8 3 4 7l4 4"/><path d="M4 7h16"/><path d="m16 21 4-4-4-4"/><path d="M20 17H4"/>',
  card: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6"/>',
  star: '<path d="m12 2 3 7 7.5.6-5.7 4.9 1.8 7.4L12 18l-6.6 3.9 1.8-7.4L1.5 9.6 9 9z"/>',
  bolt: '<path d="M13 2 3 14h9l-1 8 10-12h-9z"/>',
  next: '<path d="m9 18 6-6-6-6"/>',
  dice: '<rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8" cy="8" r="1"/><circle cx="16" cy="8" r="1"/><circle cx="8" cy="16" r="1"/><circle cx="16" cy="16" r="1"/><circle cx="12" cy="12" r="1"/>',
  copy: '<rect x="8" y="8" width="14" height="14" rx="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
  calm: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>',
  wind: '<path d="M9.6 4.6A2 2 0 1 1 11 8H2"/><path d="M12.6 19.4A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/>',
  sails: '<path d="M12 3v14"/><path d="M12 4 5 15h7"/><path d="m12 7 6 8h-6"/><path d="M3 20h18"/>',
  surge: '<path d="m13 2-9 12h7l-2 8 11-13h-8z"/>',
  still: '<path d="M3 12h18"/><path d="M5 8h14"/><path d="M7 16h10"/>',
};
export const svg = (name, size) => `<svg viewBox="0 0 24 24" width="${size || 20}" height="${size || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ""}</svg>`;
export const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const PIECE_SVG = {
  road: (c) => `<svg viewBox="0 0 48 30" aria-hidden="true"><path d="M3 20 L45 20 L42 26 L6 26Z" fill="#8a6a3e"/><path d="M3 20 L45 20 L44 22 L4 22Z" fill="#b48d57"/><rect x="3" y="12" width="42" height="4" rx="2" fill="${c}"/><rect x="5" y="8" width="4" height="14" rx="1.5" fill="${c}"/><rect x="39" y="8" width="4" height="14" rx="1.5" fill="${c}"/><path d="M12 20v6M20 20v6M28 20v6M36 20v6" stroke="#6a4c28" stroke-width="1.2"/></svg>`,
  settlement: (c) => `<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="12" y="16" width="24" height="15" rx="1" fill="#efe6cf"/><rect x="12" y="28" width="24" height="3" fill="#b9ad8e"/><path d="M8 17 L24 4 L40 17Z" fill="${c}"/><path d="M24 4 L40 17 L24 17Z" fill="rgba(0,0,0,.22)"/><rect x="21" y="21" width="7" height="10" rx="1" fill="#1a2230"/><rect x="14" y="19" width="5" height="5" fill="#cff6ff"/><rect x="31" y="9" width="4" height="7" fill="#5b4a3a"/></svg>`,
  city: (c) => `<svg viewBox="0 0 48 34" aria-hidden="true"><rect x="16" y="11" width="16" height="20" fill="#efe6cf"/><path d="M13 12 L24 1 L35 12Z" fill="${c}"/><rect x="5" y="17" width="9" height="14" fill="#e2d9c0"/><path d="M3 18 L9.5 9 L16 18Z" fill="${c}"/><rect x="34" y="17" width="9" height="14" fill="#e2d9c0"/><path d="M32 18 L38.5 9 L45 18Z" fill="${c}"/><rect x="21" y="22" width="6" height="9" rx="1" fill="#1a2230"/><rect x="21" y="14" width="6" height="4" fill="#cff6ff"/><path d="M24 1V-2" stroke="#dff6ff" stroke-width="1.5"/></svg>`,
};
export const pieceSvg = (kind, color) => (PIECE_SVG[kind] ? PIECE_SVG[kind](color || "#7fe0f5") : "");
const dot = (res, n) => `<i class="ai-dot" style="background:${RES_META[res].color}" title="${esc(RES_META[res].name)}">${n && n > 1 ? n : ""}</i>`;
const costDots = (cost) => RES_LIST.filter((r) => cost[r]).map((r) => dot(r, cost[r])).join("");

const CSS = `
.cg-root{position:absolute;inset:0;pointer-events:none;z-index:30;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#e9eef7;--cg-accent:#7fe0f5;--cg-ok:#58d68d;--cg-bad:#ff6b57;--cg-panel:rgba(11,17,30,.82);--cg-line:rgba(255,255,255,.10)}
.cg-root *{box-sizing:border-box}.cg-root button{font-family:inherit}
.cg-panel{background:var(--cg-panel);border:1px solid var(--cg-line);border-radius:12px;backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);box-shadow:0 8px 28px rgba(0,0,0,.35);pointer-events:auto}
.cg-hidden{display:none!important}
.cg-status{position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:7px 20px 8px;text-align:center;pointer-events:none;min-width:210px;max-width:calc(100% - 660px)}
.cg-status .t{font-size:16px;font-weight:800;letter-spacing:1.1px;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:9px;color:var(--cg-ok)}
.cg-status .t i{width:9px;height:9px;border-radius:50%;background:currentColor;box-shadow:0 0 10px currentColor;flex:none}
.cg-status.opp .t{color:#ffb089}.cg-status.think .t{color:#9ecbff}.cg-status.over .t{color:var(--cg-accent)}
.cg-status.think .t i{animation:cgpulse 1s ease-in-out infinite}
.cg-status .s{font-size:12px;opacity:.78;margin-top:2px;letter-spacing:.3px;line-height:1.3}
@keyframes cgpulse{0%,100%{opacity:.35;transform:scale(.8)}50%{opacity:1;transform:scale(1.15)}}
.cg-tools{position:absolute;top:12px;right:12px;display:flex;flex-direction:column;gap:8px;align-items:flex-end}
.cg-grp{display:flex;flex-direction:column;gap:4px;padding:5px;border-radius:12px}
.cg-grp .lbl{font-size:9px;letter-spacing:1.6px;opacity:.5;text-align:center;margin:1px 0 0;text-transform:uppercase}
.cg-row{display:flex;gap:4px}
.cg-btn{position:relative;width:40px;height:40px;border-radius:9px;border:1px solid transparent;background:rgba(255,255,255,.06);color:#dde5f2;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:background .12s,transform .08s,color .12s,border-color .12s;padding:0;-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.cg-btn:hover{background:rgba(255,255,255,.15);color:#fff;border-color:var(--cg-line)}.cg-btn:active{transform:scale(.93)}
.cg-btn:focus-visible,.ai-b:focus-visible,.cg-act:focus-visible,.ai-slot:focus-visible,.ai-relic:focus-visible{outline:2px solid var(--cg-accent);outline-offset:2px}
.cg-btn[disabled]{opacity:.32;cursor:default;pointer-events:none}
.cg-btn.on{background:rgba(127,224,245,.2);border-color:var(--cg-accent);color:#fff}
.cg-btn.pri{background:linear-gradient(#8fe9fb,#3fb4d2);color:#06222c}.cg-btn.pri:hover{background:linear-gradient(#a8f0ff,#4fc4e2)}
.cg-btn.danger:hover{background:rgba(255,107,87,.22);color:#ffd6cf}
.cg-btn[data-tip]:hover::after{content:attr(data-tip);position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;background:rgba(5,8,12,.94);color:#fff;font-size:12px;padding:5px 9px;border-radius:6px;border:1px solid var(--cg-line);pointer-events:none;z-index:5}
.cg-side{position:absolute;top:12px;left:12px;width:276px;display:flex;flex-direction:column;overflow:hidden;max-height:calc(100% - 24px)}
.cg-match{padding:8px 11px 7px;font-size:11px;letter-spacing:.6px;white-space:nowrap;text-transform:uppercase;opacity:.85;display:flex;justify-content:space-between;gap:8px}
.cg-match b{color:var(--cg-accent);font-weight:800}
.cg-players{display:flex;flex-direction:column}
.cg-player{display:flex;align-items:center;gap:9px;padding:7px 11px;min-height:50px;border-top:1px solid var(--cg-line);position:relative}
.cg-player.turn{background:rgba(127,224,245,.10)}
.cg-player.turn::before{content:"";position:absolute;left:0;top:6px;bottom:6px;width:3px;border-radius:2px;background:var(--cg-accent)}
.cg-player .av{width:30px;height:30px;border-radius:50%;flex:none;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800;color:#0c1018;border:1px solid rgba(255,255,255,.3)}
.cg-player .info{min-width:0;flex:1}
.cg-player .nm{font-size:13px;font-weight:700;line-height:1.15;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.cg-player .sb{font-size:10.5px;opacity:.72;margin-top:2px;display:flex;gap:7px;align-items:center;white-space:nowrap}
.cg-player .sb span{display:inline-flex;align-items:center;gap:2px}
.cg-player .sc{flex:none;min-width:34px;text-align:right;font:800 20px/1 'Segoe UI',system-ui,sans-serif;font-variant-numeric:tabular-nums;color:#ffe9a8}
.cg-player .sc small{display:block;font-size:9px;font-weight:600;opacity:.6;letter-spacing:.8px;margin-top:2px;color:#e9eef7}
.cg-player .bdg{display:inline-block;font-size:9px;font-weight:800;letter-spacing:.6px;padding:1px 5px;border-radius:5px;background:rgba(255,226,160,.18);color:#ffe2a0;border:1px solid rgba(255,226,160,.4);margin-left:5px;vertical-align:1px}
.cg-player.think .nm::after{content:"";display:inline-block;width:6px;height:6px;border-radius:50%;background:#9ecbff;margin-left:6px;animation:cgpulse 1s infinite}
.cg-info{padding:8px 11px;border-top:1px solid var(--cg-line);font-size:11.5px}
.cg-cur{display:flex;gap:9px;align-items:flex-start}
.cg-cur .ic{width:30px;height:30px;border-radius:8px;display:flex;align-items:center;justify-content:center;background:rgba(127,224,245,.15);color:var(--cg-accent);flex:none}
.cg-cur b{display:block;font-size:12.5px;letter-spacing:.4px}.cg-cur span{opacity:.78;line-height:1.35;display:block;margin-top:1px}
.cg-bank{display:flex;gap:5px;margin-top:8px;align-items:center;flex-wrap:wrap}
.cg-bank .bk{display:flex;align-items:center;gap:3px;font-size:11px;font-variant-numeric:tabular-nums;opacity:.9;background:rgba(255,255,255,.06);border-radius:6px;padding:2px 6px 2px 3px}
.ai-dot{display:inline-flex;align-items:center;justify-content:center;width:13px;height:13px;border-radius:50%;font-style:normal;font-size:9px;font-weight:800;color:#10131a;border:1px solid rgba(0,0,0,.35)}
.cg-log{border-top:1px solid var(--cg-line);padding:6px 11px 8px;font-size:11px;line-height:1.45;max-height:112px;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#3a4658 transparent;opacity:.85}
.cg-log div{padding:1px 0}.cg-log .n{opacity:.5;margin-right:5px}
.cg-root.mid .cg-log,.cg-root.strip .cg-log{display:none}
@media (max-height:700px){.cg-log{max-height:70px}}
@media (max-height:560px){.cg-log{display:none}}
.cg-pop{position:absolute;top:12px;right:68px;width:278px;padding:12px 13px 11px;z-index:4;max-height:calc(100% - 24px);overflow:auto}
.cg-pop h4{margin:0 0 8px;font-size:10.5px;letter-spacing:1.6px;opacity:.65;font-weight:700;text-transform:uppercase}
.cg-sw{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.cg-chip{display:flex;flex-direction:column;align-items:center;gap:4px;background:none;border:0;color:inherit;cursor:pointer;padding:0;font-size:9.5px;opacity:.85;-webkit-tap-highlight-color:transparent}
.cg-chip b{display:block;width:100%;aspect-ratio:1.5;border-radius:8px;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.45);transition:transform .1s}
.cg-chip:hover b{transform:scale(1.07)}.cg-chip.sel b{outline:2px solid #fff;outline-offset:1px}.cg-chip.sel{opacity:1;font-weight:700}
.cg-chip span{line-height:1.15;text-align:center}
.cg-tog{display:flex;align-items:center;justify-content:space-between;font-size:12.5px;padding:7px 0 0;gap:8px}.cg-tog input{accent-color:var(--cg-accent);width:16px;height:16px}
.cg-pop hr{border:0;height:1px;background:var(--cg-line);margin:11px 0 3px}
.cg-modal{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(4,6,12,.55);pointer-events:auto;z-index:8;animation:cgfade .18s ease-out;padding:8px}
.cg-card{background:linear-gradient(#18202f,#0f141f);border:1px solid rgba(255,255,255,.13);border-radius:16px;padding:20px 24px;min-width:280px;max-width:min(560px,96vw);max-height:96%;overflow:auto;text-align:center;box-shadow:0 18px 60px rgba(0,0,0,.6);animation:cgpop .22s cubic-bezier(.2,1.2,.4,1)}
.cg-card h2{margin:0;font-size:28px;font-weight:900;letter-spacing:2px;text-transform:uppercase}
.cg-card h3{margin:0;font-size:17px;letter-spacing:1.4px;text-transform:uppercase;font-weight:800}
.cg-card p{margin:8px 0 0;opacity:.84;font-size:13.5px;line-height:1.45}
.cg-card .tbl{margin:12px auto 0;border-collapse:collapse;font-size:13px;min-width:250px;width:100%}
.cg-card .tbl th{font-size:10px;letter-spacing:1px;opacity:.6;font-weight:600;text-transform:uppercase;padding:3px 6px}
.cg-card .tbl td{padding:5px 8px;border-top:1px solid var(--cg-line);text-align:center;font-variant-numeric:tabular-nums}.cg-card .tbl td:first-child{text-align:left;font-weight:700}
.cg-card .tbl tr.w td{color:#ffe9a8}
.cg-card .acts{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:16px}
.cg-act{padding:10px 20px;border-radius:9px;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);color:#eef3fb;font-weight:700;letter-spacing:.8px;font-size:13px;cursor:pointer;min-width:104px;touch-action:manipulation}
.cg-act:hover{background:rgba(255,255,255,.16)}.cg-act[disabled]{opacity:.38;pointer-events:none}
.cg-act.pri{background:linear-gradient(#8fe9fb,#3fb4d2);border-color:#8fe9fb;color:#06222c}.cg-act.pri:hover{background:linear-gradient(#a8f0ff,#4fc4e2)}
.cg-act.bad{background:linear-gradient(#ff8a78,#d9493a);border-color:#ff8a78;color:#2a0a05}
.cg-toast{position:absolute;left:50%;top:132px;transform:translateX(-50%);padding:8px 16px;font-size:13px;font-weight:600;pointer-events:none;opacity:0;transition:opacity .2s;text-align:center;max-width:calc(100% - 24px);z-index:9}
.cg-toast.show{opacity:1}
@keyframes cgfade{from{opacity:0}to{opacity:1}}@keyframes cgpop{from{opacity:0;transform:translateY(14px) scale(.94)}to{opacity:1;transform:none}}
.cg-help{position:absolute;left:12px;bottom:8px;font-size:11px;opacity:.5;pointer-events:none;max-width:min(30vw,330px);line-height:1.5}
.cg-root.mid .cg-help{display:none}
@media (max-height:520px) and (min-width:600px){.cg-root .ai-bottom{left:calc(50% - 46px)}}
/* ---- dice ---- */
.ai-dice{position:absolute;top:70px;left:50%;transform:translateX(-50%);display:flex;gap:16px;align-items:center;pointer-events:none;perspective:620px;height:62px}
.ai-dice .die{width:40px;height:40px;position:relative;transform-style:preserve-3d;transition:transform 1.05s cubic-bezier(.15,.7,.2,1)}
.ai-dice .die.tumble{animation:aihop 1.05s ease-out}
@keyframes aihop{0%{margin-top:-60px;opacity:0}12%{opacity:1}34%{margin-top:0}48%{margin-top:-26px}64%{margin-top:0}78%{margin-top:-9px}100%{margin-top:0}}
.ai-dice .f{position:absolute;inset:0;background:linear-gradient(145deg,#fffaf0,#e6d6b0);border:1px solid #b79f66;border-radius:7px;display:grid;grid-template:repeat(3,1fr)/repeat(3,1fr);padding:5px;backface-visibility:hidden}
.ai-dice .f i{display:block;width:7px;height:7px;border-radius:50%;background:#2a2118;margin:auto}
.ai-dice .f i.r{background:#c03030}
.ai-dice .sum{font:900 22px/1 'Segoe UI',sans-serif;min-width:34px;text-align:center;color:#fff;text-shadow:0 2px 10px #000,0 0 16px var(--cg-accent);transition:transform .2s}
.ai-dice .sum.seven{color:#ff9a88;text-shadow:0 2px 10px #000,0 0 18px #ff5a40}
.ai-dice.hidden{display:none}
/* ---- bottom: hand, relics, build bar ---- */
.ai-bottom{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:8px;max-width:calc(100% - 20px);pointer-events:none}
@keyframes aibump{0%{transform:scale(1)}40%{transform:scale(1.5)}100%{transform:scale(1)}}
.ai-relics{display:flex;gap:7px;align-items:flex-end;pointer-events:auto;padding:7px 9px;border-radius:12px;min-height:94px}
.ai-relics .hd{align-self:center;writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;letter-spacing:2px;opacity:.5;text-transform:uppercase}
.ai-relic{position:relative;width:50px;height:74px;border-radius:7px;padding:0;border:0;background:none;cursor:pointer;transition:transform .15s}
.ai-relic img{width:100%;height:100%;object-fit:cover;border-radius:7px;border:1.5px solid #b078f0;box-shadow:0 3px 10px rgba(0,0,0,.6);display:block;pointer-events:none}
.ai-relic:hover{transform:translateY(-6px)}
.ai-relic.wait img{filter:grayscale(.7) brightness(.65);border-color:#556}
.ai-relic.ready img{box-shadow:0 0 14px #b078f0,0 3px 10px rgba(0,0,0,.6)}
.ai-relic .tag{position:absolute;left:0;right:0;bottom:-1px;font-size:8.5px;font-weight:800;letter-spacing:.5px;text-align:center;background:rgba(8,10,20,.82);color:#e9d9ff;border-radius:0 0 6px 6px;padding:1px 0}
.ai-bar{display:flex;gap:6px;padding:6px;border-radius:14px;pointer-events:auto;align-items:stretch;flex-wrap:nowrap}
.ai-b{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:68px;height:56px;padding:4px 9px;border-radius:10px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.07);color:#eaf2ff;cursor:pointer;font-size:11.5px;font-weight:700;letter-spacing:.3px;transition:background .12s,transform .08s,border-color .12s;touch-action:manipulation;-webkit-tap-highlight-color:transparent}
.ai-b:hover{background:rgba(255,255,255,.16)}.ai-b:active{transform:scale(.95)}
.ai-b .c{display:flex;gap:2px;height:13px;align-items:center}
.ai-b[disabled]{opacity:.38;cursor:default;pointer-events:none}
.ai-b.on{background:rgba(127,224,245,.24);border-color:var(--cg-accent)}
.ai-b.go{background:linear-gradient(#8fe9fb,#3fb4d2);color:#06222c;border-color:#8fe9fb}
.ai-b.end{background:linear-gradient(#69d68b,#2f9a55);color:#052013;border-color:#8be7a6}
.ai-b.pulse{animation:aibob 1.5s ease-in-out infinite}
@keyframes aibob{0%,100%{box-shadow:0 0 0 0 rgba(143,233,251,.0)}50%{box-shadow:0 0 18px 2px rgba(143,233,251,.55)}}
.ai-b.sep{margin-left:8px}
.ai-roll{pointer-events:auto;padding:12px 30px;border-radius:12px;border:1px solid #8fe9fb;background:linear-gradient(#8fe9fb,#3fb4d2);color:#06222c;font-weight:900;font-size:16px;letter-spacing:1.5px;cursor:pointer;box-shadow:0 6px 24px rgba(63,180,210,.4);animation:aibob2 1.6s ease-in-out infinite;touch-action:manipulation}
@keyframes aibob2{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}
.ai-center{position:absolute;left:50%;bottom:216px;transform:translateX(-50%);display:flex;gap:10px;pointer-events:none}

/* ---- round 2: the table. fanned hand, piece tray, drag, trade table ---- */
.cg-root .ai-bottom{position:absolute;left:50%;bottom:10px;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;gap:6px;max-width:calc(100% - 16px);pointer-events:none}
.ai-handrow{display:flex;align-items:flex-end;justify-content:center;gap:10px;pointer-events:none;width:100%}
.ai-hand{position:relative;flex:0 0 auto;width:clamp(300px,calc(100vw - 600px),560px);height:122px;pointer-events:none;--cw:62px;--ch:88px}
.ai-hand .empty,.ai-hand .ai-hiddenhand{position:absolute;left:50%;bottom:14px;transform:translateX(-50%);font-size:12px;opacity:.7;padding:8px 14px;text-align:center;white-space:nowrap;background:var(--cg-panel);border-radius:10px;border:1px solid var(--cg-line);max-width:100%;overflow:hidden;text-overflow:ellipsis}
.ai-card{position:absolute;left:var(--lx,0);bottom:8px;width:var(--cw);height:var(--ch);padding:0;border:0;background:none;border-radius:8px;transform:translateY(var(--y,0px)) rotate(var(--r,0deg));transform-origin:50% 140%;transition:transform .16s cubic-bezier(.2,.9,.3,1.2),opacity .12s;pointer-events:auto;touch-action:none;cursor:grab;z-index:var(--z,1);-webkit-tap-highlight-color:transparent;outline:none}
.ai-card img{width:100%;height:100%;object-fit:cover;border-radius:8px;border:1.5px solid rgba(255,255,255,.6);box-shadow:0 5px 14px rgba(0,0,0,.6);display:block;pointer-events:none;-webkit-user-drag:none;user-select:none}
.ai-card:hover,.ai-card.up,.ai-card:focus-visible{transform:translateY(calc(var(--y,0px) - 26px)) rotate(0deg) scale(1.13);z-index:70}
.ai-card:focus-visible img{border-color:var(--cg-accent)}
.ai-card:active{cursor:grabbing}
.ai-card.lifted,.ai-card.gone{opacity:0;pointer-events:none}
.ai-card.arrive{animation:aiarrive .42s cubic-bezier(.2,1.1,.3,1) both}
@keyframes aiarrive{from{opacity:0;transform:translateY(40px) scale(.7) rotate(var(--r,0deg))}to{opacity:1}}
.ai-card .cnt{position:absolute;right:-5px;top:-7px;min-width:20px;height:20px;border-radius:10px;background:#0c1526;border:1.5px solid var(--cg-accent);color:#fff;font:800 11px/17px 'Segoe UI',sans-serif;text-align:center;padding:0 4px;display:none;pointer-events:none}
.ai-card.last .cnt{display:block}
.ai-dragcard{position:absolute;left:0;top:0;z-index:90;pointer-events:none;will-change:transform;filter:drop-shadow(0 16px 12px rgba(0,0,0,.5))}
.ai-dragcard img{width:var(--cw,62px);height:var(--ch,88px);object-fit:cover;border-radius:8px;border:2px solid #fff;display:block}
.ai-dragcard.piece{width:84px;height:64px;line-height:0}.ai-dragcard.piece svg{width:100%;height:100%}
.ai-draghint{position:absolute;z-index:91;pointer-events:none;transform:translate(-50%,-100%);background:rgba(8,16,30,.96);border:1px solid var(--cg-accent);color:#e6f4ff;border-radius:9px;padding:6px 10px;font:700 12px/1.3 'Segoe UI',sans-serif;max-width:240px;text-align:center;box-shadow:0 6px 18px rgba(0,0,0,.55);display:none}
.ai-draghint.bad{border-color:#ff8a78;color:#ffd9d1}
.drop-ready{outline:2px dashed var(--cg-accent);outline-offset:2px}
.drop-hot{outline:2px solid #fff;outline-offset:2px;background:rgba(127,224,245,.28)!important}
.ai-relics{display:flex;gap:6px;align-items:flex-end;pointer-events:auto;padding:6px 8px;border-radius:12px;min-height:76px;align-self:flex-end;margin-bottom:8px}
.ai-relics .hd{align-self:center;writing-mode:vertical-rl;transform:rotate(180deg);font-size:9px;letter-spacing:2px;opacity:.55;text-transform:uppercase}
.ai-relic{position:relative;width:48px;height:70px;border-radius:7px;padding:0;border:0;background:none;cursor:pointer;transition:transform .15s}
.ai-relic img{width:100%;height:100%;object-fit:cover;border-radius:7px;border:1.5px solid #b078f0;box-shadow:0 3px 10px rgba(0,0,0,.6);display:block;pointer-events:none}
.ai-relic:hover{transform:translateY(-6px)}
.ai-relic.wait img{filter:grayscale(.7) brightness(.65);border-color:#556}
.ai-relic.ready img{box-shadow:0 0 14px #b078f0,0 3px 10px rgba(0,0,0,.6)}
.ai-relic .tag{position:absolute;left:0;right:0;bottom:-1px;font-size:8.5px;font-weight:800;letter-spacing:.5px;text-align:center;background:rgba(8,10,20,.82);color:#e9d9ff;border-radius:0 0 6px 6px;padding:1px 0}
.ai-b.piece{touch-action:none;cursor:grab}
.ai-b{height:66px;min-width:72px;gap:1px}
.ai-b .pic{display:block;height:26px;line-height:0;pointer-events:none;color:#cfe6ff}.ai-b .pic svg{height:26px;width:auto;display:block}
.ai-b .left{position:absolute;top:3px;right:4px;font-size:10.5px;font-weight:800;color:#cfe6ff;background:rgba(0,0,0,.4);border-radius:8px;padding:0 5px;pointer-events:none}
.ai-b .lb{pointer-events:none}
.ai-b.dim{opacity:.5}
.ai-b.go .pic,.ai-b.end .pic{color:inherit}
.ai-dice .die{display:none}.ai-dice{gap:0}
.ai-tradehost{position:absolute;left:0;right:0;bottom:var(--bh,200px);top:64px;display:flex;align-items:flex-end;justify-content:center;pointer-events:none;z-index:7;padding:0 8px}
.ai-trade{pointer-events:auto;width:min(640px,100%);max-height:100%;display:flex;flex-direction:column;background:linear-gradient(#18202f,#0f141f);border:1px solid rgba(255,255,255,.16);border-radius:16px;box-shadow:0 14px 44px rgba(0,0,0,.6);animation:cgpop .2s ease-out;overflow:hidden}
.ai-trade .th{display:flex;align-items:center;gap:10px;padding:8px 12px 4px;flex:none}.ai-trade .th h3{flex:1;text-align:left}
.ai-trade .th .x{width:36px;height:36px;border-radius:9px;border:1px solid var(--cg-line);background:rgba(255,255,255,.07);color:#fff;font-size:18px;cursor:pointer}
.ai-trade .tb{overflow:auto;padding:2px 12px 6px;flex:1 1 auto;min-height:0;scrollbar-width:thin}
.ai-trade .tf{display:flex;gap:8px;justify-content:center;padding:8px 12px 10px;border-top:1px solid var(--cg-line);flex:none;flex-wrap:wrap}
.ai-trade .tf .cg-act{min-height:44px}
.ai-table{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:6px}
.ai-zone{min-height:84px;border:2px dashed rgba(255,255,255,.22);border-radius:12px;padding:5px 6px 6px;display:flex;flex-wrap:wrap;gap:5px;align-content:flex-start;justify-content:center;background:rgba(255,255,255,.04);position:relative;transition:background .12s}
.ai-zone .zh{width:100%;font-size:10px;letter-spacing:1.4px;text-transform:uppercase;opacity:.65;text-align:center}
.ai-zone .zc{position:relative;width:38px;height:54px;padding:0;border:0;background:none;cursor:pointer;touch-action:manipulation}.ai-zone .zc img{width:100%;height:100%;border-radius:5px;object-fit:cover;border:1px solid rgba(255,255,255,.6);display:block;pointer-events:none}
.ai-zone .zc.new{animation:aiarrive .4s both}
.ai-zone .zempty{width:100%;text-align:center;font-size:11.5px;opacity:.5;padding:10px 4px}
.ai-bankrow{display:flex;gap:5px;justify-content:center;flex-wrap:wrap;margin-top:6px}
.ai-bankrow button{position:relative;width:46px;height:64px;padding:0;border:0;background:none;cursor:pointer;touch-action:manipulation}.ai-bankrow img{width:100%;height:100%;border-radius:6px;object-fit:cover;border:1.5px solid rgba(255,255,255,.5);display:block;pointer-events:none}
.ai-bankrow button[disabled]{opacity:.35;pointer-events:none}.ai-bankrow .q{position:absolute;right:-4px;bottom:-5px;min-width:19px;height:19px;border-radius:10px;background:#0c1526;border:1.5px solid var(--cg-accent);font:800 10.5px/16px 'Segoe UI',sans-serif;text-align:center;color:#fff}
.ai-bankrow button.on img{border-color:#fff;box-shadow:0 0 12px var(--cg-accent)}
.ai-partner{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:6px 0 2px}
.ai-partner button{display:flex;align-items:center;gap:6px;min-height:40px;padding:4px 12px 4px 6px;border-radius:20px;border:1.5px solid var(--cg-line);background:rgba(255,255,255,.05);color:inherit;font-weight:700;font-size:12.5px;cursor:pointer;touch-action:manipulation}
.ai-partner button.sel{border-color:var(--cg-accent);background:rgba(127,224,245,.18)}
.ai-partner .av{width:26px;height:26px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;color:#0c1018}
.ai-partner .st{font-size:10.5px;font-weight:700;opacity:.85}.ai-partner .st.ok{color:#8be7a6}.ai-partner .st.no{color:#ff9a88}
.ai-pick{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:12px 0 4px}
.ai-pick button{position:relative;width:64px;height:92px;padding:0;border:0;background:none;cursor:pointer}.ai-pick img{width:100%;height:100%;border-radius:8px;object-fit:cover;border:2px solid rgba(255,255,255,.6);display:block;pointer-events:none}.ai-pick button[disabled]{opacity:.3;pointer-events:none}.ai-pick button:hover img{border-color:#fff;box-shadow:0 0 14px var(--cg-accent)}
.ai-pick .q{position:absolute;left:50%;bottom:-8px;transform:translateX(-50%);font:700 10px 'Segoe UI',sans-serif;background:#0c1526;border:1px solid var(--cg-line);border-radius:8px;padding:0 6px;white-space:nowrap}
.ai-flip{width:150px;height:216px;margin:12px auto;perspective:700px}.ai-flip .in{position:relative;width:100%;height:100%;transform-style:preserve-3d;animation:aiflip 1s .15s cubic-bezier(.3,.7,.2,1) both}.ai-flip .f,.ai-flip .b{position:absolute;inset:0;backface-visibility:hidden;border-radius:12px;overflow:hidden;border:2px solid #b078f0;box-shadow:0 10px 30px #000a,0 0 24px #b078f088}.ai-flip img{width:100%;height:100%;object-fit:cover;display:block}.ai-flip .f{transform:rotateY(180deg)}
@keyframes aiflip{from{transform:rotateY(0) translateY(30px) scale(.8)}60%{transform:rotateY(180deg) translateY(-8px) scale(1.06)}to{transform:rotateY(180deg)}}
.cg-root .ai-center{display:none}
.cg-root.strip .ai-bottom{bottom:62px;gap:3px;left:0;right:0;transform:none;max-width:none;padding:0 4px;align-items:stretch}
.cg-root.strip .ai-handrow{gap:6px;justify-content:space-between}
.cg-root.strip .ai-hand{width:auto;flex:1 1 0;min-width:0;height:88px;--cw:50px;--ch:71px}
.cg-root.strip .ai-card .cnt{min-width:17px;height:17px;font-size:10px;line-height:14px;right:-3px;top:-6px}
.cg-root.strip .ai-relics{padding:4px;min-height:60px;gap:4px;margin-bottom:6px}.cg-root.strip .ai-relics .hd{display:none}.cg-root.strip .ai-relic{width:36px;height:54px}
.cg-root.strip .ai-bar{gap:3px;padding:4px;width:100%}.cg-root.strip .ai-b{min-width:0;flex:1;height:58px;padding:3px 2px;font-size:10.5px}.cg-root.strip .ai-b .pic,.cg-root.strip .ai-b .pic svg{height:22px}.cg-root.strip .ai-b.sep{margin-left:2px}.cg-root.strip .ai-b .left{top:1px;right:2px;font-size:9.5px;padding:0 4px}
.cg-root.strip .cg-btn{width:44px;height:44px}.cg-root.strip .ai-tradehost{top:150px}
.cg-root.mid .ai-hand{width:clamp(300px,calc(100vw - 560px),480px)}
@media (max-height:520px) and (min-width:560px){
 .cg-root .cg-status{top:6px;padding:3px 12px 4px}.cg-root .cg-status .t{font-size:13px}.cg-root .cg-status .s{font-size:10.5px}
 .cg-root .cg-tools{top:6px;right:6px}.cg-root .cg-tools .cg-grp{padding:3px}.cg-root .cg-btn{width:44px;height:44px}.cg-root .cg-tools .cg-row{gap:3px}
 .cg-root .ai-dice{top:50px;transform:translateX(-50%) scale(.75)}
 .cg-root .ai-bottom{bottom:6px;left:172px;right:8px;transform:none;max-width:none;flex-direction:row;align-items:flex-end;gap:6px;padding:0}
 .cg-root .ai-handrow{flex:1 1 0;min-width:0;gap:4px;justify-content:flex-start}
 .cg-root .ai-hand{width:auto;flex:1 1 0;min-width:0;height:74px;--cw:42px;--ch:60px}
 .cg-root .ai-card{bottom:4px}.cg-root .ai-card .cnt{min-width:16px;height:16px;font-size:9.5px;line-height:13px}
 .cg-root .ai-relics{min-height:52px;padding:3px 4px;margin-bottom:4px}.cg-root .ai-relic{width:30px;height:44px}.cg-root .ai-relics .hd{display:none}
 .cg-root .ai-bar{flex:none;padding:3px;gap:3px}.cg-root .ai-b{height:56px;min-width:56px;font-size:10px;padding:2px 4px}.cg-root .ai-b .pic,.cg-root .ai-b .pic svg{height:20px}.cg-root .ai-b .left{top:1px;right:2px;font-size:9px;padding:0 4px}
 .cg-root .cg-toast{top:92px}.cg-root .ai-tradehost{top:50px;bottom:var(--bh,70px)}
}
/* ---- dialogs ---- */
.ai-res{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:10px 0}
.ai-rc{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;width:62px;padding:5px 3px 6px;border-radius:10px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:inherit;cursor:pointer;font-size:10.5px;font-weight:700;touch-action:manipulation}
.ai-rc img{width:38px;height:54px;object-fit:cover;border-radius:5px;pointer-events:none}
.ai-rc:hover{background:rgba(255,255,255,.12)}.ai-rc.sel{border-color:var(--cg-accent);background:rgba(127,224,245,.18)}.ai-rc[disabled]{opacity:.35;pointer-events:none}
.ai-rc .q{font-size:10px;opacity:.75;font-weight:600}
.ai-step{display:flex;align-items:center;gap:2px;margin-top:2px}.ai-step button{width:22px;height:22px;border-radius:6px;border:1px solid var(--cg-line);background:rgba(255,255,255,.08);color:#fff;cursor:pointer;font-weight:800;padding:0;touch-action:manipulation}.ai-step button[disabled]{opacity:.3}.ai-step b{min-width:18px;font-size:13px}
.ai-tabs{display:flex;gap:6px;justify-content:center;margin:10px 0 4px}
.ai-tab{padding:7px 16px;border-radius:8px;border:1px solid var(--cg-line);background:rgba(255,255,255,.05);color:inherit;cursor:pointer;font-weight:700;font-size:12.5px;letter-spacing:.6px}.ai-tab.sel{background:rgba(127,224,245,.2);border-color:var(--cg-accent)}
.ai-lbl{font-size:10.5px;letter-spacing:1.4px;opacity:.65;text-transform:uppercase;margin-top:10px}
.ai-who{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:6px 0}
.ai-who button{padding:6px 11px;border-radius:16px;border:1.5px solid var(--cg-line);background:rgba(255,255,255,.05);color:inherit;cursor:pointer;font-weight:700;font-size:12px;display:flex;gap:6px;align-items:center}
.ai-who button.sel{border-color:var(--cg-accent);background:rgba(127,224,245,.18)}.ai-who button[disabled]{opacity:.4;pointer-events:none}
.ai-who .av{width:16px;height:16px;border-radius:50%;display:inline-block}
.ai-resp{display:flex;flex-direction:column;gap:5px;margin:8px 0;text-align:left}
.ai-resp div{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:6px 10px;border-radius:8px;background:rgba(255,255,255,.05);font-size:13px}
.ai-resp .ok{color:#8be7a6}.ai-resp .no{color:#ff9a88}.ai-resp .wt{opacity:.6}
.ai-note{font-size:12px;opacity:.7;margin-top:6px;line-height:1.4}
.ai-offer{display:flex;gap:14px;justify-content:center;align-items:center;flex-wrap:wrap;margin:10px 0}.ai-offer .side{display:flex;flex-direction:column;align-items:center;gap:4px}.ai-offer .arrow{font-size:24px;opacity:.7}
.ai-tip{position:absolute;z-index:70;pointer-events:none;max-width:250px;background:rgba(8,16,30,.97);border:1px solid var(--cg-accent);border-radius:10px;padding:9px 12px;color:#dfeaff;font:600 12px/1.4 'Segoe UI',sans-serif;box-shadow:0 6px 22px rgba(0,0,0,.6);display:none}
.ai-tip h5{margin:0 0 3px;font:800 13.5px 'Segoe UI',sans-serif;color:var(--cg-accent)}.ai-tip .dim{opacity:.65}
.ai-bubble{position:absolute;z-index:65;transform:translate(-50%,-100%);background:rgba(8,16,30,.96);border:1px solid var(--cg-accent);border-radius:12px;padding:8px 10px;pointer-events:auto;display:none;box-shadow:0 8px 24px rgba(0,0,0,.55);text-align:center;font-size:12px}
.ai-bubble .row{display:flex;gap:6px;margin-top:6px;justify-content:center}.ai-bubble button{min-width:64px;padding:7px 12px;border-radius:8px;border:1px solid var(--cg-line);background:rgba(255,255,255,.08);color:#fff;font-weight:800;cursor:pointer;touch-action:manipulation}.ai-bubble button.ok{background:linear-gradient(#8fe9fb,#3fb4d2);color:#06222c;border-color:#8fe9fb}
.ai-banner{position:absolute;left:50%;top:150px;transform:translate(-50%,-10px);padding:12px 28px;text-align:center;pointer-events:none;opacity:0;transition:opacity .35s,transform .35s;z-index:12}
.ai-banner.show{opacity:1;transform:translate(-50%,0)}.ai-banner b{display:block;font-size:22px;letter-spacing:3px;text-transform:uppercase;font-weight:900;color:var(--cg-accent);text-shadow:0 2px 14px #000}.ai-banner span{font-size:12.5px;opacity:.85}
.ai-banner.storm b{color:#ff9a88}
.ai-curtain{position:absolute;inset:0;z-index:20;display:flex;align-items:center;justify-content:center;flex-direction:column;gap:14px;background:radial-gradient(ellipse at center,rgba(8,14,30,.97),rgba(4,8,18,1));pointer-events:auto;text-align:center;padding:16px}
.ai-curtain h2{margin:0;font-size:30px;letter-spacing:3px;text-transform:uppercase}.ai-curtain p{margin:0;opacity:.75}
.ai-fly{position:absolute;z-index:60;width:44px;height:62px;object-fit:cover;border-radius:6px;border:1.5px solid rgba(255,255,255,.7);box-shadow:0 6px 18px rgba(0,0,0,.6);pointer-events:none;left:0;top:0;will-change:transform,opacity}
.ai-hiddenhand{align-self:center;font-size:12.5px;opacity:.7;padding:10px 16px;text-align:center}
.ai-cost{display:grid;grid-template-columns:auto 1fr;gap:6px 12px;font-size:13px;text-align:left;margin-top:10px}.ai-cost div{display:flex;gap:3px;align-items:center}
/* ---- layout modes ---- */
.cg-root.mid .cg-side{width:236px}.cg-root.mid .cg-status{max-width:calc(100% - 590px)}.cg-root.mid .cg-help{display:none}.cg-root.mid .cg-bank{display:none}
@media (max-height:560px){.cg-tools .lbl{display:none}.cg-match{display:none}.cg-player{padding:4px 9px;min-height:40px}.cg-help{display:none}.cg-info{padding:5px 9px}.cg-bank{display:none}}
.cg-root.strip .cg-status{width:max-content;white-space:nowrap;max-width:calc(100% - 66px);top:6px;padding:4px 12px 5px;min-width:150px;left:calc(50% - 20px)}.cg-root.strip .cg-status .t{font-size:13px}.cg-root.strip .cg-status .s{font-size:10.5px;white-space:normal;max-width:300px}
.cg-root.strip .cg-tools{top:6px;right:6px}.cg-root.strip .cg-tools .cg-grp{display:none}.cg-root.strip .cg-tools.open .cg-grp{display:flex}
.cg-root.strip .cg-tools .cg-menu{display:flex}
.cg-menu{display:none;width:40px;height:40px}
.cg-root.strip .cg-tools{flex-direction:column;align-items:flex-end}.cg-root.strip .cg-tools.open{background:rgba(11,17,30,.9);border-radius:12px;padding:5px;border:1px solid var(--cg-line)}
.cg-root.strip .cg-tools .cg-grp{flex-direction:row;padding:2px}.cg-root.strip .cg-grp .lbl{display:none}.cg-btn[data-tip]:hover::after{display:none}
.cg-root.strip .cg-side{top:56px;left:6px;right:6px;width:auto;flex-direction:column;max-height:none}
.cg-root.strip .cg-match{padding:3px 10px;font-size:10px}
.cg-root.strip .cg-players{flex-direction:row}
.cg-root.strip .cg-player{flex:1;min-width:0;flex-direction:column;gap:1px;padding:4px 2px;min-height:0;text-align:center;border-top:0;border-left:1px solid var(--cg-line)}
.cg-root.strip .cg-player:first-child{border-left:0}
.cg-root.strip .cg-player.turn::before{left:6px;right:6px;top:0;bottom:auto;width:auto;height:3px}
.cg-root.strip .cg-player .av{width:20px;height:20px;font-size:10px}
.cg-root.strip .cg-player .info{flex:none;width:100%}.cg-root.strip .cg-player .nm{font-size:11px}.cg-root.strip .cg-player .sb{font-size:9.5px;justify-content:center;gap:4px}.cg-root.strip .cg-player .sb span:nth-child(n+3){display:none}.cg-root.strip .ai-rc{width:56px;padding:4px 2px 5px}.cg-root.strip .ai-rc img{width:30px;height:42px}.cg-root.strip .ai-res{gap:5px;margin:6px 0}.cg-root.strip .cg-card{padding:12px 10px}.cg-root.strip .cg-card .tbl{min-width:0;font-size:11px}.cg-root.strip .cg-card .tbl td,.cg-root.strip .cg-card .tbl th{padding:4px 2px}.cg-root.strip .ai-banner{top:226px;width:min(92%,320px);padding:10px 14px}.cg-root.strip .ai-banner b{font-size:17px;letter-spacing:1.5px}
.cg-root.strip .cg-player .sc{font-size:15px;text-align:center}.cg-root.strip .cg-player .sc small{display:none}.cg-root.strip .cg-player .bdg{display:none}
.cg-root.strip .cg-info{display:none}
.cg-root.strip .cg-pop{top:56px;right:6px;width:min(300px,calc(100% - 12px))}
.cg-root.strip .cg-help{display:none}.cg-root.strip .cg-toast{top:214px;bottom:auto}
.cg-root.strip .ai-dice{top:158px;bottom:auto;transform:translateX(-50%) scale(.8);height:56px}
.cg-root.strip .ai-center{bottom:196px}
.cg-root.strip .ai-bubble{max-width:260px}
.cg-root.strip .cg-card{padding:14px 14px}.cg-root.strip .cg-card h2{font-size:22px}
@media (max-height:520px) and (min-width:560px){
 .cg-root .cg-status{top:6px;padding:3px 12px 4px}.cg-root .cg-status .t{font-size:13px}.cg-root .cg-status .s{font-size:10.5px}
 .cg-root .cg-side{width:200px;top:6px;left:6px}.cg-root .cg-player{min-height:34px;padding:3px 7px}.cg-root .cg-player .sb{display:none}.cg-root .cg-player .av{width:22px;height:22px}
 .cg-root .cg-toast{top:92px}
}
`;

export function createAetherUI(opts) {
  const parent = opts.parent, themes = opts.themes, themeOrder = opts.themeOrder, swatchCss = opts.swatchCss, hexCss = opts.hexCss, prefs = opts.prefs, on = opts.on || {};
  if (!document.getElementById("cg-style")) { const st = document.createElement("style"); st.id = "cg-style"; st.textContent = CSS; document.head.appendChild(st); }
  const root = document.createElement("div");
  root.className = "cg-root cg-hidden";
  root.innerHTML = `
    <div class="cg-status cg-panel think" data-r="status" role="status" aria-live="polite"><div class="t"><i></i><span data-r="stext"></span></div><div class="s" data-r="ssub"></div></div>
    <div class="ai-dice hidden" data-r="dice" aria-label="Dice"></div>
    <div class="cg-side cg-panel" data-r="side">
      <div class="cg-match" data-r="match"></div>
      <div class="cg-players" data-r="players"></div>
      <div class="cg-info" data-r="info"></div>
      <div class="cg-log" data-r="log" aria-label="Game log"></div>
    </div>
    <div class="cg-tools" data-r="tools">
      <button class="cg-btn cg-menu cg-panel" data-act="menu" aria-label="Menu" aria-expanded="false">${svg("menu")}</button>
      <div class="cg-grp cg-panel"><div class="lbl">View</div><div class="cg-row">
        <button class="cg-btn pri" data-act="reset" aria-label="Reset the view" data-tip="Reset view (R)">${svg("reset")}</button>
        <button class="cg-btn" data-act="top" aria-label="Toggle top-down view" data-tip="Top-down view (T)">${svg("top")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="lbl">Game</div><div class="cg-row">
        <button class="cg-btn" data-act="undo" aria-label="Undo" data-tip="Undo (Z)">${svg("undo")}</button>
        <button class="cg-btn" data-act="hint" aria-label="Hint" data-tip="Hint (H)">${svg("hint")}</button>
        <button class="cg-btn danger" data-act="resign" aria-label="Resign" data-tip="Resign">${svg("flag")}</button>
        <button class="cg-btn" data-act="new" aria-label="New game" data-tip="New game">${svg("plus")}</button></div></div>
      <div class="cg-grp cg-panel"><div class="cg-row">
        <button class="cg-btn" data-act="costs" aria-label="Costs and rules" data-tip="Costs &amp; rules">${svg("info")}</button>
        <button class="cg-btn" data-act="achievements" aria-label="Achievements" data-tip="Achievements">${svg("trophy")}</button>
        <button class="cg-btn" data-act="style" aria-label="Sky style and options" data-tip="Sky style &amp; options">${svg("palette")}</button></div></div>
    </div>
    <div class="cg-pop cg-panel cg-hidden" data-r="pop">
      <h4>Sky</h4><div class="cg-sw" data-r="swatches"></div>
      <hr>
      <label class="cg-tog"><span>Show where I can build</span><input type="checkbox" data-pref="hints"></label>
      <label class="cg-tog"><span>Confirm before placing (mouse)</span><input type="checkbox" data-pref="confirm"></label>
      <label class="cg-tog"><span>Gentle weather and sparkles</span><input type="checkbox" data-pref="fx"></label>
      <label class="cg-tog"><span>Fast computer turns</span><input type="checkbox" data-pref="fast"></label>
      <label class="cg-tog"><span>Soft glow (turn off on slow devices)</span><input type="checkbox" data-pref="bloom"></label>
    </div>
    <div class="ai-center" data-r="center"></div>
    <div class="ai-bottom" data-r="bottom">
      <div class="ai-handrow"><div class="ai-hand" data-r="hand" role="group" aria-label="Your cards"></div><div class="ai-relics cg-panel cg-hidden" data-r="relics"></div></div>
      <div class="ai-bar cg-panel" data-r="bar"></div>
    </div>
    <div class="ai-tradehost" data-r="tradeHost"></div>
    <div class="ai-draghint" data-r="dragHint"></div>
    <div class="cg-toast cg-panel" data-r="toast" role="status"></div>
    <div class="ai-banner cg-panel" data-r="banner"><b></b><span></span></div>
    <div class="ai-tip" data-r="tip"></div>
    <div class="ai-bubble" data-r="bubble"></div>
    <div class="cg-help" data-r="help">Drag pieces and cards, or tap a glowing spot - Right-drag orbit - Scroll zoom - R reset view - T top view - Z undo - H hint - Space roll / end turn</div>
    <div data-r="modalHost"></div>`;
  parent.appendChild(root);
  const R = {}; root.querySelectorAll("[data-r]").forEach((e) => { R[e.getAttribute("data-r")] = e; });
  const q = (sel) => root.querySelector(sel);

  root.addEventListener("click", (ev) => {
    const b = ev.target.closest && ev.target.closest("[data-act]");
    if (b && !b.disabled && b.closest(".cg-tools")) {
      const act = b.getAttribute("data-act");
      if (act === "menu") { R.tools.classList.toggle("open"); b.setAttribute("aria-expanded", R.tools.classList.contains("open")); return; }
      if (act === "style") { togglePop(); return; }
      closePop(); R.tools.classList.remove("open");
      if (on.action) on.action(act);
    } else if (!ev.target.closest(".cg-pop") && !ev.target.closest(".cg-tools")) { closePop(); R.tools.classList.remove("open"); }
  });
  themeOrder.forEach((id) => {
    const th = themes[id], chip = document.createElement("button");
    chip.className = "cg-chip"; chip.dataset.theme = id; chip.setAttribute("aria-label", th.name + " sky");
    chip.innerHTML = `<b style="${swatchCss(th)}"></b><span>${esc(th.name)}</span>`;
    chip.onclick = (e) => { e.stopPropagation(); if (on.theme) on.theme(id); };
    R.swatches.appendChild(chip);
  });
  root.querySelectorAll("[data-pref]").forEach((inp) => { const k = inp.getAttribute("data-pref"); inp.checked = !!prefs[k]; inp.onchange = () => { prefs[k] = inp.checked; if (on.pref) on.pref(k, inp.checked); }; });
  function togglePop() { R.pop.classList.toggle("cg-hidden"); q('[data-act="style"]').classList.toggle("on", !R.pop.classList.contains("cg-hidden")); }
  function closePop() { R.pop.classList.add("cg-hidden"); q('[data-act="style"]').classList.remove("on"); }

  let toastT = null, bannerT = null, lastPlayers = "", lastHand = "", lastBar = "", lastInfo = "", lastRelics = "";
  const handCounts = {};
  const pipsAt = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
  const FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };   // [rotateX, rotateY] that brings face v to the front
  function dieHtml() {
    const faces = [[1, "translateZ(20px)"], [2, "rotateY(90deg) translateZ(20px)"], [3, "rotateX(90deg) translateZ(20px)"], [4, "rotateX(-90deg) translateZ(20px)"], [5, "rotateY(-90deg) translateZ(20px)"], [6, "rotateY(180deg) translateZ(20px)"]];
    return faces.map(([v, tr]) => `<div class="f" style="transform:${tr}">${Array.from({ length: 9 }, (_, i) => (pipsAt[v].includes(i) ? `<i class="${v === 1 ? "r" : ""}"></i>` : "<i style=\"visibility:hidden\"></i>")).join("")}</div>`).join("");
  }
  R.dice.innerHTML = `<div class="die" data-d="0">${dieHtml()}</div><div class="die" data-d="1">${dieHtml()}</div><div class="sum" data-r2="sum"></div>`;
  const dieEls = [...R.dice.querySelectorAll(".die")], sumEl = R.dice.querySelector('[data-r2="sum"]');
  let dieTurns = [0, 0];

  // ---- the fanned hand ----
  function layoutFan() {
    const cards = [...R.hand.querySelectorAll(".ai-card")], N = cards.length; if (!N) return;
    const W = R.hand.clientWidth || 360, cw = parseFloat(getComputedStyle(R.hand).getPropertyValue("--cw")) || 62;
    const step = N > 1 ? Math.min(cw * 0.8, (W - cw - 6) / (N - 1)) : 0, total = step * (N - 1), left0 = (W - cw - total) / 2, spread = Math.min(N * 2.4, 22);
    cards.forEach((c, i) => { const t = N > 1 ? (i / (N - 1)) * 2 - 1 : 0; c.style.setProperty("--lx", (left0 + i * step).toFixed(1) + "px"); c.style.setProperty("--r", ((t * spread) / 2).toFixed(2) + "deg"); c.style.setProperty("--y", (t * t * 12).toFixed(1) + "px"); c.style.setProperty("--z", String(i + 1)); });
  }
  window.addEventListener("resize", () => setTimeout(layoutFan, 60));
  // ---- picking things up: cards from the hand, pieces from the tray ----
  let pend = null, drag = null, lastDragEnd = 0;
  const dropKeyAt = (x, y) => { const els = document.elementsFromPoint(x, y); for (const e of els) { if (e.classList && e.classList.contains("ai-dragcard")) continue; const d = e.closest && e.closest("[data-drop]"); if (d && root.contains(d)) return d; } return null; };
  function clearZones() { root.querySelectorAll(".drop-ready,.drop-hot").forEach((e) => e.classList.remove("drop-ready", "drop-hot")); }
  function startDrag(ev) {
    const p = pend; pend = null; if (!p) return;
    const pr = root.getBoundingClientRect(), clone = document.createElement("div"), cs = getComputedStyle(R.hand);
    if (p.kind === "card") { clone.className = "ai-dragcard"; clone.style.setProperty("--cw", cs.getPropertyValue("--cw") || "62px"); clone.style.setProperty("--ch", cs.getPropertyValue("--ch") || "88px"); clone.innerHTML = `<img src="${RES_META[p.payload].img}" alt="">`; }
    else { clone.className = "ai-dragcard piece"; clone.innerHTML = pieceSvg(p.payload, p.color); }
    root.appendChild(clone); p.el.classList.add("lifted"); p.el.classList.remove("up");
    drag = Object.assign(p, { clone, pr, hot: null, w: clone.offsetWidth, h: clone.offsetHeight });
    if (on.dragStart) on.dragStart(drag.kind, drag.payload);
    root.querySelectorAll("[data-drop]").forEach((z) => { if (on.dropReady && on.dropReady(drag.kind, drag.payload, z.dataset.drop)) z.classList.add("drop-ready"); });
    moveDrag(ev);
  }
  function moveDrag(ev) {
    if (!drag) return; const x = ev.clientX, y = ev.clientY, pr = drag.pr;
    drag.clone.style.transform = `translate(${x - pr.left - drag.w / 2}px,${y - pr.top - drag.h * 0.62}px) rotate(${Math.max(-14, Math.min(14, (x - drag.lx || 0) * 0.6))}deg) scale(1.08)`; drag.lx = x;
    const z = dropKeyAt(x, y); if (z !== drag.hot) { if (drag.hot) drag.hot.classList.remove("drop-hot"); drag.hot = z; if (z && z.classList.contains("drop-ready")) z.classList.add("drop-hot"); }
    const info = on.dragMove ? on.dragMove({ kind: drag.kind, payload: drag.payload, x, y, drop: z ? z.dataset.drop : null, touch: drag.touch }) : null, h = R.dragHint;
    if (info && info.hint) { h.textContent = info.hint; h.classList.toggle("bad", !!info.bad); h.style.display = "block"; h.style.left = Math.max(90, Math.min(pr.width - 90, x - pr.left)) + "px"; h.style.top = Math.max(40, y - pr.top - drag.h * 0.7 - 6) + "px"; } else h.style.display = "none";
  }
  async function endDrag(ev) {
    const d = drag; drag = null; if (!d) return; R.dragHint.style.display = "none"; lastDragEnd = performance.now();
    const x = ev.clientX, y = ev.clientY, z = dropKeyAt(x, y); clearZones();
    let ok = false; try { ok = on.dragDrop ? await on.dragDrop({ kind: d.kind, payload: d.payload, x, y, drop: z ? z.dataset.drop : null, touch: d.touch, clone: d.clone }) : false; } catch (e) { ok = false; }
    d.el.classList.remove("lifted");
    if (on.dragEnd) on.dragEnd();
    if (ok === "keep") return;
    if (ok) { d.clone.remove(); return; }
    // refused: the card goes back to where it came from
    const r = d.el.getBoundingClientRect(), pr = d.pr, ex = r.left + r.width / 2 - pr.left - d.w / 2, ey = r.top + r.height / 2 - pr.top - d.h / 2;
    try { const an = d.clone.animate([{ transform: d.clone.style.transform }, { transform: `translate(${ex}px,${ey}px) scale(1)` }], { duration: 240, easing: "cubic-bezier(.3,.8,.3,1)", fill: "forwards" }); an.onfinish = () => d.clone.remove(); } catch (e) { d.clone.remove(); }
  }
  function onPMove(ev) { if (ev.pointerId !== (pend ? pend.id : drag && drag.id)) return; if (pend) { const dx = ev.clientX - pend.x, dy = ev.clientY - pend.y; if (Math.hypot(dx, dy) < (pend.touch ? 10 : 6)) return; startDrag(ev); } else if (drag) { ev.preventDefault(); moveDrag(ev); } }
  function onPUp(ev) { if (ev.pointerId !== (pend ? pend.id : drag && drag.id)) return; window.removeEventListener("pointermove", onPMove); window.removeEventListener("pointerup", onPUp); window.removeEventListener("pointercancel", onPUp); if (pend) { pend.el.classList.remove("up"); pend = null; } else if (drag) endDrag(ev); }
  function armDrag(kind, el, payload, ev, extra) {
    if (ev.button > 0 || drag || pend) return; if (on.canDrag && !on.canDrag(kind, payload)) return;
    pend = Object.assign({ kind, payload, el, x: ev.clientX, y: ev.clientY, id: ev.pointerId, touch: ev.pointerType !== "mouse" }, extra || {}); if (kind === "card") el.classList.add("up");
    window.addEventListener("pointermove", onPMove, { passive: false }); window.addEventListener("pointerup", onPUp); window.addEventListener("pointercancel", onPUp);
  }
  R.hand.addEventListener("pointerdown", (ev) => { const c = ev.target.closest(".ai-card"); if (c) armDrag("card", c, c.dataset.res, ev); });
  R.hand.addEventListener("keydown", (ev) => { const c = ev.target.closest(".ai-card"); if (c && (ev.key === "Enter" || ev.key === " ")) { ev.preventDefault(); if (on.slot) on.slot(c.dataset.res); } });
  R.bar.addEventListener("pointerdown", (ev) => { const b = ev.target.closest(".ai-b.piece"); if (b) armDrag("piece", b, b.dataset.piece, ev, { color: b.dataset.color }); });
  R.bar.addEventListener("contextmenu", (ev) => ev.preventDefault());

  const api = {
    root,
    show() { root.classList.remove("cg-hidden"); },
    hide() { root.classList.add("cg-hidden"); closePop(); },
    closePop,
    setAccent(hex) { root.style.setProperty("--cg-accent", typeof hex === "string" ? hex : hexCss(hex)); },
    selectTheme(id) { R.swatches.querySelectorAll(".cg-chip").forEach((c) => c.classList.toggle("sel", c.dataset.theme === id)); },
    /** tone: you | opp | think | over */
    setStatus(o) { R.status.className = "cg-status cg-panel " + (o.tone || "you"); R.stext.textContent = o.text || ""; R.ssub.textContent = o.sub || ""; },
    setMatch(left, right) { R.match.innerHTML = `<span>${left || ""}</span><span>${right || ""}</span>`; },
    /** list: [{seat,name,initial,color,stars,cards,relics,roads,outposts,cities,turn,thinking,badges:[],you}] */
    setPlayers(list) {
      const key = JSON.stringify(list);
      if (key === lastPlayers) return; lastPlayers = key;
      R.players.innerHTML = list.map((p) => `<div class="cg-player${p.turn ? " turn" : ""}${p.thinking ? " think" : ""}" data-seat="${p.seat}"${p.you ? "" : ` data-drop="seat:${p.seat}"`} title="${esc(p.name)}: ${p.stars} stars">
        <div class="av" style="background:${p.color}">${esc(p.initial || p.name.charAt(0))}</div>
        <div class="info"><div class="nm">${esc(p.name)}${(p.badges || []).map((b) => `<span class="bdg">${esc(b)}</span>`).join("")}</div>
        <div class="sb"><span title="Cards in hand">${svg("card", 11)}${p.cards}</span><span title="Relics">${svg("gem", 11)}${p.relics}</span><span title="Bridges">${svg("road", 11)}${p.roads}</span><span title="Outposts / citadels">${svg("house", 11)}${p.outposts}${svg("castle", 11)}${p.cities}</span></div></div>
        <div class="sc">${p.stars}<small>${p.you && p.hidden ? "+" + p.hidden + " SECRET" : "STARS"}</small></div></div>`).join("");
    },
    /** lines: [{html}] newest last */
    setLog(lines) { const key = lines.length + "|" + (lines.length ? lines[lines.length - 1].html : ""); if (key === api._logKey) return; api._logKey = key; R.log.innerHTML = lines.slice(-40).map((l) => `<div>${l.html}</div>`).join(""); R.log.scrollTop = R.log.scrollHeight; },
    setInfo(o) {
      const key = JSON.stringify(o); if (key === lastInfo) return; lastInfo = key;
      const c = CURRENT_META[o.current.type] || CURRENT_META.calm;
      let extra = "";
      if (o.current.type === "tailwind" && o.current.res) extra = ` <b style="display:inline;color:${RES_META[o.current.res].color}">${esc(RES_META[o.current.res].name)}</b>`;
      R.info.innerHTML = `<div class="cg-cur"><div class="ic">${svg(c.icon, 18)}</div><div><b>${esc(c.name)}${extra}</b><span>${esc(c.text)}</span></div></div>
        <div class="cg-bank">${RES_LIST.map((r) => `<span class="bk" title="${esc(RES_META[r].name)} in the bank">${dot(r)}${o.bank[r]}</span>`).join("")}<span class="bk" title="Relics left in the deck">${svg("gem", 11)}${o.relicLeft}</span></div>`;
    },
    /** o: {hand:{res:n}|null, hidden:true when another human's hand must stay covered, name} -> a fan of single cards */
    setHand(o) {
      const key = JSON.stringify(o); if (key === lastHand) return; lastHand = key;
      if (!o.hand) { R.hand.innerHTML = `<div class="ai-hiddenhand">${esc(o.name || "Hand")}'s cards are hidden</div>`; Object.keys(handCounts).forEach((k) => delete handCounts[k]); return; }
      const have = RES_LIST.filter((r) => o.hand[r] > 0);
      if (!have.length) { R.hand.innerHTML = `<div class="empty">No cards yet. Roll the dice to collect resources.</div>`; Object.keys(handCounts).forEach((k) => delete handCounts[k]); return; }
      let html = "";
      have.forEach((r) => { for (let i = 0; i < o.hand[r]; i++) { const isNew = handCounts[r] != null && i >= handCounts[r]; html += `<div class="ai-card${i === o.hand[r] - 1 ? " last" : ""}${isNew ? " arrive" : ""}" data-res="${r}" role="button" tabindex="0" aria-label="${esc(RES_META[r].name)}, ${o.hand[r]} in hand. Drag it onto the board, the bank or a rival."><img src="${RES_META[r].img}" alt="" draggable="false"><span class="cnt">${o.hand[r]}</span></div>`; } });
      R.hand.innerHTML = html; layoutFan();
      RES_LIST.forEach((r) => { handCounts[r] = o.hand[r]; });
    },
    layoutFan,
    hideCards(res, n) { const cs = [...R.hand.querySelectorAll(`.ai-card[data-res="${res}"]:not(.gone)`)]; cs.slice(-n).forEach((c) => c.classList.add("gone")); },
    setRelics(o) {
      const key = JSON.stringify(o); if (key === lastRelics) return; lastRelics = key;
      if (!o || !o.list || !o.list.length) { R.relics.classList.add("cg-hidden"); R.relics.innerHTML = ""; return; }
      R.relics.classList.remove("cg-hidden");
      R.relics.innerHTML = `<span class="hd">Relics</span>` + o.list.map((c) => { const m = RELIC_META[c.type]; return `<button class="ai-relic ${c.ready ? "ready" : "wait"}" data-relic="${c.id}" data-type="${c.type}" aria-label="${esc(m.name)} relic${c.ready ? "" : ", not playable yet"}"><img src="${m.img}" alt="" draggable="false"><span class="tag">${c.ready ? "PLAY" : esc(c.why || "WAIT")}</span></button>`; }).join("");
    },
    /** b: {buttons:[{id,label,icon,piece,color,left,cost,enabled,dim,active,tip,cls,drop}]} - pieces are the tray: drag them out */
    setBuild(b) {
      const key = JSON.stringify(b); if (key === lastBar) return; lastBar = key;
      R.bar.classList.toggle("cg-hidden", !b.buttons || !b.buttons.length);
      R.bar.innerHTML = (b.buttons || []).map((x) => `<button class="ai-b ${x.cls || ""}${x.active ? " on" : ""}${x.sep ? " sep" : ""}${x.piece ? " piece" : ""}${x.dim ? " dim" : ""}" data-b="${x.id}" ${x.piece ? `data-piece="${x.piece}" data-color="${esc(x.color || "")}"` : ""} ${x.drop ? `data-drop="${x.drop}"` : ""} ${x.enabled === false && !x.piece && !x.dim ? "disabled" : ""} aria-label="${esc(x.aria || x.label)}" ${x.tip ? `title="${esc(x.tip)}"` : ""}><span class="pic">${x.piece ? pieceSvg(x.piece, x.color) : x.icon ? svg(x.icon, 24) : ""}</span>${x.left != null ? `<span class="left" title="Left in your supply">${x.left}</span>` : ""}<span class="lb">${esc(x.label)}</span><span class="c">${x.cost ? costDots(x.cost) : (x.sub || "")}</span></button>`).join("");
    },
    setDice(roll, animate, fast) {
      if (!roll) { R.dice.classList.add("hidden"); return; }
      R.dice.classList.remove("hidden");
      const rot = (v, i) => { const [x, y] = FACE_ROT[v]; return { x, y }; };
      dieEls.forEach((d, i) => {
        const t = rot(roll[i], i);
        if (animate && !fast) { dieTurns[i] += 1; const ex = 360 * (2 + dieTurns[i] % 2), ey = 360 * (3 - dieTurns[i] % 2); d.classList.remove("tumble"); void d.offsetWidth; d.classList.add("tumble"); d.style.transform = `rotateX(${t.x + ex}deg) rotateY(${t.y + ey}deg)`; }
        else { d.style.transition = "none"; d.style.transform = `rotateX(${t.x}deg) rotateY(${t.y}deg)`; void d.offsetWidth; d.style.transition = ""; }
      });
      const sum = roll[0] + roll[1];
      sumEl.textContent = animate && !fast ? "" : sum; sumEl.classList.toggle("seven", sum === 7);
      if (animate && !fast) setTimeout(() => { sumEl.textContent = sum; sumEl.style.transform = "scale(1.35)"; setTimeout(() => { sumEl.style.transform = ""; }, 220); }, 1000);
    },
    setActive(act, v) { const b = q(`[data-act="${act}"]`); if (b) b.classList.toggle("on", !!v); },
    setEnabled(map) { for (const k in map) { const b = q(`[data-act="${k}"]`); if (b) b.disabled = !map[k]; } },
    toast(text, ms) { R.toast.textContent = text; R.toast.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => R.toast.classList.remove("show"), ms || 2000); },
    banner(title, sub, tone, ms) { const b = R.banner; b.className = "ai-banner cg-panel" + (tone ? " " + tone : ""); b.children[0].textContent = title; b.children[1].textContent = sub || ""; void b.offsetWidth; b.classList.add("show"); clearTimeout(bannerT); bannerT = setTimeout(() => b.classList.remove("show"), ms || 2600); },
    /** hover tooltip at client (x,y) */
    tip(html, cx, cy) {
      const t = R.tip, pr = root.getBoundingClientRect(); t.innerHTML = html; t.style.display = "block";
      const w = t.offsetWidth, h = t.offsetHeight; let x = cx - pr.left + 16, y = cy - pr.top + 16;
      if (x + w > pr.width - 6) x = cx - pr.left - w - 14; if (y + h > pr.height - 6) y = cy - pr.top - h - 14;
      t.style.left = Math.max(6, x) + "px"; t.style.top = Math.max(6, y) + "px";
    },
    hideTip() { R.tip.style.display = "none"; },
    /** a small confirm bubble anchored at client (x,y): returns a handle */
    bubble(cx, cy, html, onOk, onNo) {
      const b = R.bubble, pr = root.getBoundingClientRect(); b.innerHTML = `<div>${html}</div><div class="row"><button class="ok" data-v="1">Place</button><button data-v="0">Cancel</button></div>`; b.style.display = "block";
      const w = b.offsetWidth; b.style.left = Math.max(w / 2 + 6, Math.min(pr.width - w / 2 - 6, cx - pr.left)) + "px"; b.style.top = Math.max(b.offsetHeight + 8, cy - pr.top - 22) + "px";
      b.querySelector('[data-v="1"]').onclick = () => { api.hideBubble(); onOk && onOk(); };
      b.querySelector('[data-v="0"]').onclick = () => { api.hideBubble(); onNo && onNo(); };
    },
    hideBubble() { R.bubble.style.display = "none"; },
    bubbleOpen() { return R.bubble.style.display !== "none"; },
    /** generic modal: html is the card's inner HTML; wire(el, close) hooks the buttons. Returns {el, close}. */
    modal(html, wire, o) {
      try { api.hideTip(); } catch (e) {}
      const host = R.modalHost, wrap = document.createElement("div"); wrap.className = "cg-modal"; if (o && o.cls) wrap.classList.add(o.cls);
      wrap.innerHTML = `<div class="cg-card" role="dialog" aria-modal="true">${html}</div>`;
      host.appendChild(wrap);
      const close = () => { wrap.remove(); };
      if (wire) wire(wrap.firstChild, close);
      const f = wrap.querySelector("[autofocus],.cg-act.pri,.cg-act"); try { if (f && !(o && o.noFocus)) f.focus({ preventScroll: true }); } catch (e) {}
      return { el: wrap.firstChild, wrap, close };
    },
    confirm(o) {
      return new Promise((resolve) => {
        api.modal(`<h2 style="font-size:22px">${o.title}</h2><p>${o.text || ""}</p><div class="acts"><button class="cg-act" data-v="0">${o.cancel || "Cancel"}</button><button class="cg-act ${o.okTone === "pri" ? "pri" : "bad"}" data-v="1">${o.ok || "OK"}</button></div>`,
          (el, close) => el.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { close(); resolve(b.getAttribute("data-v") === "1"); }; }));
      });
    },
    /** result card: {kind, title, text, head:[..], rows:[{cells:[..], win}], notes:[..], buttons:[{id,label,primary}]} -> Promise<id> */
    showResult(o) {
      return new Promise((resolve) => {
        const col = o.kind === "win" ? "#58d68d" : o.kind === "loss" ? "#ff8a78" : "#ffe9a8";
        const tbl = o.rows && o.rows.length ? `<table class="tbl">${o.head ? `<tr>${o.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>` : ""}${o.rows.map((r) => `<tr class="${r.win ? "w" : ""}">${r.cells.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>` : "";
        api.modal(`<h2 style="color:${col};text-shadow:0 3px 24px ${col}55">${o.title}</h2><p>${o.text || ""}</p>${tbl}${(o.notes || []).map((n) => `<div class="ai-note">${n}</div>`).join("")}<div class="acts">${o.buttons.map((b) => `<button class="cg-act${b.primary ? " pri" : ""}" data-id="${b.id}">${b.label}</button>`).join("")}</div>`,
          (el, close) => el.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { close(); resolve(b.getAttribute("data-id")); }; }));
      });
    },
    curtain(name, color, sub) {
      return new Promise((resolve) => {
        const c = document.createElement("div"); c.className = "ai-curtain";
        c.innerHTML = `<div class="av" style="width:54px;height:54px;border-radius:50%;background:${color};display:flex;align-items:center;justify-content:center;font:800 24px 'Segoe UI';color:#0c1018">${esc(name.charAt(0))}</div><h2>${esc(name)}</h2><p>${esc(sub || "Pass the device. Cards stay hidden until you are ready.")}</p><button class="cg-act pri">I am ${esc(name)} - show my cards</button>`;
        root.appendChild(c); c.querySelector("button").onclick = () => { c.remove(); resolve(); }; c.querySelector("button").focus();
      });
    },
    closeModal() { R.modalHost.innerHTML = ""; },
    /** a docked panel above the hand (does not block the cards): returns {el, close} */
    panel(html, o) {
      R.tradeHost.innerHTML = ""; const w = document.createElement("div"); w.className = "ai-trade" + (o && o.cls ? " " + o.cls : ""); w.innerHTML = html; R.tradeHost.appendChild(w);
      R.tradeHost.style.setProperty("--bh", Math.round(api.bottomHeight + 18) + "px");
      return { el: w, close() { w.remove(); }, host: R.tradeHost };
    },
    closePanel() { R.tradeHost.innerHTML = ""; },
    hasPanel() { return !!R.tradeHost.firstChild; },
    /** choose one resource: opts [{r, q, disabled}] -> Promise<res|null> */
    pickRes(title, text, opts) {
      return new Promise((resolve) => { api.modal(`<h3>${esc(title)}</h3>${text ? `<p>${text}</p>` : ""}<div class="ai-pick">${opts.map((o) => `<button data-r="${o.r}" ${o.disabled ? "disabled" : ""} aria-label="${esc(RES_META[o.r].name)}"><img src="${RES_META[o.r].img}" alt=""><span class="q">${esc(o.q || RES_META[o.r].short)}</span></button>`).join("")}</div><div class="acts"><button class="cg-act" data-x>Cancel</button></div>`, (el, close) => { el.querySelectorAll("[data-r]").forEach((b) => { b.onclick = () => { close(); resolve(b.dataset.r); }; }); el.querySelector("[data-x]").onclick = () => { close(); resolve(null); }; }, { noFocus: true }); });
    },
    /** a relic card turned over: back, then face */
    revealCard(img, title, text, extra) {
      return new Promise((resolve) => { api.modal(`<h3>${esc(title)}</h3><div class="ai-flip"><div class="in"><div class="b"><img src="assets/cards/card_back.jpg" alt=""></div><div class="f"><img src="${img}" alt=""></div></div></div><p>${text || ""}</p>${extra || ""}<div class="acts"><button class="cg-act pri" data-ok>Nice</button></div>`, (el, close) => { el.querySelector("[data-ok]").onclick = () => { close(); resolve(); }; }); });
    },
    hasModal() { return !!R.modalHost.firstChild || !!root.querySelector(".ai-curtain"); },
    /** the screen rect of a hand slot / a player row (for card flights) */
    slotRect(res) { const cs = R.hand.querySelectorAll(`.ai-card[data-res="${res}"]`), e = cs.length ? cs[cs.length - 1] : R.hand; return e.getBoundingClientRect(); },
    bankRect() { const e = R.info.querySelector(".cg-bank"); if (e && e.getBoundingClientRect().width > 0) return e.getBoundingClientRect(); const t = R.bar.querySelector('[data-b="trade"]'); return (t || R.bar).getBoundingClientRect(); },
    deckRect() { const t = R.bar.querySelector('[data-b="relic"]'); return (t || R.bar).getBoundingClientRect(); },
    barRect(id) { const t = R.bar.querySelector(`[data-b="${id}"]`); return t ? t.getBoundingClientRect() : null; },
    get lastDragEnd() { return lastDragEnd; },
    get dragging() { return !!drag || !!pend; },
    playerRect(seat) { const e = R.players.querySelector(`[data-seat="${seat}"] .av`) || R.players; return e.getBoundingClientRect(); },
    handRect() { return R.hand.getBoundingClientRect(); },
    /** fly a resource card image between two client rects (Web Animations; skipped for reduced motion) */
    flyCard(res, from, to, delay, o) {
      o = o || {}; if (o.skip) return Promise.resolve();
      const pr = root.getBoundingClientRect(), img = document.createElement("img"); img.className = "ai-fly"; img.src = o.back ? "assets/cards/card_back.jpg" : RES_META[res].img; img.alt = "";
      const sx = from.left + from.width / 2 - pr.left - 22, sy = from.top + from.height / 2 - pr.top - 31, ex = to.left + to.width / 2 - pr.left - 22, ey = to.top + to.height / 2 - pr.top - 31;
      const mx = (sx + ex) / 2 + (o.arc == null ? 0 : o.arc), my = Math.min(sy, ey) - 70;
      img.style.opacity = "0"; root.appendChild(img);
      const dur = o.dur || 760;
      const anim = img.animate([
        { transform: `translate(${sx}px,${sy}px) scale(.35) rotate(-18deg)`, opacity: 0 },
        { transform: `translate(${sx}px,${sy}px) scale(.8) rotate(-8deg)`, opacity: 1, offset: 0.12 },
        { transform: `translate(${mx}px,${my}px) scale(1.15) rotate(6deg)`, opacity: 1, offset: 0.55 },
        { transform: `translate(${ex}px,${ey}px) scale(.62) rotate(0deg)`, opacity: 0.9 },
      ], { duration: dur, delay: delay || 0, easing: "cubic-bezier(.3,.7,.3,1)", fill: "both" });
      return new Promise((res2) => { anim.onfinish = () => { img.remove(); res2(); }; anim.oncancel = () => { img.remove(); res2(); }; });
    },
    get rootRect() { return root.getBoundingClientRect(); },
    get panelHeight() { return R.side.getBoundingClientRect().height; },
    get bottomHeight() { return root.getBoundingClientRect().height - api.bottomTop; },
    /** top edge of the bottom block INCLUDING the raised middle of the card fan, relative to the root */
    get bottomTop() { const rr = root.getBoundingClientRect(); let t = R.bottom.getBoundingClientRect().top; R.hand.querySelectorAll(".ai-card:not(.lifted)").forEach((c) => { const r = c.getBoundingClientRect(); if (r.width && r.top < t && r.top > rr.top) t = r.top; }); return t - rr.top; },
    get sideRect() { return R.side.getBoundingClientRect(); },
    get toolsRect() { return R.tools.getBoundingClientRect(); },
    refs: R, root,
  };
  // delegated clicks for hand / relics / build bar are wired by the controller through these events
  root.addEventListener("click", (ev) => {
    if (performance.now() - lastDragEnd < 350) return;
    const slot = ev.target.closest && ev.target.closest(".ai-card"); if (slot && on.slot) on.slot(slot.dataset.res);
    const rel = ev.target.closest && ev.target.closest(".ai-relic"); if (rel && on.relic) on.relic(+rel.dataset.relic, rel.dataset.type);
    const bb = ev.target.closest && ev.target.closest("[data-b]"); if (bb && !bb.disabled && on.build) on.build(bb.dataset.b);
  });
  root.addEventListener("pointerover", (ev) => {
    if (drag) return;
    const slot = ev.target.closest && ev.target.closest(".ai-card"); if (slot && on.slotTip) on.slotTip(slot.dataset.res, ev);
    const rel = ev.target.closest && ev.target.closest(".ai-relic"); if (rel && on.relicTip) on.relicTip(rel.dataset.type, ev);
    const bb = ev.target.closest && ev.target.closest(".ai-b[data-b]"); if (bb && on.buildTip) on.buildTip(bb.dataset.b, ev);
  });
  root.addEventListener("pointerout", (ev) => { const t = ev.target.closest && ev.target.closest(".ai-card,.ai-relic,.ai-b"); if (t) api.hideTip(); });
  return api;
}

/* ---------- reusable dialog builders (pure HTML helpers used by the controller) ---------- */
export function resButton(r, o) {
  o = o || {};
  return `<button class="ai-rc${o.sel ? " sel" : ""}" data-r="${r}" ${o.disabled ? "disabled" : ""} aria-label="${esc(RES_META[r].name)}"><img src="${RES_META[r].img}" alt=""><span>${esc(RES_META[r].short)}</span>${o.q != null ? `<span class="q">${esc(o.q)}</span>` : ""}</button>`;
}
export function stepper(r, n, max) {
  return `<div class="ai-rc" style="cursor:default" data-st="${r}"><img src="${RES_META[r].img}" alt=""><span>${esc(RES_META[r].short)}</span><div class="ai-step"><button data-d="-1" aria-label="Less ${esc(RES_META[r].name)}" ${n <= 0 ? "disabled" : ""}>-</button><b>${n}</b><button data-d="1" aria-label="More ${esc(RES_META[r].name)}" ${n >= max ? "disabled" : ""}>+</button></div></div>`;
}
export function bagHtml(bag) { return RES_LIST.filter((r) => bag[r]).map((r) => `<span style="display:inline-flex;align-items:center;gap:3px;margin:0 4px">${dot(r)}<b>${bag[r]}</b> ${esc(RES_META[r].short)}</span>`).join("") || "nothing"; }
