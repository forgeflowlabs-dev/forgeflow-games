/**
 * FFG runtime - 3d/pk_table.js (ES module)
 * The Poker room: an oval felt table for 2-9 seats (landscape = long axis across the screen, portrait = long axis up the screen),
 * padded rail, community-card row, per-seat hole cards / bet piles / dealer button, a pot pile, chips (stack + fly animations), cards
 * (deal / flip / lift / muck), warm pendant light and a bokeh lounge. Everything is drawn in code (canvas textures + three.js
 * primitives): no image or model files, no licences.
 * Coordinates (world): table top is y = 0, camera on +z, hero seat at the bottom (+z). The table is an ellipse a x b (x, z).
 * Seat k sits at angle phi = PI/2 + 2*PI*k/n (k = 0 is the hero), so seat 1 is on the hero's left, going clockwise seen from above.
 */
import * as THREE from "three";
const { paintBack, DECK_STYLE } = await import("./pk_skins.js" + new URL(import.meta.url).search);
const COS = window.FFG.sim.PKCosmetics;   // loaded by pk_game.js before this module

export const CARD_W = 1.12, CARD_L = 1.56;
export const DENOMS = [5000, 1000, 500, 100, 25, 5, 1];
const CHIP_STYLE = { 1: ["#ece7da", "#2b2b2b", "#bdb6a3"], 5: ["#c63a33", "#ffffff", "#8c211c"], 25: ["#2a9a5c", "#ffffff", "#17653a"], 100: ["#1e1f26", "#f1d98b", "#0b0b10"], 500: ["#6c3fa5", "#ffffff", "#42256b"], 1000: ["#e3b53d", "#2b1d00", "#a57b12"], 5000: ["#c7d3de", "#14202c", "#7a8896"] };
const ease = { io: (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2), out: (x) => 1 - Math.pow(1 - x, 3), lin: (x) => x };
const FELTS = Object.fromEntries(COS.FELTS.map((f) => [f.id, f.c]));
export const FELT_NAMES = Object.keys(FELTS);

function cv(w, h, rf) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d", rf ? { willReadFrequently: true } : undefined)]; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tex(c, srgb, aniso) { const t = new THREE.CanvasTexture(c); if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso || 8; return t; }
function grainTex(n, amt, rep) { const [c, g] = cv(n, n); g.fillStyle = "#808080"; g.fillRect(0, 0, n, n); let q = 77; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n * n * 0.9; i++) { const v = 128 + (r() - 0.5) * 255 * amt; g.fillStyle = "rgb(" + v + "," + v + "," + v + ")"; g.fillRect(r() * n, r() * n, 1.6, 1.6); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4; return t; }
function woodTex() { const [c, g] = cv(512, 128); g.fillStyle = "#3a2214"; g.fillRect(0, 0, 512, 128); let q = 5; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 160; i++) { const y = r() * 128; g.strokeStyle = "rgba(" + (r() < 0.5 ? "20,10,4" : "120,70,36") + "," + (0.12 + r() * 0.25) + ")"; g.lineWidth = 0.6 + r() * 2.2; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 512; x += 64) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 1); t.anisotropy = 8; return t; }
export function suitPath(g, s, cx, cy, r) {
  g.beginPath();
  if (s === 1) { g.moveTo(cx, cy + r * 0.95); g.bezierCurveTo(cx - r * 1.5, cy - r * 0.05, cx - r * 0.95, cy - r * 1.0, cx, cy - r * 0.38); g.bezierCurveTo(cx + r * 0.95, cy - r * 1.0, cx + r * 1.5, cy - r * 0.05, cx, cy + r * 0.95); }
  else if (s === 2) { g.moveTo(cx, cy - r * 1.05); g.quadraticCurveTo(cx + r * 0.28, cy - r * 0.35, cx + r * 0.85, cy); g.quadraticCurveTo(cx + r * 0.28, cy + r * 0.35, cx, cy + r * 1.05); g.quadraticCurveTo(cx - r * 0.28, cy + r * 0.35, cx - r * 0.85, cy); g.quadraticCurveTo(cx - r * 0.28, cy - r * 0.35, cx, cy - r * 1.05); }
  else if (s === 0) { g.moveTo(cx, cy - r * 1.05); g.bezierCurveTo(cx + r * 0.35, cy - r * 0.55, cx + r * 1.35, cy - r * 0.05, cx + r * 0.95, cy + r * 0.5); g.bezierCurveTo(cx + r * 0.7, cy + r * 0.85, cx + r * 0.2, cy + r * 0.75, cx + r * 0.1, cy + r * 0.48); g.quadraticCurveTo(cx + r * 0.12, cy + r * 0.85, cx + r * 0.42, cy + r * 1.05); g.lineTo(cx - r * 0.42, cy + r * 1.05); g.quadraticCurveTo(cx - r * 0.12, cy + r * 0.85, cx - r * 0.1, cy + r * 0.48); g.bezierCurveTo(cx - r * 0.2, cy + r * 0.75, cx - r * 0.7, cy + r * 0.85, cx - r * 0.95, cy + r * 0.5); g.bezierCurveTo(cx - r * 1.35, cy - r * 0.05, cx - r * 0.35, cy - r * 0.55, cx, cy - r * 1.05); }
  else { const k = r * 0.5; g.arc(cx, cy - r * 0.55, k, 0, Math.PI * 2); g.moveTo(cx + r * 0.95, cy + r * 0.28); g.arc(cx + r * 0.52, cy + r * 0.28, k, 0, Math.PI * 2); g.moveTo(cx - r * 0.07, cy + r * 0.28); g.arc(cx - r * 0.52, cy + r * 0.28, k, 0, Math.PI * 2); g.moveTo(cx, cy); g.quadraticCurveTo(cx + r * 0.05, cy + r * 0.75, cx + r * 0.42, cy + r * 1.05); g.lineTo(cx - r * 0.42, cy + r * 1.05); g.quadraticCurveTo(cx - r * 0.05, cy + r * 0.75, cx, cy); }
  g.closePath();
}
const SUIT_COL = { two: ["#15171c", "#c4252f", "#c4252f", "#15171c"], four: ["#15171c", "#c4252f", "#1b63c9", "#1d8a46"] };
const RC = { 11: "J", 12: "Q", 13: "K", 14: "A", 10: "10" };

export function createTable({ kernel, prefs, parent }) {
  const scene = kernel.scene, camera = kernel.camera, renderer = kernel.renderer;
  const root = new THREE.Group(); scene.add(root);
  const tableG = new THREE.Group(); root.add(tableG);       // geometry that depends on the oval (rebuilt on orientation change)
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let speed = prefs.reducedMotion ? 6 : (prefs.speed === "fast" ? 2.2 : 1);
  const anims = []; let clock = 0;
  function anim(dur, fn, ez) { return new Promise((res) => { const d = Math.max(0.001, dur / speed); anims.push({ t: 0, dur: d, fn, ez: ez || ease.io, res }); }); }
  const sleep = (s) => new Promise((r) => setTimeout(r, (s * 1000) / Math.min(speed, 3)));

  // ---------- lighting / room ----------
  kernel.scene.fog = null; scene.background = new THREE.Color(0x07080d);
  if (kernel.sun) { kernel.sun.intensity = 0.0; kernel.sun.castShadow = false; }
  scene.traverse((o) => { if (o.isHemisphereLight) { o.intensity = 0.85; o.color.set(0xffe9cf); o.groundColor.set(0x1a0f14); } });
  const lamp = new THREE.SpotLight(0xffe3b8, 1350, 0, 0.9, 0.7, 1.6); lamp.position.set(0, 16, 1.5); lamp.target.position.set(0, 0, 0.4);
  lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.02; lamp.shadow.camera.near = 6; lamp.shadow.camera.far = 32;
  root.add(lamp, lamp.target);
  const rimL = new THREE.PointLight(0xff9a5a, 90, 40, 1.8); rimL.position.set(-10, 4, -3); root.add(rimL);
  const rimR = new THREE.PointLight(0x6aa8ff, 70, 40, 1.8); rimR.position.set(10, 4, -4); root.add(rimR);
  const front = new THREE.PointLight(0xffd9a8, 60, 30, 1.8); front.position.set(0, 5, 9); root.add(front);
  { const [c, g] = cv(1024, 512); const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, "#04050a"); gr.addColorStop(0.55, "#0c0a12"); gr.addColorStop(1, "#150d12"); g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { const x = r() * 1024, y = 120 + r() * 260, rad = 8 + r() * 26, warm = r() < 0.7; const rg = g.createRadialGradient(x, y, 0, x, y, rad); const col = warm ? "255,190,110" : "130,170,255"; rg.addColorStop(0, "rgba(" + col + "," + (0.05 + r() * 0.13) + ")"); rg.addColorStop(1, "rgba(" + col + ",0)"); g.fillStyle = rg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), new THREE.MeshBasicMaterial({ map: tex(c, true, 2), side: THREE.BackSide, fog: false })); dome.position.y = 8; root.add(dome); }
  { const [c, g] = cv(512, 512); g.fillStyle = "#1b1216"; g.fillRect(0, 0, 512, 512);
    let q = 31; const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
    g.strokeStyle = "rgba(190,140,80,.10)"; g.lineWidth = 2; for (let y = -32; y < 544; y += 64) for (let x = -32; x < 544; x += 64) { g.beginPath(); g.moveTo(x + 32, y); g.lineTo(x + 64, y + 32); g.lineTo(x + 32, y + 64); g.lineTo(x, y + 32); g.closePath(); g.stroke(); g.beginPath(); g.arc(x + 32, y + 32, 9, 0, 7); g.stroke(); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = "rgba(" + (r() < 0.5 ? "255,225,190" : "0,0,0") + "," + r() * 0.07 + ")"; g.fillRect(r() * 512, r() * 512, 2, 2); }
    const t = tex(c, true, 8); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(46, 64), new THREE.MeshStandardMaterial({ map: t, color: 0xb9a79a, roughness: 0.92, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -3.95; floor.receiveShadow = true; root.add(floor); }
  { const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.4, 4, 24), new THREE.MeshStandardMaterial({ color: 0x120a07, roughness: 0.6 })); ped.position.y = -3.4; root.add(ped); }

  // ---------- geometry for the current orientation ----------
  const G = { a: 9.0, b: 5.6, portrait: false, n: 6 };
  const feltCanvas = cv(2048, 2048, true); let feltTex = null, feltMesh = null;
  // v3: modern padded rail in near-black leather (soft sheen, fine grain), dark walnut apron, thin brushed-brass inlay
  const railMat = (() => { const [c, g] = cv(256, 256); g.fillStyle = "#1d1f25"; g.fillRect(0, 0, 256, 256); let q = 3; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 2600; i++) { g.fillStyle = "rgba(255,255,255," + r() * 0.045 + ")"; g.fillRect(r() * 256, r() * 256, 1.5, 1.5); } return new THREE.MeshPhysicalMaterial({ map: tex(c, true, 4), color: 0x3a3d47, roughness: 0.5, metalness: 0.0, sheen: 0.6, sheenRoughness: 0.45, sheenColor: new THREE.Color(0x8d93a6), clearcoat: 0.25, clearcoatRoughness: 0.5, bumpMap: grainTex(128, 0.8, 18), bumpScale: 1.6 }); })();
  const skirtMat = new THREE.MeshStandardMaterial({ map: woodTex(), color: 0x6b4a36, roughness: 0.34, metalness: 0.1 }), goldMat = new THREE.MeshStandardMaterial({ color: 0xd9b36a, metalness: 0.95, roughness: 0.32 });
  const feltBump = grainTex(256, 0.9, 26);
  function drawFelt(name) {
    const [base, dark, light] = FELTS[name] || FELTS.emerald, [c, g] = feltCanvas, W = c.width, H = c.height, a = G.a, b = G.b;
    g.setTransform(1, 0, 0, 1, 0, 0);
    const rg = g.createRadialGradient(W / 2, H * 0.52, 60, W / 2, H / 2, W * 0.62); rg.addColorStop(0, light); rg.addColorStop(0.55, base); rg.addColorStop(1, dark); g.fillStyle = rg; g.fillRect(0, 0, W, H);
    let s = 99; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const id = g.getImageData(0, 0, W, H), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0);
    g.setTransform(W / (2 * a), 0, 0, H / (2 * b), W / 2, H / 2);                      // draw in world units
    g.strokeStyle = "rgba(244,222,160,.55)"; g.lineWidth = 0.05; g.beginPath(); g.ellipse(0, 0, a * 0.9, b * 0.9, 0, 0, Math.PI * 2); g.stroke(); g.lineWidth = 0.02; g.beginPath(); g.ellipse(0, 0, a * 0.89, b * 0.89, 0, 0, Math.PI * 2); g.stroke();
    // soft inner shadow under the rail + a gentle top light, so the cloth reads as a surface with depth rather than a flat colour
    { const sh = g.createRadialGradient(0, 0, 0.62, 0, 0, 1.0); sh.addColorStop(0, "rgba(0,0,0,0)"); sh.addColorStop(0.86, "rgba(0,0,0,.10)"); sh.addColorStop(1, "rgba(0,0,0,.42)");
      g.save(); g.scale(a, b); g.fillStyle = sh; g.beginPath(); g.arc(0, 0, 1, 0, Math.PI * 2); g.fill(); const hi = g.createRadialGradient(0, -0.15, 0, 0, -0.15, 0.75); hi.addColorStop(0, "rgba(255,244,220,.07)"); hi.addColorStop(1, "rgba(255,244,220,0)"); g.fillStyle = hi; g.fillRect(-1, -1, 2, 2); g.restore(); }
    g.fillStyle = "rgba(244,222,160,.5)"; g.textAlign = "center"; g.textBaseline = "middle";
    const tz = G.portrait ? b * 0.6 : b * 0.6;
    if (!G.portrait) { g.font = "700 0.2px 'Segoe UI','Segoe UI Variable Display',system-ui,-apple-system,Roboto,Arial,sans-serif"; if ("letterSpacing" in g) g.letterSpacing = "0.09px"; g.fillStyle = "rgba(255,240,205,.32)"; g.fillText("TEXAS HOLD'EM", 0, tz); g.font = "600 0.12px 'Segoe UI',system-ui,-apple-system,Roboto,Arial,sans-serif"; if ("letterSpacing" in g) g.letterSpacing = "0.035px"; g.fillStyle = "rgba(255,240,205,.24)"; g.fillText("PLAY CHIPS ONLY  \u00B7  NO REAL MONEY", 0, tz + 0.3); if ("letterSpacing" in g) g.letterSpacing = "0px"; }
    // five community-card outlines + the pot ring
    g.strokeStyle = "rgba(244,222,160,.26)"; g.lineWidth = 0.035;          // (the community-card slots are DOM now: see pk_ui.js)
    g.setTransform(1, 0, 0, 1, 0, 0); if (feltTex) feltTex.needsUpdate = true;
  }
  function buildTable() {
    while (tableG.children.length) { const o = tableG.children.pop(); tableG.remove(o); o.traverse((m) => { if (m.geometry) m.geometry.dispose(); }); }
    const a = G.a, b = G.b;
    drawFelt(prefs.felt || "emerald"); if (!feltTex) feltTex = tex(feltCanvas[0], true, aniso);
    feltMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.96, metalness: 0, bumpMap: feltBump, bumpScale: 1.4 })); feltMesh.rotation.x = -Math.PI / 2; feltMesh.scale.set(a, b, 1); feltMesh.receiveShadow = true; tableG.add(feltMesh);
    const outer = new THREE.Shape(); outer.absellipse(0, 0, a + 0.95, b + 0.95, 0, Math.PI * 2, false, 0); const hole = new THREE.Path(); hole.absellipse(0, 0, a - 0.02, b - 0.02, 0, Math.PI * 2, true, 0); outer.holes.push(hole);
    const rail = new THREE.Mesh(new THREE.ExtrudeGeometry(outer, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.28, bevelSegments: 8, curveSegments: 96 }), railMat); rail.rotation.x = -Math.PI / 2; rail.position.y = -0.1; rail.castShadow = true; rail.receiveShadow = true; tableG.add(rail);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.86, 1.4, 96), skirtMat); skirt.scale.set(a + 1.1, 1, b + 1.1); skirt.position.y = -0.85; tableG.add(skirt);
    const gold = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 128), goldMat); gold.rotation.x = Math.PI / 2; gold.scale.set(a + 0.05, b + 0.05, 1); gold.position.y = 0.02; tableG.add(gold);
  }

  // ---------- layout maths ----------
  const potZ = () => (G.potZ != null ? G.potZ : G.portrait ? 1.35 : 1.15);
  const boardZ = () => (G.portrait ? -0.55 : -0.4);
  const deckXZ = () => [0, G.portrait ? -1.75 : -1.6];
  function boardLayout() { const sc = G.portrait ? 0.74 : 0.98, step = CARD_W * sc + 0.14, z = G.portrait ? -0.35 : -0.25; return { sc, slots: [0, 1, 2, 3, 4].map((i) => [(i - 2) * step, z]) }; }
  // Portrait (phones / upright tablets): the five community cards span the table's width, so a seat level with the board is always covered.
  // Seats there use a plan instead of even rim angles: a left and a right column (one slot below the board band, one above), and a top row.
  // Slots are in table units (u = x / a, v = z / b); the seat's hole cards and bet keep pointing the same way (phi = atan2(v, u)).
  const PSLOT = { L1: [-1.3, 0.62], L2: [-1.3, -0.56], R2: [1.3, -0.56], R1: [1.3, 0.62] };
  const PTOP = { 1: [[0, -1.13]], 2: [[-0.5, -1.13], [0.5, -1.13]], 3: [[-0.86, -1.14], [0, -1.14], [0.86, -1.14]] };
  const PPLAN = { 1: [PTOP[1][0]], 2: [PSLOT.L2, PSLOT.R2], 3: [PSLOT.L2, PTOP[1][0], PSLOT.R2], 4: [PSLOT.L1, PSLOT.L2, PSLOT.R2, PSLOT.R1], 5: [PSLOT.L1, PSLOT.L2, PTOP[1][0], PSLOT.R2, PSLOT.R1],
    6: [PSLOT.L1, PSLOT.L2, ...PTOP[2], PSLOT.R2, PSLOT.R1], 7: [PSLOT.L1, PSLOT.L2, ...PTOP[3], PSLOT.R2, PSLOT.R1],
    // nine seats: four plates across do not fit a 390 px phone, so each side column takes a third seat and two sit at the top
    8: [PSLOT.L1, PSLOT.L2, [-1.3, -0.92], [-0.45, -1.14], [0.45, -1.14], [1.3, -0.92], PSLOT.R2, PSLOT.R1] };
  function seatGeom(k, n) {
    const slot = G.portrait && k > 0 && PPLAN[n - 1] ? PPLAN[n - 1][k - 1] : null;
    const phi = slot ? Math.atan2(slot[1], slot[0]) : Math.PI / 2 + (2 * Math.PI * k) / n, ex = Math.cos(phi), ez = Math.sin(phi), a = G.a, b = G.b, P = G.portrait, hero = k === 0;
    const rc = P ? 0.74 : 0.72, rbx = P ? 0.62 : 0.62, rbz = 0.46, sc = hero ? (P ? 1.12 : 1.0) : P ? 0.62 : 0.74;
    const cx = a * rc * ex, cz = b * rc * ez, sx = ex > 0.15 ? -1 : ex < -0.15 ? 1 : 0;       // fan toward the table centre
    const half = CARD_W * sc * 0.5 + 0.04, tilt = (hero ? 0 : 0.06);
    const hole = [[cx - half, cz, -tilt], [cx + half, cz, tilt]];
    const bet = [a * rbx * ex, b * rbz * ez];
    const tx = -ez, tz = ex, btn = [cx + tx * 0.0 + (hero ? -half - 0.95 : (ex >= 0 ? -1 : 1) * (half + 0.62)), cz + (hero ? 0 : (ez >= 0.5 ? -0.5 : ez <= -0.5 ? 0.5 : 0))];
    return { phi, ex, ez, plate: slot ? [a * slot[0], b * slot[1]] : [a * 1.0 * ex, b * 1.0 * ez], hole, bet, btn, sc, mid: [cx, cz] };
  }
  function setSeatCount(n) { G.n = n; }
  const seatPos = (k) => seatGeom(k, G.n);
  function spotXZ(name) {
    if (name === "pot") return [0, potZ()];
    let m = /^bet(\d+)$/.exec(name); if (m) return seatGeom(+m[1], G.n).bet;
    m = /^seat(\d+)$/.exec(name); if (m) return seatGeom(+m[1], G.n).mid;
    return [0, 0];
  }

  // ---------- cards ----------
  const faceCache = new Map();
  let backId = prefs.back || "classic", deckId = prefs.deck || (prefs.fourColor ? "four" : "classic");
  const backCv = cv(358 * 2, 500 * 2); const paintBackTex = () => { const g = backCv[1]; g.setTransform(2, 0, 0, 2, 0, 0); paintBack(g, 358, 500, backId); };
  paintBackTex(); const backTex = tex(backCv[0], true, aniso);
  function faceTex(id) {
    const key = id + deckId; if (faceCache.has(key)) return faceCache.get(key);
    const r = 2 + (id % 13), s = Math.floor(id / 13), W = 358, H = 500, [c, g] = cv(W * 2, H * 2), DS = DECK_STYLE[deckId] || DECK_STYLE.classic, col = DS.ink[s]; g.scale(2, 2);
    g.clearRect(0, 0, W, H); rr(g, 0, 0, W, H, 30); const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, DS.bg[0]); gr.addColorStop(1, DS.bg[1]); g.fillStyle = gr; g.fill(); g.strokeStyle = DS.edge; g.lineWidth = 2; rr(g, 2, 2, W - 4, H - 4, 28); g.stroke();
    // v3 face, the same layout as the DOM cards (pk_ui.js): large rank + suit in the top-left, one big pip bottom-right.
    // Big shapes stay readable when an opponent's card is only a few dozen pixels wide on a phone.
    const label = RC[r] || String(r); g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "alphabetic";
    const FONT = "'Segoe UI Variable Display','Segoe UI',system-ui,-apple-system,Roboto,'Helvetica Neue',Arial,sans-serif";
    g.font = "800 " + (label.length > 1 ? 126 : 150) + "px " + FONT; if ("letterSpacing" in g) g.letterSpacing = label.length > 1 ? "-12px" : "-4px";
    g.fillText(label, 89, label.length > 1 ? 136 : 142); if ("letterSpacing" in g) g.letterSpacing = "0px";
    suitPath(g, s, 89, 206, 42); g.fill();
    suitPath(g, s, 235, 377, 90); g.fill();
    const t = tex(c, true, aniso); faceCache.set(key, t); return t;
  }
  // card faces sit under a strong spotlight: at albedo 1.0 the white face goes past white and the AgX tone map washes red ink out to pink
  // (seen on opponents' shown cards). 0.8 keeps the face white and the inks saturated; a dimmed (losing) card goes darker, never paler.
  const FACE_K = 0.8, FACE_DIM = 0.42;
  // Card faces sample their texture with a -0.6 mip bias: a card seen small or at a slant (opponents' shown cards, the title-scene deal)
  // otherwise drops to a blurrier mip level than its on-screen size needs. Anisotropic filtering (tex(), 8x) keeps the bias from shimmering.
  const sharpFace = (sh) => { sh.fragmentShader = sh.fragmentShader.replace("#include <map_fragment>",
    "#ifdef USE_MAP\n  vec4 sampledDiffuseColor = texture2D( map, vMapUv, -0.6 );\n  diffuseColor *= sampledDiffuseColor;\n#endif"); };
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf1ecdc, roughness: 0.7 });
  const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_L), coreGeo = new THREE.BoxGeometry(CARD_W - 0.08, 0.016, CARD_L - 0.08);
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.5, alphaTest: 0.5 });
  const cards = new Set();
  function makeCard(id) {
    const grp = new THREE.Group(), core = new THREE.Mesh(coreGeo, edgeMat); core.castShadow = true; core.receiveShadow = true; grp.add(core);
    const fm = new THREE.MeshStandardMaterial({ map: id != null ? faceTex(id) : backTex, roughness: id != null ? (DECK_STYLE[deckId] || DECK_STYLE.classic).rough : 0.45, alphaTest: 0.5, emissive: 0xffd36a, emissiveIntensity: 0, color: new THREE.Color(FACE_K, FACE_K, FACE_K) }); fm.onBeforeCompile = sharpFace; fm.customProgramCacheKey = () => "pk-card-face"; const front = new THREE.Mesh(cardGeo, fm), back = new THREE.Mesh(cardGeo, backMat);
    front.rotation.x = -Math.PI / 2; front.position.y = 0.0095; back.rotation.x = Math.PI / 2; back.position.y = -0.0095; front.receiveShadow = back.receiveShadow = true; grp.add(front, back);
    grp.userData = { id, front, isCard: true, faceUp: false, slot: null, baseY: 0.012 }; grp.traverse((o) => { if (o !== grp) o.userData.card = grp; }); return grp;
  }
  function setCardId(card, id) { card.userData.id = id; card.userData.front.material.map = id != null ? faceTex(id) : backTex; card.userData.front.material.roughness = id != null ? (DECK_STYLE[deckId] || DECK_STYLE.classic).rough : 0.45; card.userData.front.material.needsUpdate = true; }
  function refreshFaces() { cards.forEach((c) => { if (c.userData.id != null) setCardId(c, c.userData.id); }); }
  function setFourColor(v) { setDeck(v ? "four" : "classic"); }
  function setDeck(id) { deckId = DECK_STYLE[id] ? id : "classic"; refreshFaces(); }
  function setBack(id) { backId = id; paintBackTex(); backTex.needsUpdate = true; }
  /** where a slot descriptor lives now: {kind:"hole",seat,j} | {kind:"board",j} -> {x,z,ry,sc} */
  function slotPose(s) {
    if (s.kind === "board") { const L = boardLayout(); return { x: L.slots[s.j][0], z: L.slots[s.j][1], ry: 0, sc: L.sc }; }
    const sg = seatGeom(s.seat, G.n), h = sg.hole[s.j]; return { x: h[0], z: h[1], ry: h[2], sc: sg.sc };
  }
  /** deal a card (face down; optionally flipped) from the deck to a slot; resolves when it has landed. */
  async function dealCard(id, slot, opts) {
    opts = opts || {}; const c = makeCard(id), d = deckXZ(); c.position.set(d[0], 0.5, d[1]); c.rotation.set(0, 0.35, Math.PI); c.scale.setScalar(0.6); c.userData.slot = slot; root.add(c); cards.add(c);
    const x0 = d[0], z0 = d[1], ry0 = c.rotation.y; if (opts.sound !== false) kernel.__sfx && kernel.__sfx.cardDeal();
    await anim(opts.dur || 0.38, (e) => { const p = slotPose(slot); c.position.x = x0 + (p.x - x0) * e; c.position.z = z0 + (p.z - z0) * e; c.position.y = 0.5 + (0.012 - 0.5) * e + Math.sin(e * Math.PI) * 0.9; c.rotation.y = ry0 + (p.ry - ry0) * e; c.scale.setScalar(0.6 + (p.sc - 0.6) * e); }, ease.out);
    const p = slotPose(slot); c.position.set(p.x, 0.012, p.z); c.rotation.y = p.ry; c.scale.setScalar(p.sc); c.userData.faceUp = false; c.userData.baseY = 0.012; if (opts.faceUp) await flip(c, true); return c;
  }
  async function flip(card, up, opts) {
    if (card.userData.faceUp === up) return; card.userData.faceUp = up; const y0 = card.position.y, z0 = card.rotation.z, z1 = up ? 0 : Math.PI;
    if (!(opts && opts.silent) && kernel.__sfx) kernel.__sfx.cardFlip();
    await anim((opts && opts.dur) || 0.36, (e) => { card.rotation.z = z0 + (z1 - z0) * e; card.position.y = y0 + Math.sin(e * Math.PI) * 0.9; }, ease.io); card.rotation.z = z1; card.position.y = y0;
  }
  function removeCard(card) { cards.delete(card); root.remove(card); card.traverse((o) => { if (o.material && o.material !== backMat && o.material !== edgeMat) o.material.dispose(); }); }
  /** a card leaves the table toward the middle (fold / burn / end of hand) */
  async function muckCard(card, to) { const x0 = card.position.x, z0 = card.position.z, y0 = card.position.y, r0 = card.rotation.y, d = to || deckXZ(); await anim(0.42, (e) => { card.position.x = x0 + (d[0] - x0) * e; card.position.z = z0 + (d[1] - z0) * e; card.position.y = y0 + Math.sin(e * Math.PI) * 0.8; card.rotation.y = r0 + e * 0.8; card.scale.setScalar(card.scale.x * (1 - e * 0.02)); }, ease.io); removeCard(card); }
  async function sweepCards(list) { const arr = list ? list.slice() : Array.from(cards); await Promise.all(arr.map((c, i) => sleep(i * 0.04).then(() => muckCard(c)))); }
  function clearCardsNow() { Array.from(cards).forEach(removeCard); }
  function lift(card, on, h) { if (!card) return; const y = on ? (h || 0.45) : 0.012, y0 = card.position.y; card.userData.lifted = on; anim(0.2, (e) => { card.position.y = y0 + (y - y0) * e; }, ease.out); }
  function glow(card, v) { if (card && card.userData.front) card.userData.front.material.emissiveIntensity = v; }
  function tiltCard(card, a) { const a0 = card.rotation.x; anim(0.25, (e) => { card.rotation.x = a0 + (a - a0) * e; }, ease.out); }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickCard(cx, cy, only) { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const list = (only || Array.from(cards)).flatMap((c) => c.children.slice(1)); const hit = ray.intersectObjects(list, false)[0]; return hit ? hit.object.userData.card : null; }
  // a small deck prop
  const deckProp = new THREE.Group(); { for (let i = 0; i < 9; i++) { const c = new THREE.Mesh(new THREE.BoxGeometry(CARD_W * 0.6, 0.02, CARD_L * 0.6), i === 8 ? backMat : edgeMat); c.position.set(Math.sin(i * 5) * 0.012, 0.012 + i * 0.02, Math.cos(i * 3) * 0.012); c.rotation.y = Math.sin(i * 7) * 0.05; c.castShadow = true; deckProp.add(c); } deckProp.children[8].material = [edgeMat, edgeMat, backMat, edgeMat, edgeMat, edgeMat]; root.add(deckProp); }
  // dealer button
  const dealerButton = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 40), [new THREE.MeshStandardMaterial({ color: 0xf2ead2, roughness: 0.4 }), new THREE.MeshStandardMaterial({ map: (() => { const [c, g] = cv(128, 128); g.fillStyle = "#f2ead2"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#2a1712"; g.font = "800 62px Georgia"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("D", 64, 68); g.strokeStyle = "#b98d2c"; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke(); return tex(c); })() }), new THREE.MeshStandardMaterial({ color: 0xf2ead2 })]); dealerButton.position.set(0, 0.06, -3); dealerButton.castShadow = true; dealerButton.visible = false; root.add(dealerButton);
  let buttonSeat = -1; const btnTarget = new THREE.Vector3();
  function setButton(k, instant) { buttonSeat = k; if (k < 0) { dealerButton.visible = false; return; } const p = seatGeom(k, G.n).btn; if (!dealerButton.visible || instant) { dealerButton.position.set(p[0], 0.06, p[1]); dealerButton.visible = true; } btnTarget.set(p[0], 0.06, p[1]); }
  // winner / acting rings on the felt
  const rings = new Map();
  function ring(k, kind, on) { // kind: "turn" | "win"
    const key = kind + k; let r = rings.get(key);
    if (!on) { if (r) { rings.delete(key); root.remove(r); r.geometry.dispose(); r.material.dispose(); } return; }
    if (r) return; const col = kind === "win" ? 0xffd36a : 0x7be3ff; r = new THREE.Mesh(new THREE.RingGeometry(0.78, 0.9, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.8, depthWrite: false })); r.rotation.x = -Math.PI / 2; r.scale.set(1.8, 1.0, 1); r.userData = { k, kind }; rings.set(key, r); root.add(r);
  }
  const clearRings = () => { Array.from(rings.keys()).forEach((key) => { const r = rings.get(key); rings.delete(key); root.remove(r); r.geometry.dispose(); r.material.dispose(); }); };

  // ---------- chips ----------
  const chipGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.11, 40), chipMats = {};
  function chipMat(v) {
    if (chipMats[v]) return chipMats[v]; const [base, ink] = CHIP_STYLE[v];
    const [sc, sg] = cv(256, 32); sg.fillStyle = base; sg.fillRect(0, 0, 256, 32); sg.fillStyle = v === 1 || v === 1000 || v === 5000 ? "#555" : "#f5f1e4"; for (let i = 0; i < 8; i++) sg.fillRect(i * 32 + 4, 2, 22, 28);
    const sT = tex(sc, true, 4); sT.wrapS = THREE.RepeatWrapping;
    const [tc, tg] = cv(256, 256); tg.fillStyle = base; tg.fillRect(0, 0, 256, 256); tg.strokeStyle = ink; tg.globalAlpha = 0.9; tg.lineWidth = 12; tg.setLineDash([26, 20]); tg.beginPath(); tg.arc(128, 128, 112, 0, 7); tg.stroke(); tg.setLineDash([]); tg.globalAlpha = 1; tg.lineWidth = 4; tg.beginPath(); tg.arc(128, 128, 84, 0, 7); tg.stroke(); tg.fillStyle = ink; tg.textAlign = "center"; tg.textBaseline = "middle"; tg.font = "800 " + (String(v).length > 3 ? 56 : String(v).length > 2 ? 66 : 80) + "px Georgia,serif"; tg.fillText(String(v), 128, 134);
    const tT = tex(tc, true, aniso); return (chipMats[v] = [new THREE.MeshStandardMaterial({ map: sT, roughness: 0.45 }), new THREE.MeshStandardMaterial({ map: tT, roughness: 0.4, metalness: 0.05 }), new THREE.MeshStandardMaterial({ map: tT, roughness: 0.4 })]);
  }
  const breakdown = (amt) => { const out = []; let a = Math.max(0, Math.round(amt)); for (const d of DENOMS) { const n = Math.floor(a / d); if (n) out.push([d, n]); a -= n * d; } return out; };
  function makeChip(v) { const m = new THREE.Mesh(chipGeo, chipMat(v)); m.castShadow = true; m.receiveShadow = true; m.userData.v = v; return m; }
  const piles = {};                                          // spot -> {group, amount}
  function pileOf(spot) { if (!piles[spot]) { const g = new THREE.Group(), p = spotXZ(spot); g.position.set(p[0], 0, p[1]); root.add(g); piles[spot] = { group: g, amount: 0 }; } return piles[spot]; }
  /** show `amount` as stacks at a spot (instantly). Visual cap: 4 piles, 14 chips tall */
  function setPile(spot, amount) {
    const p = pileOf(spot); p.amount = amount; while (p.group.children.length) { const c = p.group.children.pop(); p.group.remove(c); }
    let parts = breakdown(amount); if (parts.length > 4) parts = parts.slice(0, 4);
    const n = parts.length, sp = spot === "pot" ? 0.95 : 0.8;
    parts.forEach(([v, k], i) => { const x = (i - (n - 1) / 2) * sp, z = (i % 2) * 0.12, h = Math.min(k, 14); for (let j = 0; j < h; j++) { const c = makeChip(v); c.position.set(x + (Math.sin(j * 12.9) * 0.02), 0.06 + j * 0.112, z + Math.cos(j * 7.3) * 0.02); c.rotation.y = j * 1.3; p.group.add(c); } });
  }
  const pileAmount = (spot) => (piles[spot] ? piles[spot].amount : 0);
  function repositionPiles() { for (const s of Object.keys(piles)) { const p = spotXZ(s); piles[s].group.position.set(p[0], 0, p[1]); } }
  function clearPiles() { for (const s of Object.keys(piles)) setPile(s, 0); }
  /** fly a few representative chips between two spots ("pot", "bet3", "seat2") or [x,z] points; arrives, then resolves */
  async function flyChips(from, to, amount, o) {
    o = o || {}; const parts = breakdown(amount).slice(0, 3), list = []; parts.forEach(([v, k]) => { for (let i = 0; i < Math.min(k, 3); i++) list.push(v); });
    const fp = typeof from === "string" ? spotXZ(from) : from, tp = typeof to === "string" ? spotXZ(to) : to;
    if (kernel.__sfx) kernel.__sfx.chipThrow();
    const proms = list.slice(0, 7).map((v, i) => { const c = makeChip(v); c.position.set(fp[0], 0.4, fp[1]); root.add(c); const jx = (Math.random() - 0.5) * 0.5, jz = (Math.random() - 0.5) * 0.5; return sleep(i * 0.05).then(() => anim(o.dur || 0.5, (e) => { c.position.x = fp[0] + (tp[0] + jx - fp[0]) * e; c.position.z = fp[1] + (tp[1] + jz - fp[1]) * e; c.position.y = 0.2 + Math.sin(e * Math.PI) * (o.arc || 1.5) * (1 - 0.3 * e); c.rotation.x = e * 6 * (i % 2 ? 1 : -1); c.rotation.z = e * 3; }, ease.out).then(() => { c.rotation.set(0, 0, 0); c.position.y = 0.06; if (kernel.__sfx && i % 2 === 0) kernel.__sfx.chip(2); setTimeout(() => root.remove(c), 120); })); });
    await Promise.all(proms); if (kernel.__sfx) kernel.__sfx.chipStack();
  }

  // ---------- idle drift / dust ----------
  let dust = null; { const n = 90, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * 26; p[i * 3 + 1] = Math.random() * 10; p[i * 3 + 2] = (Math.random() - 0.5) * 16; } const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(p, 3)); dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffe6b8, size: 0.06, transparent: true, opacity: 0.35, depthWrite: false })); root.add(dust); dust.visible = !prefs.reducedMotion; }

  // ---------- labels (DOM, projected from world space; anchors follow orientation changes) ----------
  const labelLayer = document.createElement("div"); labelLayer.className = "pk-labels"; (parent || document.body).appendChild(labelLayer);
  const labels = new Map(); let labelSeq = 0; const _v = new THREE.Vector3();
  /** label(id, {html, cls, seat:k, dy | spot:"pot" | at:[x,y,z], hidden}) ; label(id) removes */
  function label(id, o) { let L = labels.get(id); if (!o) { if (L) { if (sizeObs) sizeObs.unobserve(L.el); L.el.remove(); labels.delete(id); } return; } if (!L) { const el = document.createElement("div"); el.className = "pk-lab"; labelLayer.appendChild(el); L = { el, uid: ++labelSeq, anchor: null, w: 0, h: 0, tf: "" }; labels.set(id, L); if (sizeObs) sizeObs.observe(el); } if (o.html != null && L.html !== o.html) { L.el.innerHTML = o.html; L.html = o.html; } if (o.cls != null && L.cls !== o.cls) { L.el.className = "pk-lab " + o.cls; L.cls = o.cls; }
    if (o.cls != null) { L.plate = /(^| )(plate|pot|amt|hand)\b/.test(o.cls); L.handLab = /(^| )hand\b/.test(o.cls); }   // these take part in settlePlates
    if (o.seat != null) { const k = o.seat, dy = o.dy || 0.3, dx = o.dx || 0, dz = o.dz || 0; L.anchor = () => { const sg = seatGeom(k, G.n); return [sg.plate[0] + dx, dy, sg.plate[1] + dz]; }; } else if (o.spot) { const sp = o.spot, dy = o.dy == null ? 0.3 : o.dy, dz = o.dz || 0, dx = o.dx || 0; L.anchor = () => { const p = spotXZ(sp); return [p[0] + dx, dy, p[1] + dz]; }; } else if (o.board) L.anchor = () => [0, 0.05, boardZ()]; else if (o.at) L.anchor = () => o.at;
    if (o.hidden != null) L.el.style.display = o.hidden ? "none" : ""; return L; }
  // Labels are centred on their anchor by their own measured size and snapped to WHOLE DEVICE PIXELS. The old
  // "translate(-50%,-50%) translate(956px,423.6px)" left the layer (and the community cards inside it) at fractional pixels, so the
  // compositor resampled every glyph: measured edge acutance 0.58 at DPR 2 even after the shadow fix. Sizes come from a ResizeObserver
  // (no layout reads in the frame loop); the transform is only written when it changes.
  const sizeObs = typeof ResizeObserver !== "undefined" ? new ResizeObserver((ents) => { for (const e of ents) { const L = [...labels.values()].find((x) => x.el === e.target); if (L) { L.w = e.target.offsetWidth; L.h = e.target.offsetHeight; } } }) : null;
  // Seat plates (and the pot and bet pills) then get a screen-space settle: on a narrow screen the community cards (a DOM row as wide as the table) and a full table's
  // plates can land on each other however the seats are placed in 3D, so a plate that would cover the board is moved off it (up or down,
  // whichever side its seat is on), plates that touch are pushed apart along their shorter overlap, and every plate stays inside the view.
  const PLATE_GAP = 6, _live = []; let labelTop = 0;   // labelTop: the HUD / status line end here (set by the game's layout pass)
  function setLabelTop(px) { labelTop = Math.max(0, px || 0); }
  function settlePlates(w, h) {
    const board = labels.get("board"), B = board && board.el.style.display !== "none" && board.w ? board : null, P = _live.filter((L) => L.plate && L.w);
    if (!P.length) return;
    const offBoard = (L) => { if (!B) return; const bx0 = B.cx - B.w / 2 - 4, bx1 = B.cx + B.w / 2 + 4, by0 = B.cy - B.h / 2 - 14, by1 = B.cy + B.h / 2 + 4;   // + the winning cards' 10 px lift and their ring (transforms are not in the measured box)
      if (L.cx + L.w / 2 <= bx0 - PLATE_GAP || L.cx - L.w / 2 >= bx1 + PLATE_GAP || L.cy + L.h / 2 <= by0 - PLATE_GAP || L.cy - L.h / 2 >= by1 + PLATE_GAP) return;
      L.cy = L.ay < B.cy ? by0 - PLATE_GAP - L.h / 2 : by1 + PLATE_GAP + L.h / 2; };
    const inView = (L) => { L.cx = Math.min(Math.max(L.cx, L.w / 2 + 8), w - L.w / 2 - 8); L.cy = Math.min(Math.max(L.cy, labelTop + L.h / 2 + 2), h - L.h / 2 - 2); };
    P.forEach((L) => { offBoard(L); inView(L); });
    const over = (a, b) => [(a.w + b.w) / 2 + PLATE_GAP - Math.abs(a.cx - b.cx), (a.h + b.h) / 2 + PLATE_GAP - Math.abs(a.cy - b.cy)];
    // push a pair apart along one axis, then re-apply the board keep-out and the screen edges; true if they no longer overlap
    const push = (a, b, ax) => { const [ox, oy] = over(a, b);
      if (ax === 0) { const d = (a.cx < b.cx ? -1 : 1) * ox / 2; a.cx += d; b.cx -= d; } else { const d = (a.cy < b.cy ? -1 : 1) * oy / 2; a.cy += d; b.cy -= d; }
      offBoard(a); inView(a); offBoard(b); inView(b); const [nx, ny] = over(a, b); return nx <= 0 || ny <= 0; };
    for (let it = 0; it < 10; it++) {
      let moved = false;
      for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
        const a = P[i], b = P[j], [ox, oy] = over(a, b);
        if (ox <= 0 || oy <= 0) continue; moved = true;
        // try the shorter way first; if the status-line ceiling, the board or a screen edge blocks it, go the other way
        const first = ox < oy ? 0 : 1, keep = [a.cx, a.cy, b.cx, b.cy];
        if (push(a, b, first)) continue;
        const tried = [a.cx, a.cy, b.cx, b.cy], left = Math.max(0, Math.min(...over(a, b)));
        [a.cx, a.cy, b.cx, b.cy] = keep;
        if (push(a, b, 1 - first)) continue;
        if (Math.max(0, Math.min(...over(a, b))) > left) [a.cx, a.cy, b.cx, b.cy] = tried;   // neither clears it: keep whichever left less overlap
      }
      if (!moved) break;
    }
  }
  // The settle makes either/or choices (which way, which axis). Run every frame, the slow camera drift tipped those choices back and
  // forth and a plate and a hand label swapped places many times a second. So it is solved only when the set of labels, a size, the
  // view or the ceiling changes (or an anchor really moves); in between each label keeps its offset from its anchor.
  const RESOLVE_PX = 24; let solvedFor = "";
  function placeLabels(w, h) {
    const P = _live.filter((L) => L.plate && L.w), B = labels.get("board");
    const key = [w, h, labelTop, B && B.el.style.display !== "none" ? B.w + "x" + B.h : "", ...P.map((L) => L.uid + ":" + L.w + "x" + L.h)].join("|");
    if (key !== solvedFor || P.some((L) => Math.abs(L.ax - L.sax) > RESOLVE_PX || Math.abs(L.ay - L.say) > RESOLVE_PX)) {
      solvedFor = key; settlePlates(w, h);
      P.forEach((L) => { L.sax = L.ax; L.say = L.ay; L.ox = L.cx - L.ax; L.oy = L.cy - L.ay; });
    } else P.forEach((L) => { L.cx = L.ax + L.ox; L.cy = L.ay + L.oy; });
  }
  function updateLabels() {
    const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight, dpr = window.devicePixelRatio || 1, snap = (v) => Math.round(v * dpr) / dpr;
    _live.length = 0;
    labels.forEach((L) => {
      if (L.el.style.display === "none" || !L.anchor) return; const p = L.anchor(); _v.set(p[0], p[1], p[2]).project(camera);
      if (!L.w) { L.w = L.el.offsetWidth; L.h = L.el.offsetHeight; }   // first frame of a new label: one read, then the observer keeps it
      L.cx = L.ax = (_v.x * 0.5 + 0.5) * w; L.cy = L.ay = (-_v.y * 0.5 + 0.5) * h; L.vis = _v.z < 1; _live.push(L);
    });
    placeLabels(w, h);
    for (const L of _live) {
      const tf = "translate(" + snap(L.cx - L.w / 2) + "px," + snap(L.cy - L.h / 2) + "px)";
      if (tf !== L.tf) { L.el.style.transform = tf; L.tf = tf; } const op = L.vis ? "" : "0"; if (L.el.style.opacity !== op) L.el.style.opacity = op;
    }
  }
  const clearLabels = () => { labels.forEach((L) => { if (sizeObs) sizeObs.unobserve(L.el); L.el.remove(); }); labels.clear(); };

  // ---------- camera / orientation ----------
  const cam = { dist: 16, el: 0.95, tz: 0.4, baseY: 10, baseZ: 10 };
  const _p = new THREE.Vector3();
  function place(dist, el, tz) { camera.position.set(0, Math.sin(el) * dist, tz + Math.cos(el) * dist); camera.lookAt(0, 0, tz); camera.updateMatrixWorld(); camera.updateProjectionMatrix(); }
  function reposition() { // every resting card / pile / button to the (possibly new) orientation
    cards.forEach((c) => { const s = c.userData.slot; if (!s || c.userData.moving) return; const p = slotPose(s); c.position.x = p.x; c.position.z = p.z; c.rotation.y = p.ry; c.scale.setScalar(p.sc); });
    repositionPiles(); if (buttonSeat >= 0) setButton(buttonSeat, true); const d = deckXZ(); deckProp.position.set(d[0], 0, d[1]); deckProp.rotation.y = 0.2;
  }
  /** fit the table into the band of the viewport left free by the HUD (pad.top / pad.bottom pixels); rebuilds the oval if the orientation changed */
  function layout(w, h, pad) {
    const asp = w / h, portrait = asp < 0.95; camera.aspect = asp; camera.fov = portrait ? 46 : 38; const top = (pad && pad.top) || 0, bottom = (pad && pad.bottom) || 0, left = (pad && pad.left) || 0, right = (pad && pad.right) || 0;
    if (portrait !== G.portrait || !feltMesh) { G.portrait = portrait; G.a = portrait ? 4.7 : 11.2; G.b = portrait ? 6.6 : 5.6; buildTable(); reposition(); }
    cam.el = portrait ? 1.42 : 0.93; cam.tz = portrait ? 0.3 : 0.45;
    camera.clearViewOffset(); camera.updateProjectionMatrix();
    const a = G.a, b = G.b, keys = []; for (let i = 0; i < 12; i++) { const t = (i / 12) * Math.PI * 2; keys.push([Math.cos(t) * (a + 0.5), 0, Math.sin(t) * (b + 0.6)]); } keys.push([0, 1.2, b + 0.4], [0, 1.2, -(b + 0.9)]);
    const bandH = Math.max(120, h - top - bottom), availW = Math.max(160, w - left - right); let d = 8, ext = null;
    for (; d < 70; d += 0.25) { place(d, cam.el, cam.tz); let mn = 1e9, mx = -1e9, ax = 0; for (const k of keys) { _p.set(k[0], k[1], k[2]).project(camera); const sy = (-_p.y * 0.5 + 0.5) * h; mn = Math.min(mn, sy); mx = Math.max(mx, sy); ax = Math.max(ax, Math.abs(_p.x)); } ext = { mn, mx }; if (ax * w / 2 + (portrait ? 46 : w < 900 ? 58 : 66) <= availW / 2 && mx - mn <= bandH - 6) break; }
    // slide the picture so the table sits in the middle of the free band (not the middle of the screen)
    const dy = (ext.mn + ext.mx) / 2 - (top + bandH / 2), dx = (right - left) / 2; if (Math.abs(dy) > 1 || Math.abs(dx) > 1) camera.setViewOffset(w, h, Math.round(dx), Math.round(dy), w, h);
    cam.dist = d; place(d, cam.el, cam.tz); cam.baseY = camera.position.y; cam.baseZ = camera.position.z; cam.w = w; cam.h = h; apply(0);
  }
  function apply(t) { const sx = prefs.reducedMotion ? 0 : Math.sin(t * 0.21) * 0.25, sy = prefs.reducedMotion ? 0 : Math.sin(t * 0.17) * 0.08; camera.position.set(sx, cam.baseY + sy, cam.baseZ); camera.lookAt(sx * 0.3, 0, cam.tz); camera.updateMatrixWorld(); }

  /** the DOM community cards are bhPx tall: put the pot pile just under them (world z), whatever the camera */
  function setBoardAnchor(bhPx) { const z0 = boardZ(), a = toScreen(0, 0, z0), c = toScreen(0, 0, z0 + 1), perZ = Math.max(8, Math.abs(c.y - a.y)); G.potZ = z0 + (bhPx / 2) / perZ + 0.62; repositionPiles(); return perZ; }
  function showDeck(v) { deckProp.visible = !!v; }
  function setVisible(card, on) { if (card) card.visible = !!on; }
  function dim(card, on) { if (card && card.userData.front) { card.userData.front.material.color.setScalar(on ? FACE_DIM : FACE_K); } }
  function update(dt) {
    clock += dt; for (let i = anims.length - 1; i >= 0; i--) { const a = anims[i]; a.t += dt; const x = Math.min(1, a.t / a.dur); try { a.fn(a.ez(x), x); } catch (e) { console.warn("[pk] anim", e); } if (x >= 1) { anims.splice(i, 1); a.res(); } }
    if (dealerButton.visible) { dealerButton.position.x += (btnTarget.x - dealerButton.position.x) * Math.min(1, dt * 7); dealerButton.position.z += (btnTarget.z - dealerButton.position.z) * Math.min(1, dt * 7); }
    rings.forEach((r) => { const sg = seatGeom(r.userData.k, G.n); r.position.set(sg.mid[0], 0.02, sg.mid[1]); const s = 1.0 + Math.sin(clock * 5) * 0.04; r.scale.set(1.8 * s * (sg.sc > 0.9 ? 1.25 : 0.9), 1.0 * s * (sg.sc > 0.9 ? 1.25 : 0.9), 1); r.material.opacity = 0.55 + Math.sin(clock * 5) * 0.25; });
    if (dust && dust.visible) dust.rotation.y += dt * 0.01; apply(clock); updateLabels();
  }
  /** a burned card slides off the deck and vanishes */
  async function burnCard() { const c = makeCard(null), d = deckXZ(); c.position.set(d[0], 0.3, d[1]); c.rotation.set(0, 0.2, Math.PI); c.scale.setScalar(0.6); c.userData.slot = null; c.userData.moving = true; root.add(c); cards.add(c); if (kernel.__sfx) kernel.__sfx.cardSlide(); await anim(0.32, (e) => { c.position.x = d[0] + 1.5 * e; c.position.y = 0.3 - 0.28 * e; c.rotation.y = 0.2 + e * 0.5; }, ease.out); await sleep(0.05); removeCard(c); }
  const setSpeed = (v) => { speed = v; };
  function setReduced(v) { prefs.reducedMotion = !!v; speed = v ? 6 : (prefs.speed === "fast" ? 2.2 : 1); if (dust) dust.visible = !v; }
  function setFelt(name) { prefs.felt = name; drawFelt(name); }
  function toScreen(x, y, z) { _v.set(x, y, z).project(camera); const r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (_v.x * 0.5 + 0.5) * r.width, y: r.top + (-_v.y * 0.5 + 0.5) * r.height }; }
  /** is anything still animating (used by tests to wait for the table to settle) */
  const busy = () => anims.length > 0;

  return { root, anim, sleep, layout, update, setLabelTop, makeCard, dealCard, flip, muckCard, removeCard, sweepCards, clearCardsNow, lift, glow, tilt: tiltCard, pickCard, setCardId, setFourColor, setDeck, setBack, cards, faceTex, setPile, pileAmount, clearPiles, flyChips, breakdown, label, clearLabels, cam, setReduced, setSpeed, burnCard, setFelt, setButton, ring, clearRings, setSeatCount, seatPos, spotXZ, boardLayout, slotPose, toScreen, ease, busy, THREE, geom: G, setBoardAnchor, setVisible, dim, boardZ, showDeck };
}
