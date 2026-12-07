/**
 * FFG runtime - 3d/aether_menus.js  (ES module)
 * The game's own screens, drawn into the shell's overlay: title, new-game setup, How to Play (with small animated
 * examples), Settings, Pause (with confirmations). They replace the shell's menu/tutorial/settings/pause methods
 * ON THE INSTANCE, so the shared shell file stays untouched and phase semantics (menu|playing|paused) are kept.
 * Settings opened from Pause go back to Pause (not to the title).
 */

const CSS = `
.am-wrap{margin:auto;width:min(1000px,100%);padding:clamp(12px,3vh,36px) clamp(12px,3vw,32px);box-sizing:border-box;position:relative;z-index:2;text-align:left;font-family:'Segoe UI',system-ui,sans-serif;color:#eaf3ff}
.am-dof{position:absolute;left:0;right:0;pointer-events:none;z-index:1;-webkit-backdrop-filter:blur(7px);backdrop-filter:blur(7px)}
.am-dof.t{top:0;height:26%;-webkit-mask-image:linear-gradient(#000,transparent);mask-image:linear-gradient(#000,transparent)}
.am-dof.b{bottom:0;height:30%;-webkit-mask-image:linear-gradient(transparent,#000);mask-image:linear-gradient(transparent,#000)}
.am-hero{text-align:center;margin-bottom:clamp(10px,3vh,26px)}
.am-emblem{width:clamp(54px,9vh,84px);height:auto;filter:drop-shadow(0 6px 18px rgba(127,224,245,.35));animation:am-bob 5s ease-in-out infinite}
@keyframes am-bob{50%{transform:translateY(-6px)}}
.am-title{font:900 clamp(40px,8.4vh,86px)/1 Georgia,'Times New Roman',serif;letter-spacing:clamp(3px,1vw,11px);margin:6px 0 0;background:linear-gradient(180deg,#fff6d6 0%,#f1c870 52%,#c98a32 100%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:0 4px 26px rgba(0,0,0,.6);filter:drop-shadow(0 3px 14px rgba(0,0,0,.55))}
.am-tag{font-size:clamp(13px,2.2vh,17px);letter-spacing:2px;color:#d9e6f6;opacity:.92;margin-top:8px;text-shadow:0 2px 10px #000}
.am-menu{display:flex;flex-direction:column;gap:10px;align-items:center;margin-top:6px}
.am-btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;font:700 15px 'Segoe UI',system-ui,sans-serif;letter-spacing:1.2px;color:#e8f2ff;background:linear-gradient(rgba(36,62,92,.9),rgba(22,40,64,.92));border:1px solid rgba(120,190,230,.45);border-radius:12px;padding:12px 22px;min-height:46px;min-width:min(300px,86vw);cursor:pointer;transition:transform .1s,box-shadow .15s,border-color .15s;box-shadow:0 4px 14px rgba(0,0,0,.35)}
.am-btn:hover,.am-btn:focus-visible{transform:translateY(-2px);border-color:#9fe6ff;box-shadow:0 8px 22px rgba(0,0,0,.45),0 0 0 1px rgba(159,230,255,.3);outline:none}
.am-btn:active{transform:translateY(0)}
.am-btn.pri{color:#06241a;background:linear-gradient(#b9ffd0,#52e08b);border-color:#9dffb6;box-shadow:0 6px 24px rgba(80,224,132,.38);font-size:17px;min-height:54px}
.am-btn.pri:hover{box-shadow:0 10px 30px rgba(80,224,132,.5)}
.am-btn.warn{border-color:#ff9a88;color:#ffd6cf}
.am-btn.sm{min-width:0;padding:9px 16px;font-size:13px;min-height:44px}
.am-btn small{font-weight:600;letter-spacing:.4px;opacity:.7;font-size:11px;margin-left:2px}
.am-btn svg{flex:none}
.am-row{display:flex;gap:10px;flex-wrap:wrap;justify-content:center}
.am-h{font:800 clamp(24px,4.4vh,36px)/1.1 Georgia,serif;letter-spacing:3px;margin:0 0 4px;text-align:center;color:#fff3d2;text-shadow:0 2px 14px rgba(0,0,0,.6)}
.am-sub{text-align:center;opacity:.8;font-size:13px;letter-spacing:1px;margin-bottom:clamp(8px,2vh,18px)}
.am-card{background:linear-gradient(rgba(14,26,44,.82),rgba(8,16,30,.86));border:1px solid rgba(110,170,210,.28);border-radius:14px;padding:14px 16px;box-shadow:0 10px 30px rgba(0,0,0,.4);backdrop-filter:blur(3px)}
.am-sec{font-size:11px;letter-spacing:2.4px;font-weight:700;color:#7fe0f5;margin:0 0 9px;display:flex;align-items:center;gap:8px}
.am-sec:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(127,224,245,.35),transparent)}
.am-grid{display:grid;gap:12px}
.am-grid.two{grid-template-columns:1fr 1fr}
.am-tiles{display:flex;gap:8px;flex-wrap:wrap}
.am-tile{flex:1 1 0;min-width:64px;min-height:56px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;padding:8px 6px;border-radius:11px;cursor:pointer;color:#dbe8f8;background:rgba(24,42,66,.8);border:1.5px solid rgba(110,170,210,.28);font:700 14px 'Segoe UI',sans-serif;transition:transform .08s,border-color .12s,background .12s}
.am-tile:hover{border-color:#9fe6ff;transform:translateY(-1px)}
.am-tile.sel{border-color:#7CFC9A;background:linear-gradient(rgba(40,92,70,.7),rgba(24,60,52,.75));box-shadow:0 0 0 1px rgba(124,252,154,.35) inset,0 4px 16px rgba(80,224,132,.18);color:#fff}
.am-tile[disabled]{opacity:.35;cursor:default;transform:none}
.am-tile small{font-weight:600;font-size:10.5px;opacity:.72;letter-spacing:.3px;text-align:center;line-height:1.25}
.am-dots{display:flex;gap:3px}.am-dots i{width:9px;height:9px;border-radius:50%;display:block;box-shadow:0 0 0 1px rgba(0,0,0,.4)}
.am-lvl{align-items:stretch;text-align:left;gap:3px;padding:10px 12px}
.am-lvl b{font-size:15px;letter-spacing:.8px}
.am-lvl .pips{display:flex;gap:3px;margin:2px 0}.am-lvl .pips i{width:16px;height:5px;border-radius:3px;background:rgba(255,255,255,.18)}.am-lvl .pips i.on{background:#ffd36a}
.am-sky{display:flex;gap:10px;flex-wrap:wrap}
.am-sky button{flex:1 1 0;min-width:96px;height:58px;border-radius:11px;border:2px solid transparent;cursor:pointer;color:#fff;font:700 12px 'Segoe UI',sans-serif;letter-spacing:.6px;text-shadow:0 1px 6px #000;box-shadow:0 3px 12px rgba(0,0,0,.5);padding:0 6px}
.am-sky button.sel{border-color:#fff;box-shadow:0 0 0 2px #7CFC9A,0 4px 16px rgba(0,0,0,.5)}
.am-foot{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:clamp(10px,2.4vh,20px)}
.am-tabs{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;margin:0 0 12px}
.am-tabs button{padding:9px 14px;min-height:44px;border-radius:10px;font:700 12.5px 'Segoe UI',sans-serif;letter-spacing:.8px;cursor:pointer;color:#cfe0f3;background:rgba(20,36,58,.8);border:1px solid rgba(110,170,210,.28)}
.am-tabs button.sel{background:#7fe0f5;color:#062030;border-color:#bff2ff}
.am-page{min-height:min(52vh,420px);max-height:min(60vh,520px);overflow-y:auto;padding:4px 6px 4px 2px;scrollbar-width:thin}
.am-page p{font-size:14.5px;line-height:1.6;margin:0 0 10px;color:#e1ecf8}
.am-page h4{margin:12px 0 6px;font-size:13px;letter-spacing:1.6px;color:#7CFC9A}
.am-cost{width:100%;border-collapse:separate;border-spacing:0 6px}
.am-cost td{padding:8px 10px;background:rgba(22,38,60,.75);vertical-align:middle;font-size:13.5px}
.am-cost td:first-child{border-radius:10px 0 0 10px}.am-cost td:last-child{border-radius:0 10px 10px 0}
.am-cost .pc{width:46px;text-align:center}.am-cost .pc svg{width:34px;height:34px}
.am-cost .cc{display:flex;gap:6px;flex-wrap:wrap;align-items:center}
.am-chip{display:inline-flex;align-items:center;gap:5px;background:rgba(0,0,0,.35);border-radius:8px;padding:2px 8px 2px 2px;font-weight:700;font-size:12.5px}
.am-chip img{width:24px;height:33px;border-radius:4px;object-fit:cover;box-shadow:0 1px 4px rgba(0,0,0,.6)}
.am-demo{display:block;margin:6px auto 10px;max-width:100%;background:rgba(6,14,26,.55);border:1px solid rgba(110,170,210,.2);border-radius:12px}
.am-steps{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0}
.am-step{flex:1 1 130px;background:rgba(22,38,60,.75);border-radius:12px;padding:10px 12px;font-size:13px;line-height:1.45;border:1px solid transparent;animation:am-step 8s infinite}
.am-step b{display:block;color:#ffe9a8;font-size:12px;letter-spacing:1.4px;margin-bottom:3px}
.am-step:nth-child(1){animation-delay:0s}.am-step:nth-child(2){animation-delay:2s}.am-step:nth-child(3){animation-delay:4s}.am-step:nth-child(4){animation-delay:6s}
@keyframes am-step{0%,24%{border-color:#7CFC9A;background:rgba(40,92,70,.55)}25%,100%{border-color:transparent;background:rgba(22,38,60,.75)}}
.am-relics{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px}
.am-relic{display:flex;gap:10px;background:rgba(22,38,60,.75);border-radius:12px;padding:8px}
.am-relic img{width:62px;height:88px;border-radius:7px;object-fit:cover;flex:none;box-shadow:0 3px 10px rgba(0,0,0,.6)}
.am-relic b{display:block;margin-bottom:3px;color:#ffe9a8}.am-relic span{font-size:12.5px;line-height:1.45;opacity:.9}
.am-set{display:flex;flex-direction:column;gap:12px}
.am-slider{display:flex;align-items:center;gap:12px;min-height:44px}
.am-slider label{flex:0 0 130px;font-size:13.5px;font-weight:600}
.am-slider input{flex:1;accent-color:#7CFC9A;height:28px}
.am-slider output{flex:0 0 46px;text-align:right;font-variant-numeric:tabular-nums;font-size:13px;opacity:.85}
.am-tog{display:flex;align-items:center;gap:12px;min-height:44px;cursor:pointer;font-size:13.5px;font-weight:600}
.am-tog input{position:absolute;opacity:0;width:1px;height:1px}
.am-tog .sw{flex:none;width:46px;height:26px;border-radius:13px;background:rgba(255,255,255,.18);position:relative;transition:background .15s;border:1px solid rgba(255,255,255,.2)}
.am-tog .sw:after{content:"";position:absolute;left:2px;top:2px;width:20px;height:20px;border-radius:50%;background:#fff;transition:transform .15s;box-shadow:0 1px 4px rgba(0,0,0,.5)}
.am-tog input:checked+.sw{background:#3fd27b;border-color:#8dffb4}.am-tog input:checked+.sw:after{transform:translateX(20px)}
.am-tog input:focus-visible+.sw{outline:2px solid #9fe6ff;outline-offset:2px}
.am-tog small{display:block;font-weight:500;opacity:.65;font-size:11.5px;margin-top:1px}
.am-keys{display:grid;grid-template-columns:auto 1fr;gap:6px 14px;font-size:13px;align-items:center}
.am-keys kbd{background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.3);border-bottom-width:2px;border-radius:6px;padding:2px 8px;font:700 12px ui-monospace,Consolas,monospace;text-align:center;justify-self:start}
.am-confirm{max-width:460px;margin:0 auto;text-align:center}
.am-confirm p{font-size:15px;line-height:1.55;margin:8px 0 16px;opacity:.92}
@media (max-width:640px){.am-grid.two{grid-template-columns:1fr}.am-slider label{flex-basis:96px}.am-relics{grid-template-columns:1fr}.am-step{flex-basis:44%}}
@media (max-height:520px){.am-wrap{padding:8px 14px}.am-hero{margin-bottom:6px}.am-emblem{display:none}.am-btn{min-height:44px;padding:8px 18px}.am-btn.pri{min-height:46px}.am-menu{gap:6px}.am-tag{margin-top:2px}.am-page{max-height:48vh;min-height:0}.am-card{padding:10px 12px}.am-sec{margin-bottom:6px}.am-tile{min-height:46px;padding:4px}}
.pd{position:absolute;inset:0;z-index:58;display:flex;flex-direction:column;align-items:center;overflow-y:auto;background:radial-gradient(ellipse at 50% 30%,rgba(8,16,30,.78),rgba(4,9,18,.93));color:#eaf3ff;font-family:'Segoe UI',system-ui,sans-serif;animation:pdin .6s ease-out}
@keyframes pdin{from{opacity:0}}
.pd canvas{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1}
.pd-in{margin:auto;width:min(860px,100%);padding:clamp(10px,3vh,28px) clamp(10px,3vw,24px);box-sizing:border-box;position:relative;z-index:2;text-align:center}
.pd h2{font:900 clamp(30px,7vh,60px)/1.05 Georgia,serif;letter-spacing:4px;margin:0;background:linear-gradient(180deg,#fff6d6,#f1c870 55%,#c98a32);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 3px 14px rgba(0,0,0,.6))}
.pd.loss h2{background:linear-gradient(180deg,#ffe0da,#ff9a88 60%,#c85a4a);-webkit-background-clip:text;background-clip:text}
.pd p.sub{margin:6px 0 14px;opacity:.85;letter-spacing:1px;font-size:14px}
.pd-pod{display:flex;align-items:flex-end;justify-content:center;gap:10px;height:clamp(150px,30vh,230px);margin:4px 0 14px}
.pd-col{flex:0 1 150px;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;height:100%}
.pd-av{width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center;font:800 20px Georgia,serif;color:#101820;box-shadow:0 4px 14px rgba(0,0,0,.5);margin-bottom:4px;animation:pdhop 1.6s ease-in-out infinite}
.pd-col.w .pd-av{width:56px;height:56px;box-shadow:0 0 0 3px #ffe08a,0 0 26px rgba(255,214,102,.7)}
@keyframes pdhop{50%{transform:translateY(-6px)}}
.pd-nm{font-weight:700;font-size:13px;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.pd-blk{width:100%;margin-top:6px;border-radius:10px 10px 0 0;display:flex;align-items:flex-start;justify-content:center;padding-top:8px;font:900 28px Georgia,serif;color:rgba(255,255,255,.92);background:linear-gradient(rgba(120,160,200,.55),rgba(50,80,120,.55));border:1px solid rgba(255,255,255,.25);border-bottom:0;transform-origin:bottom;animation:pdrise .9s cubic-bezier(.2,.9,.3,1) both}
.pd-col.w .pd-blk{background:linear-gradient(#ffe08a,#c98a32);color:#3a2600}
@keyframes pdrise{from{transform:scaleY(0)}}
.pd-tbl{width:100%;border-collapse:collapse;font-size:13px;background:rgba(10,20,36,.75);border-radius:12px;overflow:hidden}
.pd-tbl th{font-size:10.5px;letter-spacing:1.4px;opacity:.7;padding:7px 8px;text-align:center}.pd-tbl td{padding:7px 8px;text-align:center;border-top:1px solid rgba(255,255,255,.08)}
.pd-tbl tr.win td{background:rgba(255,214,102,.14)}
.pd-notes{font-size:12.5px;opacity:.8;margin:10px 0;line-height:1.6}
.pd-act{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:10px}
@media (max-height:520px){.pd-pod{height:96px;margin:0 0 6px}.pd-av{width:32px;height:32px;font-size:14px}.pd-col.w .pd-av{width:38px;height:38px}.pd p.sub{margin:2px 0 6px}.pd-notes{display:none}}
@media (prefers-reduced-motion:reduce){.am-emblem,.am-step,.pd-av,.pd-blk{animation:none}}
.am-rm .am-emblem,.am-rm .am-step{animation:none}
`;

const IC = {
  play: '<path d="M7 4l13 8-13 8z" fill="currentColor" stroke="none"/>',
  cont: '<path d="M4 12a8 8 0 1 0 3-6.2M4 4v4h4"/><path d="M12 8v4l3 2"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M8 7h7M8 11h7"/>',
  cup: '<path d="M7 4h10v5a5 5 0 0 1-10 0zM7 6H4v1a3 3 0 0 0 3 3M17 6h3v1a3 3 0 0 1-3 3M12 14v4M8 21h8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  redo: '<path d="M20 12a8 8 0 1 1-3-6.2M20 4v5h-5"/>',
  door: '<path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
};
const ic = (n, s) => `<svg viewBox="0 0 24 24" width="${s || 20}" height="${s || 20}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${IC[n] || ""}</svg>`;

const EMBLEM = `<svg class="am-emblem" viewBox="0 0 100 90" aria-hidden="true"><defs><linearGradient id="amg1" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6fd69a"/><stop offset="1" stop-color="#2e8b62"/></linearGradient><linearGradient id="amg2" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6a4a"/><stop offset="1" stop-color="#4a3626"/></linearGradient><linearGradient id="amg3" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#d9b8ff"/><stop offset="1" stop-color="#8d52e8"/></linearGradient></defs>
<path d="M12 46 Q50 36 88 46 L74 64 Q50 90 26 64 Z" fill="url(#amg2)"/><path d="M10 44 Q50 30 90 44 Q50 56 10 44 Z" fill="url(#amg1)"/>
<path d="M50 6 L60 26 L50 40 L40 26 Z" fill="url(#amg3)" stroke="#f1e3ff" stroke-width="1"/><path d="M50 6 L50 40" stroke="#f1e3ff" stroke-width=".8" opacity=".6"/>
<path d="M28 41 l6-10 6 10z" fill="#e8c27a"/><path d="M64 41 l5-8 5 8z" fill="#e8c27a"/></svg>`;

export function installMenus(C) {
  const { shell, E, prefs, savePrefs, LEVELS, SKY_THEMES, SKY_ORDER, Themes, ach } = C, { RES_META, RES_LIST, RELIC_META, svg, esc, pieceSvg } = C.UI;
  if (!shell || shell.__aetherMenus) return;
  shell.__aetherMenus = true;
  if (!document.getElementById("am-css")) { const st = document.createElement("style"); st.id = "am-css"; st.textContent = CSS; document.head.appendChild(st); }
  const ov = shell.ov;
  const rmOn = () => !!C.reduceMotion();
  const sync = () => { ov.classList.toggle("am-rm", rmOn()); };
  const shellBg = (strong) => { ov.style.cssText = "position:absolute;inset:0;display:flex;align-items:center;justify-content:flex-start;flex-direction:column;gap:0;z-index:60;overflow-y:auto;color:#eaf3ff;font-family:'Segoe UI',system-ui,sans-serif;text-align:center;background:" + (strong ? "radial-gradient(ellipse at center,rgba(5,11,22,.9) 0%,rgba(4,9,18,.96) 100%)" : "radial-gradient(ellipse at 50% 45%,rgba(6,14,26,.46) 0%,rgba(4,9,18,.82) 100%)"); sync(); };
  const open = (html, strong, wide) => { shellBg(strong); ov.innerHTML = `<div class="am-dof t"></div><div class="am-dof b"></div><div class="am-wrap"${wide ? "" : ""}>${html}</div>`; ov.style.display = "flex"; ov.scrollTop = 0; return ov.querySelector(".am-wrap"); };
  const on = (root, sel, fn) => root.querySelectorAll(sel).forEach((e) => { e.onclick = (ev) => { try { C.sfx && C.sfx.select && C.sfx.select(); } catch (x) {} fn(e, ev); }; });
  const btn = (label, o) => `<button class="am-btn${o && o.pri ? " pri" : ""}${o && o.cls ? " " + o.cls : ""}"${o && o.id ? ` data-id="${o.id}"` : ""}>${o && o.icon ? ic(o.icon, o.pri ? 22 : 18) : ""}<span>${label}</span></button>`;
  const seatDots = (n) => `<span class="am-dots">${Array.from({ length: n }, (_, i) => `<i style="background:${C.seatCss(i)}"></i>`).join("")}</span>`;
  const lvlOrder = LEVELS;
  const LVL_INFO = { gentle: { pips: 1, text: "Relaxed. Rivals trade freely and make gentle mistakes." }, balanced: { pips: 2, text: "A fair rival that builds, trades and races for the awards." }, fierce: { pips: 3, text: "Plays to win. Hoards, blocks and blocks your road." } };

  // ───────────────────────── title ─────────────────────────
  shell.menu = function () {
    shell.phase = "menu"; ov.dataset.ended = ""; shell._from = "menu";
    const sv = C.readSave();
    const w = open(`<div class="am-hero">${EMBLEM}<h1 class="am-title">AETHER ISLES</h1><div class="am-tag">${esc((C.content && C.content.tagline) || "Settle the floating isles. Ride the aether currents.")}</div></div>
      <div class="am-menu">${btn("PLAY", { pri: 1, icon: "play", id: "play" })}${sv ? btn(`CONTINUE <small>${sv.cfg.n} players, round ${Math.max(1, sv.state.round)}</small>`, { icon: "cont", id: "cont" }) : ""}${btn("HOW TO PLAY", { icon: "book", id: "how" })}${btn(`ACHIEVEMENTS <small>${ach.count} / ${ach.total}</small>`, { icon: "cup", id: "ach" })}${btn("SETTINGS", { icon: "gear", id: "set" })}</div>`, false);
    on(w, '[data-id="play"]', () => shell.setup());
    on(w, '[data-id="cont"]', () => { shell.hide(); shell.phase = "playing"; C.resumeGame(sv); });
    on(w, '[data-id="how"]', () => shell.tutorial("menu"));
    on(w, '[data-id="ach"]', () => ach.openPanel());
    on(w, '[data-id="set"]', () => shell.settings("menu"));
    setTimeout(() => { const p = w.querySelector('[data-id="play"]'); if (p && shell.phase === "menu") try { p.focus({ preventScroll: true }); } catch (e) {} }, 40);
  };
  shell.start = function () { shell.menu(); };

  // ───────────────────────── new game ─────────────────────────
  shell.setup = function () {
    shell.phase = "menu";
    const draw = () => {
      prefs.humans = Math.max(1, Math.min(prefs.n, prefs.humans));
      const w = open(`<h2 class="am-h">NEW GAME</h2><div class="am-sub">Choose the table, then set sail.</div>
        <div class="am-grid two">
          <div class="am-card"><div class="am-sec">PLAYERS AT THE TABLE</div><div class="am-tiles">${[2, 3, 4, 5].map((n) => `<button class="am-tile${prefs.n === n ? " sel" : ""}" data-n="${n}" aria-label="${n} players">${seatDots(n)}<span>${n}</span></button>`).join("")}</div>
            <div class="am-sec" style="margin-top:14px">WHO IS PLAYING</div><div class="am-tiles">${[1, 2, 3, 4, 5].map((h) => `<button class="am-tile${prefs.humans === h ? " sel" : ""}" data-h="${h}" ${h > prefs.n ? "disabled" : ""} aria-label="${h === 1 ? "Just me, the rest are computers" : h + " humans share this device"}"><span>${h === 1 ? "Just me" : h + " humans"}</span><small>${h === 1 ? "vs computers" : h === prefs.n ? "no computers" : (prefs.n - h) + " computer" + (prefs.n - h > 1 ? "s" : "")}</small></button>`).join("")}</div></div>
          <div class="am-card"><div class="am-sec">COMPUTER RIVALS</div><div class="am-tiles">${lvlOrder.map((l) => `<button class="am-tile am-lvl${prefs.level === l ? " sel" : ""}" data-l="${l}"><b>${esc(E.LEVELS[l].label)}</b><span class="pips">${[1, 2, 3].map((i) => `<i class="${i <= LVL_INFO[l].pips ? "on" : ""}"></i>`).join("")}</span><small style="text-align:left">${esc(LVL_INFO[l].text)}</small></button>`).join("")}</div></div>
        </div>
        <div class="am-card" style="margin-top:12px"><div class="am-sec">SKY</div><div class="am-sky">${SKY_ORDER.map((id) => `<button data-s="${id}" class="${prefs.sky === id ? "sel" : ""}" style="${Themes.swatchCss(SKY_THEMES[id])}" aria-label="${esc(SKY_THEMES[id].name)} sky">${esc(SKY_THEMES[id].name)}</button>`).join("")}</div></div>
        <div class="am-foot">${btn("BACK", { icon: "back", id: "back" })}${btn("START GAME", { pri: 1, icon: "play", id: "go" })}</div>`, false);
      on(w, "[data-n]", (b) => { prefs.n = +b.dataset.n; savePrefs(); draw(); });
      on(w, "[data-h]", (b) => { if (b.disabled) return; prefs.humans = +b.dataset.h; savePrefs(); draw(); });
      on(w, "[data-l]", (b) => { prefs.level = b.dataset.l; savePrefs(); draw(); });
      on(w, "[data-s]", (b) => { C.applyTheme(b.dataset.s, true); draw(); });
      on(w, '[data-id="back"]', () => shell.menu());
      on(w, '[data-id="go"]', () => { shell.hide(); shell.phase = "playing"; if (shell.o.onPlay) shell.o.onPlay(E.LEVELS[prefs.level].label); });
    };
    draw();
  };

  // ───────────────────────── How to Play ─────────────────────────
  const costChip = (r, n) => `<span class="am-chip"><img src="${RES_META[r].img}" alt="">${n > 1 ? "x" + n : ""} ${esc(RES_META[r].short)}</span>`;
  const costRow = (kind, name, gives, extra) => `<tr><td class="pc">${pieceSvg(kind, C.seatCss(0))}</td><td><b>${name}</b><div style="opacity:.75;font-size:12px">${gives}</div></td><td><div class="cc">${RES_LIST.filter((r) => E.COST[kind][r]).map((r) => costChip(r, E.COST[kind][r])).join("")}</div></td><td style="font-size:12px;opacity:.75;white-space:nowrap">${extra}</td></tr>`;
  const hexPoly = (cx, cy, r, fill, extra) => { const p = Array.from({ length: 6 }, (_, i) => { const a = Math.PI / 3 * i + Math.PI / 6; return (cx + r * Math.cos(a)).toFixed(1) + "," + (cy + r * Math.sin(a)).toFixed(1); }).join(" "); return `<polygon points="${p}" fill="${fill}" stroke="rgba(255,255,255,.25)" stroke-width="1.5" ${extra || ""}/>`; };
  const cardRect = (x, y, col, anim) => `<g ${anim || ""}><rect x="${x}" y="${y}" width="22" height="30" rx="4" fill="${col}" stroke="#fff" stroke-opacity=".6"/><rect x="${x + 4}" y="${y + 5}" width="14" height="20" rx="2" fill="#fff" opacity=".18"/></g>`;
  const PAGES = {
    goal: () => `<p>Be the first to reach <b>${E.WIN} stars</b>, counted on your own turn. Outposts are worth 1 star, citadels 2, and the Skyroad and Storm Warden awards 2 each. A secret Crown relic adds 1.</p>
      <div class="am-steps"><div class="am-step"><b>1  ROLL</b>Throw the two dice. Pick them up and toss them, or just click.</div><div class="am-step"><b>2  COLLECT</b>Every isle showing that number pays one card to each outpost on it, two to a citadel.</div><div class="am-step"><b>3  BUILD AND TRADE</b>Spend cards on bridges, outposts, citadels and relics. Trade with the bank or the other players.</div><div class="am-step"><b>4  END TURN</b>Pass the dice to the next player.</div></div>
      <h4>SETUP</h4><p>Each player places two outposts and two bridges. Your second outpost pays one card for each isle it touches, so choose isles you will want.</p>`,
    costs: () => `<table class="am-cost">${costRow("road", "Bridge", "Extends your network. Needed to reach new corners.", "Up to " + E.LIMIT.road)}${costRow("settlement", "Outpost", "1 star. Pays 1 card on each touching isle.", "Up to " + E.LIMIT.settlement)}${costRow("city", "Citadel", "2 stars. Pays 2 cards. Upgrades one of your outposts.", "Up to " + E.LIMIT.city)}<tr><td class="pc">${svg("gem", 30)}</td><td><b>Relic</b><div style="opacity:.75;font-size:12px">A secret card with a power. Some hide a star.</div></td><td><div class="cc">${RES_LIST.filter((r) => E.COST.relic[r]).map((r) => costChip(r, E.COST.relic[r])).join("")}</div></td><td style="font-size:12px;opacity:.75">Drop a card on the relic stack</td></tr></table>
      <p style="font-size:13px;opacity:.85">Rules of placement: an outpost must touch one of your bridges and be at least one bridge away from every other outpost. A bridge must touch one of your bridges or outposts. A citadel replaces one of your own outposts.</p>`,
    ports: () => `<p>Without a port, the bank swaps <b>4 of one card for 1 of any other</b>. An outpost on a skyport dock does better.</p>
      <svg class="am-demo" viewBox="0 0 560 150" width="560" role="img" aria-label="Port rates: 4 to 1, 3 to 1, 2 to 1"><style>@keyframes amslide{0%,15%{transform:translateX(0);opacity:1}55%{transform:translateX(150px);opacity:1}60%,100%{transform:translateX(150px);opacity:0}}@keyframes amgive{0%,55%{opacity:0;transform:scale(.6)}70%,92%{opacity:1;transform:scale(1)}100%{opacity:0}}.s{animation:amslide 4.2s infinite}.g{animation:amgive 4.2s infinite;transform-origin:center;transform-box:fill-box}</style>
        ${[["BANK  4 : 1", "#b4c4d8", 4, 0], ["3 : 1  ANY GOOD", "#ffd36a", 3, 0], ["2 : 1  ONE GOOD", "#7fe0c8", 2, 0]].map((r, i) => `<g transform="translate(0,${i * 50})"><text x="10" y="18" fill="${r[1]}" font-size="12" font-weight="700" font-family="Segoe UI,sans-serif">${r[0]}</text>${Array.from({ length: r[2] }, (_, k) => `<g class="s" style="animation-delay:${k * 0.06}s">${cardRect(14 + k * 18, 22, r[1])}</g>`).join("")}<path d="M240 37h50" stroke="${r[1]}" stroke-width="3" marker-end="url(#amar)"/>${`<g class="g">${cardRect(330, 22, "#7fe0f5")}</g>`}<text x="365" y="42" fill="#cfe0f3" font-size="12" font-family="Segoe UI,sans-serif">1 card of your choice</text></g>`).join("")}
        <defs><marker id="amar" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0L10 5L0 10z" fill="#9fb8d0"/></marker></defs></svg>
      <p>Skyports sit on the edge of the board with a flag showing their rate. Build an outpost on a dock corner to use it. Drop a card on the bank, or open Trade, to swap.</p>`,
    storm: () => `<p>On a <b>7</b> nothing is collected. Hands of more than ${E.HAND_LIMIT} cards are halved, then the roller carries the <b>Storm Spirit</b> to a new isle. That isle stops paying until the spirit leaves. The roller may steal a card from a neighbour there, or pay a card to appease the spirit for a free relic.</p>
      <svg class="am-demo" viewBox="0 0 560 170" width="560" role="img" aria-label="The Storm Spirit moves from one isle to another and stops it paying"><style>@keyframes amhop{0%,12%{transform:translate(0,0)}40%,86%{transform:translate(220px,0)}100%{transform:translate(0,0)}}@keyframes amdim{0%,38%{opacity:0}48%,86%{opacity:.62}100%{opacity:0}}@keyframes amseven{0%,10%{transform:scale(1);opacity:1}18%{transform:scale(1.4)}26%,100%{transform:scale(1)}}.sp{animation:amhop 7s ease-in-out infinite}.dm{animation:amdim 7s infinite}.sv{animation:amseven 7s infinite;transform-origin:center;transform-box:fill-box}</style>
        ${hexPoly(150, 95, 62, "#3f8f58")}${hexPoly(370, 95, 62, "#b46a45")}<g class="dm">${hexPoly(370, 95, 62, "#1a2233")}<text x="370" y="148" text-anchor="middle" fill="#ff9a88" font-size="12" font-weight="700" font-family="Segoe UI,sans-serif">NO CARDS</text></g>
        <text x="370" y="104" text-anchor="middle" fill="#fff" font-size="26" font-weight="800" font-family="Georgia,serif">8</text><text x="150" y="104" text-anchor="middle" fill="#fff" font-size="26" font-weight="800" font-family="Georgia,serif">6</text>
        <g class="sv"><rect x="236" y="14" width="88" height="34" rx="10" fill="#ff7a6a"/><text x="280" y="38" text-anchor="middle" fill="#fff" font-size="20" font-weight="800" font-family="Georgia,serif">7 !</text></g>
        <g class="sp"><ellipse cx="150" cy="70" rx="26" ry="16" fill="#8aa0c8"/><ellipse cx="136" cy="62" rx="18" ry="12" fill="#a4b6da"/><ellipse cx="166" cy="64" rx="16" ry="11" fill="#9aaed4"/><circle cx="144" cy="68" r="2.4" fill="#223"/><circle cx="158" cy="68" r="2.4" fill="#223"/><path d="M142 80l-4 12M150 82v14M158 80l4 12" stroke="#cfe6ff" stroke-width="2.4" stroke-linecap="round"/></g></svg>
      <p>On your own turn you pick the spirit up and carry it to an isle, or click an isle. Put it on the isle where a rival earns the most.</p>`,
    relics: () => `<p>Relics are secret until played. You can play one relic per turn, but not on the turn you bought it.</p><div class="am-relics">${Object.keys(RELIC_META).map((k) => `<div class="am-relic"><img src="${RELIC_META[k].img}" alt=""><div><b>${esc(RELIC_META[k].name)}</b><span>${esc(RELIC_META[k].text)}</span></div></div>`).join("")}</div>`,
    awards: () => `<p>Two awards are worth <b>2 stars</b> each and can change hands.</p>
      <svg class="am-demo" viewBox="0 0 560 120" width="560" role="img" aria-label="A chain of five bridges earns the Skyroad award"><style>@keyframes amtag{0%,70%{opacity:0;transform:scale(.7)}80%,100%{opacity:1;transform:scale(1)}}.tg{animation:amtag 6s infinite;transform-origin:center;transform-box:fill-box}</style>
        ${Array.from({ length: 5 }, (_, i) => `<g><rect x="${28 + i * 100}" y="52" width="86" height="14" rx="5" fill="${C.seatCss(0)}" opacity=".2"><animate attributeName="opacity" values=".2;.2;1;1;.2" keyTimes="0;${(0.08 + i * 0.12).toFixed(2)};${(0.14 + i * 0.12).toFixed(2)};0.92;1" dur="6s" repeatCount="indefinite"/></rect><text x="${71 + i * 100}" y="44" text-anchor="middle" fill="#cfe0f3" font-size="12" font-family="Segoe UI,sans-serif">${i + 1}</text></g>`).join("")}
        <g class="tg"><rect x="190" y="84" width="180" height="28" rx="14" fill="#ffd36a"/><text x="280" y="103" text-anchor="middle" fill="#2a1d00" font-size="14" font-weight="800" font-family="Segoe UI,sans-serif">SKYROAD  +2 STARS</text></g></svg>
      <h4>SKYROAD</h4><p>Hold the longest unbroken chain of bridges, at least <b>5</b> long. An enemy outpost on a corner breaks your chain there. If a rival builds a longer one, the award moves.</p>
      <h4>STORM WARDEN</h4><p>Play at least <b>3</b> Storm-Ward relics. Whoever has played the most holds the award.</p>`,
    controls: () => `<div class="am-keys"><kbd>Drag</kbd><span>Pick a card from your fan and drop it on the bank, the relic stack, or another player. Pull a bridge, outpost or citadel from your tray onto a glowing spot.</span><kbd>Dice</kbd><span>Pick the dice up and throw them, or click or tap them once. Space also rolls.</span><kbd>Tap</kbd><span>Everything you can drag you can also tap: tap a tray piece, then a glowing spot.</span><kbd>Space</kbd><span>Roll, then end your turn.</span><kbd>H</kbd><span>Hint: suggests a good build.</span><kbd>Z</kbd><span>Take back your last build or trade.</span><kbd>R / T</kbd><span>Reset the view / look straight down.</span><kbd>[ ] Enter</kbd><span>Step through glowing spots and place with the keyboard.</span><kbd>Right-drag</kbd><span>Orbit the board. Scroll or pinch to zoom.</span><kbd>Esc</kbd><span>Pause.</span></div>`,
  };
  const TAB_LABEL = { goal: "THE GOAL", costs: "COSTS", ports: "PORTS", storm: "THE SEVEN", relics: "RELICS", awards: "AWARDS", controls: "CONTROLS" };
  shell.tutorial = function (from, tab) {
    from = from || (shell.phase === "paused" ? "pause" : "menu"); tab = tab || "goal";
    const w = open(`<h2 class="am-h">HOW TO PLAY</h2><div class="am-sub">Short, and you can come back any time.</div><div class="am-tabs" role="tablist">${Object.keys(PAGES).map((k) => `<button role="tab" data-t="${k}" class="${k === tab ? "sel" : ""}" aria-selected="${k === tab}">${TAB_LABEL[k]}</button>`).join("")}</div><div class="am-card"><div class="am-page" tabindex="0">${PAGES[tab]()}</div></div><div class="am-foot">${btn("BACK", { icon: "back", id: "back" })}</div>`, from === "pause");
    on(w, "[data-t]", (b) => shell.tutorial(from, b.dataset.t));
    on(w, '[data-id="back"]', () => (from === "pause" ? pauseScreen() : shell.menu()));
  };

  // ───────────────────────── settings ─────────────────────────
  shell.settings = function (from) {
    from = from === "pause" || from === "menu" ? from : (shell.phase === "paused" ? "pause" : "menu");
    const sl = (id, label, v, min, max, step, fmt) => `<div class="am-slider"><label for="am-${id}">${label}</label><input id="am-${id}" type="range" min="${min}" max="${max}" step="${step || 1}" value="${v}" data-s="${id}"><output>${fmt(v)}</output></div>`;
    const tg = (k, label, desc, v) => `<label class="am-tog"><input type="checkbox" data-k="${k}" ${v ? "checked" : ""}><span class="sw"></span><span>${label}${desc ? `<small>${desc}</small>` : ""}</span></label>`;
    const q = shell.quality || "med";
    const w = open(`<h2 class="am-h">SETTINGS</h2><div class="am-sub">${from === "pause" ? "Your game is paused and waiting." : "Saved on this device."}</div>
      <div class="am-grid two">
        <div class="am-set"><div class="am-card"><div class="am-sec">SOUND</div>${sl("music", "Music", Math.round(shell.musicVolume * 100), 0, 100, 1, (v) => v + "%")}${sl("sfx", "Effects", Math.round(shell.sfxVolume * 100), 0, 100, 1, (v) => v + "%")}</div>
          <div class="am-card"><div class="am-sec">GRAPHICS</div><div class="am-tiles" style="margin-bottom:8px">${[["low", "LOW", "Fast, no shadows"], ["med", "MEDIUM", "Balanced"], ["high", "HIGH", "Sharpest"]].map((o) => `<button class="am-tile${q === o[0] ? " sel" : ""}" data-q="${o[0]}"><span>${o[1]}</span><small>${o[2]}</small></button>`).join("")}</div>${tg("bloom", "Soft glow", "Gentle light bloom. Turn off on slow devices.", prefs.bloom !== false)}${tg("fx", "Weather and sparkles", "Drifting dust and small effects.", prefs.fx !== false)}</div></div>
        <div class="am-set"><div class="am-card"><div class="am-sec">ACCESSIBILITY</div>${tg("cb", "Colour-blind friendly colours", "Player colours that stay distinct for every kind of colour vision.", !!prefs.cb)}${tg("reduceMotion", "Reduce motion", "Fewer flights and flashes. Cards and dice simply appear.", rmOn())}</div>
          <div class="am-card"><div class="am-sec">PLAY</div>${tg("hints", "Show where I can build", "", prefs.hints !== false)}${tg("confirm", "Confirm before placing with the mouse", "", !!prefs.confirm)}${tg("fast", "Fast computer turns", "", !!prefs.fast)}${sl("camSens", "Camera speed", Math.round((prefs.camSens || 1) * 100), 40, 220, 5, (v) => (v / 100).toFixed(1) + "x")}</div></div>
      </div>
      <div class="am-foot">${btn("BACK", { icon: "back", id: "back" })}${btn("CONTROLS", { icon: "book", id: "ctl" })}</div>`, from === "pause");
    w.querySelectorAll("input[data-s]").forEach((inp) => { inp.oninput = () => { const v = +inp.value; inp.nextElementSibling.textContent = inp.dataset.s === "camSens" ? (v / 100).toFixed(1) + "x" : v + "%";
      if (inp.dataset.s === "music") { shell.musicVolume = v / 100; try { C.setMusicVolume(v / 100); } catch (e) {} shell._persist(); }
      else if (inp.dataset.s === "sfx") { shell.sfxVolume = v / 100; window.FFG.sfxVolume = v / 100; shell._persist(); }
      else if (inp.dataset.s === "camSens") { prefs.camSens = v / 100; savePrefs(); C.onPref("camSens"); } }; });
    w.querySelectorAll("input[data-k]").forEach((inp) => { inp.onchange = () => { const k = inp.dataset.k; prefs[k] = inp.checked; savePrefs(); C.onPref(k); sync(); }; });
    on(w, "[data-q]", (b) => { shell.quality = b.dataset.q; try { if (window.FFG.applyQuality) window.FFG.applyQuality(shell.quality); } catch (e) {} shell._persist(); shell.settings(from); });
    on(w, '[data-id="ctl"]', () => shell.tutorial(from === "pause" ? "pause" : "menu", "controls"));
    on(w, '[data-id="back"]', () => (from === "pause" ? pauseScreen() : shell.menu()));
  };

  // ───────────────────────── pause ─────────────────────────
  function pauseScreen() {
    shell.phase = "paused";
    const w = open(`<h2 class="am-h" style="font-size:clamp(30px,6vh,46px)">PAUSED</h2><div class="am-sub">Round ${C.round()}. The game waits for you.</div><div class="am-menu">${btn("RESUME", { pri: 1, icon: "play", id: "res" })}${btn("HOW TO PLAY", { icon: "book", id: "how" })}${btn("ACHIEVEMENTS", { icon: "cup", id: "ach" })}${btn("SETTINGS", { icon: "gear", id: "set" })}${btn("RESTART", { icon: "redo", id: "rst", cls: "warn" })}${btn("QUIT TO TITLE", { icon: "door", id: "quit", cls: "warn" })}</div>`, true);
    on(w, '[data-id="res"]', () => shell.resume());
    on(w, '[data-id="how"]', () => shell.tutorial("pause"));
    on(w, '[data-id="ach"]', () => ach.openPanel());
    on(w, '[data-id="set"]', () => shell.settings("pause"));
    on(w, '[data-id="rst"]', () => confirm("Restart this game?", "You will lose the game in progress and start a new one with the same players and difficulty.", "RESTART", () => { shell.resume(); C.restart(); }));
    on(w, '[data-id="quit"]', () => confirm("Quit to the title?", "The game in progress is saved, so you can pick it up with Continue.", "QUIT", () => { shell.resume(); C.quit(); }));
    setTimeout(() => { const p = w.querySelector('[data-id="res"]'); if (p && shell.phase === "paused") try { p.focus({ preventScroll: true }); } catch (e) {} }, 40);
  }
  function confirm(title, text, yes, fn) {
    const w = open(`<div class="am-card am-confirm"><h2 class="am-h" style="font-size:26px">${esc(title)}</h2><p>${esc(text)}</p><div class="am-row">${btn("KEEP PLAYING", { icon: "back", id: "no", pri: 1 })}${btn(yes, { id: "yes", cls: "warn" })}</div></div>`, true);
    on(w, '[data-id="no"]', pauseScreen); on(w, '[data-id="yes"]', fn);
    setTimeout(() => { try { w.querySelector('[data-id="no"]').focus({ preventScroll: true }); } catch (e) {} }, 40);
  }
  shell.pause = function () {
    if (shell.phase !== "playing") return;
    pauseScreen(); if (shell.o.onPause) shell.o.onPause();
  };
  shell.resume = function () { if (shell.phase !== "paused") return; shell.phase = "playing"; shell.hide(); if (shell.o.onResume) shell.o.onResume(); };
}

/** Victory / result screen: a podium with the breakdown and a confetti burst. Resolves with the id of the pressed button. */
export function showPodium(host, o, C) {
  const { esc } = C.UI;
  return new Promise((resolve) => {
    const order = o.standings.slice().sort((a, b) => b.stars - a.stars || (b.win ? 1 : 0) - (a.win ? 1 : 0)).slice(0, 5);
    const arrange = order.length >= 3 ? [order[1], order[0], order[2], ...order.slice(3)] : order.length === 2 ? [order[1], order[0]] : order;   // 2nd, 1st, 3rd, 4th...
    const maxS = Math.max(1, ...order.map((x) => x.stars));
    const el = document.createElement("div"); el.className = "pd " + (o.kind === "win" ? "win" : "loss");
    el.innerHTML = `<canvas aria-hidden="true"></canvas><div class="pd-in"><h2>${o.title}</h2><p class="sub">${esc(o.text || "")}</p>
      <div class="pd-pod">${arrange.map((x) => { const rank = order.indexOf(x), h = Math.round(34 + 66 * (x.stars / maxS)); return `<div class="pd-col${x.win ? " w" : ""}"><div class="pd-av" style="background:${x.color};animation-delay:${rank * 0.2}s">${esc((x.name || "?").charAt(0).toUpperCase())}</div><div class="pd-nm" style="color:${x.color}">${esc(x.name)}</div><div class="pd-blk" style="height:${h}%;animation-delay:${0.15 + rank * 0.18}s">${x.stars}</div></div>`; }).join("")}</div>
      <table class="pd-tbl"><tr>${o.head.map((h) => `<th>${esc(h)}</th>`).join("")}</tr>${o.rows.map((r) => `<tr class="${r.win ? "win" : ""}">${r.cells.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>
      <div class="pd-notes">${o.notes.map(esc).join("<br>")}</div><div class="pd-act">${o.buttons.map((b) => `<button class="am-btn${b.primary ? " pri" : ""}" data-id="${b.id}">${esc(b.label)}</button>`).join("")}</div></div>`;
    host.appendChild(el);
    let raf = 0;
    if (o.kind === "win" && !C.reduceMotion()) {
      const cv = el.querySelector("canvas"), g = cv.getContext("2d"), cols = ["#ffd45a", "#ff6b6b", "#5fb4ff", "#62e39b", "#c78bff", "#ffffff"];
      const fit = () => { cv.width = el.clientWidth; cv.height = el.clientHeight; }; fit();
      const parts = Array.from({ length: 150 }, () => ({ x: cv.width * (0.2 + Math.random() * 0.6), y: -20 - Math.random() * cv.height * 0.6, vx: (Math.random() - 0.5) * 2.4, vy: 1.6 + Math.random() * 3.2, r: 4 + Math.random() * 5, a: Math.random() * 6, va: (Math.random() - 0.5) * 0.3, c: cols[(Math.random() * cols.length) | 0] }));
      const t0 = performance.now();
      const loop = () => { const t = performance.now() - t0; g.clearRect(0, 0, cv.width, cv.height); for (const p of parts) { p.x += p.vx + Math.sin(p.a) * 0.6; p.y += p.vy; p.a += p.va; if (p.y > cv.height + 20 && t < 5000) { p.y = -20; p.x = Math.random() * cv.width; } g.save(); g.translate(p.x, p.y); g.rotate(p.a); g.fillStyle = p.c; g.globalAlpha = Math.max(0, 1 - Math.max(0, t - 6500) / 1500); g.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2); g.restore(); } if (t < 8000 && el.isConnected) raf = requestAnimationFrame(loop); else g.clearRect(0, 0, cv.width, cv.height); };
      raf = requestAnimationFrame(loop);
    }
    el.querySelectorAll("[data-id]").forEach((b) => { b.onclick = () => { cancelAnimationFrame(raf); el.remove(); resolve(b.dataset.id); }; });
    const first = el.querySelector(".pri") || el.querySelector("[data-id]"); if (first) try { first.focus({ preventScroll: true }); } catch (e) {}
  });
}
