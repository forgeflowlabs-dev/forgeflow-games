// tools/cast/author_qc.mjs — measure and LOOK AT the authored clips (author_clips2.py) on real bodies in
// the cast bench (viewer.html, real Chrome, the game's three.js r172). Lane "authored-clips".
//
//   node tools/rig/launch.mjs authored --port=9777 --size=1280x800 --force_high_performance_gpu
//   node tools/cast/author_qc.mjs [clip ...] [--bodies=murmillo,secutor,retiarius] [--port=9777] [--sheets=all|first|none]
//   node tools/rig/close.mjs --port=9777
//
// Per clip and body: ground fit (constant lift from the class guard idle, as fitGround / proof.json),
// then at 60 Hz with root motion applied: weapon tip path (tip = grip + L along the fist's blade axis:
// gladius 0.8 m, hasta 2.0 m reverse grip, trident 1.8 m), bearing at the contact tick, planted-foot
// slide and sole band, joint steps between 30 fps frames, first/last pose vs the guard idle frame 0.
// Results -> tools/cast/_work/authored/qc_<clip>.json (+ a summary in tools/cast/authored_qc.json);
// contact sheets (8 frames, side + fight camera, gear on) -> tools/cast/qc/authored_<clip>[__<body>].jpg.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { page, sleep } from "../rig/cdp.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (k, d = null) => { const a = argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.split("=")[1] : (argv.includes(`--${k}`) ? true : d); };
const port = +flag("port", 9777);
const BASE = "http://localhost:8788/games/colosseum/tools/cast/viewer.html";
const AUTHJ = JSON.parse(fs.readFileSync(path.join(HERE, "../../assets/cast/clips/authored.json"), "utf8"));
const AUTH = AUTHJ.clips, XMOUNT = AUTHJ.xbot_weapon_mount || {};
const mountMode = flag("mount", "body");        // body = viewer.js per-body knuckle rule; xbot = the authoring frame
const WORK = path.join(HERE, "_work", "authored");
const QC = path.join(HERE, "qc");
const SUMMARY = path.join(HERE, "authored_qc.json");
fs.mkdirSync(WORK, { recursive: true }); fs.mkdirSync(QC, { recursive: true });

// what each clip is shown / measured with
const KIT = {
  thrust_1h_shield: { weapon: "gladius", guard: "ss_guard_idle", tip: [0.8, 1] },
  step_left: { weapon: "gladius", guard: "ss_guard_idle", views: ["front", "fight"] }, step_right: { weapon: "gladius", guard: "ss_guard_idle", views: ["front", "fight"] },
  step_back: { weapon: "gladius", guard: "ss_guard_idle", views: ["side", "fight"] }, step_in: { weapon: "gladius", guard: "ss_guard_idle", views: ["side", "fight"] },
  parry_beat: { weapon: "gladius", guard: "ss_guard_idle", tip: [0.8, 1] },
  shield_punch: { weapon: "gladius", guard: "ss_guard_idle" },
  thrust_spear_overhand: { weapon: "hasta", guard: "ss_guard_idle", tip: [2.0, 1], shield: "parmula" },
  thrust_2h_polearm: { weapon: "trident", guard: "guard_2h_polearm", tip: [1.8, 1], shield: "none" },
  guard_2h_polearm: { weapon: "trident", guard: "guard_2h_polearm", tip: [1.8, 1], shield: "none" },
  step_left_2h: { weapon: "trident", guard: "guard_2h_polearm", shield: "none", views: ["front", "fight"] }, step_right_2h: { weapon: "trident", guard: "guard_2h_polearm", shield: "none", views: ["front", "fight"] },
  step_back_2h: { weapon: "trident", guard: "guard_2h_polearm", shield: "none", views: ["side", "fight"] }, step_in_2h: { weapon: "trident", guard: "guard_2h_polearm", shield: "none", views: ["side", "fight"] },
  step_left_1h: { weapon: "gladius", guard: "ax_guard_idle", shield: "none", views: ["front", "fight"] }, step_right_1h: { weapon: "gladius", guard: "ax_guard_idle", shield: "none", views: ["front", "fight"] },
  step_back_1h: { weapon: "gladius", guard: "ax_guard_idle", shield: "none", views: ["side", "fight"] }, step_in_1h: { weapon: "gladius", guard: "ax_guard_idle", shield: "none", views: ["side", "fight"] },
  yield_kneel: { weapon: "gladius", guard: "ss_guard_idle" }, victory_salute: { weapon: "gladius", guard: "ss_guard_idle", tip: [0.8, 1] },
  finisher_stab_down: { weapon: "gladius", guard: "ss_guard_idle", tip: [0.8, 1] },
};
const SHIELD = { murmillo: "scutum", secutor: "scutum", provocator: "scutum", thraex: "parmula", hoplomachus: "parmula", eques: "parmula" };

const HELPER = String.raw`
window.__AQ = (() => {
  const C = __CAST__, S = C.S, THREE = C.THREE, V = THREE.Vector3;
  const mount = () => S.body.getObjectByName("sword_mount");
  function weapon(kind) {
    const m = mount(); if (!m) return false;
    const old = m.getObjectByName("aq_weapon"); if (old) m.remove(old);
    m.children.forEach((c) => { c.visible = kind === "gladius"; });
    if (kind === "gladius" || kind === "none") return true;
    const g = new THREE.Group(); g.name = "aq_weapon";
    const wood = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 0.8 });
    const iron = new THREE.MeshStandardMaterial({ color: 0xc2c6cc, metalness: 0.6, roughness: 0.35 });
    const tipL = kind === "hasta" ? 2.0 : 1.8, butt = kind === "hasta" ? 0.42 : 0.75, head = kind === "hasta" ? 0.30 : 0.26;
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, tipL - head + butt, 10), wood);
    shaft.position.y = (tipL - head - butt) / 2; g.add(shaft);
    if (kind === "hasta") {
      const h = new THREE.Mesh(new THREE.ConeGeometry(0.035, head, 10), iron); h.position.y = tipL - head / 2; g.add(h);
    } else {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.025, 0.025), iron); bar.position.y = tipL - head; g.add(bar);
      for (const dx of [-0.07, 0, 0.07]) { const p = new THREE.Mesh(new THREE.ConeGeometry(0.012, head, 6), iron); p.position.set(dx, tipL - head / 2, 0); g.add(p); }
    }
    g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    m.add(g); return true;
  }
  function xbotMount(mt) {     // re-seat the weapon holder on the frame the clips were authored in (authored.json xbot_weapon_mount)
    const m = mount(); if (!m || !mt) return false;
    m.position.fromArray(mt.pos).multiplyScalar(S.hipsScale); m.quaternion.fromArray(mt.quat_xyzw); m.scale.set(1, 1, 1);
    m.updateMatrixWorld(true); return true;
  }
  function tip(len, sign) { const m = mount(); m.updateWorldMatrix(true, false); return new V(0, len * sign, 0).applyMatrix4(m.matrixWorld); }
  function shaftDist(p) {      // distance of p from the weapon's long axis (grip origin, +Y)
    const m = mount(); m.updateWorldMatrix(true, false);
    const o = new V().setFromMatrixPosition(m.matrixWorld), y = new V(0, 1, 0).transformDirection(m.matrixWorld);
    const d = p.clone().sub(o); return d.sub(y.multiplyScalar(d.dot(y))).length();
  }
  function leftGrip() {
    const h = S.bones.get("mixamorigLeftHand").getWorldPosition(new V());
    const m = S.bones.get("mixamorigLeftHandMiddle1") || S.bones.get("mixamorigLeftHandIndex1");
    const f = m ? m.getWorldPosition(new V()) : h.clone();
    return h.add(f).multiplyScalar(0.5);
  }
  function soles() {
    const fv = S.footVerts, p = new V(), out = {};
    for (const s of ["L", "R"]) { let lo = Infinity; for (const v of fv[s]) { S.mesh.getVertexPosition(v, p); p.applyMatrix4(S.mesh.matrixWorld); if (p.y < lo) lo = p.y; } out[s] = lo; }
    return out;
  }
  const ang = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180 / Math.PI;
  async function measure(clip, o) {
    const hz = 60, bones = S.mesh.skeleton.bones, hipsB = S.bones.get("mixamorigHips");
    await C.play(o.guard, { fade: 0, loop: true }); C.setTime(0); S.body.updateMatrixWorld(true);
    const gq = bones.map((b) => b.quaternion.clone());
    const hp = hipsB.getWorldPosition(new V());
    const gRel = bones.map((b) => b.getWorldPosition(new V()).sub(hp));
    await C.play(clip, { fade: 0, loop: false });
    const rec = S.rec, dur = rec.seconds, N = Math.round(dur * hz), fighter = S.body.parent;
    const smp = [];
    let prevQ = null, maxStep = 0, maxStepAt = null;
    for (let k = 0; k <= N; k++) {
      const t = Math.min(dur, k / hz);
      C.setTime(t); fighter.updateMatrixWorld(true);       // the fighter (root motion) first, then the body
      const r = { t };
      if (o.tip) { const w = tip(o.tip[0], o.tip[1]); r.tipW = w.toArray(); r.tipL = fighter.worldToLocal(w.clone()).toArray(); }
      r.root = [fighter.position.x, fighter.position.z];
      r.toeL = S.bones.get("mixamorigLeftToeBase").getWorldPosition(new V()).toArray();
      r.toeR = S.bones.get("mixamorigRightToeBase").getWorldPosition(new V()).toArray();
      r.sole = soles();
      r.hipsY = hipsB.getWorldPosition(new V()).y;
      if (o.twoHand) {
        r.leftOff = shaftDist(leftGrip());
        // a two-point attach (shaft from the right grip THROUGH the left grip), as a runtime would do
        // for a two-handed weapon: its angle off the one-hand mount axis, and its tip
        const m = mount(); m.updateWorldMatrix(true, false);
        const o0 = new V().setFromMatrixPosition(m.matrixWorld), y0 = new V(0, 1, 0).transformDirection(m.matrixWorld);
        const d2 = leftGrip().sub(o0).normalize();
        r.twoPtDeg = Math.acos(Math.max(-1, Math.min(1, d2.dot(y0)))) * 180 / Math.PI;
        const tp = o0.clone().addScaledVector(d2, o.tip[0]); r.tip2W = tp.toArray(); r.tip2L = fighter.worldToLocal(tp.clone()).toArray();
      }
      if (k % (hz / 30) === 0) {
        const q = bones.map((b) => b.quaternion.clone());
        if (prevQ) q.forEach((qq, i) => { const a = ang(qq, prevQ[i]); if (a > maxStep) { maxStep = a; maxStepAt = [t, bones[i].name]; } });
        prevQ = q;
        if (k === 0 || k === N) {
          const hp2 = hipsB.getWorldPosition(new V());
          r.poseDeg = Math.max(...q.map((qq, i) => ang(qq, gq[i])));
          r.poseM = Math.max(...bones.map((b, i) => b.getWorldPosition(new V()).sub(hp2).distanceTo(gRel[i])));
        }
      }
      smp.push(r);
    }
    return { rec: { seconds: dur, strike: rec.strike, foot_plants: rec.foot_plants, root_motion: rec.root_motion && { total_m: rec.root_motion.total_m, peak_m: rec.root_motion.peak_m } },
      lift: S.lift, hipsScale: S.hipsScale, maxStep, maxStepAt, smp, errors: C.errors.slice() };
  }
  // own renderer + camera for the sheets: the bench camera re-aims on the fighter every render, which
  // hides ground travel. These cameras stay FIXED over the clip (aimed at the middle of its travel).
  let R2 = null;
  function rig2(cw, ch) {
    if (!R2) {
      const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
      r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap;
      r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping;
      R2 = { r, cam: new THREE.PerspectiveCamera(52, cw / ch, 0.05, 200) };
    }
    R2.r.setSize(cw * 2, ch * 2, false); R2.cam.aspect = cw / ch; R2.cam.updateProjectionMatrix();
    return R2;
  }
  function aim(view, mid, span, H) {
    // his frame: fwd +Z, left +X. side = from his right; front = from ahead; fight = the bout camera
    // (5.6 m ahead, 3.3 m to his right, 2.9 m up, looking at 1.15 m); back = from behind-right (player view)
    const cam = R2.cam, look = new V(mid.x, H * 0.5, mid.z), k = Math.max(1, span / 2.2);
    if (view === "side") cam.position.set(mid.x - 1.75 * H * k, H * 0.6, mid.z);
    else if (view === "front") cam.position.set(mid.x - 0.25 * H, H * 0.62, mid.z + 1.75 * H * k);
    else if (view === "back") { cam.position.set(mid.x - 1.1, 2.1, mid.z - 3.4 * k); look.set(mid.x, 1.1, mid.z + 0.8); }
    else { cam.position.set(mid.x - 3.3 * k, 2.9, mid.z + 5.6 * k); look.set(mid.x, 1.15, mid.z); }
    cam.lookAt(look);
  }
  async function sheet(clip, times, label, o) {
    const cols = 4, cw = 192, ch = 150;
    await C.play(clip, { fade: 0, loop: false }); C.pause(true);
    const views = o.views || ["side", "fight"];
    const { r } = rig2(cw, ch), gl = r.domElement, scene = S.body.parent.parent, fighter = S.body.parent;
    // the middle of the clip's ground travel (fighter positions at the first and last frame)
    C.setTime(0); const p0 = fighter.position.clone(); C.setTime(S.rec.seconds); const p1 = fighter.position.clone();
    const mid = p0.clone().lerp(p1, 0.5), span = p0.distanceTo(p1) + 1.6, H = S.bodies.bodies[S.slug].mesh_top_m;
    const rowsPer = Math.ceil(times.length / cols);
    const out = document.createElement("canvas"); out.width = cols * cw; out.height = 18 + rowsPer * views.length * ch;
    const ctx = out.getContext("2d"); ctx.fillStyle = "#f3f0ea"; ctx.fillRect(0, 0, out.width, out.height);
    ctx.fillStyle = "#000"; ctx.font = "12px Arial"; ctx.fillText(label, 4, 13);
    views.forEach((v, vi) => {
      times.forEach((t, i) => {
        C.setTime(t); fighter.updateMatrixWorld(true); aim(v, mid, span, H); r.render(scene, R2.cam);
        const x = (i % cols) * cw, y = 18 + (vi * rowsPer + Math.floor(i / cols)) * ch;
        ctx.drawImage(gl, 0, 0, gl.width, gl.height, x, y, cw, ch);
        ctx.strokeStyle = "#999"; ctx.strokeRect(x + 0.5, y + 0.5, cw - 1, ch - 1);
        ctx.fillStyle = "rgba(255,255,255,.75)"; ctx.fillRect(x + 1, y + 1, 92, 14);
        ctx.fillStyle = "#000"; ctx.fillText(v + " " + t.toFixed(2) + "s" + (o.mark && Math.abs(t - o.mark) < 1e-6 ? " HIT" : ""), x + 3, y + 12);
      });
    });
    return out.toDataURL("image/jpeg", 0.86);
  }
  return { weapon, measure, sheet, xbotMount };
})();
true`;

async function open(p) {
  const cons = [], exc = [];
  p.on("Runtime.consoleAPICalled", (e) => { if (e.type === "error") cons.push(e.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 300)); });
  p.on("Runtime.exceptionThrown", (e) => exc.push((e.exceptionDetails.exception && e.exceptionDetails.exception.description || e.exceptionDetails.text).slice(0, 300)));
  await p.send("Runtime.enable"); await p.send("Page.enable");
  await p.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
  await p.send("Page.navigate", { url: BASE + "?clean=1&pause=1&t=" + Date.now() });
  for (let i = 0; i < 160; i++) {
    await sleep(250);
    try { if (await p.eval("window.__CAST__ ? window.__CAST__.ready.then(() => true) : false")) break; } catch (e) { /* loading */ }
  }
  await p.eval(HELPER);
  return { cons, exc };
}

// ---------------------------------------------------------------- analysis (node side)
const r3 = (v) => +(+v).toFixed(3);
const deg = (r) => r * 180 / Math.PI;
function analyse(clip, m, kit) {
  const s = m.smp, st = m.rec.strike, out = { lift_m: r3(m.lift), hips_scale: r3(m.hipsScale), max_joint_step_deg: +m.maxStep.toFixed(1), max_joint_step_at: m.maxStepAt,
    first_pose_vs_guard_deg: +s[0].poseDeg.toFixed(2), first_pose_vs_guard_m: r3(s[0].poseM),
    last_pose_vs_guard_deg: +s[s.length - 1].poseDeg.toFixed(2), last_pose_vs_guard_m: r3(s[s.length - 1].poseM), page_errors: m.errors.length };
  // feet: planted windows from the manifest; slide = max horizontal drift of the toe joint (world, with
  // root motion) inside each window; band = lowest foot vertex in the window, with the body's lift
  const fp = m.rec.foot_plants || {};
  for (const [side, key, sk] of [["left", "toeL", "L"], ["right", "toeR", "R"]]) {
    let slide = 0, lo = Infinity, hi = -Infinity, out_n = 0, n = 0;
    for (const [a, b] of fp[side] || []) {
      const win = s.filter((x) => x.t >= a - 1e-6 && x.t <= b + 1e-6);
      if (!win.length) continue;
      const p0 = win[0][key];
      for (const x of win) {
        slide = Math.max(slide, Math.hypot(x[key][0] - p0[0], x[key][2] - p0[2]));
        const y = x.sole[sk]; lo = Math.min(lo, y); hi = Math.max(hi, y); n++; if (y < -0.03 || y > 0.05) out_n++;
      }
    }
    out["planted_" + side] = { windows: fp[side], slide_m: r3(slide), sole_min_m: n ? r3(lo) : null, sole_max_m: n ? r3(hi) : null, out_of_band: out_n, samples: n };
  }
  out.root_total_m = m.rec.root_motion && m.rec.root_motion.total_m;
  if (kit.tip && st) {
    const at = (t) => s.reduce((b, x) => Math.abs(x.t - t) < Math.abs(b.t - t) ? x : b);
    const tc = st.contact_t ?? st.strike_t, t0 = st.windup_end_t;
    const c = at(tc), a = at(t0);
    const seg = (fr) => {
      const d = [c[fr][0] - a[fr][0], c[fr][1] - a[fr][1], c[fr][2] - a[fr][2]], L = Math.hypot(...d);
      // straightness: max distance of the tip samples in [t0, tc] from the chord
      let dev = 0;
      for (const x of s.filter((x) => x.t >= t0 && x.t <= tc)) {
        const v = [x[fr][0] - a[fr][0], x[fr][1] - a[fr][1], x[fr][2] - a[fr][2]], u = d.map((q) => q / (L || 1)), pr = v[0] * u[0] + v[1] * u[1] + v[2] * u[2];
        dev = Math.max(dev, Math.hypot(v[0] - pr * u[0], v[1] - pr * u[1], v[2] - pr * u[2]));
      }
      return { fwd_m: r3(d[2]), len_m: r3(L), angle_from_ahead_deg: +deg(Math.acos(Math.max(-1, Math.min(1, d[2] / (L || 1))))).toFixed(1),
        lateral_deg: +deg(Math.atan2(d[0], d[2])).toFixed(1), vertical_deg: +deg(Math.atan2(d[1], Math.hypot(d[0], d[2]))).toFixed(1), max_dev_from_line_m: r3(dev) };
    };
    // the straight thrust: the longest run of samples ending at contact whose chord stays within 15 deg
    // of dead ahead with every sample within 5 cm of it (world, root motion applied)
    const straight = (fr) => {
      const iC = s.indexOf(c);
      let best = null;
      for (let i = iC - 1; i >= 0; i--) {
        const a2 = s[i], d = [c[fr][0] - a2[fr][0], c[fr][1] - a2[fr][1], c[fr][2] - a2[fr][2]], L = Math.hypot(...d);
        if (L < 0.30) continue;          // short chords near the contact are direction noise (the last-frame lock-out curl)
        const angA = deg(Math.acos(Math.max(-1, Math.min(1, d[2] / L))));
        const u = d.map((q) => q / L);
        let dev = 0;
        for (let j = i; j <= iC; j++) { const v = [s[j][fr][0] - a2[fr][0], s[j][fr][1] - a2[fr][1], s[j][fr][2] - a2[fr][2]], pr = v[0] * u[0] + v[1] * u[1] + v[2] * u[2]; dev = Math.max(dev, Math.hypot(v[0] - pr * u[0], v[1] - pr * u[1], v[2] - pr * u[2])); }
        if (angA > 15 || dev > 0.05) break;
        best = { from_t: r3(a2.t), fwd_m: r3(d[2]), angle_from_ahead_deg: +angA.toFixed(1), max_dev_m: r3(dev) };
      }
      return best;
    };
    out.thrust = { from_t: t0, contact_t: tc, straight_world: straight("tipW"), straight_clip_frame: straight("tipL"), world_with_root: seg("tipW"), clip_frame: seg("tipL"),
      bearing_at_contact_deg: +deg(Math.atan2(c.tipL[0], c.tipL[2])).toFixed(1), tip_at_contact_fwd_left_up_m: [r3(c.tipL[2]), r3(c.tipL[0]), r3(c.tipL[1])],
      tip_height_at_contact_m: r3(c.tipW[1]) };
    let vmax = 0, vt = null;
    for (let i = 1; i < s.length; i++) { const v = Math.hypot(...s[i].tipW.map((q, j) => q - s[i - 1].tipW[j])) * 60; if (v > vmax) { vmax = v; vt = s[i].t; } }
    out.thrust.tip_peak_speed_world_mps = +vmax.toFixed(1); out.thrust.tip_peak_t = vt;
  }
  if (kit.twoHand) {
    out.left_grip_off_shaft_m = { max: r3(Math.max(...s.map((x) => x.leftOff))), mean: r3(s.reduce((q, x) => q + x.leftOff, 0) / s.length) };
    out.two_point_attach_off_mount_deg = { max: +Math.max(...s.map((x) => x.twoPtDeg)).toFixed(1), mean: +(s.reduce((q, x) => q + x.twoPtDeg, 0) / s.length).toFixed(1) };
    if (st && out.thrust) {
      const tc = st.contact_t ?? st.strike_t, c = s.reduce((b, x) => Math.abs(x.t - tc) < Math.abs(b.t - tc) ? x : b);
      out.two_point_tip_at_contact = { bearing_deg: +deg(Math.atan2(c.tip2L[0], c.tip2L[2])).toFixed(1), height_m: r3(c.tip2W[1]), fwd_m: r3(c.tip2L[2]) };
    }
  }
  out.hips_y_range_m = [r3(Math.min(...s.map((x) => x.hipsY))), r3(Math.max(...s.map((x) => x.hipsY)))];
  return out;
}

const clips = argv.filter((x) => !x.startsWith("--"));
const bodies = (flag("bodies") || "murmillo,secutor,retiarius").split(",");
const sheets = flag("sheets", "first");
const p = await page(port);
try {
  const { cons, exc } = await open(p);
  const summary = fs.existsSync(SUMMARY) ? JSON.parse(fs.readFileSync(SUMMARY, "utf8")) : { about: "author_qc.mjs results (real Chrome, viewer.html)", clips: {} };
  summary.gpu = await p.eval(`(() => { const c = document.querySelector("canvas").getContext("webgl2"); const e = c.getExtension("WEBGL_debug_renderer_info"); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : null; })()`);
  for (const clip of (clips.length ? clips : Object.keys(AUTH))) {
    const kit0 = KIT[clip] || { weapon: "gladius", guard: "ss_guard_idle" };
    const res = {};
    for (const [bi, slug] of bodies.entries()) {
      const kit = { ...kit0, twoHand: kit0.weapon === "trident" && !!kit0.tip };
      const gear = { weapon: kit.weapon === "gladius" ? "gladius" : "gladius", shield: kit.shield || SHIELD[slug] || "scutum" };
      await p.eval(`__CAST__.load(${JSON.stringify(slug)}, ${JSON.stringify(gear)})`);
      await p.eval(`__AQ.weapon(${JSON.stringify(kit.weapon)})`);
      // viewer.js fitGround() zeroes the fighter position but only refreshes S.body's matrices, so the
      // fighter's STALE world matrix (last clip's root motion + lift) leaks into the fit; refresh it first
      await p.eval(`(() => { const f = __CAST__.S.body.parent; f.position.set(0, 0, 0); f.rotation.set(0, 0, 0); f.updateMatrixWorld(true); return true; })()`);
      const lift = await p.eval(`__CAST__.fitGround(${JSON.stringify(kit.guard)})`);
      await p.eval(`__CAST__.setLift(${lift})`);
      await p.eval(`__CAST__.rootMotion(true)`);
      const m = await p.eval(`__AQ.measure(${JSON.stringify(clip)}, ${JSON.stringify({ guard: kit.guard, tip: kit.tip || null, twoHand: kit.twoHand })})`);
      res[slug] = analyse(clip, m, kit);
      console.log(clip, slug, JSON.stringify(res[slug]));
      if (sheets === "all" || (sheets === "first" && bi === 0)) {
        const rec = AUTH[clip], T = rec.seconds;
        const mark = rec.strike && (rec.strike.contact_t ?? rec.strike.strike_t);
        let times = Array.from({ length: 8 }, (_, i) => +(T * i / 7).toFixed(3));
        if (mark != null) { let bi2 = 1, bd = 9; times.forEach((t, i) => { if (i > 0 && i < 7 && Math.abs(t - mark) < bd) { bd = Math.abs(t - mark); bi2 = i; } }); times[bi2] = mark; }
        const label = `${clip} on ${slug} (${gear.shield !== "none" ? gear.shield + " + " : ""}${kit.weapon})  ${T}s` + (mark != null ? `  hit ${mark}s` : "");
        const url = await p.eval(`__AQ.sheet(${JSON.stringify(clip)}, ${JSON.stringify(times)}, ${JSON.stringify(label)}, { mark: ${mark ?? "null"}, views: ${JSON.stringify(kit.views || ["side", "fight"])} })`);
        const f = path.join(QC, `authored_${clip}${bi === 0 ? "" : "__" + slug}${mountMode === "xbot" ? "__xbotmount" : ""}.jpg`);
        fs.writeFileSync(f, Buffer.from(url.split(",")[1], "base64"));
        console.log("sheet", f);
      }
    }
    fs.writeFileSync(path.join(WORK, `qc_${clip}${mountMode === "xbot" ? "_xbotmount" : ""}.json`), JSON.stringify(res, null, 1));
    if (mountMode === "xbot") { summary.xbot_mount = summary.xbot_mount || {}; summary.xbot_mount[clip] = res; } else summary.clips[clip] = res;
  }
  summary.console_errors = cons; summary.exceptions = exc;
  fs.writeFileSync(SUMMARY, JSON.stringify(summary, null, 1));
  console.log("console errors", cons.length, "exceptions", exc.length);
} finally { p.close(); }
