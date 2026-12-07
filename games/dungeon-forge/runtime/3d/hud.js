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

export class Hud {
  constructor(game) {
    this.g = game;
    this.modalOpen = false;
    injectStyle();
    this.root = el(`<div class="df-hud"></div>`);
    game.container.appendChild(this.root);
    this.toasts = el(`<div class="df-toasts"></div>`);
    this.root.appendChild(this.toasts);
    // Esc closes any dismissable modal (pause → resume, settings, menus). Marks the
    // event so the escape-mode Esc→pause handler doesn't instantly re-open pause.
    window.addEventListener("keydown", (e) => {
      if (e.code !== "Escape" || !this._modal || this._modal.dataset.sticky) return;
      e._dfHandled = true;
      const x = this._modal.querySelector('[data-a="mclose"]');
      if (x) x.click();
    });
  }

  toast(msg, kind = "info") {
    if (!msg) return;
    const t = el(`<div class="df-toast df-${kind}">${esc(msg)}</div>`);
    this.toasts.appendChild(t);
    setTimeout(() => { t.classList.add("out"); setTimeout(() => t.remove(), 400); }, kind === "loot" ? 3400 : 2600);
    while (this.toasts.children.length > 5) this.toasts.firstChild.remove();
  }

  // ═══════════════════════════ BUILDER ═══════════════════════════
  showBuilder(b) {
    this.b = b;
    this.bWrap = el(`<div class="df-build"></div>`);
    this.root.appendChild(this.bWrap);

    // top bar
    this.bTop = el(`<div class="df-topbar">
      <button data-a="back" class="df-btn ghost">‹ MENU</button>
      <input data-a="name" name="dungeonName" class="df-name" maxlength="40" value="${esc(b.d.name)}" title="Dungeon name">
      <span class="df-chip" data-a="theme">${b.d.theme === "scifi" ? "🤖 SCI-FI" : "🏰 FANTASY"}</span>
      <select data-a="diff" class="df-diff" title="Difficulty">
        <option value="1">Easy</option><option value="2">Normal</option><option value="3">Deadly</option>
      </select>
      <span class="df-grow"></span>
      <span class="df-chip df-room" data-a="room" style="display:none"></span>
      <button data-a="undo" class="df-btn ghost" title="Undo (Ctrl+Z)">↶</button>
      <button data-a="redo" class="df-btn ghost" title="Redo (Ctrl+Y)">↷</button>
      <button data-a="gear" class="df-btn ghost" title="Settings">⚙</button>
      <button data-a="validate" class="df-btn">✔ VALIDATE</button>
      <button data-a="save" class="df-btn">💾 SAVE</button>
      <button data-a="share" class="df-btn">🔗 SHARE</button>
      <button data-a="test" class="df-btn accent">▶ PLAYTEST</button>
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
    this.bTop.querySelector('[data-a="save"]').onclick = () => { this.g.audio.sfx("confirm"); this.g.menu.saveDungeon(b.d); this.toast("Saved to My Dungeons 💾", "info"); };
    this.bTop.querySelector('[data-a="share"]').onclick = () => { this.g.audio.sfx("ui"); this.g.menu.shareDialog(b.d); };
    this.bTop.querySelector('[data-a="test"]').onclick = () => { this.g.audio.sfx("confirm"); this.g.menu.testPlay(b.d); };

    // tool palette
    this.bPal = el(`<div class="df-palette"></div>`);
    this.bWrap.appendChild(this.bPal);
    TOOLS.forEach((t, i) => {
      const key = i === 9 ? 0 : i + 1;
      const btn = el(`<button class="df-tool" data-tool="${t.id}" title="${t.label} (${key})"><span class="df-key">${key}</span><span class="ico">${t.icon}</span><span class="lbl">${t.label}</span></button>`);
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
      this.bValid.innerHTML = v.ok ? "✔ Solvable" : "⚠ " + esc(v.problems[0].msg);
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
      ? `<div class="df-vgood">✔ This dungeon is solvable!<br><span class="dim">${v.solvability ? `${v.solvability.totalKeys} key(s) placed · ${v.solvability.keysUsed} needed for locked doors` : ""}</span></div>`
      : v.problems.map((p) => `<div class="df-vbad">⚠ ${esc(p.msg)}</div>`).join("");
    const warn = (v.warnings || []).map((w) => `<div class="df-vwarn">⚠ ${esc(w.msg)}</div>`).join("");
    this.modal(`<h3>Dungeon check</h3>${list}${warn}<div class="df-selrow"><button data-a="ok" class="df-btn accent">OK</button></div>`,
      (m) => { m.querySelector('[data-a="ok"]').onclick = () => this.closeModal(); });
  }

  /** opts.sticky: backdrop clicks don't dismiss (results/shop must close through
   *  their own buttons so the game state they own is cleaned up).
   *  opts.onDismiss: run when the backdrop / ✕ dismisses the modal. */
  modal(html, wire, opts = {}) {
    if (this._modal) { this._modal.remove(); this._modal = null; }   // swap, without flashing the pad back in
    this.modalOpen = true;
    if (this.g.syncTouch) this.g.syncTouch();            // the pad sits above dialogs — hide it
    this._modal = el(`<div class="df-modalback"><div class="df-modal" role="dialog" aria-modal="true">${opts.sticky ? "" : `<button class="df-mclose" data-a="mclose" aria-label="Close">✕</button>`}${html}</div></div>`);
    if (opts.sticky) this._modal.dataset.sticky = "1";
    this.root.appendChild(this._modal);
    this._onDismiss = opts.onDismiss || null;
    const dismiss = () => { const cb = this._onDismiss; this.closeModal(); if (cb) cb(); };
    if (!opts.sticky) {
      this._modal.addEventListener("pointerdown", (e) => { if (e.target === this._modal) dismiss(); });
      const x = this._modal.querySelector('[data-a="mclose"]');
      if (x) x.onclick = dismiss;
    }
    if (wire) wire(this._modal.querySelector(".df-modal"));
  }
  closeModal() {
    const was = this.modalOpen;
    if (this._modal) { this._modal.remove(); this._modal = null; }
    this.modalOpen = false; this._onDismiss = null;
    if (was && this.g.syncTouch) this.g.syncTouch();      // bring the phone pad back
  }

  // ═══════════════════════════ ESCAPE ═══════════════════════════
  showEscape(esc_) {
    this.e = esc_;
    this.eWrap = el(`<div class="df-play">
      <div class="df-vitals">
        <div class="df-lvlrow"><span class="df-lvl" data-a="lvl">Lv 1</span><span class="df-xptxt" data-a="xptxt"></span></div>
        <div class="df-bar hp"><div class="fill" data-a="hp"></div><span data-a="hptxt"></span></div>
        <div class="df-bar mana"><div class="fill" data-a="mana"></div></div>
        <div class="df-bar xp"><div class="fill" data-a="xp"></div></div>
        <div class="df-inv">
          <span class="df-slot" data-a="keys" title="Keys">🗝️ 0</span>
          <span class="df-slot" data-a="gold" title="Gold">💰 0</span>
          <span class="df-slot" data-a="potions" title="Q to drink">🧪 1</span>
          <span class="df-slot" data-a="manapots" title="X to drink">🔷 0</span>
          <span class="df-slot" data-a="charms" title="Damage charms" style="display:none">✨ 0</span>
          <span class="df-slot tier" data-a="wt" title="Weapon tier" style="display:none">⚔ I</span>
          <span class="df-slot tier" data-a="at" title="Armor tier" style="display:none">🛡 I</span>
        </div>
      </div>
      <div class="df-topcenter"><span class="df-chip df-timer" data-a="timer">0.0s</span></div>
      <div class="df-topright">
        <span class="df-chip" data-a="floorN">Floor 1</span>
        <button class="df-btn ghost" data-a="pause" title="Pause (Esc)" aria-label="Pause">⏸</button>
        <button class="df-btn ghost" data-a="settings" title="Settings" aria-label="Settings">⚙</button>
        <button class="df-btn ghost" data-a="quit" aria-label="Quit run">✕</button>
      </div>
      <div class="df-foespanel" data-a="foespanel">
        <span class="df-foesicon">👹</span><span class="df-foeslabel">Enemies left</span><span class="df-foescount" data-a="foescount">0</span>
      </div>
      <div class="df-targetplate" data-a="tplate" style="display:none">
        <div class="df-tname" data-a="tname"></div>
        <div class="df-bar thp"><div class="fill" data-a="thp"></div><span data-a="thptxt"></span></div>
      </div>
      <div class="df-mapframe"><canvas class="df-minimap" data-a="map" width="180" height="180"></canvas></div>
      <div class="df-prompt" data-a="prompt" style="display:none"></div>
      <div class="df-abilities" data-a="abilities"></div>
      <div class="df-crosshair">·</div>
      <div class="df-vignette" data-a="vig"></div>
      <div class="df-objective" data-a="obj"></div>
    </div>`);
    this.root.appendChild(this.eWrap);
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
    const obj = this.eWrap.querySelector('[data-a="obj"]');
    obj.innerHTML = (esc_.run.enemies.length ? "⚔ Defeat every enemy to unseal the 🌀 exit" : "🌀 Find the exit portal")
      + (D.findAll(esc_.d, "door").some((h) => h.obj.locked) ? " — locked doors need 🗝️ keys" : "");
    setTimeout(() => obj.classList.add("out"), 5200);
    this._mapT = 0;
  }
  hideEscape() { if (this.eWrap) { this.eWrap.remove(); this.eWrap = null; } this.closeModal(); }

  setFloor(n, total) {
    if (!this.eWrap) return;
    this.eWrap.querySelector('[data-a="floorN"]').textContent = "Floor " + n + (total > 1 ? "/" + total : "");
    this.explored = new Set(); // new floor, new fog
  }

  /** D&D-style target plate: the soft-locked enemy's name + health. */
  setTarget(e, d) {
    if (!this.eWrap) return;
    const plate = this.eWrap.querySelector('[data-a="tplate"]');
    if (!e) { if (plate.style.display !== "none") plate.style.display = "none"; this._tId = null; return; }
    plate.style.display = "";
    const K = e.K || {};
    if (this._tId !== e.id) {
      this._tId = e.id;
      this.eWrap.querySelector('[data-a="tname"]').innerHTML =
        `${K.boss ? "👑 " : ""}${esc(K.label || e.etype)}${K.boss ? " 👑" : ""}`;
    }
    // K.hp is already the per-enemy max (difficulty AND level baked in by newRun);
    // re-applying the difficulty mul made the plate read e.g. "291 / 60" on levelled foes
    const maxHp = Math.max(1, K.hp || e.hp || 1);
    const frac = Math.max(0, e.hp / maxHp);
    this.eWrap.querySelector('[data-a="thp"]').style.width = (frac * 100) + "%";
    this.eWrap.querySelector('[data-a="thptxt"]').textContent = Math.max(0, Math.round(e.hp)) + " / " + Math.round(maxHp);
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
    // % of the player's REAL max (knight 120, rogue 90, + level/blessing/gear) —
    // the bar used to treat raw hp as a percent and overflowed for tanky classes
    const maxHp = Math.max(1, p.maxHp || E.PLAYER.hp);
    q('[data-a="hp"]').style.width = Math.max(0, Math.min(100, (p.hp / maxHp) * 100)) + "%";
    q('[data-a="hptxt"]').textContent = Math.max(0, Math.round(p.hp)) + " / " + Math.round(maxHp);
    q('[data-a="mana"]').style.width = Math.max(0, (p.mana / E.PLAYER.mana) * 100) + "%";
    // level + XP toward next
    const lvl = p.level || 1, maxed = lvl >= E.LEVELING.maxLevel;
    const need = E.xpToNext(lvl);
    q('[data-a="lvl"]').textContent = "Lv " + lvl;
    q('[data-a="xp"]').style.width = (maxed ? 100 : Math.max(0, Math.min(100, ((p.xp || 0) / need) * 100))) + "%";
    q('[data-a="xptxt"]').textContent = maxed ? "MAX" : (p.xp || 0) + " / " + need + " XP";
    q('[data-a="keys"]').textContent = "🗝️ " + p.keys;
    q('[data-a="gold"]').textContent = "💰 " + p.gold;
    q('[data-a="potions"]').textContent = "🧪 " + p.potions;
    const mp = q('[data-a="manapots"]');
    if (mp) { mp.style.display = (p.manaPots || 0) ? "" : "none"; mp.textContent = "🔷 " + (p.manaPots || 0); }
    const ch = q('[data-a="charms"]');
    ch.style.display = p.charms ? "" : "none"; ch.textContent = "✨ " + p.charms;
    const ROM = ["", "I", "II", "III"];
    const rHex = (it) => it && D.RARITY[it.rarity] ? "#" + D.RARITY[it.rarity].color.toString(16).padStart(6, "0") : "";
    const gearTip = (it) => it ? it.name + (it.affixes.length ? " — " + it.affixes.map((a) => a.label).join(", ") : "") : "";
    const eq = p.equipped || {};
    const wt = q('[data-a="wt"]'); wt.style.display = p.weaponTier ? "" : "none"; wt.textContent = "⚔ " + ROM[p.weaponTier || 0];
    wt.style.color = rHex(eq.weapon) || ""; wt.title = gearTip(eq.weapon) || "Weapon tier";
    const at = q('[data-a="at"]'); at.style.display = p.armorTier ? "" : "none"; at.textContent = "🛡 " + ROM[p.armorTier || 0];
    at.style.color = rHex(eq.armor) || ""; at.title = gearTip(eq.armor) || "Armor tier";
    q('[data-a="timer"]').textContent = fmtTime(esc_.run.time);
    // remaining enemies — just the COUNT (all alive foes incl. bosses), not a
    // per-type list. The exit unlocks when this hits 0.
    const foesCount = q('[data-a="foescount"]'), foesPanel = q('[data-a="foespanel"]');
    if (foesCount) {
      let total = 0;
      for (const e2 of esc_.run.enemies) if (e2.alive) total++;
      const txt = total > 0 ? String(total) : "Clear!";
      if (foesCount._t !== txt) {
        foesCount.textContent = txt; foesCount._t = txt;
        if (foesPanel) foesPanel.classList.toggle("cleared", total === 0);
      }
    }
    // action hotbar — real slots with Digit1-N keys, cooldown overlays + counts
    const ab = q('[data-a="abilities"]');
    if (ab) {
      const slots = E.hotbar(p);
      const comboOn = (esc_.run.time - (p.comboT || 0)) < 1.4 && p.combo > 1;
      ab.innerHTML = slots.map((s, i) => {
        const onCd = (s.cd || 0) > 0.05, cdFrac = s.max ? Math.max(0, (s.cd || 0) / s.max) : 0;
        const empty = s.count === 0;
        return `<div class="df-hslot ${onCd ? "cd" : ""} ${empty ? "off" : ""}" data-slot="${i}" title="${esc(s.label)} · ${s.key} or ${i + 1}">
          <span class="hk">${i + 1}</span><span class="hic">${s.icon}</span>
          ${s.count != null ? `<span class="hct">${s.count}</span>` : ""}
          ${onCd ? `<span class="hcd" style="height:${(cdFrac * 100).toFixed(0)}%"></span><span class="hcdt">${s.cd.toFixed(1)}</span>` : ""}
        </div>`;
      }).join("") + `<span class="df-combo ${comboOn ? "on" : ""}">${comboOn ? "×" + p.combo : ""}</span>`;
    }
    // interact prompt — merchant takes priority
    const merch = p.alive && !p.escaped ? E.nearestMerchant(esc_.run, p) : null;
    const hint = !merch && p.alive && !p.escaped ? E.interactHint(esc_.run, p) : null;
    const pr = q('[data-a="prompt"]');
    if (merch) {
      const T = D.NPC_TYPES[merch.ntype] || D.NPC_TYPES.merchant;
      pr.style.display = "";
      pr.innerHTML = `<b>E</b> ${T.icon} ${T.blessing ? "Receive blessing" : T.label}`;
      pr.classList.remove("need");
    } else if (hint) {
      pr.style.display = "";
      pr.innerHTML = hint.need ? `🔒 ${esc(hint.verb)}` : `<b>E</b> ${esc(hint.verb)}`;
      pr.classList.toggle("need", !!hint.need);
    } else pr.style.display = "none";
    // minimap ~8Hz
    this._mapT -= 1;
    if (this._mapT <= 0) { this._mapT = 8; this._drawMap(esc_, p); }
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
          <button class="df-btn ${afford ? "accent" : ""}" data-buy="${id}" ${afford ? "" : "disabled"}>${maxed ? "MAX" : "💰 " + pr}</button>
        </div>`;
      }).join("");
      return `<h3>${T.icon} ${esc(T.label)}${disc < 1 ? ` <span class="dim">· ${Math.round((1 - disc) * 100)}% off</span>` : ""} <span class="dim" style="float:right">💰 ${p.gold} gold</span></h3>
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
    const rows = res.players
      .slice().sort((a, b) => (b.escaped ? 1 : 0) - (a.escaped ? 1 : 0) || a.deaths - b.deaths)
      .map((p) => `<tr><td>${p.escaped ? "🏆" : "💀"} ${esc(p.name)}</td><td>${p.deaths} deaths</td><td>💰 ${p.gold}</td></tr>`).join("");
    const t = fmtTime(res.time);
    this.modal(`<h3>ESCAPED! 🎉</h3>
      <div class="df-bigtime">${t}</div>
      <table class="df-restable">${rows}</table>
      <div class="df-lb" data-a="lb">…</div>
      <div class="df-selrow">
        <button data-a="again" class="df-btn">↻ Run it again</button>
        <button data-a="done" class="df-btn accent">${esc_.returnTo === "build" ? "🔧 Back to builder" : "🏰 Menu"}</button>
      </div>`, (m) => {
      m.querySelector('[data-a="again"]').onclick = () => { this.closeModal(); this.g.menu.replayRun(esc_); };
      m.querySelector('[data-a="done"]').onclick = () => { this.closeModal(); this.g.menu.afterRun(esc_); };
      this.g.menu.reportScore(esc_, res, m.querySelector('[data-a="lb"]'));
    }, { sticky: true });   // a stray click must not strand the player on a finished run
  }
}

// ── util ──────────────────────────────────────────────────────────────────────
function el(html) { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstChild; }
function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

let _styled = false;
function injectStyle() {
  if (_styled) return; _styled = true;
  const css = `
  .df-hud{position:absolute;inset:0;pointer-events:none;font-family:'Segoe UI',system-ui,sans-serif;color:#e8ecff;--acc:var(--df-accent,#ffb347);--acc2:var(--df-accent2,#7d5fff);z-index:40}
  .df-hud *{box-sizing:border-box}
  .df-hud button{cursor:pointer;pointer-events:auto}
  .df-btn{background:rgba(16,20,34,.85);border:1px solid rgba(150,170,255,.28);color:#e8ecff;border-radius:10px;padding:8px 14px;font-weight:700;font-size:13px;letter-spacing:.4px;transition:all .15s}
  .df-btn:hover{border-color:var(--acc);color:var(--acc)}
  .df-btn.accent{background:var(--acc);color:#0a0c14;border-color:transparent}
  .df-btn.accent:hover{filter:brightness(1.12);color:#0a0c14}
  .df-btn.danger{border-color:rgba(255,90,110,.6);color:#ff8296}
  .df-btn.ghost{background:rgba(10,12,20,.55)}
  .df-chip{background:rgba(16,20,34,.85);border:1px solid rgba(150,170,255,.22);border-radius:9px;padding:7px 12px;font-size:12px;font-weight:700;letter-spacing:.6px}
  .df-toasts{position:absolute;top:64px;left:50%;transform:translateX(-50%);display:flex;flex-direction:column;gap:8px;align-items:center;z-index:60}
  .df-toast{background:rgba(12,16,28,.92);border:1px solid rgba(150,170,255,.3);border-radius:12px;padding:9px 18px;font-size:14px;font-weight:600;animation:dfIn .25s ease;max-width:70vw;text-align:center}
  .df-toast.df-warn{border-color:rgba(255,120,90,.55)} .df-toast.df-loot{border-color:rgba(255,215,105,.55)}
  .df-toast.out{opacity:0;transform:translateY(-8px);transition:all .4s}
  @keyframes dfIn{from{opacity:0;transform:translateY(8px)}to{opacity:1}}
  /* builder */
  .df-topbar{position:absolute;top:0;left:0;right:0;display:flex;gap:8px;align-items:center;padding:10px 12px;background:linear-gradient(rgba(5,7,12,.92),rgba(5,7,12,.5) 80%,transparent);pointer-events:auto}
  .df-name{background:rgba(16,20,34,.85);border:1px solid rgba(150,170,255,.28);color:#fff;border-radius:10px;padding:8px 12px;font-weight:800;font-size:14px;width:220px;letter-spacing:.4px}
  .df-diff{background:rgba(16,20,34,.85);border:1px solid rgba(150,170,255,.28);color:#fff;border-radius:10px;padding:8px;font-weight:700;font-size:12px;pointer-events:auto}
  .df-grow{flex:1}
  .df-room{border-color:var(--acc);color:var(--acc);letter-spacing:2px}
  .df-palette{position:absolute;bottom:14px;left:0;right:0;margin:0 auto;width:fit-content;display:flex;gap:6px;background:rgba(10,13,22,.88);border:1px solid rgba(150,170,255,.25);border-radius:16px;padding:8px;pointer-events:auto;flex-wrap:wrap;justify-content:center;max-width:96vw}
  .df-tool{position:relative;display:flex;flex-direction:column;align-items:center;gap:2px;background:transparent;border:1px solid transparent;border-radius:12px;padding:7px 9px;color:#cfd6f4;min-width:58px}
  .df-tool .ico{font-size:21px} .df-tool .lbl{font-size:10px;font-weight:700;letter-spacing:.4px;opacity:.8}
  .df-tool .df-key{position:absolute;top:2px;left:5px;font-size:9px;font-weight:800;opacity:.45;color:#9fb0e8;line-height:1}
  .df-tool:hover{border-color:rgba(150,170,255,.4)}
  .df-tool.on{background:rgba(90,110,220,.25);border-color:var(--acc);color:#fff}
  .df-tool.on .df-key{opacity:.85;color:var(--acc)}
  .df-subopts{position:absolute;bottom:calc(var(--df-palh,74px) + 22px);left:0;right:0;margin:0 auto;width:fit-content;display:flex;gap:6px;pointer-events:auto;flex-wrap:wrap;justify-content:center;max-width:92vw}
  .df-sub{background:rgba(10,13,22,.88);border:1px solid rgba(150,170,255,.25);color:#cfd6f4;border-radius:10px;padding:6px 12px;font-size:12px;font-weight:700}
  .df-sub.on{border-color:var(--acc);color:var(--acc)}
  .df-sub .swatch{display:inline-block;width:22px;height:14px;border-radius:4px}
  .df-subnote{background:rgba(10,13,22,.8);border-radius:10px;padding:6px 12px;font-size:12px;opacity:.85}
  .df-subsep{opacity:.35;align-self:center;padding:0 2px;font-weight:800}
  .df-flexbreak{flex-basis:100%;height:0}
  .df-subopts.thumbs{background:rgba(10,13,22,.9);border:1px solid rgba(150,170,255,.25);border-radius:14px;padding:8px;max-height:52vh;max-width:min(720px,94vw);overflow-y:auto;align-items:flex-start}
  .df-thumb{position:relative;display:flex;flex-direction:column;align-items:center;gap:1px;background:rgba(20,24,38,.55);border:1.5px solid transparent;border-radius:10px;padding:4px 3px;color:#cfd6f4;width:72px}
  .df-thumb:hover{border-color:rgba(150,170,255,.45);background:rgba(40,48,74,.55)}
  .df-thumb.on{border-color:var(--acc);background:rgba(90,110,220,.24)}
  .df-thumbimg{width:60px;height:60px;object-fit:contain;border-radius:7px;background:radial-gradient(circle at 50% 34%,rgba(96,116,196,.28),rgba(10,13,22,.05))}
  .df-thumbemoji{display:flex;align-items:center;justify-content:center;font-size:34px}
  .df-fullrow{flex-basis:100%;text-align:center;margin-top:2px}
  .df-thumbph{display:flex;align-items:center;justify-content:center;font-size:22px;opacity:.5}
  .df-thumblbl{font-size:9.5px;font-weight:700;line-height:1.12;text-align:center;max-width:68px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  .df-thumbstat{font-size:8.5px;opacity:.82;font-weight:700;letter-spacing:.2px} .df-thumbstat b{color:#ff8a9a;font-weight:800}
  .df-texsw{width:60px}
  .df-texsw .df-thumbimg{width:52px;height:52px;object-fit:cover;background:none;image-rendering:auto;box-shadow:inset 0 0 0 1px rgba(0,0,0,.35)}
  .df-floors{position:absolute;right:14px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:6px;pointer-events:auto}
  .df-floor{width:44px;height:40px;background:rgba(10,13,22,.88);border:1px solid rgba(150,170,255,.3);border-radius:10px;color:#cfd6f4;font-weight:800;font-size:15px}
  .df-floor.on{border-color:var(--acc);color:var(--acc)} .df-floor.add{opacity:.7}
  .df-hint{position:absolute;bottom:2px;left:10px;font-size:11px;opacity:.5}
  .df-validchip{position:absolute;top:60px;left:12px;pointer-events:auto;cursor:pointer;border-radius:10px;padding:7px 12px;font-size:12px;font-weight:800;border:1px solid}
  .df-validchip.good{background:rgba(20,60,40,.75);border-color:rgba(90,255,160,.5);color:#7dffb0}
  .df-validchip.bad{background:rgba(70,25,25,.8);border-color:rgba(255,110,110,.5);color:#ffa0a0}
  .df-selpanel{position:absolute;bottom:calc(var(--df-palh,74px) + 30px);left:50%;transform:translateX(-50%);width:min(340px,92vw);background:rgba(10,13,22,.96);border:1px solid var(--acc);border-radius:14px;padding:13px 15px;pointer-events:auto;display:flex;flex-direction:column;gap:9px;box-shadow:0 0 22px rgba(90,110,220,.28),0 6px 20px rgba(0,0,0,.5)}
  .df-selpanel::after{content:"";position:absolute;bottom:-8px;left:50%;transform:translateX(-50%);border:8px solid transparent;border-top-color:var(--acc);border-bottom:0}
  .df-selhead{font-weight:800;font-size:15px} .dim{opacity:.55;font-weight:600;font-size:12px}
  .df-selrow{display:flex;gap:8px} .df-selrow .df-btn{flex:1}
  .df-selnote{font-size:11.5px;opacity:.75;line-height:1.45}
  .df-statgrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px}
  .df-stat{display:flex;flex-direction:column;gap:2px;font-size:10px;font-weight:700;opacity:.85}
  .df-stat>span{letter-spacing:.4px}
  .df-stat.ov{opacity:1} .df-stat.ov>span{color:var(--acc)}
  .df-stat input{width:100%;background:rgba(20,24,38,.85);border:1px solid rgba(150,170,255,.3);border-radius:7px;color:#fff;padding:4px 5px;font-size:12.5px;font-weight:700}
  .df-stat.ov input{border-color:var(--acc);background:rgba(90,110,220,.18)}
  .df-stat small{opacity:.5;font-size:8.5px;font-weight:600}
  .df-btn.tiny{font-size:11px;padding:5px 8px}
  .df-shopcfg{display:grid;grid-template-columns:1fr 1fr;gap:6px}
  .df-shoptog{background:rgba(16,20,34,.85);border:1px solid rgba(150,170,255,.25);color:#cfd6f4;border-radius:9px;padding:6px 8px;font-size:12px;font-weight:700;cursor:pointer}
  .df-shoptog.on{border-color:var(--acc);color:var(--acc);background:rgba(90,110,220,.2)}
  /* modal */
  .df-modalback{position:absolute;inset:0;background:rgba(3,5,10,.6);display:flex;align-items:center;justify-content:center;pointer-events:auto;z-index:70}
  .df-modal{position:relative;background:linear-gradient(180deg,rgba(20,22,38,.97),rgba(10,12,22,.97));border:1px solid rgba(150,170,255,.35);border-radius:18px;padding:22px 26px;min-width:min(330px,92vw);max-width:min(560px,94vw);max-height:86vh;max-height:86dvh;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;box-shadow:0 24px 60px rgba(0,0,0,.55),inset 0 1px 0 rgba(255,255,255,.06);animation:dfPop .16s ease-out}
  @keyframes dfPop{from{transform:scale(.96);opacity:0}to{transform:none;opacity:1}}
  .df-mclose{position:sticky;float:right;top:-8px;margin:-10px -12px 0 8px;width:34px;height:34px;border-radius:50%;border:1px solid rgba(150,170,255,.3);background:rgba(20,24,40,.9);color:#cfd6f4;font-size:15px;line-height:1;z-index:2}
  .df-mclose:hover,.df-mclose:focus-visible{border-color:var(--acc);color:#fff;outline:none}
  .df-vwarn{color:#ffd27a;font-weight:600;margin:6px 0}
  .df-modal::-webkit-scrollbar{width:8px}.df-modal::-webkit-scrollbar-thumb{background:rgba(150,170,255,.28);border-radius:8px}.df-modal::-webkit-scrollbar-track{background:transparent}
  .df-modal h3{margin:0 0 14px;font-size:19px;letter-spacing:.5px}
  .df-vgood{color:#7dffb0;font-weight:700;line-height:1.6;margin-bottom:12px}
  .df-vbad{color:#ffa0a0;font-weight:600;margin:6px 0}
  .df-bigtime{font-size:44px;font-weight:900;color:var(--acc);text-align:center;margin:6px 0 14px;text-shadow:0 0 24px var(--acc)}
  .df-restable{width:100%;border-collapse:collapse;margin-bottom:12px}
  .df-restable td{padding:6px 8px;border-bottom:1px solid rgba(150,170,255,.12);font-size:14px}
  .df-lb{font-size:13px;opacity:.9;margin-bottom:14px;line-height:1.7}
  .df-lb b{color:var(--acc)}
  /* escape hud */
  .df-vitals{position:absolute;left:16px;bottom:16px;display:flex;flex-direction:column;gap:7px;width:270px}
  .df-bar{position:relative;height:22px;background:rgba(8,10,18,.8);border:1px solid rgba(150,170,255,.3);border-radius:11px;overflow:hidden}
  .df-bar.mana{height:10px;border-radius:6px}
  .df-bar.xp{height:8px;border-radius:5px}
  .df-bar .fill{position:absolute;inset:0;width:100%;transition:width .18s}
  .df-bar.hp .fill{background:linear-gradient(90deg,#ff4455,#ff7a55)}
  .df-bar.mana .fill{background:linear-gradient(90deg,#3d7bff,#37e0ff)}
  .df-bar.xp .fill{background:linear-gradient(90deg,#c79a2e,#ffe27a)}
  .df-lvlrow{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:1px}
  .df-lvl{font-size:13px;font-weight:800;color:#ffe27a;text-shadow:0 1px 3px #000;letter-spacing:.3px}
  .df-xptxt{font-size:10px;font-weight:700;color:#d8dcea;opacity:.85;text-shadow:0 1px 2px #000}
  .df-bar span{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:12px;font-weight:800;text-shadow:0 1px 3px #000}
  .df-inv{display:flex;gap:7px}
  .df-slot{background:rgba(8,10,18,.8);border:1px solid rgba(150,170,255,.25);border-radius:9px;padding:5px 10px;font-size:13px;font-weight:800}
  .df-topright{position:absolute;top:12px;right:12px;display:flex;gap:8px;align-items:center}
  .df-topcenter{position:absolute;top:12px;left:50%;transform:translateX(-50%);pointer-events:none}
  .df-timer{font-variant-numeric:tabular-nums;font-size:15px;padding:8px 16px;background:rgba(10,13,22,.9);border-color:rgba(150,170,255,.3)}
  /* compact enemies-remaining badge — top-left */
  .df-foespanel{position:absolute;top:12px;left:12px;display:flex;align-items:center;gap:8px;padding:7px 12px;background:rgba(10,13,22,.86);border:1px solid rgba(255,110,90,.32);border-radius:12px;box-shadow:0 6px 18px rgba(0,0,0,.4);font-size:13px;font-weight:800;color:#ffd0c4}
  .df-foesicon{font-size:15px;line-height:1}
  .df-foeslabel{letter-spacing:.3px}
  .df-foescount{min-width:22px;text-align:center;padding:2px 9px;border-radius:8px;background:rgba(255,110,90,.22);color:#ffd0c4;font-variant-numeric:tabular-nums}
  .df-foespanel.cleared{border-color:rgba(125,255,176,.5);color:#7dffb0}
  .df-foespanel.cleared .df-foescount{background:rgba(125,255,176,.2);color:#7dffb0}
  /* framed minimap */
  .df-mapframe{position:absolute;top:56px;right:12px;padding:5px;background:linear-gradient(160deg,rgba(30,38,64,.92),rgba(12,15,26,.92));border:1px solid rgba(150,170,255,.42);border-radius:14px;box-shadow:0 6px 20px rgba(0,0,0,.5),inset 0 0 0 1px rgba(255,255,255,.05)}
  .df-minimap{display:block;border-radius:9px;background:rgba(6,8,14,.6)}
  .df-prompt{position:absolute;left:50%;top:58%;transform:translateX(-50%);background:rgba(10,13,22,.92);border:1px solid var(--acc);border-radius:12px;padding:9px 18px;font-size:15px;font-weight:700}
  .df-prompt b{color:var(--acc);border:1px solid var(--acc);border-radius:6px;padding:1px 7px;margin-right:6px}
  .df-prompt.need{border-color:#ff5566;color:#ffb0b8}
  .df-abilities{position:absolute;bottom:14px;left:50%;transform:translateX(-50%);display:flex;gap:7px;align-items:flex-end}
  .df-hslot{pointer-events:auto;cursor:pointer;touch-action:none;position:relative;width:52px;height:52px;background:rgba(8,10,18,.85);border:1.5px solid rgba(150,170,255,.32);border-radius:11px;display:flex;align-items:center;justify-content:center;overflow:hidden}
  .df-hslot .hic{font-size:24px;line-height:1}
  .df-hslot .hk{position:absolute;top:2px;left:5px;font-size:10px;font-weight:800;color:#9fb0e8;opacity:.85;z-index:3}
  .df-hslot .hct{position:absolute;bottom:2px;right:5px;font-size:13px;font-weight:900;color:#fff;text-shadow:0 1px 2px #000;z-index:3}
  .df-hslot .hcd{position:absolute;left:0;bottom:0;width:100%;background:rgba(20,26,44,.78);z-index:2}
  .df-hslot .hcdt{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:13px;font-weight:900;color:#cfd6f4;z-index:3}
  .df-hslot.cd .hic{opacity:.4}
  .df-hslot.off{opacity:.4;filter:grayscale(.7)}
  .df-combo{font-size:16px;font-weight:900;letter-spacing:1px;color:#ffcf5a;text-shadow:0 0 8px rgba(255,180,70,.6);min-width:34px;opacity:0;transition:opacity .1s;align-self:center}
  .df-combo.on{opacity:1}
  .df-crosshair{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);font-size:22px;opacity:.65;text-shadow:0 0 4px #000}
  .df-vignette{position:absolute;inset:0;pointer-events:none;opacity:0}
  .df-vignette.hurt{animation:dfHurt .5s ease}
  @keyframes dfHurt{0%{opacity:.9}100%{opacity:0}}
  .df-vignette{box-shadow:inset 0 0 140px 40px rgba(255,30,40,.55)}
  .df-objective{position:absolute;top:14%;left:50%;transform:translateX(-50%);font-size:17px;font-weight:800;letter-spacing:.4px;background:rgba(10,13,22,.85);border:1px solid rgba(150,170,255,.3);border-radius:12px;padding:10px 20px;transition:opacity .8s}
  .df-objective.out{opacity:0}
  .df-targetplate{position:absolute;top:14px;left:50%;transform:translateX(-50%);width:300px;background:rgba(10,13,22,.88);border:1px solid rgba(255,90,110,.5);border-radius:12px;padding:8px 12px}
  .df-tname{font-size:14px;font-weight:800;letter-spacing:.6px;text-align:center;margin-bottom:5px;color:#ffb8c0}
  .df-bar.thp{height:14px;border-radius:7px;border-color:rgba(255,90,110,.4)}
  .df-bar.thp .fill{background:linear-gradient(90deg,#c22,#f55)}
  .df-bar.thp span{font-size:10.5px}
  .df-slot.tier{border-color:rgba(255,215,105,.5);color:#ffe9b0}
  .df-setrow{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:10px 0;font-size:14px;font-weight:600}
  .df-setrow input[type=range]{flex:1;max-width:200px;accent-color:var(--acc)}
  .df-setrow .df-toggle{width:46px;height:24px;border-radius:12px;background:rgba(90,100,140,.4);border:1px solid rgba(150,170,255,.3);position:relative;cursor:pointer;pointer-events:auto}
  .df-setrow .df-toggle.on{background:var(--acc)}
  .df-setrow .df-toggle::after{content:"";position:absolute;top:2px;left:2px;width:18px;height:18px;border-radius:50%;background:#fff;transition:left .15s}
  .df-setrow .df-toggle.on::after{left:24px}
  .df-setrow .df-toggle{flex:none}
  .df-setrow .df-toggle:focus-visible,.df-setrow input:focus-visible,.df-setrow select:focus-visible,.df-modal button:focus-visible{outline:2px solid var(--acc);outline-offset:3px}
  .df-sethead{margin:14px 0 2px;font-size:10.5px;letter-spacing:.14em;text-transform:uppercase;color:#8f9ac4;font-weight:800;border-bottom:1px solid rgba(150,170,255,.14);padding-bottom:4px}
  .df-fps{position:absolute;bottom:8px;right:10px;font:700 13px monospace;color:#7dffb0;background:rgba(8,10,16,.7);padding:4px 9px;border-radius:8px;z-index:50;pointer-events:none}
  .df-dbg{position:absolute;top:10px;left:10px;font:600 12px/1.55 ui-monospace,Consolas,monospace;color:#8effc0;background:rgba(6,10,18,.82);border:1px solid rgba(120,220,180,.32);border-radius:8px;padding:7px 11px;z-index:60;pointer-events:none;white-space:pre;text-align:left}
  .df-shop{display:flex;flex-direction:column;gap:8px;margin:6px 0 14px;max-height:52vh;overflow:auto}
  .df-shoprow{display:flex;align-items:center;gap:12px;background:rgba(16,20,34,.7);border:1px solid rgba(150,170,255,.18);border-radius:12px;padding:9px 12px}
  .df-shopicon{font-size:26px;flex:0 0 auto}
  .df-shopinfo{display:flex;flex-direction:column;gap:1px;flex:1;text-align:left}
  .df-shopinfo b{font-size:14px}
  .df-shopdesc{font-size:11.5px;opacity:.7}
  .df-shoprow .df-btn{min-width:78px;font-weight:800}
  /* phone pad up (game.syncTouch sets html.df-pad): the shared stick owns the
     bottom-left and its buttons the bottom-right, so vitals go top-left and the
     hotbar sits between them (landscape) or above them (portrait) */
  html.df-pad .df-vitals{bottom:auto;top:58px;left:10px;width:min(210px,46vw);gap:4px}
  html.df-pad .df-abilities{gap:5px}
  html.df-pad .df-hslot{width:44px;height:44px}
  html.df-pad .df-hslot .hic{font-size:20px}
  html.df-pad .df-combo{min-width:0}
  @media (orientation:portrait){ html.df-pad .df-abilities{bottom:206px} }
  @media (orientation:landscape){ html.df-pad .df-abilities{bottom:10px} }
  /* narrow (phone portrait): the centred timer collided with the Floor chip + buttons — tuck it under the minimap */
  /* builder with the pad: mouse/keyboard hint line is meaningless on a phone; the
     tool palette steps clear of the stick (left) and ROT/DEL (right) corners */
  html.df-pad .df-hint{display:none}
  html.df-pad .df-subopts, html.df-pad .df-subopts.thumbs{max-width:calc(100vw - 136px)}   /* clear of the floor stack */
  @media (orientation:landscape){ html.df-pad .df-palette{max-width:calc(100vw - 330px)} }
  @media (orientation:portrait){ html.df-pad .df-palette{bottom:156px}
    html.df-pad .df-subopts{bottom:calc(var(--df-palh,74px) + 178px)} html.df-pad .df-subopts.thumbs{max-height:38vh}
    html.df-pad .df-selpanel{bottom:calc(var(--df-palh,74px) + 186px)} }
  /* builder top bar is ~940px of controls: below that, Validate / Save / Share / Test
     were cut off with no way to reach them — make the bar swipe-scroll instead */
  @media (max-width:980px){ .df-topbar{overflow-x:auto;overflow-y:hidden;scrollbar-width:none;touch-action:pan-x;overscroll-behavior-x:contain}
    .df-topbar::-webkit-scrollbar{display:none} .df-topbar>*{flex-shrink:0} }
  @media (max-height:430px){ html.df-pad .df-minimap{width:92px;height:92px}
    /* short landscape phone: the texture/object picker took ~60% of the screen */
    .df-subopts.thumbs{max-height:34vh;padding:6px}
    .df-texsw{width:50px} .df-texsw .df-thumbimg{width:40px;height:40px} }
  @media (max-width:600px){ .df-topcenter{top:194px;left:auto;right:12px;transform:none} }
  @media (max-width:820px){ .df-tool .lbl{display:none} .df-tool{min-width:44px} .df-name{width:130px} .df-minimap{width:120px;height:120px} .df-foeslabel{display:none} }
  `;
  const st = document.createElement("style");
  st.textContent = css;
  document.head.appendChild(st);
}
