/**
 * Crater Kings — Complete 3D Artillery Game, Conquest Campaign & Tank Armory Orchestrator (`runtime/main.js`).
 *
 * Industry-Standard Controls:
 * - Move Mouse: Directly aims your 360° Turret Azimuth (`yawDeg`) AND Gun Barrel Elevation (`pitchDeg`, `6°–74°`)!
 * - Tap Left-Click (or `Space`): Fires immediately in that exact 3D direction!
 * - Hold Left-Click: Smoothly charges launch Power (`25% -> 100%`) and fires on release!
 * - Mouse Wheel (or `Z / X`): Dials Launch Power (`15%–100%`, default `76%`) anytime
 * - `W / A / S / D`: Smooth camera-relative 3D driving + live Supply Crate collection (`R` resets turn move)
 * - `[1–5]`: Standard, Cluster, Bunker Buster, Napalm Thermite, & Railgun HVAP
 * - `[H]` Nano-Repair Kit · `[F]` Aegis Energy Shield · `Shift` Sniper Sight · `Q / E` or `Right-Drag` 360° Orbit · `V` Camera Mode
 */
import { WorldView3D } from "./3d/world_view.js";
import { CraterAudio } from "./audio/ck_audio.js";
import { CraterUI } from "./ui/ck_ui.js";
import {
  MatchSim,
  MAX_FUEL_MOVE,
  MAX_CLIMB_SLOPE,
  MIN_TANK_SEP,
  solveMouseRayAim3D,
  solveAimToPoint3D,
  wrapDeg360,
  shortestAngleRad,
} from "./sim/match_sim.js";
import {
  CommanderProfile,
  CAMPAIGN_MISSIONS,
  MUTATOR_CONTRACTS,
  TANK_CLASSES,
} from "./sim/progression.js";
import { TerrainField } from "./sim/terrain.js";
import { BotBrain } from "./sim/bots.js";
import { getWeapon, WEAPON_ORDER } from "./data/weapons.js";
import { clamp, lerp } from "./sim/prng.js";
import { randomHandles, handleRng } from "./ffg_handles.js";

const SETTINGS_KEY = "crater_kings_settings_v4";

function loadSavedSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      sfx: raw.sfx != null ? raw.sfx : 0.88,
      music: raw.music != null ? raw.music : 0.55,
      quality: raw.quality || "high",
      reducedShake: !!raw.reducedShake,
      reducedFlashes: !!raw.reducedFlashes,
      duelFollowCam: raw.duelFollowCam !== false,
      voiceCallouts: raw.voiceCallouts !== false,
      playerName: raw.playerName || "Commander",
    };
  } catch (e) {
    return {
      sfx: 0.88,
      music: 0.55,
      quality: "high",
      reducedShake: false,
      reducedFlashes: false,
      duelFollowCam: true,
      voiceCallouts: true,
      playerName: "Commander",
    };
  }
}

function saveSettings(s) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch (e) {}
}

class CraterKingsApp {
  constructor() {
    this.settings = loadSavedSettings();
    this.profile = new CommanderProfile();
    this.stageCap = 3;
    this.menuCfg = {
      arenaId: "redrock_rift",
      botDifficulty: "normal",
      soloModeId: "solo",
      playerName: this.settings.playerName,
      prefillRoomCode: "",
      stageCap: this.stageCap,
    };

    this.container = document.getElementById("game-container");
    this.uiRoot = document.getElementById("ck-ui-root");
    this.labelsRoot = document.getElementById("ck-world-labels");

    this.audio = new CraterAudio();
    this.audio.setVolumes({ sfx: this.settings.sfx, music: this.settings.music });
    this.audio.installGestureUnlock();
    this._lastClockBeepSec = -1;

    this.worldView = new WorldView3D(this.container, this.settings);
    this.worldView.onWheelPowerDelta = (deltaPct) => this._adjustPowerPct(deltaPct);

    this.ui = new CraterUI(this.uiRoot, this.labelsRoot, this._buildUiCallbacks());

    this.sessionKind = "none";
    this.activeCampaignOp = null;
    this.activeContract = null;
    this.sim = null;
    this.visualTerrain = null;
    this.botBrain = null;
    this.mySeat = 0;
    this.localDraft = null;
    this.lastTrace = null;
    this._hudEnteredAtMs = 0;
    this._droveLiveThisTurn = false;
    this._dustAccum = 0;
    this.planTimeLeft = 25;
    this.paused = false;
    this.playingVolley = false;
    this.replayActive = false;
    this.skipReplayFlag = false;
    this.pingArmed = false;
    this.matchEpoch = 0;
    this.matchStartWallMs = 0;
    this.lastCompletedMatchDurationS = 0;
    this._pointerLocked = false;
    this._hitStopRemaining = 0;

    // Hold-Left-Click Power Charge state (`tap < 180ms` = instant fire; `hold >= 180ms` = sweep charge & release to fire!)
    this._lmbDown = false;
    this._lmbDownAtMs = 0;
    this._isChargingShot = false;
    this._chargeDir = 1;
    this._pointerNdcX = 0;

    this.tutorialStep = 0;
    this.tutorialBanner = "";

    this.netClient = null;
    this.onlineSimState = null;
    this.onlineRoomCode = null;

    this._keysDown = new Set();

    this._installPlatformHooks();
    this._bindGameplayInputs();
  }

  async boot() {
    let inviteCode = "";
    try {
      const q = new URLSearchParams(location.search).get("room");
      if (q && /^[A-Za-z0-9]{4}$/.test(q.trim())) inviteCode = q.trim().toUpperCase();
    } catch (e) {}
    const savedRejoin = inviteCode ? this._peekSavedRoomSession(inviteCode) : null;

    if (!inviteCode) {
      await this._loadMenuDiorama(this.menuCfg.arenaId, false);
    }

    const splash = document.getElementById("ck-boot-splash");
    if (splash) {
      splash.classList.add("ck-hidden");
      setTimeout(() => {
        if (splash.parentNode) splash.remove();
      }, 350);
    }

    if (inviteCode) {
      this.menuCfg.prefillRoomCode = inviteCode;
      if (savedRejoin) {
        this._connectOnlineRoom({ mode: "join", code: inviteCode, name: savedRejoin.name });
      } else {
        this.ui.showInviteJoinPrompt(inviteCode, this.menuCfg.playerName);
      }
    } else {
      this.ui.showMainMenu(this.menuCfg, this.profile);
    }

    this._lastFrameTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTs) / 1000));
      this._lastFrameTs = now;
      this._update(dt);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _peekSavedRoomSession(code) {
    try {
      const raw = JSON.parse(
        sessionStorage.getItem("ck_room_session_" + code) ||
          localStorage.getItem("ck_room_session_" + code) ||
          "null"
      );
      if (raw && raw.code === code && raw.token) return raw;
    } catch (e) {}
    return null;
  }

  _buildUiCallbacks() {
    return {
      onSelectArena: (arenaId) => {
        this.menuCfg.arenaId = arenaId;
        this.ui.showMainMenu(this.menuCfg, this.profile);
        this._previewMenuArena(arenaId);
      },
      onSelectDifficulty: (diff) => {
        this.menuCfg.botDifficulty = diff;
        this.ui.showMainMenu(this.menuCfg, this.profile);
      },
      onSelectSoloMode: (mId) => {
        this.menuCfg.soloModeId = mId;
        this.ui.showMainMenu(this.menuCfg, this.profile);
      },
      onOpenArmory: () => this.openArmory(),
      onOpenCampaign: () => this.openCampaign(),
      onSelectTankClass: (classId) => {
        const res = this.profile.buyOrEquipClass(classId);
        if (res.ok) {
          this.audio.playUiLock(true);
          this._rebuildShowcasePlayerTank();
          const clsName = TANK_CLASSES[classId]?.name || classId;
          this.ui.showArmory(
            this.profile,
            res.bought ? `${clsName} unlocked & deployed to Hangar!` : `${clsName} equipped!`
          );
        }
      },
      onBuyPerk: (perkId) => {
        const res = this.profile.buyPerk(perkId);
        if (res.ok) {
          this.audio.playUiLock(true);
          this.ui.showArmory(this.profile, "Commander Tech-Tree Perk activated!");
        }
      },
      onBuyUpgradeTrack: (trackId) => {
        const res = this.profile.buyUpgradeTrack(trackId);
        if (res.ok) {
          this.audio.playUiLock(true);
          this._rebuildShowcasePlayerTank();
          this.ui.showArmory(this.profile, `Upgraded system to Lv.${res.newLevel}!`);
        }
      },
      onBuyWeapon: (wid, cost) => {
        const res = this.profile.buyWeapon(wid, cost);
        if (res.ok) {
          this.audio.playUiLock(true);
          this.ui.showArmory(this.profile, `${getWeapon(wid).name} unlocked for combat!`);
        }
      },
      onSelectSkin: (skinId) => {
        const res = this.profile.buyOrEquipSkin(skinId);
        if (res.ok) {
          this.audio.playUiLock(true);
          this._rebuildShowcasePlayerTank();
          this.ui.showArmory(this.profile, res.bought ? "New armor livery unlocked & equipped!" : "Armor livery equipped!");
        }
      },
      onStartCampaignOp: (opId) => this.startCampaignOperation(opId),
      onStartContract: (ctId) => this.startMutatorContract(ctId),
      hasActiveCampaignOp: () => !!(this.activeCampaignOp || this.activeContract),
      isKitAllowed: () => this.sessionKind === "solo" || this.sessionKind === "campaign" || this.sessionKind === "contract",
      onUseKit: (kind) => this.activateFieldKit(kind),
      onToggleFullMap: () => this._toggleFullMapZoom(),
      onToggleMouselook: () => this._togglePointerLock(),
      onStartSolo: (name) => {
        this._saveName(name);
        this.activeCampaignOp = null;
        this.activeContract = null;
        this.startSoloMatch({
          playerName: name,
          difficulty: this.menuCfg.botDifficulty,
          arenaId: this.menuCfg.arenaId,
          modeId: this.menuCfg.soloModeId,
        });
      },
      onStartPassPlay: () => {
        this.activeCampaignOp = null;
        this.activeContract = null;
        this.startPassPlayMatch({ arenaId: this.menuCfg.arenaId });
      },
      onStartTutorial: () => {
        this.activeCampaignOp = null;
        this.activeContract = null;
        this.startTutorial();
      },
      onCreateRoom: (name) => {
        this._saveName(name);
        this.activeCampaignOp = null;
        this._connectOnlineRoom({ mode: "create", name });
      },
      onJoinRoom: (code, name) => {
        this._saveName(name);
        this.activeCampaignOp = null;
        this._connectOnlineRoom({ mode: "join", code, name });
      },
      onLeaveRoom: () => {
        if (this.netClient) {
          this.netClient.leave();
          this.netClient = null;
        }
        this.onlineRoomCode = null;
        this._clearUrlRoomParam();
        this.returnToMainMenu();
      },
      onLobbyAction: (payload) => {
        if (this.netClient) this.netClient.sendLobbyAction(payload);
      },
      onOpenSettings: () => {
        this.ui.showSettings(this.settings);
      },
      onSettingsChange: (patch, rerender) => {
        Object.assign(this.settings, patch);
        saveSettings(this.settings);
        if (patch.sfx != null || patch.music != null) {
          this.audio.setVolumes({ sfx: this.settings.sfx, music: this.settings.music });
        }
        if (patch.quality != null) {
          this.worldView.applyQuality(this.settings.quality);
        }
        this.worldView.setAccessibility({
          reducedShake: this.settings.reducedShake,
          reducedFlashes: this.settings.reducedFlashes,
          duelFollowCam: this.settings.duelFollowCam,
        });
        if (rerender) this.ui.showSettings(this.settings);
      },
      onBackFromSubscreen: (targetScreen) => {
        if (targetScreen === "paused") {
          this.ui.showPauseMenu();
        } else {
          this.worldView.setMenuShowcase(true, false);
          this.ui.showMainMenu(this.menuCfg, this.profile);
        }
      },
      onResume: () => this.resume(),
      onConfirmForfeit: () => this.forfeitCurrentMatch(),
      onDraftChange: (patch, fullHudRefresh = false) => {
        this.applyLocalDraftPatch(patch, fullHudRefresh);
      },
      onResetMove: () => this.resetLocalMove(),
      onClickRadarPoint: (wx, wz) => {
        const wy = this.visualTerrain ? this.visualTerrain.sampleHeight(wx, wz) : 14;
        const me = this.sim?.tanks?.[this.mySeat] || this.onlineSimState?.tanks?.[this.mySeat];
        if (me && this.localDraft && !this.localDraft.locked) {
          const solved = solveAimToPoint3D({ x: me.x, y: me.y, z: me.z || 0 }, { x: wx, y: wy, z: wz }, this.localDraft.pitchDeg || 28);
          if (solved) {
            this.worldView.steerCameraToYawDeg(solved.yawDeg, true);
            this.applyLocalDraftPatch({ yawDeg: solved.yawDeg }, false, false);
          }
        }
      },
      onToggleSniper: () => this._toggleSniperSight(),
      onLockIn: () => this.lockInLocalShot(),
      onArmPing: () => {
        this.pingArmed = true;
      },
      onSkipReplay: () => {
        this.skipReplayFlag = true;
      },
      onRematch: () => this.triggerRematch(),
      onUiHover: () => this.audio.playUiHover(),
      onUiClick: () => this.audio.playUiClick(),
      onCycleCamera: () => this._cycleCameraPreset(),
      onResetCamera: () => {
        const yaw = this.localDraft ? this.localDraft.yawDeg : null;
        this.worldView.resetCameraOffset(yaw);
        this.audio.playUiClick();
      },
      onReturnToLobby: () => {
        if (this.netClient) this.netClient.requestReturnToLobby();
      },
      onBackToMenu: () => {
        if (this.netClient) {
          this.netClient.leave();
          this.netClient = null;
        }
        this._clearUrlRoomParam();
        this.returnToMainMenu();
      },
    };
  }

  async openArmory() {
    this.audio.unlock();
    if (this.sessionKind !== "none") {
      this.matchEpoch++;
      this.sessionKind = "none";
      this.playingVolley = false;
      this.sim = null;
      this.ui.clearTags();
      await this._loadMenuDiorama(this.menuCfg.arenaId, true);
    } else {
      this.worldView.setMenuShowcase(true, true);
      this._rebuildShowcasePlayerTank();
    }
    this.ui.showArmory(this.profile);
  }

  async openCampaign() {
    this.audio.unlock();
    if (this.sessionKind !== "none") {
      this.matchEpoch++;
      this.sessionKind = "none";
      this.playingVolley = false;
      this.sim = null;
      this.ui.clearTags();
      await this._loadMenuDiorama(this.menuCfg.arenaId, false);
    } else {
      this.worldView.setMenuShowcase(true, false);
    }
    this.ui.showCampaign(this.profile);
  }

  _rebuildShowcasePlayerTank() {
    if (!this.visualTerrain) return;
    const mods = this.profile.getPlayerTankMods();
    const y0 = this.visualTerrain.sampleHeight(-18, -10);
    const y1 = this.visualTerrain.sampleHeight(18, 10);
    this.worldView._rebuildTanks([
      {
        seat: 0,
        name: this.menuCfg.playerName,
        x: -18,
        y: y0,
        z: -10,
        hullYaw: 0.3,
        normal: this.visualTerrain.sampleNormal(-18, -10),
        aimYawDeg: 22,
        aimPitchDeg: 28,
        alive: true,
        ...mods,
      },
      {
        seat: 1,
        name: "Irontide",
        chassis: "colossus",
        colorHex: "#38bdf8",
        secondaryHex: "#bae6fd",
        emblem: "star",
        x: 18,
        y: y1,
        z: 10,
        hullYaw: Math.PI + 0.3,
        normal: this.visualTerrain.sampleNormal(18, 10),
        aimYawDeg: 202,
        aimPitchDeg: 28,
        alive: true,
      },
    ]);
    const r0 = this.worldView.tankRigs.get(0);
    if (r0) {
      this.worldView.spawnCratePickupFX(-18, y0, -10, "gold");
    }
  }

  _togglePointerLock(forceExit = false) {
    const canvas = this.worldView.renderer.domElement;
    if (forceExit || document.pointerLockElement === canvas) {
      if (document.pointerLockElement && document.exitPointerLock) {
        try { document.exitPointerLock(); } catch (e) {}
      }
      this._pointerLocked = false;
      this._refreshPlayingHud();
      return;
    }
    if (canvas && canvas.requestPointerLock) {
      try {
        const p = canvas.requestPointerLock();
        if (p && typeof p.catch === "function") p.catch(() => {});
      } catch (e) {}
    }
  }

  _refreshPlayingHud(extra = {}) {
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!state || this.ui.screen !== "playing") return;
    const isCareer = this.sessionKind === "solo" || this.sessionKind === "campaign" || this.sessionKind === "contract";
    this.ui.renderMatchHUD({
      simState: state,
      mySeat: this.mySeat,
      localDraft: this.localDraft,
      secsLeft: this.sessionKind === "tutorial" ? null : this.planTimeLeft,
      tutorialBanner: this.tutorialBanner,
      replayActive: this.replayActive,
      roomCode: this.onlineRoomCode,
      cameraPresetLabel: this.worldView.getCameraPreset().label,
      sniperActive: this.worldView.cameraPresetId === "gunner",
      fullMapActive: this.worldView.isFullMapZoomed(),
      pointerLocked: this._pointerLocked,
      pipActive: !!this.worldView.pipFocus,
      goldBalance: isCareer ? this.profile.gold : null,
      unlockedWeapons:
        this.activeContract && this.activeContract.mutators?.tempUnlockAllWeapons
          ? WEAPON_ORDER
          : isCareer
          ? this.profile.data.unlockedWeapons
          : WEAPON_ORDER,
      campaignTitle: this.activeContract
        ? this.activeContract.title
        : this.activeCampaignOp
        ? this.activeCampaignOp.title
        : null,
      ...extra,
    });
  }

  _toggleFullMapZoom() {
    this.worldView.toggleFullMapZoom();
    this.audio.playUiClick();
    this._refreshPlayingHud();
  }

  _toggleSniperSight() {
    this.worldView.toggleSniperSight();
    this.audio.playUiClick();
    if (this.localDraft && this.worldView.cameraPresetId === "gunner") {
      this.worldView.steerCameraToYawDeg(this.localDraft.yawDeg, true);
    }
    this._refreshPlayingHud();
  }

  _cycleCameraPreset() {
    this.worldView.cycleCameraPreset();
    this.audio.playUiClick();
    this._refreshPlayingHud();
  }

  _adjustPowerPct(deltaPct) {
    if (this.ui.screen !== "playing" || this.paused || this.playingVolley) return;
    if (!this.localDraft || this.localDraft.locked) return;
    const nextPwr = clamp((this.localDraft.powerPct ?? 76) + deltaPct, 15, 100);
    this.applyLocalDraftPatch({ powerPct: nextPwr }, false, false);
  }

  activateFieldKit(kind) {
    if (this.paused || this.playingVolley || !this.sim || !this.localDraft || this.localDraft.locked) return;
    const res = this.sim.useFieldKit(this.mySeat, kind);
    if (!res.ok) return;
    this.audio.playUiLock(true);
    const me = this.sim.tanks[this.mySeat];
    if (me) {
      const sp = this.worldView.worldToScreen(me.x, me.y + 3.6, me.z || 0);
      this.worldView.spawnCratePickupFX(me.x, me.y, me.z || 0, kind === "repair" ? "repair" : "overcharge");
      this.ui.spawnFloatingText(sp, kind === "repair" ? `🔧 +${res.heal} HP REPAIRED!` : `🛡 AEGIS SHIELD ACTIVE!`, "near");
      this.worldView.syncTanksFromState(this.sim.tanks);
    }
    this._refreshPlayingHud();
  }

  _findDefaultEnemyTarget(tanks, mySeat) {
    if (!tanks || mySeat == null || !tanks[mySeat]) return null;
    const me = tanks[mySeat];
    let best = null;
    let bestD = Infinity;
    for (const t of tanks) {
      if (!t.alive || t.seat === mySeat) continue;
      if (t.team != null && me.team != null && t.team === me.team && tanks.length > 2) continue;
      const d = Math.hypot(t.x - me.x, (t.z || 0) - (me.z || 0));
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  async _loadMenuDiorama(arenaId = "redrock_rift", armoryFocus = false) {
    this.audio.setSceneMood("menu");
    this.worldView.setMenuShowcase(true, armoryFocus);
    if (this.worldView.cameraPresetId === "gunner") {
      this.worldView.cycleCameraPreset("chase");
    }
    const mods = this.profile.getPlayerTankMods();
    const menuSim = new MatchSim({
      seed: 20261129,
      modeId: "solo",
      arenaId,
      seats: [
        { seat: 0, name: this.menuCfg.playerName || "Sunforge", kind: "bot", team: 0, spawnX: -18, spawnZ: -10, ...mods },
        { seat: 1, name: "Irontide", kind: "bot", team: 1, chassis: "colossus", spawnX: 18, spawnZ: 10 },
      ],
    });
    menuSim.terrain.flattenSpawnPad(-18, -10, 12.5);
    menuSim.tanks[0].y = menuSim.terrain.sampleHeight(-18, -10);
    menuSim.tanks[0].normal = menuSim.terrain.sampleNormal(-18, -10);
    this.visualTerrain = new TerrainField(arenaId, 20261129);
    this.visualTerrain.loadSnapshot(menuSim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, menuSim.tanks);
  }

  _saveName(name) {
    if (!name) return;
    this.menuCfg.playerName = name;
    this.settings.playerName = name;
    saveSettings(this.settings);
  }

  _clearUrlRoomParam() {
    try {
      const u = new URL(location.href);
      if (u.searchParams.has("room")) {
        u.searchParams.delete("room");
        history.replaceState(null, "", u.pathname + (u.search ? u.search : ""));
      }
    } catch (e) {}
  }

  async _previewMenuArena(arenaId) {
    if (this.sessionKind !== "none") return;
    await this._loadMenuDiorama(arenaId, false);
  }

  // ── Campaign, Solo Skirmish, Pass & Play & Proving Grounds ─────────────────

  async startCampaignOperation(opId) {
    const op = CAMPAIGN_MISSIONS.find((m) => m.id === opId);
    if (!op) return;
    this.audio.unlock();
    this.audio.setSceneMood("planning");
    this.worldView.setMenuShowcase(false);
    this.worldView.cycleCameraPreset("chase");

    const epoch = ++this.matchEpoch;
    const matchSeed = (0x51a700 + op.index * 9973) >>> 0;
    const playerMods = this.profile.getPlayerTankMods();

    this.sessionKind = "campaign";
    this.activeCampaignOp = op;
    this.activeContract = null;
    this.paused = false;
    this.playingVolley = false;
    this.replayActive = false;
    this.tutorialBanner = "";
    this.ui.clearFeed();
    this.matchStartWallMs = performance.now();

    const seats = [
      {
        seat: 0,
        name: this.menuCfg.playerName || "Commander",
        kind: "human",
        team: 0,
        ...playerMods,
        hp: playerMods.maxHp,
      },
    ];
    for (const al of op.allies || []) {
      seats.push({
        seat: seats.length,
        name: al.name,
        kind: "bot",
        difficulty: al.difficulty || "hard",
        team: 0,
        chassis: al.chassis || "bastion",
        colorHex: al.colorHex,
        secondaryHex: al.secondaryHex,
        emblem: al.emblem,
        hp: al.hp || 120,
        maxHp: al.hp || 120,
        dmgMult: al.dmgMult || 1.0,
        armorTier: al.armorTier || 2,
      });
    }
    for (const en of op.enemies || []) {
      seats.push({
        seat: seats.length,
        name: en.name,
        kind: "bot",
        difficulty: en.difficulty || "normal",
        team: 1,
        chassis: en.isBoss ? "colossus" : en.chassis === "warden" ? "specter" : en.chassis || "bastion",
        colorHex: en.colorHex,
        secondaryHex: en.secondaryHex,
        emblem: en.emblem,
        hp: en.hp || 100,
        maxHp: en.hp || 100,
        dmgMult: en.dmgMult || 1.0,
        armorTier: en.armorTier || 1,
        cannonTier: en.isBoss ? 5 : en.armorTier || 1,
        isBoss: !!en.isBoss,
        scale: en.scale || 1.0,
      });
    }

    this.sim = new MatchSim({
      seed: matchSeed,
      modeId: op.modeId,
      arenaId: op.arenaId,
      stageCap: 3,
      enableCrates: true,
      advancedCombat: true,
      enableStructures: true,
      seats,
    });
    if (op.windFixed) this.sim.fixedWind = op.windFixed;
    this.botBrain = new BotBrain(matchSeed);
    this.sim.startMatch();

    this.mySeat = 0;
    this.worldView.setFocusSeat(0, this.sim.tanks[0].aimYawDeg);
    this.visualTerrain = new TerrainField(op.arenaId, matchSeed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks);
    this.worldView.syncStructures(this.sim.structures);
    if (epoch !== this.matchEpoch) return;

    this.ui.pushFeed(`DEPLOYED: ${op.title}`, "#fde047");
    this.audio.playRadioCallout("Command online. Engage hostile armor.", this.settings.voiceCallouts !== false);
    this._enterLocalPlanningWindow();
  }

  async startMutatorContract(contractId) {
    const ct = MUTATOR_CONTRACTS.find((c) => c.id === contractId);
    if (!ct) return;
    this.audio.unlock();
    this.audio.setSceneMood("planning");
    this.worldView.setMenuShowcase(false);
    this.worldView.cycleCameraPreset("chase");

    const epoch = ++this.matchEpoch;
    const matchSeed = (0x77b100 + MUTATOR_CONTRACTS.indexOf(ct) * 8191 + (Date.now() & 0xffff)) >>> 0;
    const playerMods = this.profile.getPlayerTankMods();

    this.sessionKind = "contract";
    this.activeCampaignOp = null;
    this.activeContract = ct;
    this.paused = false;
    this.playingVolley = false;
    this.replayActive = false;
    this.tutorialBanner = "";
    this.ui.clearFeed();
    this.matchStartWallMs = performance.now();

    const mut = ct.mutators || {};
    const seats = [
      {
        seat: 0,
        name: this.menuCfg.playerName || "Commander",
        kind: "human",
        team: 0,
        ...playerMods,
        hp: playerMods.maxHp,
      },
    ];
    for (const en of ct.enemies || []) {
      seats.push({
        seat: seats.length,
        name: en.name,
        kind: "bot",
        difficulty: en.difficulty || "hard",
        team: 1,
        chassis: en.chassis || "colossus",
        colorHex: en.colorHex || "#c084fc",
        secondaryHex: en.secondaryHex || "#f5d0fe",
        emblem: en.emblem || "diamond",
        hp: en.hp || 130,
        maxHp: en.hp || 130,
        dmgMult: en.dmgMult || 1.05,
        armorTier: en.armorTier || 3,
        cannonTier: en.armorTier || 3,
      });
    }

    this.sim = new MatchSim({
      seed: matchSeed,
      modeId: ct.modeId || "quick_duel",
      arenaId: ct.arenaId,
      stageCap: 3,
      enableCrates: true,
      advancedCombat: true,
      enableStructures: true,
      extraDepots: !!mut.extraDepots,
      globalKnockbackMult: mut.knockbackMult || 1.0,
      windMultiplier: mut.galeWind ? 2.1 : 1.0,
      seats,
    });
    this.botBrain = new BotBrain(matchSeed);
    this.sim.startMatch();

    this.mySeat = 0;
    this.worldView.setFocusSeat(0, this.sim.tanks[0].aimYawDeg);
    this.visualTerrain = new TerrainField(ct.arenaId, matchSeed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks);
    this.worldView.syncStructures(this.sim.structures);
    if (epoch !== this.matchEpoch) return;

    this.ui.pushFeed(`CONTRACT LIVE: ${ct.title}`, "#e879f9");
    this.audio.playRadioCallout("Mutator contract live. Weapons free.", this.settings.voiceCallouts !== false);
    this._enterLocalPlanningWindow();
  }

  async startSoloMatch({
    playerName = "Commander",
    difficulty = "normal",
    arenaId = "redrock_rift",
    modeId = "solo",
    seed = null,
  } = {}) {
    this.audio.unlock();
    this.audio.setSceneMood("planning");
    this.worldView.setMenuShowcase(false);
    this.worldView.cycleCameraPreset("chase");
    const epoch = ++this.matchEpoch;
    const matchSeed = seed != null ? seed >>> 0 : (Math.random() * 0xffffffff) >>> 0;
    const [botHandle] = randomHandles(1, { rng: handleRng(matchSeed), avoid: [playerName], guest: 0.08 });
    const playerMods = this.profile.getPlayerTankMods();

    this.sessionKind = "solo";
    this.activeCampaignOp = null;
    this.activeContract = null;
    this.paused = false;
    this.playingVolley = false;
    this.replayActive = false;
    this.tutorialBanner = "";
    this.ui.clearFeed();
    this.matchStartWallMs = performance.now();

    const botHp = difficulty === "hard" ? 130 : difficulty === "normal" ? 108 : 92;
    const botTier = difficulty === "hard" ? 3 : difficulty === "normal" ? 2 : 1;
    const botChassis = difficulty === "hard" ? "colossus" : difficulty === "normal" ? "specter" : "bastion";

    this.sim = new MatchSim({
      seed: matchSeed,
      modeId,
      arenaId,
      stageCap: this.stageCap,
      enableCrates: true,
      advancedCombat: true,
      enableStructures: true,
      seats: [
        { seat: 0, name: playerName, kind: "human", team: 0, ...playerMods, hp: playerMods.maxHp },
        { seat: 1, name: botHandle, kind: "bot", difficulty, team: 1, chassis: botChassis, hp: botHp, maxHp: botHp, armorTier: botTier, cannonTier: botTier },
      ],
    });
    this.botBrain = new BotBrain(matchSeed);
    this.sim.startMatch();

    this.mySeat = 0;
    this.worldView.setFocusSeat(0, this.sim.tanks[0].aimYawDeg);
    this.visualTerrain = new TerrainField(arenaId, matchSeed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks);
    this.worldView.syncStructures(this.sim.structures);
    if (epoch !== this.matchEpoch) return;

    this.playingVolley = false;
    this._enterLocalPlanningWindow();
  }

  async startPassPlayMatch({ arenaId = "redrock_rift", seed = null } = {}) {
    this.audio.unlock();
    this.audio.setSceneMood("planning");
    this.worldView.setMenuShowcase(false);
    this.worldView.cycleCameraPreset("chase");
    const epoch = ++this.matchEpoch;
    const matchSeed = seed != null ? seed >>> 0 : (Math.random() * 0xffffffff) >>> 0;

    this.sessionKind = "passplay";
    this.activeCampaignOp = null;
    this.paused = false;
    this.playingVolley = false;
    this.replayActive = false;
    this.tutorialBanner = "";
    this.ui.clearFeed();
    this.matchStartWallMs = performance.now();

    this.sim = new MatchSim({
      seed: matchSeed,
      modeId: "passplay",
      arenaId,
      stageCap: this.stageCap,
      seats: [
        { seat: 0, name: "Commander 1", kind: "human", team: 0 },
        { seat: 1, name: "Commander 2", kind: "human", team: 1 },
      ],
    });
    this.botBrain = null;
    this.sim.startMatch();

    this.mySeat = this.sim.activeSeat;
    this.worldView.setFocusSeat(this.mySeat, this.sim.tanks[this.mySeat].aimYawDeg);
    this.visualTerrain = new TerrainField(arenaId, matchSeed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks);
    if (epoch !== this.matchEpoch) return;

    this._enterLocalPlanningWindow();
  }

  async startTutorial() {
    this.audio.unlock();
    this.audio.setSceneMood("planning");
    this.worldView.setMenuShowcase(false);
    this.worldView.cycleCameraPreset("chase");
    this.sessionKind = "tutorial";
    this.activeCampaignOp = null;
    this.tutorialStep = 1;
    await this._loadTutorialStep(1);
  }

  async _loadTutorialStep(step) {
    const epoch = ++this.matchEpoch;
    this.paused = false;
    this.playingVolley = true;
    this.replayActive = false;
    this.ui.clearFeed();

    if (step === 1) {
      this.sim = new MatchSim({
        seed: 7101,
        modeId: "quick_duel",
        arenaId: "redrock_rift",
        stageCap: 3,
        planSeconds: 99,
        seats: [
          { seat: 0, name: "Cadet", kind: "human", team: 0, spawnX: -34, spawnZ: -12 },
          { seat: 1, name: "Range Target", kind: "bot", difficulty: "easy", team: 1, spawnX: 28, spawnZ: 10, hp: 35, maxHp: 35 },
        ],
      });
      this.sim.mode = { ...this.sim.mode, maxVolleys: 99 };
      for (let iz = 0; iz < this.sim.terrain.nz; iz++) {
        const z = this.sim.terrain.zAt(iz);
        for (let ix = 0; ix < this.sim.terrain.nx; ix++) {
          const x = this.sim.terrain.xAt(ix);
          const p = this.sim.terrain.idx(ix, iz);
          this.sim.terrain.heights[p] = 15.0 + 1.4 * Math.sin(x * 0.045) * Math.cos(z * 0.045);
          this.sim.terrain.initialHeights[p] = this.sim.terrain.heights[p];
        }
      }
      for (const t of this.sim.tanks) {
        t.y = this.sim.terrain.sampleHeight(t.x, t.z);
        t.normal = this.sim.terrain.sampleNormal(t.x, t.z);
      }
      this.sim.fixedWind = { wx: 0, wz: 0 };
      this.sim.startMatch();
      this.tutorialBanner =
        `<strong>PROVING GROUNDS 1/3 · DIRECT 3D MOUSE AIM:</strong> Drive with <b>WASD</b>, point your mouse right at <b>Range Target</b> (move mouse slightly above them for gravity drop), and <b>Left-Click</b> to fire!`;
    } else if (step === 2) {
      this.sim = new MatchSim({
        seed: 7102,
        modeId: "quick_duel",
        arenaId: "frostbite_pass",
        stageCap: 3,
        planSeconds: 99,
        seats: [
          { seat: 0, name: "Cadet", kind: "human", team: 0, spawnX: -38, spawnZ: 16 },
          { seat: 1, name: "Wind Target", kind: "bot", difficulty: "easy", team: 1, spawnX: 30, spawnZ: -14, hp: 35, maxHp: 35 },
        ],
      });
      this.sim.mode = { ...this.sim.mode, maxVolleys: 99 };
      for (let iz = 0; iz < this.sim.terrain.nz; iz++) {
        const z = this.sim.terrain.zAt(iz);
        for (let ix = 0; ix < this.sim.terrain.nx; ix++) {
          const x = this.sim.terrain.xAt(ix);
          const p = this.sim.terrain.idx(ix, iz);
          this.sim.terrain.heights[p] = 15.5 + 1.6 * Math.cos(x * 0.04 + z * 0.03);
          this.sim.terrain.initialHeights[p] = this.sim.terrain.heights[p];
        }
      }
      for (const t of this.sim.tanks) {
        t.y = this.sim.terrain.sampleHeight(t.x, t.z);
        t.normal = this.sim.terrain.sampleNormal(t.x, t.z);
      }
      this.sim.fixedWind = { wx: -7.5, wz: 3.5 };
      this.sim.startMatch();
      this.tutorialBanner =
        `<strong>PROVING GROUNDS 2/3 · GLACIER WIND &amp; SNIPER SIGHT:</strong> Tap <b>Shift</b> for Sniper Sight, aim slightly upwind of <b>Wind Target</b>, and <b>Click (or Hold-Click)</b> to fire!`;
    } else {
      this.sim = new MatchSim({
        seed: 7103,
        modeId: "team_2v2",
        arenaId: "redrock_rift",
        stageCap: 3,
        planSeconds: 99,
        seats: [
          { seat: 0, name: "Cadet (You)", kind: "human", team: 0, spawnX: -52, spawnZ: 0 },
          { seat: 1, name: "Vanguard Ally", kind: "bot", difficulty: "hard", team: 0, spawnX: -10, spawnZ: 0 },
          { seat: 2, name: "Bunkered Tank", kind: "bot", difficulty: "easy", team: 1, spawnX: 36, spawnZ: 0, hp: 32, maxHp: 32 },
          { seat: 3, name: "Decoy", kind: "bot", difficulty: "easy", team: 1, spawnX: 74, spawnZ: 40, hp: 1, maxHp: 32 },
        ],
      });
      this.sim.mode = { ...this.sim.mode, maxVolleys: 99 };
      this.sim.tanks[3].alive = false;
      this.sim.tanks[3].hp = 0;
      for (let iz = 0; iz < this.sim.terrain.nz; iz++) {
        const z = this.sim.terrain.zAt(iz);
        for (let ix = 0; ix < this.sim.terrain.nx; ix++) {
          const x = this.sim.terrain.xAt(ix);
          const p = this.sim.terrain.idx(ix, iz);
          const spire = 15.5 * Math.exp(-Math.pow((x - 22) / 4.2, 2) - Math.pow(z / 8.0, 2));
          this.sim.terrain.heights[p] = 16.0 + spire;
          this.sim.terrain.initialHeights[p] = this.sim.terrain.heights[p];
        }
      }
      for (const t of this.sim.tanks) {
        t.y = this.sim.terrain.sampleHeight(t.x, t.z);
        t.normal = this.sim.terrain.sampleNormal(t.x, t.z);
      }
      this.sim.fixedWind = { wx: 0, wz: 0 };
      this.sim.startMatch();
      this.sim.updateDraft(
        1,
        { moveDeltaX: 0, moveDeltaZ: 0, weaponId: "buster", yawDeg: 0, pitchDeg: 22, powerPct: 68 },
        true
      );
      this.tutorialBanner =
        `<strong>PROVING GROUNDS 3/3 · HIGH MOUSE AIM &amp; COVER BREAK:</strong> Simply aim your mouse <b>HIGH into the sky (~58° ELEV)</b> above the spire toward <b>Bunkered Tank</b> (~68% PWR) so your shell threads the gap right after your ally's Bunker Buster!`;
    }

    this.mySeat = 0;
    this.worldView.setFocusSeat(0, this.sim.tanks[0].aimYawDeg);
    this.visualTerrain = new TerrainField(this.sim.arenaId, this.sim.seed);
    this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
    await this.worldView.loadMatchScene(this.visualTerrain, this.sim.tanks);
    if (epoch !== this.matchEpoch) return;

    this.tutorialStep = step;
    this.playingVolley = false;
    this._enterLocalPlanningWindow();
  }

  _enterLocalPlanningWindow() {
    if (!this.sim || this.sim.phase !== "planning") return;
    const state = this.sim.getPublicState(this.mySeat);
    this.audio.setWindAmbience(state.windVec ? state.windVec.speed : state.wind);
    this.audio.setSceneMood("planning");

    if (this.sessionKind === "passplay") {
      this.mySeat = state.activeSeat;
    }

    const meTank = state.tanks[this.mySeat];
    const defaultEnemy = this._findDefaultEnemyTarget(state.tanks, this.mySeat);
    const faceEnemyYaw =
      meTank && defaultEnemy
        ? wrapDeg360((Math.atan2((defaultEnemy.z || 0) - (meTank.z || 0), defaultEnemy.x - meTank.x) * 180) / Math.PI)
        : meTank
        ? meTank.aimYawDeg
        : 0;

    if (meTank && state.actingSeats.includes(this.mySeat)) {
      this.worldView.setFocusSeat(this.mySeat, faceEnemyYaw);
    }

    const teammateTargets = new Set();
    for (const seat of state.actingSeats) {
      const t = this.sim.tanks[seat];
      if (t.kind === "bot") {
        if (this.sessionKind === "tutorial") continue;
        const cmd = this.botBrain ? this.botBrain.planTurn(this.sim, seat, teammateTargets) : null;
        if (cmd) {
          if (cmd.targetSeat != null) teammateTargets.add(cmd.targetSeat);
          if (this.sim.mode.turnType === "simultaneous") {
            this.sim.updateDraft(seat, cmd, true);
          } else {
            this.worldView.setFocusSeat(seat, cmd.yawDeg);
            const epoch = this.matchEpoch;
            setTimeout(() => {
              if (epoch !== this.matchEpoch || this.paused || !this.sim || this.sim.phase !== "planning") return;
              this.sim.updateDraft(seat, cmd, true);
              this._executeLocalVolley("all_locked");
            }, 600);
          }
        }
      }
    }

    const refreshedState = this.sim.getPublicState(this.mySeat);
    const myDraft = refreshedState.drafts[this.mySeat];
    this.localDraft =
      myDraft && myDraft.yawDeg != null
        ? {
            ...myDraft,
            yawDeg: myDraft.touched ? myDraft.yawDeg : faceEnemyYaw,
            pitchDeg: myDraft.pitchDeg ?? 28,
            powerPct: myDraft.powerPct ?? 76,
            waypoints: [
              { x: meTank ? meTank.x : 0, z: meTank ? meTank.z || 0 : 0, hullYaw: meTank ? meTank.hullYaw || 0 : 0 },
            ],
          }
        : {
            seat: this.mySeat,
            moveDeltaX: 0,
            moveDeltaZ: 0,
            hullYaw: meTank ? meTank.hullYaw || 0 : 0,
            waypoints: [
              { x: meTank ? meTank.x : 0, z: meTank ? meTank.z || 0 : 0, hullYaw: meTank ? meTank.hullYaw || 0 : 0 },
            ],
            weaponId: "standard",
            yawDeg: faceEnemyYaw,
            pitchDeg: 28,
            powerPct: 76,
            touched: false,
            locked: false,
          };
    this._sanitizeDraftWeapon(meTank);

    this._droveLiveThisTurn = false;
    this._lmbDown = false;
    this._isChargingShot = false;
    this.lastTrace = null;
    this._hudEnteredAtMs = performance.now();
    this.planTimeLeft = this.sim.planSeconds || 25;
    this._lastClockBeepSec = -1;

    this.ui.screen = "playing";
    this._refreshPlayingHud({ simState: refreshedState });
  }

  _notifyWeaponCooldown(weaponId, cd, me) {
    const now = performance.now();
    if (this._lastCdNoticeAt && now - this._lastCdNoticeAt < 450) return;
    this._lastCdNoticeAt = now;
    this.audio.playUiLock(false);
    const label = `⏳ ${getWeapon(weaponId).shortName.toUpperCase()} RELOADING — ${cd} TURN${cd > 1 ? "S" : ""}`;
    if (me && this.worldView) {
      const sp = this.worldView.worldToScreen(me.x, (me.y || 0) + 4.2, me.z || 0);
      this.ui.spawnFloatingText(sp, label, "info");
    } else {
      this.ui.pushFeed(label, "#fb923c");
    }
  }

  _sanitizeDraftWeapon(meTank) {
    if (!this.localDraft || !meTank || !meTank.weaponCooldowns) return;
    const wid = this.localDraft.weaponId;
    if (wid && (meTank.weaponCooldowns[wid] || 0) > 0) this.localDraft.weaponId = "standard";
  }

  resetLocalMove() {
    if (this.paused || this.playingVolley || !this.localDraft || this.localDraft.locked) return;
    const activeState = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    const me = activeState?.tanks?.[this.mySeat];
    if (!me) return;
    this._droveLiveThisTurn = false;
    this.localDraft.waypoints = [{ x: me.x, z: me.z || 0, hullYaw: me.hullYaw || 0 }];
    this.applyLocalDraftPatch({
      moveDeltaX: 0,
      moveDeltaZ: 0,
      hullYaw: me.hullYaw || 0,
      waypoints: this.localDraft.waypoints,
    });
  }

  applyLocalDraftPatch(patch, fullHudRefresh = false, silentAudio = false) {
    if (this.paused || this.playingVolley) return;
    this.audio.unlock();

    const activeState = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!activeState || activeState.phase !== "planning") return;
    if (!this.localDraft || this.localDraft.locked) return;

    const me = activeState.tanks?.[this.mySeat];
    const maxFuel = me ? me.fuelMax || MAX_FUEL_MOVE : MAX_FUEL_MOVE;

    if (patch.moveDeltaX != null) this.localDraft.moveDeltaX = Number(patch.moveDeltaX);
    if (patch.moveDeltaZ != null) this.localDraft.moveDeltaZ = Number(patch.moveDeltaZ);
    const mLen = Math.hypot(this.localDraft.moveDeltaX || 0, this.localDraft.moveDeltaZ || 0);
    if (mLen > maxFuel) {
      const s = maxFuel / mLen;
      this.localDraft.moveDeltaX *= s;
      this.localDraft.moveDeltaZ *= s;
    }
    if (patch.hullYaw != null) this.localDraft.hullYaw = Number(patch.hullYaw);
    if (patch.waypoints !== undefined) this.localDraft.waypoints = patch.waypoints;
    if (patch.weaponId != null && WEAPON_ORDER.includes(patch.weaponId)) {
      const cd = (me && me.weaponCooldowns && me.weaponCooldowns[patch.weaponId]) || 0;
      if (cd > 0) {
        this._notifyWeaponCooldown(patch.weaponId, cd, me);
        return;
      }
      this.localDraft.weaponId = patch.weaponId;
    }

    if (patch.yawDeg != null) {
      this.localDraft.yawDeg = wrapDeg360(patch.yawDeg);
    }
    if (patch.pitchDeg != null) {
      this.localDraft.pitchDeg = clamp(patch.pitchDeg, 5, 82);
      this.localDraft.angleDeg = this.localDraft.pitchDeg;
    } else if (patch.angleDeg != null) {
      const ang = clamp(patch.angleDeg, 5, 175);
      if (patch.yawDeg == null && ang > 90) {
        this.localDraft.yawDeg = 180;
        this.localDraft.pitchDeg = clamp(180 - ang, 5, 82);
      } else {
        this.localDraft.pitchDeg = clamp(ang, 5, 82);
      }
      this.localDraft.angleDeg = this.localDraft.pitchDeg;
    }
    if (patch.powerPct != null) this.localDraft.powerPct = clamp(patch.powerPct, 5, 100);
    this.localDraft.touched = true;

    if (!silentAudio) this.audio.playAimTick(this.localDraft.powerPct / 100);

    if (this.sessionKind === "online") {
      if (this.netClient) this.netClient.sendDraft(this.localDraft, false);
    } else if (this.sim) {
      this.sim.updateDraft(this.mySeat, this.localDraft, false);
    }

    if (fullHudRefresh) {
      this._refreshPlayingHud();
    } else {
      this.ui.updateDraftControlsInPlace(this.localDraft, maxFuel, this._isChargingShot);
    }
  }

  lockInLocalShot() {
    if (this.paused || this.playingVolley || !this.localDraft || this.localDraft.locked) return;
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!state || state.phase !== "planning" || !state.actingSeats?.includes(this.mySeat)) return;

    this.audio.unlock();
    this._lmbDown = false;
    this._isChargingShot = false;
    this.localDraft.touched = true;
    this.localDraft.locked = true;
    this.audio.playUiLock(true);

    if (this.sessionKind === "online") {
      if (this.netClient) this.netClient.sendDraft(this.localDraft, true);
      this._refreshPlayingHud();
      return;
    }

    if (!this.sim) return;
    const res = this.sim.updateDraft(this.mySeat, this.localDraft, true);
    if (res.allLocked || this.sessionKind === "tutorial") {
      this._executeLocalVolley("all_locked");
    }
  }

  _settleCareerGold(matchResult) {
    if (this.sessionKind !== "solo" && this.sessionKind !== "campaign" && this.sessionKind !== "contract") return null;
    if (!this.sim || !matchResult) return null;
    const me = this.sim.tanks[this.mySeat];
    const isDraw = matchResult.outcome === "draw";
    const won =
      !isDraw &&
      (matchResult.winnerSeat === this.mySeat ||
        (matchResult.winnerTeam != null && me && matchResult.winnerTeam === me.team));

    return this.profile.settleMatchOutcome({
      won,
      isDraw,
      difficulty: this.menuCfg.botDifficulty,
      turnsTaken: Math.max(1, this.sim.volleyIndex || 1),
      durationSec: Math.max(5, this.lastCompletedMatchDurationS || 45),
      damageDealt: me ? me.damageDealt || 0 : 0,
      directHits: me ? me.directHits || 0 : 0,
      kills: me ? me.kills || 0 : 0,
      cratesCollected: me ? me.cratesCollected || 0 : 0,
      depotsDestroyed: me ? me.depotsDestroyed || 0 : 0,
      campaignMission: this.activeCampaignOp,
      contract: this.activeContract,
    });
  }

  async _executeLocalVolley(reason = "all_locked") {
    if (!this.sim || this.playingVolley) return;
    const report = this.sim.resolveWindow(reason);
    if (!report) return;
    await this.playVolleyReport(report);
    if (this.sessionKind === "none") return;

    if (this.sessionKind === "tutorial") {
      const target = this.sim.tanks.find((t) => t.team === 1 && t.seat === (this.tutorialStep === 3 ? 2 : 1));
      const hitTarget = report.events.some(
        (ev) => ev.type === "impact" && ev.seat === 0 && ev.hits && ev.hits.some((h) => h.seat === target.seat)
      );
      if (!target.alive || hitTarget) {
        if (this.tutorialStep < 3) {
          this.ui.pushFeed(`Stage ${this.tutorialStep} cleared! Advancing…`, "#4ade80");
          await this._loadTutorialStep(this.tutorialStep + 1);
          return;
        } else {
          this.lastCompletedMatchDurationS = Math.round((performance.now() - this.matchStartWallMs) / 1000);
          this.profile.addGoldImmediate(100);
          this.audio.playMatchEnd(true);
          this.ui.showMatchEnd(
            {
              title: "PROVING GROUNDS COMPLETE!",
              subtitle: "Direct 3D aiming, Sniper Sight & cover-breaking mastered! +100G Graduation Bonus!",
              standings: this.sim.tanks.slice(0, 2).map((t) => ({
                seat: t.seat,
                name: t.name,
                hp: t.hp,
                damageDealt: t.damageDealt,
                kills: t.kills,
                colorHex: t.colorHex,
              })),
            },
            false,
            true,
            { won: true, delta: 100, balance: this.profile.gold, lines: [{ label: "Proving Grounds Graduation", gold: 100 }] }
          );
          return;
        }
      } else {
        if (this.tutorialStep === 3) {
          await this._loadTutorialStep(3);
          return;
        }
        this._enterLocalPlanningWindow();
        return;
      }
    }

    if (report.matchResult) {
      this.lastCompletedMatchDurationS = Math.round((performance.now() - this.matchStartWallMs) / 1000);
      const receipt = this._settleCareerGold(report.matchResult);
      this.audio.playMatchEnd(receipt ? receipt.won : report.matchResult.winnerSeat === this.mySeat);
      this.ui.showMatchEnd(report.matchResult, false, true, receipt);
    } else {
      this._enterLocalPlanningWindow();
    }
  }

  // ── Shared 3D Volley Playback Sequence ─────────────────────────────────────

  async playVolleyReport(report) {
    const epoch = this.matchEpoch;
    this.playingVolley = true;
    this._lmbDown = false;
    this._isChargingShot = false;
    this.lastTrace = null;
    this.audio.setSceneMood("action");
    const isDuelFollow =
      this.worldView.duelFollowCam &&
      report.launches.length === 1 &&
      (report.modeId === "solo" || report.modeId === "passplay" || report.modeId === "duel_classic");

    const curState = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    const tanksBySeat = new Map();
    if (curState && curState.tanks) {
      for (const t of curState.tanks) tanksBySeat.set(t.seat, { ...t });
    }

    this.worldView.updatePlanningGuides({
      mySeat: this.mySeat,
      simState: { phase: "resolving", crates: curState?.crates || [], fireZones: curState?.fireZones || [] },
      terrainField: this.visualTerrain,
    });

    for (const sk of report.skippedSeats || []) {
      const tk = tanksBySeat.get(sk.seat);
      if (tk) {
        const sp = this.worldView.worldToScreen(tk.x, tk.y + 3.4, tk.z || 0);
        this.ui.spawnFloatingText(sp, `SKIPPED (${sk.reason.toUpperCase()})`, "info");
      }
    }

    const movesToAnimate = (report.moves || []).filter((mv) => {
      if (
        mv.seat === this.mySeat &&
        this._droveLiveThisTurn &&
        (report.modeId === "solo" || report.modeId === "passplay")
      ) {
        const tk = tanksBySeat.get(mv.seat);
        const rig = this.worldView.tankRigs.get(mv.seat);
        if (tk) {
          tk.x = mv.endX;
          tk.y = mv.endY;
          tk.z = mv.endZ || 0;
          if (rig) rig.setState(tk);
        }
        return false;
      }
      return true;
    });

    if (movesToAnimate.length > 0) {
      this._refreshPlayingHud({
        simState: { ...(curState || {}), phase: "resolving" },
        localDraft: null,
        subPhaseLabel: "3D MANEUVERING",
        sniperActive: false,
      });

      const moveDur = 0.78;
      let elapsed = 0;
      while (elapsed < moveDur) {
        if (epoch !== this.matchEpoch) return;
        const stepDt = await this._nextAnimationStep();
        if (this.paused) continue;
        elapsed += stepDt;
        const u = clamp(elapsed / moveDur, 0, 1);
        for (const mv of movesToAnimate) {
          const rig = this.worldView.tankRigs.get(mv.seat);
          const tk = tanksBySeat.get(mv.seat);
          if (!rig || !tk) continue;
          const kf = sampleKeyframes3D(mv.keyframes, u);
          const dist = Math.hypot(kf.x - tk.x, kf.z - (tk.z || 0));
          tk.x = kf.x;
          tk.y = kf.y;
          tk.z = kf.z;
          tk.hullYaw = kf.hullYaw;
          tk.normal = kf.normal;
          rig.setState(tk);
          rig.spinWheels(dist);
          if (dist > 0.01) this.audio.playTreadStep(tk.x);
        }
      }
    }

    this._refreshPlayingHud({
      simState: { ...(curState || {}), phase: "resolving" },
      localDraft: null,
      subPhaseLabel: report.launches.length > 1 ? "SIMULTANEOUS 3D VOLLEY!" : "SHELL IN FLIGHT",
      sniperActive: false,
    });

    for (const launch of report.launches || []) {
      const tk = tanksBySeat.get(launch.seat);
      if (tk) {
        tk.aimYawDeg = launch.yawDeg;
        tk.aimPitchDeg = launch.pitchDeg;
        const rig = this.worldView.tankRigs.get(launch.seat);
        if (rig) rig.setState(tk);
      }
      const isOwn = launch.seat === this.mySeat;
      this.worldView.spawnLaunchFX(launch, tk);
      this.audio.playLaunch(launch.weaponId === "railgun" || launch.weaponId === "napalm" ? "buster" : launch.weaponId, launch.x, isOwn);
    }

    const sortedEvents = [...(report.events || [])].sort((a, b) => a.t - b.t);
    let evIdx = 0;
    let simT = 0;
    const totalFlightDur = Math.max(0.15, (report.duration || 0.15) + 0.02);
    const activeSlides = [];

    while (simT < totalFlightDur || activeSlides.length > 0) {
      if (epoch !== this.matchEpoch) return;
      const stepDt = await this._nextAnimationStep();
      if (this.paused) continue;
      simT += stepDt;

      let followCandidate = null;
      let pipCandidate = null;
      const multiShellVolley = (report.launches || []).length > 1;

      for (const proj of report.projectiles || []) {
        if (simT < proj.spawnTime) continue;
        if (simT > proj.endTime) {
          this.worldView.removeProjectileView(proj.id);
          continue;
        }
        const st = sampleTrajectory3D(proj.samples, simT);
        const tk = tanksBySeat.get(proj.ownerSeat);
        const isOwn = proj.ownerSeat === this.mySeat;
        this.worldView.updateProjectileView(proj, st.x, st.y, st.z, st.vx, st.vy, st.vz, tk, isOwn);

        if (isDuelFollow && !proj.isSubmunition) {
          followCandidate = { x: st.x, y: st.y, z: st.z, vx: st.vx, vz: st.vz, weight: 0.65 };
        }
        if (multiShellVolley && isOwn && !proj.isSubmunition) {
          pipCandidate = { x: st.x, y: st.y, z: st.z, vx: st.vx, vz: st.vz };
        }

        for (const target of tanksBySeat.values()) {
          if (!target.alive || target.seat === proj.ownerSeat) continue;
          const d = Math.hypot(st.x - target.x, st.y - target.y, st.z - (target.z || 0));
          if (d < 18 && st.vy < 0) {
            this.audio.playWhistle("standard", st.x, 1 - d / 18);
          }
        }
      }

      if (isDuelFollow && followCandidate) {
        this.worldView.setFollowFocus(followCandidate);
      }
      const hadPip = !!this.worldView.pipFocus;
      this.worldView.setPipFocus(pipCandidate);
      if (hadPip !== !!pipCandidate) {
        this._refreshPlayingHud({
          simState: { ...(curState || {}), phase: "resolving" },
          localDraft: null,
          subPhaseLabel: multiShellVolley ? "SIMULTANEOUS 3D VOLLEY!" : "SHELL IN FLIGHT",
          sniperActive: false,
        });
      }

      const flushUpTo = simT >= totalFlightDur ? Infinity : simT;
      while (evIdx < sortedEvents.length && sortedEvents[evIdx].t <= flushUpTo) {
        const ev = sortedEvents[evIdx++];
        if (ev.type === "split") {
          this.worldView.spawnSplitFX(ev.x, ev.y, ev.z || 0);
          this.audio.playSplit(ev.x);
        } else if (ev.type === "crate_pickup") {
          this.worldView.spawnCratePickupFX(ev.x, ev.y, ev.z || 0, ev.kind);
          const csp = this.worldView.worldToScreen(ev.x, ev.y + 2.4, ev.z || 0);
          this.ui.spawnFloatingText(csp, ev.label || "CRATE SECURED!", "info");
          if (ev.seat === this.mySeat && ev.gold) {
            this.profile.addGoldImmediate(ev.gold);
          }
          if (this.sim) this.worldView.syncSupplyCrates(this.sim.crates);
        } else if (ev.type === "structure_destroyed") {
          this.worldView.spawnStructureDestroyFX(ev.x, ev.y, ev.z || 0, ev.kind);
          if (this.sim) this.worldView.syncStructures(this.sim.structures);
          else if (report.structuresAfter) this.worldView.syncStructures(report.structuresAfter);
          const stSp = this.worldView.worldToScreen(ev.x, ev.y + 2.8, ev.z || 0);
          if (ev.kind === "fuel_depot") {
            this.ui.spawnFloatingText(stSp, "⛽ DEPOT CHAIN-REACTION!", "hit");
            if (ev.attackerSeat === this.mySeat) {
              this.ui.spawnMedal("FUEL DEPOT DETONATED!", "⛽", "crimson");
              this.audio.playRadioCallout("Fuel depot detonated!", this.settings.voiceCallouts !== false);
            }
          } else {
            this.ui.spawnFloatingText(stSp, `🏗 ${ev.kind.toUpperCase()} DESTROYED!`, "info");
          }
        } else if (ev.type === "hazard_damage") {
          const hsp = this.worldView.worldToScreen(ev.x, ev.y + 3.2, ev.z || 0);
          this.ui.spawnFloatingText(hsp, `🌋 -${ev.dmg} MAGMA MELT!`, "hit");
          if (ev.seat !== this.mySeat) {
            this.ui.spawnMedal("MAGMA MELTDOWN!", "🌋", "crimson");
          }
        } else if (ev.type === "impact") {
          const w = getWeapon(ev.weaponId === "fuel_explosion" ? "napalm" : ev.weaponId);
          if (this.visualTerrain) {
            const cRad = ev.crater?.radius ?? w.craterRadius;
            const cDep = ev.crater?.carveDepth ?? w.carveDepth;
            this.visualTerrain.carveCrater(ev.x, ev.y, ev.z || 0, cRad, cDep);
            this.worldView.updateTerrainGeometry(this.visualTerrain);
          }
          if (this.sim) {
            this.worldView.syncFireZones(this.sim.fireZones);
            this.worldView.syncStructures(this.sim.structures);
          }

          const myTank = tanksBySeat.get(this.mySeat);
          this.worldView.spawnImpactFX(ev, myTank);
          const sndWep = ev.weaponId === "railgun" || ev.weaponId === "napalm" || ev.isDepotChain ? "buster" : ev.weaponId;
          this.audio.playImpact(ev.impactType, sndWep, ev.x, ev.seat === this.mySeat);
          const viewerDist = myTank ? Math.hypot(ev.x - myTank.x, (ev.z || 0) - (myTank.z || 0)) : 45;
          this.audio.playDistanceDelayedBoom(ev.x, viewerDist, ev.isDepotChain ? 1.45 : 1.0);

          const shooterOrigin = tanksBySeat.get(ev.seat);
          const shotDistM = shooterOrigin ? Math.hypot(ev.x - shooterOrigin.x, (ev.z || 0) - (shooterOrigin.z || 0)) : 0;

          const sp = this.worldView.worldToScreen(ev.x, ev.y + 1.8, ev.z || 0);
          if (ev.hits && ev.hits.length > 0) {
            for (const h of ev.hits) {
              const target = tanksBySeat.get(h.seat);
              if (target) {
                target.hp = h.hpAfter;
                const tsp = this.worldView.worldToScreen(target.x, target.y + 3.4, target.z || 0);
                let tag = h.posthumous
                  ? `FROM THE GRAVE! -${h.dmg}`
                  : h.armorZone === "rear"
                  ? `💥 REAR ENGINE CRIT! -${h.dmg}`
                  : h.armorZone === "front"
                  ? `🛡 FRONT GLACIS GLANCE! -${h.dmg}`
                  : h.isDirect
                  ? shotDistM >= 85
                    ? `🎯 SNIPER HIT (${Math.round(shotDistM)}m)! -${h.dmg}`
                    : `DIRECT HIT! -${h.dmg}`
                  : `-${h.dmg} HP`;
                this.ui.spawnFloatingText(tsp, tag, h.armorZone === "front" ? "near" : "hit");

                if (h.armorZone === "front" && !h.isSelf) {
                  this.audio.playRicochet(target.x);
                  if (h.seat === this.mySeat) {
                    this.ui.spawnMedal("SLOPED ARMOR GLANCE (-18%)", "🛡", "cyan");
                  }
                } else if (h.armorZone === "rear" && !h.isSelf) {
                  this._hitStopRemaining = 0.045;
                  if (ev.seat === this.mySeat) {
                    this.ui.spawnMedal("REAR ARMOR CRIT 1.4x!", "💥", "crimson");
                    this.audio.playRadioCallout("Rear armor critical hit!", this.settings.voiceCallouts !== false);
                  }
                } else if (h.isDirect && !h.isSelf && ev.seat === this.mySeat) {
                  this._hitStopRemaining = 0.045;
                  this.ui.spawnMedal(shotDistM >= 85 ? "LONG-RANGE SNIPER!" : "DIRECT BULLSEYE!", "🎯", "");
                }

                if (h.vampHeal > 0 && shooterOrigin) {
                  const ssp = this.worldView.worldToScreen(shooterOrigin.x, shooterOrigin.y + 3.8, shooterOrigin.z || 0);
                  this.ui.spawnFloatingText(ssp, `🩸 +${h.vampHeal} VAMPIRIC SALVAGE!`, "near");
                }

                const shooterColor = tanksBySeat.get(ev.seat)?.colorHex || "#f59e0b";
                this.ui.pushFeed(
                  `${ev.attackerName} → ${h.name} (-${h.dmg} HP${h.armorZone === "rear" ? " REAR CRIT!" : h.isDirect ? " DIRECT!" : ""})`,
                  shooterColor
                );
              }
            }
          } else if (ev.nearMisses && ev.nearMisses.length > 0) {
            const nm = ev.nearMisses[0];
            if (nm.friendlyShielded) {
              this.ui.spawnFloatingText(sp, "ALLY SHIELDED (FF OFF)", "near");
            } else {
              this.ui.spawnFloatingText(sp, `NEAR MISS! (${nm.dist}m)`, "near");
            }
          }

          for (const sl of ev.slides || []) {
            this.audio.playTankSlide(sl.toX);
            activeSlides.push({ slide: sl, elapsed: 0, dur: 0.42 });
          }
        } else if (ev.type === "destroyed") {
          const target = tanksBySeat.get(ev.seat);
          if (target) {
            target.alive = false;
            const rig = this.worldView.tankRigs.get(ev.seat);
            if (rig) rig.setState(target);
            const dsp = this.worldView.worldToScreen(target.x, target.y + 3.8, target.z || 0);
            this.ui.spawnFloatingText(dsp, ev.ffaRepairNextVolley ? "HULL BREACHED!" : "💥 TANK DESTROYED!", "hit");
            if (ev.killerSeat === this.mySeat && ev.seat !== this.mySeat) {
              this._hitStopRemaining = 0.055;
              this.ui.spawnMedal(ev.lavaKill ? "VOLCANIC KNOCKOUT!" : "ENEMY HULL OBLITERATED!", "💀", "");
              this.audio.playRadioCallout("Target destroyed!", this.settings.voiceCallouts !== false);
            }
          }
        } else if (ev.type === "out_of_bounds") {
          const esp = this.worldView.worldToScreen(clamp(ev.x, -92, 92), 22, clamp(ev.z || 0, -80, 80));
          this.ui.spawnFloatingText(esp, "OUT OF ARENA", "info");
        }
      }

      for (let i = activeSlides.length - 1; i >= 0; i--) {
        const item = activeSlides[i];
        item.elapsed += stepDt;
        const u = clamp(item.elapsed / item.dur, 0, 1);
        const tk = tanksBySeat.get(item.slide.seat);
        const rig = this.worldView.tankRigs.get(item.slide.seat);
        if (tk && rig) {
          tk.x = lerp(item.slide.fromX, item.slide.toX, u);
          tk.z = lerp(item.slide.fromZ || 0, item.slide.toZ || 0, u);
          tk.y = this.visualTerrain
            ? this.visualTerrain.sampleHeight(tk.x, tk.z)
            : lerp(item.slide.fromY, item.slide.toY, u);
          tk.normal = this.visualTerrain ? this.visualTerrain.sampleNormal(tk.x, tk.z) : item.slide.normal;
          rig.setState(tk);
          rig.spinWheels(item.slide.slidMeters * stepDt * 2.2);
        }
        if (u >= 1) activeSlides.splice(i, 1);
      }
    }

    this.worldView.clearProjectiles();
    this.worldView.setFollowFocus(null);
    this.worldView.setPipFocus(null);

    if (report.tanksAfter) {
      this.worldView.syncTanksFromState(report.tanksAfter);
    }

    await this._waitUnpaused(0.75, epoch);
    if (epoch !== this.matchEpoch) return;

    const allowReplay = !(this.sessionKind === "tutorial" && this.tutorialStep < 3);
    if (allowReplay && report.matchResult && report.matchResult.winningShot) {
      await this._playWinningShotReplay(report, report.matchResult.winningShot, tanksBySeat, epoch);
    }

    this.playingVolley = false;
  }

  async _playWinningShotReplay(report, winShot, tanksBySeat, epoch) {
    const proj = (report.projectiles || []).find((p) => p.id === winShot.projId);
    if (!proj || !proj.samples || proj.samples.length < 2) return;

    this.replayActive = true;
    this.skipReplayFlag = false;
    this._refreshPlayingHud({
      simState: { ...(this.onlineSimState || this.sim?.getPublicState(this.mySeat) || {}), phase: "resolving" },
      localDraft: null,
      subPhaseLabel: "3D KILLCAM REPLAY",
      replayActive: true,
      sniperActive: false,
    });

    const startSimT = Math.max(proj.spawnTime, proj.endTime - 1.25);
    let curSimT = startSimT;
    const tk = tanksBySeat.get(proj.ownerSeat);

    while (curSimT < proj.endTime && !this.skipReplayFlag) {
      if (epoch !== this.matchEpoch) break;
      const dt = await this._nextAnimationStep();
      if (this.paused) continue;
      curSimT += dt * 0.55;
      const st = sampleTrajectory3D(proj.samples, Math.min(curSimT, proj.endTime));
      this.worldView.updateProjectileView(proj, st.x, st.y, st.z, st.vx, st.vy, st.vz, tk, true);
      this.worldView.setFollowFocus({ x: st.x, y: st.y, z: st.z, vx: st.vx, vz: st.vz, weight: 0.72 });
    }

    if (!this.skipReplayFlag && epoch === this.matchEpoch) {
      this.worldView.spawnImpactFX({
        x: winShot.impactX,
        y: winShot.impactY,
        z: winShot.impactZ || 0,
        weaponId: winShot.weaponId,
        impactType: "direct_hit",
        hits: [],
        nearMisses: [],
      });
      this.audio.playImpact("direct_hit", "buster", winShot.impactX, true);
      await this._waitUnpaused(0.55, epoch);
    }

    this.worldView.clearProjectiles();
    this.worldView.setFollowFocus(null);
    this.worldView.setPipFocus(null);
    this.replayActive = false;
  }

  _nextAnimationStep() {
    return new Promise((resolve) => {
      const t0 = performance.now();
      requestAnimationFrame(() => {
        const dt = Math.min(0.18, Math.max(0.004, (performance.now() - t0) / 1000));
        resolve(dt);
      });
    });
  }

  async _waitUnpaused(durationS, epoch) {
    let rem = durationS;
    while (rem > 0) {
      if (epoch !== this.matchEpoch) return;
      const dt = await this._nextAnimationStep();
      if (!this.paused) rem -= dt;
    }
  }

  // ── Online Private Room Networking ─────────────────────────────────────────

  async _connectOnlineRoom({ mode, code, name }) {
    this.audio.unlock();
    try {
      const { OnlineRoomClient } = await import("./net/ck_net.js");
      if (this.netClient) this.netClient.leave();
      this.netClient = new OnlineRoomClient({
        playerName: name,
        onLobby: (lobbyState, myPeerId) => {
          this.sessionKind = "online";
          this.onlineRoomCode = lobbyState.roomCode;
          this.ui.clearTags();
          this.ui.showRoomLobby(lobbyState, myPeerId);
        },
        onMatchStart: async (snapshot, mySeat) => {
          const epoch = ++this.matchEpoch;
          this.sessionKind = "online";
          this.worldView.setMenuShowcase(false);
          this.worldView.cycleCameraPreset("chase");
          this.audio.setSceneMood("planning");
          this.onlineRoomCode = this.netClient ? this.netClient.roomCode : this.onlineRoomCode;
          this._lastOnlineTurn = 0;
          this.localDraft = null;
          this.paused = false;
          this.playingVolley = false;
          this.replayActive = false;
          this.tutorialBanner = "";
          this.ui.clearFeed();
          this.matchStartWallMs = performance.now();
          this.mySeat = mySeat;
          this.onlineSimState = snapshot;

          const myTank = snapshot.tanks && snapshot.tanks[mySeat];
          this.worldView.setFocusSeat(mySeat, myTank ? myTank.aimYawDeg : 0);

          this.visualTerrain = new TerrainField(snapshot.arenaId, snapshot.seed);
          if (snapshot.terrain) this.visualTerrain.loadSnapshot(snapshot.terrain);
          await this.worldView.loadMatchScene(this.visualTerrain, snapshot.tanks);
          if (epoch !== this.matchEpoch) return;

          this._syncOnlinePlanningState(snapshot);
        },
        onStateSync: (state, secsLeft) => {
          this.onlineSimState = state;
          if (secsLeft != null) this.planTimeLeft = secsLeft;
          if (state.terrain && this.visualTerrain) {
            this.visualTerrain.loadSnapshot(state.terrain);
            this.worldView.updateTerrainGeometry(this.visualTerrain);
            this.worldView.syncTanksFromState(state.tanks, this.mySeat);
          }
          if (!this.playingVolley && !this.paused && state.phase === "planning") {
            this._syncOnlinePlanningState(state, secsLeft);
          }
        },
        onTickClock: (secsLeft) => {
          this.planTimeLeft = secsLeft;
          if (!this.playingVolley && !this.paused) this.ui.updateClockOnly(secsLeft);
        },
        onPingEvent: (ping) => {
          if (this.onlineSimState) {
            this.onlineSimState.pings = (this.onlineSimState.pings || [])
              .filter((p) => p.fromSeat !== ping.fromSeat)
              .concat([ping]);
          }
          this.audio.playPing(ping.x);
        },
        onVolleyReport: async (report, nextState, secsLeft) => {
          await this.playVolleyReport(report);
          if (this.sessionKind !== "online") return;
          if (report.matchResult) {
            this.lastCompletedMatchDurationS = Math.round((performance.now() - this.matchStartWallMs) / 1000);
            this.onlineSimState = nextState || {
              ...(this.onlineSimState || {}),
              phase: "ended",
              result: report.matchResult,
            };
            this.audio.playMatchEnd(
              report.matchResult.winnerSeat === this.mySeat ||
                report.matchResult.winnerTeam === this.onlineSimState?.tanks?.[this.mySeat]?.team
            );
            this.ui.showMatchEnd(report.matchResult, true, this.netClient ? this.netClient.isHost() : false, null);
          } else if (nextState) {
            this.onlineSimState = nextState;
            this.planTimeLeft = secsLeft != null ? secsLeft : 15;
            this._syncOnlinePlanningState(nextState, this.planTimeLeft);
          }
        },
        onMatchEnded: (result) => {
          if (!this.playingVolley) {
            this.ui.showMatchEnd(result, true, this.netClient ? this.netClient.isHost() : false, null);
          }
        },
        onRematchVotes: (count, needed) => {
          const btn = document.getElementById("ck-end-rematch");
          if (btn && (!this.netClient || !this.netClient.isHost())) {
            btn.textContent = `REMATCH VOTED (${count}/${needed})`;
          }
        },
        onError: (msg, failedCode) => {
          if (failedCode) {
            this.ui.showInviteJoinPrompt(failedCode, name, msg);
          } else {
            this.ui.showMainMenu(this.menuCfg, this.profile);
          }
        },
      });

      if (mode === "create") {
        await this.netClient.createRoom();
      } else {
        await this.netClient.joinRoom(code);
      }
    } catch (e) {
      this.ui.showInviteJoinPrompt(code || "ROOM", name, (e && e.message) || "Online room service unavailable");
    }
  }

  _syncOnlinePlanningState(state, secsLeft) {
    this.audio.setWindAmbience(state.windVec ? state.windVec.speed : state.wind);
    this.audio.setSceneMood("planning");
    const serverDraft = state.drafts && state.drafts[this.mySeat];
    const isNewWindow = !this._lastOnlineTurn || this._lastOnlineTurn !== state.turnNumber;
    this._lastOnlineTurn = state.turnNumber;

    const me = state.tanks && state.tanks[this.mySeat];
    if (isNewWindow || !this.localDraft) {
      this._droveLiveThisTurn = false;
      this._lmbDown = false;
      this._isChargingShot = false;
      this.lastTrace = null;
      this._hudEnteredAtMs = performance.now();

      const defaultEnemy = this._findDefaultEnemyTarget(state.tanks, this.mySeat);
      const faceEnemyYaw =
        me && defaultEnemy
          ? wrapDeg360((Math.atan2((defaultEnemy.z || 0) - (me.z || 0), defaultEnemy.x - me.x) * 180) / Math.PI)
          : me
          ? me.aimYawDeg
          : 0;

      if (me && me.alive && state.actingSeats.includes(this.mySeat)) {
        this.worldView.setFocusSeat(this.mySeat, faceEnemyYaw);
      }
      this.localDraft =
        serverDraft && serverDraft.yawDeg != null
          ? { ...serverDraft }
          : {
              seat: this.mySeat,
              moveDeltaX: 0,
              moveDeltaZ: 0,
              hullYaw: me ? me.hullYaw || 0 : 0,
              waypoints: me ? [{ x: me.x, z: me.z || 0, hullYaw: me.hullYaw || 0 }] : [],
              weaponId: "standard",
              yawDeg: faceEnemyYaw,
              pitchDeg: 28,
              powerPct: 76,
              touched: false,
              locked: !!(serverDraft && serverDraft.locked),
            };
      if (!this.localDraft.locked) this._sanitizeDraftWeapon(me);
    } else if (serverDraft && serverDraft.locked) {
      this.localDraft.locked = true;
    }

    if (secsLeft != null) this.planTimeLeft = secsLeft;
    this.ui.screen = "playing";
    this._refreshPlayingHud({ simState: state });
  }

  pause() {
    if (
      this.sessionKind === "none" ||
      this.ui.screen === "lobby" ||
      this.ui.screen === "ended" ||
      this.ui.screen === "armory" ||
      this.ui.screen === "campaign"
    )
      return;
    if (this.paused) return;
    this.paused = true;
    this._togglePointerLock(true);
    this._lmbDown = false;
    this._isChargingShot = false;
    this.ui.confirmingForfeit = false;
    this.ui.showPauseMenu();
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this._hudEnteredAtMs = performance.now();
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (state) {
      this.ui.screen = "playing";
      this._refreshPlayingHud();
    } else {
      this.ui.showMainMenu(this.menuCfg, this.profile);
    }
  }

  togglePause() {
    if (this.paused) this.resume();
    else this.pause();
  }

  forfeitCurrentMatch() {
    this.paused = false;
    this.matchEpoch++;
    this.playingVolley = false;
    this.worldView.clearProjectiles();

    if (this.sessionKind === "online" && this.netClient) {
      this.netClient.sendForfeit();
      return;
    }
    if (this.sim) {
      const res = this.sim.forfeitSeat(this.mySeat);
      const receipt = this._settleCareerGold(res);
      this.ui.showMatchEnd(res, false, true, receipt);
    } else {
      this.returnToMainMenu();
    }
  }

  triggerRematch() {
    if (this.sessionKind === "online" && this.netClient) {
      this.netClient.requestRematch();
      return;
    }
    if (this.sessionKind === "contract" && this.activeContract) {
      this.startMutatorContract(this.activeContract.id);
    } else if (this.sessionKind === "campaign" && this.activeCampaignOp) {
      this.startCampaignOperation(this.activeCampaignOp.id);
    } else if (this.sessionKind === "passplay") {
      this.startPassPlayMatch({ arenaId: this.menuCfg.arenaId });
    } else if (this.sessionKind === "tutorial") {
      this.startTutorial();
    } else {
      this.startSoloMatch({
        playerName: this.menuCfg.playerName,
        difficulty: this.menuCfg.botDifficulty,
        arenaId: this.menuCfg.arenaId,
        modeId: this.menuCfg.soloModeId,
      });
    }
  }

  returnToMainMenu() {
    this.matchEpoch++;
    this._togglePointerLock(true);
    this.sessionKind = "none";
    this.activeCampaignOp = null;
    this.activeContract = null;
    this.paused = false;
    this.playingVolley = false;
    this.sim = null;
    this.onlineSimState = null;
    this.lastTrace = null;
    this.worldView.clearProjectiles();
    this.ui.clearTags();
    this._loadMenuDiorama(this.menuCfg.arenaId, false);
    this.ui.showMainMenu(this.menuCfg, this.profile);
  }

  // ── Per-Frame Loop: Direct 3D Mouse Aim, Hold-to-Charge & Live WASD ────────

  _update(dt) {
    this.audio.nextFrame();

    // 45ms AAA Hit-Stop Impact Freeze on Direct Hits & Rear Crits!
    let effDt = dt;
    if (this._hitStopRemaining > 0) {
      this._hitStopRemaining = Math.max(0, this._hitStopRemaining - dt);
      effDt = 0.0008;
    }

    if (!this.paused && !this.playingVolley) {
      this._stepLive3DControls(effDt);

      if (
        (this.sessionKind === "solo" ||
          this.sessionKind === "campaign" ||
          this.sessionKind === "contract" ||
          this.sessionKind === "passplay") &&
        this.sim &&
        this.sim.phase === "planning"
      ) {
        const actingTank = this.sim.tanks[this.mySeat];
        if (actingTank && actingTank.kind === "human" && this.sim.actingSeats().includes(this.mySeat)) {
          this.planTimeLeft -= effDt;
          const ceilSec = Math.max(0, Math.ceil(this.planTimeLeft));
          if (ceilSec <= 4 && ceilSec >= 1 && ceilSec !== this._lastClockBeepSec) {
            this._lastClockBeepSec = ceilSec;
            this.audio.playCountdownTick(ceilSec <= 2);
          }
          this.ui.updateClockOnly(Math.max(0, this.planTimeLeft));
          if (this.planTimeLeft <= 0) {
            this._executeLocalVolley("timeout");
          }
        }
      }
    }

    const activeState = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);

    if (activeState && this.visualTerrain && !this.playingVolley) {
      this.lastTrace = this.worldView.updatePlanningGuides({
        mySeat: this.mySeat,
        simState: activeState,
        terrainField: this.visualTerrain,
        localDraft: this.localDraft,
      });
    } else {
      this.lastTrace = null;
    }

    this.worldView.renderFrame(effDt, activeState ? activeState.tanks : null);

    if (activeState && (this.ui.screen === "playing" || this.ui.screen === "paused")) {
      const me = activeState.tanks && activeState.tanks[this.mySeat];
      const showAim =
        !this.playingVolley &&
        activeState.phase === "planning" &&
        me &&
        me.alive &&
        activeState.actingSeats &&
        activeState.actingSeats.includes(this.mySeat) &&
        this.localDraft &&
        !this.localDraft.locked;

      const rx = showAim ? me.x + (this.localDraft.moveDeltaX || 0) : me ? me.x : 0;
      const rz = showAim ? (me.z || 0) + (this.localDraft.moveDeltaZ || 0) : me ? me.z || 0 : 0;
      const ry = showAim && this.visualTerrain ? this.visualTerrain.sampleHeight(rx, rz) : me ? me.y : 0;

      const myLiveOverride = showAim
        ? { seat: this.mySeat, x: rx, y: ry, z: rz, yawDeg: this.localDraft.yawDeg }
        : me
        ? { seat: this.mySeat, x: me.x, y: me.y, z: me.z || 0, yawDeg: me.aimYawDeg }
        : null;

      this.ui.updateWorldTags(
        activeState.tanks,
        activeState.drafts,
        activeState.actingSeats,
        this.worldView,
        !this.playingVolley && activeState.phase === "planning",
        showAim ? this.lastTrace : null,
        myLiveOverride,
        activeState.crates || [],
        this._isChargingShot,
        activeState.structures || []
      );
    }
  }

  _aimFromScreenCursor(clientX, clientY) {
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!state || state.phase !== "planning" || !this.localDraft || this.localDraft.locked) return;
    const me = state.tanks[this.mySeat];
    if (!me || !me.alive || !state.actingSeats.includes(this.mySeat)) return;

    const originX = me.x + (this.localDraft.moveDeltaX || 0);
    const originZ = (me.z || 0) + (this.localDraft.moveDeltaZ || 0);
    const originY = this.visualTerrain ? this.visualTerrain.sampleHeight(originX, originZ) : me.y;

    const ray = this.worldView.getScreenAimRay(clientX, clientY);
    this._pointerNdcX = ray.ndcX;

    // When zoomed back surveying the full platform, aim 1:1 directly at the 3D terrain point under your cursor!
    if (this.worldView.camZoomScale >= 2.2 || this.worldView.cameraPresetId === "tactical") {
      const pt = this.worldView.screenToTerrainPoint(clientX, clientY);
      const dx = pt.x - originX;
      const dz = pt.z - originZ;
      const dist = Math.hypot(dx, dz);
      if (dist > 2.0) {
        const yawDeg = Math.round(wrapDeg360((Math.atan2(dz, dx) * 180) / Math.PI) * 10) / 10;
        const elevGain = Math.max(0, (pt.y - originY) * 0.45);
        const pitchDeg = Math.round(clamp(18 + (dist / 155) * 30 + elevGain, 10, 66) * 10) / 10;
        this.applyLocalDraftPatch({ yawDeg, pitchDeg }, false, true);
      }
      return;
    }

    const solved = solveMouseRayAim3D({ x: originX, y: originY, z: originZ }, ray.origin, ray.dir);

    this.applyLocalDraftPatch(
      {
        yawDeg: solved.yawDeg,
        pitchDeg: solved.pitchDeg,
      },
      false,
      true
    );
  }

  _bindGameplayInputs() {
    const canvas = this.worldView.renderer.domElement;

    document.addEventListener("pointerlockchange", () => {
      const locked = document.pointerLockElement === canvas;
      if (this._pointerLocked !== locked) {
        this._pointerLocked = locked;
        this._refreshPlayingHud();
      }
    });

    // 1. Direct 3D Mouse Aiming + Optional [Tab] Pointer-Lock Shooter Mouselook!
    canvas.addEventListener("pointermove", (e) => {
      if (this._pointerLocked) {
        if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
        const mx = e.movementX || 0;
        const my = e.movementY || 0;
        if (mx === 0 && my === 0) return;
        this.worldView.camChaseYaw += mx * 0.0028;
        this.worldView.camManualOrbit = false;
        if (this.localDraft && !this.localDraft.locked) {
          const nextYaw = wrapDeg360((this.worldView.camChaseYaw * 180) / Math.PI);
          const nextPitch = clamp((this.localDraft.pitchDeg ?? 28) - my * 0.14, 6, 74);
          this.applyLocalDraftPatch({ yawDeg: nextYaw, pitchDeg: nextPitch }, false, true);
        }
        return;
      }

      const prev = this._lastPointerClient;
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (prev && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 1.2) return;
      if (e.buttons === 2 || e.buttons === 4) {
        this._pointerNdcX = 0;
        return;
      }
      if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
      this._aimFromScreenCursor(e.clientX, e.clientY);
    });

    canvas.addEventListener("pointerleave", () => {
      this._pointerNdcX = 0;
    });

    // 2. Tap Left-Click = Instant Fire | Hold Left-Click = Charge Power & Release to Fire!
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button === 2 && this._lmbDown) {
        // Right-click while holding cancels power charge!
        this._lmbDown = false;
        this._isChargingShot = false;
        this.ui.updateDraftControlsInPlace(this.localDraft, MAX_FUEL_MOVE, false);
        return;
      }
      if (e.button !== 0 || this.paused || this.playingVolley) return;
      if (this.ui.screen !== "playing") return;
      if (performance.now() - this._hudEnteredAtMs < 220) return;
      this.audio.unlock();

      const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
      if (!state || state.phase !== "planning") return;

      if (this.pingArmed) {
        this.pingArmed = false;
        const wp = this.worldView.screenToTerrainPoint(e.clientX, e.clientY);
        this._sendPingAt(wp.x, wp.y, wp.z);
        return;
      }

      if (!this.localDraft || this.localDraft.locked) return;
      if (!this._pointerLocked) {
        this._aimFromScreenCursor(e.clientX, e.clientY);
      }
      this._lmbDown = true;
      this._lmbDownAtMs = performance.now();
      this._isChargingShot = false;
      this._chargeDir = 1;
    });

    window.addEventListener("pointerup", (e) => {
      if (e.button !== 0 || !this._lmbDown) return;
      this._lmbDown = false;
      this._isChargingShot = false;
      if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
      if (!this.localDraft || this.localDraft.locked) return;
      this.lockInLocalShot();
    });

    window.addEventListener("keydown", (e) => {
      const tag = (e.target && e.target.tagName) || "";
      if (tag === "INPUT" || tag === "SELECT" || tag === "TEXTAREA") return;

      if (e.key === "Escape") {
        e.preventDefault();
        if (this.ui.screen === "armory" || this.ui.screen === "campaign") {
          this.returnToMainMenu();
          return;
        }
        if (this.sessionKind !== "none" && (this.ui.screen === "playing" || this.ui.screen === "paused")) {
          this.togglePause();
        }
        return;
      }

      if (this.replayActive && (e.code === "Space" || e.key === "Enter")) {
        e.preventDefault();
        this.skipReplayFlag = true;
        return;
      }

      if (this.ui.screen !== "playing" || this.paused) return;

      if (e.key === "Tab" && !e.repeat) {
        e.preventDefault();
        this._togglePointerLock();
        return;
      }

      if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && !e.repeat) {
        this._toggleSniperSight();
        return;
      }

      if (e.key.toLowerCase() === "m") {
        this._toggleFullMapZoom();
        return;
      }

      if (e.key === "-" || e.key === "_") {
        this.worldView.zoomByStep(1.5);
        this._refreshPlayingHud();
        return;
      }

      if (e.key === "=" || e.key === "+") {
        this.worldView.zoomByStep(-1.5);
        this._refreshPlayingHud();
        return;
      }

      if (e.key.toLowerCase() === "c") {
        const yaw = this.localDraft ? this.localDraft.yawDeg : null;
        this.worldView.resetCameraOffset(yaw);
        this.audio.playUiClick();
        this._refreshPlayingHud();
        return;
      }

      if (e.key.toLowerCase() === "v") {
        this._cycleCameraPreset();
        return;
      }

      if (this.playingVolley) return;

      if (e.key.toLowerCase() === "r") {
        this.resetLocalMove();
        return;
      }

      if (e.key.toLowerCase() === "h") {
        this.activateFieldKit("repair");
        return;
      }

      if (e.key.toLowerCase() === "f") {
        this.activateFieldKit("shield");
        return;
      }

      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        this.lockInLocalShot();
        return;
      }

      if (["1", "2", "3", "4", "5"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        const wid = WEAPON_ORDER[idx];
        const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
        const isCareer = this.sessionKind === "solo" || this.sessionKind === "campaign";
        const unlocked = !isCareer || getWeapon(wid).unlockCost === 0 || this.profile.isWeaponUnlocked(wid);
        if (wid && unlocked && getWeapon(wid).stage <= (state?.stageCap || this.stageCap)) {
          this.applyLocalDraftPatch({ weaponId: wid }, true);
        }
        return;
      }

      if (e.key.toLowerCase() === "g") {
        const ptr = this._lastPointerClient || { x: window.innerWidth * 0.5, y: window.innerHeight * 0.45 };
        const wp = this.worldView.screenToTerrainPoint(ptr.x, ptr.y);
        this._sendPingAt(wp.x, wp.y, wp.z);
        return;
      }

      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(e.key)) {
        e.preventDefault();
      }
      this._keysDown.add(e.code);
    });

    window.addEventListener("keyup", (e) => {
      this._keysDown.delete(e.code);
    });
  }

  _stepLive3DControls(dt) {
    if (this.ui.screen !== "playing") return;

    // 1. Smooth 360° Camera Orbit with `Q / E`, `← / →`, OR gentle screen-edge cursor turn!
    let camYawDelta = 0;
    if (this._keysDown.has("KeyQ") || this._keysDown.has("ArrowLeft")) camYawDelta -= 1.65 * dt;
    if (this._keysDown.has("KeyE") || this._keysDown.has("ArrowRight")) camYawDelta += 1.65 * dt;
    if (
      camYawDelta === 0 &&
      Math.abs(this._pointerNdcX) > 0.78 &&
      this.worldView.cameraPresetId !== "tactical" &&
      this.worldView.camZoomScale < 2.2
    ) {
      const edgeExcess = (Math.abs(this._pointerNdcX) - 0.78) / 0.22;
      camYawDelta = Math.sign(this._pointerNdcX) * edgeExcess * 0.95 * dt;
    }
    if (camYawDelta !== 0) {
      if (this.worldView.cameraPresetId === "tactical") {
        this.worldView.camTacticalYaw += camYawDelta;
      } else {
        this.worldView.camManualOrbit = true;
        this.worldView.camChaseYaw += camYawDelta;
        if (this._lastPointerClient) {
          this._aimFromScreenCursor(this._lastPointerClient.x, this._lastPointerClient.y);
        }
      }
    }

    if (!this.localDraft || this.localDraft.locked || !this.visualTerrain) return;
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    const me = state?.tanks?.[this.mySeat];
    if (!me || !me.alive || !state.actingSeats.includes(this.mySeat)) return;

    // 2. Hold-Left-Click Power Charge (`>= 180ms` hold smoothly sweeps Power 25%..100%)!
    if (this._lmbDown && performance.now() - this._lmbDownAtMs >= 180) {
      if (!this._isChargingShot) {
        this._isChargingShot = true;
        this.localDraft.powerPct = 28;
        this._chargeDir = 1;
      } else {
        let nextP = (this.localDraft.powerPct || 50) + this._chargeDir * 72 * dt;
        if (nextP >= 100) {
          nextP = 100;
          this._chargeDir = -1;
        } else if (nextP <= 22) {
          nextP = 22;
          this._chargeDir = 1;
        }
        this.applyLocalDraftPatch({ powerPct: nextP }, false, false);
      }
    }

    // 3. Live Camera-Relative WASD 3D Free-Roam Driving + Live Supply Crate Pickups!
    let inFwd = 0;
    let inRight = 0;
    if (this._keysDown.has("KeyW")) inFwd += 1;
    if (this._keysDown.has("KeyS")) inFwd -= 1;
    if (this._keysDown.has("KeyD")) inRight += 1;
    if (this._keysDown.has("KeyA")) inRight -= 1;

    if (inFwd !== 0 || inRight !== 0) {
      const basis = this.worldView.getCameraPlanarBasis();
      let mvX = basis.fwdX * inFwd + basis.rightX * inRight;
      let mvZ = basis.fwdZ * inFwd + basis.rightZ * inRight;
      const mvLen = Math.hypot(mvX, mvZ) || 1;
      mvX /= mvLen;
      mvZ /= mvLen;

      const maxFuel = me.fuelMax || MAX_FUEL_MOVE;
      const maxClimb = MAX_CLIMB_SLOPE + (me.climbBonus || 0);
      const driveSpeed = (me.chassis === "specter" ? 19.5 : me.chassis === "colossus" ? 11.8 : 15.2) * dt;
      const curX = me.x + (this.localDraft.moveDeltaX || 0);
      const curZ = (me.z || 0) + (this.localDraft.moveDeltaZ || 0);

      let candX = clamp(curX + mvX * driveSpeed, this.visualTerrain.xMin + 5, this.visualTerrain.xMax - 5);
      let candZ = clamp(curZ + mvZ * driveSpeed, this.visualTerrain.zMin + 5, this.visualTerrain.zMax - 5);

      let newDx = candX - me.x;
      let newDz = candZ - (me.z || 0);
      const radDist = Math.hypot(newDx, newDz);
      if (radDist > maxFuel) {
        const s = maxFuel / radDist;
        newDx *= s;
        newDz *= s;
        candX = me.x + newDx;
        candZ = (me.z || 0) + newDz;
      }

      const stepDist = Math.hypot(candX - curX, candZ - curZ);
      if (stepDist > 1e-4) {
        const curY = this.visualTerrain.sampleHeight(curX, curZ);
        const candY = this.visualTerrain.sampleHeight(candX, candZ);
        const grade = (candY - curY) / stepDist;
        const blockedByTank = state.tanks.some(
          (o) => o.seat !== this.mySeat && o.alive && Math.hypot(o.x - candX, (o.z || 0) - candZ) < MIN_TANK_SEP
        );

        if (grade <= maxClimb && !blockedByTank) {
          const targetHullYaw = Math.atan2(mvZ, mvX);
          const curHull = this.localDraft.hullYaw != null ? this.localDraft.hullYaw : me.hullYaw || 0;
          const nextHullYaw = curHull + shortestAngleRad(curHull, targetHullYaw) * Math.min(1, dt * 11);

          const wps = Array.isArray(this.localDraft.waypoints)
            ? [...this.localDraft.waypoints]
            : [{ x: me.x, z: me.z || 0, hullYaw: me.hullYaw || 0 }];
          const lastWp = wps[wps.length - 1];
          if (!lastWp || Math.hypot(candX - lastWp.x, candZ - lastWp.z) >= 2.2) {
            if (wps.length >= 22) wps.splice(1, 1);
            wps.push({ x: candX, z: candZ, hullYaw: nextHullYaw });
          }

          this._droveLiveThisTurn = true;
          const myRig = this.worldView.tankRigs.get(this.mySeat);
          if (myRig) myRig.spinWheels(stepDist);
          this.audio.playTreadStep(candX);

          this._dustAccum += stepDist;
          if (this._dustAccum > 0.9) {
            this._dustAccum = 0;
            this.worldView.spawnDriveDust(candX, candY, candZ);
          }

          // Check live 3D Supply Crate pickup while driving!
          if (this.sim && (this.sessionKind === "solo" || this.sessionKind === "campaign" || this.sessionKind === "contract")) {
            const picked = this.sim.checkLiveCratePickup(this.mySeat, candX, candZ);
            if (picked) {
              this.audio.playUiLock(true);
              this.worldView.spawnCratePickupFX(picked.x, picked.y, picked.z, picked.kind);
              this.worldView.syncSupplyCrates(this.sim.crates);
              if (picked.gold) this.profile.addGoldImmediate(picked.gold);
              const sp = this.worldView.worldToScreen(candX, candY + 3.4, candZ);
              this.ui.spawnFloatingText(sp, picked.label, "info");
              this._refreshPlayingHud();
            }
          }

          this.applyLocalDraftPatch(
            {
              moveDeltaX: newDx,
              moveDeltaZ: newDz,
              hullYaw: nextHullYaw,
              waypoints: wps,
            },
            false,
            true
          );

          if (this._lastPointerClient) {
            this._aimFromScreenCursor(this._lastPointerClient.x, this._lastPointerClient.y);
          }
        }
      }
    }

    // 4. Optional keyboard fine-tuning (`↑ / ↓` Elevation, `Z / X` Power)
    let dPitch = 0;
    let dPower = 0;
    if (this._keysDown.has("ArrowUp")) dPitch += 36 * dt;
    if (this._keysDown.has("ArrowDown")) dPitch -= 36 * dt;
    if (this._keysDown.has("KeyX")) dPower += 42 * dt;
    if (this._keysDown.has("KeyZ")) dPower -= 42 * dt;

    if (dPitch !== 0 || dPower !== 0) {
      this.applyLocalDraftPatch({
        pitchDeg: (this.localDraft.pitchDeg ?? 28) + dPitch,
        powerPct: (this.localDraft.powerPct ?? 76) + dPower,
      });
    }
  }

  _sendPingAt(wx, wy, wz = 0) {
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!state) return;
    const yClamped = this.visualTerrain ? Math.max(wy, this.visualTerrain.sampleHeight(wx, wz)) : wy;
    if (this.sessionKind === "online" && this.netClient) {
      this.netClient.sendPing(wx, yClamped, wz);
    } else if (this.sim) {
      const p = this.sim.addTeamPing(this.mySeat, wx, yClamped, wz);
      if (p) this.audio.playPing(p.x);
    }
  }

  _installPlatformHooks() {
    window.__PAUSE__ = {
      pause: () => this.pause(),
      resume: () => this.resume(),
      toggle: () => this.togglePause(),
    };

    window.FFG = window.FFG || {};
    window.FFG.applyQuality = (q) => {
      this.settings.quality = q;
      saveSettings(this.settings);
      this.worldView.applyQuality(q);
    };

    const testApi = {
      app: this,
      getState: () => ({
        screen: this.ui.screen,
        sessionKind: this.sessionKind,
        paused: this.paused,
        playingVolley: this.playingVolley,
        replayActive: this.replayActive,
        mySeat: this.mySeat,
        roomCode: this.onlineRoomCode,
        tutorialStep: this.tutorialStep,
        planTimeLeft: Math.round(this.planTimeLeft * 10) / 10,
        sniperActive: this.worldView.cameraPresetId === "gunner",
        pointerLocked: this._pointerLocked,
        gold: this.profile.gold,
        equippedClass: this.profile.data.equippedClass || "bastion",
        unlockedClasses: [...(this.profile.data.unlockedClasses || ["bastion"])],
        perks: [...(this.profile.data.unlockedPerks || [])],
        activeContract: this.activeContract ? this.activeContract.id : null,
        upgrades: { ...this.profile.data.upgrades },
        unlockedWeapons: [...this.profile.data.unlockedWeapons],
        lastTrace: this.lastTrace,
        localDraft: this.localDraft ? { ...this.localDraft } : null,
        sim: this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat) || null,
        visualTerrainHash: this.visualTerrain ? this.visualTerrain.hash() : null,
        lastMatchDurationS: this.lastCompletedMatchDurationS,
      }),
      startSolo: (opts) => this.startSoloMatch(opts),
      startCampaignOp: (opId) => this.startCampaignOperation(opId),
      startContract: (ctId) => this.startMutatorContract(ctId),
      selectTankClass: (classId) => {
        const res = this.profile.buyOrEquipClass(classId);
        if (res.ok && this.ui.screen === "armory") {
          this._rebuildShowcasePlayerTank();
          this.ui.showArmory(this.profile, `${TANK_CLASSES[classId]?.name || classId} equipped!`);
        }
        return res;
      },
      buyPerk: (perkId) => {
        const res = this.profile.buyPerk(perkId);
        if (res.ok && this.ui.screen === "armory") {
          this.ui.showArmory(this.profile, "Perk activated!");
        }
        return res;
      },
      openArmory: () => this.openArmory(),
      openCampaign: () => this.openCampaign(),
      startPassPlay: (opts) => this.startPassPlayMatch(opts),
      startTutorial: () => this.startTutorial(),
      setDraft: (patch) => this.applyLocalDraftPatch(patch, true),
      toggleSniper: () => this._toggleSniperSight(),
      lockIn: () => this.lockInLocalShot(),
      skipReplay: () => {
        this.skipReplayFlag = true;
      },
      setQuality: (q) => {
        this.settings.quality = q;
        this.worldView.applyQuality(q);
      },
      getPerf: () => this.worldView.getPerfMetrics(),
      resetPerf: () => this.worldView.resetPerfMetrics(),
      getAudioStats: () => this.audio.getStats(),
    };

    window.__CK__ = testApi;
    window.__FFG3D__ = { __test: testApi };
  }
}

function sampleKeyframes3D(kfs, frac) {
  if (!kfs || !kfs.length) return { x: 0, y: 15, z: 0, hullYaw: 0, normal: { nx: 0, ny: 1, nz: 0 } };
  if (frac <= kfs[0].frac) return kfs[0];
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i];
    const b = kfs[i + 1];
    if (frac <= b.frac) {
      const u = (frac - a.frac) / Math.max(1e-5, b.frac - a.frac);
      return {
        x: lerp(a.x, b.x, u),
        y: lerp(a.y, b.y, u),
        z: lerp(a.z || 0, b.z || 0, u),
        hullYaw: (a.hullYaw || 0) + shortestAngleRad(a.hullYaw || 0, b.hullYaw || 0) * u,
        normal: b.normal || a.normal,
      };
    }
  }
  return kfs[kfs.length - 1];
}

function sampleTrajectory3D(samples, t) {
  if (!samples || !samples.length) return { x: 0, y: 20, z: 0, vx: 1, vy: 0, vz: 0 };
  if (samples.length === 1 || t <= samples[0].t) {
    const b = samples[Math.min(1, samples.length - 1)];
    const a = samples[0];
    const dt = Math.max(1e-4, b.t - a.t);
    return {
      x: a.x,
      y: a.y,
      z: a.z || 0,
      vx: (b.x - a.x) / dt,
      vy: (b.y - a.y) / dt,
      vz: ((b.z || 0) - (a.z || 0)) / dt,
    };
  }
  for (let i = 0; i < samples.length - 1; i++) {
    const a = samples[i];
    const b = samples[i + 1];
    if (t <= b.t) {
      const dt = Math.max(1e-4, b.t - a.t);
      const u = clamp((t - a.t) / dt, 0, 1);
      return {
        x: lerp(a.x, b.x, u),
        y: lerp(a.y, b.y, u),
        z: lerp(a.z || 0, b.z || 0, u),
        vx: (b.x - a.x) / dt,
        vy: (b.y - a.y) / dt,
        vz: ((b.z || 0) - (a.z || 0)) / dt,
      };
    }
  }
  const last = samples[samples.length - 1];
  const prev = samples[samples.length - 2];
  const dt = Math.max(1e-4, last.t - prev.t);
  return {
    x: last.x,
    y: last.y,
    z: last.z || 0,
    vx: (last.x - prev.x) / dt,
    vy: (last.y - prev.y) / dt,
    vz: ((last.z || 0) - (prev.z || 0)) / dt,
  };
}

const app = new CraterKingsApp();
app.boot();
