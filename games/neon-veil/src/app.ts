// Application shell: state machine, menus, mission flow, progression, audio/HUD/view wiring.
import { Vector3 } from 'three';
import achDefs from '../achievements.json';
import { AudioEngine, type MusicState } from './audio/audio';
import { Input, type Frame } from './input/input';
import { Achievements, sdk, type AchDef } from './platform';
import { View } from './render/view';
import { envU } from './render/cityview';
import { City } from './sim/city';
import { DIFFICULTY, HULLS, PAINTS, PLAYER_HULLS, SLOT_WEAPONS, TRAILS, WEAPONS, WORLD, type DifficultyId } from './sim/config';
import { CAMPAIGN, MODE_DEFS, MissionRunner, dailyDef, todayKey, type MissionDef, type MissionResult } from './sim/missions';
import { Sim } from './sim/sim';
import {
  DEFAULT_BINDS, addXp, buyUpgrade, hullUnlocked, levelFromXp, levelProgress, loadSave, loadSettings, modsFor, persistSave, refundUpgrades, saveSettings, type Save, type Settings,
} from './sim/save';
import type { SimEvent } from './sim/types';
import { Hud, esc } from './ui/hud';
import { bootScreen, briefingScreen, campaignScreen, debriefScreen, hangarScreen, howtoScreen, mainMenu, pauseScreen, settingsScreen, statsScreen } from './ui/screens';
import { forwardOf } from './sim/flight';

type State = 'boot' | 'menu' | 'campaign' | 'briefing' | 'hangar' | 'settings' | 'howto' | 'stats' | 'playing' | 'paused' | 'debrief';
const SCREEN_IDS = ['boot', 'menu', 'campaign', 'briefing', 'hangar', 'settings', 'howto', 'stats', 'pause', 'debrief'];

export class App {
  canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
  view: View; input: Input; audio = new AudioEngine(); hud: Hud;
  ach: Achievements;
  settings: Settings; save: Save;
  sim: Sim | null = null; runner: MissionRunner | null = null; def: MissionDef | null = null;
  state: State = 'boot';
  stack: State[] = [];
  screens = new Map<string, HTMLElement>();
  tab = 'gameplay'; capturing = ''; selMission = 'm1'; briefDef: MissionDef | null = null; briefDaily = false; settingsFromPause = false;
  last = performance.now(); fpsAcc = 0; fpsN = 0; fpsShown = 0; fpsEl: HTMLElement;
  musicT = 0; ended = false; modal = document.getElementById('modal') as HTMLElement;
  autopilot = false; private apDonor: unknown = null;
  frames = 0; cpuMs = 0; cpuMax = 0;
  private lastLockState = 0;

  constructor() {
    this.settings = loadSettings(localStorage); this.save = loadSave(localStorage);
    this.ach = new Achievements('neon-veil', achDefs as AchDef[]);
    this.view = new View(this.canvas); this.view.applySettings(this.settings);
    this.input = new Input(this.canvas, this.settings);
    this.hud = new Hud(document.getElementById('hud')!, document.getElementById('hudc') as HTMLCanvasElement);
    this.fpsEl = document.getElementById('fps')!;
    const host = document.getElementById('screens')!;
    for (const id of SCREEN_IDS) { const d = document.createElement('div'); d.className = 'screen'; d.id = 'scr-' + id; host.appendChild(d); this.screens.set(id, d); }
    this.ach.onUnlock = (d) => { this.toast('ACHIEVEMENT: ' + d.name.toUpperCase(), 'big'); this.audio.ui('achieve'); };
    this.applySettings();
    this.bindDom();
    this.hud.show(false); this.input.showTouch(false);
    // world behind the menus: a rainy sunset skyline with the selected hull on a rooftop pad
    this.view.loadWorld(new City({ seed: 1101, density: 0.95, heightScale: 1.1, half: WORLD.bounds }), 'sunset', true, 1101);
    this.view.paintIndex = Math.max(0, PAINTS.findIndex((p) => p.id === this.save.paint)); this.view.trailId = this.save.trail;
    this.view.showHangar(this.save.hull, this.view.paintIndex);
    this.resize();
    this.show('boot', bootScreen());
    (window as unknown as Record<string, unknown>).__PAUSE__ = { toggle: () => this.togglePause(), pause: () => { if (this.state === 'playing') this.pause(); } };
    (window as unknown as Record<string, unknown>).__nv = this;
    requestAnimationFrame((t) => this.loop(t));
  }

  // ------------------------------------------------------------------ settings
  applySettings() {
    const s = this.settings;
    this.view.applySettings(s); this.hud.applySettings(s); this.input.settings = s;
    document.body.classList.remove('pal-deuter', 'pal-protan', 'pal-tritan'); if (s.palette !== 'off') document.body.classList.add('pal-' + s.palette);
    document.body.classList.toggle('rm', s.reduceMotion);
    this.audio.setVolumes(s.volume, s.musicVol, s.sfxVol, s.mute);
    this.fpsEl.style.display = s.showFps ? 'block' : 'none';
    saveSettings(localStorage, s);
  }
  persist() { persistSave(localStorage, this.save); }

  // ------------------------------------------------------------------ screens
  show(state: State, html?: string) {
    this.state = state;
    const id = state === 'paused' ? 'pause' : state === 'playing' ? '' : state;
    for (const [k, el] of this.screens) el.classList.toggle('on', k === id);
    if (id && html !== undefined) this.screens.get(id)!.innerHTML = html;
    document.getElementById('screens')!.style.pointerEvents = id ? 'auto' : 'none';
    this.screens.get(id)?.classList.toggle('dim', state !== 'boot' && state !== 'menu' && state !== 'paused');
    this.screens.get('menu')!.classList.toggle('dim', false);
  }
  push(to: State) { this.stack.push(this.state); void to; }
  back() {
    this.audio.ui('back');
    if (this.state === 'settings' && this.settingsFromPause) { this.settingsFromPause = false; this.show('paused', pauseScreen()); return; }
    const prev = this.stack.pop() ?? 'menu';
    this.go(prev, false);
  }
  go(st: State, push = true) {
    if (push && this.state !== 'boot') this.stack.push(this.state);
    this.input.cancelCapture(); this.capturing = '';
    switch (st) {
      case 'menu': this.stack = []; this.menuStage(); this.renderMenu(); break;
      case 'campaign': this.show('campaign', campaignScreen(this.save, this.selMission)); break;
      case 'briefing': this.show('briefing', briefingScreen(this.briefDef!, this.save, this.settings, this.briefHull(), this.briefDaily)); break;
      case 'hangar': this.view.hangarFocus = 1; this.view.showHangar(this.save.hull, this.paintIdx()); this.show('hangar', hangarScreen(this.save, this.save.hull)); this.audio.setMusic('hangar'); break;
      case 'settings': this.show('settings', settingsScreen(this.settings, this.tab, this.capturing, this.input.padName, this.input.touchOn)); break;
      case 'howto': this.show('howto', howtoScreen(this.settings)); break;
      case 'stats': this.show('stats', statsScreen(this.save, this.ach)); break;
      default: break;
    }
  }
  menuStage() { this.view.hangarFocus = 0; this.view.mode = 'hangar'; this.view.showHangar(this.save.hull, this.paintIdx()); this.audio.setMusic('hangar'); this.input.showTouch(false); this.hud.show(false); }
  paintIdx() { return Math.max(0, PAINTS.findIndex((p) => p.id === this.save.paint)); }
  renderMenu() {
    const dk = todayKey(), dd = dailyDef(dk);
    this.show('menu', mainMenu(this.save, this.settings, dk, dd.sub, this.save.daily.date === dk && this.save.daily.best > 0, this.ach.count(), this.ach.defs.length));
  }
  briefHull() { return this.briefDef?.forceHull ?? this.save.hull; }
  rerender() {
    switch (this.state) {
      case 'menu': this.renderMenu(); break;
      case 'campaign': this.go('campaign', false); break;
      case 'briefing': this.go('briefing', false); break;
      case 'hangar': this.go('hangar', false); break;
      case 'settings': this.show('settings', settingsScreen(this.settings, this.tab, this.capturing, this.input.padName, this.input.touchOn)); break;
      default: break;
    }
  }
  toast(text: string, cls = '') {
    const host = document.getElementById('toasts')!;
    const d = document.createElement('div'); d.className = 'toast ' + cls; d.textContent = text; host.appendChild(d);
    while (host.childElementCount > 4) host.firstChild?.remove();
    setTimeout(() => d.remove(), 2700);
  }
  confirm(text: string, yes: () => void) {
    this.modal.innerHTML = `<div class="panel"><div class="big" style="font-size:24px">${esc(text)}</div><div style="margin-top:14px"><button class="btn primary" data-act="m-yes" style="text-align:center">Yes</button><button class="btn" data-act="m-no" style="text-align:center">No</button></div></div>`;
    this.modal.classList.add('on'); this.modalYes = yes;
  }
  private modalYes: (() => void) | null = null;

  // ------------------------------------------------------------------ DOM events
  bindDom() {
    const host = document.getElementById('app')!;
    host.addEventListener('click', (e) => {
      if (this.state === 'boot') { this.audio.init(); this.act('launch', '', null); return; }
      const t = (e.target as HTMLElement).closest('[data-act]') as HTMLElement | null;
      if (!t || t.hasAttribute('disabled')) return;
      this.audio.init(); this.act(t.dataset.act!, t.dataset.v ?? '', t);
    });
    host.addEventListener('mouseover', (e) => { const t = (e.target as HTMLElement).closest('.btn,.mcard,.tab,.swatch'); if (t && t !== this.hoverEl) { this.hoverEl = t; this.audio.ui('hover'); } });
    host.addEventListener('input', (e) => this.onField(e.target as HTMLInputElement, false));
    host.addEventListener('change', (e) => this.onField(e.target as HTMLInputElement, true));
    window.addEventListener('keydown', (e) => {
      if (this.state === 'boot' && !e.repeat) { this.act('launch', '', null); return; }
      if (this.input.capturing) return;
      if (e.code === 'Escape' || e.code === 'Backspace') {
        const tgt = e.target as HTMLElement; if (tgt?.tagName === 'INPUT' && tgt.getAttribute('type') !== 'range') return;
        if (this.modal.classList.contains('on')) { this.modal.classList.remove('on'); return; }
        if (this.state === 'playing') return; // handled by input poll
        if (this.state === 'paused') { this.act('resume', '', null); return; }
        if (['campaign', 'briefing', 'hangar', 'settings', 'howto', 'stats'].includes(this.state)) this.back();
      }
    });
    document.addEventListener('pointerlockchange', () => { if (!this.input.locked && this.state === 'playing' && this.input.engaged) { this.input.engaged = false; this.pause(); } });
    document.addEventListener('visibilitychange', () => { if (document.hidden && this.state === 'playing') this.pause(); });
    window.addEventListener('blur', () => { if (this.state === 'playing' && !this.input.touchOn) this.pause(); });
    new ResizeObserver(() => this.resize()).observe(host);
  }
  private hoverEl: Element | null = null;

  onField(el: HTMLInputElement, commit: boolean) {
    if (el.id === 'callsign') { this.save.callsign = el.value.toUpperCase().replace(/[^A-Z0-9 _-]/g, '').slice(0, 14); if (commit) this.persist(); return; }
    const k = el.dataset.set as keyof Settings | undefined;
    if (!k) return;
    const s = this.settings as unknown as Record<string, unknown>;
    if (el.type === 'checkbox') s[k] = el.checked; else if (el.dataset.num) s[k] = parseFloat(el.value); else s[k] = el.value;
    if (k === 'gyro') void this.input.enableGyro(el.checked).then((ok) => { if (!ok) { s.gyro = false; el.checked = false; this.toast('GYRO UNAVAILABLE', 'warn'); } });
    if (k === 'difficulty' && commit) this.rerender();
    this.applySettings();
    if (commit && (k === 'palette' || k === 'quality')) this.rerender();
  }

  act(a: string, v: string, el: HTMLElement | null) {
    const A = this.audio;
    switch (a) {
      case 'noop': A.ui('deny'); return;
      case 'launch': if (this.state !== 'boot') return; A.init(); this.input.endFrame(); A.ui('ok'); A.setMusic('hangar'); this.go('menu', false); return;
      case 'campaign': A.ui('ok'); this.go('campaign'); return;
      case 'pick': A.ui('click'); this.selMission = v; this.briefDef = CAMPAIGN.find((m) => m.id === v)!; this.briefDaily = false; this.go('briefing'); return;
      case 'mode': A.ui('ok'); this.briefDef = MODE_DEFS[v]; this.briefDaily = false; this.go('briefing'); return;
      case 'daily': A.ui('ok'); this.briefDef = dailyDef(todayKey()); this.briefDaily = true; this.go('briefing'); return;
      case 'deploy': A.ui('ok'); this.startMission(this.briefDef!); return;
      case 'diff': A.ui('click'); this.settings.difficulty = v as DifficultyId; this.applySettings(); this.rerender(); return;
      case 'hangar': A.ui('ok'); this.go('hangar'); return;
      case 'hangar-from-brief': A.ui('ok'); this.go('hangar'); return;
      case 'hull': { if (!hullUnlocked(this.save, v)) { A.ui('deny'); return; } A.ui('click'); this.save.hull = v; this.persist(); this.view.showHangar(v, this.paintIdx()); this.rerender(); return; }
      case 'buy': { if (buyUpgrade(this.save, this.save.hull, v as 'engine')) { A.ui('level'); this.persist(); } else A.ui('deny'); this.rerender(); return; }
      case 'refund': refundUpgrades(this.save, this.save.hull); this.persist(); A.ui('back'); this.rerender(); return;
      case 'paint': A.ui('click'); this.save.paint = v; this.persist(); this.view.setPaint(this.paintIdx()); this.view.showHangar(this.save.hull, this.paintIdx()); this.rerender(); return;
      case 'trail': A.ui('click'); this.save.trail = v; this.view.trailId = v; this.persist(); this.rerender(); return;
      case 'settings': A.ui('ok'); this.go('settings'); return;
      case 'settings-pause': A.ui('ok'); this.settingsFromPause = true; this.go('settings', false); return;
      case 'tab': A.ui('click'); this.tab = v; this.rerender(); return;
      case 'bind': {
        const [action, idx] = v.split(':'); this.capturing = v; this.rerender();
        this.input.captureNext((code) => {
          this.capturing = '';
          if (code) {
            const b = this.settings.binds;
            for (const k of Object.keys(b)) b[k] = b[k].filter((c) => !(c === code && k !== action && !['mute', 'fps', 'camera'].includes(k) === !['mute', 'fps', 'camera'].includes(action)));
            const cur = [...(b[action] ?? [])]; cur[+idx] = code; b[action] = cur.filter(Boolean); this.applySettings(); A.ui('ok');
          }
          this.rerender();
        });
        return;
      }
      case 'resetbinds': this.settings.binds = JSON.parse(JSON.stringify(DEFAULT_BINDS)); this.applySettings(); A.ui('back'); this.rerender(); return;
      case 'howto': A.ui('ok'); this.go('howto'); return;
      case 'stats': A.ui('ok'); this.go('stats'); return;
      case 'back': this.back(); return;
      case 'resume': A.ui('ok'); this.resume(); return;
      case 'restart': A.ui('ok'); if (this.def) this.startMission(this.def); return;
      case 'quit': A.ui('click'); this.confirm('Quit to menu? This flight will be lost.', () => this.quitToMenu()); return;
      case 'm-yes': this.modal.classList.remove('on'); this.modalYes?.(); return;
      case 'm-no': this.modal.classList.remove('on'); return;
      case 'retry': A.ui('ok'); if (this.def) this.startMission(this.def); return;
      case 'next': { A.ui('ok'); const i = CAMPAIGN.findIndex((m) => m.id === this.def?.id); const n = CAMPAIGN[i + 1]; if (n) { this.briefDef = n; this.selMission = n.id; this.go('briefing', false); } return; }
      case 'menu': A.ui('back'); this.quitToMenu(); return;
      default: void el; return;
    }
  }

  // ------------------------------------------------------------------ mission flow
  startMission(def: MissionDef) {
    this.audio.init(); this.input.endFrame();
    const level = levelFromXp(this.save.xp);
    let diff = this.settings.difficulty;
    if (def.modifier === 'hard') diff = ({ easy: 'normal', normal: 'hard', hard: 'ace', ace: 'ace' } as const)[diff];
    const hullId = def.forceHull && !hullUnlocked(this.save, def.forceHull) ? def.forceHull : def.forceHull ?? this.save.hull;
    const hull = HULLS[hullId] ? hullId : 'wraith';
    const unlocked = SLOT_WEAPONS.filter((w) => level >= WEAPONS[w].unlockLevel);
    const paint = this.paintIdx(), trail = Math.max(0, TRAILS.findIndex((t) => t.id === this.save.trail));
    const sim = new Sim({ seed: def.seed, difficulty: diff, city: { seed: def.seed, density: def.density, heightScale: def.heightScale, half: WORLD.bounds }, playerHull: hull, callsign: this.save.callsign || 'PILOT', mods: modsFor(this.save, hull), paint, trail, unlocked, respawnPlayer: true, botRespawn: false, crates: def.script === 'rings' || def.script === 'ringrun' || def.script === 'canyon' ? 10 : 18 });
    sim.assist = this.settings.assist;
    if (def.modifier === 'glass') { sim.dmgScale = 2; sim.player.dmgMul *= 2; }
    if (def.modifier === 'scarce') { sim.ammoScale = 0.35; for (const w of ['rocket', 'rail', 'flak', 'mine', 'emp'] as const) sim.player.ammo[w] = Math.ceil(sim.player.ammo[w] * 0.35); }
    sim.player.invuln = 3;
    this.sim = sim; this.def = def; this.runner = new MissionRunner(sim, def);
    this.view.paintIndex = paint; this.view.trailId = this.save.trail;
    this.view.loadWorld(sim.city, def.sky, def.rain, def.seed);
    if (def.modifier === 'fog') envU.uFogDen.value *= 2.4;
    this.view.startGame(sim);
    this.ended = false; this.apDonor = null; this.musicT = 0; this.stack = [];
    this.hud.show(true); this.hud.resize(this.canvas.clientWidth, this.canvas.clientHeight); this.input.showTouch(true);
    this.show('playing');
    this.input.playing = true; this.input.resetAim(); this.input.engaged = true;
    if (!this.input.touchOn) this.input.requestLock();
    this.audio.setMusic('cruise');
    this.save.totals.flights++; this.persist();
    this.toast(def.title, 'big');
    for (const t of def.briefing.slice(0, 1)) this.toast(t);
    if (this.autopilot) this.setAutopilot(true);
  }
  setAutopilot(on: boolean) {
    this.autopilot = on;
    const sim = this.sim; if (!sim) return;
    if (on && !sim.player.ai) { const d = sim.spawn({ kind: 'bot', team: 0, hull: 'wraith' }); sim.player.ai = d.ai; sim.ships.splice(sim.ships.indexOf(d), 1); if (sim.player.ai) sim.player.ai.skill = 1.2; }
    if (!on) sim.player.ai = null;
  }
  pause() {
    if (this.state !== 'playing' || !this.sim) return;
    this.sim.paused = true; this.input.engaged = false; this.input.releaseLock(); this.input.showTouch(false);
    this.show('paused', pauseScreen()); this.audio.ui('click');
  }
  resume() {
    if (this.state !== 'paused' || !this.sim) return;
    this.sim.paused = false; this.show('playing'); this.input.showTouch(true); this.input.engaged = true; this.input.resetAim();
    if (!this.input.touchOn) this.input.requestLock();
  }
  togglePause() { if (this.state === 'playing') this.pause(); else if (this.state === 'paused') this.resume(); }
  quitToMenu() {
    this.sim = null; this.runner = null; this.input.playing = false; this.input.releaseLock(); this.hud.show(false); this.input.showTouch(false);
    this.view.loadWorld(new City({ seed: 1101, density: 0.95, heightScale: 1.1, half: WORLD.bounds }), 'sunset', true, 1101);
    this.view.mode = 'hangar'; this.go('menu', false);
  }

  finishMission() {
    const sim = this.sim!, runner = this.runner!, def = this.def!;
    this.ended = true; sim.paused = true; this.hud.show(false); this.input.playing = false; this.input.releaseLock(); this.input.showTouch(false);
    const r: MissionResult = runner.result();
    const save = this.save;
    const before = levelProgress(save.xp);
    const hullsBefore = PLAYER_HULLS.filter((h) => hullUnlocked(save, h));
    const wBefore = SLOT_WEAPONS.filter((w) => before.level >= WEAPONS[w].unlockLevel);
    addXp(save, r.xp);
    const after = levelProgress(save.xp);
    const unlocks: string[] = [];
    for (const h of PLAYER_HULLS) if (hullUnlocked(save, h) && !hullsBefore.includes(h)) unlocks.push('Hull: ' + HULLS[h].name);
    for (const w of SLOT_WEAPONS) if (after.level >= WEAPONS[w].unlockLevel && !wBefore.includes(w)) unlocks.push('Weapon: ' + WEAPONS[w].name);
    for (const p of PAINTS) if (after.level >= p.unlockLevel && before.level < p.unlockLevel) unlocks.push('Paint: ' + p.name);
    for (const p of TRAILS) if (after.level >= p.unlockLevel && before.level < p.unlockLevel) unlocks.push('Trail: ' + p.name);
    if (after.level > before.level) unlocks.unshift(`${after.level - before.level} upgrade point(s)`);
    let best = false;
    const t = save.totals; t.kills += r.kills; t.deaths += r.deaths; t.rings += r.rings; t.playTime += runner.elapsed; if (r.won) t.missions++;
    if (r.wave > t.wavesBest) t.wavesBest = r.wave;
    const isCamp = CAMPAIGN.some((m) => m.id === def.id);
    if (isCamp && r.won) { const old = save.campaign[def.id]; best = !old || r.score > old.best; save.campaign[def.id] = { medal: Math.max(old?.medal ?? 0, r.medal), best: Math.max(old?.best ?? 0, r.score), time: old?.time ? Math.min(old.time, r.time) : r.time }; }
    if (def.id === 'ringrun' && r.won) { if (!save.ringBest || r.time < save.ringBest) { save.ringBest = r.time; best = true; } }
    if (def.id === 'dogfight' && r.score > save.dogfightBest) { save.dogfightBest = r.score; best = true; }
    if (def.id.startsWith('daily') && r.won) { const k = def.id.slice(6); if (save.daily.date !== k || r.score > save.daily.best) { save.daily = { date: k, best: r.score }; best = true; } }
    this.persist();
    // leaderboard + achievements
    if (r.won) sdk.levelComplete(r.score); else sdk.gameOver(r.score);
    this.checkMissionAch(def, r, after.level);
    this.audio.setMusic(r.won ? 'victory' : 'defeat');
    const next = isCamp && CAMPAIGN.findIndex((m) => m.id === def.id) < CAMPAIGN.length - 1;
    this.show('debrief', debriefScreen(def, r, before, after, unlocks, next, best));
    requestAnimationFrame(() => requestAnimationFrame(() => { const el = document.getElementById('db-xp'); if (el) el.style.width = Math.round(after.frac * 100) + '%'; }));
    if (after.level > before.level) setTimeout(() => this.audio.ui('level'), 900);
  }

  private checkMissionAch(def: MissionDef, r: MissionResult, level: number) {
    const a = this.ach, sim = this.sim!;
    if (r.won) {
      if (def.id === 'm1') a.unlock('first_flight'); if (def.id === 'm3') a.unlock('convoy_done'); if (def.id === 'm4') a.unlock('campaign_half');
      if (def.id === 'm8') { a.unlock('campaign_done'); a.unlock('leviathan_down'); }
      if (def.id === 'ringrun') a.unlock('ring_run'); if (def.id === 'dogfight') a.unlock('dogfighter'); if (def.id.startsWith('daily')) a.unlock('daily_done');
      if (r.medal === 3) { a.unlock('gold_medal'); if (a.bump('golds') >= 3) a.unlock('gold_x3'); }
      if (this.settings.difficulty === 'ace') a.unlock('ace_win');
      if (sim.player.hp > 0 && sim.player.hp / sim.player.maxHp < 0.1) a.unlock('close_call');
    }
    if (r.wave >= 5) a.unlock('survivor_5'); if (r.wave >= 10) a.unlock('survivor_10');
    if (level >= 10) a.unlock('level_10');
    if (PLAYER_HULLS.every((h) => hullUnlocked(this.save, h))) a.unlock('full_hangar');
  }

  // ------------------------------------------------------------------ events
  private handleEvents(sim: Sim, events: SimEvent[]) {
    const p = sim.player, A = this.audio, inp = this.input;
    for (const e of events) {
      switch (e.t) {
        case 'shot': A.weapon(e.weapon, e.pos, e.ship === p.id); if (e.ship === p.id) { if (e.weapon === 'rail') inp.rumble(0.8, 0.4, 160); else if (e.weapon === 'cannon') inp.rumble(0.0, 0.18, 40); else inp.rumble(0.35, 0.2, 90); } break;
        case 'emp': A.weapon('emp', e.pos, e.ship === p.id); break;
        case 'explode': A.explosion(e.radius, e.pos); if (e.radius > 12 && p.alive && p.f.pos.distanceTo(e.pos) < 150) inp.rumble(0.6, 0.6, 180); break;
        case 'hit': A.hit(e.shield, e.victim === p.id, e.pos); if (e.victim === p.id) inp.rumble(e.amount > 20 ? 0.9 : 0.4, 0.5, 130); break;
        case 'kill': {
          if (e.killer === p.id && e.victim !== p.id) {
            A.kill(); const v = sim.shipById(e.victim);
            if (v && v.kind !== 'turret') this.toast('DESTROYED ' + (v.name || 'TARGET'));
            this.ach.unlock('first_blood');
            if (e.weapon === 'rocket') this.ach.unlock('rocket_kill'); if (e.weapon === 'rail') this.ach.unlock('rail_kill'); if (e.weapon === 'mine') this.ach.unlock('mine_kill'); if (e.weapon === 'flak') this.ach.unlock('flak_kill');
          }
          if (e.victim === p.id) { A.siren(); inp.rumble(1, 1, 400); }
          break;
        }
        case 'pickup': if (e.ship === p.id) { A.pickup(); this.toast('PICKUP: ' + e.kind.toUpperCase()); } break;
        case 'ring': A.ring(e.idx); this.toast(`RING ${e.idx + 1}/${e.total}`); break;
        case 'decoy': A.decoyLaunch(); break;
        case 'shieldblock': if (e.ship === p.id) A.shield(); break;
        case 'crash': if (e.ship === p.id) { A.crash(e.speed); inp.rumble(1, 0.8, 250); } break;
        case 'warn': if (e.kind === 'bounds' || e.kind === 'lowhp') A.alarm(); else if (e.kind === 'beam') { A.siren(); this.toast('MAIN BATTERY CHARGING', 'warn'); } break;
        case 'boss': this.toast(e.text, 'big'); A.siren(); break;
        case 'msg': if (e.text) this.toast(e.text, e.text.startsWith('MISSION') ? 'big' : ''); break;
        case 'lock': if (e.ship === p.id && e.locked) A.ui('click'); break;
        default: break;
      }
    }
    const st = sim.stats;
    if (st.maxSpeed >= 170) this.ach.unlock('speed_demon'); if (st.decoysWorked >= 1) this.ach.unlock('decoy_save'); if (st.empHits >= 3) this.ach.unlock('emp_blackout');
  }

  // ------------------------------------------------------------------ frame
  resize() {
    const host = document.getElementById('app')!; const w = Math.max(2, host.clientWidth), h = Math.max(2, host.clientHeight);
    this.view.resize(w, h); this.hud.resize(w, h);
  }

  private aimAssist(f: Frame, sim: Sim) {
    const p = sim.player;
    if (!this.settings.aimAssist || !f.fire || p.sel !== 'cannon' || !p.alive) return;
    const fwd = forwardOf(p.f.quat, new Vector3());
    let best: { d: Vector3; a: number } | null = null;
    for (const s of sim.ships) {
      if (!s.alive || s.team === p.team || s.kind === 'turret') continue;
      const to = s.f.pos.clone().sub(p.f.pos); const dist = to.length(); if (dist > 650) continue;
      to.addScaledVector(s.f.vel, dist / 330 * 0.8).normalize();
      const a = Math.acos(Math.min(1, fwd.dot(to)));
      if (a < 0.13 && (!best || a < best.a)) best = { d: to, a };
    }
    if (!best) return;
    const loc = best.d.clone().applyQuaternion(p.f.quat.clone().invert());
    f.flight.yaw = Math.max(-1, Math.min(1, f.flight.yaw + loc.x * 2.2)); f.flight.pitch = Math.max(-1, Math.min(1, f.flight.pitch + loc.y * 2.2));
  }

  loop(now: number) {
    const dtReal = Math.min(0.25, (now - this.last) / 1000); this.last = now;
    const t0 = performance.now();
    try { this.tick(dtReal); } catch (err) { console.error('[NEON VEIL] frame error', err); }
    this.cpuMs += performance.now() - t0; this.frames++; this.cpuMax = Math.max(this.cpuMax, performance.now() - t0);
    this.fpsAcc += dtReal; this.fpsN++;
    if (this.fpsAcc >= 0.5) { this.fpsShown = this.fpsN / this.fpsAcc; this.fpsAcc = 0; this.fpsN = 0; this.updateFps(); }
    requestAnimationFrame((t) => this.loop(t));
  }

  private updateFps() {
    if (!this.settings.showFps) return;
    const r = this.view.renderer.info, s = this.sim;
    this.fpsEl.textContent = `${this.fpsShown.toFixed(0)} fps  frame ${(1000 / Math.max(1, this.fpsShown)).toFixed(1)}ms  cpu ${(this.cpuMs / Math.max(1, this.frames)).toFixed(1)}ms\ncalls ${r.render.calls}  tris ${(r.render.triangles / 1000).toFixed(0)}k  geo ${r.memory.geometries}  tex ${r.memory.textures}\nships ${s ? s.ships.filter((x) => x.alive).length : 0}  proj ${s ? s.projectiles.length : 0}  quality ${this.view.tierName()}${this.view.autoTier ? ' (auto)' : ''}`;
  }

  private tick(dtReal: number) {
    const dt = Math.min(dtReal, 0.1);
    if (this.state === 'playing' && this.sim && this.runner) { this.tickPlaying(dt); return; }
    if (this.state !== 'playing') {
      // gamepad menu navigation
      const nav = this.input.padNav();
      if (nav && this.state !== 'boot') this.menuNav(nav);
      if (this.state === 'boot' && this.input.padNav()?.ok) this.act('launch', '', null);
    }
    if ((this.state === 'paused' || this.state === 'debrief') && this.sim) { this.view.frame(dt, this.sim); if (this.state === 'debrief') return; return; }
    this.view.frame(dt, null);
    this.audio.update(dt, null, this.view.camera.position, new Vector3(0, 0, -1).applyQuaternion(this.view.camera.quaternion), new Vector3(0, 1, 0), 0, 0, 0);
  }

  private menuNav(n: { up: boolean; down: boolean; left: boolean; right: boolean; ok: boolean; back: boolean }) {
    const scr = [...this.screens.values()].find((s) => s.classList.contains('on')); if (!scr) return;
    const items = [...scr.querySelectorAll<HTMLElement>('.btn:not([disabled]),.mcard:not(.locked),.tab,.swatch:not(.locked)')].filter((e) => e.offsetParent);
    if (!items.length) return;
    let i = items.findIndex((e) => e.classList.contains('focus'));
    if (n.down || n.right) i = Math.min(items.length - 1, i + 1); else if (n.up || n.left) i = Math.max(0, i < 0 ? 0 : i - 1);
    if (n.up || n.down || n.left || n.right) { items.forEach((e) => e.classList.remove('focus')); items[Math.max(0, i)].classList.add('focus'); items[Math.max(0, i)].scrollIntoView({ block: 'nearest' }); this.audio.ui('hover'); }
    if (n.ok) { const f = items.find((e) => e.classList.contains('focus')); if (f) f.click(); }
    if (n.back) { if (this.state === 'paused') this.act('resume', '', null); else if (['campaign', 'briefing', 'hangar', 'settings', 'howto', 'stats'].includes(this.state)) this.back(); }
  }

  private tickPlaying(dt: number) {
    const sim = this.sim!, runner = this.runner!, input = this.input;
    const f = input.poll(dt);
    if (f.pause) { this.pause(); return; }
    if (f.camera) { this.settings.cockpit = !this.settings.cockpit; this.view.cockpit = this.settings.cockpit; this.hud.applySettings(this.settings); }
    if (f.mute) { this.settings.mute = !this.settings.mute; this.applySettings(); this.toast(this.settings.mute ? 'MUTED' : 'SOUND ON'); }
    if (f.fps) { this.settings.showFps = !this.settings.showFps; this.applySettings(); }
    if (!this.autopilot) { this.aimAssist(f, sim); sim.applyPlayer(f); } else { sim.player.invuln = Math.max(sim.player.invuln, 0); }
    const p = sim.player;
    if (!this.ended) {
      sim.step(dt); runner.update(dt);
      if (runner.status !== 'running' && runner.endDelay <= 0) { sim.events.length = 0; this.finishMission(); return; }
    }
    for (const t of runner.toasts.splice(0)) this.toast(t);
    this.view.processEvents(sim.events, sim);
    this.handleEvents(sim, sim.events);
    this.hud.onEvents(sim.events, sim);
    sim.events.length = 0;
    this.view.frame(dt, sim);
    const ls: 0 | 1 | 2 = p.sel === 'rocket' && p.lock.target >= 0 && p.alive ? (p.lock.locked ? 2 : 1) : 0;
    const fwd = new Vector3(0, 0, -1).applyQuaternion(this.view.camera.quaternion), up = new Vector3(0, 1, 0).applyQuaternion(this.view.camera.quaternion);
    this.audio.update(dt, sim, this.view.camera.position, fwd, up, ls, p.lock.t, p.alive ? p.incoming : 0);
    this.lastLockState = ls;
    this.hud.update(dt, sim, runner, this.view.camera, { aimX: f.aimX, aimY: f.aimY, mouseMode: input.lastDevice === 'kbm', engaged: input.locked || input.engaged, touch: input.touchOn, device: input.lastDevice, fpsMs: this.view.fpsMs }, this.view.tierName(), f.scoreboard);
    if (input.touchOn) input.setTouchWeapon(WEAPONS[p.sel].name.split(' ')[0]);
    // adaptive music
    this.musicT -= dt;
    if (this.musicT <= 0) {
      this.musicT = 0.6;
      let near = 0;
      for (const s of sim.ships) if (s.alive && s.team !== p.team && s.kind !== 'turret' && s.f.pos.distanceTo(p.f.pos) < 650) near++;
      const boss = runner.boss && runner.boss.alive && runner.boss.f.pos.distanceTo(p.f.pos) < 900;
      const st: MusicState = boss ? 'boss' : near > 0 || p.incoming > 0 ? 'combat' : 'cruise';
      this.audio.setMusic(st); this.audio.intensity = Math.min(1, near / 4 + (p.hp < p.maxHp * 0.4 ? 0.3 : 0));
    }
    void DIFFICULTY; void this.lastLockState;
  }
}
