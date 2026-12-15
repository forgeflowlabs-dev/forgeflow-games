// Colosseum — the combat HUD.
//
// Design rule: during a fight the player's eyes are on the sand, not on the
// UI. So every element is readable in peripheral vision — big blocks of colour
// that change SHAPE, not small numbers you have to focus on to parse.
//
//   bottom-left   your plate: bust medallion, name, health, stamina, shield,
//                 net (top-left on touch screens, where the stick is not)
//   top-centre    the crowd's laurel, then the man you are locked on to: his
//                 bust, his type emblem, his bars, and in group fights a row
//                 of pips — gold for every living ally, crimson for every foe
//   over heads    the lock-on reticle, side markers in group fights, threat
//                 marks (the attack class, amber in the wind-up, crimson when
//                 it lands; clamped to the screen edge as an arrow)
//   centre        state banners (BEGIN, the verdict) and the bout intro card
//
// Built in the theme's language (ui/theme.js): framed bronze bars with a
// bevelled fill and a damage "ghost" that drains 0.4 s after a hit, sizes in
// --u so it scales with the window. Every id and public method of the old HUD
// is kept (banner, prompt, clearPrompt, hint, pulseStamina, damage, update,
// show, hide, clearBanner, dispose, lockTarget). Per frame it writes text only
// when a value changed and moves things with transforms only (no layout).
//
// Stamina is the one bar that must never be ambiguous: it gates attacking and
// dodging, so it flashes when a swing would be refused and pulses a crimson
// outline when exhausted.

import { ensureTheme, bustUrl, playerBustUrl, beastUrl, emblem, esc, floorText } from "./theme.js";
import { icon } from "./icons.js";

const HUD_CSS = String.raw`
#combat-hud{position:absolute;inset:0;pointer-events:none;display:none;z-index:20;user-select:none;color:var(--marble)}
#combat-hud .hd-fade{transition:opacity .35s}

/* player plate */
#hd-me{position:absolute;left:calc(var(--u)*2.2);bottom:calc(var(--u)*2.2);display:flex;align-items:center;gap:calc(var(--u)*1);opacity:0;
  padding:calc(var(--u)*.35) calc(var(--u)*1.0) calc(var(--u)*.35) calc(var(--u)*4.6);margin-left:calc(var(--u)*2.6);
  border-style:solid;border-width:calc(var(--u)*1.1);border-image:var(--cl-frame) 56 / calc(var(--u)*1.1) stretch;
  background:linear-gradient(180deg,rgba(40,25,12,.55),rgba(12,7,3,.55)),var(--cl-leather) repeat;background-clip:padding-box;box-shadow:0 calc(var(--u)*.4) calc(var(--u)*1.4) rgba(0,0,0,.6)}
#hd-me .cl-medal{position:absolute;left:calc(var(--u)*-3.9);top:50%;transform:translateY(-50%);width:calc(var(--u)*7.6);height:calc(var(--u)*7.6)}
.hd-mecol{display:flex;flex-direction:column;gap:calc(var(--u)*.38);width:calc(var(--u)*31.5)}
#hd-myname{font-family:var(--f-cap);font-weight:700;letter-spacing:.2em;text-transform:uppercase;font-size:calc(var(--u)*1.25);color:var(--gold);text-shadow:0 1px 3px #000;display:flex;align-items:center;gap:.5em;white-space:nowrap;overflow:hidden}
#hd-myname .cl-emb{width:1.5em;height:1.5em}
.hd-hp{height:calc(var(--u)*1.9)}
.hd-st{height:calc(var(--u)*1.0);width:88%}
.hd-icons{display:flex;align-items:center;gap:calc(var(--u)*.9);min-height:calc(var(--u)*2.2);font-size:calc(var(--u)*1.0);color:var(--stone)}
.hd-glab{font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;text-transform:uppercase;font-size:calc(var(--u)*.85);color:#e8d8b8;text-shadow:0 1px 2px #000}
.hd-gauge{position:relative;width:calc(var(--u)*2.4);height:calc(var(--u)*2.4);border-radius:50%;flex:none;
  background:conic-gradient(var(--c,#8fa5bb) calc(var(--p,1)*360deg),rgba(0,0,0,.6) 0);box-shadow:0 0 0 2px #3a220c,0 0 0 3px #b8873e,0 1px 4px #000}
.hd-gauge > .cl-ico{position:absolute;inset:18%;width:64%;height:64%;color:#fff;filter:drop-shadow(0 1px 1px #000)}
.hd-gauge.is-ready{box-shadow:0 0 0 2px #3a220c,0 0 0 3px #ffe7a6,0 0 calc(var(--u)*.8) rgba(255,214,120,.8)}
.hd-gauge.is-broken{--c:#5a2a20;opacity:.75}
#hd-netwrap,#hd-shieldwrap{display:none;align-items:center;gap:.45em;font-family:var(--f-cap);font-weight:700;letter-spacing:.12em}
#hd-combo{font-family:var(--f-cap);font-weight:700;color:var(--gold);letter-spacing:.1em;font-size:calc(var(--u)*1.2);text-shadow:0 1px 3px #000}
#hd-guardwrap{display:flex;align-items:center;gap:.45em;opacity:0;transition:opacity .2s}
#hd-guard{display:flex;align-items:center;justify-content:center;width:calc(var(--u)*2.4);height:calc(var(--u)*2.4);border-radius:50%;
  background:radial-gradient(circle,#2a1a0c,#0d0805);box-shadow:0 0 0 2px #b8873e,0 1px 4px #000;font-size:calc(var(--u)*1.9);color:#5c503a;transition:opacity .2s}
#hd-guard.is-block{color:var(--steel);box-shadow:0 0 0 2px var(--steel),0 0 calc(var(--u)*.8) rgba(143,165,187,.8)}
#hd-guard.is-atk{color:var(--gold);box-shadow:0 0 0 2px var(--gold),0 0 calc(var(--u)*.8) rgba(226,182,89,.7)}
#hd-guard.is-open{color:#ff7a5c;box-shadow:0 0 0 2px var(--crimson),0 0 calc(var(--u)*.9) rgba(224,85,63,.85);animation:clPulse .3s ease-in-out infinite alternate}
#hd-guard.is-ripo{color:#fff3c8;box-shadow:0 0 0 2px #ffe7a6,0 0 calc(var(--u)*1.1) rgba(255,214,120,.95)}
/* the stamina line: what was refused, and "no heavy" while spent */
.hd-stline{display:flex;align-items:center;gap:calc(var(--u)*.6);width:100%}
.hd-stline .hd-st{flex:none}
#hd-sttag{font-family:var(--f-cap);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:calc(var(--u)*.8);color:#ffb08a;text-shadow:0 1px 2px #000;white-space:nowrap;opacity:0;transition:opacity .2s}
#hd-sttag.is-on{opacity:1}
#hd-stmsg{position:absolute;left:calc(var(--u)*4.6);bottom:calc(100% + calc(var(--u)*.3));font-family:var(--f-cap);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:calc(var(--u)*1.0);color:#ffd0b8;
  text-shadow:0 1px 3px #000,0 0 .5em rgba(224,85,63,.8);white-space:nowrap;opacity:0;transition:opacity .25s}
#hd-stmsg.is-on{opacity:1;transition:none}
/* the opponent's guard: raised, or knocked open / broken (1.0 s) */
#hd-foeguard{display:flex;align-items:center;justify-content:center;width:calc(var(--u)*1.7);height:calc(var(--u)*1.7);flex:none;color:#5c503a;opacity:.0;transition:opacity .15s}
#hd-foeguard.is-up{opacity:1;color:var(--steel);filter:drop-shadow(0 0 calc(var(--u)*.35) rgba(143,165,187,.8))}
#hd-foeguard.is-open{opacity:1;color:#ff7a5c;filter:drop-shadow(0 0 calc(var(--u)*.45) rgba(224,85,63,.95));animation:clPulse .25s ease-in-out infinite alternate}
#hd-foeguard > .cl-ico{width:100%;height:100%}
/* the sand-glass: the referee's clock, last 30 s */
#hd-clock{position:absolute;top:calc(var(--u)*4.2);right:calc(var(--u)*2);display:flex;flex-direction:column;align-items:flex-end;gap:.15em;opacity:0;transition:opacity .4s}
#hd-clock.is-on{opacity:1}
#hd-clock b{display:flex;align-items:center;gap:.4em;font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;font-size:calc(var(--u)*1.5);color:var(--gold);text-shadow:0 1px 3px #000}
#hd-clock b .cl-ico{font-size:1.2em}
#hd-clock.is-late b{color:#ff9a7a;animation:clPulse .5s ease-in-out infinite alternate}
#hd-clock i{font-size:calc(var(--u)*1.0);color:#f0d8b0;text-shadow:0 1px 2px #000;max-width:calc(var(--u)*26);text-align:right}
html.ffg-touch #hd-clock{top:calc(var(--u)*.6);right:auto;left:50%;transform:translateX(-50%);align-items:center}
html.ffg-touch #hd-clock i{text-align:center}
.hd-dmg--evaded,.hd-dmg--opened{font-size:calc(var(--u)*1.7);letter-spacing:.14em;text-shadow:0 1px 2px #000,0 0 .45em rgba(0,0,0,.9)}
.hd-dmg--evaded{color:#e8f0d8}
.hd-dmg--opened{color:#ffcf9a}
.hd-dmg.is-small{font-size:calc(var(--u)*1.2);opacity:.78;padding-top:.06em;padding-bottom:.08em}

/* opponent plate (top-centre) */
#hd-foe{position:absolute;top:calc(var(--u)*1.2);left:50%;transform:translateX(-50%);display:flex;flex-direction:column;align-items:center;opacity:0;width:calc(var(--u)*54);max-width:70vw}
#hd-crowd{position:relative;display:flex;align-items:center;justify-content:center;gap:calc(var(--u)*.6);height:calc(var(--u)*2.6);margin-bottom:calc(var(--u)*.35)}
.hd-laurel{position:relative;width:calc(var(--u)*30);height:calc(var(--u)*2.4)}
.hd-laurel > div{position:absolute;inset:0;display:flex}
.hd-laurel svg{flex:1;height:100%;width:50%}
.hd-laurel .base{color:#4e3c26;filter:drop-shadow(0 1px 1px #000)}
#hd-crowdbar{color:#f2cd6e;filter:drop-shadow(0 0 calc(var(--u)*.35) rgba(255,210,110,.55));clip-path:inset(0 50% 0 50%);transition:clip-path .35s ease}
.hd-thumb{display:flex;align-items:center;justify-content:center;width:calc(var(--u)*2.4);height:calc(var(--u)*2.4);border-radius:50%;background:radial-gradient(circle,#3a2412,#120904);box-shadow:0 0 0 2px #b8873e;color:var(--stone);font-size:calc(var(--u)*1.5)}
.hd-thumb.is-up{color:#ffe7a6;box-shadow:0 0 0 2px #e2b659,0 0 calc(var(--u)*.7) rgba(255,210,110,.7)}
.hd-thumb.is-down{color:#e0553f;box-shadow:0 0 0 2px #b3261e,0 0 calc(var(--u)*.7) rgba(224,85,63,.6)}
#hd-crowd.is-pulse .hd-laurel{animation:hdPulse .45s ease-out}
@keyframes hdPulse{0%{transform:scale(1)}35%{transform:scale(1.07)}100%{transform:scale(1)}}
.hd-foeplate{display:flex;align-items:center;gap:calc(var(--u)*1);width:100%;padding:calc(var(--u)*.45) calc(var(--u)*1.2) calc(var(--u)*.55) calc(var(--u)*.45);
  background:radial-gradient(ellipse at 50% 50%,rgba(10,6,3,.72),rgba(10,6,3,.45) 70%,rgba(10,6,3,0) 100%);border-radius:calc(var(--u)*4)}
.hd-foeplate .cl-medal{width:calc(var(--u)*5);height:calc(var(--u)*5)}
.hd-foemain{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:calc(var(--u)*.3)}
.hd-foeline{display:flex;align-items:center;justify-content:center;gap:.55em;max-width:100%}
.hd-foeline .cl-emb,.hd-foeline > span > .cl-ico{width:1.55em;height:1.55em}
#hd-foename{font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.18em;font-size:calc(var(--u)*1.75);color:var(--marble);text-shadow:0 1px 3px #000,0 0 8px rgba(0,0,0,.7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#hd-foetitle{font-style:italic;font-size:calc(var(--u)*1.12);color:#d8c7a0;text-shadow:0 1px 3px #000;margin-top:-.15em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.hd-foehp{width:100%;height:calc(var(--u)*1.45)}
.hd-foest{width:100%;height:calc(var(--u)*.7)}
.hd-foesub{display:flex;align-items:center;gap:calc(var(--u)*.6);width:100%}
#hd-foeshieldwrap{display:none;align-items:center;gap:.4em;flex:1;color:var(--steel);font-size:calc(var(--u)*1.1)}
#hd-foeshieldwrap .cl-bar{flex:1;height:calc(var(--u)*.6)}
#hd-pips{display:none;align-items:center;justify-content:center;gap:calc(var(--u)*.35);margin-top:calc(var(--u)*.3);font-size:calc(var(--u)*1.25)}
#hd-pips .pip{display:inline-flex;width:1.1em;height:1.1em;filter:drop-shadow(0 1px 1px #000)}
#hd-pips .pip.ally{color:#f2cd6e}
#hd-pips .pip.foe{color:#e0553f}
#hd-pips .sep{width:1px;height:1em;background:rgba(239,230,210,.4);margin:0 .35em}
#hd-foesleft{font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;font-size:calc(var(--u)*1.05);color:#f6ecd2;text-shadow:0 1px 2px #000,0 0 6px rgba(0,0,0,.9);margin-top:calc(var(--u)*.25);min-height:1em}
#hd-foesleft:not(:empty){padding:.15em 1.2em;background:linear-gradient(90deg,rgba(10,6,3,0),rgba(10,6,3,.7) 18%,rgba(10,6,3,.7) 82%,rgba(10,6,3,0))}

/* prompt + hint */
#hd-prompt,.hd-hint{position:absolute;left:50%;transform:translateX(-50%);max-width:min(calc(var(--u)*70),72vw);text-align:center;opacity:0;transition:opacity .3s;
  font-family:var(--f-cap);font-weight:700;letter-spacing:.1em;text-transform:uppercase;font-size:calc(var(--u)*1.3);line-height:1.9;color:#f6ecd2;text-shadow:0 1px 3px #000;
  padding:calc(var(--u)*.35) calc(var(--u)*2.4);background:linear-gradient(90deg,rgba(10,6,3,0),rgba(10,6,3,.78) 14%,rgba(10,6,3,.78) 86%,rgba(10,6,3,0))}
#hd-prompt{bottom:calc(var(--u)*14.2)}
.hd-hint{bottom:calc(var(--u)*17.6);color:#ffd9a0;font-size:calc(var(--u)*1.15)}
#hd-prompt .lc{text-transform:none;font-family:var(--f-body);font-weight:400;font-style:italic;letter-spacing:0}

/* banner */
#hd-banner{position:absolute;top:22%;left:0;right:0;text-align:center;opacity:0;transition:opacity .35s}
#hd-bannermain{display:inline-block;font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.16em;padding-left:.16em;font-size:min(calc(var(--u)*5.6),96px);line-height:1.1;
  filter:drop-shadow(0 .04em 0 #2a1204) drop-shadow(0 .05em .12em rgba(0,0,0,.9))}
#hd-bannermain.is-def{background:linear-gradient(180deg,#ffd0b8 0%,#e0553f 40%,#8e1a12 70%,#4a0806 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
.hd-brule{position:relative;width:min(calc(var(--u)*36),70vw);height:calc(var(--u)*1.8);margin:calc(var(--u)*.2) auto 0;display:flex;align-items:center;justify-content:center;color:var(--gold)}
.hd-brule::before,.hd-brule::after{content:"";flex:1;height:2px;background:linear-gradient(90deg,transparent,var(--gold) 70%,var(--gold-hi))}
.hd-brule::after{transform:scaleX(-1)}
.hd-brule .cl-ico{font-size:calc(var(--u)*1.8);margin:0 .4em}
#hd-bannersub{font-family:var(--f-body);font-style:italic;font-size:calc(var(--u)*1.5);color:#f0e2c0;text-shadow:0 1px 4px #000;margin-top:calc(var(--u)*.2);padding:0 1em}
#hd-banner.is-in #hd-bannermain{animation:hdIn .5s cubic-bezier(.2,.9,.3,1.2)}
@keyframes hdIn{from{transform:scale(1.35);opacity:0}to{transform:scale(1);opacity:1}}
.hd-stroke{position:absolute;left:50%;top:calc(var(--u)*3);width:min(calc(var(--u)*60),90vw);height:calc(var(--u)*.5);transform:translateX(-50%) scaleX(0) skewX(-30deg);transform-origin:0 50%;
  background:linear-gradient(90deg,rgba(255,240,200,0),#fff6d8 40%,#ffd27a 70%,rgba(255,200,100,0));box-shadow:0 0 calc(var(--u)*1.2) rgba(255,220,140,.9);opacity:0}
#hd-banner.is-stroke .hd-stroke{animation:hdStroke .5s cubic-bezier(.3,.8,.3,1) forwards}
@keyframes hdStroke{0%{transform:translateX(-50%) scaleX(0) skewX(-30deg);opacity:1}60%{transform:translateX(-50%) scaleX(1) skewX(-30deg);opacity:1}100%{transform:translateX(-50%) scaleX(1) skewX(-30deg);opacity:0}}

/* wave / clock top-right */
#hd-wave{position:absolute;top:calc(var(--u)*1.6);right:calc(var(--u)*2);font-family:var(--f-cap);font-weight:700;letter-spacing:.2em;font-size:calc(var(--u)*1.2);color:var(--gold);text-shadow:0 1px 3px #000;display:flex;align-items:center;gap:.5em}

/* over-head layers */
.hd-layer{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.hd-layer > *{position:absolute;left:0;top:0;will-change:transform}
.hd-dmg{font-family:var(--f-cap);font-weight:700;letter-spacing:.02em;white-space:nowrap;display:flex;align-items:center;gap:.15em;line-height:1}
.hd-dmg--dealt{font-size:calc(var(--u)*2.3);color:#ffe9a8;text-shadow:0 2px 0 #5a3008,0 0 .3em rgba(0,0,0,.9)}
.hd-dmg--dealt .cl-ico{font-size:.7em;color:#f2cd6e}
.hd-dmg--dealt.is-heavy{font-size:calc(var(--u)*3.3);color:#fff3c8}
.hd-dmg--taken{font-size:calc(var(--u)*2.0);color:#fff;padding:.12em .38em .16em;border-radius:.5em .1em .5em .1em;opacity:.92;
  background:radial-gradient(ellipse at 40% 35%,#d0402c,#8e1a12 65%,#4a0806);box-shadow:0 2px 6px rgba(0,0,0,.8),inset 0 0 0 1px rgba(255,180,150,.4);text-shadow:0 1px 0 #3a0604}
.hd-dmg--taken.is-heavy{font-size:calc(var(--u)*2.6)}
.hd-dmg--block{font-size:calc(var(--u)*1.6);color:#dfe9f4;text-shadow:0 1px 2px #000,0 0 .4em rgba(143,165,187,.9);letter-spacing:.12em}
.hd-dmg--block .cl-ico{font-size:1.3em;color:#b8cadc}
.hd-dmg--parry{font-size:calc(var(--u)*2.0);color:#fff6d8;text-shadow:0 0 .5em rgba(255,220,140,.95),0 1px 2px #000;letter-spacing:.14em}
.hd-dmg--parry .cl-ico{font-size:1.2em;color:#ffe7a6}
.hd-dmg--parried{font-size:calc(var(--u)*1.7);color:#ffb9a8;letter-spacing:.14em;text-shadow:0 1px 2px #000,0 0 .45em rgba(0,0,0,.9)}
.hd-dmg--parried .cl-ico{font-size:1.1em;color:#ff8a70}
.hd-dmg--closecall,.hd-dmg--perfect,.hd-dmg--riposte{font-size:calc(var(--u)*2.35);letter-spacing:.16em}
.hd-dmg--closecall{color:#f2f6ff;text-shadow:0 0 .5em rgba(150,190,255,.9),0 1px 2px #000,0 0 .2em #000}
.hd-dmg--perfect{color:#fff6d8;text-shadow:0 0 .6em rgba(255,214,120,1),0 1px 2px #000}
.hd-dmg--perfect .cl-ico{font-size:1.2em;color:#ffe7a6}
.hd-dmg--riposte{color:#ffd78a;text-shadow:0 0 .5em rgba(255,170,60,.9),0 1px 2px #000}
.hd-dmg--riposte .cl-ico{font-size:1.1em;color:#ffc35c}
.hd-dmg--nearmiss{font-size:calc(var(--u)*1.35);color:#dde6ee;letter-spacing:.14em;text-shadow:0 1px 2px #000,0 0 .45em rgba(0,0,0,.9);opacity:.9}
.hd-dmg--other{font-size:calc(var(--u)*1.35);color:#c8bfae;text-shadow:0 1px 2px #000;opacity:.85}
.hd-threat{display:flex;align-items:center;justify-content:center;width:calc(var(--u)*2.8);height:calc(var(--u)*2.8);color:#1a0d04;font-size:calc(var(--u)*1.7)}
.hd-threat::before{content:"";position:absolute;inset:12%;transform:rotate(45deg);background:var(--tc,#e8b04a);box-shadow:0 0 0 2px #1a0d04,0 0 calc(var(--u)*.9) var(--tc,#e8b04a)}
.hd-threat > .cl-ico{position:relative}
.hd-threat.is-active{--tc:#e0402c;color:#fff}
.hd-threat.is-edge{width:calc(var(--u)*3.4);height:calc(var(--u)*3.4)}
.hd-threat.is-edge::before{display:none}
.hd-threat.is-edge > .cl-ico{width:100%;height:100%;color:var(--tc,#e8b04a);filter:drop-shadow(0 0 3px #000) drop-shadow(0 0 calc(var(--u)*.6) var(--tc,#e8b04a))}
.hd-lock{width:calc(var(--u)*3.8);height:calc(var(--u)*3.8);color:#ffe7a6;filter:drop-shadow(0 0 2px #000) drop-shadow(0 0 5px rgba(0,0,0,.85))}
.hd-lock > .cl-ico{width:100%;height:100%}
.hd-side{width:calc(var(--u)*2.3);height:calc(var(--u)*2.3);filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 3px rgba(0,0,0,.9))}
.hd-side > .cl-ico{width:100%;height:100%}
.hd-blade{display:flex;flex-direction:column;align-items:center;gap:calc(var(--u)*.3);color:#ffe7a6;font:600 calc(var(--u)*1.15)/1 Cinzel,serif;letter-spacing:.12em;white-space:nowrap;filter:drop-shadow(0 0 1px #000) drop-shadow(0 0 4px rgba(0,0,0,.95));animation:hd-blade-bob 1s ease-in-out infinite alternate}
.hd-blade > .cl-ico{width:calc(var(--u)*2.6);height:calc(var(--u)*2.6);transform:rotate(180deg)}
.hd-blade.is-edge > span{display:none}
.hd-blade.is-edge > .cl-ico{width:calc(var(--u)*3.6);height:calc(var(--u)*3.6);color:#fff3c4;filter:drop-shadow(0 0 6px rgba(255,214,120,.9))}
@keyframes hd-blade-bob{from{margin-top:0}to{margin-top:calc(var(--u)*-.6)}}
.hd-side.ally{color:#f2cd6e}
.hd-side.foe{color:#ff6a50;width:calc(var(--u)*1.9);height:calc(var(--u)*1.9)}

/* low health */
#hd-low{position:absolute;inset:0;pointer-events:none;opacity:0;background:radial-gradient(ellipse at 50% 50%,rgba(120,10,6,0) 52%,rgba(120,10,6,.42) 82%,rgba(60,4,2,.7) 100%);transition:opacity .4s}
#hd-low.is-on{opacity:1;animation:hdBeat 1.05s ease-in-out infinite}
@keyframes hdBeat{0%,100%{opacity:.65}15%{opacity:1}30%{opacity:.75}45%{opacity:.95}}

/* bout intro card */
.hd-lb{position:absolute;left:0;right:0;height:8vh;background:#050302;transform:scaleY(0);transition:transform .55s cubic-bezier(.2,.8,.2,1)}
.hd-lb.t{top:0;transform-origin:50% 0}.hd-lb.b{bottom:0;transform-origin:50% 100%}
#hd-intro{position:absolute;left:0;right:0;bottom:12vh;opacity:0;transform:translateY(calc(var(--u)*2));transition:opacity .45s,transform .6s cubic-bezier(.2,.8,.2,1)}
#combat-hud.is-intro .hd-lb{transform:scaleY(1)}
#combat-hud.is-intro #hd-intro{opacity:1;transform:none}
#combat-hud.is-intro #hd-foe,#combat-hud.is-intro #hd-me,#combat-hud.is-intro #hd-prompt{opacity:0!important}
/* (finish lane, 2026-12-07) while the card fades (0.45 s) nothing is drawn over it: the plates, the controls
   line and any hint wait (critic: the half-faded card sat under the HUD and the controls line) */
#combat-hud.post-intro #hd-foe,#combat-hud.post-intro #hd-me,#combat-hud.post-intro #hd-prompt,#combat-hud.post-intro .hd-hint,#combat-hud.is-intro .hd-hint{opacity:0!important}
.hd-band{position:relative;display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:calc(var(--u)*1.6);padding:calc(var(--u)*2.2) calc(var(--u)*3) calc(var(--u)*2.4);
  background:var(--cl-cloth) 0 50%/auto 100% repeat-x;box-shadow:0 calc(var(--u)*.5) calc(var(--u)*2) rgba(0,0,0,.7);min-height:calc(var(--u)*11)}
.hd-band::before,.hd-band::after{content:"";position:absolute;left:0;right:0;height:3px;background:linear-gradient(90deg,#6a4214,#f2d48c 50%,#6a4214)}
.hd-band::before{top:-3px}.hd-band::after{bottom:-3px}
.hd-side-l,.hd-side-r{display:flex;align-items:center;gap:calc(var(--u)*1.1);min-width:0}
.hd-side-r{justify-content:flex-end;text-align:right}
.hd-side-l .cl-medal,.hd-side-r .cl-medal{width:calc(var(--u)*9);height:calc(var(--u)*9)}
.hd-side-r .cl-medal{transform:scaleX(-1)}
.hd-side-r .hd-many{display:flex;gap:calc(var(--u)*.4)}
.hd-side-r .hd-many .cl-medal{width:calc(var(--u)*6);height:calc(var(--u)*6)}
.hd-who{min-width:0}
.hd-who b{display:flex;align-items:center;gap:.4em;font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.14em;font-size:calc(var(--u)*1.9);color:#fff3d4;text-shadow:0 2px 3px #000;white-space:nowrap}
.hd-side-r .hd-who b{justify-content:flex-end}
.hd-who b .cl-emb{width:1.1em;height:1.1em}
.hd-who i{display:block;font-size:calc(var(--u)*1.15);color:#f0d8b0;text-shadow:0 1px 2px #000;margin-top:.15em}
.hd-mid{text-align:center;color:var(--gold)}
.hd-mid .cl-ico{font-size:calc(var(--u)*3.6);filter:drop-shadow(0 2px 2px #000)}
.hd-mid b{display:block;font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.16em;font-size:calc(var(--u)*2.4);margin-top:.1em;text-shadow:0 2px 3px #000}
.hd-mid small{display:block;font-family:var(--f-cap);font-weight:700;letter-spacing:.3em;font-size:calc(var(--u)*1.0);color:#f6dfa8;margin-top:.3em}
.hd-mid em{display:block;font-size:calc(var(--u)*1.15);color:#f0d8b0;margin-top:.3em;max-width:calc(var(--u)*34)}
.hd-mid .hd-mercy{display:flex;align-items:center;justify-content:center;gap:.4em;font-style:italic;font-size:calc(var(--u)*1.05);color:#bfe0a8;margin:.45em auto 0;max-width:calc(var(--u)*34)}
.hd-mid .hd-mercy .cl-ico{font-size:1.1em;filter:none}

/* touch screens: the stick lives bottom-left, the buttons bottom-right */
html.ffg-touch #hd-me{top:calc(var(--u)*.5);bottom:auto;left:calc(var(--u)*.4);margin-left:calc(var(--u)*1.9);padding:2px calc(var(--u)*.6) 2px calc(var(--u)*3.4);border-width:calc(var(--u)*.8);border-image-width:calc(var(--u)*.8)}
html.ffg-touch #hd-me .cl-medal{left:calc(var(--u)*-2.6);width:calc(var(--u)*5.4);height:calc(var(--u)*5.4)}
html.ffg-touch .hd-mecol{width:calc(var(--u)*20)}
html.ffg-touch .hd-hp{height:calc(var(--u)*1.5)}
html.ffg-touch #hd-foe{left:auto;right:calc(var(--u)*.8);transform:none;width:calc(var(--u)*34)}
html.ffg-touch #hd-crowd .hd-laurel{width:calc(var(--u)*20)}
html.ffg-touch #hd-prompt{bottom:calc(var(--u)*1.0);max-width:calc(100vw - 296px);min-width:min(52vw,calc(100vw - 296px));font-size:calc(var(--u)*1.0);letter-spacing:.04em;line-height:1.7;padding-left:calc(var(--u)*1.2);padding-right:calc(var(--u)*1.2)}
html.ffg-touch .hd-icons{min-height:0}
html.ffg-touch #hd-guardwrap{display:none}
html.ffg-touch .hd-hint{bottom:calc(var(--u)*5);max-width:52vw}
/* (finish-3) on touch the hint and the prompt are centred in the sand LEFT of the button cluster (its
   leftmost, TARGET, starts 280 px from the right edge): centred on the screen they ran under TARGET */
html.ffg-touch #hd-prompt,html.ffg-touch .hd-hint{left:calc((100vw - 290px) / 2);max-width:calc(100vw - 310px);min-width:0}
html.ffg-touch #hd-wave{top:auto;bottom:calc(var(--u)*4.5);right:50%;transform:translateX(50%)}
html.ffg-touch #hd-intro{bottom:auto;top:20%}
/* (finish-3) the over-head markers and the lock reticle pass UNDER the opponent's plate and its
   "1 beside you · 2 against you" line, never across the words (critic 2, Gregatim at 844x390) */
#hd-foe{z-index:2}
@media (max-height:560px){
  /* (finish-3) on a short screen the foe plate reaches ~36% down the right side: BEGIN / VICTORIA at 22%
     was written across his name and bars (critic 2, phone). Below the plates, above the man. */
  #hd-banner{top:50%}
  /* (finish-3) touch + short: the side pips repeat the "1 beside you · 2 against you" line and pushed it
     down into the ROLL button (critic 2 / finish-3 phone sheet); the words stay, the pips go */
  html.ffg-touch #hd-pips{display:none!important}
  html.ffg-touch #hd-foesleft{font-size:calc(var(--u)*.95);margin-top:2px}
  /* (finish lane, 2026-12-07) a short screen WITHOUT touch (a small window, a phone-sized laptop view):
     the player's plate moves up to the top left, as on touch - at the bottom left it covered his own man
     for the whole bout (critic, 844x390), the fight rig puts him low in the frame */
  html:not(.ffg-touch) #hd-me{top:calc(var(--u)*.5);bottom:auto;left:calc(var(--u)*.4);margin-left:calc(var(--u)*1.9);padding:2px calc(var(--u)*.6) 2px calc(var(--u)*3.4);border-width:calc(var(--u)*.8);border-image-width:calc(var(--u)*.8)}
  html:not(.ffg-touch) #hd-me .cl-medal{left:calc(var(--u)*-2.6);width:calc(var(--u)*5.4);height:calc(var(--u)*5.4)}
  html:not(.ffg-touch) .hd-mecol{width:calc(var(--u)*20)}
  html:not(.ffg-touch) #hd-foe{left:auto;right:calc(var(--u)*.8);transform:none;width:calc(var(--u)*34)}
  .hd-band{padding:calc(var(--u)*1.7) calc(var(--u)*1.6) calc(var(--u)*1.8);min-height:0;gap:calc(var(--u)*.8)}
  .hd-mid .cl-ico{font-size:calc(var(--u)*2.4)}
  .hd-mid small{font-size:calc(var(--u)*.9);letter-spacing:.2em}
  .hd-side-l .cl-medal,.hd-side-r .cl-medal{width:calc(var(--u)*6);height:calc(var(--u)*6)}
  .hd-side-r .hd-many .cl-medal{width:calc(var(--u)*4.2);height:calc(var(--u)*4.2)}
  .hd-who b{font-size:calc(var(--u)*1.45)}
  .hd-mid b{font-size:calc(var(--u)*1.8)}
  .hd-mid em{display:none}
  #hd-intro{bottom:10vh}
}
`;

let _cssDone = false;
function ensureCss() {
  if (_cssDone) return;
  _cssDone = true;
  ensureTheme();
  const st = document.createElement("style");
  st.id = "cl-hud-css";
  st.textContent = floorText(HUD_CSS);
  document.head.appendChild(st);
}

// The four attack lines of the sim -> the attack-class marks (old rules).
const DIR_ICON = { high: "heavy", left: "cut", right: "cut", thrust: "thrust" };
const DIR_LABEL = { high: "Heavy", left: "Cut", right: "Cut", thrust: "Thrust" };
// Duel rules: the move the sim names -> its mark and its word.
const MOVE_ICON = { light: "cut", light3: "cut", thrust: "thrust", heavy: "heavy", kick: "kick", riposte: "spark" };
const MOVE_LABEL = { light: "Cut", light3: "Cut", thrust: "Thrust", heavy: "Heavy", kick: "Kick", riposte: "Riposte" };
// Key names in prompt text -> keycaps.
const KEY_RE = /\b(W A S D|WASD|HOLD SHIFT|SHIFT|SPACE|CLICK|LMB|RMB|ESC|TAB|MOUSE|J|K|Q|R|E)\b/g;

// On a touch screen the same prompts name the touch verbs (input.js: the left
// half is the stick; on the right half tap = attack, hold = guard, flick =
// dodge), drawn as the same key-caps (PRESENTATION_DIRECTION 8.2).
// (duel rules: the touch layer is a stick and named buttons — core/input.js)
const TOUCH_CAP = {
  "W A S D": "Left stick", WASD: "Left stick", "HOLD SHIFT": "Hold GUARD", SHIFT: "GUARD", SPACE: "ROLL",
  CLICK: "ATTACK", LMB: "ATTACK", RMB: "GUARD", MOUSE: "Drag right", ESC: "Pause", TAB: "Armoury",
  E: "KICK", K: "Hold ATTACK", R: "TARGET", Q: "NET", J: "ATTACK",
};
// the touch buttons' own names, drawn as the same key-caps
const TOUCH_RE = /\b(LEFT STICK|ATTACK|GUARD|KICK|ROLL|TARGET|NET)\b/g;
const isTouch = () => typeof document !== "undefined" && (document.documentElement.classList.contains("ffg-touch") ||
  !!document.getElementById("cl-touch") && document.getElementById("cl-touch").style.display === "block");

function keycaps(text) {
  if (isTouch()) {
    // a prompt written for the keys names the buttons instead; one written
    // for the buttons gets its names drawn as caps
    const s = String(text);
    KEY_RE.lastIndex = 0; TOUCH_RE.lastIndex = 0;
    const keyed = KEY_RE.test(s); KEY_RE.lastIndex = 0;
    const named = TOUCH_RE.test(s); TOUCH_RE.lastIndex = 0;
    if (keyed && !named) {
      KEY_RE.lastIndex = 0; TOUCH_RE.lastIndex = 0;
      return esc(s.replace(/\bclick\b/gi, "CLICK")).replace(KEY_RE, (m) => `<span class="cl-key">${TOUCH_CAP[m] || m}</span>`);
    }
    KEY_RE.lastIndex = 0; TOUCH_RE.lastIndex = 0;
    return esc(s).replace(TOUCH_RE, (m) => `<span class="cl-key">${m}</span>`);
  }
  return esc(text).replace(KEY_RE, (m) => {
    if (m === "HOLD SHIFT") return `HOLD <span class="cl-key">Shift</span>`;
    if (m === "W A S D" || m === "WASD") return `<span class="cl-key">W</span><span class="cl-key">A</span><span class="cl-key">S</span><span class="cl-key">D</span>`;
    if (m === "CLICK" || m === "LMB") return `<span class="cl-key">${icon("mouse")}Click</span>`;
    if (m === "MOUSE") return `<span class="cl-key">${icon("mouse")}</span>`;
    const nm = { SHIFT: "Shift", SPACE: "Space", ESC: "Esc", TAB: "Tab", RMB: "RMB" }[m] || m;
    return `<span class="cl-key">${nm}</span>`;
  });
}

/** (v72) The moment tags (hud.damage kind): the PARRY tag's family, held a little longer, rising less. */
const MOMENT_TAG = {
  closecall: { text: "CLOSE CALL", ico: null, life: 1.25, rise: 18 },
  perfect: { text: "PERFECT PARRY", ico: "spark", life: 1.2, rise: 30 },
  riposte: { text: "RIPOSTE", ico: "sword", life: 1.1, rise: 34 },
  nearmiss: { text: "NEAR MISS", ico: null, life: 0.9, rise: 26 },
};

export class HUD {
  constructor(root) {
    ensureCss();
    this.root = root;
    this.el = document.createElement("div");
    this.el.id = "combat-hud";
    this.el.className = "cl-root";
    this.el.innerHTML = `
      <div class="hd-lb t"></div><div class="hd-lb b"></div>
      <div id="hd-low"></div>
      <!-- opponent -->
      <div id="hd-foe" class="hd-fade">
        <div id="hd-crowd">
          <div class="hd-laurel">
            <div class="base"><svg viewBox="0 0 200 24" preserveAspectRatio="none"><use href="#cli-sprig_r"/></svg><svg viewBox="0 0 200 24" preserveAspectRatio="none"><use href="#cli-sprig"/></svg></div>
            <div id="hd-crowdbar"><svg viewBox="0 0 200 24" preserveAspectRatio="none"><use href="#cli-sprig_r"/></svg><svg viewBox="0 0 200 24" preserveAspectRatio="none"><use href="#cli-sprig"/></svg></div>
          </div>
          <div class="hd-thumb" id="hd-thumb">${icon("thumb_side")}</div>
        </div>
        <div class="hd-foeplate">
          <div class="cl-medal cl-medal--foe" id="hd-foemedal"></div>
          <div class="hd-foemain">
            <div class="hd-foeline"><span id="hd-foeemb"></span><span id="hd-foename"></span></div>
            <div id="hd-foetitle"></div>
            <div class="cl-bar cl-bar--hp hd-foehp"><i class="g" id="hd-foeghost"></i><i class="f" id="hd-foehp"></i></div>
            <div class="hd-foesub">
              <div id="hd-foeguard">${icon("shield")}</div>
              <div class="cl-bar cl-bar--st cl-bar--plain hd-foest" style="flex:1"><i class="f" id="hd-foestam"></i></div>
              <div id="hd-foeshieldwrap">${icon("shield")}<div class="cl-bar cl-bar--sh cl-bar--plain"><i class="f" id="hd-foeshield"></i></div></div>
            </div>
          </div>
        </div>
        <div id="hd-pips"></div>
        <div id="hd-foesleft"></div>
      </div>

      <!-- onboarding / instruction line -->
      <div id="hd-prompt"></div>

      <!-- player plate -->
      <div id="hd-me" class="hd-fade">
        <div class="cl-medal" id="hd-mymedal"></div>
        <div class="hd-mecol">
          <div id="hd-myname"></div>
          <div class="cl-bar cl-bar--hp hd-hp" id="hd-hpbar"><i class="g" id="hd-hpghost"></i><i class="f" id="hd-hp"></i></div>
          <div class="hd-stline"><div class="cl-bar cl-bar--st cl-bar--plain hd-st" id="hd-stbar"><i class="f" id="hd-stam"></i></div><span id="hd-sttag">No heavy</span></div>
          <div id="hd-stmsg"></div>
          <div class="hd-icons">
            <div id="hd-shieldwrap"><div class="hd-gauge" id="hd-shield">${icon("shield")}</div><span class="hd-glab">Shield</span></div>
            <div id="hd-netwrap"><div class="hd-gauge" id="hd-net" style="--c:#e2b659"><svg class="cl-ico"><use href="#cli-net"/></svg><span id="hd-netfill" hidden></span></div><span class="hd-glab">Net</span><span class="cl-key hd-netkey">Q</span></div>
            <div id="hd-guardwrap"><div id="hd-guard">${icon("shield")}</div><span class="hd-glab" id="hd-guardlab"></span></div>
            <div id="hd-combo"></div>
          </div>
        </div>
      </div>

      <!-- centre banner -->
      <div id="hd-banner">
        <div class="hd-stroke"></div>
        <div id="hd-bannermain"></div>
        <div class="hd-brule">${icon("laurel")}</div>
        <div id="hd-bannersub"></div>
      </div>

      <!-- the bout intro card -->
      <div id="hd-intro"></div>

      <!-- wave / objective -->
      <div id="hd-wave"></div>
      <!-- the sand-glass: the referee's clock (last 30 s) -->
      <div id="hd-clock"><b></b><i></i></div>`;
    root.appendChild(this.el);

    this.q = (s) => this.el.querySelector(s);
    this._bannerT = 0;
    this._introT = 0;
    this.visible = false;
    // cached nodes and last-written values (write only on change)
    this.n = {};
    for (const id of ["hd-me", "hd-myname", "hd-mymedal", "hd-hp", "hd-hpghost", "hd-hpbar", "hd-stam", "hd-stbar", "hd-shieldwrap", "hd-shield", "hd-guardwrap", "hd-guardlab",
      "hd-netwrap", "hd-net", "hd-combo", "hd-guard", "hd-foe", "hd-foename", "hd-foetitle", "hd-foemedal", "hd-foeemb", "hd-foehp", "hd-foeghost",
      "hd-foestam", "hd-foeshieldwrap", "hd-foeshield", "hd-foesleft", "hd-pips", "hd-crowd", "hd-crowdbar", "hd-thumb", "hd-wave", "hd-low",
      "hd-banner", "hd-bannermain", "hd-bannersub", "hd-prompt", "hd-intro",
      "hd-sttag", "hd-stmsg", "hd-foeguard", "hd-clock"]) this.n[id] = this.q("#" + id);
    this.clock = null;          // { left (s), note } from boot.js: the referee's sand-glass
    this._c = {};
    this.lockTarget = null;
    this.roster = null;
  }

  // -- tiny write-on-change helpers ----------------------------------------
  _set(key, val, fn) { if (this._c[key] !== val) { this._c[key] = val; fn(val); } }
  _scale(id, f) { const v = Math.round(Math.max(0, Math.min(1, f)) * 1000) / 1000; this._set("s:" + id, v, () => { this.n[id].style.transform = `scaleX(${v})`; }); }
  _text(id, t) { this._set("t:" + id, t, () => { this.n[id].textContent = t; }); }
  _cls(id, cls, on) { this._set(`c:${id}:${cls}`, !!on, () => this.n[id].classList.toggle(cls, !!on)); }
  _disp(id, d) { this._set("d:" + id, d, () => { this.n[id].style.display = d; }); }
  _op(id, o) { this._set("o:" + id, o, () => { this.n[id].style.opacity = o; }); }

  // A bout's HUD starts with no banner. The result card's VICTORIA/DEFEAT is
  // raised for 4 s but the bout is torn down after 3.2 s, and update() stops
  // counting while hidden — so a quick "Fight It Again" walked into the next
  // bout under the last one's verdict. Cleared on both edges.
  show() { this.clearBanner(); this.visible = true; this.el.style.display = "block"; this._c = {}; this._lastHp = null; this._lastFoeHp = null; }
  hide() { this.clearBanner(); this.clearIntro(); this._postIntroT = 0; this._pendingHint = null; this.el.classList.remove("post-intro"); this.clearPrompt(); this.visible = false; this.el.style.display = "none"; this.n["hd-low"].classList.remove("is-on"); }

  clearBanner() {
    this._bannerT = 0;
    const b = this.n["hd-banner"];
    if (b) { b.style.opacity = "0"; b.classList.remove("is-in", "is-stroke"); }
  }

  banner(main, sub = "", seconds = 2.0) {
    const b = this.n["hd-banner"];
    const m = this.n["hd-bannermain"];
    m.textContent = main;
    this.n["hd-bannersub"].textContent = sub;
    const up = String(main || "").toUpperCase();
    m.classList.toggle("cl-gilt", up !== "DEFEAT");
    m.classList.toggle("is-def", up === "DEFEAT");
    this.n["hd-bannersub"].style.display = sub ? "" : "none";
    b.classList.remove("is-in", "is-stroke");
    void b.offsetWidth;                       // restart the entrance
    b.classList.add("is-in");
    if (up === "BEGIN") { b.classList.add("is-stroke"); this.clearIntro(); }
    b.style.opacity = "1";
    this._bannerT = seconds;
    if (/^(VICTORIA|DEFEAT|MISSIO)$/.test(up)) this.clearPrompt();
  }

  /** Onboarding/instruction line. seconds<=0 keeps it up until cleared. Key names become keycaps. */
  prompt(text, seconds = 0) {
    const p = this.n["hd-prompt"];
    if (this._promptText !== text) {
      this._promptText = text;
      p.innerHTML = text ? keycaps(text) : "";
    }
    p.style.opacity = text ? "1" : "0";
    this._promptT = seconds > 0 ? seconds : Infinity;
    this._placeHint();
  }

  /** (finish lane, 2026-12-07) The hint line sits just above the instruction line whenever both are up:
   *  at a fixed height it was drawn over the two-line controls line (g3: "GET INSIDE THE SPEAR" over it). */
  _placeHint() {
    const h = this._hintEl, p = this.n["hd-prompt"];
    if (!h) return;
    h.style.bottom = "";
    if (!this._promptText || !p || typeof innerHeight !== "number") return;
    const pr = p.getBoundingClientRect(), hr = h.getBoundingClientRect(), host = this.el.getBoundingClientRect();
    if (!(pr.height > 2) || !(hr.height > 2)) return;
    if (hr.bottom > pr.top - 4 && hr.top < pr.bottom) h.style.bottom = `${Math.round(host.bottom - pr.top + 6)}px`;
  }
  clearPrompt() { this.prompt(""); }

  /**
   * A system notice on its own line (e.g. "mouse capture blocked"). Separate
   * from prompt(), which the tutorial rewrites every tick and would erase it.
   */
  hint(text, seconds = 6) {
    // (finish lane, 2026-12-07) never over the intro card: a hint fired while it is up (the bout's own
    // opening advice fires at t=0) is held and shown once the card is gone (critic: "GET INSIDE THE SPEAR"
    // was drawn over the card's title and emblem)
    if (text && (this._introT > 0 || this._postIntroT > 0)) { this._pendingHint = { text, seconds }; return; }
    if (!this._hintEl) {
      this._hintEl = document.createElement("div");
      this._hintEl.className = "hd-hint";
      this.el.appendChild(this._hintEl);
    }
    this._hintEl.innerHTML = text ? keycaps(text) : "";
    this._hintEl.style.opacity = text ? "1" : "0";
    this._placeHint();
    clearTimeout(this._hintTimer);
    if (text) this._hintTimer = setTimeout(() => { this._hintEl.style.opacity = "0"; }, seconds * 1000);
  }

  /**
   * Refused-action feedback: the stamina bar flashes the cost it cannot pay,
   * and (duel rules) says which blow had no breath behind it — "no breath for
   * a thrust" — or that a guard tapped on nothing cost breath.
   */
  pulseStamina(label = "") {
    const bar = this.n["hd-stbar"];
    bar.classList.add("is-ex");
    clearTimeout(this._stamPulse);
    this._stamPulse = setTimeout(() => { this._c["c:hd-stbar:is-ex"] = undefined; bar.classList.toggle("is-ex", !!this._exhausted); }, 220);
    const m = this.n["hd-stmsg"];
    if (m && label) {
      m.textContent = label;
      m.classList.add("is-on");
      clearTimeout(this._stamMsg);
      this._stamMsg = setTimeout(() => m.classList.remove("is-on"), 900);
    }
  }

  // -- bout intro card -------------------------------------------------------

  /**
   * The bout's title card over the entry ceremony: letterbox bars, a red
   * vexillum across the lower third — you on the left, the man (or men, or
   * beast) on the right, crossed swords and the bout's name between.
   * info = { title, line, trait, left:{name, sub, arm, bare}, right:[{name, sub, arm, beast}] }
   */
  intro(info, seconds = 6) {
    const medal = (x, foe) => {
      const url = x.beast ? beastUrl(x.beast) : x.player ? playerBustUrl(!x.bare) : bustUrl(x.arm, x.bare);
      return `<div class="cl-medal ${foe ? "cl-medal--foe" : ""}" style="--bust:url('${url}')"></div>`;
    };
    const who = (x) => `<div class="hd-who"><b>${x.beast ? icon("paw") : emblem(x.arm)}<span>${esc(x.name)}</span></b>${x.sub ? `<i>${esc(x.sub)}</i>` : ""}</div>`;
    const L = info.left || {};
    const R = (info.right || []).slice(0, 4);
    const right = R.length > 1
      ? `<div class="hd-who" style="text-align:right"><b style="justify-content:flex-end">${esc(R.length + " against you")}</b><i>${esc(R.map((r) => r.name).join(" · "))}</i></div><div class="hd-many">${R.map((r) => medal(r, true)).join("")}</div>`
      : R.length ? `${who(R[0])}${medal(R[0], true)}` : "";
    this.n["hd-intro"].innerHTML = `
      <div class="hd-band">
        <div class="hd-side-l">${medal(L, false)}${who(L)}</div>
        <div class="hd-mid">${icon("swords")}<b>${esc(info.title || "")}</b><small>${esc(info.line || "")}</small>${info.trait ? `<em>${esc(info.trait)}</em>` : ""}${info.mercy ? `<div class="hd-mercy">${icon("laurel")}<span>${esc(info.mercy)}</span></div>` : ""}</div>
        <div class="hd-side-r">${right}</div>
      </div>`;
    this.el.classList.add("is-intro");
    this._introT = seconds;
  }
  clearIntro() {
    const was = this._introT > 0 || this.el.classList.contains("is-intro");
    this._introT = 0; this.el.classList.remove("is-intro");
    // (finish lane) hold the rest of the HUD back while the card fades out, then show any held hint
    if (was) { this._postIntroT = 0.5; this.el.classList.add("post-intro"); }
  }

  /**
   * The intro card from a ladder entry and the match's spawned list (boot.js
   * calls this at ENTRY). opts: { champ, trait, playerSub, seconds }.
   */
  introFor(def, spawned, { champ = null, trait = "", playerSub = "", seconds = 6, mercyLine = "" } = {}) {
    const list = spawned || [];
    const pl = (list.find((s) => s.role === "player") || {}).fighter || {};
    const foes = list.filter((s) => s.role === "opponent" || s.role === "beast").map((s) => s.fighter);
    const allies = list.filter((s) => s.role === "ally").length;
    const TYPE = { single: "Single combat", venatio: "Venatio", duo: "Gregatim", team: "Team munus", catervarii: "Catervarii",
      champion: "Champion", joust: "The tilt", survival: "Survival", handicap: "Handicap", pons: "The bridge",
      paegniarius: "Training bout", tertiarius: "Tertiarius", spectacle: "Spectacle" };
    const right = foes.map((f) => ({
      name: f.name, sub: f.beast ? (f.beast.origin || "From the hypogeum") : (f.displayTitle || ""),
      arm: f.armaturaId || (def.type === "joust" ? "eques" : "murmillo"), beast: f.beast ? f.beast.id : null,
      bare: def.type === "joust" ? false : !(f.armour || []).includes("galea"),
    }));
    if (champ) right.forEach((r) => { r.sub = champ.title || r.sub; });
    this.intro({
      title: champ ? champ.name : def.name,
      line: `${TYPE[def.type] || def.type || ""}${allies ? ` · ${allies} beside you` : ""} · ${def.purse || 0} aurei`.toUpperCase(),
      trait: trait || def.desc || "",
      mercy: mercyLine || "",
      left: { name: pl.name || "You", sub: playerSub, arm: pl.armaturaId || "murmillo", bare: !(pl.armour || []).includes("galea"), player: true },
      right,
    }, seconds);
  }

  /**
   * Floating damage numbers.
   *
   * The sim already computes a per-hit damage figure, a hit zone and whether
   * the blow was heavy; numbers over the body are what let someone learn that
   * a thrust beats armour and a cut does not. Three classes, told apart by
   * shape as well as colour (colour-blind players lose red/green):
   *   dealt  — gold numerals with a blade mark, rising
   *   taken  — white numerals on a blood-red seal, larger, sinking
   *   other  — small grey numerals (men hitting men who are not you)
   * plus "block" (steel, shield mark) and "parry" (a bright star).
   *
   * @param {THREE.Vector3} world  where the blow landed
   * @param {number} amount        damage dealt
   * @param {object} opts { zone, heavy, mine, taken, kind } — `mine` = the
   *        player dealt it; `taken` = the player took it (old callers that pass
   *        only `mine:false` keep their old meaning, "taken").
   */
  damage(world, amount, { zone = null, heavy = false, mine = true, taken = undefined, kind = null, small = false, ox = null, oy = null } = {}) {
    if (!this._dmgLayer) {
      this._dmgLayer = document.createElement("div");
      this._dmgLayer.className = "hd-layer";
      this.el.appendChild(this._dmgLayer);
      this._dmg = [];
    }
    const cls = kind === "block" ? "block" : kind === "parry" ? "parry" : kind === "parried" ? "parried" : kind === "evaded" ? "evaded" : kind === "opened" ? "opened"
      : MOMENT_TAG[kind] ? kind
      : mine ? "dealt" : (taken === undefined || taken) ? "taken" : "other";
    const d = document.createElement("div");
    const n = Math.max(small ? 0 : 1, Math.round(amount));
    d.className = `hd-dmg hd-dmg--${cls}${heavy ? " is-heavy" : ""}${small ? " is-small" : ""}`;
    if (cls === "block") d.innerHTML = `${icon("shield")}<span>${n > 0 ? n : "BLOCK"}</span>`;
    else if (cls === "parry") d.innerHTML = `${icon("spark")}<span>PARRY</span>`;
    // he parried YOUR blow: told apart from your own parry by word and colour
    else if (cls === "parried") d.innerHTML = `${icon("spark")}<span>PARRIED</span>`;
    else if (cls === "evaded") d.innerHTML = `<span>EVADED</span>`;
    else if (cls === "opened") d.innerHTML = `${icon("shield_broken")}<span>GUARD OPEN</span>`;
    // (v72) THE MOMENTS: a close call, a perfect parry, a riposte that landed, his near miss
    else if (MOMENT_TAG[cls]) d.innerHTML = `${MOMENT_TAG[cls].ico ? icon(MOMENT_TAG[cls].ico) : ""}<span>${MOMENT_TAG[cls].text}</span>`;
    else if (cls === "dealt") d.innerHTML = `${icon("sword")}<span>${zone === "head" && heavy ? `${n}!` : n}</span>`;
    else d.textContent = cls === "taken" ? `−${n}` : `${n}`;
    d.style.opacity = "0";
    this._dmgLayer.appendChild(d);
    const sink = cls === "taken";
    // A little lateral drift so stacked hits do not overlap into a smear.
    // "taken" starts off the clash point (down and toward your plate) so the
    // seal never sits on his weapon arm, where the next wind-up shows
    const M = MOMENT_TAG[cls];
    // (v72 fixer) A RIPOSTE retires the PARRY tag it follows: it drew over the fading PARRY for ~18 frames
    // (critic d_t2_b). The parry's tag fades out in the next ~0.1 s instead.
    if (cls === "riposte") for (const o of this._dmg) if (o.cls === "parry" || o.cls === "perfect") o.t = Math.max(o.t, o.life * 0.9);
    // ... and the riposte's own damage number steps aside (they rose through each other: v72fix_live f_g1_touch_honest)
    const SIDE = 74;
    if (cls === "riposte") for (const o of this._dmg) if (o.cls === "dealt" && o.t < 0.2) o.ox += SIDE;
    if (cls === "dealt" && this._dmg.some((o) => o.cls === "riposte" && o.t < 0.2)) ox = SIDE;
    this._dmg.push({ el: d, cls, x: world.x, y: world.y, z: world.z, t: 0, life: M ? M.life : cls === "other" ? 0.8 : 1.05,
      ox: M ? (ox ?? 0) : cls === "dealt" && ox ? ox : sink ? -70 : 0, oy: M ? (oy ?? 0) : sink ? 46 : 0,
      drift: M ? 0 : sink ? -24 : (Math.random() - 0.5) * 46, rise: M ? M.rise : sink ? -26 : 46 + Math.random() * 22, real: !!M });
  }

  /** Advance floating numbers. Needs the camera to project. Transforms only. */
  _updateDamage(dt, camera) {
    if (!this._dmg || !this._dmg.length || !camera) return;
    const w = this._w, h = this._h;
    for (let i = this._dmg.length - 1; i >= 0; i--) {
      const n = this._dmg[i];
      n.t += dt;
      const k = n.t / n.life;
      if (k >= 1) { n.el.remove(); this._dmg.splice(i, 1); continue; }
      _v.set(n.x, n.y, n.z).project(camera);
      // Behind the camera — hide rather than draw it mirrored on screen.
      if (_v.z > 1) { n.el.style.opacity = "0"; continue; }
      const x = (_v.x * 0.5 + 0.5) * w + (n.ox || 0) + n.drift * k;
      let y = (-_v.y * 0.5 + 0.5) * h + (n.oy || 0) - n.rise * k;
      // (v72 fixer) a moment tag never rises under the HUD's bars at the top (phone: the riposte tag sat on his
      // bar and yours for ~40 frames)
      if (n.real) { if (this._barBot === undefined || this._barAt !== w * 1e5 + h) { this._barAt = w * 1e5 + h; this._barBot = 0;
        for (const id of ["hd-foe", "hd-me"]) { const e = this.n && this.n[id]; if (!e) continue; const q = e.getBoundingClientRect(); if (q.height && q.top < h * 0.3) this._barBot = Math.max(this._barBot, q.bottom); } }
        y = Math.max(y, this._barBot + 22); }
      // Pop in, then fade out over the back half.
      const op = k < 0.12 ? k / 0.12 : 1 - Math.max(0, k - 0.45) / 0.55;
      const s = k < 0.12 ? 0.6 + 0.55 * (k / 0.12) : k < 0.22 ? 1.15 - 0.15 * ((k - 0.12) / 0.1) : 1;
      n.el.style.opacity = op.toFixed(3);
      n.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%) scale(${s.toFixed(3)})`;
    }
  }

  _overlay() {
    if (this._ov) return this._ov;
    const layer = document.createElement("div");
    layer.className = "hd-layer";
    this.el.insertBefore(layer, this.n["hd-banner"]);
    const lock = document.createElement("div");
    lock.className = "hd-lock";
    lock.innerHTML = icon("reticle");
    lock.style.display = "none";
    layer.appendChild(lock);
    this._ov = { layer, lock, threats: [], sides: [] };
    return this._ov;
  }

  /** Where a world point lands on screen; null when off-frustum. */
  _proj(camera, x, y, z) {
    _v.set(x, y, z).project(camera);
    const sx = (_v.x * 0.5 + 0.5) * this._w, sy = (-_v.y * 0.5 + 0.5) * this._h;
    return { x: sx, y: sy, z: _v.z, on: _v.z < 1 && sx > 0 && sx < this._w && sy > 0 && sy < this._h };
  }

  /**
   * @param {object} s the match's hudState()
   */
  update(s, dt = 0, camera = null) {
    if (this.visible) {
      // the HUD fills the viewport: read the window, never the layout
      this._w = window.innerWidth; this._h = window.innerHeight;
    }
    this._updateDamage(dt, camera);
    if (!this.visible || !s) return;

    if (this._bannerT > 0) {
      this._bannerT -= dt;
      if (this._bannerT <= 0) this.n["hd-banner"].style.opacity = "0";
    }
    if (this._postIntroT > 0) {
      this._postIntroT -= dt;
      if (this._postIntroT <= 0) {
        this._postIntroT = 0; this.el.classList.remove("post-intro");
        const h = this._pendingHint; this._pendingHint = null;
        if (h) this.hint(h.text, h.seconds);
      }
    }
    if (this._introT > 0) {
      this._introT -= dt;
      if (this._introT <= 0) this.clearIntro();
    }
    if (this._promptT !== undefined && this._promptT !== Infinity) {
      this._promptT -= dt;
      if (this._promptT <= 0) { this.clearPrompt(); this._promptT = undefined; }
    }
    if (s.state === "verdict" || s.state === "exit" || s.state === "done") {
      if (this._promptText) this.clearPrompt();
    }

    const roster = this.roster || null;
    const pf = roster ? roster.find((f) => f.id === "player") : null;

    // --- player ---------------------------------------------------------
    const me = s.player;
    if (me) {
      this._op("hd-me", "1");
      this._set("myname", me.name || "", (nm) => {
        this.n["hd-myname"].innerHTML = `${pf && pf.armaturaId ? emblem(pf.armaturaId) : ""}<span>${esc(String(nm).toUpperCase())}</span>`;
      });
      if (pf) {
        const bare = !(pf.armour || []).includes("galea");
        this._set("mybust", bare ? "player" : "player_galea", () => {
          this.n["hd-mymedal"].style.setProperty("--bust", `url('${playerBustUrl(!bare)}')`);
        });
      } else if (s.joust) {
        // (finish-3) the joust has no combat roster, so the medal was never set: an empty circle on a
        // fresh page (critic 2, phone). The player rides as an eques - his medal is the eques's.
        this._set("mybust", "eques", () => {
          this.n["hd-mymedal"].style.setProperty("--bust", `url('${bustUrl("eques")}')`);
        });
      }
      const hpF = Math.max(0, me.hp / me.maxHp);
      this._scale("hd-hp", hpF);
      // the ghost: holds the old value, then drains after 0.4 s (CSS delay)
      if (this._lastHp === null || hpF > this._lastHp + 1e-4) {
        this.n["hd-hpghost"].style.transition = "none"; this._c["s:hd-hpghost"] = undefined; this._scale("hd-hpghost", hpF);
        void this.n["hd-hpghost"].offsetWidth; this.n["hd-hpghost"].style.transition = "";
      } else this._scale("hd-hpghost", hpF);
      this._lastHp = hpF;
      this._cls("hd-hpbar", "is-low", me.alive !== false && hpF < 0.3 && hpF > 0);
      this._cls("hd-low", "is-on", me.alive !== false && hpF < 0.3 && hpF > 0);

      const stF = Math.max(0, me.stamina / me.maxStamina);
      this._scale("hd-stam", stF);
      // Exhausted stamina is the most actionable state in the game — it gates
      // attacking and dodging — so it pulses a crimson outline, not just length.
      this._exhausted = stF < 0.18;
      this._cls("hd-stbar", "is-ex", this._exhausted);

      if (me.shieldHp > 0 || me.shieldBroken) {
        this._disp("hd-shieldwrap", "flex");
        const f = me.shieldBroken ? 0 : Math.min(100, me.shieldHp) / 100;
        this._set("shp", Math.round(f * 100), (p) => this.n["hd-shield"].style.setProperty("--p", p / 100));
        this._cls("hd-shield", "is-broken", !!me.shieldBroken);
      } else this._disp("hd-shieldwrap", "none");

      this._text("hd-combo", me.combo > 1 ? `${me.combo}× COMBO` : "");

      // The net gauge — only a trident kit shows it. Full ring = ready.
      if (me.hasNet) {
        this._disp("hd-netwrap", "flex");
        const frac = me.netCdMax ? 1 - Math.min(1, me.netCd / me.netCdMax) : 1;
        this._set("net", Math.round(frac * 100), (p) => this.n["hd-net"].style.setProperty("--p", p / 100));
        this._cls("hd-net", "is-ready", frac >= 1);
      } else this._disp("hd-netwrap", "none");

      // STANCE (duel rules; the old guard compass and its lean are gone): the
      // guard raised, the guard KNOCKED OPEN or broken (the 1.0 s after a kick
      // on a raised guard, or until a broken guard mends), the riposte window
      // after a parry, or the class of your own blow in flight. No direction.
      const g = this.n["hd-guard"];
      const open = pf && pf.alive && ((pf._noGuardT || 0) > 0 || pf.guardBroken);
      const ripo = pf && (pf._riposteT || 0) > 0 && pf._duelRiposte;
      const mv = pf && pf._move && (me.phase === "windup" || me.phase === "active") ? pf._move.id : null;
      const atk = mv || me.attackDir;
      if (open || me.blocking || ripo || atk) {
        this._op("hd-guardwrap", "1");
        const ic = open ? "shield_broken" : me.blocking ? "shield" : ripo ? "spark" : (MOVE_ICON[mv] || DIR_ICON[me.attackDir] || "cut");
        this._set("guardic", ic, () => { g.innerHTML = icon(ic); });
        this._text("hd-guardlab", open ? (pf.guardBroken ? "Guard broken" : "Guard open") : me.blocking ? "Guard" : ripo ? "Riposte!" : (MOVE_LABEL[mv] || DIR_LABEL[me.attackDir] || "Cut"));
        this._cls("hd-guard", "is-open", !!open);
        this._cls("hd-guard", "is-block", !open && !!me.blocking);
        this._cls("hd-guard", "is-ripo", !open && !me.blocking && !!ripo);
        this._cls("hd-guard", "is-atk", !open && !me.blocking && !ripo);
      } else this._op("hd-guardwrap", "0");
      // "no heavy" while spent (below the exhaustion line the K press and a
      // held attack throw a light)
      this._cls("hd-sttag", "is-on", me.alive !== false && me.stamina < (this.exhaustLine || 15));
    } else this._op("hd-me", "0");

    // --- opponent -------------------------------------------------------
    // The plate follows the man you are LOCKED on to (soft lock, R switches);
    // without a roster it falls back to the sim's nearest foe.
    const lt = this.lockTarget;
    const lf = lt && roster && roster.includes(lt) ? lt : null;
    const foe = lf ? {
      name: lf.name, title: lf.displayTitle || "", hp: Math.max(0, lf.hp), maxHp: lf.maxHp,
      stamina: Math.max(0, lf.stamina), maxStamina: lf.maxStamina,
      shieldFrac: (lf.shieldId && lf.shieldId !== "none") ? (lf.shieldHpMax ? Math.max(0, lf.shieldHp) / lf.shieldHpMax : Math.min(1, Math.max(0, lf.shieldHp) / 100)) : null,
      arm: lf.armaturaId, beast: lf.beast ? lf.beast.id : null, id: lf.id, bare: !(lf.armour || []).includes("galea"),
    } : s.foe;
    if (foe) {
      this._op("hd-foe", "1");
      this._text("hd-foename", (foe.name || "").toUpperCase());
      this._text("hd-foetitle", foe.title || "");
      const key = foe.beast ? "b:" + foe.beast : foe.arm ? foe.arm + (foe.bare ? "_bare" : "") : "?";
      this._set("foebust", key, () => {
        const url = foe.beast ? beastUrl(foe.beast) : foe.arm ? bustUrl(foe.arm, foe.bare) : null;
        this.n["hd-foemedal"].style.setProperty("--bust", url ? `url('${url}')` : "none");
        this.n["hd-foemedal"].style.display = url ? "" : "none";
        this.n["hd-foeemb"].innerHTML = foe.beast ? icon("paw") : foe.arm ? emblem(foe.arm) : "";
      });
      const fF = Math.max(0, foe.hp / foe.maxHp);
      const who = foe.id || foe.name;
      if (this._lastFoe !== who || this._lastFoeHp === null || fF > this._lastFoeHp + 1e-4) {
        this.n["hd-foeghost"].style.transition = "none"; this._c["s:hd-foeghost"] = undefined; this._scale("hd-foeghost", fF);
        void this.n["hd-foeghost"].offsetWidth; this.n["hd-foeghost"].style.transition = "";
      } else this._scale("hd-foeghost", fF);
      this._lastFoe = who; this._lastFoeHp = fF;
      this._scale("hd-foehp", fF);
      // The guard-break economy is the design centrepiece: his stamina and his
      // shield's integrity, so breaking a guard does not feel like luck.
      if (foe.maxStamina) this._scale("hd-foestam", foe.stamina / foe.maxStamina);
      // his guard: up, or knocked open / broken (spec 6: "the opponent's guard
      // icon breaks for 1.0 s" after a kick opens it)
      const fopen = !!(lf && lf.alive && ((lf._noGuardT || 0) > 0 || lf.guardBroken));
      const fup = !!(lf && lf.blocking);
      this._set("foeguardic", fopen ? "b" : "s", (k) => { this.n["hd-foeguard"].innerHTML = icon(k === "b" ? "shield_broken" : "shield"); });
      this._cls("hd-foeguard", "is-open", fopen);
      this._cls("hd-foeguard", "is-up", !fopen && fup);
      if (foe.shieldFrac !== null && foe.shieldFrac !== undefined) {
        this._disp("hd-foeshieldwrap", "flex");
        this._scale("hd-foeshield", foe.shieldFrac);
      } else this._disp("hd-foeshieldwrap", "none");
    } else this._op("hd-foe", "0");

    // --- sides: pips under the plate, markers over heads (group fights) ----
    let allies = 0, foes = s.foesLeft || 0;
    const group = roster && roster.length > 2;
    if (roster && pf) {
      allies = 0; foes = 0;
      for (const f of roster) { if (!f.alive || f === pf) continue; if (f.team === pf.team) allies++; else foes++; }
    }
    if (group) {
      this._disp("hd-pips", "flex");
      this._set("pips", allies + ":" + foes, () => {
        const a = Array.from({ length: allies }, () => `<span class="pip ally">${icon("ally")}</span>`).join("");
        const f = Array.from({ length: foes }, () => `<span class="pip foe">${icon("foe")}</span>`).join("");
        this.n["hd-pips"].innerHTML = (allies ? a + `<span class="sep"></span>` : "") + f;
      });
    } else this._disp("hd-pips", "none");
    this._text("hd-foesleft", group ? `${allies ? `${allies} beside you · ` : ""}${foes} against you`
      : (s.foesLeft > 1 ? `${s.foesLeft} STILL STANDING` : ""));

    const ov = this._overlay();
    // --- attack telegraphs + off-screen threat markers -------------------
    // Every hostile mid-windup shows the class of the blow coming (amber in
    // the wind-up, crimson in the active frames), clamped to the screen edge
    // as an arrow pointing at him when he is outside the frustum.
    // only blows aimed at the player (spec 6): a hostile whose swing is locked
    // on another man is not a threat mark over his head
    const liveAt = (t) => (roster ? roster.find((f) => f.alive && Math.abs(f.x - t.x) < 1e-6 && Math.abs(f.z - t.z) < 1e-6) : null);
    const threats = (s.threats || []).filter((t) => { const L = liveAt(t); return !L || !L._lungeTarget || !pf || L._lungeTarget === pf; });
    while (ov.threats.length < threats.length) {
      const d = document.createElement("div");
      d.className = "hd-threat";
      ov.layer.appendChild(d);
      ov.threats.push({ el: d, ic: null });
    }
    for (let i = 0; i < ov.threats.length; i++) {
      const T = ov.threats[i], el = T.el, t = threats[i];
      if (!t || !camera) { if (T.shown !== false) { el.style.display = "none"; T.shown = false; } continue; }
      if (T.shown !== true) { el.style.display = "flex"; T.shown = true; }
      const p = this._proj(camera, t.x, 1.95, t.z);
      let x = p.x, y = p.y, edge = !p.on;
      if (edge) {
        // behind or outside: clamp to the nearest edge, as an arrow toward him
        if (p.z > 1) { x = this._w - x; y = this._h - y; }
        const pad = 30;
        const cx = this._w / 2, cy = this._h / 2;
        const ang = Math.atan2(y - cy, x - cx);
        x = Math.max(pad, Math.min(this._w - pad, x));
        y = Math.max(pad, Math.min(this._h - pad, y));
        const ic = "arrow";
        if (T.ic !== ic) { el.innerHTML = icon(ic); T.ic = ic; }
        el.firstChild.style.transform = `rotate(${(ang * 180 / Math.PI + 90).toFixed(0)}deg)`;
      } else {
        // the class of the blow (duel rules: the move the sim names), not a line
        const live = roster ? roster.find((f) => f.alive && Math.abs(f.x - t.x) < 1e-6 && Math.abs(f.z - t.z) < 1e-6) : null;
        const ic = (live && live._move && MOVE_ICON[live._move.id]) || DIR_ICON[t.dir] || "cut";
        const key = ic;
        if (T.ic !== key) { el.innerHTML = icon(ic); T.ic = key; }
      }
      if (T.edge !== edge) { el.classList.toggle("is-edge", edge); T.edge = edge; }
      const act = t.phase === "active";
      if (T.act !== act) { el.classList.toggle("is-active", act); T.act = act; }
      el.style.opacity = (0.6 + 0.4 * (t.frac || 0)).toFixed(2);
      el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`;
    }

    // --- soft-lock reticle (group fights) ---------------------------------
    if (lt && camera && (group || s.foesLeft > 1)) {
      const p = this._proj(camera, lt.x, 2.12, lt.z);
      if (p.on) {
        if (ov.lockOn !== true) { ov.lock.style.display = "block"; ov.lockOn = true; }
        ov.lock.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`;
      } else if (ov.lockOn !== false) { ov.lock.style.display = "none"; ov.lockOn = false; }
    } else if (ov.lockOn !== false) { ov.lock.style.display = "none"; ov.lockOn = false; }

    // --- (finish-3) the player's own blade on the sand while he is disarmed ------------------------
    // On screen: a bobbing sword over it, "YOUR BLADE"; off screen: the sword held at the nearest edge,
    // pointing the way. Without it a disarmed man who did not walk onto his blade fought on with nothing.
    const bl = s.player && s.player.alive ? s.player.blade : null;
    if (bl && camera) {
      if (!ov.blade) {
        ov.blade = document.createElement("div"); ov.blade.className = "hd-blade";
        ov.blade.innerHTML = `${icon("sword")}<span>YOUR BLADE</span>`; ov.layer.appendChild(ov.blade);
      }
      let p = this._proj(camera, bl.x, 0.55, bl.z), edge = false, rot = 180;
      if (!p.on) {
        // behind the camera the projection mirrors: flip it, then clamp to an inset frame
        let dx = p.x - this._w / 2, dy = p.y - this._h / 2;
        if (p.z > 1) { dx = -dx; dy = -dy; }
        const m = Math.min(this._w, this._h) * 0.09, hw = this._w / 2 - m, hh = this._h / 2 - m;
        const k = Math.min(hw / Math.max(1e-3, Math.abs(dx)), hh / Math.max(1e-3, Math.abs(dy)));
        p = { x: this._w / 2 + dx * k, y: this._h / 2 + dy * k, on: true };
        edge = true; rot = Math.atan2(dy, dx) * 180 / Math.PI + 90;   // the icon's tip is up (-90 deg)
      }
      ov.blade.style.display = "flex";
      ov.blade.classList.toggle("is-edge", edge);
      ov.blade.firstChild.style.transform = `rotate(${rot.toFixed(0)}deg)`;
      ov.blade.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`;
    } else if (ov.blade && ov.blade.style.display !== "none") ov.blade.style.display = "none";

    // --- side markers over every other man (group fights) ----------------
    let si = 0;
    if (group && camera && pf) {
      for (const f of roster) {
        if (!f.alive || f === pf || f === lt || f.isBeast) continue;
        const ally = f.team === pf.team;
        let m = ov.sides[si];
        if (!m) { m = { el: document.createElement("div"), k: null }; ov.layer.appendChild(m.el); ov.sides.push(m); }
        si++;
        const k = ally ? "ally" : "foe";
        if (m.k !== k) { m.el.className = "hd-side " + k; m.el.innerHTML = icon(ally ? "chevron" : "foe"); m.k = k; }
        const p = this._proj(camera, f.x, 2.02, f.z);
        if (!p.on) { if (m.vis !== false) { m.el.style.display = "none"; m.vis = false; } continue; }
        if (m.vis !== true) { m.el.style.display = "block"; m.vis = true; }
        m.el.style.transform = `translate(${p.x.toFixed(1)}px,${p.y.toFixed(1)}px) translate(-50%,-50%)`;
      }
    }
    for (; si < ov.sides.length; si++) { const m = ov.sides[si]; if (m.vis !== false) { m.el.style.display = "none"; m.vis = false; } }

    // --- crowd: the laurel fills from the centre outward ------------------
    const cf = Math.max(0, Math.min(1, s.crowdFavour || 0));
    const q = Math.round(cf * 100);
    this._set("crowd", q, (v) => {
      const inset = ((1 - v / 100) * 50).toFixed(1);
      this.n["hd-crowdbar"].style.clipPath = `inset(0 ${inset}% 0 ${inset}%)`;
      if (this._lastCrowd !== undefined && Math.abs(v - this._lastCrowd) >= 3) {
        const c = this.n["hd-crowd"]; c.classList.remove("is-pulse"); void c.offsetWidth; c.classList.add("is-pulse");
      }
      this._lastCrowd = v;
    });
    const mood = cf < 0.3 ? "down" : cf > 0.7 ? "up" : "side";
    this._set("mood", mood, (m) => {
      const t = this.n["hd-thumb"];
      t.innerHTML = icon("thumb_" + m);
      t.classList.toggle("is-up", m === "up"); t.classList.toggle("is-down", m === "down");
    });

    // --- wave -----------------------------------------------------------
    this._set("wave", s.waves > 1 ? `${s.wave}/${s.waves}` : "", (w) => {
      this.n["hd-wave"].innerHTML = w ? `${icon("hourglass")}<span>WAVE ${esc(w.replace("/", " / "))}</span>` : "";
    });

    // --- the sand-glass: the referee's clock, its last 30 s ----------------
    const ck = this.clock;
    const on = !!(ck && s.state === "fight" && ck.left <= 30 && ck.left > 0);
    this._cls("hd-clock", "is-on", on);
    if (on) {
      const sec = Math.ceil(ck.left);
      this._set("clk", sec, (v) => { this.n["hd-clock"].firstChild.innerHTML = `${icon("hourglass")}<span>0:${String(v).padStart(2, "0")}</span>`; });
      this._cls("hd-clock", "is-late", sec <= 10);
      this._set("clknote", ck.note || "", (t) => { this.n["hd-clock"].lastChild.textContent = t; });
    }
  }

  dispose() { this.el.remove(); }
}

const _v = { x: 0, y: 0, z: 0, set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; },
  project(cam) {
    // minimal Vector3.project without importing three into the UI layer
    const e = cam.matrixWorldInverse.elements, p = cam.projectionMatrix.elements;
    const x = this.x, y = this.y, z = this.z;
    let vx = e[0] * x + e[4] * y + e[8] * z + e[12];
    let vy = e[1] * x + e[5] * y + e[9] * z + e[13];
    let vz = e[2] * x + e[6] * y + e[10] * z + e[14];
    const px = p[0] * vx + p[4] * vy + p[8] * vz + p[12];
    const py = p[1] * vx + p[5] * vy + p[9] * vz + p[13];
    const pz = p[2] * vx + p[6] * vy + p[10] * vz + p[14];
    const pw = p[3] * vx + p[7] * vy + p[11] * vz + p[15];
    this.x = px / pw; this.y = py / pw; this.z = pz / pw;
    return this;
  } };
