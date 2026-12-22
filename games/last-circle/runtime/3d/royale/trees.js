/**
 * trees.js - W10 gfx-trees (owner 2026-12-21: graphics up on HIGH and ULTRA, desktop only): real trees, bushes and grass tufts.
 *
 * MEDIUM, LOW and every touch device never import this file, never request its assets and draw the GLB props exactly as before. On high / ultra each foliage
 * kind (tree, pine, birch, palm, bush) is drawn from a light model built ON the original prop (_tools/trees_hd/treegen.py: the same trunk line, crown surface,
 * height and base point), so the reference meshes, the colliders, concealAt and destroyProp are untouched and a tree covers what it covered (gate w10_trees).
 *
 * DRAWING: per kind three InstancedMeshes (near 1.9-2.8k / mid 0.26-0.85k / far 0.15-0.4k triangles, one atlas: a bark strip + leaf boughs) and one
 * shadow-only InstancedMesh (the mid model round the camera focus: its count is non-zero inside the shadow pass only). All of them share ONE program + ONE
 * depth program; per kind / level values are uniforms. A level hands over to the next through a complementary screen-door dither over a few metres (no pop,
 * no hole), the leaf alpha is scaled up with the mip level (a far crown neither thins out nor sparkles), the last 12 % of the draw distance shrinks as before.
 *
 * LOADING: the meshes are in the scene (one degenerate triangle, 1 x 1 textures) when the match warm-up runs, so both programs link under the loading
 * screen; the files are fetched once the match is playable, uploaded one per frame, then dithered in over the old models, which stop drawing when it is done.
 * URL: ?trees=0 keeps the old models on every tier (A/B, rollback).
 */
import * as THREE from "three";

export const TREE_KINDS = ["tree", "pine", "birch", "palm", "bush"];
const WIND = { tree: [6.5, 0.42, 0.05], pine: [8, 0.34, 0.03], birch: [7, 0.46, 0.055], palm: [7, 0.6, 0.06], bush: [1.4, 0.09, 0.03] };   // [height, sway, flutter] m: the props' own sway (maps.js WIND_K)
// where near hands over to mid and mid to far (m), and the hand-over length
const LOD = { high: { near: 26, mid: 78, bush: 0.6 }, ultra: { near: 40, mid: 120, bush: 0.6 } }, BAND = [5, 12];
const MARGIN = 3;                                     // the cull re-runs after 2 m of camera travel: every list holds this much more than its band
const CACHE = { geo: {}, tex: {}, grass: null };      // page-lifetime (a second match starts with the real models)

const GLSL_FADE = `
uniform vec4 uTrB; uniform vec4 uTrK;
varying vec4 vTr; varying vec2 vTrF;
float trIgn( vec2 p ) { return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) ); }`;
// alpha: the opaque inside (vTr.a) never tests; a leaf's alpha grows with the mip level it is read at, so its coverage holds with distance
const GLSL_ALPHA = `
{
  vec2 trx = dFdx( vMapUv ) * 1024.0, tryy = dFdy( vMapUv ) * 1024.0;
  float trl = max( 0.0, 0.5 * log2( max( dot( trx, trx ), dot( tryy, tryy ) ) + 1e-6 ) );
  if ( vTr.a < 0.5 && diffuseColor.a * ( 1.0 + 0.25 * trl ) < 0.5 ) discard;
  diffuseColor.a = 1.0;
}`;

function patchVertex(sh, depth) {
  sh.vertexShader = sh.vertexShader
    .replace("#include <common>", `#include <common>
attribute vec4 aTree;
uniform vec4 uTrB; uniform vec4 uTrK; uniform vec3 uTrW; uniform vec3 uTrSun;
varying vec4 vTr; varying vec2 vTrF;${depth ? "" : "\nvarying vec3 vTrT;"}`)
    .replace("#include <begin_vertex>", `#include <begin_vertex>
{
  vTr = aTree;
  vec3 tro = instanceMatrix[ 3 ].xyz;
${depth ? "  vTrF = vec2( 1.0, 0.0 );" : `  float trd = distance( cameraPosition, tro );
  vTrF = vec2( clamp( ( trd - uTrB.x ) * uTrB.y, 0.0, 1.0 ), clamp( ( trd - uTrB.z ) * uTrB.w, 0.0, 1.0 ) );
  // no two trees quite alike: brightness and a green-to-olive drift from the place it stands on
  float trh = fract( sin( dot( floor( tro.xz * 4.0 ), vec2( 12.9898, 78.233 ) ) ) * 43758.5453 ), trg = fract( trh * 57.31 );
  vTrT = mix( vec3( 1.0 ), vec3( 0.74 + 0.2 * trg, 1.08, 1.0 + 0.25 * trh ), aTree.g ) * ( 0.88 + 0.24 * trh );`}
}`);
  if (!depth) {
    // the leaves read the shadow map a little toward the sun: the crown's own card-size shadows (10 cm texels) turn into soft masses instead of speckle
    sh.vertexShader = sh.vertexShader.replace("#include <shadowmap_vertex>", "#ifdef USE_SHADOWMAP\n  worldPosition.xyz += uTrSun * ( 0.55 * aTree.g * uTrK.y );\n#endif\n#include <shadowmap_vertex>");
  }
}

function leafMaterial(ctx, U) {
  const m = new THREE.MeshStandardMaterial({ map: ctx.blank.map, roughness: 0.92, metalness: 0, side: THREE.DoubleSide });
  m.name = "trees-hd";
  m.customProgramCacheKey = () => "lc-trees-1";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U);
    patchVertex(sh, false);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", "#include <common>" + GLSL_FADE + "\nvarying vec3 vTrT;\nuniform sampler2D uTrBark;")
      .replace("#include <map_fragment>", `
{
  float trn = trIgn( gl_FragCoord.xy );                                  // level n leaves exactly the pixels level n + 1 takes
  if ( ( vTrF.x < 1.0 && trn >= vTrF.x ) || trn < vTrF.y || trn >= uTrK.x ) discard;
}
#include <map_fragment>` + GLSL_ALPHA + `
diffuseColor.rgb *= vTrT * vTr.r;`)
      // the crown's baked round normals light both faces of a card alike; bark takes its normal map in a frame from the uv derivatives
      .replace("#include <normal_fragment_begin>", `#include <normal_fragment_begin>
normal = normalize( vNormal ); nonPerturbedNormal = normal;
{
  vec2 trdx = dFdx( vMapUv ), trdy = dFdy( vMapUv ); vec3 q0 = dFdx( vViewPosition ), q1 = dFdy( vViewPosition );
  if ( vTr.g < 0.5 ) {
    vec3 trb = textureGrad( uTrBark, vec2( vMapUv.x * 4.0, vMapUv.y ), vec2( trdx.x * 4.0, trdx.y ), vec2( trdy.x * 4.0, trdy.y ) ).xyz * 2.0 - 1.0;
    vec3 q1p = cross( q1, normal ), q0p = cross( normal, q0 );
    vec3 trT = q1p * trdx.x + q0p * trdy.x, trBt = q1p * trdx.y + q0p * trdy.y; float trD = max( dot( trT, trT ), dot( trBt, trBt ) );
    trb.xy *= trD > 0.0 ? 1.15 * inversesqrt( trD ) : 0.0;
    normal = normalize( trT * trb.x - trBt * trb.y + normal * trb.z );
  }
}`)
      // light through the leaves: the sun on the far side of a leaf glows yellow-green on this one, most when the eye looks toward the sun
      .replace("#include <lights_fragment_begin>", `#include <lights_fragment_begin>
#if NUM_DIR_LIGHTS > 0
{
  float trs = clamp( 0.45 - 0.55 * dot( geometryNormal, directLight.direction ), 0.0, 1.0 ), trv = pow( clamp( - dot( geometryViewDir, directLight.direction ), 0.0, 1.0 ), 3.0 );
  reflectedLight.directDiffuse += directLight.color * BRDF_Lambert( material.diffuseColor ) * vec3( 0.95, 1.3, 0.55 ) * ( vTr.g * ( 0.42 * trs + 0.5 * trv ) );
}
#endif`);
  };
  ctx.lcPatch(m, { LC_CLOUD: "", LC_WIND: "", LC_WIND_H: "uTrW.x", LC_WIND_A: "uTrW.y", LC_WIND_FLUT: "uTrW.z" });      // the sway and the cloud shadows of the old models; the kind's numbers are uniforms
  return m;
}
function depthMaterial(ctx, U) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.name = "trees-hd-depth"; m.map = ctx.blank.map;
  m.customProgramCacheKey = () => "lc-trees-depth-1";
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, U); patchVertex(sh, true);
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>" + GLSL_FADE).replace("#include <map_fragment>", "#include <map_fragment>" + GLSL_ALPHA);
  };
  ctx.lcPatch(m, { LC_WIND: "", LC_WIND_H: "uTrW.x", LC_WIND_A: "uTrW.y", LC_WIND_FLUT: "uTrW.z" });
  return m;
}

function blankGeo() {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(9), 3));
  g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array([0, 127, 0, 0, 127, 0, 0, 127, 0]), 3, true));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(6), 2));
  g.setAttribute("aTree", new THREE.BufferAttribute(new Uint8Array(12), 4, true));
  g.setIndex([0, 1, 2]);
  return g;
}
function px1(r, g, b, srgb) { const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1); if (srgb) t.colorSpace = THREE.SRGBColorSpace; t.needsUpdate = true; return t; }
let _blank = null;                                     // page-lifetime

/** three crossed cards of scanned blades (the old tuft is two of seven drawn spikes): the same program, a fuller but slightly LOWER clump, so it hides no more */
function tuftGeo() {
  const P = [], N = [], T = [], I = [], C = [], w = 0.37, h = 0.39;
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI / 3 + 0.2, c = Math.cos(a), s = Math.sin(a), u = k % 2 ? 0.5 : 0, b = k * 4;
    for (const [x, y] of [[-w, 0], [w, 0], [w, h], [-w, h]]) { P.push(x * c, y, -x * s); N.push(s, 0, c); T.push(u + (x > 0 ? 0.498 : 0.002), 1 - y / h); C.push(1.9, 1.9, 1.9); }
    I.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); g.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(T, 2)); g.setAttribute("color", new THREE.Float32BufferAttribute(C, 3)); g.setIndex(I);
  return g;
}

/**
 * ctx: { g, LCU, lcPatch, props: { kind: [{x, y, z, s, ry, dead, street}] }, extra: the sky islands' trees ({kind, x, y, z, s, ry}), tierQ, shared (maps.js's
 *        never-disposed texture cache), dirty(): re-cull now, clutter: { mesh, mat } | null }
 * late: made by a tier change in mid-match (no warm-up follows: link() does it)
 * -> { on, has(kind), setTier(tier), cull(PL, px, py, pz, D), tick(), solo(kind), stats }
 */
export function createTrees(W, ctx, tier, late) {
  const K = W.kernel, R = K.renderer, base = W.assetBase + "assets/props/trees_hd/", kinds = {};
  if (!_blank) _blank = { map: px1(60, 80, 30, true), bark: px1(128, 128, 255, false) };
  ctx.blank = _blank; ctx.shared._treesBlank = _blank.map; ctx.shared._treesBlankN = _blank.bark;
  const T = { on: false, late: !!late, state: "wait", tier, kinds, stats: { near: 0, mid: 0, far: 0, shadow: 0, tris: 0, loadMs: 0 }, fade: 0 };
  const uIn = new THREE.Vector4(0, 1, 0, 0), group = new THREE.Group(); group.name = "trees-hd"; ctx.g.add(group);
  let want = true, dead = false, fx = 1e9, fz = 1e9;
  const _q = new THREE.Quaternion(), _up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3(), _s = new THREE.Vector3(), _m = new THREE.Matrix4();

  for (const kind of TREE_KINDS) {
    const list = (ctx.props[kind] || []).concat(ctx.extra.filter((t) => t.kind === kind)), n = list.length;
    if (!n) continue;
    const wind = new THREE.Vector3(...WIND[kind]), bark = { value: _blank.bark }, mats = new Float32Array(n * 16), k = { kind, list, mats, lods: [], bark, r: WIND[kind][0] * 0.75, half: WIND[kind][0] * 0.5, nProps: (ctx.props[kind] || []).length };
    for (let i = 0; i < n; i++) { const it = list[i]; _m.compose(_p.set(it.x, it.y, it.z), _q.setFromAxisAngle(_up, it.ry || 0), _s.set(it.s, it.s, it.s)); _m.toArray(mats, i * 16); }
    for (let l = 0; l < 4; l++) {                     // 0..2 the levels, 3 the shadow caster
      const U = { uTrB: { value: new THREE.Vector4(0, 1, 1e6, 1) }, uTrK: { value: uIn }, uTrW: { value: wind }, uTrSun: ctx.LCU.uLcSun, uTrBark: bark };
      const im = new THREE.InstancedMesh(blankGeo(), l < 3 ? leafMaterial(ctx, U) : k.lods[1].im.material, n);
      im.count = 0; im.frustumCulled = false; im.receiveShadow = l < 3; im.castShadow = l === 3; im.name = "trees-hd:" + kind + ":" + (l < 3 ? l : "shadow");
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      const L = { im, U, n: 0, arr: im.instanceMatrix.array };
      if (l === 3) {
        im.customDepthMaterial = depthMaterial(ctx, U);
        // drawn by the shadow pass alone (three has no shadow-only mesh): the count is there between the two hooks
        let c0 = 0; im.onBeforeShadow = () => { c0 = im.count; if (L.n && T.on) im.count = L.n; }; im.onAfterShadow = () => { im.count = c0; };
      }
      group.add(im); k.lods.push(L);
    }
    kinds[kind] = k;
  }

  function bands() {
    const q = LOD[T.tier] || LOD.high;
    for (const kd in kinds) {
      const f = kd === "bush" ? q.bush : 1, a = q.near * f, b = q.mid * f, L = kinds[kd].lods; kinds[kd].a = a; kinds[kd].b = b;
      L[0].U.uTrB.value.set(-10, 1, a, 1 / BAND[0]); L[1].U.uTrB.value.set(a, 1 / BAND[0], b, 1 / BAND[1]); L[2].U.uTrB.value.set(b, 1 / BAND[1], 1e6, 1);
    }
  }
  bands();

  /** the real geometry and textures of every kind this map has (from the page cache when it is there): one GPU upload per frame */
  const nextFrame = () => new Promise((r) => (typeof requestAnimationFrame === "function" ? requestAnimationFrame(r) : setTimeout(r, 16)));
  async function tex(name, srgb, wrap) {
    if (CACHE.tex[name]) return CACHE.tex[name];
    const url = base + name + ".webp"; let t;
    if (typeof createImageBitmap === "function") {
      const bl = await fetch(url).then((r) => { if (!r.ok) throw new Error(url + " " + r.status); return r.blob(); });
      t = new THREE.Texture(await createImageBitmap(bl, { premultiplyAlpha: "none", colorSpaceConversion: "none" }));
    } else t = await new THREE.TextureLoader().loadAsync(url);
    t.flipY = false; if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = wrap === 2 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping; t.wrapT = wrap ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
    t.anisotropy = W._texAniso || 4; t.needsUpdate = true; ctx.shared["trees_" + name] = t; CACHE.tex[name] = t;
    return t;
  }
  async function geo(kind) {
    if (CACHE.geo[kind]) return CACHE.geo[kind];
    const root = await K.loadGLTF(base + kind + "_hd.glb"), out = [];
    root.traverse((o) => { if (o.isMesh) { const g = o.geometry, a = g.attributes._tree || g.attributes._TREE; g.setAttribute("aTree", a); g.deleteAttribute("_tree"); g.deleteAttribute("_TREE"); out[+/lod(\d)/.exec(o.name)[1]] = g; } });
    if (out.length !== 3) throw new Error(kind + "_hd.glb: " + out.length + " levels");
    return (CACHE.geo[kind] = out);
  }
  const apply = (kind) => {
    const k = kinds[kind], g = CACHE.geo[kind], t = CACHE.tex[kind], b = CACHE.tex[kind + "_n"];
    k.lods.forEach((L, l) => { L.im.geometry = g[l < 3 ? l : 1]; if (l < 3) L.im.material.map = t; else L.im.customDepthMaterial.map = t; });
    k.bark.value = b; k.tris = [0, 1, 2, 1].map((l) => g[l].index.count / 3);
  };
  const cached = () => Object.keys(kinds).every((k) => CACHE.geo[k] && CACHE.tex[k] && CACHE.tex[k + "_n"]) && CACHE.tex.grass;
  function show(fade) { T.state = "on"; T.on = want; T.fade = fade; uIn.x = fade; tufts(); fx = 1e9; ctx.dirty(); }
  /** a tier raised in mid-match has no warm-up behind it: link the two programs (with the composer's target bound, as the frame draws) before anything shows */
  async function link() {
    const sc = W.scene, rt0 = R.getRenderTarget(), fog = sc.fog, dm = new THREE.InstancedMesh(new THREE.BufferGeometry(), null, 1), k = kinds[Object.keys(kinds)[0]];
    dm.geometry = k.lods[1].im.geometry; dm.material = k.lods[3].im.customDepthMaterial; dm.material.side = THREE.DoubleSide;
    const live = [k.lods[1].im.material, dm.material];
    try { R.setRenderTarget(K.composer ? K.composer.readBuffer : null); R.compile(k.lods[1].im, W.camera, sc); sc.fog = null; R.compile(dm, W.camera, sc); } finally { sc.fog = fog; R.setRenderTarget(rt0); }
    for (let i = 0; i < 300 && !dead; i++) { await nextFrame(); if (live.every((m) => { const p = R.properties.get(m).currentProgram; return !p || p.isReady(); })) break; }
    dm.dispose();
  }
  async function load() {
    if (T.state !== "wait") return;
    T.state = "loading"; const t0 = performance.now();
    try {
      const jobs = [["grass", 1, 0]]; for (const k in kinds) jobs.push([k, 1, 1], [k + "_n", 0, 2]);
      await Promise.all([...Object.keys(kinds).map(geo), ...jobs.map((j) => tex(...j))]);
      for (const [n] of jobs) { await nextFrame(); if (dead) return; R.initTexture(CACHE.tex[n]); }
      for (const k in kinds) { await nextFrame(); if (dead) return; apply(k); }
      if (late) { await link(); if (dead) return; }
      T.stats.loadMs = Math.round(performance.now() - t0); show(0);
    } catch (e) { T.state = "failed"; T.error = String(e && e.message || e); console.warn("[trees] the high-tier trees did not load (the plain models stay):", T.error); }
  }

  // ── the grass tufts: the same instances, material and program; the picture and the cards are swapped ──
  const cl = ctx.clutter ? { im: ctx.clutter.mesh, mat: ctx.clutter.mat, geo: ctx.clutter.mesh.geometry, map: ctx.clutter.mat.map, hd: null } : null;
  function tufts() {
    if (!cl) return;
    if (T.on && !cl.hd) cl.hd = tuftGeo();
    const was = cl.mat.map, map = T.on ? CACHE.tex.grass : cl.map;
    if (map !== was && map && was && map.anisotropy !== was.anisotropy) { map.anisotropy = was.anisotropy; map.needsUpdate = true; }     // (a tier switch sets it on the pictures in the scene: the one put away missed that)
    cl.im.geometry = T.on ? cl.hd : cl.geo; cl.mat.map = map;
    ctx.clutter.redo();
  }

  /** the drawn lists: PL = the 6 frustum planes [nx, ny, nz, c] x 6, D = the props' draw distance (its last 12 % shrinks to nothing, as the old models') */
  T.cull = (PL, px, py, pz, D) => {
    const S = T.stats; S.near = S.mid = S.far = S.tris = 0;
    if (!T.on) return;
    for (const kd in kinds) {
      const k = kinds[kd], L = k.lods, F0 = D * 0.88, a1 = k.a + BAND[0] + MARGIN, a0 = k.a - MARGIN, b1 = k.b + BAND[1] + MARGIN, b0 = k.b - MARGIN;
      let n0 = 0, n1 = 0, n2 = 0;
      for (let i = 0; i < k.list.length; i++) {
        const it = k.list[i]; if (it.dead) continue;
        const dx = it.x - px, dy = it.y - py, dz = it.z - pz, d2 = dx * dx + dy * dy + dz * dz; if (d2 > D * D) continue;
        const d = Math.sqrt(d2), cy = it.y + k.half * it.s, pad = -(k.r * it.s + 4 + d * 0.07);
        let out = false; for (let p = 0; p < 24; p += 4) if (PL[p] * it.x + PL[p + 1] * cy + PL[p + 2] * it.z + PL[p + 3] < pad) { out = true; break; }
        if (out) continue;
        const f = d > F0 ? Math.max(0, (D - d) / (D - F0)) : 1;
        if (d < a1) put(L[0].arr, n0++, k.mats, i, 1);
        if (d > a0 && d < b1) put(L[1].arr, n1++, k.mats, i, 1);
        if (d > b0) put(L[2].arr, n2++, k.mats, i, f);
      }
      flush(L[0], n0); flush(L[1], n1); flush(L[2], n2);
      S.near += n0; S.mid += n1; S.far += n2; S.tris += n0 * k.tris[0] + n1 * k.tris[1] + n2 * k.tris[2];
    }
    shadows();
  };
  function put(a, o, m, i, f) { o *= 16; i *= 16; for (let j = 0; j < 16; j++) a[o + j] = j < 12 ? m[i + j] * f : m[i + j]; }
  function flush(L, n) { L.im.count = L.n = n; const b = L.im.instanceMatrix; b.clearUpdateRanges(); if (n) { b.addUpdateRange(0, n * 16); b.needsUpdate = true; } }
  /** the casters: the tier's nearest trees round the camera focus (the old proxies' radius and number), re-picked every 12 m or when a tree falls */
  function shadows() {
    const f = W._camFocus || W.player; if (!f) return;
    fx = f.pos.x; fz = f.pos.z; let tot = 0;
    for (const kd in kinds) {
      const k = kinds[kd], L = k.lods[3]; if (kd === "bush") continue;
      const near = [];
      for (let i = 0; i < k.nProps; i++) { const it = k.list[i]; if (it.dead) continue; const ax = it.x - fx, az = it.z - fz, d = ax * ax + az * az; if (d < ctx.tierQ.nearR * ctx.tierQ.nearR) near.push([d, i]); }
      if (near.length > ctx.tierQ.nearN) { near.sort((a, b) => a[0] - b[0]); near.length = ctx.tierQ.nearN; }
      for (let j = 0; j < near.length; j++) put(L.arr, j, k.mats, near[j][1], 1);
      L.n = near.length; const b = L.im.instanceMatrix; b.clearUpdateRanges(); if (L.n) { b.addUpdateRange(0, L.n * 16); b.needsUpdate = true; } tot += L.n;
    }
    T.stats.shadow = tot;
  }
  function hide() { for (const kd in kinds) for (const L of kinds[kd].lods) { L.im.count = 0; L.n = 0; } }

  T.has = (kind) => !!kinds[kind];
  /** the old models stop drawing once the new ones are fully in */
  T.solo = (kind) => T.on && T.fade >= 1 && !!kinds[kind];
  T.tick = (dt) => {
    if (T.state === "wait" && want && !W._starting && (W.phase === "lobby" || W.phase === "drop" || W.phase === "match")) load();
    if (T.state === "ready") show(1);
    if (!T.on) return;
    if (T.fade < 1) { T.fade = Math.min(1, T.fade + dt / 0.8); uIn.x = T.fade; if (T.fade >= 1) { W._foliageDirty = true; ctx.dirty(); } }
    const f = W._camFocus || W.player; if (f) { const dx = f.pos.x - fx, dz = f.pos.z - fz; if (dx * dx + dz * dz > 144) shadows(); }
  };
  T.setTier = (t) => {
    want = t === "high" || t === "ultra"; if (want) { T.tier = t; bands(); }
    if (T.state !== "on") return;
    T.on = want; if (want) { T.fade = 1; uIn.x = 1; } else hide();
    tufts(); W._foliageDirty = true; fx = 1e9; ctx.dirty();
  };
  T.dispose = () => { dead = true; T.on = false; if (cl) { cl.mat.map = cl.map; if (cl.hd) cl.hd.dispose(); cl.geo.dispose(); } };
  if (cached() && !late) { for (const k in kinds) apply(k); T.state = "ready"; }
  return T;
}
