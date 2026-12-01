// Colosseum — the Armoury, the Smith and the Training Ground.
//
// One overlay, three tabs, because they share the same context: your purse,
// your body, and the trade-off you are about to make. Splitting them into
// separate screens would mean re-rendering the paper doll three times and
// making the player navigate to compare a purchase against a repair bill.
//
// The paper doll is the LIVE fighter standing in the arena, turning slowly,
// wearing exactly what you just bought — a purchase has to be visible
// immediately or the gold loop feels like a spreadsheet.
//
// The UX rule that governs all three tabs: NEVER show a bare number. Show the
// DELTA against what you have now, because that is the only question the player
// is actually asking.
//
// Drawn in the theme's language: your kit is a grid of slots (an empty slot
// shows the shape of what goes there), the shop is a grid of cards with an icon
// rendered from the game's own model of that piece, prices on a coin, stats as
// bars, and a framed tooltip with the deltas. Arrow keys / d-pad move between
// cards; Enter buys or equips; Esc / B closes. On a touch screen the first tap
// shows a card's tooltip and the second tap acts.

import { SLOT_ORDER } from "../sim/inventory.js";
import { REINFORCEMENTS, conditionOf } from "../sim/blacksmith.js";
import { REGIMENS, ATTRIBUTES, ATTR_IDS, SLOTS_PER_MATCH, FATIGUE_SOFT } from "../sim/attributes.js";
import { ensureTheme, navigable, itemUrl, playerBustUrl, emblem, esc, floorText, pips } from "./theme.js";
import { icon } from "./icons.js";

const SLOT_LABEL = {
  weapon: "Weapon", shield: "Shield", helmet: "Helm",
  arm: "Arm", legs: "Legs", torso: "Body",
};
const SLOT_ICON = { weapon: "sword", shield: "shield", helmet: "helmet", arm: "manica", legs: "greave", torso: "cuirass" };
const KIND_LABEL = { weapon: "Arms", shield: "Shields", armour: "Armour" };
const ATTR_ICON = { strength: "fist", endurance: "stamina", agility: "wing", skill: "thrust" };

export const TAB = { ARMS: "arms", SMITH: "smith", TRAINING: "training" };

const AM_CSS = String.raw`
#armoury{position:absolute;inset:0;display:none;pointer-events:auto;z-index:40;
  background:linear-gradient(90deg,rgba(10,6,3,.82) 0%,rgba(10,6,3,.25) 28%,rgba(10,6,3,.25) 62%,rgba(10,6,3,.82) 100%)}
.am-grid{display:grid;grid-template-columns:minmax(calc(var(--u)*24),25vw) 1fr minmax(calc(var(--u)*34),33vw);height:100%;gap:calc(var(--u)*1);padding:calc(var(--u)*1.2) calc(var(--u)*1.2) calc(var(--u)*3.6)}
.am-col{min-height:0;display:flex;flex-direction:column}
.am-col > .cl-panel{flex:0 1 auto;max-height:100%;min-height:0;display:flex;flex-direction:column}
.am-col--shop > .cl-panel{flex:1}
.am-col .cl-scroll{flex:1;min-height:0;padding-right:calc(var(--u)*.5)}
.am-centre{position:relative;pointer-events:none}
#am-rank{position:absolute;top:0;left:0;right:0;text-align:center;font-family:var(--f-cap);font-weight:700;letter-spacing:.3em;font-size:calc(var(--u)*1.15);color:#f0dca8;text-shadow:0 1px 4px #000}
/* the load gauge under the fighter: a bronze-framed plaque, a sunk channel
   with tick marks, a gilt needle at the weight he carries */
.am-load{position:absolute;bottom:0;left:50%;transform:translateX(-50%);width:min(calc(var(--u)*32),94%);text-align:center;padding:calc(var(--u)*.5) calc(var(--u)*1.1) calc(var(--u)*.45)}
#am-weight{font-family:var(--f-cap);font-weight:700;letter-spacing:.1em;font-size:calc(var(--u)*1.1);color:var(--marble);text-shadow:0 1px 3px #000;white-space:nowrap}
#am-weight .sep{color:var(--gold);margin:0 .4em}
.am-gauge{position:relative;height:calc(var(--u)*1.2);margin:calc(var(--u)*.45) 0 calc(var(--u)*.3);border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch}
.am-gauge::before{content:"";position:absolute;inset:0;opacity:.55;background:linear-gradient(90deg,#6a8a40 0%,#b8a050 50%,#a8382a 100%)}
.am-gauge::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(90deg,transparent 0 calc(10% - 1px),rgba(10,5,0,.8) calc(10% - 1px) 10%)}
#am-needle{position:absolute;top:-35%;bottom:-35%;left:0;width:calc(var(--u)*.55);margin-left:calc(var(--u)*-.275);z-index:1;transition:left .3s ease;
  background:linear-gradient(90deg,#7a4c18,#fff0bf 45%,#c48a32);box-shadow:0 0 0 1px #1a0d04,0 1px 3px #000;clip-path:polygon(0 0,100% 0,100% 80%,50% 100%,0 80%)}
.am-load small{display:flex;justify-content:space-between;font-family:var(--f-cap);font-weight:700;letter-spacing:.18em;font-size:calc(var(--u)*.9);color:#e8d8b8;text-shadow:0 1px 3px #000}
.am-who{display:flex;align-items:center;gap:calc(var(--u)*.8);margin-bottom:calc(var(--u)*.6)}
.am-who .cl-medal{width:calc(var(--u)*4.4);height:calc(var(--u)*4.4)}
.am-who b{display:block;font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;text-transform:uppercase;font-size:calc(var(--u)*1.2);color:var(--gold)}
.am-slots{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--u)*.55)}
.am-slot{position:relative;aspect-ratio:1/1;display:flex;flex-direction:column;align-items:center;justify-content:flex-end;padding:0 0 calc(var(--u)*.3);cursor:default;outline:none;
  border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch;background:radial-gradient(circle at 50% 42%,rgba(90,60,30,.45),rgba(0,0,0,.4) 70%);font:inherit;color:inherit}
.am-slot.has{cursor:pointer;background:radial-gradient(circle at 50% 42%,rgba(150,100,40,.45),rgba(20,10,4,.5) 72%);box-shadow:inset 0 0 0 1px rgba(226,182,89,.5)}
.am-slot img{position:absolute;inset:6%;width:88%;height:78%;object-fit:contain;filter:drop-shadow(0 2px 3px rgba(0,0,0,.8))}
.am-slot > .cl-ico{position:absolute;left:22%;top:14%;width:56%;height:56%;color:rgba(200,170,120,.18)}
.am-slot .lab{position:relative;text-transform:uppercase;font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;font-size:calc(var(--u)*.82);color:var(--dim);text-shadow:0 1px 2px #000}
.am-slot.has .lab{color:var(--marble)}
.am-slot .cond{position:absolute;left:8%;right:8%;top:5%;height:4px;border-radius:2px;background:rgba(0,0,0,.6);overflow:hidden}
.am-slot .cond i{display:block;height:100%}
.am-slot.has:hover,.cl-kb .am-slot.has:focus{box-shadow:inset 0 0 0 2px var(--gold),0 0 calc(var(--u)*.8) rgba(226,182,89,.5)}
.am-stats{display:grid;grid-template-columns:auto 1fr auto;gap:calc(var(--u)*.35) calc(var(--u)*.7);align-items:center;font-size:calc(var(--u)*1.05);color:var(--stone);margin-top:calc(var(--u)*.4)}
.am-stats .cl-ico{color:var(--gold);font-size:calc(var(--u)*1.3)}
.am-stats .cl-bar{height:calc(var(--u)*.75)}
.am-stats b{font-family:var(--f-cap);font-weight:700;color:var(--marble);text-align:right;white-space:nowrap}
.am-tabs{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:calc(var(--u)*.4);margin-bottom:calc(var(--u)*.6)}
.am-tabs .cl-btn{margin:0;justify-content:center;gap:calc(var(--u)*.45);font-size:calc(var(--u)*1.0);letter-spacing:.08em;padding-left:calc(var(--u)*.5);padding-right:calc(var(--u)*.5);min-height:max(44px,calc(var(--u)*3));min-width:0;white-space:nowrap}
.am-tabs .cl-btn > .cl-ico{font-size:calc(var(--u)*1.35)}
.am-tabs .cl-btn.is-on{border-image-source:var(--cl-plaque-red);color:#fff1cf}
.am-head{display:flex;justify-content:space-between;align-items:center;margin:0 0 calc(var(--u)*.4)}
#am-gold{font-size:calc(var(--u)*1.7)}
.am-cards{display:grid;grid-template-columns:repeat(auto-fill,minmax(calc(var(--u)*9.4),1fr));gap:calc(var(--u)*.55)}
.am-card{position:relative;display:flex;flex-direction:column;align-items:stretch;padding:0;margin:0;cursor:pointer;outline:none;font:inherit;color:inherit;
  border-style:solid;border-width:calc(var(--u)*.55);border-image:var(--cl-plaque) 24 fill / calc(var(--u)*.55) stretch;background:none;text-align:center;transition:transform .12s}
.am-card .pic{position:relative;aspect-ratio:1/1;margin:calc(var(--u)*.2) calc(var(--u)*.2) 0;background:radial-gradient(circle at 50% 45%,rgba(120,80,35,.55),rgba(0,0,0,.35) 70%);border-radius:2px}
.am-card .pic img{position:absolute;inset:4%;width:92%;height:92%;object-fit:contain;filter:drop-shadow(0 3px 3px rgba(0,0,0,.85))}
.am-card .nm{font-family:var(--f-cap);font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-size:calc(var(--u)*.92);color:var(--marble);padding:calc(var(--u)*.3) calc(var(--u)*.2) 0;line-height:1.15;min-height:2.3em;display:flex;align-items:center;justify-content:center;text-shadow:0 1px 2px #000}
.am-card .pr{display:flex;justify-content:center;padding:calc(var(--u)*.15) 0 calc(var(--u)*.3);font-size:calc(var(--u)*1.05)}
.am-card .badge{font-family:var(--f-cap);font-weight:700;letter-spacing:.18em;font-size:calc(var(--u)*.85);padding:.15em .6em;border-radius:2px}
.am-card .badge.worn{background:linear-gradient(180deg,#e9c272,#a8722e);color:#1a0d04}
.am-card .badge.own{background:rgba(143,165,187,.25);color:#dfe9f4;box-shadow:inset 0 0 0 1px rgba(143,165,187,.6)}
.am-card.is-worn{border-image-source:var(--cl-plaque-lit)}
.am-card.is-worn .pic{box-shadow:inset 0 0 0 1px rgba(255,214,120,.7)}
.am-card.is-poor{border-image-source:var(--cl-plaque-off);cursor:not-allowed}
.am-card.is-poor img{filter:grayscale(.55) brightness(.9) drop-shadow(0 3px 3px rgba(0,0,0,.85));opacity:.8}
.am-card.is-poor .nm{color:#9a8f7c}
.am-card:hover,.cl-kb .am-card:focus,.am-card.is-sel{transform:translateY(-2px);border-image-source:var(--cl-plaque-lit)}
.am-card.is-poor:hover,.cl-kb .am-card.is-poor:focus{border-image-source:var(--cl-plaque-off)}
.cl-kb .am-card:focus{box-shadow:0 0 0 2px var(--ink),0 0 0 calc(2px + var(--u)*.22) var(--gold)}
.am-card .tier{position:absolute;top:calc(var(--u)*.3);left:calc(var(--u)*.4);font-family:var(--f-cap);font-weight:700;font-size:calc(var(--u)*.8);color:var(--gold);text-shadow:0 1px 2px #000;letter-spacing:.1em}
.am-intro{font-size:calc(var(--u)*1.05);color:var(--dim);font-style:italic;line-height:1.5;margin:0 0 calc(var(--u)*.7)}
.am-work{display:grid;grid-template-columns:calc(var(--u)*6.5) 1fr;gap:calc(var(--u)*.8);padding:calc(var(--u)*.6);margin-bottom:calc(var(--u)*.7);background:rgba(0,0,0,.28);border:1px solid rgba(226,182,89,.25)}
.am-work .pic{position:relative;aspect-ratio:1/1;background:radial-gradient(circle at 50% 45%,rgba(120,80,35,.55),rgba(0,0,0,.35) 70%);border-radius:2px}
.am-work .pic img{position:absolute;inset:4%;width:92%;height:92%;object-fit:contain}
.am-work .top{display:flex;justify-content:space-between;align-items:baseline;gap:.5em}
.am-work .top b{font-family:var(--f-cap);font-weight:700;letter-spacing:.1em;text-transform:uppercase;font-size:calc(var(--u)*1.1);color:var(--marble)}
.am-work .cl-bar{height:calc(var(--u)*.8);margin:.35em 0}
.am-work .note{font-size:calc(var(--u)*.98);color:var(--dim);font-style:italic}
.am-work .reinf{font-size:calc(var(--u)*.98);color:var(--gold);margin-top:.2em}
.am-work .cl-btn{margin:calc(var(--u)*.4) 0 0;font-size:calc(var(--u)*.98);min-height:max(44px,calc(var(--u)*3))}
.am-work .cl-btn .cost{margin-left:auto}
.am-attr{display:grid;grid-template-columns:calc(var(--u)*1.9) 1fr auto;gap:0 calc(var(--u)*.7);align-items:center;margin:0 0 calc(var(--u)*.55)}
.am-attr .cl-ico{font-size:calc(var(--u)*1.6);color:var(--gold);grid-row:span 2}
.am-attr b{font-family:var(--f-cap);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:calc(var(--u)*.98);color:var(--stone)}
.am-attr b i{font-family:var(--f-body);text-transform:none;letter-spacing:0;font-weight:400;color:var(--faint)}
.am-attr .lv{font-family:var(--f-cap);font-weight:700;font-size:calc(var(--u)*1.3);color:var(--marble);text-align:right}
.am-attr .am-pipwrap{grid-column:2 / 4;margin:.15em 0}
.am-attr .cl-pips{height:calc(var(--u)*.85)}
.am-attr .eff{grid-column:2 / 4;font-size:calc(var(--u)*.92);color:var(--faint)}
.am-reg .cl-btxt{gap:.1em}
.am-reg .gains{display:flex;flex-wrap:wrap;gap:.2em .9em;font-family:var(--f-body);text-transform:none;letter-spacing:0;font-weight:400;font-size:calc(var(--u)*.98);color:#c8d890}
.am-reg .gains .dots{color:var(--gold);letter-spacing:.1em}
.am-reg .fat{color:#f08a6a}.am-reg .fat.rest{color:#b8d27a}
.am-reg .cost{margin-left:auto;align-self:flex-start}
.am-foot{display:flex;justify-content:flex-end;align-items:center;gap:calc(var(--u)*.8);margin-top:calc(var(--u)*.6);padding-top:calc(var(--u)*.5);border-top:1px solid rgba(226,182,89,.25)}
.am-foot .hint{flex:1;min-width:0;font-style:italic;color:var(--faint);font-size:calc(var(--u)*.95);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.am-head{gap:calc(var(--u)*.6)}
.am-head .cl-kicker{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0}
#am-close{width:auto;margin:0;flex:none;min-height:max(44px,calc(var(--u)*3));padding-right:calc(var(--u)*.8)}
html.ffg-touch .am-foot .hint{display:none}
html.ffg-touch .am-grid{padding-right:calc(env(safe-area-inset-right,0px) + 110px)!important}
.am-mini{display:none}
/* a phone in landscape: the kit column keeps only the six worn slots and a
   two-line summary (it ends above the shell's touch stick), the fighter gets
   a real column of his own, the shop takes the rest */
@media (max-width: 900px), (max-height: 560px){
  .am-grid{grid-template-columns:minmax(0,24fr) minmax(0,27fr) minmax(0,49fr);padding:6px 8px 8px;gap:6px}
  .am-col > .cl-panel{border-width:calc(var(--u)*1.2);border-image-width:calc(var(--u)*1.2)}
  .am-who,.am-full,.am-centre .am-load small,#am-weight .lab,.am-foot .hint{display:none}
  .am-mini{display:grid;grid-template-columns:auto 1fr;gap:2px 6px;align-items:center;margin-top:6px;color:var(--stone)}
  .am-mini .cl-ico{color:var(--gold)}
  .am-mini b{font-family:var(--f-cap);font-weight:700;color:var(--marble);white-space:nowrap}
  .am-left .cl-h2{margin:0 0 4px}
  .am-slots{gap:4px}
  .am-slot .lab{letter-spacing:.04em}
  .am-slot .lab{display:none}
  .am-slot.has img{height:88%}
  .am-mini .u{display:none}
  .am-head .cl-kicker{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;letter-spacing:.14em}
  .am-head{gap:8px}
  .am-cards{grid-template-columns:repeat(auto-fill,minmax(calc(var(--u)*7.6),1fr))}
  .am-card .nm{min-height:2.2em;letter-spacing:.03em}
  .am-tabs .cl-btn{letter-spacing:.04em;padding-left:4px;padding-right:4px}
  .am-tabs .cl-btn > .cl-ico{display:none}
  .am-foot{margin-top:4px;padding-top:4px;justify-content:flex-start}   /* Close sits LEFT here: the shell's fullscreen/sound/pause buttons own the bottom-right corner on a phone */
  #am-close .cl-key{display:none}
  .am-load{width:100%;padding:4px 6px}
  #am-rank{letter-spacing:.12em}
  #am-rank .ttl{display:none}
  .am-work{grid-template-columns:calc(var(--u)*5) 1fr}
  .cl-tip{max-width:min(24em,52vw)}
}
`;

let _css = false;
function ensureCss() {
  if (_css) return;
  _css = true;
  ensureTheme();
  const st = document.createElement("style");
  st.id = "cl-armoury-css";
  st.textContent = floorText(AM_CSS);
  document.head.appendChild(st);
}

const showcaseApi = () => { try { return (window.__FFG3D__ && window.__FFG3D__.showcase) || null; } catch (e) { return null; } };
const touchy = () => document.documentElement.classList.contains("ffg-touch") || (window.matchMedia && window.matchMedia("(hover: none)").matches);

export class Armoury {
  constructor(root, inv, hooks = {}) {
    ensureCss();
    this.root = root;
    this.inv = inv;
    this.hooks = hooks;
    this.open = false;
    this.tab = TAB.ARMS;
    this.el = null;
    this._build();
  }

  _build() {
    const el = document.createElement("div");
    el.id = "armoury";
    el.className = "cl-root";
    el.innerHTML = `
      <div class="am-grid">
        <div class="am-col am-col--kit"><div class="cl-panel cl-panel--thin"><div id="am-left" class="am-left cl-scroll"></div></div></div>
        <div class="am-centre">
          <div id="am-rank"></div>
          <div class="am-load cl-panel cl-panel--thin">
            <div id="am-weight"></div>
            <div class="am-gauge"><i id="am-needle"></i></div>
            <small><span>Mobility</span><span>Protection</span></small>
          </div>
        </div>
        <div class="am-col am-col--shop"><div class="cl-panel cl-panel--thin">
          <div id="am-tabs" class="am-tabs"></div>
          <div class="am-head"><div id="am-tabname" class="cl-kicker"></div><div id="am-gold" class="cl-coin"></div></div>
          <div id="am-body" class="cl-scroll"></div>
          <div class="am-foot"><span class="hint"></span><button id="am-close" type="button" class="cl-btn cl-btn--small">${icon("exit")}<span class="cl-btxt"><span>Close</span></span><span class="cl-key">Tab</span></button></div>
        </div></div>
      </div>
      <div id="am-tip" class="cl-tip cl-panel cl-panel--thin" style="display:none"></div>`;
    this.root.appendChild(el);
    this.el = el;
    this.q = (s) => el.querySelector(s);
    this.tip = this.q("#am-tip");
    this.q("#am-close").onclick = () => this.hide();
    navigable(el, { isOpen: () => this.open, onBack: () => { this.hide(); return true; } });
  }

  // -- lifecycle -----------------------------------------------------------

  show(tab) {
    this.open = true;
    if (tab && Object.values(TAB).includes(tab)) this.tab = tab;
    this.el.style.display = "block";
    this.render();
    if (this.hooks.onPreviewRotate) this.hooks.onPreviewRotate(true);
    requestAnimationFrame(() => {
      const b = this.q("#am-body .am-card:not(.is-poor), #am-body button:not([disabled])") || this.q("#am-tabs button");
      if (b) b.focus({ preventScroll: true });
    });
  }

  hide() {
    this.open = false;
    this.el.style.display = "none";
    this._hideTip();
    if (this.hooks.onPreviewRotate) this.hooks.onPreviewRotate(false);
    if (this.hooks.onClose) this.hooks.onClose();
  }

  toggle() { this.open ? this.hide() : this.show(); }

  _sfx(cue) { if (this.hooks.onSound) this.hooks.onSound(cue); }

  // -- shared chrome -------------------------------------------------------

  render() {
    if (!this.open) return;
    const inv = this.inv;
    const mob = inv.mobility();
    const rank = inv.rank();
    const focusedId = document.activeElement && this.el.contains(document.activeElement) ? document.activeElement.dataset.key : null;

    this.q("#am-gold").innerHTML = `${icon("coin")}${inv.gold}`;
    this.q("#am-rank").innerHTML = `${esc(rank.name.toUpperCase())}<span class="ttl"> — ${esc(rank.title.toUpperCase())}</span>`;
    this.q("#am-weight").innerHTML = `${inv.weight()} kg<span class="lab"> carried</span><span class="sep">·</span>${mob.moveSpeed} m/s`;
    this.q("#am-needle").style.left = `${(Math.min(1, inv.weight() / 26) * 100).toFixed(1)}%`;
    const hint = this.q(".am-foot .hint");
    if (hint) hint.textContent = this.tab === TAB.ARMS ? "Hover a piece to weigh it against what you wear" : this.tab === TAB.SMITH ? "Every reinforcement costs you something" : "Training spends a session and builds fatigue";

    this._renderTabs();
    this._renderLeft();
    const body = this.q("#am-body");
    body.innerHTML = "";
    this.q("#am-tabname").textContent =
      { arms: "Mercator · the dealer in arms", smith: "Faber · the smith", training: "Ludus magister · the trainer" }[this.tab];
    ({ arms: () => this._tabArms(body), smith: () => this._tabSmith(body), training: () => this._tabTraining(body) })[this.tab]();
    if (focusedId) { const b = this.el.querySelector(`[data-key="${CSS.escape(focusedId)}"]`); if (b) b.focus({ preventScroll: true }); }
  }

  _renderTabs() {
    const bar = this.q("#am-tabs");
    bar.innerHTML = "";
    for (const [id, label, ic] of [[TAB.ARMS, "Arms", "swords"], [TAB.SMITH, "Smith", "anvil"], [TAB.TRAINING, "Training", "palus"]]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `cl-btn ${this.tab === id ? "is-on" : ""}`;
      b.dataset.key = "tab:" + id;
      b.innerHTML = `${icon(ic)}<span>${label}</span>`;
      b.onclick = () => { this.tab = id; this._sfx("click"); this.render(); };
      bar.appendChild(b);
    }
  }

  _renderLeft() {
    const inv = this.inv;
    const mob = inv.mobility();
    const arm = inv.matchedArmatura();
    const a = inv.attrs;
    const left = this.q("#am-left");
    const bare = inv.equipped.helmet !== "galea";
    left.innerHTML = `
      <div class="am-who"><div class="cl-medal" style="--bust:url('${playerBustUrl(!bare)}')"></div>
        <div><b>${arm ? `${emblem(arm.id)} ${esc(arm.name)}` : "Your kit"}</b><div class="cl-sub">${arm ? "A canonical armatura, complete." : "A kit of your own devising."}</div></div></div>
      <div class="cl-h2" style="margin-top:0">Worn</div>`;
    const slots = document.createElement("div");
    slots.className = "am-slots";
    for (const slot of SLOT_ORDER) {
      const id = inv.equipped[slot];
      const item = id && id !== "none" ? this._itemDef(slot, id) : null;
      const cond = item ? this.inv.smithy.describe(id) : null;
      const b = document.createElement("button");
      b.type = "button";
      b.className = `am-slot ${item ? "has" : ""}`;
      b.dataset.key = "slot:" + slot;
      const url = item ? itemUrl(id) : null;
      const cc = cond ? (cond.frac < 0.45 ? "#c0432c" : cond.frac < 0.7 ? "#d8964a" : "#9ab060") : null;
      b.innerHTML = `${url ? `<img src="${url}" alt="" draggable="false">` : icon(SLOT_ICON[slot])}
        ${cond && cond.frac < 0.999 ? `<span class="cond"><i style="width:${(cond.frac * 100).toFixed(0)}%;background:${cc}"></i></span>` : ""}
        <span class="lab">${item ? esc(item.name) : SLOT_LABEL[slot].toUpperCase()}</span>`;
      if (item) {
        b.title = "Click to take it off";
        b.onclick = () => { this._equip(slot, null); };
        const full = inv.catalogue().find((c) => c.id === id && c.slot === slot);
        if (full) this._tipEvents(b, full);
      } else b.setAttribute("aria-label", `${SLOT_LABEL[slot]}: empty`);
      slots.appendChild(b);
    }
    left.appendChild(slots);

    // stats as bars, against what a man can reach
    const rows = [
      ["wing", "Speed", mob.moveSpeed / 5.2, `${mob.moveSpeed} m/s`],
      ["stamina", "Stamina", mob.staminaMax / 130, `${mob.staminaMax}`],
      ["hourglass", "Recovery", mob.staminaRegen / 18, `${mob.staminaRegen}/s`],
      ["thrust", "Dodge", mob.dodgeDistance / 2.4, `${mob.dodgeDistance} m`],
      ["weight", "Carrying", inv.weight() / 26, `${inv.weight()} kg`],
    ];
    const st = document.createElement("div");
    st.innerHTML = `<div class="am-mini">${icon("wing")}<span><b>${mob.moveSpeed}</b> m/s</span>${icon("stamina")}<span><b>${mob.staminaMax}</b><span class="u"> stamina</span></span></div>
      <div class="am-full"><div class="cl-h2">On the sand</div><div class="am-stats">${rows.map(([ic, k, f, v]) =>
      `${icon(ic)}<div><div style="font-size:max(11px,.92em)">${k}</div><div class="cl-bar cl-bar--${k === "Carrying" ? "bad" : "st"} cl-bar--plain"><i class="f" style="transform:scaleX(${Math.max(0, Math.min(1, f)).toFixed(3)})"></i></div></div><b>${v}</b>`).join("")}</div>
      <div class="am-attrs-block"><div class="cl-h2">Body</div><div class="am-stats">${ATTR_IDS.map((id) =>
        `${icon(ATTR_ICON[id] || "fist")}<div>${esc(ATTRIBUTES[id].name)}</div><b>${a.levels[id]}</b>`).join("")}
        ${icon("stamina")}<div>Fatigue</div><b style="color:${a.fatigue > FATIGUE_SOFT ? "#f08a6a" : "inherit"}">${Math.round(a.fatigue)}</b></div></div></div>`;
    left.appendChild(st);
  }

  _itemDef(slot, id) {
    return this.inv.catalogue().find((c) => c.id === id && c.slot === slot) || { name: id };
  }

  // -- TAB: arms -----------------------------------------------------------

  _tabArms(body) {
    const cat = this.inv.catalogue();
    for (const kind of ["weapon", "shield", "armour"]) {
      const items = cat.filter((c) => c.kind === kind);
      if (!items.length) continue;
      const h = document.createElement("div");
      h.className = "cl-h2";
      h.innerHTML = `${icon(kind === "weapon" ? "swords" : kind === "shield" ? "shield" : "cuirass")}${KIND_LABEL[kind]}`;
      body.appendChild(h);
      const grid = document.createElement("div");
      grid.className = "am-cards";
      for (const it of items) grid.appendChild(this._shopCard(it));
      body.appendChild(grid);
    }
  }

  _shopCard(it) {
    const state = it.equipped ? "equipped" : it.owned ? "owned" : it.affordable ? "buy" : "poor";
    const b = document.createElement("button");
    b.type = "button";
    b.className = `am-card ${state === "equipped" ? "is-worn" : ""} ${state === "poor" ? "is-poor" : ""}`;
    b.dataset.item = it.id;
    b.dataset.key = "item:" + it.slot + ":" + it.id;
    const url = itemUrl(it.id);
    const right = state === "equipped" ? `<span class="badge worn">WORN</span>`
      : state === "owned" ? `<span class="badge own">EQUIP</span>`
      : `<span class="cl-coin ${state === "poor" ? "is-poor" : ""}">${icon("coin")}${it.price}</span>`;
    b.innerHTML = `<span class="pic">${url ? `<img src="${url}" alt="" draggable="false">` : icon(SLOT_ICON[it.slot] || "sword")}</span>
      ${it.tier ? `<span class="tier">${"I".repeat(it.tier)}</span>` : ""}
      <span class="nm">${esc(it.name)}</span><span class="pr">${right}</span>`;
    this._tipEvents(b, it);
    b.onclick = (e) => {
      if (touchy() && !b.classList.contains("is-sel")) {
        // first tap on a touch screen: read the card; second tap acts
        for (const x of this.el.querySelectorAll(".am-card.is-sel")) x.classList.remove("is-sel");
        b.classList.add("is-sel");
        this._showTipAt(b, it);
        return;
      }
      if (state === "poor") return;
      if (!it.owned) {
        const r = this.inv.buy(it.kind, it.id);
        if (!r.ok) return;
        this._sfx("coin");
      } else this._sfx("equip");
      this._equip(it.slot, it.id);
    };
    return b;
  }

  _tipEvents(el, it) {
    el.onmouseenter = () => this._showTipAt(el, it);
    el.onmouseleave = () => this._hideTip();
    el.onfocus = () => { if (document.documentElement.classList.contains("cl-kb")) this._showTipAt(el, it); };
    el.onblur = () => this._hideTip();
  }

  // -- TAB: smith ----------------------------------------------------------

  _tabSmith(body) {
    const inv = this.inv;
    const owned = [
      ...inv.owned.weapon.map((id) => ({ id, kind: "weapon" })),
      ...inv.owned.shield.filter((i) => i !== "none").map((id) => ({ id, kind: "shield" })),
      ...inv.owned.armour.map((id) => ({ id, kind: "armour" })),
    ];

    const intro = document.createElement("div");
    intro.className = "am-intro";
    intro.textContent = "Steel does not last. Every reinforcement buys you one thing and costs you another — there is no free improvement here.";
    body.appendChild(intro);

    if (!owned.length) {
      const none = document.createElement("div");
      none.className = "am-intro";
      none.textContent = "You own nothing worth working.";
      body.appendChild(none);
      return;
    }

    for (const { id } of owned) {
      const def = inv.catalogue().find((c) => c.id === id);
      const d = inv.smithy.describe(id);
      const c = conditionOf(d.frac);
      const col = d.frac < 0.45 ? "#f08a6a" : d.frac < 0.7 ? "#e8a860" : "#b8d27a";
      const card = document.createElement("div");
      card.className = "am-work";
      const url = itemUrl(id);
      card.innerHTML = `<div class="pic">${url ? `<img src="${url}" alt="" draggable="false">` : ""}</div>
        <div><div class="top"><b>${esc(def ? def.name : id)}</b><span style="color:${col};font-family:var(--f-cap);font-weight:700;letter-spacing:.1em;font-size:max(11px,calc(var(--u)*.95))">${esc(c.name)}</span></div>
        <div class="cl-bar ${d.frac < 0.45 ? "cl-bar--bad" : d.frac < 0.7 ? "cl-bar--st" : "cl-bar--ok"}"><i class="f" style="transform:scaleX(${d.frac.toFixed(3)})"></i></div>
        <div class="note">${esc(c.note)}</div>
        ${d.reinforcements.length ? `<div class="reinf">${icon("anvil")} ${esc(d.reinforcements.join(" · "))}</div>` : ""}</div>`;
      const acts = card.lastElementChild;

      // repair
      if (d.repairCost > 0) {
        const canPay = inv.gold >= d.repairCost;
        const rb = document.createElement("button");
        rb.type = "button";
        // red enamel only when the piece is genuinely worn; a touch-up on a
        // nearly new blade is a plain plaque
        rb.className = `cl-btn ${canPay && d.frac < 0.7 ? "cl-btn--accent" : ""}`;
        rb.dataset.key = "repair:" + id;
        if (!canPay) rb.disabled = true;
        rb.innerHTML = `${icon("anvil")}<span class="cl-btxt">Repair</span><span class="cost cl-coin ${canPay ? "" : "is-poor"}">${icon("coin")}${d.repairCost}</span>`;
        if (canPay) rb.onclick = () => {
          const r = inv.smithy.repair(id, inv.gold, (n) => { inv.gold -= n; });
          if (r.ok) { this._sfx("equip"); inv.save(); this.render(); }
        };
        acts.appendChild(rb);
      }

      // reinforcement paths — each shows exactly what it costs you
      for (const o of inv.smithy.optionsFor(id)) {
        const canPay = inv.gold >= o.cost && !o.maxed && d.frac >= 0.45;
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cl-btn";
        b.dataset.key = "reinf:" + id + ":" + o.id;
        if (!canPay) b.disabled = true;
        b.innerHTML = `<span class="cl-btxt"><span>${esc(o.name)}${o.tier ? ` <span style="color:var(--gold)">${"I".repeat(o.tier)}</span>` : ""}</span><span class="cl-sub">${esc(o.blurb)}</span></span>
          <span class="cost">${o.maxed ? `<span class="badge" style="color:var(--faint)">MAX</span>` : `<span class="cl-coin ${canPay ? "" : "is-poor"}">${icon("coin")}${o.cost}</span>`}</span>`;
        if (canPay) b.onclick = () => {
          const r = inv.smithy.applyReinforcement(id, o.id, inv.gold, (n) => { inv.gold -= n; });
          if (r.ok) {
            this._sfx("equip");
            inv.save();
            if (this.hooks.onEquip) this.hooks.onEquip(null, null, inv);
            this.render();
          }
        };
        acts.appendChild(b);
      }
      body.appendChild(card);
    }
  }

  // -- TAB: training -------------------------------------------------------

  _tabTraining(body) {
    const inv = this.inv;
    const a = inv.attrs;
    const rank = inv.rank();
    const cap = a.cap(rank.id);

    const head = document.createElement("div");
    head.innerHTML = `
      <div class="am-stats" style="grid-template-columns:auto 1fr auto;margin:0 0 calc(var(--u)*.3)">
        ${icon("palus")}<div>Sessions before your next bout</div><b>${a.slots} / ${SLOTS_PER_MATCH}</b>
        ${icon("stamina")}<div><div>Fatigue</div><div class="cl-bar ${a.fatigue > FATIGUE_SOFT ? "cl-bar--bad" : "cl-bar--ok"} cl-bar--plain"><i class="f" style="transform:scaleX(${Math.min(1, a.fatigue / 100).toFixed(3)})"></i></div></div><b style="color:${a.fatigue > FATIGUE_SOFT ? "#f08a6a" : "inherit"}">${Math.round(a.fatigue)}</b>
      </div>
      <div class="am-intro">${a.fatigue > FATIGUE_SOFT
        ? "You are carrying fatigue onto the sand. Trained strength you cannot use is worth nothing — rest before a hard bout."
        : "Fresh. Train hard, but leave something in the tank."}</div>
      <div class="cl-h2">Your body</div>`;
    body.appendChild(head);

    const attrs = document.createElement("div");
    for (const id of ATTR_IDS) {
      const p = a.progress(id);
      const atCap = a.levels[id] >= cap;
      const eff = a.effective(id);
      const row = document.createElement("div");
      row.className = "am-attr";
      row.innerHTML = `${icon(ATTR_ICON[id] || "fist")}
        <b>${esc(ATTRIBUTES[id].name)} <i>${esc(ATTRIBUTES[id].latin)}</i></b>
        <span class="lv">${a.levels[id]}${eff < a.levels[id] - 0.05 ? ` <span style="color:#f08a6a;font-size:.8em">→ ${eff.toFixed(1)}</span>` : ""}<span style="color:var(--faint);font-size:max(11px,.7em)"> / ${cap}</span></span>
        <div class="am-pipwrap">${pips(a.levels[id], cap, atCap ? 0 : p.frac, `${ATTRIBUTES[id].name} ${a.levels[id]} of ${cap}`)}</div>
        <div class="eff">${esc(ATTRIBUTES[id].effect)}</div>`;
      attrs.appendChild(row);
    }
    if (ATTR_IDS.every((id) => a.levels[id] >= cap)) {
      const note = document.createElement("div");
      note.className = "am-intro";
      note.style.color = "#f0a070";
      note.textContent = `Everything is at the ceiling for a ${rank.name}. Win bouts to raise it.`;
      attrs.appendChild(note);
    }
    body.appendChild(attrs);
    const h = document.createElement("div");
    h.className = "cl-h2";
    h.innerHTML = `${icon("palus")}Regimens`;
    body.appendChild(h);

    for (const r of Object.values(REGIMENS)) {
      const affordable = inv.gold >= r.gold;
      const hasSlot = a.slots > 0;
      const gainsAtCap = Object.keys(r.gives).length > 0 &&
        Object.keys(r.gives).every((k) => a.levels[k] >= cap);
      const usable = affordable && hasSlot && !gainsAtCap;

      const b = document.createElement("button");
      b.type = "button";
      b.className = `cl-btn am-reg ${r.fatigue < 0 ? "cl-btn--accent" : ""}`;
      b.dataset.key = "reg:" + r.id;
      if (!usable) b.disabled = true;
      const gains = Object.entries(r.gives)
        .map(([k, v]) => `<span>${icon(ATTR_ICON[k] || "fist")} ${esc(ATTRIBUTES[k].name)} <span class="dots">${v >= 1 ? "●●●" : v >= 0.6 ? "●●" : "●"}</span></span>`).join("");
      b.innerHTML = `${icon(r.fatigue < 0 ? "health" : "palus")}<span class="cl-btxt">
          <span>${esc(r.name)} <span class="cl-sub" style="display:inline">${esc(r.latin)}</span></span>
          <span class="cl-sub">${esc(r.desc)}</span>
          <span class="gains">${gains}<span class="fat ${r.fatigue < 0 ? "rest" : ""}">${r.fatigue < 0 ? `${r.fatigue} fatigue` : `+${r.fatigue} fatigue`}</span>${gainsAtCap ? `<span class="fat">at your rank's ceiling</span>` : ""}</span>
        </span>
        <span class="cost">${r.gold ? `<span class="cl-coin ${affordable ? "" : "is-poor"}">${icon("coin")}${r.gold}</span>` : `<span class="cl-coin">free</span>`}</span>`;

      if (usable) b.onclick = () => {
        const res = a.train(r.id, { gold: inv.gold, rankId: rank.id, spend: (n) => { inv.gold -= n; } });
        if (!res.ok) return;
        this._sfx(res.levelUps && res.levelUps.length ? "coin" : "click");
        inv.save();
        if (this.hooks.onEquip) this.hooks.onEquip(null, null, inv);   // stats changed -> refresh
        this.render();
      };
      body.appendChild(b);
    }
  }

  // -- actions -------------------------------------------------------------

  _equip(slot, id) {
    const r = this.inv.equip(slot, id);
    if (!r.ok) return;
    if (this.hooks.onEquip) this.hooks.onEquip(slot, id, this.inv);
    this.inv.save();
    this._hideTip();
    this.render();
  }

  // -- tooltip -------------------------------------------------------------

  _tipHtml(it) {
    const url = itemUrl(it.id);
    let rows = Object.entries(it.stats || {})
      .map(([k, v]) => `<div class="cl-stat"><span style="color:var(--dim)">${esc(k)}</span><span></span><b>${esc(v)}</b></div>`).join("");
    if (!it.equipped) {
      const p = this.inv.previewEquip(it.slot, it.id);
      const fmt = (v, unit = "", goodIsUp = true) => {
        if (Math.abs(v) < 0.005) return `<span style="color:var(--faint)">—</span>`;
        const good = goodIsUp ? v > 0 : v < 0;
        return `<span class="${good ? "cl-good" : "cl-bad"}">${v > 0 ? "▲ +" : "▼ "}${v}${unit}</span>`;
      };
      const bar = (v, scale, goodIsUp = true) => {
        if (Math.abs(v) < 0.005) return `<span></span>`;
        const good = goodIsUp ? v > 0 : v < 0;
        return `<div class="cl-bar cl-bar--plain ${good ? "cl-bar--ok" : "cl-bar--bad"}"><i class="f" style="transform:scaleX(${Math.min(1, Math.abs(v) / scale).toFixed(3)})"></i></div>`;
      };
      rows += `<div class="cl-h2" style="margin:.6em 0 .3em;font-size:max(11px,calc(var(--u)*.9))">Against what you wear</div>
        <div class="cl-stat"><span>${icon("wing")} Speed</span>${bar(p.delta.moveSpeed, 0.6)}${fmt(p.delta.moveSpeed, " m/s")}</div>
        <div class="cl-stat"><span>${icon("stamina")} Stamina</span>${bar(p.delta.staminaMax, 15)}${fmt(p.delta.staminaMax)}</div>
        <div class="cl-stat"><span>${icon("hourglass")} Recovery</span>${bar(p.delta.staminaRegen, 2)}${fmt(p.delta.staminaRegen, "/s")}</div>
        <div class="cl-stat"><span>${icon("weight")} Load</span>${bar(p.delta.weight, 8, false)}${fmt(p.delta.weight, " kg", false)}</div>`;
    }
    const state = it.equipped ? "Worn — click the slot to take it off" : it.owned ? (touchy() ? "Tap again to equip" : "Owned — click to equip") : it.affordable ? (touchy() ? `Tap again to buy for ${it.price} aurei` : `Click to buy for ${it.price} aurei`) : `You need ${it.price - this.inv.gold} more aurei`;
    return `<div style="display:flex;gap:.8em;align-items:center">${url ? `<img src="${url}" alt="" style="width:calc(var(--u)*4.5);height:calc(var(--u)*4.5);object-fit:contain;filter:drop-shadow(0 2px 2px #000)">` : ""}
      <div><div class="cl-tip-name">${esc(it.name)}</div><div style="color:var(--dim);font-style:italic">${esc(it.desc)}</div></div></div>
      <div style="margin-top:.5em">${rows}</div>
      <div style="margin-top:.5em;font-family:var(--f-cap);font-weight:700;letter-spacing:.1em;font-size:max(11px,calc(var(--u)*.88));color:${it.affordable || it.owned ? "var(--gold)" : "#f08a6a"}">${esc(state.toUpperCase())}</div>`;
  }

  /**
   * Place the tip OUTSIDE the panel the element lives in, level with it: a
   * shop card's tip opens over the fighter to the left of the shop panel, a
   * worn slot's tip to the right of the kit panel - never over the card it
   * describes or its neighbours. Hover, keyboard focus and touch all use it.
   */
  _showTipAt(el, it) {
    const t = this.tip;
    t.innerHTML = this._tipHtml(it);
    t.style.display = "block";
    const pad = 10;
    const r = el.getBoundingClientRect();
    const col = el.closest(".am-col");
    const cr = col ? col.getBoundingClientRect() : r;
    const w = t.offsetWidth || 300, h = t.offsetHeight || 200;
    const shop = !!el.closest(".am-col--shop");
    let x = shop ? cr.left - w - pad : cr.right + pad;
    x = Math.max(pad, Math.min(window.innerWidth - w - pad, x));
    const y = Math.max(pad, Math.min(r.top, window.innerHeight - h - pad));
    t.style.left = `${Math.round(x)}px`;
    t.style.top = `${Math.round(y)}px`;
    if (shop) this._preview(it);
  }

  _hideTip() {
    if (this.tip) this.tip.style.display = "none";
    if (this._previewing) { this._previewing = false; const sc = showcaseApi(); if (sc && sc.hover) sc.hover(null); }
  }

  /** While a piece he does not wear is looked at, the fighter tries it on (view/showcase.js preview). */
  _preview(it) {
    const sc = showcaseApi();
    if (!sc || !sc.hover || !it || !it.kind || it.equipped) return;
    sc.hover({ kind: it.kind, id: it.id });
    this._previewing = true;
  }

  dispose() { if (this.el) this.el.remove(); }
}
