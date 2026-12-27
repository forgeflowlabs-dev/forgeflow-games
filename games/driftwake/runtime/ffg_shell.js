/**
 * FFG runtime — ffg_shell.js
 * The STANDARD game shell every FFG game gets for free: title/start menu,
 * difficulty select, How-to-Play (tutorial), Settings (music/SFX volume),
 * pause (Esc) + Resume/Restart, win/lose end screen, and looping background
 * music. Engine-agnostic — it's DOM overlaid on the canvas, so 2D (Phaser) and
 * 3D (three.js) games use the exact same shell.
 *
 * A genre wires it with lifecycle hooks; it owns NONE of the gameplay:
 *   const shell = new FFG.Shell({
 *     parent, title, tagline, music, menuImage,
 *     difficulties: ["easy","normal","hard"], defaultDifficulty: "normal",
 *     howTo: [{h:"Goal", p:"Sink the enemy fleet."}, ...],   // tutorial content
 *     onPlay: (difficulty) => { ...start gameplay... },
 *     onPause: () => { ...freeze... }, onResume: () => { ...unfreeze... },
 *   });
 *   shell.start();                 // shows the menu
 *   ...later, when the match ends:
 *   shell.end(true, "Enemy fleet destroyed · 12 turns");
 *
 * Audio: the shell owns the music element and publishes the SFX volume on
 * window.FFG.sfxVolume so engines (kernel.playSound) scale effects to the
 * player's Settings without any per-genre wiring.
 *
 * Loaded as a classic <script> (2D) or side-effect import (3D); sets FFG.Shell.
 */
(function (root) {
  "use strict";
  var FFG = root.FFG = root.FFG || {};
  var LS = "ffg_settings";

  function el(tag, css, html) {
    var e = root.document.createElement(tag);
    if (css) e.style.cssText = css;
    if (html != null) e.innerHTML = html;
    return e;
  }
  function loadSettings() {
    try { return JSON.parse(root.localStorage.getItem(LS)) || {}; } catch (e) { return {}; }
  }
  function saveSettings(s) { try { root.localStorage.setItem(LS, JSON.stringify(s)); } catch (e) {} }

  function Shell(opts) {
    this.o = opts || {};
    this.parent = this.o.parent || root.document.body;
    this.phase = "menu"; // menu | playing | paused | ended
    this.difficulty = this.o.defaultDifficulty || (this.o.difficulties && this.o.difficulties[0]) || "normal";
    this._music = null;
    var s = loadSettings();
    this.musicVolume = s.music != null ? s.music : (this.o.musicVolume != null ? this.o.musicVolume : 0.3);
    this.sfxVolume = s.sfx != null ? s.sfx : 1.0;
    // low | med | high (kernel reads it at boot), unless the genre supplies its
    // own rungs. DRIFTWAKE has FOUR measured presets — performance / balanced /
    // high / ultra — and folding them into three would mean either hiding one or
    // highlighting a button that does not name the preset actually running.
    // Both options additive; omit them and this is the stock three-rung control.
    this.quality = s.quality || this.o.defaultQuality || "med";
    FFG.sfxVolume = this.sfxVolume; // engines read this to scale SFX
    this._build();
    var self = this;
    root.addEventListener("keydown", function (e) {
      if (e.key === "Escape") { e.preventDefault(); if (self._sub) self._back(); else self.togglePause(); }
    });
    // Hooks for the page-level control bar (game_controls.js: Fullscreen / Mute /
    // Pause). Lets the shared bar drive FFG pause + audio the way the other games' do.
    try {
      FFG.shell = self;
      root.__PAUSE__ = {
        toggle: function () { self.togglePause(); },
        pause: function () { if (self.phase === "playing") self.pause(); },
        resume: function () { if (self.phase === "paused") self.resume(); },
      };
      root.addEventListener("mutechange", function (e) {
        var m = !!(e.detail && e.detail.muted);
        FFG.sfxVolume = m ? 0 : self.sfxVolume;       // kernel.playSound scales by this
        if (self._music) { try { self._music.muted = m; } catch (x) {} }
      });
    } catch (e) {}
  }

  Shell.prototype._build = function () {
    if (root.getComputedStyle(this.parent).position === "static") this.parent.style.position = "relative";
    // Cinematic vignette: dark at edges, clear in the centre, so the live game
    // scene (the orbiting 3D ocean / 2D board) reads as the menu backdrop.
    var bg = this.o.menuImage
      ? "background:linear-gradient(rgba(6,14,26,.55),rgba(6,14,26,.78)),url('" + this.o.menuImage + "') center/cover no-repeat;"
      : "background:radial-gradient(ellipse at center,rgba(6,14,26,0.32) 0%,rgba(5,11,20,0.82) 100%);";
    // TITLE PLATE (opt-in via menuOpaque): the menu screen covers the canvas
    // completely, so the world is never on screen before the player has asked
    // for it. Pause/end keep the translucent backdrop so the frozen scene
    // still reads behind them.
    this._bgOther = bg.replace(/^background:/, "");
    this._bgMenu = this.o.menuImage && this.o.menuOpaque
      ? "radial-gradient(ellipse 58% 62% at 50% 54%,rgba(4,9,17,.66) 0%,rgba(4,9,17,.20) 72%,rgba(4,9,17,0) 100%)," +
        "linear-gradient(rgba(4,9,17,.10) 0%,rgba(4,9,17,.20) 55%,rgba(4,9,17,.52) 100%)," +
        "url('" + this.o.menuImage + "') center/cover no-repeat, #05090f"
      : this._bgOther;
    this.ov = el("div",
      "position:absolute;inset:0;display:none;align-items:center;justify-content:center;" +
      "flex-direction:column;gap:14px;z-index:60;" + bg +
      "color:#eaf3ff;font-family:'Segoe UI',system-ui,monospace;text-align:center");
    // `ffg-shell-overlay` is the standard tag, so a restarting scene can clean up
    // orphans. The extra `overlay` token is DRIFTWAKE-local and load-bearing for
    // the comparison harness: `_harness/shoot.py`'s `__sfChrome()` hides
    // `#boot, #hint, #overlay, .overlay, #perf` before every shot, and without a
    // matching selector this menu would sit on top of all fourteen battery
    // frames. Same reason the control bar in `game_controls.js` carries it.
    this.ov.className = "ffg-shell-overlay overlay";
    this.parent.appendChild(this.ov);
  };

  Shell.prototype._btn = function (label, onClick, primary) {
    var b = el("button", "font:bold 15px 'Segoe UI',system-ui,monospace;padding:11px 26px;cursor:pointer;" +
      "min-width:200px;letter-spacing:1px;border-radius:7px;transition:transform .08s,box-shadow .12s;" +
      (primary
        ? (this.o.accent
            ? "color:" + this.o.accent.ink + ";background:linear-gradient(" + this.o.accent.hi + "," +
              this.o.accent.lo + ");border:1px solid " + this.o.accent.edge +
              ";box-shadow:0 4px 20px " + this.o.accent.glow
            : "color:#062018;background:linear-gradient(#9dffb6,#4fe084);border:1px solid #7CFC9A;box-shadow:0 4px 18px rgba(80,224,132,.35)")
        : "color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c"), label);
    b.onmouseenter = function () { b.style.transform = "translateY(-1px)"; };
    b.onmouseleave = function () { b.style.transform = "none"; };
    b.onclick = onClick;
    return b;
  };
  Shell.prototype._smallBtn = function (label, onClick) {
    var b = this._btn(label, onClick, false);
    b.style.minWidth = "150px"; b.style.padding = "9px 18px"; b.style.fontSize = "13px";
    return b;
  };

  Shell.prototype._show = function () { this.ov.style.display = "flex"; };
  Shell.prototype.hide = function () { this.ov.style.display = "none"; this.ov.innerHTML = ""; };

  Shell.prototype.start = function () { this.menu(); };

  Shell.prototype.menu = function () {
    this.phase = "menu"; this.ov.dataset.ended = ""; this.ov.innerHTML = "";
    var self = this;
    if (this._bgMenu) this.ov.style.background = this._bgMenu;
    this.ov.appendChild(el("div", "text-align:center", '<div style="font-size:clamp(46px,8vw,88px);font-weight:900;letter-spacing:10px;' +
      "font-family:Georgia,'Times New Roman',serif;" +
      'background:linear-gradient(180deg,#fff0c8 0%,#f0c065 55%,#c98a32 100%);-webkit-background-clip:text;background-clip:text;color:transparent;' +
      'text-shadow:0 4px 26px rgba(0,0,0,.65),0 0 46px rgba(224,162,60,.28);padding:0 8px">' +
      (this.o.title || "FFG GAME").toUpperCase() + '</div>' +
      (this.o.tagline ? '<div style="font-size:16px;opacity:.88;margin-top:10px;letter-spacing:2px;color:#dfe8f4;text-shadow:0 2px 10px #000">' + this.o.tagline + '</div>' : "")));
    // CONTINUE first when a run is saved (it is the button a returning
    // player wants under the cursor); PLAY starts a NEW run beneath it.
    this.ov.appendChild(el("div", "height:8px"));
    var canCont = false;
    try { canCont = !!(this.o.canContinue && this.o.canContinue()); } catch (e) {}
    if (canCont) {
      this.ov.appendChild(this._btn("↺  CONTINUE", function () {
        self.hide(); self.phase = "playing"; self._playMusic();
        if (self.o.onContinue) self.o.onContinue(self.difficulty);
      }, true));
      this.ov.appendChild(el("div", "height:8px"));
      if (this.o.continueNote) {
        this.ov.appendChild(el("div",
          "font-size:12px;opacity:.75;letter-spacing:1px;margin:-4px 0 6px;color:#cfe0f2",
          this.o.continueNote()));
      }
    }
    this.ov.appendChild(this._btn(canCont ? "▶  NEW RUN" : "▶  PLAY", function () {
      if (canCont && !self._newConfirmed) {
        // A saved run exists: make the overwrite deliberate.
        self._newConfirmed = true;
        var warn = el("div", "font-size:12px;letter-spacing:1px;margin-top:8px;color:#ffc9a8",
          "This replaces your saved run — press again to confirm");
        self.ov.appendChild(warn);
        return;
      }
      self._newConfirmed = false;
      self.hide(); self.phase = "playing"; self._playMusic();
      if (self.o.onPlay) self.o.onPlay(self.difficulty);
    }, !canCont));
    var diffs = this.o.difficulties || [];
    if (diffs.length) {
      this.ov.appendChild(el("div", "font-size:12px;opacity:.7;margin-top:14px;letter-spacing:2px", "DIFFICULTY"));
      var row = el("div", "display:flex;gap:8px;margin-top:2px");
      diffs.forEach(function (d) {
        var b = self._btn(d.toUpperCase(), function () { self.difficulty = d; mark(); }, false);
        b.dataset.diff = d; b.style.minWidth = "104px"; b.style.padding = "9px 16px"; row.appendChild(b);
      });
      function mark() { Array.prototype.forEach.call(row.children, function (b) { b.style.outline = b.dataset.diff === self.difficulty ? "2px solid #7CFC9A" : "none"; }); }
      this.ov.appendChild(row); mark();
    }
    var sub = el("div", "display:flex;gap:8px;margin-top:14px");
    if (this.o.howTo) sub.appendChild(this._smallBtn("HOW TO PLAY", function () { self.tutorial(); }));
    sub.appendChild(this._smallBtn("SETTINGS", function () { self.settings(); }));
    this.ov.appendChild(sub);
    this._show();
    // pause-menu RESTART left a flag: consume it and drop straight into a run
    var rst = null;
    try { rst = root.sessionStorage.getItem("ffg_restart"); root.sessionStorage.removeItem("ffg_restart"); } catch (e) {}
    if (rst) {
      if (diffs.indexOf(rst) >= 0) this.difficulty = rst;
      self.hide(); self.phase = "playing"; self._playMusic();
      if (self.o.onPlay) self.o.onPlay(self.difficulty);
    }
  };

  // How-to-Play / tutorial panel — content supplied by the genre via opts.howTo
  // (array of {h, p} sections, or a raw HTML string). No more rules jammed into
  // a HUD corner; the player opens this deliberately.
  // SETTINGS and HOW TO PLAY open from the title AND from pause: BACK (and Esc)
  // return to whichever it was, never to the title of a run in progress.
  Shell.prototype._back = function () {
    this._sub = false;
    if (this.phase === "paused") this._pauseView(); else this.menu();
  };

  Shell.prototype.tutorial = function () {
    var self = this; this.ov.innerHTML = ""; this._sub = true;
    this.ov.appendChild(el("div", "font-size:34px;font-weight:800;letter-spacing:3px;margin-bottom:4px", "HOW TO PLAY"));
    var body;
    if (typeof this.o.howTo === "string") {
      body = el("div", "max-width:560px;max-height:58vh;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#4d7894 transparent;font-size:14px;line-height:1.7;opacity:.92;text-align:left", this.o.howTo);
    } else {
      var html = (this.o.howTo || []).map(function (s) {
        return '<div style="margin:10px 0"><div style="color:#7CFC9A;font-weight:700;font-size:14px;letter-spacing:1px">' +
          (s.h || "") + '</div><div style="font-size:14px;line-height:1.6;opacity:.9">' + (s.p || "") + '</div></div>';
      }).join("");
      body = el("div", "max-width:min(640px,88vw);max-height:58vh;overflow-y:auto;scrollbar-width:thin;scrollbar-color:#4d7894 transparent;text-align:left;background:rgba(8,18,32,.6);padding:18px 22px;border-radius:10px;border:1px solid #244", html);
    }
    var help = FFG.controlsHelp ? FFG.controlsHelp() : "";
    if (help) {
      var mine = el("div", "margin:0 0 10px;font-size:14px;line-height:1.6;color:#7CFC9A", help);
      body.insertBefore(mine, body.firstChild);
    }
    this.ov.appendChild(body);
    this.ov.appendChild(this._btn("← BACK", function () { self._back(); }, false));
    this._show();
  };

  Shell.prototype.settings = function (page) {
    var self = this; this.ov.innerHTML = ""; this._sub = true;
    page = page || "sound";
    this.ov.appendChild(el("div", "font-size:34px;font-weight:800;letter-spacing:3px;margin-bottom:6px", "SETTINGS"));
    // COMFORT and CONTROLS pages (src/ui/accessPanel.js), when the game has them.
    if (FFG.accessPanel) {
      var tabs = el("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
      tabs.className = "ac-tabs";
      [["sound", "SOUND & PICTURE"], ["comfort", "COMFORT"], ["controls", "CONTROLS"]].forEach(function (t) {
        var b = self._smallBtn(t[1], function () { self.settings(t[0]); });
        b.dataset.page = t[0];
        if (t[0] === page) b.style.outline = "2px solid #7CFC9A";
        tabs.appendChild(b);
      });
      this.ov.appendChild(tabs);
    }
    var panel = el("div", "background:rgba(8,18,32,.6);padding:14px 22px;border-radius:10px;border:1px solid #244;text-align:left");
    panel.className = "ac-panel";
    function slider(label, value, onInput) {
      var wrap = el("div", "margin:14px 0");
      var lab = el("div", "display:flex;justify-content:space-between;font-size:13px;letter-spacing:1px;opacity:.9");
      var pct = el("span", "", Math.round(value * 100) + "%");
      lab.appendChild(el("span", "", label)); lab.appendChild(pct);
      wrap.appendChild(lab);
      var s = el("input"); s.type = "range"; s.min = "0"; s.max = "100"; s.value = String(Math.round(value * 100));
      s.style.cssText = "width:100%;accent-color:#7CFC9A;margin-top:8px";
      s.oninput = function () { var v = (+s.value) / 100; pct.textContent = s.value + "%"; onInput(v); };
      wrap.appendChild(s);
      return wrap;
    }
    if (page !== "sound") {
      FFG.accessPanel(page, panel);
      this.ov.appendChild(panel);
      this.ov.appendChild(this._btn("← BACK", function () { self._back(); }, false));
      this._show();
      return;
    }
    if (FFG.accessPanel) {
      panel.appendChild(slider("EVERYTHING", FFG.master != null ? FFG.master : 1, function (v) {
        if (typeof self.o.onMasterVolume === "function") self.o.onMasterVolume(v);
        else if (FFG.setMaster) FFG.setMaster(v);
      }));
    }
    panel.appendChild(slider("MUSIC", this.musicVolume, function (v) {
      self.musicVolume = v; if (self._music) self._music.volume = v;
      // games with PROCEDURAL music (no _music element) hook in here — without
      // this the MUSIC slider was a silent no-op for them
      if (self.o && typeof self.o.onMusicVolume === "function") self.o.onMusicVolume(v);
      self._persist();
    }));
    panel.appendChild(slider("SOUND FX", this.sfxVolume, function (v) {
      self.sfxVolume = v; FFG.sfxVolume = v; self._persist();
    }));
    // QUALITY preset (industry standard for the 3D games): LOW = 1.0 DPR + no
    // shadows, MED = 1.5 + shadows, HIGH = 2.0 + shadows. Applies live when the
    // kernel exposes FFG.applyQuality; always persisted for the next boot.
    (function () {
      var qwrap = el("div", "margin-top:16px;text-align:left");
      qwrap.appendChild(el("div", "font-size:12px;letter-spacing:2px;opacity:.75", "QUALITY"));
      var qrow = el("div", "display:flex;gap:8px;margin-top:6px");
      (self.o.qualities || ["low", "med", "high"]).forEach(function (q) {
        var b = el("button", "flex:1;padding:8px 0;border-radius:9px;border:1px solid rgba(160,200,255,.35);background:rgba(20,28,44,.85);color:#dfe8f4;cursor:pointer;font-weight:700;letter-spacing:1px");
        b.textContent = q.toUpperCase();
        function mark() { b.style.outline = self.quality === q ? "2px solid #7CFC9A" : "none"; }
        b.onclick = function () {
          self.quality = q;
          if (root.FFG && typeof root.FFG.applyQuality === "function") root.FFG.applyQuality(q);
          self._persist();
          Array.prototype.forEach.call(qrow.children, function (c) { c.style.outline = c.textContent.toLowerCase() === q ? "2px solid #7CFC9A" : "none"; });
        };
        mark(); qrow.appendChild(b);
      });
      qwrap.appendChild(qrow);
      panel.appendChild(qwrap);
    })();
    this.ov.appendChild(panel);
    this.ov.appendChild(this._btn("← BACK", function () { self._back(); }, false));
    this._show();
  };
  Shell.prototype._persist = function () { saveSettings({ music: this.musicVolume, sfx: this.sfxVolume, quality: this.quality }); };

  Shell.prototype.togglePause = function () {
    if (this.phase === "playing") this.pause();
    else if (this.phase === "paused") this.resume();
  };

  Shell.prototype.pause = function () {
    if (this.phase !== "playing") return;
    this.phase = "paused";
    this._pauseView();
    if (this.o.onPause) this.o.onPause();
  };

  Shell.prototype._pauseView = function () {
    this.ov.innerHTML = ""; this._sub = false;
    if (this._bgOther) this.ov.style.background = this._bgOther;
    var self = this;
    this.ov.appendChild(el("div", "font-size:42px;font-weight:800;letter-spacing:3px", "PAUSED"));
    this.ov.appendChild(this._btn("RESUME", function () { self.resume(); }, true));
    this.ov.appendChild(this._smallBtn("SETTINGS", function () { self.settings(); }));
    if (this.o.howTo) this.ov.appendChild(this._smallBtn("HOW TO PLAY", function () { self.tutorial(); }));
    // RESTART = reload straight back into a run (same difficulty, via a
    // sessionStorage flag the menu consumes). QUIT TO MENU = reload to the title.
    // It erases the saved journey, so the first press only asks.
    var saved = this.o.canContinue && this.o.canContinue(), asked = false;
    var again = this._smallBtn(saved ? "NEW JOURNEY" : "RESTART", function () {
      if (saved && !asked) {
        asked = true;
        again.textContent = "ERASE THIS JOURNEY AND START OVER?";
        again.style.borderColor = "#ff8d7a"; again.style.color = "#ffd9d2";
        return;
      }
      try { root.sessionStorage.setItem("ffg_restart", self.difficulty || "1"); } catch (e) {}
      root.location.reload();
    });
    this.ov.appendChild(again);
    this.ov.appendChild(this._smallBtn("QUIT TO MENU", function () {
      try { root.sessionStorage.removeItem("ffg_restart"); } catch (e) {}
      root.location.reload();
    }));
    this._show();
  };

  Shell.prototype.resume = function () {
    if (this.phase !== "paused") return;
    this.phase = "playing"; this._sub = false; this.hide();
    if (this.o.onResume) this.o.onResume();
  };

  Shell.prototype.end = function (victory, subtitle) {
    if (this.ov.dataset.ended === "1") return;
    this.ov.dataset.ended = "1"; this.phase = "ended"; this.ov.innerHTML = "";
    if (this._bgOther) this.ov.style.background = this._bgOther;
    this.ov.appendChild(el("div", "", '<div style="font-size:62px;font-weight:800;letter-spacing:4px;color:' +
      (victory ? "#7CFC9A" : "#ff5a5a") + ';text-shadow:0 3px 22px rgba(0,0,0,.7)">' + (victory ? "VICTORY" : "DEFEAT") + '</div>' +
      (subtitle ? '<div style="font-size:15px;opacity:.88;margin-top:10px">' + subtitle + '</div>' : "")));
    this.ov.appendChild(this._btn("▶  PLAY AGAIN", function () { root.location.reload(); }, true));
    this._show();
    this._stopMusic();
  };

  // Music — own HTMLAudio loop (engine-agnostic). Started on Play (a user
  // gesture), so browser autoplay is permitted.
  Shell.prototype._playMusic = function () {
    if (!this.o.music) return;
    // a game with its own music director (src/audio/score.js) has taken over
    if (this.o.score && this.o.score.owns()) return;
    try {
      this._stopMusic();
      var a = new root.Audio(this.o.music); a.loop = true; a.volume = this.musicVolume;
      var p = a.play(); if (p && p.catch) p.catch(function () {});
      this._music = a;
    } catch (e) {}
  };
  Shell.prototype._stopMusic = function () { try { if (this._music) { this._music.pause(); this._music = null; } } catch (e) {} };

  FFG.Shell = Shell;
  if (typeof module !== "undefined" && module.exports) module.exports = { Shell: Shell };
})(typeof window !== "undefined" ? window : globalThis);
