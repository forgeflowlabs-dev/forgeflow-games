/**
 * FFG runtime - 3d/tcp_ui.js (ES module)
 * All DOM for Two Card Poker: title menu, mode / difficulty pickers, HUD (bankroll, status), action bar, bet panel, rules + tutorial,
 * hand-rank cheat sheet with live odds and a hand checker, statistics, settings, hot-seat privacy shield, toasts and banners.
 * Keyboard (arrows / Enter / Esc / hot keys), gamepad (d-pad + A / B) and touch (44px+ targets) are handled here.
 * Pure DOM + inline SVG; no external files.
 */
const T = () => window.FFG.sim.TCP;
const ICON = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', cards: '<rect x="4" y="5" width="12" height="16" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/>', duel: '<path d="M4 20 14 10"/><path d="M20 20 10 10"/><path d="m14 10 4-6 2 2-6 4zM10 10 6 4 4 6l6 4z"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14c3 0 5 2 5 5"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18-3-3-3-15 0-18z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/><path d="M9 7h6"/>', list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>', trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-8"/>', gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>', back: '<path d="m15 18-6-6 6-6"/>', home: '<path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', check: '<path d="M20 6 9 17l-5-5"/>', x: '<path d="M18 6 6 18M6 6l12 12"/>',
};
const ic = (n, s) => '<svg class="tcp-ic" viewBox="0 0 24 24" width="' + (s || 20) + '" height="' + (s || 20) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[n] || "") + "</svg>";
const SUIT_GLYPH = ["♠", "♥", "♦", "♣"];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (n) => Math.round(n).toLocaleString("en-US");

const CSS = `
.tcp::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 52%,rgba(0,0,0,0) 52%,rgba(0,0,0,.5) 100%)}
.tcp{position:absolute;inset:0;pointer-events:none;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#f1ecde;-webkit-tap-highlight-color:transparent;user-select:none}
.tcp *{box-sizing:border-box}
.tcp button{font:inherit;color:inherit;cursor:pointer;pointer-events:auto}
.tcp-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4}
.tcp-lab{position:absolute;left:0;top:0;white-space:nowrap;font:700 13px/1.1 'Segoe UI',system-ui,sans-serif;color:#fff3cf;text-shadow:0 2px 6px #000,0 0 3px #000;text-align:center;transition:opacity .2s;will-change:transform}
.tcp-lab.amt{background:rgba(10,12,18,.72);border:1px solid rgba(242,210,124,.55);padding:3px 9px;border-radius:12px;color:#f2d27c;font-size:13px}
.tcp-lab.hand{background:linear-gradient(#f7e2a0,#cf9d36);color:#2a1a02;padding:5px 12px;border-radius:14px;font-size:14px;text-shadow:none;box-shadow:0 4px 14px rgba(0,0,0,.5)}
.tcp-lab.hand.opp{background:linear-gradient(#e9eef8,#aab6cf);color:#10182a}
.tcp-lab.name{font-size:12px;letter-spacing:.14em;text-transform:uppercase;opacity:.85}
.tcp-lab.win{color:#8dffb0;font-size:22px;text-shadow:0 0 14px rgba(70,255,140,.6),0 2px 6px #000}
.tcp-lab.lose{color:#ff9a8a;font-size:20px}
.tcp-lab.big{font-size:18px}
.tcp-hud{position:absolute;left:0;right:0;top:0;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:max(8px,env(safe-area-inset-top)) 10px 0;z-index:6}
.tcp-bank{display:flex;align-items:center;gap:10px;background:rgba(10,12,18,.72);border:1px solid rgba(242,210,124,.4);border-radius:14px;padding:6px 14px 6px 8px;backdrop-filter:blur(6px);pointer-events:auto}
.tcp-bank .coin{width:30px;height:30px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff2b8,#d8a93a 55%,#8a6212);box-shadow:inset 0 0 0 3px rgba(255,255,255,.18),0 2px 6px #000;display:grid;place-items:center;font:800 13px Georgia,serif;color:#3a2600}
.tcp-bank .n{font:800 22px/1 Georgia,serif;color:#f6e3a1;min-width:2ch}
.tcp-bank .l{font-size:10px;letter-spacing:.14em;opacity:.7;text-transform:uppercase;line-height:1.2}
.tcp-bank .d{font:700 14px Georgia,serif;margin-left:2px;transition:opacity .4s}
.tcp-bank .d.up{color:#8dffb0}.tcp-bank .d.down{color:#ff9a8a}
.tcp-tag{font-size:11px;letter-spacing:.1em;opacity:.8;text-transform:uppercase;text-align:center;margin-top:5px;text-shadow:0 1px 4px #000}
.tcp-hudr{display:flex;gap:8px;align-items:center}
.tcp-ib{width:44px;height:44px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(10,12,18,.72);display:grid;place-items:center;backdrop-filter:blur(6px)}
.tcp-ib:hover{border-color:#f2d27c}.tcp-ib:active{transform:scale(.95)}
.tcp-status{position:absolute;left:50%;top:max(62px,calc(env(safe-area-inset-top) + 56px));transform:translateX(-50%);max-width:min(92vw,640px);text-align:center;font:700 clamp(14px,2.4vw,19px)/1.25 'Segoe UI',sans-serif;text-shadow:0 2px 8px #000,0 0 3px #000;z-index:5;padding:0 8px;pointer-events:none}
@media (max-width:700px){.tcp-status{top:92px}}
@media (max-width:480px){.tcp .tcp-bet{padding:8px 8px 10px}.tcp .tcp-brow{gap:5px}.tcp .tcp-brow .lab{width:50px;font-size:11px}.tcp .tcp-brow .lab small{display:none}.tcp .tcp-brow .val{min-width:44px;font-size:17px;padding:4px}.tcp .tcp-brow .grow{flex-wrap:nowrap;gap:4px}.tcp .tcp-chipb{width:36px;height:36px;font-size:11px;border-width:2px}.tcp .tcp-brow .tcp-small{padding:6px 7px;font-size:11px;min-width:0}}
.tcp-status small{display:block;font:500 12px/1.3 'Segoe UI',sans-serif;opacity:.8;margin-top:2px}
.tcp-act{position:absolute;left:0;right:0;bottom:calc(8px + env(safe-area-inset-bottom));display:flex;justify-content:center;align-items:stretch;gap:8px;flex-wrap:wrap;padding:0 8px 0 8px;z-index:7;pointer-events:none}
@media (max-width:760px),(pointer:coarse){.tcp-act{bottom:calc(58px + env(safe-area-inset-bottom))}}
.tcp-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:52px;min-width:104px;padding:8px 18px;border-radius:14px;border:1.5px solid rgba(255,255,255,.2);background:linear-gradient(rgba(34,40,56,.92),rgba(16,19,30,.92));color:#f3efe3;font:800 15px/1.1 'Segoe UI',sans-serif;letter-spacing:.05em;text-transform:uppercase;box-shadow:0 6px 18px rgba(0,0,0,.45);transition:transform .08s,border-color .15s,background .15s}
.tcp-btn small{font:600 11px/1 'Segoe UI',sans-serif;letter-spacing:.04em;opacity:.78;text-transform:none}
.tcp-btn:hover,.tcp-btn.focus{border-color:#f2d27c;transform:translateY(-1px)}
.tcp-btn:active{transform:scale(.96)}
.tcp-btn.pri{background:linear-gradient(#f4d98a,#c8962c);color:#251700;border-color:#f8e3a0;box-shadow:0 6px 22px rgba(216,170,60,.4)}
.tcp-btn.go{background:linear-gradient(#7bf0a6,#23a65a);color:#032212;border-color:#a6ffc6}
.tcp-btn.danger{background:linear-gradient(#ff9a8a,#c4402f);color:#2a0600;border-color:#ffc0b4}
.tcp-btn:disabled{opacity:.4;pointer-events:none}
.tcp-btn:focus-visible,.tcp-chipb:focus-visible,.tcp-m button:focus-visible{outline:3px solid #fff;outline-offset:2px}
.tcp-bet{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(8px + env(safe-area-inset-bottom));width:min(560px,96vw);background:rgba(10,12,18,.84);border:1px solid rgba(242,210,124,.45);border-radius:18px;padding:10px 12px 12px;backdrop-filter:blur(8px);z-index:7;pointer-events:auto}
@media (max-width:760px),(pointer:coarse){.tcp-bet{bottom:calc(56px + env(safe-area-inset-bottom))}}
.tcp-bet h4{margin:0 0 6px;font:800 12px 'Segoe UI';letter-spacing:.16em;text-transform:uppercase;opacity:.75;display:flex;justify-content:space-between;align-items:center}
.tcp-brow{display:flex;align-items:center;gap:8px;margin:5px 0}
.tcp-brow .lab{width:76px;font:800 12px 'Segoe UI';letter-spacing:.1em;text-transform:uppercase;line-height:1.2}
.tcp-brow .lab small{display:block;font-weight:500;letter-spacing:0;opacity:.65;text-transform:none}
.tcp-brow .val{min-width:58px;text-align:center;font:800 20px Georgia,serif;color:#f6e3a1;border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:5px 6px;background:rgba(0,0,0,.35)}
.tcp-chipb{width:46px;height:46px;border-radius:50%;border:3px dashed rgba(255,255,255,.7);display:grid;place-items:center;font:800 13px Georgia,serif;box-shadow:0 3px 8px rgba(0,0,0,.6),inset 0 0 0 3px rgba(0,0,0,.18);transition:transform .08s}
.tcp-chipb:active{transform:scale(.92)}.tcp-chipb:hover{transform:translateY(-2px)}
.tcp-chipb[data-v="1"]{background:#ece7da;color:#222;border-color:#8c8574}.tcp-chipb[data-v="5"]{background:#c63a33}.tcp-chipb[data-v="25"]{background:#2a9a5c}.tcp-chipb[data-v="100"]{background:#1e1f26;color:#f1d98b}.tcp-chipb[data-v="500"]{background:#6c3fa5}
.tcp-chipb:disabled{opacity:.35;pointer-events:none}
.tcp-small{height:38px;padding:0 12px;border-radius:10px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.07);font:700 12px 'Segoe UI';letter-spacing:.06em;text-transform:uppercase}
.tcp-small:hover{border-color:#f2d27c}
.tcp-brow .grow{flex:1;display:flex;gap:6px;flex-wrap:wrap}
.tcp-adv{position:absolute;right:10px;top:max(112px,calc(env(safe-area-inset-top) + 106px));z-index:6;max-width:200px;font:600 12px/1.35 'Segoe UI';background:rgba(10,12,18,.8);border:1px solid rgba(141,255,176,.4);border-radius:12px;padding:8px 10px;pointer-events:none}
.tcp-adv b{color:#8dffb0}.tcp-adv.fold b{color:#ffb4a6}
@media (max-width:760px){.tcp-adv{top:auto;bottom:calc(128px + env(safe-area-inset-bottom));right:8px;max-width:150px;font-size:11px}}
/* menus */
.tcp-m{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;overflow-y:auto;overflow-x:hidden;padding:max(14px,2.5vh) 12px 80px;text-align:center;z-index:20;pointer-events:auto;background:radial-gradient(ellipse at 50% 35%,rgba(6,8,14,.35),rgba(4,5,10,.82) 70%)}
.tcp-m.solid{background:radial-gradient(ellipse at 50% 30%,rgba(18,24,38,.94),rgba(4,5,10,.97))}
.tcp-m .sp{flex:1 1 0;min-height:4px}
.tcp-logo{font:900 clamp(38px,8vw,88px)/.98 Georgia,'Times New Roman',serif;letter-spacing:.06em;background:linear-gradient(180deg,#fff3cf 0%,#f2c869 50%,#b97c22 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 22px rgba(0,0,0,.8));margin-top:max(2vh,6px)}
.tcp-logo small{display:block;font-size:.3em;letter-spacing:.5em;margin-top:.2em;padding-left:.5em}
.tcp-tagline{font-size:clamp(13px,2vw,17px);letter-spacing:.14em;opacity:.9;margin-top:10px;text-transform:uppercase;text-shadow:0 2px 10px #000}
.tcp-h{font:800 clamp(24px,4vw,34px)/1.1 Georgia,serif;letter-spacing:.08em;color:#f2d27c;text-shadow:0 3px 18px rgba(0,0,0,.7);margin:2px 0 6px}
.tcp-list{display:flex;flex-direction:column;gap:9px;width:min(380px,92vw);margin-top:20px}
.tcp-mb{display:flex;align-items:center;justify-content:center;gap:10px;min-height:50px;padding:10px 18px;border-radius:13px;border:1px solid rgba(255,255,255,.18);background:rgba(15,21,32,.8);color:#eef1f8;font:800 15px/1 'Segoe UI',sans-serif;letter-spacing:.07em;text-transform:uppercase;transition:transform .1s,border-color .15s,background .15s}
.tcp-mb small{display:block;font:500 11px/1.2 'Segoe UI';letter-spacing:.02em;text-transform:none;opacity:.7;margin-top:3px}
.tcp-mb:hover,.tcp-mb.focus{background:rgba(34,46,70,.92);border-color:#f2d27c;transform:translateY(-1px)}
.tcp-mb:active{transform:scale(.97)}
.tcp-mb.pri{background:linear-gradient(#f4d98a,#c8962c);color:#251700;border-color:#f8e3a0;box-shadow:0 6px 24px rgba(216,170,60,.38);min-height:58px;font-size:17px}
.tcp-mb.net{background:linear-gradient(#a8e3ff,#4fb6e0);color:#06202c;border-color:#8fd6f5}
.tcp-mb .tx{text-align:left}
.tcp-foot{font-size:12px;opacity:.72;margin-top:16px;max-width:520px;line-height:1.5}
.tcp-foot b{color:#f2d27c}
.tcp-wrap{width:min(900px,100%);display:flex;flex-direction:column;gap:12px;margin:8px auto 0}
.tcp-sec{background:rgba(11,16,26,.78);border:1px solid rgba(255,255,255,.11);border-radius:14px;padding:13px 14px;text-align:left}
.tcp-sec>.l{font-size:11px;letter-spacing:.2em;opacity:.65;text-transform:uppercase;margin-bottom:9px}
.tcp-sec p{margin:0 0 8px;font-size:14px;line-height:1.55}
.tcp-sec p:last-child{margin-bottom:0}
.tcp-sec li{font-size:14px;line-height:1.55}
.tcp-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}
.tcp-card{display:flex;flex-direction:column;gap:3px;align-items:flex-start;text-align:left;padding:11px 13px;min-height:70px;border-radius:12px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e8eef9;transition:background .12s,border-color .12s}
.tcp-card:hover,.tcp-card.focus{background:rgba(255,255,255,.11);border-color:#f2d27c}
.tcp-card.on{border-color:#f2d27c;background:rgba(242,210,124,.16)}
.tcp-card .t{font-weight:800;font-size:15px;letter-spacing:.04em}.tcp-card .d{font-size:12px;opacity:.7;line-height:1.35}
.tcp-bar{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:6px;width:min(900px,100%);padding:8px 0}
.tcp-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.07)}
.tcp-row:last-child{border:0}.tcp-row .n{font-size:14px;font-weight:600}.tcp-row .d{font-size:12px;opacity:.6;margin-top:2px}
.tcp-row input[type=range]{width:min(220px,46vw);accent-color:#f2d27c;height:30px}
.tcp-tg{position:relative;width:54px;height:30px;border-radius:15px;border:1.5px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);padding:0;flex:none}
.tcp-tg::after{content:"";position:absolute;top:3px;left:3px;width:21px;height:21px;border-radius:50%;background:#cfd6e4;transition:left .15s}
.tcp-tg.on{background:rgba(242,210,124,.35);border-color:#f2d27c}.tcp-tg.on::after{left:27px;background:#f2d27c}
.tcp-seg{display:flex;gap:6px;flex-wrap:wrap}.tcp-seg button{min-height:40px;padding:6px 14px;border-radius:10px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);font:700 13px 'Segoe UI'}.tcp-seg button.on{border-color:#f2d27c;background:rgba(242,210,124,.2)}
table.tcp-t{width:100%;border-collapse:collapse;font-size:13px}.tcp-t th{font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.6;text-align:left;padding:4px 6px}.tcp-t td{padding:6px;border-top:1px solid rgba(255,255,255,.08)}.tcp-t td.r,.tcp-t th.r{text-align:right}
.mc{display:inline-flex;align-items:center;justify-content:center;gap:1px;min-width:34px;height:44px;margin:0 2px;border-radius:5px;background:#fbf7ea;color:#15171c;font:800 16px Georgia,serif;box-shadow:0 1px 3px rgba(0,0,0,.5);vertical-align:middle;flex-direction:column;line-height:1}
.mc i{font-style:normal;font-size:15px}.mc.s1,.mc.s2{color:#c4252f}.q .mc.s2{color:#1b63c9}.q .mc.s3{color:#1d8a46}
.tcp-hc{display:flex;gap:8px;flex-wrap:wrap;align-items:center}.tcp-hc select{height:42px;border-radius:9px;background:#10151f;color:#f1ecde;border:1px solid rgba(255,255,255,.25);font:600 14px 'Segoe UI';padding:0 6px}
.tcp-res{margin-top:8px;padding:9px 12px;border-radius:10px;background:rgba(242,210,124,.12);border:1px solid rgba(242,210,124,.4);font-size:14px;line-height:1.5}
.tcp-toast{position:absolute;left:50%;top:18%;transform:translate(-50%,-10px);background:rgba(10,12,18,.92);border:1px solid #f2d27c;border-radius:14px;padding:10px 18px;font:700 15px 'Segoe UI';z-index:30;opacity:0;transition:opacity .3s,transform .3s;pointer-events:none;text-align:center;max-width:90vw}
.tcp-toast.on{opacity:1;transform:translate(-50%,0)}
.tcp-banner{position:absolute;left:50%;top:38%;transform:translate(-50%,-50%) scale(.8);font:900 clamp(30px,6vw,64px)/1 Georgia,serif;letter-spacing:.06em;color:#f6e3a1;text-shadow:0 0 30px rgba(246,200,90,.7),0 4px 12px #000;opacity:0;transition:opacity .25s,transform .35s;pointer-events:none;z-index:9;text-align:center;white-space:nowrap}
.tcp-banner.on{opacity:1;transform:translate(-50%,-50%) scale(1)}.tcp-banner.lose{color:#ffb4a6;text-shadow:0 0 24px rgba(255,90,70,.45),0 4px 12px #000}.tcp-banner small{display:block;font:700 clamp(14px,2.4vw,22px) 'Segoe UI';letter-spacing:.08em;margin-top:8px;color:#fff}
.tcp-shield{position:absolute;inset:0;background:radial-gradient(circle at 50% 40%,#1b2540,#07080d);z-index:25;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;text-align:center;pointer-events:auto}
.tcp-shield h2{font:900 clamp(26px,5vw,44px) Georgia,serif;color:#f2d27c;margin:0}
.tcp-shield p{opacity:.8;max-width:420px;margin:0 12px}
.tcp-pause{position:absolute;inset:0;z-index:22}
.tcp-slide{background:rgba(11,16,26,.82);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:16px;text-align:left}
.tcp-slide h3{margin:0 0 8px;font:800 20px Georgia,serif;color:#f2d27c}.tcp-slide p{font-size:14px;line-height:1.6;margin:0 0 8px}
.tcp-dots{display:flex;gap:6px;justify-content:center;margin:6px 0}.tcp-dots i{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.25)}.tcp-dots i.on{background:#f2d27c}
.tcp-sel{box-shadow:0 0 0 3px #f2d27c}
.tcp-lobby{display:flex;flex-direction:column;gap:6px}
@media(max-width:640px){.tcp-sec{padding:10px}.tcp-cards{grid-template-columns:1fr 1fr;gap:6px}.tcp-card{min-height:60px;padding:8px 10px}.tcp-btn{min-width:84px;padding:8px 12px;font-size:13px}.tcp-mb{font-size:14px}.tcp-brow .lab{width:62px}}
@media(max-height:480px){.tcp-logo{font-size:44px}.tcp-list{flex-direction:row;flex-wrap:wrap;justify-content:center;width:min(820px,96vw);margin-top:8px}.tcp-list .tcp-mb{flex:1 1 240px;min-height:44px}.tcp-foot{display:none}.tcp-act{bottom:4px}.tcp-btn{min-height:44px}}
`;

export function createUI({ parent, prefs, save, hooks }) {
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement("div"); root.className = "tcp"; parent.appendChild(root);
  const layers = { hud: el("div", "tcp-hudwrap"), menu: null };
  root.appendChild(layers.hud);
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const q4 = () => (prefs.fourColor ? " q" : "");
  const miniCard = (id) => { const T_ = T(), r = T_.rankOf(id), s = T_.suitOf(id); return '<span class="mc s' + s + '">' + ({ 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" }[r] || r) + "<i>" + SUIT_GLYPH[s] + "</i></span>"; };
  const miniHand = (a, b) => '<span class="' + q4() + '">' + miniCard(a) + miniCard(b) + "</span>";

  // ---------- HUD ----------
  const hud = el("div", "tcp-hud", '<div><div class="tcp-bank"><div class="coin">$</div><div><div class="n" data-bal>0</div><div class="l">play chips</div></div><div class="d" data-delta></div></div><div class="tcp-tag" data-tag>Play chips only - no real money</div></div><div class="tcp-hudr"><button class="tcp-ib" data-act="rules" aria-label="How to play" title="How to play (H)">?</button><button class="tcp-ib" data-act="cheat" aria-label="Hand rankings" title="Hand rankings (R)">' + ic("list") + '</button><button class="tcp-ib" data-act="pause" aria-label="Menu" title="Menu (Esc)">' + ic("menu") + "</button></div>");
  const status = el("div", "tcp-status"), actions = el("div", "tcp-act"), bet = el("div", "tcp-bet"), adv = el("div", "tcp-adv"), banner = el("div", "tcp-banner"), toast = el("div", "tcp-toast");
  bet.style.display = "none"; adv.style.display = "none"; hud.style.display = "none"; status.style.display = "none";
  root.append(hud, status, actions, bet, adv, banner, toast);
  const balEl = hud.querySelector("[data-bal]"), deltaEl = hud.querySelector("[data-delta]");
  let shownBal = null, balAnim = null;
  function setBalance(n, delta) {
    if (shownBal == null) { shownBal = n; balEl.textContent = fmt(n); }
    cancelAnimationFrame(balAnim); const from = shownBal, t0 = performance.now(), dur = prefs.reducedMotion ? 1 : 700;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); shownBal = from + (n - from) * (1 - Math.pow(1 - k, 3)); balEl.textContent = fmt(shownBal); if (k < 1) balAnim = requestAnimationFrame(step); else { shownBal = n; balEl.textContent = fmt(n); } }; balAnim = requestAnimationFrame(step);
    if (delta) { deltaEl.textContent = (delta > 0 ? "+" : "") + fmt(delta); deltaEl.className = "d " + (delta > 0 ? "up" : "down"); deltaEl.style.opacity = 1; clearTimeout(setBalance._t); setBalance._t = setTimeout(() => { deltaEl.style.opacity = 0; }, 2600); }
  }
  const setTag = (t) => { hud.querySelector("[data-tag]").textContent = t; };
  function setStatus(t, sub) { status.style.display = t ? "" : "none"; status.innerHTML = esc(t || "") + (sub ? "<small>" + esc(sub) + "</small>" : ""); }
  function showHud(on) { hud.style.display = on ? "" : "none"; if (!on) { status.style.display = "none"; actions.innerHTML = ""; bet.style.display = "none"; adv.style.display = "none"; } }
  function showBanner(text, kind, sub) { banner.className = "tcp-banner" + (kind === "lose" ? " lose" : ""); banner.innerHTML = esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : ""); void banner.offsetWidth; banner.classList.add("on"); clearTimeout(showBanner._t); showBanner._t = setTimeout(() => banner.classList.remove("on"), 2300); }
  function showToast(t, ms) { toast.textContent = t; toast.classList.add("on"); clearTimeout(showToast._t); showToast._t = setTimeout(() => toast.classList.remove("on"), ms || 2600); }
  function setAdvisor(html, fold) { adv.style.display = html ? "" : "none"; adv.className = "tcp-adv" + (fold ? " fold" : ""); adv.innerHTML = html || ""; }

  // action buttons: [{id,label,sub,kind,key}]
  let actHandler = null, actKeys = {};
  function setActions(list, handler) {
    actions.innerHTML = ""; actKeys = {}; actHandler = handler || null;
    (list || []).forEach((a) => { const b = el("button", "tcp-btn " + (a.kind || ""), esc(a.label) + (a.sub ? "<small>" + esc(a.sub) + "</small>" : "")); b.dataset.act = "a:" + a.id; b.disabled = !!a.disabled; if (a.title) b.title = a.title; actions.appendChild(b); if (a.key) actKeys[a.key.toLowerCase()] = a.id; });
    focusFirst(actions);
  }
  // bet panel: rows [{id,label,sub,value,min,max,step}] chips
  function showBetPanel(o) {
    bet.style.display = ""; const chips = [1, 5, 25, 100, 500];
    const rows = o.rows.map((r) => '<div class="tcp-brow" data-row="' + r.id + '"><div class="lab">' + esc(r.label) + (r.sub ? "<small>" + esc(r.sub) + "</small>" : "") + '</div><div class="val" data-val="' + r.id + '">0</div><div class="grow">' + chips.map((c) => '<button class="tcp-chipb" data-v="' + c + '" data-act="chip:' + r.id + ":" + c + '" aria-label="Add ' + c + " to " + esc(r.label) + '">' + c + "</button>").join("") + '</div><button class="tcp-small" data-act="clr:' + r.id + '">Clear</button></div>').join("");
    bet.innerHTML = "<h4><span>" + esc(o.title || "Place your bet") + "</span><span>Table " + o.min + " - " + fmt(o.max) + "</span></h4>" + rows + '<div class="tcp-brow" style="justify-content:space-between;margin-top:8px"><button class="tcp-small" data-act="rebet">Repeat last bet</button><button class="tcp-btn pri" data-act="deal" style="min-height:48px">' + esc(o.dealLabel || "Deal") + "</button></div>";
    betHandler = o; refreshBet();
  }
  let betHandler = null;
  function refreshBet() { if (!betHandler) return; const o = betHandler; o.rows.forEach((r) => { const v = bet.querySelector('[data-val="' + r.id + '"]'); if (v) v.textContent = fmt(o.values[r.id] || 0); }); const ok = o.valid ? o.valid(o.values) : true; const d = bet.querySelector('[data-act="deal"]'); if (d) d.disabled = !ok; bet.querySelectorAll(".tcp-chipb").forEach((b) => { const [, row, v] = b.dataset.act.split(":"); b.disabled = !o.canAdd(row, +v); }); }
  function hideBetPanel() { bet.style.display = "none"; betHandler = null; }

  // ---------- generic modal / menu layer ----------
  let menuEl = null, menuStack = [];
  function openLayer(html, o) { closeLayer(true); menuEl = el("div", "tcp-m" + (o && o.solid ? " solid" : ""), html); root.appendChild(menuEl); menuEl.scrollTop = 0; focusFirst(menuEl); return menuEl; }
  function closeLayer(silent) { if (menuEl) { menuEl.remove(); menuEl = null; } }
  const layerOpen = () => !!menuEl;
  function focusFirst(c) { setTimeout(() => { const b = c && c.querySelector("button:not([disabled])"); if (b && !(document.activeElement && c.contains(document.activeElement))) { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } } }, 30); }

  // ---------- title menu ----------
  function menuMain(o) {
    const s = save();
    openLayer('<div class="sp"></div><div class="tcp-logo">TWO CARD<small>POKER</small></div><div class="tcp-tagline">Two cards. One decision.</div>'
      + '<div class="tcp-list">'
      + '<button class="tcp-mb pri" data-act="mode:dealer">' + ic("cards", 22) + '<span class="tx">Dealer Table<small>Ante, look, then Play or Fold. Beat the dealer.</small></span></button>'
      + '<button class="tcp-mb" data-act="mode:duel">' + ic("duel", 22) + '<span class="tx">Heads-Up Duel<small>Chips, bluffs and a swap, vs the computer.</small></span></button>'
      + '<button class="tcp-mb" data-act="mode:hotseat">' + ic("users", 22) + '<span class="tx">Two Players, One Screen<small>Pass the device. Cards stay hidden.</small></span></button>'
      + '<button class="tcp-mb net" data-act="mode:online">' + ic("globe", 22) + '<span class="tx">Play a Friend Online<small>Room code. Cards are locked from everyone.</small></span></button>'
      + '<button class="tcp-mb" data-act="rules">' + ic("book", 20) + 'How to play</button>'
      + '<button class="tcp-mb" data-act="cheat">' + ic("list", 20) + 'Hand rankings and odds</button>'
      + '<button class="tcp-mb" data-act="stats">' + ic("chart", 20) + 'Statistics</button>'
      + '<button class="tcp-mb" data-act="ach">' + ic("trophy", 20) + 'Achievements</button>'
      + '<button class="tcp-mb" data-act="settings">' + ic("gear", 20) + 'Settings</button>'
      + '</div><div class="tcp-foot"><b>Play chips only.</b> No real money, no purchases, no ads. Your ' + fmt(s.chips) + ' chips are free, and a free top-up to ' + fmt(T_SAVE.DAILY_FLOOR) + ' arrives every day.</div><div class="sp"></div>', {});
  }
  const T_SAVE = { DAILY_FLOOR: 1000 };
  function pickDifficulty(cb) {
    const L = T().AI_LEVELS, who = { easy: ["Rookie Remy", "Plays by feel. Folds too easily and bluffs rarely."], medium: ["Sharp Sloane", "Counts the odds and reads your bets."], hard: ["Ice Ines", "Plays near-optimal poker and bluffs back."] };
    openLayer('<div class="sp"></div><div class="tcp-h">Choose your opponent</div><div class="tcp-wrap"><div class="tcp-cards">' + Object.keys(L).map((k) => '<button class="tcp-card' + (prefs.level === k ? " on" : "") + '" data-act="lvl:' + k + '"><span class="t">' + who[k][0] + " (" + L[k].name + ')</span><span class="d">' + who[k][1] + "</span></button>").join("") + '</div><div class="tcp-sec"><div class="l">Match rules</div><p>Both players start with 1,000 play chips and ante 10 every hand. Bet, then each player may swap one card, bet again, then show down. A match ends when someone runs out of chips.</p></div></div><div class="tcp-bar"><button class="tcp-mb" data-act="menu">' + ic("back") + 'Back</button></div><div class="sp"></div>', {});
    layerCb = cb;
  }
  let layerCb = null;

  // ---------- rules / tutorial ----------
  const SLIDES = [
    ["Two cards, four kinds of hand", '<p>Every hand is just <b>two cards</b>. From best to worst: <b>Straight Flush</b> (two suited neighbours), <b>Pair</b>, <b>Flush</b> (two of one suit), <b>Straight</b> (two neighbouring ranks) and <b>High Card</b>. Aces are high, and also low for A-2.</p><p>Within a type, the higher card wins; if those tie, the second card decides. Suits never break a tie, so equal hands split the pot.</p><p><span class="HAND_PAIR"></span></p>'],
    ["The Dealer Table", '<p>1. Place an <b>Ante</b> (and, if you like, a <b>Pair Plus</b> side bet).<br>2. You get two cards face down; look at them.<br>3. <b>Play</b> (bet one more Ante) or <b>Fold</b> (lose only the Ante).<br>4. The dealer shows two cards and <b>qualifies with Queen-high or better</b>.</p><p>Dealer does not qualify: your Ante pays 1 to 1 and your Play bet comes back. Dealer qualifies: the better hand wins both bets 1 to 1; a tie pushes. <b>Ante Bonus:</b> any Pair also pays 1 to 1 on your Ante when you Play.</p><p><b>Pair Plus</b> pays on your hand alone: Straight Flush 5:1, Pair 3:1, Flush 1:1, Straight pushes, High Card loses. The advisor shows the exact odds for your hand.</p>'],
    ["Heads-Up Duel", '<p>You and one opponent each ante, get two cards and bet. Then each of you may <b>swap one card</b> for a fresh one from the deck (you pick which one to throw away; your opponent only sees <i>that</i> you swapped). Bet again, then show your hands: best hand takes the pot.</p><p>Bets are check, bet, raise (up to three raises a round), call or fold, or all-in. Pot-size and half-pot bets are one tap away. Bluffing works: a big bet after standing pat is believable.</p>'],
    ["Hidden cards, honestly", '<p>Playing a friend online, the deck is shuffled and locked by <b>both</b> of you with commutative encryption, so neither player (and nobody watching the room) can see a hidden card. At showdown both players reveal their lock keys and each browser re-checks the whole deal. Details and honest limits are in the game notes: it is strong enough for play chips, not for real money.</p><p>Two-players-one-screen hides each hand behind a pass-the-device screen.</p>'],
    ["Free play chips", '<p>This is a <b>play-chips-only</b> game: no real money, no purchases, no ads. Everyone starts with 1,000 chips, gets a free top-up to 1,000 every day, and if you ever run dry the house hands you a fresh 500. Chips cannot be bought, sold or cashed out.</p>'],
  ];
  function openRules(startAt) {
    let i = startAt || 0; const draw = () => {
      const s = SLIDES[i]; menuEl = menuEl || null;
      const html = '<div class="sp"></div><div class="tcp-h">How to play</div><div class="tcp-wrap"><div class="tcp-slide"><h3>' + (i + 1) + ". " + s[0] + "</h3>" + s[1].replace('<span class="HAND_PAIR"></span>', exampleHands()) + '</div><div class="tcp-dots">' + SLIDES.map((_, k) => '<i class="' + (k === i ? "on" : "") + '"></i>').join("") + '</div></div><div class="tcp-bar"><button class="tcp-mb" data-act="rules:prev"' + (i === 0 ? " disabled" : "") + ">" + ic("back") + 'Previous</button><button class="tcp-mb pri" data-act="' + (i === SLIDES.length - 1 ? "close" : "rules:next") + '">' + (i === SLIDES.length - 1 ? "Done" : "Next") + '</button></div><div class="sp"></div>';
      openLayer(html, { solid: true }); layerCb = (a) => { if (a === "rules:next") { i = Math.min(SLIDES.length - 1, i + 1); draw(); return true; } if (a === "rules:prev") { i = Math.max(0, i - 1); draw(); return true; } return false; };
    }; draw(); hooks.onRulesSeen && hooks.onRulesSeen("rules");
  }
  function exampleHands() { const T_ = T(), c = T_.cardId; const ex = [["Straight Flush", c(9, 1), c(8, 1)], ["Pair", c(13, 0), c(13, 2)], ["Flush", c(14, 3), c(7, 3)], ["Straight", c(11, 0), c(10, 2)], ["High Card", c(14, 1), c(9, 3)]]; return '<p style="display:flex;gap:10px;flex-wrap:wrap">' + ex.map((e) => '<span style="text-align:center;font-size:11px;opacity:.95">' + miniHand(e[1], e[2]) + "<br>" + e[0] + "</span>").join("") + "</p>"; }

  // ---------- cheat sheet ----------
  function openCheat() {
    const T_ = T(), rs = prefs.ruleset || "classic", odds = T_.oddsTable(rs), A = T_.dealerAnalysis(rs), pp = T_.pairPlusAnalysis(rs), c = T_.cardId;
    const ex = { 4: [c(9, 1), c(8, 1)], 3: [c(13, 0), c(13, 2)], 2: [c(14, 3), c(7, 3)], 1: [c(11, 0), c(10, 2)], 0: [c(14, 1), c(9, 3)] };
    const rows = odds.map((o, i) => '<tr><td>' + (i + 1) + '</td><td>' + miniHand(ex[o.cat][0], ex[o.cat][1]) + '</td><td><b>' + o.name + '</b></td><td class="r">' + o.count + ' / 1326</td><td class="r">' + (o.prob * 100).toFixed(2) + '%</td><td class="r">1 in ' + (o.oneIn >= 10 ? o.oneIn.toFixed(0) : o.oneIn.toFixed(1)) + "</td></tr>").join("");
    const ppRows = pp.rows.map((r) => "<tr><td>" + r.name + '</td><td class="r">' + (r.cat === T_.HC ? "loses" : r.pay === 0 ? "push" : r.pay + " to 1") + '</td><td class="r">' + (r.prob * 100).toFixed(2) + "%</td></tr>").join("");
    const cls = {}; A.foldClasses.forEach((f) => { (cls[f.hi] = cls[f.hi] || []).push(f.lo); }); const nm = { 11: "J", 10: "10", 9: "9", 8: "8", 7: "7", 6: "6", 5: "5", 4: "4" };
    const foldTxt = Object.keys(cls).sort((a, b) => b - a).map((h) => nm[h] + "-high with " + cls[h].sort((a, b) => b - a).map((l) => nm[l] || l).join(", ")).join("; ");
    const opts = (id) => '<select id="' + id + '">' + [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((r) => '<option value="' + r + '">' + ({ 14: "A", 13: "K", 12: "Q", 11: "J" }[r] || r) + "</option>").join("") + '</select><select id="' + id + 's">' + SUIT_GLYPH.map((g, i) => '<option value="' + i + '">' + g + "</option>").join("") + "</select>";
    openLayer('<div class="sp"></div><div class="tcp-h">Hand rankings and odds</div><div class="tcp-wrap">'
      + '<div class="tcp-sec"><div class="l">Best to worst (' + (rs === "classic" ? "classic order" : "by rarity: Straight beats Flush") + ")</div><table class=\"tcp-t\"><tr><th>#</th><th>Example</th><th>Hand</th><th class=\"r\">Combos</th><th class=\"r\">Chance</th><th class=\"r\">Odds</th></tr>" + rows + "</table><p style=\"margin-top:8px;font-size:12px;opacity:.75\">Same type: higher card first, then the second card. Suits never break ties. A-2 is the lowest straight; K-A the highest. Exact counts over all 1,326 two-card hands.</p></div>"
      + '<div class="tcp-sec"><div class="l">Hand checker</div><div class="tcp-hc"><span class="' + q4().trim() + '">' + opts("hcA") + "</span><span>+</span>" + opts("hcB") + '</div><div class="tcp-res" id="hcRes"></div></div>'
      + '<div class="tcp-sec"><div class="l">Dealer Table maths</div><p>Dealer qualifies <b>' + (A.dealerQualifyProb * 100).toFixed(1) + '%</b> of the time. Best strategy: <b>Play</b> every hand except the ' + A.folds + " weakest combinations: " + esc(foldTxt) + " (suits ignored, off-suit). Queen-high or better always plays.</p><p>House edge with best play: <b>" + (A.edgePerAnte * 100).toFixed(2) + "% of your Ante</b> (" + (A.edgePerWagered * 100).toFixed(2) + "% of all chips wagered). Always playing costs " + (A.edgeAlwaysPlay * 100).toFixed(2) + '%. Pair Plus edge: <b>' + (pp.edge * 100).toFixed(2) + '%</b>.</p><table class="tcp-t"><tr><th>Pair Plus</th><th class="r">Pays</th><th class="r">Chance</th></tr>' + ppRows + "</table></div>"
      + '</div><div class="tcp-bar"><button class="tcp-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
    const chk = () => { const a = T_.cardId(+menuEl.querySelector("#hcA").value, +menuEl.querySelector("#hcAs").value), b = T_.cardId(+menuEl.querySelector("#hcB").value, +menuEl.querySelector("#hcBs").value), out = menuEl.querySelector("#hcRes"); if (a === b) { out.textContent = "Pick two different cards."; return; } const e = T_.evalHand(a, b, rs), ad = T_.advise([a, b], rs); out.innerHTML = miniHand(a, b) + " <b>" + e.name + "</b><br>Dealer Table: <b>" + (ad.play ? "Play" : "Fold") + "</b> (expected " + (ad.evPlay >= 0 ? "+" : "") + ad.evPlay.toFixed(2) + " antes if you play vs -1.00 if you fold). Dealer fails to qualify " + (ad.pDealerNoQualify * 100).toFixed(0) + "%; you win " + (ad.pWin * 100).toFixed(0) + "%, lose " + (ad.pLose * 100).toFixed(0) + "%, tie " + (ad.pTie * 100).toFixed(1) + "% when they qualify. Beats a random opponent hand " + ((T_.eqTables(rs).eq[T_.handIdx(a, b)]) * 100).toFixed(0) + "% of the time."; };
    menuEl.querySelectorAll("select").forEach((s) => s.addEventListener("change", chk)); menuEl.querySelector("#hcB").value = 13; menuEl.querySelector("#hcBs").value = 1; menuEl.querySelector("#hcAs").value = 1; chk();
    hooks.onRulesSeen && hooks.onRulesSeen("cheat");
  }

  // ---------- stats ----------
  function openStats() {
    const s = save(), t = s.stats, T_ = T(), pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "-"), cats = T_.oddsTable(prefs.ruleset || "classic");
    const row = (n, v) => '<div class="tcp-row"><div class="n">' + n + '</div><div class="n">' + v + "</div></div>";
    openLayer('<div class="sp"></div><div class="tcp-h">Statistics</div><div class="tcp-wrap"><div class="tcp-sec"><div class="l">Dealer Table</div>' + row("Hands played", fmt(t.hands)) + row("Won / lost / pushed", t.wins + " / " + t.losses + " / " + t.pushes) + row("Folded", t.folds + " (" + pct(t.folds, t.hands) + ")") + row("Dealer did not qualify", t.dnq) + row("Pair Plus hits", t.ppHits + " of " + t.ppBets + " (" + pct(t.ppHits, t.ppBets) + ")") + row("Biggest win", fmt(t.biggestWin)) + row("Win streak (best)", t.streak + " (" + t.bestStreak + ")") + row("Net chips (all modes)", (t.net >= 0 ? "+" : "") + fmt(t.net)) + "</div>"
      + '<div class="tcp-sec"><div class="l">Duel</div>' + row("Duel hands won", t.duelWins + " of " + t.duelHands + " (" + pct(t.duelWins, t.duelHands) + ")") + row("Matches won", t.duelMatchWins + " of " + t.duelMatches) + row("Bluffs that worked", t.bluffWins) + "</div>"
      + '<div class="tcp-sec"><div class="l">Hands you were dealt (Dealer + Duel)</div>' + cats.map((c) => row(c.name, t.cats[c.cat] + " (expect " + (c.prob * 100).toFixed(1) + "%)")).join("") + "</div>"
      + '<div class="tcp-sec"><div class="l">Chips</div>' + row("Play chips now", fmt(s.chips)) + row("Best stack", fmt(s.best)) + row("Free rescues used", s.rescues) + "</div></div><div class=\"tcp-bar\"><button class=\"tcp-mb pri\" data-act=\"close\">Done</button></div><div class=\"sp\"></div>", { solid: true });
  }

  // ---------- settings ----------
  function openSettings(o) {
    const shell = o.shell, felts = o.felts;
    const tg = (k, on) => '<button class="tcp-tg' + (on ? " on" : "") + '" role="switch" aria-checked="' + !!on + '" data-act="tg:' + k + '"></button>';
    const seg = (k, opts, cur) => '<div class="tcp-seg">' + opts.map(([v, l]) => '<button class="' + (cur === v ? "on" : "") + '" data-act="sg:' + k + ":" + v + '">' + l + "</button>").join("") + "</div>";
    openLayer('<div class="sp"></div><div class="tcp-h">Settings</div><div class="tcp-wrap"><div class="tcp-sec">'
      + '<div class="tcp-row"><div><div class="n">Music</div></div><input type="range" min="0" max="1" step="0.05" value="' + shell.musicVolume + '" data-rg="music" aria-label="Music volume"></div>'
      + '<div class="tcp-row"><div><div class="n">Sound effects</div></div><input type="range" min="0" max="1" step="0.05" value="' + shell.sfxVolume + '" data-rg="sfx" aria-label="Sound effects volume"></div>'
      + '<div class="tcp-row"><div><div class="n">Four-colour deck</div><div class="d">Spades black, hearts red, diamonds blue, clubs green. Easier to tell suits apart.</div></div>' + tg("fourColor", prefs.fourColor) + "</div>"
      + '<div class="tcp-row"><div><div class="n">Reduced motion</div><div class="d">Near-instant dealing, no camera drift, no dust.</div></div>' + tg("reducedMotion", prefs.reducedMotion) + "</div>"
      + '<div class="tcp-row"><div><div class="n">Advisor</div><div class="d">Dealer Table: shows whether to Play or Fold and the exact odds.</div></div>' + tg("advisor", prefs.advisor) + "</div>"
      + '<div class="tcp-row"><div><div class="n">Hand order</div><div class="d">Classic: Flush beats Straight. By rarity: Straight beats Flush (it is rarer with two cards). Applies from the next hand.</div></div>' + seg("ruleset", [["classic", "Classic"], ["rarity", "By rarity"]], prefs.ruleset) + "</div>"
      + '<div class="tcp-row"><div><div class="n">Table felt</div></div>' + seg("felt", felts.map((f) => [f, f[0].toUpperCase() + f.slice(1)]), prefs.felt) + "</div>"
      + '<div class="tcp-row"><div><div class="n">Graphics</div></div>' + seg("quality", [["low", "Low"], ["med", "Medium"], ["high", "High"]], shell.quality) + "</div>"
      + '</div></div><div class="tcp-bar"><button class="tcp-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
    layerCb = null; settingsCtx = o;
  }
  let settingsCtx = null;

  // ---------- hot-seat shield ----------
  function shield(o) { const s = el("div", "tcp-shield", '<h2>' + esc(o.title) + "</h2><p>" + esc(o.text) + '</p><button class="tcp-mb pri" style="width:min(320px,86vw)" data-act="shield">' + esc(o.button) + "</button>"); root.appendChild(s); s._cb = o.cb; focusFirst(s); return s; }

  // ---------- events: click delegation, keyboard, gamepad ----------
  root.addEventListener("input", (e) => { const r = e.target.closest("[data-rg]"); if (r && settingsCtx) settingsCtx.onRange(r.dataset.rg, +r.value); });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act; hooks.sfx && hooks.sfx("click");
    if (a === "shield") { const s = b.closest(".tcp-shield"); const cb = s._cb; s.remove(); cb && cb(); return; }
    if (layerCb && layerCb(a, b)) return;
    if (a.startsWith("a:")) { actHandler && actHandler(a.slice(2)); return; }
    if (a.startsWith("chip:")) { const [, r, v] = a.split(":"); betHandler && betHandler.onChip(r, +v); refreshBet(); return; }
    if (a.startsWith("clr:")) { betHandler && betHandler.onClear(a.slice(4)); refreshBet(); return; }
    if (a === "rebet") { betHandler && betHandler.onRebet(); refreshBet(); return; }
    if (a === "deal") { betHandler && betHandler.onDeal(); return; }
    if (a.startsWith("tg:")) { settingsCtx.onToggle(a.slice(3)); b.classList.toggle("on"); b.setAttribute("aria-checked", b.classList.contains("on")); return; }
    if (a.startsWith("sg:")) { const [, k, v] = a.split(":"); settingsCtx.onSeg(k, v); b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); return; }
    if (a.startsWith("lvl:")) { hooks.onMenu("lvl", a.slice(4)); return; }
    if (a === "close") { hooks.onMenu("close"); return; }
    hooks.onMenu(a);
  });
  // arrow-key / d-pad focus navigation inside the topmost interactive container
  function navRoot() { const sh = root.querySelector(".tcp-shield"); if (sh) return sh; if (menuEl) return menuEl; if (bet.style.display !== "none") return root; return actions; }
  function navMove(dx, dy) {
    const c = navRoot(); const items = Array.from(c.querySelectorAll("button:not([disabled]),input,select")).filter((b) => b.offsetParent !== null); if (!items.length) return;
    const cur = document.activeElement, i = items.indexOf(cur);
    if (i < 0) { items[0].focus(); return; }
    const r = cur.getBoundingClientRect(); let best = null, bd = 1e9;
    items.forEach((b, k) => { if (k === i) return; const q = b.getBoundingClientRect(), vx = q.left + q.width / 2 - (r.left + r.width / 2), vy = q.top + q.height / 2 - (r.top + r.height / 2); const along = dx ? vx * dx : vy * dy, across = dx ? Math.abs(vy) : Math.abs(vx); if (along <= 2) return; const d = along + across * 2; if (d < bd) { bd = d; best = b; } });
    if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
  }
  window.addEventListener("keydown", (e) => {
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") && !/Arrow|Escape/.test(e.key)) return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); hooks.onEscape && hooks.onEscape(); return; }
    if (k === "ArrowRight") { e.preventDefault(); navMove(1, 0); } else if (k === "ArrowLeft") { e.preventDefault(); navMove(-1, 0); } else if (k === "ArrowDown") { if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return; e.preventDefault(); navMove(0, 1); } else if (k === "ArrowUp") { if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return; e.preventDefault(); navMove(0, -1); }
    else if (!layerOpen() && !e.ctrlKey && !e.metaKey && !e.altKey) { const id = actKeys[k.toLowerCase()]; if (id && actHandler) { e.preventDefault(); actHandler(id); } else if (k === "?" || k.toLowerCase() === "h") hooks.onMenu("rules"); else if (k.toLowerCase() === "r") hooks.onMenu("cheat"); }
  }, true);
  let padPrev = {}, padRaf = 0;
  function padLoop() {
    padRaf = requestAnimationFrame(padLoop); const pads = (navigator.getGamepads && navigator.getGamepads()) || []; const p = Array.from(pads).find((x) => x && x.connected); if (!p) return;
    const now = performance.now(), ax = p.axes[0] || 0, ay = p.axes[1] || 0, B = (i) => p.buttons[i] && p.buttons[i].pressed;
    const down = { l: B(14) || ax < -0.6, r: B(15) || ax > 0.6, u: B(12) || ay < -0.6, d: B(13) || ay > 0.6, a: B(0), b: B(1), s: B(9), x: B(2), y: B(3) };
    const edge = (k) => down[k] && !padPrev[k]; if (edge("l")) navMove(-1, 0); if (edge("r")) navMove(1, 0); if (edge("u")) navMove(0, -1); if (edge("d")) navMove(0, 1);
    if (edge("a")) { const f = document.activeElement; if (f && root.contains(f) && f.click) f.click(); else navMove(1, 0); }
    if (edge("b") || edge("s")) hooks.onEscape && hooks.onEscape(); padPrev = down; padPrev.t = now;
  }
  padRaf = requestAnimationFrame(padLoop);
  window.addEventListener("gamepadconnected", () => showToast("Controller connected: d-pad / stick to move, A to select, B to go back"));

  return { root, hud, setBalance, setTag, setStatus, showHud, showBanner, showToast, setAdvisor, setActions, showBetPanel, refreshBet, hideBetPanel, menuMain, pickDifficulty, openRules, openCheat, openStats, openSettings, openLayer, closeLayer, layerOpen, shield, miniHand, miniCard, setLayerCb: (f) => { layerCb = f; }, esc, fmt, ic, get actHandler() { return actHandler; } };
}
