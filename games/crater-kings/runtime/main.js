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
import { pickDriveStep } from "./sim/drive.js";
import { getWeapon, WEAPON_ORDER } from "./data/weapons.js";
import { clamp, lerp } from "./sim/prng.js";
import { randomHandles, handleRng } from "./ffg_handles.js";
import { createAchievements } from "./ui/ffg_achievements.js";
import { ACH_DEFS } from "./data/achievement_defs.js";
import * as ACH from "./sim/ach_rules.js";
import { LiveController, buildLiveRoster } from "./live/live_controller.js";
import { getArena } from "./data/arenas.js";
import { runMatchmaking, soloOpponentPreview } from "./live/matchmaking.js";

const SETTINGS_KEY = "crater_kings_settings_v4";
const ACH_STATS_KEY = "crater_kings_ach_v1"; // new key: achievement bookkeeping only; the commander save key is untouched

function prefersReducedMotion() {
  try {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  } catch (e) {
    return false;
  }
}

function loadSavedSettings() {
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}");
    return {
      sfx: raw.sfx != null ? raw.sfx : 0.88,
      music: raw.music != null ? raw.music : 0.55,
      quality: raw.quality || "auto",
      // v11: first-run default follows the OS "reduce motion" preference; an explicit choice always wins.
      reducedShake: raw.reducedShake != null ? !!raw.reducedShake : prefersReducedMotion(),
      reducedFlashes: raw.reducedFlashes != null ? !!raw.reducedFlashes : prefersReducedMotion(),
      duelFollowCam: raw.duelFollowCam !== false,
      voiceCallouts: raw.voiceCallouts !== false,
      playerName: raw.playerName || "Commander",
    };
  } catch (e) {
    return {
      sfx: 0.88,
      music: 0.55,
      quality: "auto",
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
      liveModeId: "live_duel",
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
    this.worldView.onWheelPowerDelta = (deltaPct) => {
      // Shift+Wheel is a power chord: the Shift release must NOT also toggle the sniper sight.
      if (this._shiftDownAt) this._shiftChorded = true;
      this._adjustPowerPct(deltaPct);
    };
    this.worldView.onCameraViewChanged = () => {
      this._camAimSyncFrames = Math.max(this._camAimSyncFrames || 0, 12);
      this._syncAimToLastCursor();
    };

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
    this._lmbPointerId = null;
    this._lmbDownAtMs = 0;
    this._isChargingShot = false;
    this._chargeDir = 1;
    this._pointerNdcX = 0;
    this._camAimSyncFrames = 0;
    this._lastFuelEmptyHintAt = 0;

    this.tutorialStep = 0;
    this.tutorialBanner = "";

    // Portal achievements (per signed-in player via forgeflow:achievement; remembered on this device as a guest).
    this.ach = createAchievements({ game: "crater-kings", defs: ACH_DEFS });
    this._achStats = ACH.normalizeStats(this._loadAchStats());
    this._achProgress();

    this.netClient = null;
    this.onlineSimState = null;
    this.onlineRoomCode = null;

    this._keysDown = new Set();

    // Live battle (real-time mode, owner 2026-12-17): separate controller; the turn game is unchanged.
    this.live = new LiveController(this);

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
    {
      // v12 one-time economy conversion notice for existing saves (same save key, converted in place)
      const mn = this.profile.consumeMigrationNotice();
      if (mn) this.ui.showNoticeToast(mn);
    }

    this._lastFrameTs = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this._lastFrameTs) / 1000));
      this._lastFrameTs = now;
      this._update(dt);
      this._syncTouchOverlay();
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
          this._achProgress();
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
        this._startSoloWithWait({ rematch: false });
      },
      onStartLive: (name) => {
        this._saveName(name);
        this.activeCampaignOp = null;
        this.activeContract = null;
        this._startLiveWithWait({ rematch: false });
      },
      onSelectLiveMode: (mId) => {
        this.menuCfg.liveModeId = mId === "live_2v2" ? "live_2v2" : "live_duel";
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
      if (this.sessionKind === "live") this.live.stop();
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
      if (this.sessionKind === "live") this.live.stop();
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
    this._camAimSyncFrames = 18;
    this._syncAimToLastCursor();
    this._refreshPlayingHud();
  }

  _toggleSniperSight() {
    this.worldView.toggleSniperSight();
    this.audio.playUiClick();
    if (this.localDraft && this.worldView.cameraPresetId === "gunner") {
      this.worldView.steerCameraToYawDeg(this.localDraft.yawDeg, true);
    }
    this._camAimSyncFrames = 18;
    this._syncAimToLastCursor();
    this._refreshPlayingHud();
  }

  _cycleCameraPreset() {
    this.worldView.cycleCameraPreset();
    this.audio.playUiClick();
    this._camAimSyncFrames = 18;
    this._syncAimToLastCursor();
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

  _loadAchStats() {
    try { return JSON.parse(localStorage.getItem(ACH_STATS_KEY) || "null"); } catch (e) { return null; }
  }

  _achUnlock(slugs) {
    for (const s of slugs || []) this.ach.unlock(s); // idempotent: already-earned slugs are ignored
  }

  /** state-based unlocks from the commander save (upgrades, stars, wins); also credits older saves */
  _achProgress() {
    this._achUnlock(ACH.progress(this.profile.data));
  }

  _achVolley(report, kind = this.sessionKind) {
    const res = ACH.volley(report, this.mySeat, kind, report && report.modeId, this._achStats);
    this._achStats = res.stats;
    try { localStorage.setItem(ACH_STATS_KEY, JSON.stringify(res.stats)); } catch (e) {}
    this._achUnlock(res.slugs);
  }

  _achMatchEnd(matchResult, report, forfeited = false) {
    if (!matchResult) return;
    const tanks = (report && report.tanksAfter) || (this.sim && this.sim.tanks) || [];
    const me = tanks[this.mySeat];
    const won =
      matchResult.outcome !== "draw" &&
      (matchResult.winnerSeat === this.mySeat || (matchResult.winnerTeam != null && me && matchResult.winnerTeam === me.team));
    this._achUnlock(
      ACH.matchEnd({
        kind: this.sessionKind,
        modeId: (report && report.modeId) || (this.sim && this.sim.modeId),
        won: !!won,
        isDraw: matchResult.outcome === "draw",
        forfeited,
        difficulty: this.menuCfg.botDifficulty,
        hp: me ? me.hp : 0,
        maxHp: me ? me.maxHp : 0,
      })
    );
    this._achProgress();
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
    this._releaseLmbState();
    this.lastTrace = null;
    this._hudEnteredAtMs = performance.now();
    this.planTimeLeft = this.sim.planSeconds || 25;
    this._lastClockBeepSec = -1;
    if (this.sim.tanks[this.mySeat] && this.sim.tanks[this.mySeat].alive) this._deadSpectateNotified = false;
    // Keep turret locked onto mouse cursor while the camera glides back to your tank on turn start!
    this._camAimSyncFrames = 36;

    this.ui.screen = "playing";
    this._refreshPlayingHud({ simState: refreshedState });
    this._syncAimToLastCursor();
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

  _settleCareerGold(matchResult, { forfeited = false } = {}) {
    if (this.sessionKind !== "solo" && this.sessionKind !== "campaign" && this.sessionKind !== "contract") return null;
    if (!this.sim || !matchResult) return null;
    // v12: one payout per match (epoch + seed); a second settle of the same sim (e.g. forfeit after the end) pays 0.
    if (this.sim._careerSettled) return null;
    this.sim._careerSettled = true;
    const me = this.sim.tanks[this.mySeat];
    const isDraw = matchResult.outcome === "draw";
    const won =
      !isDraw &&
      (matchResult.winnerSeat === this.mySeat ||
        (matchResult.winnerTeam != null && me && matchResult.winnerTeam === me.team));

    return this.profile.settleMatchOutcome({
      matchId: `${this.sessionKind}:${this.matchEpoch}:${this.sim.seed}`,
      won: won && !forfeited,
      isDraw,
      forfeited,
      difficulty: this.menuCfg.botDifficulty,
      turnsTaken: Math.max(1, this.sim.volleyIndex || 1),
      volleysPlayed: Math.max(0, (this.sim.history || []).length),
      damageDealt: me ? me.damageDealt || 0 : 0,
      directHits: me ? me.directHits || 0 : 0,
      kills: me ? me.kills || 0 : 0,
      goldCrates: me ? me.goldCratesCollected || 0 : 0,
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
          const tutGold = this.profile.claimTutorialReward(); // v12: pays once per profile
          this._achUnlock(ACH.tutorialDone());
          this.audio.playMatchEnd(true);
          this.ui.showMatchEnd(
            {
              title: "PROVING GROUNDS COMPLETE!",
              subtitle: tutGold > 0
                ? `Direct 3D aiming, Sniper Sight & cover-breaking mastered! +${tutGold}G Graduation Bonus!`
                : "Direct 3D aiming, Sniper Sight & cover-breaking mastered! (Graduation bonus already claimed.)",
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
            { won: true, delta: tutGold, balance: this.profile.gold, lines: [{ label: tutGold > 0 ? "Proving Grounds Graduation (one-time)" : "Graduation bonus already claimed", gold: tutGold }] }
          );
          return;
        }
      } else {
        // Owner 2026-12-17: a miss must never reset the lesson. Stay in the same arena, let the player try again.
        if (this.tutorialStep === 3 && this.sim.tanks[1] && this.sim.tanks[1].alive && this.sim.phase === "planning") {
          // The ally's cover-breaking shot is re-armed every volley (drafts do not carry over).
          this.sim.updateDraft(
            1,
            { moveDeltaX: 0, moveDeltaZ: 0, weaponId: "buster", yawDeg: 0, pitchDeg: 22, powerPct: 68 },
            true
          );
        }
        this.ui.pushFeed("Missed. Adjust your aim and fire again.", "#fbbf24");
        this._enterLocalPlanningWindow();
        return;
      }
    }

    if (report.matchResult) {
      this.lastCompletedMatchDurationS = Math.round((performance.now() - this.matchStartWallMs) / 1000);
      const receipt = this._settleCareerGold(report.matchResult);
      this._achMatchEnd(report.matchResult, report);
      this.audio.playMatchEnd(receipt ? receipt.won : report.matchResult.winnerSeat === this.mySeat);
      this.ui.showMatchEnd(report.matchResult, false, true, receipt);
    } else {
      this._enterLocalPlanningWindow();
    }
  }

  // ── Shared 3D Volley Playback Sequence ─────────────────────────────────────

  async playVolleyReport(report) {
    this._achVolley(report);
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
    const initialTanks = report.tanksBefore || curState?.tanks || [];
    const tanksBySeat = new Map();
    for (const t of initialTanks) {
      const copy = { ...t };
      if (this.visualTerrain) {
        const sup = this.visualTerrain.sampleTankSupport(copy.x, copy.z || 0, copy.hullYaw || 0, copy.chassis || "bastion", copy.scale || 1.0);
        copy.y = sup.y;
        copy.normal = sup.normal;
      }
      tanksBySeat.set(copy.seat, copy);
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
      if (mv.seat === this.mySeat && this._droveLiveThisTurn && this.sessionKind !== "online") {
        const tk = tanksBySeat.get(mv.seat);
        const rig = this.worldView.tankRigs.get(mv.seat);
        if (tk) {
          tk.x = mv.endX;
          tk.z = mv.endZ || 0;
          if (this.visualTerrain) {
            const sup = this.visualTerrain.sampleTankSupport(tk.x, tk.z, tk.hullYaw || 0, tk.chassis || "bastion", tk.scale || 1.0);
            tk.y = sup.y;
            tk.normal = sup.normal;
          } else {
            tk.y = mv.endY;
          }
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
          tk.z = kf.z;
          tk.hullYaw = kf.hullYaw;
          if (this.visualTerrain) {
            const sup = this.visualTerrain.sampleTankSupport(tk.x, tk.z, tk.hullYaw || 0, tk.chassis || "bastion", tk.scale || 1.0);
            tk.y = sup.y;
            tk.normal = sup.normal;
          } else {
            tk.y = kf.y;
            tk.normal = kf.normal;
          }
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
          const htk = tanksBySeat.get(ev.seat);
          if (htk) {
            htk.hp = ev.hpAfter;
            if (ev.rust != null) htk.rust = ev.rust;
          }
          if (ev.kind === "fall") {
            // v12 fall: landing dust + shake + steel clank + damage number (+ HUD flash when it is us)
            this.worldView.spawnLandingImpactFX(ev.x, ev.y, ev.z || 0, 0.6 + ev.dmg / 18);
            this.audio.playLandingClank(ev.x, 0.6 + ev.dmg / 22);
            const fm = ev.effectiveFallMeters != null ? ev.effectiveFallMeters : ev.fallMeters;
            this.ui.spawnFloatingText(hsp, `⬇ FELL ${fm}m -${ev.dmg}`, "hit");
            this.ui.pushFeed(`${ev.name} fell ${fm}m into a pit (-${ev.dmg} HP)`, "#d6b48a");
            if (ev.seat === this.mySeat) this.ui.flashHazard?.("fall");
            else if (ev.attackerSeat === this.mySeat) this.ui.spawnMedal(`PIT TRAP! -${ev.dmg}`, "🕳", "");
          } else if (ev.kind === "rust") {
            this.worldView.spawnRustFX(ev.x, ev.y, ev.z || 0, ev.rust || 0.5);
            this.audio.playRustHiss(ev.x);
            this.ui.spawnFloatingText(hsp, `🟠 RUST -${ev.dmg}`, "hit");
            if (ev.seat === this.mySeat) {
              this.ui.flashHazard?.("rust");
              this.ui.pushFeed(`Your hull is rusting in the water (-${ev.dmg} HP) — drive onto dry ground!`, "#fb923c");
            }
          } else {
            this.ui.spawnFloatingText(hsp, `🌋 -${ev.dmg} MAGMA MELT!`, "hit");
            if (ev.seat !== this.mySeat) {
              this.ui.spawnMedal("MAGMA MELTDOWN!", "🌋", "crimson");
            }
          }
        } else if (ev.type === "rust_warning") {
          const wtk = tanksBySeat.get(ev.seat);
          if (wtk) wtk.rust = ev.rust;
          if (ev.seat === this.mySeat) {
            const wsp = this.worldView.worldToScreen(ev.x, ev.y + 3.6, ev.z || 0);
            this.ui.spawnFloatingText(wsp, "⚠ IN WATER — HULL WILL RUST!", "near");
            this.ui.pushFeed("⚠ You are in the water. Rust damage starts next turn — drive out!", "#fbbf24");
            this.ui.flashHazard?.("rust_warn");
          }
        } else if (ev.type === "pressure") {
          // Canyon storm (end-game pressure, sim/hazards.js PRESSURE): minimal text hook; styling is the HUD's job.
          if (ev.message) this.ui.pushFeed(`🌪 ${ev.message}`, "#f97316");
          this.worldView.setStormPressure?.(ev); // UI 2026-12: biome storm weather thickens with the stage
        } else if (ev.type === "pressure_damage") {
          const ptk = tanksBySeat.get(ev.seat);
          if (ptk) ptk.hp = ev.hpAfter;
          if (ev.dmg > 0) this.ui.spawnFloatingText(this.worldView.worldToScreen(ev.x, ev.y + 3.2, ev.z || 0), `🌪 STORM -${ev.dmg}`, "hit");
          if (ev.dmg > 0) { this.worldView.stormGust?.(ev.x, ev.y, ev.z || 0); this.audio.playStormGust?.(ev.x); } // UI 2026-12: weather gust + howl on the hit tank
        } else if (ev.type === "impact") {
          const w = getWeapon(ev.weaponId === "fuel_explosion" ? "napalm" : ev.weaponId);
          if (this.visualTerrain) {
            const cRad = ev.crater?.radius ?? w.craterRadius;
            const cDep = ev.crater?.carveDepth ?? w.carveDepth;
            this.visualTerrain.carveCrater(ev.x, ev.y, ev.z || 0, cRad, cDep);
            this.worldView.updateTerrainGeometry(this.visualTerrain);
            const slidingSeats = new Set((ev.slides || []).map((s) => s.seat));
            for (const item of activeSlides) slidingSeats.add(item.slide.seat);
            for (const tk of tanksBySeat.values()) {
              if (slidingSeats.has(tk.seat)) continue;
              const sup = this.visualTerrain.sampleTankSupport(tk.x, tk.z || 0, tk.hullYaw || 0, tk.chassis || "bastion", tk.scale || 1.0);
              tk.y = sup.y;
              tk.normal = sup.normal;
              const rig = this.worldView.tankRigs.get(tk.seat);
              if (rig) rig.setState(tk);
            }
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
            const causeTag = ev.cause === "fall" ? "CRUSHED BY FALL" : ev.cause === "rust" ? "RUSTED OUT" : ev.cause === "lava" ? "MELTED IN MAGMA" : ev.cause === "pressure" ? "TORN APART BY THE STORM" : null;
            this.ui.spawnFloatingText(dsp, ev.ffaRepairNextVolley ? "HULL BREACHED!" : causeTag ? `💥 ${causeTag}!` : "💥 TANK DESTROYED!", "hit");
            if (causeTag) this.ui.pushFeed(`${ev.name} — ${causeTag.toLowerCase()}`, "#f87171");
            if (ev.killerSeat === this.mySeat && ev.seat !== this.mySeat) {
              this._hitStopRemaining = 0.055;
              this.ui.spawnMedal(ev.lavaKill ? "VOLCANIC KNOCKOUT!" : ev.cause === "fall" ? "PIT TRAP KILL — CRUSHED BY FALL!" : "ENEMY HULL OBLITERATED!", "💀", "");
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
          if (this.visualTerrain) {
            const sup = this.visualTerrain.sampleTankSupport(tk.x, tk.z, tk.hullYaw || 0, tk.chassis || "bastion", tk.scale || 1.0);
            tk.y = sup.y;
            tk.normal = sup.normal;
          } else {
            tk.y = lerp(item.slide.fromY, item.slide.toY, u);
            tk.normal = item.slide.normal;
          }
          rig.setState(tk);
          rig.spinWheels(item.slide.slidMeters * stepDt * 2.2);
        }
        if (u >= 1) activeSlides.splice(i, 1);
      }
    }

    this.worldView.clearProjectiles();
    this.worldView.setFollowFocus(null);
    this.worldView.setPipFocus(null);

    if (this.sim && this.visualTerrain && this.sessionKind !== "online") {
      this.visualTerrain.loadSnapshot(this.sim.terrain.serialize());
      this.worldView.updateTerrainGeometry(this.visualTerrain);
    }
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
            this._achMatchEnd(report.matchResult, report);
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
      this._releaseLmbState();
      this.lastTrace = null;
      this._hudEnteredAtMs = performance.now();
      this._camAimSyncFrames = 36;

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
    if (this.sessionKind === "live" && this.ui.screen !== "live") return;
    this.paused = true;
    if (this.sessionKind === "live") this.live.hud.releaseTouch();
    this._togglePointerLock(true);
    this._lmbDown = false;
    this._isChargingShot = false;
    this.ui.confirmingForfeit = false;
    this.ui.showPauseMenu();
  }

  resume() {
    if (!this.paused) return;
    if (this.sessionKind === "live") {
      this.live.resume();
      return;
    }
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
    if (this.sessionKind === "live" && this.live.sim) {
      this.live.forfeit();
      return;
    }
    if (this.sim) {
      const res = this.sim.forfeitSeat(this.mySeat);
      const receipt = this._settleCareerGold(res, { forfeited: true });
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
    if (this.sessionKind === "live") {
      this._startLiveWithWait({ rematch: true });
      return;
    }
    if (this.sessionKind === "solo") {
      this._startSoloWithWait({ rematch: true });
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

  /**
   * Owner 2026-12-17: Quick battle and Live battle open with a matchmaking wait ("Finding opponents" → "Opponent
   * found" → short countdown). Training, Campaign, contracts and Pass & play skip it; a rematch waits 2-4 s.
   * Cancel (or any other screen taking over) returns to the main menu without starting or paying anything.
   */
  async _runMatchmakingWait({ title, seed, team, rematch, opponents, allies }) {
    const token = (this._mmToken = (this._mmToken || 0) + 1);
    this.audio.unlock();
    const ok = await runMatchmaking(this.ui, {
      title,
      arenaName: getArena(this.menuCfg.arenaId).name,
      seed,
      team,
      rematch,
      opponents,
      allies,
      audio: this.audio,
      isCurrent: () => this._mmToken === token && this.ui.screen === "matchmaking",
    });
    if (this._mmToken !== token) return false;
    if (!ok) {
      if (this.ui.screen === "matchmaking") this.returnToMainMenu();
      return false;
    }
    return true;
  }

  async _startSoloWithWait({ rematch = false } = {}) {
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const opts = {
      playerName: this.menuCfg.playerName,
      difficulty: this.menuCfg.botDifficulty,
      arenaId: this.menuCfg.arenaId,
      modeId: this.menuCfg.soloModeId,
      seed,
    };
    const ok = await this._runMatchmakingWait({
      title: "Quick battle",
      seed,
      team: false,
      rematch,
      opponents: [soloOpponentPreview(seed, opts.playerName, opts.difficulty)],
    });
    if (ok) await this.startSoloMatch(opts);
  }

  async _startLiveWithWait({ rematch = false } = {}) {
    const seed = (Math.random() * 0xffffffff) >>> 0;
    const modeId = this.menuCfg.liveModeId === "live_2v2" ? "live_2v2" : "live_duel";
    const opts = { playerName: this.menuCfg.playerName, difficulty: this.menuCfg.botDifficulty, arenaId: this.menuCfg.arenaId, modeId, seed };
    const roster = buildLiveRoster({ seed, modeId, difficulty: opts.difficulty, playerName: opts.playerName });
    const ok = await this._runMatchmakingWait({
      title: modeId === "live_2v2" ? "Live battle · 2 v 2" : "Live battle · 1 v 1",
      seed,
      team: modeId === "live_2v2",
      rematch,
      opponents: roster.opponents,
      allies: roster.allies,
    });
    if (ok) await this.live.start(opts);
  }

  returnToMainMenu() {
    this.matchEpoch++;
    this._mmToken = (this._mmToken || 0) + 1;
    if (this.sessionKind === "live") this.live.stop();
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

    // Live battle (real-time mode) runs its own fixed-step loop; the turn game below is untouched.
    if (this.sessionKind === "live") {
      this.live.update(dt);
      return;
    }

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
        } else if (
          this.sessionKind !== "passplay" &&
          actingTank &&
          actingTank.kind === "human" &&
          !actingTank.alive &&
          this.sim.actingSeats().length > 0
        ) {
          // Owner 2026-12-18: when you are destroyed in a team match, the rest of the match must play out by itself.
          // Nothing waits on a dead player, so run each volley after a short pause until the match ends.
          if (!this._deadSpectateNotified) {
            this._deadSpectateNotified = true;
            this.ui.pushFeed("You are out. Watching the rest of the match.", "#fbbf24");
          }
          this._deadSpectateWait = (this._deadSpectateWait || 0) + effDt;
          if (this._deadSpectateWait >= 1.4) {
            this._deadSpectateWait = 0;
            this._executeLocalVolley("all_locked");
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

  /** Phone thumbstick / FIRE buttons only during live play — on menus they covered cards and ate taps. */
  _syncTouchOverlay() {
    const t = window.FFG_TOUCH;
    if (!t || !t.device || !t.device.touch || !t.show || !t.hide) return;
    const want = this.ui.screen === "playing" && !this.paused;
    if (want === this._touchOverlayShown) return;
    this._touchOverlayShown = want;
    try {
      if (want) t.show();
      else t.hide();
    } catch (e) {}
  }

  _releaseLmbState() {
    if (this._lmbPointerId != null && this.worldView?.renderer?.domElement) {
      const c = this.worldView.renderer.domElement;
      try {
        if (c.hasPointerCapture?.(this._lmbPointerId)) c.releasePointerCapture(this._lmbPointerId);
      } catch (err) {}
    }
    this._lmbPointerId = null;
    this._lmbDown = false;
    this._isChargingShot = false;
  }

  _syncAimToLastCursor() {
    if (this._pointerLocked || !this._lastPointerClient || !this._lastPointerInPlay) return;
    if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
    this._aimFromScreenCursor(this._lastPointerClient.x, this._lastPointerClient.y);
  }

  _aimFromScreenCursor(clientX, clientY) {
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    if (!state || state.phase !== "planning" || !this.localDraft || this.localDraft.locked) return;
    const me = state.tanks[this.mySeat];
    if (!me || !me.alive || !state.actingSeats.includes(this.mySeat)) return;

    const originX = me.x + (this.localDraft.moveDeltaX || 0);
    const originZ = (me.z || 0) + (this.localDraft.moveDeltaZ || 0);
    const originY = this.visualTerrain ? this.visualTerrain.sampleHeight(originX, originZ) : me.y;

    const enemies = state.tanks.filter((t) => t && t.alive && t.seat !== this.mySeat);
    const hit = this.worldView.sampleCursorAimTarget(clientX, clientY, originX, originY, originZ, enemies);
    this._pointerNdcX = hit.ndcX;

    // 1. Zero-Parallax 360° Turret Azimuth (`yawDeg`) locked dead-on the 3D point or sky ray under your cursor!
    const dx = hit.x - originX;
    const dz = hit.z - originZ;
    const dist = Math.hypot(dx, dz);
    if (dist < 1.2) return;
    const yawDeg = Math.round(wrapDeg360((Math.atan2(dz, dx) * 180) / Math.PI) * 10) / 10;

    // 2. Smoothly Blended Barrel Elevation (`pitchDeg`) across all zoom levels (zero jump at 2.2x zoom!)
    const raySolved = solveMouseRayAim3D({ x: originX, y: originY, z: originZ }, hit.rayOrigin, hit.rayDir);
    const elevGain = Math.max(-4, (hit.y - originY) * 0.45);
    const mapPitch = clamp(17 + (Math.min(dist, 170) / 155) * 32 + elevGain, 8, 72);

    const overviewWeight =
      this.worldView.cameraPresetId === "tactical"
        ? 1.0
        : hit.hitSurface
        ? clamp((this.worldView.camZoomScale - 1.65) / 1.9, 0, 1)
        : 0.0;
    const pitchDeg = Math.round(lerp(raySolved.pitchDeg, mapPitch, overviewWeight) * 10) / 10;

    this.applyLocalDraftPatch({ yawDeg, pitchDeg }, false, true);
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

    // 1. Window-Wide Direct 3D Mouse Aiming (never drops off when cursor crosses HUD or viewport edges!)
    window.addEventListener("pointermove", (e) => {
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

      // Self-heal if Left-Mouse-Button was released while outside window focus
      if (this._lmbDown && (e.buttons & 1) === 0) {
        this._releaseLmbState();
        if (this.localDraft) {
          const st = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
          const maxF = st?.tanks?.[this.mySeat]?.fuelMax || MAX_FUEL_MOVE;
          this.ui.updateDraftControlsInPlace(this.localDraft, maxF, false);
        }
      }

      const prev = this._lastPointerClient;
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      // Remember whether this cursor sample was taken during play. A position left over from clicking a menu
      // button must not steer the turret when the match / turn starts (v11: tutorial and solo started with
      // the turret aimed ~115° away from the target at the menu button's projected ground point).
      this._lastPointerInPlay = this.ui.screen === "playing" && !this.paused;
      if (!this._lmbDown && prev && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 0.75) return;
      if ((e.buttons & 6) !== 0 && !this._lmbDown) {
        this._pointerNdcX = 0;
        return;
      }
      if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
      this._aimFromScreenCursor(e.clientX, e.clientY);
    });

    canvas.addEventListener("pointerleave", () => {
      this._pointerNdcX = 0;
    });

    // Global right-click cancel while holding Left-Click power charge (works even if cursor moved over HUD!)
    window.addEventListener("pointerdown", (e) => {
      if (e.button === 2 && this._lmbDown) {
        this._releaseLmbState();
        const st = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
        const maxF = st?.tanks?.[this.mySeat]?.fuelMax || MAX_FUEL_MOVE;
        this.ui.updateDraftControlsInPlace(this.localDraft, maxF, false);
      }
    }, true);

    // 2. Tap Left-Click = Instant Fire | Hold Left-Click = Charge Power & Release to Fire (with PointerCapture)!
    canvas.addEventListener("pointerdown", (e) => {
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      if (e.button !== 0 || this.paused || this.playingVolley) return;
      if (this.ui.screen !== "playing") return;
      if (performance.now() - this._hudEnteredAtMs < 90) return;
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
      // Touch: drag on the battlefield only AIMS (no hold-to-charge, no fire on lift-off); fire with the FIRE
      // button so a finger adjusting the aim never launches a shell by accident.
      this._lmbIsTouch = e.pointerType === "touch" || e.pointerType === "pen";
      this._lmbPointerId = e.pointerId;
      this._lmbDownAtMs = performance.now();
      this._isChargingShot = false;
      this._chargeDir = 1;
      try {
        canvas.setPointerCapture(e.pointerId);
      } catch (err) {}
    });

    window.addEventListener("pointerup", (e) => {
      if (e.button !== 0 || !this._lmbDown) return;
      this._lastPointerClient = { x: e.clientX, y: e.clientY };
      const wasTouch = this._lmbIsTouch;
      this._lmbIsTouch = false;
      this._releaseLmbState();
      if (this.paused || this.playingVolley || this.ui.screen !== "playing") return;
      if (!this.localDraft || this.localDraft.locked) return;
      if (!this._pointerLocked) {
        this._aimFromScreenCursor(e.clientX, e.clientY);
      }
      if (wasTouch) return;
      this.lockInLocalShot();
    });

    const cancelActiveMouseHold = () => {
      if (!this._lmbDown) return;
      this._releaseLmbState();
      if (this.localDraft) {
        const st = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
        const maxF = st?.tanks?.[this.mySeat]?.fuelMax || MAX_FUEL_MOVE;
        this.ui.updateDraftControlsInPlace(this.localDraft, maxF, false);
      }
    };
    window.addEventListener("pointercancel", cancelActiveMouseHold);
    window.addEventListener("blur", () => {
      this._keysDown.clear();
      this._shiftDownAt = 0;
      cancelActiveMouseHold();
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        this._keysDown.clear();
        cancelActiveMouseHold();
      }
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

      if (e.code === "ShiftLeft" || e.code === "ShiftRight") {
        // v11: sniper sight toggles on a Shift TAP (released < 450ms, no wheel used). Before, pressing Shift to
        // do the advertised Shift+Wheel power adjustment also flipped the camera into/out of sniper sight.
        if (!e.repeat) {
          this._shiftDownAt = performance.now();
          this._shiftChorded = false;
        }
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
      if ((e.code === "ShiftLeft" || e.code === "ShiftRight") && this._shiftDownAt) {
        const held = performance.now() - this._shiftDownAt;
        const chorded = this._shiftChorded;
        this._shiftDownAt = 0;
        this._shiftChorded = false;
        if (!chorded && held < 450 && this.ui.screen === "playing" && !this.paused) {
          this._toggleSniperSight();
        }
      }
    });
  }

  _stepLive3DControls(dt) {
    if (this.ui.screen !== "playing") return;

    // 1. Smooth 360° Camera Orbit ONLY on explicit `Q / E` or `← / →` (ZERO unwanted screen-edge drift!)
    let camYawDelta = 0;
    if (this._keysDown.has("KeyQ") || this._keysDown.has("ArrowLeft")) camYawDelta -= 1.65 * dt;
    if (this._keysDown.has("KeyE") || this._keysDown.has("ArrowRight")) camYawDelta += 1.65 * dt;
    if (camYawDelta !== 0) {
      if (this.worldView.cameraPresetId === "tactical") {
        this.worldView.camTacticalYaw += camYawDelta;
      } else {
        this.worldView.camManualOrbit = true;
        this.worldView.camChaseYaw += camYawDelta;
      }
      this._camAimSyncFrames = Math.max(this._camAimSyncFrames || 0, 6);
      this._syncAimToLastCursor();
    } else if (this._camAimSyncFrames > 0) {
      // Keep aim glued to stationary cursor while camera finishes smooth zoom / turn-entry transitions!
      this._camAimSyncFrames--;
      this._syncAimToLastCursor();
    }

    if (!this.localDraft || this.localDraft.locked || !this.visualTerrain) return;
    const state = this.sessionKind === "online" ? this.onlineSimState : this.sim?.getPublicState(this.mySeat);
    const me = state?.tanks?.[this.mySeat];
    if (!me || !me.alive || !state.actingSeats.includes(this.mySeat)) return;

    // 2. Hold-Left-Click Power Charge (`>= 180ms` hold smoothly sweeps Power 25%..100%)!
    if (this._lmbDown && !this._lmbIsTouch && performance.now() - this._lmbDownAtMs >= 180) {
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

      const xBoundMin = this.visualTerrain.xMin + 5.0;
      const xBoundMax = this.visualTerrain.xMax - 5.0;
      const zBoundMin = this.visualTerrain.zMin + 5.0;
      const zBoundMax = this.visualTerrain.zMax - 5.0;

      const clampToFuelAndBounds = (tx, tz) => {
        let cx = clamp(tx, xBoundMin, xBoundMax);
        let cz = clamp(tz, zBoundMin, zBoundMax);
        let dx = cx - me.x;
        let dz = cz - (me.z || 0);
        const rd = Math.hypot(dx, dz);
        if (rd > maxFuel) {
          const s = maxFuel / rd;
          dx *= s;
          dz *= s;
          cx = me.x + dx;
          cz = (me.z || 0) + dz;
        }
        return { x: cx, z: cz, dx, dz };
      };

      const structs = state.structures || this.sim?.structures || [];
      const tankRad = 2.35 * (me.scale || 1.0);
      const curY = this.visualTerrain.sampleHeight(curX, curZ);
      // Shared with MatchSim movement replay (runtime/sim/drive.js): obstacles only block steps that do not
      // move the tank further out of them, so a tank knocked next to another tank / bunker can always drive away.
      const obstacles = [];
      for (const o of state.tanks) {
        if (o.seat !== this.mySeat && o.alive) obstacles.push({ x: o.x, z: o.z || 0, r: MIN_TANK_SEP });
      }
      for (let i = 0; i < structs.length; i++) {
        const st = structs[i];
        if (st.hp > 0) obstacles.push({ x: st.x, z: st.z, r: (st.radius || 2.35) + tankRad * 0.68 });
      }

      const curFuelUsed = Math.hypot(curX - me.x, curZ - (me.z || 0));
      const outwardDot =
        curFuelUsed > 0.2 ? ((curX - me.x) * mvX + (curZ - (me.z || 0)) * mvZ) / curFuelUsed : -1;

      const chosen = pickDriveStep(
        this.visualTerrain,
        curX,
        curZ,
        mvX,
        mvZ,
        driveSpeed,
        maxClimb,
        obstacles,
        clampToFuelAndBounds
      );

      if (!chosen && curFuelUsed >= maxFuel - 0.08 && outwardDot > 0.65) {
        const now = performance.now();
        if (now - (this._lastFuelEmptyHintAt || 0) > 1300) {
          this._lastFuelEmptyHintAt = now;
          const sp = this.worldView.worldToScreen(curX, curY + 3.6, curZ);
          this.ui.spawnFloatingText(sp, "⛽ TURN FUEL SPENT — FIRE OR PRESS [R]", "info");
        }
      }

      if (chosen) {
        const candX = chosen.x;
        const candZ = chosen.z;
        const newDx = chosen.dx;
        const newDz = chosen.dz;
        const stepDist = Math.hypot(candX - curX, candZ - curZ);
        const candSup = this.visualTerrain.sampleTankSupport(candX, candZ, Math.atan2(mvZ, mvX), me.chassis || "bastion", me.scale || 1.0);
        const candY = candSup.y;
        {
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
              this._achUnlock(ACH.crateDriven(picked, this.sessionKind));
              this.audio.playUiLock(true);
              this.worldView.spawnCratePickupFX(picked.x, picked.y, picked.z, picked.kind);
              this.worldView.syncSupplyCrates(this.sim.crates);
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
      // Live battle test hooks (no wait; the menu buttons go through the matchmaking screen).
      startLive: (opts) => this.live.start(opts || {}),
      live: () => this.live.getState(),
      liveSkipHint: () => {
        try {
          localStorage.setItem("ck_live_hint_seen_v1", "1");
        } catch (e) {}
      },
      // Speed a Live match up for tests: run N extra sim ticks with the current inputs (bots keep playing).
      liveFastForward: (ticks = 600) => {
        const L = this.live;
        if (!L.sim) return null;
        for (let i = 0; i < ticks && L.sim.phase !== "ended"; i++) {
          const inputs = { [L.mySeat]: { mx: 0, mz: 0 } };
          for (const b of L.bots) inputs[b.seat] = b.think(L.sim);
          L._handleEvents(L.sim.step(inputs));
        }
        return L.getState();
      },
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
