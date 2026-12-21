// Thronedrift — UX additions mixed into HUD.prototype: controls / key rebinding
// screen, HOW TO PLAY, first-run coach, gamepad menu navigation, accessibility
// (colourblind filters, reduced motion).
import { BIND_LABELS, keyName } from "../core/input.js";
import { save } from "../core/util.js";
import { SFX } from "../core/audio.js";

const GOLD = "#e8b83a";
const frame = `background:rgba(16,8,26,0.94);border:2px solid ${GOLD};border-radius:14px;box-shadow:0 0 18px rgba(122,77,207,.45),inset 0 0 24px rgba(122,77,207,.18);color:#f2e8d8;`;

// colour-vision correction matrices (Machado et al. simulation inverses, daltonize-style)
const CB = {
  off: null,
  protan: "0.567 0.433 0 0 0  0.558 0.442 0 0 0  0 0.242 0.758 0 0  0 0 0 1 0",
  deutan: "0.625 0.375 0 0 0  0.7 0.3 0 0 0  0 0.3 0.7 0 0  0 0 0 1 0",
  tritan: "0.95 0.05 0 0 0  0 0.433 0.567 0 0  0 0.475 0.525 0 0  0 0 0 1 0",
};
export const CB_MODES = ["off", "protan", "deutan", "tritan"];
export function applyColourblind(mode) {
  let svg = document.getElementById("td-cb-svg");
  if (!svg) {
    svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.id = "td-cb-svg"; svg.setAttribute("width", "0"); svg.setAttribute("height", "0"); svg.style.position = "absolute";
    document.body.appendChild(svg);
  }
  svg.innerHTML = CB_MODES.filter((m) => CB[m]).map((m) => `<filter id="td-cb-${m}" color-interpolation-filters="sRGB"><feColorMatrix type="matrix" values="${CB[m]}"/></filter>`).join("");
  for (const id of ["game-container", "hud"]) { const t = document.getElementById(id); if (t) t.style.filter = CB[mode] ? `url(#td-cb-${mode})` : ""; }
}

export function installUX(HUD) {
  const P = HUD.prototype;

  // ── CONTROLS + REBINDING ──────────────────────────────────────────────────
  P.controlsPanel = function (backFn) {
    const inp = this.input;
    const draw = () => {
      const rows = Object.keys(BIND_LABELS).map((k) => `
        <div style="display:flex;justify-content:space-between;align-items:center;padding:3px 0;border-bottom:1px solid rgba(232,184,58,.12)">
          <span style="font-size:14px">${BIND_LABELS[k]} <span style="font-size:11px;color:#8a7aa8">${inp.binds[k].slice(1).map(keyName).join(" / ")}</span></span>
          <div class="td-bind" data-k="${k}" style="${frame}min-width:92px;min-height:44px;display:inline-flex;align-items:center;justify-content:center;font-size:14px;font-weight:900;color:#ffd24a;cursor:pointer">${this._rebinding === k ? "press a key\u2026" : keyName(inp.binds[k][0])}</div>
        </div>`).join("");
      const html = `
        <div style="font-size:26px;font-weight:900;color:${GOLD};text-align:center;font-family:Georgia,serif">CONTROLS</div>
        <div style="font-size:11.5px;color:#8a7aa8;text-align:center;margin:2px 0 8px">Click a key to rebind it. Mouse: left = attack and aim, right-drag = camera, wheel = zoom.<br>Gamepad: left stick move \u00B7 right stick camera \u00B7 A / RT attack \u00B7 X Y B abilities \u00B7 LB swap \u00B7 RB dash \u00B7 LT jump \u00B7 Start pause</div>
        <div style="max-height:min(52vh,420px);overflow-y:auto;padding-right:6px">${rows}</div>
        <div style="display:flex;gap:10px;justify-content:center;margin-top:12px;flex-wrap:wrap">
          <div id="td-bind-reset" class="cf-btn" style="${frame}min-height:44px;display:inline-flex;align-items:center;padding:6px 18px;font-size:13px;font-weight:800;color:#ff8a8a">RESET TO DEFAULT</div>
          <div id="td-bind-back" class="cf-btn" style="${frame}min-height:44px;display:inline-flex;align-items:center;padding:6px 26px;font-size:14px;font-weight:800">\u2190 BACK</div>
        </div>`;
      return html;
    };
    const mount = () => {
      this._ctlHost.innerHTML = draw();
      for (const b of this._ctlHost.querySelectorAll(".td-bind")) b.onclick = () => {
        SFX.play("ui"); this._rebinding = b.dataset.k; mount();
        inp.captureNextKey((code) => {
          if (code !== "Escape") inp.rebind(b.dataset.k, code);
          this._rebinding = null; SFX.play("ui_big"); mount();
        });
      };
      this._ctlHost.querySelector("#td-bind-reset").onclick = () => { inp.resetBinds(); SFX.play("ui"); mount(); };
      this._ctlHost.querySelector("#td-bind-back").onclick = () => { inp.capture = null; this._rebinding = null; SFX.play("ui"); backFn(); };
    };
    this._ctlHost = document.createElement("div");
    this._ctlHost.style.cssText = `${frame}width:min(560px,94vw);padding:18px 22px;position:relative;z-index:2;pointer-events:auto;max-height:94vh;overflow-y:auto`;
    if (this.layerMenu.style.display !== "none" && this.layerMenu.style.display) {
      this._menu(""); this.layerMenu.appendChild(this._ctlHost);
    } else {
      this.clearPanel();
      this._panel = this._ctlHost; this._ctlHost.style.position = "absolute"; this._ctlHost.style.left = "50%"; this._ctlHost.style.top = "50%"; this._ctlHost.style.transform = "translate(-50%,-50%)";
      this.layerBanner.appendChild(this._panel);
    }
    mount();
  };

  // ── HOW TO PLAY ───────────────────────────────────────────────────────────
  P.howToPlayHTML = function () {
    const k = (a) => `<b style="color:#ffd24a">${keyName(this.input.binds[a][0])}</b>`;
    const row = (t, d) => `<div style="display:flex;gap:10px;padding:5px 0;font-size:13.5px"><span style="min-width:150px;font-weight:800;color:#ff9ab0">${t}</span><span style="color:#e8dcc8">${d}</span></div>`;
    return `
      <div style="font-size:26px;font-weight:900;color:${GOLD};text-align:center;font-family:Georgia,serif">HOW TO PLAY</div>
      ${row("Move", `${k("up")}${k("left")}${k("down")}${k("right")} (screen-relative) \u00B7 touch: left thumb stick`)}
      ${row("Attack", `hold ${k("basic")} or the mouse button; you auto-aim at the nearest foe`)}
      ${row("Abilities", `${k("a1")} ${k("a2")} ${k("a3")} - each has its own cooldown. Warrior: hold the 3rd for a shield, ${k("swap")} swaps weapons`)}
      ${row("Dash / jump", `${k("dash")} is your movement skill (invulnerable while rolling), ${k("jump")} hops`)}
      ${row("Relics", "after a boss or elite wave pick 1 of 3 relics. Duplicates stack to level 3. Reroll or skip if nothing fits")}
      ${row("Elites", "glowing rings mean an elite with an affix (armored, swift, explosive...). They drop better relic offers")}
      ${row("Bosses", "every 5th level. Read the red ground telegraphs and step out. Bosses enrage at half health")}
      ${row("Difficulty", "Normal is the baseline. Higher tiers add danger and score. Mutators stack more risk for more score")}
      ${row("Statuses", "<b style='color:#b0a0ff'>SHOCK</b> stuns, <b style='color:#ff8a3a'>BURN</b> melts over time, <b style='color:#8ae0ff'>FROST</b> slows. Fire and frost linger on the ground: herd foes through them. Chain hits fast to grow the combo multiplier up to 32x")}
      ${row("Versus", "Duel, 2v2, FFA against rivals (Easy to Brutal) or ONLINE DUEL against a real player with a room code")}`;
  };
  P.showHowTo = function (backFn) {
    if (!backFn) backFn = () => this.showTitle();
    const body = `<div style="${frame}width:min(640px,94vw);padding:20px 26px;position:relative;z-index:2;max-height:88vh;overflow-y:auto;pointer-events:auto">${this.howToPlayHTML()}
      <div id="td-how-back" class="cf-btn" style="${frame}min-height:44px;display:flex;align-items:center;justify-content:center;margin:14px auto 0;width:160px;font-size:14px;font-weight:800">GOT IT</div></div>`;
    if (this.layerMenu.style.display !== "none" && this.layerMenu.style.display) this._menu(body);
    else { this.clearPanel(); this._panel = document.createElement("div"); this._panel.style.cssText = "position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)"; this._panel.innerHTML = body; this.layerBanner.appendChild(this._panel); }
    (this._panel || this.layerMenu).querySelector("#td-how-back").onclick = () => { SFX.play("ui"); save.set("tut_seen", true); backFn(); };
  };

  // ── first-run coach: short prompts that advance when you do the thing ─────
  P.coachStart = function () {
    if (save.get("tut_done", false)) { this._coach = null; return; }
    const s0 = this.input.stat;
    this._coach = { i: 0, base: JSON.parse(JSON.stringify(s0)), t: 0 };
    this._coachShow();
  };
  P._coachSteps = function () {
    const k = (a) => keyName(this.input.binds[a][0]);
    const touch = this.touch;
    return [
      { msg: touch ? "Drag the left side of the screen to MOVE" : `Move with ${k("up")} ${k("left")} ${k("down")} ${k("right")}`, done: (s, b) => s.moved - b.moved > 1.2 },
      { msg: touch ? "Hold the big ATTACK button" : `Hold ${k("basic")} or the mouse button to ATTACK`, done: (s, b) => s.basic - b.basic >= 3 },
      { msg: touch ? "Tap an ABILITY button" : `Use an ABILITY: ${k("a1")} ${k("a2")} ${k("a3")}`, done: (s, b) => s.abil.some((n, i) => n > b.abil[i]) },
      { msg: touch ? "Tap the DASH button to roll" : `Press ${k("dash")} to DASH (invulnerable while rolling)`, done: (s, b) => s.dash > b.dash },
    ];
  };
  P._coachShow = function () {
    const st = this._coachSteps()[this._coach.i];
    if (!this._coachEl) {
      this._coachEl = document.createElement("div");
      this._coachEl.style.cssText = `position:absolute;left:50%;top:15%;transform:translateX(-50%);${frame}padding:10px 22px;font-size:17px;font-weight:900;color:#ffd24a;pointer-events:none;text-align:center;z-index:30;animation:cfPulse 2s infinite`;
      this.layerGame.appendChild(this._coachEl);
    }
    this._coachEl.style.display = "block";
    this._coachEl.textContent = st.msg;
  };
  P.coachUpdate = function (dt) {
    const c = this._coach; if (!c) return;
    const steps = this._coachSteps();
    c.t += dt;
    if (steps[c.i].done(this.input.stat, c.base)) {
      c.i++; c.base = JSON.parse(JSON.stringify(this.input.stat)); SFX.play("ui_big");
      if (c.i >= steps.length) { this._coach = null; save.set("tut_done", true); this._coachEl.style.display = "none"; this.toast && this.toast("Nice! You know the basics. Open the pause menu any time for HOW TO PLAY.", "#7dff9a"); return; }
      this._coachShow();
    }
  };
  P.coachStop = function () { this._coach = null; if (this._coachEl) this._coachEl.style.display = "none"; };

  // ── gamepad menu navigation ───────────────────────────────────────────────
  P.padNav = function (e) {
    if (!e) return;
    const root = this._panel || (this.layerMenu.style.display !== "none" ? this.layerMenu : null);
    if (!root) { this._padIdx = -1; return; }
    const all = [...root.querySelectorAll("*")].filter((n) => n.offsetParent && getComputedStyle(n).cursor === "pointer");
    const set = new Set(all);
    const list = all.filter((n) => !(n.parentElement && set.has(n.parentElement)));
    if (!list.length) return;
    if (this._padIdx == null || this._padIdx < 0 || this._padIdx >= list.length) this._padIdx = 0;
    const mv = (d) => { this._padIdx = (this._padIdx + d + list.length) % list.length; SFX.play("ui"); };
    if (e.down || e.right) mv(1); else if (e.up || e.left) mv(-1);
    for (const n of list) n.style.outline = "";
    const cur = list[this._padIdx];
    cur.style.outline = "3px solid #7dff9a"; cur.style.outlineOffset = "2px";
    if (e.ok) { SFX.play("ui_big"); cur.click(); this._padIdx = 0; }
  };
}
