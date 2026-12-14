/**
 * Keep Crusher — AAA Main Application Controller, Precision Aiming, Audio/VFX Sync,
 * Authoritative 1v1 Multiplayer & window.__SIEGE__ Verification API
 * Studio: ForgeFlow Games
 */

import { createInputState } from './input_state.js';
import {
  CAMPAIGN_LEVELS,
  getCampaignLevel,
  buildDuelFortressTemplate,
  generateEndlessSkirmishLevel
} from './data/campaign_levels.js';
import { ROYAL_CONTRACTS } from './data/contracts.js';
import { SIEGE_ENGINES, PAYLOAD_TYPES, COMMANDER_WAR_POWERS } from './data/siege_arsenal.js';
import {
  loadProfile,
  saveProfile,
  purchaseEngine,
  purchasePayload,
  purchaseUpgrade,
  purchaseOrTogglePerk,
  applyCampaignMilestoneUnlock,
  computeStageResult,
  decodeCastleShareCode,
  opAccess,
  totalCampaignStars
} from './sim/scoring.js';
import {
  computeLaunchState,
  computeShortLaunchGuide,
  solveBallisticAimToPoint
} from './sim/ballistics.js';
import { SiegePhysicsWorld } from './sim/physics_world.js';
import { SiegeSceneRenderer } from './3d/scene_renderer.js';
import { SiegeSoundEngine } from './audio/sound_engine.js';
import { ConquestWorldMapUI } from './ui/world_map_ui.js';
import { SiegeUIManager } from './ui/hud_and_screens.js';
import { CastleArchitectEditor } from './ui/architect_editor.js';
import { FEATURES } from './data/features.js';
import { starShotBounds } from './data/balance.js';

/** Aim easing (steady aim): time constant and the fastest the barrel may swing, degrees per second. */
const AIM_EASE_TAU_SEC = 0.045;
/**
 * DRAG AIM (Crater Kings style relative control). Aim is two angles + a power; the pointer never raycasts into the keep.
 * Press and drag on the battlefield: yaw += dx*k, pitch -= dy*k (k in degrees per pixel, scaled to the viewport so a
 * phone and a 4K monitor feel the same). Because the input is relative, a cursor crossing a gap, a block edge or the sky
 * cannot change the aim: the vertical flicker of the old cursor-ray aim is impossible by construction.
 *   tap (< DRAG_AIM_TAP_PX) = fire   |  drag = aim only (lift does NOT fire)   |  hold still 185 ms = charge, lift fires
 *   Shift (mouse) = fine aim (x0.25)  |  arrows / WASD-style keys, on-screen nudge pad and gamepad stick = same angles.
 */
const DRAG_AIM = true;
const DRAG_AIM_REF_DEG_PER_PX = 0.15;
const DRAG_AIM_TAP_PX = 10;
const AIM_NUDGE_DEG = 0.5;
const AIM_EASE_MAX_DEG_PER_SEC = 260;
import { SiegeDuelClient } from './net/duel_client.js';
import { normalizeSettings, openSettingsModal, resolveAutoQuality } from './ui/settings_ui.js';
import { TouchControls } from './ui/touch_controls.js';
import { SystemControls, fullscreenSupported, isFullscreen } from './ui/system_controls.js';
import { createAchievements } from './ui/ffg_achievements.js';
import { ACH_DEFS } from './data/achievement_defs.js';
import * as ACHR from './sim/ach_rules.js';

class KeepCrusherApp {
  constructor() {
    this.canvas = document.getElementById('siege-webgl-canvas');
    this.profile = loadProfile();
    this.sound = new SiegeSoundEngine();
    this.sound.setMuted(this.profile.audioMuted);
    this.sound.setMusicMuted(this.profile.musicMuted);
    this.profile.settings = normalizeSettings(this.profile.settings);
    // Portal achievements (posts forgeflow:achievement to the host page; guests keep local progress and re-send on sign-in)
    this.ach = createAchievements({ game: 'keep-crusher', defs: ACH_DEFS });
    this.profile.achStats = ACHR.normalizeStats(this.profile.achStats);

    this.sceneRenderer = new SiegeSceneRenderer(this.canvas);
    this.architect = new CastleArchitectEditor(this.sceneRenderer);
    this.input = createInputState();

    this.screen = 'title'; // 'title' | 'campaign' | 'workshop' | 'architect' | 'duel' | 'battle'
    this.battleMode = 'campaign'; // 'campaign' | 'skirmish' | 'architect_test' | 'duel_local' | 'duel_online'
    this.turnPhase = 'READY'; // 'READY' | 'AIMING' | 'IN_FLIGHT' | 'CELEBRATING' | 'ENDED'

    this.currentLevel = CAMPAIGN_LEVELS[0];
    this.currentContract = ROYAL_CONTRACTS[0];
    this.sim = null;

    this._battleRunId = 0;
    this._celebrationTimers = [];
    this.isWorkshopTurntableDragging = false;
    this.titleDemoShotTimer = 1.6;

    // Quiver & Direct 3D Cursor Ballistic Aim + Hold-to-Charge State
    this.quiver = [];
    this.selectedQuiverIdx = 0;
    this.aim = {
      yawDeg: 0,
      pitchDeg: 32,
      tension: 0.78
    };
    this._battleEnteredAtMs = 0;
    this._hitStopRemaining = 0;
    this._manualAimHoldPx = 0;
    this._dragAim = { moved: 0 };
    this._padPrev = { fire: false };
    this._aimTrace = null; // test hook: [{t,yaw,pitch,tension}] per frame while enabled
    this._aimGoal = null;
    this._lastAimHit = null;
    this._lastAimTargetX = 18.5;
    this.cursorSight = {
      visible: false,
      inSector: true,
      outOfRange: false,
      targetTag: 'FORTRESS KEEP',
      hintText: '',
      clientX: 800,
      clientY: 420
    };
    this.chargeState = {
      lmbDown: false,
      downAtMs: 0,
      isCharging: false,
      chargeDir: 1,
      wheelAdjusted: false,
      baseTension: 0.78
    };
    this.turnElapsed = 0;
    this.fastForward = false;
    this.lastShortGuidePoints = [];

    // Combat feedback: combo streak meter + final-objective kill-cam
    this.combo = { count: 0, timer: 0, window: 1.7, best: 0, bonusPending: 0 };
    this.killCamActive = false;
    this._lastLockId = null;
    // Auto-quality frame-time sampler (only while the tab is visible)
    this._perfSampler = { frames: 0, time: 0, stepsDown: 0 };
    // First-battle tutorial coach
    this.tutorial = { step: -1 };

    // 1v1 Duel State (2 independent castle worlds!)
    this.duelSims = [null, null];
    this.duelTournamentProfile = {
      selectedEngine: 'trebuchet',
      upgrades: { tension: 1, mass: 1, blast: 1, quiver: 0 },
      equippedPerks: []
    };

    this.duelClient = new SiegeDuelClient({
      onRoomCreated: (code) => {
        this.ui.renderDuelLobby(`Room Created! Share Code [${code}] — Waiting for Challenger...`);
      },
      onError: (msg) => {
        this.ui.renderDuelLobby(`⚠ ${msg}`);
      },
      onMatchStart: (msg) => {
        this.startOnlineDuelMatch(msg);
      },
      onRemoteVolley: (msg) => {
        this._executeRemoteDuelVolley(msg);
      },
      onRemoteAbility: (msg) => {
        this._executeRemoteDuelAbility(msg);
      },
      onRemoteVolleyResult: (msg) => {
        this._handleRemoteDuelVolleyResult(msg);
      },
      onRemoteVaultDestroyed: (msg) => {
        this._finishDuelMatch(msg.winnerSeat);
      },
      onConnectionLost: () => {
        if (this.screen === 'battle' && this.battleMode === 'duel_online' && this.turnPhase !== 'ENDED') {
          this.turnPhase = 'ENDED';
          this.ui.showStageResultModal({
            victory: false,
            title: 'Duel link lost — match abandoned',
            stars: 0,
            finalScore: this.sim ? this.sim.score : 0,
            unusedAmmoCount: 0,
            unusedAmmoGold: 0,
            totalGold: 0,
            destructionPercent: this.sim ? this.sim.getDestructionPercent() : 0,
            maxDominoStreak: this.sim ? this.sim.maxDominoStreak : 0,
            hasNextOp: false,
            isArchitectTest: false,
            isDuel: true,
            isOnlineDuel: true
          });
        } else if (this.screen === 'duel') {
          this.ui.renderDuelLobby('⚠ Connection to the duel server closed.');
        }
      },
      onOpponentLeft: () => {
        if (this.screen === 'battle' && this.battleMode === 'duel_online' && this.turnPhase !== 'ENDED') {
          this.ui.spawnFloatingPopup('OPPONENT RETREATED — VICTORY!', [16, 6, 0], 'gold');
          this._finishDuelMatch(this.duelClient.localSeat, 'Opponent Retreated — Victory by Forfeit!');
        }
      }
    });

    this.ui = new SiegeUIManager({
      onNavigate: (target) => {
        this.sound.playUiClick();
        this.openScreen(target);
      },
      onQuickPlay: () => {
        this.sound.playUiClick(620);
        this.startCampaignLevel('op_01', 'none');
      },
      onToggleAudio: () => {
        this.profile.audioMuted = !this.profile.audioMuted;
        this.sound.setMuted(this.profile.audioMuted);
        saveProfile(this.profile);
      },
      onToggleMusic: () => {
        this.profile.musicMuted = !this.profile.musicMuted;
        this.sound.setMusicMuted(this.profile.musicMuted);
        saveProfile(this.profile);
      },
      // Global sound switch (the same one as the floating bar from game_controls.js) + fullscreen + volumes.
      isMuted: () => (this.system ? this.system.isMuted() : false),
      onToggleMute: () => this.system?.toggleMute(),
      onToggleFullscreen: () => this.system?.toggleFullscreen(),
      fullscreenSupported: () => fullscreenSupported(),
      isFullscreen: () => isFullscreen(),
      onSetVolume: (key, value) => {
        if (!['masterVolume', 'sfxVolume', 'musicVolume'].includes(key)) return;
        this.profile.settings[key] = Math.max(0, Math.min(1, value));
        this.applySettings(true);
      },
      exitLabel: () =>
        this.battleMode === 'architect_test' ? 'Back to Architect' : this.battleMode.startsWith('duel') ? 'Back to Duel Lobby' : 'Back to Map',
      onWorkshopPreview: (engineId, payloadId) => {
        this.sound.playUiClick(580);
        this.sceneRenderer.setWorkshopMode(true, engineId, payloadId);
      },
      onWorkshopAction: (kind, id, previewPayload) => {
        this._handleWorkshopAction(kind, id, previewPayload);
      },
      onArchitectRefresh: () => {
        this._refreshArchitectPreview();
      },
      onArchitectTestSiege: () => {
        this.sound.playUiClick(660);
        this.startArchitectTestSiege();
      },
      onStartPassAndPlayDuel: () => {
        this.sound.playUiClick(660);
        this.startPassAndPlayDuel();
      },
      onOnlineDuelRoom: (action, code, name) => {
        if (!FEATURES.onlineDuel) return; // online duel is hidden for now (runtime/data/features.js)
        this.sound.playUiClick(600);
        this.duelClient.connectOnline({ action, roomCode: code, commanderName: name });
      },
      onExitBattle: () => {
        this.sound.playUiClick();
        if (this.battleMode === 'architect_test') this.openScreen('architect');
        else if (this.battleMode.startsWith('duel')) this.openScreen('duel');
        else this.openScreen('campaign');
      },
      onOpenPause: () => {
        this.sound.playUiClick(500);
        this.ui.openPauseModal(this.profile, this.battleMode === 'duel_online');
      },
      onRetryBattle: () => {
        this.sound.playUiClick(580);
        if (this.battleMode === 'architect_test') this.startArchitectTestSiege();
        else if (this.battleMode === 'duel_local') this.startPassAndPlayDuel();
        else if (this.battleMode === 'skirmish') this.startEndlessSkirmish(this.profile.skirmishWave || 1);
        else if (this.battleMode === 'campaign') {
          this.startCampaignLevel(this.currentLevel.id, this.currentContract.id);
        }
      },
      onCameraAction: (act) => {
        this._handleCameraAction(act);
      },
      onOpenAchievements: () => {
        this.sound.playUiClick(560);
        this.ach.openPanel();
      },
      onShareCodeCopied: () => {
        this._award(ACHR.architectShare());
      },
      onOpenSettings: (afterClose = null) => {
        this.sound.playUiClick(560);
        this.openSettings(afterClose);
      },
      onTouchAbility: () => {
        this.sound.init();
        if (this.turnPhase === 'IN_FLIGHT') this.triggerMidFlightOrFastForward();
      },
      onToggleXRay: () => {
        const allowed =
          this.profile.unlockedPerks?.includes('xray_weakpoint') ||
          this.battleMode === 'architect_test';
        if (!allowed) {
          this.sound.playUiClick(240);
          return;
        }
        this.sceneRenderer.xrayActive = !this.sceneRenderer.xrayActive;
        this.sound.playUiClick(740);
      },
      onSelectQuiverIndex: (idx) => {
        this.selectQuiverSlot(idx);
      },
      onSetTension: (val) => {
        if (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') {
          this.aim.tension = Math.max(0.25, Math.min(1.0, val));
          this._updateShortGuidePreview();
        }
      },
      onAimNudge: (dYaw, dPitch) => {
        if (this.screen === 'battle' && (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') && this._canLocalCommanderAct()) this._nudgeAim(dYaw, dPitch);
      },
      onFireButton: () => {
        this.fireCurrentShot();
      },
      onHotSwapLauncher: (engineId) => {
        this.hotSwapLauncher(engineId);
      },
      onTriggerWarPower: (powerId) => {
        this.activateWarPower(powerId);
      },
      onNextCampaignOp: () => {
        if (this.battleMode === 'skirmish') {
          this.startEndlessSkirmish(this.profile.skirmishWave || 1);
          return;
        }
        const nextNum = Math.min(20, (this.currentLevel.opNumber || 1) + 1);
        const nextLvl = CAMPAIGN_LEVELS[nextNum - 1];
        if (this.battleMode === 'campaign' && !opAccess(this.profile, nextNum).playable) {
          // star-gated: show the war table with the lock reason instead of starting a battle
          this.ui.modalLayer.classList.add('hidden');
          this.openScreen('campaign');
          this.worldMapUI.selectedLevelId = nextLvl.id;
          this.worldMapUI.render(this.profile);
          return;
        }
        this.startCampaignLevel(nextLvl.id, 'none');
      }
    });

    this.worldMapUI = new ConquestWorldMapUI(this.ui.screenLayer, {
      onBack: () => {
        this.sound.playUiClick();
        this.openScreen('title');
      },
      onOpenWorkshop: () => {
        this.sound.playUiClick();
        this.openScreen('workshop');
      },
      onLaunchSkirmish: () => {
        this.sound.playUiClick(660);
        this.startEndlessSkirmish(this.profile.skirmishWave || 1);
      },
      onUnlockAllOps: () => {
        this.profile.highestUnlockedOp = 20;
        this.profile.starGate = { v: 1, grandfatherOp: 20 };
        applyCampaignMilestoneUnlock(this.profile, 20);
        saveProfile(this.profile);
        this.sound.playCoinBurst();
        this.worldMapUI.render(this.profile);
      },
      onSelectLauncher: (engineId) => {
        if (this.profile.unlockedEngines.includes(engineId)) {
          this.profile.selectedEngine = engineId;
          saveProfile(this.profile);
          this.sound.playUiClick(620);
        }
      },
      onSelectVanguard: (val) => {
        this.profile.vanguardPayload = val;
        saveProfile(this.profile);
        this.sound.playUiClick(580);
      },
      onSelectPin: () => {
        this.sound.playUiClick(590);
      },
      onLaunchMission: (levelId, contractId) => {
        this.sound.playUiClick(680);
        this.startCampaignLevel(levelId, contractId);
      }
    });

    this._bindDomEvents();
    this.touch = new TouchControls(this);
    this.system = new SystemControls(this);
    this.applySettings(false);
    this.openScreen('title');
    this._awardProgress(); // an old save's stars / cleared regions count from the first load

    this.lastFrameTime = performance.now();
    requestAnimationFrame((ts) => this._loop(ts));
  }

  get settings() {
    return this.profile.settings;
  }

  applySettings(save = true) {
    const st = this.profile.settings;
    const q = st.quality === 'auto' ? this._autoQuality || resolveAutoQuality() : st.quality;
    this.sceneRenderer.setQuality(q);
    this.sceneRenderer.setAccessibility({ reducedFlash: st.reducedFlash, reducedShake: st.reducedShake });
    this.sound.setVolumes({ master: st.masterVolume, sfx: st.sfxVolume, music: st.musicVolume });
    if (save) saveProfile(this.profile);
  }

  openSettings(afterClose = null) {
    this._settingsModal = openSettingsModal(this.ui.modalLayer, this.profile.settings, {
      isMuted: () => this.system.isMuted(),
      onToggleMute: () => this.system.toggleMute(),
      fullscreenSupported: () => fullscreenSupported(),
      isFullscreen: () => isFullscreen(),
      onToggleFullscreen: () => this.system.toggleFullscreen(),
      onChange: (next) => {
        const qualityChanged = next.quality !== this.profile.settings.quality;
        this.profile.settings = normalizeSettings(next);
        if (qualityChanged) {
          this._autoQuality = null;
          this._perfSampler = { frames: 0, time: 0, stepsDown: 0 };
        }
        this.applySettings(true);
      },
      onClose: () => {
        this._settingsModal = null;
        if (afterClose) afterClose();
        else if (this.screen === 'title') this.ui.renderTitleScreen(this.profile);
      }
    });
  }

  /** Open the War Tent if a battle is running and nothing else is on screen. `why` is 'hidden' | 'hook' | 'key'. */
  pauseBattle(why = 'key') {
    if (this.screen !== 'battle' || !this.sim || this.turnPhase === 'ENDED') return false;
    if (!this.ui.modalLayer.classList.contains('hidden')) return false;
    if (this.chargeState.lmbDown || this.input.isAimDragging) this._cancelCharge();
    this.ui.openPauseModal(this.profile, this.battleMode === 'duel_online');
    return true;
  }

  resumeBattle() {
    if (this.isBattlePaused()) this.ui.modalLayer.classList.add('hidden');
  }

  /** How-to card from anywhere (title, bar button, pause menu). Returns to the pause menu if it was open. */
  openHelp() {
    this.sound.playUiClick(540);
    const wasPause = this.isBattlePaused();
    this.ui.openHowToPlay(wasPause ? () => this.ui.openPauseModal(this.profile, this.battleMode === 'duel_online') : null, this.profile);
  }

  /** Esc outside a battle: close the open card, otherwise go one step back. Returns true if it did something. */
  _escapeOutsideBattle() {
    if (this._settingsModal) {
      this._settingsModal.close();
      return true;
    }
    const layer = this.ui.modalLayer;
    if (!layer.classList.contains('hidden')) {
      layer.classList.add('hidden');
      layer.dataset.kind = '';
      return true;
    }
    if (this.screen === 'campaign' || this.screen === 'workshop' || this.screen === 'duel') {
      this.sound.playUiClick();
      this.openScreen('title');
      return true;
    }
    return false;
  }

  /** G (fullscreen) and N (sound) work on every screen. F also toggles fullscreen wherever F is not a camera key. */
  _systemHotkey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return false;
    const B = (a) => this._bindingFor(a);
    if (e.code === B('fullscreen') || (e.code === 'KeyF' && this.screen !== 'battle' && this.screen !== 'architect')) {
      e.preventDefault();
      this.system.toggleFullscreen();
      return true;
    }
    if (e.code === B('mute')) {
      e.preventDefault();
      this.system.toggleMute();
      return true;
    }
    return false;
  }

  _bindingFor(action) {
    return this.profile.settings?.bindings?.[action];
  }

  _clearCelebrationTimers() {
    this._battleRunId++;
    for (const id of this._celebrationTimers) {
      clearTimeout(id);
    }
    this._celebrationTimers = [];
  }

  openScreen(screenName) {
    this._clearCelebrationTimers();
    if (screenName !== 'battle' && screenName !== 'duel') {
      this.duelClient.disconnect();
    }

    this.screen = screenName;
    document.body.dataset.screen = screenName;
    this.architect.active = false;
    this.sceneRenderer.architectGhost.visible = false;
    this.sceneRenderer.architectGrid.visible = false;
    this.sceneRenderer.hoveredDeleteId = null;
    this.sceneRenderer.pipVisible = false;
    this.sound.stopProjectileWhistle();
    this.ui.screenLayer.classList.remove('pointer-pass');
    this.ui.updateAimReticle({ visible: false });

    if (screenName === 'title') {
      this.sceneRenderer.setWorkshopMode(false);
      this._resetTitleDemoWorld();
      this.ui.renderTitleScreen(this.profile);
      return;
    }

    if (screenName === 'campaign') {
      this.sceneRenderer.setWorkshopMode(false);
      this.ui.hideAllScreens();
      this.ui.screenLayer.classList.remove('hidden');
      const nextOpId = `op_${String(Math.min(20, this.profile.highestUnlockedOp || 1)).padStart(2, '0')}`;
      this.worldMapUI.selectedLevelId = nextOpId;
      this.worldMapUI.render(this.profile);
      return;
    }

    if (screenName === 'workshop') {
      this.sceneRenderer.setWorkshopMode(
        true,
        this.profile.selectedEngine,
        this.ui.workshopPreviewPayload
      );
      this.ui.renderWorkshopScreen(this.profile);
      return;
    }

    if (screenName === 'architect') {
      this.sceneRenderer.setWorkshopMode(false);
      this.architect.active = true;
      this.sceneRenderer.architectGrid.visible = true;
      this._refreshArchitectPreview();
      this.sceneRenderer.cameraRig.setArchitectView();
      return;
    }

    if (screenName === 'duel') {
      this.sceneRenderer.setWorkshopMode(false);
      this.ui.renderDuelLobby('Ready for Local Pass-and-Play or Online Room-Code PvP.');
      return;
    }
  }

  _resetTitleDemoWorld() {
    const showcase = CAMPAIGN_LEVELS[4];
    const demoProfile = {
      ...this.profile,
      selectedEngine: 'dragon_fireball'
    };
    this.sim = new SiegePhysicsWorld(showcase, { profile: demoProfile });
    this.sceneRenderer.rebuildWorldFromSim(this.sim, 'dragon_fireball', 'fireball');
    this.sceneRenderer.cameraRig.desiredTarget.set(6.5, 4.5, 0);
    this.sceneRenderer.cameraRig.desiredDistance = 38.0;
    this.sceneRenderer.cameraRig.desiredElevation = 0.34;
    this.titleDemoShotTimer = 1.4;
  }

  hotSwapLauncher(engineId) {
    if (!this.profile.unlockedEngines.includes(engineId)) return false;
    if (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') return false;
    this.profile.selectedEngine = engineId;
    saveProfile(this.profile);
    const engine = SIEGE_ENGINES[engineId] || SIEGE_ENGINES.trebuchet;
    this.aim.pitchDeg = Math.max(
      engine.pitchRangeDeg[0],
      Math.min(engine.pitchRangeDeg[1], this.aim.pitchDeg)
    );
    const activePayload = this.quiver[this.selectedQuiverIdx]?.payloadId || 'boulder';
    this.sceneRenderer.siegeRig.setChassis(engineId, activePayload);
    if (this.sim) this.sim.profile.selectedEngine = engineId;
    this._updateShortGuidePreview();
    this.sound.playUiClick(640);
    return true;
  }

  activateWarPower(powerId, ignoreFuryCost = false) {
    if (this.screen !== 'battle' || !this.sim || this.battleMode === 'duel_online') {
      return { ok: false };
    }
    const wpDef = COMMANDER_WAR_POWERS[powerId];
    // Hotkeys must respect the same campaign unlock gate the HUD medallions show ("Op 4" / "Op 7").
    if (!ignoreFuryCost && wpDef && (this.profile.highestUnlockedOp || 1) < (wpDef.unlockOp || 1)) {
      this.sound.playUiClick(240);
      return { ok: false, reason: `Unlocks at Op ${wpDef.unlockOp}` };
    }
    if (this.ui.isPauseOpen()) return { ok: false, reason: 'Paused' };
    const res = this.sim.triggerWarPower(powerId, ignoreFuryCost);
    if (res.ok) {
      this.sound.playWarPowerHorn(powerId);
      // Enter IN_FLIGHT watch if we were idle so turn settlement tracks incoming meteors/arrows!
      if (this.turnPhase === 'READY') {
        this.turnPhase = 'IN_FLIGHT';
        this.turnElapsed = 0;
        this.sceneRenderer.vfx.setShortLaunchGuide(null);
      }
    } else {
      this.sound.playUiClick(240);
    }
    return res;
  }

  /** Unlock each slug the rules module returned (the achievements helper ignores ones already earned). */
  _award(slugs) {
    for (const s of slugs || []) this.ach.unlock(s);
  }

  /** State-based achievements (stars, regions, first win): also credits what an old save already earned. */
  _awardProgress() {
    this._award(ACHR.progress(this.profile.campaignStars));
  }

  _handleWorkshopAction(kind, id, previewPayload) {
    let res = { ok: false };
    if (kind === 'engine') res = purchaseEngine(this.profile, id);
    else if (kind === 'payload') res = purchasePayload(this.profile, id);
    else if (kind === 'upgrade') res = purchaseUpgrade(this.profile, id);
    else if (kind === 'perk') res = purchaseOrTogglePerk(this.profile, id);

    if (res.ok) {
      saveProfile(this.profile);
      this._award(ACHR.workshop(kind, res));
      this.sound.playCoinBurst();
      this.sceneRenderer.setWorkshopMode(true, this.profile.selectedEngine, previewPayload);
      this.ui.renderWorkshopScreen(this.profile);
    } else {
      this.sound.playUiClick(240);
    }
  }

  _refreshArchitectPreview() {
    const def = this.architect.toLevelDefinition();
    this.sim = new SiegePhysicsWorld(def, { profile: this.profile });
    this.sceneRenderer.rebuildWorldFromSim(this.sim, this.profile.selectedEngine, 'boulder');
    this.ui.renderArchitectOverlay(this.architect);
  }

  _buildMissionQuiver(baseQuiver, contract) {
    const raw = [...baseQuiver];
    // Apply Vanguard Workshop Swap if player chose an unlocked payload
    if (
      this.profile.vanguardPayload &&
      this.profile.vanguardPayload !== 'default' &&
      this.profile.unlockedPayloads.includes(this.profile.vanguardPayload)
    ) {
      raw[0] = this.profile.vanguardPayload;
    }

    // Apply Contract caps to base quiver BEFORE appending paid Workshop Reserve Quiver slots!
    if (contract.ammoPenalty && raw.length > 2) {
      raw.splice(raw.length - contract.ammoPenalty, contract.ammoPenalty);
    }
    if (contract.maxAmmoCap && raw.length > contract.maxAmmoCap) {
      raw.length = contract.maxAmmoCap;
    }

    const bonusSlots = this.profile.upgrades?.quiver || 0;
    const unlockedPool = this.profile.unlockedPayloads || ['boulder'];
    for (let i = 0; i < bonusSlots; i++) {
      // Pick strongest unlocked ordnance for reserve slots
      const pick = unlockedPool[unlockedPool.length - 1 - (i % unlockedPool.length)] || 'boulder';
      raw.push(pick);
    }
    return raw.map((pid) => ({ payloadId: pid, used: false, cooldown: 0 }));
  }

  startCampaignLevel(levelIdOrNum, contractId = 'none') {
    const level = getCampaignLevel(levelIdOrNum);
    const contract = ROYAL_CONTRACTS.find((c) => c.id === contractId) || ROYAL_CONTRACTS[0];
    this.currentLevel = level;
    this.currentContract = contract;
    this.battleMode = 'campaign';
    this.quiver = this._buildMissionQuiver(level.quiver, contract);
    this.selectedQuiverIdx = 0;

    this._enterBattleWithSim(
      new SiegePhysicsWorld(level, { profile: this.profile, contract }),
      `Op ${level.opNumber}: ${level.name}`,
      contract.id === 'none' ? 'Campaign Conquest' : `Contract: ${contract.name}`
    );
  }

  startEndlessSkirmish(wave = 1) {
    const level = generateEndlessSkirmishLevel(wave);
    this.currentLevel = level;
    this.currentContract = ROYAL_CONTRACTS[0];
    this.battleMode = 'skirmish';
    this.quiver = this._buildMissionQuiver(level.quiver, this.currentContract);
    this.selectedQuiverIdx = 0;

    this._enterBattleWithSim(
      new SiegePhysicsWorld(level, { profile: this.profile }),
      level.name,
      `Royal Bounty • Wave ${wave}`
    );
  }

  startArchitectTestSiege() {
    const level = this.architect.toLevelDefinition();
    this.currentLevel = level;
    this.currentContract = ROYAL_CONTRACTS[0];
    this.battleMode = 'architect_test';
    this._award(ACHR.architectTest(this.battleMode));
    this.architect.active = false;
    this.sceneRenderer.architectGhost.visible = false;
    this.sceneRenderer.architectGrid.visible = false;

    this.quiver = level.quiver.map((pid) => ({ payloadId: pid, used: false, cooldown: 0 }));
    this.selectedQuiverIdx = 0;

    this._enterBattleWithSim(
      new SiegePhysicsWorld(level, { profile: this.profile }),
      level.name,
      'Castle Architect Test Siege'
    );
  }

  startPassAndPlayDuel() {
    this.battleMode = 'duel_local';
    this.duelClient.mode = 'pass_and_play';
    this.duelClient.names = ['Commander Vanguard', 'Commander Ironclad'];
    this.duelClient.resetCooldowns();
    this._setupDuelWorlds();
  }

  startOnlineDuelMatch(msg) {
    this.battleMode = 'duel_online';
    let customTemplate = null;
    if (msg.shareCode) {
      try {
        customTemplate = decodeCastleShareCode(msg.shareCode);
      } catch {
        customTemplate = null;
      }
    }
    this._setupDuelWorlds(customTemplate);
  }

  _setupDuelWorlds(customTemplate = null) {
    const template = customTemplate || buildDuelFortressTemplate();
    const cloneLevel = (src) => ({
      id: src.id,
      name: src.name,
      biome: src.biome,
      wind: [...(src.wind || [0, 0, 0])],
      starThresholds: [...(src.starThresholds || [3000, 5000, 7500])],
      blocks: structuredClone(src.blocks || []),
      entities: structuredClone(src.entities || []),
      constraints: structuredClone(src.constraints || [])
    });
    this.currentLevel = template;
    this.currentContract = ROYAL_CONTRACTS[0];
    this.duelTournamentProfile.selectedEngine = this.profile.selectedEngine || 'trebuchet';
    const simProfile =
      this.battleMode === 'duel_online' ? this.duelTournamentProfile : this.profile;

    this.duelSims = [
      new SiegePhysicsWorld(cloneLevel(template), { profile: simProfile }),
      new SiegePhysicsWorld(cloneLevel(template), { profile: simProfile })
    ];
    this._loadActiveDuelTurn();
  }

  _loadActiveDuelTurn() {
    const attackerSeat = this.duelClient.activeTurn;
    const defenderSeat = (attackerSeat + 1) % 2;
    const targetSim = this.duelSims[defenderSeat];

    const avail = this.duelClient.getAvailablePayloadsForSeat(attackerSeat);
    this.quiver = avail.map((p) => ({
      payloadId: p.id,
      used: false,
      cooldown: p.cooldownRemaining
    }));
    this.selectedQuiverIdx = Math.max(
      0,
      this.quiver.findIndex((q) => q.cooldown === 0)
    );

    const attackerName = this.duelClient.names[attackerSeat];
    const defenderName = this.duelClient.names[defenderSeat];
    this._enterBattleWithSim(
      targetSim,
      `${defenderName}'s Citadel`,
      `1v1 Duel • ${attackerName}'s Volley`,
      defenderSeat
    );
  }

  _enterBattleWithSim(simInstance, stageTitle, modeBadge, teamVariant = 0) {
    this._clearCelebrationTimers();
    this.screen = 'battle';
    document.body.dataset.screen = 'battle';
    this.sim = simInstance;
    this._duelFinished = false;
    this.turnPhase = 'READY';
    this.fastForward = false;
    this.turnElapsed = 0;

    this._battleEnteredAtMs = performance.now();
    this._manualAimHoldPx = 0;
    this.combo = { count: 0, timer: 0, window: 1.7, best: 0, bonusPending: 0 };
    this.killCamActive = false;
    this.sceneRenderer.cameraRig.stopKillCam();
    this.sceneRenderer.setLetterbox(false);
    this.sound.stopChargeSweep();
    this._lastLockId = null;
    this._startTutorialIfNeeded();
    this._lastAimTargetX = 18.5;
    this.chargeState.lmbDown = false;
    this.chargeState.isCharging = false;
    this.sceneRenderer.hoveredAimId = null;

    const engine = SIEGE_ENGINES[this.profile.selectedEngine] || SIEGE_ENGINES.trebuchet;
    this.aim.yawDeg = 0;
    this.aim.pitchDeg = engine.defaultPitchDeg;
    this.aim.tension = 0.78;
    this._aimGoal = null;
    this._lastAimHit = null;

    this.sceneRenderer.setWorkshopMode(false);
    this.sceneRenderer.architectGrid.visible = false;
    this.sceneRenderer.xrayActive = Boolean(
      this.profile.equippedPerks?.includes('xray_weakpoint')
    );

    const activePayload = this.quiver[this.selectedQuiverIdx]?.payloadId || 'boulder';
    this.sceneRenderer.rebuildWorldFromSim(
      this.sim,
      this.profile.selectedEngine,
      activePayload,
      teamVariant
    );
    this.sceneRenderer.cameraRig.snapBehindSiege(true);

    this.ui.showBattleHUD({
      stageName: stageTitle,
      modeBadge,
      isOnlineDuel: this.battleMode === 'duel_online'
    });
    this._refreshTutorialHint();
    this._stageTitle = stageTitle;
    this._modeBadge = modeBadge;
    this._updateShortGuidePreview();
  }

  selectQuiverSlot(idx) {
    if (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') return false;
    const slot = this.quiver[idx];
    if (!slot || slot.used || slot.cooldown > 0) return false;
    this.selectedQuiverIdx = idx;
    this.sceneRenderer.siegeRig.setLoadedPayload(slot.payloadId, true);
    this.sound.playUiClick(610);
    return true;
  }

  _canLocalCommanderAct() {
    if (this.screen !== 'battle') return false;
    if (this.battleMode === 'duel_online') {
      return this.duelClient.activeTurn === this.duelClient.localSeat;
    }
    return true;
  }

  _updateShortGuidePreview() {
    if (
      this.screen !== 'battle' ||
      (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') ||
      !this._canLocalCommanderAct()
    ) {
      this.sceneRenderer.vfx.setShortLaunchGuide(null);
      this.lastShortGuidePoints = [];
      return;
    }
    const activeEngine =
      this.battleMode === 'duel_online'
        ? this.duelTournamentProfile.selectedEngine
        : this.profile.selectedEngine;
    const activeUpgrades =
      this.battleMode === 'duel_online'
        ? this.duelTournamentProfile.upgrades
        : this.profile.upgrades;

    const launch = computeLaunchState({
      engineId: activeEngine,
      yawDeg: this.aim.yawDeg,
      pitchDeg: this.aim.pitchDeg,
      tension: this.aim.tension,
      upgrades: activeUpgrades
    });
    const pts = computeShortLaunchGuide(
      launch,
      this.sim ? this.sim.wind : [0, 0, 0],
      activeUpgrades
    );
    this.lastShortGuidePoints = pts;
    this.sceneRenderer.vfx.setShortLaunchGuide(pts);
  }

  fireCurrentShot() {
    if (this.screen !== 'battle') return null;
    if (this.isBattlePaused()) return null;
    if (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') return null;
    if (!this._canLocalCommanderAct()) return null;

    const slot = this.quiver[this.selectedQuiverIdx];
    if (!slot || slot.used || slot.cooldown > 0) return null;

    if (!this.battleMode.startsWith('duel')) {
      slot.used = true;
    } else {
      this.duelClient.recordPayloadUsed(this.duelClient.activeTurn, slot.payloadId);
    }

    this.turnPhase = 'IN_FLIGHT';
    this._aimGoal = { yawDeg: this.aim.yawDeg, pitchDeg: this.aim.pitchDeg }; // the shot leaves exactly as shown
    this.turnElapsed = 0;
    this.fastForward = false;
    this.input.isAimDragging = false;
    this.chargeState.lmbDown = false;
    this.chargeState.isCharging = false;
    this.sceneRenderer.hoveredAimId = null;
    this.ui.updateAimReticle({ visible: false });

    const engineId = this.profile.selectedEngine || 'trebuchet';
    if (this.battleMode === 'duel_online') {
      this.duelTournamentProfile.selectedEngine = engineId;
      this.sim.profile = { ...this.duelTournamentProfile, selectedEngine: engineId };
    }

    const launchSnap = computeLaunchState({
      engineId,
      yawDeg: this.aim.yawDeg,
      pitchDeg: this.aim.pitchDeg,
      tension: this.aim.tension,
      upgrades:
        this.battleMode === 'duel_online'
          ? this.duelTournamentProfile.upgrades
          : this.profile.upgrades
    });
    this.sceneRenderer.vfx.setShortLaunchGuide(null);
    this.sceneRenderer.vfx.spawnMuzzleBlast?.(launchSnap.spawnPos, launchSnap.direction, engineId);
    this.sceneRenderer.siegeRig.triggerFireAnimation();
    this.sceneRenderer.cameraRig.addShake(0.18);
    this.sound.stopChargeSweep();
    this.sound.playLaunch(engineId, this.aim.tension);
    this.sound.playMuzzleBlast(engineId, this.aim.tension);
    this._advanceTutorial('fired');
    {
      const a = ACHR.shot(this.profile.achStats, this.battleMode, engineId, slot.payloadId);
      const grew = a.stats.enginesFired.length + a.stats.payloadsFired.length !== this.profile.achStats.enginesFired.length + this.profile.achStats.payloadsFired.length;
      this.profile.achStats = a.stats;
      if (grew) saveProfile(this.profile);
      this._award(a.slugs);
    }

    const proj = this.sim.firePayload({
      payloadId: slot.payloadId,
      yawDeg: this.aim.yawDeg,
      pitchDeg: this.aim.pitchDeg,
      tension: this.aim.tension
    });

    if (this.battleMode === 'duel_online') {
      this.duelClient.sendFireVolley({
        engineId,
        payloadId: slot.payloadId,
        yawDeg: this.aim.yawDeg,
        pitchDeg: this.aim.pitchDeg,
        tension: this.aim.tension
      });
    }

    return proj;
  }

  _executeRemoteDuelVolley(msg) {
    if (this.screen !== 'battle' || this.battleMode !== 'duel_online') return;
    const engineId = msg.engineId || 'trebuchet';
    this.duelClient.recordPayloadUsed(msg.fromSeat ?? this.duelClient.activeTurn, msg.payloadId || 'boulder');
    this.sim.profile = { ...this.duelTournamentProfile, selectedEngine: engineId };
    this.sceneRenderer.siegeRig.setChassis(engineId, msg.payloadId || 'boulder');

    this.aim.yawDeg = msg.yawDeg || 0;
    this.aim.pitchDeg = msg.pitchDeg || 32;
    this.aim.tension = msg.tension || 0.78;
    this.turnPhase = 'IN_FLIGHT';
    this.turnElapsed = 0;
    this.sceneRenderer.siegeRig.triggerFireAnimation();
    this.sound.playLaunch(engineId, this.aim.tension);
    this.sound.playMuzzleBlast(engineId, this.aim.tension);
    this.sim.firePayload({
      payloadId: msg.payloadId || 'boulder',
      yawDeg: this.aim.yawDeg,
      pitchDeg: this.aim.pitchDeg,
      tension: this.aim.tension
    });
  }

  _executeRemoteDuelAbility(msg) {
    if (this.screen !== 'battle' || this.battleMode !== 'duel_online' || !this.sim) return;
    const primary = this.sim.projectiles.find((p) => p.isPrimary && !p.destroyed && !p.abilityUsed);
    if (primary && msg.pos && msg.vel) {
      primary.body.position.set(msg.pos[0], msg.pos[1], msg.pos[2]);
      primary.body.velocity.set(msg.vel[0], msg.vel[1], msg.vel[2]);
    }
    const res = this.sim.activatePayloadAbility();
    if (res.activated) {
      this.sound.playAbility(res.ability, res.pos);
    }
  }

  _handleRemoteDuelVolleyResult(msg) {
    if (this.screen !== 'battle' || this.battleMode !== 'duel_online') return;
    const defenderSeat = (msg.fromSeat + 1) % 2;
    const targetSim = this.duelSims[defenderSeat];
    if (targetSim && msg.syncState) {
      targetSim.applySyncState(msg.syncState);
    }
    this.duelClient.activeTurn = msg.nextTurn ?? (this.duelClient.activeTurn + 1) % 2;
    this._loadActiveDuelTurn();
  }

  triggerMidFlightOrFastForward() {
    if (this.screen !== 'battle' || this.turnPhase !== 'IN_FLIGHT') return { activated: false };
    if (this.isBattlePaused()) return { activated: false, reason: 'Paused' };

    // Prevent spectating defender from hijacking mid-air abilities or fastForward in Online PvP!
    if (this.battleMode === 'duel_online' && !this._canLocalCommanderAct()) {
      return { activated: false, reason: 'Spectating opponent volley' };
    }

    const primary = this.sim.projectiles.find((p) => p.isPrimary && !p.destroyed && !p.abilityUsed);
    const snapPos = primary
      ? [primary.body.position.x, primary.body.position.y, primary.body.position.z]
      : null;
    const snapVel = primary
      ? [primary.body.velocity.x, primary.body.velocity.y, primary.body.velocity.z]
      : null;

    const res = this.sim.activatePayloadAbility();
    if (res.activated) {
      this.sound.playAbility(res.ability, res.pos);
      this._advanceTutorial('ability');
      if (this.battleMode !== 'duel_online') this._award(ACHR.ability(true));
      if (this.battleMode === 'duel_online' && snapPos && snapVel) {
        this.duelClient.sendActivateAbility({ pos: snapPos, vel: snapVel });
      }
      return res;
    }

    if (this.turnElapsed > 0.75 && this.battleMode !== 'duel_online') {
      this.fastForward = true;
    }
    return { activated: false, fastForward: this.fastForward };
  }

  _handleCameraAction(act) {
    const rig = this.sceneRenderer.cameraRig;
    if (act === 'siege') rig.snapBehindSiege(false);
    else if (act === 'fortress') rig.frameFortress(false);
    else if (act === 'overview') rig.toggleOverview();
    else if (act === 'pip') {
      this.profile.pipEnabled = !this.profile.pipEnabled;
      saveProfile(this.profile);
    }
    this.sound.playUiClick(520);
  }

  _aimFromScreenCursor(clientX, clientY) {
    if (DRAG_AIM) return; // relative drag aim: the pointer position is never raycast
    if (
      this.screen !== 'battle' ||
      !this.sim ||
      (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') ||
      !this._canLocalCommanderAct() ||
      !this.ui.modalLayer.classList.contains('hidden')
    ) {
      return;
    }

    this.cursorSight.clientX = clientX;
    this.cursorSight.clientY = clientY;
    this.cursorSight.visible = true;

    const hit = this.sceneRenderer.resolveBattleAimTarget(
      clientX,
      clientY,
      this._lastAimTargetX,
      this.sim
    );
    this._lastAimHit = hit.valid ? hit : null;
    this._solveAimFromHit(hit);
  }

  _activeEngineDef() {
    const id = this.battleMode === 'duel_online' ? this.duelTournamentProfile.selectedEngine : this.profile.selectedEngine;
    return SIEGE_ENGINES[id] || SIEGE_ENGINES.trebuchet;
  }

  /** Degrees of aim per pixel of drag: the same physical swipe aims the same on every screen size. */
  _dragDegPerPx() {
    const big = Math.max(window.innerWidth || 1280, window.innerHeight || 720);
    return DRAG_AIM_REF_DEG_PER_PX * Math.max(0.8, Math.min(2.2, 1280 / big));
  }

  /** Add to yaw / pitch (degrees), clamped to the launcher's arcs. The ONLY place pointer, keys, pad and buttons change aim. */
  _nudgeAim(dYawDeg, dPitchDeg) {
    const engine = this._activeEngineDef();
    this.aim.yawDeg = Math.max(engine.yawRangeDeg[0], Math.min(engine.yawRangeDeg[1], this.aim.yawDeg + dYawDeg));
    this.aim.pitchDeg = Math.max(engine.pitchRangeDeg[0], Math.min(engine.pitchRangeDeg[1], this.aim.pitchDeg + dPitchDeg));
    this._aimGoal = null;
    this.cursorSight.inSector = true;
    this.cursorSight.outOfRange = false;
    this._updateShortGuidePreview();
    this._refreshCursorReticle();
  }

  /** Pointer drag while the button/finger is down. dx, dy in CSS pixels. Returns true if it consumed the move. */
  _aimByDrag(dx, dy, fine = false) {
    const k = this._dragDegPerPx() * (fine ? 0.25 : 1);
    this._dragAim.moved += Math.hypot(dx, dy);
    // a press that turns into a real drag is an aim gesture: drop any power charge it had started (a long frame can
    // start the charge before the first drag events are processed) and restore the power the player had set
    if (this._dragAim.moved >= DRAG_AIM_TAP_PX && this.chargeState.isCharging) {
      this.chargeState.isCharging = false;
      this.aim.tension = this.chargeState.baseTension;
      this.sound.stopChargeSweep?.();
    }
    // a moving finger is aiming, not charging: keep postponing the hold-to-charge timer until it rests
    if (!this.chargeState.isCharging && this._dragAim.moved > 4) this.chargeState.downAtMs = performance.now();
    this._nudgeAim(dx * k, -dy * k);
    return true;
  }

  /** Gamepad: left stick aims (LT = fine), A / RT fire, bumpers = power. Same angles as every other input. */
  _pollGamepad(dt) {
    const pads = typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : null;
    const gp = pads && Array.from(pads).find((g) => g && g.connected);
    if (!gp) return;
    const dz = (v) => (Math.abs(v) < 0.18 ? 0 : (Math.sign(v) * (Math.abs(v) - 0.18)) / 0.82);
    const lt = gp.buttons[6]?.value > 0.3;
    const rate = (lt ? 8 : 34) * dt;
    const sx = dz(gp.axes[0] || 0);
    const sy = dz(gp.axes[1] || 0);
    if (this.screen === 'battle' && (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') && this._canLocalCommanderAct()) {
      if (sx || sy) this._nudgeAim(sx * Math.abs(sx) * rate, -sy * Math.abs(sy) * rate);
      if (gp.buttons[4]?.pressed) { this.aim.tension = Math.max(0.25, this.aim.tension - 0.5 * dt); this._updateShortGuidePreview(); }
      if (gp.buttons[5]?.pressed) { this.aim.tension = Math.min(1, this.aim.tension + 0.5 * dt); this._updateShortGuidePreview(); }
    }
    const fire = Boolean(gp.buttons[0]?.pressed || gp.buttons[7]?.pressed);
    if (fire && !this._padPrev.fire && this.screen === 'battle' && (this.turnPhase === 'READY' || this.turnPhase === 'AIMING')) {
      this.fireCurrentShot();
    }
    this._padPrev.fire = fire;
  }

  /** Keeps the drag-aim marker pinned to the end of the preview path while the camera moves or a new turn starts. */
  _syncDragReticle() {
    if (!DRAG_AIM || this.screen !== 'battle') return;
    if (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') return;
    if (!this._canLocalCommanderAct()) return;
    const pts = this.lastShortGuidePoints;
    if (!pts || !pts.length) {
      this._updateShortGuidePreview();
      this._refreshCursorReticle();
      return;
    }
    const sp = this.sceneRenderer.projectToScreen(pts[pts.length - 1].pos);
    const last = this._dragReticleAt;
    if (!last || !sp || Math.abs(sp.x - last.x) > 0.75 || Math.abs(sp.y - last.y) > 0.75) {
      this._dragReticleAt = sp ? { x: sp.x, y: sp.y } : null;
      this._refreshCursorReticle();
    }
  }

  /** Drag-aim reticle: a fixed marker where the preview path ends, so the player sees exactly what the shot will do. */
  _placeDragReticle() {
    const pts = this.lastShortGuidePoints;
    if (pts && pts.length) {
      const sp = this.sceneRenderer.projectToScreen(pts[pts.length - 1].pos);
      if (sp && Number.isFinite(sp.x) && Number.isFinite(sp.y)) {
        this.cursorSight.clientX = sp.x;
        this.cursorSight.clientY = sp.y;
      }
    }
    this.cursorSight.visible = true;
    this.cursorSight.inSector = true;
    this.cursorSight.targetTag = 'DRAG TO AIM';
    this.cursorSight.hintText = this.chargeState.isCharging
      ? 'RELEASE TO FIRE • RIGHT-CLICK / ESC CANCEL'
      : 'DRAG = AIM • TAP = FIRE • HOLD = CHARGE';
  }

  /**
   * Re-solves the aim for the cursor's last world point (no new raycast). Used while the power sweeps so the aimed spot
   * stays pinned in the world even when the camera shakes or a block settles under the cursor (steady aim).
   */
  _resolveAimKeepingPoint() {
    if (this._lastAimHit && this.cursorSight.inSector) {
      this._solveAimFromHit(this._lastAimHit);
      return true;
    }
    return false;
  }

  _solveAimFromHit(hit) {
    if (!hit.valid) {
      this.cursorSight.inSector = false;
      this.cursorSight.outOfRange = false;
      this.cursorSight.targetTag = 'OUTSIDE ARC';
      this.cursorSight.hintText = hit.reason || 'Point forward at the enemy stronghold';
      this._refreshCursorReticle();
      return;
    }

    this._lastAimTargetX = hit.planeX || this._lastAimTargetX;
    const lockId = this.sceneRenderer.hoveredAimId;
    if (lockId && lockId !== this._lastLockId) {
      const blk = this.sim.blocks.get(lockId);
      const ent = this.sim.entities.get(lockId);
      this.sound.playTargetLock(Boolean(blk?.isKeystone || ent?.typeDef?.isObjective));
      this._advanceTutorial('aimed');
    }
    this._lastLockId = lockId;
    const activeEngine =
      this.battleMode === 'duel_online'
        ? this.duelTournamentProfile.selectedEngine
        : this.profile.selectedEngine;
    const activeUpgrades =
      this.battleMode === 'duel_online'
        ? this.duelTournamentProfile.upgrades
        : this.profile.upgrades;

    const solved = solveBallisticAimToPoint({
      engineId: activeEngine,
      targetPoint: hit.point,
      tension: this.aim.tension,
      upgrades: activeUpgrades
    });

    if (!solved.inSector) {
      this.cursorSight.inSector = false;
      this.cursorSight.outOfRange = false;
      this.cursorSight.targetTag = 'OUTSIDE ARC';
      this.cursorSight.hintText = solved.reason || 'Outside launcher yaw arc';
      this.sceneRenderer.hoveredAimId = null;
      this._refreshCursorReticle();
      return;
    }

    this.cursorSight.inSector = true;
    this.cursorSight.outOfRange = Boolean(solved.outOfRange);
    this.cursorSight.targetTag = hit.targetTag || 'FORTRESS KEEP';

    const windMag = this.sim ? Math.hypot(this.sim.wind[0] || 0, this.sim.wind[2] || 0) : 0;
    if (this.chargeState.isCharging) {
      this.cursorSight.hintText = '⚡ RELEASE TO FIRE • RIGHT-CLICK CANCEL';
    } else if (solved.outOfRange) {
      this.cursorSight.hintText = '⚡ HOLD CLICK TO CHARGE MORE POWER';
    } else if (windMag >= 1.6) {
      this.cursorSight.hintText = `💨 ${windMag.toFixed(1)}kt WIND — LEAD UPWIND`;
    } else {
      this.cursorSight.hintText = 'TAP CLICK FIRE • HOLD TO CHARGE POWER';
    }

    // Steady aim: the solved angles are a GOAL; the visible aim (barrel, guide, shot) eases to it (see _stepAimEase),
    // so a cursor crossing a block edge or the gap between two towers glides instead of snapping several degrees.
    this.cursorSight.worldPoint = [...hit.point];
    if (!this._aimGoal) {
      this.aim.yawDeg = solved.yawDeg;
      this.aim.pitchDeg = solved.pitchDeg;
    }
    this._aimGoal = { yawDeg: solved.yawDeg, pitchDeg: solved.pitchDeg };
    this._updateShortGuidePreview();
    this._refreshCursorReticle();
  }

  /**
   * Eases the visible aim toward the goal with a ~45 ms time constant (frame-rate independent). WYSIWYG: the guide and
   * the shot always use this.aim, i.e. exactly what the barrel and the dotted path show. A move larger than the cap
   * per second is rate-limited so one-pixel jumps in the sight depth cannot whip the barrel.
   */
  _stepAimEase(dt) {
    const g = this._aimGoal;
    if (!g) return;
    if (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') return;
    const dy = g.yawDeg - this.aim.yawDeg;
    const dp = g.pitchDeg - this.aim.pitchDeg;
    if (Math.abs(dy) < 0.004 && Math.abs(dp) < 0.004) {
      if (dy !== 0 || dp !== 0) {
        this.aim.yawDeg = g.yawDeg;
        this.aim.pitchDeg = g.pitchDeg;
        this._updateShortGuidePreview();
        this._refreshCursorReticle();
      }
      return;
    }
    const k = 1 - Math.exp(-Math.min(0.1, dt) / AIM_EASE_TAU_SEC);
    const maxStep = AIM_EASE_MAX_DEG_PER_SEC * Math.min(0.1, dt);
    const sy = Math.max(-maxStep, Math.min(maxStep, dy * k));
    const sp = Math.max(-maxStep, Math.min(maxStep, dp * k));
    this.aim.yawDeg += sy;
    this.aim.pitchDeg += sp;
    this._updateShortGuidePreview();
    this._refreshCursorReticle();
  }

  /** "Shots left / budget" for the HUD chip (campaign levels also show par). */
  _shotsChipText() {
    const total = this.quiver.length;
    const left = this.quiver.filter((q) => !q.used).length;
    const par = this.battleMode === 'campaign' ? this.currentLevel?.par : null;
    return par != null ? `${left} / ${total}  \u00b7  par ${par}` : `${left} / ${total}`;
  }

  _shotsChipTitle() {
    const par = this.battleMode === 'campaign' ? this.currentLevel?.par : null;
    if (par == null) return 'Shots left / total';
    const b = starShotBounds(par, this.currentLevel.quiver.length);
    return `Par ${par} shots. 3 stars: clear in ${b.three} or fewer and score high. 2 stars: ${b.two} or fewer. Out of shots = defeat.`;
  }

  _refreshCursorReticle() {
    if (
      this.screen !== 'battle' ||
      (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING') ||
      !this._canLocalCommanderAct()
    ) {
      this.ui.updateAimReticle({ visible: false });
      return;
    }
    if (DRAG_AIM) this._placeDragReticle();
    this.ui.updateAimReticle({
      visible: this.cursorSight.visible,
      curX: this.cursorSight.clientX,
      curY: this.cursorSight.clientY,
      bandFrom: this.lastShortGuidePoints.length ? this.sceneRenderer.projectToScreen(this.lastShortGuidePoints[0].pos) : null,
      tension: this.aim.tension,
      pitchDeg: this.aim.pitchDeg,
      yawDeg: this.aim.yawDeg,
      inSector: this.cursorSight.inSector,
      isCharging: this.chargeState.isCharging,
      outOfRange: this.cursorSight.outOfRange,
      targetTag: this.cursorSight.targetTag,
      hintText: this.cursorSight.hintText
    });
  }

  /**
   * Cancels an in-progress Hold-to-Charge without firing (Right-Click, Escape, pointercancel).
   * Restores the power the player had before they started holding.
   */
  _cancelCharge() {
    if (!this.chargeState.lmbDown && !this.input.isAimDragging) return false;
    this.chargeState.lmbDown = false;
    this.chargeState.isCharging = false;
    this.chargeState.cancelledUntilUp = true;
    this.input.isAimDragging = false;
    this.aim.tension = this.chargeState.baseTension;
    if (this.turnPhase === 'AIMING') this.turnPhase = 'READY';
    this.sound.stopChargeSweep?.();
    this._updateShortGuidePreview();
    this._refreshCursorReticle();
    this.sound.playUiClick(320);
    return true;
  }

  _bindDomEvents() {
    window.addEventListener('resize', () => this.sceneRenderer.onResize());
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

    this.canvas.addEventListener('pointerleave', () => {
      if (!this.chargeState.lmbDown) {
        this.cursorSight.visible = false;
        this.sceneRenderer.hoveredAimId = null;
        this.ui.updateAimReticle({ visible: false });
      }
    });

    this.canvas.addEventListener('pointerdown', (e) => {
      this.sound.init();
      if (this.input.gestureActive) return;
      this.input.pointerStartX = e.clientX;
      this.input.pointerStartY = e.clientY;
      this.input.pointerX = e.clientX;
      this.input.pointerY = e.clientY;

      if (e.button === 2 || e.button === 1) {
        // Right-Click cancels active Hold-to-Charge cleanly without wasting ammo!
        // (Only reached when right is pressed first; a right press while left is already held is a
        // chorded press that browsers deliver as pointermove, handled there.)
        if (this.chargeState.lmbDown) {
          this._cancelCharge();
          return;
        }
        this.input.isOrbitDragging = true;
        return;
      }

      if (e.button !== 0) return;

      // Workshop Left-Drag spins the 3D Turntable intuitively!
      if (this.screen === 'workshop') {
        this.isWorkshopTurntableDragging = true;
        return;
      }

      // Castle Architect Snap Placement
      if (this.screen === 'architect' && this.architect.active) {
        if (this.architect.handleCanvasClick(e.clientX, e.clientY)) {
          this.sound.playImpact('stone', 0.45);
          this._refreshArchitectPreview();
        }
        return;
      }

      // Battle Mid-Flight Left-Click -> Activate Siege Payload Ability!
      if (this.screen === 'battle' && this.turnPhase === 'IN_FLIGHT') {
        this.triggerMidFlightOrFastForward();
        return;
      }

      // Battle Ready -> Crater-Kings-Style Direct 3D Cursor Aim + Tap-to-Fire / Hold-to-Charge!
      if (this.screen === 'battle' && this.turnPhase === 'READY' && this._canLocalCommanderAct()) {
        if (performance.now() - this._battleEnteredAtMs < 220) return;
        if (!this.ui.modalLayer.classList.contains('hidden')) return;

        if (DRAG_AIM) {
          this._dragAim = { moved: 0 };
          this.cursorSight.inSector = true;
          this._aimGoal = null;
        } else if (this._manualAimHoldPx <= 0) {
          this._aimFromScreenCursor(e.clientX, e.clientY);
        }

        // Guard against confusing off-target clicks (e.g., clicking on your own camp or behind launcher):
        // Orbit the camera instead of wasting a boulder!
        if (!this.cursorSight.inSector && this._manualAimHoldPx <= 0) {
          this.input.isOrbitDragging = true;
          this.sound.playUiClick(300);
          return;
        }

        this.input.isAimDragging = true;
        this.turnPhase = 'AIMING';
        this.chargeState.lmbDown = true;
        this.chargeState.downAtMs = performance.now();
        this.chargeState.isCharging = false;
        this.chargeState.chargeDir = 1;
        this.chargeState.wheelAdjusted = false;
        this.chargeState.baseTension = this.aim.tension;
        this._refreshCursorReticle();
      }
    });

    window.addEventListener('pointermove', (e) => {
      // Two-finger touch gesture (pinch / orbit) is owned by TouchControls: never aim or fire from it.
      if (this.input.gestureActive) return;
      // Chorded button press: Right-Click while Left is held arrives as a pointermove whose
      // `buttons` bitmask gains bit 2 (Pointer Events spec), never as a second pointerdown.
      if (this.chargeState.lmbDown && (e.buttons & 2)) {
        this._cancelCharge();
        return;
      }
      const dx = e.clientX - this.input.pointerX;
      const dy = e.clientY - this.input.pointerY;
      this.input.pointerX = e.clientX;
      this.input.pointerY = e.clientY;

      if (this.isWorkshopTurntableDragging && this.screen === 'workshop') {
        this.sceneRenderer.turntableSpinGroup.rotation.y += dx * 0.012;
        return;
      }

      if (this.input.isOrbitDragging) {
        if (this.screen === 'workshop') {
          this.sceneRenderer.turntableSpinGroup.rotation.y += dx * 0.012;
        } else {
          this.sceneRenderer.cameraRig.orbitByDrag(dx, dy);
        }
        return;
      }

      if (this.screen === 'architect' && this.architect.active) {
        this.architect.updateGhostFromPointer(e.clientX, e.clientY);
        return;
      }

      if (
        this.screen === 'battle' &&
        (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') &&
        this._canLocalCommanderAct()
      ) {
        if (DRAG_AIM) {
          if (this.chargeState.lmbDown && !this.chargeState.cancelledUntilUp) this._aimByDrag(dx, dy, e.shiftKey);
          return;
        }
        if (this._manualAimHoldPx > 0) {
          this._manualAimHoldPx = Math.max(0, this._manualAimHoldPx - Math.hypot(dx, dy));
          if (this._manualAimHoldPx > 0) return;
        }
        if (e.target === this.canvas || this.chargeState.lmbDown) {
          this._aimFromScreenCursor(e.clientX, e.clientY);
        }
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.input.gestureActive) return;
      if (e.button === 2 || e.button === 1) {
        this.input.isOrbitDragging = false;
        return;
      }
      this.input.isOrbitDragging = false;
      this.isWorkshopTurntableDragging = false;
      if (e.button === 0) this.chargeState.cancelledUntilUp = false;

      if (this.chargeState.lmbDown && e.button === 0) {
        const wasCharging = this.chargeState.isCharging;
        this.chargeState.lmbDown = false;
        this.chargeState.isCharging = false;
        this.input.isAimDragging = false;
        const draggedToAim = DRAG_AIM && this._dragAim.moved >= DRAG_AIM_TAP_PX && !wasCharging;
        if (draggedToAim) {
          // a drag only aims; the next tap (or FIRE / Space) shoots, so a player can fine-tune with several drags
          this.sound.stopChargeSweep();
          this.turnPhase = 'READY';
          this._refreshCursorReticle();
        } else if (
          this.screen === 'battle' &&
          (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') &&
          (this.cursorSight.inSector || this._manualAimHoldPx > 0)
        ) {
          this.fireCurrentShot();
        } else {
          this.sound.stopChargeSweep();
          this.turnPhase = 'READY';
          this._refreshCursorReticle();
        }
      }
    });

    // Mouse Wheel: Tunes Charge Power while holding Left-Click (or Alt), otherwise zooms Full-Map 3D Camera!
    this.canvas.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        if ((this.chargeState.lmbDown || e.altKey) && this.screen === 'battle') {
          this.chargeState.wheelAdjusted = true;
          this.aim.tension = Math.max(0.28, Math.min(1.0, this.aim.tension - Math.sign(e.deltaY) * 0.04));
          this.sound.playTensionCreak(this.aim.tension);
          if (this._manualAimHoldPx <= 0 && !DRAG_AIM) {
            this._aimFromScreenCursor(this.input.pointerX, this.input.pointerY);
          } else {
            this._updateShortGuidePreview();
            this._refreshCursorReticle();
          }
          return;
        }
        this.sceneRenderer.cameraRig.zoomByWheel(e.deltaY);
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
      if (e.repeat && (e.code === 'Escape' || e.code === this._bindingFor('fullscreen') || e.code === this._bindingFor('mute'))) return;
      if (e.code === 'Escape' && this.screen !== 'battle' && this.screen !== 'architect') {
        if (this._escapeOutsideBattle()) {
          e.preventDefault();
          return;
        }
      }
      if (this._systemHotkey(e)) return;
      this.input.keysDown.add(e.code);

      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.sceneRenderer.cameraRig.setSpyglass(true);
      }

      if (this.screen === 'architect') {
        if (e.code === 'Escape') {
          if (this._escapeOutsideBattle()) return;
          this.openScreen('title');
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
          e.preventDefault();
          if (this.architect.undo()) this._refreshArchitectPreview();
        } else if (e.code === 'KeyR') {
          this.architect.rotateTool();
          this.ui.renderArchitectOverlay(this.architect);
        } else if (e.code === 'Delete' || e.code === 'Backspace') {
          if (this.architect.deleteNearestAtPointer(this.input.pointerX, this.input.pointerY)) {
            this._refreshArchitectPreview();
          }
        }
        return;
      }

      if (this.screen !== 'battle') return;

      if (e.code === 'Escape' && this._settingsModal) {
        this._settingsModal.close();
        return;
      }
      if (e.code === 'Escape') {
        if (this.chargeState.lmbDown || this.input.isAimDragging) {
          this._cancelCharge();
        } else if (this.ui.modalLayer.classList.contains('hidden')) {
          this.pauseBattle('key');
        } else if (this.turnPhase !== 'ENDED') {
          this.ui.modalLayer.classList.add('hidden');
        }
        return;
      }

      // While the War Tent (pause) or a result card is open, battle hotkeys must not fire shots,
      // trigger abilities or spend Fury behind the modal.
      if (!this.ui.modalLayer.classList.contains('hidden')) return;

      const B = (a) => this._bindingFor(a);
      if (e.code === B('fire') && (this.turnPhase === 'READY' || this.turnPhase === 'AIMING')) {
        e.preventDefault();
        this.fireCurrentShot();
        return;
      }

      if (e.code === B('ability')) {
        e.preventDefault();
        if (this.turnPhase === 'IN_FLIGHT') {
          this.triggerMidFlightOrFastForward();
        }
        return;
      }

      if (e.code === B('powerDown')) {
        this.aim.tension = Math.max(0.25, this.aim.tension - 0.05);
        this._updateShortGuidePreview();
        return;
      }
      if (e.code === B('powerUp')) {
        this.aim.tension = Math.min(1.0, this.aim.tension + 0.05);
        this._updateShortGuidePreview();
        return;
      }

      if (e.code === B('camSiege')) this._handleCameraAction('siege');
      else if (e.code === B('camKeep')) this._handleCameraAction('fortress');
      else if (e.code === B('camMap')) this._handleCameraAction('overview');
      else if (e.code === 'KeyP') this._handleCameraAction('pip');
      else if (e.code === 'KeyX') {
        const allowed =
          this.profile.unlockedPerks?.includes('xray_weakpoint') ||
          this.battleMode === 'architect_test';
        if (allowed) this.sceneRenderer.xrayActive = !this.sceneRenderer.xrayActive;
      } else if (e.code.startsWith('Digit')) {
        const idx = Number(e.code.replace('Digit', '')) - 1;
        if (idx >= 0 && idx < this.quiver.length) this.selectQuiverSlot(idx);
      } else if (e.code === 'KeyZ') {
        this.activateWarPower('flaming_arrows');
      } else if (e.code === 'KeyV') {
        this.activateWarPower('seismic_quake');
      } else if (e.code === 'KeyB') {
        this.activateWarPower('meteor_barrage');
      } else if (e.code === 'BracketLeft') {
        this.aim.tension = Math.max(0.25, this.aim.tension - 0.05);
        this._updateShortGuidePreview();
      } else if (e.code === 'BracketRight') {
        this.aim.tension = Math.min(1.0, this.aim.tension + 0.05);
        this._updateShortGuidePreview();
      }
    });

    window.addEventListener('keyup', (e) => {
      this.input.keysDown.delete(e.code);
      if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
        this.sceneRenderer.cameraRig.setSpyglass(false);
      }
    });
  }

  _updateContinuousFineAim(dt) {
    if (this.screen !== 'battle' || (this.turnPhase !== 'READY' && this.turnPhase !== 'AIMING')) {
      return;
    }
    const keys = this.input.keysDown;
    const kL = this._bindingFor('aimLeft');
    const kR = this._bindingFor('aimRight');
    const kU = this._bindingFor('aimUp');
    const kD = this._bindingFor('aimDown');
    const hasArrow = keys.has(kL) || keys.has(kR) || keys.has(kU) || keys.has(kD);
    if (!hasArrow) return;

    const engine = SIEGE_ENGINES[this.profile.selectedEngine] || SIEGE_ENGINES.trebuchet;
    const rate = (this.sceneRenderer.cameraRig.spyglassActive ? 12 : 28) * dt;

    if (DRAG_AIM) {
      this._nudgeAim((keys.has(kR) ? rate : 0) - (keys.has(kL) ? rate : 0), (keys.has(kU) ? rate : 0) - (keys.has(kD) ? rate : 0));
      return;
    }
    if (keys.has(kL)) this.aim.yawDeg -= rate;
    if (keys.has(kR)) this.aim.yawDeg += rate;
    if (keys.has(kU)) this.aim.pitchDeg += rate;
    if (keys.has(kD)) this.aim.pitchDeg -= rate;

    this._manualAimHoldPx = 65;
    this._aimGoal = null;
    this.aim.yawDeg = Math.max(engine.yawRangeDeg[0], Math.min(engine.yawRangeDeg[1], this.aim.yawDeg));
    this.aim.pitchDeg = Math.max(
      engine.pitchRangeDeg[0],
      Math.min(engine.pitchRangeDeg[1], this.aim.pitchDeg)
    );
    this._updateShortGuidePreview();
    this._refreshCursorReticle();
  }

  // ---------------------------------------------------------------------------------------------
  // Combat feedback: combo streak meter
  // ---------------------------------------------------------------------------------------------
  _registerComboHit(pos, weight = 1) {
    if (this.screen !== 'battle' || this.battleMode === 'duel_online') return;
    const c = this.combo;
    c.count += weight;
    c.timer = c.window;
    c.best = Math.max(c.best, c.count);
    this._award(ACHR.combo(c.count));
    const tiers = [
      [12, 'CATACLYSM!'],
      [8, 'RAMPAGE!'],
      [5, 'DEVASTATING!'],
      [3, 'COMBO!']
    ];
    for (const [n, label] of tiers) {
      if (c.count >= n && (c.lastTier || 0) < n) {
        c.lastTier = n;
        this.sound.playComboStinger(n);
        this.ui.spawnFloatingPopup(`x${c.count} ${label}`, pos || [16, 7, 0], 'gold');
        break;
      }
    }
  }

  _comboLabel(count) {
    return count >= 12 ? 'CATACLYSM' : count >= 8 ? 'RAMPAGE' : count >= 5 ? 'DEVASTATING' : 'COMBO';
  }

  /** Combo ends: bank a score bonus for streaks of 3+ (x3 = 120 ... x10 = 1000). */
  _finishCombo() {
    const c = this.combo;
    if (c.count >= 3 && this.sim && this.battleMode !== 'duel_online') {
      const bonus = Math.round(40 * c.count + 6 * c.count * c.count);
      this.sim.score += bonus;
      this.ui.spawnFloatingPopup(`COMBO x${c.count} BONUS +${bonus}`, [15.5, 8.5, 0], 'keystone');
    }
    c.count = 0;
    c.timer = 0;
    c.lastTier = 0;
  }

  _updateCombo(dt) {
    const c = this.combo;
    if (c.count > 0) {
      c.timer -= dt;
      if (c.timer <= 0) this._finishCombo();
    }
    this.ui.updateCombo({
      count: c.count,
      frac: c.count > 0 ? Math.max(0, c.timer / c.window) : 0,
      label: this._comboLabel(c.count)
    });
  }

  // ---------------------------------------------------------------------------------------------
  // Kill-cam: the King (any boss) or the very last objective of a siege
  // ---------------------------------------------------------------------------------------------
  _startKillCam(pos, label) {
    if (this.killCamActive || this.battleMode === 'duel_online') return;
    this.killCamActive = true;
    this._killCamEndsAt = performance.now() + 2300;
    this.sceneRenderer.cameraRig.startKillCam(pos, 2.3);
    this.sceneRenderer.setLetterbox(true);
    this.sceneRenderer.flashScreen(0.28);
    this.ui.showKillCamBanner(label);
    this.sound.playKillCamBoom();
    if (this.sim) {
      this.sim.timeScale = 0.25;
      this.sim.slowMoTimer = Math.max(this.sim.slowMoTimer || 0, 1.5);
      this.sim.slowMoTriggeredThisShot = true;
    }
  }

  _updateKillCam() {
    if (!this.killCamActive) return;
    if (performance.now() >= this._killCamEndsAt || this.screen !== 'battle') {
      this.killCamActive = false;
      this.sceneRenderer.cameraRig.stopKillCam();
      this.sceneRenderer.setLetterbox(false);
      this.ui.showKillCamBanner('');
    }
  }

  // ---------------------------------------------------------------------------------------------
  // First-battle tutorial coach (Op 1, until completed once; can be re-enabled in Settings)
  // ---------------------------------------------------------------------------------------------
  _startTutorialIfNeeded() {
    const want =
      this.battleMode === 'campaign' &&
      this.currentLevel?.opNumber === 1 &&
      this.profile.settings.showTutorialHints &&
      !this.profile.tutorialDone;
    this.tutorial = { step: want ? 0 : -1 };
  }

  _tutorialText() {
    const touch = this.touch?.isTouchDevice;
    switch (this.tutorial.step) {
      case 0:
        return touch ? '① Drag your finger on the battlefield to aim (lift does not fire)' : '① Hold the mouse button and drag to aim — the dotted path shows the shot';
      case 1:
        return touch ? '② Tap anywhere or press FIRE to shoot • long-press to charge more power' : '② Tap to fire • hold still to charge power';
      case 2:
        return touch ? '③ Tap ⚡ while it flies to split the shot!' : '③ Click / Space while it flies to trigger the payload ability!';
      case 3:
        return '④ Knock out ★ keystones to topple towers — defeat every target to win';
      default:
        return '';
    }
  }

  _refreshTutorialHint() {
    this.ui.setTutorialHint(this.tutorial.step >= 0 ? this._tutorialText() : '');
  }

  _advanceTutorial(evt) {
    if (this.tutorial.step < 0) return;
    const order = ['aimed', 'fired', 'ability', 'done'];
    const idx = order.indexOf(evt);
    if (evt === 'charged' && this.tutorial.step === 1) return; // charging is fine, wait for the shot
    if (idx === this.tutorial.step || (evt === 'fired' && this.tutorial.step === 0)) {
      this.tutorial.step = evt === 'fired' ? 2 : this.tutorial.step + 1;
      if (evt === 'ability') {
        this.tutorial.step = 3;
        const id = setTimeout(() => {
          if (this.tutorial.step === 3) {
            this.tutorial.step = -1;
            this.profile.tutorialDone = true;
            saveProfile(this.profile);
            this._refreshTutorialHint();
          }
        }, 6000);
        this._celebrationTimers.push(id);
      }
      this._refreshTutorialHint();
    }
  }

  /** Brief impact freeze. A 140 ms cooldown after each one stops a long collapse from turning into a slideshow. */
  _requestHitStop(sec) {
    const now = performance.now();
    if (now < (this._hitStopCooldownUntil || 0)) return;
    this._hitStopRemaining = Math.max(this._hitStopRemaining, Math.min(0.14, sec));
    this._hitStopCooldownUntil = now + this._hitStopRemaining * 1000 + 140;
  }

  _processSimEvents() {
    if (!this.sim) return;
    const events = this.sim.drainEvents();
    const isLava = this.sim.levelDef.biome === 'ironcrown';

    for (const ev of events) {
      if (ev.type === 'ability_activated') {
        this.sceneRenderer.vfx.spawnAbilityBurst(ev.ability, ev.pos);
      } else if (ev.type === 'frost_nova') {
        this.sound.playImpact('ice', 1.25, ev.pos);
        this.sceneRenderer.vfx.spawnFrostNova(ev.pos, ev.radius);
        this.sceneRenderer.cameraRig.addShake(0.45);
      } else if (ev.type === 'chain_lightning') {
        this.sound.playLightningArc(ev.origin);
        this.sceneRenderer.cameraRig.addShake(0.32);
      } else if (ev.type === 'war_power') {
        this.ui.spawnFloatingPopup(ev.label, ev.pos, 'keystone');
        this.sceneRenderer.cameraRig.addShake(0.55);
      } else if (ev.type === 'constraint_snapped') {
        this.sound.playConstraintSnap(ev.pos);
        this.sceneRenderer.vfx.spawnDustPlume(ev.pos, 0.55);
      } else if (ev.type === 'projectile_impact') {
        // Every first contact has weight: power (0..1) = speed x mass. Sound layer, shake, chips + sparks, freeze on a big one.
        const pw = Math.min(1, Math.max(0, (ev.speed - 5) / 32) * Math.min(1.3, Math.max(0.55, Math.sqrt(ev.mass || 10) / 3.6)));
        if (ev.isPrimary || pw > 0.3) {
          this.sound.playHeavyHit(ev.audioType, pw, ev.pos);
          this.sceneRenderer.cameraRig.addShake(0.08 + 0.42 * pw);
          this.sceneRenderer.vfx.spawnImpactBurst({ pos: ev.pos, power: pw, colorHex: ev.colorHex, materialId: ev.materialId || 'stone_pillar' });
          if (pw > 0.72) this.sceneRenderer.flashScreen(0.1 + 0.12 * pw);
          if (pw > 0.45) this._requestHitStop(0.035 + 0.05 * pw); // 50-85 ms freeze on a heavy slam
        }
      } else if (ev.type === 'entity_hit') {
        const tgt = this.sim.entities.get(ev.entityId);
        if (tgt && !tgt.defeated) {
          const pw = Math.min(1, Math.max(0.25, ev.dmg / 55));
          this.sound.playArmorHit(pw, ev.pos);
          this.sceneRenderer.vfx.spawnEntityHit(ev.pos, pw);
          this.sceneRenderer.flinchEntity?.(ev.entityId, pw);
          this.sceneRenderer.cameraRig.addShake(0.1 + 0.2 * pw);
          this._requestHitStop(0.04 + 0.035 * pw);
          if (ev.hpRatio > 0) this.ui.spawnFloatingPopup(`-${Math.round(ev.dmg)}`, ev.pos, 'normal');
        }
      } else if (ev.type === 'block_hit') {
        const wHit = Math.min(1, Math.sqrt(Math.max(0.2, ev.mass || 1)) / 4);
        this.sound.playImpact(ev.audioType, 0.3 + 0.35 * wHit, ev.pos);
        if (ev.colorHex != null && ev.dmg > 24) {
          this.sceneRenderer.vfx.spawnImpactBurst({ pos: ev.pos, power: Math.min(0.55, 0.15 + 0.3 * wHit + ev.dmg / 400), colorHex: ev.colorHex, materialId: ev.materialId });
        }
      } else if (ev.type === 'structure_creak') {
        this.sound.playStructureCreak(ev.pos, ev.intensity);
      } else if (ev.type === 'block_shattered') {
        // Impact weight: sound, shake, dust and hit-stop scale with the block's mass (w = 0..1)
        const w = Math.min(1, Math.sqrt(Math.max(0.2, ev.mass || 1)) / 4);
        this._registerComboHit(ev.pos, ev.isKeystone ? 2 : 1);
        if (this.battleMode !== 'duel_online') this._award(ACHR.keystone(ev.isKeystone));
        this.sound.playImpact(ev.audioType, 0.55 + 0.45 * w, ev.pos);
        this.sceneRenderer.vfx.spawnBlockShatter(ev);
        this.sceneRenderer.cameraRig.addShake(ev.isKeystone ? 0.34 + 0.2 * w : 0.07 + 0.26 * w);
        if (w > 0.4) this.sceneRenderer.vfx.spawnDustPlume(ev.pos, 0.3 + 0.6 * w);
        if (ev.isKeystone) {
          this._requestHitStop(0.06 + 0.04 * w); // 60-100 ms
          this.sceneRenderer.triggerScreenShockwave?.(ev.pos);
        } else if (w > 0.75) {
          this._requestHitStop(0.04);
        }
      } else if (ev.type === 'explosion') {
        this.sound.playExplosion(ev.radius / 7.5, ev.pos);
        this.sceneRenderer.vfx.spawnExplosion(ev.pos, ev.radius, false);
        this.sceneRenderer.triggerScreenShockwave?.(ev.pos);
        this.sceneRenderer.cameraRig.addShake(0.68);
        this.sceneRenderer.flashScreen(Math.min(0.32, 0.12 + ev.radius * 0.02));
        this._requestHitStop(Math.min(0.1, 0.06 + ev.radius * 0.006)); // 60-100 ms
      } else if (ev.type === 'fire_shatter') {
        this.sound.playFireShatter(ev.pos);
        this.sceneRenderer.vfx.spawnExplosion(ev.pos, ev.radius * 0.75, true);
      } else if (ev.type === 'entity_defeated') {
        this._registerComboHit(ev.pos, ev.isTreasure ? 1 : 2);
        this._award(ACHR.entityDefeated(this.battleMode, ev.entityType, ev.isBoss));
        if (!ev.isTreasure) {
          // Ragdoll flail: tell the renderer which defender just got launched (limbs flail, then fade)
          this.sceneRenderer.startEntityRagdoll?.(ev.entityId, ev.pos);
        }
        const objsLeft = this.sim.getRemainingObjectives().remaining;
        if (!ev.isTreasure && (ev.isBoss || (objsLeft === 0 && !this.battleMode.startsWith('duel')))) {
          const label = ev.entityType === 'iron_king'
            ? 'THE IRON KING FALLS!'
            : ev.isBoss
            ? 'THE CROWN VAULT SHATTERS!'
            : 'LAST DEFENDER DOWN!';
          this._startKillCam(ev.pos, label);
        }
        if (ev.isTreasure) {
          this.sound.playCoinBurst();
          this.sceneRenderer.vfx.spawnCoinBurst(ev.pos, 16);
        } else {
          // A defender going down is the payoff: crunch + falling cry, shake, spark burst, freeze (bosses: bigger and longer)
          this.sound.playEntityKO(ev.pos, Boolean(ev.isBoss));
          this.sound.playImpact('iron', 0.75, ev.pos);
          this.sceneRenderer.cameraRig.addShake(ev.isBoss ? 0.75 : 0.32);
          this.sceneRenderer.vfx.spawnImpactBurst({ pos: ev.pos, power: ev.isBoss ? 1 : 0.7, colorHex: 0x9aa3b2, materialId: 'iron_vault' });
          this.sceneRenderer.flashScreen(ev.isBoss ? 0.3 : 0.12);
          this._requestHitStop(ev.isBoss ? 0.14 : 0.09);
        }
        this.ui.spawnFloatingPopup(
          ev.label,
          ev.pos,
          ev.isTreasure ? 'gold' : ev.isBoss ? 'keystone' : 'crush'
        );
      } else if (ev.type === 'floating_popup') {
        this.ui.spawnFloatingPopup(ev.text, ev.pos, ev.style || 'normal');
      } else if (ev.type === 'moat_splash') {
        this.sound.playMoatSplash(isLava, ev.pos);
        this.sceneRenderer.vfx.spawnMoatSplash(ev.pos, isLava);
      } else if (ev.type === 'slow_mo_collapse') {
        this.sceneRenderer.cameraRig.focusCollapseZone(ev.pos);
        this.sceneRenderer.cameraRig.addShake(0.5);
      } else if (ev.type === 'ground_impact') {
        this.sound.stopProjectileWhistle();
        this.sceneRenderer.vfx.spawnDustPlume(ev.pos, 0.85);
        this.sceneRenderer.vfx.spawnScorchDecal(ev.pos, 1.4);
      }
    }
  }

  _checkTurnTransition(simScaledDt) {
    if (this.screen !== 'battle' || !this.sim) return;

    if (this.turnPhase === 'IN_FLIGHT') {
      this.turnElapsed += simScaledDt;

      const anvilDrop = this.sim.projectiles.find(
        (p) => p.payloadId === 'colossus_anvil_drop' && !p.destroyed
      );
      const tracked =
        anvilDrop || this.sim.projectiles.find((p) => p.isPrimary && !p.destroyed);
      if (tracked && !tracked.hasImpacted) {
        const pos = [tracked.body.position.x, tracked.body.position.y, tracked.body.position.z];
        const spd = tracked.body.velocity.length();
        if (!this.killCamActive) this.sceneRenderer.cameraRig.trackProjectilePos(pos);
        this.sound.updateProjectileWhistle(spd, pos[1], tracked.body.velocity.y);
        this.sceneRenderer.pipVisible = Boolean(this.profile.pipEnabled && pos[0] > -12);
      } else {
        this.sound.stopProjectileWhistle();
        if (this.turnElapsed > 3.2) {
          this.sceneRenderer.pipVisible = false;
        }
      }

      // In Online 1v1 Duel, ONLY the authoritative shooter transitions turns & broadcasts sync!
      if (this.battleMode === 'duel_online' && !this._canLocalCommanderAct()) {
        return;
      }

      const objs = this.sim.getRemainingObjectives();
      if (objs.remaining === 0) {
        this._handleStageVictory();
        return;
      }

      if ((this.turnElapsed > 1.2 && this.sim.isTurnSettled()) || this.turnElapsed > 8.5) {
        this.sceneRenderer.pipVisible = false;
        this.fastForward = false;
        if (this.combo.count > 0) this._finishCombo();

        if (this.battleMode.startsWith('duel')) {
          this._advanceDuelTurn();
          return;
        }

        const nextIdx = this.quiver.findIndex((q) => !q.used);
        if (nextIdx === -1) {
          this._handleStageDefeat();
        } else {
          this.selectedQuiverIdx = nextIdx;
          this.turnPhase = 'READY';
          this.sceneRenderer.siegeRig.setLoadedPayload(this.quiver[nextIdx].payloadId, true);
          this.sceneRenderer.cameraRig.snapBehindSiege(false);
          this._updateShortGuidePreview();
        }
      }
    }
  }

  _advanceDuelTurn() {
    const objs = this.sim.getRemainingObjectives();
    const crownVault = Array.from(this.sim.entities.values()).find((e) => e.type === 'crown_vault');
    if ((crownVault && crownVault.defeated) || objs.remaining === 0) {
      const winnerSeat = this.duelClient.activeTurn;
      this.duelClient.sendVaultDestroyed(winnerSeat);
      this._finishDuelMatch(winnerSeat);
      return;
    }

    if (this.battleMode === 'duel_online') {
      const syncState = this.sim.exportSyncState();
      this.duelClient.sendVolleyResult({ syncState });
    }
    this.duelClient.activeTurn = (this.duelClient.activeTurn + 1) % 2;
    this._loadActiveDuelTurn();
  }

  _finishDuelMatch(winnerSeat, customTitle = null) {
    if (this.turnPhase === 'ENDED' && this.screen === 'battle' && this._duelFinished) return;
    this._duelFinished = true;
    this._clearCelebrationTimers();
    this.turnPhase = 'ENDED';
    const isOnline = this.battleMode === 'duel_online';
    // Online: only the winning seat sees a victory; the loser gets a defeat card + consolation.
    const localWon = !isOnline || winnerSeat === this.duelClient.localSeat;
    if (localWon) this.sound.playVictoryFanfare();
    else this.sound.playDefeatHorn();
    const duelGold = localWon ? 150 : 40;
    const winnerName = this.duelClient.names[winnerSeat] || 'Commander';
    this.ui.showStageResultModal({
      victory: localWon,
      title: customTitle || `${winnerName} Wins the Siege Duel!`,
      stars: 3,
      finalScore: this.sim ? this.sim.score : 0,
      unusedAmmoCount: 0,
      unusedAmmoGold: 0,
      totalGold: duelGold,
      destructionPercent: this.sim ? this.sim.getDestructionPercent() : 100,
      maxDominoStreak: this.sim ? this.sim.maxDominoStreak : 0,
      hasNextOp: false,
      isArchitectTest: false,
      isDuel: true,
      isOnlineDuel: isOnline,
      duelWinnerName: winnerName
    });
    this.profile.crownGold += duelGold;
    saveProfile(this.profile);
  }

  _handleStageVictory() {
    if (this.battleMode.startsWith('duel')) {
      const winnerSeat = this.duelClient.activeTurn;
      this.duelClient.sendVaultDestroyed(winnerSeat);
      this._finishDuelMatch(winnerSeat);
      return;
    }

    const runId = this._battleRunId;
    this.turnPhase = 'CELEBRATING';
    this.sceneRenderer.pipVisible = false;
    this.sound.stopProjectileWhistle();
    if (this.combo.count > 0) this._finishCombo();

    // Frame the demolished fortress ruins dramatically during victory salute!
    if (!this.killCamActive) this.sceneRenderer.cameraRig.frameFortress(false);

    const unusedSlots = this.quiver.filter((q) => !q.used);
    const unusedCount = unusedSlots.length;
    const salvageMult = this.profile.equippedPerks?.includes('salvage_greed') ? 1.35 : 1.0;
    const contractMult = this.currentContract.goldMultiplier || 1.0;
    const perSlotGold = Math.round(45 * salvageMult * contractMult);

    unusedSlots.forEach((slot, i) => {
      const tid = setTimeout(() => {
        if (this._battleRunId !== runId || this.screen !== 'battle') return;
        slot.used = true;
        const burstPos = [15.5 + (i - 1) * 2.4, 5.2 + (i % 2) * 1.4, (i - 1) * 2.2];
        this.sceneRenderer.vfx.spawnCoinBurst(burstPos, 18);
        this.sound.playCoinBurst();
        this.ui.spawnFloatingPopup(
          this.battleMode === 'architect_test'
            ? 'UNUSED AMMO +650 PTS'
            : `UNUSED AMMO +${perSlotGold} GOLD`,
          burstPos,
          'gold'
        );
      }, i * 220);
      this._celebrationTimers.push(tid);
    });

    const killCamLeft = this.killCamActive ? Math.max(0, this._killCamEndsAt - performance.now()) : 0;
    const delayMs = Math.max(450, unusedCount * 240 + 420, killCamLeft + 250);
    const endTid = setTimeout(() => {
      if (this._battleRunId !== runId || this.screen !== 'battle') return;
      this.turnPhase = 'ENDED';
      this.sound.playVictoryFanfare();

      const res = computeStageResult({
        victory: true,
        score: this.sim.score,
        rawGold: this.sim.rawGold,
        unusedAmmoCount: unusedCount,
        starThresholds: this.currentLevel.starThresholds,
        shotsUsed: this.currentLevel.quiver.length - unusedCount,
        par: this.currentLevel.par ?? null,
        budget: this.currentLevel.par != null ? this.currentLevel.quiver.length : null,
        contractMultiplier: contractMult,
        hasSalvageCharter: Boolean(this.profile.equippedPerks?.includes('salvage_greed'))
      });

      let newlyUnlocked = [];
      if (this.battleMode === 'campaign') {
        this.profile.crownGold += res.totalGold;
        const prevStars = this.profile.campaignStars[this.currentLevel.id] || 0;
        if (res.stars > prevStars) this.profile.campaignStars[this.currentLevel.id] = res.stars;
        const prevHigh = this.profile.campaignHighScores[this.currentLevel.id] || 0;
        if (res.finalScore > prevHigh) {
          this.profile.campaignHighScores[this.currentLevel.id] = res.finalScore;
        }
        if (this.currentLevel.opNumber >= (this.profile.highestUnlockedOp || 1)) {
          this.profile.highestUnlockedOp = Math.min(20, this.currentLevel.opNumber + 1);
        }
        newlyUnlocked = applyCampaignMilestoneUnlock(this.profile, this.currentLevel.opNumber);
        if (this.currentLevel.opNumber === 1 && !this.profile.tutorialDone) {
          // Winning the first battle completes the coach even if the ability step was skipped.
          this.profile.tutorialDone = true;
          if (this.tutorial) this.tutorial.step = -1;
          this.ui.setTutorialHint('');
        }
        saveProfile(this.profile);
        this._awardProgress();
      } else if (this.battleMode === 'skirmish') {
        this.profile.crownGold += res.totalGold;
        this.profile.skirmishWave = (this.profile.skirmishWave || 1) + 1;
        saveProfile(this.profile);
      }
      this._award(ACHR.victory(this.battleMode));

      this.ui.showStageResultModal({
        victory: true,
        title: this.currentLevel.name,
        stars: res.stars,
        finalScore: res.finalScore,
        starThresholds: this.currentLevel.starThresholds,
        unusedAmmoCount: unusedCount,
        unusedAmmoGold: res.unusedAmmoGold,
        totalGold: this.battleMode === 'architect_test' ? 0 : res.totalGold,
        destructionPercent: this.sim.getDestructionPercent(),
        maxDominoStreak: this.sim.maxDominoStreak,
        hasNextOp:
          (this.battleMode === 'campaign' && this.currentLevel.opNumber < 20) ||
          this.battleMode === 'skirmish',
        starTotal: totalCampaignStars(this.profile),
        nextOpGate:
          this.battleMode === 'campaign' && this.currentLevel.opNumber < 20
            ? opAccess(this.profile, this.currentLevel.opNumber + 1)
            : null,
        isArchitectTest: this.battleMode === 'architect_test',
        isDuel: false,
        newlyUnlocked
      });
    }, delayMs);
    this._celebrationTimers.push(endTid);
  }

  _handleStageDefeat() {
    this._clearCelebrationTimers();
    this.turnPhase = 'ENDED';
    this.sound.playDefeatHorn();
    const consolationGold = Math.round(this.sim.rawGold * 0.35);
    if ((this.battleMode === 'campaign' || this.battleMode === 'skirmish') && consolationGold > 0) {
      this.profile.crownGold += consolationGold;
      saveProfile(this.profile);
    }

    this.ui.showStageResultModal({
      victory: false,
      title: `${this.currentLevel.name} — Out of Ordnance`,
      stars: 0,
      finalScore: this.sim.score,
      starThresholds: this.currentLevel.starThresholds,
      unusedAmmoCount: 0,
      unusedAmmoGold: 0,
      totalGold: consolationGold,
      destructionPercent: this.sim.getDestructionPercent(),
      maxDominoStreak: this.sim.maxDominoStreak,
      hasNextOp: false,
      isArchitectTest: this.battleMode === 'architect_test',
      isDuel: false
    });
  }

  _syncBattleHud() {
    if (this.screen !== 'battle' || !this.sim) return;
    const objs = this.sim.getRemainingObjectives();
    const primary = this.sim.projectiles.find((p) => p.isPrimary && !p.destroyed);
    const canActivate = Boolean(
      this.turnPhase === 'IN_FLIGHT' &&
        this._canLocalCommanderAct() &&
        primary &&
        !primary.abilityUsed &&
        (!primary.hasImpacted || primary.payloadId === 'thunder_keg')
    );

    const activeSlot = this.quiver[this.selectedQuiverIdx];
    const pDef = PAYLOAD_TYPES[activeSlot?.payloadId || 'boulder'];

    const quiverItems = this.quiver.map((q, idx) => {
      const def = PAYLOAD_TYPES[q.payloadId] || PAYLOAD_TYPES.boulder;
      return {
        shortName: def.shortName,
        hint: def.abilityHint,
        selected: idx === this.selectedQuiverIdx && !q.used && q.cooldown === 0,
        disabled: q.used || q.cooldown > 0,
        subLabel: q.used ? 'FIRED' : q.cooldown > 0 ? `CD ${q.cooldown}T` : def.abilityName
      };
    });

    let statusLabel = 'DRAG TO AIM • TAP TO FIRE • HOLD TO CHARGE';
    if (!this._canLocalCommanderAct()) statusLabel = 'OPPONENT VOLLEY IN PROGRESS...';
    else if (this.chargeState.isCharging) statusLabel = 'CHARGING POWER — RELEASE TO HURL!';
    else if (!this.cursorSight.inSector && this.cursorSight.visible) {
      statusLabel = 'AIM FORWARD AT FORTRESS KEEP';
    } else if (this.turnPhase === 'AIMING') {
      statusLabel = this._dragAim.moved >= DRAG_AIM_TAP_PX ? 'AIMING — LIFT, THEN TAP TO FIRE' : 'RELEASE TO HURL • RIGHT-CLICK CANCEL';
    } else if (this.turnPhase === 'IN_FLIGHT') {
      statusLabel = canActivate ? 'CLICK / SPACE TO ACTIVATE!' : 'SPACEBAR FAST-FORWARD';
    } else if (this.turnPhase === 'CELEBRATING') {
      statusLabel = 'VICTORY SALUTE!';
    }

    let duelBannerText = '';
    if (this.battleMode.startsWith('duel') && this.duelSims[0] && this.duelSims[1]) {
      const att = this.duelClient.names[this.duelClient.activeTurn];
      const p1Dest = this.duelSims[0].getDestructionPercent();
      const p2Dest = this.duelSims[1].getDestructionPercent();
      duelBannerText = `${att}'s Volley • ${this.duelClient.names[0]} Keep: ${p1Dest}% Dmg | ${this.duelClient.names[1]} Keep: ${p2Dest}% Dmg`;
    }

    const canFireNow =
      (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') &&
      this._canLocalCommanderAct() &&
      Boolean(activeSlot && !activeSlot.used && activeSlot.cooldown === 0);

    const xrayAllowed =
      Boolean(this.profile.unlockedPerks?.includes('xray_weakpoint')) ||
      this.battleMode === 'architect_test';

    this.ui.updateBattleHUD({
      stageName: this._stageTitle,
      modeBadge: this._modeBadge,
      objectivesRemaining: objs.remaining,
      objectivesTotal: objs.total,
      destructionPercent: this.sim.getDestructionPercent(),
      score: this.sim.score,
      shotsText: this._shotsChipText(),
      shotsTitle: this._shotsChipTitle(),
      gold: this.profile.crownGold + this.sim.rawGold,
      wind: this.sim.wind,
      cameraAzimuth: this.sceneRenderer.cameraRig.azimuth,
      engineId: this.profile.selectedEngine || 'trebuchet',
      engineName: SIEGE_ENGINES[this.profile.selectedEngine]?.name || 'War Trebuchet',
      enginePassive: SIEGE_ENGINES[this.profile.selectedEngine]?.passiveName || 'Counterweight Loft',
      unlockedEngines: this.profile.unlockedEngines || ['trebuchet'],
      canSwapLauncher:
        (this.turnPhase === 'READY' || this.turnPhase === 'AIMING') &&
        !this.battleMode.startsWith('duel'),
      fury: this.sim.fury || 0,
      highestUnlockedOp: this.profile.highestUnlockedOp || 1,
      totalStars: totalCampaignStars(this.profile),
      isOnlineDuel: this.battleMode === 'duel_online',
      tension: this.aim.tension,
      pitchDeg: this.aim.pitchDeg,
      yawDeg: this.aim.yawDeg,
      statusLabel,
      canFireNow,
      canActivateAbility: canActivate,
      inFlight: this.turnPhase === 'IN_FLIGHT',
      abilityBannerText: pDef ? `${pDef.abilityName.toUpperCase()}!` : 'ACTIVATE!',
      duelBannerText,
      overviewActive: this.sceneRenderer.cameraRig.overviewActive,
      pipEnabled: this.profile.pipEnabled,
      xrayActive: this.sceneRenderer.xrayActive,
      xrayAllowed,
      spyglassActive: this.sceneRenderer.cameraRig.spyglassActive,
      pipVisible: this.sceneRenderer.pipVisible,
      quiverItems,
      quiverSignature: quiverItems.map((i) => `${i.shortName}:${i.selected}:${i.subLabel}`).join('|')
    });
  }

  /**
   * Auto quality: if the visible battle averages > 30 ms/frame over ~3 s, step down one preset
   * (high -> medium -> low). Never steps up on its own; hidden tabs are ignored.
   */
  _sampleAutoQuality(dt) {
    if (this.profile.settings.quality !== 'auto' || document.visibilityState !== 'visible') return;
    const ps = this._perfSampler;
    if (ps.stepsDown >= 2) return;
    // Skip the warm-up after entering a battle (first-use shader compiles are not steady-state cost).
    if (performance.now() - (this._battleEnteredAtMs || 0) < 2500) return;
    if (!ps.samples) ps.samples = [];
    // One-off hitches (shader compile, GC, tab switch) are not representative: drop them.
    if (dt < 0.2) ps.samples.push(dt);
    ps.time += dt;
    if (ps.time < 3) return;
    const sorted = ps.samples.slice().sort((a, b) => a - b);
    ps.samples = [];
    ps.time = 0;
    if (sorted.length < 20) return;
    const medianMs = sorted[Math.floor(sorted.length / 2)] * 1000;
    ps.lastMedianMs = medianMs;
    if (medianMs <= 30) return;
    // Changing quality re-uploads shadow maps / resizes buffers: only do it while the player is
    // aiming (READY), never mid-flight or during a collapse, so the step-down itself never hitches a shot.
    if (this.turnPhase !== 'READY') {
      ps.pendingStep = true;
      return;
    }
    this._stepAutoQualityDown();
  }

  _stepAutoQualityDown() {
    const ps = this._perfSampler;
    ps.pendingStep = false;
    const cur = this.sceneRenderer.quality;
    const next = cur === 'high' ? 'medium' : cur === 'medium' ? 'low' : null;
    if (!next) return;
    ps.stepsDown++;
    this._autoQuality = next;
    this.sceneRenderer.setQuality(next);
  }

  isBattlePaused() {
    return this.screen === 'battle' && this.ui.isPauseOpen();
  }

  _loop(now) {
    const rawFrameDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    // War Tent (pause) open: freeze the battle completely — no physics, no turn clock, no charging.
    if (this.isBattlePaused()) {
      if (this.chargeState.lmbDown) this._cancelCharge();
      this.sound.stopProjectileWhistle();
      this.sceneRenderer.cameraRig.update(rawFrameDt, new Set());
      this.sceneRenderer.render();
      requestAnimationFrame((ts) => this._loop(ts));
      return;
    }

    // Crisp AAA 38ms Hit-Stop Impact Freeze on Keystone Breaks & Explosions!
    let rawDt = rawFrameDt;
    if (this._hitStopRemaining > 0) {
      this._hitStopRemaining = Math.max(0, this._hitStopRemaining - rawFrameDt);
      rawDt = 0.0012;
    }

    // Hold-Left-Click Smooth Power Sweep (Crater-Kings-Style Hold >= 185ms charges Power smoothly!)
    if (
      this.chargeState.lmbDown &&
      this.screen === 'battle' &&
      (this.turnPhase === 'AIMING' || this.turnPhase === 'READY') &&
      !this.chargeState.wheelAdjusted &&
      !(DRAG_AIM && this._dragAim.moved >= DRAG_AIM_TAP_PX) && // once a press became a drag it is an aim gesture: never charge
      this.profile.settings.chargeMode !== 'tap'
    ) {
      if (now - this.chargeState.downAtMs >= 185) {
        if (!this.chargeState.isCharging) {
          this.sound.startChargeSweep();
          this._advanceTutorial('charged');
        }
        this.chargeState.isCharging = true;
        this.sound.updateChargeSweep(this.aim.tension);
        this.aim.tension += this.chargeState.chargeDir * rawFrameDt * 0.78;
        if (this.aim.tension >= 1.0) {
          this.aim.tension = 1.0;
          this.chargeState.chargeDir = -1;
        } else if (this.aim.tension <= 0.34) {
          this.aim.tension = 0.34;
          this.chargeState.chargeDir = 1;
        }
        this.sound.playTensionCreak(this.aim.tension);
        if (this._manualAimHoldPx <= 0 && !DRAG_AIM) {
          if (!this._resolveAimKeepingPoint()) {
            this._aimFromScreenCursor(this.cursorSight.clientX, this.cursorSight.clientY);
          }
        } else {
          this._updateShortGuidePreview();
          this._refreshCursorReticle();
        }
      }
    }

    if (this.screen === 'title' && this.sim) {
      this.sceneRenderer.cameraRig.desiredAzimuth += rawDt * 0.14;
      this.sim.step(rawDt);
      // Drain events silently for VFX only (no audio spam before user clicks!)
      const demoEvents = this.sim.drainEvents();
      for (const ev of demoEvents) {
        if (ev.type === 'block_shattered') this.sceneRenderer.vfx.spawnBlockShatter(ev);
        else if (ev.type === 'explosion') this.sceneRenderer.vfx.spawnExplosion(ev.pos, ev.radius, false);
        else if (ev.type === 'ability_activated') this.sceneRenderer.vfx.spawnAbilityBurst(ev.ability, ev.pos);
      }
      this.titleDemoShotTimer -= rawDt;
      if (this.titleDemoShotTimer <= 0) {
        if (this.sim.getDestructionPercent() > 58) {
          this._resetTitleDemoWorld();
        } else {
          this.sceneRenderer.siegeRig.triggerFireAnimation();
          const demoPayloads = ['fireball', 'cluster', 'boulder'];
          const pick = demoPayloads[Math.floor(Math.random() * demoPayloads.length)];
          this.sim.firePayload({
            payloadId: pick,
            yawDeg: (Math.random() - 0.5) * 14,
            pitchDeg: 31 + Math.random() * 6,
            tension: 0.78
          });
          this.titleDemoShotTimer = 4.6;
        }
      }
    }

    this._updateContinuousFineAim(rawDt);
    this._pollGamepad(rawFrameDt);
    if (this._aimTrace) this._aimTrace.push({ t: now, yaw: this.aim.yawDeg, pitch: this.aim.pitchDeg, tension: this.aim.tension });
    if (this.screen === 'battle') this._stepAimEase(rawDt);
    this._syncDragReticle();
    if (this.screen === 'battle') {
      this._updateCombo(rawFrameDt);
      this._updateKillCam();
      this._sampleAutoQuality(rawFrameDt);
      if (this._perfSampler.pendingStep && this.turnPhase === 'READY') this._stepAutoQualityDown();
    }

    if (this.sim && this.screen === 'battle') {
      const steps = this.fastForward ? 3 : 1;
      for (let s = 0; s < steps; s++) {
        this.sim.step(rawDt);
      }
      this._processSimEvents();
      this._checkTurnTransition(rawDt * steps * (this.sim.timeScale || 1.0));
    }

    this.sceneRenderer.siegeRig.update(rawDt, {
      yawDeg: this.aim.yawDeg,
      pitchDeg: this.aim.pitchDeg,
      tension: this.aim.tension,
      isReady: this.turnPhase === 'READY' || this.turnPhase === 'AIMING'
    });

    this.sceneRenderer.cameraRig.update(rawDt, this.input.keysDown);
    this.sceneRenderer.syncSim(this.sim, rawDt);
    this.ui.updatePopups(rawDt, (wp) => this.sceneRenderer.projectToScreen(wp));
    this._syncBattleHud();

    this.sceneRenderer.render();
    requestAnimationFrame((ts) => this._loop(ts));
  }
}

const app = new KeepCrusherApp();

/**
 * Expose window.__SIEGE__ Debug & Verification Hooks for Automated Testing
 */
window.__SIEGE__ = {
  features: FEATURES,
  app,
  getState() {
    const sim = app.sim;
    const objs = sim ? sim.getRemainingObjectives() : { remaining: 0, total: 0 };
    return {
      screen: app.screen,
      battleMode: app.battleMode,
      turnPhase: app.turnPhase,
      levelId: app.currentLevel?.id || null,
      opNumber: app.currentLevel?.opNumber || 0,
      crownGold: app.profile.crownGold,
      selectedEngine: app.profile.selectedEngine,
      unlockedEngines: [...app.profile.unlockedEngines],
      unlockedPayloads: [...app.profile.unlockedPayloads],
      upgrades: { ...app.profile.upgrades },
      aim: { ...app.aim },
      quiver: app.quiver.map((q) => ({ ...q })),
      selectedPayload: app.quiver[app.selectedQuiverIdx]?.payloadId || null,
      score: sim ? sim.score : 0,
      fury: sim ? Math.round(sim.fury) : 0,
      blocksTotal: sim ? sim.blocksTotal : 0,
      blocksDestroyed: sim ? sim.blocksDestroyed : 0,
      destructionPercent: sim ? sim.getDestructionPercent() : 0,
      maxDominoStreak: sim ? sim.maxDominoStreak : 0,
      objectives: objs,
      projectilesActive: sim ? sim.projectiles.filter((p) => !p.destroyed).length : 0,
      shortGuideCount: app.lastShortGuidePoints.length,
      shortGuideMaxTime:
        app.lastShortGuidePoints.length > 0
          ? app.lastShortGuidePoints[app.lastShortGuidePoints.length - 1].t
          : 0,
      ghostTrailCount: sim ? sim.previousGhostTrail.length : 0,
      architectUndoCount: app.architect.undoStack.length,
      camera: {
        distance: Number(app.sceneRenderer.cameraRig.distance.toFixed(2)),
        desiredDistance: Number(app.sceneRenderer.cameraRig.desiredDistance.toFixed(2)),
        azimuth: Number(app.sceneRenderer.cameraRig.azimuth.toFixed(2)),
        elevation: Number(app.sceneRenderer.cameraRig.elevation.toFixed(2)),
        overviewActive: app.sceneRenderer.cameraRig.overviewActive,
        spyglassActive: app.sceneRenderer.cameraRig.spyglassActive
      },
      pipVisible: app.sceneRenderer.pipVisible
    };
  },
  openScreen(name) {
    app.openScreen(name);
    return this.getState();
  },
  startCampaignLevel(idOrNum, contractId = 'none') {
    app.startCampaignLevel(idOrNum, contractId);
    return this.getState();
  },
  startSkirmish(wave = 1) {
    app.startEndlessSkirmish(wave);
    return this.getState();
  },
  setAim({ yawDeg, pitchDeg, tension }) {
    app._manualAimHoldPx = 65;
    app._aimGoal = null;
    app.cursorSight.inSector = true;
    if (yawDeg !== undefined) app.aim.yawDeg = yawDeg;
    if (pitchDeg !== undefined) app.aim.pitchDeg = pitchDeg;
    if (tension !== undefined) app.aim.tension = tension;
    app._updateShortGuidePreview();
    return { ...app.aim };
  },
  aimTrace(on = true) {
    app._aimTrace = on ? [] : null;
    return true;
  },
  takeAimTrace() {
    const t = app._aimTrace || [];
    if (app._aimTrace) app._aimTrace = [];
    return t;
  },
  getAim() {
    return { ...app.aim, guide: app.lastShortGuidePoints.map((q) => [...q.pos]) };
  },
  /** Test/automation helper: ballistic solve to a world point, then set the aim (same angles a player would drag to). */
  aimAt(x, y, z) {
    const r = solveBallisticAimToPoint({
      engineId: app.profile.selectedEngine,
      targetPoint: [x, y, z],
      tension: app.aim.tension,
      upgrades: app.profile.upgrades
    });
    if (r.inSector) this.setAim({ yawDeg: r.yawDeg, pitchDeg: r.pitchDeg });
    return r;
  },
  selectPayload(idOrIndex) {
    if (typeof idOrIndex === 'number') {
      app.selectQuiverSlot(idOrIndex);
    } else {
      const idx = app.quiver.findIndex((q) => q.payloadId === idOrIndex && !q.used);
      if (idx >= 0) app.selectQuiverSlot(idx);
    }
    return app.quiver[app.selectedQuiverIdx]?.payloadId;
  },
  fire() {
    const p = app.fireCurrentShot();
    return Boolean(p);
  },
  activateAbility() {
    return app.triggerMidFlightOrFastForward();
  },
  hotSwapLauncher(engineId) {
    return app.hotSwapLauncher(engineId);
  },
  triggerWarPower(powerId, ignoreFury = false) {
    return app.activateWarPower(powerId, ignoreFury);
  },
  grantGold(amount = 5000) {
    app.profile.crownGold += amount;
    saveProfile(app.profile);
    return app.profile.crownGold;
  },
  unlockAllForTest() {
    app.profile.highestUnlockedOp = 20;
    app.profile.starGate = { v: 1, grandfatherOp: 20 };
    app.profile.crownGold = Math.max(app.profile.crownGold, 12000);
    app.profile.unlockedEngines = Object.keys(SIEGE_ENGINES);
    app.profile.unlockedPayloads = Object.keys(PAYLOAD_TYPES);
    saveProfile(app.profile);
    return this.getState();
  }
};
