/**
 * FFG runtime — 3d/ffg_rummikub3d.js  (ES module)
 * RUMMIKUB in 3D on the ffg_kernel_3d substrate — rebuilt in the image of the checkers / backgammon games:
 *   · rules + the "best possible play" solver live in sim/rummikub_engine.js (tested; runs in a Web Worker, 4 levels)
 *   · real tile geometry, a felt table in 6 styles, a wooden rack, tiles that glide to where they belong
 *   · move tiles by DRAGGING or by TAPPING (tap a tile, then tap a set / the empty felt / your rack) — mouse and touch
 *   · every set shows green (valid) or red (not valid yet); the opening-meld total counts up to 30; End turn only when it is legal
 *   · undo, reset turn, sort by runs / groups, hint (shows the play, press again to place it), draw, optional turn timer
 *   · 2-4 players (1-3 computers), rematch + session score, achievements for signed-in players
 * Online play is NOT offered: the shared relay has no way to keep a hidden rack hidden (see the game notes).
 * Registers genre "rummikub3d".
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./rummikub_themes.js" + _V);
const { createRummikubUI } = await import("./rummikub_ui.js" + _V);
const { createRummikubSfx } = await import("./rummikub_sfx.js" + _V);
const { createTurnClock } = await import("./rummikub_clock.js" + _V);
const { createEngineClient } = await import("./rummikub_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./rummikub_achievements.js" + _V);
const { TABLE_THEMES, TABLE_THEME_ORDER, DEFAULT_TABLE_THEME } = Themes;

// the rules engine is a classic script (also used by the worker) — load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.RummikubEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "rummikub_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

// ── tile + table dimensions (world units) ───────────────────────────────────
const TW = 1.62, TD = 2.14, TTH = 0.44;
const PX = TW + 0.14, PZ = TD + 0.55;           // cell pitch across / down
const TY = TTH / 2 + 0.02;                      // a tile's resting height (centre)
const SET_GAP = 0.6;                            // blank cells between two sets in a row
const PREF_KEY = "ffg_rummikub_prefs";
const COL_CSS = ["#d23b34", "#2f6ad9", "#26262c", "#e08a24"];
const LEVELS_UI = [
  { key: "gentle", label: "Gentle", cap: "Misses plays, builds slowly" },
  { key: "casual", label: "Casual", cap: "Never rearranges the table" },
  { key: "sharp",  label: "Sharp",  cap: "Rearranges, keeps its jokers" },
  { key: "expert", label: "Expert", cap: "Finds the best play" },
];
const SEATS = [
  { name: "You", initial: "Y", color: "#58d68d" },
  { name: "Ana", initial: "A", color: "#e6c565" },
  { name: "Bo", initial: "B", color: "#9ecbff" },
  { name: "Cy", initial: "C", color: "#ff9a88" },
];
function loadPrefs() {
  const d = { theme: DEFAULT_TABLE_THEME, level: "casual", opponents: 1, timer: 0, sort: "run", shapes: true, flagBad: true, markPlayed: true, autoSort: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}
const ease = { smooth: (x) => x * x * (3 - 2 * x), out: (x) => 1 - (1 - x) * (1 - x) };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

register3d("rummikub3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.RummikubEngine;
  if (!E) throw new Error("rummikub engine failed to load");
  const TILES = E.TILES;
  const music = createGameMusic("rummikub", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createRummikubSfx();
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!TABLE_THEMES[prefs.theme]) prefs.theme = DEFAULT_TABLE_THEME;
  if (!LEVELS_UI.some((l) => l.key === prefs.level)) prefs.level = "casual";
  prefs.opponents = clamp(prefs.opponents | 0, 1, 3);
  if (prefs.sort !== "group") prefs.sort = "run";
  const maxAniso = (kernel.renderer.capabilities && kernel.renderer.capabilities.getMaxAnisotropy) ? Math.min(8, kernel.renderer.capabilities.getMaxAnisotropy()) : 1;
  const reduceMotion = () => !!(window.FFG && window.FFG.reducedMotion);
  kernel.setCameraFit && kernel.setCameraFit({ enabled: false });   // this game frames the table itself (portrait included)

  // ── achievements (signed-in players; guests keep them on this device until they sign in) ──
  const ach = createAchievements({ game: "rummikub", defs: ACH_DEFS });
  let testDriven = false, achTest = false;          // headless/auto-play hooks never award unless a test enables it
  const award = (slug) => { if (testDriven && !achTest) return false; return ach.unlock(slug); };

  // ── sky, light, table ───────────────────────────────────────────────────────
  let tableThemeKey = prefs.theme;
  const mats = {};
  scene.fog = new THREE.FogExp2(0x120c07, 0.0045);
  if (kernel.sun) { kernel.sun.color = new THREE.Color(0xffe9c4); kernel.sun.intensity = 1.9; kernel.sun.position.set(14, 40, 18); }
  scene.add(new THREE.HemisphereLight(0x705e46, 0x241a12, 0.62));
  scene.add(new THREE.AmbientLight(0xffffff, 0.3));
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.5); rim.position.set(-20, 26, -30); scene.add(rim); }
  const spot = new THREE.SpotLight(0xfff1d6, 6.0, 0, Math.PI * 0.36, 0.62, 1.1); spot.position.set(0, 34, 6); spot.target.position.set(0, 0, 0); scene.add(spot.target); scene.add(spot);
  kernel.renderer.toneMappingExposure = 1.06;
  if (kernel.enableBloom) kernel.enableBloom({ ssao: false, strength: 0.18, radius: 0.6, threshold: 0.9 });
  const canvasTex = (cv, repeat) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); } return t; };
  (function buildTable() {
    mats.felt = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, metalness: 0, envMapIntensity: 0.25 });
    const felt = new THREE.Mesh(new THREE.PlaneGeometry(200, 160), mats.felt); felt.rotation.x = -Math.PI / 2; felt.position.y = 0; felt.receiveShadow = true; scene.add(felt);
    mats.frame = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55, metalness: 0.15, envMapIntensity: 0.4 });
    for (const [w, d, x, z] of [[212, 12, 0, 86], [212, 12, 0, -86], [12, 160, 106, 0], [12, 160, -106, 0]]) { const b = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), mats.frame); b.position.set(x, 0.2, z); scene.add(b); }
    mats.floor = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, envMapIntensity: 0.15 });
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mats.floor); floor.rotation.x = -Math.PI / 2; floor.position.y = -1.5; scene.add(floor);
    mats.trim = new THREE.MeshStandardMaterial({ color: 0xd8b348, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 });
  })();
  // the rack: a wooden tray under the player's tiles, sized to the layout
  mats.tray = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0.12, envMapIntensity: 0.35 });
  const tray = new THREE.Mesh(new THREE.BoxGeometry(1, 0.5, 1), mats.tray); tray.receiveShadow = true; scene.add(tray);
  const trayLip = new THREE.Mesh(new THREE.BoxGeometry(1, 0.7, 0.3), mats.tray); scene.add(trayLip);
  const trayTrim = new THREE.Mesh(new THREE.BoxGeometry(1, 0.08, 0.14), mats.trim); scene.add(trayTrim);
  function applyTheme(key, persist) {
    const th = TABLE_THEMES[key]; if (!th) return;
    tableThemeKey = key;
    mats.felt.map = canvasTex(Themes.feltCanvas(th.felt, 512), [34, 28]); mats.felt.needsUpdate = true;
    const wood = canvasTex(Themes.woodCanvas(th.frame), [3, 1]);
    mats.frame.map = wood; mats.frame.needsUpdate = true; mats.tray.map = canvasTex(Themes.woodCanvas(Themes.mix(th.frame, 0xffffff, 0.08)), [2, 1]); mats.tray.needsUpdate = true;
    mats.floor.map = canvasTex(Themes.woodCanvas(Themes.mix(th.frame, 0x000000, 0.4)), [20, 20]); mats.floor.needsUpdate = true;
    mats.trim.color.setHex(th.trim);
    const bg = canvasTex(Themes.sky(th.sky)); bg.mapping = THREE.EquirectangularReflectionMapping; scene.background = bg;
    if (kernel.setEnvironment) kernel.setEnvironment(bg, 0.4);
    scene.fog.color.setHex(th.fog); spot.color.setHex(th.glow);
    if (ui) { ui.setAccent(th.trim); ui.selectTheme(key); }
    if (persist) { prefs.theme = key; savePrefs(); }
  }

  // ── tile meshes ─────────────────────────────────────────────────────────────
  const bodyGeo = new THREE.BoxGeometry(TW, TTH, TD);
  const faceGeo = new THREE.PlaneGeometry(TW * 0.93, TD * 0.93);
  const ringGeo = new THREE.PlaneGeometry(TW * 1.22, TD * 1.14);
  const markGeo = new THREE.PlaneGeometry(TW * 0.5, 0.13);
  const IVORY = new THREE.MeshStandardMaterial({ color: 0xf3ecd6, roughness: 0.2, metalness: 0.02, envMapIntensity: 0.6 });
  const faceMats = {};
  function roundRect(x, X, Y, W, H, r) { x.beginPath(); x.moveTo(X + r, Y); x.arcTo(X + W, Y, X + W, Y + H, r); x.arcTo(X + W, Y + H, X, Y + H, r); x.arcTo(X, Y + H, X, Y, r); x.arcTo(X, Y, X + W, Y, r); x.closePath(); }
  function drawShape(x, c, cx, cy, r) {
    x.beginPath();
    if (c === 0) x.arc(cx, cy, r, 0, Math.PI * 2);
    else if (c === 1) x.rect(cx - r * 0.9, cy - r * 0.9, r * 1.8, r * 1.8);
    else if (c === 2) { x.moveTo(cx, cy - r * 1.05); x.lineTo(cx + r * 1.05, cy + r * 0.85); x.lineTo(cx - r * 1.05, cy + r * 0.85); x.closePath(); }
    else { x.moveTo(cx, cy - r * 1.15); x.lineTo(cx + r * 0.95, cy); x.lineTo(cx, cy + r * 1.15); x.lineTo(cx - r * 0.95, cy); x.closePath(); }
    x.fill();
  }
  function faceTexture(t) {
    const W = 160, H = 208, cv = document.createElement("canvas"); cv.width = W; cv.height = H; const x = cv.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, H); g.addColorStop(0, "#fbf6e6"); g.addColorStop(1, "#ece1c6");
    x.fillStyle = g; roundRect(x, 4, 4, W - 8, H - 8, 18); x.fill();
    x.strokeStyle = "rgba(120,96,54,0.38)"; x.lineWidth = 3; roundRect(x, 4, 4, W - 8, H - 8, 18); x.stroke();
    x.textAlign = "center"; x.textBaseline = "middle";
    if (t.joker) {
      x.fillStyle = "#d23b34"; x.font = "bold 92px 'Segoe UI Symbol',Georgia,serif"; x.fillText("★", W / 2, 92);
      x.fillStyle = "#26262c"; x.font = "800 30px 'Segoe UI',Arial,sans-serif"; x.fillText("JOKER", W / 2, 164);
    } else {
      const col = COL_CSS[t.c]; x.fillStyle = col;
      x.font = "800 " + (t.n >= 10 ? 104 : 124) + "px 'Segoe UI',Arial,sans-serif"; x.fillText(String(t.n), W / 2, prefs.shapes ? 92 : 100);
      if (prefs.shapes) drawShape(x, t.c, W / 2, 168, 17); else { x.beginPath(); x.arc(W / 2, 166, 13, 0, Math.PI * 2); x.fill(); }
    }
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso; return tex;
  }
  function faceMat(id) {
    const t = TILES[id], k = (t.joker ? "J" : t.t) + "|" + (prefs.shapes ? 1 : 0);
    if (!faceMats[k]) faceMats[k] = new THREE.MeshStandardMaterial({ map: faceTexture(t), roughness: 0.24, metalness: 0.02, envMapIntensity: 0.5 });
    return faceMats[k];
  }
  let _back = null;
  function backMat() {
    if (_back) return _back;
    const cv = document.createElement("canvas"); cv.width = 160; cv.height = 208; const x = cv.getContext("2d");
    const g = x.createLinearGradient(0, 0, 0, 208); g.addColorStop(0, "#2a3550"); g.addColorStop(1, "#1a2136");
    x.fillStyle = g; roundRect(x, 4, 4, 152, 200, 18); x.fill();
    x.strokeStyle = "rgba(150,190,255,0.35)"; x.lineWidth = 3; roundRect(x, 16, 16, 128, 176, 12); x.stroke();
    x.fillStyle = "rgba(150,190,255,0.55)"; x.font = "bold 46px Georgia,serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("FF", 80, 106);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = maxAniso;
    return (_back = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.26, metalness: 0.02, envMapIntensity: 0.5 }));
  }
  const ringMat = (hex) => new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false });
  const views = {};                    // id -> view
  function makeView(id) {
    const group = new THREE.Group(), body = new THREE.Mesh(bodyGeo, IVORY); body.castShadow = true; body.receiveShadow = true; body.userData.tid = id; group.add(body);
    const face = new THREE.Mesh(faceGeo, backMat()); face.rotation.x = -Math.PI / 2; face.position.y = TTH / 2 + 0.011; face.userData.tid = id; group.add(face);
    const ring = new THREE.Mesh(ringGeo, ringMat(0xffe27a)); ring.rotation.x = -Math.PI / 2; ring.position.y = -TTH / 2 + 0.03; ring.visible = false; group.add(ring);
    const hring = new THREE.Mesh(ringGeo, ringMat(0x4aa3ff)); hring.rotation.x = -Math.PI / 2; hring.position.y = -TTH / 2 + 0.035; hring.visible = false; group.add(hring);
    const mark = new THREE.Mesh(markGeo, new THREE.MeshBasicMaterial({ color: 0xe6b422 })); mark.rotation.x = -Math.PI / 2; mark.position.set(0, TTH / 2 + 0.02, TD * 0.40); mark.visible = false; group.add(mark);
    group.position.set(0, TY, 0); scene.add(group);
    const v = { id, group, body, face, ring, hring, mark, tx: 0, ty: TY, tz: 0, ts: 1, up: false, fixed: false, sel: false, hint: false, drag: false, x: 0, z: 0, y: TY, s: 1, born: false };
    views[id] = v; return v;
  }
  const viewOf = (id) => views[id] || makeView(id);
  function setFace(v, up) { v.up = up; v.face.material = up ? faceMat(v.id) : backMat(); }
  function clearViews() { for (const id in views) { scene.remove(views[id].group); delete views[id]; } }
  function refreshFaces() { for (const id in views) { const v = views[id]; v.face.material = v.up ? faceMat(v.id) : backMat(); } }

  // ── game state ──────────────────────────────────────────────────────────────
  let ui = null, shell = null;
  let G = null;                        // { players:[{name, initial, color, ai, level, rack, melded}], table:[[ids]], pool:[ids], turn, passes }
  let phase = "menu";                  // menu | playing | ended
  let W = null, T0 = null, undoStack = [], T0ids = null;       // the human's working turn
  let sel = new Set(), hintPlan = null, hintShown = false;
  let busy = false, thinking = false, gameSerial = 0, aiToken = 0, gameResult = null;
  let testRand = null;
  const session = { n: 0, totals: [0, 0, 0, 0] };
  let aiLevelKey = prefs.level, sortMode = prefs.sort, log = [];
  let stats = null;                    // per-game things the achievements need
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });
  const clock = createTurnClock({
    onTick: (v) => { if (ui) ui.setTimer(v); },
    onFlag: () => { if (phase === "playing" && isHumanTurn()) timeUp(); },
  });
  const me = () => G && G.players[0];
  const isHumanTurn = () => phase === "playing" && G && G.turn === 0;
  const myActive = () => isHumanTurn() && !busy && !thinking && !(ui && ui.hasModal()) && !(shell && shell.phase === "paused");
  const labelOf = (id) => E.label(id);
  const idOf = (code) => { const c = code === "J" ? -1 : "RBKO".indexOf(code[0]), n = code === "J" ? 0 : +code.slice(1); const want = (code === "J") ? (t) => t.joker : (t) => !t.joker && t.c === c && t.n === n; return TILES.filter(want).map((t) => t.id); };
  const copyTable = (t) => t.map((s) => s.slice());
  const levelByKey = (k) => LEVELS_UI.find((l) => l.key === k) || LEVELS_UI[1];
  function setAIDifficulty(label) { const l = LEVELS_UI.find((x) => x.label.toLowerCase() === String(label || "").toLowerCase()); if (l) { aiLevelKey = l.key; prefs.level = l.key; savePrefs(); } }

  function sortRack(rack, mode) {
    const a = rack.slice();
    if (mode === "group") a.sort((x, y) => (TILES[x].joker - TILES[y].joker) || ((TILES[x].n || 99) - (TILES[y].n || 99)) || ((TILES[x].c || 0) - (TILES[y].c || 0)) || x - y);
    else a.sort((x, y) => (TILES[x].joker - TILES[y].joker) || ((TILES[x].c || 0) - (TILES[y].c || 0)) || ((TILES[x].n || 99) - (TILES[y].n || 99)) || x - y);
    return a;
  }

  // ── layout: where every tile rests ──────────────────────────────────────────
  let vm = { w: 1280, h: 800, ins: { left: 0, right: 0, top: 0, bottom: 0 }, portrait: false };
  function readViewport() {
    const el = kernel.renderer.domElement, w = el.clientWidth || window.innerWidth, h = el.clientHeight || window.innerHeight;
    const ins = ui ? ui.insets() : { left: 0, right: 0, top: 0, bottom: 0 };
    return { w, h, ins, portrait: w / h < 0.95 };
  }
  const tableOnShow = () => (phase === "playing" && isHumanTurn() && W ? W.table : (G ? G.table : []));
  const rackOnShow = () => (phase === "playing" && isHumanTurn() && W ? W.rack : (G ? G.players[0].rack : []));
  function flowTable(sets, cols) {
    const items = [], segs = []; let col = 0, row = 0;
    for (let si = 0; si < sets.length; si++) {
      const n = sets[si].length; if (!n) continue;
      if (col > 0) { if (col + SET_GAP + n > cols) { row++; col = 0; } else col += SET_GAP; }
      let i = 0;
      while (i < n) {
        const take = Math.min(n - i, cols - col);
        segs.push({ si, row, c0: col, c1: col + take });
        for (let k = 0; k < take; k++) items.push({ id: sets[si][i + k], col: col + k, row, si });
        col += take; i += take;
        if (i < n) { row++; col = 0; }
      }
    }
    // where a NEW set would start
    let nc = col, nr = row; if (nc > 0) { if (nc + SET_GAP + 3 > cols) { nr++; nc = 0; } else nc += SET_GAP; }
    return { items, segs, rows: items.length ? row + 1 : 0, next: { col: nc, row: nr } };
  }
  function buildLayout(cols) {
    const sets = tableOnShow(), flow = flowTable(sets, cols);
    const minRows = vm.portrait ? 3 : 2, tRows = Math.max(Math.max(flow.rows, flow.next.row + 1), minRows);
    const rackN = Math.max(rackOnShow().length, 14), rRows = Math.ceil(rackN / cols);
    const nAI = G ? Math.max(1, G.players.length - 1) : 1;
    const aiRowH = 1.5, aiH = nAI * aiRowH + 0.5, gap = 0.9;
    const Wb = cols * PX + 1.6, Db = aiH + gap + tRows * PZ + gap + rRows * PZ + 0.8;
    const z0 = -Db / 2, aiTop = z0 + 0.3, tableTop = z0 + aiH + gap, rackTop = tableTop + tRows * PZ + gap;
    return { cols, flow, tRows, rRows, nAI, aiRowH, Wb, Db, z0, aiTop, tableTop, rackTop };
  }
  let LAY = null, colsNow = 0;
  function chooseLayout() {
    vm = readViewport();
    const availW = Math.max(120, vm.w - vm.ins.left - vm.ins.right), availH = Math.max(120, vm.h - vm.ins.top - vm.ins.bottom);
    let best = null, cur = null;
    for (let c = 7; c <= 24; c++) {
      const L = buildLayout(c), s = Math.min(availW / L.Wb, availH / (L.Db * 0.93)), px = s * TW;
      const cand = { L, px }; if (!best || px > best.px) best = cand; if (c === colsNow) cur = cand;
    }
    const pick = cur && cur.px >= best.px * 0.88 ? cur : best;
    colsNow = pick.L.cols; LAY = pick.L; LAY.tilePx = pick.px;
    return LAY;
  }
  const cellX = (col, cols) => (col + 0.5 - cols / 2) * PX;

  /** set every tile's target position / face / scale from the game state; the per-frame loop glides them there */
  function relayout(opts) {
    opts = opts || {};
    const L = chooseLayout(); if (!G) return;
    const human = G.players[0], myTurn = isHumanTurn() && W;
    const seen = new Set();
    const setT = (id, x, z, up, s, y) => { const v = viewOf(id); v.tx = x; v.tz = z; v.ty = TY + (y || 0); v.ts = s; if (v.up !== up) setFace(v, up); seen.add(id); if (!v.born) { v.born = true; if (!opts.glide) { v.x = x; v.z = z; v.y = v.ty; v.s = s; } } return v; };
    // table
    const sets = tableOnShow();
    for (const it of L.flow.items) setT(it.id, cellX(it.col, L.cols), L.tableTop + (it.row + 0.5) * PZ, true, 1);
    // my rack
    const rack = rackOnShow();
    for (let i = 0; i < rack.length; i++) {
      const row = Math.floor(i / L.cols), inRow = Math.min(L.cols, rack.length - row * L.cols), col = i % L.cols, off = (L.cols - inRow) / 2;
      setT(rack[i], cellX(col + off, L.cols), L.rackTop + (row + 0.5) * PZ, true, 1);
    }
    // the computers' racks: a thin row of backs each, along the far edge
    for (let pi = 1; pi < G.players.length; pi++) {
      const r = G.players[pi].rack, n = r.length, gapW = Math.min(PX * 0.5, (L.Wb - 6.5) / Math.max(1, n)), z = L.aiTop + (pi - 0.5) * L.aiRowH + 0.1;
      for (let i = 0; i < n; i++) setT(r[i], (i - (n - 1) / 2) * gapW, z, false, 0.5);
    }
    // anything not placed (e.g. mid-animation leftovers) is hidden away
    for (const id in views) if (!seen.has(+id)) { views[id].group.visible = false; } else views[id].group.visible = true;
    void sets; void human; void myTurn;
    placeFurniture(L); updatePlates(L); updatePool(L); fitCameraTarget(L);
  }

  // ── plates (valid / invalid colouring under the sets), ghost "new set" slot, tray, pool ──
  const plateGeo = new THREE.PlaneGeometry(1, 1);
  const plateMats = {
    ok: new THREE.MeshBasicMaterial({ color: 0x58d68d, transparent: true, opacity: 0.2, depthWrite: false }),
    bad: new THREE.MeshBasicMaterial({ color: 0xff5a48, transparent: true, opacity: 0.34, depthWrite: false }),
    none: new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.07, depthWrite: false }),
    hot: new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.34, depthWrite: false }),
  };
  const plates = [];
  function plate(i) { if (!plates[i]) { const m = new THREE.Mesh(plateGeo, plateMats.none); m.rotation.x = -Math.PI / 2; m.position.y = 0.03; m.renderOrder = 1; scene.add(m); plates[i] = m; } return plates[i]; }
  let hotSet = -1;
  const ghost = (() => {
    const cv = document.createElement("canvas"); cv.width = 256; cv.height = 192; const x = cv.getContext("2d");
    x.strokeStyle = "rgba(255,255,255,.75)"; x.lineWidth = 6; x.setLineDash([16, 12]); roundRect(x, 8, 8, 240, 176, 22); x.stroke(); x.setLineDash([]);
    x.fillStyle = "rgba(255,255,255,.8)"; x.font = "800 82px 'Segoe UI',Arial,sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.fillText("+", 128, 84); x.font = "700 26px 'Segoe UI',Arial,sans-serif"; x.fillText("NEW SET", 128, 150);
    const m = new THREE.Mesh(plateGeo, new THREE.MeshBasicMaterial({ map: canvasTex(cv), transparent: true, opacity: 0.0, depthWrite: false })); m.rotation.x = -Math.PI / 2; m.position.y = 0.035; m.renderOrder = 2; m.visible = false; scene.add(m); return m;
  })();
  function updatePlates(L) {
    const sets = tableOnShow(), flowSegs = L.flow.segs; let n = 0;
    const evalBad = (si) => !E.isValidSet(sets[si]);
    for (const sg of flowSegs) {
      const m = plate(n++), x0 = cellX(sg.c0, L.cols) - PX / 2 - 0.06, x1 = cellX(sg.c1 - 1, L.cols) + PX / 2 + 0.06;
      m.visible = true; m.scale.set(x1 - x0, PZ - 0.18, 1); m.position.x = (x0 + x1) / 2; m.position.z = L.tableTop + (sg.row + 0.5) * PZ;
      const bad = prefs.flagBad && isHumanTurn() && evalBad(sg.si);
      m.material = sg.si === hotSet ? plateMats.hot : (bad ? plateMats.bad : (isHumanTurn() && !evalBad(sg.si) && setHasPlayed(sets[sg.si]) ? plateMats.ok : plateMats.none));
      m.userData.si = sg.si;
    }
    for (let i = n; i < plates.length; i++) if (plates[i]) plates[i].visible = false;
    // the ghost slot for a new set, only while the player is holding something
    const holding = isHumanTurn() && (sel.size > 0 || dragging);
    ghost.visible = holding; ghost.material.opacity = holding ? 0.85 : 0;
    if (holding) { const nx = cellX(L.flow.next.col + 1, L.cols), nz = L.tableTop + (L.flow.next.row + 0.5) * PZ; ghost.scale.set(PX * 2.4, PZ - 0.2, 1); ghost.position.set(nx - PX * 0.2, 0.035, nz); ghost.userData.pos = { x: nx - PX * 0.2, z: nz }; }
  }
  const setHasPlayed = (set) => T0ids && set.some((id) => !T0ids.has(id));
  function placeFurniture(L) {
    const th = TABLE_THEMES[tableThemeKey], h = L.rRows * PZ + 0.9, z = L.rackTop - 0.45 + h / 2;
    tray.scale.set(L.Wb - 0.2, 1, h); tray.position.set(0, 0.0, z);
    trayLip.scale.set(L.Wb - 0.2, 1, 1); trayLip.position.set(0, 0.25, z + h / 2 + 0.1);
    trayTrim.scale.set(L.Wb - 0.2, 1, 1); trayTrim.position.set(0, 0.28, L.rackTop - 0.46);
    void th;
  }
  // the pool: a little pile of face-down tiles with the number left
  const poolGroup = new THREE.Group(); scene.add(poolGroup);
  for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(bodyGeo, IVORY); m.position.set(i * 0.06, TY + i * 0.46, i * -0.04); m.scale.setScalar(0.5); m.castShadow = true; poolGroup.add(m); const f = new THREE.Mesh(faceGeo, backMat()); f.rotation.x = -Math.PI / 2; f.position.set(i * 0.06, TY + i * 0.46 + TTH * 0.25 + 0.006, i * -0.04); f.scale.setScalar(0.5); poolGroup.add(f); }
  const poolLabel = (() => {
    const cv = document.createElement("canvas"); cv.width = 128; cv.height = 64; const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthTest: false }));
    spr.userData.cv = cv; spr.scale.set(2.6, 1.3, 1); spr.renderOrder = 5; poolGroup.add(spr); return spr;
  })();
  let _poolN = -1;
  function drawPoolLabel(n) {
    if (n === _poolN) return; _poolN = n; const cv = poolLabel.userData.cv, x = cv.getContext("2d"); x.clearRect(0, 0, 128, 64);
    x.font = "800 40px 'Segoe UI',Arial,sans-serif"; x.textAlign = "center"; x.textBaseline = "middle"; x.lineWidth = 7; x.strokeStyle = "rgba(0,0,0,.75)"; x.strokeText(String(n), 64, 34); x.fillStyle = "#fff"; x.fillText(String(n), 64, 34);
    poolLabel.material.map.needsUpdate = true;
  }
  let poolPos = { x: 0, z: 0 };
  function updatePool(L) {
    const n = G ? G.pool.length : 0; drawPoolLabel(n);
    poolPos = { x: L.Wb / 2 - 2.3, z: L.aiTop + 0.55 };
    poolGroup.position.set(poolPos.x, 0, poolPos.z); poolLabel.position.set(0, 3.6, 1.1); poolGroup.visible = !!G && n > 0 && phase !== "menu";
  }

  // ── camera: frame the layout inside what the panels leave free ──────────────
  const probe = new THREE.PerspectiveCamera(40, 1, 0.1, 1000);
  const CAM_POLAR = 0.5;
  let camGoal = { d: 40, ox: 0, oy: 0 }, camNow = { d: 40, ox: 0, oy: 0 }, camInit = false;
  kernel.camera.fov = 40; kernel.camera.updateProjectionMatrix();
  function fitCameraTarget(L) {
    const w = vm.w, h = vm.h, ins = vm.ins;
    const xmin = -1 + 2 * ins.left / w, xmax = 1 - 2 * ins.right / w, ymax = 1 - 2 * ins.top / h, ymin = -1 + 2 * ins.bottom / h;
    const hx = (xmax - xmin) / 2 * 0.985, hy = (ymax - ymin) / 2 * 0.985, cx = (xmax + xmin) / 2, cy = (ymax + ymin) / 2;
    probe.aspect = w / h; probe.fov = kernel.camera.fov; probe.updateProjectionMatrix();
    const corners = [[-L.Wb / 2, -L.Db / 2], [L.Wb / 2, -L.Db / 2], [L.Wb / 2, L.Db / 2], [-L.Wb / 2, L.Db / 2]].map(([x, z]) => new THREE.Vector3(x, 0.4, z));
    const v = new THREE.Vector3();
    const fits = (D) => {
      probe.position.set(0, D * Math.cos(CAM_POLAR), D * Math.sin(CAM_POLAR)); probe.lookAt(0, 0, 0); probe.updateMatrixWorld(true);
      for (const c of corners) { v.copy(c).project(probe); if (Math.abs(v.x) > hx || Math.abs(v.y) > hy) return false; }
      return true;
    };
    let lo = 8, hi = 600;
    for (let i = 0; i < 28; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    camGoal = { d: hi, ox: -cx * w / 2, oy: cy * h / 2 };
    if (!camInit) { camNow = Object.assign({}, camGoal); camInit = true; }
  }
  function applyCamera(dt) {
    const k = reduceMotion() ? 1 : 1 - Math.exp(-dt * 6);
    camNow.d += (camGoal.d - camNow.d) * k; camNow.ox += (camGoal.ox - camNow.ox) * k; camNow.oy += (camGoal.oy - camNow.oy) * k;
    kernel.camera.position.set(0, camNow.d * Math.cos(CAM_POLAR), camNow.d * Math.sin(CAM_POLAR));
    if (orbit) { orbit.target.set(0, 0, 0); }
    kernel.camera.lookAt(0, 0, 0);
    const w = vm.w, h = vm.h;
    if (Math.abs(camNow.ox) > 0.5 || Math.abs(camNow.oy) > 0.5) kernel.camera.setViewOffset(w, h, Math.round(camNow.ox), Math.round(camNow.oy), w, h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
    spot.position.set(0, camNow.d * 0.9, 6);
  }
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: 4, maxDistance: 700, minPolarAngle: 0.05, maxPolarAngle: Math.PI * 0.49, rotateButton: "right", autoRotate: false, wasdPan: false });
  orbit.enabled = false; orbit.enableZoom = false; orbit.enablePan = false; orbit.enableRotate = false; orbit.touches = { ONE: -1, TWO: -1 };
  let _vk = "", _vt = 0;
  kernel.onUpdate((dt, time) => {
    _vt += dt;
    if (_vt > 0.12 && G) { _vt = 0; const r = readViewport(), key = r.w + "x" + r.h + ":" + r.ins.left + "," + r.ins.right + "," + r.ins.top + "," + r.ins.bottom; if (key !== _vk) { _vk = key; relayout(); } }
    applyCamera(dt);
    const kk = reduceMotion() ? 1 : 1 - Math.exp(-dt * 15), kd = reduceMotion() ? 1 : 1 - Math.exp(-dt * 30);
    for (const id in views) {
      const v = views[id]; if (!v.group.visible) continue;
      let tx = v.tx, tz = v.tz, ty = v.ty, ts = v.ts, kq = kk;
      if (v.drag) { tx = dragPos.x + (v.dox || 0); tz = dragPos.z + (v.doz || 0); ty = TY + 2.1; kq = kd; ts = 1.06; }
      else if (v.sel) { ty = TY + 0.75 + Math.sin(time * 3.2 + v.id) * 0.06; ts = ts * 1.03; }
      v.x += (tx - v.x) * kq; v.z += (tz - v.z) * kq; v.y += (ty - v.y) * kq; v.s += (ts - v.s) * kq;
      v.group.position.set(v.x, v.y, v.z); v.group.scale.set(v.s, v.s, v.s);
      const pr = v.sel ? 0.5 + 0.35 * Math.sin(time * 4.4 + v.id) : 0;
      if (v.ring.visible !== (v.sel || v.drag)) v.ring.visible = v.sel || v.drag; if (v.ring.visible) v.ring.material.opacity = v.drag ? 0.7 : 0.55 + pr * 0.4;
      if (v.hring.visible !== v.hint) v.hring.visible = v.hint; if (v.hint) v.hring.material.opacity = 0.65 + 0.3 * Math.sin(time * 5 + v.id);
    }
    if (poolGroup.visible) poolGroup.rotation.y = Math.sin(time * 0.6) * 0.04;
    if (ghost.visible) ghost.material.opacity = 0.55 + 0.3 * Math.sin(time * 4);
    if (flyTimes.length) { /* reserved for future effects */ }
  });
  const flyTimes = [];
  const settleMs = (ms) => new Promise((r) => setTimeout(r, reduceMotion() ? Math.min(ms, 60) : ms));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function allSettled(eps) { for (const id in views) { const v = views[id]; if (!v.group.visible || v.drag) continue; if (Math.abs(v.x - v.tx) > eps || Math.abs(v.z - v.tz) > eps || Math.abs(v.y - v.ty) > eps) return false; } return true; }
  async function untilSettled(maxMs) { const t0 = performance.now(); while (performance.now() - t0 < (maxMs || 1800)) { if (allSettled(0.06)) break; await sleep(40); } }

  // ── banner ──────────────────────────────────────────────────────────────────
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) {
        _bannerEl = document.createElement("div");
        Object.assign(_bannerEl.style, { position: "absolute", top: "34%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" });
        kernel.parent.appendChild(_bannerEl);
      }
      _bannerEl.style.color = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); _bannerEl.style.fontSize = "clamp(24px,5vw,50px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1"; clearTimeout(_bannerEl._t);
      _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, ms || 1000);
    } catch (e) {}
  }

  // ── the human's working turn ────────────────────────────────────────────────
  const snapW = () => ({ table: copyTable(W.table), rack: W.rack.slice() });
  function beginHumanTurn() {
    const p = me();
    T0 = { table: copyTable(G.table), rack: p.rack.slice(), melded: p.melded };
    T0ids = new Set(E.flat(T0.table));
    W = { table: copyTable(T0.table), rack: prefs.autoSort ? sortRack(T0.rack, sortMode) : T0.rack.slice() };
    undoStack = []; sel.clear(); hintPlan = null; hintShown = false; clearHintMarks(); busy = false; thinking = false;
    stats.turnPlayed = 0;
    if (G.pool.length === 0 && G.passes > 0) { /* keep going */ }
    relayout({ glide: true }); refreshUI();
    S.turn();
    if (clock.enabled) clock.start();
  }
  function evaluate() {
    const played = E.flat(W.table).filter((id) => !T0ids.has(id));
    const v = E.validateTurn(T0.table, T0.rack, W.table, W.rack, T0.melded);
    const badSets = [], sets = W.table;
    for (let i = 0; i < sets.length; i++) if (sets[i].length && !E.isValidSet(sets[i])) badSets.push(i);
    let meldPts = 0;
    if (!T0.melded) for (const s of sets) if (s.length && s.every((id) => !T0ids.has(id)) && E.isValidSet(s)) meldPts += E.setValue(s);
    const changed = played.length > 0 || W.table.length !== T0.table.length || E.sigOf(E.flat(W.table)) !== E.sigOf(E.flat(T0.table)) || JSON.stringify(W.table.map(E.sigOf).sort()) !== JSON.stringify(T0.table.map(E.sigOf).sort());
    return { v, played, badSets, meldPts, changed };
  }
  function pushUndo() { undoStack.push(snapW()); if (undoStack.length > 80) undoStack.shift(); }
  function locate(id) { if (W.rack.includes(id)) return { where: "rack" }; for (let i = 0; i < W.table.length; i++) if (W.table[i].includes(id)) return { where: "set", si: i }; return null; }
  function tidySets() {
    W.table = W.table.filter((s) => s.length > 0);
    W.table = W.table.map((s) => (E.isValidSet(s) ? E.normalizeSet(s) : s));
    if (prefs.autoSort) W.rack = sortRack(W.rack, sortMode);
  }
  /** move tiles (ids) to {type:"rack"} | {type:"set", si} | {type:"new"} — the ONE path every drag, tap and test goes through */
  function applyMove(ids, target) {
    if (!isHumanTurn() || !W) return { ok: false, reason: "not your turn" };
    ids = ids.filter((id) => locate(id));
    if (!ids.length) return { ok: false, reason: "nothing to move" };
    const melded = T0.melded;
    for (const id of ids) {
      if (T0ids.has(id)) {
        if (!melded) return { ok: false, reason: "You can't move tiles on the table until you've made your opening meld." };
        if (target.type === "rack") return { ok: false, reason: "That tile was already on the table, so it can't go back to your rack." };
      }
    }
    if (target.type === "set") {
      const dest = W.table[target.si]; if (!dest) return { ok: false, reason: "no such set" };
      if (!melded && dest.some((id) => T0ids.has(id))) return { ok: false, reason: "Make your opening meld first. You can't add to sets that are already on the table." };
    }
    // skip tiles that are already where they are going
    ids = ids.filter((id) => { const l = locate(id); if (target.type === "rack") return l.where !== "rack"; if (target.type === "set") return !(l.where === "set" && l.si === target.si); return true; });
    if (!ids.length) return { ok: false, reason: "already there", noop: true };
    pushUndo();
    const destSet = target.type === "set" ? W.table[target.si] : null;
    for (const id of ids) {
      const l = locate(id);
      if (l.where === "rack") W.rack.splice(W.rack.indexOf(id), 1); else W.table[l.si].splice(W.table[l.si].indexOf(id), 1);
    }
    if (target.type === "rack") { for (const id of ids) W.rack.push(id); }
    else if (target.type === "set") { for (const id of ids) destSet.push(id); }
    else W.table.push(ids.slice());
    tidySets();
    sel.clear(); hintShown = false; hintPlan = null; clearHintMarks();
    S.place(1); relayout(); refreshUI();
    return { ok: true, moved: ids.length };
  }
  function undo() { if (!myActive() && !(isHumanTurn() && !busy)) return; if (!undoStack.length) { ui.toast("Nothing to undo"); return; } W = undoStack.pop(); sel.clear(); clearHintMarks(); hintShown = false; S.pick(); relayout(); refreshUI(); }
  function resetTurn(silent) {
    if (!isHumanTurn() || !W) return;
    if (!undoStack.length && !evaluate().changed) { if (!silent) ui.toast("Nothing to reset"); return; }
    W = { table: copyTable(T0.table), rack: prefs.autoSort ? sortRack(T0.rack, sortMode) : T0.rack.slice() }; undoStack = []; sel.clear(); hintPlan = null; hintShown = false; clearHintMarks();
    if (!silent) S.pick(); relayout(); refreshUI();
  }
  function setSort(mode) { sortMode = mode; prefs.sort = mode; savePrefs(); if (W) { W.rack = sortRack(W.rack, mode); relayout(); } if (ui) ui.setSortMode(mode); }
  function toggleSort() { setSort(sortMode === "run" ? "group" : "run"); ui.toast("Rack sorted by " + (sortMode === "run" ? "runs (colour, then number)" : "groups (number, then colour)"), 1500); S.select(); }
  function clearHintMarks() { for (const id in views) views[id].hint = false; }

  // ── selection / tap / drag ──────────────────────────────────────────────────
  let dragging = false, drag = null, dragPos = { x: 0, z: 0 }, down = null;
  const canvas = kernel.renderer.domElement;
  canvas.style.touchAction = "none";
  const groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), new THREE.MeshBasicMaterial({ visible: false })); groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.y = TY; scene.add(groundPlane);
  function groundAt(cx, cy) { const h = kernel.raycast(cx, cy, [groundPlane]); return h.length ? { x: h[0].point.x, z: h[0].point.z } : null; }
  function pickTile(cx, cy) {
    const objs = []; for (const id in views) { const v = views[id]; if (v.group.visible && (v.up || false)) objs.push(v.group); }
    const hp = kernel.raycast(cx, cy, objs);
    for (const h of hp) { let o = h.object; while (o && o.userData.tid === undefined && o.parent) o = o.parent; if (o && o.userData.tid !== undefined) return o.userData.tid; }
    return null;
  }
  function overPool(cx, cy) { if (!poolGroup.visible) return false; const hp = kernel.raycast(cx, cy, [poolGroup]); return hp.length > 0; }
  function dropTarget(p) {
    const L = LAY; if (!L || !p) return null;
    if (p.z >= L.rackTop - 0.6) return { type: "rack" };
    if (p.z < L.tableTop - 0.2) return null;
    let best = -1, bd = 1e9;
    for (const sg of L.flow.segs) {
      const x0 = cellX(sg.c0, L.cols) - PX / 2 - 0.5, x1 = cellX(sg.c1 - 1, L.cols) + PX / 2 + 0.5, zc = L.tableTop + (sg.row + 0.5) * PZ, z0 = zc - PZ / 2 - 0.05, z1 = zc + PZ / 2 + 0.05;
      if (p.x >= x0 && p.x <= x1 && p.z >= z0 && p.z <= z1) { const d = Math.hypot(p.x - (x0 + x1) / 2, p.z - zc); if (d < bd) { bd = d; best = sg.si; } }
    }
    return best >= 0 ? { type: "set", si: best } : { type: "new" };
  }
  const selIn = (where) => [...sel].some((id) => { const l = locate(id); return l && l.where === where; });
  function setSel(id, on) { const v = views[id]; if (!v) return; v.sel = on; if (on) sel.add(id); else sel.delete(id); }
  function clearSel() { for (const id of [...sel]) setSel(id, false); sel.clear(); }
  function toastReason(r) { if (r && !/already there|nothing/.test(r)) { ui.toast(r, 2600); S.bad(); } }
  function tapTile(id) {
    const l = locate(id); if (!l) return;
    if (sel.has(id)) { setSel(id, false); S.pick(); updatePlates(LAY); refreshUI(); return; }
    if (!sel.size) { setSel(id, true); S.select(); updatePlates(LAY); refreshUI(); return; }
    if (l.where === "rack") {
      if (selIn("set")) { const r = applyMove([...sel], { type: "rack" }); clearSel(); toastReason(r.reason); relayout(); return; }   // tapping the rack puts table tiles back
      setSel(id, true); S.select(); updatePlates(LAY); refreshUI(); return;
    }
    // a table tile while something is selected: it is the target set — unless the selection came from that very set
    const fromSame = [...sel].every((sid) => { const sl = locate(sid); return sl && sl.where === "set" && sl.si === l.si; });
    if (fromSame) { setSel(id, true); S.select(); updatePlates(LAY); refreshUI(); return; }
    const r = applyMove([...sel], { type: "set", si: l.si }); clearSel(); toastReason(r.reason); relayout();
  }
  function tapGround(p, cx, cy) {
    if (!sel.size) { if (overPool(cx, cy)) humanDraw(); return; }
    const t = dropTarget(p); if (!t) { clearSel(); updatePlates(LAY); refreshUI(); return; }
    const r = applyMove([...sel], t); clearSel(); toastReason(r.reason); relayout();
  }
  canvas.addEventListener("pointerdown", (ev) => {
    if (ev.pointerType === "mouse" && ev.button !== 0) return;
    if (!myActive()) { down = null; return; }
    if (ui) ui.closePop();
    const id = pickTile(ev.clientX, ev.clientY);
    down = { id, x: ev.clientX, y: ev.clientY, pid: ev.pointerId, t: performance.now() };
    try { canvas.setPointerCapture(ev.pointerId); } catch (e) {}
    S.unlock();
  });
  canvas.addEventListener("pointermove", (ev) => {
    if (down && down.pid === ev.pointerId && down.id != null && !dragging && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 8 && myActive() && locate(down.id)) beginDrag(down.id, ev);
    if (dragging) { const p = groundAt(ev.clientX, ev.clientY); if (p) { dragPos = p; const t = dropTarget(p), hs = t && t.type === "set" ? t.si : -1; if (hs !== hotSet) { hotSet = hs; updatePlates(LAY); } } }
    else if (ev.pointerType === "mouse" && myActive()) { const over = pickTile(ev.clientX, ev.clientY) != null || overPool(ev.clientX, ev.clientY); canvas.style.cursor = over ? "pointer" : ""; }
  });
  function beginDrag(id, ev) {
    const group = sel.has(id) && sel.size > 1 ? [...sel] : [id];
    drag = { ids: group }; dragging = true; S.pick();
    const p = groundAt(ev.clientX, ev.clientY) || { x: 0, z: 0 }; dragPos = p;
    group.forEach((gid, i) => { const v = views[gid]; v.drag = true; v.dox = (i - (group.length - 1) / 2) * 0.55 * (group.length > 1 ? 1 : 0); v.doz = (i % 2) * 0.2; });
    updatePlates(LAY);
  }
  function endDrag(ev, cancel) {
    const ids = drag.ids, p = groundAt(ev.clientX, ev.clientY) || dragPos;
    for (const gid of ids) { const v = views[gid]; if (v) { v.drag = false; v.dox = 0; v.doz = 0; } }
    dragging = false; drag = null; hotSet = -1;
    if (!cancel) { const t = dropTarget(p); if (t) { const r = applyMove(ids, t); if (!r.ok) toastReason(r.reason); clearSel(); } }
    relayout(); refreshUI();
  }
  canvas.addEventListener("pointerup", (ev) => {
    if (!down || down.pid !== ev.pointerId) return;
    const d = down; down = null; try { canvas.releasePointerCapture(ev.pointerId); } catch (e) {}
    if (dragging) { endDrag(ev, false); return; }
    if (!myActive()) return;
    if (Math.hypot(ev.clientX - d.x, ev.clientY - d.y) > 12) return;
    if (d.id != null && locate(d.id)) tapTile(d.id); else tapGround(groundAt(ev.clientX, ev.clientY), ev.clientX, ev.clientY);
  });
  canvas.addEventListener("pointercancel", (ev) => { if (dragging) endDrag(ev, true); down = null; });

  // ── the human's actions ─────────────────────────────────────────────────────
  function commitHumanTurn() {
    if (!isHumanTurn() || busy || !W) return false;
    const ev = evaluate();
    if (!ev.v.ok) { ui.toast(ev.v.error || "That isn't a legal turn yet.", 2800); S.bad(); return false; }
    clock.stop(); clearSel(); busy = true;
    const p = me(), playedN = ev.played.length, v = ev.v;
    // achievements, judged on the turn as it stands
    const newSets = W.table.filter((s) => s.length && s.every((id) => !T0ids.has(id)));
    const kinds = newSets.map((s) => E.setKind(s));
    if (!T0.melded) award("first_meld");
    if (kinds.includes("run")) award("first_run");
    if (kinds.includes("group")) award("first_group");
    if (ev.played.some((id) => TILES[id].joker)) award("wild_card");
    if (playedN >= 5) award("big_turn");
    if (playedN >= 8) award("play_8");
    if (v.jokerSwaps >= 1) award("swap_joker");
    if (T0.melded && rearranged(T0.table, W.table)) award("rearrange_table");
    stats.lastTurnPlayed = playedN;
    // apply
    G.table = W.table.map((s) => E.normalizeSet(s)); p.rack = W.rack.slice(); p.melded = true; G.passes = 0;
    addLog(0, "played " + playedN + " tile" + (playedN === 1 ? "" : "s") + (v.meldPoints ? " (" + v.meldPoints + " points)" : ""));
    W = null; T0ids = null; undoStack = [];
    if (kinds.length || playedN) S.meld(); else S.place();
    relayout(); refreshUI();
    if (p.rack.length === 0) { finishGame(0, "empty"); return true; }
    nextTurn();
    return true;
  }
  function rearranged(t0, t1) {
    const orig = {}; t0.forEach((s, i) => s.forEach((id) => { orig[id] = i; }));
    for (const s of t1) { const o = new Set(); s.forEach((id) => { if (orig[id] !== undefined) o.add(orig[id]); }); if (o.size >= 2) return true; }
    const dest = {}; t1.forEach((s, i) => s.forEach((id) => { dest[id] = i; }));
    for (const s of t0) { const d = new Set(s.map((id) => dest[id])); if (d.size >= 2) return true; }
    return false;
  }
  async function humanDraw(forced) {
    if (!isHumanTurn() || busy || thinking || !W) return;
    if (!forced) {
      const ev = evaluate();
      if (ev.changed || undoStack.length) {
        if (!(await ui.confirm({ title: "Draw instead?", text: "Your moves this turn will be put back and you will draw a tile.", ok: "Draw", cancel: "Keep playing", okTone: "pri" }))) return;
        if (!isHumanTurn()) return;
      }
    }
    clock.stop(); clearSel(); busy = true;
    resetTurn(true);
    const p = me();
    if (G.pool.length) {
      const id = G.pool.shift(); p.rack.push(id); W.rack = prefs.autoSort ? sortRack(p.rack, sortMode) : p.rack.slice(); G.passes = 0;
      if (T0.melded && stats) stats.drawsAfterMeld++;
      const v = viewOf(id); v.x = poolPos.x; v.z = poolPos.z; v.y = TY + 1.5; v.s = 0.5; v.born = true; setFace(v, true);
      S.draw(); addLog(0, "drew a tile");
      T0.rack = p.rack.slice();
      relayout(); refreshUI(); await untilSettled(900); await sleep(260);
    } else { G.passes++; addLog(0, "passed (the pool is empty)"); ui.toast("The pool is empty — you pass", 1600); await sleep(400); }
    W = null; T0ids = null; busy = false;
    if (G.pool.length === 0 && G.passes >= G.players.length) { finishGame(-1, "blocked"); return; }
    nextTurn();
  }
  async function timeUp() {
    if (!isHumanTurn() || busy) return;
    ui.toast("Time's up — your moves are put back and you draw", 2200);
    await humanDraw(true);
  }
  async function showHint() {
    if (!myActive() || !W) return;
    if (hintShown && hintPlan && hintPlan.play) {   // second press: place it
      pushUndo(); W = { table: copyTable(hintPlan.table), rack: T0.rack.filter((id) => !hintPlan.played.includes(id)) };
      W.table = W.table.map((s) => (E.isValidSet(s) ? E.normalizeSet(s) : s)); if (prefs.autoSort) W.rack = sortRack(W.rack, sortMode);
      hintShown = false; hintPlan = null; clearHintMarks(); sel.clear(); S.meld(); relayout(); refreshUI(); ui.toast("Placed. Press End turn when you are happy with it.", 2400); return;
    }
    ui.toast("Looking for the best play…", 4000); thinking = true; refreshUI();
    const serial = gameSerial, tok = ++aiToken;
    const plan = await engine.plan({ table: T0.table, rack: T0.rack, melded: T0.melded, level: "expert", seed: 7 });
    thinking = false;
    if (serial !== gameSerial || tok !== aiToken || !isHumanTurn()) return;
    refreshUI();
    if (!plan || !plan.play) { ui.toast("No play found — draw a tile.", 2600); return; }
    hintPlan = plan; hintShown = true; clearHintMarks();
    resetTurn(true);
    for (const id of plan.played) if (views[id]) views[id].hint = true;
    ui.toast("Try playing " + plan.played.length + " tile" + (plan.played.length === 1 ? "" : "s") + " (" + plan.points + " points). Press Hint again to place them.", 4200);
  }

  // ── computers ───────────────────────────────────────────────────────────────
  function addLog(pi, text) { log.push({ who: G.players[pi].name, text }); if (log.length > 60) log.shift(); if (ui) ui.setLog(log); }
  async function aiTurn() {
    if (phase !== "playing" || !G) return;
    const pi = G.turn, p = G.players[pi], serial = gameSerial, token = ++aiToken;
    thinking = true; refreshUI();
    const t0 = performance.now();
    const plan = await engine.plan({ table: G.table, rack: p.rack, melded: p.melded, level: p.level, seed: ((Math.random() * 1e9) | 0) + 1 });
    if (plan === undefined || serial !== gameSerial || token !== aiToken || phase !== "playing") return;
    const rest = 800 - (performance.now() - t0); if (rest > 0) await sleep(rest);
    if (serial !== gameSerial || token !== aiToken || phase !== "playing") return;
    thinking = false;
    let ok = false;
    if (plan && plan.play) {
      const played = new Set(plan.played), newRack = p.rack.filter((id) => !played.has(id));
      const chk = E.validateTurn(G.table, p.rack, plan.table, newRack, p.melded);
      if (chk.ok) {
        ok = true;
        busy = true;
        G.table = plan.table.map((s) => E.normalizeSet(s)); p.rack = newRack; p.melded = true; G.passes = 0;
        addLog(pi, "played " + plan.played.length + " tile" + (plan.played.length === 1 ? "" : "s") + (chk.meldPoints ? " (" + chk.meldPoints + " points)" : ""));
        S.meld(); relayout({ glide: true }); refreshUI();
        ui.toast(p.name + " played " + plan.played.length + " tile" + (plan.played.length === 1 ? "" : "s"), 1800);
        await untilSettled(1400); await sleep(420);
        busy = false;
        if (serial !== gameSerial || phase !== "playing") return;
        if (p.rack.length === 0) { finishGame(pi, "empty"); return; }
      }
    }
    if (!ok) {
      if (G.pool.length) {
        const id = G.pool.shift(); p.rack.push(id); G.passes = 0;
        const v = viewOf(id); v.x = poolPos.x; v.z = poolPos.z; v.y = TY + 1.2; v.s = 0.5; v.born = true; setFace(v, false);
        S.draw(); addLog(pi, "drew a tile"); relayout({ glide: true }); refreshUI(); await sleep(520);
      } else { G.passes++; addLog(pi, "passed (the pool is empty)"); await sleep(300); }
      if (serial !== gameSerial || phase !== "playing") return;
      if (G.pool.length === 0 && G.passes >= G.players.length) { finishGame(-1, "blocked"); return; }
    }
    nextTurn();
  }
  function nextTurn() {
    if (phase !== "playing") return;
    G.turn = (G.turn + 1) % G.players.length; busy = false; thinking = false;
    if (G.turn === 0) beginHumanTurn(); else { relayout(); refreshUI(); setTimeout(() => { if (phase === "playing" && G.turn !== 0) aiTurn(); }, 120); }
  }

  // ── game end ────────────────────────────────────────────────────────────────
  function finishGame(winner, why, resigned) {
    if (phase === "ended") return;
    phase = "ended"; busy = false; thinking = false; aiToken++; engine.cancel(); clock.stop(); clearSel(); hintShown = false; clearHintMarks();
    if (W) { resetTurn(true); W = null; }
    const racks = G.players.map((p) => p.rack);
    if (why === "blocked") winner = E.blockedWinner(racks);
    const scores = E.scoreGame(racks, winner);
    const win = winner === 0;
    G.players.forEach((p, i) => { session.totals[i] += scores[i]; });
    gameResult = { winner, scores, why, resigned: !!resigned };
    if (win) {
      award("first_win"); const w = ach.bump("wins"); if (!(testDriven && !achTest)) { if (w >= 10) award("wins_10"); if (w >= 50) award("wins_50"); }
      const rank = LEVELS_UI.findIndex((l) => l.key === aiLevelKey);
      if (rank >= 1) award("win_casual"); if (rank >= 2) award("win_sharp"); if (rank >= 3) award("win_expert");
      const clean = stats.drawsAfterMeld === 0 && me().melded;
      if (clean) award("win_no_draw"); if (clean && rank >= 3) award("expert_clean");
      if (why === "empty" && stats.lastTurnPlayed >= 10) award("huge_finish");
    }
    try { S.end(win); } catch (e) {}
    banner(winner < 0 ? "DRAW" : win ? "YOU WIN" : (G.players[winner].name.toUpperCase() + " WINS"), winner < 0 ? 0xe6c565 : win ? 0x58d68d : 0xff6b57, 1000);
    relayout(); refreshUI();
    const serial = gameSerial;
    setTimeout(() => { if (serial === gameSerial) endScreen(); }, 1150);
  }
  function endScreen() {
    if (phase !== "ended" || !ui) return;
    const r = gameResult, win = r.winner === 0;
    const title = r.winner < 0 ? "Draw" : win ? "You win!" : G.players[r.winner].name + " wins";
    const reason = r.resigned ? "You resigned." : r.why === "empty" ? (win ? "You played your last tile." : G.players[r.winner].name + " played the last tile.") : (r.winner < 0 ? "Nobody can play and the racks are level." : "Nobody can play. The lowest rack wins.");
    const rows = G.players.map((p, i) => ({ name: p.name, left: E.rackValue(p.rack), delta: r.scores[i], total: session.totals[i], me: i === 0 }));
    ui.showResult({ kind: r.winner < 0 ? "draw" : win ? "win" : "loss", title, text: reason + " Points left in each rack are counted against it.", rows, buttons: [{ id: "rematch", label: "Rematch", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review table" }] })
      .then((id) => { if (id === "rematch") rematch(); else if (id === "new") goMenu(); });
  }
  async function resign() {
    if (phase !== "playing") return;
    if (!(await ui.confirm({ title: "Resign this game?", text: "You forfeit and the best computer rack wins.", ok: "Resign", cancel: "Keep playing" }))) return;
    if (phase !== "playing") return;
    let best = 1, bv = 1e9; G.players.forEach((p, i) => { if (i && E.rackValue(p.rack) < bv) { bv = E.rackValue(p.rack); best = i; } });
    finishGame(best, "empty", true);
  }

  // ── lifecycle ───────────────────────────────────────────────────────────────
  function newGameState(nOpp, level, rng) {
    const n = nOpp + 1, d = E.deal(n, rng || Math.random);
    const players = [];
    for (let i = 0; i < n; i++) players.push({ name: SEATS[i].name, initial: SEATS[i].initial, color: SEATS[i].color, ai: i > 0, level: i > 0 ? level : null, rack: d.racks[i], melded: false });
    return { players, table: [], pool: d.pool, turn: 0, passes: 0 };
  }
  function beginGame(o) {
    o = o || {};
    phase = "playing"; busy = false; thinking = false; ++gameSerial; aiToken++; engine.cancel(); clock.stop(); gameResult = null; hintPlan = null; hintShown = false; clearSel();
    clearViews(); camInit = false; colsNow = 0; log = []; W = null; T0 = null;
    const nOpp = o.opponents != null ? o.opponents : prefs.opponents;
    if (session.n !== nOpp + 1) { session.n = nOpp + 1; session.totals = [0, 0, 0, 0]; }
    G = newGameState(nOpp, aiLevelKey, o.rng || (testRand ? testRand : null));
    stats = { drawsAfterMeld: 0, lastTurnPlayed: 0, turnPlayed: 0 };
    clock.configure(prefs.timer | 0);
    ui.closeModal(); ui.show(); ui.setLog(log); ui.setSortMode(sortMode);
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const _arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", _arm); window.removeEventListener("keydown", _arm); }; window.addEventListener("pointerdown", _arm); window.addEventListener("keydown", _arm); } catch (e) {}
    relayout(); refreshUI(); S.shuffle(); S.unlock();
    setTimeout(() => { if (phase === "playing" && G && G.turn === 0 && !W) beginHumanTurn(); }, o.fast ? 0 : 500);
  }
  function rematch() { if (shell) shell.phase = "playing"; beginGame(); }
  function goMenu() {
    ++gameSerial; aiToken++; engine.cancel(); clock.stop(); busy = false; thinking = false; phase = "menu"; W = null; clearSel(); hintShown = false;
    ui.closeModal(); ui.hide(); ui.setTimer(null);
    menuScene();
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }
  function menuScene() {
    clearViews(); camInit = false; colsNow = 0;
    const rng = E.mulberry32(20261204), d = E.deal(2, rng);
    G = { players: [{ name: "You", initial: "Y", color: SEATS[0].color, rack: d.racks[0], melded: true }, { name: "Ana", initial: "A", color: SEATS[1].color, rack: d.racks[1], melded: true }], table: [], pool: d.pool, turn: 0, passes: 0 };
    const pick = (c, n) => { const i = d.pool.findIndex((id) => !TILES[id].joker && TILES[id].c === c && TILES[id].n === n); return i >= 0 ? d.pool.splice(i, 1)[0] : null; };
    const sets = [[pick(1, 4), pick(1, 5), pick(1, 6), pick(1, 7)], [pick(0, 9), pick(2, 9), pick(3, 9)], [pick(0, 2), pick(0, 3), pick(0, 4)]].filter((s) => s.every((x) => x !== null));
    G.table = sets; phase = "menu"; relayout();
  }

  // ── UI refresh ──────────────────────────────────────────────────────────────
  function refreshUI() {
    if (!ui || !G) return;
    const players = G.players.map((p, i) => ({ name: p.name, initial: p.initial, color: p.color, tiles: p.rack.length, active: phase === "playing" && G.turn === i, sub: i === 0 ? (p.melded ? "melded" : "needs a 30-point meld") : levelByKey(p.level).label + (p.melded ? " · melded" : "") + (session.n === G.players.length && session.totals[i] ? " · " + (session.totals[i] > 0 ? "+" : "") + session.totals[i] : "") }));
    if (session.n === G.players.length && session.totals[0]) players[0].sub += " · " + (session.totals[0] > 0 ? "+" : "") + session.totals[0];
    ui.setPlayers(players);
    const aiNames = G.players.slice(1).map((p) => p.name + " " + p.rack.length).join(" · ");
    let tone = "you", text = "", sub = "Pool " + G.pool.length + " · " + aiNames, warn = false;
    const human = isHumanTurn() && W;
    let ev = null; if (human) ev = evaluate();
    if (phase === "ended") { tone = "over"; const r = gameResult; text = !r || r.winner < 0 ? "Game over" : r.winner === 0 ? "You win" : G.players[r.winner].name + " wins"; }
    else if (phase === "menu") { text = ""; }
    else if (thinking && G.turn !== 0) { tone = "think"; text = G.players[G.turn].name + " is thinking…"; }
    else if (thinking) { tone = "think"; text = "Looking for a play…"; }
    else if (G.turn !== 0) { tone = "opp"; text = G.players[G.turn].name + "'s turn"; }
    else if (human) {
      text = "Your turn";
      if (ev.v.ok) { text = "Ready — end your turn"; sub = ev.played.length + " tile" + (ev.played.length === 1 ? "" : "s") + " played · " + sub; }
      else if (ev.changed) { sub = ev.badSets.length ? (ev.badSets.length === 1 ? "One set is not valid yet" : ev.badSets.length + " sets are not valid yet") + " — fix the red ones or reset" : (ev.v.error || sub); warn = true; }
      else if (!T0.melded) sub = "Lay down sets worth 30+ to open · " + sub;
      else sub = "Play tiles, or draw · " + sub;
    }
    ui.setStatus({ tone, text, sub, warn });
    // the opening-meld / validity chip
    if (human) {
      if (!T0.melded) {
        const pts = ev.meldPts, tone2 = pts >= 30 && !ev.badSets.length ? "ok" : (pts > 0 ? "warn" : "warn");
        ui.setMeld({ text: "Opening meld " + pts + " / 30", sub: pts >= 30 ? (ev.badSets.length ? "fix the red sets" : "good to go") : "from your rack only", tone: tone2 });
      } else if (ev.badSets.length) ui.setMeld({ text: ev.badSets.length + " set" + (ev.badSets.length === 1 ? "" : "s") + " not valid", sub: "highlighted in red", tone: "bad" });
      else if (ev.v.ok) ui.setMeld({ text: "All sets valid", sub: ev.played.length + " tile" + (ev.played.length === 1 ? "" : "s") + " from your rack", tone: "ok" });
      else ui.setMeld(null);
    } else ui.setMeld(null);
    const idle = human && !busy && !thinking;
    ui.setActions({ end: !!(idle && ev && ev.v.ok), endPulse: !!(idle && ev && ev.v.ok), draw: !!idle, drawText: G.pool.length ? "DRAW" : "PASS" });
    ui.setEnabled({ undo: !!(idle && undoStack.length), reset: !!(idle && ev && (ev.changed || undoStack.length)), hint: !!idle, sort: !!human, resign: phase === "playing", new: true });
    ui.setSortMode(sortMode);
    ui.setBadge("ach", 0);
  }

  // ── keyboard ────────────────────────────────────────────────────────────────
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || phase !== "playing") return;
    if (shell && shell.phase === "paused") return;
    if (ui && ui.hasModal()) return;
    const k = (e.key || "").toLowerCase();
    if (k === "enter" && isHumanTurn() && !busy) { e.preventDefault(); commitHumanTurn(); }
    else if (k === "z" || k === "u") undo(); else if (k === "r") resetTurn(); else if (k === "h") showHint(); else if (k === "s") toggleSort(); else if (k === "d") humanDraw();
    else if (k === "escape") clearSel();
  });
  async function onUIAction(act) {
    switch (act) {
      case "undo": undo(); break;
      case "reset": resetTurn(); break;
      case "hint": showHint(); break;
      case "sort": toggleSort(); break;
      case "draw": humanDraw(); break;
      case "end": commitHumanTurn(); break;
      case "ach": ach.openPanel(); break;
      case "resign": resign(); break;
      case "new":
        if (phase !== "playing" || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu();
        break;
    }
  }

  // ── build the UI, the table, the shell ──────────────────────────────────────
  ui = createRummikubUI({
    parent: kernel.parent, themes: TABLE_THEMES, themeOrder: TABLE_THEME_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { action: onUIAction, theme: (id) => applyTheme(id, true), pref: (k, v) => { savePrefs(); if (k === "shapes") { refreshFaces(); relayout(); } else if (k === "autoSort") { if (W) { W.rack = v ? sortRack(W.rack, sortMode) : W.rack; relayout(); } } else if (k === "markPlayed") refreshMarks(); else { relayout(); refreshUI(); } } },
  });
  function refreshMarks() { for (const id in views) views[id].mark.visible = false; }
  kernel.onUpdate(() => { if (!G) return; const on = prefs.markPlayed && isHumanTurn() && T0ids; for (const id in views) { const v = views[id], want = !!(on && v.up && v.group.visible && !T0ids.has(+id) && W && locate(+id) && locate(+id).where === "set"); if (v.mark.visible !== want) v.mark.visible = want; } });
  applyTheme(tableThemeKey, false);
  menuScene();

  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent,
      title: content.title || "Rummikub",
      tagline: content.tagline || "Runs, groups, and a calm race to an empty rack.",
      music: null,
      difficulties: LEVELS_UI.map((l) => l.label),
      defaultDifficulty: levelByKey(prefs.level).label,
      howTo: [
        { h: "GOAL", p: "Be the first to play every tile from your rack onto the table. When someone goes out, the tiles left in the other racks are counted against them (joker = 30)." },
        { h: "SETS", p: "A <b>group</b> is 3 or 4 tiles of the same number in different colours. A <b>run</b> is 3 or more tiles of one colour in a row (1 to 13, no wrapping). A <b>joker</b> can stand for any tile." },
        { h: "MOVING TILES", p: "<b>Drag</b> a tile onto a set, onto the empty felt (a new set) or back to your rack. Or <b>tap</b> a tile (it lifts), then tap where it goes: a set, the empty felt, or your rack. Tap several rack tiles to move them together. Sets glow <b>red</b> until they are valid." },
        { h: "OPENING MELD", p: "Your first play must add up to at least <b>30 points</b> using only tiles from your rack. Until then you cannot touch the sets on the table. A joker counts as the tile it stands for." },
        { h: "REARRANGING", p: "Once you have opened you may split, merge and rearrange every set on the table, as long as every set is valid at the end of your turn and you played at least one tile from your rack. Table tiles can't go back to your rack." },
        { h: "JOKERS", p: "You can take a joker off the table if you replace it with the tile it stood for from your rack, and you must use that joker again in the same turn." },
        { h: "DRAW", p: "Can't or don't want to play? Press <b>Draw</b> to put your moves back and take a tile from the pool. <b>End turn</b> lights up only when your turn is legal." },
        { h: "TOOLS", p: "<b>Undo</b> (Z), <b>Reset turn</b> (R), <b>Sort</b> (S) by runs or by groups, <b>Hint</b> (H) shows the biggest play it can find, press it again to place it. Enter ends your turn, D draws." },
      ],
      onPlay: (d) => { setAIDifficulty(d); beginGame(); },
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} clock.pause(); },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clock.resume(); },
      onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
    });
    const mk = (tag, css, html) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; };
    const CHIP = "font:bold 13px 'Segoe UI',system-ui,monospace;padding:9px 16px;cursor:pointer;min-width:104px;letter-spacing:1px;border-radius:7px;color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c;transition:transform .08s";
    const _origMenu = shell.menu.bind(shell);
    shell.menu = function () {
      _origMenu();
      try {
        if (shell.phase !== "menu" || !shell.ov) return;
        const ov = shell.ov;
        ov.style.overflowY = "auto"; ov.style.justifyContent = "flex-start"; ov.style.padding = "10px 0 60px"; ov.style.gap = "9px";
        if (ov.firstChild) { ov.firstChild.style.marginTop = "auto"; const tt = ov.firstChild.firstChild; if (tt && tt.style) tt.style.fontSize = "clamp(38px,6vw,64px)"; }
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => {
            const lv = LEVELS_UI.find((l) => l.label === b.dataset.diff); if (!lv) return;
            b.style.minWidth = "128px"; b.style.padding = "8px 12px";
            b.innerHTML = lv.label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.5px;opacity:.62;margin-top:2px">${lv.cap}</div>`;
          });
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          const group = (label, items, getter, setter, minW) => {
            sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", label));
            const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
            const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = String(b.dataset.v) === String(getter()) ? "2px solid #7CFC9A" : "none"; });
            items.forEach(([v, text, aria]) => { const b = mk("button", CHIP + (minW ? ";min-width:" + minW + "px;padding:9px 12px" : ""), text); b.dataset.v = v; b.setAttribute("aria-label", aria || text); b.onclick = () => { setter(v); savePrefs(); mark(); }; r.appendChild(b); });
            mark(); sec.appendChild(r);
          };
          group("COMPUTER PLAYERS", [[1, "1 opponent", "Play against one computer"], [2, "2 opponents", "Play against two computers"], [3, "3 opponents", "Play against three computers"]], () => prefs.opponents, (v) => { prefs.opponents = +v; }, 110);
          group("TURN TIMER", [[0, "No timer", "No turn timer"], [60, "60 s", "60 seconds per turn"], [90, "90 s", "90 seconds per turn"], [120, "2 min", "2 minutes per turn"]], () => prefs.timer | 0, (v) => { prefs.timer = +v; }, 84);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TABLE"));
          const tRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw");
          const nameEl = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", TABLE_THEMES[tableThemeKey].name);
          const markT = () => Array.prototype.forEach.call(tRow.children, (c) => { c.style.borderColor = c.dataset.theme === tableThemeKey ? "#fff" : "transparent"; });
          TABLE_THEME_ORDER.forEach((id) => {
            const th = TABLE_THEMES[id];
            const c = mk("button", "width:min(40px,10.4vw);height:min(40px,10.4vw);border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th));
            c.title = th.name; c.dataset.theme = id; c.setAttribute("aria-label", th.name + " table");
            c.onclick = () => { applyTheme(id, true); nameEl.textContent = th.name; markT(); }; tRow.appendChild(c);
          });
          markT(); sec.appendChild(tRow); sec.appendChild(nameEl);
          const achBtn = mk("button", CHIP + ";margin-top:10px;min-width:200px", "\u{1F3C6}  ACHIEVEMENTS  " + ach.count + " / " + ach.total);
          achBtn.setAttribute("aria-label", "Achievements"); achBtn.onclick = () => ach.openPanel(); sec.appendChild(achBtn);
          row.parentNode.insertBefore(sec, row.nextSibling);
        }
        if (ov.lastChild) ov.lastChild.style.marginBottom = "auto";
      } catch (e) { /* additive — never block the menu */ }
    };
    const _origPause = shell.pause.bind(shell);
    shell.pause = function () {
      _origPause();
      try {
        if (shell.phase !== "paused" || !shell.ov) return;
        const b = shell._smallBtn("ACHIEVEMENTS  " + ach.count + " / " + ach.total, () => ach.openPanel());
        b.setAttribute("aria-label", "Achievements");
        const btns = shell.ov.querySelectorAll("button"), settings = Array.prototype.find.call(btns, (x) => /SETTINGS/.test(x.textContent));
        if (settings && settings.parentNode) settings.parentNode.insertBefore(b, settings.nextSibling); else shell.ov.appendChild(b);
      } catch (e) { /* additive */ }
    };
    shell.start();
    if (shell.phase === "menu") shell.menu();
  } else { beginGame(); }

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,14,20,.76);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => {
      if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) {
        fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999;
        const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") +
          "\ntiles " + Object.keys(views).length + "  cols " + colsNow + "  tile ~" + (LAY ? Math.round(LAY.tilePx) : "?") + "px\nengine " + (engine.usingWorker ? "worker" : "idle/fallback") + "\npool " + (G ? G.pool.length : 0) + "  turn " + (G ? G.turn : "-");
      }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__RUMMIKUB_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks (verification only — they never award achievements unless a test enables it) ──
  const codeOf = (id) => labelOf(id);
  const idsFrom = (xs) => xs.map((x) => (typeof x === "number" ? x : (() => { const all = idOf(x); const free = all.find((id) => !!locate(id)) ?? all[0]; return free; })()));
  function px(wx, wz) { const v = new THREE.Vector3(wx, TY, wz).project(kernel.camera), r = canvas.getBoundingClientRect(); return { x: r.left + (v.x + 1) / 2 * r.width, y: r.top + (1 - v.y) / 2 * r.height }; }
  const controller = {
    __test: {
      music: () => music.state(),
      start: (o) => { testDriven = true; if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } testRand = o && o.seed ? E.mulberry32(o.seed) : null; if (o && o.level) setAIDifficulty(o.level); if (o && o.timer != null) prefs.timer = o.timer; beginGame({ opponents: o && o.opponents != null ? o.opponents : undefined, rng: testRand, fast: true }); return true; },
      state: () => ({ phase, turn: G ? G.turn : -1, busy, thinking, cols: colsNow, tilePx: LAY ? Math.round(LAY.tilePx) : 0, pool: G ? G.pool.length : 0, table: G ? G.table.length : 0,
        racks: G ? G.players.map((p) => p.rack.length) : [], melded: G ? G.players.map((p) => p.melded) : [], sel: [...sel], human: !!W, canEnd: !!(W && evaluate().v.ok), hintShown,
        working: W ? { table: W.table.map((s) => s.map(codeOf)), rack: W.rack.length } : null, total: G ? G.pool.length + G.players.reduce((a, p) => a + p.rack.length, 0) + E.flat(G.table).length + (W ? 0 : 0) : 0, result: gameResult && { winner: gameResult.winner, scores: gameResult.scores, why: gameResult.why } }),
      hand: () => (W ? W.rack : me().rack).map(codeOf),
      rackIds: () => (W ? W.rack : me().rack).map((id) => ({ id, label: codeOf(id) })),
      tableSets: () => (W ? W.table : G.table).map((s) => s.map(codeOf)),
      tableIds: () => (W ? W.table : G.table).map((s) => s.slice()),
      eval: () => { if (!W) return null; const e = evaluate(); return { ok: e.v.ok, error: e.v.error || null, played: e.played.length, bad: e.badSets, meldPts: e.meldPts, changed: e.changed }; },
      // deterministic positions: {rack:["R5",..], table:[["R1","R2","R3"],..], opp:[["B1",..]], melded:bool, pool:n, oppMelded:bool}
      setPosition: (o) => {
        testDriven = true; const used = new Set(), take = (code) => { const all = idOf(code), id = all.find((x) => !used.has(x)); if (id === undefined) throw new Error("no tile " + code); used.add(id); return id; };
        if (phase !== "playing" || !G) { if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } beginGame({ opponents: (o.opp ? o.opp.length : 1), fast: true }); }
        ++gameSerial; aiToken++; engine.cancel(); thinking = false; busy = false;
        const table = (o.table || []).map((s) => s.map(take)), rack = (o.rack || []).map(take);
        const opp = (o.opp || G.players.slice(1).map((p) => p.rack.map(labelOf))).map((r) => r.map(take));
        const rest = E.newDeck().filter((id) => !used.has(id)); E.shuffle(rest, E.mulberry32(5));
        G.table = table; G.players[0].rack = rack; G.players[0].melded = !!o.melded; G.turn = 0; G.passes = 0;
        for (let i = 1; i < G.players.length; i++) { G.players[i].rack = opp[i - 1] || []; G.players[i].melded = !!o.oppMelded; }
        G.pool = rest.slice(0, o.pool != null ? o.pool : rest.length); phase = "playing";
        clearViews(); colsNow = 0; camInit = false; W = null; beginHumanTurn(); return true;
      },
      px: (code) => { const id = typeof code === "number" ? code : (W ? [...W.rack, ...E.flat(W.table)] : []).find((i) => labelOf(i) === code); const v = views[id]; if (!v) return null; const p = px(v.x, v.z); return { id, x: p.x, y: p.y }; },
      pxAll: () => Object.keys(views).filter((id) => views[id].group.visible && views[id].up).map((id) => { const v = views[id], p = px(v.x, v.z), pe = px(v.x + TW / 2 * v.s, v.z); return { id: +id, label: labelOf(+id), x: p.x, y: p.y, hw: Math.abs(pe.x - p.x), settled: Math.abs(v.x - v.tx) < 0.06 && Math.abs(v.z - v.tz) < 0.06 }; }),
      pxZone: (name) => { const L = LAY; if (name === "rack") return px(0, L.rackTop + L.rRows * PZ / 2); if (name === "empty") { const nx = cellX(L.flow.next.col + 1, L.cols), nz = L.tableTop + (L.flow.next.row + 0.5) * PZ; return px(nx, nz); } if (name === "pool") return px(poolPos.x, poolPos.z); return null; },
      pxSet: (si) => { const seg = LAY.flow.segs.find((s) => s.si === si); if (!seg) return null; return px(cellX((seg.c0 + seg.c1 - 1) / 2, LAY.cols), LAY.tableTop + (seg.row + 0.5) * PZ); },
      move: (ids, target) => { const r = applyMove(idsFrom(ids), target); relayout(); return r; },
      tap: (x) => { const id = typeof x === "number" ? x : [...W.rack, ...E.flat(W.table)].find((i) => labelOf(i) === x); tapTile(id); return [...sel]; },
      tapEmpty: () => { tapGround({ x: 0, z: LAY.tableTop + 1 }, 0, 0); return true; },
      endTurn: () => commitHumanTurn(), draw: () => humanDraw(true), undo, reset: () => resetTurn(), hint: showHint, sort: toggleSort,
      timeUp: () => timeUp(),
      applyPlanNow: (level) => { const pl = E.planTurn(T0.table, T0.rack, T0.melded, level || "expert", Math.random); if (!pl.play) return false; W = { table: copyTable(pl.table), rack: T0.rack.filter((id) => !pl.played.includes(id)) }; tidySets(); relayout(); refreshUI(); return pl.played.length; },
      // let the engine play the human's seat through the real commit path (end-to-end soak)
      autoHuman: async (level, maxTurns) => {
        testDriven = true; let n = 0;
        while (phase === "playing" && n < (maxTurns || 400)) {
          if (!(G.turn === 0 && W && !busy && !thinking)) { await sleep(60); continue; }
          const pl = E.planTurn(T0.table, T0.rack, T0.melded, level || "expert", Math.random);
          if (pl.play) { W = { table: copyTable(pl.table), rack: T0.rack.filter((id) => !pl.played.includes(id)) }; tidySets(); relayout(); refreshUI(); await sleep(30); commitHumanTurn(); } else await humanDraw(true);
          n++; await sleep(40);
        }
        return { turns: n, phase, result: gameResult && { winner: gameResult.winner, scores: gameResult.scores, why: gameResult.why } };
      },
      engineMode: () => (engine.usingWorker ? "worker" : "other"),
      setSkill: (s) => { setAIDifficulty(s); return aiLevelKey; },
      setPrefs: (o) => { Object.assign(prefs, o); savePrefs(); refreshFaces(); relayout(); refreshUI(); return prefs; },
      insets: () => ui.insets(), layout: () => LAY && { cols: LAY.cols, tRows: LAY.tRows, rRows: LAY.rRows, Wb: LAY.Wb, Db: LAY.Db, tilePx: LAY.tilePx, camD: camNow.d },
      ach: {
        list: () => ach.list().map((a) => ({ slug: a.slug, tier: a.tier, earned: a.earned })),
        has: (slug) => ach.has(slug),
        enable: (on) => { achTest = !!on; return achTest; },
        unlock: (slug) => { if (!achTest) return false; return ach.unlock(slug); },
        counters: () => ({ wins: ach.get("wins") }),
      },
    },
  };
  return controller;
});
