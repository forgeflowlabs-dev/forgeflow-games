/**
 * Dungeon Forge — runtime/3d/game.js
 * The App orchestrator: owns the scene, theme ambience, mode lifecycle
 * (menu → builder ⇄ escape), the shared session (multiplayer), and the main
 * loop. Exposes window.__DF__ test hooks (FFG preview-verification rule).
 */
import * as THREE from "three";

const V = new URL(import.meta.url).search;
const [{ Assets }, { Builder }, { Escape }, { Hud }, { Menu }, { Fx }, { GameAudio }, DModel, { createAchievements }, { ACH_DEFS, DfAchTracker }, { COMMUNITY }, { Combat }] = await Promise.all([
  import("./assets.js" + V), import("./builder.js" + V), import("./escape.js" + V),
  import("./hud.js" + V), import("./menu.js" + V), import("./fx.js" + V), import("./audio.js" + V),
  import("../sim/dungeon.js" + V),
  import("./ffg_achievements.js" + V), import("./df_achievements.js" + V), import("../sim/community.js" + V), import("./combat.js" + V),
]);

export const THEME_LOOK = {
  fantasy: {
    bg: 0x0b0910, fog: 0x120e18, fogDensity: 0.016,
    ambient: 0x4a4462, ambientI: 1.0, hemi: 0x6a5878, ground: 0x2c2436, hemiI: 0.62,
    torch: 0xff9a3c, torchI: 38, accent: "#ffb347", accent2: "#7d5fff",
    portal: 0x8f6bff, buildAmbient: 1.05,
    // display grade: cool violet shadows, warm torch-lit highlights
    gradeShadow: [0.92, 0.95, 1.1], gradeHigh: [1.07, 1.0, 0.9], env: 0.1,
  },
  scifi: {
    bg: 0x040a12, fog: 0x0a1420, fogDensity: 0.015,
    ambient: 0x3a5570, ambientI: 1.02, hemi: 0x4d7a92, ground: 0x1a2632, hemiI: 0.62,
    torch: 0x37e0ff, torchI: 34, accent: "#37e0ff", accent2: "#ff3d81",
    portal: 0x22ffcc, buildAmbient: 1.05,
    gradeShadow: [0.9, 1.0, 1.1], gradeHigh: [1.0, 1.03, 1.04], env: 0.05,
  },
};

// Adaptive quality ladder (runtime only — never written to df_settings). Each
// step down trades a little sharpness/glow for frame time; the player's chosen
// Quality setting is the ceiling it can climb back to.
const AQ_STEPS = [
  { dpr: 1.5, bloom: true, grade: true },
  { dpr: 1.25, bloom: true, grade: true },
  { dpr: 1.0, bloom: true, grade: true },     // = "med" ceiling
  { dpr: 1.0, bloom: false, grade: false },   // = "low" ceiling (same as the old Low)
  { dpr: 0.85, bloom: false, grade: false },
  { dpr: 0.75, bloom: false, grade: false },
];
const AQ_CEIL = { high: 0, med: 2, low: 3 };

export class Game {
  constructor(env) {
    Object.assign(this, env); // THREE, renderer, scene, camera, composer, bloom, container, content, V
    this.assets = new Assets();
    this.mode = null;           // "menu" | "build" | "escape"
    this.session = null;        // forgenet Session (null offline)
    this.clock = new THREE.Clock();
    this.world = new THREE.Group();
    this.scene.add(this.world);
    this._audit = [];
  }

  audit(msg) { this._audit.push(msg); if (this._audit.length > 200) this._audit.shift(); }

  async init() {
    // industry-standard settings, persisted per browser
    this.settings = Object.assign({
      music: 0.7, sfx: 0.8, sens: 1.0, invertY: false, quality: "high", fps: false,
      // added 2026-12-07 (new keys only — old saves load with these defaults)
      autoQ: true, shake: true, flashes: true, grain: true,
      hitstop: true, motes: true,      // added 1.16.0 (Combat/VFX)
      master: 1, aim: "mouse",         // added 2026-12-08: master volume; Aim = "mouse" (hero faces the cursor) | "move" (faces the camera, the old way)
    }, safeParse(localStorage.getItem("df_settings")));
    if (!["high", "med", "low"].includes(this.settings.quality)) this.settings.quality = "high";
    this._aq = { step: 0, acc: 0, n: 0, t: 0, peak: 0, lastChange: 0, ups: 0, toasted: false };

    // achievements (shared FFG module → portal XP when signed in; local otherwise)
    try {
      this.ach = createAchievements({ game: "dungeon-forge", defs: ACH_DEFS });
      this.achT = new DfAchTracker(this, this.ach, ["sample:fantasy", "sample:scifi", ...COMMUNITY.map((c) => "community:" + c.key)]);
    } catch (e) { console.warn("[DF] achievements unavailable", e); this.ach = null; this.achT = null; }
    this.hud = new Hud(this);
    this.audio = new GameAudio(this);
    this.fx = new Fx(this);
    this.menu = new Menu(this);
    this.builder = new Builder(this);
    this.escape = new Escape(this);
    // Combat director: sits on the sim's event stream (impact sync, hit-stop, shake, VFX).
    // Wrapping the instance method keeps escape.js untouched and routes net + local events alike.
    this.combat = new Combat(this);
    const esc = this.escape, origHandle = esc._handleEvents.bind(esc);
    this.combat.dispatch = origHandle;
    esc._handleEvents = (evs, fromNet) => this.combat.intake(evs, fromNet);
    this.applySettings();

    // lights rig (theme-tinted in applyTheme)
    this.ambient = new THREE.AmbientLight(0xffffff, 0.6);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x222222, 0.4);
    this.keyLight = new THREE.DirectionalLight(0xffffff, 0.55);
    this.keyLight.position.set(30, 60, 20);
    this.scene.add(this.ambient, this.hemi, this.keyLight);
    this.applyTheme("fantasy", "menu");

    // test hooks
    window.__DF__ = {
      game: this, THREE,
      model: DModel,
      get builder() { return this._b || null; },
      get escape() { return this._e || null; },
      audit: () => this._audit,
    };
    window.__THREE__ = THREE;
    this.audit("init");
  }

  applyTheme(theme, mode) {
    const L = THEME_LOOK[theme] || THEME_LOOK.fantasy;
    this.look = L;
    this.theme = theme;
    this.scene.background = new THREE.Color(L.bg);
    const build = mode === "build";
    this.scene.fog = build ? null : new THREE.FogExp2(L.fog, L.fogDensity);
    this.ambient.color.set(L.ambient); this.ambient.intensity = build ? L.buildAmbient : L.ambientI;
    this.hemi.color.set(L.hemi); this.hemi.groundColor.set(L.ground); this.hemi.intensity = build ? 0.75 : L.hemiI;
    this.keyLight.intensity = build ? 0.85 : 0.18;
    if (this.bloom) this.bloom.strength = build ? 0.35 : 0.85;
    // image-based fill: enough to give metal/gloss real shape, low enough in a
    // run that torch pools still carry the mood
    // (actors carry their own, stronger env reflections — see Game.lightActor)
    this.scene.environmentIntensity = build ? 0.3 : mode === "menu" ? 0.3 : L.env;
    if (this.grade) {
      const u = this.grade.uniforms;
      u.uShadow.value.set(...L.gradeShadow); u.uHigh.value.set(...L.gradeHigh);
      u.uVignette.value = build ? 0.18 : 0.38;            // keep the build grid readable to the edges
    }
    document.documentElement.style.setProperty("--df-accent", L.accent);
    document.documentElement.style.setProperty("--df-accent2", L.accent2);
  }

  applySettings() {
    const s = this.settings;
    localStorage.setItem("df_settings", JSON.stringify(s));
    this.audio.setVolumes(s.music, s.sfx, s.master);
    if (!s.autoQ) this._aq.step = 0;
    this._applyQuality();
    if (this.grade) this.grade.uniforms.uGrain.value = s.grain ? 0.035 : 0;
    // fps counter
    if (s.fps && !this._fpsEl) {
      this._fpsEl = document.createElement("div");
      this._fpsEl.className = "df-fps";
      this._fpsEl.textContent = "-- fps";
      this.container.appendChild(this._fpsEl);
    } else if (!s.fps && this._fpsEl) { this._fpsEl.remove(); this._fpsEl = null; }
  }

  /** Characters and monsters get image-based reflections at full strength (the
   *  Meshy party is metalness 0.4 / roughness 0.27 and read as black silhouettes
   *  with no environment), while the world itself keeps only a faint fill so the
   *  torch-lit mood survives (a strong scene-wide env washed the metallic sci-fi
   *  kit out to near-white). Materials are shared per template, so this is cheap. */
  lightActor(obj, intensity = 0.9) {
    const env = this.scene.environment;
    if (!env) return;
    obj.traverse((m) => {
      if (!m.isMesh || !m.material) return;
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        if (!mat.isMeshStandardMaterial || mat.envMap) continue;
        mat.envMap = env; mat.envMapIntensity = intensity; mat.needsUpdate = true;
      }
    });
  }

  /** Quality setting (ceiling) + adaptive step → pixel ratio, bloom, grade. */
  _applyQuality() {
    const s = this.settings;
    const ceil = AQ_CEIL[s.quality] ?? 0;
    const st = AQ_STEPS[Math.max(ceil, Math.min(AQ_STEPS.length - 1, this._aq.step))];
    const dev = window.devicePixelRatio || 1;
    // phones: their DPR is 2-3, and the ladder caps it — 1.5 at most even on "high"
    this.renderer.setPixelRatio(Math.min(dev, st.dpr));
    if (this.composer && this.composer.setPixelRatio) this.composer.setPixelRatio(this.renderer.getPixelRatio());
    if (this.fx) this.fx.dens = this._aq.step >= 4 ? 0.4 : this._aq.step >= 2 || s.quality !== "high" || this._touchOn ? 0.65 : 1;   // particle density follows quality
    if (this.bloom) this.bloom.enabled = st.bloom && s.quality !== "low";
    if (this.grade) this.grade.enabled = st.grade && s.quality !== "low";
  }

  /** Adaptive quality: sample real frame times while playing/building; if the
   *  average holds under ~40 fps for 3 s, step the ladder down (one toast, once).
   *  Steps back up only when frames sit near the best rate seen (so a 50/60 Hz
   *  cap is never mistaken for slowness), at most twice per session. */
  _adaptQuality(rawDt) {
    const aq = this._aq, s = this.settings;
    const busy = (this.mode === "escape" && !(this.escape && this.escape.ready)) || performance.now() < (aq.graceUntil || 0);
    if (!s.autoQ || document.hidden || busy || (this.mode !== "escape" && this.mode !== "build")) { aq.acc = aq.n = aq.t = 0; return; }
    if (rawDt > 0.25 || rawDt <= 0) return;                 // tab switch / hitch — not a real frame
    aq.acc += rawDt; aq.n++; aq.t += rawDt;
    if (aq.t < 3) return;
    const fps = aq.n / aq.acc;
    aq.acc = aq.n = aq.t = 0;
    aq.peak = Math.max(aq.peak, fps);
    const now = performance.now() / 1000;
    const ceil = AQ_CEIL[s.quality] ?? 0;
    if (fps < 40 && aq.step < AQ_STEPS.length - 1 && now - aq.lastChange > 4) {
      aq.step = Math.max(aq.step, ceil) + 1; aq.lastChange = now;
      this._applyQuality();
      this.audit(`autoQ down → ${aq.step} (${fps.toFixed(0)} fps)`);
      if (!aq.toasted && this.hud) { aq.toasted = true; this.hud.toast("Graphics lowered a little for smoother play (Settings → Auto quality)"); }
    } else if (aq.step > ceil && aq.ups < 2 && fps > Math.max(55, aq.peak * 0.95) && now - aq.lastChange > 20) {
      aq.step--; aq.ups++; aq.lastChange = now;
      this._applyQuality();
      this.audit(`autoQ up → ${aq.step} (${fps.toFixed(0)} fps)`);
    }
  }

  /** Shared settings modal — reachable from menu, builder and the pause overlay. */
  showSettings(onClose) {
    const s = this.settings;
    const row = (label, inner) => `<div class="df-setrow"><span>${label}</span>${inner}</div>`;
    // toggles are keyboard/gamepad-reachable switches (tab + Enter/Space), not bare divs
    const tog = (key, a, label) => row(label, `<div class="df-toggle ${s[key] ? "on" : ""}" data-a="${a}" data-k="${key}" role="switch" tabindex="0" aria-checked="${!!s[key]}" aria-label="${label}"></div>`);
    this.hud.modal(`<h3>⚙ Settings</h3>
      <div class="df-sethead">Audio</div>
      ${row("Master volume", `<input type="range" min="0" max="100" value="${Math.round((s.master == null ? 1 : s.master) * 100)}" data-a="master" aria-label="Master volume">`)}
      ${row("Music volume", `<input type="range" min="0" max="100" value="${Math.round(s.music * 100)}" data-a="music" aria-label="Music volume">`)}
      ${row("SFX volume", `<input type="range" min="0" max="100" value="${Math.round(s.sfx * 100)}" data-a="sfx" aria-label="Sound effects volume">`)}
      <div class="df-sethead">Controls</div>
      ${row("Aim", `<select class="df-diff" data-a="aim" aria-label="Aim mode">
        <option value="mouse" ${s.aim !== "move" ? "selected" : ""}>Mouse (hero faces the cursor)</option>
        <option value="move" ${s.aim === "move" ? "selected" : ""}>Movement (faces the camera)</option></select>`)}
      ${row("Mouse sensitivity", `<input type="range" min="30" max="220" value="${Math.round(s.sens * 100)}" data-a="sens" aria-label="Mouse sensitivity">`)}
      ${tog("invertY", "invy", "Invert Y")}
      <div class="df-sethead">Graphics</div>
      ${row("Quality", `<select class="df-diff" data-a="qual" aria-label="Quality">
        <option value="high" ${s.quality === "high" ? "selected" : ""}>High</option>
        <option value="med" ${s.quality === "med" ? "selected" : ""}>Medium</option>
        <option value="low" ${s.quality === "low" ? "selected" : ""}>Low (no glow)</option></select>`)}
      ${tog("autoQ", "autoq", "Auto quality (keeps it smooth)")}
      ${tog("fps", "fpsc", "FPS counter")}
      <div class="df-sethead">Comfort</div>
      ${tog("shake", "shake", "Screen shake")}
      ${tog("flashes", "flash", "Hit flashes")}
      ${tog("hitstop", "hitstop", "Hit-stop (brief freeze on a connecting hit)")}
      ${tog("motes", "motes", "Floating dust")}
      ${tog("grain", "grain", "Film grain")}
      <div class="df-selrow" style="margin-top:14px"><button data-a="done" class="df-btn accent" style="flex:1">Done</button></div>`,
      (m) => {
        m.querySelector('[data-a="master"]').oninput = (e) => { s.master = e.target.value / 100; this.applySettings(); };
        m.querySelector('[data-a="aim"]').onchange = (e) => { s.aim = e.target.value; this.applySettings(); };
        m.querySelector('[data-a="music"]').oninput = (e) => { s.music = e.target.value / 100; this.applySettings(); };
        m.querySelector('[data-a="sfx"]').oninput = (e) => { s.sfx = e.target.value / 100; this.applySettings(); this.audio.sfx("ui"); };
        m.querySelector('[data-a="sens"]').oninput = (e) => { s.sens = e.target.value / 100; this.applySettings(); };
        m.querySelector('[data-a="qual"]').onchange = (e) => { s.quality = e.target.value; this._aq.step = 0; this._aq.ups = 0; this.applySettings(); };
        m.querySelectorAll(".df-toggle[data-k]").forEach((t) => {
          const flip = () => {
            const k = t.dataset.k; s[k] = !s[k];
            t.classList.toggle("on", s[k]); t.setAttribute("aria-checked", String(s[k]));
            this.applySettings(); this.audio.sfx("ui");
          };
          t.onclick = flip;
          t.onkeydown = (e) => { if (e.code === "Enter" || e.code === "Space") { e.preventDefault(); flip(); } };
        });
        m.querySelector('[data-a="done"]').onclick = () => { this.hud.closeModal(); if (onClose) onClose(); };
      }, { onDismiss: onClose || null });   // Esc / ✕ from the pause menu returns to it, like Done
  }

  clearWorld() {
    while (this.world.children.length) this.world.remove(this.world.children[0]);
    this.fx.reset();
    if (this.combat) this.combat.reset();
  }

  /** Phone/tablet pad (the shared game_controls.js overlay) per mode. That file
   *  gives this slug one fixed builder pad (USE/ROT/FLOOR) everywhere, so on the
   *  main menu it covered the class picker and in a run there was no attack
   *  button. The pad lives at z-index 2^31 above every dialog, so it is also
   *  hidden while a modal is open (shop, pause, results). Only acts once the pad
   *  has really mounted — a mouse-only desktop never gets one. */
  syncTouch() {
    try {
      const T = window.FFG_TOUCH;
      if (!T || !T.config) return;
      if (T.isActive()) this._touchOn = true;
      if (!this._touchOn) return;
      if (!this._touchBuild) this._touchBuild = { buttons: (T.config.buttons || []).slice(), stick: T.config.stick, look: T.config.look };
      const B = (label, key) => ({ label, key, side: "right" });
      const want = (this.hud && this.hud.modalOpen) || (this.mode !== "build" && this.mode !== "escape") ? "none" : this.mode;
      if (want === this._touchProfile && (want === "none" || T.isActive())) return;
      this._touchProfile = want;
      document.documentElement.classList.toggle("df-pad", this.mode === "build" || this.mode === "escape");   // hud.js moves vitals/hotbar clear of the pad
      T.hide();                                          // also releases every held key/button
      if (want === "none") return;
      // builder: tap already places and drag paints; the floor stack is on screen.
      // What a phone lacks is rotate and delete (R / Del keys).
      if (want === "build") Object.assign(T.config, this._touchBuild, { buttons: [B("ROT", "KeyR"), B("DEL", "Delete")] });
      else Object.assign(T.config, {
        stick: "wasd", look: false,                      // one-finger drag on the view turns the camera (escape.js)
        buttons: [B("ATK", "Mouse0"), B("SPEC", "KeyF"), B("USE", "KeyE"), B("JUMP", "Space")],   // pause = ⏸ in the HUD top bar
      });
      T.show();
    } catch (e) { /* the pad is an extra — never break the game */ }
  }

  /** Switch top-level mode. payload varies per mode. */
  async setMode(mode, payload) {
    this.audit("setMode:" + mode);
    const prev = this.mode;
    if (prev === "build") this.builder.exit();
    if (prev === "escape") this.escape.exit();
    if (prev === "menu") this.menu.hide();
    this.clearWorld();
    this.mode = mode;
    this.syncTouch();
    this._aq.graceUntil = performance.now() + 5000;   // let shaders compile + assets settle before judging fps
    if (mode === "menu") { this.applyTheme(this.theme || "fantasy", "menu"); this.menu.show(payload); this.audio.music("menu"); }
    if (mode === "build") {
      this.applyTheme(payload.dungeon.theme, "build");
      await this.builder.enter(payload.dungeon, payload);
      window.__DF__._b = this.builder;
      this.audio.music("build");
    }
    if (mode === "escape") {
      this.applyTheme(payload.dungeon.theme, "escape");
      await this.escape.enter(payload.dungeon, payload);
      window.__DF__._e = this.escape;
      this.audio.music(payload.dungeon.theme, payload.dungeon);
    }
  }

  start() {
    let fpsAcc = 0, fpsN = 0, fpsT = 0;
    // touch laptops/tablets: game_controls.js mounts its pad on the FIRST touch
    // (its capture listener was added before this one, so it has run by now)
    window.addEventListener("touchstart", () => { if (!this._touchOn) this.syncTouch(); }, true);
    this.syncTouch();
    // F3 = debug toggle: forces the fps counter on + a debug readout line
    // (works regardless of the settings toggle — owner: "F3 debug doesn't work").
    // F3 = a proper top-left dev DEBUG panel (multi-line: perf + player + world),
    // separate from the plain settings FPS counter (bottom-right).
    window.addEventListener("keydown", (e) => {
      if (e.code !== "F3") return;
      e.preventDefault();
      this._debug = !this._debug;
      if (this._debug && !this._dbgEl) {
        this._dbgEl = document.createElement("div");
        this._dbgEl.className = "df-dbg";
        this._dbgEl.textContent = "F3 DEBUG …";
        this.container.appendChild(this._dbgEl);
      } else if (!this._debug && this._dbgEl) { this._dbgEl.remove(); this._dbgEl = null; }
    });
    let dbgLo = 999;
    // composer passes each call render(): with autoReset the debug panel only ever
    // saw the LAST pass (1 draw). Reset once per frame so draws/tris are the frame's.
    this.renderer.info.autoReset = false;
    const loop = () => {
      requestAnimationFrame(loop);
      const rawDt = this.clock.getDelta();
      const dt = Math.min(0.1, rawDt);
      this._adaptQuality(rawDt);
      if (this.grade) this.grade.uniforms.uTime.value = (this.grade.uniforms.uTime.value + dt) % 1000;
      if (this._dbgEl) { const inst = dt > 0 ? 1 / dt : 0; if (inst < dbgLo) dbgLo = inst; }
      if (this._fpsEl || this._dbgEl) {
        fpsAcc += dt; fpsN++;
        if ((fpsT += dt) > 0.5) {
          const fps = Math.round(fpsN / fpsAcc);
          if (this._fpsEl) this._fpsEl.textContent = fps + " fps";
          if (this._dbgEl) {
            const inf = this.renderer.info.render, mem = this.renderer.info.memory;
            const dpr = this.renderer.getPixelRatio().toFixed(2);
            const p = this.mode === "escape" && this.escape && this.escape.run ? this.escape.me() : null;
            let s = `FPS ${fps}  (low ${Math.round(dbgLo)})   mode ${this.mode}\n`;
            s += `draws ${inf.calls}  tris ${(inf.triangles / 1000).toFixed(1)}k\n`;
            s += `geo ${mem.geometries}  tex ${mem.textures}  dpr ${dpr}  q ${this.settings.quality}  auto-step ${this._aq.step}`;
            if (p) {
              const foes = this.escape.run.enemies.filter((x) => x.alive);
              const aggro = foes.filter((x) => x.state === "chase").length;
              s += `\npos (${p.x.toFixed(1)}, ${p.z.toFixed(1)}) F${p.f + 1}  yaw ${p.yaw.toFixed(2)}\n`;
              s += `hp ${Math.round(p.hp)}/${p.maxHp}  lvl ${p.level}  mana ${Math.round(p.mana || 0)}\n`;
              s += `foes ${foes.length} (chasing ${aggro})  t ${this.escape.run.time.toFixed(1)}s`;
            }
            this._dbgEl.textContent = s;
          }
          fpsAcc = 0; fpsN = 0; fpsT = 0; dbgLo = 999;
        }
      }
      try {
        // hit-stop slows ONLY this client's frame clock (solo); the sim itself is untouched
        const ts = this.combat ? this.combat.timeScale() : 1, sdt = dt * ts;
        if (this.mode === "escape") this.escape.update(sdt);
        else if (this.mode === "build") this.builder.update(dt);
        else if (this.menu) this.menu.update(dt);
        this.fx.update(sdt);
        if (this.audio) this.audio.update(dt);
        if (this.combat) this.combat.update(rawDt > 0.25 ? 0.016 : rawDt);
        if (this.session) this.session.frame(dt);
      } catch (e) { console.error("[DF] update", e); this.audit("ERR:" + e.message); }
      this.renderer.info.reset();
      this.composer.render();
    };
    loop();
    this.setMode("menu");
  }
}

function safeParse(s) { try { return JSON.parse(s) || {}; } catch (e) { return {}; } }
