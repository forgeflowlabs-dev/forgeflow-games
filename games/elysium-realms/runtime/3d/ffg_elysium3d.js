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
const { createElysiumSfx } = await import("./elysium_sfx.js" + _V);
const { createElysiumClock } = await import("./elysium_clock.js" + _V);
const { createEngineClient } = await import("./elysium_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./elysium_achievements.js" + _V);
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
  let userCam = false, topView = false, polarGoal = null, camGoal = null, viewMargins = { l: 0, r: 0, t: 0, b: 0 }, _vo = "", board = { cx: 0, cz: 0, r: 8, minx: 0, maxx: 0, miny: 0, maxy: 0 };
  function updateBoardBox() {
    const s = G.s; if (!s) return; let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
    for (const k of s.order) { const p = s.board[k]; a = Math.min(a, p.x); b = Math.max(b, p.x); c = Math.min(c, p.y); d = Math.max(d, p.y); }
    board = { minx: a, maxx: b, miny: c, maxy: d, cx: (a + b) / 2 * T, cz: (c + d) / 2 * T, r: Math.max(b - a, d - c) / 2 * T + T };
    W.setExtent(board.cx, board.cz, board.r);
  }
  function margins(m) {
    if (phase === "menu" || !ui || ui.root.classList.contains("cg-hidden")) return { l: 0, r: 0, t: 0, b: 0 };
    const rc = (sel) => { const e = ui.root.querySelector(sel); return e && !e.classList.contains("cg-hidden") ? e.getBoundingClientRect() : null; };
    const cvs = kernel.renderer.domElement.getBoundingClientRect(), st = rc(".cg-status"), sd = rc(".cg-side"), tl = rc(".cg-tools"), tr = rc(".cg-tray");
    let l = 0, r = 0, t = 8, b = 8;
    if (m.portrait) { t = Math.max(st ? st.bottom - cvs.top : 0, sd ? sd.bottom - cvs.top : 0) + 8; b = Math.max(tr ? cvs.bottom - tr.top : 0, tl ? cvs.bottom - tl.top : 0) + 8; }
    else { l = sd ? sd.right - cvs.left + 10 : 0; r = tl ? cvs.right - tl.left + 10 : 0; t = (st ? st.bottom - cvs.top : 0) + 6; b = (tr ? cvs.bottom - tr.top : 0) + 8; }
    return { l: Math.min(l, m.w * 0.42), r: Math.min(r, m.w * 0.2), t: Math.min(t, m.h * 0.4), b: Math.min(b, m.h * 0.4) };
  }
  const camAt = (polar, r, yaw) => new THREE.Vector3(Math.sin(yaw) * Math.sin(polar) * r, Math.cos(polar) * r, Math.cos(yaw) * Math.sin(polar) * r);
  function fitRadius(polar, yaw) {
    const m = pickMode(), mg = viewMargins = margins(m), cam = kernel.camera.clone(); cam.clearViewOffset(); cam.aspect = m.w / Math.max(1, m.h); cam.fov = kernel.camera.fov; cam.updateProjectionMatrix();
    const bx = Math.max(0.3, (m.w - mg.l - mg.r) / m.w), by = Math.max(0.3, (m.h - mg.t - mg.b) / m.h);
    const hx = Math.max((m.portrait ? 2.1 : 3.3) * T, (board.maxx - board.minx + 2.4) / 2 * T + 0.4), hz = Math.max(2.9 * T, (board.maxy - board.miny + 2.4) / 2 * T + 0.4), pts = [];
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
    if (!G.s) return; updateBoardBox();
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
  function resetTrackers() { shown = new Array(G.n).fill(0); tally = []; for (let i = 0; i < G.n; i++) tally.push({ road: 0, city: 0, temple: 0, field: 0, bonus: 0, extra: 0 }); log = []; track = { aw: 0, fieldBest: 0 }; }
  function addLog(seat, text) { log.push({ seat, text, color: seat >= 0 ? SEAT_COLORS[seat] : "#ccc" }); if (log.length > 80) log.shift(); }
  function tallyScore(e) {
    const t = tally[e.seat]; if (!t) return; const src = String(e.src || ""), bon = e.bon || 0, base = e.pts - bon;
    const cat = /^road/.test(src) ? "road" : /^city/.test(src) ? "city" : /^temple/.test(src) ? "temple" : /^field/.test(src) ? "field" : null;
    if (cat) { t[cat] += base; t.bonus += bon; } else t.extra += e.pts;
  }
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
    if (s.phase === "place") return { tone: "you", text: nm, sub: sel ? "Rotate if needed, then press Place" : "Tap a glowing spot for your tile" };
    if (s.phase === "event") return { tone: "you", text: E.WANDERERS[s.ev.w], sub: "Wanderer event" };
    if (s.phase === "deploy") return { tone: "you", text: "Place a piece?", sub: selSeg != null ? "Press Confirm (or tap it again)" : "Tap a lit spot, or choose No piece" };
    return { tone: "you", text: nm, sub: "" };
  }
  function refreshUI() {
    if (!ui || !G.s) return; const s = G.s, p = s.turn, over = s.over || roundOver;
    const list = []; for (let i = 0; i < G.n; i++) list.push({ name: seatName(i), initial: String(i + 1), color: SEAT_COLORS[i], you: i === 0 && G.humans === 1 && !G.online, turn: !over && p === i && phase === "playing", sub: supplyHtml(i), score: shown[i], label: "pts" });
    ui.setPlayers(list);
    ui.setMatch("Bag <b>" + s.bag.length + "</b>" + (s.reserved.some((r) => r != null) ? " +" + s.reserved.filter((r) => r != null).length : ""), (G.n + " players") + (G.humans > 1 ? " · " + G.humans + " human" : "") + " · " + E.LEVELS[G.level].label);
    ui.setLog(log); ui.setStatus(stageText());
    ui.setTray(buildTray());
    const mine = phase === "playing" && !over && !busy && !thinking && isHuman(p) && myLocal(p);
    ui.setEnabled({ undo: mine && !G.online && (!!turnSnap && (s.phase === "deploy" || s.phase === "event" || !!sel)), hint: mine && !G.online && s.phase === "place", resign: phase === "playing" && !over, new: true, scores: phase !== "menu" });
  }
  function buildTray() {
    const s = G.s; if (!s || phase === "menu") return null;
    if (reviewMode) return { title: "Realm review", sub: "Final score " + s.scores.join(" · "), buttons: [{ id: "results", label: "Results", primary: true, keep: true }, { id: "newgame", label: "New game", keep: true }] };
    if (s.over) return null;
    const p = s.turn; if (busy || thinking || !isHuman(p) || (G.online && G.online.mySeat !== p)) {
      if (s.phase === "place" && s.cur != null && !isHuman(p)) return { cardKey: "t" + s.cur, card: cardCanvas(s.cur, E.TILES[s.cur].aff, 0), glyph: glyphEl(E.TILES[s.cur].aff), title: seatName(p) + " draws", sub: archLabel(s.cur) + " · " + AFF_NAME[E.TILES[s.cur].aff], buttons: [] };
      return null;
    }
    if (s.phase === "draft") return { title: "Pick a tile", sub: "Three drawn — the others go to the bottom of the bag.", offers: s.offers.map((t) => ({ canvas: cardCanvas(t, E.TILES[t].aff, 0, 96), label: archLabel(t) })), buttons: [] };
    if (s.phase === "place") {
      const aff = E.TILES[s.cur].aff, r = sel ? sel.rot : prefRot, nOpt = valid.length;
      let sub = AFF_NAME[aff] + " tile";
      if (E.TILES[s.cur].wanderer) sub += " · " + (WANDERER_TEXT[E.TILES[s.cur].wanderer] || "");
      if (sel && prefs.preview && lastPreview && lastPreview.key === sel.x + "," + sel.y + "," + sel.rot) sub += lastPreview.text ? " · <b>" + lastPreview.text + "</b>" : "";
      return { cardKey: "t" + s.cur + "r" + r, card: cardCanvas(s.cur, aff, r), glyph: glyphEl(aff), title: archLabel(s.cur), sub, buttons: [{ id: "rotL", icon: "rotL", label: "", aria: "Rotate left (Q)" }, { id: "rotR", icon: "rotR", label: "", aria: "Rotate right (E)" }, { id: "place", icon: "check", label: "Place", primary: true, disabled: !sel, keep: true }] };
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
  function recomputePads() {
    const s = G.s; valid = []; sel = null; selSeg = null; selInfo = null; lastPreview = null; W.hideGhost(); W.clearMarkers(); W.hidePreviewPiece(); W.clearHighlights();
    if (s && s.phase === "place" && s.cur != null && humanActs()) valid = E.legalPlacements(s, s.cur);
    drawPads();
  }
  function drawPads() { const hp = hintPlan && G.s.phase === "place" ? hintPlan : null; W.setPads(prefs.pads && humanActs() && G.s.phase === "place" ? uniquePads() : (humanActs() && G.s.phase === "place" ? [] : []), sel, hp); }
  const humanActs = () => { const s = G.s; return phase === "playing" && s && !s.over && !busy && !thinking && isHuman(s.turn) && (!G.online || G.online.mySeat === s.turn); };
  function selectPad(x, y, quiet) {
    const rots = rotsAt(x, y); if (!rots.length) return false;
    const r = rots.includes(sel ? sel.rot : prefRot) ? (sel ? sel.rot : prefRot) : rots[0];
    const anim = !!sel; sel = { x, y, rot: r }; prefRot = r;
    W.showGhost(G.s.cur, E.TILES[G.s.cur].aff, x, y, r, anim); drawPads(); if (!quiet) S.select();
    updatePreview(); refreshUI(); return true;
  }
  function updatePreview() {
    if (!sel || !prefs.preview) { lastPreview = null; return; }
    const key = sel.x + "," + sel.y + "," + sel.rot, pv = E.previewPlacement(G.s, sel.x, sel.y, sel.rot); if (!pv) { lastPreview = null; return; }
    const parts = [];
    for (const c of pv.completes) parts.push("closes " + (c.type === "temple" ? "a temple" : "a " + c.type) + (c.mine ? " (+" + c.pts + " for you)" : " (empty)"));
    lastPreview = { key, text: parts.join(", ") || "" };
  }
  function rotate(dir) {
    if (!humanActs() || G.s.phase !== "place") return;
    if (sel) { const rots = rotsAt(sel.x, sel.y); if (rots.length <= 1) { ui.toast("Only one way fits here", 1100); S.error(); return; } const i = rots.indexOf(sel.rot); sel.rot = rots[(i + dir + rots.length) % rots.length]; prefRot = sel.rot; W.rotateGhost(sel.rot, true); updatePreview(); }
    else prefRot = (prefRot + dir + 4) % 4;
    S.rotate(); refreshUI();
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
  async function flushReturns() { if (!pendingReturn.length) return; const ids = pendingReturn; pendingReturn = []; S.recall(); await Promise.all(ids.map((id) => W.removeMeeple(id, true))); }
  async function playEvents(evs) {
    const s = G.s;
    for (const e of evs) {
      switch (e.k) {
        case "wanderer": banner(E.WANDERERS[e.w], "#bff3ff", 1100); S.wanderer(); addLog(e.seat, seatName(e.seat) + " laid " + E.WANDERERS[e.w]); await sleep(700); break;
        case "deploy": { const m = E.mById(s, e.id); if (!m || !m.node) { addLog(e.seat, seatName(e.seat) + " placed a piece on the last tile"); break; } if (e.seat === 0 && m.kind === "guardian" && e.type !== "field") award("guardians_watch"); S.piece(m.kind === "guardian"); addLog(e.seat, seatName(e.seat) + " placed a " + (m.kind === "guardian" ? "Guardian" : "follower") + " on a " + e.type); await W.addMeeple(m, s.n, s.gtier[m.seat][m.gi], true, s); break; }
        case "retrieve": addLog(e.seat, seatName(e.seat) + " called a Sentinel home"); S.recall(); await W.removeMeeple(e.id, true); break;
        case "recall": addLog(e.seat, seatName(e.seat) + " recalled a piece"); S.recall(); await W.removeMeeple(e.id, true); break;
        case "reveal": ui.toast("The Stormcaller reveals a " + AFF_NAME[e.aff] + " tile", 1800); break;
        case "reserve": ui.toast(seatName(e.seat) + " keeps a tile for next turn", 1600); break;
        case "retint": W.setAff(e.key, e.aff); { const [x, y] = E.parseK(e.key); W.burst(x * T, y * T, Art.AFF_INFO[e.aff].num, 18); } S.awaken(); addLog(e.seat, seatName(e.seat) + " repainted a tile " + AFF_NAME[e.aff]); await sleep(500); break;
        case "mulligan": ui.toast(archLabel(e.tile) + " can't be placed anywhere — discarded", 1800); S.mulligan(); addLog(-1, "A tile had nowhere to go and was discarded"); await sleep(600); await flushReturns(); break;
        case "done": {
          await flushReturns();
          const hl = lightFeature(e.type, e.keys, { dur: 1.5 / 1, max: 0.9 }); const c = W.centroidOf(e.keys); W.burst(c.x, c.z, HL_COL[e.type] || 0xffe27a, 30, 1.1); S.complete(e.keys.length);
          if (e.aff && e.aff.kind === "harmony") { banner("AWAKENING · " + AFF_NAME[e.aff.aff].toUpperCase(), "#" + Art.AFF_INFO[e.aff.aff].num.toString(16).padStart(6, "0"), 1100); S.awaken(); }
          // pieces on this feature return after their score shows
          pendingReturn = pendingReturn.concat(W.meepleOn(e.keys).filter((id) => { const m = E.mById(s, id); return m && !m.node; }));
          await sleep(e.empty ? 350 : 650); break;
        }
        case "tier": {
          const m = E.mById(s, e.id); if (!m || !m.node) { addLog(e.seat, seatName(e.seat) + "'s Guardian rose to " + e.name); break; } W.rebuildMeeple(m, e.tier, boardAtEvent(m)); W.meepleBounce(e.id); S.tierUp(); const mp = W.meeplePos(e.id); if (mp) W.burst(mp.x, mp.z, 0xffe27a, 24);
          ui.toast(seatName(e.seat) + "'s Guardian rises: " + e.name, 1800); addLog(e.seat, seatName(e.seat) + "'s Guardian became a " + e.name);
          if (e.seat === 0) { if (e.tier >= 2) award("sentinel_rises"); if (e.tier >= 3) award("ascendant"); }
          await sleep(500); break;
        }
        case "score": {
          const why = (e.why || []).join(" · "); tallyScore(e);
          shown[e.seat] = (shown[e.seat] || 0) + e.pts; S.tick(Math.min(12, e.pts)); popupAt(e.keys, "+" + e.pts, SEAT_COLORS[e.seat], seatName(e.seat) + (why ? " · " + why : "")); addLog(e.seat, seatName(e.seat) + " +" + e.pts + " " + String(e.src) + (why ? " (" + why + ")" : ""));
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
  async function actPlace(x, y, rot, fromGhost) {
    const s = G.s; if (s.phase !== "place") return false; busy = true; const seat = s.turn, tid = s.cur, hadGhost = !!W.getGhost();
    const ev = E.place(s, x, y, rot); if (!ev) { busy = false; return false; }
    if (seat === 0) award("first_realm_woven");
    if (G.online && G.online.rec) G.online.rec('place', { x, y, rot });
    W.hideGhost(); W.setPads([]); valid = []; sel = null; lastTileKey = x + "," + y;
    addLog(seat, seatName(seat) + " laid " + archLabel(tid) + " (" + AFF_NAME[E.TILES[tid].aff] + ")");
    updateBoardBox(); refreshUI();
    S.place(); const land = W.addTile(s.board[x + "," + y], true); follow(); await land; W.dust(x * T, y * T);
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
  function pickSeg(seg) {
    const s = G.s, p = s.board[s.last], opts = E.deployOptions(s), o = opts.find((x) => x.seg === seg); if (!o) return;
    if (selSeg === seg) { confirmDeploy(); return; }
    if (pieceKind === "follower" && !o.canFollower) pieceKind = "guardian"; if (pieceKind === "guardian" && !o.canGuardian) pieceKind = "follower";
    selSeg = seg; S.select(); W.showMarkers(p, opts, seg); W.clearHighlights();
    const A = E.ARCH[E.TILES[p.t].arch];
    if (o.type === "field") { const fi = E.fieldInfo(s, p.x, p.y, seg); selInfo = { type: "field", doneCities: fi.doneCities, openCities: fi.openCities, would: fi.would }; W.highlight(fi.parts, s, { color: HL_COL.field, dur: 99, hold: true, max: 0.65 }); for (const c of fi.cityKeys) if (c.parts) W.highlight(c.parts, s, { color: c.complete ? 0xffd25a : 0xaaaaaa, dur: 99, hold: true, max: c.complete ? 0.8 : 0.35 }); }
    else { const fi = E.featureInfo(s, p.x, p.y, seg); selInfo = { type: fi.type, value: fi.value, open: fi.open, complete: fi.complete, aff: fi.aff }; W.highlight(fi.parts, s, { color: HL_COL[fi.type] || 0xffffff, dur: 99, hold: true, max: 0.65 }); }
    W.showPreviewPiece(p, seg, s.turn, pieceKind, pieceKind === "guardian" ? s.gtier[s.turn][E.supply(s, s.turn, "guardian")[0].gi] : 0);
    refreshUI();
  }
  function setPiece(kind) { if (G.s.phase !== "deploy") return; pieceKind = kind; S.select(); if (selSeg != null) { const sg = selSeg; selSeg = null; pickSeg(sg); } refreshUI(); }
  function confirmDeploy() { if (!humanActs() || G.s.phase !== "deploy" || selSeg == null) return; const o = E.deployOptions(G.s).find((x) => x.seg === selSeg); if (!o) return; const piece = pieceKind === "guardian" && o.canGuardian ? "guardian" : "follower"; actDeploy({ seg: selSeg, piece }); }
  async function confirmPlace() { if (!humanActs() || G.s.phase !== "place" || !sel) return; const c = sel; clock.stop(); const ok = await actPlace(c.x, c.y, c.rot, true); if (ok) setTimeout(() => runTurn(G.serial), 80 / speed); }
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
    clock.reset(); if (ui) ui.closeModal(); W.clearHighlights(); W.clearMarkers(); W.hidePreviewPiece(); W.hideGhost();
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
      award("realm_complete"); if (youWin) { award("realm_sovereign"); if (G.n === 5 && s.scores[0] >= 60) award("luminous_legend"); if (G.level === "fierce") award("fierce_win"); if (G.level === "fierce" && G.n >= 3 && !assisted) award("realm_unbowed"); }
    }
    try { S.end(youWin || G.humans > 1); } catch (e) {}
    banner(res.winners.length === 1 ? seatName(res.winners[0]) + " WINS" : "SHARED VICTORY", youWin ? "#58d68d" : "#ffd25a", 1500);
    reviewMode = false; await sleep(1200); if (serial !== G.serial) return;
    showResults(true);
  }
  function tableData() {
    const s = G.s, cols = []; for (let i = 0; i < G.n; i++) cols.push({ name: seatName(i), color: SEAT_COLORS[i] });
    const row = (label, f) => ({ label, v: tally.map((t, i) => f(t, i)) }), rows = [row("Roads", (t) => t.road), row("Cities", (t) => t.city), row("Temples", (t) => t.temple), row("Fields (end)", (t) => t.field), row("Affinity & rank bonus", (t) => t.bonus), row("Wanderers & Pulse", (t) => t.extra)];
    const sc = s.scores, top = Math.max.apply(null, sc); rows.push({ label: "Total", v: sc.slice(), tot: true, win: sc.map((x, i) => (x === top ? i : -1)).filter((i) => i >= 0) });
    return { cols, rows };
  }
  async function showResults(final) {
    const s = G.s, res = s.result, serial = G.serial; let id;
    if (final && s.over) {
      const one = res.winners.length === 1, w = res.winners[0], me = G.humans === 1 && !G.online, youWin = me && res.winners.includes(0);
      const how = res.how === "awakened" ? "Tie broken by most Awakenings." : res.how === "cities" ? "Tie broken by most cities." : "";
      id = await ui.showCard({ kind: me ? (youWin ? "win" : "loss") : "draw", title: me ? (youWin ? "You win the realm!" : seatName(w) + " rules the realm") : (one ? seatName(w) + " wins!" : "A shared crown"), text: (how || "Final scores after " + s.turnNo + " tiles.") + (me ? "<br>Session: you " + session.you + " – computer " + session.cpu : ""), table: tableData(), buttons: G.online ? [{ id: "review", label: "Review realm" }, { id: "new", label: "Back to menu", primary: true }] : [{ id: "rematch", label: "Play again", primary: true }, { id: "review", label: "Review realm" }, { id: "new", label: "New game" }] });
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
    W.clearMarkers(); W.hidePreviewPiece(); W.hideGhost(); W.setPads([]); W.clearHighlights(); W.clearMeeples(); ui.closeModal(); ui.hide(); ui.setClock({ enabled: false });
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
    G.s = sv.state; resetTrackers(); tally = sv.tally || tally; log = sv.log || []; track = sv.track || track; testDriven = false; clock.configure(0);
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
      for (const h of hits) { let o = h.object; while (o) { if (o.userData && o.userData.pad) { const pd = o.userData.pad; if (sel && sel.x === pd.x && sel.y === pd.y) { confirmPlace(); return; } selectPad(pd.x, pd.y); return; } if (o.userData && o.userData.ghost) { confirmPlace(); return; } o = o.parent; } }
      return;
    }
    if (s.phase === "deploy") {
      const hits = kernel.raycast(cx, cy, W.markerHits());
      for (const h of hits) if (h.object.userData.marker != null) { pickSeg(h.object.userData.marker); return; }
    }
  }
  let _down = null; const canvas = kernel.renderer.domElement;
  canvas.addEventListener("pointerdown", (ev) => { if (ui) ui.closePop(); _down = (ev.button === 0 || ev.pointerType === "touch") ? { x: ev.clientX, y: ev.clientY, id: ev.pointerId } : null; });
  canvas.addEventListener("pointerup", (ev) => { if (!_down || _down.id !== ev.pointerId) return; const moved = Math.hypot(ev.clientX - _down.x, ev.clientY - _down.y); _down = null; if (moved < 9) handleClick(ev.clientX, ev.clientY); });
  canvas.addEventListener("pointercancel", () => { _down = null; });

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
    if (k === "r") resetCamera(); else if (k === "t") toggleTopView(); else if (k === "z") undo(); else if (k === "h") showHint(); else if (k === "s") { if (G.s && phase !== "menu") showResults(false); }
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
    if (!THEMES[key]) return; W.applyTheme(key); if (G.s) { W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); if (G.s.phase === "place" && sel) W.showGhost(G.s.cur, E.TILES[G.s.cur].aff, sel.x, sel.y, sel.rot, false); }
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
  let onlineCtl = null;
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent, title: content.title || "Elysium Realms", tagline: content.tagline || "", music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => E.LEVELS[l].label), defaultDifficulty: E.LEVELS[prefs.level].label, howTo: HOW_TO,
      onPlay: (d) => startFromMenu(d),
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} clockPausedByMenu = true; clock.pause(); },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
    });
    const mk = (tag, css, html) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; };
    const CHIP = "font:bold 13px 'Segoe UI',system-ui,monospace;padding:9px 14px;cursor:pointer;min-width:84px;min-height:44px;letter-spacing:1px;border-radius:7px;color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c;transition:transform .08s";
    const _origMenu = shell.menu.bind(shell);
    shell.menu = function () {
      _origMenu();
      try {
        if (shell.phase !== "menu" || !shell.ov) return;
        const ov = shell.ov; ov.style.overflowY = "auto"; ov.style.justifyContent = "flex-start"; ov.style.padding = "10px 0 60px"; ov.style.gap = "9px";
        if (ov.firstChild) { ov.firstChild.style.marginTop = "auto"; const tt = ov.firstChild.firstChild; if (tt && tt.style) tt.style.fontSize = "clamp(34px,6vw,62px)"; }
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => { const lv = LEVELS_UI.find((l) => E.LEVELS[l].label === b.dataset.diff); if (!lv) return; b.style.minWidth = "150px"; b.style.padding = "8px 12px"; b.innerHTML = E.LEVELS[lv].label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.5px;opacity:.62;margin-top:2px">${E.LEVELS[lv].cap}</div>`; });
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          const group = (label, items, getter, setter, minW, after) => {
            sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", label));
            const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:94vw");
            const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = String(b.dataset.v) === String(getter()) ? "2px solid #7CFC9A" : "none"; });
            items.forEach(([v, text, aria]) => { const b = mk("button", CHIP + (minW ? ";min-width:" + minW + "px" : ""), text); b.dataset.v = v; b.setAttribute("aria-label", aria || text); b.onclick = () => { setter(v); savePrefs(); mark(); if (after) after(); }; r.appendChild(b); });
            mark(); sec.appendChild(r); return { mark, r };
          };
          const humansGroup = () => { const g = []; for (let i = 1; i <= prefs.n; i++) g.push([i, i === 1 ? "You vs computers" : i + " humans", i === 1 ? "One human against computers" : i + " humans pass and play"]); return g; };
          let hg = null;
          const rebuildHumans = () => { if (hg) { hg.label.remove(); hg.r.remove(); } prefs.humans = Math.min(prefs.humans, prefs.n); const lbl = mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "HUMANS AT THIS SCREEN"); const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:94vw"); const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = +b.dataset.v === prefs.humans ? "2px solid #7CFC9A" : "none"; }); humansGroup().forEach(([v, text, aria]) => { const b = mk("button", CHIP + ";min-width:120px", text); b.dataset.v = v; b.setAttribute("aria-label", aria); b.onclick = () => { prefs.humans = v; savePrefs(); mark(); note(); }; r.appendChild(b); }); mark(); hg = { label: lbl, r }; sec.insertBefore(lbl, anchor); sec.insertBefore(r, anchor); };
          group("PLAYERS", [[2, "2"], [3, "3"], [4, "4"], [5, "5"]], () => prefs.n, (v) => { prefs.n = +v; }, 60, () => { rebuildHumans(); note(); });
          const anchor = mk("div", "height:0"); sec.appendChild(anchor); rebuildHumans();
          const noteEl = mk("div", "font-size:11px;opacity:.6;letter-spacing:.5px;min-height:14px;text-align:center;max-width:90vw"); sec.appendChild(noteEl);
          const note = () => { noteEl.textContent = prefs.humans > 1 ? "Pass and play: the screen shows whose turn it is. Achievements and the clock are for one human only." : (prefs.n === 5 ? "Five players share 60 tiles: consider turning Draft on." : ""); }; note();
          const onoff = (label, key) => group(label, [[1, "On", label + " on"], [0, "Off", label + " off"]], () => (prefs[key] ? 1 : 0), (v) => { prefs[key] = !!+v; }, 64);
          onoff("WANDERER TILES", "wanderers"); onoff("ELEMENT BONUSES", "affinityDepth"); onoff("FIELD GLOW (+2 FOR A PURE FIELD)", "fieldAffinity"); onoff("DRAFT (CHOOSE 1 OF 3 TILES)", "draft");
          group("CLOCK (YOU, WHOLE GAME)", [[0, "None"], [15, "15 min"], [25, "25 min"], [40, "40 min"]], () => prefs.minutes | 0, (v) => { prefs.minutes = +v; }, 72);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "REALM LOOK"));
          const tRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw"), nameEl = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", THEMES[prefs.theme].name);
          const markT = () => Array.prototype.forEach.call(tRow.children, (c) => { c.style.outline = c.dataset.theme === prefs.theme ? "2px solid #fff" : "none"; });
          THEME_ORDER.forEach((id) => { const th = THEMES[id], c = mk("button", "width:min(60px,15vw);height:44px;border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th)); c.title = th.name; c.dataset.theme = id; c.setAttribute("aria-label", th.name + " realm look"); c.onclick = () => { applyThemeKey(id, true); nameEl.textContent = th.name; markT(); }; tRow.appendChild(c); });
          markT(); sec.appendChild(tRow); sec.appendChild(nameEl);
          if (hasSave()) { const rb = mk("button", CHIP + ";margin-top:6px;min-width:220px;color:#2a1e06;background:linear-gradient(#ffe6a0,#f0c250);border-color:#f0c250", "↺  RESUME SAVED REALM"); rb.onclick = () => { shell.hide(); shell.phase = "playing"; resumeGame(); }; sec.appendChild(rb); }
          if (onlineCtl) { const ob = mk("button", CHIP + ";margin-top:6px;min-width:220px;color:#06121f;background:linear-gradient(#9fe0ff,#4fb6e0);border-color:#7fd0ff", "🌐  PLAY ONLINE (2–5)"); ob.onclick = () => { shell.hide(); shell.phase = "playing"; onlineCtl.open(); }; sec.appendChild(ob); sec.appendChild(mk("div", "font-size:11px;opacity:.6;max-width:86vw;text-align:center", "Online rooms use the standard rules (wanderers on, no draft). Achievements are for games against the computer.")); }
          const ab = mk("button", CHIP + ";margin-top:6px;min-width:220px", "🏆  ACHIEVEMENTS  (" + ach.count + " / " + ach.total + ")"); ab.onclick = () => ach.openPanel(); sec.appendChild(ab);
          row.parentNode.insertBefore(sec, row.nextSibling);
        }
        if (ov.lastChild) ov.lastChild.style.marginBottom = "auto";
      } catch (e) { /* additive — never block the menu */ }
    };
    const _origPause = shell.pause.bind(shell);
    shell.pause = function () {
      _origPause();
      try { if (shell.phase === "paused" && shell.ov) { const b = shell._smallBtn("🏆  ACHIEVEMENTS", () => ach.openPanel()); const kids = shell.ov.children; shell.ov.insertBefore(b, kids[2] || null); } } catch (e) {}
    };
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
      pads: () => uniquePads().map((p) => Object.assign({}, p, screenOf(p.x * T, 0.05, p.y * T), { rots: rotsAt(p.x, p.y) })),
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
      session: () => Object.assign({}, session), tally: () => tally.map((t) => Object.assign({}, t)), log: () => log.slice(-12),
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
  try { const om = await import("./elysium_online.js" + _V).catch(() => null); if (om && om.createOnline) { onlineCtl = om.createOnline({ kernel, E, G, ui, shell: () => shell, hooks: { aiTurn, isThinking: () => thinking, serial: () => G.serial, beginGame, newGameState, goMenu, refreshUI, runTurn, actPlace, actDeploy, actEvent, actPick, humanActs, setOnline: (o) => { G.online = o; }, getState: () => G.s, setState: (s) => { G.s = s; }, rebuild: () => { W.clearMeeples(); W.rebuildTiles(G.s); W.syncMeeples(G.s); updateBoardBox(); shown = G.s.scores.slice(); }, buildNames, finishUI, setPhase: (p) => { phase = p; }, prefs, seatName, playEvents, resetCamera, frame, banner, awardOff: () => {}, music, clock, setBusy: (b) => { busy = b; }, isBusy: () => busy, wiping: () => { W.clearMeeples(); }, ach }, controller: null }); if (onlineCtl && shell && shell.phase === "menu") shell.menu(); } } catch (e) { console.warn("[elysium] online unavailable", e); }
  return controller;
});
