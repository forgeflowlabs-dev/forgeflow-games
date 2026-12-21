// flickercheck_node.mjs (W10 flicker, owner 2026-12-21 "some textures in houses FLICKERS - like overlay is broken"; gate 'w10_flicker' - Node half, read-only).
// Builds each map with the game code at --root (the working copy, a git export or a planted scratch copy) through world_env on a desktop tier and collects
// every drawn triangle of the house / structure meshes in WORLD space (plain meshes by matrixWorld; BatchedMeshes per active instance: its matrix x its
// geometry range). Two triangles z-fight when they face the same way, lie in one plane and their areas overlap: the depth test cannot order them.
//   pairs: same quantised normal (1e-3), |d1 - d2| <= --gap (2 cm), projected overlap > --mina m2, not the same colour + surface code + material in ONE plane
//   (an invisible overlap); binned by the plane gap: < 0.1 mm (EXACT: flickers at every distance), 0.1-1, 1-3, 3-6, 6-10, 10-20 mm
//   house: a triangle whose centroid lies in a housegen house's aabb (+0.3 m) of the map (map.houses) - the owner's "houses"; the rest is the town structures
//   node _harness/flickercheck_node.mjs --root <game> --maps isla_viva,ashgrid,deepwood --seed 7 --tier medium --out x.json
import fs from "node:fs"; import path from "node:path"; import { pathToFileURL, fileURLToPath } from "node:url";
const argv = process.argv.slice(2), arg = (k, d) => { const i = argv.indexOf("--" + k); return i >= 0 ? argv[i + 1] : d; };
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(arg("root", path.resolve(HERE, "..")));
const MAPS = arg("maps", "isla_viva,ashgrid,deepwood").split(","), TIER = arg("tier", "medium"), SEED = +arg("seed", "7"), TOUCH = argv.includes("--touch");
const GAP = +arg("gap", "0.02"), MINA = +arg("mina", "0.0001"), NAMERX = /^(houses:|structures:)/;
const { makeEnv } = await import(pathToFileURL(path.join(HERE, "world_env.mjs")).href);
const E = await makeEnv({ root: ROOT, vendor: arg("vendor", null) });
const { buildMap } = await E.importMaps();
const BINS = ["0-0.1mm", "0.1-1mm", "1-3mm", "3-6mm", "6-10mm", "10-20mm"];
const binOf = (g) => (g < 1e-4 ? 0 : g < 1e-3 ? 1 : g < 3e-3 ? 2 : g < 6e-3 ? 3 : g < 1e-2 ? 4 : 5);
const area2 = (P) => { let s = 0; for (let i = 0; i < P.length; i++) { const a = P[i], b = P[(i + 1) % P.length]; s += a[0] * b[1] - b[0] * a[1]; } return s / 2; };
function clip(S, Cp) {
  let o = S;
  for (let i = 0; i < Cp.length && o.length; i++) {
    const A = Cp[i], B = Cp[(i + 1) % Cp.length], inp = o, side = (p) => (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]); o = [];
    for (let j = 0; j < inp.length; j++) {
      const P = inp[j], Q = inp[(j + 1) % inp.length], sp = side(P), sq = side(Q);
      if (sp >= 0) o.push(P);
      if ((sp >= 0) !== (sq >= 0)) { const t = sp / (sp - sq); o.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
    }
  }
  return o;
}
const out = { root: ROOT, tier: TIER, touch: TOUCH, seed: SEED, gap: GAP, mina: MINA, bins: BINS, maps: {} };
for (const MAP of MAPS) {
  const t0 = Date.now();
  const W = E.makeW(SEED); W.settings = Object.assign({}, W.settings, { graphics: TIER }); if (TOUCH) W._gfx = Object.assign({}, W._gfx || {}, { touch: true });   // (a phone: medium + touch)
  const added = []; const sc = W.scene; const a0 = sc.add; sc.add = function (...o) { added.push(...o); return a0 ? a0.apply(this, o) : undefined; };
  const M = await buildMap(W, MAP);
  const HS = (M && M.houses) || [];
  const all = [], seen = new Set(); const walk = (o) => { if (!o || seen.has(o)) return; seen.add(o); all.push(o); for (const c of o.children || []) walk(c); };
  for (const o of added) walk(o); for (const g of Object.values(W._groups || {})) walk(g);
  const meshes = all.filter((o) => o.isMesh && o.geometry && NAMERX.test(o.name || ""));
  const jobs = [];
  for (const o of meshes) {
    o.updateMatrixWorld(true);
    if (!o.isBatchedMesh) { jobs.push({ o, m: o.matrixWorld.elements, ranges: null }); continue; }
    const info = o._instanceInfo || o._drawInfo || [], M4 = new (o.matrixWorld.constructor)();
    for (let i = 0; i < info.length; i++) {
      if (!info[i] || info[i].active === false) continue;            // (a hidden-by-distance instance is still a drawn surface when the player is near)
      const gid = o.getGeometryIdAt(i); o.getMatrixAt(i, M4);
      const r = o.getGeometryRangeAt(gid), idx = !!o.geometry.index;
      jobs.push({ o, m: o.matrixWorld.clone().multiply(M4).elements, ranges: [{ start: idx ? r.indexStart : r.vertexStart, count: idx ? r.indexCount : r.vertexCount, materialIndex: 0 }] });
    }
  }
  const T = [];
  for (const J of jobs) {
    const o = J.o, g = o.geometry, P = g.attributes.position, Cc = g.attributes.color, TK = g.attributes.tki, I = g.index, m = J.m;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const groups = J.ranges || (g.groups && g.groups.length ? g.groups : null) || [{ start: 0, count: I ? I.count : P.count, materialIndex: 0 }];
    for (const gr of groups) {
      const mat = mats[gr.materialIndex || 0]; if (!mat || mat.visible === false) continue;
      const mk = o.name.replace(/@.*$/, "") + "/" + (mat.name || mat.type) + (mat.polygonOffset ? "|po" + mat.polygonOffsetUnits : "");
      for (let k = gr.start; k + 2 < gr.start + Math.min(gr.count, (I ? I.count : P.count) - gr.start); k += 3) {
        const ids = [I ? I.getX(k) : k, I ? I.getX(k + 1) : k + 1, I ? I.getX(k + 2) : k + 2];
        const V = ids.map((i) => { const x = P.getX(i), y = P.getY(i), z = P.getZ(i); return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]]; });
        const e1 = [V[1][0] - V[0][0], V[1][1] - V[0][1], V[1][2] - V[0][2]], e2 = [V[2][0] - V[0][0], V[2][1] - V[0][1], V[2][2] - V[0][2]];
        const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(c[0], c[1], c[2]);
        if (L < 1e-8) continue;
        const n = [c[0] / L, c[1] / L, c[2] / L];
        const col = (Cc ? [Cc.getX(ids[0]), Cc.getY(ids[0]), Cc.getZ(ids[0])].map((v) => Math.round(v * 255)).join(",") : "-") + (TK ? "#" + TK.getX(ids[0]) : "");
        T.push({ n, d: n[0] * V[0][0] + n[1] * V[0][1] + n[2] * V[0][2], V, mk, col });
      }
    }
  }
  const inHouse = (t) => {
    const c = [0, 1, 2].map((k) => (t.V[0][k] + t.V[1][k] + t.V[2][k]) / 3);
    for (const H of HS) { const A = H.aabb; if (c[0] >= A.min[0] - 0.3 && c[0] <= A.max[0] + 0.3 && c[2] >= A.min[2] - 0.3 && c[2] <= A.max[2] + 0.3 && c[1] >= A.min[1] - 0.3 && c[1] <= A.max[1] + 0.5) return H.id; }
    return null;
  };
  const nk = (n) => Math.round(n[0] * 1000) + "," + Math.round(n[1] * 1000) + "," + Math.round(n[2] * 1000);
  const B = new Map();
  T.forEach((t, i) => { const k = nk(t.n) + "|" + Math.floor(t.d / GAP); let a = B.get(k); if (!a) B.set(k, (a = [])); a.push(i); });
  const proj = (t) => { const n = t.n, ax = Math.abs(n[0]) > Math.abs(n[1]) ? (Math.abs(n[0]) > Math.abs(n[2]) ? 0 : 2) : (Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2), u = (ax + 1) % 3, v = (ax + 2) % 3; let Q = t.V.map((p) => [p[u], p[v]]); if (area2(Q) < 0) Q = Q.reverse(); return Q; };
  const res = { houses: HS.length, tris: T.length, meshes: meshes.length, house: BINS.map(() => 0), other: BINS.map(() => 0), houseKinds: {}, otherKinds: {}, houseEx: [], otherEx: [] };
  for (const [k, arr] of B) {
    const [nks, bi] = k.split("|"), nb = B.get(nks + "|" + (+bi + 1)) || [], cand = arr.concat(nb), isA = new Set(arr);
    if (cand.length < 2) continue;
    const G = new Map(), PR = cand.map((i) => proj(T[i]));
    cand.forEach((i, ci) => { const Q = PR[ci]; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of Q) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); }
      for (let gx = Math.floor(x0); gx <= Math.floor(x1); gx++) for (let gy = Math.floor(y0); gy <= Math.floor(y1); gy++) { const kk = gx + "," + gy; let a = G.get(kk); if (!a) G.set(kk, (a = [])); a.push(ci); } });
    const done = new Set();
    for (const lst of G.values()) for (let a = 0; a < lst.length; a++) for (let b = a + 1; b < lst.length; b++) {
      const ca = lst[a], cb = lst[b], ia = cand[ca], ib = cand[cb];
      if (!isA.has(ia) && !isA.has(ib)) continue;
      const pk = ia < ib ? ia * 4294967296 + ib : ib * 4294967296 + ia; if (done.has(pk)) continue; done.add(pk);
      const A = T[ia], Bt = T[ib], gap = Math.abs(A.d - Bt.d); if (gap > GAP) continue;
      if (A.col === Bt.col && A.mk === Bt.mk && gap < 1e-4) continue;
      const ar = Math.abs(area2(clip(PR[ca], PR[cb]))); if (ar < MINA) continue;
      const hb = binOf(gap), hid = inHouse(A) || inHouse(Bt), side = hid ? "house" : "other";
      res[side][hb]++;
      if (hb === 0) {
        const kind = [A.mk, Bt.mk].sort().join(" ~ "); res[side + "Kinds"][kind] = (res[side + "Kinds"][kind] || 0) + 1;
        if (res[side + "Ex"].length < 12) res[side + "Ex"].push({ house: hid, area: +ar.toFixed(4), n: A.n.map((v) => +v.toFixed(3)), a: [A.mk, A.col, A.V[0].map((v) => +v.toFixed(3))], b: [Bt.mk, Bt.col, Bt.V[0].map((v) => +v.toFixed(3))] });
      }
    }
  }
  res.ms = Date.now() - t0;
  out.maps[MAP] = res;
  console.error("flickercheck_node " + MAP + ": " + HS.length + " houses, " + T.length + " triangles, house pairs " + JSON.stringify(res.house) + ", other " + JSON.stringify(res.other) + " (" + res.ms + " ms)");
}
fs.writeFileSync(arg("out"), JSON.stringify(out));
