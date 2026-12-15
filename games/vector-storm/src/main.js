// VECTOR STORM 2 - boot, game state machine, fixed-step loop, and the glue between sim, view, audio, input, UI and the ForgeFlow SDK.
import { View } from "./view.js";
import { Sim } from "./sim.js";
import { Bot } from "./bot.js";
import { AudioEngine } from "./audio.js";
import { Input } from "./input.js";
import { UI } from "./ui.js";
import { createAchievements } from "./ffg_achievements.js";
import { ACHIEVEMENTS, DIFFICULTY, ENEMY_COLORS, SHIPS, PALETTES, ENEMIES, VERSION } from "./data.js";
import { loadSave, persist, applyRun, loadSettings, saveSettings, DEFAULT_SETTINGS } from "./save.js";
import { dailyInfo, fmtNum, clamp } from "./util.js";

const DT = 1 / 60;
const q = new URLSearchParams(location.search);
const DEBUG = q.has("wave") || q.has("bot");   // test-only URL switches: never grant achievements or submit scores from such a run

// safe storage (private mode / blocked storage must not break the game)
const storage = (() => {
  try { const t = "__vs"; localStorage.setItem(t, "1"); localStorage.removeItem(t); return localStorage; } catch (e) {
    const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  }
})();

const g = {
  state: "boot", sim: null, attract: null, bot: null, botDrive: q.has("bot"), lastCfg: null, daily: dailyInfo(),
  fps: 60, frameMs: 0, simMs: 0, heap: "n/a", errors: 0,
};
window.__vs = g;
window.addEventListener("error", () => { g.errors++; });
window.addEventListener("unhandledrejection", () => { g.errors++; });

g.settings = loadSettings(storage);
for (const k in DEFAULT_SETTINGS) if (g.settings[k] == null) g.settings[k] = DEFAULT_SETTINGS[k];
g.save = loadSave(storage).save;
g.persist = () => persist(storage, g.save);

const container = document.getElementById("game-container");
const startQuality = q.get("q") || (g.settings.quality === "auto" ? "medium" : g.settings.quality);
g.view = new View(container, Object.assign({}, g.settings, { quality: startQuality }));
g.view.applySettings(Object.assign(g.settings, q.get("q") ? { quality: q.get("q") } : {}));
g.view.setPalette(g.save.sel.palette); g.view.trailStyle = g.save.sel.trail;
g.audio = new AudioEngine({ master: g.settings.master, music: g.settings.music, sfx: g.settings.sfx });
g.input = new Input(g.view, g.settings, storage);
g.ach = createAchievements({ game: "vector-storm", defs: ACHIEVEMENTS });
g.ui = new UI(container, g);

// ------------------------------------------------------------------ settings
g.setSetting = (k, v) => {
  g.settings[k] = v; saveSettings(storage, g.settings);
  if (k === "master" || k === "music" || k === "sfx") g.audio.setVolumes({ [k]: v });
  else if (k === "leftHanded") g.input.layoutTouch();
  else g.view.applySettings(g.settings);
  if (k === "reduceMotion" || k === "flashSafe") g.view.applySettings(g.settings);
};

// camera zoom: mouse wheel, [ ] / - = keys, two-finger pinch
const zoomBy = (f) => g.setSetting("zoom", Math.round(Math.min(2.2, Math.max(0.85, (g.settings.zoom || 1) * f)) * 100) / 100);
container.addEventListener("wheel", (e) => { if (e.target.closest && e.target.closest(".panel,.menu,.set,[data-sl]")) return; e.preventDefault(); zoomBy(e.deltaY > 0 ? 1.08 : 1 / 1.08); }, { passive: false });
window.addEventListener("keydown", (e) => { if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; if (e.key === "[" || e.key === "-") zoomBy(1.1); else if (e.key === "]" || e.key === "=" || e.key === "+") zoomBy(1 / 1.1); });
{ const pts = new Map(); let d0 = 0;
  container.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") pts.set(e.pointerId, e); });
  container.addEventListener("pointermove", (e) => { if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, e); if (pts.size === 2) { const [a, b] = [...pts.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); if (d0) zoomBy(d0 / d); d0 = d; } });
  const up = (e) => { pts.delete(e.pointerId); d0 = 0; }; container.addEventListener("pointerup", up); container.addEventListener("pointercancel", up); }

// ------------------------------------------------------------------ attract mode (the title screen is a live demo)
function newAttract() {
  g.attract = new Sim({ seed: (Math.random() * 4e9) >>> 0, god: true, startWave: 2 + Math.floor(Math.random() * 12), ship: g.save.unlocked.ships[Math.floor(Math.random() * g.save.unlocked.ships.length)] });
  g.attract.player.inv = 1e9; g.bot = new Bot((Math.random() * 1e6) | 0);
  g.attractT = 0;
}
function activeSim() { return g.state === "menu" ? g.attract : g.sim; }

// ------------------------------------------------------------------ run lifecycle
g.startRun = (cfg) => {
  if (!navigator.userActivation || navigator.userActivation.hasBeenActive) g.audio.unlock();   // never create the audio context without a user gesture
  const mode = cfg.mode, daily = mode === "daily" ? dailyInfo() : null; g.daily = dailyInfo();
  const seed = daily ? daily.seed : (Math.random() * 4e9) >>> 0;
  g.lastCfg = { mode, difficulty: cfg.difficulty || "normal", ship: cfg.ship || "delta" };
  const sim = new Sim({ mode, difficulty: g.lastCfg.difficulty, ship: g.lastCfg.ship, seed, startWave: q.get("wave") ? +q.get("wave") : 1, profile: { maxWave: g.save.stats.maxWave, pinwheels: g.save.stats.pinwheels } });
  if (daily) sim.dailyKey = daily.key;
  g.sim = sim; g.state = "playing"; g.ended = false; g.endT = 0; g.musicI = 0.2;
  if (g.botDrive) g.bot = new Bot(7);
  const v = g.view; v.cam.cinematic = false; v.setPalette(g.save.sel.palette); v.trailStyle = g.save.sel.trail; v.setTheme(1, false);
  g.ui.hideAll(); g.ui.showHud(true); g.ui.popups.length = 0; g.ui.dispScore = 0; g.ui.lastKey = {};
  g.input.uiMode = false; g.input.clearEdges();
  g.input.setAbilityLabel(({ dash: "DASH", timeslow: "SLOW", pulse: "PULSE", blink: "BLINK" })[sim.ship.ability] || "SKILL");
  g.audio.setMusic("play", 0.2, 0);
  if (g.input.device === "touch") g.input.setTouchVisible(true, sim.player.bombs);
  if (mode === "tutorial") g.ui.banner("FLIGHT SCHOOL", "Learn the basics", "#19f2ff");
};
g.restart = () => { const c = g.lastCfg; g.ui.closeModal(true); g.startRun(c); };
g.toTitle = () => {
  g.ui.hideAll(); g.ui.showHud(false); g.input.setTouchVisible(false); g.input.uiMode = true;
  g.state = "menu"; g.sim = null; newAttract(); g.view.cam.cinematic = true; g.view.setTheme(g.attract.wave, false);
  g.audio.setMusic("menu", 0.3, 0); g.ui.show("title");
};
g.quitToTitle = () => { g.ui.closeModal(true); g.toTitle(); };
g.pause = () => {
  if (g.state !== "playing") return;
  g.state = "paused"; g.input.uiMode = true; g.input.setTouchVisible(false); g.input.hideSticks(); g.input.clearEdges();
  g.audio.sfx("ui_back"); g.ui.show("pause");
};
g.resume = () => {
  if (g.state !== "paused") return;
  g.ui.closeModal(true); g.ui.hideAll(); g.state = "playing"; g.input.uiMode = false; g.input.clearEdges();
  if (g.input.device === "touch") g.input.setTouchVisible(true, g.sim.player.bombs);
  g.audio.resume();
};
window.__PAUSE__ = { pause: () => g.pause(), resume: () => g.resume(), toggle: () => (g.state === "paused" ? g.resume() : g.pause()), isPaused: () => g.state === "paused" };

g.pickCard = (i) => { const s = g.sim; if (!s || g.state !== "draft") return; if (s.pickCard(i)) afterDraft(); };
g.skipCard = () => { const s = g.sim; if (!s || g.state !== "draft") return; if (s.skipDraft()) afterDraft(); };
function afterDraft() { g.ui.hideAll(); g.state = "playing"; g.input.uiMode = false; g.input.clearEdges(); if (g.input.device === "touch") g.input.setTouchVisible(true, g.sim.player.bombs); }

g.share = (sm, el) => {
  const modeName = sm.mode === "daily" ? "Daily Seed " + sm.dailyKey : sm.mode === "bossrush" ? "Boss Rush" : "Survival";
  const text = `I scored ${fmtNum(sm.score)} in VECTOR STORM (${modeName}, wave ${sm.wave}, x${sm.maxMult} multiplier) - play at https://forgeflowgames.com`;
  const done = (m) => { if (el) el.textContent = m; };
  if (navigator.share) navigator.share({ title: "VECTOR STORM", text }).then(() => done("Shared."), () => done(""));
  else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => done("Score copied to clipboard."), () => done(text));
  else done(text);
};

function finishRun(sim) {
  if (g.ended) return; g.ended = true;
  const sm = sim.summary(); sm.ts = Date.now();
  const tutorial = sm.mode === "tutorial";
  const res = applyRun(g.save, sm);
  if (!DEBUG && g.save.unlocked.ships.length >= SHIPS.length) g.ach.unlock("all_ships");
  if (!DEBUG && sm.mode === "daily") g.ach.unlock("daily_played");
  g.persist();
  let submitted = false, noSubmit = "";
  const d = DIFFICULTY[sm.difficulty];
  if (DEBUG) noSubmit = "Test run: nothing was submitted.";
  else if (sm.mode === "survival" && d && d.submit) {
    try { if (window.ForgeFlow && window.ForgeFlow.gameOver) { window.ForgeFlow.gameOver(sm.score); submitted = true; } } catch (e) { /* SDK unavailable */ }
  } else if (sm.mode === "survival") noSubmit = "Easy scores stay on this device.";
  else if (!tutorial) noSubmit = "Daily Seed and Boss Rush scores are saved on this device (the ForgeFlow board supports one score per game).";
  g.state = "over"; g.input.uiMode = true; g.input.setTouchVisible(false); g.input.hideSticks(); g.input.clearEdges();
  g.ui.showHud(false);
  g.audio.setMusic("over", 0.3, 0);
  g.ui.show("over", { won: sm.won, summary: sm, res, mutator: sim.mutator.name, submitted, noSubmit, tutorial });
}

// ------------------------------------------------------------------ events -> audio / rumble / HUD / achievements
function handleEvents(evs, sim, live) {
  const ui = g.ui, au = g.audio, inp = g.input, S = g.settings;
  const cm = ENEMY_COLORS[S.colorblind || "off"];
  for (const e of evs) {
    switch (e.k) {
      case "shoot": au.sfx("shoot"); break;
      case "hit": au.sfx("hit"); break;
      case "kill":
        au.sfx(e.big ? "bigkill" : "kill", { chain: sim.sc.chain });
        if (!e.pop && e.pts > 0) ui.popup(e.x, e.y, "+" + fmtNum(e.pts), cm[e.col] || "#fff", e.big ? 20 : 14, e.big ? 1.1 : 0.8);
        if (e.big) inp.rumble(0.35, 0.2, 90);
        break;
      case "geom": au.sfx("geom", { n: sim.sc.prog }); break;
      case "mult": { au.sfx("mult"); const m = ui.h.mult; m.classList.add("up"); setTimeout(() => m.classList.remove("up"), 120); break; }
      case "bomb": au.sfx("bomb"); inp.rumble(0.9, 0.9, 380); break;
      case "hurt": au.sfx("hurt"); inp.rumble(1, 0.8, 320); ui.banner("HULL HIT", sim.player.lives + (sim.player.lives === 1 ? " life left" : " lives left"), "#ff3b4e"); break;
      case "death": au.sfx("death"); inp.rumble(1, 1, 700); break;
      case "pickup": au.sfx("pickup"); break;
      case "lifegain": case "bombgain": au.sfx("lifegain"); ui.popup(e.x, e.y - 24, e.k === "lifegain" ? "+LIFE" : "+BOMB", e.k === "lifegain" ? "#ff6ad0" : "#ffd24a", 18, 1.2); break;
      case "warn": au.sfx("warn"); break;
      case "spawn": if (live) au.sfx("spawn"); break;
      case "dash": au.sfx("dash"); break;
      case "blink": if (e.mine) au.sfx("blink"); break;
      case "shieldup": au.sfx("shield"); break;
      case "shieldbreak": au.sfx("shieldbreak"); inp.rumble(0.6, 0.6, 200); break;
      case "block": au.sfx("block"); break;
      case "reveal": au.sfx("reveal"); break;
      case "snipe": au.sfx("snipe"); break;
      case "implode": au.sfx("implode"); break;
      case "slowfield": au.sfx("slow"); break;
      case "chain": au.sfx("chain"); break;
      case "boom": au.sfx("explode"); break;
      case "card": au.sfx("card"); break;
      case "clear": au.sfx("clear"); ui.banner("WAVE " + e.n + " CLEAR", e.bonus ? "Bonus +" + fmtNum(e.bonus) : "", "#5dffb0"); break;
      case "wave": {
        if (e.mode === "tutorial") break; au.sfx("wave");
        const names = (e.newTypes || []).map((t) => (ENEMIES[t] ? ENEMIES[t].name : t)).slice(0, 3).join("  /  ");
        if (e.boss) ui.banner(e.mode === "bossrush" ? "BOSS " + e.n : "WAVE " + e.n, "Boss incoming", "#ff4dd2");
        else ui.banner("WAVE " + e.n, names ? "New: " + names : "", "#19f2ff");
        break;
      }
      case "bossstart": au.sfx("boss"); inp.rumble(0.8, 0.5, 400); ui.banner(e.name, e.sub, "#ff4dd2"); break;
      case "bossphase": au.sfx("bossphase"); inp.rumble(0.9, 0.7, 350); ui.banner("PHASE SHIFT", e.name, "#ffd24a"); break;
      case "bossdie": au.sfx("bossdie"); inp.rumble(1, 1, 700); ui.banner(e.name + " DESTROYED", "+" + fmtNum(e.pts), "#5dffb0"); break;
      case "event": au.sfx("warn"); ui.banner(e.name, e.sub || "", "#ffd24a"); break;
      case "ach": if (live && !DEBUG) { g.ach.unlock(e.slug); au.sfx("ach"); } break;
      case "tut": if (e.step > 0) au.sfx("clear"); break;
      case "draft": if (live) { g.state = "draft"; g.input.uiMode = true; g.input.setTouchVisible(false); g.input.hideSticks(); g.input.clearEdges(); au.sfx("clear"); ui.show("draft", { cards: e.cards }); } break;
      case "over": if (live) finishRun(sim); break;
      case "victory": if (live) { g.endT = e.tutorial ? 0.9 : 2.2; g.victory = true; } break;
      default: break;
    }
  }
}

// debug / verification helper: fast-forward the live run with the bot (used by browser tests; not wired to any UI)
g.ff = (sec, stopAtDraft) => {
  const sim = g.sim; if (!sim) return null; const bot = g.bot || (g.bot = new Bot(5));
  for (let i = 0; i < sec * 60 && g.state !== "over"; i++) {
    if (g.state === "draft") { if (stopAtDraft) break; g.pickCard(Math.floor(Math.random() * 3)); continue; }
    if (g.state !== "playing") break;
    sim.step(DT, bot.think(sim, DT)); handleEvents(sim.drain(), sim, true);
  }
  return { wave: sim.wave, score: sim.sc.score, state: g.state };
};

// ------------------------------------------------------------------ music
function musicFor(sim) {
  if (g.state === "menu") return ["menu", 0.3, 0];
  if (g.state === "over") return ["over", 0.3, 0];
  const band = [0, 3, 5, 7, 2][Math.floor(Math.max(0, sim.wave - 1) / 5) % 5];
  const boss = !!(sim.boss && !sim.boss.dead);
  const target = clamp(sim.enemies.length / 90 + sim.sc.mult / 70 + (boss ? 0.35 : 0) + (sim.phase === "wave" ? 0.1 : -0.1), 0.05, 1);
  g.musicI += (target - g.musicI) * 0.03;
  return [boss ? "boss" : "play", g.musicI, band];
}

// ------------------------------------------------------------------ main loop
let last = performance.now(), acc = 0, hudT = 0, firstFrame = true;
function frame(now) {
  requestAnimationFrame(frame);
  const wall = Math.min(0.25, (now - last) / 1000); last = now;
  if (g.state !== "playing") g.input.update(null);   // menus: gamepad d-pad / stick navigation and button edges
  g.fps += ((1 / Math.max(wall, 1e-3)) - g.fps) * 0.05;
  const dt = Math.min(0.1, wall);
  let evs = [], viewEvs = null;
  const sim = activeSim();
  if (g.state === "menu" && sim) {
    // attract: bot plays a god-mode run behind the menu
    acc += dt; let n = 0;
    while (acc >= DT && n++ < 4) { acc -= DT; const inp = g.bot.think(sim, DT); if (sim.phase === "draft") sim.pickCard(0); sim.step(DT, inp); const e2 = sim.drain(); for (const e of e2) if (e.k !== "ach") evs.push(e); }
    g.attractT += dt; if (sim.phase === "over" || sim.phase === "victory" || g.attractT > 150) newAttract();
    g.view.frame(g.attract, dt, evs);
  } else if (sim) {
    const playing = g.state === "playing";
    if (playing) {
      const P = sim.player;
      acc += dt;
      if (acc >= DT) {           // only sample input on frames that will actually step (otherwise a tap / bomb press would be lost)
        g.input.update(P);
        const ed = g.input.consume();
        if (ed.pause) g.pause();
        else {
          let inp;
          if (g.botDrive && g.bot) inp = g.bot.think(sim, DT);
          else { const as = S_aim(g.settings.aimAssist, g.input.device); inp = { mx: g.input.mx, my: g.input.my, ax: g.input.ax, ay: g.input.ay, fire: g.input.fire, bomb: ed.bomb, ability: ed.ability, skip: ed.skip, assist: as }; }
          let n = 0; const t0 = performance.now();
          while (acc >= DT && n++ < 5) {
            acc -= DT; sim.step(DT, inp);
            inp = Object.assign({}, inp, { bomb: false, ability: false, skip: false });
            const e2 = sim.drain(); for (const e of e2) evs.push(e);
            if (sim.phase === "draft" || sim.phase === "over") break;
          }
          if (n >= 5) acc = 0;
          const ms = (performance.now() - t0) / Math.max(1, n); g.simMs += (ms - g.simMs) * 0.1;
        }
      }
      viewEvs = evs.slice();
      handleEvents(evs, sim, true);
      if (g.state === "playing" && g.input.device === "touch") g.input.setTouchVisible(true, sim.player.bombs);
      if (g.victory && g.endT > 0 && g.state === "playing") { g.endT -= dt; if (g.endT <= 0) { g.victory = false; finishRun(sim); } }
    }
    g.view.frame(sim, g.state === "paused" ? 1e-4 : dt, viewEvs || []);
    if (g.state !== "over") { hudT += dt; g.ui.updateHud(sim, g.view, g.state === "paused" ? 0 : dt); }
    if (g.state === "playing" || g.state === "draft") { const m = musicFor(sim); g.audio.setMusic(m[0], m[1], m[2]); }
  }
  if (g.state === "menu" && g.attract) { /* menu music already set by toTitle */ }
  g.frameMs = g.view.stats.frameMs || 0;
  if (performance.memory) g.heap = Math.round(performance.memory.usedJSHeapSize / 1048576);
  if (firstFrame) { firstFrame = false; const b = document.getElementById("vs-boot"); if (b) b.remove(); }
}
function S_aim(v, dev) { return v >= 0 ? v : dev === "kbm" ? 0 : 0.6; }

// ------------------------------------------------------------------ global events
const unlockAudio = () => { g.audio.unlock(); };
for (const ev of ["pointerdown", "keydown", "touchend"]) window.addEventListener(ev, unlockAudio, { capture: true });
window.addEventListener("keydown", (e) => { if (e.code === "F3") { e.preventDefault(); g.setSetting("showFps", !g.settings.showFps); } }, true);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) { if (g.state === "playing") g.pause(); g.audio.suspend(); } else g.audio.resume();
});
window.addEventListener("blur", () => { if (g.state === "playing") g.pause(); });
g.input.onPadChange = () => { if (g.ui.cur === "title") g.ui.show("title"); };
const onResize = () => { g.view.resize(); g.ui.resizePop(); };
window.addEventListener("resize", onResize);
window.addEventListener("orientationchange", () => setTimeout(onResize, 120));
if (window.ResizeObserver) new ResizeObserver(onResize).observe(container);

// ------------------------------------------------------------------ go
newAttract(); g.state = "menu"; g.view.cam.cinematic = true; g.view.setTheme(g.attract.wave, false);
g.audio.setMusic("menu", 0.3, 0);
const auto = q.get("autostart");
if (auto) { g.startRun({ mode: auto, difficulty: q.get("diff") || "normal", ship: q.get("ship") || "delta" }); if (q.get("wave")) { /* debug skip handled by ?wave in sim via profile */ } }
else g.ui.show("title");
requestAnimationFrame((t) => { last = t; requestAnimationFrame(frame); });
console.info("VECTOR STORM " + VERSION + " ready");
void PALETTES;
