// Colosseum — title, ludus hub, match select, settings and results.
//
// Until now everything the game could do was reachable only through test hooks.
// This is the layer that makes it a game you can sit down in front of.
//
// FLOW:  title -> (new | continue) -> LUDUS HUB -> match select -> bout
//                                          ^                        |
//                                          +----- results ----------+
//
// The hub is the between-match room the reference games all have and is where
// gold actually gets spent: armoury, blacksmith, training, then the ladder.
// Everything composites over the live arena, so the Colosseum is always behind
// the menu rather than a flat background — which costs nothing, because the
// scene is already being rendered.
//
// Drawn in the theme's language (ui/theme.js): bronze-and-leather panels,
// bronze plaque buttons, marble rank tablets, the type emblems and busts
// rendered from the game's own models. Every screen moves focus with the arrow
// keys / d-pad and presses with Enter / A; Esc / B goes back. The visible text
// of every button the rig clicks is unchanged ("Continue", "Begin", "Enter the
// Arena", bout names, "Fight It Again", "Return to the Ludus", "Resume", ...).

import { ensureTheme, navigable, focusFirst, playerBustUrl, emblem, esc, floorText, pips } from "./theme.js";
import { icon } from "./icons.js";
import { CHAMPIONS } from "../data/roster.js";
import { RANKS } from "../sim/inventory.js";

/** (finish lane) the lanista's suggestions: names attested for gladiators or common in the ludi - none
 *  a champion of the card (Flamma, Spiculus, Verus, Priscus, Tetraites are men you will meet). */
const NAME_POOL = ["Antigonus", "Crescens", "Marcus Attilius", "Carpophorus", "Hermes", "Triumphus", "Severinus", "Pugnus",
  "Felix", "Urbicus", "Cassius", "Aulus", "Rufus", "Victor", "Ursus", "Severus", "Tigris", "Ferox", "Hilarus", "Decimus"];

export const SCREEN = {
  TITLE: "title", HUB: "hub", MATCHES: "matches",
  SETTINGS: "settings", RESULTS: "results", CREDITS: "credits",
  PAUSE: "pause", NONE: "none",
};

const MENU_CSS = String.raw`
.cl-vh{position:absolute!important;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.cl-toggle{display:flex;align-items:center;gap:calc(var(--u)*.8);width:100%;min-height:max(40px,calc(var(--u)*2.6));padding:0;margin:calc(var(--u)*.25) 0;background:none;border:0;
  color:var(--stone);font-family:var(--f-body);font-size:calc(var(--u)*1.1);text-align:left;cursor:pointer;outline:none}
.cl-toggle .lab{width:calc(var(--u)*8);flex:none}
.cl-toggle .sw{position:relative;width:calc(var(--u)*4.2);height:calc(var(--u)*2.1);flex:none;border-style:solid;border-width:3px;border-image:var(--cl-chan) 8 fill / 3px stretch;border-radius:2px}
.cl-toggle .sw i{position:absolute;top:1px;left:1px;width:calc(var(--u)*1.6);height:calc(100% - 2px);border-radius:2px;transition:transform .15s;
  background:linear-gradient(180deg,#e9c272,#a8722e 60%,#6a4214);box-shadow:inset 0 1px 0 rgba(255,240,200,.7),0 1px 2px rgba(0,0,0,.7)}
.cl-toggle.is-on .sw i{transform:translateX(calc(var(--u)*2.1))}
.cl-toggle .st{font-family:var(--f-cap);font-weight:700;letter-spacing:.12em;text-transform:uppercase;font-size:calc(var(--u)*1);color:var(--gold)}
.cl-toggle .ds{flex:1;font-style:italic;color:var(--dim);font-size:calc(var(--u)*.98)}
.cl-toggle:hover .lab{color:var(--marble)}
.cl-verdict .cl-mercy{display:flex;align-items:center;justify-content:center;gap:.45em;color:#cfe8b8;margin-top:calc(var(--u)*.5)}
.cl-verdict .cl-mercy .cl-ico{width:1.2em;height:1.2em;flex:none}
.cl-kb .cl-toggle:focus .sw{box-shadow:0 0 0 2px var(--gold)}
.cl-hubgold{display:flex;flex-direction:column;align-items:flex-end;gap:.2em}
.cl-hubgold .cl-coin{font-size:calc(var(--u)*2.2)}
.cl-hubgold small{font-size:calc(var(--u)*.95);color:var(--faint);font-family:var(--f-cap);letter-spacing:.24em;font-weight:700}
.cl-hubname{font-family:var(--f-cap);font-weight:700;text-transform:uppercase;letter-spacing:.14em;font-size:calc(var(--u)*1.55);color:var(--marble);display:flex;align-items:center;gap:.5em}
.cl-hubname .cl-emb{width:1.2em;height:1.2em}
/* (finish lane, 2026-12-07) THE NAME ON THE BOARD: the player names his man in the ludus (the save's own name field) */
.cl-namebox{display:flex;align-items:center;gap:.45em;min-width:0}
.cl-nameinput{font:inherit;letter-spacing:inherit;text-transform:uppercase;color:var(--marble);background:rgba(10,6,3,.35);border:0;border-bottom:2px solid rgba(233,194,114,.45);
  padding:.05em .25em;width:min(calc(var(--u)*24),50vw);min-width:0;outline:none;border-radius:2px}
.cl-nameinput:focus{border-bottom-color:var(--gold);background:rgba(10,6,3,.55)}
.cl-nameinput::placeholder{color:rgba(233,194,114,.75);font-family:var(--f-body);font-style:italic;text-transform:none;letter-spacing:.02em;font-weight:400}
.cl-namebtn{font-family:var(--f-cap);font-size:calc(var(--u)*.78);letter-spacing:.12em;text-transform:uppercase;color:var(--gold);background:none;border:1px solid rgba(233,194,114,.45);
  border-radius:2px;padding:.25em .6em;cursor:pointer;white-space:nowrap;min-height:max(30px,calc(var(--u)*1.8))}
.cl-namebtn:hover,.cl-namebtn:focus{border-color:var(--gold);outline:none}
.cl-hubrank{font-size:calc(var(--u)*1.15);color:var(--gold);font-family:var(--f-cap);font-weight:700;letter-spacing:.14em;text-transform:uppercase}
.cl-hubrank span{color:var(--dim);font-family:var(--f-body);font-style:italic;text-transform:none;letter-spacing:0;font-weight:400}
.cl-keyhint{font-size:calc(var(--u)*1.0);color:rgba(239,230,210,.75);text-shadow:0 1px 3px #000;margin-top:calc(var(--u)*1.3);display:flex;gap:1.2em;align-items:center;justify-content:center}
html.ffg-touch .cl-keyhint{display:none}
.cl-titlegrid{display:flex;flex-direction:column;align-items:center}
@media (max-height: 560px){
  .cl-title-wrap{justify-content:flex-start;padding-top:calc(var(--u)*.4)}
  /* the four title choices as a 2 x 2 block, so Credits is never below the fold */
  .cl-title-menu{display:flex;flex-wrap:wrap;gap:6px;width:min(calc(var(--u)*50),calc(100vw - 330px))}
  .cl-title-menu .cl-btn{flex:1 1 0;min-width:0;min-height:48px;margin:0}
  .cl-title-menu .cl-btn--accent{flex-basis:100%}
  .cl-title-menu .cl-btn:not(.cl-btn--accent) .cl-sub{display:none}
  .cl-toggle .ds{display:none}
  /* settings on a phone: a segmented row fits its column (Quality's ULTRA ran
     over the next column's note, Assist's STRONG was cut off) */
  .cl-set .cl-field{min-width:0}
  .cl-set .cl-field:has(> .cl-seg){flex-wrap:wrap;row-gap:4px}
  .cl-set .cl-field > .cl-seg{min-width:0;flex:1 1 100%}
  .cl-set .cl-seg > button{min-width:0;letter-spacing:0 !important;padding:0 .1em;font-size:calc(var(--u)*.7) !important;line-height:1.15;overflow:hidden}
  .cl-hubtop .cl-medal{width:calc(var(--u)*5);height:calc(var(--u)*5)}
  .cl-hubtop .cl-sub{display:none}
}
`;

let _css = false;
function ensureCss() {
  if (_css) return;
  _css = true;
  ensureTheme();
  const st = document.createElement("style");
  st.id = "cl-menu-css";
  st.textContent = floorText(MENU_CSS);
  document.head.appendChild(st);
}

const TYPE_LABEL = {
  single: "Single combat", venatio: "Venatio", duo: "Gregatim · in pairs", team: "Team combat",
  catervarii: "Catervarii · all against all", champion: "Champion", joust: "The tilt", survival: "Survival",
  handicap: "Handicap", pons: "The bridge", paegniarius: "Training bout", tertiarius: "Tertiarius", spectacle: "Spectacle",
};
const RANK_ORDER = ["tiro", "gregarius", "veteranus", "primus", "champion", "legend"];

export class Menu {
  /**
   * @param {HTMLElement} root
   * @param {object} deps { inventory, audio, ladder, hooks }
   */
  constructor(root, { inventory, audio, ladder, hooks = {} } = {}) {
    ensureCss();
    this.root = root;
    this.inv = inventory;
    this.audio = audio;
    this.ladder = ladder || [];
    this.hooks = hooks;
    this.screen = SCREEN.NONE;
    this.lastResult = null;

    this.el = document.createElement("div");
    this.el.id = "menu";
    this.el.className = "cl-root";
    this.el.style.display = "none";
    root.appendChild(this.el);

    navigable(this.el, {
      isOpen: () => this.screen !== SCREEN.NONE && this.el.style.display !== "none",
      onBack: () => this._back(),
    });
  }

  /** Esc / pad B. Returns true when the menu handled it (the key stops here). */
  _back() {
    const s = this.screen;
    if (s === SCREEN.SETTINGS || s === SCREEN.CREDITS || s === SCREEN.MATCHES) {
      const b = [...this.el.querySelectorAll("button")].find((x) => x.dataset.back);
      if (b) b.click();
      return true;
    }
    // the title and the verdict have no "back": Esc must not blank the screen
    if (s === SCREEN.TITLE || s === SCREEN.RESULTS) return true;
    return false;      // hub / pause: boot.js owns those (hide hub, resume)
  }

  // -- helpers -------------------------------------------------------------

  _sound(cue, gain) { if (this.audio) this.audio.play(cue, { gain }); }

  /** A bronze plaque button. `label` is the visible text the rig clicks. */
  _btn(label, sub, onClick, { disabled = false, accent = false, ico = null, cls = "", back = false } = {}) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = `cl-btn ${accent ? "cl-btn--accent" : ""} ${cls}`;
    if (disabled) b.disabled = true;
    if (back) b.dataset.back = "1";
    b.innerHTML = `${ico ? icon(ico) : ""}<span class="cl-btxt"><span class="cl-lab">${esc(label)}</span>${sub ? `<span class="cl-sub">${esc(sub)}</span>` : ""}</span>`;
    if (!disabled) {
      b.onmouseenter = () => this._sound("click", 0.25);
      b.onfocus = () => { if (document.documentElement.classList.contains("cl-kb")) this._sound("click", 0.18); };
      b.onclick = () => { this._sound("confirm", 0.5); onClick(b); };
    }
    return b;
  }

  /** The framed card every inner screen uses. */
  _shell(title, sub, bodyEl, { back = null, wide = false, backLabel = "Back" } = {}) {
    this.el.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "cl-screen cl-shade";
    const card = document.createElement("div");
    card.className = `cl-panel cl-card ${wide ? "cl-card--wide" : ""}`;
    const head = document.createElement("div");
    head.className = "cl-head";
    head.innerHTML = `<div class="cl-kicker">${esc(sub || "")}</div><div class="cl-h cl-gilt">${esc(title)}</div><div class="cl-rule">${icon("laurel")}</div>`;
    card.appendChild(head);
    const body = document.createElement("div");
    body.className = "cl-body cl-scroll";
    body.appendChild(bodyEl);
    card.appendChild(body);
    if (back) {
      const b = this._btn(backLabel, "", back, { ico: "exit", cls: "cl-back cl-btn--small", back: true });
      card.appendChild(b);
    }
    wrap.appendChild(card);
    this.el.appendChild(wrap);
    focusFirst(card);
  }

  show(screen) {
    // Remember where we came from, so Back can actually go back. This field
    // was read by the Settings back button for months and assigned NOWHERE —
    // which is why Settings->Back from the title landed in the Ludus Hub and
    // silently resumed a career.
    if (screen !== this.screen) this.screenBefore = this.screen;
    this.screen = screen;
    this.el.style.display = screen === SCREEN.NONE ? "none" : "block";
    // The owner drops pending game input and frees the cursor on every menu
    // change, so the click that opens or closes a menu never reaches the
    // fighter (audit fix 5).
    if (this.hooks.onScreen) this.hooks.onScreen(screen);
    if (screen === SCREEN.NONE) { this.el.innerHTML = ""; return; }
    ({
      [SCREEN.TITLE]: () => this._title(),
      [SCREEN.HUB]: () => this._hub(),
      [SCREEN.MATCHES]: () => this._matches(),
      [SCREEN.SETTINGS]: () => this._settings(),
      [SCREEN.RESULTS]: () => this._results(),
      [SCREEN.CREDITS]: () => this._credits(),
      [SCREEN.PAUSE]: () => this._pause(),
    }[screen] || (() => {}))();
  }

  /**
   * The pause overlay. Shown mid-bout; the sim is frozen underneath (boot.js
   * gates the fixed-step loop on the paused flag).
   *
   * Forfeit is TWO clicks — the first arms it, the second confirms — because
   * this button ends a live bout and records a real loss. It routes through
   * hooks.onForfeit -> match._decide(false), the same verdict path a defeat
   * takes, so the loss, the purse, and gear wear are all recorded.
   */
  _pause() {
    const body = document.createElement("div");
    body.appendChild(this._btn("Resume", "Back to the sand", () => {
      if (this.hooks.onResume) this.hooks.onResume();
    }, { accent: true, ico: "swords" }));
    body.appendChild(this._btn("Settings", "Audio, graphics, camera, controls", () => this.show(SCREEN.SETTINGS), { ico: "wheel" }));
    const forfeit = this._btn("Forfeit the Bout", "Submit to the editor — counts as a loss", () => {
      if (!forfeit.dataset.armed) {
        forfeit.dataset.armed = "1";
        forfeit.querySelector(".cl-sub").textContent = "Confirm — lay down your arms";
        forfeit.classList.add("cl-btn--accent");
        return;
      }
      if (this.hooks.onForfeit) this.hooks.onForfeit();
    }, { ico: "thumb_down" });
    body.appendChild(forfeit);
    const keys = document.createElement("div");
    keys.className = "cl-keyhint";
    keys.innerHTML = `<span><span class="cl-key">Esc</span> resume</span><span><span class="cl-key">↑</span><span class="cl-key">↓</span> choose</span><span><span class="cl-key">Enter</span> select</span>`;
    body.appendChild(keys);
    this._shell("Paused", "The crowd waits", body);
    this.el.querySelector(".cl-card").style.width = "min(calc(var(--u)*38),92vw)";
  }

  hide() { this.show(SCREEN.NONE); }

  // -- screens -------------------------------------------------------------

  _title() {
    this.el.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "cl-title-wrap";
    wrap.innerHTML = `
      <div class="cl-title-plate">
        <div class="cl-logo cl-gilt">Colosseum</div>
        <div class="cl-logo-sub"><span>Sands of Glory</span></div>
      </div>
      <div class="cl-rule cl-title-rule">${icon("laurel")}</div>`;
    const menu = document.createElement("div");
    menu.className = "cl-title-menu";

    // (finish lane: a man who has been named is a career too - Begin would reset him and lose the name)
    const hasSave = this.inv.matchesPlayed > 0 || this.inv.gold !== 150 || (!!this.inv.name && this.inv.name !== "Unnamed");
    if (hasSave) {
      menu.appendChild(this._btn("Continue",
        `${this.inv.rank().name} · ${this.inv.wins}W ${this.inv.losses}L · ${this.inv.gold} aurei`,
        () => this.show(SCREEN.HUB), { accent: true, ico: "arch" }));
    }
    const nb = this._btn(hasSave ? "New Career" : "Begin",
      hasSave ? "Abandons the fighter you have now" : "Bought, named, and thrown onto the sand",
      () => {
        // Two presses, in the game's own language — no browser dialog.
        if (hasSave && !nb.dataset.armed) {
          nb.dataset.armed = "1";
          nb.querySelector(".cl-sub").textContent = "Press again: your gladiator is lost for good";
          nb.classList.add("cl-btn--accent");
          return;
        }
        this.inv.reset();
        this.inv.save();
        if (this.hooks.onNewCareer) this.hooks.onNewCareer();
        this.show(SCREEN.HUB);
      }, { accent: !hasSave, ico: hasSave ? "helmet" : "arch" });
    menu.appendChild(nb);
    menu.appendChild(this._btn("Settings", "Audio, graphics, camera, controls", () => this.show(SCREEN.SETTINGS), { ico: "wheel" }));
    menu.appendChild(this._btn("Credits", "Who made what", () => this.show(SCREEN.CREDITS), { ico: "laurel" }));
    wrap.appendChild(menu);
    const keys = document.createElement("div");
    keys.className = "cl-keyhint";
    keys.innerHTML = `<span><span class="cl-key">↑</span><span class="cl-key">↓</span> choose</span><span><span class="cl-key">Enter</span> select</span>`;
    wrap.appendChild(keys);
    this.el.appendChild(wrap);
    focusFirst(menu);
  }

  _hub() {
    const inv = this.inv;
    const rank = inv.rank();
    const mob = inv.mobility();
    const a = inv.attrs;
    const arm = inv.matchedArmatura ? inv.matchedArmatura() : null;
    const armId = arm ? arm.id : "murmillo";
    const bare = !(inv.equipped && inv.equipped.helmet === "galea");
    const body = document.createElement("div");

    const ATTR = [["strength", "Strength", "fist"], ["endurance", "Endurance", "stamina"], ["agility", "Agility", "wing"], ["skill", "Skill", "thrust"]];
    const attrRow = ([id, name, ic]) => {
      const p = a.progress(id);
      const cap = a.cap(rank.id);
      // one bronze cell per level up to this rank's ceiling, filled to the
      // level he has; the next cell shows his training toward it
      const lv = a.levels[id];
      return `<div class="cl-attr">${icon(ic)}<div><b>${name}</b>
        ${pips(lv, cap, lv >= cap ? 0 : p.frac, `${name} ${lv} of ${cap}`)}</div>
        <div style="text-align:right"><span class="cl-lv">${lv}</span><span class="cl-cap"> / ${cap}</span></div></div>`;
    };
    const tired = a.fatigue > 40;
    const named = !!inv.name && inv.name !== "Unnamed";
    body.innerHTML = `
      <div class="cl-hubtop">
        <div class="cl-medal" style="--bust:url('${playerBustUrl(!bare)}')"></div>
        <div style="min-width:0">
          <div class="cl-hubname cl-namebox">${emblem(armId)}<input class="cl-nameinput" type="text" maxlength="20" spellcheck="false" autocomplete="off"
            aria-label="Your gladiator's name" placeholder="Name your gladiator" value="${esc(named ? inv.name : "")}"><button type="button" class="cl-namebtn" title="The lanista suggests a name">${named ? "Rename" : "Suggest"}</button></div>
          <div class="cl-hubrank">${esc(rank.name)} <span>— ${esc(rank.title)}${arm ? ` · fights as a ${esc(arm.name)}` : ""}</span></div>
          <div class="cl-sub">${esc(rank.desc)}</div>
          <div class="cl-statline">
            <span>${icon("laurel")} ${inv.wins} won · ${inv.losses} lost</span>
            <span>${icon("skull")} ${inv.kills} killed</span>
            <span>${icon("weight")} ${mob.weight} kg</span>
            <span>${icon("wing")} ${mob.moveSpeed} m/s</span>
            <span style="color:${tired ? "#f08a6a" : "inherit"}">${icon("stamina")} fatigue ${Math.round(a.fatigue)}</span>
          </div>
        </div>
        <div class="cl-hubgold"><span class="cl-coin">${icon("coin")}${inv.gold}</span><small>AUREI</small></div>
      </div>
      <div class="cl-h2 cl-hide-short">Attributes</div>
      <div class="cl-attrs cl-hide-short">${ATTR.map(attrRow).join("")}</div>
      <div class="cl-h2">Where now</div>`;

    const dest = document.createElement("div");
    dest.className = "cl-dest";
    const nextMatch = this.ladder.find((m) => !inv.completed[m.id] && this._rankOk(m) &&
      (!m.requires || !!inv.completed[m.requires]));
    dest.appendChild(this._btn("Enter the Arena",
      nextMatch ? `Next: ${nextMatch.name}` : "No bouts remain at your rank", () => this.show(SCREEN.MATCHES),
      { accent: true, disabled: !nextMatch, ico: "arch" }));
    dest.appendChild(this._btn("Armoury", "Buy and equip arms and armour",
      () => { this.hide(); if (this.hooks.onArmoury) this.hooks.onArmoury(); }, { ico: "cuirass" }));
    dest.appendChild(this._btn("Blacksmith", "Repair and reinforce",
      () => { this.hide(); if (this.hooks.onBlacksmith) this.hooks.onBlacksmith(); }, { ico: "anvil" }));
    dest.appendChild(this._btn("Training Ground",
      `${a.slots} session${a.slots === 1 ? "" : "s"} before your next bout`,
      () => { this.hide(); if (this.hooks.onTraining) this.hooks.onTraining(); },
      { disabled: a.slots <= 0, ico: "palus" }));
    dest.appendChild(this._btn("Settings", "Audio, graphics, controls", () => this.show(SCREEN.SETTINGS), { ico: "wheel" }));
    dest.appendChild(this._btn("Abandon the Ludus", "Return to the title screen",
      () => this.show(SCREEN.TITLE), { ico: "exit" }));
    body.appendChild(dest);

    this._shell("The Ludus", "Between bouts", body, { wide: true });
    this._wireName(body);
  }

  /** (finish lane, 2026-12-07) THE NAME. Typed onto the board in the ludus, kept in the save's own
   *  `name` field (it was "Unnamed" for everyone: the title promised "Bought, named"). Saved on Enter,
   *  on leaving the field, and by the lanista's suggestion. */
  _wireName(body) {
    const inp = body.querySelector(".cl-nameinput"), btn = body.querySelector(".cl-namebtn");
    if (!inp || !btn) return;
    const commit = () => {
      const v = String(inp.value || "").replace(/\s+/g, " ").trim().slice(0, 20);
      const next = v || "Unnamed";
      if (next !== this.inv.name) { this.inv.name = next; this.inv.save(); }
      btn.textContent = v ? "Rename" : "Suggest";
    };
    inp.addEventListener("keydown", (e) => {
      if (e.code === "Enter" || e.code === "NumpadEnter") { e.preventDefault(); e.stopPropagation(); commit(); inp.blur(); }
      else if (e.code === "Escape") { e.stopPropagation(); inp.value = this.inv.name !== "Unnamed" ? this.inv.name : ""; inp.blur(); }
    });
    inp.addEventListener("blur", commit);
    btn.addEventListener("click", () => {
      if (inp.value.trim() && btn.textContent === "Rename") { inp.focus(); inp.select(); return; }
      this._nameIx = ((this._nameIx ?? Math.floor(Math.random() * NAME_POOL.length)) + 1) % NAME_POOL.length;
      inp.value = NAME_POOL[this._nameIx];
      commit();
      this._sound("confirm", 0.4);
    });
  }

  _rankOk(m) {
    return RANK_ORDER.indexOf(m.rank) <= RANK_ORDER.indexOf(this.inv.rank().id);
  }

  /** The emblem for a bout: his armatura, the beast's paw, or crossed swords for a crowd. */
  _boutEmblem(m) {
    if (m.champion) {
      const c = CHAMPIONS.find((x) => x.id === m.champion);
      if (c && c.armatura) return emblem(c.armatura);
    }
    if (m.beasts && m.beasts.length) return icon("paw");
    if (m.type === "joust") return emblem("eques");
    const opp = m.opponents || [];
    if (opp.length === 1) return emblem(opp[0].armatura);
    return icon("swords");
  }

  _matches() {
    const body = document.createElement("div");
    const inv = this.inv;
    // Rank headers in rank order (the ladder lists a few bouts out of order).
    const byRank = new Map(RANK_ORDER.map((r) => [r, []]));
    for (const m of this.ladder) (byRank.get(m.rank) || byRank.set(m.rank, []).get(m.rank)).push(m);
    for (const [rid, list] of byRank) {
      if (!list.length) continue;
      const R = RANKS.find((x) => x.id === rid) || { name: rid, title: "" };
      const reached = RANK_ORDER.indexOf(rid) <= RANK_ORDER.indexOf(inv.rank().id);
      const h = document.createElement("div");
      h.className = "cl-rank";
      h.innerHTML = `${icon(reached ? "laurel" : "lock")}<b>${esc(R.name.toUpperCase())}</b><span>${esc(R.title)}${reached ? "" : ` — ${R.minWins} wins`}</span>`;
      body.appendChild(h);
      const grid = document.createElement("div");
      grid.className = "cl-bouts";
      for (const m of list) {
        // `requires` gates on BEATING a specific card (The Pit needs l3 won),
        // on top of the rank gate.
        const unlocked = this._rankOk(m) && (!m.requires || !!inv.completed[m.requires]);
        const done = !!inv.completed[m.id];
        // Your history with this card — a rival remembered is a rival.
        const rec = inv.records && inv.records[m.id];
        let recTxt = rec && (rec.w + rec.l) > 0 ? `you ${rec.w}–${rec.l}` : "";
        if (m.endless && inv.pitBest > 0) recTxt = `deepest: wave ${inv.pitBest}`;
        // A bare "locked" tells the player nothing. Name the gate.
        let lockTxt = "";
        if (!unlocked) {
          lockTxt = !this._rankOk(m)
            ? `reach ${m.rank.charAt(0).toUpperCase() + m.rank.slice(1)}`
            : `win ${(this.ladder.find((x) => x.id === m.requires) || {}).name || m.requires}`;
        }
        const b = document.createElement("button");
        b.type = "button";
        b.className = `cl-btn cl-bout ${unlocked && !done ? "" : ""}${!unlocked ? "is-off" : ""}`;
        if (!unlocked) b.disabled = true;
        b.innerHTML = `<span class="cl-roundel">${this._boutEmblem(m)}</span>
          <span class="cl-btxt"><span class="cl-lab">${esc(m.name)}</span>
            <span class="cl-meta"><span>${esc(TYPE_LABEL[m.type] || m.type)}</span><span class="cl-coin ${unlocked ? "" : "is-poor"}">${icon("coin")}${m.purse}</span>${recTxt ? `<span>${esc(recTxt)}</span>` : ""}${lockTxt ? `<span class="cl-why">${esc(lockTxt)}</span>` : ""}</span>
          </span>
          <span class="cl-state" title="${done ? "already won" : !unlocked ? "locked" : ""}">${done ? icon("laurel") : !unlocked ? icon("lock") : ""}</span>`;
        if (unlocked) {
          b.onmouseenter = () => this._sound("click", 0.25);
          b.onclick = () => { this._sound("confirm", 0.5); this.hide(); if (this.hooks.onStartMatch) this.hooks.onStartMatch(m.id); };
        }
        grid.appendChild(b);
      }
      body.appendChild(grid);
    }
    this._shell("The Card", "Choose your bout", body, { back: () => this.show(SCREEN.HUB), wide: true });
    // land on the next bout to fight, not the first of the ladder
    requestAnimationFrame(() => {
      const next = [...this.el.querySelectorAll(".cl-bout:not([disabled])")].find((b) => !b.querySelector(".cl-state .cl-ico"));
      if (next) { next.focus({ preventScroll: true }); next.scrollIntoView({ block: "nearest" }); }
    });
  }

  _settings() {
    const body = document.createElement("div");
    const vols = this.audio ? this.audio.volumes : { master: 0.8, music: 0.5, sfx: 0.9, crowd: 0.7, voice: 0.85 };
    const inp = this.hooks.getInput ? this.hooks.getInput() : null;
    const grid = document.createElement("div");
    grid.className = "cl-set";
    const colA = document.createElement("div"), colB = document.createElement("div");
    grid.appendChild(colA); grid.appendChild(colB);
    body.appendChild(grid);

    const range = (label, { min, max, step = 1, value, fmt, onInput, onChange, aria }) => {
      const row = document.createElement("div");
      row.className = "cl-field";
      row.innerHTML = `<label>${esc(label)}</label>`;
      const s = document.createElement("input");
      s.type = "range"; s.min = String(min); s.max = String(max); s.step = String(step); s.value = String(value);
      s.className = "cl-range";
      s.setAttribute("aria-label", aria || label);
      const v = document.createElement("span");
      v.className = "val";
      const paint = () => { s.style.setProperty("--p", `${((s.value - min) / (max - min)) * 100}%`); v.textContent = fmt(+s.value); };
      paint();
      s.oninput = () => { paint(); onInput(+s.value); };
      if (onChange) s.onchange = () => onChange(+s.value);
      row.appendChild(s); row.appendChild(v);
      return row;
    };
    const seg = (label, opts, cur, onPick, prefix = "") => {
      const row = document.createElement("div");
      row.className = "cl-field";
      row.innerHTML = `<span class="lab">${esc(label)}</span>`;
      const g = document.createElement("div");
      g.className = "cl-seg";
      for (const [val, txt] of opts) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = val === cur ? "is-on" : "";
        b.innerHTML = `${prefix ? `<span class="cl-vh">${esc(prefix)} </span>` : ""}${esc(txt)}`;
        b.onclick = () => { this._sound("click", 0.4); onPick(val); };
        g.appendChild(b);
      }
      row.appendChild(g);
      return row;
    };
    const toggle = (label, on, stateTxt, desc, onFlip) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `cl-toggle ${on ? "is-on" : ""}`;
      b.innerHTML = `<span class="lab">${esc(label)}</span><span class="sw"><i></i></span><span class="st">${esc(stateTxt)}</span><span class="ds">${esc(desc)}</span>`;
      b.onclick = () => { this._sound("click", 0.4); onFlip(); };
      return b;
    };
    const head = (col, txt, ic) => { const h = document.createElement("div"); h.className = "cl-h2"; h.innerHTML = `${icon(ic)}${esc(txt)}`; col.appendChild(h); };
    const note = (col, txt) => { const n = document.createElement("div"); n.className = "cl-note"; n.textContent = txt; col.appendChild(n); };

    // AUDIO
    head(colA, "Audio", "horn");
    for (const [bus, label] of [["master", "Master"], ["music", "Music"], ["sfx", "Effects"], ["crowd", "The Crowd"], ["voice", "Voices"]]) {
      colA.appendChild(range(label, {
        min: 0, max: 100, value: Math.round(vols[bus] * 100), fmt: (x) => `${x}%`,
        onInput: (x) => {
          if (this.audio) this.audio.setVolume(bus, x / 100);
          this.inv.settings.volumes = this.audio ? { ...this.audio.volumes } : undefined;
          this.inv.save();
        },
        // A slider you cannot hear is useless — preview on release.
        onChange: () => { if (this.audio) this.audio.play(bus === "crowd" ? "confirm" : "click", { gain: 0.6 }); },
      }));
    }
    // GRAPHICS
    head(colA, "Graphics", "arch");
    const current = (() => { try { return JSON.parse(localStorage.getItem("colosseum_quality") || '"high"'); } catch (e) { return "high"; } })();
    colA.appendChild(seg("Quality", [["low", "Low"], ["medium", "Medium"], ["high", "High"], ["ultra", "Ultra"]], current, (lvl) => {
      try { localStorage.setItem("colosseum_quality", JSON.stringify(lvl)); } catch (e) { /* private mode */ }
      if (this.hooks.onQuality) this.hooks.onQuality(lvl);
      this.show(SCREEN.SETTINGS);
    }));
    note(colA, "Crowd density and shadows change with quality. Takes effect on the next bout.");

    // (v72 fixer) The Fight comes first in this column, so "Dramatic moments" shows without scrolling (critic).
    // THE FIGHT — difficulty (ship pass 2026-12-01). Stored in the save's
    // settings (an addition) and read by the next bout. THE DEFAULT IS TIRO
    // (new fight): a save with no stored choice — new, or an old one — plays
    // the forgiving fight; the stored values stay "easy" / "normal".
    head(colB, "The Fight", "swords");
    const diff = this.inv.difficulty ? this.inv.difficulty() : (this.inv.settings && this.inv.settings.difficulty === "normal" ? "normal" : "easy");
    colB.appendChild(seg("Difficulty", [["easy", "Tiro — forgiving"], ["normal", "Gladiator — harder"]], diff, (val) => {
      this.inv.settings.difficulty = val;
      this.inv.save();
      this.show(SCREEN.SETTINGS);
    }, "Difficulty"));
    note(colB, diff === "easy"
      ? "Tiro (the default): your foes are slower to strike, hit softer and fall sooner. Takes effect on the next bout."
      : "Gladiator: the fight as the lanista made it — harder. Takes effect on the next bout.");
    // BLOW MARKERS (new fight): the fan on the sand under a hostile blow,
    // filling as it comes. Stored in the save's settings (absent = on).
    const marks = this.inv.blowMarkers ? this.inv.blowMarkers() : true;
    // (v72 fixer) Blow markers and Dramatic moments side by side, one note under both: on a phone (844x390) the
    // Dramatic moments row fell below the panel's fold (critic)
    const pair = document.createElement("div");
    pair.className = "cl-pair";
    pair.style.cssText = "display:grid;grid-template-columns:1fr 1fr;column-gap:calc(var(--u)*1.2);align-items:end";
    colB.appendChild(pair);
    pair.appendChild(seg("Blow markers", [["on", "On"], ["off", "Off"]], marks ? "on" : "off", (val) => {
      this.inv.settings.markers = val === "on";
      this.inv.save();
      this.show(SCREEN.SETTINGS);
    }, "Blow markers"));
    // DRAMATIC MOMENTS (v72): the brief slow-down and tag of a close call, a perfect parry, a riposte. Stored
    // in the save's settings as an ADDITION (settings.drama; absent = on). The crowd still reacts when off.
    const drama = this.inv.dramaticMoments ? this.inv.dramaticMoments() : true;
    pair.appendChild(seg("Dramatic moments", [["on", "On"], ["off", "Off"]], drama ? "on" : "off", (val) => {
      this.inv.settings.drama = val === "on";
      this.inv.save();
      this.show(SCREEN.SETTINGS);
    }, "Dramatic moments"));
    note(colB, "Blow markers: the fan on the sand under his blow, filling as it comes - tap guard when it is almost full to parry. Dramatic moments: a close call, a perfect parry or a riposte gets a brief slow-down and a word on screen; the crowd reacts either way.");
    // CAMERA (W03). Keys: colosseum_cam_sens, colosseum_cam_invert_y,
    // colosseum_cam_assist. Input owns the values and persists them.
    if (inp && inp.setCamSens) {
      head(colB, "Camera", "reticle");
      colB.appendChild(range("Mouse look", {
        min: 30, max: 300, step: 5, value: Math.round(inp.camSens * 100), fmt: (x) => `${(x / 100).toFixed(2)}×`,
        aria: "Mouse look sensitivity", onInput: (x) => inp.setCamSens(x / 100),
      }));
      colB.appendChild(toggle("Look up/down", !!inp.camInvertY, inp.camInvertY ? "Inverted" : "Normal",
        "which way the mouse tilts the camera", () => { inp.setCamInvertY(!inp.camInvertY); this.show(SCREEN.SETTINGS); }));
      // Assist: eases your opponent back into frame once the mouse has been
      // still a moment. It never moves the camera while you are looking.
      colB.appendChild(seg("Assist", [["off", "Off"], ["normal", "Normal"], ["strong", "Strong"]], inp.camAssist,
        (lvl) => { inp.setCamAssist(lvl); this.show(SCREEN.SETTINGS); }, "Assist"));
      note(colB, "Assist turns the camera toward your opponent when the mouse is still. It never moves while you look.");
    }
    // MOVEMENT — strafe handedness, a genuine preference.
    head(colB, "Movement", "wing");
    colB.appendChild(toggle("Strafe", !!(inp && inp.invertStrafe), inp && inp.invertStrafe ? "Inverted" : "Normal",
      inp && inp.invertStrafe ? "A carries you right, D left" : "A carries you left, D right",
      () => { if (inp && inp.setInvertStrafe) inp.setInvertStrafe(!inp.invertStrafe); this.show(SCREEN.SETTINGS); }));

    // CONTROLS — generated from the live bindings, so the page cannot drift
    // from what the game does again.
    const NAMES = {
      Mouse0: "LMB", Mouse1: "Wheel", Mouse2: "RMB", MouseCharge: null,
      ShiftLeft: "Shift", ShiftRight: null, Space: "Space", Escape: "Esc", Tab: "Tab",
      ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
    };
    const keyName = (code) => (code in NAMES ? NAMES[code] : String(code).replace(/^Key/, "").replace(/^Digit/, ""));
    const B = (inp && inp.binds) || {};
    const caps = (action) => (B[action] || []).map(keyName).filter(Boolean).map((k) => `<span class="cl-key">${esc(k)}</span>`).join("") || "—";
    const move = [B.forward, B.left, B.back, B.right].map((a) => keyName((a || [])[0])).filter(Boolean);
    const row = (k, what) => `<div>${k}</div><div>${what}</div>`;
    head(body, "Controls", "key");
    const c = document.createElement("div");
    c.className = "cl-ctl";
    c.innerHTML =
      row((move.length ? move : ["W", "A", "S", "D"]).map((k) => `<span class="cl-key">${esc(k)}</span>`).join(""), "move, relative to the camera") +
      row(`<span class="cl-key">${icon("mouse")}</span>`, "look around — click the arena to capture the mouse; Esc frees it and pauses") +
      row(caps("attack"), "attack — a cut on the press; press again as it ends for the next cut of the chain (up to three). Push toward him as you strike to THRUST") +
      row(`hold ${caps("attack")} · ${caps("heavy")}`, "heavy — hold the attack, or press the heavy key: a slow, big overhead that breaks guards") +
      row(caps("kick"), "kick — knocks a raised guard open (a shield man bashes); it cannot be parried — answer it with a blow or a roll") +
      row(`hold ${caps("block")}`, "guard — covers your front. Tapped when the fan of his blow is almost full it is a PARRY; strike at once for the riposte") +
      row(caps("dodge"), "roll (with a direction: side / back / in) — roll clear as a thrust or a heavy comes; you cannot act until you are up") +
      row(caps("net"), "cast the net (trident only)") +
      row(caps("target"), "switch target when several foes are on the sand") +
      row(`${caps("pause")} ${caps("armoury")}`, "pause · armoury (between bouts)") +
      row("", `<i>Your fighter always faces the man he is locked on to. Gamepad: left stick move, right stick look, X attack (hold for the heavy), Y heavy, RB kick, B roll, LT guard, R3 switch target. Touch: the left half is the stick; on the right, ATTACK (hold for the heavy), GUARD, ROLL and KICK, and a drag anywhere else turns the camera.</i>`);
    body.appendChild(c);

    this._shell("Settings", "Preferences", body, {
      wide: true,
      // Back goes where you actually came from — mid-bout pause, title, or hub.
      back: () => this.show(
        this.screenBefore === SCREEN.PAUSE ? SCREEN.PAUSE :
        this.screenBefore === SCREEN.TITLE ? SCREEN.TITLE : SCREEN.HUB),
    });
  }

  _results() {
    const r = this.lastResult || {};
    const kind = r.playerWon ? "win" : r.spared ? "mis" : "def";
    const word = r.playerWon ? "VICTORIA" : (r.spared ? "MISSIO" : "DEFEAT");
    const line = r.playerWon ? "The mob is yours." : (r.spared ? "The editor turns his hand. You live." : "The sand takes you.");
    const wreath = kind === "def" ? "laurel_broken" : "laurel";
    this.el.innerHTML = "";
    const wrap = document.createElement("div");
    wrap.className = "cl-res";
    const card = document.createElement("div");
    card.className = "cl-panel cl-card";
    const purse = r.purse || 0;
    card.innerHTML = `
      <div class="cl-verdict ${kind === "def" ? "is-def" : kind === "mis" ? "is-mis" : ""}">
        <div class="cl-kicker">${esc(r.matchName || "The Bout")}</div>
        <div class="cl-crest"><svg class="cl-ico cl-wreath"><use href="#cli-${wreath}"/></svg>${kind === "mis" ? `<svg class="cl-ico cl-thumb"><use href="#cli-thumb_side"/></svg>` : ""}</div>
        <div class="cl-word ${kind === "def" ? "is-def" : kind === "mis" ? "is-mis" : "cl-gilt"}">${word}</div>
        <div class="cl-sub">${esc(line)}</div>
        ${r.easierNext ? `<div class="cl-sub cl-mercy">${icon("laurel")}<span>${esc(r.easierNext)}</span></div>` : ""}
        ${r.crowdGift > 0 ? `<div class="cl-sub cl-mercy">${icon("coin")}<span>${esc(crowdGiftLine(r.crowdGift, r.crowdMood))}</span></div>` : ""}
      </div>
      <div class="cl-stats">
        <div class="cl-tile cl-tile--purse">${icon("coin")}<div><div class="k">Purse</div><div class="v" id="cl-purse">0</div></div></div>
        <div class="cl-tile">${icon("skull")}<div><div class="k">Kills</div><div class="v">${r.kills || 0}</div></div></div>
        <div class="cl-tile">${icon("hourglass")}<div><div class="k">Time</div><div class="v">${fmtTime(r.fightTime || r.duration || 0)}</div></div></div>
        <div class="cl-tile">${icon(r.flawless ? "laurel" : "health")}<div><div class="k">${r.flawless ? "Flawless" : "Wounded"}</div><div class="v">${r.flawless ? "untouched" : "blooded"}</div></div></div>
        <div class="cl-tile">${icon("coin")}<div><div class="k">Purse total</div><div class="v">${r.gold || 0}</div></div></div>
      </div>
      ${r.rankUp ? `<div class="cl-seal"><div class="wax">${icon("crown")}</div><div><small>YOU ARE RAISED TO</small><b>${esc(r.rankUp.toUpperCase())}</b></div></div>` : ""}`;
    const btns = document.createElement("div");
    btns.className = "cl-row";
    // Defeat begs a rematch; making the player climb through the hub to retry
    // the bout they just lost is pure friction.
    if (this.hooks.onRetry) btns.appendChild(this._btn("Fight It Again", "Same card, fresh sand", () => this.hooks.onRetry(), { ico: "swords" }));
    btns.appendChild(this._btn("Return to the Ludus", "", () => this.show(SCREEN.HUB), { accent: true, ico: "arch" }));
    card.appendChild(btns);
    wrap.appendChild(card);
    this.el.appendChild(wrap);
    focusFirst(card);
    // the purse counts up over 0.8 s
    const el = card.querySelector("#cl-purse");
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / 800);
      el.textContent = String(Math.round(purse * (1 - Math.pow(1 - k, 3))));
      if (k < 1 && this.screen === SCREEN.RESULTS) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  _credits() {
    const body = document.createElement("div");
    body.className = "cl-prose";
    body.innerHTML = `
      <p><b>Built on the real dimensions of the Flavian Amphitheatre</b> — 87 × 55 m of sand inside four tiers of stone.</p>
      <div class="cl-h2">History</div>
      <p>Armaturae, canonical pairings and the rules of the munus follow the scholarship, not the
      films. Surrender is <i>ad digitum</i> — a raised finger. Most bouts ended in <i>missio</i>.</p>
      <div class="cl-h2">Audio</div>
      <p>Music from the owner's own compositions. The cornu and the crowd are synthesised in
      WebAudio — no library holds a Roman war horn.</p>
      <div class="cl-h2">Assets</div>
      <p>Animals — <b>Sketchfab, CC&nbsp;Attribution&nbsp;4.0</b>. Attribution is a
      licence condition, so the authors of the models that actually ship in this build are named here
      rather than in a file you cannot open:</p>
      <ul>
        <li><i>Tiger</i> — Blender Artist (<b>moizmuhammad373</b>): the tiger, and the
        lion made from it (coat repainted, mane and tail tuft modelled in-house)</li>
        <li><i>Panther &mdash; blue, animated</i> — <b>nolanfa</b>: repainted in-house
        as the leopard</li>
      </ul>
      <p style="font-size:max(11px,calc(var(--u)*1))">Licence: creativecommons.org/licenses/by/4.0/</p>
      <p>The warhorse and the aurochs: Quaternius' animated animal pack, CC0, with coats, horns and the
      Roman tack made in-house. Fighters: bodies and helmets generated in-house, rigged with Adobe
      Mixamo and animated with Mixamo motion plus clips authored in-house; their weapons, shields and the net modelled in-house in Blender. Surfaces: PBR material sets
      generated in-house. Impacts and UI one-shots: Kenney, CC0. Engine: three.js r172, MIT.</p>
      <p>Interface: bronze, leather, cloth and marble painted in code; portraits, item icons and type
      emblems rendered from the game's own models.</p>
      <div class="cl-h2">Type</div>
      <ul>
        <li><b>Cinzel</b> — Copyright 2020 The Cinzel Project Authors, SIL Open Font License 1.1</li>
        <li><b>EB Garamond</b> — Copyright 2017 The EB Garamond Project Authors, SIL Open Font License 1.1</li>
      </ul>`;
    this._shell("Credits", "Colosseum: Sands of Glory", body, { back: () => this.show(SCREEN.TITLE) });
  }

  /** Show the results screen for a finished bout. */
  showResult(result, matchName) {
    this.lastResult = { ...result, matchName };
    this.show(SCREEN.RESULTS);
  }

  dispose() { this.el.remove(); }
}

/**
 * (v72 fixer) The result card's line for the crowd's gift (crowd_mood.js gift()), worded by how much the stands
 * enjoyed the bout (its average mood) - "loved it" only for a fight they really loved - and one aureus is an
 * aureus (critic: "+1 aurei" and "loved it" for a 1-coin gift).
 */
function crowdGiftLine(n, mood) {
  const coins = `+${n} ${n === 1 ? "aureus" : "aurei"}`;
  const m = typeof mood === "number" ? mood : 0.6;
  if (m >= 0.75) return `The crowd loved it: ${coins} in the purse`;
  if (m >= 0.62) return `The crowd enjoyed it: ${coins} in the purse`;
  return `${n === 1 ? "A coin" : "A few coins"} from the stands: ${coins}`;
}

function fmtTime(s) {
  s = Math.max(0, Math.round(s));
  return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}` : `${s}s`;
}
