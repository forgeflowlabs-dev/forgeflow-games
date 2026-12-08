/**
 * Dungeon Forge — runtime/3d/hud.js
 * All in-game DOM: builder top bar + tool palette + selection panel (with the
 * door LOCK toggle), validation modal, escape HUD (health/mana, keys, gold,
 * timer, minimap with explored fog, interact prompt), toasts, results screen.
 */
const V = new URL(import.meta.url).search;
const D = await import("../sim/dungeon.js" + V);
const E = await import("../sim/escape_sim.js" + V);
const { TOOLS, PROP_TOOLS, PROP_TOOL_IDS, FLOOR_MODES, WALL_MODES } = await import("./builder.js" + V);
const { fmtTime } = await import("./escape.js" + V);
const { FLOOR_TEX_DEFS, floorTexSwatch } = await import("./floor_tex.js" + V);
const { icon, hotbarIcon } = await import("./ui_icons.js" + V);

/** builder tool id -> original SVG icon (falls back to the emoji in builder.js's TOOLS list) */
const TOOL_ICON = { floor: "floor", walls: "wall", stairs: "stairs", props: "chest", enemy: "skull", npc: "user", select: "cursor", erase: "eraser", spawn: "flag", exit: "portal" };
const CLASS_ICON = { knight: "shield", barbarian: "axe", sorceress: "orb", rogue: "dagger" };

export class Hud {
  constructor(game) {
    this.g = game;
    this.modalOpen = false;
    injectStyle();
    this.root = el(`<div class="df-hud"></div>`);
    game.container.appendChild(this.root);
    this.toasts = el(`<div class="df-toasts" aria-live="polite"></div>`);
    this.root.appendChild(this.toasts);
    // Esc closes any dismissable modal (pause → resume, settings, menus). Marks the
    // event so the escape-mode Esc→pause handler doesn't instantly re-open pause.
    window.addEventListener("keydown", (e) => {
      if (e.code !== "Escape" || !this._modal || this._modal.dataset.sticky) return;
      e._dfHandled = true;
      const x = this._modal.querySelector('[data-a="mclose"]');
      if (x) x.click();
    });
    this.nav = new UINav(this);          // keyboard / d-pad / gamepad focus movement for menus + dialogs
  }

  toast(msg, kind = "info") {
    if (!msg) return;
    const ms = kind === "loot" ? 3400 : 2600;
    const t = el(`<div class="df-toast df-${kind}" role="status" style="--tt:${ms}ms">${esc(msg)}</div>`);
    this.toasts.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, ms);
    while (this.toasts.children.length > 4) this.toasts.firstChild.remove();
  }

  // ═══════════════════════════ BUILDER ═══════════════════════════
  showBuilder(b) {
    this.b = b;
    this.bWrap = el(`<div class="df-build"></div>`);
    this.root.appendChild(this.bWrap);

    // top bar
    this.bTop = el(`<div class="df-topbar">
      <button data-a="back" class="df-btn ghost" aria-label="Back to menu">${icon("chevl")}<span>Menu</span></button>
      <input data-a="name" name="dungeonName" class="df-name" maxlength="40" value="${esc(b.d.name)}" title="Dungeon name">
      <span class="df-chip" data-a="theme">${b.d.theme === "scifi" ? "SCI-FI" : "FANTASY"}</span>
      <select data-a="diff" class="df-diff" title="Difficulty">
        <option value="1">Easy</option><option value="2">Normal</option><option value="3">Deadly</option>
      </select>
      <span class="df-grow"></span>
      <span class="df-chip df-room" data-a="room" style="display:none"></span>
      <button data-a="undo" class="df-btn ghost ico" title="Undo (Ctrl+Z)" aria-label="Undo">${icon("undo")}</button>
      <button data-a="redo" class="df-btn ghost ico" title="Redo (Ctrl+Y)" aria-label="Redo">${icon("redo")}</button>
      <button data-a="gear" class="df-btn ghost ico" title="Settings" aria-label="Settings">${icon("gear")}</button>
      <button data-a="validate" class="df-btn">${icon("check")}<span>Validate</span></button>
      <button data-a="save" class="df-btn">${icon("save")}<span>Save</span></button>
      <button data-a="share" class="df-btn">${icon("share")}<span>Share</span></button>
      <button data-a="test" class="df-btn accent">${icon("play")}<span>Playtest</span></button>
    </div>`);
    this.bWrap.appendChild(this.bTop);
    this.bTop.querySelector('[data-a="back"]').onclick = () => { this.g.audio.sfx("ui"); this.g.menu.confirmLeaveBuilder(); };
    this.bTop.querySelector('[data-a="name"]').onchange = (e) => b.applyLocal({ t: "meta", p: { name: e.target.value } });
    const diffSel = this.bTop.querySelector('[data-a="diff"]');
    diffSel.value = String(b.d.difficulty || 1);
    diffSel.onchange = (e) => b.applyLocal({ t: "meta", p: { difficulty: +e.target.value } });
    this.bTop.querySelector('[data-a="undo"]').onclick = () => { this.g.audio.sfx("ui"); b.undo(); };
    this.bTop.querySelector('[data-a="redo"]').onclick = () => { this.g.audio.sfx("ui"); b.redo(); };
    this.bTop.querySelector('[data-a="gear"]').onclick = () => { this.g.audio.sfx("ui"); this.g.showSettings(); };
    this.bTop.querySelector('[data-a="validate"]').onclick = () => { this.g.audio.sfx("ui"); this.showValidate(b.validateNow()); };
    this.bTop.querySelector('[data-a="save"]').onclick = () => { this.g.audio.sfx("confirm"); this.g.menu.saveDungeon(b.d); this.toast("Saved to My Dungeons", "info"); };
    this.bTop.querySelector('[data-a="share"]').onclick = () => { this.g.audio.sfx("ui"); this.g.menu.shareDialog(b.d); };
    this.bTop.querySelector('[data-a="test"]').onclick = () => { this.g.audio.sfx("confirm"); this.g.menu.testPlay(b.d); };

    // tool palette
    this.bPal = el(`<div class="df-palette"></div>`);
    this.bWrap.appendChild(this.bPal);
    TOOLS.forEach((t, i) => {
      const key = i === 9 ? 0 : i + 1;
      const btn = el(`<button class="df-tool" data-tool="${t.id}" title="${t.label} (${key})" aria-label="${t.label}"><span class="df-key">${key}</span><span class="ico">${TOOL_ICON[t.id] ? icon(TOOL_ICON[t.id]) : t.icon}</span><span class="lbl">${t.label}</span></button>`);
      btn.onclick = () => { this.g.audio.sfx("ui"); b.setTool(t.id); };
      this.bPal.appendChild(btn);
    });
    // sub-options row (enemy type / trap type / decor type / light color)
    this.bSub = el(`<div class="df-subopts"></div>`);
    this.bWrap.appendChild(this.bSub);
    // the sub-panel sits just ABOVE the tool palette, whatever height the palette
    // wraps to (it was pinned at bottom:96px, so a 2-row palette — any screen
    // under ~1400px wide — hid tools 1-9 behind the floor-texture panel)
    const placeSub = () => { if (this.bPal) this.root.style.setProperty("--df-palh", this.bPal.offsetHeight + "px"); };
    if (window.ResizeObserver) { this._palRO = new ResizeObserver(placeSub); this._palRO.observe(this.bPal); }
    requestAnimationFrame(placeSub);

    // floor switcher + hints
    this.bSide = el(`<div class="df-floors"></div>`);
    this.bWrap.appendChild(this.bSide);
    this.bHint = el(`<div class="df-hint">1-0 pick tool · LMB place · drag paint · Select → drag to move · Del delete · Ctrl+Z undo · RMB-drag orbit · R / right-click rotate · MMB/Shift pan · wheel zoom · Tab floor</div>`);
    this.bWrap.appendChild(this.bHint);
    this.bValid = el(`<div class="df-validchip" data-a="vchip"></div>`);
    this.bWrap.appendChild(this.bValid);
    this.bValid.onclick = () => this.showValidate(b.validateNow());

    this.refreshBuilder(b);
    this.refreshValidate(b);
    this.refreshBuilderUndo(b);
  }

  refreshBuilderUndo(b) {
    if (!this.bTop) return;
    const u = this.bTop.querySelector('[data-a="undo"]'), r = this.bTop.querySelector('[data-a="redo"]');
    if (u) { u.disabled = !b.canUndo(); u.style.opacity = b.canUndo() ? "1" : "0.35"; }
    if (r) { r.disabled = !b.canRedo(); r.style.opacity = b.canRedo() ? "1" : "0.35"; }
  }

  hideBuilder() { if (this._palRO) { this._palRO.disconnect(); this._palRO = null; } if (this.bWrap) { this.bWrap.remove(); this.bWrap = null; } this.hideSelection(); }

  refreshBuilder(b) {
    if (!this.bWrap) return;
    // keep the name/difficulty in sync (co-build peers can change them)
    const nameInput = this.bTop.querySelector('[data-a="name"]');
    if (nameInput && document.activeElement !== nameInput && nameInput.value !== b.d.name) nameInput.value = b.d.name;
    const diffSel2 = this.bTop.querySelector('[data-a="diff"]');
    if (diffSel2 && diffSel2.value !== String(b.d.difficulty || 1)) diffSel2.value = String(b.d.difficulty || 1);
    this.bPal.querySelectorAll(".df-tool").forEach((btn) => btn.classList.toggle("on",
      btn.dataset.tool === b.tool || (btn.dataset.tool === "props" && PROP_TOOL_IDS.includes(b.tool))));
    // sub options
    const sub = this.bSub;
    sub.innerHTML = "";
    sub.className = "df-subopts";
    const mkOpts = (list, cur, fmt, onpick) => {
      for (const it of list) {
        const o = el(`<button class="df-sub ${it === cur ? "on" : ""}">${fmt(it)}</button>`);
        o.onclick = () => { this.g.audio.sfx("ui"); onpick(it); this.refreshBuilder(b); };
        sub.appendChild(o);
      }
    };
    // thumbnail picker: an IMAGE of each option (rendered from its 3D model) +
    // a caption + optional stat line, instead of a text name.
    const mkThumbOpts = (list, cur, kind, labelFn, statFn, onpick) => {
      sub.classList.add("thumbs");
      for (const it of list) {
        const thumb = b.thumbFor(kind, it);
        const img = thumb ? `<img class="df-thumbimg" src="${thumb}" alt="" draggable="false">` : `<div class="df-thumbimg df-thumbph">?</div>`;
        const stat = statFn ? `<span class="df-thumbstat">${statFn(it)}</span>` : "";
        const o = el(`<button class="df-thumb ${it === cur ? "on" : ""}" title="${esc(labelFn(it))}">${img}<span class="df-thumblbl">${esc(labelFn(it))}</span>${stat}</button>`);
        o.onclick = () => { this.g.audio.sfx("ui"); onpick(it); this.refreshBuilder(b); };
        sub.appendChild(o);
      }
    };
    // like mkThumbOpts but with a big EMOJI icon instead of a rendered 3D thumb
    // (for options that have no model — e.g. traps). Same contained panel look.
    const mkIconOpts = (list, cur, iconFn, labelFn, onpick) => {
      sub.classList.add("thumbs");
      for (const it of list) {
        const o = el(`<button class="df-thumb ${it === cur ? "on" : ""}" title="${esc(labelFn(it))}"><span class="df-thumbimg df-thumbemoji">${iconFn(it)}</span><span class="df-thumblbl">${esc(labelFn(it))}</span></button>`);
        o.onclick = () => { this.g.audio.sfx("ui"); onpick(it); this.refreshBuilder(b); };
        sub.appendChild(o);
      }
    };
    // Props category: a picker row for chest/key/trap/light/decor, then that tool's own options
    if (PROP_TOOL_IDS.includes(b.tool)) {
      for (const pt of PROP_TOOLS) {
        const o = el(`<button class="df-sub ${pt.id === b.tool ? "on" : ""}">${pt.icon} ${pt.label}</button>`);
        o.onclick = () => { this.g.audio.sfx("ui"); b.setTool(pt.id); };
        sub.appendChild(o);
      }
      sub.appendChild(el(`<span class="df-subsep">·</span>`));
    }
    if (b.tool === "floor") {
      const fm = b.toolOpt.floorMode || "floor";
      mkOpts(FLOOR_MODES.map((m) => m.id), fm,
        (id) => { const m = FLOOR_MODES.find((x) => x.id === id); return `${m.icon} ${m.label}`; },
        (id) => b.setTool("floor", { floorMode: id }));
      sub.appendChild(el(`<span class="df-subnote">${
        fm === "raise" ? "Click/drag existing tiles to sculpt the ground UP one step (players walk the slope; objects sit on top)" :
        fm === "lower" ? "Click/drag existing tiles to sink the ground one step (dig trenches + pits)" :
        "Drag to fill a rectangle" + (fm !== "floor" ? " with " + fm : "")}</span>`));
      // Floor mode: pick the surface texture painted onto each cell (swatch picker)
      if (fm === "floor") {
        sub.appendChild(el(`<div class="df-flexbreak"></div>`));
        const curTex = b.toolOpt.floorTex || "stone";
        for (const d of FLOOR_TEX_DEFS) {
          const sw = floorTexSwatch(d.id);
          const img = sw ? `<img class="df-thumbimg" src="${sw}" alt="" draggable="false">`
                         : `<div class="df-thumbimg" style="background:repeating-linear-gradient(45deg,#5a5f70,#5a5f70 6px,#4a4f60 6px,#4a4f60 12px)"></div>`;
          const o = el(`<button class="df-thumb df-texsw ${d.id === curTex ? "on" : ""}" title="${esc(d.label)}">${img}<span class="df-thumblbl">${esc(d.label)}</span></button>`);
          o.onclick = () => { this.g.audio.sfx("ui"); b.setTool("floor", { floorMode: "floor", floorTex: d.id }); this.refreshBuilder(b); };
          sub.appendChild(o);
        }
        sub.classList.add("thumbs");
      }
    } else if (b.tool === "stairs") {
      const sd = b.toolOpt.sdir === -1 ? -1 : 1;
      mkOpts([1, -1], sd, (v) => v === 1 ? "⬆️ Stairs Up" : "⬇️ Stairs Down", (v) => b.setTool("stairs", { sdir: v }));
      sub.appendChild(el(`<span class="df-subnote">${sd === -1
        ? "Descends to the floor below (needs floor 2+) · R rotates · landing auto-added"
        : "Climbs to the floor above · R rotates · landing auto-added"}</span>`));
    } else if (b.tool === "enemy") {
      const roster = D.ENEMIES[b.d.theme];
      mkThumbOpts(Object.keys(roster), b.toolOpt.etype || Object.keys(roster)[0], "enemy",
        (k) => `${roster[k].boss ? "👑 " : ""}${roster[k].label}`,
        (k) => `<b>❤${roster[k].hp}</b> ⚔${roster[k].dmg}`,
        (k) => b.setTool("enemy", { etype: k }));
    } else if (b.tool === "trap") {
      // contained icon panel (matches the Decor picker — no more strung-out row)
      sub.appendChild(el(`<div class="df-flexbreak"></div>`));
      const TL = {
        spikes: "Pop-up Spikes", vent: b.d.theme === "scifi" ? "Toxin Vent" : "Poison Gas Vent",
        firejet: "Wall Fire Jet", javelin: "Javelin Tripwire", pit: "Secret Pit",
      };
      const TI = { spikes: "🔺", vent: "☠", firejet: "🔥", javelin: "🏹", pit: "🕳" };
      mkIconOpts(D.TRAPS, b.toolOpt.ttype || "spikes", (k) => TI[k] || "⚙", (k) => TL[k] || k, (k) => b.setTool("trap", { ttype: k }));
      const tt = b.toolOpt.ttype || "spikes";
      sub.appendChild(el(`<span class="df-subnote df-fullrow">${
        tt === "firejet" ? "🔥 FIRE: mount by a wall — roars a 3-cell flame cone. R rotates the direction." :
        tt === "javelin" ? "🏹 PROJECTILE: a tripwire launches a javelin across the room (skewers enemies too!). R aims it." :
        tt === "pit" ? "🕳 FALL: a nearly-invisible tile — one step and the floor gives way. Instant death (jump to clear it)." :
        tt === "spikes" ? "⚙ PHYSICAL: iron spikes erupt from the floor at random intervals." :
        "☠ POISON: erupts a cloud of toxic gas from a floor grate on a timer."}</span>`));
    } else if (b.tool === "decor") {
      sub.appendChild(el(`<div class="df-flexbreak"></div>`));
      mkThumbOpts(D.DECOR[b.d.theme], b.toolOpt.dtype || D.DECOR[b.d.theme][0], "decor",
        (k) => (D.EXPLOSIVE_DECOR.has(k) ? "💥 " : "") + k.replace(/[-_]/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()), null,
        (k) => b.setTool("decor", { dtype: k }));
      if (D.EXPLOSIVE_DECOR.has(b.toolOpt.dtype)) {
        sub.appendChild(el(`<span class="df-subnote">💥 EXPLOSIVE — players can push it, and any hit or shot detonates it (AoE hurts everyone, chains!)</span>`));
      }
    } else if (b.tool === "light") {
      const cols = b.d.theme === "scifi" ? ["#37e0ff", "#ff3d81", "#59ff9c", "#ffd769"] : ["#ff9a3c", "#8f6bff", "#59ff9c", "#ff5566"];
      mkOpts(cols, b.toolOpt.color || cols[0], (c) => `<span class="swatch" style="background:${c}"></span>`, (c) => b.setTool("light", { color: c }));
    } else if (b.tool === "torch") {
      sub.appendChild(el(`<span class="df-subnote">${b.d.theme === "scifi" ? "Neon emitter" : "Standing torch"} — lights the room</span>`));
    } else if (b.tool === "key") {
      sub.appendChild(el(`<span class="df-subnote">Drop on the floor, on a 🧰 chest (hides inside) or on a 👹 enemy (they carry it)</span>`));
    } else if (b.tool === "walls") {
      const wm = b.toolOpt.wmode || "stone";
      mkOpts(WALL_MODES.map((m) => m.id), wm,
        (id) => { const m = WALL_MODES.find((x) => x.id === id); return `${m.icon} ${m.label}`; },
        (id) => b.setTool("walls", { wmode: id, wdoor: b.toolOpt.wdoor }));
      if (wm === "door") {
        const DT = D.DOOR_TYPES || ["wood", "iron", "bars", "ornate"];
        const ICON = { wood: "🚪", iron: "🛡", bars: "🔲", ornate: "🏛" };
        const wd = b.toolOpt.wdoor || "wood";
        const row = el(`<div style="display:flex;gap:5px;margin-top:5px">${DT.map((t) => `<button class="df-sub ${wd === t ? "on" : ""}" data-wdoor="${t}">${ICON[t] || "🚪"} ${t}</button>`).join("")}</div>`);
        row.querySelectorAll("[data-wdoor]").forEach((btn) => btn.onclick = () => { b.g.audio.sfx("ui"); b.setTool("walls", { wmode: "door", wdoor: btn.dataset.wdoor }); });
        sub.appendChild(row);
      }
      sub.appendChild(el(`<span class="df-subnote">${
        wm === "door" ? "Click a wall LINE — the door replaces that wall segment. Select it later to change style, rotate, move or lock it." :
        wm === "erase" ? "Click a line to remove its wall or door" :
        "Click/drag along grid LINES between floor tiles to raise " + wm + " walls"}</span>`));
    } else if (b.tool === "npc") {
      mkThumbOpts(D.NPC_TYPE_IDS, b.toolOpt.ntype || "merchant", "npc",
        (k) => D.NPC_TYPES[k].label,
        (k) => `${D.NPC_TYPES[k].icon} ${k === "merchant" ? "sells" : k === "blacksmith" ? "−15% gear" : "+25 HP"}`,
        (k) => b.setTool("npc", { ntype: k }));
    }

    // floors
    this.bSide.innerHTML = "";
    for (let f = b.d.floors.length - 1; f >= 0; f--) {
      const btn = el(`<button class="df-floor ${f === b.floor ? "on" : ""}">${f + 1}</button>`);
      btn.onclick = () => { this.g.audio.sfx("ui"); b.setFloor(f); };
      this.bSide.appendChild(btn);
    }
    if (b.d.floors.length < D.MAX_FLOORS) {
      const add = el(`<button class="df-floor add">＋</button>`);
      add.onclick = () => { this.g.audio.sfx("ui"); b.addFloor(); };
      this.bSide.insertBefore(add, this.bSide.firstChild);
    }
  }

  refreshValidate(b) {
    if (!this.bValid || !this.bWrap) return;
    clearTimeout(this._vT);
    this._vT = setTimeout(() => {
      const v = b.validateNow();
      this.bValid.className = "df-validchip " + (v.ok ? "good" : "bad");
      this.bValid.innerHTML = v.ok ? `${icon("check")}Solvable` : `${icon("warn")}${esc(v.problems[0].msg)}`;
    }, 150);
  }

  showSelection(b, hit) {
    this.hideSelection();
    if (!hit) return;
    const o = hit.obj;
    const kindLabel = { door: "Door", chest: "Chest", key: "Key", enemy: "Enemy", trap: "Trap", torch: "Light", light: "Light orb", decor: "Decoration", npc: "NPC", spawn: "Spawn", exit: "Exit portal", stairs: "Stairs" }[o.kind] || o.kind;
    let extra = "";
    if (o.kind === "npc") {
      const ntype = D.NPC_TYPES[o.ntype] ? o.ntype : "merchant";
      const sel = `<select data-a="ntype" class="df-diff">${D.NPC_TYPE_IDS.map((k) => `<option value="${k}" ${k === ntype ? "selected" : ""}>${D.NPC_TYPES[k].icon} ${D.NPC_TYPES[k].label}</option>`).join("")}</select>`;
      // only merchants have an editable stock; blacksmith/sage are fixed-role
      const stock = o.stock && o.stock.length ? o.stock : D.SHOP_IDS.slice();
      const cfg = ntype === "merchant"
        ? `<div class="df-selnote">Toggle what this merchant sells:</div><div class="df-shopcfg">${D.SHOP_IDS.map((id) => `<button class="df-shoptog ${stock.includes(id) ? "on" : ""}" data-shop="${id}" title="${esc(D.SHOP[id].label)} · ${D.SHOP[id].price}g">${D.SHOP[id].icon} ${D.SHOP[id].price}</button>`).join("")}</div>`
        : `<div class="df-selnote">${ntype === "blacksmith" ? "Sells weapon & armor upgrades at 15% off." : "Grants a one-time +25 max-HP blessing per run."}</div>`;
      extra = sel + cfg;
    }
    if (o.kind === "door") {
      extra = `<button data-a="lock" class="df-btn ${o.locked ? "danger" : ""}" title="Locked doors need a key">${o.locked ? "🔒 LOCKED — needs key" : "🔓 Unlocked"}</button>
        <div class="df-selnote">${o.locked ? "Remember to place at least one 🗝️ key the players can reach!" : "Click to require a key"}</div>`;
    }
    if (o.kind === "enemy") {
      const roster = D.ENEMIES[b.d.theme];
      const def = roster[o.etype] || roster[Object.keys(roster)[0]];
      const overridden = o.stats && Object.keys(o.stats).length;
      const rows = D.ENEMY_STAT_DEFS.map((s) => {
        const isOv = o.stats && o.stats[s.key] != null;
        const val = isOv ? o.stats[s.key] : def[s.key];
        return `<label class="df-stat ${isOv ? "ov" : ""}"><span>${s.label}</span><input type="number" data-stat="${s.key}" value="${val}" min="${s.min}" max="${s.max}" step="${s.step}"><small>def ${def[s.key]}</small></label>`;
      }).join("");
      const carriesKey = D.objsAt(b.d, b.floor, o.x, o.z).some((k) => k.kind === "key");
      const dlvl = D.defaultEnemyLevel(b.d.difficulty, b.floor);
      const curLvl = (o.level != null) ? o.level : dlvl;
      extra = `<select data-a="etype" class="df-diff">${Object.keys(roster).map((k) => `<option value="${k}" ${k === o.etype ? "selected" : ""}>${roster[k].label}</option>`).join("")}</select>
        <label class="df-stat ${o.level != null ? "ov" : ""}"><span>⚔ Level</span><input type="number" data-a="elevel" value="${curLvl}" min="1" max="${D.ENEMY_LEVEL_MAX}" step="1"><small>def ${dlvl}</small></label>
        <div class="df-selnote">Higher level = tankier + hits harder. Players see a threat colour ring (green→white→yellow→orange→red vs their level).</div>
        <button data-a="enemykey" class="df-btn ${carriesKey ? "accent" : ""}">${carriesKey ? "🗝 Carries a key — click to remove" : "🗝 Give key (drops on defeat)"}</button>
        <div class="df-statgrid">${rows}</div>
        ${overridden ? `<button data-a="statreset" class="df-btn tiny">↺ Reset stats to default</button>` : `<div class="df-selnote">Tweak this creature's stats — they override the defaults for this placement only.</div>`}`;
    }
    if (o.kind === "trap") {
      // rounded button chooser (matches the door panel) — no square native <select>
      const TL = { spikes: "🔺 Spikes", vent: "☠ Poison Vent", firejet: "🔥 Fire Jet", javelin: "🏹 Javelin", pit: "🕳 Secret Pit" };
      extra = `<div class="df-selnote">Trap type:</div>
        <div class="df-subopts" style="position:static;transform:none;margin:0 0 2px">${D.TRAPS.map((k) => `<button class="df-sub ${k === o.ttype ? "on" : ""}" data-ttype="${k}">${TL[k] || k}</button>`).join("")}</div>`;
    }
    this.selPanel = el(`<div class="df-selpanel">
      <div class="df-selhead">${kindLabel} <span class="dim">· cell ${o.x},${o.z}</span></div>
      ${extra}
      <div class="df-selrow">
        <button data-a="rot" class="df-btn">⟳ Rotate</button>
        <button data-a="del" class="df-btn danger">🗑 Delete</button>
      </div>
    </div>`);
    this.root.appendChild(this.selPanel);
    const q = (s) => this.selPanel.querySelector(s);
    if (q('[data-a="lock"]')) q('[data-a="lock"]').onclick = () => { b.toggleLock(); };
    if (q('[data-a="etype"]')) q('[data-a="etype"]').onchange = (e) => { b._editSel({ etype: e.target.value }); b.g.hud.showSelection(b, D.objById(b.d, b.sel)); };
    this.selPanel.querySelectorAll("[data-stat]").forEach((inp) => {
      inp.onchange = () => {
        const stats = Object.assign({}, o.stats || {});
        stats[inp.dataset.stat] = parseFloat(inp.value);
        b._editSel({ stats });
        b.g.hud.showSelection(b, D.objById(b.d, b.sel)); // reflect clamp + override state
      };
    });
    if (q('[data-a="statreset"]')) q('[data-a="statreset"]').onclick = () => { b._editSel({ stats: null }); b.g.hud.showSelection(b, D.objById(b.d, b.sel)); };
    if (q('[data-a="elevel"]')) q('[data-a="elevel"]').onchange = (e) => { const v = parseInt(e.target.value, 10); b._editSel({ level: (isFinite(v) && v >= 1) ? v : null }); b.g.hud.showSelection(b, D.objById(b.d, b.sel)); };
    if (q('[data-a="enemykey"]')) q('[data-a="enemykey"]').onclick = () => b.toggleEnemyKey();
    this.selPanel.querySelectorAll("[data-ttype]").forEach((btn) => btn.onclick = () => { b._editSel({ ttype: btn.dataset.ttype }); b.g.hud.showSelection(b, D.objById(b.d, b.sel)); });
    if (q('[data-a="ntype"]')) q('[data-a="ntype"]').onchange = (e) => { b._editSel({ ntype: e.target.value }); b.g.hud.showSelection(b, D.objById(b.d, b.sel)); };
    this.selPanel.querySelectorAll("[data-shop]").forEach((btn) => btn.onclick = () => {
      const cur = new Set((o.stock && o.stock.length ? o.stock : D.SHOP_IDS).slice());
      const id = btn.dataset.shop;
      if (cur.has(id)) cur.delete(id); else cur.add(id);
      if (cur.size === 0) cur.add(id); // keep at least one
      b._editSel({ stock: D.SHOP_IDS.filter((s) => cur.has(s)) });
    });
    q('[data-a="rot"]').onclick = () => b.rotateSelected();
    q('[data-a="del"]').onclick = () => b.deleteSelected();
  }
  /** Selection panel for an edge DOOR (a door on a wall line): pick its type,
   *  rotate (flip the hinge), move it to another wall, lock, or delete. */
  showEdgeDoorSelection(b, ud, w) {
    this.hideSelection();
    const DT = D.DOOR_TYPES || ["wood", "iron", "bars", "ornate"];
    const ICON = { wood: "🚪", iron: "🛡", bars: "🔲", ornate: "🏛" };
    const typeBtns = DT.map((t) => `<button class="df-sub ${w.dtype === t ? "on" : ""}" data-dtype="${t}">${ICON[t] || "🚪"} ${t}</button>`).join("");
    this.selPanel = el(`<div class="df-selpanel">
      <div class="df-selhead">Door <span class="dim">· ${w.t} wall</span></div>
      <div class="df-selnote">Door style:</div>
      <div class="df-subopts" style="position:static;transform:none;margin:0 0 6px">${typeBtns}</div>
      <button data-a="lock" class="df-btn ${w.locked ? "danger" : ""}">${w.locked ? "🔒 LOCKED — needs key" : "🔓 Unlocked"}</button>
      <div class="df-selrow" style="margin-top:6px">
        <button data-a="rot" class="df-btn">⟳ Rotate</button>
        <button data-a="move" class="df-btn">✥ Move</button>
        <button data-a="del" class="df-btn danger">🗑 Delete</button>
      </div>
      ${w.locked ? `<div class="df-selnote">Place at least one 🗝️ key players can reach!</div>` : ""}
    </div>`);
    this.root.appendChild(this.selPanel);
    const q = (s) => this.selPanel.querySelector(s);
    this.selPanel.querySelectorAll("[data-dtype]").forEach((btn) => btn.onclick = () => { this.g.audio.sfx("ui"); b.edgeDoorEdit({ dtype: btn.dataset.dtype }); });
    q('[data-a="lock"]').onclick = () => { const nl = !w.locked; b.g.audio.sfx(nl ? "lock" : "unlock"); b.edgeDoorEdit({ locked: nl }); };
    q('[data-a="rot"]').onclick = () => { b.g.audio.sfx("ui"); b.edgeDoorEdit({ flip: !w.flip }); };
    q('[data-a="move"]').onclick = () => b.edgeDoorMove();
    q('[data-a="del"]').onclick = () => b.edgeDoorDelete();
  }
  hideSelection() { if (this.selPanel) { this.selPanel.remove(); this.selPanel = null; } }

  showValidate(v) {
    if (this.g.achT) this.g.achT.validated(v.ok);
    const list = v.ok
      ? `<div class="df-vgood">${icon("check")} This dungeon is solvable!<br><span class="dim">${v.solvability ? `${v.solvability.totalKeys} key(s) placed · ${v.solvability.keysUsed} needed for locked doors` : ""}</span></div>`
      : v.problems.map((p) => `<div class="df-vbad">${icon("warn")}${esc(p.msg)}</div>`).join("");
    const warn = (v.warnings || []).map((w) => `<div class="df-vwarn">${esc(w.msg)}</div>`).join("");
    this.modal(`<h3>Dungeon check</h3>${list}${warn}<div class="df-selrow"><button data-a="ok" class="df-btn accent">OK</button></div>`,
      (m) => { m.querySelector('[data-a="ok"]').onclick = () => this.closeModal(); });
  }

  /** opts.sticky: backdrop clicks don't dismiss (results/shop must close through
   *  their own buttons so the game state they own is cleaned up).
   *  opts.onDismiss: run when the backdrop / ✕ dismisses the modal. */
  modal(html, wire, opts = {}) {
    const prevFocus = this._modal ? this._prevFocus : document.activeElement;
    if (this._modal) { this._modal.remove(); this._modal = null; }   // swap, without flashing the pad back in
    this.modalOpen = true;
    if (this.g.syncTouch) this.g.syncTouch();            // the pad sits above dialogs — hide it
    this._modal = el(`<div class="df-modalback"><div class="df-modal ${opts.cls || ""}" role="dialog" aria-modal="true" tabindex="-1">${opts.sticky ? "" : `<button class="df-mclose" data-a="mclose" aria-label="Close">✕</button>`}${html}</div></div>`);
    if (opts.sticky) this._modal.dataset.sticky = "1";
    this._prevFocus = prevFocus;
    this.root.appendChild(this._modal);
    this._onDismiss = opts.onDismiss || null;
    const dismiss = () => { const cb = this._onDismiss; this.closeModal(); if (cb) cb(); };
    if (!opts.sticky) {
      this._modal.addEventListener("pointerdown", (e) => { if (e.target === this._modal) dismiss(); });
      const x = this._modal.querySelector('[data-a="mclose"]');
      if (x) x.onclick = dismiss;
    }
    const box = this._modal.querySelector(".df-modal");
    if (wire) wire(box);
    // keyboard / gamepad users land inside the dialog (arrows then move between its buttons)
    try { box.focus({ preventScroll: true }); } catch (e) {}
  }
  closeModal() {
    const was = this.modalOpen;
    const back = this._prevFocus;
    if (this._modal) { this._modal.remove(); this._modal = null; }
    this.modalOpen = false; this._onDismiss = null; this._prevFocus = null;
    if (was && this.g.syncTouch) this.g.syncTouch();      // bring the phone pad back
    // hand focus back to what opened the dialog (the menu button the player was on)
    if (was && back && back.isConnected && back !== document.body && back.focus && back.closest && back.closest('.dfm,.df-topbar')) { try { back.focus({ preventScroll: true }); } catch (e) {} }
  }

  // ═══════════════════════════ ESCAPE ═══════════════════════════
  showEscape(esc_) {
    this.e = esc_;
    const hasLocks = D.findAll(esc_.d, "door").some((h) => h.obj.locked) || (esc_.d.floors || []).some((f) => Object.values(f.walls || {}).some((w) => w && w.locked));
    const cls0 = (esc_.me && esc_.me() && esc_.me().cls) || "knight";
    this.eWrap = el(`<div class="df-play">
      <div class="df-tracker" data-a="tracker" aria-label="Objectives">
        <div class="df-tr-h">Objectives</div>
        <div class="df-tr-row foe" data-a="trfoe">${icon("skull")}<span>Defeat all enemies</span><span class="v" data-a="foescount">0</span></div>
        ${hasLocks ? `<div class="df-tr-row key" data-a="trkey">${icon("key")}<span>Keys held</span><span class="v" data-a="trkeyn">0</span></div>` : ""}
        <div class="df-tr-row exit" data-a="trexit">${icon("portal")}<span>Reach the portal</span><span class="v" data-a="trexitv">sealed</span></div>
      </div>
      <div class="df-topcenter"><span class="df-chip df-timer" data-a="timer">${icon("clock")}<span data-a="timertxt">0.0s</span></span></div>
      <div class="df-topright">
        <span class="df-chip" data-a="floorN">${icon("stairs")}<span data-a="floortxt">Floor 1</span></span>
        <button class="df-btn ghost" data-a="pause" title="Pause (Esc)" aria-label="Pause">${icon("pause")}</button>
        <button class="df-btn ghost" data-a="settings" title="Settings" aria-label="Settings">${icon("gear")}</button>
        <button class="df-btn ghost" data-a="quit" title="Leave run" aria-label="Leave run">${icon("leave")}</button>
      </div>
      <div class="df-bossbar" data-a="boss"><div class="df-bossname">${icon("crown")}<span data-a="bossname"></span>${icon("crown")}</div>
        <div class="df-bar"><div class="ghost" data-a="bossghost"></div><div class="fill" data-a="bosshp"></div><span data-a="bosstxt"></span></div></div>
      <div class="df-targetplate" data-a="tplate" style="display:none">
        <div class="df-tname" data-a="tname"></div>
        <div class="df-bar thp"><div class="fill" data-a="thp"></div><span data-a="thptxt"></span></div>
      </div>
      <div class="df-mapframe"><canvas class="df-minimap" data-a="map" width="180" height="180"></canvas><span class="df-floorlbl" data-a="maplbl">F1</span></div>
      <div class="df-prompt" data-a="prompt" style="display:none"></div>
      <div class="df-abilities" data-a="abilities"></div>
      <div class="df-crosshair"></div>
      <div class="df-vignette" data-a="vig"></div>
      <div class="df-objective" data-a="obj"></div>
      <div class="df-death" data-a="death">${icon("skull")}<div class="t">YOU DIED</div><div class="s">Respawning</div><div class="ring" data-a="ring"><b data-a="ringn">5</b></div></div>
      <div class="df-vitals">
        <div class="df-vrow">
          <div class="df-portrait" data-a="portrait">${icon(CLASS_ICON[cls0] || "shield")}<span class="df-lvl" data-a="lvl">1</span></div>
          <div class="df-bars">
            <div class="df-bar hp" data-a="hpbar"><div class="ghost" data-a="hpghost"></div><div class="fill" data-a="hp"></div><span data-a="hptxt"></span></div>
            <div class="df-bar mana"><div class="fill" data-a="mana"></div></div>
            <div class="df-xprow"><span>Level <b data-a="lvl2">1</b></span><span data-a="xptxt"></span></div>
            <div class="df-bar xp"><div class="fill" data-a="xp"></div></div>
          </div>
        </div>
        <div class="df-inv">
          <span class="df-slot k" data-a="keys" title="Keys">${icon("key")}<b>0</b></span>
          <span class="df-slot g" data-a="gold" title="Gold">${icon("coin")}<b>0</b></span>
          <span class="df-slot p" data-a="potions" title="Q to drink">${icon("potion")}<b>1</b></span>
          <span class="df-slot m" data-a="manapots" title="X to drink">${icon("mana")}<b>0</b></span>
          <span class="df-slot c" data-a="charms" title="Damage charms" style="display:none">${icon("star")}<b>0</b></span>
          <span class="df-slot tier" data-a="wt" title="Weapon tier" style="display:none">${icon("sword")}<b>I</b></span>
          <span class="df-slot tier" data-a="at" title="Armor tier" style="display:none">${icon("shield")}<b>I</b></span>
        </div>
      </div>
    </div>`);
    this.root.appendChild(this.eWrap);
    // HUD buttons must never keep keyboard focus: Space (jump) / Enter would "click" them
    this.eWrap.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => b.blur()));
    this.eWrap.querySelector('[data-a="quit"]').onclick = () => { this.g.audio.sfx("ui"); this.g.menu.confirmQuitRun(); };
    this.eWrap.querySelector('[data-a="pause"]').onclick = () => {
      if (this.modalOpen || esc_.run.over || esc_._finished) return;
      this.g.audio.sfx("ui"); this.g.menu.pauseOverlay(esc_);
    };
    this.eWrap.querySelector('[data-a="settings"]').onclick = () => { this.g.audio.sfx("ui"); this.g.showSettings(); };
    // tap / click a hotbar slot = press its number key (phones have no number row)
    this.eWrap.querySelector('[data-a="abilities"]').addEventListener("pointerdown", (e) => {
      const slot = e.target.closest && e.target.closest("[data-slot]");
      if (!slot || this.modalOpen) return;
      e.preventDefault(); e.stopPropagation();
      const p = esc_.me && esc_.me();
      const s = p && E.hotbar(p)[+slot.dataset.slot];
      if (s && s.count !== 0) esc_._hotkey = s.act;
    });
    this.mapCtx = this.eWrap.querySelector('[data-a="map"]').getContext("2d");
    this.explored = new Set();
    this._ui = { gold: null, keys: null, level: null, wasAlive: true, cd: [], boss: null, floor: null };
    const obj = this.eWrap.querySelector('[data-a="obj"]');
    obj.innerHTML = (esc_.run.enemies.length ? icon("skull") : icon("portal")) + `<span>${esc_.run.enemies.length ? "Defeat every enemy to unseal the exit" : "Find the exit portal"}${hasLocks ? `<span class="dim"> · locked doors need keys</span>` : ""}</span>`;
    setTimeout(() => obj.classList.add("out"), 5200);
    this._mapT = 0;
  }
  hideEscape() { if (this.eWrap) { this.eWrap.remove(); this.eWrap = null; } this.closeModal(); }

  setFloor(n, total) {
    if (!this.eWrap) return;
    this.eWrap.querySelector('[data-a="floortxt"]').textContent = "Floor " + n + (total > 1 ? "/" + total : "");
    this.eWrap.querySelector('[data-a="maplbl"]').textContent = "F" + n;
    this.explored = new Set(); // new floor, new fog
    // arrival banner when the floor really changes (not the initial placement)
    if (this._ui && this._ui.floor != null && this._ui.floor !== n && total > 1) {
      const b = el(`<div class="df-banner"><div class="s">Floor ${n} of ${total}</div><div class="t">${n === total ? "THE DEEPEST HALL" : "FLOOR " + n}</div></div>`);
      this.eWrap.appendChild(b); setTimeout(() => b.remove(), 2700);
    }
    if (this._ui) this._ui.floor = n;
  }

  /** Target plate: the soft-locked enemy's name + health. Bosses get the big bar. */
  setTarget(e, d) {
    if (!this.eWrap) return;
    const plate = this.eWrap.querySelector('[data-a="tplate"]'), boss = this.eWrap.querySelector('[data-a="boss"]');
    if (!e) { if (plate.style.display !== "none") plate.style.display = "none"; boss.classList.remove("on"); this._tId = null; return; }
    const K = e.K || {};
    // K.hp is already the per-enemy max (difficulty AND level baked in by newRun);
    // re-applying the difficulty mul made the plate read e.g. "291 / 60" on levelled foes
    const maxHp = Math.max(1, K.hp || e.hp || 1);
    const frac = Math.max(0, e.hp / maxHp);
    const txt = Math.max(0, Math.round(e.hp)) + " / " + Math.round(maxHp);
    const isBoss = !!K.boss;
    plate.style.display = isBoss ? "none" : "";
    boss.classList.toggle("on", isBoss);
    if (this._tId !== e.id) {
      this._tId = e.id;
      const nm = esc(K.label || e.etype);
      this.eWrap.querySelector('[data-a="tname"]').innerHTML = nm;
      this.eWrap.querySelector('[data-a="bossname"]').textContent = K.label || e.etype;
      const g = this.eWrap.querySelector('[data-a="bossghost"]'); if (g) g.style.width = "100%";
    }
    if (isBoss) {
      this.eWrap.querySelector('[data-a="bosshp"]').style.width = (frac * 100) + "%";
      this.eWrap.querySelector('[data-a="bossghost"]').style.width = (frac * 100) + "%";
      this.eWrap.querySelector('[data-a="bosstxt"]').textContent = txt;
    } else {
      this.eWrap.querySelector('[data-a="thp"]').style.width = (frac * 100) + "%";
      this.eWrap.querySelector('[data-a="thptxt"]').textContent = txt;
    }
  }

  damageFlash() {
    if (!this.eWrap || this.g.settings.flashes === false) return;   // Comfort → Hit flashes
    const v = this.eWrap.querySelector('[data-a="vig"]');
    v.classList.remove("hurt"); void v.offsetWidth; v.classList.add("hurt");
  }

  /** Brief camera-punch feel via a canvas transform (impact hits). */
  shake(amount) {
    if (this.g.settings.shake === false) return;                     // Comfort → Screen shake
    const cv = this.g.renderer.domElement;
    this._shakeAmt = Math.min(1, (this._shakeAmt || 0) + (amount || 0.3));
    if (this._shaking) return;
    this._shaking = true;
    const t0 = performance.now();
    const step = () => {
      const e = (performance.now() - t0) / 260;
      if (e >= 1 || !this.g.renderer) { cv.style.transform = ""; this._shaking = false; this._shakeAmt = 0; return; }
      const m = this._shakeAmt * (1 - e) * 10;
      cv.style.transform = `translate(${(Math.random() - .5) * m}px, ${(Math.random() - .5) * m}px)`;
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  updateEscape(esc_, p) {
    if (!this.eWrap) return;
    const q = (s) => this.eWrap.querySelector(s);
    const U = this._ui || (this._ui = { gold: null, keys: null, level: null, wasAlive: true, cd: [], boss: null, floor: null });
    // % of the player's REAL max (knight 120, rogue 90, + level/blessing/gear) —
    // the bar used to treat raw hp as a percent and overflowed for tanky classes
    const maxHp = Math.max(1, p.maxHp || E.PLAYER.hp);
    const hpPct = Math.max(0, Math.min(100, (p.hp / maxHp) * 100));
    q('[data-a="hp"]').style.width = hpPct + "%";
    // white "ghost" trail under the fill: the fill snaps down on a hit, the ghost follows
    // after a short delay (CSS transition), so the player sees how much the hit took
    q('[data-a="hpghost"]').style.width = hpPct + "%";
    q('[data-a="hpbar"]').classList.toggle("low", p.alive && hpPct < 30);
    q('[data-a="vig"]').classList.toggle("lowhp", p.alive && hpPct < 25 && this.g.settings.flashes !== false);
    q('[data-a="hptxt"]').textContent = Math.max(0, Math.round(p.hp)) + " / " + Math.round(maxHp);
    q('[data-a="mana"]').style.width = Math.max(0, Math.min(100, (p.mana / E.PLAYER.mana) * 100)) + "%";
    // level + XP toward next
    const lvl = p.level || 1, maxed = lvl >= E.LEVELING.maxLevel;
    const need = E.xpToNext(lvl);
    q('[data-a="lvl"]').textContent = lvl;
    q('[data-a="lvl2"]').textContent = lvl;
    q('[data-a="xp"]').style.width = (maxed ? 100 : Math.max(0, Math.min(100, ((p.xp || 0) / need) * 100))) + "%";
    q('[data-a="xptxt"]').textContent = maxed ? "MAX" : (p.xp || 0) + " / " + need + " XP";
    if (U.level != null && lvl > U.level) {
      const b = el(`<div class="df-lvlup">${icon("star")}Level ${lvl}${icon("star")}</div>`);
      this.eWrap.appendChild(b); setTimeout(() => b.remove(), 2500);
    }
    U.level = lvl;
    // inventory chips: icon + number, with a little bump when a value goes up
    const setSlot = (sel, v, key) => {
      const n = q(sel); if (!n) return;
      const b = n.querySelector("b"); const t = String(v);
      if (b && b.textContent !== t) { const up = U[key] != null && +v > +U[key]; b.textContent = t; if (up) { n.classList.remove("bump"); void n.offsetWidth; n.classList.add("bump"); } }
      U[key] = v;
    };
    setSlot('[data-a="keys"]', p.keys, "keys");
    setSlot('[data-a="gold"]', p.gold, "gold");
    setSlot('[data-a="potions"]', p.potions, "pots");
    const mp = q('[data-a="manapots"]');
    if (mp) { mp.style.display = (p.manaPots || 0) ? "" : "none"; setSlot('[data-a="manapots"]', p.manaPots || 0, "mpots"); }
    const ch = q('[data-a="charms"]');
    ch.style.display = p.charms ? "" : "none"; setSlot('[data-a="charms"]', p.charms || 0, "charms");
    const ROM = ["", "I", "II", "III"];
    const rHex = (it) => it && D.RARITY[it.rarity] ? "#" + D.RARITY[it.rarity].color.toString(16).padStart(6, "0") : "";
    const gearTip = (it) => it ? it.name + (it.affixes.length ? " — " + it.affixes.map((a) => a.label).join(", ") : "") : "";
    const eq = p.equipped || {};
    const wt = q('[data-a="wt"]'); wt.style.display = p.weaponTier ? "" : "none"; wt.querySelector("b").textContent = ROM[p.weaponTier || 0];
    wt.style.color = rHex(eq.weapon) || ""; wt.title = gearTip(eq.weapon) || "Weapon tier";
    const at = q('[data-a="at"]'); at.style.display = p.armorTier ? "" : "none"; at.querySelector("b").textContent = ROM[p.armorTier || 0];
    at.style.color = rHex(eq.armor) || ""; at.title = gearTip(eq.armor) || "Armor tier";
    q('[data-a="timertxt"]').textContent = fmtTime(esc_.run.time);
    // objectives: enemies left (all alive foes incl. bosses), keys held, portal state.
    // The exit unlocks when the enemy count hits 0.
    let total = 0;
    for (const e2 of esc_.run.enemies) if (e2.alive) total++;
    const foesCount = q('[data-a="foescount"]');
    if (foesCount) {
      const txt = total > 0 ? String(total) : "Clear";
      if (foesCount._t !== txt) {
        foesCount.textContent = txt; foesCount._t = txt;
        q('[data-a="trfoe"]').classList.toggle("done", total === 0);
        const ex = q('[data-a="trexit"]'), ev = q('[data-a="trexitv"]');
        ex.classList.toggle("ready", total === 0); ev.textContent = total === 0 ? "OPEN" : "sealed";
        ex.classList.toggle("done", false);
      }
    }
    const kn = q('[data-a="trkeyn"]'); if (kn) { kn.textContent = p.keys; q('[data-a="trkey"]').classList.toggle("done", p.keys > 0); }
    // death screen with the respawn countdown
    const dead = !p.alive && !p.escaped;
    const dEl = q('[data-a="death"]');
    if (dEl) {
      dEl.classList.toggle("on", dead && !esc_.run.over);
      if (dead) {
        const left = Math.max(0, p.respawnT || 0), tot = E.PLAYER.respawnS || 5;
        q('[data-a="ringn"]').textContent = Math.ceil(left);
        dEl.querySelector('[data-a="ring"]').style.setProperty("--p", ((1 - left / tot) * 100).toFixed(0) + "%");
      }
    }
    // action hotbar — icon slots with Digit1-N keys, clockwise cooldown sweep + counts
    const ab = q('[data-a="abilities"]');
    if (ab) {
      const slots = E.hotbar(p);
      const comboOn = (esc_.run.time - (p.comboT || 0)) < 1.4 && p.combo > 1;
      // rebuild only when the structure changes; per-frame values are patched in place so
      // hover/press states survive and tapping a slot on a phone doesn't lose its target
      const sig = slots.map((s) => s.act + (s.count === 0 ? "0" : "")).join("|");
      if (ab._sig !== sig) {
        ab._sig = sig;
        ab.innerHTML = slots.map((s, i) => `<div class="df-hslot t-${s.act} ${s.count === 0 ? "off" : ""}" data-slot="${i}" title="${esc(s.label)} · ${s.key} or ${i + 1}">
          <span class="hk">${i + 1}</span><span class="hic">${icon(hotbarIcon(s))}</span>${s.count != null ? `<span class="hct"></span>` : ""}<span class="hcd" style="display:none"></span><span class="hcdt" style="display:none"></span>
        </div>`).join("") + `<span class="df-combo"></span>`;
      }
      slots.forEach((s, i) => {
        const node = ab.children[i]; if (!node) return;
        const onCd = (s.cd || 0) > 0.05, frac = s.max ? Math.min(1, Math.max(0, (s.cd || 0) / s.max)) : 0;
        const wasCd = node.classList.contains("cd");
        node.classList.toggle("cd", onCd);
        if (wasCd && !onCd) { node.classList.remove("ready-pop"); void node.offsetWidth; node.classList.add("ready-pop"); }
        const sw = node.querySelector(".hcd"), tt = node.querySelector(".hcdt");
        sw.style.display = tt.style.display = onCd ? "" : "none";
        if (onCd) { sw.style.setProperty("--p", ((1 - frac) * 100).toFixed(1) + "%"); const ts = s.cd.toFixed(1); if (tt.textContent !== ts) tt.textContent = ts; }
        const ct = node.querySelector(".hct"); if (ct && ct.textContent !== String(s.count)) ct.textContent = s.count;
      });
      const cb = ab.lastElementChild;
      cb.classList.toggle("on", !!comboOn); const ct2 = comboOn ? "×" + p.combo : ""; if (cb.textContent !== ct2) cb.textContent = ct2;
    }
    // interact prompt — merchant takes priority
    const merch = p.alive && !p.escaped ? E.nearestMerchant(esc_.run, p) : null;
    const hint = !merch && p.alive && !p.escaped ? E.interactHint(esc_.run, p) : null;
    const pr = q('[data-a="prompt"]');
    if (merch) {
      const T = D.NPC_TYPES[merch.ntype] || D.NPC_TYPES.merchant;
      const h = `<b>E</b> ${T.blessing ? "Receive blessing" : esc(T.label)}`;
      if (pr._h !== h) { pr._h = h; pr.innerHTML = h; }
      pr.style.display = "";
      pr.classList.remove("need");
    } else if (hint) {
      const h = hint.need ? `${icon("lock")} ${esc(hint.verb)}` : `<b>E</b> ${esc(hint.verb)}`;
      if (pr._h !== h) { pr._h = h; pr.innerHTML = h; }
      pr.style.display = "";
      pr.classList.toggle("need", !!hint.need);
    } else { pr.style.display = "none"; pr._h = null; }
    // minimap ~8Hz
    this._mapT -= 1;
    if (this._mapT <= 0) { this._mapT = 8; this._drawMap(esc_, p); const tr = q('[data-a="tracker"]'); if (tr) { const h = tr.offsetHeight; if (h !== this._trkH) { this._trkH = h; this.eWrap.style.setProperty("--trk-h", h + "px"); } } }
  }

  _drawMap(esc_, p) {
    const ctx = this.mapCtx;
    const fl = esc_.d.floors[p.f];
    if (!fl) return;
    const R = 15; // cells radius shown
    const px = E.w2c(p.x), pz = E.w2c(p.z);
    // mark explored
    for (let dx = -4; dx <= 4; dx++) for (let dz = -4; dz <= 4; dz++) this.explored.add(D.ck(px + dx, pz + dz));
    ctx.clearRect(0, 0, 180, 180);
    ctx.fillStyle = "rgba(6,8,14,.78)";
    ctx.fillRect(0, 0, 180, 180);
    const s = 180 / (R * 2 + 1);
    const draw = (x, z, color) => {
      const mx = (x - px + R) * s, mz = (z - pz + R) * s;
      if (mx < -s || mz < -s || mx > 180 || mz > 180) return;
      ctx.fillStyle = color;
      ctx.fillRect(mx, 180 - mz - s, s, s);
    };
    for (const k of Object.keys(fl.cells)) {
      if (!this.explored.has(k)) continue;
      const [x, z] = k.split(",").map(Number);
      const ct = fl.cells[k] | 0;
      draw(x, z, ct === 2 ? "rgba(255,90,30,.75)" : ct === 3 ? "rgba(60,140,220,.6)" : ct === 4 ? "rgba(170,180,215,.65)" : "rgba(120,130,170,.5)");
    }
    for (const o of fl.objects) {
      if (!this.explored.has(D.ck(o.x, o.z))) continue;
      if (o.kind === "door") draw(o.x, o.z, esc_.run.openDoors.has(o.id) ? "#59ff9c" : (o.locked && !esc_.run.unlockedDoors.has(o.id) ? "#ff5566" : "#c9a24a"));
      if (o.kind === "exit") draw(o.x, o.z, "#8f6bff");
      if (o.kind === "stairs") draw(o.x, o.z, "#4ac3ff");
      if (o.kind === "chest" && !esc_.run.openedChests.has(o.id)) draw(o.x, o.z, "#ffd769");
    }
    // teammates
    for (const pl of esc_.run.players) {
      if (pl.f !== p.f || pl.id === p.id) continue;
      draw(E.w2c(pl.x), E.w2c(pl.z), "#59ff9c");
    }
    // me: arrow
    ctx.save();
    ctx.translate(90, 90);
    ctx.rotate(-(p.yaw || 0));
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.moveTo(0, -6); ctx.lineTo(4.4, 5); ctx.lineTo(-4.4, 5); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  /** Merchant shop modal — buy items with gold; live-refreshes on purchase. */
  showShop(esc_, merch, p) {
    const T = D.NPC_TYPES[merch.ntype] || D.NPC_TYPES.merchant;
    const disc = T.discount || 1;
    const ids = (T.sells || (merch.stock && merch.stock.length ? merch.stock : D.SHOP_IDS)).filter((s) => D.SHOP[s]);
    const priceOf = (id) => Math.round(D.SHOP[id].price * disc);
    const render = () => {
      const rows = ids.map((id) => {
        const s = D.SHOP[id];
        const pr = priceOf(id);
        const owned = id === "weapon" ? (p.weaponTier || 0) : id === "armor" ? (p.armorTier || 0) : null;
        const maxed = (id === "weapon" || id === "armor") && owned >= 3;
        const afford = p.gold >= pr && !maxed;
        return `<div class="df-shoprow">
          <span class="df-shopicon">${s.icon}</span>
          <span class="df-shopinfo"><b>${esc(s.label)}${owned != null ? ` <span class="dim">(tier ${["–", "I", "II", "III"][owned]})</span>` : ""}</b><span class="df-shopdesc">${esc(s.desc)}</span></span>
          <button class="df-btn ${afford ? "accent" : ""}" data-buy="${id}" ${afford ? "" : "disabled"}>${maxed ? "MAX" : `${icon("coin")}${pr}`}</button>
        </div>`;
      }).join("");
      return `<h3>${T.icon} ${esc(T.label)}${disc < 1 ? ` <span class="dim">· ${Math.round((1 - disc) * 100)}% off</span>` : ""} <span class="df-gold">${icon("coin")}${p.gold}</span></h3>
        <div class="df-shop">${rows}</div>
        <div class="df-selrow"><button data-a="leave" class="df-btn accent" style="flex:1">Leave (E)</button></div>`;
    };
    this.modal(render(), (m) => {
      const wire = () => {
        m.querySelectorAll("[data-buy]").forEach((b) => b.onclick = () => {
          const r = esc_.buy(b.dataset.buy);
          if (r.ok) { m.innerHTML = render(); wire(); }
        });
        m.querySelector('[data-a="leave"]').onclick = () => leave();
      };
      const leave = () => { window.removeEventListener("keydown", this._shopEsc); this.closeModal(); esc_.closeShop(); };
      wire();
      this._shopEsc = (e) => { if (e.code === "KeyE" || e.code === "Escape") leave(); };
      window.addEventListener("keydown", this._shopEsc);
    }, {
      // a backdrop/✕ close used to skip closeShop(): _shopOpen stayed true (shop
      // never opened again) and the E/Esc listener leaked, closing later modals
      onDismiss: () => { window.removeEventListener("keydown", this._shopEsc); esc_.closeShop(); },
    });
  }

  showResults(esc_, res) {
    const won = res.players.some((p) => p.escaped);
    const rows = res.players
      .slice().sort((a, b) => (b.escaped ? 1 : 0) - (a.escaped ? 1 : 0) || a.deaths - b.deaths)
      .map((p) => `<tr class="${p.escaped ? "win" : "lose"}"><td>${icon(p.escaped ? "trophy" : "skull")}${esc(p.name)}</td><td>${p.deaths} ${p.deaths === 1 ? "death" : "deaths"}</td><td>${icon("coin")}${p.gold}</td></tr>`).join("");
    const t = fmtTime(res.time);
    const run = esc_.run, me = esc_.me && esc_.me();
    const slain = run ? run.enemies.filter((e) => !e.alive).length : 0;
    const stat = (ic, v, l) => `<div class="df-rstat">${icon(ic)}<b>${v}</b><small>${l}</small></div>`;
    this.modal(`<div class="df-result">
      <div class="trophy">${icon(won ? "trophy" : "skull")}</div>
      <span class="rk">${won ? "Dungeon cleared" : "Run over"}</span>
      <h3>${won ? "ESCAPED" : "DEFEATED"}</h3>
      <div class="df-bigtime">${t}</div>
      <div class="df-rstats">
        ${stat("skull", slain + (run ? "/" + run.enemies.length : ""), "Slain")}
        ${stat("coin", me ? me.gold : 0, "Gold")}
        ${stat("star", me && me.level || 1, "Level")}
        ${stat("heart", me ? me.deaths : 0, "Deaths")}
      </div>
      <table class="df-restable">${rows}</table>
      <div class="df-lb" data-a="lb"></div>
      <div class="df-selrow">
        <button data-a="again" class="df-btn">${icon("redo")}<span>Run it again</span></button>
        <button data-a="done" class="df-btn accent">${icon(esc_.returnTo === "build" ? "hammer" : "leave")}<span>${esc_.returnTo === "build" ? "Back to builder" : "Menu"}</span></button>
      </div></div>`, (m) => {
      m.querySelector('[data-a="again"]').onclick = () => { this.closeModal(); this.g.menu.replayRun(esc_); };
      m.querySelector('[data-a="done"]').onclick = () => { this.closeModal(); this.g.menu.afterRun(esc_); };
      m.querySelector('[data-a="done"]').focus({ preventScroll: true });
      this.g.menu.reportScore(esc_, res, m.querySelector('[data-a="lb"]'));
    }, { sticky: true, cls: "narrow" });   // a stray click must not strand the player on a finished run
  }
}

/**
 * UINav — keyboard / d-pad / gamepad focus movement for the menu and every dialog.
 *  - Arrow keys (and the pad's d-pad / left stick) jump focus to the nearest focusable
 *    element in that direction; Enter / Space / pad A press it; pad B closes the
 *    dialog (or goes back from a sub-screen). Inputs keep their own arrow keys.
 *  - Only active while a dialog is open or the main menu is on screen, so it never
 *    competes with in-run controls. (escape.js already maps pad B / Start to Esc
 *    during a run, so B is only handled here outside a run.)
 */
class UINav {
  constructor(hud) {
    this.h = hud; this.prev = {}; this.rep = 0;
    window.addEventListener("keydown", (e) => this._key(e), true);
    const tick = () => { requestAnimationFrame(tick); this._pad(); };
    requestAnimationFrame(tick);
  }
  _scope() {
    if (this.h._modal) return this.h._modal;
    const m = document.querySelector(".dfm");
    return m || null;
  }
  _items(scope) {
    const sel = 'button:not([disabled]),[role=switch],input:not([type=hidden]),select,[tabindex="0"]';
    return [...scope.querySelectorAll(sel)].filter((n) => {
      if (n.hidden || n.closest("[hidden]")) return false;
      const r = n.getBoundingClientRect(); const cs = getComputedStyle(n);
      return r.width > 2 && r.height > 2 && cs.visibility !== "hidden" && cs.display !== "none";
    });
  }
  move(dir) {
    const scope = this._scope(); if (!scope) return false;
    const items = this._items(scope);
    if (!items.length) return false;
    let cur = document.activeElement;
    if (!cur || !scope.contains(cur) || cur === scope || !items.includes(cur)) {
      // nothing focused yet: land on the primary action
      const first = scope.querySelector(".primary:not([disabled]),.accent:not([disabled])") || items[0];
      first.focus({ preventScroll: false }); first.scrollIntoView && first.scrollIntoView({ block: "nearest" });
      return true;
    }
    const r0 = cur.getBoundingClientRect(); const c0 = { x: r0.left + r0.width / 2, y: r0.top + r0.height / 2 };
    let best = null, bd = 1e9;
    for (const n of items) {
      if (n === cur) continue;
      const r = n.getBoundingClientRect(); const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      const dx = c.x - c0.x, dy = c.y - c0.y;
      const along = dir === "up" ? -dy : dir === "down" ? dy : dir === "left" ? -dx : dx;
      if (along < 4) continue;
      const across = dir === "up" || dir === "down" ? Math.abs(dx) : Math.abs(dy);
      const d = along + across * 2.2;
      if (d < bd) { bd = d; best = n; }
    }
    if (best) { best.focus(); best.scrollIntoView && best.scrollIntoView({ block: "nearest", inline: "nearest" }); if (this.h.g.audio) this.h.g.audio.sfx("ui"); }
    return true;
  }
  _key(e) {
    const scope = this._scope(); if (!scope || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target, typing = t && (t.tagName === "INPUT" && !/^(range|checkbox|button)$/.test(t.type) || t.tagName === "TEXTAREA" || t.isContentEditable);
    const map = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right" };
    const dir = map[e.code];
    if (dir && !typing) {
      // a focused slider keeps left/right for itself
      if (t && t.tagName === "INPUT" && t.type === "range" && (dir === "left" || dir === "right")) return;
      if (t && t.tagName === "SELECT") return;
      if (this.move(dir)) { e.preventDefault(); e.stopPropagation(); }
    }
  }
  _pad() {
    const scope = this._scope();
    const pads = navigator.getGamepads ? navigator.getGamepads() : null;
    let gp = null; if (pads) for (const q of pads) if (q && q.connected) { gp = q; break; }
    if (!gp || !scope) { this.prev = {}; return; }
    const b = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const ax = (i) => gp.axes[i] || 0;
    const now = performance.now();
    const dirs = { up: b(12) || ax(1) < -0.6, down: b(13) || ax(1) > 0.6, left: b(14) || ax(0) < -0.6, right: b(15) || ax(0) > 0.6 };
    for (const k of Object.keys(dirs)) {
      if (dirs[k] && (!this.prev[k] || now - this.rep > 260)) { this.rep = now; this.move(k); }
      this.prev[k] = dirs[k];
    }
    const a = b(0);
    if (a && !this.prev.a) { const f = document.activeElement; if (f && scope.contains(f) && f !== scope) f.click(); else this.move("down"); }
    this.prev.a = a;
    const bb = b(1);
    if (bb && !this.prev.b && this.h.g.mode !== "escape") {
      const x = this.h._modal && this.h._modal.querySelector('[data-a="mclose"]');
      if (x) x.click();
    }
    this.prev.b = bb;
  }
}

// ── util ──────────────────────────────────────────────────────────────────────
function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

let _styled = false;
function injectStyle() {
  if (_styled) return; _styled = true;
  const css = `
  .df-hud{position:absolute;inset:0;pointer-events:none;font-family:var(--df-ui);font-size:var(--fs-sm);color:var(--df-ink);--acc:var(--df-accent,#ffb347);--acc2:var(--df-accent2,#7d5fff);z-index:40;letter-spacing:.01em}
  .df-hud *{box-sizing:border-box}
  .df-hud button{cursor:pointer;pointer-events:auto;font-family:inherit}
  .ic{display:inline-block;vertical-align:-.14em;flex:0 0 auto}
  /* ── buttons / chips / inputs ── */
  .df-btn{display:inline-flex;align-items:center;justify-content:center;gap:7px;background:rgba(30,23,29,.9);border:1px solid var(--df-edge);color:var(--df-ink);border-radius:var(--df-r-sm);padding:9px 16px;min-height:38px;font:700 14px var(--df-ui);letter-spacing:.07em;text-transform:uppercase;transition:transform .15s var(--df-ease),border-color .15s,background .15s,color .15s,box-shadow .2s}
  .df-btn .ic{font-size:17px}
  .df-btn:hover:not(:disabled){border-color:var(--acc);color:#fff;background:rgba(48,36,40,.95);transform:translateY(-1px)}
  .df-btn:active:not(:disabled){transform:translateY(0) scale(.98)}
  .df-btn:disabled{opacity:.4;cursor:not-allowed}
  .df-btn.accent{background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 94%,#fff 6%),color-mix(in srgb,var(--acc) 76%,#5a2208));color:#1a0d04;border-color:transparent;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 4px 16px color-mix(in srgb,var(--acc) 25%,transparent)}
  .df-btn.accent:hover:not(:disabled){filter:brightness(1.1);color:#1a0d04;background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 94%,#fff 6%),color-mix(in srgb,var(--acc) 76%,#5a2208))}
  .df-btn.danger{border-color:rgba(255,107,125,.5);color:#ff9aa8}.df-btn.danger:hover:not(:disabled){border-color:var(--df-bad);color:#fff;background:rgba(120,30,44,.7)}
  .df-btn.danger.armed{background:var(--df-bad);color:#2a0710;border-color:transparent;font-size:12px}
  .df-btn.ghost{background:rgba(12,9,14,.62);backdrop-filter:blur(4px)}
  .df-btn.ico{padding:0;width:38px}
  .df-btn.tiny{font-size:11.5px;padding:5px 9px;min-height:28px}
  .df-chip{display:inline-flex;align-items:center;gap:6px;background:rgba(12,9,14,.78);border:1px solid var(--df-edge);border-radius:var(--df-r-sm);padding:7px 12px;font:700 13px var(--df-ui);letter-spacing:.09em;backdrop-filter:blur(4px)}
  .df-chip .ic{font-size:16px;color:var(--acc)}
  .df-name{background:rgba(12,9,14,.85);border:1px solid var(--df-edge);color:#fff;border-radius:var(--df-r-sm);padding:9px 13px;min-height:38px;font:700 15px var(--df-ui);width:230px;letter-spacing:.03em;pointer-events:auto;transition:border-color .15s}
  .df-name:focus{outline:none;border-color:var(--acc);box-shadow:0 0 0 3px color-mix(in srgb,var(--acc) 22%,transparent)}
  .df-name::placeholder{color:var(--df-ink-3);font-weight:500}
  .df-diff{background:rgba(12,9,14,.85);border:1px solid var(--df-edge);color:#fff;border-radius:var(--df-r-sm);padding:8px 10px;min-height:38px;font:700 13.5px var(--df-ui);letter-spacing:.04em;pointer-events:auto}
  .df-grow{flex:1}
  .df-room{border-color:var(--acc);color:var(--acc);letter-spacing:.24em}
  .dim{opacity:.6;font-weight:600;font-size:12.5px}
  /* ── toasts: icon-less cards with a colour spine + countdown bar ── */
  .df-toasts{position:absolute;top:calc(64px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;align-items:center;z-index:80;width:max-content;max-width:min(92vw,520px)}
  .df-toast{position:relative;overflow:hidden;display:flex;align-items:center;gap:10px;background:linear-gradient(180deg,rgba(30,23,29,.96),rgba(15,12,17,.96));border:1px solid var(--df-edge);border-left:3px solid var(--df-ink-2);border-radius:var(--df-r-sm);padding:10px 18px 11px 14px;font:600 16px var(--df-ui);letter-spacing:.03em;animation:dfToastIn .32s var(--df-ease);text-align:left;box-shadow:0 10px 30px rgba(0,0,0,.5)}
  .df-toast:after{content:"";position:absolute;left:0;bottom:0;height:2px;width:100%;background:currentColor;opacity:.55;transform-origin:left;animation:dfToastBar var(--tt,2.6s) linear forwards}
  .df-toast.df-info{border-left-color:#8fb4ff;color:#dbe6ff}.df-toast.df-warn{border-left-color:var(--df-bad);color:#ffd0d6}.df-toast.df-loot{border-left-color:var(--df-warn);color:#fff1c9;font-size:17px}
  .df-toast.df-info,.df-toast.df-warn,.df-toast.df-loot{color:var(--df-ink)}
  .df-toast.df-info:after{color:#8fb4ff}.df-toast.df-warn:after{color:var(--df-bad)}.df-toast.df-loot:after{color:var(--df-warn)}
  .df-toast.out{opacity:0;transform:translateY(-10px) scale(.97);transition:all .4s var(--df-ease)}
  @keyframes dfToastIn{from{opacity:0;transform:translateY(14px) scale(.96)}to{opacity:1;transform:none}}
  @keyframes dfToastBar{to{transform:scaleX(0)}}
  /* ── builder ── */
  .df-topbar{position:absolute;top:0;left:0;right:0;display:flex;gap:8px;align-items:center;padding:calc(10px + env(safe-area-inset-top,0px)) 12px 14px;background:linear-gradient(rgba(8,5,10,.94),rgba(8,5,10,.55) 70%,transparent);pointer-events:auto}
  .df-palette{position:absolute;bottom:calc(14px + env(safe-area-inset-bottom,0px));left:0;right:0;margin:0 auto;width:fit-content;display:flex;gap:4px;background:linear-gradient(180deg,rgba(24,18,24,.94),rgba(12,9,14,.94));border:1px solid var(--df-edge);border-radius:18px;padding:7px;pointer-events:auto;flex-wrap:wrap;justify-content:center;max-width:96vw;box-shadow:var(--df-shadow);backdrop-filter:blur(8px)}
  .df-tool{position:relative;display:flex;flex-direction:column;align-items:center;gap:3px;background:transparent;border:1px solid transparent;border-radius:13px;padding:8px 10px 6px;color:var(--df-ink-2);min-width:62px;transition:background .15s,border-color .15s,color .15s,transform .15s var(--df-ease)}
  .df-tool .ico{font-size:23px;line-height:1;display:grid;place-items:center;height:26px}.df-tool .ico .ic{font-size:25px}
  .df-tool .lbl{font:700 11.5px var(--df-ui);letter-spacing:.1em;text-transform:uppercase}
  .df-tool .df-key{position:absolute;top:3px;left:6px;font:700 10px var(--df-ui);opacity:.5;color:var(--df-ink-2);line-height:1}
  .df-tool:hover{background:rgba(255,255,255,.07);color:#fff;transform:translateY(-2px)}
  .df-tool.on{background:linear-gradient(180deg,color-mix(in srgb,var(--acc) 26%,transparent),color-mix(in srgb,var(--acc) 8%,transparent));border-color:var(--acc);color:#fff;box-shadow:0 0 18px color-mix(in srgb,var(--acc) 25%,transparent)}
  .df-tool.on .df-key{opacity:.95;color:var(--acc)}.df-tool.on .ico{color:var(--acc)}
  .df-subopts{position:absolute;bottom:calc(var(--df-palh,74px) + 22px);left:0;right:0;margin:0 auto;width:fit-content;display:flex;gap:6px;pointer-events:auto;flex-wrap:wrap;justify-content:center;max-width:92vw}
  .df-sub{background:rgba(18,14,19,.92);border:1px solid var(--df-edge);color:var(--df-ink-2);border-radius:var(--df-r-sm);padding:7px 13px;font:700 13.5px var(--df-ui);letter-spacing:.05em;transition:all .15s}
  .df-sub:hover{border-color:var(--df-edge-2);color:#fff}
  .df-sub.on{border-color:var(--acc);color:#fff;background:color-mix(in srgb,var(--acc) 18%,rgba(18,14,19,.92))}
  .df-sub .swatch{display:inline-block;width:24px;height:14px;border-radius:4px;vertical-align:middle}
  .df-subnote{background:rgba(18,14,19,.86);border-radius:var(--df-r-sm);padding:7px 13px;font:500 13.5px var(--df-ui);color:var(--df-ink-2);align-self:center}
  .df-subsep{opacity:.35;align-self:center;padding:0 2px;font-weight:800}
  .df-flexbreak{flex-basis:100%;height:0}
  .df-subopts.thumbs{background:linear-gradient(180deg,rgba(24,18,24,.95),rgba(12,9,14,.95));border:1px solid var(--df-edge);border-radius:var(--df-r-md);padding:9px;max-height:52vh;max-width:min(740px,94vw);overflow-y:auto;align-items:flex-start;box-shadow:var(--df-shadow);backdrop-filter:blur(8px)}
  .df-thumb{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;background:rgba(255,255,255,.04);border:1.5px solid transparent;border-radius:11px;padding:5px 3px;color:var(--df-ink-2);width:76px;transition:all .15s var(--df-ease)}
  .df-thumb:hover{border-color:var(--df-edge-2);background:rgba(255,255,255,.09);transform:translateY(-2px)}
  .df-thumb.on{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 18%,transparent);color:#fff}
  .df-thumbimg{width:62px;height:62px;object-fit:contain;border-radius:8px;background:radial-gradient(circle at 50% 34%,rgba(255,200,140,.16),rgba(10,8,12,.05))}
  .df-thumbemoji{display:flex;align-items:center;justify-content:center;font-size:34px}
  .df-fullrow{flex-basis:100%;text-align:center;margin-top:2px}
  .df-thumbph{display:flex;align-items:center;justify-content:center;font-size:22px;opacity:.5}
  .df-thumblbl{font:700 11.5px/1.15 var(--df-ui);text-align:center;max-width:72px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;letter-spacing:.02em}
  .df-thumbstat{font:600 11px var(--df-ui);opacity:.85;letter-spacing:.02em}.df-thumbstat b{color:#ff8a9a;font-weight:700}
  .df-texsw{width:62px}
  .df-texsw .df-thumbimg{width:54px;height:54px;object-fit:cover;background:none;image-rendering:auto;box-shadow:inset 0 0 0 1px rgba(0,0,0,.35)}
  .df-floors{position:absolute;right:calc(14px + env(safe-area-inset-right,0px));top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px;pointer-events:auto;padding:6px;border-radius:14px;background:rgba(12,9,14,.7);border:1px solid var(--df-edge);backdrop-filter:blur(6px)}
  .df-floor{width:44px;height:40px;background:rgba(255,255,255,.05);border:1px solid var(--df-edge);border-radius:10px;color:var(--df-ink-2);font:700 16px var(--df-ui);transition:all .15s}
  .df-floor:hover{color:#fff;border-color:var(--df-edge-2)}
  .df-floor.on{border-color:var(--acc);color:#fff;background:color-mix(in srgb,var(--acc) 22%,transparent)}.df-floor.add{opacity:.7}
  .df-hint{position:absolute;bottom:2px;left:10px;font:500 12px var(--df-ui);opacity:.5;letter-spacing:.03em}
  .df-validchip{position:absolute;top:62px;left:12px;pointer-events:auto;cursor:pointer;border-radius:var(--df-r-sm);padding:7px 13px;font:700 13px var(--df-ui);letter-spacing:.06em;border:1px solid;display:inline-flex;align-items:center;gap:6px;backdrop-filter:blur(4px);transition:transform .15s}
  .df-validchip:hover{transform:translateY(-1px)}.df-validchip .ic{font-size:16px}
  .df-validchip.good{background:rgba(14,48,32,.8);border-color:rgba(123,224,164,.5);color:var(--df-good)}
  .df-validchip.bad{background:rgba(66,20,26,.84);border-color:rgba(255,107,125,.5);color:#ffa8b3}
  .df-selpanel{position:absolute;bottom:calc(var(--df-palh,74px) + 30px);left:50%;transform:translateX(-50%);width:min(350px,92vw);background:linear-gradient(180deg,rgba(26,20,26,.97),rgba(12,9,14,.97));border:1px solid var(--acc);border-radius:var(--df-r-md);padding:14px 16px;pointer-events:auto;display:flex;flex-direction:column;gap:10px;box-shadow:0 0 28px color-mix(in srgb,var(--acc) 20%,transparent),var(--df-shadow);animation:dfPop .18s var(--df-ease)}
  .df-selpanel::after{content:"";position:absolute;bottom:-8px;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:var(--acc);border-bottom:0}
  .df-selhead{font:700 17px var(--df-ui);letter-spacing:.1em;text-transform:uppercase}
  .df-selrow{display:flex;gap:8px;flex-wrap:wrap}.df-selrow .df-btn{flex:1}.df-selrow>.df-name+.df-btn{flex:0 0 auto;padding-left:22px;padding-right:22px}.df-selrow>.df-name{min-width:0;width:auto}
  .df-selnote{font:500 13px/1.45 var(--df-ui);color:var(--df-ink-2)}
  .df-statgrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
  .df-stat{display:flex;flex-direction:column;gap:2px;font:700 11.5px var(--df-ui);color:var(--df-ink-2)}
  .df-stat>span{letter-spacing:.1em;text-transform:uppercase}
  .df-stat.ov{color:#fff}.df-stat.ov>span{color:var(--acc)}
  .df-stat input{width:100%;background:rgba(12,9,14,.9);border:1px solid var(--df-edge);border-radius:7px;color:#fff;padding:5px 6px;font:700 14px var(--df-ui);pointer-events:auto}
  .df-stat.ov input{border-color:var(--acc);background:color-mix(in srgb,var(--acc) 14%,rgba(12,9,14,.9))}
  .df-stat small{opacity:.55;font-size:10.5px;font-weight:600}
  .df-shopcfg{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .df-shoptog{background:rgba(255,255,255,.05);border:1px solid var(--df-edge);color:var(--df-ink-2);border-radius:9px;padding:7px 8px;font:700 13.5px var(--df-ui);cursor:pointer;pointer-events:auto}
  .df-shoptog.on{border-color:var(--acc);color:#fff;background:color-mix(in srgb,var(--acc) 18%,transparent)}
  /* ── modal ── */
  .df-modalback{position:absolute;inset:0;background:radial-gradient(ellipse at 50% 40%,rgba(8,5,10,.55),rgba(4,2,6,.82));backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;pointer-events:auto;z-index:70;animation:dfFade .2s ease;padding:max(12px,env(safe-area-inset-top,0px)) 12px max(12px,env(safe-area-inset-bottom,0px))}
  @keyframes dfFade{from{opacity:0}to{opacity:1}}
  .df-modal{position:relative;background:linear-gradient(180deg,rgba(30,23,29,.98),rgba(13,10,15,.98));border:1px solid var(--df-edge-2);border-radius:var(--df-r-lg);padding:24px 28px 24px;width:min(560px,100%);max-height:92vh;max-height:92dvh;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;box-shadow:var(--df-shadow),0 0 0 1px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,235,200,.1);animation:dfPop .24s var(--df-ease);text-align:left;color:var(--df-ink)}
  .df-modal:before{content:"";position:absolute;left:24px;right:24px;top:-1px;height:2px;background:linear-gradient(90deg,transparent,var(--acc),transparent);opacity:.8;border-radius:2px;pointer-events:none}
  .df-modal.wide{width:min(940px,100%)}.df-modal.narrow{width:min(440px,100%)}
  .df-modal:focus{outline:none}
  @keyframes dfPop{from{transform:translateY(14px) scale(.97);opacity:0}to{transform:none;opacity:1}}
  .df-mclose{position:sticky;float:right;top:-10px;margin:-12px -14px 0 8px;width:38px;height:38px;border-radius:50%;border:1px solid var(--df-edge);background:rgba(30,23,29,.95);color:var(--df-ink-2);font-size:0;line-height:1;z-index:2;display:grid;place-items:center;transition:all .15s}
  .df-mclose:before{content:"";width:16px;height:16px;background:currentColor;-webkit-mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round'%3E%3Cpath d='M6 6l12 12M18 6 6 18'/%3E%3C/svg%3E") center/contain no-repeat;mask:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2.2' stroke-linecap='round'%3E%3Cpath d='M6 6l12 12M18 6 6 18'/%3E%3C/svg%3E") center/contain no-repeat}
  .df-mclose:hover,.df-mclose:focus-visible{border-color:var(--acc);color:#fff;transform:rotate(90deg)}
  .df-vwarn{color:var(--df-warn);font-weight:600;margin:6px 0}
  .df-modal::-webkit-scrollbar{width:9px}.df-modal::-webkit-scrollbar-thumb{background:rgba(255,222,170,.22);border-radius:8px;border:2px solid transparent;background-clip:content-box}.df-modal::-webkit-scrollbar-track{background:transparent}
  .df-modal h3{margin:0 0 14px;font:800 24px var(--df-display);letter-spacing:.06em;color:#fff;text-transform:none}
  .df-vgood{color:var(--df-good);font:700 17px/1.6 var(--df-ui);margin-bottom:12px}
  .df-vbad{display:flex;gap:8px;align-items:center;color:#ffa8b3;font-weight:600;margin:6px 0}.df-vbad .ic{font-size:18px}
  .df-bigtime{font:800 58px var(--df-display);color:#fff;text-align:center;margin:4px 0 4px;letter-spacing:.05em;font-variant-numeric:tabular-nums;text-shadow:0 0 34px color-mix(in srgb,var(--acc) 70%,transparent)}
  .df-restable{width:100%;border-collapse:collapse;margin-bottom:12px}
  .df-restable td{padding:8px 10px;border-bottom:1px solid var(--df-edge);font:600 16px var(--df-ui)}
  .df-lb{font:500 14.5px/1.6 var(--df-ui);color:var(--df-ink-2);margin-bottom:14px}
  .df-lb b{color:var(--acc)}
  /* result / death screens */
  .df-result{text-align:center}
  .df-result .rk{display:block;font:700 12px var(--df-ui);letter-spacing:.4em;text-transform:uppercase;color:var(--acc);margin-bottom:2px}
  .df-result h3{font-size:34px;margin:0 0 2px;letter-spacing:.14em}
  .df-result .trophy{font-size:54px;color:var(--acc);filter:drop-shadow(0 0 22px color-mix(in srgb,var(--acc) 70%,transparent));animation:dfTrophy 1.1s var(--df-ease)}
  @keyframes dfTrophy{from{transform:scale(.3) rotate(-14deg);opacity:0}60%{transform:scale(1.15) rotate(3deg);opacity:1}to{transform:none}}
  .df-rstats{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin:12px 0 14px}
  .df-rstat{display:flex;flex-direction:column;align-items:center;gap:2px;padding:10px 4px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid var(--df-edge);animation:dfRise .5s var(--df-ease) both}
  .df-rstat:nth-child(2){animation-delay:.08s}.df-rstat:nth-child(3){animation-delay:.16s}.df-rstat:nth-child(4){animation-delay:.24s}
  @keyframes dfRise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
  .df-rstat .ic{font-size:20px;color:var(--acc)}.df-rstat b{font:700 22px var(--df-ui);font-variant-numeric:tabular-nums}.df-rstat small{font:600 11px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:var(--df-ink-3)}
  .df-restable td:first-child{text-align:left}.df-restable td{text-align:right;color:var(--df-ink-2)}.df-restable td:first-child{color:#fff}
  .df-restable .ic{font-size:18px;margin-right:6px}.df-restable .win .ic{color:var(--df-warn)}.df-restable .lose .ic{color:var(--df-ink-3)}
  /* ── escape HUD ── */
  .df-play{position:absolute;inset:0}
  .df-vitals{position:absolute;left:calc(18px + env(safe-area-inset-left,0px));bottom:calc(18px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;gap:7px;width:296px}
  .df-vrow{display:flex;gap:10px;align-items:stretch}
  .df-portrait{position:relative;flex:0 0 auto;width:62px;height:62px;border-radius:50%;display:grid;place-items:center;background:radial-gradient(circle at 50% 38%,color-mix(in srgb,var(--acc) 34%,#241a1f),#0d090f 75%);border:2px solid var(--acc);box-shadow:0 0 0 3px rgba(8,5,10,.8),0 0 22px color-mix(in srgb,var(--acc) 35%,transparent),inset 0 0 14px rgba(0,0,0,.6);color:var(--acc)}
  .df-portrait .ic{font-size:30px}
  .df-lvl{position:absolute;right:-6px;bottom:-4px;min-width:30px;padding:1px 7px;border-radius:99px;background:linear-gradient(180deg,#ffe8a8,#d39a2c);color:#2a1604;font:800 13px var(--df-ui);text-align:center;border:2px solid #120b0e;letter-spacing:.02em}
  .df-bars{flex:1;display:flex;flex-direction:column;justify-content:center;gap:5px;min-width:0}
  .df-bar{position:relative;height:24px;background:rgba(8,5,10,.84);border:1px solid rgba(255,222,170,.22);border-radius:7px;overflow:hidden;box-shadow:inset 0 2px 5px rgba(0,0,0,.6),0 4px 12px rgba(0,0,0,.35)}
  .df-bar.mana{height:12px;border-radius:5px}
  .df-bar.xp{height:7px;border-radius:4px;border-color:rgba(255,222,170,.12)}
  .df-bar .fill,.df-bar .ghost{position:absolute;inset:0 auto 0 0;width:100%}
  .df-bar .fill{transition:width .16s ease-out}.df-bar .ghost{background:rgba(255,255,255,.55);transition:width .7s .25s ease-out}
  .df-bar.hp .fill{background:linear-gradient(180deg,#ff7a7a,#e0283c 55%,#a31226);box-shadow:inset 0 1px 0 rgba(255,255,255,.35)}
  .df-bar.hp.low .fill{animation:dfLow .7s ease-in-out infinite alternate}
  @keyframes dfLow{from{filter:brightness(1)}to{filter:brightness(1.55) saturate(1.2)}}
  .df-bar.mana .fill{background:linear-gradient(180deg,#8fd0ff,#3d7bff 60%,#2447b8);box-shadow:inset 0 1px 0 rgba(255,255,255,.3)}
  .df-bar.xp .fill{background:linear-gradient(90deg,#c79a2e,#ffe27a)}
  .df-bar span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:700 14.5px var(--df-ui);letter-spacing:.06em;text-shadow:0 1px 3px #000,0 0 6px rgba(0,0,0,.8);font-variant-numeric:tabular-nums}
  .df-xprow{display:flex;justify-content:space-between;font:600 11.5px var(--df-ui);letter-spacing:.1em;color:var(--df-ink-2);text-transform:uppercase;margin:-1px 2px -2px;text-shadow:0 1px 2px #000}
  .df-inv{display:flex;gap:6px;flex-wrap:wrap}
  .df-slot{display:inline-flex;align-items:center;gap:6px;background:rgba(10,7,12,.82);border:1px solid var(--df-edge);border-radius:9px;padding:4px 10px 4px 8px;font:700 15px var(--df-ui);font-variant-numeric:tabular-nums;backdrop-filter:blur(3px);transition:transform .2s var(--df-ease),border-color .2s}
  .df-slot .ic{font-size:18px}.df-slot.k .ic{color:#ffd45a}.df-slot.g .ic{color:#ffc43d}.df-slot.p .ic{color:#ff6b7d}.df-slot.m .ic{color:#6aa8ff}.df-slot.c .ic{color:#e6a5ff}
  .df-slot.bump{animation:dfBump .45s var(--df-ease)}
  @keyframes dfBump{0%{transform:scale(1)}35%{transform:scale(1.22);border-color:var(--df-warn)}100%{transform:scale(1)}}
  .df-slot.tier{border-color:rgba(255,215,105,.5);color:#ffe9b0}
  .df-topright{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));display:flex;gap:8px;align-items:center}
  .df-topright .df-btn{width:40px;min-height:40px;padding:0}
  .df-topcenter{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);pointer-events:none;display:flex;flex-direction:column;align-items:center;gap:6px}
  .df-timer{font:700 22px var(--df-ui);letter-spacing:.1em;font-variant-numeric:tabular-nums;padding:5px 18px;background:linear-gradient(180deg,rgba(24,18,24,.9),rgba(10,7,12,.9));border-color:var(--df-edge-2);border-radius:99px}
  .df-timer .ic{font-size:18px}
  /* objective tracker (top-left): what is left to do on this floor, always visible */
  .df-tracker{position:absolute;top:calc(12px + env(safe-area-inset-top,0px));left:calc(12px + env(safe-area-inset-left,0px));display:flex;flex-direction:column;gap:6px;min-width:178px;padding:9px 12px;background:linear-gradient(180deg,rgba(24,18,24,.84),rgba(10,7,12,.84));border:1px solid var(--df-edge);border-radius:12px;backdrop-filter:blur(5px);box-shadow:0 8px 22px rgba(0,0,0,.4)}
  .df-tr-h{font:700 11px var(--df-ui);letter-spacing:.26em;text-transform:uppercase;color:var(--acc)}
  .df-tr-row{display:flex;align-items:center;gap:8px;font:600 15px var(--df-ui);color:var(--df-ink)}
  .df-tr-row .ic{font-size:17px;color:var(--df-ink-2)}.df-tr-row .v{margin-left:auto;font-variant-numeric:tabular-nums;font-weight:700;padding:0 8px;border-radius:7px;background:rgba(255,255,255,.08)}
  .df-tr-row.done{color:var(--df-good)}.df-tr-row.done .ic{color:var(--df-good)}.df-tr-row.done .v{background:rgba(123,224,164,.18)}
  .df-tr-row.foe .ic{color:#ff8a78}.df-tr-row.exit.ready{animation:dfPulse 1.4s ease-in-out infinite}
  .df-tr-row.exit .ic{color:#b79bff}
  @keyframes dfPulse{50%{filter:brightness(1.5)}}
  /* boss bar */
  .df-bossbar{position:absolute;top:calc(64px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);width:min(560px,70vw);display:none;flex-direction:column;align-items:center;gap:4px;animation:dfBoss .5s var(--df-ease)}
  .df-bossbar.on{display:flex}
  @keyframes dfBoss{from{opacity:0;transform:translate(-50%,-14px)}to{opacity:1;transform:translate(-50%,0)}}
  .df-bossname{font:800 19px var(--df-display);letter-spacing:.2em;text-transform:uppercase;color:#ffd8a0;text-shadow:0 2px 8px #000,0 0 18px rgba(255,120,60,.6);display:flex;align-items:center;gap:10px}
  .df-bossname .ic{font-size:20px;color:#ff8a4a}
  .df-bossbar .df-bar{width:100%;height:16px;border-radius:4px;border-color:rgba(255,170,110,.5)}
  .df-bossbar .df-bar .fill{background:linear-gradient(180deg,#ffb26a,#e05a1c 55%,#8c2a08)}
  .df-bossbar .df-bar:before,.df-bossbar .df-bar:after{content:"";position:absolute;top:0;bottom:0;width:2px;background:rgba(0,0,0,.6);z-index:2}.df-bossbar .df-bar:before{left:33%}.df-bossbar .df-bar:after{left:66%}
  /* mini target plate */
  .df-targetplate{position:absolute;top:calc(62px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);width:280px;background:linear-gradient(180deg,rgba(24,18,24,.88),rgba(10,7,12,.88));border:1px solid rgba(255,107,125,.45);border-radius:11px;padding:7px 12px 9px}
  .df-tname{font:700 15px var(--df-ui);letter-spacing:.12em;text-align:center;margin-bottom:4px;color:#ffc4cc;text-transform:uppercase;display:flex;align-items:center;justify-content:center;gap:7px}
  .df-tname .ic{font-size:16px;color:#ffb35a}
  .df-bar.thp{height:13px;border-radius:5px;border-color:rgba(255,107,125,.4)}
  .df-bar.thp .fill{background:linear-gradient(180deg,#ff8a8a,#d82a3e)}
  .df-bar.thp span{font-size:11.5px}
  /* framed minimap */
  .df-mapframe{position:absolute;top:calc(60px + env(safe-area-inset-top,0px));right:calc(12px + env(safe-area-inset-right,0px));padding:5px;background:linear-gradient(160deg,rgba(40,30,34,.94),rgba(12,9,14,.94));border:1px solid var(--df-edge-2);border-radius:50%;box-shadow:0 8px 22px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.05);overflow:hidden}
  .df-mapframe:after{content:"";position:absolute;inset:0;border-radius:50%;box-shadow:inset 0 0 22px 4px rgba(6,4,8,.75);pointer-events:none}
  .df-minimap{display:block;border-radius:50%;background:rgba(6,4,8,.6)}
  .df-mapn{position:absolute;top:7px;left:50%;transform:translateX(-50%);font:800 11px var(--df-ui);color:var(--acc);text-shadow:0 1px 2px #000;pointer-events:none;z-index:2}
  .df-floorlbl{position:absolute;bottom:7px;left:50%;transform:translateX(-50%);font:700 11px var(--df-ui);letter-spacing:.14em;color:#fff;text-shadow:0 1px 3px #000;pointer-events:none;z-index:2;white-space:nowrap}
  /* prompt */
  .df-prompt{position:absolute;left:50%;top:60%;transform:translateX(-50%);display:inline-flex;align-items:center;gap:10px;background:linear-gradient(180deg,rgba(26,20,26,.94),rgba(10,7,12,.94));border:1px solid var(--acc);border-radius:99px;padding:8px 20px 8px 10px;font:700 17px var(--df-ui);letter-spacing:.05em;box-shadow:0 0 22px color-mix(in srgb,var(--acc) 25%,transparent);animation:dfPromptIn .22s var(--df-ease)}
  @keyframes dfPromptIn{from{opacity:0;transform:translate(-50%,8px)}to{opacity:1;transform:translate(-50%,0)}}
  .df-prompt b{display:inline-grid;place-items:center;min-width:28px;height:28px;border-radius:7px;background:var(--acc);color:#1a0d04;font-weight:800;padding:0 7px}
  .df-prompt.need{border-color:var(--df-bad);color:#ffc0c8;box-shadow:0 0 22px rgba(255,107,125,.2);padding-left:16px}
  /* hotbar: icon slots with a clockwise cooldown sweep */
  .df-abilities{position:absolute;bottom:calc(18px + env(safe-area-inset-bottom,0px));left:50%;transform:translateX(-50%);display:flex;gap:8px;align-items:flex-end}
  .df-hslot{pointer-events:auto;cursor:pointer;touch-action:none;position:relative;width:60px;height:60px;background:linear-gradient(180deg,rgba(34,26,32,.94),rgba(12,9,14,.94));border:1.5px solid var(--df-edge-2);border-radius:13px;display:flex;align-items:center;justify-content:center;overflow:hidden;color:#fff;transition:transform .14s var(--df-ease),border-color .2s,box-shadow .2s}
  .df-hslot:hover{transform:translateY(-3px);border-color:var(--acc)}
  .df-hslot .hic{font-size:30px;line-height:1;display:grid;place-items:center}.df-hslot .hic .ic{font-size:30px}
  .df-hslot.t-potion .hic{color:#ff7d8c}.df-hslot.t-mana .hic{color:#7ab4ff}.df-hslot.t-special .hic{color:var(--acc)}.df-hslot.t-frost .hic{color:#9fe3ff}.df-hslot.t-chain .hic{color:#ffe36a}
  .df-hslot .hk{position:absolute;top:3px;left:5px;font:700 11.5px var(--df-ui);color:var(--df-ink-2);z-index:3;text-shadow:0 1px 2px #000}
  .df-hslot .hct{position:absolute;bottom:2px;right:5px;font:800 15px var(--df-ui);color:#fff;text-shadow:0 1px 3px #000;z-index:3}
  .df-hslot .hcd{position:absolute;inset:0;z-index:2;background:conic-gradient(rgba(6,4,9,0) var(--p,0%),rgba(6,4,9,.78) 0)}
  .df-hslot .hcdt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font:800 17px var(--df-ui);color:#fff;z-index:3;text-shadow:0 1px 4px #000;font-variant-numeric:tabular-nums}
  .df-hslot.cd .hic{opacity:.45}
  .df-hslot.ready-pop{animation:dfReady .5s var(--df-ease)}
  @keyframes dfReady{0%{box-shadow:0 0 0 0 var(--acc)}100%{box-shadow:0 0 0 14px transparent}}
  .df-hslot.off{opacity:.38;filter:grayscale(.8)}
  .df-combo{font:800 28px var(--df-display);letter-spacing:.06em;color:#ffcf5a;text-shadow:0 0 14px rgba(255,160,50,.8),0 2px 3px #000;min-width:48px;opacity:0;transform:scale(.7);transition:opacity .12s,transform .2s var(--df-ease);align-self:center}
  .df-combo.on{opacity:1;transform:scale(1)}
  .df-crosshair{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px 0 0 -3px;border-radius:50%;background:rgba(255,255,255,.85);box-shadow:0 0 0 1.5px rgba(0,0,0,.65),0 0 8px rgba(255,255,255,.35);font-size:0}
  .df-vignette{position:absolute;inset:0;pointer-events:none;opacity:0;box-shadow:inset 0 0 160px 50px rgba(255,30,50,.55)}
  .df-vignette.hurt{animation:dfHurt .5s ease}
  .df-vignette.lowhp{opacity:.55;animation:dfBeat 1.1s ease-in-out infinite}
  @keyframes dfHurt{0%{opacity:.95}100%{opacity:0}}
  @keyframes dfBeat{0%,100%{opacity:.25}50%{opacity:.6}}
  .df-objective{position:absolute;top:15%;left:50%;transform:translateX(-50%);display:flex;align-items:center;gap:10px;font:700 20px var(--df-ui);letter-spacing:.08em;background:linear-gradient(90deg,transparent,rgba(10,7,12,.88) 12%,rgba(10,7,12,.88) 88%,transparent);padding:12px 54px;transition:opacity .9s;text-align:center;white-space:nowrap;text-shadow:0 2px 6px #000}
  .df-objective .ic{color:var(--acc);font-size:22px}.df-objective.out{opacity:0}
  /* banners: floor arrival, level up, death */
  .df-banner{position:absolute;left:0;right:0;top:30%;display:flex;flex-direction:column;align-items:center;gap:2px;pointer-events:none;animation:dfBanner 2.6s var(--df-ease) forwards}
  .df-banner .t{font:800 44px var(--df-display);letter-spacing:.24em;text-indent:.24em;color:#fff;text-shadow:0 0 30px color-mix(in srgb,var(--acc) 70%,transparent),0 3px 0 rgba(0,0,0,.5)}
  .df-banner .s{font:700 15px var(--df-ui);letter-spacing:.34em;text-transform:uppercase;color:var(--acc)}
  .df-banner:before,.df-banner:after{content:"";width:min(380px,60vw);height:1px;background:linear-gradient(90deg,transparent,var(--acc),transparent)}
  @keyframes dfBanner{0%{opacity:0;transform:scale(1.14);filter:blur(6px)}14%{opacity:1;transform:none;filter:none}78%{opacity:1}100%{opacity:0;transform:translateY(-6px)}}
  .df-death{position:absolute;inset:0;display:none;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:radial-gradient(ellipse at 50% 50%,rgba(60,4,10,.5),rgba(10,2,4,.86));pointer-events:none;animation:dfFade .6s ease}
  .df-death.on{display:flex}
  .df-death .ic{font-size:64px;color:#ff6b7d;filter:drop-shadow(0 0 24px rgba(255,60,80,.7))}
  .df-death .t{font:800 54px var(--df-display);letter-spacing:.28em;text-indent:.28em;color:#ffd0d6;text-shadow:0 0 36px rgba(255,50,70,.7)}
  .df-death .s{font:700 18px var(--df-ui);letter-spacing:.2em;text-transform:uppercase;color:#ff9aa8}
  .df-death .ring{position:relative;width:96px;height:96px;margin-top:6px;border-radius:50%;background:conic-gradient(#ff6b7d var(--p,0%),rgba(255,255,255,.1) 0);display:grid;place-items:center}
  .df-death .ring:before{content:"";position:absolute;inset:7px;border-radius:50%;background:#12060a}
  .df-death .ring b{position:relative;font:800 34px var(--df-ui);font-variant-numeric:tabular-nums}
  .df-lvlup{position:absolute;left:50%;top:22%;transform:translateX(-50%);display:flex;align-items:center;gap:12px;padding:10px 26px;border-radius:99px;background:linear-gradient(90deg,rgba(80,56,10,.9),rgba(30,20,4,.92));border:1px solid #ffd45a;font:800 22px var(--df-ui);letter-spacing:.14em;text-transform:uppercase;color:#ffe9a8;box-shadow:0 0 40px rgba(255,200,60,.4);animation:dfBanner 2.4s var(--df-ease) forwards;pointer-events:none}
  .df-lvlup .ic{font-size:24px;color:#ffd45a}
  /* ── settings (markup lives in game.js — styled here) ── */
  .df-setrow{display:flex;align-items:center;justify-content:space-between;gap:16px;margin:4px 0;padding:9px 2px;font:600 16px var(--df-ui);border-bottom:1px solid rgba(255,222,170,.07)}
  .df-setrow input[type=range]{flex:1;max-width:220px;-webkit-appearance:none;appearance:none;height:6px;border-radius:99px;background:rgba(255,255,255,.14);outline:none;pointer-events:auto}
  .df-setrow input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;border-radius:50%;background:var(--acc);border:3px solid #1a0d04;box-shadow:0 0 0 2px var(--acc),0 2px 8px rgba(0,0,0,.6);cursor:pointer}
  .df-setrow input[type=range]::-moz-range-thumb{width:16px;height:16px;border-radius:50%;background:var(--acc);border:3px solid #1a0d04;box-shadow:0 0 0 2px var(--acc);cursor:pointer}
  .df-setrow .df-toggle{width:50px;height:28px;border-radius:99px;background:rgba(255,255,255,.12);border:1px solid var(--df-edge);position:relative;cursor:pointer;pointer-events:auto;flex:none;transition:background .2s}
  .df-setrow .df-toggle.on{background:var(--acc);border-color:transparent}
  .df-setrow .df-toggle::after{content:"";position:absolute;top:3px;left:3px;width:20px;height:20px;border-radius:50%;background:#fff;transition:left .2s var(--df-ease);box-shadow:0 1px 4px rgba(0,0,0,.5)}
  .df-setrow .df-toggle.on::after{left:25px;background:#1a0d04}
  .df-setrow .df-toggle:focus-visible,.df-setrow input:focus-visible,.df-setrow select:focus-visible,.df-modal button:focus-visible{outline:2px solid var(--acc);outline-offset:3px}
  .df-sethead{margin:20px 0 4px;font:700 12px var(--df-ui);letter-spacing:.26em;text-transform:uppercase;color:var(--acc);display:flex;align-items:center;gap:10px}
  .df-sethead:after{content:"";flex:1;height:1px;background:linear-gradient(90deg,color-mix(in srgb,var(--acc) 40%,transparent),transparent)}
  .df-fps{position:absolute;bottom:8px;right:10px;font:700 13px ui-monospace,Consolas,monospace;color:#7dffb0;background:rgba(8,10,16,.7);padding:4px 9px;border-radius:8px;z-index:50;pointer-events:none}
  .df-dbg{position:absolute;top:10px;left:10px;font:600 12px/1.55 ui-monospace,Consolas,monospace;color:#8effc0;background:rgba(6,10,18,.82);border:1px solid rgba(120,220,180,.32);border-radius:8px;padding:7px 11px;z-index:60;pointer-events:none;white-space:pre;text-align:left}
  /* shop */
  .df-shop{display:flex;flex-direction:column;gap:8px;margin:6px 0 14px;max-height:52vh;overflow:auto}
  .df-shoprow{display:flex;align-items:center;gap:14px;background:rgba(255,255,255,.04);border:1px solid var(--df-edge);border-radius:12px;padding:10px 14px;transition:border-color .15s}
  .df-shoprow:hover{border-color:var(--df-edge-2)}
  .df-shopicon{flex:0 0 auto;width:46px;height:46px;border-radius:11px;display:grid;place-items:center;font-size:25px;background:rgba(255,255,255,.07);border:1px solid var(--df-edge)}
  .df-shopinfo{display:flex;flex-direction:column;gap:1px;flex:1;text-align:left}
  .df-shopinfo b{font:700 17px var(--df-ui);letter-spacing:.03em}
  .df-shopdesc{font:500 13.5px var(--df-ui);color:var(--df-ink-2)}
  .df-shoprow .df-btn{min-width:88px}
  .df-gold{display:inline-flex;align-items:center;gap:6px;float:right;font:700 17px var(--df-ui);color:#ffd45a}.df-gold .ic{font-size:19px}
  /* ── phone pad up (game.syncTouch sets html.df-pad): the shared stick owns the
        bottom-left and its buttons the bottom-right, so vitals go top-left under the
        tracker and the hotbar sits between them (landscape) or above them (portrait) ── */
  html.df-pad .df-tracker{top:calc(58px + env(safe-area-inset-top,0px));left:10px;min-width:0;max-width:calc(100vw - 142px);padding:6px 9px;gap:3px}
  html.df-pad .df-tr-row{font-size:13px}html.df-pad .df-tr-h{display:none}
  html.df-pad .df-vitals{bottom:auto;top:calc(58px + var(--trk-h,76px) + 8px + env(safe-area-inset-top,0px));left:10px;width:min(226px,calc(100vw - 142px));gap:4px}
  html.df-pad .df-portrait{width:46px;height:46px}html.df-pad .df-portrait .ic{font-size:23px}html.df-pad .df-lvl{font-size:11px;min-width:24px}
  html.df-pad .df-bar.hp{height:19px}html.df-pad .df-bar span{font-size:12px}html.df-pad .df-bar.mana{height:9px}
  html.df-pad .df-xprow{display:none}
  html.df-pad .df-topcenter{left:10px;transform:none;top:calc(10px + env(safe-area-inset-top,0px));align-items:flex-start}
  html.df-pad .df-timer{font-size:17px;padding:4px 12px;min-height:40px}
  html.df-pad .df-objective{top:34%;white-space:normal;max-width:84vw;width:max-content;font-size:15px;padding:10px 22px;line-height:1.3}
  html.df-pad .df-prompt{top:50%}
  html.df-pad .df-abilities{gap:5px}
  html.df-pad .df-hslot{width:48px;height:48px;border-radius:11px}html.df-pad .df-hslot .hic,html.df-pad .df-hslot .hic .ic{font-size:23px}
  html.df-pad .df-combo{min-width:0}
  html.df-pad .df-inv .df-slot{padding:2px 7px;font-size:13px}html.df-pad .df-inv .df-slot .ic{font-size:15px}
  html.df-pad .df-mapframe{top:calc(58px + env(safe-area-inset-top,0px))}
  html.df-pad .df-mapframe,html.df-pad .df-minimap{max-width:112px;max-height:112px}
  @media (orientation:portrait){ html.df-pad .df-abilities{bottom:206px} }
  @media (orientation:landscape){ html.df-pad .df-abilities{bottom:10px} }
  /* builder with the pad: the keyboard hint is meaningless; palette steps clear of the stick + ROT/DEL */
  html.df-pad .df-hint{display:none}
  html.df-pad .df-subopts, html.df-pad .df-subopts.thumbs{max-width:calc(100vw - 136px)}
  @media (orientation:landscape){ html.df-pad .df-palette{max-width:calc(100vw - 330px)} }
  @media (orientation:portrait){ html.df-pad .df-palette{bottom:156px}
    html.df-pad .df-subopts{bottom:calc(var(--df-palh,74px) + 178px)} html.df-pad .df-subopts.thumbs{max-height:38vh}
    html.df-pad .df-selpanel{bottom:calc(var(--df-palh,74px) + 186px)} }
  /* builder top bar is ~940px of controls: below that, Validate / Save / Share / Test
     were cut off with no way to reach them — make the bar swipe-scroll instead */
  @media (max-width:980px){ .df-topbar{overflow-x:auto;overflow-y:hidden;scrollbar-width:none;touch-action:pan-x;overscroll-behavior-x:contain}
    .df-topbar::-webkit-scrollbar{display:none} .df-topbar>*{flex-shrink:0} }
  @media (max-height:430px){ html.df-pad .df-minimap{width:92px;height:92px}
    .df-subopts.thumbs{max-height:34vh;padding:6px}
    .df-texsw{width:50px} .df-texsw .df-thumbimg{width:40px;height:40px} }
  @media (max-width:820px){ .df-tool .lbl{display:none} .df-tool{min-width:46px;padding:8px 8px} .df-name{width:140px} .df-minimap{width:124px;height:124px}
    .df-modal{padding:20px 18px;max-height:94dvh}.df-modal h3{font-size:21px}.df-bigtime{font-size:46px}.df-rstats{grid-template-columns:1fr 1fr}
    .df-banner .t{font-size:30px}.df-death .t{font-size:34px}.df-objective{font-size:15px;padding:9px 26px;white-space:normal;max-width:92vw}
    .df-targetplate{top:calc(104px + env(safe-area-inset-top,0px));width:230px}.df-bossbar{top:calc(104px + env(safe-area-inset-top,0px));width:86vw} }
  @media (max-width:600px){ .df-tracker{min-width:0} .df-vitals{width:min(250px,60vw)} .df-hslot{width:52px;height:52px} .df-abilities{gap:6px} }
  @media (min-width:1700px) and (min-height:940px){ .df-play,.df-topbar,.df-palette,.df-toasts{zoom:1.2} }
  @media (min-width:2400px) and (min-height:1300px){ .df-play,.df-topbar,.df-palette,.df-toasts{zoom:1.55} }
  @media (hover:none) and (pointer:coarse){ .df-btn{min-height:44px} .df-topright .df-btn{width:44px;min-height:44px} .df-floor{height:44px} .df-sub{min-height:40px} .df-tool{min-height:50px} .df-mclose{width:44px;height:44px} }
  `;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);
}
