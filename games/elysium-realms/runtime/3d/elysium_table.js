/**
 * FFG runtime — 3d/elysium_table.js  (ES module)
 * The things that sit on the table beside the realm: the face-down tile stack (with the tile you are about to lay on top of it),
 * the player's supply of pieces (followers + Guardians, which you drag onto a lit spot) and the scoring track with one marker per player.
 * All three are 3D objects anchored to fixed spots of the screen (they keep their pixel size while the camera moves), so they are
 * always within reach on every screen. The controller (ffg_elysium3d.js) decides what they show and handles the dragging.
 */
export function createTable(ctx) {
  const { kernel, THREE, W, E, seatColors, parent } = ctx, scene = kernel.scene, PI = Math.PI, T = W.T, SLAB = W.SLAB;
  const srgb = (t) => { if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; };
  const LIFT = 0.55;                                     // everything on the rack hovers a little above the table
  let th = null, lay = null, dirty = true;
  const rig = new THREE.Group(); scene.add(rig);
  const raycastOff = (o) => { o.raycast = () => {}; return o; };

  // ── DOM label for the stack: "37 tiles" ──────────────────────────────────────
  const label = document.createElement("div"); label.className = "cg-stk"; label.setAttribute("aria-live", "polite"); label.innerHTML = '<b></b><span>tiles left</span>'; parent.appendChild(label); label.style.display = "none";
  const labN = label.querySelector("b");

  // ── textures ────────────────────────────────────────────────────────────────
  function backTexture() {
    const S = 256, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), ring = "#" + (th.ring & 0xffffff).toString(16).padStart(6, "0");
    const grd = g.createLinearGradient(0, 0, S, S); grd.addColorStop(0, "#1c2a44"); grd.addColorStop(1, "#0d1424"); g.fillStyle = grd; g.fillRect(0, 0, S, S);
    g.strokeStyle = ring; g.globalAlpha = 0.9; g.lineWidth = 6; g.strokeRect(10, 10, S - 20, S - 20); g.lineWidth = 2; g.strokeRect(22, 22, S - 44, S - 44); g.globalAlpha = 1;
    g.translate(S / 2, S / 2); g.strokeStyle = ring; g.fillStyle = ring; g.lineWidth = 3;
    for (let i = 0; i < 8; i++) { g.save(); g.rotate(i * PI / 4); g.globalAlpha = 0.55; g.beginPath(); g.moveTo(0, -20); g.lineTo(10, -70); g.lineTo(0, -92); g.lineTo(-10, -70); g.closePath(); g.stroke(); g.restore(); }
    g.globalAlpha = 1; g.beginPath(); g.moveTo(0, -34); g.lineTo(28, 0); g.lineTo(0, 34); g.lineTo(-28, 0); g.closePath(); g.fill(); g.fillStyle = "#0d1424"; g.beginPath(); g.arc(0, 0, 9, 0, 7); g.fill();
    const t = new THREE.CanvasTexture(c); t.anisotropy = 8; return srgb(t);
  }
  function edgeTexture() {
    const c = document.createElement("canvas"); c.width = 8; c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#c9b48a"; g.fillRect(0, 0, 8, 64);
    for (let y = 0; y < 64; y += 4) { g.fillStyle = y % 8 ? "rgba(70,50,20,.55)" : "rgba(255,240,200,.35)"; g.fillRect(0, y, 8, 2); }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(1, 1); return srgb(t);
  }
  const hitMat = new THREE.MeshBasicMaterial({ visible: false }), hitGeo = new THREE.CylinderGeometry(0.62, 0.62, 1.8, 8);
  const backMat = new THREE.MeshStandardMaterial({ roughness: 0.6, metalness: 0.05 });
  const edgeMat = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  const plateMat = new THREE.MeshStandardMaterial({ color: 0x3a2a1a, roughness: 0.7, metalness: 0.08 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc9a24a, roughness: 0.3, metalness: 0.85, emissive: 0x4a3510, emissiveIntensity: 0.25 });

  // ── the stack ───────────────────────────────────────────────────────────────
  const stack = new THREE.Group(); rig.add(stack);
  const pile = new THREE.Mesh(new THREE.BoxGeometry(T * 0.98, 1, T * 0.98), [edgeMat, edgeMat, backMat, edgeMat, edgeMat, edgeMat]); pile.castShadow = true; pile.userData.stackPile = true; stack.add(pile);
  const pile2 = new THREE.Mesh(new THREE.BoxGeometry(T * 0.96, 0.12, T * 0.96), [edgeMat, edgeMat, backMat, edgeMat, edgeMat, edgeMat]); pile2.rotation.y = 0.06; stack.add(pile2);
  const tray = new THREE.Mesh(new THREE.BoxGeometry(T * 1.2, 0.14, T * 1.2), plateMat); tray.position.y = -0.08; tray.receiveShadow = true; raycastOff(tray); stack.add(tray);
  const halo = new THREE.Mesh(new THREE.RingGeometry(T * 0.62, T * 0.74, 40), new THREE.MeshBasicMaterial({ color: 0xbff3ff, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })); halo.rotation.x = -PI / 2; raycastOff(halo); stack.add(halo);
  let pileH = 1, count = 0;
  function setCount(n) {
    count = n; pileH = n <= 0 ? 0.001 : 0.22 + Math.min(n, 40) * 0.024; pile.visible = pile2.visible = n > 0; pile.scale.y = pileH; pile.position.y = pileH / 2; pile2.position.y = pileH + 0.06; pile2.visible = n > 1;
    labN.textContent = String(n); label.firstChild.nextSibling.textContent = n === 1 ? "tile left" : "tiles left"; if (hand) hand.o.g.userData.base = pileH + 0.14 + SLAB;
  }

  // ── the tile in hand (lies on top of the stack, flips face up when drawn) ───
  let hand = null;
  const backPlane = new THREE.PlaneGeometry(T * 0.97, T * 0.97);
  function drawTile(tid, aff, rot, animate) {
    dropHand(); const o = W.makeTileObj(tid, aff, rot, false); o.g.userData.hand = true;
    const back = new THREE.Mesh(backPlane, backMat); back.rotation.x = PI / 2; back.position.y = -SLAB - 0.006; raycastOff(back); o.g.add(back);
    o.g.traverse((m) => { if (m.isMesh) { m.castShadow = true; } });
    stack.add(o.g); const base = pileH + 0.14 + SLAB; o.g.position.set(0, base, 0); o.g.userData.base = base;
    hand = { o, state: "home", t: 0, held: false };
    if (animate) { hand.state = "flip"; hand.t = 0; o.g.rotation.x = PI; } else { o.g.rotation.x = 0; }
    return hand;
  }
  function dropHand() { if (!hand) return; stack.remove(hand.o.g); hand.o.g.traverse((m) => { if (m.isMesh && m.userData.tintMat) m.material.dispose(); }); hand = null; }
  const handObj = () => (hand ? hand.o : null);
  /** the hand tile leaves the stack (picked up by a player or the computer): returns its world pose so the controller can fly/animate it */
  function liftHand() {
    if (!hand) return null; const o = hand.o, wp = new THREE.Vector3(); o.g.getWorldPosition(wp); const sc = stack.scale.x;
    stack.remove(o.g); scene.add(o.g); o.g.position.copy(wp); o.g.scale.setScalar(sc); o.g.rotation.x = 0; o.g.rotation.z = 0; hand.held = true; hand.state = "held";
    return { x: wp.x, y: wp.y, z: wp.z, scale: sc, rotY: o.rg.rotation.y };
  }
  /** put a held tile back on the stack (animated) */
  function returnHand(done) {
    if (!hand) { done && done(); return; } const o = hand.o, g = o.g; if (!hand.held) { done && done(); return; }
    const from = g.position.clone(), s0 = g.scale.x; const to = new THREE.Vector3(); stack.getWorldPosition(to); to.y = stack.position.y + (pileH + 0.14 + SLAB) * stack.scale.x; hand.state = "returning";
    W.runFx(0.3, (t) => { const e = W.ease.out(t); g.position.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e + Math.sin(t * PI) * 0.8, from.z + (to.z - from.z) * e); g.scale.setScalar(s0 + (stack.scale.x - s0) * e); }, () => {
      if (hand && hand.o === o) { scene.remove(g); stack.add(g); g.position.set(0, pileH + 0.14 + SLAB, 0); g.scale.setScalar(1); hand.held = false; hand.state = "home"; W.tintTile(o, null); } done && done(); });
  }
  /** the tile has been laid on the board by the controller: the hand object is gone */
  function consumeHand() { if (!hand) return; const g = hand.o.g; scene.remove(g); stack.remove(g); hand = null; }

  // ── supply of pieces ────────────────────────────────────────────────────────
  const supply = new THREE.Group(); rig.add(supply);
  const plate = new THREE.Mesh(new THREE.BoxGeometry(1, 0.16, 1), plateMat); plate.receiveShadow = true; raycastOff(plate); supply.add(plate);
  const rail = new THREE.Mesh(new THREE.BoxGeometry(1, 0.1, 0.1), brassMat); raycastOff(rail); supply.add(rail);
  let supplySig = "", supplyItems = [], supplySeat = 0;
  const SUP_W = 9.4, SUP_D = 2.6;
  function setSupply(seat, followersLeft, guardians /* [{tier, out}] */, mark) {
    const sig = seat + "|" + followersLeft + "|" + guardians.map((g) => (g.out ? "x" : g.tier)).join(",") + "|" + (mark || "");
    if (sig === supplySig) return; supplySig = sig; supplySeat = seat;
    for (const it of supplyItems) { supply.remove(it.g); it.g.traverse((m) => { if (m.isMesh && m.userData.own) m.material.dispose(); }); } supplyItems = [];
    plate.scale.set(SUP_W, 1, SUP_D); plate.position.y = -0.02; rail.scale.set(SUP_W, 1, 1); rail.position.set(0, 0.1, SUP_D / 2 - 0.05);
    const col = seatColors[seat];
    // 6 followers in 2 rows of 3 (left), 2 Guardians (right)
    for (let i = 0; i < 6; i++) {
      const slot = new THREE.Vector3(-3.6 + (i % 3) * 1.3, 0.08, (i < 3 ? -0.55 : 0.55)); const have = i < followersLeft;
      const g = have ? W.buildMeeple(seat, "follower", 0, false) : slotMarker(col); g.position.copy(slot); if (have) { g.scale.setScalar(1.15); g.userData.slot = slot.clone(); g.userData.pick = { kind: "follower", idx: i }; const hb = new THREE.Mesh(hitGeo, hitMat); hb.position.y = 0.6; g.add(hb); } supply.add(g); supplyItems.push({ g, have, kind: "follower", idx: i, slot });
    }
    guardians.forEach((gd, i) => {
      const slot = new THREE.Vector3(1.5 + i * 1.9, 0.08, 0); const have = !gd.out;
      const g = have ? W.buildMeeple(seat, "guardian", gd.tier, false) : slotMarker(col); g.position.copy(slot); if (have) { g.scale.setScalar(1.1); g.userData.slot = slot.clone(); g.userData.pick = { kind: "guardian", idx: i }; const hb = new THREE.Mesh(hitGeo, hitMat); hb.position.y = 0.7; g.add(hb); } supply.add(g); supplyItems.push({ g, have, kind: "guardian", idx: i, slot });
    });
    supply.userData.col = col;
  }
  function slotMarker(col) { const g = new THREE.Group(); const m = new THREE.Mesh(new THREE.RingGeometry(0.26, 0.34, 20), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.4, side: THREE.DoubleSide, toneMapped: false })); m.rotation.x = -PI / 2; m.position.y = 0.02; m.userData.own = true; raycastOff(m); g.add(m); return g; }
  const supplyPickables = () => supplyItems.filter((it) => it.have).map((it) => it.g);
  const itemFor = (kind) => supplyItems.find((it) => it.have && it.kind === kind);
  /** take the first available piece of this kind out of the rack for dragging: returns {obj (world-space clone), item} */
  function liftPiece(kind, seat, tier) {
    const it = itemFor(kind); if (!it) return null; const wp = new THREE.Vector3(); it.g.getWorldPosition(wp);
    const g = W.buildMeeple(seat, kind, tier, false); g.position.copy(wp); g.scale.setScalar(rig.scale.x * supply.scale.x * 1.1); scene.add(g); it.g.visible = false; return { obj: g, item: it, from: wp };
  }
  function putBackPiece(held, done) {
    const it = held.item, g = held.obj, to = new THREE.Vector3(); it.g.getWorldPosition(to); const from = g.position.clone(), s0 = g.scale.x;
    W.runFx(0.28, (t) => { const e = W.ease.out(t); g.position.set(from.x + (to.x - from.x) * e, from.y + (to.y - from.y) * e + Math.sin(t * PI) * 0.7, from.z + (to.z - from.z) * e); g.scale.setScalar(s0 + (it.g.scale.x * supply.scale.x - s0) * e); }, () => { scene.remove(g); it.g.visible = true; done && done(); });
  }
  function discardHeld(held, success) { scene.remove(held.obj); if (held.item && !success) held.item.g.visible = true; }
  /** world point where a returning scored piece should land (the supply plate for the viewing seat) */
  function supplyWorld() { const v = new THREE.Vector3(); supply.getWorldPosition(v); return { x: v.x, y: v.y + 0.3, z: v.z, scale: supply.scale.x * 1.0 }; }

  // ── the scoring track ───────────────────────────────────────────────────────
  const track = new THREE.Group(); rig.add(track);
  const railBody = new THREE.Mesh(new THREE.BoxGeometry(1, 0.34, 1), plateMat); railBody.receiveShadow = true; raycastOff(railBody); track.add(railBody);
  const railInlay = new THREE.Mesh(new THREE.BoxGeometry(1, 0.06, 0.12), brassMat); raycastOff(railInlay); track.add(railInlay);
  const ticks = new THREE.Group(); track.add(ticks); const pawns = [];
  let trackRange = 0, trackW = 28, trackN = 0, trackLen = 28;
  const numTex = {};
  function numSprite(n) { const k = String(n); if (numTex[k]) return numTex[k]; const c = document.createElement("canvas"); c.width = 128; c.height = 64; const g = c.getContext("2d"); g.fillStyle = "#f2e2b5"; g.font = "bold 46px Georgia,serif"; g.textAlign = "center"; g.textBaseline = "middle"; g.shadowColor = "#000"; g.shadowBlur = 6; g.fillText(k, 64, 34); const t = srgb(new THREE.CanvasTexture(c)); numTex[k] = new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }); return numTex[k]; }
  function buildTicks(range) {
    while (ticks.children.length) { const ch = ticks.children[0]; ticks.remove(ch); if (ch.geometry) ch.geometry.dispose(); }
    trackRange = range; const L = trackLen;
    for (let v = 0; v <= range; v += 10) {
      const x = -L / 2 + L * v / range, tk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.62), brassMat); tk.position.set(x, 0.2, 0); raycastOff(tk); ticks.add(tk);
      const lab = new THREE.Sprite(numSprite(v)); lab.scale.set(3, 1.5, 1); lab.position.set(x, 1.6, 0.2); raycastOff(lab); ticks.add(lab);
    }
  }
  function ensurePawns(n) {
    while (pawns.length > n) { const p = pawns.pop(); track.remove(p.g); }
    while (pawns.length < n) {
      const i = pawns.length, g = new THREE.Group(), col = seatColors[i], m = new THREE.MeshStandardMaterial({ color: col, roughness: 0.3, metalness: 0.2, emissive: col, emissiveIntensity: 0.25 });
      const cone = new THREE.Mesh(new THREE.ConeGeometry(0.55, 1.3, 14), m); cone.position.y = 0.8; cone.castShadow = true; const ball = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 10), m); ball.position.y = 1.7; ball.castShadow = true; raycastOff(cone); raycastOff(ball);
      g.add(cone, ball); track.add(g); pawns.push({ g, x: 0, target: 0, bounce: 0, lane: i });
    }
  }
  let scoresNow = [];
  function setScores(arr) {
    scoresNow = arr.slice(); ensurePawns(arr.length); const mx = Math.max.apply(null, arr.concat([0])), range = Math.max(50, Math.ceil((mx + 8) / 10) * 10);
    if (range !== trackRange) buildTicks(range);
    arr.forEach((v, i) => { const x = -trackLen / 2 + trackLen * Math.min(v, range) / range; if (pawns[i].target !== x) { pawns[i].target = x; pawns[i].bounce = 1; } });
  }
  const pawnWorld = (seat) => { const p = pawns[seat]; if (!p) return null; const v = new THREE.Vector3(); p.g.getWorldPosition(v); v.y += 1.1 * track.scale.x; return v; };

  // ── anchoring to the screen ─────────────────────────────────────────────────
  const _va = new THREE.Vector3(), _vb = new THREE.Vector3();
  function px2world(cx, cy) { const r = kernel.renderer.domElement.getBoundingClientRect(), a = W.groundPoint(r.left + cx, r.top + cy, LIFT), b = W.groundPoint(r.left + cx + 100, r.top + cy, LIFT); if (!a || !b) return null; return { x: a.x, z: a.z, upp: Math.hypot(a.x - b.x, a.z - b.z) / 100 }; }
  function layout(l) { lay = l; dirty = true; }
  let _yaw = 0;
  function apply() {
    if (!lay) { rig.visible = false; return; } rig.visible = lay.show !== false; if (!rig.visible) { label.style.display = "none"; return; }
    const cam = kernel.camera, tg = ctx.orbitTarget(); _yaw = Math.atan2(cam.position.x - tg.x, cam.position.z - tg.z);
    if (lay.stack) { const p = px2world(lay.stack.x, lay.stack.y); if (p) { const k = Math.max(0.2, lay.stack.w * p.upp / T); stack.position.set(p.x, LIFT, p.z); if (!hand || !hand.held) stack.scale.setScalar(k); stack.userData.k = k; } }
    if (lay.supply) { const p = px2world(lay.supply.x, lay.supply.y); if (p) { const k = Math.max(0.2, lay.supply.w * p.upp / SUP_W); supply.position.set(p.x, LIFT, p.z); supply.rotation.y = _yaw; supply.scale.setScalar(k); } }
    if (lay.track) { const p = px2world(lay.track.x, lay.track.y); if (p) { const k = Math.max(0.2, lay.track.w * p.upp / trackLen); track.position.set(p.x, LIFT, p.z); track.rotation.y = _yaw; track.scale.setScalar(k); } }
    if (lay.track && !railBody.userData.sized) { railBody.userData.sized = 1; }
    railBody.scale.set(trackLen + 2.4, 1, 2.1); railInlay.scale.set(trackLen, 1, 1); railInlay.position.set(0, 0.2, -0.55);
    dirty = false;
  }
  function update(dt, time) {
    apply();
    // stack label
    if (lay && lay.stack && rig.visible && label) {
      const r = kernel.renderer.domElement.getBoundingClientRect(), pr = parent.getBoundingClientRect(); label.style.display = "block";
      label.style.left = (r.left - pr.left + lay.stack.x) + "px"; label.style.top = (r.top - pr.top + lay.stack.y - lay.stack.w * 0.78 - 18) + "px";
    }
    if (hand) {
      const o = hand.o, g = o.g;
      if (hand.state === "flip") { hand.t += dt / 0.5; const u = Math.min(1, hand.t), e = W.ease.out(u); g.rotation.x = PI * (1 - e); g.position.y = g.userData.base + Math.sin(u * PI) * 1.6; if (u >= 1) { hand.state = "home"; g.rotation.x = 0; g.position.y = g.userData.base; } }
      else if (hand.state === "home" && !hand.held) { g.position.y = g.userData.base + 0.05 + Math.sin(time * 2.4) * 0.04; }
      halo.material.opacity = hand && hand.state === "home" && !hand.held && hand.glow ? 0.35 + 0.2 * Math.sin(time * 4) : 0; halo.position.y = 0.06;
    } else halo.material.opacity = 0;
    for (const p of pawns) {
      const d = p.target - p.x; p.x += d * Math.min(1, dt * 4.5); p.bounce = Math.max(0, p.bounce - dt * 2.2);
      p.g.position.set(p.x, 0.17 + Math.sin(p.bounce * PI) * 0.7, -0.4 + ((p.lane % 3) - 1) * 0.3);
    }
  }
  /** a glowing orb flies from a point on the realm to a player's marker on the score track */
  function orbTo(from, seat, done) {
    const mat = new THREE.MeshBasicMaterial({ color: seatColors[seat], transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }), m = new THREE.Mesh(new THREE.SphereGeometry(0.34, 12, 10), mat); raycastOff(m); m.position.set(from.x, 1.4, from.z); scene.add(m);
    const trail = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 6), mat); raycastOff(trail); scene.add(trail);
    W.runFx(0.75, (t) => { const to = pawnWorld(seat); if (!to) return; const e = W.ease.smooth(t); m.position.set(from.x + (to.x - from.x) * e, 1.4 + (to.y - 1.4) * e + Math.sin(t * PI) * 3.4, from.z + (to.z - from.z) * e); trail.position.copy(m.position).lerp(new THREE.Vector3(from.x, 1.4, from.z), 0.12); m.scale.setScalar(1 + Math.sin(t * PI) * 0.6); mat.opacity = 0.95 - t * 0.2; }, () => { scene.remove(m); scene.remove(trail); mat.dispose(); m.geometry.dispose(); trail.geometry.dispose(); const p = pawns[seat]; if (p) p.bounce = 1; done && done(); });
  }
  function applyTheme(theme) {
    th = theme; backMat.map && backMat.map.dispose(); backMat.map = backTexture(); backMat.needsUpdate = true; if (!edgeMat.map) { edgeMat.map = edgeTexture(); edgeMat.needsUpdate = true; }
    plateMat.color.set(theme.table.edge === "#0a0505" ? 0x2a1a16 : theme.table.edge).multiplyScalar(1.5); halo.material.color.setHex(theme.ring);
  }
  function setGlow(on) { if (hand) hand.glow = !!on; }
  return { rig, stack, supply, track, applyTheme, layout, update, setCount, drawTile, dropHand, handObj, liftHand, returnHand, consumeHand, setSupply, supplyPickables, liftPiece, putBackPiece, discardHeld, supplyWorld, setScores, orbTo, pawnWorld, setGlow, stackScale: () => stack.userData.k || 1, stackPx: () => (lay && lay.stack ? lay.stack.w : 60), pileHeight: () => pileH, hasHand: () => !!hand, handState: () => (hand ? hand.state : null), isHeld: () => !!(hand && hand.held), supplyItems: () => supplyItems, stackWorld: () => { const v = new THREE.Vector3(); stack.getWorldPosition(v); return { x: v.x, y: v.y + (pileH + 0.14 + SLAB) * stack.scale.x, z: v.z }; } };
}
