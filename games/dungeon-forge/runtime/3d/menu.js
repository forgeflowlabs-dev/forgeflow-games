/**
 * Dungeon Forge — runtime/3d/menu.js
 * Main menu + meta-game glue: profile (name/skin), My Dungeons (localStorage),
 * featured sample dungeons, share dialog (URL code + cloud publish),
 * leaderboard reporting, and the multiplayer lobby (create/join room for
 * co-building and co-op escapes).
 */
import * as THREE from "three";
const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);
const { Cloud } = await import("../net/cloud.js" + V);
const { Session } = await import("../net/forgenet.js" + V);
const { fmtTime } = await import("./escape.js" + V);
const { Assets, poseRig, findArmBones, relaxArms } = await import("./assets.js" + V);
const { COMMUNITY, sampleDungeon } = await import("../sim/community.js" + V);
const E = await import("../sim/escape_sim.js" + V);
const { dungeonThumb, dungeonStats, dungeonStyle } = await import("./thumbs.js" + V);
const { icon } = await import("./ui_icons.js" + V);

const LS = "df_";

/**
 * CharPreview — a tiny standalone three.js viewport that shows the selected
 * class's rigged character rotating in the menu (idle clip). Its own renderer
 * so it's fully isolated from the game scene; drag to spin, auto-rotates.
 */
class CharPreview {
  constructor(game, canvas) {
    this.g = game;
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    this.camera.position.set(0, 1.0, 3.5);
    this.camera.lookAt(0, 0.9, 0);
    this.scene.add(new THREE.AmbientLight(0xb8c4ff, 1.1));
    const key = new THREE.DirectionalLight(0xfff0d8, 1.5); key.position.set(2, 4, 3); this.scene.add(key);
    const rim = new THREE.DirectionalLight(0x8f6bff, 1.0); rim.position.set(-3, 2, -2); this.scene.add(rim);
    // soft pedestal glow
    const disc = new THREE.Mesh(new THREE.CircleGeometry(0.9, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x2a2450, transparent: true, opacity: 0.5 }));
    disc.position.y = 0.01; this.scene.add(disc);
    this.holder = new THREE.Group(); this.scene.add(this.holder);
    this.yaw = 0.4; this.drag = null; this.mixer = null; this.clock = new THREE.Clock();
    this._token = 0; this._alive = true;
    this._bind();
    this._resize();
    this._loop();
  }
  _bind() {
    const c = this.canvas;
    c.addEventListener("pointerdown", (e) => { this.drag = { x: e.clientX, y: this.yaw }; c.setPointerCapture(e.pointerId); });
    c.addEventListener("pointermove", (e) => { if (this.drag) this.yaw = this.drag.y + (e.clientX - this.drag.x) * 0.01; });
    c.addEventListener("pointerup", (e) => { this.drag = null; });
    this._onResize = () => this._resize();
    window.addEventListener("resize", this._onResize);
  }
  _resize() {
    const r = this.canvas.getBoundingClientRect();
    const w = Math.max(1, r.width), h = Math.max(1, r.height);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  async setClass(name) {
    const token = ++this._token;
    try {
      const tpl = await this.g.assets.load(`chars/meshy/${name}/base.glb`);
      const idleG = await this.g.assets.load(`chars/meshy/${name}/anim_idle.glb`).catch(() => null);
      if (token !== this._token || !this._alive) return;
      // clear previous
      while (this.holder.children.length) this.holder.remove(this.holder.children[0]);
      this.mixer = null; this._armBones = null;
      const obj = this.g.assets.clone(tpl);
      this.holder.add(obj);
      // Meshy rigs bind-pose flat/degenerate → Box3.setFromObject reads the geometry
      // bind bounds and lies (tiny height → giant model). poseRig plays the real idle
      // clip and measures BONE world positions, which is accurate. Prefer the generated
      // idle clip (arms at sides); fall back to the base bind clip only if it's missing.
      const anims = (idleG && idleG.animations && idleG.animations.length) ? idleG.animations : (tpl.animations || []);
      const { mixer, height } = poseRig(obj, anims, THREE);
      this.mixer = mixer;
      obj.scale.multiplyScalar(1.7 / Math.max(0.25, height));
      obj.updateMatrixWorld(true);
      // reground the lowest bone onto the pedestal (Box3 on skin bind is unreliable)
      let minY = Infinity; const v = new THREE.Vector3();
      obj.traverse((o) => { if (o.isBone) { o.getWorldPosition(v); minY = Math.min(minY, v.y); } });
      if (isFinite(minY)) obj.position.y -= minY;
      this._armBones = findArmBones(obj);   // Meshy idle keeps arms out → relax them each frame
    } catch (e) { /* leave empty pedestal on failure */ }
  }
  _loop() {
    if (!this._alive) return;
    this._raf = requestAnimationFrame(() => this._loop());
    const dt = Math.min(0.05, this.clock.getDelta());
    if (!this.drag) this.yaw += dt * 0.5;
    this.holder.rotation.y = this.yaw;
    if (this.mixer) this.mixer.update(dt);
    if (this._armBones) { this.holder.updateMatrixWorld(true); relaxArms(this._armBones, 1); }
    try { this.renderer.render(this.scene, this.camera); } catch (e) {}
  }
  dispose() {
    this._alive = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    window.removeEventListener("resize", this._onResize);
    try { this.renderer.dispose(); } catch (e) {}
  }
}

export class Menu {
  constructor(game) {
    this.g = game;
    this.cloud = new Cloud();
    this.root = null;
    this._checkedHash = false;
  }

  profile() {
    let p = null;
    try { p = JSON.parse(localStorage.getItem(LS + "profile")); } catch (e) {}
    if (!p || typeof p !== "object") {
      // first visit: roll a name + class ONCE and persist it. This used to re-roll
      // on every call, so the menu highlighted one class while the run started
      // with another (and the name changed between screens).
      p = { name: "Forger" + Math.floor(Math.random() * 900 + 100), skin: Math.floor(Math.random() * 4) };
      this.saveProfile(p);
    }
    if (!(p.skin >= 0 && p.skin < 4)) p.skin = 0;
    return p;
  }
  saveProfile(p) { localStorage.setItem(LS + "profile", JSON.stringify(p)); }

  myDungeons() {
    try { return JSON.parse(localStorage.getItem(LS + "dungeons")) || []; } catch (e) { return []; }
  }
  saveDungeon(d) {
    const list = this.myDungeons();
    const json = D.serialize(d);
    const i = list.findIndex((x) => x.name === d.name);
    const entry = { name: d.name, theme: d.theme, difficulty: d.difficulty, json, savedAt: Date.now(), cloudId: (i >= 0 && list[i].cloudId) || null };
    if (i >= 0) list[i] = entry; else list.unshift(entry);
    localStorage.setItem(LS + "dungeons", JSON.stringify(list.slice(0, 40)));
  }
  bestTimes() { try { return JSON.parse(localStorage.getItem(LS + "best")) || {}; } catch (e) { return {}; } }
  saveBest(key, t) {
    const b = this.bestTimes();
    if (b[key] == null || t < b[key]) { b[key] = t; localStorage.setItem(LS + "best", JSON.stringify(b)); return true; }
    return false;
  }

  // ── show/hide ───────────────────────────────────────────────────────────────
  show(payload) {
    this.hide();
    const prof = this.profile();
    // class cards: stat bars are DERIVED from the sim's own CLASSES table (never hand-tuned
    // numbers), so the menu can't drift from what the class really does.
    this.classes = CLASS_INFO.map((c, i) => Object.assign({ i }, c, { stats: classStats(c.id) }));
    const cl0 = this.classes[prof.skin % 4];
    this.root = el(`<div class="dfm" role="main">
      <div class="dfm-bg"></div>
      <canvas class="dfm-embers" aria-hidden="true"></canvas>
      <div class="dfm-bgshade"></div>
      <header class="dfm-top">
        <div class="dfm-brand">${icon("hammer")}<span>FORGEFLOW GAMES</span></div>
        <label class="dfm-profile" title="Your name">
          ${icon("user")}
          <input data-a="name" name="playerName" maxlength="14" value="${esc(prof.name)}" placeholder="Your name" aria-label="Your name" autocomplete="off">
        </label>
      </header>
      <main class="dfm-main">
        <section class="dfm-left">
          <div class="dfm-kicker"><i></i>Build &middot; Escape &middot; Conquer<i></i></div>
          <h1 class="dfm-title"><span class="a">DUNGEON</span><span class="b">FORGE</span></h1>
          <p class="dfm-tag">Build dungeons with friends. Then try to escape them.</p>
          <nav class="dfm-nav" aria-label="Main menu">
            <button class="dfm-big primary" data-a="play"><span class="bi">${icon("play")}</span><span class="bt"><b>Play a Dungeon</b><small>Escape handcrafted and community delves</small></span><span class="bc">${icon("chev")}</span></button>
            <button class="dfm-big" data-a="build"><span class="bi">${icon("hammer")}</span><span class="bt"><b>Build a Dungeon</b><small>Forge rooms, doors, traps and keys</small></span><span class="bc">${icon("chev")}</span></button>
            <button class="dfm-big online" data-a="online"><span class="bi">${icon("friends")}</span><span class="bt"><b>Play with Friends</b><small>Co-build or co-op escape with a room code</small></span><span class="bc">${icon("chev")}</span></button>
          </nav>
          <div class="dfm-minor">
            <button data-a="ach" class="dfm-chip">${icon("trophy")}<span>Achievements</span></button>
            <button data-a="how" class="dfm-chip">${icon("book")}<span>How to play</span></button>
            <button data-a="gear" class="dfm-chip">${icon("gear")}<span>Settings</span></button>
            <button data-a="credits" class="dfm-chip quiet"><span>Credits</span></button>
          </div>
        </section>
        <section class="dfm-right" aria-label="Choose your hero">
          <div class="dfm-classhead"><span>Choose your hero</span><span class="dfm-hintkey">drag to rotate</span></div>
          <div class="dfm-hero">
            <canvas data-a="preview"></canvas>
            <div class="dfm-heroname"><span class="n" data-a="cname">${esc(cl0.n)}</span><span class="role" data-a="crole">${esc(cl0.role)}</span></div>
          </div>
          <div class="dfm-stats" data-a="stats">${statBarsHtml(cl0)}</div>
          <div class="dfm-classes" role="radiogroup" aria-label="Class">${this.classes.map((c) => `<button class="dfm-class ${c.i === prof.skin ? "on" : ""}" data-skin="${c.i}" role="radio" aria-checked="${c.i === prof.skin}" title="${esc(c.d)}">
            <span class="ci">${icon(c.ic)}</span><span class="cn">${c.n}</span></button>`).join("")}</div>
          <div class="dfm-abil" data-a="abil">${esc(cl0.d)}</div>
        </section>
      </main>
      <footer class="dfm-foot"><span>Free in your browser</span><span class="dfm-sep"></span><span class="dfm-keys"><kbd>&uarr;</kbd><kbd>&darr;</kbd> move <kbd>Enter</kbd> select <kbd>Esc</kbd> back</span></footer>
    </div>`);
    this.g.container.appendChild(this.root);
    const q = (s) => this.root.querySelector(s);
    q('[data-a="name"]').onchange = (e) => { const p = this.profile(); p.name = e.target.value.slice(0, 14) || p.name; this.saveProfile(p); e.target.value = p.name; };
    q('[data-a="name"]').onkeydown = (e) => { if (e.key === "Enter") e.target.blur(); };
    // live 3D character preview of the selected class
    try { this.preview = new CharPreview(this.g, q('[data-a="preview"]')); this.preview.setClass(cl0.n.toLowerCase()); } catch (e) { console.warn("[menu] preview:", e); }
    this._embers = startEmbers(q(".dfm-embers"));
    this.root.querySelectorAll(".dfm-class").forEach((b) => b.onclick = () => {
      const p = this.profile(); p.skin = +b.dataset.skin; this.saveProfile(p);
      this.root.querySelectorAll(".dfm-class").forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-checked", String(x === b)); });
      const cl = this.classes[p.skin % 4];
      if (this.preview) this.preview.setClass(cl.n.toLowerCase());
      q('[data-a="cname"]').textContent = cl.n; q('[data-a="crole"]').textContent = cl.role;
      q('[data-a="stats"]').innerHTML = statBarsHtml(cl); q('[data-a="abil"]').textContent = cl.d;
      const hero = q(".dfm-heroname"); hero.classList.remove("pop"); void hero.offsetWidth; hero.classList.add("pop");
      this.g.audio.sfx("ui");
    });
    q('[data-a="build"]').onclick = () => { this.g.audio.sfx("confirm"); this.buildFlow(); };
    q('[data-a="play"]').onclick = () => { this.g.audio.sfx("confirm"); this.playFlow(); };
    q('[data-a="online"]').onclick = () => { this.g.audio.sfx("confirm"); this.onlineFlow(); };
    q('[data-a="how"]').onclick = () => this.howTo();
    q('[data-a="credits"]').onclick = () => this.credits();
    q('[data-a="ach"]').onclick = () => { this.g.audio.sfx("ui"); if (this.g.ach) this.g.ach.openPanel(); };
    q('[data-a="gear"]').onclick = () => { this.g.audio.sfx("ui"); this.g.showSettings(); };

    if (payload && payload.toast) this.g.hud.toast(payload.toast, "info");
    // share links: #d=DF1....
    if (!this._checkedHash) { this._checkedHash = true; this._checkHash(); }
  }
  hide() {
    if (this.preview) { this.preview.dispose(); this.preview = null; }
    if (this._embers) { this._embers(); this._embers = null; }
    if (this.root) { this.root.remove(); this.root = null; }
    this.g.hud.closeModal();
  }
  update() {}

  async _checkHash() {
    const m = location.hash.match(/#d=(DF1\.[A-Za-z0-9_-]+)/);
    if (!m) return;
    const d = await D.decodeShare(m[1]);
    history.replaceState(null, "", location.pathname + location.search);
    if (d) {
      const th = dungeonThumb(d);
      this.g.hud.modal(`<div class="dfm-eyebrow">Shared with you</div><h3>${esc(d.name)}</h3>
        ${th ? `<img class="dfm-sharethumb" src="${th}" alt="">` : ""}
        <div class="dfm-meta"><span>by ${esc(d.author)}</span><span>${d.theme === "scifi" ? "Sci-fi" : "Fantasy"}</span><span>${d.floors.length} floor${d.floors.length === 1 ? "" : "s"}</span></div>
        <div class="df-selrow">
          <button data-a="p" class="df-btn accent">${icon("play")} Play it</button>
          <button data-a="e" class="df-btn">${icon("hammer")} Open in builder</button>
        </div>`, (mm) => {
        mm.querySelector('[data-a="p"]').onclick = () => { this.g.hud.closeModal(); this.startEscape(d, "menu"); };
        mm.querySelector('[data-a="e"]').onclick = () => { this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); };
      });
    }
  }

  // ── flows ───────────────────────────────────────────────────────────────────
  buildFlow() {
    const mine = this.myDungeons();
    const rows = mine.map((m, i) => `
      <div class="dfm-mine" data-i="${i}">
        <span class="mth" data-th="${i}"></span>
        <span class="mtx"><b>${esc(m.name)}</b><span class="dim">${m.theme === "scifi" ? "Sci-fi" : "Fantasy"}${m.pinnedFrom ? ` · by ${esc(m.pinnedFrom)}` : ""}</span></span>
        <span class="dfm-rowbtns">
          <button data-code="${i}" class="df-btn ico" title="Copy this dungeon's share code" aria-label="Copy share code">${icon("share")}</button>
          <button data-edit="${i}" class="df-btn">${icon("hammer")}<span>Edit</span></button>
          <button data-del="${i}" class="df-btn danger ico" title="Delete" aria-label="Delete dungeon">${icon("close")}</button>
        </span>
      </div>`).join("");
    // owner spec: no theme/template grid — just Continue, New Build, My Dungeons
    // (each with its share CODE) and the import row. Theme switches in-builder.
    const last = mine[0];
    this.g.hud.modal(`<div class="dfm-eyebrow">Workshop</div><h3>Build a Dungeon</h3>
      <div class="dfm-actions">
        ${last ? `<button data-a="cont" class="dfm-act primary"><span class="bi">${icon("play")}</span><span class="bt"><b>Continue</b><small>${esc(last.name)}</small></span></button>` : ""}
        <button data-a="newb" class="dfm-act ${last ? "" : "primary"}"><span class="bi">${icon("star")}</span><span class="bt"><b>New Build</b><small>Start from a fresh room</small></span></button>
      </div>
      ${mine.length ? `<div class="dfm-listhead">My dungeons <span class="n">${mine.length}</span></div><div class="dfm-minelist">${rows}</div>` : ""}
      <div class="dfm-listhead">Have a share code?</div>
      <div class="df-selrow"><input data-a="code" name="shareCode" placeholder="Paste a code to edit their dungeon (DF1.…)" style="flex:1" class="df-name" aria-label="Share code"><button data-a="imp" class="df-btn">Import</button></div>`,
      (m) => {
        // thumbnails fill in right after the dialog paints
        setTimeout(() => mine.forEach((e, i) => { const t = m.querySelector(`[data-th="${i}"]`); const d = t && D.sanitize(e.json); const u = d && dungeonThumb(d); if (t && u) t.style.backgroundImage = `url("${u}")`; }), 30);
        if (last) m.querySelector('[data-a="cont"]').onclick = () => {
          const d = D.sanitize(last.json);
          if (d) { this.g.audio.sfx("confirm"); this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); }
        };
        m.querySelector('[data-a="newb"]').onclick = () => {
          this.g.audio.sfx("confirm"); this.g.hud.closeModal();
          this.g.setMode("build", { dungeon: D.starterTemplate("fantasy", "room") });
        };
        m.querySelectorAll("[data-code]").forEach((b) => b.onclick = async () => {
          const d = D.sanitize(mine[+b.dataset.code].json);
          if (!d) return;
          const code = await D.encodeShare(d);
          if (this.g.achT) this.g.achT.shared();
          try { await navigator.clipboard.writeText(code); this.g.hud.toast("Share code copied — send it to a friend!", "info"); }
          catch (e) { prompt("Copy this dungeon's share code:", code); }
        });
        m.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
          const d = D.sanitize(mine[+b.dataset.edit].json);
          if (d) { this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); }
        });
        // deleting is permanent, so it takes two taps (arm → confirm)
        m.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
          if (!b._armed) {
            b._armed = true; b.classList.add("armed"); b.innerHTML = "Delete?";
            clearTimeout(b._t); b._t = setTimeout(() => { b._armed = false; b.classList.remove("armed"); b.innerHTML = icon("close"); }, 2600);
            return;
          }
          mine.splice(+b.dataset.del, 1);
          localStorage.setItem(LS + "dungeons", JSON.stringify(mine));
          this.g.hud.closeModal(); this.buildFlow();
        });
        const doImport = async () => {
          const code = m.querySelector('[data-a="code"]').value.trim();
          const d = code.startsWith("DF1.") ? await D.decodeShare(code) : await this.cloud.fetchDungeon(code);
          if (d) { this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); }
          else this.g.hud.toast("Couldn't read that code", "warn");
        };
        m.querySelector('[data-a="imp"]').onclick = doImport;
        m.querySelector('[data-a="code"]').onkeydown = (e) => { if (e.key === "Enter") doImport(); };
      }, { cls: "wide" });
  }

  /** "Choose a dungeon" — premium picker (2026-12-08): vector map cards (crisp at any DPR), search / sort / filter,
   *  a big detail panel on hover / focus / select (map with floor tabs, stats, difficulty, best time, author),
   *  keyboard + gamepad navigation (arrows / d-pad; Enter or A on a card descends), phone sheet layout. */
  playFlow() {
    const mine = this.myDungeons();
    const best = this.bestTimes();
    const DIFF = ["", "Easy", "Tricky", "Brutal"];
    const STYLE_LBL = { crypt: "Crypt", cavern: "Cavern", fortress: "Fortress", scifi: "Sci-fi" };
    const items = [
      { key: "sample-f", name: "The Forge Trials", author: "ForgeFlow", theme: "fantasy", difficulty: 2,
        blurb: "Locked doors, lava ledges, two floors of trials.", make: () => sampleDungeon("fantasy"), score: "sample:fantasy" },
      { key: "sample-s", name: "Meltdown Facility", author: "ForgeFlow", theme: "scifi", difficulty: 2,
        blurb: "Turrets and coolant leaks, two decks down.", make: () => sampleDungeon("scifi"), score: "sample:scifi" },
      ...COMMUNITY.map((c) => ({ key: c.key, name: c.name, author: c.author, theme: c.theme, difficulty: c.difficulty,
        blurb: c.blurb, make: () => c.build(), score: "community:" + c.key })),
      ...mine.map((e, i) => ({ key: "mine-" + i, mine: true, entry: e, name: e.name, author: e.pinnedFrom || "You", theme: e.theme, difficulty: e.difficulty || 1,
        blurb: e.pinnedFrom ? "Pinned from " + e.pinnedFrom + "." : "One of your own builds.",
        make: () => D.sanitize(e.json), score: e.cloudId ? "cloud:" + e.cloudId : "local:" + e.name })),
    ];
    items.forEach((it, i) => { it.i = i; it.rank = i; });
    const st = { q: "", sort: "rec", filt: "all", sel: 0, shown: 0, floor: 0 };
    const pips = (n) => [1, 2, 3].map((k) => `<i class="${k <= n ? "on" : ""}"></i>`).join("");
    const bestOf = (it) => best[it.score];
    this.g.hud.modal(`<div class="pk">
      <div class="pk-head">
        <div class="pk-title"><div class="dfm-eyebrow">Delves</div><h3>Choose a dungeon</h3></div>
        <div class="pk-tools">
          <label class="pk-search"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/></svg><input data-a="q" type="search" name="dungeonSearch" placeholder="Search name or author" autocomplete="off" aria-label="Search dungeons"></label>
          <select class="df-diff pk-sort" data-a="sort" aria-label="Sort dungeons">
            <option value="rec">Sort: Recommended</option><option value="easy">Easiest first</option><option value="hard">Hardest first</option>
            <option value="floors">Most floors</option><option value="name">Name A-Z</option><option value="best">Best time</option></select>
        </div>
      </div>
      <div class="dfm-filters pk-filters" role="tablist" aria-label="Filter dungeons" data-a="chips"></div>
      <div class="pk-body">
        <div class="pk-list" data-a="list"><div class="pk-grid" data-a="grid" role="list"></div><div class="pk-none" data-a="none" hidden>No dungeon matches that. Clear the search or pick another filter.</div>
          <div class="dfm-listhead">Have a code from a friend?</div>
          <div class="df-selrow"><input data-a="code" name="dungeonCode" placeholder="Dungeon code - loads and pins it here" style="flex:1" class="df-name" aria-label="Dungeon code"><button data-a="go" class="df-btn">Load</button></div></div>
        <aside class="pk-detail" data-a="detail" aria-live="polite"></aside>
      </div></div>`,
      (m) => {
        const q = (sel) => m.querySelector(sel);
        const grid = q('[data-a="grid"]'), detail = q('[data-a="detail"]'), root = q(".pk");
        let alive = true;
        const stopper = new MutationObserver(() => { if (!m.isConnected) { alive = false; stopper.disconnect(); } });
        stopper.observe(this.g.hud.root, { childList: true });
        const bossCache = new Map();
        const info = (it) => {                                        // build + analyse a dungeon once (lazy)
          if (it.info !== undefined) return it.info;
          try {
            const d = it.make(); if (!d) throw new Error("empty");
            const bossTypes = bossCache.get(d.theme) || new Set(Object.entries(D.ENEMIES[d.theme] || {}).filter(([, v]) => v.boss).map(([k]) => k));
            bossCache.set(d.theme, bossTypes);
            it.info = { d, bossTypes, stats: dungeonStats(d), style: dungeonStyle(d) };
          } catch (e) { it.info = null; }
          return it.info;
        };
        const thumb = (it, fl = 0, big = false) => { const n = info(it); return n ? dungeonThumb(n.d, { floor: fl, bossTypes: n.bossTypes, cacheKey: it.key, w: big ? 960 : 640, h: big ? 600 : 352, detail: big }) : null; };
        const styleOf = (it) => (it.info ? it.info.style : it.theme === "scifi" ? "scifi" : null);

        // ── filter chips (counts fill in as maps are analysed) ──
        const chipDefs = [["all", "All"], ["crypt", "Crypt"], ["cavern", "Cavern"], ["fortress", "Fortress"], ["scifi", "Sci-fi"]].concat(mine.length ? [["mine", "Mine"]] : []);
        const chipsEl = q('[data-a="chips"]');
        const countFor = (f) => f === "all" ? items.length : f === "mine" ? items.filter((x) => x.mine).length : items.filter((x) => styleOf(x) === f).length;
        const drawChips = () => {
          chipsEl.innerHTML = chipDefs.map(([f, l]) => `<button class="dfm-fchip ${st.filt === f ? "on" : ""}" data-f="${f}" role="tab" aria-selected="${st.filt === f}">${l} <span class="n">${countFor(f)}</span></button>`).join("");
          chipsEl.querySelectorAll(".dfm-fchip").forEach((b) => b.onclick = () => { this.g.audio.sfx("ui"); st.filt = b.dataset.f; drawChips(); render(); });
        };
        // ── list ──
        const visible = () => {
          const t = st.q.trim().toLowerCase();
          let v = items.filter((it) => (st.filt === "all" || (st.filt === "mine" ? it.mine : styleOf(it) === st.filt)) && (!t || (it.name + " " + it.author + " " + it.blurb).toLowerCase().includes(t)));
          const fl = (it) => (it.info ? it.info.stats.floors : 0);
          const cmp = { rec: (a, b) => a.rank - b.rank, easy: (a, b) => a.difficulty - b.difficulty || a.rank - b.rank, hard: (a, b) => b.difficulty - a.difficulty || a.rank - b.rank,
            floors: (a, b) => fl(b) - fl(a) || a.rank - b.rank, name: (a, b) => a.name.localeCompare(b.name),
            best: (a, b) => (bestOf(a) == null) - (bestOf(b) == null) || (bestOf(a) - bestOf(b)) || a.rank - b.rank }[st.sort];
          return v.sort(cmp);
        };
        const cardHtml = (it) => {
          const bt = bestOf(it), sl = STYLE_LBL[styleOf(it)] || (it.theme === "scifi" ? "Sci-fi" : "Fantasy");
          return `<button class="pk-card ${it.i === st.sel ? "sel" : ""}" role="listitem" data-i="${it.i}" data-style="${styleOf(it) || ""}" aria-pressed="${it.i === st.sel}" aria-label="${esc(it.name)} by ${esc(it.author)}, ${DIFF[it.difficulty] || ""}">
            <span class="pk-thumb" data-th="${it.i}"><span class="pk-tag">${sl}</span>${it.mine ? `<span class="pk-tag mine">Yours</span>` : ""}${bt != null ? `<span class="pk-bt">${icon("trophy")}${fmtTime(bt)}</span>` : ""}</span>
            <span class="pk-cbody"><span class="pk-nm">${esc(it.name)}</span><span class="pk-by">by ${esc(it.author)}</span>
              <span class="pk-meta"><span class="pk-pips" title="${DIFF[it.difficulty] || ""}">${pips(it.difficulty)}<em>${DIFF[it.difficulty] || ""}</em></span><span class="pk-fl" data-fl="${it.i}">${it.info ? it.info.stats.floors + (it.info.stats.floors === 1 ? " floor" : " floors") : ""}</span></span></span>
          </button>`;
        };
        const paint = (it) => {
          const t = grid.querySelector(`[data-th="${it.i}"]`); if (!t || t.dataset.done) return;
          const u = thumb(it, 0); if (u) { t.style.backgroundImage = `url("${u}")`; t.dataset.done = "1"; }
        };
        const render = () => {
          const v = visible();
          grid.innerHTML = v.map(cardHtml).join("");
          q('[data-a="none"]').hidden = v.length > 0;
          v.forEach((it) => { if (it.info) paint(it); });
          wireCards();
          if (!v.some((x) => x.i === st.shown) && v.length) show(v[0]);
        };
        const wireCards = () => grid.querySelectorAll(".pk-card").forEach((b) => {
          const it = items[+b.dataset.i];
          b.onpointerenter = (e) => { if (e.pointerType === "mouse") show(it, true); };
          b.onfocus = () => show(it, true);
          b.onclick = (e) => {
            if (e.detail === 0) { play(it); return; }                  // Enter / gamepad A on a focused card descends
            select(it);
            if (window.matchMedia("(max-width:820px)").matches) root.classList.add("sheet");
          };
          b.ondblclick = () => play(it);
        });
        grid.onpointerleave = () => { const it = items[st.sel]; if (it && st.shown !== it.i) show(it); };
        const select = (it) => {
          st.sel = it.i; this.g.audio.sfx("ui");
          grid.querySelectorAll(".pk-card").forEach((c) => { const on = +c.dataset.i === it.i; c.classList.toggle("sel", on); c.setAttribute("aria-pressed", String(on)); });
          show(it);
        };
        // ── detail panel ──
        const show = (it, soft) => {
          if (st.shown === it.i && detail.dataset.k === it.key && !soft) { /* refresh below */ }
          if (st.shown !== it.i) st.floor = 0;
          st.shown = it.i;
          const n = info(it), bt = bestOf(it), sl = STYLE_LBL[styleOf(it)] || "";
          const S = n && n.stats;
          const tile = (ic, v, l) => `<div class="pk-st"><span class="pk-sti">${icon(ic)}</span><b>${v}</b><small>${l}</small></div>`;
          detail.dataset.k = it.key;
          const fl = Math.min(st.floor, (n ? n.stats.floors : 1) - 1);
          detail.innerHTML = `<button class="pk-back df-btn" data-a="back" aria-label="Back to the list">${icon("chevl")}<span>Back</span></button>
            <div class="pk-dmap" data-style="${n ? n.style : ""}" ${n ? "" : 'data-loading="1"'}><span class="pk-dtag">${esc(sl)}</span>
              ${n && S.floors > 1 ? `<span class="pk-ftabs" role="tablist" aria-label="Floor">${Array.from({ length: S.floors }, (_, k) => `<button class="pk-ftab ${k === fl ? "on" : ""}" data-fl="${k}" role="tab" aria-selected="${k === fl}">F${k + 1}</button>`).join("")}</span>` : ""}</div>
            <div class="pk-dhead"><h4>${esc(it.name)}</h4><div class="pk-dby">by <b>${esc(it.author)}</b>${it.mine ? " · yours" : ""}</div></div>
            <p class="pk-dbl">${esc(it.blurb)}</p>
            ${S ? `<div class="pk-stats">${tile("floor", S.floors, S.floors === 1 ? "Floor" : "Floors")}${tile("skull", S.enemies, "Enemies")}${tile("crown", S.bosses, S.bosses === 1 ? "Boss" : "Bosses")}${tile("key", S.keys, S.keys === 1 ? "Key" : "Keys")}${tile("chest", S.chests, S.chests === 1 ? "Chest" : "Chests")}${tile("flame", S.traps, "Traps")}</div>` : `<div class="pk-stats loading"><div class="pk-st"></div><div class="pk-st"></div><div class="pk-st"></div></div>`}
            <div class="pk-row"><span class="pk-pips big" title="${DIFF[it.difficulty] || ""}">${pips(it.difficulty)}<em>${DIFF[it.difficulty] || ""}</em></span>
              <span class="pk-best ${bt != null ? "has" : ""}">${icon(bt != null ? "trophy" : "clock")}${bt != null ? `Best <b>${fmtTime(bt)}</b>` : "No time set yet"}</span></div>
            <div class="pk-legend" aria-hidden="true"><span><i class="lg spawn"></i>Start</span><span><i class="lg exit"></i>Portal</span><span><i class="lg foe"></i>Enemy</span><span><i class="lg boss"></i>Boss</span><span><i class="lg door"></i>Door</span><span><i class="lg lock"></i>Locked</span><span><i class="lg stair"></i>Stairs</span></div>
            <button class="df-btn accent pk-go" data-a="go1">${icon("play")}<span>Descend</span></button>`;
          const mp = detail.querySelector(".pk-dmap");
          const setMap = () => { const u = thumb(it, fl, true); if (u) { mp.style.backgroundImage = `url("${u}")`; mp.classList.remove("swap"); void mp.offsetWidth; mp.classList.add("swap"); } };
          if (n) setMap();
          detail.querySelectorAll(".pk-ftab").forEach((b) => b.onclick = () => { st.floor = +b.dataset.fl; this.g.audio.sfx("ui"); show(it, true); });
          detail.querySelector('[data-a="go1"]').onclick = () => play(it);
          detail.querySelector('[data-a="back"]').onclick = () => root.classList.remove("sheet");
        };
        const play = (it) => {
          const n = info(it);
          if (!n) { this.g.hud.toast("This dungeon can't be opened", "warn"); return; }
          const d = it.mine ? D.sanitize(it.entry.json) : n.d;
          if (!d) return;
          if (it.mine) { const v = D.validate(d); if (!v.ok) { this.g.hud.toast("This dungeon isn't playable: " + v.problems[0].msg, "warn"); return; } }
          this.g.audio.sfx("confirm"); this.g.hud.closeModal();
          this.startEscape(d, "menu", it.score, it.mine ? it.entry.cloudId : undefined);
        };
        // ── tools ──
        const qi = q('[data-a="q"]');
        qi.oninput = () => { st.q = qi.value; render(); };
        qi.onkeydown = (e) => { if (e.key === "Escape" && qi.value) { qi.value = ""; st.q = ""; render(); e.stopPropagation(); e.preventDefault(); } };
        q('[data-a="sort"]').onchange = (e) => { st.sort = e.target.value; this.g.audio.sfx("ui"); render(); };
        m.addEventListener("keydown", (e) => { if (e.key === "/" && document.activeElement !== qi && !/input|textarea|select/i.test((e.target || {}).tagName || "")) { e.preventDefault(); qi.focus(); } });
        const doLoad = async () => {
          const code = q('[data-a="code"]').value.trim();
          const d = code.startsWith("DF1.") ? await D.decodeShare(code) : await this.cloud.fetchDungeon(code);
          if (!d) { this.g.hud.toast("Couldn't load that code", "warn"); return; }
          // PIN it: code-loaded dungeons save into My Dungeons (owner spec)
          const list = this.myDungeons();
          if (!list.some((x) => x.name === d.name)) {
            list.unshift({ name: d.name, theme: d.theme, difficulty: d.difficulty, json: D.serialize(d),
                           savedAt: Date.now(), cloudId: code.startsWith("DF1.") ? null : code.toUpperCase(), pinnedFrom: d.author || "a friend" });
            localStorage.setItem(LS + "dungeons", JSON.stringify(list.slice(0, 40)));
            this.g.hud.toast("Pinned to My Dungeons", "info");
          }
          this.g.hud.closeModal();
          this.startEscape(d, "menu", code.startsWith("DF1.") ? "local:" + d.name : "cloud:" + code.toUpperCase(), code.startsWith("DF1.") ? null : code.toUpperCase());
        };
        q('[data-a="go"]').onclick = doLoad;
        q('[data-a="code"]').onkeydown = (e) => { if (e.key === "Enter") doLoad(); };
        drawChips(); render(); show(items[0]);
        // analyse + draw the whole catalogue one map per tick so the dialog opens instantly
        let idx = 0;
        const tick = () => {
          if (!alive) return;
          if (idx >= items.length) { drawChips(); render(); return; }
          const it = items[idx++]; info(it); paint(it);
          const fe = grid.querySelector(`[data-fl="${it.i}"]`); if (fe && it.info) fe.textContent = it.info.stats.floors + (it.info.stats.floors === 1 ? " floor" : " floors");
          const c = grid.querySelector(`.pk-card[data-i="${it.i}"]`); if (c && it.info) c.dataset.style = it.info.style;
          if (st.shown === it.i && !detail.querySelector(".pk-stats .pk-sti")) show(it, true);
          setTimeout(tick, 6);
        };
        setTimeout(tick, 30);
      }, { cls: "wide pick" });
  }

  startEscape(d, returnTo, scoreKey, cloudId) {
    const v = D.validate(d);
    if (!v.ok) { this.g.hud.toast("Unplayable dungeon: " + v.problems[0].msg, "warn"); return; }
    const prof = this.profile();
    this.g.setMode("escape", {
      dungeon: d, returnTo, scoreKey: scoreKey || null, cloudId: cloudId || null,
      playerName: prof.name, skin: prof.skin,
    });
  }

  testPlay(d) {
    const v = D.validate(d);
    if (!v.ok) { this.g.hud.showValidate(v); return; }
    this.saveDungeon(d);
    if (this.g.session && this.g.session.phase === "build") {
      this.g.session.hostStartPlaytest(d);
      return;
    }
    const prof = this.profile();
    if (this.g.achT) this.g.achT.playtest();
    this.g.setMode("escape", { dungeon: D.sanitize(D.serialize(d)), returnTo: "build", editDungeon: d, playerName: prof.name, skin: prof.skin });
  }

  replayRun(escMode) {
    const o = escMode.opts;
    this.g.setMode("escape", Object.assign({}, o, { dungeon: escMode.d, runSeed: ((Math.random() * 0xffffffff) >>> 0) }));
  }
  afterRun(escMode) {
    if (this.g.session) { this.g.session.backToLobbyOrBuild(); return; }
    if (escMode.returnTo === "build" && escMode.opts.editDungeon) this.g.setMode("build", { dungeon: escMode.opts.editDungeon });
    else this.g.setMode("menu");
  }
  confirmQuitRun() {
    this.g.hud.modal(`<h3>Leave the run?</h3><p class="dfm-p">Your progress in this run will be lost.</p><div class="df-selrow">
      <button data-a="y" class="df-btn danger">${icon("leave")}<span>Leave</span></button><button data-a="n" class="df-btn accent">Keep playing</button></div>`, (m) => {
      m.querySelector('[data-a="y"]').onclick = () => { this.g.hud.closeModal(); this.afterRun(this.g.escape); };
      m.querySelector('[data-a="n"]').onclick = () => this.g.hud.closeModal();
      m.querySelector('[data-a="n"]').focus({ preventScroll: true });
    }, { cls: "narrow" });
  }

  /** Esc during a run → pause menu with live run stats. */
  pauseOverlay(escMode) {
    const run = escMode && escMode.run, me = run && run.players.find((p) => p.id === escMode.myId);
    const kills = run ? run.enemies.filter((e) => !e.alive).length : 0;
    const tile = (ic, v, l) => `<span class="dfm-ptile"><span class="pi">${icon(ic)}</span><b>${v}</b><small>${l}</small></span>`;
    const chips = run ? `
      <div class="dfm-ptiles">
        ${tile("clock", fmtTime(run.time), "Time")}
        ${tile("stairs", `${(me ? me.f : 0) + 1}/${escMode.d.floors.length}`, "Floor")}
        ${tile("coin", me ? me.gold : 0, "Gold")}
        ${tile("skull", kills, "Slain")}
        ${tile("star", me && me.level || 1, "Level")}
      </div>` : "";
    this.g.hud.modal(`<div class="dfm-pausehead"><span class="pico">${icon("pause")}</span><h3>Paused</h3></div>
      ${chips}
      <div class="dfm-pausetip">${this.g.session ? "Multiplayer keeps running — the dungeon waits for no one." : "The run clock and every enemy are frozen until you resume."}</div>
      <div class="dfm-pstack">
        <button data-a="resume" class="dfm-act primary"><span class="bi">${icon("play")}</span><span class="bt"><b>Resume</b></span></button>
        <button data-a="set" class="dfm-act"><span class="bi">${icon("gear")}</span><span class="bt"><b>Settings</b></span></button>
        <button data-a="quit" class="dfm-act danger"><span class="bi">${icon("leave")}</span><span class="bt"><b>Leave run</b></span></button>
      </div>`, (m) => {
      m.querySelector('[data-a="resume"]').onclick = () => {
        this.g.hud.closeModal();
        // only first-person plays under pointer lock; third-person keeps a free
        // cursor (RMB-drag orbit) — re-locking here silently switched schemes
        if (escMode && escMode.fp) this.g.renderer.domElement.requestPointerLock();
      };
      m.querySelector('[data-a="set"]').onclick = () => this.g.showSettings(() => this.pauseOverlay(escMode));
      m.querySelector('[data-a="quit"]').onclick = () => { this.g.hud.closeModal(); this.afterRun(escMode); };
    }, { cls: "narrow" });
  }
  confirmLeaveBuilder() {
    const b = this.g.builder;
    this.saveDungeon(b.d);
    if (this.g.session) {
      this.g.hud.modal(`<h3>Leave the co-build room?</h3><div class="df-selrow">
        <button data-a="y" class="df-btn danger">Leave room</button><button data-a="n" class="df-btn accent">Stay</button></div>`, (m) => {
        m.querySelector('[data-a="y"]').onclick = () => { this.g.hud.closeModal(); this.leaveSession(); this.g.setMode("menu"); };
        m.querySelector('[data-a="n"]').onclick = () => this.g.hud.closeModal();
      }, { cls: "narrow" });
      return;
    }
    this.g.setMode("menu", { toast: "Dungeon saved" });
  }

  async reportScore(escMode, res, elLb) {
    const me = escMode.me();
    const t = res.time;
    const key = escMode.opts.scoreKey;
    let html = "";
    if (key) {
      const isNew = this.saveBest(key, t);
      if (isNew) html += `<div class="dfm-pb new">${icon("trophy")}<b>New personal best!</b></div>`;
      else html += `<div class="dfm-pb">Personal best <b>${fmtTime(this.bestTimes()[key])}</b></div>`;
    }
    if (elLb) elLb.innerHTML = html || "";
    // cloud leaderboard
    if (escMode.opts.cloudId) {
      const prof = this.profile();
      await this.cloud.submitScore(escMode.opts.cloudId, prof.name, Math.round(t * 1000), me ? me.deaths : 0);
      const rows = await this.cloud.topScores(escMode.opts.cloudId, 5);
      if (rows && rows.length && elLb) {
        html += `<div class="dfm-listhead">Fastest escapes</div><ol class="dfm-lb">` +
          rows.map((r, i) => `<li><span class="rk r${i + 1}">${i + 1}</span><span class="nm">${esc(r.player)}</span><b>${fmtTime(r.time_ms / 1000)}</b></li>`).join("") + `</ol>`;
        elLb.innerHTML = html;
      }
    } else if (elLb && !html) elLb.innerHTML = "";
  }

  async shareDialog(d) {
    this.saveDungeon(d);
    const v = D.validate(d);
    const code = await D.encodeShare(d);
    if (this.g.achT) this.g.achT.shared();
    const url = location.origin + location.pathname + "#d=" + code;
    this.g.hud.modal(`<div class="dfm-eyebrow">Share</div><h3>${esc(d.name)}</h3>
      ${v.ok ? "" : `<div class="df-vbad">${icon("warn")} Not solvable yet — friends can open it in the builder but not beat it.</div>`}
      <div class="dfm-listhead">Link (works anywhere)</div>
      <div class="df-selrow"><input class="df-name" name="shareUrl" style="flex:1" readonly value="${esc(url)}" aria-label="Share link"><button data-a="cp" class="df-btn">Copy</button></div>
      <div class="dfm-listhead">Cloud code + leaderboard</div>
      <div class="df-lb" data-a="cloud">Publish to get a short code friends can type in, plus a global fastest-escape leaderboard.</div>
      <div class="df-selrow"><button data-a="pub" class="df-btn accent" ${v.ok ? "" : "disabled"}>Publish</button></div>`,
      (m) => {
        m.querySelector('[data-a="cp"]').onclick = (e) => { navigator.clipboard.writeText(url).catch(() => {}); e.currentTarget.textContent = "Copied!"; };
        m.querySelector('[data-a="pub"]').onclick = async (e) => {
          const btn = e.currentTarget;
          btn.disabled = true; btn.textContent = "Publishing…";
          const prof = this.profile();
          d.author = prof.name;
          const r = await this.cloud.publishDungeon(d);
          const box = m.querySelector('[data-a="cloud"]');
          if (r && r.code) {
            const list = this.myDungeons();
            const i = list.findIndex((x) => x.name === d.name);
            if (i >= 0) { list[i].cloudId = r.code; localStorage.setItem(LS + "dungeons", JSON.stringify(list)); }
            box.innerHTML = `<span class="dfm-code">${r.code}</span>Friends: PLAY → enter this code. Fastest times go on its leaderboard.`;
            btn.textContent = "Published";
          } else {
            box.innerHTML = "Cloud publish unavailable right now — the share LINK above still works!";
            btn.textContent = "Publish";
            btn.disabled = false;
          }
        };
      }, { cls: "narrow" });
  }

  // ── multiplayer ─────────────────────────────────────────────────────────────
  onlineFlow() {
    const mine = this.myDungeons();
    this.g.hud.modal(`<div class="dfm-eyebrow">Co-op lobby</div><h3>Play with friends</h3>
      <p class="dfm-p">One of you hosts a room and shares the 4-letter code. Build together in real time, then playtest the dungeon co-op — or go straight into a co-op escape.</p>
      <div class="dfm-twocol">
        <section class="dfm-lobby">
          <div class="dfm-listhead">Host a room</div>
          <div class="dfm-hostgrid">
            <button data-a="hbuildf" class="dfm-act"><span class="bi">${icon("hammer")}</span><span class="bt"><b>Co-build</b><small>Fantasy dungeon</small></span></button>
            <button data-a="hbuilds" class="dfm-act"><span class="bi">${icon("hammer")}</span><span class="bt"><b>Co-build</b><small>Sci-fi facility</small></span></button>
            <button data-a="hsample" class="dfm-act"><span class="bi">${icon("sword")}</span><span class="bt"><b>Co-op escape</b><small>The Forge Trials</small></span></button>
          </div>
          ${mine.length ? `<div class="df-selrow dfm-pickrow">
            <select data-a="pick" class="df-diff" style="flex:1" aria-label="Your dungeon">${mine.map((m, i) => `<option value="${i}">${esc(m.name)} (${m.theme})</option>`).join("")}</select>
            <button data-a="hplay" class="df-btn">${icon("play")}<span>Co-op escape</span></button>
          </div>` : ""}
        </section>
        <section class="dfm-lobby join">
          <div class="dfm-listhead">Join a room</div>
          <input data-a="code" name="roomCode" class="df-name dfm-roomcode" maxlength="4" placeholder="CODE" autocomplete="off" aria-label="Room code" spellcheck="false">
          <button data-a="join" class="df-btn accent dfm-joinbtn">${icon("friends")}<span>Join room</span></button>
        </section>
      </div>`,
      (m) => {
        const start = (mode, dungeon) => { this.g.hud.closeModal(); this.hostRoom(mode, dungeon); };
        m.querySelector('[data-a="hbuildf"]').onclick = () => start("build", D.starterDungeon("fantasy"));
        m.querySelector('[data-a="hbuilds"]').onclick = () => start("build", D.starterDungeon("scifi"));
        if (m.querySelector('[data-a="hplay"]')) m.querySelector('[data-a="hplay"]').onclick = () => {
          const entry = mine[+m.querySelector('[data-a="pick"]').value];
          const d = D.sanitize(entry.json);
          const v = d && D.validate(d);
          if (!d || !v.ok) { this.g.hud.toast("That dungeon isn't solvable yet", "warn"); return; }
          start("play", d);
        };
        m.querySelector('[data-a="hsample"]').onclick = () => start("play", sampleDungeon("fantasy"));
        const codeEl = m.querySelector('[data-a="code"]');
        const join = () => {
          const code = codeEl.value.trim().toUpperCase();
          if (code.length >= 3) { this.g.hud.closeModal(); this.joinRoom(code); }
          else { this.g.hud.toast("Enter the 4-letter room code", "warn"); codeEl.focus(); }
        };
        codeEl.oninput = () => { codeEl.value = codeEl.value.toUpperCase().replace(/[^A-Z0-9]/g, ""); };
        codeEl.onkeydown = (e) => { if (e.key === "Enter") join(); };
        m.querySelector('[data-a="join"]').onclick = join;
      }, { cls: "wide" });
  }

  async hostRoom(mode, dungeon) {
    const prof = this.profile();
    const sess = new Session(this.g, prof);
    this.g.session = sess;
    const code = randCode();
    await sess.host(code, mode, dungeon);
    if (mode === "build") this.g.setMode("build", { dungeon, session: sess });
    else sess.hostStartPlay(dungeon);
    this.g.hud.toast("Room " + code + " — share this code!", "info");
  }

  async joinRoom(code) {
    const prof = this.profile();
    const sess = new Session(this.g, prof);
    this.g.session = sess;
    const ok = await sess.join(code);
    if (!ok) {
      this.g.hud.toast("Nobody home in room " + code, "warn");
      this.leaveSession();
      this.g.setMode("menu");
    }
    // session drives mode changes on keyframe
  }

  leaveSession() {
    if (this.g.session) { this.g.session.leave(); this.g.session = null; }
  }

  howTo() {
    const key = (k) => `<kbd>${k}</kbd>`;
    const row = (k, t) => `<div class="dfm-krow"><span class="k">${k}</span><span class="t">${t}</span></div>`;
    this.g.hud.modal(`<div class="dfm-eyebrow">Guide</div><h3>How to play</h3>
      <div class="dfm-guide">
        <section><h4>${icon("hammer")} Builder</h4>
          <p>Paint floor tiles (drag), raise walls on the grid lines (drop a door right on a wall), then place chests, keys, enemies, traps, NPCs, lights and decorations. Select an edge door to toggle its lock — locked doors need a key, so place one on the floor, in a chest, or on an enemy. Stairs go both ways (6 floors max). The Solvable chip tells you live whether your dungeon can be beaten.</p></section>
        <section><h4>${icon("sword")} Escape — keyboard + mouse</h4>
          <div class="dfm-krows">
            ${row(`${key("W")}${key("A")}${key("S")}${key("D")}`, "Move · <b>Shift</b> sprint")}
            ${row(key("LMB"), "Combo attack (chain 1 → 2 → 3)")}
            ${row(`${key("RMB")}${key("F")}`, "Class ability")}
            ${row(key("R"), "Frost (Sorceress) · <b>C</b> chain lightning")}
            ${row(key("Space"), "Jump — hop spikes and pits")}
            ${row(key("E"), "Interact · open chests · shop")}
            ${row(`${key("Q")}${key("X")}`, "Health potion · Mana potion")}
            ${row(`${key("V")}${key("Tab")}`, "First / third person · cycle target")}
          </div>
          <p>Walk onto stairs to change floors. Find keys, open the way, defeat every guardian, then reach the portal. Fastest time wins the leaderboard.</p></section>
        <section><h4>${icon("star")} Gamepad</h4>
          <p>Left stick move · right stick camera · <b>A</b> jump · <b>X</b>/<b>RT</b> attack · <b>Y</b>/<b>LT</b> ability · <b>B</b> interact · <b>RB</b> frost · <b>LB</b> target · d-pad ↑ potion, ↓ mana, ← chain · <b>L3</b> sprint · <b>Start</b> pause. In menus: d-pad / stick to move, <b>A</b> select, <b>B</b> back.</p></section>
        <section><h4>${icon("user")} Touch</h4>
          <p>Left stick moves · drag the view to turn the camera · tap to attack · ATK / SPEC / USE / JUMP buttons · tap a hotbar slot to use it. In the builder, tap places and drag paints; ROT and DEL rotate and delete.</p></section>
        <section><h4>${icon("shield")} Classes</h4>
          <p><b>Knight</b> sword + shield block + bash · <b>Barbarian</b> two-handed axe, crushing blows · <b>Sorceress</b> fire burns + frost slows · <b>Rogue</b> dual daggers, stacking poison. Pick on the main menu.</p></section>
        <section><h4>${icon("friends")} Friends</h4>
          <p>The host shares a 4-letter code. Everyone builds the same dungeon live, and Playtest launches a co-op escape for the whole room.</p></section>
      </div>
      <div class="df-selrow"><button data-a="ok" class="df-btn accent">Got it</button></div>`,
      (m) => m.querySelector('[data-a="ok"]').onclick = () => this.g.hud.closeModal(), { cls: "wide" });
  }

  credits() {
    this.g.hud.modal(`<div class="dfm-eyebrow">Thanks</div><h3>Credits</h3><div class="df-lb dfm-credits">
      A ForgeFlow Games original.<br><br>
      <b>3D kits:</b> Kenney (kenney.nl) Modular Dungeon + Space kits, Graveyard, Pirate &amp; Platformer kits — CC0.<br>
      <b>Creatures:</b> Quaternius monsters (CC0) · Poly Pizza community models — Spider &amp; Rat by Quaternius, Skeleton/Zombie/Slime (CC0), “Animated Robot” &amp; “Mech” (CC0), “Bot Drone” by Luke Sanderson (CC-BY), “Plasma Turret” by Kai Bracher (CC-BY), “Sci Fi Crate” (CC0), “Desktop computer” (CC-BY) · Cultist, Ogre, Cyborg &amp; Sentinel are Dungeon Forge originals.<br>
      <b>Heroes:</b> original Dungeon Forge characters (Meshy AI) with Mixamo animations.<br>
      <b>Props:</b> Kenney kits (CC0) + procedural torches, barrels, chests, doors and traps.<br>
      <b>Music:</b> Kevin MacLeod (incompetech.com) — “Lightless Dawn”, “Ossuary 1 - A Beginning”, “Ossuary 4 - Animate”, “Echoes of Time”, “Chase Pulse”, “Dark Times”, “Volatile Reaction”, “The Dread”, “Nightmare Machine”, “Final Battle of the Dark Wizards”, “Fanfare for Space”, “Mourning Song” — licensed under Creative Commons: By Attribution 4.0 (creativecommons.org/licenses/by/4.0). Ambience is generated in code. · SFX: Kenney RPG/Impact/Interface packs (CC0) + procedural WebAudio.<br>
      <b>Type:</b> Cinzel (Natanael Gama) and Rajdhani (Indian Type Foundry) — SIL Open Font License 1.1. Menu and HUD icons are original to this game.<br>
      Full list in CREDITS.md.</div>
      <div class="df-selrow"><button data-a="ok" class="df-btn accent">Close</button></div>`,
      (m) => m.querySelector('[data-a="ok"]').onclick = () => this.g.hud.closeModal(), { cls: "narrow" });
  }
}

// sample dungeons moved to sim/community.js (node-testable); re-exported for compat
export { sampleDungeon };

// ── class cards ───────────────────────────────────────────────────────────────
// ic = icon name, d = ability line. The index i matches profile.skin (0..3) — never reorder.
const CLASS_INFO = [
  { id: "knight",    ic: "shield", n: "Knight",    role: "Shield-bearing frontliner", d: "Sword & shield · block 45% from the front · Shield Bash stuns" },
  { id: "barbarian", ic: "axe",    n: "Barbarian", role: "Heavy two-handed bruiser",  d: "Two-handed axe · wide, heavy combos · Crush smashes everything in reach" },
  { id: "sorceress", ic: "orb",    n: "Sorceress", role: "Ranged elemental caster",   d: "Fireball burns · Frost Shard slows · Chain Lightning · spends mana" },
  { id: "rogue",     ic: "dagger", n: "Rogue",     role: "Fast poison assassin",      d: "Dual daggers · fastest swings and speed · stacking poison, thrown knives" },
];
/** 0..1 bars derived from the real class table (sim/escape_sim.js CLASSES). */
function classStats(id) {
  const C = E.CLASSES[id];
  if (!C) return { vit: 0.5, pow: 0.5, spd: 0.5, rng: 0.5 };
  const avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
  const meleeDps = avg(C.melee.dmg) / C.melee.cd;
  const sp = C.special || {};
  const spDps = sp.dmg && sp.cd ? (sp.dmg + (sp.burn ? sp.burn.dps * sp.burn.dur : 0)) / sp.cd : 0;
  const poison = C.melee.poison ? C.melee.poison.dps : 0;
  const pow = Math.max(meleeDps + poison, spDps);
  const reach = C.frost ? 0.95 : (sp.speed ? 0.6 : Math.min(1, (C.melee.range + (sp.range || 0)) / 9));
  const cl = (v) => Math.max(0.08, Math.min(1, v));
  return { vit: cl(C.hp / 130), pow: cl(pow / 50), spd: cl((C.speed - 3.4) / 2.2), rng: cl(reach) };
}
function statBarsHtml(c) {
  const rows = [["Vitality", "vit", "heart"], ["Power", "pow", "sword"], ["Speed", "spd", "bolt"], ["Reach", "rng", "star"]];
  return rows.map(([l, k, ic]) => `<div class="dfm-stat"><span class="sl">${icon(ic)}${l}</span><span class="sb"><i style="width:${Math.round(c.stats[k] * 100)}%"></i></span></div>`).join("");
}

/** Drifting embers behind the menu. Returns a stop() function. Skipped entirely under
 *  prefers-reduced-motion; pauses when the tab is hidden; ~40 dots, 2D canvas, cheap. */
function startEmbers(cv) {
  if (!cv || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return () => {};
  const ctx = cv.getContext("2d"); let W = 0, H = 0, raf = 0, last = 0, on = true;
  const fit = () => { const r = cv.getBoundingClientRect(); W = cv.width = Math.max(1, r.width | 0); H = cv.height = Math.max(1, r.height | 0); };
  fit(); window.addEventListener("resize", fit);
  const mk = (init) => ({ x: Math.random() * W, y: init ? Math.random() * H : H + 10, r: 0.8 + Math.random() * 2.1, v: 14 + Math.random() * 38, w: Math.random() * 6.28, a: 0.25 + Math.random() * 0.6 });
  const P = Array.from({ length: Math.min(46, Math.max(18, (W * H) / 30000 | 0)) }, () => mk(true));
  const step = (t) => {
    if (!on) return; raf = requestAnimationFrame(step);
    if (document.hidden || t - last < 33) return;
    const dt = Math.min(0.1, (t - last) / 1000); last = t;
    ctx.clearRect(0, 0, W, H);
    for (const p of P) {
      p.y -= p.v * dt; p.w += dt * 1.6; p.x += Math.sin(p.w) * 10 * dt;
      if (p.y < -10) Object.assign(p, mk(false));
      const f = Math.min(1, p.y / (H * 0.5 + 1)) * p.a;
      const g = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r * 4);
      g.addColorStop(0, `rgba(255,190,100,${f})`); g.addColorStop(0.35, `rgba(255,120,40,${f * 0.45})`); g.addColorStop(1, "rgba(255,90,20,0)");
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(p.x, p.y, p.r * 4, 0, 6.2832); ctx.fill();
    }
  };
  raf = requestAnimationFrame(step);
  return () => { on = false; cancelAnimationFrame(raf); window.removeEventListener("resize", fit); };
}

function randCode() {
  const A = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 4; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}
function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

// menu styles
const css = `
.dfm{--acc:var(--df-accent,#ffb347);position:absolute;inset:0;z-index:30;display:flex;flex-direction:column;font-family:var(--df-ui);color:var(--df-ink);overflow:hidden;font-size:var(--fs-sm);letter-spacing:.01em}
.dfm *{box-sizing:border-box}
.dfm button{font-family:inherit;color:inherit}
.dfm kbd,.df-modal kbd{display:inline-block;min-width:22px;padding:1px 6px;margin:0 2px;border:1px solid var(--df-edge-2);border-bottom-width:2px;border-radius:6px;background:rgba(255,255,255,.06);font:700 11.5px var(--df-ui);color:var(--df-ink);text-align:center}
.dfm-bg{position:absolute;inset:-3%;background:url('${new URL("../../thumbnail.png", import.meta.url).href}') center/cover no-repeat;filter:saturate(1.1) contrast(1.05);animation:dfmZoom 40s ease-in-out infinite alternate}
.dfm-embers{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;mix-blend-mode:screen}
.dfm-bgshade{position:absolute;inset:0;background:
  radial-gradient(900px 560px at 28% 52%,rgba(8,5,10,.74),rgba(8,5,10,.2) 70%),
  radial-gradient(1400px 800px at 50% 40%,transparent 35%,rgba(5,3,8,.8) 100%),
  linear-gradient(rgba(8,5,12,.3),rgba(8,5,12,.82))}
@keyframes dfmZoom{from{transform:scale(1) translate(0,0)}to{transform:scale(1.08) translate(-1%,-1%)}}
/* header */
.dfm-top{position:relative;display:flex;justify-content:space-between;align-items:center;padding:var(--sp-4) clamp(16px,3.2vw,48px);z-index:2}
.dfm-brand{display:flex;gap:8px;align-items:center;font:700 12px var(--df-ui);letter-spacing:.32em;color:var(--df-ink-2)}
.dfm-brand .ic{color:var(--acc);font-size:16px}
.dfm-profile{display:flex;align-items:center;gap:8px;padding:6px 14px 6px 12px;background:var(--df-panel);border:1px solid var(--df-edge);border-radius:999px;transition:border-color .2s}
.dfm-profile:hover,.dfm-profile:focus-within{border-color:var(--acc)}
.dfm-profile .ic{font-size:17px;color:var(--acc)}
.dfm-profile input{background:none;border:none;outline:none;color:var(--df-ink);font:700 15px var(--df-ui);letter-spacing:.04em;width:128px}
/* body */
.dfm-main{position:relative;flex:1;min-height:0;display:grid;grid-template-columns:minmax(360px,1fr) minmax(320px,430px);gap:clamp(20px,4vw,72px);align-items:center;padding:0 clamp(16px,5vw,96px) var(--sp-4);z-index:2}
.dfm-left{display:flex;flex-direction:column;align-items:flex-start;min-width:0}
.dfm-kicker{display:flex;align-items:center;gap:12px;font:700 12px var(--df-ui);letter-spacing:.34em;text-transform:uppercase;color:var(--acc)}
.dfm-kicker i{width:34px;height:1px;background:linear-gradient(90deg,transparent,var(--acc))}
.dfm-kicker i:last-child{transform:scaleX(-1)}
.dfm-title{margin:10px 0 0;font-family:var(--df-display);font-weight:800;font-size:var(--fs-hero);line-height:.95;letter-spacing:.06em;display:flex;flex-direction:column}
.dfm-title .a{background:linear-gradient(180deg,#fff7e6 10%,#e9d3a6 55%,#a98a57);-webkit-background-clip:text;background-clip:text;color:transparent;filter:drop-shadow(0 4px 0 rgba(0,0,0,.45)) drop-shadow(0 0 26px rgba(255,170,70,.18))}
.dfm-title .b{background:linear-gradient(180deg,#ffe6a8 0%,var(--acc) 50%,#c0561c);-webkit-background-clip:text;background-clip:text;color:transparent;letter-spacing:.16em;filter:drop-shadow(0 4px 0 rgba(0,0,0,.5)) drop-shadow(0 0 30px color-mix(in srgb,var(--acc) 55%,transparent));animation:dfmFlame 4.5s ease-in-out infinite}
@keyframes dfmFlame{0%,100%{filter:drop-shadow(0 4px 0 rgba(0,0,0,.5)) drop-shadow(0 0 26px color-mix(in srgb,var(--acc) 45%,transparent))}50%{filter:drop-shadow(0 4px 0 rgba(0,0,0,.5)) drop-shadow(0 0 42px color-mix(in srgb,var(--acc) 75%,transparent))}}
.dfm-tag{margin:14px 0 clamp(16px,3.2vh,30px);font-size:var(--fs-md);font-weight:500;color:var(--df-ink-2);max-width:30em}
.dfm-nav{display:flex;flex-direction:column;gap:10px;width:min(440px,100%)}
.dfm-big{position:relative;display:flex;align-items:center;gap:14px;width:100%;padding:12px 16px 12px 12px;border-radius:var(--df-r-md);border:1px solid var(--df-edge);background:linear-gradient(180deg,rgba(32,25,31,.82),rgba(18,14,20,.86));cursor:pointer;text-align:left;overflow:hidden;backdrop-filter:blur(6px);transition:transform .2s var(--df-ease),border-color .2s,box-shadow .25s,background .2s}
.dfm-big:before{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 30%,rgba(255,255,255,.12) 48%,transparent 66%);transform:translateX(-120%);transition:transform .6s var(--df-ease)}
.dfm-big:hover:before,.dfm-big:focus-visible:before{transform:translateX(120%)}
.dfm-big:hover,.dfm-big:focus-visible{transform:translateX(6px);border-color:var(--acc);box-shadow:0 10px 34px rgba(0,0,0,.5),0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent) inset,0 0 36px color-mix(in srgb,var(--acc) 22%,transparent)}
.dfm-big:active{transform:translateX(3px) scale(.99)}
.dfm-big .bi{flex:0 0 auto;width:48px;height:48px;border-radius:11px;display:grid;place-items:center;font-size:25px;background:rgba(255,255,255,.07);border:1px solid var(--df-edge);color:var(--acc)}
.dfm-big .bt{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1}
.dfm-big .bt b{font:700 20px var(--df-ui);letter-spacing:.1em;text-transform:uppercase;color:#fff}
.dfm-big .bt small{font:500 13.5px var(--df-ui);color:var(--df-ink-2);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dfm-big .bc{font-size:20px;color:var(--df-ink-3);transition:transform .2s var(--df-ease),color .2s}
.dfm-big:hover .bc,.dfm-big:focus-visible .bc{transform:translateX(4px);color:var(--acc)}
.dfm-big.primary{background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 92%,#fff 8%),color-mix(in srgb,var(--acc) 72%,#6a2a08));border-color:color-mix(in srgb,var(--acc) 70%,#fff);box-shadow:0 8px 30px color-mix(in srgb,var(--acc) 28%,transparent),inset 0 1px 0 rgba(255,255,255,.4)}
.dfm-big.primary .bi{background:rgba(0,0,0,.22);border-color:rgba(0,0,0,.25);color:#1a0d04}
.dfm-big.primary .bt b{color:#1a0d04}.dfm-big.primary .bt small{color:rgba(26,13,4,.78);font-weight:600}.dfm-big.primary .bc{color:#1a0d04}
.dfm-big.primary:hover,.dfm-big.primary:focus-visible{filter:brightness(1.07)}
.dfm-minor{display:flex;flex-wrap:wrap;gap:8px;margin-top:18px}
.dfm-chip{display:inline-flex;align-items:center;gap:7px;padding:9px 14px;border-radius:999px;background:rgba(15,12,17,.7);border:1px solid var(--df-edge);font:700 13.5px var(--df-ui);letter-spacing:.05em;color:var(--df-ink-2);cursor:pointer;transition:all .18s var(--df-ease);backdrop-filter:blur(4px)}
.dfm-chip .ic{font-size:17px;color:var(--acc)}
.dfm-chip:hover,.dfm-chip:focus-visible{color:#fff;border-color:var(--acc);background:rgba(40,30,28,.85);transform:translateY(-2px)}
.dfm-chip.quiet{border-color:transparent;background:none;text-decoration:underline;text-underline-offset:3px;color:var(--df-ink-3)}
/* hero + class picker */
.dfm-right{display:flex;flex-direction:column;gap:10px;padding:16px;background:linear-gradient(180deg,rgba(20,15,20,.78),rgba(10,8,13,.86));border:1px solid var(--df-edge);border-radius:var(--df-r-lg);backdrop-filter:blur(10px);box-shadow:var(--df-shadow);min-height:0;max-height:100%}
.dfm-classhead{display:flex;justify-content:space-between;align-items:baseline;font:700 12px var(--df-ui);letter-spacing:.26em;text-transform:uppercase;color:var(--acc)}
.dfm-hintkey{font-weight:500;letter-spacing:.08em;color:var(--df-ink-3);text-transform:none;font-size:12px}
.dfm-hero{position:relative;flex:1 1 230px;min-height:150px;max-height:330px;border-radius:var(--df-r-md);overflow:hidden;background:radial-gradient(ellipse 60% 55% at 50% 42%,color-mix(in srgb,var(--acc) 26%,transparent),transparent 70%),radial-gradient(ellipse at 50% 100%,rgba(255,150,60,.18),transparent 60%),linear-gradient(#171119,#0a070d);border:1px solid var(--df-edge)}
.dfm-hero:after{content:"";position:absolute;left:12%;right:12%;bottom:7%;height:14px;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--acc) 55%,transparent),transparent);filter:blur(4px);pointer-events:none}
.dfm-hero canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab}
.dfm-hero canvas:active{cursor:grabbing}
.dfm-heroname{position:absolute;left:14px;top:12px;display:flex;flex-direction:column;pointer-events:none;text-shadow:0 2px 10px #000}
.dfm-heroname .n{font:800 26px var(--df-display);letter-spacing:.08em;text-transform:uppercase;color:#fff}
.dfm-heroname .role{font:600 13px var(--df-ui);letter-spacing:.06em;color:var(--acc)}
.dfm-heroname.pop{animation:dfmPop .42s var(--df-ease)}
@keyframes dfmPop{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
.dfm-stats{display:grid;grid-template-columns:1fr 1fr;gap:6px 16px}
.dfm-stat{display:flex;flex-direction:column;gap:4px}
.dfm-stat .sl{display:flex;align-items:center;gap:6px;font:700 11.5px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--df-ink-2)}
.dfm-stat .sl .ic{font-size:14px;color:var(--acc)}
.dfm-stat .sb{height:7px;border-radius:99px;background:rgba(255,255,255,.08);overflow:hidden}
.dfm-stat .sb i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 65%,#7a2a08),var(--acc) 60%,#fff2c8);box-shadow:0 0 10px color-mix(in srgb,var(--acc) 55%,transparent);transition:width .5s var(--df-ease)}
.dfm-classes{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.dfm-class{display:flex;flex-direction:column;align-items:center;gap:4px;padding:10px 4px 8px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--df-edge);cursor:pointer;transition:all .18s var(--df-ease)}
.dfm-class .ci{font-size:26px;color:var(--df-ink-2);transition:color .18s,transform .25s var(--df-ease)}
.dfm-class .cn{font:700 12.5px var(--df-ui);letter-spacing:.08em;text-transform:uppercase;color:var(--df-ink-2)}
.dfm-class:hover,.dfm-class:focus-visible{border-color:var(--df-edge-2);background:rgba(255,255,255,.08);transform:translateY(-2px)}
.dfm-class:hover .ci{color:#fff;transform:scale(1.08)}
.dfm-class.on{border-color:var(--acc);background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 24%,transparent),color-mix(in srgb,var(--acc) 6%,transparent));box-shadow:0 0 20px color-mix(in srgb,var(--acc) 22%,transparent)}
.dfm-class.on .ci{color:var(--acc)}.dfm-class.on .cn{color:#fff}
.dfm-abil{font:500 13.5px/1.4 var(--df-ui);color:var(--df-ink-2);min-height:2.8em}
.dfm-foot{position:relative;z-index:2;display:flex;align-items:center;justify-content:center;gap:14px;padding:8px 16px 14px;font:500 12.5px var(--df-ui);color:var(--df-ink-3);letter-spacing:.08em}
.dfm-sep{width:4px;height:4px;border-radius:50%;background:var(--df-ink-3);opacity:.6}
/* ── dialogs (hud.modal) ── */
.dfm-eyebrow{font:700 11.5px var(--df-ui);letter-spacing:.3em;text-transform:uppercase;color:var(--df-accent,#ffb347);margin:0 0 2px}
.dfm-p{margin:0 0 14px;color:var(--df-ink-2);line-height:1.5}
.dfm-meta{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 14px}.dfm-meta span{padding:3px 11px;border-radius:99px;background:rgba(255,255,255,.06);border:1px solid var(--df-edge);font:600 13px var(--df-ui);color:var(--df-ink-2)}
.dfm-sharethumb{display:block;width:100%;border-radius:var(--df-r-md);border:1px solid var(--df-edge);margin:8px 0}
.dfm-listhead{display:flex;align-items:center;gap:10px;font:700 12px var(--df-ui);letter-spacing:.24em;text-transform:uppercase;color:var(--df-accent,#ffb347);margin:20px 0 10px;text-align:left}
.dfm-listhead:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,color-mix(in srgb,var(--df-accent,#ffb347) 45%,transparent),transparent)}
.dfm-listhead .n,.dfm-fchip .n{font:700 11px var(--df-ui);letter-spacing:0;padding:1px 7px;border-radius:99px;background:rgba(255,255,255,.1);color:var(--df-ink-2)}
.dfm-filters{display:flex;gap:8px;margin:10px 0 14px;flex-wrap:wrap}
.dfm-fchip{display:inline-flex;gap:7px;align-items:center;padding:7px 15px;border-radius:99px;border:1px solid var(--df-edge);background:rgba(255,255,255,.04);font:700 13.5px var(--df-ui);letter-spacing:.06em;color:var(--df-ink-2);cursor:pointer;transition:all .15s}
.dfm-fchip:hover{border-color:var(--df-edge-2);color:#fff}
.dfm-fchip.on{background:var(--df-accent,#ffb347);border-color:transparent;color:#1a0d04}.dfm-fchip.on .n{background:rgba(0,0,0,.18);color:#1a0d04}
.dfm-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(212px,1fr));gap:12px}
.dfm-ccard{display:flex;flex-direction:column;text-align:left;padding:0;border-radius:var(--df-r-md);overflow:hidden;border:1px solid var(--df-edge);background:linear-gradient(180deg,rgba(36,28,34,.92),rgba(20,15,21,.95));cursor:pointer;transition:transform .2s var(--df-ease),border-color .2s,box-shadow .25s;color:var(--df-ink)}
.dfm-ccard[hidden]{display:none}
.dfm-ccard:hover,.dfm-ccard:focus-visible{transform:translateY(-4px);border-color:var(--df-accent,#ffb347);box-shadow:0 14px 34px rgba(0,0,0,.55),0 0 0 1px color-mix(in srgb,var(--df-accent,#ffb347) 35%,transparent)}
.cthumb{position:relative;display:block;aspect-ratio:16/8.8;background:#120d12 center/cover no-repeat;border-bottom:1px solid var(--df-edge)}
.cthumb:empty:before,.cthumb:has(.ctag):not([style*=url]):before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.07) 50%,transparent 70%);background-size:200% 100%;animation:dfmShim 1.4s linear infinite}
@keyframes dfmShim{from{background-position:200% 0}to{background-position:-200% 0}}
.ctag{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.6);font:700 10.5px var(--df-ui);letter-spacing:.16em;color:var(--df-accent,#ffb347);backdrop-filter:blur(3px)}
.dfm-ccard[data-theme=scifi] .ctag{color:#7be8ff}
.cbt{position:absolute;right:8px;top:8px;display:flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.62);font:700 12px var(--df-ui);color:var(--df-good)}
.cbt .ic{font-size:13px}
.cbody{display:flex;flex-direction:column;gap:3px;padding:10px 12px 12px}
.cnm{font:700 17px/1.15 var(--df-ui);letter-spacing:.03em;color:#fff}
.cby{font:500 12.5px var(--df-ui);color:var(--df-ink-3)}
.cbl{font:500 13px/1.35 var(--df-ui);color:var(--df-ink-2);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;min-height:2.7em}
.cmeta{display:flex;align-items:center;justify-content:space-between;margin-top:5px;font:600 12.5px var(--df-ui);color:var(--df-ink-3)}
.cdiff{display:inline-flex;align-items:center;gap:3px}.cdiff i{width:9px;height:9px;border-radius:2px;transform:rotate(45deg);background:rgba(255,255,255,.14)}.cdiff i.on{background:#ff6a4a;box-shadow:0 0 6px rgba(255,106,74,.7)}
.cdiff em{font-style:normal;margin-left:7px;letter-spacing:.06em;text-transform:uppercase;font-size:11.5px;color:var(--df-ink-2)}
.dfm-minelist{display:flex;flex-direction:column;gap:8px}
.dfm-mine{display:flex;align-items:center;gap:12px;padding:8px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--df-edge);transition:border-color .15s,background .15s}
.dfm-mine:hover{border-color:var(--df-edge-2);background:rgba(255,255,255,.07)}
.dfm-mine .mth{flex:0 0 auto;width:88px;aspect-ratio:16/9;border-radius:8px;background:#120d12 center/cover no-repeat;border:1px solid var(--df-edge)}
.dfm-mine .mtx{display:flex;flex-direction:column;gap:1px;min-width:0;flex:1;text-align:left}
.dfm-mine .mtx b{font:700 16px var(--df-ui);letter-spacing:.02em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dfm-rowbtns{display:flex;gap:6px;flex:0 0 auto}
.dfm-empty{opacity:1;color:var(--df-ink-3);padding:6px 0}
.dfm-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:8px 0 2px}
.dfm-act{display:flex;align-items:center;gap:12px;padding:11px 14px 11px 11px;border-radius:var(--df-r-md);border:1px solid var(--df-edge);background:rgba(255,255,255,.05);cursor:pointer;text-align:left;font-family:var(--df-ui);color:var(--df-ink);transition:transform .18s var(--df-ease),border-color .18s,background .18s,box-shadow .2s}
.dfm-actions .dfm-act:only-child{grid-column:1/-1}
.dfm-act:hover,.dfm-act:focus-visible{transform:translateY(-2px);border-color:var(--df-accent,#ffb347);background:rgba(255,255,255,.09);box-shadow:0 8px 22px rgba(0,0,0,.4)}
.dfm-act .bi{flex:0 0 auto;width:42px;height:42px;border-radius:10px;display:grid;place-items:center;font-size:22px;background:rgba(255,255,255,.07);border:1px solid var(--df-edge);color:var(--df-accent,#ffb347)}
.dfm-act .bt{display:flex;flex-direction:column;min-width:0}.dfm-act .bt b{font:700 16px var(--df-ui);letter-spacing:.09em;text-transform:uppercase}
.dfm-act .bt small{font:500 13px var(--df-ui);color:var(--df-ink-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.dfm-act.primary{background:linear-gradient(180deg,color-mix(in srgb,var(--df-accent,#ffb347) 92%,#fff 8%),color-mix(in srgb,var(--df-accent,#ffb347) 72%,#6a2a08));border-color:transparent;color:#1a0d04}
.dfm-act.primary .bi{background:rgba(0,0,0,.2);border-color:rgba(0,0,0,.22);color:#1a0d04}.dfm-act.primary small{color:rgba(26,13,4,.78)}
.dfm-act.danger{border-color:rgba(255,107,125,.4)}.dfm-act.danger .bi{color:var(--df-bad)}.dfm-act.danger:hover{border-color:var(--df-bad)}
.dfm-pstack{display:flex;flex-direction:column;gap:10px}.dfm-pstack .dfm-act{padding:12px 14px}
.dfm-pausehead{display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:6px}.dfm-pausehead h3{margin:0}
.dfm-pausehead .pico{font-size:24px;color:var(--df-accent,#ffb347)}
.dfm-ptiles{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin:10px 0 4px}
.dfm-ptile{display:flex;flex-direction:column;align-items:center;gap:1px;padding:9px 4px 8px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid var(--df-edge)}
.dfm-ptile .pi{font-size:18px;color:var(--df-accent,#ffb347)}.dfm-ptile b{font:700 18px var(--df-ui);font-variant-numeric:tabular-nums}.dfm-ptile small{font:600 10.5px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--df-ink-3)}
.dfm-pausetip{font:500 13.5px var(--df-ui);color:var(--df-ink-3);margin:10px 0 14px;text-align:center}
.dfm-twocol{display:grid;grid-template-columns:1.25fr 1fr;gap:20px}
.dfm-hostgrid{display:flex;flex-direction:column;gap:8px}
.dfm-pickrow{margin-top:10px}
.dfm-lobby.join{display:flex;flex-direction:column;gap:12px;padding:0 0 0 20px;border-left:1px solid var(--df-edge)}
.dfm-lobby.join .dfm-listhead{margin-bottom:0}
.dfm-roomcode{width:100%;text-align:center;font:800 40px var(--df-display)!important;letter-spacing:.35em!important;text-indent:.35em;padding:12px 8px!important;text-transform:uppercase;border-radius:var(--df-r-md)!important}
.dfm-joinbtn{width:100%;justify-content:center;padding:13px!important;font-size:15px!important}
.dfm-code{display:block;font:800 34px var(--df-display);letter-spacing:.3em;text-indent:.3em;text-align:center;color:var(--df-accent,#ffb347);margin:4px 0 8px}
.dfm-pb{display:flex;align-items:center;justify-content:center;gap:8px;font:600 15px var(--df-ui);color:var(--df-ink-2)}
.dfm-pb b{color:#fff}.dfm-pb.new{color:var(--df-good);font-size:17px}.dfm-pb .ic{font-size:20px}
.dfm-lb{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:5px}
.dfm-lb li{display:flex;align-items:center;gap:10px;padding:6px 10px;border-radius:9px;background:rgba(255,255,255,.04);font:600 14.5px var(--df-ui)}
.dfm-lb .nm{flex:1;text-align:left}.dfm-lb .rk{width:24px;height:24px;border-radius:50%;display:grid;place-items:center;font:800 12px var(--df-ui);background:rgba(255,255,255,.1)}
.dfm-lb .r1{background:#e7b94b;color:#2a1c04}.dfm-lb .r2{background:#c4cad6;color:#1a1d24}.dfm-lb .r3{background:#c98a5a;color:#2a1404}
.dfm-guide{display:grid;grid-template-columns:1fr 1fr;gap:12px 22px;margin-bottom:16px;text-align:left}
.dfm-guide section{padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.04);border:1px solid var(--df-edge)}
.dfm-guide section:nth-child(1),.dfm-guide section:nth-child(2){grid-column:1/-1}
.dfm-guide h4{margin:0 0 6px;display:flex;align-items:center;gap:8px;font:700 14px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--df-accent,#ffb347)}.dfm-guide h4 .ic{font-size:18px}
.dfm-guide p{margin:6px 0 0;font:500 14px/1.5 var(--df-ui);color:var(--df-ink-2)}.dfm-guide b{color:var(--df-ink)}
.dfm-krows{display:grid;grid-template-columns:1fr 1fr;gap:4px 18px;margin-top:6px}
.dfm-krow{display:flex;align-items:center;gap:10px;font:500 14px var(--df-ui);color:var(--df-ink-2)}.dfm-krow .k{flex:0 0 auto;min-width:92px;display:flex;gap:1px}
.dfm-credits{text-align:left;font:500 14px/1.6 var(--df-ui)!important;color:var(--df-ink-2)}
/* ── dungeon picker (pk-*) ── */
.df-modal.wide.pick{width:min(1240px,100%);padding:20px 24px 22px}
.pk{display:flex;flex-direction:column;min-width:0}
.pk-head{display:flex;align-items:flex-end;justify-content:space-between;gap:14px 24px;flex-wrap:wrap;margin-right:44px}
.pk-title h3{margin:0}
.pk-tools{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.pk-search{display:flex;align-items:center;gap:8px;padding:0 12px;height:40px;min-width:240px;border-radius:99px;border:1px solid var(--df-edge);background:rgba(255,255,255,.05);color:var(--df-ink-3);transition:border-color .15s,background .15s}
.pk-search:focus-within{border-color:var(--df-accent,#ffb347);background:rgba(255,255,255,.09);color:#fff}
.pk-search input{flex:1;min-width:0;background:none;border:0;outline:0;color:#fff;font:600 15px var(--df-ui);padding:0}
.pk-search input::placeholder{color:var(--df-ink-3);font-weight:500}
.pk-sort{height:40px;border-radius:99px!important;padding:0 14px!important;width:auto!important}
.pk-filters{margin:12px 0 14px}
.pk-body{display:grid;grid-template-columns:minmax(0,1fr) minmax(330px,410px);gap:22px;height:clamp(380px,calc(92dvh - 236px),760px);min-height:0}
.pk-list{overflow-y:auto;overflow-x:hidden;min-height:0;padding:3px 8px 8px 3px;margin:-3px -8px -8px -3px;scroll-behavior:smooth;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:rgba(255,222,170,.28) transparent}
.pk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}
.pk-card{position:relative;display:flex;flex-direction:column;text-align:left;padding:0;border-radius:14px;overflow:hidden;border:1px solid var(--df-edge);background:linear-gradient(180deg,rgba(38,30,36,.95),rgba(18,14,20,.97));cursor:pointer;color:var(--df-ink);transition:transform .22s var(--df-ease),border-color .2s,box-shadow .25s;content-visibility:auto;contain-intrinsic-size:auto 250px}
.pk-card:hover,.pk-card:focus-visible{transform:translateY(-3px);border-color:color-mix(in srgb,var(--df-accent,#ffb347) 70%,transparent);box-shadow:0 14px 32px rgba(0,0,0,.55)}
.pk-card.sel{border-color:var(--df-accent,#ffb347);box-shadow:0 0 0 1px var(--df-accent,#ffb347),0 12px 30px rgba(0,0,0,.5),0 0 28px color-mix(in srgb,var(--df-accent,#ffb347) 25%,transparent)}
.pk-thumb{position:relative;display:block;aspect-ratio:640/352;background:#120d12 center/cover no-repeat;border-bottom:1px solid var(--df-edge)}
.pk-thumb:not([data-done]):before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.07) 50%,transparent 70%);background-size:200% 100%;animation:dfmShim 1.4s linear infinite}
.pk-tag{position:absolute;left:8px;top:8px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.62);font:700 10.5px var(--df-ui);letter-spacing:.16em;text-transform:uppercase;color:var(--df-ink);backdrop-filter:blur(3px)}
.pk-tag.mine{left:auto;right:8px;top:8px;color:#1a0d04;background:var(--df-accent,#ffb347)}
.pk-card[data-style=crypt] .pk-tag:first-child{color:#c7b8ff}.pk-card[data-style=cavern] .pk-tag:first-child{color:#aef0a8}.pk-card[data-style=fortress] .pk-tag:first-child{color:#ffc58a}.pk-card[data-style=scifi] .pk-tag:first-child{color:#7be8ff}
.pk-bt{position:absolute;right:8px;bottom:8px;display:flex;align-items:center;gap:4px;padding:2px 8px;border-radius:6px;background:rgba(0,0,0,.66);font:700 12px var(--df-ui);color:var(--df-good)}.pk-bt .ic{font-size:13px}
.pk-tag.mine ~ .pk-bt{right:8px}
.pk-cbody{display:flex;flex-direction:column;gap:2px;padding:10px 12px 12px}
.pk-nm{font:700 17px/1.18 var(--df-ui);letter-spacing:.02em;color:#fff;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pk-by{font:500 12.5px var(--df-ui);color:var(--df-ink-3)}
.pk-meta{display:flex;align-items:center;justify-content:space-between;margin-top:6px;font:600 12.5px var(--df-ui);color:var(--df-ink-3)}
.pk-pips{display:inline-flex;align-items:center;gap:3px}.pk-pips i{width:9px;height:9px;border-radius:2px;transform:rotate(45deg);background:rgba(255,255,255,.14)}.pk-pips i.on{background:#ff6a4a;box-shadow:0 0 6px rgba(255,106,74,.7)}
.pk-pips em{font-style:normal;margin-left:7px;letter-spacing:.06em;text-transform:uppercase;font-size:11.5px;color:var(--df-ink-2)}
.pk-pips.big i{width:12px;height:12px;gap:4px}.pk-pips.big{gap:5px}.pk-pips.big em{font-size:13px;margin-left:9px}
.pk-none{padding:34px 10px;text-align:center;color:var(--df-ink-3);font:500 15px var(--df-ui)}
.pk-detail{display:flex;flex-direction:column;gap:10px;min-height:0;overflow-y:auto;overscroll-behavior:contain;padding:2px 4px 4px 2px;scrollbar-width:thin;scrollbar-color:rgba(255,222,170,.28) transparent}
.pk .pk-back{display:none;align-self:flex-start}
.pk-dmap{position:relative;flex:0 0 auto;aspect-ratio:960/600;border-radius:14px;border:1px solid var(--df-edge-2);background:#0e0a12 center/cover no-repeat;box-shadow:inset 0 0 0 1px rgba(0,0,0,.6),0 10px 30px rgba(0,0,0,.45);overflow:hidden}
.pk-dmap.swap{animation:pkSwap .35s var(--df-ease)}@keyframes pkSwap{from{opacity:.35;filter:blur(3px)}to{opacity:1;filter:none}}
.pk-dmap[data-loading]:before{content:"";position:absolute;inset:0;background:linear-gradient(110deg,transparent 30%,rgba(255,255,255,.08) 50%,transparent 70%);background-size:200% 100%;animation:dfmShim 1.4s linear infinite}
.pk-dtag{position:absolute;left:10px;top:10px;padding:3px 10px;border-radius:7px;background:rgba(0,0,0,.62);font:700 11px var(--df-ui);letter-spacing:.2em;text-transform:uppercase;color:var(--df-accent,#ffb347);backdrop-filter:blur(3px)}
.pk-dmap[data-style=scifi] .pk-dtag{color:#7be8ff}
.pk-ftabs{position:absolute;right:10px;bottom:10px;display:flex;gap:5px}
.pk-ftab{min-width:36px;height:30px;padding:0 9px;border-radius:8px;border:1px solid var(--df-edge-2);background:rgba(0,0,0,.6);color:var(--df-ink-2);font:700 13px var(--df-ui);cursor:pointer;backdrop-filter:blur(3px);transition:all .15s}
.pk-ftab:hover{color:#fff;border-color:var(--df-accent,#ffb347)}.pk-ftab.on{background:var(--df-accent,#ffb347);color:#1a0d04;border-color:transparent}
.pk-dhead h4{margin:2px 0 0;font:800 25px/1.1 var(--df-display);letter-spacing:.04em;color:#fff}
.pk-dby{font:500 14px var(--df-ui);color:var(--df-ink-3);margin-top:3px}.pk-dby b{color:var(--df-ink-2);font-weight:700}
.pk-dbl{margin:0;font:500 14.5px/1.45 var(--df-ui);color:var(--df-ink-2)}
.pk-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.pk-st{display:flex;flex-direction:column;align-items:center;gap:1px;padding:9px 4px 7px;border-radius:11px;background:rgba(255,255,255,.05);border:1px solid var(--df-edge);min-height:64px}
.pk-st .pk-sti{font-size:17px;color:var(--df-accent,#ffb347)}.pk-st b{font:800 19px var(--df-ui);font-variant-numeric:tabular-nums;line-height:1.1}.pk-st small{font:600 10.5px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--df-ink-3)}
.pk-stats.loading .pk-st{animation:dfmShim 1.4s linear infinite;background:linear-gradient(110deg,rgba(255,255,255,.04) 30%,rgba(255,255,255,.09) 50%,rgba(255,255,255,.04) 70%) 0 0/200% 100%}
.pk-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
.pk-best{display:inline-flex;align-items:center;gap:7px;font:600 14px var(--df-ui);color:var(--df-ink-3)}.pk-best .ic{font-size:18px}.pk-best.has{color:var(--df-good)}.pk-best b{color:#fff}
.pk-legend{display:flex;flex-wrap:wrap;gap:4px 12px;font:600 11.5px var(--df-ui);color:var(--df-ink-3)}
.pk-legend span{display:inline-flex;align-items:center;gap:5px}
.lg{display:inline-block;width:10px;height:10px;border-radius:50%}.lg.spawn{background:#59ff9c}.lg.exit{background:#9d7bff}.lg.foe{background:#ff5a4a}.lg.boss{background:#ff3df0;border-radius:2px;transform:rotate(45deg)}.lg.door{background:#e0b34a;border-radius:2px}.lg.lock{background:#ff5566;border-radius:2px}.lg.stair{background:#3aaee8;border-radius:2px}
.pk-go{margin-top:auto;justify-content:center;padding:13px 18px!important;font-size:16px!important;letter-spacing:.12em;text-transform:uppercase}
@media (max-width:980px){.pk-body{grid-template-columns:minmax(0,1fr) 330px;gap:16px}.pk-grid{grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}}
@media (max-width:820px){
  .df-modal.wide.pick{padding:16px 14px 18px}
  .pk-head{margin-right:40px}.pk-tools{width:100%;flex-wrap:nowrap}.pk-search{flex:1 1 auto;min-width:0}.pk-sort{flex:0 0 auto;max-width:44%}.pk-head{margin-right:0}.pk-title{padding-right:44px}
  .pk-filters{flex-wrap:nowrap;overflow-x:auto;margin-right:-14px;padding-right:14px;scrollbar-width:none}.pk-filters::-webkit-scrollbar{display:none}.pk-filters .dfm-fchip{flex:0 0 auto}
  .pk-body{display:block;height:auto}
  .pk-list{overflow:visible;margin:0;padding:0}
  .pk-grid{grid-template-columns:1fr 1fr;gap:9px}.pk-nm{font-size:15px}.pk-cbody{padding:8px 9px 9px}.pk-pips em{display:none}.pk-by{font-size:12px}
  .pk-detail{display:none;position:fixed;inset:0;z-index:9;padding:max(14px,env(safe-area-inset-top,0px)) 14px max(14px,env(safe-area-inset-bottom,0px));background:linear-gradient(180deg,#1b141c,#0b080e);overflow-y:auto;gap:12px;animation:dfPop .24s var(--df-ease)}
  .pk.sheet .pk-detail{display:flex}.pk .pk-back{display:inline-flex;min-height:44px}
  .pk-go{position:sticky;bottom:0;min-height:52px}
  .pk-ftab{min-width:44px;height:36px}
}
@media (max-width:820px) and (hover:none){.pk-search{height:46px}.pk-sort{height:46px}}
@media (min-width:2400px) and (min-height:1300px){.df-modal.wide.pick{zoom:1.5;max-height:61dvh}}
@media (max-width:980px){.dfm-main{grid-template-columns:minmax(0,1fr) minmax(300px,380px);gap:24px}}
@media (max-width:820px){
  .dfm{overflow-y:auto;overflow-x:hidden;-webkit-overflow-scrolling:touch}
  .dfm-main{display:flex;flex-direction:column;align-items:stretch;gap:20px;padding:0 16px 8px;flex:none}
  .dfm-left{align-items:center;text-align:center}.dfm-tag{margin:10px 0 18px}
  .dfm-nav{width:100%}.dfm-minor{justify-content:center}
  .dfm-hero{flex:none;height:230px}
  .dfm-title{align-items:center;font-size:clamp(40px,13vw,64px)}
  .dfm-big .bt small{white-space:normal}
  .dfm-twocol,.dfm-guide,.dfm-krows,.dfm-actions{grid-template-columns:1fr}.dfm-lobby.join{padding:0;border-left:none}
  .dfm-ptiles{grid-template-columns:repeat(3,1fr)}
  .dfm-grid{grid-template-columns:1fr 1fr;gap:9px}.dfm-ccard .cbl{display:none}.dfm-ccard .cnm{font-size:15px}.dfm-ccard .cbody{padding:8px 9px 9px}.cdiff em{display:none}.dfm-profile{min-height:44px}.dfm-mine .mth{width:64px}
  .dfm-foot{flex:none}.dfm-keys{display:none}.dfm-sep{display:none}
}
@media (max-width:820px) and (hover:none){.dfm-big{min-height:64px}.dfm-chip,.dfm-class,.dfm-fchip{min-height:44px}}
@media (max-height:640px) and (min-width:821px){.dfm-title{font-size:clamp(34px,9vh,60px)}.dfm-tag{margin:8px 0 14px}.dfm-big{padding:8px 14px 8px 10px}.dfm-big .bi{width:40px;height:40px}.dfm-hero{max-height:210px}.dfm-abil{display:none}.dfm-top{padding-top:8px;padding-bottom:4px}}
/* big screens: scale the whole front end up so it keeps its presence at 1440p / 4K */
@media (min-width:1700px) and (min-height:940px){.dfm-main,.dfm-top,.dfm-foot{zoom:1.25}}
@media (min-width:2400px) and (min-height:1300px){.dfm-main,.dfm-top,.dfm-foot{zoom:1.6}}
@media (max-height:480px) and (orientation:landscape){.dfm{overflow-y:auto}.dfm-main{flex:none;min-height:100%}}
`;
const st = document.createElement("style");
st.textContent = css;
document.head.appendChild(st);
