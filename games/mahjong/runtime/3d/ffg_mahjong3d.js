/**
 * FFG runtime — 3d/ffg_mahjong3d.js  (ES module)
 * MAHJONG SOLITAIRE in 3D on the ffg_kernel_3d substrate — rebuilt in the checkers / backgammon games' image:
 *   · rules, layouts, the solvable-deal generator, hint ranking and a proof-capable solver live in sim/mahjong_engine.js
 *     (tested; the winning-line search runs in a Web Worker with a main-thread fallback)
 *   · three layouts (Turtle 144, Pyramid 136, Fortress 124); every deal is generated solvable and has a replayable deal number
 *   · real rounded 3D tiles (ivory top over a coloured back) drawn as three instanced meshes, faces from one generated
 *     texture atlas, three tile sets and six table themes, dimmed blocked tiles, large tile numbers for phone screens
 *   · side panel (tiles left, free pairs, timer, matched pairs), take-back, hint on a proven winning line, solvable shuffle,
 *     a "this board can no longer be won" warning, optional time limit, personal records
 *   · achievements for signed-in players (ffg_achievements.js)
 * It is a SINGLE-PLAYER game: there is no opponent, so there is no AI and no online mode. Registers genre "mahjong3d".
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./mahjong_themes.js" + _V);
const { createMahjongUI } = await import("./mahjong_ui.js" + _V);
const { createMahjongSfx } = await import("./mahjong_sfx.js" + _V);
const { createMahjongClock } = await import("./mahjong_clock.js" + _V);
const { createEngineClient } = await import("./mahjong_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { MAHJONG_ACHIEVEMENTS } = await import("./mahjong_achievements.js" + _V);
const { TABLE_THEMES, TABLE_ORDER, DEFAULT_TABLE, TILE_SETS, TILE_SET_ORDER, DEFAULT_TILE_SET, ATLAS } = Themes;

// the rules engine is a classic script (also used by the worker) — load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.MahjongEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "mahjong_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

const PREF_KEY = "ffg_mahjong_prefs", STATS_KEY = "ffg_mahjong_stats";
const TILE_W = 1.78, TILE_D = 2.0, TILE_H = 1.3, BACK_H = TILE_H * 0.34;
const DIFFS = [
  { key: "relaxed", label: "Relaxed", cap: "Unlimited hints, shuffles, take-backs" },
  { key: "classic", label: "Classic", cap: "5 hints · 3 shuffles · 10 take-backs" },
  { key: "challenge", label: "Challenge", cap: "1 hint · 1 shuffle · 3 take-backs" },
];
const LIMITS = [[0, "No limit"], [15, "15 min"], [30, "30 min"], [45, "45 min"]];
const ease = { smooth: (x) => x * x * (3 - 2 * x), out: (x) => 1 - (1 - x) * (1 - x), outCubic: (x) => 1 - Math.pow(1 - x, 3), in: (x) => x * x, back: (x) => { const c = 1.6; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); } };

function loadPrefs() {
  const d = { table: DEFAULT_TABLE, tileSet: DEFAULT_TILE_SET, layout: "turtle", difficulty: "Relaxed", dim: true, corner: true, showTimer: true, warn: true, limit: 0 };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}
function loadStats() {
  const d = { games: 0, wins: 0, streak: 0, bestStreak: 0, best: {} };
  try { const s = JSON.parse(localStorage.getItem(STATS_KEY) || "{}"); return Object.assign(d, s, { best: Object.assign({}, s.best || {}) }); } catch (e) { return d; }
}
function makeSky(top, bot) {
  const cv = document.createElement("canvas"); cv.width = 8; cv.height = 256;
  const ctx = cv.getContext("2d"), g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, Themes.hexCss(top)); g.addColorStop(1, Themes.hexCss(bot));
  ctx.fillStyle = g; ctx.fillRect(0, 0, 8, 256);
  const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace; tex.mapping = THREE.EquirectangularReflectionMapping;
  return tex;
}
function shade(hex, f) {
  let r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; } else { r *= (1 + f); g *= (1 + f); b *= (1 + f); }
  const c = (v) => Math.max(0, Math.min(255, v | 0));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

register3d("mahjong3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.MahjongEngine;
  if (!E) throw new Error("mahjong engine failed to load");
  const music = createGameMusic("mahjong", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const S = createMahjongSfx();
  const prefs = loadPrefs();
  const stats = loadStats();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  const saveStats = () => { try { localStorage.setItem(STATS_KEY, JSON.stringify(stats)); } catch (e) {} };
  if (!TABLE_THEMES[prefs.table]) prefs.table = DEFAULT_TABLE;
  if (!TILE_SETS[prefs.tileSet]) prefs.tileSet = DEFAULT_TILE_SET;
  if (!E.LAYOUTS[prefs.layout]) prefs.layout = "turtle";
  if (!DIFFS.some((d) => d.label === prefs.difficulty)) prefs.difficulty = "Relaxed";
  const maxAniso = (kernel.renderer.capabilities && kernel.renderer.capabilities.getMaxAnisotropy) ? kernel.renderer.capabilities.getMaxAnisotropy() : 1;
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });

  // ── achievements (signed-in players; the portal files them, the module keeps a local copy for guests) ───────────────
  const ach = createAchievements({ game: "mahjong", defs: MAHJONG_ACHIEVEMENTS });
  let testDriven = false, achForce = false;       // test hooks that play FOR the player switch real unlocks off
  const unlock = (slug) => { if (testDriven && !achForce) return false; return ach.unlock(slug); };

  // ── state ───────────────────────────────────────────────────────────────────
  let g = E.newGame(prefs.layout, 1);
  let L = g.L, layoutId = L.id;
  let phase = "menu";                         // menu | playing | ended
  let diffKey = (DIFFS.find((d) => d.label === prefs.difficulty) || DIFFS[0]).key;
  let allow = { hints: Infinity, shuffles: Infinity, undos: Infinity };
  let selected = -1, hover = -1, hintPair = null, hintUntil = 0, dealing = false, serial = 0, aiToken = 0, analyzeToken = 0, analyzeTimer = null;
  let used = { hint: false, shuffle: false, undo: false }, lostWarned = false, rescued = false, deadNow = false;
  let matchTimes = [], blockedToasts = 0, finishedInfo = null, clockPausedByMenu = false;
  let hintBusy = false;
  const levelOf = () => E.DIFFICULTY[diffKey] || E.DIFFICULTY.relaxed;

  // ── scene: sky + lights (the warm lit-table look) ───────────────────────────
  const hemi = new THREE.HemisphereLight(0x705e46, 0x241a12, 0.5); scene.add(hemi);
  scene.add(new THREE.AmbientLight(0xffffff, 0.26));
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.55); rim.position.set(-16, 26, -20); scene.add(rim); }
  const spot = new THREE.SpotLight(0xfff1d6, 6.0, 0, Math.PI * 0.33, 0.62, 1.1); spot.position.set(0, 27, 3); spot.target.position.set(0, 0, 0.4); scene.add(spot.target); scene.add(spot);
  if (kernel.sun) {
    kernel.sun.color = new THREE.Color(0xffe9c4); kernel.sun.intensity = 2.4; kernel.sun.position.set(12, 44, 16);
    kernel.sun.shadow.mapSize.set(2048, 2048); const d = 30; Object.assign(kernel.sun.shadow.camera, { left: -d, right: d, top: d, bottom: -d, near: 1, far: 140 }); kernel.sun.shadow.camera.updateProjectionMatrix(); kernel.sun.shadow.bias = -0.0004;
  }
  kernel.renderer.toneMappingExposure = 1.06;
  if (kernel.enableBloom) kernel.enableBloom({ ssao: false, strength: 0.2, radius: 0.6, threshold: 0.86 });   // SSAO stays off: the full-screen AO pass cost ~2/3 of the frame for a marginal gain on a static board
  let skyTex = null;
  function applySky() {
    const th = TABLE_THEMES[prefs.table];
    const old = skyTex; skyTex = makeSky(th.sky[0], th.sky[1]); scene.background = skyTex;
    if (kernel.setEnvironment) kernel.setEnvironment(skyTex, 0.4);
    scene.fog = new THREE.FogExp2(shade(th.sky[1], -0.2), 0.0055);
    if (old) old.dispose();
  }

  // ── layout geometry in world units ──────────────────────────────────────────
  let spanX = 32, spanZ = 16, midX = 16, midZ = 8, stackH = 5;
  function setLayoutGeometry() {
    const b = L.bounds; spanX = b.maxX - b.minX; spanZ = b.maxY - b.minY; midX = (b.minX + b.maxX) / 2; midZ = (b.minY + b.maxY) / 2; stackH = (b.maxZ + 1) * TILE_H;
  }
  const slotPos = (i, out) => { const s = L.slots[i]; return out.set(s.x + 1 - midX, s.z * TILE_H + TILE_H / 2, s.y + 1 - midZ); };

  // ── table ───────────────────────────────────────────────────────────────────
  const maxA = maxAniso;
  function feltTex(color) {
    const s = 512, cv = document.createElement("canvas"); cv.width = cv.height = s; const ctx = cv.getContext("2d");
    ctx.fillStyle = Themes.hexCss(color); ctx.fillRect(0, 0, s, s);
    const img = ctx.getImageData(0, 0, s, s), d = img.data;
    for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 26; d[i] += n; d[i + 1] += n; d[i + 2] += n; }
    ctx.putImageData(img, 0, 0);
    ctx.globalAlpha = 0.06; ctx.strokeStyle = "#000"; for (let x = 0; x < s; x += 3) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, s); ctx.stroke(); }
    ctx.globalAlpha = 0.045; ctx.strokeStyle = "#dfeee6"; for (let y = 0; y < s; y += 3) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(s, y); ctx.stroke(); }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(7, 5); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxA; return t;
  }
  function woodTex(base) {
    const s = 512, cv = document.createElement("canvas"); cv.width = cv.height = s; const ctx = cv.getContext("2d");
    ctx.fillStyle = Themes.hexCss(base); ctx.fillRect(0, 0, s, s);
    for (let i = 0; i < 90; i++) {
      const y = Math.random() * s, dark = Math.random() < 0.55;
      ctx.strokeStyle = dark ? "rgba(0,0,0,0.15)" : "rgba(255,228,196,0.07)"; ctx.lineWidth = 0.6 + Math.random() * 2.6;
      ctx.beginPath(); ctx.moveTo(0, y); for (let x = 0; x <= s; x += 14) ctx.lineTo(x, y + Math.sin(x * 0.018 + i) * 3.5 + (Math.random() - 0.5) * 2.4); ctx.stroke();
    }
    const t = new THREE.CanvasTexture(cv); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(3, 3); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxA; return t;
  }
  let tableGroup = null;
  function disposeGroup(grp) { grp.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (m.map) m.map.dispose(); m.dispose(); }); } }); }
  function buildTable() {
    if (tableGroup) { scene.remove(tableGroup); disposeGroup(tableGroup); }
    const th = TABLE_THEMES[prefs.table], grp = new THREE.Group(), W = spanX + 7, D = spanZ + 7;
    const add = (mesh) => { grp.add(mesh); return mesh; };
    const plinth = add(new THREE.Mesh(new THREE.BoxGeometry(W + 4, 1.2, D + 4), new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTex(shade(th.frame, -0.25)), roughness: 0.5, metalness: 0.12, envMapIntensity: 0.3 })));
    plinth.position.set(0, -0.62, 0); plinth.receiveShadow = true;
    const frame = add(new THREE.Mesh(new THREE.BoxGeometry(W + 2.4, 0.5, D + 2.4), new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTex(th.frame), roughness: 0.34, metalness: 0.2, envMapIntensity: 0.45 })));
    frame.position.set(0, -0.18, 0); frame.receiveShadow = true;
    const felt = add(new THREE.Mesh(new THREE.BoxGeometry(W, 0.24, D), new THREE.MeshStandardMaterial({ color: 0xffffff, map: feltTex(th.felt), emissive: new THREE.Color(th.felt).multiplyScalar(0.05), roughness: 0.78, metalness: 0, envMapIntensity: 0.3 })));
    felt.position.set(0, -0.02, 0); felt.receiveShadow = true;
    const floor = add(new THREE.Mesh(new THREE.PlaneGeometry(160, 160), new THREE.MeshStandardMaterial({ color: 0xffffff, map: woodTex(th.floor), roughness: 0.82, metalness: 0, envMapIntensity: 0.2 })));
    floor.rotation.x = -Math.PI / 2; floor.position.set(0, -1.5, 0); floor.receiveShadow = true;
    const trimMat = new THREE.MeshStandardMaterial({ color: th.trim, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 });
    const iw = W - 2.2, idp = D - 2.2, gt = 0.16;
    for (const [bw, bd, x, z] of [[iw, gt, 0, idp / 2], [iw, gt, 0, -idp / 2], [gt, idp + gt, iw / 2, 0], [gt, idp + gt, -iw / 2, 0]]) {
      const bar = add(new THREE.Mesh(new THREE.BoxGeometry(bw, 0.05, bd), trimMat)); bar.position.set(x, 0.12, z);
    }
    tableGroup = grp; scene.add(grp);
  }

  // ── tiles: three instanced meshes (ivory top, coloured back, face decal) ────
  const NMAX = 144;
  const topGeo = new RoundedBoxGeometry(TILE_W, TILE_H - BACK_H, TILE_D, 3, 0.11); topGeo.translate(0, BACK_H / 2, 0);
  const backGeo = new RoundedBoxGeometry(TILE_W * 0.99, BACK_H + 0.04, TILE_D * 0.99, 2, 0.09); backGeo.translate(0, -(TILE_H - BACK_H) / 2 - 0.02 + 0.02, 0);
  const faceGeo = new THREE.PlaneGeometry(TILE_W * 0.86, TILE_D * 0.88); faceGeo.rotateX(-Math.PI / 2); faceGeo.translate(0, TILE_H / 2 + 0.006, 0);
  const cells = new Float32Array(NMAX * 2);
  faceGeo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
  const topMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.26, metalness: 0.02, envMapIntensity: 0.6 });
  const backMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42, metalness: 0.02, envMapIntensity: 0.4 });
  const faceMat = new THREE.MeshStandardMaterial({ map: null, color: 0xffffff, roughness: 0.3, metalness: 0.0, envMapIntensity: 0.5 });
  faceMat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec2 aCell;")
      .replace("#include <uv_vertex>", "#include <uv_vertex>\n#ifdef USE_MAP\n vMapUv = vec2((aCell.x + vMapUv.x) / " + ATLAS.cols + ".0, (" + (ATLAS.rows - 1) + ".0 - aCell.y + vMapUv.y) / " + ATLAS.rows + ".0);\n#endif");
  };
  faceMat.customProgramCacheKey = () => "mahjong-atlas-v1";
  const topMesh = new THREE.InstancedMesh(topGeo, topMat, NMAX), backMesh = new THREE.InstancedMesh(backGeo, backMat, NMAX), faceMesh = new THREE.InstancedMesh(faceGeo, faceMat, NMAX);
  for (const m of [topMesh, backMesh, faceMesh]) { m.frustumCulled = false; m.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1000); m.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(m); }
  topMesh.castShadow = true; topMesh.receiveShadow = true; backMesh.castShadow = true; backMesh.receiveShadow = true; faceMesh.receiveShadow = true;
  const _white = new THREE.Color(1, 1, 1); for (let i = 0; i < NMAX; i++) { topMesh.setColorAt(i, _white); backMesh.setColorAt(i, _white); faceMesh.setColorAt(i, _white); }
  const ts = Array.from({ length: NMAX }, () => ({ bx: 0, by: 0, bz: 0, x: 0, y: 0, z: 0, lift: 0, rx: 0, ry: 0, rz: 0, s: 1, vis: false }));
  let instDirty = true, colorDirty = true, atlasTex = null;
  const _M = new THREE.Matrix4(), _Q = new THREE.Quaternion(), _E = new THREE.Euler(), _P = new THREE.Vector3(), _S = new THREE.Vector3(), _C = new THREE.Color();
  function sync(i) {
    const t = ts[i];
    if (!t.vis) _P.set(0, -500, 0); else _P.set(t.x, t.y + t.lift, t.z);
    _E.set(t.rx, t.ry, t.rz); _Q.setFromEuler(_E); _S.setScalar(t.s);
    _M.compose(_P, _Q, _S); topMesh.setMatrixAt(i, _M); backMesh.setMatrixAt(i, _M); faceMesh.setMatrixAt(i, _M); instDirty = true;
  }
  function placeBase(i) { const t = ts[i]; t.x = t.bx; t.y = t.by; t.z = t.bz; t.lift = 0; t.rx = t.ry = t.rz = 0; t.s = 1; }
  function applyTileSet() {
    const set = TILE_SETS[prefs.tileSet];
    topMat.color.setHex(set.body); backMat.color.setHex(set.back);
    const cv = Themes.drawAtlas(prefs.tileSet, E.KINDS, prefs.corner);
    if (!atlasTex) { atlasTex = new THREE.CanvasTexture(cv); atlasTex.colorSpace = THREE.SRGBColorSpace; atlasTex.anisotropy = maxAniso; atlasTex.generateMipmaps = true; atlasTex.minFilter = THREE.LinearMipmapLinearFilter; faceMat.map = atlasTex; faceMat.needsUpdate = true; }
    else { atlasTex.image = cv; atlasTex.needsUpdate = true; }
  }
  function applyKinds() { for (let i = 0; i < L.N; i++) { cells[i * 2] = g.kind[i] % ATLAS.cols; cells[i * 2 + 1] = Math.floor(g.kind[i] / ATLAS.cols); } faceGeo.getAttribute("aCell").needsUpdate = true; }
  function layoutTiles(visibleAll) {
    const v = new THREE.Vector3();
    for (let i = 0; i < NMAX; i++) {
      const t = ts[i];
      if (i < L.N) { slotPos(i, v); t.bx = v.x; t.by = v.y; t.bz = v.z; placeBase(i); t.vis = visibleAll ? !!g.live[i] : false; } else { t.vis = false; }
      sync(i);
    }
    const n = L.N; topMesh.count = n; backMesh.count = n; faceMesh.count = n;
  }
  // colours: free tiles bright, blocked ones dimmed; the hovered / selected / hinted tiles are tinted
  const _free = new Uint8Array(NMAX);
  function recomputeFree() { for (let i = 0; i < L.N; i++) _free[i] = g.live[i] && E.isFree(g, i) ? 1 : 0; }
  function colorFor(i, now) {
    let r = 1, gg = 1, b = 1;
    if (prefs.dim && phase === "playing" && !_free[i]) { r = gg = b = 0.66; }
    if (i === hover && _free[i] && i !== selected) { r *= 1.14; gg *= 1.14; b *= 1.1; }
    if (i === selected) { r *= 1.3; gg *= 1.16; b *= 0.78; }
    if (hintPair && (i === hintPair[0] || i === hintPair[1]) && now < hintUntil) { const p = 0.5 + 0.5 * Math.sin(now * 7); r *= 0.7 + 0.1 * p; gg *= 1.15 + 0.3 * p; b *= 1.05 + 0.35 * p; }
    return _C.setRGB(r, gg, b);
  }
  function refreshColors(now) {
    now = now == null ? performance.now() / 1000 : now;
    for (let i = 0; i < L.N; i++) { const c = colorFor(i, now); topMesh.setColorAt(i, c); backMesh.setColorAt(i, c); faceMesh.setColorAt(i, c); }
    for (const m of [topMesh, backMesh, faceMesh]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    colorDirty = false;
  }

  // ── tweens, particles, banners ──────────────────────────────────────────────
  const tw = (o) => new Promise((res) => kernel.tween(Object.assign({}, o, { onComplete: () => { if (o.onComplete) o.onComplete(); res(); } })));
  const wait = (s) => tw({ target: { t: 0 }, to: { t: 1 }, duration: Math.max(0.001, s) });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const twTile = (i, to, dur, easing) => tw({ target: ts[i], to, duration: dur, ease: easing || ease.smooth, onUpdate: () => sync(i) }).then(() => sync(i));
  let _dot = null;
  function softDot() {
    if (_dot) return _dot;
    const c = document.createElement("canvas"); c.width = c.height = 64; const gx = c.getContext("2d");
    const r = gx.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.45, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = r; gx.fillRect(0, 0, 64, 64); _dot = new THREE.CanvasTexture(c); return _dot;
  }
  function burstFx(pos, o) {
    const n = o.n || 12, geo = new THREE.BufferGeometry(), p = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { p[i * 3] = pos.x; p[i * 3 + 1] = pos.y; p[i * 3 + 2] = pos.z; const a = Math.random() * Math.PI * 2, sp = (0.4 + Math.random() * 0.6) * (o.speed || 3); vel.push([Math.cos(a) * sp, (0.3 + Math.random()) * (o.up || 2), Math.sin(a) * sp]); }
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const mat = new THREE.PointsMaterial({ color: o.color || 0xffd27a, size: (o.size || 0.1) * 2, map: softDot(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
    let life = 0; const life1 = o.life || 0.6, gr = o.g == null ? 9.8 : o.g;
    const upd = (dt) => {
      life += dt; const a = geo.attributes.position.array;
      for (let i = 0; i < n; i++) { a[i * 3] += vel[i][0] * dt; a[i * 3 + 1] += (vel[i][1] - gr * life) * dt; a[i * 3 + 2] += vel[i][2] * dt; }
      geo.attributes.position.needsUpdate = true; mat.opacity = Math.max(0, 1 - life / life1);
      if (life > life1) { scene.remove(pts); geo.dispose(); mat.dispose(); const k = kernel._updaters.indexOf(upd); if (k >= 0) kernel._updaters.splice(k, 1); }
    };
    kernel.onUpdate(upd);
  }
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) {
        _bannerEl = document.createElement("div");
        Object.assign(_bannerEl.style, { position: "absolute", top: "30%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" });
        kernel.parent.appendChild(_bannerEl);
      }
      _bannerEl.style.color = Themes.hexCss(colorHex || 0xffffff); _bannerEl.style.fontSize = "clamp(24px,5vw,50px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1"; clearTimeout(_bannerEl._t);
      _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, ms || 1000);
    } catch (e) {}
  }

  // ── camera ──────────────────────────────────────────────────────────────────
  kernel.camera.fov = 42; kernel.camera.updateProjectionMatrix();
  // The kernel keeps the HORIZONTAL view at the 16:9 design width on narrower screens (widening the vertical fov up to 85 deg),
  // so work out how much of the board width a given aspect really shows.
  const hTanFor = (asp) => (asp >= 16 / 9 ? Math.tan(21 * Math.PI / 180) * asp : Math.min(Math.tan(21 * Math.PI / 180) * 16 / 9, Math.tan(42.5 * Math.PI / 180) * asp));
  function viewMetrics() {   // on wide screens the side panel and toolbar cover the edges: centre the board in what is left
    const el = kernel.renderer.domElement, w = el.clientWidth || innerWidth, h = el.clientHeight || innerHeight, wide = w >= 1200, panel = wide ? 284 : 0, tool = wide ? 66 : 0;
    const portrait = w / h < 0.95, side = !wide && w <= 820 ? 0 : 0;
    return { w, h, wide, vshift: !wide && !portrait && w > 820 ? Math.round(h * 0.06) : 0, shift: (panel - tool) / 2, asp: Math.max(0.2, (w - panel - tool - side) / h), portrait };
  }
  const polarFor = () => (viewMetrics().portrait ? 0.3 : 0.5);
  function baseRadius() {
    const m = viewMetrics(), hT = hTanFor(m.asp), vT = hT / m.asp, p = polarFor();
    const rw = ((spanX + (m.portrait ? 1.6 : 4.5)) / 2) / hT;
    const halfV = ((spanZ + 4.5) / 2) * Math.cos(p) + stackH * Math.sin(p) * 0.6 + 1.2;
    let rv = halfV / vT;
    if (m.portrait) rv = rv * 0.8;      // portrait has spare height: the width is what limits the size, the toolbar + panel sit above and below the board
    else if (m.w <= 820) rv *= 1.12;
    else if (!m.wide) rv *= 1.14;      // mid-size window: the stats panel and toolbars would sit over the far corners of a wide board    // landscape phone: keep clear of the bottom toolbar
    return Math.max(24, Math.max(rw, rv) * 1.07);
  }
  let _vo = "";
  function applyViewOffset() {
    const m = viewMetrics(), key = m.w + "x" + m.h + ":" + m.shift + ":" + m.vshift;
    if (key === _vo) return; _vo = key;
    if (m.shift || m.vshift) kernel.camera.setViewOffset(m.w, m.h, -m.shift, -m.vshift, m.w, m.h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
  }
  let CAM_POLAR = polarFor(), CAM_R = baseRadius();
  const camAt = (az, polar, r) => new THREE.Vector3(Math.sin(polar) * r * Math.sin(az), Math.cos(polar) * r, Math.sin(polar) * r * Math.cos(az));
  kernel.camera.position.copy(camAt(0, CAM_POLAR, CAM_R));
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0.8, z: 0 }, minDistance: 12, maxDistance: 160, minPolarAngle: 0.08, maxPolarAngle: Math.PI * 0.46, rotateButton: "right", enablePan: true, autoRotate: true, autoRotateSpeed: 0.32 });
  orbit.touches = { ONE: null, TWO: THREE.TOUCH.DOLLY_PAN };   // a one-finger drag must stay a tap on a tile; two fingers zoom + pan
  orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
  let viewRemain = 0, polarGoal = null, topView = false, _introTween = null;
  const camAz = () => Math.atan2(kernel.camera.position.x - orbit.target.x, kernel.camera.position.z - orbit.target.z);
  const rotateView = (delta) => { viewRemain += delta; orbit.autoRotate = false; };
  const _Y = new THREE.Vector3(0, 1, 0), _off = new THREE.Vector3(), _sph = new THREE.Spherical();
  function rotateAboutTarget(da) { _off.copy(kernel.camera.position).sub(orbit.target).applyAxisAngle(_Y, da); kernel.camera.position.copy(orbit.target).add(_off); }
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.1 : CAM_POLAR; orbit.autoRotate = false; if (ui) ui.setActive("top", topView); }
  orbit.addEventListener("start", () => { viewRemain = 0; polarGoal = null; orbit.autoRotate = false; });
  function setView(intro) {
    CAM_POLAR = polarFor(); CAM_R = baseRadius(); orbit.minDistance = CAM_R * 0.28; orbit.maxDistance = CAM_R * 2.2;
    viewRemain = 0; polarGoal = null; topView = false; if (ui) ui.setActive("top", false); orbit.target.set(0, 0.8, 0);
    if (_introTween) { _introTween.t = 1; _introTween = null; }
    if (!intro) { kernel.camera.position.copy(camAt(0, CAM_POLAR, CAM_R)); orbit.update(); return; }
    const p = { k: 0 };
    kernel.camera.position.copy(camAt(0.5, CAM_POLAR * 0.6, CAM_R * 1.25)); orbit.update(); viewRemain = -0.5;
    const place = () => { const k = p.k, a = camAz(); _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off); const polar = (polarGoal != null || topView) ? _sph.phi : CAM_POLAR * (1 - 0.4 * (1 - k)); kernel.camera.position.copy(orbit.target).add(camAt(a, polar, CAM_R * (1 + 0.25 * (1 - k)))); };
    _introTween = kernel.tween({ target: p, to: { k: 1 }, duration: 1.2, ease: ease.outCubic, onUpdate: place });
  }
  let _rsz = null;
  window.addEventListener("resize", () => { clearTimeout(_rsz); _rsz = setTimeout(() => { if (phase === "menu" || !userMovedCam) setView(false); }, 120); });
  let userMovedCam = false; orbit.addEventListener("start", () => { userMovedCam = true; });

  // ── UI ──────────────────────────────────────────────────────────────────────
  let ui = null, shell = null;
  const clock = createMahjongClock({
    onTick: (v) => { if (ui) ui.setClock(v, prefs.showTimer); },
    onFlag: () => { if (phase === "playing") finish(false, "time"); },
  });

  // ── game flow ───────────────────────────────────────────────────────────────
  function setLayout(id) {
    if (!E.LAYOUTS[id]) id = "turtle";
    L = E.LAYOUTS[id]; layoutId = id; setLayoutGeometry(); buildTable();
  }
  function dealVisual(drop) {
    applyKinds(); layoutTiles(true); recomputeFree(); colorDirty = true;
    if (!drop) return;
    dealing = true; const mySerial = serial;
    for (let i = 0; i < L.N; i++) { const t = ts[i]; t.lift = 9 + Math.random() * 3; t.s = 1; sync(i); const delay = (L.slots[i].z * 0.12 + Math.random() * 0.25); wait(delay).then(() => { if (mySerial === serial) twTile(i, { lift: 0 }, 0.42, ease.out); }); }
    wait(0.95).then(() => { if (mySerial === serial) dealing = false; });
  }
  function labelFor(a, b) { return E.pairLabel(g.kind[a], g.kind[b]); }
  function pairList() { return g.history.map((h) => ({ label: E.pairLabel(g.kind[h[0]], g.kind[h[1]]) })); }
  function counters() { return { hint: allow.hints === Infinity ? Infinity : allow.hints, shuffle: allow.shuffles === Infinity ? Infinity : allow.shuffles, undo: allow.undos === Infinity ? Infinity : allow.undos }; }
  function refreshUI() {
    if (!ui) return;
    const rem = E.remaining(g), pairs = E.legalPairs(g).length;
    ui.setStats({ layout: L.name, deal: g.seed, tiles: rem, total: L.N, free: pairs, matches: g.history.length });
    ui.setPairs(pairList()); ui.setCounters(counters());
    const playing = phase === "playing";
    ui.setEnabled({ undo: playing && g.history.length > 0 && allow.undos > 0, hint: playing && rem > 0 && allow.hints > 0, shuffle: playing && rem >= 4 && allow.shuffles > 0, restart: true, new: true });
    ui.pulse("shuffle", playing && rem > 0 && pairs === 0 && allow.shuffles > 0);
    if (phase === "ended") return;
    if (rem === 0) ui.setStatus({ tone: "over", text: "Board cleared", sub: "" });
    else if (pairs === 0) ui.setStatus({ tone: "opp", text: "No moves left", sub: allow.shuffles > 0 ? "Shuffle to continue, or take a move back" : "Take a move back" });
    else if (deadNow) ui.setStatus({ tone: "opp", text: "Can't be won from here", sub: "Take a move back or shuffle" });
    else if (selected >= 0) ui.setStatus({ tone: "you", text: "Now pick its match", sub: pairs + (pairs === 1 ? " free pair" : " free pairs") });
    else ui.setStatus({ tone: "you", text: "Pick a free tile", sub: pairs + (pairs === 1 ? " free pair" : " free pairs") });
    ui.setWarn(deadNow && pairs > 0 ? "No winning line is left on this board. Take a move back or shuffle." : "");
  }
  function afterChange() { recomputeFree(); colorDirty = true; refreshUI(); }

  function select(i) { deselect(); selected = i; const t = ts[i]; twTile(i, { lift: 0.5 }, 0.12, ease.out); S.select(); colorDirty = true; refreshUI(); }
  function deselect(silent) { if (selected >= 0) { const i = selected; selected = -1; if (ts[i].vis) twTile(i, { lift: 0 }, 0.1, ease.out); colorDirty = true; if (!silent) refreshUI(); } }
  function blockedFeedback(i) {
    S.blocked();
    const t = ts[i]; const dx = 0.12; tw({ target: t, to: { x: t.bx + dx }, duration: 0.05, onUpdate: () => sync(i) }).then(() => tw({ target: t, to: { x: t.bx - dx }, duration: 0.07, onUpdate: () => sync(i) })).then(() => tw({ target: t, to: { x: t.bx }, duration: 0.05, onUpdate: () => sync(i) }));
    if (blockedToasts++ < 3 && ui) ui.toast("Blocked: a tile needs nothing on top and a free left or right side", 2600);
  }
  function onTile(i) {
    if (phase !== "playing" || dealing || i < 0 || !g.live[i]) return;
    if (!E.isFree(g, i)) { blockedFeedback(i); return; }
    if (selected < 0) { select(i); return; }
    if (selected === i) { deselect(); S.deselect(); return; }
    if (E.canMatch(g, selected, i)) { const a = selected; selected = -1; colorDirty = true; doMatch(a, i); return; }
    select(i);
  }
  function doMatch(a, b) {
    if (!E.play(g, a, b)) return false;
    hintPair = null; clearAnalysis();
    S.match();
    removeVisual(a, b);
    // achievements that happen at the moment of a match
    const ka = g.kind[a], kb = g.kind[b], grp = E.matchGroup(ka);
    unlock("first_pair");
    if (grp === 34 && ka !== kb) unlock("mixed_flowers");
    if (grp === 35 && ka !== kb) unlock("mixed_seasons");
    const tNow = clock.elapsed(); matchTimes.push(tNow); while (matchTimes.length > 5) matchTimes.shift();
    if (matchTimes.length === 5 && tNow - matchTimes[0] <= 10000) unlock("five_in_ten");
    deadNow = false; afterChange();
    const rem = E.remaining(g);
    if (rem === 0) { finish(true); return true; }
    if (E.legalPairs(g).length === 0) {
      S.warn();
      if (allow.shuffles > 0) { ui.toast("No free matches left: shuffle, or take a move back", 3000); }
      else if (allow.undos <= 0) { setTimeout(() => { if (phase === "playing" && E.legalPairs(g).length === 0) finish(false, "stuck"); }, 700); }
      else ui.toast("No free matches left: take a move back", 3000);
      return true;
    }
    scheduleAnalysis();
    return true;
  }
  function removeVisual(a, b) {
    const A = ts[a], B = ts[b], mx = (A.bx + B.bx) / 2, mz = (A.bz + B.bz) / 2;
    const pa = new THREE.Vector3(A.x, A.y + A.lift + 0.6, A.z), pb = new THREE.Vector3(B.x, B.y + B.lift + 0.6, B.z);
    burstFx(pa, { n: 9, color: 0xffe2a0, speed: 2.6, up: 2.4, size: 0.12, life: 0.55, g: 7 }); burstFx(pb, { n: 9, color: 0xffe2a0, speed: 2.6, up: 2.4, size: 0.12, life: 0.55, g: 7 });
    [[a, A], [b, B]].forEach(([i, T]) => {
      twTile(i, { x: T.x + (mx - T.x) * 0.55, z: T.z + (mz - T.z) * 0.55, lift: T.lift + 1.9, s: 0.04, rz: (Math.random() - 0.5) * 1.3 }, 0.36, ease.smooth).then(() => { T.vis = false; sync(i); });
    });
  }
  function restoreVisual(a, b) {
    [a, b].forEach((i, k) => {
      const T = ts[i]; placeBase(i); T.lift = 2.6; T.s = 0.2; T.vis = true; sync(i);
      wait(k * 0.07).then(() => twTile(i, { lift: 0, s: 1 }, 0.3, ease.back));
    });
  }

  // ── take-back / hint / shuffle ──────────────────────────────────────────────
  function doUndo() {
    if (phase !== "playing" || dealing) return false;
    if (!g.history.length) return false;
    if (allow.undos <= 0) { ui.toast("No take-backs left on this difficulty"); return false; }
    deselect(true); hintPair = null; clearAnalysis();
    const h = E.undo(g); if (!h) return false;
    if (allow.undos !== Infinity) allow.undos--;
    used.undo = true; if (lostWarned) rescued = true;
    deadNow = false; S.undo(); restoreVisual(h[0], h[1]);
    afterChange(); scheduleAnalysis(); return true;
  }
  async function doHint() {
    if (phase !== "playing" || dealing || hintBusy) return false;
    if (allow.hints <= 0) { ui.toast("No hints left on this difficulty"); return false; }
    if (E.legalPairs(g).length === 0) { ui.toast("No free matches: shuffle or take a move back"); return false; }
    hintBusy = true; const my = serial, tok = ++aiToken;
    const r = await engine.hint({ layout: layoutId, kind: g.kind, live: g.live, maxNodes: 80000, timeMs: 700 });
    hintBusy = false;
    if (tok !== aiToken || my !== serial || phase !== "playing") return false;
    let a, b, proven = false;
    if (r && !r.none && E.canMatch(g, r.a, r.b)) { a = r.a; b = r.b; proven = !!r.proven; }
    else { const rk = E.rankPairs(g)[0]; if (!rk) return false; a = rk.a; b = rk.b; }
    if (allow.hints !== Infinity) allow.hints--;
    used.hint = true; unlock("first_hint");
    deselect(true); hintPair = [a, b]; hintUntil = performance.now() / 1000 + 3.2; colorDirty = true; S.hint();
    ui.toast(proven ? "Hint: this pair keeps the board winnable" : (r && r.result === "lost" ? "No winning line is left: this is the best remaining match" : "Hint: a good match to take"), 2600);
    refreshUI(); return true;
  }
  function doShuffle() {
    if (phase !== "playing" || dealing) return false;
    if (allow.shuffles <= 0) { ui.toast("No shuffles left on this difficulty"); return false; }
    if (E.remaining(g) < 4) { ui.toast("Too few tiles left to shuffle"); return false; }
    deselect(true); hintPair = null; clearAnalysis();
    if (!E.shuffle(g)) { ui.toast("Could not find a new arrangement: try again"); return false; }
    if (allow.shuffles !== Infinity) allow.shuffles--;
    used.shuffle = true; deadNow = false; S.shuffle(); ui.toast("Shuffled: the board is still winnable", 2200);
    const live = []; for (let i = 0; i < L.N; i++) if (g.live[i]) live.push(i);
    live.forEach((i) => { const d = Math.random() * 0.16; wait(d).then(() => twTile(i, { lift: 1.5, ry: (Math.random() - 0.5) * 1.1 }, 0.2, ease.out)); });
    wait(0.34).then(() => { applyKinds(); });
    wait(0.5).then(() => { live.forEach((i) => twTile(i, { lift: 0, ry: 0 }, 0.24, ease.out)); });
    afterChange(); scheduleAnalysis(); return true;
  }
  // "can this board still be won?" — an exhaustive search in the worker; it only ever says LOST when that is proven
  function clearAnalysis() { analyzeToken++; clearTimeout(analyzeTimer); }
  function scheduleAnalysis() {
    clearTimeout(analyzeTimer);
    if (!prefs.warn || phase !== "playing") return;
    const my = ++analyzeToken, sr = serial;
    analyzeTimer = setTimeout(async () => {
      if (my !== analyzeToken || sr !== serial || phase !== "playing" || E.remaining(g) === 0 || E.legalPairs(g).length === 0) return;
      const r = await engine.solve({ layout: layoutId, kind: g.kind, live: g.live, maxNodes: 120000, timeMs: 1800 });
      if (!r || my !== analyzeToken || sr !== serial || phase !== "playing") return;
      const lost = r.result === "lost";
      if (lost && !deadNow) { deadNow = true; lostWarned = true; S.warn(); }
      else if (!lost && deadNow) deadNow = false;
      refreshUI();
    }, 450);
  }

  // ── start / finish ──────────────────────────────────────────────────────────
  function beginGame(o) {
    o = o || {};
    serial++; clearAnalysis(); aiToken++; hintBusy = false; deselect(true); hintPair = null; selected = -1; hover = -1; finishedInfo = null;
    const id = E.LAYOUTS[o.layout || prefs.layout] ? (o.layout || prefs.layout) : "turtle";
    if (id !== layoutId) { setLayout(id); }
    prefs.layout = id; savePrefs();
    const seed = o.seed != null ? (o.seed >>> 0) : E.randomSeed();
    g = E.newGame(id, seed); L = g.L;
    const dk = o.difficulty || diffKey; if (E.DIFFICULTY[dk]) diffKey = dk;
    const lv = levelOf(); allow = { hints: lv.hints, shuffles: lv.shuffles, undos: lv.undos };
    used = { hint: false, shuffle: false, undo: false }; lostWarned = false; rescued = false; deadNow = false; matchTimes = [];
    if (!o.fromTest) testDriven = false;
    phase = "playing"; if (shell) shell.phase = "playing";
    userMovedCam = false;
    dealVisual(true); setView(true); orbit.autoRotate = false;
    ui.closeModal(); ui.show(); ui.setWarn(""); ui.setActive("top", false);
    clock.configure((o.limitMin != null ? o.limitMin : prefs.limit) * 60000); clockPausedByMenu = false;
    const my = serial; wait(0.9).then(() => { if (my === serial && phase === "playing") { clock.start(); } });
    ui.setClock({ elapsed: 0, limit: clock.limit, remaining: clock.limit }, prefs.showTimer);
    try { music.setMode("play"); music.start(); } catch (e) {}
    try { const _arm = () => { try { music.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", _arm); window.removeEventListener("keydown", _arm); }; window.addEventListener("pointerdown", _arm); window.addEventListener("keydown", _arm); } catch (e) {}
    S.unlock(); recomputeFree(); colorDirty = true; refreshUI(); scheduleAnalysis();
  }
  function fmtT(ms) { return ui ? ui.fmtTime(ms) : String(ms); }
  function finish(win, reason) {
    if (phase !== "playing") return;
    phase = "ended"; if (shell) shell.phase = "ended";
    clock.stop(); clearAnalysis(); deselect(true); hintPair = null; ui.setWarn("");
    const ms = clock.elapsed(), rec = !testDriven;
    let recordText = "", newBest = false;
    if (rec) {
      stats.games++;
      if (win) {
        stats.wins++; stats.streak++; stats.bestStreak = Math.max(stats.bestStreak, stats.streak);
        const prev = stats.best[layoutId]; if (!prev || ms < prev) { stats.best[layoutId] = ms; newBest = true; }
      } else stats.streak = 0;
      saveStats();
    }
    if (win) {
      const unaided = !used.hint && !used.shuffle && !used.undo;
      unlock("first_clear");
      if (layoutId === "pyramid") unlock("clear_pyramid");
      if (layoutId === "fortress") unlock("clear_fortress");
      if (unaided) unlock("unaided_clear");
      if (diffKey === "challenge") unlock("challenge_clear");
      if (layoutId === "turtle" && ms < 6 * 60000) unlock("turtle_6min");
      if (rescued) unlock("second_wind");
      if (layoutId === "turtle" && diffKey === "challenge" && unaided) unlock("perfect_challenge");
      if (rec || achForce) {
        if (stats.wins >= 10) unlock("ten_wins");
        if (stats.wins >= 50) unlock("fifty_wins");
        if (stats.streak >= 5) unlock("win_streak_5");
      }
      S.end(true); banner("BOARD CLEARED", 0x58d68d, 900);
      for (let i = 0; i < 6; i++) setTimeout(() => burstFx(new THREE.Vector3((Math.random() - 0.5) * spanX * 0.7, 3 + Math.random() * 3, (Math.random() - 0.5) * spanZ * 0.7), { n: 22, color: [0xffd27a, 0x7fe3ff, 0xff9ec4, 0x9dffb6][i % 4], speed: 4, up: 4, size: 0.16, life: 1.1, g: 6 }), i * 180);
      const best = stats.best[layoutId];
      recordText = (newBest ? "New personal best on " + L.name + ": " + fmtT(ms) : "Your best on " + L.name + ": " + (best ? fmtT(best) : "-")) + (stats.streak > 1 ? " · " + stats.streak + " cleared in a row" : "");
    } else { S.end(false); recordText = stats.wins + " of " + stats.games + " boards cleared"; }
    const aids = [used.hint && "hints", used.shuffle && "shuffles", used.undo && "take-backs"].filter(Boolean);
    finishedInfo = { win, reason, ms, matches: g.history.length };
    refreshUI();
    const btns = [{ id: "new", label: "NEW DEAL", primary: true }, { id: "same", label: "SAME DEAL AGAIN" }, { id: "ach", label: "ACHIEVEMENTS", keep: true }, { id: "menu", label: "MENU" }];
    setTimeout(async () => {
      if (phase !== "ended" || !finishedInfo) return;
      const text = win ? L.name + " cleared in " + fmtT(ms) + " with " + g.history.length + " matches" + (aids.length ? " (used " + aids.join(", ") + ")" : ", unaided") + "."
        : reason === "time" ? "Time ran out with " + E.remaining(g) + " tiles left." : "No free matches are left and there is nothing left to shuffle or take back. " + E.remaining(g) + " tiles remain.";
      const id = await ui.showResult({ kind: win ? "win" : "loss", title: win ? "Board cleared" : (reason === "time" ? "Out of time" : "No moves left"), text, record: recordText, buttons: btns, onAction: (bid) => { if (bid === "ach") ach.openPanel(); } });
      if (id === "new") newDeal(true); else if (id === "same") sameDeal(true); else goMenu();
    }, win ? 1100 : 800);
  }
  async function newDeal(force) {
    if (!force && phase === "playing" && g.history.length > 0 && !(await ui.confirm({ title: "Deal a new board?", text: "This board will be abandoned.", ok: "NEW DEAL", cancel: "KEEP PLAYING" }))) return;
    beginGame({ layout: layoutId });
  }
  async function sameDeal(force) {
    if (!force && phase === "playing" && g.history.length > 0 && !(await ui.confirm({ title: "Start this deal again?", text: "Your matches on this board will be cleared.", ok: "START AGAIN", cancel: "KEEP PLAYING" }))) return;
    beginGame({ layout: layoutId, seed: g.seed });
  }
  function goMenu() {
    serial++; clearAnalysis(); aiToken++; clock.stop(); clock.configure(0); phase = "menu"; finishedInfo = null; selected = -1; hintPair = null; deadNow = false; dealing = false;
    ui.closeModal(); ui.hide(); ui.setWarn("");
    g = E.newGame(layoutId, E.randomSeed()); dealVisual(false); recomputeFree(); colorDirty = true;
    setView(false); orbit.autoRotate = true;
    try { music.setMode("menu"); music.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }
  function applyTable(id, persist) { prefs.table = id; if (persist) savePrefs(); buildTable(); applySky(); if (ui) ui.selectTable(id); }
  function applyTiles(id, persist) { prefs.tileSet = id; if (persist) savePrefs(); applyTileSet(); if (ui) ui.selectTileSet(id); }
  function onUIAction(act) {
    if (phase === "ended" && act !== "ach" && act !== "style") return;
    switch (act) {
      case "rotL": rotateView(Math.PI / 2); break;
      case "rotR": rotateView(-Math.PI / 2); break;
      case "top": toggleTopView(); break;
      case "undo": doUndo(); break;
      case "hint": doHint(); break;
      case "shuffle": doShuffle(); break;
      case "restart": sameDeal(); break;
      case "new": newDeal(); break;
      case "ach": ach.openPanel(); break;
      case "menu": if (shell && shell.phase === "playing") shell.pause(); break;
    }
  }

  // ── input ───────────────────────────────────────────────────────────────────
  const dom = kernel.renderer.domElement;
  const pickTile = (cx, cy) => { const hits = kernel.raycast(cx, cy, [topMesh, backMesh]); for (const h of hits) { if (h.instanceId != null && g.live[h.instanceId]) return h.instanceId; } return -1; };
  let down = null;
  dom.addEventListener("pointerdown", (ev) => { if (ev.button !== 0 && ev.pointerType === "mouse") return; down = { x: ev.clientX, y: ev.clientY, t: performance.now(), id: ev.pointerId, multi: false }; });
  dom.addEventListener("pointermove", (ev) => {
    if (down && Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 12) down.moved = true;
    if (ev.pointerType !== "mouse") return;
    if (phase !== "playing") { if (hover >= 0) { hover = -1; colorDirty = true; } return; }
    const now = performance.now(); if (now - (onTile._lh || 0) < 45) return; onTile._lh = now;
    const i = pickTile(ev.clientX, ev.clientY);
    if (i !== hover) { hover = i; colorDirty = true; }
    dom.style.cursor = i < 0 ? "default" : (_free[i] ? "pointer" : "not-allowed");
  });
  dom.addEventListener("pointerleave", () => { if (hover >= 0) { hover = -1; colorDirty = true; } });
  const activeTouches = new Set();
  dom.addEventListener("pointerdown", (ev) => { if (ev.pointerType === "touch") { activeTouches.add(ev.pointerId); if (activeTouches.size > 1 && down) down.multi = true; } });
  const upDone = (ev) => { activeTouches.delete(ev.pointerId); };
  dom.addEventListener("pointercancel", (ev) => { upDone(ev); down = null; });
  dom.addEventListener("pointerup", (ev) => {
    upDone(ev);
    const d = down; down = null;
    if (!d || d.moved || d.multi || ev.pointerId !== d.id || performance.now() - d.t > 700) return;
    if (ev.button !== 0 && ev.pointerType === "mouse") return;
    onTile(pickTile(ev.clientX, ev.clientY));
  });
  window.addEventListener("keydown", (e) => {
    if (phase !== "playing" || (shell && shell.phase !== "playing") || ui.hasModal()) return;
    if (e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA")) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    switch (e.code) {
      case "KeyH": e.preventDefault(); doHint(); break;
      case "KeyS": e.preventDefault(); doShuffle(); break;
      case "KeyZ": case "Backspace": e.preventDefault(); doUndo(); break;
      case "KeyQ": rotateView(Math.PI / 2); break;
      case "KeyE": rotateView(-Math.PI / 2); break;
      case "KeyT": toggleTopView(); break;
      case "KeyN": newDeal(); break;
      case "KeyR": sameDeal(); break;
    }
  });

  // ── per-frame ───────────────────────────────────────────────────────────────
  kernel.onUpdate((dt) => {
    applyViewOffset();
    if (Math.abs(viewRemain) > 1e-4) { const step = Math.abs(viewRemain) < 0.004 ? viewRemain : viewRemain * (1 - Math.exp(-dt * 8.5)); rotateAboutTarget(step); viewRemain -= step; }
    if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const dd = polarGoal - _sph.phi;
      if (Math.abs(dd) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += dd * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
    const now = performance.now() / 1000;
    if (hintPair) { if (now < hintUntil) colorDirty = true; else { hintPair = null; colorDirty = true; } }
    if (colorDirty) refreshColors(now);
    if (instDirty) { topMesh.instanceMatrix.needsUpdate = true; backMesh.instanceMatrix.needsUpdate = true; faceMesh.instanceMatrix.needsUpdate = true; instDirty = false; }
  });

  // a hidden tab must not keep spending your time
  document.addEventListener("visibilitychange", () => { if (document.hidden) { if (phase === "playing") clock.pause(); } else if (!clockPausedByMenu && phase === "playing") clock.resume(); });

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => {
      if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) {
        fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999; const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") +
          "\ntiles " + E.remaining(g) + "/" + L.N + "  layout " + layoutId + "  deal " + g.seed + "\nfree pairs " + E.legalPairs(g).length + "\nsolver " + (engine.usingWorker ? "worker" : "idle/fallback") + "  phase " + phase;
      }
    });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; } });
    window.__MAHJONG_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps, tiles: () => E.remaining(g), free: () => E.freeTiles(g).length, hasMatch: () => E.legalPairs(g).length > 0, slots: L.N, layout: () => L.slots.map((s, i) => ({ i, gx: s.x, gy: s.y, gz: s.z, live: !!g.live[i], face: E.KINDS[g.kind[i]] })) };
  })();

  // ── build the scene + UI ────────────────────────────────────────────────────
  setLayoutGeometry();
  ui = createMahjongUI({
    parent: kernel.parent, tables: TABLE_THEMES, tableOrder: TABLE_ORDER, tileSets: TILE_SETS, tileSetOrder: TILE_SET_ORDER,
    swatchCss: Themes.swatchCss, tileSwatchCss: Themes.tileSwatchCss, hexCss: Themes.hexCss, prefs,
    on: {
      action: onUIAction, table: (id) => applyTable(id, true), tileSet: (id) => applyTiles(id, true),
      pref: (k) => { savePrefs(); if (k === "corner") applyTileSet(); colorDirty = true; if (k === "showTimer") ui.setClock({ elapsed: clock.elapsed(), limit: clock.limit, remaining: Math.max(0, clock.limit - clock.elapsed()) }, prefs.showTimer); if (k === "warn") { if (!prefs.warn) { clearAnalysis(); deadNow = false; refreshUI(); } else scheduleAnalysis(); } },
    },
  });
  ui.selectTable(prefs.table); ui.selectTileSet(prefs.tileSet);
  applySky(); buildTable(); applyTileSet(); dealVisual(false); setView(false);
  orbit.autoRotate = true; orbit.autoRotateSpeed = 0.32;
  (function markTilesVisible() { /* menu preview: the dealt turtle is on the table behind the title */ })();

  // ── shell wiring (title / pause / how-to) ───────────────────────────────────
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent,
      title: content.title || "Mahjong Solitaire",
      tagline: content.tagline || "",
      music: null,
      difficulties: DIFFS.map((d) => d.label),
      defaultDifficulty: prefs.difficulty,
      howTo: [
        { h: "GOAL", p: "Clear every tile from the board by removing them two at a time. Pick a layout on the title screen: the <b>Turtle</b> (144 tiles), the <b>Pyramid</b> (136) or the <b>Fortress</b> (124)." },
        { h: "FREE TILES", p: "A tile is <b>free</b> when nothing rests on top of it AND its left or its right side is open. Blocked tiles are dimmed. Only free tiles can be picked." },
        { h: "MATCHING", p: "Click a free tile, then a free tile that matches it. Circles, bamboo, characters, winds and dragons match their exact twin. <b>Any flower</b> matches any flower and <b>any season</b> matches any season." },
        { h: "EVERY DEAL IS WINNABLE", p: "Each board is dealt so that it can be cleared. Your choices still matter: a careless match can bury a tile you need. If that happens the game warns you that no winning line is left, and you can take a move back or shuffle." },
        { h: "HINT · SHUFFLE · TAKE BACK", p: "<b>Hint</b> (H) shows a match; when the game can see a complete winning line from here, the hint is the first move of it. <b>Shuffle</b> (S) re-deals the remaining faces and keeps the board winnable. <b>Take back</b> (Z) undoes your last match. The difficulty sets how many of each you get." },
        { h: "TIME & RECORDS", p: "The timer counts your time on the board; you can also set a time limit on the title screen. Your best time on each layout and your cleared-in-a-row streak are saved on this device." },
        { h: "VIEW", p: "Right-drag to orbit, scroll to zoom, <b>Q</b>/<b>E</b> rotate in steps, <b>T</b> top-down view. On a phone: tap tiles, pinch to zoom, drag with two fingers to move the board." },
        { h: "ACHIEVEMENTS", p: "Sign in to ForgeFlow Games and your achievements are saved to your profile. Open the list from the title screen, the pause menu, or the trophy button." },
      ],
      onPlay: (d) => { const k = DIFFS.find((x) => x.label.toLowerCase() === String(d || "").toLowerCase()); if (k) { diffKey = k.key; prefs.difficulty = k.label; savePrefs(); } beginGame({}); },
      onPause: () => { kernel.stop(); try { music.setMode("menu"); } catch (e) {} clockPausedByMenu = true; clock.pause(); },
      onResume: () => { kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
      onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
    });
    const mk = (tag, css, html) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; };
    const CHIP = "font:bold 13px 'Segoe UI',system-ui,monospace;padding:9px 14px;cursor:pointer;min-width:84px;letter-spacing:1px;border-radius:7px;color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c;transition:transform .08s";
    const _origMenu = shell.menu.bind(shell);
    shell.menu = function () {
      _origMenu();
      try {
        if (shell.phase !== "menu" || !shell.ov) return;
        const ov = shell.ov;
        ov.style.overflowY = "auto"; ov.style.justifyContent = "flex-start"; ov.style.padding = "10px 0 60px"; ov.style.gap = "9px";
        if (ov.firstChild) { ov.firstChild.style.marginTop = "auto"; const tt = ov.firstChild.firstChild; if (tt && tt.style) tt.style.fontSize = "clamp(34px,6vw,64px)"; }
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => {
            const d = DIFFS.find((x) => x.label === b.dataset.diff); if (!d) return;
            b.style.minWidth = "150px"; b.style.padding = "8px 12px";
            b.innerHTML = d.label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.4px;opacity:.62;margin-top:2px">${d.cap}</div>`;
          });
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          const group = (label, items, getter, setter, minW) => {
            sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", label));
            const r = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center;max-width:94vw");
            const mark = () => Array.prototype.forEach.call(r.children, (b) => { b.style.outline = String(b.dataset.v) === String(getter()) ? "2px solid #7CFC9A" : "none"; });
            items.forEach(([v, text, aria]) => { const b = mk("button", CHIP + (minW ? ";min-width:" + minW + "px" : ""), text); b.dataset.v = v; b.setAttribute("aria-label", aria || text); b.onclick = () => { setter(v); savePrefs(); mark(); }; r.appendChild(b); });
            mark(); sec.appendChild(r);
          };
          group("LAYOUT", E.LAYOUT_ORDER.map((id) => [id, `${E.LAYOUTS[id].name} · ${E.LAYOUTS[id].N}`, `${E.LAYOUTS[id].name}, ${E.LAYOUTS[id].N} tiles`]), () => prefs.layout, (v) => { prefs.layout = v; setLayout(v); g = E.newGame(v, E.randomSeed()); dealVisual(false); recomputeFree(); colorDirty = true; setView(false); }, 128);
          group("TIME LIMIT", LIMITS.map(([m, t]) => [m, t, m ? m + " minutes" : "No time limit"]), () => prefs.limit | 0, (v) => { prefs.limit = +v; }, 84);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TABLE"));
          const tRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw");
          const tName = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", TABLE_THEMES[prefs.table].name);
          const markT = () => Array.prototype.forEach.call(tRow.children, (c) => { c.style.borderColor = c.dataset.id === prefs.table ? "#fff" : "transparent"; });
          TABLE_ORDER.forEach((id) => { const th = TABLE_THEMES[id]; const c = mk("button", "width:min(40px,10.4vw);height:min(40px,10.4vw);border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th)); c.title = th.name; c.dataset.id = id; c.setAttribute("aria-label", th.name + " table"); c.onclick = () => { applyTable(id, true); tName.textContent = th.name; markT(); }; tRow.appendChild(c); });
          markT(); sec.appendChild(tRow); sec.appendChild(tName);
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TILES"));
          const sRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw");
          const markS = () => Array.prototype.forEach.call(sRow.children, (c) => { c.style.borderColor = c.dataset.id === prefs.tileSet ? "#fff" : "rgba(255,255,255,.18)"; });
          TILE_SET_ORDER.forEach((id) => { const ts2 = TILE_SETS[id]; const c = mk("button", "width:min(40px,10.4vw);height:min(46px,12vw);border-radius:7px;cursor:pointer;padding:0;border:2px solid;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.tileSwatchCss(ts2)); c.title = ts2.name; c.dataset.id = id; c.setAttribute("aria-label", ts2.name + " tiles"); c.onclick = () => { applyTiles(id, true); markS(); }; sRow.appendChild(c); });
          markS(); sec.appendChild(sRow);
          const best = stats.best[prefs.layout];
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:.6px;margin-top:10px", stats.games ? `Boards cleared: ${stats.wins} of ${stats.games}${best ? " · best " + E.LAYOUTS[prefs.layout].name + " " + fmtT(best) : ""}${stats.bestStreak > 1 ? " · best streak " + stats.bestStreak : ""}` : "Single player · no timer pressure unless you set a limit"));
          const ab = mk("button", CHIP + ";margin-top:6px;min-width:200px", "🏆  ACHIEVEMENTS  " + ach.count + " / " + ach.total);
          ab.onclick = () => ach.openPanel(); sec.appendChild(ab);
          row.parentNode.insertBefore(sec, row.nextSibling);
        }
        if (ov.lastChild) ov.lastChild.style.marginBottom = "auto";
      } catch (e) { /* additive: never block the menu */ }
    };
    const _origPause = shell.pause.bind(shell);
    shell.pause = function () {
      _origPause();
      try {
        if (shell.phase !== "paused" || !shell.ov) return;
        const btns = Array.prototype.slice.call(shell.ov.querySelectorAll("button")), setBtn = btns.find((b) => /SETTINGS/i.test(b.textContent));
        const ab = shell._smallBtn("ACHIEVEMENTS", () => ach.openPanel());
        if (setBtn && setBtn.parentNode) setBtn.parentNode.insertBefore(ab, setBtn.nextSibling); else shell.ov.appendChild(ab);
      } catch (e) {}
    };
    shell.start();
    if (shell.phase === "menu") shell.menu();
  } else { beginGame({}); }

  // ── test hooks ──────────────────────────────────────────────────────────────
  const world = (i) => { const v = new THREE.Vector3(); slotPos(i, v); v.y += TILE_H / 2; return v; };
  function screenPos(i) {   // client coordinates of the top face of tile i
    const v = world(i).project(kernel.camera), r = dom.getBoundingClientRect();
    return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height };
  }
  const board = () => ({ layout: layoutId, N: L.N, kind: Array.from(g.kind), live: Array.from(g.live), seed: g.seed, history: g.history.map((h) => h.slice()) });
  const state = () => ({
    phase, busy: dealing, dealing, tiles: E.remaining(g), free: E.freeTiles(g).length, freeMatch: E.legalPairs(g).length > 0, pairs: E.legalPairs(g).length, selected, moves: g.history.length,
    won: E.remaining(g) === 0, layout: layoutId, seed: g.seed, difficulty: diffKey, allow: { hints: allow.hints, shuffles: allow.shuffles, undos: allow.undos }, used: Object.assign({}, used), dead: deadNow, rescued, elapsed: clock.elapsed(), limit: clock.limit,
    testDriven, stats: JSON.parse(JSON.stringify(stats)), prefs: Object.assign({}, prefs), finished: finishedInfo && { win: finishedInfo.win, reason: finishedInfo.reason },
    cam: { r: CAM_R, polar: CAM_POLAR, w: viewMetrics().w, h: viewMetrics().h, portrait: viewMetrics().portrait },
  });
  const controller = {
    __test: {
      music: () => music.state(),
      start: (o) => { o = o || {}; if (shell && shell.hide) shell.hide(); testDriven = !o.real; beginGame({ layout: o.layout, seed: o.seed, difficulty: o.difficulty ? String(o.difficulty).toLowerCase() : "relaxed", limitMin: o.limitMin != null ? o.limitMin : 0, fromTest: !!testDriven }); return true; },
      state, board, screenPos,
      counts: () => ({ total: L.N, remaining: E.remaining(g), removed: L.N - E.remaining(g) }),
      freePairs: () => E.legalPairs(g).length,
      legalPairs: () => E.legalPairs(g),
      pickAt: (x, y) => pickTile(x, y),
      // hook-driven clicks are the TEST driving the game, so they never award real achievements (unless ach.allow(true) was set)
      click: (i) => { testDriven = true; onTile(i); return state(); },
      match: (a, b) => { testDriven = true; onTile(a); onTile(b); return state(); },
      // a REAL, rule-checked move by the best-ranked pair (drives the same code path as a player's match; real unlocks stay OFF)
      autoStep: () => { if (phase !== "playing" || dealing) return false; testDriven = true; const rk = E.rankPairs(g)[0]; if (!rk) return false; doMatch(rk.a, rk.b); return true; },
      // clear the board from the solver's winning line (or the stored deal solution) through doMatch; real unlocks stay OFF
      autoSolve: async () => { testDriven = true; let line = g.solution && E.remaining(g) === L.N ? g.solution : null; if (!line) { const r = E.solve(g, { maxNodes: 300000 }); line = r.line; } if (!line) return false; for (const [a, b] of line) { if (phase !== "playing") break; doMatch(a, b); } return phase === "ended" || E.remaining(g) === 0; },
      hint: () => doHint(), shuffle: () => doShuffle(), undo: () => doUndo(), newDeal: () => newDeal(true), sameDeal: () => sameDeal(true), menu: () => goMenu(),
      setDifficulty: (d) => { const k = DIFFS.find((x) => x.label.toLowerCase() === String(d || "").toLowerCase() || x.key === String(d || "").toLowerCase()); if (k) { diffKey = k.key; prefs.difficulty = k.label; const lv = levelOf(); allow = { hints: lv.hints, shuffles: lv.shuffles, undos: lv.undos }; refreshUI(); } return diffKey; },
      setLimit: (min) => { prefs.limit = +min; return prefs.limit; },
      engineMode: () => (engine.usingWorker ? "worker" : "other"),
      // same pure-sim proof the original build had: greedily solve the CURRENT deal (no rendering)
      autoResolve: () => { const c = E.clone(g); let moves = 0; for (let k = 0; k < 400; k++) { const rk = E.rankPairs(c)[0]; if (!rk) break; E.play(c, rk.a, rk.b); moves++; } const r = E.solve(g, { maxNodes: 200000 }); return { ended: r.result === "win", greedyRemaining: E.remaining(c), moves, result: r.result, viaSolution: false }; },
      setClockMs: (ms) => { /* fast-forward the played-time reading for the 6-minute achievement check */ const real = clock.elapsed; clock.elapsed = () => ms; setTimeout(() => { clock.elapsed = real; }, 5000); return ms; },
      ach: {
        list: () => ach.list(), has: (s) => ach.has(s),
        allow: (flag) => { achForce = !!flag; return achForce; },                 // tests must opt in before a hook-driven action can unlock
        unlock: (s) => (achForce ? ach.unlock(s) : false),
        reset: () => { try { localStorage.removeItem("ffg_ach_mahjong"); } catch (e) {} return true; },
        panel: () => ach.openPanel(),
      },
    },
  };
  window.__MAHJONG_TEST__ = controller.__test;
  return controller;
});
