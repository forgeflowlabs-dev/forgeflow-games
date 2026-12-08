/**
 * FFG runtime - 3d/tcp_table.js (ES module)
 * The Two Card Poker room: felt table with printed betting circles, padded rail, chips (stack / fly animations), cards (rounded,
 * flip / deal / lift), a stylised dealer / opponent, warm pendant light and a bokeh lounge behind. Everything is drawn in code
 * (canvas textures + three.js primitives): no image or model files, no licences.
 * Coordinates: table top is y = 0, the player sits on +z (camera side), the dealer on -z, the table is an ellipse A x B.
 */
import * as THREE from "three";

export const A = 9.0, B = 5.6;                             // table half axes (x, z)
export const SPOTS = {                                      // where chips and cards live (x, z)
  ante: { x: 0, z: 1.75 }, play: { x: 3.3, z: 1.75 }, pp: { x: -3.3, z: 1.75 },
  oppBet: { x: 0, z: -0.95 }, pot: { x: 0, z: 0.4 },
  bankMe: { x: -5.6, z: 3.3 }, bankOpp: { x: 5.6, z: -2.7 }, rack: { x: 0, z: -3.75 }, shoe: { x: 5.4, z: -2.2 }, muck: { x: -5.4, z: -2.0 },
};
export const CARD_W = 1.12, CARD_L = 1.56;
export const SLOTS = {                                      // card slots: [x, z]
  me0: [-0.72, 3.95], me1: [0.72, 3.95], opp0: [-0.72, -2.15], opp1: [0.72, -2.15],
  meX: [2.55, 3.95], oppX: [2.55, -2.15],                   // replacement card waiting beside the hand
};
export const DENOMS = [1000, 500, 100, 25, 5, 1];
const CHIP_STYLE = { 1: ["#ece7da", "#2b2b2b", "#bdb6a3"], 5: ["#c63a33", "#ffffff", "#8c211c"], 25: ["#2a9a5c", "#ffffff", "#17653a"], 100: ["#1e1f26", "#f1d98b", "#0b0b10"], 500: ["#6c3fa5", "#ffffff", "#42256b"], 1000: ["#e3b53d", "#2b1d00", "#a57b12"] };

const ease = { io: (x) => (x < 0.5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2), out: (x) => 1 - Math.pow(1 - x, 3), lin: (x) => x, back: (x) => { const c = 1.7; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); } };
const FELTS = { emerald: ["#0e5a3a", "#0a4a2f", "#177250"], midnight: ["#133a68", "#0d2c52", "#1d5290"], burgundy: ["#6a1629", "#521120", "#8b2339"] };
export const FELT_NAMES = Object.keys(FELTS);

function cv(w, h) { const c = document.createElement("canvas"); c.width = w; c.height = h; return [c, c.getContext("2d")]; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tex(c, srgb, aniso) { const t = new THREE.CanvasTexture(c); if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = aniso || 8; return t; }

// ---- suit glyphs (original paths) ----
function grainTex(n, amt, rep) { const [c, g] = cv(n, n); g.fillStyle = "#808080"; g.fillRect(0, 0, n, n); let q = 77; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < n * n * 0.9; i++) { const v = 128 + (r() - 0.5) * 255 * amt; g.fillStyle = "rgb(" + v + "," + v + "," + v + ")"; g.fillRect(r() * n, r() * n, 1.6, 1.6); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rep, rep); t.anisotropy = 4; return t; }
function woodTex() { const [c, g] = cv(512, 128); g.fillStyle = "#3a2214"; g.fillRect(0, 0, 512, 128); let q = 5; const r = () => (q = (q * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 160; i++) { const y = r() * 128; g.strokeStyle = "rgba(" + (r() < 0.5 ? "20,10,4" : "120,70,36") + "," + (0.12 + r() * 0.25) + ")"; g.lineWidth = 0.6 + r() * 2.2; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= 512; x += 64) g.lineTo(x, y + Math.sin(x * 0.02 + i) * 3); g.stroke(); } const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(10, 1); t.anisotropy = 8; return t; }
function suitPath(g, s, cx, cy, r) {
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
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  let speed = prefs.reducedMotion ? 6 : 1;                  // animation speed multiplier (reduced motion = near-instant)
  const anims = []; let clock = 0;
  function anim(dur, fn, ez) { return new Promise((res) => { const d = Math.max(0.001, dur / speed); anims.push({ t: 0, dur: d, fn, ez: ez || ease.io, res }); }); }
  const sleep = (s) => new Promise((r) => setTimeout(r, (s * 1000) / Math.min(speed, 3)));

  // ---------- lighting / room ----------
  kernel.scene.fog = null; scene.background = new THREE.Color(0x07080d);
  if (kernel.sun) { kernel.sun.intensity = 0.0; kernel.sun.castShadow = false; }
  scene.traverse((o) => { if (o.isHemisphereLight) { o.intensity = 0.85; o.color.set(0xffe9cf); o.groundColor.set(0x1a0f14); } });
  const lamp = new THREE.SpotLight(0xffe3b8, 1500, 0, 0.78, 0.7, 1.6); lamp.position.set(0, 15, 1.5); lamp.target.position.set(0, 0, 0.4);
  lamp.castShadow = true; lamp.shadow.mapSize.set(2048, 2048); lamp.shadow.bias = -0.0004; lamp.shadow.normalBias = 0.02; lamp.shadow.camera.near = 6; lamp.shadow.camera.far = 30;
  root.add(lamp, lamp.target);
  const rimL = new THREE.PointLight(0xff9a5a, 90, 40, 1.8); rimL.position.set(-10, 4, -3); root.add(rimL);
  const rimR = new THREE.PointLight(0x6aa8ff, 70, 40, 1.8); rimR.position.set(10, 4, -4); root.add(rimR);
  const front = new THREE.PointLight(0xffd9a8, 60, 30, 1.8); front.position.set(0, 5, 9); root.add(front);

  // room backdrop: gradient dome with soft bokeh lights
  { const [c, g] = cv(1024, 512); const gr = g.createLinearGradient(0, 0, 0, 512); gr.addColorStop(0, "#04050a"); gr.addColorStop(0.55, "#0c0a12"); gr.addColorStop(1, "#150d12"); g.fillStyle = gr; g.fillRect(0, 0, 1024, 512);
    let s = 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < 90; i++) { const x = r() * 1024, y = 120 + r() * 260, rad = 8 + r() * 26, warm = r() < 0.7; const rg = g.createRadialGradient(x, y, 0, x, y, rad); const col = warm ? "255,190,110" : "130,170,255"; rg.addColorStop(0, "rgba(" + col + "," + (0.05 + r() * 0.13) + ")"); rg.addColorStop(1, "rgba(" + col + ",0)"); g.fillStyle = rg; g.fillRect(x - rad, y - rad, rad * 2, rad * 2); }
    const dome = new THREE.Mesh(new THREE.SphereGeometry(70, 32, 16), new THREE.MeshBasicMaterial({ map: tex(c, true, 2), side: THREE.BackSide, fog: false })); dome.position.y = 8; root.add(dome); }

  // room floor: dark patterned carpet, lit by the pendant as a soft pool that fades to black (so the table sits in a real room)
  { const [c, g] = cv(512, 512); g.fillStyle = "#1b1216"; g.fillRect(0, 0, 512, 512);
    let q = 31; const r = () => (q = (q * 16807) % 2147483647) / 2147483647;
    g.strokeStyle = "rgba(190,140,80,.10)"; g.lineWidth = 2; for (let y = -32; y < 544; y += 64) for (let x = -32; x < 544; x += 64) { g.beginPath(); g.moveTo(x + 32, y); g.lineTo(x + 64, y + 32); g.lineTo(x + 32, y + 64); g.lineTo(x, y + 32); g.closePath(); g.stroke(); g.beginPath(); g.arc(x + 32, y + 32, 9, 0, 7); g.stroke(); }
    for (let i = 0; i < 9000; i++) { g.fillStyle = "rgba(" + (r() < 0.5 ? "255,225,190" : "0,0,0") + "," + r() * 0.07 + ")"; g.fillRect(r() * 512, r() * 512, 2, 2); }
    const t = tex(c, true, 8); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(9, 9);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(46, 64), new THREE.MeshStandardMaterial({ map: t, color: 0xb9a79a, roughness: 0.92, metalness: 0 })); floor.rotation.x = -Math.PI / 2; floor.position.y = -3.95; floor.receiveShadow = true; root.add(floor); }

  // ---------- table ----------
  const feltCanvas = cv(2048, 1280); let feltTex = null, feltMesh = null;
  let feltMode = "dealer";
  function drawFelt(name) {
    const [base, dark, light] = FELTS[name] || FELTS.emerald, [c, g] = feltCanvas, W = c.width, H = c.height;
    const rg = g.createRadialGradient(W / 2, H * 0.55, 60, W / 2, H / 2, W * 0.58); rg.addColorStop(0, light); rg.addColorStop(0.55, base); rg.addColorStop(1, dark); g.fillStyle = rg; g.fillRect(0, 0, W, H);
    let s = 99; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const id = g.getImageData(0, 0, W, H), d = id.data; for (let i = 0; i < d.length; i += 4) { const n = (r() - 0.5) * 16; d[i] += n; d[i + 1] += n; d[i + 2] += n; } g.putImageData(id, 0, 0);
    const X = (x) => (x / A + 1) / 2 * W, Z = (z) => (1 + z / B) / 2 * H, S = W / (2 * A);   // world -> canvas
    g.strokeStyle = "rgba(244,222,160,.8)"; g.fillStyle = "rgba(244,222,160,.9)"; g.lineWidth = 5; g.textAlign = "center"; g.textBaseline = "middle";
    const ring = (sp, rad, label, sub) => { g.beginPath(); g.arc(X(sp.x), Z(sp.z), rad * S, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(X(sp.x), Z(sp.z), (rad - 0.13) * S, 0, Math.PI * 2); g.lineWidth = 2; g.stroke(); g.lineWidth = 5; g.font = "700 " + Math.round(0.26 * S) + "px Georgia,serif"; g.fillText(label, X(sp.x), Z(sp.z) - 0.04 * S); if (sub) { g.font = "600 " + Math.round(0.15 * S) + "px 'Segoe UI',sans-serif"; g.fillText(sub, X(sp.x), Z(sp.z) + 0.3 * S); } };
    if (feltMode === "dealer") { ring(SPOTS.ante, 0.95, "ANTE"); ring(SPOTS.play, 0.95, "PLAY"); ring(SPOTS.pp, 0.95, "PAIR PLUS", "side bet"); } else ring(SPOTS.ante, 0.95, "BET");
    // arcs of text
    const arc = (txt, cz, rad, a0, a1, font, col, flip) => { g.save(); g.font = font; g.fillStyle = col; const n = txt.length; for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * (n === 1 ? 0.5 : i / (n - 1)); g.save(); g.translate(X(0) + Math.cos(a) * rad * S * (A / A), Z(cz) + Math.sin(a) * rad * S * 0.62); g.rotate(a + (flip ? -Math.PI / 2 : Math.PI / 2)); g.fillText(txt[i], 0, 0); g.restore(); } g.restore(); };
    g.font = "600 " + Math.round(0.19 * S) + "px 'Segoe UI',sans-serif"; g.fillStyle = "rgba(244,222,160,.7)";
    if (feltMode === "dealer") { g.fillText("DEALER QUALIFIES WITH QUEEN HIGH OR BETTER", X(0), Z(-0.05)); g.fillText("PAIR  >  FLUSH  >  STRAIGHT  >  HIGH CARD", X(0), Z(0.38)); } else g.fillText("PAIR  >  FLUSH  >  STRAIGHT  >  HIGH CARD  -  ONE SWAP", X(0), Z(0.38));
    g.font = "500 " + Math.round(0.16 * S) + "px 'Segoe UI',sans-serif"; g.fillStyle = "rgba(244,222,160,.5)"; g.fillText("PLAY CHIPS ONLY  -  NO REAL MONEY", X(0), Z(3.0));
    // pot / duel markers
    g.strokeStyle = "rgba(244,222,160,.28)"; g.setLineDash([14, 14]); g.lineWidth = 3; g.beginPath(); g.ellipse(X(0), Z(-0.95), 1.0 * S, 0.7 * S * 0.7, 0, 0, Math.PI * 2); g.stroke(); g.setLineDash([]);
    // card slots (subtle outlines)
    g.strokeStyle = "rgba(244,222,160,.22)"; g.lineWidth = 3;
    for (const k of ["me0", "me1", "opp0", "opp1"]) { const [x, z] = SLOTS[k]; rr(g, X(x) - CARD_W / 2 * S, Z(z) - CARD_L / 2 * S * (H / W) * (2 * A) / (2 * B) * 1.0, CARD_W * S, CARD_L * S * (H / W) * (A / B), 16); g.stroke(); }
    if (feltTex) feltTex.needsUpdate = true;
  }
  drawFelt(prefs.felt || "emerald");
  feltTex = tex(feltCanvas[0], true, aniso);
  feltMesh = new THREE.Mesh(new THREE.CircleGeometry(1, 96), new THREE.MeshStandardMaterial({ map: feltTex, roughness: 0.96, metalness: 0, bumpMap: grainTex(256, 0.9, 26), bumpScale: 1.4 })); feltMesh.rotation.x = -Math.PI / 2; feltMesh.scale.set(A, B, 1); feltMesh.receiveShadow = true; root.add(feltMesh);
  // padded leather rail (extruded ellipse ring) + wood skirt
  { const outer = new THREE.Shape(); outer.absellipse(0, 0, A + 0.95, B + 0.95, 0, Math.PI * 2, false, 0); const hole = new THREE.Path(); hole.absellipse(0, 0, A - 0.02, B - 0.02, 0, Math.PI * 2, true, 0); outer.holes.push(hole);
    const geo = new THREE.ExtrudeGeometry(outer, { depth: 0.18, bevelEnabled: true, bevelThickness: 0.28, bevelSize: 0.28, bevelSegments: 8, curveSegments: 96 });
    const [c, g] = cv(256, 256); g.fillStyle = "#2a1712"; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 1400; i++) { g.fillStyle = "rgba(255,255,255," + Math.random() * 0.05 + ")"; g.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
    const rail = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex(c, true, 4), color: 0x8a4230, roughness: 0.42, metalness: 0.06, bumpMap: grainTex(128, 0.8, 18), bumpScale: 2.2 })); rail.rotation.x = -Math.PI / 2; rail.position.y = -0.1; rail.castShadow = true; rail.receiveShadow = true; root.add(rail);
    const skirt = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.86, 1.4, 96), new THREE.MeshStandardMaterial({ map: woodTex(), color: 0xb08868, roughness: 0.38, metalness: 0.12 })); skirt.scale.set(A + 1.1, 1, B + 1.1); skirt.position.y = -0.85; root.add(skirt);
    const gold = new THREE.Mesh(new THREE.TorusGeometry(1, 0.012, 8, 128), new THREE.MeshStandardMaterial({ color: 0xe0b45a, metalness: 0.9, roughness: 0.25 })); gold.rotation.x = Math.PI / 2; gold.scale.set(A + 0.05, B + 0.05, 1); gold.position.y = 0.02; root.add(gold); }
  // pedestal
  { const ped = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 2.4, 4, 24), new THREE.MeshStandardMaterial({ color: 0x120a07, roughness: 0.6 })); ped.position.y = -3.4; root.add(ped); }
  // dealer's chip tray (decor + rack source)
  const rackGroup = new THREE.Group(); root.add(rackGroup);
  { const tray = new THREE.Mesh(new THREE.BoxGeometry(5.4, 0.12, 1.3), new THREE.MeshStandardMaterial({ color: 0x2a2f38, metalness: 0.7, roughness: 0.35 })); tray.position.set(SPOTS.rack.x, 0.06, SPOTS.rack.z); tray.receiveShadow = true; root.add(tray); }
  // card shoe
  { const shoe = new THREE.Group(); const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.6, 2.0), new THREE.MeshStandardMaterial({ color: 0x16120f, roughness: 0.35, metalness: 0.4 })); body.position.y = 0.3; body.castShadow = true; shoe.add(body);
    const slope = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.08, 1.7), new THREE.MeshStandardMaterial({ color: 0xe9e2d0, roughness: 0.6 })); slope.position.set(0, 0.64, 0); slope.rotation.x = 0.1; shoe.add(slope);
    const trim = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.05, 2.02), new THREE.MeshStandardMaterial({ color: 0xd2a84a, metalness: 0.9, roughness: 0.3 })); trim.position.y = 0.6; shoe.add(trim);
    shoe.position.set(SPOTS.shoe.x, 0, SPOTS.shoe.z); shoe.rotation.y = 0.35; root.add(shoe); }
  // dealer button
  const dealerButton = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.08, 40), [new THREE.MeshStandardMaterial({ color: 0xf2ead2, roughness: 0.4 }), new THREE.MeshStandardMaterial({ map: (() => { const [c, g] = cv(128, 128); g.fillStyle = "#f2ead2"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#2a1712"; g.font = "800 62px Georgia"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("D", 64, 68); g.strokeStyle = "#b98d2c"; g.lineWidth = 6; g.beginPath(); g.arc(64, 64, 54, 0, 7); g.stroke(); return tex(c); })() }), new THREE.MeshStandardMaterial({ color: 0xf2ead2 })]); dealerButton.position.set(2.7, 0.06, -3.5); dealerButton.castShadow = true; dealerButton.visible = false; root.add(dealerButton);

  // ---------- cards ----------
  let fourColor = !!prefs.fourColor; const faceCache = new Map();
  const backTex = (() => { const W = 358, H = 500, [c, g] = cv(W * 2, H * 2); g.scale(2, 2); g.clearRect(0, 0, W, H); rr(g, 0, 0, W, H, 30); g.fillStyle = "#f6f1e2"; g.fill(); rr(g, 16, 16, W - 32, H - 32, 18); const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, "#1c2b66"); gr.addColorStop(1, "#0f1a40"); g.fillStyle = gr; g.fill(); g.save(); rr(g, 16, 16, W - 32, H - 32, 18); g.clip(); g.strokeStyle = "rgba(235,200,110,.55)"; g.lineWidth = 2; for (let i = -H; i < W + H; i += 34) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + H, H); g.stroke(); g.beginPath(); g.moveTo(i, H); g.lineTo(i + H, 0); g.stroke(); } g.fillStyle = "rgba(235,200,110,.2)"; for (let y = 17; y < H; y += 34) for (let x = 17 + ((y / 34) % 2) * 17; x < W; x += 34) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.fill(); } g.restore();
    g.strokeStyle = "#e5c06a"; g.lineWidth = 3; rr(g, 30, 30, W - 60, H - 60, 12); g.stroke(); g.fillStyle = "#13204f"; g.beginPath(); g.ellipse(W / 2, H / 2, 70, 100, 0, 0, 7); g.fill(); g.strokeStyle = "#e5c06a"; g.lineWidth = 3; g.stroke(); g.fillStyle = "#e5c06a"; g.font = "800 54px Georgia"; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText("2", W / 2 - 22, H / 2 - 20); suitPath(g, 1, W / 2 + 22, H / 2 + 26, 22); g.fill(); g.font = "700 18px Georgia"; g.fillText("TWO CARD", W / 2, H / 2 + 76); return tex(c, true, aniso); })();
  function faceTex(id) {
    const key = id + (fourColor ? "q" : "t"); if (faceCache.has(key)) return faceCache.get(key);
    const r = 2 + (id % 13), s = Math.floor(id / 13), W = 358, H = 500, [c, g] = cv(W * 2, H * 2), col = SUIT_COL[fourColor ? "four" : "two"][s]; g.scale(2, 2);
    g.clearRect(0, 0, W, H); rr(g, 0, 0, W, H, 30); const gr = g.createLinearGradient(0, 0, W, H); gr.addColorStop(0, "#fffdf6"); gr.addColorStop(1, "#ece6d4"); g.fillStyle = gr; g.fill(); g.strokeStyle = "rgba(0,0,0,.18)"; g.lineWidth = 2; rr(g, 2, 2, W - 4, H - 4, 28); g.stroke();
    const label = RC[r] || String(r); g.fillStyle = col; g.textAlign = "center"; g.textBaseline = "middle";
    const corner = (flip) => { g.save(); if (flip) { g.translate(W, H); g.rotate(Math.PI); } g.font = "800 " + (label.length > 1 ? 62 : 74) + "px Georgia,serif"; g.fillText(label, 50, 62); suitPath(g, s, 50, 128, 21); g.fill(); g.restore(); };
    corner(false); corner(true);
    if (r >= 11) { g.save(); g.strokeStyle = col; g.lineWidth = 4; rr(g, 86, 90, W - 172, H - 180, 18); g.stroke(); g.globalAlpha = 0.1; g.fillStyle = col; rr(g, 86, 90, W - 172, H - 180, 18); g.fill(); g.globalAlpha = 1; g.fillStyle = col; g.font = "800 150px Georgia,serif"; g.fillText(label, W / 2, H / 2 - 30); suitPath(g, s, W / 2, H / 2 + 88, 44); g.fill(); g.restore(); }
    else if (r === 14) { g.fillStyle = col; suitPath(g, s, W / 2, H / 2, 86); g.fill(); g.fillStyle = "#fff"; g.globalAlpha = 0.5; g.font = "800 54px Georgia"; g.fillText("A", W / 2, H / 2 + 6); g.globalAlpha = 1; }
    else { const L = { 2: [[0, -1], [0, 1]], 3: [[0, -1], [0, 0], [0, 1]], 4: [[-1, -1], [1, -1], [-1, 1], [1, 1]], 5: [[-1, -1], [1, -1], [0, 0], [-1, 1], [1, 1]], 6: [[-1, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [1, 1]], 7: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [-1, 1], [1, 1]], 8: [[-1, -1], [1, -1], [0, -0.5], [-1, 0], [1, 0], [0, 0.5], [-1, 1], [1, 1]], 9: [[-1, -1], [1, -1], [-1, -0.33], [1, -0.33], [0, 0], [-1, 0.33], [1, 0.33], [-1, 1], [1, 1]], 10: [[-1, -1], [1, -1], [0, -0.6], [-1, -0.33], [1, -0.33], [-1, 0.33], [1, 0.33], [0, 0.6], [-1, 1], [1, 1]] }[r]; g.fillStyle = col;
      for (const [px, py] of L) { const x = W / 2 + px * 62, y = H / 2 + py * 128; g.save(); g.translate(x, y); if (py > 0.2) g.rotate(Math.PI); suitPath(g, s, 0, 0, 32); g.fill(); g.restore(); } }
    const t = tex(c, true, aniso); faceCache.set(key, t); return t;
  }
  const edgeMat = new THREE.MeshStandardMaterial({ color: 0xf1ecdc, roughness: 0.7 });
  const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_L), coreGeo = new THREE.BoxGeometry(CARD_W - 0.08, 0.016, CARD_L - 0.08);
  const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.5, alphaTest: 0.5 });
  const cards = new Set();
  function makeCard(id) {
    const grp = new THREE.Group(), core = new THREE.Mesh(coreGeo, edgeMat); core.castShadow = true; core.receiveShadow = true; grp.add(core);
    const fm = new THREE.MeshStandardMaterial({ map: id != null ? faceTex(id) : backTex, roughness: 0.45, alphaTest: 0.5 }), front = new THREE.Mesh(cardGeo, fm), back = new THREE.Mesh(cardGeo, backMat);
    front.rotation.x = -Math.PI / 2; front.position.y = 0.0095; back.rotation.x = Math.PI / 2; back.position.y = -0.0095; front.receiveShadow = back.receiveShadow = true; grp.add(front, back);
    grp.userData = { id, front, isCard: true, faceUp: false, slot: null }; grp.traverse((o) => { if (o !== grp) o.userData.card = grp; }); return grp;
  }
  function setCardId(card, id) { card.userData.id = id; card.userData.front.material.map = id != null ? faceTex(id) : backTex; card.userData.front.material.needsUpdate = true; }
  function setFourColor(v) { fourColor = !!v; cards.forEach((c) => { if (c.userData.id != null) setCardId(c, c.userData.id); }); }
  /** deal a new card from the shoe to slot [x,z]; resolves when it has landed. faceUp: whether it ends face up (it always travels face down). */
  async function dealCard(id, slot, opts) {
    opts = opts || {}; const c = makeCard(id); c.position.set(SPOTS.shoe.x, 0.5, SPOTS.shoe.z); c.rotation.set(0, 0.35, Math.PI); c.userData.slot = slot; root.add(c); cards.add(c);
    const x0 = c.position.x, z0 = c.position.z, ry0 = c.rotation.y, tx = slot[0], tz = slot[1], ty = opts.y || 0.012; if (opts.sound !== false) kernel.__sfx && kernel.__sfx.cardDeal();
    await anim(0.42, (e) => { c.position.x = x0 + (tx - x0) * e; c.position.z = z0 + (tz - z0) * e; c.position.y = 0.5 + (ty - 0.5) * e + Math.sin(e * Math.PI) * 0.9; c.rotation.y = ry0 + (0 - ry0) * e; }, ease.out);
    c.position.y = ty; c.userData.faceUp = false; if (opts.faceUp) await flip(c, true); return c;
  }
  /** flip a card about its long axis, with a little lift. */
  async function flip(card, up, opts) {
    if (card.userData.faceUp === up) return; card.userData.faceUp = up; const y0 = card.position.y, z0 = card.rotation.z, z1 = up ? 0 : Math.PI; const dir = (opts && opts.dir) || 1;
    if (!(opts && opts.silent) && kernel.__sfx) kernel.__sfx.cardFlip();
    await anim((opts && opts.dur) || 0.36, (e) => { card.rotation.z = z0 + (z1 - z0) * e * dir * (dir < 0 ? -1 : 1); card.position.y = y0 + Math.sin(e * Math.PI) * 0.9; }, ease.io); card.rotation.z = z1; card.position.y = y0;
  }
  /** slide an existing card to another slot (e.g. a swap replacement into the hand) */
  async function moveCard(card, slot, opts) { const x0 = card.position.x, z0 = card.position.z, y0 = card.position.y; card.userData.slot = slot; await anim((opts && opts.dur) || 0.4, (e) => { card.position.x = x0 + (slot[0] - x0) * e; card.position.z = z0 + (slot[1] - z0) * e; card.position.y = y0 + Math.sin(e * Math.PI) * 0.6; }, ease.io); card.position.y = (opts && opts.y) || 0.012; }
  async function muckCard(card) { const x0 = card.position.x, z0 = card.position.z, y0 = card.position.y, r0 = card.rotation.y; await anim(0.4, (e) => { card.position.x = x0 + (SPOTS.muck.x - x0) * e; card.position.z = z0 + (SPOTS.muck.z - z0) * e; card.position.y = y0 + Math.sin(e * Math.PI) * 0.8; card.rotation.y = r0 + e * 0.8; }, ease.io); removeCard(card); }
  function removeCard(card) { cards.delete(card); root.remove(card); card.traverse((o) => { if (o.material && o.material !== backMat && o.material !== edgeMat) o.material.dispose(); }); }
  async function sweepCards(list) { const arr = list ? list.slice() : Array.from(cards); await Promise.all(arr.map((c, i) => sleep(i * 0.05).then(() => muckCard(c)))); }
  function clearCardsNow() { Array.from(cards).forEach(removeCard); }
  function lift(card, on) { if (!card) return; card.userData.lifted = on; const y = on ? 0.55 : 0.012, y0 = card.position.y; anim(0.18, (e) => { card.position.y = y0 + (y - y0) * e; }, ease.out); }
  function tilt(card, a) { const a0 = card.rotation.x; anim(0.25, (e) => { card.rotation.x = a0 + (a - a0) * e; }, ease.out); }
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickCard(cx, cy, only) { const r = renderer.domElement.getBoundingClientRect(); ndc.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(ndc, camera); const list = (only || Array.from(cards)).flatMap((c) => c.children.slice(1)); const hit = ray.intersectObjects(list, false)[0]; return hit ? hit.object.userData.card : null; }

  // ---------- chips ----------
  const chipGeo = new THREE.CylinderGeometry(0.44, 0.44, 0.11, 40), chipMats = {};
  function chipMat(v) {
    if (chipMats[v]) return chipMats[v]; const [base, ink, edge] = CHIP_STYLE[v];
    const [sc, sg] = cv(256, 32); sg.fillStyle = base; sg.fillRect(0, 0, 256, 32); sg.fillStyle = v === 1 || v === 1000 ? "#555" : "#f5f1e4"; for (let i = 0; i < 8; i++) sg.fillRect(i * 32 + 4, 2, 22, 28);
    const sT = tex(sc, true, 4); sT.wrapS = THREE.RepeatWrapping;
    const [tc, tg] = cv(256, 256); tg.fillStyle = base; tg.fillRect(0, 0, 256, 256); tg.strokeStyle = ink; tg.globalAlpha = 0.9; tg.lineWidth = 12; tg.setLineDash([26, 20]); tg.beginPath(); tg.arc(128, 128, 112, 0, 7); tg.stroke(); tg.setLineDash([]); tg.globalAlpha = 1; tg.lineWidth = 4; tg.beginPath(); tg.arc(128, 128, 84, 0, 7); tg.stroke(); tg.fillStyle = ink; tg.textAlign = "center"; tg.textBaseline = "middle"; tg.font = "800 " + (String(v).length > 3 ? 56 : String(v).length > 2 ? 66 : 80) + "px Georgia,serif"; tg.fillText(String(v), 128, 134);
    const tT = tex(tc, true, aniso); const m = [new THREE.MeshStandardMaterial({ map: sT, roughness: 0.45 }), new THREE.MeshStandardMaterial({ map: tT, roughness: 0.4, metalness: 0.05 }), new THREE.MeshStandardMaterial({ map: tT, roughness: 0.4 })]; return (chipMats[v] = m);
  }
  const breakdown = (amt) => { const out = []; let a = Math.max(0, Math.round(amt)); for (const d of DENOMS) { const n = Math.floor(a / d); if (n) out.push([d, n]); a -= n * d; } return out; };
  function makeChip(v) { const m = new THREE.Mesh(chipGeo, chipMat(v)); m.castShadow = true; m.receiveShadow = true; m.userData.v = v; return m; }
  const piles = {};                                          // spot -> {group, amount}
  function pileOf(spot) { if (!piles[spot]) { const g = new THREE.Group(); g.position.set(SPOTS[spot].x, 0, SPOTS[spot].z); root.add(g); piles[spot] = { group: g, amount: 0 }; } return piles[spot]; }
  /** show `amount` as stacks at a spot (instantly). Visual cap: 5 piles, 16 chips tall */
  const bankBreakdown = (amt) => { const out = []; let rem = Math.max(0, Math.round(amt)); [500, 100, 25, 5, 1].forEach((d, i, a) => { const n = i === a.length - 1 ? Math.floor(rem / d) : Math.floor((rem * 0.5) / d); if (n > 0) { out.push([d, n]); rem -= n * d; } }); if (rem > 0) out.push([1, rem]); return out.slice(0, 5); };
  function setPile(spot, amount) {
    const p = pileOf(spot); p.amount = amount; while (p.group.children.length) { const c = p.group.children.pop(); p.group.remove(c); }
    let parts = (spot === "bankMe" || spot === "bankOpp") ? bankBreakdown(amount) : breakdown(amount); if (parts.length > 5) parts = parts.slice(0, 5);
    const n = parts.length, sp = spot === "bankMe" || spot === "bankOpp" ? 0.98 : 0.86;
    parts.forEach(([v, k], i) => { const x = (i - (n - 1) / 2) * sp, z = (i % 2) * 0.1, h = Math.min(k, 16); for (let j = 0; j < h; j++) { const c = makeChip(v); c.position.set(x + (Math.sin(j * 12.9) * 0.02), 0.06 + j * 0.112, z + Math.cos(j * 7.3) * 0.02); c.rotation.y = j * 1.3; p.group.add(c); } });
  }
  const pileAmount = (spot) => (piles[spot] ? piles[spot].amount : 0);
  /** fly a few representative chips from one spot to another; the destination pile is updated when they land. */
  async function flyChips(from, to, amount, o) {
    o = o || {}; const parts = breakdown(amount).slice(0, 3), list = []; parts.forEach(([v, k]) => { for (let i = 0; i < Math.min(k, 3); i++) list.push(v); });
    const fp = typeof from === "string" ? SPOTS[from] : from, tp = typeof to === "string" ? SPOTS[to] : to;
    if (kernel.__sfx) kernel.__sfx.chipThrow();
    const proms = list.slice(0, 7).map((v, i) => { const c = makeChip(v); c.position.set(fp.x, 0.4, fp.z); root.add(c); const jx = (Math.random() - 0.5) * 0.5, jz = (Math.random() - 0.5) * 0.5; return sleep(i * 0.06).then(() => anim(0.55, (e) => { c.position.x = fp.x + (tp.x + jx - fp.x) * e; c.position.z = fp.z + (tp.z + jz - fp.z) * e; c.position.y = 0.2 + Math.sin(e * Math.PI) * (o.arc || 1.7) * (1 - 0.3 * e); c.rotation.x = e * 6 * (i % 2 ? 1 : -1); c.rotation.z = e * 3; }, ease.out).then(() => { c.rotation.set(0, 0, 0); c.position.y = 0.06; if (kernel.__sfx && i % 2 === 0) kernel.__sfx.chip(2); setTimeout(() => root.remove(c), 120); })); });
    await Promise.all(proms); if (kernel.__sfx) kernel.__sfx.chipStack();
  }
  // dealer rack: static tidy columns
  { [[1000, 3], [500, 6], [100, 12], [25, 14], [5, 14], [1, 12]].forEach(([v, n], i) => { for (let j = 0; j < n; j++) { const c = makeChip(v); c.scale.setScalar(0.92); c.position.set(-2.1 + i * 0.84, 0.18 + j * 0.1, SPOTS.rack.z); rackGroup.add(c); } }); }

  // ---------- characters ----------
  function makeCharacter(o) {
    const g = new THREE.Group(), M = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r == null ? 0.6 : r, metalness: m || 0 });
    const skin = M(o.skin || 0xe0ac86, 0.7), shirt = M(o.shirt || 0xf4f1ea, 0.65), vest = M(o.vest || 0x16151c, 0.5), tie = M(o.tie || 0xb3202e, 0.5), hair = M(o.hair || 0x1d1410, 0.8);
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(1.05, 1.5, 8, 24), vest); torso.scale.set(1.15, 1, 0.75); torso.position.y = 1.4; torso.castShadow = true; g.add(torso);
    const bib = new THREE.Mesh(new THREE.BoxGeometry(0.9, 1.55, 0.2), shirt); bib.position.set(0, 1.9, 0.78); g.add(bib);
    const lapL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 1.5, 0.12), vest); lapL.position.set(-0.55, 1.9, 0.86); lapL.rotation.z = -0.18; g.add(lapL); const lapR = lapL.clone(); lapR.position.x = 0.55; lapR.rotation.z = 0.18; g.add(lapR);
    for (let i = 0; i < 3; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), M(0xd8b25a, 0.3, 0.8)); b.position.set(0, 1.35 - i * 0.28, 0.92); g.add(b); }
    const bow = new THREE.Group(); [-1, 1].forEach((s) => { const w = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.42, 16), tie); w.rotation.z = s * Math.PI / 2; w.position.x = s * 0.22; bow.add(w); }); const kn = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), tie); bow.add(kn); bow.position.set(0, 2.62, 0.86); g.add(bow);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.4, 16), skin); neck.position.y = 2.82; g.add(neck);
    const head = new THREE.Group(); head.position.y = 3.62; g.add(head);
    const skull = new THREE.Mesh(new THREE.SphereGeometry(0.72, 32, 24), skin); skull.scale.set(0.94, 1.08, 0.98); skull.castShadow = true; head.add(skull);
    const cap = new THREE.Mesh(new THREE.SphereGeometry(0.76, 32, 20, 0, Math.PI * 2, 0, Math.PI * (o.hairStyle === "slick" ? 0.42 : 0.5)), hair); cap.scale.set(0.96, 1.1, 1.0); cap.position.set(0, 0.04, -0.03); cap.rotation.x = -0.18; head.add(cap);
    if (o.hairStyle === "bun") { const bun = new THREE.Mesh(new THREE.SphereGeometry(0.3, 16, 12), hair); bun.position.set(0, 0.88, -0.35); head.add(bun); }
    if (o.hairStyle === "long") { const back = new THREE.Mesh(new THREE.SphereGeometry(0.74, 24, 16, 0, Math.PI * 2, Math.PI * 0.3, Math.PI * 0.55), hair); back.scale.set(0.98, 1.2, 0.9); back.position.set(0, -0.15, -0.18); head.add(back); }
    const eyes = []; [-1, 1].forEach((s) => { const w = new THREE.Mesh(new THREE.SphereGeometry(0.12, 14, 12), M(0xffffff, 0.3)); w.position.set(s * 0.26, 0.08, 0.62); w.scale.set(1, 1.1, 0.5); head.add(w); const p = new THREE.Mesh(new THREE.SphereGeometry(0.065, 12, 10), M(o.eye || 0x2a1a10, 0.3)); p.position.set(s * 0.26, 0.08, 0.68); head.add(p); eyes.push(p); const br = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.045, 0.06), hair); br.position.set(s * 0.26, 0.28, 0.63); br.rotation.z = -s * 0.12; head.add(br); const ear = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), skin); ear.position.set(s * 0.68, -0.02, 0); ear.scale.set(0.6, 1, 0.8); head.add(ear); });
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), skin); nose.position.set(0, -0.07, 0.7); nose.scale.set(0.9, 1, 1.1); head.add(nose);
    const smile = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.026, 8, 24, Math.PI), M(0x7a2a2a, 0.6)); smile.position.set(0, -0.28, 0.62); smile.rotation.z = Math.PI; head.add(smile);
    if (o.mustache) { const mu = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.34, 4, 8), hair); mu.rotation.z = Math.PI / 2; mu.position.set(0, -0.16, 0.7); head.add(mu); }
    if (o.glasses) { [-1, 1].forEach((s) => { const r = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 24), M(0x111111, 0.3, 0.6)); r.position.set(s * 0.26, 0.08, 0.7); head.add(r); }); const br = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.02, 0.02), M(0x111111)); br.position.set(0, 0.1, 0.72); head.add(br); }
    if (o.visor) { const v = new THREE.Mesh(new THREE.CylinderGeometry(0.78, 0.78, 0.1, 32, 1, false, -0.4, Math.PI * 0.9), M(o.visor, 0.5)); v.position.set(0, 0.42, 0.28); v.rotation.x = 0.25; head.add(v); }
    const arms = [];
    [-1, 1].forEach((s) => { const sh = new THREE.Group(); sh.position.set(s * 1.28, 2.3, 0.1); const up = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 1.0, 6, 14), vest); up.position.y = -0.62; up.castShadow = true; sh.add(up); const el = new THREE.Group(); el.position.y = -1.3; sh.add(el); const lo = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.95, 6, 14), shirt); lo.position.y = -0.55; lo.castShadow = true; el.add(lo); const hand = new THREE.Mesh(new THREE.SphereGeometry(0.25, 14, 12), skin); hand.position.y = -1.2; hand.scale.set(1, 0.7, 1.2); el.add(hand); sh.rotation.x = -0.05; sh.rotation.z = s * 0.22; g.add(sh); arms.push({ sh, el, hand, s }); });
    g.userData = { head, eyes, arms, bow, base: { head: head.rotation.clone() } }; g.traverse((m) => { if (m.isMesh) m.castShadow = true; });
    // nameplate
    return g;
  }
  const chars = { dealer: null };
  function setCharacter(opts) { if (chars.dealer) root.remove(chars.dealer); const c = makeCharacter(opts || {}); c.position.set(0, -0.55, -6.55); c.scale.setScalar(1.05); root.add(c); chars.dealer = c; c.userData.t0 = 0; c.userData.target = null; c.userData.deal = 0; return c; }
  setCharacter({});
  function characterLook(x, z) { const c = chars.dealer; if (c) c.userData.target = [x, z]; }
  /** the dealer's hand reaches out and back (cosmetic) */
  async function characterGesture(x, z, kind) { const c = chars.dealer; if (!c) return; const u = c.userData; u.gx = x; u.gz = z; u.gk = kind || "deal"; await anim(0.5, (e) => { u.deal = Math.sin(e * Math.PI); }, ease.lin); u.deal = 0; }
  function characterMood(m) { const c = chars.dealer; if (c) c.userData.mood = m; }

  // ---------- idle drift / dust ----------
  let dust = null; { const n = 90, p = new Float32Array(n * 3); for (let i = 0; i < n; i++) { p[i * 3] = (Math.random() - 0.5) * 26; p[i * 3 + 1] = Math.random() * 10; p[i * 3 + 2] = (Math.random() - 0.5) * 16; } const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.BufferAttribute(p, 3)); dust = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffe6b8, size: 0.06, transparent: true, opacity: 0.35, depthWrite: false })); root.add(dust); dust.visible = !prefs.reducedMotion; }

  // ---------- labels (DOM, projected from world space) ----------
  const labelLayer = document.createElement("div"); labelLayer.className = "tcp-labels"; (parent || document.body).appendChild(labelLayer);
  const labels = new Map(); const _v = new THREE.Vector3();
  function label(id, o) { let L = labels.get(id); if (!o) { if (L) { L.el.remove(); labels.delete(id); } return; } if (!L) { const el = document.createElement("div"); el.className = "tcp-lab"; labelLayer.appendChild(el); L = { el, pos: [0, 0, 0] }; labels.set(id, L); } if (o.html != null && L.html !== o.html) { L.el.innerHTML = o.html; L.html = o.html; } if (o.cls != null) L.el.className = "tcp-lab " + o.cls; if (o.at) L.pos = Array.isArray(o.at) ? o.at : [SPOTS[o.at].x + (o.dx || 0), (o.y || 0.2), SPOTS[o.at].z + (o.dz || 0)]; L.el.style.display = o.hidden ? "none" : ""; return L; }
  function updateLabels() { const w = renderer.domElement.clientWidth, h = renderer.domElement.clientHeight; labels.forEach((L) => { if (L.el.style.display === "none") return; _v.set(L.pos[0], L.pos[1], L.pos[2]).project(camera); L.el.style.transform = "translate(-50%,-50%) translate(" + ((_v.x * 0.5 + 0.5) * w).toFixed(1) + "px," + ((-_v.y * 0.5 + 0.5) * h).toFixed(1) + "px)"; L.el.style.opacity = _v.z < 1 ? "" : "0"; }); }
  const clearLabels = () => { labels.forEach((L) => L.el.remove()); labels.clear(); };

  // ---------- camera ----------
  const cam = { dist: 16, el: 0.95, tz: 0.6 };
  const KEYS = (portrait) => (portrait ? [[-9.9, 0, 0], [9.9, 0, 0], [0, 4.2, -6.7], [0, 0, 5.2], [-9.9, 0, 2.6], [9.9, 0, 2.6]] : [[-9.6, 0, 0], [9.6, 0, 0], [0, 3.9, -6.6], [0, 0, 5.0], [-9.6, 0, 3.4], [9.6, 0, 3.4]]);
  const _p = new THREE.Vector3();
  function place(dist, el, tz) { camera.position.set(0, Math.sin(el) * dist, tz + Math.cos(el) * dist); camera.lookAt(0, 0, tz); camera.updateMatrixWorld(); camera.updateProjectionMatrix(); }
  /** fit the table into the band of the viewport left free by the HUD (pad.top / pad.bottom pixels) */
  function layout(w, h, pad) {
    const asp = w / h, portrait = asp < 0.95; camera.aspect = asp; camera.fov = portrait ? 50 : 38; const top = (pad && pad.top) || 0, bottom = (pad && pad.bottom) || 0;
    const bandH = Math.max(120, h - top - bottom), bandCy = top + bandH / 2; cam.el = portrait ? 1.22 : 0.93; cam.tz = portrait ? 0.9 : 0.5;
    camera.clearViewOffset(); camera.updateProjectionMatrix();
    const keys = KEYS(portrait); let d = 9;
    for (; d < 60; d += 0.4) { place(d, cam.el, cam.tz); let ok = true; for (const k of keys) { _p.set(k[0], k[1], k[2]).project(camera); const sy = (-_p.y * 0.5 + 0.5) * h; if (Math.abs(_p.x) > 0.96 || sy < top + 4 || sy > h - bottom - 4) { ok = false; break; } } if (ok) break; }
    cam.dist = d; place(d, cam.el, cam.tz); cam.baseY = camera.position.y; cam.baseZ = camera.position.z;
    cam.w = w; cam.h = h; apply(0);
  }
  function apply(t) { const sx = prefs.reducedMotion ? 0 : Math.sin(t * 0.21) * 0.3, sy = prefs.reducedMotion ? 0 : Math.sin(t * 0.17) * 0.1; camera.position.set(sx, cam.baseY + sy, cam.baseZ); camera.lookAt(sx * 0.3, 0, cam.tz); camera.updateMatrixWorld(); }

  function update(dt) {
    clock += dt; for (let i = anims.length - 1; i >= 0; i--) { const a = anims[i]; a.t += dt; const x = Math.min(1, a.t / a.dur); try { a.fn(a.ez(x), x); } catch (e) { console.warn("[tcp] anim", e); } if (x >= 1) { anims.splice(i, 1); a.res(); } }
    const c = chars.dealer; if (c) { const u = c.userData, t = clock, br = prefs.reducedMotion ? 0 : Math.sin(t * 1.4) * 0.02; c.position.y = -0.55 + br; u.head.rotation.z = prefs.reducedMotion ? 0 : Math.sin(t * 0.6) * 0.03;
      if (u.target) { const dx = u.target[0] - c.position.x, dz = u.target[1] - c.position.z, yaw = Math.atan2(dx, -dz) * 0; const want = Math.max(-0.5, Math.min(0.5, Math.atan2(dx, Math.abs(dz)) * 0.6)); u.head.rotation.y += (want - u.head.rotation.y) * Math.min(1, dt * 4); u.head.rotation.x += ((0.18) - u.head.rotation.x) * Math.min(1, dt * 3); }
      const arm = u.arms[1]; if (arm) { const k = u.deal || 0; arm.sh.rotation.x = -0.05 - k * 1.25; arm.sh.rotation.z = 0.22 - k * 0.55 * Math.sign((u.gx || 0) + 0.001) * -0 - k * (((u.gx || 0) - c.position.x) * 0.02); arm.el.rotation.x = -k * 0.35; }
      const al = u.arms[0]; if (al) { al.sh.rotation.x = -0.05 + (u.mood === "think" ? -0.9 : 0); al.el.rotation.x = u.mood === "think" ? -1.2 : 0; } }
    dealerButton.rotation.y += dt * 0.0; if (dust && dust.visible) { dust.rotation.y += dt * 0.01; } apply(clock); updateLabels();
  }
  function setReduced(v) { prefs.reducedMotion = !!v; speed = v ? 6 : 1; if (dust) dust.visible = !v; }
  function setFelt(name) { prefs.felt = name; drawFelt(name); }
  function setFeltMode(m) { if (m !== feltMode) { feltMode = m; drawFelt(prefs.felt || "emerald"); } }
  function setShoeTarget() { /* reserved */ }
  function toScreen(x, y, z) { _v.set(x, y, z).project(camera); const r = renderer.domElement.getBoundingClientRect(); return { x: r.left + (_v.x * 0.5 + 0.5) * r.width, y: r.top + (-_v.y * 0.5 + 0.5) * r.height }; }

  return { root, anim, sleep, layout, update, makeCard, dealCard, flip, moveCard, muckCard, removeCard, sweepCards, clearCardsNow, lift, tilt, pickCard, setCardId, setFourColor, cards, faceTex, setPile, pileAmount, flyChips, breakdown, label, clearLabels, setCharacter, characterLook, characterGesture, characterMood, setReduced, setFelt, setFeltMode, dealerButton, toScreen, ease, THREE, get characters() { return chars; } };
}
