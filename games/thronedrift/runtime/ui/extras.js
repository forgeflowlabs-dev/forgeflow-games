// Thronedrift — v2 HUD/menu additions (mixed into HUD.prototype): relic bar, relic
// draft modal, boss-intro letterbox, run setup (difficulty / mutators / start relic),
// daily challenge panel, hero mastery screen. Kept separate so hud.js stays readable.

import { CLASSES } from "../data/abilities.js";
import { ARENAS } from "../data/arenas.js";
import { DIFFICULTIES, RELICS, RARITY, MUTATORS, MUTATOR_IDS, MASTERY_PERKS, MASTERY_MAX, relicById, dailyChallenge, todayKey, masteryLevel, masteryBonuses, mutatorSheet, diffById } from "../data/progression.js";
import { save, formatScore } from "../core/util.js";
import { SFX } from "../core/audio.js";

const GOLD = "#e8b83a";
const frame = `background:rgba(16,8,26,0.92);border:2px solid ${GOLD};border-radius:14px;box-shadow:0 0 18px rgba(122,77,207,.45),inset 0 0 24px rgba(122,77,207,.18);color:#f2e8d8;`;
const chip = (on, col = GOLD) => `min-height:44px;display:inline-flex;align-items:center;justify-content:center;padding:6px 14px;border-radius:10px;font-weight:800;font-size:13px;` +
  `background:rgba(16,8,26,.88);border:2px solid ${on ? col : "rgba(232,184,58,.28)"};color:${on ? col : "#8a7aa8"};cursor:pointer;`;

export function installExtras(HUD) {
  const P = HUD.prototype;

  // ── relic bar (in-game, under the hearts) ─────────────────────────────────
  P.setRelics = function (owned, cfg) {
    if (!this._relicBar) {
      this._relicBar = document.createElement("div");
      this._relicBar.style.cssText = "position:absolute;left:calc(12px + env(safe-area-inset-left,0px));top:calc(92px + env(safe-area-inset-top,0px));display:flex;flex-wrap:wrap;gap:4px;max-width:260px;pointer-events:auto";
      this.layerGame.appendChild(this._relicBar);
      this._runTag = document.createElement("div");
      this._runTag.style.cssText = "position:absolute;left:calc(12px + env(safe-area-inset-left,0px));top:calc(70px + env(safe-area-inset-top,0px));font-size:11px;font-weight:800;letter-spacing:1.5px;text-shadow:0 2px 4px #000;pointer-events:none";
      this.layerGame.appendChild(this._runTag);
    }
    const entries = Object.entries(owned || {}).filter(([, n]) => n > 0);
    this._relicBar.innerHTML = entries.map(([id, n]) => {
      const r = relicById(id); if (!r) return "";
      return `<div title="${r.name}: ${r.desc}" style="position:relative;width:30px;height:30px;border-radius:8px;display:flex;align-items:center;justify-content:center;font-size:16px;background:rgba(16,8,26,.85);border:1.5px solid ${RARITY[r.rarity].color}">${r.icon}${n > 1 ? `<span style="position:absolute;right:-3px;bottom:-4px;font-size:10px;font-weight:900;background:#000;border-radius:6px;padding:0 3px;color:#ffd24a">${n}</span>` : ""}</div>`;
    }).join("");
    if (cfg) {
      const d = diffById(cfg.diffId);
      const muts = (cfg.mutators || []).map((m) => MUTATORS[m] ? MUTATORS[m].icon : "").join("");
      this._runTag.innerHTML = `<span style="color:${d.color}">${d.name.toUpperCase()}</span> ${muts}${cfg.daily ? ' <span style="color:#7dd8ff">DAILY</span>' : ""}`;
    }
  };

  // ── boss-intro letterbox ──────────────────────────────────────────────────
  P.letterbox = function (on) {
    if (!this._lbox) {
      this._lbox = ["top", "bottom"].map((side) => {
        const d = document.createElement("div");
        d.style.cssText = `position:absolute;left:0;right:0;${side}:0;height:0;background:#000;transition:height .45s ease;pointer-events:none;z-index:3`;
        this.root.appendChild(d); return d;
      });
    }
    for (const d of this._lbox) d.style.height = on ? "11vh" : "0";
  };

  // ── relic draft modal ─────────────────────────────────────────────────────
  P.draft = function (offer, { label, rerolls, owned, onPick, onReroll, onSkip }) {
    this.clearPanel();
    this._panel = document.createElement("div");
    this._panel.style.cssText = "position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;background:radial-gradient(ellipse at center,rgba(10,5,18,.55),rgba(6,3,12,.86));pointer-events:auto;animation:cfPop .35s ease-out;padding:12px;box-sizing:border-box";
    const cards = offer.map((r, i) => {
      const rc = RARITY[r.rarity];
      const have = owned[r.id] || 0;
      return `<div class="cf-card td-relic" data-i="${i}" role="button" tabindex="0" style="${frame}border-color:${rc.color};width:min(210px,28vw);min-width:150px;padding:16px 12px;text-align:center;box-shadow:0 0 22px ${rc.color}55,inset 0 0 24px rgba(122,77,207,.18)">
        <div style="font-size:11px;letter-spacing:2px;color:${rc.color};font-weight:800">${rc.name.toUpperCase()}${have ? ` · OWNED x${have}` : ""}</div>
        <div style="font-size:44px;margin:8px 0">${r.icon}</div>
        <div style="font-size:16px;font-weight:900;color:#ffe9a8;font-family:Georgia,serif">${r.name}</div>
        <div style="font-size:12.5px;color:#cbbfe0;margin-top:8px;min-height:54px;line-height:1.35">${r.desc}</div>
        <div style="margin-top:8px;font-size:11px;color:#8a7aa8;letter-spacing:1px">PRESS ${i + 1}</div>
      </div>`;
    }).join("");
    this._panel.innerHTML = `
      <div style="font-size:min(34px,7vw);font-weight:900;color:${GOLD};font-family:Georgia,serif;margin-bottom:14px;text-shadow:0 3px 12px #000">${label}</div>
      <div style="display:flex;gap:14px;justify-content:center;flex-wrap:wrap">${cards}</div>
      <div style="display:flex;gap:12px;margin-top:18px">
        <div id="td-reroll" class="cf-btn" style="${chip(rerolls > 0, "#7dd8ff")};${rerolls > 0 ? "" : "opacity:.45;cursor:default"}">REROLL (R) · ${rerolls} left</div>
        <div id="td-skip" class="cf-btn" style="${chip(true, "#ff9ab0")}">SKIP · +1 HEART (S)</div>
      </div>`;
    this.layerBanner.appendChild(this._panel);
    const keys = (e) => {
      if (e.code === "Digit1" || e.code === "Digit2" || e.code === "Digit3") { const r = offer[+e.code.slice(5) - 1]; if (r) { cleanup(); SFX.play("relic"); onPick(r); } }
      else if (e.code === "KeyR" && rerolls > 0) { cleanup(); onReroll(); }
      else if (e.code === "KeyS") { cleanup(); onSkip(); }
      e.stopPropagation();
    };
    const cleanup = () => window.removeEventListener("keydown", keys, true);
    window.addEventListener("keydown", keys, true);
    this._panel.querySelectorAll(".td-relic").forEach((c) => { c.onclick = () => { cleanup(); SFX.play("relic"); onPick(offer[+c.dataset.i]); }; });
    const rr = this._panel.querySelector("#td-reroll"); if (rr) rr.onclick = () => { if (rerolls > 0) { cleanup(); onReroll(); } };
    this._panel.querySelector("#td-skip").onclick = () => { cleanup(); onSkip(); };
  };

  // ── run setup strip (level select): difficulty, mutators, start relic, mastery ──
  P.runSetupHTML = function (classId) {
    const cur = save.get("set_diff", "knight");
    const muts = save.get("set_mutators", []).filter((m) => MUTATORS[m]);
    const m = save.get("mastery", {});
    const ml = masteryLevel(m[classId] || 0);
    const mb = masteryBonuses(ml.level);
    const sr = save.get("start_relic_" + classId, null);
    const sheet = mutatorSheet(muts);
    const diffs = DIFFICULTIES.map((d) => `<div class="cf-btn td-diff" data-d="${d.id}" title="${d.desc}" style="${chip(cur === d.id, d.color)}">${d.name}</div>`).join("");
    const mutHtml = MUTATOR_IDS.map((id) => { const mu = MUTATORS[id]; return `<div class="cf-btn td-mut" data-m="${id}" title="${mu.name}: ${mu.desc} (x${mu.score} score)" style="${chip(muts.includes(id), "#ff9ab0")}">${mu.icon} ${mu.name}</div>`; }).join("");
    return `
      <div style="${frame}margin-top:18px;padding:12px 14px;text-align:left">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
          <div style="font-size:12px;letter-spacing:2px;color:#cdb8ee;font-weight:800">DIFFICULTY</div>
          <div style="display:flex;gap:6px;flex-wrap:wrap">${diffs}</div>
        </div>
        <div style="font-size:11.5px;color:#8a7aa8;margin-top:6px" id="td-diffdesc">${diffById(cur).desc}</div>
        <div style="font-size:12px;letter-spacing:2px;color:#cdb8ee;font-weight:800;margin-top:10px">MUTATORS <span style="color:#7dff9a;letter-spacing:0">score x${sheet.score.toFixed(2)}</span></div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:6px">${mutHtml}</div>
        <div style="display:flex;justify-content:space-between;align-items:center;margin-top:12px;flex-wrap:wrap;gap:8px">
          <div style="font-size:12.5px;color:#cbbfe0"><b style="color:${CLASSES[classId].uiColor}">${CLASSES[classId].name} MASTERY ${ml.level}${ml.level >= MASTERY_MAX ? " (MAX)" : ""}</b>
            <span style="display:inline-block;vertical-align:middle;width:110px;height:8px;border-radius:4px;background:#241838;margin-left:8px;overflow:hidden"><span style="display:block;height:100%;width:${Math.round(ml.frac * 100)}%;background:linear-gradient(90deg,#7a4dcf,#e8b83a)"></span></span></div>
          ${mb.startRelic ? `<div id="td-startrelic" class="cf-btn" style="${chip(!!sr, "#6ab4ff")}">START RELIC: ${sr && relicById(sr) ? relicById(sr).icon + " " + relicById(sr).name : "none (click to choose)"}</div>` : `<div style="font-size:11.5px;color:#8a7aa8">Mastery 3 unlocks a starting relic</div>`}
        </div>
      </div>`;
  };

  P.wireRunSetup = function (root, classId, rerender) {
    root.querySelectorAll(".td-diff").forEach((b) => { b.onclick = () => { save.set("set_diff", b.dataset.d); SFX.play("ui"); rerender(); }; });
    root.querySelectorAll(".td-mut").forEach((b) => {
      b.onclick = () => {
        const cur = save.get("set_mutators", []);
        const next = cur.includes(b.dataset.m) ? cur.filter((x) => x !== b.dataset.m) : [...cur, b.dataset.m];
        save.set("set_mutators", next); SFX.play("ui"); rerender();
      };
    });
    const sr = root.querySelector("#td-startrelic");
    if (sr) sr.onclick = () => {
      const cur = save.get("start_relic_" + classId, null);
      const order = [null, ...RELICS.filter((r) => r.rarity !== "legendary").map((r) => r.id)];
      const next = order[(order.indexOf(cur) + 1) % order.length];
      save.set("start_relic_" + classId, next); SFX.play("ui"); rerender();
    };
  };

  // ── DAILY CHALLENGE ───────────────────────────────────────────────────────
  P.showDaily = function () {
    const d = dailyChallenge();
    const best = save.get("daily_best", {})[d.key] || 0;
    const a = ARENAS[d.realm], cls = CLASSES[d.classId];
    const col = "#" + a.accent.toString(16).padStart(6, "0");
    const unlocked = save.get("unlocked", 1);
    const muts = d.mutators.map((id) => `<div style="margin-top:6px;font-size:13.5px"><b>${MUTATORS[id].icon} ${MUTATORS[id].name}</b> <span style="color:#cbbfe0">— ${MUTATORS[id].desc}</span></div>`).join("");
    this._menu(`
      <div style="${frame}width:min(520px,92vw);padding:26px 30px;position:relative;z-index:2;text-align:center">
        <div style="font-size:12px;letter-spacing:4px;color:#7dd8ff">DAILY CHALLENGE · ${d.key}</div>
        <div style="font-size:30px;font-weight:900;color:${GOLD};font-family:Georgia,serif;margin:4px 0 14px">TODAY'S DRIFT</div>
        <div style="font-size:15px">${cls.portrait} <b style="color:${cls.uiColor}">${cls.name}</b> in <b style="color:${col}">${a.name}</b> · level ${d.level} · <b style="color:#ff8a4a">Warlord</b></div>
        <div style="text-align:left;margin:14px auto;max-width:400px">${muts}</div>
        <div style="font-size:13px;color:#8a7aa8">Same seed for everyone today. Mutators multiply your score.</div>
        <div style="font-size:16px;margin-top:10px;color:#ffd24a;font-weight:800">Your best today: ${best ? formatScore(best) : "—"}</div>
        <div style="display:flex;gap:12px;justify-content:center;margin-top:18px">
          <div id="td-dstart" class="cf-btn" style="${chip(true, "#7dff9a")}">▶ PLAY TODAY'S DRIFT</div>
          <div id="cf-back" class="cf-btn" style="${chip(false)}">← BACK</div>
        </div>
      </div>`);
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
    this.layerMenu.querySelector("#td-dstart").onclick = () => {
      SFX.play("ui_big");
      this.cb.onStart && this.cb.onStart(d.classId, d.realm, d.level - 1, { daily: true, dailyKey: d.key });
    };
  };

  // ── HERO MASTERY screen ───────────────────────────────────────────────────
  P.showMastery = function () {
    const m = save.get("mastery", {});
    const blocks = Object.entries(CLASSES).map(([id, c]) => {
      const ml = masteryLevel(m[id] || 0);
      const perks = MASTERY_PERKS.map((p) => `<div style="display:flex;gap:8px;padding:4px 0;font-size:12.5px;opacity:${p.lvl <= ml.level ? 1 : 0.4}"><b style="width:22px;color:${p.lvl <= ml.level ? "#7dff9a" : "#8a7aa8"}">${p.lvl}</b><span><b>${p.name}</b> <span style="color:#cbbfe0">${p.desc}</span></span></div>`).join("");
      return `<div style="${frame}flex:1;min-width:220px;padding:14px">
        <div style="font-size:20px;font-weight:900;color:${c.uiColor}">${c.portrait} ${c.name}</div>
        <div style="margin:6px 0 8px;font-size:13px">Mastery <b style="color:#ffd24a">${ml.level}</b> / ${MASTERY_MAX}
          <span style="display:block;height:8px;border-radius:4px;background:#241838;margin-top:4px;overflow:hidden"><span style="display:block;height:100%;width:${Math.round(ml.frac * 100)}%;background:linear-gradient(90deg,#7a4dcf,#e8b83a)"></span></span></div>
        ${perks}</div>`;
    }).join("");
    this._menu(`
      <div style="width:min(980px,94vw);position:relative;z-index:2;max-height:88vh;overflow-y:auto;text-align:center">
        <div style="font-size:30px;font-weight:900;color:${GOLD};font-family:Georgia,serif;margin-bottom:4px">HERO MASTERY</div>
        <div style="font-size:12px;color:#8a7aa8;margin-bottom:12px">Every level you finish earns XP for the champion you played. Perks apply to every run.</div>
        <div style="display:flex;gap:12px;flex-wrap:wrap;text-align:left">${blocks}</div>
        <div id="cf-back" class="cf-btn" style="${chip(false)};margin-top:16px">← BACK</div>
      </div>`);
    this.layerMenu.querySelector("#cf-back").onclick = () => { SFX.play("ui"); this.showTitle(); };
  };
}
