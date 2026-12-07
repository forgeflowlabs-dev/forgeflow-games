/**
 * FFG runtime — 3d/ffg_elysium3d.js  (ES module)
 * ELYSIUM REALMS in 3D on the ffg_kernel_3d substrate — a Carcassonne-style tile-laying game with the Realm Affinity twist.
 *   · rules + AI live in sim/elysium_engine.js (tested; Gentle / Balanced / Fierce plan whole turns in a Web Worker)
 *   · 2–5 players: you, friends on the same screen (pass & play), computers, or online (ffg_seatplay)
 *   · painted tiles with props, ghost preview + valid pads, real 3D Guardian pawns, five realm looks, completion juice
 *   · Wanderer event tiles, Guardian ranks, draft mode, fields with a points preview, hint, undo of the uncommitted move
 *   · achievements for signed-in players (ffg_achievements.js)
 * Registers genre "elysium3d".
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./elysium_themes.js" + _V);
const Art = await import("./elysium_art.js" + _V);
const { createWorld, T } = await import("./elysium_world.js" + _V);
const { createElysiumUI } = await import("./elysium_ui.js" + _V);
const { createTable } = await import("./elysium_table.js" + _V);
const { createElysiumSfx } = await import("./elysium_sfx.js" + _V);
const { createElysiumClock } = await import("./elysium_clock.js" + _V);
const { createEngineClient } = await import("./elysium_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./elysium_achievements.js" + _V);
const { createMenu, CB_COLORS } = await import("./elysium_menu.js" + _V);
const { THEMES, THEME_ORDER, DEFAULT_THEME } = Themes;

const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.ElysiumEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "elysium_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

const PREF_KEY = "ffg_elysium_prefs2", SAVE_KEY = "ffg_elysium_save2";
const SEAT_COLORS = ["#56a8ff", "#f0a030", "#3fcf9a", "#e060a0", "#f0e442"];
const SEAT_HEX = SEAT_COLORS.map((c) => parseInt(c.slice(1), 16));
const LEVELS_UI = ["gentle", "balanced", "fierce"];
const ARCH_NAME = { start: "Founding Gate", temple: "Temple Grove", temple_road: "Pilgrim Temple", straight: "Open Road", curve: "Winding Road", tjunction: "Crossroads", cross: "Four Ways", city_cap: "Gatehouse", city_cap_road: "Gate Road", city_band: "Market Street", city_split: "Twin Towers", city_adj: "Corner Keep", city_adj_road: "Corner Road", city3: "Citadel", city3_road: "Citadel Road", city4: "Grand Plaza" };
const AFF_NAME = { ember: "Ember", tide: "Tide", gale: "Gale", stone: "Stone" };
const WANDERER_TEXT = {
  merchant: "The Merchant pays you 2 points for each of your pieces still on an open road.",
  pilgrim: "The Pilgrim lets you recall one of your pieces from the realm back to your supply.",
  stormcaller: "The Stormcaller reveals the next tile; every player with a piece on a feature touching that element scores 1.",
  cartographer: "The Cartographer draws two tiles: keep one for your next turn; the other returns to the bottom of the bag.",
  warden: "The Warden lets you repaint the element of any laid tile.",
  reveler: "The Reveler's feast: everyone scores 1 point and you score 2.",
};
const HOW_TO = [
  { h: "GOAL", p: "Build the realm tile by tile and score the most points when the last tile is laid. You score for <b>roads</b>, <b>cities</b>, <b>temples</b> and wild <b>fields</b> that your pieces hold." },
  { h: "YOUR TURN", p: "1. You draw a land tile. Tap a <b>glowing spot</b> where it can go, <b>rotate</b> it, then press <b>Place</b> — edges must match (road to road, city to city, meadow to meadow).<br>2. Optionally put <b>one piece</b> on the tile you just laid: pick a lit spot and press <b>Confirm</b>. A piece may only go on a feature nobody else holds." },
  { h: "SCORING", p: "A <b>road</b> pays 1 per tile. A <b>city</b> pays 2 per tile + 2 per pennant. A <b>temple</b> pays 9 once all 8 tiles around it are laid. The player with the most piece-weight on a feature scores it (ties: all tied players score) and the pieces come home. Unfinished features pay less at the end. A <b>field</b> (a farmer lying in the meadow) pays <b>3 for every finished city it touches</b> — only at the very end." },
  { h: "REALM AFFINITY", p: "Every tile carries an element — <b>Ember</b> (flame), <b>Tide</b> (waves), <b>Gale</b> (swirl) or <b>Stone</b> (crystal). Finish a feature whose tiles <b>all share one element</b> and it <b>Awakens</b>: +3 Harmony points and your Guardians on it rank up. A clear majority element gives +1 Resonance." },
  { h: "GUARDIANS", p: "Each player has 6 followers and 2 <b>Guardians</b>. A Guardian counts double-plus in a contest (2, 2, 3, 3 by rank). <b>Warden</b>: +1 point whenever it scores. <b>Sentinel</b>: can be called home early to score its unfinished feature. <b>Ascendant</b>: Realm Pulse — +2 for each nearby unfinished feature you hold." },
  { h: "WANDERERS", p: "Six special tiles are shuffled in: the Merchant, Pilgrim, Stormcaller, Cartographer, Warden and Reveler. Each triggers a one-time event when laid. If a tile can't be placed anywhere it is discarded (a free mulligan)." },
  { h: "TOOLS", p: "<b>Hint</b> (H) suggests a turn. <b>Undo</b> (Z) takes back your turn before you finish it. <b>Scoreboard</b> (S) shows where every point came from. Right-drag orbits, scroll zooms, Shift-drag or W A S D pans, <b>R</b> frames the realm. <b>Q / E</b> rotate the tile, <b>Enter</b> confirms. Play 2–5 players, pick a realm look and set a clock on the title screen." },
];

function loadPrefs() {
  const d = { theme: DEFAULT_THEME, n: 2, humans: 1, level: "balanced", minutes: 0, wanderers: true, affinityDepth: true, fieldAffinity: false, draft: false, pads: true, preview: true, follow: true, glyphs: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}

register3d("elysium3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.ElysiumEngine;
  if (!E) throw new Error("elysium engine failed to load");
  let shell = null;
  const music = createGameMusic("elysium", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createElysiumSfx();
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!THEMES[prefs.theme]) prefs.theme = DEFAULT_THEME;
  if (!LEVELS_UI.includes(prefs.level)) prefs.level = "balanced";
  if (![2, 3, 4, 5].includes(prefs.n)) prefs.n = 2;
  prefs.humans = Math.max(1, Math.min(prefs.n, prefs.humans | 0 || 1));
  const ach = createAchievements({ game: "elysium-realms", defs: ACH_DEFS });
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });

  const W = createWorld({ kernel, THREE, E, Art, Themes, seatColors: SEAT_HEX, prefs, merge: (l) => mergeGeometries(l, false) });
  kernel.camera.fov = 40; kernel.camera.updateProjectionMatrix();
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.2, radius: 0.6, threshold: 0.92, ssao: false });
  W.applyTheme(prefs.theme);

  // ── game state ───────────────────────────────────────────────────────────────
  const G = { n: 2, humans: 1, human: [true, false], level: "balanced", s: null, serial: 0, minutes: 0, online: null, names: [], seed: null };
  let phase = "menu";                    // menu | playing | ended
  let busy = false, thinking = false, aiToken = 0, roundOver = false;
  let drag = null, handKey = "", trackShown = [], orbsInFlight = 0, viewSeat = 0, pendingDrop = null;
  let valid = [], sel = null, prefRot = 0, selSeg = null, pieceKind = "follower", hintPlan = null, turnSnap = null, evStage = null, retintAff = null;
  let log = [], shown = [], tally = [], autopilot = false, assisted = false, testDriven = false, achTest = false, speed = 1, reviewMode = false, lastTileKey = null;
  let track = { aw: 0 };
  const session = { you: 0, cpu: 0 };
  const achTrace = [];
  let clockPausedByMenu = false;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms / speed));
  const award = (slug) => { if (testDriven && !achTest) return false; if (G.humans !== 1 || G.online) return false; const ok = ach.unlock(slug); achTrace.push({ slug, ok }); return ok; };
  const seatName = (i) => (G.names[i] || "Seat " + (i + 1));
  const isHuman = (i) => !!G.human[i];
  const myLocal = (i) => isHuman(i) && (!G.online || G.online.mySeat === i);
  const cur = () => G.s.turn;

  // ── layout mode / camera ────────────────────────────────────────────────────
  function pickMode() { const el = kernel.renderer.domElement, w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight; return { w, h, portrait: w / h < 0.95 || w < 560, wide: w >= 1200 }; }
  let ui = null;
  const POLAR = 0.78;
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: 7, maxDistance: 150, minPolarAngle: 0.06, maxPolarAngle: Math.PI * 0.47, rotateButton: "right", wasdPan: true, autoRotate: false });
  orbit.enablePan = true; orbit.screenSpacePanning = false;
  const canvas = kernel.renderer.domElement;
  const Table = createTable({ kernel, THREE, W, E, seatColors: SEAT_HEX, parent: kernel.parent, orbitTarget: () => orbit.target });
  Table.applyTheme(W.theme());
  let _tm = 0; kernel.onUpdate((dt) => { _tm += dt; Table.update(dt, _tm); });
  let userCam = false, topView = false, polarGoal = null, camGoal = null, viewMargins = { l: 0, r: 0, t: 0, b: 0 }, _vo = "", board = { cx: 0, cz: 0, r: 8, minx: 0, maxx: 0, miny: 0, maxy: 0 };
  function updateBoardBox() {
    const s = G.s; if (!s) return; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (const k of s.order) { const p = s.board[k]; a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.y); d = Math.max(d, p.y); }
    board = { minx: a, maxx: b, miny: c, maxy: d, cx: (a + b) / 2 * T, cz: (c + d) / 2 * T, r: Math.max(b - a, d - c) / 2 * T + T };
    W.setExtent(board.cx, board.cz, board.r);
  }
  const rackBox = { track: 0, below: 0 };           // extra pixels (top / bottom) the realm must leave free for the score track and the rack
  function rackLayout() {
    if (!ui || phase === "menu" || ui.root.classList.contains("cg-hidden")) { Table.layout({ show: false }); rackBox.track = rackBox.below = 0; if (ui) { ui.setTrayBounds(null); ui.quickAt(null); } return; }
    const m = pickMode(), cvs = canvas.getBoundingClientRect(), Wd = m.w, Ht = m.h, short = Ht < 520, phoneBar = Wd < 700 || Ht < 520;
    const R = (sel) => { const e = ui.root.querySelector(sel); if (!e || e.classList.contains("cg-hidden")) return null; const r = e.getBoundingClientRect(); return { l: r.left - cvs.left, r: r.right - cvs.left, t: r.top - cvs.top, b: r.bottom - cvs.top }; };
    const st = R(".cg-status"), sd = R(".cg-side"), tl = R(".cg-tools");
    const barW = phoneBar ? 176 : 118, tile = Math.round(Math.max(48, Math.min(m.portrait ? 64 : 86, Math.min(Wd, Ht) * (m.portrait ? 0.16 : 0.105)))), trackH = short ? 20 : 30;
    if (!m.portrait) {
      const L0 = (short ? tile * 0.4 : (sd ? sd.r : 0)) + 12, R0 = Wd - barW - 8, sw = Math.round(tile * 2.05), by = Ht - 12, R1 = tl ? tl.l - 12 : Wd - 12;
      const lay = { show: true, stack: { x: L0 + tile * 0.7, y: by - tile * 0.7, w: tile }, supply: { x: R0 - sw / 2, y: by - tile * 0.3, w: sw } };
      if (!short) lay.track = { x: (L0 + R1) / 2, y: (st ? st.b : 0) + 8 + trackH * 0.5, w: Math.min(520, R1 - L0 - 40) };
      else { const a = sd ? sd.r : 0, b = tl ? tl.l : Wd; lay.track = { x: (a + b) / 2, y: (st ? st.b : 0) + 4 + trackH * 0.5, w: Math.max(120, Math.min(340, b - a - 30)) }; }
      Table.layout(lay); ui.setTrayBounds(L0 + tile * 1.4 + 14, Wd - (R0 - sw - 26), 10); ui.quickAt(null);
      rackBox.below = 0; rackBox.track = trackH + 10;
    } else {
      ui.setTrayBounds(null); const tr = R(".cg-tray"), trT = tr ? tr.t : Ht - 130, band = Math.round(tile * 0.85), sw = Math.min(Math.round(Wd * 0.46), 190), cy = trT - 8 - band * 0.5;
      const top = Math.max(st ? st.b : 0, sd ? sd.b : 0);
      Table.layout({ show: true, stack: { x: 10 + tile * 0.7, y: cy, w: tile }, supply: { x: Wd - 8 - sw / 2, y: cy + band * 0.04, w: sw }, track: { x: Wd / 2, y: top + 8 + trackH * 0.5, w: Wd - 28 } });
      ui.quickAt(10 + tile * 1.4 + 12, cy - 22); rackBox.below = band + 14; rackBox.track = trackH + 12;
    }
  }
  function margins(m) {
    if (phase === "menu" || !ui || ui.root.classList.contains("cg-hidden")) return { l: 0, r: 0, t: 0, b: 0 };
    const rc = (sel) => { const e = ui.root.querySelector(sel); return e && !e.classList.contains("cg-hidden") ? e.getBoundingClientRect() : null; };
    const cvs = canvas.getBoundingClientRect(), st = rc(".cg-status"), sd = rc(".cg-side"), tl = rc(".cg-tools"), tr = rc(".cg-tray");
    let l = 0, r = 0, t = 8, b = 8;
    if (m.portrait) { t = Math.max(st ? st.bottom - cvs.top : 0, sd ? sd.bottom - cvs.top : 0) + 8; b = (tr ? cvs.bottom - tr.top : 0) + 8; }
    else { l = sd ? sd.right - cvs.left + 10 : 0; r = tl ? cvs.right - tl.left + 10 : 0; t = (st ? st.bottom - cvs.top : 0) + 6; b = (tr ? cvs.bottom - tr.top : 0) + 8; }
    t += rackBox.track; b += rackBox.below;
    return { l: Math.min(l, m.w * 0.42), r: Math.min(r, m.w * 0.2), t: Math.min(t, m.h * 0.4), b: Math.min(b, m.h * 0.46) };
  }
  const camAt = (polar, r, yaw) => new THREE.Vector3(Math.sin(yaw) * Math.sin(polar) * r, Math.cos(polar) * r, Math.cos(yaw) * Math.sin(polar) * r);
  function fitRadius(polar, yaw) {
    const m = pickMode(), mg = viewMargins = margins(m), cam = kernel.camera.clone(); cam.clearViewOffset(); cam.aspect = m.w / Math.max(1, m.h); cam.fov = kernel.camera.fov; cam.updateProjectionMatrix();
    const bx = Math.max(0.3, (m.w - mg.l - mg.r) / m.w), by = Math.max(0.3, (m.h - mg.t - mg.b) / m.h);
    const hx = Math.max((m.portrait ? 1.5 : 2.1) * T, (board.maxx - board.minx + 1.5) / 2 * T + 0.3), hz = Math.max(1.7 * T, (board.maxy - board.miny + 1.5) / 2 * T + 0.3), pts = [];
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const y of [0, 1.3]) pts.push(new THREE.Vector3(board.cx + sx * hx, y, board.cz + sz * hz));
    const tgt = new THREE.Vector3(board.cx, 0, board.cz), v = new THREE.Vector3();
    const fits = (r) => { cam.position.copy(camAt(polar, r, yaw)).add(tgt); cam.lookAt(tgt); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); for (const p of pts) { v.copy(p).project(cam); if (Math.abs(v.x) > bx * 0.99 || Math.abs(v.y) > by * 0.99) return false; } return true; };
    let lo = 8, hi = 220; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  function applyViewOffset() {
    const m = pickMode(), mg = viewMargins, key = m.w + "x" + m.h + ":" + mg.l + "," + mg.r + "," + mg.t + "," + mg.b; if (key === _vo) return; _vo = key;
    const dx = (mg.l - mg.r) / 2, dy = (mg.t - mg.b) / 2;
    if (dx || dy) kernel.camera.setViewOffset(m.w, m.h, -dx, -dy, m.w, m.h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
  }
  const _sph = new THREE.Spherical(), _off = new THREE.Vector3();
  function frame(hard) {   // aim the camera at the realm; the update loop eases toward the goal
    if (!G.s) return; updateBoardBox(); rackLayout();
    _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off); const yaw = Math.atan2(_off.x, _off.z), polar = topView ? 0.1 : POLAR;
    const r = fitRadius(polar, hard ? 0 : yaw); camGoal = { x: board.cx, z: board.cz, r, polar: hard ? polar : (topView ? 0.1 : null), yaw: hard ? 0 : null };
    if (hard) { _vo = ""; applyViewOffset(); orbit.target.set(board.cx, 0, board.cz); kernel.camera.position.copy(camAt(polar, r, 0)).add(orbit.target); orbit.update(); camGoal = null; }
  }
  function resetCamera() { userCam = false; topView = false; polarGoal = null; if (ui) ui.setActive("top", false); frame(true); }
  function toggleTopView() { topView = !topView; userCam = false; if (ui) ui.setActive("top", topView); polarGoal = topView ? 0.1 : POLAR; frame(false); camGoal && (camGoal.polar = polarGoal); }
  orbit.addEventListener("start", () => { userCam = true; camGoal = null; polarGoal = null; });
  kernel.onUpdate((dt) => {
    applyViewOffset();
    if (camGoal && !userCam) {
      const k = 1 - Math.exp(-dt * 4.5); orbit.target.x += (camGoal.x - orbit.target.x) * k; orbit.target.z += (camGoal.z - orbit.target.z) * k;
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off); _sph.radius += (camGoal.r - _sph.radius) * k;
      if (camGoal.polar != null) _sph.phi += (camGoal.polar - _sph.phi) * k;
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
      if ((camGoal.polar == null || Math.abs(camGoal.polar - _sph.phi) < 0.01) && Math.abs(camGoal.r - _sph.radius) < 0.05 && Math.abs(camGoal.x - orbit.target.x) < 0.05 && Math.abs(camGoal.z - orbit.target.z) < 0.05) camGoal = null;
    } else if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off); const d = polarGoal - _sph.phi; if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
  });
  const follow = () => { if (prefs.follow && !userCam) frame(false); };

  // ── drawing helpers for UI cards ────────────────────────────────────────────
  function cardCanvas(tid, aff, rot, size) {
    size = size || 128; const tl = E.TILES[tid], c = document.createElement("canvas"); c.width = c.height = size; const g = c.getContext("2d");
    const p = Art.paintTile(tl.arch, tl.pen ? 1 : 0, W.theme(), 384).color;
    g.save(); g.translate(size / 2, size / 2); g.rotate((rot || 0) * Math.PI / 2); g.drawImage(p, -size / 2, -size / 2, size, size); g.restore(); return c;
  }
  function glyphEl(aff) { const c = document.createElement("canvas"); c.width = c.height = 64; c.getContext("2d").drawImage(Art.glyphCanvas(aff, 128), 0, 0, 64, 64); return c; }
  const archLabel = (tid) => (ARCH_NAME[E.TILES[tid].arch] || E.TILES[tid].arch) + (E.TILES[tid].wanderer ? " · " + E.WANDERERS[E.TILES[tid].wanderer] : "") + (E.TILES[tid].pen ? " · pennant" : "");

  // ── scores / log / tally ────────────────────────────────────────────────────
  function resetTrackers() { resigned = -1; shown = new Array(G.n).fill(0); tally = []; for (let i = 0; i < G.n; i++) tally.push({ road: 0, city: 0, temple: 0, field: 0, bonus: 0, extra: 0 }); log = []; track = { aw: 0, fieldBest: 0 }; }
  function addLog(seat, text) { log.push({ seat, text, color: seat >= 0 ? SEAT_COLORS[seat] : "#ccc" }); if (log.length > 80) log.shift(); }
  function supplyHtml(seat) {
    const s = G.s, col = SEAT_COLORS[seat], f = E.supply(s, seat, "follower").length, gp = s.meeples.filter((m) => m.seat === seat && m.kind === "guardian");
    let h = '<span class="cg-pc" style="--c:' + col + '" title="Followers in supply">'; for (let i = 0; i < 6; i++) h += "<i" + (i < f ? "" : ' class="e"') + "></i>"; h += "</span> ";
    h += '<span class="cg-pc" style="--c:' + col + '" title="Guardians in supply">'; gp.forEach((m) => { h += "<b" + (m.node ? ' class="e"' : "") + "></b>"; }); h += "</span>";
    const top = Math.max.apply(null, s.gtier[seat]); if (top > 0) h += '<span class="cg-rank">' + E.GNAME[top] + "</span>";
    return h;
  }

  // ── UI ──────────────────────────────────────────────────────────────────────
  function stageText() {
    const s = G.s, p = s.turn;
    if (reviewMode) return { tone: "over", text: "Realm review", sub: "Orbit and zoom freely" };
    if (s.over) { const w = s.result.winners; return { tone: "over", text: w.length === 1 ? (isHuman(w[0]) && G.humans === 1 ? "You win!" : seatName(w[0]) + " wins") : "Shared victory", sub: "Final score" }; }
    if (!isHuman(p) || (G.online && G.online.mySeat !== p)) return { tone: thinking ? "think" : "opp", text: seatName(p) + (thinking ? " is thinking…" : "'s turn"), sub: s.phase === "deploy" ? "Choosing a piece" : "" };
    if (busy) return { tone: "opp", text: "Playing…", sub: "" };
    const nm = G.humans === 1 && !G.online ? "Your turn" : seatName(p) + "'s turn";
    if (s.phase === "draft") return { tone: "you", text: nm, sub: "Choose one of the three tiles" };
    if (s.phase === "place") return { tone: "you", text: nm, sub: sel ? (selLegal() ? "Press Place, or drag the tile there" : "That way does not fit — rotate it") : "Drag your tile onto a glowing spot" };
    if (s.phase === "event") return { tone: "you", text: E.WANDERERS[s.ev.w], sub: "Wanderer event" };
    if (s.phase === "deploy") return { tone: "you", text: "Place a piece?", sub: selSeg != null ? "Press Confirm (or tap it again)" : "Drag a piece onto a lit spot, or choose No piece" };
    return { tone: "you", text: nm, sub: "" };
  }
  /** keep the 3D table in step with the game: stack count, the tile in hand, the supply rack, the score track */
  function syncTable() {
    const s = G.s; if (!s || phase === "menu") { Table.dropHand(); return; }
    Table.setCount(s.bag.length + (s.offers ? s.offers.length : 0));
    const hs = s.over ? null : s.turn; const mineSeat = G.online ? G.online.mySeat : (G.humans === 1 ? 0 : (isHuman(s.turn) ? s.turn : viewSeat));
    viewSeat = mineSeat;
    const gds = s.meeples.filter((m) => m.seat === viewSeat && m.kind === "guardian").sort((a, b) => a.gi - b.gi).map((m) => ({ tier: s.gtier[viewSeat][m.gi], out: !!m.node }));
    Table.setSupply(viewSeat, E.supply(s, viewSeat, "follower").length, gds, "");
    if (!orbsInFlight || trackShown.length !== G.n) trackShown = shown.slice(); Table.setScores(trackShown);
    // the tile in hand: a face-down tile flips over on top of the stack at the start of every placing turn
    if (phase === "playing" && !s.over && s.phase === "place" && s.cur != null && !drag) {
      const key = s.seed + ":" + s.turnNo + ":" + s.cur + ":" + s.turn;
      if (handKey !== key || !Table.hasHand()) { handKey = key; const r = isHuman(s.turn) ? prefRot : 0; const keepAnim = !Table.hasHand(); Table.drawTile(s.cur, E.TILES[s.cur].aff, r, true); S.draw && S.draw(); }
      Table.setGlow(humanActs() && !sel);
    } else if (!(s.phase === "place") && !busy && !drag) { if (Table.hasHand() && !Table.isHeld()) Table.dropHand(); handKey = ""; }
  }
  function refreshUI() {
    if (!ui || !G.s) return; const s = G.s, p = s.turn, over = s.over || roundOver;
    const list = []; for (let i = 0; i < G.n; i++) list.push({ name: seatName(i), initial: String(i + 1), color: SEAT_COLORS[i], you: i === 0 && G.humans === 1 && !G.online, turn: !over && p === i && phase === "playing", sub: supplyHtml(i), score: shown[i], label: "pts" });
    ui.setPlayers(list);
    ui.setMatch("Bag <b>" + s.bag.length + "</b>" + (s.reserved.some((r) => r != null) ? " +" + s.reserved.filter((r) => r != null).length : ""), (G.n + " players") + (G.humans > 1 ? " · " + G.humans + " human" : "") + " · " + E.LEVELS[G.level].label);
    ui.setLog(log); ui.setStatus(stageText());
    ui.setTray(buildTray()); rackLayout(); syncTable();
    const mine = phase === "playing" && !over && !busy && !thinking && isHuman(p) && myLocal(p);
    ui.setEnabled({ undo: mine && !G.online && (!!turnSnap && (s.phase === "deploy" || s.phase === "event" || !!sel)), hint: mine && !G.online && s.phase === "place", resign: phase === "playing" && !over, new: true, scores: phase !== "menu" });
  }
  function buildTray() {
    const s = G.s; if (!s || phase === "menu") return null;
    if (reviewMode) return { title: "Realm review", sub: "Final score " + s.scores.join(" · "), buttons: [{ id: "results", label: "Results", primary: true, keep: true }, { id: "newgame", label: "New game", keep: true }] };
    if (s.over) return null;
    const p = s.turn; if (busy || thinking || !isHuman(p) || (G.online && G.online.mySeat !== p)) {
      if (s.phase === "place" && s.cur != null && !isHuman(p)) return { cardKey: "t" + s.cur, glyph: glyphEl(E.TILES[s.cur].aff), title: seatName(p) + " draws", sub: archLabel(s.cur) + " · " + AFF_NAME[E.TILES[s.cur].aff], buttons: [] };
      return null;
    }
    if (s.phase === "draft") return { title: "Pick a tile", sub: "Three drawn — the others go to the bottom of the bag.", offers: s.offers.map((t) => ({ canvas: cardCanvas(t, E.TILES[t].aff, 0, 96), label: archLabel(t) })), buttons: [] };
    if (s.phase === "place") {
      const aff = E.TILES[s.cur].aff, r = sel ? sel.rot : prefRot, nOpt = valid.length;
      let sub = AFF_NAME[aff] + " tile";
      if (E.TILES[s.cur].wanderer) sub += " · " + (WANDERER_TEXT[E.TILES[s.cur].wanderer] || "");
      if (sel && prefs.preview && lastPreview && lastPreview.key === sel.x + "," + sel.y + "," + sel.rot) sub += lastPreview.text ? " · <b>" + lastPreview.text + "</b>" : "";
      return { cardKey: "t" + s.cur + "r" + r, glyph: glyphEl(aff), title: archLabel(s.cur), sub, buttons: [{ id: "rotL", icon: "rotL", label: "", aria: "Rotate left (Q)" }, { id: "rotR", icon: "rotR", label: "", aria: "Rotate right (E)" }, { id: "place", icon: "check", label: "Place", primary: true, disabled: !selLegal(), keep: true }] };
    }
    if (s.phase === "deploy") {
      const opts = E.deployOptions(s), ret = E.retrievable(s, p), fol = E.supply(s, p, "follower").length, gd = E.supply(s, p, "guardian").length;
      if (!opts.length && !ret.length) return { title: "No piece to place", sub: "Every feature here is already held" + (fol + gd === 0 ? " (your supply is empty)" : ""), buttons: [{ id: "skip", label: "Continue", primary: true, keep: true }] };
      const b = [];
      if (fol) b.push({ id: "pf", icon: "plus", label: "Follower", on: pieceKind === "follower" });
      if (gd) b.push({ id: "pg", icon: "sword", label: "Guardian", on: pieceKind === "guardian" });
      if (ret.length) b.push({ id: "retrieve", icon: "undo", label: "Retrieve" });
      b.push({ id: "confirm", icon: "check", label: "Confirm", primary: true, disabled: selSeg == null, keep: true }, { id: "skip", icon: "skip", label: "No piece", keep: true });
      return { title: selSeg == null ? "Place a piece" : featureTitle(), sub: featureSub(), buttons: b };
    }
    if (s.phase === "event") return { title: E.WANDERERS[s.ev.w], sub: WANDERER_TEXT[s.ev.w], buttons: evStage === "retint" ? [{ id: "evskip", label: "Skip", icon: "skip", keep: true }] : [] };
    return null;
  }
  let lastPreview = null, selInfo = null;
  function featureTitle() { if (!selInfo) return "Place a piece"; const t = { city: "City", road: "Road", field: "Field", temple: "Temple" }[selInfo.type]; return (pieceKind === "guardian" ? "Guardian" : "Follower") + " on this " + t.toLowerCase(); }
  function featureSub() {
    if (!selInfo) return "Followers hold features; Guardians are stronger and rank up.";
    const f = selInfo; let t = "";
    if (f.type === "field") t = "Pays 3 per finished city it touches at the end: " + f.doneCities + " finished, " + f.openCities + " open → <b>" + f.would + " pts</b> if the game ended now";
    else if (f.type === "temple") t = "Pays 9 when all 8 neighbours are laid (" + f.open + " missing)";
    else t = (f.complete ? "Complete" : f.open + " open end" + (f.open === 1 ? "" : "s")) + " · worth <b>" + f.value + "</b> now" + (f.aff && f.aff.kind !== "none" ? " · " + (f.aff.kind === "harmony" ? "Harmony" : "Resonance") + " " + AFF_NAME[f.aff.aff] : "");
    return t;
  }

  // ── pads / ghost / selection ────────────────────────────────────────────────
  const padKey = (p) => p.x + "," + p.y;
  function uniquePads() { const m = new Map(); for (const p of valid) m.set(padKey(p), p); return [...m.values()]; }
  const rotsAt = (x, y) => valid.filter((p) => p.x === x && p.y === y).map((p) => p.rot).sort();
  const SIDE_NAME = ["north", "east", "south", "west"], TYPE_NAME = { f: "meadow", r: "road", c: "city" };
  /** why the current tile cannot lie at (x,y) turned to `rot`: {text, sub} or null when it fits */
  function whyIllegal(x, y, rot) {
    const s = G.s; if (!s || s.cur == null) return null; if (s.board[x + "," + y]) return { text: "That spot is already taken" };
    if (E.fits(s.board, s.cur, x, y, rot)) return null;
    const R = E.ARCH[E.TILES[s.cur].arch].rot[rot]; let touch = false, bad = null;
    for (let w = 0; w < 4; w++) { const nb = s.board[(x + E.DX[w]) + "," + (y + E.DY[w])]; if (!nb) continue; touch = true; const nt = E.ARCH[E.TILES[nb.t].arch].rot[nb.rot].sideType[(w + 2) % 4], mine = R.sideType[w]; if (nt !== mine && !bad) bad = { text: "The " + SIDE_NAME[w] + " edge doesn't match", sub: "Your " + TYPE_NAME[mine] + " would meet a " + TYPE_NAME[nt] + "." }; }
    return touch ? bad : { text: "A tile must touch the realm" };
  }
  const selLegal = () => !!(sel && G.s && G.s.phase === "place" && G.s.cur != null && E.fits(G.s.board, G.s.cur, sel.x, sel.y, sel.rot));
  function recomputePads() {
    const s = G.s; valid = []; sel = null; selSeg = null; selInfo = null; lastPreview = null; W.hideGhost(); W.clearMarkers(); W.hidePreviewPiece(); W.clearHighlights();
    if (s && s.phase === "place" && s.cur != null && humanActs()) valid = E.legalPlacements(s, s.cur);
    drawPads();
  }
  function drawPads() { const hp = hintPlan && G.s.phase === "place" ? hintPlan : null; const on = humanActs() && G.s.phase === "place"; W.setPads(on ? uniquePads() : [], sel, hp, (c) => rotsAt(c.x, c.y).includes(prefRot)); }
  const humanActs = () => { const s = G.s; return phase === "playing" && s && !s.over && !busy && !thinking && isHuman(s.turn) && (!G.online || G.online.mySeat === s.turn); };
  function setHandRot(r, anim) { const h = Table.handObj(); if (h && h.rot !== r) W.rotateTileObj(h, r, anim); }
  function selectPad(x, y, quiet) {
    const rots = rotsAt(x, y); if (!rots.length) return false;
    const r = rots.includes(prefRot) ? prefRot : rots[0];
    const anim = !!sel; sel = { x, y, rot: r }; prefRot = r; setHandRot(r, true);
    W.showGhost(G.s.cur, E.TILES[G.s.cur].aff, x, y, r, anim); W.tintTile(W.getGhost(), null); drawPads(); if (!quiet) S.select();
    updatePreview(); refreshUI(); return true;
  }
  function updatePreview() {
    if (!sel || !prefs.preview || !selLegal()) { lastPreview = null; return; }
    const key = sel.x + "," + sel.y + "," + sel.rot, pv = E.previewPlacement(G.s, sel.x, sel.y, sel.rot); if (!pv) { lastPreview = null; return; }
    const parts = [];
    for (const c of pv.completes) parts.push("closes " + (c.type === "temple" ? "a temple" : "a " + c.type) + (c.mine ? " (+" + c.pts + " for you)" : " (empty)"));
    lastPreview = { key, text: parts.join(", ") || "" };
  }
  /** turn the tile in your hand a quarter turn — all four ways are always selectable; a way that does not fit shows why */
  function rotate(dir) {
    if (!humanActs() || G.s.phase !== "place") return;
    prefRot = (prefRot + dir + 4) % 4; setHandRot(prefRot, true);
    if (drag && drag.type === "tile") { if (drag.held) W.rotateTileObj(drag.held, prefRot, true); if (drag.last) updateTileDrag(drag.last); }
    if (sel) { sel.rot = prefRot; W.rotateGhost(prefRot, true); const bad = whyIllegal(sel.x, sel.y, prefRot); W.tintTile(W.getGhost(), bad ? 0xc02818 : null); if (bad) ui.toast(bad.text + (bad.sub ? " — " + bad.sub : ""), 1700); updatePreview(); }
    S.rotate(); drawPads(); refreshUI();
  }

  // ── events + animation ──────────────────────────────────────────────────────
  function bannerEl() {
    if (bannerEl.el) return bannerEl.el; const e = document.createElement("div");
    Object.assign(e.style, { position: "absolute", top: "34%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "Georgia,'Segoe UI',serif", fontWeight: "900", textShadow: "0 3px 16px #000", transition: "opacity 0.35s", letterSpacing: "3px", opacity: "0" });
    kernel.parent.appendChild(e); bannerEl.el = e; return e;
  }
  function banner(text, color, ms) { try { const e = bannerEl(); e.style.color = color || "#fff"; e.style.fontSize = "clamp(22px,5vw,46px)"; e.textContent = text; e.style.opacity = "1"; clearTimeout(e._t); e._t = setTimeout(() => { e.style.opacity = "0"; }, Math.min(ms || 1000, 1400) / speed); } catch (e) {} }
  function popupAt(keys, text, color, sub) {
    try { let c; if (keys && keys.length) c = W.centroidOf(keys); else { const lp = G.s.board[G.s.last]; c = { x: lp.x * T, z: lp.y * T }; } const p = W.project(c.x, 1.2, c.z), now = performance.now(); popupAt.n = now - (popupAt.t || 0) < 1500 / speed ? (popupAt.n || 0) + 1 : 0; popupAt.t = now; ui.popup(p.x, p.y - Math.min(popupAt.n, 4) * 34, text, color, sub); } catch (e) {}
  }
  const HL_COL = { city: 0xffd25a, road: 0xffffff, temple: 0x8fe3ff, field: 0xb6ff7a };
  function lightFeature(type, keys, o) { try { const r = E.findFeature(G.s, type, keys); if (!r) return null; return W.highlight(r.parts, G.s, Object.assign({ color: HL_COL[type] || 0xffe27a }, o || {})); } catch (e) { return null; } }
  let pendingReturn = [];
  function homeFor(seat) {
    if (seat === viewSeat) return Table.supplyWorld();
    try { const row = ui.root.querySelectorAll(".cg-player")[seat]; if (row) { const r = row.getBoundingClientRect(), g = W.groundPoint(r.left + r.width / 2, r.top + r.height / 2, 1.2); if (g) return { x: g.x, y: 1.2, z: g.z, scale: 0.3 }; } } catch (e) {}
    return null;
  }
  async function flushReturns() { if (!pendingReturn.length) return; const ids = pendingReturn; pendingReturn = []; S.recall(); await Promise.all(ids.map((id) => { const m = E.mById(G.s, id); return W.removeMeeple(id, true, m ? homeFor(m.seat) : null); })); refreshUI(); }
  async function playEvents(evs) {
    const s = G.s;
    for (const e of evs) {
      switch (e.k) {
        case "wanderer": banner(E.WANDERERS[e.w], "#bff3ff", 1100); S.wanderer(); addLog(e.seat, seatName(e.seat) + " laid " + E.WANDERERS[e.w]); await sleep(700); break;
        case "deploy": { const m = E.mById(s, e.id); if (!m || !m.node) { addLog(e.seat, seatName(e.seat) + " placed a piece on the last tile"); break; } if (e.seat === 0 && m.kind === "guardian" && e.type !== "field") award("guardians_watch"); S.piece(m.kind === "guardian"); addLog(e.seat, seatName(e.seat) + " placed a " + (m.kind === "guardian" ? "Guardian" : "follower") + " on a " + e.type); const from = pendingDrop || (e.seat === viewSeat && Table.supplyWorld ? Table.supplyWorld() : null); pendingDrop = null; await W.addMeeple(m, s.n, s.gtier[m.seat][m.gi], true, s, from); break; }
        case "retrieve": addLog(e.seat, seatName(e.seat) + " called a Sentinel home"); S.recall(); await W.removeMeeple(e.id, true); break;
        case "recall": addLog(e.seat, seatName(e.seat) + " recalled a piece"); S.recall(); await W.removeMeeple(e.id, true); break;
        case "reveal": ui.toast("The Stormcaller reveals a " + AFF_NAME[e.aff] + " tile", 1800); break;
        case "reserve": ui.toast(seatName(e.seat) + " keeps a tile for next turn", 1600); break;
        case "retint": W.setAff(e.key, e.aff); { const [x, y] = E.parseK(e.key); W.burst(x * T, y * T, Art.AFF_INFO[e.aff].num, 18); } S.awaken(); addLog(e.seat, seatName(e.seat) + " repainted a tile " + AFF_NAME[e.aff]); await sleep(500); break;
        case "mulligan": ui.toast(archLabel(e.tile) + " can't be placed anywhere — discarded", 1800); S.mulligan(); addLog(-1, "A tile had nowhere to go and was discarded"); await sleep(600); await flushReturns(); break;
        case "done": {
          await flushReturns();
          const hl = lightFeature(e.type, e.keys, { dur: 1.5 / 1, max: 0.9 }); W.hopTiles(e.keys); const c = W.centroidOf(e.keys); W.burst(c.x, c.z, HL_COL[e.type] || 0xffe27a, 30, 1.1); S.complete(e.keys.length);
          if (e.aff && e.aff.kind === "harmony") { banner("AWAKENING · " + AFF_NAME[e.aff.aff].toUpperCase(), "#" + Art.AFF_INFO[e.aff.aff].num.toString(16).padStart(6, "0"), 1100); S.awaken(); }
          // pieces on this feature return after their score shows
          pendingReturn = pendingReturn.concat(W.meepleOn(e.keys).filter((id) => { const m = E.mById(s, id); return m && !m.node; }));
          await sleep(e.empty ? 350 : 650); break;
        }
        case "tier": {
          const m = E.mById(s, e.id); if (!m || !m.node) { addLog(e.seat, seatName(e.seat) + "'s Guardian rose to " + e.name); break; } W.rebuildMeeple(m, e.tier, boardAtEvent(m)); W.meepleBounce(e.id); S.tierUp(); const mp = W.meeplePos(e.id); if (mp) W.rankFx(mp.x, mp.z, 0xffe27a);
          ui.toast(seatName(e.seat) + "'s Guardian rises: " + e.name, 1800); addLog(e.seat, seatName(e.seat) + "'s Guardian became a " + e.name);
          if (e.seat === 0) { if (e.tier >= 2) award("sentinel_rises"); if (e.tier >= 3) award("ascendant"); }
          await sleep(500); break;
        }
        case "score": {
          const why = (e.why || []).join(" · ");
          shown[e.seat] = (shown[e.seat] || 0) + e.pts; S.tick(Math.min(12, e.pts)); popupAt(e.keys, "+" + e.pts, SEAT_COLORS[e.seat], seatName(e.seat) + (why ? " · " + why : ""));
          try { const cc = e.keys && e.keys.length ? W.centroidOf(e.keys) : (() => { const lp = s.board[s.last]; return { x: lp.x * T, z: lp.y * T }; })(), seat = e.seat, pts = e.pts; if (trackShown.length !== G.n) trackShown = shown.map((v, i) => (i === seat ? v - pts : v)); orbsInFlight++; Table.orbTo(cc, seat, () => { orbsInFlight = Math.max(0, orbsInFlight - 1); trackShown[seat] = (trackShown[seat] || 0) + pts; Table.setScores(trackShown); }); } catch (er) {} addLog(e.seat, seatName(e.seat) + " +" + e.pts + " " + String(e.src) + (why ? " (" + why + ")" : ""));
          scoreAchievements(e); refreshUI(); await sleep(e.end ? 650 : 520); break;
        }
        case "endFeature": await flushReturns(); lightFeature(e.type, e.keys, { dur: 1.1 }); await sleep(250); break;
        case "endField": {
          if (!e.pts && !e.cities.length) break;
          const rec = lightFeature("field", e.keys, { dur: 1.6, color: 0xb6ff7a, max: 0.7 }); const recs = e.cities.map((ck) => lightFeature("city", ck, { dur: 1.6, color: 0xffd25a, max: 0.9 }));
          if (e.cities.length) S.complete(e.cities.length + 2); await sleep(e.winners.length ? 900 : 300); break;
        }
        case "over": break;
        case "draw": case "reserved": case "offers": case "noTile": await flushReturns(); break;
        default: break;
      }
    }
    await flushReturns();
  }
  function boardAtEvent() { return G.s; }
  function scoreAchievements(e) {
    if (e.seat !== 0 || G.humans !== 1) return;
    const src = String(e.src || "");
    if (e.complete) {
      if (src === "city") { if (e.keys && e.keys.length >= 5) award("grand_metropolis"); }
      if (src === "road" && e.guard) award("roadwarden");
      if (src === "temple") award("temple_keeper");
      if (e.aff && e.aff.kind === "harmony") { award("elemental_harmony"); track.aw++; if (track.aw >= 3) award("harmony_trio"); }
    }
    if (src === "field" && e.end && e.pts >= 9) award("farmer_pays");
  }

  // ── actions (shared by the human and the computer) ──────────────────────────
  async function actPick(i) {
    const s = G.s; if (s.phase !== "draft") return false; const ev = E.pickOffer(s, i); if (!ev) return false; if (G.online && G.online.rec) G.online.rec('pick', i); S.draw(); recomputePads(); refreshUI(); return true;
  }
  async function actPlace(x, y, rot, fromGhost, pose) {
    const s = G.s; if (s.phase !== "place") return false; busy = true; const seat = s.turn, tid = s.cur, hadGhost = !!W.getGhost();
    const ev = E.place(s, x, y, rot); if (!ev) { busy = false; return false; }
    const hp = pose || Table.liftHand(); Table.consumeHand(); handKey = "";
    if (seat === 0) award("first_realm_woven");
    if (G.online && G.online.rec) G.online.rec('place', { x, y, rot });
    W.hideGhost(); W.setPads([]); valid = []; sel = null; lastTileKey = x + "," + y;
    addLog(seat, seatName(seat) + " laid " + archLabel(tid) + " (" + AFF_NAME[E.TILES[tid].aff] + ")");
    updateBoardBox(); refreshUI();
    S.place(); const land = W.addTile(s.board[x + "," + y], true, hp ? { x: hp.x, y: hp.y, z: hp.z, scale: hp.scale, rotY: hp.rotY, arc: pose ? 0.3 : 2.2, dur: pose ? 0.28 : 0.55 } : null); follow(); await land; W.dust(x * T, y * T);
    await playEvents(ev.filter((e) => e.k === "wanderer"));
    busy = false; refreshUI(); return true;
  }
  async function actEvent(choice) {
    const s = G.s; if (s.phase !== "event") return false; busy = true; const ev = E.resolveEvent(s, choice || null); if (!ev) { busy = false; return false; }
    if (G.online && G.online.rec) G.online.rec('ev', choice || null);
    await playEvents(ev); busy = false; evStage = null; refreshUI(); return true;
  }
  async function actDeploy(d) {
    const s = G.s; if (s.phase !== "deploy") return false; busy = true; const seat = s.turn;
    W.clearMarkers(); W.hidePreviewPiece(); W.clearHighlights(); selSeg = null; selInfo = null;
    const ev = E.deploy(s, d || null); if (!ev) { busy = false; return false; }
    if (G.online && G.online.rec) G.online.rec('dep', d || null);
    if (!d) addLog(seat, seatName(seat) + " kept their pieces");
    turnSnap = null; if (isHuman(seat) && myLocal(seat)) clock.stop(); hintPlan = null;
    refreshUI(); await playEvents(ev);
    shown = s.scores.slice(); busy = false; refreshUI();
    if (G.online) G.online.afterLocalTurn && G.online.afterLocalTurn();
    if (s.over) { await finishUI(); return true; }
    saveGame(); follow(); setTimeout(() => runTurn(G.serial), 120 / speed); return true;
  }

  // ── turn machine ────────────────────────────────────────────────────────────
  const clock = createElysiumClock({ onTick: (v) => { if (ui) ui.setClock(v); }, onFlag: () => { autopilot = true; assisted = true; if (ui) ui.toast("Time's up — the realm's steward plays your turns from now on", 3200); if (phase === "playing" && humanActs()) setTimeout(() => runTurn(G.serial), 400); } });
  function snapshotNow() { return E.clone(G.s); }
  async function runTurn(serial) {
    if (serial !== G.serial || phase !== "playing" || roundOver) { refreshUI(); return; }
    const s = G.s; if (s.over) { await finishUI(); return; }
    const seat = s.turn;
    if (busy || thinking) { refreshUI(); return; }
    if (G.online && G.online.handle) { if (G.online.handle(seat)) return; }
    if (!isHuman(seat) || (autopilot && isHuman(seat) && G.humans === 1)) { await aiTurn(seat, serial); return; }
    // a human seat
    if (!turnSnap && (s.phase === "place" || s.phase === "draft")) turnSnap = snapshotNow();
    if (s.phase === "place" || s.phase === "draft") { clock.start(); hintPlan = null; recomputePads(); if (s.phase === "place" && valid.length) { const u = uniquePads(); if (u.length === 1) { prefRot = rotsAt(u[0].x, u[0].y)[0]; selectPad(u[0].x, u[0].y, true); } else if (!sel) { const hp = null; } } refreshUI(); return; }
    if (s.phase === "event") { refreshUI(); humanEvent(serial); return; }
    if (s.phase === "deploy") { clock.start(); humanDeployStage(); return; }
  }
  function humanDeployStage() {
    const s = G.s, opts = E.deployOptions(s), ret = E.retrievable(s, s.turn), p = s.board[s.last];
    selSeg = null; selInfo = null; pieceKind = E.supply(s, s.turn, "follower").length ? "follower" : "guardian";
    W.setPads([]); W.clearMarkers(); W.hidePreviewPiece();
    if (opts.length) W.showMarkers(p, opts, null);
    if (!opts.length && !ret.length) { ui.toast("No free feature to place a piece on", 1400); refreshUI(); setTimeout(() => { if (G.s === s && s.phase === "deploy" && !busy) actDeploy(null); }, 900 / speed); return; }
    refreshUI();
  }
  /** light up the feature under a piece spot and describe it; `withPiece` also shows the see-through piece standing there */
  function previewSeg(seg, withPiece) {
    const s = G.s, p = s.board[s.last], opts = E.deployOptions(s), o = opts.find((x) => x.seg === seg); if (!o) return false;
    if (pieceKind === "follower" && !o.canFollower) pieceKind = "guardian"; if (pieceKind === "guardian" && !o.canGuardian) pieceKind = "follower";
    selSeg = seg; W.showMarkers(p, opts, seg); W.clearHighlights();
    if (o.type === "field") { const fi = E.fieldInfo(s, p.x, p.y, seg); selInfo = { type: "field", doneCities: fi.doneCities, openCities: fi.openCities, would: fi.would }; W.highlight(fi.parts, s, { color: HL_COL.field, dur: 99, hold: true, max: 0.65 }); for (const c of fi.cityKeys) if (c.parts) W.highlight(c.parts, s, { color: c.complete ? 0xffd25a : 0xaaaaaa, dur: 99, hold: true, max: c.complete ? 0.8 : 0.35 }); }
    else { const fi = E.featureInfo(s, p.x, p.y, seg); selInfo = { type: fi.type, value: fi.value, open: fi.open, complete: fi.complete, aff: fi.aff }; W.highlight(fi.parts, s, { color: HL_COL[fi.type] || 0xffffff, dur: 99, hold: true, max: 0.65 }); }
    if (withPiece) W.showPreviewPiece(p, seg, s.turn, pieceKind, pieceKind === "guardian" ? s.gtier[s.turn][E.supply(s, s.turn, "guardian")[0].gi] : 0); else W.hidePreviewPiece();
    return true;
  }
  function pickSeg(seg) {
    const s = G.s, opts = E.deployOptions(s), o = opts.find((x) => x.seg === seg); if (!o) return;
    if (selSeg === seg) { confirmDeploy(); return; }
    S.select(); previewSeg(seg, true); refreshUI();
  }
  function setPiece(kind) { if (G.s.phase !== "deploy") return; pieceKind = kind; S.select(); if (selSeg != null) { const sg = selSeg; selSeg = null; pickSeg(sg); } refreshUI(); }
  function confirmDeploy() { if (!humanActs() || G.s.phase !== "deploy" || selSeg == null) return; const o = E.deployOptions(G.s).find((x) => x.seg === selSeg); if (!o) return; const piece = pieceKind === "guardian" && o.canGuardian ? "guardian" : "follower"; actDeploy({ seg: selSeg, piece }); }
  async function confirmPlace() { if (!humanActs() || G.s.phase !== "place" || !sel || !selLegal()) return; const c = sel; clock.stop(); const ok = await actPlace(c.x, c.y, c.rot, true); if (ok) setTimeout(() => runTurn(G.serial), 80 / speed); }
  async function humanEvent(serial) {
    const s = G.s, e = s.ev, seat = s.turn; if (!e || evStage) return; evStage = e.w;
    if (e.w === "cartographer") {
      const id = await ui.choose({ title: "The Cartographer", text: WANDERER_TEXT.cartographer, choices: e.tiles.map((t, i) => ({ id: String(i), label: archLabel(t) + " · " + AFF_NAME[E.TILES[t].aff], canvas: cardCanvas(t, E.TILES[t].aff, 0, 96) })) });
      if (serial !== G.serial) return; if (seat === 0) award("wanderer_friend"); await actEvent({ keep: id === "1" ? 1 : 0 }); runTurn(G.serial);
    } else if (e.w === "pilgrim") {
      const mine = s.meeples.filter((m) => m.seat === seat && m.node);
      const id = await ui.choose({ title: "The Pilgrim", text: "Recall one of your pieces to your supply, or keep them all.", cancel: "Keep all", choices: mine.map((m) => { const fi = E.featureInfo(s, m.node.x, m.node.y, m.node.seg); return { id: m.id, label: (m.kind === "guardian" ? "Guardian" : "Follower") + " · " + fi.type + " (" + fi.keys.length + " tiles)" }; }) });
      if (serial !== G.serial) return; if (id && seat === 0) award("wanderer_friend"); await actEvent(id ? { recall: id } : null); runTurn(G.serial);
    } else if (e.w === "warden") {
      const el = await ui.choose({ title: "The Warden", text: "Choose an element, then tap a laid tile to repaint it.", cancel: "Skip", choices: E.AFFS.map((a) => ({ id: a, label: AFF_NAME[a], canvas: glyphBig(a) })) });
      if (serial !== G.serial) return; if (!el) { await actEvent(null); runTurn(G.serial); return; }
      retintAff = el; evStage = "retint"; ui.toast("Tap a tile to paint it " + AFF_NAME[el], 3000); refreshUI();
    }
  }
  function glyphBig(a) { const c = document.createElement("canvas"); c.width = c.height = 86; const g = c.getContext("2d"); g.fillStyle = "#0e1624"; g.fillRect(0, 0, 86, 86); g.drawImage(Art.glyphCanvas(a, 128), 6, 6, 74, 74); return c; }
  async function retintTile(key) {
    if (evStage !== "retint" || !retintAff) return; const el = retintAff; retintAff = null; evStage = "busy";
    if (G.s.turn === 0) award("wanderer_friend");
    await actEvent({ key, aff: el }); runTurn(G.serial);
  }

  async function aiTurn(seat, serial) {
    const s = G.s, token = ++aiToken; thinking = true; refreshUI(); const t0 = performance.now();
    const level = isHuman(seat) ? "balanced" : G.level;
    let res = await engine.plan({ state: s, level, timeMs: level === "fierce" ? 1200 : 700 });
    if (res === undefined || token !== aiToken || serial !== G.serial || phase !== "playing") return;
    let plan = res && res.plan; if (!plan) { plan = E.randomPlan(s); }
    const rest = 650 - (performance.now() - t0); if (rest > 0) await sleep(rest);
    if (token !== aiToken || serial !== G.serial || phase !== "playing") return;
    thinking = false; refreshUI();
    if (s.phase === "draft") { await actPick(plan.pick == null ? 0 : plan.pick); }
    if (token !== aiToken || serial !== G.serial) return;
    if (s.phase === "place") { const ok = await actPlace(plan.x, plan.y, plan.rot); if (!ok) { const rp = E.randomPlan(s); await actPlace(rp.x, rp.y, rp.rot); plan = rp; } }
    if (token !== aiToken || serial !== G.serial) return;
    if (s.phase === "event") await actEvent(plan.ev || null);
    if (token !== aiToken || serial !== G.serial) return;
    if (s.phase === "deploy") { const dep = plan.dep && (plan.dep.retrieve || plan.dep.seg != null) ? plan.dep : null; let ok = await actDeploy(dep); if (!ok) await actDeploy(null); }
  }

  // ── game start / end ────────────────────────────────────────────────────────
  function buildNames() {
    G.names = []; G.human = [];
    for (let i = 0; i < G.n; i++) { const h = i < G.humans; G.human.push(h); G.names.push(h ? (G.humans === 1 ? "You" : "Player " + (i + 1)) : "Computer " + "ABCD"[i - G.humans]); }
  }
  function newGameState(o) {
    G.serial++; aiToken++; engine.cancel(); thinking = false; busy = false; roundOver = false; reviewMode = false; autopilot = false; assisted = false; turnSnap = null; hintPlan = null; evStage = null; selSeg = null; sel = null; valid = []; pendingReturn = []; lastTileKey = null;
    clock.reset(); if (ui) { ui.closeModal(); ui.setNote(null); } W.clearHighlights(); W.clearMarkers(); W.hidePreviewPiece(); W.hideGhost(); Table.dropHand(); handKey = ""; trackShown = []; orbsInFlight = 0; if (drag) { drag = null; orbit.enabled = true; }
    const rl = G.online ? G.online.rules : { wanderers: prefs.wanderers, affinityDepth: prefs.affinityDepth, fieldAffinity: prefs.fieldAffinity, draft: prefs.draft || o.draft };
    G.s = E.newGame({ n: G.n, seed: G.seed != null ? G.seed : undefined, wanderers: rl.wanderers, affinityDepth: rl.affinityDepth, fieldAffinity: rl.fieldAffinity, draft: rl.draft });
    if (o.bag != null) { G.s.bag.length = Math.min(G.s.bag.length, o.bag); }
    resetTrackers(); W.clearMeeples(); W.rebuildTiles(G.s); shown = G.s.scores.slice(); updateBoardBox();
  }
  function beginGame(o) {
    o = o || {}; phase = "playing"; G.n = o.n || prefs.n; G.humans = Math.max(1, Math.min(G.n, o.humans || prefs.humans)); G.level = o.level || prefs.level; G.minutes = o.minutes != null ? o.minutes : prefs.minutes; buildNames();
    if (G.online) { G.n = G.online.seats.length; G.human = G.online.seats.map((x) => x.kind === 'human'); G.humans = G.human.filter(Boolean).length; G.names = G.online.seats.map((x, i) => (x.name && x.name !== 'Host' ? x.name : (i === 0 ? 'Host' : 'Player ' + (i + 1))) + (G.online.mySeat === i ? ' (you)' : '')); }
    newGameState(o); testDriven = !!o.test; ui.show(); setLayoutClass(); if (orbit) orbit.autoRotate = false;
    clock.configure(G.humans === 1 && !G.online ? G.minutes * 60000 : 0); resetCamera(); refreshUI();
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", arm); window.removeEventListener("keydown", arm); }; window.addEventListener("pointerdown", arm); window.addEventListener("keydown", arm); } catch (e) {}
    const first = G.s.ev0 || []; if (first.some((e) => e.k === "mulligan")) ui.toast("The first tile had nowhere to go and was discarded", 1800);
    banner(G.humans === 1 && !G.online ? "ELYSIUM REALMS" : "THE REALM AWAKENS", "#bff3ff", 900);
    setTimeout(() => runTurn(G.serial), 700 / speed);
  }
  function loseWin(res) { return res.winners.includes(0); }
  async function finishUI() {
    if (roundOver) return; roundOver = true; phase = "ended"; busy = false; thinking = false; aiToken++; engine.cancel(); clock.stop(); W.clearMarkers(); W.hidePreviewPiece(); W.hideGhost(); W.setPads([]);
    const s = G.s, res = s.result, serial = G.serial; shown = s.scores.slice();
    try { clearSave(); } catch (e) {}
    W.clearMeeples(); refreshUI();
    const youWin = G.humans === 1 && !G.online ? res.winners.includes(0) : false;
    if (G.humans === 1 && !G.online) {
      if (youWin) session.you++; else session.cpu++;
      if (resigned < 0) award("realm_complete"); if (youWin && resigned < 0) { award("realm_sovereign"); if (G.n === 5 && s.scores[0] >= 60) award("luminous_legend"); if (G.level === "fierce") award("fierce_win"); if (G.level === "fierce" && G.n >= 3 && !assisted) award("realm_unbowed"); }
    }
    try { S.end(youWin || G.humans > 1); } catch (e) {}
    banner(res.winners.length === 1 ? seatName(res.winners[0]) + " WINS" : "SHARED VICTORY", youWin ? "#58d68d" : "#ffd25a", 1500);
    reviewMode = false; await sleep(1200); if (serial !== G.serial) return;
    showResults(true);
  }
  function tableData() {
    const s = G.s, cols = []; for (let i = 0; i < G.n; i++) cols.push({ name: seatName(i), color: SEAT_COLORS[i] });
    const tl = s.tally || tally, row = (label, f) => ({ label, v: tl.map((t, i) => f(t, i)) }), rows = [row("Roads", (t) => t.road), row("Cities", (t) => t.city), row("Temples", (t) => t.temple), row("Fields (end)", (t) => t.field), row("Affinity & rank bonus", (t) => t.bonus), row("Wanderers & Pulse", (t) => t.extra)];
    const sc = s.scores, top = Math.max.apply(null, sc); rows.push({ label: "Total", v: sc.slice(), tot: true, win: (s.result ? s.result.winners.slice() : sc.map((x, i) => (x === top ? i : -1)).filter((i) => i >= 0)) });
    return { cols, rows };
  }
  async function showResults(final) {
    const s = G.s, res = s.result, serial = G.serial; let id;
    if (final && s.over) {
      const one = res.winners.length === 1, w = res.winners[0], me = G.humans === 1 && !G.online, youWin = me && res.winners.includes(0);
      const how = res.how === "awakened" ? "Tie broken by most Awakenings." : res.how === "cities" ? "Tie broken by most cities." : "";
      id = await ui.showCard({ kind: me ? (youWin ? "win" : "loss") : "draw", title: youWin ? (one ? "You win the realm!" : "You share the crown!") : !one ? "A shared crown" : me ? seatName(w) + " rules the realm" : seatName(w) + " wins!", text: (how || "Final scores after " + s.turnNo + " tiles.") + (me ? "<br>Session: you " + session.you + " – computer " + session.cpu : ""), table: tableData(), buttons: G.online ? [{ id: "review", label: "Review realm" }, { id: "new", label: "Back to menu", primary: true }] : [{ id: "rematch", label: "Play again", primary: true }, { id: "review", label: "Review realm" }, { id: "new", label: "New game" }] });
    } else {
      id = await ui.showCard({ kind: "draw", title: "Scoreboard", text: "Where every point came from. Fields and unfinished features score at the end.", table: tableData(), buttons: [{ id: "close", label: "Close", primary: true }] });
    }
    if (serial !== G.serial) return;
    if (id === "rematch") { G.rematching = true; G.seed = null; beginGame({ n: G.n, humans: G.humans, level: G.level, minutes: G.minutes }); }
    else if (id === "new") goMenu();
    else if (id === "review") { reviewMode = true; refreshUI(); }
  }
  function goMenu() {
    if (G.online) { const o = G.online; G.online = null; try { o.leave && o.leave(); } catch (e) {} }
    aiToken++; engine.cancel(); thinking = false; busy = false; G.serial++; clock.stop(); clock.configure(0); roundOver = false; reviewMode = false; phase = "menu"; sel = null; valid = []; turnSnap = null;
    W.clearMarkers(); W.hidePreviewPiece(); W.hideGhost(); W.setPads([]); W.clearHighlights(); W.clearMeeples(); ui.closeModal(); ui.hide(); ui.setClock({ enabled: false }); ui.setNote(null); Table.dropHand(); handKey = ""; Table.layout({ show: false }); if (drag) { drag = null; orbit.enabled = true; }
    G.n = 2; G.humans = 1; buildNames(); G.s = E.newGame({ n: 2, seed: 20260101 }); for (let i = 0; i < 9; i++) { const p = E.planTurn(G.s, "gentle", { timeMs: 80, rand: E.rng(i + 3) }); if (!p) break; E.applyPlan(G.s, p); if (G.s.over) break; }
    W.rebuildTiles(G.s); W.syncMeeples(G.s); shown = G.s.scores.slice(); updateBoardBox(); setLayoutClass(); resetCamera();
    if (orbit) { orbit.autoRotate = true; orbit.autoRotateSpeed = 0.45; }
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }
  // autosave of a local game, resumed from the title screen
  function saveGame() { if (G.online || phase !== "playing" || !G.s || G.s.over) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 2, cfg: { n: G.n, humans: G.humans, level: G.level, minutes: G.minutes }, state: G.s, tally, log: log.slice(-30), track })); } catch (e) {} }
  function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }
  function hasSave() { try { const sv = JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); return sv && sv.v === 2 && sv.state && !sv.state.over ? sv : null; } catch (e) { return null; } }
  function resumeGame() {
    const sv = hasSave(); if (!sv) return false; phase = "playing"; G.n = sv.cfg.n; G.humans = sv.cfg.humans; G.level = sv.cfg.level; G.minutes = 0; buildNames();
    G.serial++; aiToken++; engine.cancel(); thinking = false; busy = false; roundOver = false; reviewMode = false; autopilot = false; assisted = true; turnSnap = null; hintPlan = null; evStage = null; pendingReturn = [];
    G.s = sv.state; resetTrackers(); tally = sv.tally || tally; if (!G.s.tally) G.s.tally = tally.map((t) => Object.assign({}, t)); log = sv.log || []; track = sv.track || track; testDriven = false; clock.configure(0);
    W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); shown = G.s.scores.slice(); updateBoardBox(); ui.show(); setLayoutClass(); orbit.autoRotate = false; resetCamera(); refreshUI();
    try { music.setMode("play"); music.start(); } catch (e) {} setTimeout(() => runTurn(G.serial), 400); return true;
  }

  // ── input ───────────────────────────────────────────────────────────────────
  function handleClick(cx, cy) {
    if (phase !== "playing" || (ui && ui.hasModal())) return; S.unlock();
    const s = G.s; if (!s || s.over) return;
    if (evStage === "retint") { const objs = Object.values(W.tiles).map((o) => o.g); const hits = kernel.raycast(cx, cy, objs); for (const h of hits) { let o = h.object; while (o && !(o.userData && o.userData.key)) o = o.parent; if (o) { retintTile(o.userData.key); return; } } return; }
    if (!humanActs()) return;
    if (s.phase === "place") {
      const objs = W.padObjs().slice(); const gh = W.getGhost(); if (gh) objs.push(gh.g);
      const hits = kernel.raycast(cx, cy, objs);
      for (const h of hits) { let o = h.object; while (o) { if (o.userData && o.userData.pad) { const pd = o.userData.pad; if (sel && sel.x === pd.x && sel.y === pd.y) { if (selLegal()) confirmPlace(); else { const w = whyIllegal(sel.x, sel.y, sel.rot); ui.toast(w ? w.text + (w.sub ? " — " + w.sub : "") + " Rotate the tile." : "Rotate the tile to fit.", 2000); S.error(); } return; } selectPad(pd.x, pd.y); return; } if (o.userData && o.userData.ghost) { if (selLegal()) confirmPlace(); else { const w = whyIllegal(sel.x, sel.y, sel.rot); ui.toast(w ? w.text + (w.sub ? " — " + w.sub : "") + " Rotate the tile." : "Rotate the tile to fit.", 2000); S.error(); } return; } o = o.parent; } }
      // empty ground: say why nothing happened
      const gp = W.groundPoint(cx, cy, 0);
      if (gp) { const gx = Math.round(gp.x / T), gy = Math.round(gp.z / T);
        if (s.board[gx + "," + gy]) { /* a laid tile: nothing to say */ }
        else if (E.frontier(s.board).some((c) => c[0] === gx && c[1] === gy)) { ui.toast("Your tile does not fit there in any direction — try a glowing spot.", 2200); S.error(); }
        else { ui.toast("Tiles must touch the realm — try a glowing spot.", 2000); S.error(); } }
      return;
    }
    if (s.phase === "deploy") {
      const hits = kernel.raycast(cx, cy, W.markerHits());
      for (const h of hits) if (h.object.userData.marker != null) { pickSeg(h.object.userData.marker); return; }
    }
  }
  let _down = null;
  const DRAG_PX = 8, lift = (ev) => (ev.pointerType === "touch" ? Math.round(Math.min(96, Math.max(48, pickMode().h * 0.1))) : 0);
  function screenOfObj(g) { const p = W.project(g.position.x, g.position.y, g.position.z), r = canvas.getBoundingClientRect(), par = kernel.parent.getBoundingClientRect(); return { x: p.x + par.left - r.left, y: p.y + par.top - r.top, px: p.x, py: p.y }; }
  function hitHand(ev) {
    const o = Table.handObj(); if (!o || Table.isHeld()) return false;
    if (kernel.raycast(ev.clientX, ev.clientY, [o.g]).length) return true;
    const wp = o.g.getWorldPosition(new THREE.Vector3()), p = W.project(wp.x, wp.y, wp.z), par = kernel.parent.getBoundingClientRect();
    return Math.hypot(ev.clientX - (p.x + par.left), ev.clientY - (p.y + par.top)) < Math.max(36, Table.stackPx() * 0.62);
  }
  function startTileDrag(ev) { if (!Table.handObj() || Table.handState() === "flip" || !hitHand(ev)) return false; drag = { type: "tile", pid: ev.pointerId, sx: ev.clientX, sy: ev.clientY, moved: false, o: null, target: null, why: null, tint: undefined, padKey: "" }; return true; }
  function startPieceDrag(ev) {
    const objs = Table.supplyPickables(); if (!objs.length) return false; const hits = kernel.raycast(ev.clientX, ev.clientY, objs); if (!hits.length) return false;
    let o = hits[0].object; while (o && !(o.userData && o.userData.pick)) o = o.parent; if (!o) return false;
    drag = { type: "piece", pid: ev.pointerId, sx: ev.clientX, sy: ev.clientY, moved: false, kind: o.userData.pick.kind, held: null, seg: null }; return true;
  }
  function beginLift() {
    drag.moved = true; orbit.enabled = false; clock.start && 0;
    if (drag.type === "tile") { const pose = Table.liftHand(); drag.o = Table.handObj(); const g = drag.o.g; S.select(); W.runFx(0.16, (t) => { g.scale.setScalar(pose.scale + (1 - pose.scale) * W.ease.out(t)); }, () => g.scale.setScalar(1)); W.setPads(valid.length ? uniquePads() : [], null, null, (c) => rotsAt(c.x, c.y).includes(prefRot)); }
    else { const s = G.s, seat = s.turn, tier = drag.kind === "guardian" ? s.gtier[seat][E.supply(s, seat, "guardian")[0].gi] : 0; drag.held = Table.liftPiece(drag.kind, seat, tier); if (!drag.held) { drag = null; orbit.enabled = true; return; } pieceKind = drag.kind; S.select(); }
  }
  function noteAt(g, o) { const p = screenOfObj(g); ui.setNote(o ? { text: o.text, sub: o.sub, tone: o.tone, x: Math.max(110, Math.min(canvas.clientWidth - 110, p.x)), y: Math.max(60, p.y - 46) } : null); }
  function updateTileDrag(ev) {
    const o = drag.o; if (!o || !G.s) return; drag.last = { clientX: ev.clientX, clientY: ev.clientY, pointerType: ev.pointerType }; const s = G.s, gp = W.groundPoint(ev.clientX, ev.clientY - lift(ev), 1.2); if (!gp) return;
    let best = null, bd = 1e9; for (const c of E.frontier(s.board)) { const d = Math.hypot(c[0] * T - gp.x, c[1] * T - gp.z); if (d < bd) { bd = d; best = c; } }
    const near = best && bd < T * 0.74; let msg = null, tone = "info", legal = false;
    if (near) {
      legal = E.fits(s.board, s.cur, best[0], best[1], prefRot); drag.target = { x: best[0], y: best[1], legal };
      if (legal) { msg = { text: "Release to place", tone: "ok" }; const pv = prefs.preview ? E.previewPlacement(s, best[0], best[1], prefRot) : null; if (pv && pv.completes.length) msg.sub = pv.completes.map((c) => "closes a " + c.type + (c.mine ? " (+" + c.pts + ")" : "")).join(", "); }
      else { const w = whyIllegal(best[0], best[1], prefRot); const any = [0, 1, 2, 3].some((r) => E.fits(s.board, s.cur, best[0], best[1], r)); msg = { text: w ? w.text : "Does not fit", sub: (w && w.sub ? w.sub + " " : "") + (any ? "Rotate the tile (R or scroll)." : "No way of turning it fits here."), tone: "bad" }; }
    } else { drag.target = null; const cx = Math.round(gp.x / T), cy = Math.round(gp.z / T); msg = s.board[cx + "," + cy] && Math.hypot(cx * T - gp.x, cy * T - gp.z) < T * 0.6 ? { text: "That spot is already taken", tone: "bad" } : { text: "Drop it on a glowing spot", sub: "Tiles go next to the realm.", tone: "info" }; }
    drag.why = msg && msg.tone === "bad" ? msg : (!near ? msg : null); drag.msg = msg;
    const tx = near ? best[0] * T : gp.x, ty = near ? 0.6 : 1.4, tz = near ? best[1] * T : gp.z; o.g.position.x += (tx - o.g.position.x) * 0.55; o.g.position.y += (ty - o.g.position.y) * 0.5; o.g.position.z += (tz - o.g.position.z) * 0.55;
    const tint = near ? (legal ? 0x1f8a40 : 0xc02818) : null; if (tint !== drag.tint) { drag.tint = tint; W.tintTile(o, tint); }
    const pk = near ? best[0] + "," + best[1] : ""; if (pk !== drag.padKey) { drag.padKey = pk; W.setPads(uniquePads(), near ? { x: best[0], y: best[1] } : null, null, (c) => rotsAt(c.x, c.y).includes(prefRot)); }
    noteAt(o.g, msg);
  }
  function updatePieceDrag(ev) {
    const h = drag.held; if (!h || !G.s) return; const s = G.s, gp = W.groundPoint(ev.clientX, ev.clientY - lift(ev), 0.9); if (!gp) return;
    const opts = E.deployOptions(s); let best = null, bd = 1e9;
    for (const mk of W.markerObjs()) { const o = opts.find((x) => x.seg === mk.userData.seg); if (!o || !(drag.kind === "follower" ? o.canFollower : o.canGuardian)) continue; const d = Math.hypot(mk.position.x - gp.x, mk.position.z - gp.z); if (d < bd) { bd = d; best = mk; } }
    const near = best && bd < 1.6;
    if (near) { const sg = best.userData.seg; h.obj.position.x += (best.position.x - h.obj.position.x) * 0.6; h.obj.position.z += (best.position.z - h.obj.position.z) * 0.6; h.obj.position.y += (0.5 - h.obj.position.y) * 0.5; if (drag.seg !== sg) { drag.seg = sg; previewSeg(sg, false); refreshUI(); } noteAt(h.obj, { text: "Release to place here", sub: featureSub().replace(/<[^>]+>/g, ""), tone: "ok" }); }
    else { h.obj.position.x += (gp.x - h.obj.position.x) * 0.6; h.obj.position.z += (gp.z - h.obj.position.z) * 0.6; h.obj.position.y += (1.2 - h.obj.position.y) * 0.5; if (drag.seg != null) { drag.seg = null; selSeg = null; selInfo = null; W.showMarkers(s.board[s.last], opts, null); W.clearHighlights(); refreshUI(); } noteAt(h.obj, { text: "Drop it on a lit spot", sub: "Only on the tile you just laid.", tone: "info" }); }
  }
  async function endDrag(ev, cancelled) {
    const d = drag; if (!d) return; drag = null; orbit.enabled = true; ui.setNote(null);
    if (!d.moved) { if (!cancelled) { if (d.type === "tile") rotate(1); else if (d.type === "piece") { setPiece(d.kind); } } return; }
    if (d.type === "tile") {
      const o = d.o; W.tintTile(o, null); const t = d.target;
      if (!cancelled && t && t.legal && humanActs() && G.s.phase === "place") {
        const pose = { x: o.g.position.x, y: o.g.position.y, z: o.g.position.z, scale: o.g.scale.x, rotY: o.rg.rotation.y }; clock.stop();
        const ok = await actPlace(t.x, t.y, prefRot, true, pose); if (ok) setTimeout(() => runTurn(G.serial), 80 / speed); else { recomputePads(); }
      } else {
        S.error(); const w = d.why; Table.returnHand(); recomputePads(); drawPads();
        ui.toast(cancelled ? "Tile returned to your hand" : (w ? w.text + (w.sub ? " — " + w.sub : "") + " Back to your hand." : "Back to your hand — drop it on a glowing spot."), 2600);
      }
    } else {
      const h = d.held; if (!h) return; const seg = d.seg;
      if (!cancelled && seg != null && humanActs() && G.s.phase === "deploy") { const p = { x: h.obj.position.x, y: h.obj.position.y, z: h.obj.position.z, scale: 1 }; pendingDrop = p; Table.discardHeld(h, true); actDeploy({ seg, piece: d.kind }); }
      else { S.error(); Table.putBackPiece(h); selSeg = null; selInfo = null; if (G.s && G.s.phase === "deploy") { const s = G.s; W.clearHighlights(); W.showMarkers(s.board[s.last], E.deployOptions(s), null); } refreshUI(); ui.toast(cancelled ? "Piece returned to your supply" : "Back to your supply — drop it on a lit spot.", 2400); }
    }
  }
  window.addEventListener("pointerdown", (ev) => {
    if (ev.target !== canvas) return; if (ui) ui.closePop();
    if (!(ev.button === 0 || ev.pointerType === "touch" || ev.pointerType === "pen")) { _down = null; return; }
    if (drag && drag.pid !== ev.pointerId) { if (drag.type === "tile" && drag.moved) { rotate(1); S.rotate(); } ev.stopImmediatePropagation(); return; }
    if (phase === "playing" && G.s && !(ui && ui.hasModal()) && humanActs()) {
      const got = G.s.phase === "place" ? startTileDrag(ev) : G.s.phase === "deploy" ? startPieceDrag(ev) : false;
      if (got) { ev.stopImmediatePropagation(); ev.preventDefault(); _down = null; try { canvas.setPointerCapture(ev.pointerId); } catch (e) {} return; }
    }
    _down = { x: ev.clientX, y: ev.clientY, id: ev.pointerId };
  }, true);
  window.addEventListener("pointermove", (ev) => {
    if (!drag || drag.pid !== ev.pointerId) return;
    if (!drag.moved) { if (Math.hypot(ev.clientX - drag.sx, ev.clientY - drag.sy) < DRAG_PX) return; beginLift(); if (!drag) return; }
    ev.preventDefault(); if (drag.type === "tile") updateTileDrag(ev); else updatePieceDrag(ev);
  }, { passive: false });
  window.addEventListener("pointerup", (ev) => {
    if (drag && drag.pid === ev.pointerId) { endDrag(ev, false); return; }
    if (!_down || _down.id !== ev.pointerId) return; const moved = Math.hypot(ev.clientX - _down.x, ev.clientY - _down.y); _down = null; if (ev.target === canvas && moved < 9) handleClick(ev.clientX, ev.clientY);
  });
  window.addEventListener("pointercancel", (ev) => { if (drag && drag.pid === ev.pointerId) endDrag(ev, true); _down = null; });
  window.addEventListener("wheel", (e) => { if (drag && drag.type === "tile" && drag.moved) { e.preventDefault(); e.stopImmediatePropagation(); const now = performance.now(); if (now - (drag.wt || 0) > 140) { drag.wt = now; rotate(e.deltaY > 0 ? 1 : -1); } } }, { passive: false, capture: true });
  window.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (drag) { e.stopImmediatePropagation(); e.preventDefault(); endDrag(null, true); return; }
    if (ach.isOpen && ach.isOpen()) { e.stopImmediatePropagation(); e.preventDefault(); ach.closePanel(); }
  }, true);

  async function showHint() {
    if (G.online) return;
    if (!humanActs() || G.s.phase !== "place") return; assisted = true; ui.toast("Looking for a good turn…", 2500);
    const token = aiToken, serial = G.serial, res = await engine.plan({ state: G.s, level: "fierce", timeMs: 900 });
    if (!res || !res.plan || serial !== G.serial || token !== aiToken || !humanActs() || G.s.phase !== "place") return;
    const p = res.plan; hintPlan = { x: p.x, y: p.y, rot: p.rot }; prefRot = p.rot; S.hint(); selectPad(p.x, p.y, true);
    if (sel && sel.rot !== p.rot) { sel.rot = p.rot; W.rotateGhost(p.rot, false); updatePreview(); }
    let more = ""; if (p.dep && p.dep.seg != null) { const t = E.clone(G.s); E.place(t, p.x, p.y, p.rot); const o = E.deployOptions(t).find((q) => q.seg === p.dep.seg); more = " Then a " + p.dep.piece + " on the " + (o ? o.type : "feature") + "."; } else if (p.dep && p.dep.retrieve) more = " Then call a Sentinel home."; else more = " Then keep your pieces.";
    ui.toast("Try the glowing spot." + more, 4200); drawPads(); refreshUI();
  }
  function undo() {
    if (G.online) { if (sel && G.s.phase === 'place') { sel = null; selSeg = null; W.hideGhost(); lastPreview = null; drawPads(); refreshUI(); } return; }
    if (phase !== "playing" || busy || roundOver || !humanActs()) return; const s = G.s;
    if (s.phase === "place" && sel) { sel = null; selSeg = null; W.hideGhost(); lastPreview = null; drawPads(); refreshUI(); return; }
    if (!turnSnap || (s.phase !== "deploy" && s.phase !== "event")) { ui.toast("Nothing to undo", 1000); return; }
    aiToken++; engine.cancel(); thinking = false; assisted = true; G.serial++; clock.stop(); const keepSerial = G.serial;
    G.s = E.clone(turnSnap); turnSnap = null; evStage = null; retintAff = null; W.clearMarkers(); W.hidePreviewPiece(); W.clearHighlights(); ui.closeModal();
    W.rebuildTiles(G.s); W.syncMeeples(G.s); updateBoardBox(); shown = G.s.scores.slice(); log = log.slice(0, Math.max(0, log.length - 1)); S.recall(); frame(false);
    refreshUI(); setTimeout(() => runTurn(keepSerial), 200);
  }
  async function resign() {
    if (phase !== "playing" || roundOver) return;
    if (G.online) { if (await ui.confirm({ title: "Leave the match?", text: "A computer takes over your seat.", ok: "Leave", cancel: "Stay" })) goMenu(); return; }
    if (!(await ui.confirm({ title: "Resign?", text: G.humans === 1 ? "You give up the realm and the computers claim the crown." : "The realm ends now and the other players keep their scores.", ok: "Resign", cancel: "Keep playing" }))) return;
    aiToken++; engine.cancel(); thinking = false; busy = false; const s = G.s, who = G.humans === 1 ? 0 : s.turn; G.serial++;
    if (s.phase === "event") E.resolveEvent(s, null); if (s.phase === "deploy") { E.deploy(s, null); } if (!s.over) E.finishGame(s);
    const keep = s.result.scores.map((x, i) => i).filter((i) => i !== who); const top = Math.max.apply(null, keep.map((i) => s.scores[i])); s.result.winners = keep.filter((i) => s.scores[i] === top);
    assisted = true; resigned = who; W.syncMeeples(s); roundOver = false; await finishUI();
  }
  let resigned = -1;
  function onUIAction(act) {
    switch (act) {
      case "reset": resetCamera(); break;
      case "top": toggleTopView(); break;
      case "undo": undo(); break;
      case "hint": showHint(); break;
      case "scores": if (G.s) showResults(false); break;
      case "achievements": ach.openPanel(); break;
      case "resign": resign(); break;
      case "new": (async () => { if (phase !== "playing" || !G.s || G.s.turnNo < 2 || roundOver || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu(); })(); break;
    }
  }
  function onTray(id) {
    switch (id) {
      case "rotL": rotate(-1); break; case "rotR": rotate(1); break;
      case "place": confirmPlace(); break; case "confirm": confirmDeploy(); break;
      case "skip": if (humanActs() && G.s.phase === "deploy") actDeploy(null); break;
      case "pf": setPiece("follower"); break; case "pg": setPiece("guardian"); break;
      case "retrieve": retrieveFlow(); break;
      case "evskip": if (evStage === "retint") { evStage = "busy"; retintAff = null; actEvent(null).then(() => runTurn(G.serial)); } break;
      case "results": showResults(true); break; case "newgame": goMenu(); break;
    }
  }
  async function retrieveFlow() {
    const s = G.s, ids = E.retrievable(s, s.turn); if (!ids.length) return;
    const id = await ui.choose({ title: "Call a Sentinel home", text: "Score its unfinished feature as it stands, and take the Guardian back to your supply.", cancel: "Cancel", choices: ids.map((i) => { const m = E.mById(s, i), fi = E.featureInfo(s, m.node.x, m.node.y, m.node.seg); return { id: i, label: fi.type + " · " + fi.keys.length + " tiles · " + (fi.value) + " pts" }; }) });
    if (id) actDeploy({ retrieve: id });
  }
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (phase !== "playing" && phase !== "ended")) return; if (shell && shell.phase === "paused") return; if (ui && ui.hasModal()) return;
    const k = (e.key || "").toLowerCase();
    if (k === "r") { if (G.s && G.s.phase === "place" && humanActs()) rotate(e.shiftKey ? -1 : 1); else resetCamera(); } else if (k === "f" || k === "home") resetCamera(); else if (k === "t") toggleTopView(); else if (k === "z") undo(); else if (k === "h") showHint(); else if (k === "s") { if (G.s && phase !== "menu") showResults(false); }
    else if (k === "q") rotate(-1); else if (k === "e") rotate(1); else if (k === "enter") { if (G.s && G.s.phase === "place") confirmPlace(); else if (G.s && G.s.phase === "deploy") confirmDeploy(); }
    else if (k === "1") setPiece("follower"); else if (k === "2") setPiece("guardian"); else if (k === "escape") { if (sel) undo(); }
  });

  // ── layout + resize ─────────────────────────────────────────────────────────
  function setLayoutClass() { const m = pickMode(), mode = m.portrait ? "strip" : (m.wide ? "wide" : "mid"); if (!ui) return; ui.root.classList.toggle("strip", mode === "strip"); ui.root.classList.toggle("mid", mode === "mid"); return mode; }
  function onResize() { setLayoutClass(); _vo = ""; if (G.s && phase !== "menu" && !userCam) frame(true); else if (G.s) { viewMargins = margins(pickMode()); applyViewOffset(); } }
  window.addEventListener("resize", () => { onResize(); setTimeout(onResize, 160); setTimeout(onResize, 480); });

  // ── UI build ────────────────────────────────────────────────────────────────
  ui = createElysiumUI({ parent: kernel.parent, themes: THEMES, themeOrder: THEME_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { action: onUIAction, tray: onTray, offer: (i) => { if (humanActs() && G.s.phase === "draft") { actPick(i).then(() => runTurn(G.serial)); } },
      theme: (id) => applyThemeKey(id, true), pref: (k) => { savePrefs(); if (k === "glyphs") W.setGlyphs(prefs.glyphs); if (G.s) { drawPads(); updatePreview(); refreshUI(); } } } });
  ui.setAccent(THEMES[prefs.theme].ring);
  function applyThemeKey(key, persist) {
    if (!THEMES[key]) return; W.applyTheme(key); Table.applyTheme(THEMES[key]); if (G.s) { W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); if (G.s.phase === "place" && sel) W.showGhost(G.s.cur, E.TILES[G.s.cur].aff, sel.x, sel.y, sel.rot, false); }
    ui.setAccent(THEMES[key].ring); ui.selectTheme(key); prefs.theme = key; if (persist) savePrefs(); try { refreshUI(); } catch (e) {}
  }
  ui.selectTheme(prefs.theme);
  // opening scene: a small realm behind the title screen
  buildNames(); G.s = E.newGame({ n: 2, seed: 20260101 }); for (let i = 0; i < 9; i++) { const p = E.planTurn(G.s, "gentle", { timeMs: 80, rand: E.rng(i + 3) }); if (!p) break; E.applyPlan(G.s, p); if (G.s.over) break; }
  resetTrackers(); W.rebuildTiles(G.s); W.syncMeeples(G.s); updateBoardBox(); setLayoutClass(); resetCamera(); orbit.autoRotate = true; orbit.autoRotateSpeed = 0.45;

  // ── shell wiring (title / pause / how-to) ───────────────────────────────────
  function startFromMenu(diffLabel) {
    const lv = String(diffLabel || "").toLowerCase(); if (LEVELS_UI.includes(lv)) { prefs.level = lv; savePrefs(); }
    G.seed = null; achTest = false; testDriven = false; beginGame();
  }
  let onlineCtl = null, menuCtl = null;
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent, title: content.title || "Elysium Realms", tagline: content.tagline || "", music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => E.LEVELS[l].label), defaultDifficulty: E.LEVELS[prefs.level].label, howTo: HOW_TO,
      onPlay: (d) => startFromMenu(d),
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} clockPausedByMenu = true; clock.pause(); },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
    });
    const ORIG_COLORS = SEAT_COLORS.slice();
    const setCb = (on) => { const src = on ? CB_COLORS : ORIG_COLORS; src.forEach((c, i) => { SEAT_COLORS[i] = c; SEAT_HEX[i] = parseInt(c.slice(1), 16); }); try { if (G.s) { W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); refreshUI(); } } catch (e) {} };
    const setCalm = (on) => { const r = document.querySelector(".cg-root"); if (r) r.classList.toggle("cg-calm", !!on); if (on && orbit) orbit.autoRotate = false; else if (!on && orbit && phase === "menu") orbit.autoRotate = true; savePrefs(); };
    if (prefs.cb) setCb(true); if (prefs.calm) setCalm(true);
    menuCtl = createMenu({ shell, prefs, savePrefs, E, Themes, THEMES, THEME_ORDER, ach, HOW_WANDERERS: WANDERER_TEXT,
      hooks: { hasSave: () => !!hasSave(), resume: () => resumeGame(), hasOnline: () => !!onlineCtl, online: () => { if (onlineCtl) onlineCtl.open(); }, applyTheme: (id) => applyThemeKey(id, true), setCb, setCalm,
        start: () => startFromMenu(E.LEVELS[prefs.level].label), restart: () => { G.rematching = true; G.seed = null; beginGame({ n: G.n, humans: G.humans, level: G.level, minutes: G.minutes }); }, goMenu: () => goMenu() } });
    // living title scene: the computers keep building a small realm behind the menu
    let demoSeed = 1;
    const demoTick = () => {
      if (phase !== "menu" || prefs.calm || document.hidden || G.online || !G.s || (shell.ov && shell.ov.style.display === "none")) return;
      try {
        if (G.s.over || G.s.order.length > 30) { G.s = E.newGame({ n: 2, seed: 20260101 + (++demoSeed) }); W.clearMeeples(); W.rebuildTiles(G.s); updateBoardBox(); resetCamera(); return; }
        const before = new Set(G.s.order), p = E.planTurn(G.s, "gentle", { timeMs: 60, rand: E.rng((Date.now() & 255) + 1) }); if (!p) return; E.applyPlan(G.s, p);
        const nk = G.s.order.filter((k) => !before.has(k));
        if (nk.length === 1) W.addTile(G.s.board[nk[0]], true); else W.rebuildTiles(G.s);
        W.clearMeeples(); W.syncMeeples(G.s); updateBoardBox();
      } catch (e) {}
    };
    setInterval(demoTick, 2600); window.__ElyDemoTick = demoTick;
    shell.start(); if (shell.phase === "menu") shell.menu();
  } else { beginGame(); }

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  // the composer's last pass is a full-screen quad, so renderer.info after a frame says "1 call"; probe the scene itself into a tiny target
  let _probe = null;
  function sceneStats() {
    try { const r = kernel.renderer; if (!_probe) _probe = new THREE.WebGLRenderTarget(32, 32); const prev = r.getRenderTarget(); r.setRenderTarget(_probe); r.info.reset(); r.render(kernel.scene, kernel.camera); const o = { calls: r.info.render.calls, tris: r.info.render.triangles }; r.setRenderTarget(prev); return o; } catch (e) { return { calls: -1, tris: -1 }; }
  }
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => { if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) { fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999; const r = kernel.renderer, info = r && r.info, _ss = sceneStats();
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") + "\nturn " + (G.s ? G.s.turn : "-") + " phase " + phase + "/" + (G.s ? G.s.phase : "-") + "\ntiles " + (G.s ? G.s.order.length : 0) + " bag " + (G.s ? G.s.bag.length : 0) + "\nengine " + (engine.usingWorker ? "worker" : "idle/fallback"); } });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__ELYSIUM_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks (verification only: they never award achievements unless a test enables it) ──
  const idle = async (maxMs) => { const t0 = performance.now(); while ((busy || thinking || (phase === "playing" && G.s && !G.s.over && (!humanActs() || false) && G.s.turn !== 0 && !isHuman(G.s.turn))) && performance.now() - t0 < (maxMs || 30000)) await sleep(30); return !(busy || thinking); };
  const screenOf = (wx, wy, wz) => { const p = W.project(wx, wy, wz), r = kernel.parent.getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; };
  async function autoHumanTurn(level) {
    const s = G.s; if (!humanActs()) return false; testDriven = true; clock.stop(); const plan = E.planTurn(s, level || "balanced", { timeMs: 300 }) || E.randomPlan(s);
    if (s.phase === "draft") await actPick(plan.pick == null ? 0 : plan.pick);
    await actPlace(plan.x, plan.y, plan.rot); if (s.phase === "event") await actEvent(plan.ev || null);
    if (s.phase === "deploy") { const dep = plan.dep && (plan.dep.retrieve || plan.dep.seg != null) ? plan.dep : null; if (!(await actDeploy(dep))) await actDeploy(null); }
    return true;
  }
  const controller = {
    __test: {
      music: () => music.state(),
      start: (o) => { o = o || {}; if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } Object.assign(prefs, { n: o.n || prefs.n, humans: o.humans || 1, level: o.level || prefs.level, minutes: o.minutes != null ? o.minutes : 0, wanderers: o.wanderers !== false, draft: !!o.draft, fieldAffinity: !!o.fieldAffinity });
        G.seed = o.seed != null ? o.seed : null; if (o.speed) { speed = o.speed; W.setSpeed(o.speed); } achTest = false; beginGame({ test: o.test !== false, bag: o.bag, draft: !!o.draft }); testDriven = o.test !== false; return true; },
      speed: (v) => { speed = v; W.setSpeed(v); return speed; },
      state: () => { const s = G.s; return s && { phase, stage: s.phase, turn: s.turn, busy, thinking, n: G.n, humans: G.humans, level: G.level, scores: s.scores.slice(), shown: shown.slice(), bag: s.bag.length, tiles: s.order.length, cur: s.cur, over: s.over, result: s.result, turnNo: s.turnNo, sel, selSeg, evStage, reviewMode, valid: valid.length, hash: E.boardHash(s), seed: s.seed, gtier: s.gtier, supply: s.meeples.filter((m) => !m.node).length, portrait: pickMode().portrait, canvas: [kernel.renderer.domElement.clientWidth, kernel.renderer.domElement.clientHeight], roundOver, resigned }; },
      full: () => G.s && E.clone(G.s),
      legal: () => (G.s && G.s.phase === "place" ? E.legalPlacements(G.s) : []),
      idle,
      // real-input helpers (screen coordinates for Playwright mouse clicks)
      padXY: (x, y) => { const q = screenOf(x * T, 0.05, y * T); return q; },
      pads: () => uniquePads().map((p) => Object.assign({}, p, screenOf(p.x * T, 0.05, p.y * T), { gx: p.x, gy: p.y, rots: rotsAt(p.x, p.y) })),
      markers: () => W.markerObjs().map((m) => Object.assign({ seg: m.userData.seg, type: m.userData.type }, screenOf(m.position.x, 0.55, m.position.z))),
      pick: (i) => { if (!humanActs() || G.s.phase !== "draft") return false; actPick(i).then(() => runTurn(G.serial)); return true; },
      place: async (x, y, rot) => { testDriven = true; if (!humanActs()) return false; clock.stop(); const ok = await actPlace(x, y, rot); if (ok) runTurn(G.serial); return ok; },
      deploy: async (d) => { testDriven = true; if (!humanActs()) return false; return actDeploy(d || null); },
      event: async (c) => { testDriven = true; if (!humanActs() || G.s.phase !== "event") return false; evStage = "busy"; const ok = await actEvent(c || null); runTurn(G.serial); return ok; },
      autoTurn: autoHumanTurn,
      autoHuman: async (maxMs, level) => { testDriven = true; const t0 = performance.now(); while (phase === "playing" && !roundOver && performance.now() - t0 < (maxMs || 120000)) { await idle(8000); if (phase !== "playing" || roundOver || G.s.over) break; if (!humanActs()) { await sleep(40); continue; } const s = G.s; if (s.phase === "event" && ui.hasModal()) ui.closeModal(); await autoHumanTurn(level); await sleep(60); } return { over: !!G.s.over, result: G.s.result, scores: G.s.scores.slice() }; },
      undo, hint: showHint, resign: () => resign(), rotate, results: () => showResults(true),
      theme: (k) => applyThemeKey(k, false), setLayout: () => { onResize(); },
      uiRects: () => { const out = {}; ui.root.querySelectorAll(".cg-status,.cg-side,.cg-tools,.cg-tray,.cg-grp,.cg-toast").forEach((e) => { const r = e.getBoundingClientRect(); if (r.width && !e.classList.contains("cg-hidden")) (out[e.className.split(" ")[0] + (out[e.className.split(" ")[0]] ? "2" : "")] = { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }); }); return out; },
      perf: () => { const i = kernel.renderer.info, ss = sceneStats(); return { calls: ss.calls, tris: ss.tris, tiles: G.s ? G.s.order.length : 0, geoms: i.memory.geometries, textures: i.memory.textures }; },
      camera: () => ({ pos: kernel.camera.position.toArray(), target: orbit.target.toArray(), userCam, margins: viewMargins }),
      tileScreen: (x, y) => screenOf(x * T, 0, y * T),
      handXY: () => { const o = Table.handObj(); if (!o) return null; const wp = o.g.getWorldPosition(new THREE.Vector3()); return Object.assign(screenOf(wp.x, wp.y + 0.15, wp.z), { state: Table.handState(), held: Table.isHeld() }); },
      pieceXY: (kind) => { const it = Table.supplyItems().find((i) => i.have && i.kind === kind); if (!it) return null; const wp = it.g.getWorldPosition(new THREE.Vector3()); return screenOf(wp.x, wp.y + 0.45, wp.z); },
      supplyXY: (kind) => { const it = Table.supplyItems().find((i) => i.have && i.kind === (kind || "follower")); if (!it) return null; const wp = it.g.getWorldPosition(new THREE.Vector3()); return screenOf(wp.x, wp.y + 0.3, wp.z); },
      table: () => ({ hand: Table.handState(), held: Table.isHeld(), stack: Table.stackPx(), supply: Table.supplyItems().filter((i) => i.have).length, prefRot, selLegal: selLegal(), drag: drag ? { type: drag.type, moved: drag.moved, target: drag.target } : null, handKey }),
      stackXY: () => { const w = Table.stackWorld(); return screenOf(w.x, w.y, w.z); },
      session: () => Object.assign({}, session), tally: () => (G.s.tally || tally).map((t) => Object.assign({}, t)), log: () => log.slice(-12),
      engineMode: () => (engine.usingWorker ? "worker" : "other"),
      ach: {
        list: () => ach.list().map((a) => ({ slug: a.slug, tier: a.tier, earned: a.earned })), has: (slug) => ach.has(slug), count: () => ach.count, signedIn: () => ach.signedIn,
        enable: (b) => { achTest = !!b; return achTest; },
        unlock: (slug) => { if (!achTest) return false; return ach.unlock(slug); },
        trace: () => achTrace.slice(), openPanel: () => ach.openPanel(),
      },
    },
  };
  // online (ffg_seatplay) is wired by elysium_online.js when available
  try { const om = await import("./elysium_online.js" + _V).catch(() => null); if (om && om.createOnline) { onlineCtl = om.createOnline({ kernel, E, G, ui, shell: () => shell, hooks: { aiTurn, isThinking: () => thinking, serial: () => G.serial, beginGame, newGameState, goMenu, refreshUI, runTurn, actPlace, actDeploy, actEvent, actPick, humanActs, setOnline: (o) => { G.online = o; }, getState: () => G.s, setState: (s) => { G.s = s; }, rebuild: () => { W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); updateBoardBox(); shown = G.s.scores.slice(); }, buildNames, finishUI, setPhase: (p) => { phase = p; }, prefs, seatName, playEvents, resetCamera, frame, banner, awardOff: () => {}, music, clock, setBusy: (b) => { busy = b; }, isBusy: () => busy, wiping: () => { W.clearMeeples(); }, ach }, controller: null }); if (onlineCtl && shell && shell.phase === "menu") { shell.menu(); try { const jc = new URLSearchParams(location.search).get("join"); if (jc && /^[A-Za-z0-9]{4}$/.test(jc)) { shell.hide(); shell.phase = "playing"; onlineCtl.openJoin(jc); } } catch (e) {} } } } catch (e) { console.warn("[elysium] online unavailable", e); }
  // the page's loading screen has done its job
  try { const L = document.getElementById("ely-loading"); if (L) { L.style.opacity = "0"; setTimeout(() => L.remove(), 650); } } catch (e) {}
  return controller;
});
