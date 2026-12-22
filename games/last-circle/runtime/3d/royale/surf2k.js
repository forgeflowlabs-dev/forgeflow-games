/**
 * royale/surf2k.js - 2K walls and crisp grass / sand (owner 2026-12-21: desktop HIGH and ULTRA only).
 *
 * maps.js imports this file (with its own ?v=) ONLY when the tier in force is high / ultra on a desktop: medium, low and touch never download a byte of it.
 *  WALLS    the building detail array (maps.js uLcBld: 13 layers, 512 px) is replaced by a 2048 px one of the same 13 layers: brick, both plasters, board
 *           siding, roof tiles, concrete and sheet metal from their 2K photos, the other six the shipped texels magnified. The programs read it through one
 *           shared uniform, so the swap is a uniform: no program, no draw, no texture unit changes.
 *  TERRAIN  a second material on the terrain chunks: the three ground photos at 2K, each laid in turned, shifted patches instead of one lattice (the repeat
 *           seen from the air), a slow tone drift, and a close-up grass / sand photo with relief that fades out by 34 m. Every term averages 1: the ground
 *           keeps the vertex colour the minimap and the tufts share. One array sampler replaces the medium material's three.
 * Both arrays are BC7 (GPU-compressed: 73 + 28 MB; RGBA would be 291 + 112), decoded and encoded in workers (surf2k_worker.js) AFTER the match is playable,
 * uploaded in 0.5 MB steps, and only then switched in; the terrain material is linked first. No BC7 / worker / file: the medium look stays, one warning.
 * A tier change in a match goes both ways; leaving high / ultra frees both arrays. ?surf2k=0 = off (A/B, rollback); ?surf2k=walls | terrain = one half.
 */
import * as THREE from "three";
const _V = (() => { try { return new URL(import.meta.url).search || ""; } catch (e) { return ""; } })();
const N = 2048, LEVELS = 12;
const WALL = [0, 1, 2, 3, 4, 5, 10];                       // (maps.js BLD_CODES' layers with a 2K file: _tools/surf2k_tex.py)
const TER = [["photo", "t_aerial_grass_rock"], ["photo", "t_aerial_beach_01"], ["photo", "t_aerial_sand"], ["tile", "n_grass"], ["tile", "n_sand"]];
const U = { uLcTer: { value: null }, uLcTerK: { value: new THREE.Vector4(1, 1, 1, 1) } };      // K: x = close-up grain, y = its relief, z = tone drift, w = patches (0 = one lattice)
const S = { walls: null, ter: null, busy: null, failed: false, ms: {}, swaps: 0, steps: 0, maxStep: 0, began: null };
const PRE = { walls: null, terrain: null };                 // the empty arrays, made behind the loading screen of a match that starts on high / ultra
let W = null, A = null;                                     // the game, maps.js's side: { LCU, tex, lcPatch, tier }
const tick = (ms) => new Promise((r) => setTimeout(r, ms));
const on = () => W.gfxTier && !(W._gfx && W._gfx.touch) && (A.tier(W) === "high" || A.tier(W) === "ultra") && !S.failed;
const inMatch = () => !!W.match && (W.phase === "lobby" || W.phase === "drop" || W.phase === "match");
const aniso = () => Math.min(W.kernel.renderer.capabilities.getMaxAnisotropy(), Math.max(2, W._texAniso || 4));

/** jobs -> done(index, mips) one at a time, over a few workers that end with the last job */
async function encodeAll(jobs, done) {
  const n = Math.min(jobs.length, Math.max(1, Math.min(3, ((navigator.hardwareConcurrency || 4) >> 1) - 1)));
  let next = 0, tail = Promise.resolve(), stop = null;
  await Promise.all(Array.from({ length: n }, () => new Promise((res, rej) => {
    const w = new Worker(new URL("./surf2k_worker.js" + _V, import.meta.url));
    const end = (e) => { w.terminate(); if (e) { stop = e; rej(e); } else res(); };
    const feed = () => { if (stop || next >= jobs.length || !on()) return end(stop); const i = next++; w.postMessage(Object.assign({ id: i }, jobs[i]())); };
    w.onerror = (e) => end(new Error("worker: " + (e.message || "failed to start")));
    w.onmessage = (ev) => { const m = ev.data; if (m.error) return end(new Error(m.error)); tail = tail.then(() => stop ? null : done(m.id, m.mips)); tail.then(feed, end); };
    feed();
  })));
  await tail;
}
/** an empty BC7 array on the GPU (three allocates and samples it, the blocks go in with put) */
function makeArray(layers) {
  const mips = []; for (let s = N; s >= 1; s >>= 1) mips.push({ data: null, width: s, height: s });
  const t = new THREE.CompressedArrayTexture(mips, N, N, layers, THREE.RGBA_BPTC_Format, THREE.UnsignedByteType);
  t.colorSpace = THREE.NoColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = false; t.anisotropy = aniso(); t.source.dataReady = false; t.needsUpdate = true;
  const r = W.kernel.renderer, gl = r.getContext(), p = r.properties.get(t);
  r.initTexture(t);
  if (p.__webglTexture) {                                    // one empty block everywhere: the driver's own clearing of the new memory happens here, not beside a frame
    r.state.bindTexture(gl.TEXTURE_2D_ARRAY, p.__webglTexture);
    for (let l = 0; l < LEVELS; l++) { const s = Math.min(4, N >> l); for (let k = 0; k < layers; k++) gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, k, s, s, 1, r.extensions.get("EXT_texture_compression_bptc").COMPRESSED_RGBA_BPTC_UNORM_EXT, new Uint8Array(16)); }
    r.state.unbindTexture();
  }
  return t;
}
/** wait until the GPU has done what it was given: the next step never queues behind the last one */
async function settle() {
  const gl = W.kernel.renderer.getContext(), f = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  for (const t0 = performance.now(); performance.now() - t0 < 3000;) { await tick(20); if (!f || gl.isContextLost() || gl.getSyncParameter(f, gl.SYNC_STATUS) === gl.SIGNALED) break; }
  if (f) gl.deleteSync(f);
}
/** one layer's blocks, 0.5 MB a step, each after the last is done: never one long frame */
async function put(t, layer, mips) {
  const r = W.kernel.renderer, gl = r.getContext(), fmt = r.extensions.get("EXT_texture_compression_bptc").COMPRESSED_RGBA_BPTC_UNORM_EXT;
  const step = (parts) => {
    const p = r.properties.get(t); if (!p.__webglTexture) return;
    const t0 = performance.now();
    r.state.bindTexture(gl.TEXTURE_2D_ARRAY, p.__webglTexture);
    for (const [l, y, h, b] of parts) { const s = N >> l; gl.compressedTexSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, y, layer, s, h, 1, fmt, b); }
    r.state.unbindTexture();
    S.steps++; S.maxStep = Math.max(S.maxStep, performance.now() - t0);
  };
  for (let l = 0; l < 2; l++) { const n = l ? 2 : 8, h = (N >> l) / n, q = mips[l].length / n; for (let k = 0; k < n; k++) { step([[l, k * h, h, mips[l].subarray(k * q, (k + 1) * q)]]); await settle(); } }
  step(mips.slice(2).map((b, i) => [i + 2, 0, N >> (i + 2), b])); await settle();
}
async function loadArray(name, jobs) {
  const t0 = performance.now(), t = PRE[name] || makeArray(jobs.length); PRE[name] = null;
  let n = 0;
  try { await encodeAll(jobs, async (i, mips) => { await put(t, i, mips); n++; }); }
  catch (e) { t.dispose(); throw e; }
  if (n < jobs.length) { t.dispose(); return null; }          // (the tier went down meanwhile)
  t.name = "surf2k:" + name; S.ms[name] = Math.round(performance.now() - t0);
  return t;
}
const url = (n) => new URL((W.assetBase || "") + "assets/tex/hi/" + n + ".avif", document.baseURI).href;
function loadWalls() {
  const im = A.tex.bld && A.tex.bld.image; if (!im || im.width !== 512) return Promise.resolve(null);        // (the shipped strips never arrived: plain walls stay plain)
  const jobs = []; for (let l = 0; l < im.depth; l++) jobs.push(WALL.includes(l) ? () => ({ kind: "wall", url: url("b" + l) }) : () => ({ kind: "up", size: 512, data: im.data.slice(l * 1048576, (l + 1) * 1048576) }));
  return loadArray("walls", jobs);
}
const loadTer = () => loadArray("terrain", TER.map(([kind, n]) => () => ({ kind, url: url(n) })));

/** the high / ultra terrain material: `T.base` = the medium one (its canvas grain, its colour), T.defs = its world-shader defines */
function terrainMaterial(T) {
  const b = T.base, m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: b.roughness, metalness: 0, map: b.map, normalMap: b.normalMap, normalScale: b.normalScale.clone() });
  m.color.copy(b.color); m.userData.photo = true; m.name = "terrain:2k";
  m.customProgramCacheKey = () => "lc-terrain-2k-v1";
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLcTer = U.uLcTer; sh.uniforms.uLcTerK = U.uLcTerK;
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vSplat;
uniform highp sampler2DArray uLcTer; uniform vec4 uLcTerK;
vec3 ltN = vec3( 0.0 ); float ltR = 0.0;
float ltH( vec2 p ) { vec3 q = fract( p.xyx * 0.1031 ); q += dot( q, q.yzx + 33.33 ); return fract( ( q.x + q.y ) * q.z ); }
float ltV( vec2 p ) { vec2 i = floor( p ), f = p - i; f = f * f * ( 3.0 - 2.0 * f ); return mix( mix( ltH( i ), ltH( i + vec2( 1.0, 0.0 ) ), f.x ), mix( ltH( i + vec2( 0.0, 1.0 ) ), ltH( i + vec2( 1.0, 1.0 ) ), f.x ), f.y ); }
vec3 ltP( float l, vec2 p, vec2 dx, vec2 dy, float id ) {        // the photo as patch \`id\` lays it: its own turn and shift (the stored value is a square root)
  float a = id * 2.4; mat2 m = mat2( cos( a ), sin( a ), -sin( a ), cos( a ) );
  vec3 v = textureGrad( uLcTer, vec3( m * p + fract( id * vec2( 0.618, 0.382 ) ), l ), m * dx, m * dy ).rgb;
  return v * v * 4.0;
}
vec3 ltMacro( float l, vec2 p, vec2 dx, vec2 dy, vec2 id, float w, float chroma, float gain ) {
  vec3 r = vec3( 0.0 );
  if ( w < 0.996 ) r += ( 1.0 - w ) * ltP( l, p, dx, dy, id.x );
  if ( w > 0.004 ) r += w * ltP( l, p, dx, dy, id.y );
  r = 1.0 + ( clamp( r, 0.25, 3.0 ) - 1.0 ) * gain;
  return mix( vec3( dot( r, vec3( 0.2126, 0.7152, 0.0722 ) ) ), r, chroma );
}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
{
  vec2 wxz = vMapUv * 8.0, dx = dFdx( wxz ), dy = dFdy( wxz );
  float ws = vSplat.x + vSplat.y + vSplat.z;
  if ( ws > 0.003 ) {
    // which patch: a noise cut into steps of about 5 m (wider ones show whole tiles again), neighbours cross-faded over the middle of a step (one read elsewhere)
    float n = ltV( wxz / 30.0 ) * 6.0 * uLcTerK.w, id = floor( n ), w = smoothstep( 0.3, 0.7, n - id );
    vec3 d = vec3( 0.0 );
    if ( vSplat.x > 0.003 ) d += vSplat.x * ltMacro( 0.0, wxz / 15.0, dx / 15.0, dy / 15.0, vec2( id, id + 1.0 ), w, 0.15, 0.85 );
    if ( vSplat.y > 0.003 ) d += vSplat.y * ltMacro( 1.0, wxz / 18.0, dx / 18.0, dy / 18.0, vec2( id, id + 1.0 ), w, 0.3, 2.4 );
    if ( vSplat.z > 0.003 ) d += vSplat.z * ltMacro( 2.0, wxz / 21.0, dx / 21.0, dy / 21.0, vec2( id, id + 1.0 ), w, 0.25, 0.8 );
    d *= 1.0 + ( ltV( wxz / 118.0 + 7.3 ) - 0.5 ) * 0.1 * uLcTerK.z;
    // underfoot: the close-up photo's grain, roughness and relief, gone by 34 m (its mip levels are flat long before)
    float nw = ( 1.0 - smoothstep( 14.0, 34.0, length( vLcW - cameraPosition ) ) ) * uLcTerK.x;
    if ( nw > 0.0 ) {
      float g = vSplat.x / ws; vec4 s = vec4( 0.0 );
      if ( g > 0.01 ) s += g * ( textureGrad( uLcTer, vec3( wxz / 3.8, 3.0 ), dx / 3.8, dy / 3.8 ) - 0.50196 ) * vec4( 0.62, 0.5, 0.9, 0.9 );
      if ( g < 0.99 ) s += ( 1.0 - g ) * ( textureGrad( uLcTer, vec3( mat2( 0.8, 0.6, -0.6, 0.8 ) * wxz / 3.2, 4.0 ), dx / 3.2, dy / 3.2 ) - 0.50196 ) * vec4( 0.95, 0.6, 1.1, 1.1 );
      d *= clamp( 1.0 + s.r * 1.9922 * nw, 0.3, 1.9 );
      ltR = s.g * nw;
      ltN.xz = s.ba * 2.0 * nw * uLcTerK.y;
    }
    diffuseColor.rgb *= mix( vec3( 1.0 ), d / ws, min( 1.0, ws ) );
  }
}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp( roughnessFactor + ltR, 0.6, 1.0 );")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize( normal + ( viewMatrix * vec4( ltN, 0.0 ) ).xyz );");
  };
  return A.lcPatch(m, T.defs);
}
/** link the terrain material against the live scene (its lights, shadows, target) before it is drawn */
async function link(T, mat) {
  const k = W.kernel, r = k.renderer, prev = r.getRenderTarget(), o = new THREE.Mesh(T.group.children[0].geometry, mat);
  o.receiveShadow = true; o.frustumCulled = false;
  try { r.setRenderTarget(k.composer && !k.composer.isDirectPost ? k.composer.readBuffer : null); r.compile(o, W.camera || k.camera, W.scene); } finally { r.setRenderTarget(prev); }
  for (const t0 = performance.now(); performance.now() - t0 < 20000 && W._terr === T; await tick(10)) { const p = r.properties.has(mat) ? r.properties.get(mat).currentProgram : null; if (!p || typeof p.isReady !== "function" || p.isReady()) return; }
}
function setTerrain(T, hi) { const m = hi ? T.hi || (T.hi = terrainMaterial(T)) : T.base; if (T.cur === m) return; T.cur = m; for (const c of T.group.children) if (c.isMesh) c.material = m; S.swaps++; }
function setWalls(t) {
  const b = A.tex.bld; if (!b || A.LCU.uLcBld.value === t) return;
  A.LCU.uLcBld.value = t; S.swaps++;
  if (t !== b) b.dispose();                                  // (its GPU copy only: the texels stay in memory, three uploads them again when medium needs them)
}
/** the anisotropy of the tier in force, without uploading the blocks again (they are not kept) */
function setAniso(t) {
  if (!t || t.anisotropy === aniso()) return;
  const r = W.kernel.renderer, gl = r.getContext(), x = r.extensions.get("EXT_texture_filter_anisotropic"), p = r.properties.get(t);
  t.anisotropy = aniso(); if (!x || !p.__webglTexture) return;
  r.state.bindTexture(gl.TEXTURE_2D_ARRAY, p.__webglTexture); gl.texParameterf(gl.TEXTURE_2D_ARRAY, x.TEXTURE_MAX_ANISOTROPY_EXT, t.anisotropy); r.state.unbindTexture();
}
/** bring the surfaces to the tier in force. Called by maps.js when a map is built (the arrays a former match loaded are in at once, so the warm-up links the
 *  material) and on every tier change. */
export function sync(w, a) {
  W = w; A = a; W._surf = S; S.U = U;
  if (on()) { setAniso(S.walls); setAniso(S.ter); if (S.walls) setWalls(S.walls); if (S.ter && W._terr && (W._starting || !inMatch())) setTerrain(W._terr, true); }
  if (!S.busy) S.busy = run().catch((e) => { S.failed = true; console.warn("[surf2k] 2K surfaces unavailable, the standard ones stay:", e && e.message || e); }).finally(() => { S.busy = null; });
  return S.busy;
}
async function run() {
  const r = W.kernel.renderer;
  if (typeof Worker !== "function" || typeof OffscreenCanvas !== "function" || !r.extensions.has("EXT_texture_compression_bptc")) { S.failed = true; return; }
  for (;;) {
    if (!on()) {
      if (W._terr) setTerrain(W._terr, false);
      if (A.tex.bld) setWalls(A.tex.bld);
      for (const k of ["walls", "ter"]) if (S[k]) { S[k].dispose(); S[k] = null; }
      for (const k in PRE) if (PRE[k]) { PRE[k].dispose(); PRE[k] = null; }
      U.uLcTer.value = null;
      if (!on()) return;
    }
    if (W._starting && !S.walls && !PRE.walls && A.want !== "terrain" && A.tex.bld && A.tex.bld.image) PRE.walls = makeArray(A.tex.bld.image.depth);
    if (W._starting && !S.ter && !PRE.terrain && A.want !== "walls") PRE.terrain = makeArray(TER.length);
    while (on() && W._starting) await tick(250);             // (never beside the loading screen's own work: the match is playable first)
    if (!on()) continue;
    if (!inMatch()) return;                                  // (the next map build calls again)
    if (S.began === null) S.began = !!W._starting;           // (gate w10_walls: false = after the match start)
    if (A.want !== "terrain") { if (!S.walls) S.walls = await loadWalls(); if (!on()) continue; if (S.walls) setWalls(S.walls); }
    if (A.want !== "walls") {
      if (!S.ter) { S.ter = await loadTer(); U.uLcTer.value = S.ter; }
      if (!on()) continue;
      const T = W._terr;
      if (S.ter && T && T.cur !== T.hi) { T.hi = T.hi || terrainMaterial(T); await link(T, T.hi); if (!on() || W._terr !== T) continue; setTerrain(T, true); }
    }
    if (on()) return;
  }
}
