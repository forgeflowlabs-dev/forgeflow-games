/**
 * Crater Kings — Sleek Modern Tactical UI, Live-3D Tank Armory, Conquest Campaign Map & Gold Ledger (`runtime/ui/ck_ui.js`).
 */
import { FALL } from "../sim/hazards.js";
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

const EMBLEM_GLYPHS = {
  chevron: "▲",
  ring: "●",
  diamond: "◆",
  cross: "✚",
  star: "★",
  hex: "⬢",
};

const CREST_SVG = `
<svg class="ck-crest-svg" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
  <polygon points="32,3 58,14 54,46 32,61 10,46 6,14" fill="#131b2b" stroke="#fbbf24" stroke-width="2.4"/>
  <polygon points="32,8 52,17 49,43 32,55 15,43 12,17" fill="#0b101c" stroke="rgba(253,224,71,0.38)" stroke-width="1"/>
  <path d="M16 42 L46 18 L50 22 L20 46 Z" fill="#fbbf24"/>
  <path d="M48 42 L18 18 L14 22 L44 46 Z" fill="#f59e0b"/>
  <circle cx="32" cy="33" r="8" fill="#ea580c" stroke="#fef08a" stroke-width="2"/>
  <polygon points="32,11 35.5,20 32,18 28.5,20" fill="#fef08a"/>
</svg>`;

function weaponIconSvg(wid) {
  if (wid === "cluster") {
    return `<svg width="16" height="13" viewBox="0 0 22 14" fill="none"><circle cx="5" cy="7" r="2.6" fill="#fde047"/><circle cx="12" cy="3.5" r="2.2" fill="#fb923c"/><circle cx="12" cy="10.5" r="2.2" fill="#fb923c"/><circle cx="18.5" cy="7" r="2.2" fill="#fde047"/></svg>`;
  }
  if (wid === "buster") {
    return `<svg width="16" height="13" viewBox="0 0 22 14" fill="none"><polygon points="2,3 13,3 21,7 13,11 2,11" fill="#f43f5e" stroke="#fde047" stroke-width="1.2"/></svg>`;
  }
  if (wid === "napalm") {
    return `<svg width="16" height="13" viewBox="0 0 22 14" fill="none"><circle cx="11" cy="7" r="5" fill="#ff5500" stroke="#fde047" stroke-width="1.2"/></svg>`;
  }
  if (wid === "railgun") {
    return `<svg width="16" height="13" viewBox="0 0 22 14" fill="none"><path d="M1 7 H21 M14 3 L20 7 L14 11" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round"/></svg>`;
  }
  return `<svg width="16" height="13" viewBox="0 0 22 14" fill="none"><path d="M2 4.5 H13 L20 7 L13 9.5 H2 Z" fill="#fde047"/></svg>`;
}

function windVane3DSvg(windVec) {
  const spd = windVec ? windVec.speed : 0;
  if (spd < 0.2) {
    return `<svg width="15" height="15" viewBox="0 0 16 16" fill="none"><circle cx="8" cy="8" r="4.5" stroke="#7dd3fc" stroke-width="1.8"/></svg>`;
  }
  const deg = windVec.dirDeg || 0;
  return `<svg width="17" height="17" viewBox="0 0 18 18" fill="none" style="transform:rotate(${deg}deg)"><path d="M2 9 H15 M10.5 4 L16 9 L10.5 14" stroke="#38bdf8" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

function esc(s) {
  return String(s == null ? "" : s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** v12 rust HUD meter: grace countdown while in water, then a filling rust bar; decays when dry. */
function rustMeterHtml(me) {
  const r = Math.max(0, Math.min(1, me.rust || 0));
  const grace = me.rustGraceLeft || 0;
  const wet = !!me.inRustWater;
  const label = wet
    ? grace > 0
      ? "⚠ IN WATER — DRIVE OUT THIS TURN OR YOUR HULL RUSTS"
      : "🟠 RUSTING — DRIVE ONTO DRY GROUND"
    : "RUST DRYING OFF";
  return `<div class="ck-rust-meter ${wet ? (grace > 0 ? "warn" : "danger") : "drying"}" role="status" aria-live="polite">
    <span>${label}</span>
    <div class="ck-rust-track"><div class="ck-rust-fill" style="width:${Math.round(r * 100)}%"></div></div>
  </div>`;
}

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
  }

  _bindSoundFeedback() {
    this.root.querySelectorAll("button, .ck-mini-tile").forEach((b) => {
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
  }

  /** v12: dismissible notice (economy conversion etc.). Lives outside the screen root so menus can re-render. */
  showNoticeToast(text, ms = 16000) {
    const el = document.createElement("div");
    el.className = "ck-notice-toast";
    el.setAttribute("role", "status");
    el.innerHTML = `<span>${esc(text)}</span><button type="button" class="ck-btn" aria-label="Dismiss">OK</button>`;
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
    el.innerHTML = `<span style="font-size:15px">${icon}</span><span>${esc(title)}</span>`;
    stack.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 2300);
  }

  pushFeed(line, accentHex = "#fbbf24") {
    this.combatFeed.unshift({ line, accentHex, at: performance.now() });
    if (this.combatFeed.length > 4) this.combatFeed.length = 4;
    this._syncHudFeed();
  }

  clearFeed() {
    this.combatFeed.length = 0;
  }

  spawnFloatingText(screenPos, text, kind = "hit") {
    if (!screenPos || !screenPos.visible) return;
    const el = document.createElement("div");
    el.className = `ck-float-pop ${kind}`;
    el.style.left = `${Math.round(screenPos.x)}px`;
    el.style.top = `${Math.round(screenPos.y - 26)}px`;
    el.textContent = text;
    this.labelsEl.appendChild(el);
    setTimeout(() => {
      if (el.parentNode) el.parentNode.removeChild(el);
    }, 1550);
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
            <span class="ck-lock-pill" style="display:none">READY</span>
          </div>
          <div class="ck-tank-hp-track"><div class="ck-tank-hp-fill"></div></div>
        `;
        this.labelsEl.appendChild(el);
        this.tagEls.set(t.seat, el);
      }

      el.style.opacity = t.alive ? "1" : "0.28";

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
      const vw = window.innerWidth || 1280;
      const clampedX = Math.max(64, Math.min(vw - 64, Math.round(pos.x)));
      placed.push({ t, el, x: clampedX, y: Math.round(pos.y) });

      const emb = el.querySelector(".ck-emblem");
      emb.textContent = EMBLEM_GLYPHS[t.emblem] || "▲";
      emb.style.color = t.colorHex;

      const nm = el.querySelector(".ck-name");
      nm.textContent = `${t.name} · ${t.hp}${t.shieldActive ? " 🛡" : ""}`;

      const fill = el.querySelector(".ck-tank-hp-fill");
      const pct = Math.max(0, Math.min(100, (t.hp / (t.maxHp || 100)) * 100));
      fill.style.width = `${pct}%`;
      fill.style.background = t.colorHex;

      const pill = el.querySelector(".ck-lock-pill");
      const d = drafts && drafts[t.seat];
      const isLocked = showLocks && t.alive && actingSeats && actingSeats.includes(t.seat) && d && d.locked;
      pill.style.display = isLocked ? "inline-block" : "none";
    }

    placed.sort((a, b) => a.x - b.x);
    for (let i = 1; i < placed.length; i++) {
      for (let j = 0; j < i; j++) {
        if (Math.abs(placed[i].x - placed[j].x) < 110 && Math.abs(placed[i].y - placed[j].y) < 32) {
          placed[i].y = placed[j].y - 33;
        }
      }
    }
    for (const p of placed) {
      p.el.style.left = `${p.x}px`;
      p.el.style.top = `${Math.max(44, p.y)}px`;
    }

    for (const [seat, el] of [...this.tagEls.entries()]) {
      if (!seen.has(seat)) {
        el.remove();
        this.tagEls.delete(seat);
      }
    }

    // Floating 3D Supply Drop Crate Tags (`💰 +65G` / `🔧 +32 HP` / `⚡ +35% DMG`)
    const seenCrates = new Set();
    for (const c of crates || []) {
      seenCrates.add(c.id);
      let cel = this.crateTagEls.get(c.id);
      if (!cel) {
        cel = document.createElement("div");
        cel.className = "ck-tank-tag";
        const badgeText = c.kind === "repair" ? "🔧 REPAIR CRATE" : c.kind === "overcharge" ? "⚡ OVERCHARGE" : "💰 +65G CACHE";
        const bCol = c.kind === "repair" ? "#4ade80" : c.kind === "overcharge" ? "#38bdf8" : "#fde047";
        cel.innerHTML = `<div class="ck-tank-tag-row" style="border-color:${bCol};color:${bCol};font-size:10px;padding:2px 8px">${badgeText}</div>`;
        this.labelsEl.appendChild(cel);
        this.crateTagEls.set(c.id, cel);
      }
      const sp = worldView.worldToScreen(c.x, c.y + 2.8, c.z);
      if (!sp.visible) {
        cel.style.display = "none";
      } else {
        cel.style.display = "flex";
        cel.style.left = `${Math.round(sp.x)}px`;
        cel.style.top = `${Math.round(sp.y)}px`;
      }
    }
    for (const [cid, cel] of [...this.crateTagEls.entries()]) {
      if (!seenCrates.has(cid)) {
        cel.remove();
        this.crateTagEls.delete(cid);
      }
    }

    // Floating Explosive Fuel Depot Hazard Tags (`⛽ EXPLOSIVE DEPOT` within 56m tactical range)
    const seenStructs = new Set();
    const camP = worldView.camera ? worldView.camera.position : null;
    for (const st of structures || []) {
      if (st.hp <= 0 || st.kind !== "fuel_depot") continue;
      if (camP && Math.hypot(st.x - camP.x, st.z - camP.z) > 56) continue;
      seenStructs.add(st.id);
      let sel = this.structTagEls.get(st.id);
      if (!sel) {
        sel = document.createElement("div");
        sel.className = "ck-tank-tag";
        sel.innerHTML = `<div class="ck-tank-tag-row" style="border-color:#fb923c;color:#fed7aa;font-size:9.5px;padding:2px 7px">⛽ EXPLOSIVE DEPOT</div>`;
        this.labelsEl.appendChild(sel);
        this.structTagEls.set(st.id, sel);
      }
      const sp = worldView.worldToScreen(st.x, st.y + 3.0, st.z);
      if (!sp.visible) {
        sel.style.display = "none";
      } else {
        sel.style.display = "flex";
        sel.style.left = `${Math.round(sp.x)}px`;
        sel.style.top = `${Math.round(sp.y)}px`;
      }
    }
    for (const [sid, sel] of [...this.structTagEls.entries()]) {
      if (!seenStructs.has(sid)) {
        sel.remove();
        this.structTagEls.delete(sid);
      }
    }

    this._updateRadarScope(tanks, myLiveOverride, crates, structures);
    this._updateImpactHud(traceResult, worldView, isCharging);
  }

  _updateRadarScope(tanks, myLiveOverride, crates = [], structures = []) {
    const svg = this.root.querySelector("#ck-radar-svg");
    if (!svg || !tanks) return;

    const toRx = (x) => 64 + (x / 98) * 54;
    const toRz = (z) => 64 + (z / 86) * 54;

    let items = `
      <circle cx="64" cy="64" r="58" fill="none" stroke="rgba(56,189,248,0.28)" stroke-width="1"/>
      <circle cx="64" cy="64" r="32" fill="none" stroke="rgba(56,189,248,0.14)" stroke-dasharray="3 3" stroke-width="1"/>
      <line x1="64" y1="6" x2="64" y2="122" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
      <line x1="6" y1="64" x2="122" y2="64" stroke="rgba(255,255,255,0.08)" stroke-width="1"/>
    `;

    for (const st of structures || []) {
      if (st.hp <= 0) continue;
      const sx = toRx(st.x);
      const sz = toRz(st.z);
      const col = st.kind === "fuel_depot" ? "#fb923c" : "#94a3b8";
      items += `<circle cx="${sx.toFixed(1)}" cy="${sz.toFixed(1)}" r="2.5" fill="${col}"/>`;
    }

    for (const c of crates || []) {
      const cx = toRx(c.x);
      const cz = toRz(c.z);
      const col = c.kind === "repair" ? "#4ade80" : c.kind === "overcharge" ? "#38bdf8" : "#fde047";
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
        items += `<polygon points="${rx.toFixed(1)},${rz.toFixed(1)} ${c1x.toFixed(1)},${c1z.toFixed(1)} ${c2x.toFixed(1)},${c2z.toFixed(1)}" fill="rgba(251,191,36,0.22)" stroke="rgba(251,191,36,0.65)" stroke-width="1"/>`;
        items += `<circle cx="${rx.toFixed(1)}" cy="${rz.toFixed(1)}" r="4.4" fill="#fde047" stroke="#090d16" stroke-width="1.3"/>`;
      } else {
        const rDot = t.isBoss ? 5.6 : 4.0;
        items += `<circle cx="${rx.toFixed(1)}" cy="${rz.toFixed(1)}" r="${rDot}" fill="${t.colorHex}" stroke="#ffffff" stroke-width="1.1"/>`;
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
    this.impactHudEl.style.left = `${Math.max(120, Math.min(vw - 120, Math.round(sp.x)))}px`;
    this.impactHudEl.style.top = `${Math.max(76, Math.min(vh - 96, Math.round(sp.y)))}px`;

    if (isCharging) {
      this.impactHudEl.className = "ck-impact-hud locked-target";
      this.impactHudEl.textContent = `⚡ CHARGING ${Math.round(trace.powerPct ?? 76)}% · RELEASE CLICK TO FIRE!`;
    } else if (trace.blockedEarly) {
      this.impactHudEl.className = "ck-impact-hud blocked";
      this.impactHudEl.textContent = `⚠ AIM MOUSE HIGHER TO CLEAR CREST (${Math.round(trace.pitchDeg ?? 28)}°)`;
    } else {
      const info = formatAimReadout(trace.yawDeg ?? 0, trace.pitchDeg ?? 28);
      this.impactHudEl.className = "ck-impact-hud";
      this.impactHudEl.textContent = `${Math.round(trace.pitchDeg ?? 28)}° ELEV · ${Math.round(trace.powerPct ?? 76)}% PWR · ${info.compass}`;
    }
  }

  // ── Main Menu with Campaign, 3D Armory Hangar & Gold War-Chest ─────────────

  showMainMenu(cfg, profile = null) {
    this.screen = "menu";
    this.confirmingForfeit = false;
    this.clearTags();

    const arenasAvail = ARENA_ORDER.filter((id) => ARENAS[id].stage <= cfg.stageCap);
    const curArena = ARENAS[cfg.arenaId] || ARENAS.redrock_rift;
    const gold = profile ? profile.gold : 280;
    const streak = profile ? profile.data.winStreak || 0 : 0;
    const campCleared = profile ? Object.keys(profile.data.campaignStars || {}).length : 0;

    const arenaButtons = arenasAvail
      .map(
        (id) =>
          `<button type="button" class="ck-btn ${cfg.arenaId === id ? "active-pill" : ""}" data-arena="${id}">${esc(ARENAS[id].name)}</button>`
      )
      .join("");

    const diffButtons = ["easy", "normal", "hard"]
      .map(
        (d) =>
          `<button type="button" class="ck-btn ${cfg.botDifficulty === d ? "active-pill" : ""}" style="flex:1" data-diff="${d}">${d.toUpperCase()}</button>`
      )
      .join("");

    const soloStyleButtons = [
      { id: "solo", label: "CLASSIC TURNS" },
      { id: "quick_duel", label: "SIMULTANEOUS DUEL" },
    ]
      .map(
        (m) =>
          `<button type="button" class="ck-btn ${cfg.soloModeId === m.id ? "active-pill" : ""}" style="flex:1" data-solomode="${m.id}">${m.label}</button>`
      )
      .join("");

    this.root.innerHTML = `
      <div class="ck-menu-shell" data-screen="menu">
        <aside class="ck-menu-blade">
          <div>
            <div class="ck-logo-lockup">
              ${CREST_SVG}
              <div style="flex:1">
                <div class="ck-row" style="justify-content:space-between;margin-bottom:4px">
                  <span class="ck-brand-badge">FORGEFLOW TACTICAL 3D</span>
                  <span class="ck-gold-pill" id="ck-menu-gold">💰 ${gold}G</span>
                </div>
                <div class="ck-hero-title">CRATER KINGS</div>
                <div class="ck-hero-tagline">3D Tank Artillery · Conquest Campaign &amp; Armory</div>
              </div>
            </div>

            <div class="ck-callsign-bar" style="margin-top:10px">
              <span class="ck-callsign-label">CALLSIGN</span>
              <input class="ck-input" id="ck-player-name" maxlength="16" style="flex:1;padding:5px 10px" placeholder="Commander" value="${esc(cfg.playerName || "Commander")}" />
              ${streak >= 2 ? `<span class="ck-streak-badge">🔥 ${streak}x STREAK</span>` : ""}
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:10px">
            <div class="ck-dual-tiles">
              <button type="button" class="ck-mini-tile" style="border-color:rgba(251,191,36,0.55);background:linear-gradient(160deg,rgba(245,158,11,0.18),rgba(15,23,42,0.75))" data-action="open-campaign">
                <strong style="color:#fde047">⚔ CONQUEST CAMPAIGN</strong>
                <span>6 Boss &amp; Squad Ops (${campCleared}/6 Cleared) · Huge Gold Bounties</span>
              </button>
              <button type="button" class="ck-mini-tile" style="border-color:rgba(56,189,248,0.5);background:linear-gradient(160deg,rgba(14,165,233,0.16),rgba(15,23,42,0.75))" data-action="open-armory">
                <strong style="color:#7dd3fc">🔧 3D TANK ARMORY</strong>
                <span>Upgrade Armor, Cannon, Turbine, Napalm, Railgun &amp; Skins</span>
              </button>
            </div>

            <div class="ck-card highlight" data-card="solo">
              <div class="ck-card-head">
                <h3>SOLO 3D SKIRMISH</h3>
                <span style="font-size:10px;font-weight:800;color:#fde047;letter-spacing:1px">WIN GOLD · FAST BONUS</span>
              </div>
              <p>Aim directly with your mouse, <b>Click (or Hold-Click)</b> to fire, collect 3D Supply Crates, and earn Blitz Gold!</p>
              <div class="ck-row">${diffButtons}</div>
              <div class="ck-row">${soloStyleButtons}</div>
              <button type="button" class="ck-btn primary" style="width:100%" data-action="start-solo">PLAY SOLO 3D BATTLE</button>
            </div>

            <div class="ck-card" data-card="friends">
              <div class="ck-card-head">
                <h3>PRIVATE MULTIPLAYER</h3>
                <span style="font-size:10px;font-weight:800;color:#38bdf8;letter-spacing:1px">1v1 · 2v2 · 3v3 · FFA</span>
              </div>
              <div class="ck-row">
                <button type="button" class="ck-btn success" style="flex:1.3" data-action="create-room">HOST PRIVATE ROOM</button>
                <input class="ck-input" id="ck-join-code" maxlength="4" placeholder="CODE" style="width:80px;text-align:center;letter-spacing:3px;text-transform:uppercase" value="${esc(cfg.prefillRoomCode || "")}" />
                <button type="button" class="ck-btn" data-action="join-room">JOIN</button>
              </div>
            </div>

            <div class="ck-dual-tiles">
              <button type="button" class="ck-mini-tile" data-action="start-tutorial">
                <strong>PROVING GROUNDS</strong>
                <span>3-stage interactive range</span>
              </button>
              <button type="button" class="ck-mini-tile" data-action="start-passplay">
                <strong>PASS &amp; PLAY 1v1</strong>
                <span>2-player local hotseat duel</span>
              </button>
            </div>
          </div>

          <div class="ck-row" style="justify-content:space-between;padding-top:6px;border-top:1px solid rgba(148,163,184,0.16)">
            <button type="button" class="ck-btn" style="flex:1" data-action="open-howto">CONTROLS GUIDE</button>
            <button type="button" class="ck-btn" style="flex:1" data-action="open-settings">GRAPHICS &amp; AUDIO</button>
          </div>
        </aside>

        <div class="ck-menu-stage-hud">
          <div class="ck-stage-pill-box">
            <span style="font-size:10px;font-weight:900;letter-spacing:1.8px;color:#fbbf24">3D BIOME</span>
            <div class="ck-row">${arenaButtons}</div>
          </div>

          <div class="ck-stage-caption">
            <div style="font-size:11px;font-weight:900;letter-spacing:2px;color:#38bdf8">${esc(curArena.name.toUpperCase())} · LIVE 3D SHOWCASE</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px">Move Mouse to Aim · Click or Hold-Click to Fire · Shift+Wheel or X/Z Power · WASD Drive</div>
          </div>
        </div>
      </div>
    `;

    this._wireMenuEvents();
    this._bindSoundFeedback();
  }

  _wireMenuEvents() {
    const root = this.root;
    const readName = () => {
      const el = root.querySelector("#ck-player-name");
      return el && el.value.trim() ? el.value.trim().slice(0, 16) : "Commander";
    };

    root.querySelectorAll("[data-arena]").forEach((b) => {
      b.onclick = () => this.cb.onSelectArena(b.dataset.arena);
    });
    root.querySelectorAll("[data-diff]").forEach((b) => {
      b.onclick = () => this.cb.onSelectDifficulty(b.dataset.diff);
    });
    root.querySelectorAll("[data-solomode]").forEach((b) => {
      b.onclick = () => this.cb.onSelectSoloMode(b.dataset.solomode);
    });

    const q = (sel) => root.querySelector(sel);
    if (q('[data-action="open-campaign"]')) q('[data-action="open-campaign"]').onclick = () => this.cb.onOpenCampaign?.();
    if (q('[data-action="open-armory"]')) q('[data-action="open-armory"]').onclick = () => this.cb.onOpenArmory?.();
    if (q('[data-action="start-solo"]')) q('[data-action="start-solo"]').onclick = () => this.cb.onStartSolo(readName());
    if (q('[data-action="start-passplay"]')) q('[data-action="start-passplay"]').onclick = () => this.cb.onStartPassPlay();
    if (q('[data-action="start-tutorial"]')) q('[data-action="start-tutorial"]').onclick = () => this.cb.onStartTutorial();
    if (q('[data-action="create-room"]')) q('[data-action="create-room"]').onclick = () => this.cb.onCreateRoom(readName());
    if (q('[data-action="join-room"]')) {
      const doJoin = () => {
        const codeEl = root.querySelector("#ck-join-code");
        const code = (codeEl ? codeEl.value : "").trim().toUpperCase().replace(/[^A-Z0-9]/g, "");
        if (code.length === 4) this.cb.onJoinRoom(code, readName());
      };
      q('[data-action="join-room"]').onclick = doJoin;
      const codeIn = root.querySelector("#ck-join-code");
      if (codeIn) {
        codeIn.oninput = () => {
          codeIn.value = codeIn.value.toUpperCase().replace(/[^A-Z0-9]/g, "");
        };
        codeIn.onkeydown = (e) => {
          if (e.key === "Enter") doJoin();
        };
      }
    }
    if (q('[data-action="open-howto"]')) {
      q('[data-action="open-howto"]').onclick = () => {
        this.screenBefore = "menu";
        this.showHowToPlay();
      };
    }
    if (q('[data-action="open-settings"]')) {
      q('[data-action="open-settings"]').onclick = () => {
        this.screenBefore = "menu";
        this.cb.onOpenSettings();
      };
    }
  }

  // ── Live-3D Tank Armory & Upgrade Garage ───────────────────────────────────

  showArmory(profile, notice = "") {
    this.screen = "armory";
    const gold = profile.gold;
    const upg = profile.data.upgrades;
    const unlockedClasses = profile.data.unlockedClasses || ["bastion"];
    const equippedClass = profile.data.equippedClass || "bastion";

    const classCards = Object.values(TANK_CLASSES)
      .map((tc) => {
        const owned = unlockedClasses.includes(tc.id);
        const active = equippedClass === tc.id;
        const canBuy = !owned && gold >= tc.cost;
        return `
          <button type="button" class="ck-class-card ${active ? "active" : ""}" data-tank-class="${tc.id}" ${!owned && !canBuy ? "disabled" : ""}>
            <div>
              <div style="font-size:9.5px;font-weight:900;letter-spacing:0.8px;color:${active ? "#fde047" : "#38bdf8"}">${esc(tc.role)}</div>
              <div style="font-size:12.5px;font-weight:900;color:#fffbeb;margin-top:2px">${esc(tc.name)}</div>
              <div style="font-size:10.5px;color:#cbd5e1;margin-top:3px;line-height:1.3">${esc(tc.desc)}</div>
            </div>
            <div style="font-family:var(--ck-font-mono);font-size:10.5px;font-weight:900;color:${active ? "#4ade80" : "#fde047"};margin-top:4px">
              ${active ? "● EQUIPPED" : owned ? "EQUIP HULL" : `UNLOCK · ${tc.cost}G`}
            </div>
          </button>
        `;
      })
      .join("");

    const perkRows = Object.values(COMMANDER_PERKS)
      .map((pk) => {
        const owned = profile.hasPerk(pk.id);
        const canBuy = !owned && gold >= pk.cost;
        return `
          <div class="ck-upgrade-row">
            <div style="flex:1">
              <strong style="font-size:12.5px;color:#fffbeb">${pk.icon} ${esc(pk.name)}</strong>
              <div style="font-size:11.5px;color:#94a3b8;margin-top:2px">${esc(pk.desc)}</div>
            </div>
            <button type="button" class="ck-btn ${owned ? "active-pill" : canBuy ? "success" : ""}" style="min-width:112px" data-buy-perk="${pk.id}" ${owned || !canBuy ? "disabled" : ""}>
              ${owned ? "ACTIVE ✓" : `UNLOCK · ${pk.cost}G`}
            </button>
          </div>
        `;
      })
      .join("");

    const trackRows = Object.values(UPGRADE_TRACKS)
      .map((tr) => {
        const lv = upg[tr.id] || 1;
        const isMax = lv >= 5;
        const nextCost = isMax ? 0 : tr.costs[lv];
        const canAfford = !isMax && gold >= nextCost;
        const pips = [1, 2, 3, 4, 5]
          .map((i) => `<span class="ck-pip ${i <= lv ? "filled" : ""}"></span>`)
          .join("");
        return `
          <div class="ck-upgrade-row">
            <div style="flex:1">
              <div class="ck-row" style="justify-content:space-between">
                <strong style="font-size:12.5px;color:#fffbeb">${tr.icon} ${esc(tr.name)} <span style="color:#fbbf24">Lv.${lv}/5</span></strong>
                <span style="font-family:var(--ck-font-mono);font-size:11px;color:#7dd3fc;font-weight:800">${esc(tr.statLabel(lv))}</span>
              </div>
              <div style="font-size:11.5px;color:#94a3b8;margin-top:2px">${esc(tr.desc)}</div>
              ${isMax ? "" : `<div class="ck-upgrade-next">NEXT Lv.${lv + 1}: ${esc(tr.statLabel(lv + 1))}</div>`}
              <div class="ck-pip-bar">${pips}</div>
            </div>
            <button type="button" class="ck-btn ${isMax ? "" : canAfford ? "primary" : ""}" style="min-width:112px;padding:9px 12px" data-buy-track="${tr.id}" ${isMax || !canAfford ? "disabled" : ""}>
              ${isMax ? "MAXED" : `UPGRADE · ${nextCost}G`}
            </button>
          </div>
        `;
      })
      .join("");

    const specialWeapons = ["napalm", "railgun"]
      .map((wid) => {
        const w = WEAPONS[wid];
        const owned = profile.isWeaponUnlocked(wid);
        const canBuy = !owned && gold >= w.unlockCost;
        return `
          <div class="ck-upgrade-row">
            <div style="flex:1">
              <div class="ck-row" style="gap:6px">
                ${weaponIconSvg(wid)}
                <strong style="font-size:12.5px;color:#fffbeb">[${w.key}] ${esc(w.name)}</strong>
              </div>
              <div style="font-size:11.5px;color:#94a3b8;margin-top:2px">${esc(w.role)}</div>
            </div>
            <button type="button" class="ck-btn ${owned ? "active-pill" : canBuy ? "success" : ""}" style="min-width:112px" data-buy-wep="${wid}" data-cost="${w.unlockCost}" ${owned || !canBuy ? "disabled" : ""}>
              ${owned ? "UNLOCKED ✓" : `UNLOCK · ${w.unlockCost}G`}
            </button>
          </div>
        `;
      })
      .join("");

    const skinButtons = HULL_SKINS.filter((sk) => !sk.grantOnly || profile.data.unlockedSkins.includes(sk.id)).map((sk) => {
      const owned = profile.data.unlockedSkins.includes(sk.id);
      const active = profile.data.equippedSkin === sk.id;
      return `
        <button type="button" class="ck-skin-btn ${active ? "active" : ""}" data-skin="${sk.id}">
          <span style="display:inline-flex;align-items:center;gap:6px">
            <span style="width:12px;height:12px;border-radius:50%;background:${sk.colorHex};border:1.5px solid ${sk.secondaryHex}"></span>
            <span>${esc(sk.name)}</span>
          </span>
          <span style="color:#fde047;font-family:var(--ck-font-mono);font-size:10px">${active ? "EQUIPPED" : owned ? "EQUIP" : `${sk.cost}G`}</span>
        </button>
      `;
    }).join("");

    this.root.innerHTML = `
      <div class="ck-menu-shell" data-screen="armory">
        <aside class="ck-armory-blade">
          <div class="ck-row" style="justify-content:space-between">
            <div>
              <div class="ck-brand-badge">3D TANK HANGAR</div>
              <div class="ck-hero-title" style="font-size:26px;margin-top:3px">ARMORY, HULLS &amp; PERKS</div>
            </div>
            <span class="ck-gold-pill" id="ck-armory-gold">💰 ${gold}G</span>
          </div>

          ${notice ? `<div style="padding:7px 12px;border-radius:10px;background:rgba(34,197,94,0.2);border:1px solid #4ade80;color:#bbf7d0;font-size:12px;font-weight:800">${esc(notice)}</div>` : ""}

          ${(() => {
            const ng = profile.nextGoal ? profile.nextGoal() : null;
            const pp = profile.powerProgress ? profile.powerProgress() : null;
            const mods = profile.getPlayerTankMods();
            return `<div class="ck-power-card">
              <div class="ck-row" style="justify-content:space-between;font:900 11px/1.2 var(--ck-font-mono,monospace);color:#7dd3fc;letter-spacing:.8px">
                <span>TANK POWER ×${(mods.powerIndex || 1).toFixed(2)} <span style="color:#94a3b8">(fresh 1.00 · max 1.60)</span></span>
                <span>${mods.maxHp} HP · +${Math.round(((mods.dmgMult || 1) - 1) * 100)}% DMG</span>
              </div>
              ${ng ? `<div class="ck-goal-row"><span>NEXT GOAL: ${esc(ng.label)} — ${gold}/${ng.cost}G</span><div class="ck-goal-track"><div class="ck-goal-fill" style="width:${Math.round(ng.progress * 100)}%"></div></div></div>` : ""}
              ${pp ? `<div class="ck-goal-row"><span>ARMORY COMPLETE: ${Math.round(pp.frac * 100)}% (${pp.owned}/${pp.total}G of power items)</span><div class="ck-goal-track"><div class="ck-goal-fill" style="width:${Math.round(pp.frac * 100)}%"></div></div></div>` : ""}
              <div style="font-size:10.5px;color:#94a3b8">Upgrades have diminishing returns and a hard ceiling. Online rooms are fair: every tank fights with the same base stats.</div>
            </div>`;
          })()}

          <div style="display:flex;flex-direction:column;gap:7px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#38bdf8">3D PLAYABLE TANK CHASSIS CLASSES</div>
            <div class="ck-class-grid">${classCards}</div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#fbbf24">HULL, CANNON &amp; TURBINE SYSTEMS</div>
            ${trackRows}
          </div>

          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#c084fc">COMMANDER TECH-TREE PERKS</div>
            ${perkRows}
          </div>

          <div style="display:flex;flex-direction:column;gap:8px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#38bdf8">SPECIAL ORDNANCE ARSENAL</div>
            ${specialWeapons}
          </div>

          <div style="display:flex;flex-direction:column;gap:7px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#cbd5e1">ARMOR LIVERY &amp; TRIM</div>
            <div class="ck-skin-grid">${skinButtons}</div>
          </div>

          <div class="ck-row" style="justify-content:space-between;margin-top:auto;padding-top:10px;border-top:1px solid rgba(255,255,255,0.12)">
            <button type="button" class="ck-btn" id="ck-armory-back">← MAIN MENU</button>
            <button type="button" class="ck-btn primary" id="ck-armory-campaign">DEPLOY TO CAMPAIGN ⚔</button>
          </div>
        </aside>

        <div class="ck-menu-stage-hud">
          <div class="ck-stage-caption">
            <div style="font-size:11px;font-weight:900;letter-spacing:2px;color:#fde047">LIVE 3D HULL TURNTABLE · ${esc(TANK_CLASSES[equippedClass]?.name.toUpperCase() || "BASTION MBT")}</div>
            <div style="font-size:12px;color:#cbd5e1;margin-top:3px">Bastion MBT, Specter Recon (Spinning Radar), &amp; Colossus Twin-Gun update live in 3D!</div>
          </div>
        </div>
      </div>
    `;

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

  // ── 6-Mission Conquest Campaign War Map + Daily Mutator Contracts ──────────

  showCampaign(profile) {
    this.screen = "campaign";
    const gold = profile.gold;
    const unlockedIdx = profile.data.campaignUnlocked || 1;

    // Landmark pin coordinates (percent of the 16:9 illustrated war map)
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

    // Conquest route (lit gold up to the furthest unlocked op, dashed slate beyond)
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
      const starStr = [1, 2, 3].map((s) => (s <= stars ? "★" : "☆")).join("");
      const pinGlyph = !unlocked ? "🔒" : isBoss ? "👑" : stars > 0 ? "✓" : op.index;
      return `
        <button type="button" class="${cls}" style="left:${p.x}%;top:${p.y}%" data-map-op="${op.id}" title="${esc(op.title)}">
          <span class="pin">${pinGlyph}</span>
          <span class="tag">${isBoss ? "BOSS" : `OP ${op.index}`}${unlocked ? `<span class="stars">${starStr}</span>` : ""}</span>
        </button>`;
    }).join("");

    const selUnlocked = selOp.index <= unlockedIdx;
    const selStars = profile.data.campaignStars[selOp.id] || 0;
    const selBoss = selOp.index === CAMPAIGN_MISSIONS.length;
    const selArena = ARENAS[selOp.arenaId] || ARENAS.redrock_rift;
    const enemyChips = (selOp.enemies || [])
      .map((en) => `<span>☠ ${esc(en.name)} · ${esc(CLASS_LABEL[en.chassis] || en.chassis || "Tank")} · ${esc((en.difficulty || "").toUpperCase())}</span>`)
      .join("");
    const allyChips = (selOp.allies || [])
      .map((al) => `<span class="ally">🛡 ${esc(al.name)}</span>`)
      .join("");
    const briefCard = `
      <div class="ck-war-brief ${selBoss ? "boss" : ""}" data-brief-op="${selOp.id}">
        <div class="ck-row" style="justify-content:space-between">
          <span class="brief-kicker">${esc(selArena.name.toUpperCase())}${selBoss ? " · FINAL BOSS" : ""}</span>
          <span style="color:#fde047;font-size:14px;letter-spacing:2px">${[1, 2, 3].map((s) => (s <= selStars ? "★" : "☆")).join("")}</span>
        </div>
        <h3>${esc(selOp.title)}</h3>
        <p>${esc(selOp.briefing)}</p>
        <div class="ck-brief-enemies">${enemyChips}${allyChips}</div>
        <div class="ck-brief-stats">
          <div><b>VICTORY BOUNTY</b><span style="color:#4ade80;font-weight:900">+${selOp.rewardGold}G</span></div>
          <div><b>DEFEAT REPAIRS</b><span style="color:#f87171">-${selOp.repairStake}G</span></div>
          <div><b>BLITZ PAR</b>${selOp.parTurns || 5} turns</div>
          <div><b>WIND</b>${selOp.windFixed != null ? `${selOp.windFixed} m/s fixed` : "Variable"}</div>
        </div>
        <div style="flex:1"></div>
        <button type="button" class="ck-btn ${selUnlocked ? "primary" : ""}" style="width:100%;padding:12px" data-start-op="${selOp.id}" ${selUnlocked ? "" : "disabled"}>
          ${selUnlocked ? (selStars > 0 ? "▶ REPLAY OPERATION" : "▶ LAUNCH OPERATION") : `🔒 CLEAR OP ${selOp.index - 1} TO UNLOCK`}
        </button>
        <span style="font-size:10.5px;color:#94a3b8;text-align:center">Click a map pin to inspect · Double-click an unlocked pin to deploy</span>
      </div>`;

    const cards = `
      <div class="ck-war-map-layout">
        <div class="ck-war-map-stage" id="ck-war-map">
          <img src="./assets/ui/campaign_world_map.jpg" alt="Crater Kings campaign world map" draggable="false" />
          <svg class="ck-war-map-routes" viewBox="0 0 160 90" preserveAspectRatio="none">${routes}</svg>
          <div class="ck-map-region" style="left:22%">REDROCK RIFT</div>
          <div class="ck-map-region" style="left:52%">GLACIER BASTION</div>
          <div class="ck-map-region" style="left:81%;top:auto;bottom:4%">BASALT CALDERA</div>
          ${nodes}
        </div>
        ${briefCard}
      </div>`;

    const contractCards = MUTATOR_CONTRACTS.map((ct) => {
      const arena = ARENAS[ct.arenaId] || ARENAS.redrock_rift;
      return `
        <div class="ck-contract-card" data-contract-card="${ct.id}">
          <div>
            <div class="ck-row" style="justify-content:space-between;margin-bottom:4px">
              <span style="font-size:10px;font-weight:900;letter-spacing:1.2px;color:#e879f9">${esc(arena.name.toUpperCase())} · ${ct.goldMult}x GOLD</span>
              <span style="color:#4ade80;font-family:var(--ck-font-mono);font-size:10.5px;font-weight:900">+${ct.rewardGold}G</span>
            </div>
            <h4 style="font-size:13px;font-weight:900;color:#fffbeb">${esc(ct.title)}</h4>
            <p style="font-size:11px;color:#cbd5e1;margin-top:4px;line-height:1.35">${esc(ct.briefing)}</p>
          </div>
          <button type="button" class="ck-btn success" style="width:100%" data-start-contract="${ct.id}">
            DEPLOY CONTRACT (+${ct.rewardGold}G)
          </button>
        </div>
      `;
    }).join("");

    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="campaign">
        <div class="ck-panel" data-panel="campaign" style="width:min(1220px,97vw)">
          <div class="ck-row" style="justify-content:space-between">
            <div>
              <div class="ck-brand-badge">CONQUEST OF THE CRATER KINGS</div>
              <div class="ck-hero-title" style="font-size:28px;margin-top:4px">CAMPAIGN &amp; MUTATOR CONTRACTS</div>
            </div>
            <div class="ck-row">
              <span class="ck-gold-pill">💰 ${gold}G</span>
              <button type="button" class="ck-btn" id="ck-camp-armory">🔧 TANK ARMORY</button>
            </div>
          </div>

          ${cards}

          <div style="border-top:1px solid rgba(255,255,255,0.12);padding-top:10px;margin-bottom:10px">
            <div style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#e879f9">⚡ HIGH-STAKES MUTATOR CONTRACTS (2.0x–2.5x GOLD BOUNTIES)</div>
            <div class="ck-contract-grid">${contractCards}</div>
          </div>

          <div class="ck-row" style="justify-content:space-between">
            <button type="button" class="ck-btn" id="ck-camp-back">← MAIN MENU</button>
            <span style="font-size:12px;color:#94a3b8">Flank Rear Armor for 1.4x Crits · Detonate Fuel Depots · Win Fast for Blitz Gold!</span>
          </div>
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

  showInviteJoinPrompt(roomCode, defaultName, errorMsg = "") {
    this.screen = "invite_prompt";
    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="invite-prompt">
        <div class="ck-panel" style="max-width:460px;text-align:center">
          <div class="ck-brand-badge" style="margin-bottom:10px">DIRECT SQUAD INVITE</div>
          <div class="ck-hero-title" style="font-size:36px">ROOM ${esc(roomCode)}</div>
          <p style="color:#cbd5e1;font-size:13.5px;margin:10px 0 16px">Confirm your Commander Callsign to deploy into this 3D lobby.</p>
          ${errorMsg ? `<div style="color:#f87171;font-weight:800;margin-bottom:10px">${esc(errorMsg)}</div>` : ""}
          <input class="ck-input" id="ck-invite-name" maxlength="16" style="width:100%;text-align:center;margin-bottom:14px" value="${esc(defaultName || "Commander")}" />
          <div class="ck-row" style="justify-content:center">
            <button type="button" class="ck-btn success" id="ck-invite-go">JOIN ROOM ${esc(roomCode)}</button>
            <button type="button" class="ck-btn" id="ck-invite-cancel">MAIN MENU</button>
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
      setTimeout(() => input.focus(), 20);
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
        `<button type="button" class="ck-btn ${lobbyState.arenaId === id ? "active-pill" : ""}" ${isHost ? `data-lob-arena="${id}"` : "disabled"}>${esc(ARENAS[id].name)}</button>`
    ).join("");

    const modeBtns = availModes
      .map((mId) => {
        const label =
          mId === "team_3v3" && seats.filter((s) => s.kind === "human").length === 5
            ? "3v3 (+1 BOT)"
            : MODES[mId]?.label || mId;
        return `<button type="button" class="ck-btn ${lobbyState.modeId === mId ? "active-pill" : ""}" ${isHost ? `data-lob-mode="${mId}"` : "disabled"}>${esc(label)}</button>`;
      })
      .join("");

    const isTeamMode = MODES[lobbyState.modeId]?.teams;
    const seatRows = seats
      .map((s, idx) => {
        const isMe = s.peerId === myPeerId;
        const teamBadge = isTeamMode
          ? `<button type="button" class="ck-btn" style="padding:5px 10px;font-size:11px;border-color:${TEAM_META[s.team % 2].colorHex};color:${TEAM_META[s.team % 2].colorHex}" ${isHost || isMe ? `data-swap-team="${idx}"` : "disabled"}>${TEAM_META[s.team % 2].name.toUpperCase()}</button>`
          : "";
        const botControls =
          s.kind === "bot" && isHost
            ? `<select class="ck-input" style="padding:4px 8px;font-size:12px" data-bot-diff="${idx}">
                <option value="easy" ${s.difficulty === "easy" ? "selected" : ""}>Easy</option>
                <option value="normal" ${s.difficulty === "normal" ? "selected" : ""}>Normal</option>
                <option value="hard" ${s.difficulty === "hard" ? "selected" : ""}>Hard</option>
              </select>
              <button type="button" class="ck-btn danger" style="padding:5px 9px;font-size:11px" data-remove-bot="${idx}">REMOVE</button>`
            : "";
        const statusText =
          s.kind === "bot"
            ? `<span style="color:#93c5fd;font-size:11.5px;font-weight:800">AI CREW · ${(s.difficulty || "normal").toUpperCase()}</span>`
            : s.connected === false
            ? `<span style="color:#f87171;font-size:11.5px;font-weight:800">RECONNECTING…</span>`
            : s.ready || s.peerId === lobbyState.hostPeerId
            ? `<span style="color:#4ade80;font-size:11.5px;font-weight:900">● READY</span>`
            : `<span style="color:#fbbf24;font-size:11.5px;font-weight:800">○ STANDING BY</span>`;

        return `
          <div class="ck-seat-row" data-seat-idx="${idx}">
            <div class="ck-row">
              <strong style="color:${isMe ? "#fde047" : "#f8fafc"}">${esc(s.name)}${isMe ? " (YOU)" : ""}${s.peerId === lobbyState.hostPeerId ? " [HOST]" : ""}</strong>
              ${teamBadge}
            </div>
            <div class="ck-row">
              ${botControls}
              ${statusText}
            </div>
          </div>
        `;
      })
      .join("");

    const meSeat = seats.find((s) => s.peerId === myPeerId);
    const allHumansReady = seats
      .filter((s) => s.kind === "human" && s.connected !== false && s.peerId !== lobbyState.hostPeerId)
      .every((s) => s.ready);
    const canStart = isHost && seats.length >= 2 && allHumansReady;

    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="lobby" data-net="lobby">
        <div class="ck-panel">
          <div class="ck-lobby-code-box">
            <div>
              <div style="font-size:10.5px;font-weight:800;letter-spacing:2px;color:#94a3b8">PRIVATE 3D COMMAND ROOM · ${seats.length}/6 SEATS</div>
              <div class="ck-room-code" data-net-code>${esc(lobbyState.roomCode)}</div>
            </div>
            <div class="ck-row" style="flex:1;justify-content:flex-end">
              <input class="ck-input" id="ck-invite-url" readonly value="${esc(inviteUrl)}" style="width:min(310px,62vw);font-size:12px" />
              <button type="button" class="ck-btn primary" style="padding:8px 14px;font-size:11.5px" id="ck-copy-link">COPY INVITE LINK</button>
              <button type="button" class="ck-btn" id="ck-copy-code">COPY CODE</button>
            </div>
          </div>

          <div class="ck-row" style="justify-content:space-between;margin-bottom:10px">
            <div class="ck-row">
              <span style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#94a3b8">ARENA:</span>
              ${arenaBtns}
            </div>
            <div class="ck-row">
              <span style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#94a3b8">MODE:</span>
              ${modeBtns}
            </div>
          </div>

          ${
            isTeamMode
              ? `<div class="ck-row" style="margin-bottom:8px">
                  <span style="font-size:11px;font-weight:900;letter-spacing:1.4px;color:#94a3b8">FRIENDLY FIRE:</span>
                  <button type="button" class="ck-btn ${lobbyState.friendlyFire ? "active-pill" : ""}" ${isHost ? 'id="ck-lob-ff"' : "disabled"}>${lobbyState.friendlyFire ? "ENABLED" : "OFF (DEFAULT)"}</button>
                </div>`
              : ""
          }

          <div class="ck-seat-list">${seatRows}</div>

          <div class="ck-row" style="justify-content:space-between;margin-top:16px">
            <div class="ck-row">
              <button type="button" class="ck-btn danger" id="ck-lob-leave">LEAVE ROOM</button>
              ${
                isHost && seats.length < 6
                  ? `<button type="button" class="ck-btn" id="ck-lob-addbot">+ ADD AI TANK</button>`
                  : ""
              }
            </div>
            <div class="ck-row">
              ${
                !isHost && meSeat
                  ? `<button type="button" class="ck-btn ${meSeat.ready ? "" : "success"}" id="ck-lob-ready">${meSeat.ready ? "STAND DOWN" : "READY UP"}</button>`
                  : ""
              }
              ${
                isHost
                  ? `<button type="button" class="ck-btn success" id="ck-lob-start" ${canStart ? "" : "disabled"}>${
                      seats.length < 2 ? "ADD AI OR INVITE FRIEND" : allHumansReady ? "LAUNCH 3D BATTLE" : "AWAITING CREW READY…"
                    }</button>`
                  : `<span style="font-size:12.5px;color:#bae6fd;font-weight:800">Awaiting host launch command…</span>`
              }
            </div>
          </div>
          ${lobbyState.notice ? `<div style="margin-top:10px;font-size:12px;color:#fde68a">${esc(lobbyState.notice)}</div>` : ""}
        </div>
      </div>
    `;

    const copyBtn = this.root.querySelector("#ck-copy-link");
    if (copyBtn) {
      copyBtn.onclick = () => {
        navigator.clipboard?.writeText(inviteUrl).catch(() => {});
        copyBtn.textContent = "LINK COPIED!";
        setTimeout(() => {
          if (copyBtn.isConnected) copyBtn.textContent = "COPY INVITE LINK";
        }, 1400);
      };
    }
    const copyCode = this.root.querySelector("#ck-copy-code");
    if (copyCode) {
      copyCode.onclick = () => {
        navigator.clipboard?.writeText(lobbyState.roomCode).catch(() => {});
        copyCode.textContent = "COPIED!";
        setTimeout(() => {
          if (copyCode.isConnected) copyCode.textContent = "COPY CODE";
        }, 1400);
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

  // ── Direct-Aim In-Match HUD (ZERO Arc-Mode Buttons!) ───────────────────────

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
    const isActing = me && me.alive && simState.phase === "planning" && simState.actingSeats.includes(mySeat);
    const isSpectator = me && !me.alive && simState.phase !== "ended";

    const wVec = simState.windVec || {
      wx: simState.wind || 0,
      wz: 0,
      speed: Math.abs(simState.wind || 0),
      dirDeg: (simState.wind || 0) >= 0 ? 0 : 180,
    };
    const wText = wVec.speed < 0.2 ? "CALM" : `WIND ${wVec.speed.toFixed(1)} m/s`;

    const headerTag = campaignTitle || `${mode.label.toUpperCase()}${roomCode ? ` · ROOM ${roomCode}` : ""}`;
    let scoreHtml = "";
    if (mode.teams) {
      const hp0 = simState.tanks.filter((t) => t.team === 0 && t.alive).reduce((s, t) => s + t.hp, 0);
      const hp1 = simState.tanks.filter((t) => t.team === 1 && t.alive).reduce((s, t) => s + t.hp, 0);
      scoreHtml = `
        <div class="ck-row" style="justify-content:space-between;gap:10px">
          <span style="font-size:10px;font-weight:800;letter-spacing:1.2px;color:#94a3b8">${esc(headerTag)}</span>
          ${goldBalance != null ? `<span style="font-family:var(--ck-font-mono);font-size:11px;font-weight:900;color:#fde047">💰 ${goldBalance}G</span>` : ""}
        </div>
        <div class="ck-row" style="gap:14px;font-size:13px">
          <span style="color:${TEAM_META[0].colorHex};font-weight:900">▲ ALLIES ${hp0}</span>
          <span style="color:${TEAM_META[1].colorHex};font-weight:900">● HOSTILES ${hp1}</span>
        </div>
      `;
    } else if (mode.id === "ffa") {
      const top4 = [...simState.tanks]
        .sort((a, b) => b.damageDealt - a.damageDealt)
        .slice(0, 4)
        .map((t) => `<span style="color:${t.colorHex};font-weight:900">${esc(t.name)} ${t.damageDealt}</span>`)
        .join(" · ");
      scoreHtml = `
        <div class="ck-row" style="justify-content:space-between">
          <span style="font-size:10px;font-weight:800;letter-spacing:1.2px;color:#94a3b8">${esc(headerTag)}</span>
          ${goldBalance != null ? `<span style="font-family:var(--ck-font-mono);font-size:11px;font-weight:900;color:#fde047">💰 ${goldBalance}G</span>` : ""}
        </div>
        <div style="font-size:12px">${top4}</div>
      `;
    } else {
      const t0 = simState.tanks[0];
      const t1 = simState.tanks[1];
      scoreHtml = `
        <div class="ck-row" style="justify-content:space-between;gap:10px">
          <span style="font-size:10px;font-weight:800;letter-spacing:1.2px;color:#94a3b8">${esc(headerTag)}</span>
          ${goldBalance != null ? `<span style="font-family:var(--ck-font-mono);font-size:11px;font-weight:900;color:#fde047">💰 ${goldBalance}G</span>` : ""}
        </div>
        <div class="ck-row" style="gap:14px;font-size:13px">
          ${t0 ? `<span style="color:${t0.colorHex};font-weight:900">▲ ${esc(t0.name)} ${t0.hp} HP</span>` : ""}
          ${t1 ? `<span style="color:${t1.colorHex};font-weight:900">● ${esc(t1.name)} ${t1.hp} HP</span>` : ""}
        </div>
      `;
    }

    const roundLabel =
      mode.turnType === "alternating"
        ? `RND ${simState.volleyIndex}/${simState.maxVolleys || 8}`
        : `VOLLEY ${simState.volleyIndex}/${simState.maxVolleys || 6}`;

    const phaseText =
      subPhaseLabel ||
      (simState.phase === "planning"
        ? isActing
          ? simState.modeId === "passplay"
            ? `${me.name.toUpperCase()} TURN`
            : document.documentElement.classList.contains("ffg-touch")
            ? "DRAG TO AIM · PRESS FIRE"
            : "AIM WITH MOUSE · CLICK TO FIRE"
          : mode.turnType === "alternating"
          ? `${(simState.tanks[simState.activeSeat]?.name || "RIVAL").toUpperCase()} ACTING`
          : "AWAITING VOLLEY"
        : "SALVO IN FLIGHT");

    let adjustHint = "";
    if (isActing && me && me.lastShotOutcome && me.lastShotOutcome.status !== "out_of_bounds") {
      const out = me.lastShotOutcome;
      if (out.status === "hit") {
        adjustHint = `DIRECT TELEMETRY: Previous shot hit for ${out.damage} DMG — Watch 3D wind (${wText}) & Click to fire!`;
      } else {
        // v11: plain mouse-wheel zooms the camera; power is Shift+Wheel or X / Z. Also report the sideways miss,
        // which used to be dropped entirely (an 18m-left miss was reported as "4.7m SHORT").
        const absR = Math.abs(out.rangeError || 0);
        const dirR = (out.rangeError || 0) < 0 ? "SHORT" : "LONG";
        const lat = out.lateralError || 0;
        const absL = Math.abs(lat);
        const latTxt = absL >= 2 ? ` & ${absL.toFixed(1)}m ${lat > 0 ? "RIGHT" : "LEFT"}` : "";
        const rangeFix =
          dirR === "SHORT"
            ? "Add Power (X or Shift+Wheel Up) or aim higher"
            : "Less Power (Z or Shift+Wheel Down) or aim lower";
        const latFix = absL >= 2 ? ` · Turn turret ${lat > 0 ? "LEFT" : "RIGHT"}` : "";
        adjustHint = `BALLISTIC FEEDBACK: Landed ${absR.toFixed(1)}m ${dirR}${latTxt} — ${rangeFix}${latFix}`;
      }
    } else if (isSpectator) {
      adjustHint = "TANK DESTROYED — Spectating battle (Q/E or Right-Drag: Orbit · V: Camera · G: Ping)";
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

    this.root.innerHTML = `
      ${sniperActive ? `<div class="ck-sniper-overlay"><div class="ck-sniper-ring"></div></div>` : ""}
      ${pointerLocked && !sniperActive ? `<div class="ck-shooter-reticle"></div>` : ""}
      ${pipActive ? `<div class="ck-pip-frame"><span class="ck-pip-badge">● LIVE SHELL CAM</span></div>` : ""}
      <div class="ck-medal-stack" id="ck-medal-stack"></div>

      <div class="ck-hud-top">
        <div class="ck-score-pill">
          ${scoreHtml}
        </div>

        <div class="ck-center-clock">
          <div>
            <div class="ck-phase-banner">${esc(roundLabel)} · ${esc(phaseText)}</div>
            <div class="ck-kbd-hint kbd-hint" style="font-size:10px;color:#94a3b8;letter-spacing:0.5px;margin-top:2px">Scroll: Zoom Out Full Map · Mouse: 360° Aim · Click/Hold: Fire · Z/X or Shift+Scroll: Power · WASD: Drive</div>
          </div>
          ${
            simState.phase === "planning" && secsLeft != null
              ? `<div class="ck-timer-big ${secsLeft <= 4 ? "urgent" : ""}" id="ck-clock-val">${Math.ceil(secsLeft)}s</div>`
              : ""
          }
          <div class="ck-wind-gauge" title="3D Canyon Wind Vector">
            ${windVane3DSvg(wVec)}
            <span>${esc(wText)}</span>
          </div>
        </div>

        <div class="ck-right-cluster">
          <div class="ck-cam-bar">
            <button type="button" class="ck-btn ${fullMapActive ? "active-pill" : ""}" style="padding:5px 9px;font-size:10px" id="ck-btn-fullmap" title="Zoom All The Way Out to Survey Full Platform [M] (or Scroll Mouse Wheel)">FULL MAP [M]</button>
            <button type="button" class="ck-btn ${pointerLocked ? "active-pill" : ""}" style="padding:5px 9px;font-size:10px" id="ck-btn-mouselook" title="Toggle Shooter Mouselook [Tab]">MOUSELOOK [TAB]</button>
            <button type="button" class="ck-btn ${sniperActive ? "active-pill" : ""}" style="padding:5px 10px;font-size:10.5px" id="ck-btn-sniper" title="Toggle Sniper Sight [Shift]">SNIPER [SHIFT]</button>
            <button type="button" class="ck-btn" style="padding:5px 10px;font-size:10.5px" id="ck-btn-cam-preset" title="Switch 3D Camera View [V]">${esc(cameraPresetLabel || "CHASE 3D")} [V]</button>
          </div>
          <div class="ck-radar-circle" id="ck-radar-box" title="Click radar blip to swing 360° camera toward that sector! Diamonds = Supply Crates.">
            <svg id="ck-radar-svg" width="128" height="128" viewBox="0 0 128 128"></svg>
          </div>
          <div class="ck-feed-list" id="ck-hud-feed"></div>
        </div>
      </div>

      ${tutorialBanner ? `<div class="ck-lesson-banner ck-interactive">${tutorialBanner}</div>` : ""}

      ${
        replayActive
          ? `<div class="ck-replay-bar ck-interactive">
              <span style="color:#fde047">3D KILLCAM REPLAY</span>
              <button type="button" class="ck-btn primary" style="padding:6px 14px;font-size:11px" id="ck-skip-replay">SKIP [SPACE]</button>
            </div>`
          : ""
      }

      <div class="ck-dock-stack">
        ${me && me.alive && (me.inRustWater || (me.rust || 0) > 0.01) && !replayActive ? rustMeterHtml(me) : ""}
        ${adjustHint && !replayActive ? `<div class="ck-adjust-hint">${esc(adjustHint)}</div>` : ""}

        ${
          isActing && localDraft && !replayActive
            ? `<div class="ck-hud-bottom ck-interactive" data-hud="planning">
                <div class="ck-pod">
                  <div class="ck-fuel-block" style="min-width:118px" title="Movement per turn depends on tank class: Colossus 11m · Bastion 16m · Specter 25m (Engine upgrades add more)">
                    <div class="ck-micro-label">
                      <span>WASD · ${Math.round(maxFuel)}m</span>
                      <span id="ck-val-fuel" style="color:#86efac">${Math.max(0, maxFuel - movedDist).toFixed(1)}m</span>
                    </div>
                    <div class="ck-fuel-track">
                      <div class="ck-fuel-fill" id="ck-fuel-fill" style="width:${fuelPct.toFixed(1)}%"></div>
                    </div>
                  </div>
                  <button type="button" class="ck-btn" style="padding:5px 7px;font-size:10px" id="ck-btn-reset-move" title="Reset turn movement [R]" ${localDraft.locked ? "disabled" : ""}>[R]</button>
                </div>

                <div class="ck-pod-divider"></div>
                <div class="ck-pod">
                  <div class="ck-weapon-tabs">
                    ${availWeapons
                      .map(
                        (wid) => {
                          const cd = (me && me.weaponCooldowns && me.weaponCooldowns[wid]) || 0;
                          const cdTitle = cd > 0 ? ` — RELOADING: ready in ${cd} turn${cd > 1 ? "s" : ""}` : (WEAPONS[wid].cooldownTurns ? ` — ${WEAPONS[wid].cooldownTurns}-turn cooldown after firing` : "");
                          return `<button type="button" class="ck-weapon-btn ${curWep === wid ? "active" : ""} ${cd > 0 ? "on-cooldown" : ""}" style="padding:7px 9px" data-wep="${wid}" data-cd="${cd}" title="${esc(WEAPONS[wid].role + cdTitle)}" ${localDraft.locked || cd > 0 ? "disabled" : ""}>
                            <span class="ck-wep-key">${WEAPONS[wid].key}</span>
                            ${weaponIconSvg(wid)}
                            <span>${esc(WEAPONS[wid].shortName)}</span>
                            ${cd > 0 ? `<span class="ck-cd-pill">⏳${cd}T</span>` : ""}
                          </button>`;
                        }
                      )
                      .join("")}
                  </div>
                </div>

                ${
                  this.cb.isKitAllowed?.()
                    ? `<div class="ck-pod-divider"></div>
                       <div class="ck-pod">
                         <button type="button" class="ck-btn" style="padding:6px 8px;font-size:10px" id="ck-btn-kit-repair" title="Nano-Repair +30% HP [H] (${kitsLeft} left)" ${kitsLeft <= 0 || me.hp >= me.maxHp || localDraft.locked ? "disabled" : ""}>🔧 [H] ${kitsLeft}</button>
                         <button type="button" class="ck-btn ${me.shieldActive ? "active-pill" : ""}" style="padding:6px 8px;font-size:10px" id="ck-btn-kit-shield" title="Aegis Energy Shield -55% DMG [F]" ${kitsLeft <= 0 || me.shieldActive || localDraft.locked ? "disabled" : ""}>🛡 [F]</button>
                       </div>`
                    : ""
                }

                <div class="ck-pod-divider"></div>
                <div class="ck-pod" id="ck-pwr-pod" style="cursor:ew-resize" title="Click, Scroll, or use Z/X (or Hold Left-Click) to adjust Launch Power!">
                  <div class="ck-power-meter">
                    <div class="ck-micro-label">
                      <span id="ck-val-elev">${Math.round(curElev)}° ELEV</span>
                      <span id="ck-val-pwr" style="color:#fde047">${Math.round(curPwr)}% PWR</span>
                    </div>
                    <div class="ck-power-track">
                      <div class="ck-power-fill" id="ck-pwr-fill" style="width:${curPwr.toFixed(1)}%"></div>
                    </div>
                  </div>
                </div>

                <div class="ck-pod-divider"></div>
                <div class="ck-pod">
                  ${
                    mode.teams && roomCode
                      ? `<button type="button" class="ck-btn" style="padding:9px 10px" id="ck-btn-ping" title="Ping 3D target for allies [G]">PING [G]</button>`
                      : ""
                  }
                  <button type="button" class="ck-btn ck-fire-btn ${localDraft.locked ? "locked" : ""}" id="ck-btn-lock" ${localDraft.locked ? "disabled" : ""}>
                    ${localDraft.locked ? "SALVO LOCKED" : "FIRE [CLICK / SPACE]"}
                  </button>
                </div>
              </div>`
            : ""
        }
      </div>
    `;

    this._syncHudFeed();
    this._wireMatchHudEvents(isActing, localDraft);
    this._bindSoundFeedback();
  }

  updateClockOnly(secsLeft) {
    const el = this.root.querySelector("#ck-clock-val");
    if (!el) return;
    el.textContent = `${Math.max(0, Math.ceil(secsLeft))}s`;
    el.classList.toggle("urgent", secsLeft <= 4);
  }

  updateDraftControlsInPlace(localDraft, maxFuel = MAX_FUEL_MOVE, isCharging = false) {
    if (!localDraft) return;

    const movedDist = Math.hypot(localDraft.moveDeltaX || 0, localDraft.moveDeltaZ || 0);
    const fuelPct = Math.max(0, Math.min(100, ((maxFuel - movedDist) / maxFuel) * 100));
    const fFill = this.root.querySelector("#ck-fuel-fill");
    const fVal = this.root.querySelector("#ck-val-fuel");
    if (fFill) fFill.style.width = `${fuelPct.toFixed(1)}%`;
    if (fVal) {
      fVal.textContent = `${Math.max(0, maxFuel - movedDist).toFixed(1)}m`;
      fVal.style.color = fuelPct <= 0.5 ? "#f87171" : fuelPct < 30 ? "#fbbf24" : "#86efac";
    }

    const pitch = localDraft.pitchDeg ?? 28;
    const pwr = localDraft.powerPct ?? 76;
    const elevEl = this.root.querySelector("#ck-val-elev");
    const pwrEl = this.root.querySelector("#ck-val-pwr");
    const pFill = this.root.querySelector("#ck-pwr-fill");
    if (elevEl) elevEl.textContent = `${Math.round(pitch)}° ELEV`;
    if (pwrEl) pwrEl.textContent = `${Math.round(pwr)}% PWR`;
    if (pFill) {
      pFill.style.width = `${pwr.toFixed(1)}%`;
      pFill.classList.toggle("charging", !!isCharging);
    }
  }

  _syncHudFeed() {
    const box = this.root.querySelector("#ck-hud-feed");
    if (!box) return;
    box.innerHTML = this.combatFeed
      .map((f) => `<div class="ck-feed-item" style="border-left-color:${f.accentHex}">${esc(f.line)}</div>`)
      .join("");
  }

  _wireMatchHudEvents(isActing, localDraft) {
    const skipB = this.root.querySelector("#ck-skip-replay");
    if (skipB) skipB.onclick = () => this.cb.onSkipReplay();

    const fmapB = this.root.querySelector("#ck-btn-fullmap");
    if (fmapB) fmapB.onclick = () => this.cb.onToggleFullMap?.();

    const mlookB = this.root.querySelector("#ck-btn-mouselook");
    if (mlookB) mlookB.onclick = () => this.cb.onToggleMouselook?.();

    const sniperB = this.root.querySelector("#ck-btn-sniper");
    if (sniperB) sniperB.onclick = () => this.cb.onToggleSniper?.();

    const camPresetB = this.root.querySelector("#ck-btn-cam-preset");
    if (camPresetB) camPresetB.onclick = () => this.cb.onCycleCamera?.();

    const radarBox = this.root.querySelector("#ck-radar-box");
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

    const resetMoveB = this.root.querySelector("#ck-btn-reset-move");
    if (resetMoveB) resetMoveB.onclick = () => this.cb.onResetMove?.();

    this.root.querySelectorAll("[data-wep]").forEach((b) => {
      b.onclick = () => this.cb.onDraftChange({ weaponId: b.dataset.wep }, true);
    });

    const repB = this.root.querySelector("#ck-btn-kit-repair");
    if (repB) repB.onclick = () => this.cb.onUseKit?.("repair");

    const shB = this.root.querySelector("#ck-btn-kit-shield");
    if (shB) shB.onclick = () => this.cb.onUseKit?.("shield");

    const pwrPod = this.root.querySelector("#ck-pwr-pod");
    if (pwrPod && !localDraft.locked) {
      pwrPod.onclick = (e) => {
        const r = pwrPod.getBoundingClientRect();
        const pct = Math.max(15, Math.min(100, Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * 100)));
        this.cb.onDraftChange({ powerPct: pct }, false);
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

    const lockB = this.root.querySelector("#ck-btn-lock");
    if (lockB) lockB.onclick = () => this.cb.onLockIn();

    const pingB = this.root.querySelector("#ck-btn-ping");
    if (pingB) pingB.onclick = () => this.cb.onArmPing();
  }

  showPauseMenu() {
    this.screen = "paused";
    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="paused">
        <div class="ck-panel" style="max-width:440px;text-align:center">
          <div class="ck-brand-badge" style="margin-bottom:8px">COMMAND PAUSED</div>
          <div class="ck-hero-title" style="font-size:36px;margin-bottom:16px">TACTICAL HOLD</div>
          <div style="display:flex;flex-direction:column;gap:10px">
            <button type="button" class="ck-btn primary" id="ck-pause-resume">RESUME BATTLE</button>
            <button type="button" class="ck-btn" id="ck-pause-settings">GRAPHICS &amp; AUDIO</button>
            <button type="button" class="ck-btn" id="ck-pause-howto">CONTROLS GUIDE</button>
            ${
              !this.confirmingForfeit
                ? `<button type="button" class="ck-btn danger" id="ck-pause-forfeit">ABANDON MATCH</button>`
                : `<div class="ck-card" style="border-color:#f87171">
                    <div style="font-size:13px;font-weight:800;color:#fecaca">Abandon battle? Hull repair deduction applies on forfeit.</div>
                    <div class="ck-row" style="justify-content:center">
                      <button type="button" class="ck-btn danger" id="ck-forfeit-yes">CONFIRM FORFEIT</button>
                      <button type="button" class="ck-btn" id="ck-forfeit-no">CANCEL</button>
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
    const qBtns = ["auto", "low", "med", "high"]
      .map(
        (q) =>
          `<button type="button" class="ck-btn ${settings.quality === q ? "active-pill" : ""}" style="flex:1" data-set-q="${q}" title="${q === "auto" ? "Adapts graphics to keep the frame rate smooth" : ""}">${q.toUpperCase()}</button>`
      )
      .join("");

    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="settings">
        <div class="ck-panel" style="max-width:540px">
          <div class="ck-hero-title" style="font-size:32px;text-align:center;margin-bottom:16px">GRAPHICS &amp; AUDIO</div>

          <div class="ck-card" style="margin-bottom:12px">
            <div class="ck-row" style="justify-content:space-between">
              <span style="font-weight:800;font-size:12px;letter-spacing:1.2px">CANNON &amp; SFX VOLUME</span>
              <span style="font-family:var(--ck-font-mono);font-size:12px;color:#fde68a" id="ck-sfx-pct">${Math.round(settings.sfx * 100)}%</span>
            </div>
            <input type="range" class="ck-range" id="ck-set-sfx" style="--pct:${Math.round(settings.sfx * 100)}%" min="0" max="100" value="${Math.round(settings.sfx * 100)}" />

            <div class="ck-row" style="justify-content:space-between;margin-top:8px">
              <span style="font-weight:800;font-size:12px;letter-spacing:1.2px">SOUNDTRACK VOLUME</span>
              <span style="font-family:var(--ck-font-mono);font-size:12px;color:#fde68a" id="ck-mus-pct">${Math.round(settings.music * 100)}%</span>
            </div>
            <input type="range" class="ck-range" id="ck-set-mus" style="--pct:${Math.round(settings.music * 100)}%" min="0" max="100" value="${Math.round(settings.music * 100)}" />
          </div>

          <div class="ck-card" style="margin-bottom:14px">
            <div style="font-size:11.5px;font-weight:800;letter-spacing:1.2px;color:#94a3b8">3D GRAPHICS QUALITY &amp; COMFORT</div>
            <div class="ck-row">${qBtns}</div>
            <div class="ck-row" style="margin-top:8px">
              <button type="button" class="ck-btn ${settings.reducedShake ? "active-pill" : ""}" id="ck-tog-shake">REDUCED SHAKE: ${settings.reducedShake ? "ON" : "OFF"}</button>
              <button type="button" class="ck-btn ${settings.reducedFlashes ? "active-pill" : ""}" id="ck-tog-flash">REDUCED FLASHES: ${settings.reducedFlashes ? "ON" : "OFF"}</button>
            </div>
            <div class="ck-row" style="margin-top:4px">
              <button type="button" class="ck-btn ${settings.duelFollowCam ? "active-pill" : ""}" id="ck-tog-follow">3D SHELL CHASE CAM: ${settings.duelFollowCam ? "ON" : "OFF"}</button>
              <button type="button" class="ck-btn ${settings.voiceCallouts !== false ? "active-pill" : ""}" id="ck-tog-voice">RADIO CALLOUTS: ${settings.voiceCallouts !== false ? "ON" : "OFF"}</button>
            </div>
          </div>

          <div class="ck-row" style="justify-content:center">
            <button type="button" class="ck-btn primary" id="ck-set-back">CONFIRM &amp; RETURN</button>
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
    this.root.querySelector("#ck-tog-shake").onclick = () =>
      this.cb.onSettingsChange({ reducedShake: !settings.reducedShake }, true);
    this.root.querySelector("#ck-tog-flash").onclick = () =>
      this.cb.onSettingsChange({ reducedFlashes: !settings.reducedFlashes }, true);
    this.root.querySelector("#ck-tog-follow").onclick = () =>
      this.cb.onSettingsChange({ duelFollowCam: !settings.duelFollowCam }, true);
    this.root.querySelector("#ck-tog-voice").onclick = () =>
      this.cb.onSettingsChange({ voiceCallouts: settings.voiceCallouts === false }, true);
    this.root.querySelector("#ck-set-back").onclick = () => this.cb.onBackFromSubscreen(this.screenBefore);
    this._bindSoundFeedback();
  }

  showHowToPlay() {
    this.screen = "howto";
    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="howto">
        <div class="ck-panel" style="max-width:700px">
          <div class="ck-hero-title" style="font-size:30px;text-align:center;margin-bottom:14px">3D CONTROLS &amp; TACTICAL COMBAT GUIDE</div>
          <div class="ck-card" style="gap:11px;margin-bottom:14px">
            <div><strong style="color:#fde047">1. DIRECT 3D MOUSE AIMING + [TAB] SHOOTER MOUSELOOK</strong><br/><span style="font-size:13px;color:#cbd5e1">Move your mouse to aim your 360° turret &amp; barrel elevation directly — OR press <b>[Tab]</b> to lock into full 3D Shooter Mouselook!</span></div>
            <div><strong style="color:#fde047">2. CLICK TO FIRE · HOLD-CLICK OR SHIFT+WHEEL FOR POWER</strong><br/><span style="font-size:13px;color:#cbd5e1"><b>Tap Left-Click</b> (or <b>Space</b>) to fire immediately, OR <b>Hold Left-Click</b> to charge power and release to fire (<b>Right-Click</b> cancels the charge). Dial power with <b>Shift+Wheel</b> or <b>X / Z</b>. The plain <b>Mouse Wheel</b> zooms the camera.</span></div>
            <div class="ck-howto-keys" style="display:grid;grid-template-columns:auto 1fr auto 1fr;gap:4px 10px;font-size:12.5px;color:#cbd5e1">
              <b style="color:#fde68a">W A S D</b><span>Drive (uses this turn's fuel) · <b>R</b> undo move</span>
              <b style="color:#fde68a">1 – 5</b><span>Weapons (heavy shells have cooldowns)</span>
              <b style="color:#fde68a">↑ / ↓</b><span>Fine barrel elevation</span>
              <b style="color:#fde68a">Q / E · ← / →</b><span>Orbit camera · Right-drag too</span>
              <b style="color:#fde68a">Wheel · − / =</b><span>Zoom · <b>M</b> full map</span>
              <b style="color:#fde68a">Shift (tap)</b><span>Sniper sight · <b>V</b> camera mode</span>
              <b style="color:#fde68a">Tab</b><span>Mouselook · <b>C</b> reset camera</span>
              <b style="color:#fde68a">H · F</b><span>Repair kit · Energy shield</span>
              <b style="color:#fde68a">G</b><span>Ping at cursor (team modes)</span>
              <b style="color:#fde68a">Esc</b><span>Pause · settings · forfeit</span>
            </div>
            <div style="font-size:12.5px;color:#93c5fd"><b>Phone / tablet:</b> left thumbstick drives, drag on the battlefield to aim, then press <b>FIRE</b>. <b>PWR+ / PWR−</b> set power.</div>
            <div><strong style="color:#fde047">3. DIRECTIONAL ARMOR CRITS · FUEL DEPOTS · 3 TANK CLASSES</strong><br/><span style="font-size:13px;color:#cbd5e1">Angle your hull's glowing green <b>Front Glacis (-18% DMG)</b> toward enemies, flank their <b>Rear Engine Deck (1.4x CRIT!)</b>, detonate <b>⛽ Fuel Depots</b> for chain-reactions, and unlock <b>Specter Recon</b> &amp; <b>Colossus Twin-Gun</b> in the 3D Armory!</span></div>
            <div><strong style="color:#fde047">4. PITS, FALLS &amp; RUST</strong><br/><span style="font-size:13px;color:#cbd5e1"><b>Bunker Busters</b> dig deep pits: a tank that drops into one takes damage based on how far it fell (small drops and crater rims are free, and no fall can do more than ${FALL.maxDamage}). Dig under an enemy to trap them, then climb out of your own pits by driving up the gentlest side. In <b>Redrock's oasis water</b> your hull starts to <b>rust</b>: you get a warning first, then damage that grows every turn you stay wet. Drive onto dry ground and the rust slowly dries off.</span></div>
            <div><strong style="color:#fde047">5. GOLD &amp; UPGRADES</strong><br/><span style="font-size:13px;color:#cbd5e1">Matches against bots pay gold: a little for a loss, more for a win and good shooting, up to ${ECONOMY.matchCap}G per match. Your first ${ECONOMY.daily.fullPayMatches} bot matches each day pay in full. Upgrades get gradually weaker the more you stack and stop at a hard limit, so a maxed tank is strong but can still be beaten. <b>Online rooms</b> pay no gold, and every player there uses the same base tank.</span></div>
          </div>
          <div class="ck-row" style="justify-content:center">
            <button type="button" class="ck-btn primary" id="ck-howto-back">GOT IT</button>
          </div>
        </div>
      </div>
    `;
    this.root.querySelector("#ck-howto-back").onclick = () => this.cb.onBackFromSubscreen(this.screenBefore);
    this._bindSoundFeedback();
  }

  showMatchEnd(result, isOnline = false, isHost = false, goldReceipt = null) {
    this.screen = "ended";
    this.clearTags();
    const rows = (result.standings || [])
      .map(
        (s, i) => `
        <div class="ck-seat-row">
          <div class="ck-row">
            <span style="font-family:var(--ck-font-mono);font-weight:900;color:#fde047">#${i + 1}</span>
            <strong style="color:${s.colorHex}">${esc(s.name)}</strong>
          </div>
          <div class="ck-row" style="font-family:var(--ck-font-mono);font-size:12.5px;color:#e2e8f0">
            <span>HP <b>${s.hp}</b></span>
            <span>·</span>
            <span>DMG <b>${s.damageDealt}</b></span>
            <span>·</span>
            <span>KO <b>${s.kills}</b></span>
          </div>
        </div>
      `
      )
      .join("");

    let ledgerHtml = "";
    if (goldReceipt && goldReceipt.lines) {
      const lineHtml = goldReceipt.lines
        .map(
          (l) => `
          <div class="ck-ledger-row">
            <span>${esc(l.label)}</span>
            <strong style="font-family:var(--ck-font-mono);color:${l.gold >= 0 ? "#4ade80" : "#f87171"}">${l.gold >= 0 ? `+${l.gold}G` : `${l.gold}G`}</strong>
          </div>`
        )
        .join("");
      const sign = goldReceipt.delta >= 0 ? "+" : "";
      const ng = goldReceipt.nextGoal;
      const goalHtml = ng
        ? `<div class="ck-goal-row" title="Cheapest power upgrade you do not own yet">
             <span>NEXT: ${esc(ng.label)} · ${goldReceipt.balance}/${ng.cost}G</span>
             <div class="ck-goal-track"><div class="ck-goal-fill" style="width:${Math.round((ng.progress || 0) * 100)}%"></div></div>
           </div>`
        : `<div class="ck-goal-row"><span>Every power upgrade owned — spend gold on liveries in the Armory.</span></div>`;
      ledgerHtml = `
        <div class="ck-gold-ledger">
          <div class="ck-row" style="justify-content:space-between;border-bottom:1px solid rgba(255,255,255,0.12);padding-bottom:6px;margin-bottom:6px">
            <strong style="font-size:11.5px;letter-spacing:1.2px;color:#fde047">WAR-CHEST SETTLEMENT ${goldReceipt.stars ? `· ${"★".repeat(goldReceipt.stars)}${"☆".repeat(3 - goldReceipt.stars)}` : ""}</strong>
            <span class="ck-gold-pill" style="padding:2px 10px;font-size:11.5px">${sign}${goldReceipt.delta}G → 💰 ${goldReceipt.balance}G</span>
          </div>
          ${lineHtml}
          ${goalHtml}
        </div>
      `;
    }

    this.root.innerHTML = `
      <div class="ck-screen-backdrop" data-screen="ended">
        <div class="ck-panel" style="max-width:620px;text-align:center">
          <div class="ck-brand-badge" style="margin-bottom:8px">AFTER-ACTION REPORT</div>
          <div class="ck-hero-title" style="font-size:clamp(26px,4vw,42px)">${esc(result.title || "VICTORY")}</div>
          <p style="color:#cbd5e1;font-size:13.5px;margin:6px 0 12px">${esc(result.subtitle || "")}</p>

          ${ledgerHtml}

          <div class="ck-seat-list" style="text-align:left">${rows}</div>

          <div class="ck-row" style="justify-content:center;margin-top:16px">
            ${
              !isOnline || isHost
                ? `<button type="button" class="ck-btn success" id="ck-end-rematch">INSTANT REMATCH</button>`
                : `<button type="button" class="ck-btn success" id="ck-end-rematch">VOTE REMATCH</button>`
            }
            ${!isOnline ? `<button type="button" class="ck-btn primary" id="ck-end-armory">🔧 UPGRADE TANK</button>` : ""}
            ${!isOnline && this.cb.hasActiveCampaignOp?.() ? `<button type="button" class="ck-btn" id="ck-end-campaign">CAMPAIGN MAP</button>` : ""}
            ${isOnline && isHost ? `<button type="button" class="ck-btn" id="ck-end-lobby">COMMAND LOBBY</button>` : ""}
            <button type="button" class="ck-btn" id="ck-end-menu">MAIN MENU</button>
          </div>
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
  }
}
