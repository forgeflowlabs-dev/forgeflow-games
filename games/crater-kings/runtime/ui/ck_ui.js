/**
 * Crater Kings — UI layer (`runtime/ui/ck_ui.js`), 2026-12 redesign.
 *
 * Visual identity: scorched canyon ink, molten orange, brass and steel; condensed display type; one inline SVG
 * icon set (crisp at any DPR). Every screen is plain DOM over the live 3D scene; the colour / type / spacing
 * system lives in CSS variables in `styles.css`.
 *
 * Public API used by main.js is unchanged (showMainMenu, showArmory, showCampaign, showRoomLobby, renderMatchHUD,
 * updateClockOnly, updateDraftControlsInPlace, updateWorldTags, spawnFloatingText, spawnMedal, pushFeed,
 * showPauseMenu, showSettings, showHowToPlay, showMatchEnd, showNoticeToast, flashHazard, showInviteJoinPrompt …).
 *
 * New hooks (2026-12):
 *  - showPlaySetup(cfg, profile, tab)   mode select & match setup screen ("solo" | "friends" | "local")
 *  - showPressureBanner(info)           big escalating "The canyon is closing in" banner (info = sim pressure info)
 *  - setPressureState(info | null)      persistent storm meter on the HUD; renderMatchHUD also reads
 *                                       `simState.pressure` automatically and fires the banner when the storm
 *                                       phase / stage changes.
 *  - CraterUI.resultHeadline(result, perspective)  VICTORY / DEFEAT / DRAW + kicker ("LAST ONE STANDING",
 *                                       "MUTUAL DESTRUCTION", "TORN APART BY THE STORM" …); honours optional
 *                                       `result.headline`, `result.kicker` and `result.endReason`.
 */
import { FALL, PRESSURE } from "../sim/hazards.js";

const STORM_STAGES = (PRESSURE && PRESSURE.stagePct && PRESSURE.stagePct.length) || 6;
/** 1..6 visual severity for a storm stage (stage count comes from the rules module). */
function stormSeverity(stage) {
  return stage > 0 ? Math.max(1, Math.min(6, Math.ceil((stage * 6) / STORM_STAGES))) : 0;
}
import { ECONOMY } from "../sim/economy.js";
import { WEAPONS, WEAPON_ORDER } from "../data/weapons.js";
import { ARENAS, ARENA_ORDER } from "../data/arenas.js";
import { MODES, TEAM_META, modesForCount } from "../data/modes.js";
import { MAX_FUEL_MOVE, formatAimReadout } from "../sim/match_sim.js";
import {
  UPGRADE_TRACKS,
  HULL_SKINS,
  TANK_CLASSES,
  COMMANDER_PERKS,
  MUTATOR_CONTRACTS,
  CAMPAIGN_MISSIONS,
} from "../sim/progression.js";

const SETTINGS_KEY = "crater_kings_settings_v4"; // read-only here (comfort flags); main.js owns writes

// ── Icon set (24×24, currentColor) ─────────────────────────────────────────────
const ICON_PATHS = {
  play: `<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>`,
  bolt: `<path d="M13 2 4.5 13.5H11L10 22l8.5-11.5H12z" fill="currentColor"/>`,
  flag: `<path d="M5 21V4" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6 4.5h11.5l-2.6 4 2.6 4H6z" fill="currentColor"/>`,
  garage: `<path d="M3 10.5 12 4l9 6.5V20H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M7 20v-6h10v6M7 16.5h10" stroke="currentColor" stroke-width="1.8"/>`,
  friends: `<circle cx="9" cy="8" r="3.4" fill="currentColor"/><path d="M2.5 20c.4-4 3-6.2 6.5-6.2s6.1 2.2 6.5 6.2z" fill="currentColor"/><circle cx="17" cy="9" r="2.6" fill="currentColor" opacity=".75"/><path d="M15.6 13.4c3.4-.4 5.5 1.7 5.9 5.6h-4.4c-.2-2.3-.6-4-1.5-5.6z" fill="currentColor" opacity=".75"/>`,
  target: `<circle cx="12" cy="12" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="4.6" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="1.6" fill="currentColor"/>`,
  swap: `<path d="M4 8h13l-3.5-3.5M20 16H7l3.5 3.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>`,
  gear: `<path d="M12 8.6a3.4 3.4 0 1 0 0 6.8 3.4 3.4 0 0 0 0-6.8z" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2.8v2.6M12 18.6v2.6M21.2 12h-2.6M5.4 12H2.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8M18.5 18.5l-1.8-1.8M7.3 7.3 5.5 5.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  help: `<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.3 9.4a2.8 2.8 0 1 1 3.9 2.6c-.8.4-1.2 1-1.2 1.9v.4" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/><circle cx="12" cy="17.2" r="1.3" fill="currentColor"/>`,
  back: `<path d="M14.5 5 7.5 12l7 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>`,
  pause: `<rect x="6" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/><rect x="14" y="4.5" width="4" height="15" rx="1.2" fill="currentColor"/>`,
  wind: `<path d="M3 9h11a3 3 0 1 0-3-3M3 15h15a3 3 0 1 1-3 3M3 12h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  map: `<path d="M3 6.5 8.5 4l7 2.5L21 4v13.5L15.5 20l-7-2.5L3 20z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M8.5 4v13.5M15.5 6.5V20" stroke="currentColor" stroke-width="1.8"/>`,
  camera: `<path d="M3 8.5h3.5L8.5 6h7l2 2.5H21V19H3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><circle cx="12" cy="13.2" r="3.3" fill="none" stroke="currentColor" stroke-width="2"/>`,
  scope: `<circle cx="12" cy="12" r="7.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  mouse: `<rect x="6.5" y="3" width="11" height="18" rx="5.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 6.5v3.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  ping: `<path d="M12 21.5s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" fill="currentColor"/><circle cx="12" cy="10.3" r="2.4" fill="#1a110b"/>`,
  wrench: `<path d="M14.7 3.4a5 5 0 0 0-5.3 6.8L3.5 16.1a1.9 1.9 0 0 0 2.7 2.7l5.9-5.9a5 5 0 0 0 6.8-5.3l-3 3-2.6-.6-.6-2.6z" fill="currentColor"/>`,
  shield: `<path d="M12 2.5 4.5 5.4v6c0 4.8 3.2 8.6 7.5 10.1 4.3-1.5 7.5-5.3 7.5-10.1v-6z" fill="currentColor"/>`,
  coin: `<circle cx="12" cy="12" r="9" fill="currentColor"/><circle cx="12" cy="12" r="6.2" fill="none" stroke="#5a3a0e" stroke-width="1.6" opacity=".55"/><path d="M12 8.2v7.6M9.8 10h3.4a1.6 1.6 0 0 1 0 3.2h-2.4a1.6 1.6 0 0 0 0 3.2h3.4" fill="none" stroke="#5a3a0e" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>`,
  trophy: `<path d="M7 3.5h10v5a5 5 0 0 1-10 0z" fill="currentColor"/><path d="M7 5H3.5c0 3 1.6 4.8 4 5M17 5h3.5c0 3-1.6 4.8-4 5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M10.5 13.5h3v3.5h2.5v3h-8v-3h2.5z" fill="currentColor"/>`,
  skull: `<path d="M12 3a8 8 0 0 0-8 8c0 2.6 1.2 4.2 2.8 5.3V20h10.4v-3.7C18.8 15.2 20 13.6 20 11a8 8 0 0 0-8-8z" fill="currentColor"/><circle cx="8.8" cy="11.4" r="2" fill="#1a110b"/><circle cx="15.2" cy="11.4" r="2" fill="#1a110b"/><path d="M10.5 20v-2.2M13.5 20v-2.2" stroke="#1a110b" stroke-width="1.4"/>`,
  star: `<path d="m12 2.8 2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4-4.7-4.4 6.4-.8z" fill="currentColor"/>`,
  lock: `<rect x="5" y="10.5" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" fill="none" stroke="currentColor" stroke-width="2.2"/>`,
  copy: `<rect x="8" y="8" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5.5 15.5H4V4h11.5v1.5" fill="none" stroke="currentColor" stroke-width="2"/>`,
  link: `<path d="M10 14a4 4 0 0 0 5.7 0l3.2-3.2a4 4 0 0 0-5.7-5.7l-1.1 1.1M14 10a4 4 0 0 0-5.7 0l-3.2 3.2a4 4 0 0 0 5.7 5.7l1.1-1.1" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>`,
  userplus: `<circle cx="9.5" cy="8" r="3.6" fill="currentColor"/><path d="M2.5 20.5c.4-4.2 3.2-6.6 7-6.6s6.6 2.4 7 6.6z" fill="currentColor"/><path d="M19 7.5v6M16 10.5h6" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  close: `<path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/>`,
  undo: `<path d="M8 8H4V4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path d="M4.5 8A8 8 0 1 1 4 13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>`,
  fire: `<path d="M12.5 2.5c.6 3.4 4.8 5.6 4.8 10.6a5.3 5.3 0 0 1-10.6 0c0-2.4 1.1-4 2.6-5.4.1 1.8.9 2.9 2.1 3.4-.6-3.6.2-6.3 1.1-8.6z" fill="currentColor"/>`,
  crown: `<path d="M3 8.5 7.5 12 12 5l4.5 7L21 8.5 19.2 18H4.8z" fill="currentColor"/><rect x="4.8" y="19" width="14.4" height="2" rx=".8" fill="currentColor"/>`,
  check: `<path d="m4.5 12.5 4.7 4.7L19.5 7" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/>`,
  storm: `<path d="M4 9.5a5 5 0 0 1 9.6-2 4 4 0 1 1 1.9 7.5H6.5A3.5 3.5 0 0 1 4 9.5z" fill="currentColor"/><path d="m11.5 16-2 4h3l-1.5 3.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>`,
  move: `<path d="M12 3v18M3 12h18M12 3 9.5 5.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>`,
  // weapons
  w_standard: `<path d="M3 9.2h10.5l6.5 2.8-6.5 2.8H3z" fill="currentColor"/><path d="M6 9.2v5.6" stroke="#1a110b" stroke-width="1.3" opacity=".6"/>`,
  w_cluster: `<circle cx="6" cy="12" r="3" fill="currentColor"/><circle cx="13.5" cy="7" r="2.6" fill="currentColor"/><circle cx="13.5" cy="17" r="2.6" fill="currentColor"/><circle cx="19.5" cy="12" r="2.4" fill="currentColor"/>`,
  w_buster: `<path d="M2.5 8.5h11l5 3.5-5 3.5h-11z" fill="currentColor"/><path d="M18.5 12h3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M6 8.5v7M9.5 8.5v7" stroke="#1a110b" stroke-width="1.2" opacity=".55"/>`,
  w_napalm: `<path d="M12 2.5c3.3 4.3 6.5 7.7 6.5 11.5a6.5 6.5 0 0 1-13 0c0-3.8 3.2-7.2 6.5-11.5z" fill="currentColor"/><path d="M12 11c1.5 2 2.8 3 2.8 4.6a2.8 2.8 0 0 1-5.6 0c0-1.6 1.3-2.6 2.8-4.6z" fill="#1a110b" opacity=".35"/>`,
  w_railgun: `<path d="M2.5 12h15" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/><path d="m14.5 7 6.5 5-6.5 5" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M5 8.5v7M8.5 8.5v7" stroke="currentColor" stroke-width="1.6" opacity=".6"/>`,
};

function ic(name, cls = "") {
  const body = ICON_PATHS[name] || ICON_PATHS.target;
  return `<svg class="ck-ic ${cls}" viewBox="0 0 24 24" aria-hidden="true" focusable="false">${body}</svg>`;
}

const WEAPON_TONE = { standard: "#ffd27a", cluster: "#ffad5a", buster: "#ff6b5a", napalm: "#ff8a2a", railgun: "#7fd6ff" };
function weaponIcon(wid) {
  const key = `w_${wid}`;
  return `<span class="ck-wep-ic" style="color:${WEAPON_TONE[wid] || "#ffd27a"}">${ic(ICON_PATHS[key] ? key : "w_standard")}</span>`;
}

/** Original Crater Kings wordmark: crown over a molten crater, stacked CRATER / KINGS lettering (SVG, scales crisply). */
function wordmarkSvg(cls = "") {
  return `<svg class="ck-wordmark ${cls}" viewBox="0 0 560 150" role="img" aria-label="Crater Kings">
  <defs>
    <linearGradient id="ckWmBrass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#fff3d6"/><stop offset=".42" stop-color="#f2c46b"/><stop offset=".62" stop-color="#c8862d"/><stop offset="1" stop-color="#8a4f16"/>
    </linearGradient>
    <linearGradient id="ckWmSteel" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#f4f1ec"/><stop offset=".55" stop-color="#bfc3c8"/><stop offset="1" stop-color="#7d838c"/>
    </linearGradient>
    <radialGradient id="ckWmMolten" cx=".5" cy=".35" r=".65">
      <stop offset="0" stop-color="#fff4c2"/><stop offset=".35" stop-color="#ffb03a"/><stop offset=".75" stop-color="#ff5a12"/><stop offset="1" stop-color="#9c1f05"/>
    </radialGradient>
  </defs>
  <g transform="translate(6 8)">
    <path d="M8 96c10-18 32-28 62-28s52 10 62 28c-10 16-34 26-62 26S18 112 8 96z" fill="#2a1a12" stroke="url(#ckWmBrass)" stroke-width="5"/>
    <ellipse cx="70" cy="96" rx="40" ry="13" fill="url(#ckWmMolten)"/>
    <path d="M22 64 34 18l22 26L70 6l14 38 22-26 12 46z" fill="url(#ckWmBrass)" stroke="#3b2210" stroke-width="3" stroke-linejoin="round"/>
    <path d="M28 64h84" stroke="#3b2210" stroke-width="3"/>
    <circle cx="70" cy="40" r="6.5" fill="url(#ckWmMolten)" stroke="#3b2210" stroke-width="2"/>
  </g>
  <text x="160" y="62" textLength="330" lengthAdjust="spacingAndGlyphs" class="ck-wm-top" fill="url(#ckWmSteel)">CRATER</text>
  <text x="156" y="136" textLength="392" lengthAdjust="spacingAndGlyphs" class="ck-wm-main" fill="url(#ckWmBrass)" stroke="#2a160a" stroke-width="2.5" paint-order="stroke">KINGS</text>
  <rect x="160" y="72" width="330" height="5" rx="2.5" fill="#ff6a1a"/>
</svg>`;
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isTouchUi() {
  return document.documentElement.classList.contains("ffg-touch");
}

function readComfort() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    const rm = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
    return {
      reducedFlashes: raw.reducedFlashes != null ? !!raw.reducedFlashes : rm,
      reducedShake: raw.reducedShake != null ? !!raw.reducedShake : rm,
    };
  } catch (e) {
    return { reducedFlashes: false, reducedShake: false };
  }
}

const ARENA_SWATCH = {
  redrock_rift: "linear-gradient(135deg,#7a2f14 0%,#d9733a 45%,#f2b56b 100%)",
  frostbite_pass: "linear-gradient(135deg,#123a5c 0%,#5aa5d6 50%,#e6f4ff 100%)",
  basalt_caldera: "linear-gradient(135deg,#120c10 0%,#4a1d14 45%,#ff5a12 100%)",
};
const ARENA_BLURB = {
  redrock_rift: "Desert mesas, oasis water that rusts hulls",
  frostbite_pass: "Glacier ridges and strong crosswinds",
  basalt_caldera: "Volcanic rim with magma pools",
};

/** v12 rust HUD meter: grace countdown while in water, then a filling rust bar; decays when dry. */
function rustMeterHtml(me) {
  const r = Math.max(0, Math.min(1, me.rust || 0));
  const grace = me.rustGraceLeft || 0;
  const wet = !!me.inRustWater;
  const label = wet
    ? grace > 0
      ? "In water: drive out this turn or your hull rusts"
      : "Rusting: drive onto dry ground"
    : "Rust drying off";
  return `<div class="ck-rust-meter ${wet ? (grace > 0 ? "warn" : "danger") : "drying"}" role="status" aria-live="polite">
    <span>${esc(label)}</span>
    <div class="ck-rust-track"><div class="ck-rust-fill" style="width:${Math.round(r * 100)}%"></div></div>
  </div>`;
}

const PHASE_COPY = {
  "3D MANEUVERING": "Tanks moving",
  "SIMULTANEOUS 3D VOLLEY!": "Volley in flight",
  "SHELL IN FLIGHT": "Shell in flight",
  "3D KILLCAM REPLAY": "Replay",
};

export class CraterUI {
  constructor(rootEl, worldLabelsEl, callbacks) {
    this.root = rootEl;
    this.labelsEl = worldLabelsEl;
    this.cb = callbacks;
    this.screen = "menu";
    this.screenBefore = "menu";
    this.confirmingForfeit = false;
    this.combatFeed = [];
    this.tagEls = new Map();
    this.crateTagEls = new Map();
    this.structTagEls = new Map();
    this.impactHudEl = null;
    this.playTab = "solo";
    this.garageTab = "hull";
    this._menuReturnTo = null;
    this._cfg = null;
    this._profile = null;
    this._mySeat = null;
    this._myTeam = null;
    this._modeId = null;
    this._clockMax = 25;
    this._tagMinY = 44;
    this._radarAt = 0;
    this._pressure = null;
    this._pressureKey = "";
    this._lastPressureStage = 0;
    this.comfort = readComfort();
    document.documentElement.classList.toggle("ck-reduced-flashes", !!this.comfort.reducedFlashes);
  }

  _bindSoundFeedback() {
    this.root.querySelectorAll("button, .ck-tile").forEach((b) => {
      b.addEventListener("pointerenter", () => {
        if (!b.disabled && this.cb.onUiHover) this.cb.onUiHover();
      });
      b.addEventListener("pointerdown", () => {
        if (!b.disabled && this.cb.onUiClick) this.cb.onUiClick();
      });
    });
  }

  clearTags() {
    this.labelsEl.innerHTML = "";
    this.tagEls.clear();
    this.crateTagEls.clear();
    this.structTagEls.clear();
    this.impactHudEl = null;
    this._pressureBannerEl = null;
  }

  /** v12: dismissible notice (economy conversion etc.). Lives outside the screen root so menus can re-render. */
  showNoticeToast(text, ms = 16000) {
    const el = document.createElement("div");
    el.className = "ck-notice-toast";
    el.setAttribute("role", "status");
    el.innerHTML = `<span class="ck-notice-ic">${ic("coin")}</span><span>${esc(text)}</span><button type="button" class="ck-btn ck-btn--sm" aria-label="Dismiss">OK</button>`;
    document.body.appendChild(el);
    const close = () => el.remove();
    el.querySelector("button").onclick = close;
    setTimeout(close, ms);
    return el;
  }

  /** v12: brief full-screen edge flash for hazard hits on the local tank (fall = dust, rust = orange). */
  flashHazard(kind = "fall") {
    let el = document.getElementById("ck-hazard-flash");
    if (!el) {
      el = document.createElement("div");
      el.id = "ck-hazard-flash";
      el.className = "ck-hazard-flash";
      document.body.appendChild(el);
    }
    el.dataset.kind = kind;
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
  }

  spawnMedal(title, icon = "🏅", tone = "") {
    let stack = this.labelsEl.querySelector(".ck-medal-stack");
    if (!stack) {
      stack = document.createElement("div");
      stack.className = "ck-medal-stack";
      this.labelsEl.appendChild(stack);
    }
    const el = document.createElement("div");
    el.className = `ck-medal-toast ${tone}`;
    el.innerHTML = `<span class="ck-medal-ic">${esc(icon)}</span><span>${esc(title)}</span>`;
    stack.appendChild(el);
    while (stack.children.length > 3) stack.firstChild.remove();
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2400);
  }

  pushFeed(line, accentHex = "#f2c46b") {
    this.combatFeed.unshift({ line, accentHex, at: performance.now() });
    if (this.combatFeed.length > 4) this.combatFeed.length = 4;
    this._syncHudFeed(true);
  }

  clearFeed() {
    this.combatFeed.length = 0;
  }

  /** Short, punchy screen-edge pulse on heavy hits (skipped with reduced flashes / reduced motion). */
  _impactPulse(strength = 1) {
    if (this.comfort.reducedFlashes) return;
    let el = document.getElementById("ck-impact-pulse");
    if (!el) {
      el = document.createElement("div");
      el.id = "ck-impact-pulse";
      el.className = "ck-impact-pulse";
      document.body.appendChild(el);
    }
    el.style.setProperty("--pulse", String(Math.max(0.3, Math.min(1, strength))));
    el.classList.remove("on");
    void el.offsetWidth;
    el.classList.add("on");
  }

  spawnFloatingText(screenPos, text, kind = "hit") {
    if (!screenPos || !screenPos.visible) return;
    const el = document.createElement("div");
    const raw = String(text);
    // Damage numbers ("-34", "STORM -12", "🎯 -40 …") get the big numeric treatment.
    const dmg = raw.match(/-(\d{1,3})(?!\d)/);
    const storm = /STORM/i.test(raw);
    el.className = `ck-float-pop ${kind}${storm ? " storm" : ""}${dmg && kind === "hit" ? " dmg" : ""}`;
    el.style.left = `${Math.round(screenPos.x)}px`;
    el.style.top = `${Math.round(screenPos.y - 26)}px`;
    if (dmg && kind === "hit") {
      const label = raw.replace(dmg[0], "").replace(/\s+/g, " ").trim();
      el.innerHTML = `<b>-${esc(dmg[1])}</b>${label ? `<small>${esc(label)}</small>` : ""}`;
      if (Number(dmg[1]) >= 25) this._impactPulse(Number(dmg[1]) / 60);
    } else {
      el.textContent = raw;
    }
    this.labelsEl.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1600);
  }

  updateWorldTags(
    tanks,
    drafts,
    actingSeats,
    worldView,
    showLocks = true,
    traceResult = null,
    myLiveOverride = null,
    crates = [],
    isCharging = false,
    structures = []
  ) {
    if (!tanks || !worldView) return;
    const seen = new Set();
    const placed = [];
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;

    for (const t of tanks) {
      seen.add(t.seat);
      let el = this.tagEls.get(t.seat);
      if (!el) {
        el = document.createElement("div");
        el.className = "ck-tank-tag";
        el.innerHTML = `
          <div class="ck-tank-tag-row">
            <span class="ck-emblem"></span>
            <span class="ck-name"></span>
            <span class="ck-tag-hp"></span>
            <span class="ck-lock-pill" style="display:none">${ic("check")}</span>
          </div>
          <div class="ck-tank-hp-track"><div class="ck-tank-hp-fill"></div></div>
        `;
        el._emb = el.querySelector(".ck-emblem");
        el._nm = el.querySelector(".ck-name");
        el._hp = el.querySelector(".ck-tag-hp");
        el._fill = el.querySelector(".ck-tank-hp-fill");
        el._pill = el.querySelector(".ck-lock-pill");
        this.labelsEl.appendChild(el);
        this.tagEls.set(t.seat, el);
      }

      const tx = myLiveOverride && myLiveOverride.seat === t.seat ? myLiveOverride.x : t.x;
      const ty = myLiveOverride && myLiveOverride.seat === t.seat ? myLiveOverride.y : t.y;
      const tz = myLiveOverride && myLiveOverride.seat === t.seat ? myLiveOverride.z : t.z || 0;

      if (worldView.cameraPresetId === "gunner" && myLiveOverride && myLiveOverride.seat === t.seat) {
        el.style.display = "none";
        continue;
      }

      const topOffset = t.isBoss ? 4.8 : 3.45;
      const pos = worldView.worldToScreen(tx, ty + topOffset, tz);
      if (!pos.visible) {
        el.style.display = "none";
        continue;
      }
      el.style.display = "flex";
      const clampedX = Math.max(64, Math.min(vw - 64, Math.round(pos.x)));
      placed.push({ t, el, x: clampedX, y: Math.round(pos.y) });

      // Only touch the DOM when something changed (this runs every frame).
      const key = `${t.name}|${t.hp}|${t.maxHp}|${t.shieldActive ? 1 : 0}|${t.alive ? 1 : 0}|${t.colorHex}|${t.seat === this._mySeat ? 1 : 0}`;
      if (el._key !== key) {
        el._key = key;
        el.classList.toggle("dead", !t.alive);
        el.classList.toggle("me", t.seat === this._mySeat);
        el.style.setProperty("--tc", t.colorHex || "#f2c46b");
        el._nm.textContent = t.name;
        el._hp.textContent = `${t.hp}${t.shieldActive ? " +" : ""}`;
        const pct = Math.max(0, Math.min(100, (t.hp / (t.maxHp || 100)) * 100));
        el._fill.style.width = `${pct}%`;
        el._fill.classList.toggle("low", pct <= 30);
      }

      const d = drafts && drafts[t.seat];
      const isLocked = showLocks && t.alive && actingSeats && actingSeats.includes(t.seat) && d && d.locked;
      const want = isLocked ? "inline-flex" : "none";
      if (el._pill.style.display !== want) el._pill.style.display = want;
    }

    placed.sort((a, b) => a.x - b.x);
    for (let i = 1; i < placed.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(placed[i].x - placed[j].x) < 120 && Math.abs(placed[i].y - placed[j].y) < 34) {
          placed[i].y = placed[j].y - 35;
        }
      }
    }
    const minY = this._tagMinY || 44;
    for (const p of placed) {
      p.el.style.transform = `translate3d(${p.x}px, ${Math.min(vh - 8, Math.max(minY, p.y))}px, 0) translate(-50%, -100%)`;
    }

    for (const [seat, el] of [...this.tagEls.entries()]) {
      if (!seen.has(seat)) {
        el.remove();
        this.tagEls.delete(seat);
      }
    }

    // Floating supply crate tags
    const seenCrates = new Set();
    for (const c of crates || []) {
      seenCrates.add(c.id);
      let cel = this.crateTagEls.get(c.id);
      if (!cel) {
        cel = document.createElement("div");
        cel.className = `ck-world-chip crate-${c.kind}`;
        const badgeText = c.kind === "repair" ? "Repair crate" : c.kind === "overcharge" ? "Overcharge" : "Gold cache";
        const icn = c.kind === "repair" ? "wrench" : c.kind === "overcharge" ? "bolt" : "coin";
        cel.innerHTML = `${ic(icn)}<span>${badgeText}</span>`;
        this.labelsEl.appendChild(cel);
        this.crateTagEls.set(c.id, cel);
      }
      const sp = worldView.worldToScreen(c.x, c.y + 2.8, c.z);
      if (!sp.visible) {
        cel.style.display = "none";
      } else {
        cel.style.display = "flex";
        cel.style.transform = `translate3d(${Math.round(sp.x)}px, ${Math.round(sp.y)}px, 0) translate(-50%, -100%)`;
      }
    }
    for (const [cid, cel] of [...this.crateTagEls.entries()]) {
      if (!seenCrates.has(cid)) {
        cel.remove();
        this.crateTagEls.delete(cid);
      }
    }

    // Explosive fuel depot tags (within 56 m of the camera)
    const seenStructs = new Set();
    const camP = worldView.camera ? worldView.camera.position : null;
    for (const st of structures || []) {
      if (st.hp <= 0 || st.kind !== "fuel_depot") continue;
      if (camP && Math.hypot(st.x - camP.x, st.z - camP.z) > 56) continue;
      seenStructs.add(st.id);
      let sel = this.structTagEls.get(st.id);
      if (!sel) {
        sel = document.createElement("div");
        sel.className = "ck-world-chip depot";
        sel.innerHTML = `${ic("fire")}<span>Explosive depot</span>`;
        this.labelsEl.appendChild(sel);
        this.structTagEls.set(st.id, sel);
      }
      const sp = worldView.worldToScreen(st.x, st.y + 3.0, st.z);
      if (!sp.visible) {
        sel.style.display = "none";
      } else {
        sel.style.display = "flex";
        sel.style.transform = `translate3d(${Math.round(sp.x)}px, ${Math.round(sp.y)}px, 0) translate(-50%, -100%)`;
      }
    }
    for (const [sid, sel] of [...this.structTagEls.entries()]) {
      if (!seenStructs.has(sid)) {
        sel.remove();
        this.structTagEls.delete(sid);
      }
    }

    // Minimap at ~12 Hz is plenty; rebuilding its SVG every frame was wasted work.
    const now = performance.now();
    if (now - this._radarAt > 80) {
      this._radarAt = now;
      this._updateRadarScope(tanks, myLiveOverride, crates, structures);
    }
    this._updateImpactHud(traceResult, worldView, isCharging);
  }

  _updateRadarScope(tanks, myLiveOverride, crates = [], structures = []) {
    const svg = this.root.querySelector("#ck-radar-svg");
    if (!svg || !tanks) return;

    const toRx = (x) => 64 + (x / 98) * 54;
    const toRz = (z) => 64 + (z / 86) * 54;

    let items = `
      <circle cx="64" cy="64" r="59" fill="rgba(20,12,8,.78)" stroke="rgba(242,196,107,.55)" stroke-width="1.5"/>
      <circle cx="64" cy="64" r="38" fill="none" stroke="rgba(242,196,107,.16)" stroke-width="1"/>
      <circle cx="64" cy="64" r="18" fill="none" stroke="rgba(242,196,107,.12)" stroke-width="1"/>
      <path d="M64 6v116M6 64h116" stroke="rgba(255,240,220,.08)" stroke-width="1"/>
    `;

    for (const st of structures || []) {
      if (st.hp <= 0) continue;
      const col = st.kind === "fuel_depot" ? "#ff8a2a" : "#9aa1aa";
      items += `<circle cx="${toRx(st.x).toFixed(1)}" cy="${toRz(st.z).toFixed(1)}" r="2.4" fill="${col}"/>`;
    }

    for (const c of crates || []) {
      const cx = toRx(c.x);
      const cz = toRz(c.z);
      const col = c.kind === "repair" ? "#5fe08f" : c.kind === "overcharge" ? "#7fd6ff" : "#ffd27a";
      items += `<rect x="${(cx - 2.6).toFixed(1)}" y="${(cz - 2.6).toFixed(1)}" width="5.2" height="5.2" transform="rotate(45 ${cx.toFixed(1)} ${cz.toFixed(1)})" fill="${col}"/>`;
    }

    for (const t of tanks) {
      if (!t.alive) continue;
      const isMe = myLiveOverride && myLiveOverride.seat === t.seat;
      const wx = isMe ? myLiveOverride.x : t.x;
      const wz = isMe ? myLiveOverride.z : t.z || 0;
      const rx = toRx(wx);
      const rz = toRz(wz);

      if (isMe) {
        const yawRad = ((myLiveOverride.yawDeg || 0) * Math.PI) / 180;
        const c1x = rx + Math.cos(yawRad - 0.34) * 38;
        const c1z = rz + Math.sin(yawRad - 0.34) * 38;
        const c2x = rx + Math.cos(yawRad + 0.34) * 38;
        const c2z = rz + Math.sin(yawRad + 0.34) * 38;
        items += `<polygon points="${rx.toFixed(1)},${rz.toFixed(1)} ${c1x.toFixed(1)},${c1z.toFixed(1)} ${c2x.toFixed(1)},${c2z.toFixed(1)}" fill="rgba(255,138,42,0.22)" stroke="rgba(255,176,58,0.7)" stroke-width="1"/>`;
        items += `<circle cx="${rx.toFixed(1)}" cy="${rz.toFixed(1)}" r="5" fill="#ffd27a" stroke="#1a110b" stroke-width="1.6"/>`;
      } else {
        const rDot = t.isBoss ? 5.6 : 4.2;
        items += `<circle cx="${rx.toFixed(1)}" cy="${rz.toFixed(1)}" r="${rDot}" fill="${t.colorHex}" stroke="#fff6e8" stroke-width="1.2"/>`;
      }
    }
    svg.innerHTML = items;
  }

  _updateImpactHud(trace, worldView, isCharging = false) {
    if (!trace || !trace.anchor) {
      if (this.impactHudEl) this.impactHudEl.style.display = "none";
      return;
    }

    const sp = worldView.worldToScreen(trace.anchor.x, trace.anchor.y + 1.1, trace.anchor.z || 0);
    if (!sp.visible) {
      if (this.impactHudEl) this.impactHudEl.style.display = "none";
      return;
    }

    if (!this.impactHudEl) {
      this.impactHudEl = document.createElement("div");
      this.impactHudEl.id = "ck-impact-hud";
      this.impactHudEl.className = "ck-impact-hud";
      this.labelsEl.appendChild(this.impactHudEl);
    }

    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    this.impactHudEl.style.display = "flex";
    const x = Math.max(110, Math.min(vw - 110, Math.round(sp.x)));
    const y = Math.max((this._tagMinY || 76) + 30, Math.min(vh - 96, Math.round(sp.y)));
    this.impactHudEl.style.transform = `translate3d(${x}px, ${y}px, 0) translate(-50%, -135%)`;

    let cls;
    let text;
    if (isCharging) {
      cls = "ck-impact-hud charging";
      text = `Charging ${Math.round(trace.powerPct ?? 76)}% · release to fire`;
    } else if (trace.blockedEarly) {
      cls = "ck-impact-hud blocked";
      text = `Aim higher to clear the crest (${Math.round(trace.pitchDeg ?? 28)}°)`;
    } else {
      const info = formatAimReadout(trace.yawDeg ?? 0, trace.pitchDeg ?? 28);
      cls = "ck-impact-hud";
      text = `${Math.round(trace.pitchDeg ?? 28)}° · ${Math.round(trace.powerPct ?? 76)}% · ${info.compass}`;
    }
    if (this.impactHudEl.className !== cls) this.impactHudEl.className = cls;
    if (this.impactHudEl.textContent !== text) this.impactHudEl.textContent = text;
  }

  // ── Main menu ────────────────────────────────────────────────────────────────

  _profileCardHtml(cfg, profile) {
    const gold = profile ? profile.gold : 280;
    const streak = profile ? profile.data.winStreak || 0 : 0;
    const campCleared = profile ? Object.keys(profile.data.campaignStars || {}).length : 0;
    let power = 1;
    try {
      power = profile ? profile.getPlayerTankMods().powerIndex || 1 : 1;
    } catch (e) {}
    return `
      <div class="ck-profile" data-menu-el="profile">
        <label class="ck-callsign">
          <span class="ck-label">Callsign</span>
          <input class="ck-input" id="ck-player-name" maxlength="16" autocomplete="off" spellcheck="false" placeholder="Commander" value="${esc(cfg.playerName || "Commander")}" />
        </label>
        <div class="ck-profile-stats">
          <span class="ck-chip ck-chip--gold" id="ck-menu-gold" title="Gold">${ic("coin")}<b>${gold}</b>G</span>
          <span class="ck-chip" title="Tank power">${ic("bolt")}<b>×${power.toFixed(2)}</b></span>
          <span class="ck-chip" title="Campaign operations cleared">${ic("flag")}<b>${campCleared}/6</b></span>
          ${streak >= 2 ? `<span class="ck-chip ck-chip--hot" title="Win streak">${ic("fire")}<b>${streak}</b> streak</span>` : ""}
        </div>
      </div>`;
  }

  _arenaChipsHtml(cfg, attr = "data-arena") {
    const arenasAvail = ARENA_ORDER.filter((id) => ARENAS[id].stage <= cfg.stageCap);
    return arenasAvail
      .map(
        (id) =>
          `<button type="button" class="ck-arena-chip ${cfg.arenaId === id ? "active-pill" : ""}" aria-pressed="${cfg.arenaId === id}" ${attr}="${id}">
            <span class="ck-swatch" style="background:${ARENA_SWATCH[id] || ARENA_SWATCH.redrock_rift}"></span>${esc(ARENAS[id].name)}
          </button>`
      )
      .join("");
  }

  showMainMenu(cfg, profile = null) {
    // Settings changed from the mode-select screen re-render main.js's menu: stay on mode select instead.
    if (this._menuReturnTo === "play") {
      this._menuReturnTo = null;
      return this.showPlaySetup(cfg, profile, this.playTab);
    }
    this.screen = "menu";
    this.confirmingForfeit = false;
    this.clearTags();
    this._cfg = cfg;
    this._profile = profile;

    const curArena = ARENAS[cfg.arenaId] || ARENAS.redrock_rift;
    const campCleared = profile ? Object.keys(profile.data.campaignStars || {}).length : 0;
    const diffLabel = { easy: "Easy", normal: "Normal", hard: "Hard" }[cfg.botDifficulty] || "Normal";
    const modeLabel = cfg.soloModeId === "quick_duel" ? "Quick duel" : "Classic duel";

    this.root.innerHTML = `
      <div class="ck-menu ck-menu--home" data-screen="menu">
        <header class="ck-menu-brand" data-menu-el="brand">${wordmarkSvg()}</header>
        <div class="ck-menu-rail">
          ${this._profileCardHtml(cfg, profile)}
          <div class="ck-menu-main" data-menu-el="actions">
            <button type="button" class="ck-btn ck-btn--primary ck-play-cta" data-action="open-play">
              ${ic("play")}<span class="ck-cta-text"><b>Play</b><small>Pick a mode, arena and challenge</small></span>
            </button>
            <button type="button" class="ck-btn ck-quick" data-action="start-solo">
              ${ic("bolt")}<span><b>Quick battle</b><small>${esc(modeLabel)} · ${esc(diffLabel)} · ${esc(curArena.name)}</small></span>
            </button>
            <button type="button" class="ck-btn ck-quick ck-quick--live" data-action="start-live">
              ${ic("fire")}<span><b>Live battle <em class="ck-live-badge">Real-time</em></b><small>Drive and fire at will. Big shots reload slower.</small></span>
            </button>
            <div class="ck-tiles">
              <button type="button" class="ck-tile ck-tile--brass" data-action="open-campaign">${ic("flag")}<b>Campaign</b><small>${campCleared}/6 operations</small></button>
              <button type="button" class="ck-tile ck-tile--steel" data-action="open-armory">${ic("garage")}<b>Garage</b><small>Tank, upgrades, liveries</small></button>
              <button type="button" class="ck-tile ck-tile--sky" data-action="open-friends">${ic("friends")}<b>Play with friends</b><small>Private rooms · 2-6</small></button>
              <button type="button" class="ck-tile" data-action="start-tutorial">${ic("target")}<b>Training</b><small>3 quick lessons</small></button>
              <button type="button" class="ck-tile" data-action="start-passplay">${ic("swap")}<b>Pass &amp; play</b><small>2 players, 1 screen</small></button>
              <div class="ck-tile ck-tile--split">
                <button type="button" class="ck-icon-btn" data-action="open-settings" aria-label="Settings" title="Settings">${ic("gear")}<span>Settings</span></button>
                <button type="button" class="ck-icon-btn" data-action="open-howto" aria-label="How to play" title="How to play">${ic("help")}<span>How to play</span></button>
              </div>
            </div>
          </div>
        </div>

        <div class="ck-menu-hero" data-menu-el="hero">
          <div class="ck-hero-caption">
            <span class="ck-kicker">Arena</span>
            <strong>${esc(curArena.name)}</strong>
            <span class="ck-hero-blurb">${esc(ARENA_BLURB[cfg.arenaId] || "")}</span>
            <div class="ck-arena-chips">${this._arenaChipsHtml(cfg)}</div>
          </div>
        </div>
      </div>
    `;

    this._wireMenuEvents();
    this._bindSoundFeedback();
  }

  _readName() {
    const el = this.root.querySelector("#ck-player-name");
    const v = el && el.value.trim() ? el.value.trim().slice(0, 16) : (this._cfg && this._cfg.playerName) || "Commander";
    if (this._cfg) this._cfg.playerName = v;
    return v;
  }

  _wireMenuEvents() {
    const root = this.root;
    const readName = () => this._readName();
    const nameIn = root.querySelector("#ck-player-name");
    if (nameIn) nameIn.onchange = () => readName();

    const stayOnPlay = this.screen === "play";
    root.querySelectorAll("[data-arena]").forEach((b) => {
      b.onclick = () => {
        readName();
        if (stayOnPlay) this._menuReturnTo = "play";
        this.cb.onSelectArena(b.dataset.arena);
      };
    });
    root.querySelectorAll("[data-diff]").forEach((b) => {
      b.onclick = () => {
        readName();
        if (stayOnPlay) this._menuReturnTo = "play";
        this.cb.onSelectDifficulty(b.dataset.diff);
      };
    });
    root.querySelectorAll("[data-solomode]").forEach((b) => {
      b.onclick = () => {
        readName();
        if (stayOnPlay) this._menuReturnTo = "play";
        this.cb.onSelectSoloMode(b.dataset.solomode);
      };
    });
    root.querySelectorAll("[data-play-tab]").forEach((b) => {
      b.onclick = () => {
        readName();
        this.playTab = b.dataset.playTab;
        this.showPlaySetup(this._cfg, this._profile, this.playTab);
      };
    });

    const on = (sel, fn) => root.querySelectorAll(sel).forEach((el) => (el.onclick = fn));
    on('[data-action="open-play"]', () => {
      readName();
      this.showPlaySetup(this._cfg, this._profile, "solo");
    });
    on('[data-action="open-friends"]', () => {
      readName();
      this.showPlaySetup(this._cfg, this._profile, "friends");
    });
    on('[data-action="play-back"]', () => {
      readName();
      this.showMainMenu(this._cfg, this._profile);
    });
    on('[data-action="open-campaign"]', () => this.cb.onOpenCampaign?.());
    on('[data-action="open-armory"]', () => this.cb.onOpenArmory?.());
    on('[data-action="start-solo"]', () => this.cb.onStartSolo(readName()));
    on('[data-action="start-live"]', () => this.cb.onStartLive?.(readName()));
    root.querySelectorAll("[data-livemode]").forEach((b) => {
      b.onclick = () => {
        readName();
        this.cb.onSelectLiveMode?.(b.dataset.livemode);
        this.showPlaySetup(this._cfg, this._profile, "live");
      };
    });
    on('[data-action="start-passplay"]', () => this.cb.onStartPassPlay());
    on('[data-action="start-tutorial"]', () => this.cb.onStartTutorial());
    on('[data-action="create-room"]', () => this.cb.onCreateRoom(readName()));
    const doJoin = () => {
      const codeEl = root.querySelector("#ck-join-code");
      const code = (codeEl ? codeEl.value : "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
      if (code.length === 4) this.cb.onJoinRoom(code, readName());
      else if (codeEl) {
        codeEl.classList.add("shake");
        codeEl.focus();
        setTimeout(() => codeEl.classList.remove("shake"), 450);
      }
    };
    on('[data-action="join-room"]', doJoin);
    const codeIn = root.querySelector("#ck-join-code");
    if (codeIn) {
      codeIn.oninput = () => {
        codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
      };
      codeIn.onkeydown = (e) => {
        if (e.key === "Enter") doJoin();
      };
    }
    on('[data-action="open-howto"]', () => {
      readName();
      this.screenBefore = this.screen === "play" ? "menu" : "menu";
      this.showHowToPlay();
    });
    on('[data-action="open-settings"]', () => {
      readName();
      this.screenBefore = "menu";
      this.cb.onOpenSettings();
    });
  }

  // ── Mode select & match setup ───────────────────────────────────────────────

  showPlaySetup(cfg, profile = null, tab = "solo") {
    cfg = cfg || this._cfg;
    profile = profile || this._profile;
    if (!cfg) return;
    this._cfg = cfg;
    this._profile = profile;
    this.screen = "play";
    this.playTab = ["solo", "live", "friends", "local"].includes(tab) ? tab : "solo";
    this.clearTags();

    const tabBtn = (id, icon, label) =>
      `<button type="button" role="tab" class="ck-tab ${this.playTab === id ? "active-pill" : ""}" aria-selected="${this.playTab === id}" data-play-tab="${id}">${ic(icon)}<span>${label}</span></button>`;

    const modeCard = (id, title, desc, icon) =>
      `<button type="button" class="ck-choice ${cfg.soloModeId === id ? "active-pill" : ""}" aria-pressed="${cfg.soloModeId === id}" data-solomode="${id}">
        <span class="ck-choice-ic">${ic(icon)}</span>
        <span class="ck-choice-text"><b>${title}</b><small>${desc}</small></span>
      </button>`;

    const diffBtns = [
      ["easy", "Easy"],
      ["normal", "Normal"],
      ["hard", "Hard"],
    ]
      .map(
        ([d, l]) =>
          `<button type="button" class="ck-seg-btn ${cfg.botDifficulty === d ? "active-pill" : ""}" aria-pressed="${cfg.botDifficulty === d}" data-diff="${d}">${l}</button>`
      )
      .join("");

    const arenaCards = ARENA_ORDER.filter((id) => ARENAS[id].stage <= cfg.stageCap)
      .map(
        (id) => `
        <button type="button" class="ck-arena-card ${cfg.arenaId === id ? "active-pill" : ""}" aria-pressed="${cfg.arenaId === id}" data-arena="${id}">
          <span class="ck-arena-art" style="background:${ARENA_SWATCH[id] || ARENA_SWATCH.redrock_rift}"></span>
          <span class="ck-arena-text"><b>${esc(ARENAS[id].name)}</b><small>${esc(ARENA_BLURB[id] || "")}</small></span>
        </button>`
      )
      .join("");

    let body = "";
    if (this.playTab === "solo") {
      body = `
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Mode</h3>
          <div class="ck-choices">
            ${modeCard("solo", "Classic duel", "Take turns. Read the wind, then fire.", "target")}
            ${modeCard("quick_duel", "Quick duel", "Both tanks fire at the same time.", "bolt")}
          </div>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Challenge</h3>
          <div class="ck-seg" role="group" aria-label="Challenge">${diffBtns}</div>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Arena</h3>
          <div class="ck-arena-grid">${arenaCards}</div>
        </section>
        <p class="ck-fine">The last tank standing wins. After a few volleys a canyon storm sweeps in from the rim: tanks caught out in it lose hull, so every battle ends.</p>
        <div class="ck-setup-cta">
          <button type="button" class="ck-btn ck-btn--primary ck-btn--xl" data-action="start-solo">${ic("play")}<span>Deploy</span></button>
        </div>`;
    } else if (this.playTab === "live") {
      const liveMode = cfg.liveModeId === "live_2v2" ? "live_2v2" : "live_duel";
      const liveCard = (id, title, desc, icon) =>
        `<button type="button" class="ck-choice ${liveMode === id ? "active-pill" : ""}" aria-pressed="${liveMode === id}" data-livemode="${id}">
          <span class="ck-choice-ic">${ic(icon)}</span>
          <span class="ck-choice-text"><b>${title}</b><small>${desc}</small></span>
        </button>`;
      body = `
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Live battle</h3>
          <p class="ck-fine">A different mode: no turns. Drive and fire whenever a gun is loaded. Stronger shells take longer to reload.</p>
          <div class="ck-choices">
            ${liveCard("live_duel", "1 v 1", "You against one tank.", "target")}
            ${liveCard("live_2v2", "2 v 2", "You and a squadmate against two tanks.", "friends")}
          </div>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Challenge</h3>
          <div class="ck-seg" role="group" aria-label="Challenge">${diffBtns}</div>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Arena</h3>
          <div class="ck-arena-grid">${arenaCards}</div>
        </section>
        <p class="ck-fine">After two minutes a canyon storm sweeps in from the rim and drains the hull of any tank caught out in it.</p>
        <div class="ck-setup-cta">
          <button type="button" class="ck-btn ck-btn--primary ck-btn--xl" data-action="start-live">${ic("fire")}<span>Deploy live</span></button>
        </div>`;
    } else if (this.playTab === "friends") {
      body = `
        <section class="ck-setup-sec">
          <label class="ck-callsign ck-callsign--block">
            <span class="ck-label">Your callsign</span>
            <input class="ck-input" id="ck-player-name" maxlength="16" autocomplete="off" spellcheck="false" placeholder="Commander" value="${esc(cfg.playerName || "Commander")}" />
          </label>
        </section>
        <section class="ck-setup-sec ck-host-card">
          <div>
            <h3 class="ck-sec-title">Host a private room</h3>
            <p class="ck-fine">You get a 4-letter code and an invite link. Rooms hold 2 to 6 players: duel, 2v2, 3v3 or free-for-all. Everyone fights with the same base tank.</p>
          </div>
          <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" data-action="create-room">${ic("friends")}<span>Host room</span></button>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Join with a code</h3>
          <div class="ck-join-row">
            <input class="ck-input ck-code-input" id="ck-join-code" maxlength="4" inputmode="latin" autocomplete="off" spellcheck="false" placeholder="CODE" aria-label="Room code" value="${esc(cfg.prefillRoomCode || "")}" />
            <button type="button" class="ck-btn ck-btn--brass ck-btn--lg" data-action="join-room">Join</button>
          </div>
        </section>`;
    } else {
      body = `
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Pass &amp; play</h3>
          <p class="ck-fine">Two players share this screen and take turns. Hand over the device when the banner says it is the other player's turn.</p>
        </section>
        <section class="ck-setup-sec">
          <h3 class="ck-sec-title">Arena</h3>
          <div class="ck-arena-grid">${arenaCards}</div>
        </section>
        <div class="ck-setup-cta">
          <button type="button" class="ck-btn ck-btn--primary ck-btn--xl" data-action="start-passplay">${ic("swap")}<span>Start pass &amp; play</span></button>
        </div>
        <section class="ck-setup-sec ck-host-card">
          <div>
            <h3 class="ck-sec-title">New to Crater Kings?</h3>
            <p class="ck-fine">Three short lessons: aiming, wind and breaking cover.</p>
          </div>
          <button type="button" class="ck-btn ck-btn--lg" data-action="start-tutorial">${ic("target")}<span>Training</span></button>
        </section>`;
    }

    this.root.innerHTML = `
      <div class="ck-menu ck-menu--setup" data-screen="play">
        <div class="ck-menu-rail">
          <header class="ck-screen-head" data-menu-el="head">
            <button type="button" class="ck-icon-btn ck-back" data-action="play-back" aria-label="Back to main menu">${ic("back")}</button>
            <div><span class="ck-kicker">Match setup</span><h2 class="ck-screen-title">Choose your battle</h2></div>
          </header>
          <div class="ck-tabs" role="tablist" data-menu-el="tabs">
            ${tabBtn("solo", "target", "Solo")}
            ${tabBtn("live", "fire", "Live")}
            ${tabBtn("friends", "friends", "Friends")}
            ${tabBtn("local", "swap", "Same screen")}
          </div>
          <div class="ck-setup-body" data-menu-el="setup">${body}</div>
        </div>
        <div class="ck-menu-hero" data-menu-el="hero"></div>
      </div>`;
    this._wireMenuEvents();
    this._bindSoundFeedback();
  }

  // ── Garage (tank, upgrades, perks, arsenal, liveries) ───────────────────────

  showArmory(profile, notice = "") {
    this.screen = "armory";
    this._profile = profile;
    const gold = profile.gold;
    const upg = profile.data.upgrades;
    const unlockedClasses = profile.data.unlockedClasses || ["bastion"];
    const equippedClass = profile.data.equippedClass || "bastion";
    const tab = this.garageTab;

    const classCards = Object.values(TANK_CLASSES)
      .map((tc) => {
        const owned = unlockedClasses.includes(tc.id);
        const active = equippedClass === tc.id;
        const canBuy = !owned && gold >= tc.cost;
        return `
          <button type="button" class="ck-class-card ${active ? "active" : ""} ${owned ? "" : "locked"}" data-tank-class="${tc.id}" ${!owned && !canBuy ? "disabled" : ""}>
            <span class="ck-class-role">${esc(tc.role)}</span>
            <b class="ck-class-name">${esc(tc.name)}</b>
            <small>${esc(tc.desc)}</small>
            <span class="ck-class-state">${active ? `${ic("check")} Equipped` : owned ? "Equip" : `${ic("coin")} ${tc.cost}G`}</span>
          </button>`;
      })
      .join("");

    const perkRows = Object.values(COMMANDER_PERKS)
      .map((pk) => {
        const owned = profile.hasPerk(pk.id);
        const canBuy = !owned && gold >= pk.cost;
        return `
          <div class="ck-shop-row ${owned ? "owned" : ""}">
            <div class="ck-shop-text">
              <b>${pk.icon} ${esc(pk.name)}</b>
              <small>${esc(pk.desc)}</small>
            </div>
            <button type="button" class="ck-btn ${owned ? "active-pill" : canBuy ? "ck-btn--brass" : ""} ck-buy" data-buy-perk="${pk.id}" ${owned || !canBuy ? "disabled" : ""}>
              ${owned ? `${ic("check")}<span>Active</span>` : `${ic("coin")}<span>${pk.cost}G</span>`}
            </button>
          </div>`;
      })
      .join("");

    const trackRows = Object.values(UPGRADE_TRACKS)
      .map((tr) => {
        const lv = upg[tr.id] || 1;
        const isMax = lv >= 5;
        const nextCost = isMax ? 0 : tr.costs[lv];
        const canAfford = !isMax && gold >= nextCost;
        const pips = [1, 2, 3, 4, 5].map((i) => `<span class="ck-pip ${i <= lv ? "filled" : ""}"></span>`).join("");
        return `
          <div class="ck-shop-row">
            <div class="ck-shop-text">
              <b>${tr.icon} ${esc(tr.name)} <em>Lv ${lv}/5</em></b>
              <small>${esc(tr.desc)}</small>
              <span class="ck-stat-line">${esc(tr.statLabel(lv))}${isMax ? "" : ` <span class="ck-next">→ ${esc(tr.statLabel(lv + 1))}</span>`}</span>
              <span class="ck-pip-bar">${pips}</span>
            </div>
            <button type="button" class="ck-btn ${isMax ? "" : canAfford ? "ck-btn--primary" : ""} ck-buy" data-buy-track="${tr.id}" ${isMax || !canAfford ? "disabled" : ""}>
              ${isMax ? "Maxed" : `${ic("coin")}<span>${nextCost}G</span>`}
            </button>
          </div>`;
      })
      .join("");

    const specialWeapons = ["napalm", "railgun"]
      .map((wid) => {
        const w = WEAPONS[wid];
        const owned = profile.isWeaponUnlocked(wid);
        const canBuy = !owned && gold >= w.unlockCost;
        return `
          <div class="ck-shop-row ${owned ? "owned" : ""}">
            <div class="ck-shop-text ck-shop-text--icon">
              ${weaponIcon(wid)}
              <span><b>${esc(w.name)} <em>key ${w.key}</em></b><small>${esc(w.role)}</small></span>
            </div>
            <button type="button" class="ck-btn ${owned ? "active-pill" : canBuy ? "ck-btn--brass" : ""} ck-buy" data-buy-wep="${wid}" data-cost="${w.unlockCost}" ${owned || !canBuy ? "disabled" : ""}>
              ${owned ? `${ic("check")}<span>Owned</span>` : `${ic("coin")}<span>${w.unlockCost}G</span>`}
            </button>
          </div>`;
      })
      .join("");

    const skinButtons = HULL_SKINS.filter((sk) => !sk.grantOnly || profile.data.unlockedSkins.includes(sk.id))
      .map((sk) => {
        const owned = profile.data.unlockedSkins.includes(sk.id);
        const active = profile.data.equippedSkin === sk.id;
        return `
        <button type="button" class="ck-skin-btn ${active ? "active" : ""}" data-skin="${sk.id}">
          <span class="ck-skin-dot" style="background:linear-gradient(135deg,${sk.colorHex} 55%,${sk.secondaryHex} 56%)"></span>
          <span class="ck-skin-name">${esc(sk.name)}</span>
          <span class="ck-skin-state">${active ? "Equipped" : owned ? "Equip" : `${sk.cost}G`}</span>
        </button>`;
      })
      .join("");

    const mods = profile.getPlayerTankMods();
    const ng = profile.nextGoal ? profile.nextGoal() : null;
    const pp = profile.powerProgress ? profile.powerProgress() : null;
    const powerFrac = Math.max(0, Math.min(1, ((mods.powerIndex || 1) - 1) / 0.6));

    const tabs = [
      ["hull", "Tank"],
      ["upgrades", "Upgrades"],
      ["perks", "Perks"],
      ["arsenal", "Arsenal"],
      ["livery", "Livery"],
    ]
      .map(
        ([id, label]) =>
          `<button type="button" role="tab" class="ck-tab ${tab === id ? "active-pill" : ""}" aria-selected="${tab === id}" data-garage-tab="${id}">${label}</button>`
      )
      .join("");

    const content =
      tab === "upgrades"
        ? `<p class="ck-fine">Each level costs more and adds a little less. A fully upgraded tank is strong but can still be beaten.</p>${trackRows}`
        : tab === "perks"
        ? perkRows
        : tab === "arsenal"
        ? `<p class="ck-fine">Standard, Cluster and Bunker Buster are always available.</p>${specialWeapons}`
        : tab === "livery"
        ? `<p class="ck-fine">Liveries change the look only.</p><div class="ck-skin-grid">${skinButtons}</div>`
        : `<div class="ck-class-grid">${classCards}</div>`;

    this.root.innerHTML = `
      <div class="ck-menu ck-menu--garage" data-screen="armory">
        <div class="ck-menu-rail">
          <header class="ck-screen-head" data-menu-el="head">
            <button type="button" class="ck-icon-btn ck-back" id="ck-armory-back" aria-label="Back to main menu">${ic("back")}</button>
            <div><span class="ck-kicker">Garage</span><h2 class="ck-screen-title">${esc(TANK_CLASSES[equippedClass]?.name || "Bastion MBT")}</h2></div>
            <span class="ck-chip ck-chip--gold ck-head-gold" id="ck-armory-gold">${ic("coin")}<b>${gold}</b>G</span>
          </header>

          ${notice ? `<div class="ck-notice" role="status">${ic("check")}<span>${esc(notice)}</span></div>` : ""}

          <div class="ck-power-card">
            <div class="ck-power-row">
              <div class="ck-stat"><span class="ck-label">Hull</span><b>${mods.maxHp}</b><small>HP</small></div>
              <div class="ck-stat"><span class="ck-label">Damage</span><b>+${Math.round(((mods.dmgMult || 1) - 1) * 100)}%</b></div>
              <div class="ck-stat"><span class="ck-label">Power</span><b>×${(mods.powerIndex || 1).toFixed(2)}</b><small>of 1.60</small></div>
            </div>
            <div class="ck-meter"><div class="ck-meter-fill" style="width:${Math.round(powerFrac * 100)}%"></div></div>
            ${ng ? `<div class="ck-goal-row"><span>Next: ${esc(ng.label)}</span><span class="ck-num">${gold}/${ng.cost}G</span></div><div class="ck-meter ck-meter--thin"><div class="ck-meter-fill ck-meter-fill--gold" style="width:${Math.round(ng.progress * 100)}%"></div></div>` : ""}
            ${pp ? `<div class="ck-goal-row ck-goal-row--dim"><span>Garage complete</span><span class="ck-num">${Math.round(pp.frac * 100)}%</span></div>` : ""}
          </div>

          <div class="ck-tabs ck-tabs--garage" role="tablist">${tabs}</div>
          <div class="ck-garage-body">${content}</div>
          <p class="ck-fine ck-fine--foot">Online rooms are fair: every tank there uses the same base stats.</p>

          <div class="ck-rail-foot">
            <button type="button" class="ck-btn ck-btn--primary" id="ck-armory-campaign">${ic("flag")}<span>Campaign</span></button>
          </div>
        </div>
        <div class="ck-menu-hero" data-menu-el="hero">
          <div class="ck-hero-caption ck-hero-caption--garage">
            <span class="ck-kicker">${esc(TANK_CLASSES[equippedClass]?.role || "")}</span>
            <strong>${esc(TANK_CLASSES[equippedClass]?.name || "Bastion MBT")}</strong>
          </div>
        </div>
      </div>
    `;

    this.root.querySelectorAll("[data-garage-tab]").forEach((b) => {
      b.onclick = () => {
        this.garageTab = b.dataset.garageTab;
        this.showArmory(profile);
      };
    });
    this.root.querySelectorAll("[data-tank-class]").forEach((b) => {
      b.onclick = () => this.cb.onSelectTankClass?.(b.dataset.tankClass);
    });
    this.root.querySelectorAll("[data-buy-perk]").forEach((b) => {
      b.onclick = () => this.cb.onBuyPerk?.(b.dataset.buyPerk);
    });
    this.root.querySelectorAll("[data-buy-track]").forEach((b) => {
      b.onclick = () => this.cb.onBuyUpgradeTrack?.(b.dataset.buyTrack);
    });
    this.root.querySelectorAll("[data-buy-wep]").forEach((b) => {
      b.onclick = () => this.cb.onBuyWeapon?.(b.dataset.buyWep, Number(b.dataset.cost));
    });
    this.root.querySelectorAll("[data-skin]").forEach((b) => {
      b.onclick = () => this.cb.onSelectSkin?.(b.dataset.skin);
    });
    this.root.querySelector("#ck-armory-back").onclick = () => this.cb.onBackToMenu();
    this.root.querySelector("#ck-armory-campaign").onclick = () => this.cb.onOpenCampaign?.();
    this._bindSoundFeedback();
  }

  // ── Campaign map + contracts ────────────────────────────────────────────────

  showCampaign(profile) {
    this.screen = "campaign";
    this._profile = profile;
    const gold = profile.gold;
    const unlockedIdx = profile.data.campaignUnlocked || 1;

    const MAP_PINS = {
      op_1: { x: 21, y: 58 },
      op_2: { x: 34, y: 41 },
      op_3: { x: 51, y: 41 },
      op_4: { x: 57, y: 24 },
      op_5: { x: 75, y: 62 },
      op_6: { x: 83, y: 36 },
    };
    const CLASS_LABEL = { colossus: "Colossus", bastion: "Bastion", specter: "Specter" };
    const maxUnlocked = Math.min(CAMPAIGN_MISSIONS.length, unlockedIdx);
    const currentOp = CAMPAIGN_MISSIONS[Math.max(0, maxUnlocked - 1)];
    if (!this.selectedCampaignOpId || !CAMPAIGN_MISSIONS.some((o) => o.id === this.selectedCampaignOpId)) {
      this.selectedCampaignOpId = currentOp.id;
    }
    const selOp = CAMPAIGN_MISSIONS.find((o) => o.id === this.selectedCampaignOpId) || currentOp;

    let routes = "";
    for (let i = 1; i < CAMPAIGN_MISSIONS.length; i++) {
      const a = MAP_PINS[CAMPAIGN_MISSIONS[i - 1].id];
      const b = MAP_PINS[CAMPAIGN_MISSIONS[i].id];
      if (!a || !b) continue;
      const lit = CAMPAIGN_MISSIONS[i].index <= unlockedIdx;
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2 - 5;
      routes += `<path class="route-shadow" d="M ${a.x * 1.6} ${a.y * 0.9} Q ${mx * 1.6} ${my * 0.9} ${b.x * 1.6} ${b.y * 0.9}"/><path class="${lit ? "route-lit" : "route-locked"}" d="M ${a.x * 1.6} ${a.y * 0.9} Q ${mx * 1.6} ${my * 0.9} ${b.x * 1.6} ${b.y * 0.9}"/>`;
    }

    const nodes = CAMPAIGN_MISSIONS.map((op) => {
      const p = MAP_PINS[op.id] || { x: 50, y: 50 };
      const unlocked = op.index <= unlockedIdx;
      const stars = profile.data.campaignStars[op.id] || 0;
      const isBoss = op.index === CAMPAIGN_MISSIONS.length;
      const cls = [
        "ck-map-node",
        unlocked ? "unlocked" : "locked",
        stars > 0 ? "cleared" : "",
        isBoss ? "boss" : "",
        op.id === selOp.id ? "selected" : "",
        op.id === currentOp.id && stars === 0 ? "current" : "",
      ].join(" ");
      const starStr = [1, 2, 3].map((s) => `<i class="${s <= stars ? "on" : ""}">${ic("star")}</i>`).join("");
      const pinGlyph = !unlocked ? ic("lock") : isBoss ? ic("crown") : stars > 0 ? ic("check") : `<span>${op.index}</span>`;
      return `
        <button type="button" class="${cls}" style="left:${p.x}%;top:${p.y}%" data-map-op="${op.id}" aria-label="${esc(op.title)}${unlocked ? "" : " (locked)"}">
          <span class="pin">${pinGlyph}</span>
          <span class="tag">${isBoss ? "Final" : `Op ${op.index}`}${unlocked ? `<span class="stars">${starStr}</span>` : ""}</span>
        </button>`;
    }).join("");

    const selUnlocked = selOp.index <= unlockedIdx;
    const selStars = profile.data.campaignStars[selOp.id] || 0;
    const selBoss = selOp.index === CAMPAIGN_MISSIONS.length;
    const selArena = ARENAS[selOp.arenaId] || ARENAS.redrock_rift;
    const enemyChips = (selOp.enemies || [])
      .map((en) => `<span class="ck-unit">${ic("skull")}${esc(en.name)} <em>${esc(CLASS_LABEL[en.chassis] || en.chassis || "Tank")} · ${esc(en.difficulty || "")}</em></span>`)
      .join("");
    const allyChips = (selOp.allies || []).map((al) => `<span class="ck-unit ally">${ic("shield")}${esc(al.name)}</span>`).join("");
    const briefCard = `
      <aside class="ck-war-brief ${selBoss ? "boss" : ""}" data-brief-op="${selOp.id}">
        <div class="ck-brief-top">
          <span class="ck-kicker">${esc(selArena.name)}${selBoss ? " · Final operation" : ` · Operation ${selOp.index}`}</span>
          <span class="ck-stars">${[1, 2, 3].map((s) => `<i class="${s <= selStars ? "on" : ""}">${ic("star")}</i>`).join("")}</span>
        </div>
        <h3>${esc(selOp.title)}</h3>
        <p>${esc(selOp.briefing)}</p>
        <div class="ck-brief-units">${enemyChips}${allyChips}</div>
        <div class="ck-brief-stats">
          <div><span class="ck-label">Reward</span><b class="ok">+${selOp.rewardGold}G</b></div>
          <div><span class="ck-label">Repairs if lost</span><b class="bad">-${selOp.repairStake}G</b></div>
          <div><span class="ck-label">Par</span><b>${selOp.parTurns || 5} turns</b></div>
          <div><span class="ck-label">Wind</span><b>${selOp.windFixed != null ? `${selOp.windFixed} m/s` : "Variable"}</b></div>
        </div>
        <button type="button" class="ck-btn ${selUnlocked ? "ck-btn--primary" : ""} ck-btn--lg ck-brief-go" data-start-op="${selOp.id}" ${selUnlocked ? "" : "disabled"}>
          ${selUnlocked ? `${ic("play")}<span>${selStars > 0 ? "Replay operation" : "Launch operation"}</span>` : `${ic("lock")}<span>Clear operation ${selOp.index - 1} first</span>`}
        </button>
        <span class="ck-fine">Tap a pin to read the briefing. Double-tap an open pin to launch.</span>
      </aside>`;

    const contractCards = MUTATOR_CONTRACTS.map((ct) => {
      const arena = ARENAS[ct.arenaId] || ARENAS.redrock_rift;
      return `
        <div class="ck-contract-card" data-contract-card="${ct.id}">
          <div class="ck-contract-top"><span class="ck-kicker">${esc(arena.name)} · ×${ct.goldMult} gold</span><b class="ok">+${ct.rewardGold}G</b></div>
          <h4>${esc(ct.title)}</h4>
          <p>${esc(ct.briefing)}</p>
          <button type="button" class="ck-btn ck-btn--brass" data-start-contract="${ct.id}">${ic("play")}<span>Take contract</span></button>
        </div>`;
    }).join("");

    this.root.innerHTML = `
      <div class="ck-modal ck-modal--wide" data-screen="campaign">
        <div class="ck-sheet ck-sheet--campaign" data-panel="campaign">
          <header class="ck-screen-head">
            <button type="button" class="ck-icon-btn ck-back" id="ck-camp-back" aria-label="Back to main menu">${ic("back")}</button>
            <div><span class="ck-kicker">Campaign</span><h2 class="ck-screen-title">Conquest of the Crater Kings</h2></div>
            <span class="ck-chip ck-chip--gold ck-head-gold">${ic("coin")}<b>${gold}</b>G</span>
            <button type="button" class="ck-btn ck-head-btn" id="ck-camp-armory">${ic("garage")}<span>Garage</span></button>
          </header>
          <div class="ck-war-map-layout">
            <div class="ck-war-map-stage" id="ck-war-map">
              <img src="./assets/ui/campaign_world_map.jpg" alt="Campaign world map" draggable="false" />
              <svg class="ck-war-map-routes" viewBox="0 0 160 90" preserveAspectRatio="none">${routes}</svg>
              <div class="ck-map-region" style="left:22%">Redrock Rift</div>
              <div class="ck-map-region" style="left:52%">Glacier Bastion</div>
              <div class="ck-map-region" style="left:81%;top:auto;bottom:4%">Basalt Caldera</div>
              ${nodes}
            </div>
            ${briefCard}
          </div>
          <section class="ck-contracts">
            <h3 class="ck-sec-title">${ic("bolt")} Contracts <small>bigger rewards, special rules</small></h3>
            <div class="ck-contract-grid">${contractCards}</div>
          </section>
        </div>
      </div>
    `;

    this.root.querySelectorAll("[data-start-op]").forEach((b) => {
      b.onclick = () => this.cb.onStartCampaignOp?.(b.dataset.startOp);
    });
    this.root.querySelectorAll("[data-map-op]").forEach((b) => {
      b.onclick = () => {
        const now = performance.now();
        const last = this._lastPinClick;
        this._lastPinClick = { id: b.dataset.mapOp, t: now };
        if (last && last.id === b.dataset.mapOp && now - last.t < 380) {
          const op = CAMPAIGN_MISSIONS.find((o) => o.id === b.dataset.mapOp);
          if (op && op.index <= unlockedIdx) this.cb.onStartCampaignOp?.(op.id);
          return;
        }
        if (this.selectedCampaignOpId === b.dataset.mapOp) return;
        this.selectedCampaignOpId = b.dataset.mapOp;
        this.showCampaign(profile);
      };
    });
    this.root.querySelectorAll("[data-start-contract]").forEach((b) => {
      b.onclick = () => this.cb.onStartContract?.(b.dataset.startContract);
    });
    this.root.querySelector("#ck-camp-armory").onclick = () => this.cb.onOpenArmory?.();
    this.root.querySelector("#ck-camp-back").onclick = () => this.cb.onBackToMenu();
    this._bindSoundFeedback();
  }

  // ── Invite + lobby ──────────────────────────────────────────────────────────

  _codeTiles(code) {
    return `<span class="ck-code-tiles" aria-label="Room code ${esc(code)}">${String(code)
      .split("")
      .map((c) => `<span>${esc(c)}</span>`)
      .join("")}</span>`;
  }

  showInviteJoinPrompt(roomCode, defaultName, errorMsg = "") {
    this.screen = "invite_prompt";
    this.root.innerHTML = `
      <div class="ck-modal" data-screen="invite-prompt">
        <div class="ck-sheet ck-sheet--narrow ck-center">
          <span class="ck-kicker">You're invited</span>
          <h2 class="ck-screen-title">Join room</h2>
          ${this._codeTiles(roomCode)}
          ${errorMsg ? `<div class="ck-error" role="alert">${esc(errorMsg)}</div>` : ""}
          <label class="ck-callsign ck-callsign--block">
            <span class="ck-label">Your callsign</span>
            <input class="ck-input" id="ck-invite-name" maxlength="16" autocomplete="off" spellcheck="false" value="${esc(defaultName || "Commander")}" />
          </label>
          <div class="ck-btn-row">
            <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-invite-go">${ic("play")}<span>Join ${esc(roomCode)}</span></button>
            <button type="button" class="ck-btn ck-btn--lg" id="ck-invite-cancel">Main menu</button>
          </div>
        </div>
      </div>
    `;
    const input = this.root.querySelector("#ck-invite-name");
    const go = () => {
      const nm = input && input.value.trim() ? input.value.trim().slice(0, 16) : "Commander";
      this.cb.onJoinRoom(roomCode, nm);
    };
    this.root.querySelector("#ck-invite-go").onclick = go;
    this.root.querySelector("#ck-invite-cancel").onclick = () => this.cb.onBackToMenu();
    if (input) {
      input.onkeydown = (e) => {
        if (e.key === "Enter") go();
      };
      if (!isTouchUi()) setTimeout(() => input.focus(), 20);
    }
    this._bindSoundFeedback();
  }

  showRoomLobby(lobbyState, myPeerId) {
    this.screen = "lobby";
    const isHost = lobbyState.hostPeerId === myPeerId;
    const seats = lobbyState.seats || [];
    const inviteUrl = `${location.origin}${location.pathname}?room=${encodeURIComponent(lobbyState.roomCode)}`;
    const modeInfo = modesForCount(seats.length);
    const availModes = lobbyState.availableModes || modeInfo.available;

    const arenaBtns = ARENA_ORDER.map(
      (id) =>
        `<button type="button" class="ck-arena-chip ${lobbyState.arenaId === id ? "active-pill" : ""}" aria-pressed="${lobbyState.arenaId === id}" ${isHost ? `data-lob-arena="${id}"` : "disabled"}><span class="ck-swatch" style="background:${ARENA_SWATCH[id] || ARENA_SWATCH.redrock_rift}"></span>${esc(ARENAS[id].name)}</button>`
    ).join("");

    const modeBtns = availModes
      .map((mId) => {
        const label =
          mId === "team_3v3" && seats.filter((s) => s.kind === "human").length === 5 ? "3v3 (+1 seat)" : MODES[mId]?.label || mId;
        return `<button type="button" class="ck-seg-btn ${lobbyState.modeId === mId ? "active-pill" : ""}" aria-pressed="${lobbyState.modeId === mId}" ${isHost ? `data-lob-mode="${mId}"` : "disabled"}>${esc(label)}</button>`;
      })
      .join("");

    const isTeamMode = MODES[lobbyState.modeId]?.teams;
    const seatCards = seats
      .map((s, idx) => {
        const isMe = s.peerId === myPeerId;
        const team = TEAM_META[s.team % 2];
        const teamBadge = isTeamMode
          ? `<button type="button" class="ck-team-btn" style="--tc:${team.colorHex}" ${isHost || isMe ? `data-swap-team="${idx}"` : "disabled"} title="Switch team">${esc(team.name)}</button>`
          : "";
        const filled = s.kind === "bot";
        const fillControls =
          filled && isHost
            ? `<label class="ck-skill"><span class="ck-label">Skill</span><select class="ck-input ck-select" data-bot-diff="${idx}" aria-label="Skill">
                <option value="easy" ${s.difficulty === "easy" ? "selected" : ""}>Easy</option>
                <option value="normal" ${s.difficulty === "normal" ? "selected" : ""}>Normal</option>
                <option value="hard" ${s.difficulty === "hard" ? "selected" : ""}>Hard</option>
              </select></label>
              <button type="button" class="ck-icon-btn ck-icon-btn--danger" data-remove-bot="${idx}" aria-label="Remove ${esc(s.name)}" title="Remove">${ic("close")}</button>`
            : "";
        const status = filled
          ? `<span class="ck-status ok">${ic("check")} Ready · ${esc((s.difficulty || "normal").replace(/^./, (c) => c.toUpperCase()))}</span>`
          : s.connected === false
          ? `<span class="ck-status bad">Reconnecting…</span>`
          : s.ready || s.peerId === lobbyState.hostPeerId
          ? `<span class="ck-status ok">${ic("check")} Ready</span>`
          : `<span class="ck-status wait">Not ready</span>`;
        return `
          <div class="ck-seat ${isMe ? "me" : ""}" data-seat-idx="${idx}" style="--tc:${isTeamMode ? team.colorHex : "#f2c46b"}">
            <div class="ck-seat-main">
              <b class="ck-seat-name">${s.peerId === lobbyState.hostPeerId ? ic("crown", "ck-host-ic") : ""}${esc(s.name)}${isMe ? ` <em>you</em>` : ""}</b>
              ${status}
            </div>
            <div class="ck-seat-ctl">${teamBadge}${fillControls}</div>
          </div>`;
      })
      .join("");
    const empty = Math.max(0, 6 - seats.length);
    const openSlots = Array.from({ length: empty })
      .map((_, i) =>
        i === 0 && isHost
          ? `<button type="button" class="ck-seat ck-seat--open ck-seat--add" id="ck-lob-addbot">${ic("userplus")}<span><b>Add player</b><small>Fill this seat now, or wait for a friend to join</small></span></button>`
          : `<div class="ck-seat ck-seat--open"><span class="ck-fine">Open seat</span></div>`
      )
      .join("");

    const meSeat = seats.find((s) => s.peerId === myPeerId);
    const allHumansReady = seats
      .filter((s) => s.kind === "human" && s.connected !== false && s.peerId !== lobbyState.hostPeerId)
      .every((s) => s.ready);
    const canStart = isHost && seats.length >= 2 && allHumansReady;

    this.root.innerHTML = `
      <div class="ck-modal" data-screen="lobby" data-net="lobby">
        <div class="ck-sheet ck-sheet--lobby">
          <header class="ck-lobby-head">
            <div>
              <span class="ck-kicker">Private room · ${seats.length}/6 players</span>
              <div class="ck-room-code" data-net-code aria-label="Room code ${esc(lobbyState.roomCode)}">${this._codeTiles(lobbyState.roomCode)}</div>
            </div>
            <div class="ck-invite">
              <input class="ck-input ck-invite-url" id="ck-invite-url" readonly value="${esc(inviteUrl)}" aria-label="Invite link" />
              <div class="ck-btn-row">
                <button type="button" class="ck-btn ck-btn--brass" id="ck-copy-link">${ic("link")}<span>Copy invite link</span></button>
                <button type="button" class="ck-btn" id="ck-copy-code">${ic("copy")}<span>Copy code</span></button>
              </div>
            </div>
          </header>

          <div class="ck-lobby-opts">
            <div class="ck-opt"><span class="ck-label">Arena</span><div class="ck-arena-chips">${arenaBtns}</div></div>
            <div class="ck-opt"><span class="ck-label">Mode</span><div class="ck-seg ck-seg--wrap">${modeBtns}</div></div>
            ${
              isTeamMode
                ? `<div class="ck-opt"><span class="ck-label">Friendly fire</span><button type="button" class="ck-switch ${lobbyState.friendlyFire ? "on active-pill" : ""}" role="switch" aria-checked="${!!lobbyState.friendlyFire}" ${isHost ? 'id="ck-lob-ff"' : "disabled"}><span class="ck-switch-knob"></span><span>${lobbyState.friendlyFire ? "On" : "Off"}</span></button></div>`
                : ""
            }
          </div>

          <div class="ck-seat-grid ck-seat-list">${seatCards}${openSlots}</div>

          <footer class="ck-lobby-foot">
            <button type="button" class="ck-btn ck-btn--danger" id="ck-lob-leave">${ic("back")}<span>Leave room</span></button>
            <div class="ck-btn-row">
              ${
                !isHost && meSeat
                  ? `<button type="button" class="ck-btn ${meSeat.ready ? "" : "ck-btn--ok"} ck-btn--lg" id="ck-lob-ready">${meSeat.ready ? "Not ready" : `${ic("check")}<span>Ready</span>`}</button>`
                  : ""
              }
              ${
                isHost
                  ? `<button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-lob-start" ${canStart ? "" : "disabled"}>${
                      seats.length < 2 ? "Waiting for players" : allHumansReady ? `${ic("play")}<span>Start battle</span>` : "Waiting for ready"
                    }</button>`
                  : `<span class="ck-fine">The host starts the battle.</span>`
              }
            </div>
          </footer>
          ${lobbyState.notice ? `<div class="ck-notice">${esc(lobbyState.notice)}</div>` : ""}
        </div>
      </div>
    `;

    const flash = (btn, text) => {
      const old = btn.innerHTML;
      btn.innerHTML = `${ic("check")}<span>${text}</span>`;
      setTimeout(() => {
        if (btn.isConnected) btn.innerHTML = old;
      }, 1400);
    };
    const copyBtn = this.root.querySelector("#ck-copy-link");
    if (copyBtn) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(inviteUrl).catch(() => {});
        flash(copyBtn, "Link copied");
      };
    }
    const copyCode = this.root.querySelector("#ck-copy-code");
    if (copyCode) {
      copyCode.onclick = () => {
        navigator.clipboard?.writeText(lobbyState.roomCode).catch(() => {});
        flash(copyCode, "Copied");
      };
    }

    this.root.querySelector("#ck-lob-leave").onclick = () => this.cb.onLeaveRoom();
    const addBot = this.root.querySelector("#ck-lob-addbot");
    if (addBot) addBot.onclick = () => this.cb.onLobbyAction({ action: "add_bot" });
    const readyB = this.root.querySelector("#ck-lob-ready");
    if (readyB) readyB.onclick = () => this.cb.onLobbyAction({ action: "toggle_ready" });
    const startB = this.root.querySelector("#ck-lob-start");
    if (startB) startB.onclick = () => this.cb.onLobbyAction({ action: "start_match" });
    const ffB = this.root.querySelector("#ck-lob-ff");
    if (ffB) ffB.onclick = () => this.cb.onLobbyAction({ action: "set_ff", friendlyFire: !lobbyState.friendlyFire });

    this.root.querySelectorAll("[data-lob-arena]").forEach((b) => {
      b.onclick = () => this.cb.onLobbyAction({ action: "set_arena", arenaId: b.dataset.lobArena });
    });
    this.root.querySelectorAll("[data-lob-mode]").forEach((b) => {
      b.onclick = () => this.cb.onLobbyAction({ action: "set_mode", modeId: b.dataset.lobMode });
    });
    this.root.querySelectorAll("[data-swap-team]").forEach((b) => {
      b.onclick = () => this.cb.onLobbyAction({ action: "swap_team", seatIndex: Number(b.dataset.swapTeam) });
    });
    this.root.querySelectorAll("[data-remove-bot]").forEach((b) => {
      b.onclick = () => this.cb.onLobbyAction({ action: "remove_bot", seatIndex: Number(b.dataset.removeBot) });
    });
    this.root.querySelectorAll("[data-bot-diff]").forEach((sel) => {
      sel.onchange = () =>
        this.cb.onLobbyAction({ action: "set_bot_diff", seatIndex: Number(sel.dataset.botDiff), difficulty: sel.value });
    });
    this._bindSoundFeedback();
  }

  // ── Canyon storm (end-game pressure) ────────────────────────────────────────

  /**
   * Persistent storm meter. `info` is the sim's pressure info
   * ({ active, phase: "calm"|"warning"|"storm", stage, startsAfter, unit, dmgPct, nextDmgPct, shellBoostPct, message })
   * or null to clear. Re-renders only the meter, never the whole HUD.
   */
  setPressureState(info) {
    this._pressure = info || null;
    const host = this.root.querySelector("#ck-storm-meter");
    if (host) host.outerHTML = this._stormMeterHtml(this._volleyIndex || 0);
    const hud = this.root.querySelector(".ck-hud");
    if (hud) this._applyStormClass(hud);
  }

  clearPressure() {
    this._pressure = null;
    this._pressureKey = "";
    this._lastPressureStage = 0;
    const b = document.getElementById("ck-pressure-banner");
    if (b) b.remove();
  }

  /** Big escalating banner. Called automatically when the storm phase/stage changes; main.js may also call it. */
  showPressureBanner(info = {}) {
    const stage = Math.max(0, info.stage || 0);
    const warning = info.phase === "warning" || stage === 0;
    const total = STORM_STAGES;
    const unit = info.unit || "volley";
    const title = warning ? "A storm is coming" : "The canyon is closing in";
    let detail = "";
    const boost = info.shellBoostPct > 0 ? ` Shells hit ${info.shellBoostPct}% harder.` : "";
    if (warning) detail = `Last calm ${unit}. Then a storm sweeps in from the canyon rim. Stay on the calmer, clearer ground.`;
    else detail = `Tanks caught out in the storm lose ${info.dmgPct || 0}% hull or more each ${unit}. Head for the calmer, clearer ground.${boost}`;

    let el = document.getElementById("ck-pressure-banner");
    if (!el) {
      el = document.createElement("div");
      el.id = "ck-pressure-banner";
      el.setAttribute("role", "alert");
      (this.labelsEl || document.body).appendChild(el);
    }
    el.className = `ck-pressure-banner ${warning ? "warning" : `stage-${stormSeverity(stage)}`}`;
    const pips = Array.from({ length: total })
      .map((_, i) => `<i class="${i < stage ? "on" : ""}"></i>`)
      .join("");
    el.innerHTML = `
      <div class="ck-pb-icon">${ic("storm")}</div>
      <div class="ck-pb-text">
        <span class="ck-pb-kicker">${warning ? "Warning" : `Storm stage ${stage}`}</span>
        <strong>${esc(title)}</strong>
        <span class="ck-pb-detail">${esc(detail)}</span>
        <span class="ck-pb-pips">${pips}</span>
      </div>`;
    el.classList.remove("show");
    void el.offsetWidth;
    el.classList.add("show");
    clearTimeout(this._pbTimer);
    this._pbTimer = setTimeout(() => {
      if (el.isConnected) el.classList.remove("show");
    }, 3600);
    if (!warning) this._impactPulse(0.4 + stage * 0.1);
  }

  _stormMeterHtml(volleyIndex) {
    const p = this._pressure;
    if (!p) return `<div id="ck-storm-meter" class="ck-storm" hidden></div>`;
    const total = 6; // meter shows severity in 6 steps
    const stage = p.stage || 0;
    const unit = p.unit || "volley";
    const after = p.startsAfter || 0;
    let label;
    let cls;
    if (p.phase === "storm" || p.active) {
      cls = `storm stage-${stormSeverity(stage)}`;
      label = `Storm ${stage} · −${p.dmgPct || 0}%<span class="ck-storm-more"> hull</span>`;
    } else if (p.phase === "warning") {
      cls = "warning";
      label = `Storm next<span class="ck-storm-more"> ${unit}</span>`;
    } else {
      const left = Math.max(1, after - (volleyIndex || 0) + 1);
      cls = "calm";
      label = `Storm in ${left}<span class="ck-storm-more"> ${unit}${left === 1 ? "" : "s"}</span>`;
    }
    const sev = stormSeverity(stage);
    const segs = Array.from({ length: total })
      .map((_, i) => `<i class="${i < sev ? "on" : ""}"></i>`)
      .join("");
    return `<div id="ck-storm-meter" class="ck-storm ${cls}" data-hud-el="storm" role="status" title="Canyon storm: after ${after} ${unit}s a storm closes in from the rim. Tanks caught out in it lose hull each ${unit}.">
      ${ic("storm")}<span class="ck-storm-label">${label}</span><span class="ck-storm-segs">${segs}</span>
    </div>`;
  }

  _applyStormClass(hud) {
    const p = this._pressure;
    const st = p && (p.active || p.phase === "storm") ? stormSeverity(p.stage || 1) : 0;
    hud.dataset.storm = String(st);
  }

  _ingestPressure(simState) {
    const p = simState && simState.pressure;
    if (!p) return;
    this._pressure = p;
    if (simState.phase !== "planning") return;
    const key = p.phase === "warning" ? `warn:${simState.volleyIndex}` : p.phase === "storm" || p.active ? `storm:${p.stage}` : "";
    if (key && key !== this._pressureKey) {
      this._pressureKey = key;
      // Defer one frame so the banner lands over the fresh HUD.
      requestAnimationFrame(() => this.showPressureBanner(p));
    }
  }

  // ── In-match HUD ────────────────────────────────────────────────────────────

  _boardHtml(simState, mode, mySeat, goldBalance, headerTag) {
    const tanks = simState.tanks || [];
    const plate = (t, { right = false, active = false } = {}) => {
      const pct = Math.max(0, Math.min(100, (t.hp / (t.maxHp || 100)) * 100));
      return `<div class="ck-plate ${t.seat === mySeat ? "me" : ""} ${t.alive ? "" : "dead"} ${active ? "active" : ""} ${right ? "right" : ""}" style="--tc:${t.colorHex}">
        <div class="ck-plate-row"><span class="ck-plate-name">${esc(t.name)}</span>${t.seat === mySeat ? `<em class="ck-you">you</em>` : ""}${t.shieldActive ? `<span class="ck-plate-shield" title="Shield">${ic("shield")}</span>` : ""}<span class="ck-plate-hp">${t.alive ? t.hp : ic("skull")}</span></div>
        <div class="ck-bar"><div class="ck-bar-fill ${pct <= 30 ? "low" : ""}" style="width:${pct.toFixed(1)}%"></div></div>
      </div>`;
    };
    let body = "";
    if (mode.teams) {
      const teamRow = (team) => {
        const list = tanks.filter((t) => t.team === team);
        const hp = list.filter((t) => t.alive).reduce((s, t) => s + t.hp, 0);
        const max = list.reduce((s, t) => s + (t.maxHp || 100), 0) || 1;
        const pct = Math.max(0, Math.min(100, (hp / max) * 100));
        const mine = mySeat != null && tanks[mySeat] && tanks[mySeat].team === team;
        const pips = list.map((t) => `<i class="${t.alive ? "on" : ""}" title="${esc(t.name)}"></i>`).join("");
        return `<div class="ck-plate ck-plate--team ${mine ? "me" : ""}" style="--tc:${TEAM_META[team].colorHex}">
          <div class="ck-plate-row"><span class="ck-plate-name">${esc(TEAM_META[team].name)}</span>${mine ? `<em class="ck-you">your team</em>` : ""}<span class="ck-alive-pips">${pips}</span><span class="ck-plate-hp">${hp}</span></div>
          <div class="ck-bar"><div class="ck-bar-fill" style="width:${pct.toFixed(1)}%"></div></div>
        </div>`;
      };
      body = teamRow(0) + teamRow(1);
    } else if (tanks.length > 2) {
      const sorted = [...tanks].sort((a, b) => (b.alive ? 1 : 0) - (a.alive ? 1 : 0) || b.hp - a.hp);
      body = `<div class="ck-ffa">${sorted.map((t) => plate(t)).join("")}</div>`;
    } else {
      const alt = mode.turnType === "alternating";
      body = tanks.map((t) => plate(t, { active: alt && simState.phase === "planning" && simState.activeSeat === t.seat })).join("");
    }
    return `<section class="ck-board" data-hud-el="topbar">
      <div class="ck-board-head"><span class="ck-board-mode">${esc(headerTag)}</span>${goldBalance != null ? `<span class="ck-chip ck-chip--gold ck-chip--xs">${ic("coin")}<b>${goldBalance}</b>G</span>` : ""}</div>
      ${body}
    </section>`;
  }

  renderMatchHUD(ctx) {
    this.screen = "playing";
    const {
      simState,
      mySeat,
      localDraft,
      secsLeft,
      subPhaseLabel,
      tutorialBanner,
      replayActive,
      roomCode,
      cameraPresetLabel,
      sniperActive,
      fullMapActive,
      pointerLocked,
      pipActive,
      goldBalance,
      unlockedWeapons,
      campaignTitle,
    } = ctx;

    const mode = MODES[simState.modeId] || MODES.solo;
    const me = mySeat != null ? simState.tanks[mySeat] : null;
    this._mySeat = mySeat;
    this._myTeam = me ? me.team : null;
    this._modeId = simState.modeId;
    this._volleyIndex = simState.volleyIndex;
    this._ingestPressure(simState);
    const touch = isTouchUi();
    const isActing = me && me.alive && simState.phase === "planning" && simState.actingSeats.includes(mySeat);
    const isSpectator = me && !me.alive && simState.phase !== "ended";

    const wVec = simState.windVec || {
      wx: simState.wind || 0,
      wz: 0,
      speed: Math.abs(simState.wind || 0),
      dirDeg: (simState.wind || 0) >= 0 ? 0 : 180,
    };
    const wCalm = wVec.speed < 0.2;
    const wText = wCalm ? "Calm" : `${wVec.speed.toFixed(1)} m/s`;

    const headerTag = campaignTitle || `${mode.label}${roomCode ? ` · Room ${roomCode}` : ""}`;
    const unit = mode.turnType === "alternating" ? "Round" : "Volley";
    const roundLabel = `${unit} ${simState.volleyIndex || 1}`;

    let phaseMain;
    let phaseSub = "";
    if (subPhaseLabel) {
      phaseMain = PHASE_COPY[subPhaseLabel] || subPhaseLabel;
    } else if (simState.phase === "planning") {
      if (isActing) {
        phaseMain = simState.modeId === "passplay" ? `${me.name}'s turn` : "Your turn";
        phaseSub = touch ? "Drag to aim · press FIRE" : "Aim with the mouse · click to fire";
      } else if (mode.turnType === "alternating") {
        phaseMain = `${simState.tanks[simState.activeSeat]?.name || "Rival"}'s turn`;
      } else if (me && me.alive && simState.actingSeats.includes(mySeat) && localDraft && localDraft.locked) {
        phaseMain = "Locked in";
        phaseSub = "Waiting for the other players";
      } else {
        phaseMain = "Waiting for the volley";
      }
    } else {
      phaseMain = "Shells in flight";
    }

    let adjustHint = "";
    let hintTone = "";
    if (isActing && me && me.lastShotOutcome && me.lastShotOutcome.status !== "out_of_bounds") {
      const out = me.lastShotOutcome;
      if (out.status === "hit") {
        adjustHint = `Last shot hit for ${out.damage} damage. Check the wind (${wText}) and fire again.`;
        hintTone = "good";
      } else {
        const absR = Math.abs(out.rangeError || 0);
        const dirR = (out.rangeError || 0) < 0 ? "SHORT" : "LONG";
        const lat = out.lateralError || 0;
        const absL = Math.abs(lat);
        const latTxt = absL >= 2 ? ` & ${absL.toFixed(1)}m ${lat > 0 ? "RIGHT" : "LEFT"}` : "";
        const rangeFix = touch
          ? dirR === "SHORT"
            ? "Add Power (PWR+) or aim higher"
            : "Less Power (PWR−) or aim lower"
          : dirR === "SHORT"
          ? "Add Power (X or Shift+Wheel Up) or aim higher"
          : "Less Power (Z or Shift+Wheel Down) or aim lower";
        const latFix = absL >= 2 ? ` · Turn turret ${lat > 0 ? "LEFT" : "RIGHT"}` : "";
        adjustHint = `Landed ${absR.toFixed(1)}m ${dirR}${latTxt} — ${rangeFix}${latFix}`;
      }
    } else if (isSpectator) {
      adjustHint = touch
        ? "Your tank is out. Watching the rest of the battle."
        : "Your tank is out. Watching the battle (Q/E or right-drag: orbit · V: camera · G: ping)";
      hintTone = "dim";
    }

    const allowedSet = unlockedWeapons ? new Set(unlockedWeapons) : new Set(["standard", "cluster", "buster"]);
    const availWeapons = WEAPON_ORDER.filter(
      (id) => WEAPONS[id].stage <= (simState.stageCap || 3) && (WEAPONS[id].unlockCost === 0 || allowedSet.has(id))
    );
    const curWep = localDraft ? localDraft.weaponId : "standard";
    const curPwr = localDraft ? localDraft.powerPct ?? 76 : 76;
    const curElev = localDraft ? localDraft.pitchDeg ?? 28 : 28;
    const maxFuel = me ? me.fuelMax || MAX_FUEL_MOVE : MAX_FUEL_MOVE;
    const movedDist = localDraft ? Math.hypot(localDraft.moveDeltaX || 0, localDraft.moveDeltaZ || 0) : 0;
    const fuelPct = Math.max(0, Math.min(100, ((maxFuel - movedDist) / maxFuel) * 100));
    const kitsLeft = me ? me.kitCharges || 0 : 0;
    const locked = !!(localDraft && localDraft.locked);

    if (simState.phase === "planning" && secsLeft != null && secsLeft > this._clockMax - 0.01) this._clockMax = Math.max(5, secsLeft);
    const showClock = simState.phase === "planning" && secsLeft != null;
    const clockFrac = showClock ? Math.max(0, Math.min(1, secsLeft / (this._clockMax || 25))) : 0;
    const RING = 2 * Math.PI * 25;

    let tutorialHtml = "";
    if (tutorialBanner) {
      const m = String(tutorialBanner).match(/^<strong>(.*?)<\/strong>\s*([\s\S]*)$/);
      const head = m ? m[1].replace(/:\s*$/, "") : "Training";
      const bodyHtml = m ? m[2] : tutorialBanner;
      tutorialHtml = `<div class="ck-lesson ck-interactive" data-hud-el="lesson">
        <span class="ck-lesson-ic">${ic("target")}</span>
        <div><b>${head}</b><p>${bodyHtml}</p>${touch ? `<p class="ck-lesson-touch">On a phone or tablet: drag on the battlefield to aim, use the stick to drive, then press FIRE.</p>` : ""}</div>
      </div>`;
    }

    const camTools = `
      <div class="ck-camtools" data-hud-el="camtools">
        <button type="button" class="ck-icon-btn ${fullMapActive ? "active-pill" : ""}" id="ck-btn-fullmap" aria-pressed="${!!fullMapActive}" aria-label="Full map" title="Full map [M]">${ic("map")}<kbd>M</kbd></button>
        <button type="button" class="ck-icon-btn" id="ck-btn-cam-preset" aria-label="Camera: ${esc(cameraPresetLabel || "Chase")}" title="Camera: ${esc(cameraPresetLabel || "Chase")} [V]">${ic("camera")}<kbd>V</kbd></button>
        <button type="button" class="ck-icon-btn ${sniperActive ? "active-pill" : ""}" id="ck-btn-sniper" aria-pressed="${!!sniperActive}" aria-label="Sniper sight" title="Sniper sight [Shift]">${ic("scope")}<kbd>⇧</kbd></button>
        ${touch ? "" : `<button type="button" class="ck-icon-btn ${pointerLocked ? "active-pill" : ""}" id="ck-btn-mouselook" aria-pressed="${!!pointerLocked}" aria-label="Mouse-look" title="Mouse-look [Tab]">${ic("mouse")}<kbd>Tab</kbd></button>`}
      </div>`;

    const dock =
      isActing && localDraft && !replayActive
        ? `
        <div class="ck-move ck-interactive" data-hud-el="move" title="Movement this turn: Colossus 11m · Bastion 16m · Specter 25m (engine upgrades add more)">
          <div class="ck-move-info">
            <span class="ck-label">${ic("move")}${touch ? "Move" : "WASD"}</span>
            <b id="ck-val-fuel" class="ck-num">${Math.max(0, maxFuel - movedDist).toFixed(1)}m</b>
          </div>
          <div class="ck-fuel-track"><div class="ck-fuel-fill" id="ck-fuel-fill" style="width:${fuelPct.toFixed(1)}%"></div></div>
          <button type="button" class="ck-icon-btn ck-undo" id="ck-btn-reset-move" aria-label="Undo move" title="Undo move [R]" ${locked ? "disabled" : ""}>${ic("undo")}<kbd>R</kbd></button>
        </div>
        <div class="ck-arsenal ck-interactive" data-hud-el="dock">
          <div class="ck-weapon-tabs" role="group" aria-label="Weapons">
            ${availWeapons
              .map((wid) => {
                const cd = (me && me.weaponCooldowns && me.weaponCooldowns[wid]) || 0;
                const cdTitle = cd > 0 ? ` — reloading: ready in ${cd} turn${cd > 1 ? "s" : ""}` : WEAPONS[wid].cooldownTurns ? ` — ${WEAPONS[wid].cooldownTurns}-turn reload after firing` : "";
                return `<button type="button" class="ck-weapon-btn ${curWep === wid ? "active" : ""} ${cd > 0 ? "on-cooldown" : ""}" data-wep="${wid}" data-cd="${cd}" aria-pressed="${curWep === wid}" aria-label="${esc(WEAPONS[wid].name)}${cd > 0 ? `, reloading ${cd}` : ""}" title="${esc(WEAPONS[wid].name + " — " + WEAPONS[wid].role + cdTitle)}" ${locked || cd > 0 ? "disabled" : ""}>
                  <kbd class="ck-wep-key">${WEAPONS[wid].key}</kbd>
                  ${weaponIcon(wid)}
                  <span class="ck-wep-name">${esc(WEAPONS[wid].shortName)}</span>
                  ${cd > 0 ? `<span class="ck-cd-pill">${cd}</span>` : ""}
                </button>`;
              })
              .join("")}
          </div>
          ${
            this.cb.isKitAllowed?.()
              ? `<div class="ck-kits">
                   <button type="button" class="ck-kit-btn" id="ck-btn-kit-repair" aria-label="Repair kit, ${kitsLeft} left" title="Repair +30% hull [H] (${kitsLeft} left)" ${kitsLeft <= 0 || me.hp >= me.maxHp || locked ? "disabled" : ""}>${ic("wrench")}<span class="ck-kit-count">${kitsLeft}</span><kbd>H</kbd></button>
                   <button type="button" class="ck-kit-btn ${me.shieldActive ? "active-pill" : ""}" id="ck-btn-kit-shield" aria-label="Shield" title="Shield −55% damage [F]" ${kitsLeft <= 0 || me.shieldActive || locked ? "disabled" : ""}>${ic("shield")}<kbd>F</kbd></button>
                 </div>`
              : ""
          }
        </div>
        <div class="ck-power ck-interactive" id="ck-pwr-pod" data-hud-el="power" role="slider" aria-label="Launch power" aria-valuemin="15" aria-valuemax="100" aria-valuenow="${Math.round(curPwr)}" title="Click or scroll to set power (Z / X, Shift+Wheel)">
          <div class="ck-power-read">
            <span class="ck-label">Power</span>
            <b id="ck-val-pwr" class="ck-num">${Math.round(curPwr)}%</b>
            <span id="ck-val-elev" class="ck-elev ck-num">${Math.round(curElev)}° elev</span>
          </div>
          <div class="ck-power-track"><div class="ck-power-fill" id="ck-pwr-fill" style="--p:${(curPwr / 100).toFixed(3)}"></div><div class="ck-power-ticks"></div></div>
        </div>
        <div class="ck-fire-wrap ck-interactive" data-hud-el="fire">
          ${mode.teams && roomCode ? `<button type="button" class="ck-icon-btn" id="ck-btn-ping" aria-label="Ping for allies" title="Ping for allies [G]">${ic("ping")}<kbd>G</kbd></button>` : ""}
          <button type="button" class="ck-fire-btn ${locked ? "locked" : ""}" id="ck-btn-lock" ${locked ? "disabled" : ""}>
            ${locked ? `${ic("check")}<span>Locked in</span>` : `${ic("fire")}<span>Fire</span><small>Click · Space</small>`}
          </button>
        </div>`
        : "";

    this.root.innerHTML = `
      <div class="ck-hud ${touch ? "touch" : ""} ${replayActive ? "replaying" : ""}" data-screen="playing">
        ${sniperActive ? `<div class="ck-sniper-overlay"><div class="ck-sniper-ring"></div></div>` : ""}
        ${pointerLocked && !sniperActive ? `<div class="ck-shooter-reticle"></div>` : ""}
        ${pipActive ? `<div class="ck-pip-frame"><span class="ck-pip-badge">Shell cam</span></div>` : ""}
        ${replayActive ? `<div class="ck-letterbox top"></div><div class="ck-letterbox bottom"></div>` : ""}
        <div class="ck-storm-edge" aria-hidden="true"></div>

        ${this._boardHtml(simState, mode, mySeat, goldBalance, headerTag)}

        <div class="ck-hud-center">
          <section class="ck-turn ${isActing ? "mine" : ""}" data-hud-el="turn">
            ${
              showClock
                ? `<div class="ck-clock ${secsLeft <= 4 ? "urgent" : ""}" role="timer" aria-label="Time left">
                    <svg viewBox="0 0 60 60" aria-hidden="true"><circle cx="30" cy="30" r="25" class="ck-clock-bg"/><circle cx="30" cy="30" r="25" class="ck-clock-ring" id="ck-clock-ring" style="stroke-dasharray:${RING.toFixed(1)};stroke-dashoffset:${(RING * (1 - clockFrac)).toFixed(1)}"/></svg>
                    <b id="ck-clock-val" class="ck-num">${Math.ceil(secsLeft)}</b>
                  </div>`
                : ""
            }
            <div class="ck-turn-text">
              <span class="ck-round">${esc(roundLabel)}</span>
              <b class="ck-phase">${esc(phaseMain)}</b>
              ${phaseSub ? `<small class="ck-phase-sub">${esc(phaseSub)}</small>` : ""}
            </div>
          </section>
          <div class="ck-hud-chips">
            <div class="ck-wind ${wCalm ? "calm" : ""}" data-hud-el="wind" title="Wind">
              <span class="ck-wind-arrow" style="transform:rotate(${wCalm ? 0 : wVec.dirDeg || 0}deg)">${wCalm ? ic("wind") : `<svg class="ck-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h15M13 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`}</span>
              <span class="ck-wind-label">Wind</span><b class="ck-num">${esc(wText)}</b>
            </div>
            ${this._stormMeterHtml(simState.volleyIndex)}
          </div>
        </div>

        <div class="ck-hud-right">
          <div class="ck-hud-actions">
            ${camTools}
            <button type="button" class="ck-icon-btn ck-pause-btn" id="ck-btn-pause" data-hud-el="pause" aria-label="Pause" title="Pause [Esc]">${ic("pause")}</button>
          </div>
          <div class="ck-minimap ck-interactive" id="ck-radar-box" data-hud-el="minimap" title="Tap the map to turn toward that spot">
            <svg id="ck-radar-svg" viewBox="0 0 128 128" aria-hidden="true"></svg>
          </div>
          <div class="ck-feed" id="ck-hud-feed" data-hud-el="feed" aria-live="polite"></div>
        </div>

        ${tutorialHtml}

        ${
          replayActive
            ? `<div class="ck-replay-bar ck-interactive" data-hud-el="replay">
                <span class="ck-rec"><i></i>Replay</span>
                <span class="ck-replay-title">Last volley</span>
                <button type="button" class="ck-btn ck-btn--sm" id="ck-skip-replay">Skip <kbd>Space</kbd></button>
              </div>`
            : ""
        }

        <div class="ck-bottom">
          <div class="ck-coach" data-hud-el="coach">
            ${me && me.alive && (me.inRustWater || (me.rust || 0) > 0.01) && !replayActive ? rustMeterHtml(me) : ""}
            ${adjustHint && !replayActive ? `<div class="ck-adjust-hint ${hintTone}">${esc(adjustHint)}</div>` : ""}
          </div>
          <div class="ck-dock">${dock}</div>
        </div>
      </div>
    `;

    const hud = this.root.querySelector(".ck-hud");
    this._applyStormClass(hud);
    this._syncHudFeed(false);
    this._wireMatchHudEvents(isActing, localDraft);
    this._bindSoundFeedback();
    this._layoutHudBands(hud);
  }

  /** Measures the top HUD band once per HUD render and publishes it as CSS variables for the phone layouts
   *  (turn card under the scoreboard, coach / feed / storm banner under the band) and for world-tag clamping. */
  _layoutHudBands(hud) {
    if (!hud) return;
    const vh = window.innerHeight || 720;
    const board = hud.querySelector(".ck-board");
    const boardBottom = board ? board.getBoundingClientRect().bottom : 0;
    hud.style.setProperty("--board-bottom", `${Math.round(boardBottom + 6)}px`);
    let band = boardBottom;
    for (const sel of [".ck-hud-center", ".ck-minimap", ".ck-hud-actions"]) {
      const el = hud.querySelector(sel);
      if (el) band = Math.max(band, el.getBoundingClientRect().bottom);
    }
    const landscape = document.documentElement.classList.contains("ffg-landscape") && isTouchUi();
    const topBand = Math.round(band + 8);
    hud.style.setProperty("--top-band", `${topBand}px`);
    const coach = hud.querySelector(".ck-coach");
    const coachH = coach && coach.childElementCount ? coach.getBoundingClientRect().height + 6 : 0;
    const lesson = hud.querySelector(".ck-lesson");
    const lessonH = lesson ? lesson.getBoundingClientRect().height + 6 : 0;
    hud.style.setProperty("--feed-top", `${Math.round(landscape ? boardBottom + 6 : topBand + Math.max(coachH, lessonH))}px`);
    if (this.labelsEl) this.labelsEl.style.setProperty("--banner-top", `${topBand + 4}px`);
    document.documentElement.style.setProperty("--ck-hud-band", `${topBand + 4}px`);
    this._tagMinY = Math.min(topBand + 30, vh * 0.45);
  }

  updateClockOnly(secsLeft) {
    const el = this.root.querySelector("#ck-clock-val");
    if (!el) return;
    const s = Math.max(0, Math.ceil(secsLeft));
    if (el.textContent !== String(s)) el.textContent = String(s);
    const clock = el.parentElement;
    if (clock) clock.classList.toggle("urgent", secsLeft <= 4);
    const ring = this.root.querySelector("#ck-clock-ring");
    if (ring) {
      const RING = 2 * Math.PI * 25;
      const frac = Math.max(0, Math.min(1, secsLeft / (this._clockMax || 25)));
      ring.style.strokeDashoffset = (RING * (1 - frac)).toFixed(1);
    }
  }

  updateDraftControlsInPlace(localDraft, maxFuel = MAX_FUEL_MOVE, isCharging = false) {
    if (!localDraft) return;

    const movedDist = Math.hypot(localDraft.moveDeltaX || 0, localDraft.moveDeltaZ || 0);
    const fuelPct = Math.max(0, Math.min(100, ((maxFuel - movedDist) / maxFuel) * 100));
    const fFill = this.root.querySelector("#ck-fuel-fill");
    const fVal = this.root.querySelector("#ck-val-fuel");
    if (fFill) {
      fFill.style.width = `${fuelPct.toFixed(1)}%`;
      fFill.classList.toggle("low", fuelPct < 30);
      fFill.classList.toggle("empty", fuelPct <= 0.5);
    }
    if (fVal) fVal.textContent = `${Math.max(0, maxFuel - movedDist).toFixed(1)}m`;

    const pitch = localDraft.pitchDeg ?? 28;
    const pwr = localDraft.powerPct ?? 76;
    const elevEl = this.root.querySelector("#ck-val-elev");
    const pwrEl = this.root.querySelector("#ck-val-pwr");
    const pFill = this.root.querySelector("#ck-pwr-fill");
    if (elevEl) elevEl.textContent = `${Math.round(pitch)}° elev`;
    if (pwrEl) pwrEl.textContent = `${Math.round(pwr)}%`;
    if (pFill) {
      pFill.style.setProperty("--p", (pwr / 100).toFixed(3));
      pFill.classList.toggle("charging", !!isCharging);
      const pod = pFill.closest("#ck-pwr-pod");
      if (pod) pod.setAttribute("aria-valuenow", String(Math.round(pwr)));
    }
  }

  _syncHudFeed(fresh = false) {
    const box = this.root.querySelector("#ck-hud-feed");
    if (!box) return;
    box.innerHTML = this.combatFeed
      .map(
        (f, i) =>
          `<div class="ck-feed-item ${fresh && i === 0 ? "new" : ""}" style="--accent:${f.accentHex}">${esc(String(f.line).replace(/^[^\w(]+\s*/u, ""))}</div>`
      )
      .join("");
  }

  _wireMatchHudEvents(isActing, localDraft) {
    const q = (s) => this.root.querySelector(s);
    const skipB = q("#ck-skip-replay");
    if (skipB) skipB.onclick = () => this.cb.onSkipReplay();
    const pauseB = q("#ck-btn-pause");
    if (pauseB) pauseB.onclick = () => window.__PAUSE__?.pause?.();
    const fmapB = q("#ck-btn-fullmap");
    if (fmapB) fmapB.onclick = () => this.cb.onToggleFullMap?.();
    const mlookB = q("#ck-btn-mouselook");
    if (mlookB) mlookB.onclick = () => this.cb.onToggleMouselook?.();
    const sniperB = q("#ck-btn-sniper");
    if (sniperB) sniperB.onclick = () => this.cb.onToggleSniper?.();
    const camPresetB = q("#ck-btn-cam-preset");
    if (camPresetB) camPresetB.onclick = () => this.cb.onCycleCamera?.();

    const radarBox = q("#ck-radar-box");
    if (radarBox) {
      radarBox.onclick = (e) => {
        const r = radarBox.getBoundingClientRect();
        const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
        const nz = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2;
        const wx = Math.max(-94, Math.min(94, nx * (98 * (64 / 54))));
        const wz = Math.max(-82, Math.min(82, nz * (86 * (64 / 54))));
        this.cb.onClickRadarPoint?.(wx, wz);
      };
    }

    if (!isActing || !localDraft) return;

    const resetMoveB = q("#ck-btn-reset-move");
    if (resetMoveB) resetMoveB.onclick = () => this.cb.onResetMove?.();

    this.root.querySelectorAll("[data-wep]").forEach((b) => {
      b.onclick = () => this.cb.onDraftChange({ weaponId: b.dataset.wep }, true);
    });

    const repB = q("#ck-btn-kit-repair");
    if (repB) repB.onclick = () => this.cb.onUseKit?.("repair");
    const shB = q("#ck-btn-kit-shield");
    if (shB) shB.onclick = () => this.cb.onUseKit?.("shield");

    const pwrPod = q("#ck-pwr-pod");
    if (pwrPod && !localDraft.locked) {
      const pctFromEvent = (e) => {
        const track = pwrPod.querySelector(".ck-power-track") || pwrPod;
        const r = track.getBoundingClientRect();
        const vertical = r.height > r.width;
        const frac = vertical ? 1 - (e.clientY - r.top) / Math.max(1, r.height) : (e.clientX - r.left) / Math.max(1, r.width);
        return Math.max(15, Math.min(100, Math.round(frac * 100)));
      };
      let dragging = false;
      pwrPod.onpointerdown = (e) => {
        dragging = true;
        try {
          pwrPod.setPointerCapture(e.pointerId);
        } catch (err) {}
        this.cb.onDraftChange({ powerPct: pctFromEvent(e) }, false);
        e.stopPropagation();
      };
      pwrPod.onpointermove = (e) => {
        if (dragging) this.cb.onDraftChange({ powerPct: pctFromEvent(e) }, false);
      };
      pwrPod.onpointerup = pwrPod.onpointercancel = () => {
        dragging = false;
      };
      pwrPod.addEventListener(
        "wheel",
        (e) => {
          e.preventDefault();
          e.stopPropagation();
          const next = Math.max(15, Math.min(100, (localDraft.powerPct ?? 76) - Math.sign(e.deltaY) * 4));
          this.cb.onDraftChange({ powerPct: next }, false);
        },
        { passive: false }
      );
    }

    const lockB = q("#ck-btn-lock");
    if (lockB) lockB.onclick = () => this.cb.onLockIn();
    const pingB = q("#ck-btn-ping");
    if (pingB) pingB.onclick = () => this.cb.onArmPing();
  }

  // ── Pause / settings / how-to ───────────────────────────────────────────────

  showPauseMenu() {
    this.screen = "paused";
    this.root.innerHTML = `
      <div class="ck-modal" data-screen="paused">
        <div class="ck-sheet ck-sheet--narrow ck-center">
          <span class="ck-kicker">Battle on hold</span>
          <h2 class="ck-screen-title ck-title-xl">Paused</h2>
          <div class="ck-stack">
            <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-pause-resume">${ic("play")}<span>Resume</span></button>
            <button type="button" class="ck-btn ck-btn--lg" id="ck-pause-settings">${ic("gear")}<span>Settings</span></button>
            <button type="button" class="ck-btn ck-btn--lg" id="ck-pause-howto">${ic("help")}<span>How to play</span></button>
            ${
              !this.confirmingForfeit
                ? `<button type="button" class="ck-btn ck-btn--danger ck-btn--lg" id="ck-pause-forfeit">${ic("flag")}<span>Leave match</span></button>`
                : `<div class="ck-confirm" role="alertdialog" aria-label="Leave match?">
                    <b>Leave this match?</b>
                    <span>Leaving counts as a forfeit.</span>
                    <div class="ck-btn-row">
                      <button type="button" class="ck-btn ck-btn--danger ck-btn--lg" id="ck-forfeit-yes">Leave</button>
                      <button type="button" class="ck-btn ck-btn--lg" id="ck-forfeit-no">Stay</button>
                    </div>
                  </div>`
            }
          </div>
        </div>
      </div>
    `;
    this.root.querySelector("#ck-pause-resume").onclick = () => this.cb.onResume();
    this.root.querySelector("#ck-pause-settings").onclick = () => {
      this.screenBefore = "paused";
      this.cb.onOpenSettings();
    };
    this.root.querySelector("#ck-pause-howto").onclick = () => {
      this.screenBefore = "paused";
      this.showHowToPlay();
    };
    const fBtn = this.root.querySelector("#ck-pause-forfeit");
    if (fBtn) {
      fBtn.onclick = () => {
        this.confirmingForfeit = true;
        this.showPauseMenu();
      };
    }
    const fYes = this.root.querySelector("#ck-forfeit-yes");
    if (fYes)
      fYes.onclick = () => {
        this.confirmingForfeit = false;
        this.cb.onConfirmForfeit();
      };
    const fNo = this.root.querySelector("#ck-forfeit-no");
    if (fNo)
      fNo.onclick = () => {
        this.confirmingForfeit = false;
        this.showPauseMenu();
      };
    this._bindSoundFeedback();
  }

  showSettings(settings) {
    this.screen = "settings";
    this.comfort = { reducedFlashes: !!settings.reducedFlashes, reducedShake: !!settings.reducedShake };
    document.documentElement.classList.toggle("ck-reduced-flashes", !!settings.reducedFlashes);
    const qDesc = {
      auto: "Adjusts detail to keep the frame rate smooth.",
      low: "Fastest. Best for older phones.",
      med: "Balanced detail and speed.",
      high: "Full shadows, effects and detail.",
    };
    const qBtns = ["auto", "low", "med", "high"]
      .map(
        (q) =>
          `<button type="button" class="ck-seg-btn ${settings.quality === q ? "active-pill" : ""}" aria-pressed="${settings.quality === q}" data-set-q="${q}" title="${qDesc[q]}">${q === "med" ? "Medium" : q[0].toUpperCase() + q.slice(1)}</button>`
      )
      .join("");
    const sw = (id, on, label, desc) => `
      <div class="ck-set-row">
        <div><b>${label}</b><small>${desc}</small></div>
        <button type="button" class="ck-switch ${on ? "on active-pill" : ""}" role="switch" aria-checked="${!!on}" aria-label="${label}" id="${id}"><span class="ck-switch-knob"></span><span>${on ? "On" : "Off"}</span></button>
      </div>`;

    this.root.innerHTML = `
      <div class="ck-modal" data-screen="settings">
        <div class="ck-sheet ck-sheet--settings">
          <header class="ck-screen-head">
            <button type="button" class="ck-icon-btn ck-back" data-close aria-label="Back">${ic("back")}</button>
            <div><span class="ck-kicker">Options</span><h2 class="ck-screen-title">Settings</h2></div>
          </header>
          <section class="ck-set-sec">
            <h3 class="ck-sec-title">Sound</h3>
            <label class="ck-slider-row"><span>Effects</span><input type="range" class="ck-range" id="ck-set-sfx" style="--pct:${Math.round(settings.sfx * 100)}%" min="0" max="100" value="${Math.round(settings.sfx * 100)}" /><b class="ck-num" id="ck-sfx-pct">${Math.round(settings.sfx * 100)}%</b></label>
            <label class="ck-slider-row"><span>Music</span><input type="range" class="ck-range" id="ck-set-mus" style="--pct:${Math.round(settings.music * 100)}%" min="0" max="100" value="${Math.round(settings.music * 100)}" /><b class="ck-num" id="ck-mus-pct">${Math.round(settings.music * 100)}%</b></label>
          </section>
          <section class="ck-set-sec">
            <h3 class="ck-sec-title">Graphics quality</h3>
            <div class="ck-seg" role="group" aria-label="Graphics quality">${qBtns}</div>
            <p class="ck-fine">${qDesc[settings.quality] || ""}</p>
          </section>
          <section class="ck-set-sec">
            <h3 class="ck-sec-title">Comfort</h3>
            ${sw("ck-tog-shake", settings.reducedShake, "Reduced shake", "Less camera shake on impacts.")}
            ${sw("ck-tog-flash", settings.reducedFlashes, "Reduced flashes", "Softer explosions and screen flashes.")}
          </section>
          <section class="ck-set-sec">
            <h3 class="ck-sec-title">Gameplay</h3>
            ${sw("ck-tog-follow", settings.duelFollowCam, "Shell chase camera", "Follow your shell in duels.")}
            ${sw("ck-tog-voice", settings.voiceCallouts !== false, "Radio callouts", "Spoken hit and turn callouts.")}
          </section>
          <div class="ck-sheet-foot">
            <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-set-back">${ic("check")}<span>Done</span></button>
          </div>
        </div>
      </div>
    `;

    const sfx = this.root.querySelector("#ck-set-sfx");
    sfx.oninput = () => {
      sfx.style.setProperty("--pct", `${sfx.value}%`);
      this.root.querySelector("#ck-sfx-pct").textContent = `${sfx.value}%`;
      this.cb.onSettingsChange({ sfx: Number(sfx.value) / 100 }, false);
    };
    const mus = this.root.querySelector("#ck-set-mus");
    mus.oninput = () => {
      mus.style.setProperty("--pct", `${mus.value}%`);
      this.root.querySelector("#ck-mus-pct").textContent = `${mus.value}%`;
      this.cb.onSettingsChange({ music: Number(mus.value) / 100 }, false);
    };
    this.root.querySelectorAll("[data-set-q]").forEach((b) => {
      b.onclick = () => this.cb.onSettingsChange({ quality: b.dataset.setQ }, true);
    });
    this.root.querySelector("#ck-tog-shake").onclick = () => this.cb.onSettingsChange({ reducedShake: !settings.reducedShake }, true);
    this.root.querySelector("#ck-tog-flash").onclick = () => this.cb.onSettingsChange({ reducedFlashes: !settings.reducedFlashes }, true);
    this.root.querySelector("#ck-tog-follow").onclick = () => this.cb.onSettingsChange({ duelFollowCam: !settings.duelFollowCam }, true);
    this.root.querySelector("#ck-tog-voice").onclick = () => this.cb.onSettingsChange({ voiceCallouts: settings.voiceCallouts === false }, true);
    const back = () => this.cb.onBackFromSubscreen(this.screenBefore);
    this.root.querySelector("#ck-set-back").onclick = back;
    this.root.querySelector("[data-close]").onclick = back;
    this._bindSoundFeedback();
  }

  showHowToPlay() {
    this.screen = "howto";
    const k = (s) => `<kbd>${s}</kbd>`;
    this.root.innerHTML = `
      <div class="ck-modal" data-screen="howto">
        <div class="ck-sheet ck-sheet--howto">
          <header class="ck-screen-head">
            <button type="button" class="ck-icon-btn ck-back" data-close aria-label="Back">${ic("back")}</button>
            <div><span class="ck-kicker">Field manual</span><h2 class="ck-screen-title">How to play</h2></div>
          </header>
          <div class="ck-howto-grid">
            <section class="ck-howto-card">
              <h3>${ic("target")} Aim and fire</h3>
              <p>Move the mouse to aim the turret and barrel. <b>Click</b> or ${k("Space")} fires. <b>Hold</b> the click to charge power and release to fire; right-click cancels a charge. Set power with ${k("Shift")}+wheel or ${k("X")} / ${k("Z")}. The plain wheel zooms.</p>
            </section>
            <section class="ck-howto-card">
              <h3>${ic("help")} Keys</h3>
              <div class="ck-keys">
                <span>${k("W")}${k("A")}${k("S")}${k("D")}</span><span>Drive (this turn's fuel) · ${k("R")} undo</span>
                <span>${k("1")}–${k("5")}</span><span>Weapons (heavy shells reload)</span>
                <span>${k("↑")} ${k("↓")}</span><span>Fine barrel elevation</span>
                <span>${k("Q")} ${k("E")}</span><span>Orbit camera · right-drag too</span>
                <span>${k("M")}</span><span>Full map · wheel and ${k("−")}/${k("=")} zoom</span>
                <span>${k("Shift")} tap</span><span>Sniper sight · ${k("V")} camera</span>
                <span>${k("Tab")}</span><span>Mouse-look · ${k("C")} reset camera</span>
                <span>${k("H")} ${k("F")}</span><span>Repair kit · shield</span>
                <span>${k("G")}</span><span>Ping for allies (team modes)</span>
                <span>${k("Esc")}</span><span>Pause</span>
              </div>
            </section>
            <section class="ck-howto-card">
              <h3>${ic("friends")} Phone and tablet</h3>
              <p>The left thumbstick drives. Drag on the battlefield to aim, then press <b>FIRE</b>. <b>PWR+</b> and <b>PWR−</b> set power. Weapons are on the side rail.</p>
            </section>
            <section class="ck-howto-card">
              <h3>${ic("crown")} Winning</h3>
              <p>The last tank, or the last team, standing wins. After a few volleys a <b>canyon storm</b> sweeps in from the rim and the calm ground shrinks. Tanks caught out in the storm lose hull each volley, so every battle ends. Watch the haze: the clearer ground is safer. If the last tanks fall together, it is a draw.</p>
            </section>
            <section class="ck-howto-card">
              <h3>${ic("shield")} Armor and terrain</h3>
              <p>Turn your hull's sloped front toward rivals (less damage) and hit their rear deck for a 1.4× critical. Fuel depots explode. Bunker Busters dig pits: a tank that falls takes damage by drop height (up to ${FALL.maxDamage}). Oasis water rusts hulls: you get one warning turn, then damage grows until you drive out.</p>
            </section>
            <section class="ck-howto-card">
              <h3>${ic("coin")} Gold and upgrades</h3>
              <p>Solo battles pay gold: a little for a loss, more for a win and good shooting, up to ${ECONOMY.matchCap}G a match. The first ${ECONOMY.daily.fullPayMatches} solo battles each day pay in full. Online rooms pay no gold and every tank there is equal.</p>
            </section>
          </div>
          <div class="ck-sheet-foot">
            <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-howto-back">${ic("check")}<span>Got it</span></button>
          </div>
        </div>
      </div>
    `;
    const back = () => this.cb.onBackFromSubscreen(this.screenBefore);
    this.root.querySelector("#ck-howto-back").onclick = back;
    this.root.querySelector("[data-close]").onclick = back;
    this._bindSoundFeedback();
  }

  // ── Result screen ───────────────────────────────────────────────────────────

  /**
   * Player-perspective headline for a match result.
   * perspective = { mySeat, myTeam, modeId, stormStage }
   * Honours optional result.headline / result.kicker / result.endReason ("last_one_standing" | "mutual_destruction" |
   * "storm" | "forfeit" …) so the rules code can name an ending without touching the UI.
   */
  static resultHeadline(result = {}, perspective = {}) {
    const { mySeat = null, myTeam = null, modeId = null, stormStage = 0 } = perspective;
    const outcome = result.outcome || "";
    const reason = result.endReason || "";
    const draw = outcome === "draw";
    const hasPov = mySeat != null && modeId !== "passplay";
    let won = null;
    if (!draw && hasPov) {
      if (result.winnerSeat != null) won = result.winnerSeat === mySeat || (result.winnerTeam != null && result.winnerTeam === myTeam && outcome === "team_win");
      else if (result.winnerTeam != null) won = result.winnerTeam === myTeam;
    }
    let headline;
    let tone;
    if (result.headline) {
      headline = result.headline;
      tone = won === false ? "defeat" : draw ? "draw" : "victory";
    } else if (draw) {
      headline = "Draw";
      tone = "draw";
    } else if (won === true) {
      headline = "Victory";
      tone = "victory";
    } else if (won === false) {
      headline = "Defeat";
      tone = "defeat";
    } else {
      headline = result.title ? String(result.title).replace(/[!—].*$/, "").trim() || "Battle over" : "Battle over";
      tone = "victory";
    }
    let kicker = result.kicker || "";
    if (!kicker) {
      if (outcome === "forfeit" || reason === "forfeit") kicker = "Forfeit";
      else if (draw) kicker = reason === "storm" || stormStage > 0 ? "Torn apart by the storm" : "Mutual destruction";
      else if (outcome === "team_win") kicker = won === false ? "Your squad was wiped out" : "Squad victory · last team standing";
      else if (outcome === "solo_win" || outcome === "ffa_win" || reason === "last_one_standing")
        kicker = won === false ? "Your tank was destroyed" : "Last one standing";
      else if (!outcome) kicker = "Training";
    }
    if (stormStage > 0 && !draw && !result.kicker && won !== null) kicker += " · storm survived";
    return { headline, tone, kicker };
  }

  showMatchEnd(result, isOnline = false, isHost = false, goldReceipt = null) {
    this.screen = "ended";
    this.clearTags();
    const stormStage = this._pressure && (this._pressure.active || this._pressure.phase === "storm") ? this._pressure.stage || 0 : 0;
    const hl = CraterUI.resultHeadline(result, { mySeat: this._mySeat, myTeam: this._myTeam, modeId: this._modeId, stormStage });
    const standings = result.standings || [];
    const topDmg = Math.max(1, ...standings.map((s) => s.damageDealt || 0));
    const rows = standings
      .map((s, i) => {
        const isMe = s.seat != null && s.seat === this._mySeat;
        const mvp = (s.damageDealt || 0) === topDmg && topDmg > 1;
        return `
        <div class="ck-result-row ${isMe ? "me" : ""}" style="--tc:${s.colorHex}">
          <span class="ck-rank">${i === 0 ? ic("crown") : `#${i + 1}`}</span>
          <b class="ck-result-name">${esc(s.name)}${isMe ? ` <em>you</em>` : ""}${mvp ? ` <span class="ck-mvp">Top damage</span>` : ""}</b>
          <span class="ck-result-stat"><small>HP</small><b class="ck-num">${s.hp}</b></span>
          <span class="ck-result-stat"><small>Damage</small><b class="ck-num">${s.damageDealt}</b></span>
          <span class="ck-result-stat"><small>KOs</small><b class="ck-num">${s.kills}</b></span>
        </div>`;
      })
      .join("");

    let ledgerHtml = "";
    if (goldReceipt && goldReceipt.lines) {
      const lineHtml = goldReceipt.lines
        .map(
          (l) => `<div class="ck-ledger-row"><span>${esc(l.label)}</span><b class="ck-num ${l.gold >= 0 ? "ok" : "bad"}">${l.gold >= 0 ? `+${l.gold}` : l.gold}G</b></div>`
        )
        .join("");
      const sign = goldReceipt.delta >= 0 ? "+" : "";
      const ng = goldReceipt.nextGoal;
      const goalHtml = ng
        ? `<div class="ck-goal-row"><span>Next: ${esc(ng.label)}</span><span class="ck-num">${goldReceipt.balance}/${ng.cost}G</span></div>
           <div class="ck-meter ck-meter--thin"><div class="ck-meter-fill ck-meter-fill--gold" style="width:${Math.round((ng.progress || 0) * 100)}%"></div></div>`
        : `<div class="ck-goal-row ck-goal-row--dim"><span>Every power upgrade owned. Spend gold on liveries in the Garage.</span></div>`;
      ledgerHtml = `
        <section class="ck-ledger" data-result-el="ledger">
          <header><span class="ck-label">Gold earned</span>${goldReceipt.stars ? `<span class="ck-stars">${[1, 2, 3].map((s) => `<i class="${s <= goldReceipt.stars ? "on" : ""}">${ic("star")}</i>`).join("")}</span>` : ""}<span class="ck-chip ck-chip--gold">${ic("coin")}<b>${sign}${goldReceipt.delta}</b>G → ${goldReceipt.balance}G</span></header>
          ${lineHtml}
          ${goalHtml}
        </section>`;
    }

    this.root.innerHTML = `
      <div class="ck-modal ck-modal--result" data-screen="ended">
        <div class="ck-sheet ck-sheet--result tone-${hl.tone}">
          <header class="ck-result-head" data-result-el="head">
            <span class="ck-result-ic">${ic(hl.tone === "defeat" ? "skull" : hl.tone === "draw" ? "storm" : "trophy")}</span>
            <span class="ck-kicker">${esc(hl.kicker)}</span>
            <h2 class="ck-result-title">${esc(hl.headline)}</h2>
            <p class="ck-result-sub">${esc(result.title && result.title !== hl.headline ? result.title.replace(/!$/, "") : "")}${result.subtitle ? `<span>${esc(result.subtitle)}</span>` : ""}</p>
          </header>
          <div class="ck-result-body">
            <section class="ck-result-table" data-result-el="table">${rows}</section>
            ${ledgerHtml}
          </div>
          <footer class="ck-result-actions" data-result-el="actions">
            <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" id="ck-end-rematch">${ic("swap")}<span>${!isOnline || isHost ? "Rematch" : "Vote rematch"}</span></button>
            ${!isOnline ? `<button type="button" class="ck-btn ck-btn--lg" id="ck-end-armory">${ic("garage")}<span>Garage</span></button>` : ""}
            ${!isOnline && this.cb.hasActiveCampaignOp?.() ? `<button type="button" class="ck-btn ck-btn--lg" id="ck-end-campaign">${ic("flag")}<span>Campaign</span></button>` : ""}
            ${isOnline && isHost ? `<button type="button" class="ck-btn ck-btn--lg" id="ck-end-lobby">${ic("friends")}<span>Room</span></button>` : ""}
            <button type="button" class="ck-btn ck-btn--lg" id="ck-end-menu">${ic("back")}<span>Main menu</span></button>
          </footer>
        </div>
      </div>
    `;

    this.root.querySelector("#ck-end-rematch").onclick = () => this.cb.onRematch();
    const armB = this.root.querySelector("#ck-end-armory");
    if (armB) armB.onclick = () => this.cb.onOpenArmory?.();
    const campB = this.root.querySelector("#ck-end-campaign");
    if (campB) campB.onclick = () => this.cb.onOpenCampaign?.();
    const lobB = this.root.querySelector("#ck-end-lobby");
    if (lobB) lobB.onclick = () => this.cb.onReturnToLobby();
    this.root.querySelector("#ck-end-menu").onclick = () => this.cb.onBackToMenu();
    this._bindSoundFeedback();
    // The next match starts calm.
    this._pressure = null;
    this._pressureKey = "";
  }
}

// Shared with the Live-mode HUD and the matchmaking screen (runtime/live/).
export { ic as uiIcon, esc as uiEsc };
