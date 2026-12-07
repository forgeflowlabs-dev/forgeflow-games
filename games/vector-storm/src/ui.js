// DOM UI: menus, HUD, draft cards, pause, game over. Keyboard / mouse / gamepad / touch navigable.
import { SHAPES, SHIPS, PALETTES, TRAILS, DIFFICULTY, ENEMIES, BOSSES, CARDS, CARD_BY_ID, ACHIEVEMENTS, MUTATORS, ENEMY_COLORS, VERSION } from "./data.js";
import { levelFromXp, xpToNext, MAX_LEVEL, DEFAULT_SETTINGS, bestSurvivalScore } from "./save.js";
import { ACTION_LABELS, keyLabel } from "./input.js";
import { fmtNum, fmtTime, dailyInfo } from "./util.js";
import { Sim, mutatorForSeed } from "./sim.js";
import { EVENTS } from "./director.js";

const $ = (h) => { const t = document.createElement("template"); t.innerHTML = h.trim(); return t.content.firstChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

const ICON = {
  play: "M7 4 L20 12 L7 20 Z", daily: "M4 6 H20 V20 H4 Z M4 10 H20 M8 3 V7 M16 3 V7 M8 14 H11", tutor: "M3 9 L12 4 L21 9 L12 14 Z M7 11 V16 C9 18 15 18 17 16 V11", ships: "M12 3 L20 20 L12 16 L4 20 Z", stats: "M5 20 V11 M12 20 V4 M19 20 V14", trophy: "M7 4 H17 V10 C17 13 15 15 12 15 C9 15 7 13 7 10 Z M7 6 H4 C4 9 5 10 7 10 M17 6 H20 C20 9 19 10 17 10 M12 15 V19 M8 20 H16", gear: "M12 9 A3 3 0 1 0 12 15 A3 3 0 1 0 12 9 M12 2 V5 M12 19 V22 M2 12 H5 M19 12 H22 M5 5 L7 7 M17 17 L19 19 M19 5 L17 7 M7 17 L5 19", help: "M9 9 C9 6 15 6 15 9 C15 12 12 12 12 15 M12 19 V19.5", back: "M15 5 L8 12 L15 19", check: "M5 12 L10 17 L19 7", lock: "M7 11 V8 A5 5 0 0 1 17 8 V11 M5 11 H19 V21 H5 Z",
  spread: "M12 21 V9 M12 21 L4 6 M12 21 L20 6", pierce: "M3 12 H21 M15 6 L21 12 L15 18 M8 8 V16", homing: "M4 19 C4 9 12 15 18 6 M18 6 L12.5 7.5 M18 6 L17 11.5", ricochet: "M3 19 L9 8 L15 19 L21 8", drone: "M12 9 A3 3 0 1 0 12 15 A3 3 0 1 0 12 9 M3 12 A9 4.5 0 1 0 21 12 A9 4.5 0 1 0 3 12", chain: "M13 2 L5 14 H12 L10 22 L19 9 H12 Z", rapid: "M5 6 L11 12 L5 18 M13 6 L19 12 L13 18", heavy: "M12 4 A8 8 0 1 0 12 20 A8 8 0 1 0 12 4 M12 9 A3 3 0 1 0 12 15 A3 3 0 1 0 12 9", rear: "M12 4 V19 M6 14 L12 20 L18 14", overdrive: "M4 17 A8 8 0 0 1 20 17 M12 17 L16.5 9.5", shield: "M12 3 L20 6 V12 C20 17 16 20 12 21 C8 20 4 17 4 12 V6 Z", hull: "M4 4 H20 V20 H4 Z M12 8 V16 M8 12 H16", magnet: "M6 3 V12 A6 6 0 0 0 18 12 V3 M6 8 H10 M14 8 H18", speed: "M3 12 H13 M9 6 L15 12 L9 18 M17 7 H21 M17 17 H21", dash: "M4 12 H12 M8 7 L13 12 L8 17 M15 8 L20 12 L15 16", heart: "M12 20 C4 14 3 9 7 6 C9.5 4.5 11.5 6 12 8 C12.5 6 14.5 4.5 17 6 C21 9 20 14 12 20 Z", bomb: "M10 8 A7 7 0 1 0 10 22 A7 7 0 1 0 10 8 M14 8 L17 4 M17 4 L20 4", bombS: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M12 8 L12 12 M6 12 L10 12 M18 12 L14 12", bombE: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M7 12 L10 9 L13 15 L17 11", bombC: "M7 7 A3 3 0 1 0 7 13 A3 3 0 1 0 7 7 M17 7 A3 3 0 1 0 17 13 A3 3 0 1 0 17 7 M12 13 A3 3 0 1 0 12 19 A3 3 0 1 0 12 13", core: "M12 3 A9 9 0 1 0 12 21 A9 9 0 1 0 12 3 M12 8 A4 4 0 1 0 12 16 A4 4 0 1 0 12 8", keeper: "M8 8 H5 V16 H8 M16 8 H19 V16 H16 M8 12 H16", geom: "M12 3 L20 12 L12 21 L4 12 Z", kb: "M3 7 H21 V17 H3 Z M7 10 H8 M11 10 H12 M15 10 H16 M8 14 H16", pad: "M6 8 H18 C21 8 22 17 19 17 C17 17 17 14 15 14 H9 C7 14 7 17 5 17 C2 17 3 8 6 8", touch: "M9 11 V5 A2 2 0 0 1 13 5 V11 M13 9 A2 2 0 0 1 17 9 V14 C17 18 14 21 11 21 C8 21 6 19 5 16 L4 13 A2 2 0 0 1 8 12 L9 14",
};
const icon = (n, s = 22, w = 1.8) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${ICON[n] || ICON.geom}"/></svg>`;
const shapeSvg = (key, color, s = 40, w = 0.1) => { const d = SHAPES[key]; if (!d) return ""; return `<svg width="${s}" height="${s}" viewBox="-1.7 -1.7 3.4 3.4" aria-hidden="true"><polygon points="${d.pts.map((p) => p.join(",")).join(" ")}" fill="${color}22" stroke="${color}" stroke-width="${w}" stroke-linejoin="round"/></svg>`; };
const TIER = { bronze: "#cd8b4a", silver: "#c9d1d9", gold: "#f5c542", diamond: "#7fe3ff" };
const RARITY = { common: "#9bb4d6", rare: "#5aa0ff", epic: "#d070ff" };

const CSS = `
:root{--c1:#19f2ff;--c2:#ff4dd2;--c3:#ffd24a;--ink:#dbe8ff;--dim:#8ea3c8;--panel:rgba(6,10,24,.78);--line:rgba(25,242,255,.28)}
#vs-ui{position:absolute;inset:0;z-index:10;pointer-events:none;font-family:"Segoe UI",system-ui,-apple-system,Roboto,sans-serif;color:var(--ink);--safe-t:env(safe-area-inset-top,0px);--safe-b:env(safe-area-inset-bottom,0px);--safe-l:env(safe-area-inset-left,0px);--safe-r:env(safe-area-inset-right,0px)}
#vs-ui button{font:inherit;color:inherit;cursor:pointer;-webkit-appearance:none;appearance:none;touch-action:manipulation}
#vs-ui *:focus{outline:none}
.screen{position:absolute;inset:0;display:none;pointer-events:auto;overflow:auto;-webkit-overflow-scrolling:touch;touch-action:pan-y;padding:calc(var(--safe-t) + 14px) calc(var(--safe-r) + 16px) calc(var(--safe-b) + 64px) calc(var(--safe-l) + 16px)}
.screen.on{display:flex;animation:fadein .28s ease-out}
@keyframes fadein{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.scrim{background:radial-gradient(ellipse at 50% 40%,rgba(3,5,14,.55),rgba(3,5,14,.88))}
.center{display:flex;align-items:center;justify-content:center;flex-direction:column;text-align:center}
.logo{font-weight:900;letter-spacing:.18em;line-height:.95;font-size:clamp(34px,8.6vw,92px);background:linear-gradient(180deg,#fff 0%,#9ff8ff 38%,#19f2ff 60%,#7a5cff 100%);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 0 18px rgba(25,242,255,.55)) drop-shadow(0 0 40px rgba(122,92,255,.4));text-transform:uppercase}
.logo small{display:block;font-size:.34em;letter-spacing:.7em;margin-top:.55em;background:none;color:var(--c2);-webkit-text-fill-color:var(--c2);filter:drop-shadow(0 0 10px rgba(255,77,210,.6));padding-left:.7em}
.tag{color:var(--dim);letter-spacing:.3em;font-size:12px;text-transform:uppercase;margin:14px 0 22px}
.menu{display:flex;flex-direction:column;gap:10px;width:min(360px,86vw)}
.btn{position:relative;display:flex;align-items:center;gap:12px;min-height:48px;padding:10px 18px;border:1px solid var(--line);background:linear-gradient(90deg,rgba(25,242,255,.08),rgba(10,16,34,.7));border-radius:6px;font-weight:700;letter-spacing:.14em;text-transform:uppercase;font-size:14px;text-align:left;transition:transform .12s,box-shadow .12s,border-color .12s,background .12s}
.btn svg{flex:none;opacity:.9}.btn .sub{margin-left:auto;font-size:11px;font-weight:600;color:var(--dim);letter-spacing:.08em}
.btn:hover,.btn:focus{border-color:var(--c1);background:linear-gradient(90deg,rgba(25,242,255,.22),rgba(25,242,255,.06));box-shadow:0 0 0 1px var(--c1),0 0 22px rgba(25,242,255,.35);transform:translateX(4px)}
.btn.primary{background:linear-gradient(90deg,#19f2ff,#7a5cff);color:#02060f;border-color:transparent;box-shadow:0 0 24px rgba(25,242,255,.4)}
.btn.primary:hover,.btn.primary:focus{box-shadow:0 0 0 2px #fff,0 0 32px rgba(25,242,255,.7);background:linear-gradient(90deg,#6ff7ff,#9b85ff)}
.btn.danger:hover,.btn.danger:focus{border-color:#ff4d6a;box-shadow:0 0 0 1px #ff4d6a,0 0 22px rgba(255,77,106,.35)}
.btn[disabled]{opacity:.4;cursor:not-allowed}
.btn.sm{min-height:44px;padding:8px 14px;font-size:12px}
.btn.pulse{animation:pulse 1.8s ease-in-out infinite}
@keyframes pulse{0%,100%{box-shadow:0 0 24px rgba(25,242,255,.4)}50%{box-shadow:0 0 38px rgba(255,77,210,.65)}}
.panel{background:var(--panel);border:1px solid var(--line);border-radius:10px;padding:16px 18px;backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);box-shadow:0 10px 50px rgba(0,0,0,.5)}
.h1{font-weight:900;letter-spacing:.2em;font-size:clamp(18px,3.4vw,28px);text-transform:uppercase;color:#fff;text-shadow:0 0 16px rgba(25,242,255,.6)}
.h2{font-weight:800;letter-spacing:.16em;font-size:12px;text-transform:uppercase;color:var(--c1);margin:0 0 8px}
.row{display:flex;gap:10px;align-items:center}.grow{flex:1;min-width:0}.col{display:flex;flex-direction:column;gap:10px}
.top{display:flex;align-items:center;gap:12px;margin-bottom:12px;flex:none}
.wrap{width:min(1100px,100%);margin:0 auto;display:flex;flex-direction:column;min-height:100%}
.chip{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;min-height:40px;border-radius:99px;border:1px solid var(--line);background:rgba(10,16,34,.7);font-weight:700;font-size:12px;letter-spacing:.1em;text-transform:uppercase}
.chip.sel,.chip:hover,.chip:focus{border-color:var(--c1);background:rgba(25,242,255,.18);box-shadow:0 0 14px rgba(25,242,255,.35)}
.chip.sel{color:#fff}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}
.card{position:relative;text-align:left;padding:14px;border-radius:10px;border:1px solid var(--line);background:linear-gradient(160deg,rgba(25,242,255,.08),rgba(8,12,28,.85));transition:transform .15s,box-shadow .15s,border-color .15s;overflow:hidden}
.card:hover,.card:focus,.card.sel{border-color:var(--c1);box-shadow:0 0 0 1px var(--c1),0 0 26px rgba(25,242,255,.3);transform:translateY(-3px)}
.card.sel{background:linear-gradient(160deg,rgba(25,242,255,.2),rgba(8,12,28,.9))}
.card.locked{opacity:.55}.card .nm{font-weight:900;letter-spacing:.14em;font-size:15px;text-transform:uppercase}.card .ds{font-size:12px;color:var(--dim);line-height:1.4;margin-top:6px}
.bar{height:6px;border-radius:3px;background:rgba(255,255,255,.1);overflow:hidden}.bar>i{display:block;height:100%;background:linear-gradient(90deg,var(--c1),var(--c2));border-radius:3px;transition:width .5s}
.stat{display:grid;grid-template-columns:78px 1fr;gap:8px;align-items:center;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:var(--dim);margin-top:5px}
.kv{display:flex;justify-content:space-between;gap:12px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.06);font-size:13px}.kv b{color:#fff;font-variant-numeric:tabular-nums}
.tabs{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px}
.set{display:flex;align-items:center;justify-content:space-between;gap:14px;min-height:46px;padding:6px 4px;border-bottom:1px solid rgba(255,255,255,.06);font-size:14px}
.set label{flex:1}.set small{display:block;color:var(--dim);font-size:11px;margin-top:2px}
.sw{position:relative;width:54px;height:30px;border-radius:99px;border:1px solid var(--line);background:rgba(255,255,255,.08);flex:none}.sw::after{content:"";position:absolute;top:3px;left:3px;width:22px;height:22px;border-radius:50%;background:#8ea3c8;transition:.18s}.sw[aria-checked=true]{background:rgba(25,242,255,.35);border-color:var(--c1)}.sw[aria-checked=true]::after{left:27px;background:#fff;box-shadow:0 0 10px var(--c1)}
.sw:focus,.sw:hover{box-shadow:0 0 0 1px var(--c1),0 0 14px rgba(25,242,255,.4)}
input[type=range]{-webkit-appearance:none;appearance:none;width:min(240px,42vw);height:30px;background:transparent;pointer-events:auto;touch-action:pan-y}
input[type=range]::-webkit-slider-runnable-track{height:6px;border-radius:3px;background:linear-gradient(90deg,var(--c1) var(--p,50%),rgba(255,255,255,.14) var(--p,50%))}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:24px;height:24px;border-radius:50%;margin-top:-9px;background:#fff;box-shadow:0 0 12px var(--c1);border:2px solid var(--c1)}
input[type=range]::-moz-range-track{height:6px;border-radius:3px;background:rgba(255,255,255,.14)}input[type=range]::-moz-range-thumb{width:20px;height:20px;border-radius:50%;background:#fff;border:2px solid var(--c1)}
input[type=range]:focus{filter:drop-shadow(0 0 8px var(--c1))}
.sel-pick{display:flex;gap:6px;flex-wrap:wrap}
.key{display:inline-flex;min-width:64px;justify-content:center;padding:8px 12px;border-radius:6px;border:1px solid var(--line);background:rgba(10,16,34,.8);font-weight:700;font-size:12px;letter-spacing:.06em}
.key.wait{border-color:var(--c3);color:var(--c3);animation:pulse 1s infinite}
.sw-col{width:26px;height:26px;border-radius:50%;border:2px solid rgba(255,255,255,.3);flex:none}
.ach-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:10px}
.ach{display:flex;gap:12px;align-items:center;padding:10px 12px;border-radius:8px;border:1px solid rgba(255,255,255,.08);background:rgba(10,16,34,.6)}.ach.got{border-color:var(--tc);background:linear-gradient(90deg,rgba(255,255,255,.08),rgba(10,16,34,.6))}.ach:not(.got){opacity:.55}
.ach .dot{width:36px;height:36px;border-radius:50%;border:2px solid var(--tc);display:flex;align-items:center;justify-content:center;flex:none;color:var(--tc)}.ach.got .dot{background:var(--tc);color:#02060f;box-shadow:0 0 14px var(--tc)}
.ach b{font-size:13px;letter-spacing:.04em}.ach small{display:block;color:var(--dim);font-size:11px;line-height:1.3;margin-top:2px}
.bestiary{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:12px}
.bcard{border:1px solid var(--line);border-radius:10px;overflow:hidden;background:rgba(8,12,28,.8)}.bcard canvas{display:block;width:100%;height:120px;background:#04060f}.bcard div{padding:10px 12px}.bcard b{letter-spacing:.12em;text-transform:uppercase;font-size:13px}.bcard p{font-size:12px;color:var(--dim);margin-top:3px;line-height:1.35}
/* HUD */
#hud{position:absolute;inset:0;pointer-events:none;display:none}
#hud.on{display:block}
.hud-tl{position:absolute;left:calc(var(--safe-l) + 14px);top:calc(var(--safe-t) + 10px)}
.score{font-weight:900;font-size:clamp(22px,4.4vw,40px);letter-spacing:.06em;font-variant-numeric:tabular-nums;color:#fff;text-shadow:0 0 14px rgba(25,242,255,.7);line-height:1}
.mult{display:flex;align-items:center;gap:10px;margin-top:6px}.mult b{font-size:clamp(18px,3vw,26px);font-weight:900;color:var(--c3);text-shadow:0 0 12px rgba(255,210,74,.7);min-width:2.4em;font-variant-numeric:tabular-nums;transition:transform .08s}
.mult b.up{transform:scale(1.35)}.mult .bar{width:clamp(70px,12vw,130px)}.mult .bar>i{background:linear-gradient(90deg,var(--c3),#ff7a1a)}
.chain{font-size:11px;letter-spacing:.2em;color:var(--c2);height:14px;margin-top:2px;text-shadow:0 0 8px rgba(255,77,210,.8);font-weight:800}
.hud-tc{position:absolute;left:50%;top:calc(var(--safe-t) + 8px);transform:translateX(-50%);text-align:center}
.wave{font-weight:900;letter-spacing:.3em;font-size:clamp(12px,2vw,16px);color:#fff;text-shadow:0 0 10px rgba(25,242,255,.7)}.wave small{display:block;font-size:10px;font-weight:600;color:var(--dim);letter-spacing:.24em;margin-top:2px}
.hud-tr{position:absolute;right:calc(var(--safe-r) + 14px);top:calc(var(--safe-t) + 10px);display:flex;flex-direction:column;align-items:flex-end;gap:6px}
.pips{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end;max-width:150px}.pips i{display:block;width:22px;height:22px}.pips.b i{width:16px;height:16px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#fff,var(--c3) 45%,#a05a00);box-shadow:0 0 10px rgba(255,210,74,.8)}.pips.b i.off{opacity:.18;box-shadow:none}
.abil{display:flex;align-items:center;gap:8px;font-size:10px;letter-spacing:.18em;font-weight:800;color:#5dffb0}.abil .bar{width:70px}.abil .bar>i{background:#5dffb0}.abil.cd{color:var(--dim)}.abil.cd .bar>i{background:var(--dim)}
.badges{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}.badge{font-size:10px;font-weight:800;letter-spacing:.14em;padding:3px 7px;border-radius:4px;border:1px solid currentColor}
#mm{position:absolute;right:calc(var(--safe-r) + 14px);top:calc(var(--safe-t) + 118px);width:clamp(100px,14vw,170px);aspect-ratio:7/4;border:1px solid var(--line);background:rgba(4,8,20,.55);border-radius:4px;opacity:.9}
.hud-boss{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--safe-b) + 66px);width:min(560px,80vw);text-align:center;display:none}
.hud-boss.on{display:block}.hud-boss b{font-weight:900;letter-spacing:.4em;font-size:13px;text-shadow:0 0 14px rgba(255,77,210,.9);color:#fff}.hud-boss .bar{height:12px;margin-top:6px;border:1px solid rgba(255,77,210,.5);background:rgba(20,6,24,.7)}.hud-boss .bar>i{background:linear-gradient(90deg,#ff4dd2,#ffd24a);transition:width .12s}
.banner{position:absolute;left:0;right:0;top:26%;text-align:center;pointer-events:none;opacity:0}
.banner.show{animation:ban 2.6s ease-out forwards}
@keyframes ban{0%{opacity:0;transform:scale(1.5);letter-spacing:.9em}12%{opacity:1;transform:none;letter-spacing:.3em}78%{opacity:1}100%{opacity:0;transform:translateY(-14px)}}
.banner b{display:block;font-weight:900;font-size:clamp(26px,6.4vw,64px);letter-spacing:.3em;text-transform:uppercase;color:#fff;text-shadow:0 0 22px var(--bc,#19f2ff),0 0 60px var(--bc,#19f2ff)}.banner small{display:block;margin-top:8px;font-size:clamp(11px,1.7vw,15px);letter-spacing:.34em;color:var(--dim);text-transform:uppercase}
.tut{position:absolute;left:50%;transform:translateX(-50%);bottom:calc(var(--safe-b) + 90px);width:min(560px,90vw);text-align:center;display:none;pointer-events:none}.tut.on{display:block}.tut .panel{padding:12px 16px}.tut b{display:block;letter-spacing:.16em;font-size:15px;color:#fff;text-transform:uppercase}.tut span{font-size:13px;color:var(--ink)}.tut .bar{margin-top:8px}
#pop{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
.kbd{display:inline-block;padding:1px 7px;border:1px solid var(--line);border-radius:4px;background:rgba(10,16,34,.85);font-weight:800;font-size:.85em;color:var(--c1)}
/* draft */
.draft{align-items:center;justify-content:center;flex-direction:column;gap:18px}.draft .cards{width:min(980px,100%);grid-template-columns:repeat(3,1fr)}
.dcard{cursor:pointer;min-height:230px;display:flex;flex-direction:column;gap:8px;border-color:var(--rc);background:linear-gradient(170deg,rgba(255,255,255,.07),rgba(8,12,28,.92));animation:dealin .45s cubic-bezier(.2,1.3,.4,1) both}
.dcard:nth-child(2){animation-delay:.08s}.dcard:nth-child(3){animation-delay:.16s}
@keyframes dealin{from{opacity:0;transform:translateY(40px) rotate(3deg)}to{opacity:1;transform:none}}
.dcard:hover,.dcard:focus{box-shadow:0 0 0 2px var(--rc),0 0 36px var(--rc);transform:translateY(-6px)}
.dcard .ic{width:54px;height:54px;border-radius:12px;border:2px solid var(--rc);display:flex;align-items:center;justify-content:center;color:var(--rc);box-shadow:0 0 18px var(--rc)}
.dcard .rar{font-size:10px;letter-spacing:.24em;color:var(--rc);font-weight:800;text-transform:uppercase}
.dcard .lv{margin-top:auto;font-size:11px;color:var(--dim);letter-spacing:.14em;text-transform:uppercase}
.dcard .num{position:absolute;right:12px;top:10px;font-size:11px;color:var(--dim);font-weight:800}
.picks{display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:760px}.picks span{display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border-radius:99px;border:1px solid var(--line);font-size:11px;background:rgba(10,16,34,.7)}
/* modal */
.modal{background:rgba(2,4,10,.7);align-items:center;justify-content:center;z-index:30}.modal .panel{width:min(420px,92vw);text-align:center}.modal p{color:var(--dim);margin:8px 0 16px;font-size:14px;line-height:1.45}
.res-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(120px,1fr));gap:10px;margin:14px 0}.res{padding:10px;border-radius:8px;border:1px solid rgba(255,255,255,.08);background:rgba(10,16,34,.6);text-align:center}.res b{display:block;font-size:20px;font-weight:900;color:#fff;font-variant-numeric:tabular-nums}.res span{font-size:10px;letter-spacing:.2em;color:var(--dim);text-transform:uppercase}
.big{font-size:clamp(34px,8vw,64px);font-weight:900;letter-spacing:.06em;color:#fff;text-shadow:0 0 24px rgba(25,242,255,.7);font-variant-numeric:tabular-nums}
.nb{display:inline-block;margin-left:10px;padding:4px 10px;border-radius:4px;background:var(--c3);color:#1a1000;font-weight:900;font-size:12px;letter-spacing:.16em;vertical-align:middle;animation:pulse 1.2s infinite}
.lb{width:100%;border-collapse:collapse;font-size:13px}.lb td,.lb th{padding:6px 8px;text-align:left;border-bottom:1px solid rgba(255,255,255,.06)}.lb tr.me td{color:var(--c3);font-weight:800}.lb th{font-size:10px;letter-spacing:.2em;color:var(--dim);text-transform:uppercase}
.fps{position:absolute;left:calc(var(--safe-l) + 10px);bottom:calc(var(--safe-b) + 10px);font:11px/1.35 ui-monospace,Consolas,monospace;color:#9fffa8;background:rgba(0,0,0,.55);padding:6px 8px;border-radius:4px;display:none;white-space:pre}
.stick{position:sticky;bottom:56px;z-index:2;padding:10px 0 4px;background:linear-gradient(0deg,rgba(3,5,14,.92) 55%,rgba(3,5,14,0))}
.dev-note{font-size:11px;color:var(--dim)}
@media (max-width:760px){.draft .cards{grid-template-columns:1fr;gap:8px}.dcard{min-height:0;flex-direction:row;align-items:center;padding:10px}.dcard .ic{width:44px;height:44px;flex:none}.dcard .lv{display:none}.btn{font-size:13px}.hud-tr .pips{max-width:120px}.set{flex-wrap:wrap}}
@media (max-height:520px){[data-screen=title] .dev-note{display:none}.screen{scrollbar-width:none}.screen::-webkit-scrollbar{display:none}.logo{font-size:clamp(26px,9vh,50px)}.tag{margin:6px 0 10px}.menu{gap:6px;flex-direction:row;flex-wrap:wrap;width:min(640px,90vw);justify-content:center}.menu .btn{flex:1 1 44%;min-width:150px;min-height:44px;padding:6px 12px}.screen{padding-top:calc(var(--safe-t) + 6px);padding-bottom:calc(var(--safe-b) + 58px)}.draft{gap:8px}.dcard{min-height:0;padding:8px}.dcard .ic{width:38px;height:38px}.res-grid{margin:6px 0}.big{font-size:32px}.hud-boss{bottom:auto;top:calc(var(--safe-t) + 40px);width:min(520px,calc(100vw - 400px))}#mm{top:calc(var(--safe-t) + 96px)}.tut{bottom:calc(var(--safe-b) + 60px)}}
@media (prefers-reduced-motion:reduce){.screen.on,.dcard,.btn.pulse,.nb{animation:none!important}}
.rm *{animation:none!important;transition:none!important}
`;

export class UI {
  constructor(root, g) {
    this.g = g; this.root = root; this.cur = null; this.stack = []; this.cache = {};
    const st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    this.el = $('<div id="vs-ui"></div>'); root.appendChild(this.el);
    this.buildHud();
    this.screens = {};
    this.popups = []; this.arrows = []; this.mmT = 0; this.dispScore = 0; this.lastScore = 0;
    this.modal = null;
  }
  get S() { return this.g.settings; }

  // ------------------------------------------------------------------ nav
  focusables() {
    const top = this.modal || this.screens[this.cur]; if (!top) return [];
    return [...top.querySelectorAll("button:not([disabled]),input[type=range],[data-focus]")].filter((e) => e.offsetParent !== null && e.getBoundingClientRect().width > 0);
  }
  focusFirst() { const f = this.focusables(); const d = (this.modal || this.screens[this.cur] || document).querySelector("[data-default]"); const t = d && d.offsetParent ? d : f[0]; if (t) { t.focus({ preventScroll: true }); } }
  nav(dir) {
    const list = this.focusables(); if (!list.length) return;
    const a = document.activeElement;
    if (!a || !list.includes(a)) { this.focusFirst(); this.g.audio.sfx("ui_move"); return; }
    if (a.tagName === "INPUT" && a.type === "range" && (dir === "left" || dir === "right")) { const step = +a.step || 1, mul = dir === "left" ? -1 : 1; a.value = Math.max(+a.min, Math.min(+a.max, +a.value + mul * step * 5)); a.dispatchEvent(new Event("input", { bubbles: true })); this.g.audio.sfx("ui_move"); return; }
    const r = a.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; let best = null, bs = 1e12;
    for (const e of list) {
      if (e === a) continue; const q = e.getBoundingClientRect(), x = q.left + q.width / 2, y = q.top + q.height / 2, dx = x - cx, dy = y - cy;
      const ok = dir === "up" ? dy < -4 : dir === "down" ? dy > 4 : dir === "left" ? dx < -4 : dx > 4; if (!ok) continue;
      const prim = dir === "up" || dir === "down" ? Math.abs(dy) : Math.abs(dx), perp = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy), s = prim + perp * 2.2;
      if (s < bs) { bs = s; best = e; }
    }
    if (best) { best.focus(); best.scrollIntoView({ block: "nearest", inline: "nearest" }); this.g.audio.sfx("ui_move"); }
  }
  accept() { const a = document.activeElement; if (a && a.tagName === "BUTTON") a.click(); else this.focusFirst(); }
  back() { if (this.modal) { this.closeModal(false); return; } const s = this.screens[this.cur]; if (s && s._back) s._back(); }

  // ------------------------------------------------------------------ screens plumbing
  mount(name, html, opts = {}) {
    let s = this.screens[name]; if (s) s.remove();
    s = this.screens[name] = $(`<section class="screen ${opts.cls || ""}" data-screen="${name}" aria-label="${esc(opts.label || name)}"></section>`);
    s.innerHTML = html; s._back = opts.back; this.el.appendChild(s); this.wire(s); return s;
  }
  wire(s) {
    s.addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && !b.dataset.mute) this.g.audio.sfx(b.dataset.back ? "ui_back" : "ui_select"); });
    s.addEventListener("pointerover", (e) => { const b = e.target.closest("button,input[type=range]"); if (b && e.pointerType === "mouse" && document.activeElement !== b) b.focus({ preventScroll: true }); });
  }
  show(name, data) {
    for (const k in this.screens) this.screens[k].classList.remove("on");
    this.cur = name; const fn = this["s_" + name]; if (!fn) return; fn.call(this, data); const s = this.screens[name]; s.classList.add("on");
    s.scrollTop = 0; this.g.input.ui = this; this.g.input.uiMode = true;
    setTimeout(() => this.focusFirst(), 60);
  }
  hideAll() { for (const k in this.screens) this.screens[k].classList.remove("on"); this.cur = null; }
  openModal(html, onClose) {
    this.closeModal(true); const m = this.modal = $(`<div class="screen modal on" role="dialog" aria-modal="true"><div class="panel">${html}</div></div>`); m._close = onClose; this.el.appendChild(m); this.wire(m); setTimeout(() => this.focusFirst(), 30); return m;
  }
  closeModal(silent) { if (!this.modal) return; const m = this.modal; this.modal = null; m.remove(); if (!silent && m._close) m._close(false); if (this.cur) setTimeout(() => this.focusFirst(), 30); }
  confirm(title, text, yes, onYes, danger = true) {
    const m = this.openModal(`<div class="h1" style="font-size:20px">${esc(title)}</div><p>${esc(text)}</p><div class="col"><button class="btn ${danger ? "danger" : "primary"}" data-yes>${esc(yes)}</button><button class="btn" data-no data-default data-back="1">Cancel</button></div>`);
    m.querySelector("[data-yes]").onclick = () => { this.closeModal(true); onYes(); }; m.querySelector("[data-no]").onclick = () => this.closeModal(true);
  }

  // ------------------------------------------------------------------ title
  s_title() {
    const g = this.g, sv = g.save, lv = levelFromXp(sv.xp), best = bestSurvivalScore(sv), first = !sv.tutorialDone;
    const d = dailyInfo();
    const html = `<div class="center" style="width:100%;margin:auto">
      <div class="logo">Vector<br>Storm<small>Survive the geometry</small></div>
      <div class="tag">${first ? "New pilot detected" : "Welcome back, pilot"} &middot; Level ${lv.level}${best ? " &middot; Best " + fmtNum(best) : ""}</div>
      <div class="menu" role="menu">
        ${first ? `<button class="btn primary pulse" data-act="tutorial" data-default>${icon("tutor")}Flight school<span class="sub">2 min</span></button>` : ""}
        <button class="btn ${first ? "" : "primary"}" data-act="play" ${first ? "" : "data-default"}>${icon("play")}Play<span class="sub">Survival &middot; Boss Rush</span></button>
        <button class="btn" data-act="daily">${icon("daily")}Daily seed<span class="sub">${d.key}</span></button>
        <button class="btn" data-act="stats">${icon("stats")}Stats</button>
        <button class="btn" data-act="ach">${icon("trophy")}Achievements<span class="sub">${g.ach.count}/${g.ach.total}</span></button>
        <button class="btn" data-act="howto">${icon("help")}How to play</button>
        <button class="btn" data-act="settings">${icon("gear")}Settings</button>
        ${first ? "" : `<button class="btn" data-act="tutorial">${icon("tutor")}Flight school</button>`}
      </div>
      <div class="dev-note" style="margin-top:18px">${g.input.device === "touch" ? "Two thumbs: left to fly, right to aim and fire" : g.input.device === "pad" ? "Gamepad connected" : "WASD to fly &middot; mouse to aim and fire &middot; Space to bomb"} &middot; v${VERSION}</div>
    </div>`;
    const s = this.mount("title", html, { label: "Main menu" });
    s.querySelector(".menu").addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act; if (a === "tutorial") g.startRun({ mode: "tutorial" }); else if (a === "play") this.show("select", { mode: sv.sel.mode === "daily" ? "survival" : sv.sel.mode }); else if (a === "daily") this.show("select", { mode: "daily" }); else this.show(a); });
  }

  // ------------------------------------------------------------------ select
  s_select(data = {}) {
    const g = this.g, sv = g.save, sel = sv.sel; const mode = data.mode || sel.mode; sel.mode = mode;
    if (!sv.unlocked.ships.includes(sel.ship)) sel.ship = "delta"; if (mode === "daily") sel.ship = "delta";
    const d = dailyInfo(), mut = mutatorForSeed(d.seed), lv = levelFromXp(sv.xp).level;
    const modes = [["survival", "Survival", "Endless waves. Boss every 5th. Draft an upgrade after each wave."], ["bossrush", "Boss Rush", "Six bosses back to back. Upgrade between fights. Beat the clock."], ["daily", "Daily Seed", "Same waves, same cards for everyone today. Ship fixed to DELTA."]];
    const bestKey = mode === "daily" ? null : mode + ":" + sel.difficulty, bestV = mode === "daily" ? (sv.daily[d.key] || {}).score : (sv.bests[bestKey] || {}).score;
    const shipCard = (s) => {
      const locked = !sv.unlocked.ships.includes(s.id), dis = mode === "daily" && s.id !== "delta";
      const bar = (v, mx) => `<div class="bar"><i style="width:${Math.min(100, (v / mx) * 100)}%"></i></div>`;
      const u = s.unlock.level ? `Unlocks at level ${s.unlock.level}` + (s.unlock.orWave ? ` or reach wave ${s.unlock.orWave}` : "") : "";
      return `<button class="card ${sel.ship === s.id ? "sel" : ""} ${locked ? "locked" : ""}" data-ship="${s.id}" ${locked || dis ? "aria-disabled=true" : ""} ${sel.ship === s.id ? "data-default" : ""}>
        <div class="row">${shapeSvg("ship_" + s.id, locked ? "#667" : "#19f2ff", 46)}<div class="grow"><div class="nm">${s.name}</div><div class="ds" style="margin:0">${s.role}</div></div>${locked ? icon("lock", 20) : ""}</div>
        <div class="ds">${locked ? esc(u) : esc(s.blurb)}</div>
        <div class="stat">Speed ${bar(s.speed, 420)}</div><div class="stat">Firepower ${bar(s.fire * s.dmg * s.bsize, 11)}</div><div class="stat">Hull ${bar(s.lives, 4)}</div><div class="stat">Bombs ${bar(s.bombs, 4)}</div></button>`;
    };
    const html = `<div class="wrap">
      <div class="top"><button class="btn sm" data-back="1" data-act="back">${icon("back", 18)}Back</button><div class="h1 grow">Choose your run</div><div class="chip">Level ${lv}</div></div>
      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(230px,1fr));margin-bottom:12px">${modes.map((m) => `<button class="card ${mode === m[0] ? "sel" : ""}" data-mode="${m[0]}"><div class="nm">${m[1]}</div><div class="ds">${m[2]}</div>${m[0] === "daily" ? `<div class="ds" style="color:var(--c3)">Today: ${esc(mut.name)} &mdash; ${esc(mut.desc)}</div>` : ""}</button>`).join("")}</div>
      <div class="panel col" style="margin-bottom:12px"><div class="row" style="flex-wrap:wrap"><div class="h2" style="margin:0">Difficulty</div>
        <div class="sel-pick">${Object.values(DIFFICULTY).map((x) => `<button class="chip ${sel.difficulty === x.id ? "sel" : ""}" data-diff="${x.id}" ${mode === "daily" ? "disabled" : ""}>${x.name}</button>`).join("")}</div></div>
        <div class="dev-note" id="diffnote">${mode === "daily" ? "Daily seed always plays on Normal." : esc(DIFFICULTY[sel.difficulty].blurb)}</div></div>
      <div class="h2">Ship</div><div class="cards" style="margin-bottom:12px">${SHIPS.map(shipCard).join("")}</div>
      <div class="panel" style="margin-bottom:12px"><div class="h2">Colours &amp; trail</div><div class="sel-pick" id="pal">${PALETTES.map((p) => { const ok = sv.unlocked.palettes.includes(p.id); return `<button class="chip ${sel.palette === p.id ? "sel" : ""}" data-pal="${p.id}" ${ok ? "" : "disabled"} title="${ok ? "" : "Level " + p.level}"><span class="sw-col" style="background:linear-gradient(135deg,${p.p},${p.p2});width:16px;height:16px"></span>${p.name}${ok ? "" : ` &middot; L${p.level}`}</button>`; }).join("")}</div>
        <div class="sel-pick" style="margin-top:8px">${TRAILS.map((t) => { const ok = sv.unlocked.trails.includes(t.id); return `<button class="chip ${sel.trail === t.id ? "sel" : ""}" data-trail="${t.id}" ${ok ? "" : "disabled"}>${t.name} trail${ok ? "" : ` &middot; L${t.level}`}</button>`; }).join("")}</div></div>
      <div class="row stick" style="margin-top:auto;flex-wrap:wrap"><div class="grow dev-note">${bestV ? "Your best here: <b style='color:#fff'>" + fmtNum(bestV) + "</b>" : "No score here yet &mdash; set one."}</div><button class="btn primary" style="min-width:min(260px,100%)" data-act="go">${icon("play")}Launch</button></div>
    </div>`;
    const s = this.mount("select", html, { label: "Run setup", back: () => this.show("title") });
    s.addEventListener("click", (e) => {
      const t = e.target.closest("button"); if (!t) return;
      if (t.dataset.act === "back") return this.show("title");
      if (t.dataset.mode) { sel.mode = t.dataset.mode; g.persist(); return this.show("select", { mode: t.dataset.mode }); }
      if (t.dataset.diff) { sel.difficulty = t.dataset.diff; g.persist(); return this.show("select", { mode }); }
      if (t.dataset.ship) { const sh = SHIPS.find((x) => x.id === t.dataset.ship); if (!sv.unlocked.ships.includes(sh.id) || mode === "daily") { g.audio.sfx("ui_back"); return; } sel.ship = sh.id; g.persist(); return this.show("select", { mode }); }
      if (t.dataset.pal) { sel.palette = t.dataset.pal; g.persist(); g.view.setPalette(sel.palette); return this.show("select", { mode }); }
      if (t.dataset.trail) { sel.trail = t.dataset.trail; g.persist(); g.view.trailStyle = sel.trail; return this.show("select", { mode }); }
      if (t.dataset.act === "go") g.startRun({ mode, difficulty: mode === "daily" ? "normal" : sel.difficulty, ship: mode === "daily" ? "delta" : sel.ship });
    });
    this.refocus = () => { const el = s.querySelector("[data-act=go]"); if (el) el.focus(); };
  }

  // ------------------------------------------------------------------ settings
  s_settings(data = {}) {
    const g = this.g, S = g.settings, tab = data.tab || this.cache.setTab || "audio"; this.cache.setTab = tab;
    const tabs = [["audio", "Audio"], ["video", "Video"], ["play", "Gameplay"], ["access", "Accessibility"], ["controls", "Controls"]];
    const sw = (k, label, sub) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ""}</label><button class="sw" role="switch" aria-checked="${!!S[k]}" aria-label="${esc(label)}" data-tog="${k}"></button></div>`;
    const sl = (k, label, min, max, step, fmt, sub) => `<div class="set"><label>${label}${sub ? `<small>${sub}</small>` : ""}</label><input type="range" min="${min}" max="${max}" step="${step}" value="${S[k]}" data-sl="${k}" aria-label="${esc(label)}" style="--p:${((S[k] - min) / (max - min)) * 100}%"><span style="min-width:44px;text-align:right;font-variant-numeric:tabular-nums" data-v="${k}">${fmt(S[k])}</span></div>`;
    const pct = (v) => Math.round(v * 100) + "%";
    let body = "";
    if (tab === "audio") body = sl("master", "Master volume", 0, 1, 0.05, pct) + sl("music", "Music", 0, 1, 0.05, pct) + sl("sfx", "Sound effects", 0, 1, 0.05, pct) + `<div class="set"><label>Test sound<small>Plays a shot, a kill and a pickup</small></label><button class="btn sm" data-act="testsnd" data-mute="1">Play</button></div>`;
    else if (tab === "video") body = `<div class="set"><label>Quality<small>Auto lowers detail if frame rate drops</small></label><div class="sel-pick">${["auto", "high", "medium", "low"].map((q) => `<button class="chip ${S.quality === q ? "sel" : ""}" data-q="${q}">${q}</button>`).join("")}</div></div>` + sl("zoom", "Camera zoom-out", 0.85, 2.2, 0.05, (v) => Math.round(v * 100) + "%", "See more of the arena. Also: mouse wheel, [ and ] keys, or pinch") + sw("bloom", "Bloom glow") + sw("aberration", "Chromatic aberration", "Colour fringing on hits") + sw("scanlines", "Scanlines") + sw("vignette", "Vignette") + sl("shake", "Screen shake", 0, 1, 0.1, pct) + sw("showFps", "FPS overlay", "Also toggled with F3");
    else if (tab === "play") body = sl("aimAssist", "Aim assist", -1, 1, 0.1, (v) => (v < 0 ? "Auto" : pct(v)), "Auto = on for touch and gamepad, off for mouse") + sl("deadzone", "Stick deadzone", 0.05, 0.4, 0.01, pct) + sw("leftHanded", "Left-handed touch layout", "Swaps the move and aim sides") + sw("popups", "Score popups") + sw("hints", "Off-screen threat arrows");
    else if (tab === "access") body = `<div class="set"><label>Colour-blind palette<small>Re-colours enemies. Shapes never change.</small></label><div class="sel-pick">${[["off", "Standard"], ["deut", "Deuteranopia"], ["trit", "Tritanopia"], ["hc", "High contrast"]].map((q) => `<button class="chip ${S.colorblind === q[0] ? "sel" : ""}" data-cb="${q[0]}">${q[1]}</button>`).join("")}</div></div>` + sw("reduceMotion", "Reduce motion", "Less shake, fewer particles, no aberration, no zoom punches") + sw("flashSafe", "Flash-safe mode", "Caps full-screen flashes and disables rumble") + `<div class="set"><label>Palette preview</label><div class="row">${["blue", "pink", "green", "orange", "red", "yellow"].map((c) => `<span class="sw-col" style="background:${ENEMY_COLORS[S.colorblind || "off"][c]}"></span>`).join("")}</div></div>`;
    else body = `<div class="dev-note" style="margin-bottom:6px">Click a key, then press the new key. Esc cancels. Gamepad: left stick move, right stick aim, RT fire, B / LT bomb, A / LB / RB ability, Start pause.</div>` + Object.keys(ACTION_LABELS).map((a) => `<div class="set"><label>${ACTION_LABELS[a]}</label><div class="row">${[0, 1].map((i) => `<button class="key" data-rb="${a}:${i}">${keyLabel(g.input.bind[a][i])}</button>`).join("")}</div></div>`).join("") + `<div class="set"><label>Reset all bindings</label><button class="btn sm danger" data-act="rbreset">Reset</button></div>`;
    const html = `<div class="wrap" style="max-width:820px"><div class="top"><button class="btn sm" data-back="1" data-act="back">${icon("back", 18)}Back</button><div class="h1 grow">Settings</div></div>
      <div class="tabs">${tabs.map((t) => `<button class="chip ${tab === t[0] ? "sel" : ""}" data-tab="${t[0]}">${t[1]}</button>`).join("")}</div>
      <div class="panel">${body}</div></div>`;
    const ret = data.from || this.cache.setFrom || "title"; this.cache.setFrom = ret;
    const s = this.mount("settings", html, { label: "Settings", back: () => { g.input.cancelRebind(); this.show(ret); } });
    s.addEventListener("click", (e) => {
      const t = e.target.closest("button"); if (!t) return; const d = t.dataset;
      if (d.act === "back") return this.show(ret);
      if (d.tab) return this.show("settings", { tab: d.tab });
      if (d.tog) { g.setSetting(d.tog, !S[d.tog]); t.setAttribute("aria-checked", String(!!S[d.tog])); return; }
      if (d.q) { g.setSetting("quality", d.q); return this.show("settings", { tab }); }
      if (d.cb) { g.setSetting("colorblind", d.cb); return this.show("settings", { tab }); }
      if (d.act === "testsnd") { const a = g.audio; a.unlock(); a.sfx("shoot"); setTimeout(() => a.sfx("kill", { chain: 4 }), 120); setTimeout(() => a.sfx("pickup"), 300); return; }
      if (d.act === "rbreset") { g.input.resetBindings(); return this.show("settings", { tab }); }
      if (d.rb) { const [a, i] = d.rb.split(":"); t.textContent = "Press a key…"; t.classList.add("wait"); g.input.startRebind(a, +i, () => this.show("settings", { tab })); }
    });
    s.addEventListener("input", (e) => { const t = e.target; if (t.dataset.sl) { const k = t.dataset.sl, v = +t.value; g.setSetting(k, v); const mn = +t.min, mx = +t.max; t.style.setProperty("--p", ((v - mn) / (mx - mn)) * 100 + "%"); const out = s.querySelector(`[data-v="${k}"]`); if (out) out.textContent = k === "aimAssist" ? (v < 0 ? "Auto" : Math.round(v * 100) + "%") : Math.round(v * 100) + "%"; if (k === "sfx") g.audio.sfx("ui_move"); } });
  }

  // ------------------------------------------------------------------ stats / achievements
  s_stats() {
    const g = this.g, sv = g.save, st = sv.stats, lv = levelFromXp(sv.xp), d = dailyInfo();
    const rows = Object.keys(sv.bests).sort().map((k) => { const [m, df] = k.split(":"); const b = sv.bests[k]; return `<div class="kv"><span>${m === "bossrush" ? "Boss Rush" : "Survival"} &middot; ${DIFFICULTY[df] ? DIFFICULTY[df].name : df}</span><b>${fmtNum(b.score)} &middot; wave ${b.wave}</b></div>`; }).join("") || `<div class="dev-note">No runs yet.</div>`;
    const dl = Object.keys(sv.daily).sort().reverse().slice(0, 5).map((k) => `<div class="kv"><span>Daily ${k}</span><b>${fmtNum(sv.daily[k].score)}</b></div>`).join("");
    const html = `<div class="wrap" style="max-width:900px"><div class="top"><button class="btn sm" data-back="1" data-act="back">${icon("back", 18)}Back</button><div class="h1 grow">Pilot stats</div></div>
      <div class="panel" style="margin-bottom:12px"><div class="row"><div class="big" style="font-size:40px">LV ${lv.level}</div><div class="grow"><div class="bar" style="height:10px"><i style="width:${lv.need ? (lv.into / lv.need) * 100 : 100}%"></i></div><div class="dev-note" style="margin-top:6px">${lv.need ? fmtNum(lv.into) + " / " + fmtNum(lv.need) + " XP to level " + (lv.level + 1) : "Max level"}</div></div></div></div>
      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(280px,1fr))"><div class="panel"><div class="h2">Personal bests</div>${rows}${dl ? `<div class="h2" style="margin-top:12px">Recent daily seeds</div>${dl}` : ""}</div>
      <div class="panel"><div class="h2">Lifetime</div>
        ${[["Runs", st.runs], ["Enemies destroyed", st.kills], ["Bosses defeated", st.bossKills], ["Time played", fmtTime(st.playtime)], ["Highest wave", st.maxWave], ["Highest multiplier", "x" + st.maxMult], ["Best score", st.bestScore], ["Bombs used", st.bombs], ["Geoms collected", st.geoms], ["Boss Rush clears", st.bossRushClears], ["Ships unlocked", sv.unlocked.ships.length + "/" + SHIPS.length]].map((r) => `<div class="kv"><span>${r[0]}</span><b>${typeof r[1] === "number" ? fmtNum(r[1]) : r[1]}</b></div>`).join("")}</div></div></div>`;
    const s = this.mount("stats", html, { label: "Stats", back: () => this.show("title") }); s.addEventListener("click", (e) => { if (e.target.closest("[data-act=back]")) this.show("title"); });
  }
  s_ach() {
    const g = this.g, list = g.ach.list(), got = list.filter((a) => a.earned).length;
    const html = `<div class="wrap" style="max-width:1000px"><div class="top"><button class="btn sm" data-back="1" data-act="back">${icon("back", 18)}Back</button><div class="h1 grow">Achievements</div><div class="chip">${got} / ${list.length}</div></div>
      <div class="dev-note" style="margin-bottom:10px">${g.ach.signedIn ? "Saved to your ForgeFlow profile." : "Sign in to ForgeFlow Games to save achievements and earn XP on your profile."}</div>
      <div class="ach-grid">${list.map((a) => `<div class="ach ${a.earned ? "got" : ""}" style="--tc:${TIER[a.tier]}"><div class="dot">${a.earned ? icon("check", 20, 2.4) : icon("lock", 18)}</div><div><b>${esc(a.name)}</b><small>${esc(a.description)}</small><small style="color:${TIER[a.tier]};text-transform:uppercase;letter-spacing:.14em;font-size:10px">${a.tier}</small></div></div>`).join("")}</div></div>`;
    const s = this.mount("ach", html, { label: "Achievements", back: () => this.show("title") }); s.addEventListener("click", (e) => { if (e.target.closest("[data-act=back]")) this.show("title"); });
  }

  // ------------------------------------------------------------------ how to play (live examples)
  s_howto() {
    const g = this.g, touch = g.input.device === "touch";
    const ids = Object.keys(ENEMIES);
    const html = `<div class="wrap" style="max-width:1100px"><div class="top"><button class="btn sm" data-back="1" data-act="back">${icon("back", 18)}Back</button><div class="h1 grow">How to play</div></div>
      <div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(250px,1fr));margin-bottom:14px">
        <div class="panel"><div class="h2">${icon("kb", 18)} Keyboard + mouse</div><div class="kv"><span>Fly</span><b>WASD</b></div><div class="kv"><span>Aim</span><b>Mouse</b></div><div class="kv"><span>Fire</span><b>Hold left click</b></div><div class="kv"><span>Bomb</span><b>Space</b></div><div class="kv"><span>Ship ability</span><b>Shift / right click</b></div><div class="kv"><span>Pause</span><b>Esc</b></div></div>
        <div class="panel"><div class="h2">${icon("pad", 18)} Gamepad</div><div class="kv"><span>Fly</span><b>Left stick</b></div><div class="kv"><span>Aim + fire</span><b>Right stick / RT</b></div><div class="kv"><span>Bomb</span><b>B / LT</b></div><div class="kv"><span>Ability</span><b>A / LB / RB</b></div><div class="kv"><span>Pause</span><b>Start</b></div></div>
        <div class="panel"><div class="h2">${icon("touch", 18)} Touch</div><div class="kv"><span>Fly</span><b>Left thumb drag</b></div><div class="kv"><span>Aim + fire</span><b>Right thumb drag</b></div><div class="kv"><span>Bomb / skill</span><b>On-screen buttons</b></div></div></div>
      <div class="panel" style="margin-bottom:14px"><div class="h2">The rules of the storm</div><div class="ds" style="font-size:13px;line-height:1.6;color:var(--ink)">Kill enemies to drop <b style="color:#6dffa6">geoms</b>. Collect geoms to raise your <b style="color:var(--c3)">multiplier</b> (up to x99). Chain kills quickly for bonus points. Getting hit costs a life and resets your multiplier. Bombs clear the screen. After every wave pick <b>one of three upgrade cards</b>. Every fifth wave is a <b style="color:var(--c2)">boss</b>. Mini-events (blackout, gravity storm, surge, geometry rain) change the rules for a few seconds.</div></div>
      <div class="h2">Enemy field guide ${touch ? "" : "(live)"}</div>
      <div class="bestiary" id="best">${ids.map((id) => `<div class="bcard"><canvas width="360" height="170" data-en="${id}"></canvas><div><b style="color:${ENEMY_COLORS[this.S.colorblind || "off"][ENEMIES[id].col]}">${ENEMIES[id].name}</b><p>${esc(ENEMIES[id].blurb)}</p></div></div>`).join("")}${BOSSES.map((b, i) => `<div class="bcard"><canvas width="360" height="170" data-boss="${i}"></canvas><div><b style="color:${ENEMY_COLORS[this.S.colorblind || "off"][b.col]}">Boss &middot; ${b.name}</b><p>${esc(b.sub)}. ${b.phases.length} phases.</p></div></div>`).join("")}</div>
      <div class="h2" style="margin-top:16px">Upgrade cards</div><div class="cards" style="grid-template-columns:repeat(auto-fit,minmax(230px,1fr))">${CARDS.map((c) => `<div class="panel row" style="padding:10px"><span style="color:${RARITY[c.rarity]}">${icon(c.icon, 26)}</span><div><b style="font-size:13px">${esc(c.name)}</b><div class="dev-note">${esc(c.desc(1))}</div></div></div>`).join("")}</div></div>`;
    const s = this.mount("howto", html, { label: "How to play", back: () => { this.stopBestiary(); this.show("title"); } });
    s.addEventListener("click", (e) => { if (e.target.closest("[data-act=back]")) { this.stopBestiary(); this.show("title"); } });
    this.startBestiary(s);
  }
  startBestiary(s) {
    this.stopBestiary();
    const cvs = [...s.querySelectorAll("canvas[data-en],canvas[data-boss]")]; const items = [];
    for (const cv of cvs) {
      const type = cv.dataset.en, bi = cv.dataset.boss;
      const sim = new Sim({ seed: 99 + items.length, god: true, mode: type ? "survival" : "bossrush", startWave: bi != null ? +bi + 1 : 1 }); sim.holdDirector = true; sim.phase = "wave"; sim.eb.length = 0;
      sim.enemies.length = 0; sim.player.x = 1400; sim.player.y = 800; sim.player.inv = 99999; sim.player.aim = 0; sim.mutator = sim.mutator;
      const mk = () => { sim.enemies.length = 0; if (type) { const e = sim.spawnEnemy(type, 1400 + 200, 800 - 50, { warp: 0.6 }); if (type === "mimic") { e.x = 1400 + 170; } if (type === "swarm") for (let i = 0; i < 12; i++) sim.spawnEnemy("swarm", 1400 + 210 + (i % 4) * 14, 800 + (i / 4 | 0) * 14, { warp: 0.2 }); } else { sim.bossSpawned = false; sim.holdDirector = false; sim.phase = "wave"; } };
      mk(); items.push({ cv, ctx: cv.getContext("2d"), sim, type, bi, t: 0, mk });
    }
    let last = performance.now(), acc = 0;
    const loop = (now) => {
      this._bestRaf = requestAnimationFrame(loop); const dt = Math.min(0.1, (now - last) / 1000); last = now; acc += dt; if (acc < 1 / 30) return; const n = Math.min(3, Math.floor(acc * 60)); acc = 0;
      const vh = innerHeight; for (const it of items) {
        const r = it.cv.getBoundingClientRect(); if (r.bottom < 0 || r.top > vh) continue;
        for (let k = 0; k < n; k++) { const P = it.sim.player; P.x = 1400 + Math.sin(it.t * 0.5) * 70; P.y = 800 + Math.cos(it.t * 0.7) * 40; it.t += 1 / 60; it.sim.step(1 / 60, {}); it.sim.drain(); if (it.sim.phase === "clear" || it.sim.phase === "draft" || it.sim.phase === "intro" && !it.bi) { it.sim.phase = "wave"; } }
        if (it.bi != null) { if (it.sim.boss) { const b = it.sim.boss; if (b.hp < b.maxHp * 0.9) b.hp = b.maxHp; b.invuln = 0; } if (!it.sim.boss && it.t > 3) it.mk(); }
        else { const alive = it.sim.enemies.some((e) => !e.dead && (e.type === it.type)); if (!alive && it.t > 1) { it.t = 0; it.mk(); } if (it.t > 14) { it.t = 0; it.mk(); } }
        this.drawMini(it);
      }
    };
    this._bestRaf = requestAnimationFrame(loop);
  }
  stopBestiary() { if (this._bestRaf) cancelAnimationFrame(this._bestRaf); this._bestRaf = 0; }
  drawMini(it) {
    const { ctx, sim, cv } = it, W = cv.width, H = cv.height, P = sim.player, boss = it.bi != null;
    const scale = boss ? 0.3 : 0.72; let cx = P.x, cy = P.y; if (boss && sim.boss) { cx = (P.x + sim.boss.x) / 2; cy = (P.y + sim.boss.y) / 2; }
    ctx.fillStyle = "#04060f"; ctx.fillRect(0, 0, W, H);
    const tx = (x) => (x - cx) * scale + W / 2, ty = (y) => (y - cy) * scale + H / 2, cm = ENEMY_COLORS[this.S.colorblind || "off"];
    ctx.strokeStyle = "rgba(25,242,255,.12)"; ctx.lineWidth = 1; ctx.beginPath(); for (let x = Math.floor((cx - 400) / 80) * 80; x < cx + 400; x += 80) { ctx.moveTo(tx(x), 0); ctx.lineTo(tx(x), H); } for (let y = Math.floor((cy - 300) / 80) * 80; y < cy + 300; y += 80) { ctx.moveTo(0, ty(y)); ctx.lineTo(W, ty(y)); } ctx.stroke();
    const poly = (key, x, y, r, a, col, fill = true) => { const pts = SHAPES[key].pts; ctx.beginPath(); const ca = Math.cos(a), sa = Math.sin(a); pts.forEach((p, i) => { const px = tx(x) + (p[0] * ca - p[1] * sa) * r * scale, py = ty(y) + (p[0] * sa + p[1] * ca) * r * scale; i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.closePath(); ctx.shadowColor = col; ctx.shadowBlur = 10; ctx.lineWidth = 2; ctx.strokeStyle = col; if (fill) { ctx.fillStyle = col + "26"; ctx.fill(); } ctx.stroke(); ctx.shadowBlur = 0; };
    for (const b of sim.beams) { ctx.strokeStyle = b.t < b.warn ? "rgba(255,80,80,.45)" : "#ff6a5a"; ctx.lineWidth = b.t < b.warn ? 1 : Math.max(2, b.w * scale); ctx.beginPath(); ctx.moveTo(tx(b.x), ty(b.y)); ctx.lineTo(tx(b.x + Math.cos(b.a) * 1500), ty(b.y + Math.sin(b.a) * 1500)); ctx.stroke(); }
    for (const e of sim.enemies) {
      if (e.dead) continue; const col = cm[e.def.col] || "#fff";
      const key = e.type === "mimic" && e.hidden ? "geom" : e.type === "mimic" ? "mimic" : e.def.shape; const ang = ["snake", "kamikaze", "swarm", "prism", "guardian", "seeker"].includes(e.type) || e.type === "boss" && e.def.move === "serpent" ? e.a : e.spin;
      const sc = e.warp > 0 ? e.r * 0.4 : e.type === "mimic" && e.hidden ? 6.5 : e.r;
      if (e.type === "snake") { for (let k = 0; k < e.st.segs; k++) { const t = e.st.trail, i = (k + 1) * 4; if (i * 2 + 1 < t.length) poly("snakeseg", t[i * 2], t[i * 2 + 1], 10, 0, col); } }
      if (e.type === "boss" && e.def.move === "serpent") { for (let k = 0; k < e.def.tail; k++) { const t = e.st.trail, i = (k + 1) * 9; if (i * 2 + 1 < t.length) poly("snakeseg", t[i * 2], t[i * 2 + 1], Math.max(14, e.r * 0.62 - k * 2.2), 0, col); } }
      poly(key, e.x, e.y, sc, ang, e.frozen > 0 ? "#9fe8ff" : col);
      if (e.type === "guardian") poly("shieldarc", e.x, e.y, e.r * 1.08, e.st.sh, cm.teal, true);
      if (e.type === "well" || e.type === "anomaly") { poly("wellring", e.x, e.y, e.r * 1.7, it.t, "#a05cff", false); }
      if (e.type === "prism" && e.st.mode === "aim" || e.type === "sniper" && e.st.mode === "aim") { ctx.strokeStyle = "rgba(255,200,80,.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(tx(e.x), ty(e.y)); ctx.lineTo(tx(e.x + Math.cos(e.st.ba) * 1200), ty(e.y + Math.sin(e.st.ba) * 1200)); ctx.stroke(); }
    }
    for (const b of sim.eb) { ctx.fillStyle = cm.hostile; ctx.shadowColor = cm.hostile; ctx.shadowBlur = 8; ctx.beginPath(); ctx.arc(tx(b.x), ty(b.y), Math.max(2, b.r * scale), 0, 6.3); ctx.fill(); ctx.shadowBlur = 0; }
    poly("ship_delta", P.x, P.y, 20, 0, "#19f2ff");
  }

  // ------------------------------------------------------------------ pause / game over / draft
  s_pause() {
    const g = this.g, sim = g.sim;
    const html = `<div class="center scrim" style="width:100%"><div class="h1" style="margin-bottom:6px">Paused</div><div class="tag" style="margin:6px 0 18px">${sim ? "Wave " + sim.wave + " &middot; " + fmtNum(sim.sc.score) : ""}</div>
      <div class="menu"><button class="btn primary" data-act="resume" data-default>${icon("play")}Resume</button><button class="btn" data-act="restart">Restart run</button><button class="btn" data-act="settings">${icon("gear")}Settings</button><button class="btn" data-act="howto">${icon("help")}How to play</button><button class="btn danger" data-act="quit">Quit to menu</button></div></div>`;
    const s = this.mount("pause", html, { label: "Pause menu", cls: "scrim", back: () => g.resume() });
    s.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act;
      if (a === "resume") g.resume(); else if (a === "restart") this.confirm("Restart this run?", "Your current run will be lost.", "Restart", () => g.restart()); else if (a === "quit") this.confirm("Quit to menu?", "Your current run will be lost. Progress already earned is kept.", "Quit", () => g.quitToTitle()); else if (a === "settings") this.show("settings", { from: "pause" }); else if (a === "howto") this.show("howto"); });
  }
  s_draft(data) {
    const g = this.g, sim = g.sim, cards = data.cards;
    const html = `<div class="draft center" style="width:100%"><div><div class="h2" style="text-align:center">${sim && sim.mode === "tutorial" ? "Upgrade draft" : "Wave " + sim.wave + " cleared"}</div><div class="h1" style="text-align:center">Choose an upgrade</div></div>
      <div class="cards">${cards.map((c, i) => { const d = CARD_BY_ID[c.id]; return `<button class="card dcard" style="--rc:${RARITY[d.rarity]}" data-pick="${i}" ${i === 0 ? "data-default" : ""}><span class="num">${i + 1}</span><div class="ic">${icon(d.icon, 30)}</div><div class="rar">${d.rarity} &middot; ${d.cat}</div><div class="nm">${esc(d.name)}</div><div class="ds">${esc(d.desc(c.level))}</div><div class="lv">${c.level > 1 ? "Level " + (c.level - 1) + " &rarr; " + c.level : "New"}${d.max > 1 ? " &middot; max " + d.max : ""}</div></button>`; }).join("")}</div>
      <div class="picks">${Object.keys(sim.picks).map((id) => `<span style="color:${RARITY[CARD_BY_ID[id].rarity]}">${icon(CARD_BY_ID[id].icon, 14)}${esc(CARD_BY_ID[id].name)} ${sim.picks[id]}</span>`).join("")}</div>
      <button class="btn sm" data-skip="1">Skip &mdash; take +1 bomb</button></div>`;
    const s = this.mount("draft", html, { label: "Upgrade draft", cls: "scrim" });
    s.addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.pick != null) g.pickCard(+b.dataset.pick); else if (b.dataset.skip) g.skipCard(); });
  }
  s_over(r) {
    const g = this.g, win = r.won, sm = r.summary, lvB = r.res.levelBefore, lvA = r.res.levelAfter, sv = g.save;
    const key = sm.mode === "daily" ? "daily:" + sm.dailyKey : sm.mode + ":" + sm.difficulty, board = sv.board[key] || [];
    const html = `<div class="wrap" style="max-width:860px;margin:auto"><div class="center" style="margin-bottom:6px"><div class="h2">${r.tutorial ? "Flight school" : win ? (sm.mode === "bossrush" ? "Boss Rush cleared" : "Victory") : "Run over"}</div>
      <div class="big">${fmtNum(sm.score)}${r.res.newBest && !r.tutorial ? '<span class="nb">NEW BEST</span>' : ""}</div>
      <div class="dev-note" style="margin-top:6px">${sm.mode === "daily" ? "Daily seed " + sm.dailyKey + " &middot; " + esc(r.mutator) : sm.mode === "bossrush" ? "Boss Rush" : sm.mode === "tutorial" ? "Tutorial" : "Survival &middot; " + DIFFICULTY[sm.difficulty].name} &middot; ${SHIPS.find((x) => x.id === sm.ship).name}${r.res.rank ? " &middot; Rank #" + r.res.rank + " on your board" : ""}</div></div>
      ${r.tutorial ? `<div class="panel center" style="margin:14px 0"><div class="h1" style="font-size:18px">You are cleared for launch</div><p class="dev-note" style="margin-top:8px">Welcome to the storm, pilot. Survival, Boss Rush and the Daily Seed are unlocked.</p></div>` : `
      <div class="res-grid">${[["Wave", sm.wave], ["Time", fmtTime(sm.time)], ["Kills", fmtNum(sm.kills)], ["Bosses", sm.bosses], ["Best multiplier", "x" + sm.maxMult], ["Best chain", sm.bestChain], ["Bombs used", sm.bombs], ["Geoms", fmtNum(sm.geoms)]].map((x) => `<div class="res"><b>${x[1]}</b><span>${x[0]}</span></div>`).join("")}</div>`}
      <div class="panel" style="margin-bottom:12px"><div class="row"><div class="h2" style="margin:0">Account</div><div class="grow"></div><div class="chip">+${fmtNum(r.res.xpGain)} XP</div></div>
        <div class="row" style="margin-top:8px"><b>LV ${lvA}</b><div class="grow bar" style="height:10px"><i id="xpbar" style="width:0%"></i></div></div>
        ${lvA > lvB ? `<div style="color:var(--c3);font-weight:800;margin-top:6px;letter-spacing:.14em">LEVEL UP &mdash; ${lvB} &rarr; ${lvA}</div>` : ""}
        ${r.res.unlocks.length ? `<div style="margin-top:6px;color:#6dffa6;font-weight:700">Unlocked: ${r.res.unlocks.map((u) => esc(u.name) + " (" + u.kind + ")").join(", ")}</div>` : ""}
        ${r.submitted ? `<div class="dev-note" style="margin-top:6px">Score sent to the ForgeFlow weekly leaderboard.</div>` : r.noSubmit ? `<div class="dev-note" style="margin-top:6px">${esc(r.noSubmit)}</div>` : ""}</div>
      ${board.length && !r.tutorial ? `<div class="panel" style="margin-bottom:12px"><div class="h2">Your top scores &middot; this mode${sm.mode === "daily" ? " (local board for the day)" : ""}</div><table class="lb"><tr><th>#</th><th>Score</th><th>Wave</th><th>Time</th></tr>${board.slice(0, 5).map((b, i) => `<tr class="${i + 1 === r.res.rank ? "me" : ""}"><td>${i + 1}</td><td>${fmtNum(b.score)}</td><td>${b.wave}</td><td>${fmtTime(b.time)}</td></tr>`).join("")}</table></div>` : ""}
      <div class="row" style="flex-wrap:wrap;justify-content:center"><button class="btn primary" data-act="again" data-default>${icon("play")}${r.tutorial ? "Play for real" : "Again"}</button>${r.tutorial ? "" : `<button class="btn" data-act="change">Change ship / mode</button><button class="btn" data-act="share">Share</button>`}<button class="btn" data-act="title">Main menu</button></div><div class="dev-note center" id="shareok" style="margin-top:8px"></div></div>`;
    const s = this.mount("over", html, { label: "Run summary", cls: "scrim", back: () => g.toTitle() });
    s.addEventListener("click", (e) => { const b = e.target.closest("[data-act]"); if (!b) return; const a = b.dataset.act; if (a === "again") r.tutorial ? this.show("select", { mode: "survival" }) : g.startRun(g.lastCfg); else if (a === "change") this.show("select", { mode: sm.mode === "tutorial" ? "survival" : sm.mode }); else if (a === "title") g.toTitle(); else if (a === "share") g.share(sm, s.querySelector("#shareok")); });
    const lvN = levelFromXp(sv.xp); setTimeout(() => { const b = s.querySelector("#xpbar"); if (b) b.style.width = (lvN.need ? (lvN.into / lvN.need) * 100 : 100) + "%"; }, 150);
  }

  // ------------------------------------------------------------------ HUD
  buildHud() {
    this.hud = $(`<div id="hud" aria-live="off">
      <canvas id="pop"></canvas>
      <div class="hud-tl"><div class="score" id="h-score">0</div><div class="mult"><b id="h-mult">x1</b><div class="bar"><i id="h-prog" style="width:0%"></i></div></div><div class="chain" id="h-chain"></div></div>
      <div class="hud-tc"><div class="wave" id="h-wave">WAVE 1<small id="h-sub"></small></div></div>
      <div class="hud-tr"><div class="pips" id="h-lives"></div><div class="pips b" id="h-bombs"></div><div class="abil" id="h-abil"><span id="h-abn">SKILL</span><div class="bar"><i id="h-abp" style="width:100%"></i></div></div><div class="badges" id="h-badges"></div></div>
      <canvas id="mm" width="170" height="97"></canvas>
      <div class="hud-boss" id="h-boss"><b id="h-bn"></b><div class="bar"><i id="h-bp" style="width:100%"></i></div></div>
      <div class="banner" id="h-banner"><b></b><small></small></div>
      <div class="tut" id="h-tut"><div class="panel"><b id="t-h"></b><span id="t-b"></span><div class="bar"><i id="t-p" style="width:0%"></i></div></div></div>
      <div class="fps" id="h-fps"></div></div>`);
    this.el.appendChild(this.hud);
    const q = (id) => this.hud.querySelector("#" + id);
    this.h = { score: q("h-score"), mult: q("h-mult"), prog: q("h-prog"), chain: q("h-chain"), wave: q("h-wave"), sub: q("h-sub"), lives: q("h-lives"), bombs: q("h-bombs"), abil: q("h-abil"), abn: q("h-abn"), abp: q("h-abp"), badges: q("h-badges"), mm: q("mm"), boss: q("h-boss"), bn: q("h-bn"), bp: q("h-bp"), banner: q("h-banner"), tut: q("h-tut"), th: q("t-h"), tb: q("t-b"), tp: q("t-p"), fps: q("h-fps"), pop: q("pop") };
    this.mmx = this.h.mm.getContext("2d"); this.popx = this.h.pop.getContext("2d"); this.lastKey = {};
    // single-pass diff writer for text/style
    this.set = (k, el, v, prop = "textContent") => { if (this.lastKey[k] !== v) { this.lastKey[k] = v; if (prop === "html") el.innerHTML = v; else if (prop === "w") el.style.width = v; else el[prop] = v; } };
  }
  showHud(on) { this.hud.classList.toggle("on", on); if (on) this.resizePop(); }
  resizePop() { const c = this.h.pop, dpr = Math.min(2, window.devicePixelRatio || 1); c.width = innerWidth * dpr; c.height = innerHeight * dpr; this.popDpr = dpr; }
  banner(text, sub, color) { const b = this.h.banner; b.style.setProperty("--bc", color || "#19f2ff"); b.firstChild.textContent = text; b.lastChild.textContent = sub || ""; b.classList.remove("show"); void b.offsetWidth; b.classList.add("show"); }
  popup(x, y, text, color, size = 15, life = 0.9) { if (!this.S.popups) return; if (this.popups.length > 28) this.popups.shift(); this.popups.push({ x, y, text, color, size, t: 0, life }); }

  updateHud(sim, view, dt) {
    const h = this.h, P = sim.player, sc = sim.sc, set = this.set;
    // count-up score
    this.dispScore += (sc.score - this.dispScore) * Math.min(1, dt * 10); if (Math.abs(sc.score - this.dispScore) < 1) this.dispScore = sc.score;
    set("sc", h.score, fmtNum(this.dispScore));
    set("mu", h.mult, "x" + sc.mult);
    set("pr", h.prog, sc.mult >= 99 ? "100%" : Math.round((sc.prog / (2 + Math.floor(sc.mult / 10))) * 100) + "%", "w");
    set("ch", h.chain, sc.chain >= 3 ? "CHAIN x" + sc.chain : "");
    const wl = sim.mode === "tutorial" ? "FLIGHT SCHOOL" : sim.mode === "bossrush" ? "BOSS " + sim.wave + " / 6" : "WAVE " + sim.wave;
    const sub = sim.event ? EVENTS[sim.event.id].name : sim.mode === "daily" ? "DAILY " + (this.g.daily ? this.g.daily.key : "") : sim.mode === "tutorial" ? "" : sim.plan && sim.plan.boss && sim.mode !== "bossrush" ? "BOSS WAVE" : DIFFICULTY[sim.diffId].name.toUpperCase();
    set("wv", h.wave, wl + `<small>${esc(sub)}</small>`, "html");
    let lv = ""; const ship = sim.shipId; for (let i = 0; i < (sim.mode === "tutorial" ? 0 : Math.min(P.lives, 9)); i++) lv += `<i>${shapeSvg("ship_" + ship, "#19f2ff", 22, 0.14)}</i>`; if (P.shield) lv += `<i style="color:#28ffe0">${icon("shield", 20)}</i>`;
    set("li", h.lives, lv + (sim.mode === "tutorial" ? "" : ""), "html");
    let bm = ""; for (let i = 0; i < Math.min(9, Math.max(P.bombs, 3)); i++) bm += `<i class="${i < P.bombs ? "" : "off"}"></i>`; set("bo", h.bombs, bm, "html");
    const ab = P.abilityCd; set("ab", h.abil, ab > 0 ? "abil cd" : "abil", "className"); set("abp", h.abp, (ab > 0 ? Math.round((1 - ab / sim.stats.abilityCd) * 100) : 100) + "%", "w"); set("abn", h.abn, ({ dash: "DASH", timeslow: "TIME-SLOW", pulse: "PULSE", blink: "BLINK" })[sim.ship.ability]);
    let bd = ""; if (P.boost > 0) bd += `<span class="badge" style="color:#5dffb0">OVERDRIVE ${Math.ceil(P.boost)}</span>`; if (P.od > 0) bd += `<span class="badge" style="color:#ffd24a">BURST</span>`; if (sim.slowT > 0) bd += `<span class="badge" style="color:#9fe8ff">SLOW</span>`; if (sim.event) bd += `<span class="badge" style="color:#ff4dd2">${EVENTS[sim.event.id].name}</span>`;
    set("bd", h.badges, bd, "html");
    // boss bar
    const b = sim.boss;
    if (b && !b.dead && b.warp <= 0) { this.h.boss.classList.add("on"); set("bn", h.bn, b.def.name + (b.def.phases.length > 1 ? "  ·  PHASE " + (b.phase + 1) + "/" + b.def.phases.length : "")); set("bp", h.bp, Math.max(0, (b.hp / b.maxHp) * 100).toFixed(1) + "%", "w"); } else this.h.boss.classList.remove("on");
    if (this.S.showFps) { const v = view.stats; set("fps", h.fps, `${this.g.fps.toFixed(0)} fps  frame ${this.g.frameMs.toFixed(1)}ms  update ${this.g.simMs.toFixed(2)}ms\nquality ${view.qName}${view.autoQuality ? " (auto)" : ""}  dpr ${view.dpr.toFixed(2)}\ndraw ${v.draw}  tris ${(v.tris / 1000).toFixed(1)}k  inst ${v.inst}\nenemies ${sim.enemies.length}  ebul ${sim.eb.length}  pbul ${sim.pb.length}\nmode ${this.g.input.device}  heap ${this.g.heap}MB`, "textContent"); h.fps.style.display = "block"; } else h.fps.style.display = "none";
    // tutorial panel
    if (sim.mode === "tutorial" && sim.phase !== "draft" && sim.phase !== "victory") { h.tut.classList.add("on"); const T = this.tutText(sim.tut.step); set("th", h.th, T[0]); set("tb", h.tb, T[1], "html"); set("tp", h.tp, Math.round(sim.tut.prog * 100) + "%", "w"); } else h.tut.classList.remove("on");
    this.drawOverlay(sim, view, dt);
  }
  tutText(step) {
    const d = this.g.input.device, t = d === "touch", p = d === "pad";
    const mv = t ? "Drag with your <b>left thumb</b>" : p ? "Push the <b>left stick</b>" : "Press <span class='kbd'>W</span><span class='kbd'>A</span><span class='kbd'>S</span><span class='kbd'>D</span>";
    const aim = t ? "Drag with your <b>right thumb</b> to aim &mdash; your ship fires automatically" : p ? "Push the <b>right stick</b> to aim and fire (or hold <b>RT</b>)" : "Move the <b>mouse</b> to aim and <b>hold left click</b> to fire";
    const bomb = t ? "Tap the <b>BOMB</b> button" : p ? "Press <b>B</b> or <b>LT</b>" : "Press <span class='kbd'>Space</span>";
    return [["Fly", mv + " to move your ship. Cover some ground."], ["Fire", aim + ". Destroy the 4 drifters."], ["Collect geoms", "Destroyed enemies drop green <b style='color:#6dffa6'>geoms</b>. Fly over them to raise your multiplier."], ["Dodge and hunt", "Seekers chase and weavers snake. Keep moving, keep shooting. Destroy 5."], ["Bomb", "Surrounded! " + bomb + " to clear the screen."], ["Upgrade", "Pick any card. You get one after every wave."], ["Done", ""]][step] || ["", ""];
  }
  drawOverlay(sim, view, dt) {
    const c = this.popx, dpr = this.popDpr || 1, W = this.h.pop.width, H = this.h.pop.height; c.clearRect(0, 0, W, H); c.save(); c.scale(dpr, dpr);
    const pt = this._pt || (this._pt = {});
    c.textAlign = "center"; c.textBaseline = "middle";
    for (let i = this.popups.length - 1; i >= 0; i--) {
      const p = this.popups[i]; p.t += dt; if (p.t > p.life) { this.popups.splice(i, 1); continue; }
      view.project(p.x, p.y, pt); const k = p.t / p.life, rise = 40 * (1 - Math.pow(1 - k, 2));
      c.globalAlpha = Math.min(1, (1 - k) * 2); c.font = `800 ${p.size * (1 + (1 - k) * 0.25)}px "Segoe UI",sans-serif`; c.shadowColor = p.color; c.shadowBlur = 8; c.fillStyle = p.color; c.fillText(p.text, pt.x, pt.y - rise);
    }
    c.shadowBlur = 0; c.globalAlpha = 1;
    // off-screen threat arrows
    if (this.S.hints && sim.phase === "wave" && sim.mode !== "tutorial") {
      const w = innerWidth, h = innerHeight, pad = 26; let n = 0;
      for (const e of sim.enemies) {
        if (e.dead || n > 8) continue; const big = e.type === "boss" || e.type === "well" || e.type === "nest" || e.type === "prism" || e.type === "sniper" || e.type === "guardian"; if (!big || e.warp > 0.2) continue;
        view.project(e.x, e.y, pt); if (pt.x > 0 && pt.x < w && pt.y > 0 && pt.y < h) continue;
        const cx = w / 2, cy = h / 2, dx = pt.x - cx, dy = pt.y - cy, k = Math.min((w / 2 - pad) / Math.abs(dx || 1e-6), (h / 2 - pad - 40) / Math.abs(dy || 1e-6)), ax = cx + dx * k, ay = cy + dy * k, a = Math.atan2(dy, dx);
        const col = ENEMY_COLORS[this.S.colorblind || "off"][e.def.col] || "#fff"; c.save(); c.translate(ax, ay); c.rotate(a); c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 10; c.globalAlpha = 0.85; c.beginPath(); c.moveTo(11, 0); c.lineTo(-7, 8); c.lineTo(-7, -8); c.closePath(); c.fill(); c.restore(); n++;
      }
    }
    c.restore();
    // minimap (20 Hz)
    this.mmT += dt; if (this.mmT > 0.05) { this.mmT = 0; this.drawMini2(sim); }
  }
  drawMini2(sim) {
    const c = this.mmx, W = this.h.mm.width, H = this.h.mm.height, sx = W / sim.W, sy = H / sim.H, cm = ENEMY_COLORS[this.S.colorblind || "off"];
    c.clearRect(0, 0, W, H); c.fillStyle = "rgba(4,8,20,.55)"; c.fillRect(0, 0, W, H);
    for (const e of sim.enemies) { if (e.dead || e.type === "swarm" || e.type === "mine" || e.type === "shard" || e.warp > 0 || e.hidden) continue; c.fillStyle = cm[e.def.col] || "#fff"; const r = e.type === "boss" ? 4 : e.r > 20 ? 3 : 2; c.fillRect(e.x * sx - r / 2, e.y * sy - r / 2, r, r); }
    c.fillStyle = "#6dffa6"; for (const g of sim.geoms) c.fillRect(g.x * sx, g.y * sy, 1, 1);
    const v = this.g.view.cam, vw = v.vis * this.g.view.aspect; c.strokeStyle = "rgba(255,255,255,.35)"; c.lineWidth = 1; c.strokeRect((v.x - vw / 2) * sx, (v.y - v.vis / 2) * sy, vw * sx, v.vis * sy);
    c.fillStyle = "#fff"; c.beginPath(); c.arc(sim.player.x * sx, sim.player.y * sy, 2.4, 0, 6.3); c.fill();
  }
}
void esc; void xpToNext; void MAX_LEVEL; void DEFAULT_SETTINGS; void MUTATORS;
