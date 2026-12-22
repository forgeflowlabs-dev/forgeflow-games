/**
 * royale/hd.js - sharper characters, guns and pickups on desktop HIGH and ULTRA (owner decision 2026-12-21).
 *
 * This module is only DOWNLOADED on those two tiers (ffg_royale3d.js, block "HD"); MEDIUM, LOW and touch never load it, so they
 * draw the same programs, triangles, draws and files as before. Leaving HIGH / ULTRA in Settings hands every material its own
 * maps and its own program key back and frees the textures. ?charhd=0 turns it off (A/B and rollback).
 *
 *  1. SKINS   the five skins' own Meshy originals at 2048 px (the game GLBs carry a 512 px downscale of the same maps in the same UV
 *             layout): albedo, and one "n" map = normal xy + roughness difference (blue). The normal map also holds the surface of the
 *             original 245k-632k triangle sculpt, transferred onto the 15k game mesh (_tools/char_hd.py). HIGH: the player's own skin
 *             at 2K, the other four at 1K; ULTRA: all five at 2K. Mesh, rig, clips, silhouette and LODs are untouched.
 *  2. GUNS    a tiling close-up layer (steel / polymer / wood grain: normal, tone, roughness) on all nine, and real 1K textures
 *             (part colours, occlusion, worn edges, bevelled normals) for the three flat CC0 guns (_tools/gun_hd.py).
 *  3. PICKUPS the same close-up layer, box-projected, on the ammo boxes and the two grenades.
 *
 * PROGRAMS: a material's HD program is chosen when the match loads (warmObjects runs inside the warm-up) or at the tier switch
 * (W.hdRewarm), never when a texture arrives: until then the uniform zHd = 0 keeps the stock look, and an arriving texture only
 * replaces one in the same slot. A file that fails to load or decode leaves that model on its stock textures.
 */
import * as THREE from "three";

const SKINS = ["soldier", "athlete", "juggernaut", "viper", "wraith"];
const FLAT = ["burst", "dmr", "lmg"];
const TILE_M = 0.16;                               // the close-up layer repeats every 16 cm (512 px: 3.2 px per mm)
// metres of gun per UV unit at the size the gun is drawn (area-weighted, measured from each GLB; the spread inside a gun is +-20 %)
const UV_M = { pistol: 0.348, smg: 0.470, ar: 0.676, shotgun: 0.511, sniper: 0.686, glauncher: 0.878, burst: 0.800, dmr: 0.947, lmg: 1.068 };
const ROUGH_K = 0.9, WEAR_ROUGH = 0.36, WEAR_METAL = 0.85;

let W = null, on = false;
const S = {
  tex: new Map(),        // "soldier:2k" -> { c, n } | "loading" | "failed"
  mats: new Set(),       // patched materials of the live match + the protos
  menu: null,            // the locker preview: { mesh, stock, mat, skin }
  queue: [], busy: false, log: [],
};
const DET = { value: null }, DET_ON = { value: 0 };  // the close-up layer (one array texture for guns and pickups)
let detDone = false, white = null, flat = null;

// ── textures ─────────────────────────────────────────────────────────────────
const url = (p) => W.assetBase + "assets/" + p;
let worker = null, jobN = 0;
const jobs = new Map();
/** fetch + decode + mip levels, all off the main thread (hd_worker.js) -> [{ width, height, data }] */
async function levels(p, srgb) {
  const res = await fetch(url(p));
  if (!res.ok) throw new Error(p + " " + res.status);
  const buf = await res.arrayBuffer();
  if (!worker) {
    worker = new Worker(new URL("./hd_worker.js", import.meta.url));
    worker.onmessage = (e) => { const j = jobs.get(e.data.id); jobs.delete(e.data.id); if (j) (e.data.error ? j.no(new Error(e.data.error)) : j.ok(e.data.levels)); };
    worker.onerror = (e) => { for (const j of jobs.values()) j.no(new Error("hd_worker: " + (e.message || "failed"))); jobs.clear(); worker = null; };
  }
  return new Promise((ok, no) => { const id = ++jobN; jobs.set(id, { ok, no }); worker.postMessage({ id, buf, srgb }, [buf]); });
}
function texture(lv, srgb, name) {
  const t = new THREE.DataTexture(null, lv[0].width, lv[0].height, THREE.RGBAFormat);
  t.name = name; t.mipmaps = lv; t.generateMipmaps = false;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  // pinned: applyTier writes the tier's anisotropy into every texture of the scene, three keys the GPU storage on it, and the new storage would be EMPTY
  // (the pixels are not kept, see upload): HIGH -> ULTRA turned the player's own skin dark
  const an = W._texAniso || 4;
  Object.defineProperty(t, "anisotropy", { get: () => an, set() {} });
  t.needsUpdate = true;
  return t;
}
const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
const STRIP = 1 << 20;                             // bytes copied per frame
/** Into the game's renderer without a hitch: allocate the storage only, then copy the levels in 1 MB strips, one a frame. The pixels are not kept:
 *  a lost context loads the files again (install). Nothing draws the texture before this resolves. */
async function upload(t) {
  const R = W.kernel.renderer, gl = R.getContext(), lv = t.mipmaps;
  let worst = 0, n = 0;
  const step = async (fn) => { await frame(); const t0 = performance.now(); fn(); worst = Math.max(worst, performance.now() - t0); n++; };
  t.source.dataReady = false;
  t.mipmaps = lv.map((l) => ({ width: l.width, height: l.height, data: null }));
  await step(() => R.initTexture(t));
  let quota = [];
  const flush = () => step(() => {
    const h = R.properties.get(t).__webglTexture;
    if (!h) throw new Error("texture gone");
    R.state.bindTexture(gl.TEXTURE_2D, h);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    for (const [l, y, rows] of quota) { const m = lv[l], w = m.width * 4; gl.texSubImage2D(gl.TEXTURE_2D, l, 0, y, m.width, rows, gl.RGBA, gl.UNSIGNED_BYTE, m.data.subarray(y * w, (y + rows) * w)); }
    R.state.unbindTexture(); quota = [];
  });
  let left = STRIP;
  for (let l = 0; l < lv.length; l++) for (let y = 0; y < lv[l].height;) {
    const w = lv[l].width * 4, rows = Math.min(lv[l].height - y, Math.max(1, Math.floor(left / w)));
    quota.push([l, y, rows]); y += rows; left -= rows * w;
    if (left < w) { await flush(); left = STRIP; }
  }
  if (quota.length) await flush();
  S.log.push({ what: t.name, ms: +worst.toFixed(2), frames: n });
}
function placeholder(rgb) {
  const t = new THREE.DataTexture(new Uint8Array([rgb[0], rgb[1], rgb[2], 255]), 1, 1);
  t.needsUpdate = true;
  return t;
}

// ── shader blocks (injected on top of whatever the material already injects) ───
// roughness: the game's tuned level + the original map's difference from its mean; normal: xy from the map, z rebuilt (blue is roughness)
function skinShader(sh) {
  sh.fragmentShader = "uniform float zHd;\n" + sh.fragmentShader
    .replace("#include <metalnessmap_fragment>",
      "vec4 zNr = texture2D( normalMap, vNormalMapUv );\n  roughnessFactor = mix( roughnessFactor, clamp( roughnessFactor + ( zNr.b - 0.5 ) * " + ROUGH_K.toFixed(2) + ", 0.3, 1.0 ), zHd );\n#include <metalnessmap_fragment>")
    .replace("#include <normal_fragment_maps>",
      "{\n    vec3 mapN = zNr.xyz * 2.0 - 1.0;\n    if ( zHd > 0.5 ) mapN.z = sqrt( max( 0.04, 1.0 - dot( mapN.xy, mapN.xy ) ) );\n    mapN.xy *= normalScale;\n    normal = normalize( tbn * mapN );\n  }");
}
// guns: zCls = 0 steel, 1 polymer, 2 wood; one fetch of the close-up layer. The flat guns read their class from the part table's own uv
function gunShader(sh, isFlat) {
  sh.fragmentShader = "uniform float zHd;\nuniform float zDetOn;\nuniform float zRep;\nuniform mediump sampler2DArray zDet;\n" + sh.fragmentShader
    .replace("#include <color_fragment>", isFlat
      ? "#include <color_fragment>\n  diffuseColor.rgb = mix( diffuseColor.rgb, diffuse * sampledDiffuseColor.rgb, zHd );" : "#include <color_fragment>")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" +
      (isFlat ? "  float zCls = floor( vRoughnessMapUv.x * 4.0 );\n  zCls = zCls > 2.5 ? 0.0 : min( zCls, 1.0 );\n"
        : "  vec3 zS = sampledDiffuseColor.rgb;\n  float zSl = dot( zS, vec3( 0.2126, 0.7152, 0.0722 ) );\n" +
          "  float zCls = zS.r > zS.b * 1.9 && zS.r > zS.g * 1.18 && zS.g > zS.b && zSl < 0.3 ? 2.0 : zSl < 0.03 ? 1.0 : 0.0;\n") +
      "  vec3 zD = texture( zDet, vec3( vNormalMapUv * zRep, zCls ) ).rgb - 0.5;\n  zD *= zDetOn;\n" +
      "  diffuseColor.rgb *= 1.0 + zD.b * 1.3;\n  roughnessFactor = clamp( roughnessFactor + zD.b * 0.8, 0.2, 1.0 );\n" +
      "  vec4 zNr = texture2D( normalMap, vNormalMapUv );\n" + (isFlat ? "  roughnessFactor = mix( roughnessFactor, " + WEAR_ROUGH.toFixed(2) + ", zNr.b * zHd );\n" : ""))
    .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\n" + (isFlat ? "  metalnessFactor = mix( metalnessFactor, " + WEAR_METAL.toFixed(2) + ", zNr.b * zHd * ( zCls < 0.5 ? 1.0 : 0.0 ) );\n" : ""))
    .replace("#include <normal_fragment_maps>",
      "{\n    vec3 mapN = zNr.xyz * 2.0 - 1.0;\n" + (isFlat ? "    if ( zHd > 0.5 ) mapN.z = sqrt( max( 0.04, 1.0 - dot( mapN.xy, mapN.xy ) ) );\n" : "") +
      "    mapN.xy += zD.rg * 1.6;\n    mapN.xy *= normalScale;\n    normal = normalize( tbn * mapN );\n  }");
}
// pickups: no UVs, so the layer is projected along the face's main axis in the model's own metres. Colour and metalness stay the stock ones: a pickup
// must be exactly as easy to see on every tier
function boxShader(sh) {
  sh.vertexShader = "varying vec3 zOp;\nvarying vec3 zOn;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n  zOp = position; zOn = normal;");
  sh.fragmentShader = "varying vec3 zOp;\nvarying vec3 zOn;\nuniform float zDetOn;\nuniform mediump sampler2DArray zDet;\n" + sh.fragmentShader
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\n" +
      "  vec3 zAx = abs( zOn );\n  vec2 zB = ( zAx.x >= zAx.y && zAx.x >= zAx.z ? zOp.zy : zAx.y >= zAx.z ? zOp.xz : zOp.xy ) * " + (1 / TILE_M).toFixed(3) + ";\n" +
      "  vec3 zC = diffuseColor.rgb;\n" +
      "  vec3 zD = ( texture( zDet, vec3( zB, dot( zC, vec3( 0.3333 ) ) < 0.03 ? 1.0 : 0.0 ) ).rgb - 0.5 ) * zDetOn;\n" +
      "  diffuseColor.rgb *= 1.0 + zD.b * 1.5;\n  roughnessFactor = clamp( roughnessFactor + zD.b * 0.9, 0.2, 1.0 );")
    .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" +
      "  {\n    vec3 q0 = dFdx( - vViewPosition ), q1 = dFdy( - vViewPosition );\n    vec2 s0 = dFdx( zB ), s1 = dFdy( zB );\n" +
      "    vec3 p1 = cross( q1, normal ), p0 = cross( normal, q0 );\n    vec3 tt = p1 * s0.x + p0 * s1.x, bb = p1 * s0.y + p0 * s1.y;\n" +
      "    float dd = max( dot( tt, tt ), dot( bb, bb ) );\n    if ( dd > 0.0 ) normal = normalize( normal + ( tt * zD.r + bb * zD.g ) * faceDirection * 1.8 * inversesqrt( dd ) );\n  }");
}

/** Wrap a material once: `hd` on = its own injection, then ours, under its own key + `tag`; off = exactly the material as it was. */
function patch(m, tag, uniforms, inject) {
  if (m.userData.lcHd) return m.userData.lcHd;
  const base = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m), own = Object.prototype.hasOwnProperty.call(m, "customProgramCacheKey");
  const h = { on: false, tag, stock: { map: m.map, normalMap: m.normalMap } };
  // (three's default key is onBeforeCompile's source text: reading it from the wrapper would give the stock look a second program)
  const baseKey = own ? key : () => base.toString();
  Object.defineProperty(m.userData, "lcHd", { value: h, enumerable: false, configurable: true });   // (not enumerable: Material.clone copies userData through JSON)
  m.onBeforeCompile = function (sh, r) {
    // a re-compile re-runs the material's own injection, which makes fresh uniforms (rim colour, hit flash, dither): keep the live values
    const live = {};
    for (const k in m.userData) { const u = m.userData[k]; if (u && typeof u === "object" && "value" in u) live[k] = u.value; }
    base.call(this, sh, r);
    for (const k in live) if (sh.uniforms[k]) sh.uniforms[k].value = live[k];
    // on AND off: three keeps ONE uniform table per material, replaced by every compile, and going back to a program it still holds compiles nothing. Without
    // these entries in the stock compile too, HIGH -> MEDIUM -> HIGH left the array sampler unbound and the driver dropped the draw (guns vanished)
    Object.assign(sh.uniforms, uniforms);
    if (h.on) inject(sh);
  };
  m.customProgramCacheKey = () => (h.on ? baseKey() + tag : baseKey());
  return h;
}
function setOn(m, want) {
  const h = m.userData.lcHd;
  if (!h || h.on === want) return;
  h.on = want;
  if (!want) { m.map = h.stock.map; m.normalMap = h.stock.normalMap; }
  m.needsUpdate = true;
}

// ── who wears what ───────────────────────────────────────────────────────────
const ownSkin = () => { let s = null; try { s = localStorage.getItem("lc_skin"); } catch (e) {} const p = W.phase !== "menu" && W.player && W.player.skin; return SKINS.includes(p) ? p : SKINS.includes(s) ? s : SKINS[0]; };
const wantSize = (skin) => (W.gfxTier === "ultra" || skin === ownSkin() ? "2k" : "1k");
const best = (skin) => { for (const z of ["2k", "1k"]) { const t = S.tex.get(skin + ":" + z); if (t && t.c) return t; } return null; };

function dressSkin(m, skin) {
  const h = m.userData.lcHd, t = on ? best(skin) : null;
  if (!h || !h.on) return;
  h.u.value = t ? 1 : 0;
  m.map = t ? t.c : h.stock.map; m.normalMap = t ? t.n : h.stock.normalMap;
}
function eachBody(fn) { for (const a of (W && W.actors) || []) for (const b of a._bodies || []) if (b.material && SKINS.includes(a.skin)) fn(b.material, a.skin); }
function syncBodies() {
  eachBody((m, skin) => {
    if (!m.normalMap || !m.map) return;
    if (on && !m.userData.lcHd) { const u = { value: 0 }; patch(m, "Hd1", { zHd: u }, skinShader).u = u; }
    if (!m.userData.lcHd) return;
    setOn(m, on); dressSkin(m, skin);
  });
}
function syncGuns() {
  const P = W._weaponProtos;
  if (!P) return;
  for (const id of Object.keys(UV_M)) {
    if (!P[id]) continue;
    P[id].traverse((o) => {
      const m = o.isMesh && o.material;
      if (!m || !m.isMeshStandardMaterial) return;
      const isFlat = o.name === "wpn_cc0";
      if (!isFlat && !(m.map && m.normalMap)) return;            // a composed fallback gun: as it is
      if (on && !m.userData.lcHd) {
        const u = { hd: { value: 0 }, rep: { value: UV_M[id] / TILE_M } };
        const h = patch(m, isFlat ? "lcGunHdF1" : "lcGunHd1", { zHd: u.hd, zRep: u.rep, zDet: DET, zDetOn: DET_ON }, (sh) => gunShader(sh, isFlat));
        h.u = u; h.flat = isFlat ? id : null; S.mats.add(m);
      }
      const h = m.userData.lcHd;
      if (!h) return;
      setOn(m, on);
      if (h.flat) m.normalScale.y = on ? -1 : 1;                 // the baked maps are glTF style (green up, v down), like the six GLB guns
      if (h.flat) { m.roughnessMap.channel = on ? 1 : 0; flatUv(id, o.geometry); }
      if (on && h.flat) {
        const t = S.tex.get("gun:" + id);
        if (t && t.c) { m.map = t.c; m.normalMap = t.n; h.u.hd.value = 1; }
        else { m.map = white || (white = placeholder([255, 255, 255])); m.normalMap = flat || (flat = placeholder([128, 128, 0])); h.u.hd.value = 0; }
      }
    });
  }
}
/** A flat gun's uv sets, on the held model and its loot pool (the pool's geometry is a transformed copy, same corners). On: uv = the unwrap, uv1 = the part
 *  table; off: the part table alone in uv, as built. The unwrap must be `uv`: three's shared shadow material copies a caster's map, and a map on uv1
 *  is a depth program no other object has (it linked mid-match, the first time one of these guns cast a shadow). */
function flatUv(id, geo) {
  const t = S.tex.get("gun:" + id), un = on && t && t.uv;
  const put = (g) => {
    const A = g.attributes, table = A.uv1 || A.uv;
    if (on) { if (!A.uv1) g.setAttribute("uv1", table); if (un && A.uv !== un && A.position.count === un.count) g.setAttribute("uv", un); }
    else if (A.uv1) { g.setAttribute("uv", table); g.deleteAttribute("uv1"); }
  };
  put(geo);
  lootMeshes((o) => { if (o.name === "loot-model:w:" + id) put(o.geometry); });
}
function lootMeshes(fn) { const g = W._groups && W._groups.loot; if (g) g.traverse((o) => { if (o.isInstancedMesh && o.name.startsWith("loot-model:")) fn(o); }); }
function syncPickups() {
  lootMeshes((o) => {
    if (!/^loot-model:(ammo:|c:(frag|smoke)$)/.test(o.name)) return;
    const m = o.material;
    if (!m || !m.isMeshStandardMaterial || !m.vertexColors || m.map) return;
    if (on && !m.userData.lcHd) { patch(m, "lcBoxHd1", { zDet: DET, zDetOn: DET_ON }, boxShader); S.mats.add(m); }
    if (m.userData.lcHd) setOn(m, on);
  });
}
function sync() { syncBodies(); syncGuns(); syncPickups(); syncMenu(); }

// ── the locker preview: its own renderer, so its own copy of the pair (the pixels stay on these textures until the skin leaves the stage) ──
/** hud.js hands over the skin it just put on the stage. The GLB's material is shared with every later match, so the preview gets a copy. */
export function menuSkin(root, skin) {
  dropMenu();
  let mesh = null;
  root.traverse((o) => { if (o.isSkinnedMesh && !mesh) mesh = o; });
  if (!mesh || !SKINS.includes(skin)) return;
  S.menu = { mesh, skin, stock: mesh.material, mat: null, t: null, busy: false };
  syncMenu(); plan();
}
function dropMenu() { const p = S.menu; S.menu = null; if (p) undress(p); }
function undress(p) { if (p.mat) { p.mesh.material = p.stock; p.mat.dispose(); p.mat = null; } freeSet(p.t); p.t = null; }
async function syncMenu() {
  const p = S.menu;
  if (!p) return;
  if (!on) { undress(p); return; }
  if (p.t || p.busy) return;
  p.busy = true;
  const t = { c: null, n: null };
  try { for (const k of ["c", "n"]) t[k] = texture(await levels("chars/hd/" + p.skin + "_" + k + "2k.avif", k === "c"), k === "c", "menu " + k); }
  catch (e) { console.warn("[hd] the locker keeps the stock skin:", e && e.message); return; }
  finally { p.busy = false; }
  if (S.menu !== p || !on) return;
  p.t = t;
  p.mat = p.stock.clone();
  const u = { value: 1 };
  p.mat.onBeforeCompile = (sh) => { sh.uniforms.zHd = u; skinShader(sh); };
  p.mat.customProgramCacheKey = () => "lcMenuHd1";
  p.mat.map = t.c; p.mat.normalMap = t.n; p.mesh.material = p.mat;
}

// ── loading: one file set at a time, never while a match is being built ───────
function plan() {
  if (!on) return;
  const q = [], own = ownSkin(), need = (k, job) => { if (!S.tex.has(k)) q.push([k, job]); };
  const skin = (s, z) => need(s + ":" + z, () => loadSkin(s, z));
  skin(own, "2k");
  if (!detDone) need("detail", loadDetail);
  for (const g of FLAT) need("gun:" + g, () => loadGun(g));
  for (const s of SKINS) if (s !== own) skin(s, wantSize(s));
  S.queue = q;
  pump();
}
async function pump() {
  if (S.busy) return;
  S.busy = true;
  try {
    while (on && S.queue.length) {
      // the match's own downloads and its warm-up come first; behind a tab switch rAF stops and so does this
      if (W._starting) { await new Promise((r) => setTimeout(r, 250)); continue; }
      const [k, job] = S.queue.shift();
      if (S.tex.has(k)) continue;
      S.tex.set(k, "loading");
      try {
        if (S.menu && W.phase === "menu") await new Promise((r) => setTimeout(r, 400));      // the menu's own first seconds stay free
        const t = await job();
        if (!on) { freeSet(t); S.tex.delete(k); break; }
        S.tex.set(k, t); sync();
        const lo = k.endsWith(":2k") && k.replace(":2k", ":1k"), o = lo && S.tex.get(lo);     // HIGH -> ULTRA: the 1K set is not needed any more
        if (o && o.c) { freeSet(o); S.tex.delete(lo); }
      } catch (e) { S.tex.set(k, "failed"); console.warn("[hd] kept the stock textures:", k, e && e.message); }
    }
  } finally { S.busy = false; }
}
async function pair(stem, z, name) {
  const t = { c: null, n: null };
  try {
    for (const k of ["c", "n"]) { t[k] = texture(await levels(stem + "_" + k + z + ".avif", k === "c"), k === "c", name + " " + k + z); await upload(t[k]); }   // one at a time: at most one 22 MB copy in memory
  } catch (e) { freeSet(t); throw e; }
  return t;
}
const loadSkin = (s, z) => pair("chars/hd/" + s, z, s);
async function loadGun(g) {
  const res = await fetch(url("props/wpn_hd/" + g + ".uv"));
  if (!res.ok) throw new Error(g + ".uv " + res.status);
  const uv = new THREE.BufferAttribute(new Uint16Array(await res.arrayBuffer()), 2, true);
  const t = await pair("props/wpn_hd/" + g, "", g);
  t.uv = uv;
  return t;
}
async function loadDetail() {
  const m = (await levels("props/wpn_hd/detail.avif", false))[0], z = m.width;
  const t = new THREE.DataArrayTexture(m.data, z, z, m.height / z);          // 3 MB with its mips: one upload
  t.name = "detail"; t.format = THREE.RGBAFormat; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = W._texAniso || 4; t.needsUpdate = true;
  await frame();
  const t0 = performance.now(); W.kernel.renderer.initTexture(t);
  S.log.push({ what: t.name, ms: +(performance.now() - t0).toFixed(2), frames: 1 });
  DET.value = t; DET_ON.value = 1; detDone = true;
  return t;
}
function freeSet(t) { if (!t || typeof t !== "object") return; for (const x of [t.c, t.n]) if (x) x.dispose(); }
/** back on MEDIUM / LOW: the 2K sets leave the GPU (the browser's HTTP cache brings them back); the small close-up layer stays */
function freeSkins() { for (const [k, t] of [...S.tex]) if (t !== "loading" && k !== "detail" && !k.startsWith("gun:")) { freeSet(t); S.tex.delete(k); } }

// ── wiring ───────────────────────────────────────────────────────────────────
const tierWants = () => (W.gfxTier === "high" || W.gfxTier === "ultra") && !(W._gfx && W._gfx.touch);
function onTier() {
  const want = tierWants(), flip = want !== on;
  on = want;
  if (on && !DET.value) { const t = new THREE.DataArrayTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, 1); t.needsUpdate = true; DET.value = t; }
  sync();
  if (!on) { S.queue = []; freeSkins(); }
  // both programs of every changed material link at the switch, never when a bot or a pickup first comes into view
  if (flip && W.hdRewarm) W.hdRewarm("hd " + (on ? "on" : "off"));
  plan();
}
export function install(world) {
  W = world;
  W.events.on("gfxTier", onTier);
  W.hdMenuSkin = menuSkin;
  if (W._menuSkin && W._menuSkin[0].parent) menuSkin(W._menuSkin[0], W._menuSkin[1]);     // the locker was up before this file arrived
  W.hdStats = () => ({ on, tier: W.gfxTier, own: ownSkin(), loaded: [...S.tex].filter(([, t]) => typeof t === "object").map(([k]) => k), failed: [...S.tex].filter(([, t]) => t === "failed").map(([k]) => k),
    queued: S.queue.length, busy: S.busy, detail: DET_ON.value, uploads: S.log.slice(),
    mb: +([...S.tex.values()].reduce((s, t) => s + (typeof t !== "object" ? 0 : [t.c, t.n, t.isTexture ? t : null].reduce((q, x) => q + (x && x.image ? x.image.width * x.image.height * (x.image.depth || 1) * 4 * 4 / 3 : 0), 0)), 0) / 1e6).toFixed(1) });
  // a lost and restored context comes back with empty storage: drop the sets, wear the stock maps, load again (the files are in the HTTP cache)
  W.kernel.renderer.domElement.addEventListener("webglcontextrestored", () => {
    for (const [k, t] of [...S.tex]) if (k !== "detail" && t !== "loading") { freeSet(t); S.tex.delete(k); }
    sync(); plan();
  });
  W._hd = { S, sync, force: (v) => { on = !!v && tierWants(); sync(); } };     // probe handle (force: an A/B on one frozen view, nothing is freed)
  onTier();
}
/** inside the warm-up of every match: the new roster's materials take the HD program before anything compiles. Adds no object. */
export function warmObjects() { dropMenu(); sync(); plan(); return []; }
