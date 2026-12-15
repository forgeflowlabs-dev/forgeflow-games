import { randomHandles } from './ffg_handles.js';
import * as THREE from 'three';
import {
  AI_COLORS,
  CIRCUIT_MUSIC,
  ITEMS,
  LAPS,
  MENU_MUSIC,
  PHYSICS,
  RIVAL_COUNT,
  TRACK_HALF_WIDTH,
  TRACKS,
  VEHICLES,
} from './config.js';
import { RaceAudio } from './audio.js';
import { RaceFX } from './fx.js';
import { ItemWorld, rollItem, useItem, applyStun } from './items.js';
import { clamp, formatTime, lerp, ordinal, wrapAngle } from './math.js';
import { Track } from './track.js';
import { buildVehicleMesh, setBoostVisual, setGroundOffset } from './vehicles.js';
import { installSettings } from './settings.js';
import { createAchievements } from './ffg_achievements.js';
import { ACH_DEFS, createTracker } from './achievements.js';
import { createGrandPrix } from './modes/grand-prix.js';
import { createTimeTrial } from './modes/time-trial.js';
import { createBattle } from './modes/battle-arena.js';
import {
  FixedStepper,
  SIM_DT,
  integrateKart,
  groundAndWalls,
  aiControl,
  rampSteer,
  ensureDriveState,
  forwardFromYaw,
  lapFromS,
} from './drive.js';
import { InputManager, DEVICE_LABEL } from './input.js';
import { RenderPipeline, AdaptiveQuality, makeSky, paintSky, QUALITY } from './render.js';

class Racer {
  constructor(id, callsign, vehicleId, isPlayer) {
    this.id = id;
    this.callsign = callsign;
    this.isPlayer = isPlayer;
    this.vehicle = VEHICLES[vehicleId] || VEHICLES.prism;
    this.mesh = buildVehicleMesh(this.vehicle);
    this.position = new THREE.Vector3();
    this.velocity = new THREE.Vector3();
    this.forward = new THREE.Vector3(0, 0, 1);
    this.right = new THREE.Vector3(1, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.roll = 0;
    this.speed = 0;
    this.trackS = 0;
    this.lateral = 0;
    this.lap = 1;
    this.lapMax = 1;
    this.cpIndex = 0;
    this.finished = false;
    this.finishTime = 0;
    this.alive = true;
    this.turbine = 40;
    this.drifting = false;
    this.driftDir = 0;
    this.item = null;
    this.itemCooldown = 0;
    this.stun = 0;
    this.phasing = false;
    this.phaseTimer = 0;
    this.veil = false;
    this.veilTimer = 0;
    this.overclockTimer = 0;
    this.steerInvert = 0;
    this.speedMul = 1;
    this.progress = 0;
    this.skill = 1;
    this.onTrack = true;
    this._lastS = 0;
    this._sparkT = 0;
    this._trailT = 0;
    this._bumpT = 0;
    this._skidT = 0;
    // Jump + hazard recovery
    this.vy = 0;
    this.hopY = 0;
    this.airborne = false;
    this.hopCd = 0;
    this.hazardIFrames = 0;
    this.stuckT = 0;
    // progress watchdog (wrong-way / no-progress recovery)
    this._bestS = -1e9;
    this._noProg = 0;
    this._wrongT = 0;
    this.wrongWay = false;
    ensureDriveState(this);
  }
}

const _samp = {
  pos: new THREE.Vector3(),
  tangent: new THREE.Vector3(),
  side: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  s: 0,
  index: 0,
};
const HINT_KEY = 'gridrush_hint_seen_v2';

export class GridRushGame {
  constructor() {
    this.canvas = document.getElementById('game-canvas');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    this.renderer.setSize(innerWidth, innerHeight);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.enabled = false;

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.1, 6000);
    this.clock = new THREE.Clock();
    this.ambient = new THREE.AmbientLight(0x3a2260, 0.55);
    this.sun = new THREE.DirectionalLight(0xffaa88, 1.35);
    this.sun.position.set(50, 90, 30);
    this.hemi = new THREE.HemisphereLight(0x6688cc, 0x220811, 0.55);
    this.scene.add(this.ambient, this.sun, this.hemi);

    // Kart-following light: tints the road under the player's kart (the only
    // dynamic point light, so its shader cost is fixed).
    this.rim = new THREE.PointLight(0x00f0ff, 0, 18, 2);
    this.rim.position.set(0, 40, 0);
    this.scene.add(this.rim);

    this.sky = makeSky();
    this.scene.add(this.sky);
    this.pipeline = new RenderPipeline(this.renderer, this.scene, this.camera);

    this.keys = new Set();
    this.mouseDown = new Set();
    this.track = null;
    this.itemWorld = new ItemWorld(this.scene);
    this.fx = new RaceFX(this.scene);
    this.fx.attachCamera(this.camera);
    this.sfx = new RaceAudio();
    this.racers = [];
    this.player = null;
    this.phase = 'menu';
    this.mode = null; // active game mode (Grand Prix etc.); null = single race
    this.battleRules = 'kos'; // Battle Arena ruleset selected in the menu: 'kos' | 'survival'
    this.playing = false;
    this.paused = false;
    this.countdown = 0;
    this._lastCount = 4;
    this.raceTime = 0;
    this.simTime = 0;
    this.trackId = 'prism_boulevard';
    this.vehicleId = 'prism';
    this.callsign = 'PILOT';
    this.finishedOrder = [];
    this.tmp = new THREE.Vector3();
    this.tmp2 = new THREE.Vector3();
    this.camPos = new THREE.Vector3();
    this._camOff = new THREE.Vector3();
    this._camLook = new THREE.Vector3();
    this._camYaw = null;
    this._camYawVel = 0;
    this.music = null;
    this.time = 0;
    this._spaceWasDown = false;
    this._kbSteer = 0;
    this._padJump = false;
    this._mouseX = (typeof innerWidth === 'number' ? innerWidth : 1280) / 2;
    this._cruising = false;
    this._cruiseAnchorX = 0;
    this._respawnCd = 0;
    this.settings = null; // set by installSettings()
    // Portal achievements (guests keep local progress and re-send on sign-in); progress key 'ffg_ach_grid-rush' is new
    this.ach = createTracker(createAchievements({ game: 'grid-rush', defs: ACH_DEFS }));
    this.stepper = new FixedStepper();
    this.adaptive = new AdaptiveQuality();
    this._rankCache = null;
    this._aiOut = {};

    this.els = {
      menu: document.getElementById('menu'),
      hud: document.getElementById('hud'),
      pause: document.getElementById('pause'),
      results: document.getElementById('results'),
      resultsTitle: document.getElementById('results-title'),
      resultsStats: document.getElementById('results-stats'),
      banner: document.getElementById('mode-banner'),
      countdown: document.getElementById('countdown'),
      toast: document.getElementById('race-toast'),
      pos: document.getElementById('hud-pos'),
      lap: document.getElementById('hud-lap'),
      speed: document.getElementById('hud-speed'),
      time: document.getElementById('hud-time'),
      leaders: document.getElementById('hud-leaders'),
      item: document.getElementById('hud-item'),
      itemName: document.getElementById('hud-item-name'),
      turbine: document.getElementById('bar-turbine'),
      turbineN: document.getElementById('bar-turbine-n'),
      callsign: document.getElementById('callsign'),
      minimap: document.getElementById('minimap'),
      vStats: document.getElementById('vehicle-stats'),
      circuitName: document.getElementById('circuit-name'),
      circuitBlurb: document.getElementById('circuit-blurb'),
      chassisName: document.getElementById('chassis-name'),
      metaCircuit: document.getElementById('meta-circuit'),
      metaChassis: document.getElementById('meta-chassis'),
      chassisPreview: document.getElementById('chassis-preview'),
      wrongWay: document.getElementById('hud-wrongway'),
      gauge: document.getElementById('speed-gauge'),
      device: document.getElementById('hud-device'),
      hint: document.getElementById('ctrl-hint'),
    };
    this.minimapCtx = this.els.minimap?.getContext('2d') || null;

    this.initChassisPreview();
    installSettings(this); // sets this.settings (live values object)
    this.input = new InputManager(this);
    this.input.onDeviceChange = () => this.refreshDeviceChip();
    this.applyGraphics(this.settings.graphics);
    this.applyFxSettings();
    this.camera.fov = this.settings.fov;
    this.camera.updateProjectionMatrix();
    this.applyVolume();
    this.bindUI();
    this.drawAllCircuitMaps();
    this.refreshSelectionUI();
    this.refreshDeviceChip();

    window.addEventListener('resize', () => {
      this.camera.aspect = innerWidth / innerHeight;
      this.camera.updateProjectionMatrix();
      this.pipeline.resize();
      this._updatePixelScale();
      this.resizeChassisPreview();
    });
    this.wirePauseShell();
    this.wireMute();
    this._wireMenuAudio();
    this.animate();
  }

  initChassisPreview() {
    const canvas = this.els.chassisPreview;
    if (!canvas) {
      this.preview = null;
      return;
    }
    this.preview = {
      renderer: new THREE.WebGLRenderer({
        canvas,
        antialias: true,
        alpha: true,
        powerPreference: 'low-power',
      }),
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(38, 1, 0.1, 40),
      mesh: null,
      vehicleId: null,
    };
    const pr = this.preview;
    pr.renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
    pr.renderer.setClearColor(0x000000, 0);
    pr.renderer.outputColorSpace = THREE.SRGBColorSpace;
    pr.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    pr.renderer.toneMappingExposure = 1.1;
    try {
      // showroom reflections for the clear-coat paint
      const pm = new THREE.PMREMGenerator(pr.renderer);
      import('three/addons/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
        pr.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
        pr.scene.environmentIntensity = 0.7;
        pm.dispose();
      });
    } catch (e) {}
    pr.scene.add(new THREE.AmbientLight(0x8899cc, 0.45));
    const key = new THREE.DirectionalLight(0xffffff, 1.6);
    key.position.set(4, 6, 5);
    pr.scene.add(key);
    const fill = new THREE.PointLight(0x00f0ff, 6, 20);
    fill.position.set(-3, 2, 2);
    pr.scene.add(fill);
    const rim = new THREE.PointLight(0xff2bd6, 6, 18);
    rim.position.set(2, 1, -3);
    pr.scene.add(rim);
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(3.2, 48),
      new THREE.MeshBasicMaterial({ color: 0x00f0ff, transparent: true, opacity: 0.08, toneMapped: false })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -0.35;
    pr.scene.add(floor);
    pr.camera.position.set(0, 2.0, 7.2);
    pr.camera.lookAt(0, 0.35, 0);
    this.resizeChassisPreview();
    this.setChassisPreview(this.vehicleId);
  }

  resizeChassisPreview() {
    if (!this.preview || !this.els.chassisPreview) return;
    const canvas = this.els.chassisPreview;
    const w = canvas.clientWidth || 420;
    const h = canvas.clientHeight || 260;
    this.preview.renderer.setSize(w, h, false);
    this.preview.camera.aspect = w / Math.max(1, h);
    this.preview.camera.updateProjectionMatrix();
  }

  setChassisPreview(vehicleId) {
    if (!this.preview) return;
    const def = VEHICLES[vehicleId] || VEHICLES.prism;
    if (this.preview.mesh) {
      this.preview.scene.remove(this.preview.mesh);
      this.preview.mesh.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) {
          if (Array.isArray(o.material)) o.material.forEach((m) => m.dispose());
          else o.material.dispose();
        }
      });
      this.preview.mesh = null;
    }
    const mesh = buildVehicleMesh(def);
    mesh.scale.setScalar(1.15);
    if (mesh.userData.shadow) mesh.userData.shadow.visible = false;
    this.preview.scene.add(mesh);
    this.preview.mesh = mesh;
    this.preview.vehicleId = vehicleId;
  }

  renderChassisPreview(dt) {
    if (!this.preview?.mesh || this.phase !== 'menu') return;
    this.preview.mesh.rotation.y += dt * 0.85;
    this.preview.mesh.position.y = Math.sin(this.time * 1.6) * 0.08;
    this.preview.mesh.rotation.z = Math.sin(this.time * 1.1) * 0.04;
    setBoostVisual(this.preview.mesh, 0.35 + Math.sin(this.time * 3) * 0.15);
    this.preview.renderer.render(this.preview.scene, this.preview.camera);
  }

  /** Procedural circuit thumbnails from TRACKS params (no full Track needed). */
  drawAllCircuitMaps() {
    document.querySelectorAll('canvas.circuit-map[data-map]').forEach((cv) => {
      this.drawCircuitMap(cv, cv.dataset.map);
    });
  }

  drawCircuitMap(canvas, trackId) {
    const def = TRACKS[trackId];
    if (!def || !canvas) return;
    const ctx = canvas.getContext('2d');
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, `#${def.skyTop.toString(16).padStart(6, '0')}`);
    g.addColorStop(1, `#${def.skyBot.toString(16).padStart(6, '0')}`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    const N = 64;
    const pts = [];
    for (let i = 0; i < N; i++) {
      const t = (i / N) * Math.PI * 2;
      const r = def.radius * (0.82 + 0.18 * Math.sin(t * def.waves + def.seed * 0.01) + 0.06 * Math.sin(t * 5));
      const x = Math.cos(t) * r + Math.sin(t * 2) * (def.radius * 0.1);
      const z = Math.sin(t) * r * 0.72 + Math.cos(t * 3) * (def.radius * 0.07);
      pts.push({ x, z });
    }
    let minX = Infinity,
      maxX = -Infinity,
      minZ = Infinity,
      maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x);
      maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z);
      maxZ = Math.max(maxZ, p.z);
    }
    const pad = 10;
    const sc = Math.min((w - pad * 2) / (maxX - minX + 1e-6), (h - pad * 2) / (maxZ - minZ + 1e-6));
    const map = (p) => ({ x: pad + (p.x - minX) * sc, y: pad + (p.z - minZ) * sc });
    ctx.strokeStyle = `#${def.rail.toString(16).padStart(6, '0')}55`;
    ctx.lineWidth = 7;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const p = map(pts[i % pts.length]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    ctx.strokeStyle = `#${def.rail.toString(16).padStart(6, '0')}`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i <= pts.length; i++) {
      const p = map(pts[i % pts.length]);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    }
    ctx.stroke();
    const s0 = map(pts[0]);
    ctx.fillStyle = `#${def.accent.toString(16).padStart(6, '0')}`;
    ctx.beginPath();
    ctx.arc(s0.x, s0.y, 3.5, 0, Math.PI * 2);
    ctx.fill();
  }

  wireMute() {
    window.addEventListener('mutechange', (e) => {
      this.sfx.setMuted(!!e.detail?.muted);
      if (this.music) this.music.muted = !!e.detail?.muted;
    });
  }

  wirePauseShell() {
    window.__PAUSE__ = {
      toggle: () => {
        if (!this.playing || this.phase === 'menu' || this.phase === 'finished') return;
        if (this.paused) this.resume();
        else this.pause();
      },
      pause: () => {
        if (this.playing && !this.paused) this.pause();
      },
      resume: () => {
        if (this.playing && this.paused) this.resume();
      },
    };
  }

  bindUI() {
    const saved = localStorage.getItem('gridrush_callsign');
    if (saved && this.els.callsign) this.els.callsign.value = saved;

    document.querySelectorAll('[data-track]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-track]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.trackId = btn.dataset.track;
        this.refreshSelectionUI();
      });
    });
    document.querySelectorAll('[data-vehicle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-vehicle]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.vehicleId = btn.dataset.vehicle;
        this.setChassisPreview(this.vehicleId);
        this.refreshSelectionUI();
      });
    });

    document.getElementById('btn-start')?.addEventListener('click', () => {
      this.mode = null; // a normal launch clears any leftover cup
      this.sfx.resume();
      this.startRace();
    });
    document.getElementById('btn-grand-prix')?.addEventListener('click', () => {
      this.sfx.resume();
      this.mode = createGrandPrix();
      this.mode.setup(this); // seeds the 5-circuit cup; forces trackId to race 1
      this.startRace();
    });
    document.getElementById('btn-time-trial')?.addEventListener('click', () => {
      this.sfx.resume();
      this.mode = createTimeTrial(); // solo vs your ghost; onRaceStart runs inside startRace
      this.startRace();
    });
    document.getElementById('btn-battle')?.addEventListener('click', () => {
      this.sfx.resume();
      this.mode = createBattle(); // arena combat; reads this.battleRules in onRaceStart
      this.startRace();
    });
    document.getElementById('btn-online')?.addEventListener('click', () => {
      this.sfx.resume();
      import('./net/online-mode.js').then((m) => m.openOnlineLobby(this)); // lazy: no supabase-js unless online
    });
    document.querySelectorAll('[data-rules]').forEach((btn) => {
      btn.addEventListener('click', () => {
        document.querySelectorAll('[data-rules]').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        this.battleRules = btn.dataset.rules; // 'kos' | 'survival'
      });
    });
    document.getElementById('btn-resume')?.addEventListener('click', () => this.resume());
    document.getElementById('btn-quit')?.addEventListener('click', () => this.returnMenu());
    document.getElementById('btn-results-menu')?.addEventListener('click', () => this.returnMenu());
    document.getElementById('btn-results-retry')?.addEventListener('click', () => {
      this.els.results.classList.add('hidden');
      this.startRace();
    });
    this.els.device?.addEventListener('click', () => this.toggleMouseSteer());
    this.els.hint?.addEventListener('click', () => this.hideHint());

    const typing = (e) => e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA');
    window.addEventListener('keydown', (e) => {
      if (typing(e)) return;
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
      if (e.code === 'Escape' && this.playing && this.phase !== 'menu') {
        if (this.paused) this.resume();
        else this.pause();
      }
      if ((e.code === 'Enter' || e.code === 'Space') && this.paused) {
        e.preventDefault();
        this.resume();
      }
      if (e.code === 'KeyE' && this.playing && !this.paused) {
        this.tryUseItem(this.player);
      }
      if (e.code === 'KeyM' && this.playing && !e.repeat) this.toggleMouseSteer();
      if (e.code === 'KeyR' && !e.repeat && this.playing && !this.paused && this.phase === 'racing') {
        this.manualRespawn();
      }
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear()); // no stuck keys after alt-tab
    window.addEventListener('mousemove', (e) => {
      this._mouseX = e.clientX;
    });
    this.canvas.addEventListener('contextmenu', (e) => {
      if (this.playing) e.preventDefault();
    });
    window.addEventListener('mousedown', (e) => {
      this.mouseDown.add(e.button);
      if (!this.playing || this.paused) return;
      const s = this.settings || {};
      const driveButtons = s.mouseSteer && s.mouseThrottle === 'buttons';
      if (e.target === this.canvas && s.mouseSteer && s.mouseMode === 'relative') this.input.requestPointerLock();
      if (e.button === 1) this.tryUseItem(this.player); // middle click = gadget in every scheme
      if (e.button === 0 && !driveButtons) this.tryUseItem(this.player);
      if (e.button === 2 && !s.mouseSteer) {
        this._cruising = true; // RMB cruise-steer (classic)
        this._cruiseAnchorX = e.clientX;
      }
    });
    window.addEventListener('mouseup', (e) => {
      this.mouseDown.delete(e.button);
      if (e.button === 2) this._cruising = false;
    });
  }

  toggleMouseSteer() {
    const s = this.settings;
    s.mouseSteer = !s.mouseSteer;
    this.saveSettings?.();
    if (s.mouseSteer) {
      this.input.setDevice('mouse');
      const how =
        s.mouseThrottle === 'buttons' ? 'LMB GAS · RMB BRAKE' : s.mouseThrottle === 'auto' ? 'AUTO-GAS · RMB BRAKE' : 'W GAS';
      this.flashToast(`MOUSE STEER ON · ${how}`, 1800);
    } else {
      this.input.releasePointerLock();
      this.input.setDevice('keyboard');
      this.flashToast('MOUSE STEER OFF', 1400);
    }
    this.refreshDeviceChip();
  }

  refreshDeviceChip() {
    const el = this.els.device;
    if (!el) return;
    const d = this.input?.device || 'keyboard';
    const mouseOn = !!this.settings?.mouseSteer;
    if (d === 'gamepad' || d === 'touch') el.textContent = DEVICE_LABEL[d];
    else el.textContent = mouseOn ? 'MOUSE STEER · M: KEYS ONLY' : 'KEYBOARD · M: MOUSE STEER';
    el.dataset.device = d;
  }

  refreshSelectionUI() {
    const track = TRACKS[this.trackId] || TRACKS.prism_boulevard;
    const v = VEHICLES[this.vehicleId] || VEHICLES.prism;
    if (this.els.circuitName) this.els.circuitName.textContent = track.name;
    if (this.els.circuitBlurb) this.els.circuitBlurb.textContent = track.blurb;
    if (this.els.chassisName) this.els.chassisName.textContent = v.name;
    if (this.els.metaCircuit) this.els.metaCircuit.textContent = track.name;
    if (this.els.metaChassis) this.els.metaChassis.textContent = v.name;
    const blurb = document.getElementById('vehicle-blurb');
    if (blurb) blurb.textContent = v.blurb;
    this.renderVehicleStats(v);
  }

  renderVehicleStats(v) {
    const host = this.els.vStats;
    if (!host || !v) return;
    const rows = [
      ['SPEED', v.speed],
      ['ACCEL', v.accel],
      ['HANDLE', v.handle],
      ['WEIGHT', v.weight],
    ];
    host.innerHTML = rows
      .map(([label, val]) => {
        const pct = Math.round(clamp((val - 0.7) / 0.7, 0, 1) * 100);
        return `<div class="stat-row"><span>${label}</span><div class="stat-bar"><i style="width:${pct}%"></i></div><span class="stat-n">${val.toFixed(2)}</span></div>`;
      })
      .join('');
  }

  pause() {
    if (this.phase === 'finished') return;
    this.paused = true;
    this.keys.clear();
    this.input?.releasePointerLock();
    this.els.pause?.classList.remove('hidden');
    this.input?.refreshTouchUI();
  }

  resume() {
    this.paused = false;
    this.els.pause?.classList.add('hidden');
    this.clock.getDelta(); // don't feed the paused time into the sim
    this.input?.refreshTouchUI();
  }

  clearRace() {
    this.mode?.teardown?.(this); // release mode-owned scene objects (e.g. TIME TRIAL ghost)
    if (this.track) {
      this.track.dispose();
      this.track = null;
    }
    this.itemWorld.clear();
    this.fx.clear();
    for (const r of this.racers) {
      this.scene.remove(r.mesh);
    }
    this.racers = [];
    this.player = null;
  }

  applyAtmosphere(def) {
    this.scene.background = new THREE.Color(def.skyTop);
    // Fog scales with circuit size so a long track reads with depth; colour sits
    // between the fog tint and the horizon so geometry melts into the sky dome.
    const fogCol = new THREE.Color(def.fog).lerp(new THREE.Color(def.skyBot), 0.35);
    this.scene.fog = new THREE.Fog(fogCol, def.radius * 0.22, def.radius * 2.8);
    this.ambient.color.setHex(def.ambient);
    this.sun.color.setHex(def.sun);
    this.hemi.color.setHex(def.skyBot).lerp(new THREE.Color(0x8899cc), 0.5);
    this.hemi.groundColor.setHex(def.fog);
    this.rim.color.setHex(def.rail);
    paintSky(this.sky, def);
    this.sky.visible = true;
    this.pipeline.setEnvironment(def);
  }

  startRace() {
    const cs = (this.els.callsign?.value.trim() || 'PILOT').slice(0, 16).toUpperCase();
    this.callsign = cs;
    localStorage.setItem('gridrush_callsign', cs);
    this.sfx.resume();
    this._hudCache = {}; // fresh HUD-write cache each race so nothing is skipped stale

    this.clearRace();
    const def = TRACKS[this.trackId] || TRACKS.prism_boulevard;
    this.track = new Track(this.scene, def);
    this.applyAtmosphere(def);
    this._miniPath = null;

    const rivalCount = this.mode?.rivalCount ?? RIVAL_COUNT; // TIME TRIAL sets 0 (solo)
    const total = 1 + rivalCount;
    this.racers = [];
    const player = new Racer('local', cs, this.vehicleId, true);
    this.placeOnGrid(player, 0, total);
    this.player = player;
    this.racers.push(player);
    this.scene.add(player.mesh);

    const rivalNames = randomHandles(rivalCount, { upper: true, maxLen: 12 }); // random handles every race (owner 2026-10-13)
    for (let i = 0; i < rivalCount; i++) {
      const vids = Object.keys(VEHICLES);
      const vid = vids[(i + 1) % vids.length];
      const r = new Racer(`bot-${i}`, rivalNames[i], vid, false);
      r.skill = 0.78 + (i / Math.max(1, rivalCount)) * 0.28;
      const marker = new THREE.Mesh(
        new THREE.ConeGeometry(0.35, 0.7, 3),
        new THREE.MeshBasicMaterial({ color: AI_COLORS[i % AI_COLORS.length], toneMapped: false })
      );
      marker.position.y = 2.6;
      marker.rotation.x = Math.PI;
      r.mesh.add(marker);
      this.placeOnGrid(r, i + 1, total);
      this.racers.push(r);
      this.scene.add(r.mesh);
    }

    for (const r of this.racers) this.pipeline.applyKartEnv(r.mesh);
    this.racers.forEach((r, i) => (r.slot = i)); // slot == grid index (wire id for online)
    this.finishedOrder = [];
    this._raceOver = false;
    this.raceTime = 0;
    this.simTime = 0;
    this.phase = 'countdown';
    this.countdown = 3.4;
    this._lastCount = 4;
    this.playing = true;
    this.paused = false;
    this._spaceWasDown = false;
    this._kbSteer = 0;
    this._camYaw = null;
    this.stepper.reset();
    this.adaptive.reset();
    this.els.menu?.classList.add('hidden');
    this.els.results?.classList.add('hidden');
    this.els.pause?.classList.add('hidden');
    this.els.hud?.classList.remove('hidden');
    if (this.els.banner) this.els.banner.textContent = `${def.name} · ${LAPS} LAPS · DATA ORBS LIVE`;
    this.mode?.onRaceStart?.(this); // per-race mode init (e.g. TIME TRIAL ghost); may override the banner
    this.ach?.raceStart(this);
    this.playMusic();
    this.clock.start();
    this.input?.refreshTouchUI();
    this.showHintIfNeeded();
  }

  placeOnGrid(racer, index, total) {
    const pose = this.track.startPose(index, total);
    racer.position.copy(pose.pos);
    racer.trackS = pose.s;
    racer.lateral = pose.lateral;
    racer.yaw = Math.atan2(pose.tangent.x, pose.tangent.z);
    racer.velocity.set(0, 0, 0);
    racer.speed = 0;
    racer.lap = 1;
    racer.lapMax = 1;
    racer.cpIndex = 1;
    racer._gMax = -1;
    racer.finished = false;
    racer.item = null;
    racer.turbine = 45;
    racer.stun = 0;
    racer.phasing = false;
    racer.veil = false;
    racer.overclockTimer = 0;
    racer.steerInvert = 0;
    racer.speedMul = 1;
    racer._lastS = pose.s;
    racer.vy = 0;
    racer.hopY = 0;
    racer.airborne = false;
    racer.hopCd = 0;
    racer.hazardIFrames = 0;
    racer.stuckT = 0;
    ensureDriveState(racer);
    racer.yawRate = 0;
    racer.slip = 0;
    racer.drifting = false;
    racer.driftT = 0;
    racer.miniBoostT = 0;
    racer.capCarry = 0;
    racer.steerSm = 0;
    racer._projHint = -1;
    racer._bestS = pose.s;
    racer._noProg = 0;
    racer._wrongT = 0;
    racer.wrongWay = false;
    forwardFromYaw(racer);
    // settle onto the road surface so the first frame has the true hover height
    groundAndWalls(racer, this.track, SIM_DT);
    racer.trackS = pose.s;
    racer._lastS = ((pose.s % this.track.totalLength) + this.track.totalLength) % this.track.totalLength;
    racer.prevPos.copy(racer.position);
    racer.prevYaw = racer.yaw;
    this.syncMesh(racer);
  }

  /** Swap to `src`; no-op (just re-sets volume) if it's already the playing track. */
  _setMusic(src, vol) {
    try {
      const scale = this.settings ? this.settings.masterVol * this.settings.musicVol : 1;
      this._musicBase = vol;
      if (this.music && this._musicSrc === src) {
        this.music.volume = vol * scale;
        if (this.music.paused) void this.music.play().catch(() => {});
        return;
      }
      if (this.music) {
        this.music.pause();
        this.music = null;
      }
      this._musicSrc = src;
      const a = new Audio(src);
      a.loop = true;
      a.volume = vol * scale;
      this.music = a;
      void a.play().catch(() => {});
    } catch {
      /* ignore */
    }
  }

  /** Push master×bus volumes into the SFX gain + current music element (settings sliders). */
  applyVolume() {
    const s = this.settings;
    if (!s) return;
    this.sfx.setMasterVolume(s.masterVol * s.sfxVol);
    if (this.music) this.music.volume = (this._musicBase ?? 0.3) * s.masterVol * s.musicVol;
  }

  /** Graphics preset — resolution, MSAA, bloom (see render.js QUALITY). */
  applyGraphics(preset) {
    this._gfxPreset = this.pipeline.setQuality(preset);
    this.fx.quality = this._gfxPreset;
    this.pipeline.setBloomStrength(this.settings?.bloom ?? 0.55);
    this._updatePixelScale();
  }

  applyFxSettings() {
    const s = this.settings || {};
    this.fx.shakeScale = s.cameraShake ?? 1;
    this.pipeline.setBloomStrength(s.bloom ?? 0.55);
  }

  _updatePixelScale() {
    const v = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.fx.setPixelScale(v.y);
  }

  /** Race music — each circuit has its OWN track (config CIRCUIT_MUSIC). */
  playMusic() {
    this._setMusic(CIRCUIT_MUSIC[this.trackId] || MENU_MUSIC, 0.32);
  }

  /** Chill menu bed (a touch quieter than race music). */
  playMenuMusic() {
    this._setMusic(MENU_MUSIC, 0.22);
  }

  /** Menu music can't autoplay before a user gesture; start it now and on first input. */
  _wireMenuAudio() {
    const kick = () => {
      this.sfx?.resume?.();
      if (this.phase === 'menu' && (!this.music || this.music.paused)) this.playMenuMusic();
    };
    window.addEventListener('pointerdown', kick);
    window.addEventListener('keydown', kick);
    this.playMenuMusic();
  }

  returnMenu() {
    this.playing = false;
    this.phase = 'menu';
    this.paused = false;
    this.clearRace(); // runs the active mode's teardown (e.g. TIME TRIAL ghost) FIRST…
    this.mode = null; // …then drop the mode, so teardown isn't skipped
    this.input?.releasePointerLock();
    this.els.hud?.classList.add('hidden');
    this.els.pause?.classList.add('hidden');
    this.els.results?.classList.add('hidden');
    this.els.menu?.classList.remove('hidden');
    this.els.countdown?.classList.remove('show');
    this.hideHint();
    this.scene.background = new THREE.Color(0x0a0618);
    this.scene.fog = null;
    this.sky.visible = false;
    this.playMenuMusic();
    this.resizeChassisPreview();
    this.input?.refreshTouchUI();
  }

  animate = () => {
    requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.1);
    this.time += dt;
    if (this.playing && !this.paused) {
      this.update(dt);
      if (this.settings?.adaptiveQuality !== false && this.adaptive.sample(dt, this.phase === 'racing')) {
        const lower = RenderPipeline.lower(this._gfxPreset);
        if (lower) {
          this.applyGraphics(lower);
          this.flashToast(`GRAPHICS → ${QUALITY[lower].label} FOR SMOOTHER DRIVING`, 2200);
        }
      }
    } else if (this.phase === 'menu') this.renderMenuIdle(dt);
    else if (this.paused) this._pollPadPaused();
    this.render();
  };

  _pollPadPaused() {
    const edges = this.input?.pollGamepad();
    if (edges?.pause) this.resume();
  }

  renderMenuIdle(dt) {
    this.camera.position.set(Math.sin(this.time * 0.15) * 40, 22, Math.cos(this.time * 0.15) * 40);
    this.camera.lookAt(0, 4, 0);
    if (!this.scene.background) this.scene.background = new THREE.Color(0x0a0618);
    this.sky.visible = false;
    this.renderChassisPreview(dt);
  }

  /**
   * Advance the game by one rendered frame of `dt` seconds. Physics runs in
   * fixed SIM_DT steps (frame-rate independent); visuals (camera, HUD, FX,
   * interpolated kart poses) run once per frame.
   */
  update(dt) {
    const edges = this.input?.pollGamepad?.();
    if (edges) {
      if (edges.pause) {
        this.pause();
        return;
      }
      if (edges.item) this.tryUseItem(this.player);
      if (edges.jump) this._padJump = true;
      if (edges.respawn && this.phase === 'racing') this.manualRespawn();
      if (edges.mouse) this.toggleMouseSteer();
    }
    this.stepper.advance(dt, (h) => this.simStep(h));
    this.frameUpdate(dt);
  }

  simStep(h) {
    if (!this.playing) return;
    this._rankCache = null;
    for (const r of this.racers) {
      r.prevPos.copy(r.position);
      r.prevYaw = r.yaw;
    }
    this.simTime += h;
    this._respawnCd = Math.max(0, this._respawnCd - h);

    if (this.phase === 'countdown') {
      this.countdown -= h;
      const n = Math.ceil(this.countdown);
      if (n !== this._lastCount && n > 0 && n <= 3) {
        this.sfx.countdown();
        this._lastCount = n;
      }
      if (this.countdown <= 0) {
        this.phase = 'racing';
        this.els.countdown?.classList.remove('show');
        this.sfx.go();
        this.flashToast('GRID OPEN');
      }
      return;
    }

    if (this.phase === 'racing' || this.phase === 'finished') {
      this.raceTime += h;
      const laps = this.mode?.usesLaps !== false; // Battle Arena = false (no laps)
      this.track.update(h, this.simTime);
      this.updatePlayer(h);
      this.updateAI(h);
      this.mode?.netInterp?.(this, h); // online: drive remote karts by interpolation before collisions
      this.resolveCollisions();
      for (const r of this.racers) {
        if (!laps && !r.alive) continue; // Battle: KO'd karts just freeze
        if (!r.finished && !r.netRemote) {
          // online: remote karts driven by interpolation, not local sim
          if (laps) this.checkCheckpoints(r); // no lap/finish logic in a no-lap mode
          this.checkItemPads(r);
          this.checkHazards(r);
          this.unstickIfNeeded(r, h);
          this.recoverIfNeeded(r, h, laps);
        }
      }
      this.itemWorld.update(h, this.racers, (r, kind, ownerId) => {
        if (this.mode?.ownsRacer && !this.mode.ownsRacer(this, r)) return; // only an owned kart's mine hit counts locally
        const res = applyStun(r, 1.0, 0.45);
        this.ach?.onMine(this, r, ownerId, res);
        if (res === 'hit') this.mode?.onGadgetHit?.(this, r, ownerId, kind || 'pulse_mine');
        if (r.isPlayer && res === 'hit') {
          this.flashToast('HIT — PULSE MINE');
          this.sfx.hit();
          this.fx.addShake(0.55);
          this.fx.burst(r.position, 0xff6b2b, 16, 14);
        }
      });
      this.updateProgress();
      this.ach?.step(this);
      this.mode?.update?.(this, h);

      // Show results the MOMENT the player finishes; the AI keep racing behind
      // the overlay and their times fill in live. Freeze the world once everyone
      // is in (or after a grace period — remaining racers become DNF).
      const matchOver = this.mode?.isOver ? this.mode.isOver(this) : this.player?.finished;
      if (this.phase === 'racing' && matchOver) {
        this.endRace();
      }
      if (this.phase === 'finished') {
        if (!laps) {
          this._raceOver = true; // Battle: match ended → freeze immediately, keep overlay
        } else if (this.finishedOrder.length >= this.racers.length || this.raceTime - this.player.finishTime > 18) {
          this._raceOver = true;
        }
        if (this._raceOver) {
          this.refreshResults();
          this.playing = false;
          this.mode?.checkEnd?.(this);
          this.ach?.onSettled(this);
        }
      }
    }
  }

  /** Once per rendered frame: interpolated poses, camera, FX, HUD. */
  frameUpdate(dt) {
    const alpha = this.stepper.alpha;
    for (const r of this.racers) this.syncMesh(r, alpha);
    if (this.phase === 'countdown' && this.els.countdown) {
      this.els.countdown.classList.add('show');
      const n = Math.ceil(this.countdown);
      this.els.countdown.textContent = n > 0 ? String(n) : 'RUSH';
    }
    this.updateCamera(dt);
    const p = this.player;
    const sp = p ? p.speed : 0;
    const top = p ? PHYSICS.maxSpeed * p.vehicle.speed : 58;
    const streak = this.settings?.speedFx === false ? 0 : clamp((sp / top - 0.7) / 0.35, 0, 1) * 0.8 + (p?.burstOn ? 0.45 : 0);
    this.fx.setSpeedStreaks(this.phase === 'racing' ? Math.min(1, streak) : 0);
    this.fx.update(dt, sp);
    if (p) {
      this.rim.position.copy(p.mesh.position);
      this.rim.position.y -= 0.4;
      this.rim.intensity = 7;
      this.rim.color.setHex(p.vehicle.color);
    }
    this.sky.position.copy(this.camera.position);
    this.updateHud();
    this.drawMinimap();
    if (this.phase === 'finished' && !this._raceOver) this.refreshResults();
    this._hintTick(dt);
  }

  updatePlayer(h) {
    const p = this.player;
    if (!p || p.finished || p.netRemote) return;
    const s = this.settings || {};
    const inp = this.input;

    // Steering convention: +steer yaws the car screen-LEFT, so A/Left = +1 and
    // D/Right = -1. Keys are ramped (eased in/out) in sim time — never a snap.
    let keyTarget = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) keyTarget += 1; // left
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) keyTarget -= 1; // right
    const top = PHYSICS.maxSpeed * p.vehicle.speed;
    this._kbSteer = rampSteer(this._kbSteer, keyTarget, h, s.kbSmoothing ?? 0.5, p.speed / top);
    let steer = this._kbSteer;

    if (s.mouseSteer && inp) steer += inp.mouseSteer(h);
    // Classic right-click cruise: proportional to drag from the press anchor (mouse LEFT = +steer/left).
    if (this._cruising && s.cruiseSteer && !s.mouseSteer) {
      steer += ((this._cruiseAnchorX - this._mouseX) / 240) * (s.mouseSens || 1);
    }
    if (inp) steer += inp.pad.steer + inp.touchSteer(h);
    if (s.invertSteer) steer = -steer;
    steer = clamp(steer, -1, 1);

    let throttle = 0;
    let brakeIn = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle = 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) brakeIn = 1;
    if (inp) {
      throttle = Math.max(throttle, inp.pad.throttle);
      brakeIn = Math.max(brakeIn, inp.pad.brake);
      if (s.mouseSteer && s.mouseThrottle === 'buttons') {
        if (this.mouseDown.has(0)) throttle = 1;
        if (this.mouseDown.has(2)) brakeIn = 1;
      }
      if (s.mouseSteer && s.mouseThrottle === 'auto') {
        throttle = Math.max(throttle, 1);
        if (this.mouseDown.has(2)) brakeIn = 1;
      }
      if (inp.touch.enabled && (inp.device === 'touch' || inp.touch.gas || inp.touch.brake)) {
        if (s.touchAutoThrottle !== false || inp.touch.gas) throttle = Math.max(throttle, 1);
        if (inp.touch.brake) brakeIn = 1;
      }
    }
    let brake = 0;
    let reverse = 0;
    if (brakeIn > 0) {
      // Going forward → brake; nearly stopped/backward → reverse. The switch-over
      // speed is what reverse thrust cancels in ~0.15 s, so S never "sticks" at 0.
      if (p.velocity.dot(p.forward) > PHYSICS.reverseAccel * 0.15) brake = brakeIn;
      else reverse = brakeIn;
      // auto-throttle never fights the brake
      if (!(this.keys.has('KeyW') || this.keys.has('ArrowUp')) && (inp?.pad.throttle ?? 0) < 0.1) throttle = 0;
    }
    this._playerTrying = throttle > 0.1;

    // SPACE: tap = jump (edge), hold while steering = drift
    const space = this.keys.has('Space');
    let jump = false;
    if (space && !this._spaceWasDown) jump = true;
    this._spaceWasDown = space;
    if (this._padJump) {
      jump = true;
      this._padJump = false;
    }
    if (inp?.touch.jumpEdge) {
      jump = true;
      inp.touch.jumpEdge = false;
    }
    const drift = space || !!inp?.pad.drift || !!inp?.touch.drift;
    const burst = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || !!inp?.pad.boost || !!inp?.touch.boost;
    this.driveRacer(p, h, steer, throttle, brake, reverse, jump, burst, drift);
  }

  updateAI(h) {
    for (const r of this.racers) {
      if (r.isPlayer || r.finished || r.netRemote || !r.alive) continue; // host drives only its own bots
      // Stay nearer center on wider road; dodge hazards via lateral target
      const idealLat = Math.sin(this.simTime * 0.7 + r.skill * 8) * (TRACK_HALF_WIDTH * 0.22 * (1.1 - r.skill));
      const lane = idealLat + this.aiHazardAvoid(r);
      const c = aiControl(r, this.track, lane, this._aiOut);
      // AI hops a spinner ahead: take off when it is about half an airtime away
      // (airtime = 2·hopForce/gravity), so the kart is at apex over the bar.
      let jump = false;
      if (!r.airborne && r.hopCd <= 0 && r.skill > 0.82) {
        const reach = r.speed * ((2 * PHYSICS.hopForce) / PHYSICS.gravity) * 0.55 + 2;
        for (const hz of this.track.hazards) {
          if (hz.type !== 'spin') continue;
          const dx = hz.mesh.position.x - r.position.x;
          const dz = hz.mesh.position.z - r.position.z;
          const ahead = dx * r.forward.x + dz * r.forward.z;
          if (ahead > 0 && ahead < reach && Math.abs(dx * r.forward.z - dz * r.forward.x) < 4) {
            jump = true;
            break;
          }
        }
      }
      const place = this.placeOf(r);
      const burst = place > 3 && r.turbine > 30 && Math.sin(this.simTime * 2 + r.skill) > 0.3;
      this.driveRacer(r, h, c.steer, c.throttle, c.brake, c.reverse, jump, burst, false);
      if (r.item && r.itemCooldown <= 0 && Math.random() < h * 0.55) {
        const offensive = ITEMS[r.item]?.offense;
        if (!offensive || place > 1 || Math.random() < 0.35) this.tryUseItem(r);
      }
    }
  }

  aiHazardAvoid(r) {
    let push = 0;
    for (const hz of this.track.hazards) {
      const c = hz.mesh.position;
      const d = r.position.distanceTo(c);
      if (d < hz.radius + 6) {
        const samp = this.track.sampleInto(r.trackS, _samp);
        const lat = this.tmp.copy(c).sub(samp.pos).dot(samp.side);
        push += -Math.sign(lat || 1) * (1 - d / (hz.radius + 6)) * 4;
      }
    }
    return clamp(push, -6, 6);
  }

  /**
   * One fixed step for one kart: physics in drive.js, then sound/FX from its events.
   * @param jump - press jump this step (edge)
   * @param drift - drift button held
   */
  driveRacer(r, dt, steer, throttle, brake, reverse, jump, burst, drift = false) {
    if (!r.alive) return;
    const place = this.placeOf(r);
    const rb =
      place >= this.racers.length - 1 ? PHYSICS.rubberBandBehind : place <= 1 ? PHYSICS.rubberBandLead : 1;
    const ev = integrateKart(
      r,
      { steer, throttle, brake, reverse, jump, drift, burst },
      dt,
      { track: this.track, rb, steerSens: r.isPlayer ? this.settings?.steerSens ?? 1 : 1 }
    );

    if (r.isPlayer) this.ach?.onDrive(this, ev);
    if (ev.jumped && r.isPlayer) {
      this.sfx.drift();
      this.fx.sparks(r.position, r.forward, r.vehicle.color, 6);
    }
    if (ev.driftStart && r.isPlayer) this.sfx.drift();
    if (ev.miniBoost > 0) {
      this.fx.burst(r.position, r.vehicle.accent, 10, 8);
      if (r.isPlayer) {
        this.sfx.boost?.();
        this.flashToast(ev.miniBoost > 0.8 ? 'ULTRA DRIFT BOOST' : 'DRIFT BOOST', 700);
      }
    }
    if (r.drifting) {
      r._sparkT -= dt;
      if (r._sparkT <= 0) {
        r._sparkT = 0.05;
        const tier = r.driftT >= PHYSICS.driftTier2 ? 0xff2bd6 : r.driftT >= PHYSICS.driftTier1 ? 0x39c8ff : r.vehicle.accent;
        this.fx.sparks(r.position, r.forward, tier, r.isPlayer ? 4 : 2);
      }
      r._skidT -= dt;
      if (r._skidT <= 0) {
        r._skidT = 1 / 30;
        this.fx.skidMark(r, r.vehicle.color);
      }
    } else if (r._skidLive) this.fx.endSkid(r);

    if (ev.wallImpact > 2.5) {
      if (r.isPlayer) {
        this.fx.addShake(Math.min(0.5, ev.wallImpact * 0.025));
        this.sfx.scrape?.(Math.min(1, ev.wallImpact / 25));
      }
    }
    if (ev.wallContact && r.speed > 12) {
      r._scrapeT = (r._scrapeT || 0) - dt;
      if (r._scrapeT <= 0) {
        r._scrapeT = 0.05;
        this.tmp2.set(0, 0, 0);
        const samp = this.track.sampleInto(r.trackS, _samp);
        this.fx.scrape(r.position, this.tmp.copy(samp.side).multiplyScalar(ev.wallSide), r.velocity);
      }
    }

    if (r.burstOn) {
      r._trailT -= dt;
      if (r._trailT <= 0) {
        r._trailT = 0.035;
        this.fx.trail(this.tmp.copy(r.position).addScaledVector(r.forward, -2.0), r.vehicle.color);
      }
      if (r.isPlayer) this.sfx.thrusterLevel(ev.burst ? 1 : 0.6);
    }
    const top = PHYSICS.maxSpeed * r.vehicle.speed;
    setBoostVisual(r.mesh, r.burstOn ? 1.25 : clamp(throttle * 0.35 + (r.speed / top) * 0.55, 0, 0.95));
    if (r.mesh.userData.glow) {
      r.mesh.userData.glow.material.opacity = r.phasing ? 0.42 : r.veil ? 0.28 : r.mesh.userData.glow.material.opacity;
      r.mesh.userData.glow.material.color.setHex(r.phasing ? 0xaa66ff : r.veil ? 0x88aaff : r.vehicle.color);
    }
  }

  resolveCollisions() {
    const list = this.racers.filter((r) => r.alive && !r.finished && !r.phasing);
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const a = list[i];
        const b = list[j];
        // Jump over each other when airborne height differs
        if (Math.abs(a.hopY - b.hopY) > 1.2) continue;
        const d = a.position.distanceTo(b.position);
        const min = 2.4;
        if (d >= min || d < 1e-4) continue;
        const n = this.tmp.copy(a.position).sub(b.position);
        n.y = 0; // keep bumps horizontal — no injected vertical velocity on slopes
        if (n.lengthSq() < 1e-6) n.set(1, 0, 0);
        n.normalize();
        // ALWAYS depenetrate positionally so packs of 3+ karts can't interpenetrate
        // and pile up; the bump cooldown below only gates the bounce impulse.
        const push = (min - d) * 0.5;
        a.position.addScaledVector(n, push);
        b.position.addScaledVector(n, -push);
        if (a._bumpT > 0 || b._bumpT > 0) continue;
        const wa = a.vehicle.weight;
        const wb = b.vehicle.weight;
        const rel = this.tmp2.copy(a.velocity).sub(b.velocity);
        const along = rel.dot(n);
        if (along < 0) {
          const impulse = (-along * 0.55) / (wa + wb);
          a.velocity.addScaledVector(n, impulse * wb);
          b.velocity.addScaledVector(n, -impulse * wa);
          a.speed = a.velocity.length();
          b.speed = b.velocity.length();
        }
        a._bumpT = 0.12;
        b._bumpT = 0.12;
        if (a.isPlayer || b.isPlayer) {
          this.fx.burst(a.position.clone().lerp(b.position, 0.5), 0x00f0ff, 8, 8);
          this.fx.addShake(0.18);
        }
      }
    }
  }

  forwardFromYaw(r) {
    forwardFromYaw(r);
  }

  /** Re-project a racer onto the road (height, lateral, trackS, barrier). */
  projectRacer(r) {
    groundAndWalls(r, this.track, SIM_DT);
  }

  /**
   * Laps are counted from monotonic track progress, so the lap ticks exactly at
   * the start/finish line (it used to tick at gate 11 of 12) and nothing —
   * Warp Anchor hops, wide lines — can skip a gate and void the lap.
   */
  checkCheckpoints(r) {
    const L = this.track.totalLength;
    const cps = this.track.checkpoints;
    const lap = lapFromS(r.trackS, L);
    // gates passed so far (cumulative) → checkpoint chime + next-gate index
    const frac = ((r.trackS % L) + L) % L;
    let k = 0;
    while (k < cps.length && cps[k].s <= frac) k++;
    const gates = Math.floor(r.trackS / L) * cps.length + k;
    if (r._gMax == null || r._gMax < 0) r._gMax = gates;
    if (gates > r._gMax) {
      r._gMax = gates;
      if (r.isPlayer && k !== 1) this.sfx.checkpoint(); // k===1 → the line itself (lap chime below)
    }
    r.cpIndex = k % cps.length;
    if (lap > (r.lapMax || 1)) {
      r.lapMax = lap;
      if (lap > LAPS) {
        r.finished = true;
        r.finishTime = this.raceTime;
        r.lap = LAPS;
        if (!this.finishedOrder.includes(r.id)) this.finishedOrder.push(r.id);
        this.mode?.onRacerFinish?.(this, r);
        if (r.isPlayer) this.ach?.onPlayerFinish(this, r);
        if (r.isPlayer) {
          this.flashToast('FINISH!');
          this.sfx.finish();
          this.fx.burst(r.position, 0x39ff88, 24, 16);
        }
        return;
      }
      if (r.isPlayer) {
        this.flashToast(lap === LAPS ? 'FINAL LAP' : `LAP ${lap}/${LAPS}`);
        this.sfx.checkpoint();
      }
    }
    if (!r.finished) r.lap = clamp(lap, 1, LAPS);
  }

  checkItemPads(r) {
    if (r.item) return;
    for (const pad of this.track.itemPads) {
      if (!pad.alive) continue;
      if (r.position.distanceTo(pad.pos) < 2.8) {
        pad.alive = false;
        pad.respawn = 7;
        pad.mesh.visible = false;
        r.item = rollItem(this.placeOf(r), this.racers.length);
        this.mode?.onItemPickup?.(this, r, pad); // online: owner broadcasts pad-down + rolled item
        if (r.isPlayer) {
          this.flashToast(`DATA ORB · ${ITEMS[r.item]?.name || 'GADGET'}`);
          this.sfx.pickup();
          this.fx.burst(pad.pos, 0xaa66ff, 12, 10);
        }
        break;
      }
    }
  }

  checkHazards(r) {
    if (r.phasing) return;
    if (r.hazardIFrames > 0) return;
    // Jump clears low hazards
    if (r.hopY > 1.4) return;

    for (const h of this.track.hazards) {
      const c = h.mesh.position;
      if (h.type === 'spin') {
        // Rotation-accurate: hit only near the actual spinning bar, not anywhere
        // in a static disc. Perpendicular distance to the current bar segment.
        const th = h.mesh.rotation.y;
        const halfLen = h.len ? h.len * 0.5 : h.radius;
        const bx = Math.cos(th),
          bz = -Math.sin(th);
        const px = r.position.x - c.x,
          pz = r.position.z - c.z;
        const t = clamp(px * bx + pz * bz, -halfLen, halfLen);
        const ox = px - bx * t,
          oz = pz - bz * t;
        if (ox * ox + oz * oz >= 2.6 * 2.6) continue;
      } else if (Math.hypot(r.position.x - c.x, r.position.z - c.z) >= h.radius) {
        continue;
      }

      // i-frames first so continuous overlap cannot re-stun forever
      r.hazardIFrames = PHYSICS.hazardIFrames;

      const res = applyStun(r, PHYSICS.hazardStun, 0.22, true);
      // Knock away from hazard + along track so there's always a way out
      const n = this.tmp.copy(r.position).sub(c);
      n.y = 0;
      if (n.lengthSq() < 1e-4) n.copy(r.forward);
      n.normalize();
      const samp = this.track.sampleInto(r.trackS, _samp);
      const knock = PHYSICS.hazardKnock * (h.knock || 1);
      r.velocity.set(0, 0, 0);
      r.velocity.addScaledVector(n, knock * 0.55);
      r.velocity.addScaledVector(samp.tangent, knock * 0.55);
      r.speed = r.velocity.length();
      // Pop FULLY outside the collider (not a fixed nudge) so a stunned kart
      // can't re-settle inside a large hazard and get wedged there.
      const dh = Math.hypot(r.position.x - c.x, r.position.z - c.z);
      r.position.addScaledVector(n, Math.max(0.8, h.radius - dh) + 1.2);
      r.position.addScaledVector(samp.tangent, 1.2);
      r.yawRate = 0;

      if (r.isPlayer && res === 'hit') {
        this.ach?.onHazard();
        this.flashToast('HAZARD IMPACT');
        this.sfx.hit();
        this.fx.addShake(0.4);
        this.fx.burst(r.position, 0xff2bd6, 10, 10);
      }
      break;
    }
  }

  /** Emergency unstick if velocity near zero while overlapping hazards / walls */
  unstickIfNeeded(r, dt) {
    if (r.finished || r.phasing) return;
    const slow = r.speed < 3.5;
    let nearHazard = false;
    if (this.track) {
      for (const h of this.track.hazards) {
        if (r.position.distanceTo(h.mesh.position) < h.radius + 0.6) {
          nearHazard = true;
          break;
        }
      }
    }
    if (slow && nearHazard) r.stuckT += dt;
    else r.stuckT = Math.max(0, r.stuckT - dt * 0.5);

    if (r.stuckT > 0.45) {
      r.stuckT = 0;
      r.stun = 0;
      r.hazardIFrames = PHYSICS.hazardIFrames;
      const samp = this.track.sampleAt(r.trackS);
      const center = samp.pos.clone();
      center.y = r.position.y;
      r.position.lerp(center, 0.65);
      r.velocity.copy(samp.tangent).multiplyScalar(22);
      r.speed = 22;
      r.yaw = Math.atan2(samp.tangent.x, samp.tangent.z);
      r.yawRate = 0;
      if (r.isPlayer) this.flashToast('RAIL RECOVER');
      this.fx.burst(r.position, 0x00f0ff, 8, 8);
    }
  }

  /**
   * Progress watchdog: an AI that makes no forward progress for 4 s, or drives
   * the wrong way for 3 s, is put back on the racing line (it used to drive the
   * circuit backwards forever). The player gets a WRONG WAY warning, R to reset,
   * and an automatic reset only if they're trying to drive but stuck for 7 s.
   */
  recoverIfNeeded(r, h, laps) {
    if (r.finished || !r.alive || r.netRemote || this.phase !== 'racing') return;
    const samp = this.track.sampleInto(r.trackS, _samp);
    const facing = r.forward.x * samp.tangent.x + r.forward.z * samp.tangent.z;
    const vAlong = r.velocity.x * samp.tangent.x + r.velocity.z * samp.tangent.z;
    if (laps) {
      if (r.trackS > r._bestS + 2) {
        r._bestS = r.trackS;
        r._noProg = 0;
      } else r._noProg += h;
      r._wrongT = facing < -0.3 && vAlong < -2 ? r._wrongT + h : Math.max(0, r._wrongT - h * 2);
      r.wrongWay = r._wrongT > 0.8;
    } else {
      // arena: only rescue a kart that is truly stuck (no movement)
      r._noProg = r.speed < 2 && r.stun <= 0 ? r._noProg + h : 0;
      r.wrongWay = false;
    }
    if (r.isPlayer) {
      if (r._noProg > 7 && this._playerTrying) this.respawnRacer(r);
    } else if (r._noProg > (laps ? 4 : 5) || r._wrongT > 3) {
      this.respawnRacer(r);
    }
  }

  manualRespawn() {
    const p = this.player;
    if (!p || p.finished || this._respawnCd > 0 || !p.alive) return;
    this._respawnCd = 2;
    this.respawnRacer(p);
  }

  /** Put a racer back on the centre line at its best progress, facing forward. */
  respawnRacer(r) {
    const laps = this.mode?.usesLaps !== false;
    const s = laps ? Math.max(r._bestS, r.trackS) : r.trackS;
    const samp = this.track.sampleAt(s);
    r.position.copy(samp.pos);
    r.position.y += PHYSICS.hoverHeight;
    r.velocity.copy(samp.tangent).multiplyScalar(14);
    r.yaw = Math.atan2(samp.tangent.x, samp.tangent.z);
    r.yawRate = 0;
    r.trackS = s;
    r._lastS = samp.s;
    r._projHint = -1;
    r.stun = 0;
    r.hazardIFrames = 1.5;
    r.drifting = false;
    r.driftT = 0;
    r.slip = 0;
    r.hopY = 0;
    r.vy = 0;
    r.airborne = false;
    r._noProg = 0;
    r._wrongT = 0;
    r.wrongWay = false;
    r._bestS = Math.max(r._bestS, s);
    forwardFromYaw(r);
    groundAndWalls(r, this.track, SIM_DT);
    r.prevPos.copy(r.position);
    r.prevYaw = r.yaw;
    if (r.isPlayer) {
      this._camYaw = null; // snap the chase cam behind the new heading
      this.flashToast('RESPAWN');
    }
    this.fx.burst(r.position, 0x00f0ff, 12, 10);
  }

  tryUseItem(racer) {
    if (!racer || !racer.item || racer.itemCooldown > 0 || racer.finished) return;
    const gadgetId = racer.item;
    const veilBefore = !!(this.player && this.player.veil);
    const result = useItem(racer, this.racers, this.itemWorld, this.track, (x) => this.placeOf(x));
    if (!result) return;
    this.ach?.onGadget(this, racer, gadgetId, result, veilBefore);
    if (racer.isPlayer) this.sfx.useItem();
    for (const ev of result.events) {
      if (ev.kind === 'hit') {
        const v = this.racers.find((x) => x.id === ev.to);
        if (v) this.mode?.onGadgetHit?.(this, v, ev.by, ev.gadget);
      }
      if (ev.kind === 'toast' && (ev.who === this.player?.id || racer.isPlayer)) {
        this.flashToast(ev.text);
      }
      if (ev.kind === 'lash') {
        const from = this.racers.find((x) => x.id === ev.from);
        const to = this.racers.find((x) => x.id === ev.to);
        if (from && to) this.fx.lashBolt(from.position, to.position, 0xffe566);
      }
      if (ev.kind === 'emp') {
        this.fx.empRing(ev.at, 0xff2bd6);
        if (racer.isPlayer) this.fx.addShake(0.3);
      }
    }
    this.mode?.onGadgetUse?.(this, racer, result); // online: broadcast gadget FX to remotes
  }

  updateProgress() {
    for (const r of this.racers) {
      if (r.finished) {
        r.progress = 1e9 - r.finishTime;
      } else {
        // Monotonic cumulative arc-length (handles the lap wrap), so ranking
        // never jumps a full lap at the start line.
        r.progress = r.trackS;
      }
    }
    this._rankCache = null;
  }

  placeOf(racer) {
    const rank = this.ranking();
    return rank.indexOf(racer) + 1 || rank.findIndex((x) => x.id === racer.id) + 1;
  }

  ranking() {
    if (this._rankCache) return this._rankCache;
    const r = [...this.racers].sort((a, b) => {
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished) return -1;
      if (b.finished) return 1;
      return b.progress - a.progress;
    });
    this._rankCache = r;
    return r;
  }

  /** Mesh pose = interpolation between the last two fixed sim states (no judder). */
  syncMesh(r, alpha = 1) {
    const m = r.mesh;
    if (r.prevPos && alpha < 1 && r.prevPos.distanceToSquared(r.position) < 400) {
      m.position.lerpVectors(r.prevPos, r.position, alpha);
      m.rotation.y = r.prevYaw + wrapAngle(r.yaw - r.prevYaw) * alpha;
    } else {
      m.position.copy(r.position);
      m.rotation.y = r.yaw;
    }
    m.rotation.order = 'YXZ';
    m.rotation.z = r.roll;
    m.rotation.x = (r.pitchVis || 0) + (r.airborne ? -0.1 : 0) + (r.drifting ? -0.04 : 0);
    setGroundOffset(m, r.hopY || 0);
  }

  /**
   * Chase camera rig: heading follows the kart through a critically-damped
   * filter (so steering never jerks the view), eases toward the slide direction
   * in a drift, keeps a speed-independent distance (offset is smoothed, not the
   * world position → no lag at 80 m/s), and widens FOV with speed and boost.
   */
  updateCamera(dt) {
    const p = this.player;
    if (!p) return;
    const m = p.mesh;
    const P = m.position;
    const yaw = m.rotation.y;
    const top = PHYSICS.maxSpeed * p.vehicle.speed;
    const sp01 = clamp(p.speed / top, 0, 1.5);
    let head = yaw;
    const along = p.velocity.dot(p.forward);
    if (p.speed > 6 && along > 0) {
      const vy = Math.atan2(p.velocity.x, p.velocity.z);
      head = yaw + wrapAngle(vy - yaw) * (0.35 + 0.25 * (p.slip || 0));
    }
    const snap = this._camYaw == null;
    if (snap) {
      this._camYaw = head;
      this._camYawVel = 0;
    }
    // Critically-damped spring (ω = 9/s): the camera's turn RATE changes smoothly
    // too, so a wall glance or a drift kick never jerks the view in one frame
    // (a 1st-order filter turns any heading step into an instant velocity step).
    {
      const W = 9;
      let left = dt;
      while (left > 1e-6) {
        const hh = Math.min(left, 1 / 120);
        const err = wrapAngle(head - this._camYaw);
        this._camYawVel += (W * W * err - 2 * W * this._camYawVel) * hh;
        this._camYaw += this._camYawVel * hh;
        left -= hh;
      }
    }
    // Portrait phones: a fixed vertical FOV leaves a keyhole-narrow view, so
    // widen the vertical FOV (capped) and pull the camera back a little.
    const aspect = this.camera.aspect || 1.6;
    const portrait = aspect < 1.2;
    const distMul = (this.settings?.cameraDist ?? 1) * (portrait ? 1 + (1.2 - aspect) * 0.5 : 1);
    const dist = (8.8 + Math.min(1, sp01) * 2.4) * distMul;
    // On the grid the kart behind sits between a normal chase cam and the player;
    // lift the camera for the countdown (eases down via the offset filter at GO).
    const gridLift = this.phase === 'countdown' ? 3.2 : 0;
    const height = (3.0 + Math.min(1, sp01) * 0.5) * (0.85 + 0.15 * distMul) + gridLift;
    const fx = Math.sin(this._camYaw);
    const fz = Math.cos(this._camYaw);
    const hop = p.hopY || 0;
    this.camPos.set(-fx * dist, height - hop * 0.6, -fz * dist);
    if (snap) this._camOff.copy(this.camPos);
    else this._camOff.lerp(this.camPos, 1 - Math.exp(-dt * 8));
    this.camera.position.copy(P).add(this._camOff);
    this._camLook.set(P.x + fx * 8, P.y + 1.3 - hop * 0.5 - gridLift * 0.85, P.z + fz * 8);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this._camLook);
    // subtle lean into the turn
    this.camera.rotateZ(clamp(-(p.yawRate || 0) * 0.025 * Math.min(1, sp01), -0.05, 0.05));
    let baseFov = this.settings?.fov ?? 68;
    if (portrait) {
      const hWant = (74 * Math.PI) / 180; // horizontal FOV to keep on a tall screen
      baseFov = Math.max(baseFov, Math.min(100, (2 * Math.atan(Math.tan(hWant / 2) / aspect) * 180) / Math.PI));
    }
    const fovT = baseFov + (Math.min(1.2, sp01) * 7 + (p.burstOn ? 6 : 0)) * (portrait ? 0.4 : 1);
    this.camera.fov = lerp(this.camera.fov, fovT, 1 - Math.exp(-4 * dt));
    this.camera.updateProjectionMatrix();
    this.fx.syncFov(this.camera.fov);
    this.fx.applyCameraShake(this.camera);
  }

  flashToast(text, ms = 1100) {
    if (!this.els.toast) return;
    this.els.toast.textContent = text;
    this.els.toast.classList.add('show');
    clearTimeout(this._toastT);
    this._toastT = setTimeout(() => this.els.toast.classList.remove('show'), ms);
  }

  // ── first-start control hint ────────────────────────────────────────────
  showHintIfNeeded() {
    let seen = false;
    try {
      seen = localStorage.getItem(HINT_KEY) === '1';
    } catch (e) {}
    if (seen || this.settings?.showHints === false || !this.els.hint) return;
    const d = this.input?.touch.enabled ? 'touch' : this.input?.device || 'keyboard';
    const rows =
      d === 'touch'
        ? [['DRAG LEFT PAD', 'Steer'], ['AUTO', 'Gas (toggle in Settings)'], ['BRAKE', 'Brake / reverse'], ['HOP·DRIFT', 'Tap = hop, hold + steer = drift'], ['BOOST · ITEM', 'Turbine / gadget']]
        : d === 'gamepad'
          ? [['LEFT STICK', 'Steer'], ['RT / LT', 'Gas / brake'], ['A (hold)', 'Hop · drift'], ['RB', 'Turbine boost'], ['X / B', 'Gadget'], ['START', 'Pause']]
          : [
              ['W A S D', 'Drive (arrows too)'],
              ['SPACE', 'Tap = hop · hold + steer = drift'],
              ['SHIFT', 'Turbine boost'],
              ['E / CLICK', 'Use gadget'],
              ['M', 'Toggle mouse steering'],
              ['R', 'Reset to track'],
            ];
    this.els.hint.querySelector('.hint-rows').innerHTML = rows.map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('');
    this.els.hint.classList.remove('hidden');
    this._hintT = 0;
  }

  _hintTick(dt) {
    if (!this.els.hint || this.els.hint.classList.contains('hidden')) return;
    if (this.phase === 'racing') this._hintT += dt;
    if (this._hintT > 7) this.hideHint();
  }

  hideHint() {
    if (!this.els.hint || this.els.hint.classList.contains('hidden')) return;
    this.els.hint.classList.add('hidden');
    try {
      localStorage.setItem(HINT_KEY, '1');
    } catch (e) {}
  }

  updateHud() {
    const p = this.player;
    if (!p) return;
    const rank = this.ranking();
    const place = rank.indexOf(p) + 1;
    // Gate DOM writes on change — rebuilding innerHTML every frame thrashes layout.
    const hc = (this._hudCache ||= {});
    const posHtml = `${ordinal(place)}<span class="unit">/ ${this.racers.length}</span>`;
    if (this.els.pos && hc.pos !== posHtml) {
      this.els.pos.innerHTML = posHtml;
      hc.pos = posHtml;
    }
    const lapHtml = `${Math.min(p.lap, LAPS)}<span class="unit">/ ${LAPS}</span>`;
    if (this.els.lap && this.mode?.usesLaps !== false && hc.lap !== lapHtml) {
      this.els.lap.innerHTML = lapHtml;
      hc.lap = lapHtml;
    }
    const kmh = Math.round(p.speed * 4.2);
    const speedHtml = `${kmh}<span class="unit">km/h</span>`;
    if (this.els.speed && hc.speed !== speedHtml) {
      this.els.speed.innerHTML = speedHtml;
      hc.speed = speedHtml;
    }
    if (this.els.gauge) {
      const top = PHYSICS.maxSpeed * p.vehicle.speed * PHYSICS.burstMul;
      const g = Math.round(clamp(p.speed / top, 0, 1) * 100);
      if (hc.gauge !== g) {
        this.els.gauge.style.setProperty('--v', g);
        hc.gauge = g;
      }
      const boostCls = p.burstOn ? 'boost' : p.drifting ? 'drift' : '';
      if (hc.gcls !== boostCls) {
        this.els.gauge.dataset.state = boostCls;
        hc.gcls = boostCls;
      }
    }
    const t = formatTime(this.raceTime);
    if (this.els.time && hc.time !== t) {
      this.els.time.textContent = t;
      hc.time = t;
    }
    const tb = Math.round(p.turbine);
    if (hc.tb !== tb) {
      if (this.els.turbine) this.els.turbine.style.width = `${p.turbine}%`;
      if (this.els.turbineN) this.els.turbineN.textContent = String(tb);
      hc.tb = tb;
    }
    if (this.els.wrongWay) {
      const ww = !!p.wrongWay && this.phase === 'racing';
      if (hc.ww !== ww) {
        this.els.wrongWay.classList.toggle('show', ww);
        hc.ww = ww;
      }
    }

    const idef = p.item ? ITEMS[p.item] : null;
    const itemKey = (p.item || '') + (p.veil ? 'v' : '');
    if (hc.item !== itemKey) {
      hc.item = itemKey;
      if (this.els.item) {
        this.els.item.textContent = idef ? idef.icon : '·';
        this.els.item.style.color = idef ? idef.color : '#668';
        this.els.item.classList.toggle('has-item', !!idef);
      }
      if (this.els.itemName) this.els.itemName.textContent = idef ? idef.name : 'NO GADGET';
      if (!this._itemPanelEl) this._itemPanelEl = document.getElementById('item-panel');
      if (this._itemPanelEl) this._itemPanelEl.classList.toggle('has-veil', !!p.veil);
    }

    if (this.els.leaders) {
      const leadersHtml = rank
        .map((r, i) => {
          const me = r.id === p.id ? ' me' : '';
          const tag = r.finished ? ' ✓' : r.item ? ' ◈' : '';
          return `<div class="${me}"><span class="pos">${i + 1}</span>${r.callsign}${tag}</div>`;
        })
        .join('');
      if (hc.leaders !== leadersHtml) {
        this.els.leaders.innerHTML = leadersHtml;
        hc.leaders = leadersHtml;
      }
    }
    this.mode?.hudExtra?.(this);
  }

  drawMinimap() {
    if (!this.minimapCtx || !this.track) return;
    const ctx = this.minimapCtx;
    const w = this.els.minimap.width;
    const h = this.els.minimap.height;
    ctx.clearRect(0, 0, w, h);
    const samp = this.track.coarse.length ? this.track.coarse : this.track.samples;
    let mb = this._miniBounds;
    if (!mb || mb.track !== this.track || mb.w !== w || mb.h !== h) {
      let minX = Infinity,
        maxX = -Infinity,
        minZ = Infinity,
        maxZ = -Infinity;
      for (const s of samp) {
        minX = Math.min(minX, s.pos.x);
        maxX = Math.max(maxX, s.pos.x);
        minZ = Math.min(minZ, s.pos.z);
        maxZ = Math.max(maxZ, s.pos.z);
      }
      const pad = 12;
      const sc = Math.min((w - pad * 2) / (maxX - minX + 1e-6), (h - pad * 2) / (maxZ - minZ + 1e-6));
      mb = this._miniBounds = { track: this.track, w, h, minX, minZ, pad, sc };
      const path = new Path2D();
      samp.forEach((s, i) => {
        const x = mb.pad + (s.pos.x - mb.minX) * mb.sc;
        const y = mb.pad + (s.pos.z - mb.minZ) * mb.sc;
        if (i === 0) path.moveTo(x, y);
        else path.lineTo(x, y);
      });
      path.closePath();
      mb.path = path;
    }
    const map = (x, z) => ({ x: mb.pad + (x - mb.minX) * mb.sc, y: mb.pad + (z - mb.minZ) * mb.sc });
    ctx.lineJoin = 'round';
    ctx.strokeStyle = 'rgba(0,240,255,0.18)';
    ctx.lineWidth = 7;
    ctx.stroke(mb.path);
    ctx.strokeStyle = 'rgba(0,240,255,0.85)';
    ctx.lineWidth = 2;
    ctx.stroke(mb.path);
    const s0 = this.track.samples[0].pos;
    const sp = map(s0.x, s0.z);
    ctx.fillStyle = '#39ff88';
    ctx.fillRect(sp.x - 3, sp.y - 3, 6, 6);
    ctx.fillStyle = 'rgba(170,102,255,0.85)';
    for (const padObj of this.track.itemPads) {
      if (!padObj.alive) continue;
      const q = map(padObj.pos.x, padObj.pos.z);
      ctx.fillRect(q.x - 1.5, q.y - 1.5, 3, 3);
    }
    for (const r of this.racers) {
      if (r.isPlayer) continue;
      const q = map(r.mesh.position.x, r.mesh.position.z);
      ctx.fillStyle = '#ff2bd6';
      ctx.beginPath();
      ctx.arc(q.x, q.y, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    const p = this.player;
    if (p) {
      const q = map(p.mesh.position.x, p.mesh.position.z);
      // heading arrow
      const a = p.mesh.rotation.y;
      ctx.save();
      ctx.translate(q.x, q.y);
      ctx.rotate(-a + Math.PI);
      ctx.fillStyle = '#00f0ff';
      ctx.shadowColor = '#00f0ff';
      ctx.shadowBlur = 6;
      ctx.beginPath();
      ctx.moveTo(0, -6);
      ctx.lineTo(4.5, 4.5);
      ctx.lineTo(-4.5, 4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
  }

  endRace() {
    if (this.phase === 'finished') return; // fire once, the moment the player finishes
    this.phase = 'finished';
    this.ach?.onEndRace(this);
    this.sfx.finish();
    this.input?.releasePointerLock();
    this.refreshResults();
    this.els.results?.classList.remove('hidden');
    this.input?.refreshTouchUI();
  }

  /** Live results — refreshed each frame while the field finishes; DNF once over. */
  refreshResults() {
    if (this.mode?.results) {
      this.mode.results(this);
      return;
    } // TIME TRIAL owns its results panel
    const rank = this.ranking();
    const place = rank.findIndex((r) => r.id === this.player.id) + 1;
    const titles = ['GRID CROWN — 1st', 'SILVER RAIL — 2nd', 'BRONZE SPARK — 3rd'];
    if (this.els.resultsTitle) this.els.resultsTitle.textContent = titles[place - 1] || `FINISH · ${ordinal(place)}`;
    if (!this.els.resultsStats) return;
    const html = rank
      .map((r, i) => {
        let t;
        if (r.finished) t = formatTime(r.finishTime);
        else if (r.id === this.player.id) t = formatTime(this.player.finishTime);
        else t = this._raceOver ? 'DNF' : 'racing…';
        const me = r.id === this.player.id ? ' class="me"' : '';
        return `<div${me}>${i + 1}. ${r.callsign} — ${t} · ${r.vehicle.name}</div>`;
      })
      .join('');
    if (this._resHtml !== html) {
      this.els.resultsStats.innerHTML = html;
      this._resHtml = html;
    }
  }

  render() {
    this.pipeline.render();
  }
}
