/**
 * FFG runtime — 3d/ffg_chess3d.js  (ES module)
 * WARBOARD CHESS — a regular 3D chess game on the ffg_kernel_3d substrate.
 *
 *  - STANDARD orientation: White starts at the bottom, the a-file is on the LEFT of
 *    White's view and h1 is a light square (see cell()). The board used to be a mirror
 *    image (a-file on the right) because the camera looked down +z with x pointing left.
 *  - rank/file COORDINATES on all four edges; the glyphs lie flat on the frame and are
 *    re-yawed every frame so they always read upright for wherever the camera is.
 *  - VIEW controls: rotate 90° either way, flip to the other side, free orbit (right-
 *    drag), keyboard Q / E / R. The camera orbits the board centre and eases to rest.
 *  - Play as WHITE, BLACK or RANDOM; the view starts behind whichever side you play.
 *  - BOARD THEMES (chess_themes.js): 8 palettes incl. wood / marble / stone textures,
 *    switchable live from the menu or the in-game palette button; remembered.
 *  - Strong AI in a Web Worker (sim/chess_engine*.js) across six levels, with a safe
 *    in-thread fallback so the computer always moves (chess_engine_client.js).
 *  - Pieces: ornate Meshy figural set (assets/pieces/*.glb) with the procedural Staunton
 *    set as fallback. Moves lift/glide/settle, captures charge + strike + topple the
 *    victim, castling slides both, promotion rises and flashes, mate topples the king.
 *  - Standard-app features: legal-move dots, last-move + check highlights, promotion
 *    picker, captured pieces + material, move list + PGN, take back, hint, resign.
 *
 * Rules authority is sim/chess.js (ChessGame); this file is view + flow only.
 * Registers genre "chess3d". Online (move-relay) play is unchanged apart from the view.
 */
import * as THREE from "three";
import { createGameMusic } from "./ffg_boardmusic.js";
const _V = new URL(import.meta.url).search;
await import("../sim/chess.js" + _V);                 // sets window.FFG.sim.Chess
const { register3d } = await import("./ffg_kernel_3d.js" + _V);
const Themes = await import("./chess_themes.js" + _V);
const { createChessUI } = await import("./chess_ui.js" + _V);
const { createEngineClient } = await import("./chess_engine_client.js" + _V);
const { createChessSfx } = await import("./chess_sfx.js" + _V);
const { createChessClock } = await import("./chess_clock.js" + _V);
const { createAchievements } = await import("./ffg_achievements.js" + _V);
const { ACH_DEFS } = await import("./warboard_chess_achievements.js" + _V);
const { BOARD_THEMES, BOARD_THEME_ORDER, DEFAULT_BOARD_THEME } = Themes;

const T = 3.0;                 // world units per board square
const BOARD_N = 8;

// Level ladder shown in the menu. `id` is the engine level key (sim/chess_engine.js). `elo` is a ROUGH strength
// estimate, measured by playing each level against Stockfish's limited-strength mode (10-game brackets, short
// move times — so treat it as +-150 on Stockfish's scale, not a FIDE rating); Grandmaster is full strength and its
// bracket was never completed, so it shows no number. `think` is a minimum on-screen think time (ms) so a fast
// reply doesn't feel instant/robotic.
const LEVELS_UI = [
  { id: "novice",       label: "Novice",       elo: 600,  think: 650 },
  { id: "intermediate", label: "Intermediate", elo: 1000, think: 700 },
  { id: "advanced",     label: "Advanced",     elo: 1500, think: 800 },
  { id: "expert",       label: "Expert",       elo: 2100, think: 900 },
  { id: "master",       label: "Master",       elo: 2400, think: 900 },
  { id: "grandmaster",  label: "Grandmaster",  elo: null, think: 600 },
];
const levelStrength = (lv) => (lv.elo ? "≈ " + lv.elo : "Full strength");
const PREF_KEY = "ffg_chess_prefs";
const ONLINE_MINUTES = 10;   // every online game: 10:00 per player for the whole game

// shade a hex colour toward white (f>0) or black (f<0)
function shade(hex, f) {
  let r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  else { r *= (1 + f); g *= (1 + f); b *= (1 + f); }
  const c = (v) => Math.max(0, Math.min(255, v | 0));
  return (c(r) << 16) | (c(g) << 8) | c(b);
}

// ── Room environment: the warm dark "grand parlour" the board sits in ─────────
const ENV = {
  name: "Grand Parlour",
  sky: ["#2a1f15", "#1c140d", "#120c07", "#0c0805"],
  light: { key: 0xffe9c4, keyI: 2.4, hemiSky: 0x6a5844, hemiGround: 0x241a12, hemiI: 0.7, ambI: 0.34 },
  fog: 0x120c07, fogD: 0.0042, ibl: 0.4, exposure: 1.06,
  accent: 0xd8b348,
};

// a tall vertical sky CanvasTexture from a 4-stop gradient (also feeds IBL)
function makeSkyTexture(stops) {
  const c = document.createElement("canvas"); c.width = 16; c.height = 256;
  const g = c.getContext("2d");
  const grd = g.createLinearGradient(0, 0, 0, 256);
  grd.addColorStop(0.00, stops[0]);
  grd.addColorStop(0.45, stops[1]);
  grd.addColorStop(0.80, stops[2]);
  grd.addColorStop(1.00, stops[3]);
  g.fillStyle = grd; g.fillRect(0, 0, 16, 256);
  const tex = new THREE.CanvasTexture(c);
  if (THREE.SRGBColorSpace) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
function loadPrefs() {
  const d = { boardTheme: DEFAULT_BOARD_THEME, side: "w", level: "intermediate", minutes: 10, coords: true, hints: true, autoQueen: false };
  try { return Object.assign(d, JSON.parse(localStorage.getItem(PREF_KEY) || "{}")); } catch (e) { return d; }
}
const ease = {
  smooth: (x) => x * x * (3 - 2 * x),
  out: (x) => 1 - (1 - x) * (1 - x),
  outCubic: (x) => 1 - Math.pow(1 - x, 3),
  in: (x) => x * x,
};

register3d("chess3d", async (kernel, content) => {
  const scene = kernel.scene;
  const Chess = window.FFG.sim.Chess;
  const H = window.FFG.sim.ChessHelpers;
  const chessMusic = createGameMusic("chess", () => { try { return shell ? shell.musicVolume : 0.3; } catch (e) { return 0.3; } });   // its own tactical menu + play music
  chessMusic.setMode("menu"); try { chessMusic.armOnGesture(); } catch (e) {}
  const S = createChessSfx();                    // procedural wood/clack sound effects
  const { fileOf, rankOf, algebraic } = H;
  const prefs = loadPrefs();
  // ── achievements (signed-in players; guests keep them on this device until they sign in) ──
  // Only the human's own play counts: AI / opponent moves never award, and test-driven or auto-played moves
  // award nothing unless a test explicitly enables it (__test.ach.enable).
  const ach = createAchievements({ game: "warboard-chess", defs: ACH_DEFS });
  let testDriven = false, achTest = false, autoMove = false;
  const award = (slug) => { if (testDriven && !achTest) return false; return ach.unlock(slug); };
  let usedHelp = false;         // Take back or Hint used in the current game
  let wonSerial = -1;           // gameSerial of the game whose win has already been counted
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) {} };
  if (!BOARD_THEMES[prefs.boardTheme]) prefs.boardTheme = DEFAULT_BOARD_THEME;
  let boardThemeKey = prefs.boardTheme;
  const theme = ENV;

  // ── world <-> square mapping ──────────────────────────────────────────────
  // x = file (a..h left->right), z runs from White's side (+z, near the default camera)
  // to Black's side (-z). A camera at +z looking toward the origin has +x on its right,
  // so a1 lands bottom-LEFT and the a-file reads left->right — standard orientation.
  const W = BOARD_N * T, Hd = BOARD_N * T;
  const cell = (x, y) => new THREE.Vector3((x + 0.5) * T - W / 2, 0, Hd / 2 - (y + 0.5) * T);
  function squareAt(px, pz) {
    const x = Math.floor((px + W / 2) / T), y = Math.floor((Hd / 2 - pz) / T);
    return (x >= 0 && y >= 0 && x < BOARD_N && y < BOARD_N) ? { x, y } : null;
  }
  const sqIdx = (x, y) => y * 8 + x;

  // ── sky + lighting + IBL ──────────────────────────────────────────────────
  scene.background = makeSkyTexture(theme.sky);
  if (kernel.setEnvironment) kernel.setEnvironment(scene.background, theme.ibl);
  scene.fog = new THREE.FogExp2(theme.fog, theme.fogD);
  // recolour the kernel's existing sun + add fill/hemi/ambient once (never ADD a runtime
  // light per-move — shader recompiles freeze the game). Rig sits on White's side.
  if (kernel.sun) { kernel.sun.color = new THREE.Color(theme.light.key); kernel.sun.intensity = theme.light.keyI * 0.72; kernel.sun.position.set(-W * 0.45, Hd * 1.1, Hd * 0.35); }
  scene.add(new THREE.HemisphereLight(theme.light.hemiSky, theme.light.hemiGround, theme.light.hemiI * 0.72));
  scene.add(new THREE.AmbientLight(0xffffff, theme.light.ambI * 0.62));
  kernel.renderer.toneMappingExposure = theme.exposure * 0.98;
  // SSAO was ~2/3 of frame cost — off; keep cinematic bloom + SMAA (cheap).
  if (kernel.enableBloom) kernel.enableBloom({ strength: 0.26, radius: 0.6, threshold: 0.88, ssao: false, gtao: false, smaa: true });
  // warm overhead spotlight pooling on the board + cool back-rim — the casino-table look
  { const spot = new THREE.SpotLight(0xfff1d6, 5.0, 0, Math.PI * 0.34, 0.58, 1.0); spot.position.set(0, W * 1.45, -2); spot.target.position.set(0, 0, 0); scene.add(spot.target); scene.add(spot); }
  { const rim = new THREE.DirectionalLight(0xbfd2ff, 0.5); rim.position.set(W * 0.4, W * 0.85, Hd * 0.6); scene.add(rim); }
  try {   // distant horizon ring so the room has a far wall; recedes into the fog
    const horizon = new THREE.Mesh(
      new THREE.CylinderGeometry(W * 5, W * 5, Hd * 2.2, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(theme.sky[2]), side: THREE.BackSide, fog: true }));
    horizon.position.y = Hd * 0.4; scene.add(horizon);
  } catch (e) {}

  // ── board ───────────────────────────────────────────────────────────────────
  const FT = 0.16; // top of the plinth
  const TOP = FT + 0.24;   // top of the playing surface: tiles are 0.36 tall centred at FT+0.06, so everything that must be SEEN sits here or above
  const PIECE_Y = TOP;
  let groundPlane = null;
  const squareMeshes = {}; // "x,y" -> mesh
  const boardMats = {};    // plinth / frame / felt / trim — recoloured by applyBoardTheme()
  const labelMeshes = [];
  const WHITE_TEX = (() => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; })();

  function buildBoard() {
    const bt = BOARD_THEMES[boardThemeKey];
    boardMats.plinth = new THREE.MeshStandardMaterial({ color: shade(bt.frame, -0.2), roughness: 0.7, metalness: 0.15, envMapIntensity: 1.0 });
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(W + T * 1.1, T * 0.5, Hd + T * 1.1), boardMats.plinth);
    plinth.position.set(0, -T * 0.25 + FT, 0); plinth.receiveShadow = true; scene.add(plinth);
    boardMats.frame = new THREE.MeshStandardMaterial({ color: bt.frame, roughness: 0.6, metalness: 0.2, envMapIntensity: 0.5 });
    const frame = new THREE.Mesh(new THREE.BoxGeometry(W + T * 0.4, T * 0.12, Hd + T * 0.4), boardMats.frame);
    frame.position.set(0, FT - 0.22, 0); frame.receiveShadow = true; scene.add(frame);
    // the board sits on a spotlit felt table over a dark floor
    boardMats.felt = new THREE.MeshStandardMaterial({ color: bt.felt, roughness: 0.86, metalness: 0.0, envMapIntensity: 0.25 });
    const felt = new THREE.Mesh(new THREE.BoxGeometry(W * 1.75, 0.5, Hd * 1.75), boardMats.felt);
    felt.position.set(0, FT - 1.6, 0); felt.receiveShadow = true; scene.add(felt);
    const cfloor = new THREE.Mesh(new THREE.PlaneGeometry(W * 6, Hd * 6), new THREE.MeshStandardMaterial({ color: 0x241811, roughness: 0.9 }));
    cfloor.rotation.x = -Math.PI / 2; cfloor.position.set(0, FT - 2.0, 0); cfloor.receiveShadow = true; scene.add(cfloor);
    // inlaid trim framing the playing surface
    boardMats.trim = new THREE.MeshStandardMaterial({ color: bt.trim, roughness: 0.26, metalness: 0.92, envMapIntensity: 1.1 });
    const gw = W + 0.5, gd = Hd + 0.5, gt = 0.24;
    for (const [bw, bd, bx, bz] of [[gw, gt, 0, gd / 2], [gw, gt, 0, -gd / 2], [gt, gd + gt, gw / 2, 0], [gt, gd + gt, -gw / 2, 0]]) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(bw, 0.1, bd), boardMats.trim); bar.position.set(bx, FT + 0.08, bz); bar.castShadow = true; scene.add(bar);
    }

    // 64 square tiles. Colours/textures are applied by applyBoardTheme(); every square
    // ALWAYS has a map (a 1px white one for flat themes) so switching theme never changes
    // the shader program (no recompile hitch). a1 (0,0) is DARK, h1 is light — standard.
    const geo = new THREE.BoxGeometry(T * 0.98, T * 0.12, T * 0.98);
    for (let y = 0; y < BOARD_N; y++) {
      for (let x = 0; x < BOARD_N; x++) {
        const isLight = (x + y) % 2 === 1;
        const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: WHITE_TEX, emissive: 0x000000, emissiveMap: WHITE_TEX, roughness: 0.6, metalness: 0.0, envMapIntensity: 0.3 });
        const m = new THREE.Mesh(geo, mat);
        const w = cell(x, y);
        m.position.set(w.x, FT + 0.06, w.z);
        m.receiveShadow = true;
        m.userData = { sqx: x, sqy: y, isLight, baseColor: new THREE.Color(), baseEm: new THREE.Color(), baseEmI: 1, map: WHITE_TEX };
        scene.add(m); squareMeshes[x + "," + y] = m;
      }
    }
    // invisible ground plane for raycasting clicks -> square
    groundPlane = new THREE.Mesh(new THREE.PlaneGeometry(W, Hd), new THREE.MeshBasicMaterial({ visible: false }));
    groundPlane.rotation.x = -Math.PI / 2; groundPlane.position.set(0, TOP, 0); scene.add(groundPlane);

    buildLabels(bt);
    applyBoardTheme(boardThemeKey, false);
  }

  // rank/file glyphs on all four edges. Flat on the frame; rotation.y is re-set every
  // frame to the camera azimuth so the text always reads upright for the viewer.
  function buildLabels(bt) {
    const files = "abcdefgh", ranks = "12345678", off = W / 2 + 0.98, size = 0.95;
    const geo = new THREE.PlaneGeometry(size, size), texs = {};
    const add = (ch, x, z) => {
      const tex = texs[ch] || (texs[ch] = Themes.labelTexture(ch));
      const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, color: bt.label });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.order = "YXZ"; mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, FT + 0.04, z); mesh.renderOrder = 2;
      scene.add(mesh); labelMeshes.push(mesh);
    };
    for (let f = 0; f < 8; f++) { const x = cell(f, 0).x; add(files[f], x, off); add(files[f], x, -off); }
    for (let r = 0; r < 8; r++) { const z = cell(0, r).z; add(ranks[r], off, z); add(ranks[r], -off, z); }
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
      // emissive self-tint is proportional to the albedo (emissiveMap = the same map), so
      // squares keep their contrast under any lighting without washing out to grey
      if (tex) { u.map = tex[(u.sqx * 7 + u.sqy * 13) % tex.length]; u.baseColor.setHex(0xffffff); u.baseEm.setRGB(u.isLight ? 0.12 : 0.16, u.isLight ? 0.12 : 0.16, u.isLight ? 0.12 : 0.16); }
      else { u.map = WHITE_TEX; u.baseColor.setHex(baseHex); u.baseEm.setHex(baseHex).multiplyScalar(u.isLight ? 0.10 : 0.14); }
      u.baseEmI = 1; mat.map = u.map;
      mat.roughness = bt.rough; mat.envMapIntensity = bt.env;
      resetSquare(m);
    }
    boardMats.plinth.color.setHex(shade(bt.frame, -0.2));
    boardMats.frame.color.setHex(bt.frame);
    boardMats.felt.color.setHex(bt.felt);
    boardMats.trim.color.setHex(bt.trim);
    for (const l of labelMeshes) l.material.color.setHex(bt.label);
    if (ui) { ui.setAccent(bt.trim); ui.selectTheme(key); }
    if (persist) { prefs.boardTheme = key; savePrefs(); }
    if (sim) refreshFX();
  }

  // ── PROCEDURAL classic (Staunton) chess set — fallback if a GLB fails to load ──
  const PIECE_MAT = {
    w: new THREE.MeshStandardMaterial({ color: 0xf1e8d0, roughness: 0.42, metalness: 0.06, envMapIntensity: 0.9, emissive: 0xd0c6a8, emissiveIntensity: 0.52 }),
    b: new THREE.MeshStandardMaterial({ color: 0x2a2932, roughness: 0.38, metalness: 0.14, envMapIntensity: 0.7, emissive: 0x2a2a34, emissiveIntensity: 0.5 }),
  };
  const PIECE_H = { P: 1.06, N: 1.28, B: 1.46, R: 1.12, Q: 1.70, K: 1.86 };   // heights in units of T
  // normalized silhouettes [radiusFrac, heightFrac]; r in base-radius units, y in piece-height units
  const PIECE_PROF = {
    P: [[0,0],[0.42,0],[0.42,0.05],[0.30,0.10],[0.22,0.15],[0.20,0.19],[0.27,0.23],[0.19,0.27],[0.13,0.34],[0.115,0.50],[0.21,0.56],[0.15,0.61],[0.235,0.71],[0.20,0.81],[0.11,0.91],[0,0.97]],
    R: [[0,0],[0.46,0],[0.46,0.06],[0.33,0.11],[0.27,0.16],[0.25,0.20],[0.31,0.24],[0.25,0.28],[0.25,0.32],[0.27,0.66],[0.35,0.70],[0.35,0.82],[0.30,0.84],[0.30,0.92],[0,0.92]],
    B: [[0,0],[0.43,0],[0.43,0.05],[0.31,0.10],[0.22,0.15],[0.20,0.19],[0.26,0.23],[0.19,0.27],[0.13,0.35],[0.12,0.44],[0.23,0.56],[0.24,0.64],[0.16,0.74],[0.185,0.78],[0.12,0.82],[0.165,0.88],[0.09,0.95],[0,0.99]],
    Q: [[0,0],[0.47,0],[0.47,0.06],[0.34,0.11],[0.25,0.17],[0.22,0.21],[0.29,0.25],[0.20,0.29],[0.15,0.37],[0.13,0.57],[0.22,0.67],[0.24,0.73],[0.18,0.82],[0.26,0.86],[0.24,0.90],[0,0.90]],
    K: [[0,0],[0.48,0],[0.48,0.06],[0.35,0.11],[0.26,0.17],[0.23,0.21],[0.30,0.25],[0.21,0.29],[0.16,0.37],[0.14,0.60],[0.23,0.72],[0.25,0.78],[0.19,0.86],[0.25,0.89],[0.23,0.92],[0,0.92]],
    N: [[0,0],[0.45,0],[0.45,0.06],[0.32,0.11],[0.26,0.16],[0.24,0.20],[0.30,0.24],[0.24,0.28],[0.22,0.33]],   // knight = base only; horse head added separately
  };
  function _latheMesh(prof, mat) {
    const pts = prof.map((p) => new THREE.Vector2(Math.max(0.0001, p[0]), p[1]));
    const g = new THREE.LatheGeometry(pts, 44); g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; return m;
  }
  function _knightHead(mat, H) {
    // stylized horse head+neck silhouette in x(forward)-y(up), extruded along z
    const s = new THREE.Shape();
    const P = [[0.06,0.00],[0.10,0.20],[0.06,0.34],[0.30,0.40],[0.36,0.50],[0.30,0.56],[0.22,0.60],[0.18,0.70],[0.24,0.83],[0.14,0.74],[0.08,0.87],[0.00,0.72],[-0.10,0.50],[-0.16,0.24],[-0.10,0.00]];
    s.moveTo(P[0][0], P[0][1]); for (let i = 1; i < P.length; i++) s.lineTo(P[i][0], P[i][1]); s.closePath();
    const depth = 0.30;
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 2, steps: 1 });
    geo.translate(0, 0, -depth / 2); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true;
    const k = (0.70 * H) / 0.87;                 // shape y-range ~0.87 -> occupy top 0.70 of the piece
    m.scale.setScalar(k); m.position.set(-0.02 * T, 0.30 * H, 0);
    return m;
  }
  function buildProceduralPiece(type, side) {
    const mat = PIECE_MAT[side] || PIECE_MAT.w;
    const grp = new THREE.Group();
    const H = (PIECE_H[type] || 1) * T, R = T * 0.44;
    const prof = (PIECE_PROF[type] || PIECE_PROF.P).map((p) => [p[0] * R, p[1] * H]);
    grp.add(_latheMesh(prof, mat));
    if (type === "R") {                          // castle crenellations
      const merl = 8, rr = 0.24 * R, ry = 0.88 * H;
      for (let i = 0; i < merl; i += 2) { const a = (i / merl) * Math.PI * 2; const b = new THREE.Mesh(new THREE.BoxGeometry(0.13 * R, 0.10 * H, 0.13 * R), mat); b.position.set(Math.cos(a) * rr, ry, Math.sin(a) * rr); b.castShadow = true; grp.add(b); }
    } else if (type === "B") {                   // mitre finial
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.09 * R, 16, 12), mat); ball.position.y = 1.0 * H; ball.castShadow = true; grp.add(ball);
    } else if (type === "Q") {                    // coronet points + center jewel
      const pts = 7, rr = 0.20 * R, ry = 0.90 * H;
      for (let i = 0; i < pts; i++) { const a = (i / pts) * Math.PI * 2; const sp = new THREE.Mesh(new THREE.SphereGeometry(0.07 * R, 12, 10), mat); sp.position.set(Math.cos(a) * rr, ry, Math.sin(a) * rr); sp.castShadow = true; grp.add(sp); }
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.10 * R, 16, 12), mat); top.position.y = 0.97 * H; top.castShadow = true; grp.add(top);
    } else if (type === "K") {                    // surmounting cross
      const arm = 0.10 * R, up = new THREE.Mesh(new THREE.BoxGeometry(arm, 0.22 * H, arm), mat); up.position.y = 1.02 * H; up.castShadow = true; grp.add(up);
      const cross = new THREE.Mesh(new THREE.BoxGeometry(0.24 * R, arm, arm), mat); cross.position.y = 1.05 * H; cross.castShadow = true; grp.add(cross);
    } else if (type === "N") {                    // sculpted horse head
      grp.add(_knightHead(mat, H));
    }
    grp.userData.pieceH = H;
    return grp;
  }

  // ── ornate 3D piece models (Meshy image-to-3d, ~0.5MB each) + procedural fallback ──
  const PIECE_GLB = {};
  let _modelsPromise = null;
  function loadPieceModels() {
    if (_modelsPromise) return _modelsPromise;
    const names = { P: "pawn", N: "knight", B: "bishop", R: "rook", Q: "queen", K: "king" };
    const base = new URL("../../assets/pieces/", import.meta.url).href;
    _modelsPromise = Promise.all(Object.entries(names).map(([t, name]) =>
      kernel.loader.loadAsync(base + name + ".glb")
        .then((gltf) => { PIECE_GLB[t] = gltf.scene; })
        .catch((e) => { console.warn("[chess] piece model " + name + " failed, using procedural:", e && e.message); })));
    return _modelsPromise;
  }
  function buildChessPiece(type, side) {
    const src = PIECE_GLB[type];
    if (!src) return buildProceduralPiece(type, side);   // fallback if a model failed to load
    const inner = src.clone(true);
    let box = new THREE.Box3().setFromObject(inner);
    const H = (PIECE_H[type] || 1) * T, sy = Math.max(1e-4, box.getSize(new THREE.Vector3()).y);
    inner.scale.setScalar(H / sy); inner.updateMatrixWorld(true);
    box = new THREE.Box3().setFromObject(inner);
    const c = box.getCenter(new THREE.Vector3());
    inner.position.set(-c.x, -box.min.y, -c.z);          // centre x/z, base at local y=0
    const dark = side === "b";
    inner.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true; o.material = o.material.clone(); o.material.envMapIntensity = 0.85;
      if (dark) { o.material.map = null; o.material.color = new THREE.Color(0x2b2531); o.material.metalness = 0.18; o.material.roughness = 0.42; if (o.material.emissive) o.material.emissive.setHex(0x070608); }
    });
    const grp = new THREE.Group(); grp.add(inner); grp.userData.pieceH = H; grp.userData.glb = true;
    return grp;
  }

  // ── piece views ──────────────────────────────────────────────────────────────
  // pieceViews keyed by a stable piece id (one per starting piece, carried through moves).
  const pieceViews = {};        // id -> view
  let nextPieceId = 1;
  const squareToId = {};        // "x,y" -> piece id currently on that square

  function makePieceView(side, type, x, y) {
    const id = nextPieceId++;
    const g = new THREE.Group();
    const w = cell(x, y);
    g.position.set(w.x, 0, w.z);
    g.userData.pid = id;
    // base ring (team colour; also pulses red on a checked king)
    const ringMat = new THREE.MeshStandardMaterial({ color: COL.sel, emissive: COL.sel, emissiveIntensity: 1.0, roughness: 0.4, transparent: true, opacity: 0.95 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(T * 0.40, T * 0.03, 10, 40), ringMat);
    ring.rotation.x = Math.PI / 2; ring.position.y = TOP + 0.04; ring.visible = false; g.add(ring);
    const piece = buildChessPiece(type, side);
    piece.position.y = PIECE_Y;
    g.add(piece);
    scene.add(g);
    const view = { id, group: g, piece, ring, side, type, dead: false, x, y, sel: false, liftY: 0 };
    pieceViews[id] = view;
    faceForward(view);
    return view;
  }
  // only the KNIGHT visibly faces a direction. White sits on +z and faces -z (toward Black).
  // GLB knight's native forward is -x; procedural head's muzzle is +x; other GLBs face +z.
  function faceForward(v) {
    if (!v.piece) return;
    if (v.piece.userData.glb) { v.piece.rotation.y = (v.side === "w" ? Math.PI : 0) + (v.type === "N" ? Math.PI / 2 : 0); }
    else { v.piece.rotation.y = (v.type === "N") ? (v.side === "w" ? Math.PI / 2 : -Math.PI / 2) : 0; }
  }
  function swapPieceModel(v, newType) {   // promotion: new model in the same view (id + group stay)
    v.group.remove(v.piece);
    v.piece = buildChessPiece(newType, v.side);
    v.piece.position.y = PIECE_Y + v.liftY;
    v.group.add(v.piece);
    v.type = newType; faceForward(v);
  }
  function clearViews() {
    for (const id in pieceViews) scene.remove(pieceViews[id].group);
    for (const k in pieceViews) delete pieceViews[k];
    for (const k in squareToId) delete squareToId[k];
  }
  function spawnViewsFromSim() {
    for (let s = 0; s < 64; s++) {
      const p = sim.get(s); if (!p) continue;
      const x = fileOf(s), y = rankOf(s);
      const v = makePieceView(p[0], p[1], x, y); squareToId[x + "," + y] = v.id;
    }
  }

  // ── game state ────────────────────────────────────────────────────────────────
  let sim = null;
  let ui = null;
  let selected = null;          // selected piece id
  let legalForSel = [];         // detailed legal moves for the selected piece
  let busy = false;             // true while a move animation is playing
  let thinking = false;         // AI search in flight
  let aiToken = 0;              // bumps to invalidate an in-flight AI search (take back / new game)
  let phase = "menu";           // menu | loading | playing | ended
  let playerSide = (content.playerSide === "b") ? "b" : "w";
  let aiSide = playerSide === "w" ? "b" : "w";
  let aiLevel = LEVELS_UI.find((l) => l.id === prefs.level) || LEVELS_UI[1];
  function setAIDifficulty(d) {
    const key = String(d || "intermediate").toLowerCase();
    aiLevel = LEVELS_UI.find((l) => l.id === key) || LEVELS_UI[1];
    prefs.level = aiLevel.id; savePrefs();
  }
  let netMode = false;          // true once PLAY ONLINE starts a networked match
  let online = null;            // OnlineController
  let _onlineApi = null;
  let myProfile = null, oppProfile = null, matchNonce = null, _ratings = null;
  let moveLog = [];
  let suppressAI = false;       // test-only: doMove won't auto-fire the AI reply

  // ── chess clock ───────────────────────────────────────────────────────────────
  // Each player has a bank of time for the WHOLE game (default 10:00; online is always 10:00). Only the
  // side to move runs. It stops the instant a move is made (a move IS the end of the turn) and the
  // opponent's clock starts once that move has finished animating. Reaching 0 loses on time.
  let gameSerial = 0, gameResult = null, clockPausedByMenu = false;
  const clock = createChessClock({
    onTick: (s) => { if (ui) ui.setClocks({ enabled: s.enabled, w: s.w, b: s.b, running: s.running, youSide: playerSide }); },
    onFlag: (side) => onFlag(side),
  });
  function startTurnClock() {
    if (!clock.enabled || phase !== "playing" || !sim) return;
    clock.start(sim.turn);
    if (clockPausedByMenu) clock.pause();
  }
  // FIDE: if the side that is NOT out of time could never checkmate, the game is a draw, not a win
  function canMate(side) {
    let minors = 0;
    for (let s = 0; s < 64; s++) {
      const p = sim.get(s); if (!p || p[0] !== side) continue;
      if (p[1] === "P" || p[1] === "R" || p[1] === "Q") return true;
      if (p[1] === "N" || p[1] === "B") minors++;
    }
    return minors >= 2;
  }
  function onFlag(side) {
    if (phase !== "playing" || !sim) return;
    if (netMode && side !== playerSide) {
      // my local copy of THEIR clock hit zero: it can run a little ahead of theirs (network + animation),
      // so give their own `flag` message a grace period before awarding myself the win
      const serial = gameSerial;
      setTimeout(() => { if (serial === gameSerial && phase === "playing" && sim && sim.turn === side) timeForfeit(side); }, 6000);
      return;
    }
    timeForfeit(side);
  }
  function timeForfeit(side) {
    if (phase !== "playing" || !sim) return;
    phase = "ended"; awaitingPromo = false; clock.stop(); aiToken++; engine.cancel(); thinking = false; clearInteraction(); ui.closeModal();
    const winner = side === "w" ? "b" : "w", youWon = winner === playerSide, draw = !canMate(winner);
    if (youWon && !draw) achWin("time");
    gameResult = draw ? "1/2-1/2" : (winner === "w" ? "1-0" : "0-1");
    if (netMode && online) {
      if (side === playerSide) { try { online.sendRaw("flag", { side }); } catch (e) {} }   // tell the opponent (they would otherwise wait out the grace period)
      try { online.finish(); } catch (e) {}
      try { reportOnlineResult(draw ? "draw" : (winner === "w" ? "white" : "black")); } catch (e) {}
    }
    banner(draw ? "TIME — DRAW" : "OUT OF TIME", draw ? 0xe6c565 : (youWon ? 0x58d68d : 0xff6b57), 2200);
    S.end(draw || youWon);
    refreshUI();
    const who = side === playerSide ? "You ran out of time." : "The " + (netMode ? "opponent" : "computer") + "'s clock ran out.";
    setTimeout(() => {
      if (phase !== "ended") return;
      if (draw) endScreen("draw", "Draw", who + " " + (winner === playerSide ? "You" : "They") + " don't have enough material left to checkmate.");
      else endScreen(youWon ? "win" : "loss", youWon ? "Time out — you win" : "Time out — you lose", who);
    }, 1200);
  }

  const sfx = (name, vol) => { const u = content.sfx && content.sfx[name]; if (u) kernel.playSound(u, vol == null ? 0.55 : vol); };

  // ── AI engine (worker) ──────────────────────────────────────────────────────
  const engine = createEngineClient({
    simBase: new URL("../sim/", import.meta.url).href,
    query: _V,
    fallback: (o) => inThreadSearch(o),
  });
  let _inThread = null;
  // Fallback #1: the same engine on the main thread (briefly blocks the UI, but still
  // strong). Fallback #2: the legacy negamax inside sim/chess.js. The AI must always move.
  async function inThreadSearch(o) {
    try {
      if (!_inThread) {
        if (!(window.FFG.sim && window.FFG.sim.ChessEngine)) {
          await new Promise((res, rej) => { const s = document.createElement("script"); s.src = new URL("../sim/chess_engine.js", import.meta.url).href + _V; s.onload = res; s.onerror = rej; document.head.appendChild(s); });
        }
        _inThread = window.FFG.sim.ChessEngine.createEngine({ hashMB: 8 });
      }
      _inThread.setPosition(o.moves);
      const r = _inThread.search({ level: o.level, movetime: Math.min(o.movetime || 1200, 1200) });
      if (r && r.from >= 0) return r;
    } catch (e) { console.warn("[chess] in-thread engine failed, using legacy search:", e && e.message); }
    return legacySearch();
  }
  function legacySearch() {
    const depthFor = { novice: 1, intermediate: 2, advanced: 2, expert: 3, master: 3, grandmaster: 3 };
    const depth = depthFor[aiLevel.id] || 2;
    const side = sim.turn, moves = sim.allLegalMoves(side);
    if (!moves.length) return { from: -1, to: -1 };
    if (aiLevel.id === "novice" && Math.random() < 0.3) { const r = moves[(Math.random() * moves.length) | 0]; return { from: r.from, to: r.to, promotion: r.promotion }; }
    moves.sort((a, b) => sim._moveOrder(b) - sim._moveOrder(a));
    let bestScore = -Infinity; const best = [];
    for (const m of moves) {
      const undo = sim._apply(m);
      const score = -sim._negamax(depth - 1, -Infinity, Infinity);
      sim._undo(undo);
      if (score > bestScore + 0.0001) { bestScore = score; best.length = 0; best.push(m); }
      else if (Math.abs(score - bestScore) <= 0.0001) best.push(m);
    }
    const pick = best[(Math.random() * best.length) | 0] || moves[0];
    return { from: pick.from, to: pick.to, promotion: pick.promotion };
  }
  const historyForEngine = () => sim.history.map((m) => [m.from, m.to, m.isPromo ? m.promotion : null]);

  // ── square highlight FX (selection / legal / last move / check / hint) ───────
  const COL = { sel: 0x8cff9e, move: 0x4fd06a, capt: 0xff5a3c, last: 0xe5c04b, hint: 0x4aa3ff, check: 0xff2a1a };
  const fx = { sel: -1, last: null, check: -1, hint: null };
  const _moveHints = [];
  function sqMesh(idx) { return squareMeshes[(idx & 7) + "," + (idx >> 3)]; }
  function resetSquare(m) {
    const u = m.userData, mat = m.material;
    mat.color.copy(u.baseColor); mat.emissive.copy(u.baseEm); mat.emissiveIntensity = u.baseEmI; mat.emissiveMap = u.map;
    m.position.y = FT + 0.06;
  }
  function tintSquare(idx, hex, intensity, lift) {
    const m = sqMesh(idx); if (!m) return;
    m.material.emissiveMap = WHITE_TEX;   // pure tint colour (not multiplied by the wood/marble texture)
    m.material.emissive.setHex(hex); m.material.emissiveIntensity = intensity;
    if (lift) m.position.y = FT + 0.1;
  }
  function clearMoveHints() {
    for (const h of _moveHints) { scene.remove(h); if (h.geometry) h.geometry.dispose(); if (h.material) h.material.dispose(); }
    _moveHints.length = 0;
  }
  // a glowing DOT for a quiet move, a glowing RING for a capture
  function addMoveHint(x, y, isCapture) {
    const w = cell(x, y), col = isCapture ? 0xff6a3c : 0xe4ffea;   // bright mint dot / orange ring — stays visible on top of the green/red square tint
    const mat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: isCapture ? 1.5 : 1.1, roughness: 0.4, transparent: true, opacity: 0.96 });
    let h;
    if (isCapture) { h = new THREE.Mesh(new THREE.TorusGeometry(T * 0.38, T * 0.055, 10, 28), mat); h.rotation.x = Math.PI / 2; }
    else { h = new THREE.Mesh(new THREE.CylinderGeometry(T * 0.17, T * 0.17, 0.06, 24), mat); }
    h.position.set(w.x, TOP + 0.05, w.z); h.renderOrder = 5; scene.add(h); _moveHints.push(h);
  }
  function viewAtSquare(idx) { const id = squareToId[(idx & 7) + "," + (idx >> 3)]; return id ? pieceViews[id] : null; }
  function refreshFX() {
    clearMoveHints();
    for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    for (const id in pieceViews) { const v = pieceViews[id], rm = v.ring.material; v.ring.visible = v.sel; rm.color.setHex(COL.sel); rm.emissive.setHex(COL.sel); rm.emissiveIntensity = 1.0; }
    if (fx.last) { tintSquare(fx.last.from, COL.last, 0.30); tintSquare(fx.last.to, COL.last, 0.46); }
    if (fx.hint) { tintSquare(fx.hint.from, COL.hint, 0.7); tintSquare(fx.hint.to, COL.hint, 0.7); }
    if (fx.sel >= 0) {
      tintSquare(fx.sel, COL.sel, 0.6, true);
      if (prefs.hints) for (const m of legalForSel) {
        const tx = fileOf(m.to), ty = rankOf(m.to), cap = !!(m.capture || m.enPassant);
        tintSquare(m.to, cap ? COL.capt : COL.move, cap ? 0.5 : 0.32);
        addMoveHint(tx, ty, cap);
      }
    }
    if (fx.check >= 0) tintSquare(fx.check, COL.check, 0.7);
  }
  function setCheckMarker() {
    fx.check = (sim && sim.inCheck(sim.turn)) ? sim.kingSquare(sim.turn) : -1;
    refreshFX();
  }
  function select(id) {
    if (selected && pieceViews[selected]) pieceViews[selected].sel = false;
    selected = id; const v = pieceViews[id]; v.sel = true;
    legalForSel = sim.legalMovesDetailed(sqIdx(v.x, v.y));
    fx.sel = sqIdx(v.x, v.y); refreshFX();
  }
  function deselect() {
    if (selected && pieceViews[selected]) pieceViews[selected].sel = false;
    selected = null; legalForSel = []; fx.sel = -1; refreshFX();
  }
  function hideHint() { if (fx.hint) { fx.hint = null; refreshFX(); } }

  // ── tweens + particles ──────────────────────────────────────────────────────
  const tw = (o) => new Promise((res) => kernel.tween(Object.assign({}, o, { onComplete: () => { if (o.onComplete) o.onComplete(); res(); } })));
  const wait = (s) => tw({ target: { t: 0 }, to: { t: 1 }, duration: Math.max(0.001, s) });
  let _dot = null;
  function softDot() {
    if (_dot) return _dot;
    const c = document.createElement("canvas"); c.width = c.height = 64; const g = c.getContext("2d");
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32); r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.45, "rgba(255,255,255,.55)"); r.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = r; g.fillRect(0, 0, 64, 64);
    _dot = new THREE.CanvasTexture(c); return _dot;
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
  const dustAt = (w) => burstFx({ x: w.x, y: TOP + 0.08, z: w.z }, { n: 8, color: 0xd8ccb2, speed: 1.9, up: 0.9, g: 2.2, size: 0.16, life: 0.5, additive: false });
  function screenShake(mag) {
    const el = kernel.renderer && kernel.renderer.domElement; if (!el || !mag) return;
    const reduce = (window.FFG && window.FFG.reducedMotion) ? 0.3 : 1;
    const start = performance.now(), dur = 260;
    (function frame(now) {
      const pr = (now - start) / dur;
      if (pr >= 1) { el.style.transform = ""; return; }
      const k = mag * (1 - pr) * reduce;
      el.style.transform = `translate(${(Math.random() * 2 - 1) * k}px, ${(Math.random() * 2 - 1) * k}px)`;
      requestAnimationFrame(frame);
    })(start);
  }
  const _floaters = [];
  function floatText(pos, text, colorHex) {
    const c = document.createElement("canvas"); c.width = 256; c.height = 64;
    const ctx = c.getContext("2d");
    ctx.font = "bold 40px 'Segoe UI',monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#000"; ctx.fillText(text, 130, 34);
    ctx.fillStyle = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0"); ctx.fillText(text, 128, 32);
    const tex = new THREE.CanvasTexture(c);
    const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    spr.scale.set(T * 1.1, T * 0.28, 1); spr.position.set(pos.x, TOP + T * 1.4, pos.z); scene.add(spr);
    _floaters.push({ spr, t: 0 });
  }
  let _bannerEl = null;
  function banner(text, colorHex, ms) {
    try {
      if (!_bannerEl) {
        _bannerEl = document.createElement("div");
        Object.assign(_bannerEl.style, { position: "absolute", top: "40%", left: "0", right: "0", textAlign: "center", pointerEvents: "none", zIndex: "35", fontFamily: "'Segoe UI',monospace", fontWeight: "900", textShadow: "0 3px 14px #000", transition: "opacity 0.3s" });
        kernel.parent.appendChild(_bannerEl);
      }
      _bannerEl.style.color = "#" + (colorHex || 0xffffff).toString(16).padStart(6, "0");
      _bannerEl.style.fontSize = "clamp(26px,5vw,54px)";
      _bannerEl.textContent = text; _bannerEl.style.opacity = "1";
      clearTimeout(_bannerEl._t);
      _bannerEl._t = setTimeout(() => { if (_bannerEl) _bannerEl.style.opacity = "0"; }, ms || 1200);
    } catch (e) {}
  }

  // ── move animation ──────────────────────────────────────────────────────────
  const CAP_POWER = { P: 0.7, N: 1.0, B: 1.0, R: 1.2, Q: 1.5, K: 1.8 };
  function glide(v, to, o) {
    const baseY = v.group.position.y;
    return tw({
      target: v.group.position, to: { x: to.x, z: to.z }, duration: o.dur, ease: ease.smooth,
      onUpdate: (e) => { v.group.position.y = baseY + Math.sin(Math.min(1, e) * Math.PI) * o.lift; },
    }).then(() => { v.group.position.y = baseY; });
  }
  async function settle(v, w, power) {   // a little squash as the piece lands, plus dust + tock
    S.place(power || 1);
    dustAt(w);
    await tw({ target: v.group.scale, to: { x: 1.05, y: 0.93, z: 1.05 }, duration: 0.07 });
    await tw({ target: v.group.scale, to: { x: 1, y: 1, z: 1 }, duration: 0.13, ease: ease.out });
  }
  // knock a piece over, away from `dir`; remove=true sinks + fades it out afterwards
  async function topple(dv, dir, power, remove) {
    const A = new THREE.Vector3(dir.z, 0, -dir.x), st = { a: 0, s: 0 }, p0 = dv.group.position.clone();
    await tw({
      target: st, to: { a: 1.5, s: 0.4 * T }, duration: 0.42, ease: ease.in,
      onUpdate: () => { dv.group.quaternion.setFromAxisAngle(A, st.a); dv.group.position.set(p0.x + dir.x * st.s, p0.y - st.a * 0.1, p0.z + dir.z * st.s); },
    });
    S.fall(power);
    burstFx({ x: dv.group.position.x, y: TOP + 0.1, z: dv.group.position.z }, { n: 9, color: 0xd8ccb2, speed: 2.2, up: 1.0, g: 2.5, size: 0.16, life: 0.55, additive: false });
    if (!remove) return;
    await wait(0.3);
    kernel.tween({ target: dv.group.position, to: { y: dv.group.position.y - T * 0.5 }, duration: 0.5, ease: ease.in });
    await tw({ target: dv.group.scale, to: { x: 0.02, y: 0.02, z: 0.02 }, duration: 0.5 });
    scene.remove(dv.group); delete pieceViews[dv.id];
  }
  // the attacker rears back, charges through the victim, and takes the square
  async function captureSequence(v, defender, targetW) {
    const sp = v.group.position, dx = targetW.x - sp.x, dz = targetW.z - sp.z, dist = Math.hypot(dx, dz) || 1;
    const dir = new THREE.Vector3(dx / dist, 0, dz / dist), A = new THREE.Vector3(dir.z, 0, -dir.x);
    const power = CAP_POWER[defender.type] || 1, stand = 0.78 * T;
    const ap = { x: targetW.x - dir.x * stand, z: targetW.z - dir.z * stand };
    const baseY = sp.y;
    await glide(v, ap, { dur: 0.16 + dist * 0.045, lift: (v.type === "N" ? 0.7 : 0.35) * T });
    const st = { lean: 0, back: 0, up: 0 };
    const apply = () => { v.group.quaternion.setFromAxisAngle(A, st.lean); v.group.position.set(ap.x - dir.x * st.back, baseY + st.up, ap.z - dir.z * st.back); };
    await tw({ target: st, to: { lean: -0.28, back: 0.28 * T, up: 0.16 * T }, duration: 0.17, ease: ease.out, onUpdate: apply });   // wind up
    await tw({ target: st, to: { lean: 0.46, back: -(stand - 0.28 * T), up: 0.05 * T }, duration: 0.12, ease: ease.in, onUpdate: apply }); // strike
    // impact
    defender.dead = true;
    const ip = { x: targetW.x, y: TOP + T * 0.55, z: targetW.z };
    S.capture(power); screenShake(3 + power * 3);
    burstFx(ip, { n: 16, color: 0xffd27a, speed: 4.5, up: 3, size: 0.12, life: 0.55 }); ringFx(targetW, 0xfff0c0, 3.6);
    floatText(targetW, "CAPTURED", 0xff8a5a);
    const gone = topple(defender, dir, power, true);
    await tw({ target: st, to: { lean: 0, back: -stand, up: 0 }, duration: 0.22, ease: ease.out, onUpdate: () => { v.group.quaternion.setFromAxisAngle(A, st.lean); v.group.position.set(ap.x - dir.x * st.back, baseY + st.up + Math.sin(Math.min(1, st.back / -stand) * Math.PI) * 0.12 * T, ap.z - dir.z * st.back); } });
    v.group.quaternion.set(0, 0, 0, 1); v.group.position.set(targetW.x, baseY, targetW.z);
    await settle(v, targetW, 1.15);
    gone.catch(() => {});
  }
  async function promotionFx(v, type) {
    const baseY = v.group.position.y, w = cell(v.x, v.y);
    S.promote();
    ringFx(w, 0xffd24a, 3.2);
    const spin = tw({ target: v.group.rotation, to: { y: Math.PI * 2 }, duration: 0.7, ease: ease.smooth });
    await tw({ target: v.group.position, to: { y: baseY + 1.0 * T }, duration: 0.34, ease: ease.out });
    swapPieceModel(v, type);
    burstFx({ x: w.x, y: TOP + T * 1.2, z: w.z }, { n: 26, color: 0xffd24a, speed: 3.6, up: 3.2, size: 0.13, life: 0.8, g: 4 });
    floatText(w, "PROMOTED", 0xffd24a);
    await tw({ target: v.group.position, to: { y: baseY }, duration: 0.36, ease: ease.in });
    await spin; v.group.rotation.y = 0;
    await settle(v, w, 1.1);
  }
  async function animateMove(result) {
    const fromX = fileOf(result.from), fromY = rankOf(result.from), toX = fileOf(result.to), toY = rankOf(result.to);
    const moverId = squareToId[fromX + "," + fromY], v = pieceViews[moverId];
    if (!v) return;
    const targetW = cell(toX, toY);
    const capSq = result.capturedSquare;
    const defender = (capSq != null && capSq >= 0) ? pieceViews[squareToId[fileOf(capSq) + "," + rankOf(capSq)]] : null;
    // bookkeeping up front (input is blocked by `busy` for the whole animation)
    delete squareToId[fromX + "," + fromY];
    if (defender) delete squareToId[fileOf(capSq) + "," + rankOf(capSq)];
    squareToId[toX + "," + toY] = moverId; v.x = toX; v.y = toY;
    let rookDone = Promise.resolve();
    if (result.castle && result.castleRook) {
      const rfx = fileOf(result.castleRook.from), rfy = rankOf(result.castleRook.from), rtx = fileOf(result.castleRook.to), rty = rankOf(result.castleRook.to);
      const rv = pieceViews[squareToId[rfx + "," + rfy]];
      if (rv) {
        delete squareToId[rfx + "," + rfy]; squareToId[rtx + "," + rty] = rv.id; rv.x = rtx; rv.y = rty;
        const rw = cell(rtx, rty);
        rookDone = glide(rv, rw, { dur: 0.5, lift: 0.3 * T }).then(() => settle(rv, rw, 0.9));
        S.castle();
      }
    }
    if (defender) { await captureSequence(v, defender, targetW); }
    else {
      const dist = Math.hypot(targetW.x - v.group.position.x, targetW.z - v.group.position.z) / T;
      const dur = Math.max(0.34, Math.min(0.78, 0.2 + dist * 0.1));
      await glide(v, targetW, { dur, lift: (v.type === "N" ? 0.95 : 0.5) * T });
      await settle(v, targetW, result.castle ? 0.9 : 1);
    }
    faceForward(v);
    if (result.promotion) await promotionFx(v, result.promotion);
    await rookDone;
  }

  // ── view + HUD ──────────────────────────────────────────────────────────────
  function capturedBy() {
    const out = { w: [], b: [] };
    if (!sim) return out;
    for (const u of sim._undoStack) if (u.capturedPiece) out[H.sideOf(u.m.piece)].push(H.typeOf(u.capturedPiece));
    return out;
  }
  function refreshUI() {
    if (!ui || !sim) return;
    const myTurn = sim.turn === playerSide, inChk = sim.inCheck(sim.turn);
    let tone, text;
    if (phase === "ended") { tone = "over"; text = "Game over"; }
    else if (myTurn) { tone = "you"; text = "Your move"; }
    else if (thinking) { tone = "think"; text = "Thinking…"; }
    else { tone = "opp"; text = netMode ? "Opponent's move" : "Computer's move"; }
    const lvl = netMode ? "Online" : aiLevel.label + " · " + levelStrength(aiLevel);
    ui.setStatus({ tone, text, check: inChk && phase !== "ended", sub: "You play " + (playerSide === "w" ? "White" : "Black") + " · move " + sim.fullmove });
    ui.setPlayers({ youSide: playerSide, youName: "You", youSub: playerSide === "w" ? "White" : "Black", oppName: netMode ? ((oppProfile && oppProfile.username) || "Opponent") : "Computer", oppSub: lvl });
    ui.setMoves(moveLog);
    ui.setCaptured(capturedBy(), playerSide);
    const live = phase === "playing" || phase === "ended";
    ui.setEnabled({ undo: !netMode && live && !busy && sim.history.length > 0, hint: !netMode && phase === "playing" && myTurn && !busy, resign: phase === "playing", draw: canOfferDraw() });
  }

  // ── camera (orbit around the board centre) ──────────────────────────────────
  const span = Math.max(W, Hd);
  kernel.camera.fov = 42; kernel.camera.updateProjectionMatrix();
  const CAM_R = Math.hypot(span * 1.0, span * 1.32), CAM_POLAR = Math.atan2(span * 1.0, span * 1.32);   // distance + angle-from-vertical of the standard view
  function camAt(az, polar, r) { return new THREE.Vector3(Math.sin(polar) * r * Math.sin(az), Math.cos(polar) * r, Math.sin(polar) * r * Math.cos(az)); }
  kernel.camera.position.copy(camAt(0, CAM_POLAR, CAM_R));   // White's seat until a game picks the side
  const orbit = kernel.enableOrbit({
    target: { x: 0, y: 0, z: 0 },
    minDistance: T * 6, maxDistance: span * 2.4,
    minPolarAngle: 0.12, maxPolarAngle: Math.PI * 0.44,
    rotateButton: "right",
    autoRotate: false,
    wasdPan: true, panSpeed: span * 0.5,
  });
  let viewRemain = 0;                           // radians of "rotate view" still to apply (eased out)
  const camAz = () => Math.atan2(kernel.camera.position.x - orbit.target.x, kernel.camera.position.z - orbit.target.z);
  function rotateView(delta) { viewRemain += delta; if (orbit) orbit.autoRotate = false; }
  const _Y = new THREE.Vector3(0, 1, 0), _off = new THREE.Vector3();
  function rotateAboutTarget(da) {
    _off.copy(kernel.camera.position).sub(orbit.target).applyAxisAngle(_Y, da);
    kernel.camera.position.copy(orbit.target).add(_off);
  }
  let polarGoal = null, topView = false;         // top-down ("tactical map") toggle: eases the polar angle
  function toggleTopView() { topView = !topView; polarGoal = topView ? 0.14 : CAM_POLAR; if (orbit) orbit.autoRotate = false; if (ui) ui.setActive("top", topView); }
  const _sph = new THREE.Spherical();
  orbit.addEventListener("start", () => { viewRemain = 0; polarGoal = null; });   // a manual drag wins over a pending rotate / tilt
  let _introTween = null;
  function setViewSide(side, intro) {
    viewRemain = 0; polarGoal = null; topView = false; if (ui) ui.setActive("top", false); orbit.target.set(0, 0, 0);
    if (_introTween) { _introTween.t = 1; _introTween = null; }
    const az = side === "w" ? 0 : Math.PI;
    if (!intro) { kernel.camera.position.copy(camAt(az, CAM_POLAR, CAM_R)); orbit.update(); return; }
    // gentle swoop in from higher + farther, with a quarter turn to unwind. The turn is just a PENDING
    // ROTATE (viewRemain) and the tween only animates height + distance around the CURRENT azimuth, so a
    // rotate / flip pressed mid-swoop stacks on top of it instead of being overwritten.
    const p = { k: 0 };
    kernel.camera.position.copy(camAt(az + 0.55, CAM_POLAR * 0.58, CAM_R * 1.38)); orbit.update();
    viewRemain = -0.55;
    const place = () => {
      const k = p.k, a = camAz();
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const polar = (polarGoal != null || topView) ? _sph.phi : CAM_POLAR * (1 - 0.42 * (1 - k));   // a top-view toggle takes over the tilt
      kernel.camera.position.copy(orbit.target).add(camAt(a, polar, CAM_R * (1 + 0.38 * (1 - k))));
    };
    _introTween = kernel.tween({ target: p, to: { k: 1 }, duration: 1.5, ease: ease.outCubic, onUpdate: place });
  }
  kernel.onUpdate((dt, time) => {
    // eased view rotation
    if (Math.abs(viewRemain) > 1e-4) {
      const step = Math.abs(viewRemain) < 0.004 ? viewRemain : viewRemain * (1 - Math.exp(-dt * 8.5));
      rotateAboutTarget(step); viewRemain -= step;
    }
    if (polarGoal != null) {
      _off.copy(kernel.camera.position).sub(orbit.target); _sph.setFromVector3(_off);
      const d = polarGoal - _sph.phi;
      if (Math.abs(d) < 0.004) { _sph.phi = polarGoal; polarGoal = null; } else _sph.phi += d * (1 - Math.exp(-dt * 7));
      _off.setFromSpherical(_sph); kernel.camera.position.copy(orbit.target).add(_off);
    }
    // coordinate glyphs always upright for the viewer
    if (labelMeshes.length && labelMeshes[0].visible) { const az = camAz(); for (const l of labelMeshes) l.rotation.y = az; }
    // selected piece hovers; check pulse
    const k = Math.min(1, dt * 12);
    for (const id in pieceViews) {
      const v = pieceViews[id]; if (v.dead) continue;
      v.liftY += ((v.sel ? 0.3 * T : 0) - v.liftY) * k;
      v.piece.position.y = PIECE_Y + v.liftY + (v.sel ? Math.sin(time * 3.2) * 0.05 * T : 0);
    }
    if (fx.check >= 0 && phase === "playing") {
      const pul = 0.5 + 0.35 * Math.sin(time * 5.5), m = sqMesh(fx.check);
      if (m) m.material.emissiveIntensity = pul + 0.2;
      const kv = viewAtSquare(fx.check); if (kv) { const rm = kv.ring.material; kv.ring.visible = true; rm.color.setHex(COL.check); rm.emissive.setHex(COL.check); rm.emissiveIntensity = pul + 0.5; }
    }
    // floating text
    for (let i = _floaters.length - 1; i >= 0; i--) {
      const f = _floaters[i]; f.t += dt; f.spr.position.y += dt * 0.8; f.spr.material.opacity = Math.max(0, 1 - f.t / 1.3);
      f.spr.quaternion.copy(kernel.camera.quaternion);
      if (f.t > 1.3) { scene.remove(f.spr); f.spr.material.map.dispose(); f.spr.material.dispose(); _floaters.splice(i, 1); }
    }
  });

  // ── turn flow ───────────────────────────────────────────────────────────────
  async function doMove(from, to, promo, remote, remoteClk) {
    if (busy || !sim) return false;
    const moverSide = sim.turn;
    const result = sim.move(from, to, promo);
    if (!result.ok) return false;
    const humanMove = !remote && !autoMove && moverSide === playerSide;   // the human's own move (never the computer's, the opponent's or an auto-played one)
    autoMove = false;
    if (humanMove) {
      if (result.captured) award("first_capture");
      if (result.enPassant) award("en_passant");
      if (result.castle) award("castle");
      if (result.promotion) award("promote");
      if (result.check) award("give_check");
    }
    busy = true;
    if (drawPending) { if (drawPending.by === "me" && netMode && online) { try { online.sendRaw("draw_withdraw", {}); } catch (e) {} } drawPending = null; ui.closeModal(); }   // a move withdraws an unanswered offer
    // the move is made: the mover's clock stops NOW (animation time is never charged to anyone).
    // Online, the mover's own reading of their clock is authoritative, so adopt it (kills drift).
    if (remote && remoteClk && typeof remoteClk[moverSide] === "number") clock.set(moverSide, remoteClk[moverSide]);
    clock.stop();
    const clk = clock.snapshot();
    hideHint(); deselect();
    moveLog.push({ side: result.mover, san: result.san });
    fx.last = { from, to }; fx.check = -1; refreshFX(); refreshUI();
    await animateMove(result);
    // ONLINE: a LOCAL move is broadcast so the opponent's sim applies the same move. A `remote` move
    // came FROM the opponent — don't echo.
    if (netMode && !remote && online) {
      try { online.localMoved({ from, to, promo: (result.promotion || promo) || null, clk }); } catch (e) {}
    }
    setCheckMarker();
    if (phase !== "playing") { busy = false; refreshUI(); return true; }   // the game ended during the animation (e.g. resigned)
    if (result.checkmate) { await onCheckmate(result); busy = false; refreshUI(); return true; }
    if (result.stalemate || result.draw) { onDraw(); busy = false; refreshUI(); return true; }
    if (result.check) { banner("CHECK!", 0xff6a4a, 900); S.check(); }
    busy = false;
    startTurnClock();            // the next player's clock starts now that the move has landed
    refreshUI();
    if (!suppressAI && !netMode && phase === "playing" && sim.turn === aiSide) setTimeout(aiTurn, 380);
    return true;
  }

  async function aiTurn() {
    if (netMode || busy || thinking || phase !== "playing" || !sim || sim.turn !== aiSide) return;
    const token = ++aiToken;
    thinking = true; refreshUI();
    const t0 = performance.now();
    await new Promise((r) => setTimeout(r, 30));          // let the status repaint first
    const res = await engine.search({ moves: historyForEngine(), level: aiLevel.id });
    if (res === undefined || token !== aiToken) { if (token === aiToken) thinking = false; return; }   // cancelled (take back / new game)
    const left = aiLevel.think - (performance.now() - t0);
    if (left > 0) await new Promise((r) => setTimeout(r, left));
    if (token !== aiToken || phase !== "playing") return;
    thinking = false;
    let ok = false;
    if (res && res.from >= 0) ok = await doMove(res.from, res.to, res.promotion || undefined);
    if (!ok && phase === "playing" && sim.turn === aiSide) {   // engine had no/invalid answer — never stall: play a legal move
      const lm = sim.allLegalMoves(aiSide);
      if (lm.length) { const m = lm[(Math.random() * lm.length) | 0]; await doMove(m.from, m.to, m.promotion || undefined); }
    }
    refreshUI();
  }

  // The human has just won (checkmate, the opponent's clock or the opponent resigned). Counted once per game.
  function achWin(how, mateMove) {
    if (!sim || wonSerial === gameSerial) return;
    if (testDriven && !achTest) return;                            // scripted games count nothing (no wins counter either)
    if (netMode && sim.history.length < 10) return;                // an online game must have been played (5 moves each)
    wonSerial = gameSerial;
    const rank = LEVELS_UI.findIndex((l) => l.id === aiLevel.id);
    if (netMode) award("online_win");
    else {
      award("first_win");
      if (rank >= 2) award("beat_advanced");
      if (rank >= 3) award("beat_expert");
      if (rank >= 4) award("beat_master");
      if (rank >= 5) award("beat_grandmaster");
      if (rank >= 1 && !capturedBy()[aiSide].includes("Q")) award("keep_queen");   // none of my queens was ever captured
      if (rank >= 2 && !usedHelp) award("clean_win");
      if (rank >= 2 && how === "mate" && mateMove <= 20) award("quick_mate");
    }
    const w = ach.bump("wins");
    if (w >= 10) award("wins_10");
    if (w >= 50) award("wins_50");
  }
  async function onCheckmate(result) {
    phase = "ended"; clock.stop(); clearInteraction();
    if (netMode && online) { try { online.finish(); } catch (e) {} try { reportOnlineResult(result.mover === "w" ? "white" : "black"); } catch (e) {} }
    const winner = result.mover, youWin = winner === playerSide;
    banner("CHECKMATE", youWin ? 0x58d68d : 0xff6b57, 2200);
    // the mated king topples
    const lostKing = viewAtSquare(sim.kingSquare(sim.turn));
    if (lostKing) {   // falls toward the middle of the board (never off the edge), with a little jitter
      const kp = lostKing.group.position, cl = Math.hypot(kp.x, kp.z);
      const a = (cl > 1 ? Math.atan2(-kp.z, -kp.x) : Math.random() * Math.PI * 2) + (Math.random() - 0.5) * 0.7;
      topple(lostKing, new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), 1.5, false); screenShake(7);
    }
    S.end(youWin);
    refreshUI();
    const moves = sim.fullmove - (sim.turn === "w" ? 1 : 0);
    if (youWin) achWin("mate", moves);
    const text = (youWin ? "You checkmated the " + (netMode ? "opponent" : "computer") : "You were checkmated") + " in " + moves + " move" + (moves === 1 ? "" : "s") + ".";
    await new Promise((r) => setTimeout(r, 1500));
    endScreen(youWin ? "win" : "loss", youWin ? "Checkmate — you win" : "Checkmate — you lose", text);
  }
  function onDraw() {
    phase = "ended"; clock.stop(); clearInteraction();
    if (netMode && online) { try { online.finish(); } catch (e) {} try { reportOnlineResult("draw"); } catch (e) {} }
    const st = sim.status();
    const why = st.stalemate ? "Stalemate" : st.repetition ? "Threefold repetition" : st.fiftyMove ? "Fifty-move rule" : st.insufficient ? "Insufficient material" : "Draw";
    banner("DRAW — " + why, 0xe6c565, 2200); S.end(true);
    refreshUI();
    setTimeout(() => endScreen("draw", "Draw", why + " after " + sim.fullmove + " moves."), 1500);
  }
  // RESIGN / FORFEIT: you lose. Online, the opponent is told and wins.
  function resignGame() {
    if (phase !== "playing") return;
    phase = "ended"; clock.stop(); gameResult = playerSide === "w" ? "0-1" : "1-0"; aiToken++; engine.cancel(); thinking = false; drawPending = null; clearInteraction(); ui.closeModal();
    if (netMode && online) {
      try { online.sendRaw("resign", { side: playerSide }); } catch (e) {}
      try { online.finish(); } catch (e) {}
      try { reportOnlineResult(playerSide === "w" ? "black" : "white"); } catch (e) {}
    }
    refreshUI(); S.end(false);
    endScreen("loss", "You resigned", netMode ? "Your opponent wins this game." : "The computer wins this one. Rematch?");
  }
  // the opponent resigned (online): I win
  function opponentResigned() {
    if (phase !== "playing" || !sim) return;
    phase = "ended"; awaitingPromo = false; clock.stop(); gameResult = playerSide === "w" ? "1-0" : "0-1"; drawPending = null; clearInteraction(); ui.closeModal();
    if (netMode && online) { try { online.finish(); } catch (e) {} try { reportOnlineResult(playerSide === "w" ? "white" : "black"); } catch (e) {} }
    achWin("resign");
    banner("OPPONENT RESIGNED", 0x58d68d, 2200); S.end(true); refreshUI();
    setTimeout(() => endScreen("win", "Opponent resigned", "Your opponent resigned — you win."), 900);
  }

  // ── DRAW OFFERS ───────────────────────────────────────────────────────────────
  // Offers can be made on your own turn. Against the computer it answers from its own evaluation (stricter at
  // higher levels); online the opponent gets an Accept/Decline prompt. A move withdraws an unanswered offer, and
  // after a refusal you must wait a few moves before offering again.
  let drawPending = null;          // online: {by:"me"|"opp"}
  let lastDrawOfferPly = -99;      // sim.history.length when I last offered
  let offerBusy = false;           // an offer is being answered right now
  let drawEvalOverride = null;     // test-only: pretend the engine evaluates the position (centipawns, from the player's side)
  const DRAW_COOLDOWN_PLIES = 6;
  function canOfferDraw() {
    return !!sim && phase === "playing" && !busy && !offerBusy && !awaitingPromo && !thinking && sim.turn === playerSide &&
      !(drawPending && drawPending.by === "me") && (sim.history.length - lastDrawOfferPly >= DRAW_COOLDOWN_PLIES);
  }
  // the computer's answer. `res` is the engine's search of the position with the PLAYER to move.
  function computerDrawDecision(res) {
    let mine = 0;   // evaluation from the computer's point of view, centipawns
    if (drawEvalOverride != null) mine = -drawEvalOverride;
    else if (res && res.mate != null) mine = res.mate > 0 ? -100000 : 100000;   // res.mate > 0: the side to move (the player) mates
    else if (res && typeof res.score === "number") mine = -res.score;
    if (mine <= -150) return { accept: true, why: "The computer is worse and accepts the draw." };
    if (mine >= 150) return { accept: false, why: "The computer thinks it is winning and declines." };
    if (sim.history.length < 20) return { accept: false, why: "The computer declines — it is too early for a draw." };
    if (sim.halfmove >= 40) return { accept: true, why: "No progress for a long time — the computer accepts the draw." };
    const limit = { novice: 250, intermediate: 120, advanced: 60, expert: 30, master: 10, grandmaster: 0 }[aiLevel.id];
    return mine <= (limit == null ? 0 : limit) ? { accept: true, why: "The computer accepts the draw." } : { accept: false, why: "The computer declines and wants to play on." };
  }
  async function offerDraw() {
    if (!canOfferDraw()) { if (sim && phase === "playing" && sim.turn === playerSide && !busy && sim.history.length - lastDrawOfferPly < DRAW_COOLDOWN_PLIES) ui.toast("You can offer again after a few more moves"); return; }
    const okGo = await ui.confirm({ title: "Offer a draw?", text: netMode ? "Your opponent can accept or decline." : "The computer will decide whether to accept.", ok: "Offer draw", cancel: "Cancel", okTone: "pri" });
    if (!okGo || !canOfferDraw()) return;
    lastDrawOfferPly = sim.history.length;
    if (netMode && online) {
      drawPending = { by: "me" };
      try { online.sendRaw("draw_offer", {}); } catch (e) {}
      ui.toast("Draw offer sent — waiting for your opponent…", 5000); refreshUI();
      return;
    }
    // vs the computer
    offerBusy = true; ui.toast("Draw offered — the computer is considering it…", 4000); refreshUI();
    const token = aiToken, t0 = performance.now();
    let res = null;
    if (drawEvalOverride == null) { try { res = await engine.search({ moves: historyForEngine(), level: "master", movetime: 600 }); } catch (e) { res = null; } }
    const left = 900 - (performance.now() - t0); if (left > 0) await new Promise((r) => setTimeout(r, left));
    offerBusy = false;
    if (token !== aiToken || phase !== "playing") { refreshUI(); return; }   // took a move back / the game ended meanwhile
    const d = computerDrawDecision(res === undefined ? null : res);
    if (d.accept) drawAgreed(d.why);
    else { ui.toast(d.why, 3500); refreshUI(); }
  }
  // a draw by agreement ends the game (either side may call this once both have agreed)
  function drawAgreed(why) {
    if (phase !== "playing" || !sim) return;
    phase = "ended"; awaitingPromo = false; clock.stop(); gameResult = "1/2-1/2"; drawPending = null; aiToken++; engine.cancel(); thinking = false; clearInteraction(); ui.closeModal();
    if (netMode && online) { try { online.finish(); } catch (e) {} try { reportOnlineResult("draw"); } catch (e) {} }
    banner("DRAW AGREED", 0xe6c565, 2200); S.end(true); refreshUI();
    setTimeout(() => endScreen("draw", "Draw agreed", (why || "Both players agreed to a draw") + " after " + sim.fullmove + " moves."), 1100);
  }
  // online: the opponent's side of the protocol
  async function onDrawMessage(t) {
    if (!sim || phase !== "playing") return;
    if (t === "draw_offer") {
      if (drawPending && drawPending.by === "me") { try { online.sendRaw("draw_accept", {}); } catch (e) {} drawAgreed("Both players offered a draw"); return; }   // offers crossed: that's an agreement
      drawPending = { by: "opp" }; S.select(); refreshUI();
      const serial = gameSerial, plies = sim.history.length;
      const yes = await ui.confirm({ title: "Draw offered", text: "Your opponent offers a draw.", ok: "Accept draw", cancel: "Decline", okTone: "pri" });
      if (serial !== gameSerial || phase !== "playing" || !drawPending || drawPending.by !== "opp" || sim.history.length !== plies) return;   // withdrawn / game moved on while the prompt was open
      drawPending = null;
      if (yes) { try { online.sendRaw("draw_accept", {}); } catch (e) {} drawAgreed("Your opponent's offer was accepted"); }
      else { try { online.sendRaw("draw_decline", {}); } catch (e) {} ui.toast("Draw declined"); refreshUI(); }
    } else if (t === "draw_accept") {
      if (drawPending && drawPending.by === "me") drawAgreed("Your opponent accepted your offer");
    } else if (t === "draw_decline") {
      if (drawPending && drawPending.by === "me") { drawPending = null; ui.toast("Your opponent declined the draw", 3500); refreshUI(); }
    } else if (t === "draw_withdraw") {
      if (drawPending && drawPending.by === "opp") { drawPending = null; ui.closeModal(); refreshUI(); }
    }
  }
  // one result card for every mode. Online can't rematch in-page (the shared online controller is one-shot), so it offers a reload to the menu.
  function endScreen(kind, title, text) {
    if (phase !== "ended") return;   // the player started a new game / took a move back during the pause — don't show a stale result
    const buttons = netMode
      ? [{ id: "menu", label: "Back to menu", primary: true }, { id: "review", label: "Review board" }]
      : [{ id: "rematch", label: "Rematch", primary: true }, { id: "new", label: "New game" }, { id: "review", label: "Review board" }];
    ui.showResult({ kind, title, text, buttons }).then((id) => {
      if (id === "rematch") rematch(); else if (id === "new") goMenu(); else if (id === "menu") { try { location.reload(); } catch (e) {} } /* review: just close */
    });
  }
  function clearInteraction() { deselect(); fx.hint = null; refreshFX(); }

  // ── input: click to select / move (player turn only) ─────────────────────────
  let awaitingPromo = false;
  function pickSquare(clientX, clientY) {
    const pieceObjs = [];
    for (const id in pieceViews) { const v = pieceViews[id]; if (!v.dead) pieceObjs.push(v.group); }
    const hitsP = kernel.raycast(clientX, clientY, pieceObjs);
    if (hitsP.length) {
      let o = hitsP[0].object; while (o && !(o.userData && o.userData.pid)) o = o.parent;
      if (o) { const v = pieceViews[o.userData.pid]; if (v) return { x: v.x, y: v.y }; }
    }
    const hitsG = kernel.raycast(clientX, clientY, [groundPlane]);
    return hitsG.length ? squareAt(hitsG[0].point.x, hitsG[0].point.z) : null;
  }
  async function handleClick(clientX, clientY) {
    if (phase !== "playing" || busy || awaitingPromo || sim.turn !== playerSide || (ui && ui.hasModal())) return;
    S.unlock();
    const sqHit = pickSquare(clientX, clientY);
    if (!sqHit) { deselect(); return; }
    const clickedId = squareToId[sqHit.x + "," + sqHit.y], clickedPiece = clickedId ? pieceViews[clickedId] : null;
    if (selected) {
      const dest = sqIdx(sqHit.x, sqHit.y), m = legalForSel.find((mm) => mm.to === dest);
      if (m) {
        const from = sqIdx(pieceViews[selected].x, pieceViews[selected].y);
        let promo;
        if (m.isPromo) {
          if (prefs.autoQueen) promo = "Q";
          else { awaitingPromo = true; promo = await ui.askPromotion(playerSide); awaitingPromo = false; if (!promo) return; }
        }
        doMove(from, dest, promo); return;
      }
      if (clickedPiece && clickedPiece.side === playerSide) { select(clickedId); S.select(); return; }
      deselect(); return;
    }
    if (clickedPiece && clickedPiece.side === playerSide) { select(clickedId); S.select(); }
  }
  // tap/click fires on pointerup if the pointer barely moved (so a drag-to-orbit never selects)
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
  canvas.addEventListener("pointermove", (ev) => {   // pointer cursor over your pieces / legal squares
    if (ev.pointerType !== "mouse" || _hoverQ || phase !== "playing" || busy || !sim || sim.turn !== playerSide) { return; }
    _hoverQ = true;
    requestAnimationFrame(() => {
      _hoverQ = false;
      try {
        const sq = pickSquare(ev.clientX, ev.clientY); let hand = false;
        if (sq) {
          const id = squareToId[sq.x + "," + sq.y], pv = id ? pieceViews[id] : null;
          hand = !!(pv && pv.side === playerSide) || !!(selected && legalForSel.some((m) => m.to === sqIdx(sq.x, sq.y)));
        }
        canvas.style.cursor = hand ? "pointer" : "";
      } catch (e) {}
    });
  });

  // ── game lifecycle ──────────────────────────────────────────────────────────
  let shell = null;
  async function beginGame() {
    phase = "loading"; busy = true; thinking = false; aiToken++; engine.cancel(); engine.newGame();
    clearViews(); clearMoveHints(); for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    usedHelp = false; moveLog = []; selected = null; legalForSel = []; fx.sel = -1; fx.last = null; fx.check = -1; fx.hint = null;
    if (!netMode) {
      const pick = prefs.side === "r" ? (Math.random() < 0.5 ? "w" : "b") : (prefs.side === "b" ? "b" : "w");
      playerSide = pick; aiSide = pick === "w" ? "b" : "w";
    }
    if (orbit) orbit.autoRotate = false;
    const serial = ++gameSerial; gameResult = null; clockPausedByMenu = false;
    clock.configure((netMode ? ONLINE_MINUTES : (prefs.minutes | 0)) * 60000);   // 0 = no clock
    drawPending = null; lastDrawOfferPly = -99; offerBusy = false;
    ui.closeModal(); ui.show(); ui.setOnlineMode(netMode);
    sim = new Chess({ allowCastling: true, allowEnPassant: true });
    await loadPieceModels();
    spawnViewsFromSim();
    setViewSide(playerSide, true);
    // gentle classical piano. Resume needs a user gesture — a normal Play click carries it; arm a one-shot for the deep-link case.
    try { chessMusic.setMode("play"); chessMusic.start(); } catch (e) {}
    try {
      const _arm = () => { try { chessMusic.start(); } catch (e) {} S.unlock(); window.removeEventListener("pointerdown", _arm); window.removeEventListener("keydown", _arm); };
      window.addEventListener("pointerdown", _arm); window.addEventListener("keydown", _arm);
    } catch (e) {}
    busy = false; phase = "playing";
    refreshFX(); refreshUI();
    sfx("confirm", 0.4); S.unlock();
    // White's clock starts once the intro camera move has settled (unless a move already beat it to it)
    setTimeout(() => { if (serial === gameSerial && phase === "playing" && sim && sim.history.length === 0) startTurnClock(); }, 1500);
    if (!netMode && sim.turn === aiSide) setTimeout(aiTurn, 1700);   // human plays Black: White (AI) opens once the camera has settled
  }
  function rematch() { if (shell) shell.phase = "playing"; beginGame(); }
  function goMenu() {
    aiToken++; engine.cancel(); thinking = false; busy = false; gameSerial++; clock.stop(); ui.setClocks({ enabled: false });
    phase = "menu"; clearViews(); clearMoveHints(); for (const k in squareMeshes) resetSquare(squareMeshes[k]);
    ui.closeModal(); ui.hide(); sim = null;
    setViewSide("w", false); if (orbit) orbit.autoRotate = true;
    try { chessMusic.setMode("menu"); chessMusic.start(); } catch (e) {} if (shell) { shell.phase = "menu"; shell.menu(); }
  }
  async function takeBack() {
    if (netMode || !sim || busy || awaitingPromo || (phase !== "playing" && phase !== "ended")) return;
    if (clock.enabled && (clock.get("w") <= 0 || clock.get("b") <= 0)) { ui.toast("No time left on the clock — a move can't be taken back"); return; }
    aiToken++; engine.cancel(); thinking = false; hideHint(); clock.stop();
    const n = Math.min(sim.turn === playerSide ? 2 : 1, sim.history.length);
    if (n === 0) return;
    usedHelp = true;
    ui.closeModal();
    busy = true;
    for (let i = 0; i < n; i++) { sim.undo(); moveLog.pop(); }
    phase = "playing";
    const last = sim.history[sim.history.length - 1];
    fx.last = last ? { from: last.from, to: last.to } : null; deselect();
    clearViews(); spawnViewsFromSim(); setCheckMarker();
    busy = false; startTurnClock(); refreshUI();   // clocks keep their current readings — taking a move back doesn't hand time back
    if (sim.turn === aiSide) setTimeout(aiTurn, 450);
  }
  async function showHint() {
    if (netMode || phase !== "playing" || busy || thinking || sim.turn !== playerSide) return;
    ui.toast("Looking for a good move…", 3000);
    const token = aiToken;
    const res = await engine.search({ moves: historyForEngine(), level: "master", movetime: 900 });
    if (!res || res.from < 0 || token !== aiToken || phase !== "playing" || sim.turn !== playerSide) return;
    usedHelp = true;
    deselect(); fx.hint = { from: res.from, to: res.to }; refreshFX();
    ui.toast("Try " + algebraic(res.from) + " → " + algebraic(res.to), 2600);
  }
  function pgnText() {
    const d = new Date(), pad = (n) => String(n).padStart(2, "0");
    const youW = playerSide === "w", opp = netMode ? "Opponent" : "Computer (" + aiLevel.label + ")";
    const st = sim ? sim.status() : null;
    const res = gameResult || (!st ? "*" : st.result ? st.result : "*");
    let body = "";
    for (let i = 0; i < moveLog.length; i++) { if (moveLog[i].side === "w") body += (Math.floor(i / 2) + 1) + ". "; else if (i === 0) body += "1... "; body += moveLog[i].san + " "; }
    return `[Event "ForgeFlow Games casual game"]\n[Site "forgeflowgames.com"]\n[Date "${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}"]\n[White "${youW ? "Player" : opp}"]\n[Black "${youW ? opp : "Player"}"]\n[Result "${res}"]\n${clock.enabled ? '[TimeControl "' + (clock.total / 1000) + '"]\n' : ""}\n${body}${res}\n`;
  }
  async function copyPGN() {
    const txt = pgnText();
    try { await navigator.clipboard.writeText(txt); ui.toast("PGN copied to clipboard"); }
    catch (e) {
      try { const ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(ta); ta.select(); document.execCommand("copy"); ta.remove(); ui.toast("PGN copied to clipboard"); }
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
      case "pgn": copyPGN(); break;
      case "resign":
        if (phase === "playing" && await ui.confirm({ title: "Resign this game?", text: netMode ? "You forfeit and your opponent wins." : "You forfeit the game and the computer wins.", ok: "Resign", cancel: "Keep playing" })) resignGame();
        break;
      case "draw": offerDraw(); break;
      case "new":
        if (netMode) break;
        if (phase !== "playing" || !sim || sim.history.length === 0 || await ui.confirm({ title: "New game?", text: "The current game will be abandoned.", ok: "New game", cancel: "Keep playing" })) goMenu();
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

  // ── build the scene + UI ─────────────────────────────────────────────────────
  ui = createChessUI({
    parent: kernel.parent, themes: BOARD_THEMES, themeOrder: BOARD_THEME_ORDER,
    swatchCss: Themes.swatchCss, hexCss: Themes.hexCss, prefs,
    on: {
      action: (a) => { if (a === "ach") ach.openPanel(); else onUIAction(a); },
      theme: (id) => applyBoardTheme(id, true),
      pref: (k, v) => { savePrefs(); if (k === "coords") setCoords(v); if (k === "hints") refreshFX(); },
    },
  });
  buildBoard();
  setViewSide("w", false);
  orbit.autoRotate = true; orbit.autoRotateSpeed = 0.35;   // slow ambient spin behind the menu

  // ── shell wiring ────────────────────────────────────────────────────────────
  if (window.FFG && window.FFG.Shell) {
    shell = new window.FFG.Shell({
      parent: kernel.parent,
      title: content.title || "Chess",
      tagline: content.tagline || "A calm, classic game of chess in 3D.",
      music: null, onMusicVolume: (v) => { try { chessMusic.setVolume(v); } catch (e) {} },
      menuImage: (content.assets && content.assets.menu_image) || null,
      difficulties: LEVELS_UI.map((l) => l.label),
      defaultDifficulty: aiLevel.label,
      howTo: [
        { h: "GOAL", p: "Checkmate the enemy king. Full standard rules: castling, en passant, promotion (you choose the piece), and draws by stalemate, repetition, the fifty-move rule or insufficient material." },
        { h: "MOVE", p: "Click or tap a piece, then a lit square — green dots are moves, red rings are captures. The last move and any check are highlighted. <b>Take back</b> and <b>Hint</b> are in the toolbar." },
        { h: "YOUR SIDE", p: "Choose White, Black or Random on the title screen. The camera starts behind your pieces." },
        { h: "VIEW", p: "The rotate buttons (or <b>Q</b> / <b>E</b>) turn the board 90°, <b>R</b> flips to the other side, <b>T</b> toggles a top-down view. Right-drag to orbit, scroll to zoom, <b>WASD</b> to pan. Coordinates always face you." },
        { h: "BOARD", p: "Pick a board theme on the title screen or from the palette button in-game." },
        { h: "DRAW / RESIGN", p: "Use the draw button (=) on your turn to offer a draw — the computer judges the position, a human opponent can accept or decline. The flag button resigns (forfeits) the game." },
        { h: "CLOCK", p: "Each player has 10 minutes for the whole game (vs the computer you can pick 5, 10, 15 minutes or no clock). Your clock runs only on your turn and stops the moment you move; if it reaches zero you lose on time. Online games always use 10 minutes per player." },
        { h: "OPPONENT", p: "Six levels from Novice to Grandmaster. Higher levels search deeper and make far fewer mistakes; Grandmaster plays at full strength. The numbers are rough strength estimates, not official ratings." },
      ],
      onPlay: (d) => { setAIDifficulty(d); beginGame(); },
      onPause: () => { kernel.stop(); try { chessMusic.setMode("menu"); } catch (e) {} if (!netMode) { clockPausedByMenu = true; clock.pause(); } },
      onResume: () => { kernel.start(); try { chessMusic.setMode("play"); chessMusic.start(); } catch (e) {} clockPausedByMenu = false; clock.resume(); },
    });
    // optional autostart (for the smoke test / uploader)
    let autostart = false;
    try { const k = "ffg_autostart_" + (content.slug || "chess"); autostart = window.sessionStorage.getItem(k) === "1"; if (autostart) window.sessionStorage.removeItem(k); } catch (e) {}

    // ── title-screen extras injected into the shared shell menu (without editing the
    // shell): PLAY ONLINE, level captions, PLAY AS (White/Random/Black), BOARD theme chips.
    // The shell rebuilds ov.innerHTML on every menu(), so this re-runs each time.
    const mk = (tag, css, html) => { const e = document.createElement(tag); if (css) e.style.cssText = css; if (html != null) e.innerHTML = html; return e; };
    const CHIP = "font:bold 13px 'Segoe UI',system-ui,monospace;padding:9px 16px;cursor:pointer;min-width:104px;letter-spacing:1px;border-radius:7px;color:#dfeaff;background:rgba(28,49,72,.85);border:1px solid #3a6c8c;transition:transform .08s";
    const _origMenu = shell.menu.bind(shell);
    shell.menu = function () {
      _origMenu();
      try {
        if (shell.phase !== "menu" || !shell.ov) return;
        const ov = shell.ov;
        ov.style.overflowY = "auto"; ov.style.justifyContent = "flex-start"; ov.style.padding = "10px 0 60px"; ov.style.gap = "9px";   // bottom room for the page's fullscreen/mute bar; tighter so the whole menu fits at 720p
        if (ov.firstChild) { ov.firstChild.style.marginTop = "auto"; const tt = ov.firstChild.firstChild; if (tt && tt.style) tt.style.fontSize = "clamp(38px,6vw,64px)"; }
        // PLAY ONLINE
        const ob = mk("button", "font:bold 15px 'Segoe UI',system-ui,monospace;padding:11px 26px;cursor:pointer;min-width:200px;letter-spacing:1px;border-radius:7px;margin-top:8px;color:#06121f;background:linear-gradient(#9fe0ff,#4fb6e0);border:1px solid #7fd0f0;box-shadow:0 4px 18px rgba(80,180,224,.32);transition:transform .08s", "🌐  PLAY ONLINE");
        ob.onmouseenter = () => { ob.style.transform = "translateY(-1px)"; }; ob.onmouseleave = () => { ob.style.transform = "none"; };
        ob.onclick = () => { shell.hide(); shell.phase = "playing"; startOnline(); };
        const playBtn = Array.prototype.find.call(ov.querySelectorAll("button"), (b) => /PLAY/i.test(b.textContent) && !/ONLINE|HOW/i.test(b.textContent));
        if (playBtn && playBtn.parentNode) playBtn.parentNode.insertBefore(ob, playBtn.nextSibling); else ov.appendChild(ob);
        // level row: wrap + a strength caption on each button
        const first = ov.querySelector("[data-diff]"), row = first && first.parentNode;
        if (row) {
          row.style.flexWrap = "wrap"; row.style.justifyContent = "center"; row.style.maxWidth = "min(640px,94vw)";
          Array.prototype.forEach.call(row.children, (b) => {
            const lv = LEVELS_UI.find((l) => l.label === b.dataset.diff); if (!lv) return;
            b.style.minWidth = "112px"; b.style.padding = "8px 12px";
            b.innerHTML = lv.label.toUpperCase() + `<div style="font:600 10px 'Segoe UI',sans-serif;letter-spacing:.5px;opacity:.62;margin-top:2px">${levelStrength(lv)}</div>`;
          });
          // PLAY AS
          const sec = mk("div", "display:flex;flex-direction:column;align-items:center;gap:6px;margin-top:6px");
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px", "YOU PLAY AS"));
          const sideRow = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
          const markSide = () => Array.prototype.forEach.call(sideRow.children, (b) => { b.style.outline = b.dataset.side === prefs.side ? "2px solid #7CFC9A" : "none"; });
          [["w", "♔ White"], ["r", "⚄ Random"], ["b", "♚ Black"]].forEach(([k, label]) => {
            const b = mk("button", CHIP, label); b.dataset.side = k; b.setAttribute("aria-label", "Play as " + label);
            b.onclick = () => { prefs.side = k; savePrefs(); markSide(); };
            sideRow.appendChild(b);
          });
          markSide(); sec.appendChild(sideRow);
          // TIME PER PLAYER (vs the computer; online games are always 10 minutes each)
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "TIME PER PLAYER"));
          const timeRow = mk("div", "display:flex;gap:8px;flex-wrap:wrap;justify-content:center");
          const markTime = () => Array.prototype.forEach.call(timeRow.children, (b) => { b.style.outline = +b.dataset.min === (prefs.minutes | 0) ? "2px solid #7CFC9A" : "none"; });
          [[0, "No clock"], [5, "5 min"], [10, "10 min"], [15, "15 min"]].forEach(([m, label]) => {
            const b = mk("button", CHIP + ";min-width:84px;padding:9px 12px", label); b.dataset.min = m; b.setAttribute("aria-label", m ? m + " minutes per player" : "No clock");
            b.onclick = () => { prefs.minutes = m; savePrefs(); markTime(); };
            timeRow.appendChild(b);
          });
          markTime(); sec.appendChild(timeRow);
          sec.appendChild(mk("div", "font-size:11px;opacity:.55;letter-spacing:.5px", "Online games always use 10 minutes per player"));
          // BOARD
          sec.appendChild(mk("div", "font-size:12px;opacity:.7;letter-spacing:2px;margin-top:8px", "BOARD"));
          const bRow = mk("div", "display:flex;gap:6px;flex-wrap:wrap;justify-content:center;max-width:94vw");
          const nameEl = mk("div", "font-size:12px;opacity:.85;letter-spacing:1px;min-height:16px", BOARD_THEMES[boardThemeKey].name);
          const markBoard = () => Array.prototype.forEach.call(bRow.children, (c) => { c.style.borderColor = c.dataset.theme === boardThemeKey ? "#fff" : "transparent"; });
          BOARD_THEME_ORDER.forEach((id) => {
            const th = BOARD_THEMES[id];
            const c = mk("button", "width:min(40px,10.4vw);height:min(40px,10.4vw);border-radius:9px;cursor:pointer;padding:0;border:2px solid transparent;box-shadow:0 2px 8px rgba(0,0,0,.5);" + Themes.swatchCss(th));
            c.title = th.name; c.dataset.theme = id; c.setAttribute("aria-label", th.name + " board");
            c.onclick = () => { applyBoardTheme(id, true); nameEl.textContent = th.name; markBoard(); };
            bRow.appendChild(c);
          });
          markBoard(); sec.appendChild(bRow); sec.appendChild(nameEl);
          // ACHIEVEMENTS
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
    if (autostart) { shell.hide(); shell.phase = "playing"; if (shell._playMusic) shell._playMusic(); beginGame(); }
    else shell.start();
    // If we're sitting on the title right now, re-render so the extras appear.
    if (shell.phase === "menu") shell.menu();
    // Launcher deep-links: ?mode=ai -> show the menu (difficulty picker + music gesture);
    // ?mode=online -> straight to the online lobby.
    try {
      const _m = new URLSearchParams(location.search).get("mode");
      if (_m === "online") { shell.hide(); shell.phase = "playing"; startOnline(); }
    } catch (e) { /* deep-link optional */ }
  } else {
    beginGame();
  }

  // ── online play (lazy) ────────────────────────────────────────────────────────
  let _onlineHud = null, _rankLine = "", _lastStatus = null;
  function onlineStatus(o) {
    if (!o) { if (_onlineHud) _onlineHud.style.display = "none"; return; }
    _lastStatus = o;
    if (!_onlineHud) {
      _onlineHud = document.createElement("div");
      _onlineHud.style.cssText = "position:absolute;top:70px;left:0;right:0;text-align:center;z-index:40;font-family:'Segoe UI',monospace;pointer-events:none";
      (kernel.parent || document.body).appendChild(_onlineHud);
    }
    _onlineHud.style.display = "block";
    const t = o.secsLeft != null ? o.secsLeft : "";
    const col = o.myTurn ? "#7CFC9A" : "#ff9a6a";
    const clock = o.secsLeft != null ? `<span style="font-weight:900"> · ⏱ ${t}s</span>` : "";
    const rank = _rankLine ? `<div style="font-size:11px;opacity:.8;margin-top:3px;color:#bcd">${_rankLine}</div>` : "";
    _onlineHud.innerHTML = `<div style="display:inline-block;background:rgba(8,14,24,.78);border:1px solid ${col};border-radius:9px;padding:6px 16px;color:${col};font-size:14px;font-weight:700;letter-spacing:1px">${o.banner || ""}${clock}${rank}</div>`;
  }
  async function loadRatings() {
    if (!_ratings) _ratings = await import("../net/ffg_ratings.js" + _V);
    return _ratings;
  }
  async function setupRatingHandshake(isHost) {
    myProfile = null; oppProfile = null; matchNonce = isHost ? Math.random().toString(36).slice(2, 10) : null;
    try {
      const R = await loadRatings();
      myProfile = await R.currentPlayer();
      if (online) online.sendRaw("hello", { id: myProfile ? myProfile.id : null, name: myProfile ? myProfile.username : null, nonce: matchNonce });
      if (myProfile) {
        const r = await R.getRating(myProfile.id, "warboard-chess");
        const tier = R.rankTier(r.rating);
        _rankLine = `${myProfile.username} · ${r.rating} ${tier.name} · ${r.wins}W-${r.losses}L-${r.draws}D`;
      } else { _rankLine = "Playing unrated — sign in on the site to rank up"; }
      _repaintStatus();
    } catch (e) {}
  }
  function reportOnlineResult(outcome /* 'white'|'black'|'draw' */) {
    if (!netMode || !myProfile || !oppProfile || !matchNonce) return;
    const room = (online && online.net) ? online.net.room : "r";
    const matchId = "warboard-chess:" + room + ":" + matchNonce;
    const whiteId = (playerSide === "w") ? myProfile.id : oppProfile.id;
    const blackId = (playerSide === "w") ? oppProfile.id : myProfile.id;
    loadRatings().then((R) => R.reportResult("warboard-chess", whiteId, blackId, outcome, matchId).then((res) => {
      if (!res) return;
      const mine = (playerSide === "w") ? res.white : res.black;
      const delta = mine && mine.delta != null ? mine.delta : (mine && mine.after != null ? mine.after - (mine.before || 0) : 0);
      const after = mine && mine.after != null ? mine.after : null;
      if (after != null) {
        const tier = R.rankTier(after);
        banner(`${delta >= 0 ? "+" : ""}${delta} → ${after} (${tier.name})`, delta >= 0 ? 0x7CFC9A : 0xff8a6a, 3200);
      }
    }));
  }
  function _repaintStatus() { if (_lastStatus) onlineStatus(_lastStatus); }

  function buildOnlineIface() {
    return {
      parent: kernel.parent,
      gameId: "warboard-chess",
      onLobbyOpen: () => { if (orbit) orbit.autoRotate = false; },
      onLobbyBack: () => { netMode = false; phase = "menu"; onlineStatus(null); ui.hide(); shell && shell.start(); },
      onPeerMessage: (t, d) => {
        if (t === "flag" && d && (d.side === "w" || d.side === "b") && d.side !== playerSide) { timeForfeit(d.side); return; }   // the opponent's clock ran out
        if (t === "resign") { opponentResigned(); return; }
        if (t === "draw_offer" || t === "draw_accept" || t === "draw_decline" || t === "draw_withdraw") { onDrawMessage(t); return; }
        if (t === "hello" && d) {
          oppProfile = d.id ? { id: d.id, username: d.name || "Opponent" } : null;
          if (d.nonce && !matchNonce) matchNonce = d.nonce; // guest adopts host's nonce
          refreshUI();
        }
      },
      startGame: (isHost) => {
        netMode = true; suppressAI = true;
        playerSide = isHost ? "w" : "b";   // host plays White (moves first)
        aiSide = playerSide === "w" ? "b" : "w";
        onlineStatus({ myTurn: isHost, banner: isHost ? "You play White" : "You play Black", secsLeft: null });
        beginGame();
        setupRatingHandshake(isHost);
      },
      isMyTurn: () => !!sim && phase === "playing" && sim.turn === playerSide,
      isOver: () => phase === "ended",
      applyRemoteMove: (p) => { if (!p) return; return doMove(p.from, p.to, p.promo || undefined, true, p.clk); },
      randomMove: () => {
        if (!sim) return;
        const mv = sim.allLegalMoves(playerSide);
        if (mv.length) { const m = mv[(Math.random() * mv.length) | 0]; autoMove = true; doMove(m.from, m.to, m.promotion || undefined); autoMove = false; }
      },
      setStatus: (s) => onlineStatus(s),
      end: (victory, sub) => { phase = "ended"; clearInteraction(); onlineStatus(null); banner(victory ? "YOU WIN" : "YOU LOSE", victory ? 0x58d68d : 0xff6b57, 2400); setTimeout(() => { if (shell) shell.end(victory, sub || ""); }, 1400); },
      onError: (msg) => { try { console.warn("[online]", msg); } catch (e) {} },
    };
  }
  async function startOnline() {
    if (!_onlineApi) {
      const mod = await import("../net/ffg_online.js" + _V);
      _onlineApi = mod.installOnline(buildOnlineIface());
      online = _onlineApi.controller;
      // The shared module ships a 15-second per-TURN TurnClock that plays a RANDOM move when it expires.
      // Chess uses a proper per-GAME clock (chess_clock.js), so switch that one off for this game.
      online.clock = { total: 0, left: null, start() { return this; }, stop() {}, running() { return false; } };
      online._onTimeout = () => {};
    }
    netMode = true;
    _onlineApi.openLobby();
  }

  // ── F3 DEBUG overlay: FPS + DPR + draw calls + triangles + live piece count ──
  (function setupDebugOverlay() {
    const el = document.createElement("div");
    el.style.cssText = "position:fixed;left:10px;bottom:10px;z-index:9999;font:12px/1.55 ui-monospace,Menlo,Consolas,monospace;color:#8effc0;background:rgba(6,12,20,.74);border:1px solid rgba(120,220,180,.35);border-radius:8px;padding:7px 11px;pointer-events:none;white-space:pre;display:none";
    (kernel.parent || document.body).appendChild(el);
    let on = false, frames = 0, acc = 0, fps = 0, lo = 999;
    kernel.onUpdate((dt) => {
      if (!on) return;
      frames++; acc += dt; const inst = dt > 0 ? 1 / dt : 0; if (inst < lo) lo = inst;
      if (acc >= 0.5) { fps = Math.round(frames / acc); frames = 0; acc = 0; const _lo = Math.round(lo); lo = 999;
        const r = kernel.renderer, info = r && r.info;
        el.textContent = "FPS " + fps + "  (low " + _lo + ")\nDPR " + (r ? r.getPixelRatio().toFixed(2) : "?") +
          "\ndraw calls " + (info ? info.render.calls : "?") + "\ntriangles " + (info ? info.render.triangles.toLocaleString() : "?") +
          "\npieces " + Object.keys(pieceViews).length + "\nengine " + (engine.usingWorker ? "worker" : (engine.broken ? "fallback" : "idle")); }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "F3" || e.code === "F3") { e.preventDefault(); on = !on; el.style.display = on ? "block" : "none"; if (on) el.textContent = "FPS …"; }
    });
    window.__CHESS_DEBUG__ = { toggle: () => { on = !on; el.style.display = on ? "block" : "none"; return on; }, fps: () => fps };
  })();

  // ── controller + test affordances ────────────────────────────────────────────
  const controller = {
    get sim() { return sim; },
    theme: () => boardThemeKey,
    __test: {
      music: () => chessMusic.state(),
      start: () => { if (shell) { shell.hide(); shell.phase = "playing"; } return beginGame(); },
      state: () => ({
        phase, turn: sim ? sim.turn : null, busy, thinking, playerSide, level: aiLevel.id,
        engine: engine.usingWorker ? "worker" : (engine.broken ? "fallback" : "idle"),
        clock: clock.snapshot(), clockRunning: clock.runningSide(), clockOn: clock.enabled, gameResult,
        check: sim ? sim.inCheck(sim.turn) : false,
        status: sim ? sim.status() : null,
        pieces: Object.keys(pieceViews).length,
        sceneChildren: scene.children.length,
        theme: boardThemeKey,
        moveLog: moveLog.slice(),
      }),
      move: (from, to, promo) => doMove(H.fromAlgebraic(from), H.fromAlgebraic(to), promo),
      aiMove: () => aiTurn(),
      // normalised screen position (0..1, y down) of a square's centre — for orientation checks
      screen: (sqAlg) => { const s = H.fromAlgebraic(sqAlg), w = cell(fileOf(s), rankOf(s)); const v = new THREE.Vector3(w.x, TOP + 0.05, w.z).project(kernel.camera); return { x: (v.x + 1) / 2, y: (1 - v.y) / 2 }; },
      camAz: () => camAz(),
      rotate: (rad) => rotateView(rad),
      setSide: (s) => { prefs.side = s; },
      setBoardTheme: (k) => { applyBoardTheme(k, false); return boardThemeKey; },
      setTheme: (k) => (BOARD_THEMES[k] ? (applyBoardTheme(k, false), boardThemeKey) : boardThemeKey),   // legacy hook name
      setLevel: (id) => setAIDifficulty(id),
      setMinutes: (n) => { prefs.minutes = n; },
      offerDraw: () => offerDraw(),
      setDrawEval: (cp) => { drawEvalOverride = cp; },
      drawState: () => ({ pending: drawPending, offerBusy, lastDrawOfferPly, can: canOfferDraw() }),
      setClockMs: (side, ms) => clock.set(side, ms),
      // simulate an ONLINE opponent without a network: flip netMode, feed a remote move (with the opponent's clock) or a peer message
      setNet: (v) => { netMode = !!v; suppressAI = !!v; },
      remoteMove: (from, to, promo, clk) => doMove(H.fromAlgebraic(from), H.fromAlgebraic(to), promo, true, clk),
      peerMessage: (t, d) => buildOnlineIface().onPeerMessage(t, d),
      takeBack: () => takeBack(),
      resign: () => resignGame(),
      // play a FRESH game out to a resolution (random legal moves) — pure sim, never touches the live board
      autoResolve: () => {
        try {
          const g = new Chess(); let n = 0;
          while (n++ < 240) {
            const st = g.status(); if (st.checkmate || st.stalemate || st.draw) break;
            const mv = g.allLegalMoves(g.turn); if (!mv.length) break;
            const m = mv[(Math.random() * mv.length) | 0];
            if (!g.move(m.from, m.to, m.promotion).ok) break;
          }
          const st = g.status();
          const ended = !!(st.checkmate || st.stalemate || st.draw) || g.allLegalMoves(g.turn).length === 0 || n >= 240;
          return { ended, victory: !!st.checkmate && st.turn === "b", result: st.checkmate ? "checkmate" : st.stalemate ? "stalemate" : st.draw ? "draw" : "draw-by-length", moves: g.fullmove };
        } catch (e) { return { ended: false, err: String(e) }; }
      },
      // TEST-ONLY: play a deterministic move sequence (both sides), animated, WITHOUT the AI interjecting
      playLine: async (moves) => {
        suppressAI = true;
        try {
          for (const mv of moves) {
            let guard = 0; while (busy && guard++ < 300) { await new Promise((r) => setTimeout(r, 30)); }
            await doMove(H.fromAlgebraic(mv[0]), H.fromAlgebraic(mv[1]), mv[2]);
          }
        } finally { suppressAI = false; }
        let guard = 0; while (busy && guard++ < 300) { await new Promise((r) => setTimeout(r, 30)); }
        return true;
      },
      legal: (sqAlg) => (sim ? sim.legalMoves(H.fromAlgebraic(sqAlg)).map(algebraic) : []),
      counts: () => { let w = 0, b = 0; for (const id in pieceViews) { const v = pieceViews[id]; if (v.dead) continue; if (v.side === "w") w++; else b++; } return { w, b }; },
      busy: () => busy,
      // achievements: nothing is awarded by test-driven play unless a test turns this on
      ach: {
        list: () => ach.list().map((a) => ({ slug: a.slug, tier: a.tier, earned: a.earned })),
        has: (slug) => ach.has(slug),
        enable: (on) => { achTest = !!on; return achTest; },
        unlock: (slug) => { if (!achTest) return false; return ach.unlock(slug); },
        counters: () => ({ wins: ach.get("wins") }),
      },
    },
  };
  // every hook that plays or changes a game marks the session test-driven, so scripted moves can never award
  for (const k of ["start", "move", "aiMove", "playLine", "remoteMove", "peerMessage", "setNet", "offerDraw", "takeBack", "resign"]) {
    const f = controller.__test[k];
    controller.__test[k] = (...a) => { testDriven = true; return f(...a); };
  }
  return controller;
});
