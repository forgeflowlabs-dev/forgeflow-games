/**
 * Crater Kings — LIVE mode HUD (`runtime/live/live_hud.js`): DOM only, no game rules.
 *  - hull bars for both sides, storm clock, wind arrow, combat feed (shared #ck-hud-feed styling)
 *  - weapon bar: one slot per shell with a radial reload ring and seconds left; tap / click fires that shell
 *  - aim reticle (red when out of range), countdown, first-time hint overlay
 *  - phone: analog drive stick (left), FIRE + arc toggle (right); drag on the battlefield to aim
 */
import { uiIcon as ic, uiEsc as esc } from "../ui/ck_ui.js";
import { getWeapon, WEAPON_ORDER } from "../data/weapons.js";
import { LIVE_COOLDOWNS, LIVE_STORM } from "../sim/live_sim.js";

export const LIVE_HINT_KEY = "ck_live_hint_seen_v1"; // new key (Live mode is new); no published key renamed

function fmtClock(s) {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export class LiveHud {
  constructor(ctrl) {
    this.ctrl = ctrl;
    this.el = {};
    this._keys = {};
    this.stick = { id: null, cx: 0, cy: 0, r: 60, x: 0, y: 0 };
    this.fireHeld = false;
  }

  get ui() {
    return this.ctrl.app.ui;
  }

  isTouchUi() {
    try {
      if (new URLSearchParams(window.location.search).get("ffg_touch") === "1") return true;
    } catch (e) {}
    const d = window.FFG_TOUCH && window.FFG_TOUCH.device;
    if (d && d.touch) return true;
    return !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
  }

  /** (Re)build the HUD inside ui.root. Safe to call after the pause menu replaced it. */
  mount() {
    const c = this.ctrl;
    const sim = c.sim;
    const me = sim.tanks[c.mySeat];
    const touch = this.isTouchUi();
    this.touch = touch;
    const slot = (id, i) => {
      const w = getWeapon(id);
      const owned = sim.allowedWeapons[c.mySeat].includes(id);
      return `<button type="button" class="ck-live-wpn ${owned ? "" : "locked"}" data-wpn="${id}" ${owned ? "" : "disabled"} aria-label="${esc(w.name)}: reload ${LIVE_COOLDOWNS[id]} seconds${owned ? "" : " (locked in the Garage)"}" style="--wc:${w.accentHex || "#f2c46b"}">
        <span class="ck-live-ring" aria-hidden="true"></span>
        <span class="ck-live-wpn-ic">${ic("w_" + id)}</span>
        ${touch ? "" : `<b class="ck-live-key">${i + 1}</b>`}
        <small class="ck-live-cd" data-cd="${id}">${owned ? `${LIVE_COOLDOWNS[id]}s` : ic("lock")}</small>
      </button>`;
    };
    this.ui.screen = "live";
    this.ui.root.innerHTML = `
      <div class="ck-live ${touch ? "is-touch" : "is-desk"}" data-screen="live">
        <div class="ck-live-top" data-live-el="top">
          <div class="ck-live-side mine" data-live-el="mine"></div>
          <div class="ck-live-clock" data-live-el="clock"><b>0:00</b><small>Storm</small></div>
          <div class="ck-live-side foes" data-live-el="foes"></div>
        </div>
        <button type="button" class="ck-icon-btn ck-live-pause" data-live-el="pause" aria-label="Pause">${ic("pause")}</button>
        <div class="ck-live-wind" data-live-el="wind" aria-label="Wind"><span class="ck-live-wind-arrow" data-live-el="windarrow">${ic("back")}</span><b data-live-el="windspd">0</b><small>wind</small></div>
        <div class="ck-feed ck-live-feed" id="ck-hud-feed" aria-live="polite"></div>
        <div class="ck-live-alert" data-live-el="alert" hidden></div>
        <div class="ck-live-reticle" data-live-el="reticle" aria-hidden="true"><i></i><small data-live-el="range"></small></div>
        <div class="ck-live-dock" data-live-el="dock">
          <div class="ck-live-weapons" data-live-el="weapons">${WEAPON_ORDER.map(slot).join("")}</div>
          ${touch ? "" : `<div class="ck-live-help" data-live-el="help">WASD drive · mouse aim · click / Space fire · 1-5 shell · R / F barrel <b data-live-el="pitch">32°</b></div>`}
        </div>
        ${
          touch
            ? `<div class="ck-live-stick" data-live-el="stick" aria-label="Drive"><i data-live-el="knob"></i></div>
               <button type="button" class="ck-live-fire" data-live-el="fire" aria-label="Fire"><span class="ck-live-ring" aria-hidden="true"></span><b>FIRE</b></button>
               <button type="button" class="ck-live-arc" data-live-el="arc" aria-label="Switch between a high and a low arc"><b data-live-el="arclabel">Low arc</b></button>`
            : ""
        }
        <div class="ck-live-count" data-live-el="count" aria-live="assertive"></div>
      </div>`;
    const root = this.ui.root;
    this.el = {};
    root.querySelectorAll("[data-live-el]").forEach((n) => (this.el[n.dataset.liveEl] = n));
    this.slots = new Map();
    root.querySelectorAll(".ck-live-wpn").forEach((b) => this.slots.set(b.dataset.wpn, { btn: b, cd: b.querySelector(".ck-live-cd") }));
    this._keys = {};
    this.ui._mySeat = c.mySeat;
    this.ui._myTeam = me ? me.team : null;
    this.ui._modeId = sim.core.modeId;
    this.ui._syncHudFeed?.(false);

    this.el.pause.onclick = () => c.app.pause();
    for (const [id, s] of this.slots) {
      s.btn.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        e.stopPropagation();
        c.selectWeapon(id);
        c.requestFire(id);
      });
    }
    if (touch) this._bindTouch();
    this.ui._bindSoundFeedback?.();
  }

  _bindTouch() {
    const stick = this.el.stick;
    const knob = this.el.knob;
    const st = this.stick;
    const setKnob = () => {
      knob.style.transform = `translate(${(st.x * st.r * 0.6).toFixed(1)}px, ${(st.y * st.r * 0.6).toFixed(1)}px)`;
    };
    const update = (x, y) => {
      let dx = (x - st.cx) / st.r;
      let dy = (y - st.cy) / st.r;
      const m = Math.hypot(dx, dy);
      if (m > 1) {
        dx /= m;
        dy /= m;
      }
      st.x = Math.abs(dx) < 0.08 ? 0 : dx;
      st.y = Math.abs(dy) < 0.08 ? 0 : dy;
      setKnob();
    };
    stick.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (st.id != null) return;
      st.id = e.pointerId;
      const r = stick.getBoundingClientRect();
      st.cx = r.left + r.width / 2;
      st.cy = r.top + r.height / 2;
      st.r = r.width / 2;
      try {
        stick.setPointerCapture(e.pointerId);
      } catch (err) {}
      update(e.clientX, e.clientY);
    });
    stick.addEventListener("pointermove", (e) => {
      if (e.pointerId !== st.id) return;
      update(e.clientX, e.clientY);
    });
    const end = (e) => {
      if (e.pointerId !== st.id) return;
      st.id = null;
      st.x = 0;
      st.y = 0;
      setKnob();
    };
    stick.addEventListener("pointerup", end);
    stick.addEventListener("pointercancel", end);

    const fire = this.el.fire;
    fire.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.fireHeld = true;
      // A quick tap can be released before the next sim tick: queue one shot so every tap fires.
      this.ctrl.requestFire(this.ctrl.selected);
      fire.classList.add("on");
      try {
        fire.setPointerCapture(e.pointerId);
      } catch (err) {}
    });
    const up = () => {
      this.fireHeld = false;
      fire.classList.remove("on");
    };
    fire.addEventListener("pointerup", up);
    fire.addEventListener("pointercancel", up);
    this.el.arc.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.ctrl.toggleArc();
    });
  }

  /** Drop any held stick / fire (pause, blur). */
  releaseTouch() {
    this.stick.id = null;
    this.stick.x = 0;
    this.stick.y = 0;
    this.fireHeld = false;
    if (this.el.knob) this.el.knob.style.transform = "";
    if (this.el.fire) this.el.fire.classList.remove("on");
  }

  _set(key, el, prop, val) {
    if (!el || this._keys[key] === val) return;
    this._keys[key] = val;
    if (prop === "text") el.textContent = val;
    else if (prop === "html") el.innerHTML = val;
    else el.style.setProperty(prop, val);
  }

  _sideHtml(tanks, mySeat) {
    return tanks
      .map((t) => {
        const pct = Math.max(0, Math.min(100, Math.round((t.hp / Math.max(1, t.maxHp)) * 100)));
        return `<div class="ck-live-chip ${t.alive ? "" : "dead"} ${t.seat === mySeat ? "me" : ""}" style="--tc:${t.colorHex || "#f2c46b"}">
          <span class="ck-live-chip-name">${esc(t.name)}${t.seat === mySeat ? " <em>you</em>" : ""}</span>
          <span class="ck-live-chip-bar"><i style="width:${pct}%" class="${pct <= 30 ? "low" : ""}"></i></span>
          <b class="ck-num">${t.hp}</b>
        </div>`;
      })
      .join("");
  }

  /** Per-frame refresh. `view` comes from LiveController.update. */
  update(view) {
    const { sim, me, aim, pitchDeg, selected } = view;
    if (!this.el.top || !this.ui.root.contains(this.el.top)) return;
    const mySeat = this.ctrl.mySeat;
    const mineSide = sim.tanks.filter((t) => !sim.isOpponent(me, t));
    const foes = sim.tanks.filter((t) => sim.isOpponent(me, t));
    const k = (list) => list.map((t) => `${t.seat}:${t.hp}:${t.alive ? 1 : 0}`).join("|");
    if (this._keys.mine !== k(mineSide)) {
      this._keys.mine = k(mineSide);
      this.el.mine.innerHTML = this._sideHtml(mineSide, mySeat);
    }
    if (this._keys.foes !== k(foes)) {
      this._keys.foes = k(foes);
      this.el.foes.innerHTML = this._sideHtml(foes, mySeat);
    }
    // Everything under the hull row (pause, wind, feed, alert) sits below its real height (1 or 2 rows of chips).
    // Measured only when the chips or the window size change (a forced layout every frame would cost frame time).
    const sizeKey = `${this._keys.mine}/${this._keys.foes}/${window.innerWidth}x${window.innerHeight}`;
    if (this._keys.topSize !== sizeKey) {
      this._keys.topSize = sizeKey;
      const topH = this.el.top.offsetHeight + 10;
      this.ui.root.querySelector(".ck-live")?.style.setProperty("--top-h", `${topH}px`);
    }

    // Storm clock
    const p = sim.pressureInfo();
    let clock;
    let label;
    let tone = "";
    if (sim.phase === "countdown") {
      clock = fmtClock(sim.stormAt);
      label = "Storm in";
    } else if (!p.active) {
      clock = fmtClock(sim.stormAt - sim.time);
      label = "Storm in";
      tone = p.phase === "warning" ? "warn" : "";
    } else {
      clock = `Storm ${p.stage}`;
      label = `${p.dmgPct}% hull / ${LIVE_STORM.stageSeconds} s outside`;
      tone = "storm";
    }
    this._set("clock", this.el.clock, "html", `<b>${esc(clock)}</b><small>${esc(label)}</small>`);
    if (this._keys.clockTone !== tone) {
      this._keys.clockTone = tone;
      this.el.clock.dataset.tone = tone;
    }

    // Alert line: storm position / out of the fight
    let alert = "";
    if (me && !me.alive) {
      alert = sim.tanks.some((t) => t.alive && !sim.isOpponent(me, t)) ? "Your tank is out. Your squadmate fights on." : "";
    } else if (me && p.active && p.zoneRadius != null) {
      const d = Math.hypot(me.x - p.zoneCenter[0], me.z - p.zoneCenter[1]);
      if (d > p.zoneRadius) alert = `You are out in the storm (${Math.round(d - p.zoneRadius)} m). Drive toward the middle of the canyon.`;
    } else if (me && p.phase === "warning") {
      alert = `Storm in ${Math.ceil(sim.stormAt - sim.time)} s: the calm air is near the middle of the canyon.`;
    }
    this._set("alert", this.el.alert, "text", alert);
    if (this.el.alert.hidden !== !alert) this.el.alert.hidden = !alert;

    // Wind
    const wv = sim.windVec;
    const cam = this.ctrl.app.worldView.getCameraPlanarBasis();
    // screen angle of the wind: project onto camera right / forward
    const sx = wv.wx * cam.rightX + wv.wz * cam.rightZ;
    const sy = -(wv.wx * cam.fwdX + wv.wz * cam.fwdZ);
    const ang = Math.round((Math.atan2(sy, sx) * 180) / Math.PI / 5) * 5 + 180;
    this._set("windrot", this.el.windarrow, "transform", `rotate(${ang}deg)`);
    this._set("windspd", this.el.windspd, "text", String(Math.round(Math.hypot(wv.wx, wv.wz))));

    // Weapons: reload rings + seconds
    for (const [id, s] of this.slots) {
      if (s.btn.disabled) continue;
      const left = me ? me.liveCd[id] || 0 : 0;
      const total = LIVE_COOLDOWNS[id];
      const frac = left > 0 ? Math.min(1, left / total) : 0;
      const q = Math.round(frac * 60) / 60;
      this._set(`cdv${id}`, s.btn, "--cd", String(q));
      const txt = left > 0 ? `${left.toFixed(left < 10 ? 1 : 0)}s` : "Ready";
      this._set(`cdt${id}`, s.cd, "text", txt);
      const cls = `${left > 0 ? "reloading" : "ready"}${id === selected ? " sel" : ""}`;
      if (this._keys[`cls${id}`] !== cls) {
        this._keys[`cls${id}`] = cls;
        s.btn.classList.toggle("reloading", left > 0);
        s.btn.classList.toggle("ready", left <= 0);
        s.btn.classList.toggle("sel", id === selected);
        s.btn.setAttribute("aria-pressed", id === selected ? "true" : "false");
      }
    }
    if (this.el.fire && me) {
      const left = me.liveCd[selected] || 0;
      this._set("firecd", this.el.fire, "--cd", String(Math.round(Math.min(1, left / LIVE_COOLDOWNS[selected]) * 60) / 60));
      const rel = left > 0;
      if (this._keys.fireRel !== rel) {
        this._keys.fireRel = rel;
        this.el.fire.classList.toggle("reloading", rel);
      }
    }
    if (this.el.pitch) this._set("pitch", this.el.pitch, "text", `${Math.round(pitchDeg)}°`);
    if (this.el.arclabel) this._set("arc", this.el.arclabel, "text", pitchDeg >= 45 ? "High arc" : "Low arc");

    // Reticle
    const r = this.el.reticle;
    if (aim && aim.screen && aim.screen.visible && me && me.alive && sim.phase !== "ended") {
      this._set("retx", r, "transform", `translate3d(${Math.round(aim.screen.x)}px, ${Math.round(aim.screen.y)}px, 0) translate(-50%, -50%)`);
      const st = aim.reachable ? "ok" : "far";
      if (this._keys.retState !== st) {
        this._keys.retState = st;
        r.dataset.state = st;
      }
      this._set("range", this.el.range, "text", aim.reachable ? `${Math.round(aim.dist)} m` : "Out of range");
      if (r.hidden) r.hidden = false;
    } else if (!r.hidden) {
      r.hidden = true;
    }

    // Countdown / GO
    let count = "";
    if (sim.phase === "countdown") count = String(Math.max(1, Math.ceil(sim.countdownLeft)));
    else if (sim.time < 0.8) count = "GO";
    this._set("count", this.el.count, "text", count);
  }

  showHint(onClose) {
    const touch = this.isTouchUi();
    const wrap = document.createElement("div");
    wrap.className = "ck-modal ck-live-hint";
    wrap.setAttribute("role", "dialog");
    wrap.setAttribute("aria-label", "Live battle controls");
    wrap.innerHTML = `
      <div class="ck-sheet ck-sheet--narrow ck-center">
        <span class="ck-kicker">New mode</span>
        <h2 class="ck-screen-title">Live battle</h2>
        <p class="ck-live-hint-lead">No turns: drive and fire whenever a gun is loaded. <b>Stronger shots reload slower.</b></p>
        <ul class="ck-live-hint-list">
          ${
            touch
              ? `<li><b>Left stick</b> drives</li><li><b>Drag</b> on the battlefield to aim</li><li><b>FIRE</b> shoots the selected shell; tap a shell to fire it</li><li><b>Arc</b> switches a high or low barrel</li>`
              : `<li><b>W A S D</b> drive</li><li><b>Mouse</b> aims where you point</li><li><b>Click</b> or <b>Space</b> fires · <b>1-5</b> picks a shell</li><li><b>R / F</b> raise or lower the barrel · <b>Q / E</b> turn the camera</li>`
          }
        </ul>
        <p class="ck-fine">Each shell has its own reload ring. Wind still bends every shot.</p>
        <button type="button" class="ck-btn ck-btn--primary ck-btn--lg" data-live-el="hintok">${ic("check")}<span>Got it</span></button>
      </div>`;
    this.ui.root.appendChild(wrap);
    const ok = wrap.querySelector('[data-live-el="hintok"]');
    const close = () => {
      try {
        localStorage.setItem(LIVE_HINT_KEY, "1");
      } catch (e) {}
      wrap.remove();
      window.removeEventListener("keydown", onKey, true);
      onClose();
    };
    const onKey = (e) => {
      if (e.key === "Enter" || e.key === " " || e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    window.addEventListener("keydown", onKey, true);
    ok.onclick = close;
    this.ui._bindSoundFeedback?.();
    return wrap;
  }
}
