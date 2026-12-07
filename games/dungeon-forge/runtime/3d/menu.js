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
    this.classes = [
      { i: 0, ic: "🛡️", n: "Knight", d: "Sword & shield · block + shield bash" },
      { i: 1, ic: "🪓", n: "Barbarian", d: "Two-handed axe · heavy crushing combos" },
      { i: 2, ic: "🔮", n: "Sorceress", d: "Fire & frost bolts · burn / slow" },
      { i: 3, ic: "🗡️", n: "Rogue", d: "Dual daggers · fast, stacking poison" },
    ];
    this.root = el(`<div class="dfm">
      <div class="dfm-bg"></div>
      <div class="dfm-bgshade"></div>
      <div class="dfm-card">
        <div class="dfm-left">
          <div class="dfm-title">DUNGEON<span> FORGE</span></div>
          <div class="dfm-tag">Build dungeons with friends. Then try to escape them.</div>
          <div class="dfm-btns">
            <button class="dfm-big" data-a="build">⚒️ &nbsp;BUILD A DUNGEON</button>
            <button class="dfm-big alt" data-a="play">▶ &nbsp;PLAY A DUNGEON</button>
            <button class="dfm-big online" data-a="online">🌐 &nbsp;PLAY WITH FRIENDS</button>
          </div>
          <div class="dfm-profile">
            <input data-a="name" name="playerName" maxlength="14" value="${esc(prof.name)}" title="Your name" placeholder="Your name">
            <button class="dfm-skin" data-a="gear" title="Settings">⚙️</button>
          </div>
          <div class="dfm-foot">
            <button data-a="how" class="dfm-help">📖 How to play</button>
            <button data-a="ach" class="dfm-help">🏆 Achievements</button>
            <button data-a="credits" class="dfm-link">Credits</button>
          </div>
        </div>
        <div class="dfm-right">
          <div class="dfm-classhead">CHOOSE YOUR CLASS <span class="dfm-cname" data-a="cname"></span></div>
          <div class="dfm-hero"><canvas data-a="preview"></canvas><div class="dfm-herohint" data-a="herohint">drag to rotate</div></div>
          <div class="dfm-classes">${this.classes.map((c) => `<button class="dfm-class ${c.i === prof.skin ? "on" : ""}" data-skin="${c.i}">
            <span class="ci">${c.ic}</span><span class="ctx"><span class="cn">${c.n}</span><span class="cd">${c.d}</span></span></button>`).join("")}</div>
        </div>
      </div>
    </div>`);
    this.g.container.appendChild(this.root);
    const q = (s) => this.root.querySelector(s);
    q('[data-a="name"]').onchange = (e) => { const p = this.profile(); p.name = e.target.value.slice(0, 14) || p.name; this.saveProfile(p); };
    // live 3D character preview of the selected class
    try { this.preview = new CharPreview(this.g, q('[data-a="preview"]')); this.preview.setClass(this.classes[prof.skin % 4].n.toLowerCase()); q('[data-a="cname"]').textContent = "· " + this.classes[prof.skin % 4].n; } catch (e) { console.warn("[menu] preview:", e); const h = q('[data-a="hero"]'); }
    this.root.querySelectorAll(".dfm-class").forEach((b) => b.onclick = () => {
      const p = this.profile(); p.skin = +b.dataset.skin; this.saveProfile(p);
      this.root.querySelectorAll(".dfm-class").forEach((x) => x.classList.toggle("on", x === b));
      const cl = this.classes[p.skin % 4];
      if (this.preview) this.preview.setClass(cl.n.toLowerCase());
      const cn = q('[data-a="cname"]'); if (cn) cn.textContent = "· " + cl.n;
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
  hide() { if (this.preview) { this.preview.dispose(); this.preview = null; } if (this.root) { this.root.remove(); this.root = null; } this.g.hud.closeModal(); }
  update() {}

  async _checkHash() {
    const m = location.hash.match(/#d=(DF1\.[A-Za-z0-9_-]+)/);
    if (!m) return;
    const d = await D.decodeShare(m[1]);
    history.replaceState(null, "", location.pathname + location.search);
    if (d) {
      this.g.hud.modal(`<h3>Shared dungeon</h3>
        <div class="df-lb">「<b>${esc(d.name)}</b>」 by ${esc(d.author)} · ${d.theme === "scifi" ? "🤖 sci-fi" : "🏰 fantasy"} · ${d.floors.length} floor(s)</div>
        <div class="df-selrow">
          <button data-a="p" class="df-btn accent">▶ Play it</button>
          <button data-a="e" class="df-btn">⚒ Open in builder</button>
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
      <div class="dfm-row">
        <span>${m.theme === "scifi" ? "🤖" : "🏰"} <b>${esc(m.name)}</b>${m.pinnedFrom ? ` <span class="dim">· by ${esc(m.pinnedFrom)}</span>` : ""}</span>
        <span class="dfm-rowbtns">
          <button data-code="${i}" class="df-btn" title="Copy this dungeon's share code">📋 Code</button>
          <button data-edit="${i}" class="df-btn">⚒ Edit</button>
          <button data-del="${i}" class="df-btn danger">🗑</button>
        </span>
      </div>`).join("");
    // owner spec: no theme/template grid — just Continue, New Build, My Dungeons
    // (each with its share CODE) and the import row. Theme switches in-builder.
    const last = mine[0];
    this.g.hud.modal(`<h3>⚒️ Build</h3>
      <div class="df-selrow" style="flex-direction:column;gap:9px;margin-top:4px">
        ${last ? `<button data-a="cont" class="df-btn accent dfm-pbtn">▶ &nbsp;Continue — “${esc(last.name)}”</button>` : ""}
        <button data-a="newb" class="df-btn dfm-pbtn">✨ &nbsp;New Build</button>
      </div>
      ${mine.length ? `<div class="dfm-listhead">MY DUNGEONS</div>${rows}` : ""}
      <div class="dfm-listhead" style="margin-top:6px">HAVE A SHARE CODE FROM A FRIEND?</div>
      <div class="df-selrow"><input data-a="code" name="shareCode" placeholder="paste a share code to edit their dungeon (DF1.…)" style="flex:1" class="df-name"><button data-a="imp" class="df-btn">Import</button></div>`,
      (m) => {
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
          try { await navigator.clipboard.writeText(code); this.g.hud.toast("📋 Share code copied — send it to a friend!", "info"); }
          catch (e) { prompt("Copy this dungeon's share code:", code); }
        });
        m.querySelectorAll("[data-edit]").forEach((b) => b.onclick = () => {
          const d = D.sanitize(mine[+b.dataset.edit].json);
          if (d) { this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); }
        });
        m.querySelectorAll("[data-del]").forEach((b) => b.onclick = () => {
          mine.splice(+b.dataset.del, 1);
          localStorage.setItem(LS + "dungeons", JSON.stringify(mine));
          this.g.hud.closeModal(); this.buildFlow();
        });
        m.querySelector('[data-a="imp"]').onclick = async () => {
          const code = m.querySelector('[data-a="code"]').value.trim();
          const d = code.startsWith("DF1.") ? await D.decodeShare(code) : await this.cloud.fetchDungeon(code);
          if (d) { this.g.hud.closeModal(); this.g.setMode("build", { dungeon: d }); }
          else this.g.hud.toast("Couldn't read that code", "warn");
        };
      });
  }

  playFlow() {
    const mine = this.myDungeons();
    const best = this.bestTimes();
    // ONE carousel of all built-in dungeons (owner spec: no FEATURED/BY PLAYERS split)
    const catalog = [
      { key: "sample-f", name: "The Forge Trials", author: "ForgeFlow", theme: "fantasy", difficulty: 2,
        blurb: "Locked doors, lava ledges, two floors of trials.", make: () => sampleDungeon("fantasy"), score: "sample:fantasy" },
      { key: "sample-s", name: "Meltdown Facility", author: "ForgeFlow", theme: "scifi", difficulty: 2,
        blurb: "Turrets and coolant leaks, two decks down.", make: () => sampleDungeon("scifi"), score: "sample:scifi" },
      ...COMMUNITY.map((c) => ({ key: c.key, name: c.name, author: c.author, theme: c.theme, difficulty: c.difficulty,
        blurb: c.blurb, make: () => c.build(), score: "community:" + c.key })),
    ];
    const skulls = (n) => "💀".repeat(Math.max(1, Math.min(3, n)));
    const cards = catalog.map((c, i) => `
      <button class="dfm-ccard" data-c="${i}" title="${esc(c.blurb)}">
        <span class="cth">${c.theme === "scifi" ? "🤖" : "🏰"}</span>
        <span class="cnm">${esc(c.name)}</span>
        <span class="cby">by ${esc(c.author)}</span>
        <span class="cdf">${skulls(c.difficulty)} <span class="cdl">${["", "easy", "tricky", "brutal"][c.difficulty] || ""}</span></span>
        <span class="cbl">${esc(c.blurb)}</span>
        ${best[c.score] != null ? `<span class="cbt">best ${fmtTime(best[c.score])}</span>` : ""}
      </button>`).join("");
    // MY DUNGEONS = the player's pins: their own builds + code-loaded imports
    const row = (label, meta, best_, attrs) => `
      <div class="dfm-row">
        <span>${label}<br><span class="dim">${meta}${best_ != null ? ` · best ${fmtTime(best_)}` : ""}</span></span>
        <span class="dfm-rowbtns"><button ${attrs} class="df-btn accent">▶ Play</button></span>
      </div>`;
    const rows = mine.map((m, i) => row(
      `${m.theme === "scifi" ? "🤖" : "🏰"} <b>${esc(m.name)}</b>${m.pinnedFrom ? ` <span class="dim">· by ${esc(m.pinnedFrom)}</span>` : ""}`,
      `${m.theme} · diff ${m.difficulty}`, best["local:" + m.name], `data-play="${i}"`)).join("");
    this.g.hud.modal(`<h3>▶ Escape a dungeon</h3>
      <div class="dfm-listhead">DUNGEONS</div>
      <div class="dfm-carwrap">
        <button class="dfm-cararrow left" data-a="cl">‹</button>
        <div class="dfm-carousel" data-a="car">${cards}</div>
        <button class="dfm-cararrow right" data-a="cr">›</button>
      </div>
      <div class="dfm-listhead">MY DUNGEONS</div>
      ${mine.length ? rows : `<div class="df-lb">Your builds and any dungeon you load with a code get pinned here.</div>`}
      <div class="df-selrow" style="margin-top:8px"><input data-a="code" name="dungeonCode" placeholder="dungeon code (from a friend) — loads AND pins it here" style="flex:1" class="df-name"><button data-a="go" class="df-btn">Load</button></div>`,
      (m) => {
        // drag-to-scroll ("hold scroll"): grab anywhere on the shelf and pull
        const car = m.querySelector('[data-a="car"]');
        let drag = null;
        car.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, s: car.scrollLeft, moved: false }; });
        car.addEventListener("pointermove", (e) => {
          if (!drag) return;
          if (Math.abs(e.clientX - drag.x) > 6 && !drag.moved) { drag.moved = true; try { car.setPointerCapture(e.pointerId); } catch (err) {} }
          car.scrollLeft = drag.s - (e.clientX - drag.x);
        });
        const endDrag = () => { if (drag && drag.moved) car._suppressClick = true; drag = null; setTimeout(() => { car._suppressClick = false; }, 0); };
        car.addEventListener("pointerup", endDrag); car.addEventListener("pointercancel", endDrag);
        m.querySelectorAll("[data-c]").forEach((b) => b.onclick = () => {
          if (car._suppressClick) return;                       // it was a drag, not a pick
          const c = catalog[+b.dataset.c];
          this.g.audio.sfx("confirm"); this.g.hud.closeModal();
          this.startEscape(c.make(), "menu", c.score);
        });
        m.querySelector('[data-a="cl"]').onclick = () => { this.g.audio.sfx("ui"); car.scrollLeft -= 220; };
        m.querySelector('[data-a="cr"]').onclick = () => { this.g.audio.sfx("ui"); car.scrollLeft += 220; };
        m.querySelectorAll("[data-play]").forEach((b) => b.onclick = () => {
          const entry = mine[+b.dataset.play];
          const d = D.sanitize(entry.json);
          if (!d) return;
          const v = D.validate(d);
          if (!v.ok) { this.g.hud.toast("This dungeon isn't playable: " + v.problems[0].msg, "warn"); return; }
          this.g.hud.closeModal();
          this.startEscape(d, "menu", entry.cloudId ? "cloud:" + entry.cloudId : "local:" + d.name, entry.cloudId);
        });
        m.querySelector('[data-a="go"]').onclick = async () => {
          const code = m.querySelector('[data-a="code"]').value.trim();
          const d = code.startsWith("DF1.") ? await D.decodeShare(code) : await this.cloud.fetchDungeon(code);
          if (!d) { this.g.hud.toast("Couldn't load that code", "warn"); return; }
          // PIN it: code-loaded dungeons save into My Dungeons (owner spec)
          const list = this.myDungeons();
          if (!list.some((x) => x.name === d.name)) {
            list.unshift({ name: d.name, theme: d.theme, difficulty: d.difficulty, json: D.serialize(d),
                           savedAt: Date.now(), cloudId: code.startsWith("DF1.") ? null : code.toUpperCase(), pinnedFrom: d.author || "a friend" });
            localStorage.setItem(LS + "dungeons", JSON.stringify(list.slice(0, 40)));
            this.g.hud.toast("📌 Pinned to My Dungeons", "info");
          }
          this.g.hud.closeModal();
          this.startEscape(d, "menu", code.startsWith("DF1.") ? "local:" + d.name : "cloud:" + code.toUpperCase(), code.startsWith("DF1.") ? null : code.toUpperCase());
        };
      });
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
    this.g.hud.modal(`<h3>Leave the run?</h3><div class="df-selrow">
      <button data-a="y" class="df-btn danger">Leave</button><button data-a="n" class="df-btn accent">Keep playing</button></div>`, (m) => {
      m.querySelector('[data-a="y"]').onclick = () => { this.g.hud.closeModal(); this.afterRun(this.g.escape); };
      m.querySelector('[data-a="n"]').onclick = () => this.g.hud.closeModal();
    });
  }

  /** Esc during a run → pause menu with live run stats. */
  pauseOverlay(escMode) {
    const run = escMode && escMode.run, me = run && run.players.find((p) => p.id === escMode.myId);
    const kills = run ? run.enemies.filter((e) => !e.alive).length : 0;
    const chips = run ? `
      <div class="dfm-pchips">
        <span class="dfm-pchip">⏱ ${fmtTime(run.time)}</span>
        <span class="dfm-pchip">🗺 Floor ${(me ? me.f : 0) + 1}/${escMode.d.floors.length}</span>
        <span class="dfm-pchip">💰 ${me ? me.gold : 0}</span>
        <span class="dfm-pchip">⚔ ${kills} slain</span>
        <span class="dfm-pchip">⭐ Lv ${me && me.level || 1}</span>
      </div>` : "";
    this.g.hud.modal(`<div class="dfm-pausehead"><span class="pico">⏸</span><h3>Paused</h3></div>
      ${chips}
      <div class="dfm-pausetip">${this.g.session ? "Multiplayer keeps running — the dungeon waits for no one, enemies keep prowling." : "The run clock and every enemy are frozen until you resume."}</div>
      <div class="df-selrow" style="flex-direction:column;gap:9px">
        <button data-a="resume" class="df-btn accent dfm-pbtn">▶ &nbsp;Resume</button>
        <button data-a="set" class="df-btn dfm-pbtn">⚙ &nbsp;Settings</button>
        <button data-a="quit" class="df-btn danger dfm-pbtn">🚪 &nbsp;Leave run</button>
      </div>`, (m) => {
      m.querySelector('[data-a="resume"]').onclick = () => {
        this.g.hud.closeModal();
        // only first-person plays under pointer lock; third-person keeps a free
        // cursor (RMB-drag orbit) — re-locking here silently switched schemes
        if (escMode && escMode.fp) this.g.renderer.domElement.requestPointerLock();
      };
      m.querySelector('[data-a="set"]').onclick = () => this.g.showSettings(() => this.pauseOverlay(escMode));
      m.querySelector('[data-a="quit"]').onclick = () => { this.g.hud.closeModal(); this.afterRun(escMode); };
    });
  }
  confirmLeaveBuilder() {
    const b = this.g.builder;
    this.saveDungeon(b.d);
    if (this.g.session) {
      this.g.hud.modal(`<h3>Leave the co-build room?</h3><div class="df-selrow">
        <button data-a="y" class="df-btn danger">Leave room</button><button data-a="n" class="df-btn accent">Stay</button></div>`, (m) => {
        m.querySelector('[data-a="y"]').onclick = () => { this.g.hud.closeModal(); this.leaveSession(); this.g.setMode("menu"); };
        m.querySelector('[data-a="n"]').onclick = () => this.g.hud.closeModal();
      });
      return;
    }
    this.g.setMode("menu", { toast: "Dungeon saved 💾" });
  }

  async reportScore(escMode, res, elLb) {
    const me = escMode.me();
    const t = res.time;
    const key = escMode.opts.scoreKey;
    let html = "";
    if (key) {
      const isNew = this.saveBest(key, t);
      if (isNew) html += `🏅 <b>New personal best!</b><br>`;
      else html += `Personal best: <b>${fmtTime(this.bestTimes()[key])}</b><br>`;
    }
    if (elLb) elLb.innerHTML = html || "…";
    // cloud leaderboard
    if (escMode.opts.cloudId) {
      const prof = this.profile();
      await this.cloud.submitScore(escMode.opts.cloudId, prof.name, Math.round(t * 1000), me ? me.deaths : 0);
      const rows = await this.cloud.topScores(escMode.opts.cloudId, 5);
      if (rows && rows.length && elLb) {
        html += `<div class="dfm-listhead" style="margin-top:8px">FASTEST ESCAPES</div>` +
          rows.map((r, i) => `${["🥇", "🥈", "🥉", "4.", "5."][i]} ${esc(r.player)} — <b>${fmtTime(r.time_ms / 1000)}</b>`).join("<br>");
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
    this.g.hud.modal(`<h3>🔗 Share “${esc(d.name)}”</h3>
      ${v.ok ? "" : `<div class="df-vbad">⚠ Not solvable yet — friends can open it in the builder but not beat it.</div>`}
      <div class="dfm-listhead">LINK (works anywhere)</div>
      <div class="df-selrow"><input class="df-name" name="shareUrl" style="flex:1" readonly value="${esc(url)}"><button data-a="cp" class="df-btn">Copy</button></div>
      <div class="dfm-listhead" style="margin-top:10px">CLOUD CODE + LEADERBOARD</div>
      <div class="df-lb" data-a="cloud">Publish to get a short code friends can type in, plus a global fastest-escape leaderboard.</div>
      <div class="df-selrow"><button data-a="pub" class="df-btn accent" ${v.ok ? "" : "disabled"}>☁ Publish</button></div>`,
      (m) => {
        m.querySelector('[data-a="cp"]').onclick = (e) => { navigator.clipboard.writeText(url).catch(() => {}); e.target.textContent = "Copied!"; };
        m.querySelector('[data-a="pub"]').onclick = async (e) => {
          e.target.disabled = true; e.target.textContent = "Publishing…";
          const prof = this.profile();
          d.author = prof.name;
          const r = await this.cloud.publishDungeon(d);
          const box = m.querySelector('[data-a="cloud"]');
          if (r && r.code) {
            const list = this.myDungeons();
            const i = list.findIndex((x) => x.name === d.name);
            if (i >= 0) { list[i].cloudId = r.code; localStorage.setItem(LS + "dungeons", JSON.stringify(list)); }
            box.innerHTML = `Code: <b style="font-size:22px;letter-spacing:4px">${r.code}</b><br>Friends: PLAY → enter this code. Fastest times go on its leaderboard.`;
            e.target.textContent = "Published ✔";
          } else {
            box.innerHTML = "☁ Cloud publish unavailable right now — the share LINK above still works!";
            e.target.textContent = "☁ Publish";
            e.target.disabled = false;
          }
        };
      });
  }

  // ── multiplayer ─────────────────────────────────────────────────────────────
  onlineFlow() {
    const mine = this.myDungeons();
    this.g.hud.modal(`<h3>🌐 Play with friends</h3>
      <div class="df-lb">One of you hosts a room and shares the 4-letter code. Build together in real time, then playtest the dungeon co-op — or straight up co-op an escape.</div>
      <div class="dfm-listhead">HOST</div>
      <div class="df-selrow" style="margin-bottom:8px">
        <button data-a="hbuildf" class="df-btn" style="flex:1">⚒ Co-build 🏰</button>
        <button data-a="hbuilds" class="df-btn" style="flex:1">⚒ Co-build 🤖</button>
      </div>
      ${mine.length ? `<div class="df-selrow" style="margin-bottom:8px">
        <select data-a="pick" class="df-diff" style="flex:1">${mine.map((m, i) => `<option value="${i}">${esc(m.name)} (${m.theme})</option>`).join("")}</select>
        <button data-a="hplay" class="df-btn">▶ Co-op escape</button>
      </div>` : ""}
      <div class="df-selrow" style="margin-bottom:8px">
        <button data-a="hsample" class="df-btn" style="flex:1">▶ Co-op the Forge Trials (sample)</button>
      </div>
      <div class="dfm-listhead">JOIN</div>
      <div class="df-selrow"><input data-a="code" name="roomCode" class="df-name" maxlength="4" placeholder="CODE" style="flex:1;text-align:center;letter-spacing:6px;text-transform:uppercase"><button data-a="join" class="df-btn accent">JOIN</button></div>`,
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
        m.querySelector('[data-a="join"]').onclick = () => {
          const code = m.querySelector('[data-a="code"]').value.trim().toUpperCase();
          if (code.length >= 3) { this.g.hud.closeModal(); this.joinRoom(code); }
        };
      });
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
    this.g.hud.modal(`<h3>How to play</h3><div class="df-lb" style="max-width:440px">
      <b>⚒ Builder:</b> paint floor tiles (drag), raise <b>🧱 walls</b> on the grid lines (drop a 🚪 door right on a wall), then place chests, keys, enemies, traps, NPCs, lights and decorations. Select an edge door to toggle its <b>🔒 lock</b> — locked doors need a 🗝️ key, so place one on the floor, in a chest, or on an enemy. <b>Stairs</b> go both ways: Up grows a floor above, Down digs a sublevel below (6 floors max), and every landing is marked with a glowing ring. The ✔ chip tells you live whether your dungeon is solvable.<br><br>
      <b>▶ Escape:</b> WASD + mouse. <b>LMB</b> combo attack (chain 1→2→3!) · <b>RMB/F</b> class ability · <b>R</b> frost (Sorceress) · <b>Space</b> jump (hop over spikes &amp; pits!) · <b>E</b> interact / <b>open the glowing 💰 chest</b> · <b>Q</b> potion · <b>Shift</b> sprint · <b>V</b> first/third person · <b>Tab</b> target. Walk onto stairs to change floors. Find keys, open the way, survive the guardians, reach the 🌀 portal. Fastest time wins the leaderboard.<br><br>
      <b>🎮 Gamepad:</b> left stick move · right stick camera · <b>A</b> jump · <b>X</b>/<b>RT</b> attack · <b>Y</b>/<b>LT</b> ability · <b>B</b> interact · <b>RB</b> frost · <b>LB</b> target · d-pad ↑ potion · ↓ mana · ← chain · <b>L3</b> sprint · <b>Start</b> pause.<br>
      <b>📱 Touch:</b> left stick moves · drag the view to turn the camera · tap to attack · ATK / SPEC / USE / JUMP buttons · tap a hotbar slot to use it · ⏸ pauses. In the builder, tap places and drag paints; ROT and DEL rotate and delete.<br><br>
      <b>⚔ Classes:</b> Knight (sword + shield block + bash) · Barbarian (2-handed axe, crushing blows) · Sorceress (fire burns + frost slows) · Rogue (dual daggers, stacking poison). Pick on the main menu.<br><br>
      <b>🌐 Friends:</b> host shares a 4-letter code. Everyone builds the same dungeon live, and PLAYTEST launches a co-op escape for the whole room.</div>
      <div class="df-selrow"><button data-a="ok" class="df-btn accent">Got it</button></div>`,
      (m) => m.querySelector('[data-a="ok"]').onclick = () => this.g.hud.closeModal());
  }

  credits() {
    this.g.hud.modal(`<h3>Credits</h3><div class="df-lb" style="max-width:430px">
      A ForgeFlow Games original.<br><br>
      <b>3D kits:</b> Kenney (kenney.nl) Modular Dungeon + Space kits, Graveyard, Pirate & Platformer kits — CC0.<br>
      <b>Creatures:</b> Quaternius monsters (CC0) · Poly Pizza community models — Spider &amp; Rat by Quaternius, Skeleton/Zombie/Slime (CC0), “Animated Robot” &amp; “Mech” (CC0), “Bot Drone” by Luke Sanderson (CC-BY), “Plasma Turret” by Kai Bracher (CC-BY), “Sci Fi Crate” (CC0), “Desktop computer” (CC-BY) · Cultist, Ogre, Cyborg &amp; Sentinel are Dungeon Forge originals.<br>
      <b>Heroes:</b> original Dungeon Forge characters (Meshy AI) with Mixamo animations.<br>
      <b>Props:</b> Kenney kits (CC0) + procedural torches, barrels, chests, doors and traps.<br>
      <b>Music:</b> OpenGameArt / Jamendo tracks (CC) · SFX: Kenney RPG/Impact/Interface packs (CC0) + procedural WebAudio.<br>
      Full list in CREDITS.md.</div>
      <div class="df-selrow"><button data-a="ok" class="df-btn accent">Close</button></div>`,
      (m) => m.querySelector('[data-a="ok"]').onclick = () => this.g.hud.closeModal());
  }
}

// sample dungeons moved to sim/community.js (node-testable); re-exported for compat
export { sampleDungeon };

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
.dfm{position:absolute;inset:0;z-index:30;display:flex;align-items:center;justify-content:center;font-family:'Segoe UI',system-ui,sans-serif;color:#e8ecff}
.dfm-bg{position:absolute;inset:0;background:url('${new URL("../../thumbnail.png", import.meta.url).href}') center/cover no-repeat;animation:dfmZoom 36s ease-in-out infinite alternate}
.dfm-bgshade{position:absolute;inset:0;background:radial-gradient(1100px 640px at 50% 42%,rgba(8,6,14,.30),rgba(8,6,14,.86)),linear-gradient(rgba(8,6,14,.25),rgba(8,6,14,.6))}
@keyframes dfmZoom{from{transform:scale(1)}to{transform:scale(1.07)}}
/* two-column card: left = title/buttons/profile · right = 3D hero + class picker */
.dfm-card{position:relative;display:flex;gap:26px;align-items:stretch;background:rgba(8,10,18,.84);border:1px solid rgba(150,170,255,.25);border-radius:24px;padding:26px 30px;backdrop-filter:blur(6px);max-width:94vw;max-height:94vh;overflow:auto}
.dfm-left{display:flex;flex-direction:column;justify-content:center;text-align:center;min-width:300px}
.dfm-right{display:flex;flex-direction:column;width:290px;border-left:1px solid rgba(150,170,255,.14);padding-left:24px}
.dfm-title{font-size:46px;font-weight:900;letter-spacing:3px;text-shadow:0 0 34px var(--df-accent,#ffb347)}
.dfm-title span{color:var(--df-accent,#ffb347)}
.dfm-tag{opacity:.78;font-size:13.5px;margin:5px 0 20px;letter-spacing:.4px}
.dfm-btns{display:flex;flex-direction:column;gap:11px;margin-bottom:16px}
.dfm-big{font-size:17px;font-weight:800;letter-spacing:1px;padding:14px 26px;border-radius:14px;border:1px solid rgba(150,170,255,.3);background:linear-gradient(180deg,rgba(40,48,80,.9),rgba(24,28,48,.9));color:#fff;cursor:pointer;transition:all .15s}
.dfm-big:hover{transform:translateY(-2px);border-color:var(--df-accent,#ffb347);box-shadow:0 6px 24px rgba(0,0,0,.4)}
.dfm-big.alt{background:linear-gradient(180deg,rgba(70,45,25,.9),rgba(40,26,16,.9))}
.dfm-big.online{background:linear-gradient(180deg,rgba(25,60,55,.9),rgba(14,34,32,.9))}
.dfm-profile{display:flex;gap:10px;justify-content:center;align-items:center;margin-bottom:14px}
.dfm-profile input{background:rgba(16,20,34,.9);border:1px solid rgba(150,170,255,.3);color:#fff;border-radius:10px;padding:9px 13px;font-weight:800;text-align:center;width:150px}
.dfm-skin{width:42px;height:42px;font-size:21px;background:rgba(16,20,34,.9);border:1px solid rgba(150,170,255,.3);border-radius:10px;cursor:pointer;color:#fff}
.dfm-skin.on{border-color:var(--df-accent,#ffb347);box-shadow:0 0 12px rgba(255,180,70,.35)}
.dfm-classhead{font-size:11px;font-weight:800;letter-spacing:2px;color:#c3ccf0;margin:0 0 8px;text-align:left}
.dfm-cname{color:var(--df-accent,#ffb347)}
.dfm-hero{position:relative;height:210px;border-radius:14px;background:radial-gradient(circle at 50% 35%,rgba(90,80,160,.28),rgba(10,10,22,.5));border:1px solid rgba(150,170,255,.18);margin-bottom:10px;overflow:hidden}
.dfm-hero canvas{width:100%;height:100%;display:block;touch-action:none;cursor:grab}
.dfm-herohint{position:absolute;bottom:6px;left:0;right:0;text-align:center;font-size:10px;letter-spacing:1px;opacity:.45}
.dfm-classes{display:grid;grid-template-columns:1fr 1fr;gap:7px}
.dfm-class{display:flex;align-items:center;text-align:left;gap:8px;background:rgba(20,24,40,.92);border:1px solid rgba(150,170,255,.25);border-radius:12px;padding:8px 9px;cursor:pointer;transition:all .13s}
.dfm-class:hover{border-color:rgba(150,170,255,.55);transform:translateY(-1px);background:rgba(30,36,60,.95)}
.dfm-class.on{border-color:var(--df-accent,#ffb347);box-shadow:0 0 14px rgba(255,180,70,.3);background:rgba(46,42,78,.95)}
.dfm-class .ci{font-size:22px;flex:0 0 auto}
.dfm-class .ctx{display:flex;flex-direction:column;gap:1px;min-width:0}
.dfm-class .cn{font-size:13.5px;font-weight:800;letter-spacing:.3px;color:#f3f6ff}
.dfm-class .cd{font-size:10px;line-height:1.25;color:#aeb7dd}
.dfm-class.on .cn{color:#fff} .dfm-class.on .cd{color:#d7ddf5}
.dfm-foot{display:flex;gap:10px;justify-content:center;align-items:center;margin-top:16px}
.dfm-help{background:rgba(255,180,70,.14);border:1px solid var(--df-accent,#ffb347);color:#ffd9a0;cursor:pointer;font-size:13px;font-weight:800;padding:8px 16px;border-radius:11px;transition:all .13s}
.dfm-help:hover{background:rgba(255,180,70,.26);color:#fff}
.dfm-link{background:none;border:none;color:#aab6e8;cursor:pointer;font-size:12.5px;text-decoration:underline}
.dfm-row{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 6px;border-bottom:1px solid rgba(150,170,255,.12);font-size:14px;text-align:left;border-radius:8px;transition:background .12s}
.dfm-row:hover{background:rgba(90,110,220,.10)}
.dfm-rowbtns{display:flex;gap:6px}
.dfm-listhead{font-size:11px;font-weight:800;letter-spacing:2px;color:var(--df-accent,#ffb347);opacity:.9;margin:12px 0 5px;text-align:left;display:flex;align-items:center;gap:8px}
.dfm-listhead:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,rgba(255,179,71,.35),transparent)}
/* ── "by players" carousel ── */
.dfm-carwrap{position:relative;margin:2px 0 4px}
.dfm-carwrap:before,.dfm-carwrap:after{content:"";position:absolute;top:0;bottom:10px;width:26px;z-index:1;pointer-events:none}
.dfm-carwrap:before{left:0;background:linear-gradient(90deg,rgba(16,19,34,.95),transparent)}
.dfm-carwrap:after{right:0;background:linear-gradient(-90deg,rgba(16,19,34,.95),transparent)}
.dfm-carousel{display:flex;gap:9px;overflow-x:auto;padding:4px 26px 10px;cursor:grab;user-select:none;
  scrollbar-width:thin;scrollbar-color:rgba(255,179,71,.55) rgba(150,170,255,.10)}
.dfm-carousel:active{cursor:grabbing}
.dfm-carousel::-webkit-scrollbar{height:6px}
.dfm-carousel::-webkit-scrollbar-track{background:rgba(150,170,255,.10);border-radius:99px;margin:0 26px}
.dfm-carousel::-webkit-scrollbar-thumb{background:linear-gradient(90deg,#c98a2e,#ffb347);border-radius:99px}
.dfm-carousel::-webkit-scrollbar-thumb:hover{background:#ffc76a}
.dfm-ccard{flex:0 0 172px;display:flex;flex-direction:column;align-items:flex-start;gap:3px;padding:11px 12px;border-radius:13px;text-align:left;cursor:pointer;color:#eef;
  border:1px solid rgba(150,170,255,.26);background:linear-gradient(160deg,rgba(44,52,88,.9),rgba(22,26,44,.92));transition:all .14s}
.dfm-ccard:hover{border-color:var(--df-accent,#ffb347);transform:translateY(-3px);box-shadow:0 8px 22px rgba(0,0,0,.45)}
.dfm-ccard .cth{font-size:20px;line-height:1}
.dfm-ccard .cnm{font-size:13px;font-weight:800;line-height:1.15;color:#f3f6ff}
.dfm-ccard .cby{font-size:10px;color:#9fb0e8;font-style:italic}
.dfm-ccard .cdf{font-size:10.5px;margin-top:2px} .dfm-ccard .cdl{opacity:.65;font-weight:700;letter-spacing:.4px}
.dfm-ccard .cbl{font-size:9.5px;line-height:1.3;color:#aeb7dd;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.dfm-ccard .cbt{font-size:9.5px;color:#7dffb0;font-weight:800;margin-top:2px}
.dfm-cararrow{position:absolute;top:50%;transform:translateY(-50%);z-index:2;width:24px;height:44px;border-radius:9px;border:1px solid rgba(150,170,255,.3);
  background:rgba(14,17,30,.88);color:#cfd6f4;font-size:19px;font-weight:800;cursor:pointer;transition:all .12s;display:flex;align-items:center;justify-content:center}
.dfm-cararrow:hover{border-color:var(--df-accent,#ffb347);color:#fff}
.dfm-cararrow.left{left:-2px} .dfm-cararrow.right{right:-2px}
/* ── pause menu ── */
.dfm-pausehead{display:flex;align-items:center;justify-content:center;gap:10px;margin-bottom:2px}
.dfm-pausehead .pico{font-size:22px;filter:drop-shadow(0 0 8px rgba(255,179,71,.6))}
.dfm-pausehead h3{margin:0}
.dfm-pchips{display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:8px 0 2px}
.dfm-pchip{font-size:11.5px;font-weight:800;letter-spacing:.3px;color:#e6ebff;background:linear-gradient(160deg,rgba(52,62,104,.85),rgba(26,30,52,.9));border:1px solid rgba(150,170,255,.28);border-radius:999px;padding:5px 11px}
.dfm-pausetip{font-size:12px;color:#9aa6cf;font-style:italic;margin:8px 0 12px;text-align:center}
.dfm-pbtn{width:100%;padding:12px 18px;font-size:14.5px;border-radius:12px;transition:all .13s}
.dfm-pbtn:hover{transform:translateY(-1px)}
.dfm-tmplhead{font-size:12px;font-weight:800;letter-spacing:1px;opacity:.85;margin:8px 0 5px;text-align:left}
.dfm-tmplrow{display:flex;gap:7px;margin-bottom:4px}
.df-tmpl{flex:1;display:flex;flex-direction:column;align-items:center;gap:1px;padding:9px 6px;border-radius:11px;border:1px solid rgba(150,170,255,.28);background:linear-gradient(180deg,rgba(40,48,80,.85),rgba(24,28,48,.85));color:#eef;cursor:pointer;transition:all .13s}
.df-tmpl:hover{border-color:var(--df-accent,#ffb347);transform:translateY(-2px);box-shadow:0 5px 16px rgba(0,0,0,.35)}
.df-tmpl .ti{font-size:20px;line-height:1}
.df-tmpl .tl{font-size:12.5px;font-weight:800}
.df-tmpl .td{font-size:9.5px;opacity:.6}
@media (max-width:820px){ .dfm-card{flex-direction:column;gap:14px;padding:20px 20px} .dfm-right{width:auto;border-left:none;border-top:1px solid rgba(150,170,255,.14);padding-left:0;padding-top:14px} .dfm-left{min-width:0} .dfm-title{font-size:34px} .dfm-hero{height:150px} }
@media (max-height:560px){ .dfm-hero{height:120px} .dfm-title{font-size:34px} .dfm-tag{margin-bottom:12px} .dfm-big{padding:11px 22px;font-size:15px} }
`;
const st = document.createElement("style");
st.textContent = css;
document.head.appendChild(st);
