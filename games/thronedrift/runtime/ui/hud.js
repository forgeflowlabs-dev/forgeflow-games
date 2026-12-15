// Thronedrift — DOM HUD + menus.
// Premium gold/purple frame language. Radial cooldowns are conic-gradient
// overlays on circular buttons. Touch joystick + ability buttons pipe into
// the shared Input object. All screens are DOM (crisp text, no canvas UI).

import { CLASSES } from "../data/abilities.js";
import { ARENAS } from "../data/arenas.js";
import { LEVELS_PER_REALM, levelWaves, REALM_ROSTERS, BOSS_TYPES } from "../data/enemies.js";
import { rand } from "../core/util.js";
import { botName, botClass } from "../sim/controllers.js";
import { ALL_TYPES } from "../data/enemies.js";
import { formatScore, clamp, save } from "../core/util.js";
import { SFX } from "../core/audio.js";
import { Music } from "../core/music.js";
import { installExtras } from "./extras.js";
import { installOnlineUI } from "./online_ui.js";
import { installUX, applyColourblind, CB_MODES } from "./ux.js";

const TITLE = "THRONEDRIFT";
const TAGLINE = "Five drifting thrones. One champion. Endless waves.";
const BESTIARY_FACES = {
  imp: "👺", skeleton: "💀", brute: "🧌",
  slime: "🟢", bat: "🦇", yeti: "🦍",
  spider: "🕷️", gargoyle: "🗿", wisp: "💠",
  zombie: "🧟", skull: "☠️", ghost: "👻",
  orc: "👹", myconid: "🍄", cyclops: "👁️",
  vulkar: "👿", boreas: "🧊", skalvyrn: "🐲",
  zhymoth: "🐙", aurex: "🥷", bomber: "💣", shielder: "🛡️", charger: "🐗", sniper: "👁️", sporeburst: "🍄",
};

const GOLD = "#e8b83a", PURPLE = "#7a4dcf", DARKPANEL = "rgba(16,8,26,0.92)";

function el(tag, css, html) {
  const e = document.createElement(tag);
  if (css) e.style.cssText = css;
  if (html !== undefined) e.innerHTML = html;
  return e;
}

const frameCss = `background:${DARKPANEL};border:2px solid ${GOLD};border-radius:14px;` +
  `box-shadow:0 0 18px rgba(122,77,207,.45),inset 0 0 24px rgba(122,77,207,.18);color:#f2e8d8;`;

export class HUD {
  constructor(root, input) {
    this.root = root; this.input = input;
    this.cb = {};            // callbacks set by game: onClassPick, onArenaPick, onRestart, onNextRealm, onMenu, onToggleMode
    this._buildStyles();
    this.layerMenu = el("div", "position:absolute;inset:0;pointer-events:auto;display:none;");
    this.layerGame = el("div", "position:absolute;inset:0;pointer-events:none;display:none;");
    this.layerBanner = el("div", "position:absolute;inset:0;pointer-events:none;display:flex;align-items:center;justify-content:center;flex-direction:column;");
    root.append(this.layerMenu, this.layerGame, this.layerBanner);
    this.touch = ("ontouchstart" in window) || navigator.maxTouchPoints > 0;
    this._buildGameHud();
  }

  _buildStyles() {
    const st = document.createElement("style");
    st.textContent = `
      @keyframes cfPop { 0%{transform:scale(.3);opacity:0} 40%{transform:scale(1.15);opacity:1} 100%{transform:scale(1)} }
      @keyframes cfPanelIn { 0%{transform:translate(-50%,-50%) scale(.45) rotate(-2deg);opacity:0} 55%{transform:translate(-50%,-50%) scale(1.08);opacity:1} 100%{transform:translate(-50%,-50%) scale(1)} }
      @keyframes cfToastIn { 0%{transform:translate(-50%,-16px);opacity:0} 12%{transform:translate(-50%,0);opacity:1} 85%{transform:translate(-50%,0);opacity:1} 100%{transform:translate(-50%,-10px);opacity:0} }
      @keyframes cfBannerIn { 0%{transform:scale(.4) rotate(-4deg);opacity:0} 50%{transform:scale(1.12) rotate(1deg);opacity:1} 100%{transform:scale(1) rotate(0)} }
      @keyframes cfFadeOut { to{opacity:0} }
      @keyframes cfPulse { 0%,100%{box-shadow:0 0 14px rgba(232,184,58,.5)} 50%{box-shadow:0 0 30px rgba(232,184,58,.95)} }
      @keyframes cfShimmer { 0%{background-position:-200% 0} 100%{background-position:200% 0} }
      .cf-btn { cursor:pointer; transition: transform .12s, box-shadow .12s; pointer-events:auto; }
      .cf-btn:hover { transform:scale(1.05); box-shadow:0 0 22px rgba(232,184,58,.8) !important; }
      .cf-btn:active { transform:scale(.97); }
      .cf-card { cursor:pointer; transition: transform .15s, box-shadow .15s; }
      /* touch: every tappable control is at least 44 css px tall (house rule) */
      html.ffg-touch .cf-btn, html.ffg-touch .lobby-class, html.ffg-touch .lobby-ai { min-height:44px; box-sizing:border-box; align-content:center; }
      @media (max-width:560px) {
        #cf-wavetxt { font-size:14px !important; } #cf-arenatxt { font-size:10px !important; }
      }
      @media (pointer:coarse) { .cf-btn { min-height:44px; box-sizing:border-box; align-content:center; } }
      .cf-card:hover { transform:translateY(-6px) scale(1.03); box-shadow:0 0 28px rgba(232,184,58,.7) !important; }
    `;
    document.head.appendChild(st);
  }

  // ============ MENUS =====================================================

  showTitle() {
    // transparent menu over the LIVE 3D champion showcase — click a champion
    // card (aligned under each hero) to enter; no separate PLAY step
    const cards = Object.entries(CLASSES).map(([id, c]) => {
      const kitLine = c.modes
        ? "Two-Handed \u21C4 Sword & Shield \u00B7 true Block"
        : Object.values(c.kits)[0].abilities.map((a) => a.name).join(" \u00B7 ");
      return `
      <div class="cf-card" data-cls="${id}" style="${frameCss}width:min(240px,29vw);padding:12px 12px 14px;text-align:center;background:rgba(14,7,22,.72)">
        <div style="font-size:20px;font-weight:900;color:${c.uiColor}">${c.portrait} ${c.name.toUpperCase()}</div>
        <div style="font-size:11.5px;color:#cbbfe0;min-height:34px;margin-top:5px">${kitLine}</div>
        <div style="font-size:11px;color:#8a7aa8;margin-top:4px">${"\u2764".repeat(c.hearts)}</div>
        <div style="margin-top:7px;font-size:12px;font-weight:800;color:#ffd24a;letter-spacing:1px;animation:cfPulse 2s infinite;border:1.5px solid #e8b83a;border-radius:8px;padding:5px 0">ENTER THE DRIFT</div>
      </div>`;
    }).join("");
    this._menuClear(`
      <div style="position:relative;z-index:2;display:flex;flex-direction:column;align-items:center;justify-content:space-between;height:100%;width:100%;padding:18px 10px calc(16px + 40px);box-sizing:border-box"> <!-- bottom room for the fullscreen/mute/pause bar -->
        <div style="text-align:center;animation:cfPop .5s ease-out">
          <div style="font-size:13px;letter-spacing:7px;color:#cdb8ee;text-shadow:0 2px 6px #000">FORGEFLOW GAMES</div>
          <div style="font-size:min(52px,10.5vw);font-weight:900;letter-spacing:4px;line-height:1;
            background:linear-gradient(180deg,#ffe9a8 0%,#e8b83a 45%,#c88a3a 70%,#9a5dff 115%);
            -webkit-background-clip:text;background-clip:text;color:transparent;
            filter:drop-shadow(0 4px 14px rgba(0,0,0,.9));font-family:Georgia,serif">${TITLE}</div>
          <div style="font-size:14px;color:#e8dcc8;margin-top:6px;text-shadow:0 2px 5px #000">${TAGLINE}</div>
          <div style="display:flex;gap:8px;justify-content:center;margin-top:12px;flex-wrap:wrap;max-width:94vw">
            <div id="cf-versus" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:800;border-color:#ff6a8a;color:#ff9ab0">\u2694\uFE0F VERSUS</div>
            <div id="cf-daily" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:800;border-color:#7dd8ff;color:#9ae4ff">DAILY</div>
            <div id="cf-mastery" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:700">MASTERY</div>
            <div id="cf-boards" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:700">📊 STATS</div>
            <div id="cf-bestiary" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:700">\uD83D\uDCD6 BESTIARY</div>
            <div id="cf-howto" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:700">\uD83C\uDFAE HOW TO PLAY</div>
            <div id="cf-settings" class="cf-btn" style="padding:8px 16px;${frameCss}font-size:12.5px;font-weight:700">\u2699\uFE0F SETTINGS</div>
          </div>
        </div>
        <div style="width:100%;max-width:900px;display:flex;justify-content:space-between;gap:10px;align-items:flex-end">
          ${cards}
        </div>
      </div>`);
    for (const card of this.layerMenu.querySelectorAll(".cf-card"))
      card.onclick = () => { SFX.unlock(); SFX.play("ui_big"); this.showArenaSelect(card.dataset.cls); };
    this.layerMenu.querySelector("#cf-versus").onclick = () => { SFX.unlock(); SFX.play("ui_big"); this.showVersusModes(); };
    this.layerMenu.querySelector("#cf-daily").onclick = () => { SFX.unlock(); SFX.play("ui_big"); this.showDaily(); };
    this.layerMenu.querySelector("#cf-mastery").onclick = () => { SFX.unlock(); SFX.play("ui"); this.showMastery(); };
    this.layerMenu.querySelector("#cf-boards").onclick = () => { SFX.unlock(); SFX.play("ui"); this.showStats(); };
    this.layerMenu.querySelector("#cf-bestiary").onclick = () => { SFX.unlock(); SFX.play("ui"); this.showBestiary(); };
    this.layerMenu.querySelector("#cf-howto").onclick = () => { SFX.unlock(); SFX.play("ui"); this.showHowTo(); };
    this.layerMenu.querySelector("#cf-settings").onclick = () => { SFX.unlock(); SFX.play("ui"); this.showSettings(); };
  }

  _settingsHTML() {
    const mvol = Math.round((save.get("set_mvol", save.get("set_vol", 0.5))) * 100);
    const svol = Math.round((save.get("set_svol", save.get("set_vol", 0.5))) * 100);
    const shake = save.get("set_shake", true), dmg = save.get("set_dmgnum", true), music = save.get("set_music", true);
    const quality = save.get("set_quality", "high");
    const tog = (id, label, on) => `
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <span style="font-size:15px;color:#e8dcc8">${label}</span>
        <div id="${id}" class="cf-btn" data-on="${on}" style="${frameCss}min-height:44px;min-width:72px;display:inline-flex;align-items:center;justify-content:center;padding:6px 18px;font-size:13px;font-weight:800;color:${on ? "#7dff9a" : "#8a7aa8"}">${on ? "ON" : "OFF"}</div>
      </div>`;
    return `
      <div style="font-size:28px;font-weight:900;color:${GOLD};text-align:center;font-family:Georgia,serif;margin-bottom:8px">SETTINGS</div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <span style="font-size:15px;color:#e8dcc8">🎵 Music volume</span>
        <input id="cf-mvol" type="range" min="0" max="100" value="${mvol}" style="width:150px;accent-color:#e8b83a">
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <span style="font-size:15px;color:#e8dcc8">🔊 Effects volume</span>
        <input id="cf-svol" type="range" min="0" max="100" value="${svol}" style="width:150px;accent-color:#e8b83a">
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <span style="font-size:15px;color:#e8dcc8">Graphics quality</span>
        <div id="cf-quality" class="cf-btn" data-q="${quality}" style="${frameCss}min-height:44px;display:inline-flex;align-items:center;padding:6px 18px;font-size:13px;font-weight:800;color:#7dff9a">${quality.toUpperCase()}</div>
      </div>
      ${tog("cf-adapt", "Auto-lower quality if slow", save.get("set_adaptive", true))}
      ${tog("cf-post", "Post-processing (bloom, colour grade)", save.get("set_post", true))}
      ${tog("cf-focus", "Edge focus blur (High quality)", save.get("set_focus", true))}
      ${tog("cf-reduce", "Reduce motion (less shake, flashes, kick)", save.get("set_reduce", !!(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)))}
      <div style="display:flex;justify-content:space-between;align-items:center;margin-top:14px">
        <span style="font-size:15px;color:#e8dcc8">Colour-blind filter</span>
        <div id="cf-cb" class="cf-btn" data-m="${save.get("set_cb", "off")}" style="${frameCss}min-height:44px;display:inline-flex;align-items:center;padding:6px 18px;font-size:13px;font-weight:800;color:#7dff9a">${save.get("set_cb", "off").toUpperCase()}</div>
      </div>
      ${tog("cf-music", "Music", music)}
      ${tog("cf-shake", "Screen shake", shake)}
      ${tog("cf-dmg", "Damage numbers", dmg)}
      ${tog("cf-invx", "Invert camera X", save.get("set_invx", false))}
      ${tog("cf-invy", "Invert camera Y", save.get("set_invy", false))}
      <div style="display:flex;gap:8px;margin-top:14px">
        <div id="cf-ctl" class="cf-btn" style="flex:1;text-align:center;${frameCss}min-height:44px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800">\u2328 CONTROLS</div>
        <div id="cf-how" class="cf-btn" style="flex:1;text-align:center;${frameCss}min-height:44px;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:800">\u2753 HOW TO PLAY</div>
      </div>
      <div id="cf-fs" class="cf-btn" style="margin-top:14px;text-align:center;${frameCss}padding:9px 0;font-size:13px;font-weight:800">⛶ TOGGLE FULLSCREEN</div>
      <div id="cf-reset" class="cf-btn" style="margin-top:22px;text-align:center;${frameCss}padding:9px 0;font-size:13px;font-weight:800;color:#ff8a8a;border-color:#a04040">RESET PROGRESS</div>
      <div id="cf-back" class="cf-btn" style="display:block;margin:16px auto 0;width:130px;text-align:center;padding:9px 0;${frameCss}font-size:14px;font-weight:700">\u2190 BACK</div>`;
  }

  _wireSettings(M, backFn) {
    M.querySelector("#cf-mvol").oninput = (e) => { const v = e.target.value / 100; save.set("set_mvol", v); Music.setVolume(v); };
    M.querySelector("#cf-svol").oninput = (e) => { const v = e.target.value / 100; save.set("set_svol", v); SFX.setVolume(v); SFX.play("ui"); };
    const qb = M.querySelector("#cf-quality");
    if (qb) qb.onclick = () => {
      const q = qb.dataset.q === "high" ? "medium" : qb.dataset.q === "medium" ? "low" : "high";
      qb.dataset.q = q; qb.textContent = q.toUpperCase();
      save.set("set_quality", q);
      if (window.__TD_QUALITY__) window.__TD_QUALITY__(q);
      SFX.play("ui");
    };
    const wireTog = (id, key, cbKey) => {
      const b = M.querySelector(id);
      b.onclick = () => {
        const on = !(b.dataset.on === "true");
        b.dataset.on = String(on); b.textContent = on ? "ON" : "OFF"; b.style.color = on ? "#7dff9a" : "#8a7aa8";
        save.set(key, on);
        if (key === "set_music") Music.setEnabled(on);
        else this.cb.onSettings && this.cb.onSettings(cbKey, on);
        SFX.play("ui");
      };
    };
    wireTog("#cf-music", "set_music", null);
    wireTog("#cf-adapt", "set_adaptive", "adaptive");
    wireTog("#cf-post", "set_post", "post");
    wireTog("#cf-focus", "set_focus", "focus");
    wireTog("#cf-reduce", "set_reduce", "reduce");
    const cbb = M.querySelector("#cf-cb");
    if (cbb) cbb.onclick = () => {
      const m = CB_MODES[(CB_MODES.indexOf(cbb.dataset.m) + 1) % CB_MODES.length];
      cbb.dataset.m = m; cbb.textContent = m.toUpperCase(); save.set("set_cb", m); applyColourblind(m); SFX.play("ui");
    };
    const back2 = () => (M === this.layerMenu ? this.showSettings() : this.settingsPanel(backFn));
    const ctl = M.querySelector("#cf-ctl"); if (ctl) ctl.onclick = () => { SFX.play("ui"); this.controlsPanel(back2); };
    const how = M.querySelector("#cf-how"); if (how) how.onclick = () => { SFX.play("ui"); this.showHowTo(back2); };
    wireTog("#cf-shake", "set_shake", "shake");
    wireTog("#cf-dmg", "set_dmgnum", "dmgNum");
    wireTog("#cf-invx", "set_invx", "invertX");
    wireTog("#cf-invy", "set_invy", "invertY");
    const fsb = M.querySelector("#cf-fs");
    if (fsb) fsb.onclick = () => { SFX.play("ui"); if (window.__CONTROLS__) window.__CONTROLS__.toggleFullscreen(); };
    const rst = M.querySelector("#cf-reset");
    rst.onclick = () => {
      if (rst.dataset.armed) {
        for (const k of ["unlocked", "hiscore", "bestiary", "progress"]) save.set(k, k === "unlocked" ? 1 : k === "hiscore" ? 0 : k === "bestiary" ? [] : {});
        rst.textContent = "PROGRESS RESET"; rst.dataset.armed = ""; SFX.play("ui_big");
      } else { rst.dataset.armed = "1"; rst.textContent = "CLICK AGAIN TO CONFIRM"; SFX.play("ui"); }
    };
    M.querySelector("#cf-back").onclick = () => { SFX.play("ui"); backFn(); };
  }

  showSettings() {
    this._menu(`
      <div style="${frameCss}width:min(420px,90vw);padding:22px 26px;position:relative;z-index:2;max-height:94vh;overflow-y:auto">
        ${this._settingsHTML()}
      </div>`);
    this._wireSettings(this.layerMenu, () => this.showTitle());
  }

  /** settings as an in-game overlay (from the pause menu) */
  settingsPanel(backFn) {
    this.clearPanel();
    this._panel = document.createElement("div");
    this._panel.style.cssText = `position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);${frameCss}
      width:min(420px,90vw);padding:22px 26px;pointer-events:auto;animation:cfPanelIn .3s ease-out;max-height:94vh;overflow-y:auto`;
    this._panel.innerHTML = this._settingsHTML();
    this.layerBanner.appendChild(this._panel);
    this._wireSettings(this._panel, backFn);
  }

  showBestiary() {
    const discovered = new Set(save.get("bestiary", []));
    const cards = Object.entries(ALL_TYPES).map(([id, d]) => {
      const known = discovered.has(id);
      const portrait = known && this.cb.portrait ? this.cb.portrait(id) : null;
      const face = portrait
        ? `<img src="${portrait}" style="width:92px;height:92px;border-radius:12px;border:2px solid rgba(232,184,58,.4);object-fit:cover">`
        : `<div style="font-size:40px">${BESTIARY_FACES[id] || "❔"}</div>`;
      return known ? `
        <div style="${frameCss}width:196px;padding:14px 12px;text-align:center">
          ${face}
          <div style="font-size:16px;font-weight:900;color:${d.boss ? "#ff6a8a" : "#ffd24a"};margin-top:4px">${d.name}</div>
          <div style="font-size:11px;letter-spacing:1.5px;color:${d.boss ? "#ff9ab0" : "#b89ae0"}">${d.role.toUpperCase()} · REALM ${d.realm}</div>
          <div style="font-size:11.5px;color:#cbbfe0;font-style:italic;min-height:56px;margin-top:7px">"${d.lore}"</div>
          <div style="display:flex;justify-content:space-around;margin-top:8px;font-size:11px;color:#e8dcc8">
            <span>❤️ ${d.hp}</span><span>⚔️ ${d.dmg}</span><span>👟 ${d.speed}</span></div>
        </div>` : `
        <div style="${frameCss}width:196px;padding:14px 12px;text-align:center;opacity:.5;filter:grayscale(.8)">
          <div style="font-size:40px">❔</div>
          <div style="font-size:17px;font-weight:900;color:#8a7aa8;margin-top:4px">???</div>
          <div style="font-size:11px;letter-spacing:1.5px;color:#6a5a88">UNDISCOVERED</div>
          <div style="font-size:11.5px;color:#8a7aa8;font-style:italic;min-height:56px;margin-top:7px">Face this foe in the arenas to record it.</div>
          <div style="height:16px"></div>
        </div>`;
    }).join("");
    this._menu(`
      <div style="text-align:center;max-width:1100px;position:relative;z-index:2">
        <div style="font-size:34px;font-weight:900;color:${GOLD};margin-bottom:6px;font-family:Georgia,serif">BESTIARY</div>
        <div style="font-size:13px;color:#b89ae0;margin-bottom:18px">${discovered.size} / ${Object.keys(ALL_TYPES).length} foes recorded · 3 foes + 1 boss per realm</div>
        <div style="display:flex;gap:14px;justify-content:center;flex-wrap:wrap;max-height:62vh;overflow-y:auto;padding:4px">${cards}</div>
        <div id="cf-back" class="cf-btn" style="display:inline-block;margin-top:20px;padding:10px 30px;${frameCss}font-size:15px;font-weight:700">← BACK</div>
      </div>`);
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
  }

  showClassSelect() {
    const cards = Object.entries(CLASSES).map(([id, c]) => `
      <div class="cf-card" data-cls="${id}" style="${frameCss}width:200px;padding:22px 16px;text-align:center;">
        <div style="font-size:52px">${c.portrait}</div>
        <div style="font-size:24px;font-weight:900;color:${c.uiColor};margin:8px 0 6px">${c.name}</div>
        <div style="font-size:12.5px;color:#cbbfe0;min-height:64px">${c.desc}</div>
        <div style="margin-top:10px;font-size:11px;color:#8a7aa8">${"❤".repeat(c.hearts)}</div>
      </div>`).join("");
    this._menu(`
      <div style="text-align:center;position:relative;z-index:2">
        <div style="font-size:34px;font-weight:900;color:${GOLD};margin-bottom:24px;font-family:Georgia,serif">CHOOSE YOUR CHAMPION</div>
        <div style="display:flex;gap:22px;justify-content:center;flex-wrap:wrap">${cards}</div>
      </div>`);
    for (const card of this.layerMenu.querySelectorAll(".cf-card"))
      card.onclick = () => { SFX.play("ui_big"); this.showArenaSelect(card.dataset.cls); };
  }

  showArenaSelect(classId) {
    const unlocked = save.get("unlocked", 1);
    const cards = ARENAS.map((a, i) => {
      const locked = a.order > unlocked;
      const col = "#" + a.accent.toString(16).padStart(6, "0");
      return `
      <div class="cf-card" data-arena="${i}" data-locked="${locked}" style="${frameCss}width:172px;padding:16px 12px;text-align:center;${locked ? "opacity:.45;filter:grayscale(.7)" : ""}">
        <div style="font-size:13px;color:#8a7aa8">REALM ${a.order}</div>
        <div style="width:120px;height:86px;margin:10px auto;border-radius:12px;border:2px solid ${col};
          background:url(assets/ui/realm_${a.order}.jpg?v=6) center/cover no-repeat;box-shadow:0 0 16px ${col}88"></div>
        <div style="font-size:17px;font-weight:900;color:${col}">${a.name}</div>
        <div style="font-size:11px;color:#cbbfe0;min-height:42px;margin-top:5px">${locked ? "🔒 Conquer the previous realm" : a.tagline}</div>
        <div style="font-size:11px;color:#8a7aa8;margin-top:6px">${a.waves} waves</div>
      </div>`;
    }).join("");
    this._menu(`
      <div style="text-align:center;max-width:1000px;position:relative;z-index:2">
        <div style="font-size:34px;font-weight:900;color:${GOLD};margin-bottom:20px;font-family:Georgia,serif">CHOOSE A REALM</div>
        <div style="display:flex;gap:16px;justify-content:center;flex-wrap:wrap">${cards}</div>
        <div id="cf-back" class="cf-btn" style="display:inline-block;margin-top:22px;padding:9px 26px;${frameCss}font-size:14px">← Champions</div>
      </div>`);
    for (const card of this.layerMenu.querySelectorAll(".cf-card")) {
      card.onclick = () => {
        if (card.dataset.locked === "true") { SFX.play("ui"); return; }
        SFX.play("ui_big");
        this.showLevelSelect(classId, parseInt(card.dataset.arena, 10));
      };
    }
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
  }

  /** level chooser inside a realm: cinematic realm banner + campaign path,
   *  L1-L4 medallions escalate, L5 = the Warden with a live 3D portrait */
  showLevelSelect(classId, arenaIdx) {
    const a = ARENAS[arenaIdx];
    const col = "#" + a.accent.toString(16).padStart(6, "0");
    const prog = save.get("progress", {});
    const done = prog[a.order] || 0;             // levels completed in this realm
    const bossId = REALM_ROSTERS[a.order].boss;
    const boss = BOSS_TYPES[bossId];
    const bossImg = this.cb.portrait ? this.cb.portrait(bossId) : null;
    const art = `assets/ui/realm_${a.order}.jpg?v=8`;
    const ROMAN = ["I", "II", "III", "IV"];
    const nodes = [];
    for (let l = 0; l < LEVELS_PER_REALM; l++) {
      const isBoss = l === LEVELS_PER_REALM - 1;
      const unlocked = l <= done;
      const cleared = l < done;
      const next = l === done;
      const size = isBoss ? 106 : 84;
      const border = !unlocked ? "#3a2f4a" : isBoss ? "#ff6a8a" : cleared ? col : GOLD;
      const waves = levelWaves(a.order, l);
      const face = isBoss
        ? (bossImg
          ? `<img src="${bossImg}" style="width:100%;height:100%;object-fit:cover" draggable="false">`
          : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:44px;background:#160c20">👑</div>`)
        : `<div style="position:absolute;inset:0;background:linear-gradient(rgba(16,9,26,${cleared ? ".25" : ".5"}),rgba(16,9,26,${cleared ? ".4" : ".66"})),url(${art}) ${16 + l * 23}% 36%/300% auto"></div>
           <div style="position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:${unlocked ? 30 : 24}px;font-weight:900;font-family:Georgia,serif;color:${unlocked ? "#ffe9a8" : "#7a6a92"};text-shadow:0 2px 8px #000">${unlocked ? ROMAN[l] : "🔒"}</div>`;
      nodes.push(`
        <div class="cf-card" data-level="${l}" data-locked="${!unlocked}" style="position:relative;z-index:2;width:19%;text-align:center;${unlocked ? "" : "opacity:.55;cursor:default"}">
          <div style="position:relative;width:${size}px;height:${size}px;margin:${(110 - size) / 2}px auto 10px">
            <div style="position:absolute;inset:0;border-radius:50%;overflow:hidden;border:3px solid ${border};background:#160c20;box-shadow:0 6px 18px rgba(0,0,0,.55)${cleared ? `,0 0 14px ${col}88` : ""};${next ? "animation:cfPulse 1.8s infinite;" : ""}${unlocked ? "" : "filter:grayscale(.75) brightness(.62);"}">${face}</div>
            ${cleared ? `<div style="position:absolute;top:-3px;right:-3px;width:26px;height:26px;border-radius:50%;background:#12351d;border:2px solid #7dff9a;color:#7dff9a;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:900">✔</div>` : ""}
            ${isBoss ? `<div style="position:absolute;top:-15px;left:50%;transform:translateX(-50%);font-size:20px;filter:drop-shadow(0 2px 3px #000)">👑</div>` : ""}
          </div>
          ${isBoss
            ? `<div style="font-size:15.5px;font-weight:900;color:#ff9ab0;font-family:Georgia,serif;letter-spacing:1px">${boss.name.split(",")[0].toUpperCase()}</div>
               <div style="font-size:10.5px;color:#cbbfe0;font-style:italic">${(boss.name.split(",")[1] || "Realm Warden").trim()}</div>
               <div style="font-size:9.5px;font-weight:800;letter-spacing:2px;color:#ff6a8a;margin-top:3px">☠ BOSS FIGHT</div>`
            : `<div style="font-size:14px;font-weight:900;color:${unlocked ? col : "#6a5a80"}">LEVEL ${l + 1}</div>
               <div style="font-size:10px;color:${unlocked ? col : "#5a4c70"};letter-spacing:3px;margin-top:2px;opacity:.9">${"◆".repeat(waves)}</div>
               <div style="font-size:9px;letter-spacing:1.5px;color:#8a7aa8;margin-top:1px">${waves} WAVES</div>`}
          ${next ? `<div style="display:inline-block;margin-top:6px;font-size:9.5px;font-weight:900;letter-spacing:2px;color:#120a1e;background:${isBoss ? "#ff6a8a" : GOLD};border-radius:6px;padding:2.5px 9px">▶ NEXT</div>` : ""}
        </div>`);
    }
    const prog01 = Math.min(1, done / (LEVELS_PER_REALM - 1)) * 100;
    this._menu(`
      <div style="width:min(960px,94vw);position:relative;z-index:2;animation:cfPop .45s ease-out">
        <div style="position:relative;height:min(200px,26vh);border-radius:16px;overflow:hidden;border:1.5px solid rgba(232,184,58,.55);box-shadow:0 12px 38px rgba(0,0,0,.65);background:url(${art}) center 30%/cover">
          <div style="position:absolute;inset:0;background:linear-gradient(180deg,rgba(10,6,16,.08) 32%,rgba(13,8,20,.92) 100%)"></div>
          <div style="position:absolute;left:24px;bottom:14px;text-align:left">
            <div style="font-size:12px;letter-spacing:4px;color:#cdb8ee;text-shadow:0 2px 5px #000">REALM ${a.order}</div>
            <div style="font-size:min(40px,6vw);font-weight:900;color:${col};font-family:Georgia,serif;line-height:1.08;text-shadow:0 3px 14px rgba(0,0,0,.95)">${a.name.toUpperCase()}</div>
            <div style="font-size:12.5px;color:#e8dcc8;font-style:italic;text-shadow:0 2px 4px #000">${a.tagline}</div>
          </div>
          <div style="position:absolute;right:16px;bottom:14px;${frameCss}padding:6px 13px;font-size:12px;font-weight:800;color:${done >= LEVELS_PER_REALM ? "#7dff9a" : GOLD}">${done >= LEVELS_PER_REALM ? "✔ REALM CLEARED" : done + " / " + LEVELS_PER_REALM + " CLEARED"}</div>
        </div>
        <div style="position:relative;display:flex;justify-content:space-between;align-items:flex-start;margin-top:26px">
          <div style="position:absolute;left:9%;right:9%;top:54px;height:3px;border-radius:2px;z-index:1;background:linear-gradient(90deg,${col} 0%,${col} ${prog01}%,rgba(130,110,160,.28) ${prog01}%,rgba(130,110,160,.28) 100%)"></div>
          ${nodes.join("")}
        </div>
        ${this.runSetupHTML(classId)}
        <div style="text-align:center"><div id="cf-back" class="cf-btn" style="display:inline-block;margin-top:18px;padding:9px 26px;${frameCss}font-size:14px">← Realms</div></div>
      </div>`);
    this.wireRunSetup(this.layerMenu, classId, () => this.showLevelSelect(classId, arenaIdx));
    for (const card of this.layerMenu.querySelectorAll(".cf-card")) {
      card.onclick = () => {
        if (card.dataset.locked === "true") { SFX.play("ui"); return; }
        SFX.play("ui_big");
        this.cb.onStart && this.cb.onStart(classId, arenaIdx, parseInt(card.dataset.level, 10));
      };
    }
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showArenaSelect(classId); };
  }

  // ── VERSUS ────────────────────────────────────────────────────────────────

  showVersusModes() {
    this._stopLobby();
    const modes = [
      { id: "ffa", icon: "\uD83D\uDD25", name: "FREE-FOR-ALL", desc: "5 champions. First to 10 kills. Respawns.", players: "5 players" },
      { id: "duel", icon: "\u2694\uFE0F", name: "DUEL", desc: "1v1 · best of 5 rounds. No respawns.", players: "2 players" },
      { id: "teams", icon: "\uD83D\uDEE1", name: "TEAMS", desc: "2v2 · best of 5 team wipes.", players: "4 players" },
      { id: "online", icon: "\uD83C\uDF10", name: "ONLINE DUEL", desc: "1v1 against a real player. Quick match or a private room code.", players: "2 real players", online: true },
    ];
    const cards = modes.map((m) => `
      <div class="cf-card" data-mode="${m.id}" style="${frameCss}width:210px;padding:20px 16px;text-align:center">
        <div style="font-size:42px">${m.icon}</div>
        <div style="font-size:20px;font-weight:900;color:#ff9ab0;margin-top:6px">${m.name}</div>
        <div style="font-size:12px;color:#cbbfe0;min-height:40px;margin-top:6px">${m.desc}</div>
        <div style="font-size:11px;color:#8a7aa8;margin-top:6px">${m.online ? m.players : m.players + " · quick match fills with AI champions"}</div>
      </div>`).join("");
    this._menu(`
      <div style="text-align:center;position:relative;z-index:2">
        <div style="font-size:34px;font-weight:900;color:#ff9ab0;margin-bottom:20px;font-family:Georgia,serif">VERSUS ARENAS</div>
        <div style="display:flex;gap:18px;justify-content:center;flex-wrap:wrap">${cards}</div>
        <div id="cf-back" class="cf-btn" style="display:inline-block;margin-top:24px;padding:9px 26px;${frameCss}font-size:14px">\u2190 Title</div>
      </div>`);
    for (const card of this.layerMenu.querySelectorAll(".cf-card"))
      card.onclick = () => { SFX.play("ui_big"); if (card.dataset.mode === "online") this.showOnline(); else this.showLobby(card.dataset.mode); };
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
  }

  _stopLobby() {
    if (this._lobbyTimer) { clearInterval(this._lobbyTimer); this._lobbyTimer = null; }
    this._lobby = null;
  }

  /** matchmaking lobby: slots, search timer, cancel, vote-to-start, countdown */
  showLobby(modeId) {
    this._stopLobby();
    const slots = modeId === "ffa" ? 5 : modeId === "duel" ? 2 : 4;
    const L = this._lobby = {
      modeId, slots, classId: "warrior", arenaIdx: Math.floor(Math.random() * 5),
      private: false, code: "TD-" + Math.random().toString(36).slice(2, 6).toUpperCase(),
      ai: save.get("pvp_ai", "normal"), isHost: true,   // room creator; joiners of net rooms will get false
      members: [{ name: "You", classId: "warrior", isLocal: true, ready: false, isBot: false }],
      searchT: 0, nextJoinT: rand(2.5, 4.5), countdown: null,
    };
    const render = () => this._renderLobby();
    this._lobbyTimer = setInterval(() => {
      const l = this._lobby;
      if (!l || l.countdown != null) return;
      l.searchT += 0.5;
      if (!l.private && l.members.length < l.slots) {
        l.nextJoinT -= 0.5;
        if (l.nextJoinT <= 0) {
          l.nextJoinT = rand(2.5, 5);
          l.members.push({ name: botName(), classId: botClass(), isBot: true, ready: false, readyIn: rand(1, 2.5) });
        }
      }
      for (const m of l.members) {
        if (m.isBot && !m.ready) { m.readyIn -= 0.5; if (m.readyIn <= 0) m.ready = true; }
      }
      // no auto-launch: only the room creator starts the match
      render();
    }, 500);
    render();
  }

  _beginLobbyCountdown() {
    const l = this._lobby;
    if (!l || l.countdown != null) return;
    l.countdown = 3;
    const tick = () => {
      if (!this._lobby) return;
      if (l.countdown <= 0) { this._launchLobby(); return; }
      SFX.play("ui_big");
      this._renderLobby();
      l.countdown--;
      setTimeout(tick, 1000);
    };
    tick();
  }

  _launchLobby() {
    const l = this._lobby;
    this._stopLobby();
    // fill empty slots with AI, assign teams
    const roster = [];
    const members = [...l.members];
    while (members.length < l.slots) members.push({ name: botName(), classId: botClass(), isBot: true });
    members.forEach((m, i) => {
      let team;
      if (l.modeId === "ffa") team = "T" + i;
      else if (l.modeId === "duel") team = i === 0 ? "A" : "B";
      else team = i < 2 ? "A" : "B";
      roster.push({ classId: m.isLocal ? l.classId : m.classId, name: m.isLocal ? "You" : m.name, isBot: !m.isLocal, isLocal: !!m.isLocal, team, skill: ({ easy: 0.7, normal: 1.0, hard: 1.3, brutal: 1.6 }[l.ai] || 1) * rand(0.95, 1.05) });
    });
    this.cb.onStartVersus && this.cb.onStartVersus(l.modeId, l.classId, l.arenaIdx, roster);
  }

  _renderLobby() {
    const l = this._lobby;
    if (!l) return;
    const modeName = l.modeId === "ffa" ? "FREE-FOR-ALL" : l.modeId === "duel" ? "DUEL \u00B7 Bo3" : "TEAMS 2v2 \u00B7 Bo3";
    const arena = ARENAS[l.arenaIdx];
    const classChips = Object.entries(CLASSES).map(([id, c]) => `
      <div class="cf-btn lobby-class" data-cls="${id}" style="${frameCss}padding:7px 14px;font-size:13px;font-weight:800;${l.classId === id ? `border-color:${c.uiColor};color:${c.uiColor}` : "opacity:.6"}">${c.portrait} ${c.name}</div>`).join("");
    const rows = [];
    for (let i = 0; i < l.slots; i++) {
      const m = l.members[i];
      const teamTag = l.modeId === "teams" ? `<span style="color:${i < 2 ? "#7dbaff" : "#ff9a8a"};font-weight:800">${i < 2 ? "ALLY" : "ENEMY"}</span> ` : "";
      rows.push(m ? `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 14px;${frameCss}margin-top:8px">
          <span style="font-size:14px">${teamTag}${m.isLocal ? "\u27A4 <b>You</b>" : m.name} ${m.isBot ? '<span style="font-size:10px;color:#8a7aa8">AI</span>' : ""} <span style="opacity:.6;font-size:12px">${CLASSES[m.isLocal ? l.classId : m.classId].portrait}</span></span>
          <span style="font-size:12px;font-weight:800;color:${m.ready ? "#7dff9a" : "#8a7aa8"}">${m.ready ? "READY" : "\u2026"}</span>
        </div>` : `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:8px 14px;${frameCss}margin-top:8px;opacity:.45">
          <span style="font-size:13px;color:#8a7aa8">${l.private ? "Waiting for a friend\u2026" : "Searching\u2026"}</span>
          <span style="font-size:11px;color:#8a7aa8">AI fills on start</span>
        </div>`);
    }
    const me = l.members.find((m) => m.isLocal);
    const readyCount = l.members.filter((m) => m.ready).length;
    const allReady = me.ready && l.members.every((m) => m.ready);
    const mainBtn = !me.ready
      ? `<div id="lb-ready" class="cf-btn" style="${frameCss}padding:12px 30px;font-size:16px;font-weight:900;animation:cfPulse 2s infinite">READY UP</div>`
      : allReady && l.isHost
        ? `<div id="lb-start" class="cf-btn" style="${frameCss}padding:12px 34px;font-size:16px;font-weight:900;border-color:#7dff9a;color:#7dff9a;animation:cfPulse 1.6s infinite">▶ START MATCH</div>`
        : `<div style="${frameCss}padding:12px 30px;font-size:15px;font-weight:800;color:#7dff9a">READY ✓ (${readyCount}/${l.members.length})${l.isHost ? " — waiting on champions…" : " — waiting for host…"}</div>`;
    const center = l.countdown != null
      ? `<div style="font-size:44px;font-weight:900;color:#ffd24a;font-family:Georgia,serif;animation:cfPop .4s">STARTING IN ${l.countdown}…</div>`
      : `<div style="display:flex;gap:12px;justify-content:center;margin-top:16px">
          ${mainBtn}
          <div id="lb-cancel" class="cf-btn" style="${frameCss}padding:12px 26px;font-size:14px;font-weight:700;color:#ff8a8a">CANCEL</div>
        </div>`;
    this._menu(`
      <div style="text-align:center;max-width:560px;width:92vw;position:relative;z-index:2">
        <div style="font-size:28px;font-weight:900;color:#ff9ab0;font-family:Georgia,serif">${modeName}</div>
        <div style="font-size:12px;color:#8a7aa8;margin-top:2px">Searching ${Math.floor(l.searchT)}s \u00B7 quick matches always include AI champions</div>
        <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:12px">${classChips}</div>
        <div style="display:flex;gap:6px;justify-content:center;align-items:center;margin-top:10px;flex-wrap:wrap"><span style="font-size:11px;color:#8a7aa8;letter-spacing:1.5px">AI SKILL</span>
          ${[["easy","EASY"],["normal","NORMAL"],["hard","HARD"],["brutal","BRUTAL"]].map(([id, nm]) => `<div class="cf-btn lobby-ai" data-ai="${id}" style="${frameCss}min-height:44px;display:inline-flex;align-items:center;padding:4px 12px;font-size:12px;font-weight:800;${l.ai === id ? "border-color:#ff9ab0;color:#ff9ab0" : "opacity:.6"}">${nm}</div>`).join("")}</div>
        <div style="display:flex;gap:8px;justify-content:center;margin-top:10px">
          <div id="lb-arena" class="cf-btn" style="${frameCss}padding:6px 14px;font-size:12px">\uD83C\uDFDF ${arena.name} \u21BB</div>
          <div id="lb-priv" class="cf-btn" style="${frameCss}padding:6px 14px;font-size:12px;${l.private ? "color:#7dff9a" : ""}">${l.private ? `\uD83D\uDD12 PRIVATE \u00B7 CODE ${l.code}` : "\uD83C\uDF10 QUICK MATCH"}</div>
        </div>
        <div style="max-height:38vh;overflow-y:auto;margin-top:8px">${rows.join("")}</div>
        ${center}
      </div>`);
    const M = this.layerMenu;
    for (const chip of M.querySelectorAll(".lobby-class"))
      chip.onclick = () => { l.classId = chip.dataset.cls; SFX.play("ui"); this._renderLobby(); };
    for (const b of M.querySelectorAll(".lobby-ai")) b.onclick = () => { l.ai = b.dataset.ai; save.set("pvp_ai", l.ai); SFX.play("ui"); this._renderLobby(); };
    const ar = M.querySelector("#lb-arena");
    if (ar) ar.onclick = () => { l.arenaIdx = (l.arenaIdx + 1) % ARENAS.length; SFX.play("ui"); this._renderLobby(); };
    const pv = M.querySelector("#lb-priv");
    if (pv) pv.onclick = () => { l.private = !l.private; SFX.play("ui"); this._renderLobby(); };
    const rd = M.querySelector("#lb-ready");
    if (rd) rd.onclick = () => {
      l.members.find((m) => m.isLocal).ready = true;
      SFX.play("ui_big");
      this._renderLobby();
    };
    // host authority: only the room creator can launch the match (net-room
    // joiners will see "waiting for host" when online rooms land)
    const st = M.querySelector("#lb-start");
    if (st) st.onclick = () => { if (l.isHost) { SFX.play("ui_big"); this._beginLobbyCountdown(); } };
    const cx = M.querySelector("#lb-cancel");
    if (cx) cx.onclick = () => { SFX.play("ui"); this._stopLobby(); this.showVersusModes(); };
  }

  /** local STATS panel — the player's own records. True player-vs-player
   *  leaderboards (most damage, best W/L, per-class tabs) ship with online. */
  showStats() {
    const s = save.get("pvp_stats", { modes: {}, classes: {}, records: [] });
    const recs = s.records || [];
    const tGames = Object.values(s.modes).reduce((n, m) => n + m.games, 0);
    const tWins = Object.values(s.modes).reduce((n, m) => n + m.wins, 0);
    const tDmg = Object.values(s.classes).reduce((n, c) => n + (c.dmg || 0), 0);
    const pct = (w, g) => (g ? Math.round((w / g) * 100) + "%" : "—");
    const chip = (label, val, col) => `
      <div style="flex:1;text-align:center;padding:10px 4px;border:1.5px solid rgba(232,184,58,.4);border-radius:12px;background:rgba(36,20,54,.5)">
        <div style="font-size:21px;font-weight:900;color:${col}">${val}</div>
        <div style="font-size:9.5px;letter-spacing:1.5px;color:#8a7aa8;margin-top:2px">${label}</div></div>`;
    const modeRow = (id, label) => {
      const m = s.modes[id] || { games: 0, wins: 0 };
      return `<div style="display:flex;justify-content:space-between;font-size:14px;padding:6px 0;border-bottom:1px solid rgba(232,184,58,.15)">
        <span style="color:#e8dcc8">${label}</span><span style="color:#ffd24a;font-weight:800">${m.wins} W — ${m.games - m.wins} L
        <span style="color:#8a7aa8;font-size:12px;font-weight:600">· ${pct(m.wins, m.games)}</span></span></div>`;
    };
    const clsRows = Object.entries(CLASSES).map(([id, c]) => {
      const st = s.classes[id] || { games: 0, wins: 0, kills: 0, dmg: 0 };
      const best = recs.reduce((b, r) => (r.cls === id && r.dmg > b ? r.dmg : b), 0);
      return `<div style="display:flex;justify-content:space-between;font-size:13.5px;padding:6px 0;border-bottom:1px solid rgba(232,184,58,.12)">
        <span style="color:${c.uiColor};font-weight:800">${c.portrait} ${c.name} <span style="color:#8a7aa8;font-weight:600;font-size:11.5px">${pct(st.wins, st.games)} WR</span></span>
        <span style="color:#cbbfe0">${st.wins}W · ${st.kills} kills · ${formatScore(st.dmg)} dmg${best ? ` · best ${formatScore(best)}` : ""}</span></div>`;
    }).join("");
    const recRows = recs.slice(0, 8).map((r) => `
      <div style="display:flex;justify-content:space-between;font-size:12px;padding:4px 0;color:${r.won ? "#7dff9a" : "#b8a0a8"}">
        <span>${r.won ? "✅" : "❌"} ${r.mode.toUpperCase()} · ${CLASSES[r.cls]?.portrait || ""} ${r.kills}K/${r.deaths}D</span>
        <span>${formatScore(r.dmg)} dmg</span></div>`).join("") || `<div style="font-size:13px;color:#8a7aa8">No matches yet — enter the VERSUS arenas!</div>`;
    this._menu(`
      <div style="${frameCss}width:min(560px,92vw);padding:24px 30px;position:relative;z-index:2;max-height:82vh;overflow-y:auto">
        <div style="font-size:28px;font-weight:900;color:${GOLD};text-align:center;font-family:Georgia,serif">YOUR STATS</div>
        <div style="font-size:11px;color:#8a7aa8;text-align:center;margin-bottom:12px">Local records — player leaderboards arrive with online play</div>
        <div style="display:flex;gap:10px">${chip("WIN RATE", pct(tWins, tGames), "#ffd24a")}${chip("TOTAL WINS", tWins, "#7dff9a")}${chip("DAMAGE DEALT", formatScore(tDmg), "#ff9ab0")}</div>
        <div style="font-size:13px;font-weight:800;color:#ff9ab0;letter-spacing:2px;margin-top:16px">MODE RECORDS</div>
        ${modeRow("ffa", "🔥 Free-for-all")}${modeRow("duel", "⚔️ Duel")}${modeRow("teams", "🛡 Teams 2v2")}${modeRow("online", "🌐 Online Duel")}
        <div style="font-size:13px;font-weight:800;color:#ff9ab0;letter-spacing:2px;margin-top:16px">PER CLASS</div>
        ${clsRows}
        <div style="font-size:13px;font-weight:800;color:#ff9ab0;letter-spacing:2px;margin-top:16px">RECENT MATCHES</div>
        ${recRows}
        <div id="cf-back" class="cf-btn" style="display:block;margin:18px auto 0;width:130px;text-align:center;padding:9px 0;${frameCss}font-size:14px;font-weight:700">← BACK</div>
      </div>`);
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
  }

  /** versus: repurpose the wave box for mode status (null restores nothing) */
  setMatchStatus(text, sub, accent) {
    if (text == null) return;
    this.elWave.querySelector("#cf-wavetxt").textContent = text;
    const a = this.elWave.querySelector("#cf-arenatxt");
    a.textContent = sub || "";
    a.style.color = accent || "#b89ae0";
  }

  /** live K/D board (right side, under the wave/status box) */
  setScoreboard(champions, modeId, roundWins) {
    if (!this._scorePanel) {
      this._scorePanel = el("div", `position:absolute;top:calc(76px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));${frameCss}padding:8px 12px;min-width:170px;display:none;font-size:12.5px;`);
      this.layerGame.appendChild(this._scorePanel);
    }
    if (!champions) { this._scorePanel.style.display = "none"; return; }
    this._scorePanel.style.display = "block";
    const rows = [...champions].sort((a, b) => b.kills - a.kills).map((c) => {
      const teamCol = modeId === "teams" ? (c.team === "A" ? "#7dbaff" : "#ff9a8a") : c.isLocal ? "#ffd24a" : "#cbbfe0";
      return `<div style="display:flex;justify-content:space-between;gap:10px;padding:2px 0;color:${teamCol};${c.dead ? "opacity:.5" : ""}">
        <span>${c.isLocal ? "\u27A4 " : ""}${c.name}</span><span>\u2694${c.kills} \uD83D\uDC80${c.deaths}</span></div>`;
    }).join("");
    const pips = modeId !== "ffa" && roundWins
      ? `<div style="text-align:center;font-size:13px;font-weight:900;color:#ffd24a;margin-bottom:2px">${Object.entries(roundWins).map(([t, w]) => `${t}:${w}`).join(" \u00B7 ") || "0 \u00B7 0"}</div>` : "";
    this._scorePanel.innerHTML = pips + rows;
  }

  // Safe centring: margin:auto centres short menus but lets tall ones scroll from the top
  // (flex align-items:center clipped the top of tall menus on short/landscape-phone screens).
  _scrollWrap(inner) {
    return `<div style="position:absolute;inset:0;overflow-y:auto;overflow-x:hidden;display:flex;-webkit-overflow-scrolling:touch;overscroll-behavior:contain"><div style="margin:auto;max-width:100%;padding:8px 0">${inner}</div></div>`;
  }

  _menuClear(inner) {
    // transparent menu: light vignette only — the live 3D scene shows through
    this.layerMenu.style.display = "flex";
    this.layerMenu.style.cssText += "align-items:center;justify-content:center;";
    this.layerMenu.innerHTML = `
      <div style="position:absolute;inset:0;background:radial-gradient(ellipse at 50% 42%,transparent 34%,rgba(8,4,14,.62) 100%)"></div>` + this._scrollWrap(inner);
    this.layerGame.style.display = "none";
  }

  _menu(inner) {
    this.layerMenu.style.display = "flex";
    this.layerMenu.style.cssText += "align-items:center;justify-content:center;";
    // house menu pattern: full-bleed key art + Ken Burns drift + radial/linear scrim
    this.layerMenu.innerHTML = `
      <div style="position:absolute;inset:0;background:url(menu_bg.png?v=8) center/cover no-repeat,
        radial-gradient(ellipse at 50% 30%,#2a1038,#0b0710 75%)"></div>
      <div style="position:absolute;inset:0;background:radial-gradient(ellipse at center,rgba(8,4,14,.28) 0%,rgba(8,4,14,.82) 100%),
        linear-gradient(rgba(10,6,20,.30),rgba(10,6,20,.72))"></div>` + this._scrollWrap(inner);
    this.layerGame.style.display = "none";
  }

  hideMenus() { this.layerMenu.style.display = "none"; this.layerGame.style.display = "block"; }

  // ============ IN-GAME HUD ===============================================

  _buildGameHud() {
    const L = this.layerGame;
    // top-left: portrait + hearts + gold
    this.elPortrait = el("div", `position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px));display:flex;gap:10px;align-items:center;`);
    this.elPortrait.innerHTML = `
      <div id="cf-face" style="width:56px;height:56px;border-radius:50%;${frameCss}display:flex;align-items:center;justify-content:center;font-size:30px">⚔️</div>
      <div><div id="cf-hearts" style="font-size:20px;letter-spacing:2px;text-shadow:0 2px 3px #000"></div>
      <div style="font-size:15px;color:${GOLD};font-weight:800;text-shadow:0 2px 3px #000">🪙 <span id="cf-gold">0</span></div></div>`;
    // top-center: score + combo
    this.elScoreWrap = el("div", "position:absolute;top:10px;left:50%;transform:translateX(-50%);text-align:center;");
    this.elScoreWrap.innerHTML = `
      <div id="cf-score" style="font-size:30px;font-weight:900;color:#fff;text-shadow:0 0 12px rgba(232,184,58,.8),0 2px 4px #000;font-family:Georgia,serif">0</div>
      <div id="cf-combo" style="font-size:22px;font-weight:900;color:#ffd24a;text-shadow:0 0 10px rgba(255,150,40,.9),0 2px 3px #000;opacity:0"></div>`;
    // top-right: wave + arena
    this.elWave = el("div", `position:absolute;top:calc(12px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));text-align:right;${frameCss}padding:8px 14px;`);
    this.elWave.innerHTML = `<div id="cf-wavetxt" style="font-size:19px;font-weight:900">WAVE 1/5</div>
      <div id="cf-arenatxt" style="font-size:12px;color:#b89ae0"></div>`;
    // bottom-right: ability cluster (industry-standard diamond: big basic in the
    // corner, three specials arced around it — NOT a flat row)
    this.elAbil = el("div", "position:absolute;bottom:calc(48px + env(safe-area-inset-bottom,0px));right:calc(14px + env(safe-area-inset-right,0px));width:196px;height:196px;pointer-events:auto;"); // 48px clears the game_controls bar (fullscreen/mute) in the corner
    // bottom-left utility column by the movement thumb: TAB swap on top
    // (warrior only), SHIFT movement skill under it (all classes)
    this.elToggle = el("div", "position:absolute;bottom:calc(96px + env(safe-area-inset-bottom,0px));left:calc(18px + env(safe-area-inset-left,0px));pointer-events:auto;display:none;flex-direction:column;align-items:center;gap:10px;");
    // toast (bestiary discoveries etc.)
    this.elToast = el("div", "position:absolute;top:74px;left:50%;transform:translateX(-50%);pointer-events:none;");
    // bottom-left joystick zone
    this.elJoyZone = el("div", "position:absolute;bottom:0;left:0;width:45%;height:55%;pointer-events:auto;");
    this.elJoyBase = el("div", `position:absolute;width:110px;height:110px;border-radius:50%;border:2px solid rgba(232,184,58,.5);
      background:radial-gradient(circle,rgba(122,77,207,.25),rgba(20,10,32,.5));display:none;`);
    this.elJoyKnob = el("div", `position:absolute;width:48px;height:48px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#ffe9a8,${GOLD});
      box-shadow:0 0 12px rgba(232,184,58,.8);display:none;`);
    this.elJoyZone.append(this.elJoyBase, this.elJoyKnob);
    // tutorial hint
    this.elHint = el("div", `position:absolute;bottom:120px;left:50%;transform:translateX(-50%);${frameCss}padding:9px 20px;font-size:14px;opacity:0;transition:opacity .4s;text-align:center;max-width:90vw`);
    L.append(this.elPortrait, this.elScoreWrap, this.elWave, this.elAbil, this.elToggle, this.elToast, this.elJoyZone, this.elHint);
    this._bindJoystick();
    this._score = 0; this._scoreShown = 0;
  }

  /** build ability buttons for a kit; called on class pick and warrior mode swap */
  setKit(cls, kit, modeIdx, modeCount) {
    this.elAbil.innerHTML = "";
    this._btns = [];
    // diamond cluster positions (px from the container's bottom-right)
    const SLOTS = [{ r: 104, b: 0 }, { r: 88, b: 88 }, { r: 0, b: 104 }];
    const mkBtn = (def, idx, big) => {
      const size = big ? 86 : 62;
      const pos = big ? { r: 0, b: 0 } : SLOTS[idx];
      const wrap = el("div", `position:absolute;right:${pos.r}px;bottom:${pos.b}px;width:${size}px;height:${size}px;`);
      const btn = el("div", `position:absolute;inset:0;border-radius:50%;overflow:hidden;${frameCss}display:flex;align-items:center;justify-content:center;
        font-size:${big ? 36 : 25}px;border-color:${cls.uiColor};
        background:url(assets/ui/sk_${def.id}.jpg?v=7) center/cover, rgba(16,8,26,.92);text-shadow:0 0 8px #000;`, "");
      btn.className = "cf-btn";
      // spell/action name banner inside the card (owner request); long
      // single-word names (EARTHSPLITTER) shrink to clear the circle chord
      const nfs = big ? 8.5 : def.name.length > 11 ? 5.5 : 6.5;
      btn.appendChild(el("div", `position:absolute;left:0;right:0;bottom:0;text-align:center;font-size:${nfs}px;line-height:1.15;font-weight:800;letter-spacing:.2px;color:#ffe9a8;background:rgba(8,4,14,.72);padding:2px 5px 3px;pointer-events:none`, def.name.toUpperCase()));
      const cd = el("div", `position:absolute;inset:0;border-radius:50%;background:conic-gradient(rgba(8,4,14,.85) 0turn, transparent 0turn);pointer-events:none;`);
      const cdTxt = el("div", `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:${big ? 22 : 17}px;font-weight:900;color:#fff;text-shadow:0 0 6px #000;pointer-events:none;opacity:0`);
      // hotkey tag rides the TOP corner so it never covers the name strip
      const key = el("div", `position:absolute;top:-4px;right:-2px;background:#241436;border:1.5px solid ${GOLD};border-radius:6px;font-size:${big ? 9 : 10}px;font-weight:800;color:${GOLD};padding:1px 5px;pointer-events:none`, big ? "LMB" : String(idx + 1));
      wrap.append(btn, cd, cdTxt, key);
      const down = (e) => { e.preventDefault(); big ? this.input.touchBasic(true) : this.input.touchAbility(idx, true); };
      const up = () => { big ? this.input.touchBasic(false) : this.input.touchAbility(idx, false); };
      btn.onpointerdown = down; btn.onpointerup = up; btn.onpointerleave = up;
      this.elAbil.appendChild(wrap);
      return { cd, cdTxt, btn };
    };
    for (let i = 0; i < kit.abilities.length; i++) this._btns.push(mkBtn(kit.abilities[i], i, false));
    this._basicBtn = mkBtn(kit.basic, -1, true);
    // LEFT utility column (owner: SHIFT lives on the left, under the TAB):
    // TAB swap on top for the warrior, SHIFT skill chip below it — and for
    // classes without a mode swap the SHIFT chip alone holds the column
    this.elToggle.style.display = "flex";
    this.elToggle.innerHTML = "";
    if (modeCount > 1) {
      const twrap = el("div", "text-align:center");
      const tog = el("div", `position:relative;width:58px;height:58px;border-radius:14px;${frameCss}display:flex;flex-direction:column;align-items:flex-end;justify-content:flex-end;font-size:22px;border-color:${cls.uiColor};overflow:hidden;
        background:url(assets/ui/sk_swap.jpg?v=7) center/cover, rgba(16,8,26,.92)`, `<div style="width:100%;text-align:center;font-size:8.5px;color:#ffe9a8;font-weight:800;background:rgba(8,4,14,.7);padding:1px 0">TAB</div>`);
      tog.className = "cf-btn";
      const togCd = el("div", `position:absolute;inset:0;background:conic-gradient(rgba(8,4,14,.85) 0turn, transparent 0turn);pointer-events:none;`);
      tog.appendChild(togCd);
      this._swapCdEl = togCd;
      tog.onpointerdown = (e) => { e.preventDefault(); this.input.touchToggle(); };
      const label = el("div", `margin-top:4px;text-align:center;font-size:10px;font-weight:800;color:${cls.uiColor};text-shadow:0 1px 2px #000;letter-spacing:.5px`, kit.label.toUpperCase());
      twrap.append(tog, label);
      this.elToggle.appendChild(twrap);
    } else this._swapCdEl = null;
    // SHIFT movement skill chip (all classes)
    const dashType = cls.name === "Warrior" ? "lunge" : cls.name === "Archer" ? "roll" : "blink";
    const dwrap = el("div", `position:relative;width:48px;height:48px;margin-bottom:5px`);
    const dbtn = el("div", `position:absolute;inset:0;border-radius:50%;overflow:hidden;${frameCss}border-color:${cls.uiColor};
      background:url(assets/ui/sk_dash_${dashType}.jpg?v=7) center/cover, rgba(16,8,26,.92);`, "");
    dbtn.className = "cf-btn";
    dbtn.appendChild(el("div", `position:absolute;left:0;right:0;bottom:0;text-align:center;font-size:6.5px;font-weight:800;letter-spacing:.4px;color:#ffe9a8;background:rgba(8,4,14,.72);padding:2px 2px 3px;pointer-events:none`, dashType.toUpperCase()));
    const dcd = el("div", `position:absolute;inset:0;border-radius:50%;background:conic-gradient(rgba(8,4,14,.85) 0turn, transparent 0turn);pointer-events:none;`);
    const dtxt = el("div", `position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:14px;font-weight:900;color:#fff;text-shadow:0 0 6px #000;pointer-events:none;opacity:0`);
    // hotkey tag rides the TOP-right corner (matches the 1/2/3/LMB tags) so it
    // never covers the skill name at the bottom of the chip (owner)
    const dkey = el("div", `position:absolute;top:-5px;right:-4px;background:#241436;border:1.5px solid ${GOLD};border-radius:6px;font-size:8px;font-weight:800;color:${GOLD};padding:1px 4px;pointer-events:none`, "SHIFT");
    dwrap.append(dbtn, dcd, dtxt, dkey);
    dbtn.onpointerdown = (e) => { e.preventDefault(); this.input.touchDash(); };
    this.elToggle.appendChild(dwrap);
    this._btns.push({ cd: dcd, cdTxt: dtxt, btn: dbtn });
    this.elFace().textContent = cls.portrait;
  }

  /** TAB weapon-swap cooldown radial */
  setSwapCd(frac, secs) {
    if (this._swapCdEl) this._swapCdEl.style.background = `conic-gradient(rgba(8,4,14,.85) ${clamp(frac, 0, 1)}turn, transparent ${clamp(frac, 0, 1)}turn)`;
  }

  /** short top toast (bestiary discoveries, etc.) */
  toast(text, color = "#8ae0ff") {
    const t = el("div", `${frameCss}padding:8px 18px;font-size:14px;font-weight:800;color:${color};white-space:nowrap;
      position:absolute;left:50%;animation:cfToastIn 2.6s ease forwards;`, text);
    this.elToast.appendChild(t);
    setTimeout(() => t.remove(), 2700);
  }

  elFace() { return this.elPortrait.querySelector("#cf-face"); }

  /** radial cooldown fill: remaining 0..1 (0 = ready) */
  setCooldowns(rem) {
    for (let i = 0; i < this._btns.length; i++) {
      const b = this._btns[i], r = clamp(rem[i]?.frac ?? 0, 0, 1);
      b.cd.style.background = `conic-gradient(rgba(8,4,14,.85) ${r}turn, transparent ${r}turn)`;
      b.cdTxt.style.opacity = r > 0 ? "1" : "0";
      if (r > 0) b.cdTxt.textContent = rem[i].secs >= 1 ? Math.ceil(rem[i].secs) : rem[i].secs.toFixed(1);
      b.btn.style.filter = r > 0 ? "grayscale(.6) brightness(.8)" : "none";
    }
  }

  setHearts(hp, max) {
    // hearts DRAIN smoothly (animated fill, no stepped halves): persistent
    // spans whose colored overlay width transitions on every change
    const elH = this.elPortrait.querySelector("#cf-hearts");
    if (!this._heartFills || this._heartFills.length !== max) {
      elH.innerHTML = "";
      this._heartFills = [];
      for (let i = 0; i < max; i++) {
        const wrap = document.createElement("span");
        wrap.style.cssText = "position:relative;display:inline-block;width:1.3em;overflow:visible";
        wrap.innerHTML = `<span style="filter:grayscale(1) brightness(.35)">❤️</span>`;
        const fill = document.createElement("span");
        fill.style.cssText = "position:absolute;left:0;top:0;overflow:hidden;width:100%;white-space:nowrap;transition:width .45s ease";
        fill.textContent = "❤️";
        wrap.appendChild(fill);
        elH.appendChild(wrap);
        this._heartFills.push(fill);
      }
    }
    for (let i = 0; i < max; i++)
      this._heartFills[i].style.width = `${Math.round(clamp(hp - i, 0, 1) * 100)}%`;
    if (elH.dataset.prev && parseFloat(elH.dataset.prev) > hp) {
      elH.style.animation = "none"; void elH.offsetWidth; elH.style.animation = "cfPop .3s ease-out";
    }
    elH.dataset.prev = String(hp);
  }

  /** boss health bar (top-center, under the score) — null hides it */
  setBoss(name, frac) {
    if (!this._bossBar) {
      this._bossBar = el("div", `position:absolute;top:78px;left:50%;transform:translateX(-50%);width:min(460px,72vw);display:none;text-align:center;`);
      this._bossBar.innerHTML = `<div id="cf-bossname" style="font-size:14px;font-weight:900;color:#ff9ab0;letter-spacing:2px;text-shadow:0 2px 4px #000"></div>
        <div style="height:12px;border:2px solid #e8b83a;border-radius:7px;background:rgba(10,4,16,.8);overflow:hidden;margin-top:3px">
        <div id="cf-bossfill" style="height:100%;width:100%;background:linear-gradient(90deg,#ff2a4a,#ff7a3a);transition:width .2s"></div></div>`;
      this.layerGame.appendChild(this._bossBar);
    }
    if (name == null) { this._bossBar.style.display = "none"; return; }
    this._bossBar.style.display = "block";
    this._bossBar.querySelector("#cf-bossname").textContent = name.toUpperCase();
    this._bossBar.querySelector("#cf-bossfill").style.width = `${Math.round(clamp(frac, 0, 1) * 100)}%`;
  }

  setGold(g) { this.elPortrait.querySelector("#cf-gold").textContent = g; }

  setScore(s) { this._score = s; }

  setWave(n, total, arenaName, accent, levelIdx) {
    const lvl = levelIdx != null ? (levelIdx >= LEVELS_PER_REALM - 1 ? "BOSS · " : `LVL ${levelIdx + 1} · `) : "";
    this.elWave.querySelector("#cf-wavetxt").textContent = `${lvl}WAVE ${n}/${total}`;
    const a = this.elWave.querySelector("#cf-arenatxt");
    a.textContent = arenaName.toUpperCase();
    a.style.color = accent;
  }

  setCombo(mult, hits) {
    const c = this.elScoreWrap.querySelector("#cf-combo");
    if (mult <= 1) { c.style.opacity = "0"; return; }
    c.style.opacity = "1";
    c.textContent = `${mult}x COMBO`;
    c.style.fontSize = `${Math.min(20 + mult, 40)}px`;
  }

  comboPop(mult) {
    const c = this.elScoreWrap.querySelector("#cf-combo");
    c.style.animation = "none"; void c.offsetWidth; c.style.animation = "cfPop .35s ease-out";
  }

  hint(text, dur = 5) {
    this.elHint.innerHTML = text; this.elHint.style.opacity = "1";
    clearTimeout(this._hintT);
    this._hintT = setTimeout(() => { this.elHint.style.opacity = "0"; }, dur * 1000);
  }

  update(dt) {
    // score counts up smoothly
    if (this._scoreShown !== this._score) {
      this._scoreShown += (this._score - this._scoreShown) * Math.min(1, dt * 8);
      if (Math.abs(this._score - this._scoreShown) < 1) this._scoreShown = this._score;
      this.elScoreWrap.querySelector("#cf-score").textContent = formatScore(this._scoreShown);
    }
  }

  // ============ BANNERS / PANELS ==========================================

  banner(text, { color = GOLD, sub = "", dur = 1.6, size = 54 } = {}) {
    // fit the viewport: ~0.62em per glyph + 3px tracking; never wider than 92% of the screen
    const plain = String(text).replace(/<[^>]*>/g, "");
    const per = plain === plain.toUpperCase() ? 0.8 : 0.68;      // bold serif caps run ~0.8em wide; +3px tracking per glyph
    const fit = Math.floor(((window.innerWidth * 0.92) / Math.max(4, plain.length) - 3) / per);
    size = Math.max(22, Math.min(size, fit));
    const b = el("div", `text-align:center;max-width:94vw;animation:cfBannerIn .45s ease-out, cfFadeOut .4s ease-in ${dur - 0.4}s forwards;pointer-events:none`);
    b.innerHTML = `<div style="font-size:${size}px;font-weight:900;color:${color};font-family:Georgia,serif;letter-spacing:3px;
      text-shadow:0 0 24px ${color}88,0 4px 8px #000">${text}</div>` +
      (sub ? `<div style="font-size:18px;color:#e8dcc8;margin-top:6px;text-shadow:0 2px 4px #000">${sub}</div>` : "");
    this.layerBanner.appendChild(b);
    setTimeout(() => b.remove(), dur * 1000 + 100);
  }

  callout(text, color = "#ffd24a") {
    const b = el("div", `position:absolute;top:26%;left:50%;transform:translateX(-50%);font-size:30px;font-weight:900;color:${color};
      font-family:Georgia,serif;letter-spacing:2px;text-shadow:0 0 16px ${color}99,0 3px 5px #000;
      animation:cfBannerIn .3s ease-out, cfFadeOut .3s ease-in .75s forwards;pointer-events:none;white-space:nowrap`, text);
    this.layerBanner.appendChild(b);
    setTimeout(() => b.remove(), 1150);
  }

  /** end-of-arena / victory / game-over panel */
  panel({ title, titleColor = GOLD, lines = [], buttons = [] }) {
    this.clearPanel();
    this._panel = el("div", `position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);${frameCss}
      padding:34px 46px;text-align:center;pointer-events:auto;animation:cfPanelIn .5s ease-out;min-width:320px;max-width:92vw`);
    this._panel.innerHTML =
      `<div style="font-size:38px;font-weight:900;color:${titleColor};font-family:Georgia,serif;letter-spacing:2px;text-shadow:0 0 18px ${titleColor}66">${title}</div>` +
      lines.map((l) => `<div style="font-size:17px;color:#e8dcc8;margin-top:12px">${l}</div>`).join("") +
      `<div style="display:flex;gap:14px;justify-content:center;margin-top:26px;flex-wrap:wrap">` +
      buttons.map((b, i) => `<div class="cf-btn" data-i="${i}" style="${frameCss}padding:12px 30px;font-size:17px;font-weight:800;${i === 0 ? `animation:cfPulse 2s infinite;` : ""}">${b.label}</div>`).join("") +
      `</div>`;
    this.layerBanner.appendChild(this._panel);
    for (const btn of this._panel.querySelectorAll(".cf-btn"))
      btn.onclick = () => { SFX.play("ui_big"); buttons[parseInt(btn.dataset.i, 10)].fn(); };
  }

  clearPanel() { if (this._panel) { this._panel.remove(); this._panel = null; } }

  // ============ JOYSTICK ==================================================

  _bindJoystick() {
    let active = null, baseX = 0, baseY = 0;
    const zone = this.elJoyZone;
    const MAXR = 46;
    zone.addEventListener("pointerdown", (e) => {
      if (e.pointerType !== "touch" && !this.touch) return;
      active = e.pointerId; baseX = e.clientX; baseY = e.clientY;
      try { zone.setPointerCapture(e.pointerId); } catch (_) {}
      this.elJoyBase.style.display = this.elJoyKnob.style.display = "block";
      this._joyPlace(baseX, baseY, baseX, baseY);
    });
    zone.addEventListener("pointermove", (e) => {
      if (e.pointerId !== active) return;
      let dx = e.clientX - baseX, dy = e.clientY - baseY;
      const m = Math.hypot(dx, dy);
      if (m > MAXR) { dx = dx / m * MAXR; dy = dy / m * MAXR; }
      this._joyPlace(baseX, baseY, baseX + dx, baseY + dy);
      this.input.setJoystick(dx / MAXR, dy / MAXR);
    });
    const end = (e) => {
      if (e.pointerId !== active) return;
      active = null;
      this.elJoyBase.style.display = this.elJoyKnob.style.display = "none";
      this.input.setJoystick(0, 0);
    };
    zone.addEventListener("pointerup", end);
    zone.addEventListener("pointercancel", end);
  }

  _joyPlace(bx, by, kx, ky) {
    const r = this.root.getBoundingClientRect();
    this.elJoyBase.style.left = `${bx - r.left - 55}px`; this.elJoyBase.style.top = `${by - r.top - 55}px`;
    this.elJoyKnob.style.left = `${kx - r.left - 24}px`; this.elJoyKnob.style.top = `${ky - r.top - 24}px`;
  }
}

installExtras(HUD);
installOnlineUI(HUD);
installUX(HUD);
