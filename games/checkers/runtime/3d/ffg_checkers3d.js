/**
 * FFG runtime — 3d/ffg_checkers3d.js  (ES module)
 * CHECKERS (American draughts) in 3D on the ffg_kernel_3d substrate — rebuilt in the chess game's image:
 *   · rules + AI live in sim/checkers_engine.js (perft-verified; alpha-beta search in a Web Worker, 4 levels)
 *   · carved, lacquered pieces (lathe-turned rim + grooves + gold inlay); kings are stacked and crowned
 *   · themed "Grand Parlour" board, numbered squares, last-move / forced-capture / hint highlighting
 *   · side panel (players, captured discs, move list), take-back, hint, draw offer, resign, optional clock
 *   · capture / crowning effects, camera rotate/flip/top view, procedural wood-clack sound effects
 *   · online play over the shared ffg_online relay (wire format unchanged: {path:[[x,y],...]})
 * Registers genre "checkers3d".
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./checkers_themes.js" + _V);
const { createCheckersUI } = await import("./checkers_ui.js" + _V);
const { createCheckersSfx } = await import("./checkers_sfx.js" + _V);
const { createCheckersClock } = await import("./checkers_clock.js" + _V);
const { createEngineClient } = await import("./checkers_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./checkers_achievements.js" + _V);
const { BOARD_THEMES, BOARD_THEME_ORDER, DEFAULT_BOARD_THEME } = Themes;

// the rules engine is a classic script (also used by the worker) — load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.CheckersEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "checkers_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

const T = 3.0;            // world units per square
const BOARD_N = 8;
const FT = 0.16;          // top of the plinth
const TOP = FT + 0.24;    // top of the playing surface (tiles are 0.36 tall centred at FT+0.06)
const PREF_KEY = "ffg_checkers_prefs";
const ONLINE_NOTE = "Online games use the shared 15-second move timer";
const LEVELS_UI = [
  { key: "gentle", label: "Gentle", cap: "Plays fast, slips often" },
  { key: "casual", label: "Casual", cap: "A fair, friendly game" },
  { key: "sharp",  label: "Sharp",  cap: "Sees deep tactics" },
  { key: "expert", label: "Expert", cap: "Full strength" },
];

function shade(hex, f) {
  let r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  else { r *= (1 + f); g *= (1 + f); b *= (1 + f); }
  const c = (v) => Math.max(0, Math.min(255, v | 0));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}
function makeSkyTexture(stops) {
  const c = document.createElement("canvas"); c.width = 16; c.height = 256;
  const g = c.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0.0, stops[0]); grd.addColorStop(0.45, stops[1]); grd.addColorStop(0.8, stops[2]); grd.addColorStop(1.0, stops[3]);
  g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
// the warm dark "grand parlour" the board sits in (same room as the chess table)
const ENV = {
  sky: ["#2a1f15", "#1c140d", "#120c07", "#0c0805"],
  light: { key: 0xffe9c4, keyI: 2.4, hemiSky: 0x6a5844, hemiGround: 0x241a12, hemiI: 0.7, ambI: 0.34 },
  fog: 0x120c07, fogD: 0.0042, ibl: 0.4, exposure: 1.06,
};
function loadPrefs() {
  const d = { boardTheme: DEFAULT_BOARD_THEME, side: "r", level: "casual", minutes: 0, coords: true, hints: true, forced: true, lastMove: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}
const ease = {
  smooth: (x) => x * x * (3 - 2 * x), out: (x) => 1 - (1 - x) * (1 - x), outCubic: (x) => 1 - Math.pow(1 - x, 3), in: (x) => x * x,
};

register3d("checkers3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.CheckersEngine;
  if (!E) throw new Error("checkers engine failed to load");
  const RED = E.RED, BLK = E.BLK;
  const music = createGameMusic("checkers", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createCheckersSfx();                     // procedural wood clack / thud / chime
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!BOARD_THEMES[prefs.boardTheme]) prefs.boardTheme = DEFAULT_BOARD_THEME;
  if (!LEVELS_UI.some((l) => l.key === prefs.level)) prefs.level = "casual";
  let boardThemeKey = prefs.boardTheme;
  const theme = ENV;

  // ── achievements (signed-in players; only the HUMAN's own play counts) ──────
  const ach = createAchievements({ game: "checkers", defs: ACH_DEFS });
  const LEVEL_RANK = { gentle: 1, casual: 2, sharp: 3, expert: 4 };
  const achTrace = [];
  let allowAchTest = false;                                   // test hooks may only unlock for real when this is set
  let gs = { test: false, assisted: false, playedCounted: false, winCounted: false, level: "casual", net: false };   // per-game facts
  function A(slug) {
    if (gs.test && !allowAchTest) { achTrace.push({ slug, blocked: true }); return false; }
    const ok = ach.unlock(slug); achTrace.push({ slug, blocked: false, ok }); return ok;
  }
  const mySideKey = () => sideKeyOf(playerSide);
  function awardMove(mv, mover) {                              // after the human's own move has been played
    if (mover !== playerSide) return;
    const n = mv.caps.length;
    if (n >= 1) A("first_capture"); if (n >= 2) A("double_jump"); if (n >= 3) A("triple_jump");
    if (mv.crown) { A("first_king"); const me = mySideKey(); if (moveLog.filter((m) => m.side === me && m.mv && m.mv.crown).length >= 3) A("three_kings"); }
  }
  function awardResult(res) {                                  // when a game ends
    if (gs.test && !allowAchTest) { achTrace.push({ slug: "(game result)", blocked: true }); return; }
    const win = res.winner === playerSide;
    if (gs.net) { if (win) A("online_win"); return; }
    if (res.reason === "you resigned") return;                 // resigning is not a finished game
    if (!gs.playedCounted) { gs.playedCounted = true; ach.bump("games_played"); }   // once per game, even after a take-back
    if (ach.get("games_played") >= 5) A("play_5");
    if (!win || gs.winCounted) return;
    gs.winCounted = true;
    const rk = LEVEL_RANK[gs.level] || 1, cnt = E.countPieces(st), mine = playerSide === RED ? cnt.r : cnt.b;
    ach.bump("games_won");
    A("first_win");
    if (ach.get("games_won") >= 10) A("wins_10"); if (ach.get("games_won") >= 50) A("wins_50");
    if (rk >= 2) A("win_casual"); if (rk >= 3) A("win_sharp"); if (rk >= 4) { A("win_expert"); if (!gs.assisted) A("expert_pure"); }
    if (mine === 12) A("flawless");
    if (res.reason === "no legal moves") A("blockade");
  }

  // ── world <-> square mapping ────────────────────────────────────────────────
  // Red (first mover) starts on rows y=0..2 = the +z side, where the default camera sits, so square (0,0) is
  // the bottom-LEFT corner and is dark — the regulation orientation.
  const W = BOARD_N * T, Hd = BOARD_N * T;
  const cell = (x, y) => new THREE.Vector3((x + 0.5) * T - W / 2, 0, Hd / 2 - (y + 0.5) * T);
  const squareAt = (px, pz) => { const x = Math.floor((px + W / 2) / T), y = Math.floor((Hd / 2 - pz) / T); return (x >= 0 && y >= 0 && x < 8 && y < 8) ? { x, y } : null; };
  const sqx = (s) => s & 7, sqy = (s) => s >> 3, sqOf = (x, y) => y * 8 + x;
  const wpos = (s) => cell(sqx(s), sqy(s));

  // ── sky + lighting + IBL ────────────────────────────────────────────────────
  scene.background = makeSkyTexture(theme.sky);
  if (kernel.setEnvironment) kernel.setEnvironment(scene.background, theme.ibl);
  scene.fog = new THREE.FogExp2(theme.fog, theme.fogD);
  if (kernel.sun) {
    kernel.sun.color = new THREE.Color(theme.light.key); kernel.sun.intensity = theme.light.keyI * 0.72; kernel.sun.position.set(-W * 0.45, Hd * 1.1, Hd * 0.35);
    // tight shadow frustum around the board: crisp contact shadows under every disc
    const sc = kernel.sun.shadow.camera; sc.left = -W * 0.8; sc.right = W * 0.8; sc.top = W * 0.8; sc.bottom = -W * 0.8; sc.near = 1; sc.far = 140; sc.updateProjectionMatrix();
    kernel.sun.shadow.mapSize.set(2048, 2048); kernel.sun.shadow.bias = -0.0006; kernel.sun.shadow.normalBias = 0.03;
  }
  scene.add(new THREE.HemisphereLight(theme.light.hemiSky, theme.light.hemiGround, theme.light.hemiI * 0.72));
  scene.add(new THREE.AmbientLight(0xffffff, theme.light.ambI * 0.62));
  kernel.renderer.toneMappingExposure = theme.exposure * 0.98;
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.26, radius: 0.6, threshold: 0.88, ssao: false });   // SSAO costs ~2/3 of the frame on a static board: bloom + real shadows instead
  { const spot = new THREE.SpotLight(0xfff1d6, 5.0, 0, Math.PI * 0.34, 0.58, 1.0); spot.position.set(0, W * 1.45, -2); spot.target.position.set(0, 0, 0); scene.add(spot.target); scene.add(spot); }
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.5); rim.position.set(W * 0.4, W * 0.85, Hd * 0.6); scene.add(rim); }
  try {
    const horizon = new THREE.Mesh(new THREE.CylinderGeometry(W * 5, W * 5, Hd * 2.2, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.sky[2]), side: THREE.BackSide, fog: true }));
    horizon.position.y = Hd * 0.4; scene.add(horizon);
  } catch (e) {}

  // ── board ───────────────────────────────────────────────────────────────────
  let groundPlane = null, ui = null;
  const squareMeshes = {}, boardMats = {}, labelMeshes = [];
  const WHITE_TEX = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; })();

  function numberTexture(n) {
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    g.font = "700 34px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 5; g.strokeStyle = "rgba(0,0,0,.5)"; g.strokeText(String(n), 32, 34); g.fillStyle = "#fff"; g.fillText(String(n), 32, 34);
    const t = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  function buildBoard() {
    const bt = BOARD_THEMES[boardThemeKey];
    boardMats.plinth = new THREE.MeshStandardMaterial({ color: shade(bt.frame, -0.2), roughness: 0.7, metalness: 0.15, envMapIntensity: 1.0 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + T * 1.1, T * 0.5, Hd + T * 1.1), boardMats.plinth);
    plinth.position.set(0, -T * 0.25 + FT, 0); plinth.receiveShadow = true; scene.add(plinth);
    boardMats.frame = new THREE.MeshStandardMaterial({ color: bt.frame, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.5 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + T * 0.4, T * 0.12, Hd + T * 0.4), boardMats.frame);
    frame.position.set(0, FT - 0.22, 0); frame.receiveShadow = true; scene.add(frame);
    boardMats.felt = new THREE.MeshStandardMaterial({ color: bt.felt, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.25 });
    const felt = new THREE.Mesh(new THREE.BoxGeometry(W * 1.75, 0.5, Hd * 1.75), boardMats.felt);
    felt.position.set(0, FT - 1.6, 0); felt.receiveShadow = true; scene.add(felt);
    const cfloor = new THREE.Mesh(new THREE.PlaneGeometry(W * 6, Hd * 6), new THREE.MeshStandardMaterial({ color: 0x241811, roughness: 0.9 }));
    cfloor.rotation.x = -Math.PI / 2; cfloor.position.set(0, FT - 2.0, 0); cfloor.receiveShadow = true; scene.add(cfloor);
    boardMats.trim = new THREE.MeshStandardMaterial({ color: bt.trim, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 });
    const gw = W + 0.5, gd = Hd + 0.5, gt = 0.24;
    for (const [bw, bd, bx, bz] of [[gw, gt, 0, gd / 2], [gw, gt, 0, -gd / 2], [gt, gd + gt, gw / 2, 0], [gt, gd + gt, -gw / 2, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.1, bd), boardMats.trim); bar.position.set(bx, FT + 0.08, bz); bar.castShadow = true; scene.add(bar);
    }
    // 64 tiles; every one always has a map so switching theme never changes the shader (no recompile hitch)
    const geo = new THREE.BoxGeometry(T * 0.98, T * 0.12, T * 0.98);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
      const isLight = (x + y) % 2 === 1;
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: WHITE_TEX, emissive: 0x000000, emissiveMap: WHITE_TEX, roughness: 0.6, metalness: 0.0, envMapIntensity: 0.3 });
      const m = new THREE.Mesh(geo, mat), w = cell(x, y);
      m.position.set(w.x, FT + 0.06, w.z); m.receiveShadow = true;
      m.userData = { sqx: x, sqy: y, isLight, baseColor: new THREE.Color(), baseEm: new THREE.Color(), baseEmI: 1, map: WHITE_TEX };
      scene.add(m); squareMeshes[x + "," + y] = m;
    }
    groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(W, Hd), new THREE.MeshBasicMaterial({ visible: false }));
    groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.set(0, TOP, 0); scene.add(groundPlane);
    buildLabels(bt);
    applyBoardTheme(boardThemeKey, false);
  }
  // the standard 1-32 square numbers (the same ones the move list uses), engraved on the dark squares
  function buildLabels(bt) {
    const geo = new THREE.PlaneGeometry(T * 0.3, T * 0.3);
    for (let s = 0; s < 64; s++) {
      const n = E.NUM[s]; if (!n) continue;
      const w = wpos(s);
      const mat = new THREE.MeshBasicMaterial({ map: numberTexture(n), transparent: true, opacity: 0.8, depthWrite: false, fog: false, color: bt.label });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.order = "YXZ"; mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(w.x - T * 0.33, TOP + 0.012, w.z + T * 0.33); mesh.renderOrder = 2;
      scene.add(mesh); labelMeshes.push(mesh);
    }
    setCoords(prefs.coords);
  }
  function setCoords(on) { for (const m of labelMeshes) m.visible = !!on; }
  function applyBoardTheme(key, persist) {
    const bt = BOARD_THEMES[key]; if (!bt) return;
    boardThemeKey = key;
    const lightTex = Themes.squareTextures(bt.tex, bt.light, 11), darkTex = Themes.squareTextures(bt.tex, bt.dark, 29);
    for (const k in squareMeshes) {
      const m = squareMeshes[k], u = m.userData, mat = m.material;
      const tex = u.isLight ? lightTex : darkTex, baseHex = u.isLight ? bt.light : bt.dark;
      if (tex) { u.map = tex[(u.sqx * 7 + u.sqy * 13) % tex.length]; u.baseColor.setHex(0xffffff); u.baseEm.setRGB(u.isLight ? 0.12 : 0.16, u.isLight ? 0.12 : 0.16, u.isLight ? 0.12 : 0.16); }
      else { u.map = WHITE_TEX; u.baseColor.setHex(baseHex); u.baseEm.setHex(baseHex).multiplyScalar(u.isLight ? 0.10 : 0.14); }
      u.baseEmI = 1; mat.map = u.map; mat.roughness = bt.rough; mat.envMapIntensity = bt.env;
      resetSquare(m);
    }
    boardMats.plinth.color.setHex(shade(bt.frame, -0.2)); boardMats.frame.color.setHex(bt.frame);
    boardMats.felt.color.setHex(bt.felt); boardMats.trim.color.setHex(bt.trim);
    for (const l of labelMeshes) l.material.color.setHex(bt.label);
    if (ui) { ui.setAccent(bt.trim); ui.selectTheme(key); }
    if (persist) { prefs.boardTheme = key; savePrefs(); }
    if (phase !== "menu") refreshFX();
  }

  // ── the pieces: lathe-turned, lacquered, gold-inlaid ────────────────────────
  // profile (radius, height) in units of T: bevelled foot, straight band, raised outer rim, two engraved grooves, shallow dome.
  const PROF = [[0, 0], [0.33, 0], [0.352, 0.010], [0.368, 0.030], [0.372, 0.060], [0.372, 0.112], [0.360, 0.134], [0.340, 0.146], [0.332, 0.158], [0.322, 0.164],
    [0.304, 0.164], [0.296, 0.156], [0.270, 0.152], [0.262, 0.158], [0.246, 0.160], [0.238, 0.154], [0.205, 0.152], [0.12, 0.156], [0, 0.160]];
  const DISC_H = 0.16 * T;
  const discGeo = new THREE.LatheGeometry(PROF.map(([r, y]) => new THREE.Vector2(r * T, y * T)), 64);
  const inlayGeo = new THREE.TorusGeometry(0.313 * T, 0.0085 * T, 6, 72);
  const GOLD = new THREE.MeshStandardMaterial({ color: 0xe0b948, roughness: 0.26, metalness: 0.95, envMapIntensity: 1.2, emissive: 0x5a3d00, emissiveIntensity: 0.3 });
  const DISC_MAT = {
    r: new THREE.MeshPhysicalMaterial({ color: 0xb02a20, roughness: 0.32, metalness: 0.0, clearcoat: 0.9, clearcoatRoughness: 0.18, envMapIntensity: 0.95, emissive: 0x3a0d08, emissiveIntensity: 0.55 }),
    b: new THREE.MeshPhysicalMaterial({ color: 0x1f1d25, roughness: 0.30, metalness: 0.0, clearcoat: 0.9, clearcoatRoughness: 0.2, envMapIntensity: 0.85, emissive: 0x17151c, emissiveIntensity: 0.6 }),
  };
  function discMesh(side, y) {
    const g = new THREE.Group(); g.position.y = y;
    const d = new THREE.Mesh(discGeo, DISC_MAT[side]); d.castShadow = true; d.receiveShadow = true; g.add(d);
    const inlay = new THREE.Mesh(inlayGeo, GOLD); inlay.rotation.x = Math.PI / 2; inlay.position.y = 0.1645 * T; g.add(inlay);
    return g;
  }
  const GOLD_DS = GOLD.clone(); GOLD_DS.side = THREE.DoubleSide;   // the open crown band is seen from inside too
  function crownMesh() {
    const g = new THREE.Group(), K = 1.22;   // a touch oversized so the crown reads from the default camera distance
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.15 * T * K, 0.17 * T * K, 0.06 * T, 28, 1, true), GOLD_DS); band.position.y = 0.03 * T; band.castShadow = true; g.add(band);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2, rr = 0.158 * T * K;
      const spike = new THREE.Mesh(new THREE.ConeGeometry(0.036 * T, 0.13 * T, 8), GOLD); spike.position.set(Math.cos(a) * rr, 0.125 * T, Math.sin(a) * rr); spike.castShadow = true; g.add(spike);
      const jewel = new THREE.Mesh(new THREE.SphereGeometry(0.022 * T, 10, 8), GOLD); jewel.position.set(Math.cos(a) * rr, 0.2 * T, Math.sin(a) * rr); g.add(jewel);
    }
    return g;
  }
  const pieceViews = {};            // id -> view
  const sqToId = {};                // square -> id
  let nextId = 1;
  const ringGeo = new THREE.TorusGeometry(0.43 * T, 0.03 * T, 8, 44);
  function addKingParts(v) { v.body.add(discMesh(v.sideKey, DISC_H)); const c = crownMesh(); c.position.y = DISC_H * 2; v.body.add(c); v.crown = c; }
  function makeView(sq, sideNum, king) {
    const sideKey = sideNum === RED ? "r" : "b";
    const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
    body.add(discMesh(sideKey, 0));
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x8cff9e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; ring.visible = false; group.add(ring);
    const w = wpos(sq); group.position.set(w.x, TOP, w.z);
    const v = { id: nextId++, group, body, ring, side: sideNum, sideKey, king: false, sq, sel: false, liftY: 0, dead: false, crown: null };
    if (king) { addKingParts(v); v.king = true; }
    group.userData.pid = v.id; scene.add(group);
    pieceViews[v.id] = v; sqToId[sq] = v.id; return v;
  }
  function clearViews() { for (const id in pieceViews) scene.remove(pieceViews[id].group); for (const k in pieceViews) delete pieceViews[k]; for (const k in sqToId) delete sqToId[k]; }
  function spawnViewsFromState() {
    clearViews();
    for (let s = 0; s < 64; s++) { const p = st.b[s]; if (p) makeView(s, p > 0 ? RED : BLK, p === 2 || p === -2); }
  }

  // ── game state ──────────────────────────────────────────────────────────────
  let st = E.newState();
  let snaps = [], moveLog = [], keys = [], repMap = new Map();
  let playerSide = content.playerSide === "b" ? BLK : RED;
  let aiSide = -playerSide;
  let phase = "menu";                // menu | loading | playing | ended
  let busy = false, thinking = false, aiToken = 0, gameSerial = 0, gameResult = null, clockPausedByMenu = false;
  let netMode = false, online = null, _onlineApi = null, _onlineHud = null;
  let selected = -1, legalForSel = [], routeCands = null;
  const fx = { sel: -1, last: null, hint: null };
  const levelByKey = (k) => LEVELS_UI.find((l) => l.key === k) || LEVELS_UI[1];
  let aiLevelKey = levelByKey(prefs.level).key;
  function setAIDifficulty(label) { const l = LEVELS_UI.find((x) => x.label.toLowerCase() === String(label || "").toLowerCase()); if (l) { aiLevelKey = l.key; prefs.level = l.key; savePrefs(); } }
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });
  const sideName = (s) => (s === RED ? "Red" : "Black");
  const sideKeyOf = (s) => (s === RED ? "r" : "b");

  // ── clock ───────────────────────────────────────────────────────────────────
  const clock = createCheckersClock({
    onTick: (v) => { if (ui) ui.setClocks({ enabled: v.enabled, w: v.w, b: v.b, running: v.running, youSide: playerSide === RED ? "w" : "b" }); },
    onFlag: (side) => { if (phase === "playing") { const loser = side === "w" ? RED : BLK; finish({ over: true, winner: -loser, reason: sideName(loser) + " ran out of time" }); } },
  });
  function startTurnClock() { if (clock.enabled && phase === "playing" && !clockPausedByMenu) clock.start(st.side === RED ? "w" : "b"); }

  // ── square FX: selection / legal moves / last move / hint ───────────────────
  const COL = { sel: 0x8cff9e, move: 0x4fd06a, capt: 0xff7a3c, last: 0xe5c04b, hint: 0x4aa3ff, forced: 0xff9a3c };
  const sqMesh = (s) => squareMeshes[sqx(s) + "," + sqy(s)];
  function resetSquare(m) { const u = m.userData, mat = m.material; mat.color.copy(u.baseColor); mat.emissive.copy(u.baseEm); mat.emissiveIntensity = u.baseEmI; mat.emissiveMap = u.map; m.position.y = FT + 0.06; }
  function tintSquare(s, hex, intensity, lift) {
    const m = sqMesh(s); if (!m) return;
    m.material.emissiveMap = WHITE_TEX; m.material.emissive.setHex(hex); m.material.emissiveIntensity = intensity;
    if (lift) m.position.y = FT + 0.1;
  }
  const _hints = [];
  function clearMoveHints() { for (const h of _hints) { scene.remove(h); h.geometry.dispose(); h.material.dispose(); } _hints.length = 0; }
  const dotGeo = new THREE.CircleGeometry(T * 0.13, 28), capGeo = new THREE.TorusGeometry(T * 0.30, T * 0.045, 10, 36);
  function addMoveHint(s, isCapture, isRoute) {
    const w = wpos(s), col = isRoute ? COL.sel : (isCapture ? COL.capt : COL.move);
    const mat = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
    const mesh = new THREE.Mesh(isCapture || isRoute ? capGeo : dotGeo, mat);
    mesh.rotation.x = -Math.PI / 2; mesh.position.set(w.x, TOP + 0.05, w.z); scene.add(mesh); _hints.push(mesh);
  }
  let forcedSet = new Set();
  function computeForced() {
    forcedSet = new Set();
    if (phase !== "playing" || busy || thinking || st.side !== playerSide) return;
    for (const m of E.legalMoves(st)) if (m.caps.length) forcedSet.add(m.from);
  }
  function refreshFX() {
    clearMoveHints();
    for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    computeForced();
    for (const id in pieceViews) {
      const v = pieceViews[id], rm = v.ring.material;
      const isForced = prefs.forced && forcedSet.has(v.sq) && selected < 0;
      v.ring.visible = v.sel || isForced; rm.color.setHex(v.sel ? COL.sel : COL.forced);
    }
    if (prefs.lastMove && fx.last) { tintSquare(fx.last.from, COL.last, 0.30); tintSquare(fx.last.to, COL.last, 0.46); }
    if (fx.hint) { tintSquare(fx.hint.from, COL.hint, 0.7); tintSquare(fx.hint.to, COL.hint, 0.7); }
    if (fx.sel >= 0) {
      tintSquare(fx.sel, COL.sel, 0.6, true);
      if (routeCands) { const step = routeCands.step; const seen = new Set(); for (const m of routeCands.list) { const s = m.path[step]; if (!seen.has(s)) { seen.add(s); tintSquare(s, COL.sel, 0.55); addMoveHint(s, true, true); } } }
      else if (prefs.hints) { const seen = new Set(); for (const m of legalForSel) { if (seen.has(m.to)) continue; seen.add(m.to); const cap = m.caps.length > 0; tintSquare(m.to, cap ? COL.capt : COL.move, cap ? 0.5 : 0.32); addMoveHint(m.to, cap, false); } }
    }
  }

  // ── tweens, particles, banners ──────────────────────────────────────────────
  const tw = (o) => new Promise((res) => kernel.tween(Object.assign({}, o, { onComplete: () => { if (o.onComplete) o.onComplete(); res(); } })));
  const wait = (s) => tw({ target: { t: 0 }, to: { t: 1 }, duration: Math.max(0.001, s) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  let _dot = null;
  function softDot() {
    if (_dot) return _dot;
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.45, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64); _dot = new THREE.CanvasTexture(c); return _dot;
  }
  function burstFx(pos, o) {
    const N = o.n || 12, geo = new THREE.BufferGeometry(), p = new Float32Array(N * 3), vel = [];
    for (let i = 0; i < N; i++) {
      p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z;
      const a = Math.random() * Math.PI * 2, sp = (0.4 + Math.random() * 0.6) * (o.speed || 3);
      vel.push([Math.cos(a) * sp, (0.3 + Math.random()) * (o.up || 2), Math.sin(a) * sp]);
    }
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const mat = new THREE.PointsMaterial({ color: o.color || 0xffd27a, size: (o.size || 0.1) * T, map: softDot(), transparent: true, depthWrite: false, blending: o.additive === false ? THREE.NormalBlending : THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
    let life = 0; const life1 = o.life || 0.6, g = o.g == null ? 9.8 : o.g;
    const upd = (dt) => {
      life += dt; const a = geo.attributes.position.array;
      for (let i = 0; i < N; i++) { a[i * 3] += vel[i][0] * dt; a[i * 3 + 1] += (vel[i][1] - g * life) * dt; a[i * 3 + 2] += vel[i][2] * dt; }
      geo.attributes.position.needsUpdate = true; mat.opacity = Math.max(0, 1 - life / life1);
      if (life > life1) { scene.remove(pts); geo.dispose(); mat.dispose(); const i = kernel._updaters.indexOf(upd); if (i >= 0) kernel._updaters.splice(i, 1); }
    };
    kernel.onUpdate(upd);
  }
  function ringFx(pos, color, grow) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(T * 0.2, 0.05, 8, 28), new THREE.MeshBasicMaterial({ color: color || 0xfff0c0, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.position.set(pos.x, TOP + 0.08, pos.z); ring.rotation.x = Math.PI / 2; scene.add(ring);
    kernel.tween({ target: ring.scale, to: { x: grow || 4, y: grow || 4, z: grow || 4 }, duration: 0.45 });
    kernel.tween({ target: ring.material, to: { opacity: 0 }, duration: 0.45, onComplete: () => { scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); } });
  }
  const dustAt = (w) => burstFx({ x: w.x, y: TOP + 0.08, z: w.z }, { n: 7, color: 0xd8ccb2, speed: 1.7, up: 0.8, g: 2.2, size: 0.15, life: 0.45, additive: false });
  function screenShake(mag) {
    const el = kernel.renderer && kernel.renderer.domElement; if (!el || !mag) return;
    const reduce = (window.FFG && window.FFG.reducedMotion) ? 0.3 : 1, start = performance.now(), dur = 240;
    (function frame(now) {
      const pr = (now - start) / dur;
      if (pr >= 1) { el.style.transform = ""; return; }
      const k = mag * (1 - pr) * reduce; el.style.transform = `translate(${(Math.random() * 2 - 1) * k}px, ${(Math.random() * 2 - 1) * k}px)`;
      requestAnimationFrame(frame);
    })(start);
  }
  const _floaters = [];
  function floatText(pos, text, colorHex) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64; const ctx = c.getContext("2d");
    ctx.font = "bold 40px 'Segoe UI',monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#000"; ctx.fillText(text, 130, 34); ctx.fillStyle = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); ctx.fillText(text, 128, 32);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthTest: false }));
    spr.scale.set(T * 1.1, T * 0.28, 1); spr.position.set(pos.x, TOP + T * 1.0, pos.z); scene.add(spr); _floaters.push({ spr, t: 0 });
  }
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) {
        _bannerEl = document.createElement("div");
        Object.assign(_bannerEl.style, { position: "absolute", top: "40%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" });
        kernel.parent.appendChild(_bannerEl);
      }
      _bannerEl.style.color = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); _bannerEl.style.fontSize = "clamp(26px,5vw,54px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1"; clearTimeout(_bannerEl._t);
      _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, ms || 1200);
    } catch (e) {}
  }

  // ── move animation ──────────────────────────────────────────────────────────
  function glide(v, to, o) {
    const baseY = v.group.position.y;
    return tw({ target: v.group.position, to: { x: to.x, z: to.z }, duration: o.dur, ease: ease.smooth,
      onUpdate: (e) => { v.group.position.y = baseY + Math.sin(Math.min(1, e) * Math.PI) * o.lift; } }).then(() => { v.group.position.y = baseY; });
  }
  async function settle(v, w, power) {
    S.place(power || 1); dustAt(w);
    await tw({ target: v.group.scale, to: { x: 1.05, y: 0.92, z: 1.05 }, duration: 0.06 });
    await tw({ target: v.group.scale, to: { x: 1, y: 1, z: 1 }, duration: 0.12, ease: ease.out });
  }
  // a jumped disc pops up, spins and sinks away (not awaited: the jumper carries on)
  async function removeCaptured(cv, jumperW) {
    cv.dead = true; if (cv.sel) cv.sel = false; cv.ring.visible = false;
    const w = cv.group.position;
    S.capture(1.1); screenShake(3.2);
    burstFx({ x: w.x, y: TOP + T * 0.3, z: w.z }, { n: 14, color: 0xffd27a, speed: 3.8, up: 2.6, size: 0.12, life: 0.5 });
    ringFx(w, 0xfff0c0, 3.2);
    const st0 = { a: 0, up: 0 }, y0 = cv.group.position.y, dir = Math.sign(w.x - jumperW.x) || 1;
    await tw({ target: st0, to: { a: 1, up: 1 }, duration: 0.32, ease: ease.out, onUpdate: () => { cv.group.position.y = y0 + Math.sin(st0.up * Math.PI) * T * 0.35; cv.group.rotation.z = -dir * st0.a * 0.9; cv.group.rotation.y = st0.a * 2.2; } });
    kernel.tween({ target: cv.group.position, to: { y: cv.group.position.y - T * 0.55 }, duration: 0.35, ease: ease.in });
    await tw({ target: cv.group.scale, to: { x: 0.02, y: 0.02, z: 0.02 }, duration: 0.35 });
    scene.remove(cv.group); delete pieceViews[cv.id];
  }
  async function crownPiece(v) {
    const d = discMesh(v.sideKey, DISC_H); const hover = T * 1.3; d.position.y = DISC_H + hover; v.body.add(d);
    const st0 = { y: DISC_H + hover };
    await tw({ target: st0, to: { y: DISC_H }, duration: 0.3, ease: ease.in, onUpdate: () => { d.position.y = st0.y; } });
    const w = v.group.position;
    S.place(1.3); S.promote(); screenShake(3.5);
    burstFx({ x: w.x, y: TOP + T * 0.35, z: w.z }, { n: 22, color: 0xffe08a, speed: 4.2, up: 3.2, size: 0.13, life: 0.75 });
    ringFx(w, 0xffd866, 4.4);
    const c = crownMesh(); c.position.y = DISC_H * 2 + T * 0.9; c.scale.setScalar(0.4); v.body.add(c);
    const cs = { y: c.position.y, s: 0.4 };
    await tw({ target: cs, to: { y: DISC_H * 2, s: 1 }, duration: 0.34, ease: ease.outCubic, onUpdate: () => { c.position.y = cs.y; c.scale.setScalar(cs.s); } });
    v.crown = c; v.king = true;
    floatText(w, "KING!", 0xffd866);
  }
  async function animateMove(mv) {
    const id = sqToId[mv.from], v = id ? pieceViews[id] : null;
    if (!v) { spawnViewsFromState(); return; }
    delete sqToId[mv.from];
    const path = mv.path;
    for (let i = 0; i < path.length - 1; i++) {
      const a = path[i], b = path[i + 1], isJump = Math.abs(sqx(b) - sqx(a)) === 2, wb = wpos(b);
      await glide(v, wb, { dur: isJump ? 0.34 : 0.3, lift: isJump ? 0.62 * T : 0.22 * T });
      if (isJump) {
        const mid = mv.caps[i], cid = sqToId[mid];
        if (cid && pieceViews[cid]) { const cv = pieceViews[cid]; delete sqToId[mid]; removeCaptured(cv, wb); }
        await settle(v, wb, 1.15);
      } else await settle(v, wb, 0.9);
    }
    v.sq = mv.to; sqToId[mv.to] = v.id;
    if (mv.crown && !v.king) await crownPiece(v);
  }

  // ── camera: rotate / flip / top view, intro swoop ───────────────────────────
  const span = Math.max(W, Hd);
  kernel.camera.fov = 42; kernel.camera.updateProjectionMatrix();
  const CAM_R = Math.hypot(span * 1.0, span * 1.32), CAM_POLAR = Math.atan2(span * 1.0, span * 1.32);
  const camAt = (az, polar, r) => new THREE.Vector3(Math.sin(polar) * r * Math.sin(az), Math.cos(polar) * r, Math.sin(polar) * r * Math.cos(az));
  kernel.camera.position.copy(camAt(0, CAM_POLAR, CAM_R));
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: T * 6, maxDistance: span * 2.4, minPolarAngle: 0.12, maxPolarAngle: Math.PI * 0.44, rotateButton: "right", autoRotate: false, wasdPan: true, panSpeed: span * 0.5 });
  let viewRemain = 0, polarGoal = null, topView = false, _introTween = null;
  const camAz = () => Math.atan2(kernel.camera.position.x - orbit.target.x, kernel.camera.position.z - orbit.target.z);
  const rotateView = (delta) => { viewRemain += delta; if (orbit) orbit.autoRotate = false; };
  const _Y = new THREE.Vector3(0, 1, 0), _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  function rotateAboutTarget(da) { _off.copy(kernel.camera.position).sub(orbit.target).applyAxisAngle(_Y, da); kernel.camera.position.copy(orbit.target).add(_off); }
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.14 : CAM_POLAR; if (orbit) orbit.autoRotate = false; if (ui) ui.setActive("top", topView); }
  orbit.addEventListener("start", () => { viewRemain = 0; polarGoal = null; });
  function setViewSide(side, intro) {
    viewRemain = 0; polarGoal = null; topView = false; if (ui) ui.setActive("top", false); orbit.target.set(0, 0, 0);
    if (_introTween) { _introTween.t = 1; _introTween = null; }
    const az = side === RED ? 0 : Math.PI;
    if (!intro) { kernel.camera.position.copy(camAt(az, CAM_POLAR, CAM_R)); orbit.update(); return; }
    const p = { k: 0 };
    kernel.camera.position.copy(camAt(az + 0.55, CAM_POLAR * 0.58, CAM_R * 1.38)); orbit.update();
    viewRemain = -0.55;
    const place = () => {
      const k = p.k, a = camAz();
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const polar = (polarGoal != null || topView) ? _sph.phi : CAM_POLAR * (1 - 0.42 * (1 - k));
      kernel.camera.position.copy(orbit.target).add(camAt(a, polar, CAM_R * (1 + 0.38 * (1 - k))));
    };
    _introTween = kernel.tween({ target: p, to: { k: 1 }, duration: 1.5, ease: ease.outCubic, onUpdate: place });
  }
  kernel.onUpdate((dt, time) => {
    if (Math.abs(viewRemain) > 1e-4) { const step = Math.abs(viewRemain) < 0.004 ? viewRemain : viewRemain * (1 - Math.exp(-dt * 8.5)); rotateAboutTarget(step); viewRemain -= step; }
    if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const d = polarGoal - _sph.phi;
      if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
    if (labelMeshes.length && labelMeshes[0].visible) { const az = camAz(); for (const l of labelMeshes) l.rotation.y = az; }
    const k = Math.min(1, dt * 12);
    for (const id in pieceViews) {
      const v = pieceViews[id]; if (v.dead) continue;
      v.liftY += ((v.sel ? 0.28 * T : 0) - v.liftY) * k;
      v.body.position.y = v.liftY + (v.sel ? Math.sin(time * 3.2) * 0.05 * T : 0);
      if (v.ring.visible) { const pul = 0.55 + 0.4 * Math.sin(time * 4.6 + v.id); v.ring.material.opacity = v.sel ? 0.95 : pul; }
    }
    for (let i = 0; i < _hints.length; i++) _hints[i].material.opacity = 0.62 + 0.3 * Math.sin(time * 4.2 + i);
    for (let i = _floaters.length - 1; i >= 0; i--) {
      const f = _floaters[i]; f.t += dt; f.spr.position.y += dt * 0.8; f.spr.material.opacity = Math.max(0, 1 - f.t / 1.3); f.spr.quaternion.copy(kernel.camera.quaternion);
      if (f.t > 1.3) { scene.remove(f.spr); f.spr.material.map.dispose(); f.spr.material.dispose(); _floaters.splice(i, 1); }
    }
  });

  // ── turn flow ───────────────────────────────────────────────────────────────
  const currentResult = () => E.result(st, repMap.get(E.keyOf(st)) || 0);
  const pathXY = (mv) => mv.path.map((s) => [sqx(s), sqy(s)]);
  async function playMove(mv, o) {
    o = o || {};
    if (busy || phase !== "playing" || !mv) return false;
    const mover = st.side;
    busy = true; fx.hint = null; deselect(true); refreshFX();   // clear the selection tint / rings the moment the move starts
    clock.stop();
    snaps.push({ b: Int8Array.from(st.b), side: st.side, half: st.half });
    E.make(st, mv);
    const key = E.keyOf(st); keys.push(key); repMap.set(key, (repMap.get(key) || 0) + 1);
    moveLog.push({ side: sideKeyOf(mover), san: E.notation(mv), mv });
    refreshUI();
    try { await animateMove(mv); } catch (e) { try { console.warn("[checkers] animation error", e); } catch (x) {} }
    let have = 0; for (const id in pieceViews) if (!pieceViews[id].dead) have++;
    const cnt = E.countPieces(st); if (have !== cnt.r + cnt.b) spawnViewsFromState();   // never let the picture drift from the rules
    fx.last = { from: mv.from, to: mv.to }; busy = false;
    try { awardMove(mv, mover); } catch (e) {}
    const res = currentResult();
    if (res) finish(res);
    else { startTurnClock(); if (!netMode && st.side === aiSide) setTimeout(aiTurn, 250); }
    refreshFX(); refreshUI();
    if (netMode && online && !o.remote) { try { online.localMoved({ path: pathXY(mv) }); } catch (e) {} }
    return true;
  }
  async function aiTurn() {
    if (phase !== "playing" || netMode || busy || thinking || st.side !== aiSide) return;
    const token = ++aiToken; thinking = true; refreshUI();
    const t0 = performance.now(), serial = gameSerial;
    const res = await engine.search({ b: st.b, side: st.side, half: st.half, hist: Array.from(repMap), level: aiLevelKey });
    if (res === undefined || token !== aiToken || serial !== gameSerial || phase !== "playing") return;   // cancelled (take-back, new game, …)
    const rest = 520 - (performance.now() - t0); if (rest > 0) await sleep(rest);
    if (token !== aiToken || serial !== gameSerial || phase !== "playing") return;
    thinking = false;
    let mv = res && res.path ? E.findMove(st, res.path) : null;
    if (!mv) { const ms = E.legalMoves(st); mv = ms[(Math.random() * ms.length) | 0]; }
    if (mv) playMove(mv); else { refreshUI(); }
  }
  function finish(res) {
    if (phase === "ended") return;
    phase = "ended"; busy = false; thinking = false; aiToken++; engine.cancel(); clock.stop(); gameResult = res; deselect(true); fx.hint = null;
    const draw = res.winner === 0, win = res.winner === playerSide;
    try { awardResult(res); } catch (e) {}
    try { S.end(win && !draw); } catch (e) {}
    banner(draw ? "DRAW" : (win ? "YOU WIN" : "YOU LOSE"), draw ? 0xe6c565 : (win ? 0x58d68d : 0xff6b57), 2000);
    refreshFX(); refreshUI();
    const cnt = E.countPieces(st), tally = "Red " + cnt.r + " · Black " + cnt.b;
    const moves = Math.ceil(moveLog.length / 2);
    const title = draw ? "Draw" : (win ? "You win!" : "You lose");
    const text = (draw ? "The game is drawn — " + res.reason + "." : (win ? "You won — " : "You lost — ") + res.reason + ".") + "\n" + tally + " · " + moves + " move" + (moves === 1 ? "" : "s");
    const serial = gameSerial;
    setTimeout(() => { if (serial === gameSerial) endScreen(draw ? "draw" : (win ? "win" : "loss"), title, text.replace("\n", "<br>")); }, 1100);
  }
  function endScreen(kind, title, text) {
    if (phase !== "ended" || !ui) return;
    const buttons = netMode
      ? [{ id: "menu", label: "Back to menu", primary: true }, { id: "review", label: "Review board" }]
      : [{ id: "rematch", label: "Rematch", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review board" }];
    ui.showResult({ kind, title, text, buttons }).then((id) => {
      if (id === "rematch") rematch(); else if (id === "new") goMenu(); else if (id === "menu") { try { location.reload(); } catch (e) {} }
    });
  }

  // ── input ───────────────────────────────────────────────────────────────────
  function deselect(silent) {
    if (selected >= 0) { const id = sqToId[selected], v = id ? pieceViews[id] : null; if (v) v.sel = false; }
    for (const id in pieceViews) pieceViews[id].sel = false;
    selected = -1; legalForSel = []; routeCands = null; fx.sel = -1;
    if (!silent) refreshFX();
  }
  function selectSquare(s) {
    const mine = E.legalMoves(st).filter((m) => m.from === s);
    const id = sqToId[s], v = id ? pieceViews[id] : null;
    if (!v || v.side !== playerSide) return false;
    if (!mine.length) {   // a piece with no move — if captures are forced, say why
      if (E.hasCapture(st)) ui.toast("A capture is available — you must take it", 1800);
      else ui.toast("That piece has no moves", 1300);
      return false;
    }
    deselect(true); selected = s; legalForSel = mine; routeCands = null; v.sel = true; fx.sel = s; refreshFX(); return true;
  }
  function pickSquare(clientX, clientY) {
    const objs = []; for (const id in pieceViews) { const v = pieceViews[id]; if (!v.dead) objs.push(v.group); }
    const hp = kernel.raycast(clientX, clientY, objs);
    if (hp.length) { let o = hp[0].object; while (o && !(o.userData && o.userData.pid)) o = o.parent; if (o) { const v = pieceViews[o.userData.pid]; if (v) return v.sq; } }
    const hg = kernel.raycast(clientX, clientY, [groundPlane]);
    const q = hg.length ? squareAt(hg[0].point.x, hg[0].point.z) : null;
    return q ? sqOf(q.x, q.y) : -1;
  }
  function chooseRoute(cands, step) {   // several jump routes end on the same square — ask which way
    // first index where the candidates' paths differ
    let i = step; const maxLen = Math.min.apply(null, cands.map((m) => m.path.length));
    while (i < maxLen && cands.every((m) => m.path[i] === cands[0].path[i])) i++;
    if (i >= maxLen) return cands[0];
    routeCands = { list: cands, step: i }; refreshFX(); ui.toast("Several routes end there — click the first square you want to jump to", 2600);
    return null;
  }
  function handleClick(clientX, clientY) {
    if (phase !== "playing" || busy || thinking || st.side !== playerSide || (ui && ui.hasModal())) return;
    S.unlock();
    const sq = pickSquare(clientX, clientY);
    if (sq < 0) { deselect(); return; }
    if (routeCands) {
      const next = routeCands.list.filter((m) => m.path[routeCands.step] === sq);
      if (next.length) { const pick = next.length === 1 ? next[0] : chooseRoute(next, routeCands.step + 1); if (pick) playMove(pick); return; }
      routeCands = null; refreshFX();
    }
    if (selected >= 0) {
      const cands = legalForSel.filter((m) => m.to === sq);
      if (cands.length) { const pick = cands.length === 1 ? cands[0] : chooseRoute(cands, 1); if (pick) playMove(pick); return; }
      const id = sqToId[sq], v = id ? pieceViews[id] : null;
      if (v && v.side === playerSide) { if (sq === selected) { deselect(); return; } if (selectSquare(sq)) S.select(); return; }
      deselect(); return;
    }
    const id = sqToId[sq], v = id ? pieceViews[id] : null;
    if (v && v.side === playerSide) { if (selectSquare(sq)) S.select(); }
  }
  let _down = null;
  const canvas = kernel.renderer.domElement;
  canvas.addEventListener("pointerdown", (ev) => { if (ui) ui.closePop(); _down = (ev.button === 0 || ev.pointerType === "touch") ? { x: ev.clientX, y: ev.clientY, id: ev.pointerId } : null; });
  canvas.addEventListener("pointerup", (ev) => {
    if (!_down || _down.id !== ev.pointerId) return;
    const moved = Math.hypot(ev.clientX - _down.x, ev.clientY - _down.y); _down = null;
    if (moved < 8) handleClick(ev.clientX, ev.clientY);
  });
  canvas.addEventListener("pointercancel", () => { _down = null; });
  let _hoverQ = false;
  canvas.addEventListener("pointermove", (ev) => {
    if (ev.pointerType !== "mouse" || _hoverQ || phase !== "playing" || busy || st.side !== playerSide) return;
    _hoverQ = true;
    requestAnimationFrame(() => {
      _hoverQ = false;
      try {
        const sq = pickSquare(ev.clientX, ev.clientY); let hand = false;
        if (sq >= 0) { const id = sqToId[sq], pv = id ? pieceViews[id] : null; hand = !!(pv && pv.side === playerSide) || !!(selected >= 0 && legalForSel.some((m) => m.to === sq)) || !!(routeCands && routeCands.list.some((m) => m.path[routeCands.step] === sq)); }
        canvas.style.cursor = hand ? "pointer" : "";
      } catch (e) {}
    });
  });

  // ── hint / take-back / draw / resign ────────────────────────────────────────
  function hideHint() { if (fx.hint) { fx.hint = null; refreshFX(); } }
  async function showHint() {
    if (netMode || phase !== "playing" || busy || thinking || st.side !== playerSide) return;
    ui.toast("Looking for a good move…", 3000);
    const token = aiToken, serial = gameSerial;
    const res = await engine.search({ b: st.b, side: st.side, half: st.half, hist: Array.from(repMap), level: "expert", movetime: 900 });
    if (!res || !res.path || token !== aiToken || serial !== gameSerial || phase !== "playing" || st.side !== playerSide) return;
    gs.assisted = true;
    deselect(true); fx.hint = { from: res.path[0], to: res.path[res.path.length - 1] }; refreshFX();
    const mv = E.findMove(st, res.path);
    ui.toast("Try " + (mv ? E.notation(mv) : E.NUM[res.path[0]] + "-" + E.NUM[res.path[res.path.length - 1]]), 2600);
  }
  function takeBack() {
    if (netMode || busy || (phase !== "playing" && phase !== "ended")) return;
    if (clock.enabled && (clock.get("w") <= 0 || clock.get("b") <= 0)) { ui.toast("No time left on the clock — a move can't be taken back"); return; }
    aiToken++; engine.cancel(); thinking = false; clock.stop();
    const n = Math.min(st.side === playerSide ? 2 : 1, moveLog.length);
    if (n === 0) return;
    gs.assisted = true;
    ui.closeModal(); busy = true; fx.hint = null;
    for (let i = 0; i < n; i++) {
      const s = snaps.pop(); moveLog.pop(); const k = keys.pop();
      const c = (repMap.get(k) || 1) - 1; if (c <= 0) repMap.delete(k); else repMap.set(k, c);
      st.b = s.b; st.side = s.side; st.half = s.half; E.rehash(st);
    }
    phase = "playing"; gameResult = null;
    const last = moveLog[moveLog.length - 1]; fx.last = last ? { from: last.mv.from, to: last.mv.to } : null;
    deselect(true); spawnViewsFromState();
    busy = false; startTurnClock(); refreshFX(); refreshUI();
    if (st.side === aiSide) setTimeout(aiTurn, 450);
  }
  async function offerDraw() {
    if (netMode || phase !== "playing" || busy || thinking || st.side !== playerSide) return;
    if (moveLog.length < 10) { ui.toast("It's too early to offer a draw"); return; }
    if (!(await ui.confirm({ title: "Offer a draw?", text: "The computer will decide whether to accept.", ok: "Offer draw", cancel: "Cancel", okTone: "pri" }))) return;
    ui.toast("The computer is considering…", 3000);
    const token = aiToken, serial = gameSerial;
    const res = await engine.search({ b: st.b, side: st.side, half: st.half, hist: Array.from(repMap), level: "sharp", movetime: 500 });
    if (token !== aiToken || serial !== gameSerial || phase !== "playing") return;
    const mine = res && typeof res.score === "number" ? -res.score : 0;   // score is from the player's (side-to-move) view
    if (mine <= 30) finish({ over: true, winner: 0, reason: "a draw was agreed" });
    else ui.toast("The computer declines — it likes its position", 2600);
  }
  async function resignGame() {
    if (phase !== "playing") return;
    if (netMode && online) { try { online.sendRaw("resign", {}); } catch (e) {} }
    finish({ over: true, winner: -playerSide, reason: "you resigned" });
  }
  function movesText() {
    let body = "";
    for (let i = 0; i < moveLog.length; i++) { if (moveLog[i].side === "r") body += (Math.floor(i / 2) + 1) + ". "; else if (i === 0) body += "1... "; body += moveLog[i].san + " "; }
    const res = gameResult ? (gameResult.winner === 0 ? "1/2-1/2" : (gameResult.winner === RED ? "1-0" : "0-1")) : "*";
    return `[Event "ForgeFlow Games casual game"]\n[Site "forgeflowgames.com"]\n[Game "Checkers (American)"]\n[Red "${playerSide === RED ? "Player" : (netMode ? "Opponent" : "Computer")}"]\n[Black "${playerSide === BLK ? "Player" : (netMode ? "Opponent" : "Computer")}"]\n[Result "${res}"]\n\n${body}${res}\n`;
  }
  async function copyMoves() {
    const txt = movesText();
    try { await navigator.clipboard.writeText(txt); ui.toast("Moves copied to the clipboard"); }
    catch (e) {
      try { const ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ui.toast("Moves copied to the clipboard"); }
      catch (e2) { ui.toast("Couldn't copy — select the moves manually"); }
    }
  }
  async function onUIAction(act) {
    switch (act) {
      case "rotL": rotateView(-Math.PI / 2); break;
      case "rotR": rotateView(Math.PI / 2); break;
      case "flip": rotateView(Math.PI); break;
      case "top": toggleTopView(); break;
      case "undo": takeBack(); break;
      case "hint": showHint(); break;
      case "copy": copyMoves(); break;
      case "achievements": ach.openPanel(); break;
      case "draw": offerDraw(); break;
      case "resign":
        if (phase === "playing" && await ui.confirm({ title: "Resign this game?", text: netMode ? "You forfeit and your opponent wins." : "You forfeit the game and the computer wins.", ok: "Resign", cancel: "Keep playing" })) resignGame();
        break;
      case "new":
        if (netMode) break;
        if (phase !== "playing" || moveLog.length === 0 || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu();
        break;
    }
  }
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (phase !== "playing" && phase !== "ended")) return;
    if (shell && shell.phase === "paused") return;
    if (ui && ui.hasModal()) return;
    const k = (e.key || "").toLowerCase();
    if (k === "q") rotateView(-Math.PI / 2); else if (k === "e") rotateView(Math.PI / 2); else if (k === "r") rotateView(Math.PI); else if (k === "t") toggleTopView();
    else if (k === "z" && !netMode) takeBack(); else if (k === "h" && !netMode) showHint();
  });

  // ── UI refresh ──────────────────────────────────────────────────────────────
  let _lastForcedToast = -1;
  function refreshUI() {
    if (!ui) return;
    const cnt = E.countPieces(st), you = sideKeyOf(playerSide);
    const lv = levelByKey(aiLevelKey);
    ui.setPlayers({ youSide: you, youName: "You", youSub: sideName(playerSide) + (playerSide === RED ? " · moves first" : "") + " · " + (playerSide === RED ? cnt.r : cnt.b) + " left", oppName: netMode ? "Opponent" : "Computer", oppSub: (netMode ? "Online" : lv.label + " · " + lv.cap) + " · " + (playerSide === RED ? cnt.b : cnt.r) + " left" });
    ui.setCaptured({ r: 12 - cnt.b, b: 12 - cnt.r }, you);
    ui.setMoves(moveLog.map((m) => ({ side: m.side, san: m.san })));
    const myTurn = phase === "playing" && st.side === playerSide;
    const mustCap = myTurn && !busy && E.hasCapture(st);
    let tone = "you", text, sub = "Red " + cnt.r + " · Black " + cnt.b;
    if (phase === "ended") {
      tone = "over"; const r = gameResult;
      text = !r ? "Game over" : r.winner === 0 ? "Draw" : (r.winner === playerSide ? "You win" : "You lose"); sub = r ? r.reason : sub;
    } else if (thinking) { tone = "think"; text = "Computer is thinking…"; }
    else if (busy) { tone = "opp"; text = "Moving…"; }
    else if (myTurn) { text = mustCap ? "Your move — you must capture" : "Your move"; }
    else { tone = "opp"; text = netMode ? "Opponent's move" : "Computer's move"; }
    if (phase === "playing" && st.half >= 60) sub = "Draw in " + Math.max(0, Math.ceil((80 - st.half) / 2)) + " moves unless a capture or a man moves";
    ui.setStatus({ tone, text, sub });
    const idle = phase === "playing" && !busy && !thinking;
    ui.setEnabled({ undo: !netMode && !busy && moveLog.length > 0 && (phase === "playing" || phase === "ended"), hint: !netMode && idle && myTurn, draw: !netMode && idle && myTurn, resign: phase === "playing", new: !netMode });
    if (mustCap && prefs.forced && _lastForcedToast !== moveLog.length && !netMode) { _lastForcedToast = moveLog.length; ui.toast("Captures are forced — the glowing pieces must jump", 2200); }
    if (netMode) onlineStatusRefresh();
  }

  // ── game lifecycle ──────────────────────────────────────────────────────────
  let shell = null;
  function resetGameState() {
    aiToken++; engine.cancel(); engine.newGame(); thinking = false;
    st = E.newState(); snaps = []; moveLog = []; keys = []; repMap = new Map(); repMap.set(E.keyOf(st), 1);
    selected = -1; legalForSel = []; routeCands = null; fx.sel = -1; fx.last = null; fx.hint = null; gameResult = null; _lastForcedToast = -1;
  }
  function beginGame() {
    phase = "loading"; busy = true;
    resetGameState(); gs = { test: false, assisted: false, playedCounted: false, winCounted: false, level: aiLevelKey, net: !!netMode };
    clearViews(); clearMoveHints(); for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    if (!netMode) {
      const pick = prefs.side === "x" ? (Math.random() < 0.5 ? RED : BLK) : (prefs.side === "b" ? BLK : RED);
      playerSide = pick; aiSide = -pick;
    }
    if (orbit) orbit.autoRotate = false;
    const serial = ++gameSerial; clockPausedByMenu = false;
    clock.configure(netMode ? 0 : (prefs.minutes | 0) * 60000);
    ui.closeModal(); ui.show(); ui.setOnlineMode(netMode);
    spawnViewsFromState(); setViewSide(playerSide, true);
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const _arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", _arm); window.removeEventListener("keydown", _arm); }; window.addEventListener("pointerdown", _arm); window.addEventListener("keydown", _arm); } catch (e) {}
    busy = false; phase = "playing";
    refreshFX(); refreshUI(); S.unlock();
    setTimeout(() => { if (serial === gameSerial && phase === "playing" && moveLog.length === 0) startTurnClock(); }, 1500);
    if (!netMode && st.side === aiSide) setTimeout(aiTurn, 1700);   // human plays Black: Red (the computer) opens once the camera settles
  }
  function rematch() { if (shell) shell.phase = "playing"; beginGame(); }
  function goMenu() {
    aiToken++; engine.cancel(); thinking = false; busy = false; gameSerial++; clock.stop(); ui.setClocks({ enabled: false });
    phase = "menu"; clearMoveHints(); fx.last = null; fx.hint = null; selected = -1; legalForSel = []; routeCands = null;
    st = E.newState(); snaps = []; moveLog = []; spawnViewsFromState(); for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    ui.closeModal(); ui.hide();
    setViewSide(RED, false); if (orbit) orbit.autoRotate = true;
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }

  // ── build the scene + UI ────────────────────────────────────────────────────
  ui = createCheckersUI({
    parent: kernel.parent, themes: BOARD_THEMES, themeOrder: BOARD_THEME_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { action: onUIAction, theme: (id) => applyBoardTheme(id, true), pref: (k, v) => { savePrefs(); if (k === "coords") setCoords(v); else refreshFX(); } },
  });
  buildBoard();
  spawnViewsFromState();   // title-screen preview of the opening position
  setViewSide(RED, false);
  orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35;

  // ── shell wiring (title / pause / how-to) ───────────────────────────────────
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent,
      title: content.title || "Checkers",
      tagline: content.tagline || "A calm, classic game of draughts in 3D.",
      music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => l.label),
      defaultDifficulty: levelByKey(prefs.level).label,
      howTo: [
        { h: "GOAL", p: "Capture every enemy disc, or leave your opponent with no legal move. It's a quiet game of position and forced trades." },
        { h: "MOVE", p: "Click or tap one of your discs, then a lit square — green dots are steps, orange rings are jumps. Men move diagonally <b>forward</b>; the last move stays highlighted." },
        { h: "JUMP", p: "Captures are <b>forced</b>: if you can jump you must (the glowing pieces can). A jump that can continue <b>must</b> continue. If two routes end on the same square, click the first square you want to land on." },
        { h: "KING", p: "Reach the far row and the disc is crowned — a stacked king that moves and jumps diagonally in any direction. A man that is crowned mid-jump stops there." },
        { h: "TOOLS", p: "<b>Take back</b> (Z) and <b>Hint</b> (H) are in the toolbar, along with a draw offer (the computer judges the position) and resign. The numbers on the board are the standard 1–32 squares used in the move list." },
        { h: "VIEW", p: "Rotate buttons (or <b>Q</b> / <b>E</b>) turn the board 90°, <b>R</b> flips to the other side, <b>T</b> toggles a top-down view. Right-drag to orbit, scroll to zoom, <b>WASD</b> to pan." },
        { h: "DRAWS", p: "40 moves each with no capture and no man moved, or the same position three times, is a draw." },
        { h: "OPPONENT", p: "Four levels from Gentle to Expert. Higher levels search deeper and make far fewer mistakes; Expert plays at full strength. Pick your colour, an optional clock and a board style on the title screen." },
      ],
      onPlay: (d) => { setAIDifficulty(d); beginGame(); },
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} if (!netMode) { clockPausedByMenu = true; clock.pause(); } },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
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
        const ob = mk("button", "font:bold 15px 'Segoe UI',system-ui,monospace;padding:11px 26px;cursor:pointer;min-width:200px;letter-spacing:1px;border-radius:7px;margin-top:8px;color:#06121f;background:linear-gradient(#9fe0ff,#4fb6e0);border:1px solid #7fd0f0;box-shadow:0 4px 18px rgba(80,180,224,.32);transition:transform .08s", "🌐  PLAY ONLINE");
        ob.onmouseenter = () => { ob.style.transform = "translateY(-1px)"; }; ob.onmouseleave = () => { ob.style.transform = "none"; };
        ob.onclick = () => { shell.hide(); shell.phase = "playing"; startOnline(); };
        const playBtn = Array.prototype.find.call(ov.querySelectorAll("button"), (b) => /PLAY/i.test(b.textContent) && !/ONLINE|HOW/i.test(b.textContent));
        if (playBtn && playBtn.parentNode) playBtn.parentNode.insertBefore(ob, playBtn.nextSibling); else ov.appendChild(ob);
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => {
            const lv = LEVELS_UI.find((l) => l.label === b.dataset.diff); if (!lv) return;
            b.style.minWidth = "128px"; b.style.padding = "8px 12px";
            b.innerHTML = lv.label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.5px;opacity:.62;margin-top:2px">${lv.cap}</div>`;
          });
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px", "YOU PLAY AS"));
          const sideRow = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
          const markSide = () => Array.prototype.forEach.call(sideRow.children, (b) => { b.style.outline = b.dataset.side === prefs.side ? "2px solid #7CFC9A" : "none"; });
          [["r", "● Red · first move"], ["x", "⚄ Random"], ["b", "● Black"]].forEach(([k, label]) => {
            const b = mk("button", CHIP, label); b.dataset.side = k; b.setAttribute("aria-label", "Play as " + label);
            b.onclick = () => { prefs.side = k; savePrefs(); markSide(); }; sideRow.appendChild(b);
          });
          markSide(); sec.appendChild(sideRow);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TIME PER PLAYER"));
          const timeRow = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
          const markTime = () => Array.prototype.forEach.call(timeRow.children, (b) => { b.style.outline = +b.dataset.min === (prefs.minutes | 0) ? "2px solid #7CFC9A" : "none"; });
          [[0, "No clock"], [5, "5 min"], [10, "10 min"], [15, "15 min"]].forEach(([m, label]) => {
            const b = mk("button", CHIP + ";min-width:84px;padding:9px 12px", label); b.dataset.min = m; b.setAttribute("aria-label", m ? m + " minutes per player" : "No clock");
            b.onclick = () => { prefs.minutes = m; savePrefs(); markTime(); }; timeRow.appendChild(b);
          });
          markTime(); sec.appendChild(timeRow);
          sec.appendChild(mk("div", "font-size:11px;opacity:.55;letter-spacing:.5px", ONLINE_NOTE));
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "BOARD"));
          const bRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw");
          const nameEl = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", BOARD_THEMES[boardThemeKey].name);
          const markBoard = () => Array.prototype.forEach.call(bRow.children, (c) => { c.style.borderColor = c.dataset.theme === boardThemeKey ? "#fff" : "transparent"; });
          BOARD_THEME_ORDER.forEach((id) => {
            const th = BOARD_THEMES[id];
            const c = mk("button", "width:min(40px,10.4vw);height:min(40px,10.4vw);border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th));
            c.title = th.name; c.dataset.theme = id; c.setAttribute("aria-label", th.name + " board");
            c.onclick = () => { applyBoardTheme(id, true); nameEl.textContent = th.name; markBoard(); }; bRow.appendChild(c);
          });
          markBoard(); sec.appendChild(bRow); sec.appendChild(nameEl);
          row.parentNode.insertBefore(sec, row.nextSibling);
        }
        const ab = mk("button", CHIP + ";margin-top:6px;min-width:200px", "🏆  ACHIEVEMENTS  (" + ach.count + " / " + ach.total + ")"); ab.onclick = () => ach.openPanel(); ov.appendChild(ab);
        if (ov.lastChild) ov.lastChild.style.marginBottom = "auto";
      } catch (e) { /* additive — never block the menu */ }
    };
    const _origPause = shell.pause.bind(shell);
    shell.pause = function () {
      _origPause();
      try { if (shell.phase === "paused" && shell.ov) { const b = shell._smallBtn("🏆  ACHIEVEMENTS", () => ach.openPanel()); const kids = shell.ov.children; shell.ov.insertBefore(b, kids[2] || null); } } catch (e) {}
    };
    shell.start();
    if (shell.phase === "menu") shell.menu();
    try { if (new URLSearchParams(location.search).get("mode") === "online") { shell.hide(); shell.phase = "playing"; startOnline(); } } catch (e) {}
  } else { beginGame(); }

  // ── online multiplayer (lazy relay: ffg_online) ─────────────────────────────
  let _lastStatus = null;
  function onlineStatus(o) {
    if (!o) { if (_onlineHud) _onlineHud.style.display = "none"; return; }
    _lastStatus = o;
    if (!_onlineHud) {
      _onlineHud = document.createElement("div");
      _onlineHud.style.cssText = "position:absolute;top:70px;left:0;right:0;text-align:center;z-index:40;font-family:'Segoe UI',monospace;pointer-events:none";
      (kernel.parent || document.body).appendChild(_onlineHud);
    }
    _onlineHud.style.display = "block";
    const col = o.myTurn ? "#7CFC9A" : "#ff9a6a";
    const clockTxt = o.secsLeft != null ? `<span style="font-weight:900"> · ⏱ ${o.secsLeft}s</span>` : "";
    _onlineHud.innerHTML = `<div style="display:inline-block;background:rgba(8,14,24,.78);border:1px solid ${col};border-radius:9px;padding:6px 16px;color:${col};font-size:14px;font-weight:700;letter-spacing:1px">${o.banner || ""}${clockTxt}</div>`;
  }
  function onlineStatusRefresh() { /* the relay pushes its own status; nothing to add */ }
  function buildOnlineIface() {
    return {
      parent: kernel.parent,
      gameId: "checkers",
      onLobbyOpen: () => { if (orbit) orbit.autoRotate = false; },
      onLobbyBack: () => { netMode = false; phase = "menu"; onlineStatus(null); ui.hide(); if (shell) shell.start(); },
      onPeerMessage: (t) => { if (t === "resign" && phase === "playing") finish({ over: true, winner: playerSide, reason: "your opponent resigned" }); },
      startGame: (isHost) => {
        netMode = true;
        playerSide = isHost ? RED : BLK; aiSide = -playerSide;   // host plays Red (moves first)
        onlineStatus({ myTurn: isHost, banner: isHost ? "You play Red" : "You play Black", secsLeft: null });
        beginGame();
      },
      isMyTurn: () => phase === "playing" && st.side === playerSide,
      isOver: () => phase === "ended",
      applyRemoteMove: (p) => {
        if (!p || !p.path) return;
        const mv = E.findMove(st, p.path.map((q) => sqOf(q[0], q[1])));
        if (mv) return playMove(mv, { remote: true });
        try { console.warn("[online] no legal move matched remote payload", p); } catch (e) {}
      },
      randomMove: () => { const ms = E.legalMoves(st); if (ms.length && st.side === playerSide) playMove(ms[(Math.random() * ms.length) | 0]); },
      setStatus: (s) => onlineStatus(s),
      end: (victory, sub) => { if (phase === "ended") return; if (victory) { try { awardResult({ winner: playerSide, reason: sub || "online" }); } catch (e) {} } phase = "ended"; deselect(true); onlineStatus(null); banner(victory ? "YOU WIN" : "YOU LOSE", victory ? 0x58d68d : 0xff6b57, 2000); setTimeout(() => { if (shell) shell.end(victory, sub || ""); }, 1200); },
      onError: (msg) => { try { console.warn("[online]", msg); } catch (e) {} },
    };
  }
  async function startOnline() {
    if (!_onlineApi) {
      const mod = await import("../net/ffg_online.js" + _V);
      _onlineApi = mod.installOnline(buildOnlineIface());
      online = _onlineApi.controller;
    }
    netMode = true; _onlineApi.openLobby();
  }

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => {
      if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) { fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999; const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") + "\npieces " + Object.keys(pieceViews).length + "\nengine " + (engine.usingWorker ? "worker" : "idle/fallback"); }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__CHECKERS_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks (parity / verification) ──────────────────────────────────────
  const xyMoves = (ms) => ms.map((m) => [sqx(m.to), sqy(m.to)]);
  const controller = {
    __test: {
      music: () => music.state(),
      start: () => { if (shell) { shell.hide && shell.hide(); } kernel._testRand = true; allowAchTest = false; beginGame(); gs.test = true; return true; },
      state: () => { const c = E.countPieces(st); return { phase, turn: sideKeyOf(st.side), busy, thinking, pieces: Object.keys(pieceViews).filter((k) => !pieceViews[k].dead).length, status: (phase === "ended" && gameResult) ? (gameResult.winner === 0 ? "draw" : (gameResult.winner === RED ? "r-win" : "b-win")) : null, counts: { r: c.r, b: c.b }, moves: moveLog.length }; },
      counts: () => { const c = E.countPieces(st); return { r: c.r, b: c.b }; },
      moves: (x, y) => xyMoves(E.legalMoves(st).filter((m) => m.from === sqOf(x, y))),
      allMoves: (side) => { const s2 = Object.assign({}, st, { side: side === "b" ? BLK : (side === "r" ? RED : st.side) }); return E.legalMoves(s2).length; },
      move: (fx0, fy0, tx, ty) => { gs.test = true; const mv = E.legalMoves(st).find((m) => m.from === sqOf(fx0, fy0) && m.to === sqOf(tx, ty)); if (!mv) return false; playMove(mv); return true; },
      aiMove: () => { gs.test = true; const r = E.search(st, { level: aiLevelKey, movetime: 200 }); if (!r.move) return false; playMove(r.move); return true; },
      autoResolve: () => { let g = E.newState(), n = 0; const seen = new Map(); let res = null; while (n < 600) { const k = E.keyOf(g); seen.set(k, (seen.get(k) || 0) + 1); res = E.result(g, seen.get(k)); if (res) break; const ms = E.legalMoves(g); E.make(g, ms[(Math.random() * ms.length) | 0]); n++; } const c = E.countPieces(g); return { ended: !!res, moves: n, r: c.r, b: c.b }; },
      setDifficulty: (d) => setAIDifficulty(d),
      fen: () => { let out = []; for (let y = 0; y < 8; y++) { let r = ""; for (let x = 0; x < 8; x++) { const p = st.b[sqOf(x, y)]; r += p === 0 ? "." : (p > 0 ? "r" : "b") + (Math.abs(p) === 2 ? "K" : ""); } out.push(r); } return out.join("/"); },
      netMove: () => { gs.test = true; const ms = E.legalMoves(st).filter(() => st.side === playerSide); if (!ms.length) return false; playMove(ms[0]); return true; },
      netInfo: () => ({ netMode, playerSide: sideKeyOf(playerSide), turn: sideKeyOf(st.side), phase, myTurn: st.side === playerSide }),
      netApplyNow: () => { gs.test = true;
        if (st.side !== playerSide || phase !== "playing") return false;
        const ms = E.legalMoves(st); if (!ms.length) return false;
        const mv = ms[0]; snaps.push({ b: Int8Array.from(st.b), side: st.side, half: st.half }); E.make(st, mv); const k = E.keyOf(st); keys.push(k); repMap.set(k, (repMap.get(k) || 0) + 1);
        moveLog.push({ side: sideKeyOf(-st.side), san: E.notation(mv), mv }); spawnViewsFromState();
        const res = currentResult(); if (res) { phase = "ended"; gameResult = res; }
        if (netMode && online) { try { online.localMoved({ path: pathXY(mv) }); } catch (e) {} }
        return { path: pathXY(mv) };
      },
      // new in the rebuild
      legal: () => E.legalMoves(st).map((m) => E.notation(m)),
      play: (notation) => { gs.test = true; const mv = E.legalMoves(st).find((m) => E.notation(m) === notation); if (!mv) return false; playMove(mv); return true; },
      setRows: (rows, side) => { gs.test = true; gs.level = aiLevelKey; gs.playedCounted = false; gs.winCounted = false; st = E.fromRows(rows, side === "b" ? BLK : RED); snaps = []; moveLog = []; keys = []; repMap = new Map(); repMap.set(E.keyOf(st), 1); spawnViewsFromState(); refreshFX(); refreshUI(); return true; },
      ach: {
        list: () => ach.list(), has: (slug) => ach.has(slug), count: () => ach.count, signedIn: () => ach.signedIn,
        unlock: (slug) => { const ok = ach.unlock(slug); achTrace.push({ slug, blocked: false, ok, via: "test" }); return ok; },
        trace: () => achTrace.slice(), allowTest: (b) => { allowAchTest = !!b; return allowAchTest; },
        counters: () => ({ games_played: ach.get("games_played"), games_won: ach.get("games_won") }), openPanel: () => ach.openPanel(),
        state: () => Object.assign({}, gs), setLevel: (k) => { gs.level = k; return gs.level; },
      },
      takeBack, hint: showHint, engineMode: () => (engine.usingWorker ? "worker" : "other"),
    },
  };
  return controller;
});
