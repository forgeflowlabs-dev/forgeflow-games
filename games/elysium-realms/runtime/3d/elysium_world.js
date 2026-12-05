/**
 * FFG runtime — 3d/elysium_world.js  (ES module)
 * The 3D world of Elysium Realms: sky + light + ground per look, laid tiles (painted top + props + element glyph),
 * the ghost tile, placement pads, piece markers, the Guardian / follower figures, feature highlights and small effects.
 * It draws what it is told; the rules live in sim/elysium_engine.js and the flow in ffg_elysium3d.js.
 * World units: one tile = T (3.0). Grid (x,y) -> world (x*T, 0, y*T)  (y grows south = +z).
 */
export const T = 3;
const SLAB = 0.3;

export function createWorld(ctx) {
  const { kernel, THREE, E, Art, Themes } = ctx, scene = kernel.scene;
  const maxAniso = (kernel.renderer.capabilities && kernel.renderer.capabilities.getMaxAnisotropy) ? kernel.renderer.capabilities.getMaxAnisotropy() : 4;
  const srgb = (t) => { if (THREE.SRGBColorSpace) t.colorSpace = THREE.SRGBColorSpace; return t; };
  let th = Themes.THEMES[Themes.DEFAULT_THEME], themeKey = Themes.DEFAULT_THEME;
  const PI = Math.PI, fx = []; let speed = 1;
  const ease = { out: (x) => 1 - Math.pow(1 - x, 3), smooth: (x) => x * x * (3 - 2 * x) };
  const seatColors = ctx.seatColors;

  // ── environment: sky, lights, ground, motes ────────────────────────────────
  const hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 0.7); scene.add(hemi);
  const amb = new THREE.AmbientLight(0xffffff, 0.2); scene.add(amb);
  const groundMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.95, metalness: 0 });
  function meadowTexture() {
    const c = document.createElement("canvas"); c.width = c.height = 512; const g = c.getContext("2d"), F = th.field, base = new THREE.Color(th.ground);
    g.fillStyle = "#" + base.getHexString(); g.fillRect(0, 0, 512, 512); let seed = 7; const r = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 160; i++) { g.fillStyle = r() < 0.5 ? F.b : F.c; g.globalAlpha = 0.035 + r() * 0.045; const ex = r() * 512, ey = r() * 512, rx = 30 + r() * 90, ry = 20 + r() * 60, rot = r() * 3; for (const ox of [-512, 0, 512]) for (const oy of [-512, 0, 512]) { g.beginPath(); g.ellipse(ex + ox, ey + oy, rx, ry, rot, 0, 7); g.fill(); } }
    g.globalAlpha = 0.3; for (let i = 0; i < 2400; i++) { g.strokeStyle = r() < 0.5 ? F.c : "#000"; g.lineWidth = 1; const x = r() * 512, y = r() * 512; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 4, y - 3 - r() * 5); g.stroke(); }
    g.globalAlpha = 1; const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(26, 26); t.anisotropy = 8; return srgb(t);
  }
  let scenery = null;
  function buildScenery() {
    if (scenery) { scene.remove(scenery); scenery.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    scenery = new THREE.Group(); const rnd = (() => { let a = 99; return () => { a = (a * 16807) % 2147483647; return a / 2147483647; }; })();
    const leaves = th.tree.leaves, parts = [];
    const put = (geo, color, x, y, z, sx, sy, sz) => { geo.scale(sx, sy, sz); geo.translate(x, y, z); const g2 = geo.toNonIndexed(); geo.dispose(); const n = g2.attributes.position.count, arr = new Float32Array(n * 3), c = new THREE.Color(color); for (let i = 0; i < n; i++) { arr[i * 3] = c.r; arr[i * 3 + 1] = c.g; arr[i * 3 + 2] = c.b; } g2.setAttribute("color", new THREE.BufferAttribute(arr, 3)); g2.deleteAttribute("uv"); parts.push(g2); };
    const trees = [];
    for (let i = 0; i < 230; i++) { const a = rnd() * 6.283, d = 46 + Math.pow(rnd(), 0.7) * 120, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 1.4 + rnd() * 2.6, lc = leaves[(rnd() * leaves.length) | 0]; trees.push({ x, z, s, lc }); }
    for (const t of trees) { put(new THREE.CylinderGeometry(0.25, 0.32, 1.6, 5), th.tree.trunk, t.x, 0.8 * t.s * 0.6, t.z, t.s * 0.6, t.s * 0.6, t.s * 0.6); for (let k = 0; k < 3; k++) put(new THREE.ConeGeometry(1.5 - k * 0.3, 1.8, 6), t.lc, t.x, (1.5 + k * 1.1) * t.s * 0.6 + 0.9, t.z, t.s * 0.6, t.s * 0.6, t.s * 0.6); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + rnd() * 0.3, d = 190 + rnd() * 40, rr = 24 + rnd() * 26; put(new THREE.SphereGeometry(1, 10, 6, 0, 6.283, 0, 1.5708), new THREE.Color(th.field.b).lerp(new THREE.Color(th.fog), 0.3 + rnd() * 0.2), Math.cos(a) * d, -2, Math.sin(a) * d, rr * 1.6, rr * (0.5 + rnd() * 0.5), rr * 1.2); }
    const merged = mergeG(parts); const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true })); mesh.castShadow = false; mesh.raycast = () => {}; scenery.add(mesh); scene.add(scenery);
  }
  const mergeG = (list) => ctx.merge(list);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(260, 48), groundMat); ground.rotation.x = -PI / 2; ground.position.y = -SLAB - 0.04; ground.receiveShadow = true; scene.add(ground);
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,0.9)"); r.addColorStop(0.5, "rgba(255,255,255,0.25)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return srgb(new THREE.CanvasTexture(c)); })();
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, color: 0xe8c877, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })); aura.rotation.x = -PI / 2; aura.position.y = -SLAB - 0.02; aura.raycast = () => {}; scene.add(aura);
  const MOTES = 90, moteGeo = new THREE.BufferGeometry(), motePos = new Float32Array(MOTES * 3), moteSeed = [];
  for (let i = 0; i < MOTES; i++) { motePos[i * 3] = (Math.random() - 0.5) * 70; motePos[i * 3 + 1] = Math.random() * 14; motePos[i * 3 + 2] = (Math.random() - 0.5) * 70; moteSeed.push([Math.random() * 6.28, 0.15 + Math.random() * 0.35]); }
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({ color: 0xfff1b8, size: 0.22, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false; scene.add(motes);
  let center = { x: 0, z: 0 }, extent = 8, sunDir = new THREE.Vector3();
  function applyTheme(key) {
    th = Themes.THEMES[key] || th; themeKey = key;
    scene.background = Themes.skyTexture(THREE, th);
    if (kernel.setEnvironment) kernel.setEnvironment(scene.background, 0.55);
    scene.fog = new THREE.Fog(th.fog, 90, 330);
    hemi.color.setHex(th.hemi[0]); hemi.groundColor.setHex(th.hemi[1]); hemi.intensity = th.hemi[2]; amb.intensity = th.amb;
    if (kernel.sun) { kernel.sun.color.setHex(th.sun); kernel.sun.intensity = th.sunI; kernel.sun.shadow.mapSize.set(2048, 2048); kernel.sun.shadow.bias = -0.0005; kernel.sun.shadow.normalBias = 0.04; sunDir.set(th.sunPos[0], th.sunPos[1], th.sunPos[2]); placeSun(); }
    kernel.renderer.toneMappingExposure = th.exposure;
    if (kernel.bloom) kernel.bloom.strength = th.bloom;
    if (groundMat.map) groundMat.map.dispose(); groundMat.map = meadowTexture(); groundMat.color.setHex(0xffffff); groundMat.needsUpdate = true; buildScenery(); aura.material.color.setHex(th.ring); moteMat.color.setHex(th.motes);
    mats.clear(); propMats.solid.color.setHex(0xffffff);
    return th;
  }
  function placeSun() { if (!kernel.sun) return; kernel.sun.position.set(center.x + sunDir.x, sunDir.y, center.z + sunDir.z); kernel.sun.target.position.set(center.x, 0, center.z); kernel.sun.target.updateMatrixWorld(); if (!kernel.sun.target.parent) scene.add(kernel.sun.target); }
  function setExtent(cx, cz, r) {
    center = { x: cx, z: cz }; extent = r; placeSun();
    if (kernel.sun) { const sc = kernel.sun.shadow.camera, d = r + 8; sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.near = 1; sc.far = 200; sc.updateProjectionMatrix(); }
    aura.position.x = cx; aura.position.z = cz; const s = Math.max(60, r * 3.4); aura.scale.set(s, s, 1); ground.position.x = cx; ground.position.z = cz;
  }

  // ── materials ──────────────────────────────────────────────────────────────
  const mats = new Map();
  const propMats = { solid: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.02, envMapIntensity: 0.6 }), glow: new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }) };
  propMats.glow.color.setScalar(1.5);
  const sideMat = new THREE.MeshStandardMaterial({ color: 0x4b3a26, roughness: 0.9 });
  function topMat(arch, pen, ghost) {
    const key = arch + ":" + pen + ":" + themeKey + ":" + (ghost ? "g" : "s"); let m = mats.get(key); if (m) return m;
    const p = Art.paintTile(arch, pen, th, 384), cm = srgb(new THREE.CanvasTexture(p.color)), bm = new THREE.CanvasTexture(p.bump);
    cm.anisotropy = maxAniso; bm.anisotropy = maxAniso;
    m = new THREE.MeshStandardMaterial({ map: cm, bumpMap: bm, bumpScale: 2.4, roughness: 0.82, metalness: 0, envMapIntensity: 0.45 });
    if (ghost) { m.transparent = true; m.opacity = 0.82; m.depthWrite = false; }
    mats.set(key, m); return m;
  }
  const glyphMats = {};
  function glyphMat(aff) { return glyphMats[aff] || (glyphMats[aff] = new THREE.MeshBasicMaterial({ map: srgb(new THREE.CanvasTexture(Art.glyphCanvas(aff, 128))), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false })); }
  const slabGeo = new THREE.BoxGeometry(T * 0.99, SLAB, T * 0.99);
  { // regroup the box into 2 draw groups (sides + bottom, top) instead of 6: fewer draw calls per tile
    const idx = slabGeo.index.array, gs = slabGeo.groups.slice(), out = new idx.constructor(idx.length); let o = 0;
    for (const gi of [0, 1, 3, 4, 5, 2]) { const gr = gs[gi]; for (let k = 0; k < gr.count; k++) out[o++] = idx[gr.start + k]; }
    idx.set(out); slabGeo.clearGroups(); slabGeo.addGroup(0, 30, 0); slabGeo.addGroup(30, 6, 1);
  }
  const glyphGeo = new THREE.PlaneGeometry(0.78, 0.78); glyphGeo.rotateX(-PI / 2);
  const ghostSide = new THREE.MeshStandardMaterial({ color: 0x4b3a26, roughness: 0.9, transparent: true, opacity: 0.82, depthWrite: false });

  // ── tiles ──────────────────────────────────────────────────────────────────
  const tiles = {};   // "x,y" -> obj
  const wp = (x, y) => [x * T, y * T];
  function makeTileObj(tid, aff, rot, ghost) {
    const tl = E.TILES[tid], g = new THREE.Group(), rg = new THREE.Group(); g.add(rg); rg.rotation.y = -rot * PI / 2;
    sideMat.color.setHex(th.side); ghostSide.color.setHex(th.side);
    const sm = ghost ? ghostSide : sideMat;
    const slab = new THREE.Mesh(slabGeo, [sm, topMat(tl.arch, tl.pen ? 1 : 0, ghost)]); slab.position.y = -SLAB / 2; slab.receiveShadow = !ghost; rg.add(slab);
    const pr = Art.buildProps(tl.arch, tl.pen ? 1 : 0, th, T);
    if (pr.solid) { const m = new THREE.Mesh(pr.solid, ghost ? ghostPropMat() : propMats.solid); m.castShadow = !ghost; m.receiveShadow = !ghost; m.raycast = () => {}; rg.add(m); }
    if (pr.glow) { const m = new THREE.Mesh(pr.glow, propMats.glow); m.raycast = () => {}; rg.add(m); }
    const gl = new THREE.Mesh(glyphGeo, glyphMat(aff)); gl.position.set(-1.05, 0.03, 1.05); gl.raycast = () => {}; gl.visible = ctx.prefs.glyphs !== false; g.add(gl);
    return { g, rg, gl, tid, aff, rot, ghost: !!ghost, slab };
  }
  let _gpm = null; const ghostPropMat = () => _gpm || (_gpm = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, transparent: true, opacity: 0.8, depthWrite: false }));
  function addTile(p, animate) {
    const key = p.x + "," + p.y; if (tiles[key]) removeTile(key);
    const o = makeTileObj(p.t, p.aff, p.rot, false); o.x = p.x; o.y = p.y; const [wx, wz] = wp(p.x, p.y);
    o.g.position.set(wx, 0, wz); scene.add(o.g); tiles[key] = o; o.g.userData.key = key;
    if (animate) {
      o.g.visible = true; const startY = 9, spin = (Math.random() < 0.5 ? -1 : 1) * 0.9;
      return new Promise((res) => runFx(0.55, (t) => {
        const e = ease.out(t), b = t > 0.8 ? Math.sin((t - 0.8) / 0.2 * PI) * 0.18 : 0;
        o.g.position.y = (1 - e) * startY + b; o.rg.rotation.y = -p.rot * PI / 2 + spin * (1 - e); o.g.scale.setScalar(0.92 + 0.08 * e);
      }, () => { o.g.position.y = 0; o.rg.rotation.y = -p.rot * PI / 2; o.g.scale.setScalar(1); res(); }));
    }
    return Promise.resolve();
  }
  function removeTile(key) { const o = tiles[key]; if (!o) return; scene.remove(o.g); delete tiles[key]; }
  function clearTiles() { for (const k of Object.keys(tiles)) removeTile(k); }
  function setAff(key, aff) { const o = tiles[key]; if (!o) return; o.aff = aff; o.gl.material = glyphMat(aff); }
  function setGlyphs(on) { for (const k in tiles) tiles[k].gl.visible = on; if (ghost) ghost.gl.visible = on; }
  function rebuildTiles(state) { clearTiles(); for (const k of state.order) addTile(state.board[k], false); }

  // ── ghost tile ─────────────────────────────────────────────────────────────
  let ghost = null, ghostRot = 0;
  function showGhost(tid, aff, x, y, rot, animate) {
    const same = ghost && ghost.tid === tid && ghost.aff === aff;
    if (!same) { hideGhost(); ghost = makeTileObj(tid, aff, rot, true); scene.add(ghost.g); ghost.g.userData.ghost = true; ghost.base = 0; ghostRot = rot; ghost.rg.rotation.y = -rot * PI / 2; }
    const [wx, wz] = wp(x, y);
    if (animate && same) { const from = { x: ghost.g.position.x, z: ghost.g.position.z }; runFx(0.18, (t) => { const e = ease.out(t); ghost.g.position.x = from.x + (wx - from.x) * e; ghost.g.position.z = from.z + (wz - from.z) * e; }, () => {}); } else ghost.g.position.set(wx, 0.35, wz);
    ghost.x = x; ghost.y = y;
    rotateGhost(rot, animate && same);
  }
  function rotateGhost(rot, animate) {
    if (!ghost) return;
    const fromA = ghost.rg.rotation.y; let toA = -rot * PI / 2; while (toA - fromA > PI) toA -= 2 * PI; while (fromA - toA > PI) toA += 2 * PI;
    ghost.rot = rot; ghostRot = rot;
    const gh = ghost;
    if (!animate) { gh.rg.rotation.y = toA; return; }
    runFx(0.22, (t) => { gh.rg.rotation.y = fromA + (toA - fromA) * ease.out(t); }, () => { gh.rg.rotation.y = toA; });
  }
  function hideGhost() { if (ghost) { scene.remove(ghost.g); ghost = null; } }
  const getGhost = () => ghost;
  function ghostToTile() { const gh = ghost; hideGhost(); return gh; }

  // ── pads (where the tile may go) ───────────────────────────────────────────
  const padTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); g.fillStyle = "rgba(255,255,255,0.20)"; g.beginPath(); g.roundRect ? g.roundRect(8, 8, 112, 112, 14) : g.rect(8, 8, 112, 112); g.fill(); g.strokeStyle = "rgba(255,255,255,0.95)"; g.lineWidth = 6; g.setLineDash([16, 10]); g.stroke(); return srgb(new THREE.CanvasTexture(c)); })();
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0xbff3ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const padSelMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const padHintMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0x7fb8ff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const padGeo = new THREE.PlaneGeometry(T * 0.9, T * 0.9); padGeo.rotateX(-PI / 2);
  let pads = [];
  function setPads(list, selected, hint) {
    for (const p of pads) scene.remove(p);
    pads = [];
    for (const c of list) {
      const m = new THREE.Mesh(padGeo, (selected && selected.x === c.x && selected.y === c.y) ? padSelMat : (hint && hint.x === c.x && hint.y === c.y ? padHintMat : padMat));
      const [wx, wz] = wp(c.x, c.y); m.position.set(wx, 0.04, wz); m.userData.pad = { x: c.x, y: c.y }; m.renderOrder = 3; scene.add(m); pads.push(m);
    }
  }
  const padObjs = () => pads;

  // ── piece markers (where a piece may go on the tile just laid) ─────────────
  const MARK_COL = { city: 0xffc94a, road: 0xffffff, field: 0x9be26a, temple: 0x8fe3ff };
  const rotPt = (u, v, k) => { for (let i = 0; i < k; i++) { const t = u; u = -v; v = t; } return [u, v]; };
  function segWorld(x, y, rot, arch, seg) { const a = Art.segAnchor(arch, seg), r = rotPt(a[0], a[1], rot), [wx, wz] = wp(x, y); return new THREE.Vector3(wx + r[0] * T, 0, wz + r[1] * T); }
  const ringGeo = new THREE.RingGeometry(0.4, 0.58, 28); ringGeo.rotateX(-PI / 2);
  const discGeo = new THREE.CircleGeometry(0.4, 24); discGeo.rotateX(-PI / 2);
  const hitGeo = new THREE.CircleGeometry(0.95, 14); hitGeo.rotateX(-PI / 2);
  const hitMat = new THREE.MeshBasicMaterial({ visible: false });
  let markers = [];
  function showMarkers(p, options, selSeg) {
    clearMarkers(); const A = E.ARCH[E.TILES[p.t].arch];
    for (const o of options) {
      const pos = segWorld(p.x, p.y, p.rot, A.id, o.seg), col = MARK_COL[o.type] || 0xffffff, g = new THREE.Group();
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide }));
      const disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.28, depthWrite: false, blending: THREE.AdditiveBlending }));
      const hit = new THREE.Mesh(hitGeo, hitMat); hit.userData.marker = o.seg;
      g.add(disc, ring, hit); g.position.set(pos.x, 0.55, pos.z); g.renderOrder = 6; ring.renderOrder = 6; disc.renderOrder = 6;
      g.userData = { seg: o.seg, type: o.type, ring, disc, sel: o.seg === selSeg }; scene.add(g); markers.push(g);
      if (g.userData.sel) { ring.scale.setScalar(1.25); disc.material.opacity = 0.6; }
    }
  }
  function clearMarkers() { for (const m of markers) scene.remove(m); markers = []; }
  const markerHits = () => markers.map((m) => m.children[2]);
  const markerObjs = () => markers;

  // ── pieces ─────────────────────────────────────────────────────────────────
  const mObjs = {};    // meeple id -> {id, group, key, seat, kind, tier}
  let _bodyGeo = null, _crownGeo = null;
  const seatMats = {};
  function seatMat(seat) { return seatMats[seat] || (seatMats[seat] = new THREE.MeshStandardMaterial({ color: seatColors[seat], roughness: 0.35, metalness: 0.12, emissive: seatColors[seat], emissiveIntensity: 0.12, envMapIntensity: 0.9 })); }
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd24a, roughness: 0.25, metalness: 0.85, emissive: 0xffa010, emissiveIntensity: 0.35 });
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xbff8ff, toneMapped: false });
  function buildMeeple(seat, kind, tier, field) {
    _bodyGeo = _bodyGeo || Art.meepleGeometry(); _crownGeo = _crownGeo || Art.crownGeometry();
    const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    const body = new THREE.Mesh(_bodyGeo, seatMat(seat)); body.castShadow = true; inner.add(body);
    const S = kind === "guardian" ? 1.38 : 1.05; inner.scale.setScalar(S);
    if (kind === "guardian") {
      const cr = new THREE.Mesh(_crownGeo, goldMat); cr.castShadow = true; inner.add(cr);
      if (tier >= 1) { const c = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.045, 6, 16), goldMat); c.rotation.x = PI / 2; c.position.y = 0.56; inner.add(c); }
      if (tier >= 2) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.03, 6, 22), orbMat); h.rotation.x = PI / 2; h.position.y = 1.28; inner.add(h); h.userData.spin = 1; }
      if (tier >= 3) { const o = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), orbMat); o.position.y = 1.5; inner.add(o); o.userData.bob = 1; for (let i = 0; i < 3; i++) { const w = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.5, 4), goldMat); w.position.set(Math.cos(i * 2.09) * 0.3, 0.7, Math.sin(i * 2.09) * 0.3); w.rotation.z = Math.cos(i * 2.09) * 0.6; w.rotation.x = -Math.sin(i * 2.09) * 0.6; inner.add(w); } }
    }
    if (field) { inner.rotation.z = PI / 2; inner.position.y = 0.22 * S; inner.rotation.y = 0.5; }
    g.userData.inner = inner;
    return g;
  }
  function addMeeple(m, seatCount, tierOf, animate, state) {
    removeMeeple(m.id, false);
    const p = state.board[m.node.x + "," + m.node.y], A = E.ARCH[E.TILES[p.t].arch], sg = A.rot[p.rot].segs[m.node.seg];
    const pos = segWorld(p.x, p.y, p.rot, A.id, m.node.seg), isField = sg.type === "f", tier = m.kind === "guardian" ? tierOf : 0;
    const g = buildMeeple(m.seat, m.kind, tier, isField); g.position.copy(pos); g.position.y = 0.04;
    // several pieces on one tile: nudge so they don't overlap
    g.userData = Object.assign(g.userData, { id: m.id, seat: m.seat, kind: m.kind, key: p.x + "," + p.y, tier, field: isField, node: { x: m.node.x, y: m.node.y, seg: m.node.seg } });
    scene.add(g); mObjs[m.id] = g;
    if (animate) { const y0 = 5; g.visible = true; return new Promise((res) => runFx(0.5, (t) => { const e = ease.out(t); g.position.y = 0.04 + (1 - e) * y0 + (t > 0.85 ? Math.sin((t - 0.85) / 0.15 * PI) * 0.12 : 0); g.scale.setScalar(0.5 + 0.5 * e); }, () => { g.position.y = 0.04; g.scale.setScalar(1); res(); })); }
    return Promise.resolve();
  }
  function removeMeeple(id, animate) {
    const g = mObjs[id]; if (!g) return Promise.resolve(); delete mObjs[id];
    if (!animate) { scene.remove(g); return Promise.resolve(); }
    return new Promise((res) => runFx(0.55, (t) => { const e = ease.smooth(t); g.position.y = 0.04 + e * 2.6; g.scale.setScalar(1 - 0.85 * e); g.rotation.y += 0.25; }, () => { scene.remove(g); res(); }));
  }
  function meepleBounce(id) { const g = mObjs[id]; if (!g) return; runFx(0.5, (t) => { g.position.y = 0.04 + Math.sin(t * PI) * 0.9; }, () => { g.position.y = 0.04; }); }
  function rebuildMeeple(m, tier, state) { const old = mObjs[m.id]; if (!old) return; const keepPos = old.position.clone(), node = old.userData.node; scene.remove(old); delete mObjs[m.id]; addMeeple({ id: m.id, seat: m.seat, kind: m.kind, node }, 0, tier, false, state); const g = mObjs[m.id]; if (g) g.position.copy(keepPos); }
  const meeplePos = (id) => (mObjs[id] ? { x: mObjs[id].position.x, z: mObjs[id].position.z } : null);
  function clearMeeples() { for (const id of Object.keys(mObjs)) removeMeeple(id, false); }
  function syncMeeples(state) {
    clearMeeples();
    for (const m of state.meeples) if (m.node) addMeeple(m, state.n, m.kind === "guardian" ? state.gtier[m.seat][m.gi] : 0, false, state);
    // spread pieces that share a tile
    const by = {}; for (const id in mObjs) (by[mObjs[id].userData.key] = by[mObjs[id].userData.key] || []).push(mObjs[id]);
    for (const k in by) { const a = by[k]; if (a.length > 1) a.forEach((g, i) => { g.position.x += (i - (a.length - 1) / 2) * 0.55; }); }
  }
  const meepleIds = () => Object.keys(mObjs);
  const meepleOn = (keys) => Object.values(mObjs).filter((g) => keys.indexOf(g.userData.key) >= 0).map((g) => g.userData.id);
  // a preview piece (the one about to be placed)
  let prev = null;
  function showPreviewPiece(p, seg, seat, kind, tier) {
    hidePreviewPiece(); const A = E.ARCH[E.TILES[p.t].arch], sg = A.rot[p.rot].segs[seg], pos = segWorld(p.x, p.y, p.rot, A.id, seg);
    const g = buildMeeple(seat, kind, tier, sg.type === "f"); g.position.copy(pos); g.position.y = 0.04;
    g.traverse((o) => { if (o.isMesh) { o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = 0.62; o.castShadow = false; } });
    g.raycast = () => {}; scene.add(g); prev = g;
  }
  function hidePreviewPiece() { if (prev) { scene.remove(prev); prev = null; } }

  // ── highlights + effects ───────────────────────────────────────────────────
  function runFx(dur, fn, done) { const o = { t: 0, dur, fn, done, dead: false }; fx.push(o); fn(0); return o; }
  const HL = [];
  function highlight(parts, state, opts) {
    opts = opts || {}; const col = opts.color || 0xffe27a, objs = [];
    for (const pt of parts) {
      const p = state.board[pt.x + "," + pt.y]; if (!p) continue; const arch = E.TILES[p.t].arch;
      const tex = Art.overlayTexture(arch, pt.seg), m = new THREE.Mesh(padGeo, new THREE.MeshBasicMaterial({ map: tex, color: col, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending }));
      m.scale.setScalar(1 / 0.9); m.rotation.order = "YXZ"; m.rotation.set(0, -p.rot * PI / 2, 0); m.position.set(pt.x * T, 0.07, pt.y * T); m.renderOrder = 4; m.raycast = () => {}; scene.add(m); objs.push(m);
    }
    const dur = opts.dur || 1.3, hold = opts.hold || false, rec = { objs, dead: false };
    HL.push(rec);
    const f = runFx(dur, (t) => { const a = hold ? Math.min(1, t * 6) : Math.sin(Math.min(1, t) * PI); for (const m of objs) m.material.opacity = (opts.max || 0.85) * Math.max(0, Math.min(1, a)) * (0.8 + 0.2 * Math.sin(t * 20)); }, () => { if (!hold) clear(); });
    function clear() { rec.dead = true; for (const m of objs) { scene.remove(m); m.material.dispose(); } const i = HL.indexOf(rec); if (i >= 0) HL.splice(i, 1); f.dead = true; }
    rec.clear = clear; if (hold) f.dur = 1e9;
    return rec;
  }
  function clearHighlights() { for (const r of HL.slice()) r.clear && r.clear(); }
  function burst(x, z, color, n, power) {
    n = n || 26; power = power || 1; const geo = new THREE.BufferGeometry(), pos = new Float32Array(n * 3), vel = [];
    for (let i = 0; i < n; i++) { pos[i * 3] = x; pos[i * 3 + 1] = 0.5; pos[i * 3 + 2] = z; const a = Math.random() * 6.28, sp = (1.2 + Math.random() * 2.2) * power; vel.push([Math.cos(a) * sp, 2.2 + Math.random() * 3 * power, Math.sin(a) * sp]); }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({ color, size: 0.34, transparent: true, depthWrite: false, opacity: 1, blending: THREE.AdditiveBlending }), pts = new THREE.Points(geo, mat); pts.frustumCulled = false; scene.add(pts);
    runFx(1.1, (t) => { const a = geo.attributes.position.array, dt = 0.016; for (let i = 0; i < n; i++) { vel[i][1] -= 9 * dt; a[i * 3] += vel[i][0] * dt; a[i * 3 + 1] = Math.max(0.05, a[i * 3 + 1] + vel[i][1] * dt); a[i * 3 + 2] += vel[i][2] * dt; } geo.attributes.position.needsUpdate = true; mat.opacity = 1 - t; }, () => { scene.remove(pts); geo.dispose(); mat.dispose(); });
    const rg = new THREE.RingGeometry(0.6, 0.8, 32); rg.rotateX(-PI / 2); const rm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }), ring = new THREE.Mesh(rg, rm); ring.position.set(x, 0.12, z); ring.raycast = () => {}; scene.add(ring);
    runFx(0.9, (t) => { ring.scale.setScalar(1 + t * 5 * power); rm.opacity = 0.9 * (1 - t); }, () => { scene.remove(ring); rg.dispose(); rm.dispose(); });
  }
  function dust(x, z) { burst(x, z, 0xd8ccb2, 8, 0.45); }
  function centroidOf(keys) { let x = 0, z = 0; for (const k of keys) { const [a, b] = E.parseK(k); x += a; z += b; } return { x: x / keys.length * T, z: z / keys.length * T }; }

  // ── frame loop ─────────────────────────────────────────────────────────────
  let time = 0;
  kernel.onUpdate((dt, tm) => {
    time += dt;
    for (let i = fx.length - 1; i >= 0; i--) { const o = fx[i]; if (o.dead) { fx.splice(i, 1); continue; } o.t += dt * speed; const u = Math.min(1, o.t / o.dur); try { o.fn(u); } catch (e) { o.dead = true; } if (u >= 1) { o.dead = true; fx.splice(i, 1); try { o.done && o.done(); } catch (e) {} } }
    const pa = 0.4 + 0.2 * Math.sin(time * 3.6); padMat.opacity = pa; padSelMat.opacity = 0.75 + 0.2 * Math.sin(time * 5); padHintMat.opacity = 0.7 + 0.25 * Math.sin(time * 5);
    for (let i = 0; i < markers.length; i++) { const u = markers[i].userData; markers[i].position.y = 0.55 + Math.sin(time * 3 + i) * 0.09; if (!u.sel) u.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 4 + i)); }
    if (ghost) ghost.g.position.y = 0.32 + Math.sin(time * 3) * 0.05;
    if (prev) prev.position.y = 0.04 + 0.12 + Math.sin(time * 4) * 0.08;
    for (const id in mObjs) { const g = mObjs[id]; g.userData.inner && g.userData.inner.children.forEach((c) => { if (c.userData.spin) c.rotation.z += dt * 1.6; if (c.userData.bob) c.position.y = 1.5 + Math.sin(time * 3) * 0.06; }); }
    for (let i = 0; i < MOTES; i++) { const s = moteSeed[i]; motePos[i * 3 + 1] += s[1] * dt; motePos[i * 3] += Math.sin(time * 0.4 + s[0]) * dt * 0.3; if (motePos[i * 3 + 1] > 15) { motePos[i * 3 + 1] = 0.2; motePos[i * 3] = center.x + (Math.random() - 0.5) * 70; motePos[i * 3 + 2] = center.z + (Math.random() - 0.5) * 70; } }
    moteGeo.attributes.position.needsUpdate = true;
  });

  function project(wx, wy, wz) {
    const v = new THREE.Vector3(wx, wy, wz).project(kernel.camera), el = kernel.renderer.domElement, r = el.getBoundingClientRect(), par = kernel.parent.getBoundingClientRect();
    return { x: r.left - par.left + (v.x * 0.5 + 0.5) * r.width, y: r.top - par.top + (-v.y * 0.5 + 0.5) * r.height, z: v.z };
  }
  return { T, THREE, setSpeed: (v) => { speed = v; }, applyTheme, setExtent, theme: () => th, themeKey: () => themeKey, tiles, addTile, removeTile, clearTiles, setAff, setGlyphs, rebuildTiles, makeTileObj, showGhost, rotateGhost, hideGhost, getGhost, ghostToTile, setPads, padObjs, showMarkers, clearMarkers, markerHits, markerObjs, addMeeple, removeMeeple, meepleBounce, rebuildMeeple, meeplePos, clearMeeples, syncMeeples, meepleIds, meepleOn, showPreviewPiece, hidePreviewPiece, highlight, clearHighlights, burst, dust, centroidOf, project, runFx, segWorld, wp, fxCount: () => fx.length };
}
