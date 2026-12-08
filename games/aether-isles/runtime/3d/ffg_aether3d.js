/**
 * FFG runtime - 3d/ffg_aether3d.js  (ES module)
 * AETHER ISLES in 3D on the ffg_kernel_3d substrate - a Catan-style resource / trade / build game on floating sky isles.
 *   - rules + AI live in sim/aether_engine.js (tested; the AI runs in a Web Worker at three levels: gentle / balanced / fierce)
 *   - 2 to 5 players: any mix of you, friends on this device (hotseat) and computers. No online mode: hands and the Crown relic are hidden information and a peer-to-peer game would have to put every hand in every browser
 *   - painted-isle board with merged 3D props (about 20 draw calls), skyports, number tokens, three sky looks
 *   - dice that tumble, resource cards that fly, pieces that drop in with dust and sparkles, a Storm Spirit with weather
 *   - hint, undo of the current turn's uncommitted builds and trades, a result card with the full star breakdown
 *   - achievements for signed-in players (ffg_achievements.js), procedural SFX and music
 * Registers genre "aether3d".
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
import { randomHandles } from "../ffg_handles.js";
const _V = new URL(import.meta.url).search;
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./aether_themes.js" + _V);
const UIm = await import("./aether_ui.js" + _V);
const { createAetherSfx } = await import("./aether_sfx.js" + _V);
const Props = await import("./aether_props.js" + _V);
const Pieces = await import("./aether_pieces.js" + _V);
const FX = await import("./aether_fx.js" + _V);
const Dice = await import("./aether_dice.js" + _V);
const { createEngineClient } = await import("./aether_engine_client.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./aether_achievements.js" + _V);
const { installMenus, showPodium } = await import("./aether_menus.js" + _V);
const { SKY_THEMES, SKY_ORDER, DEFAULT_SKY } = Themes;
const { RES_META, RES_LIST, RELIC_META, CURRENT_META, createAetherUI, esc, svg, resButton, stepper, bagHtml } = UIm;
const { SCALE, TOPY } = Props;

// the rules engine is a classic script (also used by the worker) - load it once and read it off FFG.sim
const SIM_BASE = new URL("../sim/", import.meta.url).href;
await new Promise((res) => {
  if (window.FFG && window.FFG.sim && window.FFG.sim.AetherEngine) return res();
  const s = document.createElement("script"); s.src = SIM_BASE + "aether_engine.js" + _V; s.onload = res; s.onerror = res; document.head.appendChild(s);
});

const PREF_KEY = "ffg_aether_prefs", SAVE_KEY = "ffg_aether_save";
const SEAT_HEX = [0xffd45a, 0xff6b6b, 0x5fb4ff, 0x62e39b, 0xc78bff];
const SEAT_CSS = SEAT_HEX.map((h) => Themes.hexCss(h));
const LEVELS_UI = ["gentle", "balanced", "fierce"];
let CAM_POLAR = 0.8;   // set per layout in pickMode users: landscape screens look down steeper so the board is bigger
const HEX_NAME = { lumber: "Skywood Grove", brick: "Clay Quarry", wool: "Cloud Pasture", grain: "Sungrain Terrace", ore: "Crystal Mine", aether: "The Aether Rift" };
const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
const easeSmooth = (x) => x * x * (3 - 2 * x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function loadPrefs() {
  const d = { sky: DEFAULT_SKY, n: 3, humans: 1, level: "balanced", hints: true, confirm: false, fx: true, fast: false, bloom: true };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}

register3d("aether3d", async (kernel, content) => {
  const scene = kernel.scene;
  const E = window.FFG && window.FFG.sim && window.FFG.sim.AetherEngine;
  if (!E) throw new Error("aether engine failed to load");
  const music = createGameMusic("aether", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // this game's own music: menu + play moods
  music.setMode("menu"); try { music.armOnGesture(); } catch (e) {}
  const sfx = createAetherSfx();
  const prefs = loadPrefs();
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!SKY_THEMES[prefs.sky]) prefs.sky = DEFAULT_SKY;
  if (!LEVELS_UI.includes(prefs.level)) prefs.level = "balanced";
  if (![2, 3, 4, 5].includes(prefs.n)) prefs.n = 3;
  prefs.humans = Math.max(1, Math.min(prefs.n, prefs.humans | 0 || 1));
  const ach = createAchievements({ game: "aether-isles", defs: ACH_DEFS });
  const osReduceMotion = (() => { try { return window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { return false; } })();
  const rmNow = () => (prefs.reduceMotion == null ? osReduceMotion : !!prefs.reduceMotion);
  const engine = createEngineClient({ simBase: SIM_BASE, query: _V });
  const rendererEl = kernel.renderer.domElement;

  // ── game state ──────────────────────────────────────────────────────────────
  const G = { serial: 0, n: 3, humans: 1, level: "balanced", seed: 1, ctl: [], net: null, testDriven: false, allowAchTest: false, assisted: false };
  let shadowDirty = 3;
  let S = null, B = null, phase = "menu", shell = null, ui = null, paused = false;
  let busy = false, driving = false, again = false, thinkingSeat = -1, viewSeat = 0, curtainFor = -1, over = false;
  let buildMode = null, mode = null, hoverId = -1, hintMove = null, pending = null, tradeDlg = null, aiFails = 0, FAST = false;
  let undoStack = [], logLines = [], gainsThisRoll = {}, maxDeficit = 0, humanTurns = 0, trace = [];
  const session = { you: 0, cpu: 0 };
  const seatName = (i) => (S && S.seats[i] ? S.seats[i].name : "Player " + (i + 1));
  const fast = () => FAST || prefs.fast;
  const ctlOf = (s) => G.ctl[s] || "ai";
  const humansLocal = () => G.ctl.map((c, i) => (c === "human" ? i : -1)).filter((i) => i >= 0);
  const isYou = (s) => humansLocal().length === 1 && ctlOf(s) === "human" && seatName(s) === "You";
  const vb = (s, base, third) => (isYou(s) ? base : third);          // "You found" / "Mira founds"
  const be = (s) => (isYou(s) ? "are" : "is");
  const poss = (s) => (isYou(s) ? "Your" : seatName(s) + "'s");

  // ── sky + lighting + clouds ─────────────────────────────────────────────────
  const loader = new THREE.TextureLoader();
  const skyPlate = new Image(); skyPlate.crossOrigin = "anonymous"; skyPlate.src = "assets/art/board_bg.jpg";
  const skyTex = {}; let skyDome = null;
  const world = new THREE.Group(); scene.add(world);
  const hemi = new THREE.HemisphereLight(0x9fc4ff, 0x241a3a, 0.55), amb = new THREE.AmbientLight(0x51608a, 0.34), fill = new THREE.DirectionalLight(0xffcf9a, 0.7);
  fill.position.set(-14, 10, 8); const rim = new THREE.DirectionalLight(0x9fd8ff, 0.5); rim.position.set(12, 7, -18); scene.add(hemi, amb, fill, rim);   // rim: a cool back-light that outlines the pieces against the sky
  const sun = kernel.sun; if (sun) { sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.04; sun.shadow.radius = 3.5; const sc = sun.shadow.camera; sc.left = -22; sc.right = 22; sc.top = 22; sc.bottom = -22; sc.near = 1; sc.far = 110; sc.updateProjectionMatrix(); }
  const cloudsApi = FX.createClouds(scene, Themes.cloudTexture(), (() => { let a = 424242; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; })());
  const fx = FX.createFx(scene);
  const dice3d = Dice.createDice(scene, 1.3);
  let trayPos = { x: 0, z: 12 }, trayMesh = null, rollable = false, throwCtx = null, diceDrag = null, spiritDrag = null, dragCtx = null, ghostRoad = null;
  let theme = SKY_THEMES[prefs.sky];
  function skyFor(id) {
    if (!skyTex[id]) skyTex[id] = Themes.paintSky(id, skyPlate);
    return skyTex[id];
  }
  function applyTheme(id, persist) {
    if (!SKY_THEMES[id]) return; theme = SKY_THEMES[id]; prefs.sky = id; if (persist) savePrefs(); shadowDirty = 3;
    if (!skyDome) { skyDome = new THREE.Mesh(new THREE.SphereGeometry(180, 48, 24), new THREE.MeshBasicMaterial({ map: skyFor(id), side: THREE.BackSide, fog: false, depthWrite: false })); skyDome.renderOrder = -10; scene.add(skyDome); }
    else { skyDome.material.map = skyFor(id); skyDome.material.needsUpdate = true; }
    scene.background = new THREE.Color(theme.fog); scene.fog = new THREE.FogExp2(theme.fog, theme.fogD);
    if (sun) { sun.color.set(theme.sun); sun.intensity = theme.sunI; sun.position.set(...theme.sunPos); }
    fill.color.set(theme.fill); fill.intensity = theme.fillI; hemi.color.set(theme.hemiS); hemi.groundColor.set(theme.hemiG); hemi.intensity = theme.hemiI; amb.color.set(theme.amb); amb.intensity = theme.ambI;
    kernel.renderer.toneMappingExposure = theme.exposure; if (kernel.bloom) kernel.bloom.strength = theme.bloom;
    cloudsApi.tint(theme.cloud, theme.cloudOp);
    if (ui) { ui.setAccent(theme.accent); ui.selectTheme(id); }
    if (markers) { markers.vmat.color.set(theme.accent); markers.emat.color.set(theme.accent); }
  }
  // the sky plate loads async: repaint the textures once it arrives
  skyPlate.onload = () => { for (const k of Object.keys(skyTex)) { skyTex[k].dispose(); delete skyTex[k]; } if (skyDome) { skyDome.material.map = skyFor(prefs.sky); skyDome.material.needsUpdate = true; } };
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.22, radius: 0.55, threshold: 0.9, ssao: false });
  // soft glow (bloom) is the heaviest pass: keep it a player choice, and drop it by itself on a device that cannot hold ~16 fps with it
  const bloomComposer = kernel.composer || null; let slowAcc = 0, slowN = 0, lastNow = 0;
  function applyBloom() { const want = !!bloomComposer && prefs.bloom !== false && !G.slowGpu; if (want && kernel.composer !== bloomComposer) { try { bloomComposer.setSize(rendererEl.clientWidth || innerWidth, rendererEl.clientHeight || innerHeight); } catch (e) {} } kernel.composer = want ? bloomComposer : null; }
  kernel.renderer.shadowMap.autoUpdate = false;   // the board is static: redraw the shadow map only when something that casts a shadow changed

  // ── textures ────────────────────────────────────────────────────────────────
  const groundTex = {};
  for (const r of ["lumber", "ore", "grain", "wool", "brick", "aether"]) { const t = loader.load("assets/ground/" + r + ".jpg"); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = Math.min(8, kernel.renderer.capabilities.getMaxAnisotropy ? kernel.renderer.capabilities.getMaxAnisotropy() : 4); groundTex[r] = t; }

  // ── the world: board, decorative isles, pieces, markers, spirit ─────────────
  let boardObj = null, markers = null, halos = null, spirit = null, riftFx = null, pieces = [], pieceMats = Pieces.pieceMaterials(), ghost = null, decos = [];
  const pieceAnim = {};        // "v12" / "e30" -> {t0, ms, kind}
  const hexWorld = (i) => ({ x: B.hexes[i].cx * SCALE, z: B.hexes[i].cz * SCALE });
  const vertWorld = (v) => ({ x: B.verts[v].x * SCALE, z: B.verts[v].z * SCALE });
  const dispose = (obj) => { obj.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); };
  function buildDecos() {
    const rr = Props.rngOf(0x9e3779b1), kinds = ["lumber", "ore", "grain", "wool", "brick", "aether"];
    for (let i = 0; i < 11; i++) {
      const ang = (i / 11) * Math.PI * 2 + 0.3, rad = 28 + rr() * 30, by = -6 - rr() * 14, k = kinds[i % 6], g = Props.buildDecoIsle(k === "aether" ? "aether" : k, Props.rngOf(77 + i * 13), groundTex[k]);
      g.scale.setScalar(0.5 + rr() * 0.55); g.position.set(Math.cos(ang) * rad, by, Math.sin(ang) * rad - 8); g.userData = { bob: rr() * 6.28, y0: by, spin: (rr() - 0.5) * 0.05 }; scene.add(g); decos.push(g);
    }
  }
  function clearWorld() {
    for (const c of [...world.children]) { world.remove(c); dispose(c); }
    boardObj = markers = halos = spirit = riftFx = null; pieces = []; ghost = null; ghostRoad = null; trayMesh = null;
  }
  function buildWorld(seed) {
    clearWorld(); B = E.boardFor(seed);
    boardObj = Props.buildBoard(B, seed, groundTex, RES_META, {}); world.add(boardObj.group);
    markers = Pieces.makeMarkers(B, new THREE.Color(theme.accent).getHex()); world.add(markers.group);
    halos = FX.createHalos(boardObj.hexPos); world.add(halos.group);
    riftFx = Props.buildRiftFx(Props.rngOf(seed ^ 0x77)); riftFx.position.set(boardObj.hexPos[B.rift].x, 0, boardObj.hexPos[B.rift].z); world.add(riftFx);
    spirit = FX.createSpirit(fx); world.add(spirit.group); spirit.place(boardObj.hexPos[B.rift].x, boardObj.hexPos[B.rift].z, true); spirit.setCalm(true);
    ghost = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, flatShading: true })); ghost.visible = false; world.add(ghost);
    ghostRoad = new THREE.Mesh(new THREE.BufferGeometry(), ghost.material); ghostRoad.visible = false; world.add(ghostRoad);
    { let zMax = -1e9; for (const v of B.verts) zMax = Math.max(zMax, v.z * SCALE); trayPos = { x: 0, z: zMax + 3.9 };
      const tg = new THREE.Group(), wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2c, roughness: 0.8 }), felt = new THREE.MeshStandardMaterial({ color: 0x2d6a52, roughness: 1 }), gold = new THREE.MeshStandardMaterial({ color: 0xe0b552, roughness: 0.4, metalness: 0.5 });
      const slab = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.42, 3.0), wood); slab.position.y = TOPY - 0.17; slab.castShadow = true; slab.receiveShadow = true; tg.add(slab);
      const fl = new THREE.Mesh(new THREE.BoxGeometry(5.7, 0.06, 2.4), felt); fl.position.y = TOPY + 0.05; fl.receiveShadow = true; tg.add(fl);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) { const st = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), gold); st.position.set(sx * 3.05, TOPY + 0.07, sz * 1.38); tg.add(st); }
      tg.position.set(trayPos.x, 0, trayPos.z); world.add(tg); trayMesh = tg;
      dice3d.setRest(trayPos.x, TOPY + 0.08 + dice3d.size / 2, trayPos.z, dice3d.values); }
    world.userData.seed = seed; shadowDirty = 3;
  }
  function buildPieces(n) {
    for (const p of pieces) { world.remove(p.settle.group); world.remove(p.city.group); world.remove(p.road.group); }
    pieces = [];
    for (let s = 0; s < n; s++) {
      const col = SEAT_HEX[s], p = { settle: new Pieces.InstSet(Pieces.settlementGeo(col), 6, pieceMats), city: new Pieces.InstSet(Pieces.cityGeo(col), 5, pieceMats), road: new Pieces.InstSet(Pieces.bridgeGeo(col), 17, pieceMats) };
      world.add(p.settle.group, p.city.group, p.road.group); pieces.push(p);
    }
  }
  const dropItem = (key, base) => { const a = pieceAnim[key]; if (!a) return base; const p = Math.min(1, (performance.now() - a.t0) / a.ms); if (p >= 1) { delete pieceAnim[key]; return base; } const e = easeOutBack(p); return Object.assign({}, base, { y: base.y + (1 - Math.min(1, p * 1.6)) * 6, sy: 0.4 + 0.6 * e, sx: 0.8 + 0.2 * e, sz: 0.8 + 0.2 * e, ry: base.ry + (1 - p) * 2.4 }); };
  function syncPieces() {
    if (!S || !B) return; shadowDirty = 3;
    for (let s = 0; s < pieces.length; s++) {
      const st = [], ct = [], rd = [];
      for (const v in S.bld) { const b = S.bld[v]; if (b.seat !== s) continue; const w = vertWorld(+v), ry = ((+v * 2654435761) % 628) / 100, it = dropItem("v" + v, { x: w.x, y: TOPY + 0.04, z: w.z, ry }); (b.kind === "c" ? ct : st).push(it); }
      for (const e in S.roads) { if (S.roads[e] !== s) continue; const E_ = B.edges[e], a = vertWorld(E_.a), b = vertWorld(E_.b), len = Math.hypot(b.x - a.x, b.z - a.z); rd.push(dropItem("e" + e, { x: (a.x + b.x) / 2, y: TOPY + 0.07, z: (a.z + b.z) / 2, ry: -Math.atan2(b.z - a.z, b.x - a.x), sx: len * 0.8 })); }
      const big = (arr, k, kz) => arr.map((it) => Object.assign({}, it, { sx: (it.sx == null ? 1 : it.sx) * k, sy: (it.sy == null ? 1 : it.sy) * k, sz: (it.sz == null ? 1 : it.sz) * (kz || k) }));
      pieces[s].settle.set(big(st, 1.38)); pieces[s].city.set(big(ct, 1.32)); pieces[s].road.set(rd.map((it) => Object.assign({}, it, { sy: (it.sy == null ? 1 : it.sy) * 1.7, sz: (it.sz == null ? 1 : it.sz) * 1.7 })));
    }
  }
  function setPieceAnim(key, ms) { if (fast() || rmNow()) return; pieceAnim[key] = { t0: performance.now(), ms: ms || 650 }; }

  // ── camera ──────────────────────────────────────────────────────────────────
  kernel.setCameraFit({ enabled: false });
  kernel.camera.fov = 38; kernel.camera.near = 0.5; kernel.camera.far = 700; kernel.camera.updateProjectionMatrix();
  const camAt = (polar, r, az) => new THREE.Vector3(Math.sin(polar) * Math.sin(az || 0) * r, Math.cos(polar) * r, Math.sin(polar) * Math.cos(az || 0) * r);
  const orbit = kernel.enableOrbit({ target: { x: 0, y: 0, z: 0 }, minDistance: 16, maxDistance: 140, minPolarAngle: 0.08, maxPolarAngle: Math.PI * 0.44, rotateButton: "right", autoRotate: false });
  let CAM_R = 46, userCam = false, polarGoal = null, topView = false, viewMargins = { l: 0, r: 0, t: 0, b: 0 }, _vo = "", layoutMode = "wide";
  function pickMode() {
    const w = rendererEl.clientWidth || innerWidth, h = rendererEl.clientHeight || innerHeight;
    return { w, h, portrait: w / h < 0.95 || w < 560, wide: w >= 1200, short: h < 520 };
  }
  function margins(m) {
    if (phase === "menu" || !ui) return { l: 0, r: 0, t: 0, b: 0 };
    let bb = 0; try { bb = ui.rootRect.height - ui.bottomTop + 8; } catch (e) {}
    if (m.portrait) { let t = 130; try { t = ui.sideRect.bottom - ui.rootRect.top + 4; } catch (e) {} return { l: 0, r: 0, t: t + 6, b: Math.max(186, bb) }; }
    if (m.short) return { l: 206, r: 58, t: 44, b: Math.max(80, bb + 2) };
    if (m.wide) return { l: 296, r: 72, t: 66, b: Math.max(214, bb) };
    return { l: 252, r: 70, t: 66, b: Math.max(214, bb) };
  }
  function boardPoints() {
    const pts = [];
    for (const v of B.verts) { pts.push(new THREE.Vector3(v.x * SCALE, TOPY, v.z * SCALE), new THREE.Vector3(v.x * SCALE, TOPY + 1.5, v.z * SCALE)); }
    if (boardObj) for (const p of boardObj.portInfo) { pts.push(new THREE.Vector3(p.x, TOPY + 3.2, p.z), new THREE.Vector3(p.x, TOPY, p.z)); }
    if (trayMesh && phase !== "menu") for (const sx of [-1, 1]) pts.push(new THREE.Vector3(trayPos.x + sx * 3.2, TOPY, trayPos.z - 1.5), new THREE.Vector3(trayPos.x + sx * 1.6, TOPY + 1.2, trayPos.z));
    return pts;
  }
  function fitRadius() {
    if (!B) return 46;
    const m = pickMode(), mg = viewMargins = margins(m), cam = kernel.camera.clone(); CAM_POLAR = m.portrait ? 0.78 : 0.62; cam.clearViewOffset(); cam.aspect = m.w / Math.max(1, m.h); cam.updateProjectionMatrix();
    const bx = Math.max(0.3, (m.w - mg.l - mg.r) / m.w), by = Math.max(0.3, (m.h - mg.t - mg.b) / m.h), pts = boardPoints(), v = new THREE.Vector3();
    const fits = (r) => { cam.position.copy(camAt(topView ? 0.1 : CAM_POLAR, r)); cam.lookAt(0, 0, 0); cam.updateMatrixWorld(); for (const p of pts) { v.copy(p).project(cam); if (Math.abs(v.x) > bx * 0.985 || Math.abs(v.y) > by * 0.985) return false; } return true; };
    let lo = 16, hi = 190; for (let i = 0; i < 22; i++) { const mid = (lo + hi) / 2; if (fits(mid)) hi = mid; else lo = mid; }
    return hi;
  }
  function applyViewOffset() {
    const m = pickMode(), mg = viewMargins, key = m.w + "x" + m.h + ":" + mg.l + "," + mg.r + "," + mg.t + "," + mg.b;
    if (key === _vo) return; _vo = key;
    const dx = (mg.l - mg.r) / 2, dy = (mg.t - mg.b) / 2;
    if (dx || dy) kernel.camera.setViewOffset(m.w, m.h, -dx, -dy, m.w, m.h); else kernel.camera.clearViewOffset();
    kernel.camera.updateProjectionMatrix();
  }
  function resetCamera() {
    userCam = false; topView = false; polarGoal = null; if (ui) ui.setActive("top", false);
    CAM_R = fitRadius(); _vo = ""; applyViewOffset();
    orbit.target.set(0, 0, 0); orbit.minDistance = Math.max(14, CAM_R * 0.45); orbit.maxDistance = CAM_R * 1.9;
    kernel.camera.position.copy(camAt(CAM_POLAR, CAM_R, 0)); orbit.update();
  }
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.12 : CAM_POLAR; userCam = true; if (ui) ui.setActive("top", topView); }
  orbit.addEventListener("start", () => { userCam = true; polarGoal = null; });
  const _off = new THREE.Vector3(), _sph = new THREE.Spherical(), _v3 = new THREE.Vector3(), _ray = new THREE.Raycaster(), _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -TOPY);

  // ── animation clock (time-based so a throttled tab still finishes) ──────────
  const anims = [];
  function animate(ms, fn) {
    if (fast() || rmNow()) { fn(1); return Promise.resolve(); }
    return new Promise((res) => { const a = { t0: performance.now(), ms, fn, done: false }; anims.push(a); setTimeout(() => { if (!a.done) { a.done = true; fn(1); } res(); }, ms + 40); });
  }
  const wait = (ms) => (fast() ? Promise.resolve() : sleep(ms));
  let curVis = { type: "calm" };
  kernel.onUpdate((dt, time) => {
    { const now = performance.now(); if (lastNow && phase === "playing" && !paused && bloomComposer && !G.slowGpu && prefs.bloom !== false) { slowAcc += Math.min(2000, now - lastNow); slowN++; if (slowAcc > 6000 && slowN >= 4) { if (slowAcc / slowN > 62) { G.slowGpu = true; applyBloom(); } slowAcc = 0; slowN = 0; } } lastNow = now; }
    if (shadowDirty > 0) { kernel.renderer.shadowMap.needsUpdate = true; shadowDirty--; }
    applyViewOffset();
    if (polarGoal != null) { _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off); const d = polarGoal - _sph.phi; if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7)); _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off); }
    const now = performance.now();
    for (let i = anims.length - 1; i >= 0; i--) { const a = anims[i]; if (a.done) { anims.splice(i, 1); continue; } const p = Math.min(1, (now - a.t0) / a.ms); a.fn(p); if (p >= 1) { a.done = true; anims.splice(i, 1); } }
    world.position.y = Math.sin(time * 0.55) * 0.1; dice3d.group.position.y = world.position.y;
    if (!dice3d.busy && !dice3d.held) dice3d.dice.forEach((m, i) => { const h = dice3d.home[i]; m.position.x = h.x; m.position.z = h.z; m.position.y = rollable ? h.y + 0.1 + Math.abs(Math.sin(time * 3 + i * 1.3)) * 0.2 : h.y; });
    for (const d of decos) { d.position.y = d.userData.y0 + Math.sin(time * 0.4 + d.userData.bob) * 0.45; d.rotation.y += d.userData.spin * dt; }
    cloudsApi.update(dt); fx.on = prefs.fx; fx.ambient(dt, time, new THREE.Color(theme.dust).multiplyScalar(0.7)); fx.update(dt);
    if (riftFx) { riftFx.userData.crystal.rotation.y += dt * 0.5; riftFx.userData.ring.rotation.z += dt * 0.35; riftFx.userData.ring.position.y = TOPY + 0.3 + Math.sin(time * 1.3) * 0.06; }
    if (spirit) spirit.update(dt, time, S && S.spirit !== B.rift);
    if (markers) { const pulse = 0.55 + 0.35 * Math.sin(time * 4.2); markers.vmat.opacity = pulse; markers.emat.opacity = 0.35 + 0.4 * Math.sin(time * 4.2); markers.verts.forEach((m) => { if (m.visible) { m.children[0].scale.setScalar(1 + 0.15 * Math.sin(time * 4.2 + m.userData.vid)); } }); }
    if (halos && S) {
      halos.items.forEach((h, i) => {
        const surge = curVis.type === "surge" && curVis.isles && curVis.isles.indexOf(i) >= 0, tail = curVis.type === "tailwind" && B.hexes[i].res === curVis.res;
        h.surge.visible = surge; if (surge) h.surge.material.opacity = 0.35 + 0.3 * Math.sin(time * 3);
        h.tail.visible = tail; if (tail) h.tail.material.opacity = 0.16 + 0.1 * Math.sin(time * 2);
      });
    }
    if (Object.keys(pieceAnim).length) syncPieces();
  });

  // ── input: picking on the board ────────────────────────────────────────────
  // mode = {kind:"setupSettle"|"setupRoad"|"settle"|"city"|"road"|"free"|"spirit", ids:[...], type:"vert"|"edge"|"hex"}
  const px2ndc = (cx, cy) => { const r = rendererEl.getBoundingClientRect(); return { x: ((cx - r.left) / r.width) * 2 - 1, y: -((cy - r.top) / r.height) * 2 + 1, r }; };
  function groundPoint(cx, cy) { const n = px2ndc(cx, cy); _ray.setFromCamera({ x: n.x, y: n.y }, kernel.camera); const hit = new THREE.Vector3(); return _ray.ray.intersectPlane(_plane, hit) ? hit : null; }
  function screenOf(x, y, z) { _v3.set(x, y, z).applyMatrix4(world.matrixWorld).project(kernel.camera); const r = rendererEl.getBoundingClientRect(); return { x: r.left + (_v3.x * 0.5 + 0.5) * r.width, y: r.top + (-_v3.y * 0.5 + 0.5) * r.height, z: _v3.z }; }
  const screenOfVert = (v) => { const w = vertWorld(v); return screenOf(w.x, TOPY + 0.4, w.z); };
  const screenOfEdge = (e) => { const E_ = B.edges[e], a = vertWorld(E_.a), b = vertWorld(E_.b); return screenOf((a.x + b.x) / 2, TOPY + 0.3, (a.z + b.z) / 2); };
  const screenOfHex = (i) => { const w = hexWorld(i); return screenOf(w.x, TOPY + 0.6, w.z); };
  function hexAtPoint(cx, cy) { const p = groundPoint(cx, cy); if (!p) return -1; _v3.copy(p); world.worldToLocal(_v3); let best = -1, bd = 1e9; for (let i = 0; i < B.hexes.length; i++) { const h = hexWorld(i), d = Math.hypot(_v3.x - h.x, _v3.z - h.z); if (d < bd) { bd = d; best = i; } } return bd < SCALE * 0.96 ? best : -1; }
  function pickAt(cx, cy, touch) {
    if (!mode || !B) return null; const R = touch ? 54 : 38;
    if (mode.type === "hex") { const h = hexAtPoint(cx, cy); return h >= 0 && mode.ids.indexOf(h) >= 0 ? { type: "hex", id: h } : null; }
    let best = null, bd = R;
    for (const id of mode.ids) { const s = mode.type === "vert" ? screenOfVert(id) : screenOfEdge(id), d = Math.hypot(s.x - cx, s.y - cy); if (d < bd) { bd = d; best = { type: mode.type, id }; } }
    return best;
  }
  function vertInfo(v) {
    const parts = B.verts[v].hexes.map((hi) => B.hexes[hi]).filter((h) => h.res), pips = parts.reduce((a, h) => a + E.pips(h.token), 0), port = B.vport[v];
    return { parts, pips, port: port >= 0 ? B.ports[port] : null };
  }
  function vertTipHtml(v, verb) {
    const i = vertInfo(v);
    return `<h5>${verb}</h5>` + i.parts.map((h) => `<div><b style="color:${RES_META[h.res].color}">${esc(RES_META[h.res].name)}</b> on a ${h.token} <span class="dim">(${E.pips(h.token)}/36 pips)</span></div>`).join("") + `<div class="dim" style="margin-top:3px">${i.pips} pips in all${i.port ? " - skyport " + (i.port.type === "any" ? "3:1 any good" : "2:1 " + RES_META[i.port.type].name) : ""}</div>`;
  }
  function hexTipHtml(i) {
    const h = B.hexes[i], res = h.res || "aether", name = HEX_NAME[res];
    if (!h.res) return `<h5>${name}</h5><div class="dim">Nothing grows here. The Storm Spirit sleeps here when calm.</div>`;
    const here = S && S.spirit === i, cur = S && S.current;
    let extra = ""; if (cur && cur.type === "surge" && cur.isles && cur.isles.indexOf(i) >= 0) extra = `<div style="color:#7fe0f5">Aether Surge: pays double</div>`; if (cur && cur.type === "tailwind" && cur.res === h.res) extra = `<div style="color:#ffd36a">Tailwind: +1 card per outpost</div>`;
    return `<h5 style="color:${RES_META[res].color}">${name}</h5><div>Produces <b>${esc(RES_META[res].name)}</b> on a <b>${h.token}</b></div><div class="dim">${E.pips(h.token)} in 36 rolls ${here ? "" : ""}</div>${here ? `<div style="color:#ff9a88">The Storm Spirit is here: no production</div>` : ""}${extra}`;
  }
  function setHover(pick, cx, cy) {
    const id = pick ? pick.id : -1; hoverId = id;
    markers.verts.forEach((m) => { m.children[0].material = markers.vmat; m.scale.setScalar(1); }); markers.edges.forEach((m) => m.scale.set(1, 1, 1));
    if (pick && pick.type === "vert") markers.verts[id].scale.setScalar(1.35); if (pick && pick.type === "edge") markers.edges[id].scale.set(1.12, 1.6, 1.5);
    if (halos) halos.items.forEach((h, i) => { h.pick.visible = !!(pick && pick.type === "hex" && pick.id === i) || (mode && mode.type === "hex" && mode.ids.indexOf(i) >= 0 && (Math.floor(performance.now() / 600) % 2 === 0)); if (h.pick.visible) h.pick.material.opacity = pick && pick.type === "hex" && pick.id === i ? 0.7 : 0.25; });
    if (pick && pick.type === "vert") ui.tip(vertTipHtml(id, mode.kind === "city" ? "Upgrade to a citadel" : "Outpost site"), cx, cy);
    else if (pick && pick.type === "hex") ui.tip(hexTipHtml(id) + `<div class="dim" style="margin-top:3px">Click to send the Storm Spirit here</div>`, cx, cy);
    else if (pick && pick.type === "edge") ui.tip(`<h5>Sky bridge</h5><div class="dim">Click to lay a bridge here</div>`, cx, cy);
    else ui.hideTip();
  }
  let tapDown = null;
  const planeAt = (cx, cy, y) => { const n = px2ndc(cx, cy); _ray.setFromCamera({ x: n.x, y: n.y }, kernel.camera); const hit = new THREE.Vector3(); return _ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -y), hit) ? hit : null; };
  const rayHitsDice = (cx, cy) => { const n = px2ndc(cx, cy); _ray.setFromCamera({ x: n.x, y: n.y }, kernel.camera); return !!dice3d.hit(_ray); };
  function spiritScreen() { const g = spirit.group.position; return screenOf(g.x, g.y, g.z); }
  rendererEl.addEventListener("pointerdown", (e) => {
    tapDown = { x: e.clientX, y: e.clientY, t: performance.now(), btn: e.button, type: e.pointerType };
    if (e.button !== 0 || phase !== "playing" || !B || busy || paused || (ui && (ui.hasModal() || ui.dragging))) return;
    if (rollable && dice3d.group.visible && rayHitsDice(e.clientX, e.clientY)) { diceDrag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, pos: null, hist: [] }; orbit.enabled = false; try { rendererEl.setPointerCapture(e.pointerId); } catch (x) {} tapDown = null; e.preventDefault(); return; }
    if (mode && mode.kind === "spirit" && spirit) { const sp = spiritScreen(), r = e.pointerType === "mouse" ? 62 : 84; if (Math.hypot(sp.x - e.clientX, sp.y - e.clientY) < r) { spiritDrag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false, hex: -1, from: spirit.group.position.clone() }; spirit.held = true; orbit.enabled = false; try { rendererEl.setPointerCapture(e.pointerId); } catch (x) {} tapDown = null; e.preventDefault(); } }
  });
  rendererEl.addEventListener("pointermove", (e) => {
    if (diceDrag && e.pointerId === diceDrag.id) {
      if (Math.hypot(e.clientX - diceDrag.x0, e.clientY - diceDrag.y0) > 8) diceDrag.moved = true;
      if (diceDrag.moved) { const p = planeAt(e.clientX, e.clientY, dice3d.restY + 1.9); if (p) { dice3d.carry(p); diceDrag.pos = p.clone(); diceDrag.hist.push({ p: p.clone(), t: performance.now() }); if (diceDrag.hist.length > 6) diceDrag.hist.shift(); rendererEl.style.cursor = "grabbing"; } }
      return;
    }
    if (spiritDrag && e.pointerId === spiritDrag.id) {
      if (Math.hypot(e.clientX - spiritDrag.x0, e.clientY - spiritDrag.y0) > 8) spiritDrag.moved = true;
      if (spiritDrag.moved) { const gp = planeAt(e.clientX, e.clientY, TOPY + 3.4); if (gp) { _v3.copy(gp); world.worldToLocal(_v3); spirit.group.position.set(_v3.x, TOPY + 3.6, _v3.z); }
        const h = hexAtPoint(e.clientX, e.clientY), okHex = h >= 0 && mode && mode.ids.indexOf(h) >= 0 ? h : -1; spiritDrag.hex = okHex; setHover(okHex >= 0 ? { type: "hex", id: okHex } : null, e.clientX, e.clientY); rendererEl.style.cursor = "grabbing"; if (okHex < 0 && h === S.spirit) ui.tip("<h5>Storm Spirit</h5><div class='dim'>Carry it to a different isle</div>", e.clientX, e.clientY); }
      return;
    }
  }, true);
  function endPointer(e) {
    if ((diceDrag && e.pointerId === diceDrag.id) || (spiritDrag && e.pointerId === spiritDrag.id)) orbit.enabled = true;
    if (diceDrag && e.pointerId === diceDrag.id) {
      const d = diceDrag; diceDrag = null; dice3d.drop(); try { rendererEl.releasePointerCapture(e.pointerId); } catch (x) {} rendererEl.style.cursor = "";
      if (!d.moved) { humanRoll({}); return; }
      const from = d.pos ? d.pos.clone() : new THREE.Vector3(trayPos.x, dice3d.restY + 1.5, trayPos.z), h = d.hist, vel = h.length > 1 ? { x: (h[h.length - 1].p.x - h[0].p.x), z: (h[h.length - 1].p.z - h[0].p.z) } : { x: 0, z: 0 };
      const cz = -2 + Math.max(-1.5, Math.min(2.5, -vel.z * 0.35)), to = { x: Math.max(-2.6, Math.min(2.6, from.x * 0.5 + vel.x * 0.3)), z: cz };
      humanRoll({ from, to });
    } else if (spiritDrag && e.pointerId === spiritDrag.id) {
      const d = spiritDrag; spiritDrag = null; spirit.held = false; try { rendererEl.releasePointerCapture(e.pointerId); } catch (x) {} rendererEl.style.cursor = ""; setHover(null); ui.hideTip();
      if (!d.moved) { return; }
      if (d.hex >= 0) { sfx.select(); commitPick({ type: "hex", id: d.hex }); } else { spirit.group.position.copy(d.from); spirit.flyTo(d.from.x, d.from.z, 420); ui.toast("Carry the Storm Spirit onto a different isle and let go.", 2200); sfx.error(); }
    }
  }
  rendererEl.addEventListener("pointerup", endPointer, true); rendererEl.addEventListener("pointercancel", endPointer, true);
  rendererEl.addEventListener("pointerup", (e) => {
    const d = tapDown; tapDown = null; if (!d || d.btn !== 0 || e.button !== 0) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 7 || performance.now() - d.t > 600) return;
    onBoardTap(e.clientX, e.clientY, e.pointerType === "touch" || e.pointerType === "pen");
  });
  rendererEl.addEventListener("pointermove", (e) => {
    if (e.pointerType === "touch" || !B || phase !== "playing" || (ui && ui.hasModal()) || diceDrag || spiritDrag) return;
    if (rollable && dice3d.group.visible && !busy && rayHitsDice(e.clientX, e.clientY)) { rendererEl.style.cursor = "grab"; ui.tip("<h5>Your dice</h5><div class='dim'>Pick them up and throw them onto the board, or click once. Space also rolls.</div>", e.clientX, e.clientY); return; }
    if (mode && mode.kind === "spirit" && spirit && Math.hypot(spiritScreen().x - e.clientX, spiritScreen().y - e.clientY) < 62) { rendererEl.style.cursor = "grab"; ui.tip("<h5>Storm Spirit</h5><div class='dim'>Pick it up and carry it to an isle, or click an isle.</div>", e.clientX, e.clientY); return; }
    if (mode) { setHover(pickAt(e.clientX, e.clientY, false), e.clientX, e.clientY); rendererEl.style.cursor = hoverId >= 0 ? "pointer" : "default"; }
    else { const h = hexAtPoint(e.clientX, e.clientY); if (h >= 0) ui.tip(hexTipHtml(h), e.clientX, e.clientY); else ui.hideTip(); rendererEl.style.cursor = "default"; }
  });
  rendererEl.addEventListener("pointerleave", () => { if (ui) ui.hideTip(); });
  function onBoardTap(cx, cy, touch) {
    if (phase !== "playing" || !B || busy || paused) return;
    if (ui.bubbleOpen()) { cancelBubble(); }
    if (!mode) { const h = hexAtPoint(cx, cy); if (h >= 0 && touch) ui.tip(hexTipHtml(h), cx, cy); if (touch) setTimeout(() => ui.hideTip(), 2600); return; }
    const pick = pickAt(cx, cy, touch);
    if (!pick) { ui.hideTip(); return; }
    if (touch || prefs.confirm) showBubble(pick, cx, cy); else commitPick(pick);
  }
  let bubblePick = null;
  function ghostAt(pick, on, piece) {
    if (!ghost) return; ghost.visible = false; if (ghostRoad) ghostRoad.visible = false; if (!on || !pick) return;
    const kind = piece || (mode ? (mode.kind === "city" ? "city" : mode.kind === "road" || mode.kind === "free" || mode.kind === "setupRoad" ? "road" : "settlement") : "settlement");
    if (pick.type === "vert") { const w = vertWorld(pick.id), geo = (kind === "city" ? Pieces.cityGeo : Pieces.settlementGeo)(SEAT_HEX[viewSeat]); ghost.geometry.dispose(); ghost.geometry = geo.solid; ghost.scale.setScalar(kind === "city" ? 1.32 : 1.38); ghost.position.set(w.x, TOPY + 0.04, w.z); ghost.visible = true; }
    else if (pick.type === "edge" && ghostRoad) { const E_ = B.edges[pick.id], a = vertWorld(E_.a), b = vertWorld(E_.b), len = Math.hypot(b.x - a.x, b.z - a.z), geo = Pieces.bridgeGeo(SEAT_HEX[viewSeat]); ghostRoad.geometry.dispose(); ghostRoad.geometry = geo.solid; ghostRoad.position.set((a.x + b.x) / 2, TOPY + 0.07, (a.z + b.z) / 2); ghostRoad.rotation.set(0, -Math.atan2(b.z - a.z, b.x - a.x), 0); ghostRoad.scale.set(len * 0.8, 1.7, 1.7); ghostRoad.visible = true; }
  }
  function showBubble(pick, cx, cy) {
    bubblePick = pick; ghostAt(pick, true);
    const html = pick.type === "vert" ? vertTipHtml(pick.id, mode.kind === "city" ? "Upgrade to a citadel?" : (mode.kind === "setupSettle" ? "Found an outpost here?" : "Build an outpost here?")) : pick.type === "edge" ? "<h5>Lay a bridge here?</h5>" : `<h5>${esc(HEX_NAME[B.hexes[pick.id].res || "aether"])}</h5><div class="dim">Send the Storm Spirit here?</div>`;
    const s = pick.type === "vert" ? screenOfVert(pick.id) : pick.type === "edge" ? screenOfEdge(pick.id) : screenOfHex(pick.id);
    ui.hideTip(); ui.bubble(s.x, s.y, html, () => { const p = bubblePick; bubblePick = null; ghostAt(null, false); if (p) commitPick(p); }, () => { bubblePick = null; ghostAt(null, false); });
  }
  function cancelBubble() { bubblePick = null; ghostAt(null, false); ui.hideBubble(); }
  function commitPick(pick) {
    if (!mode || busy) return; const seat = viewSeat; ui.hideTip(); ghostAt(null, false);
    const k = mode.kind;
    if (k === "setupSettle") humanMove({ t: "setupSettle", seat, v: pick.id });
    else if (k === "setupRoad") humanMove({ t: "setupRoad", seat, e: pick.id });
    else if (k === "settle") humanMove({ t: "buildSettlement", seat, v: pick.id });
    else if (k === "city") humanMove({ t: "buildCity", seat, v: pick.id });
    else if (k === "road") humanMove({ t: "buildRoad", seat, e: pick.id });
    else if (k === "free") humanMove({ t: "freeRoad", seat, e: pick.id });
    else if (k === "spirit") humanMove({ t: "moveSpirit", seat, hex: pick.id });
  }
  // keyboard access to the board: [ and ] cycle through the lit spots, Enter places
  function cycleCandidate(dir) {
    if (!mode || !mode.ids.length) return; const ids = mode.ids, cur = ids.indexOf(hoverId), nx = ids[(cur + dir + ids.length * 2) % ids.length]; const pick = { type: mode.type, id: nx };
    const s = mode.type === "vert" ? screenOfVert(nx) : mode.type === "edge" ? screenOfEdge(nx) : screenOfHex(nx); setHover(pick, s.x, s.y); ui.toast("Press Enter to place here", 1400);
  }

  // ═══════════════════════════ GAME FLOW ═══════════════════════════
  const nm = (s) => `<b style="color:${SEAT_CSS[s]}">${esc(seatName(s))}</b>`;
  function logLine(html) { logLines.push({ html }); if (logLines.length > 120) logLines.shift(); if (ui) ui.setLog(logLines); }
  const bankPt = () => ui.bankRect();
  const ptOf = (s) => ({ left: s.x, top: s.y, width: 0, height: 0 });
  const handVisible = () => ctlOf(viewSeat) === "human" && (humansLocal().length <= 1 || curtainFor === viewSeat);
  const seatRect = (seat, res) => (seat === viewSeat && handVisible() ? ui.slotRect(res) : ui.playerRect(seat));
  const isHumanOnly = () => humansLocal().length === 1 && !G.net;   // the one-human-vs-computers game: the only kind achievements count for

  // ── achievements (only the human's play, only a one-human offline game) ─────
  function awardOK() { return isHumanOnly() && (!G.testDriven || G.allowAchTest); }
  function award(slug) { if (!awardOK()) return false; return ach.unlock(slug); }
  function trackEvents(mv, evs) {
    if (!isHumanOnly()) return; const me = humansLocal()[0];
    for (const e of evs) {
      if (e.k === "build" && e.seat === me && e.what === "city") award("first_city");
      if (e.k === "trade" && (e.from === me || e.to === me)) award("first_trade");
      if (e.k === "bankTrade" && e.seat === me && !e.swap && E.tradeRate(Object.assign({}, S, { current: { type: "calm" } }), me, e.give) < 4) award("port_trade");
      if (e.k === "relic" && e.seat === me && e.how === "buy") award("first_relic");
      if (e.k === "appease" && e.seat === me) award("spirit_whisperer");
      if (e.k === "award" && e.seat === me && e.what === "road") award("skyroad");
      if (e.k === "award" && e.seat === me && e.what === "warden") award("warden");
    }
    if (mv.t === "roll" && S.current.type === "surge" && (gainsThisRoll[me] || 0) >= 4) award("surge_rider");
    let lead = 0; for (let s = 0; s < S.n; s++) if (s !== me) lead = Math.max(lead, E.publicStars(S, s)); maxDeficit = Math.max(maxDeficit, lead - E.totalStars(S, me));
    if (mv.t === "endTurn" && mv.seat === me) humanTurns++;
  }

  // ── status text, markers, hand, bar: everything the player reads ───────────
  const humanActs = () => !!S && !over && phase === "playing" && ctlOf(S.cur) === "human" && viewSeat === S.cur && !E.pending(S).some((p) => p.kind !== "act");
  const canGo = () => humanActs() && !busy && !paused;
  function statusFor() {
    if (!S) return { tone: "think", text: "", sub: "" };
    if (S.phase === "over") return { tone: "over", text: S.winner >= 0 ? (S.winner === viewSeat && handVisible() ? "You win!" : seatName(S.winner) + " " + vb(S.winner, "win", "wins")) : "Game over", sub: "Final scores" };
    const cur = S.cur, mine = humanActs();
    const pend = E.pending(S);
    if (S.sub === "discard") { const need = pend.filter((p) => p.kind === "discard"), me = need.find((p) => p.seat === viewSeat && ctlOf(p.seat) === "human"); return me ? { tone: "you", text: "Discard " + S.disc[me.seat] + " cards", sub: "A 7 was rolled and your hand is over 7 cards" } : { tone: "opp", text: "Storm: hands are halved", sub: need.map((p) => seatName(p.seat)).join(", ") + " must discard" }; }
    if (S.phase === "setup") {
      const round2 = S.setup.idx >= S.n; if (mine) return S.sub === "settle" ? { tone: "you", text: "Place an outpost", sub: (round2 ? "Your second outpost pays one card per touching isle. " : "") + "Click a glowing corner" } : { tone: "you", text: "Lay a sky bridge", sub: "Connect it to the outpost you just placed" };
      return { tone: ctlOf(cur) === "ai" ? "think" : "opp", text: seatName(cur) + (S.sub === "settle" ? " " + be(cur) + " choosing an outpost" : " " + be(cur) + " laying a bridge"), sub: "Setup: two outposts and two bridges each" };
    }
    if (S.sub === "spirit" || S.sub === "spiritAct") return mine ? (S.sub === "spirit" ? { tone: "you", text: "Move the Storm Spirit", sub: "Click an isle: it will stop producing" } : { tone: "you", text: "Provoke or appease?", sub: "Steal a card, or pay one and calm the storm" }) : { tone: ctlOf(cur) === "ai" ? "think" : "opp", text: seatName(cur) + " " + vb(cur, "command", "commands") + " the storm", sub: "The Storm Spirit is moving" };
    if (S.sub === "free") return mine ? { tone: "you", text: "Lay free bridges", sub: S.free + " left. Click a glowing bridge spot" } : { tone: "opp", text: seatName(cur) + " " + vb(cur, "lay", "lays") + " free bridges", sub: "" };
    if (mine) return S.sub === "pre" ? { tone: "you", text: "Your turn: throw the dice", sub: S.relics[cur].some((c) => c.bought < S.turn) && !S.usedRelic ? "Pick up the dice, or play a relic first" : "Pick up the dice and throw them (or press Space)" } : { tone: "you", text: "Your turn", sub: "Build, trade, or end your turn" };
    return { tone: ctlOf(cur) === "ai" ? "think" : "opp", text: poss(cur) + " turn", sub: thinkingSeat === cur ? "Thinking..." : S.sub === "pre" ? "About to roll" : "" };
  }
  function computeMode() {
    mode = null;
    if (S && B && !over && phase === "playing" && humanActs() && !busy) {
      const s = viewSeat;
      if (S.phase === "setup") mode = S.sub === "settle" ? { kind: "setupSettle", type: "vert", ids: E.legalSettleVerts(S, s, true) } : { kind: "setupRoad", type: "edge", ids: B.verts[S.setup.pend].edges.filter((e) => S.roads[e] == null) };
      else if (S.sub === "spirit") mode = { kind: "spirit", type: "hex", ids: B.hexes.map((h, i) => i).filter((i) => i !== S.spirit) };
      else if (S.sub === "free") mode = { kind: "free", type: "edge", ids: E.legalRoadEdges(S, s) };
      else if (S.sub === "main" && buildMode) {
        if (buildMode === "settlement") mode = { kind: "settle", type: "vert", ids: E.canPay(S, s, E.COST.settlement) ? E.legalSettleVerts(S, s, false) : [] };
        else if (buildMode === "city") mode = { kind: "city", type: "vert", ids: E.canPay(S, s, E.COST.city) ? E.legalCityVerts(S, s) : [] };
        else if (buildMode === "road") mode = { kind: "road", type: "edge", ids: E.canPay(S, s, E.COST.road) ? E.legalRoadEdges(S, s) : [] };
        if (mode && !mode.ids.length) { buildMode = null; mode = null; }
      }
    }
    if (!markers) return;
    const vset = new Set(mode && mode.type === "vert" ? mode.ids : []), eset = new Set(mode && mode.type === "edge" ? mode.ids : []);
    markers.verts.forEach((m, i) => { m.visible = vset.has(i); m.scale.setScalar(1); }); markers.edges.forEach((m, i) => { m.visible = eset.has(i); m.scale.set(1, 1, 1); });
    if (hintMove) applyHintMarker();
  }
  function applyHintMarker() { const m = hintMove; if (!m || !markers) return; if (m.v != null && markers.verts[m.v]) { markers.verts[m.v].visible = true; markers.verts[m.v].scale.setScalar(1.5); } if (m.e != null && markers.edges[m.e]) { markers.edges[m.e].visible = true; markers.edges[m.e].scale.set(1.1, 1.8, 1.6); } }
  const costText = (cost) => RES_LIST.filter((r) => cost[r]).map((r) => cost[r] + " " + RES_META[r].short).join(" + ");
  const lackText = (seat, cost) => RES_LIST.filter((r) => cost[r] > S.hands[seat][r]).map((r) => (cost[r] - S.hands[seat][r]) + " more " + RES_META[r].short).join(", ");
  const KIND_NAME = { road: "bridge", settlement: "outpost", city: "citadel", relic: "relic" };
  /** why the player cannot build `kind` right now (null = they can) */
  function whyCantBuild(kind) {
    if (!S || !humanActs()) return "Wait for your turn.";
    if (S.sub === "pre") return "Roll the dice first, then build.";
    if (S.sub !== "main") return "Finish the storm first.";
    const s = viewSeat, C = E.COST;
    if (kind === "relic") { if (!E.relicLeft(S)) return "The relic deck is empty."; if (!E.canPay(S, s, C.relic)) return "A relic needs " + costText(C.relic) + ". You lack " + lackText(s, C.relic) + "."; return null; }
    const cnt = kind === "road" ? E.roadCount(S, s) : E.countOf(S, s, kind === "city" ? "c" : "s"), lim = E.LIMIT[kind];
    if (cnt >= lim) return "You have no " + KIND_NAME[kind] + "s left in your supply.";
    if (!E.canPay(S, s, C[kind])) return "A " + KIND_NAME[kind] + " needs " + costText(C[kind]) + ". You lack " + lackText(s, C[kind]) + ".";
    if (kind === "road" && !E.legalRoadEdges(S, s).length) return "No open bridge spot next to your bridges or outposts.";
    if (kind === "settlement" && !E.legalSettleVerts(S, s, false).length) return "No outpost spot is open: it must touch your bridges and sit a bridge away from every other outpost.";
    if (kind === "city" && !E.legalCityVerts(S, s).length) return "A citadel upgrades one of your outposts, and you have none to upgrade.";
    return null;
  }
  function barState() {
    if (!S || over) return { buttons: [] };
    const s = viewSeat, mine = humanActs(), C = E.COST, col = SEAT_CSS[s];
    if (S.phase === "setup") { if (!mine) return { buttons: [] }; const road = S.sub !== "settle"; return { buttons: [{ id: "setupPiece", piece: road ? "road" : "settlement", color: col, label: road ? "Bridge" : "Outpost", sub: "free: drag it out", cls: "go" }] }; }
    if (mine && S.sub === "free") return { buttons: [{ id: "freeTray", piece: "road", color: col, label: "Bridge", sub: S.free + " free" }, { id: "endFree", label: "Done placing", icon: "next", sub: S.free + " left", cls: "go", enabled: true }] };
    if (mine && (S.sub === "spirit" || S.sub === "spiritAct")) return { buttons: [] };
    const main = mine && S.sub === "main", cnt = { road: E.roadCount(S, s), settlement: E.countOf(S, s, "s"), city: E.countOf(S, s, "c") };
    const pc = (kind, label, tip) => ({ id: kind, piece: kind, color: col, label, left: Math.max(0, E.LIMIT[kind] - cnt[kind]), cost: C[kind], dim: !main || !!whyCantBuild(kind), active: buildMode === kind, tip });
    const rolling = mine && S.sub === "pre" && !S.rolled;
    return { buttons: [
      pc("road", "Bridge", "Drag a bridge onto a glowing spot (1 Skywood + 1 Sky Clay)"), pc("settlement", "Outpost", "Drag an outpost onto a glowing corner: 1 star"), pc("city", "Citadel", "Drag a citadel onto one of your outposts: 2 stars in all"),
      { id: "relic", icon: "gem", label: "Relic", left: E.relicLeft(S), cost: C.relic, drop: "deck", dim: !main || !!whyCantBuild("relic"), tip: "Buy a secret Aether Relic (or drop a card on it)" },
      { id: "trade", icon: "swap", label: "Trade", drop: "bank", dim: !main, sep: true, tip: "Open the trade table, or drop a card on it to trade at the bank" },
      rolling ? { id: "roll", icon: "dice", label: "Roll", sub: "or throw", cls: "go pulse", enabled: true } : { id: "end", icon: "next", label: "End turn", sub: "Space", enabled: main, cls: "end", tip: "End your turn" },
    ] };
  }
  function relicList() {
    if (!S || !handVisible()) return { list: [] };
    const s = viewSeat, mine = humanActs();
    return { list: S.relics[s].map((c) => { const ready = mine && c.bought < S.turn && !S.usedRelic && (S.sub === "main" || S.sub === "pre"); return { id: c.id, type: c.type, ready, why: c.bought >= S.turn ? "NEXT TURN" : S.usedRelic ? "1 / TURN" : "WAIT" }; }) };
  }
  let blockRing = null;
  function syncBlockRing() {
    if (!S || !B || !boardObj) return;
    if (!blockRing) { blockRing = new THREE.Mesh(new THREE.RingGeometry(SCALE * 0.55, SCALE * 0.95, 6, 1), new THREE.MeshBasicMaterial({ color: 0xff5a40, transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false })); blockRing.geometry.rotateX(-Math.PI / 2); }
    if (blockRing.parent !== world) world.add(blockRing);
    const on = S.spirit !== B.rift; blockRing.visible = !!on; if (on) { const p = boardObj.hexPos[S.spirit]; blockRing.position.set(p.x, TOPY + 0.08, p.z); }
  }
  function refreshAll() {
    if (!ui || !S || !B) return;
    const sigil = (s) => (s === viewSeat && handVisible() ? S.played[s].sigil : 0);
    ui.setPlayers(S.seats.map((_, s) => ({ seat: s, name: seatName(s), initial: seatName(s).charAt(0).toUpperCase(), color: SEAT_CSS[s], stars: E.publicStars(S, s) + sigil(s), hidden: sigil(s), you: s === viewSeat && handVisible(), cards: E.total(S.hands[s]), relics: S.relics[s].length, roads: E.roadCount(S, s), outposts: E.countOf(S, s, "s"), cities: E.countOf(S, s, "c"), turn: S.phase !== "over" && S.cur === s, thinking: thinkingSeat === s, badges: [S.roadHolder === s ? "ROAD" : null, S.wardenHolder === s ? "WARDEN" : null].filter(Boolean) })));
    ui.setInfo({ current: S.current, bank: S.bank, relicLeft: E.relicLeft(S) });
    ui.setHand({ hand: handVisible() ? S.hands[viewSeat] : null, name: seatName(viewSeat) });
    ui.setRelics(relicList());
    ui.setBuild(barState());
    rollable = canGo() && S.phase === "turn" && S.sub === "pre" && !S.rolled;
    dice3d.show(phase === "playing" && S.phase !== "setup"); if (trayMesh) trayMesh.visible = S.phase !== "setup";
    ui.setStatus(statusFor());
    ui.setMatch(S.phase === "setup" ? "Setup" : "Round <b>" + S.round + "</b>", "Session <b>" + session.you + " - " + session.cpu + "</b>");
    ui.setEnabled({ undo: !G.net && undoStack.length > 0 && canGo(), hint: canGo() && (S.phase === "setup" || S.sub === "main"), resign: phase === "playing" && !over, new: true });
    if (S.roll && !over) ui.setDice(S.roll, false); else if (!S.roll) ui.setDice(null);
    curVis = S.current; if (spirit) spirit.setCalm(S.spirit === B.rift);
    syncBlockRing();
    computeMode(); syncPieces(); if (layoutMode === "strip") setLayoutClass();
    if (tradeDlg) { if (over || S.phase !== "turn" || S.sub !== "main" || S.cur !== viewSeat || ctlOf(S.cur) !== "human") closeTradeQuiet(); else renderTrade(); }
  }

  // ── moves ──────────────────────────────────────────────────────────────────
  function humanRoll(ctx) { if (!canGo() || S.sub !== "pre" || S.rolled) return; throwCtx = ctx || {}; humanMove({ t: "roll", seat: viewSeat }); }
  /** the engine has decided the dice; this is the throw that ends on those faces */
  async function throwDice(d, seat) {
    dice3d.show(true); const ctx = throwCtx; throwCtx = null; dice3d.values = d.slice();
    if (fast() || rmNow()) { dice3d.snapHome(); return; }
    const rest = dice3d.restY, mineThrow = seat === viewSeat && handVisible();
    const from = ctx && ctx.from ? ctx.from : mineThrow ? new THREE.Vector3(trayPos.x, rest + 0.5, trayPos.z) : new THREE.Vector3(-5 + Math.random() * 10, 9.5, trayPos.z - 24);
    const to = ctx && ctx.to ? ctx.to : { x: (Math.random() - 0.5) * 3, z: -1.5 + (Math.random() - 0.5) * 2.5 };
    await dice3d.throwTo(d, from, to, 1300);
    await wait(520);
    dice3d.goHome(520);
  }
  const UNDOABLE = new Set(["setupSettle", "setupRoad", "buildRoad", "buildSettlement", "buildCity", "bankTrade", "swap", "commit"]);
  async function humanMove(mv) { if (!S || busy || paused) return false; mv.seat = mv.seat == null ? viewSeat : mv.seat; hintMove = null; const r = await doMove(mv, { human: true }); return !!(r && r.ok); }
  async function doMove(mv, o) {
    o = o || {};
    if (!S || over) return { ok: false, err: "no game" };
    if (mv.t === "roll" && G.forceDice && G.testDriven) { mv.rng = { d: G.forceDice }; G.forceDice = null; }
    if (!o.remote && !mv.rng) { const r = E.genRng(S, mv, Math.random); if (r) mv.rng = r; }
    const snap = !G.net && !o.ai && !o.remote ? JSON.stringify(S) : null;
    const res = E.apply(S, mv);
    if (!res.ok) { if (o.human) { ui.toast(String(res.err).replace(/^./, (c) => c.toUpperCase()) + ".", 1800); sfx.error(); } else { try { console.warn("[aether] move refused:", mv.t, res.err); } catch (e) {} } return res; }
    busy = true; aiFails = 0;
    if (snap) { if (UNDOABLE.has(mv.t)) { undoStack.push(snap); if (undoStack.length > 30) undoStack.shift(); } else undoStack.length = 0; }
    else if (o.ai && mv.seat !== undefined && ctlOf(mv.seat) === "ai" && mv.t !== "endTurn") { /* AI moves keep the human's undo history until the human acts again */ }
    if (mv.t === "endTurn" || mv.t === "roll") { buildMode = null; cancelBubble(); undoStack.length = 0; }
    if (S.sub !== "main") buildMode = null;
    trace.push({ t: mv.t, s: mv.seat });
    if (G.net && !o.remote && G.net.send) G.net.send(mv);
    try { trackEvents(mv, res.ev); await playEvents(mv, res.ev); } catch (e) { try { console.error("[aether] event playback failed", e); } catch (x) {} }
    busy = false; refreshAll(); autosave();
    schedule(); return res;
  }
  function flash(color) { if (fast() || rmNow()) return; const host = ui.refs.status.parentElement, f = document.createElement("div"); f.style.cssText = "position:absolute;inset:0;pointer-events:none;z-index:25;background:" + (color || "rgba(220,235,255,.8)") + ";opacity:.9;transition:opacity .45s"; host.appendChild(f); requestAnimationFrame(() => { f.style.opacity = "0"; }); setTimeout(() => f.remove(), 600); }
  function pulseHex(h) {
    if (!halos || !B.hexes[h].res) return; const it = halos.items && halos.items[h]; const w = boardObj.hexPos[h], c = new THREE.Color(RES_META[B.hexes[h].res].color).lerp(new THREE.Color(0xffffff), 0.5);
    fx.column(w.x, TOPY + 0.4, w.z, { color: c, n: 16 });
    if (it && it.prod) { it.prod.material.color.copy(c); animate(1100, (p) => { it.prod.visible = p < 1; it.prod.material.opacity = Math.sin(Math.min(1, p) * Math.PI) * 0.95; }); }
  }
  let lastGainSfx = 0;
  async function playEvents(mv, evs) {
    const flights = [], skipFly = fast() || rmNow(); let produced = [], k = 0;
    const flush = async () => { if (flights.length) await Promise.all(flights.splice(0)); };
    const fly = (res, from, to, n, o2) => { for (let i = 0; i < Math.min(n, 3); i++) flights.push(ui.flyCard(res, from, to, i * 110 + (k % 5) * 40, Object.assign({ skip: skipFly }, o2 || {}))); k++; };
    const origin = (res) => { const h = produced.find((x) => B.hexes[x].res === res); return h != null ? ptOf(screenOfHex(h)) : bankPt(); };
    const spentKind = { buildRoad: "road", buildSettlement: "settlement", buildCity: "city", buyRelic: "relic" }[mv.t]; let spentDone = false;
    const flySpent = () => { if (!spentKind || spentDone) return; spentDone = true; const cost = E.COST[spentKind]; for (const r of RES_LIST) if (cost[r]) { const rc = seatRect(mv.seat, r); if (mv.seat === viewSeat && handVisible()) ui.hideCards(r, cost[r]); fly(r, rc, bankPt(), cost[r]); } };
    for (const e of evs) {
      switch (e.k) {
        case "roll": { await flush(); gainsThisRoll = {}; sfx.dice(); await throwDice(e.d, mv.seat); ui.setDice(e.d, false); logLine(`${nm(mv.seat)} ${vb(mv.seat, "roll", "rolls")} <b>${e.d[0]} + ${e.d[1]} = ${e.sum}</b>`); await wait(260); if (e.sum === 7) { sfx.storm(); ui.banner("The Storm Spirit stirs!", "A 7: big hands are halved, then the storm moves", "storm", 2200); flash(); await wait(500); } break; }
        case "produce": produced = e.hexes; e.hexes.forEach((h) => pulseHex(h)); break;
        case "gain": { gainsThisRoll[e.seat] = (gainsThisRoll[e.seat] || 0) + e.n; fly(e.res, origin(e.res), seatRect(e.seat, e.res), e.n); if (performance.now() - lastGainSfx > 220) { sfx.gain(); lastGainSfx = performance.now(); } logLine(`${nm(e.seat)} ${vb(e.seat, "get", "gets")} <b>${e.n}</b> ${esc(RES_META[e.res].short)}`); break; }
        case "shortage": logLine(`<span style='color:#ffb089'>The bank is short of ${esc(RES_META[e.res].name)}: nobody is paid.</span>`); ui.toast("The bank ran out of " + RES_META[e.res].name, 2000); break;
        case "build": {
          flySpent(); await flush(); const key = e.what === "road" ? "e" + e.e : "v" + e.v; setPieceAnim(key, 720); syncPieces();
          const w = e.what === "road" ? (() => { const E_ = B.edges[e.e], a = vertWorld(E_.a), b = vertWorld(E_.b); return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }; })() : vertWorld(e.v);
          const col = SEAT_HEX[e.seat]; if (e.what === "road") sfx.road(); else if (e.what === "city") sfx.city(); else sfx.settle();
          setTimeout(() => { fx.puff(w.x, TOPY + 0.1, w.z, { n: e.what === "road" ? 8 : 16 }); fx.burst(w.x, TOPY + 0.6, w.z, { n: e.what === "city" ? 34 : 18, color: col, speed: 2.4, up: 3 }); if (e.what === "city") fx.column(w.x, TOPY + 0.3, w.z, { color: 0xbff4ff, n: 22 }); }, fast() ? 0 : 420);
          logLine(`${nm(e.seat)} ${e.what === "road" ? vb(e.seat, "lay a bridge", "lays a bridge") : e.what === "city" ? vb(e.seat, "raise a <b>citadel</b>", "raises a <b>citadel</b>") : vb(e.seat, "found an <b>outpost</b>", "founds an <b>outpost</b>")}${e.free ? " (free)" : ""}`); await wait(e.what === "road" ? 460 : 700); break;
        }
        case "start": logLine(`${nm(e.seat)} ${vb(e.seat, "take", "takes")} the first turn`); ui.banner("The game begins", seatName(e.seat) + " " + vb(e.seat, "go", "goes") + " first", "", 2000); break;
        case "current": { curVis = e.cur; const c = CURRENT_META[e.cur.type]; if (e.cur.type !== "calm") { sfx.current(); ui.banner("Aether Current: " + c.name, c.text, "", 3000); logLine(`<span style='color:${theme.accent}'>Aether Current: ${esc(c.name)}</span>`); await wait(900); } break; }
        case "discardTurn": logLine("<span style='color:#ffb089'>Hands over 7 cards are halved.</span>"); break;
        case "discard": { const n = Object.values(e.cards).reduce((a, b) => a + b, 0); sfx.flip(); for (const r of RES_LIST) if (e.cards[r]) fly(r, seatRect(e.seat, r), bankPt(), e.cards[r]); logLine(`${nm(e.seat)} ${vb(e.seat, "discard", "discards")} <b>${n}</b> cards`); break; }
        case "spirit": { await flush(); sfx.whoosh(); const p = boardObj.hexPos[e.hex]; spirit.setCalm(e.hex === B.rift); spirit.flyTo(p.x, p.z, fast() ? 1 : 950); logLine(`${nm(e.seat)} ${vb(e.seat, "send", "sends")} the Storm Spirit to the ${esc(HEX_NAME[B.hexes[e.hex].res || "aether"] || "isle")}`); await wait(1000); fx.puff(p.x, TOPY + 0.2, p.z, { n: 18, color: 0x8a90b8 }); if (e.hex !== B.rift) sfx.storm(); break; }
        case "steal": { const vis = e.from === viewSeat || e.to === viewSeat; sfx.steal(); const n = e.n || 1; fly(e.res, vis && e.from === viewSeat ? seatRect(e.from, e.res) : ui.playerRect(e.from), vis && e.to === viewSeat ? seatRect(e.to, e.res) : ui.playerRect(e.to), n, { back: !vis }); logLine(`${nm(e.to)} ${vb(e.to, "take", "takes")} ${vis && e.res ? "<b>" + n + " " + esc(RES_META[e.res].short) + "</b>" : "a card"} from ${nm(e.from)}`); break; }
        case "appease": sfx.relic(); fly(e.res, seatRect(e.seat, e.res), bankPt(), 1); logLine(`${nm(e.seat)} ${vb(e.seat, "appease", "appeases")} the Storm Spirit and the storm calms`); break;
        case "noBoon": logLine(`<span style='opacity:.75'>The leader gets no relic boon.</span>`); break;
        case "relic": {
          sfx.flip(); const isMe = e.seat === viewSeat && handVisible(), m = RELIC_META[e.type];
          logLine(`${nm(e.seat)} ${e.how === "buy" ? vb(e.seat, "buy", "buys") : be(e.seat) + " gifted"} a relic${isMe ? ": <b>" + esc(m.name) + "</b>" : ""}`);
          flySpent();
          if (e.how === "buy" && !fast() && !rmNow()) { flights.push(ui.flyCard("lumber", ui.deckRect(), isMe ? ui.handRect() : ui.playerRect(e.seat), 280, { back: true, dur: 720, skip: skipFly })); }
          if (isMe && !fast() && !G.testDriven) { await flush(); await ui.revealCard(m.img, e.how === "buy" ? "You bought a relic" : "A relic is your boon", `<b style="color:#d9b8ff">${esc(m.name)}</b><br>${esc(m.text)}<br><span style="opacity:.7">${e.type === "sigil" ? "Nobody else can see it. It counts as one extra star." : "You can play it from your next turn."}</span>`); }
          break;
        }
        case "playRelic": { sfx.relic(); const m = RELIC_META[e.type]; if (m) { ui.banner(seatName(e.seat) + " " + vb(e.seat, "play", "plays") + " " + m.name, m.text, "", 2600); logLine(`${nm(e.seat)} ${vb(e.seat, "play", "plays")} the relic <b>${esc(m.name)}</b>`); } await wait(700); break; }
        case "levy": logLine(`${nm(e.seat)} ${vb(e.seat, "collect", "collects")} <b>${e.n}</b> ${esc(RES_META[e.res].short)} in tithe`); break;
        case "bankTrade": { sfx.bank(); fly(e.give, seatRect(e.seat, e.give), bankPt(), e.rate); flights.push(ui.flyCard(e.get, bankPt(), seatRect(e.seat, e.get), 520, { skip: skipFly })); logLine(`${nm(e.seat)} ${vb(e.seat, "trade", "trades")} ${e.rate} ${esc(RES_META[e.give].short)} for 1 ${esc(RES_META[e.get].short)}${e.swap ? " (free swap)" : ""}`); break; }
        case "trade": { sfx.trade(); for (const r of RES_LIST) { if (e.give[r]) fly(r, seatRect(e.from, r), seatRect(e.to, r), e.give[r]); if (e.want[r]) fly(r, seatRect(e.to, r), seatRect(e.from, r), e.want[r]); } logLine(`${nm(e.from)} ${vb(e.from, "trade", "trades")} with ${nm(e.to)}: <b>${bagHtml(e.give)}</b> for <b>${bagHtml(e.want)}</b>`); break; }
        case "offer": logLine(`${nm(e.seat)} ${vb(e.seat, "offer", "offers")} a trade`); break;
        case "respond": logLine(`${nm(e.seat)} ${e.accept ? "<span style='color:#8be7a6'>" + vb(e.seat, "accept", "accepts") + "</span>" : "<span style='color:#ff9a88'>" + vb(e.seat, "decline", "declines") + "</span>"}`); break;
        case "award": { await flush(); sfx.award(); if (e.seat >= 0) { const nmx = e.what === "road" ? "Skyroad" : "Storm Warden"; ui.banner(nmx + ": " + seatName(e.seat), "+2 stars " + (e.what === "road" ? "for the longest bridge chain (5+)" : "for playing three Storm-Ward relics"), "", 2600); logLine(`<span style='color:#ffe9a8'>${nm(e.seat)} ${vb(e.seat, "take", "takes")} the <b>${nmx}</b> (+2 stars)</span>`); await wait(500); } else logLine(`<span style='opacity:.75'>The ${e.what === "road" ? "Skyroad" : "Storm Warden"} award is lost.</span>`); break; }
        case "endTurn": if (e.seat === viewSeat && ctlOf(e.seat) === "human") sfx.turn(); break;
        case "resign": logLine(`${nm(e.seat)} ${vb(e.seat, "resign", "resigns")}`); break;
        case "win": { await flush(); sfx.end(e.seat === viewSeat && ctlOf(e.seat) === "human"); for (let i = 0; i < 7; i++) setTimeout(() => { const keys = Object.keys(S.bld).filter((v) => S.bld[v].seat === e.seat), v = keys.length ? +keys[(i * 7) % keys.length] : 0, w = vertWorld(v); fx.burst(w.x, TOPY + 2 + i * 0.5, w.z, { n: 46, color: [SEAT_HEX[e.seat], 0xffffff, 0xffe9a8][i % 3], speed: 5, up: 5 }); }, fast() ? 0 : i * 260); logLine(`<b>${nm(e.seat)} ${vb(e.seat, "win", "wins")} the game!</b>`); await wait(900); break; }
      }
    }
    await flush();
  }

  // ── the driver: who acts next ──────────────────────────────────────────────
  function schedule() { if (driving) { again = true; return; } driving = true; (async () => { try { do { again = false; await step(); } while (again); } catch (e) { try { console.error("[aether] driver error", e); } catch (x) {} } finally { driving = false; } })(); }
  const iDriveAI = () => !G.net || G.net.isHost;
  async function step() {
    if (!S || phase !== "playing" || paused) return;
    if (S.phase === "over") { await finishGame(); return; }
    if (G.autoPlay && G.stopAt && G.stopAt()) { G.autoPlay = false; G.stopAt = null; }
    const serial = G.serial, pend = E.pending(S);
    for (const p of pend) {
      if (p.kind === "act") continue; const c = ctlOf(p.seat);
      if (c === "ai") { if (iDriveAI()) { await aiAct(p.seat, p.kind, serial); again = true; return; } continue; }
      if (c === "human") { await humanPrompt(p, serial); again = true; return; }
    }
    const act = pend.find((p) => p.kind === "act"); if (!act) return;
    const c = ctlOf(act.seat);
    if (c === "ai") { if (iDriveAI()) { await aiAct(act.seat, "act", serial); again = true; } return; }
    if (c === "human") { if (G.autoPlay) { await aiAct(act.seat, "act", serial, true); again = true; return; } await ensureViewer(act.seat); refreshAll(); if (S.sub === "spiritAct" && !ui.hasModal()) askSpiritAct(); }
  }
  async function ensureViewer(seat) {
    if (humansLocal().length > 1 && curtainFor !== seat) { thinkingSeat = -1; viewSeat = seat; refreshAll(); await ui.curtain(seatName(seat), SEAT_CSS[seat]); curtainFor = seat; }
    viewSeat = seat;
  }
  const DWELL = { roll: 450, buildRoad: 600, buildSettlement: 700, buildCity: 800, bankTrade: 650, swap: 600, offer: 1000, respond: 380, commit: 500, discard: 450, moveSpirit: 600, provoke: 600, appease: 600, buyRelic: 700, setupSettle: 800, setupRoad: 500, endTurn: 350, cancelOffer: 300 };
  async function aiAct(seat, kind, serial, asHuman) {
    thinkingSeat = asHuman ? -1 : seat; if (!asHuman) refreshAll();
    const t0 = performance.now(); let mv = null, res = null;
    try { res = await engine.move({ state: S, seat, kind, level: S.seats[seat].level, rseed: (Math.random() * 4294967295) >>> 0 }); } catch (e) { res = null; }
    mv = res && res.move;
    if (serial !== G.serial) return;
    if (!mv) { aiFails++; mv = emergencyMove(seat, kind); }
    const dwell = fast() ? 20 : Math.max(0, (DWELL[mv.t] || 450) * (prefs.fast ? 0.35 : 1) - (performance.now() - t0));
    if (dwell > 0) await sleep(dwell);
    while (paused && serial === G.serial) await sleep(120);
    if (serial !== G.serial || over) return;
    thinkingSeat = -1; if (asHuman) viewSeat = seat;
    mv.seat = seat;
    const r = await doMove(mv, { ai: true });
    if (!r || !r.ok) { aiFails++; if (aiFails > 2) { const em = emergencyMove(seat, kind); if (JSON.stringify(em) !== JSON.stringify(mv)) await doMove(em, { ai: true }); } if (aiFails > 6) { try { console.error("[aether] AI stuck at", S.sub, mv); } catch (e) {} aiFails = 0; } }
  }
  function emergencyMove(seat, kind) {
    if (kind === "discard") return { t: "discard", seat, cards: E.aiDiscard(S, seat) };
    if (kind === "respond") return { t: "respond", seat, accept: false };
    if (S.phase === "setup") { if (S.sub === "settle") return { t: "setupSettle", seat, v: E.legalSettleVerts(S, seat, true)[0] }; return { t: "setupRoad", seat, e: B.verts[S.setup.pend].edges.filter((e) => S.roads[e] == null)[0] }; }
    if (S.sub === "pre") return { t: "roll", seat };
    if (S.sub === "spirit") return { t: "moveSpirit", seat, hex: B.hexes.findIndex((h, i) => i !== S.spirit) };
    if (S.sub === "spiritAct") return { t: "spiritSkip", seat };
    if (S.sub === "free") return { t: "endFree", seat };
    if (S.offer && S.offer.from === seat) return { t: "cancelOffer", seat };
    return { t: "endTurn", seat };
  }

  // ── prompts for the local human (discard, respond, storm action) ────────────
  async function humanPrompt(p, serial) {
    if (G.autoPlay) { await aiAct(p.seat, p.kind, serial, true); return; }
    await ensureViewer(p.seat); thinkingSeat = -1; refreshAll();
    if (p.kind === "discard") { const cards = await askDiscard(p.seat); if (serial !== G.serial) return; await doMove({ t: "discard", seat: p.seat, cards }, { human: true }); }
    else if (p.kind === "respond") { const accept = await askRespond(p.seat); if (serial !== G.serial) return; await doMove({ t: "respond", seat: p.seat, accept }, { human: true }); }
  }
  const driving_ai = () => thinkingSeat >= 0;
  const bagTotal = (b) => Object.values(b).reduce((a, c) => a + c, 0);
  function askDiscard(seat) {
    return new Promise((resolve) => {
      const need = S.disc[seat], hand = S.hands[seat], pick = {}; RES_LIST.forEach((r) => { pick[r] = 0; });
      const m = ui.modal("<div data-body></div>", null, { noFocus: true }), el = m.el.querySelector("[data-body]");
      G.discardDlg = { seat, need, pick, close: m.close };
      const render = () => {
        const n = bagTotal(pick);
        el.innerHTML = `<h2 style="color:#ff9a88;font-size:24px">Storm!</h2><p>A 7 was rolled. You hold ${bagTotal(hand)} cards, so discard <b>${need}</b>.</p><div class="ai-res">${RES_LIST.filter((r) => hand[r] > 0).map((r) => stepper(r, pick[r], hand[r])).join("")}</div><p>Selected <b>${n}</b> of ${need}</p><div class="acts"><button class="cg-act" data-auto>Auto-pick</button><button class="cg-act pri" data-ok ${n === need ? "" : "disabled"}>Discard</button></div>`;
      };
      m.el.addEventListener("click", (ev) => {
        const b = ev.target.closest("button"); if (!b || b.disabled) return;
        if (b.dataset.d) { const r = b.closest("[data-st]").dataset.st, d = +b.dataset.d; if (d > 0 && bagTotal(pick) >= need) return; pick[r] = Math.max(0, Math.min(hand[r], pick[r] + d)); render(); sfx.select(); }
        else if (b.hasAttribute("data-auto")) { const a = E.aiDiscard(S, seat); RES_LIST.forEach((r) => { pick[r] = a[r] || 0; }); render(); }
        else if (b.hasAttribute("data-ok") && bagTotal(pick) === need) { const out = {}; RES_LIST.forEach((r) => { if (pick[r]) out[r] = pick[r]; }); m.close(); G.discardDlg = null; resolve(out); }
      }); render();
    });
  }
  function askRespond(seat) {
    return new Promise((resolve) => {
      const o = S.offer, hand = S.hands[seat], can = E.holds(hand, o.want);
      sfx.trade();
      ui.modal(`<h3>Trade offer</h3><p>${nm(o.from)} ${vb(o.from, "offer", "offers")} you</p><div class="ai-offer"><div class="side"><b>${bagHtml(o.give)}</b></div><div class="arrow">for</div><div class="side"><b>${bagHtml(o.want)}</b></div></div>${can ? "" : "<p style='color:#ff9a88'>You do not have those cards to give.</p>"}<div class="acts"><button class="cg-act" data-v="0">Decline</button><button class="cg-act pri" data-v="1" ${can ? "" : "disabled"}>Accept</button></div>`,
        (el, close) => el.querySelectorAll("[data-v]").forEach((b) => { b.onclick = () => { close(); resolve(b.dataset.v === "1"); }; }));
    });
  }
  function askSpiritAct() {
    const s = viewSeat, vic = E.spiritVictims(S, s, S.spirit), canApp = E.total(S.hands[s]) > 0 && S.spirit !== B.rift, lead = E.leaderSeat(S) === s;
    ui.modal(`<h3 style="color:#ff9a88">The storm answers you</h3><p>The Storm Spirit hovers over the ${esc(HEX_NAME[B.hexes[S.spirit].res || "aether"] || "isle")}.</p>
      ${vic.length ? `<div class="ai-lbl">Provoke: steal 1 random card</div><div class="ai-who">${vic.map((v) => `<button data-prov="${v}"><i class="av" style="background:${SEAT_CSS[v]}"></i>${esc(seatName(v))} (${E.total(S.hands[v])} cards)</button>`).join("")}</div>` : ""}
      ${canApp ? `<div class="ai-lbl">Appease: pay 1 card, send the spirit to the Rift${lead ? " (you lead, so no relic boon)" : " and draw a free relic"}</div><div class="ai-res">${RES_LIST.filter((r) => S.hands[s][r] > 0).map((r) => resButton(r, { q: "pay 1" })).join("")}</div>` : ""}
      <div class="acts"><button class="cg-act" data-skip>Do nothing</button></div>`,
      (el, close) => {
        el.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return;
          if (b.dataset.prov) { close(); humanMove({ t: "provoke", seat: s, victim: +b.dataset.prov }); }
          else if (b.classList.contains("ai-rc")) { close(); humanMove({ t: "appease", seat: s, res: b.dataset.r }); }
          else if (b.hasAttribute("data-skip")) { close(); humanMove({ t: "spiritSkip", seat: s }); } });
      }, { noFocus: true });
  }
  function playRelicFlow(id, type) {
    if (!canGo()) return; const c = S.relics[viewSeat].find((x) => x.id === id); if (!c) return; const m = RELIC_META[type];
    const ready = c.bought < S.turn && !S.usedRelic && (S.sub === "main" || S.sub === "pre");
    ui.modal(`<h3 style="color:#d9b8ff">${esc(m.name)}</h3><img src="${m.img}" alt="" style="width:130px;border-radius:10px;margin:10px 0;box-shadow:0 8px 24px #000a;border:2px solid #b078f0"><p>${esc(m.text)}</p>${ready ? "" : `<p style="color:#ffb089">${c.bought >= S.turn ? "It is still charging: you can play it from your next turn." : "You may play only one relic per turn."}</p>`}<div class="acts"><button class="cg-act" data-x>Close</button><button class="cg-act pri" data-play ${ready ? "" : "disabled"}>Play it</button></div>`,
      (el, close) => { el.querySelector("[data-x]").onclick = close; el.querySelector("[data-play]").onclick = () => { close(); startRelic(id, type); }; }, { noFocus: !ready });
  }
  function startRelic(id, type) {
    const s = viewSeat;
    if (type === "bounty") { const picks = []; const m = ui.modal("<div data-b></div>", null, { noFocus: true }), el = m.el.querySelector("[data-b]"); const render = () => { el.innerHTML = `<h3>Bounty</h3><p>Choose two cards from the bank (${picks.length}/2)</p><div class="ai-res">${RES_LIST.map((r) => resButton(r, { disabled: S.bank[r] - picks.filter((p) => p === r).length < 1, q: "bank " + S.bank[r] })).join("")}</div><p>${picks.map((r) => esc(RES_META[r].short)).join(" + ") || "&nbsp;"}</p><div class="acts"><button class="cg-act" data-x>Cancel</button><button class="cg-act pri" data-ok ${picks.length === 2 ? "" : "disabled"}>Take them</button></div>`; }; m.el.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b || b.disabled) return; if (b.classList.contains("ai-rc") && picks.length < 2) { picks.push(b.dataset.r); render(); } else if (b.hasAttribute("data-x")) m.close(); else if (b.hasAttribute("data-ok")) { m.close(); humanMove({ t: "playBounty", seat: s, card: id, picks }); } }); render(); }
    else if (type === "levy") { ui.modal(`<h3>Tithe</h3><p>Name a resource: every rival hands you all of it.</p><div class="ai-res">${RES_LIST.map((r) => { let n = 0; for (let t = 0; t < S.n; t++) if (t !== s) n += S.hands[t][r]; return resButton(r, { q: n + " held" }); }).join("")}</div><div class="acts"><button class="cg-act" data-x>Cancel</button></div>`, (el, close) => { el.addEventListener("click", (ev) => { const b = ev.target.closest("button"); if (!b) return; if (b.classList.contains("ai-rc")) { close(); humanMove({ t: "playLevy", seat: s, card: id, res: b.dataset.r }); } else if (b.hasAttribute("data-x")) close(); }); }, { noFocus: true }); }
    else if (type === "leyLine") humanMove({ t: "playLeyLine", seat: s, card: id });
    else if (type === "stormWard") humanMove({ t: "playStorm", seat: s, card: id });
  }

  // ── trade table: a docked panel above the hand, so cards can still be dragged onto it ──
  const cardImg = (r) => `<img src="${RES_META[r].img}" alt="${esc(RES_META[r].name)}">`;
  const zoneHtml = (bag, attr) => RES_LIST.map((r) => Array.from({ length: bag[r] || 0 }, () => `<button class="zc" ${attr}="${r}" aria-label="Take one ${esc(RES_META[r].name)} back">${cardImg(r)}</button>`).join("")).join("");
  const zoneRO = (bag) => RES_LIST.map((r) => Array.from({ length: bag[r] || 0 }, () => `<div class="zc">${cardImg(r)}</div>`).join("")).join("") || `<div class="zempty">nothing</div>`;
  function openTrade(tab, o) {
    if (!canGo() || S.sub !== "main") return;
    if (!tradeDlg) { tradeDlg = { tab: "bank", give: {}, want: {}, to: null, bGive: null, bGet: null, seen: {}, okey: "", h: ui.panel("") }; tradeDlg.h.el.addEventListener("click", onTradeClick); sfx.select(); }
    const T = tradeDlg; if (tab) T.tab = tab; if (o && o.to != null) T.to = o.to; if (o && o.give) addGive(o.give, 1); if (o && o.bGive) { T.bGive = o.bGive; if (T.bGet === T.bGive) T.bGet = null; }
    renderTrade();
  }
  function addGive(res, n) { const T = tradeDlg; if (!T) return; const have = S.hands[viewSeat][res]; T.give[res] = Math.min(have, (T.give[res] || 0) + n); T.want[res] = 0; }
  function closeTradeQuiet() { if (!tradeDlg) return; tradeDlg.h.close(); tradeDlg = null; }
  function closeTrade() { const had = S && S.offer && S.offer.from === viewSeat; closeTradeQuiet(); if (had) humanMove({ t: "cancelOffer", seat: viewSeat }); }
  function renderTrade() {
    if (!tradeDlg) return; const T = tradeDlg, s = viewSeat, hand = S.hands[s], others = S.seats.map((_, i) => i).filter((i) => i !== s), mine = !!(S.offer && S.offer.from === s);
    if (mine) T.tab = "player";
    const tabs = `<button class="ai-tab${T.tab === "bank" ? " sel" : ""}" data-tab="bank" ${mine ? "disabled" : ""}>Bank</button><button class="ai-tab${T.tab === "player" ? " sel" : ""}" data-tab="player">Players</button>`;
    let body = "", foot = "";
    if (T.tab === "bank") {
      const cw = S.current.type === "crosswind" && !S.swapUsed, rate = T.bGive ? E.tradeRate(S, s, T.bGive) : 4, have = T.bGive ? hand[T.bGive] : 0;
      const giveCards = T.bGive ? Array.from({ length: rate }, (_, i) => `<div class="zc"${have > i ? "" : ' style="opacity:.28"'}>${cardImg(T.bGive)}</div>`).join("") : `<div class="zempty">Drag a card here, or tap one below</div>`;
      body = `<div class="ai-table"><div class="ai-zone" data-drop="bgive"><div class="zh">You give</div>${giveCards}</div><div class="ai-zone"><div class="zh">You get</div>${T.bGet ? `<div class="zc new">${cardImg(T.bGet)}</div>` : `<div class="zempty">Tap a card in the bank row</div>`}</div></div>
        <div class="ai-lbl" style="text-align:center">Your cards and their rates: tap to give</div><div class="ai-bankrow">${RES_LIST.map((r) => { const rt = E.tradeRate(S, s, r); return `<button data-bg="${r}" class="${T.bGive === r ? "on" : ""}" ${hand[r] < (cw ? 1 : rt) ? "disabled" : ""} aria-label="Give ${esc(RES_META[r].name)}, ${rt} for 1">${cardImg(r)}<span class="q">${rt}:1</span></button>`; }).join("")}</div>
        <div class="ai-lbl" style="text-align:center">The bank: tap the card you want</div><div class="ai-bankrow">${RES_LIST.map((r) => `<button data-bt="${r}" class="${T.bGet === r ? "on" : ""}" ${r === T.bGive || S.bank[r] < 1 ? "disabled" : ""} aria-label="Take ${esc(RES_META[r].name)} from the bank">${cardImg(r)}<span class="q">${S.bank[r]}</span></button>`).join("")}</div>
        <p class="ai-note" style="text-align:center">${RES_LIST.some((r) => E.tradeRate(S, s, r) < 4) ? "Your skyports give you better rates on some goods." : "Build an outpost on a skyport dock for a better rate."}${S.current.type === "tradewind" ? " The Trade Wind is blowing: every rate is 1 better." : ""}</p>`;
      foot = `<button class="cg-act pri" data-do="bank" ${T.bGive && T.bGet && have >= rate ? "" : "disabled"}>${T.bGive && T.bGet ? "Trade " + rate + " " + esc(RES_META[T.bGive].short) + " for 1 " + esc(RES_META[T.bGet].short) : "Pick a card to give and one to get"}</button>${cw ? `<button class="cg-act" data-do="swap" ${T.bGive && T.bGet && hand[T.bGive] >= 1 ? "" : "disabled"}>Free swap 1:1 (Crosswind)</button>` : ""}`;
    } else if (mine) {
      const o = S.offer, tgt = o.to == null ? others : [o.to];
      body = `<div class="ai-table"><div class="ai-zone"><div class="zh">You offer</div>${zoneRO(o.give)}</div><div class="ai-zone" data-want-zone><div class="zh">You want</div>${zoneRO(o.want)}</div></div>
        <div class="ai-partner">${tgt.map((t) => { const r = o.resp[t], ok = r === 1 && E.holds(S.hands[t], o.want); return `<div data-partner="${t}" style="display:flex;align-items:center;gap:6px"><button style="pointer-events:none"><span class="av" style="background:${SEAT_CSS[t]}">${esc(seatName(t).charAt(0).toUpperCase())}</span>${esc(seatName(t))}<span class="st ${r === 1 ? "ok" : r == null ? "" : "no"}">${r == null ? "thinking..." : r === 1 ? "accepts" : "declines"}</span></button>${r === 1 ? `<button class="cg-act pri" data-commit="${t}" ${ok ? "" : "disabled"} style="min-width:0;padding:6px 14px">Trade</button>` : ""}</div>`; }).join("")}</div>`;
      foot = `<button class="cg-act" data-cancel>Cancel offer</button>`;
    } else {
      const toBtn = (id, label, col) => `<button data-to="${id}" class="${String(T.to == null ? "all" : T.to) === String(id) ? "sel" : ""}"><span class="av" style="background:${col}">${esc(String(label).charAt(0).toUpperCase())}</span>${esc(label)}</button>`;
      const ok = bagTotal(T.give) > 0 && bagTotal(T.want) > 0;
      body = `<div class="ai-partner">${toBtn("all", "Everyone", "#cfd8e6")}${others.map((o2) => toBtn(o2, seatName(o2), SEAT_CSS[o2])).join("")}</div>
        <div class="ai-table"><div class="ai-zone" data-drop="offer"><div class="zh">You offer</div>${bagTotal(T.give) ? zoneHtml(T.give, "data-rg") : `<div class="zempty">Drag cards here, or tap cards in your hand</div>`}</div><div class="ai-zone"><div class="zh">You want</div>${bagTotal(T.want) ? zoneHtml(T.want, "data-rw") : `<div class="zempty">Tap what you want below</div>`}</div></div>
        <div class="ai-lbl" style="text-align:center">Ask for: tap to add</div><div class="ai-bankrow">${RES_LIST.map((r) => `<button data-aw="${r}" ${T.give[r] ? "disabled" : ""} aria-label="Ask for ${esc(RES_META[r].name)}">${cardImg(r)}<span class="q">${T.want[r] || 0}</span></button>`).join("")}</div>`;
      foot = `<button class="cg-act pri" data-send ${ok ? "" : "disabled"}>Send offer</button>`;
    }
    T.h.el.innerHTML = `<div class="th"><h3>Trade</h3><div class="ai-tabs" style="margin:0">${tabs}</div><button class="x" data-done aria-label="Close the trade table">&times;</button></div><div class="tb">${body}</div><div class="tf">${foot}<button class="cg-act" data-done>Done</button></div>`;
    ui.refs.tradeHost.style.setProperty("--bh", Math.round(ui.bottomHeight + 18) + "px");
    if (mine) animateResponses();
  }
  // a partner answers: accepted cards slide across the table, a refusal shakes the chip
  function animateResponses() {
    const T = tradeDlg, o = S.offer; if (!T || !o) return; const key = JSON.stringify([o.give, o.want, o.to]); if (T.okey !== key) { T.okey = key; T.seen = {}; }
    for (const t in o.resp) { if (o.resp[t] == null || T.seen[t]) continue; T.seen[t] = true; if (fast() || rmNow()) continue;
      const chip = T.h.el.querySelector(`[data-partner="${t}"]`), zone = T.h.el.querySelector("[data-want-zone]"); if (!chip || !zone) continue;
      if (o.resp[t] === 1) { sfx.select(); RES_LIST.forEach((r) => { if (o.want[r]) ui.flyCard(r, chip.getBoundingClientRect(), zone.getBoundingClientRect(), 0, { dur: 520 }); }); }
      else { try { chip.animate([{ transform: "translateX(0)" }, { transform: "translateX(-7px)" }, { transform: "translateX(7px)" }, { transform: "translateX(0)" }], { duration: 280 }); } catch (e) {} sfx.error(); }
    }
  }
  async function onTradeClick(ev) {
    const T = tradeDlg; if (!T) return; const b = ev.target.closest("button"); if (!b || b.disabled) return; const s = viewSeat;
    if (b.dataset.tab) { T.tab = b.dataset.tab; sfx.select(); renderTrade(); return; }
    if (b.dataset.bg) { T.bGive = b.dataset.bg; if (T.bGet === T.bGive) T.bGet = null; sfx.select(); renderTrade(); return; }
    if (b.dataset.bt) { T.bGet = b.dataset.bt; sfx.select(); renderTrade(); return; }
    if (b.dataset.do === "bank") { const g = T.bGive, t = T.bGet; T.bGet = null; await humanMove({ t: "bankTrade", seat: s, give: g, get: t }); return; }
    if (b.dataset.do === "swap") { const g = T.bGive, t = T.bGet; T.bGet = null; await humanMove({ t: "swap", seat: s, give: g, get: t }); return; }
    if (b.dataset.aw) { const r = b.dataset.aw; T.want[r] = Math.min(4, (T.want[r] || 0) + 1); sfx.select(); renderTrade(); return; }
    if (b.dataset.rg) { const r = b.dataset.rg; T.give[r] = Math.max(0, (T.give[r] || 0) - 1); renderTrade(); return; }
    if (b.dataset.rw) { const r = b.dataset.rw; T.want[r] = Math.max(0, (T.want[r] || 0) - 1); renderTrade(); return; }
    if (b.dataset.to) { T.to = b.dataset.to === "all" ? null : +b.dataset.to; sfx.select(); renderTrade(); return; }
    if (b.hasAttribute("data-send")) { const clean = (bag) => { const o = {}; RES_LIST.forEach((r) => { if (bag[r]) o[r] = bag[r]; }); return o; }; const mv = { t: "offer", seat: s, give: clean(T.give), want: clean(T.want), to: T.to }; T.give = {}; T.want = {}; await humanMove(mv); return; }
    if (b.dataset.commit != null && b.dataset.commit !== "") { await humanMove({ t: "commit", seat: s, with: +b.dataset.commit }); return; }
    if (b.hasAttribute("data-cancel")) { await humanMove({ t: "cancelOffer", seat: s }); return; }
    if (b.hasAttribute("data-done")) closeTrade();
  }

  // ── tools: hint, undo, resign, costs ───────────────────────────────────────
  async function showHint() {
    if (!canGo() || (S.phase !== "setup" && S.sub !== "main")) { ui.toast("Hints help on your own build turn.", 1600); return; }
    G.assisted = true; const r = await engine.hint({ state: S, seat: viewSeat }); const m = r && r.move; sfx.hint();
    if (!m) { ui.toast("Nothing better to build right now: trade, buy a relic, or end your turn.", 2800); return; }
    hintMove = m; const label = { setupSettle: "Found your outpost on the glowing corner", setupRoad: "Lay a bridge on the glowing spot", buildSettlement: "Build an outpost here", buildCity: "Upgrade this outpost to a citadel", buildRoad: "Lay a bridge here", buyRelic: "Buy a relic", bankTrade: "Trade at the bank: " + (m.give ? RES_META[m.give].short + " for " + RES_META[m.get].short : ""), playLeyLine: "Play your Skybridge relic" }[m.t] || "Try this";
    if (m.t === "buildSettlement") buildMode = "settlement"; else if (m.t === "buildCity") buildMode = "city"; else if (m.t === "buildRoad") buildMode = "road";
    ui.toast("Hint: " + label, 3200); refreshAll(); applyHintMarker();
    if (m.v != null) { const w = vertWorld(m.v); fx.column(w.x, TOPY + 0.3, w.z, { color: 0xfff2b0, n: 24 }); } if (m.e != null) { const E_ = B.edges[m.e], a = vertWorld(E_.a), b2 = vertWorld(E_.b); fx.column((a.x + b2.x) / 2, TOPY + 0.3, (a.z + b2.z) / 2, { color: 0xfff2b0, n: 24 }); }
  }
  function undo() {
    if (!canGo() || G.net || !undoStack.length) return false; S = JSON.parse(undoStack.pop()); hintMove = null; buildMode = null; G.assisted = true; if (tradeDlg) closeTradeQuiet(); Object.keys(pieceAnim).forEach((k) => delete pieceAnim[k]);
    logLine("<span style='opacity:.7'>You take back your last action.</span>"); sfx.select(); refreshAll(); autosave(); return true;
  }
  async function resign() {
    if (phase !== "playing" || over) return; const ok = await ui.confirm({ title: "Resign?", text: humansLocal().length > 1 ? "A computer takes over your seat." : "The game ends and you lose.", ok: "Resign", cancel: "Keep playing" }); if (!ok) return;
    const seat = humansLocal().includes(S.cur) ? S.cur : viewSeat; await doMove({ t: "resign", seat }, { human: true });
  }
  function costsModal() {
    const C = E.COST, row = (label, cost, note) => `<div>${label}</div><div>${RES_LIST.filter((r) => cost[r]).map((r) => `<span style="display:inline-flex;align-items:center;gap:3px;margin-right:8px"><i class="ai-dot" style="background:${RES_META[r].color}"></i>${cost[r]} ${esc(RES_META[r].short)}</span>`).join("")}<span style="opacity:.65">${note || ""}</span></div>`;
    ui.modal(`<h3>Costs and rules</h3><div class="ai-cost">${row("Bridge", C.road)}${row("Outpost", C.settlement, "1 star")}${row("Citadel", C.city, "2 stars, upgrades an outpost")}${row("Relic", C.relic, "secret card")}</div>
      <p style="text-align:left;font-size:12.5px;margin-top:12px"><b>Win:</b> first to <b>${E.WIN} stars</b> on your own turn. <b>Skyroad:</b> a chain of 5+ bridges = +2 stars (an enemy outpost breaks it). <b>Storm Warden:</b> play 3 Storm-Ward relics = +2. <b>Rolling a 7:</b> hands over ${E.HAND_LIMIT} are halved, then the roller moves the Storm Spirit (it blocks an isle) and steals a card or appeases it. <b>Trade:</b> 4:1 with the bank, 3:1 or 2:1 from a skyport, or offer a swap to any player.</p><div class="acts"><button class="cg-act pri" data-x>Got it</button></div>`, (el, close) => { el.querySelector("[data-x]").onclick = close; });
  }
  function onUIAction(act) {
    switch (act) {
      case "reset": resetCamera(); break; case "top": toggleTopView(); break; case "hint": showHint(); break; case "undo": undo(); break;
      case "achievements": ach.openPanel(); break; case "costs": costsModal(); break; case "resign": resign(); break;
      case "new": (async () => { if (phase !== "playing" || over || trace.length < 3 || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu(); })(); break;
    }
  }
  function onBuildButton(id) {
    if (!S || busy || paused) return; sfx.select();
    if (id === "roll") { humanRoll({}); return; }
    if (id === "endFree") { humanMove({ t: "endFree", seat: viewSeat }); return; }
    if (id === "end") { if (canGo() && S.sub === "main") humanMove({ t: "endTurn", seat: viewSeat }); return; }
    if (id === "trade") { if (!canGo() || S.sub !== "main") { ui.toast(S.sub === "pre" ? "Roll the dice first, then trade." : "Trade on your own turn, after you roll.", 1900); return; } openTrade(); return; }
    if (id === "relic") { const why = whyCantBuild("relic"); if (why) { ui.toast(why, 2600); sfx.error(); return; } humanMove({ t: "buyRelic", seat: viewSeat }); return; }
    if (id === "setupPiece" || id === "freeTray") { ui.toast("Drag the piece out of the tray onto a glowing spot, or tap a glowing spot.", 2800); return; }
    if (id === "road" || id === "settlement" || id === "city") { const why = whyCantBuild(id); if (why) { ui.toast(why, 2800); sfx.error(); return; } buildMode = buildMode === id ? null : id; hintMove = null; refreshAll(); if (buildMode && mode) ui.toast("Tap a glowing spot, or drag the piece out of the tray", 2000); }
  }
  window.addEventListener("keydown", (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || phase !== "playing" || !S) return; if (shell && shell.phase === "paused") return;
    const k = (e.key || "").toLowerCase();
    if (ui.bubbleOpen()) { if (k === "enter") { e.preventDefault(); const ok = ui.refs.bubble.querySelector(".ok"); if (ok) ok.click(); } else if (k === "escape") cancelBubble(); return; }
    if (ui.hasModal()) return;
    if (k === "r") resetCamera(); else if (k === "t") toggleTopView(); else if (k === "z") undo(); else if (k === "h") showHint();
    else if (k === "[") cycleCandidate(-1); else if (k === "]") cycleCandidate(1);
    else if (k === "enter" && mode && hoverId >= 0) { e.preventDefault(); if (mode.ids.indexOf(hoverId) >= 0) commitPick({ type: mode.type, id: hoverId }); }
    else if (k === " ") { e.preventDefault(); if (canGo()) { if (S.sub === "pre" && !S.rolled) onBuildButton("roll"); else if (S.sub === "main") onBuildButton("end"); } }
  });

  // ═══════════════════════════ LAYOUT, SAVE, GAME LIFECYCLE ═══════════════════════════
  function setLayoutClass() {
    const m = pickMode(), md = m.portrait ? "strip" : (m.wide ? "wide" : "mid");
    if (!ui) return md; ui.root.classList.toggle("strip", md === "strip"); ui.root.classList.toggle("mid", md === "mid"); layoutMode = md;
    try { const d = ui.refs.dice; if (md === "strip") { const sb = ui.sideRect.bottom - ui.rootRect.top; d.style.top = Math.round(sb + 2) + "px"; } else d.style.top = ""; } catch (e) {}
    return md;
  }
  function onResize() { setLayoutClass(); if (B && !userCam) resetCamera(); _vo = ""; if (ui && S) refreshAll(); }
  window.addEventListener("resize", () => { onResize(); setTimeout(onResize, 160); setTimeout(onResize, 480); });

  function slotTip(res, ev) { const m = RES_META[res]; if (!m || !S) return; ui.tip(`<h5>${esc(m.name)}</h5><div class="dim">${esc(m.what)}</div><div class="dim">From: ${esc(m.src)}</div><div class="dim">Used for: ${esc(m.used)}</div>`, ev.clientX, ev.clientY); }
  function relicTip(type, ev) { const m = RELIC_META[type]; if (m) ui.tip(`<h5>${esc(m.name)}</h5><div class="dim">${esc(m.text)}</div>`, ev.clientX, ev.clientY); }
  function buildTip(id, ev) { const b = barState().buttons.find((x) => x.id === id); if (b && b.tip) ui.tip(`<h5>${esc(b.label)}</h5><div class="dim">${esc(b.tip)}</div>`, ev.clientX, ev.clientY); }
  function onSlot(res) {
    if (!canGo() || S.sub !== "main") { ui.toast(S && S.sub === "pre" && canGo() ? "Roll the dice first, then spend your cards." : "Spend your cards on your own turn.", 1800); return; }
    if (S.hands[viewSeat][res] < 1) return; const hadDlg = !!tradeDlg; openTrade();
    const T = tradeDlg; if (!T) return; if (T.tab === "bank") { T.bGive = res; if (T.bGet === res) T.bGet = null; } else if (!(S.offer && S.offer.from === viewSeat)) addGive(res, 1);
    renderTrade();
  }


  // ── picking things up: pieces from the tray, cards from the hand ───────────
  let dragSt = null;   // {piece, spots:{type,ids,kind}, pick}
  function spotsFor(piece) {
    if (!S || !B || !humanActs()) return null; const s = viewSeat;
    if (S.phase === "setup") {
      if (S.sub === "settle") return piece === "settlement" ? { type: "vert", kind: "setupSettle", ids: E.legalSettleVerts(S, s, true) } : null;
      return piece === "road" ? { type: "edge", kind: "setupRoad", ids: B.verts[S.setup.pend].edges.filter((e) => S.roads[e] == null) } : null;
    }
    if (S.sub === "free") return piece === "road" ? { type: "edge", kind: "free", ids: E.legalRoadEdges(S, s) } : null;
    if (S.sub !== "main" || whyCantBuild(piece)) return null;
    if (piece === "settlement") return { type: "vert", kind: "settle", ids: E.legalSettleVerts(S, s, false) };
    if (piece === "city") return { type: "vert", kind: "city", ids: E.legalCityVerts(S, s) };
    if (piece === "road") return { type: "edge", kind: "road", ids: E.legalRoadEdges(S, s) };
    return null;
  }
  /** the reason a corner or bridge spot cannot take this piece */
  function whyNot(piece, type, id) {
    const s = viewSeat;
    if (type === "vert") {
      const b = S.bld[id];
      if (piece === "city") return b && b.seat === s ? "That is already a citadel." : b ? "That outpost belongs to someone else." : "A citadel upgrades one of your own outposts.";
      if (b) return "Another outpost already stands there.";
      if (B.verts[id].adj.some((n) => S.bld[n])) return "Too close: outposts must be at least one bridge apart.";
      if (S.phase !== "setup" && !B.verts[id].edges.some((e) => S.roads[e] === s)) return "An outpost must touch one of your bridges.";
      return "You cannot build an outpost there.";
    }
    if (S.roads[id] != null) return "A bridge is already there.";
    return "A bridge must touch one of your bridges or outposts.";
  }
  function setSpotMarkers(spots) {
    if (!markers) return; const vs = new Set(spots && spots.type === "vert" ? spots.ids : []), es = new Set(spots && spots.type === "edge" ? spots.ids : []);
    markers.verts.forEach((m, i) => { m.visible = vs.has(i); m.scale.setScalar(1); }); markers.edges.forEach((m, i) => { m.visible = es.has(i); m.scale.set(1, 1, 1); });
  }
  const pieceWord = (p) => (p === "road" ? "bridge" : p === "city" ? "citadel" : "outpost");
  function canDragItem(kind, payload) {
    if (!S || phase !== "playing" || busy || paused || !canGo()) return false;
    if (kind === "card") return S.sub === "main" && S.hands[viewSeat][payload] > 0;
    if (kind === "piece") { const sp = spotsFor(payload); if (!sp) { const why = S.phase === "setup" || S.sub === "free" ? "Place the piece the game asks for first." : whyCantBuild(payload); if (why) { ui.toast(why, 2600); sfx.error(); } return false; } return sp.ids.length > 0; }
    return false;
  }
  function onDragStart(kind, payload) {
    cancelBubble(); ui.hideTip();
    if (kind === "piece") { const sp = spotsFor(payload); dragSt = { piece: payload, spots: sp, pick: null }; setSpotMarkers(sp); }
    else { dragSt = { card: payload }; }
  }
  function onDragMove(d) {
    if (!dragSt || d.kind !== "piece") {
      if (d.kind === "card" && d.drop) { if (d.drop === "bank") return { hint: "Trade at the bank" }; if (d.drop === "deck") return { hint: "Buy a relic" }; if (d.drop.indexOf("seat:") === 0) return { hint: "Trade with " + seatName(+d.drop.slice(5)) }; if (d.drop === "offer") return { hint: "Offer this card" }; if (d.drop === "bgive") return { hint: "Give this card to the bank" }; }
      return null;
    }
    const sp = dragSt.spots, R = d.touch ? 78 : 58; let best = null, bd = R, anyNear = null, nd = 46;
    if (sp) for (const id of sp.ids) { const sc = sp.type === "vert" ? screenOfVert(id) : screenOfEdge(id), dist = Math.hypot(sc.x - d.x, sc.y - (d.y - (d.touch ? 26 : 0))); if (dist < bd) { bd = dist; best = { type: sp.type, id }; } }
    dragSt.pick = best; ghostAt(best, !!best, dragSt.piece);
    if (markers && sp) { markers.verts.forEach((m) => m.scale.setScalar(1)); markers.edges.forEach((m) => m.scale.set(1, 1, 1)); if (best && best.type === "vert") markers.verts[best.id].scale.setScalar(1.4); if (best && best.type === "edge") markers.edges[best.id].scale.set(1.12, 1.6, 1.5); }
    if (best) return { hint: "Let go to place the " + pieceWord(dragSt.piece) };
    // an illegal spot under the finger: say why
    const ty = dragSt.piece === "road" ? "edge" : "vert", n = ty === "vert" ? B.verts.length : B.edges.length;
    for (let i = 0; i < n; i++) { if (sp && sp.ids.indexOf(i) >= 0) continue; const sc = ty === "vert" ? screenOfVert(i) : screenOfEdge(i), dist = Math.hypot(sc.x - d.x, sc.y - (d.y - (d.touch ? 26 : 0))); if (dist < nd) { nd = dist; anyNear = i; } }
    if (anyNear != null) return { hint: whyNot(dragSt.piece, ty, anyNear), bad: true };
    return { hint: "Drag onto a glowing spot" };
  }
  async function onDragDrop(d) {
    const st = dragSt;
    if (d.kind === "piece") {
      ghostAt(null, false); if (!st || !st.pick || !st.spots) { if (st && st.spots && d.y < ui.rootRect.top + ui.bottomTop - 6) { ui.toast("Drop it right on a glowing spot.", 1800); } return false; }
      ui.hideTip(); const pick = st.pick, kind = st.spots.kind, sc = pick.type === "vert" ? screenOfVert(pick.id) : screenOfEdge(pick.id), s = viewSeat;
      try { const pr = ui.root.getBoundingClientRect(), a = d.clone.animate([{ transform: d.clone.style.transform }, { transform: `translate(${sc.x - pr.left - d.clone.offsetWidth / 2}px,${sc.y - pr.top - d.clone.offsetHeight / 2}px) scale(.55)`, opacity: 0.2 }], { duration: fast() || rmNow() ? 1 : 170, easing: "ease-in", fill: "forwards" }); await a.finished; } catch (e) {}
      const mv = kind === "setupSettle" ? { t: "setupSettle", seat: s, v: pick.id } : kind === "setupRoad" ? { t: "setupRoad", seat: s, e: pick.id } : kind === "settle" ? { t: "buildSettlement", seat: s, v: pick.id } : kind === "city" ? { t: "buildCity", seat: s, v: pick.id } : kind === "free" ? { t: "freeRoad", seat: s, e: pick.id } : { t: "buildRoad", seat: s, e: pick.id };
      buildMode = null; humanMove(mv); return true;
    }
    // a card
    const res = d.payload, z = d.drop; if (!z) return false;
    if (z === "bank") {
      const rate = E.tradeRate(S, viewSeat, res), have = S.hands[viewSeat][res];
      if (have < rate) { ui.toast("The bank takes " + rate + " " + RES_META[res].short + " for 1 card, and you hold " + have + ".", 2800); sfx.error(); return false; }
      const opts = RES_LIST.map((r) => ({ r, q: S.bank[r] + " left", disabled: r === res || S.bank[r] < 1 }));
      const got = await ui.pickRes("Trade at the bank", "Hand over <b>" + rate + " " + esc(RES_META[res].name) + "</b>. Which card do you want?", opts);
      if (got) await humanMove({ t: "bankTrade", seat: viewSeat, give: res, get: got }); return !!got;
    }
    if (z === "deck") { const why = whyCantBuild("relic"); if (why) { ui.toast(why, 2800); sfx.error(); return false; } humanMove({ t: "buyRelic", seat: viewSeat }); return true; }
    if (z.indexOf("seat:") === 0) { openTrade("player", { to: +z.slice(5), give: res }); return true; }
    if (z === "offer") { if (!tradeDlg) openTrade("player"); if (tradeDlg.tab !== "player" || (S.offer && S.offer.from === viewSeat)) return false; addGive(res, 1); renderTrade(); return true; }
    if (z === "bgive") { if (!tradeDlg) return false; tradeDlg.bGive = res; if (tradeDlg.bGet === res) tradeDlg.bGet = null; renderTrade(); return true; }
    return false;
  }
  function onDragEnd() { ghostAt(null, false); dragSt = null; computeMode(); }
  function dropReady(kind, payload, key) {
    if (kind === "piece") return false;
    if (!S || S.sub !== "main") return false;
    if (key === "bank") return S.hands[viewSeat][payload] >= E.tradeRate(S, viewSeat, payload);
    if (key === "deck") return !whyCantBuild("relic");
    if (key.indexOf("seat:") === 0) return !(S.offer && S.offer.from === viewSeat);
    if (key === "offer") return !!tradeDlg && tradeDlg.tab === "player" && !(S.offer && S.offer.from === viewSeat);
    if (key === "bgive") return !!tradeDlg && tradeDlg.tab === "bank";
    return false;
  }


  // ── preferences that change how things look ────────────────────────────────
  const SEAT_STD = SEAT_HEX.slice(), SEAT_CB = [0xf0e442, 0xd55e00, 0x56b4e9, 0x009e73, 0xcc79a7];   // CB = the Okabe-Ito set
  function applyPalette(rebuild) { const src = prefs.cb ? SEAT_CB : SEAT_STD; for (let i = 0; i < 5; i++) { SEAT_HEX[i] = src[i]; SEAT_CSS[i] = Themes.hexCss(src[i]); } if (rebuild && S && B) { buildPieces(S.n); syncPieces(); refreshAll(); } }
  function applyCamSens() { const k = prefs.camSens || 1; try { orbit.rotateSpeed = 0.6 * k; orbit.zoomSpeed = 0.8 * k; } catch (e) {} }
  function onPrefChange(k) {
    savePrefs();
    if (k === "bloom") { G.slowGpu = false; slowAcc = 0; slowN = 0; applyBloom(); }
    if (k === "cb") applyPalette(true);
    if (k === "camSens") applyCamSens();
    refreshAll();
  }
  applyPalette(false); applyCamSens();

  ui = createAetherUI({ parent: kernel.parent, themes: SKY_THEMES, themeOrder: SKY_ORDER, swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: { canDrag: canDragItem, dragStart: onDragStart, dragMove: onDragMove, dragDrop: onDragDrop, dragEnd: onDragEnd, dropReady, action: onUIAction, theme: (id) => applyTheme(id, true), pref: (k) => onPrefChange(k), build: onBuildButton, slot: onSlot, relic: (id, type) => playRelicFlow(id, type), slotTip, relicTip, buildTip } });
  ui.setAccent(theme.accent); ui.selectTheme(prefs.sky); setLayoutClass();

  // ── saving: one in-progress offline game ───────────────────────────────────
  let saveT = 0;
  function autosave() {
    if (G.testDriven || G.net || !S || phase !== "playing") return;
    if (S.phase === "over") { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} return; }
    clearTimeout(saveT); saveT = setTimeout(() => { try { localStorage.setItem(SAVE_KEY, JSON.stringify({ v: 2, cfg: { n: G.n, humans: G.humans, level: G.level, seed: G.seed, ctl: G.ctl, assisted: G.assisted, maxDeficit, humanTurns }, state: S, session })); } catch (e) {} }, 250);
  }
  function readSave() { try { const o = JSON.parse(localStorage.getItem(SAVE_KEY) || "null"); return o && o.v === 2 && o.state && o.state.phase !== "over" && o.cfg ? o : null; } catch (e) { return null; } }

  function resetRuntime() {
    G.serial++; engine.cancel(); busy = false; driving = false; again = false; thinkingSeat = -1; over = false; buildMode = null; mode = null; hintMove = null; hoverId = -1;
    undoStack = []; logLines = []; trace = []; gainsThisRoll = {}; maxDeficit = 0; humanTurns = 0; aiFails = 0; G.assisted = false; G.discardDlg = null;
    if (tradeDlg) closeTradeQuiet(); ui.closeModal(); ui.hideTip(); cancelBubble(); ui.setLog([]);
    for (const k of Object.keys(pieceAnim)) delete pieceAnim[k];
  }
  function enterPlay() {
    phase = "playing"; paused = false; orbit.autoRotate = false; ui.show(); setLayoutClass(); resetCamera();
    try { music.setMode("play"); music.start(); } catch (e) {}
    viewSeat = humansLocal()[0] != null ? humansLocal()[0] : 0; curtainFor = humansLocal().length > 1 ? -1 : viewSeat;
    refreshAll(); schedule();
  }
  function beginGame(o) {
    o = o || {}; resetRuntime();
    const n = o.n || prefs.n, humans = Math.max(1, Math.min(n, o.humans || prefs.humans)), level = LEVELS_UI.includes(o.level) ? o.level : prefs.level;
    G.n = n; G.humans = humans; G.level = level; G.seed = o.seed != null ? (o.seed >>> 0) || 1 : (((Math.random() * 4294967295) >>> 0) || 1);
    G.ctl = Array.from({ length: n }, (_, i) => (i < humans ? "human" : "ai")); G.net = null; G.autoPlay = false; G.testDriven = !!o.test;
    let hs = []; try { hs = randomHandles(n, { guest: 0.0 }) || []; } catch (e) { hs = []; }
    const seats = Array.from({ length: n }, (_, i) => ({ ai: i >= humans, level, name: i < humans ? (humans === 1 ? "You" : "Player " + (i + 1)) : String(hs[i] || "Rival " + i) }));
    S = E.newGame({ seed: G.seed, n, seats }); buildWorld(G.seed); buildPieces(n); syncPieces();
    logLine("<b>New game</b>: " + n + " players" + (humans > 1 ? ", " + humans + " on this device" : "") + ", computers " + level);
    enterPlay();
  }
  function resumeGame(sv) {
    resetRuntime(); const c = sv.cfg; G.n = c.n; G.humans = c.humans; G.level = c.level; G.seed = c.seed; G.ctl = c.ctl; G.net = null; G.autoPlay = false; G.testDriven = false; G.assisted = !!c.assisted; maxDeficit = c.maxDeficit || 0; humanTurns = c.humanTurns || 0;
    S = sv.state; if (sv.session) { session.you = sv.session.you | 0; session.cpu = sv.session.cpu | 0; }
    buildWorld(G.seed); buildPieces(G.n); syncPieces(); logLine("<b>Game restored</b>"); enterPlay();
    if (S.roll) ui.setDice(S.roll, false);
  }
  function goMenu() {
    resetRuntime(); phase = "menu"; ui.hide(); orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35; G.net = null;
    makeBackdrop(); try { music.setMode("menu"); music.start(); } catch (e) {}
    if (shell) { shell.phase = "menu"; shell.menu(); }
  }
  // a quiet, half-founded board behind the title screen
  function makeBackdrop() {
    const seed = (Math.random() * 4294967295) >>> 0 || 7; G.ctl = ["ai", "ai", "ai"];
    S = E.newGame({ seed, n: 3, seats: [{ ai: true, level: "balanced", name: "A" }, { ai: true, level: "balanced", name: "B" }, { ai: true, level: "balanced", name: "C" }] });
    try { for (let i = 0; i < 12 && S.phase === "setup"; i++) { const mv = E.aiMove(S, S.cur, Math.random, "act"); if (!mv) break; const r = E.genRng(S, mv, Math.random); if (r) mv.rng = r; mv.seat = S.cur; if (!E.apply(S, mv).ok) break; } } catch (e) {}
    buildWorld(seed); buildPieces(3); syncPieces(); setLayoutClass(); resetCamera();
  }

  // ── result card ────────────────────────────────────────────────────────────
  let finishing = false;
  async function finishGame() {
    if (over || finishing) return; finishing = true; over = true; const serial = G.serial;
    try { localStorage.removeItem(SAVE_KEY); } catch (e) {}
    const w = S.winner, humans = humansLocal(), won = w >= 0 && humans.includes(w), me = humans[0];
    if (humans.length >= 1) { if (won) session.you++; else session.cpu++; }
    if (isHumanOnly() && awardOK()) {
      const played = ach.bump("games_played"); if (played >= 10) award("play_10");
      if (won) {
        award("first_win"); const wins = ach.bump("wins"); if (wins >= 25) award("wins_25");
        if (G.level === "fierce") award("win_fierce"); if (G.n === 5) award("full_table");
        if (maxDeficit >= 4) award("comeback"); if (E.publicStars(S, me) < E.WIN && E.totalStars(S, me) >= E.WIN) award("crown_win");
        if (G.level === "fierce" && G.n >= 4 && !G.assisted) award("master_isles");
      }
    }
    refreshAll(); await wait(1500); if (serial !== G.serial) { finishing = false; return; }
    const head = ["Player", "Outposts", "Citadels", "Awards", "Crown", "Stars"];
    const rows = S.seats.map((_, s) => { const o = E.countOf(S, s, "s"), c = E.countOf(S, s, "c"), aw = (S.roadHolder === s ? 2 : 0) + (S.wardenHolder === s ? 2 : 0), cr = S.played[s].sigil || 0;
      return { win: s === w, cells: [`<b style="color:${SEAT_CSS[s]}">${esc(seatName(s))}</b>`, o + " x 1", c + " x 2", aw ? "+" + aw + (S.roadHolder === s ? " Skyroad" : "") + (S.wardenHolder === s ? " Warden" : "") : "-", cr ? "+" + cr : "-", "<b>" + E.totalStars(S, s) + "</b>"] }; });
    const title = w < 0 ? "Game over" : won ? (humans.length > 1 ? esc(seatName(w)) + " wins!" : "You win!") : esc(seatName(w)) + " wins";
    const notes = ["Rounds played: " + S.round + ". Sevens rolled: " + S.stats.sevens + " of " + S.stats.rolls + " rolls.", "Session: you " + session.you + " - computers " + session.cpu];
    if (won && isHumanOnly()) { const n = ach.count; notes.push("Achievements earned: " + n + " of " + ach.total); }
    if (G.testDriven && G.noResult) { finishing = false; return; }
    try { ui.refs.banner.classList.remove("show"); } catch (e) {}
    const standings = S.seats.map((_, s) => ({ seat: s, name: seatName(s), color: SEAT_CSS[s], stars: E.totalStars(S, s), win: s === w }));
    const prevRot = orbit.autoRotate; if (won && !rmNow()) { orbit.autoRotate = true; orbit.autoRotateSpeed = 1.2; sfx.win && sfx.win(); }
    const id = await showPodium(kernel.parent, { kind: won ? "win" : "loss", title, text: S.winner >= 0 ? "Reached " + E.WIN + " stars on their own turn." : "", standings, head, rows, notes, buttons: [{ id: "again", label: "Play again", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Look at the board" }] }, { UI: UIm, reduceMotion: rmNow });
    orbit.autoRotate = prevRot;
    finishing = false; if (serial !== G.serial) return;
    if (id === "again") beginGame({ n: G.n, humans: G.humans, level: G.level }); else if (id === "new") goMenu();
  }

  // ── shell: title, pause, how to play ───────────────────────────────────────
  function startFromMenu(diffLabel) {
    const lv = LEVELS_UI.find((l) => E.LEVELS[l].label === diffLabel) || String(diffLabel || "").toLowerCase(); if (LEVELS_UI.includes(lv)) { prefs.level = lv; savePrefs(); }
    beginGame({});
  }
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent, title: content.title || "Aether Isles", tagline: content.tagline || "", music: null, onMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} },
      difficulties: LEVELS_UI.map((l) => E.LEVELS[l].label), defaultDifficulty: E.LEVELS[prefs.level].label,
      howTo: [
        { h: "GOAL", p: "Be the first to reach <b>" + E.WIN + " stars</b> on your own turn. Outposts are worth 1 star, citadels 2, and the Skyroad and Storm Warden awards 2 each. A secret Crown relic adds 1." },
        { h: "SETUP", p: "Each player places two outposts and two bridges. Your second outpost pays one card for each isle it touches." },
        { h: "YOUR TURN", p: "Roll the dice. Every isle with that number pays one card to each outpost on it (two for a citadel). Then build, trade, buy a relic, and end your turn." },
        { h: "THE STORM", p: "On a <b>7</b>, hands over " + E.HAND_LIMIT + " cards are halved. The roller then moves the Storm Spirit onto an isle (it stops paying) and either steals a card from a neighbour or pays one card to appease it and gain a free relic." },
        { h: "TRADING", p: "Trade 4 for 1 with the bank, or 3:1 and 2:1 at the skyports your outposts touch. You can also offer a swap to the others: they accept or decline, and you choose who to trade with." },
        { h: "TOOLS", p: "<b>Hint</b> (H) suggests a build. <b>Take back</b> (Z) undoes your last build or trade. Right-drag to orbit, scroll to zoom, <b>R</b> resets the view, <b>T</b> looks straight down. Space rolls and ends your turn. [ and ] step through the glowing spots, Enter places." },
      ],
      onPlay: (d) => startFromMenu(d),
      onPause: () => { paused = true; kernel.stop(); try { music.setMode("menu"); } catch (e) {} },
      onResume: () => { paused = false; kernel.start(); try { music.setMode("play"); music.start(); } catch (e) {} schedule(); },
    });
    installMenus({ UI: UIm, shell, E, prefs, savePrefs, LEVELS: LEVELS_UI, SKY_THEMES, SKY_ORDER, Themes, ach, content, sfx,
      seatCss: (i) => SEAT_CSS[i], readSave, resumeGame, applyTheme, reduceMotion: rmNow, round: () => Math.max(1, S ? S.round : 1),
      setMusicVolume: (v) => { try { music.setVolume(v); } catch (e) {} }, onPref: (k) => onPrefChange(k),
      restart: () => beginGame({ n: G.n, humans: G.humans, level: G.level }), quit: () => { goMenu(); } });
  }

  // ── the title-screen backdrop, then start the shell ─────────────────────────
  makeBackdrop(); orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35;
  if (shell) { shell.start(); if (shell.phase === "menu") shell.menu(); } else beginGame({});

  // ── F3 debug overlay ────────────────────────────────────────────────────────
  (function debugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => { if (!on) return; frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) { fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999; const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") + "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") + "\nglow " + (kernel.composer ? "on" : (G.slowGpu ? "off (slow device)" : "off")) + "\ngeometries " + (info ? info.memory.geometries : "?") + "  textures " + (info ? info.memory.textures : "?") + "\nround " + (S ? S.round : "-") + " phase " + phase + "\nengine " + (engine.usingWorker ? "worker" : "main thread"); } });
    window.addEventListener("keydown", (e) => { if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS ..."; } });
    window.__AETHER_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── test hooks ──────────────────────────────────────────────────────────────
  const achTrace = [];
  const idle = async (maxMs) => { const t0 = performance.now(); while ((busy || driving || thinkingSeat >= 0 || (phase === "playing" && !over && !humanActs() && S.phase !== "over" && !ui.hasModal())) && performance.now() - t0 < (maxMs || 20000)) await sleep(40); return !(busy || driving); };
  const rectOf = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height, r: r.right, b: r.bottom, vis: !!(r.width && r.height) && getComputedStyle(el).visibility !== "hidden" && parseFloat(getComputedStyle(el).opacity) > 0.05 && !el.classList.contains("cg-hidden") }; };
  const controller = {
    __test: {
      music: () => music.state(),
      start: (o) => { o = o || {}; if (shell) { shell.hide && shell.hide(); shell.phase = "playing"; } if (o.n) prefs.n = o.n; if (o.humans) prefs.humans = o.humans; if (o.level) prefs.level = o.level; FAST = !!o.fast; beginGame({ n: o.n, humans: o.humans, level: o.level, seed: o.seed, test: o.test !== false }); G.allowAchTest = false; return true; },
      state: () => (S ? { phase, sub: S.sub, cur: S.cur, sphase: S.phase, round: S.round, turn: S.turn, n: S.n, busy, driving, over, winner: S.winner, stars: S.seats.map((_, s) => E.totalStars(S, s)), pub: S.seats.map((_, s) => E.publicStars(S, s)), cards: S.hands.map((h) => E.total(h)), humanActs: humanActs() && !busy && !driving_ai(), modal: ui.hasModal(), mode: !busy && mode && { kind: mode.kind, type: mode.type, n: mode.ids.length, ids: mode.ids.slice() }, offer: S.offer, current: S.current.type, spirit: S.spirit, level: G.level, ctl: G.ctl.slice(), viewSeat, buildMode, trace: trace.length, pending: E.pending(S) } : { phase }),
      full: () => S && E.clone(S),
      legal: () => (S ? { settleSetup: E.legalSettleVerts(S, S.cur, true), settle: E.legalSettleVerts(S, S.cur, false), city: E.legalCityVerts(S, S.cur), road: E.legalRoadEdges(S, S.cur), pend: S.setup.pend } : null),
      act: async (mv) => { G.testDriven = true; mv.seat = mv.seat == null ? (S.cur) : mv.seat; const r = await doMove(mv, { human: true }); return r && (r.ok ? { ok: true } : r); },
      click: (id) => { const b = ui.root.querySelector(id); if (b) { b.click(); return true; } return false; },
      build: (id) => { onBuildButton(id); return true; },
      diceXY: () => { const r = rendererEl.getBoundingClientRect(), pr = (m) => { const v = m.position.clone().project(kernel.camera); return { x: r.left + (v.x * 0.5 + 0.5) * r.width, y: r.top + (-v.y * 0.5 + 0.5) * r.height }; }, a = pr(dice3d.dice[0]), c = pr(dice3d.dice[1]); return { x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, a, c }; }, dice: () => ({ vals: dice3d.values.slice(), rollable, vis: dice3d.group.visible }), diceHit: (x, y) => ({ mw: dice3d.dice[0].matrixWorld.elements.slice(12, 15), pos: dice3d.dice[0].position.toArray(), grp: dice3d.group.parent === scene, groups: dice3d.dice[0].geometry.groups.length, hit: rayHitsDice(x, y), rollable, vis: dice3d.group.visible, busy, paused, modal: ui.hasModal(), dragging: ui.dragging, phase }), spiritXY: () => spiritScreen(), hexOf: (cx, cy) => hexAtPoint(cx, cy),
      vertXY: (v) => screenOfVert(v), edgeXY: (e) => screenOfEdge(e), hexXY: (h) => screenOfHex(h),
      bubbleOk: () => { const ok = ui.refs.bubble.querySelector(".ok"); if (ok) { ok.click(); return true; } return false; },
      idle, sleep,
      autoHuman: async (maxMs) => { G.testDriven = true; G.autoPlay = true; schedule(); const t0 = performance.now(); while (phase === "playing" && !(S && S.phase === "over") && performance.now() - t0 < (maxMs || 120000)) { const q = (x) => ui.root.querySelector(x); const cb = q(".ai-curtain button"); if (cb) cb.click(); if (G.discardDlg) { const au = q("[data-auto]"); if (au) au.click(); const ok = q("[data-ok]"); if (ok && !ok.disabled) ok.click(); } else { const sk = q(".cg-card [data-skip]") || q(".cg-card [data-v=\"0\"]"); if (sk) sk.click(); } await sleep(60); } G.autoPlay = false; await sleep(50); return S && S.phase === "over"; },
      autoOff: () => { G.autoPlay = false; },
      forceDice: (x, y) => { G.testDriven = true; G.forceDice = [x, y]; return true; },
      toTurn: async (maxMs, pred) => { G.testDriven = true; G.stopAt = pred ? new Function("S", "E", "ctlOf", "return (" + pred + ")") && (() => new Function("S", "E", "ctlOf", "return (" + pred + ")")(S, E, ctlOf)) : () => S.phase === "turn" && ctlOf(S.cur) === "human" && S.sub === "pre"; G.autoPlay = true; schedule(); const t0 = performance.now(); while (G.autoPlay && phase === "playing" && S.phase !== "over" && performance.now() - t0 < (maxMs || 60000)) await sleep(40); G.autoPlay = false; G.stopAt = null; await idle(8000); return S.phase !== "over"; },
      give: (seat, hand) => { for (const r of RES_LIST) if (hand[r]) { const d = hand[r] - S.hands[seat][r]; S.hands[seat][r] += d; S.bank[r] -= d; } refreshAll(); return E.clone(S.hands[seat]); },
      fast: (b) => { FAST = !!b; return FAST; },
      hint: showHint, undo, resign: () => doMove({ t: "resign", seat: viewSeat }, { human: true }), costs: costsModal,
      setTheme: (k) => applyTheme(k, false), setLayout: () => { setLayoutClass(); resetCamera(); },
      menu: () => goMenu(), pause: () => { if (shell && shell.pause) shell.pause(); },
      view: (s) => { viewSeat = s; refreshAll(); },
      layoutMode: () => layoutMode,
      rects: () => { const R = ui.refs, out = {}; for (const k of ["status", "side", "tools", "bottom", "hand", "relics", "bar", "dice", "banner", "toast", "center", "help"]) out[k] = rectOf(R[k]); out.canvas = rectOf(rendererEl); out.vw = innerWidth; out.vh = innerHeight; out.buttons = [...ui.root.querySelectorAll(".ai-bar .ai-b")].map((b) => Object.assign({ id: b.dataset.b }, rectOf(b))); out.slots = [...ui.root.querySelectorAll(".ai-card")].map((b) => Object.assign({ res: b.dataset.res }, rectOf(b))); out.players = [...ui.root.querySelectorAll(".cg-player")].map((b) => rectOf(b)); const md = ui.root.querySelector(".cg-card"); out.modal = rectOf(md); return out; },
      boardFit: () => { const m = pickMode(), mg = viewMargins, pts = boardPoints(), v = new THREE.Vector3(), r = rendererEl.getBoundingClientRect(); let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const p of pts) { v.copy(p).project(kernel.camera); const px = r.left + (v.x * 0.5 + 0.5) * r.width, py = r.top + (-v.y * 0.5 + 0.5) * r.height; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } return { x0, x1, y0, y1, w: r.width, h: r.height, margins: mg, mode: m }; },
      sfxLog: () => (sfx.log || []).slice(), meshes: () => { let n = 0, tris = 0; scene.traverse((o) => { if (o.isMesh || o.isInstancedMesh) n++; }); return { meshes: n, calls: kernel.renderer.info.render.calls, tris: kernel.renderer.info.render.triangles }; },
      fps: () => window.__AETHER_DEBUG__.fps(), engineMode: () => (engine.usingWorker ? "worker" : "other"),
      ach: {
        list: () => ach.list(), has: (slug) => ach.has(slug), count: () => ach.count, signedIn: () => ach.signedIn,
        unlock: (slug) => { const ok = G.allowAchTest ? ach.unlock(slug) : false; achTrace.push({ slug, blocked: !G.allowAchTest, ok, via: "test" }); return ok; },
        trace: () => achTrace.slice(), allow: (b) => { G.allowAchTest = !!b; return G.allowAchTest; }, enable: (b) => { G.allowAchTest = !!b; return G.allowAchTest; }, allowTest: (b) => { G.allowAchTest = !!b; return G.allowAchTest; },
        counters: () => ({ games_played: ach.get("games_played"), wins: ach.get("wins") }), openPanel: () => ach.openPanel(),
      },
    },
  };
  return controller;
});
