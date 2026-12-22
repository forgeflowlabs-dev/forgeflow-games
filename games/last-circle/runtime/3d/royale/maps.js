/**
 * royale/maps.js — terrain, POIs, props, colliders, loot points, minimap for
 * the three Last Circle maps. Everything is SEEDED off W.seed so a match seed
 * reproduces the identical world (multiplayer clients build the same map).
 *
 * Exposes on the returned map object:
 *   half, waterY, heightAt(x,z), groundAt(x,z) [terrain only],
 *   colliders (static AABBs + ramps), queryColliders(x,z,r),
 *   lootPoints [{x,y,z,kind,poi}], pois [{id,name,x,z,r}],
 *   randomGroundPos(rng), losBlocked(ax,ay,az,bx,by,bz),
 *   minimap (canvas), themeColor
 */
import * as THREE from "three";
import * as BufferGeometryUtils from "three/addons/utils/BufferGeometryUtils.js";

// The ?v= query this module was loaded with (ffg_royale3d.js imports every royale module with the SAME query as the boot module, so a deploy can never
// serve stale JS next to fresh JS). A relative `import` drops the query - the new import edges below (towngen.js, citykit.js) are DYNAMIC and carry it.
const _V = (() => { try { return new URL(import.meta.url).search || ""; } catch (e) { return ""; } })();

// Practice uses a random battle map (no dedicated range — owner direction).
// `sun` / `hemi` / `zenith` are per map because all three maps used to share ONE
// hard-coded key light (2.05 warm sun from (90,130,60), grey-green ground bounce)
// — the tropical island, the savanna-desert and the snow-capped forest were lit
// identically, so map identity was carried by a sky hex and a 24% fog spread and
// nothing else. Two constraints on these numbers:
//   • the sun vector must stay ~170 m long — ffg_royale3d.js:263 clones it as the
//     shadow offset and the shadow camera's far plane is 250 (ffg_kernel_3d.js:78),
//     so a longer vector silently drops every shadow in the match.
//   • `zenith` used to be DERIVED as lerp(sky, 0x2f74c8, 0.55) * 0.9. Feeding
//     Savanna's sand horizon (#e7cf98) through that lands on #9d9dac — a grey-
//     lavender ceiling instead of sky. Authored per map now.
// fog is FogExp2: blend = 1 - exp(-(d·density)^2). At the old 0.00045 a POI 800 m
// out was 12% blended — no aerial perspective at all, so the horizon rendered as
// saturated as your feet and distant terrain cut a hard line against the sky.
// At 0.0018: 4.6% at 120 m (engagement range), 12% at 200 m (sniper full-damage
// range), 25% at 300 m, 87% at 800 m. The per-map ORDERING is preserved.
// Nothing gameplay-critical hides behind it — the storm wall, the sky dome and the
// bird sprites all set `fog: false`, and both maps are 2D canvases.
// SKY lane (Wave 4, plan P4.2 step A): the sky / zenith / water hues below were
// desaturated toward steel-blue and muted teal to remove the cyan cast (the
// prototype recipe: pull each channel toward the colour's luma by 35% in LINEAR
// space, 42% for Isla Viva's water, 30% for Deepwood's — it reproduces the plan's
// #9ed0e3 / #5c8dc1 / #80c2ca exactly). Grass, roofs, characters, loot, hemisphere/sun
// colours, exposure and the Neutral tone mapper are deliberately untouched. Savanna
// keeps its golden sand horizon (only a 10% pull; its zenith gets the full 35%)
// because its identity is the dust haze, not a cyan sky. `cloud` is the baked-cloud
// coverage 0..1 (P1.7), per map for identity.
export const MAPS = {
  isla_viva: { name: "Isla Viva", theme: "tropical", sky: "#9ed0e3", zenith: "#5c8dc1", cloud: 0.66, fog: 0.0018, themeColor: "#22d3a0", water: true,
    sun: { pos: [90, 130, 60], color: 0xfff4e0, intensity: 2.05 }, hemi: { sky: 0xdcefff, ground: 0x86a06a, intensity: 1.25 },
    grade: { exposure: 0.72, ground: 0.6, water: 0.6 }, w10Indoor: 1.32 },
  ashgrid:   { name: "Savanna", theme: "savanna", sky: "#e5cf9f", zenith: "#6585ab", cloud: 0.54, fog: 0.0019, themeColor: "#e0854a", water: false,
    sun: { pos: [-120, 105, 45], color: 0xffe6b4, intensity: 2.25 }, hemi: { sky: 0xf0e3c4, ground: 0xb59a63, intensity: 1.15 },
    grade: { exposure: 0.80, ground: 0.6, water: 0.6 }, w10Light: { hemi: 0.6, sun: 1.26, contrast: 1.0, hi: 0.5 }, w10Indoor: 1.8, w10Grass: 1.7 },   // (W10 R2A: the flattest map - its open ground got the least of the hemisphere cut and the full contrast curve)
  deepwood:  { name: "Deepwood", theme: "forest", sky: "#acc5dc", zenith: "#506e9b", cloud: 0.72, fog: 0.0020, themeColor: "#7fb069", water: true,
    sun: { pos: [-60, 150, -80], color: 0xfff6e6, intensity: 1.95 }, hemi: { sky: 0xd2e7ff, ground: 0x63705a, intensity: 1.35 },
    grade: { exposure: 1.14, ground: 0.6, water: 0.6 }, w10Grass: 1.15 },   // (fix5: with the curve's toe kept, Deepwood's dark forest blades read less against its ground - a little taller)
};
// W10 R2A (visuals 5): the desktop medium+ light balance - hemisphere fill x0.72, sun x1.12 (a map may override with its own `w10Light`) - and the
// gentle contrast S-curve the output pass lays over it (lcGrade.x; 0 = off = bit-identical). Low and touch keep the W10 R1 numbers exactly.
const W10_LIGHT = { hemi: 0.72, sun: 1.12 };
const W10_CONTRAST = 0.4;
const W10_CLOUD_SHADOW = 0.62;          // (was 0.5: a cloud's shadow takes this share of the sun - with more sun it reads as a patch of shade again)
const W10_INDOOR = 1.22;                // the furnished rooms' albedo lift (HG_INDOOR x this) against the lower fill
                                        // (per map K.w10Indoor: Isla Viva 1.32, Savanna 1.8 - its fill is cut most (x0.6) and its contrast curve is the full one, so its rooms
                                        //  lost the most: 0.68x the W10 R1 rooms at 1.22; gate w10_waterlook interiors, every map >= 0.9x)
// LC-04 / owner decision OD-2 (2026-10-20, grade "G2 Balanced" from the P1-G A/B sheets): the drop view was 2-2.5x the reference's luminance (0.67-0.81 vs
// 0.32). G2 darkens the GROUND and the WATER (terrain, city ground and tufts x `ground`, water x `water`) and cuts the exposure a little, leaving the sun, the
// sky fill and the environment as they were, so a room keeps its light (the other grades took Isla Viva's interiors to 0.07-0.08). Target: the drop view's
// mean luminance 0.45-0.50 per map (Deepwood measured on its forest half: its snow half stays near-white on purpose), interiors >= 0.15. `exposure` replaces
// the old global 1.15 (NeutralToneMapping is unchanged). The minimap keeps the undarkened palette (it is a 2D map read at a glance, not a lit surface).

const SIZE = 1600;               // meters, square
const HALF = SIZE / 2;

// ── seeded value noise ───────────────────────────────────────────────────────
function hash2(ix, iz, seed) {
  let h = (ix * 374761393 + iz * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177);
  return ((h ^ (h >> 16)) >>> 0) / 4294967296;
}
function smooth(t) { return t * t * (3 - 2 * t); }
function vnoise(x, z, seed) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
function fbm(x, z, seed, octaves, lac, gain) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += vnoise(x * freq, z * freq, seed + i * 101) * amp;
    norm += amp; amp *= gain; freq *= lac;
  }
  return sum / norm;
}

// ── procedural surface textures (canvas → CanvasTexture) ──────────────────────
// Built once, cached, reused across matches. Gives the flat vertex-colored world
// real texel detail + normal-mapped relief ("high textures") with NO external
// assets and NO credit spend. Albedo is near-WHITE grain so it MULTIPLIES the
// existing per-vertex biome colour / structure colour instead of replacing it.
const _texCache = {};
function _thash(x, y, s) { let h = (x * 374761393 + y * 668265263 + s * 1442695041) | 0; h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177); return ((h ^ (h >> 16)) >>> 0) / 4294967296; }
function _tfbm(x, y, s, oct) {
  let a = 1, f = 1, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    const ix = Math.floor(x * f), iy = Math.floor(y * f), fx = x * f - ix, fy = y * f - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const s00 = _thash(ix, iy, s + i), s10 = _thash(ix + 1, iy, s + i), s01 = _thash(ix, iy + 1, s + i), s11 = _thash(ix + 1, iy + 1, s + i);
    sum += ((s00 + (s10 - s00) * sx) * (1 - sy) + (s01 + (s11 - s01) * sx) * sy) * a;
    n += a; a *= 0.5; f *= 2;
  }
  return sum / n;
}
// Build a tiling height field [0..1], then derive a grayscale albedo + a normal
// map (Sobel, wrap-around so tiles seam). Returns { map, normal } CanvasTextures.
function _fieldTex(key, size, heightFn, albedoFn, aniso, normalStrength) {
  if (_texCache[key]) return _texCache[key];
  const H = new Float32Array(size * size);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) H[y * size + x] = heightFn(x / size, y / size);
  const mk = () => { const c = document.createElement("canvas"); c.width = c.height = size; return c; };
  // albedo
  const ca = mk(), ga = ca.getContext("2d"), ida = ga.createImageData(size, size);
  for (let i = 0; i < size * size; i++) { const g = Math.max(0, Math.min(255, Math.round(albedoFn(H[i]) * 255))); ida.data[i * 4] = g; ida.data[i * 4 + 1] = g; ida.data[i * 4 + 2] = g; ida.data[i * 4 + 3] = 255; }
  ga.putImageData(ida, 0, 0);
  const map = new THREE.CanvasTexture(ca); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = aniso || 4;
  // Three r152+ defaults a CanvasTexture to NoColorSpace, i.e. it is sampled as
  // LINEAR. These canvases are painted in sRGB, so every albedo in the game was
  // being fed to the shader un-decoded: the ground and every structure rendered
  // washed out and flat, which is why the "procedural PBR terrain" read as a
  // single pale green plane on screen. Normal maps must STAY linear (below).
  map.colorSpace = THREE.SRGBColorSpace;
  // normal from height (wrap-around Sobel)
  const cn = mk(), gn = cn.getContext("2d"), idn = gn.createImageData(size, size);
  const at = (x, y) => H[((y % size) + size) % size * size + (((x % size) + size) % size)];
  const st = normalStrength != null ? normalStrength : 2.0;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const dx = (at(x - 1, y) - at(x + 1, y)) * st, dy = (at(x, y - 1) - at(x, y + 1)) * st;
    let nx = dx, ny = dy, nz = 1; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l;
    const i = (y * size + x) * 4; idn.data[i] = (nx * 0.5 + 0.5) * 255; idn.data[i + 1] = (ny * 0.5 + 0.5) * 255; idn.data[i + 2] = (nz * 0.5 + 0.5) * 255; idn.data[i + 3] = 255;
  }
  gn.putImageData(idn, 0, 0);
  const normal = new THREE.CanvasTexture(cn); normal.wrapS = normal.wrapT = THREE.RepeatWrapping; normal.anisotropy = aniso || 4;
  const out = { map, normal }; _texCache[key] = out; return out;
}
function groundTex(aniso) {
  return _fieldTex("ground", 256,
    (u, v) => _tfbm(u * 9, v * 9, 11, 4) * 0.7 + _tfbm(u * 44, v * 44, 17, 2) * 0.3,
    (h) => 0.84 + h * 0.16, aniso, 3.2);                 // grain 0.84..1.0
}
function structTex(aniso) {
  return _fieldTex("struct", 256,
    (u, v) => {                                          // brick/panel relief
      const R = 6, row = Math.floor(v * R), off = (row % 2) * 0.5, bu = u * 3 + off;
      const mortar = (Math.abs(((v * R) % 1) - 0.5) > 0.42 || Math.abs(((bu % 1) + 1) % 1 - 0.5) > 0.45) ? 1 : 0;
      const grain = _tfbm(u * 16, v * 16, 23, 3);
      return (1 - mortar) * (0.58 + grain * 0.42);
    },
    (h) => 0.88 + h * 0.12, aniso, 4.2);                 // grain 0.88..1.0, brick faces bright
}
// ── kind textures (variety pass) ─────────────────────────────────────────────
// One "struct" brick grain used to dress EVERY box in the world — roofs, piers,
// stalls, towers — which is exactly the "shared procedural canvas textures"
// finding the visuals refuter held the band on. Same _fieldTex machinery, four
// genuinely different relief patterns; albedo stays near-white so batch colors
// keep doing the tinting.
function shingleTex(aniso) {
  return _fieldTex("shingle", 256,
    (u, v) => {                                          // overlapping rows, per-row column stagger
      const R = 7, row = Math.floor(v * R), off = (row % 2) * 0.5;
      const rv = 1 - (((v * R) % 1));                    // each row: high at its top edge, tapering
      const col = ((u * 5 + off) % 1);
      const gap = col > 0.94 ? 0.55 : 1;                 // vertical slits between shingles
      return rv * 0.75 * gap + _tfbm(u * 22, v * 22, 31, 2) * 0.25;
    },
    (h) => 0.86 + h * 0.14, aniso, 3.6);
}
function plankTex(aniso) {
  return _fieldTex("plank", 256,
    (u, v) => {                                          // vertical boards, grain runs along v
      const B = 6, board = Math.floor(u * B);
      const edge = Math.abs(((u * B) % 1) - 0.5) > 0.44 ? 0.35 : 1;   // grooves between boards
      const grain = _tfbm(u * 40 + board * 7, v * 6, 41 + board, 3);  // stretched grain, per-board phase
      return edge * (0.55 + grain * 0.45);
    },
    (h) => 0.85 + h * 0.15, aniso, 3.8);
}
function metalTex(aniso) {
  return _fieldTex("metal", 256,
    (u, v) => {                                          // corrugation ridges + panel seams
      const ridge = 0.5 + 0.5 * Math.sin(u * Math.PI * 2 * 9);
      const seam = (Math.abs(((v * 2) % 1) - 0.5) > 0.47) ? 0.4 : 1;
      return ridge * seam * 0.85 + _tfbm(u * 12, v * 12, 53, 2) * 0.15;
    },
    (h) => 0.9 + h * 0.1, aniso, 3.0);
}
function blockTex(aniso) {
  return _fieldTex("block", 256,
    (u, v) => {                                          // large cut stone, tighter mortar than struct
      const R = 3.5, row = Math.floor(v * R), off = (row % 2) * 0.33, bu = u * 2 + off;
      const mortar = (Math.abs(((v * R) % 1) - 0.5) > 0.45 || Math.abs(((bu % 1) + 1) % 1 - 0.5) > 0.47) ? 1 : 0;
      const face = _tfbm(u * 10 + row * 3, v * 10, 61 + row, 3);
      return (1 - mortar) * (0.5 + face * 0.5);
    },
    (h) => 0.87 + h * 0.13, aniso, 4.4);
}
function stuccoTex(aniso) {
  // Wave 7b (Isla Viva's resort walls): smooth trowelled plaster - a fine grain and soft trowel swirls, no joints (the brick relief read as a council estate under pastel paint)
  return _fieldTex("stucco", 256,
    (u, v) => _tfbm(u * 30, v * 30, 71, 3) * 0.55 + _tfbm(u * 7, v * 7, 73, 2) * 0.45,
    (h) => 0.93 + h * 0.07, aniso, 1.4);
}
const KIND_TEX = { shingle: shingleTex, plank: plankTex, metal: metalTex, block: blockTex, stucco: stuccoTex };

// LC-39: a PERIODIC fbm - the lattice indices wrap at the tile's own period (per x 2^octave cells), so the field at u = 1 is the field at u = 0. The water's
// ripple field was _tfbm (lattice hashes at unwrapped integers) plus sin(u * 22 + v * 15) (22 and 15 are not multiples of 2 pi): neither wrapped, so the
// tile edge was a seam every ~28 m, a square grid across the whole sea in the drop view's sun sheen. The sine is now 2 pi x (3, 2) cycles a tile,
// and a minor term (0.18) under a 4-octave fbm, so the sheen reads as ripples, not ridges.
function _tpfbm(u, v, s, oct, per) {
  let a = 1, f = per, sum = 0, n = 0;
  for (let i = 0; i < oct; i++) {
    const x = u * f, y = v * f, ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), w = (k) => ((k % f) + f) % f;
    const s00 = _thash(w(ix), w(iy), s + i), s10 = _thash(w(ix + 1), w(iy), s + i), s01 = _thash(w(ix), w(iy + 1), s + i), s11 = _thash(w(ix + 1), w(iy + 1), s + i);
    sum += ((s00 + (s10 - s00) * sx) * (1 - sy) + (s01 + (s11 - s01) * sx) * sy) * a;
    n += a; a *= 0.5; f *= 2;
  }
  return sum / n;
}
function waterNormalTex(aniso) {
  if (_texCache.waterN) return _texCache.waterN;
  const t = _fieldTex("water_p", 256,
    (u, v) => _tpfbm(u, v, 31, 4, 6) * 0.82 + (Math.sin((u * 3 + v * 2) * Math.PI * 2) * 0.5 + 0.5) * 0.18,   // (the swell sine 0.4 -> 0.18: at 0.4 the sun sheen read as parallel zebra ridges from the drop)
    (h) => h, aniso, 1.4).normal;
  _texCache.waterN = t; return t;
}
// Grass-tuft alpha card for the ground-clutter layer. Cached in _texCache like the
// other procedural textures, so disposeMapResources treats it as SHARED and does
// not free it between matches (freeing it would leave the next match sampling a
// dead GPU handle — the same reason groundTex/structTex are cached).
function clutterTex() {
  if (_texCache.clutter) return _texCache.clutter;
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g2 = c.getContext("2d");
  g2.clearRect(0, 0, 64, 64);
  g2.fillStyle = "#ffffff";
  for (let i = 0; i < 7; i++) {                     // tapered blades fanning from the base
    const bx = 8 + i * 7.5, lean = (i - 3) * 3.2;
    g2.beginPath(); g2.moveTo(bx - 2.2, 64); g2.quadraticCurveTo(bx + lean * 0.4, 34, bx + lean, 6 + (i % 3) * 7);
    g2.quadraticCurveTo(bx + lean * 0.4 + 2.4, 34, bx + 2.2, 64); g2.closePath(); g2.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  _texCache.clutter = t; return t;
}

// ── P2.5 textured ground (Wave 6, lane 6A) ────────────────────────────────────────────────────────────────────────
// Poly Haven CC0 photographs, 1024 px, in assets/tex/ (CREDITS.md): ground_grass_rock, ground_beach, ground_sand under the terrain, road_asphalt
// under the road ribbons. They are DETAIL, not colour: the biome tint every consumer already agrees on (the vertex colour, the minimap, the
// grass tufts, the footstep surface) stays the hue of the ground, and the photograph only modulates it - the sampled texel is divided by the
// texture's own average colour, so a ground that was tinted C still averages C and the minimap / clutter / tufts still match what is drawn.
// ZERO extra draw calls (one terrain material, as before), no extra programs on the drop frame (the patched program is the terrain program from
// the first frame; customProgramCacheKey makes every match reuse it), and the three terrain photographs are cached for the page session in
// _texCache (disposeMapResources leaves those). Three fetches per fragment at most, each only where its weight is non-zero; a 'low' tier,
// a missing renderer (the Node gates) or a failed download falls back to the procedural grain alone.
const PHOTO_FILES = {
  photoGrass: { url: "assets/tex/ground_grass_rock.jpg", avg: [0.1712, 0.1233, 0.0273] },   // avg = the LINEAR mean of the file (tools: numpy over the decoded pixels)
  photoBeach: { url: "assets/tex/ground_beach.jpg", avg: [0.2826, 0.2384, 0.1956] },
  photoSand: { url: "assets/tex/ground_sand.jpg", avg: [0.3523, 0.263, 0.2243] },
  photoAsphalt: { url: "assets/tex/road_asphalt.jpg", avg: [0.1397, 0.1261, 0.1422] },
};
let _photoLoad = null;
async function loadPhotoTextures(W) {
  const r = W.kernel && W.kernel.renderer;
  if (!r || typeof THREE.TextureLoader !== "function" || (W.settings && W.settings.graphics === "low")) return null;
  const have = (k) => !!_texCache[k];
  if (!Object.keys(PHOTO_FILES).every(have)) {
    if (!_photoLoad) {
      _photoLoad = (async () => {
        const loader = new THREE.TextureLoader();
        const maxA = r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4;
        await Promise.all(Object.keys(PHOTO_FILES).map(async (k) => {
          if (_texCache[k]) return;
          const ac = typeof AbortController === "function" ? new AbortController() : null;
          let to = 0;
          const url = (W.assetBase || "") + PHOTO_FILES[k].url;
          try {
            const t = await Promise.race([loader.loadAsync(url), new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), 25000); })]);
            t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
            t.anisotropy = Math.min(maxA, Math.max(2, W._texAniso || 4));
            _texCache[k] = t;
          } catch (err) { console.warn("[maps] ground photo " + k + " unavailable, procedural ground only:", err && err.message || err); }
          finally { if (to) clearTimeout(to); }
        }));
      })();
    }
    await _photoLoad; _photoLoad = null;
  }
  if (!_texCache.photoGrass || !_texCache.photoBeach || !_texCache.photoSand) return null;
  return { grass: _texCache.photoGrass, beach: _texCache.photoBeach, sand: _texCache.photoSand, asphalt: _texCache.photoAsphalt || null };
}
const PH_LUM = "vec3(0.2126, 0.7152, 0.0722)";
const glslV3 = (a) => "vec3(" + a.map((v) => v.toFixed(5)).join(", ") + ")";
/** Patch a MeshStandardMaterial so `map_fragment` also multiplies the albedo by the photo detail (see the block above). */
function patchTerrainPhoto(mat, ph) {
  mat.userData.photo = true;
  mat.customProgramCacheKey = () => "lc-terrain-photo-v1";
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.tGrass = { value: ph.grass }; sh.uniforms.tBeach = { value: ph.beach }; sh.uniforms.tSand = { value: ph.sand };
    sh.vertexShader = sh.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec3 splat;\nvarying vec3 vSplat;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvSplat = splat;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
varying vec3 vSplat;
uniform sampler2D tGrass; uniform sampler2D tBeach; uniform sampler2D tSand;
vec3 lcDetail(sampler2D t, vec2 p, vec3 avg, float chroma, float gain) {
  vec3 r = clamp(texture2D(t, p).rgb / avg, 0.25, 3.0);
  r = 1.0 + (r - 1.0) * gain;                            // contrast of the photograph (the beach is nearly flat: gain > 1)
  return mix(vec3(dot(r, ${PH_LUM})), r, chroma);        // mostly its light/dark, a share of its hue drift (the biome tint stays the hue)
}`)
      .replace("#include <map_fragment>", `#include <map_fragment>
{
  vec2 wxz = vMapUv * 8.0;                                // world metres (the terrain's grain uv is world / 8)
  float ws = vSplat.x + vSplat.y + vSplat.z;
  if (ws > 0.003) {
    vec3 d = vec3(0.0);
    if (vSplat.x > 0.003) {                               // grass / rock: two samples at unrelated scales + a turn, so the tile never reads
      vec3 a = lcDetail(tGrass, wxz / 15.0, ${glslV3(PHOTO_FILES.photoGrass.avg)}, 0.15, 1.1);
      vec3 b = lcDetail(tGrass, mat2(0.8, 0.6, -0.6, 0.8) * wxz / 23.0 + 0.37, ${glslV3(PHOTO_FILES.photoGrass.avg)}, 0.15, 1.1);
      d += vSplat.x * (0.5 * (a + b));
    }
    if (vSplat.y > 0.003) d += vSplat.y * lcDetail(tBeach, wxz / 18.0, ${glslV3(PHOTO_FILES.photoBeach.avg)}, 0.3, 2.4);
    if (vSplat.z > 0.003) d += vSplat.z * lcDetail(tSand, wxz / 21.0, ${glslV3(PHOTO_FILES.photoSand.avg)}, 0.25, 0.8);
    diffuseColor.rgb *= mix(vec3(1.0), d / ws, min(1.0, ws));
  }
}`);
  };
}
// ── P2/P3 WORLD SHADER LAYER (parity lane maps: LC-17 wear + grime, LC-41 contact AO, LC-74 cloud shadows, LC-38 wind, LC-39 water depth) ────────────
// One set of LIVE uniform objects at module scope, shared by every material this file patches (the terrain, the roads, the city ground, the structure
// materials, the foliage and grass clones, the water): buildMap sets their values once per match and the sky updater advances uLcT. Every feature is a
// #define on the material, chosen at map BUILD time from the graphics tier (so a mid-match ladder step never recompiles anything) and compiled in the warm
// frame with the rest of the map. Per tier: LOW = none of them (the materials are not patched at all); MEDIUM / HIGH / ULTRA = all of them. ZERO extra draw
// calls: every one is a few lines in programs the map already draws with.
const LCU = {
  uLcT: { value: 0 },                                                   // seconds (the map's own clock)
  uLcCloud: { value: null },                                            // the sky's baked cloud noise (R shape, G detail)
  uLcCloudK: { value: new THREE.Vector4(0, 0, 0.62, 0) },              // xy = sun.xz / sun.y (the deck projects along the sun), z = noise threshold, w = strength (fraction of the SUN removed)
  uLcCloudOff: { value: new THREE.Vector2() },                          // drift (uv)
  uLcHgt: { value: null },                                              // the baked ground lattice as a half-float texture (wear band, water depth)
  uLcHgtK: { value: new THREE.Vector4(0, 0, 0, 0) },                   // uv = xz * x + y
  uLcAO: { value: null },                                               // blurred footprint occupancy of everything standing on the ground (contact AO)
  uLcAOK: { value: new THREE.Vector4(0, 0, 0, 0) },                    // uv = xz * x + y; z = indirect strength, w = direct strength
  uLcWind: { value: new THREE.Vector4(0.8, 0.6, 1, 0) },               // xy = wind direction, z = strength (0 = still)
  uLcGrime: { value: null },                                            // the CC0 wall photograph (detail, divided by its own mean)
  uLcGrimeK: { value: new THREE.Vector4(0, 1 / 6, 0, 0) },             // x = gain (0 = off), y = 1 / the photo's tile (m, world-planar)
  uLcWear: { value: new THREE.Vector3(0.30, 0.85, 1.15) },              // x = how much darker ON SCREEN the base of a wall is at the ground, y = the band's height (m), z = the tone-map exposure
  uLcWater: { value: new THREE.Vector4(0, 0, 7, 0) },                  // x = water y, z = the depth that reads fully deep (m)
  uLcShallow: { value: new THREE.Color() }, uLcDeep: { value: new THREE.Color() },
  // W10 R2A water / shore (desktop medium and up only: LC_WATER2, LC_WATER_HI, LC_WET). The two textures are SHARED (_texCache), never per match.
  uLcWN: { value: null },                                               // the water normal map (three.js examples waternormals.jpg, MIT; 512 px)
  uLcFoam: { value: null },                                             // the foam pattern (in house, CC0: _harness/p23/make_water_foam.py; 512 px, grey)
  uLcWaterK: { value: new THREE.Vector4(0.55, 1, 6, 1.5) },              // x = wave normal strength, y = foam gain, z = sun glint gain, w = sky fresnel gain
  uLcSun: { value: new THREE.Vector3(0, 1, 0) },                       // the sun's direction (the glint)
  uLcSkyH: { value: new THREE.Color() }, uLcSkyZ: { value: new THREE.Color() },   // the dome's horizon / zenith colours (what the water reflects)
  uLcSkyCl: { value: new THREE.Vector4(0, 0, 0.5, 0) },                // high / ultra: the reflected cloud deck (xy = the dome's cloud offset, z = threshold, w = strength)
  uLcWetK: { value: new THREE.Vector4(0.48, 1.1, 0, 0) },              // x = wet-sand darkening within ~1 m above the waterline, y = seabed caustic strength
  uLcBounce: { value: new THREE.Color(0, 0, 0) },                       // r5/world: the sunlit ground's bounce irradiance on a building's vertical outside faces (LC_BOUNCE)
  uLcGnd: { value: null },                                              // W10 GFX: the ground detail array (high / ultra desktops), and
  uLcGndK: { value: new THREE.Vector4(1, 1, 1, 1) },                  // x = grain (0 = no texture read: the ladder's step "ground"), y = relief, z = far sample, w = joints
  uLcBld: { value: null },                                              // r5/world: the building detail array (desktop medium+; one shared uniform for every building program)
};
const GRIME_FILE = { url: "assets/tex/wall_grime.jpg", avg: [0.6339, 0.4989, 0.3582] };   // Poly Haven "Concrete Wall 003" (CC0), 1k diffuse JPG (265 KB); avg = its LINEAR mean (numpy over the decoded sRGB pixels)
let _grimeLoad = null;
async function loadGrimeTexture(W) {
  if (_texCache.grime) return _texCache.grime;
  const r = W.kernel && W.kernel.renderer;
  if (!r || typeof THREE.TextureLoader !== "function") return null;
  if (!_grimeLoad) _grimeLoad = (async () => {
    let to = 0;
    try {
      const t = await Promise.race([new THREE.TextureLoader().loadAsync((W.assetBase || "") + GRIME_FILE.url), new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), 25000); })]);
      t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = Math.min(r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4, Math.max(2, W._texAniso || 4));
      _texCache.grime = t;
    } catch (err) { console.warn("[maps] wall grime photo unavailable, procedural walls only:", err && err.message || err); }
    finally { if (to) clearTimeout(to); _grimeLoad = null; }
    return _texCache.grime || null;
  })();
  return _grimeLoad;
}
// ── r5/world BUILDINGS LOOK (desktop medium and up only: W10V) ─────────────────────────────────────────────────────────────────────────────────────
// The audit (owner playtest, grade C): ONE stained-concrete photo was laid over every wall, floor, ceiling and piece of furniture at strength 0.7 - pastel
// walls went muddy, rooms read as dirty marble, shaded blank walls were dark slabs. Now every SURFACE KIND has its own CC0 photo detail (ambientCG 1k sets,
// packed by _tools/building_tex.py into 512 px layers: brick, plaster, painted plaster, board siding, roof tiles, concrete, wood floor, tiles, fabric, wood,
// sheet metal; stage 3: leather, brushed metal) and its relief, in ONE RGBA 2D-array texture (r = the photo's high-passed luminance ratio, g = its joint mask - mortar / grout / board gaps -,
// b / a = its OpenGL normal x / y): one texture read per building pixel for both. Mapped world-planar on the face's own plane (the furnished houses' batches
// have per-material UVs). The stain photo stays as a LIGHT, patchy, streaked weathering on OUTSIDE faces only (LC_GRIME2: never on a BatchedMesh - the
// houses' insides, furniture and door leaves). Low and phones never load the strips and draw exactly what they drew (LC_GRIME, the canvas textures).
const BLD_FILES = { detail: "assets/tex/bld_detail.jpg", normal: "assets/tex/bld_normal.jpg", size: 512, layers: 13 };
// a surface CODE per vertex (the struct-mix material's `tki` on desktop medium+; 0..3 keep their old meaning): 0 brick / stone, 1 board siding, 2 outside
// plaster / stucco, 3 a picture (the art atlas), 4 roof tiles, 5 concrete, 6 tiles, 7 sheet metal, 8 inside plaster wall / ceiling, 9 wood floor,
// 10 fabric, 11 wood (furniture, doors), 12 ceramic, 13 wood shingle roof, 14 inside plank wall, 15 smooth painted / appliance / plastic,
// (round 2, 2026-12-08) 16 a suspended acoustic-tile ceiling (shops / offices / lobbies / meeting rooms: the 0.6 m grid, grey T-bars), 17 painted brick inside
// (the city's shops / stores / warehouses / offices: the brick under a coat of the room's paint). + 32 = a face of the outside mesh that looks into the house.
// per code: [layer, tile u (m), tile v (m), detail gain, relief gain, joint gain, joint tone, roughness]
// (round 2: layer 2's painted plaster carries its displacement's grain now - x2.9 the old amplitude: the ceramic / smooth-painted codes that borrow it keep
//  their old look at 1 / 2.9 of their old gain)
// (r5 wf_build stage 2, 2026-12-09, live-play look: code 8's relief 0.4 -> 0.2. At the player's camera the inside painted walls - Deepwood's light-blue
//  kitchens, Isla Viva's pale-green ones - read as rough outside stucco / popcorn at a doorway's grazing angle; half the relief keeps the plaster grain
//  visible (the albedo detail is untouched) without the lumps)
const BLD_CODES = [
  [0, 1.4, 1.4, 1.0, 0.9, 0.85, 1.05, 0.86], [3, 2.6, 1.3, 1.0, 1.0, 0.6, 0.55, 0.9], [1, 2.6, 2.6, 2.4, 1.0, 0, 1, 0.93], [0, 1, 1, 0, 0, 0, 1, 0.93],
  [4, 2.2, 2.2, 1.0, 1.0, 0.5, 0.6, 0.8], [5, 3.2, 3.2, 0.8, 0.5, 0, 1, 0.9], [7, 2.4, 2.4, 1.0, 0.5, 0.7, 0.75, 0.55], [10, 2.4, 1.2, 0.8, 1.0, 0, 1, 0.5],
  [2, 2.4, 1.2, 1.0, 0.2, 0, 1, 0.92], [6, 2.2, 2.2, 1.0, 0.6, 0.6, 0.7, 0.6], [8, 0.7, 0.7, 0.7, 0.6, 0, 1, 0.95], [9, 1.4, 1.4, 0.9, 0.4, 0, 1, 0.7],
  [2, 1.2, 0.6, 0.17, 0.15, 0, 1, 0.25], [4, 2.2, 2.2, 1.0, 1.0, 0.5, 0.55, 0.85], [3, 2.6, 1.3, 0.9, 0.8, 0.5, 0.6, 0.85], [2, 1.2, 0.6, 0.21, 0.2, 0, 1, 0.55],
  [7, 4.8, 4.8, 0.7, 0.6, 0.8, 0.62, 0.95], [0, 1.4, 1.4, 0.3, 0.9, 0.6, 0.9, 0.9],
  // (r5/furniture, 2026-12-08: the owner's "pastel furniture, C-") 18 leather (sofas / armchairs: the grain fine, a soft sheen), 19 brushed metal (appliances,
  // racks, metal furniture frames: a fine streak, low roughness; metalness BLD_METAL).
  // (r5 wf_build stage 3, 2026-12-09: the lead's look "sofas, armchairs and beds are flat near-black blobs, no visible material") 18 / 19 read their own CC0
  // layers now (ambientCG Leather037 = layer 11, Metal009 = layer 12, packed by _tools/building_tex.py) in place of the interim fabric / squeezed-wood
  // stand-ins; 20 = UPHOLSTERY (the Kenney sofas', armchairs' and bed covers' cloth): the fabric photo at a coarser tile and a higher gain than code 10
  // (curtains / rugs / lamp shades keep 10) so the weave reads at the player's 2-5 m, with a stronger relief
  [11, 0.55, 0.55, 0.8, 0.9, 0, 1, 0.55], [12, 1.4, 1.4, 1.6, 0.25, 0, 1, 0.38], [8, 1.0, 1.0, 1.05, 1.0, 0, 1, 0.95],
];
// per code: metalness, or -1 = the material's own (r5/furniture: only the brushed metal overrides it; desktop MEDIUM has scene.environment - buildEnvironment
// runs on every tier - so a metal lobe reflects the map's sky: 0.65)
// (stage 3: 0.65 -> 0.45 - a kitchen worktop / a fridge in a dim room reflected the dark room as near-black; more of the colour stays diffuse)
const BLD_METAL = BLD_CODES.map((c, i) => (i === 19 ? 0.45 : -1));
/** (r5/furniture, desktop medium+ only: BLDV) THE FURNITURE PALETTE. The Kenney Furniture Kit's flat factors (peach wood #f3cca8, salmon carpet, baby-blue
 *  carpet, mint plants, pale-cyan metal) and housegen's authored Bootstrap-like swatches, x HG_INDOOR (up to 1.44), read as pastel plastic toys (audit r5/furniture:
 *  pastel 29-45 %, clipped 11-49 %). Every colour is replaced by a muted natural one (sRGB targets BEFORE the indoor lift; baked = min(linear x HG_INDOOR, FURN_CAP):
 *  the lift never clips). Kenney: a GLB material name -> { code, v: variants "#rrggbb" or "#rrggbb:code", bath: the variant of the bathroom types }; a house picks
 *  ONE variant per (house, piece type) - a matched set - by a hash of the house id. Authored: a housegen hex -> its target; any colour in neither table (a tint, a
 *  rug, a stock box) is muted by rule (furnMute). Per house the authored targets vary by +-8 % in value (hash of the house id and the colour). */
const FURN_CAP = 0.8;
const FURN_KIT = {
  // (stage 3: the two darkest variants lifted - walnut #5e4232 -> #6e4e3a, espresso #3f332c -> #5e4c40 - their grain read as black at the player's camera)
  wood: { code: 11, v: ["#8a6446", "#6e4e3a", "#9c7b5a", "#5e4c40", "#6f5038"] },
  woodDark: { code: 11, v: ["#634632", "#523a2c", "#705840", "#463a32", "#503a28"] },
  // (stage 3: mid-tone natural upholstery - warm grey, oatmeal, slate blue, olive, rust, tan leather - linear luminance 0.15-0.23 before the indoor lift
  //  (baked x HG_INDOOR: ~0.16-0.33), was 0.05-0.11: the lead's "near-black blobs"; carpetDarker = the same cloth a shade down, index for index)
  carpet: { code: 20, v: ["#847d74", "#8e826f", "#7a8592", "#7d765c", "#986959", "#8e7052:18"] },
  carpetDarker: { code: 20, v: ["#77726a", "#7c7362", "#6c7580", "#726c54", "#8b6052", "#82674c:18"] },     // (stage 3b: every cover >= ~0.17 albedo after Isla's 1.056 lift, the darker part >= ~0.15: no near-black slabs)
  carpetBlue: { code: 20, v: ["#7a8592", "#76868a"] },      // (the blues a step lighter than the rest: Ashgrid's warm light leaves little blue to reflect)
  carpetWhite: { code: 10, v: ["#c9c4b9"], bath: { code: 12, v: ["#d6d6d1"] } },
  _defaultMat: { code: 15, v: ["#cdcac2"], bath: { code: 12, v: ["#d6d6d1"] } },
  metal: { code: 19, v: ["#8b8f93"] },
  metalLight: { code: 15, v: ["#d2d3cf"] },
  metalMedium: { code: 19, v: ["#6d7277"] },
  metalDark: { code: 15, v: ["#2f3337"] },
  glass: { code: 15, v: ["#1f2629"] },
  plant: { code: 10, v: ["#3e5a2c", "#4b6b35", "#35502f"] },
  lamp: { code: 10, v: ["#bfb39a"] },
};
const FURN_BATH = new Set(["furniture/toilet", "furniture/bathroomSink", "furniture/bathroomSinkSquare", "furniture/bathtub", "furniture/showerRound"]);
const FURN_AUTH = {
  0xd9534f: "#7a3a33", 0xf0ad4e: "#a07a3e", 0x5bc0de: "#3f6a78", 0x5cb85c: "#4f6a3e", 0x428bca: "#34506e", 0xe8e1c8: "#b9b09a", 0xf2f0ea: "#cfcabe",
  0xf4f6f6: "#d8d9d6", 0xdfeef0: "#cdd3d3", 0x9fd4e3: "#6f8f96", 0xa9c7d6: "#7d8f96", 0xe8dcc0: "#a89a80", 0xd8c8a0: "#9a8a6c", 0xb2875a: "#9a7650",
  0xc49a62: "#a8865c", 0xa87a4a: "#8a6a44", 0xc0a070: "#a08560", 0xa88a5a: "#8a7250", 0xd8cfb4: "#b0a68e", 0xcfc4a6: "#a89c80", 0xd2b45a: "#b09a5a",
  0xc8a850: "#a89048", 0xd8bc62: "#b49c58", 0xc06a2a: "#7a5538", 0xd8d8d8: "#b8b6b0", 0xc9a45a: "#9c7c44", 0xe4e6e8: "#c9cbcb", 0xeceeee: "#cfd0cf",
  0xd8dadc: "#b9bcbd", 0xc8cacc: "#b0b3b5", 0xf6f8f8: "#d9dbda", 0xf4f2ea: "#d6d3ca", 0xb8bcc0: "#9ea2a6", 0xc9ccce: "#aeb1b3", 0xb8bcbf: "#a0a4a7",
  0xb0b6ba: "#9aa0a4", 0x86a2b2: "#6f8796", 0x2f5a8a: "#33506c",
  0x5e4430: "#5f4b3b",             // (stage 3: the darkest room wood tint - muted by rule it read black)
};
// (r5 wf_build stage 3, the lead's look: "Ashgrid shop / warehouse boxes still saturated orange") the STOCK: an authored piece's colour by its material -
// cartons, packs and rack loads (fabric) in a muted cardboard brown, the storeroom crate (wood) a natural mid wood; FURN_MAT: the pallet racks' orange-painted
// beams (metal 0xc06a2a) are drawn as wood shelving (grouped as wood: the furniture-wood code, a natural mid wood). Desktop medium+ only (BLDV)
const FURN_STOCK = {
  fabric: { 0xb2875a: "#8a7965", 0xc49a62: "#91826c", 0x8a6a48: "#796958", 0xa87a4a: "#837360", 0x8a6f62: "#827368", 0x6a7f8a: "#697880" },     // (+ a gondola's two packed stock faces)
  wood: { 0x8a6e50: "#846b4d" },
  metal: { 0xc06a2a: "#846b4d" },
};
const FURN_MAT = { metal: { 0xc06a2a: "wood" } };
// (stage 3) UPHOLSTERY form shading (the kit's cloth / leather: codes 18, 20): the seat / top faces a little lighter, the sides a little darker (x the contact
// darkening), blended on the vertex normal's y - the vertex colours carry it, no triangle added
const FURN_UPH = new Set([18, 20]), FURN_UP_TOP = 1.1, FURN_UP_SIDE = 0.9;
// (stage 3) a bed's cover is cloth: the leather variant of the shared upholstery table is drawn as the same colour in upholstery cloth on a bed
const FURN_BEDS = new Set(["furniture/bedDouble", "furniture/bedSingle", "furniture/bedBunk"]);
// contact darkening (desktop medium+): a piece's vertices at its base take FURN_CK of their colour, rising linearly to 1 at FURN_CH over the base (a kit
// piece: its own model height; an authored box: the vertices of a box that stands on its storey's floor) - the vertex colours carry it: no triangle added
const FURN_CK = 0.6, FURN_CH = 0.3;
const _fpC = new THREE.Color();
function furnHash(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } h ^= h >>> 15; return h >>> 0; }
/** a muted version of any colour (sRGB hex number -> "#rrggbb"): saturation x 0.62 (<= 0.42), value x 0.82 (<= 0.70), hue kept */
function furnMute(hex) {
  const r = ((hex >> 16) & 255) / 255, g = ((hex >> 8) & 255) / 255, b = (hex & 255) / 255, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  const V = mx, S = mx > 0 ? (mx - mn) / mx : 0;
  const S2 = Math.min(0.42, S * 0.62), V2 = Math.min(0.70, V * 0.82);
  const f = (c) => { const n = mx > mn ? (c - mn) / (mx - mn) : 0; return Math.round(V2 * (1 - S2 * (1 - n)) * 255); };       // the same hue: each channel's position between min and max kept
  return "#" + [f(r), f(g), f(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** "#rrggbb" -> linear [r, g, b] x k, capped so that x lift stays <= FURN_CAP */
function furnLin(hx, k, lift) {
  _fpC.set(hx); const cap = FURN_CAP / lift;
  return [Math.min(cap, _fpC.r * k), Math.min(cap, _fpC.g * k), Math.min(cap, _fpC.b * k)];
}
const BLD_IN = 32;                                    // (the inside flag on an outside-mesh face's code: see bldInside)
/** the surface code of a housegen palette material: `inside` = a face that faces into the house (or a furniture piece), `pe` = the palette entry (a pitched
 *  roof in a DARK warm brown is a timber shingle roof - the same rule as hgSurf) */
const _bldC = new THREE.Color();
function bldCode(mat, inside, pe) {
  switch (mat) {
    case "brick": case "stone": return 0;
    case "plank": return inside ? 14 : 1;
    case "plank_in": return 14;
    case "plaster": case "stucco": return inside ? 8 : 2;
    case "art": return 3;
    case "roof": { if (pe) { try { _bldC.set(pe.color); if (Math.max(_bldC.r, _bldC.g, _bldC.b) < 0.2 && _bldC.r >= _bldC.g && _bldC.g >= _bldC.b) return 13; } catch (e) { /* not a colour */ } } return 4; }
    case "roof_flat": case "floor_concrete": case "lamp": return 5;
    case "floor_tile": return 6;
    case "sheet": case "metal": return inside ? 15 : 7;
    case "floor_wood": return 9;
    case "fabric": return 10;
    case "wood": return 11;
    case "ceramic": return 12;
    case "glass": return 15;
    default: return inside ? 8 : 2;
  }
}
/** a baked kit GLB part's code from its material name (Kenney furniture kit: wood / woodDark, carpet*, metal*, glass, lamp, plant, _defaultMat) */
function bldKitCode(name) { const n = String(name || "").toLowerCase(); return /wood/.test(n) ? 11 : /carpet|fabric|cloth|cushion/.test(n) ? 10 : 15; }
/** (r5/world, desktop medium+, drawn only: no collider, no rng, not in house.tris) THE OUTSIDE DRESSING of a furnished house's blank walls. The audit: a
 *  windowless side wall in shade was one dark slab. Every OUTSIDE face of a full-height wall piece (housegen box p "wall", >= 2.2 m tall, >= 3 m wide: the
 *  pieces between windows are narrower) gets, by theme: a plinth (the base 0.55 m, 3 cm proud: concrete, or the resort's darker painted band), a string course at
 *  each storey line below the top (the trim colour), a downpipe from the eaves on the top storey's pieces, and by a hash of the house seed and the face: a
 *  utility meter with its conduit (ground storey), a vent (upper storeys), an air-conditioner box (resort), a faded painted panel (a city wall >= 7 m wide
 *  above the ground storey). Boxes in front of the wall (the face against it dropped): 10 triangles each. Returns flat arrays (position / normal / uv / colour
 *  / surface code) or null. `col` = hex -> linear [r, g, b] (maps.js hgCol). */
const BLD_DRESS = {
  city: { pipe: 0x4a4d50, plinth: [0x7d7a74, 5], meter: true, vent: true, ac: false, panel: true, pilaster: true },
  resort: { pipe: 0xe6e0d2, plinth: [null, 2], meter: true, vent: true, ac: true, panel: false, pilaster: false },
  lodge: { pipe: 0x3b3f42, plinth: [0x6f6a62, 5], meter: false, vent: true, ac: false, panel: false, pilaster: false },
  farm: { pipe: 0x55585a, plinth: [0x77736c, 5], meter: true, vent: false, ac: false, panel: false, pilaster: true },
  mill: { pipe: 0x55585a, plinth: [0x77736c, 5], meter: false, vent: true, ac: false, panel: false, pilaster: true },
};
const BLD_PANELS = [0x8c3b2e, 0xb08a3e, 0x2f5e62, 0xd8cfb4, 0x45506b];
function bldDress(H, col) {
  const D = BLD_DRESS[H.theme];
  if (!D || !H.boxes || !H.boxes.length) return null;
  const T = 0.24, c = [1, 0, -1, 0][H.turn & 3], sn = [0, 1, 0, -1][H.turn & 3];
  const hw = H.W / 2 + T / 2 - 0.005, hd = H.D / 2 + T / 2 - 0.005;
  const cut = H.cut ? [-H.W / 2 + H.cut[0] * H.U - T / 2, -H.D / 2 + H.cut[1] * H.U - T / 2, -H.W / 2 + H.cut[2] * H.U + T / 2, -H.D / 2 + H.cut[3] * H.U + T / 2] : null;
  const inside = (x, z) => {
    const dx = x - H.cx, dz = z - H.cz, u = dx * c - dz * sn, v = dx * sn + dz * c;
    if (u < -hw || u > hw || v < -hd || v > hd) return false;
    return !(cut && u > cut[0] + 0.01 && u < cut[2] - 0.01 && v > cut[1] + 0.01 && v < cut[3] - 0.01);
  };
  const fl0 = H.floors[0].y, flT = H.floors[H.floors.length - 1].y;
  let ground = 1e9; for (const b of H.boxes) if (b.p === "wall" && b.min[1] < ground) ground = b.min[1];
  const O = { pos: [], nor: [], uv: [], col: [], tki: [], idx: [] };
  // a box on a wall: along t [a0, a1], height [y0, y1], from the wall plane w out to w + d along n (the face touching the wall is not drawn)
  // keep: which faces to draw besides the front - "s" the two ends along the wall, "t" the top, "b" the bottom (default all: a thin band's 3 cm ends or a
  // plinth's top seen from the street are a few pixels - drawn only where they read)
  const box = (ax, n, w, a0, a1, y0, y1, d, rgb, code, keep) => {
    const bx = ax === 0 ? 2 : 0;                                   // the along axis: a face on x (ax 0) runs along z
    const lo = [0, 0, 0], hi = [0, 0, 0];
    lo[ax] = n > 0 ? w : w - d; hi[ax] = n > 0 ? w + d : w; lo[bx] = a0; hi[bx] = a1; lo[1] = y0; hi[1] = y1;
    const FN = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
    const FC = [[[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]], [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]],
      [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]]];
    const back = ax === 0 ? (n > 0 ? 1 : 0) : (n > 0 ? 5 : 4);
    const mm = [lo, hi];
    const K = keep || "stb";
    for (let fi = 0; fi < 6; fi++) {
      if (fi === back) continue;
      if ((fi === 2 && K.indexOf("t") < 0) || (fi === 3 && K.indexOf("b") < 0) || (fi !== 2 && fi !== 3 && FN[fi][ax] === 0 && K.indexOf("s") < 0)) continue;
      const base = O.pos.length / 3, nn = FN[fi];
      for (const cr of FC[fi]) { const x = mm[cr[0]][0], y = mm[cr[1]][1], z = mm[cr[2]][2]; O.pos.push(x, y, z); O.nor.push(nn[0], nn[1], nn[2]); O.uv.push(0, 0); O.col.push(rgb[0], rgb[1], rgb[2]); O.tki.push(code); }
      O.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  };
  let h = (H.seed >>> 0) || 1;
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0; h = (h ^ (h + Math.imul(h ^ (h >>> 7), 0x297a2d39))) >>> 0; return ((h ^ (h >>> 14)) >>> 0) / 4294967296; };
  const pipe = col(D.pipe), trim = col(H.trim != null ? H.trim : 0xd8d2c4), grey = col(0x8f9399), dark = col(0x5d6165);
  const pipes = new Set();
  // the outside faces of the full-height wall pieces, then the touching pieces of one plane and storey band merged into one span (a wall line is cut per cell)
  const faces = [];
  for (const b of H.boxes) {
    if (b.p !== "wall" || b.max[1] - b.min[1] < 2.2) continue;
    for (const fi of [0, 1, 4, 5]) {
      if (b.h & (1 << fi)) continue;
      const ax = fi < 2 ? 0 : 2, n = fi & 1 ? -1 : 1, bx = ax === 0 ? 2 : 0;
      const w = n > 0 ? b.max[ax] : b.min[ax], a0 = b.min[bx], a1 = b.max[bx], am = (a0 + a1) / 2;
      if (inside(ax === 0 ? w + n * 0.12 : am, ax === 0 ? am : w + n * 0.12)) continue;   // (an inside face, or a party wall: nothing to dress)
      faces.push({ ax, n, w, a0, a1, y0: b.min[1], y1: b.max[1], pe: H.palette[b.f[fi]] });
    }
  }
  faces.sort((p, q) => p.ax - q.ax || p.n - q.n || p.w - q.w || p.y0 - q.y0 || p.y1 - q.y1 || p.a0 - q.a0);
  const spans = [];
  for (const f of faces) {
    const l = spans[spans.length - 1];
    if (l && l.ax === f.ax && l.n === f.n && Math.abs(l.w - f.w) < 0.01 && Math.abs(l.y0 - f.y0) < 0.01 && Math.abs(l.y1 - f.y1) < 0.01 && f.a0 <= l.a1 + 0.05) l.a1 = Math.max(l.a1, f.a1);
    else spans.push(Object.assign({}, f));
  }
  for (const sp of spans) {
    {
      const { ax, n, w, a0, a1, pe } = sp, L = a1 - a0;
      if (L < 3) continue;
      const am = (a0 + a1) / 2, ym = (sp.y0 + sp.y1) / 2;
      const wall = pe ? col(pe.color) : grey;
      const y0 = sp.y0, y1 = sp.y1, isGround = y0 <= fl0 + 0.2, isTop = y1 > flT + 1.0;
      // the plinth (the ground storey's base course) and the string course (each storey line below the top)
      if (isGround) box(ax, n, w, a0, a1, y0, Math.max(y0 + 0.3, fl0 + 0.55), 0.03, D.plinth[0] != null ? col(D.plinth[0]) : wall.map((x) => x * 0.68), D.plinth[1], "t");
      if (!isTop && H.theme !== "lodge") box(ax, n, w, a0 - 0.02, a1 + 0.02, y1 - 0.06, y1 + 0.12, 0.045, trim, 2, "tb");
      // pilasters (city / farm / mill): a long blank span is split into ~4.2 m bays by piers 0.36 m wide, 7 cm proud, dressed stone (concrete) toward the trim colour
      if (D.pilaster && L >= 8) {
        const k = Math.floor(L / 4.2), code = 5, pc = wall.map((x, i) => x * 0.55 + trim[i] * 0.45);     // (dressed-stone piers: the wall's colour toward its trim)
        for (let i = 1; i < k; i++) { const pa = a0 + L * i / k; box(ax, n, w, pa - 0.18, pa + 0.18, y0, y1, 0.07, pc, code, "s"); }
      }
      // a downpipe at one end of a top-storey piece, from the eaves to the ground (one per plane end); (W10 flicker) its front 18.5 cm out, 5 mm proud of the
      // 18 cm eave / string trim it runs past (was 18 cm: the pipe's front and the trim's in one plane - a z-fight stripe down the cornice)
      if (isTop && L >= 3.5) {
        const end = rnd() < 0.5 ? a0 + 0.28 : a1 - 0.39, key = ax + ":" + n + ":" + w.toFixed(2) + ":" + Math.round(end);
        if (!pipes.has(key)) { pipes.add(key); box(ax, n, w + n * 0.075, end, end + 0.11, ground + 0.12, y1 - 0.05, 0.11, pipe, 15, "s"); box(ax, n, w + n * 0.03, end - 0.02, end + 0.13, ground, ground + 0.12, 0.26, pipe, 15, "st"); }
      }
      const r1 = rnd(), r2 = rnd(), r3 = rnd();
      if (isGround && D.meter && L >= 4.5 && r1 < 0.6) {
        const m0 = a0 + L * (0.25 + 0.3 * r2);
        box(ax, n, w, m0, m0 + 0.5, y0 + 1.05, y0 + 1.7, 0.18, grey, 15);
        box(ax, n, w, m0 + 0.21, m0 + 0.27, y0 + 1.7, y1 - 0.1, 0.05, dark, 15, "s");
      }
      if (!isGround && D.vent && L >= 3.5 && r1 < 0.55) {
        const v0 = a0 + L * (0.2 + 0.6 * r2), vy = y0 + 1.7;
        box(ax, n, w, v0, v0 + 0.46, vy, vy + 0.34, 0.035, dark, 7);
        for (let k = 0; k < 3; k++) box(ax, n, w + n * 0.035, v0 + 0.03, v0 + 0.43, vy + 0.05 + k * 0.1, vy + 0.08 + k * 0.1, 0.025, grey, 15, "t");
      }
      if (!isGround && D.ac && L >= 3.5 && r3 < 0.45) {
        const c0 = a0 + L * (0.15 + 0.6 * r2), cy = y0 + 0.5;
        box(ax, n, w, c0, c0 + 0.82, cy, cy + 0.56, 0.3, col(0xdedfdc), 15);
        box(ax, n, w + n * 0.3, c0 + 0.12, c0 + 0.5, cy + 0.08, cy + 0.48, 0.012, dark, 15, "");
      }
      if (!isGround && D.panel && L >= 7 && y1 - y0 >= 2.8 && r3 < 0.4) {
        const pw = L * (0.45 + 0.2 * r2), p0 = am - pw / 2, ph = (y1 - y0) * 0.62, py = ym - ph / 2 + 0.1;
        const pc = col(BLD_PANELS[Math.floor(r1 * 1e4) % BLD_PANELS.length]).map((x, i) => x * 0.75 + wall[i] * 0.25);   // (faded into the wall a little)
        box(ax, n, w, p0, p0 + pw, py, py + ph, 0.018, pc, 2, "");      // (W10 flicker: 18 mm - at 12 mm its top lay in the plane of the wear eave strip, housegen WEAR_OFF)
      }
    }
  }
  return O.idx.length ? O : null;
}
/** (r5/world) is a point inside a furnished house: within its walls' outer faces (minus an L plan's cut), between its ground floor and its top ceiling */
function bldInside(H) {
  if (H._bldIn) return H._bldIn;
  const T = 0.24, c = [1, 0, -1, 0][H.turn & 3], sn = [0, 1, 0, -1][H.turn & 3];
  const hw = H.W / 2 + T / 2 - 0.005, hd = H.D / 2 + T / 2 - 0.005, y0 = H.floors[0].y - 0.3, y1 = H.floors[H.floors.length - 1].ceil + 0.05;
  const cut = H.cut ? [-H.W / 2 + H.cut[0] * H.U - T / 2, -H.D / 2 + H.cut[1] * H.U - T / 2, -H.W / 2 + H.cut[2] * H.U + T / 2, -H.D / 2 + H.cut[3] * H.U + T / 2] : null;
  const f = (x, y, z) => {
    if (y < y0 || y > y1) return false;
    const dx = x - H.cx, dz = z - H.cz, u = dx * c - dz * sn, v = dx * sn + dz * c;
    if (u < -hw || u > hw || v < -hd || v > hd) return false;
    return !(cut && u > cut[0] + 0.01 && u < cut[2] - 0.01 && v > cut[1] + 0.01 && v < cut[3] - 0.01);
  };
  Object.defineProperty(H, "_bldIn", { value: f, enumerable: false });
  return f;
}
/** (round 2, 2026-12-08; desktop medium+ only: BLDV) the inside PLASTER faces of a furnished house split by the room they face: a ceiling over a shop / office /
 *  lobby / meeting room is a suspended acoustic-tile ceiling (code 16), a wall of a city shop / store / warehouse / office is painted brick (code 17), the rest
 *  painted plaster (8). The audit graded the rooms C+: one smooth plaster on every wall and ceiling. Per triangle: the point 0.3 m in front of it, in the room
 *  whose storey holds it and whose cells' rects contain it (no room: plaster). `a` = a meshData group (pos / nor / uv / col / idx). Returns [[group, code]]. */
const BLD_GRID_ROOMS = new Set(["shop", "office", "lobby", "meeting"]);
const BLD_BRICK_ROOMS = new Set(["shop", "storage", "warehouse", "office"]);
function bldRoomSplit(H, a) {
  const R = H.rooms || [], city = H.theme === "city";
  const roomAt = (x, y, z) => {
    for (const r of R) {
      if (y < r.y - 0.3 || y > r.ceil + 0.3) continue;
      for (const q of r.rects || []) if (x >= q[0] - 0.05 && x <= q[2] + 0.05 && z >= q[1] - 0.05 && z <= q[3] + 0.05) return r;
    }
    return null;
  };
  const out = new Map(), P = a.pos, N = a.nor, I = a.idx;
  for (let t = 0; t + 2 < I.length; t += 3) {
    const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2], ny = N[i0 * 3 + 1];
    const cx = (P[i0 * 3] + P[i1 * 3] + P[i2 * 3]) / 3 + N[i0 * 3] * 0.3, cy = (P[i0 * 3 + 1] + P[i1 * 3 + 1] + P[i2 * 3 + 1]) / 3 + ny * 0.3, cz = (P[i0 * 3 + 2] + P[i1 * 3 + 2] + P[i2 * 3 + 2]) / 3 + N[i0 * 3 + 2] * 0.3;
    const r = roomAt(cx, cy, cz);
    const code = !r ? 8 : ny < -0.7 ? (BLD_GRID_ROOMS.has(r.kind) ? 16 : 8) : Math.abs(ny) < 0.3 && city && BLD_BRICK_ROOMS.has(r.kind) ? 17 : 8;
    let g = out.get(code);
    if (!g) { g = { pos: [], nor: [], uv: [], col: [], idx: [], m: new Map() }; out.set(code, g); }
    for (const i of [i0, i1, i2]) {
      let j = g.m.get(i);
      if (j == null) { j = g.pos.length / 3; g.m.set(i, j); g.pos.push(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]); g.nor.push(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]); g.uv.push(a.uv[i * 2], a.uv[i * 2 + 1]); g.col.push(a.col[i * 3], a.col[i * 3 + 1], a.col[i * 3 + 2]); }
      g.idx.push(j);
    }
  }
  const res = [];
  for (const [code, g] of out) { delete g.m; res.push([g, code]); }
  return res;
}
/** a map-wide struct kind's code (structMaterial on desktop medium+: towers, piers, landmarks, sheds) */
const BLD_KIND_CODE = { s: 0, plank: 1, shingle: 4, metal: 7, block: 5, stucco: 2 };
let _bldLoad = null;
/** the building detail array (desktop medium and up): the two strips joined into one RGBA DataArrayTexture, mipmapped, repeating; cached for the page
 *  (_texCache.bld: SHARED, never disposed with a map). A failed load returns the neutral 1-layer stand-in (ratio 1, no joints, flat): plain walls. */
async function loadBuildingTex(W) {
  if (_texCache.bld) return _texCache.bld;
  const r = W.kernel && W.kernel.renderer;
  if (!_bldLoad) _bldLoad = (async () => {
    let tex = null, to = 0;
    try {
      if (!r || typeof fetch !== "function" || typeof createImageBitmap !== "function" || typeof document === "undefined") throw null;   // (Node / no renderer: the stand-in, quietly)
      const get = async (url) => {
        const res = await fetch((W.assetBase || "") + url);
        if (!res.ok) throw new Error(url + " " + res.status);
        return createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      };
      const [bd, bn] = await Promise.race([Promise.all([get(BLD_FILES.detail), get(BLD_FILES.normal)]), new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), 25000); })]);
      const S = BLD_FILES.size, n = Math.min(BLD_FILES.layers, Math.floor(bd.height / S), Math.floor(bn.height / S));
      if (bd.width !== S || bn.width !== S || n < 1) throw new Error("strip size " + bd.width + "x" + bd.height);
      const px = (bm) => { const cv = document.createElement("canvas"); cv.width = S; cv.height = S * n; const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, S, S * n).data; };
      const a = px(bd), b = px(bn), data = new Uint8Array(S * S * n * 4);
      for (let i = 0; i < S * S * n; i++) { const k = i * 4; data[k] = a[k]; data[k + 1] = a[k + 1]; data[k + 2] = b[k]; data[k + 3] = b[k + 1]; }
      if (bd.close) bd.close(); if (bn.close) bn.close();
      tex = new THREE.DataArrayTexture(data, S, S, n);
      tex.generateMipmaps = true; tex.minFilter = THREE.LinearMipmapLinearFilter;
    } catch (err) {
      if (err) console.warn("[maps] building detail strips unavailable, plain walls:", err && err.message || err);
      tex = new THREE.DataArrayTexture(new Uint8Array([128, 0, 128, 128]), 1, 1, 1);
      tex.minFilter = THREE.LinearFilter; tex.generateMipmaps = false;
    } finally { if (to) clearTimeout(to); }
    tex.format = THREE.RGBAFormat; tex.type = THREE.UnsignedByteType; tex.colorSpace = THREE.NoColorSpace;
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = THREE.LinearFilter;
    tex.anisotropy = Math.min(r && r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4, Math.max(2, W._texAniso || 4));
    tex.needsUpdate = true;
    _texCache.bld = tex; _bldLoad = null;
    return tex;
  })();
  return _bldLoad;
}
// ── 2K SURFACES (owner 2026-12-21, desktop HIGH / ULTRA only): surf2k.js - 2K walls and roofs, crisp grass and sand. Imported only when such a tier is in
// force: medium, low and touch never fetch it. ?surf2k=0 = off, ?surf2k=walls | terrain = one half. W._terr = the terrain chunks' two materials.
const SURF2K = (() => { try { return new URLSearchParams(location.search).get("surf2k") || "1"; } catch (e) { return "0"; } })();
let _surfMod = null;
function surf2kSync(W) {
  const t = gfxTierOf(W), hi = (t === "high" || t === "ultra") && !(W._gfx && W._gfx.touch);
  if (SURF2K === "0" || (!hi && !_surfMod) || !W.kernel || !W.kernel.renderer) return;
  if (!_surfMod) _surfMod = import("./surf2k.js" + _V).catch((e) => { console.warn("[maps] surf2k.js unavailable:", e && e.message); return null; });
  return _surfMod.then((m) => { if (m) m.sync(W, { LCU, tex: _texCache, lcPatch, tier: gfxTierOf, want: SURF2K }); });
}
const _f1 = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
// GLSL: the code tables, the albedo / normal chunks. `code` = a GLSL int expression (the mix material's vTki, a map-wide kind's constant)
const BLD_GLSL_HEAD = `
uniform highp sampler2DArray uLcBld;
const float BL_LAYER[${BLD_CODES.length}] = float[${BLD_CODES.length}](${BLD_CODES.map((c) => _f1(c[0])).join(", ")});
const vec2 BL_TILE[${BLD_CODES.length}] = vec2[${BLD_CODES.length}](${BLD_CODES.map((c) => "vec2(" + _f1(c[1]) + ", " + _f1(c[2]) + ")").join(", ")});
const vec4 BL_K[${BLD_CODES.length}] = vec4[${BLD_CODES.length}](${BLD_CODES.map((c) => "vec4(" + [c[3], c[4], c[5], c[6]].map(_f1).join(", ") + ")").join(", ")});
const float BL_R[${BLD_CODES.length}] = float[${BLD_CODES.length}](${BLD_CODES.map((c) => _f1(c[7])).join(", ")});
const float BL_M[${BLD_CODES.length}] = float[${BLD_CODES.length}](${BLD_METAL.map((m) => _f1(m)).join(", ")});
#define LC_BLD 1
int lcBC = 0; float lcBIn = 0.0; vec4 lcBld = vec4( 0.5, 0.0, 0.5, 0.5 ); vec3 lcBT = vec3( 1.0, 0.0, 0.0 ); vec3 lcBB = vec3( 0.0, 1.0, 0.0 );`;
/** the albedo terms (replaces map_fragment): the face's own world plane (T = up x n, B = n x T: never mirrored), the code's layer at its tile; the detail ratio
 *  (1 + (ratio - 1) x gain); the joints follow in BLD_JOINT. `art` = the picture branch's GLSL. */
function bldAlbedo(code, art) {
  return `
{
  lcBC = ${code};
  if ( lcBC >= ${BLD_IN} ) { lcBIn = 1.0; lcBC -= ${BLD_IN}; }          // (+${BLD_IN}: an outside-mesh face that looks into the house)
  lcBC = clamp( lcBC, 0, ${BLD_CODES.length - 1} );
  vec3 lbn = normalize( vLcN );
  if ( lbn.y < -0.7 && lcBC != 3 && lcBC != 16 ) lcBC = 8;      // (every face looking DOWN - a ceiling, a soffit, a balcony's underside - is painted plaster, whatever slab / roof it is; a tile ceiling stays tiles)
  vec3 lba = abs( lbn.y ) > 0.7 ? vec3( 0.0, 0.0, -1.0 ) : vec3( 0.0, 1.0, 0.0 );
  lcBT = normalize( cross( lba, lbn ) ); lcBB = cross( lbn, lcBT );
  vec2 lbp = vec2( dot( vLcW, lcBT ), dot( vLcW, lcBB ) ) / BL_TILE[ lcBC ];
  lcBld = texture( uLcBld, vec3( lbp, BL_LAYER[ lcBC ] ) );
  ${art ? "if ( lcBC == 3 ) { diffuseColor *= " + art + "; } else" : ""} {
    diffuseColor.rgb *= clamp( 1.0 + ( lcBld.r * 1.9922 - 1.0 ) * BL_K[ lcBC ].x, 0.3, 1.9 );
  }
}`;
}
// the joints (after color_fragment: the vertex colour is in diffuseColor by then) - mortar / grout / board gaps toward a neutral grey of the colour's own
// luminance x the code's joint tone (red brick keeps grey mortar, white tiles grey grout)
const BLD_JOINT = `
#ifdef LC_BOUNCE
// a face looking DOWN drawn with the outside (a top storey's ceiling is the roof slab's underside, a soffit, a balcony's underside) wore the roof's colour:
// it is painted - toward a light warm neutral (the insides' own ceilings are lifted to white already: HG_CEIL)
if ( vLcBat < 0.5 && lcBC == 8 && vLcN.y < -0.7 ) diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.62, 0.6, 0.56 ), 0.65 );
#endif
if ( lcBC != 3 ) {
  vec4 lbk = BL_K[ lcBC ];
  vec3 ljc = vec3( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) * lbk.w );
  diffuseColor.rgb = mix( diffuseColor.rgb, ljc, clamp( lcBld.g * lbk.z, 0.0, 1.0 ) );
}`;
// the relief (replaces normal_fragment_maps): the layer's normal x / y along the face's own T / B, in world space, then to view space (three's `normal`)
const BLD_NORMAL = `
{
  vec2 lbx = ( lcBld.ba * 2.0 - 1.0 ) * BL_K[ lcBC ].y;
  normal = normalize( ( viewMatrix * vec4( normalize( normalize( vLcN ) + lcBT * lbx.x + lcBB * lbx.y ), 0.0 ) ).xyz );
}`;
// W10 R2A: the water normal map + the foam pattern (desktop medium and up). Linear data (NoColorSpace), repeating, mipmapped; cached for the page session
// in _texCache (SHARED: the per-match teardown never frees them). A failed load leaves the slot null: the water then has flat normals and no foam pattern.
const WATER_FILES = { normal: "assets/tex/water_normal.jpg", foam: "assets/tex/water_foam.png" };
let _waterLoad = null;
// (W10 R3A fix5, ruling R3A-6) the art atlas of the house pictures: one texture, cached for the page (_texCache: shared, never disposed with a map). Made at once
// (the program compiles against it in the warm frame; three uploads the image when it arrives - the same program); a load that fails leaves a 1 x 1 grey.
const ART_FILE = "assets/tex/interior_art.jpg";
function artAtlasTex(W) {
  if (_texCache.art) return _texCache.art;
  if (typeof THREE.TextureLoader !== "function" || typeof document === "undefined") return null;
  const r = W.kernel && W.kernel.renderer;
  const t = new THREE.TextureLoader().load((W.assetBase || "") + ART_FILE, undefined, undefined, (err) => {
    console.warn("[maps] art atlas " + ART_FILE + " unavailable:", err && err.message || err);
    const cv = document.createElement("canvas"); cv.width = cv.height = 1; const g = cv.getContext("2d"); if (g) { g.fillStyle = "#8a847a"; g.fillRect(0, 0, 1, 1); }
    t.image = cv; t.needsUpdate = true;
  });
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.anisotropy = Math.min(r && r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4, Math.max(2, W._texAniso || 4));
  _texCache.art = t;
  return t;
}
async function loadWaterTextures(W) {
  if (_texCache.waterN2 && _texCache.waterFoam) return { normal: _texCache.waterN2, foam: _texCache.waterFoam };
  const r = W.kernel && W.kernel.renderer;
  if (!r || typeof THREE.TextureLoader !== "function") return null;
  if (!_waterLoad) _waterLoad = (async () => {
    await Promise.all(Object.entries({ waterN2: WATER_FILES.normal, waterFoam: WATER_FILES.foam }).map(async ([k, url]) => {
      if (_texCache[k]) return;
      let to = 0;
      try {
        const t = await Promise.race([new THREE.TextureLoader().loadAsync((W.assetBase || "") + url), new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), 25000); })]);
        t.wrapS = t.wrapT = THREE.RepeatWrapping;
        t.anisotropy = Math.min(r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4, Math.max(2, W._texAniso || 4));
        _texCache[k] = t;
      } catch (err) { console.warn("[maps] water texture " + url + " unavailable:", err && err.message || err); }
      finally { if (to) clearTimeout(to); }
    }));
    _waterLoad = null;
    return _texCache.waterN2 && _texCache.waterFoam ? { normal: _texCache.waterN2, foam: _texCache.waterFoam } : null;
  })();
  return _waterLoad;
}
const LC_VERT_HEAD = `
varying vec3 vLcW;
varying vec3 vLcN;
#if defined( LC_GRIME2 ) || defined( LC_BOUNCE )
varying float vLcBat;                // r5/world: 1 on a BatchedMesh (the houses' insides, furniture, door leaves) - three defines USE_BATCHING for the vertex stage only
#endif
#ifdef LC_WIND
uniform float uLcT; uniform vec4 uLcWind;
#endif`;
// wind: a sway of the whole crown (the square of the height over the kind's height, so the base never moves) under a slow gust front that crosses the map,
// plus a fine leaf flutter; computed in WORLD metres, carried back into the instance's own frame (rotation x uniform scale: transpose / scale^2)
const LC_VERT_WIND = `
#ifdef LC_WIND
{
  vec4 lwp = vec4( transformed, 1.0 ); mat3 lim = mat3( 1.0 ); vec3 lorg = vec3( 0.0 );
  #ifdef USE_INSTANCING
    lwp = instanceMatrix * lwp; lim = mat3( instanceMatrix ); lorg = instanceMatrix[ 3 ].xyz;
  #endif
  float lhn = max( 0.0, lwp.y - lorg.y ) / LC_WIND_H;
  float lph = dot( lorg.xz, vec2( 0.071, 0.053 ) );
  float lsw = sin( uLcT * 1.27 + lph ) * 0.62 + sin( uLcT * 2.13 + lph * 1.7 ) * 0.38;
  float lgu = 0.62 + 0.38 * sin( uLcT * 0.33 - dot( lorg.xz, uLcWind.xy ) * 0.006 );
  float lfl = sin( uLcT * 6.3 + dot( lwp.xyz, vec3( 1.7, 2.3, 1.1 ) ) ) * LC_WIND_FLUT;
  vec3 lwd = vec3( uLcWind.x, 0.0, uLcWind.y ) * ( LC_WIND_A * lhn * lhn * ( lsw * lgu + 0.45 ) ) + vec3( lfl, lfl * 0.45, lfl * 0.7 ) * lhn;
  transformed += ( transpose( lim ) * ( lwd * uLcWind.z ) ) / max( 1e-8, dot( lim[ 0 ], lim[ 0 ] ) );
}
#endif`;
// the leaves catching the light: the same flutter tilts the crown's shading normals a little (x3 the flutter, by height), so a crown shimmers as a whole, not
// only along its silhouette (a low-poly crown's facets slide over themselves and barely change a pixel: Deepwood's pines moved 1.4-1.5 % of a forest-edge frame).
// Injected after beginnormal_vertex (the depth materials have no normal: no-op there); grass (flutter 0) is untouched.
const LC_NRM_WIND = `
#ifdef LC_WIND
{
  vec3 lnp = position; vec3 lno = vec3( 0.0 );
  #ifdef USE_INSTANCING
    lnp = ( instanceMatrix * vec4( position, 1.0 ) ).xyz; lno = instanceMatrix[ 3 ].xyz;
  #endif
  float lnh = clamp( ( lnp.y - lno.y ) / LC_WIND_H, 0.0, 1.0 );
  float lsh = LC_WIND_FLUT * 3.0 * lnh * uLcWind.z;
  objectNormal = normalize( objectNormal + lsh * vec3( sin( uLcT * 5.1 + dot( lnp, vec3( 2.1, 1.3, 1.7 ) ) ), 0.0, cos( uLcT * 4.3 + dot( lnp, vec3( 1.1, 2.7, 1.9 ) ) ) ) );
}
#endif`;
const LC_VERT_WORLD = `
{
  vec4 lw = vec4( transformed, 1.0 ); vec3 ln = objectNormal;
  #ifdef USE_BATCHING
    lw = batchingMatrix * lw; ln = mat3( batchingMatrix ) * ln;
  #endif
  #ifdef USE_INSTANCING
    lw = instanceMatrix * lw; ln = mat3( instanceMatrix ) * ln;
  #endif
  lw = modelMatrix * lw; vLcW = lw.xyz; vLcN = normalize( mat3( modelMatrix ) * ln );
#if defined( LC_GRIME2 ) || defined( LC_BOUNCE )
  vLcBat = 0.0;
#ifdef USE_BATCHING
  vLcBat = 1.0;
#endif
#endif
}`;
const LC_FRAG_HEAD = `
varying vec3 vLcW;
varying vec3 vLcN;
#if defined( LC_GRIME2 ) || defined( LC_BOUNCE )
varying float vLcBat;
#endif
#ifdef LC_CLOUD
uniform sampler2D uLcCloud; uniform vec4 uLcCloudK; uniform vec2 uLcCloudOff;
#endif
#ifdef LC_HGT
uniform sampler2D uLcHgt; uniform vec4 uLcHgtK;
float lcGround( vec2 xz ) { return texture2D( uLcHgt, xz * uLcHgtK.x + uLcHgtK.y ).r; }
#endif
#ifdef LC_AO
uniform sampler2D uLcAO; uniform vec4 uLcAOK;
#endif
#ifdef LC_BOUNCE
uniform vec3 uLcBounce;
#endif
#if defined( LC_GRIME ) || defined( LC_GRIME2 )
uniform sampler2D uLcGrime; uniform vec4 uLcGrimeK;
#endif
#ifdef LC_WEAR
uniform vec3 uLcWear;
float lcWB = 0.0;                    // the wear band's on-screen darkening at this fragment (set in the albedo terms, applied to the lit colour)
#endif
#ifdef LC_WATER
uniform vec4 uLcWater; uniform vec3 uLcShallow; uniform vec3 uLcDeep;
#endif
#if defined( LC_WET ) && !defined( LC_WATER )
uniform vec4 uLcWater;
#endif
#if defined( LC_WATER2 ) || defined( LC_WET )
uniform sampler2D uLcFoam;
#endif
#ifdef LC_WET
uniform vec4 uLcWetK;
#endif
#if defined( LC_WET_HI ) && !defined( LC_WATER2 )
uniform vec3 uLcSkyH; uniform vec3 uLcSkyZ;
#endif
#ifdef LC_WATER2
uniform sampler2D uLcWN; uniform vec4 uLcWaterK; uniform vec3 uLcSun; uniform vec3 uLcSkyH; uniform vec3 uLcSkyZ;
vec3 lcWN = vec3( 0.0, 1.0, 0.0 ); float lcFoamA = 0.0;
#endif
#ifdef LC_WATER_HI
#ifndef LC_CLOUD
uniform sampler2D uLcCloud;
#endif
uniform vec4 uLcSkyCl;
#endif`;
// albedo terms (after map_fragment): the wall-base wear band (a vertical face within uLcWear.y m of the ground under it, darker by up to uLcWear.x) and the
// grime photograph (its light / dark only, divided by its own mean so a wall still averages its colour)
const LC_FRAG_ALBEDO = `
#ifdef LC_WEAR
{
  float lvert = 1.0 - abs( vLcN.y );
  float lhb = vLcW.y - lcGround( vLcW.xz );
  float lband = ( 1.0 - smoothstep( 0.0, uLcWear.y, lhb ) ) * smoothstep( 0.25, 0.75, lvert ) * step( -0.6, lhb );
  lcWB = uLcWear.x * lband;
}
#endif
#ifdef LC_GRIME
{
  // world-space planar mapping (a wall's own plane, a floor's / roof's xz), so every structure mesh - the procedural batches, the district merges AND the
  // furnished houses' BatchedMeshes, whose UVs are per-material - wears the photograph at one scale: uLcGrimeK.y = 1 / its tile (m)
  vec3 lan = abs( vLcN );
  vec2 lgp = ( lan.y > 0.7 ? vLcW.xz : ( lan.x > lan.z ? vLcW.zy : vLcW.xy ) ) * uLcGrimeK.y;
  vec3 lg1 = texture2D( uLcGrime, lgp ).rgb, lg2 = texture2D( uLcGrime, mat2( 0.8, 0.6, -0.6, 0.8 ) * lgp * 0.53 + 0.29 ).rgb;
  float lgl = dot( ( lg1 + lg2 ) * 0.5 / ${glslV3(GRIME_FILE.avg)}, ${PH_LUM} );
  diffuseColor.rgb *= clamp( 1.0 + ( lgl - 1.0 ) * uLcGrimeK.x, 0.55, 1.35 );
}
#endif
#if defined( LC_GRIME2 )
#ifndef LC_BLD
float lcBIn = 0.0;
#endif
if ( vLcBat < 0.5 && lcBIn < 0.5 && vLcN.y > -0.7 ) {   // (never on a BatchedMesh or an inside-facing face; nor on a face looking down: a soffit, a balcony's underside, a top storey's ceiling drawn with the outside)
  // r5/world (desktop medium+): the weathering on OUTSIDE faces only - a BatchedMesh (the houses' insides, their furniture, the door leaves) never takes it.
  // LIGHT (gain uLcGrimeK.z), PATCHY (a turned sample at ~5x the tile decides where a face is weathered: 35-100 % of the gain) and STREAKED (the photo
  // stretched ~3.5x down a wall: rain runs, not one blotch stamped everywhere), a little more in the 1.6 m over the ground (splash)
  vec3 lan = abs( vLcN );
  bool lfl = lan.y > 0.7;
  vec2 lgp = ( lfl ? vLcW.xz : ( lan.x > lan.z ? vLcW.zy : vLcW.xy ) ) * uLcGrimeK.y;
  float lgm = dot( texture2D( uLcGrime, mat2( 0.8, 0.6, -0.6, 0.8 ) * lgp * 0.19 + 0.41 ).rgb / ${glslV3(GRIME_FILE.avg)}, ${PH_LUM} );
  float lgs = dot( texture2D( uLcGrime, ( lfl ? lgp : vec2( lgp.x, lgp.y * 0.28 ) ) + 0.13 ).rgb / ${glslV3(GRIME_FILE.avg)}, ${PH_LUM} );
  float lgf = 0.0;
#ifdef LC_HGT
  if ( !lfl ) lgf = 1.0 - smoothstep( 0.0, 1.6, vLcW.y - lcGround( vLcW.xz ) );
#endif
  float lgk = uLcGrimeK.z * ( 0.35 + 0.65 * smoothstep( 0.8, 1.2, lgm ) + 0.4 * lgf );
  diffuseColor.rgb *= clamp( 1.0 + ( lgs - 1.0 ) * lgk, 0.72, 1.12 );
}
#endif
#ifdef LC_WATER
{
  float ldep = uLcWater.x - lcGround( vLcW.xz );
  float lk = smoothstep( 0.0, uLcWater.z, ldep );                // (the depth that reads as deep: 7 m on the sea, 3.2 m in Deepwood's rivers and lakes)
  diffuseColor.rgb = mix( uLcShallow, uLcDeep, lk );
#ifdef LC_WATER2
  {
    // W10 R2A (desktop medium+): two counter-scrolling normal layers at unrelated scales and turns (~9.5 m and ~24 m tiles; the high / ultra tiers add a
    // third, finer one), calmer with distance so the far sea does not alias; the result is the shading normal (LC_FRAG_NORMAL) and the fresnel / glint
    // normal (LC_FRAG_OUT)
    float lt = uLcWater.y, ldc = length( vLcW.xz - cameraPosition.xz );
    vec2 lp = vLcW.xz;
    vec2 ln1 = texture2D( uLcWN, lp * 0.105 + lt * vec2( 0.018, 0.011 ) ).rg * 2.0 - 1.0;
    vec2 ln2 = texture2D( uLcWN, mat2( 0.8, -0.6, 0.6, 0.8 ) * lp * 0.041 - lt * vec2( 0.007, 0.013 ) ).rg * 2.0 - 1.0;
    vec2 lsl = ln1 * 0.55 + ln2 * 0.45;
#ifdef LC_WATER_HI
    lsl = lsl * 0.8 + ( texture2D( uLcWN, mat2( 0.6, 0.8, -0.8, 0.6 ) * lp * 0.29 + lt * vec2( -0.031, 0.024 ) ).rg * 2.0 - 1.0 ) * 0.45;
#endif
    lsl *= uLcWaterK.x * mix( 1.0, 0.45, smoothstep( 30.0, 500.0, ldc ) ) * ( cameraPosition.y < vLcW.y ? 0.35 : 1.0 );   // (from below: a calmer ceiling)
    lcWN = normalize( vec3( lsl.x, 1.0, -lsl.y ) );
    // SHORE (visuals 11): the foam band is measured in METRES from the waterline (the depth over the ground's slope, the slope from the screen
    // derivatives of the depth and of the world position: no extra texture read), washing in and out, broken by the foam pattern; the old rolling surf
    // lines stay further out, broken by the same pattern
    vec2 lgx = vec2( dFdx( vLcW.x ), dFdx( vLcW.z ) ), lgy = vec2( dFdy( vLcW.x ), dFdy( vLcW.z ) );
    float ldx = dFdx( ldep ), ldy = dFdy( ldep ), ldet = lgx.x * lgy.y - lgx.y * lgy.x;
    vec2 lgr = abs( ldet ) > 1e-7 ? vec2( lgy.y * ldx - lgx.y * ldy, -lgy.x * ldx + lgx.x * ldy ) / ldet : vec2( 0.0 );
    float lsd = ldep / clamp( length( lgr ), 0.04, 2.0 );
    float lsw = lsd + 0.4 * sin( lt * 0.85 + dot( lp, vec2( 0.11, 0.07 ) ) );
    float lpat = texture2D( uLcFoam, lp * 0.19 + lt * vec2( 0.011, -0.008 ) ).r;
    float lcore = ( 1.0 - smoothstep( 0.6, 1.6, lsw ) ) * step( 0.0, ldep );
    float lfo = max( ( 1.0 - smoothstep( 0.4, 0.85, lsw ) ) * step( 0.0, ldep ), lcore * smoothstep( 0.12, 0.5, lpat + lcore * 0.3 ) * ( 0.75 + 0.25 * lcore ) );   // a solid lip at the waterline, broken foam beyond
    float lph = ldep * 11.0 - lt * 1.6;
    float law = clamp( fwidth( lph ) - 0.6, 0.0, 1.0 );
#ifdef LC_WATER_HI
    float lline = ( 1.0 - smoothstep( 0.0, 1.4, ldep ) ) * mix( 0.5 + 0.5 * sin( lph ), 0.5, law ) * smoothstep( 0.25, 0.7, lpat ) * 0.7;   // (high / ultra: surf further out)
#else
    float lline = ( 1.0 - smoothstep( 0.0, 0.7, ldep ) ) * mix( 0.5 + 0.5 * sin( lph ), 0.5, law ) * smoothstep( 0.3, 0.75, lpat ) * 0.55;
#endif
    lcFoamA = clamp( max( lfo, lline ) * uLcWaterK.y, 0.0, 1.0 );
    diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.95, 0.94 ), lcFoamA );
    diffuseColor.a = max( mix( 0.62, diffuseColor.a, smoothstep( 0.0, 2.5, ldep ) ), lcFoamA );
    // FAR SEA: the sea plane is 3.5x the map, the ground (seabed) only 1x - past the map edge the translucent water had only the sky dome under it,
    // a hard straight colour step along the edge in every wide view. The water turns opaque over the last 240 m before the edge
    vec2 lmu = abs( vLcW.xz * uLcHgtK.x + uLcHgtK.y - 0.5 );
    float lout = ( max( lmu.x, lmu.y ) - 0.5 ) / uLcHgtK.x;        // metres past the drawn ground's edge (< 0 inside the map)
    diffuseColor.a = mix( diffuseColor.a, 1.0, smoothstep( -240.0, -20.0, lout ) );
  }
#else
  // surf lines follow the depth contours (so they run along the shore and roll in), broken into ~12 m patches; once a band is under ~2 px (the drop
  // view) its sine is replaced by its mean, so the plane sees a soft white rim, not stripes (was one world-space diagonal sine: zebra bands from the air)
  float lph = ldep * 11.0 - uLcWater.y * 1.6;
  float law = clamp( fwidth( lph ) - 0.6, 0.0, 1.0 );
  float lbr = 0.62 + 0.38 * sin( dot( vLcW.xz, vec2( 0.45, 0.27 ) ) + 2.0 * sin( vLcW.z * 0.083 + vLcW.x * 0.031 ) );
  float lfoam = ( 1.0 - smoothstep( 0.0, 0.55, ldep ) ) * mix( 0.55 + 0.45 * sin( lph ), 0.5, law ) * lbr;
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.95, 0.94 ), clamp( lfoam, 0.0, 1.0 ) * 0.75 );
  diffuseColor.a = mix( 0.62, diffuseColor.a, smoothstep( 0.0, 2.5, ldep ) );
#endif
}
#endif
#ifdef LC_WET
{
  // W10 R2A shore: the ground within ~1 m above the waterline is wet (darker), from the ground's own height (the baked surface IS the drawn one)
  // fix3: AND within ~3-7 m of slope distance from the live waterline (screen derivatives, as the foam band: no texture read) - a swash band, so a low
  // flat islet 0.3-1 m over the sea stays dry sand from the air (it was darkened whole: a muddy brown islet in the drop view)
  float lhw = vLcW.y - uLcWater.x;
  vec2 lgx = vec2( dFdx( vLcW.x ), dFdx( vLcW.z ) ), lgy = vec2( dFdy( vLcW.x ), dFdy( vLcW.z ) );
  float ldx = dFdx( lhw ), ldy = dFdy( lhw ), ldet = lgx.x * lgy.y - lgx.y * lgy.x;
  vec2 lgr = abs( ldet ) > 1e-7 ? vec2( lgy.y * ldx - lgx.y * ldy, -lgy.x * ldx + lgx.x * ldy ) / ldet : vec2( 0.0 );
  float lwd = max( lhw, 0.0 ) / clamp( length( lgr ), 0.02, 2.0 );   // metres of slope from the waterline
  // fix4: from the air the seabed under the water is NOT darkened past the first ~0.4 m - the water's depth tint shades it, and darkening it as well gave
  // every coast a thick dark halo in the drop view and turned a submerged neck muddy. Close up (<= ~180 m, gone by ~300 m: the drop view is >= 330 m up) the shallow seabed keeps its
  // darker wet tone (it carries the in-water / looking-down detail). The swash band on land is 3-7 m of slope close up (it carries the shore's wet look
  // there) and narrows to 2-4 m from the air (a thin line, not a wide dark rim round every islet).
  // water-blink fix (owner 2026-11-24, gate p23_waterblink): from the air the seabed is not darkened at all under the live waterline (was its first
  // 0.12 m). That sliver only ever showed because the 1-quad sea lost the depth test at the shallow lip (the blink); with the water drawn there it
  // read as a dark rim through the translucent lip (w10_waterlook live-frame seabed 0.056 -> 1.32 % of the drop view; 0.88 % with this, fix4's bar 1 %)
  float lnear = 1.0 - smoothstep( 180.0, 300.0, length( cameraPosition - vLcW ) );
  float lsub = max( smoothstep( -0.02, 0.0, lhw ), lnear * step( -8.0, lhw ) );
  diffuseColor.rgb *= 1.0 - uLcWetK.x * ( 1.0 - smoothstep( mix( 0.05, 0.3, lnear ), mix( 0.35, 1.1, lnear ), lhw ) ) * ( 1.0 - smoothstep( mix( 2.0, 3.0, lnear ), mix( 4.0, 7.0, lnear ), lwd ) ) * lsub;
}
#endif`;
// W10 R2A: the water's shading normal is the two-layer wave normal (after three's normal chunk; faceDirection keeps the plane lit from below)
const LC_FRAG_NORMAL = `
#ifdef LC_WATER2
normal = normalize( ( viewMatrix * vec4( lcWN, 0.0 ) ).xyz ) * faceDirection;
#endif`;
// light terms (after lights_fragment_end): a cloud's shadow takes a share of the SUN only (the sky fill stays: a shadowed field reads as overcast, not night),
// contact AO darkens the sky fill most and the sun a little
const LC_FRAG_LIGHT = `
#if defined( LC_BOUNCE ) && defined( LC_BLD )
if ( vLcBat < 0.5 && lcBIn < 0.5 ) {
  // r5/world (desktop medium+): the light the sunlit ground throws back onto a building's walls - a vertical outside face takes uLcBounce (sun x ground albedo x
  // the wall's half view of the ground, set per map in buildMap), a little less high up (nearby roofs and the horizon see less lit ground). The W10 fill is
  // x0.72 for contrast and the audit's shaded blank walls read as dark slabs: this lifts a wall in shade, never the insides (a BatchedMesh) or a roof
  float lbv = 1.0 - abs( normalize( vLcN ).y ), lbh = 1.0;
#ifdef LC_HGT
  lbh = 1.0 - 0.4 * smoothstep( 0.0, 14.0, vLcW.y - lcGround( vLcW.xz ) );
#endif
  reflectedLight.indirectDiffuse += uLcBounce * BRDF_Lambert( material.diffuseColor ) * ( lbv * lbh );
}
if ( ( vLcBat > 0.5 || lcBIn > 0.5 ) && vLcN.y < -0.7 ) {
  // round 2 (2026-12-08): an INSIDE ceiling is lit by the room's floor and walls, not by the hemisphere's ground colour (the grass / earth outside): the audit's
  // "flat brown ceiling" (Ashgrid) / green (Isla Viva) - toward a warm neutral of its own luminance, x1.3 (the room's lit floor / walls throw more up than the earth outside)
  vec3 lii = reflectedLight.indirectDiffuse; float lil = dot( lii, vec3( 0.2126, 0.7152, 0.0722 ) );
  reflectedLight.indirectDiffuse = mix( lii, vec3( lil ) * vec3( 1.03, 1.0, 0.95 ), 0.85 ) * 1.3;
}
#endif
#ifdef LC_CLOUD
{
  vec2 lcp = ( vLcW.xz + uLcCloudK.xy * ( 380.0 - vLcW.y ) ) * 0.00105 + uLcCloudOff;
  float lcn = texture2D( uLcCloud, lcp ).r * 0.72 + texture2D( uLcCloud, lcp * 2.9 + 0.31 ).g * 0.28;
  float lcs = 1.0 - uLcCloudK.w * smoothstep( uLcCloudK.z, uLcCloudK.z + 0.2, lcn );
  reflectedLight.directDiffuse *= lcs; reflectedLight.directSpecular *= lcs;
}
#endif
#ifdef LC_AO
{
  float lao = texture2D( uLcAO, vLcW.xz * uLcAOK.x + uLcAOK.y ).r;
  reflectedLight.indirectDiffuse *= 1.0 - uLcAOK.z * lao; reflectedLight.directDiffuse *= 1.0 - uLcAOK.w * lao;
}
#endif
#ifdef LC_WET
if ( vLcW.y < uLcWater.x - 0.05 ) {
  // W10 R2A seabed caustics: two scrolling samples of the foam pattern, their minimum = a moving web of light, on the sun only, fading in under the first
  // ~0.6 m of water and out by ~9 m
  float lhw = uLcWater.x - vLcW.y, lt = uLcWater.y;
  float lc1 = texture2D( uLcFoam, vLcW.xz * 0.21 + lt * vec2( 0.021, 0.014 ) ).r;
  float lc2 = texture2D( uLcFoam, mat2( 0.8, 0.6, -0.6, 0.8 ) * vLcW.xz * 0.16 - lt * vec2( 0.017, 0.023 ) ).r;
  float lcs = smoothstep( 0.3, 0.7, min( lc1, lc2 ) * 1.7 ) * smoothstep( 0.05, 0.6, lhw ) * ( 1.0 - smoothstep( 3.0, 9.0, lhw ) );
  reflectedLight.directDiffuse *= 1.0 + uLcWetK.y * lcs;
}
#endif`;
// P23-fix / LC-17 wall base: the wear band darkens the LIT colour by a share of its ON-SCREEN brightness (uLcWear.x x the band), not the albedo by a fixed
// factor. An albedo factor k reads as 1 - k^(1/2.4) on a sunlit face but ~1 - k on a shaded one (sRGB's dark end is near-linear): one wear setting read 7-14 %
// on Savanna's sunlit walls and 25-28 % on Isla's shaded ones (the plan's band is 15-25 %). Here the lit colour x the exposure goes through the screen's own
// curve (PBR Neutral's toe - its shoulder starts at 0.76 - then sRGB, PER CHANNEL), is lowered by the band's share and comes back through the inverse: the
// same darkening on every face, lit or not.
const LC_FRAG_OUT = `
#ifdef LC_WEAR
if ( lcWB > 0.0 ) {
  vec3 lx = max( outgoingLight * uLcWear.z, vec3( 0.0 ) );
  float lm = min( lx.r, min( lx.g, lx.b ) );
  lx -= lm < 0.08 ? lm - 6.25 * lm * lm : 0.04;                                   // PBR Neutral's toe (three's NeutralToneMapping below its 0.76 shoulder)
  vec3 lt = mix( 1.055 * pow( lx, vec3( 0.41667 ) ) - 0.055, lx * 12.92, vec3( lessThanEqual( lx, vec3( 0.0031308 ) ) ) ) * ( 1.0 - lcWB );
  lx = mix( pow( ( lt + 0.055 ) * 0.947867, vec3( 2.4 ) ), lt * 0.0773994, vec3( lessThanEqual( lt, vec3( 0.04045 ) ) ) );
  lm = min( lx.r, min( lx.g, lx.b ) );
  lx += lm < 0.04 ? sqrt( max( lm, 0.0 ) * 0.16 ) - lm : 0.04;                   // (its inverse)
  outgoingLight = lx / uLcWear.z;
}
#endif
#ifdef LC_WET_HI
{
  // W10 R2A high / ultra: the wet band (within ~1 m above the waterline) is glossy - it reflects the sky at grazing angles
  float lhw = vLcW.y - uLcWater.x;
  float lwet = ( 1.0 - smoothstep( 0.3, 1.1, lhw ) ) * step( -0.05, lhw );
  if ( lwet > 0.0 ) {
    vec3 lv = normalize( cameraPosition - vLcW );
    float lfr = 0.04 + 0.96 * pow( 1.0 - clamp( lv.y, 0.0, 1.0 ), 5.0 );
    outgoingLight = mix( outgoingLight, mix( uLcSkyH, uLcSkyZ, 0.25 ), clamp( lfr * lwet * 1.2, 0.0, 0.85 ) );
  }
}
#endif
#ifdef LC_WATER2
{
  // W10 R2A water seen from above: a fresnel mix toward the sky the wave normal reflects (the dome's own horizon -> zenith ramp; high / ultra add the cloud
  // deck), a clamped sun glint, the water more opaque at grazing angles. Foam is neither reflective nor glinting. From below: unchanged.
  vec3 lv = normalize( cameraPosition - vLcW );
  if ( lv.y > 0.0 ) {
    float lfr = 0.02 + 0.98 * pow( 1.0 - clamp( dot( lcWN, lv ), 0.0, 1.0 ), 5.0 );
    lfr = clamp( lfr * uLcWaterK.w, 0.0, 0.92 ) * ( 1.0 - lcFoamA );
    vec3 lr = reflect( -lv, lcWN ); lr.y = abs( lr.y );
    vec3 lsky = mix( uLcSkyH, uLcSkyZ, pow( lr.y, 0.62 ) );
#ifdef LC_WATER_HI
    {
      vec2 luv = lr.xz / ( lr.y + 0.12 ) * 0.5 + uLcSkyCl.xy;
      float lcn = texture2D( uLcCloud, luv ).r;
      float lcm = smoothstep( uLcSkyCl.z, uLcSkyCl.z + 0.4, lcn ) * smoothstep( 0.0, 0.1, lr.y );
      lsky = mix( lsky, mix( uLcSkyH, vec3( 1.0 ), 0.9 ) * 1.1, lcm * uLcSkyCl.w );
    }
#endif
    outgoingLight = mix( outgoingLight, lsky, lfr );
    float lg = pow( max( dot( lr, uLcSun ), 0.0 ), 700.0 ) * uLcWaterK.z * ( 1.0 - lcFoamA );
    outgoingLight += vec3( 1.0, 0.95, 0.86 ) * min( lg, 9.0 );
    diffuseColor.a = max( diffuseColor.a, min( 1.0, lfr + lg ) );
  }
}
#endif`;
const LC_UNIFORMS = { LC_WIND: ["uLcT", "uLcWind"], LC_CLOUD: ["uLcCloud", "uLcCloudK", "uLcCloudOff"], LC_HGT: ["uLcHgt", "uLcHgtK"], LC_AO: ["uLcAO", "uLcAOK"],
  LC_GRIME: ["uLcGrime", "uLcGrimeK"], LC_GRIME2: ["uLcGrime", "uLcGrimeK"], LC_BOUNCE: ["uLcBounce"], LC_WEAR: ["uLcWear"], LC_WATER: ["uLcWater", "uLcShallow", "uLcDeep"],
  LC_WATER2: ["uLcWN", "uLcFoam", "uLcWaterK", "uLcSun", "uLcSkyH", "uLcSkyZ"], LC_WATER_HI: ["uLcCloud", "uLcSkyCl"], LC_WET: ["uLcWater", "uLcFoam", "uLcWetK"], LC_WET_HI: ["uLcSkyH", "uLcSkyZ"] };
/** Patch a MeshStandardMaterial (or a MeshDepthMaterial for the wind) with the world-shader layer. `defs` = { LC_CLOUD: "", LC_WEAR: "", LC_WIND_H: "6.5", ... }
 *  (LC_WEAR and LC_WATER need LC_HGT, which is added). Chains any onBeforeCompile the material already had (the terrain photo, the struct mix); the program
 *  cache key carries the previous key and the define set, so every match reuses the same programs. Idempotent per material. */
function lcPatch(mat, defs) {
  if (!mat || mat.userData.lcPatched) return mat;
  defs = Object.assign({}, defs);
  if (defs.LC_WEAR !== undefined || defs.LC_WATER !== undefined) defs.LC_HGT = "";
  const keys = Object.keys(defs).sort();
  if (!keys.length) return mat;
  mat.userData.lcPatched = keys.join(",");
  mat.defines = Object.assign({}, mat.defines || {}, defs);
  const prevKey = mat.customProgramCacheKey && mat.customProgramCacheKey !== THREE.Material.prototype.customProgramCacheKey ? mat.customProgramCacheKey.bind(mat) : null;
  const prevCompile = mat.onBeforeCompile && mat.onBeforeCompile !== THREE.Material.prototype.onBeforeCompile ? mat.onBeforeCompile : null;
  const sig = "lcw-v1:" + keys.map((k) => k + "=" + defs[k]).join(";");
  mat.customProgramCacheKey = () => (prevKey ? prevKey() + "|" : "") + sig;
  const depth = !!mat.isMeshDepthMaterial || !!mat.isMeshDistanceMaterial;
  mat.onBeforeCompile = (sh, r) => {
    // ours FIRST: a previous patch may expand an #include it replaces (the struct mix rewrites map_fragment's text), and ours anchors on the #include tokens
    for (const d of keys) for (const u of LC_UNIFORMS[d] || []) sh.uniforms[u] = LCU[u];
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\n" + LC_VERT_HEAD)
      .replace("#include <beginnormal_vertex>", "#include <beginnormal_vertex>\n" + LC_NRM_WIND)
      .replace("#include <begin_vertex>", "#include <begin_vertex>\n" + LC_VERT_WIND);
    if (!depth) {
      sh.vertexShader = sh.vertexShader.replace("#include <project_vertex>", "#include <project_vertex>\n" + LC_VERT_WORLD);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\n" + LC_FRAG_HEAD)
        .replace("#include <map_fragment>", "#include <map_fragment>\n" + LC_FRAG_ALBEDO)
        .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\n" + LC_FRAG_NORMAL)
        .replace("#include <lights_fragment_end>", "#include <lights_fragment_end>\n" + LC_FRAG_LIGHT)
        .replace("#include <opaque_fragment>", LC_FRAG_OUT + "\n#include <opaque_fragment>");
    }
    if (prevCompile) prevCompile.call(mat, sh, r);
  };
  mat.needsUpdate = true;
  return mat;
}
// ── W10 GFX GROUND DETAIL (owner 2026-12-21: desktop HIGH and ULTRA only) ─────────────────────────────────────────────────────────────────────
// WHY the town ground read as flat colour: city:ground was the one ground with NO photograph - the vertex colour times a 256 px canvas grain (0.84-1.0
// bright, one tile per 6 m = 2.3 cm a texel) - and in a building's shadow its weak normal map has no sun to catch. The roads had one 6 m photo.
// On high / ultra the town ground and the roads wear a SECOND material (the medium one stays exactly as it was and is what every other tier and every
// touch device draws): per surface kind a close-up photo grain + relief + roughness from ONE RGBA 2D array (GND_FILES, packed by _tools/ground_tex.py),
// the same array at an unrelated scale and turn (no visible repeat), and drawn joints - sidewalk flags with a kerb, paving slabs, boardwalk planks.
// Every photo term averages 1, so a surface keeps its colour (the minimap, tufts and decals still match). Same mesh, same triangles, same draw.
// The kind + block-local position per vertex (attribute `gnd`) are derived from the finished mesh the first time the material is made, so the other
// tiers never build or upload them. A tier change in a match links the other material first and swaps when it is ready (gndSync): no hitch.
// ?gnddetail=0 = off (A/B, rollback); the quality ladder's step "ground" (uLcGndK.x = 0) skips the texture reads without a program change.
const GND_ON = (() => { try { return new URLSearchParams(location.search).get("gnddetail") !== "0"; } catch (e) { return true; } })();
const GND_FILES = { detail: "assets/tex/gnd_detail.jpg", normal: "assets/tex/gnd_normal.jpg", size: 1024, layers: 4 };
/** the linear mean of the medium material's canvas grain (groundTex): the detail material does not read that canvas, its colour carries the mean instead */
function gndGrainMean(tex) {
  const c = tex && tex.image; if (!c || !c.getContext) return 1;
  const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data; let t = 0;
  for (let i = 0; i < d.length; i += 4) { const v = d[i] / 255; t += v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }
  return t / (d.length / 4);
}
// kinds: 0 paint / court (a thin coat over asphalt), 1 sidewalk flags, 2 concrete paving, 3 asphalt, 4 packed earth / field, 5 boardwalk planks, 6 gravel, 7 none (pool water), 8 dirt road (earth + the road photo's wheel tracks), 9 paved road (asphalt with all of the road photo in it)
const GK_PAINT = 0, GK_WALK = 1, GK_PAVE = 2, GK_ASPH = 3, GK_EARTH = 4, GK_PLANK = 5, GK_GRAVEL = 6, GK_NONE = 7, GK_TRACK = 8, GK_ROAD = 9;
// per kind: [layer, tile (m), grain gain, relief] [roughness, roughness gain, far layer, far gain] [far tile (m), joint pitch (m), joint darkening, slab tone spread]
const GND_KINDS = [
  [[0, 2.2, 0.4, 0.4], [0.9, 0.3, 3, 0.35], [9.7, 0, 0, 0]],
  [[1, 2.3, 0.85, 1.0], [0.86, 0.9, 1, 0.45], [11.3, 1.25, 0.5, 0.1]],
  [[1, 2.9, 0.9, 1.1], [0.84, 0.9, 1, 0.5], [13.1, 2.5, 0.5, 0.12]],
  [[0, 2.1, 1.2, 1.3], [0.96, 0.8, 3, 0.55], [8.3, 0, 0, 0]],
  [[2, 3.3, 0.95, 1.2], [0.97, 0.3, 2, 0.5], [14.9, 0, 0, 0]],
  [[1, 1.7, 0.7, 0.6], [0.85, 0.5, 1, 0.3], [9.1, 0.24, 0.6, 0.22]],
  [[0, 4.6, 1.0, 1.8], [0.95, 0.4, 2, 0.5], [12.7, 0, 0, 0]],
  [[0, 2, 0, 0], [0.96, 0, 0, 0], [9, 0, 0, 0]],
  [[2, 3.3, 0.95, 1.2], [0.97, 0.3, 3, 0.75], [8.3, 0, 0, 0]],
  [[0, 2.1, 0.9, 1.3], [0.96, 0.8, 3, 0.8], [8.3, 0, 0, 0]],
];
let _gndLoad = null;
/** the ground detail array (high / ultra desktops only: never requested elsewhere), cached for the page (_texCache.gnd); null when it cannot load. */
async function loadGroundDetail(W) {
  if (_texCache.gnd) return _texCache.gnd;
  const r = W.kernel && W.kernel.renderer;
  if (!r || typeof fetch !== "function" || typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  if (!_gndLoad) _gndLoad = (async () => {
    let to = 0;
    try {
      const get = async (url) => {
        const res = await fetch((W.assetBase || "") + url);
        if (!res.ok) throw new Error(url + " " + res.status);
        return createImageBitmap(await res.blob(), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
      };
      const [bd, bn] = await Promise.race([Promise.all([get(GND_FILES.detail), get(GND_FILES.normal)]), new Promise((_, rej) => { to = setTimeout(() => rej(new Error("timeout")), 25000); })]);
      const S = GND_FILES.size, n = GND_FILES.layers;
      if (bd.width !== S || bn.width !== S || bd.height !== S * n || bn.height !== S * n) throw new Error("strip size " + bd.width + "x" + bd.height);
      const data = new Uint8Array(S * S * n * 4), cv = document.createElement("canvas"); cv.width = S; cv.height = S;
      const g = cv.getContext("2d", { willReadFrequently: true });
      for (let l = 0; l < n; l++) {                      // (a layer at a time, a breath between: a switch to High in a match never holds one long frame)
        const o = l * S * S * 4;
        g.drawImage(bd, 0, -l * S); const a = g.getImageData(0, 0, S, S).data; for (let i = 0; i < a.length; i += 4) { data[o + i] = a[i]; data[o + i + 1] = a[i + 1]; }
        g.drawImage(bn, 0, -l * S); const b = g.getImageData(0, 0, S, S).data; for (let i = 0; i < b.length; i += 4) { data[o + i + 2] = b[i]; data[o + i + 3] = b[i + 1]; }
        await new Promise((q) => setTimeout(q, 0));
      }
      if (bd.close) bd.close(); if (bn.close) bn.close();
      const t = new THREE.DataArrayTexture(data, S, S, n);
      t.format = THREE.RGBAFormat; t.type = THREE.UnsignedByteType; t.colorSpace = THREE.NoColorSpace;
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
      t.anisotropy = gndAniso(W); t.needsUpdate = true;
      _texCache.gnd = t; LCU.uLcGnd.value = t;
    } catch (err) { console.warn("[maps] ground detail unavailable, the plain town ground stays:", err && err.message || err); }
    finally { if (to) clearTimeout(to); _gndLoad = null; }
    return _texCache.gnd || null;
  })();
  return _gndLoad;
}
function gndAniso(W) { const r = W.kernel.renderer; return Math.min(r.capabilities && r.capabilities.getMaxAnisotropy ? r.capabilities.getMaxAnisotropy() : 4, Math.max(2, W._texAniso || 4)); }
function gndWanted(W) { const t = gfxTierOf(W); return GND_ON && !(W._gfx && W._gfx.touch) && (t === "high" || t === "ultra"); }
const _gv4 = (i) => "vec4[" + GND_KINDS.length + "](" + GND_KINDS.map((k) => "vec4(" + k[i].map((v) => v.toFixed(4)).join(", ") + ")").join(", ") + ")";
/** the detail material of the town ground (kind = null: per vertex, attribute gnd) or of a road ribbon (one kind, no joints). `base` = the medium material:
 *  its colour, vertex colours and depth state are taken over; its canvas grain is replaced (gndGrainMean keeps the mean). */
function gndMaterial(base, kind) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: base.vertexColors, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: base.polygonOffsetFactor, polygonOffsetUnits: base.polygonOffsetUnits });
  m.color.copy(base.color).multiplyScalar(gndGrainMean(base.map));
  const road = kind != null;
  m.customProgramCacheKey = () => "lc-gnd-v1:" + (road ? kind : "v");
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uLcGnd = LCU.uLcGnd; sh.uniforms.uLcGndK = LCU.uLcGndK;
    if (!road) sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute vec4 gnd;\nvarying vec4 vGnd;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvGnd = gnd;");
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>
uniform highp sampler2DArray uLcGnd; uniform vec4 uLcGndK;
${road ? "" : "varying vec4 vGnd;"}
const vec4 GND_A[${GND_KINDS.length}] = ${_gv4(0)};
const vec4 GND_B[${GND_KINDS.length}] = ${_gv4(1)};
const vec4 GND_C[${GND_KINDS.length}] = ${_gv4(2)};
float lcGH( vec3 p ) { p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) ); p += dot( p, p.yzx + 33.33 ); return fract( ( p.x + p.y ) * p.z ); }`)
      .replace("#include <map_fragment>", `
vec3 lgN = vec3( 0.0 ); float lgR = 0.96;
{
  int k = ${road ? kind : "clamp( int( vGnd.x + 0.5 ), 0, " + (GND_KINDS.length - 1) + " )"};
  vec4 A = GND_A[ k ], B = GND_B[ k ], C = GND_C[ k ];
  vec2 p = vLcW.xz; float ld = length( vLcW - cameraPosition ), tone = 1.0; vec2 off = vec2( 0.0 );
${road ? "" : `  if ( C.y > 0.0 ) {
    // joints: q = the block-local position in slabs, dm = metres to the nearest joint per axis, pw = metres a pixel covers (the line is area-filtered: it fades, never shimmers)
    bool plank = k == ${GK_PLANK};
    vec2 lp = vGnd.yz, pw = max( abs( dFdx( vLcW.xz ) ) + abs( dFdy( vLcW.xz ) ), vec2( 1e-4 ) );
    bool alongX = abs( lp.y - 20.0 ) > abs( lp.x - 20.0 );                      // (the strip of the walk this is: its planks lie across it)
    vec2 q = lp / C.y, id = floor( q ), f = q - id;
    vec2 dm = min( f, 1.0 - f ) * C.y;
    float hw = plank ? 0.007 : 0.009;
    vec2 cov = clamp( ( hw + 0.5 * pw - dm ) / pw, 0.0, 1.0 ) * min( vec2( 1.0 ), 2.0 * hw / pw );
    vec2 bev = ( 1.0 - smoothstep( hw, hw + 0.022, dm ) ) * ( 1.0 - smoothstep( 0.008, 0.03, pw ) ) * ( 1.0 - 2.0 * step( 0.5, f ) );
    if ( plank ) { if ( alongX ) { cov.y = 0.0; bev.y = 0.0; id.y = 0.0; } else { cov.x = 0.0; bev.x = 0.0; id.x = 0.0; } p = alongX ? vec2( p.x, p.y * 0.16 ) : vec2( p.x * 0.16, p.y ); }
    float h = lcGH( vec3( id + 40.0, vGnd.w * 7.0 + 3.0 ) );
    off = vec2( h * 7.31, h * 17.77 );                                          // every slab is its own cast: the grain never runs across a joint
    vec2 gr = ( 1.0 - smoothstep( 0.0, 0.09, dm ) ) * ( plank ? 0.0 : 0.12 );   // dirt gathered along the joints
    tone = 1.0 + ( h - 0.5 ) * 2.0 * C.w;
    if ( k == ${GK_WALK} ) { float e = 23.0 - max( abs( lp.x - 20.0 ), abs( lp.y - 20.0 ) ); tone *= mix( 1.0, 1.1, smoothstep( 0.52, 0.5, e ) ) * mix( 0.72, 1.0, smoothstep( 0.0, 0.1 + max( pw.x, pw.y ), e ) ); }   // the kerb stone and its gutter line
    tone *= ( 1.0 - max( cov.x, cov.y ) * C.z ) * ( 1.0 - max( gr.x, gr.y ) );
    tone = mix( 1.0, tone, uLcGndK.w );
    lgN.xz -= bev * 0.3 * uLcGndK.w;
  }
`}  lgR = B.x;
  if ( uLcGndK.x > 0.0 ) {
    vec2 uv = p / A.y, w = vLcW.xz / A.y;
    vec2 ux = dFdx( w ), uy = dFdy( w );
${road ? "" : `    if ( k == ${GK_PLANK} ) { ux *= 0.6; uy *= 0.6; }`}
    float near = 1.0 - smoothstep( 60.0, 90.0, ld );
    if ( near > 0.0 ) {
      vec4 s = textureGrad( uLcGnd, vec3( uv + off, A.x ), ux, uy );
      tone *= clamp( 1.0 + ( s.r * 1.9922 - 1.0 ) * A.z * near * uLcGndK.x, 0.25, 1.95 );
      lgR += ( s.g - 0.50196 ) * B.y * near;
      lgN.xz += ( s.ba * 2.0078 - 1.00784 ) * A.w * near * uLcGndK.y;
    }
    // the far sample: the same array at an unrelated scale and turn (asphalt: the road photo's cracks, tyre marks and patches)
    vec2 fuv = mat2( 0.8, 0.6, -0.6, 0.8 ) * vLcW.xz / C.x + 0.37;
    tone *= clamp( 1.0 + ( textureGrad( uLcGnd, vec3( fuv, B.z ), dFdx( fuv ), dFdy( fuv ) ).r * 1.9922 - 1.0 ) * B.w * uLcGndK.z, 0.3, 1.9 );
  }
  if ( k == ${GK_ASPH} ) tone *= mix( 1.0, 0.97, uLcGndK.x );      // a parking lot is near black, where the picture's contrast curve is hollow: a grain round the same mean came out brighter
  if ( k == ${GK_ROAD} ) tone *= mix( 1.0, 1.015, uLcGndK.x );     // (a road is lighter: it came out darker)
  diffuseColor.rgb *= tone;
}`)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = clamp( lgR, 0.45, 1.0 );")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal = normalize( ( viewMatrix * vec4( normalize( vLcN ) + lgN, 0.0 ) ).xyz );");
  };
  return lcPatch(m, { LC_CLOUD: "", LC_AO: "" });
}
/** W._gnd: the ground meshes with two materials. add() at map build; gndSync() puts the material of the tier in force on them - the other one is linked
 *  against the live scene first (composer target, its lights and shadows), then swapped in on one frame. */
function gndAdd(W, mesh, kind, mkAttr) {
  const S = W._gnd; if (!S) return;
  const it = { mesh, base: mesh.material, hi: null, make() { if (!it.hi) { if (mkAttr && !mesh.geometry.attributes.gnd) mesh.geometry.setAttribute("gnd", mkAttr()); it.hi = gndMaterial(it.base, kind); } return it.hi; } };
  S.items.push(it);
  if (S.on) mesh.material = it.make();
}
function gndDispose(W) {
  const S = W._gnd; if (!S) return;
  W._gnd = null;
  for (const it of S.items) { it.base.dispose(); if (it.hi) it.hi.dispose(); }
}
async function gndLink(W, S, pairs) {
  const k = W.kernel, r = k.renderer, grp = new THREE.Group(), prev = r.getRenderTarget();
  for (const [mesh, mat] of pairs) { const o = new THREE.Mesh(mesh.geometry, mat); o.receiveShadow = true; o.frustumCulled = false; grp.add(o); }
  try { r.setRenderTarget(k.composer && !k.composer.isDirectPost ? k.composer.readBuffer : null); r.compile(grp, W.camera, W.scene); } finally { r.setRenderTarget(prev); }
  for (const t0 = performance.now(); performance.now() - t0 < 20000 && W._gnd === S;) {
    if (pairs.every(([, mat]) => { const p = r.properties.has(mat) ? r.properties.get(mat).currentProgram : null; return !p || typeof p.isReady !== "function" || p.isReady(); })) return;
    await new Promise((q) => setTimeout(q, 10));
  }
}
function gndSync(W) {
  const S = W._gnd, t = _texCache.gnd;
  if (t && gndWanted(W) && t.anisotropy !== gndAniso(W)) { t.anisotropy = gndAniso(W); t.needsUpdate = true; }
  if (!S || S.busy || S.on === gndWanted(W)) return S ? S.busy : null;
  return (S.busy = (async () => {
    try {
      while (W._gnd === S && S.on !== gndWanted(W)) {
        const to = gndWanted(W);
        if (to && !(await loadGroundDetail(W))) break;
        if (W._gnd !== S) break;
        const pairs = S.items.map((it) => [it.mesh, to ? it.make() : it.base]);
        await gndLink(W, S, pairs);
        if (W._gnd !== S) break;
        if (gndWanted(W) !== to) continue;
        for (const [mesh, mat] of pairs) mesh.material = mat;
        S.on = to; S.swaps++;
      }
    } catch (e) { console.warn("[maps] ground detail switch failed:", e && e.message || e); }
    finally { S.busy = null; }
  })());
}
/** the graphics tier this map is built for (lane boot's C-GFX W.gfxTier, else the stored setting): low | medium | high | ultra */
function gfxTierOf(W) { const t = W.gfxTier || (W.settings && W.settings.graphics) || (W._gfx && W._gfx.tier) || "medium"; return t === "low" || t === "medium" || t === "high" || t === "ultra" ? t : "medium"; }
/** C-GFX / D10: the citykit facade-detail strength for a tier (0 = off on low: setDetail(0) needs no recompile) and the wall photograph's gain. */
const KIT_DETAIL = 0.62, GRIME_GAIN = 0.7;
const GRIME_W10 = 0.35;
const BOUNCE_K = 0.8;                                 // r5/world: the share of the physical ground bounce the walls take (LC_BOUNCE; the hemisphere already carries some)                               // r5/world: the outside weathering's gain on desktop medium+ (LC_GRIME2; the stain was GRIME_GAIN on every face)
function kitDetailFor(tier) { return tier === "low" ? 0 : KIT_DETAIL; }
/** D10: boot emits W.events 'gfxTier'(tier) whenever the tier changes (and once at start). One listener per W (the emitter has no off()), acting on
 *  whatever map is current: the city kit's facade detail and the wall photograph follow the tier without a recompile (a map BUILT on low never loaded the
 *  photograph or patched the shaders, so raising the tier mid-match cannot add them: the draw distances (TIER_Q) stay those of the tier the map was built for). */
function hookGfxTier(W) {
  if (!W || W._mapsGfxHook || !W.events || typeof W.events.on !== "function") return;
  W._mapsGfxHook = true;
  W.events.on("gfxTier", (tier) => {
    const t = tier || W.gfxTier;
    const kit = W._cityKit;
    if (kit && typeof kit.setDetail === "function") { try { kit.setDetail(kitDetailFor(t)); } catch (e) { /* a disposed kit */ } }
    if (W._treesTier) W._treesTier(t);                                          // W10 gfx-trees: the real trees come and go with high / ultra
    gndSync(W);
    if (LCU.uLcGrime.value) { LCU.uLcGrimeK.value.x = t === "low" ? 0 : GRIME_GAIN; LCU.uLcGrimeK.value.z = t === "low" ? 0 : GRIME_W10; }
    surf2kSync(W);
  });
}

/** the photo splat of a terrain vertex: weights of (grass/rock, beach, sand) - the same biome zones colorAt tints, so the detail and the colour agree */
function splatAt(mapId, h, x, z, seed, out) {
  let g = 1, b = 0, s = 0;
  if (mapId === "isla_viva") {
    b = h <= 1.4 ? 1 : h >= 2.6 ? 0 : 1 - smooth((h - 1.4) / 1.2);                  // the sand band of colorAt (h < 2.2) fades into the grass
    g = 1 - b;
  } else if (mapId === "ashgrid") {
    const edge = fbm(x / 260, z / 260, seed + 61, 2, 2, 0.5) * 120;
    const desert = Math.max(0, Math.min(1, (x - 40 + edge) / 320));                    // colorAt's savanna -> desert blend
    s = desert; if (h < 0.5) s = 1; g = 1 - s;
  } else if (mapId === "deepwood") {
    const edge = fbm(x / 240, z / 240, seed + 91, 2, 2, 0.5) * 90;
    const snow = Math.max(0, Math.min(1, (-z - 100 + edge) / 260));                    // the snow biome: the smooth beach photograph reads as packed snow
    b = snow; g = 1 - snow;
  }
  out[0] = g; out[1] = b; out[2] = s;
  return out;
}

/** EVERY static collider is built here, with every field it will ever carry present
 *  from birth and in one order, so all of them share ONE hidden class. They were
 *  four object-literal shapes (box, ramp, island box, prop box) that then grew
 *  `_qs` (queryColliders' stamp) and `dead` at run time: 6-8 shapes at every site
 *  that reads c.minX..c.maxZ. Past 4 shapes V8 goes megamorphic, and a megamorphic
 *  load of a number field returns a freshly boxed copy - a heap allocation per
 *  field read, at the hottest reads in the game (bot path search, wall probes,
 *  bullets, sight lines, player support). Same values as before: a box has dir -1
 *  (only ramps read it), a non-prop has prop null / idx -1 / hp 0 (every reader
 *  tests `c.prop == null`, `!c.prop`, `c.hp > 0`), dead false, _qs 0 (stamps
 *  start at 1). */
// (Wave 9, LC-91, contract C1) two more fields on EVERY collider, still one shape: door = the index into map.doors of the door a leaf slab belongs to (-1: not
// a door), dslab = 1 a leaf's CLOSED slab / 2 its OPEN slab / 0 not a leaf. Test door-ness as c.door >= 0 or c.dslab, never !c.door (-1 is truthy).
// (citykit.js keeps its own copy of this literal, door / dslab included - citykit.selftest pins the two together; its colliders are re-made here when they join the map, see placeCityKit)
function mkCollider(kind, minX, maxX, minY, maxY, minZ, maxZ, dir, prop, idx, hp) {
  return { kind, minX, maxX, minY, maxY, minZ, maxZ, dir, prop, idx, hp, dead: false, _qs: 0, door: -1, dslab: 0 };
}

// ── baked prop collider table (Wave 5, lane 5A) ──────────────────────────────────────────────────────────────────
// assets/props/prop_colliders.json is generated offline from the prop GLBs by _tools/bake_prop_colliders.mjs: per kind the footprint
// anchor, the drawn height, the base-contact points and the collider parts, in metres at it.s = 1. Colliders and ground-fitting are
// built FROM THE TABLE, never from the loaded GLB: before this a squad client whose GLB request failed (the `catch ... continue` in the
// instancing loop) built no colliders for that kind while its squad-mates did, and every prop box was a fixed radius that had nothing to
// do with the mesh (rocks 1.4 m radius x 6 m tall around a mesh that was 0.7 m tall and drawn 35 m away).
// Fetched once per page session (the file is immutable within a build), with `cache: "no-cache"` so a deploy that changes the table is
// revalidated and never served stale. Two attempts, then the legacy fixed-radius colliders and centre-height placement: a missing table
// must never stop a match from starting (it can only make this client disagree with squad-mates that did load it, the pre-Wave-5
// situation; the squad-room version guard of Wave 7 is the real fix for cross-build rooms).
const PROP_TABLE_URL = "assets/props/prop_colliders.json";
let _propTable = null;                 // { url, table }
async function loadPropTable(W) {
  const url = (W.assetBase || "") + PROP_TABLE_URL;
  if (_propTable && _propTable.url === url) return _propTable.table;
  let table = null;
  for (let attempt = 0; attempt < 2 && !table; attempt++) {
    try {
      const ac = typeof AbortController === "function" ? new AbortController() : null;
      const t = ac ? setTimeout(() => ac.abort(), W.kernel && W.kernel.loadTimeoutMs > 0 ? W.kernel.loadTimeoutMs : 30000) : 0;
      let r;
      try { r = await fetch(url, ac ? { cache: "no-cache", signal: ac.signal } : { cache: "no-cache" }); } finally { clearTimeout(t); }
      if (!r || !r.ok) throw new Error("HTTP " + (r ? r.status : "none"));
      const j = await r.json();
      if (!j || j.version !== 1 || !j.kinds || typeof j.kinds !== "object") throw new Error("not a version-1 prop table");
      for (const k in j.kinds) { const e = j.kinds[k]; if (!(e.norm > 0) || !Array.isArray(e.base) || !e.base.length || !Array.isArray(e.anchor)) throw new Error("kind " + k + " is malformed"); }
      table = j;
    } catch (e) { console.warn("[maps] prop collider table " + (attempt ? "unavailable, using legacy prop colliders" : "failed, retrying") + ":", e && e.message || e); }
  }
  if (table) _propTable = { url, table };
  return table;
}

// ── near-LOD terrain skirt (Wave 5, lane 5A) ───────────────────────────────────────────────────────────────────────
/** Hang a vertical wall SKIRT_DEPTH under the perimeter of a near-LOD terrain chunk, inside the SAME BufferGeometry (no extra draw call, 4 x seg
 *  vertices and 8 x seg triangles per chunk; 5.5k triangles for the whole 3 x 3 ring). The chunk's own surface stays exactly heightAt0 on the
 *  lattice, so the drawn ground and the physics ground agree up to the 2.6 m triangle interpolation; the wall only has to close the sliver
 *  between this edge and the far-LOD neighbour's, whose edge is a linear interpolation of the same function (up to ~0.12 m off). Leadwerks'
 *  terrain notes call this the standard cure for LOD cracks: "a small skirt around every patch". `vAt` maps lattice (ix, iz) to a vertex index. */
const SKIRT_DEPTH = 0.8;
function addSkirt(geo, vAt, seg) {
  const S1 = seg + 1, loop = [];
  for (let i = 0; i < seg; i++) loop.push(vAt[i]);                       // iz = 0,   ix = 0 .. seg-1   (west -> east along the north edge)
  for (let j = 0; j < seg; j++) loop.push(vAt[j * S1 + seg]);            // ix = seg, iz = 0 .. seg-1   (north -> south along the east edge)
  for (let i = seg; i > 0; i--) loop.push(vAt[seg * S1 + i]);            // iz = seg, ix = seg .. 1
  for (let j = seg; j > 0; j--) loop.push(vAt[j * S1]);                  // ix = 0,   iz = seg .. 1
  const L = loop.length, n0 = geo.attributes.position.count, n1 = n0 + L;
  const grow = (name, comps) => {
    const src = geo.attributes[name].array, out = new Float32Array(n1 * comps);
    out.set(src);
    for (let k = 0; k < L; k++) for (let c = 0; c < comps; c++) out[(n0 + k) * comps + c] = src[loop[k] * comps + c];
    return out;
  };
  const pos = grow("position", 3), nrm = grow("normal", 3), col = grow("color", 3), uv = grow("uv", 2), spl = geo.attributes.splat ? grow("splat", 3) : null;
  for (let k = 0; k < L; k++) pos[(n0 + k) * 3 + 1] -= SKIRT_DEPTH;
  const old = geo.index.array, idx = new (n1 > 65535 ? Uint32Array : Uint16Array)(old.length + L * 6);
  idx.set(old);
  let o = old.length;
  for (let k = 0; k < L; k++) {                                          // loop order runs clockwise seen from above: (a, b, b') faces OUTWARD on every edge
    const a = loop[k], b = loop[(k + 1) % L], a2 = n0 + k, b2 = n0 + (k + 1) % L;
    idx[o++] = a; idx[o++] = b; idx[o++] = b2;
    idx[o++] = a; idx[o++] = b2; idx[o++] = a2;
  }
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  if (spl) geo.setAttribute("splat", new THREE.BufferAttribute(spl, 3));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
}

// ── height functions per map ────────────────────────────────────────────────
function mkHeightFn(mapId, seed) {
  if (mapId === "isla_viva") {
    return (x, z) => {
      const d = Math.sqrt(x * x + z * z) / HALF;          // 0 center → 1 edge
      const islandMask = Math.max(0, 1 - Math.pow(d * 1.12, 2.6));
      let h = fbm(x / 220, z / 220, seed, 4, 2.1, 0.5) * 46 * islandMask;
      // volcano cone near center with crater dip
      const dv = Math.sqrt((x - 40) * (x - 40) + (z + 60) * (z + 60));
      if (dv < 240) {
        const cone = (1 - dv / 240);
        h += cone * cone * 85;
        if (dv < 42) h -= (1 - dv / 42) * 34;             // crater
      }
      h -= 7;                                             // sea floor below 0 at edges
      return h;
    };
  }
  if (mapId === "ashgrid") {
    return (x, z) => {
      let h = fbm(x / 340, z / 340, seed, 3, 2.0, 0.5) * 9 + 2;
      h += fbm(x / 40, z / 40, seed + 7, 2, 2.0, 0.5) * 1.6;   // rubble roughness
      // Measured relief across the full 1600 m span was 29.9 m at a mean 0.12 m per
      // 7.27 m heightfield quad — a 1.7% grade, the flattest map in the game and the
      // one with the most open ground beyond cover range. Crossing it broke no line
      // of sight anywhere. A ridged octave adds berms AND gullies at a ~28 m
      // wavelength; +/-2.5 m fully hides a standing 1.8 m capsule. The MEAN (~0.25)
      // is subtracted deliberately — without that this raises the whole map ~1.25 m,
      // and ASHGRID ONLY for the same reason: every waterline guard in this file
      // (hut() stilts, town() minH, the tower guards, randomGroundPos, the minimap
      // water test) is calibrated against the coastline of the two WATER maps.
      const rg = 0.5 - Math.abs(fbm(x / 28, z / 28, seed + 9, 2, 2, 0.5) - 0.5);
      h += (rg - 0.25) * 10;
      // gentle bowl so downtown reads as the low arena
      const d = Math.sqrt(x * x + z * z) / HALF;
      h += d * d * 14;
      return h;
    };
  }
  if (mapId === "deepwood") {
    return (x, z) => {
      let h = fbm(x / 260, z / 260, seed, 5, 2.05, 0.52) * 58 + 4;
      // river: carve along a sine path running west→east
      const rz = Math.sin(x / 210) * 130 + 40;
      const dr = Math.abs(z - rz);
      if (dr < 46) h -= (1 - dr / 46) * (h + 3.5);        // cut to below water
      // lake in the south
      const dl = Math.sqrt((x + 260) * (x + 260) + (z - 430) * (z - 430));
      if (dl < 150) h -= (1 - dl / 150) * (h + 4);
      return h;
    };
  }
  // fallback: gentle plains
  return (x, z) => 1 + fbm(x / 200, z / 200, seed, 2, 2, 0.5) * 2;
}

// ═══════════════════════════════════════════════════════════════════════════
// C-PAD: TERRAIN GROUND TRUTH (Wave 6, lane 6A)
// ═══════════════════════════════════════════════════════════════════════════
// The ground used to be an analytic function (mkHeightFn) that gameplay read directly while the screen drew a LINEAR interpolation of it
// sampled on per-chunk lattices (the physics floor and the drawn floor differed by up to 0.04 m, 0.28 m before the Wave-5 skirt fix), and the
// terrain mesh was built BEFORE any building existed, so every house, hut and tower was dropped on whatever slope was there (86-94 % of
// houses and 98-100 % of towers had a base edge more than 10 cm off the ground, towers up to 6 m).
//
// Now ONE function is the ground everywhere. TerrainField holds the analytic base plus the pads and road corridors the generators register,
// and `bake()` evaluates all of it once on the 609 x 609 lattice that the near-ring terrain chunks draw (2.63 m pitch; the far chunks draw
// every second node). `at(x, z)` is TRIANGLE-EXACT on that lattice with the diagonal three's PlaneGeometry uses, so physics, loot, bots,
// props, roads and the drawn surface are the same numbers (what Unreal calls collision mip 0 and Unity's TerrainCollider "matches the
// geometry of the Terrain").
//
//   registerPad(shape, height, falloffM)    shape = { x0, x1, z0, z1 } (a rectangle) or { poly: [[x, z], ...] } or [[x, z], ...]
//        a FLAT area at `height` under the shape - a rectangle grown out to the lattice nodes of every cell it touches (so each of those cells is
//        exactly level; a polygon is grown by one pitch) - then a smoothstep falloff to the natural ground over `falloffM` metres (3 on level
//        ground; 12 is the working maximum: the falloff slope is 1.5 x cut/fill / falloffM, so pick it from the cut: buildMap's groundPad() uses
//        2.5 + 2.2 x cut). Pads win over corridors, and a pad's own core is exact (the other pads' weights are raised to the 32nd power, so a
//        neighbour's falloff at 70 % moves a core by 0.001 % of the height difference). Two cores that share a lattice node must share a level:
//        groundPad() joins the later one to the earlier.
//   registerCorridor(polyline, width, opts) a road: the cross-slope is removed across `width` (+ one lattice pitch) and the centreline follows
//        a SMOOTHED profile of the natural ground (+-16 m moving average, at most 2.5 m from it), then a falloff that grows with the lateral
//        cut (4-12 m, per vertex). One nearest segment per corridor decides at a point.
//   live(x, z)        base + everything registered so far (generation time: lets a generator read the ground its neighbours already shaped)
//   bake()            freeze into the Float32 lattice; from then on at(x, z) is the ground
// Everything is deterministic: pads come from the seeded layout only and the bake is plain IEEE arithmetic (+, -, *, /, sqrt), the same on
// every client.
// 7 = the parity release (P1 + P2 + P3 on top of Wave 8; measured against the version-6 snapshot e10b9836: genversion says the colliders, props,
//     loot points and settled items moved on all 9 builds of 3 maps x seeds 1 / 7 / 1234 and the ground heights on 8 of them, e.g. Isla Viva s1
//     33,901 -> 34,493 colliders, Savanna s1 67,186 -> 69,425, Deepwood s1 28,762 -> 31,962). What changed, from the lanes' commits: rotation cover
//     between the POIs on all three maps incl. Isla Viva (towngen.rotationCover: rock outcrops, ruined walls, wrecks, with colliders); POI identity
//     (Savanna's Container Yard container lots, the Old Mall department store, Deepwood's Logging Camp woodyards with log piles); the link roads
//     string-pulled and filleted (the road grade moves the ground); ground launch portals (LC-51), Deepwood's fire lookout (LC-90), the sky islands'
//     rocks and braziers (LC-73); in the seeded loot: POI loot tiers and one hot zone per match, the three new guns (DMR, LMG, burst rifle) in the
//     floor / chest lists, frag and smoke grenade weights on, the medium-ammo / sniper rebalance; and in the match's seeded loot stream supply drops
//     (crates by storm phase) and death piles (a dead man's whole bag on one spot). A version-6 client builds a different world from the same seed.
export const MAP_GEN_VERSION = 14;                  // see map.genVersion (14 = W10 furniture: homes thinned (~38 pieces, was ~54), bedroom doorway chair, baths without bookcases, home loot lanes - housegen + loot points moved; 13 = r6 ground: the town ground, yards, crop fields, pool decks, paint and road ribbons drawn ON the walk height (ground + 2 cm, conformed to the lattice, no stacked surfaces, no curb skirts; crop fields laid on lattice cells), drawnGroundAt for the kit and the cars (cars fitted to the drawn ground, a car that cannot rest on it is not placed); 12 = R5 cars return: realistic CC-BY cars at the WORLD_CARS spots (colliders, loot clearance incl. cars, cover cars replace cover walls); 11 = R5: toy cars removed (WORLD_CARS off, cover walls), solid fences built on the final ground + paddock gates + solid yard dressing, compound gates moved off blockers, loot clearance pass; 10 = Wave 10 round 3 (lane R3A): interiors II - shops' aisle rows by area + a checkout line, store / warehouse racks, stock and pallet stacks, cubicle partitions, sized conference tables, cover in every office / meeting room / lobby / corridor, pitched roofs on the homes outside a downtown core + porches - housegen VERSION 8; 9 = Wave 10 round 1 (lane R1A): homes 10 x 10 m and up, ~45 % two-storey, room programme, furniture x1.15, area quota, kitchens / baths, fewer sheds, loot by home room area - towngen VERSION 5, housegen VERSION 7; 8 = Wave 9 (round 1, lane R1A): door leaves on the furnished houses - new slab colliders, furniture and loot moved off the swings, housegen VERSION 6, the doors' start state; 7 = the parity release P1-P3, above; 6 = Wave 8: every enterable town / compound building on all three maps is a furnished housegen.js house - its walls, floors, roofs, furniture and colliders; 5 = Wave 7b: Isla Viva's resort towns, docks village and crater-rim village, Deepwood's lodge villages and mill-and-bridge compound; Savanna's world is identical to 4; 4 = Wave 7 completion: Savanna's polished city - taller downtown, parcel palettes, richer compounds, landmarks, merged street dressing; 3 = Wave 7: Savanna's towns; 2 = Wave 6 layout; an old client has no export and counts as 1)
/** WORLD_CARS - THE switch for every car in the world (owner, 2026-12-01: "remove toy cars ... if not [better models], no cars should be in the game").
 *  false (the shipped value): no car is drawn, collided or downloaded on any map, mode or graphics tier - neither the roadside wrecks (assets/props/car.glb:
 *  parking lots, compound yards, Savanna's motor pool, the wild scatter, the rotation-cover wrecks) nor the Kenney Car Kit parked in the town streets
 *  (assets/props/cars/*.glb + palette_car.png, towngen streetProps). The placement code and the asset files stay, so better car models can drop in later:
 *  set this to true and every car comes back exactly where it was. Each car is still PLACED as data (its anchor is drawn from the same streams, and the loot /
 *  portal / yard-dressing tests that keep clear of it still see it), so the rest of the world - every other prop, loot point and building - is unchanged;
 *  the cars are dropped from the lists just before anything is drawn or collided ("cars off", above finalizeProps). A rotation-cover car (the wrecks the cover
 *  pass put in the open between POIs, gameplay cover) is replaced by a ruined wall of the cover pass's own kind at the same spot (CAR_COVER_WALL). Parked
 *  street cars and the decorative wrecks are just removed.
 *  r5/cars (owner 2026-12-07: "yes credit line is fine, bring the cars back"): TRUE again, with the realistic CC-BY car set (assets/props/cars_cc/, credited in
 *  CREDITS.md) instead of the toys: every car is placed where it was (the same anchors), but is drawn by runtime/3d/royale/cars.js (one BatchedMesh, near / far
 *  / lod2 by distance) and collided by its model's baked body + cabin boxes (prop_colliders.json `cars`, carBoxes below). The Kenney kit cars of the streets
 *  become the matching realistic model (KIT_MODELS), the wild scatter and most rotation-cover cars become wrecks, and a car that would block a door, a gate,
 *  a stair, a portal or sit in a fence / another solid is left out (the car section above the collider hash). Neither car.glb nor the Kenney car kit is
 *  downloaded any more. Harness: _harness/carscheck.py (cars on: collider per car, keep-out, nav, budget; --plant no-collider / doorway FAIL). */
export const WORLD_CARS = true;
/** the ruined wall a rotation-cover car becomes with WORLD_CARS off: as long as the car (4.4 m), the cover pass's wall thickness, a car's roof height + a little */
const CAR_COVER_WALL = Object.freeze({ w: 4.4, h: 1.4, d: 0.5 });
// ── r5/cars: WHAT each car is (model, paint, collider boxes, footprint) - pure functions of the anchor and the baked table, so every client builds the
// same world whether or not runtime/3d/royale/cars.js (the drawing) or assets/props/cars_cc/cars.glb loaded. See cars.js and the car section above the collider hash.
export const CAR_IDS = ["sedan", "wagon", "hatchback", "compact", "minivan", "offroad", "pickup", "suv", "police", "taxi", "postvan", "utility", "wreck1", "wreck2"];
/** the models whose body texels are the paint mask (atlas ORM red): tinted per instance. The rest keep their own colours (black SUV, liveries, rust). */
export const PAINTABLE = new Set(["sedan", "wagon", "hatchback", "compact", "minivan", "offroad", "pickup"]);
/** the Kenney kit type towngen parks in a street -> the realistic models that stand in for it (picked by carHash) */
export const KIT_MODELS = {
  "cars/sedan": ["sedan", "wagon", "compact"], "cars/suv": ["suv", "offroad"], "cars/hatchback-sports": ["hatchback"], "cars/taxi": ["taxi"],
  "cars/van": ["minivan", "postvan"], "cars/police": ["police"], "cars/truck": ["pickup", "utility"], "cars/delivery": ["postvan"],
};
/** the other sets (maps.js tags each placed car with `cset`) */
const SET_MODELS = {
  lot: ["sedan", "sedan", "wagon", "hatchback", "compact", "minivan", "offroad", "pickup", "suv"],     // a parking lot, a compound yard: everyday cars
  pool: ["pickup", "utility", "offroad", "postvan", "police", "suv"],                                    // Savanna's motor pool: service vehicles
  wild: ["wreck1", "wreck2"],                                                                            // the wild scatter (ruins, outskirts): wrecks
  coverIntact: ["sedan", "wagon", "hatchback", "compact", "pickup", "minivan", "offroad"],               // a rotation-cover car that is not a wreck: abandoned
};
const THEME_NO = { isla_viva: ["police", "taxi", "postvan", "utility"], deepwood: ["police", "taxi", "postvan"] };
/** muted paints (sRGB hex, weight): towngen.js CAR_TINTS (the city theme's parked-car paints), used for every paintable car without a kit tint */
export const CAR_TINTS = [[0xf0f0ee, 3], [0xc7cbd0, 4], [0x8c929a, 3], [0x3a3e44, 4], [0x1e2227, 3], [0x1f3553, 2], [0x5a2029, 2], [0x4b583b, 2], [0xb7a27b, 2], [0x68808f, 2], [0x7c2f26, 1.2], [0x9a6a3c, 1]];
/** a rotation-cover car that is not a wreck is abandoned: its paint is dulled toward dust */
const DUST = 0xa39a8a, DUST_K = 0.35;
/** the share of rotation-cover cars that are wrecks (the rest are abandoned intact cars) */
const COVER_WRECK = 0.6;

/** a deterministic 0..1 hash of an anchor (cm resolution) and a salt */
export function carHash(x, z, salt) {
  let h = (Math.imul(Math.round(x * 100), 73856093) ^ Math.imul(Math.round(z * 100), 19349663) ^ Math.imul(salt | 0, 83492791)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h = Math.imul(h ^ (h >>> 16), 0x45d9f3b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
const pick = (list, u) => list[Math.min(list.length - 1, Math.floor(u * list.length))];
function wpick(list, u) { let t = 0; for (const q of list) t += q[1]; let a = u * t; for (const q of list) { a -= q[1]; if (a < 0) return q[0]; } return list[list.length - 1][0]; }
function mixHex(a, b, k) {
  const ch = (v, s) => (v >> s) & 255, m = (s) => Math.round(ch(a, s) * (1 - k) + ch(b, s) * k);
  return (m(16) << 16) | (m(8) << 8) | m(0);
}
/** the model id and paint (sRGB hex or null) of a placed car: set = kit | lot | pool | wild | cover; kitType = the Kenney type of a kit car; tint = a kit car's paint */
export function assignCar(mapId, set, x, z, kitType, tint) {
  const no = THEME_NO[mapId] || [];
  const ok = (l) => { const f = l.filter((m) => no.indexOf(m) < 0); return f.length ? f : l; };
  let model, dusty = false;
  if (set === "kit") model = pick(ok(KIT_MODELS[kitType] || SET_MODELS.lot), carHash(x, z, 1));
  else if (set === "wild") model = pick(SET_MODELS.wild, carHash(x, z, 1));
  else if (set === "cover") {
    if (carHash(x, z, 3) < COVER_WRECK) model = pick(SET_MODELS.wild, carHash(x, z, 1));
    else { model = pick(ok(SET_MODELS.coverIntact), carHash(x, z, 1)); dusty = true; }
  } else model = pick(ok(set === "pool" ? SET_MODELS.pool : SET_MODELS.lot), carHash(x, z, 1));
  let paint = null;
  if (PAINTABLE.has(model)) {
    paint = tint != null ? tint : wpick(CAR_TINTS, carHash(x, z, 2));
    if (dusty) paint = mixHex(paint, DUST, DUST_K);
  }
  return { model, paint };
}

/** The collider boxes of one car: [minX, maxX, minY, maxY, minZ, maxZ] each. `parts` = the model's baked rects (prop_colliders.json cars[model].parts: {c, h,
 *  top} at scale 1, relative to the anchor, y = 0 at the drawn base); it = {x, y, z, ry, tx, tz} (tx / tz = the ground plane maps.js settled it on). A quarter-turned
 *  rect is ONE exact box; a yawed one a grid of cells (<= CAR_CELL a side, each the axis-aligned box of its cell; maps.js pushPropColliders chains a yawed
 *  prop the same way along its long side only). Each box spans its part's lowest .. highest point under the ground tilt, and is grown on its downhill side by the tilt's lean at
 *  the part's top (a car laid on an 8-degree plane leans its roof ~0.25 m over its wheels: the boxes stay axis-aligned and upright, so they take the lean in). */
const CAR_CELL = 0.9;
export function carBoxes(parts, it) {
  const out = [], ry = it.ry || 0;
  let c = Math.cos(ry), sn = Math.sin(ry);
  if (Math.abs(sn) < 1e-9) sn = 0;
  if (Math.abs(c) < 1e-9) c = 0;
  const tx = it.tx || 0, tz = it.tz || 0;
  const yLo = (ox, oz, ex, ez) => it.y + tx * ox + tz * oz - Math.abs(tx) * ex - Math.abs(tz) * ez;
  const yHi = (ox, oz, ex, ez, top) => it.y + top + tx * ox + tz * oz + Math.abs(tx) * ex + Math.abs(tz) * ez;
  for (const p of parts) {
    // (the lean: a point h over the base moves by (-tx h, -tz h) when the car is laid on its plane, so the box reaches that way by the lean at its top)
    const hx = p.h[0], hz = p.h[1], top = p.top, x0 = Math.max(0, tx) * top, x1 = Math.max(0, -tx) * top, z0 = Math.max(0, tz) * top, z1 = Math.max(0, -tz) * top;
    const wx = it.x + p.c[0] * c + p.c[1] * sn, wz = it.z - p.c[0] * sn + p.c[1] * c;
    if (sn === 0 || c === 0) {
      const ex = Math.abs(c) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(c) * hz, ox = wx - it.x, oz = wz - it.z;
      out.push([wx - ex - x0, wx + ex + x1, yLo(ox, oz, ex, ez), yHi(ox, oz, ex, ez, top), wz - ez - z0, wz + ez + z1]);
      continue;
    }
    // a yawed rect: a grid of cells <= CAR_CELL on a side (<= 8 along, <= 4 across), each cell the axis-aligned box of that cell - the boxes reach past the
    // drawn body by a fraction of a cell at most (carscheck: overhang <= 0.5 m), where one box per slice across the whole width reached 1.5 m past a yawed wreck
    const nx = Math.min(8, Math.max(1, Math.ceil(hx * 2 / CAR_CELL))), nz = Math.min(8, Math.max(1, Math.ceil(hz * 2 / CAR_CELL))), sx = hx / nx, sz = hz / nz;
    const ax = Math.abs(c) * sx + Math.abs(sn) * sz, az = Math.abs(sn) * sx + Math.abs(c) * sz;
    for (let a = 0; a < nx; a++) for (let k = 0; k < nz; k++) {
      const u = -hx + (a + 0.5) * 2 * sx, w = -hz + (k + 0.5) * 2 * sz;
      // (the cell centre: (u, w) in the part's frame, rotated by ry exactly as the part centre is: local x -> (c, -sn), local z -> (sn, c))
      const bx = wx + u * c + w * sn, bz = wz - u * sn + w * c;
      out.push([bx - ax - x0, bx + ax + x1, yLo(bx - it.x, bz - it.z, ax, az), yHi(bx - it.x, bz - it.z, ax, az, top), bz - az - z0, bz + az + z1]);
    }
  }
  return out;
}
/** the car's drawn footprint as an oriented rectangle: centre, half extents along its own x / z, yaw (the body part: the whole footprint) */
export function carFootprint(tab, it) {
  const b = tab.parts[0], ry = it.ry || 0, c = Math.cos(ry), sn = Math.sin(ry);
  return { x: it.x + b.c[0] * c + b.c[1] * sn, z: it.z - b.c[0] * sn + b.c[1] * c, hx: b.h[0], hz: b.h[1], c, sn };
}
/** distance from (x, z) to an oriented footprint (0 inside) */
export function footDist(f, x, z) {
  const dx = x - f.x, dz = z - f.z, u = dx * f.c - dz * f.sn, w = dx * f.sn + dz * f.c;     // (into the car's frame: the inverse of the yaw)
  const ex = Math.max(Math.abs(u) - f.hx, 0), ez = Math.max(Math.abs(w) - f.hz, 0);
  return Math.hypot(ex, ez);
}

const FALLBACK_GEN_VERSION = { ashgrid: 2, isla_viva: 4, deepwood: 4 };   // the generator version of the layout a page plays when towngen.js / citykit.js do not load (see prepareCity): Savanna's Wave-6 layout is 2; Isla Viva's and Deepwood's pre-7b worlds are 4 (their maps were identical in 2, 3 and 4, only the loot settled differently from 3)
/** (W10 R1A) the factor maps.js bakes a house kit piece's GLB vertices by (buildHouseFurniture): the GLB is in the kit's NATIVE units, so a piece is drawn at its
 *  type's scale - citykit's indexed manifest keeps the raw suggested_scale as `.scale` - x the entry's scale (housegen FURN_K): the size of its collider.
 *  Exported for _harness/p23/homes.mjs (w10_homes 'scale' row), which measures the drawn box through these two functions. */
export function kitTypeDrawScale(manifest, type) {
  const T = manifest && manifest.types && manifest.types[type];
  return T && T.scale > 0 ? T.scale : 1;
}
export function kitDrawScale(typeScale, entryScale) { return (typeScale > 0 ? typeScale : 1) * (entryScale > 0 ? entryScale : 1); }
export const LAT_CELLS = 608;                       // 8 chunks x 76 near-LOD cells (see CHUNKS / NEAR_SEG in buildMap)
export const LAT_N = LAT_CELLS + 1;                 // 609 nodes per side
export const LAT_PITCH = SIZE / LAT_CELLS;          // 2.6316 m
const PAD_MARGIN = LAT_PITCH + 0.01;                // a footprint point's lattice cell has all four corners within one pitch of it
const PAD_HASH = 32;                                // metres per spatial-hash cell
const CORR_STEP = 4;                                // metres between profile samples along a corridor
export class TerrainField {
  constructor(baseFn, size) {
    this.base = baseFn;
    this.size = size || SIZE; this.half = this.size / 2;
    this.pads = [];                                 // { x0, x1, z0, z1, poly, h, fo, bb } in registration order
    this.segs = [];                                 // corridor segments { ax, az, bx, bz, ha, hb, hw, fo }
    this.corridors = 0;
    this._ph = new Map(); this._sh = new Map();    // spatial hashes: cell key -> [pad | seg]
    this.lat = null;
  }
  /** lattice node position (metres) of index k along either axis */
  static node(k) { return (k * SIZE) / LAT_CELLS - SIZE / 2; }
  /** the rectangle grown outward to the nearest lattice nodes (the nodes of every cell the rectangle touches) */
  static snapRect(x0, x1, z0, z1) {
    const k = LAT_CELLS / SIZE, lo = (v) => Math.max(0, Math.floor((v + 800) * k - 1e-9)), hi = (v) => Math.min(LAT_CELLS, Math.ceil((v + 800) * k + 1e-9));
    return { x0: TerrainField.node(lo(x0)), x1: TerrainField.node(hi(x1)), z0: TerrainField.node(lo(z0)), z1: TerrainField.node(hi(z1)) };
  }
  _bucket(map, bb, item) {
    const c = PAD_HASH, kx0 = Math.floor(bb[0] / c), kx1 = Math.floor(bb[1] / c), kz0 = Math.floor(bb[2] / c), kz1 = Math.floor(bb[3] / c);
    for (let kx = kx0; kx <= kx1; kx++) for (let kz = kz0; kz <= kz1; kz++) {
      const k = (kx + 512) * 1024 + (kz + 512);
      const l = map.get(k);
      if (l) l.push(item); else map.set(k, [item]);
    }
  }
  /** Flatten the ground under `shape` to `height`; returns the height as stored (rounded to float32, so a caller that builds on it
   *  agrees with the lattice to the last bit). */
  registerPad(shape, height, falloffM) {
    const fo = Math.max(1, +falloffM || 3), h = Math.fround(height);
    const pad = { x0: 0, x1: 0, z0: 0, z1: 0, poly: null, h, fo, bb: null, id: this.pads.length };
    const pts = Array.isArray(shape) ? shape : shape.poly || null;
    if (pts) {
      pad.poly = pts.map((p) => [p[0], p[1]]);
      let a = 1e9, b = -1e9, c = 1e9, d = -1e9;
      for (const p of pad.poly) { if (p[0] < a) a = p[0]; if (p[0] > b) b = p[0]; if (p[1] < c) c = p[1]; if (p[1] > d) d = p[1]; }
      pad.x0 = a; pad.x1 = b; pad.z0 = c; pad.z1 = d;
    } else {
      // a rectangle's flat core is the footprint SNAPPED OUT to the lattice nodes (every cell that touches the footprint is level, no more):
      // on average 1.3 m beyond the footprint instead of a full pitch, so two buildings 5 m apart no longer fight over the same nodes
      const s = TerrainField.snapRect(shape.x0, shape.x1, shape.z0, shape.z1);
      pad.x0 = s.x0; pad.x1 = s.x1; pad.z0 = s.z0; pad.z1 = s.z1;
    }
    const r = PAD_MARGIN + fo;
    pad.bb = [pad.x0 - r, pad.x1 + r, pad.z0 - r, pad.z1 + r];
    this.pads.push(pad);
    this._bucket(this._ph, pad.bb, pad);
    return h;
  }
  /** the natural ground along a polyline, resampled every CORR_STEP m: [{ x, z, s, b, p }] with b the base height and p the smoothed
   *  profile (a +-16 m moving average, never more than 2.5 m from b). Pure: reads only the analytic base. */
  profile(poly) {
    const out = [];
    let run = 0;
    for (let i = 0; i + 1 < poly.length; i++) {
      const ax = poly[i][0], az = poly[i][1], bx = poly[i + 1][0], bz = poly[i + 1][1];
      const L = Math.sqrt((bx - ax) * (bx - ax) + (bz - az) * (bz - az)), n = Math.max(1, Math.ceil(L / CORR_STEP - 1e-9));
      for (let k = i === 0 ? 0 : 1; k <= n; k++) { const t = k / n; out.push({ x: ax + (bx - ax) * t, z: az + (bz - az) * t, s: run + L * t, b: 0, p: 0 }); }
      run += L;
    }
    for (const q of out) q.b = this.base(q.x, q.z);
    const W = 4;
    for (let i = 0; i < out.length; i++) {
      let s = 0, n = 0;
      for (let j = Math.max(0, i - W); j <= Math.min(out.length - 1, i + W); j++) { s += out[j].b; n++; }
      const m = s / n, b = out[i].b;
      out[i].p = Math.abs(m - b) > 2.5 ? b + Math.sign(m - b) * 2.5 : m;
    }
    return out;
  }
  /** Flatten a road across `width` along `polyline` ([[x, z], ...], world metres). `profile` (optional) = the points profile() returned,
   *  to register only part of it (the dry sections). */
  registerCorridor(polyline, width, opts) {
    opts = opts || {};
    const prof = opts.profile || this.profile(polyline);
    if (prof.length < 2) return 0;
    const hw = width / 2, off = hw + PAD_MARGIN;
    // the falloff follows the cut the flat road bed asks for: the natural ground at the edge of the core (both sides, every sample) against the
    // profile height. 4 m on level ground, +2.4 m per metre of departure beyond 0.5 m, 12 m at most; smoothed (max over +-2 samples) and
    // interpolated along each segment, so the nearest-segment switch at a joint never jumps.
    const n = prof.length, fv = new Array(n);
    for (let i = 0; i < n; i++) {
      const a = prof[Math.max(0, i - 1)], b = prof[Math.min(n - 1, i + 1)];
      let dx = b.x - a.x, dz = b.z - a.z; const L = Math.sqrt(dx * dx + dz * dz) || 1; dx /= L; dz /= L;
      let dev = 0;
      for (const sd of [-1, 1]) dev = Math.max(dev, Math.abs(this.base(prof[i].x - dz * off * sd, prof[i].z + dx * off * sd) - prof[i].p));
      fv[i] = Math.min(12, Math.max(opts.falloff || 4, (opts.falloff || 4) + 2.4 * Math.max(0, dev - 0.5)));
    }
    const fs = fv.map((v, i) => { let m = v; for (let k = Math.max(0, i - 2); k <= Math.min(n - 1, i + 2); k++) if (fv[k] > m) m = fv[k]; return m; });
    for (let i = 0; i + 1 < n; i++) {
      const A = prof[i], B = prof[i + 1], r = off + Math.max(fs[i], fs[i + 1]);
      const sg = { ax: A.x, az: A.z, bx: B.x, bz: B.z, ha: Math.fround(A.p), hb: Math.fround(B.p), hw, fa: fs[i], fb: fs[i + 1], cid: this.corridors };
      this.segs.push(sg);
      this._bucket(this._sh, [Math.min(A.x, B.x) - r, Math.max(A.x, B.x) + r, Math.min(A.z, B.z) - r, Math.max(A.z, B.z) + r], sg);
    }
    this.corridors++;
    return prof.length - 1;
  }
  /** base + corridors + pads registered so far */
  live(x, z) {
    let h = this.base(x, z);
    const key = (Math.floor(x / PAD_HASH) + 512) * 1024 + (Math.floor(z / PAD_HASH) + 512);
    const sl = this._sh.get(key);
    if (sl !== undefined) {
      // ONE segment per corridor decides: the nearest (a corridor's segments are consecutive in the cell list). Averaging every segment inside
      // the core instead blurred the profile by a different amount at every offset from the centreline and put a 0.25 m dip across the road.
      let sw = 0, swh = 0, mw = 0, cid = -1, bd2 = 1e18, bt = 0, bs = null;
      for (let i = 0; i <= sl.length; i++) {
        const s = i < sl.length ? sl[i] : null;
        if (s === null || s.cid !== cid) {
          if (bs !== null) {
            let d = Math.sqrt(bd2) - (bs.hw + PAD_MARGIN);
            const fo = bs.fa + (bs.fb - bs.fa) * bt;
            if (d < fo) {
              if (d < 0) d = 0;
              const u = 1 - d / fo, w = u * u * (3 - 2 * u), w2 = w * w, w4 = w2 * w2, w8 = w4 * w4, w16 = w8 * w8, w32 = w16 * w16;
              sw += w32; swh += w32 * (bs.ha + (bs.hb - bs.ha) * bt);
              if (w > mw) mw = w;
            }
          }
          if (s === null) break;
          cid = s.cid; bd2 = 1e18; bs = null;
        }
        const dx = s.bx - s.ax, dz = s.bz - s.az, L2 = dx * dx + dz * dz;
        let t = L2 > 0 ? ((x - s.ax) * dx + (z - s.az) * dz) / L2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = x - (s.ax + dx * t), ez = z - (s.az + dz * t), d2 = ex * ex + ez * ez;
        if (d2 < bd2) { bd2 = d2; bt = t; bs = s; }
      }
      if (mw > 0 && sw > 0) h += (swh / sw - h) * mw;
    }
    const pl = this._ph.get(key);
    if (pl !== undefined) {
      let sw = 0, swh = 0, mw = 0, cw = 0, cwh = 0;          // cw / cwh: the pads whose flat CORE holds this point (they alone decide it)
      for (let i = 0; i < pl.length; i++) {
        const p = pl[i];
        let d;
        if (p.poly === null) {
          const ex = x < p.x0 ? p.x0 - x : x > p.x1 ? x - p.x1 : 0;
          const ez = z < p.z0 ? p.z0 - z : z > p.z1 ? z - p.z1 : 0;
          d = Math.sqrt(ex * ex + ez * ez);
        } else d = TerrainField._polyDist(p.poly, x, z) - PAD_MARGIN;
        if (d >= p.fo) continue;
        if (d <= 0) { cw += 1; cwh += p.h; continue; }
        const u = 1 - d / p.fo, w = u * u * (3 - 2 * u), w2 = w * w, w4 = w2 * w2, w8 = w4 * w4, w16 = w8 * w8, w32 = w16 * w16;
        sw += w32; swh += w32 * p.h;
        if (w > mw) mw = w;
      }
      // inside a flat core ONLY the cores count: a neighbour's wide falloff (up to 12 m) would still pull a core by 0.01-0.03 m through the
      // 32nd-power blend (two huts 12 m apart on a 3 m step), and a footprint must be level to 0.02 m
      if (cw > 0) h += (cwh / cw - h);
      else if (mw > 0 && sw > 0) h += (swh / sw - h) * mw;
    }
    return h;
  }
  /** GENERATION-TIME ground: `live` sampled on the lattice nodes and interpolated exactly the way at() will, so a generator that reads the ground
   *  here sees what the baked ground will hold at that spot (a pad's falloff is a steep smoothstep, and its straight lattice interpolation
   *  differs from the smooth curve by up to 0.5 m, which hung every lamp post on a falloff slope in the air). Exact wherever no pad or
   *  corridor is registered afterwards. */
  liveLat(x, z) {
    let fx = (x + 800) * (LAT_CELLS / SIZE), fz = (z + 800) * (LAT_CELLS / SIZE);
    fx = fx < 0 ? 0 : fx > LAT_CELLS ? LAT_CELLS : fx; fz = fz < 0 ? 0 : fz > LAT_CELLS ? LAT_CELLS : fz;
    let ix = fx | 0, iz = fz | 0;
    if (ix >= LAT_CELLS) ix = LAT_CELLS - 1;
    if (iz >= LAT_CELLS) iz = LAT_CELLS - 1;
    const u = fx - ix, v = fz - iz;
    const x0 = TerrainField.node(ix), x1 = TerrainField.node(ix + 1), z0 = TerrainField.node(iz), z1 = TerrainField.node(iz + 1);
    if (u + v <= 1) {
      const h00 = Math.fround(this.live(x0, z0));
      return h00 + u * (Math.fround(this.live(x1, z0)) - h00) + v * (Math.fround(this.live(x0, z1)) - h00);
    }
    const h11 = Math.fround(this.live(x1, z1));
    return h11 + (1 - u) * (Math.fround(this.live(x0, z1)) - h11) + (1 - v) * (Math.fround(this.live(x1, z0)) - h11);
  }
  /** The earliest registered pad whose flat core shares a lattice node with the core of a footprint [x0, x1] x [z0, z1] ({ pad, same } with
   *  same = the cores are identical; `all` = every pad touched), or null. Two buildings that close can only both stand on exactly level ground if they share one level. */
  overlapPad(x0, x1, z0, z1) {
    const c = PAD_HASH, s = TerrainField.snapRect(x0, x1, z0, z1);
    let best = null;
    const all = [];
    for (let kx = Math.floor((s.x0 - 1) / c); kx <= Math.floor((s.x1 + 1) / c); kx++) for (let kz = Math.floor((s.z0 - 1) / c); kz <= Math.floor((s.z1 + 1) / c); kz++) {
      const l = this._ph.get((kx + 512) * 1024 + (kz + 512));
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const p = l[i];
        if (p.poly === null && s.x0 <= p.x1 && p.x0 <= s.x1 && s.z0 <= p.z1 && p.z0 <= s.z1) {       // the flat cores share a node
          if (all.indexOf(p) < 0) all.push(p);
          if (best === null || p.id < best.id) best = p;
        }
      }
    }
    return best === null ? null : { pad: best, all, same: best.x0 === s.x0 && best.x1 === s.x1 && best.z0 === s.z0 && best.z1 === s.z1 };
  }
  /** distance from (x, z) to the polygon: 0 inside, else to the nearest edge */
  static _polyDist(poly, x, z) {
    let inside = false, best = 1e18;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], az = poly[j][1], bx = poly[i][0], bz = poly[i][1];
      if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
      const dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz;
      let t = L2 > 0 ? ((x - ax) * dx + (z - az) * dz) / L2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - (ax + dx * t), ez = z - (az + dz * t), d2 = ex * ex + ez * ez;
      if (d2 < best) best = d2;
    }
    return inside ? 0 : Math.sqrt(best);
  }
  /** evaluate everything on the lattice (Float32). After this at() is the ground. */
  bake() {
    const L = new Float32Array(LAT_N * LAT_N);
    for (let iz = 0; iz < LAT_N; iz++) {
      const z = TerrainField.node(iz);
      for (let ix = 0; ix < LAT_N; ix++) L[iz * LAT_N + ix] = this.live(TerrainField.node(ix), z);
    }
    this.lat = L;
    return L;
  }
  /** Triangle-exact ground height: the lattice cell (ix, iz) is two triangles split along the diagonal (ix, iz+1)-(ix+1, iz) exactly as
   *  three's PlaneGeometry indexes them ((a, b, d) where u + v <= 1, then (b, c, d)); outside the lattice the edge value is held. */
  at(x, z) {
    const L = this.lat;
    let fx = (x + 800) * (LAT_CELLS / SIZE), fz = (z + 800) * (LAT_CELLS / SIZE);
    fx = fx < 0 ? 0 : fx > LAT_CELLS ? LAT_CELLS : fx; fz = fz < 0 ? 0 : fz > LAT_CELLS ? LAT_CELLS : fz;
    let ix = fx | 0, iz = fz | 0;
    if (ix >= LAT_CELLS) ix = LAT_CELLS - 1;
    if (iz >= LAT_CELLS) iz = LAT_CELLS - 1;
    const u = fx - ix, v = fz - iz, i = iz * LAT_N + ix;
    if (u + v <= 1) return L[i] + u * (L[i + 1] - L[i]) + v * (L[i + LAT_N] - L[i]);
    const h11 = L[i + LAT_N + 1];
    return h11 + (1 - u) * (L[i + LAT_N] - h11) + (1 - v) * (L[i + 1] - h11);
  }
}

// ── palette / biome coloring per map ────────────────────────────────────────
function colorAt(mapId, h, x, z, seed, out) {
  // `out` (optional) receives the colour and is returned - the clutter ring
  // recolours up to 1,400 tufts per rebuild. Same arithmetic as the old literal
  // returns, term for term.
  const o = out || [0, 0, 0];
  const n = fbm(x / 60, z / 60, seed + 51, 2, 2, 0.5);
  if (mapId === "isla_viva") {
    if (h < 0.4) return rgb(o, 0.93, 0.87, 0.64);                 // sand
    if (h < 2.2) return rgb(o, 0.90 - n * 0.1, 0.84, 0.58);
    if (h > 34) {                                                  // volcano rock (Wave 7b stage B: dark basalt with rust strata, darker toward the rim - was a pale grey that read as dust, not rock)
      const t = Math.min(1, (h - 34) / 30), band = 0.5 + 0.5 * Math.sin(h * 0.45 + n * 4.0);
      return rgb(o, 0.19 - 0.04 * t + band * 0.12 + n * 0.05, 0.16 - 0.035 * t + band * 0.05 + n * 0.04, 0.145 - 0.03 * t + band * 0.02 + n * 0.035);   // (linear: ~#776e6a basalt, rust bands to ~#9a7c6a)
    }
    return rgb(o, 0.18 + n * 0.15, 0.62 + n * 0.18, 0.28);        // lush grass
  }
  if (mapId === "ashgrid") {
    // SAVANNA split into a green west and an arid DESERT east — a GEOGRAPHIC zone
    // (guaranteed every seed) with an organic noisy boundary. Final Drop-style.
    const edge = fbm(x / 260, z / 260, seed + 61, 2, 2, 0.5) * 120;
    const desert = Math.max(0, Math.min(1, (x - 40 + edge) / 320));   // 1 = desert dunes (east)
    const m = fbm(x / 130, z / 130, seed + 77, 2, 2, 0.5);            // local green/gold patches
    if (h < 0.5) return rgb(o, 0.85, 0.74, 0.5);                      // sandy dry wash
    if (h > 28) return rgb(o, 0.55 + n * 0.08, 0.44, 0.31);           // sun-baked bluffs
    const g0 = 0.58 + n * 0.12, g1 = 0.70 + m * 0.20, g2 = 0.30 + n * 0.08;   // savanna grass (brighter, greener)
    const s0 = 0.90 + n * 0.07, s1 = 0.78 + n * 0.06, s2 = 0.50;           // desert sand (bright)
    return rgb(o, g0 + (s0 - g0) * desert, g1 + (s1 - g1) * desert, g2 + (s2 - g2) * desert);
  }
  if (mapId === "deepwood") {
    // FOREST with a distinct northern SNOW biome — a GEOGRAPHIC zone (guaranteed
    // every seed) with an organic noisy edge. Snow is intentionally bright bluish-white.
    const edge = fbm(x / 240, z / 240, seed + 91, 2, 2, 0.5) * 90;
    const snow = Math.max(0, Math.min(1, (-z - 100 + edge) / 260));   // 1 = deep snow (far north)
    let b0, b1, b2;
    if (h < 0.6) { b0 = 0.55; b1 = 0.5; b2 = 0.38; }                  // river mud
    else if (h > 44) { b0 = 0.5; b1 = 0.48; b2 = 0.45; }              // rocky tops
    else { b0 = 0.12 + n * 0.1; b1 = 0.4 + n * 0.14; b2 = 0.16; }    // deep green
    if (snow > 0.01) {
      const c0 = 0.90 + n * 0.06, c1 = 0.94 + n * 0.05, c2 = 0.98;   // snow (crisp bright white, faint blue)
      return rgb(o, b0 + (c0 - b0) * snow, b1 + (c1 - b1) * snow, b2 + (c2 - b2) * snow);
    }
    return rgb(o, b0, b1, b2);
  }
  return rgb(o, 0.5 + n * 0.1, 0.62, 0.42);
}
function rgb(o, r, g, b) { o[0] = r; o[1] = g; o[2] = b; return o; }
// W10 R2A repair: how much of the ground at (x, z) is GRASS (0..1) - the dense blade layer grows only here, never on a beach, a dry wash, desert sand,
// river mud, snow or bare rock (colorAt's own bands and zones, ramped over ~0.8 m of height so the edge of a lawn thins out instead of stopping)
function grassAt(mapId, h, x, z, seed) {
  const sm = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
  if (mapId === "isla_viva") return sm(2.2, 3.0, h) * (1 - sm(32.5, 34, h));                     // (sand < 2.2 m, volcano rock > 34 m)
  if (mapId === "ashgrid") {
    const edge = fbm(x / 260, z / 260, seed + 61, 2, 2, 0.5) * 120, desert = Math.max(0, Math.min(1, (x - 40 + edge) / 320));
    return sm(0.5, 1.3, h) * (1 - sm(26.5, 28, h)) * (1 - sm(0.8, 0.97, desert));               // (dry wash < 0.5 m, bluffs > 28 m, the open dunes of the desert east: its savanna-to-desert blend keeps dry grass)
  }
  if (mapId === "deepwood") {
    const edge = fbm(x / 240, z / 240, seed + 91, 2, 2, 0.5) * 90, snow = Math.max(0, Math.min(1, (-z - 100 + edge) / 260));
    return sm(0.6, 1.4, h) * (1 - sm(42.5, 44, h)) * (1 - sm(0.02, 0.25, snow));                // (river mud < 0.6 m, rocky tops > 44 m, the snow north)
  }
  return 1;
}

// ═══════════════════════════════════════════════════════════════════════════
/** Release the GPU resources the LAST map allocated.
 *  Match teardown was `group.clear()`, which detaches meshes but frees nothing:
 *  the 221x221 terrain plane (~2.1 MB of vertex data), every merged structure
 *  batch, the road mesh, the sky dome and its ShaderMaterial and a fresh cloud
 *  CanvasTexture were orphaned EVERY match — and ?v=65 made PLAY AGAIN the
 *  expected flow, so it compounds without ever passing through a reload.
 *
 *  Scoped deliberately: maps.js writes only into W.group("map"), while fx, loot,
 *  weapons and player own their own groups, so nothing pooled or shared lives
 *  under here. The one thing that DOES survive across matches is the procedural
 *  texture cache (_texCache, built once per page session on purpose) — those are
 *  excluded by identity, because disposing them would leave the next match
 *  rendering with dead GPU handles. */
/** C8 teardown contract: the map's per-match GPU objects (idempotent; see below). */
export function disposeMatch(W) { return disposeMapResources(W); }

/** C-WARM (Wave 4): maps.js creates NO objects after the map is built — the sky dome, its baked cloud
 *  texture and the birds are all in the scene when kernel.warmup runs — so there is nothing extra to
 *  warm. Exported so the orchestrator can call every module's warmObjects feature-detected. */
export function warmObjects(W) { return []; }

export function disposeMapResources(W) {
  if (W._terr) { W._terr.base.dispose(); if (W._terr.hi) W._terr.hi.dispose(); W._terr = null; }      // (2K SURFACES: one of the two is on the chunks, the other on nothing)
  // C-SKY handles belong to the map being torn down: never leave a consumer (STORMFX's storm tint)
  // holding the uniforms of a disposed dome between matches. Done before the idempotence guard.
  W.skyUniforms = null; W.skyDome = null;
  { const op = W.kernel && W.kernel.outputPass; if (op && op.uniforms && op.uniforms.lcGrade) op.uniforms.lcGrade.value.set(0, 0, 0, 0); }   // W10 R2A: the menu is untouched
  if (W._lcOwned) { for (const t of W._lcOwned) { try { t.dispose(); } catch (e) { /* gone */ } } W._lcOwned = null; LCU.uLcHgt.value = null; LCU.uLcAO.value = null; }
  if (W._treesHD) { try { W._treesHD.dispose(); } catch (e) { /* gone */ } } W._treesHD = W._treesTier = null;   // W10 gfx-trees (its textures stay: page-lifetime, see _texCache)
  gndDispose(W);
  const g = W._groups && W._groups.map;
  if (W._cityKit) { try { W._cityKit.dispose(); } catch (e) { /* already gone */ } W._cityKit = null; }   // WAVE 7: the instanced districts' matrix buffers, palette textures and proxies (a group traverse frees none of them)
  if (!g) return { geometries: 0, materials: 0, textures: 0 };
  // Idempotent per build (disposeMatch and the orchestrator's direct call may both
  // run in one teardown); buildMap re-arms it.
  if (g.userData.disposed) return { geometries: 0, materials: 0, textures: 0 };
  g.userData.disposed = true;
  const shared = new Set();
  for (const k in _texCache) {
    const v = _texCache[k];
    if (!v) continue;
    if (v.isTexture) shared.add(v);
    else { if (v.map) shared.add(v.map); if (v.normal) shared.add(v.normal); }
  }
  const seenG = new Set(), seenM = new Set(), seenT = new Set();
  let geometries = 0, materials = 0, textures = 0;
  g.traverse((o) => {
    // (Wave 8 fix round, lane K1) a BatchedMesh (the furnished houses' insides) owns its geometry AND two data textures (instance matrices, indirection): dispose() frees all three
    if (o.isBatchedMesh && o.geometry && !seenG.has(o.geometry)) { seenG.add(o.geometry); try { o.dispose(); } catch (e) { /* already gone */ } geometries++; textures += 2; }
    if (o.geometry && !seenG.has(o.geometry)) { seenG.add(o.geometry); o.geometry.dispose(); geometries++; }
    const mats = Array.isArray(o.material) ? o.material : (o.material ? [o.material] : []);
    for (const m of mats) {
      if (!m || seenM.has(m)) continue;
      seenM.add(m);
      for (const slot of ["map", "normalMap", "roughnessMap", "alphaMap", "emissiveMap", "aoMap"]) {
        const t = m[slot];
        if (t && t.isTexture && !shared.has(t) && !seenT.has(t)) { seenT.add(t); t.dispose(); textures++; }
      }
      m.dispose(); materials++;
    }
  });
  return { geometries, materials, textures };
}

// ── city themes (Wave 7b): the colour / loot tables of the town builder, one per map ───────────────────────────────────────────────────────────
// ashgrid is the Wave-7 Savanna table VERBATIM (its world must hash identically); isla_viva and deepwood are the O2 themes: a pastel resort and a timber lodge village.
const CITY_THEME_TABLES = {
  ashgrid: {
    // (D2: the house and shop lists were all tans: a block of them was one colour from the plane. Sage, sky blue, terracotta, white, mustard, teal, rose and brick red join them; a block still takes
    //  only TWO of its list, so a street stays one family and the next street is another)
    walls: { house: ["#d9c7a5", "#cfae86", "#c4966f", "#e2d8c3", "#b3ad94", "#cba08f", "#bfa27a", "#9fb394", "#a9c0cf", "#c4725a", "#ebe6d6", "#d6b55a", "#7fa7a3", "#d9a7a0", "#a85a45"],
      shop: ["#d8a766", "#86a9b9", "#c4b88d", "#cf8068", "#a9b7a0", "#d6c08a", "#e0d6b8", "#7fa7a3", "#c4725a", "#d6b55a", "#8c9fb8"],
      big: ["#8fa4b8", "#a7b3bd", "#c6b79c", "#9fae9d", "#b69883", "#8197ad", "#b9b5aa", "#7b8fa3", "#a89684"], hall: ["#b8ad94", "#a5a79b", "#c3b49a", "#9b9a8c"], shed: ["#a68f62", "#b08968", "#93805e"],
      barn: ["#a8553c", "#8f4a38", "#b9a27a", "#7e6a58"],
      core: ["#6d8aa5", "#5f7a93", "#7d93a8", "#8a7a6c", "#9aa8b4", "#6e7c8a", "#b09a84", "#74897b"] },     // (downtown towers: deeper, glassier tones than the town walls so the skyline reads from the plane, none so dark it goes black in shade)
    roofs: ["#b5643c", "#9a4a36", "#7b5a48", "#8a6a50", "#a8523a", "#6c5a52", "#c07a48", "#5e6b73", "#8b5a3c", "#a3452f",
      "#4c5865", "#3e4a58", "#6e8796", "#d8d3c4", "#587a5c", "#8e3b38", "#2f3d4c", "#b9553a"],     // (D2: slate, blue-grey, white flat deck, patina green, oxblood: roofs are what a 330 m drop view sees of a house)
    awnings: ["#c0563a", "#3a7a9a", "#d6a23a", "#5a8a5a", "#9a3a4a", "#d8d2c0"],
    glass: ["#34495e", "#2f4256", "#3d5266", "#2b3b4a"],
    mullions: ["#323c48", "#3a4a5a", "#2c3a30", "#4a3a34", "#2f3a52"],
    fences: [["#9a7a4a", 1.0], ["#d9d2c0", 1.1], ["#7d8288", 1.3], ["#6b4f33", 0.9]],
    // [floor-item chance, chest chance] per building. 7A2: the city has 40 % more buildings than stage A and a chest is TWO draw calls (base + lid, no instancing): the chest chances are
    // about 60 % of stage A's so a downtown view does not pay 30 calls for chests (seed 1: 18 chests in the drop view); floor items keep their stage-A odds
    loot: { house: [0.5, 0.12], shop: [0.8, 0.2], hall: [0.9, 0.3], shed: [0.35, 0.05], cmpHouse: [0.40, 0.12], cmpShed: [0.30, 0.05] },   // (the ~60 wild spots that moved: 30 compounds x ~2 points)
    tower: { core: { loot: 0.75, chest: 0.33, mullion: "#323c48" }, town: { loot: 0.6, chest: 0.25, mullion: "#3a3f46" } },
  },
  // Isla Viva: a coastal RESORT. Whitewash, cream, peach and seafoam walls under coral, teal and aqua roofs; striped awnings; white picket and driftwood fences.
  isla_viva: {
    walls: { house: ["#f7aa94", "#aae2cc", "#90d4e4", "#fce498", "#faf4e8", "#f0aaba", "#f2cdb2", "#bfe3dc", "#f6f1e6", "#f3bba6"],     // (the first six are the kit palettes' colourways: coral, mint, lagoon, sun, shell, rose - lane B3's theme_colours.js)
      shop: ["#faf4e8", "#fce498", "#aae2cc", "#f7aa94", "#90d4e4", "#f0aaba", "#f2c9a0", "#cfe6e0"],
      big: ["#f4efe4", "#efe3cd", "#dff0ee", "#f2d8c4", "#e8d9c2", "#d9ebe8"], hall: ["#efe5d0", "#d9e8e4", "#f1ddb8", "#e6d3bd"], shed: ["#c9a97a", "#b89a6e", "#d6b88a", "#ae8f63"],
      barn: ["#b9553d", "#a2503c", "#c9a27a", "#8f6a48"],
      core: ["#f4efe4", "#efe3cd", "#dff0ee", "#f2d8c4"] },
    roofs: ["#c0583e", "#22808c", "#2e60a8", "#dc6e3c", "#c8ced4", "#b44a3a", "#e2674a", "#2f9aa0", "#3aa6a4", "#d98a3c", "#e58a6a", "#2c8f95", "#f0efe6", "#c85c46"],
    awnings: ["#e2574c", "#1f9aa6", "#f2b53c", "#f4f1e8", "#e87fa0", "#3ea06a"],
    glass: ["#4a7f93", "#3f7389", "#5a93a3", "#34687c"],
    mullions: ["#e8e2d2", "#d9d2c0", "#f3efe4", "#cfc8b4"],
    fences: [["#f4efe4", 1.0], ["#d9b98a", 1.0], ["#c9a97a", 0.9], ["#e3d6bd", 1.1]],
    // (stage A cut the chest rolls to ~1/3 of Savanna's because a chest was FIVE draw calls; since loot.js draws every chest as an instance of one pool (Wave 7b stage B: 3 calls for all
    //  of them) the rolls are Savanna's or a little more: Isla Viva's chests were 31-44 per match against 51-69 at the live build. Floor items and wild spots as before.)
    loot: { house: [0.58, 0.24], shop: [0.88, 0.34], hall: [0.92, 0.44], shed: [0.42, 0.1], cmpHouse: [0.48, 0.24], cmpShed: [0.36, 0.1] },     // (a little above Savanna's: the resort has ~230 buildings a match, Savanna ~410)
    tower: { core: { loot: 0.78, chest: 0.45, mullion: "#e8e2d2" }, town: { loot: 0.68, chest: 0.35, mullion: "#f3efe4" } },
    // the ground of a resort town: a plank boardwalk for the sidewalk ring, sun-bleached paving inside the blocks, beach-white lane lines
    ground: { ring: "#c19a6a", plaza: "#d9ccae", white: "#fbf6e8", road: "#5b5a58",          // (stage B: dark asphalt, was a pale "#8a8070" - the street grid vanished into the drop view's sea haze)
      lot: { parking: "#a39d8e", park: "#56a05a", yard: "#dccfa9", plaza: "#efe6d0", market: "#cfa56e", gas: "#9a9484", court: "#c26a50", beach: "#eadcae", pool: "#5fb6c4", garden: "#62a85c" },
      tones: { core: ["#e0d4b8", "#d9ccae", "#e6dac0"], town: ["#e3d7bb", "#dccfae", "#e8dcc2", "#d6c9a8", "#e0d2b2", "#eadfc6"], yard: ["#b9ae96", "#c4b99f", "#aea38c"] },
      minimap: { block: "#efe2c0" } },
  },
  // Deepwood: a timber LODGE village. Log and plank walls in browns under dark green, oxblood and bark roofs; a red barn; split-rail and plank fences.
  deepwood: {
    walls: { house: ["#bc8c56", "#96543a", "#624430", "#8a5a33", "#9c9280", "#7a4e2d", "#4a6c54", "#9a6a3f", "#9c3a2e", "#a07445", "#6f4a2e", "#85583a"],     // (pine, cedar, walnut, driftwood, forest, barn: lane B3's lodge colourways)
      shop: ["#bc8c56", "#9a6a3f", "#96543a", "#a8794f", "#9c9280", "#b08a5e"],
      big: ["#7a5a3a", "#6a4c34", "#8a6a48", "#7d6446"], hall: ["#6f4a2e", "#7d5a3a", "#5e4630", "#8a6a48"], shed: ["#6b4f33", "#5c4430", "#7a5c3c", "#85673f"],
      barn: ["#8c3b2e", "#7a3328", "#9a4636", "#6e4a38"],
      core: ["#7a5a3a", "#6a4c34", "#8a6a48"] },
    roofs: ["#2f5a3c", "#3a6a44", "#27503a", "#35604a", "#8e3b2e", "#a3452f", "#7a3326", "#4a3a2c", "#5a4636", "#3c4650", "#2e4f45", "#6e2f26"],
    awnings: ["#8e3b2e", "#2f5a3c", "#c9a24a", "#6a4a32"],
    glass: ["#3b4a52", "#2f3d44", "#42535b"],
    mullions: ["#3a2a1e", "#2e2118", "#4a3626"],
    fences: [["#6b4f33", 1.0], ["#5c4430", 1.1], ["#7a5c3c", 0.9], ["#85673f", 1.0]],
    loot: { house: [0.58, 0.12], shop: [0.88, 0.2], hall: [0.92, 0.3], shed: [0.42, 0.05], cmpHouse: [0.48, 0.12], cmpShed: [0.36, 0.05] },     // (Savanna's chest rolls: see the resort table)
    tower: { core: { loot: 0.78, chest: 0.33, mullion: "#3a2a1e" }, town: { loot: 0.68, chest: 0.25, mullion: "#4a3626" } },
    // the ground of a lodge village: gravel kerbs, trodden earth inside the blocks, pine-needle brown lanes (no lane paint, no zebra crossings: noMarkings)
    ground: { noMarkings: true, ring: "#9a8f7a", plaza: "#6f6850", white: "#d8cfba", road: "#5f4f3c",
      lot: { parking: "#6d6a5c", park: "#4a7a45", yard: "#7d7157", plaza: "#a89d84", market: "#8d7556", gas: "#6d6a5c", court: "#7a4a38", woodyard: "#6b5a40", campfire: "#4f4636", garden: "#4f8048" },
      tones: { core: ["#6f6850", "#7a735a", "#665f4a"], town: ["#6e6a52", "#77705a", "#645f4a", "#7a7560", "#6a654e", "#736d56"], yard: ["#5f5944", "#6a634c", "#58523f"] },
      minimap: { block: "#c9bd9c" } },
  },
};

// LC-89: one kind's cull pass, at MODULE level (the hot loop optimised, like bakeContactAO below). PL = the 6 frustum planes as [nx, ny, nz, c] x 6;
// Q = [camera x, y, z, draw distance^2, fade start, 1 / fade length] (a Float64Array: doubles passed as plain arguments are boxed per call);
// out = [instances drawn, LOD instances drawn].
function lcCullKind(list, cxA, cyA, czA, crA, hid, parts, PL, Q, out) {
  const n = list.length, px = Q[0], py = Q[1], pz = Q[2], D2 = Q[3], F0 = Q[4], FK = Q[5];
  let nOut = 0, nLod = 0;
  for (let i = 0; i < n; i++) {
    if (list[i].dead) continue;
    const cx = cxA[i], cy = cyA[i], cz = czA[i], r = crA[i];
    const dx = cx - px, dy = cy - py, dz = cz - pz, d2 = dx * dx + dy * dy + dz * dz;
    if (d2 > D2) continue;
    const d = Math.sqrt(d2), pad = -(r + 4 + d * 0.07);
    if (PL[0] * cx + PL[1] * cy + PL[2] * cz + PL[3] < pad || PL[4] * cx + PL[5] * cy + PL[6] * cz + PL[7] < pad || PL[8] * cx + PL[9] * cy + PL[10] * cz + PL[11] < pad ||
        PL[12] * cx + PL[13] * cy + PL[14] * cz + PL[15] < pad || PL[16] * cx + PL[17] * cy + PL[18] * cz + PL[19] < pad || PL[20] * cx + PL[21] * cy + PL[22] * cz + PL[23] < pad) continue;
    const fade = d > F0 ? Math.max(0, 1 - (d - F0) * FK) : 1;
    const skipLod = hid !== null && hid.has(i);
    for (let k = 0; k < parts.length; k++) {
      const pt = parts[k];
      if (pt.lod && skipLod) continue;
      const o = (pt.lod ? nLod : nOut) * 16, a = pt.arr, sv = pt.src, si = i * 16;
      if (fade === 1) for (let j = 0; j < 16; j++) a[o + j] = sv[si + j];
      else { for (let j = 0; j < 12; j++) a[o + j] = (j & 3) === 3 ? sv[si + j] : sv[si + j] * fade; a[o + 12] = sv[si + 12]; a[o + 13] = sv[si + 13]; a[o + 14] = sv[si + 14]; a[o + 15] = sv[si + 15]; }
    }
    nOut++;
    if (!skipLod) nLod++;
  }
  out[0] = nOut; out[1] = nLod;
}
/** LC-41: the contact-AO mask (see buildMap). A module-level function, not a block inside buildMap: buildMap is far past V8's optimising-compiler size
 *  limit, so a hot loop written inline there runs in the baseline tier (the 16 M-texel blur measured 1.6-3.3 s in the page vs 0.16 s optimised).
 *  `gyc[i]` = the ground under collider i's centre (the caller's heightAt). Returns the R8 texels, the colliders rasterised and the raster's ms. */
function bakeContactAO(colliders, gyc, N, size) {
  const t0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  const half = size / 2, inv = N / size, occ = new Float32Array(N * N), rowHas = new Uint8Array(N);
  let nAO = 0;
  for (let ci = 0; ci < colliders.length; ci++) {
    const c = colliders[ci];
    if (c.dead || c.kind !== "box") continue;
    const w = c.maxX - c.minX, d = c.maxZ - c.minZ;
    if (w * d > 6000 || w < 0.05 || d < 0.05) continue;
    const gy = gyc[ci];
    if (c.minY > gy + 0.35 || c.maxY < gy + 0.5) continue;
    const hk = Math.min(1, (c.maxY - Math.max(c.minY, gy)) / 2.5);
    const fx0 = (c.minX + half) * inv, fx1 = (c.maxX + half) * inv, fz0 = (c.minZ + half) * inv, fz1 = (c.maxZ + half) * inv;
    const i0 = Math.max(0, Math.floor(fx0)), i1 = Math.min(N - 1, Math.floor(fx1)), j0 = Math.max(0, Math.floor(fz0)), j1 = Math.min(N - 1, Math.floor(fz1));
    for (let j = j0; j <= j1; j++) {
      const cz = Math.min(j + 1, fz1) - Math.max(j, fz0);
      if (cz <= 0) continue;
      rowHas[j] = 1;
      for (let i = i0; i <= i1; i++) {
        const cx = Math.min(i + 1, fx1) - Math.max(i, fx0);
        if (cx <= 0) continue;
        const v = cx * cz * hk, k = j * N + i;
        if (v > occ[k]) occ[k] = v;
      }
    }
    nAO++;
  }
  const t1 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  // the blur: two 3-texel boxes (~ a 1.6 m soft edge) = ONE separable 5-tap [1 2 3 2 1] / 9 per axis, edges clamped; only the rows the raster touched (+-2)
  // are filtered (the rest of the map stays 0) and the vertical pass writes the bytes directly
  const tmp = new Float32Array(N * N), px = new Uint8Array(N * N), k9 = 1 / 9;
  for (let r = 0; r < N; r++) {
    if (!rowHas[r]) continue;
    const o = r * N;
    for (let c = 0; c < N; c++) {
      const cm2 = c < 2 ? 0 : c - 2, cm1 = c < 1 ? 0 : c - 1, cp1 = c > N - 2 ? N - 1 : c + 1, cp2 = c > N - 3 ? N - 1 : c + 2;
      tmp[o + c] = (occ[o + cm2] + 2 * occ[o + cm1] + 3 * occ[o + c] + 2 * occ[o + cp1] + occ[o + cp2]) * k9;
    }
  }
  for (let r = 0; r < N; r++) {
    const rm2 = r < 2 ? 0 : r - 2, rm1 = r < 1 ? 0 : r - 1, rp1 = r > N - 2 ? N - 1 : r + 1, rp2 = r > N - 3 ? N - 1 : r + 2;
    if (!rowHas[rm2] && !rowHas[rm1] && !rowHas[r] && !rowHas[rp1] && !rowHas[rp2]) continue;
    const o = r * N, a = rm2 * N, b = rm1 * N, d = rp1 * N, e = rp2 * N;
    for (let c = 0; c < N; c++) {
      const v = (tmp[a + c] + 2 * tmp[b + c] + 3 * tmp[o + c] + 2 * tmp[d + c] + tmp[e + c]) * k9;
      px[o + c] = v >= 1 ? 255 : v <= 0 ? 0 : (v * 255 + 0.5) | 0;
    }
  }
  return { px, nAO, rasterMs: Math.round((t1 - t0) * 10) / 10 };
}

export async function buildMap(W, mapId) {
  const K = MAPS[mapId] || MAPS.isla_viva;
  const seed = W.seed;
  hookGfxTier(W);                                       // D10: the city kit detail / wall photograph follow boot's 'gfxTier' event
  // C-GFX: the tier this map is BUILT for (fixed for the match: the in-match ladder only moves bloom / DPR). LCFX = the world-shader layer (LCU) and the photo
  // wall detail: off on low. ULTRA (lane boot) = the longest draw / foliage / grass / furniture distances and the 5 x 5 near terrain ring (see TIER_Q).
  const TIER = gfxTierOf(W), LCFX = TIER !== "low";
  // W10 R2A: the Wave 10 look (water, shore, light, dense grass, underwater, sky islands, storm horizon) is DESKTOP medium and up. Low and touch devices
  // build exactly the W10 R1 world and render it pixel-identically (gate w10_waterlook low-identical).
  const W10V = LCFX && !(W._gfx && W._gfx.touch);
  // grassR / grassC (W10 R2A, desktop only): the dense blade layer's ring radius and cell (one 2-blade card per cell); waterHi: the third wave layer + the
  // reflected clouds. High / ULTRA on a desktop: tree (prop) range +25 % (1000 -> 1250, 1650 -> 2063; a phone's high is untouched), blades to 45 / 60 m.
  const TIER_Q = {
    low:    { propD: 600, nearR: 110, nearN: 64, clR: 55, clN: 1400, distD: 1100, furnD: 60, ring: 1, lamps: 0, grassR: 0, grassC: 1, waterHi: false },
    medium: { propD: 780, nearR: 110, nearN: 64, clR: 55, clN: 1400, distD: 1100, furnD: 60, ring: 1, lamps: 4, grassR: 30, grassC: 0.56, waterHi: false },
    high:   { propD: 1000, nearR: 125, nearN: 72, clR: 60, clN: 1700, distD: 1300, furnD: 70, ring: 1, lamps: 4, grassR: 45, grassC: 0.6, waterHi: true },
    ultra:  { propD: 1650, nearR: 165, nearN: 112, clR: 78, clN: 2900, distD: 1750, furnD: 95, ring: 2, lamps: 6, grassR: 60, grassC: 0.62, waterHi: true },
  }[TIER];
  if (W10V && (TIER === "high" || TIER === "ultra")) TIER_Q.propD = Math.round(TIER_Q.propD * 1.25);
  const waterTexPromise = W10V ? loadWaterTextures(W).catch(() => null) : Promise.resolve(null);
  // (W10 R3A fix5, orchestrator ruling R3A-6) the pictures' art atlas (assets/tex/interior_art.jpg, _tools/interior_art.py): made on desktop medium and up only
  // (W10V) - the insides' material takes its art variant then (dualStructMaterial); low and phones never make it, never sample it
  const artTexW = W10V ? artAtlasTex(W) : null;
  const GRADE = K.grade || { exposure: 1.15, ground: 1, water: 1 };   // LC-04 / OD-2 (see MAPS)
  const grimePromise = LCFX ? loadGrimeTexture(W).catch(() => null) : Promise.resolve(null);   // LC-17: the CC0 wall photograph (medium and up)
  // r5/world: the building detail array (desktop medium and up: W10V; never requested on low / phones). Its program reads the surface CODE per vertex, so
  // BLDV decides the codes the house geometry carries (set at build time, before the strips arrive); a failed load gives the neutral stand-in
  const BLDV = W10V;
  const bldPromise = BLDV ? loadBuildingTex(W).catch(() => null) : Promise.resolve(null);
  // the world-shader layer's per-match textures (the ground lattice, the contact-AO mask): no material slot holds them (they are uniforms), so the map
  // disposes them itself - the previous match's first (a rebuild without a teardown), the rest in disposeMapResources
  if (W._lcOwned) { for (const t of W._lcOwned) { try { t.dispose(); } catch (e) { /* gone */ } } }
  W._lcOwned = [];
  const lcOwn = (t) => { W._lcOwned.push(t); return t; };
  LCU.uLcHgt.value = null; LCU.uLcAO.value = null; LCU.uLcAOK.value.set(0, 0, 0, 0);
  W._lcU = LCU;                                       // (read-only handle for the gates: the world-shader layer's live uniforms)
  W._bldDress = { houses: 0, tris: 0 };              // (r5/world: the blank-wall dressing's stats this match, see bldDress)
  const rng = W.SIM.mulberry32(seed ^ 0xabcdef);
  const baseH = mkHeightFn(mapId, seed);
  const field = new TerrainField(baseH, SIZE);          // C-PAD: the analytic ground + the pads and corridors the generators register (see the section above mkHeightFn's palette)
  // GENERATION-TIME ground = base + every pad / corridor registered so far. After the bake (below, once every POI, building and road has
  // registered) this is rebound to the lattice, and from then on it IS the ground: physics, bots, loot, props, roads and the drawn surface.
  let heightAt0 = (x, z) => field.liveLat(x, z);
  // DECISIONS that gate a seeded random draw (does this lot / landmark / tree / portal / loot spot exist?) read baseH, the analytic ground, NOT
  // heightAt0: a pad, a corridor or the lattice interpolation moves a height by a few cm, which near a waterline flips a yes/no, and one
  // conditional draw more or less reshuffles every placement after it (the shared map RNG stream must see the same draws in the same order as
  // the Wave-5 build: worldcheck rng-stream). Positions that are BUILT on read heightAt0.
  const waterY = K.water ? 0 : -999;
  const propTablePromise = loadPropTable(W);   // never rejects (null = legacy colliders); awaited just before the first placement
  gndDispose(W);
  const gndPromise = gndWanted(W) ? loadGroundDetail(W) : Promise.resolve(null);   // W10 GFX: high / ultra desktops only
  const photoPromise = loadPhotoTextures(W).catch(() => null);   // P2.5: the ground photographs (null = procedural grain only); awaited before the terrain is built

  if (W._cityKit) { try { W._cityKit.dispose(); } catch (e) { /* already gone */ } W._cityKit = null; }
  const g = W.group("map");
  let mapWater = null;   // exposed on the returned map so the camera can test submersion
  g.clear();
  g.userData.disposed = false;
  // The match build blocks the main thread for ~1,934 ms warm (all GLBs cached) with
  // exactly one await in front of it, so the loading screen's shimmer bar and its
  // 300 ms progress interval are frozen for the whole build — the tab looks hung,
  // and PLAY AGAIN makes that the expected flow rather than a once-per-session cost.
  // Yielding between phases does not make the build faster, it makes it ANIMATE, and
  // it lets the browser service input instead of banking a jank score. Safe to yield
  // here because the royale frame gate returns early unless phase is match/drop/over,
  // so nothing steps the world inside the gaps.
  const yieldPhase = () => new Promise((r) => setTimeout(r, 0));
  // remove the PREVIOUS map's per-frame updaters (cloud/bird/water drift) before
  // rebuilding — g.clear() drops the sprites but the kernel keeps the closures,
  // which then run every frame over detached arrays and retain them (leak/CPU
  // that compounds each match). trackUpdater registers + records for next cleanup.
  if (W._mapUpdaters && W.kernel._updaters) {
    for (const fn of W._mapUpdaters) { const idx = W.kernel._updaters.indexOf(fn); if (idx >= 0) W.kernel._updaters.splice(idx, 1); }
  }
  W._mapUpdaters = [];
  // ── IBL — scene.environment from THIS map's palette ────────────────────────
  // scene.environment was null for the game's whole life; four separate comments
  // across hud/maps/player note the consequence (metalness surfaces lose their
  // diffuse and gain no reflection in exchange). No HDR asset: a throwaway scene
  // (vertex-gradient sky dome from K.zenith/K.sky + hot sun disc + ground bounce)
  // goes through PMREM once per map build (~ms). Reflections agree with the world
  // because they are literally built from the same palette the background uses.
  // Intensity 0.5: the sun/hemi rig above stays the DOMINANT light — the env is
  // fill and reflections, not a relight.
  function buildEnvironment(W2, KK) {
    const r = W2.kernel && W2.kernel.renderer;
    if (!r) return;
    const pmrem = new THREE.PMREMGenerator(r);
    const es = new THREE.Scene();
    const skyG = new THREE.SphereGeometry(50, 24, 16);
    const posA = skyG.attributes.position, cols = new Float32Array(posA.count * 3);
    const cz = new THREE.Color(KK.zenith), ch = new THREE.Color(KK.sky);
    const cg = new THREE.Color(KK.sky).multiplyScalar(0.32);   // below-horizon bounce, same hue family
    const c = new THREE.Color();
    for (let i = 0; i < posA.count; i++) {
      const y = posA.getY(i) / 50;
      if (y >= 0) c.lerpColors(ch, cz, Math.min(1, y * 1.35));
      else c.lerpColors(ch, cg, Math.min(1, -y * 2.4));
      cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
    }
    skyG.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    const sky = new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ side: THREE.BackSide, vertexColors: true }));
    es.add(sky);
    // sun disc positioned to agree with the shadow-casting sun's azimuth (kernel
    // sun sits +x/+z-ish high) so speculars land on the lit side of objects
    const sun = new THREE.Mesh(new THREE.PlaneGeometry(14, 14),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(1.0, 0.93, 0.82).multiplyScalar(5) }));
    sun.position.set(30, 34, 16); sun.lookAt(0, 0, 0);
    es.add(sun);
    if (W2._envRT) W2._envRT.dispose();
    W2._envRT = pmrem.fromScene(es, 0.04);
    W2.scene.environment = W2._envRT.texture;
    W2.scene.environmentIntensity = 0.5;
    pmrem.dispose(); skyG.dispose(); sky.material.dispose();
    sun.geometry.dispose(); sun.material.dispose();
  }
  const trackUpdater = (fn) => { W._mapUpdaters.push(fn); W.kernel.onUpdate(fn); };
  W.scene.background = new THREE.Color(K.sky);
  if (W.scene.fog) { W.scene.fog.color = new THREE.Color(K.sky); W.scene.fog.density = K.fog; }
  buildEnvironment(W, K);
  // BRIGHT daytime match lighting. The render looked dim/muddy vs the bright, vibrant
  // Final Drop reference — a bright blue sky over dark green ground. Strong warm sun +
  // a much brighter, lighter-ground hemisphere fill so shadowed sides read as daylight
  // (not dusk), plus a touch more exposure. Also overrides any leaked menu light (D1).
  if (W._lightDefaults) {
    const kn = W.kernel;
    // ACES Filmic was crushing + desaturating the whole scene into a muddy dusk, so
    // this was set to NoToneMapping — which fixed the mud but removed the highlight
    // roll-off entirely: everything above 1.0 clamps to the same #ffffff, so the
    // Deepwood snow biome renders as a featureless blown sheet and lit skin goes
    // flat. NeutralToneMapping (Khronos PBR Neutral, three r165+) is the middle
    // term: near-identity below ~0.76 and far more saturation-preserving than ACES,
    // but it compresses instead of clipping above it. Note NoToneMapping also meant
    // toneMappingExposure was ignored outright — with the composer active the tone
    // map is applied by OutputPass, whose NoToneMapping path never multiplies by
    // exposure at all — so 1.15 is a real +15% mid-tone lift, not a re-statement.
    // The menu is untouched: hud.js restores ACES 1.12 for the menu diorama.
    kn.renderer.toneMapping = THREE.NeutralToneMapping;
    kn.renderer.toneMappingExposure = K.grade ? K.grade.exposure : 1.15;
    LCU.uLcWear.value.z = kn.renderer.toneMappingExposure;           // (the wear band's on-screen darkening: LC_FRAG_OUT)
    const sunK = K.sun || MAPS.isla_viva.sun, hemiK = K.hemi || MAPS.isla_viva.hemi;
    // W10 R2A (visuals 5, desktop medium+): less flat fill, more sun - shadowed sides and hills read again (per map: K.w10Light)
    const lw = W10V ? (K.w10Light || W10_LIGHT) : null;
    kn.sun.intensity = sunK.intensity * (lw ? lw.sun : 1); kn.sun.color.setHex(sunK.color);
    W._w10Sun = lw ? lw.sun : 1; W._w10Con = lw ? (K.w10Light && K.w10Light.contrast != null ? K.w10Light.contrast : W10_CONTRAST) : 0;        // (fix5) player.js holds the characters' direct specular at the W10 R1 sun's (zSpK = 1 / this): the world's sun boost is not a glossier skin
    kn.sun.position.set(sunK.pos[0], sunK.pos[1], sunK.pos[2]);
    let hemi = null; W.scene.traverse((o) => { if (o.isHemisphereLight) hemi = o; });
    if (hemi) { hemi.intensity = hemiK.intensity * (lw ? lw.hemi : 1); hemi.color.setHex(hemiK.sky); hemi.groundColor.setHex(hemiK.ground); }
    // (r5/world, desktop medium+) the ground bounce on the buildings' walls: the sun's irradiance on the ground (colour x intensity x its elevation) x the ground's
    // albedo (the hemisphere's ground colour stands in for it) x 0.5 (a wall sees half the ground) x BOUNCE_K
    if (W10V) { const sy = Math.max(0.15, sunK.pos[1] / Math.hypot(sunK.pos[0], sunK.pos[1], sunK.pos[2])); LCU.uLcBounce.value.setHex(hemiK.ground).multiply(kn.sun.color).multiplyScalar(kn.sun.intensity * sy * 0.5 * BOUNCE_K); }
    else LCU.uLcBounce.value.setRGB(0, 0, 0);
    if (kn.bloom) kn.bloom.strength = 0.14;   // crisp match — minimal bloom haze
  }

  // ── terrain mesh (vertex-colored biome tint × tiled grain texture) ────────
  // CHUNKED TERRAIN (2026-07-28). 8x8 chunks of 200 m: FAR LOD draws every SECOND lattice node (~5.3 m), a lazy 3x3 near ring around the
  // camera rebuilds at EVERY node (~2.6 m) for the close-up silhouette. WAVE 6 (lane 6A): the chunks are built from the baked ground lattice
  // (TerrainField.bake: the analytic ground + every pad and road corridor), AFTER the whole layout exists - they used to be built first,
  // before any POI, from the bare analytic function. A near chunk's vertices ARE lattice nodes and TerrainField.at() is triangle-exact on
  // them with PlaneGeometry's diagonal, so the drawn near surface and the physics ground are the same numbers (p99 <= 1e-4 m, was
  // 0.012-0.037); the far LOD is the same surface sampled at every second node. Near-LOD perimeters keep their TRUE height and a 0.8 m
  // skirt (addSkirt) closes the crack against a far neighbour. Normals are central differences ON THE LATTICE (apron of one vertex step
  // beyond the chunk, clamped at the map edge), so lighting is identical across chunks and LODs.
  const aniso = W._texAniso || 4;
  const CHUNKS = 8, CSZ = SIZE / CHUNKS;
  const FAR_SEG = 38, NEAR_SEG = 76;                 // ~5.3 / ~2.6 m per vertex; NEAR_SEG * CHUNKS === LAT_CELLS
  const TILE = 8;                                    // meters per texture tile
  const terrMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, metalness: 0 });
  terrMat.color.setScalar(GRADE.ground);               // LC-04 (OD-2 G2): the ground's albedo (the vertex colours stay the biome palette the minimap and the tufts share)
  try {
    const gt = groundTex(aniso);
    terrMat.map = gt.map; terrMat.normalMap = gt.normal;
    terrMat.normalScale = new THREE.Vector2(0.55, 0.55);
  } catch (e) { /* canvas unavailable → flat vertex-color fallback */ }
  const _tn = new THREE.Vector3();
  const _sp = [1, 0, 0];
  let photo = null;                                  // set by buildTerrain before the first chunk
  let terrain = null;
  function buildChunk(ci, cj, seg, skirt) {
    const L = field.lat, step = NEAR_SEG / seg;      // lattice nodes per vertex step: 1 near, 2 far
    const gx0 = ci * NEAR_SEG, gz0 = cj * NEAR_SEG;  // lattice index of the chunk's low corner
    const pitch = CSZ / seg;
    const N = seg + 3;                               // apron grid dimension (one vertex step beyond the chunk on every side)
    const H = new Float32Array(N * N);
    for (let gz = 0; gz < N; gz++) {
      let iz = gz0 + (gz - 1) * step; iz = iz < 0 ? 0 : iz > LAT_CELLS ? LAT_CELLS : iz;
      for (let gx = 0; gx < N; gx++) {
        let ix = gx0 + (gx - 1) * step; ix = ix < 0 ? 0 : ix > LAT_CELLS ? LAT_CELLS : ix;
        H[gz * N + gx] = L[iz * LAT_N + ix];
      }
    }
    const geo = new THREE.PlaneGeometry(CSZ, CSZ, seg, seg);
    geo.rotateX(-Math.PI / 2);
    const posA = geo.attributes.position, uvA = geo.attributes.uv;
    const cols = new Float32Array(posA.count * 3);
    const nrm = new Float32Array(posA.count * 3);
    const spl = photo ? new Float32Array(posA.count * 3) : null;
    const S1 = seg + 1;
    const vAt = skirt ? new Int32Array(S1 * S1) : null;   // lattice (ix, iz) -> vertex index, for the skirt loop below
    for (let i = 0; i < posA.count; i++) {
      const vx = i % S1, vz = (i / S1) | 0;               // PlaneGeometry order: rows (z) outer, columns (x) inner
      const gx = vx + 1, gz = vz + 1;
      const x = TerrainField.node(gx0 + vx * step), z = TerrainField.node(gz0 + vz * step);
      const h = H[gz * N + gx];
      // the vertex sits EXACTLY on its lattice node (float32 of the double node position: <= 3e-5 m)
      posA.setXYZ(i, x, h, z);
      if (vAt) vAt[vz * S1 + vx] = i;
      const c = colorAt(mapId, h, x, z, seed);
      cols[i * 3] = c[0]; cols[i * 3 + 1] = c[1]; cols[i * 3 + 2] = c[2];
      if (spl) { splatAt(mapId, h, x, z, seed, _sp); spl[i * 3] = _sp[0]; spl[i * 3 + 1] = _sp[1]; spl[i * 3 + 2] = _sp[2]; }
      uvA.setXY(i, x / TILE, z / TILE);              // world-planar UV → tiles every 8m
      _tn.set(H[gz * N + gx - 1] - H[gz * N + gx + 1], 2 * pitch, H[(gz - 1) * N + gx] - H[(gz + 1) * N + gx]).normalize();
      nrm[i * 3] = _tn.x; nrm[i * 3 + 1] = _tn.y; nrm[i * 3 + 2] = _tn.z;
    }
    geo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    geo.setAttribute("normal", new THREE.BufferAttribute(nrm, 3));
    if (spl) geo.setAttribute("splat", new THREE.BufferAttribute(spl, 3));
    uvA.needsUpdate = true;
    if (skirt) addSkirt(geo, vAt, seg);
    const mesh = new THREE.Mesh(geo, W._terr ? W._terr.cur : terrMat);
    mesh.receiveShadow = true;
    return mesh;
  }
  function buildTerrain() {
    if (photo && terrMat.map) patchTerrainPhoto(terrMat, photo); else photo = null;     // the splat attribute only exists with the patched program
    const terrDefs = Object.assign({ LC_CLOUD: "", LC_AO: "" }, W10V && K.water ? Object.assign({ LC_WET: "" }, TIER_Q.waterHi ? { LC_WET_HI: "" } : {}) : {});
    if (LCFX) lcPatch(terrMat, terrDefs);   // LC-74 cloud shadows + LC-41 contact AO (medium and up); W10 R2A: wet sand + seabed caustics (desktop)
    terrain = new THREE.Group();
    terrain.name = "terrain";
    W._terr = photo && LCFX ? { group: terrain, base: terrMat, cur: terrMat, hi: null, defs: terrDefs } : null;      // (2K SURFACES)
    const tChunks = [];
    for (let cj = 0; cj < CHUNKS; cj++) for (let ci = 0; ci < CHUNKS; ci++) {
      const farM = buildChunk(ci, cj, FAR_SEG, false);
      terrain.add(farM);
      tChunks.push({ ci, cj, far: farM, near: null });
    }
    g.add(terrain);
    // near-ring LOD swapper: ring follows the camera-focus cell; high-LOD chunks
    // build LAZILY at most one per frame (a 77x77 lattice fill is a fraction of a ms - queued,
    // never a burst), then swap by visibility flips only.
    let _lodCi = -9, _lodCj = -9;
    const _lodQueue = [];
    trackUpdater(() => {
      const f = W._camFocus || W.player;
      if (!f || !f.pos) return;
      const ci = Math.max(0, Math.min(CHUNKS - 1, Math.floor((f.pos.x + SIZE / 2) / CSZ)));
      const cj = Math.max(0, Math.min(CHUNKS - 1, Math.floor((f.pos.z + SIZE / 2) / CSZ)));
      if (ci !== _lodCi || cj !== _lodCj) {
        _lodCi = ci; _lodCj = cj;
        for (const c of tChunks) {
          const ring = Math.abs(c.ci - ci) <= TIER_Q.ring && Math.abs(c.cj - cj) <= TIER_Q.ring;   // (ULTRA: a 5 x 5 near ring, 2.6 m terrain to ~500 m)
          if (ring && !c.near && _lodQueue.indexOf(c) < 0) _lodQueue.push(c);
          const useNear = ring && !!c.near;
          c.far.visible = !useNear;
          if (c.near) c.near.visible = useNear;
        }
      }
      if (_lodQueue.length) {
        const c = _lodQueue.shift();
        c.near = buildChunk(c.ci, c.cj, NEAR_SEG, true);
        terrain.add(c.near);
        const ring = Math.abs(c.ci - _lodCi) <= TIER_Q.ring && Math.abs(c.cj - _lodCj) <= TIER_Q.ring;
        c.near.visible = ring;
        if (ring) c.far.visible = false;
      }
    });
  }

  // ── water ─────────────────────────────────────────────────────────────────
  if (K.water) {
    // P1.10 (SKY lane): the plane was SIZE*1.6 = 2560 m, i.e. its far edge only ~560 m past the island's coast. Full-strength
    // fog hid that, but with the fog thinned at altitude it showed as a hard band against the dome (measured on Deepwood: seam
    // step 2.4x the baseline). SIZE*3.5 = 5600 m puts the edge beyond the camera's 2000 m far plane from anywhere on the map,
    // where even the thinned fog is >= 96% blended, so the horizon is the far-plane clip instead. 2 triangles either way; the
    // ripple repeat below scales with the plane so the tile stays ~28 m.
    const WATER_W = SIZE * 3.5;
    // WATER BLINK FROM ALTITUDE (owner 2026-11-24, gate p23_waterblink): the plane was ONE quad (2 triangles, 5.6 km a side). Every frame the
    // camera moved, those two triangles were re-clipped against the view volume (most of each lies behind the camera or past the 2000 m far
    // plane), and the clipped vertices' float error tilted the water's interpolated depth by more than the few cm of water over the beach:
    // from the drop the shore lip / shallows flipped between water and the seabed under it, frame to frame (up to 3.6 % of the water pixels;
    // 0 with the camera still; polygonOffset -4 units did not help - not quantisation). 64 x 64 cells (~87 m, 8 k triangles, no fragment cost)
    // keep the triangles in view unclipped: 0.1 % (gate floor). Shading is unchanged: the plane is flat, every varying is linear across it.
    const WATER_SEG = 64;
    const wgeo = new THREE.PlaneGeometry(WATER_W, WATER_W, WATER_SEG, WATER_SEG);
    wgeo.rotateX(-Math.PI / 2);
    // roughness 0.13 + metalness 0.3 was two bugs at once. (a) With NoToneMapping
    // (line 276) nothing compresses highlights, and GGX at roughness 0.13 pushes
    // the specular lobe well past 1.0 over a wide angle — everything above 1.0
    // clamps to the same #ffffff, so the sun glint read as a hard-edged flat white
    // patch that crawled as the normal map scrolled. (b) scene.environment is never
    // set anywhere in this game, so the 0.3 metal fraction was subtracted from the
    // diffuse and reflected pure black. 0.30/0.0 keeps a wide sheen under 1.0.
    const wmat = new THREE.MeshStandardMaterial({
      // DoubleSide so the surface also exists as a ceiling seen from BELOW — the
      // camera routinely dips under waterY while swimming, and a single-sided
      // plane simply vanished, which is half of why underwater read as "blank".
      // P4.2 step A (SKY lane): muted teal. Was 0x2ec9d6 / 0x2f7d8a (42% / 30% linear-space desaturation).
      color: mapId === "isla_viva" ? 0x80c2ca : 0x4b7a84, transparent: true, opacity: 0.86,
      roughness: 0.30, metalness: 0.0, side: THREE.DoubleSide,
    });
    wmat.color.multiplyScalar(GRADE.water);                                              // LC-04 (OD-2 G2)
    // LC-39 (P3 half): depth colour + shoreline foam from the baked ground (LCU.uLcHgt): shallow water shows the sand under it, deep water the grade's colour
    if (LCFX) {
      LCU.uLcShallow.value.copy(wmat.color).lerp(new THREE.Color(mapId === "isla_viva" ? 0x9fe0d2 : 0x7fa89a), 0.55);
      LCU.uLcDeep.value.copy(wmat.color).multiplyScalar(mapId === "isla_viva" ? 0.55 : 0.62);
      // W10 R2A (visuals 3 / 11, desktop medium+): LC_WATER2 = the two-layer wave normal, fresnel sky, sun glint, the metre-wide foam band from the
      // pattern; LC_WATER_HI (high / ultra) = a third wave layer and the reflected cloud deck. Their normal REPLACES the procedural ripple map (no read)
      lcPatch(wmat, W10V ? Object.assign({ LC_WATER: "", LC_WATER2: "" }, TIER_Q.waterHi ? { LC_WATER_HI: "" } : {}) : { LC_WATER: "" });
    }
    let wN = null;
    try {
      if (!(LCFX && W10V)) {
        wN = waterNormalTex(aniso);
        wN.repeat.set(90 * WATER_W / (SIZE * 1.6), 90 * WATER_W / (SIZE * 1.6));
        wmat.normalMap = wN; wmat.normalScale = new THREE.Vector2(0.35, 0.35);
      }
    } catch (e) { /* no canvas → flat water */ }
    if (W10V) {
      const spw = (K.sun || MAPS.isla_viva.sun).pos;
      LCU.uLcSun.value.set(spw[0], spw[1], spw[2]).normalize();
      LCU.uLcSkyH.value.set(K.sky); LCU.uLcSkyZ.value.set(K.zenith || MAPS.isla_viva.zenith);
      LCU.uLcSkyCl.value.set(0, 0, 1 - (K.cloud != null ? K.cloud : 0.45), TIER_Q.waterHi ? 1.0 : 0);
      LCU.uLcWaterK.value.set(0, 1, 6, 1.5);                          // (flat until the normal map is in: set when it loads, below)
    }
    const water = new THREE.Mesh(wgeo, wmat);
    water.position.y = waterY;
    water.name = "water";
    g.add(water);
    mapWater = water;
    trackUpdater((dt, t) => {
      water.position.y = waterY + Math.sin(t * 0.7) * 0.12;
      // W10 R2A repair: the depth / foam / wet-sand terms follow the LIVE (bobbing) surface, so the foam lip stays on the drawn waterline at crest and
      // trough (was the static level: +-0.12 m of bob slid the lip off the shore for part of every ~9 s cycle). Desktop medium+ only: low / touch keep it static
      if (W10V && LCFX) LCU.uLcWater.value.x = water.position.y;
      if (wN) { wN.offset.x = t * 0.015; wN.offset.y = t * 0.011; }   // drifting ripples
    });
  }

  // ── SKY: gradient dome + baked-texture clouds + looping birds ─────────────
  // (owner: "we should have a real sky, with real clouds, and birds")
  {
    const horizon = new THREE.Color(K.sky);
    // Zenith is AUTHORED per map now (MAPS table) — deriving it as
    // lerp(sky, 0x2f74c8, 0.55) * 0.9 turned Savanna's sand horizon into a grey
    // #9d9dac ceiling. The ramp also had no directional term at all, so the sky
    // gave you no cue where the sun was even though every shadow on the ground
    // pointed at it; the disc + halo below is fragment-only on a 24x16 dome.
    const zenith = new THREE.Color(K.zenith || MAPS.isla_viva.zenith);
    const sp = (K.sun || MAPS.isla_viva.sun).pos;
    const sunDir = new THREE.Vector3(sp[0], sp[1], sp[2]).normalize();

    // ── P1.7 (SKY lane, Wave 4): clouds baked into a tiling texture ───────────
    // The 24 sprite-cloud groups (96 transparent billboards, ~43 draw calls in view)
    // are gone. Clouds are shaded in the dome fragment shader, ported from three's
    // examples/jsm/objects/Sky.js (MIT) — but the fbm is NOT evaluated per pixel: a
    // procedural fbm measured 7.0-12.8 ms full-screen on this iGPU against
    // 0.65-4.4 ms for sampling a baked texture. So the noise is baked ONCE per
    // page session into a 256 px periodic DataTexture (kept in _texCache, so the
    // per-match teardown treats it as shared and never frees it) and the shader
    // samples two scrolling layers of it. Channels: R = cloud shape (4 cells per
    // tile, 5 octaves), G = detail (8 cells, 4 octaves), B = large-scale coverage
    // variation (2 cells, 3 octaves). Every lattice period divides 256 and the
    // lattice indices wrap, so the texture tiles with no seam.
    const bakeCloudNoise = (anisoN) => {
      if (_texCache.skyNoise) return _texCache.skyNoise;
      const N = 256, px = new Uint8Array(N * N * 4);
      const CH = [[4, 5, 101], [8, 4, 577], [2, 3, 933]];          // [cells per tile, octaves, seed]
      const fields = CH.map(([base, oct, seed]) => {
        const f = new Float32Array(N * N);
        let amp = 1, per = base;
        for (let o = 0; o < oct; o++) {
          const lat = new Float32Array(per * per), cell = N / per;
          for (let j = 0; j < per; j++) for (let i = 0; i < per; i++) lat[j * per + i] = _thash(i, j, seed + o * 31);
          for (let y = 0; y < N; y++) {
            const gy = y / cell, j0 = Math.floor(gy), fy = gy - j0, sy = fy * fy * (3 - 2 * fy), r0 = j0 * per, r1 = ((j0 + 1) % per) * per;
            for (let x = 0; x < N; x++) {
              const gx = x / cell, i0 = Math.floor(gx), fx = gx - i0, sx = fx * fx * (3 - 2 * fx), i1 = (i0 + 1) % per;
              const a = lat[r0 + i0], b = lat[r0 + i1], c = lat[r1 + i0], d = lat[r1 + i1];
              f[y * N + x] += ((a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy) * amp;
            }
          }
          amp *= 0.5; per *= 2;
        }
        // stretch to the full 0..1 range, then a soft S-curve: fbm of uniform lattice values is a narrow bell, and the
        // shader's coverage threshold needs real contrast to carve cloud edges
        let lo = 1e9, hi = -1e9;
        for (let i = 0; i < f.length; i++) { if (f[i] < lo) lo = f[i]; if (f[i] > hi) hi = f[i]; }
        const k = 1 / Math.max(1e-6, hi - lo);
        for (let i = 0; i < f.length; i++) { const v = (f[i] - lo) * k; f[i] = v * v * (3 - 2 * v); }
        return f;
      });
      for (let i = 0; i < N * N; i++) {
        px[i * 4] = Math.round(fields[0][i] * 255); px[i * 4 + 1] = Math.round(fields[1][i] * 255);
        px[i * 4 + 2] = Math.round(fields[2][i] * 255); px[i * 4 + 3] = 255;
      }
      const t = new THREE.DataTexture(px, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
      t.anisotropy = anisoN || 4;       // the cloud deck is seen at grazing angles; mip blur would erase the streaking
      t.needsUpdate = true;
      _texCache.skyNoise = t;
      return t;
    };
    // Cloud placement is cosmetic but still seeded off the match seed (a separate stream, so the world rng below is untouched).
    const skyRng = W.SIM.mulberry32(seed ^ 0x5c10d5);
    const cloudOff = new THREE.Vector2(skyRng(), skyRng());
    // "low" tier: one cloud layer (a #define, fixed for the whole match, so no mid-match recompile).
    const twoLayers = (W.settings && W.settings.graphics) !== "low";

    // The dome is recentred on the camera every frame but the water plane is
    // SIZE*1.6 wide, so at radius SIZE*0.82 (1312 m) the sphere intersected the
    // waterline in a visible 24-gon — a hard-edged pale polygon floating on the
    // Isla Viva horizon. 1.15 (1840 m) pushes the intersection past anything that
    // reads, and 48x24 kills the faceted gradient banding. Ceiling is the camera's
    // 2000 m far plane: anything at or above SIZE*1.25 gets clipped into a hole in
    // the sky. Do not enlarge the water plane to compensate — at the current fog
    // density water past ~1500 m is fully blended to the dome's own horizon stop.
    const skyGeo = new THREE.SphereGeometry(SIZE * 1.15, 48, 24);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      defines: { CLOUD_LAYERS: twoLayers ? 2 : 1 },
      // THREE.Uniform objects: W.skyUniforms (contract C-SKY) hands out exactly these live objects
      uniforms: {
        top: new THREE.Uniform(zenith), bot: new THREE.Uniform(horizon), sunDir: new THREE.Uniform(sunDir),
        tNoise: new THREE.Uniform(bakeCloudNoise(W._texAniso)), cloudT: new THREE.Uniform(0),
        cloudOff: new THREE.Uniform(cloudOff), cloudCov: new THREE.Uniform(K.cloud != null ? K.cloud : 0.45),
        uUw: new THREE.Uniform(0), uUwCol: new THREE.Uniform(new THREE.Color(0x2c6f7a)),   // W10 R2A: the dome seen from under the water (0 = off: skipped)
      },
      vertexShader: "varying vec3 vp; void main(){ vp = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `varying vec3 vp;
        uniform vec3 top; uniform vec3 bot; uniform vec3 sunDir;
        uniform sampler2D tNoise; uniform float cloudT; uniform vec2 cloudOff; uniform float cloudCov;
        uniform float uUw; uniform vec3 uUwCol;
        void main(){
          vec3 d = normalize(vp);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(bot, top, pow(h, 0.62));
          float s = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.80) * (pow(s, 1200.0) * 1.6 + pow(s, 10.0) * 0.18);
          if (d.y > 0.0) {
            // flat cloud deck (Sky.js): project the view ray onto a plane; +0.12 keeps the zenith finite and the horizon from exploding
            vec2 uv = d.xz / (d.y + 0.12);
            vec2 uA = uv * 0.50 + cloudOff + cloudT * vec2(0.0035, 0.0014);
            float n = texture2D(tNoise, uA).r;
            float region = texture2D(tNoise, uv * 0.07 + cloudOff * 0.37).b;   // big clearings / overcast patches
            #if CLOUD_LAYERS > 1
              vec2 uB = uv * 1.15 + cloudOff.yx + 0.37 - cloudT * vec2(0.0022, 0.0050);
              n = n * 0.72 + texture2D(tNoise, uB).g * 0.28;                    // second, finer layer drifting the other way
            #endif
            float cov = clamp(cloudCov + (region - 0.5) * 0.55, 0.0, 1.0);
            float th = 1.0 - cov;
            float m = smoothstep(th, th + 0.40, n) * smoothstep(0.0, 0.10, d.y);
            float depth = max(0.0, n - th);
            float beer = exp(-depth * 4.0), powder = 1.0 - beer * beer;
            float shade = mix(0.70, 1.0, clamp(beer * powder * 2.6, 0.0, 1.0));   // darker, denser cores
            vec3 cc = mix(bot, vec3(1.0), 0.80) * shade;
            cc += vec3(1.0, 0.95, 0.85) * clamp(0.51 / pow(1.49 - s * 1.4, 1.5), 0.0, 3.0) * m * (1.0 - m) * 0.35;   // silver lining toward the sun
            cc = mix(cc, bot, pow(1.0 - h, 6.0) * 0.6);                           // haze the deck into the horizon
            float a = (1.0 - exp(-depth * 5.0)) * m;
            col = mix(col, cc, clamp(a * 1.6, 0.0, 0.92));
          }
          // W10 R2A (desktop medium+): under the water the sky is lost in the water's own colour (uniform-coherent; 0 = skipped, bit-identical)
          if (uUw > 0.0) col = mix(col, uUwCol * (0.55 + 0.45 * clamp(d.y, 0.0, 1.0)), uUw * 0.94);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    // LC-74 cloud shadows + LC-38 wind (the world-shader layer, LCU): the ground reads the SAME baked cloud noise the dome draws, projected along the sun onto a
    // deck ~380 m up and drifting with the wind; the wind's direction is seeded per match (a separate stream: the world rng is untouched). Cloud cover per map
    // sets how much of the ground is under a cloud (Deepwood's 0.72 -> ~40 %, Savanna's 0.54 -> ~25 %); a cloud takes 50 % of the sun.
    {
      const wr = W.SIM.mulberry32(seed ^ 0x77d1a5), wa = wr() * Math.PI * 2;
      LCU.uLcWind.value.set(Math.cos(wa), Math.sin(wa), LCFX ? 1 : 0, 0);
      LCU.uLcCloud.value = skyMat.uniforms.tNoise.value;
      LCU.uLcCloudK.value.set(sunDir.x / Math.max(0.2, sunDir.y), sunDir.z / Math.max(0.2, sunDir.y), 1.02 - (K.cloud != null ? K.cloud : 0.5) * 0.62, LCFX ? (W10V ? W10_CLOUD_SHADOW : 0.5) : 0);   // (W10 R2A desktop: a cloud takes 62 % of the sun)
      LCU.uLcCloudOff.value.copy(cloudOff);
    }
    const sky = new THREE.Mesh(skyGeo, skyMat);
    sky.renderOrder = -10; sky.frustumCulled = false; sky.name = "sky";
    g.add(sky);
    // Contract C-SKY (SKY -> STORMFX): the live uniform objects + the dome mesh. Cleared again in disposeMapResources.
    W.skyUniforms = { top: skyMat.uniforms.top, bot: skyMat.uniforms.bot };
    W.skyDome = sky;

    // The sprite clouds consumed rng() here (24 groups: 1 + 4 per puff + 4 draws each), BEFORE the towns, props and loot
    // are placed. Deleting them without replacing the draws would reshuffle every seeded world (POIs, loot, bot spawns).
    // Burning the identical number of draws keeps every placement byte-identical to the shipped build.
    for (let i = 0; i < 24; i++) { const puffs = 3 + Math.floor(rng() * 3); for (let k = 0; k < puffs * 4 + 4; k++) rng(); }

    // bird "V" sprite texture + a few looping flocks
    const bcv = document.createElement("canvas"); bcv.width = bcv.height = 32;
    const bx = bcv.getContext("2d"); bx.strokeStyle = "rgba(38,40,52,0.92)"; bx.lineWidth = 3; bx.lineCap = "round";
    bx.beginPath(); bx.moveTo(4, 21); bx.lineTo(16, 11); bx.lineTo(28, 21); bx.stroke();
    const birdTex = new THREE.CanvasTexture(bcv); birdTex.colorSpace = THREE.SRGBColorSpace;
    // (R1 / endgame lane) ALL the birds are ONE Points draw (was one Sprite per bird: 15-27 birds = 0-24 draw calls in a view, by the time of the frame; perf_district's endgame
    // view read +/- 24 calls run to run). The same rng() draws in the same order (every seeded placement after this is unchanged), the same flight; size 6 = the sprites' mean 4.25 m
    // seen through the 70-degree lens (a point is sized in screen height / depth, a sprite in world metres: x 1 / tan 35 deg).
    const flocks = [];
    for (let f = 0; f < 3; f++) {
      const flock = { children: [], position: new THREE.Vector3() };
      const n = 5 + Math.floor(rng() * 5);
      for (let b = 0; b < n; b++) {
        const s = { position: new THREE.Vector3(), userData: {} };
        s.sc = 3 + rng() * 2.5;
        s.userData.ph = rng() * Math.PI * 2; s.userData.ix = b;
        flock.children.push(s);
      }
      flock.userData = { cx: (rng() - 0.5) * HALF, cz: (rng() - 0.5) * HALF, cy: 120 + rng() * 60, fr: 22 + rng() * 34, spd: 0.05 + rng() * 0.05, ph: rng() * Math.PI * 2 }; // 120-180m: clear of the sky-islands (~52m) and the volcano
      flocks.push(flock);
    }
    const nB = flocks.reduce((a, f) => a + f.children.length, 0), bPos = new Float32Array(nB * 3), bGeo = new THREE.BufferGeometry();
    bGeo.setAttribute("position", new THREE.BufferAttribute(bPos, 3));
    const birdPts = new THREE.Points(bGeo, new THREE.PointsMaterial({ map: birdTex, size: 6, sizeAttenuation: true, transparent: true, depthWrite: false, fog: false }));
    birdPts.frustumCulled = false; birdPts.name = "birds"; g.add(birdPts);

    trackUpdater((dt, t) => {
      // keep the sky dome centered on the camera — a skybox should follow the viewer,
      // else it parallaxes as you move and its far shell clips the 2000m far-plane at map corners
      if (W.camera) sky.position.copy(W.camera.position);
      skyMat.uniforms.cloudT.value = t;    // scrolls both baked cloud layers (replaces the sprite drift)
      if (W10V) {
        // W10 R2A: the water reflects the dome's cloud deck where it is (high / ultra); under the water the dome and the output pass go murky (W._uw is
        // player.js's 0..1 submersion ramp); the output pass's contrast curve. Low / touch: none of it (every term 0 = skipped)
        LCU.uLcSkyCl.value.x = cloudOff.x + t * 0.0035; LCU.uLcSkyCl.value.y = cloudOff.y + t * 0.0014;
        const uw = W._uw > 0.001 && W.phase !== "menu" ? Math.min(1, W._uw) : 0;
        skyMat.uniforms.uUw.value = uw;
        const op = W.kernel && W.kernel.outputPass;
        if (op && op.uniforms && op.uniforms.lcGrade) op.uniforms.lcGrade.value.set(K.w10Light && K.w10Light.contrast != null ? K.w10Light.contrast : W10_CONTRAST, uw, 0, 0);
        // high / ultra: the colours kept, at the map's own strength if it has one (K.w10Light.hi); a composer that is there only for a colour-vision mode: no curve
        if (op && op.uniforms && op.uniforms.lcGrade && W._gfx) { const v = op.uniforms.lcGrade.value; if (W._gfx.cbPost) v.x = 0; else if (W._gfx.hiPost) { if (K.w10Light && K.w10Light.hi != null) v.x = K.w10Light.hi; v.z = 1; } }
      }
      LCU.uLcT.value = t; LCU.uLcWater.value.y = t;
      LCU.uLcCloudOff.value.set(cloudOff.x + t * 0.0072 * LCU.uLcWind.value.x, cloudOff.y + t * 0.0072 * LCU.uLcWind.value.y);   // ~7 m/s of drift
      let bi = 0;
      for (const fl of flocks) {
        const u = fl.userData, a = t * u.spd + u.ph;
        fl.position.set(u.cx + Math.cos(a) * u.fr * 6, u.cy + Math.sin(a * 0.7) * 7, u.cz + Math.sin(a) * u.fr * 6);
        for (const s of fl.children) { bPos[bi++] = fl.position.x + (s.userData.ix - fl.children.length / 2) * 4.5; bPos[bi++] = fl.position.y + Math.sin(t * 6 + s.userData.ph) * 1.6; bPos[bi++] = fl.position.z + (s.userData.ix % 2) * 3; }
      }
      bGeo.attributes.position.needsUpdate = true;
    });

    // ── P1.10 (SKY lane, Wave 4): altitude-scaled fog ───────────────────────────
    // FogExp2.density is a plain uniform, so thinning the haze with camera height needs NO shader recompile (measured: a
    // runtime density change leaves the program count unchanged; forcing a real height-fog shader recompiled 1,501
    // materials). Full density at/below FOG_LO m above the terrain (ground play is unchanged), FOG_MIN of it from FOG_HI m
    // up, smoothstep between: from the plane and the glide the island reads crisply out to the coast instead of a milky haze.
    // Yields to: the menu / lobby (hud.js owns that fog), and player.js underwaterFx while submerged (it owns density then
    // and restores fogSurface.density == K.fog itself on surfacing, which this updater then re-scales).
    const FOG_LO = 40, FOG_HI = 250, FOG_MIN = 0.5;
    trackUpdater(() => {
      const fog = W.scene.fog, cam = W.camera, ph = W.phase;
      if (!fog || !cam || (ph !== "drop" && ph !== "match" && ph !== "over")) return;
      if (W._underwater || W._uw > 0.001) return;
      const ag = cam.position.y - Math.max(heightAt0(cam.position.x, cam.position.z), waterY);   // metres above terrain / water
      const u = ag <= FOG_LO ? 0 : ag >= FOG_HI ? 1 : (ag - FOG_LO) / (FOG_HI - FOG_LO);
      fog.density = K.fog * (1 - (1 - FOG_MIN) * (u * u * (3 - 2 * u)));
    });

    // ── WATER BLINK FROM ALTITUDE, part 2 (owner 2026-11-24, gate p23_waterblink): the depth buffer's resolution at range is ~ d^2 / near,
    // and with the kernel's 0.1 m near plane a beach seen from the drop (300-1500 m away) resolves only 5 cm - 1.3 m of depth, coarser than
    // the water over the sand at the foam lip: with the sea subdivided (above) the lip still sparkled between water and seabed (0.16 % of
    // the water pixels per frame; 0.01 % with a 1 m near plane). While the camera's focus is GLIDING (free fall / canopy: the camera rides
    // 9-10 m behind the diver, nothing of the world within metres of it) the near plane grows with the height over the ground / water,
    // 0.1 m at <= 30 m to 1.0 m from 120 m up: 10x the depth resolution where the whole island is in view. On the ground (first person,
    // ADS, a wall at the camera) it is the kernel's own near plane, untouched. No shader / draw cost (a projection matrix the camera
    // rebuilds every frame anyway). The far plane is unchanged.
    const NEAR_AG0 = 30, NEAR_AG1 = 120, NEAR_HI = 1.0;
    if (W.kernel._nearGround == null) W.kernel._nearGround = W.camera ? W.camera.near : 0.1;
    const glideNear = () => {
      const cam = W.camera, f = W._camFocus || W.player, n0 = W.kernel._nearGround;
      if (!cam) return null;
      let n = n0;
      if (f && f.gliding && !W._underwater) {
        const ag = cam.position.y - Math.max(heightAt0(cam.position.x, cam.position.z), waterY);
        const u = Math.max(0, Math.min(1, (ag - NEAR_AG0) / (NEAR_AG1 - NEAR_AG0)));
        n = n0 + (NEAR_HI - n0) * u;
      }
      if (Math.abs(cam.near - n) > 1e-4) { cam.near = n; cam.updateProjectionMatrix(); }
      return n;
    };
    trackUpdater(glideNear);
    W._lcGlideNear = glideNear;      // (the harness re-applies it after placing a pinned camera: p23_waterblink)
  }

  // ── constant texel density ────────────────────────────────────────────────
  // BoxGeometry gives every face UV 0..1 no matter how big the box is, and all
  // boxes of a colour merge into ONE mesh sharing ONE brick/panel texture. So a
  // 0.22m lamp post wore the entire brick pattern crushed onto it while a 24m
  // warehouse wall wore that same pattern stretched across the whole face — the
  // texture read as noise up close and as flat colour at distance. Rescaling UVs
  // by world size gives every surface the same metres-per-tile.
  // Vertex order for a 1-segment box is +X,-X,+Y,-Y,+Z,-Z, 4 verts per face.
  const UV_FACE_SPANS = [[2, 1], [2, 1], [0, 2], [0, 2], [0, 1], [0, 1]];   // indices into [w,h,d]
  function scaleBoxUV(geo, w, h, d, tile) {
    const uv = geo.attributes.uv;
    if (!uv || uv.count < 24) return;                    // not a plain 1-segment box
    const dim = [w, h, d];
    for (let f = 0; f < 6; f++) {
      const su = dim[UV_FACE_SPANS[f][0]] / tile, sv = dim[UV_FACE_SPANS[f][1]] / tile;
      for (let i = f * 4; i < f * 4 + 4; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    }
    uv.needsUpdate = true;
  }
  const STRUCT_TILE = 2.6;    // metres of wall per brick/panel tile
  let structTile = STRUCT_TILE;   // D2: the Savanna city sets this per building (1.9 / 2.6 / 3.6 / 5.0 m: small brick, the default, big panels, render) - one texture, four looks, no extra draw call
  const ROAD_TILE = 6.0;      // asphalt tiles slower — it is a broad flat surface

  // ── structures: batched boxes + colliders ─────────────────────────────────
  const PT = await propTablePromise;    // baked prop collider table (null = legacy fixed-radius prop colliders)
  // r5/cars: a car model's baked table entry (base contact outline + body / cabin rects, metres); a page whose table did not load (or predates the cars) uses one
  // sedan-sized box, the way a prop without its table falls back to its legacy box
  const CAR_FALLBACK_TAB = Object.freeze({ base: [[-0.85, -1.45], [0.85, -1.45], [0.85, 1.45], [-0.85, 1.45]], parts: [{ t: "rect", c: [0, 0], h: [1.0, 2.3], top: 1.45 }] });
  const carTab = (model) => (PT && PT.cars && PT.cars[model]) || CAR_FALLBACK_TAB;
  /** a town-kit street car ("cars/<type>" entry of city.kit, its y the road it stands on) as a car instance: the realistic model standing in for its kit type */
  function kitCarItem(e) {
    const a = assignCar(mapId, "kit", e.x, e.z, e.type, e.tint != null ? e.tint : null);
    return { x: e.x, y: e.y, z: e.z, s: 1, ry: Number.isInteger(e.rot) ? e.rot * Math.PI / 2 : (e.rot || 0), tx: 0, tz: 0, set: true, cset: "kit", kitType: e.type, model: a.model, paint: a.paint };
  }
  const colliders = [];             // mkCollider(): {kind:'box'|'ramp', minX..maxZ, dir, prop, idx, hp, dead, _qs}
  const batches = {};               // colorHex -> geometry list
  // WAVE 7: where addBox / addRamp / addFenceBoard put their geometry. The legacy structures (landmarks, huts, props' ramps) go to `batches` - ONE mesh per
  // texture kind for the whole map. Savanna's town and compound buildings go to a sink per DISTRICT (a town, or a 200 m cell of compounds), merged into
  // meshes of their own with their own bounding spheres: three culls a district that is off screen, and the shadow camera (+-55 m around the player)
  // draws only the districts it can see instead of every building of the map. `cap` (set by towerTurn) also collects what a generator just emitted.
  let sink = batches, cap = null;
  const districtSinks = new Map();  // district id -> batch set (insertion order = build order)
  const distParts = new Map();      // Wave 7b (themed maps): compound-cell district id -> [[x, z, r], ...] of its compounds (the shadow test reads them, not the 600 m cell's sphere)
  function useDistrict(id) {
    let sk = districtSinks.get(id);
    if (!sk) districtSinks.set(id, sk = {});
    sink = sk;
  }
  function pushGeo(key, geo) {
    const l = sink[key];
    if (l) l.push(geo); else sink[key] = [geo];
    if (cap) cap.push(geo);
  }
  // LC-52: what a structure collider is MADE of, for surfaceAt (a side table keyed by the collider object: the colliders keep their one hidden class, see
  // mkCollider). From the texture kind the geometry is drawn with: planks / shingles -> wood, metal -> metal, block / plaster -> concrete; the brick / stone
  // grain ("s") by its colour: a warm, saturated tint (the huts' and docks' timber) -> wood, otherwise stone.
  const colSurf = new Map();
  const _tsC = new THREE.Color();
  function surfOfTex(tex, color) {
    if (tex === "plank" || tex === "shingle") return "wood";
    if (tex === "metal") return "metal";
    if (tex === "block" || tex === "stucco") return "concrete";
    try { _tsC.set(color); } catch (e) { return "stone"; }
    const mx = Math.max(_tsC.r, _tsC.g, _tsC.b), mn = Math.min(_tsC.r, _tsC.g, _tsC.b);
    return mx > 0.02 && (mx - mn) / mx > 0.35 && _tsC.r >= _tsC.b ? "wood" : "stone";
  }
  function tagSurf(n0, tex, color) {
    if (n0 >= colliders.length) return;
    const sf = surfOfTex(tex, color);
    for (let i = n0; i < colliders.length; i++) colSurf.set(colliders[i], sf);
  }
  // Axis-aligned colliders for a (possibly yawed) box. A quarter turn is exact. Any other yaw used to become ONE AABB of the rotated box: 8.4 m
  // of invisible wall beside the 18 m shipwreck hull, 1,100-2,500 m2 of phantom collider per match, and the invisible walkable floor beside
  // a rotated pier deck. Contract C-COLL: no OBB narrowphase and no new collider shape, so the box is cut into small AABBs whose union hugs
  // it. The error of an AABB piece against the rotated box is at most its edge / 2 (a 1 m cell turned 45 degrees pokes out 0.5 m), so
  //   * a THIN box (<= 1 m across: walls, planks, log piles) is a chain of <= 1 m segments along its length, same height;
  //   * a WIDE box (the hull, a pier deck) is cut into strips <= 0.5 m deep across the SHORTER of its two extents, each strip as wide as the
  //     box is inside that slice (a strip's error is at most its depth, whatever the angle of the box's edges).
  // What is left over is a staircase of at most ~0.5 m (was up to 8.4 m).
  function boxColliders(cx, cy, cz, w, h, d, rotY) {
    let c = Math.cos(rotY), s = Math.sin(rotY);
    if (Math.abs(s) < 1e-9) s = 0;
    if (Math.abs(c) < 1e-9) c = 0;
    const y0 = cy - h / 2, y1 = cy + h / 2;
    if (s === 0 || c === 0) {
      const hw = (Math.abs(c) * w + Math.abs(s) * d) / 2, hd = (Math.abs(s) * w + Math.abs(c) * d) / 2;
      colliders.push(mkCollider("box", cx - hw, cx + hw, y0, y1, cz - hd, cz + hd, -1, null, -1, 0));
      return;
    }
    if (Math.min(w, d) <= 1.0) {                                           // thin: chain along the long axis
      const longX = w >= d, L = longX ? w : d, n = Math.max(1, Math.ceil(L - 1e-9));
      const sa = L / n / 2, sb = (longX ? d : w) / 2;                                      // segment half-length (along) / half-width (across)
      const ax = Math.abs(c) * (longX ? sa : sb) + Math.abs(s) * (longX ? sb : sa);      // AABB half extents of one segment
      const az = Math.abs(s) * (longX ? sa : sb) + Math.abs(c) * (longX ? sb : sa);
      for (let k = 0; k < n; k++) {
        const u = -L / 2 + (k + 0.5) * (L / n);                                            // offset along the long axis, box-local
        const ox = longX ? u * c : u * s, oz = longX ? -u * s : u * c;                    // rotateY(rotY): x' = x c + z s, z' = -x s + z c
        colliders.push(mkCollider("box", cx + ox - ax, cx + ox + ax, y0, y1, cz + oz - az, cz + oz + az, -1, null, -1, 0));
      }
      return;
    }
    // wide: strips across the shorter AABB extent. Corners of the rotated rectangle:
    const P = [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]].map(([lx, lz]) => [cx + lx * c + lz * s, cz - lx * s + lz * c]);
    const ex = (Math.abs(c) * w + Math.abs(s) * d), ez = (Math.abs(s) * w + Math.abs(c) * d);
    const U = ex <= ez ? 0 : 1, V = 1 - U;                                 // U = the slicing axis (0 = x, 1 = z)
    let umin = Infinity, umax = -Infinity;
    for (const q of P) { if (q[U] < umin) umin = q[U]; if (q[U] > umax) umax = q[U]; }
    const n = Math.min(64, Math.max(1, Math.ceil((umax - umin) / 0.5 - 1e-9)));
    const rangeAt = (u, out) => {                                          // [vmin, vmax] of the rectangle on the line U = u
      for (let i = 0; i < 4; i++) {
        const a = P[i], b = P[(i + 1) % 4];
        if (a[U] === b[U]) { if (a[U] === u) { out[0] = Math.min(out[0], a[V], b[V]); out[1] = Math.max(out[1], a[V], b[V]); } continue; }
        if ((a[U] - u) * (b[U] - u) > 0) continue;
        const t = (u - a[U]) / (b[U] - a[U]), v = a[V] + t * (b[V] - a[V]);
        if (v < out[0]) out[0] = v;
        if (v > out[1]) out[1] = v;
      }
    };
    for (let k = 0; k < n; k++) {
      const u0 = umin + (umax - umin) * k / n, u1 = umin + (umax - umin) * (k + 1) / n, r = [Infinity, -Infinity];
      rangeAt(u0, r); rangeAt(u1, r);
      for (const q of P) if (q[U] > u0 && q[U] < u1) { if (q[V] < r[0]) r[0] = q[V]; if (q[V] > r[1]) r[1] = q[V]; }
      if (!(r[1] > r[0])) continue;
      if (U === 0) colliders.push(mkCollider("box", u0, u1, y0, y1, r[0], r[1], -1, null, -1, 0));
      else colliders.push(mkCollider("box", r[0], r[1], y0, y1, u0, u1, -1, null, -1, 0));
    }
  }
  function addBox(cx, cy, cz, w, h, d, color, opts) {
    opts = opts || {};
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUV(geo, w, h, d, structTile);
    if (opts.rotY) geo.rotateY(opts.rotY);
    geo.translate(cx, cy, cz);
    // batch key carries the texture KIND (opts.tex: shingle/plank/metal/block;
    // default "s" = the struct brick) — the merge loop below splits it back out
    const bkey = color + "|" + (opts.tex || "s");
    pushGeo(bkey, geo);
    if (opts.collide !== false) {
      const n0 = colliders.length; boxColliders(cx, cy, cz, w, h, d, opts.rotY || 0); tagSurf(n0, opts.tex || "s", color);
      if (opts.r5) for (let i = n0; i < colliders.length; i++) r5Solid.push(colliders[i]);     // (r5/walls: a piece this build made solid, see r5Solid)
    }
  }
  // addBox rotates a box about its OWN centre (rotateY then translate on an
  // origin-centred BoxGeometry), so a caller that also wants the box MOVED around
  // an anchor has to rotate the offset itself. house() passed pre-offset WORLD
  // centres, so its rot was applied to the slabs but never to their positions:
  // Palm Bay (town along:"z", rot ±PI/2) came out as a pinwheel of loose
  // intersecting planks under a mismatched roof, and rot=PI — a geometric no-op on
  // a symmetric box — left the door gap on +Z, so every x-aligned town presented a
  // blank wall to its own street on one side. ax/az = anchor, dx/dz = LOCAL offset.
  function addBoxR(ax, az, dx, dz, cy, w, h, d, color, rot, opts) {
    const c = Math.cos(rot), s = Math.sin(rot);   // matches THREE rotateY: x' = x·cos + z·sin, z' = -x·sin + z·cos
    addBox(ax + dx * c + dz * s, cy, az - dx * s + dz * c, w, h, d, color, Object.assign({ rotY: rot }, opts || {}));
  }
  function addRamp(cx, cy, cz, w, h, d, dir, color) {
    // w = width across, d = run length along the travel axis, h = climb.
    // The rendered slab MUST rise the same way supportAt's math does
    // (dir 0=+X, 1=−X, 2=+Z, 3=−Z) — the old version rendered dir 2/3
    // inverted and dir 0/1 flat, so players "walked inside walls" while the
    // (correct) collider carried them.
    const run = Math.sqrt(d * d + h * h);
    const geo = new THREE.BoxGeometry(w, 0.3, run);
    scaleBoxUV(geo, w, 0.3, run, STRUCT_TILE);
    geo.rotateX(-Math.atan2(h, d));              // +Z end rises
    if (dir === 0) geo.rotateY(Math.PI / 2);     // up-end → +X
    else if (dir === 1) geo.rotateY(-Math.PI / 2); // up-end → −X
    else if (dir === 3) geo.rotateY(Math.PI);    // up-end → −Z
    geo.translate(cx, cy + h / 2, cz);
    pushGeo(color + "|s", geo);   // ramps keep the struct grain
    // collider footprint: run axis is X for dir 0/1, Z for dir 2/3
    const hx = (dir === 0 || dir === 1) ? d / 2 : w / 2;
    const hz = (dir === 0 || dir === 1) ? w / 2 : d / 2;
    colliders.push(mkCollider("ramp", cx - hx, cx + hx, cy, cy + h, cz - hz, cz + hz, dir, null, -1, 0));
    tagSurf(colliders.length - 1, "s", color);
  }
  // C-RAMP authoring (Wave 5, lane 5A). A ramp is a 0.3 m sloped slab: walkable from its low edge, 45 degrees at most, and it must meet the
  // thing it climbs to. The old call sites passed the height at the BUILDING CENTRE as the ramp's foot, so on any slope the low edge hung
  // in the air or was buried (start step > 0.55 m on 11 / 22 / 14 ramps of 83 / 222 / 70, up to 5.9 m), 17-39 ramps per map climbed
  // steeper than 45 degrees (a ranger tower: 11.3 m in 6.4 m = 60), and the tops stopped short of the deck or at its face.
  // addRampSnap takes the deck FACE: (faceX, faceZ) = the centre of the edge the ramp climbs onto, `topY` = the surface it lands on, `run` = the
  // preferred length, `dir` = the direction it rises (0 +X, 1 -X, 2 +Z, 3 -Z). It puts the low edge on the lowest ground under the foot (5 points
  // across the width, on the edge and 0.3 m beyond it: lip <= 0.02 m), lengthens the run until the slope is <= 45 degrees (the foot moves out
  // and the ground there is re-read; 4 passes), and runs the high end `o` metres ONTO the deck. `o` is the most the capsule can still walk
  // over: the deck's side face is a wall for a capsule (r 0.45) whose feet are more than STEP_UP (0.55) under the deck top, and at the moment
  // it touches that face the ramp is (o + 0.45) x slope under the top, so o = 0.5 / slope - 0.45, clamped to 0.02 .. 0.3 (walked with the real
  // mover: 0.2 m of overlap on a 43-degree ramp left every ranger-tower leg 0.03 m short of the landing). `opts.o` overrides (0 = the ramp
  // ends exactly at the face, e.g. beside a roof edge it is stepped onto sideways), `opts.keepRun` (inside a building, where the length is
  // fixed) only snaps the foot, `opts.cy` fixes the foot height (a landing slab, a floor), `opts.maxCy` caps it (a ground-floor stair under
  // a slab: its stairwell hole is placed for a ramp that starts at the BUILDING-CENTRE height, and a foot raised 0.9 m above that leaves a
  // climber's head 0.05 m into the slab edge before the hole: walked, the Mill tower stair on a slope stopped 1.8 m short). Returns { cy, rise, run, cx, cz }.
  const RAMP_DIR = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const rectsMeet = (a, b) => !(a[1] <= b[0] || a[0] >= b[1] || a[3] <= b[2] || a[2] >= b[3]);   // two [x0, x1, z0, z1] rectangles overlap
  const rampOverlap = (slope) => Math.min(0.3, Math.max(0.02, 0.5 / Math.max(0.05, slope) - 0.45));
  function addRampSnap(faceX, faceZ, w, topY, run, dir, color, opts) {
    const rp = planRampSnap(faceX, faceZ, w, topY, run, dir, opts);
    addRamp(rp.cx, rp.cy, rp.cz, w, rp.rise, rp.run, dir, color);
    return rp;
  }
  // The ramp addRampSnap would build, without building it (pure: reads the terrain only): { cy, rise, run, cx, cz } (cx, cz = the centre).
  // A caller that must know where a ramp will run BEFORE it lays other things out (the container yard) plans first and adds after.
  function planRampSnap(faceX, faceZ, w, topY, run, dir, opts) {
    opts = opts || {};
    const dx = RAMP_DIR[dir][0], dz = RAMP_DIR[dir][1], px = -dz, pz = dx;
    let r = run, cy = topY - 1;
    for (let pass = 0; pass < 4; pass++) {
      const fx = faceX - dx * r, fz = faceZ - dz * r;
      let g = Infinity;
      for (let k = 0; k < 5; k++) for (const o of [0, 0.3]) g = Math.min(g, heightAt0(fx + px * (k / 4 - 0.5) * w - dx * o, fz + pz * (k / 4 - 0.5) * w - dz * o));
      cy = opts.cy != null ? opts.cy : opts.maxCy != null ? Math.min(g, opts.maxCy) : g;
      const rise = Math.max(0.3, topY - cy);
      if (opts.keepRun || rise <= r + 1e-6) break;               // already <= 45 degrees
      r = rise * 1.02;
    }
    const rise = Math.max(0.3, topY - cy), o = opts.o != null ? opts.o : rampOverlap(rise / r);
    const run2 = r + o, cx = faceX + dx * o - dx * run2 / 2, cz = faceZ + dz * o - dz * run2 / 2;   // the foot stays where it was; the high end moves o past the face
    return { cy, rise, run: run2, cx, cz };
  }
  // The lowest ground under an axis-aligned rectangle (centre + 4 corners), and a vertical post that reaches down to it: legs, stilts and poles
  // were cut at ONE height sampled at the structure's centre, so on a slope the downhill ones hung in the air.
  const gMinRect = (x, z, hx, hz) => Math.min(heightAt0(x, z), heightAt0(x - hx, z - hz), heightAt0(x + hx, z - hz), heightAt0(x - hx, z + hz), heightAt0(x + hx, z + hz));
  function addStilt(x, z, w, top, color, collide) {
    const g0 = gMinRect(x, z, w / 2, w / 2) - 0.06;
    addBox(x, (g0 + top) / 2, z, w, top - g0, w, color, collide ? undefined : { collide: false });
  }
  // A cosmetic board between two world points, standing on the ground at both ends: a box h tall and t thick whose long axis follows the 3D
  // vector a -> b (pitched with the ground, never rolled), no collider. Fences used to be ONE level box per side, 22 m (paddock) to 150 m (farm)
  // long, at the height of its midpoint: floating at one end and buried at the other on any slope (up to 5.7 m of float at the far end).
  const fencedAreas = [];                       // r5/walls: every solid fence ring as built ({kind, ...}, read-only: the wallsolid gate's reach rows)
  const _fbM = new THREE.Matrix4(), _fbU = new THREE.Vector3(), _fbN = new THREE.Vector3(), _fbS = new THREE.Vector3(), _fbUp = new THREE.Vector3(0, 1, 0);
  // (the timber framing of the structures - the diagonal braces and girts - is drawn with this: cosmetic, no collider. The SOLID fences are fencePanel below.)
  function addFenceBoard(ax, ay, az, bx, by, bz, h, t, color) {
    const L = Math.hypot(bx - ax, by - ay, bz - az);
    if (L < 1e-3) return;
    _fbU.set((bx - ax) / L, (by - ay) / L, (bz - az) / L);
    _fbN.copy(_fbUp).addScaledVector(_fbU, -_fbU.y).normalize();            // "up", perpendicular to the board's long axis
    _fbS.crossVectors(_fbU, _fbN);
    const geo = new THREE.BoxGeometry(L, h, t);
    scaleBoxUV(geo, L, h, t, STRUCT_TILE);
    geo.applyMatrix4(_fbM.makeBasis(_fbU, _fbN, _fbS));
    geo.translate((ax + bx) / 2 + _fbN.x * h / 2, (ay + by) / 2 + _fbN.y * h / 2, (az + bz) / 2 + _fbN.z * h / 2);
    pushGeo(color + "|s", geo);
  }
  // ── SOLID FENCES (r5/walls; round 2 after the review, 2026-12-09) ───────────────────────────────────────────────────────────────────────────────────
  // (owner 2026-12-08 "you missed basic collisions with the walls around some towns": a fence panel collides - walk, bullets, the bots' grid all read map.colliders)
  // A solid fence is BUILT ON THE FINAL GROUND. Its panels used to be cut while the map was generated, on heightAt0 = field.liveLat (the ground + the pads
  // registered SO FAR), and the hut / silo / road pads registered after it moved the ground under it by up to 2.6 m (reviewer, deepwood s4242 paddock: boards
  // 1.4 m in the air on one side, buried on the other, a 2.4-3.1 m collider wall nobody could hop). addFence now only RECORDS the run (fenceJobs) and a provisional
  // footprint (fenceProv: openSpot keeps a generation-time loot point out of it, as it did); buildFences() cuts the panels right after the bake, on the ground the
  // players stand on (field.at). Each panel (<= 3 m) is a board SHEARED to the ground: vertical ends, its bottom and top edges follow the slope (no lean, nothing
  // past its ends), and
  //   * its bottom never stands above the ground anywhere along it (sampled every FENCE_STEP across its 0.2 m thickness, sunk FENCE_SINK; a dip under the
  //     straight line between its feet sinks the whole board): a fence never floats;
  //   * its COLLIDER top never stands more than FENCE_HOP over the LOWER ground 0.6 m to either side (a fence never traps: jump apex 1.38 m, gate bar 1.30);
  //   * its top stands >= FENCE_VIS over the HIGHER ground 0.3 / 0.6 m to either side at every sample: it still reads as a fence, and from the uphill side it is
  //     a wall to the mover and the bots' planner, never a step (STEP_UP 0.55: a 0.59 m step-over on a hillside paddock was planned by the bots and not walkable).
  // A panel that cannot meet all three is halved (stepped panels) down to FENCE_MIN_PANEL; a piece that still cannot is LEFT OUT (a gap in the fence, never a
  // wall in the air): fenceStats counts both. The colliders: a chain of AABBs FENCE_COL_T (0.3 m) thick (the 0.2 m board widened: a capsule never tunnels it at
  // a sprint tick, a bullet's slab test never slips through a seam), each <= 1 m of run and <= FENCE_SEG_RISE of rise, from the board's bottom to its top (the
  // higher end of the segment + H): no collider stands more than FENCE_SEG_RISE over the drawn board.
  const FENCE_SOLID = true;
  const FENCE_COL_T = 0.3, FENCE_HOP = 1.24, FENCE_VIS = 0.65, FENCE_MIN_PANEL = 0.75, FENCE_SEG_RISE = 0.1, FENCE_SINK = 0.05, FENCE_STEP = 0.1;
  const fenceJobs = [], fenceProv = [];         // the solid runs, cut after the bake; the provisional footprints openSpot reads until then
  const fenceStats = { runs: 0, panels: 0, split: 0, dropped: 0, droppedM: 0, at: [] };       // (at: the first pieces left out, [x, z, length])
  const r5Solid = [];                           // every collider r5/walls made solid (fences, yard pieces, landmark pieces): the loot clearance pass and the gates read it
  const _fpM = new THREE.Matrix4(), _fpX = new THREE.Vector3(), _fpY = new THREE.Vector3(0, 1, 0), _fpZ = new THREE.Vector3();
  /** the panel a -> b fitted to the final ground, or null when no board of this length can meet the three rules */
  function fencePlan(ax, az, bx, bz, h, t, endA, endB) {
    const Lh = Math.hypot(bx - ax, bz - az);
    if (Lh < 1e-3) return null;
    const ux = (bx - ax) / Lh, uz = (bz - az) / Lh, px = -uz, pz = ux, m = Math.max(2, Math.ceil(Lh / FENCE_STEP - 1e-9)), ht = t / 2;
    const GU = new Float64Array(m + 1), GB = new Float64Array(m + 1), GS = new Float64Array(m + 1);
    for (let i = 0; i <= m; i++) {
      const u = i / m, x = ax + (bx - ax) * u, z = az + (bz - az) * u, g = heightAt0(x, z);
      const gt = Math.min(g, heightAt0(x + px * ht, z + pz * ht), heightAt0(x - px * ht, z - pz * ht));                      // under the board's thickness
      const g1 = heightAt0(x + px * 0.6, z + pz * 0.6), g2 = heightAt0(x - px * 0.6, z - pz * 0.6);
      GB[i] = gt; GS[i] = Math.min(gt, g1, g2);                                                                                 // the lower ground beside it
      GU[i] = Math.max(g, g1, g2, heightAt0(x + px * 0.3, z + pz * 0.3), heightAt0(x - px * 0.3, z - pz * 0.3));                // the higher ground beside it
    }
    // (an END of the RUN is a corner or a gate post: the lowest ground all round it, 0.6 / 0.85 m out on 16 headings - a player beside the OTHER run of a
    // corner, or in the gate, stands there)
    for (const i of [0, m]) {
      if (!(i ? endB : endA)) continue;
      const x = i ? bx : ax, z = i ? bz : az;
      for (let k = 0; k < 16; k++) { const c = Math.cos(k * Math.PI / 8), sn = Math.sin(k * Math.PI / 8); GS[i] = Math.min(GS[i], heightAt0(x + c * 0.6, z + sn * 0.6), heightAt0(x + c * 0.85, z + sn * 0.85)); }
    }
    let ya = GB[0] - FENCE_SINK, yb = GB[m] - FENCE_SINK, d = 0;
    for (let i = 1; i < m; i++) { const over = ya + (yb - ya) * (i / m) - (GB[i] - FENCE_SINK); if (over > d) d = over; }
    ya -= d; yb -= d;
    const nSeg = Math.max(1, Math.ceil(Lh - 1e-9), Math.ceil(Math.abs(yb - ya) / FENCE_SEG_RISE - 1e-9));
    const segTop = (k) => Math.max(ya + (yb - ya) * (k / nSeg), ya + (yb - ya) * ((k + 1) / nSeg));
    let Hmax = Infinity;
    for (let i = 0; i <= m; i++) {
      const s = i * nSeg / m, k0 = Math.max(0, Math.ceil(s - 1e-9) - 1), k1 = Math.min(nSeg - 1, Math.floor(s + 1e-9));     // the segment(s) holding sample i
      const top = Math.max(segTop(k0), segTop(k1));
      Hmax = Math.min(Hmax, GS[i] + FENCE_HOP - top);
    }
    const H = Math.min(h + d, Hmax);
    for (let i = 0; i <= m; i++) if (ya + (yb - ya) * (i / m) + H - GU[i] < FENCE_VIS - 1e-9) return null;
    return { Lh, ux, uz, px, pz, ya, yb, H, nSeg };
  }
  function fencePanel(ax, az, bx, bz, P, t, color) {
    const { Lh, ux, uz, px, pz, ya, yb, H, nSeg } = P;
    const geo = new THREE.BoxGeometry(Lh, H, t);
    scaleBoxUV(geo, Math.hypot(Lh, yb - ya), H, t, STRUCT_TILE);
    geo.applyMatrix4(_fpM.makeBasis(_fpX.set(ux, (yb - ya) / Lh, uz), _fpY, _fpZ.set(px, 0, pz)));                       // the shear: x along the run and up the slope, y straight up
    geo.translate((ax + bx) / 2, (ya + yb) / 2 + H / 2, (az + bz) / 2);
    pushGeo(color + "|s", geo);
    fenceStats.panels++;
    if (!FENCE_SOLID) return;
    const n0 = colliders.length, ex = Math.abs(uz) * FENCE_COL_T / 2, ez = Math.abs(ux) * FENCE_COL_T / 2;
    for (let k = 0; k < nSeg; k++) {
      const u0 = k / nSeg, u1 = (k + 1) / nSeg;
      const x0 = ax + (bx - ax) * u0, z0 = az + (bz - az) * u0, y0 = ya + (yb - ya) * u0, x1 = ax + (bx - ax) * u1, z1 = az + (bz - az) * u1, y1 = ya + (yb - ya) * u1;
      const c = mkCollider("box", Math.min(x0, x1) - ex, Math.max(x0, x1) + ex, Math.min(y0, y1), Math.max(y0, y1) + H, Math.min(z0, z1) - ez, Math.max(z0, z1) + ez, -1, null, -1, 0);
      colliders.push(c); r5Solid.push(c);
    }
    tagSurf(n0, "s", color);
  }
  function fenceFit(ax, az, bx, bz, h, t, color, depth, endA, endB) {
    const P = fencePlan(ax, az, bx, bz, h, t, endA, endB);
    if (P) { fencePanel(ax, az, bx, bz, P, t, color); return; }
    const Lh = Math.hypot(bx - ax, bz - az);
    if (Lh / 2 >= FENCE_MIN_PANEL - 1e-9 && depth < 6) {
      fenceStats.split++;
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      fenceFit(ax, az, mx, mz, h, t, color, depth + 1, endA, false); fenceFit(mx, mz, bx, bz, h, t, color, depth + 1, false, endB);
      return;
    }
    fenceStats.dropped++; fenceStats.droppedM += Lh; if (fenceStats.at.length < 24) fenceStats.at.push([Math.round((ax + bx) * 50) / 100, Math.round((az + bz) * 50) / 100, Math.round(Lh * 100) / 100]);
  }
  // a fence run in <= 3 m panels; SOLID since r5/walls (every caller leaves a gate: see the call sites). Recorded now, cut on the final ground by buildFences.
  function addFence(x0, z0, x1, z1, h, t, color) {
    fenceJobs.push([x0, z0, x1, z1, h, t, color]);
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 3)), L = Math.hypot(x1 - x0, z1 - z0) || 1, ex = Math.abs(z1 - z0) / L * FENCE_COL_T / 2, ez = Math.abs(x1 - x0) / L * FENCE_COL_T / 2;
    for (let k = 0; k < n; k++) {                // (provisional, generation time only: where the panel would stand on the ground known so far)
      const ax = x0 + (x1 - x0) * k / n, az = z0 + (z1 - z0) * k / n, bx = x0 + (x1 - x0) * (k + 1) / n, bz = z0 + (z1 - z0) * (k + 1) / n;
      const ya = heightAt0(ax, az) - FENCE_SINK, yb = heightAt0(bx, bz) - FENCE_SINK;
      fenceProv.push({ minX: Math.min(ax, bx) - ex, maxX: Math.max(ax, bx) + ex, minY: Math.min(ya, yb), maxY: Math.max(ya, yb) + h, minZ: Math.min(az, bz) - ez, maxZ: Math.max(az, bz) + ez });
    }
  }
  function buildFences() {
    for (const [x0, z0, x1, z1, h, t, color] of fenceJobs) {
      fenceStats.runs++;
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 3));
      for (let k = 0; k < n; k++) fenceFit(x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n, x0 + (x1 - x0) * (k + 1) / n, z0 + (z1 - z0) * (k + 1) / n, h, t, color, 0, k === 0, k === n - 1);
    }
    fenceJobs.length = 0; fenceProv.length = 0;
  }
  // a square fence of half side F round (cx, cz) with ONE gate of width g in the middle of its +Z side (r5/walls: a solid paddock / field fence must never seal
  // a bot in or out; the hut / barn doors face +Z)
  function addFenceSquareGated(cx, cz, F, h, t, color, g) {
    addFence(cx - F, cz - F, cx + F, cz - F, h, t, color);
    addFence(cx - F, cz + F, cx - g / 2, cz + F, h, t, color);
    addFence(cx + g / 2, cz + F, cx + F, cz + F, h, t, color);
    addFence(cx - F, cz - F, cx - F, cz + F, h, t, color);
    addFence(cx + F, cz - F, cx + F, cz + F, h, t, color);
    fencedAreas.push({ kind: "square", x: cx, z: cz, F, gate: [cx, cz + F], gateW: g });
  }

  // A square floor slab MINUS a rectangular stairwell hole (world coords), built
  // as ≤4 border strips so the hole has no geometry AND no collider — the player
  // can climb an interior ramp up through it. Falls back to a full slab if the
  // hole misses the footprint.
  function addSlabHole(cx, cy, cz, size, thick, color, hx0, hx1, hz0, hz1) {
    const x0 = cx - size / 2, x1 = cx + size / 2, z0 = cz - size / 2, z1 = cz + size / 2;
    hx0 = Math.max(x0, hx0); hx1 = Math.min(x1, hx1); hz0 = Math.max(z0, hz0); hz1 = Math.min(z1, hz1);
    if (hx1 <= hx0 || hz1 <= hz0) { addBox(cx, cy, cz, size, thick, size, color); return; }
    if (hx0 > x0) addBox((x0 + hx0) / 2, cy, cz, hx0 - x0, thick, size, color);              // left of hole
    if (hx1 < x1) addBox((hx1 + x1) / 2, cy, cz, x1 - hx1, thick, size, color);              // right of hole
    if (hz0 > z0) addBox((hx0 + hx1) / 2, cy, (z0 + hz0) / 2, hx1 - hx0, thick, hz0 - z0, color); // in front of hole
    if (hz1 < z1) addBox((hx0 + hx1) / 2, cy, (hz1 + z1) / 2, hx1 - hx0, thick, z1 - hz1, color); // behind hole
  }

  const lootPoints = [];
  const chestPoints = [];
  // loot.js clamps anything that would SINK (spawnItem/spawnChest both Math.max
  // against heightAt), but it has no notion of the waterline at all — measured over
  // 300 seeds, 64% of Palm Bay's, 40% of Lakeside Cabins' and 39% of Banana Farm's
  // town chests spawned under the sea. Guarding on the AUTHORED y rather than on the
  // ground under it is deliberate: it drops the submerged town/farm placements while
  // keeping every INTENTIONAL over-water one — pier loot sits at waterY+1.1, the
  // stilt hut's at waterY+0.85/0.95 and the shipwreck's at waterY+0.8 and +3.4.
  // C-PAD: loot authored `heightAt0(x, z) + offset` was authored against the generation-time ground (analytic + the pads registered so far),
  // and the ground players stand on is the baked lattice, up to a few cm different between lattice nodes. lootG/chestG keep the ground each
  // point was authored on; after the bake a point that sat 0-1 m above it (terrain loot) is re-seated by the difference, so a floor item
  // or a chest rests on the ground it will be tested against. Loot on a floor, a roof or a pad is unchanged (its ground did not move).
  const lootG = [], chestG = [];
  function loot(x, y, z, poi) { if (y < waterY + 0.4) return; lootPoints.push({ x, y, z, kind: "floor", poi }); lootG.push(heightAt0(x, z)); }
  function chest(x, y, z, poi) { if (y < waterY + 0.4) return; chestPoints.push({ x, y, z, kind: "chest", poi }); chestG.push(heightAt0(x, z)); }

  // — building generators (shared) —
  function hut(x, z, w, d, rot, color, poi) {
    const ground = heightAt0(x, z);
    // hut() never guarded the waterline, so the Lagoon Docks hut — the only
    // building at that POI — was built on terrain measured at -0.55 to -5.20 m
    // on every seed: floor loot underwater, walls submerged on the deep ones.
    //
    // The first attempt at this simply refused to build under water, which is
    // worse than the bug it replaced: measured over 2000 seeds, Deepwood's
    // Riverside Mill anchor is dry on ZERO of them and Lagoon Docks on 10.8%,
    // so the guard silently deleted a POI's only building — and its floor loot —
    // on essentially every match. A ring-search for dry land does not rescue it
    // either (still underwater on 89.2% of seeds at a 56 m radius) and drags the
    // building away from the dock it belongs to.
    //
    // So build it on STILTS instead: deck at the waterline, posts down to the
    // seabed. The building always exists, its loot is always reachable, and a
    // shack on posts over the water is what a dock should have looked like.
    const submerged = ground < waterY + 0.6;
    // C-PAD: a hut on dry land stands on a level pad under its roof (a stilt hut over water has no pad)
    // The deck of a stilt hut is at the waterline, or at the highest bank under it when part of the footprint is dry land (Riverside Mill's hut:
    // the centre 0.2 m, the door side 1.6 m up a river bank, so the door was 1.2 m clear of the ground - under the capsule). Each leg now reaches
    // the ground under ITSELF.
    let yDeck = waterY + 0.35;
    if (submerged) for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) yDeck = Math.max(yDeck, heightAt0(x - w / 2 + w * i / 4, z - d / 2 + d * j / 4));
    const y = submerged ? yDeck : groundPad(x, z, w / 2 + 0.4, d / 2 + 0.4, { gen: "hut" });
    const T = 0.35;
    if (submerged) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const lx = x + sx * (w / 2 - 0.3), lz = z + sz * (d / 2 - 0.3), gl = heightAt0(lx, lz) - 0.3, legH = Math.max(0.6, y - gl);
        addBox(lx, y - legH / 2, lz, 0.32, legH, 0.32, shade(color, 0.7));
      }
      addBox(x, y - 0.12, z, w + 0.5, 0.24, d + 0.5, shade(color, 0.85));   // deck
    }
    const H = 3.2;
    // 4 walls with a door gap on the front and a window band in each side wall.
    // Same aperture as house(): 1.20 m sill (standing eye y+1.62 clears it, crouched
    // eye y+0.97 does not), header from y+2.30, so it is a firing port you cannot
    // step or jump through. NOTE these still use addBox, not addBoxR: hut() has the
    // same rotate-the-offset latency as house() had, but all 6+ call sites pass
    // rot = 0, so it is unexposed and rewriting it would be churn.
    const winW = 1.2, segD = d / 2 - winW / 2, jamb = d / 4 + winW / 4;
    addBox(x, y + H / 2, z - d / 2, w, H, T, color, { rotY: rot });          // back
    for (const sx of [-1, 1]) {
      addBox(x + sx * w / 2, y + H / 2, z - jamb, T, H, segD, color, { rotY: rot });
      addBox(x + sx * w / 2, y + H / 2, z + jamb, T, H, segD, color, { rotY: rot });
      addBox(x + sx * w / 2, y + 0.60, z, T, 1.20, winW, color, { rotY: rot });   // sill
      addBox(x + sx * w / 2, y + 2.75, z, T, 0.90, winW, color, { rotY: rot });   // header (y+2.30..y+3.20)
    }
    const doorW = 1.4;
    addBox(x - w / 4 - doorW / 4, y + H / 2, z + d / 2, w / 2 - doorW / 2, H, T, color, { rotY: rot });
    addBox(x + w / 4 + doorW / 4, y + H / 2, z + d / 2, w / 2 - doorW / 2, H, T, color, { rotY: rot });
    addBox(x, y + H - 0.4, z + d / 2, doorW, 0.8, T, color, { rotY: rot }); // lintel
    addBox(x, y + H + 0.15, z, w + 0.6, 0.3, d + 0.6, shade(color, 0.75));  // roof
    loot(x, y + 0.5, z, poi);
    // A hut has no floor slab: its chest rests on the terrain at ITS OWN spot. Sampling the hut centre hung it 0.70 m over the slope
    // (deepwood seed 1, wild hut near 320, 213). Same two rng draws in the same order, so nothing else in the world moves.
    if (rng() < 0.5) {
      const cx = x + (rng() - 0.5) * w * 0.5, cz = z + (rng() - 0.5) * d * 0.5;
      chest(cx, (submerged ? y : heightAt0(cx, cz)) + 0.6, cz, poi);
    }
  }

  // STAIRWELL HEADROOM (Wave 5 leftovers, lane L2). How far back from a stair's TOP end the hole in the slab above it must begin, measured along the
  // run, so that a capsule going DOWN the stair at a sprint is already under the slab-edge-clear zone when its leading edge reaches the strip beyond
  // the hole. The mover does not snap to a ramp going down (player.js: x/z first, then y by gravity, onGround only when the feet reach the support):
  // on a ramp of slope m = rise / run a capsule at speed v is carried off the surface and falls 0.5 g t^2 while the surface drops m v t, so it
  // flies in arcs up to (m v)^2 / 2 g above the stair (0.6 m walking, 1.05 m sprinting on the 7 m clock-tower stair, m 0.85). Its head (height h)
  // then meets the slab edge although the stair itself had headroom: blockedIn jams the capsule on the strip's face, a human's auto-mantle reads
  // that as a ledge and lifts the player onto the upper floor, and the stair "cannot be walked down" (ashgrid (221.75, 224), all 5 seeds). The
  // old fixed edge (0.10 x run before the middle of the stair) only cleared a stair whose slope is low enough that the arc stays under ~0.3 m.
  // The capsule centre is at most d - r from the top end when its leading edge touches the strip (r = radius), and the stair surface is then
  // m (d - r) under the slab: the head clears the edge when m (d - r) >= h + arc + a 0.1 m margin, i.e. d = (h + arc + 0.1) / m + r. Never nearer
  // the top than the old edge (long gentle stairs keep their hole), and capped by the slab footprint (addSlabHole clamps): a very steep short
  // stair opens its whole run.
  const MV_ = (W.SIM && W.SIM.MOVE) || { sprint: 8, gravity: -22 }, PK_ = (W.SIM && W.SIM.PLAYERK) || { height: 1.8, radius: 0.45 };
  function stairHeadroomRun(rise, run) {
    const m = Math.max(0.05, rise / run), mv = m * MV_.sprint, arc = mv * mv / (2 * Math.abs(MV_.gravity));
    return (PK_.height + arc + 0.10) / m + PK_.radius;
  }

  // `o` (Wave 7, optional): { loot, chest } = the probability of each floor item / of the roof chest and of the ground-floor item (legacy: always).
  function tower(x, z, floors, fw, color, poi, avoid, o) {
    const FH = 4, T = 0.4, W2 = fw / 2;
    const y = groundPad(x, z, W2 + 0.4, W2 + 0.4, { gen: "tower" });     // C-PAD: the whole footprint on one level (towers stood up to 6 m off the ground on slopes)
    let stair = null;       // the interior ramp of the floor below: { rise, run } as BUILT (the ground-floor one is snapped to the terrain: rise >= FH)
    for (let f = 0; f < floors; f++) {
      const fy = y + f * FH;
      // slab (skip ground floor slab). For upper floors, cut a stairwell hole over
      // the interior ramp that climbs from the floor below (built during f-1) —
      // the old full-footprint slab dead-ended that ramp into its underside, so
      // interiors were unreachable and towers were roof-only (via the exterior ramp).
      if (f > 0) {
        const pdir = (f - 1) % 2 ? 3 : 2;                       // ramp below: up-end -Z (3) or +Z (2)
        const rx = x + ((f - 1) % 2 ? -fw / 4 : fw / 4);        // its X offset
        const rrun = fw * 0.7;                                  // its Z run
        // The hole must begin where a climber's HEAD is still below the slab,
        // or blockedHoriz jams the capsule against the hole's near edge and the
        // ramp dead-ends 1.4 m short of the floor above. Worked example (fw 12,
        // rrun 8.4, FH 4): the capsule (r 0.45, h 1.85) reaches the old z+0.2
        // edge at z+0.65, where the ramp has risen only 2.31 m — head at 4.16,
        // slab top at 4.30, overlap -> stuck. Starting the hole at z-0.1*rrun
        // puts the edge where the capsule top is still UNDER the slab (3.66 <
        // 4.00), so you pass beneath the lip and rise through the opening.
        // Going DOWN needs more (the capsule flies in arcs, see stairHeadroomRun): the near edge is the nearer of the old one and that one.
        const nearD = stairHeadroomRun(stair ? stair.rise : FH, stair ? stair.run : rrun);
        let hz0, hz1;
        if (pdir === 2) { hz0 = Math.min(z - rrun * 0.10, z + rrun / 2 - nearD); hz1 = z + rrun * 0.55; }     // up-end at z + rrun/2: the near (foot) side is -Z
        else { hz0 = z - rrun * 0.55; hz1 = Math.max(z + rrun * 0.10, z - rrun / 2 + nearD); }               // up-end at z - rrun/2: the near side is +Z
        addSlabHole(x, fy + 0.15, z, fw, 0.3, shade(color, 0.8), rx - 1.6, rx + 1.6, hz0, hz1);
      }
      // 4 walls with a window band on upper floors + a door gap on the ground floor.
      //
      // The band used to be one wall of height FH-1.2 = 2.80 sitting at fy..fy+2.80,
      // leaving the gap at fy+2.80..fy+4.00. addSlabHole puts the floor SURFACE at
      // fy+0.30, so the standing eyeline is fy+1.92 and the crouched one fy+1.27 —
      // the opening was 0.88 m above the tallest thing that could look through it.
      // No tower interior in the game could be seen or shot out of, and tower() is
      // the only multi-floor generator (12 calls a match). Split into a SILL and a
      // HEADER so the aperture lands on the eyeline instead: fy+1.40..fy+2.50 is
      // 0.52 m below standing eye and 0.13 m above crouched, so crouching behind the
      // sill is real cover. It stays a firing port, not an exit: the 1.10 m sill top
      // is over STEP_UP (0.55) so you cannot step out, and at the 1.38 m jump apex
      // the capsule spans fy+1.68..fy+3.48, which overlaps the header (minY fy+2.50)
      // so blockedHoriz still stops you.
      const SILL_H = 1.40, SILL_Y = fy + 0.70;      // spans fy+0.00..fy+1.40
      const HEAD_H = 1.50, HEAD_Y = fy + 3.25;      // spans fy+2.50..fy+4.00
      const WT = { tex: (o && o.wallTex) || "block" };                 // (Wave 7b stage B: a themed tower wears its theme's walls - stucco on the resort, planks in the lodge village - not the brick "block")
      if (f === 0) {
        const dw = 1.8;
        addBox(x - W2 / 2 - dw / 4, fy + FH / 2, z + W2, W2 - dw / 2, FH, T, color, WT);
        addBox(x + W2 / 2 + dw / 4, fy + FH / 2, z + W2, W2 - dw / 2, FH, T, color, WT);
        addBox(x, fy + FH - 0.5, z + W2, dw, 1, T, color, WT);
        addBox(x, fy + FH / 2, z - W2, fw, FH, T, color, WT);
        addBox(x - W2, fy + FH / 2, z, T, FH, fw, color, WT);
        addBox(x + W2, fy + FH / 2, z, T, FH, fw, color, WT);
      } else {
        addBox(x, SILL_Y, z + W2, fw, SILL_H, T, color, WT); addBox(x, HEAD_Y, z + W2, fw, HEAD_H, T, color, WT);
        addBox(x, SILL_Y, z - W2, fw, SILL_H, T, color, WT); addBox(x, HEAD_Y, z - W2, fw, HEAD_H, T, color, WT);
        addBox(x - W2, SILL_Y, z, T, SILL_H, fw, color, WT); addBox(x - W2, HEAD_Y, z, T, HEAD_H, fw, color, WT);
        addBox(x + W2, SILL_Y, z, T, SILL_H, fw, color, WT); addBox(x + W2, HEAD_Y, z, T, HEAD_H, fw, color, WT);
        if (o && o.balcony) {                                            // (stage B) a balcony along the front of every upper floor: a 0.2 m slab 1.3 m deep, a 1.0 m rail; exact colliders
          const bw = fw * 0.7, bz = z + W2 + T / 2, rc = o.balcony;
          addBox(x, fy + 0.1, bz + 0.65, bw, 0.2, 1.3, shade(color, 0.85), WT);
          addBox(x, fy + 0.7, bz + 1.25, bw, 1.0, 0.1, rc);
          addBox(x - bw / 2 + 0.05, fy + 0.7, bz + 0.65, 0.1, 1.0, 1.2, rc); addBox(x + bw / 2 - 0.05, fy + 0.7, bz + 0.65, 0.1, 1.0, 1.2, rc);
        }
        // Wave 7 (`o.mullion` = a colour): thin window posts between sill and header, so the open band reads as a row of windows from the street. Cosmetic: no collider
        // (the band stays the firing port it always was), and each post touches the sill below and the header above.
        if (o && o.mullion) {
          const nm = Math.max(2, Math.round(fw / 2.6)), MY = fy + (SILL_H + (FH - HEAD_H)) / 2, MH = FH - HEAD_H - SILL_H;
          for (let k = 1; k < nm; k++) {
            const u = -fw / 2 + fw * k / nm;
            addBox(x + u, MY, z + W2, 0.28, MH, 0.3, o.mullion, { collide: false }); addBox(x + u, MY, z - W2, 0.28, MH, 0.3, o.mullion, { collide: false });
            addBox(x + W2, MY, z + u, 0.3, MH, 0.28, o.mullion, { collide: false }); addBox(x - W2, MY, z + u, 0.3, MH, 0.28, o.mullion, { collide: false });
          }
        }
      }
      // interior ramp to next floor
      if (f < floors - 1) {
        // (the ground-floor ramp's foot is snapped to the terrain it starts on; the upper ones start on a slab, unchanged)
        const rx2 = x + (f % 2 ? -fw / 4 : fw / 4), rdir = f % 2 ? 3 : 2, rrun2 = fw * 0.7;
        if (f === 0) { const rp = addRampSnap(rx2, z + (rdir === 2 ? rrun2 / 2 : -rrun2 / 2), 2.2, fy + FH, rrun2, rdir, shade(color, 0.7), { keepRun: true, o: 0, maxCy: fy }); stair = { rise: rp.rise, run: rp.run }; }
        else { addRamp(rx2, fy, z, 2.2, FH, rrun2, rdir, shade(color, 0.7)); stair = { rise: FH, run: rrun2 }; }
      }
      if (!(o && o.loot != null) || rng() < o.loot) loot(x + (rng() - 0.5) * fw * 0.5, fy + 0.5, z + (rng() - 0.5) * fw * 0.5, poi);
    }
    addBox(x, y + floors * FH + 0.15, z, fw, 0.3, fw, shade(color, 0.65)); // roof slab
    const PC = (o && o.parapetC) || shade(color, 0.6);
    addBox(x, y + floors * FH + 0.7, z + fw / 2 - 0.2, fw, 1.1, 0.35, PC); // parapet
    addBox(x, y + floors * FH + 0.7, z - fw / 2 + 0.2, fw, 1.1, 0.35, PC);
    if (!(o && o.chest != null) || rng() < o.chest) chest(x, y + floors * FH + 0.6, z, poi);   // roof chest
    if (!(o && o.loot != null) || rng() < o.loot) loot(x, y + 0.5, z, poi);
    // exterior ramp along the +X wall up to the roof — rooftop chests must be
    // reachable on foot (playtest: "are there ramps to get up there?"); ends
    // short of the parapet so you can step sideways onto the slab
    // (foot on the terrain it starts on; lengthened until it climbs <= 45 degrees: a 3-storey tower was 12.45 m in 9.4 m = 53)
    // `avoid` ([x0, x1, z0, z1] rectangles, optional): the ramp keeps this +X side unless its corridor (the plank, 0.5 m either side, 0.6 m beyond the
    // foot) meets one of them (the Cliff Temples keep stands among five random stone cubes whose caps overhang a 12.5 m plank: isla_viva seed 12 could
    // not be climbed to the roof); it then tries the -X wall, then both walls rising the other way. No random draw, so nothing else moves.
    {
      const topY = y + floors * FH + 0.45, run0 = fw - 1.6;
      let pick = null;
      for (const [sx, dir] of [[1, 2], [-1, 2], [1, 3], [-1, 3]]) {
        const rp = planRampSnap(x + sx * (W2 + 1.15), dir === 2 ? z + fw / 2 - 1.6 : z - fw / 2 + 1.6, 2.2, topY, run0, dir, { o: 0 });
        if (!pick) pick = { dir, rp };                                                    // the original +X ramp is the fallback
        let clear = true;
        if (avoid && avoid.length) {
          const corr = [rp.cx - 1.6, rp.cx + 1.6, rp.cz - rp.run / 2 - (dir === 2 ? 0.6 : 0), rp.cz + rp.run / 2 + (dir === 3 ? 0.6 : 0)];
          for (const r of avoid) if (rectsMeet(corr, r)) { clear = false; break; }
        }
        if (clear) { pick = { dir, rp }; break; }
      }
      addRamp(pick.rp.cx, pick.rp.cy, pick.rp.cz, 2.2, pick.rp.rise, pick.rp.run, pick.dir, shade(color, 0.72));
    }
    return y;
  }

  // A tower turned by a quarter turn (turn 0..3: its door, +Z, then faces +Z, +X, -Z, -X like house() with rot = turn * PI/2). tower() has no rotation of its own, and
  // threading one through its ~60 boxes, 4 stair ramps and slab holes would touch every line; instead it builds in its own frame and what it emitted is turned about
  // its centre afterwards: the geometry by an exact matrix, every collider as an exact box (a ramp's direction is remapped), every loot point. While it builds, the
  // ground it reads (the stair feet, the exterior ramp's foot, loot heights) is the ground under the place each piece will END UP, so the ramps still start on the
  // dirt they will stand on. Frames in the stack stay `tower` / `addBox` (the placement gates read the generator's name off the call stack).
  const _RAMP_TURN = [[0, 1, 2, 3], [3, 2, 0, 1], [1, 0, 3, 2], [2, 3, 1, 0]];     // dir 0 +X, 1 -X, 2 +Z, 3 -Z  ->  the direction after the turn
  const _qM = new THREE.Matrix4();
  function towerTurn(x, z, floors, fw, color, poi, turn, o) {
    turn = ((turn % 4) + 4) % 4;
    if (!turn) return tower(x, z, floors, fw, color, poi, undefined, o);
    const c = [1, 0, -1, 0][turn], s = [0, 1, 0, -1][turn];
    const nc = colliders.length, nl = lootPoints.length, nk = chestPoints.length, real = heightAt0, prevCap = cap, mine = [];
    cap = mine;
    heightAt0 = (px, pz) => real(x + (px - x) * c + (pz - z) * s, z - (px - x) * s + (pz - z) * c);
    let y;
    try { y = tower(x, z, floors, fw, color, poi, undefined, o); } finally { heightAt0 = real; cap = prevCap; }
    _qM.set(c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0, 0, 0, 0, 1);
    for (const geo of mine) { geo.translate(-x, 0, -z); geo.applyMatrix4(_qM); geo.translate(x, 0, z); }
    if (prevCap) for (const geo of mine) prevCap.push(geo);
    const rot = (px, pz) => [x + (px - x) * c + (pz - z) * s, z - (px - x) * s + (pz - z) * c];
    for (let i = nc; i < colliders.length; i++) {
      const q = colliders[i], a = rot(q.minX, q.minZ), b = rot(q.maxX, q.maxZ);
      q.minX = Math.min(a[0], b[0]); q.maxX = Math.max(a[0], b[0]); q.minZ = Math.min(a[1], b[1]); q.maxZ = Math.max(a[1], b[1]);
      if (q.kind === "ramp") q.dir = _RAMP_TURN[turn][q.dir];
    }
    for (let i = nl; i < lootPoints.length; i++) { const q = lootPoints[i], a = rot(q.x, q.z); q.x = a[0]; q.z = a[1]; }
    for (let i = nk; i < chestPoints.length; i++) { const q = chestPoints[i], a = rot(q.x, q.z); q.x = a[0]; q.z = a[1]; }
    return y;
  }

  function rangerTower(x, z, color, poi) {
    const H = 11, P = 3.4;
    const y = groundPad(x, z, 2.1, 2.1, { gen: "rangerTower" });         // C-PAD: the four legs (+-1.4 m) on one level; every leg still reaches the ground under itself
    // each 11 m leg reaches the ground under ITSELF (all four were cut at the centre height: a leg in the air on 21-28% of the towers)
    for (const [dx, dz] of [[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]])
      addStilt(x + dx, z + dz, 0.4, y + H, color, true);
    addBox(x, y + H + 0.15, z, P + 1.4, 0.3, P + 1.4, shade(color, 0.85));    // deck
    // The +Z rail is split into two 1.6 m stubs to leave a gateway where the ramp
    // arrives. It used to be one solid 4.8 m rail across all four sides: the ramp
    // top ended at z+3.6 while the deck edge is z+2.4, so you climbed 11 m, hit a
    // 1.15 m gap of air and then a 1.2 m wall. STEP_UP is 0.55 (player.js) and the
    // jump apex is 1.38 m, so the deck chest on all three Deepwood towers was
    // unreachable on foot. (The access is now a switchback that arrives on that gateway, see below.)
    for (const [dx, dz, w, d] of [[0, -(P + 1.2) / 2, P + 1.4, 0.3], [-(P + 1.4) / 2 + 0.8, (P + 1.2) / 2, 1.6, 0.3], [(P + 1.4) / 2 - 0.8, (P + 1.2) / 2, 1.6, 0.3], [-(P + 1.2) / 2, 0, 0.3, P + 1.4], [(P + 1.2) / 2, 0, 0.3, P + 1.4]])
      addBox(x + dx, y + H + 0.9, z + dz, w, 1.2, d, color);
    addBox(x, y + H + 2.6, z, P + 2, 0.25, P + 2, shade(color, 0.7), { collide: false }); // little roof
    // ...which floated 0.97 m above the rails on nothing: four corner posts carry it from the deck to its underside (y+H+2.475)
    for (const [dx, dz] of [[-2.3, -2.3], [2.3, -2.3], [-2.3, 2.3], [2.3, 2.3]]) addBox(x + dx, y + H + 1.4, z + dz, 0.25, 2.2, 0.25, shade(color, 0.9), { collide: false });
    // ACCESS: a two-leg switchback. The single ramp climbed 11.3 m in 6.4 m (60 degrees); C-RAMP walks 45 at most. Lower leg: foot beside
    // the tower, rising AWAY from it (+Z) to a landing at half the climb; upper leg: from the landing back toward the tower, on the
    // gateway lane, onto the deck. Legs are 1.6 m wide (the gateway), side by side with a 0.2 m slot between; the landing is 3.8 x 3.1 m.
    {
      const deckTop = y + H + 0.3, LW = 1.6, xU = x, xL = x + 1.8, zFoot = z + 2.9;
      let g = Infinity;
      for (let k = 0; k < 5; k++) for (const o of [0, 0.3]) g = Math.min(g, heightAt0(xL + (k / 4 - 0.5) * LW, zFoot - o));
      const landing = g + (deckTop - g) / 2;                                    // landing surface: half the climb above the lower foot
      const runL = Math.max(6.0, (landing - g) * 1.03), zTop = zFoot + runL;    // 6 m on level ground; longer when the foot is downhill (<= 45 degrees)
      const oL = rampOverlap((landing - g) / runL);
      addRamp(xL, g, zFoot + (runL + oL) / 2, LW, landing - g, runL + oL, 2, shade(color, 0.8));   // lower leg, rises toward +Z, ends oL onto the landing
      addBox(x + 0.9, landing - 0.15, zTop + 1.55, 3.8, 0.3, 3.1, shade(color, 0.85));      // landing slab: z = zTop .. zTop+3.1, its top = the legs' ends
      for (const px of [x - 0.85, x + 2.65]) addStilt(px, zTop + 2.9, 0.3, landing - 0.3, color, true);   // landing posts (far corners)
      const zLow = zTop + 1.5, zFace = z + 2.4;                                                 // upper leg: low edge on the landing, high end onto the deck's +Z edge
      const rU = zLow - zFace, oU = rampOverlap((deckTop - landing) / rU);
      addRamp(xU, landing, (zLow + zFace - oU) / 2, LW, deckTop - landing, rU + oU, 3, shade(color, 0.8));  // rises toward -Z
    }
    chest(x, y + H + 0.6, z, poi);
  }

  function pier(x, z, len, rot, color, poi) {
    const y = waterY + 0.5;
    addBox(x, y, z, 3, 0.3, len, color, { rotY: rot, tex: "plank" });   // a dock reads as boards, not brick
    // piles: the deck hovered 0.35 m over the water on nothing at all. A pair every ~4.5 m, from the seabed (or the shore) up into the deck's
    // underside; cosmetic like the deck's other trim (a swimmer clipping a 0.3 m pile is not worth a collider)
    {
      const c = Math.cos(rot), sn = Math.sin(rot);
      const n = Math.max(2, Math.round(len / 4.5) + 1);
      for (let k = 0; k < n; k++) for (const lat of [-1.35, 1.35]) {
        const u = -len / 2 + 0.6 + k * (len - 1.2) / (n - 1);                  // along the deck, box-local; rotateY(rot): x' = x c + z s, z' = -x s + z c
        const px = x + lat * c + u * sn, pz = z - lat * sn + u * c, bot = heightAt0(px, pz) - 0.3, top = y - 0.1;
        if (top - bot > 0.3) addBox(px, (bot + top) / 2, pz, 0.3, top - bot, 0.3, shade(color, 0.7), { collide: false });
      }
    }
    loot(x, y + 0.6, z, poi);
    // (Wave 7b, a map with a city layout: the deck may be turned, and the chest goes on its centreline - at z + 0.35 len it fell off the edge of a deck turned 0.3 rad)
    if (rng() < 0.6) { if (city && rot) chest(x + len * 0.35 * Math.sin(rot), y + 0.6, z + len * 0.35 * Math.cos(rot), poi); else chest(x, y + 0.6, z + len * 0.35, poi); }
  }

  // ── per-map POIs + props plan (props = pure scenery + cover collision) ────
  const pois = [];
  const landmarks = [];             // {x,z,r} unnamed inter-POI structures — trees keep clear
  const lampPts = [];               // {x,y,z} emissive lamp heads — the near-lamp light pool follows these
  const props = { palm: [], tree: [], pine: [], birch: [], bush: [], rocks: [], car: [], container: [], barrel: [] };
  // R2 / world: the rotation-cover pieces (towngen.rotationCover, below) in their OWN lists, never appended to props: props[kind] stays the seeded scatter
  // stream as drawn from `rng` (worldcheck rng-stream judges its anchors against the live build). They are finalized, drawn and collided exactly as before:
  // the draw loop hands each kind's InstancedMeshes and colliders props[kind] followed by coverProps[kind] (same matrices, same collider order and idx,
  // same one draw call per kind part); only M.propInstances no longer lists them (M.coverInstances does).
  const coverProps = { rocks: [], car: [] };
  const carCoverWalls = [];          // WORLD_CARS off: the ruined walls standing where a rotation-cover car stood (one per cover car; M.cars.coverWalls)
  let yardInfo = null;               // ashgrid's container yard: what the ramp-corridor pass dropped (see the yard block)

  // ── prop grounding (Wave 5, lane 5A) ──────────────────────────────────────────────────────────────────────────────
  // Every placed prop is {x, y, z, s, ry} where (x, z) is its ANCHOR: the spot the seeded generator picked, the one nearPoi() tested and
  // the one its collider belongs to. Its y was the ground at that single point, so a prop on a slope hung in the air on the downhill side
  // (palms 11-16%, bushes 12-18%, cars 18-63%, containers 89% of instances had a base vertex more than 10 cm above the drawn ground).
  // finalizeProps() runs ONCE after all placement and
  //   1. drops a `rej` entry whose ground is steeper than its kind tolerates (Unreal's foliage "Ground Slope Angle"). The seeded draws
  //      (x, z, s, ry) already happened, so the shared map RNG stream is untouched and every client drops the same entries;
  //   2. sets y = (lowest ground under the baked base-contact points) - embed: nothing floats, and the high side sinks a few cm (Unreal's
  //      foliage "Z Offset"). Trees 0.12 m, bushes and rocks 0.15 m (the near-ring triangles can sit 0.17 m under heightAt on a steep curve: one bush in 7,000 measured 0.27 m up at 0.10), hard props 0.05 m;
  //   3. for cars (8 degrees) and rock clusters (35) fits a plane through those points and tilts the mesh to it, about the
  //      anchor. The colliders stay axis-aligned boxes (contract C-COLL), each spanning the lowest and highest point of its part.
  // Everything is a pure function of (kind, x, z, s, ry) and the baked table.
  // (r6 ground: a car stands on the DRAWN ground - a yard, a lot, a street, the terrain - and 1 cm into it: every point of its drawn footprint ends 0-0.04 m
  //  inside what is drawn under it (groundlayers cars-on-ground); it was 0.05 under the walk height, 0.15 m under a yard drawn 0.10 m over it)
  const PROP_EMBED = { palm: 0.12, tree: 0.12, pine: 0.12, birch: 0.12, bush: 0.15, rocks: 0.15, car: 0.01, container: 0.05, barrel: 0.05 };
  const PROP_SLOPE_MAX = { palm: 40, tree: 35, pine: 42, birch: 35, bush: 50, rocks: 55, car: 14, barrel: 22 };   // degrees
  // Max tilt to the ground plane, degrees. Cars are rigid and upright: 8. CONTAINERS ARE LEVEL (no entry): a container's collider is an axis-aligned
  // box, and a container leaned up to 8 degrees onto a slope has its walls 0.14 m off vertical per metre of height, so at body height the drawn
  // wall stuck out of the level box (collisioncheck: clip p95 0.152 m, 6 of 64 sprints ended inside the drawn mesh). A level container rests on
  // the LOWEST ground under its base (settleProp: y = lowest contact point - embed) and the uphill end sinks into the slope, which is what a
  // container set on a graded yard looks like and what the box can honour exactly (collider top = drawn top, every wall vertical).
  // A rock cluster laid flat on a hillside buries its
  // uphill rocks (at 25 degrees the whole cluster vanished into the slope), so it follows the slope up to 35 degrees like boulders do.
  const PROP_TILT_DEG = { car: 8, rocks: 35 };
  const _sx = new Float64Array(64), _sz = new Float64Array(64), _sg = new Float64Array(64);
  function groundSlopeDeg(x, z) {
    const e = 1.5, gx = (heightAt0(x + e, z) - heightAt0(x - e, z)) / (2 * e), gz = (heightAt0(x, z + e) - heightAt0(x, z - e)) / (2 * e);
    return Math.atan(Math.hypot(gx, gz)) * 180 / Math.PI;
  }
  const _cpx = new Float64Array(64), _cpz = new Float64Array(64), _cpg = new Float64Array(64);
  const CAR_FIT_DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];
  // r6 ground (round 2, lead ruling L3): the band a car rests in on the DRAWN ground - every tyre contact 0..CAR_SINK_MAX into it, every body point from
  // CAR_BODY_UP above to CAR_SINK_MAX into it; a car whose best base plane (within the tilt cap) leaves less than CAR_FIT_MARGIN of room is not placed
  // (settleProp: it.fitSlack; the keep loop's "ground"). The margin keeps the float32 mesh inside the band (groundlayers cars-on-ground).
  const CAR_SINK_MAX = 0.04, CAR_BODY_UP = 0.02, CAR_FIT_MARGIN = 0.003, _cband = new Float64Array(3);
  function settleProp(kind, it) {
    if (it.set) return;
    it.set = true;
    const tk = kind === "car" && it.model ? carTab(it.model) : PT && PT.kinds[kind];      // (r5/cars: a car stands on its model's tyre contact outline)
    if (!tk) { it.y = heightAt0(it.x, it.z); return; }          // legacy: ground at the anchor
    const ry = it.ry || 0, c = Math.cos(ry), sn = Math.sin(ry), sc = it.s, B = tk.base, n = B.length;
    const vx = _sx, vz = _sz, g = _sg;                                       // shared scratch (n <= 36): no allocation per placed prop
    const gAt = kind === "car" ? drawnGroundAt : heightAt0;                  // (r6 ground: a car rests on what is DRAWN under its tyres - a yard, a lot, a street - not on the terrain under it)
    for (let i = 0; i < n; i++) {
      const u = B[i][0] * sc, w = B[i][1] * sc;
      vx[i] = u * c + w * sn; vz[i] = -u * sn + w * c;                       // rotateY(ry): x' = x c + z s, z' = -x s + z c
      g[i] = gAt(it.x + vx[i], it.z + vz[i]);
    }
    let gx = 0, gz = 0;
    const tiltDeg = PROP_TILT_DEG[kind];
    if (tiltDeg && !it.flat) {
      // least-squares plane  g = a + gx*vx + gz*vz  through the contact points (3x3 normal equations, Cramer); collinear points -> no tilt
      let sx = 0, sz = 0, sxx = 0, sxz = 0, szz = 0, sg = 0, sxg = 0, szg = 0;
      for (let i = 0; i < n; i++) { sx += vx[i]; sz += vz[i]; sxx += vx[i] * vx[i]; sxz += vx[i] * vz[i]; szz += vz[i] * vz[i]; sg += g[i]; sxg += vx[i] * g[i]; szg += vz[i] * g[i]; }
      const det3 = (a, b, cc, d, e, f, gg, h, i2) => a * (e * i2 - f * h) - b * (d * i2 - f * gg) + cc * (d * h - e * gg);
      const D = det3(n, sx, sz, sx, sxx, sxz, sz, sxz, szz);
      if (Math.abs(D) > 1e-6) {
        gx = det3(n, sg, sz, sx, sxg, sxz, sz, szg, szz) / D;
        gz = det3(n, sx, sg, sx, sxx, sxg, sz, sxz, szg) / D;
        const mag = Math.hypot(gx, gz), cap = Math.tan(tiltDeg * Math.PI / 180);
        if (mag > cap) { gx *= cap / mag; gz *= cap / mag; }
      }
    }
    let y0 = Infinity;
    for (let i = 0; i < n; i++) {
      const dy = gx * vx[i] + gz * vz[i];                                      // height of this base point above the instance origin once tilted
      if (g[i] - dy < y0) y0 = g[i] - dy;
    }
    if (kind === "car" && it.model) {
      // (r6 ground, round 2) a car rests ON the drawn ground (a yard, a lot, a street, the terrain). Its base plane is fitted over every TYRE contact (the
      // model's base outline) and the body rect on a 5 x 5 grid (10 / 30 / 50 / 70 / 90 %): every tyre must sink 0..CAR_SINK_MAX into what is drawn under it
      // (no tyre hangs) and every body point lie between CAR_BODY_UP above and CAR_SINK_MAX into it. The tilt (within the cap) that leaves the most room in
      // that band wins (pattern search from the least-squares plane), and the car is set PROP_EMBED.car (1 cm) into the ground under its highest-standing
      // tyre wherever the band allows. it.fitSlack = the room left; under CAR_FIT_MARGIN the car cannot rest there and the keep loop drops it ("ground").
      const f = carFootprint(tk, it), px = _cpx, pz = _cpz, pg = _cpg;
      let m = 0;
      for (let i = 0; i < n; i++) { px[m] = vx[i]; pz[m] = vz[i]; pg[m] = g[i]; m++; }          // [0, n): the tyres
      for (let a = 0; a < 5; a++) for (let b = 0; b < 5; b++) {
        const u = -f.hx + 2 * f.hx * (0.1 + 0.2 * a), w = -f.hz + 2 * f.hz * (0.1 + 0.2 * b), x = f.x + u * f.c + w * f.sn, z = f.z - u * f.sn + w * f.c;
        px[m] = x - it.x; pz[m] = z - it.z; pg[m] = gAt(x, z); m++;
      }
      // at a tilt (ax, az) a point stands at t = pg - ax px - az pz over the base plane's origin height; a tyre needs t - CAR_SINK_MAX <= y <= t, a body point
      // t - CAR_SINK_MAX <= y <= t + CAR_BODY_UP: _cband = [lowest allowed y, highest allowed y, the highest-standing tyre's t]; returns the room (hi - lo)
      const band = (ax, az) => {
        let tMin = Infinity, bMin = Infinity, aMax = -Infinity;
        for (let i = 0; i < m; i++) { const t = pg[i] - ax * px[i] - az * pz[i]; if (i < n) { if (t < tMin) tMin = t; } else if (t < bMin) bMin = t; if (t > aMax) aMax = t; }
        _cband[0] = aMax - CAR_SINK_MAX; _cband[1] = Math.min(tMin, bMin + CAR_BODY_UP); _cband[2] = tMin;
        return _cband[1] - _cband[0];
      };
      if (tiltDeg && !it.flat) {
        const cap = Math.tan(tiltDeg * Math.PI / 180);
        const refine = (sx, sz, st0) => {
          let bx = sx, bz = sz, best = band(sx, sz);
          for (let st = st0; st > 2e-4; st *= 0.5) {
            let moved = true;
            for (let k = 0; moved && k < 40; k++) {
              moved = false;
              for (const [dx, dz] of CAR_FIT_DIRS) {
                const ax = bx + dx * st, az = bz + dz * st;
                if (Math.hypot(ax, az) > cap) continue;
                const r = band(ax, az);
                if (r > best + 1e-6) { best = r; bx = ax; bz = az; moved = true; }
              }
            }
          }
          return [bx, bz, best];
        };
        [gx, gz] = refine(gx, gz, 0.02);
      }
      const slack = band(gx, gz), mg = Math.min(CAR_FIT_MARGIN / 2, Math.max(0, slack) / 2);
      it.y = Math.min(_cband[1] - mg, Math.max(_cband[0] + mg, _cband[2] - PROP_EMBED.car));
      it.fitSlack = slack;
    } else it.y = y0 - (PROP_EMBED[kind] || 0.1);
    if (kind === "container" && it.flat && it.reliefMax === undefined && !it.onTop && city) {
      // WAVE 7 (7A2): a yard STACK BASE stays whatever the slope (it carries its upper container, ramp and loot) and sat on the lowest corner, so its uphill end sank by the whole relief
      // (one base of 41 sank 1.19 m on a slope: placementcheck props-sunk 2.4 % > 2 %). It now rides up to 0.3 m higher, so the uphill end sinks <= ~0.9 m and the low end floats <= 0.2 m.
      let hi = -Infinity;
      for (let i = 0; i < n; i++) { const t = g[i] - (gx * vx[i] + gz * vz[i]); if (t > hi) hi = t; }
      it.y += Math.min(0.2, Math.max(0, hi - y0 + (PROP_EMBED[kind] || 0.1) - 0.85));       // (D2: 0.2, was 0.3: the low end of one base floated 0.254 m on a seed of the Wave-7 completion round, over the 0.25 m bar; the uphill end now sinks up to ~1.0 m on the steepest base)
    }
    it.tx = gx; it.tz = gz;                                                    // the ground plane's slope (0 = untilted); the instance matrix and the collider boxes both read it
  }
  // How much the ground rises under a prop's base contact points (highest minus lowest). A LEVEL prop (containers) sits on the lowest point, so
  // this is how deep its uphill end sinks (plus the embed): finalizeProps drops an entry that asks for a `reliefMax` smaller than this.
  function groundRelief(kind, it) {
    const tk = kind === "car" && it.model ? carTab(it.model) : PT && PT.kinds[kind];
    if (!tk) return 0;
    const ry = it.ry || 0, c = Math.cos(ry), sn = Math.sin(ry), sc = it.s, B = tk.base;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < B.length; i++) {
      const u = B[i][0] * sc, w = B[i][1] * sc, g = heightAt0(it.x + u * c + w * sn, it.z - u * sn + w * c);
      if (g < lo) lo = g; if (g > hi) hi = g;
    }
    return hi - lo;
  }
  function finalizeProps() {
    const stats = {};
    for (const [lists, out] of [[props, stats], [coverProps, stats.cover = {}]]) for (const kind in lists) {
      const list = lists[kind];
      if (!list.length) continue;
      const lim = PROP_SLOPE_MAX[kind], keep = [];
      for (const it of list) { if (it.drop || (it.rej && lim != null && groundSlopeDeg(it.x, it.z) > lim) || (it.reliefMax != null && groundRelief(kind, it) > it.reliefMax)) continue; keep.push(it); }
      lists[kind] = keep;
      for (const it of keep) settleProp(kind, it);
      out[kind] = { generated: list.length, rejected: list.length - keep.length };
    }
    return stats;
  }
  // Scatter is STRATIFIED (grid-jittered), not uniform-random: `g` is a grid
  // dimension, not an attempt count. Uniform placement left huge holes — measured
  // on Ashgrid seed 1234, mean distance from open ground to the nearest solid-collider
  // prop was 48 m with 56% of open ground more than 40 m from any cover. Stratifying
  // bounds the worst case (one candidate per cell) and measures 23 m / 8% at the grid
  // dims the call sites now pass. Deliberately NOT clustered: replicating the
  // generator with the audit's "40-60 cluster seeds of 6-12 props" measured 143 m and
  // 88% — 3x WORSE — because ~42 clusters over 2.56 km² sit ~247 m apart, not the
  // 40 m the recommendation assumed.
  function scatterTrees(kind, g, minH, maxH) {
    const EX = HALF - 40, step = (EX * 2) / g;
    for (let i = 0; i < g; i++) for (let j = 0; j < g; j++) {
      const x = -EX + (i + rng()) * step, z = -EX + (j + rng()) * step;
      const h = baseH(x, z);
      if (h < minH || h > maxH) continue;
      if (nearPoi(x, z, 26) || nearLandmark(x, z) || inCity(x, z, 6)) continue;
      const s = 0.8 + rng() * 0.9;
      // `rej`: this entry may be dropped on a slope too steep for the kind (finalizeProps). Both draws above happen first, and the
      // rejection happens after ALL placement, so the shared map RNG stream is exactly what it was.
      props[kind].push({ x, y: h, z, s, ry: rng() * Math.PI * 2, rej: 1 });
    }
  }
  function nearPoi(x, z, pad) {
    for (const p of pois) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r + pad) return true; }
    return false;
  }
  function nearLandmark(x, z) {
    for (const l of landmarks) { if (Math.hypot(x - l.x, z - l.z) < l.r) return true; }
    return false;
  }
  function poi(id, name, x, z, r) { pois.push({ id, name, x, z, r }); }
  // The POI table is HARDCODED but the terrain is seeded, so most of Isla Viva's
  // named landing zones sit under water on most seeds — measured across 8 seeds,
  // Palm Bay's centre ground ranges -3.8..+0.9 m and Cliff Temples' -2.4..+2.0 m.
  // Consequence measured over 40 seeds: Palm Bay built 13% of its 8 houses and
  // Jungle Market 23%, and the Cliff Temples keep built on 2 of 8 seeds. Snapping
  // the centre to the nearest mostly-dry lot takes those to 69% / 63% / 8-of-8 at a
  // mean move of 78-88 m. Deterministic (no Math.random) — the map must stay
  // seed-reproducible because every multiplayer client rebuilds it from W.seed.
  function dryFrac(cx, cz, R, minH) {
    let k = 0, n = 0;
    for (let ring = 1; ring <= 3; ring++) for (let i = 0; i < 8; i++) {
      const a = i / 8 * Math.PI * 2 + ring * 0.4, rr = R * ring / 3;
      if (baseH(cx + Math.cos(a) * rr, cz + Math.sin(a) * rr) > minH) k++;
      n++;
    }
    if (baseH(cx, cz) > minH) k++;
    n++;
    return k / n;
  }
  function snapPoiToLand(p, minH) {
    const R = p.r * 0.6;
    if (dryFrac(p.x, p.z, R, minH) >= 0.6) return;
    for (let ring = 20; ring <= 260; ring += 20) for (let i = 0; i < 16; i++) {
      const a = i / 16 * Math.PI * 2 + ring * 0.11;
      const cx = p.x + Math.cos(a) * ring, cz = p.z + Math.sin(a) * ring;
      if (dryFrac(cx, cz, R, minH) >= 0.6) { p.x = cx; p.z = cz; return; }
    }
  }

  // ── roads + towns (Final-Drop density) ────────────────────────────────────
  // Roads are COSMETIC flat ribbons laid on the terrain (no collider — you walk
  // over them). Towns place houses in lots along a street with front doors to the
  // road + a coloured roof, replacing the old "identical huts at random offsets".
  //
  // WAVE 6 (lane 6A, C-PAD): a road is two things now. road() registers a CORRIDOR in the ground field (the cross-slope is flattened across
  // the width and the centreline follows a smoothed profile of the natural ground, so the ribbon has no berm or gully to float over or
  // poke through - 16 % of Savanna's road triangles floated more than 10 cm over the drawn ground), and queues the ribbon. The ribbons
  // are BUILT after the bake (emitRoads), their vertices on the same triangle-exact ground the player stands on. Only the DRY sections are
  // kept: a street used to run into the sea (Jungle Market's was partly under water in 99.5 % of seeds); a section whose smoothed
  // centreline is below waterY + 0.35 is dropped, and a stub shorter than 8 m with it.
  // LC-52: the paved / laid ground of the map as a 1 m raster (2.56 MB, freed with the map): 0 = bare terrain (surfaceAt reads the biome zones), else what was
  // DRAWN there - the road ribbons and parking lots (asphalt), the towns' sidewalks / plazas / parcels (paving), the compounds' yards and crop fields (earth),
  // a park lot (grass). Painted by the code that lays each of them, so the footstep under a player is the surface under them, never a neighbour's.
  const SG_CONCRETE = 1, SG_DIRT = 2, SG_GRASS = 3, SG_NAMES = [null, "concrete", "dirt", "grass"];
  const SGN = SIZE, surfG = new Uint8Array(SGN * SGN);
  function surfRect(x0, z0, x1, z1, code) {
    const i0 = Math.max(0, Math.floor(x0 + HALF)), i1 = Math.min(SGN - 1, Math.floor(x1 + HALF)), j0 = Math.max(0, Math.floor(z0 + HALF)), j1 = Math.min(SGN - 1, Math.floor(z1 + HALF));
    for (let j = j0; j <= j1; j++) { const o = j * SGN; for (let i = i0; i <= i1; i++) surfG[o + i] = code; }
  }
  function surfSeg(x0, z0, x1, z1, width, code) {
    const hw = width / 2, dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
    const i0 = Math.max(0, Math.floor(Math.min(x0, x1) - hw + HALF)), i1 = Math.min(SGN - 1, Math.floor(Math.max(x0, x1) + hw + HALF));
    const j0 = Math.max(0, Math.floor(Math.min(z0, z1) - hw + HALF)), j1 = Math.min(SGN - 1, Math.floor(Math.max(z0, z1) + hw + HALF));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const px = i + 0.5 - HALF - x0, pz = j + 0.5 - HALF - z0, t = Math.max(0, Math.min(1, (px * dx + pz * dz) / L2));
      const ex = px - dx * t, ez = pz - dz * t;
      if (ex * ex + ez * ez <= hw * hw) surfG[j * SGN + i] = code;
    }
  }
  const _sgC = new THREE.Color();
  /** a town ground decal's surface by its tint: greys = paving, a green = lawn, any other saturated tint = packed earth / a field */
  function surfOfHex(hex) {
    try { _sgC.set(hex); } catch (e) { return SG_CONCRETE; }
    const mx = Math.max(_sgC.r, _sgC.g, _sgC.b), mn = Math.min(_sgC.r, _sgC.g, _sgC.b);
    if (mx <= 0 || (mx - mn) / mx < 0.3) return SG_CONCRETE;
    return _sgC.g >= _sgC.r && _sgC.g >= _sgC.b ? SG_GRASS : SG_DIRT;
  }
  // ── r6 ground (MAP_GEN_VERSION 13): every ground OVERLAY is drawn ON the ground the player walks on ────────────────────────────────────────────────
  // What a player, a bot, a loot ring and a car stand on is map.heightAt (the triangle-exact lattice) and the colliders. The overlays - the road ribbons and
  // lots here; the towns' sidewalks, plazas, parcels and lots, the compound yards, crop fields, pool decks and lane / court paint in buildCityGround - have
  // no collider. They were raised slabs (0.06-0.115 m over the ground plus a guessed valley lift of up to 0.2 m; a crop field's headland was ONE 30 m quad
  // chording 0.6 m over the dips), so every foot and every tyre on a yard, a sidewalk, a lot or a road sank into what was drawn. Now:
  //   * every overlay vertex is heightAt0 + OVERLAY_BIAS (paint PAINT_BIAS: 1 cm over what it is painted on), and the polygon offsets (-2 roads, -3 town
  //     ground) keep that 2 cm winning the depth test;
  //   * every overlay polygon is CONFORMED (conformPoly): the lattice is piecewise linear, so the worst departure of a plane piece from it is at a lattice node
  //     inside the piece or where a lattice line crosses its edge (chordErr, exact). A piece that departs by more than CONFORM_EPS anywhere is split along a
  //     lattice line and each half conformed again (a piece inside one lattice triangle IS the ground); a quad first tries both of its diagonals;
  //   * no two surfaces of one overlay mesh lie closer than 1 cm (one polygon offset cannot separate them): a ribbon never draws over an earlier ribbon
  //     (ribbonFoot: the junctions are drawn once), the pool's rim and water are rings round each other on a hole in the deck, a crop field's rows and
  //     headland are its own lattice cells, court lines never overlap each other;
  //   * drawnGroundAt(x, z) answers the exact emitted top (a lookup of the emitted triangles, after buildCityGround), and everything that stands on an overlay
  //     reads it (kit props, cars) or, placed before the bake, overlayTopAt (= heightAt0 + OVERLAY_BIAS: what the conformed overlay emits on the level pads
  //     the towns, lots and yards stand on).
  const OVERLAY_BIAS = 0.02, PAINT_BIAS = 0.03, CONFORM_EPS = 0.004, PAINT_EPS = 0.00002;     // (paint is small and sits 1 cm over a conformed piece: it follows the ground closer)
  const overlayTopAt = (x, z) => heightAt0(x, z) + OVERLAY_BIAS;
  const LATK = LAT_CELLS / SIZE, latL = (x) => (x + SIZE / 2) * LATK, latW = (f) => f / LATK - SIZE / 2;
  const LFAM = [[1, 0], [0, 1], [1, 1]];          // the lattice's line families in lattice units: x = k, z = k and the cells' diagonal x + z = k (TerrainField.at)
  /** the largest |ground - plane| over the triangle a, b, c whose plane passes through heightAt0 at its corners (exact against the lattice ground) */
  function chordErr(ax, az, bx, bz, cx, cz) {
    const ha = heightAt0(ax, az), hb = heightAt0(bx, bz), hc = heightAt0(cx, cz);
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (!(Math.abs(d) > 1e-12)) return 0;
    let e = 0;
    const test = (x, z) => {
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      const v = Math.abs(heightAt0(x, z) - (l1 * ha + l2 * hb + (1 - l1 - l2) * hc));
      if (v > e) e = v;
    };
    const P0x = latL(ax), P0z = latL(az), P1x = latL(bx), P1z = latL(bz), P2x = latL(cx), P2z = latL(cz), Px = [P0x, P1x, P2x], Pz = [P0z, P1z, P2z];
    for (let i = 0; i < 3; i++) {
      const px = Px[i], pz = Pz[i], qx = Px[(i + 1) % 3], qz = Pz[(i + 1) % 3];
      for (let f = 0; f < 3; f++) {
        const a = LFAM[f][0], b = LFAM[f][1], vp = a * px + b * pz, vq = a * qx + b * qz, lo = Math.min(vp, vq), hi = Math.max(vp, vq);
        for (let k = Math.floor(lo) + 1; k < hi; k++) { const t = (k - vp) / (vq - vp); test(latW(px + (qx - px) * t), latW(pz + (qz - pz) * t)); }
      }
    }
    const i0 = Math.ceil(Math.min(P0x, P1x, P2x)), i1 = Math.floor(Math.max(P0x, P1x, P2x)), j0 = Math.ceil(Math.min(P0z, P1z, P2z)), j1 = Math.floor(Math.max(P0z, P1z, P2z));
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const x = latW(i), z = latW(j), l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (l1 >= -1e-9 && l2 >= -1e-9 && 1 - l1 - l2 >= -1e-9) test(x, z);
    }
    return e;
  }
  /** twice the signed area of a polygon [[x, z], ...] (negative = the winding whose triangles face +Y) */
  function polyArea2(P) { let s = 0; for (let i = 0; i < P.length; i++) { const p = P[i], q = P[(i + 1) % P.length]; s += p[0] * q[1] - q[0] * p[1]; } return s; }
  /** a convex polygon split by the line a x + b z = c: [the part on the <= side, the part on the >= side] (null for an empty or degenerate part) */
  function splitConvex(P, a, b, c) {
    const L = [], R = [];
    for (let i = 0; i < P.length; i++) {
      const p = P[i], q = P[(i + 1) % P.length], dp = a * p[0] + b * p[1] - c, dq = a * q[0] + b * q[1] - c;
      if (dp <= 0) L.push(p);
      if (dp >= 0) R.push(p);
      if ((dp < 0 && dq > 0) || (dp > 0 && dq < 0)) { const t = dp / (dp - dq), m = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]; L.push(m); R.push(m); }
    }
    const ok = (Q) => Q.length >= 3 && Math.abs(polyArea2(Q)) > 1e-6;
    return [ok(L) ? L : null, ok(R) ? R : null];
  }
  /** convex P minus convex Q: the convex pieces of P outside Q (P itself when they do not overlap) */
  function subtractConvex(P, Q) {
    const out = [], sQ = polyArea2(Q) > 0 ? 1 : -1;
    let rest = P;
    for (let i = 0; i < Q.length && rest; i++) {
      const a = Q[i], b = Q[(i + 1) % Q.length], A = -(b[1] - a[1]), B = b[0] - a[0], C = A * a[0] + B * a[1];   // A x + B z - C > 0: left of a -> b
      const [lo, hi] = splitConvex(rest, A, B, C);
      const outside = sQ > 0 ? lo : hi, inside = sQ > 0 ? hi : lo;
      if (outside) out.push(outside);
      rest = inside;
    }
    return out;
  }
  /** do two convex polygons overlap with a positive area? (separating axes) */
  function convexOverlap(P, Q) {
    for (const S of [P, Q]) for (let i = 0; i < S.length; i++) {
      const a = S[i], b = S[(i + 1) % S.length], nx = -(b[1] - a[1]), nz = b[0] - a[0];
      let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
      for (const p of P) { const v = nx * p[0] + nz * p[1]; if (v < p0) p0 = v; if (v > p1) p1 = v; }
      for (const q of Q) { const v = nx * q[0] + nz * q[1]; if (v < q0) q0 = v; if (v > q1) q1 = v; }
      const tol = 1e-6 * Math.hypot(nx, nz);
      if (p1 <= q0 + tol || q1 <= p0 + tol) return false;
    }
    return true;
  }
  const bboxOf = (P) => { let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity; for (const p of P) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1]; } return [x0, z0, x1, z1]; };
  const rectPoly = (x0, z0, x1, z1) => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  /** the fan start whose triangles all stay within eps of the lattice ground (a quad: one of its two diagonals), or -1 */
  function fanWithin(P, eps) {
    const n = P.length;
    for (let f = 0; f < (n === 3 ? 1 : n === 4 ? 2 : n); f++) {
      let ok = true;
      for (let i = 1; i + 1 < n && ok; i++) { const a = P[f], b = P[(f + i) % n], c = P[(f + i + 1) % n]; if (chordErr(a[0], a[1], b[0], b[1], c[0], c[1]) > eps) ok = false; }
      if (ok) return f;
    }
    return -1;
  }
  /** conform a convex polygon: push { P, f } pieces (f = its fan start), each within eps of the ground, split along lattice lines only where needed */
  function conformPoly(P, eps, out) {
    const f = fanWithin(P, eps);
    if (f >= 0) { out.push({ P, f }); return; }
    let best = null;
    for (const [a, b] of LFAM) {
      let lo = Infinity, hi = -Infinity;
      for (const p of P) { const v = a * latL(p[0]) + b * latL(p[1]); if (v < lo) lo = v; if (v > hi) hi = v; }
      const k0 = Math.floor(lo + 1e-6) + 1, k1 = Math.ceil(hi - 1e-6) - 1;
      if (k0 > k1) continue;
      const span = (hi - lo) / (a && b ? Math.SQRT2 : 1);
      if (!best || span > best.span) best = { a, b, k: Math.min(k1, Math.max(k0, Math.round((lo + hi) / 2))), span };
    }
    if (!best) { out.push({ P, f: 0 }); return; }              // inside one lattice triangle: the piece IS the ground
    const [L, R] = splitConvex(P, best.a, best.b, best.a && best.b ? best.k / LATK - SIZE : latW(best.k));
    if (L) conformPoly(L, eps, out);
    if (R) conformPoly(R, eps, out);
  }
  /** an overlay mesh under construction (vertices shared where position, normal and colour agree) */
  const mkOverlay = (withColor) => ({ pos: [], nor: [], col: withColor ? [] : null, uv: [], idx: [], vmap: new Map() });
  const _ovC = new THREE.Color();
  /** draw the convex polygon P (any winding) as conformed pieces in the overlay T, every vertex at heightAt0 + bias, coloured hex (null: T has no colour) */
  function overlayPoly(T, P, bias, hex, eps) {
    if (!P || P.length < 3 || Math.abs(polyArea2(P)) < 1e-6) return;
    if (polyArea2(P) > 0) P = P.slice().reverse();
    const pieces = [];
    conformPoly(P, eps == null ? CONFORM_EPS : eps, pieces);
    let cr = 0, cg = 0, cb = 0;
    if (T.col) { _ovC.set(hex); cr = _ovC.r; cg = _ovC.g; cb = _ovC.b; }
    for (const pc of pieces) {
      const Q = pc.P, n = Q.length, Y = new Array(n);
      for (let i = 0; i < n; i++) { const y = heightAt0(Q[i][0], Q[i][1]) + bias; Y[i] = y - y === 0 ? y : waterY; }
      let nx = 0, ny = 0, nz = 0;                                              // Newell's normal of the piece
      for (let i = 0; i < n; i++) { const a = Q[i], b = Q[(i + 1) % n], ya = Y[i], yb = Y[(i + 1) % n]; nx += (ya - yb) * (a[1] + b[1]); ny += (a[1] - b[1]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (ya + yb); }
      const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
      if (ny < 0.2) { nx = 0; ny = 1; nz = 0; }
      const vi = new Array(n);
      for (let i = 0; i < n; i++) {
        const x = Q[i][0], z = Q[i][1];
        const key = Math.round(x * 1e4) + ":" + Math.round(z * 1e4) + ":" + bias + ":" + (T.col ? hex : "") + ":" + Math.round(nx * 1e3) + ":" + Math.round(nz * 1e3);
        let v = T.vmap.get(key);
        if (v === undefined) {
          v = T.pos.length / 3;
          T.vmap.set(key, v);
          T.pos.push(x, Y[i], z); T.nor.push(nx, ny, nz); T.uv.push(x / ROAD_TILE, z / ROAD_TILE);
          if (T.col) T.col.push(cr, cg, cb);
        }
        vi[i] = v;
      }
      const f = pc.f;
      for (let i = 1; i + 1 < n; i++) {
        const a = Q[f], b = Q[(f + i) % n], c = Q[(f + i + 1) % n];
        if (Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) < 1e-9) continue;     // (a sliver of three collinear points)
        T.idx.push(vi[f], vi[(f + i) % n], vi[(f + i + 1) % n]);
      }
    }
  }
  /** the finished overlay as an indexed BufferGeometry (position, normal, uv[, color]) */
  function overlayGeo(T) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(T.pos, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(T.nor, 3));
    if (T.col) geo.setAttribute("color", new THREE.Float32BufferAttribute(T.col, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(T.uv, 2));
    geo.setIndex(T.idx);
    return geo;
  }
  // drawnGroundAt: the emitted overlays' triangles on a 4 m grid, built once after buildCityGround (the overlay builders' own arrays, held until the cars are
  // settled, then freed: nothing of it lives in the match)
  let ovIndex = null;
  function buildOverlayIndex(list) {
    const CSZ = 4, NCELL = Math.ceil(SIZE / CSZ) + 1, cells = new Map();
    list.forEach((T, s) => {
      const P = T.pos, I = T.idx;
      for (let t = 0; t < I.length; t += 3) {
        const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
        const i0 = Math.floor((Math.min(P[a], P[b], P[c]) + HALF) / CSZ), i1 = Math.floor((Math.max(P[a], P[b], P[c]) + HALF) / CSZ);
        const j0 = Math.floor((Math.min(P[a + 2], P[b + 2], P[c + 2]) + HALF) / CSZ), j1 = Math.floor((Math.max(P[a + 2], P[b + 2], P[c + 2]) + HALF) / CSZ);
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = j * NCELL + i; let e = cells.get(k); if (!e) cells.set(k, (e = [])); e.push(t * 4 + s); }
      }
    });
    ovIndex = { CSZ, NCELL, cells, list };
  }
  /** the drawn top of the ground at (x, z): the highest emitted overlay surface (town ground, paint, road) within 0.6 m of heightAt0 there, else heightAt0 */
  function drawnGroundAt(x, z) {
    const h = heightAt0(x, z);
    if (!ovIndex) return h;
    const e = ovIndex.cells.get(Math.floor((z + HALF) / ovIndex.CSZ) * ovIndex.NCELL + Math.floor((x + HALF) / ovIndex.CSZ));
    if (!e) return h;
    let top = h;
    for (let k = 0; k < e.length; k++) {
      const T = ovIndex.list[e[k] & 3], t = e[k] >> 2, P = T.pos, I = T.idx, a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ax = P[a], az = P[a + 2], bx = P[b], bz = P[b + 2], cx = P[c], cz = P[c + 2];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (!(Math.abs(d) > 1e-12)) continue;
      const l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d, l3 = 1 - l1 - l2;
      if (l1 < -1e-9 || l2 < -1e-9 || l3 < -1e-9) continue;
      const y = l1 * P[a + 1] + l2 * P[b + 1] + l3 * P[c + 1];
      if (y > top && y - h < 0.6) top = y;
    }
    return top;
  }

  const roadGeos = [];                                  // merged into one asphalt mesh after structures
  const roadQueue = [];                                 // { x0, z0, x1, z1, width } dry sections waiting for the bake
  const lotQueue = [];                                  // { cx, cz, w, d } parking lots waiting for the bake
  const ROAD_STEP = 2;      // metres between cross-sections (the lattice pitch is 2.63: the ribbon samples the ground at its own resolution)
  const ROAD_XS = [-1, -0.5, 0, 0.5, 1];   // cross-section offsets, x half-width
  const ROAD_DRY = 0.35;    // a road section needs its centreline this far above the waterline
  const themedRoads = mapId !== "ashgrid";   // Wave 7b: see roadRibbon
  const ROAD_XS_T = [-1, -0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75, 1];   // (the themed maps: nine cross-section vertices, so a triangle is 1.2 m across the ground's shoulder instead of 2.5 m)
  const roadStats = { registered: 0, sections: 0, droppedWet: 0, metres: 0, metresDropped: 0 };
  const roadLog = [];       // the dry sections as built, kept for the gates and the screenshot tools
  function road(x0, z0, x1, z1, width) {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 1) return;
    roadStats.registered++;
    const prof = field.profile([[x0, z0], [x1, z1]]);
    let run = [];
    const flush = () => {
      if (run.length >= 3) {                              // >= 8 m
        field.registerCorridor(null, width, { profile: run });
        const a = run[0], b = run[run.length - 1];
        roadQueue.push({ x0: a.x, z0: a.z, x1: b.x, z1: b.z, width });
        roadStats.sections++; roadStats.metres += b.s - a.s;
      } else if (run.length) { roadStats.droppedWet++; roadStats.metresDropped += run[run.length - 1].s - run[0].s; }
      run = [];
    };
    for (const q of prof) { if (q.p >= waterY + ROAD_DRY) run.push(q); else flush(); }
    flush();
  }
  // the ribbons and lots: ONE overlay (roadOv), every vertex on the baked ground + OVERLAY_BIAS
  const roadOv = mkOverlay(false);
  const ribbonFoot = [];    // the footprints of the ribbons drawn so far: a later ribbon is cut where it would lie on an earlier one (r6: a junction is drawn once)
  const ribbonStats = { ribbons: 0, cells: 0, runs: 0, cutCells: 0, houseCells: 0 };
  // the ribbon itself: a strip of cross-sections (the ground sampled at EVERY vertex), conformed. Cells whose row touches nothing (no house, no earlier ribbon)
  // are drawn as runs: consecutive rows merge while every merged cell stays within CONFORM_EPS of the ground (a level street is a handful of long quads; a
  // curved link keeps its cells, and a cell that departs is split along lattice lines)
  function roadRibbon(x0, z0, x1, z1, width) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz);
    if (len < 1) return;
    const n = Math.max(1, Math.ceil(len / (themedRoads ? 1.6 : ROAD_STEP)));
    const ux = dx / len, uz = dz / len;      // along
    const px = -uz, pz = ux;                 // perpendicular
    const XS = themedRoads ? ROAD_XS_T : ROAD_XS, hw = width / 2, W2 = XS.length;
    const V = (i, j) => [x0 + dx * (i / n) + px * XS[j] * hw, z0 + dz * (i / n) + pz * XS[j] * hw];
    const cell = (i, j, i2) => [V(i, j), V(i2, j), V(i2, j + 1), V(i, j + 1)];
    const foot = [V(0, 0), V(n, 0), V(n, W2 - 1), V(0, W2 - 1)], fb = bboxOf(foot);
    const prior = ribbonFoot.filter((q) => q.bb[0] < fb[2] && q.bb[2] > fb[0] && q.bb[1] < fb[3] && q.bb[3] > fb[1]);
    ribbonStats.ribbons++;
    // a row is PLAIN when none of its cells is under a house (WAVE 8: no piece of ribbon over a house's floor) or on an earlier ribbon
    const plain = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      let ok = 1;
      for (let j = 0; j < W2 - 1 && ok; j++) {
        const P = cell(i, j, i + 1);
        if (houses.length && P.some((p) => underHouse(p[0], p[1]))) ok = 0;
        else for (const q of prior) if (convexOverlap(P, q.P)) { ok = 0; break; }
      }
      plain[i] = ok;
    }
    for (let i = 0; i < n;) {
      if (!plain[i]) {
        for (let j = 0; j < W2 - 1; j++) {
          const P = cell(i, j, i + 1);
          ribbonStats.cells++;
          if (houses.length && P.some((p) => underHouse(p[0], p[1]))) { ribbonStats.houseCells++; continue; }
          let parts = [P];
          for (const q of prior) { if (!parts.length) break; const nx = []; for (const R of parts) { if (convexOverlap(R, q.P)) { nx.push(...subtractConvex(R, q.P)); ribbonStats.cutCells++; } else nx.push(R); } parts = nx; }
          for (const R of parts) overlayPoly(roadOv, R, OVERLAY_BIAS, null);
        }
        i++;
        continue;
      }
      let e = i + 1;                                                           // [i, e): a run of plain rows
      while (e < n && plain[e]) {
        let ok = true;
        for (let j = 0; j < W2 - 1 && ok; j++) if (fanWithin(cell(i, j, e + 1), CONFORM_EPS) < 0) ok = false;
        if (!ok) break;
        e++;
      }
      for (let j = 0; j < W2 - 1; j++) overlayPoly(roadOv, cell(i, j, e), OVERLAY_BIAS, null);
      ribbonStats.cells += (e - i) * (W2 - 1); ribbonStats.runs++;
      i = e;
    }
    ribbonFoot.push({ P: foot, bb: fb });
  }
  function lotPlane(cx, cz, w, d) {
    // the lot's asphalt on its (padded, level) ground: 4 m cells, conformed
    const nx = Math.max(2, Math.round(w / 4)), nz = Math.max(2, Math.round(d / 4)), x0 = cx - w / 2, z0 = cz - d / 2;
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) overlayPoly(roadOv, rectPoly(x0 + w * i / nx, z0 + d * j / nz, x0 + w * (i + 1) / nx, z0 + d * (j + 1) / nz), OVERLAY_BIAS, null);
  }
  // runs once, after the bake: every queued ribbon and lot on the final ground
  function emitRoads() {
    for (const r of roadQueue) { roadRibbon(r.x0, r.z0, r.x1, r.z1, r.width); roadLog.push(r); surfSeg(r.x0, r.z0, r.x1, r.z1, r.width, SG_CONCRETE); }
    for (const l of lotQueue) { lotPlane(l.cx, l.cz, l.w, l.d); surfRect(l.cx - l.w / 2, l.cz - l.d / 2, l.cx + l.w / 2, l.cz + l.d / 2, SG_CONCRETE); }
    if (roadOv.idx.length) roadGeos.push(overlayGeo(roadOv));
    roadOv.vmap.clear();
    roadQueue.length = 0; lotQueue.length = 0;
  }
  // greedy nearest-neighbour tree over the POIs → a connected road network
  function buildRoads(width) {
    for (let i = 1; i < pois.length; i++) {
      let best = -1, bd = 1e9;
      for (let j = 0; j < i; j++) { const d = Math.hypot(pois[i].x - pois[j].x, pois[i].z - pois[j].z); if (d < bd) { bd = d; best = j; } }
      if (best >= 0) road(pois[i].x, pois[i].z, pois[best].x, pois[best].z, width || 7);
    }
  }
  function parkingLot(cx, cz, w, d, poi) {
    // a level pad under the whole lot (the plane used to hug a slope; before that one slab dropped at the centre floated or buried at the
    // corners); the asphalt is laid after the bake
    // a lot that is partly under water is not built (Palm Bay's lay in the surf on a third of the seeds: asphalt and cars below the waterline)
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (heightAt0(cx + (i - 1) * w / 2, cz + (j - 1) * d / 2) < waterY + 0.25) return;
    // ...nor one that touches two pads on different levels (it can join only one level, and the other building would then stand 0.1 m off a level
    // floor: Savanna Outpost seed 53 - a lot is asphalt and four cars, a building is never moved or dropped for it)
    const op = field.overlapPad(cx - w / 2 - 0.3, cx + w / 2 + 0.3, cz - d / 2 - 0.3, cz + d / 2 + 0.3);
    if (op !== null && op.all.some((q) => Math.abs(q.h - op.pad.h) > 0.02)) return;
    groundPad(cx, cz, w / 2 + 0.3, d / 2 + 0.3, { gen: "parkingLot" });
    lotQueue.push({ cx, cz, w, d });
    for (let i = 0; i < 4; i++) {
      const px = cx - w / 2 + 3 + (i % 2) * (w - 6), pz = cz - d / 2 + 3 + Math.floor(i / 2) * (d - 6);
      props.car.push({ x: px, y: heightAt0(px, pz), z: pz, s: 2.1, ry: 0, cset: "lot" });
    }
  }
  // ── C-PAD in the generators ───────────────────────────────────────────────────────────────────────────────────────
  // groundPad(cx, cz, hx, hz): level the ground under an axis-aligned footprint (centre + half extents; every building here is a quarter
  // turn, so its footprint is a rectangle) at the MEDIAN of a 5 x 5 sample of the ground under it, and return that height: the generator
  // builds on it (y = groundPad(...)), so walls, floors, door lintels and loot are authored on the level the lattice really holds under
  // them (the lattice cell is flat there: PAD_MARGIN). The falloff grows with the cut/fill the flat core asks for (the worst departure of the
  // natural ground from the pad level over footprint + margin): 3 m on level ground, 4.7 m at 1 m, 9 m at 3 m, capped at 12 m. The steepest
  // slope of a smoothstep falloff is 1.5 x cut / falloff, so a 4 m cut ends at ~0.65 (a 6.5 m cap left a steeple on a river bank in a 72 degree wall). A lot is never rejected or moved for its relief: that would change which
  // houses exist and with them the loot census. `gen` only labels the pad in the stats.
  const padLog = [];
  let padReuse = false;      // WAVE 7 (the Savanna city): a footprint whose flat core lies INSIDE an earlier pad's core registers nothing and stands on that pad (a block-wide plateau carries its buildings)
  // THE C-PAD CONTRACT (6A provides; 6B's towngen output and Wave-7 wiring call these): both must run BEFORE `field.bake()` below (that is
  // "before the terrain is built"); they return the stored height / the number of corridor segments. A polygon pad takes `{ poly: [[x, z], ...] }`.
  //   registerPad(shape, height, falloffM)        a flat area; shape = { x0, x1, z0, z1 } | { poly } | [[x, z], ...]
  //   registerCorridor(polyline, width, opts)     a road; opts.profile = TerrainField.profile() samples to register part of one
  const registerPad = (shape, height, falloffM) => field.registerPad(shape, height, falloffM);
  const registerCorridor = (polyline, width, opts) => field.registerCorridor(polyline, width, opts);
  void registerPad; void registerCorridor;                 // (groundPad() and road() are the callers: the Wave-7 city's plateaus, yards and streets go through them too)
  function groundPad(cx, cz, hx, hz, opts) {
    opts = opts || {};
    const hs = [];
    let lo = 1e9, hi = -1e9;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const h = heightAt0(cx - hx + (2 * hx) * i / 4, cz - hz + (2 * hz) * j / 4);
      hs.push(h); if (h < lo) lo = h; if (h > hi) hi = h;
    }
    hs.sort((a, b) => a - b);
    // A footprint whose flat core shares a lattice node with an earlier pad's joins that level, whatever the difference: one node cannot hold
    // two heights, so two buildings that close (a house at the corner of a crossroads stood 1.5 m up one doorway when each pad kept its own
    // median; two huts 5 m apart on a slope left one 0.14 m off) are either one level or neither is exact. The same core asked for twice (a tower
    // whose pad was laid early, see the isla_viva branch) is the same pad.
    const op = field.overlapPad(cx - hx, cx + hx, cz - hz, cz + hz);
    if (op !== null && op.same) return op.pad.h;
    if (padReuse && op !== null) {
      const sr = TerrainField.snapRect(cx - hx, cx + hx, cz - hz, cz + hz);
      if (op.pad.poly === null && op.pad.x0 <= sr.x0 && op.pad.x1 >= sr.x1 && op.pad.z0 <= sr.z0 && op.pad.z1 >= sr.z1) return op.pad.h;
    }
    const lvl = op !== null ? op.pad.h : null;
    const H = lvl !== null ? lvl : (opts.level != null ? opts.level : hs[12]), relief = hi - lo;
    // the cut / fill the flat core really asks for: the ground over the footprint AND the margin that makes the lattice cells level (7 x 7 samples)
    const mg = LAT_PITCH + 0.01;
    let cut = 0;
    for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) cut = Math.max(cut, Math.abs(heightAt0(cx - hx - mg + (2 * (hx + mg)) * i / 6, cz - hz - mg + (2 * (hz + mg)) * j / 6) - H));
    const fo = Math.min(12, Math.max(3, 2.5 + 2.2 * cut));
    const h = field.registerPad({ x0: cx - hx, x1: cx + hx, z0: cz - hz, z1: cz + hz }, H, fo);
    padLog.push({ gen: opts.gen || "?", x: cx, z: cz, hx, hz, h, relief, fo, merged: lvl !== null, cut });
    return h;
  }
  // The lowest ground under a turned w x d box (5 x 3 samples over its outline): a wall or a plank cut from there never hangs in the air
  // on the downhill end (rubble slabs, log piles and ruin fragments hung up to 0.9 m over a slope at their centre height).
  function lowGround(cx, cz, w, d, rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    let lo = Infinity;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const u = (i / 4 - 0.5) * w, v = (j / 2 - 0.5) * d;
      const g = heightAt0(cx + u * c + v * s, cz - u * s + v * c);
      if (g < lo) lo = g;
    }
    return lo;
  }
  // ...and the highest (the same 5 x 3 samples): the car-cover walls (WORLD_CARS off) stand their full height above it
  function highGround(cx, cz, w, d, rot) {
    const c = Math.cos(rot), s = Math.sin(rot);
    let hi = -Infinity;
    for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) {
      const u = (i / 4 - 0.5) * w, v = (j / 2 - 0.5) * d;
      const g = heightAt0(cx + u * c + v * s, cz - u * s + v * c);
      if (g > hi) hi = g;
    }
    return hi;
  }
  // a house: textured walls + a distinct COLOURED roof (reads as a town from the air)
  // Every wall goes through addBoxR in LOCAL space so `rot` moves the slab as well
  // as turning it (see addBoxR). Two structural changes on top of that: the side
  // walls carry a real window aperture and the back wall carries a second door.
  // Before, a house was four solid walls with ONE door — a blind box with a single
  // entrance, unroofable (the roof deck spans y+3.60..y+3.90 against a maximum
  // mountable height of jumpV²/2|g| + STEP_UP = 7.8²/44 + 0.55 = 1.93 m) and, with
  // building permanently removed, impossible to hold or push. Aperture geometry:
  // standing eye y+1.62 clears the 1.20 m sill by 0.42 m while crouched eye y+0.97
  // is 0.23 m below it, so crouching behind the wall is real cover; the sill top
  // exceeds STEP_UP (0.55) so you cannot step through, and a 1.38 m jump apex puts
  // the capsule at y+1.38..y+3.18, overlapping the header at y+2.30 — blockedHoriz
  // still blocks. It is a firing port; the back door is the second entrance.
  // `o` (Wave 7, optional - the legacy callers pass none and get exactly the old building): { H wall height (default 3.4; halls, barns and sheds differ),
  // flat (no ridge cap: a shop or a hall), loot (probability of the floor item), chest (probability of the chest) }. With `o.loot` set the loot comes from
  // those two probabilities instead of the legacy "always one item, a chest half the time".
  function house(x, z, w, d, rot, wallC, roofC, poiId, o) {
    const H = (o && o.H) || 3.4, T = 0.32, doorW = (o && o.doorW) || 1.4, winW = 1.2;
    // C-PAD: the roof deck (w + 0.7 by d + 0.7, turned by the quarter turn `rot`) is the widest thing in the footprint
    const rc = Math.abs(Math.cos(rot)), rs = Math.abs(Math.sin(rot));
    // Wave 7b: o.y0 = the floor stands on a DECK (the docks village): no pad, the walls start at y0; o.wallTex = the texture kind of the walls (a lodge: "plank")
    const y = o && o.y0 != null ? o.y0 : groundPad(x, z, (rc * (w + 0.7) + rs * (d + 0.7)) / 2 + 0.05, (rs * (w + 0.7) + rc * (d + 0.7)) / 2 + 0.05, { gen: "house" });
    const WO = o && o.wallTex ? { tex: o.wallTex } : undefined;
    const segW = w / 2 - doorW / 2, segD = d / 2 - winW / 2;
    const jamb = d / 4 + winW / 4, pier = w / 4 + doorW / 4;
    // WAVE 7 (7A2) `o.style`: a styled building (the Savanna city's) gets facade windows, a roof shape, a canopy / awning and a chimney, all cosmetic (no collider),
    // and its door is 2.7 m under the lintel whatever its height (a two-storey house or a shop would otherwise have a 6 m door; the wall above is filled in).
    const st = (o && o.style) || null;
    // Wave 7b stage B `o.upper` (themed two-storey houses / shops): a REAL upper floor at y + UP (UP = the storey height): a slab with a stairwell, an interior ramp along one side wall,
    // a second window opening in each side wall and a floor item upstairs - the two-storey front stops being a fake. Savanna never passes it.
    const UP = o && o.upper && st && st.storeys === 2 ? (st.floorH || 3.4) : 0;
    addBoxR(x, z, -pier, -d / 2, y + H / 2, segW, H, T, wallC, rot, WO);                // back, L of back door
    addBoxR(x, z, pier, -d / 2, y + H / 2, segW, H, T, wallC, rot, WO);                 // back, R of back door
    addBoxR(x, z, 0, -d / 2, st ? y + 3.05 : y + H - 0.35, doorW, 0.7, T, wallC, rot, WO);              // back door lintel
    if (st && H > 3.4 + 1e-6) addBoxR(x, z, 0, -d / 2, y + (3.4 + H) / 2, doorW, H - 3.4, T, wallC, rot, WO);
    for (const sx of [-1, 1]) {                                                     // side walls with a window band
      addBoxR(x, z, sx * w / 2, -jamb, y + H / 2, T, H, segD, wallC, rot, WO);
      addBoxR(x, z, sx * w / 2, jamb, y + H / 2, T, H, segD, wallC, rot, WO);
      addBoxR(x, z, sx * w / 2, 0, y + 0.60, T, 1.20, winW, wallC, rot, WO);            // sill  (y+0.00..y+1.20)
      if (UP) {                                                                       // two openings: the lintel + upper sill (y+2.30..y+UP+1.20), the upper header (y+UP+2.30..y+H)
        addBoxR(x, z, sx * w / 2, 0, y + (2.30 + UP + 1.20) / 2, T, UP + 1.20 - 2.30, winW, wallC, rot, WO);
        addBoxR(x, z, sx * w / 2, 0, y + UP + 2.30 + (H - UP - 2.30) / 2, T, H - UP - 2.30, winW, wallC, rot, WO);
      } else if (o && o.H) addBoxR(x, z, sx * w / 2, 0, y + 2.30 + (H - 2.30) / 2, T, H - 2.30, winW, wallC, rot, WO);   // header (y+2.30..y+H)
      else addBoxR(x, z, sx * w / 2, 0, y + 2.85, T, 1.10, winW, wallC, rot, WO);       // header (y+2.30..y+3.40)
    }
    if (UP) houseUpper(x, z, w, d, rot, y, UP, T, wallC, poiId, o);
    addBoxR(x, z, -pier, d / 2, y + H / 2, segW, H, T, wallC, rot, WO);                 // front L of door
    addBoxR(x, z, pier, d / 2, y + H / 2, segW, H, T, wallC, rot, WO);                  // front R of door
    addBoxR(x, z, 0, d / 2, st ? y + 3.05 : y + H - 0.35, doorW, 0.7, T, wallC, rot, WO);               // door lintel
    if (st && H > 3.4 + 1e-6) addBoxR(x, z, 0, d / 2, y + (3.4 + H) / 2, doorW, H - 3.4, T, wallC, rot, WO);
    // The deck used to sit at y+H+0.35 (spanning H+0.20..H+0.50): a 20 cm slit of daylight between the walls' top (y+H) and the roof, on every
    // house in every match. Resting it ON the walls (H+0.00..H+0.30) puts the roof surface 0.20 m lower, the ridge cap with it.
    addBoxR(x, z, 0, 0, y + H + 0.15, w + 0.7, 0.3, d + 0.7, roofC, rot, { tex: "shingle" });   // roof deck (overhangs)
    if (!st && !(o && o.flat)) addBoxR(x, z, 0, 0, y + H + 0.65, w * 0.5, 0.7, d + 0.5, shade(roofC, 0.88), rot, { tex: "shingle" }); // ridge cap
    if (st) houseStyle(x, z, w, d, rot, y, H, T, doorW, segW, pier, wallC, roofC, st, o);
    if (o && o.loot != null) {
      if (rng() < o.loot) loot(x, y + 0.5, z, poiId);
      if (rng() < o.chest) chest(x + (rng() - 0.5) * w * 0.4, y + 0.6, z + (rng() - 0.5) * d * 0.4, poiId);
      return y;
    }
    loot(x, y + 0.5, z, poiId);
    if (rng() < 0.5) chest(x + (rng() - 0.5) * w * 0.4, y + 0.6, z + (rng() - 0.5) * d * 0.4, poiId);
  }
  // WAVE 7 (7A2): the cosmetic dressing of a styled building (see house()): roof shape (0 gable along the depth, 1 gable across, 2 flat with a parapet, 3 stepped hip),
  // chimney, rooftop unit, front / back / side windows on every storey, a shop's glass front and awning, a house's door canopy. Nothing here collides: the walls, doors
  // and window apertures of house() stay exactly as they were; panes sit 2.5 cm proud of the wall faces.
  function houseStyle(x, z, w, d, rot, y, H, T, doorW, segW, pier, wallC, roofC, st, o) {
    const NC = { collide: false }, ry = y + H + 0.3, roofD = shade(roofC, 0.88);
    const fh = st.floorH || 3.4, storeys = st.storeys || 1;
    if (st.roof === 0) addBoxR(x, z, 0, 0, ry + 0.35, w * 0.5, 0.7, d + 0.5, roofD, rot, { tex: "shingle", collide: false });
    else if (st.roof === 1) addBoxR(x, z, 0, 0, ry + 0.35, w + 0.5, 0.7, d * 0.5, roofD, rot, { tex: "shingle", collide: false });
    else if (st.roof === 3) {
      addBoxR(x, z, 0, 0, ry + 0.3, w * 0.74, 0.6, d * 0.74, shade(roofC, 0.95), rot, { tex: "shingle", collide: false });
      addBoxR(x, z, 0, 0, ry + 0.85, w * 0.4, 0.5, d * 0.4, roofD, rot, { tex: "shingle", collide: false });
    } else {                                                                              // flat: a parapet round the deck
      const px = (w + 0.7) / 2 - 0.11, pz = (d + 0.7) / 2 - 0.11, pc = shade(wallC, 0.86);
      addBoxR(x, z, 0, pz, ry + 0.28, w + 0.7, 0.56, 0.22, pc, rot, NC); addBoxR(x, z, 0, -pz, ry + 0.28, w + 0.7, 0.56, 0.22, pc, rot, NC);
      addBoxR(x, z, px, 0, ry + 0.28, 0.22, 0.56, d + 0.7 - 0.44, pc, rot, NC); addBoxR(x, z, -px, 0, ry + 0.28, 0.22, 0.56, d + 0.7 - 0.44, pc, rot, NC);
    }
    if (st.trim) {                                                                        // a cornice band round the wall tops (cream or dark), proud of the walls by 5 cm
      const tc = st.trim === 1 ? shade(wallC, 1.22) : shade(wallC, 0.6), tz = d / 2 + T / 2 + 0.06, tx = w / 2 + T / 2 + 0.06, ty = y + H - 0.22;
      addBoxR(x, z, 0, tz, ty, w + 0.4, 0.4, 0.14, tc, rot, NC); addBoxR(x, z, 0, -tz, ty, w + 0.4, 0.4, 0.14, tc, rot, NC);
      addBoxR(x, z, tx, 0, ty, 0.14, 0.4, d + 0.4, tc, rot, NC); addBoxR(x, z, -tx, 0, ty, 0.14, 0.4, d + 0.4, tc, rot, NC);
    }
    if (st.chimney) addBoxR(x, z, st.chimney * w * 0.3, -d * 0.2, ry + (st.roof === 2 ? 0.9 : 1.2), 0.9, st.roof === 2 ? 1.8 : 2.4, 0.9, st.chimneyC || shade(wallC, 0.72), rot, NC);
    if (st.unit) addBoxR(x, z, -st.unit * w * 0.26, d * 0.2, ry + 0.55, 1.5, 1.1, 1.1, "#8f969c", rot, NC);                 // (a unit stands ON the deck: 1.1 m tall, centre ry + 0.55)
    const glass = st.glass || "#34495e", sill = shade(wallC, 0.7);
    const z1 = d / 2 + T / 2 + 0.025, z0 = -d / 2 - T / 2 - 0.025, x1 = w / 2 + T / 2 + 0.025;
    const wd = Math.min(1.6, segW - 0.9);
    for (let f = 0; f < storeys; f++) {
      const wy = y + f * fh + 1.6;
      if (wd >= 0.6) for (const sx of [-1, 1]) {
        if (!(f === 0 && st.shopfront)) {
          addBoxR(x, z, sx * pier, z1, wy, wd, 1.15, 0.05, glass, rot, NC);                  // front panes, one in each pier beside the door
          addBoxR(x, z, sx * pier, z1 + 0.04, wy - 0.68, wd + 0.3, 0.09, 0.16, sill, rot, NC);
        }
        if (!st.blindBack) addBoxR(x, z, sx * pier, z0, wy, wd, 1.15, 0.05, glass, rot, NC);  // back panes
      }
      if (f > 0 && !(o && o.upper)) for (const sx of [-1, 1]) addBoxR(x, z, sx * x1, 0, wy, 0.05, 1.15, 1.2, glass, rot, NC);   // an upper storey's side windows (the ground floor's are the apertures; a real upper floor has apertures too)
    }
    if (st.shopfront) {                                                                   // glass front: one tall pane in each pier, a sign band over the door
      const gw = Math.max(0.8, segW - 0.5);
      for (const sx of [-1, 1]) addBoxR(x, z, sx * pier, z1, y + 1.55, gw, 2.0, 0.05, glass, rot, NC);
      addBoxR(x, z, 0, z1 + 0.04, y + 3.78, Math.min(w - 0.6, doorW + 2.4), 0.5, 0.08, st.sign || shade(roofC, 0.9), rot, NC);
    }
    if (st.balcony && storeys >= 2) {
      // (stage B) a balcony across the upper floor's front: a 0.2 m slab 1.3 m deep at the floor level, a 1.0 m rail on its three open sides; exact colliders (a glider can land on it).
      // Its floor meets the front wall; there is no door onto it (the upper floor's windows are in the side walls): a balcony to look at, cover for whoever lands there.
      const bw = Math.min(w - 1.2, 7.0), bd = 1.3, by = y + fh, zf = d / 2 + T / 2, rc = st.railC || "#f4f1e8";
      addBoxR(x, z, 0, zf + bd / 2, by + 0.1, bw, 0.2, bd, shade(wallC, 0.85), rot);
      addBoxR(x, z, 0, zf + bd - 0.05, by + 0.7, bw, 1.0, 0.1, rc, rot);
      for (const sx of [-1, 1]) addBoxR(x, z, sx * (bw / 2 - 0.05), zf + bd / 2, by + 0.7, 0.1, 1.0, bd - 0.1, rc, rot);
      addBoxR(x, z, 0, zf + 0.2, by - 0.15, bw, 0.3, 0.4, shade(wallC, 0.75), rot, NC);                            // the beam it is cantilevered from (a band under its root)
    }
    if (st.awning) {
      const aw = Math.min(w - 0.8, w * 0.82);
      addBoxR(x, z, 0, d / 2 + 0.85, y + 3.2, aw, 0.1, 1.7, st.awning, rot, NC);
      addBoxR(x, z, 0, d / 2 + 1.72, y + 3.0, aw, 0.32, 0.08, shade(st.awning, 0.8), rot, NC);
    } else if (st.porch) {
      addBoxR(x, z, 0, d / 2 + 0.8, y + 2.85, doorW + 1.0, 0.14, 1.6, shade(roofC, 0.92), rot, NC);
    }
  }
  /** the real upper floor of a two-storey house (see house() `o.upper`): local frame of house() (door at +z, quarter turn `rot`). A 0.3 m slab over the whole inside at y + UP .. y + UP + 0.3
   *  minus a stairwell; a 2.0 m ramp along the -x or +x side wall (the parcel's own style stream does not decide it: the side is the one away from the house's x, so neighbours alternate)
   *  rising from the front (+z, by the door) toward the back onto the slab (a 0.3 m step at its top, under STEP_UP); the stairwell hole starts where a climber's head is still under the slab
   *  (stairHeadroomRun, as tower()). Every piece is an exact box (a quarter turn); the ramp's direction is turned with the house. Loot upstairs: one floor item with the house's floor odds. */
  function houseUpper(x, z, w, d, rot, y, UP, T, wallC, poiId, o) {
    const turn = ((Math.round(rot / (Math.PI / 2)) % 4) + 4) % 4, c = [1, 0, -1, 0][turn], s = [0, 1, 0, -1][turn];
    const ix = w / 2 - T / 2, iz = d / 2 - T / 2;                                       // the inside faces of the walls
    const side = ((Math.round(x * 2) + Math.round(z * 2)) & 1) ? 1 : -1, rw = 2.0, rx = side * (ix - 0.15 - rw / 2);
    // the ramp: foot at zf (front), top at zt (back), rising toward -z. Its foot stands 1.75 m inside the front wall: the run-up along its axis is inside the room (a capsule 1.2 m before the foot
    // clears the wall; with 0.6 m the straight approach started behind the wall - collisioncheck ramps-climb, 16 of 42)
    // (Wave 7b stage C) a LANDING at the foot: 2.6 m of floor between the foot and the front wall wherever the room is deep enough to keep the full run (1.35 x UP, 36.5 degrees), never less
    // than stage B's 1.75. With 1.75 m a body beside the stair near its foot stood 2.8 m from the front wall: a healer backing off along the stair met that wall after ~1.8 m and curled round the foot
    // (navcheck heal-pockets: 200 side:0.8 placements on Isla Viva / Deepwood moved 1.91-1.94 m in 2 s); the 10 m-deep houses keep their run and a 1.4-2.6 m strip behind the stair's top.
    const foot = Math.min(2.6, Math.max(1.75, 2 * iz - 0.3 - 1.35 * UP));
    const zf = iz - foot, run = Math.min(zf + iz - 0.3, 1.35 * UP), zt = zf - run;
    const nearD = stairHeadroomRun(UP, run);
    const hz0 = Math.max(-iz, zt - 0.05 * run), hz1 = Math.min(iz, Math.max(zt + 0.6 * run, zt + nearD)), hx0 = rx - rw / 2 - 0.15, hx1 = rx + rw / 2 + 0.15;
    const sc = mapId === "deepwood" ? "#8a6a48" : "#b08a5e", yc = y + UP + 0.15;               // (a boarded floor: the plank texture, a warm wood)
    const slab = (x0, x1, z0, z1) => { if (x1 - x0 > 0.05 && z1 - z0 > 0.05) addBoxR(x, z, (x0 + x1) / 2, (z0 + z1) / 2, yc, x1 - x0, 0.3, z1 - z0, sc, rot, { tex: "plank" }); };
    slab(-ix, Math.max(-ix, hx0), -iz, iz); slab(Math.min(ix, hx1), ix, -iz, iz);       // the strips left and right of the hole (full depth)
    slab(Math.max(-ix, hx0), Math.min(ix, hx1), -iz, hz0); slab(Math.max(-ix, hx0), Math.min(ix, hx1), hz1, iz);      // behind and in front of it
    const mz = (zf + zt) / 2, wx = x + rx * c + mz * s, wz = z - rx * s + mz * c;
    addRamp(wx, y, wz, rw, UP, run, _RAMP_TURN[turn][3], shade(wallC, 0.7));
    if (o && o.loot != null) { if (rng() < o.loot) { const lx = -rx * 0.5, lz = -iz * 0.35; loot(x + lx * c + lz * s, y + UP + 0.8, z - lx * s + lz * c, poiId); } }
  }
  // street dressing along a town's main street: lamp posts, market stalls, benches,
  // hydrants (all cosmetic — collide:false — so they add life without snagging players).
  // Street dressing is cosmetic (collide:false) but it is what the eye measures the ground against, and every piece used to hang off ONE
  // height sampled at its centre: lamp posts, stall posts and bench seats floated 10-40 cm on a slope (benches had no legs at all, the awning
  // sat 10 cm above its posts, the counter 55 cm above the ground). Now each leg / post / pole reaches down to the ground under ITSELF, and a
  // slab sits on the lowest ground under its footprint.
  function streetFurniture(cx, cz, A, span, minH) {
    const half = span / 2;
    for (const s of [-1, 1]) {
      for (let t = -half + 8; t <= half - 8; t += 16) {
        const lx = A ? cx + t : cx + s * 5.5, lz = A ? cz + s * 5.5 : cz + t, y = heightAt0(lx, lz);
        if (baseH(lx, lz) < minH) continue;
        addStilt(lx, lz, 0.22, y + 4.8, "#3a3d42", false);                                  // lamp pole
        addBox(lx, y + 4.9, lz, 0.5, 0.3, 0.5, "#ffe9a8", { collide: false });      // warm lamp head
        lampPts.push({ x: lx, y: y + 4.9, z: lz });
      }
    }
    for (let i = 0; i < 2; i++) {                                                    // market stalls
      const sx = A ? cx + (i ? 12 : -12) : cx + 9, sz = A ? cz + 9 : cz + (i ? 12 : -12), y = heightAt0(sx, sz);
      if (baseH(sx, sz) < minH) continue;
      for (const [dx, dz] of [[-1.5, -1], [1.5, -1], [-1.5, 1], [1.5, 1]]) addStilt(sx + dx, sz + dz, 0.15, y + 2.35, "#8a6a3a", false);   // posts run up INTO the awning (2.30..2.50)
      addBox(sx, y + 2.4, sz, 3.6, 0.2, 2.6, i ? "#c0563a" : "#3a7a9a", { collide: false });  // awning
      const cg = gMinRect(sx, sz - 1, 1.7, 0.25) - 0.06;                                       // counter: a solid from the ground up to 1.25 m
      addBox(sx, (cg + y + 1.25) / 2, sz - 1, 3.4, y + 1.25 - cg, 0.5, "#a8794f", { collide: false });
      loot(sx, y + 0.5, sz, null);
    }
    for (let i = 0; i < 4; i++) {                                                    // benches + hydrants
      const t = -half + rng() * span, s = rng() < 0.5 ? -1 : 1;
      const bx = A ? cx + t : cx + s * 7.5, bz = A ? cz + s * 7.5 : cz + t, y = heightAt0(bx, bz);
      if (baseH(bx, bz) < minH) continue;
      if (rng() < 0.55) {
        // seat on two legs (the seat is 0.36..0.64 above the centre ground); each leg reaches the ground under it; the backrest rests on the seat
        for (const lxo of [-0.8, 0.8]) {
          const lg = gMinRect(bx + lxo, bz, 0.06, 0.25) - 0.06;
          addBox(bx + lxo, (lg + y + 0.4) / 2, bz, 0.12, y + 0.4 - lg, 0.5, "#8a6a3a", { collide: false });
        }
        addBox(bx, y + 0.5, bz, 2, 0.28, 0.6, "#8a6a3a", { collide: false }); addBox(bx, y + 0.9, bz - 0.25, 2, 0.55, 0.15, "#8a6a3a", { collide: false });
      } else {                                                                      // hydrant
        const hg = gMinRect(bx, bz, 0.2, 0.2) - 0.06;
        addBox(bx, (hg + y + 1.0) / 2, bz, 0.4, y + 1.0 - hg, 0.4, "#c23b3b", { collide: false });
      }
    }
  }
  // a town: a main street through the POI with houses in lots on both sides facing
  // the road, plus a parking lot. `along` = street axis ("x" or "z").
  function town(p, wallCs, roofC, opts) {
    opts = opts || {};
    const R = p.r, minH = opts.minH != null ? opts.minH : 0.8, A = (opts.along || "x") === "x", nPer = opts.nPer || 4;
    if (A) road(p.x - R * 0.95, p.z, p.x + R * 0.95, p.z, 7); else road(p.x, p.z - R * 0.95, p.x, p.z + R * 0.95, 7);
    const span = R * 1.5;
    // town() and farmland() between them build 8 of the 25 POIs across all three
    // maps, and the only per-call variation was colours, street axis and house
    // count — so beyond the one hero landmark each map gets, no town had a
    // silhouette of its own on approach. `layout` and `signature` are the two
    // cheapest knobs that fix that without a new generator.
    const cross = opts.layout === "crossroads";
    if (cross) { if (A) road(p.x, p.z - R * 0.95, p.x, p.z + R * 0.95, 7); else road(p.x - R * 0.95, p.z, p.x + R * 0.95, p.z, 7); }
    houseRow(A, cross ? Math.max(2, Math.ceil(nPer / 2)) : nPer);
    if (cross) houseRow(!A, Math.max(2, Math.floor(nPer / 2)));
    function houseRow(A, nPer) {
    const step = span / nPer;
    for (const side of [-1, 1]) {
      for (let i = 0; i < nPer; i++) {
        const a0 = -span / 2 + (i + 0.5) * step + (rng() - 0.5) * 3, base = 11.5 + rng() * 2;
        // Retry the SETBACK outward before giving up on a house. A lot that steps
        // into the lake used to just drop the house and leave a gap in the street:
        // measured over 40 seeds, Lakeside Cabins built 64% of its 8 houses that way
        // (the POI snap does not help it — its centre is dry, its lots are not).
        // With the retry it builds 98%, and dry towns never enter the loop's second
        // iteration at all (Logging Camp and Savanna Outpost measure 100% either way).
        let hx = 0, hz = 0, okSet = false;
        for (const mul of [1, 1.5, 2.1, 2.7]) {
          const set = side * base * mul;
          const tx = A ? p.x + a0 : p.x + set, tz = A ? p.z + set : p.z + a0;
          if (baseH(tx, tz) >= minH) { hx = tx; hz = tz; okSet = true; break; }
        }
        if (!okSet) continue;
        const rot = A ? (side > 0 ? Math.PI : 0) : (side > 0 ? -Math.PI / 2 : Math.PI / 2);   // door faces the street
        house(hx, hz, 6 + rng() * 2, 5 + rng() * 1.5, rot, wallCs[i % wallCs.length], roofC, p.id);
      }
    }
    }
    parkingLot(A ? p.x + R * 0.78 : p.x, A ? p.z : p.z + R * 0.78, 15, 13, p);
    streetFurniture(p.x, p.z, A, span, minH);
    if (cross) streetFurniture(p.x, p.z, !A, span, minH);
    // one distinctive structure per town, drawn from the kit already in this file
    const sy = baseH(p.x, p.z);
    if (opts.signature === "clocktower" && sy >= minH) {
      const ty = tower(p.x, p.z - 26, 2, 7, wallCs[0], p.id);
      addBox(p.x, ty + 8.9, p.z - 26 + 3.6, 3, 3, 0.3, "#e8e0c8");   // clock face, visible down the street
    } else if (opts.signature === "depot" && sy >= minH) {
      for (let c = 0; c < 3; c++) {
        const dx = p.x + (c - 1) * 7, dz = p.z - 30;
        for (let b = 0; b < 4; b++) props.barrel.push({ x: dx + (b % 2) * 1.6, y: heightAt0(dx, dz), z: dz + Math.floor(b / 2) * 1.6, s: 1.4, ry: rng() * Math.PI });
      }
      for (const [cx2, cz2] of [[-8, -36], [8, -36], [-8, -24], [8, -24]]) addBox(p.x + cx2, heightAt0(p.x + cx2, p.z + cz2) + 2.4, p.z + cz2, 0.3, 4.8, 0.3, "#6a6258");
      addBox(p.x, heightAt0(p.x, p.z - 30) + 5.0, p.z - 30, 18, 0.35, 13, "#8a8378");        // canopy
      chest(p.x, heightAt0(p.x, p.z - 30) + 0.6, p.z - 30, p.id);
    }
    // Sample the CHEST's own ground, not the POI centre's. loot.js clamps anything
    // that would sink but nothing pulls a chest DOWN, so an offset chest on a slope
    // hovered: measured over 300 seeds, 10% of Palm Bay's, 20% of Coco Village's and
    // 25% of Logging Camp's chests floated more than 1 m, worst case 5.3 m.
    for (let i = 0; i < 2; i++) {
      const cx = p.x + (rng() - 0.5) * R * 0.6, cz = p.z + (rng() - 0.5) * R * 0.6;
      chest(cx, heightAt0(cx, cz) + 0.6, cz, p.id);
    }
  }
  // ═══════════════════════════════════════════════════════════════════════════
  // WAVE 7 (lane 7A): THE SAVANNA CITY
  // ═══════════════════════════════════════════════════════════════════════════
  // Savanna (map id "ashgrid") used to be nine hand-placed POIs: a ring of six lone towers, a four-house town, a few huts. Now towngen.js lays out real towns
  // (a 3 x 3 block core on Downtown Core, 2 x 2 / 3 x 2 towns on the other POIs, two industrial yards, ~30 compounds between them) as DATA, and this section
  // builds them: the streets register their corridors in the ground field before anything stands on them, every building is the existing enterable
  // house() / tower() generator on its parcel (turned a quarter turn to face its street, so its collider stays an exact box), the closed skyline shells and
  // the street furniture are citykit instances with exact colliders, sidewalks / lane lines / crosswalks are conforming decals, and the wilderness (trees,
  // rocks, scattered cars, wild loot, minor landmarks) keeps out of the city's footprints. isla_viva and deepwood never enter any of this: `city` stays null
  // there and every guard below is a no-op, so their shared-rng stream and their world are exactly the Wave-6 build's.
  // DETERMINISM: towngen draws only from its own sub-RNGs (mulberry32(seed ^ hash(id))); the only shared-`rng` draws are house() / tower() loot rolls, made in a
  // fixed building order, so every squad client rebuilds the same city from W.seed (genVersion 3).
  // Loot keeps out of everything solid. openSpot(x, y, z): is a point (a loot item at that height) clear of every collider box built so far and of the kit's boxes
  // (a linear scan: called for a few dozen points a match)? onProp(x, z): a wild loot spot never lands under a placed car / barrel / rock / container / tree
  // (their colliders are built later, from these anchors). Both only matter on Savanna (the callers test `city` first), so the other maps' streams are untouched.
  const PROP_CLEAR = { car: 3.2, barrel: 1.4, rocks: 3.6, container: 4.2, tree: 1.0, palm: 1.0, pine: 1.0, birch: 1.0 };
  const onProp = (x, z) => { for (const kind in PROP_CLEAR) for (const l of [props[kind], coverProps[kind]]) { const r = PROP_CLEAR[kind]; if (l) for (let i = 0; i < l.length; i++) { const dx = l[i].x - x, dz = l[i].z - z; if (dx * dx + dz * dz < r * r) return true; } } return false; };   // (the rotation cover too)
  const overlayKit = new Set();    // r6 ground: the kit entries that stand on a town-ground / road overlay (the street dressing, the yard containers): re-seated on drawnGroundAt after the bake
  const cityKitBoxes = [];          // the colliders citykit WILL add (a pure function of the kit list, computed when the buildings are done): loot keeps clear of them too
  const openSpot = (x, y, z) => {
    for (let i = 0; i < colliders.length; i++) { const c = colliders[i]; if (c.kind !== "ramp" && x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05 && y > c.minY - 0.05 && y < c.maxY + 0.05) return false; }
    for (let i = 0; i < cityKitBoxes.length; i++) { const c = cityKitBoxes[i]; if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05 && y > c.minY - 0.05 && y < c.maxY + 0.05) return false; }
    for (let i = 0; i < fenceProv.length; i++) { const c = fenceProv[i]; if (x > c.minX - 0.05 && x < c.maxX + 0.05 && z > c.minZ - 0.05 && z < c.maxZ + 0.05 && y > c.minY - 0.05 && y < c.maxY + 0.05) return false; }   // (r5/walls: a solid fence not cut yet, see buildFences)
    return true;
  };
  const cityFoot = [];              // [x0, z0, x1, z1]: where the wilderness must not put anything (a town's blocks + roads, a compound's fence)
  const cityDecks = [];             // [x0, z0, x1, z1]: the docks village's deck slabs (a floor item beside one would sit half under its edge): wild loot keeps out like it does of a building
  const cityBld = [];               // [x0, z0, x1, z1]: every town / compound building footprint (and kit shells): wild loot and portals keep out
  const cityRoadLog = [];           // [x0, z0, x1, z1, width]: every street and link, for the grass mask and the minimap
  const cityKeepClear = [];         // (stage B) [x0, z0, x1, z1]: where no launch ring may stand (the mill bridge's deck and 14 m approaches); empty on Savanna
  let city = null;                  // { TG, CK, lay, kit: [citykit list], stats } - set in the ashgrid branch
  const inRects = (list, x, z, pad) => { for (let i = 0; i < list.length; i++) { const r = list[i]; if (x > r[0] - pad && x < r[2] + pad && z > r[1] - pad && z < r[3] + pad) return true; } return false; };
  const inCity = (x, z, pad) => cityFoot.length > 0 && inRects(cityFoot, x, z, pad || 0);
  const cityReserveExtra = [];      // [x0, z0, x1, z1] rectangles a map keeps clear of the layout for its own landmarks (Isla Viva's Cliff Temples keep); filled before prepareCity()
  /** Wave 7b: is this spot (grown by pad) in a block, yard or village footprint of the layout, or on a building? The draw-then-reject test of a map's own landmarks. */
  const cityBlocks = (x, z, pad) => inCity(x, z, pad) || (cityBld.length > 0 && inRects(cityBld, x, z, pad)) || (cityDecks.length > 0 && inRects(cityDecks, x, z, pad));
  /** Wave 7b: the first shoreline spot (ground within [lo, hi] of the sea level, water within 22 m on one side and dry land on another, nothing of the layout within `clear`) on rings round (cx, cz); null when there is none. Pure function of the ground. */
  function shoreSpot(cx, cz, maxR, lo, hi, clear, avoid) {
    lo = lo == null ? waterY + 0.6 : lo; hi = hi == null ? waterY + 2.2 : hi; clear = clear || 12;
    for (let ring = 0; ring <= maxR; ring += 10) for (let i = 0; i < (ring ? 16 : 1); i++) {
      const a = i / 16 * Math.PI * 2 + ring * 0.13, x = cx + Math.cos(a) * ring, z = cz + Math.sin(a) * ring, h = baseH(x, z);
      if (!(h >= lo && h <= hi) || cityBlocks(x, z, clear)) continue;
      if (avoid && Math.hypot(x - avoid[0], z - avoid[1]) < avoid[2]) continue;
      let wet = 0, dry = 0;
      for (let k = 0; k < 8; k++) { const q = baseH(x + Math.cos(k * Math.PI / 4) * 22, z + Math.sin(k * Math.PI / 4) * 22); if (q < waterY - 0.1) wet++; else if (q > waterY + 0.8) dry++; }
      if (wet > 0 && dry > 0) return [x, z];
    }
    return null;
  }
  const SAV = CITY_THEME_TABLES[mapId] || CITY_THEME_TABLES.ashgrid;   // the active theme's tables (Savanna / resort / lodge): see CITY_THEME_TABLES above buildMap
  const SHELL_CENTRE = { "suburban/building-type-q": [0, 0.15] };   // the only kit building whose visual box is not centred on its origin (manifest bbox_min_m / bbox_max_m)
  // (r6 ground: the town ground and the ribbons are drawn at the ground + OVERLAY_BIAS, see above the road ribbons; a piece that stands on them reads overlayTopAt / drawnGroundAt)

  // WAVE 7 (7A2): the import is tried twice. A browser remembers a FAILED module fetch under its URL, so the retry asks for the same two files under another URL
  // (`&retry=1`: neither file imports anything, so it is the same code; it still carries the boot module's ?v=). If both tries fail the match is still played on
  // the Wave-6 Savanna layout - but then THIS client builds a different world from a squad host that loaded the towns, and the squad guard (which compares the
  // exported MAP_GEN_VERSION in the lobby, before any map exists) cannot see it. So the fallback is loud: console.error, `map.genVersion` = MAP_GEN_VERSION - 1,
  // `map.fallback` = { reason, genVersion, wanted }, and a "mapFallback" event on W.events (see the end of buildMap).
  let cityFallback = null;
  async function prepareCity() {
    let TG, CK, HG, err = null;
    for (let attempt = 0; attempt < 2 && !TG; attempt++) {
      try {
        if (attempt) await new Promise((res) => setTimeout(res, 400));
        const q = attempt ? _V + (_V ? "&" : "?") + "retry=1" : _V;
        // (WAVE 8: housegen.js - the furnished houses - is one of the city modules: a page without it builds the pre-city layout, like a page without towngen.js)
        [TG, CK, HG] = await Promise.all([import("./towngen.js" + q), import("./citykit.js" + q), import("./housegen.js" + q)]);
      } catch (e) { err = e; TG = CK = HG = undefined; console.warn("[maps] the town generator did not load (try " + (attempt + 1) + " of 2):", e && e.message || e); }
    }
    if (!TG) {
      cityFallback = { reason: String(err && err.message || err || "import failed").slice(0, 200), genVersion: FALLBACK_GEN_VERSION[mapId] || 2, wanted: MAP_GEN_VERSION };
      console.error("[maps] towngen.js / citykit.js / housegen.js failed to load twice: " + K.name + " is built on its pre-city layout (genVersion " + cityFallback.genVersion + ", not " + MAP_GEN_VERSION + "); a squad host with the towns builds a different map.");
      return null;
    }
    // landmarks that stay: Savanna's overpass (pillars, decks, the access ramp, the station) and the crane with its jib ramp. The other maps keep their landmarks by drawing
    // them first and dropping what overlaps the city (the draw-then-reject rule), or by placing them after the layout on a free spot.
    let reserve = cityReserveExtra.slice();
    if (mapId === "ashgrid") {
      const op = pois.find((q) => q.id === "overpass"), cr = pois.find((q) => q.id === "crane");
      reserve = [[op.x - 106, op.z - 8, op.x + 108, op.z + 8], [cr.x - 6, cr.z - 20, cr.x + 10, cr.z + 24]];
    }
    const layPois = pois.map((q) => ({ id: q.id, x: q.x, z: q.z, r: q.r }));
    const lay = TG.layoutMap(seed, mapId, layPois, baseH, waterY, { reserve });
    // (R1 / colliders: the shared stream) a town with a POI identity (P23 / LC-29: towngen applyIdentity - container lots, the Old Mall, woodyards) has FEWER or other
    // buildings than the layout the live build drew for, and legacyRolls (below) re-made the live generators' loot rolls per building: every draw after the towns -
    // the wild scatter, landmarks, portals, wild loot - moved (worldcheck rng-stream vs 9115494d: ashgrid s7 trees / bushes / rocks / cars / barrels). The rolls of such a
    // town are made for the buildings of ITS layout WITHOUT the identity (the same towngen call layoutMap made, identity off, the same avoid list): the shared stream
    // leaves the towns exactly where the live build left it. The identity buildings themselves draw nothing from the shared `rng` (housegen + towngen sub-streams).
    const legacyParcels = new Map();
    {
      const avoid = (reserve || []).map((r) => r.slice()), HPq = TG.PITCH / 2;
      lay.towns.forEach((T, i) => {
        const plan = TG.planFor(mapId, layPois[i]);
        if (plan.identity && T.blocks.length) {
          const L0 = TG.layout(seed, layPois[i], baseH, waterY, plan.theme, Object.assign({}, plan, { avoid: avoid.slice(), identity: null }));
          legacyParcels.set(T.id, L0);
        }
        for (const b of T.blocks) avoid.push([b.cx - HPq, b.cz - HPq, b.cx + HPq, b.cz + HPq]);
        if (T.compound && T.parcels.length) avoid.push(T.compound.bounds);
      });
      // the compounds' farthest-point fill keeps away from every town's ENTERABLE buildings (towngen enterableBoxes): an identity that removes buildings moved every
      // compound of the map (ashgrid s7: 25 of 30 sites) and with them the wilderness rejects (inCity) that decide how many draws the car / barrel scatter makes.
      // The compounds are placed against the towns as the live build laid them out (identity off); the towns themselves keep their identity.
      if (legacyParcels.size) {
        const comp = TG.placeCompounds(seed, mapId, lay.towns.map((T) => legacyParcels.get(T.id) || T), baseH, waterY, { reserve: reserve || [] });
        lay.compounds = comp.sites;
        const all = lay.towns.concat(comp.sites);
        Object.assign(lay.stats, { compounds: comp.sites.length, enterable: all.reduce((n, T) => n + T.stats.enterable, 0), buildings: all.reduce((n, T) => n + T.stats.buildings, 0), compoundFill: comp.stats });
      }
      for (const [k, L0] of legacyParcels) legacyParcels.set(k, L0.parcels);
    }
    // Isla Viva and Deepwood (Wave 7b): a town the generator had to move (a coastal POI on open water, a river bank, a steep slope) takes its POI with it, so the named place,
    // the drop-screen label, the bots' targets and the citycheck attribution all sit where the buildings are. Savanna's POIs never move.
    if (mapId !== "ashgrid") for (const T of lay.towns) {
      const p = pois.find((q) => q.id === T.id), c = T.centre;
      if (p && c && (T.blocks.length || T.parcels.length) && Math.hypot(c[0] - p.x, c[1] - p.z) > 8) { p.x = Math.round(c[0] * 10) / 10; p.z = Math.round(c[1] * 10) / 10; }
    }
    const HP = TG.PITCH / 2;
    for (const T of lay.towns) for (const b of T.blocks) cityFoot.push([b.cx - HP - 5, b.cz - HP - 5, b.cx + HP + 5, b.cz + HP + 5]);
    for (const T of lay.compounds.concat(lay.towns.filter((q) => !q.blocks.length && q.compound && q.parcels.length && q.kind !== "crater"))) { const q = T.compound.bounds; cityFoot.push([q[0] - 6, q[1] - 6, q[2] + 6, q[3] + 6]); }   // (a POI whose grid did not fit falls back to a lane cluster)
    for (const T of lay.towns.concat(lay.compounds)) for (const p of T.parcels) if (p.building) { const a = p.building.aabb; cityBld.push([a[0], a[1], a[2], a[3]]); }
    for (const T of lay.towns) if (T.kind === "docks" && T.docks) for (const dk of T.docks.decks) cityDecks.push([dk.rect[0], dk.rect[1], dk.rect[2], dk.rect[3]]);
    for (const T of lay.compounds) for (const q of T.compound.props) cityBld.push(q.kind === "container" ? [q.x - 3.4, q.z - 3.4, q.x + 3.4, q.z + 3.4] : [q.x - 5, q.z - 5, q.x + 5, q.z + 5]);   // (silo / water tower / containers: wild loot keeps out)
    return { TG, CK, HG, lay, legacyParcels, kit: [], stats: lay.stats, lights: 0, kitStats: null, skyline: [], landmarks: [] };
  }
  // the streets and the links between towns go into the ground field NOW (before any pad), as ROAD_W-wide corridors
  function registerCityRoads() {
    const { TG, lay } = city;
    for (const T of lay.towns) for (const s of T.roads.streets) { road(s.x0, s.z0, s.x1, s.z1, TG.ROAD_W); cityRoadLog.push([s.x0, s.z0, s.x1, s.z1, TG.ROAD_W]); }
    for (const l of lay.links) {
      // Wave 7b: a link on a map with water carries `path`, a polyline round the water (towngen routeLink); Savanna's links are the straight segments they were
      const pts = l.path && l.path.length > 1 ? l.path : [[l.ax, l.az], [l.bx, l.bz]];
      for (let k = 0; k + 1 < pts.length; k++) { road(pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], TG.ROAD_W); cityRoadLog.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], TG.ROAD_W]); }
    }
  }
  // Wave 7b: the special layouts - the docks village (a boardwalk on stilts), the crater-rim village and the mill-and-bridge compound - register their pads and footprints here, right
  // after the plateaus and before any building, like everything that shapes the ground (the C-PAD order rule)

  // every town is ONE plateau: each block's square (grown to the road's outer edge) is a pad at the town's level - the median of the live ground under all its blocks
  // - so streets, sidewalks and every building are exactly level and the town's whole edge is one falloff; a compound's yard (its fence rectangle) is one pad too.
  // Registered right after the roads and BEFORE any landmark, so everything built later reads the shaped ground (the C-PAD order rule).
  function registerCityPlateaus() {
    const { TG, lay } = city, HPm = TG.PITCH / 2 + TG.ROAD_W / 2;
    const medianOf = (rects) => {
      const hs = [];
      for (const r of rects) for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) hs.push(heightAt0(r[0] + (r[2] - r[0]) * i / 6, r[1] + (r[3] - r[1]) * j / 6));
      hs.sort((a, b) => a - b);
      return hs[hs.length >> 1];
    };
    for (const T of lay.towns) {
      if (!T.blocks.length) {                       // (a POI with no grid fits falls back to a lane / yard cluster: its bounds are one plateau too)
        if (T.compound && T.parcels.length && !SPECIAL_KINDS[T.kind]) { const q = T.compound.bounds, r = [q[0], q[1], q[2], q[3]]; groundPad((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, { gen: "yard", level: medianOf([r]) }); }
        continue;
      }
      const rects = T.blocks.map((b) => [b.cx - HPm, b.cz - HPm, b.cx + HPm, b.cz + HPm]), H = medianOf(rects);
      for (const r of rects) groundPad((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, { gen: "plateau", level: H });
    }
    for (const T of lay.compounds) {
      const q = T.compound.bounds, r = [q[0], q[1], q[2], q[3]];
      groundPad((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, { gen: "yard", level: medianOf([r]) });
    }
  }
  /** a kit instance standing on the ground under its footprint: y = the lowest ground under the type's footprint + `lift` */
  function cityKitY(type, x, z, rot, lift) {
    const fp = city.CK.footprintFor(type, x, z, rot);
    const x0 = fp.minX, x1 = fp.maxX, z0 = fp.minZ, z1 = fp.maxZ;
    const gy = Math.min(heightAt0(x0, z0), heightAt0(x1, z0), heightAt0(x0, z1), heightAt0(x1, z1), heightAt0((x0 + x1) / 2, (z0 + z1) / 2));
    return (gy - gy === 0 ? gy : waterY) + lift;                         // (7A2: a non-finite ground sample never reaches a kit instance)
  }
  // Per-block / per-compound palette: two wall colours per building class and two roof colours, drawn from the block's own stream (TG.subRng(seed, town, "pal<block>")),
  // so a block reads as one street of related colours while the next block differs; each parcel then takes one of the two (or, one time in six, any colour of the class)
  // from ITS OWN stream ("col<parcel>"): no draw order couples one building's colour to another's.
  const cityPalCache = new Map();
  function cityPalette(T, blockId, core) {
    const key = T.id + ":" + blockId;
    let P = cityPalCache.get(key);
    if (P) return P;
    const r = city.TG.subRng(seed, T.id, "pal" + blockId);
    const two = (a) => { const i = Math.floor(r() * a.length); let j = Math.floor(r() * (a.length - 1)); if (j >= i) j++; return [a[i], a[j]]; };
    P = { house: two(SAV.walls.house), shop: two(SAV.walls.shop), big: two(core ? SAV.walls.core : SAV.walls.big), hall: two(SAV.walls.hall), shed: two(SAV.walls.shed), barn: two(SAV.walls.barn), roof: two(SAV.roofs), awning: two(SAV.awnings) };
    cityPalCache.set(key, P);
    return P;
  }
  // â”€â”€ D2 (Wave 7 completion): landmark lots and compound dressing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // Everything here is addBox into the town's (or compound cell's) own structure sink: the same mesh, the same texture, ZERO extra draw calls; only what a player can walk into
  // or shelter behind collides (pillars, pumps, a kiosk, a clock tower's shaft, the court's stands). towngen decides WHICH lot is a gas station / market / plaza / court (a
  // pure function of the seed); the shapes are drawn from the lot's own sub-stream ("lm<parcel>"). A lot too small for its landmark stays an (empty) yard.
  const LM_MIN = { gas: [18, 14], market: [17, 13], plaza: [14, 14], court: [24, 15] };
  // r5/walls (lead ruling 3, 2026-12-08): every landmark / yard piece that STANDS and reaches >= 0.8 m collides (the gas sign pole, the market's stall posts,
  // counters and the goods on them, the clock tower's 2 m base, the court's hoop and light poles; was NC: walk-through and shoot-through). Canopies, awnings,
  // clock faces, caps and lamp heads (overhead, out of reach) and the low pieces (crates, benches, the 0.6 m plaza step) stay walk-through.
  const DECOR_SOLID_H = 0.8;
  // (r5/walls round 2, reviewer) a yard / landmark piece made SOLID keeps DOOR_KEEP_M clear in front of every outside door built so far (map.doors: its width +
  // a capsule each side, DOOR_KEEP_M out along its outward normal): a solid piece there turns a doorway into a dead end. doorZoneHit: does the rect meet a zone?
  const DOOR_KEEP_M = 2.0;
  function doorZoneHit(x0, z0, x1, z1) {
    for (let i = 0; i < mapDoors.length; i++) {
      const D = mapDoors[i];
      if (D.kind === "interior" || D.x == null || D.nx == null) continue;
      if (D.x < x0 - 4 || D.x > x1 + 4 || D.z < z0 - 4 || D.z > z1 + 4) continue;
      const hw = 0.6 + 0.45, ex = D.x + D.nx * DOOR_KEEP_M, ez = D.z + D.nz * DOOR_KEEP_M, lx = Math.abs(D.nz) * hw, lz = Math.abs(D.nx) * hw;
      const zx0 = Math.min(D.x, ex) - lx, zx1 = Math.max(D.x, ex) + lx, zz0 = Math.min(D.z, ez) - lz, zz1 = Math.max(D.z, ez) + lz;   // (the zone's AABB: exact for the axis-aligned doors, larger for any other)
      if (x0 < zx1 && x1 > zx0 && z0 < zz1 && z1 > zz0) return true;
    }
    return false;
  }
  function buildLandmark(T, p) {
    const m = LM_MIN[p.lot], r = p.rect, w = r[2] - r[0], d = r[3] - r[1], cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2;
    const alongX = w >= d, L = alongX ? w : d, Wd = alongX ? d : w;
    if (!m || L < m[0] || Wd < m[1]) return false;
    const rr = city.TG.subRng(seed, T.id, "lm" + p.id), NC = { collide: false }, S5 = { r5: true };      // (S5: a piece r5/walls made solid - listed on r5Solid)
    const fv = alongX ? p.facing[1] : p.facing[0], sv = fv < 0 ? -1 : 1;                   // which way (along the lot's short axis) the street is
    const y0 = overlayTopAt(cx, cz);
    // u runs along the lot's long side, v across it toward the street (sv); B places a box by (u, v, height of its centre, size u, size y, size v)
    // (a box that stands on the paving reaches down through the 10 cm slab to the ground: a piece hovering 10 cm over the terrain is a floating piece to the placement gates)
    const B = (u, v, yc, bu, bh, bv, col, o) => { let c = yc, h = bh; if (yc - bh / 2 < 0.06) { const top = yc + bh / 2; c = (top - OVERLAY_BIAS) / 2; h = top + OVERLAY_BIAS; } return addBox(alongX ? cx + u : cx + v, y0 + c, alongX ? cz + v : cz + u, alongX ? bu : bv, h, alongX ? bv : bu, col, o); };
    if (p.lot === "gas") {
      const cv = sv * (Wd / 2 - 4.9), kv = -sv * (Wd / 2 - 3.6), uu = Math.min(L / 2 - 1.5, 5.4), accent = rr() < 0.5 ? "#c8382e" : "#2f6fb0", cw = Math.min(11, 2 * uu);
      B(0, cv, 4.85, cw, 0.5, 6.4, "#dcdad0", NC); B(0, cv, 4.5, cw + 0.1, 0.34, 6.5, accent, NC);
      for (const su of [-1, 1]) for (const sw of [-1, 1]) B(su * (cw / 2 - 0.8), cv + sw * 2.3, 2.3, 0.5, 4.6, 0.5, "#b9b9b4");
      for (const su of [-1, 1]) { B(su * 1.9, cv, 0.8, 0.8, 1.6, 0.55, "#e3e0d6"); B(su * 1.9, cv, 1.68, 0.84, 0.16, 0.59, accent, NC); }
      B(0, kv, 1.6, 5.6, 3.2, 3.6, "#e8e2cf"); B(0, kv, 3.35, 6.0, 0.4, 4.0, "#3e4a58", NC); B(0, kv + sv * 1.84, 1.7, 4.4, 1.5, 0.06, "#27384a", NC);
      const su = (rr() < 0.5 ? -1 : 1) * (L / 2 - 1.6);
      B(su, sv * (Wd / 2 - 1.1), 3.5, 0.3, 7, 0.3, "#4a4d52", S5); B(su, sv * (Wd / 2 - 1.1), 7.5, 2.2, 1.7, 0.3, "#f1c232", NC); B(su, sv * (Wd / 2 - 1.1), 8.2, 2.3, 0.4, 0.34, accent, NC);
    } else if (p.lot === "market") {
      const n = Math.max(2, Math.min(4, Math.floor((L - 3) / 5.4))), pitch = 5.4, v0 = -sv * Math.min(2.2, Wd / 2 - 4.5), AW = SAV.awnings, off = Math.floor(rr() * AW.length);
      for (let k = 0; k < n; k++) {
        const u = (k - (n - 1) / 2) * pitch, col = AW[(k + off) % AW.length];
        for (const su of [-1, 1]) for (const sw of [-1, 1]) B(u + su * 1.7, v0 + sw * 1.15, 1.2, 0.14, 2.4, 0.14, "#8a6a3a", S5);
        B(u, v0, 2.45, 3.9, 0.18, 2.8, col, NC); B(u, v0 + sv * 1.4, 2.3, 3.9, 0.34, 0.08, shade(col, 0.8), NC);
        B(u, v0 - sv * 0.5, 0.55, 3.3, 1.1, 0.7, "#a8794f", S5); B(u - 1.0, v0 - sv * 0.5, 1.3, 0.8, 0.5, 0.6, "#c8a45a", S5); B(u + 0.9, v0 - sv * 0.5, 1.25, 0.9, 0.4, 0.6, "#b4553c", S5);
      }
      for (let k = 0; k < 3; k++) B((rr() - 0.5) * (L - 6), sv * (Wd / 2 - 2.2), 0.3, 0.8, 0.6, 0.8, "#b58a4a", NC);
    } else if (p.lot === "plaza") {
      const h = 15 + rr() * 5, cap = rr() < 0.5 ? "#6a3b30" : "#3e5a52";
      B(0, 0, 0.3, 6.4, 0.6, 6.4, "#b7b3a4", NC);
      B(0, 0, h / 2, 3.4, h, 3.4, "#cdbb9c"); B(0, 0, 1.0, 4.0, 2.0, 4.0, "#a99e85", S5);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const fy = y0 + h - 3.4;
        addBox(cx + dx * 1.78, fy, cz + dz * 1.78, dx ? 0.22 : 2.7, 2.7, dz ? 0.22 : 2.7, "#efe6cf", NC);                                   // the clock plate
        addBox(cx + dx * 1.92, fy + 0.4, cz + dz * 1.92, dx ? 0.1 : 0.14, 1.05, dz ? 0.1 : 0.14, "#2a2a2a", NC);                         // minute hand
        addBox(cx + dx * 1.92 + (dz ? 0.35 : 0), fy, cz + dz * 1.92 + (dx ? 0.35 : 0), dx ? 0.1 : 0.8, 0.14, dz ? 0.1 : 0.8, "#2a2a2a", NC); // hour hand
      }
      B(0, 0, h + 0.4, 4.4, 0.8, 4.4, cap, NC); B(0, 0, h + 1.3, 3.0, 1.0, 3.0, shade(cap, 1.1), NC); B(0, 0, h + 2.3, 1.7, 1.0, 1.7, cap, NC); B(0, 0, h + 4.0, 0.22, 2.4, 0.22, "#3a3a3a", NC);
      for (const [bu, bv, ro] of [[-4.6, 0, 1], [4.6, 0, 1], [0, -4.6, 0], [0, 4.6, 0]]) B(bu, bv, 0.25, ro ? 0.6 : 2.0, 0.5, ro ? 2.0 : 0.6, "#8a6a3a", NC);
    } else if (p.lot === "court") {
      const bl = Math.min(L - 8, 20);
      for (const sd of [-1, 1]) for (let k = 0; k < 3; k++) B(0, sd * (Wd / 2 - 1.0 - k * 0.8), 0.28 * (3 - k), bl, 0.56 * (3 - k), 0.8, "#aeb0b4");       // (three steps, the highest on the outside)
      for (const su of [-1, 1]) {
        const u = su * (Math.min(L - 8, 28) / 2 - 0.6);
        B(u, 0, 2.1, 0.2, 4.2, 0.2, "#55585d", S5); B(u - su * 0.15, 0, 3.7, 0.1, 1.0, 1.7, "#ececec", NC);
        for (const sd of [-1, 1]) { B(su * (L / 2 - 1.2), sd * (Wd / 2 - 1.2), 4.5, 0.25, 9, 0.25, "#4a4d52", S5); B(su * (L / 2 - 1.2), sd * (Wd / 2 - 1.2), 9.2, 1.4, 0.5, 0.9, "#f3efd0", NC); }
      }
    }
    city.landmarks.push({ kind: p.lot, town: T.id, x: cx, z: cz });
    return true;
  }
  // a compound's loose dressing (hay, a wood pile, a trough, rubble, crates) in its yard, and a windbreak of acacias round it: collide:false boxes on free spots (clear of cars, props
  // and buildings), so it never snags a player and never hides behind a wall. The dice are the compound's own sub-stream ("dec").
  function buildCompoundDecor(T) {
    const C = T.compound, y = C.yard, rr = city.TG.subRng(seed, T.id, "dec"), NC = { collide: false }, S5 = { r5: true }, ruin = T.theme === "ruin", V = C.variant || "homestead";
    // (r5/walls round 2) every building of the layout near this yard - its own AND a neighbour's (reviewer, deepwood s4242: a ruin stub 0.5 m into the house of
    // the compound next door; the yard knew only its own parcels)
    const bldNear = [];
    // the shape built (housegen's box: a porch / eaves reach ~0.9 m past the parcel's footprint) where the house exists, else the parcel's footprint + 1 m
    const near12 = (a) => a[2] > y[0] - 12 && a[0] < y[2] + 12 && a[3] > y[1] - 12 && a[1] < y[3] + 12, built = new Set();
    for (const H of houses) { const a = [H.aabb.min[0], H.aabb.min[2], H.aabb.max[0], H.aabb.max[2]]; built.add(H.id); if (near12(a)) bldNear.push(a); }
    for (const T2 of city.lay.towns.concat(city.lay.compounds)) for (const p of T2.parcels) if (p.building && !built.has(T2.id + "@" + p.id)) { const a = p.building.aabb; if (near12(a)) bldNear.push([a[0] - 1, a[1] - 1, a[2] + 1, a[3] + 1]); }
    const free = (x, z, rad) => {
      for (const c of C.cars) if ((c.x - x) * (c.x - x) + (c.z - z) * (c.z - z) < (rad + 2.8) * (rad + 2.8)) return false;
      for (const q of C.props) { const pr = q.kind === "container" ? 4.4 : q.kind === "watertower" ? 5.2 : 3.6; if ((q.x - x) * (q.x - x) + (q.z - z) * (q.z - z) < (rad + pr) * (rad + pr)) return false; }
      for (const a of bldNear) if (x > a[0] - rad && x < a[2] + rad && z > a[1] - rad && z < a[3] + rad) return false;
      if (doorZoneHit(x - rad, z - rad, x + rad, z + rad)) return false;      // (r5/walls round 2: a solid yard piece keeps DOOR_KEEP_M clear in front of every door)
      return x > y[0] + rad && x < y[2] - rad && z > y[1] + rad && z < y[3] - rad;
    };
    // (r5/walls round 2, reviewer: a ruin's wall stub stood 1.7 m in front of a front door / 0.5 m into a house) the stub's OWN footprint (3.2 m, offset 1.6 m
    // from its spot, outside the spot's radius) must miss every building of the compound (+0.3 m) and every door's keep-clear zone: it stands east of its rubble,
    // else west, else it is not built (no draw from the stream either way)
    const stubOK = (sx, sz, w, d) => {
      const x0 = sx - w / 2, x1 = sx + w / 2, z0 = sz - d / 2, z1 = sz + d / 2;
      for (const a of bldNear) if (x0 < a[2] + 0.3 && x1 > a[0] - 0.3 && z0 < a[3] + 0.3 && z1 > a[1] - 0.3) return false;
      return !doorZoneHit(x0, z0, x1, z1);
    };
    const spot = (rad) => { for (let k = 0; k < 12; k++) { const x = y[0] + rad + rr() * (y[2] - y[0] - 2 * rad), z = y[1] + rad + rr() * (y[3] - y[1] - 2 * rad); if (free(x, z, rad)) return [x, z]; } return null; };
    // r5/walls (lead ruling 3): a piece that STANDS on the ground and whose top is >= DECOR_SOLID_H (0.8 m) over the paving collides (hay bales, a ruin's
    // rubble and wall stub, crate stacks); `solid` true = a piece stacked on a solid one (the top bale, the top crate) or one of a pile that is solid as a
    // whole (the wood pile, 1.3 m); lower clutter (a trough, loungers, a fire ring) and overhead pieces (a parasol's canopy) stay walk-through.
    const at = (x, z, dy, w, h, d, col, solid) => {
      let c = dy, hh = h; const stands = dy - h / 2 < 0.06;
      if (stands) { const top = dy + h / 2; c = (top - OVERLAY_BIAS) / 2; hh = top + OVERLAY_BIAS; }
      // (r5/walls) solid when its top stands >= DECOR_SOLID_H over the LOWEST ground under its footprint (a 0.7 m piece on a slope shows 0.8 m on its low side)
      const sol = solid != null ? solid : stands && dy + h / 2 + heightAt0(x, z) - Math.min(heightAt0(x - w / 2, z - d / 2), heightAt0(x + w / 2, z - d / 2), heightAt0(x - w / 2, z + d / 2), heightAt0(x + w / 2, z + d / 2), heightAt0(x, z)) >= DECOR_SOLID_H - 0.05;
      return addBox(x, overlayTopAt(x, z) + c, z, w, hh, d, col, sol ? S5 : NC);
    };
    const hay = ["#d6b052", "#c9a24a", "#dcbb62"];
    const themedYard = mapId !== "ashgrid" && (T.theme === "resort" || T.theme === "lodge");
    if (themedYard && !ruin) {
      const s = spot(2.6);
      if (s && T.theme === "resort") {
        const cc = ["#e8705a", "#2aa6a8", "#f3c34a", "#e892a6"][Math.floor(rr() * 4)];
        at(s[0], s[1], 1.1, 0.1, 2.2, 0.1, "#d9d4c8"); at(s[0], s[1], 2.25, 2.6, 0.12, 2.6, cc);
        at(s[0] - 1.4, s[1] + 1.5, 0.2, 0.7, 0.3, 1.9, "#f2f0ea"); at(s[0] + 1.4, s[1] + 1.5, 0.2, 0.7, 0.3, 1.9, "#8fd0d8");
      } else if (s) {
        at(s[0], s[1], 0.1, 1.1, 0.2, 1.1, "#3d3a34");
        for (const [ox, oz, ww, dd] of [[-1.5, 0, 0.45, 1.5], [1.5, 0, 0.45, 1.5], [0, -1.5, 1.5, 0.45], [0, 1.5, 1.5, 0.45]]) at(s[0] + ox, s[1] + oz, 0.22, ww, 0.44, dd, "#6b4a2e");
      }
    }
    if (!ruin && V !== "depot" && !themedYard) for (let k = 0, n = V === "farmstead" ? 2 : 1; k < n; k++) {
      const s = spot(2.4); if (!s) continue;
      at(s[0] - 0.9, s[1], 0.6, 1.6, 1.2, 1.2, hay[k % 3]); at(s[0] + 0.9, s[1], 0.6, 1.6, 1.2, 1.2, hay[(k + 1) % 3]); at(s[0], s[1] + 0.1, 1.8, 1.6, 1.2, 1.2, hay[(k + 2) % 3], true);
    }
    const wp = spot(1.6);
    if (wp) { at(wp[0], wp[1], 0.35, 2.2, 0.7, 0.9, "#7a5a3a", true); at(wp[0], wp[1] + 0.95, 0.35, 2.2, 0.7, 0.9, "#6c4f33", true); at(wp[0] + 0.1, wp[1] + 0.45, 1.0, 2.0, 0.6, 0.9, "#84633f", true); }
    if (V === "farmstead") { const s = spot(1.6); if (s) { at(s[0], s[1], 0.35, 2.4, 0.7, 0.9, "#6b7f8c", true);     /* (r5/walls: solid - on a slope it stands >= 0.8 m on its low side) */ at(s[0], s[1], 0.68, 2.2, 0.08, 0.7, "#4f7da0"); } }
    if (ruin) for (let k = 0; k < 4; k++) { const s = spot(1.4); if (!s) continue; const q = 0.9 + rr() * 1.0; at(s[0], s[1], q / 2, q * 1.4, q, q * 1.1, k % 2 ? "#8d877a" : "#77726a"); if (k === 0) { const sx = stubOK(s[0] + 1.6, s[1], 3.2, 0.4) ? s[0] + 1.6 : stubOK(s[0] - 1.6, s[1], 3.2, 0.4) ? s[0] - 1.6 : null; if (sx != null) at(sx, s[1], 0.7, 3.2, 1.4, 0.4, "#9a9487"); } }
    if (V === "depot") for (let k = 0; k < 3; k++) { const s = spot(1.2); if (!s) continue; if (!stubOK(s[0] + 0.525, s[1], 2.05, 1.0)) continue; at(s[0], s[1], 0.5, 1.0, 1.0, 1.0, "#b58a4a"); at(s[0] + 1.05, s[1], 0.5, 1.0, 1.0, 1.0, "#a37a3f"); at(s[0] + 0.5, s[1], 1.5, 1.0, 1.0, 1.0, "#c29a56", true); }
    // a windbreak of three to five acacias round the fence (the map's own instanced tree, with its trunk collider): a green clump a pilot can see from the plane
    const b = C.bounds, nT = ruin ? 2 : mapId === "ashgrid" ? 3 + Math.floor(rr() * 3) : 2 + Math.floor(rr() * 2);
    for (let k = 0; k < nT; k++) {
      const side = Math.floor(rr() * 4), t = rr(), off = 4.5 + rr() * 3;
      const tx = side < 2 ? b[0] + (b[2] - b[0]) * t : (side === 2 ? b[0] - off : b[2] + off), tz = side < 2 ? (side === 0 ? b[1] - off : b[3] + off) : b[1] + (b[3] - b[1]) * t;
      if (C.gate && (tx - C.gate[0]) * (tx - C.gate[0]) + (tz - C.gate[1]) * (tz - C.gate[1]) < 100) continue;
      props[cityTree].push({ x: tx, y: heightAt0(tx, tz), z: tz, s: 0.8 + rr() * 0.45, ry: rr() * Math.PI * 2 });
    }
    city.landmarks.push({ kind: "compound:" + V, town: T.id, x: (y[0] + y[2]) / 2, z: (y[1] + y[3]) / 2 });
  }
  // ═══════════════════════════════════════════════════════════════════════════
  // WAVE 7b: THE THEMED CITIES - what Isla Viva (a resort) and Deepwood (a timber lodge) add to the Savanna section above
  // ═══════════════════════════════════════════════════════════════════════════
  // The same towngen layouts, the same pads, the same house() / tower() generators on parcels, the same kit and decals: only the tables (CITY_THEME_TABLES), the style dice
  // (themedStyle), the street dressing and the special layouts differ. Three layouts have shapes of their own and are built here from their data: the docks village (decks and
  // posts over the shallows, houses ON the decks), the crater-rim village (levelled terrace plots, ruined stone houses, retaining walls, a plaza, broken arches, columns and rubble)
  // and the mill-and-bridge compound. Savanna never enters any of this: every call is guarded by the layout's `kind` (core / town / village / yard / compound only exist there).
  const SPECIAL_KINDS = { docks: 1, crater: 1, mill: 1 };
  const RUIN_STONE = ["#8f8a80", "#9a9488", "#847e72", "#a49d8f", "#7d786d", "#968f82"];
  const TG_subRng = (id, salt) => city.TG.subRng(seed, id, salt);
  const cityTree = mapId === "isla_viva" ? "palm" : mapId === "deepwood" ? "pine" : "tree";    // the instanced tree of a windbreak, a pocket park, a back yard (Savanna: the acacia, as before)
  /** [lowest, highest] ground under a turned w x d box (5 x 3 samples over its outline) */
  function groundRange(cx, cz, w, d, rot) {
    const c = Math.cos(rot || 0), s = Math.sin(rot || 0);
    let lo = Infinity, hi = -Infinity;
    const ni = Math.min(41, Math.max(5, Math.ceil(w / 1.2) + 1)), nj = Math.min(11, Math.max(3, Math.ceil(d / 1.2) + 1));      // (a sample every ~1.2 m: a long wall on a 30 degree slope has no low corner between the old five)
    for (let i = 0; i < ni; i++) for (let j = 0; j < nj; j++) {
      const u = (i / (ni - 1) - 0.5) * w, v = (j / (nj - 1) - 0.5) * d, g = heightAt0(cx + u * c + v * s, cz - u * s + v * c);
      if (g < lo) lo = g; if (g > hi) hi = g;
    }
    return [lo, hi];
  }
  /** a stone box `h` tall over the HIGHEST ground under it, standing 0.35 m into the LOWEST: cover that is at least h tall wherever you meet it (a turned box is cut into <= 1 m colliders by addBox) */
  function stoneBox(cx, cz, w, d, rot, h, color, opts) {
    const [lo, hi] = groundRange(cx, cz, w, d, rot), y0 = lo - 0.35, y1 = hi + h;
    addBox(cx, (y0 + y1) / 2, cz, w, y1 - y0, d, color, Object.assign({ rotY: rot || 0, tex: "block" }, opts || {}));
    return y1;
  }
  // The cosmetic style of a resort / lodge house (see houseStyle for the shapes): roof, porch / awning, chimney, trim. `sr` = the parcel's own style stream.
  function themedStyle(b, sr, PAL, roofC, fh) {
    const lodge = mapId === "deepwood", st = { storeys: 1, floorH: fh, glass: SAV.glass[Math.floor(sr() * SAV.glass.length)] };
    const two = (b.use === "house" || b.use === "shop") && b.floors >= 2 && (sr() < (lodge ? 0.6 : 0.65) || b.arch === "villa" || b.arch === "lodge2");      // (Wave 7b stage B: 0.4 / 0.5 -> 0.6 / 0.65 - a real upper floor now, see house() o.upper; villas and lodges always)
    if (two) st.storeys = 2;
    const villa = b.arch === "villa" || b.arch === "lodge2";
    const r1 = sr(), r2 = sr(), r3 = sr();
    if (lodge) {
      st.roof = b.use === "hall" || b.use === "barn" ? 0 : r1 < 0.46 ? 0 : r1 < 0.88 ? 1 : 3;
      st.chimney = b.use === "shed" ? 0 : r2 < 0.78 ? (r3 < 0.5 ? -1 : 1) : 0;
      st.chimneyC = "#6f6a62";
      st.porch = b.use !== "shed" && r3 < 0.82;
      if (b.use === "shop") { st.porch = true; st.sign = "#c9a24a"; }
      if (b.use === "hall" || b.use === "barn") st.blindBack = true;
      st.trim = 0;
    } else {
      if (b.use === "shop") { st.shopfront = true; st.roof = 2; st.awning = r1 < 0.9 ? (r2 < 0.5 ? PAL.awning[0] : PAL.awning[1]) : null; st.sign = shade(roofC, 0.9); st.unit = 0; }
      else if (b.use === "hall") { st.roof = r1 < 0.6 ? 3 : 2; st.awning = r2 < 0.5 ? PAL.awning[0] : null; }
      else if (b.use === "shed") { st.roof = r1 < 0.5 ? 0 : 1; st.porch = true; st.blindBack = true; }
      else { st.roof = r1 < 0.34 ? 3 : r1 < 0.58 ? 2 : r1 < 0.8 ? 1 : 0; st.chimney = 0; st.porch = r2 < 0.65; st.awning = r3 < 0.28 ? PAL.awning[1] : null; st.unit = 0; }
      st.trim = (b.use === "house" || b.use === "shop") ? (r3 < 0.35 ? 1 : 0) : 0;
    }
    if (villa) {                                                                       // (stage B) the villa / the two-storey lodge: a balcony across the upper floor's front, no awning or porch roof under it
      st.balcony = true; st.awning = null; st.porch = false;
      if (!lodge) { st.roof = r1 < 0.55 ? 2 : 3; st.trim = 1; st.railC = "#f4f1e8"; }        // a flat roof with a parapet or a low hip roof, a cream cornice, a white rail
      else { st.roof = r1 < 0.6 ? 0 : 1; st.railC = "#5a4430"; st.chimney = st.chimney || 1; }
    }
    return st;
  }
  // wall texture of a resort / lodge building: a lodge is all timber (plank); a resort cottage / beach hut is clapboard half the time, the shops and halls plaster ("s" at the block's tile)
  const themedWallTex = (b, v) => (mapId === "deepwood" ? "plank" : b.arch === "villa" ? "stucco" : (b.use === "shed" || (b.use === "house" && v < 0.5)) ? "plank" : "stucco");     // (resort: clapboard or smooth stucco, never brick; a villa is whitewashed stucco)

  // ── the docks village: decks over the shallows, posts down to the seabed (cosmetic), houses ON the decks (house() takes y0) ────────────────────────────────────────────
  function buildDockDecks(T) {
    const D = T.docks, top = D.top, pc = "#a8794f", dark = shade("#a8794f", 0.62);
    const decks = D.decks.map((dk) => dk.rect);
    // every deck: a 0.3 m slab (top = the deck level), exact box, plank texture
    for (const r of decks) addBox((r[0] + r[2]) / 2, top - 0.15, (r[1] + r[3]) / 2, r[2] - r[0], 0.3, r[3] - r[1], pc, { tex: "plank" });
    // the gangway: the beach at the landing may stand more than a step (0.55 m) under the deck (a low beach after the link road's corridor has been cut beside it): a 3.2 m plank ramp from the
    // lowest sand under it up to the boardwalk's first edge, so the village is never an island for a walker or a bot
    {
      const sp0 = decks[0], alongX = sp0[2] - sp0[0] > sp0[3] - sp0[1], sg = alongX ? Math.sign(D.dir[0]) : Math.sign(D.dir[1]), RL = 3.2;
      const fx = alongX ? (sg > 0 ? sp0[0] : sp0[2]) : (sp0[0] + sp0[2]) / 2, fz = alongX ? (sp0[1] + sp0[3]) / 2 : (sg > 0 ? sp0[1] : sp0[3]);
      const gx = fx - (alongX ? sg * RL / 2 : 0), gz = fz - (alongX ? 0 : sg * RL / 2);
      const lo = groundRange(gx - (alongX ? sg * 0.4 : 0), gz - (alongX ? 0 : sg * 0.4), alongX ? RL + 0.8 : 2.4, alongX ? 2.4 : RL + 0.8, 0)[0], rise = top - lo;     // (the ground 0.4 m before the foot too: the lip gate)
      if (rise > 0.12 && rise < RL) addRamp(gx, lo, gz, 2.4, rise, RL, alongX ? (sg > 0 ? 0 : 1) : (sg > 0 ? 2 : 3), "#a8794f");
    }
    // posts: down to the seabed (0.3 m into it) at the corners and every 4 m round every deck, each reaching the ground under ITSELF; cosmetic (a swimmer is not worth a collider)
    const seen = new Set();
    const post = (x, z) => {
      const k = Math.round(x * 2) + "," + Math.round(z * 2);
      if (seen.has(k)) return;
      seen.add(k);
      const g = heightAt0(x, z) - 0.3;
      if (top - 0.3 - g > 0.25) addBox(x, (g + top - 0.3) / 2, z, 0.32, top - 0.3 - g, 0.32, dark, { collide: false });
    };
    for (const r of decks) {
      const nx = Math.max(1, Math.round((r[2] - r[0]) / 4)), nz = Math.max(1, Math.round((r[3] - r[1]) / 4));
      for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) { if (i && j && i < nx && j < nz) continue; post(r[0] + 0.3 + (r[2] - r[0] - 0.6) * i / nx, r[1] + 0.3 + (r[3] - r[1] - 0.6) * j / nz); }
    }
    // a low kerb board along the two long sides of the spine so the boardwalk reads as one (cosmetic)
    const sp = decks[0], alongX = sp[2] - sp[0] > sp[3] - sp[1];
    for (const side of [0, 1]) {
      if (alongX) addBox((sp[0] + sp[2]) / 2, top + 0.25, side ? sp[3] - 0.1 : sp[1] + 0.1, sp[2] - sp[0], 0.5, 0.15, shade(pc, 0.8), { collide: false });
      else addBox(side ? sp[2] - 0.1 : sp[0] + 0.1, top + 0.25, (sp[1] + sp[3]) / 2, 0.15, 0.5, sp[3] - sp[1], shade(pc, 0.8), { collide: false });
    }
    // the head of the boardwalk: a chest and a floor item (what pier() always gave a dock)
    const head = D.decks.find((dk) => dk.role === "head");
    if (head) { const r = head.rect, mx = (r[0] + r[2]) / 2, mz = (r[1] + r[3]) / 2; loot(mx, top + 0.5, mz, T.id); chest(mx + (alongX ? 0 : 3), top + 0.6, mz + (alongX ? 3 : 0), T.id); }
  }

  // ── the crater-rim village ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
  /** A ruined stone house: the walls of house() (door 2.26 m, a window opening in each side wall, a back breach half the time) built in segments, the roofed half whole and the other half
   *  broken down to 1.3-3.0 m, a roof deck over the whole half only (so nothing floats and the room stays a room), rubble beside the breaches, the loot of any house. `rr` = the
   *  building's own sub-RNG (nothing here touches the shared stream except the loot rolls, made last in a fixed order). */
  function ruinHouse(x, z, w, d, rot, wallC, roofC, poiId, rr, o) {
    const H = 3.4, T = 0.34, doorW = 2.26, winW = 1.2, WT = { tex: "block" };
    const rc = Math.abs(Math.cos(rot)), rs = Math.abs(Math.sin(rot));
    const y = groundPad(x, z, (rc * (w + 0.7) + rs * (d + 0.7)) / 2 + 0.05, (rs * (w + 0.7) + rc * (d + 0.7)) / 2 + 0.05, { gen: "house" });
    const roofSide = rr() < 0.5 ? -1 : 1;                       // the half that keeps its roof: local x > -0.12 w (right) or x < 0.12 w (left)
    const under = (u0, u1) => (roofSide > 0 ? u1 > -0.12 * w : u0 < 0.12 * w);          // does a front / back wall segment [u0, u1] stand under the roof deck?
    // one front / back wall segment on the wall at local z = v: whole under the roof, otherwise whole 40 % of the time and else broken down to 1.3 - 3.0 m
    const seg = (u0, u1, v) => {
      if (u1 - u0 < 0.15) return H;
      const full = under(u0, u1) || rr() < 0.4, hb = full ? H : 1.3 + rr() * 1.7;
      addBoxR(x, z, (u0 + u1) / 2, v, y + hb / 2, u1 - u0, hb, T, wallC, rot, WT);
      return hb;
    };
    const fL = seg(-w / 2, -doorW / 2, d / 2), fR = seg(doorW / 2, w / 2, d / 2);
    if (fL === H && fR === H) addBoxR(x, z, 0, d / 2, y + 3.05, doorW, 0.7, T, wallC, rot, WT);
    if (rr() < 0.5) { const bu = (rr() - 0.5) * (w - 4.6); seg(-w / 2, bu - 1.3, -d / 2); seg(bu + 1.3, w / 2, -d / 2); }          // a 2.6 m breach in the back wall
    else { seg(-w / 2, 0, -d / 2); seg(0, w / 2, -d / 2); }
    for (const sx of [-1, 1]) {                                                                              // side walls: a window opening in the middle; the one under the roof is whole
      const side = (u0, u1) => {
        const full = sx === roofSide || rr() < 0.3, hb = full ? H : 1.3 + rr() * 1.7;
        addBoxR(x, z, sx * w / 2, (u0 + u1) / 2, y + hb / 2, T, hb, u1 - u0, wallC, rot, WT);
        return hb;
      };
      const a = side(-d / 2, -winW / 2), b2 = side(winW / 2, d / 2);
      addBoxR(x, z, sx * w / 2, 0, y + 0.6, T, 1.2, winW, wallC, rot, WT);
      if (a === H && b2 === H) addBoxR(x, z, sx * w / 2, 0, y + 2.3 + (H - 2.3) / 2, T, H - 2.3, winW, wallC, rot, WT);
    }
    // the roof deck over the roofed 62 % (w * 0.62 + 0.35 wide, the full depth + 0.7, resting on the whole walls)
    const rw = w * 0.62 + 0.35, ru = roofSide * (w / 2 - rw / 2 + 0.35);
    addBoxR(x, z, ru, 0, y + H + 0.15, rw, 0.3, d + 0.7, roofC, rot, { tex: "shingle" });
    // rubble just outside: three blocks 1.2 - 1.7 m tall on the broken side (cover; clear of the walls)
    const cr = Math.cos(rot), sr2 = Math.sin(rot);
    for (let k = 0; k < 3; k++) {
      const su = -roofSide * (0.2 + rr() * 0.3) * w, sv = (rr() < 0.5 ? -1 : 1) * (d / 2 + 1.7 + rr() * 1.4), bw = 1.4 + rr() * 1.0, bh = 1.2 + rr() * 0.5, tn = 0.86 + rr() * 0.14;
      stoneBox(x + su * cr + sv * sr2, z - su * sr2 + sv * cr, bw, bw * 0.8, rot, bh, shade(wallC, tn));
    }
    if (o && o.loot != null) {
      if (rng() < o.loot) loot(x, y + 0.5, z, poiId);
      if (rng() < o.chest) chest(x + (rng() - 0.5) * w * 0.4, y + 0.6, z + (rng() - 0.5) * d * 0.4, poiId);
    } else { loot(x, y + 0.5, z, poiId); if (rng() < 0.5) chest(x + (rng() - 0.5) * w * 0.4, y + 0.6, z + (rng() - 0.5) * d * 0.4, poiId); }
    return y;
  }
  // the terrace plots' pads, the plaza's, and the village's footprints (the wilderness keeps out of them); runs from registerCityExtras, before any building
  function registerCrater(T) {
    const C = T.crater;
    for (const p of C.plots) { const r = p.rect; groundPad((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, { gen: "terrace", level: p.level }); cityFoot.push([r[0] - 5, r[1] - 5, r[2] + 5, r[3] + 5]); }
    groundPad(C.plaza.x, C.plaza.z, C.plaza.r, C.plaza.r, { gen: "plaza", level: C.plaza.level });
    // the four stair lines are graded like roads (a 3.6 m bed, the profile smoothed along the line, level across it): the 8 m ramps laid on them then meet the ground at both ends and have no
    // cross-slope to be half buried in on the cone's lumps and the terraces' cut banks
    for (const st of C.stairs) registerCorridor([[st.cx + st.dx * st.r0, st.cz + st.dz * st.r0], [st.cx + st.dx * st.r1, st.cz + st.dz * st.r1]], 3.6, { falloff: 3 });
    cityFoot.push([C.plaza.x - 22, C.plaza.z - 22, C.plaza.x + 22, C.plaza.z + 22]);
    for (const q of C.pieces) cityFoot.push([q.x - 3, q.z - 3, q.x + 3, q.z + 3]);
    for (const q of C.arches) cityFoot.push([q.x - 5, q.z - 5, q.x + 5, q.z + 5]);
    for (const q of C.towers || []) cityFoot.push([q.x - 5, q.z - 5, q.x + 5, q.z + 5]);
  }
  /** the walls, arches, plaza and free pieces of the crater village (after its houses): all exact stone boxes (the free fragments turned), cover wherever you meet them */
  function buildCrater(T) {
    const C = T.crater, col = RUIN_STONE, pr = TG_subRng(T.id, "pieces");
    useDistrict("town:" + T.id);
    for (const w of C.walls) {
      const c = col[Math.floor(pr() * col.length)];
      if (w.axis === 0) stoneBox(w.x, w.z, w.len, w.th, 0, w.h, c); else stoneBox(w.x, w.z, w.th, w.len, 0, w.h, c);
    }
    // broken arches: two pillars and a lintel over the 3.4 m gap, the lintel's underside >= 2.6 m over the highest ground under the gateway; a broken one has a short pillar and half a lintel
    for (const a of C.arches) {
      const c = col[Math.floor(pr() * col.length)], sepX = a.axis === 0, off = a.gap / 2 + 0.6;
      const p0 = sepX ? [a.x - off, a.z] : [a.x, a.z - off], p1 = sepX ? [a.x + off, a.z] : [a.x, a.z + off];
      const [g0, h0] = groundRange(p0[0], p0[1], 1.2, 1.2, 0), [g1, h1] = groundRange(p1[0], p1[1], 1.2, 1.2, 0), hi = Math.max(h0, h1, heightAt0(a.x, a.z));       // (a pillar stands 0.35 m into the LOWEST ground under its 1.2 m foot)
      const lintelBottom = hi + 2.6, lintelTop = lintelBottom + 0.9;
      addBox(p0[0], (g0 - 0.35 + lintelTop) / 2, p0[1], 1.2, lintelTop - g0 + 0.35, 1.2, c, { tex: "block" });
      const top1 = a.broken ? h1 + 2.1 : lintelTop;
      addBox(p1[0], (g1 - 0.35 + top1) / 2, p1[1], 1.2, top1 - g1 + 0.35, 1.2, c, { tex: "block" });
      const s0 = (sepX ? p0[0] : p0[1]) - 0.6, s1 = a.broken ? (sepX ? a.x : a.z) + 0.4 : (sepX ? p1[0] : p1[1]) + 0.6, len = s1 - s0, mid = (s0 + s1) / 2;
      addBox(sepX ? mid : a.x, lintelBottom + 0.45, sepX ? a.z : mid, sepX ? len : 1.2, 0.9, sepX ? 1.2 : len, shade(c, 0.92), { tex: "block" });
    }
    // the plaza: eight broken columns round an altar of three steps with two chests
    const P = C.plaza;
    for (const q of P.columns) stoneBox(q[0], q[1], 0.9, 0.9, 0, q[2], col[Math.floor(pr() * col.length)]);
    const ax = P.altar.x, az = P.altar.z, y0 = heightAt0(ax, az);
    addBox(ax, y0 + 0.2, az, 5.0, 0.4, 4.0, "#a49d8f", { tex: "block" }); addBox(ax, y0 + 0.65, az, 3.6, 0.5, 2.8, "#9a9488", { tex: "block" }); addBox(ax, y0 + 1.15, az, 2.2, 0.5, 1.6, "#8f8a80", { tex: "block" });
    chest(ax - 0.5, y0 + 1.4, az, T.id); chest(ax + 0.5, y0 + 1.4, az, T.id); loot(ax, y0 + 0.5, az + 3.2, T.id); loot(ax, y0 + 0.5, az - 3.2, T.id);
    // the free pieces
    useDistrict("town:" + T.id);
    for (const q of C.pieces) {
      const c = col[Math.floor(pr() * col.length)], tint = shade(c, 0.82 + Math.floor(pr() * 4) * 0.06);
      stoneBox(q.x, q.z, q.w, q.d, q.rot, q.h, q.kind === "column" ? c : tint);
    }
    // (stage B) the ruined watchtowers: a hollow 4.6 m stone shaft, 0.5 m walls from 0.35 m into the lowest ground to `h` over the highest, a 2.3 m doorway toward the axis (a lintel over it), a
    // slit window on each other side; a broken one has lost a corner of its top; merlons on the rest of the rim (cosmetic); a floor item inside. Exact boxes.
    for (const tw of C.towers || []) {
      const [lo, hi] = groundRange(tw.x, tw.z, tw.w, tw.w, 0), y0 = lo - 0.35, top = hi + tw.h, Wt = tw.w, t = 0.5, c = RUIN_STONE[Math.floor(pr() * RUIN_STONE.length)], sh = shade(c, 0.9);
      const face = tw.face;                                            // 0 +z, 1 +x, 2 -z, 3 -x: the wall with the door
      for (let k = 0; k < 4; k++) {
        const nx = [0, 1, 0, -1][k], nz = [1, 0, -1, 0][k], cx = tw.x + nx * (Wt / 2 - t / 2), cz = tw.z + nz * (Wt / 2 - t / 2), along = nx ? Wt : Wt;      // the wall facing (nx, nz)
        const wx = nx ? t : along, wz = nx ? along : t, wallTop = tw.broken && k === (face + 2) % 4 ? hi + tw.h * 0.6 : top;
        if (k === face) {                                              // the doorway: two jambs and a lintel
          const jl = (Wt - 2.3) / 2;
          for (const sd of [-1, 1]) { const ox = nx ? 0 : sd * (2.3 / 2 + jl / 2), oz = nx ? sd * (2.3 / 2 + jl / 2) : 0; addBox(cx + ox, (y0 + wallTop) / 2, cz + oz, nx ? t : jl, wallTop - y0, nx ? jl : t, c, { tex: "block" }); }
          addBox(cx, (hi + 2.6 + wallTop) / 2, cz, nx ? t : 2.3, wallTop - hi - 2.6, nx ? 2.3 : t, sh, { tex: "block" });
        } else addBox(cx, (y0 + wallTop) / 2, cz, wx, wallTop - y0, wz, c, { tex: "block" });
        if (k !== face) addBox(cx + nx * 0.03, hi + tw.h * 0.55, cz + nz * 0.03, nx ? t + 0.04 : 0.35, 1.2, nx ? 0.35 : t + 0.04, "#2a2622", { collide: false });   // a dark slit window
      }
      for (const [mx, mz] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1], [-1, 0], [1, 0]]) {   // merlons round the rim (not on the broken side)
        const bx = tw.x + mx * (Wt / 2 - 0.35), bz = tw.z + mz * (Wt / 2 - 0.35);
        const bk = (face + 2) % 4;                                     // the broken wall: 0 +z, 1 +x, 2 -z, 3 -x
        if (tw.broken && (bk === 0 ? mz > 0 : bk === 2 ? mz < 0 : bk === 1 ? mx > 0 : mx < 0)) continue;
        addBox(bx, top + 0.45, bz, 0.7, 0.9, 0.7, sh, { collide: false, tex: "block" });
      }
      loot(tw.x, heightAt0(tw.x, tw.z) + 0.5, tw.z, T.id);
    }
    // (stage B) the braziers along the stair lines: a 1.0 m stone pedestal (an exact collider), an iron bowl, a fire (emissive: the near-lamp pool lights it at dusk)
    for (const bz of C.braziers || []) {
      const top = stoneBox(bz[0], bz[1], 0.7, 0.7, 0, 1.0, "#7d786d");
      addBox(bz[0], top + 0.12, bz[1], 0.95, 0.24, 0.95, "#3a3430", { collide: false });
      flameAt(bz[0], top + 0.2, bz[1], 1, "#ffb050", pr() * Math.PI);                 // (LC-73: a flame with tongues, was one 6-sided cone; same batch, same draw)
      lampPts.push({ x: bz[0], y: top + 0.6, z: bz[1] });
    }
    // the stair flights: the four axis lines through the volcano's axis, from the outer ring to the plaza, in 8 m ramps that follow the ground (the foot of each on the lowest ground
    // under its width, its top on the ground at the next station: so the flight is one continuous staircase hugging the slope, never a viaduct, and no piece climbs more than its run)
    useDistrict("town:" + T.id);
    for (const st of C.stairs) {
      const ux = st.dx, uz = st.dz, px = -uz, pz = ux, RUN = 4, n = Math.floor((st.r1 - st.r0) / RUN);
      const gAt = (r) => { let lo = Infinity; for (let k = -2; k <= 2; k++) { const g = heightAt0(st.cx + ux * r + px * k * 0.55, st.cz + uz * r + pz * k * 0.55); if (g < lo) lo = g; } return lo; };
      for (let k = 0; k < n; k++) {
        const ra = st.r0 + k * RUN, rb = ra + RUN, ga = gAt(ra), gb = gAt(rb), up = gb > ga;                // the ramp rises toward the far end (rb) when that is the higher
        // the foot stands 9 cm over the lowest ground under its width 0.3 m BEFORE its edge (the collision gate reads the ground there: a foot at the edge's own level hangs slope x 0.3 m over it
        // on a 30 degree slope; 9 cm is under its 10 cm lip bar, and the walker descending still reaches the foot within the worldlive tolerance); the top meets the ground at the other station
        const foot = (up ? gAt(ra - 0.3) : gAt(rb + 0.3)) + 0.0, topG = up ? gb : ga, rise = topG - foot;
        if (rise < 0.3 || rise > RUN * 0.92) continue;                                                // (flat; or steeper than the run's 43 degrees: the bare slope is the way there)
        const mx = st.cx + ux * (ra + rb) / 2, mz = st.cz + uz * (ra + rb) / 2;
        const dirV = up ? [ux, uz] : [-ux, -uz], dir = dirV[0] > 0 ? 0 : dirV[0] < 0 ? 1 : dirV[1] > 0 ? 2 : 3;
        addRamp(mx, foot, mz, 2.4, rise, RUN, dir, "#8f8a80");
      }
    }
  }
  // ── Wave 7b stage B: cosmetic geometry at any pose (no collider: the colliders go in beside them as exact boxes) ──────────────────────────────────────────────────────────
  // A box, a cylinder (a log: its cut ends a lighter colour) or a gable prism under a world matrix, into the current sink with the same batch keys as addBox (so a district stays one
  // mesh per texture kind). Used where a box on the axes cannot draw the shape: a water wheel, round logs, a pitched roof, a boulder.
  const _gM = new THREE.Matrix4(), _gR = new THREE.Matrix4(), _gT = new THREE.Matrix4(), _vA = new THREE.Vector3();
  function boxAt(m, w, h, d, color, tex, out) {
    const geo = new THREE.BoxGeometry(w, h, d);
    scaleBoxUV(geo, w, h, d, structTile);
    geo.applyMatrix4(m);
    if (out) out.push([geo, color]); else pushGeo(color + "|" + (tex || "s"), geo);
    return geo;
  }
  function cylAt(m, r, len, seg, color, tex, capColor) {
    const geo = new THREE.CylinderGeometry(r, r, len, seg, 1, true), uv = geo.attributes.uv, su = 2 * Math.PI * r / structTile, sv = len / structTile;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * su, uv.getY(i) * sv);
    geo.applyMatrix4(m);
    pushGeo(color + "|" + (tex || "s"), geo);
    if (capColor) for (const sg of [1, -1]) {
      const cap = new THREE.CircleGeometry(r, seg), cu = cap.attributes.uv;
      cap.rotateX(sg > 0 ? -Math.PI / 2 : Math.PI / 2); cap.translate(0, sg * len / 2, 0);
      for (let i = 0; i < cu.count; i++) cu.setXY(i, cu.getX(i) * 2 * r / structTile, cu.getY(i) * 2 * r / structTile);
      cap.applyMatrix4(m);
      pushGeo(capColor + "|" + (tex || "s"), cap);
    }
  }
  /** a gable roof: a prism w wide (x), h high (apex at y = h, base at y = 0), d long (z, the ridge), flat-shaded, indexed (it merges with the boxes) */
  function prismGeo(w, h, d) {
    const hw = w / 2, hd = d / 2, sl = Math.hypot(hw, h), nx = h / sl, ny = hw / sl;
    const pos = [], nor = [], uv = [], idx = [];
    const quad = (a, b, c, e, n, uw, uh) => { const k = pos.length / 3; pos.push(...a, ...b, ...c, ...e); for (let i = 0; i < 4; i++) nor.push(...n); uv.push(0, 0, uw, 0, uw, uh, 0, uh); idx.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    const tri = (a, b, c, n) => { const k = pos.length / 3; pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) nor.push(...n); uv.push(0, 0, w / structTile, 0, w / 2 / structTile, h / structTile); idx.push(k, k + 1, k + 2); };
    quad([-hw, 0, hd], [-hw, 0, -hd], [0, h, -hd], [0, h, hd], [-nx, ny, 0], d / structTile, sl / structTile);      // the -x slope (outward normal up and to -x)
    quad([hw, 0, -hd], [hw, 0, hd], [0, h, hd], [0, h, -hd], [nx, ny, 0], d / structTile, sl / structTile);        // the +x slope
    tri([-hw, 0, hd], [0, h, hd], [hw, 0, hd], [0, 0, 1]);                                                           // the gable ends
    tri([hw, 0, -hd], [0, h, -hd], [-hw, 0, -hd], [0, 0, -1]);
    quad([-hw, 0, -hd], [-hw, 0, hd], [hw, 0, hd], [hw, 0, -hd], [0, -1, 0], w / structTile, d / structTile);       // the soffit
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3)); geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    return geo;
  }
  /** the colliders under a gable roof (base y0, ridge along the z of a quarter-turned frame): `n` stacked boxes, each as wide as the roof is at its middle height (the drawn slope is within h / 2n of them) */
  function gableColliders(cx, cz, w, d, alongX, y0, h, n) {
    for (let k = 0; k < n; k++) {
      const yb = y0 + h * k / n, ym = h * (k + 0.5) / n, ww = w * (1 - ym / h);
      if (ww < 0.4) continue;
      boxColliders(cx, yb + h / n / 2, cz, alongX ? d : ww, h / n, alongX ? ww : d, 0);
    }
  }
  // ── Wave 7b stage B: the themed towns' street life (Isla Viva: a beach bar, a pool deck, café umbrellas at the shops; Deepwood: a campfire circle, a woodyard) ──────────────────────
  // The layout's lots are parking / park / yard on every themed map (towngen); here a resort town's park becomes a beach bar and its yard a pool deck (the pool is a decal of buildCityGround),
  // a lodge town's park a campfire circle and its yard a woodyard. Everything is boxes, cones and cylinders in the town's district (no draw call of its own); what a player can walk into or
  // land on collides (a counter, a back bar, the thatch over a kiosk as stacked boxes, the log piles, the stools are too small to matter). The dice are each lot's own sub-stream.
  /** a cone (apex up) or a 4-sided pyramid (seg 4), base at y, cosmetic */
  function coneAt(x, y, z, r, h, seg, color, rotY, tex) {
    const geo = new THREE.ConeGeometry(r, h, seg, 1, false), uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * r / structTile, uv.getY(i) * h / structTile);
    if (rotY) geo.rotateY(rotY);
    geo.translate(x, y + h / 2, z);
    pushGeo(color + "|" + (tex || "s"), geo);
  }
  // LC-73: a fire as a flame, not a cone - a lathed body (a round belly that narrows to a licking tip) and three smaller tongues leaning out round it, in
  // the same emissive batch the cone was in (0 extra draw calls). No random draw: the tongues' turn is the caller's rotY.
  const FLAME_P = [[0, 0], [0.22, 0.05], [0.33, 0.17], [0.31, 0.31], [0.2, 0.5], [0.09, 0.72], [0, 0.98]];
  function flameAt(x, y, z, sc, color, rotY) {
    const mk = (k) => new THREE.LatheGeometry(FLAME_P.map((q) => new THREE.Vector2(q[0] * k * sc, q[1] * k * sc)), 9);
    const body = mk(1); body.rotateY(rotY || 0); body.translate(x, y, z); pushGeo(color + "|s", body);
    for (let t = 0; t < 3; t++) {
      const a = (rotY || 0) + t * 2.094, g = mk(0.52 + 0.1 * t);
      g.rotateZ(0.32); g.translate(0.15 * sc, 0, 0); g.rotateY(a); g.translate(x, y + 0.02, z);
      pushGeo(color + "|s", g);
    }
  }
  /** a café / beach umbrella over a little table with two chairs, standing on the ground at (x, z) (cosmetic: a pole you walk round, like the street furniture) */
  function umbrella(x, z, color, rr, table) {
    const gr = heightAt0(x, z), g0 = gr + OVERLAY_BIAS - 0.02, NC = { collide: false };
    addBox(x, (gr - 0.05 + g0 + 2.4) / 2, z, 0.09, g0 + 2.4 - gr + 0.05, 0.09, "#e8e4da", NC);                 // (the pole reaches through the paving into the ground)
    coneAt(x, g0 + 2.0, z, 1.3, 0.55, 8, color, rr() * Math.PI);
    coneAt(x, g0 + 2.55, z, 0.12, 0.18, 6, shade(color, 0.8));
    if (!table) return;
    addBox(x, g0 + 0.74, z, 0.8, 0.06, 0.8, "#f2efe6", NC);
    for (const [cx, cz] of [[0.75, 0], [-0.75, 0]]) { const a = rr() * 0.6 - 0.3, px = x + cx * Math.cos(a), pz = z + cx * Math.sin(a) + cz, pg = heightAt0(px, pz) - 0.04; addBox(px, (pg + g0 + 0.46) / 2, pz, 0.42, g0 + 0.46 - pg, 0.42, "#d9d2c0", NC); }
  }
  function lounger(x, z, rot, color) {
    const gr = heightAt0(x, z) - 0.04, g0 = gr + 0.04 + OVERLAY_BIAS - 0.02;
    addBox(x, (gr + g0 + 0.36) / 2, z, 0.7, g0 + 0.36 - gr, 1.9, color, { collide: false, rotY: rot });
    const c = Math.cos(rot), s = Math.sin(rot);
    addBox(x + 0.75 * s, g0 + 0.45, z + 0.75 * c, 0.7, 0.5, 0.4, color, { collide: false, rotY: rot });
  }
  function themedLots(T, did) {
    const resort = mapId === "isla_viva", NC = { collide: false };
    const kitPts = city.kit.filter((e) => e.district === did).map((e) => [e.x, e.z]);
    const clearOfKit = (x, z, r) => { for (const q of kitPts) if ((q[0] - x) * (q[0] - x) + (q[1] - z) * (q[1] - z) < r * r) return false; return true; };
    for (const p of T.parcels) {
      const rr = TG_subRng(T.id, "tl" + p.id), r = p.rect, cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2, w = r[2] - r[0], d = r[3] - r[1];
      const [fx, fz] = p.facing, y0 = overlayTopAt(cx, cz);
      if (p.use === "lot" && w >= 12 && d >= 12) {
        if (resort && (p.lot === "park" || (p.lot === "parking" && (city.TG.hash32(T.id + ":" + p.id) & 1)))) {          // (half the car parks too: a resort has few lots)
          // the beach bar: a kiosk (counter to the street, a back bar, four posts, a thatched pyramid roof), four stools, two umbrellas with tables, two loungers
          const ux = fz ? 1 : 0, uz = fz ? 0 : 1, vx = fx, vz = fz;                        // u along the frontage, v toward the street
          const P = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
          const box = (u, v, yc, bu, h, bv, col, o) => {                                      // (a box standing on the paving reaches through it to the ground under it)
            const q = P(u, v);
            let c = y0 + yc, hh = h;
            if (yc - h / 2 < 0.06) { const g = Math.min(heightAt0(q[0], q[1]), heightAt0(q[0] + (ux ? bu : bv) / 2, q[1] + (ux ? bv : bu) / 2), heightAt0(q[0] - (ux ? bu : bv) / 2, q[1] - (ux ? bv : bu) / 2)) - 0.05, top = y0 + yc + h / 2; c = (g + top) / 2; hh = top - g; }
            addBox(q[0], c, q[1], ux ? bu : bv, hh, ux ? bv : bu, col, o);
          };
          box(0, 1.2, 0.55, 3.6, 1.1, 0.6, "#a8794f", { tex: "plank" });
          box(0, -1.1, 0.9, 3.6, 1.8, 0.45, "#8a6a48", { tex: "plank" });
          box(0, 1.2, 1.13, 3.8, 0.06, 0.75, "#f2efe6", NC);
          for (const [u, v] of [[-1.9, 1.5], [1.9, 1.5], [-1.9, -1.4], [1.9, -1.4]]) box(u, v, 1.3, 0.16, 2.6, 0.16, "#7a5a3a", NC);
          coneAt(cx, y0 + 2.6, cz, 3.25, 1.5, 4, "#d6b36a", Math.PI / 4);
          for (let k = 0; k < 3; k++) { const ym = (k + 0.5) / 3, sz = 4.4 * (1 - ym); boxColliders(cx, y0 + 2.6 + 0.5 * k + 0.25, cz, sz, 0.5, sz, 0); }   // (the pyramid: three square tiers under it)
          for (const u of [-1.2, -0.4, 0.4, 1.2]) { const q = P(u, 2.1), g = overlayTopAt(q[0], q[1]); _gT.makeTranslation(q[0], g + 0.36, q[1]); cylAt(_gT, 0.2, 0.72, 8, "#c9a46a", "plank"); }
          const AW = SAV.awnings;
          for (const [u, v] of [[-4.4, 4.2], [4.4, 4.0]]) { const q = P(u, v); if (Math.abs(u) < w / 2 - 1.5) umbrella(q[0], q[1], AW[Math.floor(rr() * AW.length)], rr, true); }
          for (const u of [-3.2, 3.2]) { const q = P(u, -4.6); lounger(q[0], q[1], Math.atan2(vx, vz) + Math.PI, "#f4f1e8"); }
          city.landmarks.push({ kind: "beachbar", town: T.id, x: cx, z: cz });
        } else if (resort && p.lot === "yard") {
          // the pool deck (the pool and its rim are drawn by buildCityGround): loungers and umbrellas along its two long sides
          const px0 = r[0] + 3.5, px1 = r[2] - 3.5, pz0 = r[1] + 3.5, pz1 = r[3] - 3.5, alongX = px1 - px0 >= pz1 - pz0;
          const n = Math.max(2, Math.min(4, Math.floor((alongX ? px1 - px0 : pz1 - pz0) / 4)));
          for (const sd of [-1, 1]) for (let k = 0; k < n; k++) {
            const t = (k + 0.5) / n;
            const x = alongX ? px0 + (px1 - px0) * t : (sd < 0 ? px0 - 1.7 : px1 + 1.7), z = alongX ? (sd < 0 ? pz0 - 1.7 : pz1 + 1.7) : pz0 + (pz1 - pz0) * t;
            if (k % 2) lounger(x, z, alongX ? 0 : Math.PI / 2, "#f4f1e8"); else umbrella(x, z, SAV.awnings[Math.floor(rr() * SAV.awnings.length)], rr, false);
          }
          city.landmarks.push({ kind: "pool", town: T.id, x: cx, z: cz });
        } else if (!resort && p.lot === "park") {
          // the campfire circle: a ring of stones round a fire of three logs over embers, four log benches round it
          for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4, x = cx + Math.cos(a) * 1.0, z = cz + Math.sin(a) * 1.0; addBox(x, y0 + 0.08, z, 0.4, 0.3, 0.32, RUIN_STONE[k % RUIN_STONE.length], { collide: false, rotY: a, tex: "block" }); }
          { const gl = Math.min(heightAt0(cx - 0.7, cz - 0.7), heightAt0(cx + 0.7, cz + 0.7), heightAt0(cx - 0.7, cz + 0.7), heightAt0(cx + 0.7, cz - 0.7)) - 0.04; addBox(cx, (gl + y0 + 0.05) / 2, cz, 1.4, y0 + 0.05 - gl, 1.4, "#3a3530", NC); }
          addBox(cx, y0 + 0.1, cz, 0.7, 0.12, 0.7, "#e8742c", NC);
          for (let k = 0; k < 3; k++) { const a = k * Math.PI * 2 / 3 + rr(); _gT.makeTranslation(cx + Math.cos(a) * 0.28, y0 + 0.45, cz + Math.sin(a) * 0.28); _gR.makeRotationAxis(_vA.set(-Math.sin(a), 0, Math.cos(a)), 0.55); cylAt(_gT.multiply(_gR), 0.09, 1.1, 6, "#5e4128", "plank", "#c49c62"); }
          for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4; fallenLog({ x: cx + Math.cos(a) * 3.4, z: cz + Math.sin(a) * 3.4, w: 2.6, d: 0.62, rot: a + Math.PI / 2 }, "#6b4a2e"); }
          city.landmarks.push({ kind: "campfire", town: T.id, x: cx, z: cz });
        } else if (!resort && p.lot === "yard") {
          // the woodyard: two round log piles, a chopping stump with an axe in it, a sawhorse
          const alongX = w >= d;
          logPile({ x: cx + (alongX ? -3.2 : 0), z: cz + (alongX ? 0 : -3.2), w: 3.6, d: 1.7, rot: alongX ? 0 : Math.PI / 2 }, "#6b4a2e", rr);
          logPile({ x: cx + (alongX ? 2.2 : 2.6), z: cz + (alongX ? 2.6 : 2.2), w: 3.2, d: 1.6, rot: alongX ? Math.PI / 2 : 0 }, "#5e4128", rr);
          const sx = cx + (alongX ? 2.6 : -2.6), sz = cz + (alongX ? -2.4 : 2.6), sg = overlayTopAt(sx, sz) - 0.05;
          _gT.makeTranslation(sx, sg + 0.32, sz); cylAt(_gT, 0.38, 0.64, 10, "#6b4a2e", "plank", "#c9a46a");
          boxColliders(sx, sg + 0.32, sz, 0.6, 0.64, 0.6, 0);
          city.landmarks.push({ kind: "woodyard", town: T.id, x: cx, z: cz });
        }
        continue;
      }
      // café umbrellas: a resort shop puts two on the sidewalk in front of it, either side of its door (clear of the kit's lights, benches and hydrants)
      const b = p.building;
      if (!resort || !b || p.use !== "shop" || b.gen === "shell") continue;
      const fxw = b.facing[0], fzw = b.facing[1], ux = fzw ? 1 : 0, uz = fzw ? 0 : 1;
      const edge = fzw ? (fzw > 0 ? r[3] : r[1]) : (fxw > 0 ? r[2] : r[0]);
      for (const sgn of [-1, 1]) {
        const u = sgn * Math.min(3.0, b.w / 2 - 0.6), x = (fzw ? b.cx + ux * u : edge + fxw * 1.5), z = (fzw ? edge + fzw * 1.5 : b.cz + uz * u);
        if (!clearOfKit(x, z, 2.2)) continue;
        umbrella(x, z, SAV.awnings[Math.floor(rr() * SAV.awnings.length)], rr, true);
      }
    }
  }
  const millWheels = [];          // the turning wheels: [{ geos: [[geo, colour]], pivot, axis }] - meshes made after the merge (their material is the plank structure material)
  // ── the mill-and-bridge village (Deepwood): terrace plots on both banks like the crater's, a road bridge, the water mill, a mill hall, round log piles and boulders ────────────
  function registerMill(T) {
    const M = T.mill;
    for (const p of M.plots) { const r = p.rect; groundPad((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, (r[2] - r[0]) / 2, (r[3] - r[1]) / 2, { gen: "terrace", level: p.level }); cityFoot.push([r[0] - 5, r[1] - 5, r[2] + 5, r[3] + 5]); }
    cityFoot.push(M.axis === 0 ? [M.deck[0] - 10, M.deck[1] - 4, M.deck[2] + 10, M.deck[3] + 4] : [M.deck[0] - 4, M.deck[1] - 10, M.deck[2] + 4, M.deck[3] + 10]);
    cityKeepClear.push(M.axis === 0 ? [M.deck[0] - 4, M.deck[1] - 24, M.deck[2] + 4, M.deck[3] + 24] : [M.deck[0] - 24, M.deck[1] - 4, M.deck[2] + 24, M.deck[3] + 4]);   // (a launch ring stood 7 m off the s1 deck end: it flings whoever walks off the bridge)
    for (const q of M.pieces) cityFoot.push([q.x - 3, q.z - 3, q.x + 3, q.z + 3]);
    if (M.wheel) { const r = M.wheel.rect; cityFoot.push([r[0] - 3, r[1] - 3, r[2] + 3, r[3] + 3]); }     // (the water mill: the wilderness keeps out)
    planBridge(M);
  }
  /** (Wave 7b stage C) The bridge is fitted to its banks HERE, at registration (before anything round it is built): the wet interval [a, b] round the layout's middle on the ground as it is
   *  now (base + road corridors + the plots' terrace pads), the deck level `top`, and a STAGGERED end on each bank. Stage B ran the whole 8.5 m deck out to where its CENTRELINE met the
   *  bank; the river runs ~30 degrees off any quarter turn, so the bank's contour crosses the deck's width diagonally (5 m along the deck over its 8.5 m), and one outer lane ended 0.6-1.8 m
   *  over the ground (a walker stood under the deck's end face, in the water) while the other ran 1-3 m into the bank. Now the deck is cut into NSTRIP strips across its width and each strip
   *  runs out from the river's middle until ITS OWN lanes meet the bank (the highest of three sub-lanes within 0.05 m of the deck top), then 0.1 m on: every lane of the full width leaves
   *  the deck onto its own bank within a step (the deck end follows the bank like planks cut to fit), and the banks are not touched (only the channel bed under the deck, below) - a levelled landing was tried first and its falloff
   *  (3-7 m cuts on these steep valley sides) filled the channel and dammed the river beside the bridge. (t = along the deck: z for a N-S bridge (M.axis 0), x for an E-W one.) */
  const NSTRIP = 12;                                        // (0.71 m strips: the bank rises <= 0.2 m across one)
  function planBridge(M) {
    const ax = M.a, NS = M.axis === 0, BH = (M.width || 4.5) / 2, mid = (M.water[0] + M.water[1]) / 2;
    const G = (u, t) => (NS ? heightAt0(ax + u, t) : heightAt0(t, ax + u));         // u: across the deck from its axis, t: along it
    const Gb = (u, t) => (NS ? baseH(ax + u, t) : baseH(t, ax + u));                  // the analytic ground: the river as the map carves it
    // THE CHANNEL under the deck: what makes this a bridge is the river a swimmer must swim (the endgame gate reads a bridge as >= 8 m of swim-deep water along it). Square to the river the
    // deep part of the channel is 7.5-9 m along the deck on some seeds (seed 15: 7.5 m on the lattice), so the bed under the deck is dredged: four flat pads, one per quarter of the deck's
    // width, at waterY - 2.4, each core laid on the lattice nodes INSIDE that quarter's own deep run (a rectangle is snapped OUT to the nodes: asked for as the deep run itself, plus a 1 m margin,
    // the cores reached the banks and their falloff cut them back - the deck grew to 28 m and lanes ended in the cut), a 4 m falloff that widens the deep water by a metre or two into the
    // shallows, never into a bank. They follow the river's skew quarter by quarter; one level, so their shared nodes agree. The deep run is read on the ANALYTIC ground (baseH): a link road's
    // corridor ending near a bridge head spills its falloff into the river (seed 86: the south half of the channel filled 3-4 m, 4 m of deep water left under the outer lanes), and the
    // channel under the deck is the river's, so the bed goes back to it there.
    const KL = LAT_CELLS / SIZE, nodeGE = (v) => TerrainField.node(Math.ceil((v + HALF) * KL - 1e-9)), nodeLE = (v) => TerrainField.node(Math.floor((v + HALF) * KL + 1e-9));
    const chan = [];
    for (let q = 0; q < 4; q++) {
      const u0 = -BH + (q * BH) / 2, u1 = u0 + BH / 2, um = (u0 + u1) / 2;
      let dA = null, dB = null;
      for (let t = mid - 30; t <= mid + 30 + 1e-9; t += 0.5) if (Gb(um, t) < waterY - 1.15) { if (dA === null) dA = t; dB = t; }
      if (dA === null) continue;
      const n0 = nodeGE(dA), n1 = nodeLE(dB);
      if (n1 - n0 < LAT_PITCH - 1e-6) continue;                                                       // (less than one cell of deep water in this quarter: nothing to lay on)
      const r = NS ? { x0: ax + u0, x1: ax + u1, z0: n0 + 0.01, z1: n1 - 0.01 } : { x0: n0 + 0.01, x1: n1 - 0.01, z0: ax + u0, z1: ax + u1 };
      const op = field.overlapPad(r.x0, r.x1, r.z0, r.z1);
      const h = field.registerPad(r, waterY - 2.4, 4);
      padLog.push({ gen: "bridgechannel", x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2, hx: (r.x1 - r.x0) / 2, hz: (r.z1 - r.z0) / 2, h, relief: 0, fo: 4, merged: !!(op && op.pad.h !== h), cut: 0 });
      chan.push([+n0.toFixed(2), +n1.toFixed(2), op && op.pad.h !== h ? "CLASH" : ""]);
    }
    // the wet interval round the layout's middle and the deck level, on the ground as it is now (after the channel)
    const hh = (t) => G(0, t);
    let a = mid, b = mid;
    while (hh(a - 1) < waterY && mid - a < 60) a -= 1;
    while (hh(b + 1) < waterY && b - mid < 60) b += 1;
    const top = Math.min(4.5, Math.max(M.top, Math.min(hh(a - 1.5), hh(b + 1.5)) + 0.1));
    const SW = (2 * BH) / NSTRIP, strips = [];
    for (let k = 0; k < NSTRIP; k++) {
      const u0 = -BH + k * SW, u1 = u0 + SW, us = [u0 + 0.05, (u0 + u1) / 2, u1 - 0.05];
      // out until its highest sub-lane meets the deck top AND its lowest is within a step under it: a gap under a strip's end face is a wall to a walker coming off the bank (a terrain
      // cliff across one strip - the edge of a road corridor's or the channel's falloff - left one sub-lane 1.2 m under the end on 4 of 200 seeds); a corner of the run-out under the bank's
      // grass is not (the walker rises with the ground)
      const open = (t) => { const g0 = G(us[0], t), g1 = G(us[1], t), g2 = G(us[2], t); return Math.max(g0, g1, g2) < top - 0.05 || Math.min(g0, g1, g2) < top - 0.45; };
      let tA = mid, tB = mid;
      while (open(tA) && mid - tA < 60) tA -= 0.1;
      while (open(tB) && tB - mid < 60) tB += 0.1;
      strips.push({ u0, u1, tA: tA - 0.1, tB: tB + 0.1 });
    }
    let t0 = Infinity, t1 = -Infinity, cA = -Infinity, cB = Infinity;
    for (const s of strips) { if (s.tA < t0) t0 = s.tA; if (s.tB > t1) t1 = s.tB; if (s.tA > cA) cA = s.tA; if (s.tB < cB) cB = s.tB; }
    M.plan = { a, b, top, t0, t1, cA, cB, strips, chan };                 // (cA..cB: the span every strip covers - the deck's main slab)
  }
  /** the bridge (an 8.5 m timber road deck at M.top over the sea level, stone piers from the river bed, stone abutments, heavy rails, lanterns at its four corners), the water mill, the plots'
   *  retaining walls and the free pieces - round log piles, fallen logs, boulders (after the houses) */
  function buildMill(T) {
    const M = T.mill, col = RUIN_STONE, pr = TG_subRng(T.id, "pieces");
    useDistrict("town:" + T.id);                                    // (one district per endgame village: the bridge, walls, pieces and houses were four - 6-8 draw calls more in every endgame view)
    // the deck is fitted to the ground AS IT IS NOW (the base ground plus every pad and road corridor registered so far - the plots' pads and the link road to the bridge head move the
    // banks by a metre or three): the wet interval round the layout's middle, the level over it (1.8 m, higher when the banks at the water's edge stand higher), the ends where the ground meets it
    // (t = the coordinate along the deck: z for a N-S bridge (M.axis 0), x for an E-W one; `ax` = the fixed one)
    // (stage C: the wet interval, the level and the staggered ends are planned at registration - planBridge)
    const ax = M.a, NS = M.axis === 0;
    const BW = M.width || 4.5, BH = BW / 2;                        // (Wave 7b stage B: an 8.5 m road bridge, was a 4.5 m footbridge)
    const { a, b, top, t0, t1, cA, cB, strips } = M.plan, len = t1 - t0, tc = (t0 + t1) / 2;
    const G = (u, t) => (NS ? heightAt0(ax + u, t) : heightAt0(t, ax + u));
    const dk = NS ? [ax - BH, t0, ax + BH, t1] : [t0, ax - BH, t1, ax + BH];
    M.deckBuilt = { rect: dk, top, water: [a, b], axis: M.axis, width: BW, strips: strips.map((s) => [s.u0, s.u1, s.tA, s.tB]) };
    const AT = (u, t) => (NS ? [u, t] : [t, u]);                     // (across, along) -> world x, z
    const boxUT = (u, y, t, wu, h, wt, color, o) => { const p = AT(u, t); addBox(p[0], y, p[1], NS ? wu : wt, h, NS ? wt : wu, color, o); };
    // the deck: the main slab over the span every strip covers, and each strip's own run-out to its bank at both ends (exact boxes, one top)
    // (R1 / endgame lane) the main slab spans ALL the swim-deep water under the deck: where the channel's dredged falloff runs under a strip's run-out (deepwood s18: three 0.71 m
    // run-outs 20-30 % over swim-deep water, the deck read as four slabs over the river and its axis 14.5 degrees off - every walk that followed it swam), the slab end moves out to
    // 0.75 m past the outermost deep point under any strip, so what is left of a run-out lies over the shallows / the bank. Only where every shorter strip's bank stands within a step
    // under the deck top along the stretch the slab now reaches into it (else the old end: a deck end face over a dip in the bank is a wall to a walker). On the 63 walk seeds the slab reaches 0.75-1.6 m further on 25 (38 unchanged).
    const deepAt = (s, t) => Math.min(G(s.u0, t), G((s.u0 + s.u1) / 2, t), G(s.u1, t)) < waterY - 0.9;
    const reachOut = (c, sg) => {                                                                       // sg -1: the tA end (c = cA), +1: the tB end (c = cB)
      let e = c;
      for (const s of strips) { const tE = sg < 0 ? s.tA : s.tB; for (let t = tE; sg < 0 ? t < c : t > c; t -= sg * 0.25) if (deepAt(s, t)) { e = sg < 0 ? Math.min(e, t - 0.75) : Math.max(e, t + 0.75); break; } }
      e = sg < 0 ? Math.max(e, t0) : Math.min(e, t1);
      for (const s of strips) { const tE = sg < 0 ? s.tA : s.tB; if (sg < 0 ? tE <= e : tE >= e) continue; for (let t = e; sg < 0 ? t <= tE : t >= tE; t -= sg * 0.25) if (Math.min(G(s.u0 + 0.05, t), G((s.u0 + s.u1) / 2, t), G(s.u1 - 0.05, t)) < top - 0.45) return c; }
      return e;
    };
    const sA = reachOut(cA, -1), sB = reachOut(cB, 1);
    M.deckBuilt.slab = [sA, sB, cA, cB];                                                             // (the main slab's span, and the span every strip covers)
    boxUT(ax, top - 0.15, (sA + sB) / 2, BW, 0.3, sB - sA, "#9a6c43", { tex: "plank" });
    for (const s of strips) {
      if (sA - s.tA > 0.01) boxUT(ax + (s.u0 + s.u1) / 2, top - 0.15, (s.tA + sA) / 2, s.u1 - s.u0, 0.3, sA - s.tA, "#9a6c43", { tex: "plank" });
      if (s.tB - sB > 0.01) boxUT(ax + (s.u0 + s.u1) / 2, top - 0.15, (sB + s.tB) / 2, s.u1 - s.u0, 0.3, s.tB - sB, "#9a6c43", { tex: "plank" });
    }
    // three stringer beams under the deck over the water (cosmetic: they read as a timber bridge from the banks), and a darker kerb plank along both edges (each over its own edge strip)
    for (const su of [-1, 0, 1]) boxUT(ax + su * (BH - 0.9), top - 0.55, (a + b) / 2, 0.4, 0.5, b - a + 2, "#5e4430", { tex: "plank", collide: false });
    const edgeS = [strips[0], strips[strips.length - 1]];
    for (const [su, s] of [[-1, edgeS[0]], [1, edgeS[1]]]) boxUT(ax + su * (BH - 0.2), top + 0.06, (s.tA + s.tB) / 2, 0.4, 0.12, s.tB - s.tA, "#6b4a2e", { tex: "plank", collide: false });
    // the abutments: where a strip runs out over a bank that falls away under it, solid stone causeway blocks (<= 2.5 m long) carry it from the ground to its underside - nothing hangs in the air over a
    // bank, and the block faces read as a stone abutment. Per PAIR of strips (2.1 m wide), from the lowest ground under the pair (stage B: under the centreline only - a bank that falls away across
    // the deck left a block's low corner in the air).
    for (let k = 0; k + 1 < strips.length; k += 2) {
      const sa = strips[k], sb = strips[k + 1], u0 = sa.u0, u1 = sb.u1, um = (u0 + u1) / 2;
      const low = (t) => Math.min(G(u0 + 0.05, t), G(um, t), G(u1 - 0.05, t));
      // from the pair's longer run-out (under its shorter strip that stretch is bank above the block's top) to where the ground under the pair goes into the water (its own water's edge: on the
      // bank's high side that is well inside the centreline's wet interval)
      const mA = Math.min(sa.tA, sb.tA), mB = Math.max(sa.tB, sb.tB);
      let wA = mA, wB = mB;
      while (low(wA) >= waterY + 0.25 && wA < (a + b) / 2) wA += 0.25;
      while (low(wB) >= waterY + 0.25 && wB > (a + b) / 2) wB -= 0.25;
      for (const [s0, s1] of [[mA, wA], [wB, mB]]) {
        if (s1 - s0 < 0.2) continue;
        const nB = Math.max(1, Math.ceil((s1 - s0) / 2.5));
        for (let j = 0; j < nB; j++) {
          const v0 = s0 + (s1 - s0) * j / nB, v1 = s0 + (s1 - s0) * (j + 1) / nB, g = Math.min(low(v0), low(v1), low((v0 + v1) / 2)) - 0.3, y1 = top - 0.3;
          if (y1 - g < 0.25) continue;
          boxUT(ax + um, (g + y1) / 2, (v0 + v1) / 2, u1 - u0 - 0.05, y1 - g, Math.abs(v1 - v0) + 0.1, "#8f8a80", { tex: "block" });
        }
      }
    }
    {                                                                                                    // piers: the river bed to the deck's underside, exact boxes (cover in the river), one every ~8 m of water
      const nP = Math.max(1, Math.round((b - a) / 8)), pu = BW - 1.1, pt2 = 2.8;
      for (let i = 1; i <= nP; i++) {
        const pt = a + (b - a) * i / (nP + 1), p = AT(ax, pt), g = groundRange(p[0], p[1], NS ? pu : pt2, NS ? pt2 : pu, 0)[0] - 0.5, y1 = top - 0.3;
        boxUT(ax, (g + y1) / 2, pt, pu, y1 - g, pt2, "#8f8a80", { tex: "block" });
        boxUT(ax, y1 - 0.25, pt, pu + 0.5, 0.5, pt2 + 0.5, "#7d786d", { tex: "block", collide: false });       // (a cap stone a little wider than the pier)
      }
    }
    // rails over the water and 3 m onto each bank, on both sides of the deck: a 1.25 m panel (0.2 thick, a collider: cover) between every two posts (a post every 3 m, cosmetic), a top rail over them;
    // the panels are 2.6 m long, so none is a "slab" of its own (the deck is the only walkable slab of the bridge)
    for (const sx of [-1, 1]) {
      const side = ax + sx * (BH - 0.12);                                                                // the rail's fixed coordinate (x for a N-S deck, z for an E-W one)
      const es = sx < 0 ? edgeS[0] : edgeS[1], r0 = Math.max(a - 3, es.tA + 0.3), r1 = Math.min(b + 3, es.tB - 0.3);     // (stage C: never past its own edge strip's run-out - on the bank's high side the strip meets the bank sooner)
      for (let t = r0; t < r1 - 0.2; t += 3) {
        const l = Math.min(2.6, r1 - t - 0.4);
        boxUT(side, top + 0.75, t, 0.32, 1.5, 0.32, "#4e3a28", { collide: false });
        if (l > 0.6) boxUT(side, top + 0.625, t + 0.35 + l / 2, 0.2, 1.25, l, "#7a5a3a", { tex: "plank" });
      }
      boxUT(side, top + 1.42, (r0 + r1) / 2 - 0.1, 0.36, 0.16, r1 - r0 - 0.2, "#5a4430", { tex: "plank", collide: false });
      // lanterns at both ends of the rails: a post down to the ground (or the deck) and a lamp head (the near-lamp light pool lights the crossing)
      for (const te of [r0 - 0.6, r1 + 0.6]) {
        const p = AT(side, te), g = heightAt0(p[0], p[1]);
        if (g < waterY + 0.3 || g > top + 0.6) continue;
        const y0 = Math.min(g, top) - 0.06;
        boxUT(side, (y0 + top + 2.9) / 2, te, 0.26, top + 2.9 - y0, 0.26, "#3a2c20", { collide: false });
        boxUT(side, top + 3.05, te, 0.5, 0.36, 0.5, "#ffe9a8", { collide: false });
        lampPts.push({ x: p[0], y: top + 3.05, z: p[1] });
      }
    }
    buildWaterMill(T, M);
    // the plots' retaining walls (dry stone) and the free pieces
    useDistrict("town:" + T.id);
    for (const w of M.walls) { const c = col[Math.floor(pr() * col.length)]; if (w.axis === 0) stoneBox(w.x, w.z, w.len, w.th, 0, w.h, c); else stoneBox(w.x, w.z, w.th, w.len, 0, w.h, c); }
    useDistrict("town:" + T.id);
    for (const q of M.pieces) {
      const c = q.kind === "boulder" ? col[Math.floor(pr() * col.length)] : shade(["#6b4a2e", "#7a5636", "#5e4128"][Math.floor(pr() * 3)], 1);
      if (q.kind === "woodpile") logPile(q, c, pr);
      else if (q.kind === "log") fallenLog(q, c);
      else boulder(q, c);
    }
    // the mill's own loot: a chest at the bridge's middle (the crossing is what the village is for)
    chest(NS ? ax + 1.0 : (a + b) / 2, top + 0.6, NS ? (a + b) / 2 : ax + 1.0, T.id);
  }
  /** a stacked pile of round logs (4 + 3 + 2 + 1, its long side along the piece's quarter turn), each bottom log on the ground under its own line, each upper one on the two logs under it; the cut
   *  ends pale. Colliders: two exact boxes (the lower two rows full depth, the upper two half depth), from 0.3 m into the lowest ground under the pile. */
  function logPile(q, c, pr) {
    const alongX = Math.abs(Math.cos(q.rot)) > 0.5, L = q.w, D = q.d, r = D / 8, ux = alongX ? 1 : 0, uz = alongX ? 0 : 1, vx = uz, vz = ux;
    const lineG = (o) => { let sum = 0; for (let k = 0; k <= 4; k++) { const t = (k / 4 - 0.5) * L * 0.9; sum += heightAt0(q.x + ux * t + vx * o, q.z + uz * t + vz * o); } return sum / 5; };
    let lo = Infinity;
    for (let k = 0; k <= 4; k++) for (let j = 0; j <= 2; j++) { const t = (k / 4 - 0.5) * L, o = (j / 2 - 0.5) * D, g = heightAt0(q.x + ux * t + vx * o, q.z + uz * t + vz * o); if (g < lo) lo = g; }
    const ys = [];
    let top = lo;
    for (let row = 0; row < 4; row++) {
      const n = 4 - row, cur = [];
      for (let i = 0; i < n; i++) {
        const o = (i - (n - 1) / 2) * 2 * r;
        const y = row === 0 ? lineG(o) + r - 0.07 : Math.max(ys[row - 1][i], ys[row - 1][i + 1]) + 2 * r * 0.866;
        cur.push(y);
        const ll = L * (0.9 + pr() * 0.1), sh = (pr() - 0.5) * 0.3;
        _gT.makeTranslation(q.x + ux * sh + vx * o, y, q.z + uz * sh + vz * o);
        _gR.makeRotationZ(Math.PI / 2);
        if (!alongX) _gR.premultiply(_gM.makeRotationY(Math.PI / 2));
        cylAt(_gT.multiply(_gR), r * 0.97, ll, 9, shade(c, 0.9 + pr() * 0.2), "plank", "#c9a46a");
        top = Math.max(top, y + r);
      }
      ys.push(cur);
    }
    const y2 = Math.max(...ys[1]) + r;                                         // the top of the second row
    boxColliders(q.x, (lo - 0.3 + y2) / 2, q.z, alongX ? L * 0.95 : D, y2 - lo + 0.3, alongX ? D : L * 0.95, 0);      // the two lower rows, the pile's full depth
    boxColliders(q.x, (lo - 0.3 + top) / 2, q.z, alongX ? L * 0.9 : 4 * r, top - lo + 0.3, alongX ? 4 * r : L * 0.9, 0);   // its core, as deep as the third row, from the ground to the top log (one box: cover as tall as the pile)
  }
  /** a fallen trunk: one round log lying on the ground along its yaw, pitched to the ground at its two ends; colliders = <= 1 m pieces along it, each at its own height */
  function fallenLog(q, c) {
    const L = q.w, r = Math.min(0.45, q.d / 2), ux = Math.cos(q.rot), uz = -Math.sin(q.rot);                     // (the yaw turns +x like rotateY: x' = x c, z' = -x s)
    const gA = heightAt0(q.x - ux * L * 0.45, q.z - uz * L * 0.45), gB = heightAt0(q.x + ux * L * 0.45, q.z + uz * L * 0.45), gM = heightAt0(q.x, q.z);
    const yA = gA + r - 0.12, yB = gB + r - 0.12, yM = Math.min((yA + yB) / 2, gM + r - 0.05);
    const pitch = Math.atan2(yB - yA, L * 0.9);
    _gT.makeTranslation(q.x, yM, q.z);
    _gR.makeRotationZ(-Math.PI / 2 + pitch).premultiply(_gM.makeRotationY(q.rot));
    cylAt(_gT.multiply(_gR), r, L, 10, c, "plank", "#c49c62");
    const n = Math.max(1, Math.ceil(L));
    for (let k = 0; k < n; k++) {
      const t = -L / 2 + (k + 0.5) * L / n, y = yM + Math.tan(pitch) * t;
      boxColliders(q.x + ux * t, y, q.z + uz * t, L / n, 2 * r * 0.92, 2 * r * 0.92, q.rot);
    }
  }
  /** a boulder: a faceted, flattened icosahedron the piece's size, sunk into the ground; the collider is the box inside its waist (0.8 of the footprint) */
  function boulder(q, c) {
    const [lo] = groundRange(q.x, q.z, q.w, q.d, q.rot), gc = heightAt0(q.x, q.z), base = Math.max(lo, gc - 0.4);
    const geo = new THREE.IcosahedronGeometry(1, 1), p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = 0.9 + 0.2 * (((Math.round(p.getX(i) * 31) * 7 + Math.round(p.getY(i) * 37) * 13 + Math.round(p.getZ(i) * 29) * 5) & 15) / 15); p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k); }   // (keyed by the vertex position: shared corners move together, the facets stay closed)
    geo.computeVertexNormals();
    const idx = []; for (let i = 0; i < p.count; i++) idx.push(i);
    geo.setIndex(idx);
    const ry = Math.max(q.h * 0.62, 0.6);
    geo.scale(q.w / 2 * 1.04, ry, q.d / 2 * 1.04); geo.rotateY(q.rot || 0); geo.translate(q.x, base + q.h - ry, q.z);
    const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * q.w / structTile * 2, uv.getY(i) * q.h / structTile * 2);
    pushGeo(c + "|block", geo);
    const yt = base + q.h * 0.92;
    const n0 = colliders.length;
    boxColliders(q.x, (lo - 0.35 + yt) / 2, q.z, q.w * 0.8, yt - lo + 0.35, q.d * 0.8, q.rot || 0);
    for (let i = n0; i < colliders.length; i++) colSurf.set(colliders[i], "stone");      // LC-52: a boulder is rock (the untagged default is timber)
  }
  /** The water mill beside the bridge (towngen's L.mill.wheel): a two-storey timber millhouse on a stone base that stands in the river's edge, a gable roof, an overshot wheel on its side wall
   *  (it TURNS: one mesh of its own, turned about its axle every frame within 320 m of the camera), the axle into the base, a flume on trestles from a stone sluice up the bank to the wheel's top.
   *  Frame: X = from the wheel to the house (the across-the-deck axis, away from the bridge), Z = X x up, `q` = metres inland from the water's edge (local z = zs q). Every part of the house and
   *  the flume that collides is an exact box (the frame is a quarter turn); the wheel collides as three stacked boxes round its disc. */
  function buildWaterMill(T, M) {
    const W0 = M.wheel;
    if (!W0) return;
    const NS = M.axis === 0, R = W0.r || 3.6, land = W0.land, sd = W0.side, u = W0.u;
    const hu = (t) => (NS ? heightAt0(u, t) : heightAt0(t, u));
    let te = W0.te;                                                                                     // the water's edge on the ground as built (the pads and the link road moved the banks a little)
    for (let k = 0; k < 8 && hu(te) < waterY + 0.2; k++) te += land;
    for (let k = 0; k < 8 && hu(te - land) >= waterY + 0.2; k++) te -= land;
    const o = NS ? [u, te] : [te, u];
    const Xw = new THREE.Vector3(NS ? sd : 0, 0, NS ? 0 : sd), Yw = new THREE.Vector3(0, 1, 0), Zw = new THREE.Vector3().crossVectors(Xw, Yw);
    const inl = NS ? [0, land] : [land, 0], zs = (Zw.x * inl[0] + Zw.z * inl[1]) >= 0 ? 1 : -1;
    const F = new THREE.Matrix4().makeBasis(Xw, Yw, Zw).setPosition(o[0], 0, o[1]);
    const WP = (lx, q) => [o[0] + Xw.x * lx + Zw.x * zs * q, o[1] + Xw.z * lx + Zw.z * zs * q];
    const G = (lx, q) => { const p = WP(lx, q); return heightAt0(p[0], p[1]); };
    const ext = (wx, dq) => [Math.abs(Xw.x) * wx + Math.abs(Zw.x) * dq, Math.abs(Xw.z) * wx + Math.abs(Zw.z) * dq];
    // an axis-aligned part in the frame: (lx, q) centre, wx along X, dq along q (exact in the world: the frame is a quarter turn); colOnly = the collider without a drawn box
    const part = (lx, y, q, wx, h, dq, color, opts) => { const p = WP(lx, q), e = ext(wx, dq); addBox(p[0], y, p[1], e[0], h, e[1], color, opts); };
    const colOnly = (lx, y, q, wx, h, dq) => { const p = WP(lx, q), e = ext(wx, dq); boxColliders(p[0], y, p[1], e[0], h, e[1], 0); };
    const at = (lx, y, q, rx) => { _gT.makeTranslation(lx, y, zs * q); if (rx) _gT.multiply(_gR.makeRotationX(rx)); return _gM.multiplyMatrices(F, _gT); };
    const NC = { collide: false };
    // the millhouse: X 1.2 .. 9.6, q -3 .. 7 (its river end on the stone base in the water)
    const HX = 5.4, HW = 8.4, HQ = 2, HD = 10;
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i <= 6; i++) for (let j = 0; j <= 8; j++) { const g = G(HX - HW / 2 + HW * i / 6, HQ - HD / 2 + HD * j / 8); if (g < lo) lo = g; if (g > hi) hi = g; }
    const fy = Math.max(hi + 0.25, waterY + 2.4), BH2 = 5.6, roofH = 3.1;
    part(HX, (lo - 0.35 + fy) / 2, HQ, HW + 0.4, fy - lo + 0.35, HD + 0.4, "#8a857a", { tex: "block" });                       // the stone base
    part(HX, fy + BH2 / 2, HQ, HW, BH2, HD, "#7a5636", { tex: "plank" });                                                     // the timber body (closed: the mill's machinery)
    for (const [px, pq] of [[HX - HW / 2, HQ - HD / 2], [HX + HW / 2, HQ - HD / 2], [HX - HW / 2, HQ + HD / 2], [HX + HW / 2, HQ + HD / 2]]) part(px, fy + BH2 / 2, pq, 0.4, BH2, 0.4, "#4a3626", NC);   // corner posts
    part(HX, fy + 2.85, HQ, HW + 0.12, 0.25, HD + 0.12, "#4a3626", NC);                                                        // the floor beam between the storeys
    for (const fl of [0, 1]) {
      const wy = fy + 1.6 + fl * 2.85;
      for (const qq of [-2.2, 1, 4.2]) part(HX + HW / 2 + 0.03, wy, HQ + qq - 1, 0.06, 1.2, 1.1, "#2f3d44", NC);              // the long side's windows (away from the wheel)
      for (const xx of [-2.4, 2.4]) { part(HX + xx, wy, HQ - HD / 2 - 0.03, 1.1, 1.2, 0.06, "#2f3d44", NC); if (fl) part(HX + xx, wy, HQ + HD / 2 + 0.03, 1.1, 1.2, 0.06, "#2f3d44", NC); }
    }
    part(HX, fy + 1.15, HQ + HD / 2 + 0.04, 1.6, 2.3, 0.08, "#3a2a1e", NC);                                                    // the door on the uphill end (painted: the mill is shut)
    part(HX, fy + 2.5, HQ + HD / 2 + 0.3, 2.4, 0.12, 0.6, "#6e2f26", NC);                                                      // its little canopy
    // the gable roof: ridge along q, 0.5 m eaves; colliders: 5 stacked boxes under the slopes
    pushGeo("#6e2f26|shingle", prismGeo(HW + 1.0, roofH, HD + 1.0).applyMatrix4(at(HX, fy + BH2, HQ)));
    { const c = WP(HX, HQ), ridgeX = Math.abs(Zw.x) > 0.5; gableColliders(c[0], c[1], HW + 1.0, HD + 1.0, ridgeX, fy + BH2, roofH, 5); }
    { const cy0 = fy + BH2 - 0.05, cy1 = fy + BH2 + roofH * 0.48 + 1.4; part(HX + 2.2, (cy0 + cy1) / 2, HQ + 2.6, 0.8, cy1 - cy0, 0.8, "#6f6a62", NC); }   // a chimney (from the top of the walls up through the roof)
    { const a2 = WP(HX - HW / 2, HQ - HD / 2), b2 = WP(HX + HW / 2, HQ + HD / 2); cityBld.push([Math.min(a2[0], b2[0]), Math.min(a2[1], b2[1]), Math.max(a2[0], b2[0]), Math.max(a2[1], b2[1])]); }
    // the wheel: centre over the water 2.2 m out from the edge, its bottom 0.9 m under the surface, 1.5 m wide; rims of 20 segments, 20 paddles, 8 spokes a rim, a hub (its own mesh: it turns)
    const qW = -2.2, hubY = waterY + R - 0.9, WG = [];
    for (const rx of [-0.75, 0.75]) {
      for (let i = 0; i < 20; i++) { const th = i * Math.PI * 2 / 20; _gT.makeTranslation(rx, hubY, zs * qW).multiply(_gR.makeRotationX(th)).multiply(_gM.makeTranslation(0, R, 0)); boxAt(new THREE.Matrix4().multiplyMatrices(F, _gT), 0.22, 0.34, 2 * Math.PI * R / 20 * 1.08, "#4f3b29", "plank", WG); }
      for (let k = 0; k < 4; k++) boxAt(at(rx, hubY, qW, k * Math.PI / 4), 0.18, 2 * R - 0.25, 0.18, "#6b5038", "plank", WG);
    }
    for (let i = 0; i < 20; i++) { const th = (i + 0.5) * Math.PI * 2 / 20; _gT.makeTranslation(0, hubY, zs * qW).multiply(_gR.makeRotationX(th)).multiply(_gM.makeTranslation(0, R - 0.42, 0)); boxAt(new THREE.Matrix4().multiplyMatrices(F, _gT), 1.56, 0.78, 0.1, "#5e4630", "plank", WG); }
    boxAt(at(0, hubY, qW), 1.9, 0.8, 0.8, "#3a2c20", "plank", WG);
    const piv = WP(0, qW);
    millWheels.push({ geos: WG, pivot: [piv[0], hubY, piv[1]], axis: [Xw.x, 0, Xw.z] });
    part(0.25, hubY, qW, 2.3, 0.36, 0.36, "#2e2620", NC);                                                                       // the axle (it does not turn: a round shaft reads the same)
    for (const [y0, y1, hw] of [[-0.92, -0.38, 0.62], [-0.38, 0.38, 0.95], [0.38, 0.92, 0.62]]) colOnly(0, hubY + R * (y0 + y1) / 2, qW, 1.6, R * (y1 - y0), 2 * R * hw);   // the disc
    { // the wheel pit: a masonry sill on the river bed under the wheel (0.15 m under its paddles) and a low wall on its open side, so the wheel turns in a stone race, not over bare mud
      let bed = Infinity; for (let i = 0; i <= 4; i++) for (const lx of [-1, 0, 1]) bed = Math.min(bed, G(lx, qW - R + i * R / 2));
      const sTop = hubY - R - 0.15;                                                                // (2 cm into the rim's lowest segment: the wheel rests in its race)
      if (sTop - bed > -0.2) part(0, (bed - 0.35 + sTop) / 2, qW, 2.2, sTop - bed + 0.35, 2 * R * 0.9, "#7d786d", { tex: "block", collide: false });
      const wTop = Math.max(waterY + 0.25, hubY - R + 1.2);
      let wbed = Infinity; for (let i = 0; i <= 4; i++) wbed = Math.min(wbed, G(-1.25, qW - R + i * R / 2));
      part(-1.25, (wbed - 0.35 + wTop) / 2, qW, 0.5, wTop - wbed + 0.35, 2 * R * 0.95, "#8a857a", { tex: "block" });
    }
    // the flume: a trough on trestles from q 15 (a stone sluice head up the bank) down to the wheel's top, falling 0.8 m, water in it; posts every 3 m from the bank (exact colliders)
    const fTop0 = hubY + R + 0.35, q0f = qW + 0.7, q1f = 15, nSeg = 7;
    for (let k = 0; k < nSeg; k++) {
      const qa = q0f + (q1f - q0f) * k / nSeg, qb = q0f + (q1f - q0f) * (k + 1) / nSeg, qm = (qa + qb) / 2, yb = fTop0 + 0.8 * (qm - q0f) / (q1f - q0f), L = qb - qa + 0.04;
      part(0, yb, qm, 1.1, 0.14, L, "#6b4a2e", { tex: "plank" });
      for (const sx of [-0.5, 0.5]) part(sx, yb + 0.33, qm, 0.1, 0.52, L, "#5e4128", { tex: "plank" });
      part(0, yb + 0.2, qm, 0.88, 0.06, L, "#5f97b3", NC);
    }
    for (let q = 1; q <= 14.01; q += 3) {
      const yb = fTop0 + 0.8 * (q - q0f) / (q1f - q0f) - 0.07;
      for (const sx of [-0.5, 0.5]) { const g = G(sx, q) - 0.06; if (yb - g > 0.3) part(sx, (g + yb) / 2, q, 0.24, yb - g, 0.24, "#4e3a28"); }
      part(0, yb - 0.08, q, 1.3, 0.16, 0.2, "#4e3a28", NC);
    }
    part(0.86, fTop0 - 0.07, 0, 0.8, 0.16, 0.3, "#4e3a28", NC);                                                                  // a bracket from the trough to the house wall
    { const g = Math.min(G(0, 15.8), G(0.9, 15.8), G(-0.9, 15.8)) - 0.35, yt = fTop0 + 0.8 + 0.6; part(0, (g + yt) / 2, 15.9, 2.0, yt - g, 1.8, "#8a857a", { tex: "block" }); }
  }
  // the docks: a stilt house on a deck stands over ground the navigation grid reads as terrain only where a walker could stand (shallower than 1.08 m) and not under a deck (a floor 0.9 m over
  // the sand leaves no head room). A building tile (the roof + 2 m) is baked on its own and its flood fill starts from the terrain nodes IN it: a tile with none keeps its floors; a tile with
  // some seeds from them - and if the deck stands more than a step (0.55 m) over every one of them (a sand flat at 0.1 - 0.3 m under a deck at 0.9, or only wading nodes round it) the deck
  // is pruned as an island and the rooms on it are unreachable for a bot. So under each platform house: a seabed that is mostly wading (no dry ground outside the decks) is dug to 2.6 m under
  // the surface (the tile then holds no terrain at all), and ground that is dry is levelled at waterY + 0.5 (a 0.4 m step up to the deck: the sand seeds the flood and the deck is reached).
  // The flat 5 m round the house is a pad; its edge slopes away.
  function registerDocks(T) {
    const decks = T.docks.decks.map((dk) => dk.rect);
    const onDeck = (x, z) => { for (const r of decks) if (x > r[0] - 0.6 && x < r[2] + 0.6 && z > r[1] - 0.6 && z < r[3] + 0.6) return true; return false; };
    for (const p of T.parcels) {
      const b = p.building;
      if (!b.deck) continue;
      const a = b.aabb;
      let dry = 0, shallow = 0;
      for (let x = a[0] - 3.0; x <= a[2] + 3.0; x += 0.75) for (let z = a[1] - 3.0; z <= a[3] + 3.0; z += 0.75) {
        if (onDeck(x, z)) continue;
        const h = heightAt0(x, z);
        if (h >= waterY) dry++; else if (h >= waterY - 1.5) shallow++;
      }
      if (dry + shallow === 0) continue;
      const lvlWant = dry > 0 ? waterY + 0.5 : waterY - 2.6, op = field.overlapPad(a[0] - 5, a[2] + 5, a[1] - 5, a[3] + 5);
      if (op !== null && Math.abs(op.pad.h - lvlWant) > 0.3) continue;                          // (a pad of another level is already there - a town's plateau beside the landing: joining it would bury the deck)
      groundPad((a[0] + a[2]) / 2, (a[1] + a[3]) / 2, (a[2] - a[0]) / 2 + 5, (a[3] - a[1]) / 2 + 5, { gen: "dockbed", level: dry > 0 ? waterY + 0.5 : waterY - 2.6 });
    }
  }
  /** a row of palms (resort) / pines (lodge) along the streets of a grid town: every 64 m, alternating sides, 7.4 m from the centreline (on the sidewalk's outer edge), never within 16 m of a
   *  junction or on a building / lot rectangle; the instanced tree with its trunk collider, like the pocket parks'. Savanna keeps its bare streets (its world is untouched). */
  function streetTrees(T) {
    const N = T.roads.nodes, tr = TG_subRng(T.id, "streettrees");
    let k = 0;
    for (const e of T.roads.edges) {
      const A = N[e.a], B = N[e.b], ux = e.axis === "x" ? Math.sign(B.x - A.x) : 0, uz = e.axis === "z" ? Math.sign(B.z - A.z) : 0;
      for (let t = 20 + tr() * 10; t <= e.len - 20; t += (mapId === "isla_viva" ? 42 : 52)) {          // (stage B: every 42 m on the resort - a palm-lined promenade - and 52 m in the lodge village: the far palms / pines are the coarse LOD copy now, was 76 / 64 m)
        const side = (k++ % 2) ? 1 : -1, off = 7.4 + (tr() - 0.5) * 0.8, sc = 0.8 + tr() * 0.35, ry = tr() * Math.PI * 2;
        const x = A.x + ux * t + (-uz) * side * off, z = A.z + uz * t + ux * side * off;
        if (inRects(cityBld, x, z, 3.0) || inRects(cityDecks, x, z, 2.0) || heightAt0(x, z) < waterY + 0.6) continue;
        props[cityTree].push({ x, y: heightAt0(x, z), z, s: sc, ry, street: true });      // (street: drawn by the map-wide mesh, never a near-field shadow caster - see the casters below)
      }
    }
  }
  function registerCityExtras() {
    for (const T of city.lay.towns) {
      if (T.kind === "docks" && T.docks) registerDocks(T);
      if (T.kind === "crater" && T.crater) registerCrater(T);
      else if (T.kind === "mill" && T.mill) registerMill(T);
    }
  }

  // ── WAVE 8 (stage B, lane I1): the furnished houses ────────────────────────────────────────────────────────────────────────────────────────────────────────────
  // Every enterable building of a town / compound parcel (house, shop, hall, shed, barn, mid-rise, tower; the crater village's ruins and the docks' stilt houses too) is ONE
  // housegen.js house: walls, floors, stairs, roofs, glass, furniture and every collider come from its data (generate at y 0 -> the pad under everything it stands on ->
  // translateY onto the pad). Drawing:
  //  - the OUTSIDE of the structure (every face with open air in front of it: facades, roofs, trim, porches) goes into the district's sink as pre-coloured geometry
  //    ("vc|<kind>": the struct textures, no new material and no new draw call - the district's mix mesh, which casts the shadows);
  //  - the INSIDE (the faces that look into the house: room walls, floors, ceilings, stair steps, door leaves, lamp panels) and the furniture (authored pieces + the
  //    Kenney kit GLBs baked in, see buildHouseFurniture) go into ONE mesh per 32 m chunk with the same mix material (textured, the same program), drawn within
  //    HG_FURN_DIST of the camera, no shadow pass. The inside is darkened by HG_INDOOR (the hemisphere light and the IBL are not occluded indoors: without the term
  //    a room under a roof is as bright as the street in the shade); lamp panels keep their colour;
  //  - the glass panes of every house: ONE transparent mesh for the whole map (one draw call, no collider: the cover rule - bullets and eyes pass, bodies do not),
  //    clear near the camera and turning to dark sky-lit glass with distance (beyond the inside's 60 m an empty house would otherwise show through its windows).
  // Colliders: collidersOf(house) in its fixed order (structure boxes, ramps - the stairs AND the pitched roofs' planks, see house.roofRamps -, furniture), nothing else.
  // Loot: housegen's points reach loot.js as map.houses (lane I3's per-room pass): no house point is added to map.lootPoints here.
  // DETERMINISM: generate() is a pure function of the parcel (towngen's record + the map seed); nothing here draws from the shared `rng`.
  const houses = [];                 // map.houses: the housegen records as built, in build order (+ town, parcel, district, chunk, index, cols, roofRamps, leafCols)
  // (Wave 9, LC-91, contract C1) map.doors: every LEAFED door of every furnished house, in build order -
  //   { id (housegen door id), house (index into map.houses), kind front | back | interior, x, y, z, axis, nx, nz (the door record's), open (now), start (the
  //     start state: open?), leaves: [{ cClosed, cOpen (its two slab colliders), inst (its BatchedMesh instance, -1 until drawn), L (housegen's leaf record) }],
  //     t0 (when the last swing began, the door clock), cool (when it last toggled), k (drawn swing: 0 shut .. 1 open), pend (open slabs waiting for a clear swing) }
  // The START state is (W.SIM.DOOR_START || all open)[kind] (C1: the geometry lane ships no DOOR_START - every door starts open, today's walkability; the bot-side
  // lane adds { front: "closed", back: "closed", interior: "open" } to sim/royale.js). Seeded world output: every client derives the same doors and start.
  const mapDoors = [];
  // (W9 R1A 1b) K is the sim constants object every module reads (bots.js `K = W.SIM`; FFG.sim.Royale before W.SIM is set): C1's `K.DOOR_START`, read ONCE
  // per map build. Only the two words count: a kind K.DOOR_START leaves out, or names with anything but "closed" / "open", starts open (the fallback), so a
  // half-written table can never shut a door by accident. The bot-side lane (R2A) exports DOOR_START on the sim api object (sim/royale.js `api`).
  const DOOR_START_ALL_OPEN = Object.freeze({ front: "open", back: "open", interior: "open" });
  const DOOR_K = W.SIM || (globalThis.FFG && globalThis.FFG.sim && globalThis.FFG.sim.Royale) || null;
  const DOOR_START = (DOOR_K && DOOR_K.DOOR_START && typeof DOOR_K.DOOR_START === "object") ? DOOR_K.DOOR_START : DOOR_START_ALL_OPEN;
  const doorStartOf = (kind) => DOOR_START[kind] !== "closed";        // true = starts open
  // -- the doors at run time (C1). setDoor(i, open, byId, t) -> true | "blocked" | "cool" (false: no such door):
  //   OPEN: the closed slabs die at once (no body is ever pushed by a moving leaf); each open slab comes alive on the first tick no live actor's capsule overlaps
  //         it (no time limit; the leaf DRAWS open regardless - industry ref: PUBG doors never trap a player);
  //   CLOSE: refused while a live actor's capsule overlaps a closed slab grown by DOOR_CLOSE_PAD (returns "blocked", emits "doorBlocked" (i, byId)); else the
  //         open slabs die and the closed ones live at once;
  //   a door toggles at most once per DOOR_COOL_S ("cool"); every toggle emits W.events "doorChanged" (i, open, byId) - audio, HUD and bots listen.
  //   t: the caller's time in seconds; the doors run on their own clock (the kernel's update dt) and a t ahead of it moves it on (a gate stepping no frames).
  // doorNear(x, y, z, r) -> the nearest door (its opening's middle) within r on the same storey (|y - door.y| < 1.2), else -1; doorAt(collider) -> c.door;
  // doorStates() -> Uint8Array, 1 bit per door (set = differs from its start state); applyDoorStates(bits) puts every door in that state at once (join / rejoin).
  const DOOR_SWING_S = 0.28, DOOR_COOL_S = 0.3, DOOR_CLOSE_PAD = 0.05, DOOR_FAR_EXT = 150;
  let doorClock = 0, doorDraw = null, doorTicking = false, doorHash = null, doorLodT = 9;
  const doorSwinging = new Set(), doorPending = new Set();
  const doorEmit = (name, a, b, c) => { try { if (W.events && typeof W.events.emit === "function") W.events.emit(name, a, b, c); } catch (e) { /* a listener's problem */ } };
  function doorCapsuleIn(c, pad) {                       // a live actor's capsule (PLAYERK radius / height) overlaps collider c grown by pad
    const L = W.actors;
    if (!L || !L.length) return false;
    const PK = W.SIM && W.SIM.PLAYERK, R = (PK && PK.radius) || 0.45, Hh = (PK && PK.height) || 1.8;
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (!a || a.alive === false || !a.pos) continue;
      const px = a.pos.x, py = a.pos.y, pz = a.pos.z;
      if (py + Hh <= c.minY - pad || py >= c.maxY + pad) continue;
      const ex = px < c.minX - pad ? c.minX - pad - px : px > c.maxX + pad ? px - c.maxX - pad : 0, ez = pz < c.minZ - pad ? c.minZ - pad - pz : pz > c.maxZ + pad ? pz - c.maxZ - pad : 0;
      if (ex * ex + ez * ez < R * R) return true;
    }
    return false;
  }
  function doorOpenSlabs(D, i) {                         // bring the open slabs alive where no capsule stands in them; the rest wait (doorPending)
    let wait = false;
    for (const lf of D.leaves) { if (!lf.cOpen.dead) continue; if (doorCapsuleIn(lf.cOpen, 0)) wait = true; else lf.cOpen.dead = false; }
    D.pend = wait;
    if (wait) doorPending.add(i); else doorPending.delete(i);
  }
  function setDoor(i, open, byId, t) {
    const D = mapDoors[i];
    if (!D) return false;
    open = !!open;
    if (typeof t === "number" && t > doorClock) doorClock = t;
    if (D.open === open) return true;
    if (doorClock - D.cool < DOOR_COOL_S) return "cool";
    if (!open) {
      for (const lf of D.leaves) if (doorCapsuleIn(lf.cClosed, DOOR_CLOSE_PAD)) { doorEmit("doorBlocked", i, byId); return "blocked"; }
      for (const lf of D.leaves) { lf.cOpen.dead = true; lf.cClosed.dead = false; }
      D.pend = false; doorPending.delete(i);
    } else {
      for (const lf of D.leaves) lf.cClosed.dead = true;
      doorOpenSlabs(D, i);
    }
    D.open = open; D.t0 = doorClock; D.cool = doorClock;
    doorSwinging.add(i);
    if (doorDraw) doorDraw.pose(D);
    doorEmit("doorChanged", i, open, byId);
    return true;
  }
  function doorNear(x, y, z, r) {
    if (!mapDoors.length) return -1;
    if (!doorHash) { doorHash = new Map(); mapDoors.forEach((D, i) => { const k = Math.floor(D.x / 8) * 65536 + Math.floor(D.z / 8); let l = doorHash.get(k); if (!l) { l = []; doorHash.set(k, l); } l.push(i); }); }
    let best = -1, bd = r * r;
    for (let gx = Math.floor((x - r) / 8); gx <= Math.floor((x + r) / 8); gx++) for (let gz = Math.floor((z - r) / 8); gz <= Math.floor((z + r) / 8); gz++) {
      const l = doorHash.get(gx * 65536 + gz);
      if (l) for (const i of l) { const D = mapDoors[i]; if (Math.abs(y - D.y) >= 1.2) continue; const d2 = (D.x - x) * (D.x - x) + (D.z - z) * (D.z - z); if (d2 <= bd) { bd = d2; best = i; } }
    }
    return best;
  }
  const doorAt = (c) => (c && c.door >= 0 ? c.door : -1);
  function doorStates() {
    const b = new Uint8Array((mapDoors.length + 7) >> 3);
    for (let i = 0; i < mapDoors.length; i++) if (mapDoors[i].open !== mapDoors[i].start) b[i >> 3] |= 1 << (i & 7);
    return b;
  }
  function applyDoorStates(bits) {
    for (let i = 0; i < mapDoors.length; i++) {
      const D = mapDoors[i], flip = bits && ((bits[i >> 3] >> (i & 7)) & 1), want = flip ? !D.start : D.start;
      if (want === D.open) continue;
      if (want) { for (const lf of D.leaves) lf.cClosed.dead = true; doorOpenSlabs(D, i); }
      else { for (const lf of D.leaves) { lf.cOpen.dead = true; lf.cClosed.dead = false; } D.pend = false; doorPending.delete(i); }
      D.open = want; D.k = want ? 1 : 0; D.t0 = -1e9; doorSwinging.delete(i);
      if (doorDraw) doorDraw.pose(D);
    }
  }
  function doorUpdate(dt) {
    doorClock += dt > 0 ? dt : 0;
    if (doorPending.size) for (const i of [...doorPending]) doorOpenSlabs(mapDoors[i], i);
    if (doorSwinging.size) for (const i of [...doorSwinging]) {
      const D = mapDoors[i], u = Math.min(1, (doorClock - D.t0) / DOOR_SWING_S), e = 1 - (1 - u) * (1 - u);     // (ease-out)
      D.k = D.open ? e : 1 - e;
      if (doorDraw) doorDraw.pose(D);
      if (u >= 1) doorSwinging.delete(i);
    }
    if (doorDraw && (doorLodT += dt) >= 0.25) { doorLodT = 0; doorDraw.lod(); }
  }
  const hgChunks = new Map();        // inside / furniture chunk key -> { key, x0, z0, x1, z1, y0, y1, pos, nor, uv, col, tki, idx, kit: [{ type, x, y, z, rot, min, max }] }
  const hgGlass = { pos: [], nor: [], col: [], idx: [] };
  // housegen palette material -> the struct texture kind its faces wear (district merge: s / plank / stucco share the mix mesh; no metal mesh)
  const HG_COLSURF = { brick: "stone", stone: "stone", roof: "stone", roof_flat: "concrete", floor_tile: "concrete", floor_concrete: "concrete", lamp: "concrete", sheet: "metal", metal: "metal",
    glass: "concrete", plaster: "concrete", stucco: "concrete", fabric: "concrete", ceramic: "concrete", plank: "wood", plank_in: "wood", floor_wood: "wood", wood: "wood" };   // LC-52 (surfaceAt)
  // a pitched "roof" is clay tile (stone) unless its tint is a DARK warm brown: the timber lodges' and cabins' shingles (wood)
  const _hgC = new THREE.Color();
  function hgSurf(pe) {
    if (!pe) return "concrete";
    if (pe.mat === "roof") { try { _hgC.set(pe.color); } catch (e) { return "stone"; } if (Math.max(_hgC.r, _hgC.g, _hgC.b) < 0.2 && _hgC.r >= _hgC.g && _hgC.g >= _hgC.b) return "wood"; }
    return HG_COLSURF[pe.mat] || "concrete";
  }
  const HG_MAT_KIND = { brick: "s", stone: "s", roof: "s", roof_flat: "s", floor_tile: "s", floor_concrete: "s", lamp: "s", sheet: "s", metal: "s", glass: "s",
    plaster: "stucco", stucco: "stucco", fabric: "stucco", ceramic: "stucco", plank: "plank", plank_in: "plank", floor_wood: "plank", wood: "plank" };
  // the indoor ambient term: interior faces and furniture take this share of their colour (lamp panels keep theirs). Deepwood's forest light is darker than the
  // other maps' and its lodges are timber inside: at 0.8 a third of a lodge room's pixels read near-black from its doorway (interiorcheck light: dark share 0.31-0.36)
  // W10 R2A (desktop medium+): the hemisphere fill is x0.75 outside, and indoors that fill is most of the light - the rooms are lifted back (gate: interiors >= 0.9x)
  const HG_INDOOR = (mapId === "deepwood" ? 0.95 : 0.8) * (W10V ? (K.w10Indoor || W10_INDOOR) : 1);   // (per map: K.w10Indoor)
  // (W10 R3A, audit 6 "tinted ceilings") the inside ceiling faces (keyed "plaster|ceil" by meshData's finish, desktop medium and up only) take this on top of
  // HG_INDOOR: lit from below by the hemisphere's ground colour, the white plaster read grey-beige
  const HG_CEIL = 1.18;
  const HG_TKI = { s: 0, plank: 1, stucco: 2, art: 3 };   // dualStructMaterial's texture index per struct kind (furniture wears the near-flat stucco grain unless it is wood); art: W10 R3A fix5, the pictures (W10V only)
  const HG_FURN_CELL = 32, HG_FURN_DIST = TIER_Q.furnD;    // (60 m; high 70, ULTRA 95)
  const _hgc = new THREE.Color(), hgColCache = new Map();
  const hgCol = (hex) => { let v = hgColCache.get(hex); if (!v) { _hgc.set(hex); v = [_hgc.r, _hgc.g, _hgc.b]; hgColCache.set(hex, v); } return v; };
  const hgStack = () => new Error().stack;
  // is (x, z) inside a furnished house's walls (its outer faces, minus an L plan's cut)? The ground decals and the road ribbons drawn there would lie OVER the house's
  // floor (5 cm over its pad; a ribbon is 6 cm over the ground, a decal 10 cm): they are not drawn inside a house. Hash built on the first call (the houses are done by then).
  let hgUH = null;
  const HG_QC = [1, 0, -1, 0], HG_QS = [0, 1, 0, -1];
  function underHouse(x, z) {
    if (!houses.length) return false;
    if (!hgUH) {
      hgUH = new Map();
      for (const H of houses) { const a = H.aabb; for (let i = Math.floor(a.min[0] / 16); i <= Math.floor(a.max[0] / 16); i++) for (let j = Math.floor(a.min[2] / 16); j <= Math.floor(a.max[2] / 16); j++) { const k = i * 4096 + j; if (!hgUH.has(k)) hgUH.set(k, []); hgUH.get(k).push(H); } }
    }
    const l = hgUH.get(Math.floor(x / 16) * 4096 + Math.floor(z / 16));
    if (l) for (const H of l) {
      const dx = x - H.cx, dz = z - H.cz, c = HG_QC[H.turn], sn = HG_QS[H.turn], u = dx * c - dz * sn, v = dx * sn + dz * c, hw = H.W / 2 + 0.12, hd = H.D / 2 + 0.12;
      if (u <= -hw || u >= hw || v <= -hd || v >= hd) continue;
      if (H.cut) { const cu0 = -H.W / 2 + H.cut[0] * H.U, cv0 = -H.D / 2 + H.cut[1] * H.U, cu1 = -H.W / 2 + H.cut[2] * H.U, cv1 = -H.D / 2 + H.cut[3] * H.U; if (u > cu0 + 0.12 && u < cu1 - 0.12 && v > cv0 + 0.12 && v < cv1 - 0.12) continue; }
      return true;
    }
    return false;
  }   // (the placement census reads the generator's name from the frame under this one: "hgHouse")
  /** The shared-`rng` draws the live generators (house() / towerTurn() / ruinHouse() and house()'s upper floor) made for this building - their loot rolls - made
   *  again and thrown away: the furnished house's loot comes from its own stream (loot.js), and with these draws everything the shared stream places after the
   *  towns (props, landmarks, portals, wild loot) is what the live build placed. Same branches and probabilities as the live code below. */
  function legacyRolls(T, b, isCmp, core, sr, PAL, roofC) {
    if (b.gen === "tower") {
      const base = core ? SAV.tower.core : SAV.tower.town;
      for (let f = 0; f < b.floors; f++) if (rng() < base.loot) { rng(); rng(); }          // a floor item per storey (+ its x / z jitter)
      rng(); rng();                                                                         // the roof chest, the ground-floor item
      return;
    }
    const lt = isCmp ? (b.use === "shed" ? SAV.loot.cmpShed : SAV.loot.cmpHouse) : (SAV.loot[b.use] || SAV.loot.house);
    if (mapId !== "ashgrid" && T.kind !== "crater" && !b.deck && themedStyle(b, sr, PAL, roofC, b.floorH || 3.4).storeys === 2) rng();   // the upper floor's item
    rng();                                                                                  // the floor item
    if (rng() < lt[1]) { rng(); rng(); }                                                    // the chest (+ its jitter)
  }
  // (Wave 8 fix round, lane K1) the other buildings round a parcel (every town / compound building's layout footprint, + 0.3 m): housegen opens no street / back
  // door onto one closer than its DOOR_OUT (verify_b: 11 Savanna downtown back doors faced a tower wall 1-3 m across an alley - a door nobody can approach)
  let hgNearAll = null;
  function hgNear(b) {
    if (!hgNearAll) { hgNearAll = []; for (const T of city.lay.towns.concat(city.lay.compounds)) for (const q of T.parcels) if (q.building && q.building.aabb) hgNearAll.push(q.building.aabb); }
    const a = b.aabb, M = 6, out = [];
    if (!a) return out;
    for (const r of hgNearAll) { if (r === a || r[2] < a[0] - M || r[0] > a[2] + M || r[3] < a[1] - M || r[1] > a[3] + M) continue; out.push([r[0] - 0.3, r[1] - 0.3, r[2] + 0.3, r[3] + 0.3]); }
    return out;
  }
  /** (Wave 9, LC-91) a house's leafed doors -> map.doors; its leaf slabs (from collider lc0 on: closed, open per leaf) get door = the map index and the start
   *  state; its nav links through a leafed door gain doorIdx (the bots lane's door links). */
  function registerDoors(H, lc0) {
    let k = lc0, D = null;
    const idx = new Map();
    for (const L of H.doorLeaves) {
      const cC = colliders[k++], cO = colliders[k++];
      if (!D || D.id !== L.door) {
        const d = H.doors.find((q) => q.id === L.door) || {};
        const st = doorStartOf(L.kind);
        D = { id: L.door, house: H.index, kind: L.kind, x: d.x, y: L.y, z: d.z, axis: d.axis, nx: d.nx, nz: d.nz, open: st, start: st, leaves: [], t0: -1e9, cool: -1e9, k: st ? 1 : 0, pend: false };
        idx.set(L.door, mapDoors.length);
        mapDoors.push(D);
      }
      const di = mapDoors.length - 1;
      cC.door = di; cO.door = di;                         // (collidersOf set the house-local ordinal and dslab 1 / 2)
      cC.dead = D.open; cO.dead = !D.open;
      D.leaves.push({ cClosed: cC, cOpen: cO, inst: -1, L });
    }
    for (const l of H.nav.links) if (l.door != null && idx.has(l.door)) l.doorIdx = idx.get(l.door);
    if (!doorTicking && mapDoors.length) { doorTicking = true; trackUpdater(doorUpdate); }
  }
  /** (Wave 9, LC-91) the door leaves, drawn: ONE BatchedMesh "houses:doors@all" (one multi-draw call, + one in the depth pass on medium and up: a shut door shades
   *  the room it closes), the insides' material (dualStructMaterial: the batched program already exists - no new program). One model per (wood colour, hand,
   *  indoor shade) - a hand is the leaf's side of the pivot, see housegen LEAF_PIVOT -, baked vertex colours (setColorAt would add a USE_BATCHING_COLOR variant),
   *  48 triangles: the 4 cm slab, a raised panel each side, a lever handle each side. Instance = leaf: rotated about its pivot by (q0 + swing * k) quarter turns
   *  (k: 0 shut .. 1 open, eased over DOOR_SWING_S); shown within DOOR_FAR_EXT (150 m: a shut front door is part of the street) for exterior doors, within the
   *  furniture distance (TIER_Q.furnD) for interior ones, checked 4 times a second. */
  function buildDoorLeaves(mat, parent, meshes) {
    if (!mapDoors.length) return;
    const PV = (city && city.HG && city.HG.LEAF_PIVOT) || { x0: 0.05, z0: 0.05 };
    const geoKey = new Map(), geos = [];
    const n8 = (x) => (x >= 1 ? 127 : x <= -1 ? -127 : Math.round(x * 127)), c8 = (x) => (x >= 1 ? 255 : x <= 0 ? 0 : Math.round(x * 255));
    const model = (rgb, hand, ks, w, h, t) => {
      const P = [], N = [], CO = [], UV = [], TK = [], ID = [];
      // a box's faces (skip: bit k = face k not drawn, faces +x -x +y -y +z -z)
      const box = (x0, x1, y0, y1, z0, z1, col, tk, skip) => {
        const F = [[[1, 0, 0], [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]], [[-1, 0, 0], [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]],
          [[0, 1, 0], [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]], [[0, -1, 0], [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]],
          [[0, 0, 1], [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]]], [[0, 0, -1], [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]]];
        F.forEach(([n, q], fi) => {
          if (skip & (1 << fi)) return;
          const base = P.length / 3;
          for (const v of q) {
            P.push(v[0], v[1], v[2]); N.push(n8(n[0]), n8(n[1]), n8(n[2])); CO.push(c8(col[0] * ks), c8(col[1] * ks), c8(col[2] * ks)); TK.push(BLDV ? (tk ? 11 : 15) : tk);
            if (n[1]) UV.push(v[0] / 1.6, v[2] / 1.6); else if (n[0]) UV.push(v[2] / 1.6, v[1] / 1.6); else UV.push(v[0] / 1.6, v[1] / 1.6);
          }
          ID.push(base, base + 1, base + 2, base, base + 2, base + 3);
        });
      };
      const x0 = PV.x0, x1 = PV.x0 + w, zc = hand * (PV.z0 + t / 2), za = zc - t / 2, zb = zc + t / 2;
      const pan = [rgb[0] * 0.82, rgb[1] * 0.82, rgb[2] * 0.82], hd = [0.11, 0.11, 0.11];
      box(x0, x1, 0, h, za, zb, rgb, 1, 0);                                                     // the slab: 12
      box(x0 + 0.14, x1 - 0.24, 0.18, h - 0.3, zb, zb + 0.01, pan, 1, 1 << 5);                   // raised panels, 1 cm proud: 10 + 10
      box(x0 + 0.14, x1 - 0.24, 0.18, h - 0.3, za - 0.01, za, pan, 1, 1 << 4);
      box(x1 - 0.2, x1 - 0.07, 0.98, 1.03, zb, zb + 0.05, hd, 0, (1 << 5) | (1 << 3));          // lever handles: 8 + 8
      box(x1 - 0.2, x1 - 0.07, 0.98, 1.03, za - 0.05, za, hd, 0, (1 << 4) | (1 << 3));
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(new Float32Array(P), 3));
      g.setAttribute("normal", new THREE.BufferAttribute(new Int8Array(N), 3, true));
      g.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(CO), 3, true));
      g.setAttribute("uv", new THREE.BufferAttribute(new Float32Array(UV), 2));
      g.setAttribute("tki", new THREE.BufferAttribute(new Uint8Array(TK), 1));
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(ID), 1));
      return g;
    };
    const jobs = [];
    for (const D of mapDoors) for (const lf of D.leaves) {
      const L = lf.L, H = houses[D.house], pe = H && H.palette[L.pal], hex = pe ? pe.color : 0x8a5a3a, indoor = D.kind === "interior", hand = L.swing;
      const key = hex + "|" + hand + "|" + (indoor ? 1 : 0) + "|" + L.w + "|" + L.h;
      if (!geoKey.has(key)) { geoKey.set(key, geos.length); geos.push(model(hgCol(hex), hand, indoor ? HG_INDOOR : 1, L.w, L.h, L.t)); }
      jobs.push([D, lf, geoKey.get(key)]);
    }
    let nv = 0, ni = 0;
    for (const g of geos) { nv += g.attributes.position.count; ni += g.index.count; }
    const bm = new THREE.BatchedMesh(jobs.length, nv, ni, mat);
    bm.name = "houses:doors@all"; bm.castShadow = TIER !== "low"; bm.receiveShadow = true; bm.sortObjects = false;
    bm.userData.lcPart = "door";
    const gid = geos.map((g) => bm.addGeometry(g));
    const _m = new THREE.Matrix4();
    const pose = (D) => {
      for (const lf of D.leaves) {
        if (lf.inst < 0) continue;
        const L = lf.L, yaw = (L.q0 + L.swing * D.k) * Math.PI / 2;
        _m.makeRotationY(yaw); _m.setPosition(L.pivot[0], L.y, L.pivot[1]);
        bm.setMatrixAt(lf.inst, _m);
      }
    };
    for (const [, lf, gi] of jobs) { lf.inst = bm.addInstance(gid[gi]); bm.setVisibleAt(lf.inst, false); }
    for (const D of mapDoors) { D._vis = false; pose(D); }
    const lod = () => {
      const cam = W.camera; if (!cam) return;
      const px = cam.position.x, py = cam.position.y, pz = cam.position.z, dIn = HG_FURN_DIST * HG_FURN_DIST, dEx = DOOR_FAR_EXT * DOOR_FAR_EXT;
      for (const D of mapDoors) {
        const on = (D.x - px) * (D.x - px) + (D.y - py) * (D.y - py) + (D.z - pz) * (D.z - pz) <= (D.kind === "interior" ? dIn : dEx);
        if (on !== D._vis) { D._vis = on; for (const lf of D.leaves) if (lf.inst >= 0) bm.setVisibleAt(lf.inst, on); }
      }
    };
    bm.computeBoundingBox(); bm.computeBoundingSphere();
    parent.add(bm); meshes.push(bm);
    doorDraw = { bm, pose, lod, geometries: geos.length, instances: jobs.length };
    for (const g of geos) g.dispose();                   // (copied into the batch)
  }
  /** One parcel building -> one furnished house. Returns { H, look, roofTop }. */
  function hgHouse(T, p, b, did, wallC, roofC) {
    const HG = city.HG;
    const use = p.use && HG.USES.indexOf(p.use) >= 0 ? p.use : (b.use && HG.USES.indexOf(b.use) >= 0 ? b.use : "house");
    const theme = T.theme || (mapId === "isla_viva" ? "resort" : mapId === "deepwood" ? "lodge" : "city");
    const par = { id: T.id + "@" + p.id, cx: b.cx, cz: b.cz, y: 0, w: b.w, d: b.d, turn: b.turn, theme, storeys: Math.max(1, b.floors || 1), seed: seed >>> 0, use, fh: b.floorH, near: hgNear(b),
      core: T.kind === "core" };     // (W10 R3A: a downtown core's homes keep flat roofs, no porch)
    // Savanna's towns keep their block palettes (cityPalette: a block's two wall colours and two roof colours, the colours the live towns wear): the city theme's own
    // colours are brick reds and plasters only
    if (mapId === "ashgrid" && theme === "city" && wallC && roofC) { par.facadeColor = parseInt(wallC.slice(1), 16); par.roofColor = parseInt(roofC.slice(1), 16); }
    const H0 = HG.generate(par);
    // the pad: the old roof-deck rectangle (the parcel + 0.4 m) and everything the house stands on the ground with (walls, porch decks, stoops, steps)
    const rc = Math.abs(Math.cos(b.rot || 0)), rs = Math.abs(Math.sin(b.rot || 0));
    const ohx = (rc * (b.w + 0.7) + rs * (b.d + 0.7)) / 2 + 0.05, ohz = (rs * (b.w + 0.7) + rc * (b.d + 0.7)) / 2 + 0.05;
    let x0 = b.cx - ohx, x1 = b.cx + ohx, z0 = b.cz - ohz, z1 = b.cz + ohz;
    for (const bx of H0.boxes) {
      if (bx.min[1] > 0.6 || bx.p === "glass" || bx.p === "deco" || bx.p === "skin" || bx.p === "furn") continue;
      if (bx.min[0] - 0.05 < x0) x0 = bx.min[0] - 0.05;
      if (bx.max[0] + 0.05 > x1) x1 = bx.max[0] + 0.05;
      if (bx.min[2] - 0.05 < z0) z0 = bx.min[2] - 0.05;
      if (bx.max[2] + 0.05 > z1) z1 = bx.max[2] + 0.05;
    }
    const y = b.deck && b.y0 != null ? b.y0 : groundPad((x0 + x1) / 2, (z0 + z1) / 2, (x1 - x0) / 2, (z1 - z0) / 2, { gen: "house" });
    const H = HG.translateY(H0, y);
    // the inside / furniture chunk of this house (by its centre: a house's inside shows and hides as one)
    const ck = Math.floor(b.cx / HG_FURN_CELL) + "," + Math.floor(b.cz / HG_FURN_CELL);
    let C = hgChunks.get(ck);
    if (!C) hgChunks.set(ck, C = { key: ck, x0: 1e9, z0: 1e9, x1: -1e9, z1: -1e9, y0: 1e9, y1: -1e9, parts: [], inside: [], kit: [] });
    C.x0 = Math.min(C.x0, H.aabb.min[0]); C.x1 = Math.max(C.x1, H.aabb.max[0]); C.z0 = Math.min(C.z0, H.aabb.min[2]); C.z1 = Math.max(C.z1, H.aabb.max[2]);
    C.y0 = Math.min(C.y0, H.aabb.min[1]); C.y1 = Math.max(C.y1, H.aabb.max[1]);
    const toChunk = (a, k, tki, inside) => { if (a.idx.length) (inside ? C.inside : C.parts).push(a, k, tki); };   // (copied once into the chunk's typed arrays, see buildHouseFurniture; K1: the insides and the furniture apart)
    // structure: the outside -> the district sink, the inside -> the chunk
    // (K1 re-run: ns - a ruin's wreckage comes keyed "<mat>#ns" and goes to the district's no-shadow twin, "vcn|<kind>", see mergeBatchSet)
    // (W10 R3A) finish: the drawn-only interior finish (curtains, pictures, casings, tile bands, baked contact shadows, wall feet / corners, light pools) on desktop
    // medium and up (W10V) - low and touch draw exactly what they drew (no finish quad, no "|ceil" key)
    // (W10 R3A fix5, ruling R3A-6) art: the pictures sample the art atlas (one quad each, keyed "art|in" -> tki 3 -> dualStructMaterial's art variant) - W10V only
    // (W10 flicker) zf: coplanar box faces / roof polygons lifted 2 mm apart (housegen coplanarResolve: drawn only - same vertices, triangles, draws) on EVERY
    // tier (owner 2026-12-21 "Yes, fix them too": low and phones as well; furnlook's low / phone fixture and w10_waterlook's low views refreshed to this build)
    const mdo = { interior: true, ns: true, leaves: false, finish: W10V, art: W10V && !!artTexW, zf: true };
    if (BLDV) {                                       // (r5/furniture, desktop medium+ only) the muted furniture palette + the contact darkening on the authored pieces
      const fy = new Map(); for (const f of H.furniture) if (!fy.has(f.floor)) fy.set(f.floor, f.y);
      const fc = new Map();
      mdo.furnColOf = (hex, mat) => {
        const st = FURN_STOCK[mat] && FURN_STOCK[mat][hex], ck = st ? mat + "|" + hex : hex;
        let v = fc.get(ck);
        if (!v) { const vk = 0.92 + 0.16 * ((furnHash(H.id + "|" + hex) & 1023) / 1023); v = furnLin(st || FURN_AUTH[hex] || furnMute(hex), vk, HG_INDOOR); fc.set(ck, v); }
        return v;
      };
      mdo.furnMat = (hex, mat) => (FURN_MAT[mat] && FURN_MAT[mat][hex]) || mat;
      mdo.furnShade = (b, y, ny) => {
        const f0 = fy.get(b.fl);
        if (ny > 0.5 || f0 == null || Math.abs(b.min[1] - f0) > 0.02) return 1;
        return FURN_CK + (1 - FURN_CK) * Math.min(1, Math.max(0, (y - f0) / FURN_CH));
      };
    }
    const md = HG.meshData(H, hgCol, mdo);     // (Wave 9: the door leaves are drawn swinging, in houses:doors@all - see buildDoorLeaves)
    for (const [key, a] of md.groups.walls) {
      if (!a.idx.length) continue;
      const nsK = key.endsWith("#ns"), key0 = nsK ? key.slice(0, -3) : key;
      const bar = key0.indexOf("|"), mat = bar < 0 ? key0 : key0.slice(0, bar), kind = mat === "art" ? "art" : HG_MAT_KIND[mat] || "s";
      // (r5/world, desktop medium+: BLDV) the face's surface code rides in the tki the struct-mix program reads - finer than the three canvas kinds
      const pe = H.palette.find((q) => q.mat === mat) || null;
      if (bar >= 0 && BLDV && mat === "plaster") { for (const [sub, code] of bldRoomSplit(H, a)) toChunk(sub, key0.endsWith("|ceil") ? HG_INDOOR * HG_CEIL : HG_INDOOR, code, true); continue; }   // (round 2: the room decides a plaster face's finish)
      if (bar >= 0) { toChunk(a, mat === "lamp" ? 1 : key0.endsWith("|ceil") ? HG_INDOOR * HG_CEIL : HG_INDOOR, BLDV ? bldCode(mat, true, pe) : HG_TKI[kind] || 0, true); continue; }     // (W10 R3A: a ceiling reads white)
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(a.pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(a.nor, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(a.uv, 2));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(a.col, 3));
      if (BLDV) {
        // (r5/world) the surface code; + BLD_IN on a face that looks INTO the house although meshData drew it with the outside (its point behind lies in a roof slab
        // or past the walls: a top storey's ceiling, a stairwell's head wall) - no weathering, no ground bounce there (w10_bldlook stain-indoors)
        const code = bldCode(mat, false, pe), tk = new Float32Array(a.pos.length / 3).fill(code), hin = bldInside(H), P = a.pos, Nn = a.nor, I = a.idx;
        for (let t = 0; t + 2 < I.length; t += 3) {                                    // (per triangle: box quads and roof / gable fans share the arrays)
          const i0 = I[t], i1 = I[t + 1], i2 = I[t + 2];
          const cx = (P[i0 * 3] + P[i1 * 3] + P[i2 * 3]) / 3, cy = (P[i0 * 3 + 1] + P[i1 * 3 + 1] + P[i2 * 3 + 1]) / 3, cz = (P[i0 * 3 + 2] + P[i1 * 3 + 2] + P[i2 * 3 + 2]) / 3;
          if (hin(cx + Nn[i0 * 3] * 0.1, cy + Nn[i0 * 3 + 1] * 0.1, cz + Nn[i0 * 3 + 2] * 0.1)) tk[i0] = tk[i1] = tk[i2] = code + BLD_IN;
        }
        geo.setAttribute("tki", new THREE.BufferAttribute(tk, 1));
      }
      geo.setIndex(a.idx);
      pushGeo((nsK ? "vcn|" : "vc|") + kind, geo);
    }
    if (BLDV) {                                      // (r5/world, desktop medium+) the blank walls' dressing - drawn only, with the outside faces (the district mesh)
      const O = bldDress(H, hgCol);
      const DS = W._bldDress || (W._bldDress = { houses: 0, tris: 0 });       // (read-only stats for the gates: the dressing's houses / triangles)
      if (O) { DS.houses++; DS.tris += O.idx.length / 3; }
      if (O) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(O.pos, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(O.nor, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(O.uv, 2));
        geo.setAttribute("color", new THREE.Float32BufferAttribute(O.col, 3));
        geo.setAttribute("tki", new THREE.Float32BufferAttribute(O.tki, 1));
        geo.setIndex(O.idx);
        pushGeo("vc|s", geo);
      }
    }
    for (const [, a] of md.groups.glass) {
      const base = hgGlass.pos.length / 3;
      for (let i = 0; i < a.pos.length; i++) { hgGlass.pos.push(a.pos[i]); hgGlass.nor.push(a.nor[i]); hgGlass.col.push(a.col[i]); }
      for (let i = 0; i < a.idx.length; i++) hgGlass.idx.push(a.idx[i] + base);
    }
    for (const [key, a] of md.groups.furniture) { const mat = key.split("|")[0]; toChunk(a, HG_INDOOR, BLDV ? (mat === "metal" || mat === "sheet" ? 19 : bldCode(mat, true, null)) : mat === "wood" ? 1 : 2); }     // (r5/furniture: an authored metal piece - fridge, rack, locker, shelf - is brushed metal)
    for (const f of H.furniture) if (f.src === "kit") C.kit.push({ type: f.kit.type, x: f.kit.x, y: f.kit.y, z: f.kit.z, rot: f.kit.rot, scale: f.kit.scale == null ? 1 : f.kit.scale, min: f.min, max: f.max, hid: H.id });
    // colliders: structure boxes, ramps (stairs + roof planks), furniture - housegen's order
    const c0 = colliders.length, nBox = H.boxes.reduce((n, q) => n + (q.c ? 1 : 0), 0), roofRamps = [];
    for (const c of HG.collidersOf(H, mkCollider)) colliders.push(c);
    {                                                // LC-52: what each house collider is made of (its top face's palette material; stairs are timber; a roof plank its roof's material)
      let k = c0;
      for (const b of H.boxes) if (b.c) { const pe = H.palette[b.f && b.f[2]]; colSurf.set(colliders[k++], hgSurf(pe)); }
      let roofS = "stone";
      for (const pe of H.palette) if (pe.mat === "roof" || pe.mat === "roof_flat" || pe.mat === "sheet") { roofS = hgSurf(pe); break; }
      for (const r of H.ramps) { if (k < colliders.length) colSurf.set(colliders[k++], r.roof ? roofS : "wood"); }
      for (; k < colliders.length; k++) colSurf.set(colliders[k], "wood");             // (furniture: tables, beds, crates)
    }
    H.ramps.forEach((r, k) => { if (r.roof) roofRamps.push(c0 + nBox + k); });
    H.town = T.id; H.parcel = p.id; H.district = did; H.chunk = ck; H.index = houses.length;
    H.cols = [c0, nBox + H.ramps.length, colliders.length - c0];      // [first collider, structure colliders (boxes + ramps), all of the house's (+ the door-leaf slabs: last, see leafCols)]
    H.roofRamps = roofRamps;
    // (Wave 9, LC-91) the door-leaf slabs are the house's LAST colliders (collidersOf: per leaf closed, open): [first, count]; the doors join map.doors
    { const nL = HG.leafColliderCount ? HG.leafColliderCount(H) : 0; H.leafCols = [colliders.length - nL, nL]; if (nL) registerDoors(H, colliders.length - nL); }
    houses.push(H);
    // the house's loot points are listed on map.lootPoints too, tagged `house` (loot.js spawns a house's loot from map.houses and SKIPS these; bots.assignDrops reads
    // lootPoints for its landing spots - a spot qualifies when a gun lies within 1.8 m of it - and its per-POI cap). `w` = this house's expected loot units (lane I3's
    // per-room budget: min(3, 0.6 + 0.12 x rooms with points) + a chest slot's 0.4 x 2) spread over its points, so a cap can weigh a town by what it will hold
    {
      const rooms = new Set(H.loot.map((l) => l.room)), E = Math.min(3, 0.6 + 0.12 * rooms.size) + (H.chests.length ? 0.8 : 0), w = H.loot.length ? Math.round(E / H.loot.length * 1000) / 1000 : 0;
      for (const l of H.loot) { lootPoints.push({ x: l.x, y: l.y, z: l.z, kind: "floor", poi: T.id, house: H.index, room: l.room, w }); lootG.push(heightAt0(l.x, l.z)); }
    }
    cityBld.push([H.aabb.min[0], H.aabb.min[2], H.aabb.max[0], H.aabb.max[2]]);
    // the placement census (Node gate only: globalThis.__LC_BOXES is null in the game) sees every drawn structure box with this generator's name on its stack
    if (globalThis.__LC_BOXES) {
      const st = hgStack();
      // (the attic's gable layers and the ramps - the roof planks a chimney or a ridge rests on, the stairs - are structure too: their boxes join the record)
      // (a roof plank is drawn hv above and below its ramp's walk line - housegen rampHalfV - and the ridge cap rests on the DRAWN plank: its box is the ramp's grown by hv)
      const planks = H.ramps.map((r) => { const hv = r.roof ? HG.rampHalfV(r) : 0; return { p: "ramp", min: [r.min[0], r.min[1] - hv, r.min[2]], max: [r.max[0], r.max[1] + hv, r.max[2]] }; });
      for (const bx of H.boxes.concat(planks)) {
        if (bx.p === "glass" || bx.p === "deco" || bx.p === "furn") continue;
        const P = [];
        for (const xi of [bx.min[0], bx.max[0]]) for (const yi of [bx.min[1], bx.max[1]]) for (const zi of [bx.min[2], bx.max[2]]) P.push(xi, yi, zi);
        globalThis.__LC_BOXES.push({ geo: { attributes: { position: { count: 8, getX: (k) => P[k * 3], getY: (k) => P[k * 3 + 1], getZ: (k) => P[k * 3 + 2] } } }, w: bx.max[0] - bx.min[0], h: bx.max[1] - bx.min[1], d: bx.max[2] - bx.min[2], stack: st });
      }
    }
    const fc = H.facade || {}, look = "hg:" + (fc.mat || "") + (fc.color != null ? fc.color.toString(16) : "") + "|" + H.roof + "|" + H.storeys + "|" + b.w + "x" + b.d + "|" + H.plan + "|" + (H.trim != null ? H.trim.toString(16) : "");
    return { H, look, roofTop: H.floors[H.floors.length - 1].ceil + HG.SLAB };
  }
  /** WAVE 8: the furniture chunks and the map's glass, after the kit (its GLBs are the kit's: one parse, the same lazy loader). Kit pieces are baked into the
   *  chunk mesh (their GLB triangles, the GLB materials' colours as vertex colours, x HG_INDOOR); a type whose GLB did not load (or a page on the ultra-low tier)
   *  draws its collider box instead - the collider never depends on the GLB. One MeshStandardMaterial (vertex colours) for every chunk: one program,
   *  compiled in the warm frame (it forces the hidden chunks visible). */
  async function buildHouseFurniture() {
    if (!houses.length) return;
    const kit = W._cityKit, low = W.settings && W.settings.graphics === "ultra-low";
    const types = new Set();
    for (const C of hgChunks.values()) for (const e of C.kit) types.add(e.type);
    const tpl = new Map();                                                     // type -> [{ pos (the GLB mesh's matrix applied), nor, idx, col [r, g, b] }] | null
    // (W10 R1A) the GLB is in the kit's NATIVE units: a piece is drawn at the type's manifest suggested_scale x the entry's scale (housegen FURN_K) - the size its
    // collider has. Until W10 the pieces were drawn at native size (1 / 2.2 of their colliders: knee-high counters standing apart, a lamp floating over a nightstand)
    const tplScale = new Map();
    const _v = new THREE.Vector3(), _n = new THREE.Vector3(), _nm = new THREE.Matrix3();
    if (kit && !low && typeof kit.parts === "function") {
      for (const t of types) {
        let rec = null;
        try { rec = await kit.parts(t); } catch (e) { rec = null; }
        if (!rec || rec.failed || !rec.parts) { tpl.set(t, null); continue; }
        const out = [];
        for (const pt of rec.parts) {
          const gp = pt.geometry.attributes.position, gn = pt.geometry.attributes.normal, gi = pt.geometry.index;
          if (!gp) continue;
          _nm.getNormalMatrix(pt.local);
          const pos = new Float32Array(gp.count * 3), nor = new Float32Array(gp.count * 3);
          for (let i = 0; i < gp.count; i++) {
            _v.set(gp.getX(i), gp.getY(i), gp.getZ(i)).applyMatrix4(pt.local); pos[i * 3] = _v.x; pos[i * 3 + 1] = _v.y; pos[i * 3 + 2] = _v.z;
            if (gn) _n.set(gn.getX(i), gn.getY(i), gn.getZ(i)).applyMatrix3(_nm).normalize(); else _n.set(0, 1, 0);
            nor[i * 3] = _n.x; nor[i * 3 + 1] = _n.y; nor[i * 3 + 2] = _n.z;
          }
          const idx = gi ? Array.from(gi.array) : Array.from({ length: gp.count }, (_, i) => i);
          const m = Array.isArray(pt.material) ? pt.material[0] : pt.material, c = m && m.color ? [m.color.r, m.color.g, m.color.b] : [0.6, 0.6, 0.6];
          out.push({ pos, nor, idx, col: c, code: bldKitCode(m && m.name), name: (m && m.name) || "" });
        }
        tpl.set(t, out.length ? out : null);
        tplScale.set(t, kitTypeDrawScale(kit.manifest, t));
      }
    }
    const COSQ = [1, 0, -1, 0], SINQ = [0, 1, 0, -1];
    const mat = dualStructMaterial();                                         // (the district meshes' material: one program for the town, its insides and its furniture)
    const meshes = [];
    let kitBoxes = 0;
    const BOXV = 20, BOXI = 30;                                               // (a collider-box stand-in: five faces, no underside)
    // size of a part list (housegen's inside faces / authored furniture) + kit pieces (their GLB parts, or a box)
    const sizeOf = (parts, kitL) => {
      let nv = 0, ni = 0;
      for (let q = 0; q < parts.length; q += 3) { nv += parts[q].pos.length / 3; ni += parts[q].idx.length; }
      for (const e of kitL) { const kp = tpl.get(e.type); if (kp) for (const t of kp) { nv += t.pos.length / 3; ni += t.idx.length; } else { nv += BOXV; ni += BOXI; } }
      return [nv, ni];
    };
    // (Wave 8 fix round, lane K1) TWO BatchedMeshes per map: the houses' INSIDES ("houses:inside@all": room walls, floors, ceilings, stair steps, door leaves, lamp
    // panels - structure) and their FURNITURE ("houses:pieces@all": authored pieces and the baked kit GLBs, lcPart furniture); the 32 m chunks are their instances,
    // each shown / hidden by the distance check below (the same chunks, the same triangles, the same 60 m rule; three culls each instance by the frustum too).
    //  - the 32 m chunk meshes were one geometry each: 131-220 per map, and how many depended on the seed's layout (Isla Viva 158-193 over five seeds) - every lobby
    //    held a different count (hud_cycle: lobby geometries 324-386 between rounds, the bar +-30, ~1.7x the live build). A batch is one geometry (+ its two small
    //    data textures: instance matrices, draw ids), one material, one multi-draw call: every map holds exactly two, whatever the seed (a batch per region made the
    //    texture count follow the layout instead).
    //  - a chunk mixed both, so whoever reads the drawn triangles (interiorcheck's page judge) had to guess by box which triangle was furniture: a piece's own faces
    //    lie ON its box, read as walls, and hid the piece and what stood behind it (verify_b furniture-view 148/150). Two meshes say which is which.
    const regions = new Map();                                                // region key -> { key, chunks: [[C, insideSize, piecesSize]], sizes, bm: { inside, pieces } }
    for (const C of hgChunks.values()) {
      const si = sizeOf(C.inside, []), sp = sizeOf(C.parts, C.kit);
      if (!si[1] && !sp[1]) continue;
      const rk = "all";
      let Rg = regions.get(rk);
      if (!Rg) regions.set(rk, Rg = { key: rk, chunks: [], n: { inside: [0, 0, 0], pieces: [0, 0, 0] }, bm: {} });
      Rg.chunks.push([C, si, sp]);
      if (si[1]) { Rg.n.inside[0]++; Rg.n.inside[1] += si[0]; Rg.n.inside[2] += si[1]; }
      if (sp[1]) { Rg.n.pieces[0]++; Rg.n.pieces[1] += sp[0]; Rg.n.pieces[2] += sp[1]; }
    }
    const lod = [];                                                           // per chunk: { box, on, inst: [[bm, iid], ...] }
    const batches = [];
    for (const Rg of regions.values()) for (const kind of ["inside", "pieces"]) {
      const [nI, nV, nIdx] = Rg.n[kind];
      if (!nI) continue;
      const bm = new THREE.BatchedMesh(nI, nV, nIdx, mat);
      bm.name = "houses:" + kind + "@" + Rg.key; bm.castShadow = false; bm.receiveShadow = true;
      bm.sortObjects = false;                                                  // (opaque chunks: no per-frame depth sort and its garbage; per-chunk frustum culling stays on)
      bm.userData.hgChunk = kind + ":" + Rg.key; bm.userData.lcPart = kind === "pieces" ? "furniture" : "inside";
      Rg.bm[kind] = bm; batches.push(bm);
    }
    const n8 = (x) => (x >= 1 ? 127 : x <= -1 ? -127 : Math.round(x * 127)), c8 = (x) => (x >= 1 ? 255 : x <= 0 ? 0 : Math.round(x * 255));
    // one chunk's part list + kit list -> a BufferGeometry in the batches' layout (never drawn itself: copied into the batch)
    const chunkGeo = (parts, kitL, nv, ni) => {
      const P = new Float32Array(nv * 3), N = new Int8Array(nv * 3), UV = new Float32Array(nv * 2), CO = new Uint8Array(nv * 3), TK = new Uint8Array(nv), ID = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let v = 0, ii = 0;
      for (let q = 0; q < parts.length; q += 3) {
        const a = parts[q], k = parts[q + 1], tki = parts[q + 2], n = a.pos.length / 3, base = v;
        for (let i = 0; i < n * 3; i++) { P[v * 3 + i] = a.pos[i]; N[v * 3 + i] = n8(a.nor[i]); CO[v * 3 + i] = c8(a.col[i] * k); }
        for (let i = 0; i < n * 2; i++) UV[v * 2 + i] = a.uv[i];
        TK.fill(tki, v, v + n);
        for (let i = 0; i < a.idx.length; i++) ID[ii++] = a.idx[i] + base;
        v += n;
      }
      for (const e of kitL) {
        const kp = tpl.get(e.type), c = COSQ[e.rot & 3], sn = SINQ[e.rot & 3], ks = kitDrawScale(tplScale.get(e.type), e.scale);
        const v0 = v;
        if (kp) {
          // (r5/furniture, desktop medium+ only) the piece's muted palette: one variant per (house, type) - a matched set - and the contact darkening (the base
          // of the model: its lowest vertex over all its parts)
          let ymin = 0;
          if (BLDV) { ymin = Infinity; for (const t of kp) for (let i = 1; i < t.pos.length; i += 3) if (t.pos[i] < ymin) ymin = t.pos[i]; ymin *= ks; }
          const hv = BLDV ? furnHash(e.hid + "|" + e.type) : 0;
          for (const t of kp) {
            let cr = c8(t.col[0] * HG_INDOOR), cg = c8(t.col[1] * HG_INDOOR), cb = c8(t.col[2] * HG_INDOOR), tcode = t.code;
            let fl = null;
            if (BLDV) {
              const ent0 = FURN_KIT[t.name] || FURN_KIT._defaultMat, ent = FURN_BATH.has(e.type) && ent0.bath ? ent0.bath : ent0;
              const [hx, cd] = ent.v[hv % ent.v.length].split(":");
              fl = furnLin(hx, 1, HG_INDOOR); tcode = cd ? +cd : ent.code;
              if (tcode === 18 && FURN_BEDS.has(e.type)) tcode = 20;
            }
            const base = v;
            for (let i = 0; i < t.pos.length; i += 3) {
              const lx = t.pos[i] * ks, ly = t.pos[i + 1] * ks, lz = t.pos[i + 2] * ks, px = e.x + lx * c + lz * sn, py = e.y + ly, pz = e.z - lx * sn + lz * c;
              const nx = t.nor[i], ny = t.nor[i + 1], nz = t.nor[i + 2], wx = nx * c + nz * sn, wz = -nx * sn + nz * c;
              P[v * 3] = px; P[v * 3 + 1] = py; P[v * 3 + 2] = pz;
              N[v * 3] = n8(wx); N[v * 3 + 1] = n8(ny); N[v * 3 + 2] = n8(wz);
              if (fl) {
                const ck = FURN_CK + (1 - FURN_CK) * Math.min(1, Math.max(0, (ly - ymin) / FURN_CH));
                let k;
                if (FURN_UPH.has(tcode)) { const t = Math.min(1, Math.max(0, (ny - 0.2) / 0.6)); k = HG_INDOOR * (FURN_UP_SIDE * ck * (1 - t) + FURN_UP_TOP * t); }   // (stage 3: upholstery form shading)
                else k = HG_INDOOR * (ny > 0.5 ? 1 : ck);
                CO[v * 3] = c8(fl[0] * k); CO[v * 3 + 1] = c8(fl[1] * k); CO[v * 3 + 2] = c8(fl[2] * k);
              } else { CO[v * 3] = cr; CO[v * 3 + 1] = cg; CO[v * 3 + 2] = cb; }
              // a planar uv on the face's dominant axis (the stucco grain at 2 m a tile: the pieces read as painted / upholstered, not as flat plastic)
              const ax = Math.abs(wx), ay = Math.abs(ny), az = Math.abs(wz);
              if (ay >= ax && ay >= az) { UV[v * 2] = px / 2; UV[v * 2 + 1] = pz / 2; } else if (ax >= az) { UV[v * 2] = pz / 2; UV[v * 2 + 1] = py / 2; } else { UV[v * 2] = px / 2; UV[v * 2 + 1] = py / 2; }
              TK[v] = BLDV ? tcode : 2; v++;
            }
            for (let i = 0; i < t.idx.length; i++) ID[ii++] = t.idx[i] + base;
          }
        } else {                                                                 // the collider box, five faces (no underside), a neutral brown
          kitBoxes++;
          const x0 = e.min[0], y0 = e.min[1], z0 = e.min[2], x1 = e.max[0], y1 = e.max[1], z1 = e.max[2], cc = hgCol(0x8a7560);
          const quad = (a, b2, c2, d, n) => {
            const base = v;
            for (const w of [a, b2, c2, d]) {
              P[v * 3] = w[0]; P[v * 3 + 1] = w[1]; P[v * 3 + 2] = w[2]; N[v * 3] = n[0] * 127; N[v * 3 + 1] = n[1] * 127; N[v * 3 + 2] = n[2] * 127;
              CO[v * 3] = c8(cc[0] * HG_INDOOR); CO[v * 3 + 1] = c8(cc[1] * HG_INDOOR); CO[v * 3 + 2] = c8(cc[2] * HG_INDOOR);
              UV[v * 2] = n[1] ? w[0] / 2 : n[0] ? w[2] / 2 : w[0] / 2; UV[v * 2 + 1] = n[1] ? w[2] / 2 : w[1] / 2; TK[v] = BLDV ? 11 : 1; v++;
            }
            ID[ii++] = base; ID[ii++] = base + 1; ID[ii++] = base + 2; ID[ii++] = base; ID[ii++] = base + 2; ID[ii++] = base + 3;
          };
          quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
          quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
          quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
          quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
          quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
        }
        // (W10 R1A) a harness hook (w10_homes 'scale' row, Node only - unset in the game): the box of the vertices just BAKED for this entry vs its collider
        const KD = globalThis.__LC_KITDRAWN;
        if (KD && v > v0) {
          const m = [1e9, 1e9, 1e9, -1e9, -1e9, -1e9];
          for (let w = v0; w < v; w++) for (let a = 0; a < 3; a++) { const x = P[w * 3 + a]; if (x < m[a]) m[a] = x; if (x > m[a + 3]) m[a + 3] = x; }
          KD.push({ type: e.type, glb: !!kp, drawn: m, min: e.min, max: e.max });
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(P, 3));
      geo.setAttribute("normal", new THREE.BufferAttribute(N, 3, true));
      geo.setAttribute("color", new THREE.BufferAttribute(CO, 3, true));
      geo.setAttribute("uv", new THREE.BufferAttribute(UV, 2));
      geo.setAttribute("tki", new THREE.BufferAttribute(TK, 1));
      geo.setIndex(new THREE.BufferAttribute(ID, 1));
      return geo;
    };
    for (const Rg of regions.values()) for (const [C, si, sp] of Rg.chunks) {
      const L = { box: [C.x0, C.y0, C.z0, C.x1, C.y1, C.z1], on: false, inst: [] };
      for (const [kind, sz, parts, kitL] of [["inside", si, C.inside, []], ["pieces", sp, C.parts, C.kit]]) {
        if (!sz[1]) continue;
        // (copied into the region's batch: the chunk geometry is never drawn, never uploaded)
        const bm = Rg.bm[kind], gid = bm.addGeometry(chunkGeo(parts, kitL, sz[0], sz[1])), iid = bm.addInstance(gid);
        bm.setVisibleAt(iid, false);                                           // (shown by the distance check below once a camera exists; the warm frame draws the batch - its program and buffers)
        L.inst.push([bm, iid]);
      }
      C.kit.length = 0; C.parts.length = 0; C.inside.length = 0;
      lod.push(L);
    }
    for (const bm of batches) { bm.computeBoundingBox(); bm.computeBoundingSphere(); g.add(bm); meshes.push(bm); }
    if (hgGlass.idx.length) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(hgGlass.pos, 3));
      geo.setAttribute("normal", new THREE.Float32BufferAttribute(hgGlass.nor, 3));
      geo.setAttribute("color", new THREE.Float32BufferAttribute(hgGlass.col, 3));
      geo.setIndex(hgGlass.idx);
      geo.computeBoundingSphere();
      const gm = new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, opacity: 0.3, depthWrite: false, roughness: 0.05, metalness: 0 });
      gm.name = "houses:glass";
      // clear (0.3) up to 35 m, a dark glazing (0.9, the sky's reflection) from 60 m: past HG_FURN_DIST the inside of a house is not drawn
      gm.customProgramCacheKey = () => "lc-house-glass-v1";
      gm.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", "diffuseColor.a = mix(diffuseColor.a, 0.9, smoothstep(35.0, 60.0, length(vViewPosition)));\n#include <opaque_fragment>");
      };
      const glass = new THREE.Mesh(geo, gm);
      glass.name = "houses:glass"; glass.castShadow = false; glass.receiveShadow = false; glass.renderOrder = 2; glass.userData.lcPart = "glass";
      g.add(glass);
      hgGlass.pos = hgGlass.nor = hgGlass.col = hgGlass.idx = null;
    }
    // furniture beyond HG_FURN_DIST of the camera is not drawn (distance to the chunk's box), checked 4 times a second
    let t = 9;
    trackUpdater((dt) => {
      t += dt; if (t < 0.25) return;
      const cam = W.camera; if (!cam) return;
      t = 0;
      const px = cam.position.x, py = cam.position.y, pz = cam.position.z, D2 = HG_FURN_DIST * HG_FURN_DIST;
      for (let i = 0; i < lod.length; i++) {
        const L = lod[i], bx = L.box;
        const dx = px < bx[0] ? bx[0] - px : px > bx[3] ? px - bx[3] : 0, dy = py < bx[1] ? bx[1] - py : py > bx[4] ? py - bx[4] : 0, dz = pz < bx[2] ? bx[2] - pz : pz > bx[5] ? pz - bx[5] : 0;
        const on = dx * dx + dy * dy + dz * dz <= D2;
        if (on !== L.on) { L.on = on; for (const q of L.inst) q[0].setVisibleAt(q[1], on); }
      }
    });
    buildDoorLeaves(mat, g, meshes);                     // (Wave 9, LC-91: the swinging door leaves, the same material)
    city.furniture = { chunks: lod.length, regions: batches.length, kitTypes: types.size, kitBaked: [...tpl.values()].filter(Boolean).length, kitBoxes, doors: mapDoors.length, doorLeaves: doorDraw ? doorDraw.instances : 0, doorModels: doorDraw ? doorDraw.geometries : 0 };
  }
  function buildCityBuildings() {
    const { TG, lay } = city;
    const cell = mapId === "ashgrid" ? 600 : 300;   // (Wave 7b: a themed map's compounds share a district per 300 m cell - fewer compounds per mesh: the frustum drops the ones behind a street camera and the shadow pass the far ones) (7A2: compounds share a district per 600 m cell, was 300 m: a compound is 3-5 small buildings, and every district costs 2-3 structure draw calls (twice with the shadow pass) in every view that sees it - 9 compound districts were 36 calls of a seed-1 drop view)
    city.looks = new Map();               // "<town>:<parcel>" -> one string naming everything that distinguishes the building's look (the gates count distinct looks per town)
    padReuse = true;
    for (const T of lay.towns.concat(lay.compounds)) {
      const isCmp = T.id.startsWith("cmp"), grid = T.blocks.length > 0, clus = !!T.compound && !grid;     // clus: a compound, or a POI whose grid did not fit (a lane)
      const c0 = isCmp ? [T.compound.entry.x, T.compound.entry.z] : T.centre;
      const did = isCmp ? "cmp:" + Math.floor((c0[0] + HALF) / cell) + "," + Math.floor((c0[1] + HALF) / cell) : "town:" + T.id;
      if (isCmp && mapId !== "ashgrid") { const q = T.compound.bounds; if (!distParts.has(did)) distParts.set(did, []); distParts.get(did).push([(q[0] + q[2]) / 2, (q[1] + q[3]) / 2, Math.hypot(q[2] - q[0], q[3] - q[1]) / 2 + 6]); }
      useDistrict(did);
      if (T.kind === "docks" && T.docks) buildDockDecks(T);                  // (Wave 7b: the decks and posts exist before the houses that stand on them: one connected structure to the seabed)
      const dim = T.theme === "ruin" ? 0.8 : 1;
      const core = T.kind === "core";
      const blockLoot = new Map(), blockHome = new Map();       // block id -> loot points it holds / its first enterable building (every block ends up holding loot)
      // (R1 / colliders) a POI-identity town: the live generators' rolls for the buildings of its layout without the identity (see legacyParcels), in parcel order - nothing
      // else in this parcel loop draws from the shared stream, so making them here is the same sequence the live build made in the loop
      const legacyP = city.HG ? city.legacyParcels.get(T.id) : null;
      if (legacyP) for (const p of legacyP) {
        const b = mapId !== "ashgrid" && p.building && p.building.use == null ? Object.assign({}, p.building, { use: p.use }) : p.building;
        if (!b || b.gen === "shell") continue;
        const PAL0 = cityPalette(T, isCmp ? -1 : p.block, core);          // (cached per block, its own sub-stream; themedStyle reads it, the storeys roll does not)
        legacyRolls(T, b, isCmp, core, TG.subRng(seed, T.id, "sty" + p.id), PAL0, PAL0.roof[0]);
      }
      for (const p of T.parcels) {
        // (Wave 7b stage B: a layout's building record carries no `use` - the parcel does - so every `b.use` test below read undefined: on the themed maps every shop, hall, shed and barn
        //  was styled, textured and looted as a house (no shop fronts, no awnings). The themed maps read the parcel's use; Savanna keeps what it built (its world must hash as the live one).)
        const b = mapId !== "ashgrid" && p.building && p.building.use == null ? Object.assign({}, p.building, { use: p.use }) : p.building;
        if (!b) continue;
        const nLoot0 = lootPoints.length + chestPoints.length;
        let nHouseLoot = 0;                                       // (WAVE 8: a housegen house's own points - loot.js lays them - count as the block's loot)
        const wallKey = b.arch === "shop" ? "shop" : (b.gen === "tower" ? "big" : b.use === "barn" ? "barn" : b.use === "hall" ? "hall" : b.use === "shed" ? "shed" : "house");
        const PAL = cityPalette(T, isCmp ? -1 : p.block, core), cr = TG.subRng(seed, T.id, "col" + p.id), sr = TG.subRng(seed, T.id, "sty" + p.id);
        const q1 = cr(), q2 = cr(), q3 = cr(), q4 = cr(), vr = TG.subRng(seed, T.id, "var" + p.id), v1 = vr(), v2 = vr();
        structTile = q4 < 0.2 ? 1.9 : q4 < 0.6 ? 2.6 : q4 < 0.85 ? 3.6 : 5.0;                  // (D2: brick size varies per building: the one texture reads as four wall finishes)
        let wallC = shade(q1 < 0.55 ? PAL[wallKey][0] : q1 < 0.84 ? PAL[wallKey][1] : SAV.walls[wallKey][Math.floor(q3 * SAV.walls[wallKey].length)], dim);
        let roofC = shade(q2 < 0.5 ? PAL.roof[0] : q2 < 0.84 ? PAL.roof[1] : SAV.roofs[Math.floor(q3 * SAV.roofs.length)], dim);
        if (T.kind === "crater") {                                                                          // Wave 7b: the crater-rim village is dry-stone, its roofs dark old timber, each house in its own district quarter
          wallC = RUIN_STONE[Math.floor(q1 * RUIN_STONE.length) % RUIN_STONE.length]; roofC = q2 < 0.5 ? "#5b4a3d" : "#6c6256";
          // (one district for the whole village: four quarter districts were 4-8 draw calls of every endgame view for ~2 k triangles each)
        }
        let look = wallC + roofC;
        if (b.gen === "shell") {
          const ctr = SHELL_CENTRE[b.kit] || [0, 0], q = b.turn, cs = [1, 0, -1, 0][q], sn = [0, 1, 0, -1][q];
          const hx = (b.aabb[2] - b.aabb[0]) / 2, hz = (b.aabb[3] - b.aabb[1]) / 2, y = groundPad(b.cx, b.cz, hx, hz, { gen: "shell" });
          city.kit.push({ type: b.kit, x: b.cx - (ctr[0] * cs + ctr[1] * sn), y, z: b.cz - (-ctr[0] * sn + ctr[1] * cs), rot: q, district: did, palette: b.palette && b.palette.variant ? b.palette.variant : undefined, sy: b.sy });
          look = b.kit + "|" + (b.palette && b.palette.variant || "") + "|" + (b.sy || 1);
          if (b.height > 30) city.skyline.push({ x: b.cx, z: b.cz, h: b.height, kind: "shell", town: T.id });
        } else if (city.HG) {
          // WAVE 8: a furnished housegen house (see hgHouse); a tower / mid-rise keeps its rooftop crown (the units, a mast, Savanna's curtain-wall shaft, a resort terrace)
          // standing on the housegen roof (the crown functions measure from y + floors x 4 + 0.3: they are handed the y that puts that on the roof slab's top)
          if (!legacyP) legacyRolls(T, b, isCmp, core, sr, PAL, roofC);
          const hr = hgHouse(T, p, b, did, wallC, roofC);
          look = hr.look;
          nHouseLoot += hr.H.loot.length + hr.H.chests.length;
          if (b.gen === "tower") {
            const yc = hr.roofTop - b.floors * 4 - 0.3;
            const shaftH = mapId === "ashgrid" ? towerCrown(b, yc, sr, core, wallC, T.id) : themedCrown(b, yc, sr);
            look += shaftH ? "s" + Math.round(shaftH / 6) : "";
          }
        } else if (b.gen === "tower") {
          const base = core ? SAV.tower.core : SAV.tower.town, mull = SAV.mullions[Math.floor(sr() * SAV.mullions.length)];
          const tO = { loot: base.loot, chest: base.chest, mullion: mull };
          if (mapId !== "ashgrid") {                                                                         // (stage B: a resort apartment block / a timber lodge, not a brick car park)
            if (mapId === "isla_viva") { tO.wallTex = "stucco"; tO.balcony = "#f4f1e8"; tO.parapetC = "#f2efe6"; }
            else { tO.wallTex = "plank"; tO.balcony = "#5a4430"; tO.parapetC = "#4a3626"; }
          }
          const y = towerTurn(b.cx, b.cz, b.floors, b.w, wallC, T.id, b.turn, tO);
          const shaftH = mapId === "ashgrid" ? towerCrown(b, y, sr, core, wallC, T.id) : themedCrown(b, y, sr);
          look += mull + b.floors + "x" + b.w + (shaftH ? "s" + Math.round(shaftH / 6) : "");
        } else {
          const lt = isCmp ? (b.use === "shed" ? SAV.loot.cmpShed : SAV.loot.cmpHouse) : (SAV.loot[b.use] || SAV.loot.house);
          const o = { loot: lt[0], chest: lt[1], doorW: 2.26 };       // the 2.26 m door of the layout (wallDoorwayWide): a 1.4 m door leaves a capsule 0.5 m a side
          const fh = b.floorH || 3.4;
          let storeys, st;
          if (mapId !== "ashgrid") {                                                                          // Wave 7b: a resort / a lodge: its own style dice (themedStyle), its wall texture
            st = themedStyle(b, sr, PAL, roofC, fh); storeys = st.storeys;
            const wt = themedWallTex(b, v2); if (wt) o.wallTex = wt;
            if (storeys === 2 && T.kind !== "crater" && !b.deck) o.upper = true;                          // (Wave 7b stage B: the two-storey houses and shops get their real upper floor; not the ruins, not a stilt house on the docks)
          } else {
          storeys = (b.use === "house" || b.use === "shop") && b.floors >= 2 && sr() < 0.75 ? 2 : 1;      // a two-storey front on the big houses and shops (one real floor inside until Wave 8)
          if (storeys === 2 && b.w >= 12.5 && v1 < 0.3) storeys = 3;                                          // D2: a few three-storey fronts (a 10 m façade: height variety in a street)
          st = { storeys, floorH: fh, glass: SAV.glass[Math.floor(sr() * SAV.glass.length)] };
          if (b.use === "shop") { st.shopfront = true; st.roof = 2; st.awning = sr() < 0.75 ? (sr() < 0.6 ? PAL.awning[0] : PAL.awning[1]) : null; st.sign = shade(roofC, 0.9); st.unit = sr() < 0.4 ? (sr() < 0.5 ? -1 : 1) : 0; }
          else if (b.use === "hall") { st.roof = 2; st.blindBack = true; st.unit = sr() < 0.6 ? 1 : 0; }
          else if (b.use === "barn") { st.roof = 0; st.blindBack = true; }
          else if (b.use === "shed") { st.roof = sr() < 0.5 ? 0 : 1; st.blindBack = true; }
          else { const rr = sr(); st.roof = rr < 0.42 ? 0 : rr < 0.64 ? 1 : rr < 0.8 ? 3 : 2; st.chimney = sr() < 0.4 ? (sr() < 0.5 ? -1 : 1) : 0; st.porch = sr() < 0.55; st.unit = st.roof === 2 && sr() < 0.5 ? 1 : 0; }
          st.trim = (b.use === "house" || b.use === "shop") ? (v2 < 0.3 ? 1 : v2 < 0.5 ? 2 : 0) : 0;         // D2: a cornice band (cream / dark) under the roof edge
          }
          o.style = st;
          o.H = fh * storeys;
          o.flat = st.roof === 2;
          if (T.kind === "crater") ruinHouse(b.cx, b.cz, b.w, b.d, b.rot, wallC, roofC, T.id, TG_subRng(T.id, "ruin" + p.id), o);
          else { if (b.deck) o.y0 = b.y0; house(b.cx, b.cz, b.w, b.d, b.rot, wallC, roofC, T.id, o); }
          look += st.roof + "" + storeys + (st.chimney ? "c" : "") + (st.porch ? "p" : "") + (st.awning || "") + b.w + "x" + b.d + st.glass + structTile + st.trim;
        }
        city.looks.set(T.id + ":" + p.id, look);
        blockLoot.set(p.block, (blockLoot.get(p.block) || 0) + (lootPoints.length + chestPoints.length - nLoot0) + nHouseLoot);
        if (b.enterable && b.gen !== "shell" && !blockHome.has(p.block)) blockHome.set(p.block, b);
      }
      structTile = STRUCT_TILE;
      if (T.kind === "crater") buildCrater(T);
      else if (T.kind === "mill" && T.mill) buildMill(T);
      for (const [bid, home] of blockHome) if (!blockLoot.get(bid)) loot(home.cx, heightAt0(home.cx, home.cz) + 0.5, home.cz, T.id);   // a block the dice left empty gets one floor item
      if (clus && !SPECIAL_KINDS[T.kind]) {
        const fr = TG.subRng(seed, T.id, "fence"), fs = SAV.fences[Math.floor(fr() * SAV.fences.length)];
        for (const f of T.compound.fence) addFence(f[0], f[1], f[2], f[3], fs[1], 0.2, fs[0]);
        if (T.compound.fence.length) fencedAreas.push({ kind: "compound", id: T.id, segs: T.compound.fence, gate: T.compound.gate || null, h: fs[1] });
        // (r5/cars) a ruin compound's yard holds wrecks (the brief: wrecks at ruin and outskirt spots), any other yard everyday cars
        for (const cr2 of T.compound.cars) props.car.push({ x: cr2.x, y: heightAt0(cr2.x, cr2.z), z: cr2.z, s: 2.2, ry: cr2.turn * Math.PI / 2, cset: T.theme === "ruin" ? "wild" : "lot" });
        for (const q of T.compound.props) {                    // the farmstead's silo, the water tower of a homestead, a depot's shipping containers
          if (q.kind === "silo") {
            const sy = groundPad(q.x, q.z, 2.4, 2.4, { gen: "silo" });
            addBox(q.x, sy + 5.5, q.z, 4.4, 11, 4.4, "#cfc4a2"); addBox(q.x, sy + 11.4, q.z, 5, 0.8, 5, "#7a5a44", { collide: false });
            addBox(q.x, sy + 11.9, q.z, 2.4, 0.9, 2.4, "#8a6a50", { collide: false });
          } else if (q.kind === "watertower") waterTower(q.x, q.z, T.id);
          else if (q.kind === "container") { const e = { type: "props/shipping-container", x: q.x, y: cityKitY("props/shipping-container", q.x, q.z, q.rot, OVERLAY_BIAS - 0.01), z: q.z, rot: q.rot, district: did }; city.kit.push(e); overlayKit.add(e); }
        }
        buildCompoundDecor(T);
      }
      if (grid) {
        // pocket parks get two acacias (the map's own instanced tree, with its baked trunk collider), at two of the lot's four corners
        for (const p of T.parcels) {
          if (p.use !== "lot" || p.lot !== "park") continue;
          const tr = TG.subRng(seed, T.id, "tree" + p.id), r = p.rect, cx4 = [[r[0] + 5, r[1] + 5], [r[2] - 5, r[1] + 5], [r[0] + 5, r[3] - 5], [r[2] - 5, r[3] - 5]];
          for (let k = 0; k < 2; k++) {
            const c = cx4.splice(Math.floor(tr() * cx4.length), 1)[0], sc = 0.85 + tr() * 0.4, ry = tr() * Math.PI * 2;
            props[cityTree].push({ x: c[0], y: heightAt0(c[0], c[1]), z: c[1], s: sc, ry });
          }
        }
        if (mapId !== "ashgrid") streetTrees(T);
        for (const p of T.parcels) if (p.use === "lot" && LM_MIN[p.lot]) buildLandmark(T, p);          // D2: gas stations, markets, clock-tower plazas, courts
        // back-yard acacias (7A2): a house, and a shop with room behind it, in a town or village block gets one at a back corner of its lot, 45 % of the time
        if (!core) for (const p of T.parcels) {
          const b = p.building;
          if (!b || b.gen === "shell" || b.gen === "tower" || (b.use !== "house" && b.use !== "shop")) continue;
          const tr = TG.subRng(seed, T.id, "yard" + p.id);
          if (tr() > (mapId === "ashgrid" ? 0.45 : 0.22)) continue;                 // (Wave 7b: a palm / pine is dearer in triangles than the acacia: the themed back yards keep half as many)
          const r = p.rect, [fx, fz] = p.facing, a = b.aabb, ux = tr() < 0.5 ? 1 : -1;
          const tx = fz ? (ux > 0 ? r[2] - 2.6 : r[0] + 2.6) : (fx > 0 ? r[0] + 2.6 : r[2] - 2.6), tz = fz ? (fz > 0 ? r[1] + 2.6 : r[3] - 2.6) : (ux > 0 ? r[3] - 2.6 : r[1] + 2.6);
          if (tx > a[0] - 2.4 && tx < a[2] + 2.4 && tz > a[1] - 2.4 && tz < a[3] + 2.4) continue;          // (the building's own footprint, with a crown's room)
          props[cityTree].push({ x: tx, y: heightAt0(tx, tz), z: tz, s: 0.8 + tr() * 0.35, ry: tr() * Math.PI * 2 });
        }
        // street dressing: kit lights, hydrants, benches, planters, parked cars, lot dressing (towngen's data; y = the ground each one stands on)
        for (const e of TG.streetProps(T, seed)) {
          const y = cityKitY(e.type, e.x, e.z, e.rot, OVERLAY_BIAS - 0.01);          // (r6: a street, a sidewalk and a parking parcel are all the ground + OVERLAY_BIAS; the street cars are settled again on drawnGroundAt)
          const ke = { type: e.type, x: e.x, y, z: e.z, rot: e.rot, district: did, tint: e.tint };
          city.kit.push(ke); overlayKit.add(ke);
          if (e.kind === "light") { const fa = [[0, 1], [1, 0], [0, -1], [-1, 0]][e.rot]; lampPts.push({ x: e.x - fa[0] * 1.6, y: y + (e.type === "props/light-square" ? 5.2 : 5.9), z: e.z - fa[1] * 1.6 }); city.lights++; }
        }
        if (mapId !== "ashgrid") themedLots(T, did);                                                       // (stage B: beach bars, pool decks, café umbrellas / campfires, woodyards)
      }
    }
    sink = batches;
    padReuse = false;
    kitPreviewBoxes();
  }
  /** the colliders citykit WILL add for the kit list as it stands (cityKitBoxes: loot keeps clear of them) */
  function kitPreviewBoxes() {
    cityKitBoxes.length = 0;
    for (const it of city.kit) {
      if (WORLD_CARS && /^cars\//.test(it.type)) {          // r5/cars: a street car is the realistic model's body + cabin, not the Kenney car's boxes (loot keeps clear of what is there)
        const ci = kitCarItem(it);
        for (const q of carBoxes(carTab(ci.model).parts, ci)) cityKitBoxes.push({ minX: q[0], maxX: q[1], minY: q[2], maxY: q[3], minZ: q[4], maxZ: q[5] });
        continue;
      }
      for (const c of city.CK.colliderFor(it.type, it.x, it.y, it.z, it.rot, undefined, it.sy)) cityKitBoxes.push(c);
    }
  }
  /** (stage B) the roof of a themed tower: a resort's roof terrace (a parasol, two loungers, a white stair head on the -X side, away from the chest in the middle and the ramp on +X); a lodge's
   *  timber water tank on four legs and a stone chimney. Cosmetic; the parcel's style stream. No curtain-wall shaft: that is Savanna's skyline. */
  function themedCrown(b, y, sr) {
    const ry = y + b.floors * 4 + 0.3, rot = b.rot, fw = b.w, NC = { collide: false }, d1 = sr(), d2 = sr();
    if (mapId === "isla_viva") {
      addBoxR(b.cx, b.cz, -fw * 0.3, -fw * 0.3, ry + 1.1, 2.0, 2.2, 2.2, "#f2efe6", rot, NC);
      const px = -fw * 0.28, pz = fw * 0.24, c = Math.cos(rot), s = Math.sin(rot), wx = b.cx + px * c + pz * s, wz = b.cz - px * s + pz * c;
      addBox(wx, ry + 1.1, wz, 0.09, 2.2, 0.09, "#e8e4da", NC); coneAt(wx, ry + 1.95, wz, 1.4, 0.55, 8, SAV.awnings[Math.floor(d1 * SAV.awnings.length)], d2 * Math.PI);
      for (const k of [-1, 1]) addBoxR(b.cx, b.cz, -fw * 0.28 + k * 1.0, fw * 0.24 - 1.9, ry + 0.18, 0.7, 0.36, 1.9, "#f4f1e8", rot, NC);
    } else {
      for (const [lx, lz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) addBoxR(b.cx, b.cz, -fw * 0.3 + lx, -fw * 0.28 + lz, ry + 0.9, 0.2, 1.8, 0.2, "#4a3626", rot, NC);
      addBoxR(b.cx, b.cz, -fw * 0.3, -fw * 0.28, ry + 2.6, 2.4, 1.8, 2.4, "#6b4a2e", rot, { collide: false, tex: "plank" });
      addBoxR(b.cx, b.cz, -fw * 0.3, -fw * 0.28, ry + 3.6, 2.7, 0.2, 2.7, "#3a2c20", rot, NC);
      addBoxR(b.cx, b.cz, -fw * 0.32, fw * 0.3, ry + 1.0, 1.0, 2.0, 1.0, "#6f6a62", rot, { collide: false, tex: "block" });
    }
    return 0;
  }
  // rooftop dressing of an enterable tower: a pair of units on the roof's -X side (away from the chest in the middle and the access ramp along +X) and, on a core
  // tower, an antenna mast. Cosmetic, no collider; the dice are the parcel's own style stream.
  function towerCrown(b, y, sr, core, wallC, townId) {
    const ry = y + b.floors * 4 + 0.3, rot = b.rot, fw = b.w, NC = { collide: false };
    const u1 = sr(), u2 = sr(), u3 = sr(), mast = sr();
    const shaft = towerShaft(b, ry, sr, core, wallC, townId);
    if (shaft) return shaft;                                  // (the slab stands where the crown's units would: it is the crown)
    addBoxR(b.cx, b.cz, -fw * 0.3, -fw * 0.28, ry + 0.55, 1.9, 1.1, 1.4, "#8f969c", rot, NC);
    if (u1 < 0.7) addBoxR(b.cx, b.cz, -fw * 0.3, fw * 0.08 + u2 * fw * 0.1, ry + 0.45, 1.3, 0.9, 1.3, "#a6acb1", rot, NC);
    if (u3 < 0.35) addBoxR(b.cx, b.cz, -fw * 0.12, -fw * 0.3, ry + 1.1, 2.2, 2.2, 2.2, shade("#8d949a", 0.9), rot, NC);      // a stair / lift head
    if (core ? mast < 0.6 : mast < 0.2) {
      const mh = 3 + u2 * 5;
      addBoxR(b.cx, b.cz, -fw * 0.34, fw * 0.3, ry + mh / 2, 0.28, mh, 0.28, "#5d6268", rot, NC);
      addBoxR(b.cx, b.cz, -fw * 0.34, fw * 0.3, ry + mh * 0.8, 1.6, 0.16, 0.16, "#5d6268", rot, NC);
    }
    return 0;
  }
  // D2 (Wave 7 completion) the tall shaft of an enterable tower: the roof is a walkable deck (a chest in the middle, the access ramp on the +X flank), so a skyscraper cannot
  // simply stand on it - but a SLAB can stand on its -X strip (the crown's units already live there), leaving two thirds of the deck for the chest, the ramp and a fight. The shaft is
  // solid (one exact box collider, a wall to the roof's players), drawn with dark glass ribbons every 3.6 m so it reads as a curtain-wall tower from the plane, a cap and a mast. Core
  // towers 70 % of the time (18-72 m of shaft over the 12 m roof: 30-84 m in all), town mid-rises 30 % (8-24 m). The dice come after the crown's own, on the parcel's style stream.
  function towerShaft(b, ry, sr, core, wallC, townId) {
    const d1 = sr(), d2 = sr(), d3 = sr(), d4 = sr();
    if (d1 > (core ? 0.7 : 0.3)) return 0;
    const fw = b.w, rot = b.rot, NC = { collide: false };
    const sw = Math.min(fw * 0.42, Math.round((5 + d2 * 3) * 2) / 2), dep = fw - 1.4, H = core ? 18 + d3 * 54 : 8 + d3 * 16, lx = -fw / 2 + 0.55 + sw / 2;
    // four curtain-wall schemes [body, ribbon]: blue glass between pale floor bands, a pale tower with blue glass ribbons, brick red with cream bands, slate with steel bands - every one a
    // value contrast the 330 m haze does not erase (a tan tower on tan haze was the Wave-7 skyline)
    const sch = [["#3f5f7e", "#a9b8c6"], ["#d2cfc4", "#4d6a84"], ["#8a4a39", "#c8aa90"], ["#55606b", "#8fa0b0"]][Math.floor(d4 * 4) % 4], body = sch[0], glass = sch[1];
    addBoxR(b.cx, b.cz, lx, 0, ry + H / 2, sw, H, dep, body, b.rot, { tex: "block" });
    for (let t = 2.2; t + 0.9 <= H - 0.8; t += 3.6) addBoxR(b.cx, b.cz, lx, 0, ry + t + 0.45, sw + 0.12, 0.9, dep + 0.12, glass, rot, NC);
    addBoxR(b.cx, b.cz, lx, 0, ry + H + 0.25, sw + 0.5, 0.5, dep + 0.5, shade(body, 0.62), rot, NC);
    if (core && d2 > 0.3) addBoxR(b.cx, b.cz, lx, 0, ry + H + 0.5 + 2 + d3 * 3, 0.3, 4 + d3 * 6, 0.3, "#5d6268", rot, NC);
    city.skyline.push({ x: b.cx, z: b.cz, h: Math.round((b.floors * 4 + 0.3 + H + 0.5) * 10) / 10, kind: "shaft", town: townId });
    return H;
  }
  // ── the paint: sidewalks, plazas, lots, lane lines, crosswalks (after the bake: every vertex on the ground the player stands on) ──────────────────────
  // ONE merged mesh, "city:ground", vertex-coloured, wearing the same grain texture as the roads so it shares ONE program with the structures: the 3 m sidewalk
  // ring and the plaza of every block, the parcels, the parking / park / yard lots, the compound yards, the crop fields, the pool decks, then the paint (centre
  // dashes, zebra crossings, court lines). r6 ground (MAP_GEN_VERSION 13): every piece is an OVERLAY (see OVERLAY_BIAS above the road ribbons): its vertices
  // are on the baked ground + OVERLAY_BIAS (paint PAINT_BIAS), conformed to the lattice, and no two of its surfaces lie closer than 1 cm; the material's
  // polygon offset keeps the 2 cm bias winning the depth test over the terrain.
  function buildCityGround() {
    const { TG, lay } = city, BH = TG.BLOCK_HALF, SWW = TG.SIDEWALK_W;
    const slab = mkOverlay(true), paint = mkOverlay(true);
    // (stage B, r6) the pool decks of a resort town's yard lots are a HOLE in the deck's cells: the rim and the water are drawn as rings round each other in it
    const poolHoles = [];
    if (mapId === "isla_viva") for (const T of lay.towns) for (const p of T.parcels) {
      if (p.use !== "lot" || p.lot !== "yard") continue;
      const r = p.rect; if (r[2] - r[0] < 12 || r[3] - r[1] < 12) continue;
      const x0 = r[0] + 3.5, x1 = r[2] - 3.5, z0 = r[1] + 3.5, z1 = r[3] - 3.5;
      poolHoles.push({ x0, z0, x1, z1, P: rectPoly(x0 - 0.6, z0 - 0.6, x1 + 0.6, z1 + 0.6) });
    }
    // WAVE 8: a furnished house has its own floor (5 cm over its pad); the block's paving / a yard's earth drawn inside its walls lay OVER that floor (lane I3 found it
    // hiding the floor loot's rings in a Palm Bay shop). A slab cell whose centre is inside a house's walls is not drawn.
    const quad = (T, x0, z0, x1, z1, bias, hex, cut) => {
      if (T === slab && houses.length && underHouse((x0 + x1) / 2, (z0 + z1) / 2)) return;
      if (T === slab) surfRect(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1) - 1e-3, Math.max(z0, z1) - 1e-3, surfOfHex(hex));       // LC-52
      let parts = [rectPoly(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1))];
      const holes = T === slab ? poolHoles.map((q) => q.P) : [];
      if (cut) holes.push(...cut);
      for (const Q of holes) { const nx = []; for (const R of parts) { if (convexOverlap(R, Q)) nx.push(...subtractConvex(R, Q)); else nx.push(R); } parts = nx; }
      for (const R of parts) overlayPoly(T, R, bias, hex, T === paint ? PAINT_EPS : CONFORM_EPS);
    };
    const GR = SAV.ground || null;                                                          // Wave 7b: the resort / lodge ground tones (Savanna: none, the literals below)
    const LOTC = GR ? GR.lot : { parking: "#4a4e54", park: "#5d8b44", yard: "#a9a18c", plaza: "#c9c5b6", market: "#b08a5c", gas: "#5b5f64", court: "#9e4a38" };
    // 7A2: the sidewalk ring is the lightest thing in a town (it frames every block against the dark asphalt from the plane); the ground inside a block is not one
    // plaza any more: each BUILT parcel has its own paving / packed earth / dry-lawn tone (a hash of its id), the industrial yards a darker concrete.
    // D2: the town ground reads against the tan haze of the drop view as COOL concrete (a bluish-grey plaza inside a pale kerb ring) instead of one more tan: the parcels' tones
    // are greys with a hue drift (blue-grey, warm grey, green-grey), the downtown the coolest
    const RING = GR ? GR.ring : "#d9dad4", PLAZA = GR ? GR.plaza : "#8d9197", WHITE = GR ? GR.white : "#f2f0e6";
    const PARCEL_TONES = GR ? GR.tones : { core: ["#868c94", "#7d848d", "#92979c", "#838a8f", "#8f8f90"], town: ["#999a92", "#8f9189", "#a2a095", "#8a9189", "#9a9890", "#a6a498"], yard: ["#767672", "#82827e", "#6f716f"] };
    // (r6 ground, round 2: lead ruling L4) every spot of paint is drawn ONCE: a piece of paint is cut where an earlier piece already lies - a centre dash where
    // it runs into a zebra crossing (the crossings are drawn first), a link's dash over a street's, court lines over each other - so no two paint surfaces of
    // the mesh lie on each other (they z-fight: one polygon offset per mesh; groundlayers same-mesh). An 8 m cell index finds the earlier pieces.
    const PCELL = 8, paintCells = new Map();
    const paintQuad = (x0, z0, x1, z1) => {
      const R = [Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1)];
      const i0 = Math.floor(R[0] / PCELL), i1 = Math.floor(R[2] / PCELL), j0 = Math.floor(R[1] / PCELL), j1 = Math.floor(R[3] / PCELL), cut = [], seen = new Set();
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (const q of paintCells.get(i + ":" + j) || []) {
        if (seen.has(q)) continue;
        seen.add(q);
        if (q[0] < R[2] && q[2] > R[0] && q[1] < R[3] && q[3] > R[1]) cut.push(rectPoly(q[0], q[1], q[2], q[3]));
      }
      quad(paint, R[0], R[1], R[2], R[3], PAINT_BIAS, WHITE, cut);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const k = i + ":" + j; let a = paintCells.get(k); if (!a) paintCells.set(k, (a = [])); a.push(R); }
    };
    const cols = [], c0 = -BH;
    { let u = c0; cols.push([u, u + SWW]); u += SWW; for (let k = 0; k < 16; k++) { cols.push([u, u + 2.5]); u += 2.5; } cols.push([u, u + SWW]); }
    for (const T of lay.towns) {
      if (!T.blocks.length) continue;
      const tones = PARCEL_TONES[T.kind === "core" ? "core" : T.kind === "yard" ? "yard" : "town"];
      const pcol = T.parcels.map((p) => (p.use === "lot" ? LOTC[p.lot] || PLAZA : tones[city.TG.hash32(T.id + ":" + p.id) % tones.length]));
      for (const b of T.blocks) {
        const ps = []; for (let k = 0; k < T.parcels.length; k++) if (T.parcels[k].block === b.id) ps.push(k);
        for (let j = 0; j < cols.length; j++) for (let i = 0; i < cols.length; i++) {
          const x0 = b.cx + cols[i][0], x1 = b.cx + cols[i][1], z0 = b.cz + cols[j][0], z1 = b.cz + cols[j][1], mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
          let hex = PLAZA;
          if (i === 0 || j === 0 || i === cols.length - 1 || j === cols.length - 1) hex = RING;
          else for (const k of ps) { const r = T.parcels[k].rect; if (mx >= r[0] && mx <= r[2] && mz >= r[1] && mz <= r[3]) { hex = pcol[k]; break; } }
          quad(slab, x0, z0, x1, z1, OVERLAY_BIAS, hex);
        }
        // (r6: no curb wall any more - the sidewalk and the road ribbon beside it are both on the ground + OVERLAY_BIAS, so there is no step and no slit to hide)
      }
      // a zebra crossing on every leg of every junction, then the centre dashes of every street edge (on the road ribbon: PAINT_BIAS is 1 cm over it; r6 round 2:
      // the crossings first, a dash is cut where it meets one - paintQuad)
      const N = T.roads.nodes, legs = new Map();
      const edgeDir = (e) => { const A = N[e.a], B = N[e.b]; return [A, B, e.axis === "x" ? Math.sign(B.x - A.x) : 0, e.axis === "z" ? Math.sign(B.z - A.z) : 0]; };
      if (!(GR && GR.noMarkings)) for (const e of T.roads.edges) {
        const [A, B, ux, uz] = edgeDir(e);
        if (e.len >= 24) { legs.set(e.a + ":" + ux + ":" + uz, [A, ux, uz]); legs.set(e.b + ":" + -ux + ":" + -uz, [B, -ux, -uz]); }
      }
      if (!(GR && GR.noMarkings)) for (const [, [n, dx, dz]] of legs) {
        for (let k = -3; k <= 3; k++) {
          const cx = n.x + dx * 7.7 + (-dz) * k * 1.25, cz = n.z + dz * 7.7 + dx * k * 1.25, hl = dx ? 1.5 : 0.28, hw = dx ? 0.28 : 1.5;
          paintQuad(cx - hl, cz - hw, cx + hl, cz + hw);
        }
      }
      if (!(GR && GR.noMarkings)) for (const e of T.roads.edges) {
        const [A, , ux, uz] = edgeDir(e), len = e.len;
        for (let t = 11.5; t + 3 <= len - 11.5 + 1e-6; t += 6) {
          const ax = A.x + ux * t, az = A.z + uz * t, bx = A.x + ux * (t + 3), bz = A.z + uz * (t + 3);
          paintQuad(Math.min(ax, bx) - (uz ? 0.1 : 0), Math.min(az, bz) - (ux ? 0.1 : 0), Math.max(ax, bx) + (uz ? 0.1 : 0), Math.max(az, bz) + (ux ? 0.1 : 0));
        }
      }
      // the white lines of a sports court (a landmark lot, see buildLandmark): the outline of the playing area between the two stands, the half-way line and the two keys
      // (r6: a line is cut where an earlier line already lies - one surface per spot of paint: paintQuad)
      for (const p of T.parcels) {
        if (p.lot !== "court") continue;
        const r = p.rect, w = r[2] - r[0], d = r[3] - r[1], alongX = w >= d, L = alongX ? w : d, Wd = alongX ? d : w;
        if (L < LM_MIN.court[0] || Wd < LM_MIN.court[1]) continue;
        const cx = (r[0] + r[2]) / 2, cz = (r[1] + r[3]) / 2, hu = Math.min(L - 8, 28) / 2, hv = Math.max(2.5, Wd / 2 - 4.0), ln = 0.14;
        const seg = (u0, v0, u1, v1) => {
          const x0 = alongX ? cx + u0 : cx + v0, x1 = alongX ? cx + u1 : cx + v1, z0 = alongX ? cz + v0 : cz + u0, z1 = alongX ? cz + v1 : cz + u1;
          paintQuad(Math.min(x0, x1) - ln, Math.min(z0, z1) - ln, Math.max(x0, x1) + ln, Math.max(z0, z1) + ln);
        };
        seg(-hu, -hv, hu, -hv); seg(-hu, hv, hu, hv); seg(-hu, -hv, -hu, hv); seg(hu, -hv, hu, hv); seg(0, -hv, 0, hv);
        for (const s of [-1, 1]) { seg(s * hu, -hv * 0.45, s * (hu - 5.8), -hv * 0.45); seg(s * hu, hv * 0.45, s * (hu - 5.8), hv * 0.45); seg(s * (hu - 5.8), -hv * 0.45, s * (hu - 5.8), hv * 0.45); }
      }
    }
    // (stage B) a resort town's yard lot is a pool deck: a white rim and the pool, 3.5 m in from the lot's edges (decals; the loungers and umbrellas round it are themedLots').
    // r6: three rings in the deck's hole (the rim round the water, the shallow water round the deep), never stacked
    for (const q of poolHoles) {
      const W0 = rectPoly(q.x0, q.z0, q.x1, q.z1), W1 = rectPoly(q.x0 + 0.5, q.z0 + 0.5, q.x1 - 0.5, q.z1 - 0.5);
      surfRect(q.x0 - 0.6, q.z0 - 0.6, q.x1 + 0.6 - 1e-3, q.z1 + 0.6 - 1e-3, surfOfHex("#f2efe6"));
      for (const R of subtractConvex(q.P, W0)) overlayPoly(slab, R, OVERLAY_BIAS, "#f2efe6");
      for (const R of subtractConvex(W0, W1)) overlayPoly(slab, R, OVERLAY_BIAS, "#3fa6c4");
      overlayPoly(slab, W1, OVERLAY_BIAS, "#58bcd4");
    }
    // a compound's yard is packed earth: a decal over its rectangle (the fence and the houses stand around it)
    for (const T of lay.compounds.concat(lay.towns.filter((q) => !q.blocks.length && q.compound && q.kind !== "mill"))) {     // (Wave 7b stage B: not the mill - its "yard" is the bridge deck: the decal lay on the banks under both deck ends as two tan wedges)
      const y = T.compound.yard, yc = T.theme === "ruin" ? "#8d8777" : T.compound.variant === "depot" ? "#6d6c68" : "#a98f62";      // (D2: dark packed earth / rubble / a depot's tarmac: the pale "#d9c18f" vanished into the haze)
      const nx = Math.max(1, Math.round((y[2] - y[0]) / 2.5)), nz = Math.max(1, Math.round((y[3] - y[1]) / 2.5));
      for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) quad(slab, y[0] + (y[2] - y[0]) * i / nx, y[1] + (y[3] - y[1]) * j / nz, y[0] + (y[2] - y[0]) * (i + 1) / nx, y[1] + (y[3] - y[1]) * (j + 1) / nz, OVERLAY_BIAS, yc);
    }
    // D2: crop fields beside the farmsteads and some homesteads - 24-32 x 14-20 m of alternating green and gold rows lying on the ground (decals: no draw call, no collider), on the side of
    // the fence where the ground is level and dry and no street, link or other compound is in the way; they are what turns a compound from "two houses on open grass" into a farm.
    // r6 ground: a field lies on the natural ground, so it is laid ON THE LATTICE - its rectangle snapped to lattice lines, every row one lattice row of cells
    // running the field's length, a strip of bare-earth headland across both ends: every cell is two lattice triangles, exactly the ground + OVERLAY_BIAS (the rows
    // used to be 1.5 m strips over one 30 m headland quad: 0.6 m over the dips, 2.5 cm over each other)
    const fieldRects = [];
    const FIELD_BLOCK = { rocks: 1.4, bush: 0.6, car: 3.0, container: 4.0, barrel: 0.6 }, fieldBlockers = [];
    for (const lists of [props, coverProps]) for (const k in FIELD_BLOCK) for (const it of lists[k] || []) fieldBlockers.push([it.x, it.z, FIELD_BLOCK[k] * (k === "car" || k === "container" ? 1 : it.s || 1) + 0.5]);
    for (const T of lay.compounds) {
      const C = T.compound, V = C.variant || "homestead", fr = city.TG.subRng(seed, T.id, "fld"), nF = T.theme === "ruin" || V === "depot" || V === "hamlet" ? 0 : V === "farmstead" ? 2 : (fr() < 0.5 ? 1 : 0);
      const b = C.bounds, mid = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2], order = [0, 1, 2, 3].sort(() => 0), pals = [["#86a34a", "#a9a041"], ["#b3a23d", "#8a9a45"], ["#6f9a47", "#b6a845"], ["#9db04e", "#c1ac45"]];
      for (let k = 3; k > 0; k--) { const j = Math.floor(fr() * (k + 1)); const t = order[k]; order[k] = order[j]; order[j] = t; }
      let made = 0;
      for (const side of order) {
        if (made >= nF) break;
        const long = 24 + fr() * 8, short = 14 + fr() * 6, horiz = side < 2, ww = horiz ? long : short, dd = horiz ? short : long, gap = 3.5;
        const fx0 = horiz ? mid[0] - ww / 2 : (side === 2 ? b[0] - gap - ww : b[2] + gap), fz0 = horiz ? (side === 0 ? b[1] - gap - dd : b[3] + gap) : mid[1] - dd / 2;
        // (r6) on the lattice: the corner snapped AWAY from the compound (the 3.5 m gap never shrinks), the size rounded to whole cells
        const ni = Math.max(4, Math.round(ww * LATK)), nj = Math.max(4, Math.round(dd * LATK));
        const ci0 = !horiz && side === 2 ? Math.floor(latL(fx0 + ww)) - ni : !horiz ? Math.ceil(latL(fx0)) : Math.round(latL(fx0));
        const cj0 = horiz && side === 0 ? Math.floor(latL(fz0 + dd)) - nj : horiz ? Math.ceil(latL(fz0)) : Math.round(latL(fz0));
        const x0 = latW(ci0), z0 = latW(cj0), x1 = latW(ci0 + ni), z1 = latW(cj0 + nj), fw = x1 - x0, fd = z1 - z0;
        let lo = 1e9, hi = -1e9, bad = false;
        for (let i = 0; i <= 4 && !bad; i++) for (let j = 0; j <= 4; j++) { const h = heightAt0(x0 + fw * i / 4, z0 + fd * j / 4); if (!(h - h === 0)) { bad = true; break; } if (h < lo) lo = h; if (h > hi) hi = h; }
        if (bad || lo < waterY + 1.2 || hi - lo > 2.4) continue;
        for (const q of cityRoadLog) { if (x1 > Math.min(q[0], q[2]) - q[4] / 2 - 4 && x0 < Math.max(q[0], q[2]) + q[4] / 2 + 4 && z1 > Math.min(q[1], q[3]) - q[4] / 2 - 4 && z0 < Math.max(q[1], q[3]) + q[4] / 2 + 4) { bad = true; break; } }
        if (bad) continue;
        for (const T2 of lay.compounds) { if (T2 === T) continue; const q = T2.compound.bounds; if (x1 > q[0] - 3 && x0 < q[2] + 3 && z1 > q[1] - 3 && z0 < q[3] + 3) { bad = true; break; } }
        if (bad) continue;
        for (const T2 of lay.towns) for (const bk of T2.blocks) if (x1 > bk.cx - 38 && x0 < bk.cx + 38 && z1 > bk.cz - 38 && z0 < bk.cz + 38) { bad = true; }
        if (bad) continue;
        for (const q of fieldRects) if (x1 > q[0] - 1 && x0 < q[2] + 1 && z1 > q[1] - 1 && z0 < q[3] + 1) { bad = true; break; }      // (r6: two compounds' fields never overlap)
        if (bad) continue;
        // (r6) a field is cleared ground: no rock, bush, car, container or barrel (scattered or rotation cover) on it - a low collider beside the rows held the feet
        // up to 0.4 m over the drawn field (the walk rule stands on a top <= 0.55 m from 0.3 m away)
        for (const q of fieldBlockers) if (q[0] + q[2] > x0 && q[0] - q[2] < x1 && q[1] + q[2] > z0 && q[1] - q[2] < z1) { bad = true; break; }
        if (bad) continue;
        const pal = pals[Math.floor(fr() * pals.length)];
        for (let j = 0; j < nj; j++) for (let i = 0; i < ni; i++) {
          const row = horiz ? j : i, end = horiz ? (i === 0 || i === ni - 1) : (j === 0 || j === nj - 1);
          quad(slab, latW(ci0 + i), latW(cj0 + j), latW(ci0 + i + 1), latW(cj0 + j + 1), OVERLAY_BIAS, end ? "#9b8660" : pal[row % 2]);      // (the headland: bare earth across both ends of the rows)
        }
        fieldRects.push([x0, z0, x1, z1]);
        city.landmarks.push({ kind: "field", town: T.id, x: (x0 + x1) / 2, z: (z0 + z1) / 2 });
        made++;
      }
    }
    // the links between towns: centre dashes too
    for (const l of lay.links) {
      const dx = l.bx - l.ax, dz = l.bz - l.az, len = Math.sqrt(dx * dx + dz * dz), ux = dx / len, uz = dz / len;
      if (Math.abs(ux) < 0.999 && Math.abs(uz) < 0.999) continue;                   // (a diagonal link has no axis-aligned dash)
      for (let t = 12; t + 3 <= len - 12; t += 6) {
        const ax = l.ax + ux * t, az = l.az + uz * t, bx = l.ax + ux * (t + 3), bz = l.az + uz * (t + 3);
        paintQuad(Math.min(ax, bx) - (Math.abs(uz) > 0.5 ? 0.1 : 0), Math.min(az, bz) - (Math.abs(ux) > 0.5 ? 0.1 : 0), Math.max(ax, bx) + (Math.abs(uz) > 0.5 ? 0.1 : 0), Math.max(az, bz) + (Math.abs(ux) > 0.5 ? 0.1 : 0));
      }
    }
    // D2: ONE mesh, not two: the paint (dashes, zebra stripes) lies on the road ribbon, the slab on the sidewalks and lots; the widest stripe reaches 4.03 m from a
    // street's axis and the sidewalk starts at 5.0, so the two never overlap and one polygon offset (-3) serves both (the court lines lie 1 cm over the court's lot)
    city.paintStats = { slabQuads: slab.idx.length / 6, paintQuads: paint.idx.length / 6, slabTris: slab.idx.length / 3, paintTris: paint.idx.length / 3 };
    const pb = slab.pos.length / 3;
    for (const k of ["pos", "nor", "col", "uv"]) for (const v of paint[k]) slab[k].push(v);
    for (const i of paint.idx) slab.idx.push(i + pb);
    slab.vmap.clear(); paint.vmap.clear();
    if (!slab.idx.length) return slab;
    const geo = overlayGeo(slab);
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.96, metalness: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
    mat.color.setScalar(GRADE.ground);                                                   // LC-04 (OD-2 G2): the town ground is ground too
    try { const gt = groundTex(aniso); mat.map = gt.map; mat.normalMap = gt.normal; mat.normalScale = new THREE.Vector2(0.3, 0.3); } catch (e) { /* flat vertex colour */ }
    if (LCFX) lcPatch(mat, { LC_CLOUD: "", LC_AO: "" });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true; mesh.castShadow = false; mesh.name = "city:ground";
    g.add(mesh);
    gndAdd(W, mesh, null, () => gndAttr(geo, lay, BH, SWW, gndKinds(GR, RING, PLAZA, LOTC, PARCEL_TONES)));
    return slab;
  }
  /** W10 GFX: colour -> surface kind of the town ground (a colour is one surface: buildCityGround paints by use) */
  function gndKinds(GR, RING, PLAZA, LOTC, TONES) {
    const lodge = mapId === "deepwood", K2 = [];
    const put = (hex, k) => { const c = new THREE.Color(hex); K2.push([c.r, c.g, c.b, k]); };
    put(RING, lodge ? GK_GRAVEL : mapId === "isla_viva" ? GK_PLANK : GK_WALK);
    put(PLAZA, lodge ? GK_EARTH : GK_PAVE);
    for (const t in TONES) TONES[t].forEach((h, i) => put(h, lodge ? GK_EARTH : !GR && (t === "yard" || (t === "town" && i % 2 === 1)) ? GK_ASPH : GK_PAVE));
    for (const l in LOTC) put(LOTC[l], l === "parking" || l === "gas" ? (lodge ? GK_GRAVEL : GK_ASPH) : l === "plaza" ? (lodge ? GK_GRAVEL : GK_PAVE) : l === "court" ? GK_PAINT : l === "pool" ? GK_NONE : GK_EARTH);
    put(GR ? GR.white : "#f2f0e6", GK_PAINT); put("#f2efe6", GK_PAINT); put("#3fa6c4", GK_NONE); put("#58bcd4", GK_NONE);
    put("#8d8777", GK_GRAVEL); put("#6d6c68", GK_ASPH); put("#a98f62", GK_EARTH);
    return K2;                                                              // (anything else - the crop rows, a headland - is earth)
  }
  /** (kind, block-local x, z, block no.) per vertex: 0..40 m = the parcels of its block, -3..0 / 40..43 = its sidewalk ring; outside a block the world position */
  function gndAttr(geo, lay, BH, SWW, kinds) {
    const P = geo.attributes.position.array, C2 = geo.attributes.color.array, n = P.length / 3, out = new Float32Array(n * 4), memo = new Map(), cells = new Map();
    let nb = 0;
    for (const T of lay.towns) for (const b of T.blocks) { nb++; const rec = [b.cx, b.cz, nb]; for (let i = Math.floor((b.cx - BH) / 16); i <= Math.floor((b.cx + BH) / 16); i++) for (let j = Math.floor((b.cz - BH) / 16); j <= Math.floor((b.cz + BH) / 16); j++) { const q = i + ":" + j; let a = cells.get(q); if (!a) cells.set(q, (a = [])); a.push(rec); } }
    for (let v = 0; v < n; v++) {
      const x = P[v * 3], z = P[v * 3 + 2], r = C2[v * 3], gg = C2[v * 3 + 1], b = C2[v * 3 + 2], ck = r + ":" + gg + ":" + b;
      let k = memo.get(ck);
      if (k === undefined) { k = GK_EARTH; for (const q of kinds) if (Math.abs(q[0] - r) + Math.abs(q[1] - gg) + Math.abs(q[2] - b) < 1e-5) { k = q[3]; break; } memo.set(ck, k); }
      let lx = x, lz = z, bn = 0;
      for (const q of cells.get(Math.floor(x / 16) + ":" + Math.floor(z / 16)) || []) if (Math.abs(x - q[0]) <= BH + 1e-3 && Math.abs(z - q[1]) <= BH + 1e-3) { lx = x - q[0] + BH - SWW; lz = z - q[1] + BH - SWW; bn = q[2]; break; }
      out[v * 4] = k; out[v * 4 + 1] = lx; out[v * 4 + 2] = lz; out[v * 4 + 3] = bn;
    }
    return new THREE.BufferAttribute(out, 4);
  }
  // roads, blocks and buildings on the minimap canvas (the HUD draws the town names from map.pois)
  function drawCityOnMinimap(ctx) {
    const S = 512 / SIZE, X = (x) => (x + HALF) * S;
    ctx.save && ctx.save();
    ctx.globalAlpha = 1;
    const MM = SAV.ground && SAV.ground.minimap ? SAV.ground.minimap : null;                  // Wave 7b: the resort / lodge minimap colours (Savanna: the literals below)
    for (const T of city.lay.towns) for (const b of T.blocks) { ctx.fillStyle = MM ? MM.block : T.kind === "core" ? "#e0d8bf" : "#cfc8b4"; ctx.fillRect(X(b.x0), X(b.z0), (b.x1 - b.x0) * S, (b.z1 - b.z0) * S); }
    ctx.fillStyle = "#34373c";
    for (const r of cityRoadLog) {
      const w = Math.max(2, r[4] * S * 0.75);
      if (Math.abs(r[2] - r[0]) >= Math.abs(r[3] - r[1])) ctx.fillRect(X(Math.min(r[0], r[2])) - w / 2, X(r[1]) - w / 2, Math.abs(r[2] - r[0]) * S + w, w);
      else ctx.fillRect(X(r[0]) - w / 2, X(Math.min(r[1], r[3])) - w / 2, w, Math.abs(r[3] - r[1]) * S + w);
    }
    ctx.fillStyle = "#6f6659";
    for (const a of cityBld) ctx.fillRect(X(a[0]), X(a[1]), Math.max(1, (a[2] - a[0]) * S), Math.max(1, (a[3] - a[1]) * S));
    // the compounds (7A2): the fenced yard as a pale square with a dark rim, a dot where the gate side is - 30 of them were invisible on the map
    ctx.lineWidth = 1;
    for (const T of city.lay.compounds) {
      const q = T.compound.bounds, w = Math.max(5, (q[2] - q[0]) * S), h = Math.max(5, (q[3] - q[1]) * S), cx = X((q[0] + q[2]) / 2) - w / 2, cz = X((q[1] + q[3]) / 2) - h / 2;
      ctx.fillStyle = "#e6d2a0"; ctx.fillRect(cx, cz, w, h);
      ctx.strokeStyle = "#5e4f3a"; ctx.strokeRect(cx + 0.5, cz + 0.5, w - 1, h - 1);
      ctx.fillStyle = "#6f6659"; ctx.fillRect(cx + w / 2 - 1.5, cz + h / 2 - 1.5, 3, 3);
    }
    ctx.restore && ctx.restore();
  }
  // grass tufts keep off the city: a 4 m mask of every block (with its roads), street, link, compound yard and building
  function buildCityMask() {
    const M = 400, m = new Uint8Array(M * M), cs = SIZE / M;
    const mark = (x0, z0, x1, z1) => {
      const i0 = Math.max(0, Math.floor((x0 + HALF) / cs)), i1 = Math.min(M - 1, Math.floor((x1 + HALF) / cs)), j0 = Math.max(0, Math.floor((z0 + HALF) / cs)), j1 = Math.min(M - 1, Math.floor((z1 + HALF) / cs));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) m[j * M + i] = 1;
    };
    for (const T of city.lay.towns) for (const b of T.blocks) mark(b.x0 - 5, b.z0 - 5, b.x1 + 5, b.z1 + 5);
    for (const r of cityRoadLog) { const hw = r[4] / 2 + 1; mark(Math.min(r[0], r[2]) - hw, Math.min(r[1], r[3]) - hw, Math.max(r[0], r[2]) + hw, Math.max(r[1], r[3]) + hw); }
    for (const T of city.lay.compounds.concat(city.lay.towns.filter((q) => !q.blocks.length && q.compound))) { const q = T.compound.bounds; mark(q[0] - 2, q[1] - 2, q[2] + 2, q[3] + 2); }
    for (const a of cityBld) mark(a[0] - 2, a[1] - 2, a[2] + 2, a[3] + 2);
    // (Wave 8 fix round, lane K1) and the trodden approach of every street / back door of a furnished house: 6 m out, 4 m wide. A room's floor seen from above
    // shows the ground through its doorway well past the 2 m ring (interiorcheck grass-indoors: a crater-rim ruin room on the slope, 255 px of tufts)
    // ... and round a house whose ground falls away below its floor (a terrace on a slope: the crater-rim village): a window or a doorway on the downhill side
    // looks down past the 2 m ring at grass far below the floor (grass-indoors: volcano_rim@p40.f0r0 255 px) - the ring widens 2 m per metre of drop (<= 10 m)
    for (const H of houses) {
      const a = H.aabb, y = H.y0;
      let lo = Infinity;
      for (const [sx, sz] of [[a.min[0] - 3, a.min[2] - 3], [a.max[0] + 3, a.min[2] - 3], [a.min[0] - 3, a.max[2] + 3], [a.max[0] + 3, a.max[2] + 3], [(a.min[0] + a.max[0]) / 2, a.min[2] - 3], [(a.min[0] + a.max[0]) / 2, a.max[2] + 3], [a.min[0] - 3, (a.min[2] + a.max[2]) / 2], [a.max[0] + 3, (a.min[2] + a.max[2]) / 2]]) lo = Math.min(lo, heightAt0(sx, sz));
      const drop = y - lo;
      if (drop > 0.5) { const M = Math.min(10, 2 + 2 * drop); mark(a.min[0] - M, a.min[2] - M, a.max[0] + M, a.max[2] + M); }
    }
    for (const H of houses) for (const d of H.doors) {
      if (!d.rooms || d.rooms[1] != null || d.floor !== 0) continue;
      let nx = d.nx || 0, nz = d.nz || 0;
      if (d.out) { const ox = d.out[0] - d.x, oz = d.out[1] - d.z, l = Math.hypot(ox, oz); if (l > 1e-6) { nx = ox / l; nz = oz / l; } }
      const ex = d.x + nx * 6, ez = d.z + nz * 6, wx = Math.abs(nz) * 2 + 0.5, wz = Math.abs(nx) * 2 + 0.5;
      mark(Math.min(d.x, ex) - wx, Math.min(d.z, ez) - wz, Math.max(d.x, ex) + wx, Math.max(d.z, ez) + wz);
    }
    return m;
  }
  // The district meshes (every town and compound has one per texture kind, with its own bounding sphere): three already frustum-culls them, so what is left is
  // the DISTANCE: beyond 1,100 m the fog has taken 95 % of a district (FogExp2 0.0019) and it is not drawn at all, and a district more than 170 m from the camera
  // casts no shadow (the sun's shadow camera covers +-55 m around the player; a mesh outside it was already culled from that pass, this also keeps a spectator's
  // or the plane's far camera from re-drawing every district's walls into the depth map). Checked twice a second, for the districts only (~40 meshes).
  function installCityCull() {
    const meshes = [];
    g.traverse((o) => { if (o.isMesh && o.userData.district) { if (!o.geometry.boundingSphere) o.geometry.computeBoundingSphere(); meshes.push(o); } });
    // Wave 7b stage B: the kit's instanced meshes get the same 170 m shadow test (a kit district far from the camera cast into the shadow pass whenever its sphere touched the
    // sun's shadow box: Savanna s31337's endgame view drew the Mall's kit 5 times in the shadow pass). [world x, y, z, r] of each mesh's own instance sphere (citykit computes it
    // tight: the box of its instance centres + the farthest instance), and the cast flag citykit gave it (buildings and cars cast, small props never do).
    const kitM = [];
    g.traverse((o) => {
      if (!o.isInstancedMesh || !o.userData.kitDistrict || !o.boundingSphere || !o.castShadow) return;
      o.updateWorldMatrix(true, false);
      const c = o.boundingSphere.center.clone().applyMatrix4(o.matrixWorld);
      kitM.push([o, c.x, c.y, c.z, o.boundingSphere.radius]);
    });
    if (!meshes.length && !kitM.length) return;
    let t = 9;
    trackUpdater((dt) => {
      t += dt; if (t < 0.5) return; t = 0;
      const cam = W.camera; if (!cam) return;
      for (let i = 0; i < kitM.length; i++) {
        const k = kitM[i], dx = k[1] - cam.position.x, dy = k[2] - cam.position.y, dz = k[3] - cam.position.z;
        k[0].castShadow = Math.sqrt(dx * dx + dy * dy + dz * dz) - k[4] < 170;
      }
      for (const m of meshes) {
        const bs = m.geometry.boundingSphere, dx = bs.center.x - cam.position.x, dy = bs.center.y - cam.position.y, dz = bs.center.z - cam.position.z;
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz) - bs.radius;
        m.visible = d < TIER_Q.distD;                     // (1,100 m; high 1,300, ULTRA 1,750)
        // (Wave 7b: a compound cell's sphere spans its 600 m cell, so the 170 m test passed from anywhere near it and the shadow pass drew every compound of the cell (15 k
        //  triangles of a Coco Village street view's shadow map for compounds 300 m away): a themed cell casts when one of ITS compounds is within 170 m)
        const P = m.userData.parts;
        let ds = d;
        if (P) { ds = Infinity; for (const p of P) { const e = Math.hypot(p[0] - cam.position.x, p[1] - cam.position.z) - p[2]; if (e < ds) ds = e; } }
        m.castShadow = !m.userData.noCast && ds < 170;          // (K1 re-run: a district's no-shadow twin never casts)
      }
    });
  }
  // citykit: the shells, lights, hydrants, benches, planters and parked cars of every district. Colliders come back in list order (a pure function of the list,
  // identical on every client whether or not the GLBs load) and join the map's; a type whose GLB fails is drawn as its collider boxes.
  async function placeCityKit() {
    const { CK, lay } = city;
    if (!city.kit.length) return;
    const tier = W.settings && W.settings.graphics;
    const kit = CK.createCityKit({ THREE, kernel: W.kernel, assetBase: W.assetBase || "", detail: kitDetailFor(TIER), farLook: W10V });   // (C-GFX / D10: the facade detail is 0 on low; r5/world: the far skyline's windows / shades on desktop medium+)
    W._cityKit = kit;
    const districts = {};
    for (const it of city.kit) if (!districts[it.district]) districts[it.district] = { theme: "city" };
    let res;
    try { res = await kit.place(city.kit, { parent: g, districts, draw: tier === "ultra-low" ? false : undefined }); }
    catch (e) { console.warn("[maps] citykit place failed, the city draws without its kit:", e && e.message || e); res = await kit.place(city.kit, { draw: false }); }
    // (Wave 9: re-made with THIS file's mkCollider - the door / dslab fields - so the kit's boxes share the one hidden class of every other collider)
    for (const c of res.colliders) colliders.push(mkCollider(c.kind, c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ, c.dir, c.prop, c.idx, c.hp));
    city.kitStats = { entries: city.kit.length, colliders: res.colliders.length, failed: res.failed, skipped: res.skipped, districts: res.districts.length };
    void lay;
  }

  // ── unnamed inter-POI landmarks ───────────────────────────────────────────
  // Summing pi*r^2 over Isla Viva's eight POIs gives 271,200 m2 = 10.6% of the
  // 2.56 km2 map, and every structure-emitting call in this file is anchored to a
  // pois[i] — so 89% of the square had no built content at all beyond sky islands
  // and loose loot points. Rotations were a walk across nothing. These are drawn
  // ONLY from generators that already exist, are seeded off the same rng, and are
  // recorded in `landmarks` so scatterTrees does not grow a pine through the roof.
  // MUST be called after every poi() and BEFORE that branch's scatterTrees block.
  // (Wave 8 fix round, lane K1) FREE WALL FRAGMENTS NEVER MEET. A fragment at a free yaw collides as a stepped chain of ~1 m AABBs (boxColliders), and two
  // fragments that touch or cross (a T, a V, an X) leave junction pockets narrower than a capsule where the chains of BOTH walls overlap a body: a bot that came
  // down into one (a glider has no side collision) stood inside the chain with every way out but one blocked by the other wall (verify_b: Savanna seed 51002,
  // a ruin's two fragments in a T at (489, -153), a bot wedged ~200 s). Every fragment keeps its draws; where its footprint grown by FRAG_GAP / 2 meets an
  // earlier fragment of the same cluster it is pushed away from the cluster's centre in 0.75 m steps (no draw) until it clears (cover stays, the junction goes).
  const FRAG_GAP = 1.2;                                                     // > the capsule's 0.9 m: the gap between two fragments is a walkway, not a pocket
  function fragClearOf(list, x, z, w, d, rot) {
    const c = Math.cos(rot), s = Math.sin(rot), ax = [[c, -s], [s, c]];          // the fragment's local x / z axes in the world (three's rotateY)
    for (const f of list) {
      const axes = ax.concat(f.ax);
      let sep = false;
      for (const n of axes) {
        const ra = (w / 2) * Math.abs(ax[0][0] * n[0] + ax[0][1] * n[1]) + (d / 2) * Math.abs(ax[1][0] * n[0] + ax[1][1] * n[1]);
        const rb = (f.w / 2) * Math.abs(f.ax[0][0] * n[0] + f.ax[0][1] * n[1]) + (f.d / 2) * Math.abs(f.ax[1][0] * n[0] + f.ax[1][1] * n[1]);
        if (Math.abs((f.x - x) * n[0] + (f.z - z) * n[1]) > ra + rb + FRAG_GAP) { sep = true; break; }
      }
      if (!sep) return false;
    }
    return true;
  }
  /** the spot a fragment of the cluster `list` (centre ox, oz) stands at: (x, z) when it clears the others, else pushed outward; recorded in list. null = no room */
  function fragSpot(list, ox, oz, x, z, w, d, rot) {
    let dx = x - ox, dz = z - oz;
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) { dx = Math.cos(rot); dz = -Math.sin(rot); } else { dx /= l; dz /= l; }
    for (let k = 0; k <= 16; k++) {
      const px = x + dx * 0.75 * k, pz = z + dz * 0.75 * k;
      if (fragClearOf(list, px, pz, w, d, rot)) { list.push({ x: px, z: pz, w, d, ax: [[Math.cos(rot), -Math.sin(rot)], [Math.sin(rot), Math.cos(rot)]] }); return [px, pz]; }
    }
    return null;
  }
  function minorLandmarks(n, wallCs, roofC, opts) {
    opts = opts || {};
    const minH = opts.minH != null ? opts.minH : waterY + 1.0;
    let placed = 0;
    for (let tries = 0; tries < n * 14 && placed < n; tries++) {
      const x = (rng() * 2 - 1) * (HALF - 90), z = (rng() * 2 - 1) * (HALF - 90);
      if (baseH(x, z) < minH) continue;
      if (nearPoi(x, z, 60) || inCity(x, z, 40)) continue;
      let tooClose = false;
      for (const l of landmarks) { if (Math.hypot(x - l.x, z - l.z) < 120) { tooClose = true; break; } }
      if (tooClose) continue;
      landmarks.push({ x, z, r: 22 });
      placed++;
      const kind = Math.floor(rng() * 5), y = heightAt0(x, z);
      if (kind === 0) {
        house(x, z, 6 + rng() * 2, 5 + rng() * 1.5, Math.floor(rng() * 4) * Math.PI / 2, wallCs[0], roofC, null);
      } else if (kind === 1) {                              // two-hut camp
        hut(x, z, 5, 4.4, 0, wallCs[0], null);
        hut(x + 9 + rng() * 4, z + 6, 4.5, 4, 0, wallCs[1 % wallCs.length], null);
      } else if (kind === 2) {
        rangerTower(x, z, wallCs[1 % wallCs.length], null);
      } else if (kind === 3) {                              // ruin — same fragment pattern as Rubble Row
        const frags = [];
        for (let i = 0; i < 4; i++) {
          const rx0 = x + (rng() - 0.5) * 14, rz0 = z + (rng() - 0.5) * 14;
          const fw = 3.5 + rng() * 3, fh = 2.2 + rng() * 1.4, fc = shade(wallCs[0], 0.8 + Math.floor(rng() * 4) * 0.1), fr = rng() * Math.PI;   // same draws, same order
          const sp = fragSpot(frags, x, z, rx0, rz0, fw, 0.5, fr);         // (K1: never a junction with the ruin's other fragments)
          if (!sp) continue;
          const rx = sp[0], rz = sp[1], ry2 = heightAt0(rx, rz);
          addBox(rx, Math.min(ry2 + 1.1, lowGround(rx, rz, fw, 0.5, fr) + fh / 2), rz, fw, fh, 0.5, fc, { rotY: fr });
        }
        if (!city || openSpot(x, y + 0.5, z)) loot(x, y + 0.5, z, null);
      } else {                                              // fenced paddock (solid since r5/walls; a 4 m gate on the +Z side so it never traps)
        const F = 11, fh = 1.0;
        addFenceSquareGated(x, z, F, fh, 0.2, "#9a7a4a", 4);
        hut(x, z, 4.5, 4, 0, wallCs[0], null);
      }
      const lx = x + (rng() - 0.5) * 16, lz = z + (rng() - 0.5) * 16;
      if (!city || openSpot(lx, heightAt0(lx, lz) + 0.5, lz)) loot(lx, heightAt0(lx, lz) + 0.5, lz, null);          // (Savanna: never inside a wall of the landmark itself)
      if (rng() < 0.25 && (!city || openSpot(x + 8, heightAt0(x + 8, z) + 0.6, z))) chest(x + 8, heightAt0(x + 8, z) + 0.6, z, null);
    }
  }
  // ── hero landmarks (one distinctive silhouette per biome, like Final Drop's
  //    lighthouse / domes) — procedural, textured via the batch, with a base chest.
  // The most memorable silhouette on the map used to be six stacked SOLID boxes —
  // visible from anywhere and impossible to do anything with, which inverts the
  // reason a landmark is valuable. Each band is now a shell of 4 slabs around a
  // hollow core with a door at the base, so it is an enclosed room a fight can be
  // predicted inside. Deliberately NOT stairs to the light room: the shaft tapers
  // to 2.7 m by the top band, which only fits a ~66-degree flight — a wall you
  // happen to be able to walk up. The interior loot is on the floor.
  function lighthouse(x, z, poi) {
    const H = 22, seg = 6, sh = H / seg, T = 0.4;
    const y = groundPad(x, z, 3.5, 3.5, { gen: "lighthouse" });          // C-PAD: the 6.2 m base band on one level
    for (let i = 0; i < seg; i++) {
      // (Wave 7b, S1 request, applied in stage C) the TOP band keeps the width of the band under it: tapered, it left a 0.35 m ledge on band 4's wall tops (19.4 m up) roofed by the
      // 4 m light room 3.6 m above - navcheck's room survey reads that unreachable ledge as a 4th-storey ROOM the planner can never reach (isla_viva seed 21: top-floor-paths 0/4 there)
      const w = 6.2 - Math.min(i, seg - 2) * 0.7, hw = w / 2, c = i % 2 ? "#dcdcdc" : "#c23b3b", cy = y + i * sh + sh / 2;
      if (i === 0) {                                    // door gap on the -Z face of the bottom band
        const dw = 1.5, sw = (w - dw) / 2;
        addBox(x - (dw + sw) / 2, cy, z - hw, sw, sh + 0.12, T, c);
        addBox(x + (dw + sw) / 2, cy, z - hw, sw, sh + 0.12, T, c);
        addBox(x, y + sh - 0.35, z - hw, dw, 0.7, T, c);
      } else addBox(x, cy, z - hw, w, sh + 0.12, T, c);
      addBox(x, cy, z + hw, w, sh + 0.12, T, c);
      addBox(x - hw, cy, z, T, sh + 0.12, w, c);
      addBox(x + hw, cy, z, T, sh + 0.12, w, c);
    }
    addBox(x, y + H + 1.2, z, 4, 2.4, 4, "#2a3138");                    // light room
    addBox(x, y + H + 1.2, z, 3, 1.3, 3, "#fff2b0", { collide: false }); // the light
    lampPts.push({ x, y: y + H + 1.2, z });
    addBox(x, y + H + 2.7, z, 5, 0.6, 5, shade("#2a3138", 0.8));        // cap
    chest(x, y + 0.6, z, poi); loot(x - 4, y + 0.5, z, poi); loot(x, y + 0.5, z, poi);
  }
  function waterTower(x, z, poi) {
    const legH = 12;
    const y = groundPad(x, z, 3.5, 3.5, { gen: "waterTower" });          // C-PAD: the four legs (+-3 m) on one level
    for (const [dx, dz] of [[-3, -3], [3, -3], [-3, 3], [3, 3]]) addStilt(x + dx, z + dz, 0.5, y + legH, "#8a8378", true);   // each leg reaches the ground under ITSELF
    addBox(x, y + legH * 0.55, z - 3, 6.6, 0.3, 0.3, "#8a8378", { collide: false });
    addBox(x, y + legH * 0.55, z + 3, 6.6, 0.3, 0.3, "#8a8378", { collide: false });
    addBox(x, y + legH + 2.6, z, 8.2, 5.2, 8.2, "#b6ad8c");            // tank
    addBox(x, y + legH + 5.5, z, 8.8, 1, 8.8, shade("#b6ad8c", 0.78)); // roof
    chest(x, y + 0.6, z, poi); loot(x + 5, y + 0.5, z, poi);
  }
  // Was a SOLID 8x8x11 block plus a solid bell tower — the biggest silhouette on
  // Deepwood and you could not get inside it. Four walls around an 8 x 11 nave with
  // a door at each gable end, and a ramp inside the bell tower up to a deck.
  // LC-90 (P3): Deepwood had no map-scale landmark (Isla Viva has the lighthouse and the volcano, Savanna the downtown skyline, the water tower and the crane;
  // Deepwood's tallest thing was the 18 m chapel tower, lost among 15 m pines). A FIRE LOOKOUT on the highest free hill of the forest half: four 0.5 m timber
  // legs to a 29 m cab, cross-braced on every face, a glazed cab (its windows the warm emissive the lamps use, so it reads from the plane at dusk too), a
  // hipped roof and a mast. The cab is a SOLID block (no room nobody can reach: navcheck's room survey), the legs are exact colliders, the braces cosmetic.
  // A chest stands between the legs. Placed by a deterministic search (no random draw: the world stream is untouched): a 40 m grid over the forest half,
  // within 520 m of the centre, dry, below the rocky tops, clear of towns / POIs / roads / landmarks, nearly flat across 10 m; the highest wins. The trees, bushes and rocks the scatter
  // put within 7 m of it are dropped (drop flag: finalizeProps' own path, no stream change). WORLD CHANGE (colliders, one chest, dropped props): the
  // MAP_GEN_VERSION bump is the integrator's.
  function lookoutTower() {
    let best = null;
    for (let gx = -HALF + 140; gx <= HALF - 140; gx += 40) for (let gz = -60; gz <= HALF - 140; gz += 40) {
      const h = baseH(gx, gz);
      if (gx * gx + gz * gz > 520 * 520) continue;                                   // (inside the playable heart: a beacon on the map's rim orients nobody)
      if (h < waterY + 4 || h > 40 || (best && h <= best.h)) continue;
      if (nearPoi(gx, gz, 45) || nearLandmark(gx, gz) || cityBlocks(gx, gz, 40)) continue;
      let lm = false;
      for (const l of landmarks) if (Math.hypot(gx - l.x, gz - l.z) < (l.r || 20) + 40) { lm = true; break; }
      if (lm) continue;
      let flat = true;
      for (const [ox, oz] of [[5, 0], [-5, 0], [0, 5], [0, -5], [5, 5], [-5, -5], [5, -5], [-5, 5]]) if (Math.abs(baseH(gx + ox, gz + oz) - h) > 2.2) { flat = false; break; }
      if (!flat) continue;
      let road = false;
      for (const r of roadQueue) {
        const dx = r.x1 - r.x0, dz = r.z1 - r.z0, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((gx - r.x0) * dx + (gz - r.z0) * dz) / L2));
        if (Math.hypot(gx - r.x0 - dx * t, gz - r.z0 - dz * t) < r.width / 2 + 14) { road = true; break; }
      }
      if (road) continue;
      best = { x: gx, z: gz, h };
    }
    if (!best) return null;
    const x = best.x, z = best.z, LEG = 2.7, LT = 0.5, TOP = 29, CAB = 3.2, W2 = 7.0;
    const y = groundPad(x, z, 4.6, 4.6, { gen: "lookout" });
    const C_TIM = "#6e4a2c", C_TIM2 = "#5a3b22", C_CAB = "#8a5a33", C_ROOF = "#3f3a36", NC = { collide: false };
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addBox(x + sx * LEG, y + TOP / 2 - 0.3, z + sz * LEG, LT, TOP + 0.6, LT, C_TIM, { tex: "plank" });   // (0.3 m into the ground)
    // cross bracing on the four faces, 5 storeys (cosmetic boards: thin, a capsule never needs to stand on one)
    const BR = [0, 5.8, 11.6, 17.4, 23.2, TOP - 0.4];
    for (let k = 0; k + 1 < BR.length; k++) {
      const ya = y + BR[k], yb = y + BR[k + 1];
      for (const f of [[-1, -1, 1, -1], [1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1]]) {
        const ax = x + f[0] * LEG, az = z + f[1] * LEG, bx = x + f[2] * LEG, bz = z + f[3] * LEG;
        addFenceBoard(ax, ya, az, bx, yb, bz, 0.22, 0.14, C_TIM2);
        addFenceBoard(bx, ya, bz, ax, yb, az, 0.22, 0.14, C_TIM2);
        addFenceBoard(ax, yb, az, bx, yb, bz, 0.26, 0.16, C_TIM2);              // the girt at each storey
      }
    }
    // the cab: a solid block (floor to roof plate) with a glazed band and a catwalk ledge under it
    addBox(x, y + TOP + 0.15, z, W2 + 1.6, 0.3, W2 + 1.6, C_TIM2, { tex: "plank" });                          // catwalk deck
    addBox(x, y + TOP + 0.3 + 0.45, z, W2, 0.9, W2, C_CAB, { tex: "plank" });                                // lower wall
    addBox(x, y + TOP + 1.2 + 0.75, z, W2 - 0.1, 1.5, W2 - 0.1, "#ffe9a8", NC);                             // the windows (lit glass band)
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) addBox(x + sx * (W2 / 2 - 0.12), y + TOP + 1.95, z + sz * (W2 / 2 - 0.12), 0.26, 1.5, 0.26, C_CAB, NC);   // corner posts
    addBox(x, y + TOP + 1.2 + 0.75, z, W2 - 0.4, 1.5, W2 - 0.4, C_CAB);                                     // (the collider body inside the glass)
    addBox(x, y + TOP + CAB - 0.25, z, W2 + 0.2, 0.5, W2 + 0.2, C_CAB, { tex: "plank" });                    // eaves plate
    for (const sx of [-1, 1]) addBox(x + sx * (W2 / 2 + 0.75), y + TOP + 0.75, z, 0.08, 0.9, W2 + 1.6, C_TIM2, NC);   // catwalk rails
    for (const sz of [-1, 1]) addBox(x, y + TOP + 0.75, z + sz * (W2 / 2 + 0.75), W2 + 1.6, 0.9, 0.08, C_TIM2, NC);
    coneAt(x, y + TOP + CAB, z, (W2 + 1.4) * 0.72, 2.6, 4, C_ROOF, Math.PI / 4, "shingle");                   // hipped roof
    addBox(x, y + TOP + CAB + 4.7, z, 0.16, 9.8, 0.16, "#9a9a96", NC);                                      // mast: stepped on the eaves plate, up through the roof (it stood on the cone's apex: placementcheck structure-contact read a 2.6 m hover)
    addBox(x, y + TOP + CAB + 2.6 + 7.1, z, 0.5, 0.5, 0.5, "#ffe9a8", NC);                                  // the beacon
    chest(x, y + 0.4, z, null);
    // the scatter's props under it go (finalizeProps drops a `drop` entry): nothing grows through the legs or the bracing
    for (const kind in props) for (const it of props[kind]) if (Math.abs(it.x - x) < 7 && Math.abs(it.z - z) < 7) it.drop = 1;
    lookout = { x, z, y, top: y + TOP + CAB + 2.6 + 7.4 };
    return lookout;
  }
  let lookout = null;
  function steeple(x, z, poi) {
    const T = 0.4, NW = 8, ND = 11, WH = 8, dw = 2;
    const y = groundPad(x, z - 0.5, 4.6, 6.5, { gen: "steeple" });       // C-PAD: nave + bell tower (x +-4.3, z -6.8 .. +5.9)
    const sw = (NW - dw) / 2;
    for (const sz of [-1, 1]) {                                         // gable ends, door gap in each
      addBox(x - (dw + sw) / 2, y + WH / 2, z + sz * ND / 2, sw, WH, T, "#8f8a80");
      addBox(x + (dw + sw) / 2, y + WH / 2, z + sz * ND / 2, sw, WH, T, "#8f8a80");
      addBox(x, y + WH - 1.6, z + sz * ND / 2, dw, 3.2, T, "#8f8a80");  // over the 4.8 m doorway
    }
    addBox(x - NW / 2, y + WH / 2, z, T, WH, ND, "#8f8a80");            // nave sides
    addBox(x + NW / 2, y + WH / 2, z, T, WH, ND, "#8f8a80");
    addBox(x, y + 8.6, z, 8.6, 1, 11.6, "#7a4a2a");                     // roof
    // Bell tower is a SHELL rather than 18 m of solid stone — its ground floor opens
    // into the nave, so the interior is one connected room. Deliberately NOT ramped
    // to the belfry: a 4.2 m footprint can only fit a ~70-degree flight, which reads
    // as a wall you happen to be able to walk up. The reward stays on the floor.
    const TW = 4.2, TH = 18, tz = z - 4.5;
    addBox(x, y + 9, tz - TW / 2, TW, TH, T, "#9a9488");
    addBox(x - TW / 2, y + 9, tz, T, TH, TW, "#9a9488");
    addBox(x + TW / 2, y + 9, tz, T, TH, TW, "#9a9488");
    addBox(x, y + 13.5, tz + TW / 2, TW, 9, T, "#9a9488");              // open below y+9 so the nave feeds it
    // The tapered spire's first stage (3.2 m wide) hovered 0.15 m over the shell's top AND sat inside the 4.2 m shell's hollow, touching nothing: a
    // belfry cap (4.6 m, resting on the wall tops at y+18) now carries it, and the stages overlap the cap and each other.
    addBox(x, y + 18.15, tz, TW + 0.4, 0.3, TW + 0.4, "#8a8478", { collide: false });
    for (let i = 0; i < 4; i++) addBox(x, y + 19 + i * 1.6, tz, 3.2 - i * 0.75, 1.7, 3.2 - i * 0.75, "#6a4028", { collide: false });  // tapered spire (cosmetic cap)
    chest(x, y + 0.6, z, poi); loot(x, y + 0.5, z, poi); loot(x + 4, y + 0.5, z, poi);
  }
  // a farm: a fenced field of crop rows + a red barn (hay-ramp roof chest) + a silo.
  // Gives the "Farm" POIs actual farmland (they had farm names but no farm geometry).
  function farmland(p, opts) {
    opts = opts || {};
    const R = p.r * 0.75, cx = p.x, cz = p.z, minH = opts.minH != null ? opts.minH : 0.6;
    const N = 8, step = (R * 1.5) / N;                                   // crop-row grid of low bushes
    for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
      const x = cx - R * 0.75 + i * step + (rng() - 0.5), z = cz - R * 0.75 + j * step + (rng() - 0.5);
      const y = heightAt0(x, z);
      if (baseH(x, z) < minH) continue;
      props.bush.push({ x, y, z, s: 0.45 + rng() * 0.3, ry: rng() * Math.PI });
    }
    const bx = cx + R * 0.9, bz = cz;
    if (baseH(bx, bz) >= minH) {
      const by = groundPad(bx, bz, 4.6, 6.6, { gen: "farmland" });         // C-PAD: the barn (8.5 x 12.5 roof) on one level
      // Was a SOLID 8 x 4.8 x 12 box whose only affordance was the hay ramp to a
      // roof chest — the barn you can see from the whole field and not walk into.
      // Four walls around the same footprint with a 3 m cart door on the +Z gable,
      // plus a hayloft slab at by+2.6 reached by the existing hay ramp (addSlabHole
      // so the ramp is not dead-ended into the loft's underside).
      const BW = 8, BD = 12, BH = 4.8, BT = 0.35, cart = 3, bs = (BW - cart) / 2;
      addBox(bx, by + BH / 2, bz - BD / 2, BW, BH, BT, "#b0623c");       // back gable
      addBox(bx - BW / 2, by + BH / 2, bz, BT, BH, BD, "#b0623c");       // sides
      addBox(bx + BW / 2, by + BH / 2, bz, BT, BH, BD, "#b0623c");
      addBox(bx - (cart + bs) / 2, by + BH / 2, bz + BD / 2, bs, BH, BT, "#b0623c");   // front, L of cart door
      addBox(bx + (cart + bs) / 2, by + BH / 2, bz + BD / 2, bs, BH, BT, "#b0623c");   // front, R
      addBox(bx, by + BH - 0.6, bz + BD / 2, cart, 1.2, BT, "#b0623c");  // header over the 3.6 m opening
      addBox(bx, by + 2.6, bz - 3, BW - BT * 2, 0.3, 6, shade("#b0623c", 0.9));       // hayloft over the back half
      // loft ramp: foot on the barn floor, top 0.2 m ONTO the loft slab (it ended 0.25 m short of it)
      addRampSnap(bx, bz, 2.2, by + 2.75, 5.5, 3, "#8a4d2f", { keepRun: true });             // face = the loft slab's front edge (z = bz)
      addBox(bx, by + 5.4, bz, 8.5, 1.2, 12.5, shade("#b0623c", 0.8));   // barn roof
      // The hay ramp used to start at bz+7 and run 9 m, which put its top INSIDE the
      // barn — fine against a solid block, but it now cuts straight through the cart
      // door and the front gable. Pushed out so its top lands at the wall face.
      // The roof slab is 1.2 m thick (by+4.8 .. by+6.0) but the ramp stopped at by+5.1, 0.9 m under its top, against its side face (STEP_UP is
      // 0.55) and the chest was authored INSIDE the slab: the ramp now lands on the roof top, 0.3 m onto the slab, and the chest sits on it.
      addRampSnap(bx, bz + 6.25, 3, by + 6.0, 9, 3, "#8a4d2f");          // hay ramp to the roof chest; face = the roof slab's front edge (z = bz + 6.25)
      chest(bx, by + 6.6, bz, p.id);
      loot(bx, by + 0.5, bz + 3, p.id); loot(bx, by + 3.1, bz - 3, p.id);   // barn floor + hayloft
      const sx = bx, sz = bz - 15, sy = groundPad(sx, sz, 2.6, 2.6, { gen: "farmland" });   // the silo
      addBox(sx, sy + 5, sz, 4, 10, 4, "#c8b48a");                       // silo
      addBox(sx, sy + 10.4, sz, 4.6, 1.2, 4.6, shade("#c8b48a", 0.72));
    }
    const F = R * 0.95, fh = 1.0;                                        // field fence (solid since r5/walls, a 4 m gate on +Z); follows the ground in 3 m panels
    addFenceSquareGated(cx, cz, F, fh, 0.2, "#9a7a4a", 4);
    // per-chest ground sample — Meadow Farm measured the worst floaters in the game
    // (27% of its chests over 1 m up, worst case 5.3 m) off the POI-centre height
    for (let i = 0; i < 2; i++) {
      const kx = cx + (rng() - 0.5) * R, kz = cz + (rng() - 0.5) * R;
      chest(kx, heightAt0(kx, kz) + 0.6, kz, p.id);
    }
  }

  if (mapId === "isla_viva") {
    const C_BAMBOO = "#c9a86a", C_STONE = "#8f8a80", C_WOODP = "#a8794f";
    poi("palm_bay", "Palm Bay", -520, 90, 90);
    poi("coco_village", "Coco Village", -60, 350, 110);
    poi("volcano_rim", "Volcano Rim", 40, -60, 130);
    poi("shipwreck", "Shipwreck Cove", 470, -430, 95);
    poi("cliff_temples", "Cliff Temples", 480, 60, 110);
    poi("lagoon_docks", "Lagoon Docks", 120, 620, 100);
    poi("jungle_market", "Jungle Market", -350, -380, 100);
    poi("banana_farm", "Banana Farm", -340, 360, 90);   // pulled inland — the old -430,480 sat on the waterline (farmland skipped)
    // Snap the INLAND POIs onto land before anything is built on them (see
    // snapPoiToLand). Shipwreck Cove and Lagoon Docks are deliberately coastal — a
    // hull and a stilt hut on a pier — and Volcano Rim is always ~50 m up, so those
    // three are left where the table puts them. pois[] is only read afterwards
    // (bots.js, the drop-screen heat map, the minimap), so each picks up the move.
    for (const id of ["palm_bay", "coco_village", "cliff_temples", "jungle_market", "banana_farm"]) {
      const p = pois.find((q) => q.id === id);
      if (p) snapPoiToLand(p, waterY + 0.8);
    }
    // WAVE 7b: the resort towns, the docks village and the crater-rim village come from towngen like Savanna's city (see the city section above). The Cliff Temples keep and its
    // five cubes stay where the table put them (`keepAt`, the POI's spot before the layout moves it): the layout keeps its 36 x 28 m clear and the cubes are drawn first and
    // dropped where they would stand in a street or a yard (the draw-then-reject rule). A page whose towngen.js did not load plays the pre-7b layout below.
    const keepAt = { x: pois[4].x, z: pois[4].z, r: pois[4].r, id: pois[4].id, on: baseH(pois[4].x, pois[4].z) > waterY + 0.8 };
    if (keepAt.on) cityReserveExtra.push([keepAt.x - 17, keepAt.z - 14, keepAt.x + 19, keepAt.z + 14]);
    city = await prepareCity();
    if (city) { registerCityRoads(); registerCityPlateaus(); registerCityExtras(); buildCityBuildings(); } else buildRoads(7);   // (connect every POI into a road network (cosmetic ribbons; the corridors go into the ground NOW, before anything is built on them))
    // C-PAD ORDER: three towers below (the Cliff Temples keep, the Coco Village market hall, the volcano-rim observatory) are built AFTER things that
    // stand where their pads reshape the ground (the five temple cubes and their ramps, the rim slabs). Their pads - the very rectangles tower()
    // asks for, so tower() finds them and builds on the same level - are laid first, under the same dry-land conditions.
    if (keepAt.on) groundPad(keepAt.x, keepAt.z, 12 / 2 + 0.4, 12 / 2 + 0.4, { gen: "tower" });
    if (!city && baseH(pois[1].x, pois[1].z - 40) > waterY + 0.8) groundPad(pois[1].x, pois[1].z - 40, 14 / 2 + 0.4, 14 / 2 + 0.4, { gen: "tower" });
    if (!city && baseH(pois[2].x - 88, pois[2].z + 30) > waterY + 0.8) groundPad(pois[2].x - 88, pois[2].z + 30, 11 / 2 + 0.4, 11 / 2 + 0.4, { gen: "tower" });
    // villages → real towns (houses on a street with front doors to the road)
    if (!city) {
      town(pois[0], [C_WOODP, C_BAMBOO], "#c0563a", { along: "z", nPer: 4, signature: "depot" });        // Palm Bay
      town(pois[1], [C_BAMBOO, C_WOODP], "#cf6b3a", { along: "x", nPer: 5 });                            // Coco Village (its market hall is the tower below)
      town(pois[6], [C_WOODP, C_BAMBOO], "#b5503a", { along: "x", nPer: 4, layout: "crossroads" });       // Jungle Market
      farmland(pois[7], { minH: 0.6 });                                          // Banana Farm → actual farmland
    }
    let lhSpot = null;
    { const ls = city ? shoreSpot(pois[3].x, pois[3].z, 160) : null; lhSpot = ls; if (ls) lighthouse(ls[0], ls[1], pois[3].id); else lighthouse(pois[3].x - 55, pois[3].z + 55, pois[3].id); }   // Shipwreck Cove lighthouse (coastal landmark)
    // cliff temples: stone block structures
    const templeBlockers = [];       // the cubes' caps and their ramp planks, [x0, x1, z0, z1]: the keep's roof ramp keeps clear of them
    {
      const p = keepAt;
      // All five cubes are drawn first (the same draws in the same order: nothing between them consumes the stream), then built: a cube's ramp
      // must know where the keep (below) and the other cubes stand. Its ramp (up to 10 m long since the <= 45 degree rule) used to be fixed on the
      // +Z face and ran through the keep's wall or under its first-floor slab on 2 seeds of 5 (isla_viva 1234, 31337: the ramp could not be
      // climbed and the keep's own ground-floor stair came out onto it). The ramp now takes the first face (+Z, -Z, +X, -X) whose corridor is
      // clear of the keep and of the other cubes; no further draw is made, so the stream and every anchor are unchanged.
      const temples = [];
      for (let i = 0; i < 5; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.2, z = p.z + (rng() - 0.5) * p.r * 1.2;
        const s = 3 + rng() * 3;
        temples.push({ x, z, s });
        templeBlockers.push([x - s * 0.65, x + s * 0.65, z - s * 0.65, z + s * 0.65]);
      }
      const keepOn = keepAt.on;                                              // the keep below is only built on dry ground
      const keep = keepOn ? [p.x - 6.8, p.x + 8.9, p.z - 6.8, p.z + 6.8] : null;   // its walls (+- 6.2), plus its exterior roof ramp along the +X wall, plus a capsule
      for (let i = 0; i < 5; i++) {
        const { x, z, s } = temples[i];
        if (city && cityBlocks(x, z, s * 0.65 + 5)) continue;                  // (Wave 7b: a cube that would stand in a street, a yard or a building of the layout is not built; its draws were made)
        const y = groundPad(x, z, s * 0.65 + 0.2, s * 0.65 + 0.2, { gen: "temple" });   // C-PAD: the cube and its 1.3 x cap on one level
        addBox(x, y + s / 2, z, s, s, s, C_STONE, { tex: "block" });
        addBox(x, y + s + 0.8, z, s * 1.3, 1.6, s * 1.3, shade(C_STONE, 0.85), { tex: "block" });
        if (i % 2 === 0) chest(x, y + s + 1.9, z, p.id);
        // The old ramp rose only to the CUBE top (height s) — but the cap sits
        // directly on that top, 1.6 m tall and 30% wider, so the ramp's last
        // metre ran UNDER the cap's overhang with headroom shrinking to zero:
        // every even-index temple chest (three per match) was visible, marked,
        // and physically unreachable on foot. The ramp now rises to the CAP TOP
        // (s + 1.6) and its up-end lands at the cap's face (z + 0.65s), flush
        // with the top surface, so the walk-off steps straight onto the cap.
        // Run lengthened to keep the old ~34-degree slope.
        const trun = s * 1.5 + 2.4;
        // faces: dir 3 = the cap's +Z face (the foot lies toward +Z), 2 = -Z, 1 = +X, 0 = -X. corridor = plank + a capsule's width either side + 0.6 m
        // beyond the foot. The first face with a clear corridor wins; none clear (never measured) keeps the old +Z one.
        let pick = null;
        for (const dir of [3, 2, 1, 0]) {
          const dx = RAMP_DIR[dir][0], dz = RAMP_DIR[dir][1], f = s * 0.65;
          const rp = planRampSnap(x - dx * f, z - dz * f, 2.4, y + s + 1.6, trun, dir);
          const alongX = dir < 2, hr = rp.run / 2;
          const corr = alongX ? [rp.cx - hr - (dx > 0 ? 0.6 : 0), rp.cx + hr + (dx < 0 ? 0.6 : 0), rp.cz - 1.7, rp.cz + 1.7]
                              : [rp.cx - 1.7, rp.cx + 1.7, rp.cz - hr - (dz > 0 ? 0.6 : 0), rp.cz + hr + (dz < 0 ? 0.6 : 0)];
          let clear = !(keep && rectsMeet(corr, keep));
          for (let j = 0; clear && j < 5; j++) if (j !== i) { const o = temples[j], h = o.s * 0.65; if (rectsMeet(corr, [o.x - h, o.x + h, o.z - h, o.z + h])) clear = false; }
          if (clear) { pick = { dir, rp }; break; }
          if (!pick && dir === 3) pick = { dir, rp, fallback: true };
        }
        addRamp(pick.rp.cx, pick.rp.cy, pick.rp.cz, 2.4, pick.rp.rise, pick.rp.run, pick.dir, shade(C_STONE, 0.9));
        { const hr = pick.rp.run / 2; templeBlockers.push(pick.dir < 2 ? [pick.rp.cx - hr, pick.rp.cx + hr, pick.rp.cz - 1.2, pick.rp.cz + 1.2] : [pick.rp.cx - 1.2, pick.rp.cx + 1.2, pick.rp.cz - hr, pick.rp.cz + hr]); }
      }
    }
    // Isla Viva had NOT ONE multi-storey interior: the whole branch was towns of
    // 3.4 m single rooms, solid landmark blocks and five solid temple cubes, so
    // the map had no interior vertical fight at all while Savanna and Deepwood
    // both do. tower() already emits per-floor slabs, a stairwell hole over each
    // interior ramp and a roof chest. Guarded on dry ground so these do not
    // repeat the Lagoon Docks waterline bug — the coast is close at both spots.
    if (keepAt.on) tower(keepAt.x, keepAt.z, 3, 12, C_STONE, keepAt.id, templeBlockers);          // Cliff Temples keep
    if (!city && baseH(pois[1].x, pois[1].z - 40) > waterY + 0.8) tower(pois[1].x, pois[1].z - 40, 2, 14, C_BAMBOO, pois[1].id); // Coco Village market hall
    // Volcano Rim: an r=130 named landing zone that emitted FOUR CHESTS and no
    // geometry at all — and because scatterTrees rejects nearPoi(x, z, 26) it also
    // cleared every tree out to 156 m, so the drop screen advertised a place that
    // was bare open slope. Worse, the chests sat on a 150 m ring, i.e. OUTSIDE the
    // circle they belong to. Obsidian slabs on the rim for cover (Rubble Row's
    // fragment pattern retinted, same quantised shade so the batch key stays
    // stable), an observatory to hold, and the chests pulled inside the POI.
    // (Wave 7b: the crater-rim village of the layout is that place now; this block is the pre-7b fallback)
    if (!city) {
      const p = pois[2], C_OBS = "#5a5048";
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + rng() * 0.5, rr = 60 + rng() * 50;
        const x = p.x + Math.cos(a) * rr, z = p.z + Math.sin(a) * rr, y = heightAt0(x, z);
        // (the same draws in the same order: width, height, tint, yaw) - lowered to the ground under the DOWNHILL end when the slope would leave it hanging
        const fw = 3.5 + rng() * 3, fh = 2.2 + rng() * 1.6, fc = shade(C_OBS, 0.8 + Math.floor(rng() * 4) * 0.1), fr = rng() * Math.PI;
        addBox(x, Math.min(y + 1.1, lowGround(x, z, fw, 0.6, fr) + fh / 2), z, fw, fh, 0.6, fc, { rotY: fr });
        if (i % 3 === 0) loot(x + 2, y + 0.5, z, p.id);
      }
      const ox = p.x - 88, oz = p.z + 30;
      if (baseH(ox, oz) > waterY + 0.8) tower(ox, oz, 2, 11, C_STONE, p.id);   // rim observatory
      for (let i = 0; i < 4; i++) {
        const a = rng() * Math.PI * 2, rr = p.r * 0.6;
        const cx = p.x + Math.cos(a) * rr, cz = p.z + Math.sin(a) * rr;
        chest(cx, heightAt0(cx, cz) + 0.6, cz, p.id);
      }
    }
    // shipwreck: hull from planks (Wave 7b: on the layout's shore, beside the ruined hamlet: the POI moved there with it)
    {
      let p = pois[3]; const y = waterY + 0.2;
      if (city) { const hs = shoreSpot(p.x, p.z, 120, waterY - 0.3, waterY + 0.9, 14, lhSpot ? [lhSpot[0], lhSpot[1], 34] : null); if (hs) p = { x: hs[0], z: hs[1], id: p.id }; }
      const hr = city ? 0 : 0.6;                                    // (Wave 7b: with a city layout the hull stands square to the axes, so the axis-aligned boarding plank runs alongside it and meets its deck; the fallback keeps 0.6)
      addBox(p.x, y + 1.6, p.z, 6, 3.2, 18, "#7a5233", { rotY: hr });
      addBox(p.x + 3, y + 4.2, p.z + 2, 0.5, 6, 0.5, "#6b4326", { rotY: hr });
      addRamp(p.x - 4.2, y, p.z - 8.6, 2.4, 3.5, 7.5, 2, "#6b4326"); // boarding plank to the deck chest
      // the two loose points used to sit 6.7 m off the hull centreline, inside the old rotated-AABB phantom
      // wall; the hull collider is its true outline now, so they would hover over open water. Hull-local
      // (+1.4, -4.5) / (-1.4, +4.5) puts them on the deck (rotY 0.6: x' = lx c + lz s, z' = -lx s + lz c).
      const wc = Math.cos(hr), ws = Math.sin(hr);
      chest(p.x, y + 3.4, p.z, p.id);
      chest(p.x + 1.4 * wc - 4.5 * ws, y + 3.4, p.z - 1.4 * ws - 4.5 * wc, p.id);
      loot(p.x - 1.4 * wc + 4.5 * ws, y + 4.0, p.z + 1.4 * ws + 4.5 * wc, p.id);
    }
    // docks (Wave 7b: the docks village of the layout replaces them)
    if (!city) {
      pier(120, 640, 22, 0.2, C_WOODP, "lagoon_docks");
      pier(160, 610, 16, -0.3, C_WOODP, "lagoon_docks");
      // (90,590) is below sea level on every seed sampled; hut() now stilts itself
      // over water, so the shack stays ON the dock instead of being ring-searched
      // up to 56 m inland (which still landed in water on 89.2% of seeds anyway).
      hut(90, 590, 5, 4.4, 0, C_WOODP, "lagoon_docks");
    }
    minorLandmarks(14, [C_WOODP, C_BAMBOO], "#b5503a", { minH: waterY + 1.2 });
    // grid dims, not attempt counts (see scatterTrees). Measured on 2 seeds:
    // 134 -> 263 props, mean distance to nearest cover 36 m -> 22 m, open ground
    // beyond 40 m from any prop 37% -> 7%.
    scatterTrees("palm", 30, 0.6, 26, "wood");
    scatterTrees("tree", 22, 2, 40, "wood");
    scatterTrees("bush", 22, 0.6, 30, null);
    scatterTrees("rocks", 14, 1, 70, "brick");
  } else if (mapId === "ashgrid") {
    // warm sandstone/adobe outpost palette (was cold grey concrete — clashed with the golden savanna)
    const C_CONC = "#c3ad84", C_CONC2 = "#a68f62", C_BRICKB = "#a5705a", C_METAL = "#93805e";
    poi("downtown", "Downtown Core", 0, 0, 150);
    poi("metro", "Metro Plaza", 60, -430, 110);
    poi("overpass", "The Overpass", 430, 80, 120);
    poi("yard", "Container Yard", 420, 430, 110);
    poi("mall", "Old Mall", -430, -60, 120);
    poi("crane", "Crane Heights", -380, -430, 90);
    poi("rubble", "Rubble Row", -60, 430, 110);
    poi("motorpool", "Motor Pool", -430, 380, 90);
    poi("outpost", "Savanna Outpost", 220, 250, 95);
    // WAVE 7: the towns come from towngen (see the Savanna city section above); the Wave-6 layout below is the fallback if that module does not load
    city = await prepareCity();
    if (city) { registerCityRoads(); registerCityPlateaus(); buildCityBuildings(); } else buildRoads(8);   // (the towns' buildings first: everything the landmarks and the wild loot place after them can see their colliders)
    // downtown towers
    const dt = pois[0];
    if (!city) for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.4, d = 55 + rng() * 70;
      const x = dt.x + Math.cos(a) * d, z = dt.z + Math.sin(a) * d;
      tower(x, z, 2 + Math.floor(rng() * 3), 10 + rng() * 4, i % 2 ? C_CONC : C_CONC2, dt.id);
    }
    // metro plaza: low halls
    if (!city) {
      for (let i = 0; i < 3; i++) hut(pois[1].x + (i - 1) * 26, pois[1].z + (rng() - 0.5) * 30, 9, 7, 0, C_BRICKB, "metro");
      tower(pois[1].x, pois[1].z - 50, 2, 12, C_CONC2, "metro");
    }
    // overpass: elevated road on pillars
    {
      const p = pois[2];
      const hP = {};                                   // C-PAD: each pillar stands on its own level pad; the deck above it is built off the same height
      for (let s = -2; s <= 2; s++) {
        const x = p.x + s * 30;
        const gy = hP[s] = groundPad(x, p.z, 1.7, 1.7, { gen: "overpass" });
        addBox(x, gy + 4, p.z, 3, 8, 3, C_CONC2);
        addBox(x, gy + 8.6, p.z, 32, 1.2, 9, C_CONC);
      }
      // ramp must reach the DECK TOP (nearest pillar deck center+8.6 + half-thick 0.6
      // ≈ ground+9.2); the old fixed 8.2 climb left a ~1m step > STEP_UP so the deck
      // + its rooftop loot were unreachable on foot.
      {
        const gBase = heightAt0(p.x - 78, p.z);
        const deckTop = hP[-2] + 9.2;
        // The ramp's high end used to be 11 m INSIDE the first deck's footprint: its surface met the deck's west face 5 m below the deck top
        // and then rose under the deck's underside (head clearance gone 2.4 m later), so nobody could climb the last 8 m. It now climbs to the
        // deck's WEST FACE (x = p.x - 76, deck spans p.x - 76 .. p.x - 44) and lands on the deck top.
        addRampSnap(p.x - 76, p.z, 9, Math.max(gBase + 8.2, deckTop), 26, 0, C_CONC);
      }
      chest(p.x, hP[0] + 9.9, p.z, p.id);
      loot(p.x + 30, hP[1] + 9.9, p.z, p.id);
      // a station building under the deck — the POI was five pillars and a slab,
      // i.e. nothing to fight over once you had taken the deck. Slotted between the
      // pillars at p.x and p.x+30 (both 3 m square) so it fouls neither.
      hut(p.x + 15, p.z, 8, 6, 0, C_BRICKB, p.id);
    }
    // container yard (metal farm)
    {
      const p = pois[3];
      // 14 containers over ~38,000 m2 was a name, not a place. ~40 on the ground and
      // a second tier over a third of them, each stack given a ramp so the high
      // ground is holdable on foot. The +2.8 lift matches the collider top offset
      // the instancing loop already uses for this kind.
      // A stack is laid out from the REAL lower container (baked table: height 1.277 x s, half length 1.40 x s, half width 0.628 x s). The
      // upper used to sit at b.y + 2.8 whatever the lower's scale was (the lower is 2.04 .. 2.81 m tall, median gap 0.39 m, up to 0.76),
      // the ramp ended 0.4-2.5 m short of the lower's end face, and the loot was authored inside the upper container.
      const CT = PT && PT.kinds.container;
      const cH = CT ? CT.height : 1.277, cL = CT ? CT.parts[0].h[0] : 1.4, cW = CT ? CT.parts[0].h[1] : 0.628;
      const base = [], yardClash = [];
      yardInfo = null;
      for (let i = 0; i < 40; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.6, z = p.z + (rng() - 0.5) * p.r * 1.6;
        const it = { x, y: heightAt0(x, z), z, s: 1.6 + rng() * 0.6, ry: Math.floor(rng() * 4) * Math.PI / 2 };
        if (inCity(x, z, 4)) it.drop = true;          // (Wave 7: a container never stands in the yard town's blocks; the draws above already happened)
        if (i % 3 !== 0) it.reliefMax = 0.9;     // a single container is LEVEL now: on ground that rises more than this under its base it would be half buried, so it is dropped (a stack base carries its upper, ramp and loot and stays)
        props.container.push(it);
        base.push(it);
      }
      // The yard's other containers are scattered by the seeded generator without knowing where a stack's ramp will run (6 m, longer on a slope), so
      // on 3 seeds of 5 a container lay across a ramp's foot, its side or its plank and the ramp could not be climbed or descended (ashgrid seeds
      // 1234, 31337: 5 ramps, measured with the real mover). PLAN every stack first (settle its base, plan its ramp: both pure), clear the corridor
      // of each ramp (the plank, a capsule's width either side, 0.6 m of approach beyond the foot), THEN build. Draw first, drop after, like the
      // trees' `rej`: every random draw happens in the same order (the build pass draws for a dropped stack too), so the shared RNG stream and
      // every kept container's anchor are exactly what they were; only the colliders of a dropped container go.
      //   * a single container (index not a multiple of 3) whose footprint meets a corridor is dropped (finalizeProps);
      //   * a stack whose base meets another stack's corridor or plank loses ITS ramp, upper and base only if it carries no loot (every
      //     second stack does, i % 6 === 0: its loot point is part of the seeded world and stays); two looted stacks that clash stay, and are counted in yardClash.
      const half = (it) => [(Math.abs(Math.cos(it.ry)) * cL + Math.abs(Math.sin(it.ry)) * cW) * it.s, (Math.abs(Math.sin(it.ry)) * cL + Math.abs(Math.cos(it.ry)) * cW) * it.s];
      const LAT = 0.5, FOOT = 0.6;                                                    // a capsule's radius + slack either side; the approach beyond the foot
      const stacks = [];
      for (let i = 0; i < base.length; i += 3) {
        const b = base[i];
        b.flat = true;                                                   // a stack base stays level
        // D2: a base on ground that rises more than 0.8 m under its footprint slides (in 1.5 m steps, up to 6 m, to the flattest spot of eight directions) before it is settled: a level
        // 6 m container on such a slope either floats at its low end or sinks at its high one, and a single base of 45 did both within a hair of the placement gates' bars
        if (groundRelief("container", b) > 0.8) {
          const ox = b.x, oz = b.z;
          let best = groundRelief("container", b), bx = ox, bz = oz;
          for (let rr2 = 1.5; rr2 <= 6 && best > 0.8; rr2 += 1.5) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]]) {
            b.x = ox + dx * rr2; b.z = oz + dz * rr2;
            const q = groundRelief("container", b);
            if (q < best - 0.02) { best = q; bx = b.x; bz = b.z; }
          }
          b.x = bx; b.z = bz;
        }
        settleProp("container", b);
        const topY = b.y + cH * b.s;                                     // the real top of the lower container
        const alongZ = Math.abs(Math.sin(b.ry)) > 0.5, hl = cL * b.s;    // long axis along z when yawed a quarter turn; half length
        // the ramp comes up the + end of the long axis (+Z for a container lying along z, +X for one along x) and lands 0.3 m onto the roof
        const rp = alongZ ? planRampSnap(b.x, b.z + hl, 2.2, topY, 6, 3) : planRampSnap(b.x + hl, b.z, 2.2, topY, 6, 1);
        const plank = alongZ ? [b.x - 1.1, b.x + 1.1, rp.cz - rp.run / 2, rp.cz + rp.run / 2] : [rp.cx - rp.run / 2, rp.cx + rp.run / 2, b.z - 1.1, b.z + 1.1];   // [x0, x1, z0, z1]
        const corr = alongZ ? [plank[0] - LAT, plank[1] + LAT, plank[2], plank[3] + FOOT] : [plank[0], plank[1] + FOOT, plank[2] - LAT, plank[3] + LAT];
        stacks.push({ i, b, topY, alongZ, hl, rp, plank, corr, looted: i % 6 === 0, dead: inCity(b.x, b.z, 14) || inCity(rp.cx, rp.cz, 14) });
      }
      const meets = (r, it) => { const [hx, hz] = half(it); return !(it.x + hx <= r[0] || it.x - hx >= r[1] || it.z + hz <= r[2] || it.z - hz >= r[3]); };
      for (let a = 0; a < stacks.length; a++) for (let c = a + 1; c < stacks.length; c++) {
        const A = stacks[a], B = stacks[c];
        if (A.dead || B.dead) continue;
        if (!(meets(A.corr, B.b) || meets(B.corr, A.b) || rectsMeet(A.corr, B.plank) || rectsMeet(B.corr, A.plank))) continue;
        if (!B.looted) B.dead = true; else if (!A.looted) A.dead = true; else yardClash.push([A.i, B.i]);
      }
      for (const S of stacks) {
        if (S.dead) continue;
        for (let j = 0; j < base.length; j++) if (j % 3 !== 0 && meets(S.corr, base[j])) base[j].drop = true;
      }
      for (const S of stacks) {
        const { i, b, topY, alongZ, hl, rp } = S;
        const s2 = 1.6 + rng() * 0.6;
        rng();                                                           // (the upper's old random yaw: still drawn, so the stream is unchanged; the upper now lies along its base)
        if (S.dead) { b.drop = true; continue; }
        // the upper container: along the base, never wider than it, set back so the last 1.2 m of the base's top (at the ramp end) stays free
        const sUp = Math.min(s2, b.s - 0.43), tc = hl - 1.2 - cL * sUp;
        props.container.push({ x: b.x + (alongZ ? 0 : tc), y: topY, z: b.z + (alongZ ? tc : 0), s: sUp, ry: b.ry, flat: true, set: true, onTop: true });   // onTop: rests on the lower container, not on the ground
        addRamp(rp.cx, rp.cy, rp.cz, 2.2, rp.rise, rp.run, alongZ ? 3 : 1, shade(C_METAL, 0.8));
        if (i % 6 === 0) loot(alongZ ? b.x : b.x + hl - 0.6, topY + 0.5, alongZ ? b.z + hl - 0.6 : b.z, p.id);
      }
      yardInfo = { stacks: stacks.length, stacksDropped: stacks.filter((S) => S.dead).length, singlesDropped: base.filter((o, j) => j % 3 !== 0 && o.drop).length, singlesTooSteep: base.filter((o) => !o.drop && o.reliefMax != null && groundRelief("container", o) > o.reliefMax).length, unresolvedClashes: yardClash };   // (read by the gates via propStats.yard)
      for (let i = 0; i < 3; i++) {
        const cx = p.x + (rng() - 0.5) * p.r, cz = p.z + (rng() - 0.5) * p.r;
        if (!city || openSpot(cx, heightAt0(cx, cz) + 0.6, cz)) chest(cx, heightAt0(cx, cz) + 0.6, cz, p.id);       // was sampled at the POI centre — floated on the slope
      }
    }
    // mall: big box with internal slabs
    if (!city) {
      tower(pois[4].x, pois[4].z, 2, 22, C_BRICKB, "mall");
      hut(pois[4].x - 30, pois[4].z + 20, 8, 6, 0, C_CONC2, "mall");
    }
    // crane heights: tallest structure
    {
      const p = pois[5]; const y = groundPad(p.x, p.z, 2.2, 2.2, { gen: "crane" });
      addBox(p.x, y + 14, p.z, 3.4, 28, 3.4, "#c8b24a");
      addBox(p.x, y + 28.6, p.z + 8, 2.6, 1.2, 26, "#c8b24a");
      // the ramp ran up BESIDE the jib (2.4 m of air between its top and the jib's side, and the jib is 1.2 m higher): it now climbs to the jib's
      // top (y+29.2) and a short gangway joins its high end to the jib
      addRampSnap(p.x + 5, p.z + 17, 2.6, y + 29.2, 34, 2, "#a89432", { o: 0 });
      addBox(p.x + 2.6, y + 28.6, p.z + 16.6, 3.2, 1.2, 2.6, "#c8b24a");
      chest(p.x, y + 29.6, p.z + 14, p.id);
      if (!city) tower(p.x + 40, p.z + 20, 3, 11, C_CONC, p.id);
    }
    // rubble row: broken walls (cover playground)
    {
      const p = pois[6];
      // 16 fragments spread over +/-93 m is ~46 m of mean spacing — every piece of
      // cover on its own, which is scattered debris rather than a fight space. ~35
      // in 6 KNOTS of 5-7 instead: inside a knot the pieces interlock, and the gaps
      // between knots are the rotations.
      // (Wave 8 fix round, lane K1: the pieces of a knot stand CLOSE, never touching - fragSpot - so a knot is a maze of walkways >= 1.2 m, not of junction pockets)
      const frags = [];
      for (let k = 0; k < 6; k++) {
        const kx = p.x + (rng() - 0.5) * p.r * 1.6, kz = p.z + (rng() - 0.5) * p.r * 1.6;
        const n = 5 + Math.floor(rng() * 3);
        for (let i = 0; i < n; i++) {
          const x0 = kx + (rng() - 0.5) * 22, z0 = kz + (rng() - 0.5) * 22;
          // The tint is QUANTISED to 4 steps on purpose: addBox keys its batches by
          // the colour string and shade() returns a hex, so a continuous multiplier
          // gave every wall a unique key — one merged mesh each, with its own
          // MeshStandardMaterial + map + normalMap, for one pile of rubble.
          // This is the only shade() call site in the file that passes a random k.
          const fw = 3.5 + rng() * 3, fh = 1.8 + rng() * 1.6, fc = shade(C_BRICKB, 0.8 + Math.floor(rng() * 4) * 0.1), fr = rng() * Math.PI;   // same draws, same order
          if (inCity(x0, z0, 3)) continue;                  // (Wave 7: no rubble inside the village's blocks)
          const sp = fragSpot(frags, kx, kz, x0, z0, fw, 0.5, fr);
          if (!sp) continue;
          if (inCity(sp[0], sp[1], 3)) { frags.pop(); continue; }
          const x = sp[0], z = sp[1], y = heightAt0(x, z);
          addBox(x, Math.min(y + 0.9, lowGround(x, z, fw, 0.5, fr) + fh / 2), z, fw, fh, 0.5, fc, { rotY: fr });
        }
        if (k % 2 === 0 && !inRects(cityBld, kx, kz, 2) && !inRects(cityDecks, kx, kz, 2) && (!city || openSpot(kx, heightAt0(kx, kz) + 0.5, kz))) loot(kx, heightAt0(kx, kz) + 0.5, kz, p.id);
      }
      for (let i = 0; i < 2; i++) {
        const cx = p.x + (rng() - 0.5) * p.r, cz = p.z + (rng() - 0.5) * p.r;
        if (!inRects(cityBld, cx, cz, 2) && !inRects(cityDecks, cx, cz, 2) && (!city || openSpot(cx, heightAt0(cx, cz) + 0.6, cz))) chest(cx, heightAt0(cx, cz) + 0.6, cz, p.id);       // was sampled at the POI centre — floated on the slope
      }
    }
    // motor pool (cars = metal)
    {
      const p = pois[7];
      for (let i = 0; i < 10; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.6, z = p.z + (rng() - 0.5) * p.r * 1.6;
        const y = heightAt0(x, z);
        if (inCity(x, z, 3)) continue;
        props.car.push({ x, y, z, s: 2.2, ry: rng() * Math.PI * 2, cset: "pool" });
      }
      if (!city) hut(p.x, p.z - 40, 10, 8, 0, C_METAL, p.id);
    }
    // street cars + barrels scattered
    for (let i = 0; i < 26; i++) {
      const x = (rng() * 2 - 1) * (HALF - 80), z = (rng() * 2 - 1) * (HALF - 80);
      if (nearPoi(x, z, 10) || inCity(x, z, 3)) continue;
      const y = heightAt0(x, z);
      props.car.push({ x, y, z, s: 2.2, ry: rng() * Math.PI * 2, cset: "wild" });
    }
    for (let i = 0; i < 40; i++) {
      const x = (rng() * 2 - 1) * (HALF - 60), z = (rng() * 2 - 1) * (HALF - 60);
      if (inCity(x, z, 3)) continue;
      const y = heightAt0(x, z);
      props.barrel.push({ x, y, z, s: 1.4, ry: rng() * Math.PI });
    }
    // savanna outpost: an adobe/sandstone residential town on a street
    if (!city) town(pois[8], ["#c8a06a", "#b98f5a"], "#b5643c", { along: "x", nPer: 5, signature: "clocktower" });
    {
      // the Downtown water tower (skyline landmark): at (+100, +70) of the core in the Wave-6 layout; in the city the first free spot on a ring around it
      let wx = pois[0].x + 100, wz = pois[0].z + 70;
      if (city) {
        wx = NaN;
        for (let r = 120; r <= 220 && !(wx === wx); r += 20) for (let k = 0; k < 16; k++) {
          const a = 0.5 + k * Math.PI / 8, tx = pois[0].x + Math.cos(a) * r, tz = pois[0].z + Math.sin(a) * r;
          if (!inCity(tx, tz, 22) && !inRects(cityBld, tx, tz, 22)) { wx = tx; wz = tz; break; }
        }
      }
      if (wx === wx) waterTower(wx, wz, pois[0].id);
    }
    minorLandmarks(14, [C_CONC2, C_BRICKB], "#b5643c", { minH: 1.0 });
    // grid dims, not attempt counts. Measured on 2 seeds: 232 -> 821 props, mean
    // distance to nearest cover 48 m -> 23 m, open ground beyond 40 m 56% -> 8%.
    // 821 is BELOW Deepwood's already-shipping 845, so it is inside the proven
    // performance envelope rather than new ground.
    scatterTrees("tree", 26, 1, 25, "wood");
    scatterTrees("bush", 16, 0.6, 26, null);
    scatterTrees("rocks", 20, 1, 40, "brick");
  } else if (mapId === "deepwood") {
    const C_LOG = "#8a5a33", C_PLANK = "#a8794f", C_STONE = "#8f8a80";
    poi("logging", "Logging Camp", -430, -380, 110);
    poi("ranger", "Ranger Ridge", 300, -80, 120);
    poi("lakeside", "Lakeside Cabins", -260, 430, 130);
    poi("hollow", "Hunter's Hollow", 430, -430, 100);
    poi("quarry", "Old Quarry", -480, 60, 110);
    poi("mill", "Riverside Mill", 40, 40, 90);
    poi("firewatch", "Fire Watch", 60, -520, 80);
    poi("meadow", "Meadow Farm", 430, 430, 100);
    // WAVE 7b: the lodge villages and the mill-and-bridge compound come from towngen like Savanna's city (see the city section above); a page whose towngen.js did not load plays the
    // pre-7b layout below. The hamlets' landmarks (ranger towers, the lake pier, the hunters' blinds, the quarry rocks, the chapel) are drawn first / placed after the layout and
    // dropped or moved where they would stand in a street or a yard.
    city = await prepareCity();
    if (city) { registerCityRoads(); registerCityPlateaus(); registerCityExtras(); buildCityBuildings(); } else buildRoads(7);
    // logging camp → a small mill town (+ its signature log piles)
    if (!city) town(pois[0], [C_LOG, C_PLANK], "#7a4a2a", { along: "x", nPer: 4 });
    if (!city) {
      const p = pois[0];
      for (let i = 0; i < 8; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.5, z = p.z + (rng() - 0.5) * p.r * 1.5;
        const y = heightAt0(x, z);
        const lr = rng() * Math.PI;
        addBox(x, Math.min(y + 0.5, lowGround(x, z, 1, 4.5, lr) + 0.5), z, 1, 1, 4.5, shade(C_LOG, 0.9), { rotY: lr }); // log piles
      }
    }
    // ranger ridge + fire watch towers
    if (city) {
      // (Wave 7b: a ranger tower needs a 6 x 14 m clearing for its switchback: the first free spot of a ring round the POI, 20-90 m out; the Fire Watch tower stands on the Fire Watch green)
      const free = (cx, cz, rmin, rmax) => { for (let r = rmin; r <= rmax; r += 10) for (let k = 0; k < 12; k++) { const a = k * Math.PI / 6 + r * 0.37, x = cx + Math.cos(a) * r, z = cz + Math.sin(a) * r; if (baseH(x, z) > waterY + 1.5 && !cityBlocks(x, z, 14)) return [x, z]; } return null; };
      const a1 = free(pois[1].x, pois[1].z, 30, 110), a2 = free(pois[1].x + 20, pois[1].z + 30, 40, 120), a3 = free(pois[6].x, pois[6].z, 24, 90);
      if (a1) rangerTower(a1[0], a1[1], C_PLANK, "ranger");
      if (a2) rangerTower(a2[0], a2[1], C_PLANK, "ranger");
      if (a3) rangerTower(a3[0], a3[1], C_PLANK, "firewatch");
    } else {
    rangerTower(pois[1].x - 20, pois[1].z, C_PLANK, "ranger");
    rangerTower(pois[1].x + 45, pois[1].z + 35, C_PLANK, "ranger");
    rangerTower(pois[6].x, pois[6].z, C_PLANK, "firewatch");
    }
    // lakeside cabins → a lakeside town (+ its pier)
    if (!city) town(pois[2], [C_PLANK, C_LOG], "#6a4028", { along: "x", nPer: 4, minH: waterY + 0.6, layout: "crossroads" });
    if (city) { const ps = shoreSpot(pois[2].x, pois[2].z, 150, waterY + 0.3, waterY + 1.6, 12); if (ps) pier(ps[0], ps[1], 18, 0.3, C_PLANK, pois[2].id); }   // (Wave 7b: the pier starts on the shore beside the lodge town)
    else pier(pois[2].x + 40, pois[2].z + 60, 18, 0.3, C_PLANK, pois[2].id);
    // hunter's hollow: blinds (elevated boxes)
    {
      const p = pois[3];
      for (let i = 0; i < 4; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.4, z = p.z + (rng() - 0.5) * p.r * 1.4;
        if (city && cityBlocks(x, z, 7)) continue;                              // (Wave 7b: a blind in a yard or on a street is not built; its draws were made)
        const y = heightAt0(x, z);
        addBox(x, y + 2.6, z, 2.6, 2.4, 2.6, C_PLANK);
        addStilt(x - 1, z, 0.4, y + 2.8, shade(C_PLANK, 0.8), true);      // legs reach the ground under each one
        addStilt(x + 1, z, 0.4, y + 2.8, shade(C_PLANK, 0.8), true);
        addRampSnap(x, z + 1.3, 1.6, y + 3.8, 4.4, 3, shade(C_PLANK, 0.85));   // face = the blind's front (z + 1.3)
        if (i % 2 === 0) chest(x, y + 4.2, z, p.id);
      }
    }
    // quarry: rock bowl (brick farm)
    {
      const p = pois[4];
      for (let i = 0; i < 12; i++) {
        const x = p.x + (rng() - 0.5) * p.r * 1.5, z = p.z + (rng() - 0.5) * p.r * 1.5;
        const y = heightAt0(x, z);
        const s = 1.6 + rng() * 1.8, ry = rng() * Math.PI * 2;                                       // (the same draws in the same order as before)
        // Wave 7b (a map with a city layout): a quarry rock is dropped where the ground under its base rises more than 1.2 m (finalizeProps' reliefMax) - the quarry lane's pads cut
        // 2.7 - 3.3 m banks, and a 3 m rock on one stood with its drawn hull 1.5 m over its own low collider box (rocksweep, Deepwood s1); plus the scattered rocks' slope rule (`rej`)
        props.rocks.push(city ? { x, y, z, s, ry, rej: 1, reliefMax: 1.2 } : { x, y, z, s, ry });
      }
      if (!city) { chest(p.x, heightAt0(p.x, p.z) + 0.6, p.z, p.id); hut(p.x + 40, p.z - 30, 6, 5, 0, C_STONE, p.id); }
    }
    // riverside mill (Wave 7b: the mill-and-bridge compound of the layout replaces the tower and the hut)
    if (!city) {
      const p = pois[5];
      tower(p.x, p.z, 2, 10, C_PLANK, p.id);
      hut(p.x - 24, p.z + 14, 6, 5, 0, C_LOG, p.id);
    }
    // meadow farm → actual farmland (crop rows + barn + silo + fence)
    if (!city) farmland(pois[7], { minH: 0.6 });
    if (city) {                                                                  // the Riverside Mill chapel steeple (landmark): the first free dry spot of a ring round the compound
      const p = pois[5];
      for (let r = 100; r <= 190; r += 10) { let done = false; for (let k = 0; k < 12 && !done; k++) { const a = k * Math.PI / 6 + 0.9, x = p.x + Math.cos(a) * r, z = p.z + Math.sin(a) * r; if (baseH(x, z) > waterY + 2.5 && !cityBlocks(x, z, 14) && baseH(x + 8, z) > waterY + 2.5 && baseH(x - 8, z) > waterY + 2.5 && baseH(x, z + 10) > waterY + 2.5 && baseH(x, z - 10) > waterY + 2.5) { steeple(x, z, p.id); done = true; } } if (done) break; }
    } else steeple(pois[5].x + 48, pois[5].z + 42, pois[5].id);                 // Riverside Mill chapel steeple (landmark)
    minorLandmarks(14, [C_LOG, C_PLANK], "#6a4028", { minH: waterY + 1.2 });
    // grid dims, not attempt counts. Deepwood was already the densest map (845
    // props, mean distance to cover 26 m), so it is the one map where stratifying
    // ADDS load rather than fixing a hole. pine is 26 rather than the 30 the other
    // measurements used: that lands ~900 total instead of ~1,160, keeping this map
    // near its shipped prop budget while the same pass adds a clutter layer and a
    // lamp-light pool. Cover distance still improves (26 m -> ~21 m).
    scatterTrees("pine", 26, 1.2, 46, "wood");
    scatterTrees("birch", 20, 1.2, 40, "wood");
    scatterTrees("bush", 16, 0.8, 40, null);
    scatterTrees("rocks", 12, 2, 60, "brick");
    lookoutTower();                                  // LC-90: the map-scale landmark Deepwood lacked (after the scatter: it draws nothing from the world stream)
    if (lookout) lookoutBeacon(lookout);
  }
  // LC-90: the lookout's BEACON reads through the haze. From the plane the timber tower is 83 % fog at 700 m (FogExp2), a grey ghost (lm_probe crops); a
  // lamp is what carries through haze, so the beacon gets a warm additive glow that ignores the fog: a sprite whose size follows the camera distance so it
  // stays ~10 px across from 75 m out (1.2 m up close: a lit lamp, not a halo), with a slow 0.5 Hz pulse. One sprite, one draw call, the birds' sprite
  // program (no new shader); every tier (a landmark is not a quality feature). Cosmetic: no collider, no world-stream draw.
  function lookoutBeacon(L) {
    if (typeof document === "undefined") return;
    const cv = document.createElement("canvas"); cv.width = cv.height = 64;
    const cx = cv.getContext("2d"), gr = cx.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,246,214,1)"); gr.addColorStop(0.18, "rgba(255,214,130,0.9)"); gr.addColorStop(0.5, "rgba(255,170,70,0.28)"); gr.addColorStop(1, "rgba(255,150,40,0)");
    cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, toneMapped: false });
    const sp = new THREE.Sprite(mat);
    sp.name = "lookout:beacon"; sp.position.set(L.x, L.top - 0.15, L.z); sp.renderOrder = 2;
    g.add(sp);
    trackUpdater((dt, t) => {
      const c = W.camera; if (!c) return;
      const d = c.position.distanceTo(sp.position);
      sp.scale.setScalar(Math.min(20, Math.max(1.2, d * 0.016)));
      mat.opacity = (0.82 + 0.18 * Math.sin(t * 3.1)) * Math.min(1, 0.35 + d / 160);
    });
  }

  // P23 / LC-47: rotation cover (towngen.js rotationCover): the holes the wild scatter left between the POIs get a rock outcrop, a ruined wall or (beside a road) an abandoned
  // car - only where nothing that stops a bullet stands within 15.5 m. Built with what the map already draws (the instanced rocks / cars and their baked colliders, quarter-turn
  // box walls in the structure batches): no new mesh, program or draw call. towngen draws from its own per-cell sub-streams: the shared `rng` is never touched.
  if (city && typeof city.TG.rotationCover === "function") {
    const RAD = { palm: 0.5, tree: 0.6, pine: 0.55, birch: 0.5, rocks: 1.4, car: 1.6, container: 2.2 };
    const have = [];
    for (const k in RAD) for (const it of props[k] || []) have.push([it.x, it.z, RAD[k] * (it.s || 1)]);
    for (const r of cityBld) have.push([(r[0] + r[2]) / 2, (r[1] + r[3]) / 2, Math.min(r[2] - r[0], r[3] - r[1]) / 2]);
    const free = (x, z, pad) => !(nearPoi(x, z, pad) || nearLandmark(x, z) || inCity(x, z, pad) || inRects(cityBld, x, z, pad) || inRects(cityDecks, x, z, pad));
    const cov = city.TG.rotationCover(seed, mapId, { half: HALF, waterY, h: (x, z) => heightAt0(x, z), free, cover: have, roads: cityRoadLog });
    for (const c of cov.pieces) {
      if (c.kind === "rocks") coverProps.rocks.push({ x: c.x, y: heightAt0(c.x, c.z), z: c.z, s: c.s, ry: c.ry, rej: 1, reliefMax: 1.2 });
      else if (c.kind === "car") {
        // (the anchor is listed whether or not cars are drawn: the loot / portal / dressing tests that ran on it keep the world's other draws where they were;
        //  with WORLD_CARS off it is dropped before anything is drawn or collided - see "cars off" above finalizeProps - and a ruined wall takes its place)
        coverProps.car.push({ x: c.x, y: heightAt0(c.x, c.z), z: c.z, s: 2.2, ry: c.ry, rej: 1, cset: "cover" });
        if (!WORLD_CARS) {
          const w = CAR_COVER_WALL.w, q = Math.abs(Math.sin(c.ry)) > Math.abs(Math.cos(c.ry)) ? 0 : 1, ry = q ? Math.PI / 2 : 0;   // (q 0 = long along X: parallel to the road like the car was)
          const lo = lowGround(c.x, c.z, w, CAR_COVER_WALL.d, ry), hi = highGround(c.x, c.z, w, CAR_COVER_WALL.d, ry);
          const h = CAR_COVER_WALL.h + Math.max(0, hi - lo);   // stands h above the HIGHEST ground under it (a car spot may lean up to 0.9 m)
          const tones = (city.TG.COVER_TONES && city.TG.COVER_TONES[mapId]) || ["#9c8268"];
          const tone = tones[carCoverWalls.length % tones.length];
          addBox(c.x, lo + h / 2 - 0.15, c.z, w, h + 0.3, CAR_COVER_WALL.d, tone, { rotY: ry });
          carCoverWalls.push({ x: c.x, z: c.z, w, h, d: CAR_COVER_WALL.d, quarter: q, ry: c.ry, tone });
        }
      }
      else if (c.kind === "wall") {
        const ry = c.quarter ? Math.PI / 2 : 0;
        addBox(c.x, lowGround(c.x, c.z, c.w, c.d, ry) + c.h / 2 - 0.15, c.z, c.w, c.h + 0.3, c.d, c.tone, { rotY: ry });
      }
    }
    city.cover = cov.stats; city.coverPieces = cov.pieces;            // (the gates / shot tools read them)
  }

  // (the road network between the POIs is registered right after each branch declares its POIs, above: its corridors must be in the ground
  // BEFORE any building or piece of street furniture is built on it)

  // ── C-PAD: BAKE THE GROUND ─────────────────────────────────────────────────────────────────────────────────────────
  // Every POI, building and road has registered its pad or corridor. Freeze base + pads + corridors into the 609 x 609 Float32 lattice;
  // from here heightAt0 IS the lattice (triangle-exact, the diagonal three's PlaneGeometry draws), and everything that follows reads it:
  // the terrain chunks, the road ribbons, sky islands, wild loot, prop grounding, bots, the camera, the minimap.
  const _bk0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
  field.bake();
  const bakeMs = (typeof performance !== "undefined" ? performance.now() : Date.now()) - _bk0;
  heightAt0 = (x, z) => field.at(x, z);
  buildFences();                                     // (r5/walls round 2) the solid fences, cut on the final ground (see addFence)
  // the world-shader layer's ground (LCU.uLcHgt): the baked lattice as a 609 x 609 half-float texture, linear-filtered, so the drawn ground height at any
  // fragment is one fetch (the walls' wear band, the water's depth colour and foam). Medium and up; freed with the map.
  if (LCFX) {
    const L = field.lat, hp = new Uint16Array(LAT_N * LAT_N);
    for (let i = 0; i < hp.length; i++) hp[i] = THREE.DataUtils.toHalfFloat(L[i]);
    const ht = new THREE.DataTexture(hp, LAT_N, LAT_N, THREE.RedFormat, THREE.HalfFloatType);
    ht.minFilter = ht.magFilter = THREE.LinearFilter; ht.generateMipmaps = false; ht.wrapS = ht.wrapT = THREE.ClampToEdgeWrapping; ht.needsUpdate = true;
    lcOwn(ht);
    LCU.uLcHgt.value = ht;
    LCU.uLcHgtK.value.set(LAT_CELLS / (SIZE * LAT_N), (HALF * LAT_CELLS / SIZE + 0.5) / LAT_N, 0, 0);
    LCU.uLcWater.value.x = waterY;
    LCU.uLcWater.value.z = mapId === "deepwood" ? 3.2 : 7.0;   // LC-39: Deepwood's water is 3.7 m at its deepest (p90 2.9 m): on the sea's 7 m scale it never read deep
  }
  photo = await photoPromise;
  const gndSet = W._gnd = { items: [], on: false, busy: null, swaps: 0 };
  if (await gndPromise) gndSet.on = gndWanted(W);
  LCU.uLcGndK.value.x = W._gfx && W._gfx.groundOff ? 0 : 1;
  {
    // W10 R2A: the water textures (desktop medium+), in before the first frame; a failed load = flat water, no foam pattern, no caustics
    const wt = await waterTexPromise;
    LCU.uLcWN.value = wt ? wt.normal : null; LCU.uLcFoam.value = wt ? wt.foam : null;
    if (W10V) { LCU.uLcWaterK.value.x = wt ? (TIER_Q.waterHi ? 0.7 : 0.55) : 0;   // (high / ultra: a choppier, more sparkling sea)
                LCU.uLcWaterK.value.y = 1; LCU.uLcWaterK.value.w = TIER_Q.waterHi ? 2.2 : 1.5; LCU.uLcWetK.value.y = wt ? 1.1 : 0; }   // (w: high / ultra reflect the sky more mirror-like)
  }
  buildTerrain();
  emitRoads();
  const cityGroundOv = city ? buildCityGround() : null;
  // r6 ground: drawnGroundAt answers from here on (the emitted ribbons, lots, town ground and paint); freed once the cars are settled
  buildOverlayIndex(cityGroundOv ? [roadOv, cityGroundOv] : [roadOv]);
  // the street dressing and the yard containers were placed before the bake on overlayTopAt (the ground + OVERLAY_BIAS under the lowest of five footprint
  // points, 1 cm into it); they now stand on what was DRAWN there: the lowest drawnGroundAt of the same five points, 1 cm in
  if (city && overlayKit.size) {
    let moved = 0, worst = 0;
    for (const it of overlayKit) {
      if (WORLD_CARS && /^cars\//.test(it.type)) continue;                    // (the street cars are settled with every other car: finalizeProps)
      const fp = city.CK.footprintFor(it.type, it.x, it.z, it.rot), mx = (fp.minX + fp.maxX) / 2, mz = (fp.minZ + fp.maxZ) / 2;
      const gy = Math.min(drawnGroundAt(fp.minX, fp.minZ), drawnGroundAt(fp.maxX, fp.minZ), drawnGroundAt(fp.minX, fp.maxZ), drawnGroundAt(fp.maxX, fp.maxZ), drawnGroundAt(mx, mz)) - 0.01;
      if (gy - gy === 0 && Math.abs(gy - it.y) > 1e-4) { worst = Math.max(worst, Math.abs(gy - it.y)); it.y = gy; moved++; }
    }
    city.groundStats = { kitOnOverlay: overlayKit.size, kitReseated: moved, kitReseatMax: Math.round(worst * 1e4) / 1e4, ribbons: ribbonStats, slabTris: city.paintStats ? city.paintStats.slabTris : 0, paintTris: city.paintStats ? city.paintStats.paintTris : 0, roadTris: roadOv.idx.length / 3 };
    if (moved) kitPreviewBoxes();
  }
  for (let i = 0; i < lootPoints.length; i++) { const p = lootPoints[i], d = p.y - lootG[i]; if (p.house == null && d >= 0 && d <= 1) p.y += heightAt0(p.x, p.z) - lootG[i]; }   // (WAVE 8: a house point lies on its floor / furniture: as given)
  for (let i = 0; i < chestPoints.length; i++) { const p = chestPoints[i], d = p.y - chestG[i]; if (d >= 0 && d <= 1) p.y += heightAt0(p.x, p.z) - chestG[i]; }
  await yieldPhase();                                // phase 1/3 done — let the loader paint

  // ── FLOATING SKY-ISLANDS (Final Drop's signature look) ────────────────────
  // Hovering rock islands with grassy tops, trees, and premium loot. Each one
  // carries a LAUNCH PORTAL ring: step through → flung back into the
  // atmosphere with the parachute (falling off is survivable, the portal is
  // the stylish exit).
  const islandTrees = [];   // {kind, x, y, z, s, ry} — cloned GLBs, placed later
  const portals = [];       // {x, y, z} — walk-in launch rings
  // Every portal is the identical three meshes, and addPortal runs 9-12 times a
  // match (one per sky island plus up to four on the ground) — it used to build
  // two fresh TorusGeometry, a CircleGeometry and three materials on every call.
  // Built once per map instead; disposeMapResources dedupes by identity, so the
  // shared instances are still freed exactly once at teardown.
  // R1 (lane endgame, perf_district endgame view): a portal was FOUR draw calls (two rings + the double-sided transparent swirl, which three draws back then front) and an
  // endgame camera on an OD-1 circle sees 4-6 of them across the map (16-24 calls). The two rings of every portal are now two InstancedMeshes for the whole map (static, opaque:
  // the same pixels) and the flat swirl is drawn in one pass (forceSinglePass: a disc has no faces behind its own); each swirl stays its own mesh so the transparent sort is per portal.
  // The instanced rings draw only the portals in the view (each mesh compacts its instance list against the camera's frustum before it draws: ~12 sphere tests a frame), so a view
  // that saw two portals does not draw the triangles of all twelve.
  let _pGeo = null, _pMat = null, _pRings = null;
  const P_RINGS_MAX = 32, _pAll = [], _pFr = new THREE.Frustum(), _pPV = new THREE.Matrix4(), _pSph = new THREE.Sphere(new THREE.Vector3(), 1.75);
  function portalCull(renderer, scene, camera) {
    _pPV.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _pFr.setFromProjectionMatrix(_pPV);
    let n = 0;
    for (const m of _pAll) { _pSph.center.setFromMatrixPosition(m); if (_pFr.intersectsSphere(_pSph)) this.setMatrixAt(n++, m); }
    if (n !== this.count || n) { this.count = n; this.instanceMatrix.needsUpdate = true; }
  }
  function addPortal(px, py, pz, faceYaw) {
    if (!_pGeo) {
      _pGeo = {
        ring: new THREE.TorusGeometry(1.5, 0.16, 10, 28),
        ring2: new THREE.TorusGeometry(1.22, 0.06, 8, 26),
        swirl: new THREE.CircleGeometry(1.35, 24),
      };
      _pMat = {
        ring: new THREE.MeshStandardMaterial({ color: 0x37e0ff, emissive: 0x1ec8f0, emissiveIntensity: 1.6, roughness: 0.4 }),
        ring2: new THREE.MeshStandardMaterial({ color: 0xb26bff, emissive: 0x9b4dff, emissiveIntensity: 1.4, roughness: 0.4 }),
        swirl: new THREE.MeshBasicMaterial({ color: 0x9fefff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false, forceSinglePass: true }),
      };
      _pRings = [new THREE.InstancedMesh(_pGeo.ring, _pMat.ring, P_RINGS_MAX), new THREE.InstancedMesh(_pGeo.ring2, _pMat.ring2, P_RINGS_MAX)];
      for (const im of _pRings) { im.count = 0; im.name = "portal-rings"; im.castShadow = false; im.receiveShadow = false; im.frustumCulled = false; im.onBeforeRender = portalCull; g.add(im); }
    }
    const grp = new THREE.Group();
    grp.position.set(px, py + 1.8, pz);
    grp.rotation.y = faceYaw;
    grp.updateMatrix();
    if (_pAll.length < P_RINGS_MAX) _pAll.push(grp.matrix.clone());
    else { grp.add(new THREE.Mesh(_pGeo.ring, _pMat.ring)); grp.add(new THREE.Mesh(_pGeo.ring2, _pMat.ring2)); }
    grp.add(new THREE.Mesh(_pGeo.swirl, _pMat.swirl));
    g.add(grp);
    portals.push({ x: px, y: py, z: pz, obj: grp, kind: _pKind });
  }
  let _pKind = "island";          // LC-51: every portal record says where it stands ("island" | "ground"), for the big map (hud) and the gates
  {
    const nIsl = 5 + Math.floor(rng() * 3);
    const grassC = new THREE.Color(mapId === "ashgrid" ? "#a7ad55" : mapId === "deepwood" ? "#3f7a3f" : "#3fae62").multiplyScalar(Math.min(1, GRADE.ground * 1.25));   // (LC-04: the turf takes the ground grade, a little lighter: it is lit from above, the terrain mostly grazed)
    const turfSideC = new THREE.Color("#7a5f45").multiplyScalar(Math.min(1, GRADE.ground * 1.25)), islWhite = new THREE.Color(1, 1, 1);   // (LC-73: the turf's earth-and-root side)
    // #7a6a58 is linear ~(0.19, 0.14, 0.10). The cone is rotated 180 degrees below,
    // so its lit faces all point DOWN and the only light reaching them is the
    // hemisphere's groundColor — at that albedo the signature feature of the map
    // read as a flat black triangle in the sky. ~60% brighter here, plus a fixed
    // skylight term on the material (below).
    const rockC = "#9a8a75";
    // The islands were the ONLY untextured surfaces in the world — terrain, roads,
    // water and every structure carry the procedural grain + normal map, these two
    // carried flat vertex colour. On the feature the code calls the signature look.
    // UVs are scaled on the GEOMETRY (below) rather than by cloning the texture: a
    // clone shares .source with the _texCache entry and disposeMapResources would
    // free it as non-shared, killing the GPU upload the NEXT match still needs.
    let _islTex = null;
    try { _islTex = groundTex(aniso); } catch (e) { _islTex = null; }
    // W10 R2A (visuals 17, desktop medium+): the islands wear the terrain's grass-and-rock PHOTOGRAPH (mossy rock) instead of the procedural grain, and
    // the rock mass carries a per-vertex shade: darker on the faces turned down and toward the tip, with faint strata (islShade) - it read as a grey
    // untextured rock hanging in every wide shot. Same meshes, same draws.
    const islPhoto = W10V && photo && photo.grass ? photo.grass : null;
    const islMat = (color, rough, geo, span) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough });
      if (_islTex) {
        m.map = islPhoto || _islTex.map; m.normalMap = _islTex.normal;
        m.normalScale = new THREE.Vector2(0.5, 0.5);
        const uv = geo.attributes.uv;
        if (uv) { for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * span, uv.getY(i) * span); uv.needsUpdate = true; }
      }
      return m;
    };
    const isl = (mapId === "ashgrid" || city) ? { tops: [], rocks: [] } : null;     // (Wave 7b: the themed maps bake their islands too - a drop view over Deepwood saw 4-6 islands = 8-12 draw calls)
    // LC-73 (P3): the islands were a 9-gon disc on a 14-gon cone. Now the grass top is a 27-gon whose rim wanders between 0.95 and 1.0 of the radius (inside
    // the three collider boxes' cover, which is unchanged) with a slight dome, and the underside is a lathed mass: a lip of earth under the turf, a bulge,
    // strata, then a long irregular taper, its every vertex pushed in / out by a seeded-by-index (no random draw) noise of angle and depth, plus three
    // hanging spurs merged in. Same meshes (the baked tops / rocks on the themed maps, one each), so 0 extra draw calls; ~1.5 k triangles an island.
    const _iN = (a, b, k) => Math.sin(a * 1.7 + k * 12.9898) * 0.5 + Math.sin(a * 3.1 + b * 2.3 + k * 4.1) * 0.3 + Math.sin(a * 6.7 - b * 4.9 + k * 7.7) * 0.2;
    const islandTopGeo = (rad, k) => {
      const g = new THREE.CylinderGeometry(rad, rad * 0.93, 1.6, 27, 1);
      const P = g.attributes.position;
      for (let v = 0; v < P.count; v++) {
        const x = P.getX(v), y = P.getY(v), z = P.getZ(v), r = Math.hypot(x, z);
        if (r < 1e-4) { if (y > 0) P.setY(v, y + 0.18); continue; }                    // (the cap centre: a gentle dome)
        const a = Math.atan2(z, x), f = 0.975 + 0.025 * _iN(a, 0, k);
        P.setX(v, x * f); P.setZ(v, z * f);
      }
      g.computeVertexNormals();
      // LC-73: the turf's 1.6 m side read as a bright green slab edge (the top one flat colour): the side is a dark earth-and-root band, the cap rim a little
      // darker than its crown, as vertex colours x the material (no extra draw)
      // (the material is white: the vertex colour IS the colour - turf on the cap, earth on the side)
      const N = g.attributes.normal, col = new Float32Array(P.count * 3);
      for (let v = 0; v < P.count; v++) {
        const up = N.getY(v), r = Math.hypot(P.getX(v), P.getZ(v)) / rad;
        const c = up > 0.5 ? grassC : turfSideC, f = up > 0.5 ? (r < 1e-3 ? 1.06 : 0.86) : 1;
        col[v * 3] = c.r * f; col[v * 3 + 1] = c.g * f; col[v * 3 + 2] = c.b * f;
      }
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      return g;
    };
    const islandRockGeo = (rad, k) => {
      // the profile, top (y = 0, under the turf) to the tip (y = -1): radius x rad
      const prof = [[0.93, 0.0], [0.97, -0.04], [0.9, -0.09], [0.94, -0.15], [0.82, -0.24], [0.86, -0.31], [0.7, -0.42], [0.56, -0.55], [0.44, -0.66], [0.3, -0.78], [0.17, -0.89], [0.0, -1.0]];
      const H = rad * 1.5;
      const g = new THREE.LatheGeometry(prof.slice().reverse().map((q) => new THREE.Vector2(q[0] * rad, q[1] * H)), 22);     // (tip first: y increasing, so the faces point outward)
      const P = g.attributes.position;
      for (let v = 0; v < P.count; v++) {
        const x = P.getX(v), y = P.getY(v), z = P.getZ(v), r = Math.hypot(x, z);
        if (r < 1e-4) continue;
        const a = Math.atan2(z, x), d = -y / H, f = 1 + (0.06 + 0.22 * d) * _iN(a * 1.3, d * 5, k) + 0.05 * Math.sin(d * 31 + k);
        P.setX(v, x * f); P.setZ(v, z * f);
        P.setY(v, y - H * 0.18 * d * d * Math.max(0, _iN(a * 2.1, 0, k + 3)));       // (the lower half hangs further on some sides: an uneven tip)
      }
      // the lathe's top is y = 0, its tip y = -H; the caller flips it (rotateX PI) and places it as the old cone (centre at the cone's half height)
      g.translate(0, H / 2, 0);
      g.rotateX(Math.PI);                                                               // (pre-flip: the caller's rotateX(PI) puts the mass back under the top)
      const parts = [g];
      for (let t = 0; t < 3; t++) {
        const a = k * 1.9 + t * 2.1, rr = rad * (0.42 + 0.12 * t), h2 = H * (0.35 + 0.08 * t);
        const sp = new THREE.ConeGeometry(rad * (0.2 - 0.03 * t), h2, 7, 1);
        sp.rotateX(Math.PI); sp.translate(Math.cos(a) * rr, -H * 0.18 - h2 / 2, Math.sin(a) * rr);
        sp.translate(0, H / 2, 0); sp.rotateX(Math.PI);
        parts.push(sp);
      }
      const m = BufferGeometryUtils.mergeGeometries(parts.map((q) => q.index ? q.toNonIndexed() : q), false);
      for (const q of parts) q.dispose();
      m.computeVertexNormals();
      return m;
    };
    const islShade = (geo, topY, H, flip) => {
      if (!islPhoto) return;
      const P = geo.attributes.position, N = geo.attributes.normal, col = new Float32Array(P.count * 3);
      for (let v = 0; v < P.count; v++) {
        const ny = N.getY(v) * (flip ? -1 : 1), y = flip ? -P.getY(v) : P.getY(v), dd = Math.min(1, Math.max(0, (topY - y) / H));
        const k = (0.62 + 0.38 * (0.5 + 0.5 * Math.max(-1, Math.min(1, ny * 1.3)))) * (1 - 0.25 * dd) * (0.9 + 0.1 * Math.sin(y * 2.3 + P.getX(v) * 0.37));
        col[v * 3] = k; col[v * 3 + 1] = k * 0.98; col[v * 3 + 2] = k * 0.95;
      }
      geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
    };
    const rockC2 = islPhoto ? "#ddd4c6" : rockC;
    const islScaleUV = (geo, span) => { if (!_islTex) return; const uv = geo.attributes.uv; if (uv) { for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * span, uv.getY(i) * span); uv.needsUpdate = true; } };
    for (let i = 0; i < nIsl; i++) {
      const ang = rng() * Math.PI * 2;
      const rr = 180 + rng() * (HALF - 320);
      const ix = Math.cos(ang) * rr, iz = Math.sin(ang) * rr;
      const groundH = baseH(ix, iz);
      if (groundH < waterY - 2) continue;                      // not over deep ocean
      if (mapId !== "ashgrid" && city && cityBlocks(ix, iz, 30)) continue;     // (Wave 7b: an island never floats over a town - a mid-rise's shaft reaches 34 m and the island's loot ended up inside it)
      const topY = Math.max(groundH, waterY) + 26 + rng() * 26; // 26-52m up
      const rad = 9 + rng() * 8;
      // grassy top disc — TILE = 8 m per texture tile, same density as the terrain
      const topGeo = islandTopGeo(rad, i);
      // D2 (Savanna only): the islands' discs and rocks are baked into ONE mesh each after the loop (a drop view over the whole map saw five islands = ten draw calls); they cast no
      // shadow there (a floating island 26-52 m up never shadows anything a player can see: the shadow box is +-55 m around the player and the merged mesh would sit in it for ever)
      const top = isl ? null : new THREE.Mesh(topGeo, Object.assign(islMat(islWhite, 0.95, topGeo, (rad * 2) / TILE), { vertexColors: true }));
      if (isl) { islScaleUV(topGeo, (rad * 2) / TILE); topGeo.translate(ix, topY - 0.8, iz); isl.tops.push(topGeo); }
      else {
        top.position.set(ix, topY - 0.8, iz);
        top.castShadow = true; top.receiveShadow = true;
        g.add(top);
      }
      // hanging rock cone underneath
      const rockGeo = islandRockGeo(rad, i);                              // LC-73: a jagged stratified mass with hanging spurs (was a 14-gon cone: a paper dart from below)
      if (isl) { islScaleUV(rockGeo, (rad * 2) / TILE); rockGeo.rotateX(Math.PI); rockGeo.translate(ix, topY - 1.4 - rad * 0.75, iz); islShade(rockGeo, topY, rad * 1.8, false); isl.rocks.push(rockGeo); }
      else {
      islShade(rockGeo, rad * 0.75, rad * 1.8, true);                       // (unbaked: the mesh is flipped by its rotation, its origin rad x 0.75 under the top)
      const rock = new THREE.Mesh(rockGeo, Object.assign(islMat(rockC2, 1, rockGeo, (rad * 2) / TILE), { vertexColors: !!islPhoto }));
      // A fixed skylight term at ~6% of the map's horizon colour lifts the fully
      // downward-facing underside without touching the rest of the scene's lighting,
      // and costs no extra light in the shader.
      rock.material.emissive.set(K.sky);
      rock.material.emissiveIntensity = 0.12;
      rock.rotation.x = Math.PI;
      rock.position.set(ix, topY - 1.4 - rad * 0.75, iz);
      // receiveShadow was missing, so the cone never darkened under the disc that
      // physically overhangs it — the island read as two unrelated lit objects.
      rock.castShadow = true; rock.receiveShadow = true;
      g.add(rock);
      }
      // walkable top collider — 0.92·rad matches the visible disc's octagon flat-to-flat
      // (was 0.86·rad, leaving the outer ~14% of grass unsupported → rim fall-through on
      // a hero feature that carries premium loot).
      // The 9-sided disc (circumradius `rad`, 0.94 .. 1.0 rad to its edge) used to get ONE square 0.92 rad each side: its corners stood 1.30 rad from
      // the centre, so every island carried ~19% of its area as invisible floor out over the void at four diagonals (a player could stand on air).
      // The plan's plus of TWO arms alone (0.95 x 0.42) leaves 15% of the walkable disc without a collider = rim fall-through, the thing the
      // 0.92 widening was made to cure. Two arms (0.95 x 0.55) plus a 0.78 hub are three plain boxes (contract C-COLL), measured on the real
      // 9-gon (offline fit over the polygon's area): invisible floor 19% -> 10% of the disc area, disc (r <= 0.94) without support 0.86% -> 0.00%.
      for (const [hx, hz] of [[0.95, 0.55], [0.55, 0.95], [0.78, 0.78]])
        { colliders.push(mkCollider("box", ix - rad * hx, ix + rad * hx, topY - 2.2, topY, iz - rad * hz, iz + rad * hz, -1, null, -1, 0)); colSurf.set(colliders[colliders.length - 1], "grass"); }
      // premium loot: every island gets a chest + a couple of floor items
      chest(ix + (rng() - 0.5) * rad * 0.6, topY + 0.4, iz + (rng() - 0.5) * rad * 0.6, "sky_island");
      loot(ix + (rng() - 0.5) * rad, topY + 0.3, iz + (rng() - 0.5) * rad, "sky_island");
      loot(ix + (rng() - 0.5) * rad, topY + 0.3, iz + (rng() - 0.5) * rad, "sky_island");
      // a tree or two on top (cloned, not instanced — few of them)
      const kind = mapId === "isla_viva" ? "palm" : mapId === "deepwood" ? "pine" : "tree";
      islandTrees.push({ kind, x: ix + (rng() - 0.5) * rad * 0.7, y: topY, z: iz + (rng() - 0.5) * rad * 0.7, s: 0.9 + rng() * 0.5, ry: rng() * Math.PI * 2 });
      if (rng() < 0.5) islandTrees.push({ kind, x: ix + (rng() - 0.5) * rad * 0.7, y: topY, z: iz + (rng() - 0.5) * rad * 0.7, s: 0.7 + rng() * 0.4, ry: rng() * Math.PI * 2 });
      // orange crystal landmark (Meshy deco — tolerant if absent)
      if (i % 2 === 0) islandTrees.push({ kind: "crystal", x: ix, y: topY, z: iz - rad * 0.4, s: 1, ry: rng() * Math.PI * 2 });
      // launch portal at the island rim, facing the center
      const pAng = rng() * Math.PI * 2;
      addPortal(ix + Math.cos(pAng) * rad * 0.55, topY, iz + Math.sin(pAng) * rad * 0.55, -pAng + Math.PI / 2);
    }
    // ground launch portals at POIs: quick rotation + the way UP to islands
    _pKind = "ground";
    // LC-51: a portal never stands in the city kit's street dressing (a parked van ran through Isla Viva's first ground portal: the kit is placed after the
    // portals, from city.kit). A kit-blocked draw still burns its yaw draw, so the world stream is byte-identical; the top-up below replaces it.
    const nearKit = (x, z, r) => {
      if (!city || !city.kit.length) return false;
      for (let k = 0; k < city.kit.length; k++) { const e = city.kit[k]; if (/building|shell/.test(e.type)) continue; const dx = e.x - x, dz = e.z - z; if (dx * dx + dz * dz < r * r) return true; }
      return false;
    };
    for (let i = 0; i < Math.min(4, pois.length); i++) {
      const p = pois[Math.floor(rng() * pois.length)];
      const px = p.x + 14 + (rng() - 0.5) * 24, pz = p.z + 14 + (rng() - 0.5) * 24;
      const py = heightAt0(px, pz);
      if (baseH(px, pz) < waterY + 0.5 || inRects(cityBld, px, pz, 3.5) || (cityKeepClear.length && inRects(cityKeepClear, px, pz, 3))) continue;
      if (nearKit(px, pz, 7.5)) { rng(); continue; }
      addPortal(px, py, pz, rng() * Math.PI * 2);
    }
    // LC-51: the four draws above are kept exactly (the world stream feeds everything after them), but each one is skipped when it lands in the sea or in a
    // town, so a match had 0-4 ground portals (the audit: scarce, and none at most POIs). The shortfall is topped up to FOUR from a stream of its own (the
    // world stream is untouched): a spot on a ring round a POI, dry, outside every building / kept-clear rectangle, clear of every standing collider by 3 m,
    // on ground flat to 0.6 m across the ring, and 60 m or more from any other ground portal. WORLD CHANGE (new portals = new nav blockers): MAP_GEN_VERSION
    // is the integrator's.
    {
      const prt = W.SIM.mulberry32((seed ^ 0x51a7e5) >>> 0);
      let nG = 0;
      for (const q of portals) if (q.kind === "ground") nG++;
      for (let tries = 0; nG < 4 && tries < 120 && pois.length; tries++) {
        const p = pois[Math.floor(prt() * pois.length)], a = prt() * Math.PI * 2, rr = (p.r || 40) * (0.5 + prt() * 0.45) + 8;
        const px = p.x + Math.cos(a) * rr, pz = p.z + Math.sin(a) * rr, fy = prt() * Math.PI * 2;
        if (Math.abs(px) > HALF - 60 || Math.abs(pz) > HALF - 60) continue;
        if (baseH(px, pz) < waterY + 0.8 || heightAt0(px, pz) < waterY + 0.8 || inRects(cityBld, px, pz, 4) || (cityKeepClear.length && inRects(cityKeepClear, px, pz, 4))) continue;
        if (houses.length && underHouse(px, pz)) continue;
        if (nearKit(px, pz, 7.5)) continue;
        const py = heightAt0(px, pz);
        let flat = true;
        for (let k = 0; k < 6 && flat; k++) { const b = k / 6 * Math.PI * 2; if (Math.abs(heightAt0(px + Math.cos(b) * 2.2, pz + Math.sin(b) * 2.2) - py) > 0.6) flat = false; }
        if (!flat) continue;
        let far = true;
        for (const q of portals) if (q.kind === "ground" && (q.x - px) * (q.x - px) + (q.z - pz) * (q.z - pz) < 60 * 60) { far = false; break; }
        if (!far) continue;
        let clear = true;
        for (let ci = 0; ci < colliders.length; ci++) {
          const c = colliders[ci];
          if (c.maxX < px - 3 || c.minX > px + 3 || c.maxZ < pz - 3 || c.minZ > pz + 3 || c.maxY < py + 0.2 || c.minY > py + 4) continue;
          clear = false; break;
        }
        if (!clear) continue;
        addPortal(px, py, pz, fy);
        nG++;
      }
    }
    _pKind = "island";
    if (isl && isl.tops.length) {
      const nullGeo = { attributes: {} };                                           // (islMat only scales a UV it finds: the baked geometries carry their own)
      const topM = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(isl.tops, false), Object.assign(islMat(islWhite, 0.95, nullGeo, 1), { vertexColors: true }));
      topM.name = "island:tops"; topM.castShadow = false; topM.receiveShadow = true; g.add(topM);
      const rockMat = Object.assign(islMat(rockC2, 1, nullGeo, 1), { vertexColors: !!islPhoto });
      rockMat.emissive.set(K.sky); rockMat.emissiveIntensity = 0.12;
      const rockM = new THREE.Mesh(BufferGeometryUtils.mergeGeometries(isl.rocks, false), rockMat);
      rockM.name = "island:rocks"; rockM.castShadow = false; rockM.receiveShadow = true; g.add(rockM);
    }
  }

  // scattered wilderness loot (all maps). 130 LAND spots, not 130 attempts: the
  // old loop spent its attempts on ocean too, so isla_viva (an island in a square
  // of sea) got ~50 spots against ~120 on the inland maps, and ended with 1.4 guns
  // per player (audit M2). This is the LAST rng consumer in buildMap (nothing after
  // it draws), so taking more draws here moves no building, prop or portal.
  // WAVE 7 (Savanna): 70 wild spots, not 130 - the other ~60 live in the compounds' buildings now (house() rolls their loot); a wild spot never lands inside a building.
  const wildN = city ? (mapId === "ashgrid" ? 70 : 100) : 130;               // (Wave 7b: the themed maps keep 100 wild spots: floor items out on the map are one draw each, a chest in a town street five)
  for (let i = 0, tries = 0; i < wildN && tries < wildN * 6; tries++) {
    const x = (rng() * 2 - 1) * (HALF - 60), z = (rng() * 2 - 1) * (HALF - 60);
    const y = heightAt0(x, z);
    if (baseH(x, z) < waterY + 0.5 || (cityBld.length && (inRects(cityBld, x, z, 1.2) || inRects(cityDecks, x, z, 1.2) || !openSpot(x, y + 0.5, z) || onProp(x, z)))) continue;
    i++;
    loot(x, y + 0.5, z, null);
    if (rng() < 0.12) chest(x, y + 0.6, z, null);
  }

  // ── merge batched boxes into one mesh per color (colour × tiled brick/panel) ─
  let _st = null;
  try { _st = structTex(aniso); } catch (e) { _st = null; }
  // Two of the ~30 batch colours are LIGHT SOURCES, not surfaces: the street-lamp
  // heads (streetFurniture) and the lighthouse lens. One material template served
  // every colour, so both rendered as dull cream boxes wearing the brick normal
  // map — mortar lines on a lamp lens — and neither fed the bloom pass.
  // Deliberately NOT doing the metal half of this (crane/water-tower steel at
  // roughness 0.42 / metalness 0.6): scene.environment is still null everywhere in
  // this game, so a metal lobe would reflect pure black and look worse, not better.
  const EMIT = { "#ffe9a8": 0xffe9a8, "#fff2b0": 0xfff2b0, "#ffb050": 0xff9a3c };      // (stage B: the crater village's brazier fires)
  // ONE MESH PER TEXTURE KIND, colour per VERTEX (lane S, 2026-10). The batches
  // were one merged mesh per colour x kind — ~30 meshes, each spanning the whole
  // map, so neither the camera nor the shadow camera could ever reject one: ~30
  // main-pass and ~30 shadow-pass draw calls a frame for ~9 k triangles, 29 of the
  // drop cluster's 39 shadow:map calls. Every non-emissive batch already shares
  // roughness/metalness/normalScale and differs only in colour and texture kind,
  // so the colour moves into a vertex attribute (linear, exactly what the material
  // colour converted to) and the kinds merge: diffuse = white x vColor x texel,
  // the same product as colour x texel, pixel for pixel. Same program family as
  // the terrain (vertexColors + map + normalMap). The two emissive colours keep
  // their own mesh each: emissive is a uniform.
  const _vc = new THREE.Color();
  const structMats = {};                          // tkind -> the ONE material every structure mesh of that kind shares (the map-wide batches and the Wave-7 district meshes)
  // LC-17 (P2-C): per-kind surface response. Every procedural wall was roughness 0.88 / metalness 0.04: brick, planks, plaster, shingles and corrugated steel
  // all caught the sun the same way. Now plaster is the most matte, shingles a little glossier, and metal a real metal (0.45 / 0.5: the IBL exists since the
  // look plan, so a metal lobe reflects the map's sky instead of black). Plus, on medium and up (LCFX), the world-shader layer: the wall-base wear band
  // (vertical faces within 0.85 m of the ground under them, up to 30 % darker at the ground: the 0.1-0.5 m band ~ 20 %), the CC0 grime photograph (stains / weathering, its light / dark only, a 6 m
  // tile and a turned second sample) and the cloud shadows. Same draw calls (the same meshes), one program per kind as before.
  const KIND_PBR = { s: [0.86, 0.03], plank: [0.9, 0.0], shingle: [0.8, 0.02], metal: [0.45, 0.5], block: [0.84, 0.02], stucco: [0.93, 0.0] };
  const STRUCT_LC = { LC_CLOUD: "", LC_WEAR: "" };
  const grimeTex = await grimePromise;
  // (r5/world) desktop medium+: the stain is the light outside-only weathering (LC_GRIME2, gain .z); low has no LCFX, phones keep LC_GRIME at .x unchanged
  if (grimeTex) { LCU.uLcGrime.value = grimeTex; LCU.uLcGrimeK.value.set(GRIME_GAIN, 1 / 6.0, BLDV ? GRIME_W10 : 0, 0); if (BLDV) STRUCT_LC.LC_GRIME2 = ""; else STRUCT_LC.LC_GRIME = ""; }
  if (BLDV) STRUCT_LC.LC_BOUNCE = "";
  else LCU.uLcGrimeK.value.set(0, 1 / 6.0, 0, 0);
  const bldTex = BLDV ? await bldPromise : null;     // (r5/world: the building detail array - or its neutral stand-in - on desktop medium+; null on low / phones)
  W._bldTex = bldTex; LCU.uLcBld.value = bldTex;      // (W._bldTex: a read-only handle for the gates)
  /** (r5/world) the building program: the face's code -> its detail layer, joints and relief (BLD_*), its roughness. `code` = the GLSL int expression.
   *  Patches a struct material's onBeforeCompile (the vertex side: `tki` -> vTki when the code is per vertex; `art`: the pictures' atlas branch) */
  function bldPatch(sh, code, perVertex, art) {
    sh.uniforms.uLcBld = LCU.uLcBld;
    let vh = "", fh = "";
    if (perVertex) { vh += "\nattribute float tki;\nvarying float vTki;"; fh += "\nvarying float vTki;"; }
    if (art) { vh += "\nvarying vec2 vArtUv;"; fh += "\nuniform sampler2D artMap;\nvarying vec2 vArtUv;"; sh.uniforms.artMap = { value: art }; }
    sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>" + vh)
      .replace("#include <begin_vertex>", "#include <begin_vertex>" + (perVertex ? "\nvTki = tki;" : "") + (art ? "\nvArtUv = uv;" : ""));
    sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>" + fh + BLD_GLSL_HEAD)
      .replace("#include <map_fragment>", bldAlbedo(code, art ? "texture2D( artMap, vArtUv )" : null))
      .replace("#include <color_fragment>", "#include <color_fragment>" + BLD_JOINT)
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = BL_R[ lcBC ];")
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nif ( BL_M[ lcBC ] >= 0.0 ) metalnessFactor = BL_M[ lcBC ];")     // (r5/furniture: the brushed metal; every other code keeps the material's)
      .replace("#include <normal_fragment_maps>", BLD_NORMAL);
    if (city && city.CK && city.CK.farFogFrag) sh.fragmentShader = sh.fragmentShader.replace("#include <fog_fragment>", city.CK.farFogFrag());     // (round 2: every building's far haze = the city kit's, citykit FAR_FOG_*)
  }
  function structMaterial(tkind) {
    let mat = structMats[tkind];
    if (mat) return mat;
    const pbr = KIND_PBR[tkind] || KIND_PBR.s;
    mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: pbr[0], metalness: pbr[1] });
    let tx = null;
    try { tx = KIND_TEX[tkind] ? KIND_TEX[tkind](aniso) : _st; } catch (e) { tx = _st; }
    if (tx) { mat.map = tx.map; mat.normalMap = tx.normal; mat.normalScale = new THREE.Vector2(0.5, 0.5); }
    if (bldTex && tx) {                              // (r5/world, desktop medium+) one program for every kind: the code is a uniform
      const code = BLD_KIND_CODE[tkind] != null ? BLD_KIND_CODE[tkind] : 0;
      mat.customProgramCacheKey = () => "lc-struct-bld-k1";
      mat.onBeforeCompile = (sh) => { sh.uniforms.uLcBldCode = { value: code }; sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform int uLcBldCode;"); bldPatch(sh, "uLcBldCode", false, null); };
    }
    if (LCFX) lcPatch(mat, STRUCT_LC);
    return (structMats[tkind] = mat);
  }
  /** Wave 7b: the brick/stone ("s") and plank textures in one material - vertex attribute `tki` 0 = s, 1 = plank (both 256 px tiling canvases, identity transforms, the same UVs) */
  let dualMat = null;
  function dualStructMaterial() {
    if (dualMat) return dualMat;
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.88, metalness: 0.04 });
    let pk = null, sc = null;
    try { pk = plankTex(aniso); sc = stuccoTex(aniso); } catch (e) { pk = sc = null; }
    if (_st && pk && sc) {
      mat.map = _st.map; mat.normalMap = _st.normal; mat.normalScale = new THREE.Vector2(0.5, 0.5);
      const SC = THREE.ShaderChunk;
      // (W10 R3A fix5, orchestrator ruling R3A-6) THE ART VARIANT, desktop medium and up only (W10V and the atlas texture made): a 7th sampler, the art atlas
      // (assets/tex/interior_art.jpg), read where tki = 3 (the pictures: housegen meshData opts.art) at the RAW uv (the atlas cell; the struct textures keep
      // vMapUv). Its own program cache key: the low / touch program (no W10V) is the unchanged "lc-struct-mix-v3" below, byte for byte, and on medium+ this
      // program REPLACES it (the same one struct-mix program per page: no new program, no new draw call - the pictures ride in the insides' batch)
      const art = artTexW;
      const pick3 = (a, b, c, uv) => "( texture2D( " + a + ", " + uv + " ) * ( 1.0 - step( 0.5, vTki ) ) + texture2D( " + b + ", " + uv + " ) * ( step( 0.5, vTki ) - step( 1.5, vTki ) ) + texture2D( " + c + ", " + uv + " ) * step( 1.5, vTki ) )";
      mat.customProgramCacheKey = art ? () => "lc-struct-mix-v3-art" : () => "lc-struct-mix-v3";
      if (bldTex) {                                  // (r5/world, desktop medium+) the building program REPLACES the W10 one: the code per vertex (tki), the art branch
        mat.customProgramCacheKey = () => "lc-struct-bld-v1" + (art ? "-art" : "");
        mat.onBeforeCompile = (sh) => bldPatch(sh, "int( vTki + 0.5 )", true, art);
      } else mat.onBeforeCompile = (sh) => {
        // LC-17: the per-kind roughness of the three kinds this material mixes (brick / stone, plank, plaster: KIND_PBR)
        sh.fragmentShader = sh.fragmentShader.replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = vTki < 0.5 ? " + KIND_PBR.s[0].toFixed(3) + " : ( vTki < 1.5 ? " + KIND_PBR.plank[0].toFixed(3) + " : " + KIND_PBR.stucco[0].toFixed(3) + " );");
        sh.uniforms.map2 = { value: pk.map }; sh.uniforms.normalMap2 = { value: pk.normal }; sh.uniforms.map3 = { value: sc.map }; sh.uniforms.normalMap3 = { value: sc.normal };
        sh.vertexShader = sh.vertexShader.replace("#include <common>", "#include <common>\nattribute float tki;\nvarying float vTki;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvTki = tki;");
        sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nuniform sampler2D map2;\nuniform sampler2D normalMap2;\nuniform sampler2D map3;\nuniform sampler2D normalMap3;\nvarying float vTki;")
          .replace("#include <map_fragment>", SC.map_fragment.split("texture2D( map, vMapUv )").join(pick3("map", "map2", "map3", "vMapUv")))
          .replace("#include <normal_fragment_maps>", SC.normal_fragment_maps.split("texture2D( normalMap, vNormalMapUv )").join(pick3("normalMap", "normalMap2", "normalMap3", "vNormalMapUv")));     // (every occurrence: the chunk samples the normal map in its object-space AND its tangent-space branch)
        if (art) {                                     // (W10 R3A fix5) the art variant: tki >= 2.5 takes the atlas texel at the raw uv; its normal is the stucco pick (near flat)
          sh.uniforms.artMap = { value: art };
          sh.vertexShader = sh.vertexShader.replace("varying float vTki;", "varying float vTki;\nvarying vec2 vArtUv;").replace("vTki = tki;", "vTki = tki;\nvArtUv = uv;");
          sh.fragmentShader = sh.fragmentShader.replace("varying float vTki;", "varying float vTki;\nuniform sampler2D artMap;\nvarying vec2 vArtUv;")
            .split(pick3("map", "map2", "map3", "vMapUv")).join("( " + pick3("map", "map2", "map3", "vMapUv") + " * ( 1.0 - step( 2.5, vTki ) ) + texture2D( artMap, vArtUv ) * step( 2.5, vTki ) )");
        }
      };
    }
    if (LCFX) lcPatch(mat, STRUCT_LC);
    return (dualMat = mat);
  }
  /** Merge one batch set (colour|kind -> geometries) into one mesh per texture kind plus one per emissive colour. `tag` = "" for the map-wide set, else the district id. */
  function mergeBatchSet(bset, tag) {
    const kindGroups = {};                        // tkind -> [geometry with a color attribute]
    const nsGroups = {};                          // (K1 re-run) tkind -> pre-coloured house geometry that casts no shadow (a ruin's wreckage, "vcn|<kind>")
    for (const bkey in bset) {
      const bar = bkey.lastIndexOf("|");
      const color = bkey.slice(0, bar);
      // (7A2: a Savanna district draws its tower walls with the brick struct texture too: one structure draw call fewer per town, two with the shadow pass.
      //  D2: and its roofs: a roof is a tinted terracotta / slate / tin slab seen from 30 m or more, and the "shingle" texture was a whole extra mesh per district -
      //  12 draw calls of a drop view over six towns and compound cells. The same goes for the Savanna landmarks' batch; the other maps keep every kind)
      const bk = bkey.slice(bar + 1);
      const tkind = (tag || city) && (bk === "block" || bk === "shingle") ? "s" : bk;
      if (EMIT[color]) continue;                    // built below, one mesh per colour
      if (color === "vcn") { const l = nsGroups[bk] || (nsGroups[bk] = []); for (const geo of bset[bkey]) l.push(geo); continue; }
      const list = kindGroups[tkind] || (kindGroups[tkind] = []);
      if (color === "vc") { for (const geo of bset[bkey]) list.push(geo); continue; }        // (WAVE 8: a housegen house's faces carry their own vertex colours)
      _vc.set(color);
      for (const geo of bset[bkey]) {
        const n = geo.attributes.position.count, ca = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) { ca[i * 3] = _vc.r; ca[i * 3 + 1] = _vc.g; ca[i * 3 + 2] = _vc.b; }
        geo.setAttribute("color", new THREE.BufferAttribute(ca, 3));
        list.push(geo);
      }
    }
    // Wave 7b (a themed map's district): the brick/stone kind and the plank kind share ONE mesh - a lodge district is half plank walls, half stone and shingle, and the two
    // were two draw calls (four with the shadow pass) in every view that saw it: 10-13 districts in a Deepwood street view. A per-vertex texture index picks the texture
    // (dualStructMaterial: the same lighting, the same UVs and texture transforms, two samplers); Savanna keeps its kinds (its frames are untouched).
    const DUAL = [["s", 0], ["plank", 1], ["stucco", 2]];
    if (tag && city && (mapId !== "ashgrid" || houses.length) && DUAL.filter(([k]) => kindGroups[k]).length >= 2) {      // (WAVE 8: Savanna's districts too, now that its houses wear brick, plaster and plank in one district)
      const both = [];
      for (const [k, v] of DUAL) for (const geo of (kindGroups[k] || [])) { if (!(BLDV && geo.attributes.tki)) geo.setAttribute("tki", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(v), 1)); both.push(geo); }   // (r5/world: a house face keeps its own surface code)
      const mergedB = BufferGeometryUtils.mergeGeometries(both, false);
      if (mergedB) {
        for (const [k] of DUAL) delete kindGroups[k];
        const mesh = new THREE.Mesh(mergedB, dualStructMaterial());
        mesh.castShadow = true; mesh.receiveShadow = true;
        mesh.name = "structures:mix@" + tag; mesh.userData.district = tag; mesh.userData.lcPart = "structure"; if (distParts.has(tag)) mesh.userData.parts = distParts.get(tag);
        g.add(mesh);
      }
    }
    for (const tkind in kindGroups) {
      if (BLDV) for (const geo of kindGroups[tkind]) if (geo.attributes.tki) geo.deleteAttribute("tki");     // (r5/world: one kind, one code - structMaterial's own; every merged geometry the same attributes)
      const merged = BufferGeometryUtils.mergeGeometries(kindGroups[tkind], false);
      const mesh = new THREE.Mesh(merged, structMaterial(tkind));
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.name = "structures:" + tkind + (tag ? "@" + tag : "");
      mesh.userData.lcPart = "structure";                                         // (WAVE 8: what the mesh IS, for the gates: a town called "yard" is not a yard decal)
      if (tag) { mesh.userData.district = tag; if (distParts.has(tag)) mesh.userData.parts = distParts.get(tag); }
      g.add(mesh);
    }
    // (K1 re-run) the district's NO-SHADOW twin: a ruin's wreckage (housegen ns boxes: rubble, remnants, scorch, burnt roof plates), the mix material and program,
    // receives shadow, never casts (installCityCull leaves it alone: userData.noCast) - the depth pass no longer re-draws ~375 triangles per ruin house
    const nsGeos = [];
    for (const [k, v] of DUAL) for (const geo of (nsGroups[k] || [])) { if (!(BLDV && geo.attributes.tki)) geo.setAttribute("tki", new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count).fill(v), 1)); nsGeos.push(geo); }
    if (nsGeos.length) {
      const mergedN = BufferGeometryUtils.mergeGeometries(nsGeos, false);
      if (mergedN) {
        const mesh = new THREE.Mesh(mergedN, dualStructMaterial());
        mesh.castShadow = false; mesh.receiveShadow = true;
        mesh.name = "structures:mixns" + (tag ? "@" + tag : ""); mesh.userData.lcPart = "structure"; mesh.userData.noCast = true;
        if (tag) { mesh.userData.district = tag; if (distParts.has(tag)) mesh.userData.parts = distParts.get(tag); }
        g.add(mesh);
      }
    }
    for (const bkey in bset) {
      const color = bkey.slice(0, bkey.lastIndexOf("|"));
      const emit = EMIT[color];
      if (!emit) continue;                          // merged per kind above
      const merged = BufferGeometryUtils.mergeGeometries(bset[bkey], false);
      const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.5, metalness: 0 });
      // 1.4 already clipped to white on screen, so the extra headroom costs nothing
      // visible on the lamp itself — but the bloom pass samples the HDR render target
      // BEFORE OutputPass tonemaps it, so values above the 0.72 threshold are what
      // actually produce the glow. 2.8 makes street lamps and the lighthouse lens read
      // as light sources at distance. Do NOT chase this with kn.bloom.strength instead:
      // a global raise blooms the Deepwood snow and the Savanna sand, which is exactly
      // the "bloom haze" that 0.14 was tuned to prevent.
      mat.emissive = new THREE.Color(emit); mat.emissiveIntensity = 2.8; mat.toneMapped = false;
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = true; mesh.receiveShadow = true;
      if (tag) { mesh.name = "structures:emit@" + tag; mesh.userData.district = tag; if (distParts.has(tag)) mesh.userData.parts = distParts.get(tag); }
      g.add(mesh);
    }
  }
  mergeBatchSet(batches, "");
  for (const [did, sk] of districtSinks) mergeBatchSet(sk, did);
  // Wave 7b stage B: the turning mill wheels (buildWaterMill): one plank-material mesh each, turned about the axle (world pivot + axis) at 0.55 rad/s while the camera is within 320 m
  for (const wh of millWheels) {
    const list = [];
    for (const [geo, color] of wh.geos) {
      _vc.set(color);
      const n = geo.attributes.position.count, ca = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { ca[i * 3] = _vc.r; ca[i * 3 + 1] = _vc.g; ca[i * 3 + 2] = _vc.b; }
      geo.setAttribute("color", new THREE.BufferAttribute(ca, 3));
      list.push(geo);
    }
    const merged = BufferGeometryUtils.mergeGeometries(list, false);
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, structMaterial("plank"));
    mesh.name = "mill:wheel"; mesh.castShadow = true; mesh.receiveShadow = true; mesh.matrixAutoUpdate = false;
    g.add(mesh);
    const P = new THREE.Vector3(wh.pivot[0], wh.pivot[1], wh.pivot[2]), A = new THREE.Vector3(wh.axis[0], wh.axis[1], wh.axis[2]).normalize(), mR = new THREE.Matrix4(), mT = new THREE.Matrix4();
    let ang = 0;
    trackUpdater((dt) => {
      const cam = W.camera;
      if (cam && (cam.position.x - P.x) * (cam.position.x - P.x) + (cam.position.z - P.z) * (cam.position.z - P.z) > 320 * 320) return;
      ang = (ang + dt * 0.55) % (Math.PI * 2);
      mesh.matrix.makeTranslation(P.x, P.y, P.z).multiply(mR.makeRotationAxis(A, ang)).multiply(mT.makeTranslation(-P.x, -P.y, -P.z));
      mesh.matrixWorldNeedsUpdate = true;
    });
  }
  await yieldPhase();                                // phase 2/3 done

  // ── near-lamp point-light pool ────────────────────────────────────────────
  // Every emissive-looking prop in the world was an unlit box: a match scene holds
  // exactly one DirectionalLight and one HemisphereLight (grep for PointLight over
  // runtime/ returns one hit, the MENU diorama's fill), so a street lamp lit nothing
  // and POIs read as props rather than places. A FIXED-SIZE pool is what makes this
  // affordable — three recompiles every lit material when the light COUNT changes,
  // so the lights are created once and only ever MOVED, and intensity 0 is used to
  // park a spare rather than .visible (which would change the count). Capped at 4
  // rather than the 8 the audit suggested, and off entirely on 'low', because in a
  // forward renderer each one is evaluated per fragment on every lit material and
  // the performance dimension is also below parity.
  const NLAMP = TIER_Q.lamps;                         // (0 on low, 4; ULTRA 6: the count is fixed for the match, so no program ever changes)
  if (NLAMP && lampPts.length) {
    const pool = [];
    for (let i = 0; i < NLAMP; i++) {
      const pl = new THREE.PointLight(0xffdc9a, 0, 17, 2);   // intensity set per tick; distance bounds the falloff
      pl.castShadow = false; pl.position.set(0, -999, 0);
      g.add(pl); pool.push(pl);
    }
    let lampT = 9;
    trackUpdater((dt) => {
      lampT += dt; if (lampT < 0.5) return; lampT = 0;
      const cam = W.camera; if (!cam) return;
      const near = [];
      for (const p of lampPts) {
        const d2 = (p.x - cam.position.x) ** 2 + (p.z - cam.position.z) ** 2;
        if (d2 < 3600) near.push({ p, d2 });        // 60 m
      }
      near.sort((a, b) => a.d2 - b.d2);
      for (let i = 0; i < NLAMP; i++) {
        const n = near[i];
        if (n) { pool[i].position.set(n.p.x, n.p.y, n.p.z); pool[i].intensity = 6; }
        else pool[i].intensity = 0;
      }
    });
  }

  // ── merge roads + parking lots into one flat asphalt ribbon mesh ──────────
  if (roadGeos.length) {
    const roadCol = mapId === "ashgrid" ? "#3d4045" : city && SAV.ground ? SAV.ground.road : mapId === "deepwood" ? "#5f4f3c" : "#7c6a4e";
    const rmerged = BufferGeometryUtils.mergeGeometries(roadGeos, false);
    // (Wave 7b stage B: a depth bias, the decals' rule: where a ribbon chord dips a few cm under a terrain triangle - a diagonal link across a valley side - the road wins the depth test instead
    //  of showing grass slivers through it; a state, not a program variant)
    const rmat = new THREE.MeshStandardMaterial({ color: roadCol, roughness: 0.98, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    try { const gt = groundTex(aniso); rmat.map = gt.map; rmat.normalMap = gt.normal; rmat.normalScale = new THREE.Vector2(0.3, 0.3); } catch (e) {}
    if (photo && photo.asphalt && rmat.map) {
      // P2.5: the road_asphalt photograph as DETAIL over the road colour (the same divide-by-its-own-average rule as the terrain): grit and
      // wear in the road colour of the map, one tile per ROAD_TILE (6 m, the uv the ribbons already carry)
      const A = PHOTO_FILES.photoAsphalt.avg;
      rmat.customProgramCacheKey = () => "lc-road-photo-v1";
      rmat.onBeforeCompile = (sh) => {
        sh.uniforms.tAsph = { value: photo.asphalt };
        sh.fragmentShader = sh.fragmentShader
          .replace("#include <common>", "#include <common>\nuniform sampler2D tAsph;")
          .replace("#include <map_fragment>", `#include <map_fragment>
{
  vec3 r = clamp(texture2D(tAsph, vMapUv).rgb / ${glslV3(A)}, 0.3, 2.6);
  diffuseColor.rgb *= mix(vec3(dot(r, ${PH_LUM})), r, 0.35);
}`);
      };
    }
    if (LCFX) lcPatch(rmat, { LC_CLOUD: "", LC_AO: "" });                                // LC-74 / LC-41: the roads are ground too
    const rmesh = new THREE.Mesh(rmerged, rmat);
    rmesh.receiveShadow = true; rmesh.name = "roads";
    g.add(rmesh);
    gndAdd(W, rmesh, mapId === "deepwood" ? GK_TRACK : GK_ROAD, null);
  }

  // ── instanced props from GLBs ─────────────────────────────────────────────
  // WAVE 8: a tree whose crown would reach into a furnished house's upper storey (a palm 4 m from a two-storey wall put its fronds through the upstairs window:
  // interiorcheck kit-agree, Isla Viva s1) is not planted. Crown radius x the tree's scale: palm 4.2 m, broadleaf 3.8 m, pine / birch 2.2 m; one-storey houses keep their trees (the crown
  // overhangs the roof). Draw-then-reject: every tree was drawn before this filter, nothing else moves.
  let hgTreesDropped = 0;
  if (houses.length) {
    const tall = houses.filter((H) => H.storeys >= 2);
    for (const kind of ["palm", "tree", "pine", "birch"]) {
      const l = props[kind]; if (!l || !l.length || !tall.length) continue;
      const cr = kind === "palm" ? 4.2 : kind === "tree" ? 3.8 : 2.2;
      props[kind] = l.filter((it) => {
        const r = cr * (it.s || 1);
        for (const H of tall) { const a = H.aabb; const dx = Math.max(a.min[0] - it.x, 0, it.x - a.max[0]), dz = Math.max(a.min[2] - it.z, 0, it.z - a.max[2]); if (dx * dx + dz * dz < r * r) { hgTreesDropped++; return false; } }
        return true;
      });
    }
  }
  // ── cars off (WORLD_CARS, see its export) ────────────────────────────────────────────────────────────────────────────────────────────────
  // Every placement test that had to see a car (wild loot's onProp / openSpot, the ground portals' kit check, the yard dressing, the rotation-cover gaps) has run;
  // nothing below draws from the shared stream. With the switch off the car anchors are dropped HERE, before grounding, drawing and colliders: the prop draw
  // loop skips an empty kind (no car.glb request, no instanced mesh, no collider - the bots' nav grid is built from the colliders), and placeCityKit never sees
  // a "cars/" entry (no car GLB, no car palette, no kit car collider). M.cars records what was removed (the gates read it).
  // r5/cars (WORLD_CARS true): every placed car gets its realistic model and paint (assignCar: a hash of its anchor, by its set), scale 1 and so its model's
  // table (settleProp grounds and tilts it on the model's tyre contact outline); the town's street cars leave the kit list for kitCars (placeCityKit never
  // draws a Kenney car; their road y stays) - all of them are kept, dropped, collided and drawn in the car section above the collider hash.
  const kitCars = [];
  const carsOff = { enabled: WORLD_CARS, wrecks: props.car.length, coverCars: coverProps.car.length, kitCars: city && city.kit ? city.kit.filter((e) => /^cars\//.test(e.type)).length : 0, coverWalls: carCoverWalls, removed: [] };
  if (WORLD_CARS) {
    for (const [lists, def] of [[props, "wild"], [coverProps, "cover"]]) for (const it of lists.car) { const a = assignCar(mapId, it.cset || def, it.x, it.z, null, null); it.model = a.model; it.paint = a.paint; it.s = 1; }
    if (city && city.kit) {
      const keep = [];
      for (const e of city.kit) { if (/^cars\//.test(e.type)) { const ci = kitCarItem(e); ci.set = false; ci.flat = true; settleProp("car", ci); kitCars.push(ci); } else keep.push(e); }   // (r6: on the drawn street / lot, level)
      city.kit.length = 0; for (const e of keep) city.kit.push(e);
    }
  }
  if (!WORLD_CARS) {
    for (const it of props.car) carsOff.removed.push({ set: "wreck", x: it.x, z: it.z, ry: it.ry || 0 });
    for (const it of coverProps.car) carsOff.removed.push({ set: "cover", x: it.x, z: it.z, ry: it.ry || 0 });
    props.car.length = 0; coverProps.car.length = 0;
    if (city && city.kit) {
      const keep = [];
      for (const e of city.kit) { if (/^cars\//.test(e.type)) { carsOff.removed.push({ set: "kit", type: e.type, x: e.x, y: e.y, z: e.z, rot: e.rot }); } else keep.push(e); }
      city.kit.length = 0; for (const e of keep) city.kit.push(e);
    }
  }
  const propStats = finalizeProps();   // slope rejection + ground fit for every placed prop (see the grounding block above scatterTrees)
  if (houses.length) propStats.treesNearHouses = hgTreesDropped;
  if (yardInfo) propStats.yard = yardInfo;
  const instRefs = {};   // kind -> [{inst, baseMatrixes}]
  // ── LC-38 foliage wind (medium and up) ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  // A map-local CLONE of a foliage GLB material (the GLB's own material is shared with the menu diorama and the probes' reference meshes) with the wind
  // vertex term (see LC_VERT_WIND): kind height, sway at the top, leaf flutter. Plus the cloud shadows. The near shadow casters get a depth material with the
  // same sway, so a tree's shadow moves with its crown.
  const WIND_K = { tree: [6.5, 0.42, 0.065], pine: [8, 0.34, 0.04], birch: [7, 0.46, 0.075], palm: [7, 0.6, 0.07], bush: [1.4, 0.09, 0.035], grass: [0.6, 0.12, 0] };   // [kind height m, crown sway m, leaf flutter m]
  const windDefs = (kind) => { const w = WIND_K[kind]; return { LC_WIND: "", LC_WIND_H: w[0].toFixed(2), LC_WIND_A: w[1].toFixed(3), LC_WIND_FLUT: w[2].toFixed(3) }; };
  const windMats = new Map(), windDepth = new Map();
  function windMat(kind, mat) {
    if (!LCFX || !WIND_K[kind] || !mat || Array.isArray(mat) || !mat.isMeshStandardMaterial) return mat;
    const key = kind + "|" + mat.uuid;
    let m = windMats.get(key);
    if (!m) { m = mat.clone(); m.name = (mat.name || kind) + ":wind"; lcPatch(m, Object.assign({ LC_CLOUD: "" }, windDefs(kind))); windMats.set(key, m); }
    return m;
  }
  function windDepthMat(kind) {
    if (!LCFX || !WIND_K[kind]) return undefined;
    let m = windDepth.get(kind);
    if (!m) { m = lcPatch(new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking }), windDefs(kind)); windDepth.set(kind, m); }
    return m;
  }
  // ── LC-89 per-instance culled prop draws ───────────────────────────────────────────────────────────────────────────────────────────────────────
  // Every prop kind was ONE InstancedMesh spanning the whole map (bounding radii 850-1,011 m): three can never cull it, so every tree, bush, rock, car and
  // container of the map was drawn in every frame - 76-83 % of a ground frame's triangles (perf audit: 992 k of 1.31 M on Savanna, 1.19 M of 1.42 M on
  // Deepwood), most of them behind the camera or fogged out. Chunking into cells buys that back with far MORE draw calls; instead each map-wide mesh stays
  // the REFERENCE (invisible: every instance at its true matrix, index i = props[kind][i], what destroyProp, the placement / collision probes and the census
  // read) and a DRAWN twin holds only the instances inside the camera frustum and within the tier's draw distance, compacted to the front of its instance
  // buffer: the SAME one draw call per kind part, a fraction of the triangles. The cull re-runs only when it can matter (the camera moved > 2 m or turned
  // > 3 degrees, the draw distance moved, a prop died, the near-tree swap changed), against the frustum widened by 4 m + 4 degrees so a recull is never
  // late, and uploads only the live range. Distance: the tier's (low 600, medium 780, high 1,000, ULTRA 1,650 m), x up to 2.1 with height above the ground
  // (the drop sees the map's forests to the horizon); the last 12 % of it shrinks an instance to nothing (no pop). Allocation-free per frame.
  const culls = [];                                   // per kind: { list, parts: [{ draw, src, lod }], cx, cy, cz, cr, hid }
  let carsDraw = null;                              // r5/cars: cars.js's drawing ({ mesh, models, cull, stats }), built in the car section; the cull pass below runs its LOD / distance cull
  let treesHD = null, treesClutter = null;          // W10 gfx-trees: trees.js's drawing on desktop high / ultra (null on every other tier), the tuft layer it dresses
  let cullDirty = true, cullFn = null;              // (cullFn: the updater; map.cullNow() runs it at once - a camera CUT (spectate, a probe's pinned view) need not wait a frame)
  function addCulled(kind, list, ref, mat, lodPart) {
    let K2 = null;
    for (const q of culls) if (q.kind === kind) { K2 = q; break; }
    if (!K2) { K2 = { kind, list, parts: [], cx: null, cy: null, cz: null, cr: null, hid: null }; culls.push(K2); }
    const dg = ref.geometry.clone(); dg.userData = {};            // (no kind tag: the probes read the reference meshes only)
    const draw = new THREE.InstancedMesh(dg, mat, list.length);
    draw.castShadow = false; draw.receiveShadow = true; draw.frustumCulled = false; draw.count = 0;
    draw.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    draw.name = "props:" + kind; draw.userData.lcCulled = kind;
    g.add(draw);
    ref.visible = false; ref.userData.lcReference = true;
    K2.parts.push({ draw, arr: draw.instanceMatrix.array, src: ref.instanceMatrix.array.slice(0, list.length * 16), lod: !!lodPart, geo: ref.geometry });
    return draw;
  }
  function finishCulls() {
    const _sp = new THREE.Sphere(), _m = new THREE.Matrix4();
    for (const K2 of culls) {
      const n = K2.list.length;
      K2.cx = new Float32Array(n); K2.cy = new Float32Array(n); K2.cz = new Float32Array(n); K2.cr = new Float32Array(n);
      for (const pt of K2.parts) if (!pt.geo.boundingSphere) pt.geo.computeBoundingSphere();
      for (let i = 0; i < n; i++) {
        let cx = 0, cy = 0, cz = 0, r = -1;
        for (const pt of K2.parts) {
          _m.fromArray(pt.src, i * 16);
          _sp.copy(pt.geo.boundingSphere).applyMatrix4(_m);
          if (r < 0) { cx = _sp.center.x; cy = _sp.center.y; cz = _sp.center.z; r = _sp.radius; }
          else { const d = Math.sqrt((_sp.center.x - cx) ** 2 + (_sp.center.y - cy) ** 2 + (_sp.center.z - cz) ** 2) + _sp.radius; if (d > r) r = d; }
        }
        K2.cx[i] = cx; K2.cy[i] = cy; K2.cz[i] = cz; K2.cr[i] = Math.max(0.5, r);
      }
    }
    if (!culls.length) return;
    const _f = new THREE.Frustum(), _pv = new THREE.Matrix4();
    // the last cull's camera (x, y, z, fwd x, y, z, distance, aspect, fov) in a typed array: no boxed doubles in the closure; PL / CO: the planes, the counts
    const LS = new Float64Array([1e9, 1e9, 1e9, 0, 0, 0, 0, 0, 0]), PL = new Float64Array(24), CQ = new Float64Array(6), CO = new Int32Array(2);
    W._lcCullStats = { culls: 0, drawn: 0, total: 0, D: 0 };
    trackUpdater(cullFn = () => {
      const cam = W.camera;
      if (!cam || !cam.matrixWorld) return;
      const e = cam.matrixWorld.elements;
      if (!cullDirty) {                               // (the every-frame test, as few float ops as possible: under 2 m and 3 degrees nothing re-culls; the distance only
        const mx = e[12] - LS[0], my = e[13] - LS[1], mz = e[14] - LS[2];          //  changes with height, so it is re-derived on a re-cull only)
        if (mx * mx + my * my + mz * mz < 4 && e[8] * LS[3] + e[9] * LS[4] + e[10] * LS[5] < -0.99863 && cam.aspect === LS[7] && cam.fov === LS[8]) return;
      }
      const px = e[12], py = e[13], pz = e[14], fx = -e[8], fy = -e[9], fz = -e[10];
      const agl = py - Math.max(heightAt0(px, pz), waterY);
      const af = agl <= 40 ? 1 : agl >= 312 ? 2.1 : 1 + (agl - 40) / 247;
      const D = TIER_Q.propD * af;
      cullDirty = false; LS[0] = px; LS[1] = py; LS[2] = pz; LS[3] = fx; LS[4] = fy; LS[5] = fz; LS[6] = D; LS[7] = cam.aspect; LS[8] = cam.fov;
      _pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
      _f.setFromProjectionMatrix(_pv);
      for (let k = 0; k < 6; k++) { const pl = _f.planes[k]; PL[k * 4] = pl.normal.x; PL[k * 4 + 1] = pl.normal.y; PL[k * 4 + 2] = pl.normal.z; PL[k * 4 + 3] = pl.constant; }
      CQ[0] = px; CQ[1] = py; CQ[2] = pz; CQ[3] = D * D; CQ[4] = D * 0.88; CQ[5] = 1 / (D * 0.12);
      let drawnN = 0, totalN = 0;
      for (let q = 0; q < culls.length; q++) {
        const K2 = culls[q], parts = K2.parts;
        totalN += K2.list.length;
        if (treesHD !== null && treesHD.solo(K2.kind)) { for (let k = 0; k < parts.length; k++) parts[k].draw.count = 0; continue; }     // (drawn by trees.js)
        lcCullKind(K2.list, K2.cx, K2.cy, K2.cz, K2.cr, K2.hid, parts, PL, CQ, CO);
        const nOut = CO[0], nLod = CO[1];
        for (let k = 0; k < parts.length; k++) {
          const pt = parts[k], im = pt.draw.instanceMatrix, c = pt.lod ? nLod : nOut;
          pt.draw.count = c;
          im.clearUpdateRanges(); if (c) im.addUpdateRange(0, c * 16); im.needsUpdate = true;
        }
        drawnN += nOut;
      }
      if (carsDraw) carsDraw.cull(px, py, pz, D);     // r5/cars: visibility by the same draw distance, near / far / lod2 by distance (cars.js)
      if (treesHD !== null) treesHD.cull(PL, px, py, pz, D);
      const st = W._lcCullStats; st.culls++; st.drawn = drawnN; st.total = totalN; st.D = Math.round(D);
    });
  }
  // Which kinds collide. The SHAPE of every collider comes from the baked table (pushPropColliders); these radii are only the legacy
  // fallback for a client whose table did not load.
  const propColliderKinds = { palm: 0.5, tree: 0.6, pine: 0.55, birch: 0.5, rocks: 1.4, car: 1.6, container: 2.2, barrel: 0.55 };
  // destructible props: hp per prop; 0/undefined = indestructible cover (rock/car/container).
  // barrel hp 1 = pops on any hit (explodes); trees take a few rounds then fall.
  const propHP = { barrel: 1, tree: 46, pine: 58, palm: 42, birch: 40 };
  const SHADOW_KINDS = { palm: 1, tree: 1, pine: 1, birch: 1 };
  const shadowSrc = [];   // {kind, list, geo, mat, mats} — source for the near-caster proxies
  /** The colliders of one prop instance, from its baked table entry (contract C-COLL: every one an axis-aligned box from mkCollider).
   *  Metres in the table are at it.s = 1 and relative to the anchor (it.x, it.z); y = 0 is the drawn base. A part below 0.3 m cannot stop
   *  a walker (STEP_UP is 0.55) or a body-height bullet, so it gets no box. All of this is a pure function of (table, it): a squad client
   *  derives exactly the same boxes whether or not the GLB loaded. */
  function pushPropColliders(kind, tk, it, idx) {
    const hp = propHP[kind] || 0, sc = it.s, ry = it.ry || 0;
    let c = Math.cos(ry), sn = Math.sin(ry);
    if (Math.abs(sn) < 1e-9) sn = 0;
    if (Math.abs(c) < 1e-9) c = 0;                                        // quarter turns are EXACT
    const tg = it.tx || it.tz ? it : null;                                 // a prop laid on a ground plane (cars, containers): each box spans the lowest and highest point of its part
    // y range of a box centred (ox, oz) from the anchor with half extents (ex, ez): level, or the tilted part's own lowest .. highest point
    const yLo = (ox, oz, ex, ez) => it.y + (tg ? tg.tx * ox + tg.tz * oz - Math.abs(tg.tx) * ex - Math.abs(tg.tz) * ez : 0);
    const yHi = (ox, oz, ex, ez, top) => it.y + top + (tg ? tg.tx * ox + tg.tz * oz + Math.abs(tg.tx) * ex + Math.abs(tg.tz) * ez : 0);
    for (const p of tk.parts) {
      const top = p.top * sc;
      if (p.t === "round") {
        const cx = it.x + (p.c[0] * c + p.c[1] * sn) * sc, cz = it.z + (-p.c[0] * sn + p.c[1] * c) * sc, r = p.r * sc;   // a round trunk: the same square at any yaw
        colliders.push(mkCollider("box", cx - r, cx + r, it.y, it.y + top, cz - r, cz + r, -1, kind, idx, hp));
      } else if (p.t === "rect") {
        const hx = p.h[0] * sc, hz = p.h[1] * sc;
        const wx = it.x + (p.c[0] * c + p.c[1] * sn) * sc, wz = it.z + (-p.c[0] * sn + p.c[1] * c) * sc;
        if (!p.prof && (sn === 0 || c === 0)) {
          const ex = Math.abs(c) * hx + Math.abs(sn) * hz, ez = Math.abs(sn) * hx + Math.abs(c) * hz, ox = wx - it.x, oz = wz - it.z;
          colliders.push(mkCollider("box", wx - ex, wx + ex, yLo(ox, oz, ex, ez), yHi(ox, oz, ex, ez, top), wz - ez, wz + ez, -1, kind, idx, hp));
        } else {
          // a yawed car: a chain of <= 3 boxes along the body instead of one AABB of the whole rotated rectangle. A part with a height profile
          // (the car: hood 0.83 m, cabin 1.30 m, trunk 0.89 m) is ALWAYS a chain of its slices, each box as tall as its slice, so a body-height
          // shot passes over the hood the way it passes over the drawn mesh. (At a quarter turn the same formulas give exact boxes.)
          const longX = hx >= hz, Lh = longX ? hx : hz, Sh = longX ? hz : hx;
          const n = p.prof ? p.prof.length : Math.min(3, Math.max(1, Math.ceil(Lh * 2 / 1.6))), sa = Lh / n;
          const ax = Math.abs(c) * (longX ? sa : Sh) + Math.abs(sn) * (longX ? Sh : sa);
          const az = Math.abs(sn) * (longX ? sa : Sh) + Math.abs(c) * (longX ? Sh : sa);
          for (let k = 0; k < n; k++) {
            const u = -Lh + (k + 0.5) * (2 * Lh / n), ox = longX ? u * c : u * sn, oz = longX ? -u * sn : u * c, tk2 = p.prof ? p.prof[k] * sc : top;
            colliders.push(mkCollider("box", wx + ox - ax, wx + ox + ax, yLo(wx - it.x + ox, wz - it.z + oz, ax, az), yHi(wx - it.x + ox, wz - it.z + oz, ax, az, tk2), wz + oz - az, wz + oz + az, -1, kind, idx, hp));
          }
        }
      } else if (p.t === "hull") {
        if (p.top * sc < 0.3) continue;
        let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
        if (p.byScale) {
          // a part with a footprint per instance scale (the crooked birch, the bending tree): the outline of the trunk inside the player's 1.8 m body band
          // depends on it.s (the band reaches table height 1.8 / s), so take the two tabulated scales around s and interpolate the box extents between them
          // (_tools/bake_prop_colliders.mjs `byScale`). Still ONE axis-aligned box per prop.
          const L = p.byScale; let k = 0; while (k < L.length - 1 && L[k + 1].s <= sc) k++;
          const A = L[k], B = L[Math.min(k + 1, L.length - 1)], f = B.s > A.s ? Math.min(1, Math.max(0, (sc - A.s) / (B.s - A.s))) : 0;
          const ext = (outline) => { let a = Infinity, b = -Infinity, e = Infinity, d = -Infinity; for (const q of outline) { const x = q[0] * c + q[1] * sn, z = -q[0] * sn + q[1] * c; if (x < a) a = x; if (x > b) b = x; if (z < e) e = z; if (z > d) d = z; } return [a, b, e, d]; };
          const ea = ext(A.hull), eb = ext(B.hull);
          x0 = (ea[0] + (eb[0] - ea[0]) * f) * sc; x1 = (ea[1] + (eb[1] - ea[1]) * f) * sc; z0 = (ea[2] + (eb[2] - ea[2]) * f) * sc; z1 = (ea[3] + (eb[3] - ea[3]) * f) * sc;
        } else {
          for (const q of p.hull) {
            const u = q[0] * sc, w = q[1] * sc, x = u * c + w * sn, z = -u * sn + w * c;
            if (x < x0) x0 = x; if (x > x1) x1 = x; if (z < z0) z0 = z; if (z > z1) z1 = z;
          }
        }
        const ox = (x0 + x1) / 2, oz = (z0 + z1) / 2, ex = (x1 - x0) / 2, ez = (z1 - z0) / 2;
        // a tilted rock's top is its PEAK, not the high corner of its outline: lift the box top by the tilt at the peak
        const pk = p.peak, pdyPk = tg && pk ? tg.tx * ((pk[0] * c + pk[1] * sn) * sc) + tg.tz * ((-pk[0] * sn + pk[1] * c) * sc) : 0;
        // (W10 R1A / collisioncheck clip isla_viva rocks) a LEANED rock part's drawn top is not always over its table peak: the lean lifts the side it leans
        // toward, and a low flat part's highest drawn point moves there (isla_viva s7 cover rocks leaned 4-15 deg: drawn 0.55-0.60 m over their ground while
        // the peak's lift read 0.45-0.50, so they were taken for steps, their boxes cut to 0.04-0.48 m and the capsule walked 0.4-1.0 m into the drawn rock).
        // The table's `lean` vertices (bake_prop_colliders.mjs: the candidates for the highest vertex under a lean) give the drawn top under THIS lean.
        let pdy = pdyPk;
        if (tg && p.lean && p.lean.length) {
          let hi = -Infinity, raw = -Infinity;
          for (const q of p.lean) { const u = q[0] * sc, w = q[1] * sc, y = q[2] * sc + tg.tx * (u * c + w * sn) + tg.tz * (-u * sn + w * c); if (y > hi) hi = y; if (q[2] > raw) raw = q[2]; }
          pdy = Math.max(pdyPk, hi - raw * sc);
        }
        const y0 = yLo(ox, oz, ex, ez), y1 = p.byScale ? it.y + top + pdy : hullBoxTop(it, x0, x1, z0, z1, y0, it.y + top + pdy, p.hull, sc, c, sn, pk);
        colliders.push(mkCollider("box", it.x + x0, it.x + x1, y0, y1, it.z + z0, it.z + z1, -1, kind, idx, hp));
      }
    }
  }
  // (R1 / colliders: collisioncheck phantom-rocks) a rock part whose drawn top is under the step height over the ground it stands on (a 0.5 m stone beside the big
  // rock of a cluster at the cover / quarry scales 2-2.7) is a STEP - the mover's own rule (player.js blockedF: a box whose top is within STEP_UP of the feet is stepped
  // onto) - but on a slope the feet beside its downhill side stand lower than the ground under it, so its full-height box was a knee-high wall there with no wall drawn
  // (deepwood s7, every isolated rock walked at: 17 of 361 walks stopped 0.30-2.1 m from the nearest rock that is not a step). The box top of such a part is held to
  // HULL_STEP over the lowest ground a capsule can stand on beside it (its box + HULL_RING, 8 points), so it is a step from every side, as drawn. Footprint unchanged
  // (the AABB of the yawed hull); a part at or over HULL_STEP_PART above its ground keeps its full height (a wall, as drawn). HULL_STEP_PART sits 3 cm over STEP_UP: the
  // probe reads a part's ground under its drawn band, this under the table hull (0.55: walls kept by a 1-3 cm misread came back as phantoms; 0.61: kept bodies lost their tall box,
  // collisioncheck clip isla_viva rocks p95 0.12). Not fixed here: the table hull is every vertex of the part, the buried skirt too - at s >= 1.4 it stands 0.16-0.7 m outside
  // the drawn rock above the ground (an outline per scale in the bake, as the trees' byScale, would close it).
  // (R3 / rocks: rocksweep deepwood s2026 rock 43, 7 sprints 0.68-1.18 m inside the drawn rock) the MEAN ground under the table hull is not the ground the drawn top
  // stands on: on a steep slope (deepwood s2026 rock 43, gradient 0.58, ring ground spanning 2.06 m) the hull mean sits on the uphill skirt, so a part drawn 0.79 m over the
  // ground right under its own peak read 0.46 m "over its ground", was taken for a step, and its box top dropped 1.01 m - to 0.50 m UNDER the ground at its own centre: a
  // buried box, and a drawn rock with no wall. A part is a step only if its drawn top is under HULL_STEP_PART over the ground under its PEAK as well (the drawn top is AT
  // the peak: that is where a walker meets it); otherwise it keeps its full height, as before a89bee66. (No peak in the table: the box centre.)
  const HULL_STEP = 0.52, HULL_STEP_PART = 0.58, HULL_RING = 0.5, HULL_STEP_UP = 0.55, HULL_SKIRT = 0.02;   // HULL_STEP_UP = player.js STEP_UP; HULL_SKIRT: the table hull's buried skirt reads the mean ground under a part up to 2 cm high (isla_viva s7 rock 65: 0.542 vs 0.551 under the drawn band)
  function hullBoxTop(it, x0, x1, z0, z1, y0, topY, hull, sc, c, sn, pk) {
    let gm = 0;
    for (const q of hull) { const u = q[0] * sc, w = q[1] * sc; gm += heightAt0(it.x + u * c + w * sn, it.z - u * sn + w * c); }
    gm /= hull.length;
    if (topY - gm >= HULL_STEP_PART) return topY;
    const pu = pk ? pk[0] * sc : 0, pw = pk ? pk[1] * sc : 0;
    const gp = pk ? heightAt0(it.x + pu * c + pw * sn, it.z - pu * sn + pw * c) : heightAt0(it.x + (x0 + x1) / 2, it.z + (z0 + z1) / 2);
    if (topY - gp >= HULL_STEP_PART) return topY;
    let gl = Infinity;
    const ax = it.x + x0 - HULL_RING, bx = it.x + x1 + HULL_RING, az = it.z + z0 - HULL_RING, bz = it.z + z1 + HULL_RING, mx = (ax + bx) / 2, mz = (az + bz) / 2;
    for (let a = 0; a < 8; a++) {
      const x = a === 0 || a === 6 || a === 7 ? ax : a === 1 || a === 5 ? mx : bx, z = a < 3 ? az : a === 3 || a === 7 ? mz : bz;
      const g = heightAt0(x, z);
      if (g < gl) gl = g;
    }
    // (W10 R1A) a part drawn at or over the mover's STEP_UP above the mean ground under it is a body a walker meets, not a step, whatever the 0.58 rule above
    // decided for its 1-3 cm misreads: its box is never cut under STEP_UP (+1 cm) over the ground at its own centre (isla_viva s7 rock 42: drawn 0.565 m,
    // cut to 0.48 m - a step box under a drawn body, clip 0.53 m); such a box may stand up to HULL_SKIRT + 1 cm over the part's top to read as a body over the
    // ground at its centre (rock 65: drawn 0.551 m over the drawn band's ground, its peak 0.539 m over the box centre's)
    const gc = heightAt0(it.x + (x0 + x1) / 2, it.z + (z0 + z1) / 2), keep = topY - gm >= HULL_STEP_UP - HULL_SKIRT ? Math.min(Math.max(topY, gc + HULL_STEP_UP + 0.01), topY + HULL_SKIRT + 0.01) : -Infinity;
    return Math.max(y0 + 0.05, keep, Math.min(topY, gl + HULL_STEP));
  }
  function mergePartsByMaterial(meshes) {
    const byMat = new Map(), out = [];
    for (const m of meshes) { const k = m.material; if (!byMat.has(k)) byMat.set(k, []); byMat.get(k).push(m); }
    for (const [mat, list] of byMat) {
      if (list.length === 1 || Array.isArray(mat)) { for (const m of list) out.push(m); continue; }
      const geos = list.map((m) => m.geometry.clone().applyMatrix4(m.matrixWorld));
      let merged = null;
      try { merged = BufferGeometryUtils.mergeGeometries(geos, false); } catch (e) { merged = null; }
      for (const q of geos) q.dispose();
      if (!merged) { for (const m of list) out.push(m); continue; }
      out.push({ geometry: merged, material: mat, matrixWorld: new THREE.Matrix4(), isMesh: true, merged: true });
    }
    return out;
  }
  const _upV = new THREE.Vector3(0, 1, 0), _qTilt = new THREE.Quaternion(), _vTilt = new THREE.Vector3(), _tAnch = new THREE.Matrix4();
  for (const kind in props) {
    if (kind === "car" && WORLD_CARS) continue;        // r5/cars: the cars are drawn and collided in the car section (cars.js), never from car.glb
    // (R2 / world) the kind's seeded scatter, then its rotation-cover pieces: ONE instance list for the reference / drawn meshes and the colliders, so a cover
    // piece's index i (its collider idx, its reference instance) is props[kind].length + its index in coverProps[kind]; rocks and cars are never destructible
    const cov = coverProps[kind], list = cov && cov.length ? props[kind].concat(cov) : props[kind];
    if (!list.length) continue;
    const tk = PT && PT.kinds[kind];
    const url = W.assetBase + "assets/props/" + kind + ".glb";
    let root = null;
    // A failed GLB used to `continue` here and skip the colliders too, so that client alone had no cover from this kind. The colliders are
    // built from the baked table below, loaded or not; only the DRAWING is skipped.
    try { root = await W.kernel.loadGLTF(url); } catch (e) { console.warn("[maps] prop load failed", kind, e); }
    if (root) {
      root.updateMatrixWorld(true);
      // normalize: find overall bbox to scale to a sane base height
      const bbox = new THREE.Box3().setFromObject(root);
      const size = bbox.getSize(new THREE.Vector3());
      // car: 1.6 on the longest side made a 3.5 x 1.5 x 1.0 m toy at the s = 2.2 every call site uses; 2.05 is 4.5 x 1.9 x 1.3 m.
      // (_tools/bake_prop_colliders.mjs checks this literal against its own config.)
      const baseH = { palm: 7, tree: 6.5, pine: 8, birch: 7, bush: 1.4, rocks: 2.2, car: 2.05, container: 2.8, barrel: 1.1 }[kind] || 3;
      // trees normalize by height; compact/wide props (rock clusters, cars) by
      // their LARGEST dimension — height-normalizing a flat rock cluster blew it
      // up into a house-sized blob
      const compact = kind === "rocks" || kind === "bush" || kind === "car" || kind === "container" || kind === "barrel";
      const norm = baseH / Math.max(0.001, compact ? Math.max(size.x, size.y, size.z) : size.y);
      if (tk && Math.abs(tk.norm - norm) > 0.005 * norm) console.warn("[maps] prop table is stale for " + kind + " (norm " + tk.norm + " vs " + norm.toFixed(6) + "): run _tools/bake_prop_colliders.mjs");
      // The anchor (it.x, it.z) is the spot the seeded generator picked: the one nearPoi() tested and the one the collider belongs to. A GLB
      // whose origin sits far from its geometry (rocks.glb: its four rocks are modelled 27 m from the origin at norm scale) was drawn
      // there, 20-90 m from the collider and the loot logic around it: half the rocks hung in the air, a quarter were buried, every one
      // left an invisible 6 m pillar on empty grass. A re-centred kind is drawn ON its anchor (footprint centre minus the anchor, rotated
      // by ry). Trees NEVER move their mesh: palm/birch bbox centres are canopy-weighted, so a bbox re-centre would push the trunk away
      // from its collider; the trunk collider moves to the trunk instead (table part `c`).
      const recentre = tk ? !!tk.recentre : kind === "rocks";
      const anchor = !recentre ? [0, 0] : tk ? tk.anchor : [((bbox.min.x + bbox.max.x) / 2) * norm, ((bbox.min.z + bbox.max.z) / 2) * norm];
      let meshes = [];
      root.traverse((o) => { if (o.isMesh) meshes.push(o); });
      // D2 (Savanna only): a prop GLB made of several meshes that share ONE material (the car is 13 meshes of 7 materials, the rock cluster 4 of 1) is one InstancedMesh per
      // MESH - 13 draw calls for the cars alone in every view that sees the map-wide mesh. Meshes of one material are baked into one geometry (their GLB-local matrices
      // folded into the vertices), so a kind costs one call per material. Same triangles, same instance matrices, same colliders (those come from the baked table).
      meshes = mergePartsByMaterial(meshes);
      // (the coarse trunk is added AFTER the canopy: the first InstancedMesh of a kind carries the GLB's own geometry, which the placement census reads the kind's local frame from)
      // Wave 7b stage B: the same far LOD for the themed maps' heavy tree - Isla Viva's palm (one 3,134-triangle mesh: 551 k triangles of an Isla Viva s31337 street view, 47 % of the frame)
      // and Deepwood's pine canopy (1,613). Savanna's acacia is unchanged.
      // R2 / world: Isla Viva's acacia ("tree", the same GLB as Savanna's) gets Savanna's trunk LOD too: drawn at its full 2,360-triangle trunk beyond the near ring it was 98 k
      // triangles of the phone drop view over Coco Village (34 trees; perf_district_phone isla_viva s1 drop x1.200 against the x1.20 bar). The near-field proxies still draw the
      // trees within the tier's near radius in full (and cast), exactly as on Savanna; no draw call is added (the coarse trunk takes the full trunk's place in the culled twin).
      const LOD_KIND = mapId === "ashgrid" ? "tree" : mapId === "isla_viva" ? "palm" : mapId === "deepwood" ? "pine" : null;
      const lodKind = kind === LOD_KIND || (mapId === "isla_viva" && kind === "tree");
      const isLod = (q) => lodKind && q.geometry.index && q.geometry.index.count / 3 > 1200;
      if (lodKind) meshes.sort((a, b) => (isLod(a) ? 1 : 0) - (isLod(b) ? 1 : 0));
      instRefs[kind] = [];
      // a kind whose ONLY mesh is the LOD part (the palm): a full-geometry twin with every instance goes first and is never drawn (visible = false) - it is the kind's instance list at the
      // GLB's own geometry (what the probes read a kind's frame and positions from, as the acacia's canopy is on Savanna); the coarse copy draws, the near proxies draw the near ones in full
      if (kind === LOD_KIND && mapId !== "ashgrid" && meshes.length && meshes.every(isLod)) {
        const m = meshes[0], full = new THREE.InstancedMesh(m.geometry, m.material, list.length), M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
        for (let i = 0; i < list.length; i++) {
          const it = list[i], s = norm * it.s;
          Q.setFromAxisAngle(_upV, it.ry || 0);
          M.compose(P.set(it.x, it.y - bbox.min.y * s, it.z), Q, S.set(s, s, s));
          if (anchor[0] || anchor[1]) M.multiply(_tAnch.makeTranslation(-anchor[0] / norm, 0, -anchor[1] / norm));
          M.multiply(m.matrixWorld);
          full.setMatrixAt(i, M);
        }
        full.castShadow = false; full.receiveShadow = true; full.visible = false; full.name = "lod-full:" + kind;
        g.add(full);
        instRefs[kind].push(full);
      }
      for (const m of meshes) {
        // D2 (Savanna): the acacia's trunk is 2,360 triangles x ~456 trees, all drawn in every view (1.07 M of a 2.2 M triangle frame). The map-wide mesh draws a COARSE copy
        // (~560 triangles); the trees within 110 m of the camera focus are drawn from the full geometry by the near-caster proxies below, and are hidden here while they are
        const lodPart = isLod(m);
        const lodGeo = lodPart ? (kind === "tree" ? clusterSimplify(m.geometry, 24) : clusterSimplifyUV(m.geometry, 24)) : null;   // (the acacia trunk: Savanna's own coarse copy on every map)
        if (lodGeo && m.geometry.userData) lodGeo.userData.kind = m.geometry.userData.kind;                   // (the same kind tag as the geometry it stands in for)
        const inst = new THREE.InstancedMesh(lodGeo || m.geometry, m.material, list.length);
        // NOTHING map-wide casts any more. Each of these InstancedMeshes is sized to
        // the whole 1600 m map (measured bounding radii 850-1,011 m), so three derives
        // one bounding sphere spanning the map and the shadow camera's ±55 m frustum
        // can never reject it — the depth pass re-rendered EVERY car, container,
        // barrel, rock AND tree on the map every frame. The cars/rocks half was
        // already fixed by exempting them; trees were the deliberate exception,
        // because their canopy shadow is the one that matters for readability.
        // Toggling shadowMap.enabled on the Deepwood ground view moved the frame from
        // 3,716,659 to 2,379,359 triangles — 1,337,300 of them, which is the pine
        // (943,605) plus birch (344,208) instance totals almost exactly. A small mesh
        // rebuilt around the camera focus casts instead (built after this loop).
        inst.castShadow = false;
        inst.receiveShadow = true;
        const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), S = new THREE.Vector3(), P = new THREE.Vector3();
        const meshLocal = new THREE.Matrix4().copy(m.matrixWorld); // transform within GLB
        const mats = SHADOW_KINDS[kind] ? [] : null;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          const s = norm * it.s, ry = it.ry || 0;
          Q.setFromAxisAngle(_upV, ry);
          if (it.tx || it.tz) { _qTilt.setFromUnitVectors(_upV, _vTilt.set(-it.tx, 1, -it.tz).normalize()); Q.premultiply(_qTilt); }   // lay a car / container on its (<= 8 degree) ground plane
          // rotate (yaw, then the ground tilt) about the ANCHOR: translate the footprint centre to the origin first (raw GLB units: anchor / norm)
          M.compose(P.set(it.x, it.y - bbox.min.y * s, it.z), Q, S.set(s, s, s));
          if (anchor[0] || anchor[1]) M.multiply(_tAnch.makeTranslation(-anchor[0] / norm, 0, -anchor[1] / norm));
          M.multiply(meshLocal);
          inst.setMatrixAt(i, M);
          if (mats) mats.push(M.clone());
        }
        inst.instanceMatrix.needsUpdate = true;
        g.add(inst);
        instRefs[kind].push(inst);
        const drawMat = windMat(kind, m.material);                                 // LC-38 (medium and up: a wind clone; low: the GLB's own)
        addCulled(kind, list, inst, drawMat, lodPart);                               // LC-89: inst is now the invisible reference, a culled twin draws
        if (mats) shadowSrc.push({ kind, list, geo: m.geometry, mat: drawMat, mats, lo: lodPart ? inst : null, hid: new Set() });
      }
    }
    // colliders for solid props
    const rad = propColliderKinds[kind];
    if (rad) {
      for (let i = 0; i < list.length; i++) {
        const it = list[i];
        if (tk && tk.parts) { pushPropColliders(kind, tk, it, i); continue; }
        const topY = it.y + (kind === "car" ? 1.6 : kind === "container" ? 2.8 : kind === "barrel" ? 1.6 : 6);       // legacy fixed boxes
        colliders.push(mkCollider("box", it.x - rad, it.x + rad, it.y, topY, it.z - rad, it.z + rad, -1, kind, i, propHP[kind] || 0));
      }
    }
  }
  // ── near-field foliage shadow casters ────────────────────────────────────
  // The proxies HAVE to be `visible` — three only renders casters that are — so
  // each also draws in the colour pass. That is free in practice: the geometry is
  // coincident with the map-wide mesh it was copied from and every foliage GLB is
  // alphaMode OPAQUE, so the second draw is depth-equal and changes no pixel. The
  // trade is ~8 extra instances and 2-6 extra draw calls against 1.3 M triangles
  // and ~20 draw calls of depth pass. Chunking the map-wide meshes instead would
  // buy the same triangles with far MORE colour-pass calls, on a frame the
  // scorecard proves is draw-call bound (64x36 costs the same as 1280x720).
  {
    const NEAR_N = TIER_Q.nearN, NEAR_R2 = TIER_Q.nearR * TIER_Q.nearR;     // (64 within 110 m; high 72 / 125 m, ULTRA 112 / 165 m)
    const nearCasters = shadowSrc.map((ref) => {
      const im = new THREE.InstancedMesh(ref.geo, ref.mat, NEAR_N);
      // (a near tree that replaces its coarse twin keeps receiving shadow, as that twin did - EXCEPT Isla Viva's acacia trunk (R2 / world re-check): its LOD is new in R2
      // and before it the near trunk was drawn last by a non-receiving proxy; receiving here darkened the near trunks ~26 % in red. The near view stays as it was.)
      im.castShadow = true; im.receiveShadow = !!ref.lo && !(mapId === "isla_viva" && ref.kind === "tree"); im.count = 0;
      const wd = windDepthMat(ref.kind); if (wd) im.customDepthMaterial = wd;     // LC-38: its shadow sways with its crown
      im.frustumCulled = false;   // rebuilt around the focus; its own bounding sphere is stale by design
      g.add(im);
      // Wave 7b stage B: a LOD kind on a themed map also draws its STREET trees near the focus in full (the street palms / pines cast no near-field shadow, so the casters skip them;
      // without this they would stay coarse up close). Its own InstancedMesh, never a caster; a clone of the geometry without the kind tag (the probes read only the map-wide meshes).
      let street = null;
      if (ref.lo && mapId !== "ashgrid" && ref.kind === cityTree) {                 // (only the town tree has street instances: Isla Viva's acacia LOD needs none)
        const sg = ref.geo.clone(); sg.userData = {};
        street = new THREE.InstancedMesh(sg, ref.mat, NEAR_N);
        street.castShadow = false; street.receiveShadow = true; street.count = 0; street.frustumCulled = false; street.name = "near-street:" + ref.kind;
        g.add(street);
      }
      return { im, ref, street };
    });
    let _fx = 1e9, _fz = 1e9;
    W._foliageDirty = true;
    if (nearCasters.length) trackUpdater(() => {
      const f = W._camFocus || W.player; if (!f) return;
      const dx = f.pos.x - _fx, dz = f.pos.z - _fz;
      if (!W._foliageDirty && dx * dx + dz * dz < 400) return;    // 20 m threshold
      _fx = f.pos.x; _fz = f.pos.z; W._foliageDirty = false;
      for (const nc of nearCasters) {
        const { list, mats, lo } = nc.ref;
        if (treesHD !== null && treesHD.solo(nc.ref.kind)) { nc.im.count = 0; if (nc.street) nc.street.count = 0; continue; }     // (trees.js has its own casters)
        let n = 0, ns = 0;
        const cur = lo ? new Set() : null;
        for (let i = 0; i < list.length; i++) {
          const it = list[i];
          if (it.dead) continue;
          const ax = it.x - _fx, az = it.z - _fz;
          if (ax * ax + az * az > NEAR_R2) continue;
          if (it.street) {                             // (Wave 7b: a street palm / pine casts no near-field shadow: ~10 of them within 110 m of a Coco Village street were 50 k triangles of proxies, shadow pass + their depth-equal colour draw)
            if (nc.street && ns < NEAR_N) { nc.street.setMatrixAt(ns++, mats[i]); cur.add(i); }
            continue;
          }
          if (n >= NEAR_N) continue;
          nc.im.setMatrixAt(n++, mats[i]);
          if (cur) cur.add(i);
        }
        nc.im.count = n;
        nc.im.instanceMatrix.needsUpdate = true;
        if (nc.street) { nc.street.count = ns; nc.street.instanceMatrix.needsUpdate = true; }
        if (lo) {                                  // the coarse twin skips exactly the trees the near proxy draws in full
          // (LC-89: the map-wide mesh is the invisible REFERENCE now and keeps every true matrix; the culled draw mesh of the kind reads this set and leaves them out)
          nc.ref.hid = cur;
          for (const K2 of culls) if (K2.kind === nc.ref.kind) K2.hid = cur;
          cullDirty = true;
        }
      }
    });
  }
  finishCulls();                                     // LC-89: the culled twins' instance spheres + their updater (after the near-caster swap set exists)
  if (city) { await placeCityKit(); installCityCull(); await buildHouseFurniture(); }
  await yieldPhase();                                // phase 3/3 done

  // ── ground clutter ────────────────────────────────────────────────────────
  // Every frame captured for the benchmark showed empty coloured expanses: the
  // ground carries a grain normal map and nothing else, so at 1.7 m eye height
  // there is no near-field detail at all. A cross-quad tuft layer instanced in a
  // ring around the camera fills it for ~5,600 triangles and ONE draw call — this
  // is the highest visual return per triangle available in the whole file.
  // Refreshed on a timer rather than per frame, and only when the camera moved.
  {
    const cityMask = city ? buildCityMask() : null;
    const CL_N = TIER_Q.clN, CL_R = TIER_Q.clR;         // (1,400 tufts in 55 m; high 1,700 / 60 m, ULTRA 2,900 / 78 m)
    const q1 = new THREE.PlaneGeometry(0.55, 0.45); q1.translate(0, 0.225, 0);
    const q2 = q1.clone(); q2.rotateY(Math.PI / 2);
    const clGeo = BufferGeometryUtils.mergeGeometries([q1, q2], false);
    q1.dispose(); q2.dispose();
    // three's color_fragment chunk multiplies diffuseColor only under USE_COLOR /
    // USE_COLOR_ALPHA — USE_INSTANCING_COLOR alone feeds vColor in the VERTEX stage
    // and the fragment stage then ignores it. So per-instance tint needs
    // vertexColors AND a real color attribute; without the all-ones attribute the
    // unbound `color` input reads the WebGL generic default (0,0,0) and every tuft
    // renders black.
    clGeo.setAttribute("color", new THREE.BufferAttribute(new Float32Array(clGeo.attributes.position.count * 3).fill(1), 3));
    const clMat = new THREE.MeshStandardMaterial({ map: clutterTex(), alphaTest: 0.5, roughness: 1, metalness: 0, side: THREE.DoubleSide, vertexColors: true });
    if (LCFX) lcPatch(clMat, Object.assign({ LC_CLOUD: "", LC_AO: "" }, windDefs("grass")));     // LC-38 the tufts sway, LC-74 / LC-41 like the ground under them
    const clutter = new THREE.InstancedMesh(clGeo, clMat, CL_N);
    clutter.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CL_N * 3), 3);
    clutter.castShadow = false; clutter.receiveShadow = false;
    clutter.frustumCulled = false; clutter.name = "clutter";
    g.add(clutter);
    const _cm = new THREE.Matrix4(), _cq = new THREE.Quaternion(), _cs = new THREE.Vector3(), _cp = new THREE.Vector3();
    const _cy = new THREE.Vector3(0, 1, 0), _hide = new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4);
    const _clC = [0, 0, 0];                           // colorAt out (a rebuild colours up to 1,400 tufts)
    const CLK = 0.82 * GRADE.ground;
    // The tufts used to be a golden-angle spiral bolted to the CAMERA: instance i
    // always sat at (clX + cos(i*GA)*r, ...), so the offset depended only on i and
    // every tuft was rigidly parented to the camera anchor. Re-snapping that
    // anchor every 10 m teleported the ENTIRE field to new ground — the "grass
    // switches so quickly and looks terrible" the owner saw. Nothing was
    // world-anchored, so nothing held still.
    //
    // Now it is a WORLD-SPACE GRID HASH. Walk the fixed integer grid (CELL m) over
    // the disc around the camera; a cell's jitter, yaw and scale come from
    // hash2(cellX, cellZ) — so a tuft's world position, orientation and tint NEVER
    // change as the camera moves. A rebuild only adds cells entering the ring and
    // drops cells leaving it, and the rim scale-fade makes even that sub-pixel.
    const CELL = 2.6;                                 // ~0.148 tufts/m^2, matches the old density
    const FADE0 = CL_R - 15;                          // full size to here, shrink to 0 by CL_R (40 m at the default 55)
    let clT = 9, clAX = 1e9, clAZ = 1e9, clLoot = null;
    // W10 gfx-trees: the fuller tufts (high / ultra) stand back from loot: within 1.7 m of anything on the floor a tuft is 45 % of its size, so no pickup is harder to
    // see than on medium. The seeded spots for the whole ring (constant), what the match dropped within 40 m on top.
    const lootNear = (x, z) => { const a = Math.floor(x / 1.7), b = Math.floor(z / 1.7); for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) { const q = clLoot.get((a + i) * 8192 + b + j); if (q) for (let k = 0; k < q.length; k += 2) if ((q[k] - x) ** 2 + (q[k + 1] - z) ** 2 < 2.89) return true; } return false; };
    treesClutter = { mesh: clutter, mat: clMat, lootNear: (x, z) => !!clLoot && lootNear(x, z), redo: () => { clT = 99; } };
    trackUpdater((dt) => {
      clT += dt;
      const cam = W.camera; if (!cam) return;
      if (clT < 0.5) return;
      // rebuild only when the camera has walked far enough that the ring content
      // would actually change, or on a slow watchdog tick
      const mvx = cam.position.x - clAX, mvz = cam.position.z - clAZ;   // (Math.hypot allocates: rest args)
      if (mvx * mvx + mvz * mvz < CELL * CELL && clT < 6) return;                  // (clT 99: trees.js asked for a rebuild)
      clT = 0; clAX = cam.position.x; clAZ = cam.position.z;
      const cx0 = Math.floor((clAX - CL_R) / CELL), cx1 = Math.ceil((clAX + CL_R) / CELL);
      const cz0 = Math.floor((clAZ - CL_R) / CELL), cz1 = Math.ceil((clAZ + CL_R) / CELL);
      const R2 = CL_R * CL_R;
      clLoot = null;
      if (treesHD !== null && treesHD.on) {
        clLoot = new Map(); const put = (p) => { const k = Math.floor(p.x / 1.7) * 8192 + Math.floor(p.z / 1.7), q = clLoot.get(k); if (q) q.push(p.x, p.z); else clLoot.set(k, [p.x, p.z]); };
        for (const L of [lootPoints, chestPoints]) for (const p of L) if (Math.abs(p.x - clAX) < CL_R + 2 && Math.abs(p.z - clAZ) < CL_R + 2) put(p);
        if (W.nearbyLoot && (W.phase === "match" || W.phase === "drop")) for (const q of W.nearbyLoot(cam.position, 40)) put(q.pos);
      }
      let n = 0;
      for (let ix = cx0; ix <= cx1 && n < CL_N; ix++) {
        for (let iz = cz0; iz <= cz1 && n < CL_N; iz++) {
          const h = hash2(ix, iz, seed);
          const h2 = hash2(ix + 101, iz - 57, seed);
          // jitter inside the cell so the grid never reads as a lattice
          const x = (ix + 0.5 + (h - 0.5) * 0.9) * CELL;
          const z = (iz + 0.5 + (h2 - 0.5) * 0.9) * CELL;
          const dx = x - clAX, dz = z - clAZ, d2 = dx * dx + dz * dz;
          if (d2 > R2) continue;                       // outside the disc
          const y = heightAt0(x, z);
          if (y < waterY + 0.35 || Math.abs(x) > HALF - 4 || Math.abs(z) > HALF - 4) continue;
          if (cityMask && cityMask[Math.floor((z + HALF) / (SIZE / 400)) * 400 + Math.floor((x + HALF) / (SIZE / 400))]) continue;   // no grass on streets, sidewalks, plazas or under buildings
          // rim scale-fade: full to FADE0, smoothstep down to 0 by CL_R, so a tuft
          // is sub-pixel at the instant it enters or leaves the ring — no visible pop
          const d = Math.sqrt(d2);
          let fade = 1;
          if (d > FADE0) { const t = 1 - (d - FADE0) / (CL_R - FADE0); fade = t * t * (3 - 2 * t); }
          const s = (0.75 + h * 0.7) * fade * (clLoot !== null && lootNear(x, z) ? 0.45 : 1);
          if (s < 0.02) continue;
          _cm.compose(_cp.set(x, y, z), _cq.setFromAxisAngle(_cy, h2 * 6.283), _cs.set(s, s, s));
          clutter.setMatrixAt(n, _cm);
          const c = colorAt(mapId, y, x, z, seed, _clC);
          clutter.instanceColor.setXYZ(n, c[0] * CLK, c[1] * CLK, c[2] * CLK);   // contact darkening x the ground grade (the tufts match the darkened ground)
          n++;
        }
      }
      // InstancedMesh with frustumCulled=false honours a shrunken count, so hide
      // the tail rather than paying to draw it
      clutter.count = n;
      clutter.instanceMatrix.needsUpdate = true;
      clutter.instanceColor.needsUpdate = true;
    });
  }

  // ── W10 R2A dense near grass (visuals 2; desktop medium and up) ─────────────
  // The tufts above are ~0.15 per m2: from eye height the ground between them is a flat green carpet. This is a BLADE layer: one 2-blade card (2
  // triangles) per GRASS_C m cell of a square around the camera, ONE draw, placed entirely in the vertex shader: the cell grid is WORLD-anchored (the
  // uniform is the camera's integer cell, a cell's jitter / yaw / size are a hash of its world cell), its height is the baked ground lattice (LCU.uLcHgt),
  // its colour the ground's own tint (a 200 x 200 bake of colorAt, x the tufts' grade), shrunk to nothing by the ring's edge, never on a street / under a
  // building (the city mask), in water or off the map. No per-frame CPU work but two uniforms; no shadow pass. Low and touch: not built at all.
  // GRASS_PLACE (below) is the same placement in JS - the gate's density count reads it; the shader is the drawn truth (the gate also A/Bs the pixels).
  if (W10V && TIER_Q.grassR > 0 && LCU.uLcHgt.value) {
    const GR = TIER_Q.grassR, GC = TIER_Q.grassC, GN = Math.ceil((2 * GR) / GC), NI = GN * GN;
    const gGeo = new THREE.InstancedBufferGeometry();
    // two blades crossing at ~70 deg, each one triangle: 4.8 cm at the root (was 6: a blade, not a spike), 0.40 / 0.31 m tall (x the cell and clump
    // scales), the tips leaning apart
    const bl = (ang, lean, off, ht) => { const c = Math.cos(ang), s = Math.sin(ang); return [-0.024 * c + off, 0, -0.024 * s, 0.024 * c + off, 0, 0.024 * s, lean * -s + off, ht, lean * c]; };
    const gp = new Float32Array([...bl(0, 0.13, -0.04, 0.4), ...bl(1.22, -0.11, 0.04, 0.31)]);
    gGeo.setAttribute("position", new THREE.BufferAttribute(gp, 3));
    gGeo.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(18).fill(0).map((v, i) => (i % 3 === 1 ? 1 : 0)), 3));   // lit like the ground under them
    const cells = new Float32Array(NI * 2);
    for (let j = 0, k = 0; j < GN; j++) for (let i = 0; i < GN; i++, k += 2) { cells[k] = i - (GN >> 1); cells[k + 1] = j - (GN >> 1); }
    gGeo.setAttribute("aCell", new THREE.InstancedBufferAttribute(cells, 2));
    gGeo.instanceCount = NI;
    // the ground tint (linear, x the tufts' grade) and the no-grass mask (streets, sidewalks, plazas, under buildings), map-wide
    const TN = 200, tcs = SIZE / TN, tpx = new Uint8Array(TN * TN * 4), _gc = [0, 0, 0], GK = 0.82 * GRADE.ground;
    for (let j = 0; j < TN; j++) for (let i = 0; i < TN; i++) {
      const x = -HALF + (i + 0.5) * tcs, z = -HALF + (j + 0.5) * tcs, h0 = heightAt0(x, z), c = colorAt(mapId, h0, x, z, seed, _gc), o = (j * TN + i) * 4;
      tpx[o] = Math.min(255, Math.round(c[0] * GK * 255)); tpx[o + 1] = Math.min(255, Math.round(c[1] * GK * 255)); tpx[o + 2] = Math.min(255, Math.round(c[2] * GK * 255));
      tpx[o + 3] = Math.round(grassAt(mapId, h0, x, z, seed) * 255);   // (alpha: grass-ness - sand, mud, snow and rock grow no blades)
    }
    const tintTex = lcOwn(new THREE.DataTexture(tpx, TN, TN, THREE.RGBAFormat, THREE.UnsignedByteType));
    tintTex.magFilter = THREE.LinearFilter; tintTex.minFilter = THREE.LinearFilter; tintTex.needsUpdate = true;
    const cm = city ? buildCityMask() : null, MN = 400, mpx = new Uint8Array(MN * MN);
    if (cm) for (let i = 0; i < MN * MN; i++) mpx[i] = cm[i] ? 255 : 0;
    const maskTex = lcOwn(new THREE.DataTexture(mpx, MN, MN, THREE.RedFormat, THREE.UnsignedByteType));
    maskTex.magFilter = THREE.NearestFilter; maskTex.minFilter = THREE.NearestFilter; maskTex.needsUpdate = true;
    const GU = { uGrCam: { value: new THREE.Vector2() }, uGrEye: { value: new THREE.Vector3() }, uGrK: { value: new THREE.Vector4(GR, GC, waterY + 0.35, HALF - 4) },
      uGrTint: { value: tintTex }, uGrMask: { value: maskTex }, uGrH: { value: K.w10Grass || 1 } };   // (uGrH: the map's blade height - Savanna's dry grass stands taller)
    const gMat = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, side: THREE.DoubleSide });
    gMat.name = "grass-blades";
    gMat.customProgramCacheKey = () => "lc-grass-v3";
    gMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, GU, { uLcHgt: LCU.uLcHgt, uLcHgtK: LCU.uLcHgtK, uGrT: LCU.uLcT, uGrWind: LCU.uLcWind });
      sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>
attribute vec2 aCell;
uniform vec2 uGrCam; uniform vec3 uGrEye; uniform vec4 uGrK; uniform sampler2D uGrTint; uniform sampler2D uGrMask; uniform float uGrH;
uniform sampler2D uLcHgt; uniform vec4 uLcHgtK; uniform float uGrT; uniform vec4 uGrWind;
varying vec3 vGrC;
float grH( vec2 p ) { vec3 p3 = fract( vec3( p.xyx ) * 0.1031 ); p3 += dot( p3, p3.yzx + 33.33 ); return fract( ( p3.x + p3.y ) * p3.z ); }`)
        .replace("#include <begin_vertex>", `vec2 gc = uGrCam + aCell;
float gh1 = grH( gc ), gh2 = grH( gc + 17.3 ), gh3 = grH( gc - 41.7 ), gh4 = grH( gc + 93.1 );
vec2 wp = ( gc + 0.5 + ( vec2( gh1, gh2 ) - 0.5 ) * 0.9 ) * uGrK.y;
// clumps (W10 R2A repair; fix3 tighter): ~2.4 m world cells, each with a jittered centre; a card is pulled 50 % toward its clump's centre and stands tallest there,
// shortest at the clump's rim - tufts with gaps between them, not an even field of spikes
vec2 gk = floor( wp / 2.4 );
vec2 gkc = ( gk + 0.5 + ( vec2( grH( gk + 211.0 ), grH( gk + 307.0 ) ) - 0.5 ) * 0.7 ) * 2.4;
float gcl = mix( 1.5, 0.4, clamp( length( wp - gkc ) / 1.7, 0.0, 1.0 ) );
wp = mix( wp, gkc, 0.5 );
float gy = texture2D( uLcHgt, wp * uLcHgtK.x + uLcHgtK.y ).r;
vec2 guv = ( wp + ${HALF.toFixed(1)} ) / ${SIZE.toFixed(1)};
vec4 gt = texture2D( uGrTint, guv );
float gs = ( 1.0 - smoothstep( uGrK.x * 0.72, uGrK.x, length( wp - uGrEye.xz ) ) ) * step( uGrK.z, gy ) * step( texture2D( uGrMask, guv ).r, 0.5 )
         * step( max( abs( wp.x ), abs( wp.y ) ), uGrK.w ) * ( 0.6 + 0.7 * gh3 ) * gcl
         * step( gh3 * 0.9 + 0.05, gt.a );   // (grass ground only: the tint's alpha is grassAt - a lawn's edge thins out, small cards last)
float gca = cos( gh4 * 6.2832 ), gsa = sin( gh4 * 6.2832 ), gtip = position.y;
// fix3: a blade near the eye is thin (roots x0.75 within ~1 m, full width from ~6 m - the width that keeps a far lawn covered): close up it reads as
// a blade, not a wide spike; the two roots of a card close up together into a tuft
vec3 gpo = position; gpo.xz *= gtip < 0.001 ? mix( 0.75, 1.0, smoothstep( 1.0, 6.0, length( wp - uGrEye.xz ) ) ) : 1.0;
vec3 transformed = vec3( gpo.x * gca - gpo.z * gsa, gpo.y * uGrH, gpo.x * gsa + gpo.z * gca ) * gs;
transformed.xz += uGrWind.xy * uGrWind.z * ( 0.6 * sin( uGrT * 1.7 + dot( wp, vec2( 0.31, 0.23 ) ) ) + 0.45 ) * gtip * gtip * 0.6 * gs;
transformed += vec3( wp.x, gy, wp.y );
vGrC = gt.rgb * mix( 0.36, 1.36, clamp( gtip / 0.4, 0.0, 1.0 ) ) * ( 0.8 + 0.4 * gh2 ) * mix( vec3( 1.0 ), vec3( 1.12, 1.08, 0.82 ), step( 0.78, gh1 ) );   // shaded root, sunlit tip; every 5th blade drier`);
      sh.fragmentShader = sh.fragmentShader.replace("#include <common>", "#include <common>\nvarying vec3 vGrC;")
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb *= vGrC;")
        // both faces lit as the ground under them (a DoubleSide back face flips its normal down: it read as a black spike)
        .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );");
    };
    lcPatch(gMat, { LC_CLOUD: "", LC_AO: "" });                       // shaded like the ground under them (cloud shadows, contact AO)
    const blades = new THREE.Mesh(gGeo, gMat);
    blades.name = "grass-blades"; blades.frustumCulled = false; blades.castShadow = false; blades.receiveShadow = false;
    blades.userData.grass = { R: GR, C: GC, N: GN, instances: NI };
    blades.userData.gMask = mpx;                                        // (the gate's density count reads the same mask the shader samples)
    blades.userData.gTint = { px: tpx, n: TN };                         // (and the same grass-ness alpha)
    // the ring follows the camera that DRAWS it (set just before the draw: a camera moved after the frame's updaters - a cut, a spectate switch, the
    // gate's pinned views - never draws blades around a stale point)
    blades.onBeforeRender = (r, sc, cam) => { const p = cam.position; GU.uGrCam.value.set(Math.floor(p.x / GC), Math.floor(p.z / GC)); GU.uGrEye.value.copy(p); };
    g.add(blades);
    W._grassBlades = blades;
    trackUpdater(() => {
      const cam = W.camera; if (!cam) return;
      const p = cam.position;
      blades.visible = p.y - Math.max(heightAt0(p.x, p.z), waterY) < 80;          // (the drop / glide: a 30 m ring under a camera 300 m up is invisible)
    });
  }

  // ── sky-island decor: few enough to clone directly ───────────────────────
  // D2 (Savanna only): ONE InstancedMesh per material of each decor kind (the acacia is a trunk and a canopy, the crystal two parts) instead of a clone per tree - eight island trees
  // were sixteen draw calls (and sixteen shadow-pass calls) of a drop view. They cast no shadow (a floating island 26-52 m up shadows nothing a player sees).
  if ((mapId === "ashgrid" || city) && islandTrees.length) {          // (Wave 7b: the themed maps too - 6 island palms were 6 draw calls + 6 shadow calls of an Isla Viva drop view)
    const byKind = new Map();
    for (const t of islandTrees) { if (!byKind.has(t.kind)) byKind.set(t.kind, []); byKind.get(t.kind).push(t); }
    const IM = new THREE.Matrix4(), IP = new THREE.Vector3(), IQ = new THREE.Quaternion(), IS = new THREE.Vector3();
    for (const [kind, list] of byKind) {
      try {
        const m = await W.kernel.loadGLTF(kind === "crystal" ? W.assetBase + "assets/props/meshy/deco_crystal.glb" : W.assetBase + "assets/props/" + kind + ".glb");
        m.updateMatrixWorld(true);
        const bb2 = new THREE.Box3().setFromObject(m), sz2 = bb2.getSize(new THREE.Vector3());
        const baseH2 = kind === "crystal" ? 3.2 : kind === "palm" ? 7 : kind === "pine" ? 8 : 6.5;
        const meshes = [];
        m.traverse((o) => { if (o.isMesh) meshes.push(o); });
        for (const part of mergePartsByMaterial(meshes)) {
          const ig = part.geometry.clone();                                              // (a copy of its own, tagged as nothing: a sky-island tree is not a GROUND prop to the placement gates)
          ig.userData = {};
          const inst = new THREE.InstancedMesh(ig, windMat(kind, part.material), list.length);     // (LC-38: island trees sway too)
          inst.name = "island:" + kind;
          for (let i = 0; i < list.length; i++) {
            const t = list[i], s2 = (baseH2 / Math.max(0.001, sz2.y)) * t.s;
            IM.compose(IP.set(t.x, t.y - bb2.min.y * s2, t.z), IQ.setFromAxisAngle(_upV, t.ry), IS.set(s2, s2, s2)).multiply(part.matrixWorld);
            inst.setMatrixAt(i, IM);
          }
          inst.instanceMatrix.needsUpdate = true;
          inst.castShadow = false; inst.receiveShadow = true;
          g.add(inst);
        }
      } catch (e) { /* crystal GLB may not exist yet — islands still work */ }
    }
  } else
  for (const t of islandTrees) {
    try {
      const url = t.kind === "crystal"
        ? W.assetBase + "assets/props/meshy/deco_crystal.glb"
        : W.assetBase + "assets/props/" + t.kind + ".glb";
      const m = await W.kernel.loadGLTF(url);
      const bb2 = new THREE.Box3().setFromObject(m);
      const sz2 = bb2.getSize(new THREE.Vector3());
      const baseH2 = t.kind === "crystal" ? 3.2 : t.kind === "palm" ? 7 : t.kind === "pine" ? 8 : 6.5;
      const s2 = (baseH2 / Math.max(0.001, sz2.y)) * t.s;
      m.scale.setScalar(s2);
      m.position.set(t.x, t.y - bb2.min.y * s2, t.z);
      m.rotation.y = t.ry;
      g.add(m);
    } catch (e) { /* crystal GLB may not exist yet — islands still work */ }
  }

  // ── W10 gfx-trees: real trees, bushes and tufts on desktop HIGH / ULTRA (trees.js; ?trees=0 keeps the old models). Medium, low and touch never import it, never
  // request its files and draw what they drew. A tier change in mid-match goes both ways: a raise loads and links first, a drop hides it and the old models draw again.
  {
    const treesOff = (() => { try { return new URLSearchParams(location.search).get("trees") === "0"; } catch (e) { return true; } })();
    const isl = islandTrees.length && (mapId === "ashgrid" || city) ? islandTrees : [], islM = g.children.filter((o) => /^island:(tree|pine|birch|palm|bush)$/.test(o.name));
    const hd = (t) => !treesOff && (t === "high" || t === "ultra") && !(W._gfx && W._gfx.touch);
    let making = false;
    const make = async (late) => {
      if (making || treesHD) return;
      making = true;
      try {
        const TM = await import("./trees.js" + _V);
        if (g.userData.disposed || W._treesTier !== onTier) return;
        const lists = {}; for (const K2 of culls) lists[K2.kind] = K2.list;
        treesHD = W._treesHD = TM.createTrees(W, { g, LCU, lcPatch, props: lists, extra: isl, tierQ: TIER_Q, shared: _texCache, clutter: treesClutter, dirty: () => {
          cullDirty = true; for (const o of islM) o.visible = !(treesHD && treesHD.solo(o.name.slice(7)));
        } }, gfxTierOf(W), late);
        if (late) { if (!LCFX) LCU.uLcWind.value.z = 1; treesHD.setTier(gfxTierOf(W)); }      // (a map built on low has the wind switched off; nothing else on it sways)
      } catch (e) { console.warn("[maps] the high-tier trees are off:", e && e.message || e); } finally { making = false; }
    };
    const onTier = (t) => { if (treesHD) treesHD.setTier(t); else if (hd(t)) make(true); };
    W._treesHD = null; W._treesTier = onTier;
    if (hd(TIER)) await make(false);
    trackUpdater((dt) => { if (treesHD !== null) treesHD.tick(dt); });
  }

  // ── r5/cars: the car section (WORLD_CARS) ────────────────────────────────────────────────────────────────────────────────────────────────
  // Every structure, fence, house, door, kit prop, portal and prop collider exists now; the collider hash, the contact AO and the loot clearance are still to come.
  // Each placed car (the lot / yard / motor-pool / wild cars and the rotation-cover cars that survived grounding, then the town's street cars) is KEPT unless
  //   - its footprint comes within CAR_GAP of a car kept before it (two cars never interpenetrate),
  //   - it comes within CAR_DOOR_M of a door of a house (a door you cannot walk through), within the gate's half width + CAR_GATE_M of a fence gate
  //     (compound, paddock), within CAR_PORTAL_M of a ground portal,
  //   - one of its boxes meets a solid collider (a wall, a fence, a stair / ramp, a tree, a rock, a crate, a kit prop: anything standing over 0.35 m above
  //     the car's base) grown by CAR_SOLID_M (CAR_FENCE_M for a fence / yard piece r5/walls made solid, CAR_STAIR_M for a ramp), or its centre is inside a house.
  // A pure function of the build (the order is the list order; nothing is drawn from the shared stream), so every client keeps the same cars. Loot and chests
  // keep LOOT_CLEAR_M from a car the way they do from a fence: the car colliders join the loot clearance below (carSolid). Kept cars get their model's
  // body + cabin boxes (carBoxes; kind "car", indestructible), and are drawn by cars.js (one BatchedMesh; LOW / phones get the light cars_low.glb).
  const CAR_GAP = 0.3, CAR_DOOR_M = 1.5, CAR_GATE_M = 1.0, CAR_PORTAL_M = 4.0, CAR_SOLID_M = 0.1, CAR_FENCE_M = 0.3, CAR_STAIR_M = 0.5;
  const carItems = [], carSolid = [], carDropped = { overlap: 0, door: 0, gate: 0, portal: 0, house: 0, solid: 0, ground: 0 };
  if (WORLD_CARS) {
    const cand = [];
    for (const it of props.car) if (!it.drop && !it.dead) cand.push(it);
    for (const it of coverProps.car) if (!it.drop && !it.dead) cand.push(it);
    for (const it of kitCars) cand.push(it);
    const doorPts = [];
    for (const H of houses) for (const d of H.doors || []) if (Number.isFinite(d.x) && Number.isFinite(d.z)) doorPts.push([d.x, d.z]);
    for (const D of mapDoors) if (Number.isFinite(D.x) && Number.isFinite(D.z)) doorPts.push([D.x, D.z]);
    const gates = [];
    for (const F of fencedAreas) if (F.gate) gates.push([F.gate[0], F.gate[1], (F.gateW || 6) / 2 + CAR_GATE_M]);
    const R5S = new Set(r5Solid);
    const houseBox = houses.map((H) => {           // a furnished house's footprint: its structure colliders' extent (H.cols = [first, structure count, all])
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      if (H.cols) for (let k = H.cols[0]; k < H.cols[0] + H.cols[1]; k++) { const c = colliders[k]; if (!c) continue; x0 = Math.min(x0, c.minX); x1 = Math.max(x1, c.maxX); z0 = Math.min(z0, c.minZ); z1 = Math.max(z1, c.maxZ); }
      return [x0, z0, x1, z1];
    });
    const obbHit = (a, b, m) => {            // two oriented footprints overlap (grown by m)? separating axes: each one's own x / z
      const ax = [[a.c, -a.sn], [a.sn, a.c]], bx = [[b.c, -b.sn], [b.sn, b.c]], dx = b.x - a.x, dz = b.z - a.z;
      for (const [u, w] of ax.concat(bx)) {
        const ra = a.hx * Math.abs(ax[0][0] * u + ax[0][1] * w) + a.hz * Math.abs(ax[1][0] * u + ax[1][1] * w);
        const rb = b.hx * Math.abs(bx[0][0] * u + bx[0][1] * w) + b.hz * Math.abs(bx[1][0] * u + bx[1][1] * w);
        if (Math.abs(dx * u + dz * w) > ra + rb + m) return false;
      }
      return true;
    };
    const kept = [];
    const carWhy = (it, tab, f, R, boxes) => {     // the keep checks of one car at its current transform, in order -> null (keep) or the reason
      let why = null;
      for (const k of kept) { if (Math.abs(k.f.x - f.x) < R + k.R + CAR_GAP && Math.abs(k.f.z - f.z) < R + k.R + CAR_GAP && obbHit(f, k.f, CAR_GAP)) { why = "overlap"; break; } }
      if (!why) for (const d of doorPts) if (Math.abs(d[0] - f.x) < R + CAR_DOOR_M && Math.abs(d[1] - f.z) < R + CAR_DOOR_M && footDist(f, d[0], d[1]) < CAR_DOOR_M) { why = "door"; break; }
      if (!why) for (const q of gates) if (footDist(f, q[0], q[1]) < q[2]) { why = "gate"; break; }
      if (!why) for (const p of portals) if (footDist(f, p.x, p.z) < CAR_PORTAL_M) { why = "portal"; break; }
      if (!why) for (const q of houseBox) if (f.x > q[0] && f.x < q[2] && f.z > q[1] && f.z < q[3]) { why = "house"; break; }
      if (!why && it.fitSlack < CAR_FIT_MARGIN) why = "ground";   // (r6 ground: the drawn ground under it bends more than its base can rest on - a bank, a kerb of a pad - so some tyre would hang or the body sink)
      if (!why) {
        let top = -Infinity; for (const q of boxes) if (q[3] > top) top = q[3];
        for (let ci = 0; ci < colliders.length && !why; ci++) {
          const c = colliders[ci];
          if (c.dead || c.maxY < it.y + 0.35 || c.minY > top || c.minX > f.x + R + 1 || c.maxX < f.x - R - 1 || c.minZ > f.z + R + 1 || c.maxZ < f.z - R - 1) continue;
          const m = c.kind === "ramp" ? CAR_STAIR_M : R5S.has(c) ? CAR_FENCE_M : CAR_SOLID_M;
          for (const q of boxes) if (q[0] < c.maxX + m && q[1] > c.minX - m && q[4] < c.maxZ + m && q[5] > c.minZ - m && q[2] < c.maxY && q[3] > c.minY) { why = "solid"; break; }
        }
      }
      return why;
    };
    const keepCar = (it, f, R, boxes) => {
      kept.push({ f, R });
      const idx = carItems.length;
      carItems.push(it);
      for (const q of boxes) { const c = mkCollider("box", q[0], q[1], q[2], q[3], q[4], q[5], -1, "car", idx, 0); colliders.push(c); carSolid.push(c); }
    };
    const groundLost = [];
    for (const it of cand) {
      const tab = carTab(it.model), f = carFootprint(tab, it), R = Math.hypot(f.hx, f.hz), boxes = carBoxes(tab.parts, it);
      const why = carWhy(it, tab, f, R, boxes);
      if (why) { carDropped[why]++; it.carDropped = why; if (why === "ground") groundLost.push(it); continue; }
      keepCar(it, f, R, boxes);
    }
    // r6 ground (round 3, lead ruling R2): RE-SEAT a car the drawn ground under its spot could not hold ("ground") before giving it up. AFTER every other car
    // was judged, so no car kept above moves, loses its place or changes its collider index: a re-seated car is checked against ALL of them (and the earlier
    // re-seats) and appended. Candidates (no draw from any stream - a pure function of the car and the ground; first fit wins, <= 58 per car):
    //   1. at its spot, the least turn first: its own yaw +-10 / +-20 degrees, the long side along the ground's contour (the slope then falls across the car's
    //      short width) and that +-10 / +-20 degrees, the fall line;
    //   2. the contour yaw moved 0.5 / 1.0 / 1.5 / 2.0 m in 8 directions (from the contour, a step of 45 degrees);
    //   3. its own yaw moved 0.5 / 1.0 m in 8 directions.
    // A candidate must settle in the band (settleProp, fitSlack >= CAR_FIT_MARGIN), pass every keep check above (cars, doors, gates, portals, houses, solids),
    // stay out of a town block / a POI pad its spot was outside of, off water its spot was not on, and keep 1.2 m from every loot / chest point (the loot
    // clearance below would otherwise move that loot). A rotation-cover car moves 2 m at most: it still covers its fight spot. A kit car (a street / lot car,
    // level) keeps its yaw (it is parked along the street). The car keeps its model and paint (assigned from its seeded anchor). Fits nowhere -> dropped.
    const reseat = { tried: groundLost.length, rescued: 0, candidates: 0, maxShift: 0, maxYawDeg: 0, cars: [] };
    if (groundLost.length) {
      const D2R = Math.PI / 180, angD = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b));
      const lootNear = (f, y) => {
        for (const L of [lootPoints, chestPoints]) for (let i = 0; i < L.length; i++) { const p = L[i]; if (Math.abs(p.y - y) < 4 && Math.abs(p.x - f.x) < 6 && Math.abs(p.z - f.z) < 6 && footDist(f, p.x, p.z) < 1.2) return true; }
        return false;
      };
      for (const it of groundLost) {
        const tab = carTab(it.model), ox = it.x, oz = it.z, ory = it.ry || 0;
        const e = 1.5, gx = (drawnGroundAt(ox + e, oz) - drawnGroundAt(ox - e, oz)) / (2 * e), gz = (drawnGroundAt(ox, oz + e) - drawnGroundAt(ox, oz - e)) / (2 * e);
        const longX = tab.parts[0].h[0] >= tab.parts[0].h[1];
        // the yaw that lays the long side along the contour (-gz, gx): local x -> (cos ry, -sin ry), local z -> (sin ry, cos ry); of the two, the nearer to its own
        let cy = longX ? Math.atan2(-gx, -gz) : Math.atan2(-gz, gx);
        if (Math.abs(angD(cy, ory)) > Math.PI / 2) cy += Math.PI;
        let fy = cy + Math.PI / 2;
        if (Math.abs(angD(fy, ory)) > Math.PI / 2) fy += Math.PI;
        const flatSlope = Math.hypot(gx, gz) < 1e-4, kit = it.cset === "kit", cover = it.cset === "cover";
        const list = [];
        const add = (yaw, d, a) => {
          if (kit && Math.abs(angD(yaw, ory)) > 1e-9) return;
          if (cover && d > 2.0) return;
          for (const q of list) if (q[1] === d && q[2] === a && Math.abs(angD(q[0], yaw)) < D2R) return;   // the same spot and (within 1 degree) the same yaw
          list.push([yaw, d, a]);
        };
        const ca = Math.atan2(gx, -gz);                         // the contour direction's angle; the shift directions step 45 degrees from it
        const turns = [];
        if (!flatSlope) { for (const dy of [0, 10, -10, 20, -20]) turns.push(cy + dy * D2R); turns.push(fy); }
        for (const dy of [10, -10, 20, -20]) turns.push(ory + dy * D2R);
        turns.sort((p, q) => Math.abs(angD(p, ory)) - Math.abs(angD(q, ory)));    // (stable: the least turn first)
        for (const yaw of turns) add(yaw, 0, 0);
        for (const d of [0.5, 1.0, 1.5, 2.0]) for (let k = 0; k < 8; k++) add(flatSlope ? ory : cy, d, ca + k * Math.PI / 4);
        for (const d of [0.5, 1.0]) for (let k = 0; k < 8; k++) add(ory, d, ca + k * Math.PI / 4);
        const ocity = inCity(ox, oz, 3), opoi = nearPoi(ox, oz, 10), owet = heightAt0(ox, oz) < waterY + 0.1;
        let won = null;
        for (const [yaw, d, a] of list) {
          reseat.candidates++;
          const x = ox + Math.cos(a) * d, z = oz + Math.sin(a) * d;
          if (!ocity && inCity(x, z, 3)) continue;
          if (!opoi && nearPoi(x, z, 10)) continue;
          const c = Object.assign({}, it, { x, z, ry: yaw, set: false });
          const f = carFootprint(tab, c), R = Math.hypot(f.hx, f.hz);
          if (!owet) { let wet = false; for (const [u, w] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const px = f.x + u * f.hx * f.c + w * f.hz * f.sn, pz = f.z - u * f.hx * f.sn + w * f.hz * f.c; if (heightAt0(px, pz) < waterY + 0.1) wet = true; } if (wet) continue; }
          settleProp("car", c);
          if (!(c.fitSlack >= CAR_FIT_MARGIN)) continue;
          if (lootNear(f, c.y)) continue;
          const boxes = carBoxes(tab.parts, c);
          if (carWhy(c, tab, f, R, boxes)) continue;
          won = { c, f, R, boxes, d, yaw };
          break;
        }
        if (!won) continue;
        const c = won.c, dyaw = Math.abs(angD(won.yaw, ory)) / D2R;
        it.x = c.x; it.z = c.z; it.ry = c.ry; it.y = c.y; it.tx = c.tx; it.tz = c.tz; it.fitSlack = c.fitSlack;
        delete it.carDropped;
        it.reseat = { from: [ox, oz, ory], shift: won.d, yawDeg: Math.round(dyaw * 100) / 100 };
        carDropped.ground--;
        reseat.rescued++;
        reseat.maxShift = Math.max(reseat.maxShift, won.d);
        reseat.maxYawDeg = Math.max(reseat.maxYawDeg, it.reseat.yawDeg);
        reseat.cars.push({ cset: it.cset, model: it.model, x: c.x, z: c.z, shift: won.d, yawDeg: it.reseat.yawDeg });
        keepCar(it, won.f, won.R, won.boxes);
      }
    }
    carsOff.reseat = reseat;
    if (carItems.length) {
      try {
        const CM = await import("./cars.js" + _V);
        carsDraw = await CM.buildCars(W, g, carItems, { url: W.assetBase + "assets/props/cars_cc/" + (TIER === "low" ? "cars_low.glb" : "cars.glb"), tier: TIER });
      } catch (e) { console.warn("[maps] the car drawing did not load (the cars stay solid):", e && e.message || e); carsDraw = null; }
    }
  }

  // r6 ground: every car is settled - drawnGroundAt's triangle index and the overlay builders' arrays are not needed in the match
  ovIndex = null;
  for (const T of [roadOv, cityGroundOv]) if (T) { T.pos.length = 0; T.nor.length = 0; T.uv.length = 0; T.idx.length = 0; if (T.col) T.col.length = 0; }

  // ── LC-41 baked contact AO (medium and up) ────────────────────────────────────────────────────────────────────────
  // Nothing darkened the ground where a wall, a rock, a car or a container stands on it: every base sat on fully lit ground (GTAO was cut: 268 -> 484
  // calls). Baked once per match instead: every box collider that stands ON the ground (its foot within 0.35 m of the terrain, at least 0.5 m tall) is
  // rasterised into a 2048 x 2048 occupancy mask over the map (0.78 m a texel, area-weighted at its edges, taller = denser up to 2.5 m), blurred by two
  // running-sum box passes (~1.6 m), and the ground materials (terrain, roads, town ground, grass tufts) take it as AO: the sky fill under it x (1 - 0.55 ao),
  // the sun x (1 - 0.2 ao). One R8 texture (4 MB + mips), one fetch per ground fragment, ZERO draw calls. A function of the colliders only: every client and
  // every seed replay bakes the same mask.
  if (LCFX) {
    const _ao0 = (typeof performance !== "undefined" ? performance.now() : Date.now());
    const N = 2048, gyc = new Float32Array(colliders.length);
    for (let ci = 0; ci < colliders.length; ci++) { const c = colliders[ci]; gyc[ci] = c.dead || c.kind !== "box" ? 0 : heightAt0((c.minX + c.maxX) / 2, (c.minZ + c.maxZ) / 2); }
    const { px, nAO, rasterMs } = bakeContactAO(colliders, gyc, N, SIZE);
    const at = new THREE.DataTexture(px, N, N, THREE.RedFormat, THREE.UnsignedByteType);
    at.minFilter = THREE.LinearMipmapLinearFilter; at.magFilter = THREE.LinearFilter; at.generateMipmaps = true; at.wrapS = at.wrapT = THREE.ClampToEdgeWrapping; at.needsUpdate = true;
    lcOwn(at);
    LCU.uLcAO.value = at;
    LCU.uLcAOK.value.set(1 / SIZE, 0.5, 0.55, 0.2);
    W._lcAOStats = { colliders: nAO, rasterMs, ms: Math.round(((typeof performance !== "undefined" ? performance.now() : Date.now()) - _ao0) * 10) / 10 };
  }

  // ── static collider spatial hash ──────────────────────────────────────────
  // queryColliders is the hottest function in the game: 423 calls a frame were
  // measured (movement support + wall tests for 50 actors, bullets, bot sight and
  // cover), and each one allocated an output array, a Set and 1-4 string keys.
  // Now: numeric cell keys, a per-query STAMP on each collider instead of a Set,
  // and a reused output array.
  //   CONTRACT: the returned array is shared scratch, valid until the NEXT call.
  //   A caller that must hold the list across another query (or recurse, as
  //   weapons.js explode does) passes its own `out` array as the 4th argument.
  // Result order is unchanged (cells x-major, then insertion order), so every
  // nearest-hit tie resolves exactly as before.
  // WAVE 7: Savanna's towns put 60-100 colliders into a 16 m cell (a house is ~20 boxes): every query returned them all and every caller slab-tested them. With a
  // city the cell is 8 m (a quarter of the candidates, the same colliders, the same insertion order inside a cell); the other maps keep 16 m, so their
  // nearest-hit tie-breaks (cells x-major, then insertion order) are exactly what they were.
  // WAVE 8: the furnished houses hold 60-680 colliders each (ashgrid ~61 k in all, was ~10 k): with 8 m cells a 0.6 m query at a room's centre returned 88
  // colliders on average (max 412), with 4 m cells 40 (max 177) - the mover, bullets and bots slab-test every one they get. Wide queries visit more cells
  // (r 16: 949 entries vs 782) - lane I2's bots use queryCollidersY / hasCollidersNear for those.
  const CELL = city ? (houses.length ? 4 : 8) : 16;
  const chash = new Map();
  const cKey = (cx, cz) => (cx + 8192) * 16384 + (cz + 8192);
  /** a collider into every hash cell its footprint covers (the build loop below and addDynamicCollider) */
  function cellInsert(c) {
    const x0 = Math.floor(c.minX / CELL), x1 = Math.floor(c.maxX / CELL);
    const z0 = Math.floor(c.minZ / CELL), z1 = Math.floor(c.maxZ / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const k = cKey(cx, cz);
      if (!chash.has(k)) chash.set(k, []);
      chash.get(k).push(c);
    }
  }
  colliders.forEach(cellInsert);
  // (Wave 9, contract C3) a RUNTIME collider - the landed supply crate (loot.js): a plain box (kind "box", mkCollider's one shape: no extra field), APPENDED to
  // map.colliders (every house's cols range, every prop index stays valid) and put into every hash cell its footprint covers exactly as the build loop does, so
  // queryColliders / queryCollidersY / hasCollidersNear, the mover, bullets and the bots' live grid see it. The bots' town grid was baked before it existed (C3:
  // a 1.6 m box in open ground is enough for the live grid and the mover). removeDynamicCollider(c) kills it (dead: every query skips it; the cells keep the
  // entry - the map is rebuilt per match). The landing spot is seeded: every client registers its own (no net).
  function addDynamicCollider(minX, maxX, minY, maxY, minZ, maxZ) {
    const c = mkCollider("box", minX, maxX, minY, maxY, minZ, maxZ, -1, null, -1, 0);
    colliders.push(c);
    cellInsert(c);
    return c;
  }
  function removeDynamicCollider(c) { if (c) c.dead = true; }
  let qStamp = 0;
  //   ALLOCATION (lane S, 2026-10): `o.length = 0` then push() made V8 drop the
  //   array's backing store on EVERY query and allocate a new one on the first
  //   push - ~2.7 KB a match frame of "push" garbage across ~110 queries. Results
  //   are now written by index into the kept backing store and the length is set
  //   once at the end; an empty result from the shared scratch is a frozen shared
  //   [] (every caller only reads it), so a miss never resets the scratch either.
  //   Same colliders, same order.
  const qOut = [];
  const Q_EMPTY = Object.freeze([]);
  // WAVE 8 (lane I2's proposal, lane I1): only the colliders whose box meets the query SQUARE are returned (a cell holds whole wall runs, a house's furniture;
  // every caller's own test needs a collider within its reach, so the answer of every caller is unchanged - lane I2: whole-match fingerprints identical on 3 maps).
  // (Wave 8 fix round, lane K1) an optional vertical band: queryColliders(x, z, r, out, y0, y1) returns only the colliders whose span meets [y0, y1] (the
  // mover's capsule band, a bullet segment's height range). A furnished house stacks two or three storeys, an attic and its roof over the same square metres:
  // a ground-floor mover query got every storey's walls, slabs, gables and furniture (Deepwood: 23 per r 1.6 query at a room, 11 of them on the actor's storey;
  // houseload collider-load-frame x1.371). Without y0 / y1 the answer is exactly what it was.
  function queryColliders(x, z, r, out, y0, y1) {
    if (y0 !== undefined) return queryCollidersY(x, z, r, y0, y1, out || qOut);
    const o = out || qOut;
    let n = 0;
    const stamp = ++qStamp;
    const qx0 = x - r, qx1 = x + r, qz0 = z - r, qz1 = z + r;
    const x0 = Math.floor(qx0 / CELL), x1 = Math.floor(qx1 / CELL);
    const z0 = Math.floor(qz0 / CELL), z1 = Math.floor(qz1 / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const l = chash.get(cKey(cx, cz));
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (!c.dead && c._qs !== stamp && c.maxX >= qx0 && c.minX <= qx1 && c.maxZ >= qz0 && c.minZ <= qz1) { c._qs = stamp; o[n++] = c; }
      }
    }
    if (n === 0 && !out) return Q_EMPTY;
    if (o.length !== n) o.length = n;
    return o;
  }

  // WAVE 8 (lane I1, for lane I2's bots and anyone else whose query covers whole houses): a furnished house holds 60-680 colliders (walls, slabs, stairs, roof
  // planks, furniture) in a few cells, so a 16 m query returns houses whole. Two cheaper forms, same cells, same order, same scratch contract as queryColliders:
  //   queryCollidersY(x, z, r, y0, y1, out?)  only the colliders whose vertical span meets [y0, y1] (one storey: [feet - 0.6, feet + 2.4]);
  //   hasCollidersNear(x, z, r)               true at the FIRST live collider of the cells the disc touches (an emptiness test returns nothing).
  const qOutY = [];
  function queryCollidersY(x, z, r, y0, y1, out) {
    const o = out || qOutY;
    let n = 0;
    const stamp = ++qStamp;
    const qx0 = x - r, qx1 = x + r, qz0 = z - r, qz1 = z + r;
    const x0 = Math.floor(qx0 / CELL), x1 = Math.floor(qx1 / CELL);
    const z0 = Math.floor(qz0 / CELL), z1 = Math.floor(qz1 / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const l = chash.get(cKey(cx, cz));
      if (!l) continue;
      for (let i = 0; i < l.length; i++) {
        const c = l[i];
        if (!c.dead && c._qs !== stamp && c.maxY >= y0 && c.minY <= y1 && c.maxX >= qx0 && c.minX <= qx1 && c.maxZ >= qz0 && c.minZ <= qz1) { c._qs = stamp; o[n++] = c; }
      }
    }
    if (n === 0 && !out) return Q_EMPTY;
    if (o.length !== n) o.length = n;
    return o;
  }
  function hasCollidersNear(x, z, r) {                // == queryColliders(x, z, r).length > 0, without building the list
    const qx0 = x - r, qx1 = x + r, qz0 = z - r, qz1 = z + r;
    const x0 = Math.floor(qx0 / CELL), x1 = Math.floor(qx1 / CELL);
    const z0 = Math.floor(qz0 / CELL), z1 = Math.floor(qz1 / CELL);
    for (let cx = x0; cx <= x1; cx++) for (let cz = z0; cz <= z1; cz++) {
      const l = chash.get(cKey(cx, cz));
      if (!l) continue;
      for (let i = 0; i < l.length; i++) { const c = l[i]; if (!c.dead && c.maxX >= qx0 && c.minX <= qx1 && c.maxZ >= qz0 && c.minZ <= qz1) return true; }
    }
    return false;
  }
  // WAVE 8: which house / storey / room a point is in (bots' "which room and floor am I on", loot, the footstep surface, the gates). houseAt(x, z, y?) ->
  // { house (index into map.houses), id, floor, room (a rooms[] index of that house, -1 = inside the walls but in no room: a stair strip's landing / a wall),
  // y (that storey's floor), surf ("wood" | "concrete") } or null outside every house. y = the feet (default: the ground storey). Rooms by their cell rects.
  const HOUSE_CELL = 16, houseHash = new Map(), houseFloors = [];
  const HG_SURF = { floor_wood: "wood", plank: "wood", plank_in: "wood", wood: "wood" };      // a floor slab's top material -> the footstep surface (else "concrete")
  houses.forEach((H, hi) => {
    const a = H.aabb, i0 = Math.floor(a.min[0] / HOUSE_CELL), i1 = Math.floor(a.max[0] / HOUSE_CELL), j0 = Math.floor(a.min[2] / HOUSE_CELL), j1 = Math.floor(a.max[2] / HOUSE_CELL);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) { const k = cKey(i, j); if (!houseHash.has(k)) houseHash.set(k, []); houseHash.get(k).push(hi); }
    // the floor slabs (their walkable tops): [x0, z0, x1, z1, top, surf]
    const sl = [];
    for (const b of H.boxes) if (b.p === "slab" && (b.c ? !b.mergedCol : b.cm)) { const pe = H.palette[b.f[2]];      // (W10 R1A: the drawn slabs - a collision cover box spans rooms of different floors)
      sl.push([b.min[0], b.min[2], b.max[0], b.max[2], b.max[1], HG_SURF[pe && pe.mat] || "concrete"]); }
    houseFloors.push(sl);
  });
  const _ha = { house: -1, id: "", floor: 0, room: -1, y: 0, surf: "concrete" };
  function houseAt(x, z, y) {
    const l = houseHash.get(cKey(Math.floor(x / HOUSE_CELL), Math.floor(z / HOUSE_CELL)));
    if (!l) return null;
    for (let k = 0; k < l.length; k++) {
      const H = houses[l[k]], fl = houseFloors[l[k]];
      // inside the walls' outer faces: one of the house's floor slabs is under the point
      let best = -Infinity, surf = null;
      for (let i = 0; i < fl.length; i++) {
        const q = fl[i];
        if (x < q[0] || x > q[2] || z < q[1] || z > q[3]) continue;
        if (y == null) { if (surf === null || q[4] < best) { best = q[4]; surf = q[5]; } }                 // (no feet given: the ground storey)
        else if (q[4] <= y + 0.35 && (surf === null || q[4] > best)) { best = q[4]; surf = q[5]; }       // (the highest floor at or under the feet)
      }
      if (surf === null) continue;
      let f = 0;
      for (let i = 0; i < H.floors.length; i++) if (Math.abs(H.floors[i].y - best) < 0.2) f = i;
      let room = -1;
      for (let i = 0; i < H.rooms.length && room < 0; i++) {
        const R = H.rooms[i];
        if (R.floor !== f) continue;
        for (const r of R.rects) if (x >= r[0] && x <= r[2] && z >= r[1] && z <= r[3]) { room = i; break; }
      }
      _ha.house = l[k]; _ha.id = H.id; _ha.floor = f; _ha.room = room; _ha.y = H.floors[f].y; _ha.surf = surf;
      return _ha;
    }
    return null;
  }

  // ── LOS (coarse march vs terrain + static boxes) ──────────────────────────
  const losCols = [];
  function spanTouches(cols, x0, y0, z0, x1, y1, z1) {
    const lx = (x0 < x1 ? x0 : x1) - 0.01, hx = (x0 < x1 ? x1 : x0) + 0.01;
    const ly = (y0 < y1 ? y0 : y1) - 0.01, hy = (y0 < y1 ? y1 : y0) + 0.01;
    const lz = (z0 < z1 ? z0 : z1) - 0.01, hz = (z0 < z1 ? z1 : z0) + 0.01;
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      if (c.maxX >= lx && c.minX <= hx && c.maxY >= ly && c.minY <= hy && c.maxZ >= lz && c.minZ <= hz) return true;
    }
    return false;
  }
  // C-SMOKE (LC-14, P2-C side): W.smokes = [{x, y, z, r, t0, t1}] (weapons.js keeps it; fx.js draws the clouds). A sight line whose CHORD through a live
  // smoke sphere (t0 <= W.t < t1) is longer than SMOKE_SEE m is blocked - through the middle of a cloud you see nothing, a line grazing its rim (a chord
  // under 1.5 m: the thin fringe fx draws) still sees. Two actors standing inside the same cloud closer than that still see each other. Tested FIRST: a
  // handful of spheres costs a few multiplies against the collider sweep below. `noSmoke` (7th argument) skips it: an explosion's splash is not stopped by
  // smoke (weapons.js blastBlocked should pass true - integrator note), nor is a sound.
  const SMOKE_SEE = 1.5;
  function smokeBlocks(ax, ay, az, dx, dy, dz, len) {
    const S2 = W.smokes;
    if (!S2 || !S2.length || !(len > 0)) return false;
    const t = W.t, il = 1 / len, ux = dx * il, uy = dy * il, uz = dz * il;
    for (let i = 0; i < S2.length; i++) {
      const s = S2[i];
      if (!s || !(t >= s.t0 && t < s.t1) || !(s.r > 0)) continue;
      const ox = s.x - ax, oy = s.y - ay, oz = s.z - az, p = ox * ux + oy * uy + oz * uz;
      const q2 = ox * ox + oy * oy + oz * oz - p * p, r2 = s.r * s.r;
      if (q2 >= r2) continue;
      const hcl = Math.sqrt(r2 - q2), t0 = Math.max(0, p - hcl), t1 = Math.min(len, p + hcl);
      if (t1 - t0 > SMOKE_SEE) return true;
    }
    return false;
  }
  function losBlocked(ax, ay, az, bx, by, bz, noSmoke) {
    const dx = bx - ax, dy = by - ay, dz = bz - az;
    const len = Math.sqrt(dx * dx + dy * dy + dz * dz);
    if (!noSmoke && W.smokes && W.smokes.length && smokeBlocks(ax, ay, az, dx, dy, dz, len)) return true;
    // Terrain still needs sampling (it is a heightfield, not a solid), but
    // colliders are now SWEPT: the old point-sampled containment test shared the
    // bullet path's flaw, so a bot could see — and shoot — through any wall its
    // ~3 m samples happened to straddle, and through every ramp (kind !== box).
    const S = window.FFG.sim.Royale;
    // Sweep in SPANS rather than one query over the whole sightline: the grid is
    // 16 m, so a 200 m line queried whole would pull ~169 cells and slab-test
    // every collider in them, for every bot against every candidate target.
    // A span slightly larger than the cell keeps each query to a couple of cells
    // while the test stays a true sweep (no sampling gaps).
    const SPAN = city ? 12 : 24;
    const spans = Math.max(1, Math.ceil(len / SPAN));
    for (let i = 0; i < spans; i++) {
      const t0 = i / spans, t1 = (i + 1) / spans;
      const x0 = ax + dx * t0, y0 = ay + dy * t0, z0 = az + dz * t0;
      const x1 = ax + dx * t1, y1 = ay + dy * t1, z1 = az + dz * t1;
      const hx = x1 - x0, hz = z1 - z0;                   // (Math.hypot allocates: rest-args builtin)
      const r = Math.sqrt(hx * hx + hz * hz) / 2 + 0.6;
      const cols = queryColliders((x0 + x1) / 2, (z0 + z1) / 2, r, losCols);
      // segmentColliders is exact but costs a boxed call (6 doubles) and a result
      // object per hit; most spans have no collider whose box even overlaps the
      // span's box, and a slab test can only hit a box it overlaps, so those spans
      // skip it. Overlap is tested with a 1 cm margin (a superset), so the answer
      // is the same boolean as before.
      if (cols.length && spanTouches(cols, x0, y0, z0, x1, y1, z1) && S.segmentColliders(x0, y0, z0, x1, y1, z1, cols)) return true;
    }
    const steps = Math.min(60, Math.max(6, Math.floor(len / 3)));
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      if (heightAt0(ax + dx * t, az + dz * t) > ay + dy * t) return true;
    }
    return false;
  }

  // ── minimap canvas ────────────────────────────────────────────────────────
  const mm = document.createElement("canvas");
  mm.width = mm.height = 512;
  {
    const ctx = mm.getContext("2d");
    const img = ctx.createImageData(512, 512);
    for (let py = 0; py < 512; py++) for (let px = 0; px < 512; px++) {
      const x = (px / 512 - 0.5) * SIZE, z = (py / 512 - 0.5) * SIZE;
      const h = heightAt0(x, z);
      let c;
      if (h < waterY + 0.2 && K.water) c = [26, 110, 150];
      else { const cc = colorAt(mapId, h, x, z, seed); c = [cc[0] * 235, cc[1] * 235, cc[2] * 235]; }
      const shadeK = 0.75 + Math.min(0.5, Math.max(0, h / 90)) * 0.5;
      const o = (py * 512 + px) * 4;
      img.data[o] = c[0] * shadeK; img.data[o + 1] = c[1] * shadeK; img.data[o + 2] = c[2] * shadeK; img.data[o + 3] = 255;
    }
    ctx.putImageData(img, 0, 0);
    if (city) drawCityOnMinimap(ctx);
  }

  function randomGroundPos(rng2) {
    for (let tries = 0; tries < 40; tries++) {
      const x = (rng2() * 2 - 1) * (HALF - 80), z = (rng2() * 2 - 1) * (HALF - 80);
      const y = heightAt0(x, z);
      if (y > waterY + 0.6) return { x, y, z };
    }
    return { x: 0, y: heightAt0(0, 0), z: 0 };
  }

  // runtime prop destruction: shrink the instanced mesh at this collider's idx to
  // nothing and kill the collider (queryColliders now skips it, so shots + players
  // pass through the gap). Weapons/explosions call this on shootable props.
  const _propZeroM = new THREE.Matrix4().makeScale(1e-4, 1e-4, 1e-4);
  function destroyProp(col) {
    if (!col || col.dead || col.prop == null) return;
    col.dead = true;
    const refs = instRefs[col.prop];
    if (refs) for (const inst of refs) { inst.setMatrixAt(col.idx, _propZeroM); inst.instanceMatrix.needsUpdate = true; }
    // The near-caster proxies hold their own copy of the matrices, so a felled tree
    // would keep casting until the focus moved 20 m. col.idx is the index into
    // props[kind] (the collider loop pushes `idx: i` over that same list), so the
    // entry can be marked directly and the proxies forced to rebuild next frame.
    const lst = props[col.prop];
    if (lst && lst[col.idx]) lst[col.idx].dead = true;
    W._foliageDirty = true;
    cullDirty = true;                                // LC-89: the culled twin drops it on its next pass
  }

  // ── r5/walls round 2: LOOT CLEARANCE (reviewer: 6 of 30 extra-seed builds had a loot / chest point 0.08-0.38 m from a new fence collider) ─────────────────
  // Every loot / chest point outside the furnished houses keeps LOOT_CLEAR_M (0.5 m; the wallsolid gate's bar is 0.45) of horizontal clearance from every collider
  // this build made solid (r5Solid: the fences, the yard and landmark pieces) whose span meets the point's band (0.3 m under it to 0.5 m over it). A point too
  // close is NUDGED, deterministically (no draw): straight away from the nearest such collider to the clearance, else to the first clear spot of 16 headings x
  // 0.25-2.5 m around it (nearest ring first), where the point is clear of every collider at its band, on the same ground (the ground point keeps its height
  // over the ground), above the waterline, not in a house, and the straight line from where it was is open (never through a wall). A point with no such spot
  // is dropped (lootClear counts all three). Nothing else moves.
  const LOOT_CLEAR_M = 0.5;
  const lootClear = { checked: 0, near: 0, moved: 0, dropped: 0 };
  if (r5Solid.length || carSolid.length) {
    const R5 = new Set(r5Solid.concat(carSolid)), lq = [], SIM = W.SIM;      // (r5/cars: a car keeps loot / chests LOOT_CLEAR_M away as a fence does)
    const r5Near = (x, y, z) => {             // the nearest r5 collider within LOOT_CLEAR_M (horizontal) at the point's band, or null
      const cs = queryCollidersY(x, z, LOOT_CLEAR_M + 0.05, y - 0.3, y + 0.5, lq);
      let best = null, bd = LOOT_CLEAR_M * LOOT_CLEAR_M;
      for (let i = 0; i < cs.length; i++) {
        const c = cs[i];
        if (!R5.has(c)) continue;
        const dx = Math.max(c.minX - x, 0, x - c.maxX), dz = Math.max(c.minZ - z, 0, z - c.maxZ), d2 = dx * dx + dz * dz;
        if (d2 < bd) { bd = d2; best = c; }
      }
      return best;
    };
    const blockedAt = (x, y, z) => {          // any live collider within 0.25 m at the point's band (a wall, a crate, a trunk), or a kit box
      const cs = queryCollidersY(x, z, 0.3, y - 0.3, y + 0.5, lq);
      for (let i = 0; i < cs.length; i++) { const c = cs[i]; if (c.kind === "ramp") continue; if (x > c.minX - 0.25 && x < c.maxX + 0.25 && z > c.minZ - 0.25 && z < c.maxZ + 0.25) return true; }
      for (let i = 0; i < cityKitBoxes.length; i++) { const c = cityKitBoxes[i]; if (x > c.minX - 0.25 && x < c.maxX + 0.25 && z > c.minZ - 0.25 && z < c.maxZ + 0.25 && y > c.minY - 0.3 && y < c.maxY + 0.5) return true; }
      return false;
    };
    const losOpen = (ax, ay, az, bx, by, bz) => {
      const cs = queryColliders((ax + bx) / 2, (az + bz) / 2, Math.hypot(bx - ax, bz - az) / 2 + 0.6, lq);
      return !(cs.length && SIM.segmentColliders(ax, ay, az, bx, by, bz, cs));
    };
    const fix = (p) => {                      // -> true kept (moved or already clear), false = no clear spot
      const c0 = r5Near(p.x, p.y, p.z);
      if (!c0) return true;
      lootClear.near++;
      const g0 = heightAt0(p.x, p.z), onGround = p.y - g0 > -0.15 && p.y - g0 < 1.25;
      const ok = (x, z) => {
        const y = onGround ? p.y + heightAt0(x, z) - g0 : p.y;
        if (y < waterY + 0.4 || (onGround && heightAt0(x, z) < waterY + 0.1)) return null;
        if (r5Near(x, y, z) || blockedAt(x, y, z) || houseAt(x, z, y) || !losOpen(p.x, p.y + 0.25, p.z, x, y + 0.25, z)) return null;
        if (!onGround) { const cs = queryCollidersY(x, z, 0.05, y - 1.0, y - 0.05, lq); let sup = false; for (let i = 0; i < cs.length; i++) if (cs[i].maxY <= y && x >= cs[i].minX && x <= cs[i].maxX && z >= cs[i].minZ && z <= cs[i].maxZ) sup = true; if (!sup) return null; }
        return y;
      };
      // 1. straight away from the nearest one
      let x = p.x, z = p.z;
      for (let it = 0; it < 4; it++) {
        const c = r5Near(x, p.y, z);
        if (!c) break;
        let dx = x - Math.max(c.minX, Math.min(c.maxX, x)), dz = z - Math.max(c.minZ, Math.min(c.maxZ, z));
        let d = Math.hypot(dx, dz);
        if (d < 1e-6) {                       // inside its footprint: out through the nearest face
          const f = [x - c.minX, c.maxX - x, z - c.minZ, c.maxZ - z], k = f.indexOf(Math.min(...f));
          dx = k === 0 ? -1 : k === 1 ? 1 : 0; dz = k === 2 ? -1 : k === 3 ? 1 : 0; d = -f[k];
        } else { dx /= d; dz /= d; }
        x += dx * (LOOT_CLEAR_M + 0.02 - d); z += dz * (LOOT_CLEAR_M + 0.02 - d);
      }
      let y = Math.hypot(x - p.x, z - p.z) <= 2.5 ? ok(x, z) : null;
      // 2. the first clear spot round it
      for (let r = 0.25; y == null && r <= 2.5 + 1e-9; r += 0.25) for (let k = 0; k < 16 && y == null; k++) { x = p.x + Math.cos(k * Math.PI / 8) * r; z = p.z + Math.sin(k * Math.PI / 8) * r; y = ok(x, z); }
      if (y == null) return false;
      p.x = x; p.z = z; p.y = y; lootClear.moved++;
      return true;
    };
    for (const L of [lootPoints, chestPoints]) {
      let w = 0;
      for (let i = 0; i < L.length; i++) {
        const p = L[i];
        if (p.house == null) { lootClear.checked++; if (!fix(p)) { lootClear.dropped++; continue; } }
        L[w++] = p;
      }
      L.length = w;
    }
  }
  const lootAll = lootPoints.concat(chestPoints);
  // What is underfoot, for footstep audio. The recorded Kenney steps are per
  // surface, and a boardwalk that sounds like grass is worse than no sample at
  // all. Cheap by construction: it reuses the SAME snow term the vertex colour
  // uses (deepwood's northern zone, maps.js colorAt), so what you hear always
  // matches what you see, and falls back to the map's base ground otherwise.
  // Structures are checked first — standing on a deck or a roof reads as wood.
  // LC-52 (P2-C): the footstep surface used to be the map's base ground unless ANY collider within 0.6 m rose 0.35-6 m over the ground - a wall, a tree
  // trunk or a crate BESIDE the player read as "wood" (342 of 355 wood readings in the audit census), and all of Savanna read "concrete" (3,366 / 0 grass)
  // though its west is a grass savanna. Now, in order:
  //   1. a furnished house floor (Wave 8 houseAt, upstairs by the feet height);
  //   2. a collider the feet stand ON: its footprint contains (x, z) and its top is within 0.3 m below / 0.25 m above the feet (no feet given: a top
  //      0.35-6 m over the ground, the old rule but footprint-exact) - its material (colSurf: from the texture kind / tint it is drawn with), a prop's by
  //      its kind (rocks stone; car, container, barrel metal), a sky island's top grass;
  //   3. what is LAID on the ground there (the 1 m raster: asphalt / paving = concrete, yards and fields = dirt, a park = grass);
  //   4. shallow water over the terrain = "water";
  //   5. the terrain's own biome zone, the SAME tests colorAt / splatAt tint and texture the ground with: beach / dry-wash / desert sand = "sand",
  //      volcano basalt, bluffs and rocky tops = "stone", Deepwood's snow = "snow", its river mud = "dirt", else "grass".
  // Labels: wood, stone, concrete, metal, dirt, sand, snow, grass, water (audio.js keys wood / snow / stone + concrete today; the rest play its grass step
  // until lane audio adds samples - integrator note). Allocation-free (queryColliders fills a reused array).
  const PROP_SURF = { rocks: "stone", car: "metal", container: "metal", barrel: "metal", tree: "wood", palm: "wood", pine: "wood", birch: "wood" };
  const _sfCols = [], _sfW = [0, 0, 0];
  function surfaceAt(x, z, y) {
    if (houses.length) { const h = houseAt(x, z, y); if (h) return h.surf; }          // (WAVE 8: a house floor: its boards or its tiles / concrete, upstairs when the caller gives the feet)
    const gy = heightAt0(x, z), hasY = typeof y === "number" && y === y;
    const near = queryColliders(x, z, 0.05, _sfCols);
    let best = null, bestTop = -Infinity;
    for (let i = 0; i < near.length; i++) {
      const c = near[i];
      if (c.dead || x < c.minX || x > c.maxX || z < c.minZ || z > c.maxZ) continue;
      let top = c.maxY;
      if (c.kind === "ramp") {                                     // the ramp's surface under (x, z): dir 0 +X, 1 -X, 2 +Z, 3 -Z rises
        const f = c.dir === 0 ? (x - c.minX) / (c.maxX - c.minX) : c.dir === 1 ? (c.maxX - x) / (c.maxX - c.minX) : c.dir === 2 ? (z - c.minZ) / (c.maxZ - c.minZ) : (c.maxZ - z) / (c.maxZ - c.minZ);
        top = c.minY + (c.maxY - c.minY) * Math.max(0, Math.min(1, f));
      }
      const on = hasY ? (top >= y - 0.3 && top <= y + 0.25) : (top > gy + 0.35 && top < gy + 6);
      if (on && top > bestTop) { bestTop = top; best = c; }
    }
    if (best) return colSurf.get(best) || (best.prop != null ? (PROP_SURF[best.prop] || "stone") : (city && mapId === "ashgrid" ? "concrete" : "wood"));
    if (K.water && gy < waterY - 0.05 && (!hasY || y <= waterY + 0.3)) return "water";             // (wading: the feet are at the waterline, above the sea bed; before the raster - a sunken lot edge is still water)
    if (!hasY || y <= gy + 0.6) {
      const i = Math.floor(x + HALF), j = Math.floor(z + HALF);
      if (i >= 0 && j >= 0 && i < SGN && j < SGN) { const k = surfG[j * SGN + i]; if (k) return SG_NAMES[k]; }
    }
    // the bare terrain: the DOMINANT layer of the splat the ground is textured with (splatAt: grass/rock, beach, sand - the same weights colorAt blends
    // its tint by), so the step sounds like the ground looks; then the zones colorAt paints outright (basalt, bluffs, rocky tops, river mud)
    const w = splatAt(mapId, gy, x, z, seed, _sfW);
    if (mapId === "isla_viva") return gy > 34 ? "stone" : w[1] >= 0.5 ? "sand" : "grass";
    if (mapId === "ashgrid") return gy > 28 ? "stone" : w[2] >= 0.5 ? "sand" : "grass";
    if (mapId === "deepwood") return w[1] >= 0.5 ? "snow" : gy < 0.6 ? "dirt" : gy > 44 ? "stone" : "grass";
    return "grass";
  }
  // LC-12 (P2-C export for lane bots): how hidden a point is INSIDE A BUSH, 0 (in the open) .. 1 (at a bush's heart). Bushes have no collider (adding one
  // would change collision and the baked collider table), so bot sight asks this instead: each bush's drawn bounds (its instance matrix x its mesh's box,
  // every part) as the ellipsoid inscribed in that box; conceal = 2 x (1 - q) clamped to 0..1, q = the point's normalised squared distance from the centre
  // (so the inner ~70 % of the bush volume reads >= 0.5). y = the point's height (a chest / eye); omitted = 0.7 m over the ground (a crouched chest). A
  // static 8 m hash, built once per match from the placed bushes; allocation-free.
  const CONCEAL_CELL = 8;
  let concealHash = null;
  function buildConceal() {
    const list = props.bush || [], refs = instRefs.bush || [];
    const n = list.length;
    const B = new Float32Array(n * 6), box = new THREE.Box3(), tb = new THREE.Box3(), m = new THREE.Matrix4();
    let nOk = 0;
    const cells = new Map();
    for (let i = 0; i < n; i++) {
      box.makeEmpty();
      for (const inst of refs) {
        if (!inst.geometry.boundingBox) inst.geometry.computeBoundingBox();
        inst.getMatrixAt(i, m);
        tb.copy(inst.geometry.boundingBox).applyMatrix4(m);
        box.union(tb);
      }
      if (box.isEmpty()) continue;
      B[i * 6] = box.min.x; B[i * 6 + 1] = box.min.y; B[i * 6 + 2] = box.min.z; B[i * 6 + 3] = box.max.x; B[i * 6 + 4] = box.max.y; B[i * 6 + 5] = box.max.z;
      const ci0 = Math.floor((box.min.x + HALF) / CONCEAL_CELL), ci1 = Math.floor((box.max.x + HALF) / CONCEAL_CELL);
      const cj0 = Math.floor((box.min.z + HALF) / CONCEAL_CELL), cj1 = Math.floor((box.max.z + HALF) / CONCEAL_CELL);
      for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) { const key = cj * 1024 + ci; let a = cells.get(key); if (!a) cells.set(key, a = []); a.push(i); }
      nOk++;
    }
    concealHash = { B, cells, n: nOk };
  }
  function concealAt(x, z, y) {
    if (!concealHash) return 0;
    const a = concealHash.cells.get(Math.floor((z + HALF) / CONCEAL_CELL) * 1024 + Math.floor((x + HALF) / CONCEAL_CELL));
    if (!a) return 0;
    const py = typeof y === "number" && y === y ? y : heightAt0(x, z) + 0.7, B = concealHash.B;
    let best = 0;
    for (let k = 0; k < a.length; k++) {
      const o = a[k] * 6;
      if (x < B[o] || x > B[o + 3] || z < B[o + 2] || z > B[o + 5] || py < B[o + 1] || py > B[o + 4]) continue;
      const hx = (B[o + 3] - B[o]) / 2, hy = (B[o + 4] - B[o + 1]) / 2, hz = (B[o + 5] - B[o + 2]) / 2;
      const ux = (x - B[o] - hx) / hx, uy = (py - B[o + 1] - hy) / hy, uz = (z - B[o + 2] - hz) / hz, q = ux * ux + uy * uy + uz * uz;
      const v = 2 * (1 - q);
      if (v > best) best = v >= 1 ? 1 : v;
      if (best === 1) break;
    }
    return best;
  }
  buildConceal();                                    // LC-12: the bushes' drawn bounds (the reference meshes' true matrices; here, after its consts)

  // D2 (squad fallback, with lane D1's net.js): after the map is built, a page that fell back says so on W.mapFallback { from, to, reason } (from = the version it advertised,
  // to = the version it really built: the Wave-6 layout is generator version 2) and on the "mapFallback" event; net.js leaves the squad room for such a client
  if (cityFallback) {
    W.mapFallback = { from: cityFallback.wanted, to: cityFallback.genVersion, reason: cityFallback.reason };
    try { W.events && W.events.emit && W.events.emit("mapFallback", { map: mapId, from: cityFallback.wanted, to: cityFallback.genVersion, genVersion: cityFallback.genVersion, wanted: cityFallback.wanted, reason: cityFallback.reason }); } catch (e) { /* a listener's problem */ }
  }
  if (_surfMod) await surf2kSync(W); else surf2kSync(W);      // 2K SURFACES (high / ultra desktops): loads once the match is playable; a later match has them from its first frame
  return {
    id: mapId, K, half: HALF * 0.98, size: SIZE, waterY,
    heightAt: heightAt0, groundAt: heightAt0, surfaceAt, concealAt,
    colliders, queryColliders, destroyProp,
    // WAVE 8: the furnished houses (housegen records as built: rooms, doors, stairs, nav links, loot / chest points, furniture, cols = [first collider, structure
    // colliders, all], roofRamps = the collider indices of the pitched roofs' planks - a roof you land on, not a stair) and the queries over them
    houses, houseAt, queryCollidersY, hasCollidersNear,
    // (Wave 9, LC-91 / contract C1) the doors: map.doors (see mapDoors) and their API; (C3) runtime colliders (the landed supply crate)
    doors: mapDoors, setDoor, doorNear, doorAt, doorStates, applyDoorStates, addDynamicCollider, removeDynamicCollider,
    // the placed prop lists ({x, y, z, s, ry, ...} per kind: the ANCHOR, the final base y, the seeded scale and yaw) and what the slope
    // limits dropped - read-only, for the placement / collision gates (_harness) and for debugging
    propInstances: props, propStats, coverInstances: coverProps,           // (R2 / world: the rotation cover, drawn and collided after its kind's props)
    // WORLD_CARS: { enabled, wrecks, coverCars, kitCars (placed), coverWalls, removed [{set, x, z}] } + r5/cars: items (the kept cars: anchor, y, ry, tx / tz,
    // model, paint, cset), dropped (by reason), draw (cars.js stats: drawn / near / far / lod2), models (the drawn geometries per model and level), mesh (carscheck, placementcheck)
    cars: Object.assign(carsOff, { items: carItems, dropped: carDropped, solid: carSolid.length, draw: carsDraw ? carsDraw.stats : null, models: carsDraw ? carsDraw.models : null, mesh: carsDraw ? carsDraw.mesh : null }),
    lootPoints: lootAll, pois, portals,
    fencedAreas,                                                                // r5/walls: the solid fence rings (compound perimeters, paddocks, fields) and their gates
    r5Solid, fenceStats, lootClear,                                             // r5/walls round 2 (read-only, the gates): the colliders this build made solid; the fences cut / split / left out; the loot points nudged / dropped
    landmark: lookout,                                                         // LC-90: Deepwood's fire lookout { x, z, y, top } (null elsewhere)
    randomGroundPos, losBlocked,
    cullNow: () => { if (cullFn) { cullDirty = true; cullFn(); } },          // LC-89: re-cull the prop twins against W.camera now (after a camera cut)
    minimap: mm, themeColor: K.themeColor,
    terrain, water: mapWater, sky: K.sky,
    // C-PAD (Wave 6): what the ground is made of - read-only, for the gates and for debugging. `genVersion` names the world GENERATOR: 1 = the
    // Wave-5 build (analytic ground, the terrain built before any POI), 2 = baked lattice + pads + road corridors. Two clients with different
    // versions build different ground from the same seed - the squad-room handshake should compare it (net.js, lane 7C).
    genVersion: cityFallback ? cityFallback.genVersion : MAP_GEN_VERSION,       // (WAVE 7, 7A2: a Savanna built on its fallback layout says so: see prepareCity)
    fallback: cityFallback,                                                     // null, or { reason, genVersion, wanted }: the towns did not load, this is the Wave-6 Savanna
    // WAVE 7: the Savanna city as built (null on the other maps): towngen's layout (towns, compounds, links, stats), the citykit list and what it placed, the
    // decals - read-only, for the gates (citycheck, placementcheck, perf_district) and for debugging
    city: city ? { version: city.TG.VERSION, layout: city.lay, looks: city.looks, skyline: city.skyline, landmarks: city.landmarks, stats: city.stats, kit: city.kit, kitStats: city.kitStats, paintStats: city.paintStats, lights: city.lights, footprints: cityBld, roads: cityRoadLog, furniture: city.furniture || null, houseVersion: city.HG ? city.HG.VERSION : null, cover: city.cover || null, coverPieces: city.coverPieces || null } : null,
    ground: { lattice: field.lat, latN: LAT_N, pitch: LAT_PITCH, pads: field.pads.length, corridors: field.corridors, corridorSegments: field.segs.length, bakeMs, roads: roadStats, roadSections: roadLog, padLog },
    // the look to restore to when the camera surfaces (underwater overrides it)
    fogSurface: { color: K.sky, density: K.fog },
  };
}

/** D2 (Savanna trees): a coarse copy of an indexed position + normal geometry by VERTEX CLUSTERING with quadric placement (Lindstrom / Garland-Heckbert): every vertex falls in a cell
 *  of (largest bbox extent / div); each cell keeps ONE vertex, put where the planes of the faces around it meet (the quadric minimum, pulled toward the cell's centroid by a small
 *  regulariser and clamped to the cell grown by half a cell) so a round trunk keeps its girth instead of shrinking to the centroid polygon; triangles that collapse are dropped,
 *  normals are re-derived from the surviving faces. Pure function of the input (Map insertion order = vertex order). The acacia's trunk (2,360 triangles) becomes ~560 at div 24. */
function clusterSimplify(geo, div) {
  const P = geo.attributes.position, I = geo.index;
  if (!I || !P || P.itemSize !== 3) return geo;
  const n = P.count;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const cell = Math.max(x1 - x0, y1 - y0, z1 - z0) / div;
  if (!(cell > 0)) return geo;
  const key = new Map(), cid = new Int32Array(n), cx = [], cy = [], cz = [], cn = [];
  for (let i = 0; i < n; i++) {
    const ix = Math.floor((P.getX(i) - x0) / cell), iy = Math.floor((P.getY(i) - y0) / cell), iz = Math.floor((P.getZ(i) - z0) / cell), k = (ix * 512 + iy) * 512 + iz;
    let c = key.get(k);
    if (c === undefined) { c = cn.length; key.set(k, c); cx.push(0); cy.push(0); cz.push(0); cn.push(0); }
    cid[i] = c; cx[c] += P.getX(i); cy[c] += P.getY(i); cz[c] += P.getZ(i); cn[c]++;
  }
  const m = cn.length, Q = new Float64Array(m * 10);              // the 10 unique terms of a symmetric 4x4 plane quadric: aa ab ac ad bb bc bd cc cd dd
  const idx = I.array, nt = I.count / 3;
  for (let t = 0; t < nt; t++) {
    const a = idx[t * 3], b = idx[t * 3 + 1], c = idx[t * 3 + 2];
    const ax = P.getX(a), ay = P.getY(a), az = P.getZ(a);
    const ux = P.getX(b) - ax, uy = P.getY(b) - ay, uz = P.getZ(b) - az, vx = P.getX(c) - ax, vy = P.getY(c) - ay, vz = P.getZ(c) - az;
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (!(l > 1e-18)) continue;
    const w = l / 2; nx /= l; ny /= l; nz /= l;
    const d = -(nx * ax + ny * ay + nz * az), terms = [nx * nx, nx * ny, nx * nz, nx * d, ny * ny, ny * nz, ny * d, nz * nz, nz * d, d * d];
    for (const v of [a, b, c]) { const o = cid[v] * 10; for (let j = 0; j < 10; j++) Q[o + j] += w * terms[j]; }
  }
  const rx = new Float32Array(m), ry = new Float32Array(m), rz = new Float32Array(m), reg = 1e-3;
  for (let c = 0; c < m; c++) {
    const o = c * 10, mx = cx[c] / cn[c], my = cy[c] / cn[c], mz = cz[c] / cn[c], tr = Q[o] + Q[o + 4] + Q[o + 7], lam = Math.max(tr, 1e-12) * reg;
    // (A + lam I) x = -b + lam * centroid     A = [[aa ab ac] [ab bb bc] [ac bc cc]]   b = [ad bd cd]
    const A00 = Q[o] + lam, A01 = Q[o + 1], A02 = Q[o + 2], A11 = Q[o + 4] + lam, A12 = Q[o + 5], A22 = Q[o + 7] + lam;
    const r0 = -Q[o + 3] + lam * mx, r1 = -Q[o + 6] + lam * my, r2 = -Q[o + 8] + lam * mz;
    const det = A00 * (A11 * A22 - A12 * A12) - A01 * (A01 * A22 - A12 * A02) + A02 * (A01 * A12 - A11 * A02);
    let sx = mx, sy = my, sz = mz;
    if (Math.abs(det) > 1e-30) {
      sx = (r0 * (A11 * A22 - A12 * A12) - A01 * (r1 * A22 - A12 * r2) + A02 * (r1 * A12 - A11 * r2)) / det;
      sy = (A00 * (r1 * A22 - A12 * r2) - r0 * (A01 * A22 - A12 * A02) + A02 * (A01 * r2 - r1 * A02)) / det;
      sz = (A00 * (A11 * r2 - r1 * A12) - A01 * (A01 * r2 - r1 * A02) + r0 * (A01 * A12 - A11 * A02)) / det;
    }
    const lim = cell * 0.75;
    rx[c] = Math.min(mx + lim, Math.max(mx - lim, sx)); ry[c] = Math.min(my + lim, Math.max(my - lim, sy)); rz[c] = Math.min(mz + lim, Math.max(mz - lim, sz));
  }
  const tri = [], seen = new Set();
  for (let t = 0; t < nt; t++) {
    const a = cid[idx[t * 3]], b = cid[idx[t * 3 + 1]], c = cid[idx[t * 3 + 2]];
    if (a === b || b === c || a === c) continue;
    const so = [a, b, c].sort((p, q) => p - q), sk = (so[0] * m + so[1]) * m + so[2];          // (the same triangle twice is kept once)
    if (seen.has(sk)) continue;
    seen.add(sk); tri.push(a, b, c);
  }
  const pos = new Float32Array(m * 3), nor = new Float32Array(m * 3);
  for (let c = 0; c < m; c++) { pos[c * 3] = rx[c]; pos[c * 3 + 1] = ry[c]; pos[c * 3 + 2] = rz[c]; }
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t], b = tri[t + 1], c = tri[t + 2];
    const ux = pos[b * 3] - pos[a * 3], uy = pos[b * 3 + 1] - pos[a * 3 + 1], uz = pos[b * 3 + 2] - pos[a * 3 + 2], vx = pos[c * 3] - pos[a * 3], vy = pos[c * 3 + 1] - pos[a * 3 + 1], vz = pos[c * 3 + 2] - pos[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { nor[v * 3] += nx; nor[v * 3 + 1] += ny; nor[v * 3 + 2] += nz; }
  }
  for (let c = 0; c < m; c++) { const l = Math.hypot(nor[c * 3], nor[c * 3 + 1], nor[c * 3 + 2]) || 1; nor[c * 3] /= l; nor[c * 3 + 1] /= l; nor[c * 3 + 2] /= l; }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setIndex(new THREE.BufferAttribute(new Uint16Array(tri), 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

/** Wave 7b stage B: clusterSimplify for a TEXTURED mesh (the palm samples a colour atlas): the same clusters and quadric positions, but a cluster is split by the atlas swatch its vertices
 *  sample (uv quantised to 1/64), each output vertex keeping a uv of its own swatch - clusterSimplify drops the uv, and the coarse palms sampled the atlas at (0, 0): pale grey trees. */
function clusterSimplifyUV(geo, div) {
  const UV = geo.attributes.uv, base = clusterSimplify(geo, div);
  if (!UV || base === geo) return base;
  // re-derive the cluster of every source vertex exactly as clusterSimplify did (same cell, same keys, same order), then split by uv swatch
  const P = geo.attributes.position, I = geo.index.array, n = P.count;
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < n; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z; }
  const cell = Math.max(x1 - x0, y1 - y0, z1 - z0) / div, key = new Map(), cid = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = (Math.floor((P.getX(i) - x0) / cell) * 512 + Math.floor((P.getY(i) - y0) / cell)) * 512 + Math.floor((P.getZ(i) - z0) / cell); let c = key.get(k); if (c === undefined) { c = key.size; key.set(k, c); } cid[i] = c; }
  const BP = base.attributes.position.array, outV = new Map(), pos = [], uv = [], tri = [], seen = new Set();
  const vOf = (i) => { const k = cid[i] * 4194304 + Math.round(UV.getX(i) * 64) * 2048 + Math.round(UV.getY(i) * 64); let o = outV.get(k); if (o === undefined) { o = pos.length / 3; outV.set(k, o); const c = cid[i]; pos.push(BP[c * 3], BP[c * 3 + 1], BP[c * 3 + 2]); uv.push(UV.getX(i), UV.getY(i)); } return o; };
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    if (cid[a] === cid[b] || cid[b] === cid[c] || cid[a] === cid[c]) continue;
    const va = vOf(a), vb = vOf(b), vc = vOf(c), so = [va, vb, vc].sort((p, q) => p - q), sk = so.join(",");
    if (seen.has(sk)) continue;
    seen.add(sk); tri.push(va, vb, vc);
  }
  const nor = new Float32Array(pos.length);
  for (let t = 0; t < tri.length; t += 3) {
    const a = tri[t] * 3, b = tri[t + 1] * 3, c = tri[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const v of [a, b, c]) { nor[v] += nx; nor[v + 1] += ny; nor[v + 2] += nz; }
  }
  for (let v = 0; v < nor.length; v += 3) { const l = Math.hypot(nor[v], nor[v + 1], nor[v + 2]) || 1; nor[v] /= l; nor[v + 1] /= l; nor[v + 2] /= l; }
  base.dispose();
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
  out.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex(pos.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(tri), 1) : new THREE.BufferAttribute(new Uint16Array(tri), 1));
  out.computeBoundingSphere(); out.computeBoundingBox();
  return out;
}

function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return "#" + c.getHexString();
}
