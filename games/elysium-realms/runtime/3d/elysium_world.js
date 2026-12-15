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
    for (let i = 0; i < 230; i++) { const a = rnd() * 6.283, d = 96 + Math.pow(rnd(), 0.7) * 110, x = Math.cos(a) * d, z = Math.sin(a) * d, s = 1.4 + rnd() * 2.6, lc = leaves[(rnd() * leaves.length) | 0]; trees.push({ x, z, s, lc }); }
    for (const t of trees) { put(new THREE.CylinderGeometry(0.25, 0.32, 1.6, 5), th.tree.trunk, t.x, 0.8 * t.s * 0.6, t.z, t.s * 0.6, t.s * 0.6, t.s * 0.6); for (let k = 0; k < 3; k++) put(new THREE.ConeGeometry(1.5 - k * 0.3, 1.8, 6), t.lc, t.x, (1.5 + k * 1.1) * t.s * 0.6 + 0.9, t.z, t.s * 0.6, t.s * 0.6, t.s * 0.6); }
    for (let i = 0; i < 16; i++) { const a = i / 16 * 6.283 + rnd() * 0.3, d = 190 + rnd() * 40, rr = 24 + rnd() * 26; put(new THREE.SphereGeometry(1, 10, 6, 0, 6.283, 0, 1.5708), new THREE.Color(th.field.b).lerp(new THREE.Color(th.fog), 0.3 + rnd() * 0.2), Math.cos(a) * d, -2, Math.sin(a) * d, rr * 1.6, rr * (0.5 + rnd() * 0.5), rr * 1.2); }
    const merged = mergeG(parts); const mesh = new THREE.Mesh(merged, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: true })); mesh.castShadow = false; mesh.raycast = () => {}; scenery.add(mesh); scene.add(scenery);
  }
  const mergeG = (list) => ctx.merge(list);
  const ground = new THREE.Mesh(new THREE.CircleGeometry(260, 48), groundMat); ground.rotation.x = -PI / 2; ground.position.y = -SLAB - 2.7; ground.receiveShadow = true; scene.add(ground);
  const glowTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 4, 64, 64, 64); r.addColorStop(0, "rgba(255,255,255,0.9)"); r.addColorStop(0.5, "rgba(255,255,255,0.25)"); r.addColorStop(1, "rgba(255,255,255,0)"); g.fillStyle = r; g.fillRect(0, 0, 128, 128); return srgb(new THREE.CanvasTexture(c)); })();
  const aura = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: glowTex, color: 0xe8c877, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false })); aura.rotation.x = -PI / 2; aura.position.y = -SLAB - 0.03; aura.raycast = () => {}; scene.add(aura);
  const MOTES = 90, moteGeo = new THREE.BufferGeometry(), motePos = new Float32Array(MOTES * 3), moteSeed = [];
  for (let i = 0; i < MOTES; i++) { motePos[i * 3] = (Math.random() - 0.5) * 70; motePos[i * 3 + 1] = Math.random() * 14; motePos[i * 3 + 2] = (Math.random() - 0.5) * 70; moteSeed.push([Math.random() * 6.28, 0.15 + Math.random() * 0.35]); }
  moteGeo.setAttribute("position", new THREE.BufferAttribute(motePos, 3));
  const moteMat = new THREE.PointsMaterial({ color: 0xfff1b8, size: 0.22, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
  const motes = new THREE.Points(moteGeo, moteMat); motes.frustumCulled = false; scene.add(motes);
  let center = { x: 0, z: 0 }, extent = 8, sunDir = new THREE.Vector3();
  // ── tabletop: a real table under the realm. Surface, rim, props and the lamp change with the look ──
  const tableMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.74, metalness: 0.05, envMapIntensity: 0.35 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0x4b2f16, roughness: 0.55, metalness: 0.12 });
  const tableTop = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), [rimMat, rimMat, tableMat, rimMat, rimMat, rimMat]);
  tableTop.receiveShadow = false; tableTop.raycast = () => {}; scene.add(tableTop);
  const tableProps = new THREE.Group(); scene.add(tableProps);
  const lamp = new THREE.PointLight(0xffc678, 50, 70, 1.6); lamp.position.set(0, 9, 0); scene.add(lamp);
  let tableSize = 70; const flames = [], floaters = [];
  function tableTexture() {
    const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d"), K = th.table; let sd = 11; const r = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    g.fillStyle = K.a; g.fillRect(0, 0, S, S);
    if (K.kind === "oak") {
      const N = 4, h = S / N;
      for (let i = 0; i < N; i++) {
        g.fillStyle = i % 2 ? K.b : K.a; g.globalAlpha = 0.6; g.fillRect(0, i * h, S, h); g.globalAlpha = 1;
        for (let k = 0; k < 70; k++) { const y = i * h + r() * h; g.strokeStyle = r() < 0.5 ? "rgba(40,20,8,.22)" : "rgba(255,210,150,.10)"; g.lineWidth = 0.6 + r() * 1.6; g.beginPath(); g.moveTo(0, y); for (let x = 0; x <= S; x += 64) g.lineTo(x, y + Math.sin(x / S * Math.PI * 2 * 4 + k) * 3); g.stroke(); }
        const kx = r() * S, ky = i * h + h * (0.3 + r() * 0.4); g.strokeStyle = "rgba(30,15,6,.35)"; g.lineWidth = 2; for (let e = 1; e < 4; e++) { g.beginPath(); g.ellipse(kx, ky, 7 * e, 3 * e, 0, 0, 7); g.stroke(); }
        g.fillStyle = "rgba(20,10,4,.65)"; g.fillRect(0, i * h, S, 2.5);
      }
    } else if (K.kind === "slate") {
      const N = 4, h = S / N; for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) { g.fillStyle = (i + j) % 2 ? K.b : K.a; g.globalAlpha = 0.7; g.fillRect(j * h, i * h, h, h); g.globalAlpha = 1; }
      g.strokeStyle = "rgba(0,0,0,.5)"; g.lineWidth = 3; for (let i = 0; i <= N; i++) { g.beginPath(); g.moveTo(0, i * h); g.lineTo(S, i * h); g.moveTo(i * h, 0); g.lineTo(i * h, S); g.stroke(); }
      for (let i = 0; i < 1500; i++) { g.fillStyle = "rgba(160,190,255," + (0.03 + r() * 0.05) + ")"; g.fillRect(r() * S, r() * S, 2, 2); }
      g.strokeStyle = K.glow; g.shadowColor = K.glow; g.shadowBlur = 8; g.lineWidth = 1.4; g.globalAlpha = 0.65;
      for (let i = 0; i < 9; i++) { let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 60; y += (r() - 0.3) * 40; g.lineTo(x, y); } g.stroke(); }
      g.shadowBlur = 0; g.globalAlpha = 1;
    } else if (K.kind === "leather") {
      for (let i = 0; i < 5200; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,200,140,.06)" : "rgba(20,8,2,.12)"; g.beginPath(); g.arc(r() * S, r() * S, 1 + r() * 2, 0, 7); g.fill(); }
      for (let i = 0; i < 40; i++) { g.strokeStyle = "rgba(20,8,2,.18)"; g.lineWidth = 1; g.beginPath(); const x = r() * S, y = r() * S; g.moveTo(x, y); g.quadraticCurveTo(x + (r() - 0.5) * 80, y + (r() - 0.5) * 80, x + (r() - 0.5) * 120, y + (r() - 0.5) * 120); g.stroke(); }
      g.strokeStyle = K.glow; g.globalAlpha = 0.75; g.lineWidth = 2.2; g.setLineDash([9, 7]); g.strokeRect(14, 14, S - 28, S - 28); g.setLineDash([]); g.globalAlpha = 1;
      g.strokeStyle = "rgba(20,8,2,.45)"; g.lineWidth = 3; g.strokeRect(6, 6, S - 12, S - 12);
    } else if (K.kind === "marble") {
      for (let i = 0; i < 30; i++) { const x = r() * S, y = r() * S; g.fillStyle = r() < 0.5 ? K.b : "#ffffff"; g.globalAlpha = 0.12 + r() * 0.16; g.beginPath(); g.ellipse(x, y, 40 + r() * 100, 30 + r() * 70, r() * 3, 0, 7); g.fill(); }
      g.globalAlpha = 1;
      for (let i = 0; i < 14; i++) { let x = r() * S, y = 0; g.strokeStyle = r() < 0.5 ? "rgba(90,125,160,.35)" : "rgba(130,160,190,.25)"; g.lineWidth = 0.8 + r() * 2.4; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 9; k++) { x += (r() - 0.5) * 70; y += 60 + r() * 20; g.lineTo(x, y); } g.stroke(); }
    } else {   // basalt with glowing cracks
      for (let i = 0; i < 3000; i++) { g.fillStyle = r() < 0.5 ? "rgba(255,255,255,.035)" : "rgba(0,0,0,.2)"; g.fillRect(r() * S, r() * S, 2 + r() * 3, 2 + r() * 3); }
      g.shadowColor = K.glow; g.shadowBlur = 12; g.lineCap = "round";
      for (let i = 0; i < 12; i++) { let x = r() * S, y = r() * S; g.strokeStyle = K.glow; g.globalAlpha = 0.7; g.lineWidth = 1.2 + r() * 2; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 7; k++) { x += (r() - 0.5) * 80; y += (r() - 0.5) * 80; g.lineTo(x, y); } g.stroke(); }
      g.shadowBlur = 0; g.globalAlpha = 1;
    }
    const v = g.createRadialGradient(S / 2, S / 2, S * 0.2, S / 2, S / 2, S * 0.75); v.addColorStop(0, "rgba(0,0,0,0)"); v.addColorStop(1, "rgba(0,0,0,.18)"); g.fillStyle = v; g.fillRect(0, 0, S, S);
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return srgb(t);
  }
  const mk = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.raycast = () => {}; return m; };
  function buildTableProps() {
    for (const ch of tableProps.children.slice()) { tableProps.remove(ch); ch.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
    flames.length = 0; floaters.length = 0;
    const kind = th.props, std = (col, o) => new THREE.MeshStandardMaterial(Object.assign({ color: col, roughness: 0.6, metalness: 0.05 }, o || {})), basic = (col) => new THREE.MeshBasicMaterial({ color: col, toneMapped: false });
    const corners = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    corners.forEach((u, ci) => {
      const g = new THREE.Group(); g.userData.u = u; const R = (ci * 2.7) % 1;
      if (kind === "candles") {
        const brass = std(0xc9a24a, { metalness: 0.8, roughness: 0.3 }), wax = std(0xf4ead0, { roughness: 0.8 });
        for (let k = 0; k < 3; k++) { const x = (k - 1) * 2.1, hh = 1.7 + ((k + ci) % 3) * 0.7; g.add(mk(new THREE.CylinderGeometry(0.95, 1.1, 0.22, 14), brass, x, 0.11, k === 1 ? 0.8 : -0.4)); g.add(mk(new THREE.CylinderGeometry(0.42, 0.46, hh, 12), wax, x, 0.22 + hh / 2, k === 1 ? 0.8 : -0.4)); const f = mk(new THREE.ConeGeometry(0.18, 0.62, 8), basic(0xffd070), x, 0.22 + hh + 0.3, k === 1 ? 0.8 : -0.4); f.castShadow = false; g.add(f); flames.push({ m: f, y: f.position.y, ph: ci + k }); }
      } else if (kind === "lanterns") {
        for (let k = 0; k < 2; k++) { const f = new THREE.Group(); f.add(mk(new THREE.SphereGeometry(0.62, 12, 10), basic(0xa8ecff), 0, 0, 0)); const ring = mk(new THREE.TorusGeometry(0.8, 0.06, 6, 20), std(0xc8d4ff, { metalness: 0.7 }), 0, 0, 0); ring.rotation.x = PI / 2; f.add(ring); f.position.set(k * 2.6 - 1.3, 4 + k * 1.4, k * 1.4); g.add(f); floaters.push({ m: f, y: f.position.y, ph: ci * 1.7 + k }); }
        const stone = std(0x4a5578, { roughness: 0.9 }); g.add(mk(new THREE.CylinderGeometry(0.7, 0.9, 1.3, 6), stone, 0, 0.65, -1.2)); const orb = mk(new THREE.SphereGeometry(0.32, 10, 8), basic(0x8ff0ff), 0, 1.55, -1.2); orb.castShadow = false; g.add(orb); flames.push({ m: orb, y: 1.55, ph: ci });
      } else if (kind === "harvest") {
        const pump = std(0xd8761c, { roughness: 0.7 }), stem = std(0x4a6a24), wheat = std(0xd9b45a, { roughness: 0.8 });
        for (let k = 0; k < 2; k++) { const p = mk(new THREE.SphereGeometry(1.05, 14, 10), pump, k * 2.3 - 1, 0.8, k * 0.8); p.scale.y = 0.78; g.add(p); g.add(mk(new THREE.CylinderGeometry(0.1, 0.16, 0.5, 6), stem, k * 2.3 - 1, 1.55, k * 0.8)); }
        for (let k = 0; k < 6; k++) { const a = k / 6 * 6.283; const c = mk(new THREE.ConeGeometry(0.2, 2.6, 5), wheat, 3.6 + Math.cos(a) * 0.35, 1.3, -0.5 + Math.sin(a) * 0.35); c.rotation.z = -Math.cos(a) * 0.2; c.rotation.x = Math.sin(a) * 0.2; g.add(c); }
        g.add(mk(new THREE.CylinderGeometry(0.4, 0.5, 0.35, 8), std(0x8a5a2e), 3.6, 0.5, -0.5));
      } else if (kind === "crystals") {
        const ice = std(0xcdeaff, { transparent: true, opacity: 0.8, emissive: 0x6fb8e0, emissiveIntensity: 0.28, roughness: 0.15, metalness: 0.1 });
        for (let k = 0; k < 5; k++) { const hh = 1.8 + ((k * 7 + ci * 3) % 5) * 0.55, c = mk(new THREE.ConeGeometry(0.5 + (k % 2) * 0.18, hh, 6), ice, (k - 2) * 0.9, hh / 2, ((k * 5) % 3 - 1) * 0.8); c.rotation.z = (k - 2) * 0.09; g.add(c); }
      } else {   // braziers
        const iron = std(0x2a1a16, { roughness: 0.55, metalness: 0.5 });
        g.add(mk(new THREE.CylinderGeometry(1.1, 0.7, 0.9, 10), iron, 0, 1.5, 0)); for (let k = 0; k < 3; k++) { const a = k / 3 * 6.283; const l = mk(new THREE.CylinderGeometry(0.1, 0.14, 1.2, 5), iron, Math.cos(a) * 0.55, 0.6, Math.sin(a) * 0.55); l.rotation.z = Math.cos(a) * 0.25; l.rotation.x = -Math.sin(a) * 0.25; g.add(l); }
        for (let k = 0; k < 3; k++) { const f = mk(new THREE.ConeGeometry(0.4 - k * 0.07, 1.3 + k * 0.35, 7), basic(k === 0 ? 0xff5a1a : k === 1 ? 0xff9a2a : 0xffd060), (k - 1) * 0.35, 2.35, (k % 2 - 0.5) * 0.3); f.castShadow = false; g.add(f); flames.push({ m: f, y: f.position.y, ph: ci + k * 1.3 }); }
      }
      tableProps.add(g);
    });
  }
  function sizeTable() {
    const S = tableSize; tableTop.scale.set(S, 2.4, S); tableTop.position.set(center.x, -SLAB - 0.06 - 1.2, center.z);
    if (tableMat.map) tableMat.map.repeat.set(S / 22, S / 22);
    const h = S / 2 - 4.5; tableProps.position.set(center.x, -SLAB - 0.06, center.z); for (const g of tableProps.children) g.position.set(g.userData.u[0] * h, 0, g.userData.u[1] * h);
    lamp.position.set(center.x, 9, center.z);
  }
  function applyTable() {
    if (tableMat.map) tableMat.map.dispose(); tableMat.map = tableTexture(); tableMat.needsUpdate = true; rimMat.color.set(th.table.edge); buildTableProps();
    lamp.color.setHex(th.lamp.color); lamp.intensity = th.lamp.i; sizeTable();
  }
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
    mats.clear(); propMats.solid.color.setHex(0xffffff); applyTable();
    return th;
  }
  function placeSun() { if (!kernel.sun) return; kernel.sun.position.set(center.x + sunDir.x, sunDir.y, center.z + sunDir.z); kernel.sun.target.position.set(center.x, 0, center.z); kernel.sun.target.updateMatrixWorld(); if (!kernel.sun.target.parent) scene.add(kernel.sun.target); }
  function setExtent(cx, cz, r) {
    center = { x: cx, z: cz }; extent = r; placeSun();
    if (kernel.sun) { const sc = kernel.sun.shadow.camera, d = Math.max(r + 8, 30); sc.left = -d; sc.right = d; sc.top = d; sc.bottom = -d; sc.near = 1; sc.far = 200; sc.updateProjectionMatrix(); }
    tableSize = Math.max(40, r * 2 + 30); sizeTable(); aura.position.x = cx; aura.position.z = cz; const s = Math.max(60, r * 3.4); aura.scale.set(s, s, 1); ground.position.x = cx; ground.position.z = cz;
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
  function addTile(p, animate, from) {
    const key = p.x + "," + p.y; if (tiles[key]) removeTile(key);
    const o = makeTileObj(p.t, p.aff, p.rot, false); o.x = p.x; o.y = p.y; const [wx, wz] = wp(p.x, p.y);
    o.g.position.set(wx, 0, wz); scene.add(o.g); tiles[key] = o; o.g.userData.key = key;
    if (animate && from) {   // set down from the hand: the tile glides from where it was held and settles with a small bounce
      let a0 = from.rotY != null ? from.rotY : -p.rot * PI / 2, a1 = -p.rot * PI / 2; while (a1 - a0 > PI) a1 -= 2 * PI; while (a0 - a1 > PI) a1 += 2 * PI;
      const sc0 = from.scale || 1; o.g.position.set(from.x, from.y, from.z); o.rg.rotation.y = a0; o.g.scale.setScalar(sc0);
      return new Promise((res) => runFx(from.dur || 0.34, (t) => { const e = ease.out(t), b = t > 0.78 ? Math.sin((t - 0.78) / 0.22 * PI) * 0.14 : 0; o.g.position.set(from.x + (wx - from.x) * e, from.y * (1 - e) + b + Math.sin(t * PI) * (from.arc || 0), from.z + (wz - from.z) * e); o.rg.rotation.y = a0 + (a1 - a0) * e; o.g.scale.setScalar(sc0 + (1 - sc0) * e); },
        () => { o.g.position.set(wx, 0, wz); o.rg.rotation.y = -p.rot * PI / 2; o.g.scale.setScalar(1); res(); }));
    }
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
  function rotateTileObj(o, rot, animate) {
    if (!o) return; const fromA = o.rg.rotation.y; let toA = -rot * PI / 2; while (toA - fromA > PI) toA -= 2 * PI; while (fromA - toA > PI) toA += 2 * PI;
    o.rot = rot; o._rt = (o._rt || 0) + 1; const my = o._rt;
    if (!animate) { o.rg.rotation.y = toA; return; }
    runFx(0.26, (t) => { if (o._rt !== my) return; const e = ease.out(t); o.rg.rotation.y = fromA + (toA - fromA) * e; o.rg.position.y = Math.sin(t * PI) * 0.35; }, () => { if (o._rt === my) { o.rg.rotation.y = toA; o.rg.position.y = 0; } });
  }
  function rotateGhost(rot, animate) { if (!ghost) return; ghostRot = rot; rotateTileObj(ghost, rot, animate); }
  /** tint a tile object (ghost / held tile) toward a colour to show "fits" (green) or "does not fit" (red) */
  function tintTile(o, hex) { if (!o) return; o.g.traverse((m) => { if (m.isMesh && m.material && m.material.emissive && !m.userData.noTint) { if (!m.userData.tintMat) { m.material = m.material.clone(); m.userData.tintMat = true; } if (hex == null) { m.material.emissive.setHex(0x000000); m.material.emissiveIntensity = 0; } else { m.material.emissive.setHex(hex); m.material.emissiveIntensity = 0.38; } } }); }
  function hideGhost() { if (ghost) { scene.remove(ghost.g); ghost = null; } }
  const getGhost = () => ghost;
  function ghostToTile() { const gh = ghost; hideGhost(); return gh; }

  // ── pads (where the tile may go) ───────────────────────────────────────────
  const padTex = (() => { const c = document.createElement("canvas"); c.width = c.height = 128; const g = c.getContext("2d"); g.fillStyle = "rgba(255,255,255,0.20)"; g.beginPath(); g.roundRect ? g.roundRect(8, 8, 112, 112, 14) : g.rect(8, 8, 112, 112); g.fill(); g.strokeStyle = "rgba(255,255,255,0.95)"; g.lineWidth = 6; g.setLineDash([16, 10]); g.stroke(); return srgb(new THREE.CanvasTexture(c)); })();
  const padMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0xbff3ff, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending });
  const padSelMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0xffffff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const padOkMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0x8cffa8, transparent: true, opacity: 0.8, depthWrite: false, blending: THREE.AdditiveBlending });
  const padHintMat = new THREE.MeshBasicMaterial({ map: padTex, color: 0x7fb8ff, transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending });
  const padGeo = new THREE.PlaneGeometry(T * 0.9, T * 0.9); padGeo.rotateX(-PI / 2);
  let pads = [];
  function setPads(list, selected, hint, okFn) {
    for (const p of pads) scene.remove(p);
    pads = [];
    for (const c of list) {
      const m = new THREE.Mesh(padGeo, (selected && selected.x === c.x && selected.y === c.y) ? padSelMat : (hint && hint.x === c.x && hint.y === c.y ? padHintMat : (okFn && okFn(c) ? padOkMat : padMat)));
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
  let _bodyGeo = null, _crownGeo = null, _guardGeo = null;
  function guardianGeometry() {
    const prof = [[0, 0.1], [0.52, 0.1], [0.5, 0.2], [0.4, 0.34], [0.34, 0.52], [0.36, 0.66], [0.26, 0.74], [0.18, 0.78]].map((p) => new THREE.Vector2(p[0], p[1]));
    const body = new THREE.LatheGeometry(prof, 16), head = new THREE.SphereGeometry(0.27, 14, 10); head.translate(0, 0.98, 0);
    const visor = new THREE.BoxGeometry(0.34, 0.07, 0.16); visor.translate(0, 0.99, 0.24);
    const arms = new THREE.CylinderGeometry(0.11, 0.11, 0.9, 8); arms.rotateZ(PI / 2); arms.translate(0, 0.58, 0);
    const g = ctx.merge([body.toNonIndexed(), head.toNonIndexed(), visor.toNonIndexed(), arms.toNonIndexed()]); g.computeVertexNormals(); return g;
  }
  const seatMats = {};
  function seatMat(seat) { return seatMats[seat] || (seatMats[seat] = new THREE.MeshStandardMaterial({ color: seatColors[seat], roughness: 0.35, metalness: 0.12, emissive: seatColors[seat], emissiveIntensity: 0.12, envMapIntensity: 0.9 })); }
  const goldMat = new THREE.MeshStandardMaterial({ color: 0xffd24a, roughness: 0.25, metalness: 0.85, emissive: 0xffa010, emissiveIntensity: 0.35 });
  const orbMat = new THREE.MeshBasicMaterial({ color: 0xbff8ff, toneMapped: false });
  function buildMeeple(seat, kind, tier, field) {
    _bodyGeo = _bodyGeo || Art.meepleGeometry(); _crownGeo = _crownGeo || Art.crownGeometry();
    const g = new THREE.Group(), inner = new THREE.Group(); g.add(inner);
    const S = kind === "guardian" ? 1.5 : 1.05;
    if (kind === "guardian") {
      // a chunky armoured sentinel: wide plinth, thick body, pauldrons, helm and crest; each rank adds more gold and light
      _guardGeo = _guardGeo || guardianGeometry(); const body = new THREE.Mesh(_guardGeo, seatMat(seat)); body.castShadow = true; inner.add(body);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.58, 0.64, 0.1, 18), goldMat); base.position.y = 0.05; base.castShadow = true; inner.add(base);
      const cr = new THREE.Mesh(_crownGeo, goldMat); cr.position.y = 0.04; cr.castShadow = true; inner.add(cr);
      if (tier >= 1) { for (const sx of [-1, 1]) { const pl = new THREE.Mesh(new THREE.SphereGeometry(0.2, 10, 8), goldMat); pl.position.set(sx * 0.42, 0.66, 0); pl.scale.set(1, 0.7, 1); pl.castShadow = true; inner.add(pl); } const c = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.06, 6, 18), goldMat); c.rotation.x = PI / 2; c.position.y = 0.36; inner.add(c); }
      if (tier >= 2) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.4, 0.035, 6, 24), orbMat); h.rotation.x = PI / 2; h.position.y = 1.32; inner.add(h); h.userData.spin = 1; const cape = new THREE.Mesh(new THREE.ConeGeometry(0.55, 0.9, 12, 1, true), seatMat(seat)); cape.position.set(0, 0.5, -0.2); cape.scale.set(1, 1, 0.55); cape.material = cape.material.clone(); cape.material.side = THREE.DoubleSide; inner.add(cape); }
      if (tier >= 3) { const o = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), orbMat); o.position.y = 1.62; inner.add(o); o.userData.bob = 1; for (let i = 0; i < 4; i++) { const sgn = i < 2 ? -1 : 1, w = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.8, 4), goldMat); w.position.set(sgn * 0.55, 0.85 + (i % 2) * 0.22, -0.18); w.rotation.z = -sgn * (0.9 + (i % 2) * 0.35); inner.add(w); } const aura2 = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 2.1, 20, 1, true), new THREE.MeshBasicMaterial({ color: 0xbff8ff, transparent: true, opacity: 0.16, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false })); aura2.position.y = 1.0; aura2.raycast = () => {}; inner.add(aura2); }
    } else { const body = new THREE.Mesh(_bodyGeo, seatMat(seat)); body.castShadow = true; inner.add(body); }
    inner.scale.setScalar(S);
    if (field) { inner.rotation.z = PI / 2; inner.position.y = 0.22 * S; inner.rotation.y = 0.5; }
    g.userData.inner = inner;
    return g;
  }
  function addMeeple(m, seatCount, tierOf, animate, state, from) {
    removeMeeple(m.id, false);
    const p = state.board[m.node.x + "," + m.node.y], A = E.ARCH[E.TILES[p.t].arch], sg = A.rot[p.rot].segs[m.node.seg];
    const pos = segWorld(p.x, p.y, p.rot, A.id, m.node.seg), isField = sg.type === "f", tier = m.kind === "guardian" ? tierOf : 0;
    const g = buildMeeple(m.seat, m.kind, tier, isField); g.position.copy(pos); g.position.y = 0.04;
    // several pieces on one tile: nudge so they don't overlap
    g.userData = Object.assign(g.userData, { id: m.id, seat: m.seat, kind: m.kind, key: p.x + "," + p.y, tier, field: isField, node: { x: m.node.x, y: m.node.y, seg: m.node.seg } });
    scene.add(g); mObjs[m.id] = g;
    if (animate && from) {   // dropped from the player's hand / flown in from the supply
      const tx = g.position.x, tz = g.position.z, s0 = from.scale && from.scale < 5 ? Math.max(0.5, from.scale) : 1; g.position.set(from.x, from.y, from.z); g.scale.setScalar(s0);
      return new Promise((res) => runFx(from.dur || 0.5, (t) => { const e = ease.out(t); g.position.set(from.x + (tx - from.x) * e, 0.04 + (from.y - 0.04) * (1 - e) + Math.sin(t * PI) * 1.4 + (t > 0.88 ? Math.sin((t - 0.88) / 0.12 * PI) * 0.1 : 0), from.z + (tz - from.z) * e); g.scale.setScalar(s0 + (1 - s0) * e); }, () => { g.position.y = 0.04; g.scale.setScalar(1); res(); }));
    }
    if (animate) { const y0 = 5; g.visible = true; return new Promise((res) => runFx(0.5, (t) => { const e = ease.out(t); g.position.y = 0.04 + (1 - e) * y0 + (t > 0.85 ? Math.sin((t - 0.85) / 0.15 * PI) * 0.12 : 0); g.scale.setScalar(0.5 + 0.5 * e); }, () => { g.position.y = 0.04; g.scale.setScalar(1); res(); })); }
    return Promise.resolve();
  }
  function removeMeeple(id, animate, dest) {
    const g = mObjs[id]; if (!g) return Promise.resolve(); delete mObjs[id];
    if (!animate) { scene.remove(g); return Promise.resolve(); }
    if (dest) {   // the scored piece flies home to its owner's supply
      const x0 = g.position.x, y0 = g.position.y, z0 = g.position.z, s1 = dest.scale || 0.6;
      return new Promise((res) => runFx(0.8, (t) => { const e = ease.smooth(t); g.position.set(x0 + (dest.x - x0) * e, y0 + (dest.y - y0) * e + Math.sin(t * PI) * 3.2, z0 + (dest.z - z0) * e); g.scale.setScalar(1 + (s1 - 1) * e); g.rotation.y += 0.22; }, () => { scene.remove(g); res(); }));
    }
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
    const pa = 0.4 + 0.2 * Math.sin(time * 3.6); padMat.opacity = pa; padSelMat.opacity = 0.75 + 0.2 * Math.sin(time * 5); padHintMat.opacity = 0.7 + 0.25 * Math.sin(time * 5); padOkMat.opacity = 0.62 + 0.25 * Math.sin(time * 4);
    for (let i = 0; i < markers.length; i++) { const u = markers[i].userData; markers[i].position.y = 0.55 + Math.sin(time * 3 + i) * 0.09; if (!u.sel) u.ring.scale.setScalar(1 + 0.08 * Math.sin(time * 4 + i)); }
    if (ghost) ghost.g.position.y = 0.32 + Math.sin(time * 3) * 0.05;
    if (prev) prev.position.y = 0.04 + 0.12 + Math.sin(time * 4) * 0.08;
    for (const id in mObjs) { const g = mObjs[id]; g.userData.inner && g.userData.inner.children.forEach((c) => { if (c.userData.spin) c.rotation.z += dt * 1.6; if (c.userData.bob) c.position.y = 1.5 + Math.sin(time * 3) * 0.06; }); }
    for (let i = 0; i < MOTES; i++) { const s = moteSeed[i]; motePos[i * 3 + 1] += s[1] * dt; motePos[i * 3] += Math.sin(time * 0.4 + s[0]) * dt * 0.3; if (motePos[i * 3 + 1] > 15) { motePos[i * 3 + 1] = 0.2; motePos[i * 3] = center.x + (Math.random() - 0.5) * 70; motePos[i * 3 + 2] = center.z + (Math.random() - 0.5) * 70; } }
    moteGeo.attributes.position.needsUpdate = true;
    for (const f of flames) { const k = 1 + Math.sin(time * 9 + f.ph * 2.3) * 0.12 + Math.sin(time * 17 + f.ph) * 0.07; f.m.scale.set(1, k, 1); f.m.position.y = f.y + (k - 1) * 0.2; }
    for (const f of floaters) f.m.position.y = f.y + Math.sin(time * 1.4 + f.ph) * 0.35;
    lamp.intensity = th.lamp.i * (1 + Math.sin(time * 7.3) * th.lamp.flicker * 0.5 + Math.sin(time * 13.1) * th.lamp.flicker * 0.5);
  });

  /** completed feature: its tiles hop one after another, then settle */
  function hopTiles(keys) {
    const c = centroidOf(keys), list = keys.map((k) => { const [a, b] = E.parseK(k); return { k, d: Math.hypot(a * T - c.x, b * T - c.z) }; }).sort((u, v) => u.d - v.d);
    list.forEach((it, i) => { const o = tiles[it.k]; if (!o) return; const dly = i * 0.07; let started = false; runFx(dly + 0.42, (t) => { const tt = Math.max(0, (t * (dly + 0.42) - dly) / 0.42); if (tt <= 0) return; started = true; o.g.position.y = Math.sin(tt * PI) * 0.42; o.g.scale.setScalar(1 + Math.sin(tt * PI) * 0.035); }, () => { o.g.position.y = 0; o.g.scale.setScalar(1); }); });
  }
  /** Guardian rank-up: a pillar of light, two rings and sparks */
  function rankFx(x, z, color) {
    const m = new THREE.MeshBasicMaterial({ color: color || 0xffe27a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 0.9, 7, 20, 1, true), m); col.position.set(x, 3.5, z); col.raycast = () => {}; scene.add(col);
    runFx(1.1, (t) => { m.opacity = Math.sin(Math.min(1, t) * PI) * 0.55; col.scale.set(1 + t * 0.4, 1, 1 + t * 0.4); }, () => { scene.remove(col); m.dispose(); col.geometry.dispose(); });
    burst(x, z, color || 0xffe27a, 34, 1.3); setTimeout(() => burst(x, z, 0xffffff, 16, 0.8), 160);
  }
  /** screen point (client px) -> point on the horizontal plane y = h */
  const _rc = new THREE.Raycaster(), _pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3(), _v2 = new THREE.Vector2();
  function groundPoint(clientX, clientY, h) {
    const r = kernel.renderer.domElement.getBoundingClientRect(); _v2.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1); _rc.setFromCamera(_v2, kernel.camera); _pl.constant = -(h || 0);
    return _rc.ray.intersectPlane(_pl, _hit) ? { x: _hit.x, y: h || 0, z: _hit.z } : null;
  }
  function project(wx, wy, wz) {
    const v = new THREE.Vector3(wx, wy, wz).project(kernel.camera), el = kernel.renderer.domElement, r = el.getBoundingClientRect(), par = kernel.parent.getBoundingClientRect();
    return { x: r.left - par.left + (v.x * 0.5 + 0.5) * r.width, y: r.top - par.top + (-v.y * 0.5 + 0.5) * r.height, z: v.z };
  }
  return { T, SLAB, THREE, ease, setSpeed: (v) => { speed = v; }, applyTheme, setExtent, theme: () => th, themeKey: () => themeKey, tiles, addTile, removeTile, clearTiles, setAff, setGlyphs, rebuildTiles, makeTileObj, showGhost, rotateGhost, rotateTileObj, tintTile, hopTiles, rankFx, groundPoint, buildMeeple, hideGhost, getGhost, ghostToTile, setPads, padObjs, showMarkers, clearMarkers, markerHits, markerObjs, addMeeple, removeMeeple, meepleBounce, rebuildMeeple, meeplePos, clearMeeples, syncMeeples, meepleIds, meepleOn, showPreviewPiece, hidePreviewPiece, highlight, clearHighlights, burst, dust, centroidOf, project, runFx, segWorld, wp, fxCount: () => fx.length };
}
