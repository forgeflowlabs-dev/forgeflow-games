/**
 * Crater Kings — LIVE mode browser controller (`runtime/live/live_controller.js`).
 *
 * Owns one LiveSim match in the page: builds the roster, runs the fixed 60 Hz sim from the render loop (with
 * interpolation for smooth drawing), turns keyboard / mouse / touch into the per-tick input the sim takes, plays
 * the shared 3D effects and sounds, and settles gold, XP and achievements at the end exactly like a solo match.
 * The turn / volley game in main.js is untouched; main.js only routes to this object while sessionKind === "live".
 */
import { LiveSim, LIVE_DT, LIVE_MODES, LIVE_HULL_MULT, LIVE_COOLDOWNS, solveLiveShot } from "../sim/live_sim.js";
import { LiveBot, liveOpponentKit } from "../sim/live_bots.js";
import { TerrainField } from "../sim/terrain.js";
import { getArena } from "../data/arenas.js";
import { getWeapon, WEAPON_ORDER } from "../data/weapons.js";
import { randomHandles, handleRng } from "../ffg_handles.js";
import { mulberry32, hashSeed, clamp, lerp } from "../sim/prng.js";
import { shortestAngleRad } from "../sim/match_sim.js";
import * as ACH from "../sim/ach_rules.js";
import { LiveHud, LIVE_HINT_KEY } from "./live_hud.js";

const OPP = Object.freeze({
  easy: { hp: 92, tier: 1, chassis: "bastion", level: [3, 9] },
  normal: { hp: 108, tier: 2, chassis: "specter", level: [8, 18] },
  hard: { hp: 130, tier: 3, chassis: "colossus", level: [16, 30] },
});

/**
 * Deterministic roster for a Live match (also used by the matchmaking screen, so the callsigns it shows are the
 * tanks you then fight). Seat 0 = the player; in 2v2 seat 2 is the squadmate, seats 1 and 3 the opponents.
 */
export function buildLiveRoster({ seed, modeId = "live_duel", difficulty = "normal", playerName = "Commander", playerMods = {}, allowedWeapons = null }) {
  const lm = LIVE_MODES[modeId] || LIVE_MODES.live_duel;
  const n = lm.seats;
  const names = randomHandles(n - 1, { rng: handleRng(seed), avoid: [playerName], guest: 0.08 });
  const lvRng = mulberry32(hashSeed(seed >>> 0, 0x1e7e1));
  const opp = OPP[difficulty] || OPP.normal;
  const seats = [{ seat: 0, name: playerName, kind: "human", team: 0, ...playerMods, hp: playerMods.maxHp, allowedWeapons }];
  const display = [];
  for (let i = 1; i < n; i++) {
    const ally = i % 2 === 0;
    const spec = ally ? OPP.normal : opp;
    const chassis = ally ? "bastion" : spec.chassis;
    const level = Math.round(spec.level[0] + (spec.level[1] - spec.level[0]) * lvRng());
    seats.push({ seat: i, name: names[i - 1] || `Tank${i}`, kind: "bot", difficulty: ally ? "normal" : difficulty, allowedWeapons: liveOpponentKit(ally ? "normal" : difficulty), team: i % 2, chassis, hp: spec.hp, maxHp: spec.hp, armorTier: spec.tier, cannonTier: spec.tier });
    display.push({ seat: i, name: names[i - 1] || `Tank${i}`, level, chassis, ally });
  }
  return { seats, opponents: display.filter((d) => !d.ally), allies: display.filter((d) => d.ally) };
}

export class LiveController {
  constructor(app) {
    this.app = app;
    this.sim = null;
    this.bots = [];
    this.hud = new LiveHud(this);
    this.mySeat = 0;
    this.keys = new Set();
    this.selected = "standard";
    this.pitchDeg = 32;
    this.aim = null;
    this._cursor = null; // last pointer position over the battlefield (desktop) or last aim drag (touch)
    this._aimTouchId = null;
    this._mouseFire = false;
    this._fireQueue = null;
    this._acc = 0;
    this._prev = new Map();
    this._hintOpen = false;
    this._ended = false;
    this._achBuf = [];
    this._achLaunches = [];
    this._achAt = 0;
    this._terrainDirty = false;
    this._dustAt = new Map();
    this._bound = false;
  }

  get active() {
    return this.app.sessionKind === "live" && !!this.sim;
  }

  /** Start a match (the matchmaking wait, if any, already ran). */
  async start({ playerName = "Commander", difficulty = "normal", arenaId = "redrock_rift", modeId = "live_duel", seed = null } = {}) {
    const app = this.app;
    this._bindInputs();
    app.audio.unlock();
    app.audio.setSceneMood("action");
    app.worldView.setMenuShowcase(false);
    app.worldView.cycleCameraPreset("chase");
    const epoch = ++app.matchEpoch;
    this.epoch = epoch;
    const matchSeed = seed != null ? seed >>> 0 : (Math.random() * 0xffffffff) >>> 0;
    this.seed = matchSeed;
    this.modeId = LIVE_MODES[modeId] ? modeId : "live_duel";
    this.difficulty = difficulty;
    this.arenaId = arenaId;
    this.playerName = playerName;

    app.sessionKind = "live";
    app.activeCampaignOp = null;
    app.activeContract = null;
    app.sim = null;
    app.paused = false;
    app.playingVolley = false;
    app.replayActive = false;
    app.ui.clearFeed();
    app.ui.clearTags();
    app.matchStartWallMs = performance.now();

    const allowed = WEAPON_ORDER.filter((w) => app.profile.isWeaponUnlocked(w));
    const roster = buildLiveRoster({ seed: matchSeed, modeId: this.modeId, difficulty, playerName, playerMods: app.profile.getPlayerTankMods(), allowedWeapons: allowed });
    this.sim = new LiveSim({ seed: matchSeed, modeId: this.modeId, arenaId, seats: roster.seats });
    this.bots = roster.seats.filter((s) => s.kind === "bot").map((s) => new LiveBot(s.seat, s.difficulty, matchSeed));
    this.mySeat = 0;
    app.mySeat = 0;
    this.selected = allowed.includes(this.selected) ? this.selected : "standard";
    this.pitchDeg = 32;
    this._acc = 0;
    this._prev.clear();
    this._ended = false;
    this._settled = false;
    this._achBuf = [];
    this._achLaunches = [];
    this._achAt = 0;
    this._mouseFire = false;
    this._fireQueue = null;
    this.keys.clear();
    this.aim = null;
    this._seenProj = new Set();
    this._dotAcc = new Map();

    const me = this.sim.tanks[0];
    const foe = this.sim.tanks.find((t) => this.sim.isOpponent(me, t));
    const bearing = foe ? (Math.atan2(foe.z - me.z, foe.x - me.x) * 180) / Math.PI : me.aimYawDeg;
    me.aimYawDeg = bearing;
    app.worldView.setFocusSeat(0, bearing);
    // A narrow (portrait) screen needs the camera further back to keep the opponent in the frame.
    app.worldView.camZoomScale = this._defaultZoom();
    app.worldView.camOrbitPitch = 0.3;
    app.worldView.camUserPan?.set?.(0, 0, 0);

    this.visualTerrain = new TerrainField(arenaId, matchSeed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    app.visualTerrain = this.visualTerrain;
    await app.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks.map((t) => this.sim.publicTank(t)));
    if (epoch !== app.matchEpoch) return;
    app.worldView.syncStructures(this.sim.core.structures);
    app.worldView.setStormPressure?.(null);

    this.hud.mount();
    app.ui.pushFeed(`${LIVE_MODES[this.modeId].label} on ${getArena(arenaId).name}. Last tank standing wins.`, "#f2c46b");
    let seen = false;
    try {
      seen = localStorage.getItem(LIVE_HINT_KEY) === "1";
    } catch (e) {}
    if (!seen && !this._skipHint()) {
      this._hintOpen = true;
      this.hud.showHint(() => {
        this._hintOpen = false;
      });
    }
  }

  _defaultZoom() {
    const w = window.innerWidth || 1;
    const h = window.innerHeight || 1;
    return h > w * 1.2 ? 1.85 : 1.35;
  }

  _skipHint() {
    try {
      return new URLSearchParams(window.location.search).get("nowait") === "1";
    } catch (e) {
      return false;
    }
  }

  stop() {
    this.sim = null;
    this.bots = [];
    this._hintOpen = false;
    this.keys.clear();
    this._mouseFire = false;
    this.hud.releaseTouch();
    this.app.worldView.clearProjectiles?.();
  }

  // ── input ────────────────────────────────────────────────────────────────────

  _bindInputs() {
    if (this._bound) return;
    this._bound = true;
    const app = this.app;
    const canvas = app.worldView.renderer.domElement;
    const playing = () => this.active && app.ui.screen === "live" && !app.paused && !this._hintOpen;
    window.addEventListener("keydown", (e) => {
      if (!this.active) return;
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (app.ui.screen !== "live") return;
      if (e.key === "Escape") {
        e.preventDefault();
        if (!this._hintOpen) app.pause();
        return;
      }
      if (!playing()) return;
      this.keys.add(e.code);
      const n = Number(e.key);
      if (n >= 1 && n <= 5) {
        this.selectWeapon(WEAPON_ORDER[n - 1]);
        e.preventDefault();
      } else if (e.code === "Space") {
        e.preventDefault();
        if (!e.repeat) this.requestFire(this.selected);
      } else if (e.code === "KeyR" && !e.repeat) {
        this.pitchDeg = clamp(this.pitchDeg + 5, 12, 68);
      } else if (e.code === "KeyF" && !e.repeat) {
        this.pitchDeg = clamp(this.pitchDeg - 5, 12, 68);
      } else if (e.code === "KeyC") {
        app.worldView.resetCameraOffset?.(null);
        app.worldView.camZoomScale = this._defaultZoom();
      } else if (e.code === "Tab") {
        e.preventDefault();
      }
    });
    window.addEventListener("keyup", (e) => this.keys.delete(e.code));
    window.addEventListener("blur", () => {
      this.keys.clear();
      this._mouseFire = false;
      this.hud.releaseTouch();
    });
    window.addEventListener("pointermove", (e) => {
      if (!this.active || e.pointerType === "touch") return;
      this._cursor = { x: e.clientX, y: e.clientY };
    });
    canvas.addEventListener("pointerdown", (e) => {
      if (!playing()) return;
      if (e.pointerType === "touch" || e.pointerType === "pen") {
        // Touch: a finger on the battlefield aims (no firing; FIRE / shell buttons fire).
        if (this._aimTouchId == null) {
          this._aimTouchId = e.pointerId;
          this._cursor = { x: e.clientX, y: e.clientY };
        }
        return;
      }
      if (e.button !== 0) return;
      this._cursor = { x: e.clientX, y: e.clientY };
      this._mouseFire = true;
      this.requestFire(this.selected);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (e.pointerId === this._aimTouchId) this._cursor = { x: e.clientX, y: e.clientY };
    });
    const up = (e) => {
      if (e.pointerId === this._aimTouchId) this._aimTouchId = null;
      if (e.button === 0) this._mouseFire = false;
    };
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  }

  selectWeapon(id) {
    if (!this.sim || !WEAPON_ORDER.includes(id)) return;
    if (!this.sim.allowedWeapons[this.mySeat].includes(id)) {
      this.app.ui.pushFeed(`${getWeapon(id).name} is locked. Unlock it in the Garage.`, "#fb923c");
      return;
    }
    if (this.selected !== id) this.app.audio.playUiClick?.();
    this.selected = id;
  }

  requestFire(id) {
    this._fireQueue = id || this.selected;
  }

  toggleArc() {
    this.pitchDeg = this.pitchDeg >= 45 ? 32 : 55;
    this.app.audio.playUiClick?.();
  }

  _moveVector() {
    let f = 0;
    let r = 0;
    const k = this.keys;
    if (k.has("KeyW") || k.has("ArrowUp")) f += 1;
    if (k.has("KeyS") || k.has("ArrowDown")) f -= 1;
    if (k.has("KeyD") || k.has("ArrowRight")) r += 1;
    if (k.has("KeyA") || k.has("ArrowLeft")) r -= 1;
    const st = this.hud.stick;
    if (st && (st.x || st.y)) {
      r += st.x;
      f -= st.y;
    }
    if (!f && !r) return { mx: 0, mz: 0 };
    const b = this.app.worldView.getCameraPlanarBasis();
    let mx = b.fwdX * f + b.rightX * r;
    let mz = b.fwdZ * f + b.rightZ * r;
    const m = Math.hypot(mx, mz);
    const mag = Math.min(1, Math.hypot(f, r));
    if (m > 1e-6) {
      mx = (mx / m) * mag;
      mz = (mz / m) * mag;
    }
    return { mx, mz };
  }

  /** Aim point under the cursor / last touch (or the nearest enemy before the player has aimed). */
  _updateAim() {
    const sim = this.sim;
    const me = sim.tanks[this.mySeat];
    if (!me || !me.alive) {
      this.aim = null;
      return;
    }
    const wv = this.app.worldView;
    let pt = null;
    if (this._cursor) {
      const enemies = sim.tanks.filter((t) => t.alive && sim.isOpponent(me, t));
      const hit = wv.sampleCursorAimTarget(this._cursor.x, this._cursor.y, me.x, me.y, me.z, enemies);
      pt = hit && hit.hitSurface ? { x: hit.x, y: hit.y, z: hit.z } : wv.screenToTerrainPoint(this._cursor.x, this._cursor.y);
    } else {
      const foe = sim.tanks
        .filter((t) => t.alive && sim.isOpponent(me, t))
        .sort((a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z))[0];
      if (foe) pt = { x: foe.x, y: foe.y + 1, z: foe.z };
    }
    if (!pt) {
      this.aim = null;
      return;
    }
    const dist = Math.hypot(pt.x - me.x, pt.z - me.z);
    let sol;
    if (dist < 4) {
      sol = { yawDeg: me.aimYawDeg, pitchDeg: this.pitchDeg, powerPct: 20, reachable: false };
    } else {
      // Aim assist solves gravity (not wind) so the shell lands on the point under the cursor in calm air.
      sol = solveLiveShot(me, pt, this.selected, this.pitchDeg, null, 0);
    }
    this.aim = { ...pt, dist, yawDeg: sol.yawDeg, pitchDeg: sol.pitchDeg, powerPct: sol.powerPct, reachable: sol.reachable, screen: wv.worldToScreen(pt.x, pt.y + 0.4, pt.z) };
  }

  _playerInput() {
    const mv = this._moveVector();
    const inp = { mx: mv.mx, mz: mv.mz };
    if (this.aim) {
      inp.yaw = this.aim.yawDeg;
      inp.pitch = this.aim.pitchDeg;
      inp.power = this.aim.powerPct;
    }
    let fire = this._fireQueue;
    if (!fire && (this._mouseFire || this.hud.fireHeld || this.keys.has("Space"))) fire = this.selected;
    const me = this.sim.tanks[this.mySeat];
    if (fire && me && this.sim.canFire(me, fire)) {
      inp.fire = fire;
      this._fireQueue = null;
    } else if (fire && this._fireQueue && me && me.alive && this.sim.phase === "live") {
      // A tap on a reloading shell: say how long is left (once), keep nothing queued.
      const left = me.liveCd[fire] || 0;
      if (left > 0.25) this._notice(`${getWeapon(fire).name} reloading: ${left.toFixed(1)} s`);
      this._fireQueue = null;
    }
    return inp;
  }

  _notice(text) {
    const now = performance.now();
    if (this._lastNoticeAt && now - this._lastNoticeAt < 900) return;
    this._lastNoticeAt = now;
    this.app.ui.pushFeed(text, "#fbbf24");
  }

  // ── per frame ────────────────────────────────────────────────────────────────

  update(dt) {
    const app = this.app;
    const sim = this.sim;
    const wv = app.worldView;
    if (!sim) {
      wv.renderFrame(dt, null);
      return;
    }
    this._updateAim();

    const running = !app.paused && !this._hintOpen && app.ui.screen === "live";
    if (running && sim.phase !== "ended") {
      this._acc += Math.min(0.1, dt);
      let steps = 0;
      while (this._acc >= LIVE_DT && steps < 6) {
        this._acc -= LIVE_DT;
        steps++;
        for (const t of sim.tanks) this._prev.set(t.seat, { x: t.x, y: t.y, z: t.z, yaw: t.hullYaw });
        const inputs = { [this.mySeat]: this._playerInput() };
        for (const b of this.bots) inputs[b.seat] = b.think(sim);
        const events = sim.step(inputs);
        this._handleEvents(events);
        if (sim.phase === "ended") break;
      }
    }
    if (this._terrainDirty) {
      this._terrainDirty = false;
      this.visualTerrain.heights.set(sim.terrain.heights);
      if (this.visualTerrain.scorch && sim.terrain.scorch) this.visualTerrain.scorch.set(sim.terrain.scorch);
      wv.updateTerrainGeometry(this.visualTerrain);
    }

    // Interpolated tanks for drawing (sim runs at 60 Hz, the screen at whatever the display does).
    const alpha = clamp(this._acc / LIVE_DT, 0, 1);
    const tanks = sim.tanks.map((t) => {
      const pub = sim.publicTank(t);
      const p = this._prev.get(t.seat);
      if (p && running && t.alive) {
        pub.x = lerp(p.x, t.x, alpha);
        pub.z = lerp(p.z, t.z, alpha);
        pub.hullYaw = p.yaw + shortestAngleRad(p.yaw, t.hullYaw) * alpha;
      }
      if (t.seat === this.mySeat && this.aim && t.alive) {
        pub.aimYawDeg = this.aim.yawDeg;
        pub.aimPitchDeg = this.aim.pitchDeg;
      }
      return pub;
    });
    wv.syncTanksFromState(tanks);
    const now = performance.now();
    for (const t of sim.tanks) {
      const rig = wv.tankRigs.get(t.seat);
      if (rig && t.alive && t.speed > 0.2) rig.spinWheels(t.speed * dt);
      if (t.alive && t.speed > 4 && now - (this._dustAt.get(t.seat) || 0) > 140) {
        this._dustAt.set(t.seat, now);
        wv.spawnDriveDust?.(t.x, t.y, t.z);
      }
    }

    // Shells
    const live = new Set();
    for (const p of sim.projectiles) {
      live.add(p.id);
      const owner = sim.tanks[p.ownerSeat];
      wv.updateProjectileView(p, p.x, p.y, p.z, p.vx, p.vy, p.vz, owner, p.ownerSeat === this.mySeat);
    }
    for (const id of this._seenProj) if (!live.has(id)) wv.removeProjectileView(id);
    this._seenProj = live;

    // Camera: keep the fight in view (eases toward the nearest enemy unless the player orbits by hand).
    const me = sim.tanks[this.mySeat];
    const focus = me && me.alive ? me : sim.tanks.find((t) => t.alive && !sim.isOpponent(me, t)) || me;
    if (focus && wv.focusSeat !== focus.seat) wv.setFocusSeat(focus.seat);
    let orbit = 0;
    if (running && this.keys.has("KeyQ")) orbit -= 1.65 * dt;
    if (running && this.keys.has("KeyE")) orbit += 1.65 * dt;
    if (orbit) {
      wv.camManualOrbit = true;
      wv.camChaseYaw += orbit;
    } else if (focus) {
      const foe = sim.tanks
        .filter((t) => t.alive && sim.isOpponent(focus, t))
        .sort((a, b) => Math.hypot(a.x - focus.x, a.z - focus.z) - Math.hypot(b.x - focus.x, b.z - focus.z))[0];
      if (foe) wv.steerCameraToYawDeg((Math.atan2(foe.z - focus.z, foe.x - focus.x) * 180) / Math.PI, false, 0.02);
    }

    wv.updatePlanningGuides({
      mySeat: this.mySeat,
      simState: { phase: "live", structures: sim.core.structures, fireZones: sim.core.fireZones, windVec: sim.windVec, pressure: sim.pressureInfo(), crates: [] },
      terrainField: this.visualTerrain,
      localDraft: null,
    });
    let effDt = dt;
    if (app._hitStopRemaining > 0) {
      app._hitStopRemaining = Math.max(0, app._hitStopRemaining - dt);
      effDt = 0.0008;
    }
    wv.renderFrame(effDt, tanks);

    if (app.ui.screen === "live" || app.ui.screen === "paused") {
      app.ui.updateWorldTags(tanks, null, [], wv, false, null, null, [], false, sim.core.structures);
    }
    if (app.ui.screen === "live") this.hud.update({ sim, me, aim: this.aim, pitchDeg: this.pitchDeg, selected: this.selected });

    // Achievements: fed in one-second batches shaped like a volley report.
    if (this._achBuf.length && (now - this._achAt > 1000 || sim.phase === "ended")) this._flushAch();
  }

  _flushAch() {
    const sim = this.sim;
    this._achAt = performance.now();
    const report = {
      modeId: sim.core.modeId,
      tanksBefore: sim.tanks.map((t) => ({ seat: t.seat, team: t.team, x: t.x, z: t.z })),
      launches: this._achLaunches,
      events: this._achBuf,
    };
    this._achBuf = [];
    this._achLaunches = [];
    // Live counts like a solo match for achievements (ach_rules COUNTED_KINDS); same stats store as every mode.
    this.app._achVolley(report, "solo");
  }

  // ── events → effects ─────────────────────────────────────────────────────────

  _handleEvents(events) {
    if (!events.length) return;
    const app = this.app;
    const wv = app.worldView;
    const ui = app.ui;
    const sim = this.sim;
    const me = sim.tanks[this.mySeat];
    const scr = (x, y, z) => wv.worldToScreen(x, y, z || 0);
    for (const ev of events) {
      if (ev.type !== "go" && ev.type !== "wind") this._achBuf.push(ev);
      switch (ev.type) {
        case "go":
          app.audio.playCountdownTick?.(true);
          break;
        case "launch": {
          this._achLaunches.push({ seat: ev.seat, weaponId: ev.weaponId });
          const own = ev.seat === this.mySeat;
          wv.spawnLaunchFX(ev, sim.tanks[ev.seat]);
          app.audio.playLaunch(ev.weaponId === "railgun" || ev.weaponId === "napalm" ? "buster" : ev.weaponId, ev.x, own);
          if (own) {
            const id = ev.weaponId;
            clearTimeout(this._readyTimers?.[id]);
            this._readyTimers = this._readyTimers || {};
            this._readyTimers[id] = setTimeout(() => {
              if (this.sim === sim && sim.phase === "live" && me.alive) app.audio.playUiLock?.(true); // reload-ready cue
            }, ev.cooldown * 1000);
          }
          break;
        }
        case "split":
          wv.spawnSplitFX(ev.x, ev.y, ev.z || 0);
          app.audio.playSplit(ev.x);
          break;
        case "impact": {
          this._terrainDirty = true;
          wv.syncFireZones(sim.core.fireZones);
          wv.syncStructures(sim.core.structures);
          wv.spawnImpactFX(ev, me);
          const snd = ev.weaponId === "railgun" || ev.weaponId === "napalm" || ev.isDepotChain ? "buster" : ev.weaponId;
          app.audio.playImpact(ev.impactType, snd, ev.x, ev.seat === this.mySeat);
          const vd = me ? Math.hypot(ev.x - me.x, (ev.z || 0) - me.z) : 45;
          app.audio.playDistanceDelayedBoom(ev.x, vd, ev.isDepotChain ? 1.45 : 1.0);
          for (const h of ev.hits || []) {
            const t = sim.tanks[h.seat];
            if (!t || h.dmg <= 0) continue;
            const tag = h.armorZone === "rear" ? `REAR CRIT -${h.dmg}` : h.armorZone === "front" ? `GLANCE -${h.dmg}` : h.isDirect ? `DIRECT -${h.dmg}` : `-${h.dmg}`;
            ui.spawnFloatingText(scr(t.x, t.y + 3.4, t.z), tag, h.armorZone === "front" ? "near" : "hit");
            if (ev.seat === this.mySeat && !h.isSelf && (h.isDirect || h.armorZone === "rear")) {
              app._hitStopRemaining = 0.035;
              if (h.armorZone === "rear") ui.spawnMedal("REAR ARMOR CRIT!", "💥", "crimson");
            }
            if (h.seat === this.mySeat && h.dmg >= 20) ui.flashHazard?.("fall");
            if (!h.isSelf) ui.pushFeed(`${ev.attackerName} → ${h.name} (-${h.dmg})`, sim.tanks[ev.seat]?.colorHex || "#f2c46b");
          }
          break;
        }
        case "structure_destroyed":
          wv.spawnStructureDestroyFX?.(ev.x, ev.y, ev.z || 0, ev.kind);
          wv.syncStructures(sim.core.structures);
          if (ev.kind === "fuel_depot" && ev.attackerSeat === this.mySeat) ui.spawnMedal("FUEL DEPOT DETONATED!", "⛽", "crimson");
          break;
        case "hazard_damage": {
          const sp = scr(ev.x, ev.y + 3.2, ev.z);
          if (ev.kind === "fall") {
            wv.spawnLandingImpactFX(ev.x, ev.y, ev.z || 0, 0.6 + ev.dmg / 18);
            app.audio.playLandingClank?.(ev.x, 0.6 + ev.dmg / 22);
            ui.spawnFloatingText(sp, `FELL -${ev.dmg}`, "hit");
          } else if (ev.kind === "rust") {
            wv.spawnRustFX(ev.x, ev.y, ev.z || 0, ev.rust || 0.5);
            if (this._sumFloat("RUST", ev, scr)) {
              app.audio.playRustHiss?.(ev.x);
              if (ev.seat === this.mySeat) ui.flashHazard?.("rust");
            }
          } else if (this._sumFloat("MAGMA", ev, scr) && ev.seat === this.mySeat) {
            ui.flashHazard?.("rust");
          }
          break;
        }
        case "rust_warning":
          if (ev.seat === this.mySeat) {
            ui.pushFeed("You are in the water: your hull will rust. Drive onto dry ground!", "#fbbf24");
            ui.flashHazard?.("rust_warn");
          }
          break;
        case "pressure":
          if (ev.message) ui.pushFeed(ev.message, "#f97316");
          wv.setStormPressure?.(ev);
          break;
        case "pressure_damage":
          if (ev.dmg > 0) {
            this._sumFloat("STORM", ev, scr);
            if (Math.random() < 0.35) {
              wv.stormGust?.(ev.x, ev.y, ev.z || 0);
              app.audio.playStormGust?.(ev.x);
            }
          }
          break;
        case "destroyed": {
          const t = sim.tanks[ev.seat];
          const cause = ev.cause === "rust" ? "RUSTED OUT" : ev.cause === "lava" ? "MELTED IN MAGMA" : ev.cause === "pressure" ? "TORN APART BY THE STORM" : ev.cause === "fall" ? "CRUSHED BY A FALL" : "TANK DESTROYED";
          if (t) ui.spawnFloatingText(scr(t.x, t.y + 3.8, t.z), cause, "hit");
          ui.pushFeed(`${ev.name}: ${cause.toLowerCase()}`, "#f87171");
          if (ev.killerSeat === this.mySeat && ev.seat !== this.mySeat) {
            app._hitStopRemaining = 0.05;
            ui.spawnMedal("ENEMY TANK DESTROYED!", "💀", "");
            app.audio.playRadioCallout?.("Target destroyed!", app.settings.voiceCallouts !== false);
          }
          break;
        }
        case "match_end":
          this._onMatchEnd(ev.result);
          break;
        default:
          break;
      }
    }
  }

  /**
   * Rust, magma and the storm take a little hull every half second: show one summed "-N" per tank and cause every
   * 1.5 s instead of a stream of "-1"s. Returns true when a number was shown.
   */
  _sumFloat(label, ev, scr) {
    this._dotAcc = this._dotAcc || new Map();
    const key = `${label}:${ev.seat}`;
    const acc = this._dotAcc.get(key) || { dmg: 0, at: -1e9 };
    acc.dmg += ev.dmg;
    this._dotAcc.set(key, acc);
    const now = performance.now();
    if (now - acc.at < 1500) return false;
    this.app.ui.spawnFloatingText(scr(ev.x, ev.y + 3.2, ev.z), `${label} -${acc.dmg}`, "hit");
    acc.dmg = 0;
    acc.at = now;
    return true;
  }

  _isWin(result) {
    const me = this.sim.tanks[this.mySeat];
    if (!result || result.outcome === "draw") return false;
    return result.winnerSeat === this.mySeat || (result.winnerTeam != null && me && result.winnerTeam === me.team && this.sim.mode.teams);
  }

  _settle(result, forfeited = false) {
    if (this._settled || !this.sim) return null;
    this._settled = true;
    const app = this.app;
    const sim = this.sim;
    const me = sim.tanks[this.mySeat];
    const won = this._isWin(result) && !forfeited;
    const isDraw = result.outcome === "draw";
    // Paid like a solo match. Live hulls are ×LIVE_HULL_MULT, so damage is scaled back to the turn game's units, and
    // "volleys played" is the match length in 15-second slices (a 30-second minimum before anything pays).
    const slices = Math.floor(sim.time / 15);
    const receipt = app.profile.settleMatchOutcome({
      matchId: `live:${this.epoch}:${this.seed}`,
      won,
      isDraw,
      forfeited,
      difficulty: this.difficulty,
      turnsTaken: Math.max(1, slices),
      volleysPlayed: slices,
      damageDealt: me ? Math.round((me.damageDealt || 0) / LIVE_HULL_MULT) : 0,
      directHits: me ? me.directHits || 0 : 0,
      kills: me ? me.kills || 0 : 0,
      goldCrates: 0,
      campaignMission: null,
      contract: null,
    });
    if (this._achBuf.length) this._flushAch();
    app._achUnlock(
      ACH.matchEnd({ kind: "solo", modeId: sim.core.modeId, won, isDraw, forfeited, difficulty: this.difficulty, hp: me ? me.hp : 0, maxHp: me ? me.maxHp : 0 })
    );
    app._achProgress();
    app.lastCompletedMatchDurationS = Math.round(sim.time);
    return receipt;
  }

  _onMatchEnd(result) {
    if (this._ended) return;
    this._ended = true;
    const epoch = this.app.matchEpoch;
    const receipt = this._settle(result);
    this.app.audio.playMatchEnd(receipt ? receipt.won : this._isWin(result));
    // Let the last explosion play before the results.
    setTimeout(() => {
      if (this.app.matchEpoch !== epoch || this.app.sessionKind !== "live") return;
      this.hud.releaseTouch();
      this.app.ui._mySeat = this.mySeat;
      this.app.ui._myTeam = this.sim ? this.sim.tanks[this.mySeat].team : 0;
      this.app.ui._modeId = this.sim ? this.sim.core.modeId : "quick_duel";
      this.app.ui.showMatchEnd(result, false, true, receipt);
    }, 1600);
  }

  forfeit() {
    if (!this.sim) return;
    const res = this.sim.forfeitSeat(this.mySeat);
    this._ended = true;
    const receipt = this._settle(res, true);
    this.app.worldView.clearProjectiles();
    this.app.ui._mySeat = this.mySeat;
    this.app.ui._myTeam = this.sim.tanks[this.mySeat].team;
    this.app.ui._modeId = this.sim.core.modeId;
    this.app.ui.showMatchEnd(res, false, true, receipt);
  }

  resume() {
    this.app.paused = false;
    this.keys.clear();
    this._mouseFire = false;
    if (this.sim && this.sim.phase !== "ended") this.hud.mount();
  }

  /** Test / debug snapshot (no secrets, no wall-clock). */
  getState() {
    const sim = this.sim;
    if (!sim) return null;
    const me = sim.tanks[this.mySeat];
    return {
      phase: sim.phase,
      time: sim.time,
      tick: sim.tick,
      modeId: this.modeId,
      selected: this.selected,
      pitchDeg: this.pitchDeg,
      hintOpen: this._hintOpen,
      me: me ? { x: me.x, z: me.z, hp: me.hp, maxHp: me.maxHp, alive: me.alive, speed: me.speed, shotsFired: me.shotsFired, liveCd: { ...me.liveCd } } : null,
      tanks: sim.tanks.map((t) => ({ seat: t.seat, name: t.name, team: t.team, hp: t.hp, alive: t.alive })),
      aim: this.aim ? { x: this.aim.x, z: this.aim.z, reachable: this.aim.reachable } : null,
      result: sim.result,
      cooldowns: { ...LIVE_COOLDOWNS },
    };
  }
}
