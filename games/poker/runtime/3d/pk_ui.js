/**
 * FFG runtime - 3d/pk_ui.js (ES module)
 * All DOM for Poker: title menu and set-up pickers, HUD (bankroll, blinds, hand number), seat plates, action dock (fold / check / call /
 * raise slider with presets), learner helper, rules + tutorial, hand-ranking sheet, hand history, statistics, settings,
 * toasts and banners. Keyboard (hot keys + arrows), gamepad (d-pad + A / B) and touch (44px+ targets) are handled here.
 * Pure DOM + inline SVG; no external files.
 */
import * as AV from "./pk_avatars.js";
const E = () => window.FFG.sim.PKEval;
const ICON = {
  play: '<path d="M7 4.5v15l12-7.5z"/>', cards: '<rect x="4" y="5" width="12" height="16" rx="2"/><path d="M8 3h10a2 2 0 0 1 2 2v12"/>', trophy: '<path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20c0-3.5 3-6 7-6s7 2.5 7 6"/><circle cx="17" cy="9" r="2.6"/><path d="M17 14c3 0 5 2 5 5"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18-3-3-3-15 0-18z"/>',
  book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21V5"/><path d="M9 7h6"/>', list: '<path d="M8 6h13M8 12h13M8 18h13"/><path d="M3 6h.01M3 12h.01M3 18h.01"/>', chart: '<path d="M4 20V4"/><path d="M4 20h16"/><path d="M8 16v-5M12 16V8M16 16v-8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>', back: '<path d="m15 18-6-6 6-6"/>', menu: '<path d="M4 7h16M4 12h16M4 17h16"/>', bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.7.6 1 1.3 1 2.1h5c0-.8.3-1.5 1-2.1A6 6 0 0 0 12 3z"/>', hist: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/>',
};
const ic = (n, s) => '<svg class="pk-ic" viewBox="0 0 24 24" width="' + (s || 20) + '" height="' + (s || 20) + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICON[n] || "") + "</svg>";
const SUIT_GLYPH = ["♠", "♥", "♦", "♣"];
// vector suits (same curves as the 3D card textures' suitPath in pk_table.js), drawn in a 100x100 box. SVG paths, not font glyphs: crisp at
// any size and device pixel ratio, identical on every phone (no emoji-style hearts), no font dependency.
const SUIT_D = (() => {
  const f = (v) => +v.toFixed(2), cx = 50, cy = 51, r = 41;
  const P = [
    // 0 spade
    "M" + f(cx) + " " + f(cy - r * 1.05) + "C" + [cx + r * 0.35, cy - r * 0.55, cx + r * 1.35, cy - r * 0.05, cx + r * 0.95, cy + r * 0.5].map(f).join(" ") + "C" + [cx + r * 0.7, cy + r * 0.85, cx + r * 0.2, cy + r * 0.75, cx + r * 0.1, cy + r * 0.48].map(f).join(" ") + "Q" + [cx + r * 0.12, cy + r * 0.85, cx + r * 0.42, cy + r * 1.05].map(f).join(" ") + "L" + f(cx - r * 0.42) + " " + f(cy + r * 1.05) + "Q" + [cx - r * 0.12, cy + r * 0.85, cx - r * 0.1, cy + r * 0.48].map(f).join(" ") + "C" + [cx - r * 0.2, cy + r * 0.75, cx - r * 0.7, cy + r * 0.85, cx - r * 0.95, cy + r * 0.5].map(f).join(" ") + "C" + [cx - r * 1.35, cy - r * 0.05, cx - r * 0.35, cy - r * 0.55, cx, cy - r * 1.05].map(f).join(" ") + "Z",
    // 1 heart
    "M" + f(cx) + " " + f(cy + r * 0.95) + "C" + [cx - r * 1.5, cy - r * 0.05, cx - r * 0.95, cy - r * 1.0, cx, cy - r * 0.38].map(f).join(" ") + "C" + [cx + r * 0.95, cy - r * 1.0, cx + r * 1.5, cy - r * 0.05, cx, cy + r * 0.95].map(f).join(" ") + "Z",
    // 2 diamond
    "M" + f(cx) + " " + f(cy - r * 1.05) + "Q" + [cx + r * 0.28, cy - r * 0.35, cx + r * 0.85, cy].map(f).join(" ") + "Q" + [cx + r * 0.28, cy + r * 0.35, cx, cy + r * 1.05].map(f).join(" ") + "Q" + [cx - r * 0.28, cy + r * 0.35, cx - r * 0.85, cy].map(f).join(" ") + "Q" + [cx - r * 0.28, cy - r * 0.35, cx, cy - r * 1.05].map(f).join(" ") + "Z",
  ];
  const k = r * 0.5, circ = (x, y) => "M" + f(x + k) + " " + f(y) + "A" + f(k) + " " + f(k) + " 0 1 1 " + f(x - k) + " " + f(y) + "A" + f(k) + " " + f(k) + " 0 1 1 " + f(x + k) + " " + f(y) + "Z";
  P[3] = circ(cx, cy - r * 0.55) + circ(cx + r * 0.52, cy + r * 0.28) + circ(cx - r * 0.52, cy + r * 0.28) + "M" + f(cx) + " " + f(cy - r * 0.3) + "L" + f(cx + r * 0.36) + " " + f(cy + r * 0.2) + "L" + f(cx - r * 0.36) + " " + f(cy + r * 0.2) + "Z" + "M" + f(cx - r * 0.08) + " " + f(cy) + "L" + f(cx + r * 0.08) + " " + f(cy) + "Q" + [cx + r * 0.1, cy + r * 0.75, cx + r * 0.42, cy + r * 1.05].map(f).join(" ") + "L" + f(cx - r * 0.42) + " " + f(cy + r * 1.05) + "Q" + [cx - r * 0.1, cy + r * 0.75, cx - r * 0.08, cy].map(f).join(" ") + "Z";
  return P;
})();
export const suitSvg = (s, cls) => '<svg class="' + (cls || "su") + '" viewBox="0 0 100 100" aria-hidden="true"><path fill="currentColor" d="' + SUIT_D[s] + '"/></svg>';
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
export const fmt = (n) => Math.round(n).toLocaleString("en-US");
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };

/** seat portraits: the original vector set in pk_avatars.js (30 people + 10 emblems). A saved avatar id draws that portrait; anything else
 *  (an old name seed such as "You" or a player's name) maps deterministically onto one of the people. */
export function avatarSvg(seed) { return AV.avatarSvg(String(seed == null ? "" : seed)); }

const CSS = `
.pk::before{content:"";position:absolute;inset:0;pointer-events:none;background:radial-gradient(ellipse at 50% 52%,rgba(0,0,0,0) 52%,rgba(0,0,0,.5) 100%)}
.pk{position:absolute;inset:0;pointer-events:none;font-family:'Segoe UI',system-ui,-apple-system,Roboto,sans-serif;color:#f1ecde;-webkit-tap-highlight-color:transparent;user-select:none}
.pk *{box-sizing:border-box}
.pk button{font:inherit;color:inherit;cursor:pointer;pointer-events:auto}
.pk-labels{position:absolute;inset:0;pointer-events:none;overflow:hidden;z-index:4}
.pk-lab{position:absolute;left:0;top:0;white-space:nowrap;font:700 13px/1.1 'Segoe UI',system-ui,sans-serif;color:#fff3cf;text-shadow:0 2px 6px #000,0 0 3px #000;text-align:center;transition:opacity .2s;will-change:transform}
.pk-lab.amt{background:rgba(10,12,18,.78);border:1px solid rgba(242,210,124,.55);padding:2px 8px;border-radius:11px;color:#f2d27c;font-size:12px}
.pk-lab.pot{background:rgba(10,12,18,.82);border:1px solid rgba(242,210,124,.7);padding:4px 12px;border-radius:13px;color:#f6e3a1;font:800 15px Georgia,serif}
.pk-lab.pot small{display:block;font:600 10px 'Segoe UI';letter-spacing:.12em;opacity:.7;text-transform:uppercase}
.pk-lab.hand{background:linear-gradient(#f7e2a0,#cf9d36);color:#2a1a02;padding:3px 10px;border-radius:12px;font-size:12px;text-shadow:none;box-shadow:0 4px 14px rgba(0,0,0,.5)}
.pk-lab.hand .hnc{display:block;margin-bottom:3px}.pk-lab.hand .mc{height:34px;min-width:27px;font-size:15px;margin:0 2px}.pk-lab.hand{font-size:13px;line-height:1.15}.pk-lab.hand.lose{background:linear-gradient(#e9eef8,#aab6cf);color:#10182a}
.pk-lab.win{color:#8dffb0;font-size:15px;text-shadow:0 0 14px rgba(70,255,140,.6),0 2px 6px #000}
.pk-plate{position:relative;display:flex;align-items:center;gap:6px;min-width:96px;max-width:150px;padding:4px 10px 4px 4px;border-radius:30px 14px 14px 30px;background:linear-gradient(rgba(24,28,40,.92),rgba(10,12,18,.92));border:1.5px solid rgba(255,255,255,.22);box-shadow:0 5px 16px rgba(0,0,0,.55);text-align:left;pointer-events:auto;cursor:pointer;transition:border-color .2s,box-shadow .2s,opacity .25s,filter .25s}
.pk-plate .av{width:36px;height:36px;border-radius:50%;overflow:hidden;flex:none;border:2px solid rgba(255,255,255,.28);background:#222}
.pk-plate .av svg{display:block;width:100%;height:100%}
.pk-plate .tx{min-width:0;line-height:1.15}
.pk-plate .nm{font:700 12px 'Segoe UI';overflow:hidden;text-overflow:ellipsis;max-width:84px;color:#fff3cf}
.pk-plate .sk{font:800 14px Georgia,serif;color:#f6e3a1}
.pk-plate .bd{position:absolute;top:-8px;right:-6px;display:flex;gap:3px}
.pk-plate .bd i{font:800 10px/1 'Segoe UI';font-style:normal;padding:3px 5px;border-radius:9px;background:#f2ead2;color:#2a1712;box-shadow:0 2px 5px rgba(0,0,0,.5)}
.pk-plate .bd i.sb{background:#7cc4ff}.pk-plate .bd i.bb{background:#ffb35c}
.pk-plate .ac{position:absolute;left:50%;bottom:-17px;transform:translateX(-50%);white-space:nowrap;font:800 11px/1 'Segoe UI';padding:3px 8px;border-radius:9px;background:rgba(10,12,18,.9);border:1px solid rgba(255,255,255,.25);color:#e8eef9}
.pk-plate .ac.raise{color:#ffd36a;border-color:#ffd36a}.pk-plate .ac.call{color:#9fe0ff;border-color:#6fc3f0}.pk-plate .ac.fold{color:#9aa4b5}.pk-plate .ac.allin{color:#ff8a7a;border-color:#ff8a7a}
.pk-plate.me{border-color:#f2d27c}
.pk-plate.act{border-color:#7be3ff;box-shadow:0 0 0 2px rgba(123,227,255,.35),0 0 22px rgba(123,227,255,.55)}
.pk-plate.win{border-color:#ffd36a;box-shadow:0 0 0 3px rgba(255,211,106,.45),0 0 28px rgba(255,211,106,.7)}
.pk-plate.fold{opacity:.5;filter:saturate(.4)}.pk-plate.out{opacity:.3;filter:grayscale(1)}
.pk-plate.empty{display:none}
.pk-plate .tm{position:absolute;left:4px;bottom:-5px;height:4px;border-radius:2px;background:#7be3ff;transition:width .25s linear}
.pk-plate .tm.low{background:#ff8a7a}
@media (max-width:700px){.pk-plate{min-width:78px;max-width:104px;padding:3px 7px 3px 3px;gap:4px}.pk-plate .av{width:28px;height:28px}.pk-plate .nm{font-size:10px;max-width:58px}.pk-plate .sk{font-size:12px}.pk-plate .ac{font-size:10px;bottom:-15px}}
.pk-hud{position:absolute;left:0;right:0;top:0;display:flex;align-items:flex-start;justify-content:space-between;gap:8px;padding:max(8px,env(safe-area-inset-top)) 10px 0;z-index:6}
.pk-bank{display:flex;align-items:center;gap:10px;background:rgba(10,12,18,.72);border:1px solid rgba(242,210,124,.4);border-radius:14px;padding:5px 14px 5px 8px;backdrop-filter:blur(6px);pointer-events:auto}
.pk-bank .coin{width:28px;height:28px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#fff2b8,#d8a93a 55%,#8a6212);box-shadow:inset 0 0 0 3px rgba(255,255,255,.18),0 2px 6px #000;display:grid;place-items:center;font:800 12px Georgia,serif;color:#3a2600}
.pk-bank .n{font:800 20px/1 Georgia,serif;color:#f6e3a1;min-width:2ch}
.pk-bank .l{font-size:10px;letter-spacing:.14em;opacity:.7;text-transform:uppercase;line-height:1.2}
.pk-bank .d{font:700 14px Georgia,serif;margin-left:2px;transition:opacity .4s}.pk-bank .d.up{color:#8dffb0}.pk-bank .d.down{color:#ff9a8a}
.pk-info{white-space:nowrap;font-size:11px;letter-spacing:.08em;opacity:.85;margin-top:5px;text-shadow:0 1px 4px #000;line-height:1.35}
.pk-info b{color:#f2d27c}
.pk-hudr{display:flex;gap:8px;align-items:center}
.pk-ib{width:42px;height:42px;border-radius:12px;border:1px solid rgba(255,255,255,.2);background:rgba(10,12,18,.72);display:grid;place-items:center;backdrop-filter:blur(6px);font:800 16px Georgia,serif}
.pk-ib:hover{border-color:#f2d27c}.pk-ib:active{transform:scale(.95)}.pk-ib.on{border-color:#8dffb0;background:rgba(40,90,60,.7)}
.pk-status{position:absolute;left:50%;top:max(58px,calc(env(safe-area-inset-top) + 52px));transform:translateX(-50%);max-width:min(80vw,560px);text-align:center;font:700 clamp(13px,2.2vw,17px)/1.25 'Segoe UI',sans-serif;text-shadow:0 2px 8px #000,0 0 3px #000;z-index:5;padding:0 8px;pointer-events:none}
.pk-status small{display:block;font:500 12px/1.3 'Segoe UI',sans-serif;opacity:.8;margin-top:2px}
@media (max-width:700px){.pk-status{top:90px;max-width:92vw}}
.pk-stack{position:absolute;left:0;right:0;bottom:calc(8px + env(safe-area-inset-bottom));display:flex;flex-direction:column;align-items:center;gap:6px;z-index:7;pointer-events:none}
@media (max-width:760px),(pointer:coarse){.pk-stack{bottom:calc(66px + env(safe-area-inset-bottom))}}
.pk-dock{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;gap:6px;padding:0 8px;width:100%;min-height:var(--dockh,120px);pointer-events:none}
.pk-row{display:flex;justify-content:center;align-items:stretch;gap:8px;flex-wrap:wrap;width:100%}
.pk-rz{display:flex;align-items:center;gap:6px;background:rgba(10,12,18,.84);border:1px solid rgba(242,210,124,.4);border-radius:16px;padding:6px 10px;backdrop-filter:blur(8px);pointer-events:auto;width:min(620px,96vw);flex-wrap:wrap;justify-content:center}
.pk-rz .pre{display:flex;gap:5px;flex-wrap:wrap;justify-content:center}
.pk-rz .pre button{height:34px;padding:0 11px;border-radius:9px;border:1px solid rgba(255,255,255,.22);background:rgba(255,255,255,.07);font:700 12px 'Segoe UI';letter-spacing:.04em}
.pk-rz .pre button:hover,.pk-rz .pre button.on{border-color:#f2d27c;background:rgba(242,210,124,.2)}
.pk-rz .sl{flex:1 1 200px;display:flex;align-items:center;gap:6px;min-width:180px}
.pk-rz input[type=range]{flex:1;accent-color:#f2d27c;height:30px;min-width:90px}
.pk-rz .st{width:34px;height:34px;border-radius:50%;border:1px solid rgba(255,255,255,.25);background:rgba(255,255,255,.07);font:800 18px/1 'Segoe UI'}
.pk-rz .val{min-width:74px;text-align:center;font:800 18px Georgia,serif;color:#f6e3a1;border:1px solid rgba(255,255,255,.18);border-radius:10px;padding:4px 6px;background:rgba(0,0,0,.35)}
.pk-btn{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-height:52px;min-width:108px;padding:8px 18px;border-radius:14px;border:1.5px solid rgba(255,255,255,.2);background:linear-gradient(rgba(34,40,56,.94),rgba(16,19,30,.94));color:#f3efe3;font:800 15px/1.1 'Segoe UI',sans-serif;letter-spacing:.05em;text-transform:uppercase;box-shadow:0 6px 18px rgba(0,0,0,.45);transition:transform .08s,border-color .15s,background .15s;pointer-events:auto}
.pk-btn small{font:600 11px/1 'Segoe UI',sans-serif;letter-spacing:.04em;opacity:.78;text-transform:none}
.pk-btn:hover,.pk-btn.focus{border-color:#f2d27c;transform:translateY(-1px)}.pk-btn:active{transform:scale(.96)}
.pk-btn.pri{background:linear-gradient(#f4d98a,#c8962c);color:#251700;border-color:#f8e3a0;box-shadow:0 6px 22px rgba(216,170,60,.4)}
.pk-btn.go{background:linear-gradient(#7bf0a6,#23a65a);color:#032212;border-color:#a6ffc6}
.pk-btn.danger{background:linear-gradient(#ff9a8a,#c4402f);color:#2a0600;border-color:#ffc0b4}
.pk-btn:disabled{opacity:.4;pointer-events:none}
.pk-btn:focus-visible,.pk-mb:focus-visible,.pk-ib:focus-visible,.pk-rz button:focus-visible,.pk-card:focus-visible{outline:3px solid #fff;outline-offset:2px}
.pk-timer{position:absolute;left:50%;transform:translateX(-50%);bottom:100%;margin-bottom:4px;height:5px;width:min(280px,60vw);border-radius:3px;background:rgba(255,255,255,.14);overflow:hidden}
.pk-timer i{display:block;height:100%;background:#7be3ff;transition:width .25s linear}.pk-timer i.low{background:#ff8a7a}
.pk-adv{position:absolute;right:10px;top:max(112px,calc(env(safe-area-inset-top) + 106px));z-index:6;max-width:230px;font:600 12px/1.4 'Segoe UI';background:rgba(10,12,18,.84);border:1px solid rgba(141,255,176,.4);border-radius:12px;padding:8px 10px;pointer-events:none}
.pk-adv b{color:#8dffb0}.pk-adv .sg{display:block;font:800 14px Georgia,serif;color:#8dffb0;margin-bottom:3px}.pk-adv.fold .sg{color:#ffb4a6}.pk-adv .bar{height:6px;border-radius:3px;background:rgba(255,255,255,.14);margin:4px 0}.pk-adv .bar i{display:block;height:100%;border-radius:3px;background:linear-gradient(90deg,#ff8a7a,#ffd36a,#8dffb0)}
@media (max-width:760px){.pk-adv{top:auto;bottom:calc(172px + env(safe-area-inset-bottom));right:6px;max-width:170px;font-size:11px;padding:6px 8px}}
.pk-m{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;overflow-y:auto;overflow-x:hidden;padding:max(14px,2.5vh) 12px 80px;text-align:center;z-index:20;pointer-events:auto;background:radial-gradient(ellipse at 50% 35%,rgba(6,8,14,.35),rgba(4,5,10,.82) 70%)}
.pk-m.solid{background:radial-gradient(ellipse at 50% 30%,rgba(18,24,38,.94),rgba(4,5,10,.97))}
.pk-m .sp{flex:1 1 0;min-height:4px}
.pk-logo{font:900 clamp(44px,10vw,104px)/.98 Georgia,'Times New Roman',serif;letter-spacing:.1em;background:linear-gradient(180deg,#fff3cf 0%,#f2c869 50%,#b97c22 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 22px rgba(0,0,0,.8));margin-top:max(2vh,6px)}
.pk-logo small{display:block;font-size:.26em;letter-spacing:.42em;margin-top:.25em;padding-left:.42em}
.pk-tagline{font-size:clamp(13px,2vw,17px);letter-spacing:.14em;opacity:.9;margin-top:10px;text-transform:uppercase;text-shadow:0 2px 10px #000}
.pk-h{font:800 clamp(24px,4vw,34px)/1.1 Georgia,serif;letter-spacing:.08em;color:#f2d27c;text-shadow:0 3px 18px rgba(0,0,0,.7);margin:2px 0 6px}
.pk-list{display:flex;flex-direction:column;gap:9px;width:min(400px,92vw);margin-top:20px}
.pk-mb{display:flex;align-items:center;justify-content:center;gap:10px;min-height:50px;padding:10px 18px;border-radius:13px;border:1px solid rgba(255,255,255,.18);background:rgba(15,21,32,.8);color:#eef1f8;font:800 15px/1 'Segoe UI',sans-serif;letter-spacing:.07em;text-transform:uppercase;transition:transform .1s,border-color .15s,background .15s}
.pk-mb small{display:block;font:500 11px/1.2 'Segoe UI';letter-spacing:.02em;text-transform:none;opacity:.7;margin-top:3px}
.pk-mb:hover,.pk-mb.focus{background:rgba(34,46,70,.92);border-color:#f2d27c;transform:translateY(-1px)}.pk-mb:active{transform:scale(.97)}
.pk-mb.pri{background:linear-gradient(#f4d98a,#c8962c);color:#251700;border-color:#f8e3a0;box-shadow:0 6px 24px rgba(216,170,60,.38);min-height:58px;font-size:17px}
.pk-mb.net{background:linear-gradient(#a8e3ff,#4fb6e0);color:#06202c;border-color:#8fd6f5}
.pk-mb:disabled{opacity:.4;pointer-events:none}
.pk-mb .tx{text-align:left}
.pk-foot{font-size:12px;opacity:.72;margin-top:16px;max-width:520px;line-height:1.5}.pk-foot b{color:#f2d27c}
.pk-wrap{width:min(900px,100%);display:flex;flex-direction:column;gap:12px;margin:8px auto 0}
.pk-sec{background:rgba(11,16,26,.78);border:1px solid rgba(255,255,255,.11);border-radius:14px;padding:13px 14px;text-align:left}
.pk-sec>.l{font-size:11px;letter-spacing:.2em;opacity:.65;text-transform:uppercase;margin-bottom:9px}
.pk-sec p{margin:0 0 8px;font-size:14px;line-height:1.55}.pk-sec p:last-child{margin-bottom:0}.pk-sec li{font-size:14px;line-height:1.55}
.pk-cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:8px}
.pk-card{display:flex;flex-direction:column;gap:3px;align-items:flex-start;text-align:left;padding:11px 13px;min-height:70px;border-radius:12px;border:1.5px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);color:#e8eef9;transition:background .12s,border-color .12s}
.pk-card:hover,.pk-card.focus{background:rgba(255,255,255,.11);border-color:#f2d27c}.pk-card.on{border-color:#f2d27c;background:rgba(242,210,124,.16)}
.pk-card:disabled{opacity:.4;pointer-events:none}
.pk-card .t{font-weight:800;font-size:15px;letter-spacing:.04em}.pk-card .d{font-size:12px;opacity:.7;line-height:1.35}
.pk-bar{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;margin-top:6px;width:min(900px,100%);padding:8px 0}
.pk-r{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid rgba(255,255,255,.07)}
.pk-r:last-child{border:0}.pk-r .n{font-size:14px;font-weight:600}.pk-r .d{font-size:12px;opacity:.6;margin-top:2px}
.pk-r input[type=range]{width:min(220px,46vw);accent-color:#f2d27c;height:30px}
.pk-tg{position:relative;width:54px;height:30px;border-radius:15px;border:1.5px solid rgba(255,255,255,.22);background:rgba(255,255,255,.08);padding:0;flex:none}
.pk-tg::after{content:"";position:absolute;top:3px;left:3px;width:21px;height:21px;border-radius:50%;background:#cfd6e4;transition:left .15s}
.pk-tg.on{background:rgba(242,210,124,.35);border-color:#f2d27c}.pk-tg.on::after{left:27px;background:#f2d27c}
.pk-seg{display:flex;gap:6px;flex-wrap:wrap}.pk-seg button{min-height:40px;padding:6px 14px;border-radius:10px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);font:700 13px 'Segoe UI'}.pk-seg button.on{border-color:#f2d27c;background:rgba(242,210,124,.2)}.pk-seg button:disabled{opacity:.35;pointer-events:none}
table.pk-t{width:100%;border-collapse:collapse;font-size:13px}.pk-t th{font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.6;text-align:left;padding:4px 6px}.pk-t td{padding:6px;border-top:1px solid rgba(255,255,255,.08)}.pk-t td.r,.pk-t th.r{text-align:right}
.mc{display:inline-flex;align-items:center;justify-content:center;gap:1px;min-width:30px;height:40px;margin:0 2px;border-radius:5px;background:#fbf7ea;color:#15171c;font:800 15px Georgia,serif;box-shadow:0 1px 3px rgba(0,0,0,.5);vertical-align:middle;flex-direction:column;line-height:1}
.mc i{font-style:normal;font-size:14px}.mc.s1,.mc.s2{color:#c4252f}.q .mc.s2{color:#1b63c9}.q .mc.s3{color:#1d8a46}
.dk-noir .mc{background:#23262f;color:#f1f3fa;box-shadow:0 1px 3px rgba(0,0,0,.7),inset 0 0 0 1px rgba(255,255,255,.2)}.dk-noir .mc.s1,.dk-noir .mc.s2{color:#ff6b78}.dk-noir .mc.s2{color:#ff9d5c}.dk-noir .mc.s3{color:#8fe3a8}.dk-parch .mc{background:#ecd9ac;color:#2b1d10}.dk-parch .mc.s1,.dk-parch .mc.s2{color:#8a2a1c}
.pk-sks{display:grid;grid-template-columns:repeat(auto-fill,minmax(98px,1fr));gap:8px}.pk-sks.wide{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}.pk-sk{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:5px;padding:8px 4px;border-radius:12px;border:1.5px solid rgba(255,255,255,.16);background:rgba(255,255,255,.05);font:700 12px 'Segoe UI';min-height:44px;color:#eef1f8}.pk-sk.on{border-color:#f2d27c;background:rgba(242,210,124,.2)}.pk-sk small{font-weight:500;opacity:.8;font-size:10.5px;line-height:1.2}.pk-sk:disabled{opacity:.55;pointer-events:none}.pk-sk img{height:64px;border-radius:5px;box-shadow:0 2px 6px rgba(0,0,0,.5)}.pk-sk .sw{width:86px;height:46px;border-radius:50%;box-shadow:inset 0 0 0 3px #5b3426,0 2px 6px rgba(0,0,0,.5)}
.pk-toast{position:absolute;left:50%;top:18%;transform:translate(-50%,-10px);background:rgba(10,12,18,.92);border:1px solid #f2d27c;border-radius:14px;padding:10px 18px;font:700 15px 'Segoe UI';z-index:30;opacity:0;transition:opacity .3s,transform .3s;pointer-events:none;text-align:center;max-width:90vw}
.pk-toast.on{opacity:1;transform:translate(-50%,0)}
.pk-banner{position:absolute;left:50%;top:40%;transform:translate(-50%,-50%) scale(.8);font:900 clamp(26px,5.4vw,56px)/1 Georgia,serif;letter-spacing:.06em;color:#f6e3a1;text-shadow:0 0 30px rgba(246,200,90,.7),0 4px 12px #000;opacity:0;transition:opacity .25s,transform .35s;pointer-events:none;z-index:9;text-align:center;white-space:nowrap}
.pk-banner.on{opacity:1;transform:translate(-50%,-50%) scale(1)}.pk-banner.lose{color:#ffb4a6;text-shadow:0 0 24px rgba(255,90,70,.45),0 4px 12px #000}.pk-banner small{display:block;font:700 clamp(13px,2.2vw,20px) 'Segoe UI';letter-spacing:.08em;margin-top:8px;color:#fff;white-space:normal}
.pk-shield{position:absolute;inset:0;background:radial-gradient(circle at 50% 40%,#1b2540,#07080d);z-index:25;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;text-align:center;pointer-events:auto}
.pk-shield h2{font:900 clamp(26px,5vw,44px) Georgia,serif;color:#f2d27c;margin:0}.pk-shield p{opacity:.8;max-width:420px;margin:0 12px}
.pk-slide{background:rgba(11,16,26,.82);border:1px solid rgba(255,255,255,.12);border-radius:16px;padding:16px;text-align:left}
.pk-slide h3{margin:0 0 8px;font:800 20px Georgia,serif;color:#f2d27c}.pk-slide p{font-size:14px;line-height:1.6;margin:0 0 8px}
.pk-dots{display:flex;gap:6px;justify-content:center;margin:6px 0}.pk-dots i{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.25)}.pk-dots i.on{background:#f2d27c}
.pk-hist{font:500 13px/1.5 'Segoe UI';text-align:left}.pk-hist .h{font:800 12px 'Segoe UI';letter-spacing:.14em;text-transform:uppercase;color:#f2d27c;margin:10px 0 3px}.pk-hist div.l{padding:1px 0;opacity:.92}.pk-hist .l b{color:#f6e3a1}
.pk-info-pop{position:absolute;left:50%;top:30%;transform:translateX(-50%);z-index:12;width:min(320px,90vw);background:rgba(10,12,18,.95);border:1px solid #f2d27c;border-radius:14px;padding:12px 14px;text-align:left;pointer-events:auto;font-size:13px;line-height:1.5}
.pk-info-pop h4{margin:0 0 4px;font:800 16px Georgia,serif;color:#f6e3a1}.pk-info-pop .tg{font:700 11px 'Segoe UI';letter-spacing:.12em;text-transform:uppercase;opacity:.7}
.pk-err{color:#ff9a8a;font-weight:700}.pk-pl{display:flex;gap:10px;align-items:center;justify-content:center;padding:6px 10px;margin:4px 0;border-radius:10px;background:rgba(255,255,255,.06)}.pk-pl .n{opacity:.55;min-width:1.4em}.pk-pl i{font:600 11px 'Segoe UI';letter-spacing:.08em;text-transform:uppercase;color:#f2d27c;opacity:.85}
.pk-input{height:42px;border-radius:9px;background:#10151f;color:#f1ecde;border:1px solid rgba(255,255,255,.25);font:600 15px 'Segoe UI';padding:0 10px;width:100%;pointer-events:auto}
.pk-lobby{display:flex;flex-direction:column;gap:6px}
.pk-bankcard{position:relative;display:flex;align-items:center;gap:14px;min-height:84px;padding:12px 16px;border-radius:18px;background:linear-gradient(180deg,rgba(30,36,51,.95),rgba(12,15,23,.95));border:1px solid rgba(255,207,90,.4);text-align:left;box-shadow:0 8px 22px rgba(0,0,0,.4);flex-wrap:wrap}
.pk-bankcard.ready{border-color:var(--pk-green);box-shadow:0 0 0 3px rgba(47,211,138,.22),0 8px 22px rgba(0,0,0,.4)}
.pk-bankcard .coin,.pk-co .co-coin{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;flex:none;font:800 18px/1 var(--pk-disp);color:#3a2600;background:radial-gradient(circle at 50% 50%,#ffe9a8 0 34%,transparent 35%),repeating-conic-gradient(#f2b632 0 30deg,#fff3cc 30deg 45deg);box-shadow:inset 0 0 0 2px rgba(0,0,0,.15),0 2px 6px rgba(0,0,0,.6)}
.pk-bankcard .bc-tx{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1 1 150px}.pk-bankcard small{font:700 10.5px/1.3 var(--pk-sans);letter-spacing:.12em;text-transform:uppercase;color:var(--pk-sub)}
.pk-bankcard b{font:800 26px/1.05 var(--pk-disp);color:#fff;letter-spacing:-.01em}.pk-bankcard .bc-note{font:500 12.5px/1.3 var(--pk-sans);color:var(--pk-sub)}.pk-bankcard.ready .bc-note{color:#7dffb9;font-weight:700}
.pk-bankcard .bc-claim{min-height:48px;flex:1 1 100%;font-size:15px}
.pk-co{width:min(440px,92vw);display:flex;flex-direction:column;align-items:center;gap:10px;text-align:center;padding:22px 18px 18px;border-radius:22px;background:rgba(17,22,34,.94);border:1px solid var(--pk-line);box-shadow:0 18px 50px rgba(0,0,0,.6)}
.pk-co h2{margin:2px 0 0;font:800 clamp(22px,6vw,28px)/1.15 var(--pk-disp);color:#fff;letter-spacing:-.01em}.pk-co .co-sub{margin:0;font:500 14.5px/1.4 var(--pk-sans);color:var(--pk-sub)}
.pk-co .co-coin{width:56px;height:56px;font-size:22px}
.pk-co .co-bank{display:flex;flex-direction:column;align-items:center;gap:2px;width:100%;padding:12px;border-radius:16px;background:rgba(255,255,255,.05);border:1px solid rgba(255,207,90,.35)}
.pk-co .co-bank small{font:700 10.5px/1.3 var(--pk-sans);letter-spacing:.14em;text-transform:uppercase;color:var(--pk-sub)}.pk-co .co-bank b{font:800 36px/1.05 var(--pk-disp);color:#fff}.pk-co .co-bank span{font:500 12.5px var(--pk-sans);color:var(--pk-sub)}
.pk-co .co-rows{display:flex;flex-direction:column;gap:6px;width:100%}.pk-co .co-rows>div{display:flex;align-items:center;gap:10px;text-align:left;padding:9px 12px;border-radius:12px;background:rgba(255,255,255,.05);font:600 14px/1.3 var(--pk-sans);color:#e7ecf5}.pk-co .co-rows .ic{flex:none;opacity:.8;display:grid;place-items:center}
.pk-co .co-btns{display:flex;flex-direction:column;gap:8px;width:100%;margin-top:4px}.pk-co .co-btns .pk-mb{min-height:52px;width:100%;font-size:15px}.pk-co .co-btns .pk-mb.pri{min-height:58px}
.pk-co .co-foot{margin:2px 0 0;font:500 12px/1.4 var(--pk-sans);color:var(--pk-sub)}
@media (max-height:520px){.pk-co{padding:12px 14px;gap:6px}.pk-co .co-coin{display:none}.pk-co .co-bank b{font-size:26px}.pk-co .co-foot{display:none}.pk-co .co-rows{flex-direction:row}.pk-co .co-rows>div{flex:1}.pk-co .co-btns{flex-direction:row}}
@media (max-height:480px){.pk-bankcard{min-height:0;flex-direction:column;align-items:flex-start;gap:4px;padding:10px 12px}.pk-bankcard .coin{width:28px;height:28px;font-size:12px}.pk-bankcard .bc-tx{flex:none}.pk-bankcard small{font-size:9px;letter-spacing:.08em}.pk-bankcard b{font-size:22px}.pk-bankcard .bc-note{display:none}.pk-bankcard .bc-claim{min-height:44px;font-size:13px;padding:6px 10px}}
.pk-pickbank{display:inline-flex;align-items:center;gap:8px;align-self:center;padding:6px 14px;border-radius:999px;background:var(--pk-panel);border:1px solid var(--pk-line);font:600 13px var(--pk-sans);color:var(--pk-sub)}.pk-pickbank b{color:#fff;font:800 15px var(--pk-disp)}
.pk-code{font:900 clamp(36px,9vw,64px) Georgia,serif;letter-spacing:.3em;color:#f6e3a1;text-shadow:0 3px 18px rgba(0,0,0,.7);padding-left:.3em}
@media(max-width:640px){.pk-sec{padding:10px}.pk-cards{grid-template-columns:1fr 1fr;gap:6px}.pk-card{min-height:60px;padding:8px 10px}.pk-btn{min-width:84px;padding:8px 10px;font-size:13px;min-height:48px}.pk-mb{font-size:14px}.pk-rz{padding:5px 6px}}
@media(max-height:480px){.pk-logo{font-size:44px}.pk-list{flex-direction:row;flex-wrap:wrap;justify-content:center;width:min(880px,96vw);margin-top:8px}.pk-list .pk-mb{flex:1 1 240px;min-height:44px}.pk-foot{display:none}.pk-btn{min-height:42px}}
@media (prefers-reduced-motion:reduce){.pk *{transition:none!important}}
@media (max-width:420px){.pk-hud{gap:4px;padding-left:6px;padding-right:6px}.pk-hudr{gap:4px}.pk-ib{width:36px;height:36px;border-radius:10px}.pk-bank{padding:4px 8px 4px 5px;gap:6px}.pk-bank .n{font-size:17px}.pk-bank .l{display:none}.pk-bank .coin{width:22px;height:22px;font-size:10px}}
@media (max-width:640px){.pk-row{gap:5px;flex-wrap:nowrap}.pk-btn{min-width:0;flex:1 1 0;padding:6px 3px;min-height:46px;font-size:12px;letter-spacing:.02em}.pk-btn small{font-size:10px}.pk-rz{padding:4px 6px;gap:4px}.pk-rz .pre{gap:3px}.pk-rz .pre button{height:30px;padding:0 7px;font-size:11px}.pk-rz .sl{flex:1 1 100%;min-width:0}.pk-rz .st{width:30px;height:30px}.pk-rz .val{min-width:60px;font-size:16px;padding:2px 4px}.pk-dock{gap:4px}}
/* ---- hero hand, community cards, layout modes (v2: big DOM cards) ---- */
.pk{--hw:104px;--bw:84px;--dockh:128px;--cbg1:#fffdf6;--cbg2:#ece6d4;--cedge:rgba(0,0,0,.28);--cback:none}
.pk-hero{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);align-items:end;column-gap:12px;width:min(100%,980px);padding:0 8px;pointer-events:none;min-height:calc(var(--hw)*1.4 + 10px)}
.pk-hero .hp{justify-self:end;align-self:end;pointer-events:auto;min-width:0;padding-bottom:4px}
.pk-hero .hl{justify-self:start;align-self:end;min-width:0;padding-bottom:6px;display:flex;flex-direction:column;gap:6px;align-items:flex-start}
.pk-hero .hc-row{display:flex;justify-content:center;align-items:flex-end;pointer-events:auto;touch-action:manipulation;position:relative;padding:6px 4px 0;min-width:calc(var(--hw)*1.8)}
.pk-hero .hc-row.peek{cursor:pointer}
.pk-hero .hc-row .hc:nth-child(1){transform:rotate(-4deg) translateY(3px);transform-origin:70% 100%}
.pk-hero .hc-row .hc:nth-child(2){transform:rotate(4deg);margin-left:calc(var(--hw)*-.1);transform-origin:30% 100%}
.pk-hero .hc-row .hc.best{transform:translateY(-14px) scale(1.04) rotate(0)}
.pk-hero .hs{font:800 clamp(13px,calc(var(--hw)*.16),19px)/1.15 'Segoe UI',sans-serif;padding:6px 12px;border-radius:12px;background:linear-gradient(#f7e2a0,#cf9d36);color:#2a1a02;box-shadow:0 4px 14px rgba(0,0,0,.5);max-width:calc(var(--hw)*1.5);text-align:left;pointer-events:none}
.pk-hero .hs.lose{background:linear-gradient(#e9eef8,#aab6cf);color:#10182a}.pk-hero .hs.fold{background:rgba(30,34,46,.9);color:#c9d1e0}
.pk-hero .hs small{display:block;font:600 .72em 'Segoe UI';opacity:.75;margin-top:1px}
.pk-hero .hn{font:700 12px/1.2 'Segoe UI';color:#9fe0ff;text-shadow:0 2px 6px #000;max-width:calc(var(--hw)*1.5)}
.pk-hero .peekhint{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);z-index:3;white-space:nowrap;font:800 15px 'Segoe UI';padding:7px 14px;border-radius:12px;background:rgba(10,12,18,.88);border:1px solid #f2d27c;color:#f6e3a1;pointer-events:none}
.pk-hero .hp .pk-plate{min-width:92px;max-width:156px;transform:none}
.hc{position:relative;width:var(--hw);height:calc(var(--hw)*1.4);flex:none;perspective:1000px;transition:transform .28s cubic-bezier(.2,.9,.3,1.2),filter .3s,opacity .3s}
.hc .in{position:absolute;inset:0;transform-style:preserve-3d;transition:transform .42s cubic-bezier(.3,.8,.3,1)}
.hc.down .in{transform:rotateY(180deg)}
.hc .fc,.hc .bk{position:absolute;inset:0;border-radius:calc(var(--hw)*.095);backface-visibility:hidden;-webkit-backface-visibility:hidden;box-shadow:0 6px 18px rgba(0,0,0,.55),0 1px 3px rgba(0,0,0,.6)}
.hc .fc{background:linear-gradient(135deg,var(--cbg1),var(--cbg2));border:2px solid var(--cedge);overflow:hidden}
.hc .bk{transform:rotateY(180deg);background:var(--cback) center/cover no-repeat,#24324a;border:2px solid rgba(255,255,255,.55)}
.hc .cr{position:absolute;display:flex;flex-direction:column;align-items:center;line-height:.92;font:800 calc(var(--hw)*.31) Georgia,'Times New Roman',serif;letter-spacing:-.04em}
.hc .cr i{font-style:normal;font-size:.78em;letter-spacing:0;line-height:1;font-family:'Segoe UI Symbol','Apple Symbols','DejaVu Sans',sans-serif}
.hc .cr.tl{left:calc(var(--hw)*.07);top:calc(var(--hw)*.035)}
.hc .cr.br{right:calc(var(--hw)*.07);bottom:calc(var(--hw)*.035);transform:rotate(180deg)}
.hc .ct{position:absolute;left:0;right:0;top:46%;transform:translateY(-38%);display:flex;flex-direction:column;align-items:center;line-height:.95;pointer-events:none}
.hc .ct b{font:800 calc(var(--hw)*.46) Georgia,'Times New Roman',serif;letter-spacing:-.05em}
.hc .ct i{font-style:normal;font-size:calc(var(--hw)*.46);line-height:1;font-family:'Segoe UI Symbol','Apple Symbols','DejaVu Sans',sans-serif;margin-top:calc(var(--hw)*-.02)}
.hc.fl .in{animation:pkflip .55s cubic-bezier(.3,.8,.3,1) both}
@keyframes pkflip{from{transform:rotateY(180deg)}to{transform:rotateY(0)}}
.hc.dl{animation:pkdeal .5s cubic-bezier(.2,.9,.3,1) both}
@keyframes pkdeal{from{opacity:0;transform:translateY(70px) scale(.6)}to{opacity:1}}
.hc.best .fc{box-shadow:0 0 0 3px #ffd36a,0 0 26px 4px rgba(255,211,106,.85),0 6px 18px rgba(0,0,0,.55)}
.hc.dim{filter:brightness(.55) saturate(.7)}
.hc.gone{opacity:0;transform:translateY(60px) scale(.8)!important}
.pk-board{display:flex;align-items:center;justify-content:center;gap:max(4px,calc(var(--bw)*.07));pointer-events:none;padding:0 4px}
.pk-board .bs{width:var(--bw);height:calc(var(--bw)*1.4);border-radius:calc(var(--bw)*.1);border:2px dashed rgba(244,222,160,.2);flex:none;position:relative}
.pk-board .hc{--hw:var(--bw);position:absolute;left:-2px;top:-2px;width:var(--bw);height:calc(var(--bw)*1.4)}
.pk-board .hc.best{transform:translateY(-10px) scale(1.05)}
.pk-lab.boardwrap{z-index:2}
.pk-lab.boardwrap .potpill{position:absolute;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);white-space:nowrap}
.pk-lab.potpill-h{display:none}
.m-land .pk-stack{flex-direction:row;align-items:flex-end;justify-content:space-between;bottom:6px;padding:0 6px}
.m-land .pk-hero{flex:1 1 auto;width:auto;min-width:0;padding:0}
.m-land .pk-dock{width:262px;flex:none;margin-bottom:60px;padding:0;min-height:0}
.m-land .pk-status{left:auto;right:6px;top:52px;transform:none;width:262px;max-width:262px;font-size:13px}.m-land .pk-rz .pre button:last-child{display:none}.m-land .pk-rz .pre{flex-wrap:nowrap;width:100%}.m-land .pk-rz .pre button{flex:1 1 0;min-width:0;padding:0 2px}.m-land .pk-rz .sl{min-width:0;flex-wrap:nowrap}.m-land .pk-rz .val{min-width:52px}.m-land .pk-rz .st{flex:none}
.m-land .pk-rz{width:100%}
.m-land .pk-row{flex-wrap:wrap}
.m-land .pk-row .pk-btn{flex:1 1 calc(50% - 4px);min-height:44px;padding:4px 6px;font-size:13px}
.m-land .pk-hero .hs{font-size:13px;padding:5px 9px}
.m-land .pk-hero .hp .pk-plate{min-width:86px}
.m-port .pk-hero .hp .pk-plate,.m-land .pk-hero .hp .pk-plate{padding:3px 8px 3px 3px;gap:4px;min-width:0;max-width:100%}.m-port .pk-hero .hp .av,.m-land .pk-hero .hp .av{width:30px;height:30px}
.m-port .pk-hero .hp .nm,.m-land .pk-hero .hp .nm{font-size:11.5px;max-width:56px}
.pk-hud>div:first-child{min-width:0;flex:1 1 auto}.pk-info{white-space:normal;max-width:min(46vw,520px)}@media (min-width:700px){.pk-info{white-space:nowrap;max-width:none}}
.pk-hero .sitbtn{min-width:0;min-height:44px;padding:6px 10px;pointer-events:auto}
.pk-rz .pre button{min-height:40px;height:auto}
.pk-rz .st{width:44px;height:44px}
.pk-rz .val{min-height:44px;display:grid;place-items:center}
.pk-rz input[type=range]{height:44px}
@media (pointer:coarse),(max-width:760px){.pk-rz .pre button{height:44px;min-width:46px;padding:0 9px}.pk-rz .st{width:44px;height:44px}.pk-rz .val{min-height:44px}.pk-btn{min-height:52px}.pk-ib{width:44px;height:44px}}
.pk-rz input[type=range]::-webkit-slider-thumb{width:26px;height:26px}.pk-rz input[type=range]::-moz-range-thumb{width:26px;height:26px}
.pk-rz{padding:6px 8px;gap:6px 8px}
.pk-lab.amt{font-size:13px;padding:2px 9px}
@media (max-width:420px){.pk-ib{width:44px;height:44px}.pk-hud{gap:2px}.pk-hudr{gap:2px}}
@media (prefers-reduced-motion:reduce){.hc.fl .in,.hc.dl{animation:none!important}}
.pk-plate{min-width:calc(96px*var(--k,1));max-width:calc(156px*var(--k,1));padding:calc(4px*var(--k,1)) calc(10px*var(--k,1)) calc(4px*var(--k,1)) calc(4px*var(--k,1));gap:calc(6px*var(--k,1))}
.pk-plate .av{width:calc(36px*var(--k,1));height:calc(36px*var(--k,1))}
.pk-plate .nm{font-size:calc(12px*var(--k,1));max-width:calc(84px*var(--k,1))}
.pk-plate .sk{font-size:calc(14px*var(--k,1))}
.pk-plate .ac{font-size:calc(11px*var(--k,1));bottom:calc(-17px*var(--k,1))}
.pk-plate .bd i{font-size:calc(10px*var(--k,1))}
.pk-lab.amt{font-size:calc(13px*var(--k,1))}.pk-lab.pot{font-size:calc(15px*var(--k,1))}.pk-lab.hand{font-size:calc(13px*var(--k,1))}
.m-wide .pk-status{font-size:calc(17px*var(--k,1))}.m-wide .pk-status small{font-size:calc(12px*var(--k,1))}
.m-wide .pk-btn{min-height:calc(52px*var(--k,1));min-width:calc(108px*var(--k,1));font-size:calc(15px*var(--k,1))}.m-wide .pk-btn small{font-size:calc(11px*var(--k,1))}
.m-wide .pk-rz{width:min(calc(620px*var(--k,1)),96vw)}.m-wide .pk-rz .pre button{height:calc(38px*var(--k,1));font-size:calc(12px*var(--k,1))}.m-wide .pk-rz .val{font-size:calc(18px*var(--k,1));min-width:calc(74px*var(--k,1))}
.m-wide .pk-hud .pk-bank .n{font-size:calc(20px*var(--k,1))}.m-wide .pk-ib{width:calc(42px*var(--k,1));height:calc(42px*var(--k,1))}

/* ==== v3 skin (2026-12): one type system, one palette, vector cards, seat pods with clock rings, glass HUD. Overrides the rules above. ==== */
.pk,.pk-labels{--pk-sans:"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,BlinkMacSystemFont,"SF Pro Text",Roboto,"Helvetica Neue",Arial,sans-serif;--pk-disp:"Segoe UI Variable Display","Segoe UI",system-ui,-apple-system,BlinkMacSystemFont,"SF Pro Display",Roboto,"Helvetica Neue",Arial,sans-serif;--pk-text:#eef2f8;--pk-sub:#9ba7bb;--pk-line:rgba(255,255,255,.11);--pk-panel:rgba(13,17,26,.86);--pk-panel2:rgba(22,28,41,.9);--pk-gold:#ffcf5a;--pk-gold2:#f5a524;--pk-blue:#3d8bff;--pk-cyan:#4cc9ff;--pk-red:#ff4d61;--pk-green:#2fd38a}
.pk{font-family:var(--pk-sans);color:var(--pk-text);font-feature-settings:"tnum" 1,"lnum" 1}
.pk::before{background:radial-gradient(ellipse 75% 70% at 50% 50%,rgba(0,0,0,0) 55%,rgba(0,0,0,.55) 100%)}
.pk-labels{font-family:var(--pk-sans);font-feature-settings:"tnum" 1}
/* ---- cards: vector, large index, no inherited shadows (the community cards sit in the label layer whose text-shadow blurred every glyph) ---- */
.hc,.hc *{text-shadow:none}
.hc .fc{background:linear-gradient(165deg,var(--cbg1) 0%,var(--cbg1) 45%,var(--cbg2) 100%);border:1px solid var(--cedge);border-radius:calc(var(--hw)*.085);box-shadow:inset 0 1px 0 rgba(255,255,255,.55),0 10px 22px rgba(0,0,0,.42),0 2px 5px rgba(0,0,0,.35)}
.hc .bk{border-radius:calc(var(--hw)*.085);border:calc(var(--hw)*.045) solid #f3f1ea;box-shadow:0 10px 22px rgba(0,0,0,.42),0 2px 5px rgba(0,0,0,.35)}
.hc .ix{position:absolute;left:calc(var(--hw)*.07);top:calc(var(--hw)*.055);width:calc(var(--hw)*.36);display:flex;flex-direction:column;align-items:center}
.hc .ix .rk{display:block;font:800 calc(var(--hw)*.42)/.86 var(--pk-disp);letter-spacing:-.035em;white-space:nowrap}
.hc .ix .rk.two{font-size:calc(var(--hw)*.35);letter-spacing:-.1em;margin-left:-.08em}
.hc .ix .su{display:block;width:calc(var(--hw)*.25);height:calc(var(--hw)*.25);margin-top:calc(var(--hw)*.045)}
.hc .big{position:absolute;right:calc(var(--hw)*.075);bottom:calc(var(--hw)*.075);width:calc(var(--hw)*.54);height:calc(var(--hw)*.54)}
.hc .cr,.hc .ct{display:none}
.hc.best .fc{box-shadow:0 0 0 2px #fff7d6,0 0 0 5px var(--pk-gold),0 0 30px 6px rgba(255,207,90,.6),0 10px 22px rgba(0,0,0,.45)}
.hc.dim{filter:brightness(.5) saturate(.6)}
/* hole cards are staggered, not tilted: any rotation antialiases every glyph edge (measured edge acutance 0.66 with a 3 deg fan vs 1.00
   upright, DPR 2) and the owner's complaint was fuzzy cards */
.pk-hero .hc-row .hc:nth-child(1){transform:translateY(8px)}
.pk-hero .hc-row .hc:nth-child(2){transform:none}
.pk-hero .hc-row .hc.best{transform:translateY(-14px) rotate(0)}
.pk-board .hc.best{transform:translateY(-10px)}
.pk-board .bs{border:1.5px solid rgba(255,255,255,.09);background:rgba(0,0,0,.12);box-shadow:inset 0 2px 8px rgba(0,0,0,.25);border-radius:calc(var(--bw)*.085)}
.pk-board .hc{left:-1.5px;top:-1.5px}
@keyframes pkdeal{from{opacity:0;transform:translateY(-36px) scale(.82) rotate(-6deg)}to{opacity:1}}
.hc.dl{animation:pkdeal .42s cubic-bezier(.2,.9,.25,1.05) both}
.hc.fl .in{animation:pkflip .5s cubic-bezier(.3,.8,.3,1) both}
.pk-hero .hc.dl{animation-name:pkdealh}
@keyframes pkdealh{from{opacity:0;transform:translateY(80px) scale(.7)}to{opacity:1}}
/* mini cards (showdown labels, rankings sheet, deck picker) */
.mc{gap:0;min-width:28px;height:38px;padding:2px 3px;border-radius:5px;background:linear-gradient(165deg,#fffefa,#efe9da);color:#15171c;font:800 15px/1 var(--pk-disp);letter-spacing:-.03em;box-shadow:0 1px 3px rgba(0,0,0,.45),inset 0 0 0 1px rgba(0,0,0,.12);text-shadow:none}
.mc b{font:inherit}.mc .su{width:13px;height:13px;margin-top:2px}.mc i{display:none}
.dk-noir .mc{background:linear-gradient(165deg,#2b2f3b,#16181f)}.dk-parch .mc{background:linear-gradient(165deg,#f4e5c0,#dcc593)}
/* ---- projected labels: pot, bets, showdown hands ---- */
.pk-lab{font-family:var(--pk-sans);font-weight:700}
.pk-lab.boardwrap{text-shadow:none}
.pk-lab.pot{display:flex;align-items:center;gap:8px;background:linear-gradient(180deg,rgba(18,22,33,.92),rgba(9,11,17,.92));border:1px solid rgba(255,207,90,.45);border-radius:999px;padding:5px 14px 5px 6px;color:#fff;font:800 calc(17px*var(--k,1))/1 var(--pk-disp);text-shadow:none;box-shadow:0 8px 22px rgba(0,0,0,.45)}
.pk-lab.pot::before{content:"";width:calc(22px*var(--k,1));height:calc(22px*var(--k,1));border-radius:50%;flex:none;background:radial-gradient(circle at 50% 50%,#fff 0 22%,transparent 23%),repeating-conic-gradient(#e8b23a 0 30deg,#fff4d1 30deg 45deg);box-shadow:inset 0 0 0 2px rgba(0,0,0,.18),0 1px 3px rgba(0,0,0,.5)}
.pk-lab.pot small{display:block;font:700 calc(9.5px*var(--k,1))/1 var(--pk-sans);letter-spacing:.14em;color:var(--pk-gold);opacity:1;margin-bottom:2px}
.pk-lab.amt{background:rgba(9,12,18,.88);border:1px solid rgba(255,255,255,.16);color:#fff;font:800 calc(13px*var(--k,1))/1 var(--pk-disp);padding:4px 10px;border-radius:999px;text-shadow:none;box-shadow:0 4px 12px rgba(0,0,0,.4)}
.pk-lab.hand{background:linear-gradient(180deg,#ffe08a,#f5a524);color:#231400;font:800 calc(13px*var(--k,1))/1.15 var(--pk-sans);border-radius:12px;padding:5px 10px;text-shadow:none}
.pk-lab.hand.lose{background:linear-gradient(180deg,#eef2f8,#b9c4d6);color:#101826}
.pk-lab.win{font-family:var(--pk-disp);font-weight:800;color:#7dffb9}
/* ---- seat pods ---- */
.pk-plate{gap:calc(8px*var(--k,1));padding:calc(4px*var(--k,1)) calc(14px*var(--k,1)) calc(4px*var(--k,1)) calc(4px*var(--k,1));border-radius:999px;background:linear-gradient(180deg,rgba(30,36,51,.95),rgba(12,15,23,.95));border:1px solid var(--pk-line);box-shadow:0 10px 26px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.07)}
.pk-plate .avw{--ring:rgba(255,255,255,.22);--t:1;position:relative;flex:none;padding:calc(3px*var(--k,1));border-radius:50%;background:conic-gradient(var(--ring) calc(var(--t)*360deg),rgba(255,255,255,.08) 0)}
.pk-plate .avw.clk{--ring:var(--pk-cyan)}.pk-plate .avw.clk.low{--ring:var(--pk-red)}
.pk-plate.me .avw{--ring:var(--pk-gold)}.pk-plate.me .avw.clk{--ring:var(--pk-cyan)}.pk-plate.me .avw.clk.low{--ring:var(--pk-red)}
.pk-plate .av{border:2px solid #0b0e15;background:#1c2230}
.pk-plate .nm{font:600 calc(12px*var(--k,1))/1.2 var(--pk-sans);color:var(--pk-sub);letter-spacing:.01em}
.pk-plate .sk{font:800 calc(15px*var(--k,1))/1.15 var(--pk-disp);color:#fff;letter-spacing:-.01em}
.pk-plate.act{border-color:rgba(76,201,255,.75);box-shadow:0 0 0 3px rgba(76,201,255,.22),0 0 26px rgba(76,201,255,.35),0 10px 26px rgba(0,0,0,.5)}
.pk-plate.win{border-color:var(--pk-gold);box-shadow:0 0 0 3px rgba(255,207,90,.35),0 0 30px rgba(255,207,90,.55),0 10px 26px rgba(0,0,0,.5)}
.pk-plate.me{border-color:rgba(255,207,90,.55)}
.pk-plate.fold{opacity:.55;filter:saturate(.3)}
.pk-plate .bd{top:-9px;right:-4px}
.pk-plate .bd i{display:grid;place-items:center;min-width:20px;height:20px;padding:0 4px;border-radius:999px;font:800 10px/1 var(--pk-sans);background:#fff;color:#11141b;box-shadow:0 2px 6px rgba(0,0,0,.5),inset 0 0 0 2px rgba(0,0,0,.08)}
.pk-plate .bd i.sb{background:#9fd4ff;color:#06243d}.pk-plate .bd i.bb{background:#ffc46b;color:#3a2000}
.pk-plate .ac{bottom:calc(-19px*var(--k,1));border-radius:999px;padding:3px 9px;font:800 calc(10.5px*var(--k,1))/1 var(--pk-sans);letter-spacing:.06em;text-transform:uppercase;background:#1a2030;border:1px solid rgba(255,255,255,.14);color:#dfe6f2;box-shadow:0 3px 8px rgba(0,0,0,.45)}
.pk-plate .ac.raise{background:linear-gradient(180deg,#ffd877,#f5a524);border-color:transparent;color:#2a1600}
.pk-plate .ac.call{background:linear-gradient(180deg,#5aa2ff,#2f6fe0);border-color:transparent;color:#fff}
.pk-plate .ac.check{background:#263043;color:#d6deeb}
.pk-plate .ac.fold{background:#161a24;color:#8892a5}
.pk-plate .ac.allin{background:linear-gradient(180deg,#ff6b7d,#d92c45);border-color:transparent;color:#fff}
.pk-plate .tm{display:none}
@media (max-width:700px){.pk-plate{padding:3px 9px 3px 3px;gap:5px}.pk-plate .avw{padding:2.5px}.pk-plate .sk{font-size:13px}.pk-plate .nm{font-size:10.5px}}
/* ---- HUD ---- */
.pk-hud>div:first-child{flex:0 1 auto}
.pk-bank{align-self:flex-start;gap:10px;background:var(--pk-panel);border:1px solid var(--pk-line);border-radius:999px;padding:5px 16px 5px 5px;box-shadow:0 8px 22px rgba(0,0,0,.4);backdrop-filter:none}
.pk-bank .coin{width:30px;height:30px;font:800 13px/1 var(--pk-disp);color:#3a2600;background:radial-gradient(circle at 50% 50%,#ffe9a8 0 34%,transparent 35%),repeating-conic-gradient(#f2b632 0 30deg,#fff3cc 30deg 45deg);box-shadow:inset 0 0 0 2px rgba(0,0,0,.15),0 2px 6px rgba(0,0,0,.6)}
.pk-bank .n{font:800 20px/1 var(--pk-disp);color:#fff;letter-spacing:-.01em}
.pk-bank .l{font:700 9.5px/1.3 var(--pk-sans);letter-spacing:.14em;color:var(--pk-sub);opacity:1}
.pk-bank .d{font:800 14px var(--pk-disp)}.pk-bank .d.up{color:#59f0a6}.pk-bank .d.down{color:#ff8592}
.pk-info{color:var(--pk-sub);font:600 11.5px/1.4 var(--pk-sans);letter-spacing:.03em;margin:6px 0 0 6px;opacity:1}.pk-info b{color:#fff}
.pk-ib{border-radius:50%;background:var(--pk-panel);border:1px solid var(--pk-line);color:#dfe6f2;font:800 17px/1 var(--pk-disp);box-shadow:0 6px 16px rgba(0,0,0,.35);backdrop-filter:none;min-width:44px;min-height:44px}
.pk-ib:hover{border-color:rgba(255,255,255,.35);color:#fff}.pk-ib.on{background:rgba(47,211,138,.22);border-color:var(--pk-green);color:#7dffb9}
.m-wide .pk-ib{width:calc(44px*var(--k,1));height:calc(44px*var(--k,1))}
.pk-status{font-family:var(--pk-disp);font-weight:700;letter-spacing:.005em;text-shadow:0 2px 10px rgba(0,0,0,.85)}
.pk-status small{font-family:var(--pk-sans);color:#c6cfdd;opacity:1}
/* ---- action dock ---- */
.pk-btn{border-radius:16px;border:1px solid rgba(255,255,255,.14);background:linear-gradient(180deg,#2a3245,#171c28);color:#fff;font:800 15px/1.1 var(--pk-disp);letter-spacing:.06em;box-shadow:0 10px 24px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.1);min-height:56px}
.pk-btn small{font:700 12px/1 var(--pk-sans);letter-spacing:.02em;opacity:.85;margin-top:3px}
.pk-btn:hover,.pk-btn.focus{border-color:rgba(255,255,255,.4);transform:translateY(-1px)}
.pk-btn.danger{background:linear-gradient(180deg,#30202a,#1b1218);border-color:rgba(255,77,97,.55);color:#ff8a98}
.pk-btn.danger:hover{background:linear-gradient(180deg,#432330,#26151d)}
.pk-btn[data-act="a:check"],.pk-btn[data-act="a:call"]{background:linear-gradient(180deg,#4d95ff,#2563eb);border-color:rgba(160,200,255,.55);color:#fff}
.pk-btn.pri{background:linear-gradient(180deg,#ffd877,#f5a524);border-color:rgba(255,236,180,.8);color:#241400;box-shadow:0 10px 26px rgba(245,165,36,.35),inset 0 1px 0 rgba(255,255,255,.45)}
.pk-btn.go{background:linear-gradient(180deg,#ff6b7d,#d92c45);border-color:rgba(255,190,198,.7);color:#fff;box-shadow:0 10px 26px rgba(217,44,69,.35)}
.pk-btn:focus-visible{outline:3px solid #fff;outline-offset:2px}
.pk-timer{height:4px;border-radius:2px;background:rgba(255,255,255,.12)}.pk-timer i{background:linear-gradient(90deg,var(--pk-cyan),#7ee0ff)}.pk-timer i.low{background:var(--pk-red)}
.pk-rz{background:var(--pk-panel);border:1px solid var(--pk-line);border-radius:18px;padding:8px 10px;gap:8px;box-shadow:0 12px 30px rgba(0,0,0,.45);backdrop-filter:blur(8px)}
.pk-rz.warn{border-color:rgba(255,207,90,.7)}
.pk-rz .pre button{border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.06);color:#e7ecf5;font:700 12.5px/1 var(--pk-sans);letter-spacing:.02em;min-height:40px}
.pk-rz .pre button:hover,.pk-rz .pre button.on{border-color:var(--pk-gold);background:rgba(255,207,90,.16);color:#fff}
.pk-rz .st{border-radius:50%;border:1px solid rgba(255,255,255,.18);background:rgba(255,255,255,.07);font:700 22px/1 var(--pk-sans);color:#fff;width:44px;height:44px;flex:none}
.pk-rz input[type=range]{-webkit-appearance:none;appearance:none;background:transparent;height:44px;--p:0%}
.pk-rz input[type=range]::-webkit-slider-runnable-track{height:8px;border-radius:4px;background:linear-gradient(90deg,var(--pk-gold) 0 var(--p),rgba(255,255,255,.14) var(--p) 100%)}
.pk-rz input[type=range]::-moz-range-track{height:8px;border-radius:4px;background:linear-gradient(90deg,var(--pk-gold) 0 var(--p),rgba(255,255,255,.14) var(--p) 100%)}
.pk-rz input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;width:26px;height:26px;margin-top:-9px;border-radius:50%;background:#fff;border:3px solid var(--pk-gold2);box-shadow:0 2px 8px rgba(0,0,0,.5)}
.pk-rz input[type=range]::-moz-range-thumb{width:22px;height:22px;border-radius:50%;background:#fff;border:3px solid var(--pk-gold2)}
.pk-rz .val{width:96px;min-width:84px;height:44px;min-height:44px;padding:0 10px;border-radius:12px;border:1.5px solid rgba(255,255,255,.2);background:rgba(0,0,0,.45);color:#fff;font:800 18px/1 var(--pk-disp);text-align:center;outline:none;pointer-events:auto;user-select:text;-webkit-user-select:text;caret-color:var(--pk-gold)}
.pk-rz .val:focus{border-color:var(--pk-gold);box-shadow:0 0 0 3px rgba(255,207,90,.25)}
.pk-rz .rzmsg{flex:1 1 100%;text-align:center;font:600 12.5px/1.3 var(--pk-sans);color:var(--pk-gold);min-height:0}
.pk-rz .rzmsg:empty{display:none}
.m-wide .pk-rz .val{font-size:calc(18px*var(--k,1));width:calc(104px*var(--k,1))}
@media (max-width:640px){.pk-rz .val{width:78px;min-width:70px;font-size:16px}.pk-rz .st{width:44px;height:44px}.pk-rz .pre button{min-height:44px;height:44px}.pk-btn{min-height:52px;border-radius:14px}}
.m-land .pk-rz .val{width:70px;min-width:64px}
/* ---- helper, toasts, banners ---- */
.pk-adv{background:var(--pk-panel);border:1px solid rgba(47,211,138,.4);border-radius:14px;font-family:var(--pk-sans)}
.pk-adv .sg{font:800 14px var(--pk-disp);color:#7dffb9}.pk-adv b{color:#7dffb9}
.pk-toast{background:var(--pk-panel2);border:1px solid rgba(255,255,255,.16);border-radius:999px;padding:10px 20px;font:700 14.5px/1.3 var(--pk-sans);box-shadow:0 12px 30px rgba(0,0,0,.5)}
.pk-banner{font:900 clamp(30px,5.6vw,60px)/1 var(--pk-disp);letter-spacing:-.01em;color:#fff;text-shadow:0 0 34px rgba(255,207,90,.65),0 4px 14px rgba(0,0,0,.8)}
.pk-banner{padding:.32em .7em .38em;border-radius:22px;background:radial-gradient(ellipse at 50% 40%,rgba(14,18,28,.92),rgba(8,10,16,.86));border:1px solid rgba(255,207,90,.45);box-shadow:0 18px 50px rgba(0,0,0,.6)}
.pk-banner.lose{border-color:rgba(255,77,97,.4)}
.pk-banner{z-index:6}   /* above the projected label layer (z 4): on a phone the board and showdown labels were drawn over the result */
.pk-banner.lose{color:#ffd0d6;text-shadow:0 0 28px rgba(255,77,97,.5),0 4px 14px rgba(0,0,0,.8)}
.pk-banner small{font:700 clamp(13px,2vw,19px)/1.3 var(--pk-sans);letter-spacing:.02em;color:#dfe6f2}
.pk-info-pop{background:var(--pk-panel2);border:1px solid rgba(255,255,255,.16);border-radius:16px}.pk-info-pop h4{font:800 17px var(--pk-disp);color:#fff}
.pk-shield h2{font:900 clamp(26px,5vw,44px)/1.1 var(--pk-disp);color:#fff}
/* ---- menus and sheets ---- */
.pk-m{background:radial-gradient(ellipse 80% 70% at 50% 40%,rgba(5,7,12,.38),rgba(3,4,8,.86) 72%)}
.pk-m.solid{background:linear-gradient(180deg,rgba(10,13,21,.97),rgba(5,6,11,.985))}
.pk-h{font:800 clamp(24px,3.6vw,34px)/1.1 var(--pk-disp);letter-spacing:-.01em;color:#fff;text-shadow:none;margin:4px 0 10px}
.pk-brand{display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:max(1vh,4px)}
.pk-brand .suits{display:flex;gap:10px}.pk-brand .suits .su{width:clamp(16px,2.2vw,22px);height:clamp(16px,2.2vw,22px)}.pk-brand .suits .s0,.pk-brand .suits .s3{color:#e9edf5}.pk-brand .suits .s1,.pk-brand .suits .s2{color:var(--pk-red)}
.pk-logo{font:900 clamp(48px,9vw,96px)/.95 var(--pk-disp);letter-spacing:-.02em;background:linear-gradient(180deg,#ffffff 0%,#ffe7a3 55%,#f5b236 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 6px 24px rgba(0,0,0,.7));margin:0}
.pk-tagline{font:700 clamp(11px,1.4vw,13px)/1 var(--pk-sans);letter-spacing:.34em;color:#c9d2e1;opacity:1;margin-top:4px;text-shadow:0 2px 10px #000;padding-left:.34em}
.pk-modes{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;width:min(760px,94vw);margin-top:clamp(14px,3vh,28px)}
.pk-modes .pk-mb{flex-direction:row;justify-content:flex-start;text-align:left;gap:14px;min-height:84px;padding:14px 16px;border-radius:18px;letter-spacing:.01em;text-transform:none;font:800 18px/1.15 var(--pk-disp)}
.pk-modes .pk-mb .ico{display:grid;place-items:center;width:46px;height:46px;border-radius:14px;flex:none;background:rgba(255,255,255,.08);border:1px solid rgba(255,255,255,.12)}
.pk-modes .pk-mb small{font:500 12.5px/1.3 var(--pk-sans);opacity:.8;margin-top:4px;text-transform:none;letter-spacing:0}
.pk-modes .pk-mb.pri .ico{background:rgba(0,0,0,.14);border-color:rgba(0,0,0,.12)}
.pk-minor{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;width:min(760px,94vw);margin-top:12px}
.pk-minor .pk-mb{min-height:48px;padding:8px 10px;border-radius:14px;font:700 13px/1.15 var(--pk-sans);letter-spacing:.02em;text-transform:none;gap:8px}
.pk-mb{border-radius:14px;border:1px solid rgba(255,255,255,.12);background:linear-gradient(180deg,rgba(30,36,51,.9),rgba(16,20,30,.9));color:#eef2f8;font:700 15px/1.1 var(--pk-sans);letter-spacing:.02em;text-transform:none;box-shadow:0 8px 22px rgba(0,0,0,.35)}
.pk-mb:hover,.pk-mb.focus{background:linear-gradient(180deg,rgba(42,50,70,.95),rgba(22,27,40,.95));border-color:rgba(255,255,255,.32)}
.pk-mb.pri{background:linear-gradient(180deg,#ffd877,#f5a524);color:#241400;border-color:rgba(255,236,180,.85);box-shadow:0 12px 30px rgba(245,165,36,.3),inset 0 1px 0 rgba(255,255,255,.45);font-size:17px}
.pk-mb.net{background:linear-gradient(180deg,#5aa2ff,#2f6fe0);color:#fff;border-color:rgba(170,205,255,.6)}
.pk-mb small{font-family:var(--pk-sans)}
.pk-foot{color:var(--pk-sub);opacity:1;font:500 12.5px/1.5 var(--pk-sans)}.pk-foot b{color:#fff}
.pk-sec{background:rgba(20,25,37,.82);border:1px solid var(--pk-line);border-radius:16px}
.pk-sec>.l{font:700 11px/1 var(--pk-sans);letter-spacing:.16em;color:var(--pk-sub);opacity:1}
.pk-card{border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04)}.pk-card.on{border-color:var(--pk-gold);background:rgba(255,207,90,.12)}
.pk-seg button{border-radius:999px;border:1px solid rgba(255,255,255,.14);min-height:44px;font:700 13px var(--pk-sans)}.pk-seg button.on{border-color:var(--pk-gold);background:rgba(255,207,90,.16)}
.pk-tg{width:52px;height:30px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.16)}.pk-tg::after{top:3px;left:3px;width:22px;height:22px;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}.pk-tg.on{background:var(--pk-green);border-color:var(--pk-green)}.pk-tg.on::after{left:25px;background:#fff}
.pk-r input[type=range]{accent-color:var(--pk-gold)}
.pk-slide{background:rgba(20,25,37,.86);border:1px solid var(--pk-line);border-radius:18px}.pk-slide h3{font:800 20px var(--pk-disp);color:#fff}
.pk-hist .h{color:var(--pk-gold);font-family:var(--pk-sans)}.pk-hist .l b{color:#fff}
.pk-code{font:900 clamp(36px,9vw,64px)/1 var(--pk-disp);color:#fff}
.pk-dots i.on{background:var(--pk-gold)}
@media (max-width:640px){.pk-modes{grid-template-columns:1fr;gap:8px}.pk-modes .pk-mb{min-height:64px;padding:10px 12px;font-size:16px}.pk-modes .pk-mb .ico{width:40px;height:40px}.pk-minor{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-height:600px) and (min-width:641px){.pk-modes .pk-mb{min-height:64px}.pk-logo{font-size:52px}}
@media (max-height:480px){.pk-modes{grid-template-columns:repeat(4,minmax(0,1fr));margin-top:8px}.pk-modes .pk-mb{min-height:56px;flex-direction:column;align-items:flex-start;gap:6px}.pk-modes .pk-mb small{display:none}.pk-minor{grid-template-columns:repeat(6,minmax(0,1fr))}}
/* portrait phones: the action chip rides ABOVE the plate (below it, it ran into the community cards and the action dock); D / SB / BB move left */
.pkm-port .pk-plate .ac,.m-port .pk-plate .ac{bottom:auto;top:-15px;left:auto;right:-4px;transform:none;font-size:9.5px;padding:3px 7px}
.pkm-port .pk-plate .bd,.m-port .pk-plate .bd{right:auto;left:-6px;top:-9px}
.m-port .pk-hero .hl{align-self:center;padding-bottom:0}
.m-port .pk-hero .hs{max-width:100%;font-size:12.5px;line-height:1.2;padding:6px 8px;border-radius:10px}
/* portrait: the hero's plate column beside the big hole cards is ~70 px on a 390 px phone; a side-by-side plate (avatar + name) is ~85 px
   and ran 6 px off the left edge, so there the plate stacks: avatar on top, name and stack under it */
.m-port .pk-hero .hp .pk-plate{flex-direction:column;align-items:center;text-align:center;gap:2px;padding:5px 7px 6px;border-radius:18px;min-width:0}
.m-port .pk-hero .hp .pk-plate > div:last-child{align-items:center}
/* 8-9 seats on a portrait screen: compact seat plates (smaller avatar, name, stack and action chip) so the ring of plates fits a phone */
.pkm-crowd .pk-lab.plate{--k:.8}
.pkm-crowd .pk-lab.plate .pk-plate{padding:2px 7px 2px 2px;gap:4px;min-width:0}
.pkm-crowd .pk-lab.plate .pk-plate .avw{padding:2px}
.pkm-crowd .pk-lab.plate .pk-plate .nm{font-size:9.5px;max-width:58px;overflow:hidden;text-overflow:ellipsis}
.pkm-crowd .pk-lab.plate .pk-plate .sk{font-size:12px}
.pkm-crowd .pk-lab.plate .pk-plate .ac{top:-12px;font-size:8.5px;padding:2px 6px}
/* ---- low-time warning on your own clock, thinking dots on an opponent who is deciding (2026-12) ---- */
@keyframes pkpulse{0%,100%{box-shadow:0 0 0 0 rgba(255,176,32,.0)}50%{box-shadow:0 0 0 calc(5px*var(--k,1)) rgba(255,176,32,.45)}}
@keyframes pkpulser{0%,100%{box-shadow:0 0 0 0 rgba(255,77,97,0)}50%{box-shadow:0 0 0 calc(6px*var(--k,1)) rgba(255,77,97,.6)}}
.pk-plate .avw.clk.amber,.pk-plate.me .avw.clk.amber{--ring:#ffb020;animation:pkpulse 1s ease-in-out infinite}
.pk-plate .avw.clk.low,.pk-plate.me .avw.clk.low{--ring:var(--pk-red);animation:pkpulser .5s ease-in-out infinite}
.pk-status.warn{color:#ffc94d}.pk-status.urgent{color:#ff8a98}
.pk-timer i.amber{background:#ffb020}
.pk-plate .thk{position:absolute;left:calc(26px*var(--k,1));bottom:calc(-7px*var(--k,1));display:flex;gap:3px;padding:3px 6px;border-radius:999px;background:#1a2030;border:1px solid rgba(76,201,255,.55);box-shadow:0 2px 6px rgba(0,0,0,.5)}
.pk-plate .thk i{width:6px;height:6px;border-radius:50%;background:var(--pk-cyan);animation:pkdot 1.1s ease-in-out infinite}
.pk-plate .thk i:nth-child(2){animation-delay:.18s}.pk-plate .thk i:nth-child(3){animation-delay:.36s}
@keyframes pkdot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}
@media (prefers-reduced-motion:reduce){.pk-plate .avw.clk.amber,.pk-plate .avw.clk.low,.pk-plate .thk i{animation:none}}
/* ---- avatar picker (Settings and the menu profile chip) ---- */
.pk-prof{display:flex;align-items:center;gap:10px;min-height:48px;padding:4px 16px 4px 4px;border-radius:999px;border:1px solid var(--pk-line);background:var(--pk-panel);color:var(--pk-text);font:700 13.5px/1.2 var(--pk-sans);margin-top:10px}
.pk-prof .av{width:40px;height:40px;border-radius:50%;overflow:hidden;border:2px solid var(--pk-gold);flex:none}.pk-prof .av svg{display:block;width:100%;height:100%}
.pk-prof small{display:block;font:500 11.5px var(--pk-sans);color:var(--pk-sub)}
.pk-prof:hover,.pk-prof.focus{border-color:rgba(255,255,255,.35)}
.pk-avp{display:flex;align-items:center;gap:14px;margin-bottom:10px}.pk-avp .av{width:84px;height:84px;border-radius:50%;overflow:hidden;border:3px solid var(--pk-gold);flex:none;box-shadow:0 8px 22px rgba(0,0,0,.45)}.pk-avp .av svg{display:block;width:100%;height:100%}
.pk-avp b{font:800 18px var(--pk-disp);color:#fff;display:block}.pk-avp span{color:var(--pk-sub);font:500 13px var(--pk-sans)}
.pk-avg{display:grid;grid-template-columns:repeat(auto-fill,minmax(62px,1fr));gap:10px}
.pk-avg button{position:relative;display:flex;flex-direction:column;align-items:center;gap:4px;min-height:44px;min-width:44px;padding:6px 2px;border-radius:14px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.03);color:var(--pk-sub);font:600 11px/1.1 var(--pk-sans)}
.pk-avg button .av{width:48px;height:48px;border-radius:50%;overflow:hidden;border:2px solid rgba(255,255,255,.15)}.pk-avg button .av svg{display:block;width:100%;height:100%}
.pk-avg button:hover,.pk-avg button.focus,.pk-avg button:focus-visible{border-color:rgba(255,255,255,.4);color:#fff;outline:none}
.pk-avg button.on{border-color:var(--pk-gold);background:rgba(255,207,90,.14);color:#fff}.pk-avg button.on .av{border-color:var(--pk-gold)}
.pk-avg button.on::after{content:"";position:absolute;top:4px;right:6px;width:16px;height:16px;border-radius:50%;background:var(--pk-gold) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Cpath d='M4 8.5l2.6 2.5L12 5.5' fill='none' stroke='%23241400' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'/%3E%3C/svg%3E") center/100% no-repeat}
.pk-r .pk-avr{display:flex;align-items:center;gap:10px}.pk-r .pk-avr .av{width:44px;height:44px;border-radius:50%;overflow:hidden;border:2px solid var(--pk-gold)}.pk-r .pk-avr .av svg{display:block;width:100%;height:100%}
`;

export function createUI({ parent, prefs, save, hooks }) {
  const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
  const root = document.createElement("div"); root.className = "pk"; parent.appendChild(root);
  function el(tag, cls, html) { const e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }
  const deckCls = (d) => ({ four: " q", noir: " dk-noir", parchment: " dk-parch" }[d] || ""); const q4 = () => deckCls(prefs.deck || (prefs.fourColor ? "four" : "classic"));
  const miniCard = (id) => { const Ev = E(), r = Ev.rankOf(id), s = Ev.suitOf(id); return '<span class="mc s' + s + '" role="img" aria-label="' + Ev.cardName(id) + '"><b>' + ({ 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" }[r] || r) + "</b>" + suitSvg(s) + "</span>"; };
  const miniCards = (ids) => '<span class="' + q4().trim() + '">' + ids.map(miniCard).join("") + "</span>";

  // ---------- HUD ----------
  const hud = el("div", "pk-hud", '<div><div class="pk-bank"><div class="coin">$</div><div><div class="n" data-bal>0</div><div class="l" data-ball>play chips</div></div><div class="d" data-delta></div></div><div class="pk-info" data-info></div></div><div class="pk-hudr"><button class="pk-ib" data-act="hint" aria-label="Learner helper" title="Learner helper (T)">' + ic("bulb") + '</button><button class="pk-ib" data-act="hist" aria-label="Hand history" title="Hand history (Y)">' + ic("hist") + '</button><button class="pk-ib" data-act="rules" aria-label="How to play" title="How to play (H)">?</button><button class="pk-ib" data-act="cheat" aria-label="Hand rankings" title="Hand rankings (R)">' + ic("list") + '</button><button class="pk-ib" data-act="pause" aria-label="Menu" title="Menu (Esc)">' + ic("menu") + "</button></div>");
  const status = el("div", "pk-status"), dock = el("div", "pk-dock"), adv = el("div", "pk-adv"), banner = el("div", "pk-banner"), toast = el("div", "pk-toast");
  adv.style.display = "none"; hud.style.display = "none"; status.style.display = "none";
  const stack = el("div", "pk-stack"), hero = el("div", "pk-hero", '<div class="hp" data-hp></div><div class="hc-row" data-hrow></div><div class="hl" data-hl></div>');
  stack.append(hero, dock); stack.style.display = "none";
  root.append(hud, status, stack, adv, banner, toast);
  const balEl = hud.querySelector("[data-bal]"), deltaEl = hud.querySelector("[data-delta]"), infoEl = hud.querySelector("[data-info]"), hintBtn = hud.querySelector('[data-act="hint"]');
  let shownBal = null, balAnim = null;
  function setBalance(n, delta, label) {
    if (label) hud.querySelector("[data-ball]").textContent = label;
    if (shownBal == null) { shownBal = n; balEl.textContent = fmt(n); }
    cancelAnimationFrame(balAnim); const from = shownBal, t0 = performance.now(), dur = prefs.reducedMotion ? 1 : 600;
    const step = (t) => { const k = Math.min(1, (t - t0) / dur); shownBal = from + (n - from) * (1 - Math.pow(1 - k, 3)); balEl.textContent = fmt(shownBal); if (k < 1) balAnim = requestAnimationFrame(step); else { shownBal = n; balEl.textContent = fmt(n); } }; balAnim = requestAnimationFrame(step);
    if (delta) { deltaEl.textContent = (delta > 0 ? "+" : "") + fmt(delta); deltaEl.className = "d " + (delta > 0 ? "up" : "down"); deltaEl.style.opacity = 1; clearTimeout(setBalance._t); setBalance._t = setTimeout(() => { deltaEl.style.opacity = 0; }, 2600); }
  }
  const setInfo = (html) => { infoEl.innerHTML = html || ""; };
  function setStatus(t, sub, cls) { status.style.display = t ? "" : "none"; status.className = "pk-status" + (cls ? " " + cls : ""); status.innerHTML = esc(t || "") + (sub ? "<small>" + esc(sub) + "</small>" : ""); }
  function showHud(on) { hud.style.display = on ? "" : "none"; stack.style.display = on ? "" : "none"; boardEl.style.display = on ? "" : "none"; if (!on) { status.style.display = "none"; dock.innerHTML = ""; adv.style.display = "none"; clearHero(); clearBoard(); } }
  /** where a two-line status line ends, whether or not one is showing: the table is sized around this, so that it does not re-zoom
   *  every time the line appears or goes (measured and put back in the same frame, nothing is painted in between) */
  function statusBottom() {
    const d = status.style.display, html = status.innerHTML; status.style.display = ""; status.innerHTML = "&nbsp;<small>&nbsp;</small>";
    const b = status.getBoundingClientRect().bottom; status.style.display = d; status.innerHTML = html; return b;
  }
  function showBanner(text, kind, sub, ms) { banner.className = "pk-banner" + (kind === "lose" ? " lose" : ""); banner.innerHTML = esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : ""); void banner.offsetWidth; banner.classList.add("on"); clearTimeout(showBanner._t); showBanner._t = setTimeout(() => banner.classList.remove("on"), ms || 2300); }
  function showToast(t, ms) { toast.textContent = t; toast.classList.add("on"); clearTimeout(showToast._t); showToast._t = setTimeout(() => toast.classList.remove("on"), ms || 2600); }
  function setHintOn(on) { hintBtn.classList.toggle("on", !!on); if (!on) { adv.style.display = "none"; } }
  function setAdvisor(a) {
    if (!a) { adv.style.display = "none"; return; }
    const eq = a.equity == null ? null : Math.round(a.equity * 100), fold = /^Fold/.test(a.suggestion);
    adv.style.display = ""; adv.className = "pk-adv" + (fold ? " fold" : "");
    adv.innerHTML = '<span class="sg">Suggestion: ' + esc(a.suggestion) + "</span>" + (a.hand ? "<b>" + esc(a.hand.name) + "</b><br>" : "<b>" + esc(a.label) + "</b> (top " + Math.max(1, Math.round(a.pct * 100)) + "% hand)<br>")
      + (eq != null ? 'Win chance about <b>' + eq + '%</b><div class="bar"><i style="width:' + eq + '%"></i></div>' : "")
      + (a.toCall > 0 ? "Pot odds: you need <b>" + Math.round(a.potOdds * 100) + "%</b> to call<br>" : "") + (a.outs ? "Outs: <b>" + a.outs + "</b><br>" : "") + '<span style="opacity:.8">' + esc(a.reason || "") + "</span>";
  }

  // ---------- hero hand + community cards (big DOM cards, readable on every viewport) ----------
  const RKL = { 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A" };
  let LOOK = { deck: { bg: ["#fffdf6", "#ece6d4"], edge: "rgba(0,0,0,.28)", ink: ["#15171c", "#c4252f", "#c4252f", "#15171c"] }, back: "" };
  const hrow = hero.querySelector("[data-hrow]"), hpl = hero.querySelector("[data-hp]"), hlab = hero.querySelector("[data-hl]");
  const boardEl = el("div", "pk-board", [0, 1, 2, 3, 4].map(() => '<div class="bs"></div>').join("")); boardEl.style.display = "none";
  const H = { sit: false, ids: null, down: false, peekable: false, name: "", label: "", labelCls: "", hint: false, best: null, state: null }, B = { ids: [null, null, null, null, null], best: null };
  function cardEl(id, cls) {
    const Ev = E(), r = Ev.rankOf(id), s = Ev.suitOf(id), L = RKL[r] || String(r), g = SUIT_GLYPH[s], col = LOOK.deck.ink[s];
    // v3 face (modern large-index layout): big rank + suit in the top-left corner, one large suit pip bottom-right.
    // All vector (text + SVG), sized from the card width, so it is sharp at every size and DPR.
    const d = el("div", "hc " + (cls || ""), '<div class="in"><div class="fc s' + s + '" style="color:' + col + '"><span class="ix" data-ix>' + '<b class="rk' + (L.length > 1 ? " two" : "") + '">' + L + "</b>" + suitSvg(s, "su") + "</span>" + suitSvg(s, "big") + '</div><div class="bk"></div></div>');
    void g;
    d.dataset.id = id; d.setAttribute("role", "img"); d.setAttribute("aria-label", Ev.cardName(id)); return d;
  }
  const setVar = (k, v) => { root.style.setProperty(k, v); boardEl.style.setProperty(k, v); parent.style.setProperty(k, v); };   // the board lives in the table label layer, outside .pk
  function setLook(deckStyle, backUrl) {
    if (deckStyle) LOOK.deck = deckStyle; if (backUrl != null) LOOK.back = backUrl;
    setVar("--cbg1", LOOK.deck.bg[0]); setVar("--cbg2", LOOK.deck.bg[1]); setVar("--cedge", LOOK.deck.edge); setVar("--cback", LOOK.back ? "url(" + LOOK.back + ")" : "none");
    if (H.ids) renderHero(false); renderBoard(false);
  }
  function renderHero(animate) {
    hrow.innerHTML = ""; hrow.classList.toggle("peek", !!H.peekable);
    if (H.ids) {
      H.ids.forEach((id, i) => { const c = cardEl(id, (H.down ? "down " : "") + (animate ? "dl " : "") + (H.best && H.best.has(id) ? "best " : H.best ? "dim " : "") + (H.state === "fold" ? "dim " : "")); if (animate) c.style.animationDelay = i * 0.12 + "s"; if (animate && !H.down) { c.classList.add("fl"); c.querySelector(".in").style.animationDelay = (0.25 + i * 0.12) + "s"; } hrow.appendChild(c); });
      if (H.down && H.hint) hrow.appendChild(el("div", "peekhint", "Tap your cards to peek"));
    } else { hrow.appendChild(el("div", "hc", "")).style.visibility = "hidden"; }
    renderHeroLabel();
  }
  function renderHeroLabel() {
    hlab.innerHTML = (H.sit ? '<button class="pk-btn pri sitbtn" data-act="rejoin">I am back<small>Sitting out</small></button>' : "") + (H.name ? '<div class="hn">' + esc(H.name) + "</div>" : "") + (H.label ? '<div class="hs ' + H.labelCls + '">' + H.label + "</div>" : "");
  }
  /** show my two hole cards. o: {ids, down (face down, tap to peek), peekable, name, hint} */
  function setHero(o) {
    H.ids = o.ids ? o.ids.slice() : null; H.down = !!o.down; H.peekable = !!o.peekable; H.name = o.name || ""; H.hint = !!o.hint; H.best = null; H.state = null; H.labelCls = ""; H.label = o.label || "";
    renderHero(true);
  }
  function clearHero() { H.ids = null; H.down = false; H.peekable = false; H.name = ""; H.label = ""; H.best = null; H.state = null; hrow.innerHTML = ""; hrow.appendChild(el("div", "hc", "")).style.visibility = "hidden"; hrow.classList.remove("peek"); renderHeroLabel(); }
  function setHeroLabel(text, cls, sub) { H.label = text ? esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : "") : ""; H.labelCls = cls || ""; renderHeroLabel(); }
  function heroPeek(on) { if (!H.ids) return; H.down = on == null ? !H.down : !on; hrow.querySelectorAll(".hc").forEach((c) => c.classList.toggle("down", H.down)); const ph = hrow.querySelector(".peekhint"); if (ph) ph.style.display = H.down ? "" : "none"; }
  /** showdown: which of my cards are in the best five (null = no highlight); state "fold" dims them */
  function setHeroResult(best, state) { H.best = best ? new Set(best) : null; H.state = state || null; hrow.querySelectorAll(".hc").forEach((c) => { const id = +c.dataset.id; c.classList.toggle("best", !!(H.best && H.best.has(id))); c.classList.toggle("dim", !!((H.best && !H.best.has(id)) || state === "fold")); c.classList.remove("down"); }); H.down = false; const ph = hrow.querySelector(".peekhint"); if (ph) ph.remove(); }
  function setHeroSit(on) { H.sit = !!on; renderHeroLabel(); }
  function setHeroPlate(html) { hpl.innerHTML = html || ""; }
  hrow.addEventListener("click", () => { if (H.peekable && H.ids) heroPeek(); });
  function renderBoard(animate, fromIdx) {
    const slots = boardEl.querySelectorAll(".bs");
    slots.forEach((sl, i) => {
      const id = B.ids[i], cur = sl.firstElementChild;
      if (id == null) { if (cur) cur.remove(); return; }
      if (cur && +cur.dataset.id === id && !animate) { cur.classList.toggle("best", !!(B.best && B.best.has(id))); cur.classList.toggle("dim", !!(B.best && !B.best.has(id))); return; }
      if (cur && +cur.dataset.id === id) return;
      if (cur) cur.remove();
      const c = cardEl(id, (animate ? "dl fl " : "") + (B.best ? (B.best.has(id) ? "best " : "dim ") : ""));
      if (animate) { const d = Math.max(0, i - (fromIdx || 0)) * 0.13; c.style.animationDelay = d + "s"; c.querySelector(".in").style.animationDelay = (d + 0.22) + "s"; }
      sl.appendChild(c);
    });
  }
  /** community cards: ids = array of 0..5 card ids (shown so far). New ones deal in with a flip. */
  function setBoard(ids) { const from = B.ids.findIndex((x) => x == null); B.ids = [0, 1, 2, 3, 4].map((i) => (ids[i] != null ? ids[i] : null)); renderBoard(true, from < 0 ? 5 : from); }
  function setBoardResult(best) { B.best = best ? new Set(best) : null; renderBoard(false); }
  function clearBoard() { B.ids = [null, null, null, null, null]; B.best = null; renderBoard(false); }
  /** pick the layout mode and the card sizes from the viewport; returns {mode, hw, bw} */
  function setLayout(w, h) {
    const portrait = w / h < 0.95, land = !portrait && h < 520, mode = portrait ? "port" : land ? "land" : "wide";
    let hw, bw, dockh;
    if (mode === "wide") { hw = Math.min(w * 0.088, h * 0.15, 156); bw = Math.min(w * 0.07, h * 0.118, 124); dockh = Math.round((h < 640 ? 112 : 126) * Math.max(1, Math.min(1.4, Math.min(w / 1280, h / 720)))); }
    else if (mode === "port") { hw = Math.min(w * 0.27, h * 0.14, 140); bw = Math.min(w * 0.168, h * 0.085, 96); dockh = w < 480 ? 170 : 134; }
    else { hw = Math.min(w * 0.09, h * 0.2); bw = Math.min(w * 0.065, h * 0.135); dockh = 0; }
    hw = Math.max(64, Math.round(hw)); bw = Math.max(46, Math.round(bw)); const k = mode === "wide" ? Math.max(1, Math.min(1.4, Math.min(w / 1280, h / 720))) : mode === "port" ? (w < 480 ? 0.92 : 1.1) : 0.9; setVar("--k", k.toFixed(3));
    setVar("--hw", hw + "px"); setVar("--bw", bw + "px"); setVar("--dockh", dockh + "px");
    root.classList.remove("m-wide", "m-port", "m-land"); root.classList.add("m-" + mode);
    parent.classList.remove("pkm-wide", "pkm-port", "pkm-land"); parent.classList.add("pkm-" + mode);   // seat plates live in the label layer, outside .pk
    return { mode, hw, bw };
  }

  // ---------- seat plates ----------
  function plateHtml(p) {
    const badges = (p.btn ? "<i>D</i>" : "") + (p.sb ? '<i class="sb">SB</i>' : "") + (p.bb ? '<i class="bb">BB</i>' : "");
    // the action clock is a ring around the avatar (conic gradient driven by --t = time left, 0..1); no clock = a quiet full ring
    const ring = p.timer != null ? ' style="--t:' + Math.max(0, Math.min(1, p.timer)).toFixed(3) + '"' : "";
    // p.warn: 1 = time is running low (amber, pulsing), 2 = last seconds (red); without it the ring turns red in the last quarter as before
    const ringCls = p.timer != null ? (p.warn === 2 || (p.warn == null && p.timer < 0.25) ? " clk low" : p.warn === 1 ? " clk amber" : " clk") : "";
    return '<div class="pk-plate ' + (p.cls || "") + '" data-act="plate:' + p.seat + '" role="button" tabindex="-1" aria-label="' + esc(p.name) + ", " + fmt(p.stack) + ' chips"><div class="avw' + ringCls + '"' + ring + '><div class="av">' + avatarSvg(p.avatar || p.name) + '</div></div><div class="tx"><div class="nm">' + esc(p.name) + '</div><div class="sk">' + (p.stackText != null ? p.stackText : fmt(p.stack)) + "</div></div>" + (badges ? '<div class="bd">' + badges + "</div>" : "") + (p.action ? '<div class="ac ' + (p.actionCls || "") + '">' + esc(p.action) + "</div>" : "") + (p.thinking ? '<div class="thk" aria-label="thinking"><i></i><i></i><i></i></div>' : "") + "</div>";
  }

  // ---------- action dock ----------
  let actHandler = null, actKeys = {}, rz = null;
  /** buttons: [{id,label,sub,kind,key,disabled}]  raise: {min,max,step,value,pot,allIn,label} -> shows the raise panel above the buttons */
  function setDock(buttons, handler, raise, timerFrac) {
    dock.innerHTML = ""; actKeys = {}; actHandler = handler || null; rz = null;
    if (raise) {
      const pots = raise.presets || [];
      const box = el("div", "pk-rz");
      // amount box: the player can TYPE an exact bet. Numeric keypad on phones (inputmode), Enter confirms, the slider follows every keystroke,
      // out-of-range amounts are clamped to the minimum raise / the whole stack (all-in) with a plain message. Typing never fires a hotkey:
      // the window key handlers ignore text inputs, and the box stops its own keys from bubbling.
      box.innerHTML = '<div class="pre">' + pots.map((p) => '<button data-act="rp:' + p.id + '" title="' + esc(p.title || "") + '">' + esc(p.label) + "</button>").join("") + '</div><div class="sl"><button class="st" data-act="rs:-1" aria-label="Decrease bet">' + "&minus;" + '</button><input type="range" aria-label="Raise to" min="' + raise.min + '" max="' + raise.max + '" step="1" value="' + raise.value + '"><button class="st" data-act="rs:1" aria-label="Increase bet">+</button><input class="val" data-rzv type="text" inputmode="numeric" enterkeyhint="go" autocomplete="off" spellcheck="false" aria-label="Bet amount, type a number" value="' + fmt(raise.value) + '"></div><div class="rzmsg" role="status" aria-live="polite"></div>';
      dock.appendChild(box); const inp = box.querySelector('input[type="range"]'), val = box.querySelector("[data-rzv]"), msg = box.querySelector(".rzmsg");
      rz = { box, inp, val, msg, min: raise.min, max: raise.max, step: raise.step || 1, onChange: raise.onChange, presets: raise.presetValues || {} };
      const fill = () => { const k = rz.max > rz.min ? (+inp.value - rz.min) / (rz.max - rz.min) : 1; inp.style.setProperty("--p", (k * 100).toFixed(1) + "%"); };
      rz.fill = fill; fill();
      inp.addEventListener("input", () => { val.value = fmt(+inp.value); setRzMsg(""); fill(); raise.onChange && raise.onChange(+inp.value); });
      // select-all on focus so typing replaces the amount. Done synchronously: a deferred select() (setTimeout) ran after the first
      // keystroke on a fast typist / phone keypad and swallowed it ("1733" became "733", measured). The mouseup that ends the focusing
      // click would collapse the selection again, so that one mouseup is cancelled.
      let fresh = false;
      val.addEventListener("focus", () => { try { val.select(); } catch (e) { /* */ } fresh = true; });
      val.addEventListener("mouseup", (e) => { if (fresh) { e.preventDefault(); fresh = false; } });
      val.addEventListener("keydown", () => { fresh = false; }, true);
      val.addEventListener("input", () => {
        const n = parseAmount(val.value); if (n == null) { setRzMsg(""); return; }
        const c = Math.max(rz.min, Math.min(rz.max, n)); inp.value = c; fill(); raise.onChange && raise.onChange(c);
        setRzMsg(n < rz.min ? "Minimum is " + fmt(rz.min) : n > rz.max ? "You have " + fmt(rz.max) + ": that is all-in" : "");
      });
      val.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Escape") { e.preventDefault(); commitTyped(false); val.blur(); return; }
        if (e.key === "Enter") { e.preventDefault(); commitTyped(true); }
      });
      val.addEventListener("blur", () => commitTyped(false));
    }
    const row = el("div", "pk-row"); dock.appendChild(row);
    if (timerFrac != null) { const t = el("div", "pk-timer", '<i style="width:' + Math.round(timerFrac * 100) + '%"></i>'); row.style.position = "relative"; row.appendChild(t); }
    (buttons || []).forEach((a) => { const b = el("button", "pk-btn " + (a.kind || ""), esc(a.label) + (a.sub ? "<small>" + esc(a.sub) + "</small>" : "")); b.dataset.act = "a:" + a.id; b.disabled = !!a.disabled; if (a.title) b.title = a.title; row.appendChild(b); if (a.key) actKeys[a.key.toLowerCase()] = a.id; });
    focusFirst(row);
  }
  // typed amounts: digits only ("1,250", "1 250" and "1250" all read 1250); null when nothing usable was typed
  function parseAmount(t) { const d = String(t || "").replace(/[^0-9]/g, ""); return d ? Math.min(1e12, parseInt(d, 10)) : null; }
  function setRzMsg(t) { if (rz && rz.msg) { rz.msg.textContent = t || ""; rz.box.classList.toggle("warn", !!t); } }
  /** Enter (submit=true) or leaving the box: clamp the typed amount into [min raise, whole stack]. A clamped amount is shown with a message and
   *  waits for a second Enter, so the player always sees what will be bet; an in-range amount is bet straight away. */
  function commitTyped(submit) {
    if (!rz) return; const n = parseAmount(rz.val.value);
    if (n == null) { rz.val.value = fmt(+rz.inp.value); if (submit) setRzMsg("Type an amount from " + fmt(rz.min) + " to " + fmt(rz.max)); return; }
    const c = Math.max(rz.min, Math.min(rz.max, n)), clamped = c !== n;
    rz.inp.value = c; rz.val.value = fmt(c); rz.fill && rz.fill(); rz.onChange && rz.onChange(c);
    if (clamped) { setRzMsg(n < rz.min ? "Raised to the minimum, " + fmt(c) + ". Press Enter to bet it." : "That is more than you have. All-in is " + fmt(c) + ". Press Enter to go all-in."); return; }
    setRzMsg(""); if (submit && actHandler) { const h = actHandler; rz.val.blur(); h("raise"); }
  }
  function setTimerFrac(f, warn) { const i = dock.querySelector(".pk-timer i"); if (i) { i.style.width = Math.max(0, Math.round(f * 100)) + "%"; i.classList.toggle("low", warn != null ? warn === 2 : f < 0.25); i.classList.toggle("amber", warn === 1); } }
  function setRaiseValue(v) { if (!rz) return; v = Math.max(rz.min, Math.min(rz.max, Math.round(v))); rz.inp.value = v; rz.val.value = fmt(v); rz.fill && rz.fill(); setRzMsg(""); rz.onChange && rz.onChange(v); }
  const raiseValue = () => (rz ? +rz.inp.value : null);
  const hasDock = () => dock.children.length > 0;

  // ---------- generic modal / menu layer ----------
  let menuEl = null, layerCb = null, settingsCtx = null;
  function openLayer(html, o) { const keepCb = o && o.keep ? layerCb : null; closeLayer(true); menuEl = el("div", "pk-m" + (o && o.solid ? " solid" : ""), html); root.appendChild(menuEl); menuEl.scrollTop = 0; layerCb = keepCb; focusFirst(menuEl); return menuEl; }
  const redrawLayer = (html, o) => openLayer(html, Object.assign({}, o, { keep: true })); // a picker re-drawing itself after a choice keeps its click handler
  function closeLayer() { if (menuEl) { menuEl.remove(); menuEl = null; } layerCb = null; settingsCtx = null; }
  const layerOpen = () => !!menuEl;
  function focusFirst(c) { setTimeout(() => { const b = c && c.querySelector("button:not([disabled])"); if (b && !(document.activeElement && c.contains(document.activeElement))) { try { b.focus({ preventScroll: true }); } catch (e) { /* */ } } }, 30); }

  // ---------- title menu + set-up pickers ----------
  // bankroll card (menu grid, 4th slot): the balance, when chips come back, and a Claim button only while a refill is waiting.
  // b = {chips, ready:{kind,target}|null, next:"..."}; falls back to the save when the game gave nothing.
  function bankCard(b, s) {
    b = b || { chips: s.chips, ready: null, next: "" };
    const note = b.ready ? (b.ready.kind === "monthly" ? "Your monthly refill is ready" : "Your daily top-off is ready") : (b.next || "");
    return '<div class="pk-bankcard' + (b.ready ? " ready" : "") + '" data-bankcard><span class="coin">$</span><div class="bc-tx"><small>Your bankroll &middot; free play-money chips</small><b data-bankn>' + fmt(b.chips) + '</b><span class="bc-note">' + note + "</span></div>"
      + (b.ready ? '<button class="pk-mb pri bc-claim" data-act="claim">Claim free chips</button>' : "") + "</div>";
  }
  /** Out of chips (one calm screen, no dead ends). o: {bankroll, canRebuy, buy, ready:{kind,target,added}|null, next, tableName}
   *  Buttons: claim (when a refill is waiting), rebuy (when the bankroll covers this table), leave (back to the lobby). */
  function chipsOut(o) {
    const rows = o.ready ? "" : '<div class="co-rows"><div><span class="ic">' + ic("clock", 18) + "</span><span>" + o.next + '</span></div><div><span class="ic">' + ic("cal", 18) + "</span><span>" + o.monthly + "</span></div></div>";
    const head = o.canRebuy ? "Out of chips at this table" : "You're out of chips for now";
    const sub = o.ready ? (o.ready.kind === "monthly" ? "Your monthly refill is ready" : "Your daily top-off is ready") + ": back up to " + fmt(o.ready.target) + "." : (o.canRebuy ? "You can sit back down with your bankroll." : "Good news: free chips come back on their own.");
    openLayer('<div class="sp"></div><div class="pk-co"><div class="co-coin">$</div><h2>' + head + '</h2><p class="co-sub">' + sub + '</p>'
      + '<div class="co-bank"><small>Your bankroll</small><b>' + fmt(o.bankroll) + '</b><span>free play-money chips</span></div>' + rows
      + '<div class="co-btns">' + (o.ready ? '<button class="pk-mb pri" data-act="claim">Claim free chips</button>' : "")
      + (o.canRebuy ? '<button class="pk-mb' + (o.ready ? "" : " pri") + '" data-act="rebuy">Rebuy ' + fmt(o.buy) + "</button>" : "")
      + '<button class="pk-mb' + (o.ready || o.canRebuy ? "" : " pri") + '" data-act="leave">Back to lobby</button></div>'
      + '<p class="co-foot">Online rooms use their own free stacks, so you can always play there. Chips are play money only.</p></div><div class="sp"></div>', { solid: true });
  }
  function menuMain(o) {
    const s = save(); o = o || (hooks.menuInfo ? hooks.menuInfo() : null);
    const tile = (act, cls, icon, title, sub) => '<button class="pk-mb ' + cls + '" data-act="' + act + '"><span class="ico">' + ic(icon, 24) + '</span><span class="tx">' + title + "<small>" + sub + "</small></span></button>";
    const minor = (act, icon, t) => '<button class="pk-mb" data-act="' + act + '">' + ic(icon, 18) + "<span>" + t + "</span></button>";
    openLayer('<div class="sp"></div><div class="pk-brand"><div class="suits">' + [0, 1, 2, 3].map((k) => '<span class="s' + k + '">' + suitSvg(k) + "</span>").join("") + '</div><div class="pk-logo">POKER</div><div class="pk-tagline">Texas Hold\'em</div></div>'
      + (o && o.avatar ? '<button class="pk-prof" data-act="avatar" aria-label="Change your avatar"><span class="av">' + AV.avatarSvg(o.avatar) + '</span><span>You<small>Change avatar</small></span></button>' : "")
      + '<div class="pk-modes">'
      + tile("mode:cash", "pri", "cards", "Quick Cash Table", "Sit down with up to 8 opponents. Blinds stay fixed.")
      + tile("mode:tourney", "", "trophy", "Sit &amp; Go Tournament", "6 or 9 players, blinds rise, top places paid.")
      + tile("mode:online", "net", "globe", "Play Online", "Room code, up to 9 players, hidden cards.")
      + bankCard(o && o.bank, s)
      + '</div><div class="pk-minor">'
      + minor("rules", "book", "How to play") + minor("cheat", "list", "Hand rankings and odds") + minor("stats", "chart", "Statistics")
      + minor("ach", "trophy", "Achievements") + minor("style", "cards", "Table and cards") + minor("settings", "gear", "Settings")
      + '</div><div class="pk-foot"><b>Play chips only.</b> No real money, no purchases, and chips can never be cashed out.</div><div class="sp"></div>');
  }
  function pickCash(o) { // o: {chips, levels:{easy:[name,blurb],...}, stakes:[{id,sb,bb,buyIn}], cur:{stake,level,seats}}
    const c = o.cur;
    const draw = () => redrawLayer('<div class="sp"></div><div class="pk-h">Quick Cash Table</div><div class="pk-pickbank">Your bankroll <b>' + fmt(o.chips) + '</b> free chips' + (o.hint ? ' &middot; ' + o.hint : '') + '</div><div class="pk-wrap">'
      + '<div class="pk-sec"><div class="l">Stakes (blinds)</div><div class="pk-cards">' + o.stakes.map((s) => '<button class="pk-card' + (c.stake === s.id ? " on" : "") + '" data-act="pc:stake:' + s.id + '"' + (o.chips < s.minBuy ? " disabled" : "") + '><span class="t">' + s.sb + " / " + s.bb + '</span><span class="d">Buy-in ' + fmt(s.buyIn) + (o.chips < s.minBuy ? " - not enough chips" : "") + "</span></button>").join("") + "</div></div>"
      + '<div class="pk-sec"><div class="l">Opponents</div><div class="pk-seg">' + [2, 3, 4, 5, 6, 7, 8, 9].map((n) => '<button class="' + (c.seats === n ? "on" : "") + '" data-act="pc:seats:' + n + '">' + (n - 1) + (n === 2 ? " opponent" : " opponents") + "</button>").join("") + '</div></div>'
      + '<div class="pk-sec"><div class="l">Opponent level</div><div class="pk-cards">' + Object.keys(o.levels).map((k) => '<button class="pk-card' + (c.level === k ? " on" : "") + '" data-act="pc:level:' + k + '"><span class="t">' + o.levels[k][0] + '</span><span class="d">' + o.levels[k][1] + "</span></button>").join("") + "</div></div>"
      + '</div><div class="pk-bar"><button class="pk-mb" data-act="menu">' + ic("back") + 'Back</button><button class="pk-mb pri" data-act="pc:go">Sit down</button></div><div class="sp"></div>');
    draw(); layerCb = (a) => { if (a.startsWith("pc:")) { const [, k, v] = a.split(":"); if (k === "go") { hooks.onMenu("cash:go", Object.assign({}, c)); return true; } c[k] = k === "seats" ? +v : v; draw(); return true; } return false; };
  }
  function pickTourney(o) { // o:{chips, cur:{size,buyIn,level}, buyIns, levels}
    const c = o.cur;
    const draw = () => redrawLayer('<div class="sp"></div><div class="pk-h">Sit &amp; Go Tournament</div><div class="pk-pickbank">Your bankroll <b>' + fmt(o.chips) + '</b> free chips' + (o.hint ? ' &middot; ' + o.hint : '') + '</div><div class="pk-wrap">'
      + '<div class="pk-sec"><div class="l">Players</div><div class="pk-seg">' + o.sizes.map((n) => '<button class="' + (c.size === n ? "on" : "") + '" data-act="pt:size:' + n + '">' + n + " players</button>").join("") + '</div></div>'
      + '<div class="pk-sec"><div class="l">Buy-in</div><div class="pk-seg">' + o.buyIns.map((b) => '<button class="' + (c.buyIn === b ? "on" : "") + '" data-act="pt:buyIn:' + b + '"' + (o.chips < b ? " disabled" : "") + ">" + fmt(b) + "</button>").join("") + '</div><p style="margin-top:8px;font-size:12px;opacity:.75">Everyone starts with 1,500 tournament chips. Blinds go up every 8 hands. Prize pool: ' + fmt(c.buyIn * c.size) + " chips, paid " + o.payText(c.size) + ".</p></div>"
      + '<div class="pk-sec"><div class="l">Opponent level</div><div class="pk-cards">' + Object.keys(o.levels).map((k) => '<button class="pk-card' + (c.level === k ? " on" : "") + '" data-act="pt:level:' + k + '"><span class="t">' + o.levels[k][0] + '</span><span class="d">' + o.levels[k][1] + "</span></button>").join("") + "</div></div>"
      + '</div><div class="pk-bar"><button class="pk-mb" data-act="menu">' + ic("back") + 'Back</button><button class="pk-mb pri" data-act="pt:go"' + (o.chips < c.buyIn ? " disabled" : "") + '>Pay buy-in &amp; play</button></div><div class="sp"></div>');
    draw(); layerCb = (a) => { if (a.startsWith("pt:")) { const [, k, v] = a.split(":"); if (k === "go") { hooks.onMenu("tourney:go", Object.assign({}, c)); return true; } c[k] = k === "level" ? v : +v; if (k === "buyIn" && o.chips < c.buyIn) c.buyIn = o.buyIns[0]; draw(); return true; } return false; };
  }

  // ---------- rules / tutorial ----------
  const SLIDES = [
    ["The goal", '<p>Texas Hold\'em is poker with <b>two private cards</b> (your hole cards) and <b>five shared cards</b> in the middle (the board). You make the best <b>five-card hand</b> you can from any of those seven cards. Win the pot by having the best hand at showdown, or by making everyone else fold.</p><p>You can use both, one, or none of your hole cards: if the board is your best five cards, you "play the board".</p><p>%EXAMPLE%</p>'],
    ["How a hand goes", '<p><b>1. Blinds.</b> The two players left of the dealer button post forced bets, the small blind and the big blind.<br><b>2. Preflop.</b> Everyone gets two cards face down. Betting starts with the player left of the big blind.<br><b>3. Flop.</b> Three board cards are dealt face up. Betting.<br><b>4. Turn.</b> One more board card. Betting.<br><b>5. River.</b> The last board card. Betting.<br><b>6. Showdown.</b> Players still in reveal their cards and the best hand takes the pot.</p><p>A card is burned (discarded face down) before the flop, the turn and the river. After each hand the dealer button moves one seat clockwise.</p>'],
    ["Your choices", '<p><b>Fold</b> - give up your hand and your chips in the pot.<br><b>Check</b> - pass, when there is nothing to call.<br><b>Bet</b> - put chips in first.<br><b>Call</b> - match the current bet.<br><b>Raise</b> - make the bet bigger. This is <b>no-limit</b>: you may bet any amount up to all your chips.<br><b>All-in</b> - bet every chip you have.</p><p>A raise must be at least as big as the last bet or raise in that round (the big blind to start). If you bet less than that because you are all-in, it does not reopen the betting for players who already acted.</p><p>Heads-up (two players): the dealer is the small blind and acts first before the flop, the other player acts first after it.</p>'],
    ["Hand rankings", '<p>Best to worst: <b>Straight flush</b>, <b>Four of a kind</b>, <b>Full house</b>, <b>Flush</b>, <b>Straight</b>, <b>Three of a kind</b>, <b>Two pair</b>, <b>One pair</b>, <b>High card</b>. Suits never break ties. An ace is high, or low in A-2-3-4-5. Ties are decided by the cards in the hand, then the kickers.</p><p>Open <b>Hand rankings</b> any time (R) for examples, plus quick pot-odds and outs charts.</p>'],
    ["Side pots and splits", '<p>When a player goes all-in for less than the others bet, the extra chips go into a <b>side pot</b> the short stack cannot win. Each pot goes to the best hand among the players who paid into it. If two or more hands tie, the pot is <b>split</b>; a spare odd chip goes to the winner nearest the left of the dealer button.</p><p>A bet nobody can call is simply returned to the bettor.</p>'],
    ["Cash and tournament", '<p><b>Cash table:</b> blinds never change. You buy in with free chips from your bankroll, and take the chips on the table back with you when you leave.</p><p><b>Sit &amp; Go tournament:</b> everyone starts with the same stack, the blinds rise every few hands, and when you run out you are out. The prize pool (all the buy-ins) goes to the last players standing: 65 / 35 for 6 players, 50 / 30 / 20 for 9.</p><p><b>Opponents</b> have different styles, from tight Rocks to loose Maniacs and sneaky Bluffers. Tap a player to see their style and how they have played against you.</p>'],
    ["Learner helper", '<p>Tap the light bulb (T) to turn on the <b>learner helper</b>. On your turn it shows how strong your hand is, your chance to win against a typical opponent, the <b>pot odds</b> (the price of a call as a share of the pot), your <b>outs</b> (cards that improve you) and a plain-English suggestion. It never sees anyone else\'s cards.</p>'],
    ["Hidden cards online and honestly", '<p>Online, nobody deals: the 52 cards are shuffled and locked by <b>every player in turn</b> using commutative encryption, then unlocked card by card so only the right player can read each hole card. At the end of the hand everyone reveals their lock key and each browser re-checks the whole deal. If the check fails, the table says who broke the rules.</p><p>Honest limits: the locks are strong enough for play chips, not for money; if someone disconnects mid-deal the hand is cancelled and everybody gets their chips back; after a hand ends the cards of players who mucked could be worked out by a determined player.</p>'],
    ["Free play chips", '<p>This is a <b>play-chips-only</b> game: no real money, no purchases. These are <b>free play-money chips</b>. On your first visit each month your bankroll is raised to 10,000 if it is lower (a bigger bankroll is never reduced), and on your first visit each day a bankroll under 2,000 is topped off to 2,000, so nobody is ever stuck at zero. Cash tables take your buy-in from the bankroll and give you back the chips on the table when you leave; a tournament takes its buy-in and pays the prizes into the bankroll. Online rooms use their own free stacks. Chips cannot be bought, sold or cashed out, and there are no prizes of real value.</p>'],
  ];
  function openRules(startAt) {
    let i = startAt || 0; const draw = () => {
      const s = SLIDES[i], C = E().parseCards;
      const html = '<div class="sp"></div><div class="pk-h">How to play</div><div class="pk-wrap"><div class="pk-slide"><h3>' + (i + 1) + ". " + s[0] + "</h3>" + s[1].replace("%EXAMPLE%", '<span style="display:block;text-align:center">' + miniCards(C("Ah Kh Qh Jh 9d 2c 7s")) + '<br><small style="opacity:.8">Flush? No - five hearts needed. Best five here: A K Q J 9, ace-high.</small></span>') + '</div><div class="pk-dots">' + SLIDES.map((_, k) => '<i class="' + (k === i ? "on" : "") + '"></i>').join("") + '</div></div><div class="pk-bar"><button class="pk-mb" data-act="rules:prev"' + (i === 0 ? " disabled" : "") + ">" + ic("back") + 'Previous</button><button class="pk-mb pri" data-act="' + (i === SLIDES.length - 1 ? "close" : "rules:next") + '">' + (i === SLIDES.length - 1 ? "Done" : "Next") + '</button>' + (i === SLIDES.length - 1 ? "" : '<button class="pk-mb" data-act="close">Close</button>') + '</div><div class="sp"></div>';
      openLayer(html, { solid: true }); layerCb = (a) => { if (a === "rules:next") { i = Math.min(SLIDES.length - 1, i + 1); draw(); return true; } if (a === "rules:prev") { i = Math.max(0, i - 1); draw(); return true; } return false; };
    }; draw(); hooks.onRulesSeen && hooks.onRulesSeen("rules");
  }

  // ---------- hand rankings sheet ----------
  function openCheat() {
    const Ev = E(), P = Ev.parseCards, rows = [["Straight flush", "9h 8h 7h 6h 5h", "Five in a row, all one suit. Ace-high is the royal flush.", "1 in 72,193"], ["Four of a kind", "Kd Kh Ks Kc 4s", "Four cards of one rank.", "1 in 4,165"], ["Full house", "Js Jd Jc 8h 8s", "Three of a kind and a pair.", "1 in 693"], ["Flush", "Ac 9c 7c 4c 2c", "Five cards of one suit.", "1 in 509"], ["Straight", "9s 8d 7h 6c 5s", "Five in a row (A can be high or low).", "1 in 255"], ["Three of a kind", "Qs Qd Qc 9h 4s", "Three cards of one rank.", "1 in 47"], ["Two pair", "As Ad 8h 8c 3s", "Two different pairs.", "1 in 21"], ["One pair", "Ts Td Kh 7c 2s", "Two cards of one rank.", "1 in 2.4"], ["High card", "As Jd 8h 5c 3s", "None of the above: the highest card plays.", "1 in 1.99"]];
    const odds = [["1/4 pot", "17%"], ["1/3 pot", "20%"], ["1/2 pot", "25%"], ["2/3 pot", "29%"], ["3/4 pot", "30%"], ["pot", "33%"], ["2x pot", "40%"]];
    openLayer('<div class="sp"></div><div class="pk-h">Hand rankings and odds</div><div class="pk-wrap">'
      + '<div class="pk-sec"><div class="l">Best to worst (your best five of seven cards)</div><table class="pk-t"><tr><th>#</th><th>Example</th><th>Hand</th><th class="r">Chance in 7 cards*</th></tr>' + rows.map((r, i) => "<tr><td>" + (i + 1) + "</td><td>" + miniCards(P(r[1])) + "</td><td><b>" + r[0] + '</b><div style="font-size:11px;opacity:.7">' + r[2] + '</div></td><td class="r">' + r[3] + "</td></tr>").join("") + '</table><p style="margin-top:8px;font-size:12px;opacity:.75">*Rough chance of making exactly this hand as your best five of seven cards. Suits never break ties. Equal hands split the pot.</p></div>'
      + '<div class="pk-sec"><div class="l">Pot odds: the equity a call needs</div><p style="font-size:13px">When someone bets, you must call a fraction of the new pot. Call only when your chance to win is higher than that fraction.</p><table class="pk-t"><tr><th>Their bet</th><th class="r">You need to win at least</th></tr>' + odds.map((o) => "<tr><td>" + o[0] + '</td><td class="r"><b>' + o[1] + "</b></td></tr>").join("") + '</table></div>'
      + '<div class="pk-sec"><div class="l">Outs: the rule of 2 and 4</div><p>An <b>out</b> is a card that improves you to a likely winner. After the flop, multiply your outs by <b>4</b> for your chance (in %) to hit by the river; after the turn, multiply by <b>2</b> for the river. A flush draw has 9 outs (about 36% from the flop), an open-ended straight draw 8 (about 32%), a pair draw to trips 2 (about 8%).</p></div>'
      + '<div class="pk-sec"><div class="l">Starting-hand tips</div><p>Raise or call with big pairs and big cards (AA, KK, QQ, AK, AQ), suited connectors in late position, and fold weak offsuit hands from early position. Position matters: the later you act, the more you know.</p></div>'
      + '</div><div class="pk-bar"><button class="pk-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
    hooks.onRulesSeen && hooks.onRulesSeen("cheat");
  }

  // ---------- stats ----------
  function openStats() {
    const s = save(), t = s.stats, pct = (a, b) => (b ? Math.round((a / b) * 100) + "%" : "-"), names = ["High card", "Pair", "Two pair", "Three of a kind", "Straight", "Flush", "Full house", "Four of a kind", "Straight flush"];
    const row = (n, v) => '<div class="pk-r"><div class="n">' + n + '</div><div class="n">' + v + "</div></div>";
    openLayer('<div class="sp"></div><div class="pk-h">Statistics</div><div class="pk-wrap"><div class="pk-sec"><div class="l">Your play</div>'
      + row("Hands played", fmt(t.hands)) + row("Hands won", t.wins + " (" + pct(t.wins, t.hands) + ")") + row("Voluntarily put chips in (VPIP)", pct(t.vpip, t.hands)) + row("Preflop raise (PFR)", pct(t.pfr, t.hands)) + row("Folded", pct(t.folds, t.hands)) + row("Showdowns won", t.showdownWins + " of " + t.showdowns + " (" + pct(t.showdownWins, t.showdowns) + ")") + row("Biggest pot won", fmt(t.biggestPot)) + row("Win streak (best)", t.streak + " (" + t.bestStreak + ")") + row("Net chips", (t.net >= 0 ? "+" : "") + fmt(t.net)) + "</div>"
      + '<div class="pk-sec"><div class="l">Tournaments</div>' + row("Played", t.tourneys) + row("Won", t.tourneyWins) + row("Finished in the money", t.tourneyCashes) + row("Best finish", t.bestPlace ? "#" + t.bestPlace : "-") + row("Players knocked out", t.knockouts) + "</div>"
      + '<div class="pk-sec"><div class="l">Winning hands at showdown</div>' + t.cats.map((c, i) => [i, c]).reverse().map(([i, c]) => row(names[i], c)).join("") + "</div>"
      + '<div class="pk-sec"><div class="l">Chips</div>' + row("Bankroll now", fmt(s.chips)) + row("Best bankroll", fmt(s.best)) + row("Free refills claimed", (hooks.bankRefills ? hooks.bankRefills() : s.rescues)) + "</div></div><div class=\"pk-bar\"><button class=\"pk-mb pri\" data-act=\"close\">Done</button></div><div class=\"sp\"></div>", { solid: true });
  }

  // ---------- history ----------
  function openHistory(hands) {
    const body = hands.length ? hands.slice().reverse().map((h) => '<div class="h">Hand ' + h.no + (h.summary ? " - " + esc(h.summary) : "") + "</div>" + h.lines.map((l) => '<div class="l">' + l + "</div>").join("")).join("") : "<p>No hands yet.</p>";
    openLayer('<div class="sp"></div><div class="pk-h">Hand history</div><div class="pk-wrap"><div class="pk-sec pk-hist">' + body + '</div></div><div class="pk-bar"><button class="pk-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
  }

  // ---------- table + cards picker ----------
  const deckThumb = (d) => '<span class="' + deckCls(d).trim() + '">' + [12, 37, 24, 48].map(miniCard).join("") + "</span>";
  function openStyle(o) { // o: {get() -> [{kind,title,wide,items:[{id,name,on,locked,hint,thumb}]}], pick(kind,id)}
    const draw = () => {
      const st = menuEl ? menuEl.scrollTop : 0;
      redrawLayer('<div class="sp"></div><div class="pk-h">Table and cards</div><div class="pk-wrap">' + o.get().map((sec) => '<div class="pk-sec"><div class="l">' + esc(sec.title) + '</div><div class="pk-sks' + (sec.wide ? " wide" : "") + '">'
        + sec.items.map((it) => '<button class="pk-sk' + (it.on ? " on" : "") + '" data-act="sk:' + sec.kind + ":" + it.id + '" aria-pressed="' + !!it.on + '"' + (it.locked ? " disabled" : "") + ">" + it.thumb + "<span>" + esc(it.name) + "</span>" + (it.locked ? "<small>Locked: " + esc(it.hint) + "</small>" : it.on ? "<small>In use</small>" : "") + "</button>").join("") + "</div></div>").join("")
        + '<div class="pk-foot">Everything here is free and earned just by playing. No purchases.</div></div><div class="pk-bar"><button class="pk-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
      if (menuEl) menuEl.scrollTop = st;
    };
    draw(); layerCb = (a) => { if (!a.startsWith("sk:")) return false; const [, k, id] = a.split(":"); o.pick(k, id); draw(); return true; };
  }

  // ---------- avatar picker ----------
  /** o: {cur, pick(id), back()}  a grid of portraits; the choice is saved straight away and the preview at the top follows it */
  function openAvatars(o) {
    let cur = o.cur;
    const draw = () => {
      const st = menuEl ? menuEl.scrollTop : 0, me = AV.AVATARS.find((a) => a.id === cur);
      const grid = (kind) => AV.AVATARS.filter((a) => a.kind === kind).map((a) => '<button class="' + (a.id === cur ? "on" : "") + '" data-act="av:' + a.id + '" aria-pressed="' + (a.id === cur) + '" aria-label="' + esc(a.label) + '"><span class="av">' + AV.avatarSvg(a.id) + "</span>" + esc(a.label) + "</button>").join("");
      redrawLayer('<div class="sp"></div><div class="pk-h">Your avatar</div><div class="pk-wrap"><div class="pk-sec"><div class="pk-avp"><span class="av" data-avp>' + AV.avatarSvg(cur) + '</span><div><b>You</b><span>' + esc(me ? me.label : "") + ' - shown on your seat and to other players online</span></div></div></div>'
        + '<div class="pk-sec"><div class="l">People</div><div class="pk-avg">' + grid("person") + '</div></div><div class="pk-sec"><div class="l">Emblems</div><div class="pk-avg">' + grid("emblem") + "</div></div>"
        + '</div><div class="pk-bar"><button class="pk-mb pri" data-act="av:done">Done</button></div><div class="sp"></div>', { solid: true });
      if (menuEl) menuEl.scrollTop = st;
    };
    draw();
    layerCb = (a) => {
      if (!a.startsWith("av:")) return false; const id = a.slice(3);
      if (id === "done") { o.back && o.back(); return true; }
      if (AV.isAvatarId(id)) { cur = id; o.pick(id); const f = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.act : null; draw(); if (f) { const b = menuEl && menuEl.querySelector('[data-act="' + f + '"]'); if (b) b.focus({ preventScroll: true }); } }
      return true;
    };
  }

  // ---------- settings ----------
  function openSettings(o) {
    const shell = o.shell, felts = o.felts;
    const tg = (k, on) => '<button class="pk-tg' + (on ? " on" : "") + '" role="switch" aria-checked="' + !!on + '" data-act="tg:' + k + '"></button>';
    const seg = (k, opts, cur) => '<div class="pk-seg">' + opts.map(([v, l]) => '<button class="' + (String(cur) === String(v) ? "on" : "") + '" data-act="sg:' + k + ":" + v + '">' + l + "</button>").join("") + "</div>";
    openLayer('<div class="sp"></div><div class="pk-h">Settings</div><div class="pk-wrap"><div class="pk-sec">'
      + '<div class="pk-r"><div class="n">Music</div><input type="range" min="0" max="1" step="0.05" value="' + shell.musicVolume + '" data-rg="music" aria-label="Music volume"></div>'
      + '<div class="pk-r"><div class="n">Sound effects</div><input type="range" min="0" max="1" step="0.05" value="' + shell.sfxVolume + '" data-rg="sfx" aria-label="Sound effects volume"></div>'
      + '<div class="pk-r"><div><div class="n">Learner helper</div><div class="d">Shows hand strength, win chance, pot odds, outs and a suggestion on your turn.</div></div>' + tg("hints", prefs.hints) + "</div>"
      + '<div class="pk-r"><div><div class="n">Four-colour cards</div><div class="d">Spades black, hearts red, diamonds blue, clubs green: easier to tell apart.</div></div>' + tg("fourColor", prefs.deck === "four") + "</div>"
      + '<div class="pk-r"><div><div class="n">Show opponent styles</div><div class="d">A small tag under each opponent (tight, loose, aggressive...). Turn off for a harder read.</div></div>' + tg("showStyles", prefs.showStyles) + "</div>"
      + '<div class="pk-r"><div><div class="n">Action timer</div><div class="d">Time you have to act. When it runs out you check, or fold if there is a bet.</div></div>' + seg("timer", [[0, "Off"], [20, "20s"], [30, "30s"], [45, "45s"]], prefs.timer) + "</div>"
      + '<div class="pk-r"><div><div class="n">Your avatar</div><div class="d">The picture on your seat, also shown to other players online.</div></div><button class="pk-mb pk-avr" data-act="avatar" style="min-height:48px;padding:2px 14px 2px 2px" aria-label="Choose your avatar"><span class="av">' + AV.avatarSvg(o.avatar) + '</span>Choose</button></div>'
      + '<div class="pk-r"><div><div class="n">Game speed</div><div class="d">How long other players take to decide. Tap the table or press Space to hurry someone up.</div></div>' + seg("pace", [["relaxed", "Relaxed"], ["normal", "Normal"], ["quick", "Quick"], ["instant", "Instant"]], o.pace || "normal") + "</div>"
      + '<div class="pk-r"><div><div class="n">Table, card backs and decks</div><div class="d">Pick a felt, a card back and a card style (including four-colour).</div></div><button class="pk-mb" data-act="style" style="min-height:40px">Choose</button></div>'
      + '<div class="pk-r"><div><div class="n">Reduced motion</div><div class="d">Near-instant dealing, no camera drift, no dust.</div></div>' + tg("reducedMotion", prefs.reducedMotion) + "</div>"
      + '<div class="pk-r"><div><div class="n">Graphics</div></div>' + seg("quality", [["low", "Low"], ["med", "Medium"], ["high", "High"]], shell.quality) + "</div>"
      + '</div></div><div class="pk-bar"><button class="pk-mb pri" data-act="close">Done</button></div><div class="sp"></div>', { solid: true });
    settingsCtx = o;
  }

  // ---------- hot-seat shield / info pop ----------
  function shield(o) { const s = el("div", "pk-shield", "<h2>" + esc(o.title) + "</h2><p>" + esc(o.text) + '</p><button class="pk-mb pri" style="width:min(320px,86vw)" data-act="shield">' + esc(o.button) + "</button>"); root.appendChild(s); s._cb = o.cb; focusFirst(s); return s; }
  let infoPop = null;
  function showInfo(html) { closeInfo(); infoPop = el("div", "pk-info-pop", html + '<div style="margin-top:8px;text-align:right"><button class="pk-small pk-btn" style="min-height:36px;min-width:70px;padding:4px 12px" data-act="info:close">OK</button></div>'); root.appendChild(infoPop); }
  const closeInfo = () => { if (infoPop) { infoPop.remove(); infoPop = null; } };

  // ---------- events: click delegation, keyboard, gamepad ----------
  root.addEventListener("input", (e) => { const r = e.target.closest("[data-rg]"); if (r && settingsCtx) settingsCtx.onRange(r.dataset.rg, +r.value); });
  root.addEventListener("click", (e) => {
    const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act; hooks.sfx && hooks.sfx("click");
    if (a === "shield") { const s = b.closest(".pk-shield"); const cb = s._cb; s.remove(); cb && cb(); return; }
    if (a === "info:close") { closeInfo(); return; }
    if (layerCb && layerCb(a, b)) return;
    if (a.startsWith("a:")) { actHandler && actHandler(a.slice(2)); return; }
    if (a.startsWith("rp:")) { hooks.onRaisePreset && hooks.onRaisePreset(a.slice(3)); return; }
    if (a.startsWith("rs:")) { hooks.onRaiseStep && hooks.onRaiseStep(+a.slice(3)); return; }
    if (a.startsWith("tg:")) { settingsCtx.onToggle(a.slice(3)); b.classList.toggle("on"); b.setAttribute("aria-checked", b.classList.contains("on")); return; }
    if (a.startsWith("sg:")) { const [, k, v] = a.split(":"); settingsCtx.onSeg(k, v); b.parentNode.querySelectorAll("button").forEach((x) => x.classList.toggle("on", x === b)); return; }
    if (a.startsWith("plate:")) { hooks.onPlate && hooks.onPlate(+a.slice(6), b); return; }
    if (a === "close") { hooks.onMenu("close"); return; }
    hooks.onMenu(a);
  });
  function navRoot() { const sh = root.querySelector(".pk-shield"); if (sh) return sh; if (menuEl) return menuEl; return dock; }
  function navMove(dx, dy) {
    const c = navRoot(); const cur0 = document.activeElement;
    if (cur0 && cur0.type === "range" && dx && root.contains(cur0)) { const k = +cur0.step || 1, big = Math.max(k, Math.round((cur0.max - cur0.min) / 20)); cur0.value = Math.max(+cur0.min, Math.min(+cur0.max, +cur0.value + dx * (cur0.closest(".pk-rz") ? big : k))); cur0.dispatchEvent(new Event("input", { bubbles: true })); return; }
    const items = Array.from(c.querySelectorAll("button:not([disabled]),input,select")).filter((b) => b.offsetParent !== null); if (!items.length) return;
    const cur = document.activeElement, i = items.indexOf(cur);
    if (i < 0) { items[0].focus(); return; }
    const r = cur.getBoundingClientRect(); let best = null, bd = 1e9;
    items.forEach((b, k) => { if (k === i) return; const q = b.getBoundingClientRect(), vx = q.left + q.width / 2 - (r.left + r.width / 2), vy = q.top + q.height / 2 - (r.top + r.height / 2); const along = dx ? vx * dx : vy * dy, across = dx ? Math.abs(vy) : Math.abs(vx); if (along <= 2) return; const d = along + across * 2; if (d < bd) { bd = d; best = b; } });
    if (best) { best.focus(); best.scrollIntoView({ block: "nearest" }); }
  }
  window.addEventListener("keydown", (e) => {
    if (!root.isConnected) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") && !/Arrow|Escape/.test(e.key) && e.target.type !== "range") return;
    if (e.target && e.target.tagName === "INPUT" && e.target.type !== "range") return;
    const k = e.key;
    if (k === "Escape") { e.preventDefault(); e.stopImmediatePropagation(); hooks.onEscape && hooks.onEscape(); return; }
    if (k === "ArrowRight") { if (e.target.type === "range") return; e.preventDefault(); navMove(1, 0); } else if (k === "ArrowLeft") { if (e.target.type === "range") return; e.preventDefault(); navMove(-1, 0); } else if (k === "ArrowDown") { if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return; e.preventDefault(); navMove(0, 1); } else if (k === "ArrowUp") { if (e.target.tagName === "INPUT" || e.target.tagName === "SELECT") return; e.preventDefault(); navMove(0, -1); }
    else if (!layerOpen() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const lk = k.toLowerCase(), id = actKeys[lk];
      if (id && actHandler) { e.preventDefault(); actHandler(id); }
      else if (k === "+" || k === "=") { hooks.onRaiseStep && hooks.onRaiseStep(1); } else if (k === "-" || k === "_") { hooks.onRaiseStep && hooks.onRaiseStep(-1); }
      else if (k === "?" || lk === "h") hooks.onMenu("rules"); else if (lk === "r" && !actKeys.r) hooks.onMenu("cheat"); else if (lk === "t") hooks.onMenu("hint"); else if (lk === "y") hooks.onMenu("hist");
    }
  }, true);
  let padPrev = {};
  function padLoop() {
    requestAnimationFrame(padLoop); const pads = (navigator.getGamepads && navigator.getGamepads()) || []; const p = Array.from(pads).find((x) => x && x.connected); if (!p) return;
    const ax = p.axes[0] || 0, ay = p.axes[1] || 0, B = (i) => p.buttons[i] && p.buttons[i].pressed;
    const down = { l: B(14) || ax < -0.6, r: B(15) || ax > 0.6, u: B(12) || ay < -0.6, d: B(13) || ay > 0.6, a: B(0), b: B(1), s: B(9) };
    const edge = (k) => down[k] && !padPrev[k]; if (edge("l")) navMove(-1, 0); if (edge("r")) navMove(1, 0); if (edge("u")) navMove(0, -1); if (edge("d")) navMove(0, 1);
    if (edge("a")) { const f = document.activeElement; if (f && root.contains(f) && f.click) f.click(); else navMove(1, 0); }
    if (edge("b") || edge("s")) hooks.onEscape && hooks.onEscape(); padPrev = down;
  }
  requestAnimationFrame(padLoop);
  window.addEventListener("gamepadconnected", () => showToast("Controller connected: d-pad / stick to move, A to select, B to go back"));

  return { root, hud, el, stack, hero, boardEl, setHero, clearHero, setHeroLabel, heroPeek, setHeroResult, setHeroPlate, setHeroSit, setBoard, setBoardResult, clearBoard, setLook, setLayout, cardEl, setBalance, setInfo, setStatus, statusBottom, showHud, showBanner, showToast, setAdvisor, setHintOn, setDock, setTimerFrac, setRaiseValue, raiseValue, hasDock, plateHtml, menuMain, pickCash, pickTourney, chipsOut,  openRules, openCheat, openStats, openSettings, openStyle, openAvatars, deckThumb, clearShield: () => root.querySelectorAll(".pk-shield").forEach((e) => e.remove()), openHistory, openLayer, closeLayer, layerOpen, shield, showInfo, closeInfo, miniCards, setLayerCb: (f) => { layerCb = f; }, esc, fmt, ic, avatarSvg, get actHandler() { return actHandler; } };
}
