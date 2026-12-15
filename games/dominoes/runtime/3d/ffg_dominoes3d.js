/**
 * FFG runtime — 3d/ffg_dominoes3d.js  (ES module)
 * DOMINOES in 3D on the ffg_kernel_3d substrate — rebuilt in the backgammon / checkers games' image:
 *   · rules + AI live in sim/dominoes_engine.js (tested; expert = sampled look-ahead in a Web Worker, 4 levels)
 *   · real tile geometry (bevelled bone body, drilled pips with dark inlay, centre groove, patterned back)
 *   · 2, 3 or 4 players, draw or block game, quick round or a match to 50 / 100 / 150 / 200 points
 *   · a chain that snakes off both ends of the first tile (doubles crosswise) and always stays on the table
 *   · six table themes, side panel (players, scores, plays), take-back, hint, resign, optional round clock
 *   · achievements for signed-in players (ffg_achievements.js)
 * No online mode: a shared-deck online game cannot keep hands hidden over a relay with no server, so none ships.
 * Registers genre "dominoes3d".
 */
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./dominoes_themes.js" + _V);
const { createDominoesUI } = await import("./dominoes_ui.js" + _V);
const { createDominoesSfx } = await import("./dominoes_sfx.js" + _V);
const { createDominoesClock } = await import("./dominoes_clock.js" + _V);
const { createEngineClient } = await import("./dominoes_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./dominoes_achievements.js" + _V);
const { TABLE_THEMES, TABLE_THEME_ORDER, DEFAULT_TABLE_THEME } = Themes;

// the rules engine is a classic script (also used by the worker) — load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.DominoesEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "dominoes_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

const PREF_KEY = "ffg_dominoes_prefs";
const TILE_L = 2.0, TILE_W = 1.0, TH = 0.34;
const SEAT_COLORS = ["#e6c565", "#7fb2ff", "#ff9f7a", "#8ee0a8"];
const LEVELS_UI = ["gentle", "casual", "sharp", "expert"];
const TARGETS = [0, 50, 100, 150, 200];
const CAM_POLAR = 0.62;

const ease = { smooth: (x) => x * x * (3 - 2 * x), out: (x) => 1 - (1 - x) * (1 - x), outCubic: (x) => 1 - Math.pow(1 - x, 3) };
function makeSkyTexture() {
  const c = document.createElement("canvas"); c.width = 16; c.height = 256; const g = c.getContext("2d"), grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0, "#2a1f15"); grd.addColorStop(0.45, "#1c140d"); grd.addColorStop(0.8, "#120c07"); grd.addColorStop(1, "#0c0805");
  g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace; return tex;
}
function loadPrefs() {
  const d = { table: DEFAULT_TABLE_THEME, n: 2, variant: "draw", target: 100, level: "casual", minutes: 0, hints: true, autoDraw: false, lastMove: true, showPips: false };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}

register3d("dominoes3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.DominoesEngine;
  if (!E) throw new Error("dominoes engine failed to load");
  const music = createGameMusic("dominoes", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createDominoesSfx();
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!TABLE_THEMES[prefs.table]) prefs.table = DEFAULT_TABLE_THEME;
  if (!LEVELS_UI.includes(prefs.level)) prefs.level = "casual";
  if (![2, 3, 4].includes(prefs.n)) prefs.n = 2;
  if (!TARGETS.includes(prefs.target)) prefs.target = 100;
  const maxAniso = (kernel.renderer.capabilities && kernel.renderer.capabilities.getMaxAnisotropy) ? kernel.renderer.capabilities.getMaxAnisotropy() : 4;
  const ach = createAchievements({ game: "dominoes", defs: ACH_DEFS });

  // ── sky + lighting ──────────────────────────────────────────────────────────
  scene.background = makeSkyTexture();
  if (kernel.setEnvironment) kernel.setEnvironment(scene.background, 0.4);
  scene.fog = new THREE.FogExp2(0x120c07, 0.006);
  if (kernel.sun) { kernel.sun.color = new THREE.Color(0xffe9c4); kernel.sun.intensity = 1.9; kernel.sun.position.set(-8, 40, 18); kernel.sun.shadow.mapSize.set(2048, 2048); kernel.sun.shadow.bias = -0.0006; kernel.sun.shadow.normalBias = 0.03; }
  scene.add(new THREE.HemisphereLight(0x705e46, 0x241a12, 0.55));
  scene.add(new THREE.AmbientLight(0xffffff, 0.22));
  kernel.renderer.toneMappingExposure = 1.05;
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.18, radius: 0.6, threshold: 0.92, ssao: false });
  { const spot = new THREE.SpotLight(0xfff1d6, 5.2, 0, Math.PI * 0.34, 0.6, 1.0); spot.position.set(0, 32, 4); spot.target.position.set(0, 0, 0.4); scene.add(spot.target); scene.add(spot); }
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.45); rim.position.set(14, 22, -20); scene.add(rim); }
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshStandardMaterial({ color: 0x1c130c, roughness: 0.85 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -1.6; floor.receiveShadow = true; scene.add(floor);

  // ── game / layout state ─────────────────────────────────────────────────────
  const G = { n: 2, variant: "draw", target: 100, level: "casual", scores: [0, 0], round: 1, s: null, serial: 0 };
  let phase = "menu";                 // menu | playing | ended
  let busy = false, thinking = false, aiToken = 0, needDraw = false, revealAll = false, roundOver = false, gameResult = null;
  let continueFn = null, continueText = "";
  let selectedId = null, hintMove = null, lastPlayedId = null, moveLog = [], snaps = [], actionCount = 0, snapAC = -1;
  let rt = { humanDraws: 0, startDoubles: 0, testDriven: false };      // per-round trackers
  let mt = { humanDraws: 0, assisted: false, maxDeficit: 0, testDriven: false };   // per-match trackers
  let ghosts = [];
  const session = { you: 0, cpu: 0 };
  let clockPausedByMenu = false, shell = null;
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });
  const tw = (o) => new Promise((res) => kernel.tween(Object.assign({}, o, { onComplete: () => { if (o.onComplete) o.onComplete(); res(); } })));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const seatName = (i) => (i === 0 ? "You" : (G.n === 2 ? "Computer" : "Computer " + "ABC"[i - 1]));
  const seatInitial = (i) => (i === 0 ? "Y" : (G.n === 2 ? "C" : "ABC"[i - 1]));

  // portrait = phone held upright: a different arrangement of the same table
  let viewportMode = "wide";
  function pickMode() {
    const el = kernel.renderer.domElement, w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight;
    return { w, h, portrait: w / h < 0.95 || w < 560, wide: w >= 1200 };
  }
  function computeLayout(portrait, n) {
    const L = { portrait, n, seats: [], bone: null };
    if (!portrait) {
      L.halfW = n === 2 ? 13.4 : 14.6; L.halfD = 9.6; L.limX = n === 2 ? 8.2 : 9.0; L.zTop = 4.9; L.zBot = 4.9;
      L.seats[0] = { ax: "x", x: 0, z: 6.95, yaw: 0, cellBase: 2.2, scale0: 1, maxLen: 15.4, up: true, label: null };
      if (n === 2) L.seats[1] = { ax: "x", x: 0, z: -6.95, yaw: 0, cellBase: 2.2, scale0: 1, maxLen: 15.4, up: false, label: { x: 0, z: -8.7 } };
      else {
        L.seats[1] = { ax: "z", x: -11.2, z: 0, yaw: 0, cellBase: 1.16, scale0: 1, maxLen: 11.2, up: false, label: { x: -11.2, z: 5.3 } };
        if (n === 3) L.seats[2] = { ax: "z", x: 11.2, z: 0, yaw: 0, cellBase: 1.16, scale0: 1, maxLen: 11.2, up: false, label: { x: 11.2, z: 5.3 } };
        else { L.seats[2] = { ax: "x", x: 0, z: -6.95, yaw: 0, cellBase: 2.2, scale0: 1, maxLen: 15.4, up: false, label: { x: 0, z: -8.7 } }; L.seats[3] = { ax: "z", x: 11.2, z: 0, yaw: 0, cellBase: 1.16, scale0: 1, maxLen: 11.2, up: false, label: { x: 11.2, z: 5.3 } }; }
      }
      if (n === 2) L.bone = { x: 10.9, z: 0, cols: 3, yaw: Math.PI / 2, cx: 1.14, cz: 2.2, scale: 1, label: { x: 10.9, z: 6.4 } };
      else if (n === 3) L.bone = { x: 0, z: -6.95, cols: 7, yaw: 0, cx: 2.2, cz: 1.2, scale: 1, label: { x: 0, z: -8.7 } };
    } else {
      L.halfW = 7.9; L.halfD = 13.9; L.limX = 6.5; L.zTop = n === 3 ? 6.6 : 8.4; L.zBot = 8.4;
      L.seats[0] = { ax: "x", x: 0, z: 10.7, yaw: Math.PI / 2, cellBase: 1.2, scale0: 1.45, maxLen: 14.8, up: true, label: null };
      if (n === 2) L.seats[1] = { ax: "x", x: -4.3, z: -11.4, yaw: Math.PI / 2, cellBase: 1.2, scale0: 0.8, maxLen: 6.4, up: false, label: { x: -4.3, z: -9.7 } };
      else if (n === 3) { L.seats[1] = { ax: "x", x: -4.3, z: -11.6, yaw: Math.PI / 2, cellBase: 1.2, scale0: 0.66, maxLen: 6.6, up: false, label: { x: -4.3, z: -10.1 } }; L.seats[2] = { ax: "x", x: 4.3, z: -11.6, yaw: Math.PI / 2, cellBase: 1.2, scale0: 0.66, maxLen: 6.6, up: false, label: { x: 4.3, z: -10.1 } }; }
      else for (let i = 1; i <= 3; i++) L.seats[i] = { ax: "x", x: (i - 2) * 5.1, z: -11.6, yaw: Math.PI / 2, cellBase: 1.2, scale0: 0.58, maxLen: 4.6, up: false, label: { x: (i - 2) * 5.1, z: -10.2 } };
      if (n === 2) L.bone = { x: 4.3, z: -11.2, cols: 7, yaw: Math.PI / 2, cx: 0.9, cz: 1.75, scale: 0.8, label: { x: 4.3, z: -9.5 } };
      else if (n === 3) L.bone = { x: 0, z: -8.9, cols: 7, yaw: Math.PI / 2, cx: 0.9, cz: 1.75, scale: 0.8, label: { x: 0, z: -7.4 } };
    }
    return L;
  }
  let LAY = computeLayout(false, 2);

  // ── table ───────────────────────────────────────────────────────────────────
  const tableMats = { surface: new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, envMapIntensity: 0.3 }), rail: new THREE.MeshStandardMaterial({ color: 0x3a2414, roughness: 0.5, metalness: 0.15, envMapIntensity: 0.6 }), trim: new THREE.MeshStandardMaterial({ color: 0xd8b348, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 }), tray: new THREE.MeshStandardMaterial({ color: 0x20150d, roughness: 0.7 }) };
  let tableGroup = null, themeKey = prefs.table;
  function buildTable() {
    if (tableGroup) { scene.remove(tableGroup); tableGroup.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    tableGroup = new THREE.Group();
    const hw = LAY.halfW, hd = LAY.halfD, RT = 1.3, RH = 0.7;
    const box = (w, h, d, x, y, z, mat, shadow) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.receiveShadow = true; if (shadow) m.castShadow = true; tableGroup.add(m); return m; };
    box(hw * 2, 1.0, hd * 2, 0, -0.5, 0, tableMats.surface);
    box(hw * 2 + RT * 2, RH, RT, 0, RH / 2 - 0.0, hd + RT / 2, tableMats.rail, true); box(hw * 2 + RT * 2, RH, RT, 0, RH / 2, -(hd + RT / 2), tableMats.rail, true);
    box(RT, RH, hd * 2, hw + RT / 2, RH / 2, 0, tableMats.rail, true); box(RT, RH, hd * 2, -(hw + RT / 2), RH / 2, 0, tableMats.rail, true);
    box(hw * 2 + RT * 2 + 1.6, 1.2, hd * 2 + RT * 2 + 1.6, 0, -1.1, 0, tableMats.rail);
    for (const [bw, bd, bx, bz] of [[hw * 2, 0.14, 0, hd - 0.05], [hw * 2, 0.14, 0, -hd + 0.05], [0.14, hd * 2, hw - 0.05, 0], [0.14, hd * 2, -hw + 0.05, 0]]) box(bw, 0.06, bd, bx, 0.03, bz, tableMats.trim);
    scene.add(tableGroup);
    applyTheme(themeKey, false);
    if (kernel.sun) { const sc = kernel.sun.shadow.camera; sc.left = -(hw + 4); sc.right = hw + 4; sc.top = hd + 4; sc.bottom = -(hd + 4); sc.near = 1; sc.far = 120; sc.updateProjectionMatrix(); }
  }
  // ── tiles: bevelled body with drilled pips, dark inlay, groove, patterned back ──
  const PIP_R = 0.128, PO = 0.27;
  const PIPXY = { 0: [], 1: [[0, 0]], 2: [[-PO, -PO], [PO, PO]], 3: [[-PO, -PO], [0, 0], [PO, PO]], 4: [[-PO, -PO], [PO, -PO], [-PO, PO], [PO, PO]], 5: [[-PO, -PO], [PO, -PO], [0, 0], [-PO, PO], [PO, PO]], 6: [[-PO, -PO], [PO, -PO], [-PO, 0], [PO, 0], [-PO, PO], [PO, PO]] };
  const bodyMat = new THREE.MeshPhysicalMaterial({ color: 0xf3ecd6, roughness: 0.34, metalness: 0.0, clearcoat: 0.55, clearcoatRoughness: 0.28, envMapIntensity: 0.7 });
  const pipMat = new THREE.MeshStandardMaterial({ color: 0x110e0a, roughness: 0.5, metalness: 0.0 });
  const haloMats = { sel: 0x8cff9e, move: 0x4fd06a, last: 0xe5c04b, hint: 0x4aa3ff };
  const _haloMat = {};
  const haloMat = (k) => (_haloMat[k] || (_haloMat[k] = new THREE.MeshBasicMaterial({ color: haloMats[k], transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false })));
  function rrShape(w, h, r) {
    const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
    s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r); s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r); s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y); return s;
  }
  const BT = 0.05, BS = 0.04;
  const _bodyGeo = {}, _pipGeo = {};
  function tileGeos(lo, hi) {
    const key = lo * 7 + hi; if (_bodyGeo[key]) return [_bodyGeo[key], _pipGeo[key]];
    const shape = rrShape(TILE_L - 2 * BS, TILE_W - 2 * BS, 0.13), spots = [];
    for (const [v, cx] of [[lo, -0.5], [hi, 0.5]]) for (const [px, py] of PIPXY[v]) spots.push([cx + px, py]);
    for (const [px, py] of spots) { const h = new THREE.Path(); h.absarc(px, py, PIP_R, 0, Math.PI * 2, true); shape.holes.push(h); }
    const body = new THREE.ExtrudeGeometry(shape, { depth: TH - 2 * BT, bevelEnabled: true, bevelThickness: BT, bevelSize: BS, bevelSegments: 2, curveSegments: 10 });
    body.rotateX(-Math.PI / 2); body.translate(0, -TH / 2 + BT, 0);      // after the rotation: y runs 0..depth(+bevels); recentre so the tile spans -TH/2..TH/2
    body.computeBoundingBox(); body.translate(0, -(body.boundingBox.max.y + body.boundingBox.min.y) / 2, 0);
    const parts = [];
    for (const [px, py] of spots) { const c = new THREE.CylinderGeometry(PIP_R * 0.96, PIP_R * 0.96, 0.1, 16); c.translate(px, TH / 2 - 0.075, -py); parts.push(c); }
    const groove = new THREE.BoxGeometry(0.035, 0.03, TILE_W * 0.7); groove.translate(0, TH / 2 - 0.004, 0); parts.push(groove);
    const pips = mergeGeometries(parts); parts.forEach((p) => p.dispose());
    _bodyGeo[key] = body; _pipGeo[key] = pips; return [body, pips];
  }
  const backTexture = (() => {
    const c = document.createElement("canvas"); c.width = 256; c.height = 128; const g = c.getContext("2d");
    g.fillStyle = "#e9ddc0"; g.fillRect(0, 0, 256, 128); g.strokeStyle = "rgba(150,110,40,.55)"; g.lineWidth = 3; g.strokeRect(8, 8, 240, 112);
    g.save(); g.translate(128, 64); g.rotate(Math.PI / 4); g.strokeStyle = "rgba(190,140,50,.9)"; g.lineWidth = 4; g.strokeRect(-26, -26, 52, 52); g.fillStyle = "rgba(190,140,50,.75)"; g.beginPath(); g.arc(0, 0, 7, 0, 6.3); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso; return t;
  })();
  const backMat = new THREE.MeshStandardMaterial({ map: backTexture, roughness: 0.45, side: THREE.DoubleSide });
  const backGeo = new THREE.PlaneGeometry(TILE_L - 0.2, TILE_W - 0.2); backGeo.rotateX(Math.PI / 2);
  const haloGeo = new THREE.ShapeGeometry(rrShape(TILE_L + 0.42, TILE_W + 0.42, 0.28), 8); haloGeo.rotateX(-Math.PI / 2);
  function applyTheme(key, persist) {
    const th = TABLE_THEMES[key]; if (!th) return; themeKey = key;
    const t = Themes.surfaceTexture(th.tex, th.surface, LAY.halfW / 2.6, LAY.halfD / 2.6, maxAniso);
    tableMats.surface.map = t; tableMats.surface.color.setHex(0xffffff); tableMats.surface.roughness = th.rough; tableMats.surface.envMapIntensity = th.env; tableMats.surface.needsUpdate = true;
    tableMats.rail.color.setHex(th.rail); tableMats.trim.color.setHex(th.trim);
    bodyMat.color.setHex(th.tile); pipMat.color.setHex(th.pip);
    bodyMat.roughness = th.tile === 0xf3ecd6 || th.tile === 0xefe4cb ? 0.34 : 0.22; bodyMat.clearcoat = th.tile === 0x2a211c || th.tile === 0x1d1d24 ? 0.9 : 0.55;
    if (ui) { ui.setAccent(th.trim); ui.selectTheme(key); }
    if (persist) { prefs.table = key; savePrefs(); }
  }

  // ── views: one persistent mesh group per physical tile ──────────────────────
  const views = {};
  function makeView(id) {
    const lo = E.loOf(id), hi = E.hiOf(id), [bg, pg] = tileGeos(lo, hi);
    const group = new THREE.Group(), flip = new THREE.Group(); group.add(flip);
    const body = new THREE.Mesh(bg, bodyMat); body.castShadow = true; body.receiveShadow = true; flip.add(body);
    const pips = new THREE.Mesh(pg, pipMat); pips.castShadow = false; flip.add(pips);
    const back = new THREE.Mesh(backGeo, backMat); back.position.y = -TH / 2 - 0.002; back.raycast = () => {}; flip.add(back);
    const halo = new THREE.Mesh(haloGeo, haloMat("sel").clone()); halo.position.y = -TH / 2 + 0.012; halo.visible = false; halo.raycast = () => {}; group.add(halo);
    const v = { id, group, flip, halo, tok: 0, pose: { x: 0, y: 0, z: 0, yaw: 0, s: 1, fl: 0 }, haloKind: null };
    group.userData.tid = id; scene.add(group); views[id] = v; return v;
  }
  function clearViews() { for (const k in views) { scene.remove(views[k].group); delete views[k]; } }
  function applyPose(v, p) { v.group.position.set(p.x, p.y, p.z); v.group.rotation.y = p.yaw; v.group.scale.setScalar(p.s); v.flip.rotation.x = p.fl; v.pose = { x: p.x, y: p.y, z: p.z, yaw: p.yaw, s: p.s, fl: p.fl }; }
  function goPose(v, to, o) {   // animate to a pose; a new call supersedes the previous one on this tile
    o = o || {}; const tok = ++v.tok, from = Object.assign({}, v.pose);
    let ty = to.yaw; while (ty - from.yaw > Math.PI) ty -= Math.PI * 2; while (from.yaw - ty > Math.PI) ty += Math.PI * 2;
    const dur = o.dur == null ? 0.26 : o.dur, arc = o.arc || 0;
    if (!o.animate || dur <= 0) { applyPose(v, to); return Promise.resolve(); }
    const p = { t: 0 };
    return new Promise((res) => {
      const run = () => { if (v.tok !== tok) return res(); kernel.tween({ target: p, to: { t: 1 }, duration: dur, ease: ease.smooth,
        onUpdate: () => { if (v.tok !== tok) return; const t = p.t; v.group.position.set(from.x + (to.x - from.x) * t, from.y + (to.y - from.y) * t + (arc ? Math.sin(t * Math.PI) * arc : 0), from.z + (to.z - from.z) * t); v.group.rotation.y = from.yaw + (ty - from.yaw) * t; v.group.scale.setScalar(from.s + (to.s - from.s) * t); v.flip.rotation.x = from.fl + (to.fl - from.fl) * t; },
        onComplete: () => { if (v.tok === tok) applyPose(v, to); res(); } }); };
      if (o.delay) setTimeout(run, o.delay * 1000); else run();
    });
  }

  // ── chain layout: a snake off both ends of the opening tile ──────────────────
  function layoutChain(chain, openerId, L) {
    const poses = {}; if (!chain.length) return { poses, cs: 1 };
    let oi = chain.findIndex((c) => c.id === openerId); if (oi < 0) oi = 0;
    const put = (e, cx, cz, dx, dz, inner, dbl) => {   // dx,dz = unit travel direction (outward); the tile's long axis lies along it (across it for a double)
      let yaw;
      if (dbl) yaw = dx !== 0 ? Math.PI / 2 : 0;
      else { const ax = inner === E.loOf(e.id) ? 1 : -1; yaw = Math.atan2(-dz * ax, dx * ax); }
      poses[e.id] = { x: cx, z: cz, yaw, hx: dbl ? (dx !== 0 ? 0.5 : 1) : (dx !== 0 ? 1 : 0.5), hz: dbl ? (dx !== 0 ? 1 : 0.5) : (dx !== 0 ? 0.5 : 1) };
    };
    const o = chain[oi], odbl = E.isDouble(o.id);
    put(o, 0, 0, 1, 0, o.l, odbl); poses[o.id].yaw = odbl ? Math.PI / 2 : (o.l === E.loOf(o.id) ? 0 : Math.PI);
    const arm = (entries, startX, rowDir, perp, inner) => {   // inner(e) = the half touching the previous tile
      let cx = startX, cz = 0, dx = rowDir, dz = 0, prevDbl = odbl, pendingBack = false, row = rowDir;
      for (const e of entries) {
        const dbl = E.isDouble(e.id);
        if (pendingBack && !prevDbl) { dx = -row; dz = 0; row = dx; pendingBack = false; }
        else if (!pendingBack && !prevDbl) {
          const far = dbl ? 1.5 : 2.5;
          if (Math.abs(cx + dx * far) > L.limX && dz === 0) { dx = 0; dz = perp; pendingBack = true; }
        }
        const ext = dbl ? 1 : 2, mid = dbl ? 1 : 1.5;
        put(e, cx + dx * mid, cz + dz * mid, dx, dz, inner(e), dbl);
        cx += dx * ext; cz += dz * ext; prevDbl = dbl;
      }
    };
    arm(chain.slice(oi + 1), odbl ? 0 : 0.5, 1, 1, (e) => e.l);
    arm(chain.slice(0, oi).reverse(), odbl ? 0 : -0.5, -1, -1, (e) => e.r);
    let cs = 1;
    for (const id in poses) { const p = poses[id]; const zx = p.z + p.hz, zn = p.z - p.hz; if (zx > L.zBot) cs = Math.min(cs, L.zBot / zx); if (-zn > L.zTop) cs = Math.min(cs, L.zTop / -zn); const xe = Math.abs(p.x) + p.hx; if (xe > L.limX + 1.4) cs = Math.min(cs, (L.limX + 1.4) / xe); }
    return { poses, cs };
  }
  function tilePoseChain(id, cl) {
    const p = cl.poses[id], cs = cl.cs;
    return { x: p.x * cs, y: TH / 2 * cs, z: p.z * cs, yaw: p.yaw, s: cs, fl: 0 };
  }
  function handCell(seat, count) {
    const sd = LAY.seats[seat], scale = Math.min(sd.scale0, sd.maxLen / Math.max(1, count * sd.cellBase)); return { scale, cell: sd.cellBase * scale };
  }
  function handPose(seat, idx, count, lift, flipped) {
    const sd = LAY.seats[seat], { scale, cell } = handCell(seat, count), off = (idx - (count - 1) / 2) * cell;
    let x = sd.x, z = sd.z; if (sd.ax === "x") x += off; else z += off;
    let y = TH / 2 * scale; if (lift) { y += 0.55; if (sd.ax === "x") z += sd.z > 0 ? -0.55 : 0.55; }
    return { x, y, z, yaw: sd.yaw, s: scale, fl: flipped ? Math.PI : 0 };
  }
  function pilePose() { const b = LAY.bone; return { x: b ? b.x : 0, y: TH / 2, z: b ? b.z : 0, yaw: 0, s: 1, fl: Math.PI }; }
  function boneIndexPose(i, count) {
    const b = LAY.bone, cols = b.cols, rows = Math.ceil(count / cols), r = Math.floor(i / cols), c = i % cols;
    const inRow = Math.min(cols, count - r * cols);
    const jx = (((i * 7919) % 13) / 13 - 0.5) * 0.14, jz = (((i * 104729) % 17) / 17 - 0.5) * 0.14, jy = (((i * 31) % 11) / 11 - 0.5) * 0.12;
    return { x: b.x + (c - (inRow - 1) / 2) * b.cx + jx, y: TH / 2 * b.scale, z: b.z + (r - (rows - 1) / 2) * b.cz + jz, yaw: b.yaw + jy, s: b.scale, fl: Math.PI };
  }
  const humanSorted = () => G.s.hands[0].slice().sort((a, b) => a - b);
  function targetPose(id, cl) {
    const s = G.s;
    const ci = s.chain.findIndex((c) => c.id === id); if (ci >= 0) return tilePoseChain(id, cl);
    const bi = s.bone.indexOf(id); if (bi >= 0) return boneIndexPose(bi, s.bone.length);
    for (let seat = 0; seat < s.n; seat++) {
      const hand = seat === 0 ? humanSorted() : s.hands[seat], i = hand.indexOf(id);
      if (i >= 0) return handPose(seat, i, hand.length, seat === 0 && id === selectedId, !(seat === 0 || revealAll));
    }
    return null;
  }
  let _clCache = null;
  const chainLayout = () => { const s = G.s; return layoutChain(s.chain, s.opener.id, LAY); };
  function relayout(o) {
    o = o || {}; if (!G.s) return;
    const cl = chainLayout(), s = G.s; let k = 0;
    const order = o.stagger ? (o.order || []) : [];
    for (const id in views) {
      const v = views[id], to = targetPose(+id, cl); if (!to) { v.group.visible = false; continue; } v.group.visible = true;
      if (o.except && o.except === +id) continue;
      const idx = order.indexOf(+id);
      goPose(v, to, { animate: !!o.animate, dur: o.dur == null ? 0.26 : o.dur, delay: idx >= 0 ? idx * (o.stagger || 0) : 0 });
      k++;
    }
    updateHalos(); updateLabels();
  }
  function snapAll() { relayout({ animate: false }); }

  // ── halos (playable / selected / hint / last played) + end markers ──────────
  function setHalo(v, kind, op) {
    if (!kind) { v.halo.visible = false; v.haloKind = null; return; }
    if (v.haloKind !== kind) { v.halo.material.color.setHex(haloMats[kind]); v.haloKind = kind; }
    v.halo.visible = true; v.halo.userData.base = op; v.halo.material.opacity = op;
  }
  const humanTurnNow = () => phase === "playing" && !roundOver && G.s && G.s.turn === 0 && !G.s.over;
  function updateHalos() {
    if (!G.s) return;
    for (const id in views) setHalo(views[id], null);
    if (phase !== "playing" && phase !== "ended") return;
    if (prefs.lastMove && lastPlayedId != null && views[lastPlayedId] && G.s.chain.some((c) => c.id === lastPlayedId)) setHalo(views[lastPlayedId], "last", 0.5);
    if (humanTurnNow() && !busy && !thinking) {
      const moves = E.legalMoves(G.s, 0), ids = new Set(moves.map((m) => m.id));
      if (prefs.hints) for (const id of ids) if (views[id]) setHalo(views[id], "move", 0.4);
      if (hintMove && views[hintMove.id]) setHalo(views[hintMove.id], "hint", 0.7);
      if (selectedId != null && views[selectedId]) setHalo(views[selectedId], "sel", 0.8);
    }
  }
  const markers = [];
  function clearMarkers() { for (const m of markers) { scene.remove(m); m.material.dispose(); } markers.length = 0; }
  function showMarkers(id, hintEnd) {
    clearMarkers(); if (id == null) return;
    const s = G.s, moves = E.legalMoves(s, 0).filter((m) => m.id === id);
    for (const mv of moves) {
      const t = E.clone(s); E.play(t, mv); if (t.over) { /* final tile: still preview */ }
      const cl = layoutChain(t.chain, t.opener.id, LAY), p = cl.poses[id]; if (!p) continue;
      const cs = cl.cs, m = new THREE.Mesh(haloGeo, haloMat("move").clone());
      m.material.color.setHex(hintEnd === mv.end ? haloMats.hint : haloMats.move); m.material.opacity = 0.7;
      m.position.set(p.x * cs, 0.03, p.z * cs); m.rotation.y = p.yaw; m.scale.setScalar(cs * 1.08); m.userData = { end: mv.end, marker: true }; m.renderOrder = 4;
      scene.add(m); markers.push(m);
    }
  }

  // ── labels (rack counts, boneyard) ──────────────────────────────────────────
  const labels = {};
  function makeLabel(key) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64; const tex = new THREE.CanvasTexture(c); if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false, opacity: 0.92 })); spr.renderOrder = 7; spr.raycast = () => {}; scene.add(spr);
    return (labels[key] = { spr, c, tex, text: "" });
  }
  function setLabel(key, text, pos, scaleW) {
    const lb = labels[key] || makeLabel(key);
    if (!text || !pos) { lb.spr.visible = false; return; }
    lb.spr.visible = true; lb.spr.position.set(pos.x, 1.2, pos.z); lb.spr.scale.set(scaleW || 3.6, (scaleW || 3.6) / 4, 1);
    if (lb.text !== text) { lb.text = text; const g = lb.c.getContext("2d"); g.clearRect(0, 0, 256, 64); g.fillStyle = "rgba(10,12,18,.62)"; g.beginPath(); g.roundRect ? g.roundRect(6, 8, 244, 48, 14) : g.rect(6, 8, 244, 48); g.fill(); g.font = "700 26px 'Segoe UI',system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillStyle = "#f2ead2"; g.fillText(text, 128, 33); lb.tex.needsUpdate = true; }
  }
  function updateLabels() {
    const s = G.s; if (!s || phase === "menu") { for (const k in labels) labels[k].spr.visible = false; return; }
    for (let i = 1; i < G.n; i++) setLabel("seat" + i, seatName(i) + " · " + s.hands[i].length, LAY.seats[i] && LAY.seats[i].label, LAY.portrait ? 3.0 : 3.8);
    for (let i = G.n; i < 4; i++) setLabel("seat" + i, null);
    if (LAY.bone && s.bone.length) setLabel("bone", "Boneyard · " + s.bone.length, LAY.bone.label, LAY.portrait ? 3.2 : 3.8); else setLabel("bone", null);
  }

  // ── camera: fit by projection, view offsets for the panels, reset / top view ─
  kernel.camera.fov = 42; kernel.camera.updateProjectionMatrix();
  const camAt = (polar, r) => new THREE.Vector3(0, Math.cos(polar) * r, Math.sin(polar) * r);
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: 12, maxDistance: 130, minPolarAngle: 0.08, maxPolarAngle: Math.PI * 0.46, rotateButton: "right", autoRotate: false });
  let CAM_R = 40, userCam = false, polarGoal = null, topView = false, viewMargins = { l: 0, r: 0, t: 0, b: 0 }, _vo = "";
  function margins(m) {
    if (m.portrait) { let t = 112, b = 104; try { if (ui && !ui.root.classList.contains("cg-hidden")) { const side = ui.root.querySelector(".cg-side").getBoundingClientRect(); t = side.bottom + 6; } } catch (e) {} return { l: 0, r: 0, t, b }; }
    if (m.w >= 1200) return { l: 284, r: 66, t: 8, b: 8 };
    return { l: 248, r: 62, t: 8, b: 8 };
  }
  function fitRadius() {
    const m = pickMode(), mg = viewMargins = (phase === "menu" || !ui ? { l: 0, r: 0, t: 0, b: 0 } : margins(m));
    const cam = kernel.camera.clone(); cam.clearViewOffset(); cam.aspect = m.w / Math.max(1, m.h); cam.fov = kernel.camera.fov; cam.updateProjectionMatrix();
    const bx = Math.max(0.3, (m.w - mg.l - mg.r) / m.w), by = Math.max(0.3, (m.h - mg.t - mg.b) / m.h);
    const hw = LAY.halfW + 1.6, hd = LAY.halfD + 1.6, pts = []; for (const sx of [-1, 1]) for (const sz of [-1, 1]) { pts.push(new THREE.Vector3(sx * hw, 0, sz * hd)); pts.push(new THREE.Vector3(sx * hw, 0.7, sz * hd)); }
    const fits = (r) => { cam.position.copy(camAt(CAM_POLAR, r)); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); cam.updateProjectionMatrix(); const v = new THREE.Vector3(); for (const p of pts) { v.copy(p).project(cam); if (Math.abs(v.x) > bx * 0.99 || Math.abs(v.y) > by * 0.99) return false; } return true; };
    let lo = 14, hi = 150; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  function applyViewOffset() {
    const m = pickMode(), mg = viewMargins, key = m.w + "x" + m.h + ":" + mg.l + "," + mg.r + "," + mg.t + "," + mg.b;
    if (key === _vo) return; _vo = key;
    const dx = (mg.l - mg.r) / 2, dy = (mg.t - mg.b) / 2;
    if (dx || dy) kernel.camera.setViewOffset(m.w, m.h, -dx, -dy, m.w, m.h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
  }
  function resetCamera(animate) {
    userCam = false; topView = false; polarGoal = null; if (ui) ui.setActive("top", false);
    CAM_R = fitRadius(); _vo = ""; applyViewOffset();
    orbit.target.set(0, 0, 0); kernel.camera.position.copy(camAt(CAM_POLAR, CAM_R)); orbit.update();
  }
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.1 : CAM_POLAR; userCam = true; if (ui) ui.setActive("top", topView); }
  orbit.addEventListener("start", () => { userCam = true; polarGoal = null; });
  const _off = new THREE.Vector3(), _sph = new THREE.Spherical(), _proj = new THREE.Vector3();
  let drawBtnEl = null;
  kernel.onUpdate((dt, time) => {
    applyViewOffset();
    if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const d = polarGoal - _sph.phi; if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
    for (const id in views) { const v = views[id]; if (v.halo.visible) v.halo.material.opacity = (v.halo.userData.base || 0.4) * (0.75 + 0.25 * Math.sin(time * 4.4 + +id)); }
    for (let i = 0; i < markers.length; i++) markers[i].material.opacity = 0.5 + 0.3 * Math.sin(time * 4.4 + i);
    if (drawBtnEl && drawBtnEl.style.display !== "none" && G.s) {   // the DRAW button floats over the boneyard
      const b = LAY.bone; const hx = b ? b.x : 0, hz = b ? b.z : 0;
      _proj.set(hx, 0.4, hz).project(kernel.camera); const el = kernel.renderer.domElement, w = el.clientWidth, h = el.clientHeight;
      const px = Math.max(60, Math.min(w - 60, (_proj.x * 0.5 + 0.5) * w)), py = Math.max(40, Math.min(h - 40, (-_proj.y * 0.5 + 0.5) * h));
      drawBtnEl.style.left = px + "px"; drawBtnEl.style.top = py + "px";
    }
  });

  // ── fx: banner, particles ────────────────────────────────────────────────────
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) { _bannerEl = document.createElement("div"); Object.assign(_bannerEl.style, { position: "absolute", top: "40%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" }); kernel.parent.appendChild(_bannerEl); }
      _bannerEl.style.color = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); _bannerEl.style.fontSize = "clamp(24px,5vw,50px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1"; clearTimeout(_bannerEl._t); _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, Math.min(ms || 900, 1000));
    } catch (e) {}
  }
  function dustAt(x, z) {
    const N = 7, geo = new THREE.BufferGeometry(), p = new Float32Array(N * 3), vel = [];
    for (let i = 0; i < N; i++) { p[i * 3] = x; p[i * 3 + 1] = 0.2; p[i * 3 + 2] = z; const a = Math.random() * 6.28, sp = 0.6 + Math.random(); vel.push([Math.cos(a) * sp, 0.6 + Math.random() * 0.8, Math.sin(a) * sp]); }
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const mat = new THREE.PointsMaterial({ color: 0xd8ccb2, size: 0.28, transparent: true, depthWrite: false, opacity: 0.8 }), pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
    let life = 0; const upd = (dt) => { life += dt; const a = geo.attributes.position.array; for (let i = 0; i < N; i++) { a[i * 3] += vel[i][0] * dt; a[i * 3 + 1] += (vel[i][1] - 3 * life) * dt; a[i * 3 + 2] += vel[i][2] * dt; } geo.attributes.position.needsUpdate = true; mat.opacity = Math.max(0, 0.8 * (1 - life / 0.4)); if (life > 0.4) { scene.remove(pts); geo.dispose(); mat.dispose(); const i = kernel._updaters.indexOf(upd); if (i >= 0) kernel._updaters.splice(i, 1); } };
    kernel.onUpdate(upd);
  }

  // ── UI ──────────────────────────────────────────────────────────────────────
  let ui = null;
  const humanTotalPips = () => E.handPips(G.s.hands[0]);
  function refreshUI() {
    if (!ui || !G.s) return;
    const s = G.s, me = s.turn === 0, over = roundOver || s.over;
    const list = []; for (let i = 0; i < G.n; i++) list.push({ name: seatName(i), initial: seatInitial(i), color: SEAT_COLORS[i], you: i === 0, turn: !over && s.turn === i && phase === "playing", sub: (s.hands[i].length + " tile" + (s.hands[i].length === 1 ? "" : "s")) + (i === 0 && prefs.showPips ? " · " + humanTotalPips() + " pips" : ""), score: G.target ? G.scores[i] : (i === 0 ? session.you : session.cpu), scoreLabel: G.target ? "points" : "wins" });
    ui.setPlayers(list);
    ui.setMatch(G.target ? "Match to <b>" + G.target + "</b> · round " + G.round : "Quick round", (G.variant === "draw" ? "Draw" : "Block") + " · " + E.LEVELS[G.level].label);
    ui.setMoves(moveLog, G.n);
    let tone = "you", text, sub = s.ends ? "Open ends " + s.ends[0] + " · " + s.ends[1] : "";
    if (over && phase !== "menu") { tone = "over"; text = gameResult ? gameResult.title : "Round over"; sub = gameResult ? gameResult.sub : sub; }
    else if (thinking) { tone = "think"; text = seatName(s.turn) + " is thinking…"; }
    else if (s.turn !== 0) { tone = "opp"; text = seatName(s.turn) + "'s turn"; }
    else if (busy) { tone = "opp"; text = "Playing…"; }
    else if (needDraw) { text = "No match — draw"; sub = "Click the boneyard · " + s.bone.length + " left"; }
    else if (selectedId != null) { text = "Choose an end"; sub = "Click a lit end of the line"; }
    else { text = "Your turn"; sub = s.chain.length ? "Click a tile · " + sub : "Open with your highest double"; }
    ui.setStatus({ tone, text, sub });
    ui.setActionBar({ draw: continueFn ? { text: continueText } : (needDraw && !busy && !thinking && humanTurnNow() ? { text: "DRAW · " + s.bone.length + " left" } : null) });
    const idle = phase === "playing" && !busy && !thinking && !over;
    ui.setEnabled({ undo: phase === "playing" && !busy && !over && snaps.length > 0, hint: idle && me && !needDraw && E.legalMoves(s, 0).length > 0, resign: phase === "playing" && !over, new: true });
    updateHalos();
  }

  // ── turn machine ────────────────────────────────────────────────────────────
  const clock = createDominoesClock({
    onTick: (v) => { if (ui) ui.setClock(v); },
    onFlag: () => { if (phase === "playing" && !roundOver) endRoundSynthetic("time", "You ran out of time"); },
  });
  function snapshot() { return { s: E.clone(G.s), log: moveLog.length, ac: actionCount, rt: Object.assign({}, rt), last: lastPlayedId, mtDraws: mt.humanDraws }; }
  function logAdd(seat, text, kind) { moveLog.push({ seat, text, kind }); }
  const sfxPlace = (p) => { try { S.place(p); } catch (e) {} };

  async function doPlay(seat, mv) {
    if (busy) return; busy = true; selectedId = null; hintMove = null; clearMarkers(); needDraw = false;
    const s = G.s, serial = G.serial;
    actionCount++;
    if (seat === 0) G.lastTile0 = mv.id;
    const entry = E.play(s, mv); lastPlayedId = mv.id; logAdd(seat, E.notate(entry, mv.end), "play");
    if (seat === 0) clock.stop();
    const v = views[mv.id], cl = chainLayout(), to = tilePoseChain(mv.id, cl);
    try { S.slide(); } catch (e) {}
    refreshUI();
    const mover = goPose(v, to, { animate: true, dur: 0.5, arc: 1.7 });
    relayout({ animate: true, except: mv.id });
    await mover; if (serial !== G.serial) return;
    sfxPlace(1.0); dustAt(to.x, to.z);
    busy = false; afterAction();
  }
  async function doDraw(seat) {
    if (busy) return; busy = true; selectedId = null; hintMove = null; clearMarkers(); needDraw = false;
    const s = G.s, serial = G.serial; actionCount++;
    const id = E.draw(s); logAdd(seat, "draw", "draw"); if (seat === 0) { rt.humanDraws++; mt.humanDraws++; }
    try { S.draw(); } catch (e) {}
    refreshUI();
    const v = views[id], cl = chainLayout(), to = targetPose(id, cl);
    const mover = goPose(v, to, { animate: true, dur: 0.42, arc: 1.2 });
    relayout({ animate: true, except: id, dur: 0.22 });
    await mover; if (serial !== G.serial) return;
    busy = false; afterAction(true);
  }
  async function doPass(seat) {
    if (busy) return; busy = true; actionCount++;
    const s = G.s, serial = G.serial; E.pass(s); logAdd(seat, "pass", "pass"); if (seat === 0) clock.stop();
    try { S.knock(); } catch (e) {}
    ui.toast(seat === 0 ? "No tiles to play — you pass" : seatName(seat) + " passes", 1100); refreshUI();
    await sleep(500); if (serial !== G.serial) return;
    busy = false; afterAction();
  }
  function afterAction(drew) {
    if (phase !== "playing") return;
    updateHalos();
    if (G.s.over) { finishRound(); return; }
    setTimeout(() => runTurn(), drew ? 160 : 120);
  }
  async function runTurn() {
    if (phase !== "playing" || roundOver || busy || thinking) { refreshUI(); return; }
    const s = G.s, p = s.turn, serial = G.serial;
    if (p === 0) {
      if (snapAC !== actionCount) { snaps.push(snapshot()); snapAC = actionCount; }
      const moves = E.legalMoves(s, 0);
      if (s.chain.length === 0) { setTimeout(() => { if (serial === G.serial && phase === "playing" && G.s.chain.length === 0 && !busy) doPlay(0, moves[0]); }, 650); refreshUI(); return; }
      if (moves.length) { needDraw = false; clock.start(); refreshUI(); return; }
      if (E.canDraw(s)) { needDraw = true; clock.start(); refreshUI(); if (prefs.autoDraw) setTimeout(() => { if (serial === G.serial && phase === "playing" && needDraw && !busy) doDraw(0); }, 420); else ui.toast("No match — click the boneyard to draw", 1800); return; }
      refreshUI(); ui.toast("No tiles to play — you pass", 1000); await sleep(900); if (serial === G.serial && phase === "playing" && !busy && G.s.turn === 0 && E.mustPass(G.s)) doPass(0);
      return;
    }
    // computer seat
    const token = ++aiToken; thinking = true; refreshUI();
    const t0 = performance.now(), moves = E.legalMoves(s, p);
    if (s.chain.length === 0) { await sleep(750); if (token !== aiToken || serial !== G.serial) return; thinking = false; doPlay(p, moves[0]); return; }
    if (moves.length) {
      const res = await engine.move({ state: s, seat: p, level: G.level, samples: G.level === "expert" ? 70 : undefined, timeMs: G.level === "expert" ? 650 : undefined });
      if (res === undefined || token !== aiToken || serial !== G.serial || phase !== "playing") return;
      const rest = 650 - (performance.now() - t0); if (rest > 0) await sleep(rest);
      if (token !== aiToken || serial !== G.serial || phase !== "playing") return;
      let mv = res && res.move; if (!mv || !moves.some((m) => E.sameMove(m, mv))) mv = moves[(Math.random() * moves.length) | 0];
      thinking = false; await doPlay(p, mv);
    } else if (E.canDraw(s)) { await sleep(450); if (token !== aiToken || serial !== G.serial) return; thinking = false; ui.toast(seatName(p) + " draws", 700); doDraw(p); }
    else { await sleep(500); if (token !== aiToken || serial !== G.serial) return; thinking = false; doPass(p); }
  }

  // ── round / match flow ──────────────────────────────────────────────────────
  function newRoundState(custom) {
    G.serial++; aiToken++; engine.cancel(); thinking = false; busy = false; needDraw = false; roundOver = false; continueFn = null; gameResult = null; revealAll = false;
    selectedId = null; hintMove = null; lastPlayedId = null; moveLog = []; snaps = []; actionCount = 0; snapAC = -1; clearMarkers(); clock.reset();
    G.s = E.newRound(Object.assign({ n: G.n, variant: G.variant, rand: G.rand || Math.random }, custom || {}));
    rt = { humanDraws: 0, startDoubles: G.s.hands[0].filter(E.isDouble).length, testDriven: false };
    clearViews(); for (const id of E.ALL) makeView(id);
    LAY = computeLayout(pickMode().portrait, G.n); buildTable(); resetCamera();
    for (const id in views) applyPose(views[id], pilePose());   // everything starts in the pile
  }
  async function dealAndStart(serial) {
    const s = G.s, order = []; for (let k = 0; k < 7; k++) for (let p = 0; p < G.n; p++) if (s.hands[p][k] != null) order.push(s.hands[p][k]); for (const id of s.bone) order.push(id);
    for (const id in views) applyPose(views[id], pilePose());
    try { S.shuffle(); } catch (e) {}
    relayout({ animate: true, stagger: 0.035, order, dur: 0.38 });
    await sleep(Math.min(2400, 600 + order.length * 38));
    if (serial !== G.serial || phase !== "playing") return;
    const op = s.opener.p; banner((op === 0 ? "You open" : seatName(op) + " opens") + " · " + E.loOf(s.opener.id) + "-" + E.hiOf(s.opener.id), op === 0 ? 0x58d68d : 0xffb089, 900);
    refreshUI(); runTurn();
  }
  function beginRound(custom) {
    phase = "playing"; ui.closeModal(); ui.show(); setLayoutClass(); if (orbit) orbit.autoRotate = false;
    newRoundState(custom); setLayoutClass(); resetCamera();
    mt.testDriven = mt.testDriven || false;
    clock.configure(G.minutes * 60000); refreshUI(); updateLabels(); resetCamera();
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", arm); window.removeEventListener("keydown", arm); }; window.addEventListener("pointerdown", arm); window.addEventListener("keydown", arm); } catch (e) {}
    dealAndStart(G.serial);
  }
  function beginGame(custom) {   // a fresh game from the current prefs
    G.n = prefs.n; G.variant = G.n === 4 ? "block" : prefs.variant; G.target = prefs.target; G.level = prefs.level; G.minutes = prefs.minutes | 0;
    G.scores = new Array(G.n).fill(0); G.round = 1; mt = { humanDraws: 0, assisted: false, maxDeficit: 0, testDriven: !!G.forceTest }; G.forceTest = false;
    G.rand = G.seed != null ? E.rng(G.seed) : null;
    beginRound(custom);
  }
  function endRoundSynthetic(reason, why) {   // time out / resignation: the lightest other hand takes the round
    if (phase !== "playing" || roundOver) return;
    const s = G.s, pips = s.hands.map(E.handPips); let w = 1; for (let i = 2; i < s.n; i++) if (pips[i] < pips[w]) w = i;
    const total = pips.reduce((a, b) => a + b, 0);
    s.over = true; s.result = { winner: w, reason, points: total - 2 * pips[w], pips };
    if (s.result.points < 0) s.result.points = 0;
    clock.stop(); finishRound(why);
  }
  function awardRound(res) {
    const dis = (rt.testDriven || mt.testDriven) && !G.allowAchTest;
    const A = (slug) => { if (dis) { achTrace.push({ slug, blocked: true }); return; } achTrace.push({ slug, blocked: false, ok: ach.unlock(slug) }); };
    const finished = res.reason === "domino" || res.reason === "blocked", won = res.winner === 0;
    if (!dis && finished) { ach.bump("rounds_played"); if (won) ach.bump("rounds_won"); }
    if (finished && ach.get("rounds_played") >= 10 && !dis) A("play_10");
    if (!won || dis) return;
    A("first_win");
    if (ach.get("rounds_won") >= 10) A("wins_10"); if (ach.get("rounds_won") >= 50) A("wins_50");
    if (res.reason === "domino") { A("going_out"); if (G.lastTile0 != null && E.isDouble(G.lastTile0)) A("doubled_out"); }
    if (res.reason === "blocked") A("block_win");
    if (rt.humanDraws >= 4) A("never_say_die");
    if (rt.startDoubles >= 3) A("double_hand");
    if (res.points >= 50) A("big_round");
    if (G.n === 4) A("full_table");
  }
  function awardMatch(won) {
    const dis = (mt.testDriven || rt.testDriven) && !G.allowAchTest; if (dis || !won || G.target < 100) return;
    const A = (slug) => { achTrace.push({ slug, blocked: false, ok: ach.unlock(slug) }); };
    const lv = G.level;
    if (lv === "casual" || lv === "sharp" || lv === "expert") A("match_casual");
    if (lv === "sharp" || lv === "expert") A("match_sharp");
    if (lv === "expert" && !mt.assisted) A("match_expert");
    if (mt.maxDeficit >= 40) A("comeback");
    if (G.scores.slice(1).every((x) => x === 0)) A("shutout");
    if (G.variant === "draw" && G.n <= 3 && mt.humanDraws === 0) A("clean_hands");
  }
  async function finishRound(why) {
    if (roundOver) return; roundOver = true; busy = false; thinking = false; aiToken++; engine.cancel(); clock.stop(); needDraw = false; selectedId = null; hintMove = null; clearMarkers();
    const s = G.s, res = s.result, serial = G.serial;
    const won = res.winner === 0;
    if (res.winner >= 0 && G.target) G.scores[res.winner] += res.points;
    if (G.target) { const lead = Math.max(...G.scores.slice(1)); mt.maxDeficit = Math.max(mt.maxDeficit, lead - G.scores[0]); }
    if (!G.target) { if (won) session.you++; else if (res.winner > 0) session.cpu++; }
    let matchOver = false, matchWon = false;
    if (G.target) { const top = Math.max(...G.scores); if (top >= G.target) { matchOver = true; matchWon = G.scores[0] === top; } }
    awardRound(res); if (matchOver) awardMatch(matchWon);
    try { S.end(won); } catch (e) {}
    const tie = res.winner < 0;
    const head = res.reason === "domino" ? "DOMINO!" : res.reason === "blocked" ? "BLOCKED" : res.reason === "time" ? "TIME" : "RESIGNED";
    banner(tie ? "BLOCKED · TIED" : head, tie ? 0xe6c565 : (won ? 0x58d68d : 0xff6b57), 900);
    revealAll = true; relayout({ animate: true, dur: 0.5 });
    gameResult = { title: tie ? "Round tied" : (won ? "You win the round" : seatName(res.winner) + " wins the round"), sub: res.reason === "blocked" ? "Blocked — lightest hand wins" : (res.reason === "domino" ? seatName(res.winner) + " played their last tile" : why || "") };
    refreshUI();
    await sleep(1250); if (serial !== G.serial) return;
    const rows = []; for (let i = 0; i < G.n; i++) rows.push({ label: seatName(i) + " — " + res.pips[i] + " pip" + (res.pips[i] === 1 ? "" : "s") + " left", value: G.target ? String(G.scores[i]) : "", win: i === res.winner });
    const pts = tie ? "No points this round." : (G.target ? seatName(res.winner) + " scores " + res.points + "." : "");
    const kind = tie ? "draw" : (G.target && matchOver ? (matchWon ? "win" : "loss") : (won ? "win" : "loss"));
    let title, text, buttons;
    if (G.target && matchOver) { title = matchWon ? "You win the match!" : seatName(G.scores.indexOf(Math.max(...G.scores))) + " wins the match"; text = pts + " Final score after " + G.round + " round" + (G.round === 1 ? "" : "s") + "."; buttons = [{ id: "rematch", label: "Rematch", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review table" }]; }
    else if (G.target) { title = tie ? "Round tied" : (won ? "You win the round" : "Round lost"); text = pts + " First to " + G.target + " wins the match."; buttons = [{ id: "next", label: "Next round", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review table" }]; }
    else { title = tie ? "Blocked — tied" : (won ? "You win!" : "You lose"); text = (res.reason === "domino" ? seatName(res.winner) + " went out." : res.reason === "blocked" ? "The game blocked; the lightest hand wins." : (why || "")) + "<br>Session: you " + session.you + " – computer " + session.cpu; buttons = [{ id: "rematch", label: "Play again", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review table" }]; }
    if (matchOver) phase = "ended";
    ui.showResult({ kind, title, text, rows, buttons }).then((id) => {
      if (serial !== G.serial) return;
      if (id === "next") { G.round++; beginRound(); } else if (id === "rematch") { G.rematching = true; beginGame(); } else if (id === "new") goMenu();
      else if (id === "review") { continueFn = () => { if (matchOver) goMenu(); else { G.round++; beginRound(); } }; continueText = matchOver ? "NEW GAME" : "NEXT ROUND"; if (!matchOver && false) continueFn = null; refreshUI(); }
    });
  }
  function goMenu() {
    aiToken++; engine.cancel(); thinking = false; busy = false; G.serial++; clock.stop(); clock.configure(0); roundOver = false; continueFn = null;
    phase = "menu"; selectedId = null; clearMarkers(); ui.closeModal(); ui.hide(); ui.setClock({ enabled: false });
    G.n = 2; G.variant = "draw"; G.s = E.newRound({ n: 2, variant: "draw" }); revealAll = false; moveLog = []; snaps = [];
    clearViews(); for (const id of E.ALL) makeView(id); LAY = computeLayout(pickMode().portrait, 2); buildTable(); resetCamera(); snapAll(); updateLabels(); setLayoutClass();
    if (orbit) { orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35; }
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }

  // ── input ───────────────────────────────────────────────────────────────────
  function trySelect(id) {
    if (needDraw && humanTurnNow() && !busy) { ui.toast("No match — draw from the boneyard", 1300); return; }
    if (!humanTurnNow() || busy || thinking || (ui && ui.hasModal())) return;
    if (!G.s.hands[0].includes(id)) return;
    const moves = E.legalMoves(G.s, 0).filter((m) => m.id === id);
    if (!moves.length) { S.select(); ui.toast("That tile doesn't match either end", 1300); return; }
    hintMove = null;
    if (moves.length === 1) { selectedId = null; clearMarkers(); doPlay(0, moves[0]); return; }
    selectedId = selectedId === id ? null : id; S.select();
    if (selectedId != null) showMarkers(id); else clearMarkers();
    relayout({ animate: true, dur: 0.16 }); refreshUI();
  }
  function playAtEnd(end) {
    if (selectedId == null) return; const mv = E.legalMoves(G.s, 0).find((m) => m.id === selectedId && m.end === end); if (!mv) return;
    selectedId = null; clearMarkers(); doPlay(0, mv);
  }
  function humanDraw() { if (continueFn) { const f = continueFn; continueFn = null; refreshUI(); f(); return; } if (needDraw && !busy && !thinking && humanTurnNow() && !(ui && ui.hasModal())) { S.unlock(); doDraw(0); } }
  function handleClick(cx, cy) {
    if (phase !== "playing" || roundOver || busy || thinking || (ui && ui.hasModal())) return;
    S.unlock();
    const objs = []; for (const id in views) objs.push(views[id].group); for (const m of markers) objs.push(m);
    const hits = kernel.raycast(cx, cy, objs); let endHit = null, tileHit = null;
    for (const h of hits) { let o = h.object; while (o) { if (o.userData) { if (o.userData.marker && endHit == null) endHit = o.userData.end; if (o.userData.tid != null && tileHit == null) tileHit = o.userData.tid; } o = o.parent; } if (endHit != null || tileHit != null) break; }
    if (endHit != null) { playAtEnd(endHit); return; }
    if (tileHit != null) { if (G.s.bone.includes(tileHit)) { if (needDraw) humanDraw(); else if (humanTurnNow() && G.variant === "draw") ui.toast("You can only draw when you have no play", 1400); return; } if (G.s.hands[0].includes(tileHit)) { trySelect(tileHit); return; } }
    if (selectedId != null) { selectedId = null; clearMarkers(); relayout({ animate: true, dur: 0.16 }); refreshUI(); }
  }
  let _down = null; const canvas = kernel.renderer.domElement;
  canvas.addEventListener("pointerdown", (ev) => { if (ui) ui.closePop(); _down = (ev.button === 0 || ev.pointerType === "touch") ? { x: ev.clientX, y: ev.clientY, id: ev.pointerId } : null; });
  canvas.addEventListener("pointerup", (ev) => { if (!_down || _down.id !== ev.pointerId) return; const moved = Math.hypot(ev.clientX - _down.x, ev.clientY - _down.y); _down = null; if (moved < 8) handleClick(ev.clientX, ev.clientY); });
  canvas.addEventListener("pointercancel", () => { _down = null; });

  async function showHint() {
    if (phase !== "playing" || busy || thinking || !humanTurnNow() || needDraw || G.s.chain.length === 0) return;
    const moves = E.legalMoves(G.s, 0); if (!moves.length) return;
    ui.toast("Looking for a good play…", 2500); mt.assisted = true;
    const token = aiToken, serial = G.serial;
    const res = await engine.move({ state: G.s, seat: 0, level: "expert", samples: 80, timeMs: 650 });
    if (!res || !res.move || serial !== G.serial || token !== aiToken || phase !== "playing" || !humanTurnNow()) return;
    hintMove = res.move; selectedId = null; clearMarkers(); S.hint();
    const entry = (() => { const t = E.clone(G.s); return E.play(t, hintMove); })();
    ui.toast("Try " + E.notate(entry, hintMove.end) + " on the " + (hintMove.end === "L" ? "left" : "right") + " end", 3200);
    if (E.legalMoves(G.s, 0).filter((m) => m.id === hintMove.id).length > 1) showMarkers(hintMove.id, hintMove.end);
    updateHalos();
  }
  function restore(sn) {
    G.s = E.clone(sn.s); moveLog.length = sn.log; actionCount = sn.ac; rt = Object.assign({}, sn.rt); lastPlayedId = sn.last; mt.humanDraws = sn.mtDraws;
    selectedId = null; hintMove = null; needDraw = false; clearMarkers(); revealAll = false; roundOver = false;
  }
  function takeBack() {
    if (phase !== "playing" || roundOver || busy || !snaps.length) { if (ui) ui.toast("Nothing to take back"); return; }
    let target = snaps[snaps.length - 1];
    if (actionCount === target.ac) { if (snaps.length < 2) { ui.toast("Nothing to take back"); return; } snaps.pop(); target = snaps[snaps.length - 1]; }
    aiToken++; engine.cancel(); thinking = false; G.serial++; clock.stop(); mt.assisted = true;
    restore(target); snapAC = actionCount; ui.closeModal();
    for (const id in views) setHalo(views[id], null);
    relayout({ animate: true, dur: 0.3 }); refreshUI();
    setTimeout(() => runTurn(), 360);
  }
  async function resignRound() {
    if (phase !== "playing" || roundOver) return;
    if (!(await ui.confirm({ title: "Resign this round?", text: G.target ? "You forfeit the round: the lightest computer hand scores your pips." : "You forfeit the round and the computer wins.", ok: "Resign", cancel: "Keep playing" }))) return;
    endRoundSynthetic("resign", "You resigned the round");
  }
  async function copyMoves() {
    const txt = "[Event \"ForgeFlow Games dominoes\"]\n[Variant \"" + G.variant + "\"]\n" + moveLog.map((m, i) => (i + 1) + ". " + seatName(m.seat) + ": " + m.text).join("\n") + "\n";
    try { await navigator.clipboard.writeText(txt); ui.toast("Plays copied to the clipboard"); }
    catch (e) { try { const ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ui.toast("Plays copied to the clipboard"); } catch (e2) { ui.toast("Couldn't copy"); } }
  }
  async function onUIAction(act) {
    switch (act) {
      case "reset": resetCamera(); break;
      case "top": toggleTopView(); break;
      case "undo": takeBack(); break;
      case "hint": showHint(); break;
      case "copy": copyMoves(); break;
      case "draw": humanDraw(); break;
      case "achievements": ach.openPanel(); break;
      case "resign": resignRound(); break;
      case "new": if (phase !== "playing" || moveLog.length === 0 || roundOver || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu(); break;
    }
  }
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || (phase !== "playing" && phase !== "ended")) return;
    if (shell && shell.phase === "paused") return; if (ui && ui.hasModal()) return;
    const k = (e.key || "").toLowerCase();
    if (k === "r") resetCamera(); else if (k === "t") toggleTopView(); else if (k === "z") takeBack(); else if (k === "h") showHint();
    else if (k === " " || k === "d" || k === "enter") { if (needDraw) { e.preventDefault(); humanDraw(); } }
  });

  // ── layout mode + resize ────────────────────────────────────────────────────
  function setLayoutClass() {
    const m = pickMode(); const mode = m.portrait ? "strip" : (m.wide ? "wide" : "mid");
    if (!ui) return; ui.root.classList.toggle("strip", mode === "strip"); ui.root.classList.toggle("mid", mode === "mid"); return mode;
  }
  function onResize() {
    const m = pickMode(), wantPortrait = m.portrait;
    setLayoutClass();
    if (G.s && wantPortrait !== LAY.portrait) { LAY = computeLayout(wantPortrait, G.n); buildTable(); relayout({ animate: false }); resetCamera(); }
    else if (!userCam) resetCamera();
    _vo = "";
  }
  window.addEventListener("resize", () => { onResize(); setTimeout(onResize, 160); setTimeout(onResize, 480); });

  // ── build UI ────────────────────────────────────────────────────────────────
  ui = createDominoesUI({ parent: kernel.parent, themes: TABLE_THEMES, themeOrder: TABLE_THEME_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { action: onUIAction, theme: (id) => applyTheme(id, true), pref: (k) => { savePrefs(); updateHalos(); refreshUI(); } } });
  drawBtnEl = ui.root.querySelector('[data-r="drawBtn"]'); drawBtnEl.style.position = "absolute"; drawBtnEl.style.transform = "translate(-50%,-50%)"; drawBtnEl.style.animation = "none"; drawBtnEl.style.display = "none";
  const _setAB = ui.setActionBar; ui.setActionBar = function (o) { _setAB(o); drawBtnEl.style.display = o && o.draw ? "block" : "none"; };
  // opening state: a dealt table behind the title screen
  G.s = E.newRound({ n: 2, variant: "draw" }); clearViews(); for (const id of E.ALL) makeView(id); LAY = computeLayout(pickMode().portrait, 2); buildTable(); resetCamera(); snapAll(); setLayoutClass();
  orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35;

  // ── shell wiring (title / pause / how-to) ───────────────────────────────────
  function startFromMenu(diffLabel) {
    const lv = String(diffLabel || "").toLowerCase(); if (LEVELS_UI.includes(lv)) { prefs.level = lv; savePrefs(); }
    G.seed = null; G.allowAchTest = false; G.forceTest = false; beginGame();
  }
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent, title: content.title || "Dominoes", tagline: content.tagline || "", music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => E.LEVELS[l].label), defaultDifficulty: E.LEVELS[prefs.level].label,
      howTo: [
        { h: "GOAL", p: "Play all of your tiles. Each round is won by the first player to go out (a <b>domino</b>), or — if nobody can move — by the <b>lightest hand</b> (a blocked round). The winner scores the pips left in the other hands." },
        { h: "OPENING", p: "Seven tiles each (the rest wait in the <b>boneyard</b>). The highest double opens; with no double dealt, the heaviest tile opens. It is laid for you." },
        { h: "PLAY", p: "Click a tile that matches an open end of the line. If it fits both ends, click the lit end you want. Doubles are laid crosswise. Tiles you can play are softly lit." },
        { h: "DRAW OR BLOCK", p: "<b>Draw game:</b> no match? Click the boneyard (or the DRAW button, or press Space) and keep drawing until you can play; with an empty boneyard you pass. <b>Block game:</b> nobody draws — no match means you pass." },
        { h: "SCORING", p: "In a <b>match</b> the winner of each round scores the pips left in every other hand (a blocked round scores the others' pips minus the winner's own; a tie scores nothing). First to the target — 50, 100, 150 or 200 — wins. <b>Quick round</b> is a single hand." },
        { h: "TOOLS", p: "<b>Hint</b> (H) suggests a play. <b>Take back</b> (Z) returns to the start of your last turn. Right-drag to orbit, scroll to zoom, <b>R</b> resets the view, <b>T</b> looks straight down. Play 2, 3 or 4 players, pick a table style and set a round clock on the title screen." },
      ],
      onPlay: (d) => startFromMenu(d),
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} clockPausedByMenu = true; clock.pause(); },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
    });
    const mk = (tag, css, html) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; };
    const CHIP = "font:bold 13px 'Segoe UI',system-ui,monospace;padding:9px 14px;cursor:pointer;min-width:84px;letter-spacing:1px;border-radius:7px;color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c;transition:transform .08s";
    const _origMenu = shell.menu.bind(shell);
    shell.menu = function () {
      _origMenu();
      try {
        if (shell.phase !== "menu" || !shell.ov) return;
        const ov = shell.ov; ov.style.overflowY = "auto"; ov.style.justifyContent = "flex-start"; ov.style.padding = "10px 0 60px"; ov.style.gap = "9px";
        if (ov.firstChild) { ov.firstChild.style.marginTop = "auto"; const tt = ov.firstChild.firstChild; if (tt && tt.style) tt.style.fontSize = "clamp(38px,6vw,64px)"; }
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => { const lv = LEVELS_UI.find((l) => E.LEVELS[l].label === b.dataset.diff); if (!lv) return; b.style.minWidth = "128px"; b.style.padding = "8px 12px"; b.innerHTML = E.LEVELS[lv].label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.5px;opacity:.62;margin-top:2px">${E.LEVELS[lv].cap}</div>`; });
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          const group = (label, items, getter, setter, minW) => {
            sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", label));
            const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:94vw");
            const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = String(b.dataset.v) === String(getter()) ? "2px solid #7CFC9A" : "none"; });
            items.forEach(([v, text, aria]) => { const b = mk("button", CHIP + (minW ? ";min-width:" + minW + "px" : ""), text); b.dataset.v = v; b.setAttribute("aria-label", aria || text); b.onclick = () => { setter(v); savePrefs(); mark(); if (label === "OPPONENTS") menuNote(); }; r.appendChild(b); });
            mark(); sec.appendChild(r);
          };
          group("OPPONENTS", [[1, "1 computer"], [2, "2 computers"], [3, "3 computers"]], () => prefs.n - 1, (v) => { prefs.n = +v + 1; }, 108);
          group("GAME", [[0, "Quick round"], [50, "To 50"], [100, "To 100"], [150, "To 150"], [200, "To 200"]], () => prefs.target, (v) => { prefs.target = +v; }, 84);
          group("VARIANT", [["draw", "Draw game", "Draw from the boneyard when stuck"], ["block", "Block game", "No drawing: pass when stuck"]], () => prefs.variant, (v) => { prefs.variant = v; }, 112);
          const note = mk("div", "font-size:11px;opacity:.6;letter-spacing:.5px;min-height:14px"); sec.appendChild(note);
          const menuNote = () => { note.textContent = prefs.n === 4 ? "With four players the whole set is dealt: there is no boneyard, so it plays as a block game." : (prefs.n === 3 ? "Three players: 7 tiles each, 7 stay in the boneyard." : ""); }; menuNote();
          group("ROUND CLOCK (YOU)", [[0, "No clock", "No clock"], [3, "3 min", "3 minutes per round"], [5, "5 min", "5 minutes per round"], [10, "10 min", "10 minutes per round"]], () => prefs.minutes | 0, (v) => { prefs.minutes = +v; }, 84);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TABLE"));
          const tRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw"), nameEl = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", TABLE_THEMES[themeKey].name + " · " + TABLE_THEMES[themeKey].tileName + " tiles");
          const markT = () => Array.prototype.forEach.call(tRow.children, (c) => { c.style.outline = c.dataset.theme === themeKey ? "2px solid #fff" : "none"; });
          TABLE_THEME_ORDER.forEach((id) => { const th = TABLE_THEMES[id], c = mk("button", "width:min(60px,15vw);height:min(40px,10vw);border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th)); c.title = th.name; c.dataset.theme = id; c.setAttribute("aria-label", th.name + " table"); c.onclick = () => { applyTheme(id, true); nameEl.textContent = th.name + " · " + th.tileName + " tiles"; markT(); }; tRow.appendChild(c); });
          markT(); sec.appendChild(tRow); sec.appendChild(nameEl);
          const ab = mk("button", CHIP + ";margin-top:6px;min-width:200px", "🏆  ACHIEVEMENTS  (" + ach.count + " / " + ach.total + ")"); ab.onclick = () => ach.openPanel(); sec.appendChild(ab);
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
    shell.start();
    if (shell.phase === "menu") shell.menu();
  } else { beginGame(); }

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => { if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) { fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999; const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") + "\nturn " + (G.s ? G.s.turn : "-") + " phase " + phase + "\nchain " + (G.s ? G.s.chain.length : 0) + " bone " + (G.s ? G.s.bone.length : 0) + "\nengine " + (engine.usingWorker ? "worker" : "idle/fallback"); } });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__DOMINOES_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks ──────────────────────────────────────────────────────────────
  const achTrace = [];
  const markTest = () => { rt.testDriven = true; mt.testDriven = true; };
  const idle = async (maxMs) => { const t0 = performance.now(); while ((busy || thinking || (phase === "playing" && !roundOver && G.s.turn !== 0 && !G.s.over)) && performance.now() - t0 < (maxMs || 20000)) await sleep(40); return !(busy || thinking); };
  const controller = {
    __test: {
      music: () => music.state(),
      start: (o) => { o = o || {}; if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } Object.assign(prefs, { n: o.n || prefs.n, variant: o.variant || prefs.variant, target: o.target != null ? o.target : prefs.target, level: o.level || prefs.level, minutes: o.minutes != null ? o.minutes : prefs.minutes });
        G.seed = o.seed != null ? o.seed : null; G.forceTest = !!o.test; G.allowAchTest = false; beginGame(); return true; },
      deal: (o) => { if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } Object.assign(prefs, { n: o.n || 2, variant: o.variant || "draw", target: o.target != null ? o.target : 0, level: o.level || "casual", minutes: 0 }); G.seed = null; G.forceTest = true; G.allowAchTest = false; beginGame({ hands: o.hands, bone: o.bone || [] }); markTest(); return true; },
      state: () => ({ phase, turn: G.s && G.s.turn, busy, thinking, roundOver, needDraw, n: G.n, variant: G.variant, level: G.level, target: G.target, scores: G.scores.slice(), round: G.round, hand: G.s ? humanSorted() : [], counts: G.s ? G.s.hands.map((h) => h.length) : [], bone: G.s ? G.s.bone.length : 0, ends: G.s && G.s.ends, chain: G.s ? G.s.chain.length : 0, over: !!(G.s && G.s.over), result: G.s && G.s.result, portrait: LAY.portrait, selectedId, hint: hintMove }),
      full: () => G.s && E.clone(G.s),
      legal: () => (G.s ? E.legalMoves(G.s, 0) : []),
      play: (id, end) => { markTest(); if (phase !== "playing" || busy || !humanTurnNow()) return false; const mv = E.legalMoves(G.s, 0).find((m) => m.id === id && (!end || m.end === end)); if (!mv) return false; doPlay(0, mv); return true; },
      draw: () => { markTest(); if (!needDraw || busy) return false; doDraw(0); return true; },
      pass: () => { markTest(); if (busy || !humanTurnNow() || !E.mustPass(G.s)) return false; doPass(0); return true; },
      idle,
      // play the human seat automatically with the sharp heuristic until the round ends (test-driven: never unlocks achievements unless allowed)
      autoHuman: async (maxMs) => { markTest(); const t0 = performance.now(); while (phase === "playing" && !roundOver && performance.now() - t0 < (maxMs || 60000)) { await idle(5000); if (roundOver || phase !== "playing") break; if (!humanTurnNow() || busy) { await sleep(60); continue; } const s = G.s, moves = E.legalMoves(s, 0); if (moves.length) { const mv = E.chooseMove(s, 0, "sharp") || moves[0]; await doPlay(0, mv); } else if (E.canDraw(s)) { needDraw = true; await doDraw(0); } else if (E.mustPass(s)) await doPass(0); await sleep(50); } return { over: roundOver, result: G.s && G.s.result }; },
      hint: showHint, takeBack, resign: () => endRoundSynthetic("resign", "You resigned the round"),
      engineMode: () => (engine.usingWorker ? "worker" : "other"),
      setTheme: (k) => applyTheme(k, false), setLayout: (portrait) => { LAY = computeLayout(!!portrait, G.n); buildTable(); relayout({ animate: false }); resetCamera(); },
      // screen-space check: every tile's projected corners must sit inside the viewport (and clear of UI panels, reported separately)
      screen: () => { const el = kernel.renderer.domElement, w = el.clientWidth, h = el.clientHeight, out = []; const v = new THREE.Vector3();
        for (const id in views) { const g = views[id].group; if (!g.visible) continue; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { v.set(sx * TILE_L / 2, 0, sz * TILE_W / 2); g.localToWorld(v); v.project(kernel.camera); const px = (v.x * 0.5 + 0.5) * w, py = (-v.y * 0.5 + 0.5) * h; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } out.push({ id: +id, x0, x1, y0, y1, zone: G.s.chain.some((c) => c.id === +id) ? "chain" : (G.s.bone.includes(+id) ? "bone" : "hand") }); }
        return { w, h, tiles: out, margins: viewMargins, R: CAM_R }; },
      markers: () => { const el = kernel.renderer.domElement, r = el.getBoundingClientRect(), v = new THREE.Vector3(); return markers.map((m) => { v.copy(m.position).project(kernel.camera); return { end: m.userData.end, x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height }; }); },
      tileXY: (id) => { const o = controller.__test.screen().tiles.find((t) => t.id === id); const r = kernel.renderer.domElement.getBoundingClientRect(); return o ? { x: r.left + (o.x0 + o.x1) / 2, y: r.top + (o.y0 + o.y1) / 2 } : null; },
      tileScreenRect: (id) => { const o = controller.__test.screen().tiles.find((t) => t.id === id); return o || null; },
      poseOf: (id) => views[id] && Object.assign({}, views[id].pose),
      layoutOf: () => { const cl = chainLayout(); return { cs: cl.cs, poses: cl.poses }; },
      autoResolve: (seed) => { const r = E.rng(seed == null ? (Math.random() * 1e9) | 0 : seed), s = E.newRound({ n: 2, rand: r }); let g = 0; while (!s.over && g++ < 500) { const m = E.legalMoves(s, s.turn); if (m.length) E.play(s, m[Math.floor(r() * m.length)]); else if (E.canDraw(s)) E.draw(s); else E.pass(s); } return { ended: s.over, result: s.result }; },
      ach: {
        list: () => ach.list(), has: (slug) => ach.has(slug), count: () => ach.count, signedIn: () => ach.signedIn,
        unlock: (slug) => { achTrace.push({ slug, blocked: false, ok: ach.unlock(slug), via: "test" }); return achTrace[achTrace.length - 1]; },
        trace: () => achTrace.slice(), allowTest: (b) => { G.allowAchTest = !!b; return G.allowAchTest; },
        counters: () => ({ rounds_played: ach.get("rounds_played"), rounds_won: ach.get("rounds_won") }), openPanel: () => ach.openPanel(),
      },
    },
  };
  return controller;
});
