#!/usr/bin/env node
/**
 * df_retarget_clips.cjs — rebuild every hero clip (walk/run/idle/attacks/hit/death/cast) from
 * the shared Mixamo source clips so they fit EACH hero's own skeleton, in place, loop-closed.
 *
 * Why (measured, _reports/CHARACTERS_2026-12-08.md):
 *   The shipped clips were the Mixamo source clips pasted onto the four hero rigs by bone name.
 *   Mixamo clip tracks are absolute LOCAL rotations authored against one skeleton's rest pose;
 *   the four hero rigs (auto-rigged from Meshy T-poses) have different rest orientations
 *   (arms 11-21 deg, feet 6-12 deg, spine up to 10 deg). On the hero rigs the walk's ankle sweep
 *   was 0.43 rig-units vs 0.88 on the source skeleton: the legs swung through HALF the stride the
 *   root motion assumed -> feet skated at ~150 % of ground speed, and the clip's baked root
 *   motion snapped the body back every loop ("skips").
 *
 * What it does (all per hero x clip):
 *   1. WORLD-SPACE retarget (same math as games/driftwake/tools/blender_retarget.py):
 *        D(n,t)  = Ws(n,t) * Rs(n)^-1        world swing away from rest (source)
 *        Wt(n,t) = D(n,t)  * Rt(n)           same swing from the hero's own rest
 *        Lt(n,t) = Wt(parent,t)^-1 * Wt(n,t) hero-local track
 *      Hips translation = hero rest + k * (source - source rest), k = hero hips height / source.
 *   2. Root motion stripped (hips X/Z held) except death/dodge; the travel that was removed is
 *      the clip's planted-foot ground speed -> assets/chars/meshy/gait.json (per hero, rig u/s).
 *   3. walk/run/idle loops closed (last key == first key; error ramped over the cycle).
 *   4. Tracks for bones the hero rig does not have (knight/sorceress lack some finger bones) are
 *      dropped so the mixer never warns about missing nodes.
 *
 *   node tools/df_retarget_clips.cjs --src <pristine meshy dir> --dst assets/chars/meshy [--heroes a,b]
 * Needs the global @gltf-transform packages (npm i -g @gltf-transform/cli).
 */
const fs = require("fs");
const path = require("path");
const arg = (k, d) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const GT = arg("gt", path.join(process.env.APPDATA || "", "npm/node_modules/@gltf-transform/cli/node_modules/"));
const { NodeIO } = require(GT + "@gltf-transform/core");
const { ALL_EXTENSIONS } = require(GT + "@gltf-transform/extensions");
const draco3d = require(GT + "draco3dgltf");

const SRC = arg("src"), DST = arg("dst");
if (!SRC || !DST) { console.error("usage: --src <pristine meshy dir> --dst <assets/chars/meshy>"); process.exit(1); }
const HEROES = (arg("heroes", "knight,barbarian,sorceress,rogue")).split(",");
const LOOPS = new Set(["idle", "walk_arm", "run_arm"]);
const KEEP_ROOT = new Set(["death", "dodge"]);
const GAIT = new Set(["walk_arm", "run_arm"]);

// ---- quaternion math (x,y,z,w) ----
const qmul = (a, b) => [a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0], a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const qinv = (a) => [-a[0], -a[1], -a[2], a[3]];
const qnorm = (a) => { const l = Math.hypot(a[0], a[1], a[2], a[3]) || 1; return [a[0] / l, a[1] / l, a[2] / l, a[3] / l]; };
function qpow(q, t) {
  if (q[3] < 0) q = q.map((v) => -v);
  const s = Math.hypot(q[0], q[1], q[2]); if (s < 1e-9) return [0, 0, 0, 1];
  const ang = 2 * Math.atan2(s, q[3]) * t, k = Math.sin(ang / 2) / s;
  return [q[0] * k, q[1] * k, q[2] * k, Math.cos(ang / 2)];
}
const qdot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];

/** name -> {parent, rot, trans} from a glTF doc (nodes only; scale ignored: uniform scales do not change rotations). */
function skeletonOf(doc) {
  const m = {};
  for (const n of doc.getRoot().listNodes()) {
    const p = n.getParentNode();
    m[n.getName()] = { parent: p ? p.getName() : null, rot: [...n.getRotation()], trans: [...n.getTranslation()] };
  }
  return m;
}
/** world rotation of `name` using `locals` (name -> quat) falling back to rest. */
function worldRot(sk, name, locals, cache) {
  if (cache[name]) return cache[name];
  const s = sk[name]; const l = locals[name] || s.rot;
  const w = s.parent && sk[s.parent] ? qmul(worldRot(sk, s.parent, locals, cache), l) : l;
  cache[name] = w; return w;
}

(async () => {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ "draco3d.decoder": await draco3d.createDecoderModule(), "draco3d.encoder": await draco3d.createEncoderModule() });
  const files = fs.readdirSync(path.join(SRC, "barbarian")).filter((f) => /^(anim_.*|walk_arm|run_arm)\.glb$/.test(f));
  const gaitAll = {};
  let total = 0;
  for (const hero of HEROES) {
    const baseDoc = await io.read(path.join(DST, hero, "base.glb"));
    const tsk = skeletonOf(baseDoc);
    gaitAll[hero] = {};
    for (const f of files) {
      const name = f.replace(/^anim_/, "").replace(/\.glb$/, "");
      const doc = await io.read(path.join(SRC, "barbarian", f));       // the shared source clip (identical across heroes)
      const ssk = skeletonOf(doc);
      const anim = doc.getRoot().listAnimations()[0];
      // collect channels per bone
      const rotCh = {}, trCh = {}; let N = 0, T = 0, times = null;
      for (const ch of anim.listChannels()) {
        const nm = ch.getTargetNode().getName(), p = ch.getTargetPath(), tt = ch.getSampler().getInput().getArray();
        if (!times) times = tt; N = tt.length; T = Math.max(T, tt[tt.length - 1]);
        if (p === "rotation") rotCh[nm] = ch; else if (p === "translation") trCh[nm] = ch;
      }
      const hipsName = "mixamorig:Hips";
      const k = tsk[hipsName].trans[1] / ssk[hipsName].trans[1];
      // source animated local rotations per frame
      const newRot = {}; for (const nm of Object.keys(rotCh)) newRot[nm] = new Float32Array(N * 4);
      const order = Object.keys(ssk);                                    // parents are listed before children in these files; enforce anyway
      const depth = (sk, n) => { let d = 0; while (sk[n] && sk[n].parent) { n = sk[n].parent; d++; } return d; };
      order.sort((a, b) => depth(ssk, a) - depth(ssk, b));
      for (let i = 0; i < N; i++) {
        const sLoc = {}; for (const nm of Object.keys(rotCh)) { const A = rotCh[nm].getSampler().getOutput().getArray(); sLoc[nm] = [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], A[i * 4 + 3]]; }
        const sCache = {}, restS = {}, tLoc = {}, tCache = {};
        const restSLocals = {}, restTLocals = {};
        for (const nm of order) {
          if (!tsk[nm]) continue;
          const Ws = worldRot(ssk, nm, sLoc, sCache), Rs = worldRot(ssk, nm, restSLocals, restS.c || (restS.c = {}));
          const D = qmul(Ws, qinv(Rs));
          const Rt = worldRot(tsk, nm, restTLocals, restTLocals.__c || (restTLocals.__c = {}));
          const Wt = qnorm(qmul(D, Rt));
          const par = tsk[nm].parent;
          let Lt;
          if (par && tsk[par]) {
            // parent's animated world rotation: if parent is a retargeted bone use it, else its rest world
            const Wp = tCache[par] || worldRot(tsk, par, restTLocals, restTLocals.__c);
            Lt = qnorm(qmul(qinv(Wp), Wt));
          } else Lt = qnorm(qmul(qinv(worldRot(tsk, par || nm, restTLocals, restTLocals.__c)), Wt));
          tCache[nm] = Wt; tLoc[nm] = Lt;
        }
        for (const nm of Object.keys(rotCh)) {
          let q = tLoc[nm];
          if (!q) continue;
          if (i > 0) { const o = newRot[nm]; const pr = [o[(i - 1) * 4], o[(i - 1) * 4 + 1], o[(i - 1) * 4 + 2], o[(i - 1) * 4 + 3]]; if (qdot(q, pr) < 0) q = q.map((v) => -v); }
          newRot[nm].set(q, i * 4);
        }
      }
      // write rotations; drop channels for bones the hero does not have
      for (const nm of Object.keys(rotCh)) {
        const ch = rotCh[nm];
        if (!tsk[nm]) { anim.removeChannel(ch); continue; }
        ch.getSampler().getOutput().setArray(newRot[nm]);
      }
      // translations: hips scaled by k about rest; other translation tracks dropped if hero lacks the bone
      let travel = [0, 0];
      for (const nm of Object.keys(trCh)) {
        const ch = trCh[nm];
        if (!tsk[nm]) { anim.removeChannel(ch); continue; }
        const out = ch.getSampler().getOutput(), A = out.getArray().slice();
        const sr = ssk[nm].trans, tr = tsk[nm].trans;
        const kk = nm === hipsName ? k : 1;
        for (let i = 0; i < N; i++) for (let a = 0; a < 3; a++) A[i * 3 + a] = tr[a] + kk * (A[i * 3 + a] - sr[a]);
        if (nm === hipsName) {
          const first = [A[0], A[1], A[2]], last = [A[(N - 1) * 3], A[(N - 1) * 3 + 1], A[(N - 1) * 3 + 2]];
          travel = [last[0] - first[0], last[2] - first[2]];
          if (!KEEP_ROOT.has(name)) for (let i = 0; i < N; i++) { A[i * 3] = first[0]; A[i * 3 + 2] = first[2]; }
        }
        if (LOOPS.has(name)) { const cur = [A[(N - 1) * 3], A[(N - 1) * 3 + 1], A[(N - 1) * 3 + 2]], f0 = [A[0], A[1], A[2]]; for (let i = 0; i < N; i++) { const w = times[i] / T; for (let a = 0; a < 3; a++) A[i * 3 + a] -= (cur[a] - f0[a]) * w; } }
        out.setArray(A);
      }
      // loop closure on rotations
      if (LOOPS.has(name)) {
        for (const nm of Object.keys(rotCh)) {
          if (!tsk[nm]) continue;
          const A = newRot[nm];
          const q0 = [A[0], A[1], A[2], A[3]], qN = [A[(N - 1) * 4], A[(N - 1) * 4 + 1], A[(N - 1) * 4 + 2], A[(N - 1) * 4 + 3]];
          const err = qnorm(qmul(q0, qinv(qN)));
          for (let i = 0; i < N; i++) {
            let q = qnorm(qmul(qpow(err, times[i] / T), [A[i * 4], A[i * 4 + 1], A[i * 4 + 2], A[i * 4 + 3]]));
            if (i > 0) { const pr = [A[(i - 1) * 4], A[(i - 1) * 4 + 1], A[(i - 1) * 4 + 2], A[(i - 1) * 4 + 3]]; if (qdot(q, pr) < 0) q = q.map((v) => -v); }
            A[i * 4] = q[0]; A[i * 4 + 1] = q[1]; A[i * 4 + 2] = q[2]; A[i * 4 + 3] = q[3];
          }
          rotCh[nm].getSampler().getOutput().setArray(A);
        }
      }
      if (GAIT.has(name)) gaitAll[hero][name === "walk_arm" ? "walk" : "run"] = { dur: +T.toFixed(4), travelZ: +travel[1].toFixed(4), travelX: +travel[0].toFixed(4), speed: +(Math.hypot(travel[0], travel[1]) / T).toFixed(4) };
      fs.mkdirSync(path.join(DST, hero), { recursive: true });
      await io.write(path.join(DST, hero, f), doc);
      total++;
    }
    console.log(hero, "done", JSON.stringify(gaitAll[hero]));
  }
  const gp = path.join(DST, "gait.json");
  let prev = {}; try { prev = JSON.parse(fs.readFileSync(gp, "utf8")); } catch (e) {}
  const heroes = { ...(prev.heroes || {}), ...gaitAll };
  fs.writeFileSync(gp, JSON.stringify({ note: "planted-foot ground speed of the in-place walk/run clips per hero, in the hero's rig units/s (multiply by the actor's obj.scale.x for world u/s). Generated by tools/df_retarget_clips.cjs from the root motion it strips; the in-engine foot-slip test (tools/char_lab_run.py) verifies it.", heroes }, null, 1));
  console.log("clips written:", total);
})();
