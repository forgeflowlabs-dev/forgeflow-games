/**
 * FFG runtime — 3d/ffg_backgammon3d.js  (ES module)
 * BACKGAMMON in 3D on the ffg_kernel_3d substrate — rebuilt in the chess game's image:
 *   · rules + AI live in sim/backgammon_engine.js (tested; 2-ply expectimax in a Web Worker, 4 levels)
 *   · lacquered ivory & ebony checkers, leather dice cups (press your cup to roll — nothing ever rolls for you), tumbling 3D dice, a doubling cube, bear-off trays
 *   · themed board (8 styles), point numbers from your side, last-move / legal-move / hint highlighting
 *   · side panel (players, pips, borne off, move list), take-back, hint, doubling cube, resign, optional clock
 *   · hits, bar entry, bearing off, gammon / backgammon scoring, achievements for signed-in players
 *   · online play over the shared ffg_online relay (the mover rolls and sends {dice, steps})
 * Registers genre "backgammon3d".
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./backgammon_themes.js" + _V);
const { createBackgammonUI } = await import("./backgammon_ui.js" + _V);
const { createBackgammonSfx } = await import("./backgammon_sfx.js" + _V);
const { createBackgammonClock } = await import("./backgammon_clock.js" + _V);
const { createEngineClient } = await import("./backgammon_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./backgammon_achievements.js" + _V);
const { BOARD_THEMES, BOARD_THEME_ORDER, DEFAULT_BOARD_THEME } = Themes;

// the rules engine is a classic script (also used by the worker) — load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.BackgammonEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "backgammon_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

// ── board geometry (world units) ─────────────────────────────────────────────
const T = 3.0;                    // the checker-disc profile is drawn in these units
const COL = 3.2;                  // spacing between adjacent point columns
const TRI_W = COL * 0.9;          // triangle base width
const TRI_LEN = 11.2;             // triangle (point) length inward
const ZEDGE = 12.6;               // half-depth: bottom edge at +ZEDGE, top at -ZEDGE
const CH_R = 1.116;               // checker radius (0.372 T)
const BAR_W = COL * 1.1;
const BWH = 6 * COL + COL * 0.7;  // field half-width (~21.4)
const TRAY_X = BWH + 3.3;         // bear-off tray centre (right); the cube bay is the mirror image on the left
const BAR_TOP_Y = 0.55;
const FIELD_Y = 0;                // top of the playing field
const PREF_KEY = "ffg_backgammon_prefs";
const ONLINE_NOTE = "Online games use the shared 15-second turn timer (no doubling cube)";
const LEVELS_UI = [
  { key: "gentle", label: "Gentle", cap: "Plays fast, slips often" },
  { key: "casual", label: "Casual", cap: "A fair, friendly game" },
  { key: "sharp",  label: "Sharp",  cap: "Weighs your replies" },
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
const ENV = {
  sky: ["#2a1f15", "#1c140d", "#120c07", "#0c0805"],
  light: { key: 0xffe9c4, keyI: 2.4, hemiSky: 0x6a5844, hemiGround: 0x241a12, hemiI: 0.7, ambI: 0.34 },
  fog: 0x120c07, fogD: 0.0042, ibl: 0.4, exposure: 1.06,
};
function loadPrefs() {
  const d = { boardTheme: DEFAULT_BOARD_THEME, side: "w", level: "casual", minutes: 0, cube: false, coords: true, hints: true, lastMove: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}
const ease = {
  smooth: (x) => x * x * (3 - 2 * x), out: (x) => 1 - (1 - x) * (1 - x), outCubic: (x) => 1 - Math.pow(1 - x, 3), in: (x) => x * x,
};

register3d("backgammon3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.BackgammonEngine;
  if (!E) throw new Error("backgammon engine failed to load");
  const W = E.W, B = E.B, BAR = E.BAR, OFF = E.OFF;
  const music = createGameMusic("backgammon", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createBackgammonSfx();
  const prefs = loadPrefs();
  // achievements (signed-in players; guests keep them on this device until they sign in). Test hooks never award unless a test enables it.
  const ach = createAchievements({ game: "backgammon", defs: ACH_DEFS });
  let testDriven = false, achTest = false;
  const award = (slug) => { if (testDriven && !achTest) return false; return ach.unlock(slug); };
  let gstats = { hitsTaken: 0, assist: false };   // per-game facts the achievements need
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!BOARD_THEMES[prefs.boardTheme]) prefs.boardTheme = DEFAULT_BOARD_THEME;
  if (!LEVELS_UI.some((l) => l.key === prefs.level)) prefs.level = "casual";
  let boardThemeKey = prefs.boardTheme;
  const theme = ENV;
  const sideKey = (s) => (s === W ? "w" : "b");
  const sIdx = (s) => (s === W ? 0 : 1);
  const sideName = (s) => (s === W ? "Ivory" : "Ebony");

  // ── layout: point index -> board position ───────────────────────────────────
  // Bottom edge (+z, the camera's near side) holds indices 0..11, the top edge 12..23. White travels 23 -> 0 and bears off at
  // the bottom-right home board (0..5); Black travels 0 -> 23 and bears off at the top-right home board (18..23).
  function pointLayout(i) {
    const bottom = i < 12, slot = bottom ? (11 - i) : (i - 12), xUnit = slot < 6 ? slot : slot + 1;
    return { x: (xUnit - 6) * COL, baseZ: bottom ? ZEDGE : -ZEDGE, dir: bottom ? -1 : 1, slot, bottom };
  }
  const POINTS = []; for (let i = 0; i < 24; i++) POINTS.push(pointLayout(i));
  function pointAtXZ(x, z) {   // world position -> point index (or BAR / "off0" / "off1" / -9)
    if (Math.abs(z) > ZEDGE + 1.2) return -9;
    if (x > BWH + 1.2 && x < BWH + 6.4) return z >= 0 ? "off0" : "off1";
    if (Math.abs(x) <= BAR_W / 2 + 0.2) return BAR;
    if (Math.abs(x) > BWH + 0.4) return -9;
    const xUnit = Math.floor(x / COL + 6 + 0.5);
    if (xUnit < 0 || xUnit > 12 || xUnit === 6) return -9;
    const slot = xUnit < 6 ? xUnit : xUnit - 1;
    return z >= 0 ? 11 - slot : 12 + slot;
  }
  const DISC_H = 0.16 * T;
  function stackPoint(i, k) {   // k-th checker (0 = bottom) on point i; > 5 stacks upward
    const L = POINTS[i], col = k % 5, layer = Math.floor(k / 5);
    return new THREE.Vector3(L.x, FIELD_Y + 0.05 + layer * DISC_H, L.baseZ + L.dir * (CH_R * 1.02 + col * CH_R * 2.03));
  }
  function stackBar(si, k) {    // White waits on the near half of the bar, Black on the far half
    const col = k % 4, layer = Math.floor(k / 4), dir = si === 0 ? 1 : -1;
    return new THREE.Vector3(0, BAR_TOP_Y + 0.05 + layer * DISC_H, dir * (2.6 + col * CH_R * 2.03));
  }
  function stackOff(si, k) {    // borne-off checkers lie in stacks of five on the tray
    const c = Math.floor(k / 5), layer = k % 5, dir = si === 0 ? 1 : -1;
    return new THREE.Vector3(TRAY_X, 0.1 + layer * DISC_H * 1.02, dir * (3.1 + c * 3.1));
  }

  // ── sky + lighting ──────────────────────────────────────────────────────────
  scene.background = makeSkyTexture(theme.sky);
  if (kernel.setEnvironment) kernel.setEnvironment(scene.background, theme.ibl);
  scene.fog = new THREE.FogExp2(theme.fog, theme.fogD);
  if (kernel.sun) {
    kernel.sun.color = new THREE.Color(theme.light.key); kernel.sun.intensity = theme.light.keyI * 0.72; kernel.sun.position.set(-BWH * 0.5, ZEDGE * 3.6, ZEDGE * 1.2);
    const sc = kernel.sun.shadow.camera; sc.left = -(BWH + 15); sc.right = BWH + 15; sc.top = ZEDGE + 12; sc.bottom = -(ZEDGE + 12); sc.near = 1; sc.far = 140; sc.updateProjectionMatrix();
    kernel.sun.shadow.mapSize.set(2048, 2048); kernel.sun.shadow.bias = -0.0006; kernel.sun.shadow.normalBias = 0.03;
  }
  scene.add(new THREE.HemisphereLight(theme.light.hemiSky, theme.light.hemiGround, theme.light.hemiI * 0.72));
  scene.add(new THREE.AmbientLight(0xffffff, theme.light.ambI * 0.62));
  kernel.renderer.toneMappingExposure = theme.exposure * 0.98;
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.22, radius: 0.6, threshold: 0.9, ssao: false });
  { const spot = new THREE.SpotLight(0xfff1d6, 5.4, 0, Math.PI * 0.33, 0.6, 1.0); spot.position.set(0, 30, 3); spot.target.position.set(0, 0, 0.4); scene.add(spot.target); scene.add(spot); }
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.5); rim.position.set(BWH * 0.4, 22, -ZEDGE * 1.4); scene.add(rim); }
  try {
    const horizon = new THREE.Mesh(new THREE.CylinderGeometry(260, 260, 120, 32, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.sky[2]), side: THREE.BackSide, fog: true }));
    horizon.position.y = 30; scene.add(horizon);
  } catch (e) {}

  // ── board ───────────────────────────────────────────────────────────────────
  let ui = null, groundPlane = null;
  const boardMats = {}, pointMeshes = [], pointOverlays = [], trayOverlays = [], labelMeshes = [];
  const WHITE_TEX = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; })();
  const numTexCache = {};
  function numberTexture(n) {
    if (numTexCache[n]) return numTexCache[n];
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    g.font = "700 36px Georgia, 'Times New Roman', serif"; g.textAlign = "center"; g.textBaseline = "middle";
    g.lineWidth = 5; g.strokeStyle = "rgba(0,0,0,.55)"; g.strokeText(String(n), 32, 34); g.fillStyle = "#fff"; g.fillText(String(n), 32, 34);
    const t = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return (numTexCache[n] = t);
  }
  function triGeometry(L, inset) {
    const hw = TRI_W / 2 - (inset || 0), len = TRI_LEN - (inset ? inset * 2.2 : 0), z0 = L.dir * (inset || 0);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-hw, 0, z0, hw, 0, z0, 0, 0, z0 + L.dir * len]), 3));
    g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array([0, 0, 1, 0, 0.5, 1]), 2));
    g.setAttribute("normal", new THREE.BufferAttribute(new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0]), 3));
    if (L.dir > 0) g.setIndex([0, 2, 1]); else g.setIndex([0, 1, 2]);   // keep the face pointing up
    return g;
  }
  function buildBoard() {
    const bt = BOARD_THEMES[boardThemeKey];
    boardMats.plinth = new THREE.MeshStandardMaterial({ color: shade(bt.frame, -0.25), roughness: 0.72, metalness: 0.1, envMapIntensity: 0.9 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry((BWH + 7.4) * 2, 1.4, (ZEDGE + 2.8) * 2), boardMats.plinth);
    plinth.position.set(0, -0.72, 0); plinth.receiveShadow = true; scene.add(plinth);
    boardMats.felt = new THREE.MeshStandardMaterial({ color: bt.felt, roughness: 0.9, envMapIntensity: 0.2 });
    const table = new THREE.Mesh(new THREE.PlaneGeometry(420, 300), boardMats.felt); table.rotation.x = -Math.PI / 2; table.position.y = -1.45; table.receiveShadow = true; scene.add(table);
    boardMats.frame = new THREE.MeshStandardMaterial({ color: bt.frame, roughness: 0.55, metalness: 0.2, envMapIntensity: 0.55 });
    boardMats.field = new THREE.MeshStandardMaterial({ color: 0xffffff, map: WHITE_TEX, roughness: 0.8, envMapIntensity: 0.25 });
    boardMats.bay = new THREE.MeshStandardMaterial({ color: shade(bt.field, -0.35), roughness: 0.9, envMapIntensity: 0.2 });
    boardMats.trim = new THREE.MeshStandardMaterial({ color: bt.trim, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 });
    const box = (w, h, d, x, y, z, mat, shadow) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.receiveShadow = true; if (shadow) m.castShadow = true; scene.add(m); return m; };
    // field + side bays (right = bear-off tray, left = cube bay)
    box(BWH * 2, 0.2, ZEDGE * 2, 0, -0.1, 0, boardMats.field);
    box(4.4, 0.2, ZEDGE * 2, BWH + 3.3, -0.1, 0, boardMats.bay); box(4.4, 0.2, ZEDGE * 2, -(BWH + 3.3), -0.1, 0, boardMats.bay);
    // rails
    const RH = 0.62, RT = 1.1;
    box(BWH * 2 + RT * 2, RH, RT, 0, RH / 2 - 0.1, ZEDGE + RT / 2, boardMats.frame, true); box(BWH * 2 + RT * 2, RH, RT, 0, RH / 2 - 0.1, -(ZEDGE + RT / 2), boardMats.frame, true);
    box(RT, RH, ZEDGE * 2, BWH + RT / 2, RH / 2 - 0.1, 0, boardMats.frame, true); box(RT, RH, ZEDGE * 2, -(BWH + RT / 2), RH / 2 - 0.1, 0, boardMats.frame, true);
    for (const sx of [1, -1]) {   // bay outer walls + end caps
      box(RT, RH, ZEDGE * 2 + RT * 2, sx * (BWH + 5.9), RH / 2 - 0.1, 0, boardMats.frame, true);
      box(4.4 + RT, RH, RT, sx * (BWH + 3.8), RH / 2 - 0.1, ZEDGE + RT / 2, boardMats.frame, true); box(4.4 + RT, RH, RT, sx * (BWH + 3.8), RH / 2 - 0.1, -(ZEDGE + RT / 2), boardMats.frame, true);
    }
    box(BAR_W, BAR_TOP_Y, ZEDGE * 2, 0, BAR_TOP_Y / 2 - 0.1, 0, boardMats.frame, true);   // the bar
    box(0.14, BAR_TOP_Y + 0.02, ZEDGE * 2, BAR_W / 2, BAR_TOP_Y / 2 - 0.1, 0, boardMats.trim); box(0.14, BAR_TOP_Y + 0.02, ZEDGE * 2, -BAR_W / 2, BAR_TOP_Y / 2 - 0.1, 0, boardMats.trim);
    // gold rule around the field
    for (const [bw, bd, bx, bz] of [[BWH * 2, 0.16, 0, ZEDGE + 0.06], [BWH * 2, 0.16, 0, -ZEDGE - 0.06], [0.16, ZEDGE * 2, BWH + 0.06, 0], [0.16, ZEDGE * 2, -BWH - 0.06, 0]]) box(bw, 0.08, bd, bx, 0.0, bz, boardMats.trim);
    // 24 points: every one keeps its own map slot, so a theme change never swaps shaders (no recompile hitch)
    for (let i = 0; i < 24; i++) {
      const L = POINTS[i], dark = L.bottom ? L.slot % 2 === 0 : L.slot % 2 === 1;
      const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: WHITE_TEX, roughness: 0.7, envMapIntensity: 0.3, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
      const m = new THREE.Mesh(triGeometry(L), mat); m.position.set(L.x, 0.012, L.baseZ); m.receiveShadow = true;
      m.userData = { i, dark }; scene.add(m); pointMeshes.push(m);
      const ov = new THREE.Mesh(triGeometry(L, 0.12), new THREE.MeshBasicMaterial({ color: 0x8cff9e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      ov.position.set(L.x, 0.03, L.baseZ); ov.visible = false; scene.add(ov); pointOverlays.push(ov);
    }
    for (let si = 0; si < 2; si++) {   // tray highlight for "bear off here"
      const ov = new THREE.Mesh(new THREE.PlaneGeometry(3.8, ZEDGE - 0.6), new THREE.MeshBasicMaterial({ color: 0x8cff9e, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      ov.rotation.x = -Math.PI / 2; ov.position.set(TRAY_X, 0.04, (si === 0 ? 1 : -1) * (ZEDGE / 2)); ov.visible = false; scene.add(ov); trayOverlays.push(ov);
    }
    // point numbers on the rails (from the player's own side — see updateLabels)
    const lgeo = new THREE.PlaneGeometry(1.5, 1.5);
    for (let i = 0; i < 24; i++) {
      const L = POINTS[i], mat = new THREE.MeshBasicMaterial({ map: numberTexture(i + 1), transparent: true, opacity: 0.85, depthWrite: false, fog: false, color: bt.label });
      const mesh = new THREE.Mesh(lgeo, mat); mesh.rotation.order = "YXZ"; mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(L.x, RH + 0.01, L.baseZ + (L.bottom ? 0.55 : -0.55) + (L.bottom ? RT / 2 : -RT / 2) * 0.0); mesh.position.z = L.bottom ? ZEDGE + RT * 0.55 : -ZEDGE - RT * 0.55;
      mesh.renderOrder = 2; scene.add(mesh); labelMeshes.push(mesh);
    }
    groundPlane = new THREE.Mesh(new THREE.PlaneGeometry((BWH + 7) * 2, (ZEDGE + 2) * 2), new THREE.MeshBasicMaterial({ visible: false }));
    groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.y = 0.02; scene.add(groundPlane);
    applyBoardTheme(boardThemeKey, false);
    setCoords(prefs.coords);
  }
  function updateLabels() {   // point numbers as the player counts them: 1 = the last point of your home board
    for (let i = 0; i < 24; i++) { const n = playerSide === W ? i + 1 : 24 - i; labelMeshes[i].material.map = numberTexture(n); }
  }
  function setCoords(on) { for (const m of labelMeshes) m.visible = !!on; }
  function applyBoardTheme(key, persist) {
    const bt = BOARD_THEMES[key]; if (!bt) return;
    boardThemeKey = key;
    const lightTex = Themes.squareTextures(bt.tex, bt.light, 11), darkTex = Themes.squareTextures(bt.tex, bt.dark, 29), fieldTex = Themes.squareTextures(bt.tex, bt.field, 47);
    for (const m of pointMeshes) {
      const u = m.userData, tex = u.dark ? darkTex : lightTex, hex = u.dark ? bt.dark : bt.light;
      if (tex) { m.material.map = tex[u.i % tex.length]; m.material.color.setHex(0xffffff); } else { m.material.map = WHITE_TEX; m.material.color.setHex(hex); }
      m.material.roughness = bt.rough; m.material.envMapIntensity = bt.env; m.material.needsUpdate = true;
    }
    if (fieldTex) { boardMats.field.map = fieldTex[0]; boardMats.field.color.setHex(0xffffff); } else { boardMats.field.map = WHITE_TEX; boardMats.field.color.setHex(bt.field); }
    boardMats.field.roughness = Math.min(0.95, bt.rough + 0.1); boardMats.field.needsUpdate = true;
    boardMats.plinth.color.setHex(shade(bt.frame, -0.25)); boardMats.frame.color.setHex(bt.frame); boardMats.felt.color.setHex(bt.felt);
    boardMats.bay.color.setHex(shade(bt.field, -0.35)); boardMats.trim.color.setHex(bt.trim);
    for (const l of labelMeshes) l.material.color.setHex(bt.label);
    updateCupTheme();
    if (ui) { ui.setAccent(bt.trim); ui.selectTheme(key); }
    if (persist) { prefs.boardTheme = key; savePrefs(); }
  }

  // ── checkers: lathe-turned, lacquered, gold-inlaid (same pieces as the checkers game) ───────
  const PROF = [[0, 0], [0.33, 0], [0.352, 0.010], [0.368, 0.030], [0.372, 0.060], [0.372, 0.112], [0.360, 0.134], [0.340, 0.146], [0.332, 0.158], [0.322, 0.164],
    [0.304, 0.164], [0.296, 0.156], [0.270, 0.152], [0.262, 0.158], [0.246, 0.160], [0.238, 0.154], [0.205, 0.152], [0.12, 0.156], [0, 0.160]];
  const discGeo = new THREE.LatheGeometry(PROF.map(([r, y]) => new THREE.Vector2(r * T, y * T)), 56);
  const inlayGeo = new THREE.TorusGeometry(0.313 * T, 0.0085 * T, 6, 64);
  const GOLD = new THREE.MeshStandardMaterial({ color: 0xe0b948, roughness: 0.26, metalness: 0.95, envMapIntensity: 1.2, emissive: 0x5a3d00, emissiveIntensity: 0.3 });
  const DISC_MAT = {
    w: new THREE.MeshPhysicalMaterial({ color: 0xece3c8, roughness: 0.34, metalness: 0.0, clearcoat: 0.85, clearcoatRoughness: 0.2, envMapIntensity: 0.9, emissive: 0x3a3426, emissiveIntensity: 0.35 }),
    b: new THREE.MeshPhysicalMaterial({ color: 0x1f1d25, roughness: 0.30, metalness: 0.0, clearcoat: 0.9, clearcoatRoughness: 0.2, envMapIntensity: 0.85, emissive: 0x17151c, emissiveIntensity: 0.6 }),
  };
  const ringGeo = new THREE.TorusGeometry(0.43 * T, 0.03 * T, 8, 40);
  const views = {};            // id -> view
  let nextId = 1;
  const pointStacks = Array.from({ length: 24 }, () => []), barStacks = [[], []], offStacks = [[], []];
  function makeView(side) {
    const sk = sideKey(side), group = new THREE.Group(), body = new THREE.Group(); group.add(body);
    const d = new THREE.Mesh(discGeo, DISC_MAT[sk]); d.castShadow = true; d.receiveShadow = true; body.add(d);
    const inlay = new THREE.Mesh(inlayGeo, GOLD); inlay.rotation.x = Math.PI / 2; inlay.position.y = 0.1645 * T; body.add(inlay);
    const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x8cff9e, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    ring.rotation.x = Math.PI / 2; ring.position.y = 0.04; ring.visible = false; group.add(ring);
    const v = { id: nextId++, group, body, ring, side, sel: false, liftY: 0, dead: false };
    group.userData.pid = v.id; scene.add(group); views[v.id] = v; return v;
  }
  function clearViews() {
    for (const id in views) scene.remove(views[id].group);
    for (const k in views) delete views[k];
    pointStacks.forEach((a) => (a.length = 0)); barStacks.forEach((a) => (a.length = 0)); offStacks.forEach((a) => (a.length = 0));
  }
  function spawnViewsFromState() {
    clearViews();
    for (let i = 0; i < 24; i++) {
      const c = st.p[i]; if (!c) continue;
      for (let k = 0; k < Math.abs(c); k++) { const v = makeView(c > 0 ? W : B); v.group.position.copy(stackPoint(i, k)); pointStacks[i].push(v); }
    }
    for (let si = 0; si < 2; si++) {
      const side = si === 0 ? W : B;
      for (let k = 0; k < st.bar[si]; k++) { const v = makeView(side); v.group.position.copy(stackBar(si, k)); barStacks[si].push(v); }
      for (let k = 0; k < st.off[si]; k++) { const v = makeView(side); v.group.position.copy(stackOff(si, k)); offStacks[si].push(v); }
    }
  }
  function viewsMatchState() {
    for (let i = 0; i < 24; i++) if (pointStacks[i].length !== Math.abs(st.p[i])) return false;
    for (let si = 0; si < 2; si++) if (barStacks[si].length !== st.bar[si] || offStacks[si].length !== st.off[si]) return false;
    return true;
  }

  // ── dice + cube meshes ──────────────────────────────────────────────────────
  const DIE = 2.1;
  const FACE_N = { 3: [1, 0, 0], 4: [-1, 0, 0], 1: [0, 1, 0], 6: [0, -1, 0], 2: [0, 0, 1], 5: [0, 0, -1] };   // value -> outward normal (opposite faces sum to 7)
  const PIPSPOS = { 1: [[.5, .5]], 2: [[.27, .27], [.73, .73]], 3: [[.27, .27], [.5, .5], [.73, .73]], 4: [[.27, .27], [.73, .27], [.27, .73], [.73, .73]], 5: [[.27, .27], [.73, .27], [.5, .5], [.27, .73], [.73, .73]], 6: [[.27, .25], [.73, .25], [.27, .5], [.73, .5], [.27, .75], [.73, .75]] };
  function dieFace(v, bg, fg) {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    g.fillStyle = bg; g.fillRect(0, 0, 128, 128);
    const grd = g.createRadialGradient(64, 64, 20, 64, 64, 96); grd.addColorStop(0, "rgba(255,255,255,.12)"); grd.addColorStop(1, "rgba(0,0,0,.18)"); g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
    g.fillStyle = fg; for (const [x, y] of PIPSPOS[v]) { g.beginPath(); g.arc(x * 128, y * 128, 11, 0, Math.PI * 2); g.fill(); }
    const t = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  const roundedBox = (() => {   // a softly bevelled cube: a box with its edge vertices pulled in (cheap and good enough for dice)
    const g = new THREE.BoxGeometry(1, 1, 1, 6, 6, 6), p = g.attributes.position, R = 0.14, v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i); const a = Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z));
      const inner = new THREE.Vector3(Math.max(-0.5 + R, Math.min(0.5 - R, v.x)), Math.max(-0.5 + R, Math.min(0.5 - R, v.y)), Math.max(-0.5 + R, Math.min(0.5 - R, v.z)));
      const dir = v.clone().sub(inner); if (dir.lengthSq() > 1e-8) { dir.normalize().multiplyScalar(R); v.copy(inner).add(dir); }
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals(); return g;
  })();
  const DICE_SETS = {};
  function diceMats(sk) {
    if (DICE_SETS[sk]) return DICE_SETS[sk];
    const bg = sk === "w" ? "#f2ead2" : "#25232b", fg = sk === "w" ? "#1b1a1f" : "#f1ead4", order = [3, 4, 1, 6, 2, 5];
    return (DICE_SETS[sk] = order.map((v) => new THREE.MeshPhysicalMaterial({ map: dieFace(v, bg, fg), roughness: 0.3, clearcoat: 0.7, clearcoatRoughness: 0.25, envMapIntensity: 0.8, transparent: true })));
  }
  const upQuat = (v) => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(...FACE_N[v]), new THREE.Vector3(0, 1, 0));
  const diceNodes = [];
  function getDie(n) {
    while (diceNodes.length <= n) {
      const m = new THREE.Mesh(roundedBox, diceMats("w")); m.scale.setScalar(DIE); m.castShadow = true; m.receiveShadow = true; m.visible = false; scene.add(m);
      diceNodes.push({ mesh: m, value: 1, used: false });
    }
    return diceNodes[n];
  }
  function hideDice() { for (const d of diceNodes) { d.mesh.visible = false; d.used = false; } }
  function setDieUsed(i) { const d = diceNodes[i]; if (!d || d.used) return; d.used = true; d.mesh.material.forEach((m) => { m.opacity = 0.42; }); kernel.tween({ target: d.mesh.scale, to: { x: DIE * 0.86, y: DIE * 0.86, z: DIE * 0.86 }, duration: 0.2 }); }
  function markDieUsed(dieValue, doubles, played) {   // played = how many dice of this roll have now been played (including this one)
    if (doubles) { if (played === 2) setDieUsed(0); if (played === 4) setDieUsed(1); return; }
    for (let i = 0; i < 2; i++) { const d = diceNodes[i]; if (d && d.mesh.visible && !d.used && d.value === dieValue) { setDieUsed(i); return; } }
  }
  // Where the dice land depends on the view: each side's cup pours into its own half (landscape: the right half, as always;
  // portrait: the half at that cup's end of the board), on that side's own z.
  let diceBase = 8.2;
  const cupEnd = [1, 1];   // per side index: +1 / -1 = which board half (x sign) the side's dice land in
  function diceSpot(side, n, total) { return new THREE.Vector3(cupEnd[sIdx(side)] * (diceBase + n * 4.4 + (total === 1 ? 2 : 0)), DIE / 2, side * 4.0); }
  // values:[a,b]; resolves when every die has landed. o: {from: Vector3 (the cup's mouth), spots:[Vector3], nodes:[die slot per value]}
  async function throwDice(values, side, o) {
    o = o || {};
    if (!o.from) S.roll();
    const sk = sideKey(side), tasks = [];
    values.forEach((val, n) => {
      const d = getDie(o.nodes ? o.nodes[n] : n); d.value = val; d.used = false; d.mesh.material = diceMats(sk).map((m) => { const c = m.clone(); c.opacity = 1; return c; });
      d.mesh.scale.setScalar(DIE); d.mesh.visible = true;
      const spot = (o.spots ? o.spots[n] : diceSpot(side, n, values.length)).clone(); spot.z += (Math.random() - 0.5) * 1.6; spot.x += (Math.random() - 0.5) * 1.2;
      const start = o.from ? o.from.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.9, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.9))
        : new THREE.Vector3(spot.x + 7 + Math.random() * 3, 8 + Math.random() * 2.5, spot.z + side * 8.5);
      const arc = o.from ? 2.6 : 0;
      const yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
      const qEnd = yaw.multiply(upQuat(val)), qStart = new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6));
      const axis = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize(), spin = 5.5 + Math.random() * 3, dur = (o.from ? 1.0 : 0.85) + n * 0.12, p = { t: 0 };
      d.mesh.position.copy(start); d.mesh.quaternion.copy(qStart);
      const tmpQ = new THREE.Quaternion(), spinQ = new THREE.Quaternion();
      tasks.push(tw({ target: p, to: { t: 1 }, duration: dur, ease: ease.out, onUpdate: () => {
        const t = p.t, e = ease.outCubic(t);
        d.mesh.position.x = start.x + (spot.x - start.x) * e; d.mesh.position.z = start.z + (spot.z - start.z) * e;
        const bounce = Math.abs(Math.sin(t * Math.PI * 2.6)) * (1 - t) * 3.2, fall = (1 - e) * (start.y - spot.y);
        d.mesh.position.y = spot.y + fall + bounce + arc * Math.sin(e * Math.PI);
        tmpQ.copy(qStart).slerp(qEnd, ease.smooth(Math.min(1, t * 1.25))); spinQ.setFromAxisAngle(axis, (1 - t) * spin);
        d.mesh.quaternion.copy(spinQ).multiply(tmpQ);
      } }).then(() => { d.mesh.position.copy(spot); d.mesh.quaternion.copy(qEnd); S.land(); }));
    });
    await Promise.all(tasks);
  }

  // ── dice cups: tapered leather cups with a brass rim, one for each side ─────────────────────────────────────
  // The player presses THEIR cup to roll (it glows and a hint floats over it while a roll is wanted); the computer's cup shakes
  // and pours by itself on its turn. Landscape: on the table beside the near / far long edge. Portrait: beyond the near / far end.
  const CUPS = 1.35, CUP_H = 4.8 * CUPS, FELT_Y = -1.45, CUP_BASE_Y = FELT_Y + 0.1;
  const cupR = (y) => 1.30 + 0.58 * Math.pow(Math.max(0, y) / 4.6, 0.85);   // outer radius of the cup wall at height y (unscaled)
  const cups = [];
  const cupTex = (() => {
    const grain = (() => {
      const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), im = g.createImageData(128, 128);
      for (let i = 0; i < 128 * 128; i++) { const v = 205 + Math.floor(Math.random() * 50) - ((i % 17 === 0) ? 14 : 0); im.data[i * 4] = im.data[i * 4 + 1] = im.data[i * 4 + 2] = v; im.data[i * 4 + 3] = 255; }
      g.putImageData(im, 0, 0);
      const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(5, 3); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const stitch = (() => {
      const c = document.createElement("canvas"); c.width = 256; c.height = 16; const g = c.getContext("2d"); g.fillStyle = "#f1e2b4";
      for (let x = 0; x < 256; x += 16) g.fillRect(x + 3, 6, 10, 4);
      const t = new THREE.CanvasTexture(c); t.wrapS = THREE.RepeatWrapping; t.repeat.set(4, 1); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    return { grain, stitch };
  })();
  const cupGeo = (() => {
    const outer = [[0, 0.03], [1.0, 0.0], [1.2, 0.05], [1.29, 0.2]];
    for (let k = 1; k <= 12; k++) { const y = 0.3 + (4.5 - 0.3) * k / 12; outer.push([cupR(y), y]); }
    outer.push([1.9, 4.56], [1.93, 4.66], [1.86, 4.75], [1.76, 4.76]);
    const inner = [[0, 0.34], [1.0, 0.36], [1.42, 0.7]];
    for (let k = 1; k <= 8; k++) { const y = 0.7 + (4.74 - 0.7) * k / 8; inner.push([cupR(y) - 0.14, y]); }
    const lathe = (pts) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), 48);
    const band = (y, h) => new THREE.CylinderGeometry(cupR(y + h / 2) + 0.02, cupR(y - h / 2) + 0.02, h, 48, 1, true);
    return { outer: lathe(outer), inner: lathe(inner), rim: new THREE.TorusGeometry(1.83, 0.12, 8, 48), foot: new THREE.TorusGeometry(1.24, 0.07, 8, 40), stripe: band(2.5, 0.62), stitchHi: band(4.05, 0.26), stitchLo: band(1.05, 0.26), pad: new THREE.CylinderGeometry(3.4, 3.55, 0.12, 56), glow: new THREE.RingGeometry(3.3, 4.1, 56) };
  })();
  function makeCup(side) {
    const sk = sideKey(side), bt = BOARD_THEMES[boardThemeKey];
    const mats = {
      leather: new THREE.MeshStandardMaterial({ color: shade(bt.frame, 0.34), map: cupTex.grain, roughness: 0.6, metalness: 0.05, envMapIntensity: 0.7 }),
      inner: new THREE.MeshStandardMaterial({ color: 0x7a2432, roughness: 0.95, side: THREE.DoubleSide, envMapIntensity: 0.15, emissive: 0x2a0a10, emissiveIntensity: 0.6 }),
      trim: new THREE.MeshStandardMaterial({ color: bt.trim, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1, emissive: 0xffc34a, emissiveIntensity: 0 }),
      stripe: new THREE.MeshStandardMaterial({ color: sk === "w" ? 0xe8dfc4 : 0x1d1b22, roughness: 0.4, metalness: 0.1, envMapIntensity: 0.7 }),
      stitch: new THREE.MeshBasicMaterial({ map: cupTex.stitch, transparent: true, alphaTest: 0.4, color: 0xf1e2b4, side: THREE.DoubleSide }),
      pad: new THREE.MeshStandardMaterial({ color: shade(bt.frame, -0.3), map: cupTex.grain, roughness: 0.8, envMapIntensity: 0.3 }),
      glow: new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    };
    const root = new THREE.Group(), tilt = new THREE.Group(), body = new THREE.Group(), base = new THREE.Group();
    const add = (geo, mat, y, shadow) => { const m = new THREE.Mesh(geo, mat); m.position.y = y || 0; if (shadow) { m.castShadow = true; m.receiveShadow = true; } body.add(m); return m; };
    add(cupGeo.outer, mats.leather, 0, true); add(cupGeo.inner, mats.inner, 0, false);
    const rim = add(cupGeo.rim, mats.trim, 4.7, true); rim.rotation.x = Math.PI / 2;
    const foot = add(cupGeo.foot, mats.trim, 0.12, true); foot.rotation.x = Math.PI / 2;
    add(cupGeo.stripe, mats.stripe, 2.5, true); add(cupGeo.stitchHi, mats.stitch, 4.05); add(cupGeo.stitchLo, mats.stitch, 1.05);
    body.scale.setScalar(CUPS); body.position.y = -CUP_H / 2; tilt.position.y = CUP_H / 2; tilt.add(body); root.add(tilt);
    const pad = new THREE.Mesh(cupGeo.pad, mats.pad); pad.scale.setScalar(CUPS * 0.92); pad.position.y = FELT_Y + 0.06; pad.receiveShadow = true; base.add(pad);
    const glow = new THREE.Mesh(cupGeo.glow, mats.glow); glow.rotation.x = -Math.PI / 2; glow.scale.setScalar(CUPS * 0.92); glow.position.y = FELT_Y + 0.16; glow.renderOrder = 3; base.add(glow);
    root.visible = base.visible = false; scene.add(root); scene.add(base);
    return { side, root, tilt, base, glow, mats, x: 0, z: 0, dir: new THREE.Vector3(0, 0, -side), active: false, hover: false };
  }
  cups[0] = makeCup(W); cups[1] = makeCup(B);
  const cupOf = (s) => cups[sIdx(s)];
  function updateCupTheme() {
    const bt = BOARD_THEMES[boardThemeKey]; if (!bt) return;
    for (const c of cups) { c.mats.leather.color.setHex(shade(bt.frame, 0.34)); c.mats.trim.color.setHex(bt.trim); c.mats.pad.color.setHex(shade(bt.frame, -0.3)); }
  }
  function setCupsVisible(on) { for (const c of cups) { c.root.visible = c.base.visible = !!on; } }
  const cupRest = (c) => { c.root.position.set(c.x, CUP_BASE_Y, c.z); c.base.position.set(c.x, 0, c.z); c.root.rotation.y = Math.atan2(-c.dir.z, c.dir.x); c.base.rotation.y = 0; c.tilt.rotation.set(0, 0, 0); c.tilt.position.set(0, CUP_H / 2, 0); c.active = false; };
  function layoutCups() {
    const portrait = portraitMode(), P = playerSide;
    diceBase = portrait ? 12.5 : 8.2;
    for (const s of [W, B]) {
      const c = cupOf(s);
      if (!portrait) { cupEnd[sIdx(s)] = 1; c.x = 10.5; c.z = s * (ZEDGE + 6.6); }
      else { const near = P === W ? -1 : 1, es = s === P ? near : -near; cupEnd[sIdx(s)] = es; c.x = es * (BWH + 11.2); c.z = P * (s === P ? 6.2 : 8.8); }   // the far cup stays clear of the player panel at the top-left

    }
    for (const s of [W, B]) {
      const c = cupOf(s), t = diceSpot(s, 0, 2);
      c.dir.set(t.x - c.x, 0, t.z - c.z).normalize(); cupRest(c);
    }
  }
  function cupMouth(c) { c.root.updateMatrixWorld(true); return c.tilt.localToWorld(new THREE.Vector3(0, CUP_H * 0.5, 0)); }
  const reduceMotionNow = () => (window.FFG && window.FFG.reducedMotion) ? 0.35 : 1;
  async function cupShake(c) {   // lift, tip back a little and rattle
    const p = { t: 0 }, red = reduceMotionNow();
    S.rattle(0.8);
    await tw({ target: p, to: { t: 1 }, duration: 1.0, ease: (x) => x, onUpdate: () => {
      const t = p.t, lift = ease.smooth(Math.min(1, t / 0.2)), drop = t > 0.93 ? (1 - t) / 0.07 : 1, env = (t < 0.2 ? 0 : Math.min(1, (t - 0.2) / 0.08)) * drop * red;
      c.root.position.y = CUP_BASE_Y + 2.6 * lift + Math.abs(Math.sin(t * 90)) * 0.35 * env;
      c.tilt.rotation.z = 0.55 * lift + Math.sin(t * 58) * 0.14 * env;
      c.tilt.position.x = Math.sin(t * 92 + 1) * 0.45 * env; c.tilt.position.z = Math.cos(t * 77) * 0.35 * env;
    } });
  }
  async function cupTip(c, onPour) {   // tip the mouth over the board; the dice leave at the half-way point
    const p = { t: 0 }, r0 = c.tilt.rotation.z, y0 = c.root.position.y, tx = c.tilt.position.x, tz = c.tilt.position.z; let fired = false;
    await tw({ target: p, to: { t: 1 }, duration: 0.5, ease: ease.smooth, onUpdate: () => {
      const e = p.t;
      c.tilt.rotation.z = r0 + (-1.95 - r0) * e; c.tilt.position.x = tx * (1 - e); c.tilt.position.z = tz * (1 - e);
      c.root.position.y = y0 + 0.9 * Math.sin(e * Math.PI * 0.5);
      c.root.position.x = c.x + c.dir.x * 2.4 * e; c.root.position.z = c.z + c.dir.z * 2.4 * e;
      if (!fired && e > 0.5) { fired = true; onPour(); }
    } });
    if (!fired) onPour();
  }
  async function cupReturn(c) {
    const p = { t: 0 }, r0 = c.tilt.rotation.z, x0 = c.root.position.x, y0 = c.root.position.y, z0 = c.root.position.z;
    await tw({ target: p, to: { t: 1 }, duration: 0.6, ease: ease.smooth, onUpdate: () => {
      const e = p.t;
      c.tilt.rotation.z = r0 * (1 - e); c.root.position.x = x0 + (c.x - x0) * e; c.root.position.z = z0 + (c.z - z0) * e;
      c.root.position.y = CUP_BASE_Y + (y0 - CUP_BASE_Y) * (1 - e) * (1 - e);
    } });
    cupRest(c); S.cupDown();
  }
  // the whole roll: shake, tip, pour, settle. Resolves once the dice have landed and the cup is back down.
  async function rollWithCup(side, values, o) {
    o = o || {};
    const c = cupOf(side); c.active = true;
    try {
      await cupShake(c);
      let poured = null;
      await cupTip(c, () => { S.pour(); poured = throwDice(values, side, { from: cupMouth(c), spots: o.spots, nodes: o.nodes }); });
      await poured;
    } finally { /* never leave the cup stuck mid-air */ }
    await cupReturn(c);
  }

  // cube: faces 2,4,8,16,32,64; the top face shows the value
  const CUBE_FACES = { 64: [0, 1, 0, -90], 2: [1, 0, 0], 4: [-1, 0, 0], 8: [0, 0, 1], 16: [0, 0, -1], 32: [0, -1, 0] };
  const CUBE_ORDER = [2, 4, 64, 32, 8, 16];   // BoxGeometry material order: +x, -x, +y, -y, +z, -z
  const CUBE_UP = { px: [0, 1, 0], nx: [0, 1, 0], py: [0, 0, -1], ny: [0, 0, 1], pz: [0, 1, 0], nz: [0, 1, 0] };
  function cubeFaceTex(n) {
    const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d");
    g.fillStyle = "#f4efe0"; g.fillRect(0, 0, 128, 128); g.strokeStyle = "#8a2f2a"; g.lineWidth = 6; g.strokeRect(8, 8, 112, 112);
    g.fillStyle = "#8a2f2a"; g.font = "900 " + (n >= 16 ? 66 : 78) + "px Georgia,serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(n), 64, 70);
    const t = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  }
  const cubeMesh = new THREE.Mesh(roundedBox, CUBE_ORDER.map((n) => new THREE.MeshPhysicalMaterial({ map: cubeFaceTex(n), roughness: 0.32, clearcoat: 0.6, envMapIntensity: 0.8 })));
  cubeMesh.scale.setScalar(2.5); cubeMesh.castShadow = true; cubeMesh.receiveShadow = true; cubeMesh.visible = false; scene.add(cubeMesh);
  function cubeQuat(value) {   // orientation that shows `value` on top, reading upright from the near side
    const idx = CUBE_ORDER.indexOf(value === 1 ? 64 : value), names = ["px", "nx", "py", "ny", "pz", "nz"], nm = names[idx];
    const n = new THREE.Vector3(...{ px: [1, 0, 0], nx: [-1, 0, 0], py: [0, 1, 0], ny: [0, -1, 0], pz: [0, 0, 1], nz: [0, 0, -1] }[nm]);
    const q1 = new THREE.Quaternion().setFromUnitVectors(n, new THREE.Vector3(0, 1, 0));
    const u = new THREE.Vector3(...CUBE_UP[nm]).applyQuaternion(q1); u.y = 0;
    const want = Math.atan2(0, -1) , cur = Math.atan2(u.x, u.z), target = Math.atan2(0, -1);   // text "up" should point to -z
    const q2 = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), target - cur);
    return q2.multiply(q1);
  }
  function cubeSpot() {
    const z = cube.owner === null ? 0 : (cube.owner === W ? 1 : -1) * (ZEDGE - 3.6);
    return new THREE.Vector3(-(BWH + 3.3), 1.35, z);
  }
  function placeCube(animate) {
    cubeMesh.visible = !!cube.enabled; if (!cube.enabled) return Promise.resolve();
    const to = cubeSpot(), q = cubeQuat(cube.value);
    if (!animate) { cubeMesh.position.copy(to); cubeMesh.quaternion.copy(q); return Promise.resolve(); }
    const from = cubeMesh.position.clone(), q0 = cubeMesh.quaternion.clone(), p = { t: 0 }, tmp = new THREE.Quaternion();
    S.cube();
    return tw({ target: p, to: { t: 1 }, duration: 0.8, ease: ease.smooth, onUpdate: () => {
      cubeMesh.position.lerpVectors(from, to, p.t); cubeMesh.position.y = to.y + Math.sin(p.t * Math.PI) * 5;
      tmp.copy(q0).slerp(q, p.t); cubeMesh.quaternion.copy(tmp);
    } }).then(() => { cubeMesh.position.copy(to); cubeMesh.quaternion.copy(q); S.land(); });
  }

  // ── game state ──────────────────────────────────────────────────────────────
  let st = E.newState();
  let side = W;                        // the side on roll
  let turn = { side: W, dice: null, rem: [], moves: [], rolled: false, opening: false };
  const cube = { enabled: !!prefs.cube, value: 1, owner: null };
  let moveLog = [], snaps = [], humanStarts = [];
  let playerSide = prefs.side === "b" ? B : W, aiSide = -playerSide;
  let phase = "menu";                  // menu | playing | ended
  let busy = false, thinking = false, aiToken = 0, gameSerial = 0, gameResult = null, clockPausedByMenu = false;
  let netMode = false, online = null, _onlineApi = null, _onlineHud = null;
  let selected = null, options = [];   // selected source (point index / BAR) and its destination options
  const fx = { last: [], hint: null };
  const session = { you: 0, cpu: 0 };
  const levelByKey = (k) => LEVELS_UI.find((l) => l.key === k) || LEVELS_UI[1];
  let aiLevelKey = levelByKey(prefs.level).key;
  function setAIDifficulty(label) { const l = LEVELS_UI.find((x) => x.label.toLowerCase() === String(label || "").toLowerCase()); if (l) { aiLevelKey = l.key; prefs.level = l.key; savePrefs(); } }
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });
  const arrays = () => ({ p: Array.from(st.p), bar: st.bar.slice(), off: st.off.slice() });
  const without = (dl, d) => { const a = dl.slice(); a.splice(a.indexOf(d), 1); return a; };

  const clock = createBackgammonClock({
    onTick: (v) => { if (ui) ui.setClocks({ enabled: v.enabled, w: v.w, b: v.b, running: v.running, youSide: playerSide === W ? "w" : "b" }); },
    onFlag: (s) => { if (phase === "playing") { const loser = s === "w" ? W : B; finish({ winner: -loser, kind: 1, points: cube.value, reason: sideName(loser) + " ran out of time" }); } },
  });
  function startTurnClock() { if (clock.enabled && phase === "playing" && !clockPausedByMenu) clock.start(side === W ? "w" : "b"); }

  // ── highlights ──────────────────────────────────────────────────────────────
  const COL_FX = { sel: 0x8cff9e, move: 0x4fd06a, hit: 0xff7a3c, last: 0xe5c04b, hint: 0x4aa3ff };
  function glowPoint(i, hex, op) { const o = pointOverlays[i]; o.material.color.setHex(hex); o.material.opacity = op; o.visible = true; o.userData.base = op; }
  function glowTray(si, hex, op) { const o = trayOverlays[si]; o.material.color.setHex(hex); o.material.opacity = op; o.visible = true; o.userData.base = op; }
  const nextMovesNow = () => (turn.rolled && turn.rem.length ? E.nextMoves(st, turn.side, turn.rem, turn.dice) : []);
  function srcKeyOf(m) { return m.from; }
  const myTurnNow = () => phase === "playing" && !busy && !thinking && turn.side === playerSide && turn.rolled && !(netMode && turn.side !== playerSide);
  function buildOptions(src) {   // every way the checker on `src` can move now (one or more dice), best chain per destination
    const chains = [], s0 = turn.side;
    (function walk(state, rem, from, chain) {
      const nm = E.nextMoves(state, s0, rem, turn.dice).filter((m) => m.from === from);
      for (const m of nm) {
        const ns = E.clone(state); E.apply(ns, s0, m); const c2 = chain.concat([m]); chains.push(c2);
        const r2 = without(rem, m.die); if (m.to !== OFF && r2.length) walk(ns, r2, m.to, c2);
      }
    })(st, turn.rem, src, []);
    const best = new Map();
    for (const c of chains) {
      const key = c[c.length - 1].to, cur = best.get(key), hits = c.reduce((a, m) => a + (m.hit ? 1 : 0), 0);
      if (!cur || c.length < cur.chain.length || (c.length === cur.chain.length && hits < cur.hits)) best.set(key, { to: key, chain: c, hits });
    }
    return Array.from(best.values());
  }
  const _hints = [];
  const hintRing = new THREE.TorusGeometry(CH_R * 0.82, 0.16, 8, 36), hintDot = new THREE.CircleGeometry(0.42, 20);
  function clearMarkers() { for (const h of _hints) { scene.remove(h); h.material.dispose(); } _hints.length = 0; }
  function addMarker(pos, hex, ring) {
    const m = new THREE.Mesh(ring ? hintRing : hintDot, new THREE.MeshBasicMaterial({ color: hex, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false }));
    m.rotation.x = -Math.PI / 2; m.position.set(pos.x, pos.y + 0.18, pos.z); m.renderOrder = 6; scene.add(m); _hints.push(m);
  }
  function refreshFX() {
    clearMarkers();
    for (const o of pointOverlays) { o.visible = false; o.material.opacity = 0; }
    for (const o of trayOverlays) { o.visible = false; o.material.opacity = 0; }
    for (const id in views) { const v = views[id]; v.ring.visible = v.sel; v.ring.material.color.setHex(COL_FX.sel); }
    if (prefs.lastMove) for (const i of fx.last) if (typeof i === "number" && i >= 0) glowPoint(i, COL_FX.last, 0.32);
    if (fx.hint) for (const m of fx.hint) { if (typeof m.from === "number" && m.from >= 0) glowPoint(m.from, COL_FX.hint, 0.55); if (typeof m.to === "number" && m.to >= 0) glowPoint(m.to, COL_FX.hint, 0.55); else if (m.to === OFF) glowTray(sIdx(turn.side), COL_FX.hint, 0.4); }
    if (myTurnNow() && selected == null && prefs.hints) {   // softly mark the checkers that can move
      const seen = new Set();
      for (const m of nextMovesNow()) { const k = m.from; if (seen.has(k)) continue; seen.add(k); const stack = k === BAR ? barStacks[sIdx(turn.side)] : pointStacks[k], top = stack[stack.length - 1]; if (top) { top.ring.visible = true; top.ring.material.color.setHex(COL_FX.move); } }
    }
    if (selected != null) {
      if (typeof selected === "number" && selected >= 0) glowPoint(selected, COL_FX.sel, 0.5);
      if (prefs.hints) for (const o of options) {
        const hit = o.chain.some((m) => m.hit);
        const hx = hit ? COL_FX.hit : COL_FX.move;
        if (o.to === OFF) { glowTray(sIdx(turn.side), hx, 0.5); addMarker(new THREE.Vector3(TRAY_X, 0.2, (turn.side === W ? 1 : -1) * 3.1), hx, true); }
        else { glowPoint(o.to, hx, 0.5); addMarker(stackPoint(o.to, pointStacks[o.to].length - (hit ? 1 : 0)), hx, hit); }
      }
    }
  }
  function deselect(silent) {
    for (const id in views) views[id].sel = false;
    selected = null; options = []; if (!silent) refreshFX();
  }

  // ── tweens, particles, banners (as in the other board games) ────────────────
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
    ring.position.set(pos.x, 0.2, pos.z); ring.rotation.x = Math.PI / 2; scene.add(ring);
    kernel.tween({ target: ring.scale, to: { x: grow || 4, y: grow || 4, z: grow || 4 }, duration: 0.45 });
    kernel.tween({ target: ring.material, to: { opacity: 0 }, duration: 0.45, onComplete: () => { scene.remove(ring); ring.geometry.dispose(); ring.material.dispose(); } });
  }
  const dustAt = (w) => burstFx({ x: w.x, y: 0.2, z: w.z }, { n: 6, color: 0xd8ccb2, speed: 1.6, up: 0.8, g: 2.2, size: 0.14, life: 0.4, additive: false });
  function screenShake(mag) {
    const el = kernel.renderer && kernel.renderer.domElement; if (!el || !mag) return;
    const reduce = (window.FFG && window.FFG.reducedMotion) ? 0.3 : 1, start = performance.now(), dur = 220;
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
    spr.scale.set(T * 1.3, T * 0.33, 1); spr.position.set(pos.x, 3.4, pos.z); scene.add(spr); _floaters.push({ spr, t: 0 });
  }
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) {
        _bannerEl = document.createElement("div");
        Object.assign(_bannerEl.style, { position: "absolute", top: "38%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" });
        kernel.parent.appendChild(_bannerEl);
      }
      _bannerEl.style.color = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); _bannerEl.style.fontSize = "clamp(24px,5vw,50px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1"; clearTimeout(_bannerEl._t);
      _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, ms || 1200);
    } catch (e) {}
  }

  // ── move animation ──────────────────────────────────────────────────────────
  async function glide(v, to, o) {
    const from = v.group.position.clone(), p = { t: 0 };
    await tw({ target: p, to: { t: 1 }, duration: o.dur, ease: ease.smooth, onUpdate: () => {
      v.group.position.x = from.x + (to.x - from.x) * p.t; v.group.position.z = from.z + (to.z - from.z) * p.t;
      v.group.position.y = from.y + (to.y - from.y) * p.t + Math.sin(p.t * Math.PI) * o.lift;
    } });
    v.group.position.copy(to);
  }
  async function settle(v, power) {
    S.place(power || 1); dustAt(v.group.position);
    await tw({ target: v.group.scale, to: { x: 1.05, y: 0.9, z: 1.05 }, duration: 0.05 });
    await tw({ target: v.group.scale, to: { x: 1, y: 1, z: 1 }, duration: 0.1, ease: ease.out });
  }
  async function animateStep(m, mover) {
    const si = sIdx(mover), srcStack = m.from === BAR ? barStacks[si] : pointStacks[m.from], v = srcStack.pop();
    if (!v) { spawnViewsFromState(); return; }
    v.sel = false; v.ring.visible = false;
    let hitV = null;
    if (m.hit && m.to !== OFF) hitV = pointStacks[m.to].pop() || null;
    const dst = m.to === OFF ? offStacks[si] : pointStacks[m.to];
    const target = m.to === OFF ? stackOff(si, dst.length) : stackPoint(m.to, dst.length);
    const dist = Math.hypot(target.x - v.group.position.x, target.z - v.group.position.z);
    await glide(v, target, { dur: Math.min(0.62, 0.3 + dist * 0.011), lift: 2.4 + dist * 0.05 });
    dst.push(v);
    if (hitV) {
      S.capture(1.1); screenShake(3); ringFx(v.group.position, 0xfff0c0, 3.2);
      burstFx({ x: v.group.position.x, y: 0.9, z: v.group.position.z }, { n: 14, color: 0xffd27a, speed: 3.6, up: 2.6, size: 0.12, life: 0.5 });
      floatText(v.group.position, "HIT!", 0xff9a6a);
      const oi = sIdx(-mover), bt = stackBar(oi, barStacks[oi].length);
      const settleP = settle(v, 1.15);
      await glide(hitV, bt, { dur: 0.45, lift: 4.4 }); barStacks[oi].push(hitV);
      await settleP; S.place(0.8);
    } else await settle(v, m.to === OFF ? 0.8 : 1);
  }

  // ── camera: rotate / flip / top view, intro swoop ───────────────────────────
  const FIT_W = (BWH + 7.6) * 2, FIT_D = (ZEDGE + 3) * 2;
  kernel.camera.fov = 42; kernel.camera.updateProjectionMatrix();
  // The kernel keeps the HORIZONTAL view at the 16:9 design width on narrower screens (widening the vertical fov up to 85 deg),
  // so work out how much of the board width a given aspect really shows.
  const hTanFor = (asp) => (asp >= 16 / 9 ? Math.tan(21 * Math.PI / 180) * asp : Math.min(Math.tan(21 * Math.PI / 180) * 16 / 9, Math.tan(42.5 * Math.PI / 180) * asp));
  function viewMetrics() {   // on wide screens the side panel and toolbar cover the edges: centre the board in what is left
    const el = kernel.renderer.domElement, w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight, wide = w >= 1200, panel = wide ? 284 : 0, tool = wide ? 66 : 0;
    const portrait = w / h < 0.95;   // on a tall phone screen the near-end cup sits below the board: slide the picture up so board, both cups and the toolbar all fit
    return { w, h, wide, shift: (panel - tool) / 2, shiftY: portrait ? Math.round(h * 0.10) : 0, asp: Math.max(0.2, (w - panel - tool) / h), portrait };
  }
  const portraitMode0 = () => viewMetrics().portrait;
  function baseRadius() {
    const m = viewMetrics(), hT = hTanFor(m.asp), tanV = Math.tan(21 * Math.PI / 180);
    const need = m.portrait ? Math.max((FIT_D / 2 * 1.25) / hT, (FIT_W / 2 * 1.12) / Math.tan(42.5 * Math.PI / 180)) : Math.max((FIT_W / 2 * 1.2) / hT, (FIT_D / 2 * 1.45) / tanV);
    return Math.max(34, need) * (m.portrait ? 1.12 : 1);   // portrait: a little further back, so the near-end cup is not right under the lens
  }
  let _vo = "";
  function applyViewOffset() {
    const m = viewMetrics(), key = m.w + "x" + m.h + ":" + m.shift + ":" + m.shiftY;
    if (key === _vo) return; _vo = key;
    if (m.shift || m.shiftY) kernel.camera.setViewOffset(m.w, m.h, -m.shift, m.shiftY, m.w, m.h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
  }
  let CAM_POLAR = portraitMode0() ? 0.42 : 0.66, CAM_R = baseRadius();
  const camAt = (az, polar, r) => new THREE.Vector3(Math.sin(polar) * r * Math.sin(az), Math.cos(polar) * r, Math.sin(polar) * r * Math.cos(az));
  const portraitMode = () => viewMetrics().portrait;
  const seatAz = (s) => (portraitMode() ? (s === W ? -Math.PI / 2 : Math.PI / 2) : (s === W ? 0 : Math.PI));
  kernel.camera.position.copy(camAt(0, CAM_POLAR, CAM_R));
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: 14, maxDistance: 150, minPolarAngle: 0.1, maxPolarAngle: Math.PI * 0.45, rotateButton: "right", autoRotate: false, wasdPan: true, panSpeed: 24 });
  let viewRemain = 0, polarGoal = null, topView = false, _introTween = null;
  const camAz = () => Math.atan2(kernel.camera.position.x - orbit.target.x, kernel.camera.position.z - orbit.target.z);
  const rotateView = (delta) => { viewRemain += delta; if (orbit) orbit.autoRotate = false; };
  const _Y = new THREE.Vector3(0, 1, 0), _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  function rotateAboutTarget(da) { _off.copy(kernel.camera.position).sub(orbit.target).applyAxisAngle(_Y, da); kernel.camera.position.copy(orbit.target).add(_off); }
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.12 : CAM_POLAR; if (orbit) orbit.autoRotate = false; if (ui) ui.setActive("top", topView); }
  orbit.addEventListener("start", () => { viewRemain = 0; polarGoal = null; });
  function setViewSide(s, intro) {
    CAM_POLAR = portraitMode() ? 0.42 : 0.66;   // portrait looks down more steeply, so both end cups stay in frame without perspective blow-up
    CAM_R = baseRadius(); layoutCups();
    viewRemain = 0; polarGoal = null; topView = false; if (ui) ui.setActive("top", false); orbit.target.set(0, 0, 0);
    if (_introTween) { _introTween.t = 1; _introTween = null; }
    const az = seatAz(s);
    if (!intro) { kernel.camera.position.copy(camAt(az, CAM_POLAR, CAM_R)); orbit.update(); return; }
    const p = { k: 0 };
    kernel.camera.position.copy(camAt(az + 0.55, CAM_POLAR * 0.6, CAM_R * 1.3)); orbit.update();
    viewRemain = -0.55;
    const place = () => {
      const k = p.k, a = camAz();
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const polar = (polarGoal != null || topView) ? _sph.phi : CAM_POLAR * (1 - 0.4 * (1 - k));
      kernel.camera.position.copy(orbit.target).add(camAt(a, polar, CAM_R * (1 + 0.3 * (1 - k))));
    };
    _introTween = kernel.tween({ target: p, to: { k: 1 }, duration: 1.5, ease: ease.outCubic, onUpdate: place });
  }
  window.addEventListener("resize", () => { if (phase === "menu") setViewSide(playerSide, false); else if (!cups.some((c) => c.active)) layoutCups(); });
  kernel.onUpdate((dt, time) => {
    applyViewOffset();
    if (Math.abs(viewRemain) > 1e-4) { const step = Math.abs(viewRemain) < 0.004 ? viewRemain : viewRemain * (1 - Math.exp(-dt * 8.5)); rotateAboutTarget(step); viewRemain -= step; }
    if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const d = polarGoal - _sph.phi;
      if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
    if (labelMeshes.length && labelMeshes[0].visible) { const az = camAz(); for (const l of labelMeshes) l.rotation.y = az; }
    const k = Math.min(1, dt * 12);
    for (const id in views) {
      const v = views[id]; if (v.dead) continue;
      v.liftY += ((v.sel ? 0.28 * T : 0) - v.liftY) * k;
      v.body.position.y = v.liftY + (v.sel ? Math.sin(time * 3.2) * 0.05 * T : 0);
      if (v.ring.visible) v.ring.material.opacity = v.sel ? 0.95 : 0.5 + 0.35 * Math.sin(time * 4.4 + v.id);
    }
    updateCups(time);
    for (const o of pointOverlays) if (o.visible) o.material.opacity = (o.userData.base || 0.4) * (0.78 + 0.22 * Math.sin(time * 4.4));
    for (let i = 0; i < _hints.length; i++) _hints[i].material.opacity = 0.62 + 0.33 * Math.sin(time * 4.2 + i);
    for (const o of trayOverlays) if (o.visible) o.material.opacity = (o.userData.base || 0.4) * (0.78 + 0.22 * Math.sin(time * 4.4));
    for (let i = _floaters.length - 1; i >= 0; i--) {
      const f = _floaters[i]; f.t += dt; f.spr.position.y += dt * 0.8; f.spr.material.opacity = Math.max(0, 1 - f.t / 1.3); f.spr.quaternion.copy(kernel.camera.quaternion);
      if (f.t > 1.3) { scene.remove(f.spr); f.spr.material.map.dispose(); f.spr.material.dispose(); _floaters.splice(i, 1); }
    }
  });

  // ── snapshots (take-back) ───────────────────────────────────────────────────
  const snapNow = () => ({ st: E.clone(st), side, turn: { side: turn.side, dice: turn.dice && turn.dice.slice(), rem: turn.rem.slice(), moves: turn.moves.slice(), rolled: turn.rolled, opening: turn.opening }, cube: { value: cube.value, owner: cube.owner }, logLen: moveLog.length, last: fx.last.slice(), hits: gstats.hitsTaken });
  function restoreSnap(sn) {
    st = E.clone(sn.st); side = sn.side; turn = { side: sn.turn.side, dice: sn.turn.dice && sn.turn.dice.slice(), rem: sn.turn.rem.slice(), moves: sn.turn.moves.slice(), rolled: sn.turn.rolled, opening: sn.turn.opening };
    cube.value = sn.cube.value; cube.owner = sn.cube.owner; moveLog.length = sn.logLen; fx.last = sn.last.slice(); gstats.hitsTaken = sn.hits || 0;
  }

  // ── the turn machine ────────────────────────────────────────────────────────
  const pipsOf = (s) => E.pips(st, s);
  async function playStep(m, o) {   // play ONE die's move for the side on roll
    o = o || {};
    const mover = turn.side; busy = true; fx.hint = null; deselect(true);
    snaps.push(snapNow());
    const useIndex = turn.moves.length;
    E.apply(st, mover, m); turn.rem = without(turn.rem, m.die); turn.moves.push(m);
    if (mover === playerSide) {   // achievements are the human's only
      if (m.hit) { award("first_hit"); if (turn.moves.filter((x) => x.hit).length >= 2) award("double_hit"); }
      if (m.from === BAR) award("back_in_play");
      if (m.to === OFF) award("first_off");
    } else if (m.hit) gstats.hitsTaken++;
    const pts = []; if (typeof m.from === "number" && m.from >= 0) pts.push(m.from); if (typeof m.to === "number" && m.to >= 0) pts.push(m.to);
    if (useIndex === 0) fx.last = []; fx.last = fx.last.concat(pts);
    markDieUsed(m.die, turn.dice[0] === turn.dice[1], useIndex + 1);
    refreshFX(); refreshUI();
    try { await animateStep(m, mover); } catch (e) { try { console.warn("[backgammon] animation error", e); } catch (x) {} }
    if (!viewsMatchState()) spawnViewsFromState();   // never let the picture drift from the rules
    busy = false;
    if (mover === playerSide) checkFormations();
    refreshFX(); refreshUI();
    return true;
  }
  function checkFormations() {   // five points in a row / a closed home board, judged on the position as it now stands
    const me = playerSide; let run = 0, best = 0;
    for (let i = 0; i < 24; i++) { if (st.p[i] * me >= 2) { run++; if (run > best) best = run; } else run = 0; }
    if (best >= 5) award("prime_five");
    const lo = me === W ? 0 : 18; let held = 0; for (let i = lo; i < lo + 6; i++) if (st.p[i] * me >= 2) held++;
    if (held === 6) award("closed_board");
  }
  async function playChain(chain) { for (const m of chain) { if (phase !== "playing") return; await playStep(m); } afterStep(); }
  function afterStep() {
    if (phase !== "playing") return;
    const res = E.result(st);
    if (res) { endTurn(); return; }
    if (!nextMovesNow().length) { setTimeout(() => { if (phase === "playing" && !busy) endTurn(); }, 450); return; }
    // only one thing left to play: do it for the player
    if (turn.side === playerSide && !netMode) autoIfForced();
    else if (turn.side !== playerSide && !netMode) { /* the AI drives itself */ }
    refreshFX(); refreshUI();
  }
  function autoIfForced() {
    const ts = E.turns(st, turn.side, turn.dice, turn.rem);
    if (ts.length === 1 && ts[0].moves.length >= 1) {
      const moves = ts[0].moves, serial = gameSerial, done0 = turn.moves.length; busy = true; refreshUI();
      setTimeout(async () => {
        busy = false;
        if (serial !== gameSerial || phase !== "playing" || turn.side !== playerSide || turn.moves.length !== done0) return;   // the game moved on while we waited
        ui.toast("Only one play — made for you", 1300);
        for (const m of moves) { if (phase !== "playing" || serial !== gameSerial) return; if (!nextMovesNow().some((x) => E.sameMove(x, m))) break; await playStep(m); }
        afterStep();
      }, 520);
    }
  }
  function endTurn(o) {
    o = o || {};
    if (phase !== "playing") return;
    const mover = turn.side;
    clock.stop(); deselect(true); fx.hint = null;
    const dice = turn.dice || [0, 0], san = (turn.moves.length ? E.notate(mover, turn.moves) : "no legal move");
    moveLog.push({ side: sideKey(mover), san: dice[0] + "-" + dice[1] + ": " + san });
    const steps = turn.moves.map((m) => [m.from, m.to, m.die]);
    const res = E.result(st);
    if (res) { refreshFX(); refreshUI(); finish({ winner: res.winner, kind: res.kind, points: res.kind * cube.value, reason: "bore off all fifteen checkers" }); if (netMode && online && !o.remote) { try { online.localMoved({ dice, steps }); } catch (e) {} } return; }
    side = -mover; turn = { side, dice: null, rem: [], moves: [], rolled: false, opening: false };
    if (netMode && online && !o.remote) { try { online.localMoved({ dice, steps }); } catch (e) {} }
    refreshFX(); refreshUI(); startTurnClock();
    beginTurn();
  }
  function canDouble(s) { return cube.enabled && !netMode && cube.value < 64 && (cube.owner === null || cube.owner === s) && phase === "playing" && turn.side === s && !turn.rolled && !turn.opening; }
  function beginTurn() {
    if (phase !== "playing") return;
    refreshUI();
    if (turn.side === playerSide) {
      if (netMode) { humanStarts.length = 0; return; }   // the dice cup waits for the player to press it
      humanStarts.push(snapNow());
      if (turn.rolled) return afterRoll();
      // cup ready: it glows and the hint floats over it; the roll only starts when the player presses it
    } else if (!netMode) {
      setTimeout(aiTurn, 300);
    }
  }
  async function rollForSide(s, forcedDice) {
    if (phase !== "playing" || busy || turn.rolled) return;
    busy = true; hideDice(); refreshUI();
    const vals = forcedDice || E.rollDice(), serial = gameSerial;   // the roll is decided here, at the moment of the press
    await rollWithCup(s, vals);
    if (serial !== gameSerial || phase !== "playing") return;
    turn.dice = vals; turn.rem = E.diceList(vals); turn.rolled = true; busy = false;
    if (s === playerSide && vals[0] === vals[1]) award("double_trouble");
    afterRoll();
  }
  function afterRoll() {
    refreshFX(); refreshUI();
    const nm = nextMovesNow();
    if (!nm.length) {
      const serial = gameSerial;
      banner("NO LEGAL MOVE", 0xe6c565, 1400); ui.toast(turn.side === playerSide ? "You can't move with this roll" : (netMode ? "Opponent can't move" : "The computer can't move"), 1500);
      setTimeout(() => { if (serial === gameSerial && phase === "playing" && !busy) endTurn(); }, 1500);
      return;
    }
    if (turn.side === playerSide) { if (!netMode && humanStarts.length) humanStarts[humanStarts.length - 1] = snapNow(); if (!netMode) autoIfForced(); return; }
    if (!netMode && turn.side === aiSide) aiPlay();
  }
  async function aiTurn() {
    if (phase !== "playing" || netMode || busy || thinking || turn.side !== aiSide) return;
    const token = ++aiToken, serial = gameSerial; thinking = true; refreshUI();
    const t0 = performance.now();
    if (!turn.rolled && canDouble(aiSide)) {
      const r = await engine.cube({ side: aiSide, mode: "double", cube: { value: cube.value, owner: cube.owner }, p: Array.from(st.p), bar: st.bar.slice(), off: st.off.slice() });
      if (token !== aiToken || serial !== gameSerial || phase !== "playing") return;
      if (r && r.yes) {
        thinking = false; refreshUI();
        const take = await ui.confirm({ title: "Computer doubles to " + (cube.value * 2), text: "Take it and play on for " + (cube.value * 2) + " points (you'll own the cube), or pass and give up " + cube.value + " point" + (cube.value === 1 ? "" : "s") + "?", ok: "Take", cancel: "Pass", okTone: "pri" });
        if (serial !== gameSerial || phase !== "playing") return;
        if (!take) { finish({ winner: aiSide, kind: 1, points: cube.value, reason: "you passed the double" }); return; }
        cube.value *= 2; cube.owner = playerSide; await placeCube(true); refreshUI(); thinking = true;
      }
    }
    const rest = 380 - (performance.now() - t0); if (rest > 0) await sleep(rest);
    if (token !== aiToken || serial !== gameSerial || phase !== "playing") return;
    thinking = false;
    if (!turn.rolled) await rollForSide(aiSide); else afterRoll();
  }
  async function aiPlay() {
    if (phase !== "playing" || turn.side !== aiSide || netMode) return;
    const token = ++aiToken, serial = gameSerial; thinking = true; refreshUI();
    const t0 = performance.now();
    const res = await engine.turn(Object.assign({ side: aiSide, dice: turn.dice, dl: turn.rem.length === 4 || turn.rem.length === 2 && turn.moves.length === 0 ? undefined : turn.rem, level: aiLevelKey }, arrays()));
    if (res === undefined || token !== aiToken || serial !== gameSerial || phase !== "playing") return;
    const rest = 650 - (performance.now() - t0); if (rest > 0) await sleep(rest);
    if (token !== aiToken || serial !== gameSerial || phase !== "playing") return;
    thinking = false;
    let moves = res && res.moves ? res.moves : [];
    const ok = (ms) => { let s2 = E.clone(st), rem = turn.rem.slice(); for (const m of ms) { const nm = E.nextMoves(s2, aiSide, rem, turn.dice); if (!nm.some((x) => E.sameMove(x, m))) return false; E.apply(s2, aiSide, m); rem = without(rem, m.die); } return true; };
    if (!moves.length || !ok(moves)) { const ts = E.turns(st, aiSide, turn.dice, turn.rem); moves = ts.length ? ts[(Math.random() * ts.length) | 0].moves : []; }
    for (const m of moves) { if (token !== aiToken || serial !== gameSerial || phase !== "playing") return; await playStep(m); await sleep(120); }
    if (serial === gameSerial && phase === "playing") { await sleep(260); endTurn(); }
  }
  function finish(res) {
    if (phase === "ended") return;
    phase = "ended"; busy = false; thinking = false; aiToken++; engine.cancel(); clock.stop(); gameResult = res; deselect(true); fx.hint = null;
    const win = res.winner === playerSide, pts = res.points || 1;
    if (!netMode) { if (win) session.you += pts; else session.cpu += pts; }
    try { S.end(win); } catch (e) {}
    if (win && !netMode) awardWin(res);
    banner(win ? "YOU WIN" : "YOU LOSE", win ? 0x58d68d : 0xff6b57, 1000);
    refreshFX(); refreshUI();
    const kindTxt = res.kind === 3 ? "backgammon" : (res.kind === 2 ? "gammon" : "single game");
    const title = win ? "You win!" : "You lose";
    const text = (win ? "You won — " : "You lost — ") + res.reason + ".<br>" + (res.kind > 1 ? kindTxt.charAt(0).toUpperCase() + kindTxt.slice(1) + " · " : "") + pts + " point" + (pts === 1 ? "" : "s") + (cube.enabled && cube.value > 1 ? " (cube " + cube.value + ")" : "") + (netMode ? "" : "<br>Session score: you " + session.you + " – computer " + session.cpu);
    const serial = gameSerial;
    setTimeout(() => { if (serial === gameSerial) endScreen(win ? "win" : "loss", title, text); }, 1100);
  }
  function awardWin(res) {   // the human beat the computer; every award is judged on how this game actually went
    const rank = LEVELS_UI.findIndex((l) => l.key === aiLevelKey);   // gentle 0 · casual 1 · sharp 2 · expert 3
    award("first_win");
    const live = !(testDriven && !achTest), w = live ? ach.bump("wins") : 0;
    if (w >= 10) award("wins_10");
    if (rank >= 1) award("win_casual");
    if (rank >= 2) award("win_sharp");
    if (rank >= 3) award("win_expert");
    if (res.kind >= 2) award("win_gammon");
    if (res.kind === 3) award("win_backgammon");
    if (gstats.hitsTaken >= 3) award("comeback_win");
    if (cube.value >= 4) award("cube_four");
    if (rank >= 1 && !gstats.assist) award("pure_win");
  }
  function endScreen(kind, title, text) {
    if (phase !== "ended" || !ui) return;
    const buttons = netMode ? [{ id: "menu", label: "Back to menu", primary: true }, { id: "review", label: "Review board" }]
      : [{ id: "rematch", label: "Rematch", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review board" }];
    ui.showResult({ kind, title, text, buttons }).then((id) => {
      if (id === "rematch") rematch(); else if (id === "new") goMenu(); else if (id === "menu") { try { location.reload(); } catch (e) {} }
    });
  }

  // ── input ───────────────────────────────────────────────────────────────────
  function topOf(src) { const stack = src === BAR ? barStacks[sIdx(turn.side)] : pointStacks[src]; return stack[stack.length - 1]; }
  function selectSource(src) {
    const opts = buildOptions(src);
    if (!opts.length) return false;
    deselect(true); selected = src; options = opts; const v = topOf(src); if (v) v.sel = true; refreshFX(); return true;
  }
  function pickLoc(clientX, clientY) {
    const objs = []; for (const id in views) { const v = views[id]; if (!v.dead) objs.push(v.group); }
    const hp = kernel.raycast(clientX, clientY, objs);
    if (hp.length) {
      let o = hp[0].object; while (o && !(o.userData && o.userData.pid)) o = o.parent;
      if (o) { const v = views[o.userData.pid]; if (v) { for (let i = 0; i < 24; i++) if (pointStacks[i].includes(v)) return i; if (barStacks[0].includes(v) || barStacks[1].includes(v)) return BAR; if (offStacks[0].includes(v)) return "off0"; if (offStacks[1].includes(v)) return "off1"; } }
    }
    const hg = kernel.raycast(clientX, clientY, [groundPlane]);
    return hg.length ? pointAtXZ(hg[0].point.x, hg[0].point.z) : -9;
  }
  // ── the dice cup: hit-testing, "can it be pressed now?", and the press itself ─────────────────
  const _pv = new THREE.Vector3(), _pr = new THREE.Vector3(), _pt = new THREE.Vector3();
  function toScreen(v) { _pv.copy(v).project(kernel.camera); const r = kernel.renderer.domElement.getBoundingClientRect(); return { x: r.left + (_pv.x * 0.5 + 0.5) * r.width, y: r.top + (1 - (_pv.y * 0.5 + 0.5)) * r.height }; }
  function cupScreenCircle() {   // the player's cup on screen: centre + a generous radius (never under 30px, i.e. a 60px circle)
    const c = cupOf(playerSide), ctr = new THREE.Vector3(c.x, CUP_BASE_Y + CUP_H * 0.5, c.z), a = toScreen(ctr);
    kernel.camera.updateMatrixWorld(); const b = toScreen(_pr.setFromMatrixColumn(kernel.camera.matrixWorld, 0).multiplyScalar(4.4).add(ctr));
    return { x: a.x, y: a.y, r: Math.max(30, Math.hypot(b.x - a.x, b.y - a.y)) };
  }
  function cupHit(cx, cy) { const k = cupScreenCircle(); return Math.hypot(cx - k.x, cy - k.y) <= k.r; }
  const canPressCup = () => phase === "playing" && !busy && !thinking && !(ui && ui.hasModal()) && !(shell && shell.phase === "paused")
    && ((openingWait != null && turn.opening) || (!turn.opening && turn.side === playerSide && !turn.rolled));
  function pressCup() {   // what a real press does: nothing happens until the player asks for it
    if (!canPressCup()) return false;
    S.unlock();
    if (openingWait) { const w = openingWait; openingWait = null; w.resolve(true); return true; }
    rollForSide(playerSide); return true;
  }
  function updateCups(time) {   // glow + bob while a roll is wanted, and keep the hint pill over the player's cup
    const can = canPressCup(), mine = cupOf(playerSide), pulse = 0.5 + 0.5 * Math.sin(time * 4.2);
    if (!can) mine.hover = false;
    for (const c of cups) {
      const hot = can && c === mine;
      c.glow.material.opacity = hot ? (0.28 + 0.34 * pulse) * (c.hover ? 1.35 : 1) : 0;
      c.glow.scale.setScalar(CUPS * 0.92 * (1 + (hot ? 0.07 * pulse : 0)));
      c.mats.trim.emissiveIntensity = hot ? 0.25 + 0.7 * pulse : 0;
      if (!c.active) c.root.position.y = CUP_BASE_Y + (hot ? 0.2 + 0.22 * pulse + (c.hover ? 0.5 : 0) : 0);
    }
    if (ui) {
      if (can) { const k = cupScreenCircle(), sp = { x: k.x, y: k.y - k.r * 0.85 - 4 }, r = ui.root.getBoundingClientRect(); ui.setCupHint({ show: true, text: r.width < 560 ? "Tap to roll" : (turn.opening ? "Tap your cup to roll \u00b7 high die starts" : "Tap the cup to roll"), x: sp.x - r.left, y: sp.y - r.top }); }
      else ui.setCupHint({ show: false });
    }
  }
  function handleClick(clientX, clientY) {
    if (phase !== "playing" || busy || thinking || (ui && ui.hasModal())) return;
    S.unlock();
    if (canPressCup()) { if (cupHit(clientX, clientY)) pressCup(); else ui.toast("Tap your dice cup to roll", 1400); return; }
    if (turn.side !== playerSide || !turn.rolled) return;
    const loc = pickLoc(clientX, clientY), mySi = sIdx(turn.side);
    if (selected != null) {
      let dest = loc;
      if (loc === "off" + mySi) dest = OFF;
      const opt = options.find((o) => o.to === dest) || (loc === selected ? options.find((o) => o.to === OFF) : null);
      if (opt) { playChain(opt.chain); return; }
      if (typeof loc === "number" && (loc >= 0 || loc === BAR) && loc !== selected && selectSource(loc)) { S.select(); return; }
      deselect(); return;
    }
    if ((typeof loc === "number") && (loc >= 0 || loc === BAR)) { if (selectSource(loc)) S.select(); else if (loc === BAR || pointStacks[loc].length) { const top = loc === BAR ? barStacks[mySi][0] : pointStacks[loc][0]; if (top && top.side === playerSide) ui.toast(st.bar[mySi] > 0 && loc !== BAR ? "You have a checker on the bar — enter it first" : "That checker can't move with this roll", 1500); } }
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
    if (ev.pointerType !== "mouse" || _hoverQ || phase !== "playing" || busy) return;
    _hoverQ = true;
    requestAnimationFrame(() => {
      _hoverQ = false;
      try {
        if (canPressCup()) { const h = cupHit(ev.clientX, ev.clientY); cupOf(playerSide).hover = h; canvas.style.cursor = h ? "pointer" : ""; return; }
        if (turn.side !== playerSide) return;
        const loc = pickLoc(ev.clientX, ev.clientY); let hand = false;
        if (turn.rolled) {
          if (selected != null) hand = options.some((o) => o.to === loc || (o.to === OFF && loc === "off" + sIdx(turn.side))) || (typeof loc === "number" && nextMovesNow().some((m) => m.from === loc));
          else hand = typeof loc === "number" && nextMovesNow().some((m) => m.from === loc);
        }
        canvas.style.cursor = hand ? "pointer" : "";
      } catch (e) {}
    });
  });

  // ── roll / double / hint / take-back / resign ───────────────────────────────
  async function offerDouble() {
    if (!canDouble(playerSide) || busy || thinking) return;
    const next = cube.value * 2;
    if (!(await ui.confirm({ title: "Double to " + next + "?", text: "The computer may take (play on for " + next + " points, owning the cube) or pass (you win " + cube.value + " point" + (cube.value === 1 ? "" : "s") + ").", ok: "Double", cancel: "Cancel", okTone: "pri" }))) return;
    thinking = true; refreshUI(); ui.toast("The computer is considering…", 2600);
    const token = aiToken, serial = gameSerial;
    const r = await engine.cube({ side: aiSide, mode: "take", cube: { value: cube.value, owner: cube.owner }, p: Array.from(st.p), bar: st.bar.slice(), off: st.off.slice() });
    if (serial !== gameSerial || phase !== "playing" || token !== aiToken) return;
    await sleep(500); thinking = false;
    if (r && r.yes === false) { banner("COMPUTER PASSES", 0x58d68d, 1600); finish({ winner: playerSide, kind: 1, points: cube.value, reason: "the computer passed your double" }); return; }
    cube.value = next; cube.owner = aiSide; await placeCube(true); banner("COMPUTER TAKES", 0xe6c565, 1300); ui.toast("Cube is now " + cube.value + " — the computer owns it", 1800);
    refreshUI(); beginTurn();
  }
  function hideHint() { if (fx.hint) { fx.hint = null; refreshFX(); } }
  async function showHint() {
    if (netMode || phase !== "playing" || busy || thinking || turn.side !== playerSide || !turn.rolled || !nextMovesNow().length) return;
    ui.toast("Looking for a good play…", 3000);
    const token = aiToken, serial = gameSerial, side0 = turn.side;
    const res = await engine.turn(Object.assign({ side: side0, dice: turn.dice, dl: turn.moves.length ? turn.rem : undefined, level: "expert" }, arrays()));
    if (!res || !res.moves || !res.moves.length || token !== aiToken || serial !== gameSerial || phase !== "playing" || turn.side !== side0) return;
    deselect(true); fx.hint = res.moves; gstats.assist = true; refreshFX();
    ui.toast("Try " + E.notate(side0, res.moves), 3200);
  }
  function takeBack() {
    if (netMode || busy || (phase !== "playing" && phase !== "ended")) return;
    if (clock.enabled && (clock.get("w") <= 0 || clock.get("b") <= 0)) { ui.toast("No time left on the clock — a move can't be taken back"); return; }
    aiToken++; engine.cancel(); thinking = false; clock.stop();
    let target = null, partial = false;
    const myTurn = phase === "playing" && turn.side === playerSide;
    if (myTurn && turn.moves.length && snaps.length) { target = snaps.pop(); partial = true; }          // undo my last checker move
    else if (myTurn) { if (humanStarts.length >= 2) { humanStarts.pop(); target = humanStarts[humanStarts.length - 1]; } }   // back to the start of my previous turn (same dice)
    else if (humanStarts.length) target = humanStarts[humanStarts.length - 1];
    if (!target) { ui.toast("Nothing to take back"); startTurnClock(); return; }
    gstats.assist = true;
    ui.closeModal(); fx.hint = null; busy = true;
    if (phase === "ended" && gameResult && !netMode) { if (gameResult.winner === playerSide) session.you -= gameResult.points || 1; else session.cpu -= gameResult.points || 1; }
    phase = "playing"; gameResult = null;
    restoreSnap(target); if (!partial) snaps = [];
    hideDice(); deselect(true); spawnViewsFromState(); placeCube(false);
    if (turn.dice) { const d = turn.dice; d.forEach((v, n) => { const dn = getDie(n); dn.value = v; dn.used = false; dn.mesh.material = diceMats(sideKey(turn.side)).map((m) => m.clone()); const sp = diceSpot(turn.side, n, 2); dn.mesh.position.copy(sp); dn.mesh.quaternion.copy(upQuat(v)); dn.mesh.scale.setScalar(DIE); dn.mesh.visible = true; }); }
    busy = false; startTurnClock(); refreshFX(); refreshUI();
    if (turn.side === aiSide && !netMode) setTimeout(aiTurn, 450);
  }
  async function resignGame() {
    if (phase !== "playing") return;
    if (netMode && online) { try { online.sendRaw("resign", {}); } catch (e) {} }
    finish({ winner: -playerSide, kind: 1, points: cube.value, reason: "you resigned" });
  }
  function movesText() {
    let body = ""; for (let i = 0; i < moveLog.length; i++) body += (i % 2 === 0 ? (Math.floor(i / 2) + 1) + ") " : "   ") + moveLog[i].san + (i % 2 === 0 ? "" : "\n");
    return `[Event "ForgeFlow Games casual game"]\n[Site "forgeflowgames.com"]\n[Game "Backgammon"]\n[White "${playerSide === W ? "Player" : (netMode ? "Opponent" : "Computer")}"]\n[Black "${playerSide === B ? "Player" : (netMode ? "Opponent" : "Computer")}"]\n\n${body}\n`;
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
      case "cup": case "roll": pressCup(); break;
      case "ach": ach.openPanel(); break;
      case "double": offerDouble(); break;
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
    else if (k === "d" && !netMode) offerDouble();
    else if (k === " " || k === "enter") { if (canPressCup()) { e.preventDefault(); pressCup(); } }
  });

  // ── UI refresh ──────────────────────────────────────────────────────────────
  function refreshUI() {
    if (!ui) return;
    const you = sideKey(playerSide), lv = levelByKey(aiLevelKey), myP = pipsOf(playerSide), opP = pipsOf(-playerSide);
    const mySi = sIdx(playerSide), opSi = sIdx(-playerSide);
    ui.setPlayers({ youSide: you, youName: "You", youSub: sideName(playerSide) + " · " + myP + " pips", oppName: netMode ? "Opponent" : "Computer", oppSub: (netMode ? "Online" : lv.label) + " · " + opP + " pips" });
    ui.setOff({ w: st.off[0], b: st.off[1] }, you);
    ui.setMoves(moveLog);
    ui.setCubeLine(cube.enabled ? "Doubling cube: " + (cube.value === 1 ? "64 (centred)" : cube.value + (cube.owner === null ? " (centred)" : cube.owner === playerSide ? " · you own it" : " · computer owns it")) : "");
    const myTurn = phase === "playing" && turn.side === playerSide;
    let tone = "you", text, sub = "Ivory " + st.off[0] + " off · Ebony " + st.off[1] + " off";
    if (phase === "ended") { tone = "over"; const r = gameResult; text = !r ? "Game over" : (r.winner === playerSide ? "You win" : "You lose"); sub = r ? r.reason : sub; }
    else if (thinking) { tone = "think"; text = "Computer is thinking…"; }
    else if (busy) { tone = "opp"; text = turn.rolled ? "Moving…" : "Rolling…"; }
    else if (turn.opening && openingWait) { text = "Opening roll"; sub = "Tap your dice cup to roll"; }
    else if (myTurn && !turn.rolled) { text = "Your roll"; sub = canDouble(playerSide) ? "Tap your cup \u2014 or double first" : "Tap your dice cup to roll"; }
    else if (myTurn) { text = "Your move"; sub = turn.rem.length ? turn.rem.length + " move" + (turn.rem.length === 1 ? "" : "s") + " left · " + turn.rem.join(" · ") : sub; if (st.bar[mySi] > 0) sub = "You're on the bar — enter first · " + sub; }
    else { tone = "opp"; text = netMode ? "Opponent's turn" : "Computer's move"; }
    ui.setStatus({ tone, text, sub });
    // dice tiles
    const list = [];
    if (turn.dice) { const dbl = turn.dice[0] === turn.dice[1], total = dbl ? 4 : 2, remArr = turn.rem.slice(); const vals = dbl ? [turn.dice[0], turn.dice[0], turn.dice[0], turn.dice[0]] : [turn.dice[0], turn.dice[1]]; vals.forEach((v) => { const i = remArr.indexOf(v); if (i >= 0) { remArr.splice(i, 1); list.push({ v, used: false }); } else list.push({ v, used: true }); }); void total; }
    ui.setDice(list, sideKey(turn.side));
    const canRoll = phase === "playing" && turn.side === playerSide && !turn.rolled && !busy && !thinking;
    ui.setRollBar({ double: canRoll && canDouble(playerSide) });
    const idle = phase === "playing" && !busy && !thinking;
    ui.setEnabled({ undo: !netMode && !busy && (phase === "playing" || phase === "ended") && (moveLog.length > 0 || turn.moves.length > 0), hint: !netMode && idle && myTurn && turn.rolled && nextMovesNow().length > 0, double: !netMode && idle && myTurn && canDouble(playerSide), resign: phase === "playing", new: !netMode });
    if (netMode) onlineStatusRefresh();
  }

  // ── game lifecycle ──────────────────────────────────────────────────────────
  let shell = null;
  function resetGameState() {
    aiToken++; engine.cancel(); thinking = false;
    st = E.newState(); side = W; turn = { side: W, dice: null, rem: [], moves: [], rolled: false, opening: false };
    cube.enabled = !netMode && !!prefs.cube; cube.value = 1; cube.owner = null;
    snaps = []; moveLog = []; humanStarts = []; selected = null; options = []; fx.last = []; fx.hint = null; gameResult = null;
    gstats = { hitsTaken: 0, assist: false }; openingWait = null;
  }
  let openingWait = null, testAutoPress = false;   // set while the human has to press their cup for the opening roll
  const waitForCupPress = () => new Promise((resolve) => { openingWait = { resolve }; refreshUI(); if (testAutoPress) setTimeout(pressCup, 60); });
  async function openingRoll(serial) {
    turn.opening = true; busy = false; refreshUI();
    for (let tries = 0; tries < 6; tries++) {
      hideDice(); busy = false;
      await waitForCupPress();                                   // the player presses THEIR cup; nothing is rolled before that
      if (serial !== gameSerial || phase !== "playing") return;
      busy = true; refreshUI();
      const mine = E.rollDie();                                  // each side throws one die from its own cup, on its own half
      await rollWithCup(playerSide, [mine], { nodes: [sIdx(playerSide)], spots: [diceSpot(playerSide, 0, 1)] });
      if (serial !== gameSerial || phase !== "playing") return;
      await sleep(250);
      const theirs = E.rollDie();
      await rollWithCup(aiSide, [theirs], { nodes: [sIdx(aiSide)], spots: [diceSpot(aiSide, 0, 1)] });
      if (serial !== gameSerial || phase !== "playing") return;
      const a = playerSide === W ? mine : theirs, b = playerSide === W ? theirs : mine;   // a = Ivory's die, b = Ebony's
      diceNodes[0].value = a; diceNodes[1].value = b;
      if (a === b) { banner("TIE \u2014 ROLL AGAIN", 0xe6c565, 1100); await sleep(1100); continue; }
      const first = a > b ? W : B;
      banner((first === playerSide ? "YOU OPEN" : (netMode ? "OPPONENT OPENS" : "COMPUTER OPENS")) + " · " + Math.max(a, b) + "-" + Math.min(a, b), first === playerSide ? 0x58d68d : 0xffb089, 1700);
      await sleep(1100);
      side = first; turn = { side: first, dice: [Math.max(a, b), Math.min(a, b)], rem: E.diceList([Math.max(a, b), Math.min(a, b)]), moves: [], rolled: true, opening: false };
      // the two dice now show the opening roll in the opener's colour
      diceNodes[0].mesh.material = diceMats(sideKey(first)).map((m) => m.clone()); diceNodes[1].mesh.material = diceMats(sideKey(first)).map((m) => m.clone());
      diceNodes[0].value = turn.dice[0]; diceNodes[1].value = turn.dice[1];
      await Promise.all([0, 1].map((n) => { const m = diceNodes[n].mesh, to = diceSpot(first, n, 2), q0 = m.quaternion.clone(), q1 = upQuat(turn.dice[n]), p = { t: 0 }, from = m.position.clone(), tq = new THREE.Quaternion(); return tw({ target: p, to: { t: 1 }, duration: 0.45, ease: ease.smooth, onUpdate: () => { m.position.lerpVectors(from, to, p.t); m.position.y = DIE / 2 + Math.sin(p.t * Math.PI) * 2.2; tq.copy(q0).slerp(q1, p.t); m.quaternion.copy(tq); } }); }));
      busy = false; refreshUI(); startTurnClock();
      if (first === playerSide) { humanStarts.push(snapNow()); afterRoll(); } else afterRoll();
      return;
    }
    // six ties in a row: just let White start with a normal roll
    busy = false; side = W; turn = { side: W, dice: null, rem: [], moves: [], rolled: false, opening: false }; startTurnClock(); beginTurn();
  }
  function beginGame() {
    phase = "playing"; busy = true;
    resetGameState(); clearViews(); hideDice(); refreshFXReset();
    if (!netMode) { const pick = prefs.side === "x" ? (Math.random() < 0.5 ? W : B) : (prefs.side === "b" ? B : W); playerSide = pick; aiSide = -pick; }
    updateLabels();
    if (orbit) orbit.autoRotate = false;
    const serial = ++gameSerial; clockPausedByMenu = false;
    clock.configure(netMode ? 0 : (prefs.minutes | 0) * 60000);
    ui.closeModal(); ui.show(); ui.setOnlineMode(netMode);
    spawnViewsFromState(); setViewSide(playerSide, true); placeCube(false); setCupsVisible(true);
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const _arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", _arm); window.removeEventListener("keydown", _arm); }; window.addEventListener("pointerdown", _arm); window.addEventListener("keydown", _arm); } catch (e) {}
    refreshFX(); refreshUI(); S.unlock();
    const go = () => { if (serial !== gameSerial || phase !== "playing") return; busy = false; if (netMode) { side = W; turn = { side: W, dice: null, rem: [], moves: [], rolled: false, opening: false }; startTurnClock(); beginTurn(); } else openingRoll(serial); };
    setTimeout(go, 1500);
  }
  function refreshFXReset() { for (const o of pointOverlays) o.visible = false; for (const o of trayOverlays) o.visible = false; }
  function rematch() { if (shell) shell.phase = "playing"; beginGame(); }
  function goMenu() {
    aiToken++; engine.cancel(); thinking = false; busy = false; gameSerial++; clock.stop(); ui.setClocks({ enabled: false });
    phase = "menu"; fx.last = []; fx.hint = null; selected = null; options = [];
    st = E.newState(); moveLog = []; snaps = []; turn = { side: W, dice: null, rem: [], moves: [], rolled: false, opening: false }; cube.enabled = false; hideDice();
    playerSide = W; updateLabels(); spawnViewsFromState(); refreshFXReset(); placeCube(false); openingWait = null; setCupsVisible(false);
    ui.closeModal(); ui.hide();
    setViewSide(W, false); if (orbit) orbit.autoRotate = true;
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }

  // ── build the scene + UI ────────────────────────────────────────────────────
  ui = createBackgammonUI({
    parent: kernel.parent, themes: BOARD_THEMES, themeOrder: BOARD_THEME_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { action: onUIAction, theme: (id) => applyBoardTheme(id, true), pref: (k, v) => { savePrefs(); if (k === "coords") setCoords(v); else refreshFX(); } },
  });
  buildBoard();
  updateLabels(); spawnViewsFromState(); setViewSide(W, false);
  orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35;
  (function () { const savedCube = cube.enabled; cube.enabled = false; placeCube(false); cube.enabled = savedCube; })();

  // ── shell wiring (title / pause / how-to) ───────────────────────────────────
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent,
      title: content.title || "Backgammon",
      tagline: content.tagline || "Calm, classic backgammon in 3D.",
      music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => l.label),
      defaultDifficulty: levelByKey(prefs.level).label,
      howTo: [
        { h: "GOAL", p: "Race all fifteen of your checkers around the board into your home board (the bottom-right quarter), then bear them off. The first to bear off all fifteen wins." },
        { h: "ROLL", p: "Press your <b>dice cup</b> \u2014 the leather cup on the table beside your edge of the board; it glows and a hint floats over it when it is your turn to roll (<b>Space</b> or <b>Enter</b> does the same). The cup shakes and the two dice pour out onto the board; nothing is ever rolled for you. Each die is a separate move; <b>doubles</b> give you four moves of that number. You must play as many dice as you legally can, and if only one die can be played it must be the higher one." },
        { h: "MOVE", p: "Click a checker, then a lit point. Green points are open, orange points <b>hit</b> a lone enemy checker and send it to the bar. A point with two or more enemy checkers is blocked. To use both dice with one checker, click the far point." },
        { h: "BAR", p: "A checker on the bar must come back in on the opponent's home board before you can play anything else. If the point is blocked you lose that die." },
        { h: "BEAR OFF", p: "Once all fifteen are in your home board you can bear off: click the checker again, or click the tray at the right edge. A die larger than your furthest checker takes that checker off." },
        { h: "SCORE", p: "A win is 1 point. If your opponent has borne off nothing it is a <b>gammon</b> (2); if they're also stuck on the bar or in your home board it's a <b>backgammon</b> (3). With the doubling cube on, points are multiplied by the cube." },
        { h: "CUBE", p: "Before you roll you may <b>double</b> (D): the computer takes or passes. If it takes, the cube doubles and it owns the next double. Passing loses the current stake. The cube is off by default — enable it on the title screen." },
        { h: "TOOLS", p: "<b>Take back</b> (Z) undoes your last checker or, at the start of a turn, your previous turn (you keep the same roll). <b>Hint</b> (H) shows a strong play. Rotate with <b>Q</b>/<b>E</b>, flip with <b>R</b>, top view <b>T</b>; right-drag to orbit." },
      ],
      onPlay: (d) => { testDriven = false; setAIDifficulty(d); beginGame(); },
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
          const group = (label, items, getter, setter, minW) => {
            sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", label));
            const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
            const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = String(b.dataset.v) === String(getter()) ? "2px solid #7CFC9A" : "none"; });
            items.forEach(([v, text, aria]) => { const b = mk("button", CHIP + (minW ? ";min-width:" + minW + "px;padding:9px 12px" : ""), text); b.dataset.v = v; b.setAttribute("aria-label", aria || text); b.onclick = () => { setter(v); savePrefs(); mark(); }; r.appendChild(b); });
            mark(); sec.appendChild(r);
          };
          group("YOU PLAY AS", [["w", "● Ivory", "Play as Ivory"], ["x", "⚄ Random", "Play as a random colour"], ["b", "● Ebony", "Play as Ebony"]], () => prefs.side, (v) => { prefs.side = v; });
          group("DOUBLING CUBE", [["0", "Off"], ["1", "On"]], () => (prefs.cube ? "1" : "0"), (v) => { prefs.cube = v === "1"; }, 84);
          group("TIME PER PLAYER", [[0, "No clock", "No clock"], [5, "5 min", "5 minutes per player"], [10, "10 min", "10 minutes per player"], [15, "15 min", "15 minutes per player"]], () => prefs.minutes | 0, (v) => { prefs.minutes = +v; }, 84);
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
    try { if (new URLSearchParams(location.search).get("mode") === "online") { shell.hide(); shell.phase = "playing"; startOnline(); } } catch (e) {}
  } else { beginGame(); }

  // ── online multiplayer (lazy relay: ffg_online) ─────────────────────────────
  function onlineStatus(o) {
    if (!o) { if (_onlineHud) _onlineHud.style.display = "none"; return; }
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
  function onlineStatusRefresh() { /* the relay pushes its own status */ }
  async function applyRemoteTurn(p) {   // the opponent's whole turn: their dice and the checker moves they played
    if (!p || !p.dice) return;
    const serial = gameSerial; busy = false;
    if (turn.side === playerSide || phase !== "playing") return;
    hideDice(); busy = true; refreshUI();
    const dice = [p.dice[0] | 0, p.dice[1] | 0];
    await rollWithCup(turn.side, dice);   // the opponent's cup shakes and pours the very dice they rolled
    if (serial !== gameSerial || phase !== "playing") return;
    turn.dice = dice; turn.rem = E.diceList(dice); turn.rolled = true; busy = false; refreshUI();
    for (const stp of (p.steps || [])) {
      const nm = E.nextMoves(st, turn.side, turn.rem, turn.dice), m = nm.find((x) => x.from === stp[0] && x.to === stp[1] && x.die === stp[2]);
      if (!m) { try { console.warn("[online] illegal remote step", stp); } catch (e) {} break; }
      await playStep(m); await sleep(120);
    }
    await sleep(200);
    endTurn({ remote: true });
  }
  function buildOnlineIface() {
    return {
      parent: kernel.parent,
      gameId: "backgammon",
      onLobbyOpen: () => { if (orbit) orbit.autoRotate = false; },
      onLobbyBack: () => { netMode = false; phase = "menu"; onlineStatus(null); ui.hide(); if (shell) shell.start(); },
      onPeerMessage: (t) => { if (t === "resign" && phase === "playing") finish({ winner: playerSide, kind: 1, points: 1, reason: "your opponent resigned" }); },
      startGame: (isHost) => {
        netMode = true;
        playerSide = isHost ? W : B; aiSide = -playerSide;   // host plays Ivory (rolls first)
        onlineStatus({ myTurn: isHost, banner: isHost ? "You play Ivory" : "You play Ebony", secsLeft: null });
        beginGame();
      },
      isMyTurn: () => phase === "playing" && turn.side === playerSide,
      isOver: () => phase === "ended",
      applyRemoteMove: (p) => applyRemoteTurn(p),
      randomMove: async () => {   // out of time: roll if needed and play the rest of the turn at random
        if (phase !== "playing" || turn.side !== playerSide) return;
        const serial = gameSerial;
        if (!turn.rolled) { if (busy) return; await rollForSide(playerSide); }
        for (let guard = 0; guard < 6 && phase === "playing" && serial === gameSerial && turn.side === playerSide; guard++) {
          const nm = nextMovesNow(); if (!nm.length) break;
          while (busy) await sleep(50);
          await playStep(nm[(Math.random() * nm.length) | 0]);
        }
        if (phase === "playing" && serial === gameSerial && turn.side === playerSide) endTurn();
      },
      setStatus: (s) => onlineStatus(s),
      end: (victory, sub) => { if (phase === "ended") return; phase = "ended"; deselect(true); onlineStatus(null); banner(victory ? "YOU WIN" : "YOU LOSE", victory ? 0x58d68d : 0xff6b57, 1000); setTimeout(() => { if (shell) shell.end(victory, sub || ""); }, 1200); },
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
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") + "\ncheckers " + Object.keys(views).length + "\nengine " + (engine.usingWorker ? "worker" : "idle/fallback"); }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__BACKGAMMON_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks ──────────────────────────────────────────────────────────────
  const controller = {
    __test: {
      music: () => music.state(),
      // start({autoPress:true}) presses the player's cup for the opening roll by itself (tests only); without it the game waits for pressCup() / a real tap
      start: (o) => { testDriven = true; testAutoPress = !!(o && o.autoPress); if (shell) { shell.hide && shell.hide(); } beginGame(); return true; },
      pressCup: () => pressCup(),
      cupState: () => { const c = cupOf(playerSide), o = cupOf(aiSide); return { canPress: canPressCup(), opening: !!turn.opening, waitingOpening: !!openingWait, mine: { x: +c.x.toFixed(2), z: +c.z.toFixed(2), active: c.active, visible: c.root.visible }, theirs: { x: +o.x.toFixed(2), z: +o.z.toFixed(2), active: o.active }, hint: !!(ui && !ui.root.querySelector('[data-r="cupHint"]').classList.contains("cg-hidden")) }; },
      cupScreen: () => { const c = cupOf(playerSide), a = toScreen(new THREE.Vector3(c.x, CUP_BASE_Y + CUP_H * 0.5, c.z)); return { x: Math.round(a.x), y: Math.round(a.y) }; },
      state: () => ({ phase, turn: sideKey(turn.side), busy, thinking, rolled: turn.rolled, dice: turn.dice, rem: turn.rem.slice(), cube: { value: cube.value, owner: cube.owner && sideKey(cube.owner), enabled: cube.enabled }, off: st.off.slice(), bar: st.bar.slice(), checkers: Object.keys(views).length, moves: moveLog.length, player: sideKey(playerSide), result: gameResult && { winner: sideKey(gameResult.winner), kind: gameResult.kind, points: gameResult.points, reason: gameResult.reason } }),
      board: () => Array.from(st.p),
      roll: (a, b) => { testDriven = true; return rollForSide(turn.side, a ? [a, b] : null); },
      setDice: (a, b) => { testDriven = true; hideDice(); turn.dice = [a, b]; turn.rem = E.diceList([a, b]); turn.rolled = true; refreshFX(); refreshUI(); return true; },
      legal: () => nextMovesNow().map((m) => [m.from, m.to, m.die]),
      move: async (from, to, die) => { testDriven = true; while (busy) await sleep(60); const m = nextMovesNow().find((x) => x.from === from && x.to === to && (die == null || x.die === die)); if (!m) return false; await playStep(m); afterStep(); return true; },
      setBoard: (pts, bar, off, whoseTurn) => { testDriven = true; aiToken++; openingWait = null; gameSerial++; busy = false; thinking = false; hideDice(); st = E.fromArrays(pts, bar, off); side = whoseTurn === "b" ? B : W; turn = { side, dice: null, rem: [], moves: [], rolled: false, opening: false }; spawnViewsFromState(); refreshFX(); refreshUI(); return true; },
      endTurn: () => endTurn(), takeBack, hint: showHint, double: offerDouble, setCube: (on) => { cube.enabled = !!on; placeCube(false); refreshUI(); },
      engineMode: () => (engine.usingWorker ? "worker" : "other"),
      netInfo: () => ({ netMode, playerSide: sideKey(playerSide), turn: sideKey(turn.side), phase, myTurn: turn.side === playerSide, rolled: turn.rolled }),
      selectSrc: (s) => selectSource(s), options: () => options.map((o) => [o.to, o.chain.length]),
      ach: {   // nothing here awards a real achievement unless a test switches enable(true) on
        list: () => ach.list().map((a) => ({ slug: a.slug, tier: a.tier, earned: a.earned })),
        has: (slug) => ach.has(slug),
        enable: (on) => { achTest = !!on; return achTest; },
        unlock: (slug) => { if (!achTest) return false; return ach.unlock(slug); },
        counters: () => ({ wins: ach.get("wins") }),
        stats: () => ({ hitsTaken: gstats.hitsTaken, assist: gstats.assist }),
        finish: (winnerSide, kind, points) => { if (phase !== "playing") return false; finish({ winner: winnerSide === "b" ? B : W, kind: kind || 1, points: points || 1, reason: "test" }); return true; },
        setLevel: (k) => { aiLevelKey = k; return aiLevelKey; },
        setCube: (v) => { cube.enabled = true; cube.value = v; return cube.value; },
      },
      autoResolve: () => { let s = E.newState(), n = 0, sd = W; while (!E.result(s) && n < 1500) { const ts = E.turns(s, sd, E.rollDice()); if (ts.length) s = ts[(Math.random() * ts.length) | 0].state; sd = -sd; n++; } return { ended: !!E.result(s), turns: n }; },
    },
  };
  return controller;
});
